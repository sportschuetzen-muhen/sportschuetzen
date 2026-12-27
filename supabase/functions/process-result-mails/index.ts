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

interface NotificationEntryPreview {
  person_number?: string;
  name?: string;
  raw_name?: string;
  stellung?: string;
  match_status?: string;
  points?: number;
  rounds?: Record<string, { team?: string; points?: number; p1?: number | null; p2?: number | null }>;
}

interface NotificationItem {
  filename: string;
  competitionType: CompetitionType;
  seasonYear: number | null;
  round: number | null;
  detectedTeam?: string | null;
  parseStatus?: string;
  entries?: NotificationEntryPreview[];
  warnings?: string[];
  action: "created" | "invalid_rejected";
  statusHint: string;
  errors?: string[];
}

const MAX_PREVIEW_ROWS = 50;
const MAX_ORIGINAL_MAIL_CHARS = 4000;

function formatTeamLabel(rawTeam: string): string {
  const trimmed = String(rawTeam || "").trim();
  if (!trimmed) return "";
  if (/^\d+$/.test(trimmed)) return `Muhen ${trimmed}`;
  return trimmed;
}

function formatChInt(n: number): string {
  const rounded = Math.round(n);
  const sign = rounded < 0 ? "-" : "";
  const digits = String(Math.abs(rounded));
  return sign + digits.replace(/\B(?=(\d{3})+(?!\d))/g, "'");
}

function formatWarningText(code: string): string {
  const raw = String(code || "").trim();
  if (!raw) return "";
  if (raw === "SEASON_YEAR_MISMATCH_WITH_ACTIVE") {
    return "Saisonjahr weicht von der aktuell aktiven Saison ab";
  }
  if (raw === "ROUND_NOT_DETECTED") {
    return "Runde konnte nicht eindeutig erkannt werden";
  }
  const mUnmatched = raw.match(/^UNMATCHED_SHOOTERS:(\d+)$/);
  if (mUnmatched) {
    return `${mUnmatched[1]} Schütze(n) nicht eindeutig zugeordnet`;
  }
  if (raw === "PDF_SCAN_OR_EMPTY_TEXT") {
    return "PDF enthält keinen auslesbaren Text (Scan) – bitte im Portal prüfen";
  }
  if (raw === "UNSUPPORTED_PDF_LAYOUT") {
    return "PDF-Layout nicht automatisch erkannt – bitte im Portal prüfen";
  }
  if (raw === "UNCLASSIFIED_ATTACHMENT") {
    return "Wettbewerb nicht automatisch erkannt – bitte im Portal zuordnen";
  }
  const mGrenzSum = raw.match(/^GRENZLAND_SUM_MISMATCH_(.+)$/);
  if (mGrenzSum) {
    return `Summenabweichung erkannt (${mGrenzSum[1]})`;
  }
  if (/^PDF_TEXT_EXTRACTION_UNAVAILABLE:/.test(raw)) {
    return "PDF-Text konnte nicht ausgelesen werden – bitte im Portal prüfen";
  }
  const mInvalidPts = raw.match(/^INVALID_POINTS_RANGE:\s*(.+)$/);
  if (mInvalidPts) {
    return `Ungewöhnlicher Punktwert: ${mInvalidPts[1]}`;
  }
  return raw;
}

function getEntryPrimaryTeam(entry: NotificationEntryPreview, fallbackTeam: string): string {
  const rounds = entry.rounds && typeof entry.rounds === "object" ? Object.entries(entry.rounds) : [];
  rounds.sort((a, b) => Number(a[0]) - Number(b[0]));
  for (const [, rv] of rounds) {
    const lbl = formatTeamLabel(rv?.team || "");
    if (lbl) return lbl;
  }
  return formatTeamLabel(fallbackTeam);
}

function renderWarningsBoxHtml(warnings?: string[]): string {
  const items = Array.isArray(warnings)
    ? warnings.map((w) => formatWarningText(w)).filter(Boolean)
    : [];
  if (items.length === 0) return "";
  const lines = items.map((txt) => `• ${escapeHtml(txt)}`).join("<br>");
  return (
    `<div style="margin-top:6px;padding:7px 10px;background-color:#fffbeb;border:1px solid #fde68a;border-left:3px solid #f59e0b;font-size:12px;line-height:1.45;color:#92400e;font-family:'Segoe UI',Arial,Helvetica,sans-serif;">` +
    `<b>Hinweise:</b><br>${lines}` +
    `</div>`
  );
}

function renderResultPreviewHtml(it: NotificationItem): string {
  if (it.action !== "created") return "";
  const rawEntries = Array.isArray(it.entries) ? it.entries : [];
  const warningsHtml = renderWarningsBoxHtml(it.warnings);

  if (rawEntries.length === 0) {
    return (
      `<div style="margin-top:6px;font-size:12.5px;color:#64748b;font-style:italic;font-family:'Segoe UI',Arial,Helvetica,sans-serif;">` +
      `Keine Resultatzeilen automatisch erkannt – bitte Originaldatei im Vorstandsportal prüfen.` +
      `</div>` +
      warningsHtml
    );
  }

  const comp = it.competitionType;
  const fallbackTeam = it.detectedTeam || "";

  // Stabile Sortierung (ohne Originaldaten zu mutieren)
  const indexed = rawEntries.map((entry, idx) => ({ entry, idx }));
  if (comp === "sgm") {
    const posRank = (s?: string) => {
      const low = String(s || "").toLowerCase();
      if (low.includes("liegend")) return 0;
      if (low.includes("kniend")) return 1;
      return 2;
    };
    indexed.sort((a, b) => {
      const pa = posRank(a.entry.stellung);
      const pb = posRank(b.entry.stellung);
      if (pa !== pb) return pa - pb;
      const na = String(a.entry.name || a.entry.raw_name || "");
      const nb = String(b.entry.name || b.entry.raw_name || "");
      return na.localeCompare(nb, "de-CH") || (a.idx - b.idx);
    });
  } else if (comp === "smm" || comp === "grenzland") {
    const hasAnyTeam = indexed.some(({ entry }) => Boolean(getEntryPrimaryTeam(entry, fallbackTeam)));
    if (hasAnyTeam) {
      indexed.sort((a, b) => {
        const ta = getEntryPrimaryTeam(a.entry, fallbackTeam);
        const tb = getEntryPrimaryTeam(b.entry, fallbackTeam);
        if (ta !== tb) return ta.localeCompare(tb, "de-CH", { numeric: true });
        return a.idx - b.idx;
      });
    }
  }
  const sortedEntries = indexed.map((x) => x.entry);

  // Team-/Gruppentotale ueber ALLE Zeilen berechnen (vor Truncation auf 50 Zeilen)
  const totalCount = sortedEntries.length;
  const matchedCount = sortedEntries.filter((e) => Boolean(e.person_number)).length;
  const unmatchedCount = totalCount - matchedCount;

  const teamTotals = new Map<string, { team: string; round: string; count: number; sum: number }>();
  const allRoundKeys = new Set<string>();

  if (comp === "smm" || comp === "sgm" || comp === "grenzland") {
    const defaultTeamLabel = comp === "smm" ? "Ohne Team" : "Gruppe";
    for (const e of sortedEntries) {
      const rObj = e.rounds && typeof e.rounds === "object" ? e.rounds : {};
      for (const [rndKey, rv] of Object.entries(rObj)) {
        if (!rv || typeof rv !== "object") continue;
        const teamLbl = formatTeamLabel(rv.team || "") || formatTeamLabel(fallbackTeam) || defaultTeamLabel;
        let pts: number | null = null;
        if (comp === "smm") {
          if (typeof rv.points === "number" && !isNaN(rv.points)) pts = rv.points;
        } else if (comp === "sgm") {
          if (rv.p1 !== null && rv.p1 !== undefined || rv.p2 !== null && rv.p2 !== undefined) {
            pts = (Number(rv.p1) || 0) + (Number(rv.p2) || 0);
          }
        } else if (comp === "grenzland") {
          if (rv.p1 !== null && rv.p1 !== undefined && !isNaN(Number(rv.p1))) pts = Number(rv.p1);
        }
        if (pts === null) continue;
        allRoundKeys.add(rndKey);
        const aggKey = `${teamLbl}\u0000${rndKey}`;
        const cur = teamTotals.get(aggKey);
        if (cur) {
          cur.count += 1;
          cur.sum += pts;
        } else {
          teamTotals.set(aggKey, { team: teamLbl, round: rndKey, count: 1, sum: pts });
        }
      }
    }
  }

  const singleRoundSmm = comp === "smm" && allRoundKeys.size <= 1;
  const totalParts = Array.from(teamTotals.values())
    .sort((a, b) => a.team.localeCompare(b.team, "de-CH", { numeric: true }) || (Number(a.round) - Number(b.round)))
    .map((t) => {
      const label = singleRoundSmm ? `${t.team} (${t.count})` : `${t.team} · R${t.round} (${t.count})`;
      return `${escapeHtml(label)}: <b>${escapeHtml(formatChInt(t.sum))} Pkt</b>`;
    });

  // Tabelle rendern (Outlook-kompatibel, streng ohne Lizenznummer & ohne person_number!)
  const thStyle =
    "padding:5px 7px;background-color:#f1f5f9;border-bottom:1px solid #cbd5e1;font-weight:bold;color:#334155;font-size:12px;";
  const tdBaseStyle = "padding:4px 7px;border-bottom:1px solid #e2e8f0;font-size:12.5px;color:#1e293b;vertical-align:top;";

  let headerRow = "";
  let colSpan = 3;
  if (comp === "smm") {
    colSpan = 4;
    headerRow =
      `<th align="left" style="${thStyle}">Schütze</th>` +
      `<th align="left" style="${thStyle}">Team</th>` +
      `<th align="right" style="${thStyle}">Resultat</th>` +
      `<th align="left" style="${thStyle}">Abgleich</th>`;
  } else if (comp === "sgm") {
    colSpan = 4;
    headerRow =
      `<th align="left" style="${thStyle}">Schütze</th>` +
      `<th align="left" style="${thStyle}">Stellung</th>` +
      `<th align="left" style="${thStyle}">Resultate</th>` +
      `<th align="left" style="${thStyle}">Abgleich</th>`;
  } else if (comp === "grenzland") {
    colSpan = 4;
    headerRow =
      `<th align="left" style="${thStyle}">Schütze</th>` +
      `<th align="left" style="${thStyle}">Gruppe</th>` +
      `<th align="right" style="${thStyle}">Resultat</th>` +
      `<th align="left" style="${thStyle}">Abgleich</th>`;
  } else {
    colSpan = 3;
    headerRow =
      `<th align="left" style="${thStyle}">Schütze</th>` +
      `<th align="right" style="${thStyle}">Punkte</th>` +
      `<th align="left" style="${thStyle}">Abgleich</th>`;
  }

  const visibleEntries = sortedEntries.slice(0, MAX_PREVIEW_ROWS);
  const bodyRows = visibleEntries
    .map((e, rowIdx) => {
      const rowBg = rowIdx % 2 === 1 ? "background-color:#f8fafc;" : "";
      const shooterName = escapeHtml(e.name || e.raw_name || "–");
      const matchCell = e.person_number
        ? `<span style="color:#15803d;">&#10003; Zugeordnet</span>`
        : `<span style="color:#b91c1c;font-weight:bold;">&#9888;&#65039; Nicht zugeordnet</span>`;

      const roundPairs = e.rounds && typeof e.rounds === "object"
        ? Object.entries(e.rounds).sort((a, b) => Number(a[0]) - Number(b[0]))
        : [];

      if (comp === "smm") {
        const teamLbl = getEntryPrimaryTeam(e, fallbackTeam) || "–";
        const resTxt = roundPairs.length > 0
          ? roundPairs
              .map(([rk, rv]) => {
                const pts = rv?.points !== undefined && rv?.points !== null ? String(rv.points) : "–";
                return roundPairs.length > 1 ? `R${rk}: ${pts}` : pts;
              })
              .join(", ")
          : "–";
        return (
          `<tr style="${rowBg}">` +
          `<td style="${tdBaseStyle}">${shooterName}</td>` +
          `<td style="${tdBaseStyle}">${escapeHtml(teamLbl)}</td>` +
          `<td align="right" style="${tdBaseStyle}white-space:nowrap;font-weight:bold;">${escapeHtml(resTxt)}</td>` +
          `<td style="${tdBaseStyle}white-space:nowrap;">${matchCell}</td>` +
          `</tr>`
        );
      }

      if (comp === "sgm") {
        const stellungTxt = e.stellung ? escapeHtml(e.stellung) : "–";
        const resTxt = roundPairs.length > 0
          ? roundPairs
              .map(([rk, rv]) => {
                const p1 = rv?.p1 ?? null;
                const p2 = rv?.p2 ?? null;
                const hasAny = p1 !== null || p2 !== null;
                const sum = hasAny ? (Number(p1) || 0) + (Number(p2) || 0) : null;
                const p1Str = p1 !== null ? String(p1) : "–";
                const p2Str = p2 !== null ? String(p2) : "–";
                return sum !== null ? `R${rk}: ${p1Str}+${p2Str} (${sum})` : `R${rk}: –`;
              })
              .join(", ")
          : "–";
        return (
          `<tr style="${rowBg}">` +
          `<td style="${tdBaseStyle}">${shooterName}</td>` +
          `<td style="${tdBaseStyle}">${stellungTxt}</td>` +
          `<td style="${tdBaseStyle}">${escapeHtml(resTxt)}</td>` +
          `<td style="${tdBaseStyle}white-space:nowrap;">${matchCell}</td>` +
          `</tr>`
        );
      }

      if (comp === "grenzland") {
        const grpLbl = getEntryPrimaryTeam(e, fallbackTeam) || "–";
        const resTxt = roundPairs.length > 0
          ? roundPairs
              .map(([rk, rv]) => {
                const pts = rv?.p1 !== undefined && rv?.p1 !== null ? String(rv.p1) : "–";
                return roundPairs.length > 1 ? `R${rk}: ${pts}` : pts;
              })
              .join(", ")
          : "–";
        return (
          `<tr style="${rowBg}">` +
          `<td style="${tdBaseStyle}">${shooterName}</td>` +
          `<td style="${tdBaseStyle}">${escapeHtml(grpLbl)}</td>` +
          `<td align="right" style="${tdBaseStyle}white-space:nowrap;font-weight:bold;">${escapeHtml(resTxt)}</td>` +
          `<td style="${tdBaseStyle}white-space:nowrap;">${matchCell}</td>` +
          `</tr>`
        );
      }

      const ptsTxt = e.points !== undefined && e.points !== null ? String(e.points) : "–";
      return (
        `<tr style="${rowBg}">` +
        `<td style="${tdBaseStyle}">${shooterName}</td>` +
        `<td align="right" style="${tdBaseStyle}white-space:nowrap;font-weight:bold;">${escapeHtml(ptsTxt)}</td>` +
        `<td style="${tdBaseStyle}white-space:nowrap;">${matchCell}</td>` +
        `</tr>`
      );
    })
    .join("");

  const overflowRow = sortedEntries.length > MAX_PREVIEW_ROWS
    ? `<tr><td colspan="${colSpan}" style="padding:6px 7px;background-color:#f8fafc;color:#475569;font-size:12px;font-style:italic;">… und ${sortedEntries.length - MAX_PREVIEW_ROWS} weitere Einträge (vollständige Liste im Vorstandsportal)</td></tr>`
    : "";

  const totalLabel = comp === "smm" ? "Teamtotal:" : "Gruppentotal:";
  const totalLineHtml = totalParts.length > 0
    ? `<b>${totalLabel}</b> ${totalParts.join(" &nbsp;|&nbsp; ")}<br>`
    : "";
  const matchSummaryTxt =
    `Erkannt: ${totalCount} ${totalCount === 1 ? "Schütze" : "Schützen"} ` +
    `(${matchedCount} zugeordnet${unmatchedCount > 0 ? `, ${unmatchedCount} offen` : ""})`;

  return (
    `<table role="presentation" width="100%" cellpadding="5" cellspacing="0" border="0" ` +
    `style="width:100%;border-collapse:collapse;margin:8px 0 6px 0;font-size:13px;font-family:'Segoe UI',Arial,Helvetica,sans-serif;border:1px solid #cbd5e1;">` +
    `<thead><tr>${headerRow}</tr></thead>` +
    `<tbody>${bodyRows}${overflowRow}</tbody>` +
    `</table>` +
    `<div style="background-color:#f8fafc;border:1px solid #e2e8f0;padding:7px 10px;font-size:12.5px;line-height:1.5;color:#1e293b;margin-top:4px;font-family:'Segoe UI',Arial,Helvetica,sans-serif;">` +
    `${totalLineHtml}${escapeHtml(matchSummaryTxt)}` +
    `</div>` +
    warningsHtml
  );
}

function renderOriginalMailBlockHtml(params: {
  mailFrom: string;
  mailTo: string;
  mailCc?: string;
  mailSubject: string;
  mailDateDisplay: string;
  mailPlainText: string;
}): string {
  const { mailFrom, mailTo, mailCc, mailSubject, mailDateDisplay, mailPlainText } = params;
  const normalized = String(mailPlainText || "").replace(/\r\n/g, "\n").replace(/\r/g, "\n").trim();
  let bodyHtml = `<span style="color:#64748b;font-style:italic;">(Kein Nachrichtentext enthalten)</span>`;
  if (normalized) {
    const truncated = normalized.length > MAX_ORIGINAL_MAIL_CHARS
      ? `${normalized.slice(0, MAX_ORIGINAL_MAIL_CHARS).trimEnd()}\n\n… [Nachricht gekürzt]`
      : normalized;
    bodyHtml = escapeHtml(truncated).replace(/\n/g, "<br>");
  }

  const effectiveTo = String(mailTo || "").trim() || "info@sportschuetzen-muhen.ch";
  const effectiveCc = String(mailCc || "").trim();
  const ccLineHtml = effectiveCc ? `<b>Cc:</b> ${escapeHtml(effectiveCc)}<br>` : "";

  return (
    `<hr style="border:none;border-top:1px solid #cbd5e1;margin:22px 0 14px 0;">` +
    `<div style="border-left:3px solid #cbd5e1;padding-left:12px;color:#475569;font-size:13px;line-height:1.5;font-family:'Segoe UI',Arial,Helvetica,sans-serif;">` +
    `<div style="font-weight:bold;color:#334155;margin-bottom:6px;">Ursprüngliche Nachricht</div>` +
    `<div style="font-size:12.5px;margin-bottom:10px;">` +
    `<b>Von:</b> ${escapeHtml(mailFrom || "–")}<br>` +
    `<b>Gesendet:</b> ${escapeHtml(mailDateDisplay || "–")}<br>` +
    `<b>An:</b> ${escapeHtml(effectiveTo)}<br>` +
    `${ccLineHtml}` +
    `<b>Betreff:</b> ${escapeHtml(mailSubject || "–")}` +
    `</div>` +
    `<div style="color:#334155;">${bodyHtml}</div>` +
    `</div>`
  );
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
    mailTo: string;
    mailCc?: string;
    mailSubject: string;
    mailDateIso: string;
    mailPlainText: string;
    items: NotificationItem[];
  }
): Promise<{ sent: number; failed: number }> {
  const { messageId, mailFrom, mailTo, mailCc, mailSubject, mailDateIso, mailPlainText, items } = params;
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
    "<p>Im Vereinspostfach <b>info@sportschuetzen-muhen.ch</b> sind neue Resultate-Dateien eingetroffen und stehen in der <b>Prüf-Inbox</b> zur manuellen Kontrolle bereit (es wurden noch keine Resultate automatisch verbucht):</p>" +
    "{items_summary_html}" +
    '<p>Bitte prüfe die Vorschläge direkt im Vorstandsportal: <a href="{portal_url}">{portal_url}</a></p>' +
    "<p>Automatisches System – Sportschützen Muhen</p>" +
    "{original_mail_html}";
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
    const itemsSummaryHtml = group.items
      .map((it) => {
        const badge = it.action === "invalid_rejected" ? "⛔ Abgelehnt (Sicherheit)" : "📬 Zur Prüfung";
        const metaTxt = [
          COMPETITION_LABEL[it.competitionType],
          it.seasonYear ? `Saison ${it.seasonYear}` : null,
          it.round ? `Runde ${it.round}` : null,
        ].filter(Boolean).join(" • ");
        const errTxt = it.errors?.length
          ? `<div style="margin-top:6px;color:#b91c1c;font-size:12.5px;">${escapeHtml(it.errors.join("; "))}</div>`
          : "";
        const previewHtml = it.action === "created" ? renderResultPreviewHtml(it) : "";
        return (
          `<div style="margin:12px 0;padding:10px 12px;border:1px solid #e2e8f0;background-color:#ffffff;font-family:'Segoe UI',Arial,Helvetica,sans-serif;">` +
          `<div style="font-size:14px;color:#0f172a;"><b>${escapeHtml(it.filename)}</b> — ${escapeHtml(badge)}</div>` +
          `<div style="color:#475569;font-size:12.5px;margin-top:2px;">${escapeHtml(metaTxt)}</div>` +
          `${errTxt}${previewHtml}` +
          `</div>`
        );
      })
      .join("");

    const safeMailSubject = sanitizeMailHeader(mailSubject, 160);
    const subject = sanitizeMailHeader(
      tplSubject
        .replace(/\{summary_title\}/gi, summaryTitle)
        .replace(/\{mail_subject\}/gi, safeMailSubject),
      200
    );

    const originalMailHtml = renderOriginalMailBlockHtml({
      mailFrom,
      mailTo,
      mailCc,
      mailSubject: safeMailSubject,
      mailDateDisplay: mailDateIso,
      mailPlainText,
    });

    const hasOriginalPlaceholder = /\{original_mail_html\}/i.test(tplBody);
    let html = tplBody
      .replace(/\{items_summary_html\}/gi, () => itemsSummaryHtml)
      .replace(/\{original_mail_html\}/gi, () => originalMailHtml)
      .replace(/\{mail_from\}/gi, () => escapeHtml(mailFrom))
      .replace(/\{mail_subject\}/gi, () => escapeHtml(safeMailSubject))
      .replace(/\{mail_date\}/gi, () => escapeHtml(mailDateIso))
      .replace(/\{portal_url\}/gi, () => escapeHtml(portalUrl));

    if (!hasOriginalPlaceholder) {
      html += originalMailHtml;
    }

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
              detectedTeam: parsed.detectedTeam,
              parseStatus: parsed.parseStatus,
              entries: Array.isArray(parsed.payload?.entries)
                ? (parsed.payload.entries as NotificationEntryPreview[])
                : [],
              warnings: Array.isArray(parsed.payload?.warnings)
                ? (parsed.payload.warnings as string[])
                : [],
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
            mailTo: fullMsg.to || imapUser,
            mailCc: fullMsg.cc || "",
            mailSubject: fullMsg.subject,
            mailDateIso: new Date(safeMailDateIso).toLocaleString("de-CH", { timeZone: "Europe/Zurich" }),
            mailPlainText: fullMsg.plainText || "",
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
