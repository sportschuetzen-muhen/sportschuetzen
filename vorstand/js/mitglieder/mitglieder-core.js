// === SUB-MODUL: MITGLIEDER - CORE ===

window._mglData = window._mglData || [];
window._mglFiltered = window._mglFiltered || [];
window._mglSort = window._mglSort || { field: 'LastName', dir: 'asc' };
window._mglActiveTab = window._mglActiveTab || 'liste';

// Lokale Cache-Variablen für Mitglieder-Details (Lizenzen, Funktionen, Ausbildung, Historie)
window._mglLizenzenCache = window._mglLizenzenCache || {};
window._mglFunktionenCache = window._mglFunktionenCache || {};
window._mglTrainingCache = window._mglTrainingCache || {};
window._mglHistoryCache = window._mglHistoryCache || {};

// Globaler Singleton-Promise zur Vermeidung paralleler Anfragen
window._mglLoadPromise = null;
window.MGL_CACHE_SCHEMA_VERSION = 4;

// Ermittelt das Alter einer Person
function mglCalcAge(birthDate) {
  if (!birthDate) return null;
  const d = new Date(birthDate);
  if (isNaN(d.getTime())) return null;
  const currentYear = new Date().getFullYear();
  return currentYear - d.getFullYear();
}
window.mglCalcAge = mglCalcAge;

// Ermittelt das Jahr aus einem ISO-Datum oder String (z.B. '1997-04-25' -> 1997)
function mglExtractYear(dateStr) {
  if (!dateStr) return null;
  const d = new Date(dateStr);
  if (!isNaN(d.getTime())) {
    const yr = d.getFullYear();
    if (yr > 1900) return yr;
  }
  const match = String(dateStr).match(/\b(19\d\d|20\d\d)\b/);
  return match ? parseInt(match[1], 10) : null;
}
window.mglExtractYear = mglExtractYear;

// Berechnet die Anzahl Vereinsjahre (Mitgliedsjahre)
function mglCalcMitgliedsjahre(entryDate, exitDate, targetYear = new Date().getFullYear()) {
  if (!entryDate) return 0;
  const entryYear = mglExtractYear(entryDate);
  if (!entryYear || entryYear <= 1900) return 0;
  const endYear = exitDate ? (mglExtractYear(exitDate) || targetYear) : targetYear;
  if (!endYear || isNaN(endYear)) return 0;
  return Math.max(0, endYear - entryYear);
}
window.mglCalcMitgliedsjahre = mglCalcMitgliedsjahre;

// Offizielle Vereins-Jubiläen Meilensteine (in Jahren)
const JUBILEE_MILESTONES = [10, 20, 25, 30, 40, 50, 60, 65, 70, 75, 80];
window.JUBILEE_MILESTONES = JUBILEE_MILESTONES;

// Offizielle Amts- & Funktions-Jubiläen Meilensteine (in 5er-Schritten)
const OFFICE_JUBILEE_MILESTONES = [5, 10, 15, 20, 25, 30, 35, 40, 45, 50];
window.OFFICE_JUBILEE_MILESTONES = OFFICE_JUBILEE_MILESTONES;

// Prüft ob in einem Zieljahr ein Jubiläum gefeiert wird
function mglIsJubileeInYear(entryDate, targetYear = new Date().getFullYear()) {
  if (!entryDate) return null;
  const entryYear = mglExtractYear(entryDate);
  if (!entryYear || entryYear <= 1900) return null;
  const years = targetYear - entryYear;
  if (years > 0 && JUBILEE_MILESTONES.includes(years)) {
    return {
      years,
      milestone: years,
      isSilver: years === 25,
      isGold: years === 50,
      isDiamond: years === 60
    };
  }
  return null;
}
window.mglIsJubileeInYear = mglIsJubileeInYear;

// Ermittelt das nächste anstehende Jubiläum ab einem Bezugsjahr
function mglNextJubilee(entryDate, fromYear = new Date().getFullYear()) {
  if (!entryDate) return null;
  const entryYear = mglExtractYear(entryDate);
  if (!entryYear || entryYear <= 1900) return null;
  const currentYears = fromYear - entryYear;
  for (const m of JUBILEE_MILESTONES) {
    if (m >= currentYears) {
      const diff = m - currentYears;
      return {
        milestone: m,
        inYears: diff,
        jubileeYear: fromYear + diff,
        isCurrentYear: diff === 0
      };
    }
  }
  return null;
}
window.mglNextJubilee = mglNextJubilee;

// --- MAPPING HELPER FÜR SUPABASE POSTGREST ---
function mapMemberFromSupabase(r) {
  const entryDate = r.club_entry_date || r.first_club_entry_date_ssv || null;
  const exitDate = r.club_exit_date || null;
  const mitgliedsjahre = mglCalcMitgliedsjahre(entryDate, exitDate);
  const ernennungsjahr = mglExtractYear(r.honorary_member_since);

  return {
    PersonNumber: r.person_number,
    AddressNumber: r.address_number,
    Salutation: r.salutation,
    FirstName: r.first_name,
    LastName: r.last_name,
    Company: r.company,
    Addition: r.addition,
    Street: r.street,
    PostCode: r.post_code,
    City: r.city,
    Country: r.country,
    BusinessLandlinePhone: r.business_landline_phone,
    BusinessMobilePhone: r.business_mobile_phone,
    PrivateLandlinePhone: r.private_landline_phone,
    PrivateMobilePhone: r.private_mobile_phone,
    PrimaryEmail: r.primary_email,
    AdditionalEmail: r.additional_email,
    Webpage: r.webpage,
    Gender: r.gender,
    BirthDate: r.birth_date,
    InsuranceNumber: r.insurance_number,
    Language: r.language,
    Nationality: r.nationality,
    OrganizationNumber: r.organization_number,
    OrganizationName: r.organization_name,
    IsActive: r.is_active ? 1 : 0,
    IsPassive: r.is_passive ? 1 : 0,
    IsPassiveSource: r.is_passive_source,
    IsHonoraryMember: r.is_honorary ? 1 : 0,
    IsHonoraryMemberSource: r.is_honorary_source,
    ClubEntryDate: r.club_entry_date,
    ClubEntryDateSource: r.club_entry_date_source,
    FirstClubEntryDateSSV: r.first_club_entry_date_ssv,
    HonoraryMemberSince: r.honorary_member_since,
    HonoraryMemberSinceSource: r.honorary_member_since_source,
    Deceased: r.deceased ? 1 : 0,
    Todesdatum: r.death_date,
    Vereinsaustritt: r.club_exit_date,
    Remark: r.remark,
    NewsletterSSVType: r.newsletter_ssv_type,
    ExportedOn: r.exported_on,
    Rechnungsversand: r.rechnungsversand,
    Niemahnen: r.nie_mahnen ? 1 : 0,
    IBAN: r.iban,
    BIC: r.bic,
    Kontoinhaber: r.kontoinhaber,
    synced_at: r.synced_at,
    AvatarUrl: r.avatar_url,
    _istEhren: Boolean(r.is_honorary),
    _ernennungsjahr: ernennungsjahr,
    _istPassiv: Boolean(r.is_passive),
    _istVorstand: false,
    _badgeAktiv: Boolean(r.is_active) && !r.is_passive && !r.deceased,
    _isU21: mglIsU21({ BirthDate: r.birth_date, PersonNumber: r.person_number }),
    _altersklasse: mglCalcAltersklasse(r.birth_date),
    _alter: mglCalcAge(r.birth_date),
    _eintrittsdatum: entryDate,
    _eintrittsjahr: mglExtractYear(entryDate),
    _austrittsjahr: mglExtractYear(exitDate),
    _mitgliedsjahre: mitgliedsjahre,
    _jubilaeumAktuell: mglIsJubileeInYear(entryDate),
    _naechstesJubilaeum: mglNextJubilee(entryDate)
  };
}

// Ermittelt die Altersklasse (U21, Elite, Senior, Veteran, Seniorveteran)
function mglCalcAltersklasse(birthDate) {
  if (!birthDate) return '';
  const d = new Date(birthDate);
  if (isNaN(d.getTime())) return '';
  const currentYear = new Date().getFullYear();
  const age = currentYear - d.getFullYear();
  if (age <= 20) return 'U21';
  if (age < 46) return 'Elite';
  if (age < 60) return 'Senior';
  if (age < 70) return 'Veteran';
  return 'Seniorveteran';
}
window.mglCalcAltersklasse = mglCalcAltersklasse;

// Ermittelt ob ein Mitglied gemäss SSV-Definition der Alterskategorie U21 (Jugend/Junioren) angehört
function mglIsU21(m) {
  if (!m) return false;
  if (m.BirthDate) {
    const d = new Date(m.BirthDate);
    if (!isNaN(d.getTime())) {
      const currentYear = new Date().getFullYear();
      const age = currentYear - d.getFullYear();
      return age <= 20 && age >= 5;
    }
  }
  const lics = m._lizenzen || window._mglLizenzenCache?.[String(m.PersonNumber)] || [];
  if (Array.isArray(lics)) {
    return lics.filter(mglIsLicenseActive).some(l => {
      const t = String(l.LicenseType || l.license_type || l.MembershipCategory || l.membership_category || '').toUpperCase();
      return t.includes('U21') || t.includes('U17') || t.includes('U15') || t.includes('JUNIOR') || t.includes('JUGEND') || t.includes('NACHWUCHS');
    });
  }
  return false;
}
window.mglIsU21 = mglIsU21;

function mapLicenseFromSupabase(r) {
  return {
    PersonNumber: r.person_number,
    MembershipCategory: r.membership_category,
    EntryDate: r.entry_date,
    ExitDate: r.exit_date,
    LicenseCategory: r.license_category,
    LicenseType: r.license_type,
    LicenseInvoicingClubNumber: r.license_invoicing_club_number,
    LicenseInvoicingClubName: r.license_invoicing_club_name,
    IsActive: r.is_active ? 1 : 0,
    istMuhen: String(r.license_invoicing_club_number || '').trim() === '1.19.0.01.029'
  };
}

function mapFunctionFromSupabase(r) {
  return {
    id: r.id,
    PersonNumber: r.person_number,
    OfficialFunctionCategory: r.official_function_category,
    OfficialFunctionRemark: r.official_function_remark,
    OfficialFunctionEntryDate: r.official_function_entry_date,
    OfficialFunctionExitDate: r.official_function_exit_date,
    UseOnBoardAndFunctionaryReport: r.use_on_board_and_functionary_report ? 1 : 0,
    rabattkategorie: r.rabattkategorie,
    import_quelle: r.import_quelle || null,
    show_on_website: r.show_on_website !== false
  };
}

function mglIsManualFunction(f) {
  return String(f?.import_quelle || '').trim().toLowerCase() === 'manual';
}
window.mglIsManualFunction = mglIsManualFunction;

function mglIsRa002Function(f) {
  if (!f) return false;
  const rabatt = String(f.rabattkategorie || f.rabatt_kategorie || '').trim().toUpperCase();
  const cat = String(f.OfficialFunctionCategory || f.official_function_category || '');
  return rabatt === 'RA002' || /anlagewart|hausmeister|hauswart/i.test(cat);
}
window.mglIsRa002Function = mglIsRa002Function;

function mglHasRa002FunctionForYear(member, yearNum) {
  const yr = Number(yearNum || new Date().getFullYear());
  const pnKey = String(member?.PersonNumber || member?.person_number || '').trim();
  const fns = member?._funktionen || (window._mglFunktionenCache && window._mglFunktionenCache[pnKey]) || [];
  const yStart = `${yr}-01-01`;
  const yEnd = `${yr}-12-31`;
  return fns.some(f => {
    const entry = String(f.OfficialFunctionEntryDate || f.official_function_entry_date || '').slice(0, 10);
    const exit = String(f.OfficialFunctionExitDate || f.official_function_exit_date || '').slice(0, 10);
    if (entry && entry > yEnd) return false;
    if (exit && exit < yStart) return false;
    return mglIsRa002Function(f);
  });
}
window.mglHasRa002FunctionForYear = mglHasRa002FunctionForYear;

// Exakt identisch zur DB-Logik (calculate_member_contributions & v_board_members_public):
// Eine Funktion gilt nur dann als Vorstandsfunktion, wenn RA001, Board-Report-Flag oder "vorstand" im Titel gesetzt ist.
// Revisor, Ersatzrevisor, Anlagewart / Verwalter, Hausmeister, Fähnrich oder Trainer C gelten NICHT als Vorstand (Option 1).
function mglIsBoardFunction(f) {
  if (!f) return false;
  const cat = String(f.OfficialFunctionCategory || f.official_function_category || '');
  if (/revisor|anlagewart|hausmeister|hauswart/i.test(cat)) return false;
  const rabatt = String(f.rabattkategorie || f.rabatt_kategorie || '').trim().toUpperCase();
  if (rabatt === 'RA002') return false;
  const onBoard = (f.UseOnBoardAndFunctionaryReport == 1 || f.UseOnBoardAndFunctionaryReport === true || f.use_on_board_and_functionary_report === true);
  return rabatt === 'RA001' || onBoard || /vorstand/i.test(cat);
}
window.mglIsBoardFunction = mglIsBoardFunction;

// Klassifiziert eine Vereinsfunktion für die Amtsjahre- & Jubiläumsansicht.
// Reihenfolge ist entscheidend: spezifische Nicht-Vorstandsämter zuerst prüfen.
// Ausbildungsfunktionen wie "Trainer C" liefern null und werden bewusst ausgeschlossen.
function mglClassifyOfficeFunction(f) {
  if (!f) return null;
  const cat = String(f.OfficialFunctionCategory || f.official_function_category || '').trim();
  if (!cat) return null;
  if (/revisor/i.test(cat)) return { key: 'revisor', label: 'Revisor', order: 2 };
  if (/fähnrich|faehnrich/i.test(cat)) return { key: 'faehnrich', label: 'Fähnrich', order: 3 };
  if (mglIsRa002Function(f)) return { key: 'anlagenwart', label: 'Anlagenwart', order: 4 };
  if (mglIsBoardFunction(f)) return { key: 'vorstand', label: 'Vorstand', order: 1 };
  return null;
}
window.mglClassifyOfficeFunction = mglClassifyOfficeFunction;

function mglParseDateParts(dateStr) {
  if (!dateStr) return null;
  const s = String(dateStr).trim();
  const isoMatch = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) {
    return {
      year: parseInt(isoMatch[1], 10),
      month: parseInt(isoMatch[2], 10),
      day: parseInt(isoMatch[3], 10)
    };
  }
  const d = new Date(s);
  if (!isNaN(d.getTime())) {
    return {
      year: d.getFullYear(),
      month: d.getMonth() + 1,
      day: d.getDate()
    };
  }
  const yr = mglExtractYear(s);
  return yr ? { year: yr, month: 1, day: 1 } : null;
}

// Bildet überlappungsfreie Amtszeiten pro (Mitglied, Bereich) für ein Zieljahr.
// Parallele oder direkt aufeinanderfolgende Vorstandsämter derselben Person werden
// zu einer Zeile zusammengeführt (keine Doppelzählung), während Revisor, Fähnrich
// und Anlagenwart jeweils als eigene Charge erscheinen.
function mglBuildOfficeTenureRows(membersList, targetYear = new Date().getFullYear()) {
  const list = Array.isArray(membersList) ? membersList : [];
  const yr = parseInt(targetYear, 10) || new Date().getFullYear();
  const fnCache = window._mglFunktionenCache || {};

  const calcMergedYears = (recs, refYear) => {
    const intervals = [];
    recs.forEach(f => {
      const entryDate = f.OfficialFunctionEntryDate || f.official_function_entry_date;
      const exitDate = f.OfficialFunctionExitDate || f.official_function_exit_date;
      const startYear = mglExtractYear(entryDate);
      if (!startYear || startYear <= 1900 || startYear > refYear) return;

      let endYear;
      if (exitDate && String(exitDate).trim()) {
        const parts = mglParseDateParts(exitDate);
        if (!parts || parts.year <= 1900) return;
        const effectiveEnd = (parts.month === 12 && parts.day >= 28) ? parts.year + 1 : parts.year;
        endYear = Math.min(effectiveEnd, refYear);
      } else {
        endYear = refYear;
      }

      if (endYear >= startYear) {
        intervals.push([startYear, endYear]);
      }
    });

    if (intervals.length === 0) return 0;
    intervals.sort((a, b) => a[0] - b[0] || a[1] - b[1]);

    const merged = [intervals[0].slice()];
    for (let i = 1; i < intervals.length; i++) {
      const cur = merged[merged.length - 1];
      const next = intervals[i];
      if (next[0] <= cur[1]) {
        cur[1] = Math.max(cur[1], next[1]);
      } else {
        merged.push(next.slice());
      }
    }

    return merged.reduce((sum, [s, e]) => sum + Math.max(0, e - s), 0);
  };

  const rows = [];

  list.forEach(member => {
    const pn = String(member.PersonNumber || '').trim();
    const rawFns = Array.isArray(fnCache[pn]) ? fnCache[pn] : (Array.isArray(member._funktionen) ? member._funktionen : []);
    if (!rawFns.length) return;

    const grouped = new Map();
    rawFns.forEach(f => {
      const cls = mglClassifyOfficeFunction(f);
      if (!cls) return;
      if (!grouped.has(cls.key)) {
        grouped.set(cls.key, { meta: cls, recs: [] });
      }
      grouped.get(cls.key).recs.push(f);
    });

    const isDeceased = member.Deceased == 1 || member.Deceased === true || member.Deceased === '1';

    grouped.forEach(({ meta, recs }) => {
      const startedByTarget = recs.filter(f => {
        const entryDate = f.OfficialFunctionEntryDate || f.official_function_entry_date;
        const startYear = mglExtractYear(entryDate);
        return startYear && startYear > 1900 && startYear <= yr;
      });
      if (startedByTarget.length === 0) return;

      const yearsInTarget = calcMergedYears(recs, yr);
      const yearsInPrevYear = calcMergedYears(recs, yr - 1);

      const activeRecsAll = recs.filter(mglIsFunctionActive);
      const isActive = activeRecsAll.length > 0 && !isDeceased;

      const hadTenureInTargetYear = startedByTarget.some(f => {
        const exitDate = f.OfficialFunctionExitDate || f.official_function_exit_date;
        if (!exitDate || !String(exitDate).trim()) return true;
        const exitYear = mglExtractYear(exitDate);
        return exitYear && exitYear >= yr;
      });

      const isCelebrator = hadTenureInTargetYear
        && yearsInTarget > 0
        && yearsInTarget > yearsInPrevYear
        && OFFICE_JUBILEE_MILESTONES.includes(yearsInTarget);

      // Frühestes Eintrittsdatum unter allen bis zum Zieljahr begonnenen Funktionen
      const sortedByEntry = [...startedByTarget].sort((a, b) => {
        const da = String(a.OfficialFunctionEntryDate || a.official_function_entry_date || '9999-12-31');
        const db = String(b.OfficialFunctionEntryDate || b.official_function_entry_date || '9999-12-31');
        return da.localeCompare(db);
      });
      const firstEntryDate = sortedByEntry[0].OfficialFunctionEntryDate || sortedByEntry[0].official_function_entry_date || null;
      const firstEntryYear = mglExtractYear(firstEntryDate);

      // Letztes Austrittsdatum bei ehemaligen Amtsträgern
      let lastExitDate = null;
      if (!isActive) {
        const exitDates = recs
          .map(f => f.OfficialFunctionExitDate || f.official_function_exit_date)
          .filter(d => d && String(d).trim())
          .sort((a, b) => String(b).localeCompare(String(a)));
        lastExitDate = exitDates[0] || null;
      }

      // Nächstes Amtsjubiläum (nur für amtierende Personen)
      let nextJubilee = null;
      if (isActive) {
        for (const ms of OFFICE_JUBILEE_MILESTONES) {
          if (ms >= yearsInTarget) {
            const diff = ms - yearsInTarget;
            nextJubilee = {
              milestone: ms,
              inYears: diff,
              jubileeYear: yr + diff,
              isCurrentYear: diff === 0
            };
            break;
          }
        }
      }

      // Aktive Funktionen dedupliziert nach Kategorie
      const activeByCat = new Map();
      activeRecsAll.forEach(f => {
        const cat = String(f.OfficialFunctionCategory || f.official_function_category || '').trim();
        const key = cat.toLowerCase();
        if (!cat) return;
        const entry = String(f.OfficialFunctionEntryDate || f.official_function_entry_date || '');
        const existing = activeByCat.get(key);
        if (!existing || (entry && entry < String(existing.OfficialFunctionEntryDate || existing.official_function_entry_date || '9999-12-31'))) {
          activeByCat.set(key, f);
        }
      });
      const activeFunctions = [...activeByCat.values()].sort((a, b) =>
        String(a.OfficialFunctionCategory || a.official_function_category || '').localeCompare(
          String(b.OfficialFunctionCategory || b.official_function_category || '')
        )
      );

      const formerFunctions = recs
        .filter(f => !mglIsFunctionActive(f))
        .sort((a, b) => {
          const da = String(b.OfficialFunctionExitDate || b.official_function_exit_date || '');
          const db = String(a.OfficialFunctionExitDate || a.official_function_exit_date || '');
          return da.localeCompare(db);
        });

      rows.push({
        member,
        groupKey: meta.key,
        groupLabel: meta.label,
        groupOrder: meta.order,
        isActive,
        firstEntryDate,
        firstEntryYear,
        lastExitDate,
        yearsInTarget,
        isCelebrator,
        nextJubilee,
        activeFunctions,
        formerFunctions,
        allFunctions: recs
      });
    });
  });

  return rows;
}
window.mglBuildOfficeTenureRows = mglBuildOfficeTenureRows;

// Zentrale Klassifizierung analog public.v_member_segments (Single Source of Truth)
function mglClassifyMember(m) {
  if (!m) {
    return {
      isClubMember: false,
      segment: 'ausgetreten',
      personenkreis: 'inaktiv',
      isAktivOhneLizenz: false,
      hasActiveLic: false,
      isHon: false,
      isRawActive: false,
      isRawPassive: false,
      isDeceased: false,
      hasExit: false
    };
  }
  const isDeceased = Boolean(m.Deceased == 1 || m.Deceased === true || m.Deceased === '1' || m.deceased);
  const hasExit = Boolean(m.Vereinsaustritt || m.club_exit_date);
  const activeLics = Array.isArray(m._aktiveLizenzen) ? m._aktiveLizenzen : [];
  const hasActiveLic = activeLics.length > 0;
  const isHon = Boolean(m._istEhren || m.IsHonoraryMember == 1 || m.IsHonoraryMember === true || m.is_honorary);
  const isRawActive = Boolean(m.IsActive == 1 || m.IsActive === true || m.IsActive === '1' || m.is_active);
  const isRawPassive = Boolean(m._istPassiv || m.IsPassive == 1 || m.IsPassive === true || m.is_passive);
  const isClubMember = !isDeceased && !hasExit && (isRawActive || isRawPassive || isHon);

  let segment = 'passiv';
  if (isDeceased) segment = 'verstorben';
  else if (!isClubMember) segment = 'ausgetreten';
  else if (hasActiveLic) segment = 'aktiv_lizenz';
  else if (isHon) segment = 'ehren_ohne_lizenz';

  const personenkreis = segment === 'aktiv_lizenz'
    ? 'aktiv'
    : (segment === 'ehren_ohne_lizenz' ? 'ehren' : (segment === 'passiv' ? 'passiv' : 'inaktiv'));

  const isAktivOhneLizenz = segment === 'passiv' && isRawActive && !isRawPassive;

  return {
    isClubMember,
    segment,
    personenkreis,
    isAktivOhneLizenz,
    hasActiveLic,
    isHon,
    isRawActive,
    isRawPassive,
    isDeceased,
    hasExit
  };
}
window.mglClassifyMember = mglClassifyMember;

// Zentrale Anreicherung für ALLE Ladepfade (Supabase-Fetch, RAM-Cache, AppCache)
function mglEnrichMembersWithFunctions(membersList) {
  const list = Array.isArray(membersList) ? membersList : [];
  const lizCache = window._mglLizenzenCache || {};
  const fnCache = window._mglFunktionenCache || {};

  list.forEach(m => {
    const pn = String(m.PersonNumber);
    const mLics = lizCache[pn] || [];
    const mFns = fnCache[pn] || [];

    m._lizenzen = mLics;
    m._funktionen = mFns;

    m._aktiveLizenzen = mLics.filter(mglIsLicenseActive);
    m._aktiveFunktionen = mFns.filter(mglIsFunctionActive);
    m._aktiveVorstandFunktionen = m._aktiveFunktionen.filter(mglIsBoardFunction);

    m._aktiveLizenzenCount = m._aktiveLizenzen.length;
    m._aktiveFunktionenCount = m._aktiveFunktionen.length;

    const cls = mglClassifyMember(m);
    m._isClubMember = cls.isClubMember;
    m._segment = cls.segment;
    m._personenkreis = cls.personenkreis;
    m._istAktivLizenz = (cls.segment === 'aktiv_lizenz');
    m._istPassivEffektiv = (cls.segment === 'passiv');
    m._istEhrenOhneLizenz = (cls.segment === 'ehren_ohne_lizenz');
    m._istAktivOhneLizenz = cls.isAktivOhneLizenz;
    m._istEhren = cls.isHon;
    m._istVorstand = cls.isClubMember && m._aktiveVorstandFunktionen.length > 0;
    m._badgeAktiv = (cls.segment === 'aktiv_lizenz');

    // _kategorien für andere Module & Badges befüllen
    const kats = m._aktiveLizenzen.map(l => l.MembershipCategory).filter(Boolean);
    if (kats.length === 0) {
      if (m._istEhrenOhneLizenz) kats.push('Ehrenmitglied');
      else if (m._istPassivEffektiv) kats.push('Passiv');
    }
    m._kategorien = kats;
    m._kategorie = kats.join(', ');
  });

  return list;
}
window.mglEnrichMembersWithFunctions = mglEnrichMembersWithFunctions;

function mglIsFunctionActive(f) {
  if (!f) return false;
  const exitDate = f.OfficialFunctionExitDate || f.official_function_exit_date;
  if (!exitDate || !String(exitDate).trim()) return true;
  const exitTime = new Date(exitDate).getTime();
  if (isNaN(exitTime)) return false;
  const today = new Date();
  today.setHours(23, 59, 59, 999);
  return exitTime > today.getTime();
}
window.mglIsFunctionActive = mglIsFunctionActive;

function mglIsLicenseActive(l) {
  if (!l) return false;
  if (l.IsActive !== undefined && l.IsActive !== null) {
    if (l.IsActive != 1 && l.IsActive !== true && l.IsActive !== '1') return false;
  }
  const exitDate = l.ExitDate || l.exit_date;
  if (!exitDate || !String(exitDate).trim()) return true;
  const exitTime = new Date(exitDate).getTime();
  if (isNaN(exitTime)) return false;
  const today = new Date();
  today.setHours(23, 59, 59, 999);
  return exitTime > today.getTime();
}
window.mglIsLicenseActive = mglIsLicenseActive;

// Zentraler, deduplizierter Loader für Mitgliederdaten (Supabase Single Source of Truth)
window.ensureMitgliederLoaded = async function(forceReload = false) {
  // 1. Bereits im RAM vorhanden?
  if (!forceReload && Array.isArray(window._mglData) && window._mglData.length > 0) {
    return window._mglData;
  }

  // 2. Blitzschnell aus AppCache (localStorage) laden (0 ms Wartezeit)
  if (!forceReload && window.AppCache) {
    const cached = window.AppCache.get('mitglieder');
    if (cached && cached.schemaVersion === window.MGL_CACHE_SCHEMA_VERSION && Array.isArray(cached.data) && cached.data.length > 0) {
      window._mglData = cached.data;
      if (cached.lizenzen) window._mglLizenzenCache = cached.lizenzen;
      if (cached.funktionen) window._mglFunktionenCache = cached.funktionen;
      if (cached.training) window._mglTrainingCache = cached.training;
      if (cached.historie) window._mglHistoryCache = cached.historie;
      mglEnrichMembersWithFunctions(window._mglData);
      return window._mglData;
    }
  }

  // 3. Läuft bereits ein Netzwerk-Request? Genau denselben Promise mitbenutzen!
  if (window._mglLoadPromise) {
    return window._mglLoadPromise;
  }

  // 4. SUPABASE LOADER (< 50 ms Ladezeit)
  window._mglLoadPromise = (async () => {
    try {
      const supa = window.getSupabaseClient ? window.getSupabaseClient() : null;
      if (!supa) {
        throw new Error('Supabase Client nicht initialisiert.');
      }

      console.log("⚡ ensureMitgliederLoaded: Lade Mitglieder, Lizenzen und Funktionen blitzschnell aus Supabase...");
      const [
        { data: supaMembers, error: supaErr },
        { data: lics, error: licErr },
        { data: fns, error: fnErr },
        { data: trainings, error: trainErr },
        { data: hists, error: histErr }
      ] = await Promise.all([
        supa.from('members').select('*').order('last_name', { ascending: true }),
        supa.from('member_licenses').select('*'),
        supa.from('member_functions').select('*'),
        supa.from('member_training').select('*'),
        supa.from('member_history').select('*').order('datum', { ascending: false }).limit(500)
      ]);

      if (supaErr) throw supaErr;
      if (licErr) console.warn('member_licenses load error:', licErr);
      if (fnErr) console.warn('member_functions load error:', fnErr);
      if (trainErr) console.warn('member_training load error:', trainErr);
      if (histErr) console.warn('member_history load error:', histErr);

      // Detail-Caches aufbauen
      window._mglLizenzenCache = {};
      if (Array.isArray(lics)) {
        lics.forEach(l => {
          const pn = String(l.person_number || '').trim();
          if (pn) {
            if (!window._mglLizenzenCache[pn]) window._mglLizenzenCache[pn] = [];
            window._mglLizenzenCache[pn].push(mapLicenseFromSupabase(l));
          }
        });
      }

      window._mglFunktionenCache = {};
      if (Array.isArray(fns)) {
        fns.forEach(f => {
          const pn = String(f.person_number || '').trim();
          if (pn) {
            if (!window._mglFunktionenCache[pn]) window._mglFunktionenCache[pn] = [];
            window._mglFunktionenCache[pn].push(mapFunctionFromSupabase(f));
          }
        });
      }

      window._mglTrainingCache = {};
      if (Array.isArray(trainings)) {
        trainings.forEach(t => {
          const pn = String(t.person_number || '').trim();
          if (pn) {
            if (!window._mglTrainingCache[pn]) window._mglTrainingCache[pn] = [];
            window._mglTrainingCache[pn].push({
              PersonNumber: t.person_number,
              CourseCategory: t.course_category,
              Module: t.module,
              CompletedTrainingDate: t.completed_training_date,
              TrainingStatus: t.training_status,
              CompletedTrainingExpirationDate: t.completed_training_expiration_date
            });
          }
        });
      }

      window._mglHistoryCache = {};
      if (Array.isArray(hists)) {
        hists.forEach(h => {
          const pn = String(h.person_number || '').trim();
          if (pn) {
            if (!window._mglHistoryCache[pn]) window._mglHistoryCache[pn] = [];
            window._mglHistoryCache[pn].push(h);
          }
        });
      }

      const list = Array.isArray(supaMembers) ? supaMembers : [];
      window._mglData = list.map(mapMemberFromSupabase);

      // Zentrale Datenanreicherung (Lizenzen, Funktionen, Vorstand, Kategorien)
      mglEnrichMembersWithFunctions(window._mglData);

      if (window.AppCache) {
        window.AppCache.set('mitglieder', {
          schemaVersion: window.MGL_CACHE_SCHEMA_VERSION,
          data: window._mglData,
          lizenzen: window._mglLizenzenCache,
          funktionen: window._mglFunktionenCache,
          training: window._mglTrainingCache,
          historie: window._mglHistoryCache
        }, 120);
      }

      window.dispatchEvent(new CustomEvent('mitglieder-loaded', { detail: window._mglData }));
      return window._mglData;
    } catch (e) {
      console.error('❌ ensureMitgliederLoaded Fehler:', e);
      throw e;
    } finally {
      window._mglLoadPromise = null;
    }
  })();

  return window._mglLoadPromise;
};

// Batch-Synchronisation aller bestehenden Mitglieder nach Supabase (initiales Seeding)
window.syncAllMitgliederToSupabase = async function() {
  const supa = window.getSupabaseClient ? window.getSupabaseClient() : null;
  if (!supa) throw new Error('Supabase Client nicht bereit.');

  const list = window._mglData;
  if (!Array.isArray(list) || list.length === 0) {
    throw new Error('Keine Mitgliederdaten zum Synchronisieren vorhanden.');
  }

  console.log(`🚀 Synchronisiere ${list.length} Mitglieder nach Supabase...`);
  const records = list.map(m => ({
    person_number: parseInt(m.PersonNumber, 10),
    address_number: m.AddressNumber ? String(m.AddressNumber) : null,
    salutation: m.Salutation || null,
    first_name: m.FirstName || '',
    last_name: m.LastName || '',
    company: m.Company || null,
    addition: m.Addition || null,
    street: m.Street || null,
    post_code: m.PostCode ? String(m.PostCode) : null,
    city: m.City || null,
    country: m.Country || 'CH',
    business_landline_phone: m.BusinessLandlinePhone || null,
    business_mobile_phone: m.BusinessMobilePhone || null,
    private_landline_phone: m.PrivateLandlinePhone || null,
    private_mobile_phone: m.PrivateMobilePhone || null,
    primary_email: m.PrimaryEmail || m.Email || null,
    additional_email: m.AdditionalEmail || null,
    webpage: m.Webpage || null,
    gender: m.Gender || null,
    birth_date: mglFmtDateIso(m.BirthDate) || null,
    insurance_number: m.InsuranceNumber || null,
    language: m.Language || 'de',
    nationality: m.Nationality || 'Schweiz',
    organization_number: m.OrganizationNumber || null,
    organization_name: m.OrganizationName || null,
    is_active: Boolean(m.IsActive == 1 || m.IsActive === true || m.IsActive === '1'),
    is_passive: Boolean(m.IsPassive == 1 || m.IsPassive === true || m.IsPassive === '1'),
    is_passive_source: m.IsPassiveSource || 'ssv',
    is_honorary: Boolean(m.IsHonoraryMember == 1 || m.IsHonoraryMember === true || m.IsHonoraryMember === '1'),
    is_honorary_source: m.IsHonoraryMemberSource || 'ssv',
    club_entry_date: mglFmtDateIso(m.ClubEntryDate) || null,
    first_club_entry_date_ssv: mglFmtDateIso(m.FirstClubEntryDateSSV) || null,
    honorary_member_since: mglFmtDateIso(m.HonoraryMemberSince) || null,
    deceased: Boolean(m.Deceased == 1 || m.Deceased === true || m.Deceased === '1'),
    death_date: mglFmtDateIso(m.Todesdatum) || null,
    club_exit_date: mglFmtDateIso(m.Vereinsaustritt) || null,
    remark: m.Remark || null,
    iban: m.IBAN || null,
    bic: m.BIC || null,
    kontoinhaber: m.Kontoinhaber || null,
    synced_at: new Date().toISOString()
  })).filter(r => !isNaN(r.person_number));

  // Chunked Upsert (jeweils 50 Records pro Call)
  for (let i = 0; i < records.length; i += 50) {
    const chunk = records.slice(i, i + 50);
    const { error } = await supa.from('members').upsert(chunk, { onConflict: 'person_number' });
    if (error) throw error;
  }

  // Lizenzen synchronisieren
  const allLics = Object.values(window._mglLizenzenCache || {}).flat();
  if (allLics.length > 0) {
    const licRecords = allLics.map(l => ({
      person_number: parseInt(l.PersonNumber, 10),
      membership_category: l.MembershipCategory,
      entry_date: mglFmtDateIso(l.EntryDate) || null,
      exit_date: mglFmtDateIso(l.ExitDate) || null,
      license_category: l.LicenseCategory || null,
      license_type: l.LicenseType || null,
      license_invoicing_club_number: l.LicenseInvoicingClubNumber || null,
      license_invoicing_club_name: l.LicenseInvoicingClubName || null,
      is_active: Boolean(l.IsActive == 1 || l.IsActive === true),
      import_quelle: 'Initial-Sync'
    })).filter(r => !isNaN(r.person_number) && r.membership_category);

    for (let i = 0; i < licRecords.length; i += 50) {
      const chunk = licRecords.slice(i, i + 50);
      try {
        const { error: licErr } = await supa.from('member_licenses').upsert(chunk, {
          onConflict: 'person_number,membership_category,entry_date'
        });
        if (licErr) console.warn('Sync Lic Chunk Error:', licErr);
      } catch (e) {
        console.warn('Sync Lic Chunk Exception:', e);
      }
    }
  }

  // Funktionen synchronisieren
  const allFns = Object.values(window._mglFunktionenCache || {}).flat();
  if (allFns.length > 0) {
    const fnRecords = allFns.map(f => ({
      person_number: parseInt(f.PersonNumber, 10),
      official_function_category: f.OfficialFunctionCategory,
      official_function_remark: f.OfficialFunctionRemark || null,
      official_function_entry_date: mglFmtDateIso(f.OfficialFunctionEntryDate) || null,
      official_function_exit_date: mglFmtDateIso(f.OfficialFunctionExitDate) || null,
      use_on_board_and_functionary_report: Boolean(f.UseOnBoardAndFunctionaryReport),
      rabattkategorie: f.rabattkategorie || null,
      import_quelle: f.import_quelle || 'Initial-Sync'
    })).filter(r => !isNaN(r.person_number) && r.official_function_category);

    for (let i = 0; i < fnRecords.length; i += 50) {
      const chunk = fnRecords.slice(i, i + 50);
      try {
        const { error: fnErr } = await supa.from('member_functions').upsert(chunk);
        if (fnErr) console.warn('Sync Fn Chunk Error:', fnErr);
      } catch (e) {
        console.warn('Sync Fn Chunk Exception:', e);
      }
    }
  }

  return { success: true, count: records.length };
};


async function loadMitgliederData(forceReload = false) {
  const container = document.getElementById('mitglieder-container');
  
  // 1. Schneller Vorab-Check (RAM oder AppCache)
  if (!forceReload) {
    if (window._mglData && window._mglData.length > 0) {
      console.log("⚡ loadMitgliederData: Lade aus RAM-Cache...");
      mglEnrichMembersWithFunctions(window._mglData);
      if (container) {
        renderMitgliederView(window._mglData);
        if (typeof mglFilter === 'function') mglFilter();
      }
      return;
    }
    if (window.AppCache) {
      const cached = window.AppCache.get('mitglieder');
      if (cached && cached.schemaVersion === window.MGL_CACHE_SCHEMA_VERSION && Array.isArray(cached.data) && cached.data.length > 0) {
        console.log("⚡ loadMitgliederData: Lade ohne Netzwerk-Wartezeit aus AppCache (localStorage)...");
        window._mglData = cached.data;
        window._mglLizenzenCache = cached.lizenzen || {};
        window._mglFunktionenCache = cached.funktionen || {};
        window._mglTrainingCache = cached.training || {};
        window._mglHistoryCache = cached.historie || {};
        mglEnrichMembersWithFunctions(window._mglData);
        if (container) {
          renderMitgliederView(window._mglData);
          if (typeof mglFilter === 'function') mglFilter();
        }
        return;
      }
    }
  }

  if (container) {
    container.innerHTML = `
      <div class="text-center py-5">
        <div class="spinner-border text-primary"></div>
        <p class="mt-2 text-muted">Lade Mitglieder…</p>
      </div>`;
  }

  try {
    // 2. Mitgliederliste abrufen (dedupliziert, einzelner fokussierter Call)
    await window.ensureMitgliederLoaded(forceReload);

    // Mitglieder sofort anzeigen (auch bei leerem Datenbestand, damit Tabs & SSV-Import bedienbar sind!)
    if (container) {
      renderMitgliederView(window._mglData || []);
      if (typeof mglFilter === 'function') mglFilter();
    }

  } catch (e) {
    console.error('❌ loadMitgliederData Fehler:', e);
    if (container) {
      container.innerHTML = `
        <div class="alert alert-danger shadow-sm">
          <h5><i class="fas fa-exclamation-triangle me-2"></i>Mitglieder konnten nicht geladen werden</h5>
          <p class="mb-2">Fehler bei der Supabase-Datenbankabfrage: ${escapeHtml(e.message || String(e))}</p>
          <button class="btn btn-sm btn-outline-danger mt-2" onclick="loadMitgliederData(true)">
            <i class="fas fa-redo me-1"></i> Erneut versuchen
          </button>
        </div>`;
    }
  }
}

// === UTILS ===
function mglFmtDate(val) {
  if (!val || val === '' || val === '–') return '–';
  const d = new Date(val);
  return isNaN(d) ? val : d.toLocaleDateString('de-CH');
}

function mglFmtDateIso(val) {
  if (!val) return '';
  const d = new Date(val);
  return isNaN(d) ? '' : d.toISOString().split('T')[0];
}
