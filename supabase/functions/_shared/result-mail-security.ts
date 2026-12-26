// supabase/functions/_shared/result-mail-security.ts
// ==============================================================================
// Anhang-Sicherheitspruefung fuer Migration B (Resultate-Mail-Inbox)
//
// Strikte Gates VOR jedem Parsing und VOR jedem Storage-Upload (B2, T32):
//   - Extension-Allowlist: .xlsx, .xlsm, .csv, .pdf (KEIN .xls!)
//   - Max. 10 MiB, > 0 Bytes
//   - Content-Type aus Mail-Header wird NIEMALS vertraut
//   - Magic-Byte-Pruefung & OLE2-Ablehnung
//   - Pure-TS ZIP-Central-Directory-Inspektor:
//       * ZIP64-Ablehnung (0x07064b50 / 0xFFFF / 0xFFFFFFFF / Extra 0x0001)
//       * Korrupte/abgeschnittene Verzeichnisse & Local-Header-Pruefung
//       * Ueberlappende Byte-Bereiche (ZIP_OVERLAPPING_ENTRIES)
//       * Doppelte normalisierte Pfade (ZIP_DUPLICATE_ENTRIES)
//       * Verschluesselung (GP-Bit 0), Path Traversal, Bomben-Limits
//       * Pflichtdateien [Content_Types].xml & xl/workbook.xml
//       * XXE-Check (<!DOCTYPE / <!ENTITY) auf XML/RELS
//       * xl/vbaProject.bin: bei .xlsx abgelehnt, bei .xlsm nur als Flag vermerkt
//   - CSV-Validierung & Formel-Neutralisierung (=, +, -, @, \t, \r)
// ==============================================================================

export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024; // 10 MiB
export const MAX_ZIP_ENTRIES = 500;
export const MAX_ZIP_UNCOMPRESSED_BYTES = 50 * 1024 * 1024; // 50 MiB
export const MAX_ZIP_COMPRESSION_RATIO = 100;
export const MAX_XML_INSPECT_BYTES = 5 * 1024 * 1024; // 5 MiB je XML-Datei
export const MAX_CSV_LINES = 5000;
export const MAX_CSV_LINE_CHARS = 4096;

export const ALLOWED_EXTENSIONS = new Set(["xlsx", "xlsm", "csv", "pdf"]);
const INLINE_IMAGE_EXTENSIONS = new Set(["png", "jpg", "jpeg", "gif", "webp", "bmp", "ico"]);

export const CANONICAL_MIME_BY_EXT: Record<string, string> = {
  pdf: "application/pdf",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  xlsm: "application/vnd.ms-excel.sheet.macroEnabled.12",
  csv: "text/csv",
};

export interface ValidationErrorItem {
  code: string;
  message: string;
}

export interface AttachmentValidationResult {
  valid: boolean;
  sanitizedFilename: string;
  extension: string;
  canonicalMimeType: string;
  sizeBytes: number;
  sha256: string;
  errors: ValidationErrorItem[];
  securityFlags: Record<string, unknown>;
}

export function sanitizeFilename(rawName: string): string {
  let s = String(rawName || "attachment")
    .replace(/[\u0000-\u001f\u007f]+/g, "")
    .replace(/\\/g, "/");
  // Nur Dateiname ohne Pfadsegmente
  const parts = s.split("/");
  s = parts[parts.length - 1] || "attachment";
  // Fuehrende Punkte / Path-Traversal bereinigen
  s = s.replace(/\.\.+/g, ".").replace(/^\.+/, "").trim();
  if (!s) s = "attachment";
  return s.slice(0, 240);
}

export function getFileExtension(filename: string): string {
  const clean = sanitizeFilename(filename);
  const idx = clean.lastIndexOf(".");
  if (idx <= 0 || idx === clean.length - 1) return "";
  return clean.slice(idx + 1).toLowerCase().replace(/[^a-z0-9]/g, "");
}

export function shouldSkipInlineOrSignatureAttachment(att: {
  filename: string;
  mimeType: string;
  isInline: boolean;
}): boolean {
  const mime = String(att.mimeType || "").toLowerCase().trim();
  const ext = getFileExtension(att.filename);
  const lowerName = sanitizeFilename(att.filename).toLowerCase();

  // S/MIME Signaturen ueberspringen
  if (
    lowerName === "smime.p7s" ||
    mime === "application/pkcs7-signature" ||
    mime === "application/x-pkcs7-signature"
  ) {
    return true;
  }

  // Inline-Signaturbilder NUR wenn isInline AND image/* AND reine Bild-Extension!
  // Niemals .pdf/.xlsx/.xlsm/.csv/.xls/.zip/.exe ueberspringen (auch bei Content-Disposition: inline).
  if (att.isInline && mime.startsWith("image/") && INLINE_IMAGE_EXTENSIONS.has(ext)) {
    return true;
  }

  return false;
}

export function neutralizeCsvFormula(val: string): string {
  const s = String(val ?? "");
  if (!s) return s;
  const first = s[0];
  if (first === "=" || first === "+" || first === "-" || first === "@" || first === "\t" || first === "\r") {
    return `'${s}`;
  }
  return s;
}

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await crypto.subtle.digest("SHA-256", copy);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function startsWithBytes(data: Uint8Array, sig: number[]): boolean {
  if (data.length < sig.length) return false;
  for (let i = 0; i < sig.length; i++) {
    if (data[i] !== sig[i]) return false;
  }
  return true;
}

function containsAscii(data: Uint8Array, needle: string, fromStart?: number, toEnd?: number): boolean {
  const start = Math.max(0, fromStart ?? 0);
  const end = Math.min(data.length, toEnd ?? data.length);
  const nLen = needle.length;
  if (end - start < nLen) return false;
  outer: for (let i = start; i <= end - nLen; i++) {
    for (let j = 0; j < nLen; j++) {
      if (data[i + j] !== needle.charCodeAt(j)) continue outer;
    }
    return true;
  }
  return false;
}

const OLE2_MAGIC = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
const ZIP_MAGIC = [0x50, 0x4b, 0x03, 0x04];
const PDF_MAGIC = [0x25, 0x50, 0x44, 0x46, 0x2d]; // %PDF-
const PE_MAGIC = [0x4d, 0x5a]; // MZ
const ELF_MAGIC = [0x7f, 0x45, 0x4c, 0x46];

function readU16LE(view: DataView, offset: number): number {
  return view.getUint16(offset, true);
}
function readU32LE(view: DataView, offset: number): number {
  return view.getUint32(offset, true);
}

async function inflateRawBounded(compBytes: Uint8Array, maxOutputBytes: number): Promise<Uint8Array> {
  const copy = new Uint8Array(compBytes.byteLength);
  copy.set(compBytes);
  const ds = new DecompressionStream("deflate-raw");
  const writer = ds.writable.getWriter();
  writer.write(copy).catch(() => { /* handled on reader */ });
  writer.close().catch(() => { /* handled on reader */ });

  const reader = ds.readable.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxOutputBytes) {
        await reader.cancel().catch(() => { /* ignore */ });
        throw new Error("ZIP_BOMB_DECOMPRESSED_LIMIT");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const out = new Uint8Array(total);
  let pos = 0;
  for (const c of chunks) {
    out.set(c, pos);
    pos += c.byteLength;
  }
  return out;
}

async function inspectOoxmlZip(
  bytes: Uint8Array,
  extension: string
): Promise<{ errors: ValidationErrorItem[]; flags: Record<string, unknown> }> {
  const errors: ValidationErrorItem[] = [];
  const flags: Record<string, unknown> = {
    zip_checked: true,
    has_vba_project: false,
    entry_count: 0,
    total_uncompressed_bytes: 0,
  };

  if (startsWithBytes(bytes, OLE2_MAGIC)) {
    errors.push({
      code: "OLE2_LEGACY_OR_ENCRYPTED_REJECTED",
      message: "Datei besitzt einen OLE2-Container-Header (altes .xls oder verschlüsseltes Excel).",
    });
    return { errors, flags };
  }

  if (!startsWithBytes(bytes, ZIP_MAGIC)) {
    errors.push({
      code: "INVALID_ZIP_MAGIC",
      message: "Excel-Datei (.xlsx/.xlsm) besitzt keinen gültigen ZIP/OOXML-Header.",
    });
    return { errors, flags };
  }

  if (bytes.length < 22) {
    errors.push({ code: "ZIP_CORRUPT_DIRECTORY", message: "ZIP-Datei ist abgeschnitten." });
    return { errors, flags };
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  // EOCD suchen (max. 65535 Bytes Kommentar + 22 Bytes EOCD)
  const minEocdOffset = Math.max(0, bytes.length - 65557);
  let eocdOffset = -1;
  for (let i = bytes.length - 22; i >= minEocdOffset; i--) {
    if (readU32LE(view, i) === 0x06054b50) {
      const commentLen = readU16LE(view, i + 20);
      if (i + 22 + commentLen === bytes.length) {
        eocdOffset = i;
        break;
      }
    }
  }

  if (eocdOffset === -1) {
    errors.push({ code: "ZIP_CORRUPT_DIRECTORY", message: "Kein gültiges ZIP-End-of-Central-Directory gefunden." });
    return { errors, flags };
  }

  // ZIP64 Locator pruefen (direkt vor EOCD: 20 Bytes, Signatur 0x07064b50)
  if (eocdOffset >= 20 && readU32LE(view, eocdOffset - 20) === 0x07064b50) {
    errors.push({ code: "ZIP64_NOT_ALLOWED", message: "ZIP64-Archive werden aus Sicherheitsgründen abgelehnt." });
    return { errors, flags };
  }

  const diskNo = readU16LE(view, eocdOffset + 4);
  const cdDiskNo = readU16LE(view, eocdOffset + 6);
  const entriesOnDisk = readU16LE(view, eocdOffset + 8);
  const totalEntries = readU16LE(view, eocdOffset + 10);
  const cdSize = readU32LE(view, eocdOffset + 12);
  const cdOffset = readU32LE(view, eocdOffset + 16);

  if (
    entriesOnDisk === 0xffff ||
    totalEntries === 0xffff ||
    cdSize === 0xffffffff ||
    cdOffset === 0xffffffff
  ) {
    errors.push({ code: "ZIP64_NOT_ALLOWED", message: "ZIP64-Sentinels im EOCD erkannt und abgelehnt." });
    return { errors, flags };
  }

  if (diskNo !== 0 || cdDiskNo !== 0 || entriesOnDisk !== totalEntries) {
    errors.push({ code: "ZIP_CORRUPT_DIRECTORY", message: "Mehrteilige ZIP-Archive werden nicht unterstützt." });
    return { errors, flags };
  }

  if (totalEntries > MAX_ZIP_ENTRIES) {
    errors.push({
      code: "ZIP_BOMB_REJECTED",
      message: `Zu viele Archiv-Einträge (${totalEntries} > ${MAX_ZIP_ENTRIES}).`,
    });
    return { errors, flags };
  }

  if (cdOffset + cdSize > eocdOffset) {
    errors.push({ code: "ZIP_CORRUPT_DIRECTORY", message: "Central Directory überschreitet Dateigrenzen." });
    return { errors, flags };
  }

  flags.entry_count = totalEntries;

  let ptr = cdOffset;
  let totalUncompressed = 0;
  let hasContentTypes = false;
  let hasWorkbookXml = false;
  let hasVbaProject = false;
  const seenNames = new Set<string>();
  const byteRanges: { start: number; end: number; name: string }[] = [];
  const xmlToInspect: { name: string; method: number; dataStart: number; compSize: number; uncompSize: number }[] = [];
  const td = new TextDecoder("utf-8", { fatal: false });

  for (let idx = 0; idx < totalEntries; idx++) {
    if (ptr + 46 > cdOffset + cdSize) {
      errors.push({ code: "ZIP_CORRUPT_DIRECTORY", message: "Central-Directory-Eintrag abgeschnitten." });
      return { errors, flags };
    }
    if (readU32LE(view, ptr) !== 0x02014b50) {
      errors.push({ code: "ZIP_CORRUPT_DIRECTORY", message: "Ungültige Central-Directory-Signatur." });
      return { errors, flags };
    }

    const gpFlag = readU16LE(view, ptr + 8);
    const method = readU16LE(view, ptr + 10);
    const compSize = readU32LE(view, ptr + 20);
    const uncompSize = readU32LE(view, ptr + 24);
    const nameLen = readU16LE(view, ptr + 28);
    const extraLen = readU16LE(view, ptr + 30);
    const commentLen = readU16LE(view, ptr + 32);
    const localHeaderOffset = readU32LE(view, ptr + 42);

    const cdEntryEnd = ptr + 46 + nameLen + extraLen + commentLen;
    if (cdEntryEnd > cdOffset + cdSize) {
      errors.push({ code: "ZIP_CORRUPT_DIRECTORY", message: "Central-Directory-Felder ausserhalb der Grenzen." });
      return { errors, flags };
    }

    if ((gpFlag & 0x0001) !== 0) {
      errors.push({ code: "ZIP_ENCRYPTED_REJECTED", message: "Verschlüsselte ZIP-Einträge sind nicht erlaubt." });
      return { errors, flags };
    }

    if (compSize === 0xffffffff || uncompSize === 0xffffffff || localHeaderOffset === 0xffffffff) {
      errors.push({ code: "ZIP64_NOT_ALLOWED", message: "ZIP64-Eintrag im Central Directory abgelehnt." });
      return { errors, flags };
    }

    // Extra-Field auf ZIP64-Block (0x0001) pruefen
    let ePtr = ptr + 46 + nameLen;
    const eEnd = ePtr + extraLen;
    while (ePtr + 4 <= eEnd) {
      const hdrId = readU16LE(view, ePtr);
      const dataSz = readU16LE(view, ePtr + 2);
      if (hdrId === 0x0001) {
        errors.push({ code: "ZIP64_NOT_ALLOWED", message: "ZIP64 Extra-Field erkannt und abgelehnt." });
        return { errors, flags };
      }
      ePtr += 4 + dataSz;
    }

    const rawName = td.decode(bytes.subarray(ptr + 46, ptr + 46 + nameLen));
    if (
      rawName.includes("\0") ||
      rawName.startsWith("/") ||
      rawName.startsWith("\\") ||
      rawName.includes("\\") ||
      rawName.includes(":") ||
      rawName.split("/").some((seg) => seg === "..")
    ) {
      errors.push({ code: "ZIP_PATH_TRAVERSAL", message: `Unzulässiger Pfad im Archiv: "${rawName.slice(0, 80)}".` });
      return { errors, flags };
    }

    const normName = rawName.toLowerCase();
    if (seenNames.has(normName)) {
      errors.push({ code: "ZIP_DUPLICATE_ENTRIES", message: `Doppelter Archiv-Eintrag: "${rawName.slice(0, 80)}".` });
      return { errors, flags };
    }
    seenNames.add(normName);

    totalUncompressed += uncompSize;
    if (totalUncompressed > MAX_ZIP_UNCOMPRESSED_BYTES) {
      errors.push({
        code: "ZIP_BOMB_REJECTED",
        message: `Unkomprimierte Archivgrösse überschreitet Limit (${MAX_ZIP_UNCOMPRESSED_BYTES} Bytes).`,
      });
      return { errors, flags };
    }
    if (compSize > 0 && uncompSize / compSize > MAX_ZIP_COMPRESSION_RATIO) {
      errors.push({
        code: "ZIP_BOMB_REJECTED",
        message: `Verdächtiges Kompressionsverhältnis in "${rawName.slice(0, 80)}".`,
      });
      return { errors, flags };
    }
    if (compSize === 0 && uncompSize > 0) {
      errors.push({
        code: "ZIP_BOMB_REJECTED",
        message: `Ungültiges Grössenverhältnis (0 komprimiert, ${uncompSize} unkomprimiert).`,
      });
      return { errors, flags };
    }

    // Local File Header pruefen & Byte-Bereich auf Ueberlappung erfassen
    if (localHeaderOffset + 30 > cdOffset) {
      errors.push({ code: "ZIP_CORRUPT_DIRECTORY", message: "Local File Header ausserhalb der Grenzen." });
      return { errors, flags };
    }
    if (readU32LE(view, localHeaderOffset) !== 0x04034b50) {
      errors.push({ code: "ZIP_CORRUPT_DIRECTORY", message: "Ungültige Local-File-Header-Signatur." });
      return { errors, flags };
    }

    const lfNameLen = readU16LE(view, localHeaderOffset + 26);
    const lfExtraLen = readU16LE(view, localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + lfNameLen + lfExtraLen;
    const dataEnd = dataStart + compSize;

    if (dataEnd > cdOffset) {
      errors.push({ code: "ZIP_CORRUPT_DIRECTORY", message: "Eintragsdaten ragen in das Central Directory." });
      return { errors, flags };
    }

    byteRanges.push({ start: localHeaderOffset, end: dataEnd, name: rawName });

    if (normName === "[content_types].xml") hasContentTypes = true;
    if (normName === "xl/workbook.xml") hasWorkbookXml = true;
    if (normName === "xl/vbaproject.bin" || normName.endsWith("/vbaproject.bin")) hasVbaProject = true;

    if (normName.endsWith(".xml") || normName.endsWith(".rels")) {
      xmlToInspect.push({ name: rawName, method, dataStart, compSize, uncompSize });
    }

    ptr = cdEntryEnd;
  }

  // Ueberlappende Byte-Bereiche pruefen
  byteRanges.sort((a, b) => a.start - b.start);
  for (let i = 1; i < byteRanges.length; i++) {
    if (byteRanges[i].start < byteRanges[i - 1].end) {
      errors.push({
        code: "ZIP_OVERLAPPING_ENTRIES",
        message: "Überlappende Byte-Bereiche im ZIP-Archiv erkannt.",
      });
      return { errors, flags };
    }
  }

  flags.total_uncompressed_bytes = totalUncompressed;
  flags.has_vba_project = hasVbaProject;

  if (!hasContentTypes || !hasWorkbookXml) {
    errors.push({
      code: "INVALID_OOXML_STRUCTURE",
      message: "Pflichtdateien [Content_Types].xml oder xl/workbook.xml fehlen.",
    });
    return { errors, flags };
  }

  if (extension === "xlsx" && hasVbaProject) {
    errors.push({
      code: "XLSX_CONTAINS_VBA_MISMATCH",
      message: "Eine .xlsx-Datei darf kein VBA-Makroprojekt (xl/vbaProject.bin) enthalten.",
    });
    return { errors, flags };
  }

  // XXE-Pruefung auf XML / RELS
  for (const xmlEntry of xmlToInspect) {
    if (xmlEntry.uncompSize > MAX_XML_INSPECT_BYTES) {
      errors.push({
        code: "ZIP_BOMB_REJECTED",
        message: `XML-Datei "${xmlEntry.name.slice(0, 60)}" überschreitet Inspektionslimit.`,
      });
      return { errors, flags };
    }
    const slice = bytes.subarray(xmlEntry.dataStart, xmlEntry.dataStart + xmlEntry.compSize);
    let contentBytes: Uint8Array;
    try {
      if (xmlEntry.method === 0) {
        contentBytes = slice;
      } else if (xmlEntry.method === 8) {
        contentBytes = await inflateRawBounded(slice, Math.max(xmlEntry.uncompSize + 64, 1024));
      } else {
        errors.push({
          code: "ZIP_UNSUPPORTED_METHOD",
          message: `Nicht unterstützte ZIP-Kompressionsmethode (${xmlEntry.method}).`,
        });
        return { errors, flags };
      }
    } catch (_) {
      errors.push({
        code: "ZIP_BOMB_REJECTED",
        message: `Dekompressionsfehler oder Bombenschutz bei "${xmlEntry.name.slice(0, 60)}".`,
      });
      return { errors, flags };
    }

    const xmlText = td.decode(contentBytes);
    if (/<!\s*(DOCTYPE|ENTITY)\b/i.test(xmlText)) {
      errors.push({
        code: "XML_XXE_REJECTED",
        message: `Unzulässige DTD/ENTITY-Deklaration in "${xmlEntry.name.slice(0, 60)}".`,
      });
      return { errors, flags };
    }
  }

  return { errors, flags };
}

function inspectCsv(bytes: Uint8Array): { errors: ValidationErrorItem[]; flags: Record<string, unknown> } {
  const errors: ValidationErrorItem[] = [];
  const flags: Record<string, unknown> = { csv_checked: true };

  if (
    startsWithBytes(bytes, ZIP_MAGIC) ||
    startsWithBytes(bytes, PDF_MAGIC) ||
    startsWithBytes(bytes, OLE2_MAGIC) ||
    startsWithBytes(bytes, PE_MAGIC) ||
    startsWithBytes(bytes, ELF_MAGIC)
  ) {
    errors.push({ code: "CSV_BINARY_SIGNATURE", message: "CSV-Datei enthält eine Binärsignatur." });
    return { errors, flags };
  }

  let printable = 0;
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i];
    if (b === 0) {
      errors.push({ code: "CSV_CONTAINS_NUL", message: "CSV-Datei enthält unzulässige NUL-Bytes." });
      return { errors, flags };
    }
    if (b === 9 || b === 10 || b === 13 || (b >= 32 && b <= 126) || b >= 128) {
      printable++;
    }
  }

  if (bytes.length > 0 && printable / bytes.length < 0.95) {
    errors.push({ code: "CSV_NOT_TEXT", message: "CSV-Datei enthält zu viele nicht-druckbare Zeichen." });
    return { errors, flags };
  }

  const text = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
  const lines = text.split(/\r?\n/);
  if (lines.length > MAX_CSV_LINES) {
    errors.push({ code: "CSV_TOO_MANY_LINES", message: `CSV überschreitet Zeilenlimit (${MAX_CSV_LINES}).` });
    return { errors, flags };
  }
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].length > MAX_CSV_LINE_CHARS) {
      errors.push({ code: "CSV_LINE_TOO_LONG", message: `CSV-Zeile ${i + 1} überschreitet Limit (${MAX_CSV_LINE_CHARS}).` });
      return { errors, flags };
    }
  }

  flags.line_count = lines.length;
  return { errors, flags };
}

function inspectPdf(bytes: Uint8Array): { errors: ValidationErrorItem[]; flags: Record<string, unknown> } {
  const errors: ValidationErrorItem[] = [];
  const hasJs = containsAscii(bytes, "/JavaScript") || containsAscii(bytes, "/JS ");
  const hasLaunch = containsAscii(bytes, "/Launch");
  const flags: Record<string, unknown> = {
    pdf_checked: true,
    has_pdf_js: hasJs,
    has_pdf_launch: hasLaunch,
  };

  if (!startsWithBytes(bytes, PDF_MAGIC)) {
    errors.push({ code: "INVALID_PDF_MAGIC", message: "PDF-Datei startet nicht mit %PDF-." });
    return { errors, flags };
  }

  const tailStart = Math.max(0, bytes.length - 4096);
  if (!containsAscii(bytes, "%%EOF", tailStart, bytes.length)) {
    errors.push({ code: "INVALID_PDF_STRUCTURE", message: "PDF-Datei besitzt kein %%EOF-Ende." });
    return { errors, flags };
  }

  return { errors, flags };
}

export async function validateResultAttachment(
  originalFilename: string,
  bytes: Uint8Array
): Promise<AttachmentValidationResult> {
  const sanitizedFilename = sanitizeFilename(originalFilename);
  const extension = getFileExtension(sanitizedFilename);
  const sha256 = await sha256Hex(bytes);
  const errors: ValidationErrorItem[] = [];
  let securityFlags: Record<string, unknown> = { magic_ok: false };

  if (extension === "xls") {
    errors.push({
      code: "LEGACY_XLS_NOT_ALLOWED",
      message: "Altes binäres Excel-Format (.xls) ist aus Sicherheitsgründen nicht erlaubt. Bitte als .xlsx oder .csv senden.",
    });
  } else if (!ALLOWED_EXTENSIONS.has(extension)) {
    errors.push({
      code: "EXTENSION_NOT_ALLOWED",
      message: `Dateiendung ".${extension || "(ohne)"}" ist nicht erlaubt (erlaubt: .xlsx, .xlsm, .csv, .pdf).`,
    });
  }

  if (bytes.length === 0) {
    errors.push({ code: "EMPTY_FILE", message: "Der Anhang ist leer (0 Bytes)." });
  } else if (bytes.length > MAX_ATTACHMENT_BYTES) {
    errors.push({
      code: "FILE_TOO_LARGE",
      message: `Der Anhang ist zu gross (${bytes.length} Bytes, max. ${MAX_ATTACHMENT_BYTES} Bytes / 10 MiB).`,
    });
  }

  if (errors.length === 0) {
    let checkRes: { errors: ValidationErrorItem[]; flags: Record<string, unknown> };
    if (extension === "pdf") {
      checkRes = inspectPdf(bytes);
    } else if (extension === "xlsx" || extension === "xlsm") {
      checkRes = await inspectOoxmlZip(bytes, extension);
    } else {
      checkRes = inspectCsv(bytes);
    }
    errors.push(...checkRes.errors);
    securityFlags = { ...checkRes.flags, magic_ok: checkRes.errors.length === 0 };
  }

  return {
    valid: errors.length === 0,
    sanitizedFilename,
    extension,
    canonicalMimeType: CANONICAL_MIME_BY_EXT[extension] || "application/octet-stream",
    sizeBytes: bytes.length,
    sha256,
    errors,
    securityFlags,
  };
}
