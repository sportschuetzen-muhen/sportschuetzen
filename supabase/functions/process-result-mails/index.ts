// supabase/functions/process-result-mails/index.ts
// ==============================================================================
// Automatischer Resultate-Mail-Eingang (Option A: strikte Pruef-Inbox!)
// Edge Function fuer Supabase (Infomaniak IMAP, READ-ONLY: EXAMINE + BODY.PEEK[])
//
// Sicherheitsgarantien (Migration B Revision 2):
//   - Keinerlei direkte Tabellen-Writes; nutzt ausschliesslich Ingest-RPCs (B-01).
//   - Keinerlei automatische Verbuchung in contest_*/jm_* (Option A).
//   - Read-Only IMAP-Client (EXAMINE + BODY.PEEK[], kein MOVE, kein \Seen — B-09).
//   - Scan-Lease mit lease_token & periodischem Heartbeat (B-06).
//   - Stale-Upload-Recovery & Orphan-Storage-Cleanup vor jedem Neu-Scan (B-04).
//   - Strenge Anhang-Validierung vor Parsing & Upload; ungueltige/doppelte
//     Anhaenge landen NIEMALS im Storage-Bucket (B2, T32).
//   - Variable, gebuendelte Benachrichtigung nach DB-Commit (max. 1 Mail pro
//     Nachricht & Empfaengergruppe, OHNE Anhaenge, T34-isoliert).
// ==============================================================================

import { corsHeaders } from "../_shared/cors.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.8";
import { escapeHtml, sendViaMailEngine } from "../_shared/rental-mail.ts";
import {
  decodeRfc2047Header,
  extractEmailAddress,
  extractMimeMessage,
  ImapClient,
  parseHeaders,
  sanitizeMailHeader,
} from "../_shared/imap-client.ts";
import {
  sha256Hex,
  shouldSkipInlineOrSignatureAttachment,
  validateResultAttachment,
} from "../_shared/result-mail-security.ts";
import {
  type ActiveSeasonInfo,
  type CompetitionType,
  matchesResultMailSubject,
  type MemberLookup,
  parseResultAttachment,
} from "../_shared/result-mail-parser.ts";
import { formatImapDate } from "../_shared/bank-mail-parser.ts";

const MAX_RFC822_SIZE_BYTES = 25 * 1024 * 1024; // 25 MiB OOM-Schutz vor Voll-Download
const MAX_UIDS_PER_SCAN = 50;
const LEASE_TTL_SECONDS = 180;
const HEARTBEAT_INTERVAL_MS = 30_000;
const DEFAULT_LOOKBACK_DAYS = 30;
const MAX_LOOKBACK_DAYS = 90;

const COMPETITION_MAIL_KEY: Record<CompetitionType, string> = {
  smm: "Info_Mail_Mannschaft",
  sgm: "Info_Mail_Gruppe",
  grenzland: "Info_Mail_Grenzland",
  jm_verein: "Info_Mail_Vereinswettschiessen",
  jm_verband: "Info_Mail_Verbandswettschiessen",
  jm_kantonal: "Info_Mail_Kantonalstich",
  unknown: "Info_Mail_Resultate_Inbox",
};

const COMPETITION_LABEL: Record<CompetitionType, string> = {
  smm: "Mannschaft (SMM)",
  sgm: "Gruppe (SGM)",
  grenzland: "Grenzland-Cup",
  jm_verein: "JM Vereinswettschiessen",
  jm_verband: "JM Verbandsschiessen",
  jm_kantonal: "JM Kantonalstich",
  unknown: "Unklassifiziert",
};

const COMPETITION_PORTAL_URL: Record<CompetitionType, string> = {
  smm: "https://app.sportschuetzen-muhen.ch/vorstand/#resultate",
  sgm: "https://app.sportschuetzen-muhen.ch/vorstand/#resultate",
  grenzland: "https://app.sportschuetzen-muhen.ch/vorstand/#resultate",
  jm_verein: "https://app.sportschuetzen-muhen.ch/vorstand/#jahresmeisterschaft",
  jm_verband: "https://app.sportschuetzen-muhen.ch/vorstand/#jahresmeisterschaft",
  jm_kantonal: "https://app.sportschuetzen-muhen.ch/vorstand/#jahresmeisterschaft",
  unknown: "https://app.sportschuetzen-muhen.ch/vorstand/#resultate",
};

function isExcludedSystemMail(fromAddress: string, subject: string, clubEmail: string): boolean {
  const from = fromAddress.toLowerCase();
  if (from === "noreply@ebanking.raiffeisen.ch") return true;
  if (/\[Resultate-Inbox\]/i.test(subject)) return true;
  if (
    from === clubEmail.toLowerCase() &&
    /(Bank-Mail|Mietvertrag\s+Schützenstube|Terminanfrage.*Schützenstube|Zahlung\s+erhalten|Schlüsselübergabe|Zahlungserinnerung)/i.test(subject)
  ) {
    return true;
  }
  return false;
}

interface NotificationItem {
  filename: string;
  competitionType: CompetitionType;
  seasonYear: number | null;
  round: number | null;
  action: "created" | "invalid_rejected";
  statusHint: string;
  errors?: string[];
}

// deno-lint-ignore no-explicit-any
async function resolveRecipients(supabase: any, compType: CompetitionType): Promise<{ key: string; emails: string[] }> {
  const primaryKey = COMPETITION_MAIL_KEY[compType] || "Info_Mail_Resultate_Inbox";
  const { data: primaryData } = await supabase.rpc("get_system_mail_array", { p_schluessel: primaryKey });
  const primaryEmails = Array.isArray(primaryData)
    ? primaryData.map((e: string) => sanitizeMailHeader(e, 200).toLowerCase()).filter(Boolean)
    : [];
  if (primaryEmails.length > 0) {
    return { key: primaryKey, emails: Array.from(new Set(primaryEmails)) };
  }

  if (primaryKey !== "Info_Mail_Resultate_Inbox") {
    const { data: fallbackData } = await supabase.rpc("get_system_mail_array", {
      p_schluessel: "Info_Mail_Resultate_Inbox",
    });
    const fallbackEmails = Array.isArray(fallbackData)
      ? fallbackData.map((e: string) => sanitizeMailHeader(e, 200).toLowerCase()).filter(Boolean)
      : [];
    if (fallbackEmails.length > 0) {
      return { key: "Info_Mail_Resultate_Inbox", emails: Array.from(new Set(fallbackEmails)) };
    }
  }

  return { key: primaryKey, emails: [] };
}

async function sendBundledNotifications(
  // deno-lint-ignore no-explicit-any
  supabase: any,
  params: {
    messageId: string;
    mailFrom: string;
    mailSubject: string;
    mailDateIso: string;
    items: NotificationItem[];
  }
): Promise<{ sent: number; failed: number }> {
  const { messageId, mailFrom, mailSubject, mailDateIso, items } = params;
  if (items.length === 0) {
    await supabase.rpc("record_result_mail_notification_result", {
      p_message_id: messageId,
      p_status: "not_applicable",
      p_meta: { reason: "no_notifiable_items" },
      p_error: null,
    });
    return { sent: 0, failed: 0 };
  }

  // Empfaenger pro Item aufloesen & nach sortiertem Empfaenger-Set buendeln
  const groups = new Map<string, { emails: string[]; keys: Set<string>; items: NotificationItem[] }>();
  const cache = new Map<CompetitionType, { key: string; emails: string[] }>();

  for (const it of items) {
    let rec = cache.get(it.competitionType);
    if (!rec) {
      rec = await resolveRecipients(supabase, it.competitionType);
      cache.set(it.competitionType, rec);
    }
    if (rec.emails.length === 0) continue;
    const groupKey = [...rec.emails].sort().join(",");
    let g = groups.get(groupKey);
    if (!g) {
      g = { emails: [...rec.emails].sort(), keys: new Set(), items: [] };
      groups.set(groupKey, g);
    }
    g.keys.add(rec.key);
    g.items.push(it);
  }

  if (groups.size === 0) {
    await supabase.rpc("record_result_mail_notification_result", {
      p_message_id: messageId,
      p_status: "skipped_no_recipients",
      p_meta: { item_count: items.length },
      p_error: null,
    });
    return { sent: 0, failed: 0 };
  }

  // Optional Vorlage aus document_templates laden
  let tplSubject = "[Resultate-Inbox] {summary_title} – {mail_subject}";
  let tplBody =
    "<p>Hallo zusammen</p>" +
    "<p>Im Vereinspostfach sind neue Resultate-Dateien eingetroffen:</p>" +
    "{items_summary_html}" +
    "<p><b>Absender:</b> {mail_from}<br><b>Betreff:</b> {mail_subject}<br><b>Eingang:</b> {mail_date}</p>" +
    '<p>Prüfen im Vorstandsportal: <a href="{portal_url}">{portal_url}</a></p>';
  try {
    const { data: tpl } = await supabase
      .from("document_templates")
      .select("mail_subject, mail_body")
      .eq("code", "rm_inbox_notification")
      .maybeSingle();
    if (tpl?.mail_subject) tplSubject = tpl.mail_subject;
    if (tpl?.mail_body) tplBody = tpl.mail_body;
  } catch (_) { /* Fallback-Struktur oben verwenden */ }

  let sent = 0;
  let failed = 0;
  const errors: string[] = [];
  const metaGroups: Record<string, unknown>[] = [];

  for (const group of groups.values()) {
    const summaryTitle =
      group.items.length === 1
        ? COMPETITION_LABEL[group.items[0].competitionType]
        : `${group.items.length} neue Resultate-Dateien`;

    const portalUrl = COMPETITION_PORTAL_URL[group.items[0].competitionType] || COMPETITION_PORTAL_URL.unknown;
    const rowsHtml = group.items
      .map((it) => {
        const badge = it.action === "invalid_rejected" ? "⛔ Abgelehnt (Sicherheit)" : "📬 Zur Prüfung";
        const metaTxt = [
          COMPETITION_LABEL[it.competitionType],
          it.seasonYear ? `Saison ${it.seasonYear}` : null,
          it.round ? `Runde ${it.round}` : null,
        ].filter(Boolean).join(" • ");
        const errTxt = it.errors?.length ? `<br><small style="color:#b91c1c;">${escapeHtml(it.errors.join("; "))}</small>` : "";
        return `<li><b>${escapeHtml(it.filename)}</b> — ${escapeHtml(badge)}<br><span style="color:#475569;font-size:13px;">${escapeHtml(metaTxt)}</span>${errTxt}</li>`;
      })
      .join("");
    const itemsSummaryHtml = `<ul style="margin:12px 0;padding-left:20px;line-height:1.6;">${rowsHtml}</ul>`;

    const safeMailSubject = sanitizeMailHeader(mailSubject, 160);
    const subject = sanitizeMailHeader(
      tplSubject
        .replace(/\{summary_title\}/gi, summaryTitle)
        .replace(/\{mail_subject\}/gi, safeMailSubject),
      200
    );

    const html = tplBody
      .replace(/\{items_summary_html\}/gi, () => itemsSummaryHtml)
      .replace(/\{mail_from\}/gi, () => escapeHtml(mailFrom))
      .replace(/\{mail_subject\}/gi, () => escapeHtml(safeMailSubject))
      .replace(/\{mail_date\}/gi, () => escapeHtml(mailDateIso))
      .replace(/\{portal_url\}/gi, () => escapeHtml(portalUrl));

    try {
      // Ausgehende Mail enthaelt NIEMALS eingehende Anhaenge!
      const res = await sendViaMailEngine({
        to: group.emails,
        subject,
        html,
        module: "resultate",
        referenceId: messageId,
      });
      if (res.success) {
        sent++;
        metaGroups.push({ keys: Array.from(group.keys), recipients: group.emails, items: group.items.length, ok: true });
      } else {
        failed++;
        const msg = res.error || "send-email fehlgeschlagen";
        errors.push(msg);
        metaGroups.push({ keys: Array.from(group.keys), recipients: group.emails, items: group.items.length, ok: false, error: msg });
      }
    } catch (err) {
      failed++;
      const msg = (err as Error)?.message || String(err);
      errors.push(msg);
      metaGroups.push({ keys: Array.from(group.keys), recipients: group.emails, items: group.items.length, ok: false, error: msg });
    }
  }

  const finalStatus = failed === 0 ? "sent" : sent > 0 ? "partial_failed" : "failed";
  await supabase.rpc("record_result_mail_notification_result", {
    p_message_id: messageId,
    p_status: finalStatus,
    p_meta: { groups: metaGroups },
    p_error: errors.length > 0 ? errors.join(" | ").slice(0, 900) : null,
  });

  return { sent, failed };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ success: false, error: "Nur POST ist erlaubt." }), {
      status: 405,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
  const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY") || "";
  const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  const supabase = createClient(supabaseUrl, supabaseServiceKey);

  // 1. Authentifizierung & Autorisierung (Fail-Closed — T33)
  let isAuthorized = false;
  let triggerSource: "cron" | "manual_ui" = "cron";
  let actorUid: string | null = null;
  let actorEmail: string | null = null;

  const cronSecret = req.headers.get("x-cron-secret");
  if (cronSecret) {
    const { data: validSecret } = await supabase.rpc("verify_result_mail_ingest_secret", { p_secret: cronSecret });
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
          // OR-Semantik: resultate.manage ODER jahresmeisterschaft.manage (admin eingeschlossen)
          const { data: hasPerm } = await callerClient.rpc("rbac_allows", {
            required_permissions: ["resultate.manage", "jahresmeisterschaft.manage"],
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
    return new Response(
      JSON.stringify({
        success: false,
        error: "Nicht autorisiert (resultate.manage, jahresmeisterschaft.manage oder gültiges Cron-Secret erforderlich).",
      }),
      { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }

  let requestedLookbackDays: number | null = null;
  try {
    const body = await req.json();
    if (body && typeof body.lookback_days === "number" && body.lookback_days >= 1 && body.lookback_days <= MAX_LOOKBACK_DAYS) {
      requestedLookbackDays = Math.floor(body.lookback_days);
    }
  } catch (_) { /* optionaler Body */ }

  const imapHost = Deno.env.get("IMAP_HOST") || "mail.infomaniak.com";
  const imapPort = parseInt(Deno.env.get("IMAP_PORT") || "993", 10);
  const imapUser = Deno.env.get("IMAP_USER") || Deno.env.get("SMTP_USER") || "info@sportschuetzen-muhen.ch";
  const imapPass = Deno.env.get("IMAP_PASS") || Deno.env.get("SMTP_PASS") || "";

  if (!imapUser || !imapPass) {
    return new Response(
      JSON.stringify({ success: false, error: "Infomaniak IMAP Zugangsdaten fehlen auf CT 117." }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }

  // 2. Lease holen (B-06)
  const defaultSinceDate = new Date(Date.now() - DEFAULT_LOOKBACK_DAYS * 86400 * 1000);
  const { data: lockRes, error: lockErr } = await supabase.rpc("acquire_result_mail_scan_lock", {
    p_trigger: triggerSource,
    p_actor_uid: actorUid,
    p_actor_email: actorEmail,
    p_lookback_since: defaultSinceDate.toISOString().split("T")[0],
    p_ttl_seconds: LEASE_TTL_SECONDS,
  });

  if (lockErr) {
    return new Response(JSON.stringify({ success: false, error: `Lease-Fehler: ${lockErr.message}` }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  if (!lockRes?.acquired) {
    return new Response(
      JSON.stringify({
        success: false,
        code: "SCAN_ALREADY_RUNNING",
        error: "Es läuft bereits ein Resultate-Mail-Scan. Bitte warte kurz.",
        active_run_id: lockRes?.active_run_id || null,
      }),
      { status: 409, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }

  const runId = lockRes.run_id as string;
  const leaseToken = lockRes.lease_token as string;
  let lastHeartbeatMs = Date.now();
  let processedSinceBeat = 0;

  const counters = {
    scanned_messages: 0,
    matched_messages: 0,
    recovered_uploads: 0,
    cleaned_orphans: 0,
    new_inbox_items: 0,
    duplicate_items: 0,
    rejected_attachments: 0,
    notifications_sent: 0,
    notifications_failed: 0,
  };

  const touchLeaseIfNeeded = async (force = false) => {
    if (!force && processedSinceBeat < 3 && Date.now() - lastHeartbeatMs < HEARTBEAT_INTERVAL_MS) {
      return;
    }
    const { data: hbRes, error: hbErr } = await supabase.rpc("heartbeat_result_mail_scan_lock", {
      p_run_id: runId,
      p_lease_token: leaseToken,
      p_extend_seconds: LEASE_TTL_SECONDS,
    });
    if (hbErr || hbRes?.renewed !== true) {
      throw new Error("LEASE_LOST: Scan-Lease wurde verloren — Lauf wird sauber abgebrochen.");
    }
    lastHeartbeatMs = Date.now();
    processedSinceBeat = 0;
  };

  // Catch-up-Fenster bestimmen (max. 90 Tage)
  let lookbackDays = requestedLookbackDays ?? DEFAULT_LOOKBACK_DAYS;
  if (requestedLookbackDays === null && lockRes.last_success_at) {
    const gapDays = Math.ceil((Date.now() - new Date(lockRes.last_success_at).getTime()) / 86400_000);
    if (gapDays > 25) {
      lookbackDays = Math.min(gapDays + 2, MAX_LOOKBACK_DAYS);
    }
  }
  const sinceDate = new Date(Date.now() - lookbackDays * 86400 * 1000);

  const imap = new ImapClient({ readOnly: true });
  let finalStatus: "success" | "partial_error" | "error" = "success";
  let finalError: string | null = null;
  const resultsSummary: Record<string, unknown>[] = [];

  try {
    // 3. Aktive Saison laden (KEIN new Date().getFullYear()!)
    const { data: seasonInfo, error: seasonErr } = await supabase.rpc("get_active_season_info");
    if (seasonErr || !seasonInfo) {
      throw new Error(`get_active_season_info fehlgeschlagen: ${seasonErr?.message || "leer"}`);
    }

    // 4. Stale-Upload-Recovery & Orphan-Cleanup (B-04)
    const retryUidsByFolder = new Map<string, Set<string>>();
    const { data: recRes } = await supabase.rpc("recover_stale_result_mail_uploads", { p_stale_after_seconds: 300 });
    const readyList = Array.isArray(recRes?.ready_to_verify_and_confirm) ? recRes.ready_to_verify_and_confirm : [];
    for (const rItem of readyList) {
      try {
        const { data: dlData, error: dlErr } = await supabase.storage
          .from("result-mail-inbox")
          .download(rItem.expected_storage_path);
        if (dlErr || !dlData) throw new Error(dlErr?.message || "Download fehlgeschlagen");
        const buf = new Uint8Array(await dlData.arrayBuffer());
        const actualSha = await sha256Hex(buf);
        if (actualSha === rItem.attachment_sha256) {
          await supabase.rpc("confirm_result_mail_storage_upload", {
            p_inbox_id: rItem.inbox_id,
            p_storage_path: rItem.expected_storage_path,
            p_sha256: actualSha,
          });
          counters.recovered_uploads++;
        } else {
          await supabase.storage.from("result-mail-inbox").remove([rItem.expected_storage_path]);
          await supabase.rpc("mark_result_mail_storage_failed", {
            p_inbox_id: rItem.inbox_id,
            p_error: "RECOVERY_SHA256_MISMATCH",
          });
        }
      } catch (recErr) {
        await supabase.rpc("mark_result_mail_storage_failed", {
          p_inbox_id: rItem.inbox_id,
          p_error: `RECOVERY_ERROR: ${(recErr as Error)?.message || String(recErr)}`,
        });
      }
    }

    const retryList = Array.isArray(recRes?.retry_from_imap) ? recRes.retry_from_imap : [];
    for (const ret of retryList) {
      const k = `${ret.imap_folder}:${ret.imap_uid_validity}`;
      let s = retryUidsByFolder.get(k);
      if (!s) {
        s = new Set();
        retryUidsByFolder.set(k, s);
      }
      s.add(String(ret.imap_uid));
    }

    const { data: orphanPaths } = await supabase.rpc("list_orphan_result_mail_storage_objects", {
      p_older_than_minutes: 15,
    });
    if (Array.isArray(orphanPaths) && orphanPaths.length > 0) {
      const { error: rmErr } = await supabase.storage.from("result-mail-inbox").remove(orphanPaths);
      if (!rmErr) {
        counters.cleaned_orphans = orphanPaths.length;
        await supabase.rpc("log_result_mail_orphan_cleanup", { p_paths: orphanPaths });
      }
    }

    // Aktive Mitglieder fuer Vorabgleich laden
    const { data: membersData } = await supabase
      .from("members")
      .select("person_number, first_name, last_name, address_number")
      .eq("is_active", true);
    const members: MemberLookup[] = Array.isArray(membersData) ? membersData : [];

    // 5. Strikt Read-Only IMAP-Scan (B-09)
    await imap.connect(imapHost, imapPort);
    await imap.login(imapUser, imapPass);
    const { uidValidity } = await imap.selectFolderReadOnly("INBOX");

    const rawUids = await imap.uidSearch(`SINCE ${formatImapDate(sinceDate)}`);
    // Numerisch absteigend sortieren (neueste zuerst!)
    const sortedUids = Array.from(new Set(rawUids))
      .filter((u) => /^\d+$/.test(u))
      .sort((a, b) => Number(b) - Number(a));

    const retrySet = retryUidsByFolder.get(`INBOX:${uidValidity}`) || new Set<string>();
    const combinedUids = Array.from(new Set([...Array.from(retrySet), ...sortedUids]));

    // Bereits bekannte UIDs in einer Query laden (Retry-UIDs ausnehmen)
    const { data: knownRows } = await supabase
      .from("result_mail_messages")
      .select("imap_uid")
      .eq("imap_folder", "INBOX")
      .eq("imap_uid_validity", uidValidity);
    const knownUidSet = new Set<string>((knownRows || []).map((r: { imap_uid: string }) => String(r.imap_uid)));

    const candidateUids = combinedUids
      .filter((uid) => retrySet.has(uid) || !knownUidSet.has(uid))
      .slice(0, MAX_UIDS_PER_SCAN);

    for (const uid of candidateUids) {
      await touchLeaseIfNeeded();
      counters.scanned_messages++;
      processedSinceBeat++;

      try {
        const hdrInfo = await imap.uidFetchHeaderAndSize(uid);
        if (!hdrInfo) continue;

        const hdrMap = parseHeaders(hdrInfo.rawHeaders);
        const fromRaw = sanitizeMailHeader(decodeRfc2047Header(hdrMap["from"] || ""), 500);
        const fromAddr = extractEmailAddress(fromRaw);
        const subjectRaw = sanitizeMailHeader(decodeRfc2047Header(hdrMap["subject"] || ""), 500);
        const contentTypeHdr = hdrMap["content-type"] || "";
        const rfcMsgId = (hdrMap["message-id"] || "").replace(/[<>]/g, "").trim() || null;
        const parsedDate = hdrMap["date"] ? new Date(hdrMap["date"]) : null;
        const safeMailDateIso = parsedDate && !isNaN(parsedDate.getTime()) ? parsedDate.toISOString() : new Date().toISOString();

        if (!retrySet.has(uid)) {
          if (isExcludedSystemMail(fromAddr, subjectRaw, imapUser)) continue;
          if (!matchesResultMailSubject(subjectRaw, contentTypeHdr)) continue;
        }

        counters.matched_messages++;

        // Groessen-Gate vor Voll-Download (OOM-Schutz)
        if (hdrInfo.size > MAX_RFC822_SIZE_BYTES) {
          await supabase.rpc("register_result_mail_message", {
            p_scan_run_id: runId,
            p_imap_folder: "INBOX",
            p_imap_uid_validity: uidValidity,
            p_imap_uid: uid,
            p_rfc_message_id: rfcMsgId,
            p_mail_from: fromRaw,
            p_mail_from_address: fromAddr,
            p_mail_subject: subjectRaw,
            p_mail_date: safeMailDateIso,
            p_body_excerpt: `Übersprungen: Mailgrösse ${hdrInfo.size} Bytes > Limit ${MAX_RFC822_SIZE_BYTES} Bytes.`,
            p_auth_verification: {},
            p_attachment_count: 0,
            p_ingest_status: "ignored_oversize",
          });
          continue;
        }

        const rawBytes = await imap.uidFetchRaw(uid);
        if (!rawBytes) continue;

        const fullMsg = extractMimeMessage(rawBytes, { uid, folder: "INBOX", uidValidity });
        const relevantAttachments = fullMsg.attachments.filter(
          (att) => !shouldSkipInlineOrSignatureAttachment(att)
        );
        const excerpt = fullMsg.plainText.replace(/\s+/g, " ").trim().slice(0, 500);

        const ingestStatus = relevantAttachments.length === 0 ? "ignored_no_attachments" : "ingested";
        const { data: msgRes, error: msgErr } = await supabase.rpc("register_result_mail_message", {
          p_scan_run_id: runId,
          p_imap_folder: "INBOX",
          p_imap_uid_validity: uidValidity,
          p_imap_uid: uid,
          p_rfc_message_id: fullMsg.messageId || rfcMsgId,
          p_mail_from: fullMsg.from,
          p_mail_from_address: fullMsg.fromAddress,
          p_mail_subject: fullMsg.subject,
          p_mail_date: safeMailDateIso,
          p_body_excerpt: excerpt,
          p_auth_verification: fullMsg.authVerification,
          p_attachment_count: relevantAttachments.length,
          p_ingest_status: ingestStatus,
        });

        if (msgErr || !msgRes?.message_id) {
          throw new Error(`register_result_mail_message fehlgeschlagen: ${msgErr?.message || "ohne ID"}`);
        }

        const messageId = msgRes.message_id as string;
        if (relevantAttachments.length === 0) continue;

        const notifications: NotificationItem[] = [];

        for (let attIdx = 0; attIdx < relevantAttachments.length; attIdx++) {
          await touchLeaseIfNeeded();
          const att = relevantAttachments[attIdx];
          const val = await validateResultAttachment(att.filename, att.bytes);

          if (!val.valid) {
            const { data: invRes } = await supabase.rpc("register_result_mail_attachment", {
              p_message_id: messageId,
              p_attachment_index: attIdx,
              p_original_filename: att.filename,
              p_sanitized_filename: val.sanitizedFilename,
              p_file_extension: val.extension,
              p_mime_type: val.canonicalMimeType,
              p_file_size_bytes: val.sizeBytes,
              p_attachment_sha256: val.sha256,
              p_detected_competition_type: "unknown",
              p_detected_season_year: null,
              p_detected_round: null,
              p_detected_team: null,
              p_parse_confidence: "none",
              p_parse_status: "rejected_security",
              p_parsed_payload: null,
              p_validation_errors: val.errors,
              p_security_flags: val.securityFlags,
              p_is_invalid: true,
            });
            if (invRes?.action === "invalid_rejected") {
              counters.rejected_attachments++;
              notifications.push({
                filename: val.sanitizedFilename,
                competitionType: "unknown",
                seasonYear: null,
                round: null,
                action: "invalid_rejected",
                statusHint: "invalid_attachment",
                errors: val.errors.map((e) => e.message),
              });
            }
            continue;
          }

          const parsed = await parseResultAttachment({
            bytes: att.bytes,
            extension: val.extension,
            sanitizedFilename: val.sanitizedFilename,
            mailSubject: fullMsg.subject,
            mailBodyExcerpt: excerpt,
            members,
            activeSeasonInfo: seasonInfo as ActiveSeasonInfo,
          });

          const { data: regRes, error: regErr } = await supabase.rpc("register_result_mail_attachment", {
            p_message_id: messageId,
            p_attachment_index: attIdx,
            p_original_filename: att.filename,
            p_sanitized_filename: val.sanitizedFilename,
            p_file_extension: val.extension,
            p_mime_type: val.canonicalMimeType,
            p_file_size_bytes: val.sizeBytes,
            p_attachment_sha256: val.sha256,
            p_detected_competition_type: parsed.competitionType,
            p_detected_season_year: parsed.seasonYear,
            p_detected_round: parsed.round,
            p_detected_team: parsed.detectedTeam,
            p_parse_confidence: parsed.parseConfidence,
            p_parse_status: parsed.parseStatus,
            p_parsed_payload: parsed.payload,
            p_validation_errors: [],
            p_security_flags: val.securityFlags,
            p_is_invalid: false,
          });

          if (regErr) {
            finalStatus = "partial_error";
            resultsSummary.push({ uid, attIdx, error: regErr.message });
            continue;
          }

          if (regRes?.action === "duplicate") {
            counters.duplicate_items++;
            continue;
          }
          if (!regRes?.upload_required) {
            continue;
          }

          const inboxId = regRes.inbox_id as string;
          const expectedPath = regRes.expected_storage_path as string;

          // Idempotenter Upload in privaten Bucket 'result-mail-inbox' (B-03, B-04, T45)
          try {
            const { error: upErr } = await supabase.storage
              .from("result-mail-inbox")
              .upload(expectedPath, att.bytes, {
                contentType: val.canonicalMimeType,
                upsert: false,
              });

            if (upErr) {
              const isExists = /already exists|duplicate|409/i.test(String(upErr.message || ""));
              if (!isExists) {
                throw new Error(upErr.message || "Storage-Upload fehlgeschlagen");
              }
              // 409 Already exists -> Download & SHA-256 pruefen
              const { data: exBlob, error: exErr } = await supabase.storage
                .from("result-mail-inbox")
                .download(expectedPath);
              if (exErr || !exBlob) throw new Error(exErr?.message || "Bestehendes Objekt nicht lesbar");
              const exSha = await sha256Hex(new Uint8Array(await exBlob.arrayBuffer()));
              if (exSha !== val.sha256) {
                await supabase.storage.from("result-mail-inbox").remove([expectedPath]);
                throw new Error("STORAGE_EXISTING_OBJECT_SHA256_MISMATCH");
              }
            }

            const { error: confErr } = await supabase.rpc("confirm_result_mail_storage_upload", {
              p_inbox_id: inboxId,
              p_storage_path: expectedPath,
              p_sha256: val.sha256,
            });
            if (confErr) throw new Error(confErr.message);

            counters.new_inbox_items++;
            notifications.push({
              filename: val.sanitizedFilename,
              competitionType: parsed.competitionType,
              seasonYear: parsed.seasonYear,
              round: parsed.round,
              action: "created",
              statusHint: regRes.target_status || "needs_review",
            });
            resultsSummary.push({ uid, inbox_id: inboxId, competition: parsed.competitionType, action: regRes.action });
          } catch (uploadErr) {
            finalStatus = "partial_error";
            await supabase.rpc("mark_result_mail_storage_failed", {
              p_inbox_id: inboxId,
              p_error: (uploadErr as Error)?.message || String(uploadErr),
            });
            resultsSummary.push({ uid, inbox_id: inboxId, error: (uploadErr as Error)?.message || String(uploadErr) });
          }
        }

        // Gebuendelte Benachrichtigung nach DB-Commit (T34-isoliert: Mailfehler rollt Inbox NICHT zurueck!)
        if (notifications.length > 0) {
          const mailRes = await sendBundledNotifications(supabase, {
            messageId,
            mailFrom: fullMsg.from,
            mailSubject: fullMsg.subject,
            mailDateIso: new Date(safeMailDateIso).toLocaleString("de-CH", { timeZone: "Europe/Zurich" }),
            items: notifications,
          });
          counters.notifications_sent += mailRes.sent;
          counters.notifications_failed += mailRes.failed;
        }
      } catch (msgLoopErr) {
        if (String((msgLoopErr as Error)?.message || "").includes("LEASE_LOST")) {
          throw msgLoopErr;
        }
        finalStatus = "partial_error";
        resultsSummary.push({ uid, error: (msgLoopErr as Error)?.message || String(msgLoopErr) });
      }
    }

    return new Response(
      JSON.stringify({
        success: true,
        run_id: runId,
        mailbox: imapUser,
        lookback_days: lookbackDays,
        status: finalStatus,
        counters,
        results: resultsSummary,
      }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (err) {
    finalStatus = "error";
    finalError = (err as Error)?.message || String(err);
    console.error("Fehler in process-result-mails:", finalError);
    return new Response(
      JSON.stringify({ success: false, run_id: runId, error: finalError, counters }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } finally {
    await imap.close();
    try {
      await supabase.rpc("finish_result_mail_scan_lock", {
        p_run_id: runId,
        p_lease_token: leaseToken,
        p_status: finalStatus,
        p_counters: counters,
        p_error: finalError,
      });
    } catch (finErr) {
      console.error("Konnte Scan-Lease nicht abschliessen:", finErr);
    }
  }
});
