// supabase/functions/_shared/ssv-ranking-parser.ts
// ==============================================================================
// Deterministischer Discovery- & PDF-Parser fuer offizielle Swiss-Shooting-
// Ranglisten (SMM-G50 & SGM-G50, inkl. Elite & U21/Junioren).
//
// Live-verifiziert am 27.12.2026 gegen swissshooting.ch (Umbraco SSR):
//   - SMM-G50 competitionKey: ecb14420-6bfd-49f4-90cb-833fbea57cc1
//   - SGM-G50 competitionKey: ca56b8c1-a9af-4720-927a-7ebf40aeb11d
//   - PDF-Dateien liegen statisch unter https://www.swissshooting.ch/media/...
//   - robots.txt sperrt /umbraco/ -> ausschliesslich /de/resultate/ & /de/kalender/
// ==============================================================================

export type SsvCompetitionId = "smm" | "sgm";
export type SsvCategory = "elite" | "u21" | "auflage" | "alle";

export interface SsvCompetitionConfig {
  id: SsvCompetitionId;
  label: string;
  disziplin: "G50";
  competitionKey: string;
  calendarUrl: string;
  resultsBaseUrl: string;
  mailConfigKey: string;
}

export const SSV_ALLOWED_HOST = "www.swissshooting.ch";
export const SSV_FALLBACK_MAIL_KEY = "Info_Mail_Resultate_Inbox";

export const SSV_COMPETITIONS: Record<SsvCompetitionId, SsvCompetitionConfig> = {
  smm: {
    id: "smm",
    label: "SMM-G50 (Mannschaftsmeisterschaft Gewehr 50m)",
    disziplin: "G50",
    competitionKey: "ecb14420-6bfd-49f4-90cb-833fbea57cc1",
    calendarUrl:
      "https://www.swissshooting.ch/de/kalender/national/schweizer-mannschaftsmeisterschaft-gewehr-50m-smm-g50/",
    resultsBaseUrl: "https://www.swissshooting.ch/de/resultate/",
    mailConfigKey: "Info_Mail_Mannschaft",
  },
  sgm: {
    id: "sgm",
    label: "SGM-G50 (Gruppenmeisterschaft Gewehr 50m)",
    disziplin: "G50",
    competitionKey: "ca56b8c1-a9af-4720-927a-7ebf40aeb11d",
    calendarUrl:
      "https://www.swissshooting.ch/de/kalender/national/schweizer-gruppenmeisterschaft-gewehr-50m-sgm-g50/",
    resultsBaseUrl: "https://www.swissshooting.ch/de/resultate/",
    mailConfigKey: "Info_Mail_Gruppe",
  },
};

export function buildSsvResultsUrl(competitionKey: string, year: number): string {
  return `https://www.swissshooting.ch/de/resultate/?competitionKey=${encodeURIComponent(competitionKey)}&year=${encodeURIComponent(String(year))}`;
}

export interface DiscoveredSsvLink {
  url: string;
  title: string;
  versionLabel: string; // e.g. '07.09.2026'
  isoDate: string | null; // YYYY-MM-DD
  filename: string;
  kategorie: SsvCategory;
  roundCode: string; // r1..r7, final, qualifikation_final, auf_abstieg, sonstige
  runde: number | null;
}

export interface PdfPageText {
  page: number;
  lines: string[];
  rawText: string;
}

export interface PlausibilityCheck {
  code: string;
  severity: "info" | "warning" | "error";
  mannschaft?: string | null;
  message: string;
}

export interface ParsedRankingEntry {
  verein: string;
  mannschaft: string;
  verband: string | null;
  liga_gruppe: string | null;
  rang: number | null;
  ist_geteilter_rang: boolean;
  wertungstyp: "runde" | "kumuliert_gesamt" | "matchpunkte";
  punkte: number | null;
  runden_punkte: number | null;
  gegner: string | null;
  gegner_punkte: number | null;
  match_punkte: number | null;
  innenzehen: number | null;
  qualifikation_flag: string | null;
  auszeichnung_flag: string | null;
  seiten_referenz: number | null;
  rohtext_zeile: string | null;
  extra_meta: Record<string, unknown>;
}

export interface ParsedSsvDocument {
  wettbewerb: SsvCompetitionId;
  disziplin: "G50";
  kategorie: SsvCategory;
  saison_jahr: number | null;
  round_code: string;
  runde: number | null;
  datum: string | null;
  stand: string | null;
  parse_status: "parsed" | "needs_review" | "no_muhen_found" | "failed";
  extraction_mode: "deterministic_pdfjs";
  entries: ParsedRankingEntry[];
  plausibility_checks: PlausibilityCheck[];
  extra_meta: Record<string, unknown>;
}

function decodeHtmlEntities(input: string): string {
  return String(input || "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/&ndash;/g, "–")
    .replace(/&mdash;/g, "—")
    .replace(/&#(\d+);/g, (_, num) => {
      const code = parseInt(num, 10);
      return Number.isFinite(code) ? String.fromCharCode(code) : _;
    })
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCharCode(code) : _;
    });
}

function stripTags(html: string): string {
  return decodeHtmlEntities(String(html || "").replace(/<[^>]+>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

export function sanitizePdfFilename(rawName: string): string {
  let s = String(rawName || "rangliste.pdf")
    .replace(/[\u0000-\u001f\u007f]+/g, "")
    .replace(/\\/g, "/");
  s = s.split("/").pop() || "rangliste.pdf";
  s = s.replace(/\.\.+/g, ".").replace(/^\.+/, "").trim();
  if (!s.toLowerCase().endsWith(".pdf")) s += ".pdf";
  return s.slice(0, 200);
}

export function parseSwissDateToIso(str: string | null | undefined): string | null {
  if (!str) return null;
  const m = String(str).match(/\b(\d{1,2})\.(\d{1,2})\.(\d{4})\b/);
  if (!m) return null;
  const day = parseInt(m[1], 10);
  const month = parseInt(m[2], 10);
  const year = parseInt(m[3], 10);
  if (year < 2000 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (
    isNaN(dt.getTime()) ||
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() + 1 !== month ||
    dt.getUTCDate() !== day
  ) {
    return null;
  }
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function parsePdfCreationDate(raw: unknown): string | null {
  if (!raw) return null;
  const m = String(raw).match(/D:(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})/);
  if (!m) return null;
  return `${m[3]}.${m[2]}.${m[1]} ${m[4]}:${m[5]}:${m[6]}`;
}

export function parseSwissInt(raw: string | null | undefined): number | null {
  if (raw === null || raw === undefined) return null;
  const cleaned = String(raw).replace(/['’ʼ`\u00a0\u202f\s]/g, "");
  if (!/^\d+$/.test(cleaned)) return null;
  const n = parseInt(cleaned, 10);
  return Number.isFinite(n) ? n : null;
}

export function normalizeMuhenTeam(rawTeam: string): string {
  const s = String(rawTeam || "").replace(/\s+/g, " ").trim();
  const m = s.match(/muhen[^0-9]*(\d+)/i);
  if (m) return `Muhen ${m[1]}`;
  if (/muhen/i.test(s)) return "Muhen";
  return s;
}

export function classifySsvTitle(
  title: string,
  filename: string,
  wettbewerb: SsvCompetitionId
): { kategorie: SsvCategory; roundCode: string; runde: number | null } {
  const combined = `${title || ""} ${filename || ""}`;
  let kategorie: SsvCategory = "elite";
  if (wettbewerb === "sgm" && /(junioren|junior|juniors|\bu21\b)/i.test(combined)) {
    kategorie = "u21";
  } else if (/auflage/i.test(combined)) {
    kategorie = "auflage";
  }

  let runde: number | null = null;
  let roundCode = "sonstige";

  if (/auf[\s/-]*abstiegs?/i.test(combined)) {
    roundCode = "auf_abstieg";
  } else if (/qualifikations?(?:runde)?|final[\s_-]*qualifikation/i.test(combined)) {
    roundCode = "qualifikation_final";
  } else if (/\bfinal(?:runde|wettkampf)?\b/i.test(combined)) {
    roundCode = "final";
  } else {
    const mRound =
      String(title || "").match(/(\d+)\s*\.\s*(?:runde|tour)/i) ||
      String(title || "").match(/(?:runde|tour)\s*[:/-]?\s*(\d+)/i) ||
      String(filename || "").match(/(?:_r|runde[_-]?|tour[_-]?|20\d{2}_)(\d)(?:\.pdf|\b)/i);
    if (mRound) {
      const r = parseInt(mRound[1], 10);
      if (r >= 1 && r <= 7) {
        runde = r;
        roundCode = `r${r}`;
      }
    }
  }

  return { kategorie, roundCode, runde };
}

export function parseSsvResultLinks(
  html: string,
  wettbewerb: SsvCompetitionId
): DiscoveredSsvLink[] {
  const results: DiscoveredSsvLink[] = [];
  const seenUrls = new Set<string>();
  const rowRegex = /<a\b[^>]*class="[^"]*\bc-downloads__row\b[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
  const rowAltRegex = /<a\b[^>]*href="([^"]+)"[^>]*class="[^"]*\bc-downloads__row\b[^"]*"[^>]*>([\s\S]*?)<\/a>/gi;

  const processMatch = (rawHref: string, innerHtml: string) => {
    const decodedHref = decodeHtmlEntities(rawHref).trim();
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(decodedHref, `https://${SSV_ALLOWED_HOST}`);
    } catch {
      return;
    }
    if (parsedUrl.protocol !== "https:" || parsedUrl.hostname.toLowerCase() !== SSV_ALLOWED_HOST) {
      return;
    }
    if (!parsedUrl.pathname.toLowerCase().endsWith(".pdf")) {
      return;
    }
    const cleanUrl = parsedUrl.toString();
    if (seenUrls.has(cleanUrl)) return;
    seenUrls.add(cleanUrl);

    const titleMatch = innerHtml.match(/class="[^"]*\bc-downloads__title\b[^"]*"[^>]*>([\s\S]*?)<\/span>/i);
    const verMatch = innerHtml.match(/class="[^"]*\bc-downloads__version\b[^"]*"[^>]*>([\s\S]*?)<\/span>/i);
    const title = titleMatch ? stripTags(titleMatch[1]) : stripTags(innerHtml);
    const versionLabel = verMatch ? stripTags(verMatch[1]) : "";
    const filename = sanitizePdfFilename(parsedUrl.pathname.split("/").pop() || "rangliste.pdf");
    const cls = classifySsvTitle(title, filename, wettbewerb);

    results.push({
      url: cleanUrl,
      title: title || filename,
      versionLabel,
      isoDate: parseSwissDateToIso(versionLabel),
      filename,
      kategorie: cls.kategorie,
      roundCode: cls.roundCode,
      runde: cls.runde,
    });
  };

  let m: RegExpExecArray | null;
  while ((m = rowRegex.exec(html)) !== null) {
    processMatch(m[1], m[2]);
  }
  while ((m = rowAltRegex.exec(html)) !== null) {
    processMatch(m[1], m[2]);
  }

  return results;
}

export function extractCompetitionKeyFromCalendarHtml(html: string): string | null {
  const m = String(html || "").match(/competitionKey=([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i);
  return m ? m[1].toLowerCase() : null;
}

export async function extractPdfPages(
  bytes: Uint8Array,
  maxPages = 40
): Promise<{ pages: PdfPageText[]; pageCount: number; creator: string | null; creationDate: string | null; error?: string }> {
  try {
    const pdfjs = await import("https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/legacy/build/pdf.mjs");
    if (!(globalThis as Record<string, unknown>).pdfjsWorker) {
      const workerMod = await import("https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/legacy/build/pdf.worker.mjs");
      (globalThis as Record<string, unknown>).pdfjsWorker = workerMod;
    }
    if (pdfjs.GlobalWorkerOptions) {
      pdfjs.GlobalWorkerOptions.workerSrc =
        "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/legacy/build/pdf.worker.mjs";
    }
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

    let creator: string | null = null;
    let creationDate: string | null = null;
    try {
      const meta = await pdf.getMetadata();
      const info = (meta?.info || {}) as Record<string, unknown>;
      if (info.Creator) creator = String(info.Creator).trim();
      creationDate = parsePdfCreationDate(info.CreationDate);
    } catch {
      // Optional metadata
    }

    const pages: PdfPageText[] = [];
    const limit = Math.min(pdf.numPages, maxPages);
    for (let p = 1; p <= limit; p++) {
      const page = await pdf.getPage(p);
      const tc = await page.getTextContent();
      const pageItems: { text: string; x: number; y: number }[] = [];
      for (const it of tc.items || []) {
        const txt = String((it as { str?: string }).str || "").trim();
        if (!txt) continue;
        const tr = (it as { transform?: number[] }).transform || [0, 0, 0, 0, 0, 0];
        pageItems.push({ text: txt, x: tr[4] || 0, y: tr[5] || 0 });
      }
      pageItems.sort((a, b) => (Math.abs(b.y - a.y) > 3.5 ? b.y - a.y : a.x - b.x));
      const lines: string[] = [];
      let cur: { text: string; x: number; y: number }[] = [];
      let curY: number | null = null;
      for (const it of pageItems) {
        if (curY === null || Math.abs(curY - it.y) <= 3.5) {
          cur.push(it);
          curY = it.y;
        } else {
          cur.sort((a, b) => a.x - b.x);
          lines.push(cur.map((i) => i.text).join(" ").replace(/\s+/g, " ").trim());
          cur = [it];
          curY = it.y;
        }
      }
      if (cur.length > 0) {
        cur.sort((a, b) => a.x - b.x);
        lines.push(cur.map((i) => i.text).join(" ").replace(/\s+/g, " ").trim());
      }
      pages.push({ page: p, lines, rawText: lines.join("\n") });
    }

    return { pages, pageCount: pdf.numPages, creator, creationDate };
  } catch (err) {
    return {
      pages: [],
      pageCount: 0,
      creator: null,
      creationDate: null,
      error: (err as Error)?.message || String(err),
    };
  }
}

function detectSmmGroupHeader(line: string): string | null {
  const s = line.trim();
  const mNat = s.match(/^(Nationalliga\s+[AB](?:\s+Gruppe\s+[AB])?)(?:\s*\/|$)/i);
  if (mNat) return mNat[1].replace(/\s+/g, " ").trim();
  const mLiga = s.match(/^Liga\s*\/\s*Ligue\s*:\s*(\d+)\s+Gruppe\s*\/\s*Groupe\s*:\s*(\d+)/i);
  if (mLiga) return `Liga ${mLiga[1]}, Gruppe ${mLiga[2]}`;
  const mLigaSimple = s.match(/^Liga\s+(\d+)\s*[,/]?\s*Gruppe\s+(\d+)/i);
  if (mLigaSimple) return `Liga ${mLigaSimple[1]}, Gruppe ${mLigaSimple[2]}`;
  return null;
}

export function parseSmmG50FromPages(
  pages: PdfPageText[],
  hints: {
    filename?: string;
    title?: string;
    year?: number | null;
    roundCode?: string | null;
    runde?: number | null;
    isoDate?: string | null;
    creationDate?: string | null;
    pageCount?: number;
    creator?: string | null;
  } = {}
): ParsedSsvDocument {
  const allText = pages.map((p) => p.rawText).join("\n");
  const checks: PlausibilityCheck[] = [];

  // Jahr
  let saisonJahr: number | null = hints.year ?? null;
  const mYr = allText.match(/Carabine\s+50m\s+(20\d{2})\b/i) || allText.match(/\b(20[2-4]\d)\b/);
  if (!saisonJahr && mYr) saisonJahr = parseInt(mYr[1], 10);

  // Runde
  let runde: number | null = hints.runde ?? null;
  let roundCode = hints.roundCode || "sonstige";
  const mRnd = allText.match(/Rangliste\s+Runde\s+([1-7])\b/i) || allText.match(/Classement\s+tour\s+([1-7])\b/i);
  if (mRnd) {
    runde = parseInt(mRnd[1], 10);
    roundCode = `r${runde}`;
  }

  // Stand-Timestamp aus Fusszeile
  let stand: string | null = hints.creationDate || null;
  const mStand = allText.match(/\b(\d{2}\.\d{2}\.\d{4}\s+\d{2}:\d{2}:\d{2})\b/);
  if (mStand) stand = mStand[1];

  const datum = hints.isoDate || parseSwissDateToIso(stand);

  // Ist es eine regulaere Runden-Rangliste (Nationalliga / Liga / Gruppe)?
  const isRegularRound = runde !== null && /(Nationalliga\s+[AB]|Liga\s*\/\s*Ligue\s*:)/i.test(allText);

  if (!isRegularRound) {
    return buildFallbackMuhenDocument("smm", "elite", pages, {
      saisonJahr,
      roundCode,
      runde,
      datum,
      stand,
      checks,
      extraMeta: { page_count: hints.pageCount ?? pages.length, pdf_creator: hints.creator ?? null },
    });
  }

  interface GroupBlock {
    page: number;
    ligaGruppe: string;
    pairings: { teamA: string; teamB: string; ptsA: number; ptsB: number; raw: string }[];
    standings: { rang: number; team: string; matchPunkte: number; gesamtPunkte: number; raw: string }[];
  }

  const groups: GroupBlock[] = [];
  let currentGroup: GroupBlock | null = null;

  const pairingRe = /^(.+?)\s+-\s+(.+?)\s+(\d{3,4})\s*:\s*(\d{3,4})$/;
  const standingRe = /^(\d{1,2})\.\s+(.+?)\s+(\d{1,2})\s+(\d{1,2}['’ʼ]\d{3}|\d{3,5})$/;

  for (const p of pages) {
    for (const line of p.lines) {
      const grpHeader = detectSmmGroupHeader(line);
      if (grpHeader) {
        if (currentGroup) groups.push(currentGroup);
        currentGroup = { page: p.page, ligaGruppe: grpHeader, pairings: [], standings: [] };
        continue;
      }
      if (!currentGroup) continue;

      const mStandRow = line.match(standingRe);
      if (mStandRow) {
        const rang = parseInt(mStandRow[1], 10);
        const team = mStandRow[2].trim();
        const mp = parseInt(mStandRow[3], 10);
        const gp = parseSwissInt(mStandRow[4]);
        if (gp !== null && rang >= 1 && rang <= 16) {
          currentGroup.standings.push({ rang, team, matchPunkte: mp, gesamtPunkte: gp, raw: line });
        }
        continue;
      }

      const mPair = line.match(pairingRe);
      if (mPair) {
        const ptsA = parseInt(mPair[3], 10);
        const ptsB = parseInt(mPair[4], 10);
        if (ptsA >= 0 && ptsA <= 1600 && ptsB >= 0 && ptsB <= 1600) {
          currentGroup.pairings.push({
            teamA: mPair[1].trim(),
            teamB: mPair[2].trim(),
            ptsA,
            ptsB,
            raw: line,
          });
        }
      }
    }
  }
  if (currentGroup) groups.push(currentGroup);

  const entries: ParsedRankingEntry[] = [];
  const seenTeams = new Set<string>();

  for (const grp of groups) {
    for (let idx = 0; idx < grp.standings.length; idx++) {
      const st = grp.standings[idx];
      if (!/muhen/i.test(st.team)) continue;

      const mannschaft = normalizeMuhenTeam(st.team);
      if (mannschaft === "Muhen") {
        checks.push({
          code: "AMBIGUOUS_TEAM_ASSIGNMENT",
          severity: "error",
          mannschaft,
          message: `Team "${st.team}" hat keine eindeutige Teamnummer (z. B. 1/2/3).`,
        });
      }
      if (seenTeams.has(mannschaft)) {
        checks.push({
          code: "DUPLICATE_TEAM_IN_DOCUMENT",
          severity: "error",
          mannschaft,
          message: `Team "${mannschaft}" erscheint mehrfach im Dokument.`,
        });
        continue;
      }
      seenTeams.add(mannschaft);

      // Ex-aequo-Check gegen Nachbarn in derselben 8er-Gruppe
      const prev = idx > 0 ? grp.standings[idx - 1] : null;
      const next = idx < grp.standings.length - 1 ? grp.standings[idx + 1] : null;
      const hasTie =
        (prev && prev.matchPunkte === st.matchPunkte && prev.gesamtPunkte === st.gesamtPunkte) ||
        (next && next.matchPunkte === st.matchPunkte && next.gesamtPunkte === st.gesamtPunkte);
      if (hasTie) {
        checks.push({
          code: "TIED_RANK_DETECTED",
          severity: "info",
          mannschaft,
          message: `Punktgleichheit (Match- & Gesamtpunkte) bei ${mannschaft} in ${grp.ligaGruppe} erkannt.`,
        });
      }

      // Passende Paarung der Runde suchen
      let rundenPunkte: number | null = null;
      let gegner: string | null = null;
      let gegnerPunkte: number | null = null;
      let matchResult: "sieg" | "unentschieden" | "niederlage" | null = null;
      let pairingRaw: string | null = null;

      for (const pair of grp.pairings) {
        if (normalizeMuhenTeam(pair.teamA) === mannschaft) {
          rundenPunkte = pair.ptsA;
          gegner = pair.teamB;
          gegnerPunkte = pair.ptsB;
          matchResult = pair.ptsA > pair.ptsB ? "sieg" : pair.ptsA < pair.ptsB ? "niederlage" : "unentschieden";
          pairingRaw = pair.raw;
          break;
        }
        if (normalizeMuhenTeam(pair.teamB) === mannschaft) {
          rundenPunkte = pair.ptsB;
          gegner = pair.teamA;
          gegnerPunkte = pair.ptsA;
          matchResult = pair.ptsB > pair.ptsA ? "sieg" : pair.ptsB < pair.ptsA ? "niederlage" : "unentschieden";
          pairingRaw = pair.raw;
          break;
        }
      }

      if (rundenPunkte !== null && (rundenPunkte <= 0 || rundenPunkte > 1600)) {
        checks.push({
          code: "SCORE_RANGE_CHECK",
          severity: "warning",
          mannschaft,
          message: `Rundenpunkte ${rundenPunkte} für ${mannschaft} liegen ausserhalb 1..1600.`,
        });
      }
      if (runde !== null && st.gesamtPunkte > runde * 1600) {
        checks.push({
          code: "SCORE_RANGE_CHECK",
          severity: "warning",
          mannschaft,
          message: `Gesamtpunkte ${st.gesamtPunkte} überschreiten theoretisches Maximum (${runde * 1600}).`,
        });
      }

      // Source-Line Anti-Halluzinations-Check
      const pageObj = pages.find((x) => x.page === grp.page);
      if (pageObj && !pageObj.lines.includes(st.raw)) {
        checks.push({
          code: "SOURCE_LINE_UNVERIFIED",
          severity: "warning",
          mannschaft,
          message: `Quellzeile auf Seite ${grp.page} konnte nicht exakt verifiziert werden.`,
        });
      }

      entries.push({
        verein: "Sportschützen Muhen",
        mannschaft,
        verband: null,
        liga_gruppe: grp.ligaGruppe,
        rang: st.rang,
        ist_geteilter_rang: Boolean(hasTie),
        wertungstyp: "kumuliert_gesamt",
        punkte: st.gesamtPunkte,
        runden_punkte: rundenPunkte,
        gegner,
        gegner_punkte: gegnerPunkte,
        match_punkte: st.matchPunkte,
        innenzehen: null, // In SMM-G50-Ligaranglisten nicht enthalten
        qualifikation_flag: null,
        auszeichnung_flag: null,
        seiten_referenz: grp.page,
        rohtext_zeile: pairingRaw ? `${pairingRaw} | ${st.raw}` : st.raw,
        extra_meta: {
          raw_team_name: st.team,
          match_result: matchResult,
          group_table: grp.standings.map((g) => ({
            rang: g.rang,
            team: g.team,
            match_punkte: g.matchPunkte,
            gesamt_punkte: g.gesamtPunkte,
            is_muhen: /muhen/i.test(g.team),
          })),
        },
      });
    }
  }

  // Fallback auf nicht-reguläre Erkennung, falls 0 Treffer obwohl Muhen im Volltext vorkommt
  if (entries.length === 0 && /muhen/i.test(allText)) {
    return buildFallbackMuhenDocument("smm", "elite", pages, {
      saisonJahr,
      roundCode,
      runde,
      datum,
      stand,
      checks: [
        ...checks,
        {
          code: "SMM_LAYOUT_UNRECOGNIZED",
          severity: "warning",
          message: 'Der Text enthält "Muhen", aber keine Zeile passte zum Standard-SMM-Schema.',
        },
      ],
      extraMeta: { page_count: hints.pageCount ?? pages.length, groups_detected: groups.length, pdf_creator: hints.creator ?? null },
    });
  }

  const hasErrorOrWarning = checks.some((c) => c.severity === "error" || c.severity === "warning");
  return {
    wettbewerb: "smm",
    disziplin: "G50",
    kategorie: "elite",
    saison_jahr: saisonJahr,
    round_code: roundCode,
    runde,
    datum,
    stand,
    parse_status: entries.length === 0 ? "no_muhen_found" : hasErrorOrWarning ? "needs_review" : "parsed",
    extraction_mode: "deterministic_pdfjs",
    entries,
    plausibility_checks: checks,
    extra_meta: {
      page_count: hints.pageCount ?? pages.length,
      groups_detected: groups.length,
      pdf_creator: hints.creator ?? null,
    },
  };
}

export function parseSgmG50FromPages(
  pages: PdfPageText[],
  hints: {
    filename?: string;
    title?: string;
    kategorie?: SsvCategory;
    year?: number | null;
    roundCode?: string | null;
    runde?: number | null;
    isoDate?: string | null;
    creationDate?: string | null;
    pageCount?: number;
    creator?: string | null;
  } = {}
): ParsedSsvDocument {
  const allText = pages.map((p) => p.rawText).join("\n");
  const checks: PlausibilityCheck[] = [];

  // Kategorie
  let kategorie: SsvCategory = hints.kategorie || "elite";
  if (/(junioren|junior|\bu21\b)/i.test(allText.slice(0, 1500)) || /(junioren|junior|\bu21\b)/i.test(hints.title || "")) {
    kategorie = "u21";
  } else if (/\belite\b/i.test(allText.slice(0, 1500))) {
    kategorie = "elite";
  }

  // Jahr
  let saisonJahr: number | null = hints.year ?? null;
  const mYr = allText.match(/\b(20[2-4]\d)\b/);
  if (!saisonJahr && mYr) saisonJahr = parseInt(mYr[1], 10);

  // Runde
  let runde: number | null = hints.runde ?? null;
  let roundCode = hints.roundCode || "sonstige";
  const mRnd = allText.match(/(\d)\s*\.\s*Runde\b/i);
  if (runde === null && mRnd) {
    const r = parseInt(mRnd[1], 10);
    if (r >= 1 && r <= 3) {
      runde = r;
      roundCode = `r${r}`;
    }
  }

  let stand: string | null = hints.creationDate || null;
  const mStand = allText.match(/\b(\d{2}\.\d{2}\.\d{4}(?:\s+\d{2}:\d{2}(?::\d{2})?)?)\b/);
  if (mStand) stand = mStand[1];
  const datum = hints.isoDate || parseSwissDateToIso(stand);

  // Sonderrunden (Final / Qualifikation) vorerst als manuell zu pruefen erfassen
  if (roundCode === "final" || roundCode === "qualifikation_final") {
    return buildFallbackMuhenDocument("sgm", kategorie, pages, {
      saisonJahr,
      roundCode,
      runde: null,
      datum,
      stand,
      checks,
      extraMeta: { page_count: hints.pageCount ?? pages.length, pdf_creator: hints.creator ?? null },
    });
  }

  // WICHTIG: Gruppenranglisten-Parsing strikt bei "Die besten Einzelresultate" stoppen!
  const stopRe = /(Die besten Einzelresultate|Les meilleurs r[ée]sultats individuels)/i;
  const topIndividuals: { page: number; line: string }[] = [];
  const entries: ParsedRankingEntry[] = [];
  const seenTeams = new Set<string>();
  const allTotals: { rang: number; total: number }[] = [];
  let inIndividualsSection = false;
  const maxPerRound = kategorie === "u21" ? 800 : 1000;

  for (const p of pages) {
    for (const line of p.lines) {
      if (stopRe.test(line)) {
        inIndividualsSection = true;
        continue;
      }
      if (inIndividualsSection) {
        if (/muhen/i.test(line)) {
          topIndividuals.push({ page: p.page, line });
        }
        continue;
      }

      // Beispiel: "20 AGSV Muhen Sportschützen 1 963 972 974 2909 F *"
      // Oder 1. Runde: "40 AGSV Muhen Sportschützen 1 963 0 0 963"
      // Oder 2. Runde: "12 AGSV Muhen Sportschützen 1 963 972 0 1935"
      // Wichtig: Exakt 4 Zahlenspalten (R1, R2, R3, Total) verankern, damit
      // die Gruppennummer ("1", "2") im Gruppennamen bleibt!
      const mRow = line.match(
        /^(\d{1,3})\s+([A-Z]{2,6})\s+(.+?)\s+(\d{1,4})\s+(\d{1,4})\s+(\d{1,4})\s+(\d{1,4})(?:\s+([FR]))?(?:\s+(\*))?$/
      );
      if (!mRow) continue;

      const rang = parseInt(mRow[1], 10);
      const verband = mRow[2].trim();
      const rawGroup = mRow[3].trim();
      const nums = [mRow[4], mRow[5], mRow[6], mRow[7]]
        .map((n) => parseSwissInt(n))
        .filter((n): n is number => n !== null);
      const qualiFlag = mRow[8] || null;
      const awardFlag = mRow[9] || null;

      if (nums.length !== 4) continue;
      const total = nums[3];
      allTotals.push({ rang, total });

      if (!/muhen/i.test(rawGroup)) continue;

      const mannschaft = normalizeMuhenTeam(rawGroup);
      if (seenTeams.has(mannschaft)) {
        checks.push({
          code: "DUPLICATE_TEAM_IN_DOCUMENT",
          severity: "error",
          mannschaft,
          message: `Gruppe "${mannschaft}" erscheint mehrfach in der SGM-Rangliste.`,
        });
        continue;
      }
      seenTeams.add(mannschaft);

      const roundParts = nums.slice(0, 3);
      const roundScores: Record<string, number> = {};
      roundParts.forEach((val, idx) => {
        if (val > 0 || idx === 0) {
          roundScores[String(idx + 1)] = val;
        }
      });

      const sumRounds = roundParts.reduce((a, b) => a + b, 0);
      if (sumRounds !== total) {
        checks.push({
          code: "SGM_SUM_MISMATCH",
          severity: "warning",
          mannschaft,
          message: `Summe der Runden (${roundParts.join("+")}=${sumRounds}) weicht vom Total (${total}) ab.`,
        });
      }

      const detectedRoundIdx = runde && roundScores[String(runde)] !== undefined
        ? runde
        : Math.max(...Object.keys(roundScores).map(Number));
      const rundenPunkte = roundScores[String(detectedRoundIdx)] ?? null;

      if (rundenPunkte !== null && (rundenPunkte <= 0 || rundenPunkte > maxPerRound)) {
        checks.push({
          code: "SCORE_RANGE_CHECK",
          severity: "warning",
          mannschaft,
          message: `Rundenpunkte ${rundenPunkte} für ${mannschaft} (${kategorie.toUpperCase()}) ausserhalb 1..${maxPerRound}.`,
        });
      }

      entries.push({
        verein: "Muhen Sportschützen",
        mannschaft,
        verband,
        liga_gruppe: kategorie === "u21" ? "Schweizweit U21 (Junioren)" : "Schweizweit Elite",
        rang,
        ist_geteilter_rang: false, // unten gegen allTotals aktualisieren
        wertungstyp: "kumuliert_gesamt",
        punkte: total,
        runden_punkte: rundenPunkte,
        gegner: null,
        gegner_punkte: null,
        match_punkte: null,
        innenzehen: null,
        qualifikation_flag: qualiFlag,
        auszeichnung_flag: awardFlag,
        seiten_referenz: p.page,
        rohtext_zeile: line,
        extra_meta: {
          raw_team_name: rawGroup,
          round_scores: roundScores,
        },
      });
    }
  }

  // Ex-aequo-Pruefung gegen alle geparsten Gruppen derselben Rangliste
  for (const e of entries) {
    const matchesSameTotal = allTotals.filter((t) => t.total === e.punkte);
    if (matchesSameTotal.length > 1) {
      e.ist_geteilter_rang = true;
      checks.push({
        code: "TIED_RANK_DETECTED",
        severity: "info",
        mannschaft: e.mannschaft,
        message: `Punktgleichheit (${e.punkte} Pkt) bei ${e.mannschaft} in der Gesamtrangliste erkannt.`,
      });
    }
  }

  // Falls 0 Zeilen geparst, obwohl Muhen ausserhalb der Einzelresultate vorkommt -> Fallback
  const groupOnlyText = pages
    .map((p) => p.rawText.split(stopRe)[0] || "")
    .join("\n");
  if (entries.length === 0 && /muhen/i.test(groupOnlyText)) {
    return buildFallbackMuhenDocument("sgm", kategorie, pages, {
      saisonJahr,
      roundCode,
      runde,
      datum,
      stand,
      checks: [
        ...checks,
        {
          code: "SGM_LAYOUT_UNRECOGNIZED",
          severity: "warning",
          message: 'Der Gruppenteil enthält "Muhen", aber keine Zeile passte zum Standard-SGM-Schema.',
        },
      ],
      extraMeta: {
        page_count: hints.pageCount ?? pages.length,
        top_individuals: topIndividuals,
        pdf_creator: hints.creator ?? null,
      },
    });
  }

  const hasErrorOrWarning = checks.some((c) => c.severity === "error" || c.severity === "warning");
  return {
    wettbewerb: "sgm",
    disziplin: "G50",
    kategorie,
    saison_jahr: saisonJahr,
    round_code: roundCode,
    runde,
    datum,
    stand,
    parse_status: entries.length === 0 ? "no_muhen_found" : hasErrorOrWarning ? "needs_review" : "parsed",
    extraction_mode: "deterministic_pdfjs",
    entries,
    plausibility_checks: checks,
    extra_meta: {
      page_count: hints.pageCount ?? pages.length,
      parsed_group_rows: allTotals.length,
      top_individuals: topIndividuals,
      pdf_creator: hints.creator ?? null,
    },
  };
}

function buildFallbackMuhenDocument(
  wettbewerb: SsvCompetitionId,
  kategorie: SsvCategory,
  pages: PdfPageText[],
  meta: {
    saisonJahr: number | null;
    roundCode: string;
    runde: number | null;
    datum: string | null;
    stand: string | null;
    checks: PlausibilityCheck[];
    extraMeta: Record<string, unknown>;
  }
): ParsedSsvDocument {
  const muhenLines: { page: number; line: string }[] = [];
  for (const p of pages) {
    for (const line of p.lines) {
      if (/muhen/i.test(line)) {
        muhenLines.push({ page: p.page, line: line.slice(0, 300) });
      }
    }
  }

  const checks: PlausibilityCheck[] = [...meta.checks];
  if (muhenLines.length > 0) {
    checks.push({
      code: "SPECIAL_ROUND_MANUAL_REVIEW",
      severity: "warning",
      message: `Sonderrunde/Sonderlayout erkannt mit ${muhenLines.length} Muhen-Erwähnung(en). Bitte prüfe die Werte im Original-PDF.`,
    });
  }

  return {
    wettbewerb,
    disziplin: "G50",
    kategorie,
    saison_jahr: meta.saisonJahr,
    round_code: meta.roundCode,
    runde: meta.runde,
    datum: meta.datum,
    stand: meta.stand,
    parse_status: muhenLines.length > 0 ? "needs_review" : "no_muhen_found",
    extraction_mode: "deterministic_pdfjs",
    entries: [],
    plausibility_checks: checks,
    extra_meta: {
      ...meta.extraMeta,
      muhen_mentions: muhenLines.slice(0, 30),
    },
  };
}
