// supabase/functions/_shared/imap-client.ts
// ==============================================================================
// Gemeinsamer, binaersicherer TLS-IMAP-Client & RFC-822/MIME-Decoder
// Genutzt von:
//   - process-bank-mails (Read/Write: Vermietungen/Raiffeisen)
//   - process-result-mails (strikt readOnly: true, EXAMINE + BODY.PEEK[])
// ==============================================================================

export interface ImapClientOptions {
  readOnly?: boolean;
  commandTimeoutMs?: number;
  onCommand?: (cmd: string) => void;
}

export interface ExtractedAttachment {
  filename: string;
  mimeType: string;
  contentDisposition: string;
  contentId: string;
  isInline: boolean;
  bytes: Uint8Array;
}

export interface ParsedEmailMessage {
  uid: string;
  folder: string;
  uidValidity: string;
  messageId: string;
  from: string;
  fromAddress: string;
  to?: string;
  cc?: string;
  subject: string;
  dateStr: string;
  plainText: string;
  authVerification: Record<string, unknown>;
}

export interface ParsedFullEmailMessage extends ParsedEmailMessage {
  htmlText: string;
  attachments: ExtractedAttachment[];
}

// ==============================================================================
// 1. Modified UTF-7 (IMAP Ordnernamen mit Umlauten)
// ==============================================================================
export function encodeImapUtf7(str: string): string {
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

// ==============================================================================
// 2. TLS-IMAP-Client mit Read-Only-Sperre, Timeouts & Command-Observer (B-09)
// ==============================================================================
export class ImapClient {
  private conn: Deno.TlsConn | null = null;
  private reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  private byteBuf: Uint8Array = new Uint8Array(0);
  private tagCounter = 0;
  private readonly readOnly: boolean;
  private readonly commandTimeoutMs: number;
  private readonly onCommand?: (cmd: string) => void;

  constructor(options: ImapClientOptions = {}) {
    this.readOnly = options.readOnly === true;
    this.commandTimeoutMs = options.commandTimeoutMs ?? 20000;
    this.onCommand = options.onCommand;
  }

  private assertWritable(action: string) {
    if (this.readOnly) {
      throw new Error(`IMAP_READ_ONLY_VIOLATION: Befehl "${action}" ist im Read-Only-Modus gesperrt.`);
    }
  }

  private recordCommand(cmd: string) {
    if (!this.onCommand) return;
    if (/^LOGIN\s+/i.test(cmd)) {
      this.onCommand("LOGIN <masked>");
    } else {
      this.onCommand(cmd);
    }
  }

  private withTimeout<T>(promise: Promise<T>, label: string): Promise<T> {
    const ms = this.commandTimeoutMs;
    if (ms <= 0) return promise;
    let timerId: number | undefined;
    const timeoutPromise = new Promise<T>((_resolve, reject) => {
      timerId = setTimeout(() => {
        reject(new Error(`IMAP_TIMEOUT: ${label} nach ${ms} ms abgebrochen.`));
      }, ms);
    });
    return Promise.race([promise, timeoutPromise]).finally(() => {
      if (timerId !== undefined) clearTimeout(timerId);
    });
  }

  async connect(host: string, port: number = 993) {
    this.conn = await this.withTimeout(Deno.connectTls({ hostname: host, port }), `CONNECT ${host}:${port}`);
    this.reader = this.conn.readable.getReader();
    const greeting = await this.withTimeout(this.readLine(), "GREETING");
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
    return `I${String(this.tagCounter).padStart(3, "0")}`;
  }

  private escapeQuoted(val: string): string {
    return String(val || "").replace(/\\/g, "\\\\").replace(/"/g, '\\"');
  }

  private async runCommand(cmd: string): Promise<string[]> {
    this.recordCommand(cmd);
    const tag = this.nextTag();
    return await this.withTimeout(
      (async () => {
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
      })(),
      cmd.split(" ")[0]
    );
  }

  async login(user: string, pass: string) {
    await this.runCommand(`LOGIN "${this.escapeQuoted(user)}" "${this.escapeQuoted(pass)}"`);
  }

  async listFolders(): Promise<string[]> {
    const lines = await this.runCommand(`LIST "" "*"`);
    const folders: string[] = [];
    for (const line of lines) {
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
    this.assertWritable("CREATE/SUBSCRIBE");
    const encoded = encodeImapUtf7(folder);
    const key = encoded.toLowerCase();
    const quoted = this.escapeQuoted(encoded);

    if (!existingFolders.has(key)) {
      try {
        await this.runCommand(`CREATE "${quoted}"`);
        existingFolders.add(key);
        console.log(`📁 IMAP-Ordner '${folder}' erstellt.`);
      } catch (err) {
        const msg = String((err as Error)?.message || err);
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
    this.assertWritable("SELECT");
    const encoded = encodeImapUtf7(folder);
    const lines = await this.runCommand(`SELECT "${this.escapeQuoted(encoded)}"`);
    let uidValidity = "0";
    for (const line of lines) {
      const m = line.match(/\[UIDVALIDITY\s+(\d+)\]/i);
      if (m) uidValidity = m[1];
    }
    return { uidValidity };
  }

  async selectFolderReadOnly(folder: string): Promise<{ uidValidity: string }> {
    const encoded = encodeImapUtf7(folder);
    const lines = await this.runCommand(`EXAMINE "${this.escapeQuoted(encoded)}"`);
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
    const cmd = `UID FETCH ${uid} (BODY.PEEK[HEADER.FIELDS (SUBJECT FROM DATE)])`;
    this.recordCommand(cmd);
    const tag = this.nextTag();
    return await this.withTimeout(
      (async () => {
        await this.writeString(`${tag} ${cmd}\r\n`);
        let rawBytes: Uint8Array | null = null;
        while (true) {
          const line = await this.readLine();
          if (line.startsWith(`${tag} `)) {
            if (!line.startsWith(`${tag} OK`)) {
              throw new Error(`IMAP UID FETCH HEADER ${uid} fehlgeschlagen: ${line}`);
            }
            if (!rawBytes) return null;
            return bytesToLatin1(rawBytes);
          }
          const litMatch = line.match(/\{(\d+)\}\s*$/);
          if (litMatch) {
            const len = parseInt(litMatch[1], 10);
            rawBytes = await this.readExactBytes(len);
            await this.readLine();
          }
        }
      })(),
      `UID FETCH HEADERS ${uid}`
    );
  }

  async uidFetchHeaderAndSize(uid: string): Promise<{ size: number; rawHeaders: string } | null> {
    const cmd = `UID FETCH ${uid} (RFC822.SIZE BODY.PEEK[HEADER.FIELDS (SUBJECT FROM DATE MESSAGE-ID CONTENT-TYPE)])`;
    this.recordCommand(cmd);
    const tag = this.nextTag();
    return await this.withTimeout(
      (async () => {
        await this.writeString(`${tag} ${cmd}\r\n`);
        let size = 0;
        let rawBytes: Uint8Array | null = null;
        while (true) {
          const line = await this.readLine();
          if (line.startsWith(`${tag} `)) {
            if (!line.startsWith(`${tag} OK`)) {
              throw new Error(`IMAP UID FETCH HEADER/SIZE ${uid} fehlgeschlagen: ${line}`);
            }
            if (!rawBytes) return null;
            return { size, rawHeaders: bytesToLatin1(rawBytes) };
          }
          const sizeMatch = line.match(/\bRFC822\.SIZE\s+(\d+)/i);
          if (sizeMatch) {
            size = parseInt(sizeMatch[1], 10) || 0;
          }
          const litMatch = line.match(/\{(\d+)\}\s*$/);
          if (litMatch) {
            const len = parseInt(litMatch[1], 10);
            rawBytes = await this.readExactBytes(len);
            await this.readLine();
          }
        }
      })(),
      `UID FETCH HEADER/SIZE ${uid}`
    );
  }

  async uidFetchRaw(uid: string): Promise<Uint8Array | null> {
    // B-09: Verbindlich BODY.PEEK[] — niemals RFC822 oder BODY[]!
    const cmd = `UID FETCH ${uid} (BODY.PEEK[])`;
    this.recordCommand(cmd);
    const tag = this.nextTag();
    return await this.withTimeout(
      (async () => {
        await this.writeString(`${tag} ${cmd}\r\n`);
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
            await this.readLine();
          }
        }
      })(),
      `UID FETCH RAW ${uid}`
    );
  }

  async uidMove(uid: string, targetFolder: string) {
    this.assertWritable("UID MOVE");
    const escaped = this.escapeQuoted(encodeImapUtf7(targetFolder));
    try {
      await this.runCommand(`UID MOVE ${uid} "${escaped}"`);
    } catch (_) {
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
        try {
          this.reader.releaseLock();
        } catch (_) { /* ignore */ }
        this.reader = null;
      }
      if (this.conn) {
        try {
          this.conn.close();
        } catch (_) { /* ignore */ }
        this.conn = null;
      }
    }
  }
}

export { ImapClient as ImapBankClient };

// ==============================================================================
// 3. RFC-822 / RFC-2047 / RFC-2231 / MIME Dekodierung
// ==============================================================================
export function sanitizeMailHeader(str: string, maxLen: number = 500): string {
  const cleaned = String(str ?? "")
    .replace(/[\r\n\0\u2028\u2029]+/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim();
  return maxLen > 0 ? cleaned.slice(0, maxLen) : cleaned;
}

export function bytesToLatin1(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let out = "";
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    let part = "";
    for (let j = 0; j < chunk.length; j++) part += String.fromCharCode(chunk[j]);
    out += part;
  }
  return out;
}

export function latin1ToBytes(str: string): Uint8Array {
  const bytes = new Uint8Array(str.length);
  for (let i = 0; i < str.length; i++) {
    bytes[i] = str.charCodeAt(i) & 0xff;
  }
  return bytes;
}

export function decodeBytesWithCharset(bytes: Uint8Array, charsetRaw?: string): string {
  const cs = String(charsetRaw || "utf-8").trim().toLowerCase().replace(/["']/g, "");
  try {
    return new TextDecoder(cs || "utf-8", { fatal: false }).decode(bytes);
  } catch (_) {
    return new TextDecoder("utf-8", { fatal: false }).decode(bytes);
  }
}

export function decodeQuotedPrintableBytes(input: string): Uint8Array {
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

export function decodeBase64Bytes(input: string): Uint8Array {
  const clean = input.replace(/[^A-Za-z0-9+/=]/g, "");
  const binStr = atob(clean);
  const bytes = new Uint8Array(binStr.length);
  for (let i = 0; i < binStr.length; i++) {
    bytes[i] = binStr.charCodeAt(i);
  }
  return bytes;
}

export function decodeRfc2047Header(str: string): string {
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

export function decodeRfc2231Param(headerValue: string, paramName: string): string | null {
  const val = String(headerValue || "");
  if (!val) return null;

  const escName = paramName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

  // 1. Fortsetzungs-Parameter: param*0*=utf-8''...; param*1*=...
  const contParts: { idx: number; encoded: boolean; text: string }[] = [];
  const contRx = new RegExp(`;\\s*${escName}\\*(\\d+)(\\*?)\\s*=\\s*(?:"([^"]*)"|([^;\\r\\n]*))`, "gi");
  let cm: RegExpExecArray | null;
  while ((cm = contRx.exec(val)) !== null) {
    contParts.push({
      idx: parseInt(cm[1], 10),
      encoded: cm[2] === "*",
      text: (cm[3] ?? cm[4] ?? "").trim(),
    });
  }
  if (contParts.length > 0) {
    contParts.sort((a, b) => a.idx - b.idx);
    let charset = "utf-8";
    let isEncoded = false;
    const rawJoined = contParts
      .map((p, i) => {
        if (i === 0 && p.encoded) {
          isEncoded = true;
          const parts = p.text.split("'");
          if (parts.length >= 3) {
            charset = parts[0] || "utf-8";
            return parts.slice(2).join("'");
          }
        }
        return p.text;
      })
      .join("");
    if (isEncoded) {
      return decodePercentEncoded(rawJoined, charset);
    }
    return decodeRfc2047Header(rawJoined);
  }

  // 2. Einzelner RFC-2231-Parameter: param*=UTF-8''...
  const starRx = new RegExp(`;\\s*${escName}\\*\\s*=\\s*(?:"([^"]*)"|([^;\\r\\n]*))`, "i");
  const sm = val.match(starRx);
  if (sm) {
    const raw = (sm[1] ?? sm[2] ?? "").trim();
    const parts = raw.split("'");
    if (parts.length >= 3) {
      return decodePercentEncoded(parts.slice(2).join("'"), parts[0] || "utf-8");
    }
    return decodePercentEncoded(raw, "utf-8");
  }

  // 3. Klassischer Parameter: param="foo.pdf" oder param=foo.pdf
  const stdRx = new RegExp(`;\\s*${escName}\\s*=\\s*(?:"([^"]*)"|([^;\\r\\n]*))`, "i");
  const m = val.match(stdRx);
  if (m) {
    return decodeRfc2047Header((m[1] ?? m[2] ?? "").trim());
  }
  return null;
}

function decodePercentEncoded(encoded: string, charset: string): string {
  const bytes: number[] = [];
  for (let i = 0; i < encoded.length; i++) {
    if (encoded[i] === "%" && i + 2 < encoded.length && /^[0-9A-Fa-f]{2}$/.test(encoded.slice(i + 1, i + 3))) {
      bytes.push(parseInt(encoded.slice(i + 1, i + 3), 16));
      i += 2;
    } else {
      bytes.push(encoded.charCodeAt(i) & 0xff);
    }
  }
  return decodeBytesWithCharset(new Uint8Array(bytes), charset);
}

export function splitHeaderAndBody(rawStr: string): { headerBlock: string; bodyStr: string } {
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

export function parseHeaders(headerBlock: string): Record<string, string> {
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

export function parseAllHeaders(headerBlock: string): Record<string, string[]> {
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

export function extractEmailAddress(rawSender: string): string {
  const m =
    String(rawSender || "").match(/<([^>\s]+@[^>\s]+)>/) ||
    String(rawSender || "").match(/([A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,})/i);
  return (m ? m[1] : "").trim().toLowerCase();
}

export function extractMailAuthMeta(allHeaders: Record<string, string[]>, rawSender: string): Record<string, unknown> {
  const authLines = [
    ...(allHeaders["authentication-results"] || []),
    ...(allHeaders["arc-authentication-results"] || []),
  ];
  const fromAddress = extractEmailAddress(rawSender);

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

export function htmlToPlainText(html: string): string {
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

export function extractMimeTextParts(rawPart: string, outPlain: string[], outHtml: string[]) {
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
      if (chunk.startsWith("--")) break;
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
    return decodeBytesWithCharset(latin1ToBytes(bodyStr), charset);
  };

  if (/^text\/plain/i.test(contentType)) {
    outPlain.push(decodePartBody());
  } else if (/^text\/html/i.test(contentType)) {
    outHtml.push(decodePartBody());
  }
}

function decodePartBinary(bodyStr: string, cte: string): Uint8Array {
  if (cte === "base64") {
    return decodeBase64Bytes(bodyStr);
  }
  if (cte === "quoted-printable") {
    return decodeQuotedPrintableBytes(bodyStr);
  }
  return latin1ToBytes(bodyStr);
}

function extractMimeRecursive(
  rawPart: string,
  outPlain: string[],
  outHtml: string[],
  outAttachments: ExtractedAttachment[],
  depth: number = 0
) {
  if (depth > 8) return;
  const { headerBlock, bodyStr } = splitHeaderAndBody(rawPart);
  const headers = parseHeaders(headerBlock);
  const contentTypeFull = headers["content-type"] || "text/plain; charset=utf-8";
  const mimeType = contentTypeFull.split(";")[0].trim().toLowerCase();
  const dispositionFull = headers["content-disposition"] || "";
  const disposition = dispositionFull.split(";")[0].trim().toLowerCase();
  const cte = (headers["content-transfer-encoding"] || "7bit").toLowerCase().trim();
  const contentId = (headers["content-id"] || "").replace(/[<>]/g, "").trim();

  const boundaryMatch = contentTypeFull.match(/boundary\s*=\s*(?:"([^"]+)"|([^;\s]+))/i);
  if (mimeType.startsWith("multipart/") && boundaryMatch) {
    const boundary = boundaryMatch[1] || boundaryMatch[2];
    const delim = `--${boundary}`;
    const chunks = bodyStr.split(delim);
    for (let i = 1; i < chunks.length; i++) {
      let chunk = chunks[i];
      if (chunk.startsWith("--")) break;
      chunk = chunk.replace(/^\r?\n/, "");
      extractMimeRecursive(chunk, outPlain, outHtml, outAttachments, depth + 1);
    }
    return;
  }

  const filename =
    decodeRfc2231Param(dispositionFull, "filename") ||
    decodeRfc2231Param(contentTypeFull, "name") ||
    "";

  const isExplicitAttachment = disposition === "attachment";
  const isInlineWithName = disposition === "inline" && Boolean(filename);
  const isBinaryPart =
    !mimeType.startsWith("text/plain") &&
    !mimeType.startsWith("text/html") &&
    !mimeType.startsWith("multipart/");

  if (isExplicitAttachment || isInlineWithName || (isBinaryPart && filename) || (mimeType === "text/csv" && filename)) {
    let bytes: Uint8Array;
    try {
      bytes = decodePartBinary(bodyStr, cte);
    } catch (_) {
      bytes = new Uint8Array(0);
    }
    outAttachments.push({
      filename: filename || "attachment",
      mimeType: mimeType || "application/octet-stream",
      contentDisposition: disposition || (filename ? "attachment" : "inline"),
      contentId,
      isInline: disposition === "inline" || (disposition !== "attachment" && Boolean(contentId)),
      bytes,
    });
    return;
  }

  const charsetMatch = contentTypeFull.match(/charset\s*=\s*(?:"([^"]+)"|([^;\s]+))/i);
  const charset = charsetMatch ? (charsetMatch[1] || charsetMatch[2]) : "utf-8";

  if (mimeType === "text/plain") {
    try {
      outPlain.push(decodeBytesWithCharset(decodePartBinary(bodyStr, cte), charset));
    } catch (_) {
      outPlain.push(bodyStr);
    }
  } else if (mimeType === "text/html") {
    try {
      outHtml.push(decodeBytesWithCharset(decodePartBinary(bodyStr, cte), charset));
    } catch (_) {
      outHtml.push(bodyStr);
    }
  }
}

export function extractMimeMessage(
  rawBytes: Uint8Array,
  meta: { uid: string; folder: string; uidValidity: string }
): ParsedFullEmailMessage {
  const rawStr = bytesToLatin1(rawBytes);
  const { headerBlock } = splitHeaderAndBody(rawStr);
  const headers = parseHeaders(headerBlock);
  const allHeaders = parseAllHeaders(headerBlock);

  const outPlain: string[] = [];
  const outHtml: string[] = [];
  const outAttachments: ExtractedAttachment[] = [];
  extractMimeRecursive(rawStr, outPlain, outHtml, outAttachments, 0);

  const htmlText = outHtml.join("\n").trim();
  let plainText = outPlain.join("\n").trim();
  if (!plainText && htmlText) {
    plainText = htmlToPlainText(htmlText);
  }

  const rawMsgId = (headers["message-id"] || "").replace(/[<>]/g, "").trim();
  const decodedFrom = sanitizeMailHeader(decodeRfc2047Header(headers["from"] || ""), 500);
  const decodedTo = sanitizeMailHeader(decodeRfc2047Header(headers["to"] || ""), 500);
  const decodedCc = sanitizeMailHeader(decodeRfc2047Header(headers["cc"] || ""), 500);
  const decodedSubject = sanitizeMailHeader(decodeRfc2047Header(headers["subject"] || ""), 500);

  return {
    uid: meta.uid,
    folder: meta.folder,
    uidValidity: meta.uidValidity,
    messageId: rawMsgId,
    from: decodedFrom,
    fromAddress: extractEmailAddress(decodedFrom),
    to: decodedTo,
    cc: decodedCc,
    subject: decodedSubject,
    dateStr: headers["date"] || "",
    plainText,
    htmlText,
    authVerification: extractMailAuthMeta(allHeaders, decodedFrom),
    attachments: outAttachments,
  };
}
