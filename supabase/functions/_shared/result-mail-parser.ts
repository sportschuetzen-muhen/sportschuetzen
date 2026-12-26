// supabase/functions/_shared/result-mail-parser.ts
// ==============================================================================
// Serverseitige Klassifikation & Parser fuer Resultate-Anhaenge (Phase 1)
//
// Unterstuetzt:
//   - sgm (Excel .xlsx/.xlsm Blatt 'Start')
//   - smm (Excel/CSV & eindeutig auswertbare Text-PDFs)
//   - grenzland (Text-PDF Rangliste IKSV)
//   - jm_verein, jm_verband, jm_kantonal (Excel/CSV)
//   - unknown (zur manuellen Sichtung & Reklassifikation)
//
// Wichtige Invarianten:
//   - Kein new Date().getFullYear(): Saisonjahr kommt explizit aus Datei/Betreff
//     oder aus activeSeasonInfo (get_active_season_info()).
//   - Strenge Lizenzprioritaet beim Schuetzen-Vorabgleich (kein stiller
//     Namens-Fallback bei vorhandener Lizenznummer — analog Migration A T43).
//   - Alle Textfelder werden ueber neutralizeCsvFormula() gegen CSV-Injection geschuetzt.
// ==============================================================================

import * as XLSX from "https://cdn.sheetjs.com/xlsx-0.20.3/package/xlsx.mjs";
import { neutralizeCsvFormula } from "./result-mail-security.ts";

export type CompetitionType =
  | "smm"
  | "sgm"
  | "grenzland"
  | "jm_verein"
  | "jm_verband"
  | "jm_kantonal"
  | "unknown";

export interface MemberLookup {
  person_number: string | number;
  first_name?: string | null;
  last_name?: string | null;
  address_number?: string | number | null;
}

export interface ActiveSeasonInfo {
  jm_active_year?: number | null;
  contests?: {
    mannschaft?: { active_year?: number | null };
    gruppe?: { active_year?: number | null };
    grenzland?: { active_year?: number | null };
  };
}

export interface ParsedResultOutput {
  competitionType: CompetitionType;
  seasonYear: number | null;
  round: number | null;
  detectedTeam: string | null;
  parseConfidence: "high" | "medium" | "low" | "none";
  parseStatus: "parsed" | "needs_manual_parse" | "failed";
  payload: Record<string, unknown>;
}

const RESULT_SUBJECT_KEYWORDS = [
  /mannschaft/i,
  /\bsmm\b/i,
  /\bgruppe\b/i,
  /gruppenmeisterschaft/i,
  /\bsgm\b/i,
  /grenzland/i,
  /\biksv\b/i,
  /vereinswettschiessen/i,
  /vereinswettkamp/i,
  /verbandsschiessen/i,
  /verbandswettschiessen/i,
  /kantonalstich/i,
];

const FALLBACK_ATTACHMENT_KEYWORDS = [/standblatt/i, /rangliste/i, /resultate?/i];

export function matchesResultMailSubject(subject: string, contentTypeHeader: string): boolean {
  const s = String(subject || "");
  if (RESULT_SUBJECT_KEYWORDS.some((rx) => rx.test(s))) return true;
  if (/multipart\/(mixed|related)/i.test(contentTypeHeader || "") && FALLBACK_ATTACHMENT_KEYWORDS.some((rx) => rx.test(s))) {
    return true;
  }
  return false;
}

export function cleanLic(val: unknown): string {
  return String(val ?? "").replace(/\D/g, "").replace(/^0+/, "");
}

export function normName(str: unknown): string {
  return String(str ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

function resolveActiveYearForType(comp: CompetitionType, info: ActiveSeasonInfo): number | null {
  switch (comp) {
    case "smm":
      return info?.contests?.mannschaft?.active_year ?? info?.jm_active_year ?? null;
    case "sgm":
      return info?.contests?.gruppe?.active_year ?? null;
    case "grenzland":
      return info?.contests?.grenzland?.active_year ?? null;
    case "jm_verein":
    case "jm_verband":
    case "jm_kantonal":
      return info?.jm_active_year ?? null;
    default:
      return info?.jm_active_year ?? info?.contests?.mannschaft?.active_year ?? null;
  }
}

function extractYearFromText(...sources: string[]): number | null {
  for (const src of sources) {
    const m = String(src || "").match(/\b(20[2-4]\d)\b/);
    if (m) {
      const yr = parseInt(m[1], 10);
      if (yr >= 2000 && yr <= 2100) return yr;
    }
  }
  return null;
}

function classifyFromText(text: string): CompetitionType {
  const s = String(text || "");
  if (/gruppenmeisterschaft|\bsgm\b|gruppe\s*\d/i.test(s)) return "sgm";
  if (/grenzland|\biksv\b/i.test(s)) return "grenzland";
  if (/vereinswettschiessen|vereinswettkamp/i.test(s)) return "jm_verein";
  if (/verbandsschiessen|verbandswettschiessen/i.test(s)) return "jm_verband";
  if (/kantonalstich/i.test(s)) return "jm_kantonal";
  if (/mannschaft|\bsmm\b/i.test(s)) return "smm";
  return "unknown";
}

function matchMemberStrict(
  rawName: string,
  rawLic: string,
  members: MemberLookup[]
): { member: MemberLookup | null; matchStatus: "matched_lic" | "matched_name" | "unmatched" | "ambiguous" } {
  const lic = cleanLic(rawLic);
  if (lic) {
    // Strenge Lizenzprioritaet: KEIN stiller Namens-Fallback bei vorhandener Lizenz!
    const hits = members.filter((m) => cleanLic(m.address_number) === lic);
    if (hits.length === 1) return { member: hits[0], matchStatus: "matched_lic" };
    if (hits.length > 1) return { member: null, matchStatus: "ambiguous" };
    return { member: null, matchStatus: "unmatched" };
  }

  const target = normName(rawName);
  if (!target) return { member: null, matchStatus: "unmatched" };

  const hits = members.filter((m) => {
    const n1 = normName(`${m.last_name || ""} ${m.first_name || ""}`);
    const n2 = normName(`${m.first_name || ""} ${m.last_name || ""}`);
    return target === n1 || target === n2;
  });
  if (hits.length === 1) return { member: hits[0], matchStatus: "matched_name" };
  if (hits.length > 1) return { member: null, matchStatus: "ambiguous" };
  return { member: null, matchStatus: "unmatched" };
}

function parseCsvText(text: string): string[][] {
  const lines = text.split(/\r?\n/);
  return lines.map((line) => {
    let parts = line.split(";");
    if (parts.length <= 1) parts = line.split(",");
    if (parts.length <= 1) parts = line.split("\t");
    return parts.map((p) => {
      let v = p.trim();
      if (v.startsWith('"') && v.endsWith('"')) v = v.slice(1, -1);
      return v;
    });
  });
}

function getCellStr(ws: XLSX.WorkSheet, ref: string): string {
  const cell = ws[ref];
  if (!cell || cell.v === null || cell.v === undefined) return "";
  return String(cell.v).trim();
}

function getCellInt(ws: XLSX.WorkSheet, ref: string): number | null {
  const s = getCellStr(ws, ref);
  if (!s) return null;
  const n = parseInt(s, 10);
  return isNaN(n) ? null : n;
}

function parseSgmSheet(
  ws: XLSX.WorkSheet,
  filename: string,
  members: MemberLookup[],
  warnings: string[]
): { detectedTeam: string; entries: Record<string, unknown>[]; unmatchedCount: number } {
  let rawGroupNr = getCellStr(ws, "E21") || getCellStr(ws, "E20");
  if (!rawGroupNr) {
    const fnMatch = filename.match(/gruppe\s*(\d+)/i);
    if (fnMatch) rawGroupNr = fnMatch[1];
  }
  rawGroupNr = (rawGroupNr || "1").trim();
  const detectedTeam = rawGroupNr.toLowerCase().startsWith("muhen") ? rawGroupNr : `Muhen ${rawGroupNr}`;

  const roundDefs = [
    { round: 1, nameCol: "C", licCol: "D", p1Col: "E", p2Col: "F" },
    { round: 2, nameCol: "H", licCol: "I", p1Col: "K", p2Col: "L" },
    { round: 3, nameCol: "N", licCol: "O", p1Col: "Q", p2Col: "R" },
  ];

  // deno-lint-ignore no-explicit-any
  const map = new Map<string, any>();
  for (const rDef of roundDefs) {
    for (let rowIdx = 13; rowIdx <= 17; rowIdx++) {
      const stellung = rowIdx <= 15 ? "liegend" : "kniend";
      const name = getCellStr(ws, `${rDef.nameCol}${rowIdx}`);
      const lic = getCellStr(ws, `${rDef.licCol}${rowIdx}`);
      const p1 = getCellInt(ws, `${rDef.p1Col}${rowIdx}`);
      const p2 = getCellInt(ws, `${rDef.p2Col}${rowIdx}`);
      if (!name && !lic) continue;

      const key = cleanLic(lic) || normName(name);
      if (!map.has(key)) {
        map.set(key, { rawName: name, rawLic: lic, stellung, rounds: {} });
      }
      const item = map.get(key);
      if (!item.rawName && name) item.rawName = name;
      if (!item.rawLic && lic) item.rawLic = lic;
      if (p1 !== null || p2 !== null) {
        if ((p1 !== null && (p1 < 0 || p1 > 100)) || (p2 !== null && (p2 < 0 || p2 > 100))) {
          warnings.push(`INVALID_POINTS_RANGE: ${neutralizeCsvFormula(name)} Runde ${rDef.round}`);
        }
        item.rounds[String(rDef.round)] = { team: detectedTeam, p1, p2 };
      }
    }
  }

  let unmatchedCount = 0;
  const entries: Record<string, unknown>[] = [];
  for (const s of map.values()) {
    const m = matchMemberStrict(s.rawName, s.rawLic, members);
    if (!m.member) unmatchedCount++;
    entries.push({
      person_number: m.member ? String(m.member.person_number) : "",
      name: neutralizeCsvFormula(
        m.member ? `${m.member.last_name || ""} ${m.member.first_name || ""}`.trim() : s.rawName
      ),
      raw_name: neutralizeCsvFormula(s.rawName),
      lizenz: neutralizeCsvFormula(s.rawLic),
      stellung: s.stellung,
      match_status: m.matchStatus,
      rounds: s.rounds,
    });
  }

  return { detectedTeam, entries, unmatchedCount };
}

function parseSmmRows(
  rows: unknown[][],
  filename: string,
  subject: string,
  members: MemberLookup[],
  warnings: string[]
): { round: number | null; detectedTeam: string; entries: Record<string, unknown>[]; unmatchedCount: number } {
  let detectedRound: number | null = null;
  let detectedTeam = "";

  for (let r = 0; r < Math.min(10, rows.length); r++) {
    const row = (rows[r] || []) as unknown[];
    for (let c = 0; c < row.length; c++) {
      const s = String(row[c] ?? "").trim();
      const mr = s.match(/(?:runde|tour)[\s_-]?([1-7])/i);
      if (mr && !detectedRound) detectedRound = parseInt(mr[1], 10);
      if (!detectedTeam) {
        const mt = s.match(/muhen\s+([1-9])\b/i);
        if (mt) detectedTeam = `Muhen ${mt[1]}`;
      }
      if (!detectedRound && r >= 4 && (c === 6 || c === 7 || c === 8 || c === 15) && /^[1-7]$/.test(s)) {
        detectedRound = parseInt(s, 10);
      }
    }
  }

  if (!detectedRound) {
    const mFn = `${filename} ${subject}`.match(/(?:runde|tour|\br)[\s_-]?([1-7])\b/i) || filename.match(/^0?([1-7])[\s_-]/i);
    if (mFn) detectedRound = parseInt(mFn[1], 10);
  }
  if (!detectedTeam) {
    const mt = `${filename} ${subject}`.match(/(?:mannschaft|muhen)[\s_-]*([1-9])/i);
    if (mt) detectedTeam = `Muhen ${mt[1]}`;
  }

  let startRow = 5, teamCol = 1, nameCol = 2, lizCol = 5, totCol = 6;
  for (let r = 0; r < Math.min(10, rows.length); r++) {
    const row = (rows[r] || []) as unknown[];
    if (row.some((c) => /sch[üu]tze|lizenz/i.test(String(c ?? "")))) {
      startRow = r + 1;
      row.forEach((cell, c) => {
        const v = String(cell ?? "").toLowerCase().trim();
        if (v.includes("team") || v.includes("mannschaft")) teamCol = c;
        if (v.includes("schütze") || v.includes("schuetze") || v.includes("name")) nameCol = c;
        if (v.includes("lizenz")) lizCol = c;
        if (v.includes("total") || v.includes("punkte") || v.includes("resultat")) totCol = c;
      });
      break;
    }
  }

  let unmatchedCount = 0;
  const entries: Record<string, unknown>[] = [];
  for (let i = startRow; i < rows.length; i++) {
    const row = (rows[i] || []) as unknown[];
    const fullName = String(row[nameCol] ?? "").trim();
    const rawLic = String(row[lizCol] ?? "").replace(/\D/g, "");
    const team = String(row[teamCol] ?? "").trim() || detectedTeam;
    const tot = parseFloat(String(row[totCol] ?? "").replace(",", ".").trim());
    if (!fullName || isNaN(tot) || tot <= 0 || tot > 200) continue;

    const m = matchMemberStrict(fullName, rawLic, members);
    if (!m.member) unmatchedCount++;
    const rndKey = String(detectedRound || 1);
    entries.push({
      person_number: m.member ? String(m.member.person_number) : "",
      name: neutralizeCsvFormula(
        m.member ? `${m.member.last_name || ""} ${m.member.first_name || ""}`.trim() : fullName
      ),
      raw_name: neutralizeCsvFormula(fullName),
      lizenz: neutralizeCsvFormula(rawLic ? rawLic.padStart(6, "0") : ""),
      match_status: m.matchStatus,
      rounds: { [rndKey]: { team: neutralizeCsvFormula(team), points: Math.round(tot) } },
    });
  }

  if (!detectedRound) warnings.push("ROUND_NOT_DETECTED");
  return { round: detectedRound, detectedTeam, entries, unmatchedCount };
}

function parseJmRows(
  rows: unknown[][],
  comp: "jm_verein" | "jm_verband" | "jm_kantonal",
  members: MemberLookup[],
  _warnings: string[]
): { entries: Record<string, unknown>[]; unmatchedCount: number } {
  const isKantonal = comp === "jm_kantonal";
  let lizCol = isKantonal ? 0 : 2;
  let nameCol = isKantonal ? 1 : 3;
  let vornameCol = isKantonal ? 2 : 4;
  let totCol = isKantonal ? 6 : 9;
  let startRow = isKantonal ? 1 : 18;

  for (let r = 0; r < Math.min(30, rows.length); r++) {
    const row = (rows[r] || []) as unknown[];
    const rowStr = row.join(" ").toLowerCase();
    const hasLiz = rowStr.includes("lizenz") || rowStr.includes("ausweis");
    const hasName = rowStr.includes("name") || rowStr.includes("nachname") || rowStr.includes("schütze");
    const hasPoints = rowStr.includes("total") || rowStr.includes("punkte") || rowStr.includes("resultat") || rowStr.includes("passe");
    if (hasLiz && (hasName || hasPoints)) {
      startRow = r + 1;
      for (let c = 0; c < row.length; c++) {
        const cell = String(row[c] ?? "").toLowerCase().trim();
        if (cell.includes("lizenz") || cell.includes("ausweis")) lizCol = c;
        if (cell === "name" || cell === "nachname") nameCol = c;
        if (cell === "vorname") vornameCol = c;
        if (cell === "total" || cell === "punkte" || cell === "resultat") totCol = c;
      }
      break;
    }
  }

  const ignoreKeywords = [
    "verein", "vereins-nr", "funktionär", "strasse", "plz", "ort", "email", "telefon",
    "material", "etiketten", "standblätter", "kranzkarte", "sportschützenkarte", "bemerkungen",
    "bestellung", "lieferung", "verbrauch", "verloren", "retour", "nachliefern",
  ];

  let unmatchedCount = 0;
  const entries: Record<string, unknown>[] = [];
  for (let i = startRow; i < rows.length; i++) {
    const row = (rows[i] || []) as unknown[];
    if (!row || row.length < 3) continue;
    const nName = String(row[nameCol] ?? "").trim();
    const vName = String(row[vornameCol] ?? "").trim();
    const rawLic = String(row[lizCol] ?? "").trim();
    if (ignoreKeywords.some((kw) => nName.toLowerCase().includes(kw))) continue;

    let tot = parseFloat(String(row[totCol] ?? "").replace(",", "."));
    if (isKantonal && (isNaN(tot) || tot <= 0)) {
      for (let c = 3; c < row.length; c++) {
        const num = parseFloat(String(row[c] ?? "").replace(",", "."));
        if (!isNaN(num) && num > 0) {
          tot = num;
          break;
        }
      }
    }

    const fullName = `${nName} ${vName}`.trim() || nName;
    const cleanAlpha = fullName.replace(/[^a-zA-ZäöüÄÖÜ]/g, "");
    const hasNumericLic = rawLic.replace(/\D/g, "").length >= 4;
    if (!(hasNumericLic || cleanAlpha.length >= 3) || isNaN(tot) || tot <= 0) continue;

    const m = matchMemberStrict(fullName, rawLic, members);
    if (!m.member) unmatchedCount++;
    entries.push({
      person_number: m.member ? String(m.member.person_number) : "",
      name: neutralizeCsvFormula(
        m.member ? `${m.member.last_name || ""} ${m.member.first_name || ""}`.trim() : fullName
      ),
      raw_name: neutralizeCsvFormula(fullName),
      lizenz: neutralizeCsvFormula(rawLic.replace(/\D/g, "").padStart(6, "0")),
      match_status: m.matchStatus,
      points: tot,
    });
  }

  return { entries, unmatchedCount };
}

interface PdfTextItem {
  page: number;
  text: string;
  x: number;
  y: number;
}

async function extractPdfTextItems(bytes: Uint8Array): Promise<{ items: PdfTextItem[]; lines: string[]; error?: string }> {
  try {
    // Dynamic import so non-PDF paths never pay PDF.js startup cost
    const pdfjs = await import("https://esm.sh/pdfjs-dist@4.10.38/legacy/build/pdf.mjs");
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const loadingTask = pdfjs.getDocument({
      data: copy,
      isEvalSupported: false,
      disableFontFace: true,
      useSystemFonts: false,
      verbosity: 0,
    });
    const pdf = await loadingTask.promise;
    const items: PdfTextItem[] = [];
    const lines: string[] = [];

    for (let p = 1; p <= Math.min(pdf.numPages, 25); p++) {
      const page = await pdf.getPage(p);
      const tc = await page.getTextContent();
      const pageItems: PdfTextItem[] = [];
      for (const it of tc.items || []) {
        const txt = String((it as { str?: string }).str || "").trim();
        if (!txt) continue;
        const tr = (it as { transform?: number[] }).transform || [0, 0, 0, 0, 0, 0];
        const pi = { page: p, text: txt, x: tr[4] || 0, y: tr[5] || 0 };
        items.push(pi);
        pageItems.push(pi);
      }

      pageItems.sort((a, b) => (Math.abs(b.y - a.y) > 3.5 ? b.y - a.y : a.x - b.x));
      let cur: PdfTextItem[] = [];
      let curY: number | null = null;
      for (const it of pageItems) {
        if (curY === null || Math.abs(curY - it.y) <= 3.5) {
          cur.push(it);
          curY = it.y;
        } else {
          cur.sort((a, b) => a.x - b.x);
          lines.push(cur.map((i) => i.text).join(" "));
          cur = [it];
          curY = it.y;
        }
      }
      if (cur.length > 0) {
        cur.sort((a, b) => a.x - b.x);
        lines.push(cur.map((i) => i.text).join(" "));
      }
    }

    return { items, lines };
  } catch (err) {
    return { items: [], lines: [], error: (err as Error)?.message || String(err) };
  }
}

export async function parseResultAttachment(params: {
  bytes: Uint8Array;
  extension: string;
  sanitizedFilename: string;
  mailSubject: string;
  mailBodyExcerpt: string;
  members: MemberLookup[];
  activeSeasonInfo: ActiveSeasonInfo;
}): Promise<ParsedResultOutput> {
  const { bytes, extension, sanitizedFilename, mailSubject, mailBodyExcerpt, members, activeSeasonInfo } = params;
  const warnings: string[] = [];

  if (extension === "pdf") {
    const pdfRes = await extractPdfTextItems(bytes);
    const fullText = pdfRes.lines.join("\n");

    if (pdfRes.error || fullText.trim().length < 30) {
      const fallbackComp = classifyFromText(`${sanitizedFilename} ${mailSubject} ${mailBodyExcerpt}`);
      const activeYr = resolveActiveYearForType(fallbackComp, activeSeasonInfo);
      const explicitYr = extractYearFromText(sanitizedFilename, mailSubject);
      if (pdfRes.error) warnings.push(`PDF_TEXT_EXTRACTION_UNAVAILABLE: ${pdfRes.error.slice(0, 120)}`);
      else warnings.push("PDF_SCAN_OR_EMPTY_TEXT");
      if (explicitYr && activeYr && explicitYr !== activeYr) warnings.push("SEASON_YEAR_MISMATCH_WITH_ACTIVE");

      return {
        competitionType: fallbackComp,
        seasonYear: explicitYr ?? activeYr,
        round: null,
        detectedTeam: null,
        parseConfidence: "low",
        parseStatus: "needs_manual_parse",
        payload: { entries: [], warnings, meta: { source: "pdf_manual_fallback" } },
      };
    }

    // Klassifikationsprioritaet: Dateiinhalt > Dateiname > Betreff/Text
    let comp = classifyFromText(fullText);
    if (comp === "unknown") comp = classifyFromText(sanitizedFilename);
    if (comp === "unknown") comp = classifyFromText(`${mailSubject} ${mailBodyExcerpt}`);

    const explicitYr = extractYearFromText(fullText, sanitizedFilename, mailSubject);
    const activeYr = resolveActiveYearForType(comp, activeSeasonInfo);
    const seasonYear = explicitYr ?? activeYr;
    if (explicitYr && activeYr && explicitYr !== activeYr) {
      warnings.push("SEASON_YEAR_MISMATCH_WITH_ACTIVE");
    }

    if (comp === "grenzland") {
      let detectedRound: number | null = null;
      const rndMatch = fullText.match(/runde\s*([1-3])/i) || sanitizedFilename.match(/(?:runde|r)[\s_-]?([1-3])/i);
      if (rndMatch) detectedRound = parseInt(rndMatch[1], 10);
      if (!detectedRound) warnings.push("ROUND_NOT_DETECTED");

      const entries: Record<string, unknown>[] = [];
      let unmatchedCount = 0;
      const rndKey = String(detectedRound || 1);

      for (let i = 0; i < pdfRes.lines.length; i++) {
        const line = pdfRes.lines[i];
        if (!(/sportschützen\s+muhen/i.test(line) || /muhen\s+ringe\s+gesamt/i.test(line))) continue;
        let groupNr = "1";
        let offset = 1;
        if (i + offset < pdfRes.lines.length && /gruppe\s*(\d+)/i.test(pdfRes.lines[i + offset])) {
          groupNr = pdfRes.lines[i + offset].match(/gruppe\s*(\d+)/i)![1];
          offset++;
        } else {
          const directGrp = line.match(/gruppe\s*(\d+)/i);
          if (directGrp) groupNr = directGrp[1];
        }
        const teamName = `Muhen ${groupNr}`;
        let groupCount = 0;
        let sumPts = 0;

        while (i + offset < pdfRes.lines.length && groupCount < 4) {
          const m = pdfRes.lines[i + offset].match(/^([a-zA-ZÀ-ÿ\s'.-]+?)\s+(\d{1,3})$/);
          if (!m) break;
          const rawName = m[1].trim();
          const pts = parseInt(m[2], 10);
          if (pts < 0 || pts > 100) break;
          const matched = matchMemberStrict(rawName, "", members);
          if (!matched.member) unmatchedCount++;
          entries.push({
            person_number: matched.member ? String(matched.member.person_number) : "",
            name: neutralizeCsvFormula(
              matched.member ? `${matched.member.last_name || ""} ${matched.member.first_name || ""}`.trim() : rawName
            ),
            raw_name: neutralizeCsvFormula(rawName),
            match_status: matched.matchStatus,
            rounds: { [rndKey]: { team: teamName, p1: pts } },
          });
          sumPts += pts;
          groupCount++;
          offset++;
        }

        if (i + offset < pdfRes.lines.length && /^\d{2,3}$/.test(pdfRes.lines[i + offset])) {
          const declaredTotal = parseInt(pdfRes.lines[i + offset], 10);
          if (declaredTotal !== sumPts) warnings.push(`GRENZLAND_SUM_MISMATCH_${teamName}`);
        }
      }

      if (unmatchedCount > 0) warnings.push(`UNMATCHED_SHOOTERS:${unmatchedCount}`);
      const high = entries.length > 0 && detectedRound !== null && unmatchedCount === 0 && warnings.length === 0;
      return {
        competitionType: "grenzland",
        seasonYear,
        round: detectedRound,
        detectedTeam: null,
        parseConfidence: entries.length === 0 ? "low" : high ? "high" : "medium",
        parseStatus: entries.length === 0 ? "needs_manual_parse" : "parsed",
        payload: { entries, warnings, meta: { source: "pdf_grenzland" } },
      };
    }

    if (comp === "smm") {
      let detectedRound: number | null = null;
      const mFn = sanitizedFilename.match(/(?:runde|tour|r)[\s_-]?([1-7])/i) || sanitizedFilename.match(/^0?([1-7])[\s_-]/i);
      if (mFn) detectedRound = parseInt(mFn[1], 10);
      if (!detectedRound) {
        const mTxt = fullText.match(/(?:runde|tour)[\s/:]*([1-7])/i);
        if (mTxt) detectedRound = parseInt(mTxt[1], 10);
      }
      if (!detectedRound) warnings.push("ROUND_NOT_DETECTED");

      let detectedTeam: string | null = null;
      const mTeam = `${sanitizedFilename} ${fullText}`.match(/(?:mannschaft|muhen)\s*([1-9])\b/i);
      if (mTeam) detectedTeam = `Muhen ${mTeam[1]}`;

      const entries: Record<string, unknown>[] = [];
      const seenPn = new Set<string>();
      const rndKey = String(detectedRound || 1);

      for (const mem of members) {
        const lic = cleanLic(mem.address_number);
        const padded = lic ? lic.padStart(6, "0") : "";
        const targets = lic
          ? pdfRes.items.filter((it) => it.text === padded || it.text === lic || (padded.length >= 5 && it.text.includes(padded)))
          : pdfRes.items.filter(
              (it) =>
                (mem.last_name || "").length >= 3 &&
                (mem.first_name || "").length >= 2 &&
                it.text.toLowerCase().includes((mem.last_name || "").toLowerCase()) &&
                it.text.toLowerCase().includes((mem.first_name || "").substring(0, 3).toLowerCase())
            );
        if (targets.length === 0) continue;

        let score: number | null = null;
        for (const ti of targets) {
          const nearby = pdfRes.items.filter(
            (it) => it.page === ti.page && Math.abs(it.y - ti.y) <= 15 && it.x >= 580 && it.x <= 660
          );
          for (const ns of nearby) {
            const m = ns.text.match(/\b(1\d\d|200)\b/);
            if (m) {
              score = parseInt(m[1], 10);
              break;
            }
          }
          if (score !== null) break;
        }
        const pn = String(mem.person_number);
        if (score !== null && !seenPn.has(pn)) {
          seenPn.add(pn);
          entries.push({
            person_number: pn,
            name: neutralizeCsvFormula(`${mem.last_name || ""} ${mem.first_name || ""}`.trim()),
            lizenz: padded || lic,
            match_status: lic ? "matched_lic" : "matched_name",
            rounds: { [rndKey]: { team: detectedTeam || "", points: score } },
          });
        }
      }

      const high = entries.length > 0 && detectedRound !== null && warnings.length === 0;
      return {
        competitionType: "smm",
        seasonYear,
        round: detectedRound,
        detectedTeam,
        parseConfidence: entries.length === 0 ? "low" : high ? "high" : "medium",
        parseStatus: entries.length === 0 ? "needs_manual_parse" : "parsed",
        payload: { entries, warnings, meta: { source: "pdf_smm" } },
      };
    }

    return {
      competitionType: comp,
      seasonYear,
      round: null,
      detectedTeam: null,
      parseConfidence: "low",
      parseStatus: "needs_manual_parse",
      payload: { entries: [], warnings: [...warnings, "UNSUPPORTED_PDF_LAYOUT"], meta: { source: "pdf_unclassified" } },
    };
  }

  // Excel (.xlsx/.xlsm) oder CSV — niemals Formeln, HTML oder VBA ausfuehren!
  let sheetNames: string[] = [];
  let chosenSheetName = "";
  let ws: XLSX.WorkSheet | null = null;
  let rows: unknown[][] = [];

  if (extension === "csv") {
    const text = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
    rows = parseCsvText(text);
    chosenSheetName = "csv";
    sheetNames = ["csv"];
  } else {
    const wb = XLSX.read(bytes, {
      type: "array",
      cellFormula: false,
      cellHTML: false,
      bookVBA: false,
      cellDates: false,
    });
    sheetNames = wb.SheetNames || [];
    const exactStart = sheetNames.find((s) => s.toLowerCase().trim() === "start");
    const exactInput = sheetNames.find((s) => ["eingabe", "resultatblatt"].includes(s.toLowerCase().trim()));
    chosenSheetName =
      exactStart ||
      exactInput ||
      sheetNames.find((s) => /stich|smm|mannschaft|kantonal|eingabe|resultatblatt/i.test(s)) ||
      sheetNames[0] ||
      "";
    ws = chosenSheetName ? wb.Sheets[chosenSheetName] : null;
    rows = ws ? (XLSX.utils.sheet_to_json(ws, { header: 1 }) as unknown[][]) : [];
  }

  // Klassifikationsprioritaet: Dateiinhalt > Dateiname > Betreff/Text
  const sampleContent = `${sheetNames.join(" ")} ${rows.slice(0, 15).map((r) => (r || []).join(" ")).join(" ")}`;
  let comp = classifyFromText(sampleContent);
  if (comp === "unknown" && sheetNames.some((s) => s.toLowerCase().trim() === "start")) {
    comp = "sgm";
  }
  if (comp === "unknown") comp = classifyFromText(sanitizedFilename);
  if (comp === "unknown") comp = classifyFromText(`${mailSubject} ${mailBodyExcerpt}`);

  const explicitYr = extractYearFromText(sampleContent, sanitizedFilename, mailSubject);
  const activeYr = resolveActiveYearForType(comp, activeSeasonInfo);
  const seasonYear = explicitYr ?? activeYr;
  if (explicitYr && activeYr && explicitYr !== activeYr) {
    warnings.push("SEASON_YEAR_MISMATCH_WITH_ACTIVE");
  }

  if (comp === "sgm" && ws) {
    const res = parseSgmSheet(ws, sanitizedFilename, members, warnings);
    if (res.unmatchedCount > 0) warnings.push(`UNMATCHED_SHOOTERS:${res.unmatchedCount}`);
    const high = res.entries.length > 0 && res.unmatchedCount === 0 && warnings.length === 0;
    return {
      competitionType: "sgm",
      seasonYear,
      round: null,
      detectedTeam: res.detectedTeam,
      parseConfidence: res.entries.length === 0 ? "low" : high ? "high" : "medium",
      parseStatus: res.entries.length === 0 ? "needs_manual_parse" : "parsed",
      payload: { entries: res.entries, warnings, meta: { source: "xlsx_sgm", sheet: chosenSheetName } },
    };
  }

  if (comp === "smm") {
    const res = parseSmmRows(rows, sanitizedFilename, mailSubject, members, warnings);
    if (res.unmatchedCount > 0) warnings.push(`UNMATCHED_SHOOTERS:${res.unmatchedCount}`);
    const high = res.entries.length > 0 && res.round !== null && res.unmatchedCount === 0 && warnings.length === 0;
    return {
      competitionType: "smm",
      seasonYear,
      round: res.round,
      detectedTeam: res.detectedTeam || null,
      parseConfidence: res.entries.length === 0 ? "low" : high ? "high" : "medium",
      parseStatus: res.entries.length === 0 ? "needs_manual_parse" : "parsed",
      payload: { entries: res.entries, warnings, meta: { source: `${extension}_smm`, sheet: chosenSheetName } },
    };
  }

  if (comp === "jm_verein" || comp === "jm_verband" || comp === "jm_kantonal") {
    const res = parseJmRows(rows, comp, members, warnings);
    if (res.unmatchedCount > 0) warnings.push(`UNMATCHED_SHOOTERS:${res.unmatchedCount}`);
    const high = res.entries.length > 0 && res.unmatchedCount === 0 && warnings.length === 0;
    return {
      competitionType: comp,
      seasonYear,
      round: null,
      detectedTeam: null,
      parseConfidence: res.entries.length === 0 ? "low" : high ? "high" : "medium",
      parseStatus: res.entries.length === 0 ? "needs_manual_parse" : "parsed",
      payload: { entries: res.entries, warnings, meta: { source: `${extension}_${comp}`, sheet: chosenSheetName } },
    };
  }

  return {
    competitionType: comp,
    seasonYear,
    round: null,
    detectedTeam: null,
    parseConfidence: "low",
    parseStatus: "needs_manual_parse",
    payload: { entries: [], warnings: [...warnings, "UNCLASSIFIED_ATTACHMENT"], meta: { sheet: chosenSheetName } },
  };
}
