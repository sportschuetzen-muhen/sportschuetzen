// vorstand/js/jahresbeitrag/jahresbeitrag-core.js
// ============================================================
// STATE & CONFIG
// ============================================================
window._jbYear = window._jbYear || new Date().getFullYear();
window._jbData = window._jbData || []; // Rechnungs-Header
window._jbMembers = window._jbMembers || []; // Stammdaten aller aktiven Mitglieder
window._jbMemberMap = window._jbMemberMap || {};
window._jbActiveTab = window._jbActiveTab || 'overview'; // 'overview', 'matrix', 'entry', 'import', 'config'
window._jbSelectedMemberPN = window._jbSelectedMemberPN || null; // Aktive Person in der Schnellerfassung
window._jbEntrySearch = window._jbEntrySearch || ''; // Filter für die Mitgliederliste in der Schnellerfassung
window._jbParticipationsState = window._jbParticipationsState || {}; // Lokale Teilnahmen-Änderungen vor dem Speichern
window._jbImportData = window._jbImportData || null; // Gelesene Excel-Import-Daten
window._jbLocalBulkChanges = window._jbLocalBulkChanges || {}; // Lokale, ungespeicherte Änderungen für die Schnellerfassung
window._jbParticipationsCache = window._jbParticipationsCache || {}; // Lokaler Cache für Turnierteilnahmen: { [pn]: [ ... ] }
window._jbPositionsCache = window._jbPositionsCache || {}; // Lokaler Cache für Rechnungspositionen: { [headerId]: [ ... ] }
window._jbSortCol = window._jbSortCol || 'name'; // Aktuell sortierte Tabellenspalte
window._jbSortAsc = window._jbSortAsc === undefined ? true : window._jbSortAsc; // Sortierrichtung: true (aufsteigend), false (absteigend)
window._jbSidebarSort = window._jbSidebarSort || 'name'; // Sortierung der Seitenleiste

function jbEscHtml(val) {
  if (val === null || val === undefined) return '';
  return String(val)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
window.jbEscHtml = jbEscHtml;

// Komplette globale Caches über alle Jahre hinweg
window._jbAllBeitraege = window._jbAllBeitraege || null;
window._jbAllParticipations = window._jbAllParticipations || null;
window._jbAllPositions = window._jbAllPositions || null;
window._jbGebuehren = window._jbGebuehren || null;
window._jbCacheDirty = Boolean(window._jbCacheDirty);
window._jbInvoicesDirty = Boolean(window._jbInvoicesDirty);

/**
 * Markiert den In-Memory-Cache des Jahresbeitrags nach externen Schreibvorgängen (z. B. Konto 1301) als veraltet.
 */
window.jbInvalidateCache = function(opts = {}) {
  window._jbCacheDirty = true;
  if (opts.refreshInvoices) {
    window._jbInvoicesDirty = true;
  }
  if (opts.invoiceId && window._invoicePositionsCache) {
    delete window._invoicePositionsCache[String(opts.invoiceId).trim()];
  }
  if (opts.reloadIfActive) {
    const jbView = document.getElementById('view-jahresbeitrag');
    if (jbView && !jbView.classList.contains('d-none') && typeof loadJahresbeitragData === 'function') {
      return loadJahresbeitragData(true, true);
    }
  }
  return Promise.resolve();
};

// Event-Keys Zuordnung für Wettschiessen
const EVENT_KEYS = {
  // Kleinkaliber (50m)
  kk_volksschiessen: 'KK008', // KK008 = Volksschiessen
  kk_verband: 'KK006',
  kk_verein: 'KK007',         // KK007 = Vereinsschiessen
  kk_grenzland: 'KK001',
  ssv_dez_liegend: 'KK002',
  ssv_dez_2stellung: 'KK003',
  ssv_dez_3stellung: 'KK004',
  ssv_dez_sv: 'KK005',
  // Luftgewehr (10m)
  lg_ag_dez: 'LG001',
  lg_ag_dez_auflage: 'LG002',
  lg_ch_dez: 'LG003',
  lg_ch_dez_auflage: 'LG004',
  lg_verband: 'LG005',
  lg_verein: 'LG006',
  lg_ch_kniend: 'LG007'
};

// ============================================================
// GEMEINSAME FILTER-KONFIGURATIONEN (KATEGORIEN & STATUS)
// ============================================================
window.JB_FILTER_CATEGORIES = window.JB_FILTER_CATEGORIES || [
  { value: 'Aktiv A', label: 'Aktiv A' },
  { value: 'Aktiv B', label: 'Aktiv B' },
  { value: 'G50m (A)', label: 'G50m (A)' },
  { value: 'G50m Aufl. (A)', label: 'G50m Aufl. (A)' },
  { value: 'G50m (B)', label: 'G50m (B)' },
  { value: 'G50m Aufl. (B)', label: 'G50m Aufl. (B)' },
  { value: 'G10m (A)', label: 'G10m (A)' },
  { value: 'G10m Aufl. (A)', label: 'G10m Aufl. (A)' },
  { value: 'G10m (B)', label: 'G10m (B)' },
  { value: 'G10m Aufl. (B)', label: 'G10m Aufl. (B)' },
  { value: 'Ehrenmitglied', label: 'Ehrenmitglied' },
  { value: 'Junior', label: 'Junior (U21)' },
  { value: 'Veteran', label: 'Veteran (60+)' },
  { value: 'Vorstand', label: 'Vorstand' },
  { value: 'Passiv', label: 'Passiv' }
];

window.JB_FILTER_STATUSES = window.JB_FILTER_STATUSES || [
  { value: 'offen', label: 'Ausstehend (Offen)' },
  { value: 'berechnet', label: 'Berechnet (Noch keine RE)' },
  { value: 'entwurf', label: 'Entwurf (RE im RechnungsCore)' },
  { value: 'versendet', label: 'Versendet (Offen)' },
  { value: 'teilbezahlt', label: 'Teilbezahlt' },
  { value: 'bezahlt', label: 'Bezahlt' },
  { value: 'befreit', label: 'Befreit (0 CHF)' }
];

// ============================================================
// HILFSFUNKTIONEN: MULTI-KATEGORIE EINES MITGLIEDS (FÜR FILTER & BADGES)
// ============================================================
function jbGetMemberCategories(m, r) {
  const cats = [];
  const addCat = (c) => {
    if (c && !cats.includes(c)) cats.push(c);
  };

  const positions = (r && r.id && window._jbPositionsCache && window._jbPositionsCache[r.id]) || [];
  const posKeys = new Set(positions.map(p => String(p.source_field || p.sourcefield || p.key || '').trim().toUpperCase()));

  // 1. Ehrenmitglied (JB004 = Ehrenmitglied, RA003 = Rabatt Ehrenmitgliedschaft)
  if (m?.is_honorary || m?.IsHonoraryMember == 1 || m?._istEhren || posKeys.has('JB004') || posKeys.has('RA003')) {
    addCat('Ehrenmitglied');
  }

  // 2. Vorstand (RA001 = Vorstandsrabatt)
  if (m?._istVorstand || posKeys.has('RA001')) {
    addCat('Vorstand');
  }

  // 3. Junior (U21 bezogen auf das aktive Beitragsjahr _jbYear)
  const refYear = Number((typeof _jbYear !== 'undefined' && _jbYear) ? _jbYear : new Date().getFullYear());
  const age = m?.BirthDate ? (refYear - new Date(m.BirthDate).getFullYear()) : 0;
  if ((age > 0 && age <= 20) || posKeys.has('JB006') || posKeys.has('JB007') || posKeys.has('JB008') || posKeys.has('KOSTENUEBERNAHME_JUGEND')) {
    addCat('Junior');
  }

  // 4. Veteran (60+)
  if (age >= 60) {
    addCat('Veteran');
  }

  // 5. Passiv
  if (m?.is_passive || m?.IsPassive == 1 || m?._istPassiv || posKeys.has('JB005')) {
    addCat('Passiv');
  }

  // 6. Lizenzen (Disziplinen & A/B) – nur aktive Lizenzen berücksichtigen
  const lics = Array.isArray(m?._aktiveLizenzen)
    ? m._aktiveLizenzen
    : (m?._lizenzen || []).filter(l => (l.IsActive == 1 || l.IsActive === true) && !l.ExitDate);
  const seenLics = new Set();

  lics.forEach(lic => {
    const rawCat = String(lic?.MembershipCategory || lic?.membership_category || '').trim();
    if (!rawCat || seenLics.has(rawCat)) return;
    seenLics.add(rawCat);

    const is50m = /50m/i.test(rawCat) || /g50/i.test(rawCat);
    const is10m = /10m/i.test(rawCat) || /g10/i.test(rawCat);
    const isAuflage = /aufl/i.test(rawCat);
    const licCat = String(lic?.LicenseCategory || lic?.license_category || '').trim().toUpperCase();
    const isB = licCat === 'B' || /aktiv[\s-]*b|status[\s-]*b/i.test(rawCat);

    if (is50m && isAuflage) {
      addCat(`G50m Aufl. (${isB ? 'B' : 'A'})`);
    } else if (is50m) {
      addCat(`G50m (${isB ? 'B' : 'A'})`);
    } else if (is10m && isAuflage) {
      addCat(`G10m Aufl. (${isB ? 'B' : 'A'})`);
    } else if (is10m) {
      addCat(`G10m (${isB ? 'B' : 'A'})`);
    } else {
      addCat(rawCat.replace('Aktiv-', 'Aktiv '));
    }
  });

  // Falls in _kategorien noch Strings vorliegen
  if (Array.isArray(m?._kategorien)) {
    m._kategorien.forEach(k => {
      const s = String(k || '').trim();
      if (!s || seenLics.has(s)) return;
      seenLics.add(s);
      const isB = /aktiv[\s-]*b|status[\s-]*b|\(b\)/i.test(s);
      const isAufl = /aufl/i.test(s);
      if (/50m|g50/i.test(s)) addCat(isAufl ? `G50m Aufl. (${isB ? 'B' : 'A'})` : `G50m (${isB ? 'B' : 'A'})`);
      else if (/10m|g10/i.test(s)) addCat(isAufl ? `G10m Aufl. (${isB ? 'B' : 'A'})` : `G10m (${isB ? 'B' : 'A'})`);
      else addCat(s.replace('Aktiv-', 'Aktiv '));
    });
  }

  // Position-basierte Ergänzungen (falls keine Lizenzen im Mitglied gepflegt sind)
  if (posKeys.has('JB001') && !cats.some(c => c.includes('G50m') || c.includes('Aktiv A'))) {
    addCat('Aktiv A');
  }
  if (posKeys.has('JB002') && !cats.some(c => c.includes('G50m') || c.includes('Aktiv B'))) {
    addCat('Aktiv B');
  }
  if (posKeys.has('LI001') && !cats.some(c => c.includes('G50m'))) {
    addCat('G50m (A)');
  }
  if (posKeys.has('LI002') && !cats.some(c => c.includes('G10m'))) {
    addCat('G10m (A)');
  }

  // Fallback
  if (cats.length === 0) {
    const fb = (r?._kategorie || m?._kategorie || 'Aktiv').replace('Aktiv-', 'Aktiv ');
    addCat(fb);
  }

  return cats;
}

function jbGetMemberCategoryLabel(m, r) {
  const cats = jbGetMemberCategories(m, r);
  return cats.join(', ');
}

function jbMemberMatchesCategory(m, r, filterVal) {
  if (!filterVal) return true;
  const cats = jbGetMemberCategories(m, r);
  const target = filterVal.toLowerCase().trim();

  return cats.some(c => {
    const cLow = c.toLowerCase().trim();
    if (cLow === target) return true;
    if (target === 'aktiv a') {
      return cLow.includes('(a)') || cLow.includes('aktiv a') || cLow.includes('aktiv-a');
    }
    if (target === 'aktiv b') {
      return cLow.includes('(b)') || cLow.includes('aktiv b') || cLow.includes('aktiv-b');
    }
    if (target === 'g50m (a)') {
      return cLow.includes('g50m') && cLow.includes('(a)') && !cLow.includes('aufl');
    }
    if (target === 'g50m (b)') {
      return cLow.includes('g50m') && cLow.includes('(b)');
    }
    if (target === 'g10m (a)') {
      return cLow.includes('g10m') && cLow.includes('(a)') && !cLow.includes('aufl');
    }
    if (target === 'g10m (b)') {
      return cLow.includes('g10m') && cLow.includes('(b)');
    }
    if (target.includes('aufl')) {
      return cLow.includes('aufl');
    }
    if (target === 'ehrenmitglied') {
      return cLow.includes('ehren');
    }
    if (target === 'junior') {
      return cLow.includes('junior') || cLow.includes('schüler');
    }
    if (target === 'veteran') {
      return cLow.includes('veteran');
    }
    if (target === 'passiv') {
      return cLow.includes('passiv');
    }
    if (target === 'vorstand') {
      return cLow.includes('vorstand');
    }
    return cLow.includes(target);
  });
}

window.jbGetMemberCategories = jbGetMemberCategories;
window.jbGetMemberCategoryLabel = jbGetMemberCategoryLabel;
window.jbMemberMatchesCategory = jbMemberMatchesCategory;

/**
 * Prüft für einen Beitrags-Header oder eine Personennummer, ob aufgrund des
 * Rechnungs-Lebenszyklus eine Bearbeitungssperre (versendet / (teil-)bezahlt) vorliegt.
 */
function jbGetContributionLockState(headerOrPn) {
  let header = null;
  if (headerOrPn && typeof headerOrPn === 'object') {
    header = headerOrPn;
  } else if (headerOrPn !== undefined && headerOrPn !== null) {
    const pnStr = String(headerOrPn).trim();
    header = (_jbData || []).find(x => String(x.PersonNumber || '').trim() === pnStr) || null;
  }

  const invoicesList = window._invoices || window._jbAllInvoices || [];
  let inv = null;
  if (header && (header.invoiceId || header.invoice_id)) {
    const iid = String(header.invoiceId || header.invoice_id).trim();
    inv = invoicesList.find(i => String(i.id).trim() === iid && String(i.status || '').toLowerCase() !== 'storniert') || null;
  }
  if (!inv && header && header.PersonNumber) {
    inv = invoicesList.find(i =>
      String(i.PersonNumber || i.person_number || '').trim() === String(header.PersonNumber).trim() &&
      Number(i.year) === Number(header.year || _jbYear) &&
      String(i.type || '').toLowerCase() === 'jahresbeitrag' &&
      String(i.status || '').toLowerCase() !== 'storniert'
    ) || null;
  }

  const hStatus = String(header?.status || '').toLowerCase();
  const invStatus = String(inv?.status || '').toLowerCase();
  const invMail = String(inv?.mail_status || header?.mail_status || '').toLowerCase();
  const openAmt = (inv && inv.open_amount !== undefined && inv.open_amount !== null) ? Number(inv.open_amount) : null;
  const totalAmt = (inv && inv.total_amount !== undefined && inv.total_amount !== null) ? Number(inv.total_amount) : null;
  const paidFromAmounts = (totalAmt !== null && openAmt !== null) ? Math.max(0, totalAmt - openAmt) : 0;
  const effectivePaid = Math.max(Number(inv?.total_paid || 0), paidFromAmounts);
  const hasPartialViaAmounts = (totalAmt !== null && totalAmt > 0 && openAmt !== null && openAmt < (totalAmt - 0.01));

  if (hStatus === 'bezahlt' || invStatus === 'bezahlt') {
    return { isLocked: true, reason: 'bezahlt', label: 'Bezahlt (revisionsgesperrt)', header, invoice: inv };
  }
  if (hStatus === 'teilbezahlt' || invStatus === 'teilbezahlt' || effectivePaid > 0.01 || hasPartialViaAmounts) {
    return { isLocked: true, reason: 'teilbezahlt', label: 'Teilbezahlt (revisionsgesperrt)', header, invoice: inv };
  }
  if (hStatus === 'versendet' || hStatus === 'gesendet' || invMail === 'versendet' || invMail === 'gesendet' || Boolean(inv?.send_date)) {
    return { isLocked: true, reason: 'versendet', label: 'Bereits versendet (revisionsgesperrt)', header, invoice: inv };
  }
  return { isLocked: false, reason: '', label: '', header, invoice: inv };
}
window.jbGetContributionLockState = jbGetContributionLockState;

/**
 * Synchronisiert Positionen & Gesamtbetrag eines noch offenen Rechnungsentwurfs
 * (mail_status === 'entwurf', nicht storniert, nicht (teil-)bezahlt) nach Supabase
 * und stösst die Hintergrund-Neugenerierung des PDFs mit forceRecreate: true an.
 */
async function jbSyncOpenDraftInvoice(supa, invoiceObjOrId, { totalAmount, positions, headerId = null, backgroundPdf = true } = {}) {
  const invoicesList = window._invoices || window._jbAllInvoices || [];
  let inv = null;
  let invId = '';
  if (invoiceObjOrId && typeof invoiceObjOrId === 'object') {
    inv = invoiceObjOrId;
    invId = String(inv.id || '').trim();
  } else {
    invId = String(invoiceObjOrId || '').trim();
    inv = invoicesList.find(i => String(i.id).trim() === invId) || null;
  }
  if (!invId) return { synced: false, reason: 'missing_id' };

  const mailSt = String(inv?.mail_status || 'entwurf').toLowerCase();
  const invSt = String(inv?.status || 'offen').toLowerCase();
  const invOpen = (inv && inv.open_amount !== undefined && inv.open_amount !== null) ? Number(inv.open_amount) : null;
  const invTotal = (inv && inv.total_amount !== undefined && inv.total_amount !== null) ? Number(inv.total_amount) : null;
  const invPaidFromAmounts = (invTotal !== null && invOpen !== null) ? Math.max(0, invTotal - invOpen) : 0;
  const paid = Math.max(Number(inv?.total_paid || 0), invPaidFromAmounts);
  if (mailSt !== 'entwurf' || invSt === 'storniert' || invSt === 'bezahlt' || invSt === 'teilbezahlt' || paid > 0.01 || Boolean(inv?.send_date)) {
    return { synced: false, reason: 'locked_or_cancelled' };
  }

  if (supa) {
    const [{ data: dbInv, error: dbInvErr }, { data: dbPays, error: dbPayErr }] = await Promise.all([
      supa.from('invoices').select('id, status, mail_status, send_date, total_amount, open_amount').eq('id', invId).maybeSingle(),
      supa.from('invoice_payments').select('id').eq('invoice_id', invId).limit(1)
    ]);
    if (dbInvErr) throw new Error(`Fehler bei der Lebenszyklus-Prüfung für Rechnung ${invId}: ${dbInvErr.message}`);
    if (dbPayErr) throw new Error(`Fehler bei der Zahlungsprüfung für Rechnung ${invId}: ${dbPayErr.message}`);
    if (!dbInv) return { synced: false, reason: 'not_found' };

    const dbMail = String(dbInv.mail_status || 'entwurf').toLowerCase();
    const dbSt = String(dbInv.status || 'offen').toLowerCase();
    const dbPaidAmt = (dbInv.total_amount != null && dbInv.open_amount != null)
      ? Math.max(0, Number(dbInv.total_amount) - Number(dbInv.open_amount))
      : 0;
    if (dbMail !== 'entwurf' || dbSt === 'storniert' || dbSt === 'bezahlt' || dbSt === 'teilbezahlt' ||
        Boolean(dbInv.send_date) || (dbPays && dbPays.length > 0) || dbPaidAmt > 0.01) {
      return { synced: false, reason: 'locked_or_cancelled' };
    }
  }

  const headTotal = Number(Number(totalAmount || 0).toFixed(2));
  const normalizedPositions = (positions || []).map((p, idx) => {
    const kontoVal = String(p.konto || '').split('|')[0].trim();
    if (!kontoVal) {
      throw new Error(`Fehlendes Ertrags-/Buchungskonto bei Position "${p.description || p.beschreibung || p.name || idx + 1}". Bitte in den Gebühren ergänzen.`);
    }
    return {
      invoice_id: invId,
      position_nr: p.position_nr || (idx + 1),
      description: p.description || p.beschreibung || p.name || 'Position',
      quantity: Number(p.quantity || 1),
      unit_price: Number(p.unit_price ?? p.betrag ?? 0),
      amount: Number(p.amount ?? p.betrag ?? 0),
      konto: kontoVal,
      type: p.type || p.typ || 'Debit',
      source_field: p.source_field || p.sourcefield || p.key || null
    };
  });

  if (supa) {
    const { error: invErr } = await supa.from('invoices').update({
      total_amount: headTotal,
      open_amount: headTotal,
      pdf_url: null,
      pdf_storage_path: null,
      updated_at: new Date().toISOString()
    }).eq('id', invId);
    if (invErr) throw new Error(`Fehler beim Aktualisieren des Rechnungsentwurfs ${invId}: ${invErr.message}`);

    const { error: delPosErr } = await supa.from('invoice_positions').delete().eq('invoice_id', invId);
    if (delPosErr) throw new Error(`Fehler beim Ersetzen der Rechnungspositionen (${invId}): ${delPosErr.message}`);

    if (normalizedPositions.length > 0) {
      const { error: insPosErr } = await supa.from('invoice_positions').insert(normalizedPositions);
      if (insPosErr) throw new Error(`Fehler beim Speichern der Rechnungspositionen (${invId}): ${insPosErr.message}`);
    }

    if (headerId) {
      const { error: hdrLinkErr } = await supa.from('contributions_header').update({ invoice_id: invId }).eq('id', headerId);
      if (hdrLinkErr) throw new Error(`Fehler beim Verknüpfen der Rechnung (${invId}): ${hdrLinkErr.message}`);
    }
  }

  if (inv) {
    inv.total_amount = headTotal;
    inv.open_amount = headTotal;
    inv.pdf_url = null;
    inv.positions = normalizedPositions;
  }
  if (window._invoicePositionsCache) {
    delete window._invoicePositionsCache[invId];
  }

  if (backgroundPdf && window.RechnungsCore && typeof window.RechnungsCore.renderPdf === 'function') {
    window.RechnungsCore.renderPdf(invId, { forceRecreate: true }).then(res => {
      if (res && res.pdfUrl && inv) {
        inv.pdf_url = res.pdfUrl;
      }
      const hdr = (_jbData || []).find(h => String(h.invoiceId || h.invoice_id || '').trim() === invId);
      if (hdr && res && res.pdfUrl) hdr.pdf_url = res.pdfUrl;
    }).catch(err => {
      console.warn(`⚠️ [Jahresbeitrag] Hintergrund-PDF-Neugenerierung (${invId}):`, err);
    });
  }

  return { synced: true, invoiceId: invId };
}
window.jbSyncOpenDraftInvoice = jbSyncOpenDraftInvoice;

// Supabase Client Access & State
function getJahresbeitragSupabaseClient() {
  if (typeof window.getSupabaseClient === 'function') {
    return window.getSupabaseClient();
  }
  return window.supabaseClient || null;
}
window.getJahresbeitragSupabaseClient = getJahresbeitragSupabaseClient;
window._jahresbeitragIsSupabase = false;

// Mapping Helpers für Supabase PostgreSQL
function mapContributionHeaderFromSupabase(r) {
  return {
    id: String(r.id),
    PersonNumber: String(r.person_number),
    year: Number(r.year),
    status: r.status || 'offen',
    Gesamt: Number(r.gesamt || 0),
    payment_date: r.payment_date,
    payment_method: r.payment_method,
    document_ref: r.document_ref,
    invoiceId: r.invoice_id,
    createdat: r.created_at,
    updatedat: r.updated_at
  };
}

function mapContributionPositionFromSupabase(r) {
  return {
    id: String(r.id),
    headerid: String(r.header_id),
    PersonNumber: String(r.person_number),
    year: Number(r.year),
    position_nr: Number(r.position_nr || 1),
    beschreibung: r.beschreibung || '',
    name: r.beschreibung || '',
    betrag: Number(r.betrag || 0),
    typ: r.typ || 'Debit',
    source_field: r.source_field || '',
    sourcefield: r.source_field || '',
    key: r.source_field || '',
    konto: r.konto || '',
    last_upd: r.last_upd
  };
}

function mapParticipationFromSupabase(r) {
  return {
    id: String(r.id),
    PersonNumber: String(r.person_number),
    year: Number(r.year),
    eventkey: r.event_key,
    teilgenommen: Number(r.teilgenommen || 0),
    quelle: r.quelle || 'schnellerfassung',
    erfasstam: r.erfasst_am,
    erfasstvon: r.erfasst_von
  };
}

function mapGebuehrFromSupabase(r) {
  return {
    key: r.key,
    bezeichnung: r.bezeichnung,
    bezeichnung_frontend: r.bezeichnung_frontend || r.bezeichnung,
    bezeichnungfrontend: r.bezeichnung_frontend || r.bezeichnung,
    betrag: Number(r.betrag || 0),
    'Haben-Konto-Jahresbeitrag-Buchhaltung': r.konto_haben,
    konto_haben: r.konto_haben,
    konto: r.konto_haben,
    kategorie: r.kategorie || 'Jahresbeitrag',
    sort_order: r.sort_order || 10,
    ui_gruppe: r.ui_gruppe || '',
    ui_feld: r.ui_feld || r.bezeichnung_frontend || r.bezeichnung,
    ui_typ: (r.ui_typ || 'checkbox').toLowerCase(),
    ui_sort: Number(r.sort_order || 10),
    zielgruppe: r.zielgruppe || 'Alle',
    aktiv: r.aktiv !== false,
    bemerkung: r.bemerkung || ''
  };
}

// Kontenrahmen-Cache & Helper für Jahresbeitrag
window.jbEnsureKontenrahmen = async function() {
  if (Array.isArray(window._bhKontenrahmen) && window._bhKontenrahmen.length > 0) {
    return window._bhKontenrahmen;
  }
  try {
    const cached = localStorage.getItem('bh_kontenrahmen');
    if (cached) {
      const parsed = JSON.parse(cached);
      if (Array.isArray(parsed) && parsed.length > 0) {
        window._bhKontenrahmen = parsed;
        return parsed;
      }
    }
  } catch (_) {}

  const supa = (typeof getJahresbeitragSupabaseClient === 'function') ? getJahresbeitragSupabaseClient() : null;
  if (supa) {
    try {
      const { data, error } = await supa
        .from('accounting_accounts')
        .select('*')
        .order('sort_order', { ascending: true });
      if (!error && Array.isArray(data) && data.length > 0) {
        window._bhKontenrahmen = data.map((a, idx) => ({
          _rowIndex: idx + 2,
          konto: a.konto,
          bezeichnung: a.bezeichnung,
          klasse: a.klasse,
          hauptgruppe: a.hauptgruppe,
          gruppe: a.gruppe,
          untergruppe: a.untergruppe,
          soll_haben: a.soll_haben,
          eroeffnungssaldo: Number(a.eroeffnungssaldo || 0),
          sort_order: a.sort_order
        }));
        try {
          localStorage.setItem('bh_kontenrahmen', JSON.stringify(window._bhKontenrahmen));
        } catch (_) {}
        return window._bhKontenrahmen;
      }
    } catch (err) {
      console.warn("⚠️ Fehler beim Laden des Kontenrahmens für Jahresbeitrag:", err);
    }
  }
  return window._bhKontenrahmen || [];
};

window.jbGetKontenDatalistHtml = function(datalistId = 'jb-konten-datalist') {
  let list = window._bhKontenrahmen;
  if (!list || list.length === 0) {
    try {
      const cached = localStorage.getItem('bh_kontenrahmen');
      if (cached) list = JSON.parse(cached);
    } catch (e) {}
  }
  const options = (list || []).map(k => `<option value="${(k.konto || '').replace(/"/g, '&quot;')} | ${(k.bezeichnung || '').replace(/"/g, '&quot;')}">`).join('');
  return `<datalist id="${datalistId}">${options}</datalist>`;
};

// ============================================================
// EINSTIEGSPUNKT
// ============================================================
async function loadJahresbeitragData(forceReload = false, showSpinner = true) {
  const container = document.getElementById('jahresbeitrag-container');
  const effectiveForceReload = Boolean(forceReload || window._jbCacheDirty);
  const shouldRefreshInvoices = Boolean(window._jbInvoicesDirty);
  
  // Wenn kein forceReload und Preload läuft, darauf warten
  if (!effectiveForceReload && !window._jbAllBeitraege && window._jbPreloadPromise) {
    console.log("⏳ loadJahresbeitragData: Warte auf laufenden Preload im Hintergrund...");
    if (container && showSpinner) {
      container.innerHTML = `
        <div class="text-center py-5">
          <div class="spinner-border text-primary" role="status"></div>
          <p class="mt-2 text-muted">Lade Beitrags- und Mitgliederdaten (Preload im Hintergrund)…</p>
        </div>`;
    }
    try {
      await window._jbPreloadPromise;
    } catch (e) {
      console.error("❌ Fehler beim Warten auf Preload:", e);
    }
  }

  // Wenn Caches bereits geladen sind und kein forceReload / Dirty-Flag vorliegt,
  // laden wir direkt und instant aus dem lokalen Speicher!
  if (!effectiveForceReload && !window._jbCacheDirty && window._jbAllBeitraege !== null) {
    console.log("⚡ loadJahresbeitragData: Lade aus lokalem Cache...");
    
    _jbData = _jbAllBeitraege.filter(h => Number(h.year) === Number(_jbYear));
    
    _jbParticipationsCache = {};
    _jbAllParticipations.forEach(p => {
      if (Number(p.year) === Number(_jbYear)) {
        const pn = String(p.PersonNumber).trim();
        if (!_jbParticipationsCache[pn]) _jbParticipationsCache[pn] = [];
        _jbParticipationsCache[pn].push(p);
      }
    });

    _jbPositionsCache = {};
    _jbAllPositions.forEach(p => {
      if (Number(p.year) === Number(_jbYear)) {
        const hid = String(p.headerid).trim();
        if (!_jbPositionsCache[hid]) _jbPositionsCache[hid] = [];
        _jbPositionsCache[hid].push(p);
      }
    });

    // Invoices mergen
    jbMergeInvoicesIntoData(window._jbAllInvoices || []);

    jbApplyTableSorting();
    jbApplySidebarSorting();
    if (showSpinner && document.getElementById('jahresbeitrag-container')) {
      renderJahresbeitragView();
    }
    return;
  }

  if (container && showSpinner) {
    container.innerHTML = `
      <div class="text-center py-5">
        <div class="spinner-border text-primary" role="status"></div>
        <p class="mt-2 text-muted">Lade Beitrags- und Mitgliederdaten aus Supabase…</p>
      </div>`;
  }

  // 1. SUPABASE-FIRST LADEN
  const supa = getJahresbeitragSupabaseClient();
  if (supa) {
    try {
      window._jbCacheDirty = false;
      window._jbInvoicesDirty = false;
      const [headRes, posRes, partRes, gebRes] = await Promise.all([
        supa.from('contributions_header').select('*').order('created_at', { ascending: true }),
        supa.from('contributions_positions').select('*').order('position_nr', { ascending: true }),
        supa.from('member_participations').select('*'),
        supa.from('gebuehren_config').select('*').order('sort_order', { ascending: true }),
        window.jbEnsureKontenrahmen()
      ]);

      if (headRes.error) throw headRes.error;
      if (posRes.error) throw posRes.error;
      if (partRes.error) throw partRes.error;
      if (gebRes.error) throw gebRes.error;

      if (Array.isArray(headRes.data)) {
        console.log(`✅ ${headRes.data.length} Beitragsrechnungen & ${posRes.data?.length || 0} Positionen aus Supabase geladen (< 50 ms).`);
        window._jahresbeitragIsSupabase = true;

        // Sicherstellen, dass Mitglieder da sind
        if (!_jbMembers || _jbMembers.length === 0) {
          if (window._mglData && window._mglData.length > 0) {
            _jbMembers = window._mglData.filter(m => 
              m.Deceased != 1 && 
              (m.IsActive == 1 || m.IsPassive == 1 || m._istPassiv || m.IsHonoraryMember == 1 || m._istEhren)
            );
            _jbMemberMap = {};
            window._mglData.forEach(m => { _jbMemberMap[String(m.PersonNumber)] = m; });
          } else if (typeof loadMitgliederData === 'function') {
            await loadMitgliederData();
            _jbMembers = (window._mglData || []).filter(m => 
              m.Deceased != 1 && 
              (m.IsActive == 1 || m.IsPassive == 1 || m._istPassiv || m.IsHonoraryMember == 1 || m._istEhren)
            );
            _jbMemberMap = {};
            (window._mglData || []).forEach(m => { _jbMemberMap[String(m.PersonNumber)] = m; });
          }
        }

        // Sicherstellen, dass Rechnungen da sind (oder nach externer Mutation frisch laden)
        if (shouldRefreshInvoices || !window._invoices || window._invoices.length === 0) {
          if (typeof loadRechnungenData === 'function') {
            await loadRechnungenData(true, shouldRefreshInvoices);
          }
        }

        window._jbAllBeitraege = headRes.data.map(mapContributionHeaderFromSupabase);
        window._jbAllPositions = (posRes.data || []).map(mapContributionPositionFromSupabase);
        window._jbAllParticipations = (partRes.data || []).map(mapParticipationFromSupabase);
        window._jbGebuehren = (gebRes.data || []).map(mapGebuehrFromSupabase);

        _jbAllBeitraege = window._jbAllBeitraege;
        _jbAllPositions = window._jbAllPositions;
        _jbAllParticipations = window._jbAllParticipations;

        // Für das aktive Jahr filtern
        _jbData = _jbAllBeitraege.filter(h => Number(h.year) === Number(_jbYear));

        _jbParticipationsCache = {};
        _jbAllParticipations.forEach(p => {
          if (Number(p.year) === Number(_jbYear)) {
            const pn = String(p.PersonNumber).trim();
            if (!_jbParticipationsCache[pn]) _jbParticipationsCache[pn] = [];
            _jbParticipationsCache[pn].push(p);
          }
        });

        _jbPositionsCache = {};
        _jbAllPositions.forEach(p => {
          if (Number(p.year) === Number(_jbYear)) {
            const hid = String(p.headerid).trim();
            if (!_jbPositionsCache[hid]) _jbPositionsCache[hid] = [];
            _jbPositionsCache[hid].push(p);
          }
        });

        window._jbAllInvoices = window._invoices || [];
        jbMergeInvoicesIntoData(window._jbAllInvoices);

        jbApplyTableSorting();
        jbApplySidebarSorting();
        if (showSpinner && document.getElementById('jahresbeitrag-container')) {
          renderJahresbeitragView();
        }
        return;
      }
      if (headRes.error) throw headRes.error;
    } catch (supaErr) {
      console.error("❌ Supabase Jahresbeitrag Abfrage fehlgeschlagen:", supaErr);
      if (container) {
        container.innerHTML = `<div class="alert alert-danger shadow-sm">
          <i class="fas fa-exclamation-triangle me-2"></i>
          <strong>Fehler:</strong> Jahresbeiträge konnten nicht aus Supabase geladen werden: ${jbEscHtml(supaErr.message || String(supaErr))}
        </div>`;
      }
    }
  } else {
    if (container) {
      container.innerHTML = `<div class="alert alert-danger shadow-sm">
        <i class="fas fa-exclamation-triangle me-2"></i>
        <strong>Konfigurationsfehler:</strong> Supabase Client ist nicht initialisiert.
      </div>`;
    }
  }
}

// ============================================================


// Invoices aus Rechnungen mit den Beitrags-Header-Einträgen mergen
function jbMergeInvoicesIntoData(invoices) {
  if (!invoices || !Array.isArray(invoices)) return;
  _jbData.forEach(r => {
    const existingInvId = r.invoiceId || r.invoice_id || '';
    
    // 1. Zuerst exakter Match über Rechnungs-ID (sofern nicht storniert)
    let match = null;
    if (existingInvId) {
      match = invoices.find(inv =>
        String(inv.id).trim() === String(existingInvId).trim() &&
        String(inv.status || '').toLowerCase() !== 'storniert'
      );
    }
    
    // 2. Falls keine ID oder storniert/nicht gefunden, Match über PersonNumber, Jahr und Typ (nicht storniert)
    if (!match) {
      match = invoices.find(inv =>
        String(inv.PersonNumber || inv.recipient_id || '').trim() === String(r.PersonNumber).trim() &&
        Number(inv.year) === Number(r.year) &&
        String(inv.type || '').toLowerCase() === 'jahresbeitrag' &&
        String(inv.status || '').toLowerCase() !== 'storniert'
      );
    }
    
    if (match) {
      r.pdf_url = match.pdf_url || '';
      r.mail_status = match.mail_status || 'entwurf';
      r.send_date = match.send_date || null;
      r.total_amount = match.total_amount;
      r.open_amount = match.open_amount;
      r.invoiceId = match.id || '';
      r.invoice_id = match.id || '';
      
      // Falls in Rechnungen (teil-)bezahlt, synchronisieren wir den Status im Frontend
      const mStatus = String(match.status || '').toLowerCase();
      if (mStatus === 'bezahlt' && r.status !== 'bezahlt') {
        r.status = 'bezahlt';
        r.payment_date = match.payment_date;
        r.payment_method = match.payment_method;
        r.document_ref = match.document_ref;
      } else if (mStatus === 'teilbezahlt' && r.status !== 'bezahlt') {
        r.status = 'teilbezahlt';
      }
    } else {
      // Wenn Rechnungen im Speicher geladen sind, aber kein aktiver Match existiert -> sauber entkoppeln!
      if (invoices.length > 0 && existingInvId) {
        r.invoiceId = null;
        r.invoice_id = null;
        r.mail_status = null;
        r.send_date = null;
        r.pdf_url = null;
        r.total_amount = undefined;
        r.open_amount = undefined;
      } else {
        r.invoiceId = existingInvId || null;
        r.invoice_id = existingInvId || null;
      }
    }
  });
}
window.jbMergeInvoicesIntoData = jbMergeInvoicesIntoData;

// ============================================================
// SWITCH TABS
// ============================================================
function jbSwitchTab(tabName) {
  _jbActiveTab = tabName === 'bank' ? 'overview' : tabName;
  renderJahresbeitragView();
}

// ============================================================
// JAHRESAUSWAHL & FOLGEJAHR-TOGGLETIP (POPOVER="HINT")
// ============================================================
function jbWireToggletipAria(root = document) {
  if (!root || typeof root.querySelectorAll !== 'function') return;
  const normalize = (str) => String(str || '').replace(/\s+/g, ' ').trim();
  const getAccessibleName = (el) => {
    const labelledBy = el.getAttribute('aria-labelledby');
    if (labelledBy) {
      const text = labelledBy
        .split(/\s+/)
        .map(id => document.getElementById(id)?.textContent || '')
        .join(' ');
      const norm = normalize(text);
      if (norm) return norm;
    }
    const ariaLabel = normalize(el.getAttribute('aria-label'));
    if (ariaLabel) return ariaLabel;
    const altText = Array.from(el.querySelectorAll('img[alt]')).map(img => img.getAttribute('alt') || '').join(' ');
    const textContent = normalize(`${el.textContent || ''} ${altText}`);
    if (textContent) return textContent;
    return normalize(el.getAttribute('title'));
  };

  root.querySelectorAll('[interestfor]').forEach(trigger => {
    const targetId = trigger.getAttribute('interestfor');
    if (!targetId) return;
    const target = document.getElementById(targetId);
    if (!target || target.getAttribute('popover') !== 'hint') return;

    const hintText = normalize(target.textContent);
    const triggerName = getAccessibleName(trigger);
    if (hintText && triggerName && hintText === triggerName) return;

    if (!target.hasAttribute('role')) {
      target.setAttribute('role', 'tooltip');
    }

    if (!triggerName) {
      if (!trigger.hasAttribute('aria-labelledby')) {
        trigger.setAttribute('aria-labelledby', targetId);
      }
      return;
    }

    const opensOnActivation =
      trigger.getAttribute('popovertarget') === targetId ||
      trigger.getAttribute('commandfor') === targetId;

    if (opensOnActivation) {
      if (!trigger.hasAttribute('aria-expanded')) {
        let isOpen = false;
        try {
          isOpen = target.matches(':popover-open');
        } catch (_) {
          isOpen = target.classList.contains(':popover-open');
        }
        trigger.setAttribute('aria-expanded', String(isOpen));
        trigger.dataset.jbToggletipOwned = '1';
      }
    } else if (!trigger.hasAttribute('aria-describedby')) {
      trigger.setAttribute('aria-describedby', targetId);
    }
  });
}

function jbEnsureYearToggletipSupport() {
  if (window._jbYearToggletipSupportInit) return;
  window._jbYearToggletipSupportInit = true;

  if (!document.getElementById('jb-year-toggletip-styles')) {
    const style = document.createElement('style');
    style.id = 'jb-year-toggletip-styles';
    style.textContent = `
      .jb-year-hint-btn {
        border-top-right-radius: 0.25rem !important;
        border-bottom-right-radius: 0.25rem !important;
      }
      .jb-year-hint-btn[interestfor] {
        --interest-delay-start: 0.2s;
        interest-delay-start: var(--interest-delay-start);
        --interest-delay-end: 0.15s;
        interest-delay-end: var(--interest-delay-end);
      }
      .jb-year-hint-btn:is(:interest-source, .interest-source) {
        background-color: #e2e8f0;
        border-color: #94a3b8;
        color: #0d6efd;
      }
      .jb-year-toggletip[popover] {
        max-width: 320px;
        padding: 0.75rem 0.9rem;
        border: 1px solid #cbd5e1;
        border-radius: 10px;
        background: #ffffff;
        color: #1e293b;
        box-shadow: 0 10px 25px rgba(15, 23, 42, 0.14);
        font-size: 0.82rem;
        line-height: 1.45;
        text-align: left;
        white-space: normal;
      }
      @supports not selector(:popover-open) {
        .jb-year-toggletip[popover]:not(.\\:popover-open) {
          display: none;
        }
      }
      .jb-year-toggletip[popover]:is(:popover-open, .\\:popover-open) {
        display: block;
      }
      @supports (position-area: block-end) {
        .jb-year-toggletip[popover] {
          inset: auto;
          margin: 6px 0 0 0;
          position-area: block-end span-inline-end;
          position-try-fallbacks: flip-block, flip-inline, flip-block flip-inline;
        }
      }
    `;
    document.head.appendChild(style);
  }

  // aria-expanded für skript-verwaltete Toggletip-Trigger zentral via Capture-Listener synchronisieren
  document.addEventListener('toggle', (event) => {
    const target = event.target;
    if (!target || target.nodeType !== 1 || !target.id) return;
    if (target.getAttribute('popover') !== 'hint') return;
    const escapedId = (typeof CSS !== 'undefined' && typeof CSS.escape === 'function')
      ? CSS.escape(target.id)
      : target.id.replace(/["\\]/g, '\\$&');
    const expanded = event.newState === 'open' ? 'true' : 'false';
    document.querySelectorAll(`[data-jb-toggletip-owned="1"][interestfor="${escapedId}"]`).forEach(trigger => {
      trigger.setAttribute('aria-expanded', expanded);
    });
  }, true);

  // Safari-/Fallback-Probe nur wenn natives popover auf HTMLElement existiert (sonst Polyfill-Accessor nicht überschatten)
  if (Object.hasOwn(HTMLElement.prototype, 'popover')) {
    const probe = document.createElement('div');
    probe.popover = 'hint';
    if (probe.popover !== 'hint') {
      document.addEventListener('beforetoggle', (event) => {
        const target = event.target;
        if (!target || target.nodeType !== 1 || !target.id) return;
        const escapedId = (typeof CSS !== 'undefined' && typeof CSS.escape === 'function')
          ? CSS.escape(target.id)
          : target.id.replace(/["\\]/g, '\\$&');
        const toggletip = target.getAttribute('popover') === 'hint'
          && document.querySelector(`[popovertarget="${escapedId}"]`);
        if (event.newState === 'open' && toggletip) {
          target.popover = 'auto';
        }
      }, true);
    }
  }

  // Polyfills bedingt über jsDelivr laden (CSP-konform gemäss _headers)
  if (!Object.hasOwn(HTMLElement.prototype, 'popover')) {
    import('https://cdn.jsdelivr.net/npm/@oddbird/popover-polyfill@latest/dist/popover.min.js').catch(() => {});
  }
  if (!('interestForElement' in HTMLButtonElement.prototype)) {
    import('https://cdn.jsdelivr.net/npm/interestfor@latest/+esm').catch(() => {});
  }
}

function jbBuildYearSelectorHtml({
  selectId,
  popoverId,
  years,
  showPrefixLabel = false,
  selectClass = 'form-select form-select-sm',
  selectStyle = 'width: 96px;'
}) {
  const currentYear = new Date().getFullYear();
  const nextYear = currentYear + 1;
  const list = Array.isArray(years) ? years : [];
  const nextYearOption = `<option value="" disabled>${nextYear} (ab 01.01.${nextYear})</option>`;
  const yearOptions = nextYearOption + list.map(y =>
    `<option value="${y}" ${Number(y) === Number(_jbYear) ? 'selected' : ''}>${y}</option>`
  ).join('');

  const prefixHtml = showPrefixLabel
    ? `<span class="input-group-text bg-light fw-bold text-muted"><i class="fas fa-calendar-alt me-1"></i>Jahr</span>`
    : '';

  return `
    <div class="input-group input-group-sm" style="width: auto;">
      ${prefixHtml}
      <select class="${selectClass}" id="${selectId}" style="${selectStyle}" onchange="jbChangeYear(this.value)" aria-label="Beitragsjahr auswählen">
        ${yearOptions}
      </select>
      <button type="button"
              class="btn btn-outline-secondary jb-year-hint-btn"
              interestfor="${popoverId}"
              popovertarget="${popoverId}"
              popovertargetaction="show"
              aria-label="Hinweis zum Wechsel ins Beitragsjahr ${nextYear}">
        <i class="fas fa-info-circle" aria-hidden="true"></i>
      </button>
      <div id="${popoverId}" popover="hint" class="jb-year-toggletip">
        <div class="fw-semibold text-primary mb-1"><i class="fas fa-calendar-plus me-1" aria-hidden="true"></i>Wechsel ins Beitragsjahr ${nextYear}</div>
        <div>Das neue Beitragsjahr <strong>${nextYear}</strong> wird automatisch ab dem <strong>01.01.${nextYear}</strong> freigeschaltet und vorausgewählt. So starten Stammdaten, SSV-Lizenzen und Gebühren sauber ins neue Jahr. Über die Auswahl kannst du jederzeit in frühere Jahre zurückwechseln.</div>
      </div>
    </div>
  `;
}

window.jbWireToggletipAria = jbWireToggletipAria;
window.jbEnsureYearToggletipSupport = jbEnsureYearToggletipSupport;
window.jbBuildYearSelectorHtml = jbBuildYearSelectorHtml;

// ============================================================
// SCOPED RESPONSIVE & A11Y STYLES (EINMALIG INJIZIERT)
// ============================================================
function ensureJahresbeitragStylesOnce() {
  if (document.getElementById('jahresbeitrag-responsive-styles')) return;
  const style = document.createElement('style');
  style.id = 'jahresbeitrag-responsive-styles';
  style.textContent = `
    /* Container-Kontext für das Modul Jahresbeitrag */
    #view-jahresbeitrag #jahresbeitrag-container {
      container: jb-workspace / inline-size;
    }

    /* Tab-Leiste (Desktop unverändert max-width: 860px) */
    #view-jahresbeitrag #jb-tabs {
      max-width: 860px;
    }

    /* Tastaturbedienbare Sortier-Buttons in Tabellenköpfen */
    #view-jahresbeitrag .jb-sort-btn {
      appearance: none;
      background: transparent;
      border: 0;
      color: inherit;
      font: inherit;
      font-weight: inherit;
      text-transform: inherit;
      letter-spacing: inherit;
      padding: 0;
      margin: 0;
      width: 100%;
      display: inline-flex;
      align-items: center;
      justify-content: flex-start;
      gap: 4px;
      cursor: pointer;
      text-align: left;
    }
    #view-jahresbeitrag th.text-end .jb-sort-btn {
      justify-content: flex-end;
      text-align: right;
    }
    #view-jahresbeitrag th.text-center .jb-sort-btn {
      justify-content: center;
      text-align: center;
    }
    #view-jahresbeitrag .jb-sort-btn:focus-visible,
    #view-jahresbeitrag .jb-tab-btn:focus-visible,
    #view-jahresbeitrag .jb-matrix-sort-head:focus-visible,
    #view-jahresbeitrag .jb-upload-card:focus-visible,
    #view-jahresbeitrag [role="region"][tabindex="0"]:focus-visible,
    #jbModalPositionen [role="region"][tabindex="0"]:focus-visible {
      outline: 2px solid #0d6efd;
      outline-offset: 2px;
      border-radius: 4px;
    }

    /* Saubere Ziffernausrichtung für Beträge (Desktop & Mobil) */
    #view-jahresbeitrag :is(#jbTable .tk-col-gesamt, #jbMatrixTable .font-monospace, #jbGebuehrenTable .tk-col-betrag, #jbLiveTotal),
    #jbModalPositionen #jbModalPositionsTable .tk-col-amount {
      font-variant-numeric: tabular-nums;
    }

    /* Overview-Toolbar (Desktop-Standard #jbSearch 220px) */
    #view-jahresbeitrag .jb-overview-toolbar > :not(button, input, select, a, label) {
      min-width: 0;
    }
    #view-jahresbeitrag #jbSearch {
      width: 220px;
    }

    /* Matrix-Styles (einmalig ausgelagert, Desktop-Optik 1:1 erhalten) */
    #view-jahresbeitrag .jb-matrix-container {
      max-height: calc(100dvh - 410px);
      min-height: 380px;
      overflow: auto;
    }
    #view-jahresbeitrag .jb-matrix-table td {
      padding: 3px 4px !important;
      font-size: 11px !important;
    }
    #view-jahresbeitrag .jb-matrix-table thead th {
      vertical-align: top !important;
      padding-top: 5px !important;
      padding-bottom: 5px !important;
    }
    #view-jahresbeitrag .jb-matrix-table th.tk-col-sticky-left,
    #view-jahresbeitrag .jb-matrix-table td.tk-col-sticky-left {
      position: sticky;
      left: 0;
      z-index: 6;
      width: 28px !important;
      min-width: 28px !important;
      max-width: 28px !important;
      padding: 2px !important;
      background-color: #ffffff;
    }
    #view-jahresbeitrag .jb-matrix-table tr:hover td.tk-col-sticky-left {
      background-color: #f8fafc;
    }
    #view-jahresbeitrag .jb-matrix-table th.tk-col-sticky-name,
    #view-jahresbeitrag .jb-matrix-table td.tk-col-sticky-name {
      position: sticky;
      left: 28px;
      z-index: 6;
      width: 130px;
      min-width: 95px;
      background-color: #ffffff;
      box-shadow: 2px 0 4px rgba(0,0,0,0.04);
    }
    #view-jahresbeitrag .jb-matrix-table tr:hover td.tk-col-sticky-name {
      background-color: #f8fafc;
    }
    #view-jahresbeitrag .jb-matrix-table thead th.tk-col-sticky-left,
    #view-jahresbeitrag .jb-matrix-table thead th.tk-col-sticky-name {
      background-color: #f8fafc !important;
      z-index: 15 !important;
    }
    #view-jahresbeitrag .jb-matrix-table tfoot td.tk-col-sticky-left,
    #view-jahresbeitrag .jb-matrix-table tfoot td.tk-col-sticky-name {
      background-color: #f1f5f9 !important;
      z-index: 15 !important;
    }
    #view-jahresbeitrag .jb-matrix-row-deselected {
      opacity: 0.45 !important;
      background-color: #f8fafc !important;
    }
    #view-jahresbeitrag .jb-matrix-row-deselected td {
      color: #94a3b8 !important;
    }

    /* Schnellerfassung-Layout (Desktop >= 1200px mit 100dvh) */
    #view-jahresbeitrag .jb-entry-shell {
      min-height: calc(100dvh - 215px);
    }
    #view-jahresbeitrag .jb-entry-sidebar {
      height: calc(100dvh - 225px);
      min-height: 520px;
      position: sticky;
      top: 10px;
    }
    #view-jahresbeitrag .jb-entry-workspace {
      min-height: calc(100dvh - 225px);
    }
    #view-jahresbeitrag .jb-entry-summary-col {
      position: sticky;
      top: 10px;
      height: calc(100dvh - 235px);
      min-height: 480px;
    }
    #view-jahresbeitrag .jb-entry-positions-list {
      max-height: calc(100dvh - 430px);
    }
    #view-jahresbeitrag .jb-entry-form-col {
      max-height: calc(100dvh - 235px);
      min-height: 480px;
    }
    #view-jahresbeitrag .jb-extra-konto-group {
      width: 155px;
    }

    /* Excel-Import Karten & Vorschau */
    #view-jahresbeitrag .jb-upload-card {
      border: 2px dashed #ccc;
      transition: border-color 0.15s ease, background-color 0.15s ease;
    }
    #view-jahresbeitrag .jb-import-preview-wrap {
      max-height: min(400px, 50dvh);
      overflow: auto;
    }

    /* Gebühren-Modal Live-Vorschau & Drag-Handle */
    #jbModalGebuehrEdit .jb-geb-preview-input {
      font-size: 11px;
    }
    #jbModalGebuehrEdit .jb-geb-preview-konto {
      background-color: #e9ecef;
      font-size: 10px;
    }
    #jbModalGebuehrEdit .tk-drag-handle {
      touch-action: none;
      cursor: grab;
    }

    /* Modale: dynamische Höhe, Tastatur-Scroll-Padding & Safe Area */
    #jbModalZahlung .modal-dialog,
    #jbModalZahlung .modal-content,
    #jbModalPositionen .modal-dialog,
    #jbModalPositionen .modal-content,
    #jbModalGebuehrEdit .modal-dialog,
    #jbModalGebuehrEdit .modal-content {
      max-height: calc(100dvh - 1rem);
    }
    #jbModalZahlung .modal-body,
    #jbModalPositionen .modal-body,
    #jbModalGebuehrEdit .modal-body {
      scroll-padding-bottom: 5rem;
      overscroll-behavior-y: contain;
    }
    #jbModalZahlung .modal-footer,
    #jbModalPositionen .modal-footer,
    #jbModalGebuehrEdit .modal-footer {
      flex-wrap: wrap;
      gap: 0.5rem;
      padding-bottom: max(0.75rem, env(safe-area-inset-bottom, 0px)) !important;
    }

    /* WCAG 2.2 AA (SC 2.5.8): Mindestzielgrösse >= 24px (28px) */
    #view-jahresbeitrag .btn-xs,
    #jbModalPositionen .btn-xs,
    #jbModalGebuehrEdit .btn-xs {
      min-height: 28px;
      min-width: 28px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
    }

    /* Hover ausschliesslich für Geräte mit echtem Hover */
    @media (hover: hover) and (pointer: fine) {
      #view-jahresbeitrag .jb-sort-btn:hover,
      #view-jahresbeitrag .jb-matrix-sort-head:hover {
        color: #0d6efd;
      }
      #view-jahresbeitrag .jb-upload-card:hover {
        border-color: #0d6efd;
        background-color: #f8fafc;
      }
    }

    /* Tablet / iPad & schmale Viewports (< 1200px) */
    @media (max-width: 1199.98px) {
      #view-jahresbeitrag #jb-tabs {
        max-width: 100%;
        flex-wrap: nowrap;
        overflow-x: auto;
        overflow-y: hidden;
        scroll-snap-type: inline proximity;
        scrollbar-width: none;
        gap: 4px;
      }
      #view-jahresbeitrag #jb-tabs::-webkit-scrollbar {
        display: none;
      }
      #view-jahresbeitrag #jb-tabs .jb-tab-btn {
        flex: 0 0 auto;
        white-space: nowrap;
        scroll-snap-align: start;
      }
      #view-jahresbeitrag .jb-overview-actions {
        margin-left: 0 !important;
        width: 100%;
      }
      #view-jahresbeitrag #jbSearch {
        flex: 1 1 200px;
        width: 100%;
        max-width: 100%;
      }
      #view-jahresbeitrag #jbOverviewCategoryDropdownContainer,
      #view-jahresbeitrag #jbOverviewStatusDropdownContainer {
        flex: 1 1 170px;
      }
      #view-jahresbeitrag #jbOverviewCategoryDropdownBtn,
      #view-jahresbeitrag #jbOverviewStatusDropdownBtn {
        width: 100%;
        max-width: 100% !important;
      }
      #view-jahresbeitrag #jbTable {
        min-width: 820px;
      }
      #jbModalPositionen #jbModalPositionsTable {
        min-width: 560px;
      }
      #view-jahresbeitrag #jbGebuehrenTable {
        min-width: 980px;
      }
      #view-jahresbeitrag #jbImportPreviewTable {
        min-width: 540px;
      }
      #view-jahresbeitrag .jb-matrix-container {
        max-height: min(65dvh, 620px);
        min-height: 300px;
      }
      #view-jahresbeitrag .jb-entry-shell {
        min-height: auto;
      }
      #view-jahresbeitrag .jb-entry-sidebar {
        position: static;
        height: auto;
        min-height: 0;
        flex: 0 0 100%;
        max-width: 100%;
        border-right: 0 !important;
        border-bottom: 1px solid #dee2e6;
        border-radius: 0.375rem 0.375rem 0 0 !important;
      }
      #view-jahresbeitrag #jbEntryMemberList {
        max-height: min(300px, 38dvh);
      }
      #view-jahresbeitrag .jb-entry-workspace,
      #view-jahresbeitrag .jb-entry-summary-col,
      #view-jahresbeitrag .jb-entry-form-col {
        position: static;
        height: auto;
        max-height: none;
        min-height: 0;
        flex: 0 0 100%;
        max-width: 100%;
        overflow: visible !important;
      }
      #view-jahresbeitrag .jb-entry-positions-list {
        max-height: min(260px, 34dvh);
      }
    }

    /* Container-Query für effektive Inhaltsbreite < 840px */
    @container jb-workspace (inline-size < 840px) {
      #view-jahresbeitrag #jb-tabs {
        max-width: 100%;
        flex-wrap: nowrap;
        overflow-x: auto;
        overflow-y: hidden;
        scroll-snap-type: inline proximity;
        scrollbar-width: none;
        gap: 4px;
      }
      #view-jahresbeitrag #jb-tabs::-webkit-scrollbar {
        display: none;
      }
      #view-jahresbeitrag #jb-tabs .jb-tab-btn {
        flex: 0 0 auto;
        white-space: nowrap;
        scroll-snap-align: start;
      }
      #view-jahresbeitrag .jb-overview-actions {
        margin-left: 0 !important;
        width: 100%;
      }
      #view-jahresbeitrag #jbSearch {
        flex: 1 1 200px;
        width: 100%;
        max-width: 100%;
      }
      #view-jahresbeitrag #jbOverviewCategoryDropdownContainer,
      #view-jahresbeitrag #jbOverviewStatusDropdownContainer {
        flex: 1 1 170px;
      }
      #view-jahresbeitrag #jbOverviewCategoryDropdownBtn,
      #view-jahresbeitrag #jbOverviewStatusDropdownBtn {
        width: 100%;
        max-width: 100% !important;
      }
      #view-jahresbeitrag .jb-matrix-container {
        max-height: min(65dvh, 620px);
        min-height: 300px;
      }
      #view-jahresbeitrag .jb-entry-shell {
        min-height: auto;
      }
      #view-jahresbeitrag .jb-entry-sidebar {
        position: static;
        height: auto;
        min-height: 0;
        flex: 0 0 100%;
        max-width: 100%;
        border-right: 0 !important;
        border-bottom: 1px solid #dee2e6;
        border-radius: 0.375rem 0.375rem 0 0 !important;
      }
      #view-jahresbeitrag #jbEntryMemberList {
        max-height: min(300px, 38dvh);
      }
      #view-jahresbeitrag .jb-entry-workspace,
      #view-jahresbeitrag .jb-entry-summary-col,
      #view-jahresbeitrag .jb-entry-form-col {
        position: static;
        height: auto;
        max-height: none;
        min-height: 0;
        flex: 0 0 100%;
        max-width: 100%;
        overflow: visible !important;
      }
      #view-jahresbeitrag .jb-entry-positions-list {
        max-height: min(260px, 34dvh);
      }
    }

    /* Variable Zusatzpositionen auf schmalen Bildschirmen/Containern */
    @media (max-width: 767.98px) {
      #view-jahresbeitrag .jb-extra-row .row {
        flex-wrap: wrap;
      }
      #view-jahresbeitrag .jb-extra-amount-col {
        flex: 1 1 130px;
        width: auto;
      }
      #view-jahresbeitrag .jb-extra-konto-col {
        flex: 1 1 160px;
        width: auto;
      }
      #view-jahresbeitrag .jb-extra-konto-group {
        width: 100%;
      }
    }
    @container jb-workspace (inline-size < 640px) {
      #view-jahresbeitrag .jb-extra-row .row {
        flex-wrap: wrap;
      }
      #view-jahresbeitrag .jb-extra-amount-col {
        flex: 1 1 130px;
        width: auto;
      }
      #view-jahresbeitrag .jb-extra-konto-col {
        flex: 1 1 160px;
        width: auto;
      }
      #view-jahresbeitrag .jb-extra-konto-group {
        width: 100%;
      }
    }

    /* iPhone Sticky-Spalten-Budget (<= 140px gesamt, >= 220px Scrollfläche rechts) */
    @media (max-width: 575.98px) {
      #view-jahresbeitrag .jb-matrix-table th.tk-col-sticky-name,
      #view-jahresbeitrag .jb-matrix-table td.tk-col-sticky-name {
        width: 112px;
        min-width: 100px;
        max-width: 112px;
      }
    }

    /* Projekt-Touch-Standard (44×44 px & 16 px Auto-Zoom-Schutz unter pointer: coarse) */
    @media (pointer: coarse) {
      #view-jahresbeitrag :is(input:not([type="checkbox"]):not([type="radio"]), select, textarea),
      #jbModalZahlung :is(input:not([type="checkbox"]):not([type="radio"]), select, textarea),
      #jbModalPositionen :is(input:not([type="checkbox"]):not([type="radio"]), select, textarea),
      #jbModalGebuehrEdit :is(input:not([type="checkbox"]):not([type="radio"]), select, textarea) {
        font-size: max(16px, 1rem) !important;
        min-height: 44px;
      }
      #view-jahresbeitrag :is(.jb-tab-btn, button, .btn, a.btn, .jb-sort-btn, .btn-close),
      #jbModalZahlung :is(button, .btn, a.btn, .btn-close),
      #jbModalPositionen :is(button, .btn, a.btn, .btn-close),
      #jbModalGebuehrEdit :is(button, .btn, a.btn, .btn-close) {
        min-height: 44px;
        min-width: 44px;
      }
      #view-jahresbeitrag :is(.dropdown-menu .form-check-label, .form-check-label.jb-touch-label),
      #jbModalZahlung .form-check-label,
      #jbModalGebuehrEdit .form-check-label {
        min-height: 44px;
        display: inline-flex;
        align-items: center;
      }
      #view-jahresbeitrag #jbMatrixTable .tk-col-sticky-name a {
        min-height: 44px;
        display: inline-flex;
        align-items: center;
      }
    }

    /* Druckansicht Beitragsmatrix (A4 Querformat) */
    @media print {
      @page {
        size: landscape;
        margin: 8mm;
      }
      body {
        background: white !important;
        color: black !important;
        font-size: 9pt !important;
      }
      #view-jahresbeitrag #jb-tabs,
      #jahresbeitrag-container > div:first-child,
      #view-jahresbeitrag .d-print-none,
      .navbar,
      header,
      footer {
        display: none !important;
      }
      #view-jahresbeitrag .jb-matrix-root {
        padding: 0 !important;
        box-shadow: none !important;
        border: 0 !important;
      }
      #view-jahresbeitrag .jb-matrix-container {
        max-height: none !important;
        overflow: visible !important;
        border: 0 !important;
        box-shadow: none !important;
      }
      #view-jahresbeitrag .jb-matrix-table {
        width: 100% !important;
        font-size: 8.5pt !important;
      }
      #view-jahresbeitrag .jb-matrix-table th,
      #view-jahresbeitrag .jb-matrix-table td {
        padding: 2px 4px !important;
        border-color: #cbd5e1 !important;
      }
      #view-jahresbeitrag .jb-matrix-table th.tk-col-sticky-left,
      #view-jahresbeitrag .jb-matrix-table td.tk-col-sticky-left,
      #view-jahresbeitrag .jb-matrix-table th.tk-col-sticky-name,
      #view-jahresbeitrag .jb-matrix-table td.tk-col-sticky-name {
        position: static !important;
        box-shadow: none !important;
      }
      #view-jahresbeitrag .jb-matrix-row-deselected {
        display: none !important; /* Abgewählte Schützen im Ausdruck standardmässig ausblenden */
      }
    }
  `;
  document.head.appendChild(style);
}
window.ensureJahresbeitragStylesOnce = ensureJahresbeitragStylesOnce;

// ============================================================
// RENDER GENERAL VIEW
// ============================================================
function renderJahresbeitragView() {
  ensureJahresbeitragStylesOnce();
  const years = [];
  const currentYear = new Date().getFullYear();
  for (let y = currentYear; y >= currentYear - 4; y--) years.push(y);

  const canEdit = typeof hasWriteAccess === 'function' ? hasWriteAccess('jahresbeitrag') : (typeof userHasRole === 'function' ? userHasRole('admin') : false);

  // Tab Navigation Controls
  const tabControlHTML = `
    <div id="jb-tabs" class="jb-tab-bar d-flex bg-white p-1 rounded shadow-sm mb-4 border" role="tablist" aria-label="Jahresbeitrag-Ansichten">
      <button type="button" role="tab" aria-selected="${_jbActiveTab === 'overview' ? 'true' : 'false'}" class="btn jb-tab-btn flex-fill py-2 text-center rounded border-0 transition fw-semibold ${_jbActiveTab === 'overview' ? 'btn-primary text-white' : 'text-muted bg-transparent'}" onclick="jbSwitchTab('overview')">
        <i class="fas fa-list-ul me-2" aria-hidden="true"></i> Beitrags-Übersicht
      </button>
      <button type="button" role="tab" aria-selected="${_jbActiveTab === 'matrix' ? 'true' : 'false'}" class="btn jb-tab-btn flex-fill py-2 text-center rounded border-0 transition fw-semibold ${_jbActiveTab === 'matrix' ? 'btn-primary text-white' : 'text-muted bg-transparent'}" onclick="jbSwitchTab('matrix')">
        <i class="fas fa-table-cells me-2" aria-hidden="true"></i> Beitragsmatrix
      </button>
      <button type="button" role="tab" aria-selected="${_jbActiveTab === 'entry' ? 'true' : 'false'}" class="btn jb-tab-btn flex-fill py-2 text-center rounded border-0 transition fw-semibold ${_jbActiveTab === 'entry' ? 'btn-primary text-white' : 'text-muted bg-transparent'}" onclick="jbSwitchTab('entry')">
        <i class="fas fa-bolt me-2" aria-hidden="true"></i> Schnellerfassung
      </button>
      <button type="button" role="tab" aria-selected="${_jbActiveTab === 'import' ? 'true' : 'false'}" class="btn jb-tab-btn flex-fill py-2 text-center rounded border-0 transition fw-semibold ${_jbActiveTab === 'import' ? 'btn-primary text-white' : 'text-muted bg-transparent'}" onclick="jbSwitchTab('import')">
        <i class="fas fa-file-excel me-2" aria-hidden="true"></i> Excel-Import
      </button>
      ${canEdit ? `
      <button type="button" role="tab" aria-selected="${_jbActiveTab === 'config' ? 'true' : 'false'}" class="btn jb-tab-btn flex-fill py-2 text-center rounded border-0 transition fw-semibold ${_jbActiveTab === 'config' ? 'btn-primary text-white' : 'text-muted bg-transparent'}" onclick="jbSwitchTab('config')">
        <i class="fas fa-cog me-2" aria-hidden="true"></i> Gebühren
      </button>` : ''}
    </div>
  `;

  let contentHTML = '';
  
  if (_jbActiveTab === 'overview') {
    contentHTML = renderOverviewTab(canEdit, years);
  } else if (_jbActiveTab === 'matrix') {
    contentHTML = typeof renderMatrixTab === 'function' ? renderMatrixTab(canEdit, years) : '<div class="alert alert-info">Lade Beitragsmatrix…</div>';
  } else if (_jbActiveTab === 'entry') {
    contentHTML = renderSchnellerfassungTab();
  } else if (_jbActiveTab === 'import') {
    contentHTML = renderExcelImportTab();
  } else if (_jbActiveTab === 'config') {
    contentHTML = typeof renderGebuehrenConfigTab === 'function' ? renderGebuehrenConfigTab() : '<div class="alert alert-info">Lade Gebührenmodul…</div>';
  }

  const jbContainer = document.getElementById('jahresbeitrag-container');
  jbContainer.innerHTML = tabControlHTML + contentHTML;
  const tablistEl = document.getElementById('jb-tabs');
  if (tablistEl && tablistEl.scrollWidth > tablistEl.clientWidth) {
    const activeTabBtn = tablistEl.querySelector('[role="tab"][aria-selected="true"]');
    if (activeTabBtn) {
      tablistEl.scrollTo({ left: Math.max(0, activeTabBtn.offsetLeft - 12), behavior: 'auto' });
    }
  }
  jbWireToggletipAria(jbContainer);
  jbEnsureYearToggletipSupport();

  if (_jbActiveTab === 'overview') {
    if (typeof jbOverviewUpdateCategoryDropdownUI === 'function') jbOverviewUpdateCategoryDropdownUI();
    if (typeof jbOverviewUpdateStatusDropdownUI === 'function') jbOverviewUpdateStatusDropdownUI();
    if (typeof jbFilter === 'function') {
      jbFilter();
    } else {
      jbRenderRows(_jbData);
    }
  } else if (_jbActiveTab === 'matrix') {
    if (typeof jbInitMatrixTab === 'function') jbInitMatrixTab();
  } else if (_jbActiveTab === 'entry') {
    jbRenderEntryList();
    jbAddScrollSupport();
    if (_jbSelectedMemberPN && typeof jbEntrySelectMember === 'function') {
      jbEntrySelectMember(_jbSelectedMemberPN);
      setTimeout(() => {
        if (typeof jbScrollToActiveMember === 'function') {
          jbScrollToActiveMember();
        }
      }, 150);
    }
  } else if (_jbActiveTab === 'config') {
    if (typeof jbInitGebuehrenConfig === 'function') jbInitGebuehrenConfig();
  }
}

function jbChangeYear(year) {
  const parsedYear = Number(year);
  if (!Number.isFinite(parsedYear) || parsedYear < 2000) return;
  _jbYear = parsedYear;
  
  if (_jbAllBeitraege) {
    _jbData = _jbAllBeitraege.filter(h => Number(h.year) === Number(_jbYear));
  }

  if (typeof jbMergeInvoicesIntoData === 'function') {
    jbMergeInvoicesIntoData(window._jbAllInvoices || window._invoices || []);
  }
  
  if (_jbAllParticipations) {
    _jbParticipationsCache = {};
    _jbAllParticipations.forEach(p => {
      if (Number(p.year) === Number(_jbYear)) {
        const pn = String(p.PersonNumber).trim();
        if (!_jbParticipationsCache[pn]) _jbParticipationsCache[pn] = [];
        _jbParticipationsCache[pn].push(p);
      }
    });
  }

  if (_jbAllPositions) {
    _jbPositionsCache = {};
    _jbAllPositions.forEach(p => {
      if (Number(p.year) === Number(_jbYear)) {
        const hid = String(p.headerid).trim();
        if (!_jbPositionsCache[hid]) _jbPositionsCache[hid] = [];
        _jbPositionsCache[hid].push(p);
      }
    });
  }

  // Sortierungen anwenden
  jbApplyTableSorting();
  jbApplySidebarSorting();
  
  renderJahresbeitragView();
}

// Synchronisiert lokale Änderungen sofort in die Caches aller Tabs
window.jbSyncMemberToCache = function(pn, settings) {
  pn = String(pn).trim();
  const m = (_jbMemberMap && _jbMemberMap[pn]) || (_jbMembers || []).find(x => String(x.PersonNumber).trim() === pn);
  if (!m) return;

  if (typeof jbCalculateLiveTotal !== 'function') return;
  const calc = jbCalculateLiveTotal(m, settings);

  // 1. Header in _jbData & _jbAllBeitraege updaten
  let header = (_jbData || []).find(x => String(x.PersonNumber).trim() === pn);
  if (header) {
    header.Gesamt = calc.total;
  }
  if (_jbAllBeitraege) {
    const allHeader = _jbAllBeitraege.find(x => String(x.PersonNumber).trim() === pn && Number(x.year) === Number(_jbYear));
    if (allHeader) allHeader.Gesamt = calc.total;
  }

  // 2. Positions-Cache & _jbAllPositions updaten
  const hid = (header && header.id) ? String(header.id).trim() : `CH-${_jbYear}-${pn}`;
  const mappedPos = calc.positions.map((p, idx) => ({
    id: `${hid}-${idx + 1}`,
    headerid: hid,
    header_id: hid,
    PersonNumber: pn,
    person_number: pn,
    year: Number(_jbYear),
    position_nr: idx + 1,
    beschreibung: p.name,
    name: p.name,
    betrag: p.betrag,
    typ: p.typ,
    source_field: p.key || '',
    sourcefield: p.key || '',
    key: p.key || '',
    konto: p.konto || (typeof window.jbResolveAccountForPosition === 'function' ? window.jbResolveAccountForPosition(p.key, p.name) : '')
  }));
  if (_jbPositionsCache) {
    _jbPositionsCache[hid] = mappedPos;
    _jbPositionsCache[`${_jbYear}-${pn}`] = mappedPos;
    _jbPositionsCache[pn] = mappedPos;
  }
  if (Array.isArray(window._jbAllPositions)) {
    window._jbAllPositions = window._jbAllPositions.filter(p =>
      !(String(p.headerid || p.header_id || '').trim() === hid ||
        (String(p.PersonNumber || p.person_number || '').trim() === pn && Number(p.year) === Number(_jbYear)))
    );
    window._jbAllPositions.push(...mappedPos);
    _jbAllPositions = window._jbAllPositions;
  }
};
