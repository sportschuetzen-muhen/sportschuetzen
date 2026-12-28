// supabase/functions/sync-ssv-rankings/index.ts
// ==============================================================================
// Automatischer SSR-Abruf & manueller Upload offizieller Swiss-Shooting-
// Ranglisten (SMM-G50 & SGM-G50, inkl. Elite & U21/Junioren).
//
// Sicherheitsgarantien:
//   - Fail-Closed Auth: x-cron-secret (Vault), SERVICE_ROLE_KEY oder User-JWT
//     mit rbac_allows(['resultate.manage']) (admin eingeschlossen).
//   - Keinerlei direkte Tabellen-Writes; ausschliesslich Security-Definer-RPCs.
//   - robots.txt-konform: ruft niemals /umbraco/ auf (nur /de/resultate/,
//     /de/kalender/ und statische /media/*.pdf-Dateien auf www.swissshooting.ch).
//   - Keine blinde Veroeffentlichung: neue PDFs landen stets als draft/needs_review.
//   - Deduplizierung ueber source_url + ETag/If-None-Match + SHA-256 des PDFs.
// ==============================================================================

import { corsHeaders } from "../_shared/cors.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.8";
import { escapeHtml, sendViaMailEngine } from "../_shared/rental-mail.ts";
import {
  buildSsvResultsUrl,
  extractCompetitionKeyFromCalendarHtml,
  extractPdfPages,
  parseSgmG50FromPages,
  parseSmmG50FromPages,
  parseSsvResultLinks,
  parseSwissDateToIso,
  sanitizePdfFilename,
  SSV_COMPETITIONS,
  SSV_FALLBACK_MAIL_KEY,
  type ParsedSsvDocument,
  type SsvCategory,
  type SsvCompetitionId,
} from "../_shared/ssv-ranking-parser.ts";

const MAX_PDF_BYTES = 15 * 1024 * 1024; // 15 MiB
const LEASE_TTL_SECONDS = 240;
const HEARTBEAT_INTERVAL_MS = 30_000;
const FETCH_TIMEOUT_MS = 25_000;
const MIN_DOCUMENT_DATE_ISO = "2027-01-01";
const USER_AGENT =
  "SportschuetzenMuhen-Portal/1.0 (+https://www.sportschuetzen-muhen.ch; info@sportschuetzen-muhen.ch)";
const STORAGE_BUCKET = "jm-ranglisten";
const PDF_MAGIC = [0x25, 0x50, 0x44, 0x46, 0x2d]; // %PDF-

function isValidIsoDate(val: string | null | undefined): val is string {
  if (!val) return false;
  const m = String(val).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return false;
  const year = parseInt(m[1], 10);
  const month = parseInt(m[2], 10);
  const day = parseInt(m[3], 10);
  if (year < 2000 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    !isNaN(dt.getTime()) &&
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() + 1 === month &&
    dt.getUTCDate() === day
  );
}

function parseHttpDateToIso(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const dt = new Date(raw);
  if (isNaN(dt.getTime())) return null;
  const year = dt.getUTCFullYear();
  if (year < 2000 || year > 2100) return null;
  const month = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const day = String(dt.getUTCDate()).padStart(2, "0");
  return `${String(year).padStart(4, "0")}-${month}-${day}`;
}

function resolveEffectiveDocumentDateIso(
  stand: string | null | undefined,
  datum: string | null | undefined,
  lastModified: string | null | undefined
): string | null {
  const fromStand = parseSwissDateToIso(stand);
  if (fromStand) return fromStand;
  if (isValidIsoDate(datum)) return datum;
  return parseHttpDateToIso(lastModified);
}

function isPdfBytes(bytes: Uint8Array): boolean {
  if (bytes.length < PDF_MAGIC.length) return false;
  for (let i = 0; i < PDF_MAGIC.length; i++) {
    if (bytes[i] !== PDF_MAGIC[i]) return false;
  }
  return true;
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await crypto.subtle.digest("SHA-256", copy);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function decodeBase64ToBytes(rawBase64: string): Uint8Array {
  const cleaned = String(rawBase64 || "").replace(/^data:[^;]+;base64,/i, "").replace(/\s+/g, "");
  const bin = atob(cleaned);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

function buildStoragePath(
  year: number,
  wettbewerb: SsvCompetitionId,
  kategorie: SsvCategory,
  roundCode: string,
  sha256: string
): string {
  const safeRound = String(roundCode || "sonstige").toLowerCase().replace(/[^a-z0-9_-]/g, "_").slice(0, 40);
  const safeKat = String(kategorie || "elite").toLowerCase().replace(/[^a-z0-9_-]/g, "_");
  return `swissshooting/${year}/${wettbewerb}_G50/${safeKat}/${safeRound}/${sha256.slice(0, 16)}.pdf`;
}

function jsonResponse(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

async function parseSsvPdfBytes(
  bytes: Uint8Array,
  comp: SsvCompetitionId,
  hints: {
    filename: string;
    title?: string;
    kategorie?: SsvCategory;
    year?: number | null;
    roundCode?: string | null;
    runde?: number | null;
    isoDate?: string | null;
  }
): Promise<ParsedSsvDocument> {
  const extracted = await extractPdfPages(bytes, 40);
  if (extracted.error || extracted.pages.length === 0) {
    return {
      wettbewerb: comp,
      disziplin: "G50",
      kategorie: hints.kategorie || "elite",
      saison_jahr: hints.year ?? null,
      round_code: hints.roundCode || "sonstige",
      runde: hints.runde ?? null,
      datum: hints.isoDate ?? null,
      stand: extracted.creationDate,
      parse_status: "failed",
      extraction_mode: "deterministic_pdfjs",
      entries: [],
      plausibility_checks: [
        {
          code: "PDF_EXTRACTION_FAILED",
          severity: "error",
          message: `PDF-Text konnte nicht ausgelesen werden: ${extracted.error || "keine Seiten gefunden"}`,
        },
      ],
      extra_meta: { page_count: extracted.pageCount, pdf_creator: extracted.creator },
    };
  }

  const combinedHints = {
    filename: hints.filename,
    title: hints.title,
    kategorie: hints.kategorie,
    year: hints.year,
    roundCode: hints.roundCode,
    runde: hints.runde,
    isoDate: hints.isoDate,
    creationDate: extracted.creationDate,
    pageCount: extracted.pageCount,
    creator: extracted.creator,
  };

  return comp === "smm"
    ? parseSmmG50FromPages(extracted.pages, combinedHints)
    : parseSgmG50FromPages(extracted.pages, combinedHints);
}

interface NotificationDoc {
  wettbewerb: SsvCompetitionId;
  kategorie: SsvCategory;
  saison_jahr: number;
  round_code: string;
  dokument_titel: string;
  revision_no: number;
  status: string;
  entries_count: number;
  has_mismatch: boolean;
}

// deno-lint-ignore no-explicit-any
async function resolveRecipients(supabase: any, comp: SsvCompetitionId): Promise<string[]> {
  const primaryKey = SSV_COMPETITIONS[comp].mailConfigKey;
  const { data: primary } = await supabase.rpc("get_system_mail_array", { p_schluessel: primaryKey });
  const primaryList = Array.isArray(primary)
    ? primary.map((e: string) => String(e || "").trim().toLowerCase()).filter(Boolean)
    : [];
  if (primaryList.length > 0) return Array.from(new Set(primaryList));

  const { data: fallback } = await supabase.rpc("get_system_mail_array", { p_schluessel: SSV_FALLBACK_MAIL_KEY });
  const fallbackList = Array.isArray(fallback)
    ? fallback.map((e: string) => String(e || "").trim().toLowerCase()).filter(Boolean)
    : [];
  return Array.from(new Set(fallbackList));
}

async function sendNotifications(
  // deno-lint-ignore no-explicit-any
  supabase: any,
  docs: NotificationDoc[]
): Promise<{ sent: number; failed: number }> {
  if (docs.length === 0) return { sent: 0, failed: 0 };

  const groups = new Map<string, { emails: string[]; docs: NotificationDoc[] }>();
  const cache = new Map<SsvCompetitionId, string[]>();

  for (const d of docs) {
    let emails = cache.get(d.wettbewerb);
    if (!emails) {
      emails = await resolveRecipients(supabase, d.wettbewerb);
      cache.set(d.wettbewerb, emails);
    }
    if (emails.length === 0) continue;
    const key = [...emails].sort().join(",");
    let grp = groups.get(key);
    if (!grp) {
      grp = { emails: [...emails].sort(), docs: [] };
      groups.set(key, grp);
    }
    grp.docs.push(d);
  }

  let tplSubject = "[SSV-Ranglisten] {summary_title}";
  let tplBody =
    "<p>Hallo zusammen</p>" +
    "<p>Auf <b>swissshooting.ch</b> wurden neue offizielle Ranglisten entdeckt und als <b>Entwurf zur Prüfung</b> abgelegt:</p>" +
    "{items_summary_html}" +
    '<p>Bitte prüfe sie im Vorstandsportal: <a href="{portal_url}">{portal_url}</a></p>';
  try {
    const { data: tpl } = await supabase
      .from("document_templates")
      .select("mail_subject, mail_body")
      .eq("code", "ssv_ranking_notification")
      .maybeSingle();
    if (tpl?.mail_subject) tplSubject = tpl.mail_subject;
    if (tpl?.mail_body) tplBody = tpl.mail_body;
  } catch {
    // Fallback template above
  }

  let sent = 0;
  let failed = 0;
  const portalUrl = "https://app.sportschuetzen-muhen.ch/vorstand/#resultate";

  for (const grp of groups.values()) {
    const summaryTitle =
      grp.docs.length === 1
        ? `${grp.docs[0].dokument_titel} (${grp.docs[0].saison_jahr})`
        : `${grp.docs.length} neue offizielle SSV-Ranglisten`;

    const itemsSummaryHtml = grp.docs
      .map((d) => {
        const badge = d.has_mismatch
          ? "⚠️ Abweichung zu internen Resultaten"
          : d.status === "needs_review"
            ? "🔎 Prüfung nötig"
            : "📬 Zur Prüfung";
        return (
          `<div style="margin:8px 0;padding:10px 12px;border:1px solid #e2e8f0;background:#ffffff;font-family:'Segoe UI',Arial,sans-serif;">` +
          `<div style="font-size:14px;color:#0f172a;"><b>${escapeHtml(d.dokument_titel)}</b> (v${d.revision_no}) — ${escapeHtml(badge)}</div>` +
          `<div style="font-size:12.5px;color:#475569;margin-top:2px;">` +
          `${escapeHtml(d.wettbewerb.toUpperCase())}-G50 • ${escapeHtml(d.kategorie.toUpperCase())} • Saison ${d.saison_jahr} • ${d.entries_count} Muhen-Team(s)` +
          `</div></div>`
        );
      })
      .join("");

    const subject = tplSubject.replace(/\{summary_title\}/gi, summaryTitle).slice(0, 200);
    const html = tplBody
      .replace(/\{items_summary_html\}/gi, () => itemsSummaryHtml)
      .replace(/\{portal_url\}/gi, () => escapeHtml(portalUrl));

    try {
      const res = await sendViaMailEngine({
        to: grp.emails,
        subject,
        html,
        module: "resultate",
        referenceId: `ssv-sync-${Date.now()}`,
      });
      if (res.success) sent++;
      else failed++;
    } catch {
      failed++;
    }
  }

  return { sent, failed };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return jsonResponse({ success: false, error: "Nur POST ist erlaubt." }, 405);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
  const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY") || "";
  const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  const supabase = createClient(supabaseUrl, supabaseServiceKey);

  // 1. Authentifizierung & Autorisierung (Fail-Closed)
  let isAuthorized = false;
  let triggerSource: "cron" | "manual_ui" | "manual_upload" = "cron";
  let actorUid: string | null = null;
  let actorEmail: string | null = null;

  const cronSecret = req.headers.get("x-cron-secret");
  if (cronSecret) {
    const { data: validSecret } = await supabase.rpc("verify_ssv_ranking_sync_secret", { p_secret: cronSecret });
    if (validSecret === true) {
      isAuthorized = true;
      triggerSource = "cron";
      actorEmail = "system:pg_cron";
    }
  }

  const authHeader = (req.headers.get("Authorization") || "").trim();
  if (!isAuthorized && supabaseServiceKey && authHeader === `Bearer ${supabaseServiceKey}`) {
    isAuthorized = true;
    triggerSource = "cron";
    actorEmail = "system:service_role";
  }

  if (!isAuthorized && authHeader) {
    const token = authHeader.replace(/^Bearer\s+/i, "").trim();
    if (token && (!supabaseAnonKey || token !== supabaseAnonKey)) {
      const { data: userRes } = await supabase.auth.getUser(token);
      if (userRes?.user) {
        const { data: isDeact } = await supabase.rpc("is_deactivated_admin", { p_uid: userRes.user.id });
        if (isDeact !== true && supabaseAnonKey) {
          const callerClient = createClient(supabaseUrl, supabaseAnonKey, {
            global: { headers: { Authorization: `Bearer ${token}` } },
            auth: { persistSession: false },
          });
          const { data: hasPerm } = await callerClient.rpc("rbac_allows", {
            required_permissions: ["resultate.manage"],
          });
          if (hasPerm === true) {
            isAuthorized = true;
            triggerSource = "manual_ui";
            actorUid = userRes.user.id;
            actorEmail = userRes.user.email || null;
          }
        }
      }
    }
  }

  if (!isAuthorized) {
    return jsonResponse(
      {
        success: false,
        error: "Nicht autorisiert (resultate.manage oder gültiges Cron-Secret erforderlich).",
      },
      403
    );
  }

  // deno-lint-ignore no-explicit-any
  let body: Record<string, any> = {};
  try {
    body = (await req.json()) || {};
  } catch {
    body = {};
  }

  // 2. Sonderpfad: Manueller PDF-Upload durch Vorstand/Admin (gleiche Pipeline!)
  if (body.manual_upload && typeof body.manual_upload === "object") {
    const mu = body.manual_upload;
    const comp: SsvCompetitionId = mu.wettbewerb === "sgm" ? "sgm" : "smm";
    const rawFilename = sanitizePdfFilename(mu.filename || "rangliste.pdf");
    const year = Number(mu.saison_jahr);
    if (!Number.isInteger(year) || year < 2000 || year > 2100) {
      return jsonResponse({ success: false, error: "Bitte gib ein gültiges Saisonjahr (2000–2100) an." }, 400);
    }
    if (!mu.pdf_base64 || typeof mu.pdf_base64 !== "string") {
      return jsonResponse({ success: false, error: "Keine PDF-Daten übergeben." }, 400);
    }

    let bytes: Uint8Array;
    try {
      bytes = decodeBase64ToBytes(mu.pdf_base64);
    } catch {
      return jsonResponse({ success: false, error: "Base64-PDF konnte nicht dekodiert werden." }, 400);
    }

    if (bytes.byteLength === 0 || bytes.byteLength > MAX_PDF_BYTES) {
      return jsonResponse({ success: false, error: "PDF-Grösse muss zwischen 1 Byte und 15 MB liegen." }, 400);
    }
    if (!isPdfBytes(bytes)) {
      return jsonResponse({ success: false, error: "Die hochgeladene Datei ist kein gültiges PDF (%PDF- Signatur fehlt)." }, 400);
    }

    const sha = await sha256Hex(bytes);

    // Vorab-Duplikatprüfung (spart Parsing & Storage-Upload)
    const { data: dupCheck } = await supabase
      .from("official_ranking_documents")
      .select("id, status, revision_no, dokument_titel")
      .eq("source_sha256", sha)
      .in("status", ["draft", "needs_review", "approved", "superseded"])
      .maybeSingle();

    if (dupCheck) {
      return jsonResponse({
        success: true,
        duplicate: true,
        document_id: dupCheck.id,
        status: dupCheck.status,
        revision_no: dupCheck.revision_no,
        dokument_titel: dupCheck.dokument_titel,
        source_sha256: sha,
      });
    }

    const requestedKat = (["elite", "u21", "auflage", "alle"].includes(String(mu.kategorie || "").toLowerCase())
      ? String(mu.kategorie).toLowerCase()
      : undefined) as SsvCategory | undefined;

    const parsed = await parseSsvPdfBytes(bytes, comp, {
      filename: rawFilename,
      title: mu.dokument_titel || rawFilename,
      kategorie: requestedKat,
      year,
      roundCode: mu.round_code || null,
      runde: mu.runde ? Number(mu.runde) : null,
    });

    const finalKat: SsvCategory = requestedKat || parsed.kategorie || "elite";
    const finalYear = parsed.saison_jahr || year;
    const finalRoundCode = (mu.round_code && String(mu.round_code).trim()) || parsed.round_code || "sonstige";
    const finalRunde = mu.runde !== undefined && mu.runde !== null && mu.runde !== ""
      ? Number(mu.runde)
      : parsed.runde;
    const storagePath = buildStoragePath(finalYear, comp, finalKat, finalRoundCode, sha);

    const { error: uploadErr } = await supabase.storage
      .from(STORAGE_BUCKET)
      .upload(storagePath, bytes, { contentType: "application/pdf", upsert: true });
    if (uploadErr) {
      return jsonResponse({ success: false, error: `Storage-Upload fehlgeschlagen: ${uploadErr.message}` }, 500);
    }

    const safeOverviewUrl =
      typeof mu.quelle_uebersichts_url === "string" && mu.quelle_uebersichts_url.startsWith("https://")
        ? mu.quelle_uebersichts_url.trim().slice(0, 500)
        : SSV_COMPETITIONS[comp].calendarUrl;

    const { data: ingestRes, error: ingestErr } = await supabase.rpc("ingest_official_ranking_document", {
      p_payload: {
        ingest_source: "manual_upload",
        actor_uid: actorUid,
        actor_email: actorEmail || "manual_upload",
        wettbewerb: comp,
        disziplin: "G50",
        kategorie: finalKat,
        saison_jahr: finalYear,
        round_code: finalRoundCode,
        runde: finalRunde,
        dokument_titel: (mu.dokument_titel && String(mu.dokument_titel).trim()) || rawFilename.replace(/\.pdf$/i, ""),
        original_filename: mu.filename || rawFilename,
        sanitized_filename: rawFilename,
        file_size_bytes: bytes.byteLength,
        source_sha256: sha,
        quelle_uebersichts_url: safeOverviewUrl,
        datum: parsed.datum,
        stand: parsed.stand,
        storage_path: storagePath,
        extraction_mode: parsed.extraction_mode,
        parse_status: parsed.parse_status,
        plausibility_checks: parsed.plausibility_checks,
        extra_meta: parsed.extra_meta,
        entries: parsed.entries,
      },
    });

    if (ingestErr) {
      return jsonResponse({ success: false, error: `DB-Ingest fehlgeschlagen: ${ingestErr.message}` }, 500);
    }

    return jsonResponse({
      success: true,
      ...ingestRes,
      source_sha256: sha,
      parsed_entries: parsed.entries,
      plausibility_checks: parsed.plausibility_checks,
    });
  }

  // 3. Automatisierter oder manueller SSR-Discovery-Sync
  const dryRun = body.dry_run === true;
  const compsRaw = Array.isArray(body.competitions) ? body.competitions : ["smm", "sgm"];
  const competitions = compsRaw.filter((c): c is SsvCompetitionId => c === "smm" || c === "sgm");
  if (competitions.length === 0) {
    return jsonResponse({ success: false, error: "Keine gültigen Wettbewerbe ausgewählt (smm, sgm)." }, 400);
  }

  // Aktives Jahr aus get_active_season_info() aufloesen (niemals new Date().getFullYear()!)
  const { data: seasonInfo } = await supabase.rpc("get_active_season_info");
  const requestedYear =
    typeof body.year === "number" && Number.isInteger(body.year) && body.year >= 2000 && body.year <= 2100
      ? body.year
      : null;

  const getActiveYear = (comp: SsvCompetitionId): number | null => {
    const key = comp === "smm" ? "mannschaft" : "gruppe";
    return (
      seasonInfo?.contests?.[key]?.active_year ??
      seasonInfo?.default_active_year ??
      seasonInfo?.contests?.[key]?.latest_archived_year ??
      null
    );
  };

  const defaultSendNotifications =
    typeof body.send_notifications === "boolean"
      ? body.send_notifications
      : triggerSource === "cron";

  // Bei dry_run kein Sync-Lock, keine Storage-/DB-Writes
  let runId: string | null = null;
  let leaseToken: string | null = null;
  let lastHeartbeat = Date.now();

  if (!dryRun) {
    const { data: lockRes, error: lockErr } = await supabase.rpc("acquire_ssv_sync_lock", {
      p_trigger: triggerSource,
      p_actor_uid: actorUid,
      p_actor_email: actorEmail,
      p_target_year: requestedYear,
      p_competitions: competitions,
      p_ttl_seconds: LEASE_TTL_SECONDS,
    });
    if (lockErr) {
      return jsonResponse({ success: false, error: `Lease-Fehler: ${lockErr.message}` }, 500);
    }
    if (!lockRes?.acquired) {
      return jsonResponse(
        {
          success: false,
          code: "SYNC_ALREADY_RUNNING",
          error: "Es läuft bereits ein SSV-Ranglisten-Abruf. Bitte warte einen Moment.",
          active_run_id: lockRes?.active_run_id || null,
        },
        409
      );
    }
    runId = lockRes.run_id;
    leaseToken = lockRes.lease_token;
  }

  const touchLeaseIfNeeded = async () => {
    if (!runId || !leaseToken) return;
    if (Date.now() - lastHeartbeat >= HEARTBEAT_INTERVAL_MS) {
      lastHeartbeat = Date.now();
      await supabase.rpc("heartbeat_ssv_sync_lock", {
        p_run_id: runId,
        p_lease_token: leaseToken,
        p_extend_seconds: LEASE_TTL_SECONDS,
      });
    }
  };

  const counters = {
    discovered_links: 0,
    skipped_unchanged: 0,
    new_documents: 0,
    duplicate_documents: 0,
    failed_documents: 0,
    notifications_sent: 0,
    notifications_failed: 0,
  };
  const errors: string[] = [];
  const dryRunResults: Record<string, unknown>[] = [];
  const newNotifDocs: NotificationDoc[] = [];

  try {
    for (const comp of competitions) {
      const cfg = SSV_COMPETITIONS[comp];
      const targetYear = requestedYear ?? getActiveYear(comp);
      if (!targetYear) {
        errors.push(`Kein aktives Jahr für ${comp} ermittelbar.`);
        continue;
      }

      await touchLeaseIfNeeded();

      // SSR-HTML abrufen (robots.txt-konform: /de/resultate/)
      let compKey = cfg.competitionKey;
      let ssrUrl = buildSsvResultsUrl(compKey, targetYear);
      let links = [];

      const ssrResp = await fetch(ssrUrl, {
        headers: { "User-Agent": USER_AGENT, Accept: "text/html" },
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      });
      if (!ssrResp.ok) {
        errors.push(`SSV SSR-Abruf fehlgeschlagen (${comp}/${targetYear}): HTTP ${ssrResp.status}`);
        counters.failed_documents++;
        continue;
      }
      const ssrHtml = await ssrResp.text();
      links = parseSsvResultLinks(ssrHtml, comp);

      // Fallback nur zur Aktualisierung des competitionKey (niemals Reglemente/Archiv von der Kalenderseite laden!)
      if (links.length === 0) {
        const calResp = await fetch(cfg.calendarUrl, {
          headers: { "User-Agent": USER_AGENT, Accept: "text/html" },
          signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        });
        if (calResp.ok) {
          const calHtml = await calResp.text();
          const discoveredKey = extractCompetitionKeyFromCalendarHtml(calHtml);
          if (discoveredKey && discoveredKey !== compKey) {
            compKey = discoveredKey;
            ssrUrl = buildSsvResultsUrl(compKey, targetYear);
            const retryResp = await fetch(ssrUrl, {
              headers: { "User-Agent": USER_AGENT, Accept: "text/html" },
              signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
            });
            if (retryResp.ok) {
              links = parseSsvResultLinks(await retryResp.text(), comp);
            }
          }
        }
      }

      const effectiveMinDateIso = `${Math.max(Number(MIN_DOCUMENT_DATE_ISO.slice(0, 4)), targetYear)}-01-01`;

      counters.discovered_links += links.length;

      // Vorhandene source_urls (inkl. rejected!) fuer Conditional Requests & Re-Import-Schutz laden
      const urlMetaMap = new Map<string, { etag: string | null; lastModified: string | null; shas: Set<string> }>();
      if (!dryRun && links.length > 0) {
        const { data: existingRows } = await supabase
          .from("official_ranking_documents")
          .select("source_url, source_etag, source_last_modified, source_sha256, created_at")
          .in("source_url", links.map((l) => l.url))
          .in("status", ["draft", "needs_review", "approved", "superseded", "rejected"])
          .order("created_at", { ascending: false });
        for (const r of existingRows || []) {
          if (!r.source_url) continue;
          const existing = urlMetaMap.get(r.source_url);
          if (!existing) {
            const shas = new Set<string>();
            if (r.source_sha256) shas.add(r.source_sha256);
            urlMetaMap.set(r.source_url, {
              etag: r.source_etag || null,
              lastModified: r.source_last_modified || null,
              shas,
            });
          } else if (r.source_sha256) {
            existing.shas.add(r.source_sha256);
          }
        }
      }

      // Aelteste zuerst verarbeiten -> Revisionen & Runden chronologisch sauber
      const orderedLinks = [...links].reverse();

      // Bei dry_run nur die 3 neuesten Eintraege pro Wettbewerb parsen (schneller Smoke-Test)
      const toProcess = dryRun ? [...links].slice(0, 3) : orderedLinks;

      for (const link of toProcess) {
        await touchLeaseIfNeeded();
        try {
          // Stufe 1: Stichtagsfilter vor PDF-Download
          if (link.isoDate && link.isoDate < effectiveMinDateIso) {
            counters.skipped_unchanged++;
            continue;
          }

          const prev = urlMetaMap.get(link.url);
          const reqHeaders: Record<string, string> = { "User-Agent": USER_AGENT };
          if (prev?.etag) reqHeaders["If-None-Match"] = prev.etag;
          else if (prev?.lastModified) reqHeaders["If-Modified-Since"] = prev.lastModified;

          const pdfResp = await fetch(link.url, {
            headers: reqHeaders,
            signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
          });

          if (pdfResp.status === 304) {
            counters.skipped_unchanged++;
            continue;
          }
          if (!pdfResp.ok) {
            errors.push(`PDF-Download fehlgeschlagen (${link.title}): HTTP ${pdfResp.status}`);
            counters.failed_documents++;
            continue;
          }

          const arrBuf = await pdfResp.arrayBuffer();
          const bytes = new Uint8Array(arrBuf);
          if (bytes.byteLength === 0 || bytes.byteLength > MAX_PDF_BYTES) {
            errors.push(`PDF ausserhalb Grössenlimit (${link.title}): ${bytes.byteLength} Bytes`);
            counters.failed_documents++;
            continue;
          }
          if (!isPdfBytes(bytes)) {
            errors.push(`Ungültige PDF-Signatur (${link.title})`);
            counters.failed_documents++;
            continue;
          }

          const sha = await sha256Hex(bytes);
          if (prev && prev.shas.has(sha)) {
            counters.skipped_unchanged++;
            continue;
          }

          const etag = pdfResp.headers.get("etag") || null;
          const lastModified = pdfResp.headers.get("last-modified") || null;

          if (dryRun) {
            const parsed = await parseSsvPdfBytes(bytes, comp, {
              filename: link.filename,
              title: link.title,
              kategorie: link.kategorie,
              year: targetYear,
              roundCode: link.roundCode,
              runde: link.runde,
              isoDate: link.isoDate,
            });
            const effectiveDocDateIso = resolveEffectiveDocumentDateIso(
              parsed.stand,
              parsed.datum || link.isoDate,
              lastModified
            );
            // Stufe 2 (fail-closed): undatierte oder zu alte PDFs verwerfen
            if (!effectiveDocDateIso || effectiveDocDateIso < effectiveMinDateIso) {
              counters.skipped_unchanged++;
              continue;
            }
            dryRunResults.push({
              wettbewerb: comp,
              title: link.title,
              url: link.url,
              size_bytes: bytes.byteLength,
              sha256: sha,
              etag,
              effective_date: effectiveDocDateIso,
              parsed_status: parsed.parse_status,
              kategorie: parsed.kategorie,
              round_code: parsed.round_code,
              stand: parsed.stand,
              muhen_entries: parsed.entries.map((e) => ({
                mannschaft: e.mannschaft,
                liga_gruppe: e.liga_gruppe,
                rang: e.rang,
                punkte: e.punkte,
                runden_punkte: e.runden_punkte,
                match_punkte: e.match_punkte,
                gegner: e.gegner,
                gegner_punkte: e.gegner_punkte,
                qualifikation_flag: e.qualifikation_flag,
              })),
              plausibility_checks: parsed.plausibility_checks,
            });
            continue;
          }

          // Vorab-Duplikatprüfung per SHA-256 vor Storage-Upload (inkl. rejected; limit(1) gegen PGRST116)
          const { data: dupRows } = await supabase
            .from("official_ranking_documents")
            .select("id")
            .eq("source_sha256", sha)
            .in("status", ["draft", "needs_review", "approved", "superseded", "rejected"])
            .limit(1);

          if (Array.isArray(dupRows) && dupRows.length > 0) {
            counters.duplicate_documents++;
            continue;
          }

          const parsed = await parseSsvPdfBytes(bytes, comp, {
            filename: link.filename,
            title: link.title,
            kategorie: link.kategorie,
            year: targetYear,
            roundCode: link.roundCode,
            runde: link.runde,
            isoDate: link.isoDate,
          });

          // Stufe 2 (fail-closed): vor Storage-Upload und DB-Ingest gegen Stichtag pruefen
          const effectiveDocDateIso = resolveEffectiveDocumentDateIso(
            parsed.stand,
            parsed.datum || link.isoDate,
            lastModified
          );
          if (!effectiveDocDateIso || effectiveDocDateIso < effectiveMinDateIso) {
            counters.skipped_unchanged++;
            continue;
          }

          const finalKat: SsvCategory = parsed.kategorie || link.kategorie || "elite";
          const finalYear = parsed.saison_jahr || targetYear;
          const finalRoundCode = parsed.round_code || link.roundCode || "sonstige";
          const storagePath = buildStoragePath(finalYear, comp, finalKat, finalRoundCode, sha);

          const { error: uploadErr } = await supabase.storage
            .from(STORAGE_BUCKET)
            .upload(storagePath, bytes, { contentType: "application/pdf", upsert: true });

          if (uploadErr) {
            errors.push(`Storage-Upload fehlgeschlagen (${link.title}): ${uploadErr.message}`);
            counters.failed_documents++;
            continue;
          }

          const { data: ingestRes, error: ingestErr } = await supabase.rpc("ingest_official_ranking_document", {
            p_payload: {
              sync_run_id: runId,
              ingest_source: "ssv_sync",
              actor_uid: actorUid,
              actor_email: actorEmail || "system:sync-ssv-rankings",
              wettbewerb: comp,
              disziplin: "G50",
              kategorie: finalKat,
              saison_jahr: finalYear,
              round_code: finalRoundCode,
              runde: parsed.runde ?? link.runde,
              dokument_titel: link.title,
              original_filename: link.filename,
              sanitized_filename: link.filename,
              file_size_bytes: bytes.byteLength,
              source_sha256: sha,
              source_url: link.url,
              source_etag: etag,
              source_last_modified: lastModified,
              source_version_label: link.versionLabel || null,
              quelle_uebersichts_url: cfg.calendarUrl,
              datum: parsed.datum || link.isoDate,
              stand: parsed.stand,
              storage_path: storagePath,
              extraction_mode: parsed.extraction_mode,
              parse_status: parsed.parse_status,
              plausibility_checks: parsed.plausibility_checks,
              extra_meta: parsed.extra_meta,
              entries: parsed.entries,
            },
          });

          if (ingestErr) {
            errors.push(`DB-Ingest fehlgeschlagen (${link.title}): ${ingestErr.message}`);
            counters.failed_documents++;
            continue;
          }

          if (ingestRes?.duplicate) {
            counters.duplicate_documents++;
          } else {
            counters.new_documents++;
            newNotifDocs.push({
              wettbewerb: comp,
              kategorie: finalKat,
              saison_jahr: finalYear,
              round_code: finalRoundCode,
              dokument_titel: link.title,
              revision_no: ingestRes?.revision_no || 1,
              status: ingestRes?.status || "draft",
              entries_count: ingestRes?.entries_count || 0,
              has_mismatch: Boolean(ingestRes?.has_crosscheck_mismatch),
            });
          }
        } catch (linkErr) {
          errors.push(`Fehler bei ${link.title}: ${(linkErr as Error)?.message || String(linkErr)}`);
          counters.failed_documents++;
        }
      }
    }

    if (!dryRun && defaultSendNotifications && newNotifDocs.length > 0) {
      const notifRes = await sendNotifications(supabase, newNotifDocs);
      counters.notifications_sent = notifRes.sent;
      counters.notifications_failed = notifRes.failed;
    }

    const finalStatus =
      counters.failed_documents > 0 && counters.new_documents === 0 && counters.skipped_unchanged === 0
        ? "error"
        : errors.length > 0
          ? "partial_error"
          : "success";

    if (!dryRun && runId && leaseToken) {
      await supabase.rpc("finish_ssv_sync_lock", {
        p_run_id: runId,
        p_lease_token: leaseToken,
        p_status: finalStatus,
        p_counters: counters,
        p_error: errors.length > 0 ? errors.join(" | ").slice(0, 950) : null,
      });
    }

    return jsonResponse({
      success: finalStatus !== "error",
      dry_run: dryRun,
      status: finalStatus,
      counters,
      errors,
      ...(dryRun ? { preview: dryRunResults } : {}),
    });
  } catch (err) {
    const msg = (err as Error)?.message || String(err);
    if (!dryRun && runId && leaseToken) {
      await supabase.rpc("finish_ssv_sync_lock", {
        p_run_id: runId,
        p_lease_token: leaseToken,
        p_status: "error",
        p_counters: counters,
        p_error: msg.slice(0, 950),
      });
    }
    return jsonResponse({ success: false, error: msg, counters }, 500);
  }
});
