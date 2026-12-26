// supabase/functions/process-bank-mails/index.ts
// ==============================================================================
// Automatischer Bank-Mail-Eingang (Raiffeisen -> Vermietung Schützenstube)
// Edge Function für Supabase (Infomaniak IMAP)
//
// Features:
// - Nutzt den gemeinsamen TLS-IMAP-Client (../_shared/imap-client.ts)
// - Unterstützt seiteneffektfreien dry_run: true Modus für Regressionstests (B-10, T44)
// - Legt vollständige Ordnerstruktur unter 'Vermietungen/' inkl. IMAP SUBSCRIBE
//   & Modified-UTF-7 an (Raiffeisen/Verarbeitet, Raiffeisen/Fehler, Anfragen,
//   Mietverträge, Zahlung erhalten, Stornierungen, Info Wirtschaftsteam, Mahnungen)
// - Scannt 'Vermietungen/Raiffeisen' (sowie übergangsweise altes 'Raiffeisen') und
//   'INBOX' (FROM noreply@ebanking.raiffeisen.ch AND SUBJECT Gutschrift)
// - Parst Vertragsnummer (z.B. V-2026-0050) und Gutschriftsbetrag + 3-Punkte-Fallback
// - Verbucht via RPC confirm_rental_payment() in Supabase (Single Source of Truth)
// - Sendet Bestätigungsmail (vm_bestaetigung) an Mieter & vm_info_wirtschaft an Wirtschaftsteam
// - Verschiebt Bank-Mail per IMAP MOVE nach 'Vermietungen/Raiffeisen/Verarbeitet' bzw. '.../Fehler'
// - Erstellt Rapport (vm_bank_report) an Verteiler Info_Mail_Bank_Eingang
// - Räumt erledigte Vermietungs-Info-Mails in 'INBOX' nach 7 Tagen automatisch
//   in die passenden Unterordner unter 'Vermietungen/' auf (Warn-/Alarm-Mails bleiben in INBOX)
// ==============================================================================

import { corsHeaders } from "../_shared/cors.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.8";
import {
  loadRentalSettings,
  renderRentalMail,
  sendViaMailEngine,
} from "../_shared/rental-mail.ts";
import {
  bytesToLatin1,
  decodeRfc2047Header,
  encodeImapUtf7,
  extractEmailAddress,
  extractMailAuthMeta,
  extractMimeTextParts,
  htmlToPlainText,
  ImapBankClient,
  parseAllHeaders,
  parseHeaders,
  type ParsedEmailMessage,
  splitHeaderAndBody,
} from "../_shared/imap-client.ts";
import {
  ALL_RENTAL_FOLDERS,
  ARCHIVE_AFTER_DAYS,
  classifyRentalInboxMail,
  FOLDER_DONE,
  FOLDER_ERROR,
  FOLDER_QUEUE,
  formatImapDate,
  LEGACY_FOLDER_QUEUE,
  parseRaiffeisenMail,
} from "../_shared/bank-mail-parser.ts";

function parseRawRfc822Email(
  rawBytes: Uint8Array,
  meta: { uid: string; folder: string; uidValidity: string }
): ParsedEmailMessage {
  const rawStr = bytesToLatin1(rawBytes);
  const { headerBlock } = splitHeaderAndBody(rawStr);
  const headers = parseHeaders(headerBlock);
  const allHeaders = parseAllHeaders(headerBlock);

  const outPlain: string[] = [];
  const outHtml: string[] = [];
  extractMimeTextParts(rawStr, outPlain, outHtml);

  let plainText = outPlain.join("\n").trim();
  if (!plainText && outHtml.length > 0) {
    plainText = htmlToPlainText(outHtml.join("\n"));
  }

  const rawMsgId = (headers["message-id"] || "").replace(/[<>]/g, "").trim();
  const decodedFrom = decodeRfc2047Header(headers["from"] || "");

  return {
    uid: meta.uid,
    folder: meta.folder,
    uidValidity: meta.uidValidity,
    messageId: rawMsgId,
    from: decodedFrom,
    fromAddress: extractEmailAddress(decodedFrom),
    subject: decodeRfc2047Header(headers["subject"] || ""),
    dateStr: headers["date"] || "",
    plainText,
    authVerification: extractMailAuthMeta(allHeaders, decodedFrom),
  };
}

async function buildIngestKey(msg: ParsedEmailMessage): Promise<string> {
  if (msg.messageId) {
    const candidate = `imap-msgid:${msg.messageId}`;
    if (candidate.length <= 250) return candidate;
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(msg.messageId));
    const hex = Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("");
    return `imap-sha256:${hex}`;
  }
  return `imap:${msg.folder}:${msg.uidValidity}:${msg.uid}`.slice(0, 250);
}

async function archiveOldRentalInfoMails(
  imap: ImapBankClient,
  clubEmail: string
): Promise<{ uid: string; subject: string; target: string }[]> {
  const archived: { uid: string; subject: string; target: string }[] = [];
  const cutoff = new Date(Date.now() - ARCHIVE_AFTER_DAYS * 86400 * 1000);
  const beforeStr = formatImapDate(cutoff);

  await imap.selectFolder("INBOX");
  const uids = await imap.uidSearch(`FROM "${clubEmail}" BEFORE ${beforeStr}`);
  if (uids.length === 0) return archived;

  const recentCandidates = [...uids].reverse().slice(0, 200);
  const expectedSender = clubEmail.trim().toLowerCase();

  for (const uid of recentCandidates) {
    if (archived.length >= 50) break;
    try {
      const rawHdr = await imap.uidFetchHeaders(uid);
      if (!rawHdr) continue;

      const headers = parseHeaders(rawHdr);
      const rawFrom = decodeRfc2047Header(headers["from"] || "");
      const fromAddr = extractEmailAddress(rawFrom);
      if (fromAddr !== expectedSender) continue;

      const subject = decodeRfc2047Header(headers["subject"] || "");
      const target = classifyRentalInboxMail(subject);
      if (!target) continue;

      await imap.uidMove(uid, target);
      archived.push({ uid, subject: subject.slice(0, 120), target });
    } catch (uidErr) {
      console.warn(`Warnung beim Archivieren von INBOX UID ${uid}:`, uidErr);
    }
  }

  return archived;
}

// ==============================================================================
// HTTP Handler
// ==============================================================================
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
  const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY") || "";
  const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  const supabase = createClient(supabaseUrl, supabaseServiceKey);

  // Authentifizierungsprüfung:
  // 1. Cron-Aufruf mit x-cron-secret (wird über verify_bank_ingest_secret im Vault geprüft)
  // 2. ODER Service-Role-Bearer-Token (strikter nicht-leerer Vergleich)
  // 3. ODER Autorisierter Benutzer mit vermietung.manage via public.rbac_allows()
  const cronSecret = req.headers.get("x-cron-secret");
  let isAuthorized = false;

  if (cronSecret) {
    const { data: validSecret } = await supabase.rpc("verify_bank_ingest_secret", { p_secret: cronSecret });
    if (validSecret === true) isAuthorized = true;
  }

  const authHeader = (req.headers.get("Authorization") || "").trim();
  if (!isAuthorized && supabaseServiceKey && authHeader === `Bearer ${supabaseServiceKey}`) {
    isAuthorized = true;
  }

  if (!isAuthorized && authHeader) {
    const token = authHeader.replace(/^Bearer\s+/i, "").trim();
    if (token && (!supabaseAnonKey || token !== supabaseAnonKey)) {
      const { data: userRes } = await supabase.auth.getUser(token);
      if (userRes?.user) {
        if (supabaseAnonKey) {
          const callerClient = createClient(supabaseUrl, supabaseAnonKey, {
            global: { headers: { Authorization: `Bearer ${token}` } },
            auth: { persistSession: false },
          });
          const { data: hasPerm } = await callerClient.rpc("rbac_allows", {
            required_permissions: ["vermietung.manage"],
          });
          if (hasPerm === true) isAuthorized = true;
        } else {
          const { data: isDeact } = await supabase.rpc("is_deactivated_admin", { p_uid: userRes.user.id });
          if (isDeact !== true) {
            const { data: roles } = await supabase.from("user_roles").select("role").eq("user_id", userRes.user.id);
            const roleList = (roles || []).map((r: { role?: string }) => String(r.role || "").toLowerCase()).filter(Boolean);
            if (roleList.includes("admin")) {
              isAuthorized = true;
            } else if (roleList.length > 0) {
              const { data: perms } = await supabase.from("role_permissions").select("permission").in("role", roleList);
              const permSet = new Set((perms || []).map((p: { permission?: string }) => String(p.permission || "")));
              if (permSet.has("*") || permSet.has("vermietung.manage")) isAuthorized = true;
            }
          }
        }
      }
    }
  }

  if (!isAuthorized) {
    return new Response(JSON.stringify({ success: false, error: "Nicht autorisiert (vermietung.manage erforderlich)." }), {
      status: 403,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  // Optionalen JSON-Body lesen (dry_run für seiteneffektfreien Regressionstest T44)
  let isDryRun = false;
  try {
    if (req.method === "POST") {
      const body = await req.json();
      if (body && body.dry_run === true) isDryRun = true;
    }
  } catch (_) {
    // Leerer oder nicht-JSON Body -> produktiver Standardlauf
  }

  // Infomaniak IMAP Credentials (Fallback auf SMTP_USER / SMTP_PASS)
  const imapHost = Deno.env.get("IMAP_HOST") || "mail.infomaniak.com";
  const imapPort = parseInt(Deno.env.get("IMAP_PORT") || "993", 10);
  const imapUser = Deno.env.get("IMAP_USER") || Deno.env.get("SMTP_USER") || "info@sportschuetzen-muhen.ch";
  const imapPass = Deno.env.get("IMAP_PASS") || Deno.env.get("SMTP_PASS") || "";

  if (!imapUser || !imapPass) {
    return new Response(
      JSON.stringify({
        success: false,
        error: "Infomaniak IMAP Zugangsdaten fehlen auf CT 117 (IMAP_USER/SMTP_USER, IMAP_PASS/SMTP_PASS).",
      }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }

  // B-10 / T44: Strikt seiteneffektfreier Dry-Run (readOnly: true, EXAMINE, 0 DB-Writes, 0 Mails, 0 Moves)
  if (isDryRun) {
    const sentCommands: string[] = [];
    const dryImap = new ImapBankClient({
      readOnly: true,
      onCommand: (cmd) => sentCommands.push(cmd),
    });
    try {
      await dryImap.connect(imapHost, imapPort);
      await dryImap.login(imapUser, imapPass);
      const folders = await dryImap.listFolders();
      const folderSet = new Set(folders.map((f) => f.toLowerCase()));
      const utf7Checks = ALL_RENTAL_FOLDERS.map((f) => ({
        folder: f,
        encoded: encodeImapUtf7(f),
        exists: folderSet.has(encodeImapUtf7(f).toLowerCase()),
      }));

      let candidateCount = 0;
      const folderCounts: Record<string, number> = {};
      const scanSpecs: { folder: string; criteria: string }[] = [];
      if (folderSet.has(encodeImapUtf7(FOLDER_QUEUE).toLowerCase())) {
        scanSpecs.push({ folder: FOLDER_QUEUE, criteria: "ALL" });
      }
      if (folderSet.has(encodeImapUtf7(LEGACY_FOLDER_QUEUE).toLowerCase())) {
        scanSpecs.push({ folder: LEGACY_FOLDER_QUEUE, criteria: "ALL" });
      }
      scanSpecs.push({
        folder: "INBOX",
        criteria: `FROM "noreply@ebanking.raiffeisen.ch" SUBJECT "Gutschrift"`,
      });

      for (const spec of scanSpecs) {
        await dryImap.selectFolderReadOnly(spec.folder);
        const uids = await dryImap.uidSearch(spec.criteria);
        folderCounts[spec.folder] = uids.length;
        candidateCount += uids.length;
      }

      return new Response(
        JSON.stringify({
          success: true,
          dry_run: true,
          mailbox: imapUser,
          total_folders: folders.length,
          existing_rental_folders: utf7Checks,
          candidate_count: candidateCount,
          folder_counts: folderCounts,
          commands: sentCommands,
        }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    } catch (err) {
      return new Response(
        JSON.stringify({ success: false, dry_run: true, error: (err as Error)?.message || String(err) }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    } finally {
      await dryImap.close();
    }
  }

  const imap = new ImapBankClient();
  try {
    await imap.connect(imapHost, imapPort);
    await imap.login(imapUser, imapPass);

    const existingFolders = new Set((await imap.listFolders()).map((f) => f.toLowerCase()));
    let subscribedFolders = new Set<string>();
    try {
      subscribedFolders = new Set((await imap.listSubscribedFolders()).map((f) => f.toLowerCase()));
    } catch (subListErr) {
      console.warn("IMAP LSUB fehlgeschlagen (fahre mit SUBSCRIBE fort):", subListErr);
    }

    for (const folder of ALL_RENTAL_FOLDERS) {
      await imap.ensureFolder(folder, existingFolders, subscribedFolders);
    }

    const targets: { folder: string; uid: string; uidValidity: string }[] = [];
    const scanSpecs: { folder: string; criteria: string }[] = [
      { folder: FOLDER_QUEUE, criteria: "ALL" },
    ];
    if (existingFolders.has(LEGACY_FOLDER_QUEUE.toLowerCase())) {
      scanSpecs.push({ folder: LEGACY_FOLDER_QUEUE, criteria: "ALL" });
    }
    scanSpecs.push({
      folder: "INBOX",
      criteria: `FROM "noreply@ebanking.raiffeisen.ch" SUBJECT "Gutschrift"`,
    });

    for (const spec of scanSpecs) {
      const { uidValidity } = await imap.selectFolder(spec.folder);
      const uids = await imap.uidSearch(spec.criteria);
      for (const uid of uids) {
        if (targets.length < 20) {
          targets.push({ folder: spec.folder, uid, uidValidity });
        }
      }
    }

    const resultsSummary: Record<string, unknown>[] = [];
    if (targets.length > 0) {
      const settings = await loadRentalSettings(supabase);
      let currentSelectedFolder = "";

      for (const item of targets) {
        if (currentSelectedFolder !== item.folder) {
          await imap.selectFolder(item.folder);
          currentSelectedFolder = item.folder;
        }

        const rawBytes = await imap.uidFetchRaw(item.uid);
        if (!rawBytes) continue;

        const msg = parseRawRfc822Email(rawBytes, item);
        const parsed = parseRaiffeisenMail(msg);
        const { contractNumber, amount, bookingDate, payerName, payerAddress, rentDate, rawSender, subject, dateStr } = parsed;

        const ingestKey = await buildIngestKey(msg);
        const excerpt = msg.plainText.replace(/\s+/g, " ").trim().slice(0, 400);

        const { data: existingLog } = await supabase
          .from("bank_mail_ingest_logs")
          .select("id, result")
          .eq("gmail_message_id", ingestKey)
          .maybeSingle();

        if (existingLog && existingLog.result !== "processing") {
          const targetArchive = (existingLog.result === "success" || existingLog.result === "already_paid")
            ? FOLDER_DONE
            : FOLDER_ERROR;
          await imap.uidMove(item.uid, targetArchive);
          continue;
        }

        let logId = existingLog?.id;
        if (!logId) {
          const parsedMailDate = dateStr ? new Date(dateStr) : new Date();
          const safeMailDate = isNaN(parsedMailDate.getTime()) ? new Date() : parsedMailDate;
          const { data: newLog, error: insErr } = await supabase
            .from("bank_mail_ingest_logs")
            .insert({
              gmail_message_id: ingestKey,
              gmail_thread_id: `${item.folder}:${item.uid}`,
              mail_from: rawSender,
              mail_subject: subject,
              mail_date: safeMailDate,
              contract_nr: contractNumber,
              amount_chf: amount,
              booking_date: bookingDate || new Date().toISOString().split("T")[0],
              payer_name: payerName,
              payer_address: payerAddress,
              rent_date: rentDate,
              result: "processing",
              raw_excerpt: excerpt,
              auth_verification: msg.authVerification,
            })
            .select("id")
            .single();
          if (insErr) {
            console.error("Fehler beim Erstellen des Ingest-Logs:", insErr);
            continue;
          }
          logId = newLog.id;
        }

        if (!contractNumber || amount === null || amount <= 0) {
          const errMsg = !contractNumber
            ? "Keine Vertragsnummer (z.B. V-2026-0001) im Mailtext gefunden."
            : "Kein gültiger Zahlungsbetrag gefunden.";

          await supabase
            .from("bank_mail_ingest_logs")
            .update({
              result: "parse_error",
              error_message: errMsg,
            })
            .eq("id", logId);

          await imap.uidMove(item.uid, FOLDER_ERROR);

          await sendBankReport(supabase, settings, {
            ergebnis: "❌ Fehler: Daten unvollständig",
            vertragsnr: contractNumber || "Unbekannt",
            betrag: amount ? amount.toFixed(2) : "0.00",
            sollbetrag: "–",
            hinweis: `Das System konnte die Bank-Mail nicht eindeutig zuordnen.\nGrund: ${errMsg}`,
            rental: null,
          });

          resultsSummary.push({ id: ingestKey, result: "parse_error", error: errMsg });
          continue;
        }

        const payDate = bookingDate || new Date().toISOString().split("T")[0];
        const { data: rpcRes, error: rpcErr } = await supabase.rpc("confirm_rental_payment", {
          p_booking_number: contractNumber,
          p_amount: amount,
          p_payment_date: payDate,
          p_source: "Bank-Mail Raiffeisen",
          p_payer_name: payerName,
          p_payer_address: payerAddress,
          p_rent_date: rentDate,
        });

        if (rpcErr || !rpcRes) {
          const errDetail = rpcErr ? rpcErr.message : "Unbekannter RPC-Fehler";
          await supabase
            .from("bank_mail_ingest_logs")
            .update({
              result: "error",
              error_message: errDetail,
            })
            .eq("id", logId);

          await imap.uidMove(item.uid, FOLDER_ERROR);

          await sendBankReport(supabase, settings, {
            ergebnis: `🚨 Systemfehler bei ${contractNumber || payerName || "Zahlung"}`,
            vertragsnr: contractNumber || "–",
            betrag: amount.toFixed(2),
            sollbetrag: "–",
            hinweis: `Bei der Verbuchung trat ein Datenbankfehler auf:\n${errDetail}`,
            rental: null,
          });

          resultsSummary.push({ id: ingestKey, result: "error", error: errDetail });
          continue;
        }

        const matchedVnr = rpcRes.booking_number || contractNumber;
        // deno-lint-ignore no-explicit-any
        let rentalData: any = null;
        if (rpcRes.rental_id) {
          const { data: rData } = await supabase.from("rental_requests").select("*").eq("id", rpcRes.rental_id).maybeSingle();
          rentalData = rData;
        } else if (matchedVnr) {
          const { data: rData } = await supabase.from("rental_requests").select("*").eq("booking_number", matchedVnr).maybeSingle();
          rentalData = rData;
        }

        const sollAmount = rentalData?.total_amount_chf
          ? Number(rentalData.total_amount_chf).toFixed(2)
          : (rpcRes.soll_amount ? Number(rpcRes.soll_amount).toFixed(2) : "300.00");

        if (rpcRes.code === "unknown_contract") {
          await supabase
            .from("bank_mail_ingest_logs")
            .update({
              result: "unknown_contract",
              error_message: rpcRes.message,
            })
            .eq("id", logId);

          await imap.uidMove(item.uid, FOLDER_ERROR);

          const detailHinweis = [
            `Vertrag im Mail: ${contractNumber || "–"}`,
            payerName ? `Mieter: ${payerName}` : null,
            payerAddress ? `Adresse: ${payerAddress}` : null,
            rentDate ? `Mietdatum im Mail: ${new Date(rentDate).toLocaleDateString("de-CH")}` : null,
            `Betrag: CHF ${amount.toFixed(2)}`,
            `Grund: ${rpcRes.message || "Keine passende Reservation gefunden."}`,
          ].filter(Boolean).join("\n");

          await sendBankReport(supabase, settings, {
            ergebnis: `❓ Keine passende Reservation: ${contractNumber || payerName || "Unbekannt"}`,
            vertragsnr: contractNumber || "–",
            betrag: amount.toFixed(2),
            sollbetrag: "–",
            hinweis: `Das System konnte die Zahlung keinem offenen Vertrag zuordnen:\n${detailHinweis}`,
            rental: null,
          });

          resultsSummary.push({ id: ingestKey, result: "unknown_contract" });
          continue;
        }

        if (rpcRes.code === "underpaid") {
          const displayVnr = matchedVnr || contractNumber || "–";
          await supabase
            .from("bank_mail_ingest_logs")
            .update({
              result: "underpaid",
              contract_nr: matchedVnr || contractNumber,
              rental_request_id: rentalData?.id || null,
              error_message: rpcRes.message,
            })
            .eq("id", logId);

          await imap.uidMove(item.uid, FOLDER_ERROR);

          await sendBankReport(supabase, settings, {
            ergebnis: `⚠️ Zahlung zu niedrig: ${displayVnr}`,
            vertragsnr: displayVnr,
            betrag: amount.toFixed(2),
            sollbetrag: sollAmount,
            hinweis: `Erhalten: CHF ${amount.toFixed(2)} • Erwartet (Soll): CHF ${sollAmount}.\nBuchung wurde nicht automatisch freigegeben.`,
            rental: rentalData,
          });

          resultsSummary.push({ id: ingestKey, result: "underpaid" });
          continue;
        }

        if (rpcRes.code === "cancelled") {
          const displayVnr = matchedVnr || contractNumber || "–";
          await supabase
            .from("bank_mail_ingest_logs")
            .update({
              result: "cancelled",
              contract_nr: matchedVnr || contractNumber,
              rental_request_id: rentalData?.id || null,
              error_message: rpcRes.message,
            })
            .eq("id", logId);

          await imap.uidMove(item.uid, FOLDER_ERROR);

          await sendBankReport(supabase, settings, {
            ergebnis: `⚠️ Zahlung für stornierten Vertrag: ${displayVnr}`,
            vertragsnr: displayVnr,
            betrag: amount.toFixed(2),
            sollbetrag: sollAmount,
            hinweis: `Für die stornierte Reservation ${displayVnr} ging eine Zahlung von CHF ${amount.toFixed(2)} ein. Bitte Fall klären.`,
            rental: rentalData,
          });

          resultsSummary.push({ id: ingestKey, result: "cancelled" });
          continue;
        }

        const isAlready = rpcRes.code === "already_paid";
        const effectiveVnr = matchedVnr || contractNumber || rentalData?.booking_number || "–";
        await supabase
          .from("bank_mail_ingest_logs")
          .update({
            result: isAlready ? "already_paid" : "success",
            contract_nr: effectiveVnr !== "–" ? effectiveVnr : null,
            rental_request_id: rentalData?.id || null,
            match_method: rpcRes.match_method || "contract_nr",
            error_message: null,
          })
          .eq("id", logId);

        await imap.uidMove(item.uid, FOLDER_DONE);

        if (!isAlready && rentalData) {
          try {
            const renderedConfirm = await renderRentalMail(supabase, "vm_bestaetigung", rentalData, settings);
            await sendViaMailEngine({
              to: rentalData.email,
              cc: settings.rental_cc_emails || settings.club_email || undefined,
              ccSystemMailKey: "Info_Mail_an_Wirtschaftsverantwortliche",
              subject: renderedConfirm.subject,
              html: renderedConfirm.html,
              module: "vermietung",
              referenceId: effectiveVnr,
            });
          } catch (mErr) {
            console.error(`Fehler beim Senden der Zahlungsbestätigung an Mieter (${effectiveVnr}):`, mErr);
            await supabase.from("bank_mail_ingest_logs").update({ mail_error: (mErr as Error).message }).eq("id", logId);
          }

          try {
            const renderedWirt = await renderRentalMail(supabase, "vm_info_wirtschaft", rentalData, settings);
            await sendViaMailEngine({
              systemMailKey: "Info_Mail_an_Wirtschaftsverantwortliche",
              subject: renderedWirt.subject,
              html: renderedWirt.html,
              module: "vermietung",
              referenceId: effectiveVnr,
            });
          } catch (wErr) {
            console.error(`Fehler beim Senden der Wirtschafts-Info (${effectiveVnr}):`, wErr);
          }
        }

        await sendBankReport(supabase, settings, {
          ergebnis: isAlready ? `ℹ️ Bereits bezahlt: ${effectiveVnr}` : `✅ Zahlung bestätigt: ${effectiveVnr}`,
          vertragsnr: effectiveVnr,
          betrag: amount.toFixed(2),
          sollbetrag: sollAmount,
          hinweis: isAlready
            ? `Zahlung war bereits im Vermietungsmodul erfasst. Mail wurde nach '${FOLDER_DONE}' verschoben.`
            : `Zahlungsstufe 1 (Info-Mail Bank) im Vermietungsmodul gesetzt und Bestätigungs-Mails an Mieter & Wirtschaft versandt (FiBu-Buchung folgt über CAMT).`,
          rental: rentalData,
        });

        resultsSummary.push({ id: ingestKey, contract: effectiveVnr, result: isAlready ? "already_paid" : "success" });
      }
    }

    let archivedSummary: { uid: string; subject: string; target: string }[] = [];
    try {
      archivedSummary = await archiveOldRentalInfoMails(imap, imapUser);
    } catch (archErr) {
      console.error("Warnung beim Auto-Archivieren älterer Vermietungs-Mails:", archErr);
    }

    return new Response(
      JSON.stringify({
        success: true,
        mailbox: imapUser,
        processed: resultsSummary.length,
        results: resultsSummary,
        archived_count: archivedSummary.length,
        archived: archivedSummary,
      }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (err) {
    console.error("Unerwarteter Fehler in process-bank-mails:", err);
    return new Response(JSON.stringify({ success: false, error: (err as Error).message || String(err) }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } finally {
    await imap.close();
  }
});

// deno-lint-ignore no-explicit-any
async function sendBankReport(supabase: any, settings: Record<string, string>, data: any) {
  try {
    const extra = {
      bank_ergebnis: data.ergebnis,
      vertragsnr: data.vertragsnr,
      bank_betrag: data.betrag,
      bank_sollbetrag: data.sollbetrag,
      bank_buchungsdatum: new Date().toLocaleDateString("de-CH"),
      bank_hinweis: data.hinweis,
    };

    const rendered = await renderRentalMail(supabase, "vm_bank_report", data.rental, settings, extra);

    await sendViaMailEngine({
      systemMailKey: "Info_Mail_Bank_Eingang",
      subject: rendered.subject,
      html: rendered.html,
      module: "vermietung",
      referenceId: data.vertragsnr,
    });
  } catch (err) {
    console.error("Konnte Admin-Rapport vm_bank_report nicht senden:", err);
  }
}
