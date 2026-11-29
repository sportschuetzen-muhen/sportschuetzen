// supabase/functions/process-bank-mails/index.ts
// ==============================================================================
// Automatischer Bank-Mail-Eingang (Raiffeisen -> Vermietung Schützenstube)
// Edge Function für Supabase (Infomaniak IMAP)
//
// Features:
// - Verbindet per TLS-IMAP (Port 993) zum Vereins-Postfach info@sportschuetzen-muhen.ch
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

interface ParsedEmailMessage {
  uid: string;
  folder: string;
  uidValidity: string;
  messageId: string;
  from: string;
  subject: string;
  dateStr: string;
  plainText: string;
  authVerification: Record<string, unknown>;
}

interface ParsedPaymentInfo {
  contractNumber: string | null;
  amount: number | null;
  bookingDate: string | null;
  payerName: string | null;
  payerAddress: string | null;
  rentDate: string | null;
  rawSender: string;
  subject: string;
  dateStr: string;
}

// ==============================================================================
// 1. Binärsicherer TLS-IMAP-Client für Infomaniak (Port 993)
// ==============================================================================
function encodeImapUtf7(str: string): string {
  let out = "";
  let nonAscii = "";

  const flushNonAscii = () => {
    if (!nonAscii) return;
    const bytes = new Uint8Array(nonAscii.length * 2);
    for (let i = 0; i < nonAscii.length; i++) {
      const code = nonAscii.charCodeAt(i);
      bytes[i * 2] = (code >> 8) & 0xff;
      bytes[i * 2 + 1] = code & 0xff;
    }
    let bin = "";
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    const b64 = btoa(bin).replace(/\//g, ",").replace(/=+$/, "");
    out += `&${b64}-`;
    nonAscii = "";
  };

  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    if (code >= 0x20 && code <= 0x7e) {
      flushNonAscii();
      out += code === 0x26 ? "&-" : str[i];
    } else {
      nonAscii += str[i];
    }
  }
  flushNonAscii();
  return out;
}

class ImapBankClient {
  private conn: Deno.TlsConn | null = null;
  private reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  private byteBuf: Uint8Array = new Uint8Array(0);
  private tagCounter = 0;

  async connect(host: string, port: number = 993) {
    this.conn = await Deno.connectTls({ hostname: host, port });
    this.reader = this.conn.readable.getReader();
    const greeting = await this.readLine();
    if (!greeting.startsWith("* OK")) {
      throw new Error(`IMAP Banner ungültig: ${greeting}`);
    }
  }

  private async pullMore(): Promise<boolean> {
    if (!this.reader) throw new Error("IMAP Verbindung geschlossen");
    const { value, done } = await this.reader.read();
    if (done || !value) return false;
    const merged = new Uint8Array(this.byteBuf.length + value.length);
    merged.set(this.byteBuf, 0);
    merged.set(value, this.byteBuf.length);
    this.byteBuf = merged;
    return true;
  }

  private async readLine(): Promise<string> {
    while (true) {
      for (let i = 0; i < this.byteBuf.length - 1; i++) {
        if (this.byteBuf[i] === 13 && this.byteBuf[i + 1] === 10) {
          const lineBytes = this.byteBuf.slice(0, i);
          this.byteBuf = this.byteBuf.slice(i + 2);
          return new TextDecoder("utf-8", { fatal: false }).decode(lineBytes);
        }
      }
      const gotMore = await this.pullMore();
      if (!gotMore) {
        throw new Error("IMAP Stream unerwartet beendet");
      }
    }
  }

  private async readExactBytes(n: number): Promise<Uint8Array> {
    while (this.byteBuf.length < n) {
      const gotMore = await this.pullMore();
      if (!gotMore) {
        throw new Error(`IMAP Literal unvollständig (erwartet ${n}, erhalten ${this.byteBuf.length})`);
      }
    }
    const out = this.byteBuf.slice(0, n);
    this.byteBuf = this.byteBuf.slice(n);
    return out;
  }

  private async writeString(cmd: string) {
    if (!this.conn) throw new Error("IMAP nicht verbunden");
    const writer = this.conn.writable.getWriter();
    try {
      await writer.write(new TextEncoder().encode(cmd));
    } finally {
      writer.releaseLock();
    }
  }

  private nextTag(): string {
    this.tagCounter += 1;
    return `B${String(this.tagCounter).padStart(3, "0")}`;
  }

  private escapeQuoted(val: string): string {
    return String(val || "").replace(/\\/g, "\\\\").replace(/"/g, '\\"');
  }

  private async runCommand(cmd: string): Promise<string[]> {
    const tag = this.nextTag();
    await this.writeString(`${tag} ${cmd}\r\n`);
    const lines: string[] = [];
    while (true) {
      const line = await this.readLine();
      if (line.startsWith(`${tag} `)) {
        if (!line.startsWith(`${tag} OK`)) {
          throw new Error(`IMAP Befehl '${cmd.split(" ")[0]}' fehlgeschlagen: ${line}`);
        }
        return lines;
      }
      lines.push(line);
    }
  }

  async login(user: string, pass: string) {
    await this.runCommand(`LOGIN "${this.escapeQuoted(user)}" "${this.escapeQuoted(pass)}"`);
  }

  async listFolders(): Promise<string[]> {
    const lines = await this.runCommand(`LIST "" "*"`);
    const folders: string[] = [];
    for (const line of lines) {
      // Format: * LIST (\Flags) "/" "FolderName" oder * LIST (\Flags) "/" FolderName
      const m = line.match(/^\*\s+LIST\s+\([^)]*\)\s+(?:"[^"]*"|NIL)\s+(.+)$/i);
      if (m) {
        let name = m[1].trim();
        if (name.startsWith('"') && name.endsWith('"')) {
          name = name.slice(1, -1).replace(/\\"/g, '"').replace(/\\\\/g, "\\");
        }
        folders.push(name);
      }
    }
    return folders;
  }

  async listSubscribedFolders(): Promise<string[]> {
    const lines = await this.runCommand(`LSUB "" "*"`);
    const folders: string[] = [];
    for (const line of lines) {
      const m = line.match(/^\*\s+LSUB\s+\([^)]*\)\s+(?:"[^"]*"|NIL)\s+(.+)$/i);
      if (m) {
        let name = m[1].trim();
        if (name.startsWith('"') && name.endsWith('"')) {
          name = name.slice(1, -1).replace(/\\"/g, '"').replace(/\\\\/g, "\\");
        }
        folders.push(name);
      }
    }
    return folders;
  }

  async ensureFolder(folder: string, existingFolders: Set<string>, subscribedFolders: Set<string>) {
    const encoded = encodeImapUtf7(folder);
    const key = encoded.toLowerCase();
    const quoted = this.escapeQuoted(encoded);

    if (!existingFolders.has(key)) {
      try {
        await this.runCommand(`CREATE "${quoted}"`);
        existingFolders.add(key);
        console.log(`📁 IMAP-Ordner '${folder}' erstellt.`);
      } catch (err) {
        const msg = String(err?.message || err);
        if (!/ALREADYEXISTS/i.test(msg)) {
          throw err;
        }
        existingFolders.add(key);
      }
    }

    if (!subscribedFolders.has(key)) {
      try {
        await this.runCommand(`SUBSCRIBE "${quoted}"`);
        subscribedFolders.add(key);
      } catch (subErr) {
        console.warn(`Warnung bei IMAP SUBSCRIBE '${folder}':`, subErr);
      }
    }
  }

  async selectFolder(folder: string): Promise<{ uidValidity: string }> {
    const encoded = encodeImapUtf7(folder);
    const lines = await this.runCommand(`SELECT "${this.escapeQuoted(encoded)}"`);
    let uidValidity = "0";
    for (const line of lines) {
      const m = line.match(/\[UIDVALIDITY\s+(\d+)\]/i);
      if (m) uidValidity = m[1];
    }
    return { uidValidity };
  }

  async uidSearch(criteria: string): Promise<string[]> {
    const lines = await this.runCommand(`UID SEARCH ${criteria}`);
    const uids: string[] = [];
    for (const line of lines) {
      const m = line.match(/^\*\s+SEARCH\s*(.*)$/i);
      if (m && m[1].trim()) {
        for (const token of m[1].trim().split(/\s+/)) {
          if (/^\d+$/.test(token)) uids.push(token);
        }
      }
    }
    return uids;
  }

  async uidFetchHeaders(uid: string): Promise<string | null> {
    const tag = this.nextTag();
    await this.writeString(`${tag} UID FETCH ${uid} (BODY.PEEK[HEADER.FIELDS (SUBJECT FROM DATE)])\r\n`);
    let rawBytes: Uint8Array | null = null;

    while (true) {
      const line = await this.readLine();
      if (line.startsWith(`${tag} `)) {
        if (!line.startsWith(`${tag} OK`)) {
          throw new Error(`IMAP UID FETCH HEADER ${uid} fehlgeschlagen: ${line}`);
        }
        if (!rawBytes) return null;
        let out = "";
        for (let i = 0; i < rawBytes.length; i++) {
          out += String.fromCharCode(rawBytes[i]);
        }
        return out;
      }
      const litMatch = line.match(/\{(\d+)\}\s*$/);
      if (litMatch) {
        const len = parseInt(litMatch[1], 10);
        rawBytes = await this.readExactBytes(len);
        await this.readLine();
      }
    }
  }

  async uidFetchRaw(uid: string): Promise<Uint8Array | null> {
    const tag = this.nextTag();
    await this.writeString(`${tag} UID FETCH ${uid} (BODY.PEEK[])\r\n`);
    let rawBytes: Uint8Array | null = null;

    while (true) {
      const line = await this.readLine();
      if (line.startsWith(`${tag} `)) {
        if (!line.startsWith(`${tag} OK`)) {
          throw new Error(`IMAP UID FETCH ${uid} fehlgeschlagen: ${line}`);
        }
        return rawBytes;
      }
      const litMatch = line.match(/\{(\d+)\}\s*$/);
      if (litMatch) {
        const len = parseInt(litMatch[1], 10);
        rawBytes = await this.readExactBytes(len);
        // Abschliessendes ")" der FETCH-Antwortzeile einlesen
        await this.readLine();
      }
    }
  }

  async uidMove(uid: string, targetFolder: string) {
    const escaped = this.escapeQuoted(encodeImapUtf7(targetFolder));
    try {
      await this.runCommand(`UID MOVE ${uid} "${escaped}"`);
    } catch (_) {
      // Fallback für Server ohne MOVE-Erweiterung
      await this.runCommand(`UID COPY ${uid} "${escaped}"`);
      await this.runCommand(`UID STORE ${uid} +FLAGS.SILENT (\\Deleted)`);
      await this.runCommand(`EXPUNGE`);
    }
  }

  async close() {
    try {
      if (this.conn) {
        await this.runCommand("LOGOUT");
      }
    } catch (_) {
      // Ignorieren bei Schliessen
    } finally {
      if (this.reader) {
        try { this.reader.releaseLock(); } catch (_) {}
        this.reader = null;
      }
      if (this.conn) {
        try { this.conn.close(); } catch (_) {}
        this.conn = null;
      }
    }
  }
}

// ==============================================================================
// 2. RFC-822 / MIME-Dekodierung & Raiffeisen-Parser
// ==============================================================================
function decodeBytesWithCharset(bytes: Uint8Array, charsetRaw?: string): string {
  const cs = String(charsetRaw || "utf-8").trim().toLowerCase().replace(/["']/g, "");
  try {
    return new TextDecoder(cs || "utf-8", { fatal: false }).decode(bytes);
  } catch (_) {
    return new TextDecoder("utf-8", { fatal: false }).decode(bytes);
  }
}

function decodeQuotedPrintableBytes(input: string): Uint8Array {
  const cleaned = input.replace(/=\r?\n/g, "");
  const out: number[] = [];
  for (let i = 0; i < cleaned.length; i++) {
    if (cleaned[i] === "=" && i + 2 < cleaned.length && /^[0-9A-Fa-f]{2}$/.test(cleaned.slice(i + 1, i + 3))) {
      out.push(parseInt(cleaned.slice(i + 1, i + 3), 16));
      i += 2;
    } else {
      out.push(cleaned.charCodeAt(i) & 0xff);
    }
  }
  return new Uint8Array(out);
}

function decodeBase64Bytes(input: string): Uint8Array {
  const clean = input.replace(/[^A-Za-z0-9+/=]/g, "");
  const binStr = atob(clean);
  const bytes = new Uint8Array(binStr.length);
  for (let i = 0; i < binStr.length; i++) {
    bytes[i] = binStr.charCodeAt(i);
  }
  return bytes;
}

function decodeRfc2047Header(str: string): string {
  return String(str || "")
    .replace(/\?=\s+=\?/g, "?==?")
    .replace(/=\?([^?]+)\?([BQ])\?([^?]*)\?=/gi, (_m, charset, enc, text) => {
      try {
        if (enc.toUpperCase() === "B") {
          return decodeBytesWithCharset(decodeBase64Bytes(text), charset);
        }
        const qText = text.replace(/_/g, " ");
        return decodeBytesWithCharset(decodeQuotedPrintableBytes(qText), charset);
      } catch (_) {
        return text;
      }
    });
}

function splitHeaderAndBody(rawStr: string): { headerBlock: string; bodyStr: string } {
  const crlfIdx = rawStr.indexOf("\r\n\r\n");
  if (crlfIdx !== -1) {
    return { headerBlock: rawStr.slice(0, crlfIdx), bodyStr: rawStr.slice(crlfIdx + 4) };
  }
  const lfIdx = rawStr.indexOf("\n\n");
  if (lfIdx !== -1) {
    return { headerBlock: rawStr.slice(0, lfIdx), bodyStr: rawStr.slice(lfIdx + 2) };
  }
  return { headerBlock: rawStr, bodyStr: "" };
}

function parseHeaders(headerBlock: string): Record<string, string> {
  const unfolded = headerBlock.replace(/\r?\n[ \t]+/g, " ");
  const map: Record<string, string> = {};
  for (const line of unfolded.split(/\r?\n/)) {
    const idx = line.indexOf(":");
    if (idx > 0) {
      const k = line.slice(0, idx).trim().toLowerCase();
      const v = line.slice(idx + 1).trim();
      if (!map[k]) map[k] = v;
    }
  }
  return map;
}

function parseAllHeaders(headerBlock: string): Record<string, string[]> {
  const unfolded = headerBlock.replace(/\r?\n[ \t]+/g, " ");
  const map: Record<string, string[]> = {};
  for (const line of unfolded.split(/\r?\n/)) {
    const idx = line.indexOf(":");
    if (idx > 0) {
      const k = line.slice(0, idx).trim().toLowerCase();
      const v = line.slice(idx + 1).trim();
      if (!map[k]) map[k] = [];
      map[k].push(v);
    }
  }
  return map;
}

function extractMailAuthMeta(allHeaders: Record<string, string[]>, rawSender: string): Record<string, unknown> {
  const authLines = [
    ...(allHeaders["authentication-results"] || []),
    ...(allHeaders["arc-authentication-results"] || []),
  ];
  const fromMatch = String(rawSender || "").match(/<([^>\s]+@[^>\s]+)>/) || String(rawSender || "").match(/([A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,})/i);
  const fromAddress = (fromMatch ? fromMatch[1] : "").trim().toLowerCase();

  let spf: string | null = null;
  let dkim: string | null = null;
  let dmarc: string | null = null;
  let dmarcHeaderFrom: string | null = null;
  let dkimDomain: string | null = null;

  for (const line of authLines) {
    const spfMatch = line.match(/\bspf=([a-z0-9_-]+)/i);
    if (spfMatch && !spf) spf = spfMatch[1].toLowerCase();

    const dkimMatch = line.match(/\bdkim=([a-z0-9_-]+)/i);
    if (dkimMatch && !dkim) {
      dkim = dkimMatch[1].toLowerCase();
      const dMatch = line.match(/\bheader\.d=([^\s;]+)/i);
      if (dMatch) dkimDomain = dMatch[1].toLowerCase();
    }

    const dmarcMatch = line.match(/\bdmarc=([a-z0-9_-]+)/i);
    if (dmarcMatch && !dmarc) {
      dmarc = dmarcMatch[1].toLowerCase();
      const hfMatch = line.match(/\bheader\.from=([^\s;]+)/i);
      if (hfMatch) dmarcHeaderFrom = hfMatch[1].toLowerCase();
    }
  }

  return {
    from_address: fromAddress || null,
    is_raiffeisen_sender: fromAddress === "noreply@ebanking.raiffeisen.ch",
    spf,
    dkim,
    dkim_domain: dkimDomain,
    dmarc,
    dmarc_header_from: dmarcHeaderFrom,
    raw_auth_headers: authLines.slice(0, 4).map((l) => l.slice(0, 300)),
  };
}

function htmlToPlainText(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|tr|li|h[1-6])>/gi, "\n")
    .replace(/<td[^>]*>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&#35;/g, "#")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&auml;/g, "ä").replace(/&Auml;/g, "Ä")
    .replace(/&ouml;/g, "ö").replace(/&Ouml;/g, "Ö")
    .replace(/&uuml;/g, "ü").replace(/&Uuml;/g, "Ü")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function extractMimeTextParts(rawPart: string, outPlain: string[], outHtml: string[]) {
  const { headerBlock, bodyStr } = splitHeaderAndBody(rawPart);
  const headers = parseHeaders(headerBlock);
  const contentType = headers["content-type"] || "text/plain; charset=utf-8";
  const cte = (headers["content-transfer-encoding"] || "7bit").toLowerCase().trim();

  const boundaryMatch = contentType.match(/boundary\s*=\s*(?:"([^"]+)"|([^;\s]+))/i);
  if (/^multipart\//i.test(contentType) && boundaryMatch) {
    const boundary = boundaryMatch[1] || boundaryMatch[2];
    const delim = `--${boundary}`;
    const chunks = bodyStr.split(delim);
    for (let i = 1; i < chunks.length; i++) {
      let chunk = chunks[i];
      if (chunk.startsWith("--")) break; // End-Boundary
      chunk = chunk.replace(/^\r?\n/, "");
      extractMimeTextParts(chunk, outPlain, outHtml);
    }
    return;
  }

  const charsetMatch = contentType.match(/charset\s*=\s*(?:"([^"]+)"|([^;\s]+))/i);
  const charset = charsetMatch ? (charsetMatch[1] || charsetMatch[2]) : "utf-8";

  const decodePartBody = (): string => {
    if (cte === "base64") {
      try {
        return decodeBytesWithCharset(decodeBase64Bytes(bodyStr), charset);
      } catch (_) {
        return bodyStr;
      }
    }
    if (cte === "quoted-printable") {
      return decodeBytesWithCharset(decodeQuotedPrintableBytes(bodyStr), charset);
    }
    const bytes = new Uint8Array(bodyStr.length);
    for (let i = 0; i < bodyStr.length; i++) bytes[i] = bodyStr.charCodeAt(i) & 0xff;
    return decodeBytesWithCharset(bytes, charset);
  };

  if (/^text\/plain/i.test(contentType)) {
    outPlain.push(decodePartBody());
  } else if (/^text\/html/i.test(contentType)) {
    outHtml.push(decodePartBody());
  }
}

function parseRawRfc822Email(
  rawBytes: Uint8Array,
  meta: { uid: string; folder: string; uidValidity: string }
): ParsedEmailMessage {
  // Als ISO-8859-1 / Latin-1 1:1-Byte-String dekodieren, damit Byte-Indizes für MIME/QP/8bit exakt bleiben
  let rawStr = "";
  for (let i = 0; i < rawBytes.length; i++) {
    rawStr += String.fromCharCode(rawBytes[i]);
  }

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
    subject: decodeRfc2047Header(headers["subject"] || ""),
    dateStr: headers["date"] || "",
    plainText,
    authVerification: extractMailAuthMeta(allHeaders, decodedFrom),
  };
}

function parseRaiffeisenMail(msg: ParsedEmailMessage): ParsedPaymentInfo {
  const fullText = (msg.subject + "\n" + msg.plainText)
    .replace(/&#35;/g, "#")
    .replace(/\r/g, "");

  // Vertragsnummer suchen (z.B. V-2026-0050, V-2026-N001 oder ##2026-050##)
  let contractNumber: string | null = null;
  const matchV = fullText.match(/V-(\d{4}-N?\d{3,4})/i);
  if (matchV) {
    contractNumber = `V-${matchV[1].toUpperCase()}`;
  } else {
    const matchHash = fullText.match(/##(\d{4}-N?\d{3,4})##/i);
    if (matchHash) contractNumber = `V-${matchHash[1].toUpperCase()}`;
  }

  // Betrag suchen (z.B. "Betrag: 300.00 CHF", "300.00 CHF" oder "CHF 300.00")
  let amount: number | null = null;
  const matchAmt1 = fullText.match(/Betrag:\s*([\d']+[.,]\d{2})\s*CHF/i);
  if (matchAmt1) {
    amount = parseFloat(matchAmt1[1].replace(/'/g, "").replace(",", "."));
  } else {
    const matchAmt2 = fullText.match(/([\d']+[.,]\d{2})\s*CHF/i);
    if (matchAmt2) {
      amount = parseFloat(matchAmt2[1].replace(/'/g, "").replace(",", "."));
    } else {
      const matchAmt3 = fullText.match(/(?:Betrag:\s*)?CHF\s*([\d']+[.,]\d{2})/i);
      if (matchAmt3) {
        amount = parseFloat(matchAmt3[1].replace(/'/g, "").replace(",", "."));
      }
    }
  }

  // Buchungsdatum suchen
  let bookingDate: string | null = null;
  const matchDate = fullText.match(/Buchungsdatum:\s*(\d{2})\.(\d{2})\.(\d{4})/i);
  if (matchDate) {
    bookingDate = `${matchDate[3]}-${matchDate[2]}-${matchDate[1]}`;
  }

  // Mieter-Name suchen (z.B. "Bezahlt für: Lenka Habenicht" oder "Gutschrift Lenka Habenicht")
  let payerName: string | null = null;
  const matchName1 = fullText.match(/Bezahlt für:\s*([^\n\r,;/]+)/i);
  if (matchName1) {
    payerName = matchName1[1].trim();
  } else {
    const matchName2 = fullText.match(/Gutschrift\s+([A-ZÄÖÜ][a-zäöüß]+(?:\s+[A-ZÄÖÜ][a-zäöüß]+)+)/);
    if (matchName2) {
      payerName = matchName2[1].trim();
    }
  }

  // Adresse suchen (z.B. "- Feldweg 11, 5040 Schoeftland")
  let payerAddress: string | null = null;
  const matchAddr = fullText.match(/-\s*([^,\n\r]+,\s*\d{4}\s+[^,\n\r]+)/);
  if (matchAddr) {
    payerAddress = matchAddr[1].trim();
  }

  // Mietdatum suchen (z.B. "Miete vom 14.11.2026")
  let rentDate: string | null = null;
  const matchRentDate = fullText.match(/Miete(?:\s+vom|\s+am)?\s*(\d{2})\.(\d{2})\.(\d{4})/i);
  if (matchRentDate) {
    rentDate = `${matchRentDate[3]}-${matchRentDate[2]}-${matchRentDate[1]}`;
  }

  return {
    contractNumber,
    amount,
    bookingDate,
    payerName,
    payerAddress,
    rentDate,
    rawSender: msg.from,
    subject: msg.subject,
    dateStr: msg.dateStr,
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

// ==============================================================================
// 3. Ordner-Struktur & 7-Tage-Auto-Archivierung für Vermietungs-Info-Mails
// ==============================================================================
const FOLDER_ROOT = "Vermietungen";
const FOLDER_QUEUE = "Vermietungen/Raiffeisen";
const FOLDER_DONE = "Vermietungen/Raiffeisen/Verarbeitet";
const FOLDER_ERROR = "Vermietungen/Raiffeisen/Fehler";
const FOLDER_INQUIRIES = "Vermietungen/Anfragen";
const FOLDER_CONTRACTS = "Vermietungen/Mietverträge";
const FOLDER_PAID = "Vermietungen/Zahlung erhalten";
const FOLDER_CANCELLED = "Vermietungen/Stornierungen";
const FOLDER_WIRTSCHAFT = "Vermietungen/Info Wirtschaftsteam";
const FOLDER_REMINDERS = "Vermietungen/Mahnungen";
const LEGACY_FOLDER_QUEUE = "Raiffeisen";
const ARCHIVE_AFTER_DAYS = 7;

const ALL_RENTAL_FOLDERS = [
  FOLDER_ROOT,
  FOLDER_QUEUE,
  FOLDER_DONE,
  FOLDER_ERROR,
  FOLDER_INQUIRIES,
  FOLDER_CONTRACTS,
  FOLDER_PAID,
  FOLDER_CANCELLED,
  FOLDER_WIRTSCHAFT,
  FOLDER_REMINDERS,
];

function formatImapDate(d: Date): string {
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const day = String(d.getUTCDate()).padStart(2, "0");
  const mon = months[d.getUTCMonth()];
  const year = d.getUTCFullYear();
  return `${day}-${mon}-${year}`;
}

function classifyRentalInboxMail(rawSubject: string): string | null {
  const s = String(rawSubject || "").replace(/\s+/g, " ").trim();
  if (!s || /^(re|aw|fwd|wg)\s*:/i.test(s)) return null;

  // Warn-, Fehler- und Alarm-Mails verbleiben bewusst in INBOX bis zur manuellen Klärung
  const ALERT_SYMBOLS = ["\u26A0", "\u274C", "\u2753", "\uD83D\uDEA8"]; // ⚠, ❌, ❓, 🚨
  if (
    ALERT_SYMBOLS.some((sym) => s.includes(sym)) ||
    /\b(Dringend|Fehler|Systemfehler|NOTFALL-SYSTEM|Zahlung zu niedrig|Keine passende Reservation|stornierten Vertrag)\b/i.test(s)
  ) {
    return null;
  }

  if (/Bank-Mail/i.test(s) && (/Zahlung bestätigt/i.test(s) || /Bereits bezahlt/i.test(s))) {
    return FOLDER_DONE;
  }
  if (/Terminanfrage.*Schützenstube/i.test(s) || /Neue Vorab-Terminanfrage/i.test(s)) {
    return FOLDER_INQUIRIES;
  }
  if (/Mietvertrag\s+Schützenstube/i.test(s)) {
    return FOLDER_CONTRACTS;
  }
  if (/Zahlung erhalten.*Schützenstube/i.test(s) || /Schlüsselübergabe\s+Schützenstube/i.test(s)) {
    return FOLDER_PAID;
  }
  if (/Reservation storniert.*Schützenstube/i.test(s)) {
    return FOLDER_CANCELLED;
  }
  if (/Schützenhaus-Reservation bezahlt/i.test(s)) {
    return FOLDER_WIRTSCHAFT;
  }
  if (/Zahlungserinnerung.*Schützenstube/i.test(s)) {
    return FOLDER_REMINDERS;
  }

  return null;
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
      const fromMatch =
        rawFrom.match(/<([^>\s]+@[^>\s]+)>/) ||
        rawFrom.match(/([A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,})/i);
      const fromAddr = (fromMatch ? fromMatch[1] : "").trim().toLowerCase();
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
// 4. HTTP Handler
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
            const roleList = (roles || []).map((r: any) => String(r.role || "").toLowerCase()).filter(Boolean);
            if (roleList.includes("admin")) {
              isAuthorized = true;
            } else if (roleList.length > 0) {
              const { data: perms } = await supabase.from("role_permissions").select("permission").in("role", roleList);
              const permSet = new Set((perms || []).map((p: any) => String(p.permission || "")));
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

    // Mails abrufen:
    // 1. Alle Mails in 'Vermietungen/Raiffeisen' (sowie übergangsweise altes 'Raiffeisen')
    // 2. Gutschrifts-Mails in 'INBOX' von noreply@ebanking.raiffeisen.ch mit Betreff 'Gutschrift'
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

    const resultsSummary: any[] = [];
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

      // Log-Eintrag initial prüfen (Idempotenz)
      const { data: existingLog } = await supabase
        .from("bank_mail_ingest_logs")
        .select("id, result")
        .eq("gmail_message_id", ingestKey)
        .maybeSingle();

      if (existingLog && existingLog.result !== "processing") {
        // Bereits verarbeitet -> falls noch im Eingangsordner liegt, sauber wegräumen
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

      // Prüfungen: Vertragsnummer und gültiger Betrag sind zwingend (Name/Mietdatum sind optional, um Drittzahler nicht zu blockieren)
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

      // Zahlungsstatus im Vermietungsmodul setzen (ohne Rechnungs-/FiBu-Buchung – diese erfolgt via CAMT)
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

      // Den tatsächlich gematchten Buchungsdatensatz laden
      const matchedVnr = rpcRes.booking_number || contractNumber;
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

      // Erfolg oder bereits bezahlt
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

      // Mail in Infomaniak-Ordner 'Raiffeisen/Verarbeitet' verschieben
      await imap.uidMove(item.uid, FOLDER_DONE);

      if (!isAlready && rentalData) {
        // 1. Zahlungsbestätigung & Schlüsselhinweis an Mieter (vm_bestaetigung)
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
        } catch (mErr: any) {
          console.error(`Fehler beim Senden der Zahlungsbestätigung an Mieter (${effectiveVnr}):`, mErr);
          await supabase.from("bank_mail_ingest_logs").update({ mail_error: mErr.message }).eq("id", logId);
        }

        // 2. Info-Mail an Wirtschaftsteam (vm_info_wirtschaft)
        try {
          const renderedWirt = await renderRentalMail(supabase, "vm_info_wirtschaft", rentalData, settings);
          await sendViaMailEngine({
            systemMailKey: "Info_Mail_an_Wirtschaftsverantwortliche",
            subject: renderedWirt.subject,
            html: renderedWirt.html,
            module: "vermietung",
            referenceId: effectiveVnr,
          });
        } catch (wErr: any) {
          console.error(`Fehler beim Senden der Wirtschafts-Info (${effectiveVnr}):`, wErr);
        }
      }

      // 3. Rapport an Vorstand / Admin (Info_Mail_Bank_Eingang)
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

    // Erledigte Vermietungs-Info-Mails in INBOX älter als 7 Tage automatisch wegsortieren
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
  } catch (err: any) {
    console.error("Unerwarteter Fehler in process-bank-mails:", err);
    return new Response(JSON.stringify({ success: false, error: err.message || String(err) }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } finally {
    await imap.close();
  }
});

// Hilfsfunktion: Admin-Rapport senden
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
