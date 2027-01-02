// =====================================================================
// MODUL: BUCHHALTUNG & KMU-FINANZBERICHTE - CORE
// =====================================================================

// Globale State-Variablen für Buchhaltung
window._bhJournal = [];
window._bhYearClosings = [];
window._bhBankStatements = [];
window._bhBankLedgerMeta = {};
window._bhBankStatementsSupported = true;
try {
  const cachedKonten = localStorage.getItem('bh_kontenrahmen');
  window._bhKontenrahmen = cachedKonten ? JSON.parse(cachedKonten) : [];
} catch(_) {
  window._bhKontenrahmen = [];
}
window._bhBudget = [];
window._bhYear = new Date().getFullYear();
window._bhActiveTab = 'berichte'; // 'berichte' | 'journal' | 'konten'

// Vorgeschlagene Standard-Zuteilungsquoten (Backend-Fallback)
window._bhDefaultAllocations = [
  { key: 'vermietung_entschaedigung_4011', bereich: 'vermietung', label: 'Vermietungsentschädigung (Künzlis)', konten: '4011', quote_percent: 100.00, beschreibung: 'Direkte Entschädigung für Wohnungs-/Schlüsselübergabe und Abnahme (100% direkt)', sort_order: 10 },
  { key: 'vermietung_reinigung_4010', bereich: 'vermietung', label: 'Reinigung & Verbrauch (Vermietungsanteil)', konten: '4010,4002', quote_percent: 70.00, beschreibung: 'Anteil der vermietungsbedingten Reinigung und Verbrauchsmaterial', sort_order: 20 },
  { key: 'vermietung_energie_6400', bereich: 'vermietung', label: 'Energie & Wasser (Vermietungsanteil)', konten: '6400', quote_percent: 30.00, beschreibung: 'Strom- und Wasserverbrauch für Ganztages-Vermietungsanlässe (Heizung, Küche)', sort_order: 30 },
  { key: 'vermietung_unterhalt_6000', bereich: 'vermietung', label: 'Gebäudeunterhalt (Gemeinkostenanteil)', konten: '6000,6010', quote_percent: 10.00, beschreibung: 'Laufender Schützenstuben-Unterhalt (ohne vereinsbezogene Grossinvestitionen)', sort_order: 40 },
  { key: 'vermietung_versicherung_6301', bereich: 'vermietung', label: 'Sach- & Haftpflichtversicherung', konten: '6301,6302', quote_percent: 10.00, beschreibung: 'Zugeordneter Versicherungsanteil für externe Raumnutzung', sort_order: 50 },
  { key: 'wirtschaft_reinigung_4010', bereich: 'wirtschaft', label: 'Reinigung Wirtschaft (Stubenbetrieb)', konten: '4010,4002', quote_percent: 30.00, beschreibung: 'Reinigungsanteil für den laufenden Schiess- und Festwirtschaftsbetrieb', sort_order: 60 },
  { key: 'wirtschaft_anlaesse_abzug', bereich: 'wirtschaft', label: 'Pauschalabzug Vereinsanlässe vom Wareneinsatz', konten: '4000,4001', quote_percent: 15.00, beschreibung: 'Pauschale Auslagerung von Getränken/Lebensmitteln für GV, Putztag, Endschiessen', sort_order: 70 }
];

window._bhCostAllocations = [];
try {
  const cachedAlloc = localStorage.getItem('bh_cost_allocations');
  window._bhCostAllocations = cachedAlloc ? JSON.parse(cachedAlloc) : JSON.parse(JSON.stringify(window._bhDefaultAllocations));
} catch(_) {
  window._bhCostAllocations = JSON.parse(JSON.stringify(window._bhDefaultAllocations));
}

window._bhActiveMembersCount = 53; // Fallback basierend auf aktiven Schützen

window.bhGetAllocationQuote = function(key, defaultVal = 0) {
  if (!window._bhCostAllocations || !window._bhCostAllocations.length) {
    const def = (window._bhDefaultAllocations || []).find(d => d.key === key);
    return def ? Number(def.quote_percent) : defaultVal;
  }
  const item = window._bhCostAllocations.find(a => a.key === key);
  if (item && item.quote_percent !== undefined && item.quote_percent !== null) {
    return Number(item.quote_percent);
  }
  const def = (window._bhDefaultAllocations || []).find(d => d.key === key);
  return def ? Number(def.quote_percent) : defaultVal;
};

window.bhCanWrite = window.bhCanWrite || function() {
  return typeof window.hasWriteAccess === 'function' ? Boolean(window.hasWriteAccess('buchhaltung')) : false;
};

window.bhIsAdmin = window.bhIsAdmin || function() {
  if (typeof window.Perms?.has === 'function' && window.Perms.has('*')) return true;
  if (typeof window.userHasRole === 'function' && window.userHasRole('admin')) return true;
  if (window.currentUserRole === 'admin') return true;
  return false;
};

window.bhAlert = window.bhAlert || async function(title, message, type = 'info') {
  if (message === undefined) {
    message = title;
    title = type === 'danger' ? 'Fehler' : (type === 'warning' ? 'Hinweis' : 'Information');
  }
  const safeHtml = String(message || '').replace(/\n/g, '<br>');
  if (window.UIConfirmKit && typeof window.UIConfirmKit.alert === 'function') {
    return await window.UIConfirmKit.alert({ title, message: safeHtml, type });
  }
  if (type === 'danger' && typeof window.showError === 'function') {
    window.showError(String(message || ''));
  } else if (typeof window.showToast === 'function') {
    window.showToast(String(message || ''), type === 'danger' ? 'error' : type);
  }
};

window.bhConfirm = window.bhConfirm || async function(title, message, options = {}) {
  const safeHtml = String(message || '').replace(/\n/g, '<br>');
  if (window.UIConfirmKit && typeof window.UIConfirmKit.confirm === 'function') {
    return await window.UIConfirmKit.confirm({
      title: title || 'Bestätigung erforderlich',
      message: safeHtml,
      type: options.type || 'primary',
      confirmText: options.confirmText || 'Bestätigen',
      cancelText: options.cancelText || 'Abbrechen',
      focusCancel: Boolean(options.focusCancel)
    });
  }
  return false;
};

window.bhEscHtml = window.bhEscHtml || function(str) {
  if (typeof window.escapeHtml === 'function') return window.escapeHtml(str);
  return String(str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#039;');
};

window.bhEscJs = window.bhEscJs || function(str) {
  if (typeof window.escapeJs === 'function') return window.escapeJs(str);
  return String(str || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/"/g, '\\"').replace(/\n/g, '\\n').replace(/\r/g, '\\r');
};

window.bhFmtDate = window.bhFmtDate || function(val) {
  if (!val) return '–';
  if (window.UIFormatKit && typeof window.UIFormatKit.formatDate === 'function') {
    return window.UIFormatKit.formatDate(val, { fallback: '–' });
  }
  return typeof window.isoToDisplay === 'function' ? (window.isoToDisplay(val) || '–') : String(val);
};

window.bhSetAllocationQuote = function(key, percent) {
  if (!window.bhCanWrite()) return;
  const num = Math.max(0, Math.min(100, Math.round((parseFloat(percent) || 0) * 10) / 10));
  let found = window._bhCostAllocations.find(a => a.key === key);
  if (found) {
    found.quote_percent = num;
  } else {
    const def = (window._bhDefaultAllocations || []).find(d => d.key === key);
    if (def) {
      window._bhCostAllocations.push({ ...def, quote_percent: num });
    }
  }
  try {
    localStorage.setItem('bh_cost_allocations', JSON.stringify(window._bhCostAllocations));
  } catch(_) {}
};

window.bhSaveCostAllocations = async function(btnOrSelector) {
  if (!window.bhCanWrite()) {
    await window.bhAlert('Keine Berechtigung', 'Du hast keine Schreibberechtigung für die Buchhaltung.', 'warning');
    return false;
  }
  const supa = getBuchhaltungSupabaseClient();
  if (!supa) {
    await window.bhAlert('Verbindungsfehler', 'Supabase-Verbindung nicht verfügbar.', 'danger');
    return false;
  }
  const btn = btnOrSelector || (typeof event !== 'undefined' && event?.currentTarget instanceof HTMLElement ? event.currentTarget : null);
  const runSave = async () => {
    try {
      const updates = window._bhCostAllocations.map(a => ({
        key: a.key,
        bereich: a.bereich,
        label: a.label,
        konten: a.konten,
        quote_percent: Number(a.quote_percent),
        beschreibung: a.beschreibung || '',
        updated_at: new Date().toISOString()
      }));
      const { error } = await supa.from('accounting_cost_allocations').upsert(updates, { onConflict: 'key' });
      if (error) throw error;
      try {
        localStorage.setItem('bh_cost_allocations', JSON.stringify(window._bhCostAllocations));
      } catch(_) {}
      if (typeof showToast === 'function') {
        showToast('Zuteilungsquoten erfolgreich in der Datenbank gespeichert!', 'success');
      } else {
        await window.bhAlert('Gespeichert', 'Zuteilungsquoten erfolgreich in der Datenbank gespeichert!', 'success');
      }
      return true;
    } catch (err) {
      console.error('Fehler beim Speichern der Zuteilungsquoten:', err);
      await window.bhAlert('Fehler beim Speichern', 'Fehler beim Speichern der Quoten: ' + (err.message || err), 'danger');
      return false;
    }
  };
  if (btn && window.UIButtonKit && typeof window.UIButtonKit.withLoading === 'function') {
    return await window.UIButtonKit.withLoading(btn, runSave);
  }
  return await runSave();
};

window.bhResetCostAllocations = function() {
  if (!window.bhCanWrite()) return;
  window._bhCostAllocations = JSON.parse(JSON.stringify(window._bhDefaultAllocations));
  try {
    localStorage.setItem('bh_cost_allocations', JSON.stringify(window._bhCostAllocations));
  } catch(_) {}
  if (typeof renderTabCockpit === 'function') {
    const c = document.getElementById('bh-tab-content-container');
    if (c && window._bhActiveTab === 'cockpit') renderTabCockpit(c);
  }
};

// Sortier-Zustände
window._bhJournalSortCol = 'id';
window._bhJournalSortAsc = false;
window._bhKontenSortCol = 'konto';
window._bhKontenSortAsc = true;

// Pro Memoria Gewehre Zähler
window._bhProMemoriaGewehreCount = 0;

// Währungsabhängige Dezimalstellen nach ISO 4217 (0 / 2 / 3)
window.bhGetCurrencyDecimals = function(currency) {
  const ccy = String(currency || 'CHF').trim().toUpperCase();
  if (['BHD', 'IQD', 'JOD', 'KWD', 'LYD', 'OMR', 'TND'].includes(ccy)) return 3;
  if (['BIF', 'CLP', 'DJF', 'GNF', 'ISK', 'JPY', 'KMF', 'KRW', 'PYG', 'RWF', 'UGX', 'VND', 'VUV', 'XAF', 'XOF', 'XPF'].includes(ccy)) return 0;
  return 2;
};

// Währungsformatierungs-Hilfsfunktion (delegiert zentral an UIFormatKit)
window.fmtChf = function(val, currency = 'CHF') {
  const ccy = String(currency || 'CHF').trim().toUpperCase() || 'CHF';
  const decimals = window.bhGetCurrencyDecimals ? window.bhGetCurrencyDecimals(ccy) : 2;
  if (window.UIFormatKit && typeof window.UIFormatKit.formatCurrency === 'function') {
    return window.UIFormatKit.formatCurrency(val, { fallback: `${ccy} ${(0).toFixed(decimals)}`, currency: ccy, decimals });
  }
  const num = Number(val || 0);
  const fixed = Math.abs(num).toFixed(decimals).split('.');
  fixed[0] = fixed[0].replace(/\B(?=(\d{3})+(?!\d))/g, "'");
  return (num < 0 ? `- ${ccy} ` : `${ccy} `) + fixed.join('.');
};

// CSS dynamisch für Buchhaltung injizieren
if (!document.getElementById('buchhaltung-module-styles')) {
  const style = document.createElement('style');
  style.id = 'buchhaltung-module-styles';
  style.textContent = `
    .bh-metric-card {
      background: white;
      border-radius: 12px;
      padding: 20px;
      border-left: 5px solid var(--primary);
      transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1);
    }
    .bh-metric-card:hover {
      transform: translateY(-2px);
      box-shadow: 0 8px 20px rgba(0,0,0,0.06);
    }
    .bh-metric-card.success { border-left-color: #198754; }
    .bh-metric-card.danger { border-left-color: #dc3545; }
    .bh-metric-card.info { border-left-color: #0dcaf0; }
    
    .bh-tab-btn {
      border: none;
      background: transparent;
      color: #6c757d;
      padding: 10px 16px;
      font-weight: 600;
      font-size: 14px;
      border-bottom: 3px solid transparent;
      transition: all 0.2s ease;
    }
    .bh-tab-btn:hover {
      color: var(--primary);
      background: rgba(15,58,93,0.02);
    }
    .bh-tab-btn.active {
      color: var(--primary);
      border-bottom-color: var(--primary);
      background: rgba(15,58,93,0.04);
      border-radius: 6px 6px 0 0;
    }
    
    .bh-table th {
      position: sticky;
      top: 0;
      z-index: 10;
      background-color: #f8f9fa !important;
      color: #495057;
      font-weight: 600;
      font-size: 12px;
      text-transform: uppercase;
      letter-spacing: 0.5px;
      box-shadow: inset 0 -1px 0 rgba(0,0,0,0.1);
    }
    
    .bh-account-row {
      transition: background-color 0.15s ease;
      cursor: pointer;
      user-select: none;
      -webkit-user-select: none;
    }
    .bh-account-row:hover {
      background-color: rgba(13, 110, 253, 0.07) !important;
    }
    .bh-account-row:focus {
      outline: 2px solid #0d6efd !important;
      outline-offset: -2px;
      position: relative;
      z-index: 1;
    }
    .bh-account-row.bh-row-selected {
      background-color: #e7f1ff !important;
      box-shadow: inset 4px 0 0 #0d6efd !important;
      font-weight: 500;
    }
    .bh-account-row.bh-row-selected:focus {
      outline: 2px solid #0a58ca !important;
      outline-offset: -2px;
    }
    
    .bh-konto-badge {
      font-size: 11px;
      font-weight: 700;
      padding: 4px 8px;
      border-radius: 4px;
      background-color: #e9ecef;
      color: #495057;
      font-family: monospace;
    }
    .bh-konto-badge.clickable {
      cursor: pointer;
      transition: all 0.15s ease-in-out;
      user-select: none;
    }
    .bh-konto-badge.clickable:hover {
      filter: brightness(0.92);
      transform: translateY(-1px);
      box-shadow: 0 2px 5px rgba(0,0,0,0.12);
    }
    .bh-konto-soll-badge {
      background-color: rgba(13,110,253,0.1);
      color: #0d6efd;
    }
    .bh-konto-haben-badge {
      background-color: rgba(25,135,84,0.1);
      color: #198754;
    }
    
    .bh-report-section {
      background: white;
      border-radius: 12px;
      padding: 24px;
      box-shadow: 0 4px 12px rgba(0,0,0,0.03);
    }
    
    .bh-total-line {
      font-weight: 800;
      border-top: 2px solid #343a40;
      border-bottom: 2px double #343a40;
      background-color: #f8f9fa;
    }
    
    .bh-sort-header {
      cursor: pointer;
      user-select: none;
      transition: background-color 0.2s ease;
    }
    .bh-sort-header:hover {
      background-color: #e9ecef !important;
    }
    
    .bh-sub-header {
      background-color: #f8f9fa;
      font-weight: 700;
      color: #0f3a5d;
      font-size: 13px;
      border-bottom: 1.5px solid #dee2e6;
    }
    
    .bh-detail-row {
      font-size: 13px;
    }
    .bh-detail-row td {
      padding-top: 6px !important;
      padding-bottom: 6px !important;
    }
    
    .bh-subtotal-row {
      font-weight: 700;
      background-color: rgba(0,0,0,0.01);
      border-top: 1px solid #dee2e6;
      border-bottom: 1px solid #dee2e6;
      font-size: 13px;
    }
    .bh-subtotal-row td {
      padding-top: 8px !important;
      padding-bottom: 8px !important;
    }
    
    .bh-main-total-row {
      font-weight: 800;
      background-color: #f1f3f5;
      border-top: 2px solid #343a40;
      border-bottom: 2px double #343a40;
      font-size: 14px;
    }
    .bh-main-total-row td {
      padding-top: 10px !important;
      padding-bottom: 10px !important;
    }
    
    .bh-edit-btn {
      color: #6c757d;
      border: none;
      background: transparent;
      padding: 2px 6px;
      font-size: 12px;
      border-radius: 4px;
      cursor: pointer;
      transition: all 0.15s ease;
    }
    .bh-edit-btn:hover {
      background-color: rgba(15,58,93,0.08);
      color: var(--primary);
    }
  `;
  document.head.appendChild(style);
}

// Accessor für Supabase Client im Buchhaltungs-Modul
function getBuchhaltungSupabaseClient() {
  if (typeof window.getSupabaseClient === 'function') {
    return window.getSupabaseClient();
  }
  return window.supabaseClient || null;
}
window.getBuchhaltungSupabaseClient = getBuchhaltungSupabaseClient;

// Prüft ob ein Supabase-Fehler auf noch nicht eingespielte CAMT-Views hinweist
window.bhIsMissingRelationError = function(err) {
  if (!err) return false;
  const code = String(err.code || '').toUpperCase();
  const msg = String(err.message || '').toLowerCase();
  return code === '42P01' || code === 'PGRST205' || msg.includes('does not exist') || msg.includes('could not find the table');
};

// Lädt CAMT-Auszugsköpfe und gruppierte Bank-Abgleichsdaten (read-only über RBAC-Views)
window.bhLoadBankStatementAndLedgerMeta = async function(supaClient) {
  const supa = supaClient || getBuchhaltungSupabaseClient();
  if (!supa) return { supported: false, error: 'Keine Supabase-Verbindung verfügbar.' };

  window._bhBankMetaError = null;
  try {
    const [stmtRes, ledgerRes, orphanRes] = await Promise.all([
      supa.from('v_accounting_bank_statements').select('*').order('eff_date_to', { ascending: true }),
      supa.from('v_accounting_bank_ledger').select('*'),
      supa.from('v_accounting_bank_reconciliation_orphans').select('*').order('updated_at', { ascending: false })
    ]);

    if (stmtRes.error || ledgerRes.error) {
      const err = stmtRes.error || ledgerRes.error;
      if (window.bhIsMissingRelationError(err)) {
        window._bhBankStatementsSupported = false;
        window._bhBankStatements = [];
        window._bhBankLedgerMeta = {};
        window._bhBankReconciliationOrphans = [];
        return { supported: false, missingRelation: true };
      }
      window._bhBankMetaError = err.message || String(err);
      console.warn('⚠️ Fehler beim Laden der CAMT-Auszugsmetadaten:', err);
      return { supported: true, error: window._bhBankMetaError };
    }

    window._bhBankStatementsSupported = true;
    window._bhBankStatements = Array.isArray(stmtRes.data) ? stmtRes.data : [];

    const metaMap = {};
    (ledgerRes.data || []).forEach(row => {
      const key = `${Number(row.jahr)}|${String(row.konto || '').trim()}|${String(row.base_beleg_nr || '').trim()}`;
      metaMap[key] = row;
    });
    window._bhBankLedgerMeta = metaMap;

    let orphanError = '';
    if (orphanRes && orphanRes.error) {
      if (window.bhIsMissingRelationError(orphanRes.error)) {
        window._bhBankReconciliationOrphans = [];
      } else {
        orphanError = orphanRes.error.message || String(orphanRes.error);
        window._bhBankMetaError = orphanError;
        window._bhBankReconciliationOrphans = [];
      }
    } else {
      window._bhBankReconciliationOrphans = Array.isArray(orphanRes?.data) ? orphanRes.data : [];
    }

    return {
      supported: true,
      statementsCount: window._bhBankStatements.length,
      orphansCount: window._bhBankReconciliationOrphans.length,
      ...(orphanError ? { error: orphanError, orphanError } : {})
    };
  } catch (err) {
    if (window.bhIsMissingRelationError(err)) {
      window._bhBankStatementsSupported = false;
      window._bhBankStatements = [];
      window._bhBankLedgerMeta = {};
      window._bhBankReconciliationOrphans = [];
      return { supported: false, missingRelation: true };
    }
    window._bhBankMetaError = err?.message || String(err);
    console.warn('⚠️ Ausnahme beim Laden der CAMT-Auszugsmetadaten:', err);
    return { supported: true, error: window._bhBankMetaError };
  }
};

// Lädt alle Buchhaltungsdaten aus Supabase (Single Source of Truth)
window.loadBuchhaltungData = async function(silent = false, forceReload = false) {
  const hasCachedData = window._bhJournal && window._bhJournal.length > 0 && window._bhKontenrahmen && window._bhKontenrahmen.length > 0;
  
  if (!forceReload && hasCachedData) {
    console.log("⚡ loadBuchhaltungData: Lade aus lokalem Cache...");
    const content = document.getElementById('bh-tab-content-container');
    if (content) {
      renderActiveAccountingTab();
    }
    return;
  }

  if (!silent && !hasCachedData) {
    const content = document.getElementById('bh-tab-content-container');
    if (content) {
      content.innerHTML = `
        <div class="text-center py-5">
          <div class="spinner-border text-primary" role="status"></div>
          <p class="mt-2 text-muted">Lade Buchhaltungsdaten...</p>
        </div>`;
    }
  }

  const supa = getBuchhaltungSupabaseClient();
  let loadedFromSupabase = false;

  if (supa) {
    try {
      console.log("🚀 Lade Buchhaltungsdaten aus Supabase...");
      const [accRes, jnlRes, budRes, ruleRes, allocRes, activeMemRes, _, payOrdersRes, extContactsRes, rentalsRes, closingsRes] = await Promise.all([
        supa.from('accounting_accounts').select('*').order('sort_order', { ascending: true }),
        supa.from('accounting_journal').select('*').order('id', { ascending: false }),
        supa.from('accounting_budgets').select('*'),
        supa.from('accounting_bank_rules').select('*').order('sort_order', { ascending: true }),
        supa.from('accounting_cost_allocations').select('*').order('sort_order', { ascending: true }),
        supa.from('members').select('person_number, salutation, first_name, last_name, street, post_code, city, iban, is_passive').eq('is_active', true).eq('deceased', false).order('last_name', { ascending: true }),
        (async () => {
          try {
            // Pro Memoria Gewehre aus inventory_items ermitteln
            const r = await supa.from('inventory_items').select('id, category').eq('category', 'gewehr');
            if (r.data) window._bhProMemoriaGewehreCount = r.data.length;
          } catch (_) {}
        })(),
        supa.from('accounting_payment_orders').select('*').order('created_at', { ascending: false }),
        supa.from('external_contacts').select('*').order('nachname', { ascending: true }).then(r => r).catch(() => ({ data: [], error: null })),
        supa.from('rental_requests').select('id, booking_number, salutation, first_name, last_name, street, post_code, city, email, phone, start_date, status, deposit_amount_chf').order('start_date', { ascending: false }).limit(250).then(r => r).catch(() => ({ data: [], error: null })),
        supa.from('accounting_year_closings').select('*').order('closed_at', { ascending: false }).then(r => r).catch(() => ({ data: [], error: null }))
      ]);
      await window.bhLoadBankStatementAndLedgerMeta(supa);

      if (!accRes.error && !jnlRes.error && Array.isArray(accRes.data)) {
        window._bhKontenrahmen = accRes.data.map((a, idx) => ({
          ...a,
          _rowIndex: idx + 2
        }));
        window._bhJournal = (jnlRes.data || []).map(j => ({
          ...j,
          id: Number(j.id),
          jahr: Number(j.jahr),
          betrag: Number(j.betrag)
        }));
        window._bhPaymentOrders = (payOrdersRes && !payOrdersRes.error && Array.isArray(payOrdersRes.data)) ? payOrdersRes.data : [];
        if (closingsRes && !closingsRes.error && Array.isArray(closingsRes.data)) {
          window._bhYearClosings = closingsRes.data;
        } else if (closingsRes && closingsRes.error) {
          console.warn('⚠️ accounting_year_closings konnte nicht geladen werden:', closingsRes.error);
        }

        // Externe Kontakte (aus Rechnungsmodul) für Auszahlungen übernehmen
        if (extContactsRes && !extContactsRes.error && Array.isArray(extContactsRes.data)) {
          window._bhExternalContacts = extContactsRes.data;
          if (!Array.isArray(window._externalContacts) || window._externalContacts.length === 0) {
            window._externalContacts = extContactsRes.data.map(r => {
              const isF = r.typ === 'firma' || Boolean(r.firma);
              return {
                ...r,
                name: isF ? (r.firma || r.name || '') : ([r.vorname, r.nachname].filter(Boolean).join(' ') || r.name || ''),
                iban: r.iban || ''
              };
            });
          }
        }

        // Vermietungs-Mieter für Kautions-/Storno-Auszahlungen übernehmen
        if (rentalsRes && !rentalsRes.error && Array.isArray(rentalsRes.data)) {
          window._bhRentals = rentalsRes.data;
        }

        // Zuteilungsquoten aus DB übernehmen
        if (allocRes && !allocRes.error && Array.isArray(allocRes.data) && allocRes.data.length > 0) {
          window._bhCostAllocations = allocRes.data;
          try {
            localStorage.setItem('bh_cost_allocations', JSON.stringify(allocRes.data));
          } catch(_) {}
        }

        // Aktive Mitglieder für Verbandskostenquote und Vergütungen übernehmen
        if (activeMemRes && !activeMemRes.error && Array.isArray(activeMemRes.data)) {
          window._bhMembers = activeMemRes.data;
          window._bhActiveMembersCount = activeMemRes.data.filter(m => !m.is_passive).length || activeMemRes.data.length || 53;
        }

        // Budgets in Matrix/Map-Format überführen für Abwärtskompatibilität
        const rawBudgets = budRes.data || [];
        const budgetMap = {};
        rawBudgets.forEach(b => {
          const k = String(b.konto).trim();
          if (!budgetMap[k]) {
            const acc = window._bhKontenrahmen.find(a => String(a.konto).trim() === k);
            budgetMap[k] = { konto: k, bezeichnung: acc ? acc.bezeichnung : '' };
          }
          budgetMap[k]['budget_' + b.jahr] = Number(b.betrag || 0);
        });
        window._bhBudget = Object.values(budgetMap);

        if (!ruleRes.error && Array.isArray(ruleRes.data)) {
          window._bhBankServerRules = ruleRes.data;
          try {
            localStorage.setItem('bh_bank_rules', JSON.stringify(ruleRes.data));
          } catch(_) {}
        }

        try {
          localStorage.setItem('bh_kontenrahmen', JSON.stringify(window._bhKontenrahmen));
        } catch(_) {}

        window._bhIsSupabase = true;
        loadedFromSupabase = true;
        console.log(`✅ Buchhaltung erfolgreich aus Supabase geladen: ${window._bhKontenrahmen.length} Konten, ${window._bhJournal.length} Journal-Einträge, ${window._bhCostAllocations.length} Zuteilungsquoten, ${window._bhActiveMembersCount} Aktive.`);
      } else {
        console.error("❌ Fehler bei Supabase Buchhaltung Abfrage:", accRes.error || jnlRes.error);
      }
    } catch (supaErr) {
      console.error("❌ Supabase Buchhaltung Abfrage fehlgeschlagen:", supaErr);
    }
  }

  if (!loadedFromSupabase) {
    console.error("❌ Buchhaltungsdaten konnten nicht aus Supabase geladen werden.");
    if (!silent || !hasCachedData) {
      const content = document.getElementById('bh-tab-content-container');
      if (content) {
        content.innerHTML = `
          <div class="alert alert-danger shadow-sm rounded-3">
            <i class="fas fa-exclamation-triangle me-2"></i>
            <strong>Verbindungsfehler:</strong> Die Buchhaltungsdaten konnten nicht aus Supabase geladen werden. Bitte Internetverbindung prüfen.
          </div>`;
      }
    }
    return;
  }

  // Gemeinsame Nachbearbeitung (Live-Berechnungen, Filter, KPI)
  if (window._bhBankTransactions && window._bhBankTransactions.length > 0 && typeof bhBankMatchAll === 'function') {
    window._bhBankMatchResults = bhBankMatchAll(window._bhBankTransactions);
  }
  
  recalculateLiveAccountBalances();
  
  const yearSelect = document.getElementById('bh-year-select');
  if (yearSelect) {
    const sortedYears = window.bhGetAvailableYears();
    
    let selectHTML = '';
    sortedYears.forEach(yr => {
      selectHTML += `<option value="${yr}" ${Number(window._bhYear) === yr ? 'selected' : ''}>Jahr: ${yr}</option>`;
    });
    yearSelect.innerHTML = selectHTML;
  }
  
  updateAccountingKPIs();
  if (typeof window.bhUpdateClosingToolbarButton === 'function') {
    window.bhUpdateClosingToolbarButton();
  }
  if (typeof window.bhRestorePendingCamtSyncQueue === 'function') {
    window.bhRestorePendingCamtSyncQueue();
  }
  
  const content = document.getElementById('bh-tab-content-container');
  if (content) {
    const active = document.activeElement;
    const isTyping = active && (active.tagName === 'INPUT' || active.tagName === 'SELECT' || active.tagName === 'TEXTAREA');
    if (isTyping && (window._bhActiveTab === 'bank' || window._bhActiveTab === 'bankabgleich')) {
      console.log('⚡ loadBuchhaltungData: Nutzer editiert gerade ein Feld im Bankabgleich, überspringe Tab-Neuaufbau.');
    } else {
      renderActiveAccountingTab();
    }
  }
  if (typeof window.bhBankUpdatePendingSyncBanner === 'function') {
    window.bhBankUpdatePendingSyncBanner();
  }
};


// Einzige reine Kernfunktion: Berechnet sämtliche Kontosalden, Bilanz- & ER-Summen für ein beliebiges Jahr
// (ohne Seiteneffekte auf window._bhKontenrahmen oder window._bhYear).
window.bhCalculateBalancesForYear = function(targetYear) {
  const selectedYear = Number(targetYear !== undefined && targetYear !== null ? targetYear : window._bhYear);
  const round2 = v => Math.round((Number(v) || 0) * 100) / 100;
  const journal = window._bhJournal || [];
  const kontenrahmen = window._bhKontenrahmen || [];

  const journalYears = journal.map(j => Number(j.jahr || selectedYear)).filter(y => Number.isInteger(y));
  const minYear = journalYears.length > 0 ? Math.min(...journalYears) : selectedYear;

  const priorJournal = selectedYear > minYear
    ? journal.filter(j => Number(j.jahr) >= minYear && Number(j.jahr) < selectedYear)
    : [];
  const currentYearJournal = journal.filter(j => Number(j.jahr) === selectedYear);

  const accountMap = new Map();
  const accounts = [];
  let totalAktiven = 0;
  let totalPassivenOhneUebertrag = 0;
  let totalErtrag = 0;
  let totalAufwand = 0;

  kontenrahmen.forEach(acc => {
    const accountCode = String(acc.konto).trim();
    const cat = window.bhGetAccountCategory ? window.bhGetAccountCategory(acc) : { main: '', sub: '', detail: '' };
    const isAssetOrLiability = (cat.main === 'Aktiven' || cat.main === 'Passiven');
    const isAssetOrExpense = (cat.main === 'Aktiven' || cat.main === 'Aufwand');

    let dynamicOpeningBalance = 0;
    if (selectedYear <= minYear) {
      dynamicOpeningBalance = Number(acc.eroeffnungssaldo || 0);
    } else if (isAssetOrLiability) {
      let accumulatedPriorChanges = 0;
      priorJournal.forEach(entry => {
        const soll = String(entry.konto_soll).trim();
        const haben = String(entry.konto_haben).trim();
        const amount = Number(entry.betrag || 0);
        if (soll === accountCode) accumulatedPriorChanges += isAssetOrExpense ? amount : -amount;
        if (haben === accountCode) accumulatedPriorChanges += isAssetOrExpense ? -amount : amount;
      });
      dynamicOpeningBalance = Number(acc.eroeffnungssaldo || 0) + accumulatedPriorChanges;
    }

    let currentYearChange = 0;
    currentYearJournal.forEach(entry => {
      const soll = String(entry.konto_soll).trim();
      const haben = String(entry.konto_haben).trim();
      const amount = Number(entry.betrag || 0);
      if (soll === accountCode) currentYearChange += isAssetOrExpense ? amount : -amount;
      if (haben === accountCode) currentYearChange += isAssetOrExpense ? -amount : amount;
    });

    const eroeffnung = round2(dynamicOpeningBalance);
    const veraenderung = round2(currentYearChange);
    const endsaldo = round2(eroeffnung + veraenderung);

    const calcAcc = {
      konto: accountCode,
      bezeichnung: acc.bezeichnung || '',
      klasse: acc.klasse || '',
      cat,
      eroeffnungssaldo: eroeffnung,
      veraenderung,
      endsaldo
    };
    accounts.push(calcAcc);
    accountMap.set(accountCode, calcAcc);

    if (cat.main === 'Aktiven') totalAktiven += endsaldo;
    else if (cat.main === 'Passiven') totalPassivenOhneUebertrag += endsaldo;
    else if (cat.main === 'Ertrag') totalErtrag += endsaldo;
    else if (cat.main === 'Aufwand') totalAufwand += endsaldo;
  });

  totalAktiven = round2(totalAktiven);
  totalPassivenOhneUebertrag = round2(totalPassivenOhneUebertrag);
  totalErtrag = round2(totalErtrag);
  totalAufwand = round2(totalAufwand);

  const netIncome = round2(totalErtrag - totalAufwand);
  const equitySummary = window.bhGetEquityResultSummary
    ? window.bhGetEquityResultSummary(selectedYear)
    : {
        year: selectedYear,
        totalRev: totalErtrag,
        totalExp: totalAufwand,
        netIncome,
        bookedResult: 0,
        hasClosingEntries: false,
        currentUnbookedResult: netIncome,
        priorUnbookedResult: 0,
        unclosedPriorYears: []
      };

  const totalPassiven = round2(totalPassivenOhneUebertrag + equitySummary.priorUnbookedResult + equitySummary.currentUnbookedResult);
  const proMemoriaGewehreCount = Number(window._bhProMemoriaGewehreCount || 0);
  const proMemoriaGewehreValue = round2(proMemoriaGewehreCount * 0.5);

  return {
    year: selectedYear,
    accounts,
    accountMap,
    equitySummary,
    totalAktiven,
    totalPassivenOhneUebertrag,
    totalPassiven,
    totalErtrag,
    totalAufwand,
    netIncome,
    proMemoriaGewehreCount,
    proMemoriaGewehreValue
  };
};

// Delegiert strikt an bhCalculateBalancesForYear (keine doppelte Berechnungslogik!)
window.recalculateLiveAccountBalances = function() {
  const res = window.bhCalculateBalancesForYear(window._bhYear);
  (window._bhKontenrahmen || []).forEach(acc => {
    const calc = res.accountMap.get(String(acc.konto).trim());
    if (calc) {
      acc._dynamicEroeffnungssaldo = calc.eroeffnungssaldo;
      acc._veraenderung = calc.veraenderung;
      acc._endsaldo = calc.endsaldo;
    }
  });
  return res;
};

// Lädt Funktionsträger (Kassier, Revisoren, Ersatzrevisoren) read-only für GV-Unterschriften
window.bhLoadFunctionariesForGV = async function(forceReload = false) {
  if (!forceReload && Array.isArray(window._bhFunctionariesCache) && window._bhFunctionariesCache.length > 0) {
    return window._bhFunctionariesCache;
  }

  // Vorhandener Mitglieder-Cache als Erstquelle
  if (!forceReload && window._mglFunktionenCache && Object.keys(window._mglFunktionenCache).length > 0 && Array.isArray(window._mglData) && window._mglData.length > 0) {
    const memberMap = new Map();
    window._mglData.forEach(m => memberMap.set(String(m.PersonNumber), m));
    const list = [];
    Object.entries(window._mglFunktionenCache).forEach(([pn, funcs]) => {
      const m = memberMap.get(String(pn));
      (funcs || []).forEach(f => {
        list.push({
          id: f.id || null,
          person_number: Number(pn),
          first_name: m ? (m.FirstName || m.first_name || '') : '',
          last_name: m ? (m.LastName || m.last_name || '') : '',
          primary_email: m ? (m.PrimaryEmail || m.primary_email || m.Email || m.email || '') : '',
          additional_email: m ? (m.AdditionalEmail || m.additional_email || '') : '',
          official_function_category: f.OfficialFunctionCategory || f.official_function_category || '',
          official_function_entry_date: f.OfficialFunctionEntryDate || f.official_function_entry_date || null,
          official_function_exit_date: f.OfficialFunctionExitDate || f.official_function_exit_date || null,
          official_function_remark: f.OfficialFunctionRemark || f.official_function_remark || null,
          import_quelle: f.import_quelle || null
        });
      });
    });
    window._bhFunctionariesCache = list;
    return list;
  }

  const supa = getBuchhaltungSupabaseClient();
  if (!supa) return window._bhFunctionariesCache || [];

  const [fnRes, memRes] = await Promise.all([
    supa.from('member_functions').select('id, person_number, official_function_category, official_function_entry_date, official_function_exit_date, official_function_remark, import_quelle'),
    supa.from('members').select('person_number, first_name, last_name, primary_email, additional_email')
  ]);

  if (fnRes.error) {
    console.warn('bhLoadFunctionariesForGV member_functions error:', fnRes.error);
    return window._bhFunctionariesCache || [];
  }
  const memMap = new Map();
  (memRes.data || []).forEach(m => memMap.set(String(m.person_number), m));

  const merged = (fnRes.data || []).map(f => {
    const m = memMap.get(String(f.person_number));
    return {
      ...f,
      first_name: m ? (m.first_name || '') : '',
      last_name: m ? (m.last_name || '') : '',
      primary_email: m ? (m.primary_email || '') : '',
      additional_email: m ? (m.additional_email || '') : ''
    };
  });
  window._bhFunctionariesCache = merged;
  return merged;
};

// Ordnet Kassier, Revisoren und Ersatzrevisoren historisch genau dem Geschäftsjahr Y zu.
// Regel: Amtsperiode umfasst den 31.12.Y (entry <= Y-12-31 UND (exit IS NULL OR exit >= Y-12-31)).
// Dadurch werden sowohl GV-Amtsjahre (03.Y–03.(Y+1)) als auch Kalenderjahre (01.01.Y–31.12.Y) abgedeckt,
// und an der GV Y+1 gewählte Nachfolger erscheinen NICHT fälschlicherweise auf Rechnung Y.
window.bhGetGVSignatoriesForYear = function(reportYear, customFunctions = null) {
  const year = Number(reportYear || window._bhYear);
  const cutoff = `${year}-12-31`;
  const toIso = (val) => {
    if (!val) return '';
    const s = String(val).trim();
    return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : '';
  };

  let sourceList = customFunctions;
  if (!Array.isArray(sourceList)) {
    if (Array.isArray(window._bhFunctionariesCache) && window._bhFunctionariesCache.length > 0) {
      sourceList = window._bhFunctionariesCache;
    } else if (window._mglFunktionenCache && Object.keys(window._mglFunktionenCache).length > 0) {
      const memMap = new Map();
      (window._mglData || []).forEach(m => memMap.set(String(m.PersonNumber), m));
      sourceList = [];
      Object.entries(window._mglFunktionenCache).forEach(([pn, funcs]) => {
        const m = memMap.get(String(pn));
        (funcs || []).forEach(f => {
          sourceList.push({
            person_number: Number(pn),
            first_name: m ? (m.FirstName || m.first_name || '') : '',
            last_name: m ? (m.LastName || m.last_name || '') : '',
            official_function_category: f.OfficialFunctionCategory || f.official_function_category || '',
            official_function_entry_date: f.OfficialFunctionEntryDate || f.official_function_entry_date || null,
            official_function_exit_date: f.OfficialFunctionExitDate || f.official_function_exit_date || null,
            import_quelle: f.import_quelle || null
          });
        });
      });
    } else {
      sourceList = [];
    }
  }

  const eligible = sourceList.filter(f => {
    const entryIso = toIso(f.official_function_entry_date || f.OfficialFunctionEntryDate);
    const exitIso = toIso(f.official_function_exit_date || f.OfficialFunctionExitDate);
    const startedOk = !entryIso || entryIso <= cutoff;
    const endedOk = !exitIso || exitIso >= cutoff;
    return startedOk && endedOk;
  });

  const toPerson = (f) => {
    const name = `${f.first_name || ''} ${f.last_name || ''}`.trim() || `Person #${f.person_number}`;
    const email = String(f.primary_email || f.additional_email || '').trim();
    return {
      person_number: Number(f.person_number),
      name,
      email,
      category: String(f.official_function_category || f.OfficialFunctionCategory || '').trim(),
      entry_date: toIso(f.official_function_entry_date || f.OfficialFunctionEntryDate) || null,
      exit_date: toIso(f.official_function_exit_date || f.OfficialFunctionExitDate) || null,
      import_quelle: f.import_quelle || null
    };
  };

  const sortByEntryThenName = (a, b) => {
    const eCmp = String(a.entry_date || '').localeCompare(String(b.entry_date || ''));
    if (eCmp !== 0) return eCmp;
    return a.name.localeCompare(b.name, 'de-CH');
  };

  const kassier = eligible
    .filter(f => /kassier/i.test(String(f.official_function_category || f.OfficialFunctionCategory || '')))
    .map(toPerson)
    .sort(sortByEntryThenName);

  const revisoren = eligible
    .filter(f => {
      const cat = String(f.official_function_category || f.OfficialFunctionCategory || '');
      return /revisor/i.test(cat) && !/ersatz/i.test(cat);
    })
    .map(toPerson)
    .sort(sortByEntryThenName);

  const ersatzrevisoren = eligible
    .filter(f => {
      const cat = String(f.official_function_category || f.OfficialFunctionCategory || '');
      return /revisor/i.test(cat) && /ersatz/i.test(cat);
    })
    .map(toPerson)
    .sort(sortByEntryThenName);

  const hasMissingRevisoren = revisoren.length === 0;
  const hint = hasMissingRevisoren
    ? `Für das Geschäftsjahr ${year} sind noch keine regulären Revisoren in den Mitgliederfunktionen hinterlegt. Bitte erfasse sie im Mitglieder-Detailmodal (Tab «Funktionen») oder trage sie nur für diesen Ausdruck manuell ein.`
    : (revisoren.length < 2
        ? `Für das Geschäftsjahr ${year} ist erst 1 regulärer Revisor hinterlegt.`
        : null);

  return {
    year,
    cutoff,
    kassier,
    revisoren,
    ersatzrevisoren,
    hasMissingRevisoren,
    hint
  };
};

// Einheitliches GV-Datenmodell (gemeinsame Datenbasis für Vorschau, PDF und XLSX in Meilenstein 2)
window.bhBuildGVReportData = function(reportYear) {
  const year = Number(reportYear || window._bhYear);
  const prevYear = year - 1;
  const nextYear = year + 1;
  const round2 = v => Math.round((Number(v) || 0) * 100) / 100;

  const curr = window.bhCalculateBalancesForYear(year);
  const prev = window.bhCalculateBalancesForYear(prevYear);

  // Hilfsfunktion: Bilanz-Gruppen für Aktiven oder Passiven erstellen
  const buildBalanceSide = (mainClass) => {
    const subOrder = (sub) => {
      if (sub.includes('Umlauf')) return 1;
      if (sub.includes('Anlage')) return 2;
      if (sub.includes('Kurzfristig')) return 1;
      if (sub.includes('Langfristig')) return 2;
      if (sub.includes('Eigenkapital')) return 3;
      return 9;
    };

    const tree = {};
    const allCodes = new Set();
    curr.accounts.forEach(a => { if (a.cat.main === mainClass) allCodes.add(a.konto); });
    prev.accounts.forEach(a => { if (a.cat.main === mainClass) allCodes.add(a.konto); });

    allCodes.forEach(code => {
      const cAcc = curr.accountMap.get(code);
      const pAcc = prev.accountMap.get(code);
      const ref = cAcc || pAcc;
      const prevSaldo = pAcc ? pAcc.endsaldo : 0;
      const currSaldo = cAcc ? cAcc.endsaldo : 0;
      const isProMemoria1510 = code === '1510' && curr.proMemoriaGewehreCount > 0;
      if (Math.abs(prevSaldo) < 0.005 && Math.abs(currSaldo) < 0.005 && !isProMemoria1510) return;

      const sub = ref.cat.sub || 'Sonstige';
      const detail = ref.cat.detail || 'Sonstige Konten';
      if (!tree[sub]) tree[sub] = {};
      if (!tree[sub][detail]) tree[sub][detail] = [];

      tree[sub][detail].push({
        konto: code,
        bezeichnung: ref.bezeichnung,
        prevSaldo: round2(prevSaldo),
        currSaldo: round2(currSaldo),
        diff: round2(currSaldo - prevSaldo),
        isProMemoria: false,
        proMemoriaNote: isProMemoria1510
          ? `Pro Memoria (Inventar): ${curr.proMemoriaGewehreCount} Gewehre à CHF 0.50 = ${window.fmtChf ? window.fmtChf(curr.proMemoriaGewehreValue) : ('CHF ' + curr.proMemoriaGewehreValue.toFixed(2))}`
          : null
      });
    });

    const groups = Object.keys(tree).sort((a, b) => subOrder(a) - subOrder(b) || a.localeCompare(b, 'de-CH')).map(sub => {
      const details = Object.keys(tree[sub]).sort((a, b) => {
        const minA = Math.min(...tree[sub][a].map(r => parseInt(r.konto, 10) || 999999));
        const minB = Math.min(...tree[sub][b].map(r => parseInt(r.konto, 10) || 999999));
        return minA - minB;
      }).map(detail => {
        const rows = tree[sub][detail].sort((a, b) => (parseInt(a.konto, 10) || 0) - (parseInt(b.konto, 10) || 0));
        return {
          title: detail,
          rows,
          prevTotal: round2(rows.reduce((s, r) => s + r.prevSaldo, 0)),
          currTotal: round2(rows.reduce((s, r) => s + r.currSaldo, 0)),
          diffTotal: round2(rows.reduce((s, r) => s + r.diff, 0))
        };
      });

      let extraRows = [];
      let extraPrevSum = 0;
      let extraCurrSum = 0;

      if (mainClass === 'Passiven' && sub === 'Eigenkapital') {
        const pEq = prev.equitySummary;
        const cEq = curr.equitySummary;

        if (Math.abs(pEq.priorUnbookedResult) >= 0.01 || Math.abs(cEq.priorUnbookedResult) >= 0.01) {
          extraRows.push({
            konto: '2970',
            bezeichnung: 'Vorjahres-Ergebnisvortrag (noch nicht verbucht)',
            prevSaldo: round2(pEq.priorUnbookedResult),
            currSaldo: round2(cEq.priorUnbookedResult),
            diff: round2(cEq.priorUnbookedResult - pEq.priorUnbookedResult),
            isProMemoria: true,
            includeInSum: true
          });
          extraPrevSum += pEq.priorUnbookedResult;
          extraCurrSum += cEq.priorUnbookedResult;
        }

        if (pEq.hasClosingEntries || cEq.hasClosingEntries) {
          extraRows.push({
            konto: '9200',
            bezeichnung: 'Abschlussbuchung bereits ins Vereinskapital verbucht (informativ)',
            prevSaldo: round2(pEq.bookedResult),
            currSaldo: round2(cEq.bookedResult),
            diff: round2(cEq.bookedResult - pEq.bookedResult),
            isProMemoria: true,
            includeInSum: false
          });
        }

        if (Math.abs(pEq.currentUnbookedResult) >= 0.01 || Math.abs(cEq.currentUnbookedResult) >= 0.01) {
          extraRows.push({
            konto: '2990',
            bezeichnung: 'Jahresergebnis (Erfolgsrechnung, unverbucht)',
            prevSaldo: round2(pEq.currentUnbookedResult),
            currSaldo: round2(cEq.currentUnbookedResult),
            diff: round2(cEq.currentUnbookedResult - pEq.currentUnbookedResult),
            isProMemoria: true,
            includeInSum: true
          });
          extraPrevSum += pEq.currentUnbookedResult;
          extraCurrSum += cEq.currentUnbookedResult;
        }
      }

      const prevTotal = round2(details.reduce((s, d) => s + d.prevTotal, 0) + extraPrevSum);
      const currTotal = round2(details.reduce((s, d) => s + d.currTotal, 0) + extraCurrSum);
      return {
        title: sub,
        details,
        extraRows,
        prevTotal,
        currTotal,
        diffTotal: round2(currTotal - prevTotal)
      };
    });

    // Falls Eigenkapital noch keine regulären Zeilen hat, aber Ergebnisvorträge existieren
    if (mainClass === 'Passiven' && !groups.some(g => g.title === 'Eigenkapital')) {
      const pSum = round2(prev.equitySummary.priorUnbookedResult + prev.equitySummary.currentUnbookedResult);
      const cSum = round2(curr.equitySummary.priorUnbookedResult + curr.equitySummary.currentUnbookedResult);
      if (Math.abs(pSum) >= 0.01 || Math.abs(cSum) >= 0.01) {
        groups.push({
          title: 'Eigenkapital',
          details: [],
          extraRows: [{
            konto: '2990',
            bezeichnung: 'Jahresergebnis / Ergebnisvortrag (unverbucht)',
            prevSaldo: pSum,
            currSaldo: cSum,
            diff: round2(cSum - pSum),
            isProMemoria: true,
            includeInSum: true
          }],
          prevTotal: pSum,
          currTotal: cSum,
          diffTotal: round2(cSum - pSum)
        });
      }
    }

    const totalPrev = round2(groups.reduce((s, g) => s + g.prevTotal, 0));
    const totalCurr = round2(groups.reduce((s, g) => s + g.currTotal, 0));
    return {
      groups,
      prevTotal: totalPrev,
      currTotal: totalCurr,
      diffTotal: round2(totalCurr - totalPrev)
    };
  };

  const aktiven = buildBalanceSide('Aktiven');
  const passiven = buildBalanceSide('Passiven');
  const ekGroup = passiven.groups.find(g => g.title === 'Eigenkapital');
  const vermoegensveraenderung = ekGroup ? ekGroup.diffTotal : 0;

  // KMU-Erfolgsrechnung mit Budgetvergleich (Ist Y | Budget Y | Abweichung | Budget Y+1)
  const budgetMap = new Map();
  (window._bhBudget || []).forEach(b => {
    budgetMap.set(String(b.konto).trim(), b);
  });

  const buildPnlSide = (mainClass) => {
    const allCodes = new Set();
    curr.accounts.forEach(a => { if (a.cat.main === mainClass) allCodes.add(a.konto); });
    budgetMap.forEach((b, code) => {
      const dummyCat = window.bhGetAccountCategory ? window.bhGetAccountCategory({ konto: code, bezeichnung: b.bezeichnung || '' }) : { main: '' };
      if (dummyCat.main === mainClass) allCodes.add(code);
    });

    const tree = {};
    allCodes.forEach(code => {
      const cAcc = curr.accountMap.get(code);
      const bud = budgetMap.get(code);
      const istY = cAcc ? cAcc.endsaldo : 0;
      const budgetY = bud ? round2(Number(bud['budget_' + year] || 0)) : 0;
      const budgetNext = bud ? round2(Number(bud['budget_' + nextYear] || 0)) : 0;

      // Zeige jedes Konto mit Ist Y ≠ 0 ODER Budget Y ≠ 0 ODER Budget Y+1 ≠ 0
      if (Math.abs(istY) < 0.005 && Math.abs(budgetY) < 0.005 && Math.abs(budgetNext) < 0.005) return;

      const bezeichnung = cAcc ? cAcc.bezeichnung : (bud?.bezeichnung || `Konto ${code}`);
      const cat = cAcc ? cAcc.cat : (window.bhGetAccountCategory ? window.bhGetAccountCategory({ konto: code, bezeichnung }) : { main: mainClass, sub: 'Sonstige', detail: 'Sonstige Konten' });
      const detail = cat.detail || 'Sonstige Konten';
      if (!tree[detail]) tree[detail] = [];

      const abweichung = round2(istY - budgetY);
      tree[detail].push({
        konto: code,
        bezeichnung,
        istY: round2(istY),
        budgetY,
        abweichung,
        abweichungIsPositive: mainClass === 'Ertrag' ? abweichung >= 0 : abweichung <= 0,
        budgetNext
      });
    });

    const groups = Object.keys(tree)
      .sort((a, b) => {
        const minA = Math.min(...tree[a].map(r => parseInt(r.konto, 10) || 999999));
        const minB = Math.min(...tree[b].map(r => parseInt(r.konto, 10) || 999999));
        return minA - minB;
      })
      .map(detail => {
        const rows = tree[detail].sort((a, b) => (parseInt(a.konto, 10) || 0) - (parseInt(b.konto, 10) || 0));
        const istY = round2(rows.reduce((s, r) => s + r.istY, 0));
        const budgetY = round2(rows.reduce((s, r) => s + r.budgetY, 0));
        const budgetNext = round2(rows.reduce((s, r) => s + r.budgetNext, 0));
        const abweichung = round2(istY - budgetY);
        return {
          title: detail,
          rows,
          totals: { istY, budgetY, abweichung, budgetNext }
        };
      });

    const totalIstY = round2(groups.reduce((s, g) => s + g.totals.istY, 0));
    const totalBudgetY = round2(groups.reduce((s, g) => s + g.totals.budgetY, 0));
    const totalBudgetNext = round2(groups.reduce((s, g) => s + g.totals.budgetNext, 0));
    return {
      groups,
      totals: {
        istY: totalIstY,
        budgetY: totalBudgetY,
        abweichung: round2(totalIstY - totalBudgetY),
        budgetNext: totalBudgetNext
      }
    };
  };

  const ertrag = buildPnlSide('Ertrag');
  const aufwand = buildPnlSide('Aufwand');
  const resultTotals = {
    istY: round2(ertrag.totals.istY - aufwand.totals.istY),
    budgetY: round2(ertrag.totals.budgetY - aufwand.totals.budgetY),
    abweichung: round2((ertrag.totals.istY - aufwand.totals.istY) - (ertrag.totals.budgetY - aufwand.totals.budgetY)),
    budgetNext: round2(ertrag.totals.budgetNext - aufwand.totals.budgetNext)
  };

  // Transitkonten (13xx / 119x)
  const yearJournal = (window._bhJournal || []).filter(j => Number(j.jahr) === year);
  const transitMap = new Map();
  (window._bhKontenrahmen || []).forEach(acc => {
    const code = String(acc.konto || '').trim();
    if (code.startsWith('13') || code.startsWith('119')) {
      transitMap.set(code, { konto: code, bezeichnung: acc.bezeichnung || `Transitkonto ${code}` });
    }
  });
  yearJournal.forEach(entry => {
    const s = String(entry.konto_soll || '').trim();
    const h = String(entry.konto_haben || '').trim();
    if ((s.startsWith('13') || s.startsWith('119')) && !transitMap.has(s)) {
      transitMap.set(s, { konto: s, bezeichnung: `Transitkonto ${s}` });
    }
    if ((h.startsWith('13') || h.startsWith('119')) && !transitMap.has(h)) {
      transitMap.set(h, { konto: h, bezeichnung: `Transitkonto ${h}` });
    }
  });

  const transit = Array.from(transitMap.values())
    .sort((a, b) => a.konto.localeCompare(b.konto, undefined, { numeric: true }))
    .map(tAcc => {
      let inflow = 0;
      let outflow = 0;
      yearJournal.forEach(entry => {
        const amount = Number(entry.betrag || 0);
        if (String(entry.konto_haben || '').trim() === tAcc.konto) inflow += amount;
        if (String(entry.konto_soll || '').trim() === tAcc.konto) outflow += amount;
      });
      const rIn = round2(inflow);
      const rOut = round2(outflow);
      return {
        konto: tAcc.konto,
        bezeichnung: tAcc.bezeichnung,
        inflow: rIn,
        outflow: rOut,
        balance: round2(rOut - rIn)
      };
    });

  return {
    reportYear: year,
    prevYear,
    nextYear,
    generatedAt: new Date().toISOString(),
    bilanz: {
      aktiven,
      passiven,
      vermoegensveraenderung: round2(vermoegensveraenderung),
      diffAktPasPrev: round2(aktiven.prevTotal - passiven.prevTotal),
      diffAktPasCurr: round2(aktiven.currTotal - passiven.currTotal),
      unclosedPriorYearsCurr: curr.equitySummary.unclosedPriorYears,
      proMemoriaGewehreCount: curr.proMemoriaGewehreCount,
      proMemoriaGewehreValue: curr.proMemoriaGewehreValue
    },
    erfolgsrechnung: {
      ertrag,
      aufwand,
      resultTotals
    },
    transit,
    signatories: window.bhGetGVSignatoriesForYear(year)
  };
};

// Dynamische Jahresliste für Dropdown & Budget-Editor (inkl. Folgejahr)
window.bhGetAvailableYears = function() {
  const yearsSet = new Set();
  const currentCalYear = new Date().getFullYear();

  // Fix-Basis ab 2024 bis aktuelles Jahr + 1 (für vorausschauende Budgetierung)
  const startBase = Math.min(2024, currentCalYear);
  for (let y = startBase; y <= currentCalYear + 1; y++) {
    yearsSet.add(y);
  }

  // Alle Jahre aus dem Journal
  (window._bhJournal || []).forEach(j => {
    const yr = Number(j.jahr);
    if (Number.isInteger(yr) && yr >= 2000 && yr <= 2100) yearsSet.add(yr);
  });

  // Alle Jahre aus den Budgets (Schlüssel budget_YYYY)
  (window._bhBudget || []).forEach(b => {
    Object.keys(b || {}).forEach(k => {
      const m = k.match(/^budget_(\d{4})$/);
      if (m) {
        const yr = Number(m[1]);
        if (yr >= 2000 && yr <= 2100) yearsSet.add(yr);
      }
    });
  });

  // Aktives Buchungsjahr sicherstellen
  const activeYr = Number(window._bhYear);
  if (Number.isInteger(activeYr) && activeYr >= 2000 && activeYr <= 2100) {
    yearsSet.add(activeYr);
  }

  return Array.from(yearsSet).sort((a, b) => b - a);
};

// Prüft, ob ein Geschäftsjahr abgeschlossen ist (primär accounting_year_closings + Legacy-Fallback 2025)
window.bhIsYearClosed = function(year) {
  const targetYear = Number(year !== undefined && year !== null ? year : window._bhYear);
  const closings = (window._bhYearClosings || [])
    .filter(c => Number(c.jahr) === targetYear)
    .sort((a, b) => String(b.closed_at || b.created_at || '').localeCompare(String(a.closed_at || a.created_at || '')));

  if (closings.length > 0) {
    return closings[0].status === 'closed';
  }

  // Legacy-Fallback (z. B. 2025 id = 215 ohne Protokolleintrag)
  const legacy = typeof window.bhGetClosingTransferForYear === 'function'
    ? window.bhGetClosingTransferForYear(targetYear)
    : { bookedResult: 0 };
  return Math.abs(Number(legacy.bookedResult || 0)) >= 0.01;
};

// Berechnet bereits verbuchte Ergebnis-Abschlussbuchungen (9xxx <-> 28xx/29xx) eines Jahres
// Storno-sicher: hasClosingEntries ist nur aktiv bei |bookedResult| >= 0.01 oder aktivem 0.00-Protokoll.
window.bhGetClosingTransferForYear = function(year) {
  const targetYear = Number(year);
  let bookedResult = 0;

  (window._bhJournal || []).forEach(entry => {
    if (Number(entry.jahr) !== targetYear) return;
    const soll = String(entry.konto_soll || '').trim();
    const haben = String(entry.konto_haben || '').trim();
    const amount = Number(entry.betrag || 0);

    const isSollClass9 = soll.startsWith('9');
    const isHabenClass9 = haben.startsWith('9');
    const isSollEquity = soll.startsWith('28') || soll.startsWith('29');
    const isHabenEquity = haben.startsWith('28') || haben.startsWith('29');

    if (isSollClass9 && isHabenEquity) {
      // Gewinnvortrag ins Eigenkapital
      bookedResult += amount;
    } else if (isSollEquity && isHabenClass9) {
      // Verlustvortrag aus Eigenkapital
      bookedResult -= amount;
    }
  });

  const roundedResult = Math.round(bookedResult * 100) / 100;
  const closings = (window._bhYearClosings || [])
    .filter(c => Number(c.jahr) === targetYear)
    .sort((a, b) => String(b.closed_at || b.created_at || '').localeCompare(String(a.closed_at || a.created_at || '')));
  const hasActiveZeroProtocol = closings.length > 0 && closings[0].status === 'closed' && Math.abs(Number(closings[0].net_income || 0)) < 0.01;

  return {
    bookedResult: roundedResult,
    hasClosingEntries: (Math.abs(roundedResult) >= 0.01) || hasActiveZeroProtocol
  };
};

// Berechnet Ertrag, Aufwand und Jahresergebnis eines Jahres direkt aus dem Journal
window.bhGetNetIncomeForYear = function(year) {
  const targetYear = Number(year);
  let totalRev = 0;
  let totalExp = 0;

  const accMap = new Map();
  (window._bhKontenrahmen || []).forEach(acc => {
    accMap.set(String(acc.konto).trim(), acc);
  });

  (window._bhJournal || []).forEach(entry => {
    if (Number(entry.jahr) !== targetYear) return;
    const soll = String(entry.konto_soll || '').trim();
    const haben = String(entry.konto_haben || '').trim();
    const amount = Number(entry.betrag || 0);

    const accS = accMap.get(soll);
    if (accS) {
      const catS = window.bhGetAccountCategory ? window.bhGetAccountCategory(accS) : { main: '' };
      if (catS.main === 'Aufwand') totalExp += amount;
      else if (catS.main === 'Ertrag') totalRev -= amount;
    }
    const accH = accMap.get(haben);
    if (accH) {
      const catH = window.bhGetAccountCategory ? window.bhGetAccountCategory(accH) : { main: '' };
      if (catH.main === 'Ertrag') totalRev += amount;
      else if (catH.main === 'Aufwand') totalExp -= amount;
    }
  });

  const rRev = Math.round(totalRev * 100) / 100;
  const rExp = Math.round(totalExp * 100) / 100;
  return {
    totalRev: rRev,
    totalExp: rExp,
    netIncome: Math.round((rRev - rExp) * 100) / 100
  };
};

// Fasst Jahresergebnis, gebuchte Abschlussbuchung und unverbuchte Vorjahresvorträge zusammen
window.bhGetEquityResultSummary = function(selectedYear) {
  const targetYear = Number(selectedYear || window._bhYear);
  const round2 = v => Math.round((Number(v) || 0) * 100) / 100;

  const priorYearsSet = new Set();
  (window._bhJournal || []).forEach(j => {
    const yr = Number(j.jahr);
    if (Number.isInteger(yr) && yr < targetYear) priorYearsSet.add(yr);
  });
  const priorYears = Array.from(priorYearsSet).sort((a, b) => a - b);

  let priorUnbookedResult = 0;
  const unclosedPriorYears = [];

  priorYears.forEach(yr => {
    const res = window.bhGetNetIncomeForYear(yr);
    const closing = window.bhGetClosingTransferForYear(yr);
    const diff = round2(res.netIncome - closing.bookedResult);
    if (Math.abs(diff) >= 0.01) {
      unclosedPriorYears.push({
        year: yr,
        netIncome: res.netIncome,
        bookedResult: closing.bookedResult,
        unbooked: diff
      });
      priorUnbookedResult += diff;
    }
  });

  priorUnbookedResult = round2(priorUnbookedResult);

  const curRes = window.bhGetNetIncomeForYear(targetYear);
  const curClosing = window.bhGetClosingTransferForYear(targetYear);
  const currentUnbookedResult = round2(curRes.netIncome - curClosing.bookedResult);

  return {
    year: targetYear,
    totalRev: curRes.totalRev,
    totalExp: curRes.totalExp,
    netIncome: curRes.netIncome,
    bookedResult: curClosing.bookedResult,
    hasClosingEntries: curClosing.hasClosingEntries,
    currentUnbookedResult,
    priorUnbookedResult,
    unclosedPriorYears
  };
};

// Update der KPI Werte ganz oben
window.updateAccountingKPIs = function() {
  let totalAssets = 0;      // Klasse 1 (Aktiven)
  let totalLiabilities = 0; // Klasse 2 (Passiven)
  let totalRevenue = 0;     // Klasse 3 & 8 (Erträge)
  let totalExpenses = 0;    // Klasse 4, 5, 6, 7 & 8 (Aufwände)
  
  window._bhKontenrahmen.forEach(acc => {
    const cat = bhGetAccountCategory(acc);
    const balance = Number(acc._endsaldo || 0);
    
    if (cat.main === 'Aktiven') {
      totalAssets += balance;
    } else if (cat.main === 'Passiven') {
      totalLiabilities += balance;
    } else if (cat.main === 'Ertrag') {
      totalRevenue += balance;
    } else if (cat.main === 'Aufwand') {
      totalExpenses += balance;
    }
  });
  
  const netIncome = totalRevenue - totalExpenses;
  const eqSummary = window.bhGetEquityResultSummary(window._bhYear);
  const totalPassivenWithIncome = totalLiabilities + eqSummary.priorUnbookedResult + eqSummary.currentUnbookedResult;
  
  const aktEl = document.getElementById('bh-kpi-aktiven');
  const pasEl = document.getElementById('bh-kpi-passiven');
  const profEl = document.getElementById('bh-kpi-profit');
  const profCard = document.getElementById('bh-kpi-profit-card');
  const profLabel = document.getElementById('bh-kpi-profit-label');
  
  if (aktEl) aktEl.innerHTML = '<span class="currency-label">CHF</span> ' + fmtChf(totalAssets).replace('CHF ', '');
  if (pasEl) pasEl.innerHTML = '<span class="currency-label">CHF</span> ' + fmtChf(totalPassivenWithIncome).replace('CHF ', '');
  
  if (profEl) {
    profEl.innerHTML = '<span class="currency-label">CHF</span> ' + fmtChf(Math.abs(netIncome)).replace('CHF ', '');
    if (netIncome >= 0) {
      profEl.className = 'fw-bold mt-1 mb-0 text-success';
      if (profCard) {
        profCard.className = 'bh-metric-card success shadow-sm';
      }
      if (profLabel) profLabel.textContent = `Netto-Gewinn (${window._bhYear})`;
    } else {
      profEl.className = 'fw-bold mt-1 mb-0 text-danger';
      if (profCard) {
        profCard.className = 'bh-metric-card danger shadow-sm';
      }
      if (profLabel) profLabel.textContent = `Netto-Verlust (${window._bhYear})`;
    }
  }
};

// Swiss KMU Gliederungs-Zuordnung unter Berücksichtigung der Google Tabelle (Kontenrahmen)
window.bhGetAccountCategory = function(account) {
  if (!account) return { main: 'Unbekannt', sub: 'Sonstige', detail: 'Sonstige Konten' };

  const codeStr = String(account.konto || '').trim();
  const rawKlasse = String(account.klasse || '').trim();
  const kLower = rawKlasse.toLowerCase();
  const bezLower = String(account.bezeichnung || '').toLowerCase();
  
  // 1. Zuerst die explizite Klassifizierung aus der Google Tabelle prüfen
  let explicitMain = null;
  if (kLower.startsWith('akt') || rawKlasse === '1') explicitMain = 'Aktiven';
  else if (kLower.startsWith('pas') || rawKlasse === '2') explicitMain = 'Passiven';
  else if (kLower.startsWith('ert') || rawKlasse === '3') explicitMain = 'Ertrag';
  else if (kLower.startsWith('auf') || ['4', '5', '6', '7'].includes(rawKlasse)) explicitMain = 'Aufwand';
  else if (kLower.startsWith('abs') || rawKlasse === '9') explicitMain = 'Abschluss';

  // Klasse 8 Fallback / Erkennung (In KMU Klasse 8 gibt es Aufwand & Ertrag)
  if (!explicitMain && (rawKlasse === '8' || codeStr.startsWith('8'))) {
    if (bezLower.includes('ertrag') || codeStr.startsWith('81') || codeStr.startsWith('857')) {
      explicitMain = 'Ertrag';
    } else {
      explicitMain = 'Aufwand';
    }
  }

  const k = codeStr[0]; // 1. Ziffer der Kontonummer
  
  // Bestimme Hauptkategorie, Subkategorie und Detail basierend auf Schweizer KMU
  if (explicitMain === 'Aktiven' || (!explicitMain && k === '1')) {
    let sub = 'Umlaufvermögen';
    let detail = 'Übrige kurzfristige Forderungen';
    if (codeStr.startsWith('10')) {
      sub = 'Umlaufvermögen';
      detail = 'Flüssige Mittel';
    } else if (codeStr.startsWith('110')) {
      sub = 'Umlaufvermögen';
      detail = 'Forderungen aus Lieferungen und Leistungen';
    } else if (codeStr.startsWith('114')) {
      sub = 'Umlaufvermögen';
      detail = 'Übrige kurzfristige Forderungen';
    } else if (codeStr.startsWith('13') || codeStr.startsWith('119')) {
      sub = 'Umlaufvermögen';
      detail = 'Transitorische Aktiven / Transitkonten';
    } else if (codeStr.startsWith('14') || codeStr.startsWith('15')) {
      sub = 'Anlagevermögen';
      detail = 'Mobile Sachanlagen';
    }
    return { main: 'Aktiven', sub, detail };
  }
  
  if (explicitMain === 'Passiven' || (!explicitMain && k === '2')) {
    let sub = 'Kurzfristiges Fremdkapital';
    let detail = 'Verbindlichkeiten aus Lieferungen und Leistungen';
    if (codeStr.startsWith('200') || codeStr.startsWith('2000')) {
      sub = 'Kurzfristiges Fremdkapital';
      detail = 'Verbindlichkeiten aus Lieferungen und Leistungen';
    } else if (codeStr.startsWith('203')) {
      sub = 'Kurzfristiges Fremdkapital';
      detail = 'Noch nicht verbucht (Kreditoren)';
    } else if (codeStr.startsWith('24')) {
      sub = 'Langfristiges Fremdkapital';
      detail = 'Langfristiges Fremdkapital';
    } else if (codeStr.startsWith('28') || codeStr.startsWith('29')) {
      sub = 'Eigenkapital';
      detail = 'Grund-, Gesellschafter- oder Stiftungskapital';
    }
    return { main: 'Passiven', sub, detail };
  }
  
  if (explicitMain === 'Ertrag' || (!explicitMain && k === '3')) {
    let sub = 'Dienstleistungen';
    let detail = 'Beiträge Mitglieder';
    if (codeStr.startsWith('341')) {
      sub = 'Dienstleistungen';
      detail = 'Beiträge Mitglieder';
    } else if (codeStr.startsWith('342')) {
      sub = 'Dienstleistungen';
      detail = 'Beiträge Öffentlicher Bereich';
    } else if (codeStr.startsWith('361')) {
      sub = 'Übrige Erlöse aus Lieferungen und Leistungen';
      detail = 'Erträge aus Veranstaltungen';
    } else if (codeStr.startsWith('365')) {
      sub = 'Übrige Erlöse aus Lieferungen und Leistungen';
      detail = 'Diverse betriebliche Erträge';
    } else if (codeStr.startsWith('34')) {
      sub = 'Dienstleistungen';
      detail = 'Dienstleistungen Erträge';
    } else if (k === '8' || codeStr.startsWith('8')) {
      sub = 'Betriebsfremder, ausserordentlicher Ertrag';
      if (codeStr.startsWith('810') || codeStr.startsWith('811')) {
        detail = 'Finanzertrag / Zinsertrag';
      } else {
        detail = 'Ausserordentlicher Ertrag';
      }
    } else {
      sub = 'Übrige Erlöse aus Lieferungen und Leistungen';
      detail = 'Diverse betriebliche Erträge';
    }
    return { main: 'Ertrag', sub, detail };
  }
  
  if (k === '4') {
    let sub = 'Materialaufwand';
    let detail = 'Materialaufwand Wirtschaft';
    if (codeStr.startsWith('40')) {
      sub = 'Materialaufwand Wirtschaft';
      detail = 'Materialaufwand Wirtschaft';
    } else if (codeStr.startsWith('41')) {
      sub = 'Schiessbetrieb';
      detail = 'Schiessbetrieb';
    } else if (codeStr.startsWith('42')) {
      sub = 'Jungschützen';
      detail = 'Jungschützen';
    } else if (codeStr.startsWith('441')) {
      sub = 'Aufwand für bezogene Dienstleistungen';
      detail = 'Beiträge';
    } else if (codeStr.startsWith('442')) {
      sub = 'Aufwand für bezogene Dienstleistungen';
      detail = 'G50m';
    } else if (codeStr.startsWith('443')) {
      sub = 'Aufwand für bezogene Dienstleistungen';
      detail = 'G10m & Meisterschaften';
    } else if (codeStr.startsWith('44')) {
      sub = 'Aufwand für bezogene Dienstleistungen';
      detail = 'Beiträge';
    }
    return { main: 'Aufwand', sub, detail };
  }

  if (k === '5') {
    let sub = 'Personalaufwand';
    let detail = 'Entschädigungen Vorstand / Übriges';
    if (codeStr.startsWith('50')) {
      sub = 'Personalaufwand';
      detail = 'Entschädigungen';
    }
    return { main: 'Aufwand', sub, detail };
  }
  
  if (k === '6') {
    let sub = 'Sonstiger betrieblicher Aufwand';
    let detail = 'Unterhalt Gebäude & Umgebung';
    if (codeStr.startsWith('60')) {
      sub = 'Sonstiger betrieblicher Aufwand';
      detail = 'Unterhalt Gebäude & Umgebung';
    } else if (codeStr.startsWith('61') || codeStr.startsWith('63')) {
      sub = 'Sonstiger betrieblicher Aufwand';
      detail = 'Versicherungen';
    } else if (codeStr.startsWith('62') || codeStr.startsWith('64')) {
      sub = 'Sonstiger betrieblicher Aufwand';
      detail = 'Energie- und Entsorgungsaufwand';
    } else if (codeStr.startsWith('65')) {
      sub = 'Sonstiger betrieblicher Aufwand';
      detail = 'Verwaltungs- und Informatikaufwand';
    } else if (codeStr.startsWith('67')) {
      sub = 'Sonstiger betrieblicher Aufwand';
      detail = 'Sonstiger betrieblicher Aufwand';
    } else if (codeStr.startsWith('690')) {
      sub = 'Sonstiger betrieblicher Aufwand';
      detail = 'Finanzaufwand';
    } else if (codeStr.startsWith('695')) {
      sub = 'Sonstiger betrieblicher Aufwand';
      detail = 'Finanzertrag';
    } else if (codeStr.startsWith('69')) {
      sub = 'Sonstiger betrieblicher Aufwand';
      detail = 'Finanzaufwand';
    }
    return { main: 'Aufwand', sub, detail };
  }

  if (k === '7') {
    let sub = 'Betrieblicher Nebenerfolg';
    let detail = 'Finanzaufwand / Nebenerfolg';
    return { main: 'Aufwand', sub, detail };
  }
  
  if (explicitMain === 'Aufwand' || (!explicitMain && k === '8')) {
    let sub = 'Betriebsfremder Aufwand und Ertrag';
    let detail = 'Betriebsfremder Aufwand';
    if (codeStr.startsWith('89')) {
      sub = 'Direkte Steuern';
      detail = 'Kantons- und Gemeindesteuern';
    } else if (codeStr.startsWith('87')) {
      sub = 'Steuern & Abgaben';
      detail = 'Steuern';
    } else if (codeStr.startsWith('80')) {
      sub = 'Anlagenunterhalt';
      detail = 'Unterhalt & Umgebung';
    } else if (codeStr.startsWith('83')) {
      sub = 'Versicherungen';
      detail = 'Sach- & Haftpflicht';
    } else if (codeStr.startsWith('84')) {
      sub = 'Energie';
      detail = 'Energie & Wasser';
    } else if (codeStr.startsWith('85')) {
      sub = 'Betriebsfremder, ausserordentlicher Aufwand';
      detail = 'Ausserordentlicher Aufwand';
    }
    return { main: 'Aufwand', sub, detail };
  }
  
  if (explicitMain === 'Abschluss' || (!explicitMain && k === '9')) {
    return { main: 'Abschluss', sub: 'Abschluss', detail: 'Erfolgsrechnung' };
  }
  
  return { main: explicitMain || 'Unbekannt', sub: 'Sonstige', detail: 'Sonstige Konten' };
};

// Generiert Sortier-Symbole
window.bhGetSortIndicator = function(activeCol, targetCol, asc) {
  if (activeCol !== targetCol) return '<i class="fas fa-sort text-muted ms-1 small opacity-50"></i>';
  return asc ? '<i class="fas fa-sort-up text-primary ms-1"></i>' : '<i class="fas fa-sort-down text-primary ms-1"></i>';
};

// Hilfsfunktion zur Ermittlung des Buchungstyps im Frontend
window.getBuchungstyp = function(soll, haben) {
  const s = String(soll || '').trim();
  const h = String(haben || '').trim();
  
  if (s.startsWith('13') || h.startsWith('13') || s.startsWith('119') || h.startsWith('119') || s.startsWith('109') || h.startsWith('109')) {
    return 'TRANSIT';
  }

  // Zuerst im geladenen Kontenrahmen nachsehen
  const konten = window._bhKontenrahmen || [];
  const accS = konten.find(a => String(a.konto).trim() === s);
  const accH = konten.find(a => String(a.konto).trim() === h);

  if (accS || accH) {
    const catS = accS ? window.bhGetAccountCategory(accS) : null;
    const catH = accH ? window.bhGetAccountCategory(accH) : null;
    if ((catS && catS.main === 'Ertrag') || (catH && catH.main === 'Ertrag')) {
      return 'ERTRAG';
    }
    if ((catS && catS.main === 'Aufwand') || (catH && catH.main === 'Aufwand')) {
      return 'AUFWAND';
    }
  }

  // Fallback anhand Kontonummern
  if (s.startsWith('3') || h.startsWith('3') || s.startsWith('81') || h.startsWith('81') || s.startsWith('857') || h.startsWith('857')) {
    return 'ERTRAG';
  }
  if (s.startsWith('4') || h.startsWith('4') || s.startsWith('5') || h.startsWith('5') || s.startsWith('6') || h.startsWith('6') || s.startsWith('7') || h.startsWith('7') || s.startsWith('8') || h.startsWith('8')) {
    return 'AUFWAND';
  }
  if (s.startsWith('100') || h.startsWith('100')) {
    return 'KASSE';
  }
  if (s.startsWith('102') || h.startsWith('102')) {
    return 'BANK';
  }
  if (s.startsWith('110') || h.startsWith('110')) {
    return 'DEBITOR';
  }
  return 'TRANSIT';
};

// Ermittelt den effektiven Buchungstyp eines Journal-Eintrags resilient gegen veraltete TRANSIT-Defaults
window.bhResolveItemBuchungstyp = function(item) {
  if (!item) return 'TRANSIT';
  const s = String(item.konto_soll || '').trim();
  const h = String(item.konto_haben || '').trim();
  const isGenuineTransit = (s.startsWith('109') || h.startsWith('109') || s.startsWith('119') || h.startsWith('119') || s.startsWith('13') || h.startsWith('13'));
  if (item.buchungstyp && (item.buchungstyp !== 'TRANSIT' || isGenuineTransit)) {
    return item.buchungstyp;
  }
  return typeof window.getBuchungstyp === 'function' ? window.getBuchungstyp(s, h) : (item.buchungstyp || 'TRANSIT');
};
