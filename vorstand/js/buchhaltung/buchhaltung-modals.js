// =====================================================================
// MODUL: BUCHHALTUNG & KMU-FINANZBERICHTE - MODALS & ACTIONS
// =====================================================================

// KONTENRAHMEN-EDITOR: MODAL ERSTELLEN ODER BEARBEITEN
window.bhOpenKontoModal = function(kontoCode, rowIndex = null) {
  if (!window.bhCanWrite()) {
    window.bhAlert('Keine Berechtigung', 'Du hast keine Berechtigung zum Bearbeiten von Konten.', 'warning');
    return;
  }
  let modalEl = document.getElementById('bhModalKonto');
  if (!modalEl) {
    modalEl = document.createElement('div');
    modalEl.id = 'bhModalKonto';
    modalEl.className = 'modal fade';
    modalEl.tabIndex = -1;
    modalEl.setAttribute('aria-hidden', 'true');
    document.body.appendChild(modalEl);
  }
  
  const prevYear = Number(window._bhYear) - 1;
  let prevYearActual = 0;
  let prevYearBudget = 0;
  let budgetVal = 0;

  let acc = null;
  if (rowIndex !== null && rowIndex !== undefined) {
    acc = (window._bhKontenrahmen || []).find(a => Number(a._rowIndex) === Number(rowIndex));
  }
  if (!acc && kontoCode) {
    acc = (window._bhKontenrahmen || []).find(a => String(a.konto).trim() === String(kontoCode).trim());
  }

  const initialCat = acc && window.bhGetAccountCategory ? window.bhGetAccountCategory(acc) : { main: 'Aktiven' };
  const isSuccessAccount = (initialCat.main === 'Ertrag' || initialCat.main === 'Aufwand');

  if (acc && isSuccessAccount) {
    const code = String(acc.konto).trim();
    const prevYearJournal = (window._bhJournal || []).filter(j => Number(j.jahr) === prevYear);
    let balanceChange = 0;
    const isAssetOrExpense = (initialCat.main === 'Aufwand');
    
    prevYearJournal.forEach(entry => {
      const soll = String(entry.konto_soll).trim();
      const haben = String(entry.konto_haben).trim();
      const amount = Number(entry.betrag || 0);
      
      if (soll === code) {
        balanceChange += isAssetOrExpense ? amount : -amount;
      }
      if (haben === code) {
        balanceChange += isAssetOrExpense ? -amount : amount;
      }
    });
    prevYearActual = balanceChange;

    const prevBud = (window._bhBudget || []).find(b => String(b.konto).trim() === code);
    prevYearBudget = prevBud ? Number(prevBud['budget_' + prevYear] || 0) : 0;

    const bud = (window._bhBudget || []).find(b => String(b.konto).trim() === code);
    budgetVal = bud ? Number(bud['budget_' + window._bhYear] || 0) : 0;

    if (budgetVal === 0) {
      budgetVal = prevYearActual !== 0 ? prevYearActual : prevYearBudget;
    }
  }

  modalEl.innerHTML = `
    <div class="modal-dialog modal-dialog-centered modal-dialog-scrollable">
      <div class="modal-content border-0 rounded-4 shadow" style="background: linear-gradient(135deg, rgba(255,255,255,0.98) 0%, rgba(245,248,252,0.98) 100%); backdrop-filter: blur(15px);">
        <div class="modal-header bg-primary text-white border-0 py-3 rounded-top-4">
          <h5 class="modal-title fw-bold" id="bh-konto-modal-title">Sachkonto bearbeiten</h5>
          <button type="button" class="btn-close btn-close-white" data-bs-dismiss="modal" aria-label="Schliessen"></button>
        </div>
        <div class="modal-body p-4">
          <form id="bh-konto-form" onsubmit="bhSaveKonto(event)">
            <input type="hidden" id="bhk-mode" value="new">
            <input type="hidden" id="bhk-orig-konto" value="">
            <input type="hidden" id="bhk-row-index" value="">
            
            <div class="mb-3">
              <label class="form-label fw-bold small text-muted d-flex justify-content-between align-items-center">
                <span>Kontonummer (4-stellig)</span>
                <span class="badge bg-light text-secondary border fw-normal" id="bhk-konto-badge">KMU-Nummer</span>
              </label>
              <input type="text" class="form-control fw-bold" id="bhk-konto" required placeholder="z.B. 1000" pattern="^[0-9]{4}$" title="Bitte eine 4-stellige Nummer eingeben.">
              <div class="form-text text-muted small">Eindeutiger 4-stelliger Nummernschlüssel nach Schweizer KMU.</div>
            </div>
            
            <div class="mb-3">
              <label class="form-label fw-bold small text-muted">Bezeichnung</label>
              <input type="text" class="form-control" id="bhk-bezeichnung" required placeholder="z.B. PostFinance">
            </div>
            
            <div class="mb-3">
              <label class="form-label fw-bold small text-muted">Klassifizierung (Klasse)</label>
              <select class="form-select" id="bhk-klasse" required onchange="const w = document.getElementById('bhk-budget-wrapper'); if (w) w.style.display = (this.value === 'Ertrag' || this.value === 'Aufwand') ? '' : 'none';">
                <option value="Aktiven">1 - Aktiven (Vermögenswerte)</option>
                <option value="Passiven">2 - Passiven (Fremd- & Eigenkapital)</option>
                <option value="Ertrag">3 - Ertrag (Erlöse / Einnahmen)</option>
                <option value="Aufwand">4-8 - Aufwand (Betrieblich / Personal / Sonstiges)</option>
                <option value="Abschluss">9 - Abschluss (Erfolgsrechnung / Bilanz)</option>
              </select>
            </div>
            
            <div class="mb-3">
              <label class="form-label fw-bold small text-muted">Eröffnungssaldo (CHF)</label>
              <div class="input-group">
                <span class="input-group-text bg-light fw-bold text-muted">CHF</span>
                <input type="number" step="0.01" class="form-control fw-bold" id="bhk-eroeffnungssaldo" required value="0.00">
              </div>
            </div>

            <div class="mb-4 bg-light p-3 rounded-3 border border-light shadow-sm" id="bhk-budget-wrapper" style="${isSuccessAccount ? '' : 'display:none;'}">
              <label class="form-label fw-bold small text-dark d-flex justify-content-between align-items-center mb-2">
                <span>Budget für das Jahr ${window._bhYear} (CHF)</span>
                <span class="text-secondary small fw-normal" style="cursor: pointer; user-select: none;" onclick="document.getElementById('bhk-budget').value = ${Math.round(prevYearActual)}; return false;" title="Klicken, um Vorjahres-Ist als Basis einzusetzen">
                  Vorjahres-Ist (${prevYear}): <span class="fw-bold text-primary">${fmtChf(prevYearActual)} 📋</span>
                </span>
              </label>
              <div class="input-group">
                <span class="input-group-text bg-white fw-bold text-secondary"><i class="fas fa-chart-pie me-1"></i> CHF</span>
                <input type="number" step="1" class="form-control fw-bold bg-white" id="bhk-budget" value="${Math.round(budgetVal)}">
              </div>
              <div class="form-text text-muted small d-flex justify-content-between mt-1">
                <span>Wird im Controlling verwendet (nur Ertrags- &amp; Aufwandskonten).</span>
                <span>Vorjahres-Budget: ${prevYearBudget > 0 ? fmtChf(prevYearBudget) : 'keines'}</span>
              </div>
            </div>
            
            <div class="d-grid">
              <button type="submit" class="btn btn-success py-2.5 fw-bold rounded-3 shadow-sm" id="bhk-submit-btn">
                <i class="fas fa-check-circle me-1"></i> Sachkonto speichern
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  `;
  
  const titleEl = document.getElementById('bh-konto-modal-title');
  const modeEl = document.getElementById('bhk-mode');
  const origKontoEl = document.getElementById('bhk-orig-konto');
  const rowIndexEl = document.getElementById('bhk-row-index');
  const kontoEl = document.getElementById('bhk-konto');
  const bezeichnungEl = document.getElementById('bhk-bezeichnung');
  const klasseEl = document.getElementById('bhk-klasse');
  const saldoEl = document.getElementById('bhk-eroeffnungssaldo');
  const kontoBadge = document.getElementById('bhk-konto-badge');
  
  if (acc) {
    titleEl.textContent = 'Sachkonto bearbeiten';
    modeEl.value = 'edit';
    origKontoEl.value = acc.konto || '';
    rowIndexEl.value = acc._rowIndex || '';
    kontoEl.value = acc.konto || '';
    if (kontoBadge) kontoBadge.textContent = 'Zeile ' + (acc._rowIndex || 'Vorhanden');
    
    bezeichnungEl.value = acc.bezeichnung || '';
    
    const cat = window.bhGetAccountCategory ? window.bhGetAccountCategory(acc) : { main: 'Aktiven' };
    klasseEl.value = cat.main || 'Aktiven';
    
    saldoEl.value = Number(acc.eroeffnungssaldo || 0).toFixed(2);
  } else {
    titleEl.textContent = 'Neues Sachkonto anlegen';
    modeEl.value = 'new';
    origKontoEl.value = '';
    rowIndexEl.value = '';
    kontoEl.value = '';
    if (kontoBadge) kontoBadge.textContent = 'Neu';
    bezeichnungEl.value = '';
    klasseEl.value = 'Aktiven';
    saldoEl.value = '0.00';
  }
  
  const modal = bootstrap.Modal.getOrCreateInstance(modalEl);
  modal.show();
};

// API POST-Request zum Speichern des Kontos und des Budgets
window.bhSaveKonto = async function(event) {
  event.preventDefault();
  
  const payload = {
    action: 'saveKonto',
    konto: document.getElementById('bhk-konto').value.trim(),
    orig_konto: document.getElementById('bhk-orig-konto') ? document.getElementById('bhk-orig-konto').value.trim() : '',
    _rowIndex: document.getElementById('bhk-row-index') ? document.getElementById('bhk-row-index').value.trim() : '',
    bezeichnung: document.getElementById('bhk-bezeichnung').value.trim(),
    klasse: document.getElementById('bhk-klasse').value,
    eroeffnungssaldo: Number(document.getElementById('bhk-eroeffnungssaldo').value || 0)
  };

  const isSuccessAccount = (payload.klasse === 'Ertrag' || payload.klasse === 'Aufwand');
  const budgetInputEl = document.getElementById('bhk-budget');
  const budgetVal = isSuccessAccount && budgetInputEl ? Number(budgetInputEl.value || 0) : null;
  
  const runSave = async () => {
    const supa = (typeof getBuchhaltungSupabaseClient === 'function') ? getBuchhaltungSupabaseClient() : window.supabaseClient;
    if (!window.bhCanWrite()) {
      await window.bhAlert('Keine Berechtigung', 'Du hast keine Berechtigung zum Bearbeiten von Konten.', 'warning');
      return;
    }
    if (!supa) {
      throw new Error('Supabase-Verbindung nicht verfügbar.');
    }

    const accObj = {
      konto: payload.konto,
      bezeichnung: payload.bezeichnung,
      klasse: payload.klasse,
      eroeffnungssaldo: payload.eroeffnungssaldo
    };
    const { error: accErr } = await supa.from('accounting_accounts').upsert(accObj, { onConflict: 'konto' });
    if (accErr) throw accErr;

    if (isSuccessAccount && budgetVal !== null) {
      const { error: budErr } = await supa.from('accounting_budgets').upsert({
        konto: payload.konto,
        jahr: Number(window._bhYear || new Date().getFullYear()),
        betrag: budgetVal
      }, { onConflict: 'konto,jahr' });
      if (budErr) throw budErr;
    }

    const successMsg = isSuccessAccount
      ? `🎉 Sachkonto ${payload.konto} (${payload.bezeichnung}) und Budget erfolgreich gespeichert!`
      : `🎉 Sachkonto ${payload.konto} (${payload.bezeichnung}) erfolgreich gespeichert!`;
    if (typeof showSuccess === 'function') {
      showSuccess(successMsg);
    } else {
      await window.bhAlert('Gespeichert', successMsg, 'success');
    }
    
    const modalEl = document.getElementById('bhModalKonto');
    if (modalEl) {
      const modal = bootstrap.Modal.getInstance(modalEl);
      if (modal) modal.hide();
    }
    document.querySelectorAll('.modal-backdrop').forEach(b => b.remove());
    document.body.classList.remove('modal-open');
    document.body.style.removeProperty('padding-right');
    document.body.style.removeProperty('overflow');
    
    await loadBuchhaltungData(true, true);
  };

  try {
    if (window.UIButtonKit && typeof window.UIButtonKit.withLoading === 'function') {
      await window.UIButtonKit.withLoading('#bhk-submit-btn', runSave);
    } else {
      await runSave();
    }
  } catch (err) {
    await window.bhAlert('Fehler beim Speichern', 'Fehler beim Speichern: ' + (err.message || err), 'danger');
  }
};

// Deaktivierte Lösch-Aktion für Sachkonten
window.bhDeleteKonto = async function(kontoCode) {
  await window.bhAlert('Löschen nicht möglich', `Sachkonto ${bhEscHtml(kontoCode)} kann nicht gelöscht werden, da es mit historischen Transaktionen verknüpft sein könnte. Falls es ungenutzt ist, wende dich bitte an den Systemadministrator.`, 'info');
};

// Automatische Belegnummern-Generierung nach Konto (Kasse_2026-001, B_Zahl_2026-xxx, ZA-2026-xxx, etc.)
window.bhGetNextJournalBelegNr = function(year, prefix = 'Kasse_') {
  const y = Number(year || window._bhYear || new Date().getFullYear());
  const cleanPrefix = String(prefix || 'BEL-').replace(/[-_]$/, '');
  if (cleanPrefix.toUpperCase() === 'ZA' && typeof window.bhGetNextPaymentOrderNr === 'function') {
    return window.bhGetNextPaymentOrderNr(y);
  }
  const altPattern = (cleanPrefix === 'B_Spar') ? '(?:B_Spar|B_Geno)' : cleanPrefix;
  const regex = new RegExp(`^${altPattern}[-_]${y}[-_](\\d+)`, 'i');
  let maxSeq = 0;
  (window._bhJournal || []).forEach(j => {
    if (Number(j.jahr) === y && j.beleg_nr) {
      const m = String(j.beleg_nr).match(regex);
      if (m) {
        const num = parseInt(m[1], 10);
        if (!isNaN(num) && num > maxSeq) maxSeq = num;
      }
    }
  });
  const delimiter = (cleanPrefix.startsWith('B_') || cleanPrefix === 'Kasse') ? '_' : '-';
  return `${cleanPrefix}${delimiter}${y}-${String(maxSeq + 1).padStart(3, '0')}`;
};

window.bhGetNextPaymentOrderNr = function(year) {
  const y = Number(year || window._bhYear || new Date().getFullYear());
  const regex = new RegExp(`^ZA[-_]${y}[-_](\\d+)`, 'i');
  let maxSeq = 0;
  (window._bhPaymentOrders || []).forEach(po => {
    if (po.order_nr) {
      const m = String(po.order_nr).match(regex);
      if (m) {
        const num = parseInt(m[1], 10);
        if (!isNaN(num) && num > maxSeq) maxSeq = num;
      }
    }
  });
  return `ZA-${y}-${String(maxSeq + 1).padStart(3, '0')}`;
};

// Prüft vor dem Insert gegen Supabase & lokalen Cache, ob eine ZA-Nummer bereits vergeben ist,
// und vergibt bei Kollision automatisch die nächste freie ZA-YYYY-xxx Nummer.
window.bhFormatSplitSuffix = function(index) {
  let n = Math.max(0, Number(index) || 0);
  let suffix = '';
  do {
    suffix = String.fromCharCode(97 + (n % 26)) + suffix;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return suffix;
};

window.bhGetClubBankIbanForKonto = function(konto) {
  const c = String(konto || '1020').trim();
  if (c === '1021') return 'CH2880808005332187861'; // Wirtschaftskonto
  if (c === '1022') return 'CH8180808003078851299'; // Sparkonto
  return 'CH0680808003633131892'; // Zahlungskonto (1020)
};

window.bhGetClubBankLabel = function(konto) {
  const c = String(konto || '1020').trim();
  if (c === '1021') return '1021 Wirtschaftskonto (CH28 …)';
  if (c === '1022') return '1022 Sparkonto (CH81 …)';
  return '1020 Zahlungskonto (CH06 …)';
};

window.bhIsDuplicateKeyError = function(err) {
  if (!err) return false;
  const code = String(err.code || err?.cause?.code || '');
  const msg = String(err.message || err.details || '');
  return code === '23505' || /duplicate key|unique constraint/i.test(msg);
};

window.bhReserveAtomicBelegNr = async function(year, prefix, supaClient) {
  const y = Number(year || window._bhYear || new Date().getFullYear());
  const pfx = String(prefix || 'BEL-').trim();
  const supa = supaClient || ((typeof getBuchhaltungSupabaseClient === 'function') ? getBuchhaltungSupabaseClient() : window.supabaseClient);
  if (!supa || typeof supa.rpc !== 'function') {
    throw new Error('Supabase RPC für atomare Belegnummernvergabe ist nicht verfügbar.');
  }
  const { data, error } = await supa.rpc('fn_next_accounting_beleg_nr', {
    p_jahr: y,
    p_prefix: pfx
  });
  if (error || !data) {
    throw new Error(`Atomare Belegnummer (${pfx}${y}) konnte nicht reserviert werden: ${error?.message || 'Leere Antwort'}`);
  }
  return String(data).trim();
};

window.bhReserveAtomicBelegNrsBatch = async function(year, prefix, count, supaClient) {
  const y = Number(year || window._bhYear || new Date().getFullYear());
  const cnt = Math.max(0, Number(count) || 0);
  if (cnt === 0) return [];
  const pfx = String(prefix || 'BEL-').trim();
  const supa = supaClient || ((typeof getBuchhaltungSupabaseClient === 'function') ? getBuchhaltungSupabaseClient() : window.supabaseClient);
  if (!supa || typeof supa.rpc !== 'function') {
    throw new Error('Supabase RPC für atomare Batch-Belegnummernvergabe ist nicht verfügbar.');
  }
  const { data, error } = await supa.rpc('fn_reserve_accounting_beleg_nrs', {
    p_jahr: y,
    p_prefix: pfx,
    p_count: cnt
  });
  if (error || !Array.isArray(data) || data.length !== cnt) {
    throw new Error(`Atomare Batch-Belegnummern (${pfx}${y}, Anzahl ${cnt}) konnten nicht reserviert werden: ${error?.message || 'Unvollständige Antwort'}`);
  }
  return data.map(v => String(v).trim());
};

window.bhInsertJournalWithRetry = async function(supaClient, options) {
  const opts = options || {};
  const supa = supaClient || ((typeof getBuchhaltungSupabaseClient === 'function') ? getBuchhaltungSupabaseClient() : window.supabaseClient);
  if (!supa) throw new Error('Supabase-Client nicht verfügbar.');
  const year = Number(opts.year || window._bhYear || new Date().getFullYear());
  const prefix = String(opts.prefix || 'BEL-').trim();
  const explicitBelegNr = String(opts.explicitBelegNr || '').trim();
  const maxRetries = Math.max(1, Number(opts.maxRetries || 3));
  const buildRows = opts.buildRows;
  if (typeof buildRows !== 'function') {
    throw new Error('bhInsertJournalWithRetry benötigt eine buildRows-Funktion.');
  }

  let lastErr = null;
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    const useExplicit = Boolean(explicitBelegNr) && attempt === 1;
    const baseBelegNr = useExplicit
      ? explicitBelegNr
      : await window.bhReserveAtomicBelegNr(year, prefix, supa);
    const rows = buildRows(baseBelegNr, attempt);
    if (!Array.isArray(rows) || rows.length === 0) {
      throw new Error('Keine Buchungszeilen zum Speichern übergeben.');
    }
    const { data, error } = await supa.from('accounting_journal').insert(rows).select();
    if (!error) {
      return { baseBelegNr, data: data || rows };
    }
    lastErr = error;
    if (!window.bhIsDuplicateKeyError(error) || useExplicit) {
      throw error;
    }
    console.warn(`[Belegnummer] SQLSTATE 23505 Kollision bei ${baseBelegNr}, Retry ${attempt}/${maxRetries}...`);
  }
  throw new Error(lastErr?.message || `Buchung konnte nach ${maxRetries} Versuchen wegen Belegnummern-Kollision (23505) nicht gespeichert werden.`);
};

window.bhInsertPaymentOrderWithRetry = async function(supaClient, orderPayload, maxRetries = 3) {
  const supa = supaClient || ((typeof getBuchhaltungSupabaseClient === 'function') ? getBuchhaltungSupabaseClient() : window.supabaseClient);
  if (!supa) throw new Error('Supabase-Client nicht verfügbar.');
  const basePayload = { ...(orderPayload || {}) };
  const year = Number(basePayload.jahr || window._bhYear || new Date().getFullYear());
  const retries = Math.max(1, Number(maxRetries || 3));

  let lastErr = null;
  for (let attempt = 1; attempt <= retries; attempt++) {
    const orderNr = await window.bhReserveAtomicBelegNr(year, 'ZA-', supa);
    const payload = { ...basePayload, order_nr: orderNr };
    const { data, error } = await supa.from('accounting_payment_orders').insert(payload).select().single();
    if (!error) {
      return data || payload;
    }
    lastErr = error;
    if (!window.bhIsDuplicateKeyError(error)) {
      throw new Error(error.message || 'Fehler beim Speichern des Zahlungsauftrags');
    }
    console.warn(`[Zahlungsauftrag] SQLSTATE 23505 Kollision bei ${orderNr}, Retry ${attempt}/${retries}...`);
  }
  throw new Error(lastErr?.message || `Zahlungsauftrag konnte nach ${retries} Versuchen wegen Nummern-Kollision (23505) nicht gespeichert werden.`);
};

window.bhResolveSafePaymentOrderNr = async function(year, _candidateNr, supaClient) {
  return await window.bhReserveAtomicBelegNr(year, 'ZA-', supaClient);
};

window.bhDetermineAutoBelegPrefix = function(soll, haben, typ) {
  const s = String(soll || '').trim();
  const h = String(haben || '').trim();
  const t = String(typ || '').trim();

  // Bei Bankauszahlungen an Mitglieder / Lieferanten: Zahlungsauftrag ZA-
  if (t === 'Überweisung') return 'ZA-';

  // Prio 1: Bankkonten (Zahlungskonto 1020, Wirtschaft 1021, Anteilschein/Geno 1022)
  if (s === '1020' || h === '1020') return 'B_Zahl_';
  if (s === '1021' || h === '1021') return 'B_Wirt_';
  if (s === '1022' || h === '1022') return 'B_Spar_';

  // Prio 2: Kasse (Konto 1000 oder Aktionstyp Kassa)
  if (s === '1000' || h === '1000' || t === 'Kassa') return 'Kasse_';

  // Prio 3: Allgemeine manuelle Belege (z.B. Umbuchungen, Abschreibungen)
  return 'BEL-';
};

// Ermittelt den Basis-Belegstamm ohne Alpha-Suffix a..z, aa..az (z.B. Kasse_2026-004a -> Kasse_2026-004, B_Zahl_2026-128aa -> B_Zahl_2026-128)
// Sonderbelege ohne Zahlen-Suffix (z.B. "Abschluss") bleiben unverändert!
window.bhGetSplitBaseBeleg = function(belegNr) {
  if (!belegNr) return '';
  const str = String(belegNr).trim();
  const m = str.match(/^(.*?-\d+)[a-z]{1,2}$/i);
  return m ? m[1] : str;
};

// ---------------------------------------------------------------------
// Berechnet das Netto-Total eines Split-Verbunds bezogen auf das massgebliche Anker-Konto
// (z.B. Bank 1020 bei B_Zahl_, Kasse 1000 bei Kasse_). Berücksichtigt Abzüge/Minderungen im Haben!
// ---------------------------------------------------------------------
window.bhCalcSplitGroupBalance = function(entries, baseBeleg) {
  if (!Array.isArray(entries) || entries.length === 0) {
    return { netAmount: 0, direction: 'inflow', anchorAccount: '1020', sollSum: 0, habenSum: 0 };
  }

  const strBase = String(baseBeleg || '').trim();
  let anchor = '';
  if (strBase.startsWith('B_Zahl_')) anchor = '1020';
  else if (strBase.startsWith('B_Wirt_')) anchor = '1021';
  else if (strBase.startsWith('B_Spar_') || strBase.startsWith('B_Geno_')) anchor = '1022';
  else if (strBase.startsWith('Kasse_')) anchor = '1000';

  const cleanKonto = (val) => {
    if (!val) return '';
    const s = String(val).trim();
    return s.includes('|') ? s.split('|')[0].trim() : s;
  };

  // Falls nicht über Präfix bekannt: Liquiditätskonten prüfen (1020, 1000, 1021, 1022, 1090)
  if (!anchor) {
    const liquidAccounts = ['1020', '1000', '1021', '1022', '1090', '1099'];
    for (const acc of liquidAccounts) {
      const hasAcc = entries.some(e => cleanKonto(e.konto_soll || e.kontoSoll) === acc || cleanKonto(e.konto_haben || e.kontoHaben) === acc);
      if (hasAcc) {
        anchor = acc;
        break;
      }
    }
  }

  // Falls noch immer kein Liquiditätskonto: Häufigstes Konto über alle Zeilen ermitteln
  if (!anchor) {
    const freq = {};
    entries.forEach(e => {
      const s = cleanKonto(e.konto_soll || e.kontoSoll);
      const h = cleanKonto(e.konto_haben || e.kontoHaben);
      if (s) freq[s] = (freq[s] || 0) + 1;
      if (h) freq[h] = (freq[h] || 0) + 1;
    });
    let maxCount = 0;
    Object.keys(freq).forEach(k => {
      if (freq[k] > maxCount) {
        maxCount = freq[k];
        anchor = k;
      }
    });
  }

  let sollSum = 0;
  let habenSum = 0;

  entries.forEach(e => {
    const s = cleanKonto(e.konto_soll || e.kontoSoll);
    const h = cleanKonto(e.konto_haben || e.kontoHaben);
    const amt = Math.abs(parseFloat(e.betrag !== undefined ? e.betrag : e.amount) || 0);

    if (anchor) {
      if (s === anchor && h !== anchor) {
        sollSum += amt;
      } else if (h === anchor && s !== anchor) {
        habenSum += amt;
      }
    } else {
      sollSum += amt;
    }
  });

  sollSum = Math.round(sollSum * 100) / 100;
  habenSum = Math.round(habenSum * 100) / 100;

  if (anchor && (sollSum > 0 || habenSum > 0)) {
    const netAmount = Math.round(Math.abs(sollSum - habenSum) * 100) / 100;
    const direction = sollSum >= habenSum ? 'inflow' : 'outflow';
    return {
      netAmount,
      direction,
      anchorAccount: anchor,
      sollSum,
      habenSum
    };
  }

  // Fallback ohne Anker: Gesamtsumme
  const totalRaw = Math.round((entries.reduce((acc, e) => acc + (parseFloat(e.betrag !== undefined ? e.betrag : e.amount) || 0), 0)) * 100) / 100;
  return {
    netAmount: totalRaw,
    direction: 'inflow',
    anchorAccount: null,
    sollSum: totalRaw,
    habenSum: 0
  };
};

// =====================================================================
// AUTOCOMPLETE-WIDGET FÜR KONTOAUSWAHL (Suchbar mit Dropdown)
// =====================================================================

// CSS für Autocomplete-Dropdown (einmalig injizieren)
(function() {
  if (document.getElementById('bh-konto-ac-styles')) return;
  const style = document.createElement('style');
  style.id = 'bh-konto-ac-styles';
  style.textContent = `
    .bh-konto-ac-wrap { position: relative; width: 100%; }
    .bh-konto-ac-dropdown {
      position: fixed; z-index: 99999; min-width: 340px; max-width: 460px; max-height: 290px;
      overflow-y: auto; background: #fff; border: 1px solid rgba(0,0,0,.18);
      border-radius: 0.6rem; box-shadow: 0 12px 32px rgba(0,0,0,.22);
      display: none;
    }
    .bh-konto-ac-dropdown.show { display: block; }
    .bh-konto-ac-item {
      padding: 7px 12px; cursor: pointer; font-size: 0.85rem;
      border-bottom: 1px solid rgba(0,0,0,.04); display: flex;
      justify-content: space-between; align-items: center; gap: 8px;
    }
    .bh-konto-ac-item:last-child { border-bottom: none; }
    .bh-konto-ac-item:hover, .bh-konto-ac-item.active {
      background: rgba(13, 110, 253, 0.08);
    }
    .bh-konto-ac-item .konto-code {
      font-family: monospace; font-weight: 700; min-width: 44px;
    }
    .bh-konto-ac-item .konto-name { flex: 1; }
    .bh-konto-ac-badge {
      font-size: 0.7rem; padding: 1px 6px; border-radius: 4px; font-weight: 600;
      white-space: nowrap;
    }
    .bh-konto-ac-badge.cat-aktiven { background: #d1ecf1; color: #0c5460; }
    .bh-konto-ac-badge.cat-passiven { background: #f8d7da; color: #721c24; }
    .bh-konto-ac-badge.cat-ertrag { background: #d4edda; color: #155724; }
    .bh-konto-ac-badge.cat-aufwand { background: #fff3cd; color: #856404; }
    .bh-konto-ac-badge.cat-abschluss { background: #e2e3e5; color: #383d41; }
    .bh-konto-ac-empty {
      padding: 10px 14px; font-size: 0.82rem; color: #888; text-align: center;
    }
    .bh-konto-ac-input.is-resolved {
      border-color: #198754 !important;
      box-shadow: 0 0 0 0.15rem rgba(25, 135, 84, 0.15) !important;
    }
  `;
  document.head.appendChild(style);
})();

// Extrahiert den 4-stelligen Konto-Code aus einem Input-Wert ("1000 | Kasse" → "1000")
window.bhKontoResolveCode = function(val) {
  if (!val) return '';
  const s = String(val).trim();
  if (s.includes('|')) return s.split('|')[0].trim();
  if (/^\d{4}$/.test(s)) return s;
  const matches = typeof bhFindMatchingKonten === 'function' ? bhFindMatchingKonten(s) : [];
  return matches.length > 0 ? String(matches[0].konto).trim() : s;
};

// Formatiert einen Konto-Code zum Display-Wert ("1000" → "1000 | Kasse")
window.bhKontoFormatDisplay = function(code) {
  if (!code) return '';
  const c = String(code).trim();
  const acc = (window._bhKontenrahmen || []).find(a => String(a.konto).trim() === c);
  if (!acc) return c;
  if (window.TableKit && typeof window.TableKit.cleanKontoDisplay === 'function') {
    return window.TableKit.cleanKontoDisplay(acc.konto, acc.bezeichnung).display;
  }
  const cleanBezeichnung = String(acc.bezeichnung || '').replace(/\s*\bCH\d{2}[\s0-9A-Z]{12,}\b/gi, '').trim();
  return cleanBezeichnung ? `${acc.konto} | ${cleanBezeichnung}` : String(acc.konto);
};

// Initialisiert Autocomplete für alle .bh-konto-ac-input Felder innerhalb eines Containers
window.bhInitKontoAutocompleteForContainer = function(container) {
  if (!container) return;
  const inputs = container.querySelectorAll('input.bh-konto-ac-input');
  inputs.forEach(input => {
    if (input._bhAcAbortController) {
      try { input._bhAcAbortController.abort(); } catch (_) {}
    }
    const acCtrl = new AbortController();
    input._bhAcAbortController = acCtrl;
    const sig = { signal: acCtrl.signal };

    // Verwaiste Dropdowns entfernen & Dropdown-Container einmalig pro Input anlegen
    document.querySelectorAll('.bh-konto-ac-dropdown:not(.bh-member-ac-dropdown)').forEach(el => {
      if (el.id !== input.dataset.dropdownId && el.dataset.ownerId && !document.getElementById(el.dataset.ownerId)) {
        el.remove();
      }
    });
    let dropdown = input.dataset.dropdownId ? document.getElementById(input.dataset.dropdownId) : null;
    if (!dropdown) {
      const dropId = 'bh-drop-' + Math.random().toString(36).substring(2, 9);
      input.dataset.dropdownId = dropId;
      dropdown = document.createElement('div');
      dropdown.id = dropId;
      if (input.id) dropdown.dataset.ownerId = input.id;
      dropdown.className = 'bh-konto-ac-dropdown';
      document.body.appendChild(dropdown);
    }

    let activeIdx = -1;
    let currentMatches = [];

    const isAufwandField = (input.id.includes('konto') || (input.placeholder || '').toLowerCase().includes('aufwand'));
    const isErtragField = ((input.placeholder || '').toLowerCase().includes('ertrag'));

    const updatePos = () => {
      if (!dropdown || !dropdown.classList.contains('show')) return;
      const rect = input.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) return;
      const spaceBelow = window.innerHeight - rect.bottom;
      const dropdownHeight = 290;
      const minW = Math.max(rect.width, 340);
      const maxW = Math.min(460, window.innerWidth - 16);
      const width = Math.min(minW, maxW);
      const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));
      dropdown.style.left = left + 'px';
      dropdown.style.minWidth = width + 'px';
      dropdown.style.maxWidth = maxW + 'px';
      dropdown.style.zIndex = '99999';

      if (spaceBelow < dropdownHeight && rect.top > dropdownHeight) {
        // Nach oben öffnen wenn unten zu wenig Platz
        dropdown.style.top = Math.max(8, rect.top - dropdownHeight - 3) + 'px';
      } else {
        dropdown.style.top = (rect.bottom + 3) + 'px';
      }
    };

    const getCatClass = (acc) => {
      const cat = window.bhGetAccountCategory ? window.bhGetAccountCategory(acc) : { main: acc.klasse || '' };
      const m = (cat.main || '').toLowerCase();
      if (m.includes('aktiv')) return 'cat-aktiven';
      if (m.includes('passiv')) return 'cat-passiven';
      if (m.includes('ertrag')) return 'cat-ertrag';
      if (m.includes('aufwand')) return 'cat-aufwand';
      if (m.includes('abschluss')) return 'cat-abschluss';
      return '';
    };

    const getCatLabel = (acc) => {
      const cat = window.bhGetAccountCategory ? window.bhGetAccountCategory(acc) : { main: acc.klasse || '' };
      return cat.main || acc.klasse || '';
    };

    const renderDropdown = (query) => {
      let q = String(query || '').trim();
      if (q.includes('|')) {
        q = q.split('|')[0].trim();
      }

      const getCleanBez = (acc) => {
        if (window.TableKit && typeof window.TableKit.cleanKontoDisplay === 'function') {
          return window.TableKit.cleanKontoDisplay(acc.konto, acc.bezeichnung).bezeichnung;
        }
        return String(acc.bezeichnung || '').replace(/\s*\bCH\d{2}[\s0-9A-Z]{12,}\b/gi, '').trim();
      };

      let allKonten = [...(window._bhKontenrahmen || [])].sort((a, b) =>
        String(a.konto || '').localeCompare(String(b.konto || ''), 'de', { numeric: true })
      );
      if (isAufwandField) {
        allKonten = [...allKonten].sort((a, b) => {
          const aIs = (a.klasse || '').toLowerCase().includes('aufwand') || String(a.konto).startsWith('4') || String(a.konto).startsWith('6');
          const bIs = (b.klasse || '').toLowerCase().includes('aufwand') || String(b.konto).startsWith('4') || String(b.konto).startsWith('6');
          if (aIs && !bIs) return -1;
          if (!aIs && bIs) return 1;
          return String(a.konto || '').localeCompare(String(b.konto || ''), 'de', { numeric: true });
        });
      } else if (isErtragField) {
        allKonten = [...allKonten].sort((a, b) => {
          const aIs = (a.klasse || '').toLowerCase().includes('ertrag') || String(a.konto).startsWith('3');
          const bIs = (b.klasse || '').toLowerCase().includes('ertrag') || String(b.konto).startsWith('3');
          if (aIs && !bIs) return -1;
          if (!aIs && bIs) return 1;
          return String(a.konto || '').localeCompare(String(b.konto || ''), 'de', { numeric: true });
        });
      }

      if (!q) {
        currentMatches = allKonten;
      } else {
        currentMatches = typeof bhFindMatchingKonten === 'function' ? bhFindMatchingKonten(q) : [];
      }
      activeIdx = -1;

      if (currentMatches.length === 0 && q) {
        dropdown.innerHTML = '<div class="bh-konto-ac-empty"><i class="fas fa-search me-1"></i>Kein Konto gefunden für «' + (typeof escapeHtml === 'function' ? escapeHtml(q) : q) + '»</div>';
        dropdown.classList.add('show');
        updatePos();
        return;
      }

      dropdown.innerHTML = currentMatches.map((acc, idx) => {
        const catCls = getCatClass(acc);
        const catLabel = getCatLabel(acc);
        const cleanBez = getCleanBez(acc);
        return `<div class="bh-konto-ac-item" data-idx="${idx}" data-code="${acc.konto}">
          <span class="konto-code">${acc.konto}</span>
          <span class="konto-name">${typeof escapeHtml === 'function' ? escapeHtml(cleanBez) : cleanBez}</span>
          ${catLabel ? `<span class="bh-konto-ac-badge ${catCls}">${catLabel}</span>` : ''}
        </div>`;
      }).join('');
      dropdown.classList.add('show');
      updatePos();
    };

    const selectItem = (acc) => {
      const cleanBez = (window.TableKit && typeof window.TableKit.cleanKontoDisplay === 'function')
        ? window.TableKit.cleanKontoDisplay(acc.konto, acc.bezeichnung).bezeichnung
        : String(acc.bezeichnung || '').replace(/\s*\bCH\d{2}[\s0-9A-Z]{12,}\b/gi, '').trim();
      input.value = cleanBez ? `${acc.konto} | ${cleanBez}` : String(acc.konto);
      input.classList.add('is-resolved');
      dropdown.classList.remove('show');
      input.dispatchEvent(new Event('change', { bubbles: true }));
    };

    const highlightItem = (idx) => {
      const items = dropdown.querySelectorAll('.bh-konto-ac-item');
      items.forEach(it => it.classList.remove('active'));
      if (idx >= 0 && idx < items.length) {
        items[idx].classList.add('active');
        items[idx].scrollIntoView({ block: 'nearest' });
      }
    };

    input.addEventListener('input', () => {
      input.classList.remove('is-resolved');
      renderDropdown(input.value);
    });

    input.addEventListener('focus', () => {
      input.select();
      renderDropdown('');
    });

    input.addEventListener('click', () => {
      if (!dropdown.classList.contains('show')) {
        input.select();
        renderDropdown('');
      }
    });

    input.addEventListener('keydown', (e) => {
      if (e.isComposing) return;
      const items = dropdown.querySelectorAll('.bh-konto-ac-item');
      if (!dropdown.classList.contains('show') || items.length === 0) {
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          renderDropdown(input.value);
        }
        return;
      }

      if (e.key === 'ArrowDown') {
        e.preventDefault();
        activeIdx = Math.min(activeIdx + 1, items.length - 1);
        highlightItem(activeIdx);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        activeIdx = Math.max(activeIdx - 1, 0);
        highlightItem(activeIdx);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        if (activeIdx >= 0 && activeIdx < currentMatches.length) {
          selectItem(currentMatches[activeIdx]);
        } else if (currentMatches.length > 0) {
          selectItem(currentMatches[0]);
        }
      } else if (e.key === 'Tab') {
        if (!input.value.includes('|') && currentMatches.length > 0) {
          const target = activeIdx >= 0 ? currentMatches[activeIdx] : currentMatches[0];
          selectItem(target);
        }
        dropdown.classList.remove('show');
      } else if (e.key === 'Escape') {
        dropdown.classList.remove('show');
      }
    });

    dropdown.addEventListener('mousedown', (e) => {
      e.preventDefault();
      const item = e.target.closest('.bh-konto-ac-item');
      if (item) {
        const idx = Number(item.dataset.idx);
        if (idx >= 0 && idx < currentMatches.length) {
          selectItem(currentMatches[idx]);
        }
      }
    });

    document.addEventListener('mousedown', (e) => {
      if (!input.contains(e.target) && !dropdown.contains(e.target) && !e.target.closest?.('.bh-konto-ac-dropdown')) {
        dropdown.classList.remove('show');
      }
    }, input._bhAcAbortController ? { signal: input._bhAcAbortController.signal } : undefined);

    window.addEventListener('scroll', updatePos, input._bhAcAbortController ? { capture: true, signal: input._bhAcAbortController.signal } : true);
    window.addEventListener('resize', updatePos, input._bhAcAbortController ? { signal: input._bhAcAbortController.signal } : undefined);

    input.addEventListener('blur', () => {
      setTimeout(() => {
        const val = input.value.trim();
        if (val && !val.includes('|')) {
          const matches = typeof bhFindMatchingKonten === 'function' ? bhFindMatchingKonten(val) : [];
          if (matches.length > 0) {
            input.value = `${matches[0].konto} | ${matches[0].bezeichnung}`;
            input.classList.add('is-resolved');
            input.dispatchEvent(new Event('change', { bubbles: true }));
          }
        }
      }, 200);
    }, input._bhAcAbortController ? { signal: input._bhAcAbortController.signal } : undefined);

    if (input.value && input.value.includes('|')) {
      input.classList.add('is-resolved');
    }
  });
};

// =====================================================================
// EMPFÄNGER-AUTOCOMPLETE (Mitglieder, Externe Kontakte, Mieter, Neu) & PAIN.001
// =====================================================================
window.bhEnsureExternalContactsLoaded = async function() {
  if (Array.isArray(window._bhExternalContacts) && window._bhExternalContacts.length > 0) return window._bhExternalContacts;
  if (Array.isArray(window._externalContacts) && window._externalContacts.length > 0) {
    window._bhExternalContacts = window._externalContacts;
    return window._bhExternalContacts;
  }
  const supa = (typeof getBuchhaltungSupabaseClient === 'function') ? getBuchhaltungSupabaseClient() : window.supabaseClient;
  if (!supa) return [];
  try {
    const { data, error } = await supa.from('external_contacts').select('*').order('nachname', { ascending: true });
    if (!error && Array.isArray(data)) {
      window._bhExternalContacts = data;
      return data;
    }
  } catch (_) {}
  return [];
};

window.bhInitMemberAutocompleteForContainer = function(container) {
  if (!container) return;
  const esc = (s) => (typeof escapeHtml === 'function' ? escapeHtml(String(s ?? '')) : String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'));
  const fmtIban = (v) => (window.UIFormatKit && typeof window.UIFormatKit.formatIban === 'function' ? window.UIFormatKit.formatIban(v) : String(v || ''));

  // Falls externe Kontakte noch nicht geladen wurden (z.B. Deep-Link), einmalig nachladen
  if (!Array.isArray(window._bhExternalContacts) || window._bhExternalContacts.length === 0) {
    window.bhEnsureExternalContactsLoaded();
  }

  const inputs = container.querySelectorAll('input.bh-member-ac-input');
  inputs.forEach(input => {
    if (input._bhMemAcAbortController) {
      try { input._bhMemAcAbortController.abort(); } catch (_) {}
    }
    const memCtrl = new AbortController();
    input._bhMemAcAbortController = memCtrl;
    const sig = { signal: memCtrl.signal };

    document.querySelectorAll('.bh-member-ac-dropdown').forEach(el => {
      if (el.id !== input.dataset.dropdownId && el.dataset.ownerId && !document.getElementById(el.dataset.ownerId)) {
        el.remove();
      }
    });
    let dropdown = input.dataset.dropdownId ? document.getElementById(input.dataset.dropdownId) : null;
    if (!dropdown) {
      const dropId = 'bh-mdrop-' + Math.random().toString(36).substring(2, 9);
      input.dataset.dropdownId = dropId;
      dropdown = document.createElement('div');
      dropdown.id = dropId;
      if (input.id) dropdown.dataset.ownerId = input.id;
      dropdown.className = 'bh-konto-ac-dropdown bh-member-ac-dropdown';
      document.body.appendChild(dropdown);
    }
    const prefix = input.id.startsWith('bh-ks') ? 'bh-ks' : 'bhe';

    const updatePos = () => {
      if (!dropdown || !dropdown.classList.contains('show')) return;
      const rect = input.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) return;
      dropdown.style.left = Math.max(5, rect.left) + 'px';
      dropdown.style.minWidth = Math.max(rect.width, 400) + 'px';
      dropdown.style.maxWidth = Math.min(window.innerWidth - 10, 560) + 'px';
      dropdown.style.zIndex = '99999';
      dropdown.style.top = (rect.bottom + 3) + 'px';
    };

    const renderDropdown = (query) => {
      const rawQ = String(query || '').trim();
      const q = rawQ.toLowerCase();
      const members = window._bhMembers || [];
      const extContacts = (Array.isArray(window._bhExternalContacts) && window._bhExternalContacts.length > 0)
        ? window._bhExternalContacts
        : (Array.isArray(window._externalContacts) ? window._externalContacts : []);
      const rentals = Array.isArray(window._bhRentals) ? window._bhRentals : [];

      const memberMatches = members.filter(m => {
        if (!q) return true;
        const fn = String(m.first_name || '').toLowerCase();
        const ln = String(m.last_name || '').toLowerCase();
        const pn = String(m.person_number || '');
        return fn.includes(q) || ln.includes(q) || `${fn} ${ln}`.includes(q) || pn.includes(q);
      }).slice(0, 12);

      const extMatches = extContacts.filter(c => {
        if (!q) return true;
        const fields = [c.firma, c.abteilung, c.vorname, c.nachname, c.name, c.kategorie, c.ort, c.id].map(x => String(x || '').toLowerCase());
        return fields.some(f => f.includes(q));
      }).slice(0, 12);

      const seenRentals = new Set();
      const rentalMatches = [];
      for (const r of rentals) {
        const key = `${String(r.first_name || '').toLowerCase().trim()}|${String(r.last_name || '').toLowerCase().trim()}|${String(r.street || '').toLowerCase().trim()}`;
        if (!key.replace(/\|/g, '') || seenRentals.has(key)) continue;
        if (q) {
          const hay = `${r.first_name || ''} ${r.last_name || ''} ${r.booking_number || ''} ${r.city || ''}`.toLowerCase();
          if (!hay.includes(q)) continue;
        }
        seenRentals.add(key);
        rentalMatches.push(r);
        if (rentalMatches.length >= 8) break;
      }

      const sections = [];

      if (memberMatches.length > 0) {
        sections.push(`<div class="px-2 py-1 small fw-bold text-primary bg-light border-bottom"><i class="fas fa-user me-1"></i>Vereinsmitglieder (${memberMatches.length})</div>`);
        sections.push(memberMatches.map(m => {
          const hasIban = Boolean(m.iban && m.iban.trim());
          const addr = [m.street, `${m.post_code || ''} ${m.city || ''}`.trim()].filter(Boolean).join(', ');
          return `
            <div class="bh-konto-ac-item bh-recipient-item" data-source="member" data-pn="${esc(m.person_number)}">
              <div style="flex: 1; min-width: 0;">
                <div class="fw-bold">${esc(m.first_name)} ${esc(m.last_name)} <span class="text-muted small fw-normal font-monospace">#${esc(m.person_number)}</span></div>
                ${addr ? `<div class="small text-muted text-truncate" style="font-size: 11px;">${esc(addr)}</div>` : ''}
              </div>
              <span class="badge ${hasIban ? 'bg-success-subtle text-success border border-success' : 'bg-warning-subtle text-dark border border-warning'}" style="font-size: 10px;">
                ${hasIban ? 'IBAN hinterlegt' : 'Keine IBAN'}
              </span>
            </div>
          `;
        }).join(''));
      }

      if (extMatches.length > 0) {
        sections.push(`<div class="px-2 py-1 small fw-bold text-dark bg-light border-top border-bottom"><i class="fas fa-building me-1"></i>Externe Kontakte / Rechnungen (${extMatches.length})</div>`);
        sections.push(extMatches.map(c => {
          const isF = c.typ === 'firma' || Boolean(c.firma);
          const displayName = isF ? (c.firma || c.name || 'Firma') : ([c.vorname, c.nachname].filter(Boolean).join(' ') || c.name || 'Kontakt');
          const addr = [c.strasse, `${c.plz || ''} ${c.ort || ''}`.trim()].filter(Boolean).join(', ');
          const hasIban = Boolean(c.iban && String(c.iban).trim());
          const kat = c.kategorie || (isF ? 'Firma' : 'Extern');
          return `
            <div class="bh-konto-ac-item bh-recipient-item" data-source="external" data-ext-id="${esc(c.id)}">
              <div style="flex: 1; min-width: 0;">
                <div class="fw-bold">${esc(displayName)} <span class="badge bg-light text-secondary border ms-1" style="font-size: 9.5px;">${esc(kat)}</span></div>
                ${addr ? `<div class="small text-muted text-truncate" style="font-size: 11px;">${esc(addr)}${hasIban ? ` · ${esc(fmtIban(c.iban))}` : ''}</div>` : (hasIban ? `<div class="small text-success font-monospace" style="font-size: 11px;">${esc(fmtIban(c.iban))}</div>` : '')}
              </div>
              <span class="badge ${hasIban ? 'bg-success-subtle text-success border border-success' : 'bg-secondary-subtle text-secondary border'}" style="font-size: 10px;">
                ${hasIban ? 'IBAN hinterlegt' : 'Keine IBAN'}
              </span>
            </div>
          `;
        }).join(''));
      }

      if (rentalMatches.length > 0) {
        sections.push(`<div class="px-2 py-1 small fw-bold text-success bg-light border-top border-bottom"><i class="fas fa-home me-1"></i>Mieter / Vermietung (${rentalMatches.length})</div>`);
        sections.push(rentalMatches.map(r => {
          const displayName = [r.first_name, r.last_name].filter(Boolean).join(' ').trim();
          const addr = [r.street, `${r.post_code || ''} ${r.city || ''}`.trim()].filter(Boolean).join(', ');
          return `
            <div class="bh-konto-ac-item bh-recipient-item" data-source="rental" data-rental-id="${esc(r.id)}">
              <div style="flex: 1; min-width: 0;">
                <div class="fw-bold">${esc(displayName)}</div>
                ${addr ? `<div class="small text-muted text-truncate" style="font-size: 11px;">${esc(addr)}</div>` : ''}
              </div>
              <span class="badge bg-success-subtle text-success border border-success font-monospace" style="font-size: 10px;">
                ${esc(r.booking_number || 'Miete')}
              </span>
            </div>
          `;
        }).join(''));
      }

      if (memberMatches.length === 0 && extMatches.length === 0 && rentalMatches.length === 0) {
        sections.push('<div class="px-2.5 py-2 small text-muted border-bottom"><i class="fas fa-search me-1"></i>Kein passendes Mitglied, kein Kontakt und kein Mieter gefunden.</div>');
      }

      const manualLabel = rawQ
        ? `„${esc(rawQ)}“ als neuen / externen Empfänger erfassen`
        : 'Neuen / freien Empfänger manuell erfassen';
      sections.push(`
        <div class="bh-konto-ac-item bh-recipient-item bg-primary-subtle border-top" data-source="manual">
          <div class="fw-bold text-primary small"><i class="fas fa-user-plus me-1.5"></i>${manualLabel}</div>
        </div>
      `);

      dropdown.innerHTML = sections.join('');

      dropdown.querySelectorAll('.bh-recipient-item').forEach(item => {
        item.onmousedown = (e) => {
          e.preventDefault();
          const src = item.dataset.source;
          if (src === 'member') {
            const pn = item.dataset.pn;
            const member = (window._bhMembers || []).find(x => String(x.person_number) === String(pn));
            if (member) window.bhSelectMember(prefix, member);
          } else if (src === 'external') {
            const extId = item.dataset.extId;
            const c = extContacts.find(x => String(x.id) === String(extId));
            if (c) {
              const isF = c.typ === 'firma' || Boolean(c.firma);
              const name = isF ? (c.firma || c.name || '') : ([c.vorname, c.nachname].filter(Boolean).join(' ') || c.name || '');
              window.bhSelectRecipient(prefix, {
                source: 'external',
                externalContactId: c.id,
                typ: isF ? 'firma' : 'privat',
                category: c.kategorie || (isF ? 'Lieferant' : 'Privat'),
                firstName: isF ? '' : (c.vorname || ''),
                lastName: isF ? '' : (c.nachname || ''),
                company: isF ? (c.firma || c.name || '') : '',
                name,
                street: c.strasse || '',
                zip: c.plz || '',
                city: c.ort || '',
                iban: c.iban || ''
              });
            }
          } else if (src === 'rental') {
            const rId = item.dataset.rentalId;
            const r = rentals.find(x => String(x.id) === String(rId));
            if (r) {
              window.bhSelectRecipient(prefix, {
                source: 'rental',
                typ: 'privat',
                category: 'Mieter',
                bookingNumber: r.booking_number || '',
                firstName: r.first_name || '',
                lastName: r.last_name || '',
                company: '',
                name: [r.first_name, r.last_name].filter(Boolean).join(' ').trim(),
                street: r.street || '',
                zip: r.post_code || '',
                city: r.city || '',
                iban: ''
              });
            }
          } else if (src === 'manual') {
            window.bhStartManualRecipient(prefix, rawQ);
          }
          dropdown.classList.remove('show');
        };
      });
      dropdown.classList.add('show');
      updatePos();
    };

    input.addEventListener('focus', () => { renderDropdown(input.value); }, sig);
    input.addEventListener('input', () => {
      const nameEl = document.getElementById(`${prefix}-member-name`);
      const srcEl = document.getElementById(`${prefix}-recipient-source`);
      if (srcEl && (!srcEl.value || srcEl.value === 'manual')) {
        srcEl.value = 'manual';
        if (nameEl) nameEl.value = input.value.trim();
        window.bhUpdateRecipientCheckboxUi(prefix, 'manual', false);
        window.bhUpdateRecipientCategoryWrap(prefix);
      }
      renderDropdown(input.value);
    }, sig);
    document.addEventListener('mousedown', (e) => {
      if (!input.contains(e.target) && !dropdown.contains(e.target)) {
        dropdown.classList.remove('show');
      }
    }, sig);
    window.addEventListener('scroll', updatePos, { capture: true, signal: memCtrl.signal });
    window.addEventListener('resize', updatePos, sig);
  });
};

window.bhUpdateRecipientCategoryWrap = function(prefix) {
  const wrap = document.getElementById(`${prefix}-save-category-wrap`);
  const cbEl = document.getElementById(`${prefix}-save-iban-to-member`);
  const srcEl = document.getElementById(`${prefix}-recipient-source`);
  if (!wrap || !cbEl || !srcEl) return;
  const src = srcEl.value || '';
  const show = Boolean(cbEl.checked && (src === 'manual' || src === 'rental'));
  wrap.style.display = show ? 'inline-flex' : 'none';
};

window.bhUpdateRecipientCheckboxUi = function(prefix, source, setDefaultChecked = true) {
  const cbEl = document.getElementById(`${prefix}-save-iban-to-member`);
  const lblEl = document.getElementById(`${prefix}-save-recipient-label`);
  const catSel = document.getElementById(`${prefix}-save-category-select`);
  const typVal = document.getElementById(`${prefix}-recipient-typ`)?.value || 'privat';
  if (!cbEl || !lblEl) return;

  if (source === 'external') {
    if (setDefaultChecked) cbEl.checked = true;
    lblEl.textContent = 'IBAN bei externem Kontakt speichern falls neu';
  } else if (source === 'rental') {
    if (setDefaultChecked) cbEl.checked = false;
    lblEl.textContent = 'Als externen Kontakt speichern';
    if (catSel && setDefaultChecked) catSel.value = 'Mieter';
  } else if (source === 'manual') {
    if (setDefaultChecked) cbEl.checked = false;
    lblEl.textContent = 'Als externen Kontakt speichern';
    if (catSel && setDefaultChecked) catSel.value = (typVal === 'firma' ? 'Lieferant' : 'Privat');
  } else {
    if (setDefaultChecked) cbEl.checked = true;
    lblEl.textContent = 'IBAN bei Mitglied speichern falls neu';
  }
  window.bhUpdateRecipientCategoryWrap(prefix);
};

window.bhOnRecipientTypeChange = function(prefix, transferValues = true) {
  const typEl = document.getElementById(`${prefix}-recipient-typ`);
  const privWrap = document.getElementById(`${prefix}-recipient-privat-wrap`);
  const firmaWrap = document.getElementById(`${prefix}-recipient-firma-wrap`);
  const fnEl = document.getElementById(`${prefix}-member-firstname`);
  const lnEl = document.getElementById(`${prefix}-member-lastname`);
  const coEl = document.getElementById(`${prefix}-member-company`);
  const catSel = document.getElementById(`${prefix}-save-category-select`);
  const catEl = document.getElementById(`${prefix}-recipient-category`);
  const srcVal = document.getElementById(`${prefix}-recipient-source`)?.value || '';

  const isFirma = typEl?.value === 'firma';
  if (privWrap) privWrap.style.display = isFirma ? 'none' : '';
  if (firmaWrap) firmaWrap.style.display = isFirma ? '' : 'none';

  if (transferValues) {
    if (isFirma && coEl && !coEl.value.trim()) {
      const combined = [fnEl?.value?.trim(), lnEl?.value?.trim()].filter(Boolean).join(' ');
      if (combined) coEl.value = combined;
    } else if (!isFirma && fnEl && lnEl && !fnEl.value.trim() && !lnEl.value.trim() && coEl?.value.trim()) {
      const parts = coEl.value.trim().split(/\s+/);
      if (parts.length > 1) {
        lnEl.value = parts.pop();
        fnEl.value = parts.join(' ');
      } else {
        fnEl.value = parts[0];
      }
    }
    if (srcVal !== 'rental') {
      const defCat = isFirma ? 'Lieferant' : 'Privat';
      if (catSel) catSel.value = defCat;
      if (catEl) catEl.value = defCat;
    }
  }

  window.bhSyncRecipientDisplay(prefix);
};

window.bhSyncRecipientDisplay = function(prefix) {
  const esc = (s) => (typeof escapeHtml === 'function' ? escapeHtml(String(s ?? '')) : String(s ?? ''));
  const typ = document.getElementById(`${prefix}-recipient-typ`)?.value === 'firma' ? 'firma' : 'privat';
  const source = document.getElementById(`${prefix}-recipient-source`)?.value || '';
  const fn = (document.getElementById(`${prefix}-member-firstname`)?.value || '').trim();
  const ln = (document.getElementById(`${prefix}-member-lastname`)?.value || '').trim();
  const co = (document.getElementById(`${prefix}-member-company`)?.value || '').trim();
  const street = (document.getElementById(`${prefix}-member-street`)?.value || '').trim();
  const zip = (document.getElementById(`${prefix}-member-zip`)?.value || '').trim();
  const city = (document.getElementById(`${prefix}-member-city`)?.value || '').trim();
  const pn = (document.getElementById(`${prefix}-member-pn`)?.value || '').trim();
  const cat = (document.getElementById(`${prefix}-recipient-category`)?.value || '').trim();

  const cleanName = typ === 'firma' ? co : [fn, ln].filter(Boolean).join(' ').trim();
  const addr = [street, `${zip} ${city}`.trim()].filter(Boolean).join(', ');

  const nameEl = document.getElementById(`${prefix}-member-name`);
  const addrEl = document.getElementById(`${prefix}-member-address`);
  const searchEl = document.getElementById(`${prefix}-member-search`);
  const addrDisplayEl = document.getElementById(`${prefix}-member-address-display`);

  if (nameEl) nameEl.value = cleanName;
  if (addrEl) addrEl.value = addr;
  if (searchEl && (source === 'manual' || source === 'rental') && document.activeElement !== searchEl && cleanName) {
    searchEl.value = cleanName;
  }

  if (addrDisplayEl) {
    if (!cleanName && !addr && !source) {
      addrDisplayEl.innerText = 'Kein Empfänger ausgewählt';
      return;
    }
    let iconHtml = '<i class="fas fa-user text-primary me-1"></i>';
    let suffix = '';
    if (source === 'member' && pn) {
      suffix = ` &middot; Lizenz: #${esc(pn)}`;
    } else if (source === 'external') {
      iconHtml = '<i class="fas fa-building text-dark me-1"></i>';
      suffix = ` &middot; Extern (${esc(cat || 'Kontakt')})`;
    } else if (source === 'rental') {
      iconHtml = '<i class="fas fa-home text-success me-1"></i>';
      suffix = addrDisplayEl.dataset.bookingNr ? ` &middot; Miete ${esc(addrDisplayEl.dataset.bookingNr)}` : ' &middot; Mieter';
    } else if (source === 'manual') {
      iconHtml = typ === 'firma'
        ? '<i class="fas fa-building text-primary me-1"></i>'
        : '<i class="fas fa-user-plus text-primary me-1"></i>';
      suffix = typ === 'firma' ? ' &middot; Neue Firma' : ' &middot; Neuer Empfänger';
    }
    addrDisplayEl.innerHTML = `${iconHtml}<strong>${esc(cleanName || 'Neuer Empfänger')}</strong> &middot; ${esc(addr || 'Keine Adresse hinterlegt')}${suffix}`;
  }
};

window.bhToggleRecipientAddressFields = function(prefix, forceShow = null) {
  const wrap = document.getElementById(`${prefix}-recipient-address-fields`);
  if (!wrap) return;
  const shouldShow = (typeof forceShow === 'boolean') ? forceShow : (wrap.style.display === 'none');
  wrap.style.display = shouldShow ? 'block' : 'none';
};

window.bhStartManualRecipient = function(prefix, initialQuery = '') {
  const searchEl = document.getElementById(`${prefix}-member-search`);
  const cleanName = String(initialQuery || searchEl?.value || '').trim();
  const details = document.getElementById(`${prefix}-member-details`);
  if (details && details.style.display === 'none') {
    window.bhToggleMemberSection(prefix);
  }
  const parts = cleanName ? cleanName.split(/\s+/) : [];
  const initFirst = parts.length > 1 ? parts.slice(0, -1).join(' ') : (parts[0] || '');
  const initLast = parts.length > 1 ? parts[parts.length - 1] : '';

  window.bhSelectRecipient(prefix, {
    source: 'manual',
    typ: 'privat',
    category: 'Privat',
    firstName: initFirst,
    lastName: initLast,
    company: '',
    name: cleanName,
    street: '',
    zip: '',
    city: '',
    iban: ''
  });
  window.bhToggleRecipientAddressFields(prefix, true);
  setTimeout(() => {
    const focusTarget = !initFirst
      ? document.getElementById(`${prefix}-member-firstname`)
      : (!initLast
          ? document.getElementById(`${prefix}-member-lastname`)
          : document.getElementById(`${prefix}-member-street`));
    if (focusTarget) focusTarget.focus();
  }, 40);
};

window.bhSelectRecipient = function(prefix, rec = {}) {
  const source = rec.source || 'member';
  const typ = rec.typ === 'firma' ? 'firma' : 'privat';
  let firstName = String(rec.firstName || '').trim();
  let lastName = String(rec.lastName || '').trim();
  let company = String(rec.company || '').trim();
  let cleanName = String(rec.name || '').trim();

  if (typ === 'firma') {
    if (!company) company = cleanName;
    cleanName = company;
  } else {
    if (!firstName && !lastName && cleanName) {
      const parts = cleanName.split(/\s+/);
      if (parts.length > 1) {
        lastName = parts.pop();
        firstName = parts.join(' ');
      } else {
        firstName = parts[0];
      }
    }
    cleanName = [firstName, lastName].filter(Boolean).join(' ').trim() || cleanName;
  }

  const searchEl = document.getElementById(`${prefix}-member-search`);
  const ibanEl = document.getElementById(`${prefix}-member-iban`);
  const pnEl = document.getElementById(`${prefix}-member-pn`);
  const extIdEl = document.getElementById(`${prefix}-external-contact-id`);
  const srcEl = document.getElementById(`${prefix}-recipient-source`);
  const typEl = document.getElementById(`${prefix}-recipient-typ`);
  const catEl = document.getElementById(`${prefix}-recipient-category`);
  const catSel = document.getElementById(`${prefix}-save-category-select`);
  const fnEl = document.getElementById(`${prefix}-member-firstname`);
  const lnEl = document.getElementById(`${prefix}-member-lastname`);
  const coEl = document.getElementById(`${prefix}-member-company`);
  const nameEl = document.getElementById(`${prefix}-member-name`);
  const addrEl = document.getElementById(`${prefix}-member-address`);
  const streetEl = document.getElementById(`${prefix}-member-street`);
  const zipEl = document.getElementById(`${prefix}-member-zip`);
  const cityEl = document.getElementById(`${prefix}-member-city`);
  const addrDisplayEl = document.getElementById(`${prefix}-member-address-display`);

  if (searchEl) searchEl.value = cleanName;
  if (ibanEl) ibanEl.value = rec.iban ? String(rec.iban).trim() : '';
  if (pnEl) pnEl.value = source === 'member' ? (rec.personNumber || '') : '';
  if (extIdEl) extIdEl.value = source === 'external' ? (rec.externalContactId || '') : '';
  if (srcEl) srcEl.value = source;
  if (typEl) typEl.value = typ;
  const resolvedCat = rec.category || (source === 'rental' ? 'Mieter' : (source === 'manual' ? (typ === 'firma' ? 'Lieferant' : 'Privat') : ''));
  if (catEl) catEl.value = resolvedCat;
  if (catSel && resolvedCat) catSel.value = resolvedCat;
  if (fnEl) fnEl.value = typ === 'privat' ? firstName : '';
  if (lnEl) lnEl.value = typ === 'privat' ? lastName : '';
  if (coEl) coEl.value = typ === 'firma' ? company : '';
  if (nameEl) nameEl.value = cleanName;
  if (streetEl) streetEl.value = rec.street || '';
  if (zipEl) zipEl.value = rec.zip || '';
  if (cityEl) cityEl.value = rec.city || '';

  const addr = [rec.street, `${rec.zip || ''} ${rec.city || ''}`.trim()].filter(Boolean).join(', ');
  if (addrEl) addrEl.value = addr;
  if (addrDisplayEl) addrDisplayEl.dataset.bookingNr = rec.bookingNumber || '';

  window.bhOnRecipientTypeChange(prefix, false);
  window.bhUpdateRecipientCheckboxUi(prefix, source, true);

  if (source === 'manual' || (source === 'rental' && !addr)) {
    window.bhToggleRecipientAddressFields(prefix, true);
  } else {
    window.bhToggleRecipientAddressFields(prefix, false);
  }

  // Buchungstext / Titel nur bei konkreter Auswahl vorbelegen (nicht mit unvollständigem Suchfragment bei manual)
  if (cleanName && source !== 'manual') {
    if (prefix === 'bhe') {
      const actionTypEl = document.getElementById('bhe-typ');
      const habenEl = document.getElementById('bhe-haben');
      if (actionTypEl && actionTypEl.value === 'Kassa') {
        actionTypEl.value = 'Überweisung';
      }
      if (habenEl && (!habenEl.value || habenEl.value.includes('1000'))) {
        habenEl.value = window.bhKontoFormatDisplay ? window.bhKontoFormatDisplay('1020') : '1020 | Zahlungskonto';
        habenEl.dispatchEvent(new Event('change', { bubbles: true }));
      }
      const descEl = document.getElementById('bhe-beschreibung');
      if (descEl && !descEl.value) {
        descEl.value = source === 'rental'
          ? `Rückzahlung Miete/Depot ${cleanName}: `
          : `Vergütung ${cleanName}: `;
      }
    } else if (prefix === 'bh-ks') {
      const artEl = document.getElementById('bh-ks-art');
      if (artEl && artEl.value !== 'bank') {
        artEl.value = 'bank';
        if (typeof window.bhUpdateKassaSammelArt === 'function') window.bhUpdateKassaSammelArt();
      }
      const titelEl = document.getElementById('bh-ks-titel');
      if (titelEl && !titelEl.value) {
        titelEl.value = source === 'rental'
          ? `Rückzahlung Miete/Depot ${cleanName}`
          : `Auszahlung / Vergütung ${cleanName}`;
      }
    }
  } else if (source === 'manual') {
    if (prefix === 'bhe') {
      const actionTypEl = document.getElementById('bhe-typ');
      const habenEl = document.getElementById('bhe-haben');
      if (actionTypEl && actionTypEl.value === 'Kassa') actionTypEl.value = 'Überweisung';
      if (habenEl && (!habenEl.value || habenEl.value.includes('1000'))) {
        habenEl.value = window.bhKontoFormatDisplay ? window.bhKontoFormatDisplay('1020') : '1020 | Zahlungskonto';
        habenEl.dispatchEvent(new Event('change', { bubbles: true }));
      }
    } else if (prefix === 'bh-ks') {
      const artEl = document.getElementById('bh-ks-art');
      if (artEl && artEl.value !== 'bank') {
        artEl.value = 'bank';
        if (typeof window.bhUpdateKassaSammelArt === 'function') window.bhUpdateKassaSammelArt();
      }
    }
  }
};

window.bhSelectMember = function(prefix, member) {
  if (!member) return;
  window.bhSelectRecipient(prefix, {
    source: 'member',
    personNumber: member.person_number,
    typ: 'privat',
    firstName: member.first_name || '',
    lastName: member.last_name || '',
    company: '',
    name: `${member.first_name || ''} ${member.last_name || ''}`.trim(),
    street: member.street || '',
    zip: member.post_code || '',
    city: member.city || '',
    iban: member.iban || ''
  });
};

window.bhReadRecipientForm = function(prefix) {
  const searchVal = (document.getElementById(`${prefix}-member-search`)?.value || '').trim();
  const nameVal = (document.getElementById(`${prefix}-member-name`)?.value || '').trim();
  const firstName = (document.getElementById(`${prefix}-member-firstname`)?.value || '').trim();
  const lastName = (document.getElementById(`${prefix}-member-lastname`)?.value || '').trim();
  const company = (document.getElementById(`${prefix}-member-company`)?.value || '').trim();
  const street = (document.getElementById(`${prefix}-member-street`)?.value || '').trim();
  const zip = (document.getElementById(`${prefix}-member-zip`)?.value || '').trim();
  const city = (document.getElementById(`${prefix}-member-city`)?.value || '').trim();
  const iban = (document.getElementById(`${prefix}-member-iban`)?.value || '').replace(/\s+/g, '').toUpperCase();
  const memberPn = (document.getElementById(`${prefix}-member-pn`)?.value || '').trim();
  const externalContactId = (document.getElementById(`${prefix}-external-contact-id`)?.value || '').trim();
  const source = (document.getElementById(`${prefix}-recipient-source`)?.value || '').trim() || (memberPn ? 'member' : (externalContactId ? 'external' : (searchVal || nameVal || firstName || lastName || company ? 'manual' : '')));
  const typ = document.getElementById(`${prefix}-recipient-typ`)?.value === 'firma' ? 'firma' : 'privat';
  const catSelVal = (document.getElementById(`${prefix}-save-category-select`)?.value || '').trim();
  const catHiddenVal = (document.getElementById(`${prefix}-recipient-category`)?.value || '').trim();
  const category = (source === 'manual' || source === 'rental') && catSelVal ? catSelVal : (catHiddenVal || catSelVal);
  const saveChecked = Boolean(document.getElementById(`${prefix}-save-iban-to-member`)?.checked);
  const name = typ === 'firma'
    ? (company || nameVal || searchVal)
    : ([firstName, lastName].filter(Boolean).join(' ').trim() || nameVal || searchVal);
  const address = [street, `${zip} ${city}`.trim()].filter(Boolean).join(', ');
  return { source, memberPn, externalContactId, typ, category, firstName, lastName, company, name, street, zip, city, address, iban, saveChecked };
};

window.bhPersistRecipientIfRequested = async function(prefix, supa) {
  const rec = window.bhReadRecipientForm(prefix);
  if (!rec.saveChecked || !supa) return rec;
  const isValidIban = Boolean(rec.iban && /^[A-Z]{2}\d{2}[0-9A-Z]{11,30}$/.test(rec.iban));

  if (rec.source === 'member' && rec.memberPn && rec.iban && /^CH\d{2}[0-9A-Z]{17}$/.test(rec.iban)) {
    try {
      await supa.from('members').update({ iban: rec.iban }).eq('person_number', parseInt(rec.memberPn, 10));
      const cachedM = (window._bhMembers || []).find(x => String(x.person_number) === String(rec.memberPn));
      if (cachedM) cachedM.iban = rec.iban;
    } catch (mErr) {
      console.warn("⚠️ Fehler beim Aktualisieren der IBAN in members:", mErr);
    }
    return rec;
  }

  if (rec.source === 'external' && rec.externalContactId && isValidIban) {
    try {
      const { error } = await supa.from('external_contacts')
        .update({ iban: rec.iban, updated_at: new Date().toISOString() })
        .eq('id', rec.externalContactId);
      if (!error) {
        for (const list of [window._bhExternalContacts, window._externalContacts]) {
          if (Array.isArray(list)) {
            const c = list.find(x => String(x.id) === String(rec.externalContactId));
            if (c) c.iban = rec.iban;
          }
        }
      }
    } catch (cErr) {
      console.warn("⚠️ Fehler beim Aktualisieren der IBAN in external_contacts:", cErr);
    }
    return rec;
  }

  if ((rec.source === 'manual' || rec.source === 'rental') && rec.name) {
    try {
      const newId = 'EXT-' + Date.now();
      const isFirma = rec.typ === 'firma';
      let vorname = null;
      let nachname = null;
      if (!isFirma) {
        if (rec.firstName || rec.lastName) {
          vorname = rec.firstName || null;
          nachname = rec.lastName || null;
        } else {
          const parts = rec.name.trim().split(/\s+/);
          if (parts.length > 1) {
            nachname = parts.pop();
            vorname = parts.join(' ');
          } else {
            nachname = parts[0];
          }
        }
      }
      const newContact = {
        id: newId,
        typ: isFirma ? 'firma' : 'privat',
        kategorie: rec.category || (rec.source === 'rental' ? 'Mieter' : (isFirma ? 'Lieferant' : 'Privat')),
        firma: isFirma ? (rec.company || rec.name) : null,
        vorname: isFirma ? null : vorname,
        nachname: isFirma ? null : nachname,
        strasse: rec.street || null,
        plz: rec.zip || null,
        ort: rec.city || null,
        land: 'CH',
        iban: isValidIban ? rec.iban : null,
        updated_at: new Date().toISOString()
      };
      const { error } = await supa.from('external_contacts').insert(newContact);
      if (!error) {
        window._bhExternalContacts = Array.isArray(window._bhExternalContacts) ? window._bhExternalContacts : [];
        window._bhExternalContacts.unshift(newContact);
        if (Array.isArray(window._externalContacts)) {
          window._externalContacts.unshift({ ...newContact, name: rec.name });
        }
        rec.externalContactId = newId;
        console.log(`✅ Neuer externer Kontakt ${newId} aus Buchhaltung angelegt.`);
      } else {
        console.warn("⚠️ Konnte externen Kontakt nicht anlegen:", error.message);
      }
    } catch (extErr) {
      console.warn("⚠️ Fehler beim Anlegen des externen Kontakts:", extErr);
    }
  }
  return rec;
};

window.bhClearMember = function(prefix) {
  const ids = [
    `${prefix}-member-search`, `${prefix}-member-iban`, `${prefix}-member-pn`,
    `${prefix}-external-contact-id`, `${prefix}-recipient-source`, `${prefix}-recipient-category`,
    `${prefix}-member-firstname`, `${prefix}-member-lastname`, `${prefix}-member-company`,
    `${prefix}-member-name`, `${prefix}-member-address`, `${prefix}-member-street`,
    `${prefix}-member-zip`, `${prefix}-member-city`
  ];
  ids.forEach(id => {
    const el = document.getElementById(id);
    if (el) el.value = '';
  });
  const typEl = document.getElementById(`${prefix}-recipient-typ`);
  if (typEl) typEl.value = 'privat';
  const catSel = document.getElementById(`${prefix}-save-category-select`);
  if (catSel) catSel.value = 'Privat';
  const addrDisplayEl = document.getElementById(`${prefix}-member-address-display`);
  if (addrDisplayEl) {
    addrDisplayEl.dataset.bookingNr = '';
    addrDisplayEl.innerText = 'Kein Empfänger ausgewählt (Mitglied, Kontakt, Mieter oder neu)';
  }
  window.bhOnRecipientTypeChange(prefix, false);
  window.bhToggleRecipientAddressFields(prefix, false);
  window.bhUpdateRecipientCheckboxUi(prefix, 'member', true);
};

window.bhToggleMemberSection = function(prefix) {
  const details = document.getElementById(`${prefix}-member-details`);
  const indicator = document.getElementById(`${prefix}-member-toggle-indicator`);
  if (!details) return;
  const isHidden = details.style.display === 'none';
  details.style.display = isHidden ? 'block' : 'none';
  if (indicator) {
    indicator.innerHTML = isHidden ? 'Ausblenden <i class="fas fa-chevron-up ms-1"></i>' : 'Anzeigen <i class="fas fa-chevron-down ms-1"></i>';
  }
};

window.bhDownloadFile = function(filename, content, mimeType = 'application/xml;charset=utf-8') {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }, 100);
};

window.bhGeneratePain001Xml = function(params) {
  function escapeXml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;');
  }

  // SWIFT-Zeichensatz für Identifier (Max35Text-Swift): nur [A-Za-z0-9/\-?:().,'+ ] erlaubt, kein Unterstrich!
  function sanitizeSwiftId(str, fallback = 'PAY') {
    const clean = String(str || fallback).replace(/[^A-Za-z0-9\-\+\?\/\:\(\)\.\,\']/g, '-').slice(0, 35);
    return clean || fallback;
  }

  const now = new Date();
  const createdIso = now.toISOString().replace(/\.\d{3}Z$/, '');
  const msgId = sanitizeSwiftId(`SPM-${now.getFullYear()}${String(now.getMonth()+1).padStart(2,'0')}${String(now.getDate()).padStart(2,'0')}-${Date.now().toString().slice(-6)}`);
  const debtorName = params.debtorName || 'Sportschützen Muhen';
  const debtorStreet = params.debtorStreet || 'Schiessanlage Hard';
  const debtorZip = params.debtorZip || '5037';
  const debtorCity = params.debtorCity || 'Muhen';
  const defaultExecDate = params.executionDate || now.toISOString().split('T')[0];

  const buildTxBlocks = (txList) => {
    let groupTotal = 0;
    const blocks = (txList || []).map((tx, idx) => {
      const amt = Number(tx.amount || 0);
      groupTotal += amt;
      const safeEndToEndId = sanitizeSwiftId(tx.endToEndId || `PAY-${Date.now()}-${idx+1}`);
      const cleanCreditorIban = String(tx.creditorIban || '').replace(/\s+/g, '').toUpperCase();
      const cleanRemittance = String(tx.remittanceInfo || 'Rückvergütung Sportschützen Muhen').slice(0, 140);

      if (tx.creditorStreet || tx.creditorZip || tx.creditorCity) {
        return `
        <CdtTrfTxInf>
          <PmtId>
            <EndToEndId>${escapeXml(safeEndToEndId)}</EndToEndId>
          </PmtId>
          <Amt>
            <InstdAmt Ccy="CHF">${amt.toFixed(2)}</InstdAmt>
          </Amt>
          <Cdtr>
            <Nm>${escapeXml(tx.creditorName || 'Mitglied')}</Nm>
            <PstlAdr>
              ${tx.creditorStreet ? `<StrtNm>${escapeXml(String(tx.creditorStreet).slice(0, 70))}</StrtNm>` : ''}
              ${tx.creditorZip ? `<PstCd>${escapeXml(String(tx.creditorZip).slice(0, 16))}</PstCd>` : ''}
              ${tx.creditorCity ? `<TwnNm>${escapeXml(String(tx.creditorCity).slice(0, 35))}</TwnNm>` : ''}
              <Ctry>CH</Ctry>
            </PstlAdr>
          </Cdtr>
          <CdtrAcct>
            <Id>
              <IBAN>${cleanCreditorIban}</IBAN>
            </Id>
          </CdtrAcct>
          <RmtInf>
            <Ustrd>${escapeXml(cleanRemittance)}</Ustrd>
          </RmtInf>
        </CdtTrfTxInf>`;
      }
      return `
        <CdtTrfTxInf>
          <PmtId>
            <EndToEndId>${escapeXml(safeEndToEndId)}</EndToEndId>
          </PmtId>
          <Amt>
            <InstdAmt Ccy="CHF">${amt.toFixed(2)}</InstdAmt>
          </Amt>
          <Cdtr>
            <Nm>${escapeXml(tx.creditorName || 'Mitglied')}</Nm>
            <PstlAdr>
              <Ctry>CH</Ctry>
            </PstlAdr>
          </Cdtr>
          <CdtrAcct>
            <Id>
              <IBAN>${cleanCreditorIban}</IBAN>
            </Id>
          </CdtrAcct>
          <RmtInf>
            <Ustrd>${escapeXml(cleanRemittance)}</Ustrd>
          </RmtInf>
        </CdtTrfTxInf>`;
    });
    return { blocks, groupTotal, count: (txList || []).length };
  };

  let pmtGroups = [];
  if (Array.isArray(params.pmtInfGroups) && params.pmtInfGroups.length > 0) {
    pmtGroups = params.pmtInfGroups;
  } else {
    const txList = (Array.isArray(params.transactions) && params.transactions.length > 0)
      ? params.transactions
      : [{
          creditorName: params.creditorName,
          creditorStreet: params.creditorStreet,
          creditorZip: params.creditorZip,
          creditorCity: params.creditorCity,
          creditorIban: params.creditorIban,
          amount: params.amount,
          endToEndId: params.endToEndId,
          remittanceInfo: params.remittanceInfo
        }];
    pmtGroups = [{
      debtorIban: params.debtorIban || window.bhGetClubBankIbanForKonto('1020'),
      executionDate: defaultExecDate,
      transactions: txList
    }];
  }

  let totalTxCount = 0;
  let totalAmount = 0;

  const pmtInfBlocks = pmtGroups.map((grp, grpIdx) => {
    const grpDebtorIban = String(grp.debtorIban || window.bhGetClubBankIbanForKonto('1020')).replace(/\s+/g, '').toUpperCase();
    const grpExecDate = grp.executionDate || defaultExecDate;
    const { blocks, groupTotal, count } = buildTxBlocks(grp.transactions || []);
    totalTxCount += count;
    totalAmount += groupTotal;
    const pmtInfId = sanitizeSwiftId(pmtGroups.length > 1 ? `PMT-${msgId}-${grpIdx + 1}` : `PMT-${msgId}`);
    return `
    <PmtInf>
      <PmtInfId>${escapeXml(pmtInfId)}</PmtInfId>
      <PmtMtd>TRF</PmtMtd>
      <BtchBookg>true</BtchBookg>
      <NbOfTxs>${count}</NbOfTxs>
      <CtrlSum>${groupTotal.toFixed(2)}</CtrlSum>
      <PmtTpInf>
        <InstrPrty>NORM</InstrPrty>
      </PmtTpInf>
      <ReqdExctnDt>${grpExecDate}</ReqdExctnDt>
      <Dbtr>
        <Nm>${escapeXml(debtorName)}</Nm>
        <PstlAdr>
          <StrtNm>${escapeXml(debtorStreet)}</StrtNm>
          <PstCd>${escapeXml(debtorZip)}</PstCd>
          <TwnNm>${escapeXml(debtorCity)}</TwnNm>
          <Ctry>CH</Ctry>
        </PstlAdr>
      </Dbtr>
      <DbtrAcct>
        <Id>
          <IBAN>${grpDebtorIban}</IBAN>
        </Id>
      </DbtrAcct>
      <DbtrAgt>
        <FinInstnId>
          <BIC>RAIFCH22</BIC>
        </FinInstnId>
      </DbtrAgt>${blocks.join('')}
    </PmtInf>`;
  });

  const totalAmtFormatted = totalAmount.toFixed(2);

  return `<?xml version="1.0" encoding="UTF-8"?>
<Document xmlns="http://www.six-interbank-clearing.com/de/pain.001.001.03.ch.02.xsd" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:schemaLocation="http://www.six-interbank-clearing.com/de/pain.001.001.03.ch.02.xsd pain.001.001.03.ch.02.xsd">
  <CstmrCdtTrfInitn>
    <GrpHdr>
      <MsgId>${escapeXml(msgId)}</MsgId>
      <CreDtTm>${createdIso}</CreDtTm>
      <NbOfTxs>${totalTxCount}</NbOfTxs>
      <CtrlSum>${totalAmtFormatted}</CtrlSum>
      <InitgPty>
        <Nm>${escapeXml(debtorName)}</Nm>
      </InitgPty>
    </GrpHdr>${pmtInfBlocks.join('')}
  </CstmrCdtTrfInitn>
</Document>`;
};

// Sammel-Export von mehreren Zahlungsaufträgen in eine einzige pain.001 XML
window.bhDownloadPain001BatchXml = async function(orderList) {
  if (!window.bhCanWrite()) {
    await window.bhAlert('Keine Berechtigung', 'Du hast keine Berechtigung zum Exportieren von Zahlungsaufträgen.', 'warning');
    return false;
  }
  if (!orderList || !Array.isArray(orderList) || orderList.length === 0) {
    await window.bhAlert('Keine Auswahl', 'Keine Zahlungsaufträge zum Exportieren ausgewählt.', 'warning');
    return false;
  }

  // Validierung: Alle müssen gültige Schweizer IBAN haben
  const invalid = orderList.filter(o => !o.recipient_iban || !/^CH\d{2}[0-9A-Z]{17}$/.test(String(o.recipient_iban).replace(/\s+/g, '').toUpperCase()));
  if (invalid.length > 0) {
    await window.bhAlert('Ungültige IBAN', `Folgende Aufträge haben keine gültige Schweizer IBAN:<br><br>${invalid.map(i => `• ${bhEscHtml(i.order_nr)}: ${bhEscHtml(i.recipient_name)}`).join('<br>')}<br><br>Bitte korrigiere die IBAN vor dem Export.`, 'warning');
    return false;
  }

  const now = new Date();
  const dateStr = now.toISOString().split('T')[0];

  // Gruppierung nach Ausgangs-Bankkonto (1020 / 1021 / 1022), damit je ein korrekter ISO-20022 <PmtInf>-Block entsteht
  const groupsMap = new Map();
  orderList.forEach(o => {
    const bankKonto = String(o.konto_haben || '1020').trim();
    if (!groupsMap.has(bankKonto)) {
      groupsMap.set(bankKonto, {
        debtorIban: window.bhGetClubBankIbanForKonto(bankKonto),
        executionDate: dateStr,
        transactions: []
      });
    }
    groupsMap.get(bankKonto).transactions.push({
      creditorName: o.recipient_name,
      creditorStreet: o.recipient_street || '',
      creditorZip: o.recipient_zip || '',
      creditorCity: o.recipient_city || '',
      creditorIban: o.recipient_iban,
      amount: Number(o.betrag || 0),
      endToEndId: o.order_nr,
      remittanceInfo: (o.beschreibung || `Auszahlung ${o.order_nr}`).slice(0, 140)
    });
  });

  const xmlContent = window.bhGeneratePain001Xml({
    executionDate: dateStr,
    pmtInfGroups: Array.from(groupsMap.values())
  });

  const totalSum = orderList.reduce((s, o) => s + Number(o.betrag || 0), 0);
  const filename = `pain001_Sammelauftrag_${dateStr}_${orderList.length}Txs.xml`;
  window.bhDownloadFile(filename, xmlContent, 'application/xml;charset=utf-8');

  // Supabase aktualisieren: Status auf 'exportiert'
  const supa = (typeof getBuchhaltungSupabaseClient === 'function') ? getBuchhaltungSupabaseClient() : window.supabaseClient;
  if (!supa) {
    await window.bhAlert('Verbindungsfehler', 'XML wurde erzeugt, aber Supabase ist nicht verfügbar – der Auftragsstatus konnte nicht gespeichert werden.', 'danger');
    return false;
  }

  const ids = orderList.map(o => o.id);
  const { error } = await supa.from('accounting_payment_orders')
    .update({
      status: 'exportiert',
      exported_at: now.toISOString(),
      pain_msg_id: filename
    })
    .in('id', ids);

  if (error) {
    await window.bhAlert('Datenbankfehler', `Die XML-Datei wurde heruntergeladen, aber der Status konnte in Supabase nicht aktualisiert werden: ${bhEscHtml(error.message)}`, 'danger');
    return false;
  }

  orderList.forEach(o => {
    o.status = 'exportiert';
    o.exported_at = now.toISOString();
    o.pain_msg_id = filename;
  });
  const storedOrders = window._bhPaymentOrders || [];
  storedOrders.forEach(so => {
    if (ids.includes(so.id)) {
      so.status = 'exportiert';
      so.exported_at = now.toISOString();
      so.pain_msg_id = filename;
    }
  });

  if (typeof showSuccess === 'function') {
    showSuccess(`📥 Bank-Datei ${filename} (pain.001) mit ${orderList.length} Zahlungen (${fmtChf(totalSum)}) heruntergeladen!`);
  }
  return true;
};

window.bhDownloadPain001Xml = async function(entries, recipientData) {
  if (!entries || entries.length === 0) return;
  const single = entries[0];
  const totalAmount = entries.reduce((s, e) => s + (Number(e.betrag) || 0), 0);
  const baseBeleg = window.bhGetSplitBaseBeleg ? window.bhGetSplitBaseBeleg(single.beleg_nr || single.order_nr) : (single.beleg_nr || single.order_nr);

  const rec = recipientData || {};
  const iban = String(rec.iban || '').replace(/\s+/g, '').toUpperCase();
  if (!iban || !/^CH\d{2}[0-9A-Z]{17}$/.test(iban)) {
    await window.bhAlert('IBAN fehlt', 'Für den Export als Bank-XML (pain.001) wird eine gültige Schweizer IBAN benötigt.<br><br>Bitte trage die IBAN des Mitglieds ein.', 'warning');
    return;
  }

  // Remittance-Zwecktext aus Buchungstexten
  let remittance = '';
  if (entries.length === 1) {
    remittance = entries[0].beschreibung || 'Auszahlung';
  } else {
    const posSnippets = entries.map(e => {
      const cleanDesc = (e.beschreibung || '').replace(/^.+?\(|\)$/g, '').trim();
      return `${cleanDesc} (CHF ${Number(e.betrag || 0).toFixed(2)})`;
    });
    remittance = `Abrechnung ${baseBeleg}: ${posSnippets.join(', ')}`;
  }

  let street = rec.street || '';
  let zip = rec.zip || rec.post_code || '';
  let city = rec.city || '';
  if (!street && rec.address && rec.address.includes(',')) {
    const parts = rec.address.split(',').map(p => p.trim());
    street = parts[0] || '';
    if (parts[1]) {
      const m = parts[1].match(/^(\d{4,5})\s+(.+)$/);
      if (m) {
        zip = m[1];
        city = m[2];
      } else {
        city = parts[1];
      }
    }
  }

  const debtorBankKonto = String(single.konto_haben || '1020').trim();
  const debtorIban = window.bhGetClubBankIbanForKonto(debtorBankKonto);

  const xmlContent = window.bhGeneratePain001Xml({
    executionDate: single.datum || new Date().toISOString().split('T')[0],
    debtorIban: debtorIban,
    debtorName: 'Sportschützen Muhen',
    debtorStreet: 'Schiessanlage Hard',
    debtorZip: '5037',
    debtorCity: 'Muhen',
    creditorName: rec.name || 'Mitglied',
    creditorStreet: street,
    creditorZip: zip,
    creditorCity: city,
    creditorIban: iban,
    amount: totalAmount,
    endToEndId: baseBeleg || `PAY-${Date.now()}`,
    remittanceInfo: remittance
  });

  const filename = `pain001_${(baseBeleg || 'Zahlungsauftrag').replace(/[^A-Za-z0-9\-]/g, '-')}_${Date.now()}.xml`;
  window.bhDownloadFile(filename, xmlContent, 'application/xml;charset=utf-8');

  if (typeof showSuccess === 'function') {
    showSuccess(`📥 Bank-Datei ${filename} (pain.001) heruntergeladen! Kann direkt im E-Banking hochgeladen werden.`);
  }
};

// POPUP-MODAL: MANUELLE BUCHUNG ERFASSEN ODER BEARBEITEN
window.bhOpenEntryModal = function(entryId) {
  if (!window.bhCanWrite()) {
    window.bhAlert('Keine Berechtigung', 'Du hast keine Berechtigung zum Bearbeiten von Buchungen.', 'warning');
    return;
  }
  let modalEl = document.getElementById('bhModalNewEntry');
  
  if (!modalEl) {
    modalEl = document.createElement('div');
    modalEl.id = 'bhModalNewEntry';
    modalEl.className = 'modal fade';
    modalEl.tabIndex = -1;
    modalEl.setAttribute('aria-hidden', 'true');
    document.body.appendChild(modalEl);
  }
  
  const isEdit = Boolean(entryId);
  if (!isEdit) {
    window._bhKassaSammelRows = null;
    window._bhSammelInitializedInCurrentModal = false;
  }

  if (entryId) {
    const numId = Number(entryId);
    window._bhSelectedJournalIds = window._bhSelectedJournalIds || new Set();
    window._bhSelectedJournalIds.clear();
    window._bhSelectedJournalIds.add(numId);
    window._bhJournalAnchorId = numId;
    window._bhJournalFocusId = numId;
    window._bhLastCheckedJournalId = numId;
    if (typeof window.bhUpdateJournalSelectionUI === 'function') {
      window.bhUpdateJournalSelectionUI();
    }
    const targetRow = document.querySelector(`#bh-journal-tbody tr[data-journal-id="${numId}"]`);
    if (targetRow) {
      document.querySelectorAll('#bh-journal-tbody tr.bh-row-selected').forEach(r => r.classList.remove('bh-row-selected'));
      targetRow.classList.add('bh-row-selected');
    }
  }

  modalEl.innerHTML = `
    <div class="modal-dialog modal-dialog-centered modal-xl modal-dialog-scrollable" style="max-width: 1100px;">
      <div class="modal-content border-0 rounded-4 shadow" style="position: relative;">
        <div class="modal-header bg-primary text-white border-0 py-3 rounded-top-4" style="cursor: grab; user-select: none;">
          <h5 class="modal-title fw-bold mb-0" id="bhe-modal-title">
            <i class="fas fa-receipt me-2"></i>${isEdit ? `Buchungssatz bearbeiten (ID: ${entryId})` : 'Journalbuchung erfassen'}
          </h5>
          <button type="button" class="btn-close btn-close-white" data-bs-dismiss="modal" aria-label="Schliessen"></button>
        </div>
        <div class="modal-body p-4">
          <!-- Split-Warnung / Verbund-Hinweis Container -->
          <div id="bhe-split-warning-container"></div>

          ${!isEdit ? `
            <!-- Tab-Auswahl: Einzelbuchung vs. Sammelbeleg & Auszahlungen -->
            <ul class="nav nav-pills nav-fill mb-3 p-1 bg-light rounded-3 border" id="bhe-entry-tabs" role="tablist">
              <li class="nav-item" role="presentation">
                <button class="nav-link active fw-bold py-1.5" id="bhe-tab-single-btn" data-bs-toggle="pill" data-bs-target="#bhe-tab-single" type="button" role="tab">
                  <i class="fas fa-file-alt me-1.5"></i>Einzelbuchung
                </button>
              </li>
              <li class="nav-item" role="presentation">
                <button class="nav-link fw-bold py-1.5" id="bhe-tab-sammel-btn" data-bs-toggle="pill" data-bs-target="#bhe-tab-sammel" type="button" role="tab" onclick="bhInitKassaSammelbeleg()">
                  <i class="fas fa-layer-group me-1.5"></i>Sammelbeleg & Auszahlungen (Mehrere Positionen)
                </button>
              </li>
            </ul>
          ` : ''}

          <div class="tab-content" id="bhe-tab-content">
            <!-- TAB 1: EINZELBUCHUNG -->
            <div class="tab-pane fade show active" id="bhe-tab-single" role="tabpanel">
              <form id="bh-new-entry-form" onsubmit="bhSaveJournalEntry(event, false, false)">
                <input type="hidden" id="bhe-id" value="">
                
                <div class="row g-3 mb-3">
                  <div class="col-6">
                    <label class="form-label fw-bold small text-muted">Buchungsdatum</label>
                    <input type="date" class="form-control" id="bhe-datum" required value="${new Date().toISOString().split('T')[0]}">
                  </div>
                  <div class="col-6">
                    <label class="form-label fw-bold small text-muted">Belegnummer</label>
                    <input type="text" class="form-control fw-bold font-monospace" id="bhe-beleg" required placeholder="z.B. Kasse_2026-001">
                  </div>
                </div>

                <!-- OPTIONAL: BEGÜNSTIGTER / AUSZAHLUNGSEMPFÄNGER (MITGLIED, KONTAKT, MIETER, NEU) -->
                <div class="card p-2.5 mb-3 bg-light border rounded-3" id="bhe-member-card">
                  <div class="d-flex justify-content-between align-items-center cursor-pointer" onclick="bhToggleMemberSection('bhe')" style="cursor: pointer;">
                    <label class="form-label fw-bold small text-primary mb-0" style="cursor: pointer;">
                      <i class="fas fa-user-check me-1"></i>Begünstigte Person / Auszahlungsempfänger <span class="text-muted fw-normal">(optional für Beleg & Bank-XML)</span>
                    </label>
                    <span class="badge bg-white text-secondary border small" id="bhe-member-toggle-indicator">Anzeigen <i class="fas fa-chevron-down ms-1"></i></span>
                  </div>
                  <div id="bhe-member-details" style="display: none;" class="mt-2 pt-2 border-top">
                    <div class="row g-2">
                      <div class="col-md-6">
                        <label class="form-label small text-muted fw-bold mb-1">Empfänger suchen (Mitglied, Kontakt, Mieter)</label>
                        <div class="input-group input-group-sm bh-member-ac-wrap position-relative">
                          <input type="text" class="form-control form-control-sm bh-member-ac-input" id="bhe-member-search" placeholder="Name, Firma, Buchungs-Nr. oder Lizenz..." autocomplete="off">
                          <button type="button" class="btn btn-outline-primary" onclick="bhStartManualRecipient('bhe')" title="Neuen / freien Empfänger manuell erfassen"><i class="fas fa-user-plus"></i></button>
                        </div>
                      </div>
                      <div class="col-md-6">
                        <label class="form-label small text-muted fw-bold mb-1">Zahlungsverbindung (IBAN)</label>
                        <div class="input-group input-group-sm">
                          <input type="text" class="form-control font-monospace fw-bold" id="bhe-member-iban" placeholder="CH.. .... .... .... .">
                          <button type="button" class="btn btn-outline-secondary" onclick="bhClearMember('bhe')" title="Auswahl zurücksetzen"><i class="fas fa-times"></i></button>
                        </div>
                      </div>
                    </div>
                    <div id="bhe-recipient-address-fields" style="display: none;" class="mt-2 pt-2 border-top">
                      <div class="row g-2">
                        <div class="col-md-3">
                          <label class="form-label small text-muted fw-bold mb-1">Typ</label>
                          <select class="form-select form-select-sm" id="bhe-recipient-typ" onchange="bhOnRecipientTypeChange('bhe')">
                            <option value="privat" selected>Privatperson</option>
                            <option value="firma">Firma / Verein</option>
                          </select>
                        </div>
                        <div class="col-md-9" id="bhe-recipient-privat-wrap">
                          <div class="row g-2">
                            <div class="col-sm-6">
                              <label class="form-label small text-muted fw-bold mb-1">Vorname</label>
                              <input type="text" class="form-control form-control-sm" id="bhe-member-firstname" placeholder="z.B. Benno" oninput="bhSyncRecipientDisplay('bhe')">
                            </div>
                            <div class="col-sm-6">
                              <label class="form-label small text-muted fw-bold mb-1">Nachname</label>
                              <input type="text" class="form-control form-control-sm" id="bhe-member-lastname" placeholder="z.B. Müller" oninput="bhSyncRecipientDisplay('bhe')">
                            </div>
                          </div>
                        </div>
                        <div class="col-md-9" id="bhe-recipient-firma-wrap" style="display: none;">
                          <label class="form-label small text-muted fw-bold mb-1">Firma / Organisation</label>
                          <input type="text" class="form-control form-control-sm" id="bhe-member-company" placeholder="z.B. Müller Holzbau AG oder Schützenverband" oninput="bhSyncRecipientDisplay('bhe')">
                          <div class="form-text mt-0.5" style="font-size: 11px;">Exakter Name wie auf der Rechnung / Bankverbindung.</div>
                        </div>
                        <div class="col-md-5">
                          <label class="form-label small text-muted fw-bold mb-1">Strasse & Nr.</label>
                          <input type="text" class="form-control form-control-sm" id="bhe-member-street" placeholder="Hauptstrasse 12" oninput="bhSyncRecipientDisplay('bhe')">
                        </div>
                        <div class="col-md-2">
                          <label class="form-label small text-muted fw-bold mb-1">PLZ</label>
                          <input type="text" class="form-control form-control-sm font-monospace" id="bhe-member-zip" placeholder="5037" oninput="bhSyncRecipientDisplay('bhe')">
                        </div>
                        <div class="col-md-5">
                          <label class="form-label small text-muted fw-bold mb-1">Ort</label>
                          <input type="text" class="form-control form-control-sm" id="bhe-member-city" placeholder="Muhen" oninput="bhSyncRecipientDisplay('bhe')">
                        </div>
                        <div class="col-12">
                          <div class="text-muted" style="font-size: 11px;"><i class="fas fa-info-circle me-1 text-primary"></i>Strasse, PLZ &amp; Ort werden für die ISO 20022 Bank-XML (pain.001) benötigt.</div>
                        </div>
                      </div>
                    </div>
                    <div class="d-flex justify-content-between align-items-center flex-wrap gap-2 mt-2 small">
                      <div>
                        <span class="text-muted" id="bhe-member-address-display">Kein Empfänger ausgewählt</span>
                        <button type="button" class="btn btn-link btn-sm p-0 ms-2 text-decoration-none" style="font-size: 11px;" onclick="bhToggleRecipientAddressFields('bhe')">Adresse bearbeiten</button>
                      </div>
                      <div class="d-flex align-items-center flex-wrap gap-1">
                        <div class="form-check mb-0">
                          <input class="form-check-input" type="checkbox" id="bhe-save-iban-to-member" checked onchange="bhUpdateRecipientCategoryWrap('bhe')">
                          <label class="form-check-label text-muted" id="bhe-save-recipient-label" for="bhe-save-iban-to-member" style="font-size: 11px;">IBAN bei Mitglied speichern falls neu</label>
                        </div>
                        <span id="bhe-save-category-wrap" style="display: none;" class="align-items-center">
                          <select class="form-select form-select-sm py-0 ms-1 bh-compact-select-11" id="bhe-save-category-select">
                            <option value="Privat">Privat</option>
                            <option value="Lieferant">Lieferant</option>
                            <option value="Mieter">Mieter</option>
                            <option value="Verband">Verband</option>
                            <option value="Gemeinde">Gemeinde</option>
                            <option value="Sponsor">Sponsor</option>
                            <option value="Sonstige">Sonstige</option>
                          </select>
                        </span>
                      </div>
                    </div>
                    <input type="hidden" id="bhe-member-pn" value="">
                    <input type="hidden" id="bhe-external-contact-id" value="">
                    <input type="hidden" id="bhe-recipient-source" value="">
                    <input type="hidden" id="bhe-recipient-category" value="">
                    <input type="hidden" id="bhe-member-name" value="">
                    <input type="hidden" id="bhe-member-address" value="">
                  </div>
                </div>
                
                <div class="mb-3">
                  <label class="form-label fw-bold small text-muted">Buchungstext (Beschreibung)</label>
                  <input type="text" class="form-control" id="bhe-beschreibung" required placeholder="z.B. Munitionskauf Kaliber .22">
                </div>
                
                <div class="row g-3 mb-3">
                  <div class="col-6">
                    <label class="form-label fw-bold small text-muted text-primary"><i class="fas fa-long-arrow-alt-right me-1"></i> Soll-Konto (Empfänger)</label>
                    <div class="input-group">
                      <input type="text" class="form-control bh-konto-ac-input" id="bhe-soll" placeholder="Konto suchen (Nr. oder Name)..." autocomplete="off">
                      <button type="button" class="btn btn-outline-secondary px-2.5" tabindex="-1" onclick="const inp=this.previousElementSibling; inp.focus(); inp.click();" title="Kontenliste anzeigen">
                        <i class="fas fa-chevron-down" style="font-size: 11px;"></i>
                      </button>
                    </div>
                  </div>
                  <div class="col-6">
                    <label class="form-label fw-bold small text-muted text-success"><i class="fas fa-long-arrow-alt-left me-1"></i> Haben-Konto (Quelle)</label>
                    <div class="input-group">
                      <input type="text" class="form-control bh-konto-ac-input" id="bhe-haben" placeholder="Konto suchen (Nr. oder Name)..." autocomplete="off">
                      <button type="button" class="btn btn-outline-secondary px-2.5" tabindex="-1" onclick="const inp=this.previousElementSibling; inp.focus(); inp.click();" title="Kontenliste anzeigen">
                        <i class="fas fa-chevron-down" style="font-size: 11px;"></i>
                      </button>
                    </div>
                  </div>
                </div>
                
                <div class="row g-3 mb-4">
                  <div class="col-6">
                    <label class="form-label fw-bold small text-muted">Buchungsbetrag (CHF)</label>
                    <div class="input-group">
                      <span class="input-group-text bg-light fw-bold text-muted">CHF</span>
                      <input type="number" step="0.01" min="0.01" class="form-control fw-extrabold text-primary" id="bhe-betrag" required placeholder="0.00">
                    </div>
                  </div>
                  <div class="col-6">
                    <label class="form-label fw-bold small text-muted">Aktionstyp</label>
                    <select class="form-select" id="bhe-typ">
                      <option value="Bank">Bankbuchung (CAMT / Bank)</option>
                      <option value="Kassa" selected>Ausgabe / Bar</option>
                      <option value="Überweisung">Überweisung Bank</option>
                      <option value="Einnahme">Erlös / Einnahme</option>
                      <option value="Umbuchung">Umbuchung</option>
                      <option value="Rechnung">Rechnung</option>
                      <option value="Zahlung">Zahlung</option>
                    </select>
                  </div>
                </div>
                
                <div class="row g-2 pt-2">
                  <div class="col-md-6 col-12">
                    <button type="submit" class="btn btn-success w-100 py-2.5 fw-bold rounded-3 shadow-sm" id="bhe-submit-btn">
                      <i class="fas fa-check-circle me-1.5"></i> ${isEdit ? 'Änderungen speichern' : 'Buchung speichern'}
                    </button>
                  </div>
                  <div class="col-md-6 col-12">
                    <button type="button" class="btn btn-outline-primary w-100 py-2.5 fw-bold rounded-3 shadow-sm" onclick="bhSaveAndPrintSingleJournalEntry(event, false)" id="bhe-save-print-btn" title="Buchung speichern und direkt Beleg drucken">
                      <i class="fas fa-print me-1.5"></i> Speichern & Beleg drucken
                    </button>
                  </div>
                  <div class="col-12" id="bhe-xml-btn-wrap">
                    <button type="button" class="btn btn-primary w-100 py-2.5 fw-bold rounded-3 shadow-sm" onclick="bhSaveAndPrintSingleJournalEntry(event, true)" id="bhe-save-xml-btn" title="Buchung speichern, Beleg drucken und ISO 20022 XML für E-Banking herunterladen">
                      <i class="fas fa-file-code me-1.5"></i> Speichern & Bank-XML
                    </button>
                  </div>
                </div>
              </form>
            </div>

            ${!isEdit ? `
            <!-- TAB 2: SAMMELBELEG & AUSZAHLUNGEN -->
            <div class="tab-pane fade" id="bhe-tab-sammel" role="tabpanel">
              <form id="bh-sammel-form" onsubmit="bhSaveKassaSammelbeleg(event, false, false)">
                <div class="row g-2 mb-3">
                  <div class="col-md-3">
                    <label class="form-label fw-bold small text-muted">Belegdatum</label>
                    <input type="date" class="form-control form-control-sm" id="bh-ks-datum" required value="${new Date().toISOString().split('T')[0]}">
                  </div>
                  <div class="col-md-4">
                    <label class="form-label fw-bold small text-muted">Stamm-Belegnummer</label>
                    <input type="text" class="form-control form-control-sm fw-bold font-monospace" id="bh-ks-beleg" required placeholder="z.B. B_Zahl_2026-001">
                  </div>
                  <div class="col-md-5">
                    <label class="form-label fw-bold small text-muted">Art / Zahlweg</label>
                    <select class="form-select form-select-sm fw-semibold" id="bh-ks-art" onchange="bhUpdateKassaSammelArt()">
                      <option value="bank" selected>Banküberweisung (Zahlungsauftrag)</option>
                      <option value="ausgabe">Barausgabe (Geld aus Kasse 1000)</option>
                      <option value="einnahme">Bareinnahme (Geld in Kasse 1000)</option>
                      <option value="frei">Freie Kontierung (Soll & Haben)</option>
                    </select>
                  </div>
                  <div class="col-12" id="bh-ks-bank-konto-wrap">
                    <label class="form-label fw-bold small text-muted mb-1">Ausgangs-Bankkonto</label>
                    <select class="form-select form-select-sm fw-semibold" id="bh-ks-bank-konto" onchange="bhUpdateKassaSammelArt()">
                      <option value="1020" selected>1020 Zahlungskonto (CH06 8080 8003 6331 3189 2)</option>
                      <option value="1021">1021 Wirtschaftskonto (CH28 8080 8005 3321 8786 1)</option>
                      <option value="1022">1022 Sparkonto (CH81 8080 8003 0788 5129 9)</option>
                    </select>
                  </div>
                </div>

                <!-- BEGÜNSTIGTER / AUSZAHLUNGSEMPFÄNGER (MITGLIED, KONTAKT, MIETER, NEU) -->
                <div class="card p-2.5 mb-3 bg-light border rounded-3" id="bh-ks-member-card">
                  <div class="d-flex justify-content-between align-items-center cursor-pointer" onclick="bhToggleMemberSection('bh-ks')" style="cursor: pointer;">
                    <label class="form-label fw-bold small text-primary mb-0" style="cursor: pointer;">
                      <i class="fas fa-user-check me-1"></i>Begünstigte Person / Auszahlungsempfänger <span class="text-muted fw-normal">(für Beleg & Bank-XML)</span>
                    </label>
                    <span class="badge bg-white text-secondary border small" id="bh-ks-member-toggle-indicator">Ausblenden <i class="fas fa-chevron-up ms-1"></i></span>
                  </div>
                  <div id="bh-ks-member-details" class="mt-2 pt-2 border-top">
                    <div class="row g-2">
                      <div class="col-md-6">
                        <label class="form-label small text-muted fw-bold mb-1">Empfänger suchen (Mitglied, Kontakt, Mieter)</label>
                        <div class="input-group input-group-sm bh-member-ac-wrap position-relative">
                          <input type="text" class="form-control form-control-sm bh-member-ac-input" id="bh-ks-member-search" placeholder="Name, Firma, Buchungs-Nr. oder Lizenz..." autocomplete="off">
                          <button type="button" class="btn btn-outline-primary" onclick="bhStartManualRecipient('bh-ks')" title="Neuen / freien Empfänger manuell erfassen"><i class="fas fa-user-plus"></i></button>
                        </div>
                      </div>
                      <div class="col-md-6">
                        <label class="form-label small text-muted fw-bold mb-1">Zahlungsverbindung (IBAN)</label>
                        <div class="input-group input-group-sm">
                          <input type="text" class="form-control font-monospace fw-bold" id="bh-ks-member-iban" placeholder="CH.. .... .... .... .">
                          <button type="button" class="btn btn-outline-secondary" onclick="bhClearMember('bh-ks')" title="Auswahl zurücksetzen"><i class="fas fa-times"></i></button>
                        </div>
                      </div>
                    </div>
                    <div id="bh-ks-recipient-address-fields" style="display: none;" class="mt-2 pt-2 border-top">
                      <div class="row g-2">
                        <div class="col-md-3">
                          <label class="form-label small text-muted fw-bold mb-1">Typ</label>
                          <select class="form-select form-select-sm" id="bh-ks-recipient-typ" onchange="bhOnRecipientTypeChange('bh-ks')">
                            <option value="privat" selected>Privatperson</option>
                            <option value="firma">Firma / Verein</option>
                          </select>
                        </div>
                        <div class="col-md-9" id="bh-ks-recipient-privat-wrap">
                          <div class="row g-2">
                            <div class="col-sm-6">
                              <label class="form-label small text-muted fw-bold mb-1">Vorname</label>
                              <input type="text" class="form-control form-control-sm" id="bh-ks-member-firstname" placeholder="z.B. Benno" oninput="bhSyncRecipientDisplay('bh-ks')">
                            </div>
                            <div class="col-sm-6">
                              <label class="form-label small text-muted fw-bold mb-1">Nachname</label>
                              <input type="text" class="form-control form-control-sm" id="bh-ks-member-lastname" placeholder="z.B. Müller" oninput="bhSyncRecipientDisplay('bh-ks')">
                            </div>
                          </div>
                        </div>
                        <div class="col-md-9" id="bh-ks-recipient-firma-wrap" style="display: none;">
                          <label class="form-label small text-muted fw-bold mb-1">Firma / Organisation</label>
                          <input type="text" class="form-control form-control-sm" id="bh-ks-member-company" placeholder="z.B. Müller Holzbau AG oder Schützenverband" oninput="bhSyncRecipientDisplay('bh-ks')">
                          <div class="form-text mt-0.5" style="font-size: 11px;">Exakter Name wie auf der Rechnung / Bankverbindung.</div>
                        </div>
                        <div class="col-md-5">
                          <label class="form-label small text-muted fw-bold mb-1">Strasse & Nr.</label>
                          <input type="text" class="form-control form-control-sm" id="bh-ks-member-street" placeholder="Hauptstrasse 12" oninput="bhSyncRecipientDisplay('bh-ks')">
                        </div>
                        <div class="col-md-2">
                          <label class="form-label small text-muted fw-bold mb-1">PLZ</label>
                          <input type="text" class="form-control form-control-sm font-monospace" id="bh-ks-member-zip" placeholder="5037" oninput="bhSyncRecipientDisplay('bh-ks')">
                        </div>
                        <div class="col-md-5">
                          <label class="form-label small text-muted fw-bold mb-1">Ort</label>
                          <input type="text" class="form-control form-control-sm" id="bh-ks-member-city" placeholder="Muhen" oninput="bhSyncRecipientDisplay('bh-ks')">
                        </div>
                        <div class="col-12">
                          <div class="text-muted" style="font-size: 11px;"><i class="fas fa-info-circle me-1 text-primary"></i>Strasse, PLZ &amp; Ort werden für die ISO 20022 Bank-XML (pain.001) benötigt.</div>
                        </div>
                      </div>
                    </div>
                    <div class="d-flex justify-content-between align-items-center flex-wrap gap-2 mt-2 small">
                      <div>
                        <span class="text-muted" id="bh-ks-member-address-display">Kein Empfänger ausgewählt (Mitglied, Kontakt, Mieter oder neu)</span>
                        <button type="button" class="btn btn-link btn-sm p-0 ms-2 text-decoration-none" style="font-size: 11px;" onclick="bhToggleRecipientAddressFields('bh-ks')">Adresse bearbeiten</button>
                      </div>
                      <div class="d-flex align-items-center flex-wrap gap-1">
                        <div class="form-check mb-0">
                          <input class="form-check-input" type="checkbox" id="bh-ks-save-iban-to-member" checked onchange="bhUpdateRecipientCategoryWrap('bh-ks')">
                          <label class="form-check-label text-muted" id="bh-ks-save-recipient-label" for="bh-ks-save-iban-to-member" style="font-size: 11px;">IBAN bei Mitglied speichern falls neu</label>
                        </div>
                        <span id="bh-ks-save-category-wrap" style="display: none;" class="align-items-center">
                          <select class="form-select form-select-sm py-0 ms-1 bh-compact-select-11" id="bh-ks-save-category-select">
                            <option value="Privat">Privat</option>
                            <option value="Lieferant">Lieferant</option>
                            <option value="Mieter">Mieter</option>
                            <option value="Verband">Verband</option>
                            <option value="Gemeinde">Gemeinde</option>
                            <option value="Sponsor">Sponsor</option>
                            <option value="Sonstige">Sonstige</option>
                          </select>
                        </span>
                      </div>
                    </div>
                    <input type="hidden" id="bh-ks-member-pn" value="">
                    <input type="hidden" id="bh-ks-external-contact-id" value="">
                    <input type="hidden" id="bh-ks-recipient-source" value="">
                    <input type="hidden" id="bh-ks-recipient-category" value="">
                    <input type="hidden" id="bh-ks-member-name" value="">
                    <input type="hidden" id="bh-ks-member-address" value="">
                  </div>
                </div>

                <div class="mb-3">
                  <label class="form-label fw-bold small text-muted">Gesamttitel / Anlass (Belegkopf)</label>
                  <input type="text" class="form-control form-control-sm" id="bh-ks-titel" required placeholder="z.B. Vorfinanzierung Gruppendoppel oder Spesenabrechnung">
                </div>

                <div class="d-flex justify-content-between align-items-center mb-2">
                  <label class="form-label fw-bold small text-primary mb-0"><i class="fas fa-list-ol me-1"></i>Positionen des Sammelbelegs</label>
                  <div class="d-flex align-items-center gap-1.5">
                    <button type="button" class="btn btn-sm btn-outline-secondary py-0.5 px-2 fw-semibold" onclick="bhSyncFromSingleEntry(true)" title="Bereits in der Einzelbuchung eingetragene Daten in Position 1 übernehmen">
                      <i class="fas fa-sync-alt me-1"></i>Aus Einzelbuchung übernehmen
                    </button>
                    <button type="button" class="btn btn-sm btn-outline-primary py-0.5 px-2 fw-semibold" onclick="bhAddKassaSammelRow()">
                      <i class="fas fa-plus me-1"></i>Position hinzufügen
                    </button>
                  </div>
                </div>

                <div class="table-responsive border rounded-3 mb-3 bg-white" tabindex="0" role="region" aria-label="Positionen des Sammelbelegs" style="min-height: 180px;">
                  <table class="table table-bordered table-striped table-hover align-middle mb-0 exclude-responsive" id="bh-ks-table" style="font-size: 13.5px;">
                    <thead class="table-light">
                      <tr id="bh-ks-thead-tr">
                        <th style="width: 38px;" class="text-center">#</th>
                        <th>Beschreibung / Positionstext</th>
                        <th style="width: 340px;">Aufwandskonto (Soll)</th>
                        <th style="width: 140px;" class="text-end">Betrag (CHF)</th>
                        <th style="width: 45px;" class="text-center">Aktion</th>
                      </tr>
                    </thead>
                    <tbody id="bh-ks-tbody">
                      <!-- Dynamische Zeilen via bhRenderKassaSammelRows -->
                    </tbody>
                  </table>
                </div>

                <!-- Zusammenfassung / Saldo -->
                <div class="card p-2.5 mb-3 bg-light border-0 rounded-3">
                  <div class="d-flex justify-content-between align-items-center flex-wrap gap-2">
                    <span class="small fw-semibold text-muted">
                      <span id="bh-ks-pos-count">0</span> Position(en) erfasst &middot; <strong class="text-dark" id="bh-ks-account-info">Geldkonto: 1020 Bank (Vereinskonto)</strong>
                    </span>
                    <span class="fs-6 fw-bold text-primary">
                      Total Beleg: <span class="font-monospace" id="bh-ks-total-sum">CHF 0.00</span>
                    </span>
                  </div>
                </div>

                <div class="row g-2 pt-2">
                  <div class="col-md-6 col-12">
                    <button type="submit" class="btn btn-success w-100 py-2.5 fw-bold rounded-3 shadow-sm" id="bh-ks-save-btn">
                      <i class="fas fa-check-circle me-1.5"></i> Nur Sammelbeleg buchen
                    </button>
                  </div>
                  <div class="col-md-6 col-12">
                    <button type="button" class="btn btn-outline-primary w-100 py-2.5 fw-bold rounded-3 shadow-sm" onclick="bhSaveKassaSammelbeleg(event, true, false)" id="bh-ks-save-print-btn">
                      <i class="fas fa-print me-1.5"></i> Buchen & Beleg drucken
                    </button>
                  </div>
                  <div class="col-12" id="bh-ks-xml-btn-wrap">
                    <button type="button" class="btn btn-primary w-100 py-2.5 fw-bold rounded-3 shadow-sm" onclick="bhSaveKassaSammelbeleg(event, true, true)" id="bh-ks-save-xml-btn" title="Buchen, Beleg drucken und ISO 20022 XML für E-Banking herunterladen">
                      <i class="fas fa-file-code me-1.5"></i> Buchen & Bank-XML (pain.001)
                    </button>
                  </div>
                </div>
              </form>
            </div>
            ` : ''}
          </div>
        </div>
      </div>
    </div>
  `;

  // Autocomplete initialisieren für Soll/Haben und Mitglieder
  setTimeout(() => {
    bhInitKontoAutocompleteForContainer(modalEl);
    bhInitMemberAutocompleteForContainer(modalEl);
  }, 50);
  
  const titleEl = document.getElementById('bhe-modal-title');
  const idEl = document.getElementById('bhe-id');
  const datumEl = document.getElementById('bhe-datum');
  const belegEl = document.getElementById('bhe-beleg');
  const beschreibungEl = document.getElementById('bhe-beschreibung');
  const sollEl = document.getElementById('bhe-soll');
  const habenEl = document.getElementById('bhe-haben');
  const betragEl = document.getElementById('bhe-betrag');
  const typEl = document.getElementById('bhe-typ');
  const submitBtn = document.getElementById('bhe-submit-btn');

  if (entryId) {
    const entry = window._bhJournal.find(j => Number(j.id) === Number(entryId));
    if (entry) {
      idEl.value = entryId;
      
      let formattedDate = entry.datum;
      if (formattedDate) {
        const dateStr = String(formattedDate).trim();
        if (dateStr.includes('T')) {
          formattedDate = dateStr.split('T')[0];
        } else if (dateStr.includes('.')) {
          formattedDate = displayToIso(dateStr);
        }
      }
      datumEl.value = formattedDate || '';
      
      belegEl.value = entry.beleg_nr || '';
      beschreibungEl.value = entry.beschreibung || '';
      sollEl.value = window.bhKontoFormatDisplay(entry.konto_soll || '');
      habenEl.value = window.bhKontoFormatDisplay(entry.konto_haben || '');
      if (sollEl.value && sollEl.value.includes('|')) sollEl.classList.add('is-resolved');
      if (habenEl.value && habenEl.value.includes('|')) habenEl.classList.add('is-resolved');
      betragEl.value = Number(entry.betrag || 0).toFixed(2);
      
      let actionType = entry.typ || 'Kassa';
      if (actionType === 'Ausgabe / Bar' || actionType === 'Kassabuch Bar' || actionType === 'Barzahlung') {
        actionType = 'Kassa';
      } else if (actionType === 'Überweisung Bank') {
        actionType = 'Überweisung';
      } else if (actionType === 'Erlös / Einnahme') {
        actionType = 'Einnahme';
      } else if (actionType === 'Bank-Split' || actionType === 'Bankbuchung') {
        actionType = 'Bank';
      }
      typEl.value = actionType;
      if (!typEl.value) {
        typEl.value = 'Bank';
      }
      
      submitBtn.innerHTML = '<i class="fas fa-save me-1"></i> Änderungen im Journal speichern';

      // Split-Verbund prüfen und Infobox anzeigen (auch wenn Suffix a,b,c fehlt, aber gleicher Belegstamm mehrfach existiert)
      const baseBeleg = window.bhGetSplitBaseBeleg(entry.beleg_nr);
      const splitGroup = baseBeleg ? (window._bhJournal || []).filter(j => {
        return Number(j.jahr) === Number(entry.jahr) && window.bhGetSplitBaseBeleg(j.beleg_nr) === baseBeleg;
      }) : [];

      const warnContainer = document.getElementById('bhe-split-warning-container');
      if (warnContainer) {
        if (splitGroup.length > 1) {
          const splitBal = window.bhCalcSplitGroupBalance ? window.bhCalcSplitGroupBalance(splitGroup, baseBeleg) : null;
          const splitGroupTotal = splitBal ? splitBal.netAmount : splitGroup.reduce((s, j) => s + (Number(j.betrag) || 0), 0);
          const formattedTotal = window.UIFormatKit ? window.UIFormatKit.formatCurrency(splitGroupTotal) : (typeof fmtChf === 'function' ? fmtChf(splitGroupTotal) : 'CHF ' + splitGroupTotal.toFixed(2));
          const dirTxt = splitBal && splitBal.direction === 'outflow' ? ' (Belastung / Ausgang)' : ' (Gutschrift / Eingang)';
          warnContainer.innerHTML = `
            <div class="alert alert-primary border-primary d-flex justify-content-between align-items-center flex-wrap gap-2 mb-3 py-2.5 px-3 rounded-3 shadow-sm" style="background: #eef5ff; border-left: 4px solid #0d6efd;">
              <div>
                <div class="fw-bold text-primary"><i class="fas fa-layer-group me-1.5"></i>Split-Buchung: <span class="font-monospace">${escapeHtml(baseBeleg)}</span></div>
                <div class="small text-muted">Gehört zu einem Verbund von <strong>${splitGroup.length} Positionen</strong> (Effektives Total: <strong>${formattedTotal}</strong>${dirTxt}).</div>
              </div>
              <div class="d-flex gap-2">
                <button type="button" class="btn btn-sm btn-outline-primary bg-white fw-semibold" onclick="bhPrintJournalBeleg(${entry.id})" title="Gesamten Beleg drucken">
                  <i class="fas fa-print me-1"></i>Beleg drucken
                </button>
                <button type="button" class="btn btn-sm btn-primary fw-bold shadow-sm" onclick="bhOpenSplitGroupEditModal('${bhEscJs(baseBeleg)}', ${entry.jahr})">
                  <i class="fas fa-edit me-1"></i>Gesamten Split bearbeiten (${splitGroup.length} Zeilen)
                </button>
              </div>
            </div>
          `;
        } else {
          warnContainer.innerHTML = `
            <div class="alert alert-light border border-secondary-subtle d-flex justify-content-between align-items-center flex-wrap gap-2 mb-3 py-2 px-3 rounded-3 shadow-sm" style="background: #f8fafc;">
              <div class="small text-muted">
                <i class="fas fa-info-circle text-primary me-1.5"></i>Dies ist eine <strong>Einzelbuchung</strong>. Du kannst sie nachträglich in mehrere Teilpositionen aufteilen.
              </div>
              <div>
                <button type="button" class="btn btn-sm btn-outline-primary fw-semibold" onclick="bhConvertEntryToSplit(${entry.id})" title="Buchungssatz nachträglich in mehrere Teilpositionen aufteilen">
                  <i class="fas fa-layer-group me-1.5"></i>In Split-Buchung aufteilen
                </button>
              </div>
            </div>
          `;
        }
      }
    }
  } else {
    idEl.value = '';
    
    belegEl.dataset.userEdited = 'false';
    belegEl.oninput = () => {
      belegEl.dataset.userEdited = 'true';
    };

    const updateAutoBeleg = () => {
      if (idEl.value) return;
      if (belegEl.dataset.userEdited === 'true') return;
      const pfx = window.bhDetermineAutoBelegPrefix(window.bhKontoResolveCode(sollEl.value), window.bhKontoResolveCode(habenEl.value), typEl.value);
      const y = Number(window._bhYear || new Date().getFullYear());
      belegEl.value = (pfx === 'ZA-' && typeof window.bhGetNextPaymentOrderNr === 'function')
        ? window.bhGetNextPaymentOrderNr(y)
        : window.bhGetNextJournalBelegNr(y, pfx);
    };

    sollEl.addEventListener('change', updateAutoBeleg);
    habenEl.addEventListener('change', updateAutoBeleg);
    typEl.onchange = updateAutoBeleg;

    updateAutoBeleg();

    // Zahlungsaufträge im Hintergrund mit Supabase abgleichen, damit ZA-Nummern immer aktuell sind
    const supa = (typeof getBuchhaltungSupabaseClient === 'function') ? getBuchhaltungSupabaseClient() : window.supabaseClient;
    if (supa) {
      supa.from('accounting_payment_orders').select('*').order('created_at', { ascending: false }).then(({ data, error }) => {
        if (!error && Array.isArray(data)) {
          window._bhPaymentOrders = data;
          updateAutoBeleg();
        }
      }).catch(() => {});
    }
  }
  
  const modal = bootstrap.Modal.getOrCreateInstance(modalEl);
  modal.show();
  if (window.UIModalKit && typeof window.UIModalKit.makeMovableAndResizable === 'function') {
    window.UIModalKit.makeMovableAndResizable(modalEl);
  }

  // Cleanup-Handler beim Schliessen des Modals
  modalEl.addEventListener('hidden.bs.modal', () => {
    window._bhKassaSammelRows = null;
    window._bhSammelInitializedInCurrentModal = false;
  }, { once: true });
};

// =====================================================================
// KASSEN-SAMMELBELEG VERWALTUNG & LOGIK
// =====================================================================
window.bhSyncFromSingleEntry = function(force = false) {
  const titelEl = document.getElementById('bh-ks-titel');
  const datumEl = document.getElementById('bh-ks-datum');
  const artEl = document.getElementById('bh-ks-art');

  const singleDatum = document.getElementById('bhe-datum')?.value;
  const singleDesc = document.getElementById('bhe-beschreibung')?.value?.trim() || '';
  const singleSollRaw = document.getElementById('bhe-soll')?.value || '';
  const singleHabenRaw = document.getElementById('bhe-haben')?.value || '';
  const singleSoll = window.bhKontoResolveCode ? window.bhKontoResolveCode(singleSollRaw) : singleSollRaw;
  const singleHaben = window.bhKontoResolveCode ? window.bhKontoResolveCode(singleHabenRaw) : singleHabenRaw;
  const singleBetrag = document.getElementById('bhe-betrag')?.value || '';
  const singleTyp = document.getElementById('bhe-typ')?.value || '';

  // Begünstigte Person / Empfänger aus Einzelbuchung übernehmen
  const singleRec = window.bhReadRecipientForm('bhe');
  const singleMemberPn = singleRec.memberPn;
  const singleMemberName = singleRec.name;
  const singleMemberIban = singleRec.iban;
  const singleMemberAddr = singleRec.address;
  const singleMemberStreet = singleRec.street;
  const singleMemberZip = singleRec.zip;
  const singleMemberCity = singleRec.city;
  const singleSaveIban = singleRec.saveChecked;

  const hasSingleData = Boolean(
    singleDesc || 
    (singleBetrag && parseFloat(singleBetrag) > 0) || 
    singleSoll || 
    singleHaben || 
    singleMemberName ||
    singleMemberIban
  );

  if (!hasSingleData && !force) {
    window._bhKassaSammelRows = [
      { text: '', konto: '4000', kontoSoll: '', kontoHaben: '', betrag: '' },
      { text: '', konto: '4000', kontoSoll: '', kontoHaben: '', betrag: '' }
    ];
    if (titelEl) titelEl.value = '';
    window.bhUpdateKassaSammelArt();
    return false;
  }

  // 1. Datum übernehmen
  if (datumEl && singleDatum) {
    datumEl.value = singleDatum;
  }

  // 2. Begünstigte Person übernehmen (inkl. Quelle, Typ & Kategorie)
  if (singleMemberName || singleMemberIban) {
    if (document.getElementById('bh-ks-member-pn')) document.getElementById('bh-ks-member-pn').value = singleMemberPn;
    if (document.getElementById('bh-ks-external-contact-id')) document.getElementById('bh-ks-external-contact-id').value = singleRec.externalContactId || '';
    if (document.getElementById('bh-ks-recipient-source')) document.getElementById('bh-ks-recipient-source').value = singleRec.source || '';
    if (document.getElementById('bh-ks-recipient-typ')) document.getElementById('bh-ks-recipient-typ').value = singleRec.typ || 'privat';
    if (document.getElementById('bh-ks-recipient-category')) document.getElementById('bh-ks-recipient-category').value = singleRec.category || '';
    if (document.getElementById('bh-ks-save-category-select') && singleRec.category) document.getElementById('bh-ks-save-category-select').value = singleRec.category;
    if (document.getElementById('bh-ks-member-firstname')) document.getElementById('bh-ks-member-firstname').value = singleRec.firstName || '';
    if (document.getElementById('bh-ks-member-lastname')) document.getElementById('bh-ks-member-lastname').value = singleRec.lastName || '';
    if (document.getElementById('bh-ks-member-company')) document.getElementById('bh-ks-member-company').value = singleRec.company || '';
    if (document.getElementById('bh-ks-member-name')) document.getElementById('bh-ks-member-name').value = singleMemberName;
    if (document.getElementById('bh-ks-member-iban')) document.getElementById('bh-ks-member-iban').value = singleMemberIban;
    if (document.getElementById('bh-ks-member-address')) document.getElementById('bh-ks-member-address').value = singleMemberAddr;
    if (document.getElementById('bh-ks-member-street')) document.getElementById('bh-ks-member-street').value = singleMemberStreet;
    if (document.getElementById('bh-ks-member-zip')) document.getElementById('bh-ks-member-zip').value = singleMemberZip;
    if (document.getElementById('bh-ks-member-city')) document.getElementById('bh-ks-member-city').value = singleMemberCity;
    if (document.getElementById('bh-ks-member-search')) document.getElementById('bh-ks-member-search').value = singleMemberName;
    if (typeof window.bhOnRecipientTypeChange === 'function') {
      window.bhOnRecipientTypeChange('bh-ks', false);
    }
    if (typeof window.bhUpdateRecipientCheckboxUi === 'function') {
      window.bhUpdateRecipientCheckboxUi('bh-ks', singleRec.source || 'member', false);
    }
    if (document.getElementById('bh-ks-save-iban-to-member') && typeof singleSaveIban === 'boolean') {
      document.getElementById('bh-ks-save-iban-to-member').checked = singleSaveIban;
    }
    if (typeof window.bhUpdateRecipientCategoryWrap === 'function') {
      window.bhUpdateRecipientCategoryWrap('bh-ks');
    }
    if (singleRec.source === 'manual' || (singleRec.source === 'rental' && !singleMemberAddr)) {
      window.bhToggleRecipientAddressFields('bh-ks', true);
    }
    if (typeof window.bhSyncRecipientDisplay === 'function') {
      window.bhSyncRecipientDisplay('bh-ks');
    }
    const details = document.getElementById('bh-ks-member-details');
    const indicator = document.getElementById('bh-ks-member-toggle-indicator');
    if (details) details.style.display = 'block';
    if (indicator) indicator.innerHTML = 'Ausblenden <i class="fas fa-chevron-up ms-1"></i>';
  }

  // 3. Art / Zahlweg intelligent ableiten
  let derivedArt = 'bank';
  if (singleHaben === '1020' || singleTyp === 'Bank' || singleTyp === 'Überweisung') {
    derivedArt = 'bank';
  } else if (singleHaben === '1000' || (singleTyp === 'Kassa' && singleSoll !== '1000')) {
    derivedArt = 'ausgabe';
  } else if (singleSoll === '1000' || singleTyp === 'Einnahme') {
    derivedArt = 'einnahme';
  } else if (singleSoll && singleHaben && singleSoll !== '1000' && singleSoll !== '1020' && singleHaben !== '1000' && singleHaben !== '1020') {
    derivedArt = 'frei';
  } else {
    derivedArt = 'bank';
  }
  if (artEl) {
    artEl.value = derivedArt;
  }

  // 4. Gesamttitel / Anlass (Belegkopf)
  if (titelEl && singleDesc) {
    titelEl.value = singleDesc;
  }

  // 5. Positionen belegen (Position 1 aus Einzelbuchung, Position 2 leere Folgezeile)
  const pos1Konto = (derivedArt === 'einnahme') ? (singleHaben || '3000') : (singleSoll || '4000');
  window._bhKassaSammelRows = [
    {
      text: singleDesc,
      konto: pos1Konto,
      kontoSoll: singleSoll || '',
      kontoHaben: singleHaben || '',
      betrag: (singleBetrag && parseFloat(singleBetrag) > 0) ? singleBetrag : ''
    },
    {
      text: '',
      konto: (derivedArt === 'einnahme') ? '3000' : '4000',
      kontoSoll: '',
      kontoHaben: '',
      betrag: ''
    }
  ];

  window.bhUpdateKassaSammelArt();

  if (typeof showSuccess === 'function' && hasSingleData) {
    showSuccess('📋 Daten aus Einzelbuchung wurden in den Sammelbeleg übernommen.');
  }

  return true;
};

window.bhInitKassaSammelbeleg = function() {
  const y = Number(window._bhYear || new Date().getFullYear());
  const belegEl = document.getElementById('bh-ks-beleg');
  const artEl = document.getElementById('bh-ks-art');

  if (!window._bhSammelInitializedInCurrentModal) {
    window._bhSammelInitializedInCurrentModal = true;
    window.bhSyncFromSingleEntry(false);
  } else if (!window._bhKassaSammelRows || window._bhKassaSammelRows.length === 0) {
    window._bhKassaSammelRows = [
      { text: '', konto: '4000', kontoSoll: '', kontoHaben: '', betrag: '' },
      { text: '', konto: '4000', kontoSoll: '', kontoHaben: '', betrag: '' }
    ];
    window.bhUpdateKassaSammelArt();
  }

  const art = artEl ? artEl.value : 'bank';
  if (belegEl && (!belegEl.value || belegEl.value.startsWith('Kasse_') || belegEl.value.startsWith('B_Zahl_') || belegEl.value.startsWith('ZA-') || belegEl.value.startsWith('BEL-'))) {
    const pfx = (art === 'bank') ? 'ZA-' : (art === 'ausgabe' || art === 'einnahme' ? 'Kasse_' : 'BEL-');
    belegEl.value = (pfx === 'ZA-' && typeof window.bhGetNextPaymentOrderNr === 'function')
      ? window.bhGetNextPaymentOrderNr(y)
      : window.bhGetNextJournalBelegNr(y, pfx);
  }
};

window.bhUpdateKassaSammelArt = function() {
  bhSyncKassaSammelFromInputs();
  const art = document.getElementById('bh-ks-art') ? document.getElementById('bh-ks-art').value : 'bank';
  const tr = document.getElementById('bh-ks-thead-tr');
  const belegEl = document.getElementById('bh-ks-beleg');
  const y = Number(window._bhYear || new Date().getFullYear());

  if (belegEl && (belegEl.value.startsWith('Kasse_') || belegEl.value.startsWith('B_Zahl_') || belegEl.value.startsWith('ZA-') || belegEl.value.startsWith('BEL-') || !belegEl.value)) {
    const pfx = (art === 'bank') ? 'ZA-' : (art === 'ausgabe' || art === 'einnahme' ? 'Kasse_' : 'BEL-');
    belegEl.value = window.bhGetNextJournalBelegNr(y, pfx);
  }

  const xmlWrap = document.getElementById('bh-ks-xml-btn-wrap');
  if (xmlWrap) {
    xmlWrap.style.display = (art === 'bank') ? 'block' : 'none';
  }

  const bankKontoWrap = document.getElementById('bh-ks-bank-konto-wrap');
  if (bankKontoWrap) {
    bankKontoWrap.style.display = (art === 'bank') ? 'block' : 'none';
  }

  const selectedBankKonto = document.getElementById('bh-ks-bank-konto')?.value || '1020';
  const accountInfo = (art === 'bank') 
    ? `Geldkonto: ${window.bhGetClubBankLabel ? window.bhGetClubBankLabel(selectedBankKonto) : selectedBankKonto}` 
    : (art === 'ausgabe') 
      ? 'Kassenkonto: 1000 Kasse (Bargeldausgabe)' 
      : (art === 'einnahme') 
        ? 'Kassenkonto: 1000 Kasse (Bargeldeinnahme)' 
        : 'Freie Kontierung (individuelle Soll- & Haben-Konten)';

  const infoEl = document.getElementById('bh-ks-account-info');
  if (infoEl) infoEl.innerText = accountInfo;

  if (tr) {
    if (art === 'frei') {
      tr.innerHTML = `
        <th style="width: 38px;" class="text-center">#</th>
        <th>Beschreibung / Positionstext</th>
        <th style="width: 250px;">Soll-Konto</th>
        <th style="width: 250px;">Haben-Konto</th>
        <th style="width: 140px;" class="text-end">Betrag (CHF)</th>
        <th style="width: 45px;" class="text-center">Aktion</th>
      `;
    } else {
      const thLabel = (art === 'einnahme') ? 'Ertragskonto (Haben)' : 'Aufwandskonto (Soll)';
      tr.innerHTML = `
        <th style="width: 38px;" class="text-center">#</th>
        <th>Beschreibung / Positionstext</th>
        <th style="width: 340px;">${thLabel}</th>
        <th style="width: 140px;" class="text-end">Betrag (CHF)</th>
        <th style="width: 45px;" class="text-center">Aktion</th>
      `;
    }
  }
  bhRenderKassaSammelRows();
};

window.bhSyncKassaSammelFromInputs = function() {
  const art = document.getElementById('bh-ks-art') ? document.getElementById('bh-ks-art').value : 'bank';
  const isFrei = (art === 'frei');
  const rows = window._bhKassaSammelRows || [];

  rows.forEach((r, i) => {
    const textEl = document.getElementById(`bh-ks-text-${i}`);
    const amtEl = document.getElementById(`bh-ks-amt-${i}`);
    if (textEl) r.text = textEl.value;
    if (amtEl) r.betrag = amtEl.value;

    if (isFrei) {
      const sollEl = document.getElementById(`bh-ks-soll-${i}`);
      const habenEl = document.getElementById(`bh-ks-haben-${i}`);
      if (sollEl) r.kontoSoll = window.bhKontoResolveCode(sollEl.value);
      if (habenEl) r.kontoHaben = window.bhKontoResolveCode(habenEl.value);
    } else {
      const kontoEl = document.getElementById(`bh-ks-konto-${i}`);
      if (kontoEl) r.konto = window.bhKontoResolveCode(kontoEl.value);
    }
  });
};

window.bhAddKassaSammelRow = function() {
  bhSyncKassaSammelFromInputs();
  (window._bhKassaSammelRows = window._bhKassaSammelRows || []).push({
    text: '',
    konto: '4000',
    kontoSoll: '',
    kontoHaben: '',
    betrag: ''
  });
  bhRenderKassaSammelRows();
};

window.bhRemoveKassaSammelRow = function(idx) {
  bhSyncKassaSammelFromInputs();
  if (window._bhKassaSammelRows && window._bhKassaSammelRows.length > 1) {
    window._bhKassaSammelRows.splice(idx, 1);
  }
  bhRenderKassaSammelRows();
};

window.bhRenderKassaSammelRows = function() {
  const tbody = document.getElementById('bh-ks-tbody');
  if (!tbody) return;

  const art = document.getElementById('bh-ks-art') ? document.getElementById('bh-ks-art').value : 'bank';
  const isFrei = (art === 'frei');
  const rows = window._bhKassaSammelRows || [];

  tbody.innerHTML = rows.map((r, i) => {
    let kontoCells = '';
    if (isFrei) {
      kontoCells = `
        <td>
          <div class="input-group input-group-sm">
            <input type="text" class="form-control form-control-sm bh-konto-ac-input" id="bh-ks-soll-${i}" value="${r.kontoSoll ? window.bhKontoFormatDisplay(r.kontoSoll) : ''}" placeholder="Soll-Konto..." autocomplete="off">
            <button type="button" class="btn btn-outline-secondary px-2" tabindex="-1" onclick="const inp=this.previousElementSibling; inp.focus(); inp.click();" title="Soll-Konto auswählen">
              <i class="fas fa-chevron-down" style="font-size: 10px;"></i>
            </button>
          </div>
        </td>
        <td>
          <div class="input-group input-group-sm">
            <input type="text" class="form-control form-control-sm bh-konto-ac-input" id="bh-ks-haben-${i}" value="${r.kontoHaben ? window.bhKontoFormatDisplay(r.kontoHaben) : ''}" placeholder="Haben-Konto..." autocomplete="off">
            <button type="button" class="btn btn-outline-secondary px-2" tabindex="-1" onclick="const inp=this.previousElementSibling; inp.focus(); inp.click();" title="Haben-Konto auswählen">
              <i class="fas fa-chevron-down" style="font-size: 10px;"></i>
            </button>
          </div>
        </td>
      `;
    } else {
      const labelPlaceholder = (art === 'einnahme') ? 'Ertragskonto suchen...' : 'Aufwandskonto suchen (z.B. 4000)...';
      kontoCells = `
        <td>
          <div class="input-group input-group-sm">
            <input type="text" class="form-control form-control-sm bh-konto-ac-input" id="bh-ks-konto-${i}" value="${r.konto ? window.bhKontoFormatDisplay(r.konto) : ''}" placeholder="${labelPlaceholder}" autocomplete="off">
            <button type="button" class="btn btn-outline-secondary px-2" tabindex="-1" onclick="const inp=this.previousElementSibling; inp.focus(); inp.click();" title="Aufwandskonto auswählen">
              <i class="fas fa-chevron-down" style="font-size: 10px;"></i>
            </button>
          </div>
        </td>
      `;
    }

    return `
      <tr>
        <td class="text-center fw-bold small text-muted">${i + 1}</td>
        <td>
          <input type="text" class="form-control form-control-sm" id="bh-ks-text-${i}" value="${escapeHtml(r.text || '')}" placeholder="z.B. Einkauf Getränke, Reinigung, etc." oninput="bhUpdateKassaSammelLiveTotal()">
        </td>
        ${kontoCells}
        <td>
          <input type="number" step="0.01" min="0.01" class="form-control form-control-sm text-end fw-bold" id="bh-ks-amt-${i}" value="${r.betrag || ''}" placeholder="0.00" oninput="bhUpdateKassaSammelLiveTotal()">
        </td>
        <td class="text-center">
          ${rows.length > 1 ? `<button type="button" class="btn btn-sm btn-outline-danger py-0 px-1.5" onclick="bhRemoveKassaSammelRow(${i})"><i class="fas fa-times"></i></button>` : ''}
        </td>
      </tr>
    `;
  }).join('');

  // Autocomplete initialisieren für Konto-Inputs
  setTimeout(() => bhInitKontoAutocompleteForContainer(tbody), 30);

  bhUpdateKassaSammelLiveTotal();
};

window.bhUpdateKassaSammelLiveTotal = function() {
  bhSyncKassaSammelFromInputs();
  const rows = window._bhKassaSammelRows || [];
  let total = 0;
  let count = 0;

  rows.forEach(r => {
    const a = parseFloat(r.betrag);
    if (!isNaN(a) && a > 0) {
      total += a;
      count++;
    }
  });

  const sumEl = document.getElementById('bh-ks-total-sum');
  if (sumEl) sumEl.textContent = (typeof fmtChf === 'function') ? fmtChf(total) : ('CHF ' + total.toFixed(2));

  const countEl = document.getElementById('bh-ks-pos-count');
  if (countEl) countEl.textContent = rows.length;
};

window.bhSaveKassaSammelbeleg = async function(event, printAfter = false, exportXml = false) {
  if (event) event.preventDefault();
  if (!window.bhCanWrite()) {
    await window.bhAlert('Keine Berechtigung', 'Du hast keine Berechtigung zum Speichern von Sammelbelegen.', 'warning');
    return;
  }
  bhSyncKassaSammelFromInputs();

  const datumEl = document.getElementById('bh-ks-datum');
  const belegEl = document.getElementById('bh-ks-beleg');
  const titelEl = document.getElementById('bh-ks-titel');
  const artEl = document.getElementById('bh-ks-art');

  const datum = datumEl ? datumEl.value : new Date().toISOString().split('T')[0];
  const baseBeleg = belegEl ? belegEl.value.trim() : '';
  const titel = titelEl ? titelEl.value.trim() : '';
  const art = artEl ? artEl.value : 'bank';

  if (!baseBeleg) {
    await window.bhAlert('Belegnummer fehlt', 'Bitte gib eine Belegnummer an.', 'warning');
    if (belegEl) belegEl.focus();
    return;
  }
  if (!titel) {
    await window.bhAlert('Titel fehlt', 'Bitte gib einen Gesamttitel / Anlass an.', 'warning');
    if (titelEl) titelEl.focus();
    return;
  }

  // Empfängerdaten auslesen (Mitglied, externer Kontakt, Mieter oder neu)
  const rec = window.bhReadRecipientForm('bh-ks');
  const memberPn = rec.memberPn;
  const memberName = rec.name;
  const memberIban = rec.iban;
  const memberAddr = rec.address;
  const memberStreet = rec.street;
  const memberZip = rec.zip;
  const memberCity = rec.city;

  if (exportXml && !memberName) {
    await window.bhAlert('Empfänger fehlt', 'Bitte wähle einen Empfänger aus oder trage einen Namen / eine Firma für die Bank-XML (pain.001) ein.', 'warning');
    const sInp = document.getElementById('bh-ks-member-search');
    if (sInp) sInp.focus();
    return;
  }

  if (exportXml && (!memberIban || !/^CH\d{2}[0-9A-Z]{17}$/.test(memberIban))) {
    await window.bhAlert('Schweizer IBAN erforderlich', 'Für die Erstellung der Bank-XML (pain.001) wird eine gültige Schweizer IBAN benötigt.<br><br>Bitte trage die IBAN des Empfängers ein.', 'warning');
    const ibanInp = document.getElementById('bh-ks-member-iban');
    if (ibanInp) {
      const details = document.getElementById('bh-ks-member-details');
      if (details) details.style.display = 'block';
      ibanInp.focus();
    }
    return;
  }

  const rows = window._bhKassaSammelRows || [];
  const validRows = [];

  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const amt = parseFloat(r.betrag);
    if (!r.text.trim() && isNaN(amt)) continue; // leere Zeile überspringen

    if (!r.text.trim()) {
      await window.bhAlert('Beschreibung fehlt', `Bitte gib eine Beschreibung für Position #${i + 1} an.`, 'warning');
      return;
    }
    if (isNaN(amt) || amt <= 0) {
      await window.bhAlert('Ungültiger Betrag', `Bitte gib einen gültigen Betrag (> 0) für Position #${i + 1} an.`, 'warning');
      return;
    }

    if (art === 'frei') {
      if (!r.kontoSoll || !r.kontoHaben) {
        await window.bhAlert('Kontierung unvollständig', `Bitte wähle Soll- und Haben-Konto für Position #${i + 1}.`, 'warning');
        return;
      }
      if (r.kontoSoll === r.kontoHaben) {
        await window.bhAlert('Ungültige Kontierung', `Soll- und Haben-Konto für Position #${i + 1} dürfen nicht identisch sein.`, 'warning');
        return;
      }
      validRows.push({
        text: r.text.trim(),
        soll: r.kontoSoll,
        haben: r.kontoHaben,
        betrag: amt
      });
    } else {
      if (!r.konto) {
        await window.bhAlert('Gegenkonto fehlt', `Bitte wähle ein Gegenkonto für Position #${i + 1} aus.`, 'warning');
        return;
      }
      if (art === 'bank' && (r.konto === '1020' || r.konto === '1021' || r.konto === '1022')) {
        await window.bhAlert('Ungültiges Gegenkonto', `Das Aufwandskonto für Position #${i + 1} darf nicht das Bankkonto selbst sein.`, 'warning');
        return;
      }
      if (art === 'ausgabe' && r.konto === '1000') {
        await window.bhAlert('Ungültiges Gegenkonto', `Das Aufwandskonto für Position #${i + 1} darf nicht das Kassenkonto 1000 sein.`, 'warning');
        return;
      }
      if (art === 'einnahme' && r.konto === '1000') {
        await window.bhAlert('Ungültiges Gegenkonto', `Das Ertragskonto für Position #${i + 1} darf nicht das Kassenkonto 1000 sein.`, 'warning');
        return;
      }
      validRows.push({
        text: r.text.trim(),
        soll: (art === 'einnahme') ? '1000' : r.konto,
        haben: (art === 'einnahme') ? r.konto : ((art === 'bank') ? (document.getElementById('bh-ks-bank-konto')?.value || '1020') : '1000'),
        betrag: amt
      });
    }
  }

  if (validRows.length === 0) {
    await window.bhAlert('Keine Positionen', 'Bitte erfasse mindestens eine gültige Position mit Text, Gegenkonto und Betrag.', 'warning');
    return;
  }

  const saveBtn = document.getElementById('bh-ks-save-btn');
  const printBtn = document.getElementById('bh-ks-save-print-btn');
  const xmlBtn = document.getElementById('bh-ks-save-xml-btn');
  if (saveBtn) saveBtn.disabled = true;
  if (printBtn) printBtn.disabled = true;
  if (xmlBtn) xmlBtn.disabled = true;
  if (saveBtn) saveBtn.innerHTML = '<span class="spinner-border spinner-border-sm me-1"></span>Speichere Sammelbeleg...';

  // Empfänger/IBAN bei Bedarf in Supabase speichern (Mitglied, externer Kontakt oder Neuanlage)
  const supaPre = (typeof getBuchhaltungSupabaseClient === 'function') ? getBuchhaltungSupabaseClient() : window.supabaseClient;
  if (supaPre && typeof window.bhPersistRecipientIfRequested === 'function') {
    await window.bhPersistRecipientIfRequested('bh-ks', supaPre);
  }

  const recipientData = memberName ? {
    name: memberName,
    iban: memberIban,
    address: memberAddr,
    street: memberStreet,
    zip: memberZip,
    city: memberCity,
    personNumber: memberPn
  } : null;

  const year = Number(window._bhYear || new Date().getFullYear());
  const savedEntries = [];

  try {
    const supa = (typeof getBuchhaltungSupabaseClient === 'function') ? getBuchhaltungSupabaseClient() : (window.supabaseClient || null);
    if (!supa) throw new Error("Supabase-Client nicht verfügbar");

    // FALL 1: BANK-ÜBERWEISUNG -> ALS ZAHLUNGSAUFTRAG VORMERKEN (KEINE BELEGNUMMER-BLOCKIERUNG IM JOURNAL!)
    if (art === 'bank') {
      const selectedBankKonto = document.getElementById('bh-ks-bank-konto')?.value || '1020';
      const totalAmt = validRows.reduce((s, r) => s + r.betrag, 0);

      const orderPayload = {
        jahr: year,
        datum: datum,
        execution_date: datum,
        member_pn: memberPn || null,
        recipient_name: memberName || titel || 'Auszahlung',
        recipient_street: memberStreet || '',
        recipient_zip: memberZip || '',
        recipient_city: memberCity || '',
        recipient_iban: memberIban || '',
        betrag: totalAmt,
        konto_soll: validRows[0].soll,
        konto_haben: selectedBankKonto,
        beschreibung: titel,
        positions: validRows.map(vr => ({
          text: vr.text,
          soll: vr.soll,
          haben: vr.haben || selectedBankKonto,
          betrag: vr.betrag
        })),
        status: exportXml ? 'exportiert' : 'pendent',
        exported_at: exportXml ? new Date().toISOString() : null
      };

      const savedOrder = await window.bhInsertPaymentOrderWithRetry(supa, orderPayload);
      window._bhPaymentOrders = window._bhPaymentOrders || [];
      window._bhPaymentOrders.unshift(savedOrder);

      if (typeof showSuccess === 'function') {
        showSuccess(`🎉 Zahlungsauftrag ${savedOrder.order_nr} (CHF ${totalAmt.toFixed(2)}, Konto ${selectedBankKonto}) erfolgreich erfasst!`);
      }

      const modalEl = document.getElementById('bhModalNewEntry');
      if (modalEl) {
        const bsModal = bootstrap.Modal.getInstance(modalEl);
        if (bsModal) bsModal.hide();
      }
      window._bhKassaSammelRows = null;
      window._bhSammelInitializedInCurrentModal = false;

      if (document.getElementById('bhModalPaymentOrders')?.classList.contains('show') && typeof window.bhRenderPaymentOrdersModalContent === 'function') {
        window.bhRenderPaymentOrdersModalContent();
      }

      if (printAfter) {
        bhPrintJournalBeleg([{
          beleg_nr: savedOrder.order_nr,
          datum: datum,
          beschreibung: titel,
          betrag: totalAmt,
          konto_soll: validRows[0].soll,
          konto_haben: selectedBankKonto
        }], titel, recipientData);
      }

      if (exportXml && recipientData && recipientData.iban) {
        bhDownloadPain001Xml([{
          beleg_nr: savedOrder.order_nr,
          datum: datum,
          beschreibung: titel,
          betrag: totalAmt,
          konto_haben: selectedBankKonto
        }], recipientData);
      }

      setTimeout(async () => {
        if (typeof loadBuchhaltungData === 'function') await loadBuchhaltungData(true, true);
      }, 500);
      return;
    }

    // FALL 2: KASSE / FREIE KONTEN -> ATOMAR & RETRY-SICHER DIREKT IM JOURNAL BUCHEN
    const journalPfx = (art === 'ausgabe' || art === 'einnahme') ? 'Kasse_' : 'BEL-';
    const isExplicitCustomBeleg = Boolean(baseBeleg) && !/^(Kasse_|BEL-|B_Zahl_|B_Wirt_|B_Spar_|ZA-)\d{4}-\d+$/i.test(baseBeleg);
    const { data: insertedRows } = await window.bhInsertJournalWithRetry(supa, {
      year,
      prefix: journalPfx,
      explicitBelegNr: isExplicitCustomBeleg ? baseBeleg : '',
      buildRows: (assignedBase) => validRows.map((vr, i) => {
        const subSuffix = validRows.length > 1 ? window.bhFormatSplitSuffix(i) : '';
        const belegNr = `${assignedBase}${subSuffix}`;
        const desc = validRows.length > 1 ? `${titel} (${vr.text})` : `${titel} - ${vr.text}`;
        return {
          jahr: year,
          datum: datum,
          beleg_nr: belegNr,
          beschreibung: desc,
          konto_soll: vr.soll,
          konto_haben: vr.haben,
          betrag: vr.betrag,
          typ: (art === 'einnahme' ? 'Einnahme' : 'Kassa'),
          buchungstyp: (typeof getBuchungstyp === 'function') ? getBuchungstyp(vr.soll, vr.haben) : 'TRANSIT'
        };
      })
    });

    (insertedRows || []).forEach((supaData, i) => {
      const newEntry = (supaData && supaData.id) ? {
        ...supaData,
        id: Number(supaData.id),
        jahr: Number(supaData.jahr),
        betrag: Number(supaData.betrag)
      } : {
        id: Date.now() + i,
        ...supaData
      };
      window._bhJournal = window._bhJournal || [];
      window._bhJournal.push(newEntry);
      savedEntries.push(newEntry);
    });

    if (typeof showSuccess === 'function') {
      showSuccess(`🎉 Sammelbeleg mit ${savedEntries.length} Positionen erfolgreich gebucht!`);
    }

    const modalEl = document.getElementById('bhModalNewEntry');
    if (modalEl) {
      const bsModal = bootstrap.Modal.getInstance(modalEl);
      if (bsModal) bsModal.hide();
    }
    window._bhKassaSammelRows = null;
    window._bhSammelInitializedInCurrentModal = false;

    if (typeof recalculateLiveAccountBalances === 'function') recalculateLiveAccountBalances();
    if (typeof updateAccountingKPIs === 'function') updateAccountingKPIs();
    if (typeof renderActiveAccountingTab === 'function') renderActiveAccountingTab();

    if (printAfter && savedEntries.length > 0) {
      bhPrintJournalBeleg(savedEntries, titel, recipientData);
    }

    if (exportXml && savedEntries.length > 0 && recipientData && recipientData.iban) {
      bhDownloadPain001Xml(savedEntries, recipientData);
    }

    setTimeout(async () => {
      if (typeof loadBuchhaltungData === 'function') await loadBuchhaltungData(true, true);
    }, 1500);

  } catch (err) {
    if (window.bhAlert) {
      await window.bhAlert('Fehler beim Buchen des Sammelbelegs', err.message || String(err), 'danger');
    } else if (typeof showError === 'function') {
      showError('Fehler beim Buchen des Sammelbelegs: ' + (err.message || err));
    }
  } finally {
    if (saveBtn) {
      saveBtn.disabled = false;
      saveBtn.innerHTML = '<i class="fas fa-check-circle me-1.5"></i> Nur Sammelbeleg buchen';
    }
    if (printBtn) {
      printBtn.disabled = false;
      printBtn.innerHTML = '<i class="fas fa-print me-1.5"></i> Buchen & Beleg drucken';
    }
    if (xmlBtn) {
      xmlBtn.disabled = false;
      xmlBtn.innerHTML = '<i class="fas fa-file-code me-1.5"></i> Buchen & Bank-XML (pain.001)';
    }
  }
};

window.bhSaveAndPrintSingleJournalEntry = function(event, exportXml = false) {
  bhSaveJournalEntry(event, true, exportXml);
};

// =====================================================================
// DRUCKFUNKTION FÜR KASSEN-, BANK- UND SAMMELBELEGE (A4 PRINT-TEMPLATE)
// =====================================================================
window.bhPrintJournalBeleg = function(entriesOrIds, customTitle, recipientData) {
  let entries = [];
  if (!entriesOrIds) return;
  if (Array.isArray(entriesOrIds)) {
    entries = entriesOrIds.map(item => {
      if (typeof item === 'object' && item !== null) return item;
      return (window._bhJournal || []).find(j => Number(j.id) === Number(item));
    }).filter(Boolean);
  } else if (typeof entriesOrIds === 'object') {
    entries = [entriesOrIds];
  } else {
    const found = (window._bhJournal || []).find(j => Number(j.id) === Number(entriesOrIds));
    if (found) entries = [found];
  }

  if (entries.length === 0) {
    window.bhAlert('Keine Daten', 'Keine Buchungsdaten zum Drucken gefunden.', 'warning');
    return;
  }

  // Automatische Verbund-Erkennung beim Drucken:
  // Wenn ein einzelner Eintrag gedruckt wird, der Teil eines Split-Verbunds ist:
  if (entries.length === 1) {
    const singleEntry = entries[0];
    const baseBeleg = window.bhGetSplitBaseBeleg ? window.bhGetSplitBaseBeleg(singleEntry.beleg_nr) : singleEntry.beleg_nr;
    if (baseBeleg) {
      const siblings = (window._bhJournal || []).filter(j => {
        return Number(j.jahr) === Number(singleEntry.jahr) && (window.bhGetSplitBaseBeleg ? window.bhGetSplitBaseBeleg(j.beleg_nr) === baseBeleg : false);
      });
      if (siblings.length > 1) {
        siblings.sort((a, b) => String(a.beleg_nr).localeCompare(String(b.beleg_nr)));
        entries = siblings;
      }
    }
  }

  const belegNrs = Array.from(new Set(entries.map(e => e.beleg_nr).filter(Boolean)));
  let belegNrDisplay = belegNrs.join(', ') || 'Ohne Belegnummer';
  if (entries.length > 1 && typeof window.bhGetSplitBaseBeleg === 'function') {
    const bases = Array.from(new Set(entries.map(e => window.bhGetSplitBaseBeleg(e.beleg_nr)).filter(Boolean)));
    if (bases.length === 1 && bases[0] && bases[0] !== entries[0].beleg_nr) {
      const suffixes = entries.map(e => String(e.beleg_nr).slice(bases[0].length)).filter(Boolean);
      const alphaToNum = (s) => {
        const clean = String(s || '').toLowerCase();
        if (!/^[a-z]{1,2}$/.test(clean)) return null;
        let val = 0;
        for (let i = 0; i < clean.length; i++) {
          val = val * 26 + (clean.charCodeAt(i) - 96);
        }
        return val;
      };
      const nums = suffixes.map(alphaToNum);
      const isContiguous = suffixes.length >= 3 && nums.every(n => n !== null) && nums.every((n, i) => i === 0 || n === nums[i - 1] + 1);
      belegNrDisplay = isContiguous
        ? `${bases[0]} (${suffixes[0]}\u2013${suffixes[suffixes.length - 1]})`
        : `${bases[0]} (${suffixes.join(', ')})`;
    }
  }
  
  const belegDatum = entries[0].datum ? (typeof isoToDisplay === 'function' ? isoToDisplay(entries[0].datum) : entries[0].datum) : new Date().toLocaleDateString('de-CH');
  const splitBal = window.bhCalcSplitGroupBalance ? window.bhCalcSplitGroupBalance(entries, belegNrDisplay) : null;
  const totalAmount = (splitBal && splitBal.anchorAccount) ? splitBal.netAmount : entries.reduce((s, e) => s + (Number(e.betrag) || 0), 0);
  const title = customTitle || (entries.length === 1 ? entries[0].beschreibung : `Abrechnung (${entries.length} Positionen)`);
  
  // Situative Erkennung: Banküberweisung vs. Kassa vs. Umbuchung
  let isBank = false;
  let isCash = false;
  let cashInflow = 0;
  let cashOutflow = 0;
  entries.forEach(e => {
    const soll = String(e.konto_soll || '').trim();
    const haben = String(e.konto_haben || '').trim();
    const typ = String(e.typ || '').trim();
    const amt = Math.abs(Number(e.betrag) || 0);

    if (soll === '1000' || haben === '1000' || typ === 'Kassa') {
      isCash = true;
      if (soll === '1000') cashInflow += amt;
      if (haben === '1000') cashOutflow += amt;
    } else if (soll.startsWith('102') || haben.startsWith('102') || typ === 'Bank' || typ === 'Überweisung') {
      isBank = true;
      if (soll.startsWith('102')) cashInflow += amt;
      if (haben.startsWith('102')) cashOutflow += amt;
    } else {
      if (haben.startsWith('3')) cashInflow += amt;
      else if (soll.startsWith('4') || soll.startsWith('5') || soll.startsWith('6') || soll.startsWith('7') || soll.startsWith('8')) cashOutflow += amt;
    }
  });

  const isEinnahme = (splitBal && splitBal.anchorAccount) ? (splitBal.direction === 'inflow') : (cashInflow >= cashOutflow);
  let belegType = '';
  let belegSubTitle = 'Finanzbuchhaltung &middot; Belegwesen Vereinsrechnung';
  let paymentMethodLabel = '';

  if (isBank) {
    belegType = isEinnahme ? 'Bank-Gutschrift / Einnahme' : 'Bank-Auszahlung / Vergütungsbeleg';
    paymentMethodLabel = isEinnahme ? 'Bank-Zahlungseingang (Gutschrift auf 1020 Vereinskonto)' : 'Banküberweisung (Auszahlung via 1020 Vereinskonto)';
  } else if (isCash) {
    belegType = isEinnahme ? 'Kassen-Einnahme' : 'Kassen-Auszahlung';
    belegSubTitle = 'Kassabuch &middot; Belegwesen Vereinsrechnung';
    paymentMethodLabel = isEinnahme ? 'Bareinzahlung (Eingang in Kasse 1000)' : 'Barauszahlung (Geld aus Kasse 1000)';
  } else {
    belegType = isEinnahme ? 'Ertragsbeleg' : 'Aufwands- / Umbuchungsbeleg';
    paymentMethodLabel = 'Umbuchung / Verrechnung';
  }
  const belegTypeRowLabel = `${belegType}:`;

  // Auto-Detect Mitglied oder externer Kontakt falls kein recipientData explizit übergeben wurde
  if (!recipientData) {
    const allTexts = entries.map(e => `${e.beschreibung || ''} ${customTitle || ''}`).join(' ');
    const allLower = allTexts.toLowerCase();
    const foundMember = (window._bhMembers || []).find(m => {
      const full = `${m.first_name} ${m.last_name}`.toLowerCase();
      const fn = String(m.first_name || '').toLowerCase();
      const ln = String(m.last_name || '').toLowerCase();
      return (fn.length > 2 && ln.length > 2 && allLower.includes(full)) ||
             (m.person_number && allTexts.includes(String(m.person_number)));
    });
    if (foundMember) {
      const addr = [foundMember.street, `${foundMember.post_code || ''} ${foundMember.city || ''}`.trim()].filter(Boolean).join(', ');
      recipientData = {
        name: `${foundMember.first_name} ${foundMember.last_name}`,
        iban: foundMember.iban || '',
        address: addr,
        street: foundMember.street || '',
        zip: foundMember.post_code || '',
        city: foundMember.city || '',
        personNumber: foundMember.person_number
      };
    } else {
      const extList = (Array.isArray(window._bhExternalContacts) && window._bhExternalContacts.length > 0)
        ? window._bhExternalContacts
        : (Array.isArray(window._externalContacts) ? window._externalContacts : []);
      const foundExt = extList.find(c => {
        const isF = c.typ === 'firma' || Boolean(c.firma);
        const nm = String(isF ? (c.firma || c.name || '') : [c.vorname, c.nachname].filter(Boolean).join(' ')).trim().toLowerCase();
        return nm.length > 3 && allLower.includes(nm);
      });
      if (foundExt) {
        const isF = foundExt.typ === 'firma' || Boolean(foundExt.firma);
        const nm = isF ? (foundExt.firma || foundExt.name || '') : [foundExt.vorname, foundExt.nachname].filter(Boolean).join(' ');
        const addr = [foundExt.strasse, `${foundExt.plz || ''} ${foundExt.ort || ''}`.trim()].filter(Boolean).join(', ');
        recipientData = {
          name: nm,
          iban: foundExt.iban || '',
          address: addr,
          street: foundExt.strasse || '',
          zip: foundExt.plz || '',
          city: foundExt.ort || ''
        };
      }
    }
  }

  function formatMoney(val) {
    if (typeof fmtChf === 'function') {
      const res = fmtChf(val);
      return String(res).startsWith('CHF') ? res : 'CHF ' + res;
    }
    return 'CHF ' + Number(val || 0).toFixed(2);
  }

  const kontenrahmen = window._bhKontenrahmen || [];
  const ibanRegex = /\s*\(?(CH\d{2}(?:\s?[0-9A-Z]){17})\)?/i;
  const bankIbansMap = new Map();

  function getKontoParts(code) {
    const cleanCode = String(code || '').trim();
    const matched = kontenrahmen.find(k => String(k.konto).trim() === cleanCode);
    const full = matched ? `${matched.konto} ${matched.bezeichnung}` : (cleanCode || '–');
    const ibanMatch = full.match(ibanRegex);
    let shortLabel = full;
    if (ibanMatch) {
      const extractedIban = ibanMatch[1].replace(/\s+/g, ' ').trim();
      shortLabel = full.replace(ibanRegex, '').replace(/\s{2,}/g, ' ').trim() || cleanCode;
      if (cleanCode && !bankIbansMap.has(cleanCode)) {
        bankIbansMap.set(cleanCode, { code: cleanCode, shortLabel, iban: extractedIban });
      }
    }
    return { full, shortLabel };
  }

  // Gemeinsamen Text-Präfix bei Sammel-/Splitbelegen automatisch in den Betreff ziehen
  let sharedRawPrefix = '';
  let sharedPrefixTitle = '';
  if (entries.length > 1) {
    const descs = entries.map(e => String(e.beschreibung || '').trim());
    if (descs.every(Boolean)) {
      let lcp = descs[0];
      for (let i = 1; i < descs.length; i++) {
        const cur = descs[i];
        let j = 0;
        while (j < lcp.length && j < cur.length && lcp[j] === cur[j]) j++;
        lcp = lcp.slice(0, j);
        if (!lcp) break;
      }
      let cutEnd = -1;
      [': ', ' - ', ' \u2013 '].forEach(sep => {
        const idx = lcp.lastIndexOf(sep);
        if (idx >= 6) {
          const candidateEnd = idx + sep.length;
          if (candidateEnd > cutEnd) cutEnd = candidateEnd;
        }
      });
      if (cutEnd > 0) {
        const candidate = lcp.slice(0, cutEnd);
        if (descs.every(d => d.slice(candidate.length).trim().length > 0)) {
          sharedRawPrefix = candidate;
          sharedPrefixTitle = candidate.replace(/[:\-\u2013\s]+$/, '').trim();
        }
      }
    }
  }

  const compactTitle = sharedPrefixTitle
    ? (customTitle && !String(customTitle).includes(sharedPrefixTitle)
        ? `${customTitle} \u00b7 ${sharedPrefixTitle}`
        : `${sharedPrefixTitle} (${entries.length} Pos.)`)
    : title;

  const isSingle = (entries.length === 1);

  // Kassier Name und aktuelles Datum ermitteln
  const rawUser = window.currentUser || localStorage.getItem('portal_user');
  let userName = 'Vorstand / Kassier';
  if (typeof rawUser === 'string' && rawUser.trim()) {
    userName = rawUser.trim();
  } else if (typeof rawUser === 'object' && rawUser !== null) {
    userName = rawUser.display_name || rawUser.name || rawUser.full_name || rawUser.email || 'Vorstand / Kassier';
  }
  const todayDate = new Date();
  const todayFormatted = `${String(todayDate.getDate()).padStart(2, '0')}.${String(todayDate.getMonth() + 1).padStart(2, '0')}.${todayDate.getFullYear()}`;

  const tableRowsHtml = entries.map((e, idx) => {
    const s = String(e.konto_soll || '').trim();
    const h = String(e.konto_haben || '').trim();
    const isAbzug = splitBal && splitBal.anchorAccount && (
      (splitBal.direction === 'inflow' && h === splitBal.anchorAccount) ||
      (splitBal.direction === 'outflow' && s === splitBal.anchorAccount)
    );
    const sign = isAbzug ? '- ' : '';
    const amtColor = isAbzug ? '#dc3545' : '#212529';
    const fullDesc = String(e.beschreibung || '').trim();
    const compactDesc = sharedRawPrefix ? fullDesc.slice(sharedRawPrefix.length).trim() : fullDesc;
    const sollParts = getKontoParts(e.konto_soll);
    const habenParts = getKontoParts(e.konto_haben);

    return `
    <tr>
      <td class="col-idx">${idx + 1}</td>
      <td class="col-beleg">${escapeHtml(e.beleg_nr || '–')}</td>
      <td class="col-desc">
        <span class="compact-only"><strong>${escapeHtml(compactDesc)}</strong>${isAbzug ? ' <span class="abzug-badge">(Abzug)</span>' : ''}</span>
        <span class="detailed-only"><strong>${escapeHtml(fullDesc)}</strong>${isAbzug ? ' <span class="abzug-badge">(Abzug / Minderung)</span>' : ''}</span>
      </td>
      <td class="col-konto">
        <span class="compact-only">${escapeHtml(sollParts.shortLabel)}</span>
        <span class="detailed-only">${escapeHtml(sollParts.full)}</span>
      </td>
      <td class="col-konto">
        <span class="compact-only">${escapeHtml(habenParts.shortLabel)}</span>
        <span class="detailed-only">${escapeHtml(habenParts.full)}</span>
      </td>
      <td class="col-amt" style="color: ${amtColor};">${sign}${formatMoney(e.betrag)}</td>
    </tr>
  `;
  }).join('');

  const bankIbansList = Array.from(bankIbansMap.values());

  const printWindow = window.open('', '_blank', 'width=950,height=800');
  if (!printWindow) {
    window.bhAlert('Popup blockiert', 'Der Popup-Blocker ist aktiv. Bitte erlaube Popups für diese Seite, um den Beleg zu drucken.', 'warning');
    return;
  }
  printWindow.opener = null;

  printWindow.document.write(`
    <!DOCTYPE html>
    <html lang="de">
    <head>
      <meta charset="utf-8">
      <title>${escapeHtml(belegType)}_${escapeHtml((typeof window.bhGetSplitBaseBeleg === 'function' ? window.bhGetSplitBaseBeleg(belegNrs[0]) : belegNrs[0]) || 'Druck')}</title>
      <style>
        * { box-sizing: border-box; }
        body {
          font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
          color: #212529;
          background: #fff;
          margin: 0;
          padding: 25px;
          font-size: 13px;
          line-height: 1.4;
        }
        body.is-compact {
          max-width: 210mm;
          margin: 0 auto;
          padding: 14px 18px;
          font-size: 11px;
          line-height: 1.28;
        }
        body.is-compact .detailed-only { display: none !important; }
        body:not(.is-compact) .compact-only { display: none !important; }

        .no-print {
          margin-bottom: 16px;
          display: flex;
          gap: 10px;
          flex-wrap: wrap;
          align-items: center;
          justify-content: space-between;
          background: #e7f1ff;
          border: 1px solid #b6d4fe;
          padding: 8px 14px;
          border-radius: 8px;
        }
        body.is-compact .no-print { margin-bottom: 12px; }

        .header-container {
          display: flex;
          justify-content: space-between;
          align-items: flex-start;
          border-bottom: 2px solid #0d6efd;
          padding-bottom: 12px;
          margin-bottom: 20px;
          gap: 12px;
        }
        body.is-compact .header-container {
          padding-bottom: 7px;
          margin-bottom: 10px;
        }
        .club-title {
          font-size: 20px;
          font-weight: 800;
          color: #0b5ed7;
          margin: 0 0 4px 0;
          letter-spacing: 0.5px;
        }
        body.is-compact .club-title {
          font-size: 17px;
          margin-bottom: 2px;
        }
        .club-sub {
          font-size: 12px;
          color: #6c757d;
          margin: 0;
        }
        body.is-compact .club-sub { font-size: 10.5px; }

        .doc-title-badge { text-align: right; }
        .doc-title {
          font-size: 18px;
          font-weight: 800;
          margin: 0 0 4px 0;
          color: #212529;
          text-transform: uppercase;
        }
        body.is-compact .doc-title {
          font-size: 14.5px;
          margin-bottom: 2px;
        }
        .beleg-badge {
          display: inline-block;
          background: #e7f1ff;
          color: #0d6efd;
          padding: 4px 10px;
          border-radius: 4px;
          font-weight: bold;
          font-family: monospace;
          font-size: 13px;
          border: 1px solid #b6d4fe;
        }
        body.is-compact .beleg-badge {
          padding: 2px 8px;
          font-size: 11px;
        }

        .recipient-box {
          margin-bottom: 20px;
          background: #f8faff;
          border: 1px solid #b6d4fe;
          border-left: 4px solid #0d6efd;
          border-radius: 6px;
          padding: 12px 16px;
          display: flex;
          justify-content: space-between;
          align-items: flex-start;
          gap: 15px;
        }
        body.is-compact .recipient-box {
          margin-bottom: 8px;
          padding: 7px 11px;
          gap: 10px;
        }

        .meta-box {
          display: flex;
          gap: 20px;
          background: #f8f9fa;
          border: 1px solid #dee2e6;
          border-radius: 6px;
          padding: 12px 16px;
          margin-bottom: 20px;
        }
        body.is-compact .meta-box {
          gap: 12px;
          padding: 6px 11px;
          margin-bottom: 8px;
        }
        .meta-item { flex: 1; min-width: 0; }
        .meta-label {
          font-size: 10px;
          text-transform: uppercase;
          color: #6c757d;
          font-weight: bold;
          margin-bottom: 2px;
        }
        body.is-compact .meta-label {
          font-size: 8.5px;
          margin-bottom: 1px;
        }
        .meta-value {
          font-size: 14px;
          font-weight: 600;
          color: #212529;
        }
        body.is-compact .meta-value { font-size: 11.5px; }
        .meta-total {
          color: #0b5ed7;
          font-size: 16px;
          font-variant-numeric: tabular-nums;
        }
        body.is-compact .meta-total { font-size: 13.5px; }

        .bank-info-strip {
          background: #f8f9fa;
          border: 1px solid #dee2e6;
          border-radius: 5px;
          padding: 4px 10px;
          margin-bottom: 8px;
          font-size: 10px;
          color: #495057;
          display: flex;
          flex-wrap: wrap;
          gap: 12px;
        }

        table.beleg-table {
          width: 100%;
          border-collapse: collapse;
          margin-bottom: 14px;
        }
        table.beleg-table thead { display: table-header-group; }
        table.beleg-table tr {
          break-inside: avoid;
          page-break-inside: avoid;
        }
        table.beleg-table th {
          background: #f1f4f9;
          color: #495057;
          border: 1px solid #dee2e6;
          padding: 8px 10px;
          font-size: 11px;
          text-transform: uppercase;
          letter-spacing: 0.5px;
          text-align: left;
        }
        body.is-compact table.beleg-table th {
          padding: 4px 6px;
          font-size: 9.5px;
          letter-spacing: 0.3px;
        }
        table.beleg-table td {
          border: 1px solid #dee2e6;
          padding: 8px 10px;
          vertical-align: top;
        }
        body.is-compact table.beleg-table td {
          padding: 3.5px 6px;
          font-size: 10.5px;
          line-height: 1.25;
        }

        td.col-idx, th.col-idx { text-align: center; width: 35px; font-weight: bold; }
        body.is-compact td.col-idx, body.is-compact th.col-idx { width: 26px; }

        td.col-beleg { font-family: monospace; font-size: 11px; width: 130px; }
        th.col-beleg { width: 130px; }
        body.is-compact td.col-beleg { font-size: 9.5px; white-space: nowrap; width: 106px; }
        body.is-compact th.col-beleg { width: 106px; }

        td.col-konto { font-size: 11.5px; }
        body.is-compact td.col-konto { font-size: 10px; width: 140px; }
        body.is-compact th.col-konto { width: 140px; }

        td.col-amt, th.col-amt {
          text-align: right;
          font-weight: bold;
          white-space: nowrap;
          width: 110px;
          font-variant-numeric: tabular-nums;
        }
        body.is-compact td.col-amt, body.is-compact th.col-amt { width: 88px; }

        .abzug-badge {
          font-size: 10px;
          color: #dc3545;
          font-weight: bold;
          white-space: nowrap;
        }
        body.is-compact .abzug-badge { font-size: 9.5px; }

        .total-row td {
          background: #f8f9fa;
          border-top: 2px solid #0d6efd;
          font-size: 15px;
          font-weight: 800;
        }
        body.is-compact .total-row td {
          padding: 5px 6px;
          font-size: 12px;
        }

        @media print {
          .no-print { display: none !important; }
          body { margin: 0; padding: 0; max-width: none; font-size: 12px; }
          body.is-compact { margin: 0; padding: 0; max-width: none; font-size: 10.5px; }
          @page { size: A4 portrait; margin: 10mm; }
        }
      </style>
    </head>
    <body class="is-compact">
      <!-- Aktionen im Browserfenster (wird beim Ausdrucken ausgeblendet) -->
      <div class="no-print">
        <div style="font-size: 12.5px; font-weight: 600; color: #0b5ed7;">
          Beleganzeige: <strong>${escapeHtml(belegType)}</strong> (${escapeHtml(belegNrDisplay)})
        </div>
        <div style="display: flex; gap: 10px; align-items: center; flex-wrap: wrap;">
          <label style="display: flex; align-items: center; gap: 5px; cursor: pointer; font-size: 12px; color: #212529; font-weight: 500; user-select: none;">
            <input type="checkbox" id="toggle-compact-mode" checked onchange="toggleCompactMode(this.checked)">
            Sparsame Ansicht (weniger Seiten)
          </label>
          ${(isBank && !isEinnahme && recipientData && recipientData.iban) ? `
            <button type="button" onclick="downloadPain001Xml()" style="background: #198754; color: #fff; border: none; padding: 6px 12px; border-radius: 6px; font-weight: bold; cursor: pointer; font-size: 12px;">
              📥 ISO 20022 XML (pain.001) herunterladen
            </button>
          ` : ''}
          <button type="button" onclick="window.print()" style="background: #0d6efd; color: #fff; border: none; padding: 6px 12px; border-radius: 6px; font-weight: bold; cursor: pointer; font-size: 12px;">
            🖨️ Beleg drucken
          </button>
        </div>
      </div>

      <div class="header-container">
        <div>
          <h1 class="club-title">Sportschützen Muhen</h1>
          <p class="club-sub">${belegSubTitle}</p>
        </div>
        <div class="doc-title-badge">
          <div class="doc-title">${escapeHtml(belegType)}</div>
          <div class="beleg-badge">${escapeHtml(belegNrDisplay)}</div>
        </div>
      </div>

      ${(!isEinnahme && recipientData && recipientData.name) ? `
      <div class="recipient-box">
        <div>
          <div style="font-size: 10px; text-transform: uppercase; color: #0d6efd; font-weight: bold; margin-bottom: 2px;">Begünstigte Person / Empfänger</div>
          <div style="font-size: 14px; font-weight: 800; color: #212529;">
            ${escapeHtml(recipientData.name)}
            ${recipientData.personNumber ? `<span style="font-size: 11px; font-weight: normal; color: #6c757d; font-family: monospace;">(#${escapeHtml(recipientData.personNumber)})</span>` : ''}
          </div>
          ${recipientData.address ? `<div style="font-size: 11.5px; color: #495057; margin-top: 1px;">${escapeHtml(recipientData.address)}</div>` : ''}
        </div>
        <div style="text-align: right;">
          <div style="font-size: 10px; text-transform: uppercase; color: #6c757d; font-weight: bold; margin-bottom: 2px;">Zahlungsweg &amp; Verbindung</div>
          ${recipientData.iban ? `
            <div style="font-family: monospace; font-size: 12.5px; font-weight: bold; color: #0b5ed7;">${escapeHtml(recipientData.iban)}</div>
            <div style="font-size: 10.5px; color: #6c757d; margin-top: 1px;">${escapeHtml(paymentMethodLabel)}</div>
          ` : `
            <div style="font-size: 11.5px; font-weight: bold; color: #212529;">${escapeHtml(paymentMethodLabel)}</div>
          `}
        </div>
      </div>
      ` : ''}

      <div class="meta-box">
        <div class="meta-item">
          <div class="meta-label">Belegdatum</div>
          <div class="meta-value">${escapeHtml(belegDatum)}</div>
        </div>
        ${(isEinnahme && recipientData && recipientData.name) ? `
        <div class="meta-item">
          <div class="meta-label">Zahler / Mitglied</div>
          <div class="meta-value">${escapeHtml(recipientData.name)}${recipientData.personNumber ? ` <span style="font-size: 10.5px; font-weight: normal; color: #6c757d; font-family: monospace;">(#${escapeHtml(recipientData.personNumber)})</span>` : ''}</div>
        </div>
        ` : ''}
        <div class="meta-item" style="flex: 2;">
          <div class="meta-label">Betreff / Verwendungszweck</div>
          <div class="meta-value">
            <span class="compact-only">${escapeHtml(compactTitle)}</span>
            <span class="detailed-only">${escapeHtml(title)}</span>
          </div>
        </div>
        <div class="meta-item" style="text-align: right;">
          <div class="meta-label">Total Betrag</div>
          <div class="meta-value meta-total">${formatMoney(totalAmount)}</div>
        </div>
      </div>

      ${bankIbansList.length > 0 ? `
      <div class="bank-info-strip compact-only">
        ${bankIbansList.map(b => `<span><strong>${escapeHtml(b.shortLabel)}:</strong> <span style="font-family: monospace;">${escapeHtml(b.iban)}</span></span>`).join('')}
      </div>
      ` : ''}

      <table class="beleg-table">
        <thead>
          <tr>
            <th class="col-idx">#</th>
            <th class="col-beleg">Beleg-Nr</th>
            <th>Beschreibung / Buchungstext</th>
            <th class="col-konto">Soll-Konto</th>
            <th class="col-konto">Haben-Konto</th>
            <th class="col-amt">Betrag</th>
          </tr>
        </thead>
        <tbody>
          ${tableRowsHtml}
          <tr class="total-row">
            <td colspan="5" style="text-align: right; text-transform: uppercase;">${escapeHtml(belegTypeRowLabel)}</td>
            <td class="col-amt" style="color: #0b5ed7;">${formatMoney(totalAmount)}</td>
          </tr>
        </tbody>
      </table>

      <script>
        function toggleCompactMode(enabled) {
          document.body.classList.toggle('is-compact', !!enabled);
        }
        function downloadPain001Xml() {
          if (window.opener && typeof window.opener.bhDownloadPain001Xml === 'function') {
            window.opener.bhDownloadPain001Xml(${JSON.stringify(entries).replace(/<\//g, '<\\/')}, ${JSON.stringify(recipientData).replace(/<\//g, '<\\/')});
          } else {
            var info = document.createElement('div');
            info.style.cssText = 'margin:10px auto;max-width:500px;padding:10px 14px;background:#fff3cd;color:#664d03;border:1px solid #ffecb5;border-radius:6px;font-size:12px;';
            info.textContent = 'Das Hauptfenster ist nicht mehr geöffnet. Bitte schliesse diese Druckansicht und lade den Export direkt im Portal.';
            document.body.insertBefore(info, document.body.firstChild);
          }
        }
        window.onload = function() {
          setTimeout(function() {
            window.print();
          }, 350);
        };
      <\/script>
    </body>
    </html>
  `);
  printWindow.document.close();
};

// POST-Request zum Speichern/Aktualisieren des Buchungssatzes
window.bhSaveJournalEntry = async function(event, printAfter = false, exportXml = false) {
  if (event) event.preventDefault();
  if (!window.bhCanWrite()) {
    await window.bhAlert('Keine Berechtigung', 'Du hast keine Berechtigung zum Speichern von Buchungen.', 'warning');
    return;
  }
  
  const submitBtn = document.getElementById('bhe-submit-btn');
  const printBtn = document.getElementById('bhe-save-print-btn');
  const xmlBtn = document.getElementById('bhe-save-xml-btn');
  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.innerHTML = '<span class="spinner-border spinner-border-sm me-2"></span> Übermittle an Hauptbuch...';
  }
  if (printBtn) printBtn.disabled = true;
  if (xmlBtn) xmlBtn.disabled = true;
  
  const payload = {
    action:       'saveJournalEntry',
    id:           document.getElementById('bhe-id').value || null,
    jahr:         window._bhYear,
    datum:        document.getElementById('bhe-datum').value,
    beleg_nr:     document.getElementById('bhe-beleg').value.trim(),
    beschreibung: document.getElementById('bhe-beschreibung').value.trim(),
    konto_soll:   window.bhKontoResolveCode(document.getElementById('bhe-soll').value),
    konto_haben:  window.bhKontoResolveCode(document.getElementById('bhe-haben').value),
    betrag:       Number(document.getElementById('bhe-betrag').value),
    typ:          document.getElementById('bhe-typ').value
  };
  
  const resetActionButtons = () => {
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.innerHTML = payload.id ? '<i class="fas fa-save me-1"></i> Änderungen im Journal speichern' : '<i class="fas fa-check-circle me-1"></i> Buchung speichern';
    }
    if (printBtn) printBtn.disabled = false;
    if (xmlBtn) xmlBtn.disabled = false;
  };

  if (!payload.konto_soll && !payload.konto_haben) {
    await window.bhAlert('Konto fehlt', 'Mindestens ein Konto (Soll oder Haben) muss angegeben werden!', 'danger');
    resetActionButtons();
    return;
  }
  if (payload.konto_soll && payload.konto_haben && payload.konto_soll === payload.konto_haben) {
    await window.bhAlert('Ungültige Kontierung', 'Soll- und Haben-Konto dürfen nicht identisch sein (Gegenkonto erforderlich)!', 'danger');
    resetActionButtons();
    return;
  }

  // Empfängerdaten auslesen (Mitglied, externer Kontakt, Mieter oder neu)
  const rec = window.bhReadRecipientForm('bhe');
  const memberPn = rec.memberPn;
  const memberName = rec.name;
  const memberIban = rec.iban;
  const memberAddr = rec.address;
  const memberStreet = rec.street;
  const memberZip = rec.zip;
  const memberCity = rec.city;

  if (exportXml && !memberName) {
    await window.bhAlert('Empfänger fehlt', 'Bitte wähle einen Empfänger aus oder trage einen Namen / eine Firma für die Bank-XML (pain.001) ein.', 'warning');
    const sInp = document.getElementById('bhe-member-search');
    if (sInp) {
      const details = document.getElementById('bhe-member-details');
      if (details) details.style.display = 'block';
      sInp.focus();
    }
    resetActionButtons();
    return;
  }

  if (exportXml && (!memberIban || !/^CH\d{2}[0-9A-Z]{17}$/.test(memberIban))) {
    await window.bhAlert('Schweizer IBAN erforderlich', 'Für die Erstellung der Bank-XML (pain.001) wird eine gültige Schweizer IBAN benötigt. Bitte trage die IBAN des Empfängers ein.', 'warning');
    const ibanInp = document.getElementById('bhe-member-iban');
    if (ibanInp) {
      const details = document.getElementById('bhe-member-details');
      if (details) details.style.display = 'block';
      ibanInp.focus();
    }
    resetActionButtons();
    return;
  }
  
  // Validierung des Buchungsjahres gegenüber dem Datum (ohne UTC-Verschiebung)
  const datumMatch = String(payload.datum || '').match(/^(\d{4})-/);
  const entryYear = datumMatch ? Number(datumMatch[1]) : null;
  if (entryYear && entryYear !== Number(window._bhYear)) {
    const confirmMsg = `Das eingegebene Datum liegt im Jahr ${entryYear}, du buchst jedoch im aktiven Buchungsjahr ${window._bhYear}. Möchtest du diese Buchung trotzdem durchführen?`;
    const ok = await window.bhConfirm('Buchungsdatum weicht ab', confirmMsg, {
      type: 'warning',
      confirmText: 'Trotzdem buchen',
      cancelText: 'Abbrechen'
    });
    if (!ok) {
      resetActionButtons();
      return;
    }
  }

  // Empfänger/IBAN bei Bedarf in Supabase speichern (Mitglied, externer Kontakt oder Neuanlage)
  const supaRec = (typeof getBuchhaltungSupabaseClient === 'function') ? getBuchhaltungSupabaseClient() : window.supabaseClient;
  if (supaRec && typeof window.bhPersistRecipientIfRequested === 'function') {
    await window.bhPersistRecipientIfRequested('bhe', supaRec);
  }

  const recipientData = memberName ? {
    name: memberName,
    iban: memberIban,
    address: memberAddr,
    street: memberStreet,
    zip: memberZip,
    city: memberCity,
    personNumber: memberPn
  } : null;
  
  try {
    let savedEntry = null;

    // 1. BANK-ÜBERWEISUNG (NEUANLAGE) -> ALS ZAHLUNGSAUFTRAG VORMERKEN (KEINE BELEGNUMMER-BLOCKIERUNG IM JOURNAL!)
    const isKassaType = String(payload.typ || '').toLowerCase().includes('kass');
    if (!payload.id && (exportXml || payload.typ === 'Überweisung' || (!isKassaType && payload.beleg_nr && payload.beleg_nr.startsWith('ZA-')))) {
      const supa = (typeof getBuchhaltungSupabaseClient === 'function') ? getBuchhaltungSupabaseClient() : window.supabaseClient;
      if (!supa) throw new Error("Supabase-Client nicht verfügbar");

      const year = Number(payload.jahr || window._bhYear || new Date().getFullYear());
      const orderHabenKonto = (payload.konto_haben && String(payload.konto_haben).startsWith('102')) ? payload.konto_haben : '1020';
      const orderPayload = {
        jahr: year,
        datum: payload.datum || new Date().toISOString().slice(0, 10),
        execution_date: payload.datum || new Date().toISOString().slice(0, 10),
        member_pn: memberPn || null,
        recipient_name: memberName || payload.beschreibung || 'Auszahlung',
        recipient_street: memberStreet || '',
        recipient_zip: memberZip || '',
        recipient_city: memberCity || '',
        recipient_iban: memberIban || '',
        betrag: Number(payload.betrag || 0),
        konto_soll: payload.konto_soll,
        konto_haben: orderHabenKonto,
        beschreibung: payload.beschreibung,
        positions: [{
          text: payload.beschreibung,
          soll: payload.konto_soll,
          haben: orderHabenKonto,
          betrag: Number(payload.betrag || 0)
        }],
        status: exportXml ? 'exportiert' : 'pendent',
        exported_at: exportXml ? new Date().toISOString() : null
      };

      const savedOrder = await window.bhInsertPaymentOrderWithRetry(supa, orderPayload);
      window._bhPaymentOrders = window._bhPaymentOrders || [];
      window._bhPaymentOrders.unshift(savedOrder);

      showSuccess(`🎉 Zahlungsauftrag ${savedOrder.order_nr} (CHF ${Number(savedOrder.betrag).toFixed(2)}, Konto ${orderHabenKonto}) erfolgreich erfasst!`);

      const modalEl = document.getElementById('bhModalNewEntry');
      if (modalEl) {
        const modal = bootstrap.Modal.getInstance(modalEl);
        if (modal) modal.hide();
      }
      window._bhKassaSammelRows = null;
      window._bhSammelInitializedInCurrentModal = false;

      if (document.getElementById('bhModalPaymentOrders')?.classList.contains('show') && typeof window.bhRenderPaymentOrdersModalContent === 'function') {
        window.bhRenderPaymentOrdersModalContent();
      }

      if (printAfter) {
        bhPrintJournalBeleg([{
          beleg_nr: savedOrder.order_nr,
          datum: savedOrder.datum,
          beschreibung: savedOrder.beschreibung,
          betrag: savedOrder.betrag,
          konto_soll: savedOrder.konto_soll,
          konto_haben: orderHabenKonto
        }], savedOrder.beschreibung, recipientData);
      }

      if (exportXml && recipientData && recipientData.iban) {
        bhDownloadPain001Xml([{
          beleg_nr: savedOrder.order_nr,
          datum: savedOrder.datum,
          beschreibung: savedOrder.beschreibung,
          betrag: savedOrder.betrag,
          konto_haben: orderHabenKonto
        }], recipientData);
      }

      setTimeout(async () => {
        await loadBuchhaltungData(true, true);
      }, 500);
      return;
    }

    // 2. Supabase-First Write (Kasse, Umbuchung, Edit)
    const supa = (typeof getBuchhaltungSupabaseClient === 'function') ? getBuchhaltungSupabaseClient() : window.supabaseClient;
    if (!supa) throw new Error("Supabase-Client nicht verfügbar");

    const jObj = {
      jahr: Number(payload.jahr || new Date().getFullYear()),
      datum: payload.datum || new Date().toISOString().slice(0, 10),
      beleg_nr: payload.beleg_nr || '',
      beschreibung: payload.beschreibung || '',
      konto_soll: payload.konto_soll,
      konto_haben: payload.konto_haben,
      betrag: Number(payload.betrag || 0),
      typ: payload.typ || 'Kassa',
      buchungstyp: (typeof getBuchungstyp === 'function') ? getBuchungstyp(payload.konto_soll, payload.konto_haben) : 'TRANSIT'
    };
    const isEdit = Boolean(payload.id);
    if (isEdit) {
      const targetId = Number(payload.id);
      const { data, error } = await supa.from('accounting_journal').update(jObj).eq('id', targetId).select().single();
      if (error) throw new Error(error.message || 'Fehler beim Aktualisieren des Buchungssatzes in Supabase');
      if (data) savedEntry = data;
    } else {
      const autoPfx = (typeof window.bhDetermineAutoBelegPrefix === 'function')
        ? window.bhDetermineAutoBelegPrefix(jObj.konto_soll, jObj.konto_haben, jObj.typ)
        : 'BEL-';
      const isAutoLike = !jObj.beleg_nr || /^(Kasse_|BEL-|B_Zahl_|B_Wirt_|B_Spar_|ZA-)\d{4}-\d+$/i.test(jObj.beleg_nr);
      const { data: insRows } = await window.bhInsertJournalWithRetry(supa, {
        year: jObj.jahr,
        prefix: autoPfx,
        explicitBelegNr: isAutoLike ? '' : jObj.beleg_nr,
        buildRows: (assignedBelegNr) => [{ ...jObj, beleg_nr: assignedBelegNr }]
      });
      if (insRows && insRows[0]) {
        savedEntry = insRows[0];
        payload.id = insRows[0].id;
      }
    }

    // Supabase ist Single Source of Truth

    showSuccess(isEdit ? "🎉 Buchungssatz erfolgreich aktualisiert!" : "🎉 Buchungssatz erfolgreich im Journal registriert!");
    
    const modalEl = document.getElementById('bhModalNewEntry');
    if (modalEl) {
      const modal = bootstrap.Modal.getInstance(modalEl);
      if (modal) modal.hide();
    }
    window._bhKassaSammelRows = null;
    window._bhSammelInitializedInCurrentModal = false;
    
    if (!savedEntry) {
      savedEntry = {
        ...payload,
        id: payload.id || Date.now()
      };
    }

    savedEntry = {
      ...savedEntry,
      id: Number(savedEntry.id),
      jahr: Number(savedEntry.jahr),
      betrag: Number(savedEntry.betrag)
    };

    if (savedEntry && savedEntry.id) {
      const numId = Number(savedEntry.id);
      window._bhSelectedJournalIds = window._bhSelectedJournalIds || new Set();
      window._bhSelectedJournalIds.clear();
      window._bhSelectedJournalIds.add(numId);
      window._bhJournalAnchorId = numId;
      window._bhJournalFocusId = numId;
      window._bhLastCheckedJournalId = numId;
      if (typeof window.bhUpdateJournalSelectionUI === 'function') {
        window.bhUpdateJournalSelectionUI();
      }
    }

    window._bhJournal = window._bhJournal || [];
    const idx = window._bhJournal.findIndex(j => Number(j.id) === Number(savedEntry.id));
    if (idx !== -1) {
      window._bhJournal[idx] = savedEntry;
    } else {
      window._bhJournal.unshift(savedEntry);
    }
    recalculateLiveAccountBalances();
    updateAccountingKPIs();
    renderActiveAccountingTab();
    
    if (printAfter) {
      bhPrintJournalBeleg([savedEntry], payload.beschreibung, recipientData);
    }

    if (exportXml && recipientData && recipientData.iban) {
      bhDownloadPain001Xml([savedEntry], recipientData);
    }

    setTimeout(async () => {
      if (typeof loadBuchhaltungData === 'function') await loadBuchhaltungData(true, true);
    }, 1000);
  } catch (err) {
    if (window.bhAlert) {
      await window.bhAlert('Fehler beim Buchen', err.message || String(err), 'danger');
    } else if (typeof showError === 'function') {
      showError('Fehler beim Buchen: ' + (err.message || err));
    }
  } finally {
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.innerHTML = isEdit ? '<i class="fas fa-save me-1"></i> Änderungen im Journal speichern' : '<i class="fas fa-check-circle me-1"></i> Buchung speichern';
    }
    if (printBtn) printBtn.disabled = false;
    if (xmlBtn) xmlBtn.disabled = false;
  }
};

// =====================================================================
// MODUL-ERKENNUNG & STATUS-RÜCKSETZUNG BEIM LÖSCHEN VON JOURNALZEILEN
// =====================================================================

/**
 * Erkennt automatisch verknüpfte Module (Rechnungen, Jahresbeitrag, Vermietung, Inventar),
 * die mit einer oder mehreren Journalzeilen in Verbindung stehen und als bezahlt markiert sind.
 * @param {Object|Array} entries Einzelne Journalzeile oder Liste von Split-Zeilen
 * @returns {Promise<Object>} Erkannte Entitäten und Flag hasLinkedPaid
 */
window.bhDetectLinkedModulesForJournal = async function(entries) {
  const list = Array.isArray(entries) ? entries : [entries];
  const supa = (typeof getBuchhaltungSupabaseClient === 'function') ? getBuchhaltungSupabaseClient() : window.supabaseClient;

  const result = {
    hasLinkedPaid: false,
    invoices: [],
    contributions: [],
    rentals: [],
    deposits: [],
    paymentIds: [],
    allBelegs: [],
    entryIds: []
  };

  if (!list.length || !supa) return result;

  const entryIds = list.map(e => Number(e.id)).filter(id => !isNaN(id) && id > 0);
  result.entryIds = entryIds;
  const belegs = new Set();
  list.forEach(e => {
    const b = String(e.beleg_nr || '').trim();
    if (b) {
      belegs.add(b);
      const base = window.bhGetSplitBaseBeleg ? window.bhGetSplitBaseBeleg(b) : b.replace(/[a-z]$/i, '');
      if (base) belegs.add(base);
    }
  });
  result.allBelegs = Array.from(belegs);

  // Rechnungsnummern & Vermietungsnummern aus Buchungstexten parsen (z.B. MV-26-0396, VM-2026-001, RE-2026-0005, V-2026-001)
  const invIdRegex = /\b((?:MV|VM|RE|INV|DEP|DP|VT|V|JB|RE-JB)-\d{2,4}-[\w-]+)\b/gi;
  const parsedInvIds = new Set();
  const rentalNrRegex = /\b(V-\d{4}-\d{3,4})\b/gi;
  const parsedRentalNrs = new Set();

  list.forEach(e => {
    const text = String(e.beschreibung || '');
    let m;
    while ((m = invIdRegex.exec(text)) !== null) {
      parsedInvIds.add(m[1].trim());
    }
    while ((m = rentalNrRegex.exec(text)) !== null) {
      parsedRentalNrs.add(m[1].trim());
    }
  });

  // 1. invoice_payments nach journal_entry_id oder document_ref durchsuchen (sichere parametrisierte .in-Abfragen)
  const foundInvoiceIds = new Set(parsedInvIds);
  const foundPaymentIds = new Set();

  try {
    const payQueries = [];
    if (entryIds.length > 0) {
      payQueries.push(supa.from('invoice_payments').select('id, invoice_id, journal_entry_id, document_ref').in('journal_entry_id', entryIds));
    }
    if (result.allBelegs.length > 0) {
      payQueries.push(supa.from('invoice_payments').select('id, invoice_id, journal_entry_id, document_ref').in('document_ref', result.allBelegs));
    }
    if (payQueries.length > 0) {
      const payResults = await Promise.all(payQueries);
      payResults.forEach(({ data: payRows, error }) => {
        if (error) console.warn("⚠️ [bhDetectLinked] invoice_payments Abfragefehler:", error.message);
        (payRows || []).forEach(p => {
          if (p.id) foundPaymentIds.add(p.id);
          if (p.invoice_id) foundInvoiceIds.add(String(p.invoice_id));
        });
      });
    }
    result.paymentIds = Array.from(foundPaymentIds);
  } catch (err) {
    console.warn("⚠️ [bhDetectLinked] Hinweis bei invoice_payments Abfrage:", err);
  }

  // 2. Invoices abfragen (nach gefundenen IDs oder Beleg-Referenz)
  try {
    const invQueries = [];
    const invIdList = Array.from(foundInvoiceIds);
    if (invIdList.length > 0) {
      invQueries.push(supa.from('invoices').select('id, recipient_name, total_amount, open_amount, status, type, source_module, source_id, document_ref').in('id', invIdList));
    }
    if (result.allBelegs.length > 0) {
      invQueries.push(supa.from('invoices').select('id, recipient_name, total_amount, open_amount, status, type, source_module, source_id, document_ref').in('document_ref', result.allBelegs));
    }
    if (invQueries.length > 0) {
      const invResults = await Promise.all(invQueries);
      invResults.forEach(({ data: invRows, error }) => {
        if (error) console.warn("⚠️ [bhDetectLinked] invoices Abfragefehler:", error.message);
        (invRows || []).forEach(inv => {
          if (!result.invoices.some(existing => String(existing.id) === String(inv.id))) {
            result.invoices.push(inv);
            if (inv.status === 'bezahlt' || inv.status === 'teilbezahlt') {
              result.hasLinkedPaid = true;
            }
            if (inv.source_module === 'vermietung' || String(inv.id).startsWith('VM-') || String(inv.source_id).startsWith('V-')) {
              parsedRentalNrs.add(inv.source_id || inv.id);
            }
          }
        });
      });
    }
  } catch (err) {
    console.warn("⚠️ [bhDetectLinked] Hinweis bei invoices Abfrage:", err);
  }

  // In-Memory Ergänzung falls Rechnungen bereits im Client geladen sind
  if (window._invoices && Array.isArray(window._invoices)) {
    window._invoices.forEach(inv => {
      const matchesId = foundInvoiceIds.has(String(inv.id));
      const matchesBeleg = inv.document_ref && result.allBelegs.includes(String(inv.document_ref));
      if ((matchesId || matchesBeleg) && !result.invoices.some(i => String(i.id) === String(inv.id))) {
        result.invoices.push(inv);
        if (inv.status === 'bezahlt' || inv.status === 'teilbezahlt') {
          result.hasLinkedPaid = true;
        }
      }
    });
  }

  // 3. Jahresbeiträge (contributions_header) prüfen
  const invIdsForContrib = result.invoices.map(i => i.id);
  try {
    const cQueries = [];
    if (invIdsForContrib.length > 0) {
      cQueries.push(supa.from('contributions_header').select('id, person_number, year, status, gesamt, invoice_id, document_ref').in('invoice_id', invIdsForContrib));
    }
    if (result.allBelegs.length > 0) {
      cQueries.push(supa.from('contributions_header').select('id, person_number, year, status, gesamt, invoice_id, document_ref').in('document_ref', result.allBelegs));
    }
    if (cQueries.length > 0) {
      const cResults = await Promise.all(cQueries);
      cResults.forEach(({ data: cRows, error }) => {
        if (error) console.warn("⚠️ [bhDetectLinked] contributions_header Abfragefehler:", error.message);
        (cRows || []).forEach(c => {
          if (!result.contributions.some(existing => String(existing.id) === String(c.id))) {
            result.contributions.push(c);
            if (c.status === 'bezahlt') {
              result.hasLinkedPaid = true;
            }
          }
        });
      });
    }
  } catch (err) {
    console.warn("⚠️ [bhDetectLinked] Hinweis bei contributions_header Abfrage:", err);
  }

  // 4. Vermietungen (rental_requests) prüfen
  try {
    const rQueries = [];
    if (invIdsForContrib.length > 0) {
      rQueries.push(supa.from('rental_requests').select('id, booking_number, first_name, last_name, status, is_paid, status_raiffeisen, invoice_id').in('invoice_id', invIdsForContrib));
    }
    if (parsedRentalNrs.size > 0) {
      rQueries.push(supa.from('rental_requests').select('id, booking_number, first_name, last_name, status, is_paid, status_raiffeisen, invoice_id').in('booking_number', Array.from(parsedRentalNrs)));
    }
    if (rQueries.length > 0) {
      const rResults = await Promise.all(rQueries);
      rResults.forEach(({ data: rentRows, error }) => {
        if (error) console.warn("⚠️ [bhDetectLinked] rental_requests Abfragefehler:", error.message);
        (rentRows || []).forEach(r => {
          if (!result.rentals.some(existing => String(existing.id) === String(r.id))) {
            result.rentals.push(r);
            if (r.status === 'paid' || r.is_paid || r.status_raiffeisen === 'fibu_gebucht') {
              result.hasLinkedPaid = true;
            }
          }
        });
      });
    }
  } catch (err) {
    console.warn("⚠️ [bhDetectLinked] Hinweis bei rental_requests Abfrage:", err);
  }

  // 5. Inventar-Depots (inventory_deposits) prüfen
  if (invIdsForContrib.length > 0) {
    try {
      const { data: depRows } = await supa.from('inventory_deposits')
        .select('id, member_id, item_id, category, amount, status, invoice_id')
        .in('invoice_id', invIdsForContrib);
      if (depRows && depRows.length > 0) {
        depRows.forEach(d => {
          result.deposits.push(d);
          const st = String(d.status || '').toLowerCase();
          if (st === 'offen' || st === 'retour' || st === 'hinterlegt' || st === 'bezahlt') {
            result.hasLinkedPaid = true;
          }
        });
      }
    } catch (err) {
      console.warn("⚠️ [bhDetectLinked] Hinweis bei inventory_deposits Abfrage:", err);
    }
  }

  return result;
};

// Gemeinsamer Helper: Gibt CAMT-Transaktionen im Bankabgleich wieder frei (matchedJournalEntry, matchedBeleg, matchedInvoice)
window.bhReleaseBankMatchResults = function({ entryIds = [], belegs = [], baseBelegs = [], invoiceIds = [] } = {}) {
  if (!Array.isArray(window._bhBankMatchResults) || window._bhBankMatchResults.length === 0) return;
  const idSet = new Set(entryIds.map(id => Number(id)));
  const belegSet = new Set(belegs.map(b => String(b || '').trim()).filter(Boolean));
  const baseSet = new Set(baseBelegs.map(b => String(b || '').trim()).filter(Boolean));
  const invSet = new Set(invoiceIds.map(id => String(id || '').trim()).filter(Boolean));
  const resolveBase = (b) => window.bhGetSplitBaseBeleg ? window.bhGetSplitBaseBeleg(b) : String(b || '').replace(/[a-z]$/i, '');

  let changed = false;
  window._bhBankMatchResults.forEach(tx => {
    const matchInvId = tx.matchedInvoice ? String(tx.matchedInvoice.id).trim() : null;
    const matchBeleg = tx.matchedBeleg ? String(tx.matchedBeleg).trim() : null;
    const mjId = tx.matchedJournalEntry ? Number(tx.matchedJournalEntry.id) : null;
    const mjBeleg = tx.matchedJournalEntry && tx.matchedJournalEntry.beleg_nr ? String(tx.matchedJournalEntry.beleg_nr).trim() : null;
    const matchesBase = (b) => b && (baseSet.has(resolveBase(b)) || Array.from(baseSet).some(base => b.startsWith(base)));

    if ((mjId && idSet.has(mjId)) ||
        (matchInvId && invSet.has(matchInvId)) ||
        (matchBeleg && (belegSet.has(matchBeleg) || matchesBase(matchBeleg))) ||
        (mjBeleg && (belegSet.has(mjBeleg) || matchesBase(mjBeleg)))) {
      tx.alreadyBooked = false;
      tx.alreadyPaidInvoice = false;
      tx.alreadyPaidJb = false;
      delete tx.bookedDate;
      delete tx.matchedJournalEntry;
      delete tx.matchedBeleg;
      changed = true;
    }
  });

  if (changed && typeof bhBankRenderResults === 'function' && window._bhBankActiveFilter) {
    bhBankRenderResults(window._bhBankActiveFilter);
  }
};

/**
 * Setzt den Status in verknüpften Modulen kaskadierend zurück
 * @param {Object} linkedInfo Von bhDetectLinkedModulesForJournal ermittelte Verknüpfungen
 */
window.bhCascadeResetLinkedModules = async function(linkedInfo) {
  if (!linkedInfo) return;
  const supa = (typeof getBuchhaltungSupabaseClient === 'function') ? getBuchhaltungSupabaseClient() : window.supabaseClient;
  if (!supa) throw new Error('Supabase-Verbindung nicht verfügbar.');

  const nowIso = new Date().toISOString();
  const warnings = [];

  // 1a. Verknüpfte Zahlungseinträge in invoice_payments gezielt entfernen (Trigger trg_invoice_payments_sync berechnet Saldo/Status neu)
  if (Array.isArray(linkedInfo.paymentIds) && linkedInfo.paymentIds.length > 0) {
    const { error: delPayErr } = await supa.from('invoice_payments').delete().in('id', linkedInfo.paymentIds);
    if (delPayErr) warnings.push(`Zahlungseinträge: ${delPayErr.message}`);
  }

  // 1b. Invoices synchronisieren / bereinigen & PDF gemäss AGENTS.md Regel 6 neu generieren
  if (linkedInfo.invoices && linkedInfo.invoices.length > 0) {
    for (const inv of linkedInfo.invoices) {
      try {
        // Fallback falls Zahlung ohne invoice_payments-Eintrag direkt auf invoices stand (z. B. Altdaten)
        const { data: remainingPays, error: remErr } = await supa.from('invoice_payments').select('id').eq('invoice_id', inv.id);
        if (remErr) {
          warnings.push(`Rechnung ${inv.id}: ${remErr.message}`);
          continue;
        }
        const hasRemaining = Array.isArray(remainingPays) && remainingPays.length > 0;

        if (!hasRemaining) {
          const { error: updInvErr } = await supa.from('invoices').update({
            status: 'offen',
            open_amount: inv.total_amount || 0,
            payment_date: null,
            payment_method: null,
            document_ref: null,
            updated_at: nowIso
          }).eq('id', inv.id);
          if (updInvErr) warnings.push(`Rechnung ${inv.id}: ${updInvErr.message}`);
        }

        const { data: freshInv } = await supa.from('invoices').select('status, open_amount, total_paid, payment_date, payment_method, document_ref').eq('id', inv.id).single();

        // Lokalen Cache aktualisieren
        const cachedInv = (window._invoices || []).find(i => String(i.id) === String(inv.id));
        if (cachedInv && freshInv) {
          cachedInv.status = freshInv.status;
          cachedInv.open_amount = Number(freshInv.open_amount ?? (inv.total_amount || 0));
          cachedInv.total_paid = Number(freshInv.total_paid || 0);
          cachedInv.payment_date = freshInv.payment_date || null;
          cachedInv.payment_method = freshInv.payment_method || null;
          cachedInv.document_ref = freshInv.document_ref || null;
        }

        // PDF-Neugenerierung gemäss AGENTS.md Regel 6 anstossen
        if (window.RechnungsCore && typeof window.RechnungsCore.renderPdf === 'function') {
          window.RechnungsCore.renderPdf(inv.id, { forceRecreate: true }).catch(pdfErr => {
            console.warn(`⚠️ Hintergrund-PDF-Neugenerierung (${inv.id}) nach Rücksetzung:`, pdfErr);
          });
        }
      } catch (e) {
        warnings.push(`Rechnung ${inv.id}: ${e.message || e}`);
      }
    }
    if (typeof window.renderRechnungen === 'function') {
      window.renderRechnungen();
    }
  }

  // 2. Jahresbeiträge (contributions_header) zurücksetzen
  if (linkedInfo.contributions && linkedInfo.contributions.length > 0) {
    for (const jb of linkedInfo.contributions) {
      try {
        const { error: jbErr } = await supa.from('contributions_header').update({
          status: 'offen',
          payment_date: null,
          payment_method: null,
          document_ref: null,
          updated_at: nowIso
        }).eq('id', jb.id);
        if (jbErr) warnings.push(`Jahresbeitrag ${jb.id}: ${jbErr.message}`);

        const cachedJb = (window._jbAllBeitraege || []).find(h => String(h.id) === String(jb.id));
        if (cachedJb) {
          cachedJb.status = 'offen';
          cachedJb.payment_date = null;
          cachedJb.payment_method = null;
          cachedJb.document_ref = null;
        }
      } catch (e) {
        warnings.push(`Jahresbeitrag ${jb.id}: ${e.message || e}`);
      }
    }
  }

  // 3. Vermietung (rental_requests) zurücksetzen
  if (linkedInfo.rentals && linkedInfo.rentals.length > 0) {
    for (const r of linkedInfo.rentals) {
      try {
        const { error: rErr } = await supa.from('rental_requests').update({
          status: 'confirmed',
          is_paid: false,
          status_raiffeisen: 'offen',
          datum_raiffeisen: null,
          kommentar_raiffeisen: 'Zahlungsbuchung im Journal gelöscht, Status auf bestätigt zurückgesetzt',
          updated_at: nowIso
        }).eq('id', r.id);
        if (rErr) warnings.push(`Vermietung ${r.id}: ${rErr.message}`);

        if (r.status === 'confirmed') {
          const { error: logErr } = await supa.from('rental_status_logs').insert([{
            rental_request_id: r.id,
            previous_status: r.status,
            new_status: 'confirmed',
            comment: 'Zahlung im Journal gelöscht, Status zurückgesetzt',
            changed_by: 'FIBU Journal'
          }]);
          if (logErr) warnings.push(`Vermietungs-Log ${r.id}: ${logErr.message}`);
        }
      } catch (e) {
        warnings.push(`Vermietung ${r.id}: ${e.message || e}`);
      }
    }
  }

  // 4. Inventar-Depots (inventory_deposits) zurücksetzen
  if (linkedInfo.deposits && linkedInfo.deposits.length > 0) {
    window._inventarNeedsReload = true;
    for (const dep of linkedInfo.deposits) {
      try {
        const { error: depErr } = await supa.from('inventory_deposits').update({
          status: 'Offen',
          updated_at: nowIso
        }).eq('id', dep.id);
        if (depErr) warnings.push(`Depot ${dep.id}: ${depErr.message}`);
      } catch (e) {
        warnings.push(`Depot ${dep.id}: ${e.message || e}`);
      }
    }
  }

  // 5. CAMT-Transaktionen im Bankabgleich wieder freigeben
  window.bhReleaseBankMatchResults({
    entryIds: linkedInfo.entryIds || [],
    belegs: linkedInfo.allBelegs || [],
    invoiceIds: (linkedInfo.invoices || []).map(i => String(i.id))
  });

  if (warnings.length > 0) {
    throw new Error('Teilweise Fehler beim Zurücksetzen verknüpfter Module:\n' + warnings.join('\n'));
  }
};

// =====================================================================
// LÖSCH-WORKFLOW & ENTSCHEIDUNGS-MODAL
// =====================================================================

// Prüft, ob Journal-IDs oder deren Split-Stammbeleg zu einem ausgeführten Zahlungsauftrag gehören
window.bhFindExecutedPaymentOrdersForJournalEntries = async function(entries) {
  const list = Array.isArray(entries) ? entries.filter(Boolean) : (entries ? [entries] : []);
  if (list.length === 0) return [];
  const idSet = new Set(list.map(e => Number(e.id)).filter(n => !isNaN(n) && n > 0));
  const baseSet = new Set();
  list.forEach(e => {
    const b = window.bhGetSplitBaseBeleg ? window.bhGetSplitBaseBeleg(e.beleg_nr) : String(e.beleg_nr || '').trim();
    if (b) baseSet.add(b.toUpperCase());
  });

  let allOrders = Array.isArray(window._bhPaymentOrders) ? window._bhPaymentOrders : [];
  const supa = (typeof getBuchhaltungSupabaseClient === 'function') ? getBuchhaltungSupabaseClient() : window.supabaseClient;
  if (supa) {
    try {
      const { data } = await supa
        .from('accounting_payment_orders')
        .select('id, order_nr, status, journal_id, recipient_name, betrag, konto_haben')
        .eq('status', 'ausgefuehrt');
      if (Array.isArray(data)) allOrders = data;
    } catch (_) {}
  }

  const journalById = new Map((window._bhJournal || []).map(j => [Number(j.id), j]));
  return allOrders.filter(po => {
    if (po.status !== 'ausgefuehrt') return false;
    const jId = Number(po.journal_id);
    if (jId && idSet.has(jId)) return true;
    if (jId && journalById.has(jId)) {
      const linkedEntry = journalById.get(jId);
      const linkedBase = window.bhGetSplitBaseBeleg ? window.bhGetSplitBaseBeleg(linkedEntry.beleg_nr) : String(linkedEntry.beleg_nr || '').trim();
      if (linkedBase && baseSet.has(linkedBase.toUpperCase())) return true;
    }
    return false;
  });
};

// Einstiegspunkt beim Klick auf den Lösch-Button einer Journalzeile
window.bhDeleteJournalEntry = async function(entryId) {
  if (!window.bhCanWrite()) {
    await window.bhAlert('Keine Berechtigung', 'Du hast keine Berechtigung zum Löschen von Buchungen.', 'warning');
    return;
  }
  const entry = (window._bhJournal || []).find(j => Number(j.id) === Number(entryId));
  if (!entry) return;

  const baseBeleg = window.bhGetSplitBaseBeleg ? window.bhGetSplitBaseBeleg(entry.beleg_nr) : entry.beleg_nr;
  const splitSiblings = baseBeleg ? (window._bhJournal || []).filter(j => {
    return Number(j.jahr) === Number(entry.jahr) && (window.bhGetSplitBaseBeleg ? window.bhGetSplitBaseBeleg(j.beleg_nr) === baseBeleg : false);
  }) : [];

  const targetEntries = splitSiblings.length > 1 ? splitSiblings : [entry];
  const blockingOrders = await window.bhFindExecutedPaymentOrdersForJournalEntries(targetEntries);
  if (blockingOrders.length > 0) {
    const orderList = blockingOrders.map(o => `<strong>${escapeHtml(o.order_nr)}</strong> (${escapeHtml(o.recipient_name || '')})`).join(', ');
    await window.bhAlert(
      'Löschen gesperrt',
      `Diese Buchung ist mit dem ausgeführten Zahlungsauftrag ${orderList} verknüpft und darf nicht direkt gelöscht werden.<br><br>Bitte öffne <strong>Zahlungsaufträge</strong> und führe dort eine nachvollziehbare <strong>Stornierung mit Gegenbuchung</strong> aus.`,
      'warning'
    );
    return;
  }

  if (splitSiblings.length > 1) {
    await bhOpenDeleteSplitModal(entry, splitSiblings);
    return;
  }

  // Modulverknüpfungen für Einzelbuchung ermitteln
  const linkedInfo = await bhDetectLinkedModulesForJournal(entry);
  bhOpenDeleteJournalModal(entry, linkedInfo);
};

/**
 * Zeigt das Lösch- und Entscheidungsmodal für einen Buchungssatz an
 */
window.bhOpenDeleteJournalModal = function(entry, linkedInfo) {
  let modalEl = document.getElementById('bhModalDeleteJournalEntry');
  if (!modalEl) {
    modalEl = document.createElement('div');
    modalEl.id = 'bhModalDeleteJournalEntry';
    modalEl.className = 'modal fade';
    modalEl.tabIndex = -1;
    document.body.appendChild(modalEl);
  }

  window._activeDeleteLinkedInfo = linkedInfo;
  const hasLinked = linkedInfo && linkedInfo.hasLinkedPaid;

  let linkedModulesHtml = '';
  if (hasLinked) {
    const items = [];

    // Rechnungen
    (linkedInfo.invoices || []).forEach(inv => {
      const isPaid = inv.status === 'bezahlt' || inv.status === 'teilbezahlt';
      const badgeCls = isPaid ? 'bg-success' : 'bg-secondary';
      items.push(`
        <div class="d-flex align-items-center justify-content-between bg-white p-2.5 rounded-2 border mb-2 shadow-sm">
          <div>
            <span class="badge bg-primary me-2"><i class="fas fa-file-invoice me-1"></i>Rechnung</span>
            <strong>${escapeHtml(inv.id)}</strong> &ndash; ${escapeHtml(inv.recipient_name || '')}
            <div class="text-muted small">Betrag: ${typeof fmtChf === 'function' ? fmtChf(inv.total_amount) : 'CHF ' + Number(inv.total_amount).toFixed(2)} &bull; Typ: ${escapeHtml(inv.type || inv.source_module || 'Standard')}</div>
          </div>
          <span class="badge ${badgeCls} font-monospace px-2.5 py-1.5 fs-7"><i class="fas fa-check-circle me-1"></i>${escapeHtml(inv.status.toUpperCase())}</span>
        </div>
      `);
    });

    // Jahresbeiträge
    (linkedInfo.contributions || []).forEach(c => {
      if (c.status === 'bezahlt') {
        items.push(`
          <div class="d-flex align-items-center justify-content-between bg-white p-2.5 rounded-2 border mb-2 shadow-sm">
            <div>
              <span class="badge bg-warning text-dark me-2"><i class="fas fa-id-card me-1"></i>Jahresbeitrag</span>
              <strong>Saison ${c.year}</strong> (Mitglied-Nr: ${escapeHtml(c.person_number)})
              <div class="text-muted small">Beitrag: ${typeof fmtChf === 'function' ? fmtChf(c.gesamt) : 'CHF ' + Number(c.gesamt).toFixed(2)}</div>
            </div>
            <span class="badge bg-success font-monospace px-2.5 py-1.5 fs-7"><i class="fas fa-check-circle me-1"></i>BEZAHLT</span>
          </div>
        `);
      }
    });

    // Vermietungen
    (linkedInfo.rentals || []).forEach(r => {
      items.push(`
        <div class="d-flex align-items-center justify-content-between bg-white p-2.5 rounded-2 border mb-2 shadow-sm">
          <div>
            <span class="badge bg-info text-dark me-2"><i class="fas fa-home me-1"></i>Vermietung</span>
            <strong>${escapeHtml(r.booking_number)}</strong> (${escapeHtml(r.first_name || '')} ${escapeHtml(r.last_name || '')})
            <div class="text-muted small">Status: ${escapeHtml(r.status)} &bull; Raiffeisen: ${escapeHtml(r.status_raiffeisen || '-')}</div>
          </div>
          <span class="badge bg-success font-monospace px-2.5 py-1.5 fs-7"><i class="fas fa-check-circle me-1"></i>GEBUCHT</span>
        </div>
      `);
    });

    // Depots
    (linkedInfo.deposits || []).forEach(d => {
      items.push(`
        <div class="d-flex align-items-center justify-content-between bg-white p-2.5 rounded-2 border mb-2 shadow-sm">
          <div>
            <span class="badge bg-secondary me-2"><i class="fas fa-box me-1"></i>Inventar-Depot</span>
            <strong>${escapeHtml(d.category || d.item_id || 'Depot')}</strong> (Mitglied: ${escapeHtml(d.member_id)})
            <div class="text-muted small">Hinterlegter Betrag: ${typeof fmtChf === 'function' ? fmtChf(d.amount) : 'CHF ' + Number(d.amount).toFixed(2)}</div>
          </div>
          <span class="badge bg-success font-monospace px-2.5 py-1.5 fs-7">${escapeHtml(d.status)}</span>
        </div>
      `);
    });

    linkedModulesHtml = `
      <div class="alert alert-warning border-2 rounded-3 mb-3 p-3">
        <div class="d-flex align-items-center mb-2">
          <i class="fas fa-exclamation-triangle text-warning fs-4 me-2"></i>
          <div>
            <strong class="text-dark">Verknüpfte Zahlungen erkannt</strong>
            <div class="small text-muted">Dieser Buchungssatz steht in direkter Verbindung mit folgenden als bezahlt markierten Datensätzen:</div>
          </div>
        </div>
        <div class="mt-2 mb-2">
          ${items.join('')}
        </div>
        <div class="small text-dark fw-bold mt-2">
          <i class="fas fa-question-circle me-1 text-primary"></i>Wie möchtest du mit dem Status in den verknüpften Modulen verfahren?
        </div>
      </div>
    `;
  }

  modalEl.innerHTML = `
    <div class="modal-dialog modal-lg modal-dialog-centered modal-dialog-scrollable">
      <div class="modal-content shadow-lg border-0 rounded-4">
        <div class="modal-header bg-danger text-white py-3 rounded-top-4 border-0">
          <h5 class="modal-title fw-bold">
            <i class="fas fa-trash-alt me-2"></i>Buchungssatz löschen
          </h5>
          <button type="button" class="btn-close btn-close-white" data-bs-dismiss="modal" aria-label="Schliessen"></button>
        </div>
        <div class="modal-body p-4">
          <!-- Buchungsdetails -->
          <div class="card bg-light border-0 rounded-3 mb-3 p-3">
            <div class="d-flex justify-content-between align-items-start mb-2">
              <div>
                <span class="badge bg-dark font-monospace fs-7 me-1">${escapeHtml(entry.beleg_nr)}</span>
                <span class="text-muted small ms-1">${escapeHtml(entry.datum)}</span>
              </div>
              <span class="fs-5 fw-bold text-danger">${typeof fmtChf === 'function' ? fmtChf(entry.betrag) : 'CHF ' + Number(entry.betrag).toFixed(2)}</span>
            </div>
            <div class="fw-semibold text-dark mb-1">${escapeHtml(entry.beschreibung)}</div>
            <div class="text-muted small font-monospace">
              Konto Soll: <strong>${escapeHtml(entry.konto_soll)}</strong> &rarr; Haben: <strong>${escapeHtml(entry.konto_haben)}</strong>
            </div>
          </div>

          <!-- Verknüpfte Module -->
          ${linkedModulesHtml}

          ${!hasLinked ? `
            <p class="text-dark mb-0">
              Möchtest du diesen Buchungssatz wirklich unwiderruflich aus dem Journal löschen?
            </p>
          ` : ''}
        </div>
        <div class="modal-footer bg-light flex-wrap gap-2 justify-content-end p-3">
          <button type="button" class="btn btn-outline-secondary px-3" data-bs-dismiss="modal">
            Abbrechen
          </button>
          ${hasLinked ? `
            <button type="button" class="btn btn-outline-danger" onclick="bhExecuteDeleteJournalConfirmed(${entry.id}, false)">
              <i class="fas fa-trash me-1"></i>Nur Journalzeile löschen
              <div class="text-muted" style="font-size:10px;">Status bleibt «bezahlt»</div>
            </button>
            <button type="button" class="btn btn-danger fw-bold shadow-sm" onclick="bhExecuteDeleteJournalConfirmed(${entry.id}, true)">
              <i class="fas fa-undo-alt me-1.5"></i>Löschen & Status auf «offen» zurücksetzen
              <span class="badge bg-light text-danger ms-1.5">Empfohlen</span>
            </button>
          ` : `
            <button type="button" class="btn btn-danger fw-bold px-3 shadow-sm" onclick="bhExecuteDeleteJournalConfirmed(${entry.id}, false)">
              <i class="fas fa-trash-alt me-1.5"></i>Buchungssatz löschen
            </button>
          `}
        </div>
      </div>
    </div>
  `;

  const bsModal = bootstrap.Modal.getOrCreateInstance(modalEl);
  bsModal.show();
};

/**
 * Führt das Löschen einer Journalzeile mit optionaler Status-Rücksetzung aus
 */
window.bhExecuteDeleteJournalConfirmed = async function(entryId, resetStatus) {
  if (!window.bhCanWrite()) {
    await window.bhAlert('Keine Berechtigung', 'Du hast keine Berechtigung zum Löschen von Buchungen.', 'warning');
    return;
  }
  const modalEl = document.getElementById('bhModalDeleteJournalEntry');
  if (modalEl) {
    const bsModal = bootstrap.Modal.getInstance(modalEl);
    if (bsModal) bsModal.hide();
  }

  const entry = (window._bhJournal || []).find(j => Number(j.id) === Number(entryId));
  const linkedInfo = window._activeDeleteLinkedInfo;

  try {
    const supa = (typeof getBuchhaltungSupabaseClient === 'function') ? getBuchhaltungSupabaseClient() : window.supabaseClient;
    if (!supa) throw new Error('Supabase-Verbindung nicht verfügbar.');

    // 1. Kaskadierende Statusrücksetzung falls gewünscht (inkl. Löschen von invoice_payments vor Journal-Delete)
    if (resetStatus && linkedInfo) {
      await bhCascadeResetLinkedModules(linkedInfo);
    }

    // 2. Buchung im Journal löschen
    const { error: delErr } = await supa.from('accounting_journal').delete().eq('id', Number(entryId));
    if (delErr) throw new Error(delErr.message || 'Journalbuchung konnte nicht gelöscht werden.');

    // 3. CAMT-Transaktionen freigeben falls Bankbuchung
    if (entry) {
      window.bhReleaseBankMatchResults({
        entryIds: [Number(entryId)],
        belegs: entry.beleg_nr ? [entry.beleg_nr] : []
      });
    }

    // 4. Lokalen State aktualisieren
    window._bhJournal = (window._bhJournal || []).filter(j => Number(j.id) !== Number(entryId));
    recalculateLiveAccountBalances();
    updateAccountingKPIs();
    renderActiveAccountingTab();

    const successMsg = resetStatus 
      ? '🎉 Buchungssatz gelöscht und Status der verknüpften Rechnungen/Module auf «offen» zurückgesetzt!' 
      : '🎉 Buchungssatz erfolgreich aus dem Journal gelöscht!';
    showSuccess(successMsg);

    setTimeout(async () => {
      if (typeof loadBuchhaltungData === 'function') await loadBuchhaltungData(true, true);
    }, 1500);
  } catch (err) {
    await window.bhAlert('Fehler beim Löschen', 'Fehler beim Löschen der Buchung: ' + (err.message || err), 'danger');
  }
};

window.bhExecuteDeleteJournalDirect = async function(entryId) {
  await bhExecuteDeleteJournalConfirmed(entryId, false);
};

// =====================================================================
// SPLIT-VERBUND: LÖSCH-MODAL & SAMMEL-LÖSCHUNG MIT STATUS-RÜCKSETZUNG
// =====================================================================
window.bhOpenDeleteSplitModal = async function(entry, splitSiblings) {
  let modalEl = document.getElementById('bhModalDeleteSplit');
  if (!modalEl) {
    modalEl = document.createElement('div');
    modalEl.id = 'bhModalDeleteSplit';
    modalEl.className = 'modal fade';
    modalEl.tabIndex = -1;
    document.body.appendChild(modalEl);
  }

  const baseBeleg = window.bhGetSplitBaseBeleg ? window.bhGetSplitBaseBeleg(entry.beleg_nr) : entry.beleg_nr;
  const linkedInfo = await bhDetectLinkedModulesForJournal(splitSiblings);
  window._activeDeleteSplitLinkedInfo = linkedInfo;

  const rowsHtml = splitSiblings.map((s, idx) => `
    <tr class="${s.id === entry.id ? 'table-warning fw-bold' : ''}">
      <td class="font-monospace small">${escapeHtml(s.beleg_nr)}</td>
      <td class="small">${escapeHtml(s.beschreibung)}</td>
      <td class="small text-muted">${escapeHtml(s.konto_soll)} &rarr; ${escapeHtml(s.konto_haben)}</td>
      <td class="text-end small fw-bold">${typeof fmtChf === 'function' ? fmtChf(s.betrag) : 'CHF ' + Number(s.betrag).toFixed(2)}</td>
      <td class="text-center small">${s.id === entry.id ? '<span class="badge bg-warning text-dark">Ausgewählt</span>' : ''}</td>
    </tr>
  `).join('');

  let linkedNoticeHtml = '';
  if (linkedInfo.hasLinkedPaid) {
    const invNames = linkedInfo.invoices.map(i => `${i.id} (${i.recipient_name})`).join(', ');
    linkedNoticeHtml = `
      <div class="alert alert-warning py-2.5 px-3 small rounded-3 mb-3 border-2">
        <div class="d-flex align-items-center mb-1">
          <i class="fas fa-exclamation-triangle text-warning me-2"></i>
          <strong>Verknüpfte bezahlte Rechnungen/Module gefunden:</strong>
        </div>
        <div class="small mb-2">${escapeHtml(invNames || 'Rechnung verknüpft')}</div>
        <div class="form-check form-switch p-0 ms-4">
          <input class="form-check-input" type="checkbox" id="bhSplitResetStatusCheck" checked>
          <label class="form-check-label fw-bold text-dark small" for="bhSplitResetStatusCheck">
            Status verknüpfter Rechnungen/Module wieder auf «offen» zurücksetzen (Empfohlen)
          </label>
        </div>
      </div>
    `;
  }

  modalEl.innerHTML = `
    <div class="modal-dialog modal-lg modal-dialog-centered modal-dialog-scrollable">
      <div class="modal-content shadow-lg border-0 rounded-4">
        <div class="modal-header bg-danger text-white border-0 py-3 rounded-top-4">
          <h5 class="modal-title fw-bold">
            <i class="fas fa-exclamation-triangle me-2"></i>Split-Buchung löschen (${escapeHtml(baseBeleg)})
          </h5>
          <button type="button" class="btn-close btn-close-white" data-bs-dismiss="modal" aria-label="Schliessen"></button>
        </div>
        <div class="modal-body p-4">
          <p class="text-dark mb-2">
            Die ausgewählte Zeile <strong>${escapeHtml(entry.beleg_nr)}</strong> ist Teil eines 
            <strong>Beleg-Verbunds mit ${splitSiblings.length} Positionen</strong>:
          </p>

          <div class="table-responsive border rounded-3 mb-3 bg-white" tabindex="0" role="region" aria-label="Positionen des Split-Verbunds">
            <table class="table table-sm align-middle mb-0 exclude-responsive">
              <thead class="table-light small">
                <tr>
                  <th>Beleg-Nr</th>
                  <th>Beschreibung</th>
                  <th>Soll &rarr; Haben</th>
                  <th class="text-end">Betrag</th>
                  <th style="width: 80px;"></th>
                </tr>
              </thead>
              <tbody>
                ${rowsHtml}
              </tbody>
            </table>
          </div>

          ${linkedNoticeHtml}

          <div class="alert alert-warning py-2.5 px-3 small rounded-3 mb-0">
            <i class="fas fa-info-circle me-1"></i>
            <strong>Empfehlung:</strong> Lösche in der Regel den <strong>gesamten Beleg-Verbund</strong>, um verwaiste Buchungssätze zu vermeiden. Bei Bank-Splits wird die Banktransaktion danach im Bankabgleich wieder zur erneuten Buchung freigegeben.
          </div>
        </div>
        <div class="modal-footer bg-light flex-wrap gap-2">
          <button type="button" class="btn btn-outline-secondary" data-bs-dismiss="modal">Abbrechen</button>
          <button type="button" class="btn btn-outline-danger" onclick="bhExecuteDeleteJournalSingleDirect(${entry.id})">
            Nur Zeile ${escapeHtml(entry.beleg_nr)} löschen
          </button>
          <button type="button" class="btn btn-danger fw-bold" onclick="bhExecuteDeleteSplitGroup('${bhEscJs(baseBeleg)}', ${entry.jahr})">
            <i class="fas fa-trash-alt me-1"></i>Gesamten Beleg-Verbund löschen (${splitSiblings.length} Positionen)
          </button>
        </div>
      </div>
    </div>
  `;

  const bsModal = bootstrap.Modal.getOrCreateInstance(modalEl);
  bsModal.show();
};

window.bhExecuteDeleteJournalSingleDirect = async function(entryId) {
  const modalEl = document.getElementById('bhModalDeleteSplit');
  if (modalEl) {
    const bsModal = bootstrap.Modal.getInstance(modalEl);
    if (bsModal) bsModal.hide();
  }

  const resetCheck = document.getElementById('bhSplitResetStatusCheck');
  const resetStatus = resetCheck ? resetCheck.checked : false;

  await bhExecuteDeleteJournalConfirmed(entryId, resetStatus);
};

window.bhExecuteDeleteSplitGroup = async function(baseBeleg, year) {
  if (!window.bhCanWrite()) {
    await window.bhAlert('Keine Berechtigung', 'Du hast keine Berechtigung zum Löschen von Buchungen.', 'warning');
    return;
  }
  const modalEl = document.getElementById('bhModalDeleteSplit');
  const resetCheck = document.getElementById('bhSplitResetStatusCheck');
  const resetStatus = resetCheck ? resetCheck.checked : false;

  if (modalEl) {
    const bsModal = bootstrap.Modal.getInstance(modalEl);
    if (bsModal) bsModal.hide();
  }

  const siblings = (window._bhJournal || []).filter(j => {
    return Number(j.jahr) === Number(year) && (window.bhGetSplitBaseBeleg ? window.bhGetSplitBaseBeleg(j.beleg_nr) === baseBeleg : false);
  });

  if (siblings.length === 0) return;

  try {
    const supa = (typeof getBuchhaltungSupabaseClient === 'function') ? getBuchhaltungSupabaseClient() : window.supabaseClient;
    if (!supa) throw new Error('Supabase-Verbindung nicht verfügbar.');

    // 1. Kaskadierendes Zurücksetzen verknüpfter Module
    if (resetStatus && window._activeDeleteSplitLinkedInfo) {
      await bhCascadeResetLinkedModules(window._activeDeleteSplitLinkedInfo);
    }

    // 2. Supabase Delete aller Siblings
    const siblingIds = siblings.map(s => Number(s.id));
    const { error: delErr } = await supa.from('accounting_journal').delete().in('id', siblingIds);
    if (delErr) throw new Error(delErr.message || 'Split-Verbund konnte nicht aus Supabase gelöscht werden.');

    // Supabase ist Single Source of Truth
    window._bhJournal = (window._bhJournal || []).filter(j => !siblings.some(s => Number(s.id) === Number(j.id)));

    // Falls es ein Bank-Split war: CAMT-Transaktion wieder entkoppeln
    window.bhReleaseBankMatchResults({
      entryIds: siblingIds,
      belegs: siblings.map(s => s.beleg_nr),
      baseBelegs: [baseBeleg]
    });

    const successMsg = resetStatus
      ? `🎉 Alle ${siblings.length} Positionen des Belegs ${baseBeleg} gelöscht und Status verknüpfter Rechnungen/Module auf «offen» zurückgesetzt!`
      : `🎉 Alle ${siblings.length} Positionen des Belegs ${baseBeleg} wurden gelöscht!`;
    if (typeof showSuccess === 'function') {
      showSuccess(successMsg);
    }

    recalculateLiveAccountBalances();
    updateAccountingKPIs();
    renderActiveAccountingTab();

    setTimeout(async () => {
      if (typeof loadBuchhaltungData === 'function') await loadBuchhaltungData(true, true);
    }, 1500);
  } catch (err) {
    await window.bhAlert('Fehler beim Löschen', 'Fehler beim Löschen des Split-Verbunds: ' + (err.message || err), 'danger');
  }
};

// =====================================================================
// SPLIT-VERBUND: GEMEINSAMES BEARBEITEN ALLER ZEILEN & NACHTRÄGLICHER SPLIT
// =====================================================================
window.bhConvertEntryToSplit = async function(entryId) {
  if (!window.bhCanWrite()) {
    await window.bhAlert('Keine Berechtigung', 'Du hast keine Berechtigung zum Bearbeiten von Buchungen.', 'warning');
    return;
  }
  const entry = (window._bhJournal || []).find(j => Number(j.id) === Number(entryId));
  if (!entry) {
    await window.bhAlert('Nicht gefunden', 'Buchungssatz nicht gefunden.', 'warning');
    return;
  }

  const numId = Number(entryId);
  window._bhSelectedJournalIds = window._bhSelectedJournalIds || new Set();
  window._bhSelectedJournalIds.clear();
  window._bhSelectedJournalIds.add(numId);
  window._bhJournalAnchorId = numId;
  window._bhJournalFocusId = numId;
  window._bhLastCheckedJournalId = numId;
  if (typeof window.bhUpdateJournalSelectionUI === 'function') {
    window.bhUpdateJournalSelectionUI();
  }
  const targetRow = document.querySelector(`#bh-journal-tbody tr[data-journal-id="${numId}"]`);
  if (targetRow) {
    document.querySelectorAll('#bh-journal-tbody tr.bh-row-selected').forEach(r => r.classList.remove('bh-row-selected'));
    targetRow.classList.add('bh-row-selected');
  }

  const baseBeleg = window.bhGetSplitBaseBeleg ? window.bhGetSplitBaseBeleg(entry.beleg_nr) : String(entry.beleg_nr || '').trim();
  const y = Number(entry.jahr || window._bhYear || new Date().getFullYear());

  // Falls bereits ein Verbund mit mehreren Geschwistern existiert: direkt öffnen
  const siblings = (window._bhJournal || []).filter(j => {
    return Number(j.jahr) === y && (window.bhGetSplitBaseBeleg ? window.bhGetSplitBaseBeleg(j.beleg_nr) === baseBeleg : false);
  });
  if (siblings.length > 1) {
    return window.bhOpenSplitGroupEditModal(baseBeleg, y);
  }

  // Schliesse das Einzelbuchungs-Modal falls geöffnet
  const entryModalEl = document.getElementById('bhModalNewEntry');
  if (entryModalEl) {
    const bsEntryModal = bootstrap.Modal.getInstance(entryModalEl);
    if (bsEntryModal) bsEntryModal.hide();
  }

  const originalAmt = Number(entry.betrag || 0);
  const ANCHOR_ACCOUNTS = ['1020', '1000', '1021', '1022'];
  const cleanSoll = String(entry.konto_soll || '').trim();
  const cleanHaben = String(entry.konto_haben || '').trim();
  const isOutflowAnchor = ANCHOR_ACCOUNTS.includes(cleanHaben) && !ANCHOR_ACCOUNTS.includes(cleanSoll);

  window._bhCurrentSplitEdit = {
    baseBeleg: baseBeleg,
    year: y,
    datum: entry.datum,
    originalSingleTotal: originalAmt,
    isConvertedFromSingle: true,
    rows: [
      {
        id: entry.id, // Verknüpfung mit existierendem Datensatz in der DB
        beleg_nr: `${baseBeleg}a`,
        beschreibung: entry.beschreibung || '',
        konto_soll: entry.konto_soll || '',
        konto_haben: entry.konto_haben || '',
        betrag: originalAmt > 0 ? (originalAmt / 2).toFixed(2) : '',
        typ: entry.typ || 'Kassa',
        datum: entry.datum
      },
      {
        beschreibung: '',
        konto_soll: isOutflowAnchor ? '' : (entry.konto_soll || ''),
        konto_haben: isOutflowAnchor ? (entry.konto_haben || '') : '',
        betrag: originalAmt > 0 ? (originalAmt - Number((originalAmt / 2).toFixed(2))).toFixed(2) : '',
        typ: entry.typ || 'Kassa',
        datum: entry.datum
      }
    ],
    deletedIds: []
  };

  window.bhOpenSplitGroupModalUI(baseBeleg, y, entry.datum);
};

window.bhOpenSplitGroupEditModal = async function(baseBeleg, year) {
  if (!window.bhCanWrite()) {
    await window.bhAlert('Keine Berechtigung', 'Du hast keine Berechtigung zum Bearbeiten von Buchungen.', 'warning');
    return;
  }
  const y = Number(year || window._bhYear || new Date().getFullYear());
  const siblings = (window._bhJournal || []).filter(j => {
    return Number(j.jahr) === y && (window.bhGetSplitBaseBeleg ? window.bhGetSplitBaseBeleg(j.beleg_nr) === baseBeleg : false);
  });
  siblings.sort((a, b) => String(a.beleg_nr).localeCompare(String(b.beleg_nr)));

  if (siblings.length === 0) {
    await window.bhAlert('Nicht gefunden', `Keine Buchungssätze für den Beleg ${bhEscHtml(baseBeleg)} gefunden.`, 'warning');
    return;
  }

  if (siblings.length === 1) {
    return window.bhConvertEntryToSplit(siblings[0].id);
  }

  const entryModalEl = document.getElementById('bhModalNewEntry');
  if (entryModalEl) {
    const bsEntryModal = bootstrap.Modal.getInstance(entryModalEl);
    if (bsEntryModal) bsEntryModal.hide();
  }

  const splitBal = window.bhCalcSplitGroupBalance ? window.bhCalcSplitGroupBalance(siblings, baseBeleg) : null;
  const origTotal = splitBal ? splitBal.netAmount : siblings.reduce((s, j) => s + (Number(j.betrag) || 0), 0);

  window._bhCurrentSplitEdit = {
    baseBeleg,
    year: y,
    datum: siblings[0].datum,
    originalSingleTotal: origTotal,
    rows: siblings.map(s => ({
      id: s.id,
      beleg_nr: s.beleg_nr,
      beschreibung: s.beschreibung,
      konto_soll: s.konto_soll,
      konto_haben: s.konto_haben,
      betrag: s.betrag,
      typ: s.typ || 'Kassa',
      datum: s.datum || siblings[0].datum
    })),
    deletedIds: []
  };

  window.bhOpenSplitGroupModalUI(baseBeleg, y, siblings[0].datum);
};

window.bhOpenSplitGroupModalUI = function(baseBeleg, year, datum) {
  let modalEl = document.getElementById('bhModalSplitGroupEdit');
  if (!modalEl) {
    modalEl = document.createElement('div');
    modalEl.id = 'bhModalSplitGroupEdit';
    modalEl.className = 'modal fade';
    modalEl.tabIndex = -1;
    document.body.appendChild(modalEl);
  }

  modalEl.innerHTML = `
    <div class="modal-dialog modal-xl modal-dialog-centered modal-dialog-scrollable">
      <div class="modal-content shadow-lg border-0 rounded-4">
        <div class="modal-header bg-primary text-white border-0 py-3 rounded-top-4" style="cursor: grab; user-select: none;">
          <h5 class="modal-title fw-bold">
            <i class="fas fa-layer-group me-2"></i>Split-Verbund bearbeiten (${escapeHtml(baseBeleg)})
          </h5>
          <button type="button" class="btn-close btn-close-white" data-bs-dismiss="modal" aria-label="Schliessen"></button>
        </div>
        <div class="modal-body p-4">
          <div class="alert bg-light border-start border-4 border-primary shadow-sm mb-3">
            <div class="d-flex justify-content-between align-items-center flex-wrap gap-2">
              <div>
                <strong>Belegstamm:</strong> <span class="font-monospace fw-bold text-primary">${escapeHtml(baseBeleg)}</span> &middot;
                <strong>Datum:</strong> ${escapeHtml(datum || '')} &middot;
                <strong>Jahr:</strong> ${year}
              </div>
              <div>
                <button type="button" class="btn btn-sm btn-outline-primary" onclick="bhAddSplitGroupEditRow()">
                  <i class="fas fa-plus me-1"></i>Position hinzufügen
                </button>
              </div>
            </div>
          </div>

          <div class="table-responsive border rounded-3 mb-3 bg-white" tabindex="0" role="region" aria-label="Split-Verbund Positionen" style="max-height: 360px;">
            <table class="table table-sm align-middle table-bordered mb-0 exclude-responsive">
              <thead class="table-light small">
                <tr>
                  <th style="width: 35px;" class="text-center">#</th>
                  <th style="width: 140px;">Beleg-Nr</th>
                  <th>Beschreibung / Buchungstext</th>
                  <th style="width: 200px;">Soll-Konto</th>
                  <th style="width: 200px;">Haben-Konto</th>
                  <th style="width: 130px;" class="text-end">Betrag (CHF)</th>
                  <th style="width: 40px;"></th>
                </tr>
              </thead>
              <tbody id="bh-sge-tbody">
                <!-- Dynamische Zeilen via bhRenderSplitGroupEditRows -->
              </tbody>
            </table>
          </div>

          <div class="card p-3 bg-light border-0 rounded-3" id="bh-sge-balance-card">
            <div class="d-flex justify-content-between align-items-center flex-wrap gap-2">
              <div>
                <span class="fw-bold text-dark"><i class="fas fa-calculator me-1.5 text-primary"></i>Status Split-Verbund:</span>
                <span id="bh-sge-summary-text" class="small text-muted ms-2"></span>
              </div>
              <div class="fs-6 fw-bold" id="bh-sge-total-display">
                Total: CHF 0.00
              </div>
            </div>
          </div>
        </div>
        <div class="modal-footer bg-light flex-wrap gap-2">
          <button type="button" class="btn btn-outline-secondary" data-bs-dismiss="modal">Abbrechen</button>
          <button type="button" class="btn btn-success fw-bold px-3" id="bh-sge-save-btn" onclick="bhSaveSplitGroupEdit(false)">
            <i class="fas fa-save me-1"></i>Änderungen im Verbund speichern
          </button>
          <button type="button" class="btn btn-primary fw-bold px-3" id="bh-sge-save-print-btn" onclick="bhSaveSplitGroupEdit(true)">
            <i class="fas fa-print me-1"></i>Speichern & Beleg neu drucken
          </button>
        </div>
      </div>
    </div>
  `;

  bhRenderSplitGroupEditRows();
  const bsModal = bootstrap.Modal.getOrCreateInstance(modalEl);
  bsModal.show();
  if (window.UIModalKit && typeof window.UIModalKit.makeMovableAndResizable === 'function') {
    window.UIModalKit.makeMovableAndResizable(modalEl);
  }
};

window.bhRenderSplitGroupEditRows = function() {
  const tbody = document.getElementById('bh-sge-tbody');
  if (!tbody || !window._bhCurrentSplitEdit) return;

  const { baseBeleg, rows } = window._bhCurrentSplitEdit;
  const splitBal = window.bhCalcSplitGroupBalance ? window.bhCalcSplitGroupBalance(rows, baseBeleg) : null;

  tbody.innerHTML = rows.map((r, i) => {
    const subSuffix = rows.length > 1 ? String.fromCharCode(97 + i) : '';
    const belegDisplay = `${baseBeleg}${subSuffix}`;
    const amt = (r.betrag !== undefined && r.betrag !== null) ? r.betrag : '';
    const cleanSoll = r.konto_soll ? window.bhKontoResolveCode(r.konto_soll) : '';
    const cleanHaben = r.konto_haben ? window.bhKontoResolveCode(r.konto_haben) : '';
    const isAbzug = splitBal && splitBal.anchorAccount && (
      (splitBal.direction === 'inflow' && cleanHaben === splitBal.anchorAccount) ||
      (splitBal.direction === 'outflow' && cleanSoll === splitBal.anchorAccount)
    );

    return `
      <tr id="bh-sge-tr-${i}" class="${isAbzug ? 'table-danger-subtle' : ''}">
        <td class="text-center fw-bold small text-muted">${i + 1}</td>
        <td class="font-monospace small fw-bold text-secondary" id="bh-sge-belegcell-${i}">
          ${escapeHtml(belegDisplay)}
          ${isAbzug ? `<br><span class="badge bg-danger-subtle text-danger border border-danger-subtle py-0.5 px-1 mt-0.5" style="font-size: 9px;"><i class="fas fa-minus me-0.5"></i>Abzug / Minderung</span>` : ''}
        </td>
        <td>
          <input type="text" class="form-control form-control-sm" id="bh-sge-desc-${i}" value="${escapeHtml(r.beschreibung || '')}" placeholder="Beschreibung..." oninput="bhUpdateSplitGroupLiveTotal()">
        </td>
        <td>
          <div class="input-group input-group-sm bh-konto-ac-wrap">
            <input type="text" class="form-control form-control-sm bh-konto-ac-input" id="bh-sge-soll-${i}" value="${r.konto_soll ? window.bhKontoFormatDisplay(r.konto_soll) : ''}" placeholder="Soll-Konto suchen..." autocomplete="off" oninput="bhUpdateSplitGroupLiveTotal()" onchange="bhUpdateSplitGroupLiveTotal()">
            <button class="btn btn-outline-secondary px-1.5" type="button" tabindex="-1" onclick="const inp=this.previousElementSibling; if(inp){inp.focus(); inp.click();}" title="Kontenliste öffnen">
              <i class="fas fa-chevron-down" style="font-size: 10px;"></i>
            </button>
          </div>
        </td>
        <td>
          <div class="input-group input-group-sm bh-konto-ac-wrap">
            <input type="text" class="form-control form-control-sm bh-konto-ac-input" id="bh-sge-haben-${i}" value="${r.konto_haben ? window.bhKontoFormatDisplay(r.konto_haben) : ''}" placeholder="Haben-Konto suchen..." autocomplete="off" oninput="bhUpdateSplitGroupLiveTotal()" onchange="bhUpdateSplitGroupLiveTotal()">
            <button class="btn btn-outline-secondary px-1.5" type="button" tabindex="-1" onclick="const inp=this.previousElementSibling; if(inp){inp.focus(); inp.click();}" title="Kontenliste öffnen">
              <i class="fas fa-chevron-down" style="font-size: 10px;"></i>
            </button>
          </div>
        </td>
        <td>
          <input type="number" step="0.01" min="0.01" class="form-control form-control-sm text-end fw-bold ${isAbzug ? 'text-danger' : ''}" id="bh-sge-amt-${i}" value="${amt}" placeholder="0.00" oninput="bhUpdateSplitGroupLiveTotal()">
        </td>
        <td class="text-center">
          ${rows.length > 1 ? `<button type="button" class="btn btn-sm btn-outline-danger py-0 px-1.5" onclick="bhRemoveSplitGroupEditRow(${i})"><i class="fas fa-times"></i></button>` : ''}
        </td>
      </tr>
    `;
  }).join('');

  // Autocomplete initialisieren für Soll/Haben Inputs
  setTimeout(() => bhInitKontoAutocompleteForContainer(tbody), 30);

  bhUpdateSplitGroupLiveTotal();
};

window.bhSyncSplitGroupFromInputs = function() {
  if (!window._bhCurrentSplitEdit) return;
  const rows = window._bhCurrentSplitEdit.rows || [];

  rows.forEach((r, i) => {
    const descEl = document.getElementById(`bh-sge-desc-${i}`);
    const sollEl = document.getElementById(`bh-sge-soll-${i}`);
    const habenEl = document.getElementById(`bh-sge-haben-${i}`);
    const amtEl = document.getElementById(`bh-sge-amt-${i}`);

    if (descEl) r.beschreibung = descEl.value;
    if (sollEl) r.konto_soll = window.bhKontoResolveCode(sollEl.value);
    if (habenEl) r.konto_haben = window.bhKontoResolveCode(habenEl.value);
    if (amtEl) r.betrag = amtEl.value;
  });
};

window.bhAddSplitGroupEditRow = function() {
  bhSyncSplitGroupFromInputs();
  if (!window._bhCurrentSplitEdit) return;
  const { rows, baseBeleg, datum } = window._bhCurrentSplitEdit;
  const template = rows[rows.length - 1] || rows[0] || {};
  const ANCHOR_ACCOUNTS = ['1020', '1000', '1021', '1022'];
  const cleanSoll = String(template.konto_soll || '').trim();
  const cleanHaben = String(template.konto_haben || '').trim();
  const isOutflowAnchor = ANCHOR_ACCOUNTS.includes(cleanHaben) && !ANCHOR_ACCOUNTS.includes(cleanSoll);
  const isInflowAnchor = ANCHOR_ACCOUNTS.includes(cleanSoll) && !ANCHOR_ACCOUNTS.includes(cleanHaben);
  rows.push({
    beschreibung: '',
    konto_soll: isOutflowAnchor ? '' : (isInflowAnchor ? cleanSoll : (template.konto_soll || '')),
    konto_haben: isOutflowAnchor ? cleanHaben : '',
    betrag: '',
    typ: template.typ || 'Kassa',
    datum: datum
  });
  bhRenderSplitGroupEditRows();
};

window.bhRemoveSplitGroupEditRow = function(idx) {
  bhSyncSplitGroupFromInputs();
  if (!window._bhCurrentSplitEdit) return;
  const { rows, deletedIds } = window._bhCurrentSplitEdit;
  if (rows.length > 1) {
    const removed = rows.splice(idx, 1)[0];
    if (removed && removed.id) {
      deletedIds.push(removed.id);
    }
  }
  bhRenderSplitGroupEditRows();
};

window.bhUpdateSplitGroupLiveTotal = function() {
  bhSyncSplitGroupFromInputs();
  if (!window._bhCurrentSplitEdit) return;
  const { rows, baseBeleg, originalSingleTotal } = window._bhCurrentSplitEdit;

  const splitBal = window.bhCalcSplitGroupBalance ? window.bhCalcSplitGroupBalance(rows, baseBeleg) : { netAmount: 0, direction: 'inflow' };
  const totalSum = splitBal.netAmount;
  const fmt = (v) => window.UIFormatKit ? window.UIFormatKit.formatCurrency(v) : ('CHF ' + Number(v).toFixed(2));

  // Zeilen-Darstellung für Abzug / Minderung live aktualisieren
  rows.forEach((r, i) => {
    const subSuffix = rows.length > 1 ? String.fromCharCode(97 + i) : '';
    const belegDisplay = `${baseBeleg}${subSuffix}`;
    const cleanSoll = r.konto_soll ? window.bhKontoResolveCode(r.konto_soll) : '';
    const cleanHaben = r.konto_haben ? window.bhKontoResolveCode(r.konto_haben) : '';
    const isAbzug = Boolean(splitBal && splitBal.anchorAccount && (
      (splitBal.direction === 'inflow' && cleanHaben === splitBal.anchorAccount) ||
      (splitBal.direction === 'outflow' && cleanSoll === splitBal.anchorAccount)
    ));
    const trEl = document.getElementById(`bh-sge-tr-${i}`);
    if (trEl) trEl.classList.toggle('table-danger-subtle', isAbzug);
    const amtEl = document.getElementById(`bh-sge-amt-${i}`);
    if (amtEl) amtEl.classList.toggle('text-danger', isAbzug);
    const belegCell = document.getElementById(`bh-sge-belegcell-${i}`);
    if (belegCell) {
      belegCell.innerHTML = `${escapeHtml(belegDisplay)}${isAbzug ? `<br><span class="badge bg-danger-subtle text-danger border border-danger-subtle py-0.5 px-1 mt-0.5" style="font-size: 9px;"><i class="fas fa-minus me-0.5"></i>Abzug / Minderung</span>` : ''}`;
    }
  });

  const totalEl = document.getElementById('bh-sge-total-display');
  if (totalEl) {
    const dirText = splitBal.direction === 'outflow' ? ' (Belastung / Ausgang)' : ' (Gutschrift / Eingang)';
    totalEl.innerHTML = `Total Beleg: <span class="text-primary font-monospace">${fmt(totalSum)}</span><span class="small text-muted fw-normal ms-1" style="font-size: 11.5px;">${dirText}</span>`;
  }

  const summaryEl = document.getElementById('bh-sge-summary-text');
  if (summaryEl) {
    if (typeof originalSingleTotal === 'number' && originalSingleTotal > 0) {
      const diff = Math.round((totalSum - originalSingleTotal) * 100) / 100;
      if (Math.abs(diff) < 0.005) {
        summaryEl.innerHTML = `${rows.length} Position(en) &middot; <span class="badge bg-success text-white"><i class="fas fa-check me-1"></i>Deckung 100% (${fmt(originalSingleTotal)})</span>`;
      } else {
        const diffText = (diff > 0 ? '+' : '') + fmt(diff);
        summaryEl.innerHTML = `${rows.length} Position(en) &middot; <span class="badge bg-warning text-dark"><i class="fas fa-balance-scale me-1"></i>Original: ${fmt(originalSingleTotal)} (Diff: ${diffText})</span>`;
      }
    } else {
      summaryEl.textContent = `${rows.length} Position(en) im Verbund`;
    }
  }
};

window.bhSaveSplitGroupEdit = async function(printAfter = false) {
  if (!window.bhCanWrite()) {
    await window.bhAlert('Keine Berechtigung', 'Du hast keine Berechtigung zum Speichern von Buchungen.', 'warning');
    return;
  }
  bhSyncSplitGroupFromInputs();
  const splitState = window._bhCurrentSplitEdit;
  if (!splitState) return;

  const { baseBeleg, year, rows, deletedIds } = splitState;
  const validRows = [];

  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const amt = parseFloat(r.betrag);
    if (!r.beschreibung.trim()) {
      await window.UIConfirmKit.alert({ title: 'Fehlende Beschreibung', message: `Bitte gib eine Beschreibung für Zeile #${i + 1} ein.`, type: 'warning' });
      return;
    }
    if (!r.konto_soll || !r.konto_haben) {
      await window.UIConfirmKit.alert({ title: 'Kontierung unvollständig', message: `Bitte gib Soll- und Haben-Konto für Zeile #${i + 1} an.`, type: 'warning' });
      return;
    }
    if (r.konto_soll === r.konto_haben) {
      await window.UIConfirmKit.alert({ title: 'Ungültige Kontierung', message: `Soll- und Haben-Konto für Zeile #${i + 1} dürfen nicht identisch sein.`, type: 'warning' });
      return;
    }
    if (isNaN(amt) || amt <= 0) {
      await window.UIConfirmKit.alert({ title: 'Ungültiger Betrag', message: `Bitte gib einen Betrag > 0 für Zeile #${i + 1} ein.`, type: 'warning' });
      return;
    }
    validRows.push({ ...r, betrag: amt });
  }

  if (validRows.length === 0) {
    await window.UIConfirmKit.alert({ title: 'Keine Positionen', message: 'Der Split-Verbund muss mindestens eine gültige Zeile enthalten.', type: 'warning' });
    return;
  }

  const saveBtn = document.getElementById('bh-sge-save-btn');
  const printBtn = document.getElementById('bh-sge-save-print-btn');
  if (saveBtn) {
    saveBtn.disabled = true;
    saveBtn.innerHTML = '<span class="spinner-border spinner-border-sm me-1"></span>Speichere Verbund...';
  }
  if (printBtn) printBtn.disabled = true;

  try {
    // 1. Supabase-First Sync
    const supa = (typeof getBuchhaltungSupabaseClient === 'function') ? getBuchhaltungSupabaseClient() : window.supabaseClient;
    if (!supa) throw new Error('Supabase-Client nicht verfügbar');

    if (deletedIds && deletedIds.length > 0) {
      const { error: delErr } = await supa.from('accounting_journal').delete().in('id', deletedIds.map(Number));
      if (delErr) throw new Error(delErr.message || 'Fehler beim Löschen entfernter Split-Zeilen');
      window._bhJournal = (window._bhJournal || []).filter(j => !deletedIds.some(dId => Number(dId) === Number(j.id)));
    }
    for (let i = 0; i < validRows.length; i++) {
      const vr = validRows[i];
      const subSuffix = validRows.length > 1 ? (window.bhFormatSplitSuffix ? window.bhFormatSplitSuffix(i) : String.fromCharCode(97 + i)) : '';
      const belegNr = `${baseBeleg}${subSuffix}`;
      const jRow = {
        jahr: Number(year || new Date().getFullYear()),
        datum: vr.datum || new Date().toISOString().slice(0, 10),
        beleg_nr: belegNr,
        beschreibung: vr.beschreibung,
        konto_soll: vr.konto_soll,
        konto_haben: vr.konto_haben,
        betrag: Number(vr.betrag || 0),
        typ: vr.typ || 'Kassa',
        buchungstyp: (typeof getBuchungstyp === 'function') ? getBuchungstyp(vr.konto_soll, vr.konto_haben) : 'TRANSIT'
      };
      if (vr.id) {
        const targetId = Number(vr.id);
        const { error: upErr } = await supa.from('accounting_journal').update(jRow).eq('id', targetId);
        if (upErr) throw new Error(upErr.message || `Fehler beim Aktualisieren von Zeile #${i + 1}`);
      } else {
        const { data: insData, error: insErr } = await supa.from('accounting_journal').insert(jRow).select('id');
        if (insErr) throw new Error(insErr.message || `Fehler beim Einfügen von Zeile #${i + 1}`);
        if (insData && insData.length > 0) {
          vr.id = insData[0].id;
        }
      }
    }

    // Supabase ist Single Source of Truth
    const updatedEntries = [];
    for (let i = 0; i < validRows.length; i++) {
      const vr = validRows[i];
      const subSuffix = validRows.length > 1 ? (window.bhFormatSplitSuffix ? window.bhFormatSplitSuffix(i) : String.fromCharCode(97 + i)) : '';
      const belegNr = `${baseBeleg}${subSuffix}`;
      const savedItem = {
        id: vr.id || (Date.now() + i),
        jahr: Number(year || new Date().getFullYear()),
        datum: vr.datum || new Date().toISOString().split('T')[0],
        beleg_nr: belegNr,
        beschreibung: vr.beschreibung,
        konto_soll: vr.konto_soll,
        konto_haben: vr.konto_haben,
        betrag: Number(vr.betrag || 0),
        typ: vr.typ || 'Kassa',
        buchungstyp: (typeof getBuchungstyp === 'function') ? getBuchungstyp(vr.konto_soll, vr.konto_haben) : 'TRANSIT'
      };
      
      if (vr.id) {
        const idx = (window._bhJournal || []).findIndex(j => Number(j.id) === Number(vr.id));
        if (idx !== -1) window._bhJournal[idx] = savedItem;
        else window._bhJournal.push(savedItem);
      } else {
        window._bhJournal.push(savedItem);
      }
      updatedEntries.push(savedItem);
    }

    if (updatedEntries.length > 0) {
      window._bhSelectedJournalIds = window._bhSelectedJournalIds || new Set();
      window._bhSelectedJournalIds.clear();
      updatedEntries.forEach(ue => window._bhSelectedJournalIds.add(Number(ue.id)));
      const firstId = Number(updatedEntries[0].id);
      window._bhJournalAnchorId = firstId;
      window._bhJournalFocusId = firstId;
      window._bhLastCheckedJournalId = Number(updatedEntries[updatedEntries.length - 1].id);
      if (typeof window.bhUpdateJournalSelectionUI === 'function') {
        window.bhUpdateJournalSelectionUI();
      }
    }

    if (typeof showSuccess === 'function') {
      showSuccess(`🎉 Split-Verbund ${baseBeleg} (${updatedEntries.length} Zeilen) erfolgreich aktualisiert!`);
    }

    const modalEl = document.getElementById('bhModalSplitGroupEdit');
    if (modalEl) {
      const bsModal = bootstrap.Modal.getInstance(modalEl);
      if (bsModal) bsModal.hide();
    }

    recalculateLiveAccountBalances();
    updateAccountingKPIs();
    renderActiveAccountingTab();

    if (printAfter && updatedEntries.length > 0) {
      bhPrintJournalBeleg(updatedEntries, `Abrechnung ${baseBeleg}`);
    }
  } catch (err) {
    console.error("Fehler beim Speichern des Split-Verbunds:", err);
    await window.bhAlert('Fehler beim Speichern', 'Der Split-Verbund konnte nicht gespeichert werden: ' + (err.message || err), 'danger');
  } finally {
    if (saveBtn) {
      saveBtn.disabled = false;
      saveBtn.innerHTML = '<i class="fas fa-save me-1"></i> Änderungen im Verbund speichern';
    }
    if (printBtn) {
      printBtn.disabled = false;
      printBtn.innerHTML = '<i class="fas fa-print me-1"></i> Speichern & Beleg neu drucken';
    }
  }
};

// POPUP-MODAL: SICHERHEITSBESTÄTIGUNG FÜR MEHRFACH-LÖSCHUNG IM KASSABUCH-JOURNAL
window.bhConfirmDeleteSelectedJournalEntries = async function() {
  if (!window.bhCanWrite()) {
    await window.bhAlert('Keine Berechtigung', 'Du hast keine Berechtigung zum Löschen von Buchungen.', 'warning');
    return;
  }
  if (!window._bhSelectedJournalIds || window._bhSelectedJournalIds.size === 0) {
    await window.bhAlert('Keine Auswahl', 'Bitte markiere mindestens einen Buchungssatz zum Löschen.', 'warning');
    return;
  }

  const selectedEntries = (window._bhJournal || []).filter(j => window._bhSelectedJournalIds.has(Number(j.id)));
  if (selectedEntries.length === 0) {
    await window.bhAlert('Nicht gefunden', 'Keine gültigen Buchungssätze für die ausgewählten IDs gefunden.', 'warning');
    return;
  }

  const blockingOrders = await window.bhFindExecutedPaymentOrdersForJournalEntries(selectedEntries);
  if (blockingOrders.length > 0) {
    const orderList = blockingOrders.map(o => `<strong>${escapeHtml(o.order_nr)}</strong> (${escapeHtml(o.recipient_name || '')})`).join(', ');
    await window.bhAlert(
      'Löschen gesperrt',
      `Mindestens eine ausgewählte Buchung ist mit dem ausgeführten Zahlungsauftrag ${orderList} verknüpft und darf nicht direkt gelöscht werden.<br><br>Bitte öffne <strong>Zahlungsaufträge</strong> und führe dort eine nachvollziehbare <strong>Stornierung mit Gegenbuchung</strong> aus.`,
      'warning'
    );
    return;
  }

  const linkedInfo = await bhDetectLinkedModulesForJournal(selectedEntries);
  window._activeDeleteBatchLinkedInfo = linkedInfo;

  let totalAmount = 0;
  selectedEntries.forEach(e => {
    totalAmount += Number(e.betrag || 0);
  });

  let modalEl = document.getElementById('bhModalBatchDeleteJournal');
  if (!modalEl) {
    modalEl = document.createElement('div');
    modalEl.id = 'bhModalBatchDeleteJournal';
    modalEl.className = 'modal fade';
    modalEl.tabIndex = -1;
    modalEl.setAttribute('aria-hidden', 'true');
    document.body.appendChild(modalEl);
  }

  const previewRows = selectedEntries.map(e => `
    <tr>
      <td class="text-muted small font-monospace">${e.id}</td>
      <td class="small" style="white-space: nowrap;">${isoToDisplay(e.datum)}</td>
      <td class="fw-bold small" style="white-space: nowrap;">${escapeHtml(e.beleg_nr)}</td>
      <td class="small text-truncate" style="max-width: 200px;" title="${escapeHtml(e.beschreibung)}">${escapeHtml(e.beschreibung)}</td>
      <td class="small font-monospace">${escapeHtml(e.konto_soll)} → ${escapeHtml(e.konto_haben)}</td>
      <td class="text-end fw-bold font-monospace small" style="white-space: nowrap;">${fmtChf(e.betrag)}</td>
    </tr>
  `).join('');

  let batchLinkedNoticeHtml = '';
  if (linkedInfo.hasLinkedPaid) {
    const invNames = linkedInfo.invoices.map(i => `${i.id} (${i.recipient_name})`).join(', ');
    batchLinkedNoticeHtml = `
      <div class="alert alert-warning py-2.5 px-3 small rounded-3 mb-3 border-2">
        <div class="d-flex align-items-center mb-1">
          <i class="fas fa-exclamation-triangle text-warning me-2"></i>
          <strong>Verknüpfte bezahlte Rechnungen/Module gefunden:</strong>
        </div>
        <div class="small mb-2">${escapeHtml(invNames || 'Verknüpfte Datensätze gefunden')}</div>
        <div class="form-check form-switch p-0 ms-4">
          <input class="form-check-input" type="checkbox" id="bhBatchResetStatusCheck" checked>
          <label class="form-check-label fw-bold text-dark small" for="bhBatchResetStatusCheck">
            Status verknüpfter Rechnungen/Module wieder auf «offen» zurücksetzen (Empfohlen)
          </label>
        </div>
      </div>
    `;
  }

  modalEl.innerHTML = `
    <div class="modal-dialog modal-lg modal-dialog-centered modal-dialog-scrollable">
      <div class="modal-content shadow-lg border-0">
        <div class="modal-header bg-danger text-white">
          <h5 class="modal-title fw-bold">
            <i class="fas fa-trash-alt me-2"></i>Ausgewählte Buchungssätze löschen (${selectedEntries.length})
          </h5>
          <button type="button" class="btn-close btn-close-white" data-bs-dismiss="modal" aria-label="Schliessen"></button>
        </div>
        <div class="modal-body p-4">
          <div class="alert alert-danger d-flex align-items-center mb-3 shadow-sm border-0" style="background-color: #fde8e8; color: #991b1b;">
            <i class="fas fa-exclamation-triangle fa-2x me-3 flex-shrink-0"></i>
            <div>
              <div class="fw-bold fs-6">Achtung: Unwiderruflicher Vorgang!</div>
              <div>
                Möchtest du die folgenden <strong>${selectedEntries.length} Buchungssatz/-sätze</strong> mit einem Gesamtwert von 
                <strong>${fmtChf(totalAmount)}</strong> wirklich endgültig aus dem Kassabuch-Journal entfernen?
              </div>
            </div>
          </div>

          ${batchLinkedNoticeHtml}

          <div class="card border rounded-3 mb-3">
            <div class="card-header bg-light py-2 d-flex justify-content-between align-items-center">
              <span class="small fw-bold text-secondary text-uppercase">Vorschau der zu löschenden Buchungen</span>
              <span class="badge bg-danger">${selectedEntries.length} Datensätze</span>
            </div>
            <div class="table-responsive" tabindex="0" role="region" aria-label="Vorschau der zu löschenden Buchungen" style="max-height: 260px;">
              <table class="table table-sm table-hover align-middle mb-0 exclude-responsive">
                <thead class="table-light text-muted small" style="position: sticky; top: 0; z-index: 2;">
                  <tr>
                    <th>ID</th>
                    <th>Datum</th>
                    <th>Beleg</th>
                    <th>Beschreibung</th>
                    <th>Konto (Soll → Haben)</th>
                    <th class="text-end">Betrag</th>
                  </tr>
                </thead>
                <tbody>
                  ${previewRows}
                </tbody>
              </table>
            </div>
            <div class="card-footer bg-light py-2 text-end">
              <span class="fw-bold me-2">Gesamtsumme:</span>
              <span class="badge bg-secondary font-monospace fs-6 px-3 py-1.5">${fmtChf(totalAmount)}</span>
            </div>
          </div>

          <div class="small text-muted">
            <i class="fas fa-info-circle me-1 text-primary"></i>
            Nach der Löschung werden Kontensaldi, Bilanz und Erfolgsrechnung automatisch aktualisiert.
          </div>
        </div>
        <div class="modal-footer bg-light">
          <button type="button" class="btn btn-secondary px-3" data-bs-dismiss="modal">Abbrechen</button>
          <button type="button" class="btn btn-danger fw-bold px-3 shadow-sm" id="bh-batch-delete-submit-btn" onclick="bhExecuteBatchDeleteJournalEntries()">
            <i class="fas fa-trash-alt me-1.5"></i>${selectedEntries.length} Buchung(en) endgültig löschen
          </button>
        </div>
      </div>
    </div>
  `;

  const modal = bootstrap.Modal.getInstance(modalEl) || new bootstrap.Modal(modalEl);
  modal.show();
};

// AUSFÜHRUNG: MEHRFACHLÖSCHUNG DER AUSGEWÄHLTEN BUCHUNGSSÄTZE
window.bhExecuteBatchDeleteJournalEntries = async function(explicitIds) {
  if (!window.bhCanWrite()) {
    await window.bhAlert('Keine Berechtigung', 'Du hast keine Berechtigung zum Löschen von Buchungen.', 'warning');
    return;
  }
  const ids = Array.isArray(explicitIds) && explicitIds.length > 0
    ? explicitIds.map(Number)
    : Array.from(window._bhSelectedJournalIds || []).map(Number);
  if (ids.length === 0) return;

  const submitBtn = document.getElementById('bh-batch-delete-submit-btn') || document.getElementById('bh-batch-del-submit-btn');
  const resetCheck = document.getElementById('bhBatchResetStatusCheck');
  const resetStatus = resetCheck ? resetCheck.checked : false;

  const deletedEntries = (window._bhJournal || []).filter(j => ids.includes(Number(j.id)));

  const runBatchDelete = async () => {
    try {
      const supa = (typeof getBuchhaltungSupabaseClient === 'function') ? getBuchhaltungSupabaseClient() : window.supabaseClient;
      if (!supa) throw new Error('Supabase-Verbindung nicht verfügbar.');

      // 1. Kaskadierendes Zurücksetzen verknüpfter Module falls gewünscht
      if (resetStatus && window._activeDeleteBatchLinkedInfo) {
        await bhCascadeResetLinkedModules(window._activeDeleteBatchLinkedInfo);
      }

      // 2. Supabase-First Batch Delete
      const { error: supaDelErr } = await supa.from('accounting_journal').delete().in('id', ids);
      if (supaDelErr) throw new Error(supaDelErr.message || 'Buchungssätze konnten nicht aus Supabase gelöscht werden.');

      // Modal schliessen
      const modalEl = document.getElementById('bhModalBatchDeleteJournal');
      if (modalEl) {
        const modal = bootstrap.Modal.getInstance(modalEl);
        if (modal) modal.hide();
      }

      // CAMT-Transaktionen ggf. wieder freigeben
      window.bhReleaseBankMatchResults({
        entryIds: ids,
        belegs: deletedEntries.map(e => e.beleg_nr)
      });

      // Lokalen State sofort anpassen (Optimistic / Reactive UI)
      const deletedSet = new Set(ids);
      window._bhJournal = (window._bhJournal || []).filter(j => !deletedSet.has(Number(j.id)));
      window._bhSelectedJournalIds.clear();
      window._bhLastCheckedJournalId = null;

      recalculateLiveAccountBalances();
      updateAccountingKPIs();
      renderActiveAccountingTab();

      const successMsg = resetStatus
        ? `🎉 ${ids.length} Buchungssatz/-sätze gelöscht und Status verknüpfter Rechnungen/Module auf «offen» zurückgesetzt!`
        : `🎉 ${ids.length} Buchungssatz/-sätze erfolgreich aus dem Journal gelöscht!`;
      showSuccess(successMsg);

      // Im Hintergrund Daten neu synchronisieren
      setTimeout(async () => {
        if (typeof loadBuchhaltungData === 'function') {
          await loadBuchhaltungData(true, true);
        }
      }, 1500);

    } catch (err) {
      await window.bhAlert('Fehler beim Löschen', 'Fehler beim Löschen der Buchungssätze: ' + (err.message || err), 'danger');
    }
  };

  if (submitBtn && window.UIButtonKit && typeof window.UIButtonKit.withLoading === 'function') {
    await window.UIButtonKit.withLoading(submitBtn, runBatchDelete, { text: 'Wird gelöscht...' });
  } else {
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.innerHTML = '<span class="spinner-border spinner-border-sm me-1.5" role="status" aria-hidden="true"></span>Wird gelöscht...';
    }
    try {
      await runBatchDelete();
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.innerHTML = `<i class="fas fa-trash-alt me-1.5"></i>${ids.length} Buchung(en) endgültig löschen`;
      }
    }
  }
};

// POPUP-MODAL: KONTOAUSZUG / DETAILS FÜR EIN EINZELNES KONTO ANZEIGEN
window._bhKontoauszugSortCol = window._bhKontoauszugSortCol || 'datum';
window._bhKontoauszugSortAsc = window._bhKontoauszugSortAsc !== undefined ? window._bhKontoauszugSortAsc : true;
window._bhKontoauszugIsFullscreen = window._bhKontoauszugIsFullscreen || false;
window._bhKontoauszugGroupByBeleg = window._bhKontoauszugGroupByBeleg !== undefined ? window._bhKontoauszugGroupByBeleg : true;
window._bhKontoauszugOnlyBankMovements = window._bhKontoauszugOnlyBankMovements !== undefined ? window._bhKontoauszugOnlyBankMovements : true;
window._bhKontoauszugShowAllStatements = window._bhKontoauszugShowAllStatements !== undefined ? window._bhKontoauszugShowAllStatements : false;
window._bhKontoauszugSearchQuery = window._bhKontoauszugSearchQuery || '';
window._bhKontoauszugExpandedGroups = window._bhKontoauszugExpandedGroups || new Set();

window.bhIsBankLedgerAccount = function(kontoCode) {
  return /^102[0-2]$/.test(String(kontoCode || '').trim());
};

window.bhKaToIsoDate = function(dtStr) {
  if (!dtStr) return '';
  const s = String(dtStr).trim();
  const isoM = s.match(/^(\d{4}-\d{2}-\d{2})/);
  if (isoM) return isoM[1];
  const chM = s.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})/);
  if (chM) return `${chM[3]}-${chM[2].padStart(2, '0')}-${chM[1].padStart(2, '0')}`;
  return '';
};

window.bhKaParseDateMs = function(dtStr) {
  const iso = window.bhKaToIsoDate(dtStr);
  if (!iso) return 0;
  return new Date(`${iso}T00:00:00Z`).getTime() || 0;
};

// Stichtagsgenauer Kontosaldo über Geschäftsjahresgrenzen hinweg (konsistent zu bhCalculateBalancesForYear & _calc_account_balance_as_of_year)
window.bhCalcAccountBalanceAsOfDate = function(kontoCode, asOfIsoDate) {
  const k = String(kontoCode || '').trim();
  const acc = (window._bhKontenrahmen || []).find(a => String(a.konto).trim() === k);
  const baseOpening = Number(acc ? acc.eroeffnungssaldo : 0) || 0;
  const cat = (acc && window.bhGetAccountCategory) ? window.bhGetAccountCategory(acc) : { main: k.startsWith('2') ? 'Passiven' : 'Aktiven' };
  const isAssetOrExpense = (cat.main === 'Aktiven' || cat.main === 'Aufwand');

  const targetIso = window.bhKaToIsoDate(asOfIsoDate) || '9999-12-31';
  const targetYear = Number(targetIso.slice(0, 4)) || Number(window._bhYear || new Date().getFullYear());
  let delta = 0;
  let hasDateYearMismatch = false;

  (window._bhJournal || []).forEach(j => {
    const soll = String(j.konto_soll || '').trim();
    const haben = String(j.konto_haben || '').trim();
    if (soll !== k && haben !== k) return;

    const jYear = Number(j.jahr || 0);
    const jIso = window.bhKaToIsoDate(j.datum);
    const datumYear = jIso ? Number(jIso.slice(0, 4)) : jYear;
    if (jYear && datumYear && jYear !== datumYear) {
      hasDateYearMismatch = true;
    }

    const inPeriod = jYear < targetYear || (jYear === targetYear && (!jIso || jIso <= targetIso));
    if (!inPeriod) return;

    const amt = Number(j.betrag || 0);
    if (soll === k) delta += isAssetOrExpense ? amt : -amt;
    if (haben === k) delta += isAssetOrExpense ? -amt : amt;
  });

  return {
    balance: Math.round((baseOpening + delta) * 100) / 100,
    hasDateYearMismatch
  };
};

// Reines ViewModel für Kontoblatt, Salden, Drilldowns, Filter und Auszugsvergleiche
window.bhBuildKontoauszugViewModel = function(kontoCode, yearOverride = null, options = null) {
  const year = Number(yearOverride !== null && yearOverride !== undefined ? yearOverride : (window._bhYear || new Date().getFullYear()));
  let selectedKonto = String(kontoCode || '').trim();
  let acc = (window._bhKontenrahmen || []).find(a => String(a.konto).trim() === selectedKonto);
  if (!acc && selectedKonto) {
    const budgetAcc = (window._bhBudget || []).find(b => String(b.konto).trim() === selectedKonto);
    acc = {
      konto: selectedKonto,
      bezeichnung: budgetAcc ? budgetAcc.bezeichnung : (window.getAccountNameByCode ? window.getAccountNameByCode(selectedKonto) : `Konto ${selectedKonto}`),
      klasse: '',
      eroeffnungssaldo: 0,
      _dynamicEroeffnungssaldo: 0,
      _endsaldo: 0
    };
  } else if (!acc && (window._bhKontenrahmen || []).length > 0) {
    acc = window._bhKontenrahmen[0];
    selectedKonto = String(acc.konto).trim();
  }
  if (!acc) return null;

  const round2 = v => Math.round((Number(v) || 0) * 100) / 100;
  const cat = window.bhGetAccountCategory ? window.bhGetAccountCategory(acc) : { main: '' };
  const isAssetOrExpense = (cat.main === 'Aktiven' || cat.main === 'Aufwand');
  const isBankAccount = window.bhIsBankLedgerAccount(selectedKonto);
  const isGrouped = (options && options.groupByBeleg !== undefined)
    ? Boolean(options.groupByBeleg)
    : (isBankAccount && Boolean(window._bhKontoauszugGroupByBeleg));
  const onlyBankMovements = isBankAccount && ((options && options.onlyBankMovements !== undefined)
    ? Boolean(options.onlyBankMovements)
    : Boolean(window._bhKontoauszugOnlyBankMovements));
  const showAllStatements = isBankAccount && ((options && options.showAllStatements !== undefined)
    ? Boolean(options.showAllStatements)
    : Boolean(window._bhKontoauszugShowAllStatements));

  // Stichtagsgenauen Eröffnungs- & Endsaldo für genau dieses Jahr ermitteln (keine Verwechslung bei Jahreswechsel)
  let opBalance = Number(acc._dynamicEroeffnungssaldo || 0);
  let trueEndsaldo = Number(acc._endsaldo !== undefined ? acc._endsaldo : opBalance);
  if (typeof window.bhCalculateBalancesForYear === 'function') {
    const yearRes = window.bhCalculateBalancesForYear(year);
    const calcAcc = yearRes && yearRes.accountMap ? yearRes.accountMap.get(selectedKonto) : null;
    if (calcAcc) {
      opBalance = Number(calcAcc.eroeffnungssaldo || 0);
      trueEndsaldo = Number(calcAcc.endsaldo || 0);
    }
  }

  const resolveBaseBeleg = (belegNr, entryId) => {
    const raw = String(belegNr || '').trim();
    if (!raw) return `ROW_${entryId}`;
    return typeof window.bhGetSplitBaseBeleg === 'function' ? window.bhGetSplitBaseBeleg(raw) : raw.replace(/[a-z]{1,2}$/i, '');
  };

  const accountEntries = (window._bhJournal || []).filter(j =>
    Number(j.jahr) === year &&
    (String(j.konto_soll).trim() === selectedKonto || String(j.konto_haben).trim() === selectedKonto)
  );

  // Chronologische Basissortierung für eindeutige laufende Salden
  accountEntries.sort((a, b) => {
    const timeA = window.bhKaParseDateMs(a.datum);
    const timeB = window.bhKaParseDateMs(b.datum);
    if (timeA !== timeB) return timeA - timeB;
    return Number(a.id || 0) - Number(b.id || 0);
  });

  // Hilfsmap für Einzelmodus (erkennt reine Ertragsminderungs-Gegenzeilen innerhalb von Split-Gruppen)
  const groupDirectionMap = new Map();
  accountEntries.forEach(e => {
    const base = resolveBaseBeleg(e.beleg_nr, e.id);
    if (!groupDirectionMap.has(base)) groupDirectionMap.set(base, { soll: 0, haben: 0, count: 0 });
    const g = groupDirectionMap.get(base);
    const amt = Number(e.betrag || 0);
    if (String(e.konto_soll).trim() === selectedKonto) g.soll += amt;
    if (String(e.konto_haben).trim() === selectedKonto) g.haben += amt;
    g.count++;
  });

  // Session-Fallback für Abgleichsstatus falls SQL-View vor Migration noch nicht geladen ist
  const sessionMatchByBeleg = new Map();
  (window._bhBankMatchResults || []).forEach(r => {
    if (!r || !r.alreadyBooked || !r.matchedJournalEntry) return;
    const rKonto = String(r.konto || (typeof window.bhBankGetAccountForIban === 'function' ? window.bhBankGetAccountForIban(r.accountIban, '') : '') || '').trim();
    if (rKonto !== selectedKonto) return;
    const rYear = Number(r.matchedJournalEntry.jahr || r.txYear || year);
    if (rYear !== year) return;
    const base = resolveBaseBeleg(r.matchedJournalEntry.beleg_nr, r.matchedJournalEntry.id);
    if (!base) return;
    sessionMatchByBeleg.set(base, r);
  });

  let allRows = [];
  let runningBalance = opBalance;

  if (isGrouped) {
    const groupMap = new Map();
    accountEntries.forEach(entry => {
      const baseBeleg = resolveBaseBeleg(entry.beleg_nr, entry.id);
      if (!groupMap.has(baseBeleg)) {
        groupMap.set(baseBeleg, {
          baseBeleg,
          entries: []
        });
      }
      groupMap.get(baseBeleg).entries.push(entry);
    });

    const rawGroups = Array.from(groupMap.values()).map(grp => {
      grp.entries.sort((a, b) => {
        const ta = window.bhKaParseDateMs(a.datum);
        const tb = window.bhKaParseDateMs(b.datum);
        if (ta !== tb) return ta - tb;
        const ba = String(a.beleg_nr || '');
        const bb = String(b.beleg_nr || '');
        if (ba !== bb) return ba.localeCompare(bb, 'de');
        return Number(a.id || 0) - Number(b.id || 0);
      });

      let sollSum = 0;
      let habenSum = 0;
      const gegenkontenSet = new Set();
      let isClosingGroup = false;
      let allNonBankType = true;

      const childRows = grp.entries.map(e => {
        const isSoll = String(e.konto_soll).trim() === selectedKonto;
        const amt = Number(e.betrag || 0);
        if (isSoll) sollSum += amt;
        else habenSum += amt;

        const gegen = isSoll ? String(e.konto_haben).trim() : String(e.konto_soll).trim();
        if (gegen) gegenkontenSet.add(gegen);
        const gegenName = window.getAccountNameByCode ? window.getAccountNameByCode(gegen) : '';

        const typLower = String(e.typ || '').trim().toLowerCase();
        if (gegen.startsWith('9') || typLower === 'abschluss' || /^abschluss/i.test(grp.baseBeleg)) {
          isClosingGroup = true;
        }
        if (!['umbuchung', 'verrechnung', 'korrektur'].includes(typLower)) {
          allNonBankType = false;
        }

        return {
          ...e,
          isSoll,
          sollVal: isSoll ? amt : 0,
          habenVal: isSoll ? 0 : amt,
          gegenKonto: gegen,
          gegenKontoName: gegenName
        };
      });

      sollSum = round2(sollSum);
      habenSum = round2(habenSum);
      const nettoBankfluss = round2(sollSum - habenSum);
      const sollVal = nettoBankfluss > 0 ? nettoBankfluss : 0;
      const habenVal = nettoBankfluss < 0 ? Math.abs(nettoBankfluss) : 0;

      // Kindzeilen markieren, ob sie gegenläufige Abzüge (Rabatt/Ertragsminderung) zur Hauptflussrichtung sind
      const groupIsInflow = nettoBankfluss >= 0;
      childRows.forEach(c => {
        c.isCounterDeduction = childRows.length > 1 && ((groupIsInflow && !c.isSoll) || (!groupIsInflow && c.isSoll));
      });

      const gegenList = Array.from(gegenkontenSet);
      const gegenKonto = gegenList.length > 1 ? 'diverse' : (gegenList[0] || '');
      const gegenKontoName = gegenList.length > 1
        ? `${gegenList.length} Gegenkonten (${gegenList.join(', ')})`
        : (window.getAccountNameByCode ? window.getAccountNameByCode(gegenKonto) : '');

      let beschreibung = childRows[0]?.beschreibung || '';
      if (childRows.length > 1) {
        const firstDesc = String(childRows[0]?.beschreibung || '').trim();
        const colonIdx = firstDesc.indexOf(':');
        if (colonIdx > 3 && colonIdx < 45) {
          beschreibung = `${firstDesc.slice(0, colonIdx)} (${childRows.length} Pos.)`;
        } else {
          beschreibung = `${firstDesc} (+${childRows.length - 1} Pos.)`;
        }
      }

      const metaKey = `${year}|${selectedKonto}|${grp.baseBeleg}`;
      const dbMeta = window._bhBankLedgerMeta ? window._bhBankLedgerMeta[metaKey] : null;
      const sessionTx = sessionMatchByBeleg.get(grp.baseBeleg) || null;

      let reconciliationStatus = 'offen';
      let reconciliationDiff = null;
      let statementSeqNrs = [];
      let valutaDate = null;
      let matchReasons = '';

      if (dbMeta && Number(dbMeta.reconciled_tx_count || 0) > 0) {
        reconciliationStatus = dbMeta.reconciliation_status || 'abgeglichen';
        reconciliationDiff = dbMeta.reconciliation_diff !== null && dbMeta.reconciliation_diff !== undefined ? Number(dbMeta.reconciliation_diff) : null;
        statementSeqNrs = Array.isArray(dbMeta.statement_seq_nrs) ? dbMeta.statement_seq_nrs : [];
        valutaDate = dbMeta.valuta_date || null;
        matchReasons = dbMeta.match_reasons || '';
      } else if (sessionTx) {
        const bankSigned = Number(sessionTx.signedAmount !== undefined ? sessionTx.signedAmount : (sessionTx.isCredit ? sessionTx.amount : -sessionTx.amount));
        const ccy = String(sessionTx.currency || 'CHF').toUpperCase();
        const diff = round2(bankSigned - nettoBankfluss);
        reconciliationStatus = (ccy !== 'CHF' || Math.abs(diff) >= 0.01) ? 'abweichung' : 'abgeglichen';
        reconciliationDiff = diff;
        if (sessionTx._statementSeqNr) statementSeqNrs = [sessionTx._statementSeqNr];
        valutaDate = sessionTx.valutaDate || null;
        matchReasons = ccy !== 'CHF' ? `Fremdwährung ${ccy}` : (Math.abs(diff) >= 0.01 ? `Bank ${bankSigned.toFixed(2)} vs. Buch ${nettoBankfluss.toFixed(2)}` : '');
      }

      // BEL-/GUT- nicht pauschal ausschliessen: nur Nullsummen, Abschlüsse oder explizite Nicht-Bank-Umbuchungen ohne CAMT-Match!
      const hasCamtRec = reconciliationStatus !== 'offen';
      const isBankMovement = dbMeta
        ? Boolean(dbMeta.is_bank_movement)
        : (hasCamtRec || (Math.abs(nettoBankfluss) >= 0.01 && !isClosingGroup && !allNonBankType));

      return {
        isGroupRow: true,
        id: grp.entries[0].id,
        minId: Math.min(...grp.entries.map(e => Number(e.id || 0))),
        datum: grp.entries[0].datum,
        valutaDate,
        beleg_nr: grp.baseBeleg,
        positionsCount: childRows.length,
        beschreibung,
        gegenKonto,
        gegenKontoName,
        distinctGegenkonten: gegenList,
        sollVal,
        habenVal,
        nettoBankfluss,
        isBankMovement,
        reconciliationStatus,
        reconciliationDiff,
        statementSeqNrs,
        matchReasons,
        childRows
      };
    });

    rawGroups.sort((a, b) => {
      const ta = window.bhKaParseDateMs(a.datum);
      const tb = window.bhKaParseDateMs(b.datum);
      if (ta !== tb) return ta - tb;
      return a.minId - b.minId;
    });

    allRows = rawGroups.map(g => {
      runningBalance = round2(runningBalance + (isAssetOrExpense ? g.nettoBankfluss : -g.nettoBankfluss));
      return {
        ...g,
        runningBalance
      };
    });
  } else {
    allRows = accountEntries.map(entry => {
      const isSoll = String(entry.konto_soll).trim() === selectedKonto;
      const amount = Number(entry.betrag || 0);
      const sollVal = isSoll ? amount : 0;
      const habenVal = isSoll ? 0 : amount;
      const signedDelta = isSoll ? amount : -amount;
      runningBalance = round2(runningBalance + (isAssetOrExpense ? signedDelta : -signedDelta));

      const gegenKonto = isSoll ? String(entry.konto_haben).trim() : String(entry.konto_soll).trim();
      const gegenKontoName = window.getAccountNameByCode ? window.getAccountNameByCode(gegenKonto) : '';
      const baseBeleg = resolveBaseBeleg(entry.beleg_nr, entry.id);

      const gd = groupDirectionMap.get(baseBeleg);
      const isInflowSplitDeduction = Boolean(gd && gd.count > 1 && ((gd.soll >= gd.haben && !isSoll) || (gd.soll < gd.haben && isSoll)));
      const typLower = String(entry.typ || '').trim().toLowerCase();
      const isClosingLine = gegenKonto.startsWith('9') || typLower === 'abschluss' || /^abschluss/i.test(baseBeleg);
      const isExplicitNonBank = ['umbuchung', 'verrechnung', 'korrektur'].includes(typLower);

      const metaKey = `${year}|${selectedKonto}|${baseBeleg}`;
      const dbMeta = window._bhBankLedgerMeta ? window._bhBankLedgerMeta[metaKey] : null;
      const sessionTx = sessionMatchByBeleg.get(baseBeleg) || null;
      let reconciliationStatus = 'offen';
      let reconciliationDiff = null;
      let statementSeqNrs = [];
      let valutaDate = null;
      if (isBankAccount) {
        if (dbMeta && Number(dbMeta.reconciled_tx_count || 0) > 0) {
          reconciliationStatus = dbMeta.reconciliation_status || 'abgeglichen';
          reconciliationDiff = dbMeta.reconciliation_diff !== null && dbMeta.reconciliation_diff !== undefined ? Number(dbMeta.reconciliation_diff) : null;
          statementSeqNrs = Array.isArray(dbMeta.statement_seq_nrs) ? dbMeta.statement_seq_nrs : [];
          valutaDate = dbMeta.valuta_date || null;
        } else if (sessionTx) {
          const bankSigned = Number(sessionTx.signedAmount !== undefined ? sessionTx.signedAmount : (sessionTx.isCredit ? sessionTx.amount : -sessionTx.amount));
          const grpNet = gd ? round2(gd.soll - gd.haben) : signedDelta;
          const ccy = String(sessionTx.currency || 'CHF').toUpperCase();
          const diff = round2(bankSigned - grpNet);
          reconciliationStatus = (ccy !== 'CHF' || Math.abs(diff) >= 0.01) ? 'abweichung' : 'abgeglichen';
          reconciliationDiff = diff;
          if (sessionTx._statementSeqNr) statementSeqNrs = [sessionTx._statementSeqNr];
          valutaDate = sessionTx.valutaDate || null;
        }
      }

      const hasCamtRec = reconciliationStatus !== 'offen';
      const isBankMovement = !isInflowSplitDeduction && (hasCamtRec || (!isClosingLine && !isExplicitNonBank));

      return {
        isGroupRow: false,
        ...entry,
        baseBeleg,
        positionsCount: 1,
        isSoll,
        amount,
        sollVal,
        habenVal,
        nettoBankfluss: signedDelta,
        runningBalance,
        gegenKonto,
        gegenKontoName,
        isBankMovement,
        isCounterDeduction: isInflowSplitDeduction,
        reconciliationStatus,
        reconciliationDiff,
        statementSeqNrs,
        valutaDate,
        childRows: []
      };
    });
  }

  // Filter anwenden OHNE laufende Salden zu verändern (Vorgabe 6!)
  let filteredRows = allRows;
  let hiddenNonBankCount = 0;
  let hiddenNonBankNetImpact = 0;
  if (onlyBankMovements) {
    const kept = [];
    allRows.forEach(r => {
      if (r.isBankMovement) {
        kept.push(r);
      } else {
        hiddenNonBankCount++;
        hiddenNonBankNetImpact = round2(hiddenNonBankNetImpact + Number(r.nettoBankfluss || 0));
      }
    });
    filteredRows = kept;
  }

  const totalSoll = round2(filteredRows.reduce((s, r) => s + Number(r.sollVal || 0), 0));
  const totalHaben = round2(filteredRows.reduce((s, r) => s + Number(r.habenVal || 0), 0));

  // CAMT-Auszüge laden & stichtagsgenau über Jahresgrenzen auswerten
  let statements = [];
  if (isBankAccount) {
    const stmtMap = new Map();
    const normalizeStmt = (s, fromSession) => {
      const effFrom = window.bhKaToIsoDate(s.eff_date_from || s.date_from || s.dateFrom || s.opening_booked_date || s.openingBooked?.date || s.min_entry_date || s.minEntryDate || s.closing_booked_date || s.closingBooked?.date || s.date_to || s.dateTo);
      const effTo = window.bhKaToIsoDate(s.eff_date_to || s.date_to || s.dateTo || s.closing_booked_date || s.closingBooked?.date || s.max_entry_date || s.maxEntryDate || s.opening_booked_date || s.openingBooked?.date || s.date_from || s.dateFrom);
      const closingBookedBalance = fromSession
        ? (s.closingBooked ? Number(s.closingBooked.signedBalance) : null)
        : (s.closing_booked_balance !== null && s.closing_booked_balance !== undefined ? Number(s.closing_booked_balance) : null);
      const closingBookedDate = window.bhKaToIsoDate(fromSession ? s.closingBooked?.date : s.closing_booked_date) || effTo;
      const closingBookedCode = fromSession ? (s.closingBooked ? 'CLBD' : null) : s.closing_balance_code;
      const closingBookedCdInd = fromSession ? (s.closingBooked?.cdInd || null) : s.closing_booked_cd_ind;
      const closingAvailBalance = fromSession
        ? (s.closingAvailable ? Number(s.closingAvailable.signedBalance) : null)
        : (s.closing_available_balance !== null && s.closing_available_balance !== undefined ? Number(s.closing_available_balance) : null);
      const closingAvailDate = window.bhKaToIsoDate(fromSession ? s.closingAvailable?.date : s.closing_available_date) || effTo;
      const closingAvailCdInd = fromSession ? (s.closingAvailable?.cdInd || null) : s.closing_available_cd_ind;
      const seqNr = String((fromSession ? s.sequenceNumber : s.sequence_number) || '').trim();
      const rawId = String((fromSession ? s.rawStatementId : s.raw_statement_id) || '').trim();
      const label = seqNr ? `Auszug #${seqNr}` : (rawId ? `Auszug ${rawId}` : `Auszug ${effFrom || '?'}–${effTo || '?'}`);

      return {
        id: s.id || s.statementKey,
        konto: String(s.konto || '').trim(),
        statementKey: s.statement_key || s.statementKey,
        statementYear: Number(s.statement_year || s.statementYear || year),
        label,
        seqNr,
        rawId,
        currency: String(s.currency || 'CHF').trim().toUpperCase(),
        effFrom,
        effTo,
        isYearSpanning: Boolean(effFrom && effTo && effFrom.slice(0, 4) !== effTo.slice(0, 4)),
        closingBookedBalance,
        closingBookedCode,
        closingBookedCdInd,
        closingBookedDate,
        closingAvailBalance,
        closingAvailDate,
        closingAvailCdInd,
        isOverlapping: Boolean(s.is_overlapping),
        isSubsumed: Boolean(s.is_subsumed),
        subsumedByLabel: s.subsumed_by_label || '',
        createdAt: s.created_at || ''
      };
    };

    (window._bhBankStatements || []).forEach(s => {
      if (String(s.konto || '').trim() !== selectedKonto) return;
      const norm = normalizeStmt(s, false);
      stmtMap.set(norm.statementKey, norm);
    });
    (window._bhBankParsedStatements || []).forEach(s => {
      if (String(s.konto || '').trim() !== selectedKonto) return;
      if (!stmtMap.has(s.statementKey)) {
        stmtMap.set(s.statementKey, normalizeStmt(s, true));
      }
    });

    const allKontoStmts = Array.from(stmtMap.values());
    // Dynamische Überlappungs-/Subsumptions-Berechnung ergänzen falls aus Session geparst
    allKontoStmts.forEach(s => {
      if (!s.effFrom || !s.effTo) return;
      const spanS = window.bhKaParseDateMs(s.effTo) - window.bhKaParseDateMs(s.effFrom);
      const overlapping = allKontoStmts.some(o => o.statementKey !== s.statementKey && o.effFrom && o.effTo && o.effFrom <= s.effTo && o.effTo >= s.effFrom);
      if (overlapping) s.isOverlapping = true;
      const covering = allKontoStmts
        .filter(m => {
          if (m.statementKey === s.statementKey || !m.effFrom || !m.effTo) return false;
          if (m.effFrom > s.effFrom || m.effTo < s.effTo) return false;
          const spanM = window.bhKaParseDateMs(m.effTo) - window.bhKaParseDateMs(m.effFrom);
          if (spanM > spanS) return true;
          if (spanM === spanS) {
            const closeM = m.closingBookedDate || m.effTo;
            const closeS = s.closingBookedDate || s.effTo;
            return closeM > closeS || (closeM === closeS && (m.createdAt || '') > (s.createdAt || ''));
          }
          return false;
        })
        .sort((a, b) => (window.bhKaParseDateMs(b.effTo) - window.bhKaParseDateMs(b.effFrom)) - (window.bhKaParseDateMs(a.effTo) - window.bhKaParseDateMs(a.effFrom)));
      if (covering.length > 0) {
        s.isSubsumed = true;
        if (!s.subsumedByLabel) s.subsumedByLabel = covering[0].label;
      }
    });

    const yearStart = `${year}-01-01`;
    const yearEnd = `${year}-12-31`;
    statements = allKontoStmts
      .filter(s => {
        const refYear = s.closingBookedDate ? Number(s.closingBookedDate.slice(0, 4)) : s.statementYear;
        const intersectsYear = s.effFrom && s.effTo && s.effFrom <= yearEnd && s.effTo >= yearStart;
        return refYear === year || intersectsYear;
      })
      .map(s => {
        const decs = window.bhGetCurrencyDecimals ? window.bhGetCurrencyDecimals(s.currency) : 2;
        const factor = Math.pow(10, decs);
        let stmtStatus = 'info_clav_only';
        let bookBalanceAtDate = null;
        let diff = null;
        let hasDateYearMismatch = false;

        if (s.closingBookedCode === 'CLBD' && s.closingBookedBalance !== null && s.closingBookedDate) {
          const asOfRes = window.bhCalcAccountBalanceAsOfDate(selectedKonto, s.closingBookedDate);
          bookBalanceAtDate = asOfRes.balance;
          hasDateYearMismatch = asOfRes.hasDateYearMismatch;
          diff = Math.round((s.closingBookedBalance - bookBalanceAtDate) * factor) / factor;
          stmtStatus = (s.currency !== 'CHF' || Math.abs(diff) >= 0.01) ? 'abweichung' : 'abgeglichen';
        }

        return {
          ...s,
          bookBalanceAtDate,
          diff,
          stmtStatus,
          hasDateYearMismatch
        };
      })
      .sort((a, b) => {
        const da = window.bhKaParseDateMs(a.closingBookedDate || a.effTo);
        const db = window.bhKaParseDateMs(b.closingBookedDate || b.effTo);
        if (da !== db) return da - db;
        return (a.label || '').localeCompare(b.label || '', 'de');
      });
  }

  const visibleStatements = showAllStatements ? statements : statements.filter(s => !s.isSubsumed);
  const hiddenSubsumedCount = statements.length - visibleStatements.length;
  const orphanReconciliations = isBankAccount
    ? (window._bhBankReconciliationOrphans || []).filter(o =>
        String(o.konto || '').trim() === selectedKonto && Number(o.jahr) === year
      )
    : [];

  return {
    acc,
    selectedKonto,
    year,
    cat,
    isAssetOrExpense,
    isBankAccount,
    isGrouped,
    onlyBankMovements,
    showAllStatements,
    opBalance,
    trueEndsaldo,
    totalSoll,
    totalHaben,
    allRows,
    filteredRows,
    hiddenNonBankCount,
    hiddenNonBankNetImpact,
    statements,
    visibleStatements,
    hiddenSubsumedCount,
    orphanReconciliations
  };
};

window.bhSortKontoauszug = function(col) {
  if (window._bhKontoauszugSortCol === col) {
    window._bhKontoauszugSortAsc = !window._bhKontoauszugSortAsc;
  } else {
    window._bhKontoauszugSortCol = col;
    window._bhKontoauszugSortAsc = true;
  }
  const selectEl = document.getElementById('bha-konto-select');
  const konto = selectEl ? selectEl.value : null;
  bhOpenKontoauszugModal(konto);
};

window.bhToggleKontoauszugOption = function(optionKey, val) {
  if (optionKey === 'grouped') window._bhKontoauszugGroupByBeleg = Boolean(val);
  else if (optionKey === 'onlyBank') window._bhKontoauszugOnlyBankMovements = Boolean(val);
  else if (optionKey === 'allStatements') window._bhKontoauszugShowAllStatements = Boolean(val);
  const selectEl = document.getElementById('bha-konto-select');
  const konto = selectEl ? selectEl.value : null;
  bhOpenKontoauszugModal(konto);
};

window.bhToggleKontoauszugFullscreen = function() {
  const modalEl = document.getElementById('bhModalKontoauszug');
  const maxBtn = modalEl?.querySelector('.ui-modal-maximize-btn');
  if (maxBtn) {
    maxBtn.click();
    window._bhKontoauszugIsFullscreen = Boolean(modalEl.querySelector('.modal-dialog.ui-modal-maximized'));
    return;
  }
  window._bhKontoauszugIsFullscreen = !window._bhKontoauszugIsFullscreen;
};

window.bhNavigateKontoauszug = function(delta) {
  const selectEl = document.getElementById('bha-konto-select');
  if (!selectEl) return;
  const newIndex = selectEl.selectedIndex + delta;
  if (newIndex >= 0 && newIndex < selectEl.options.length) {
    selectEl.selectedIndex = newIndex;
    bhOpenKontoauszugModal(selectEl.value);
  }
};

window.bhFilterKontoauszug = function(val) {
  window._bhKontoauszugSearchQuery = val || '';
  const query = String(val || '').toLowerCase().trim();
  const rows = document.querySelectorAll('#bhKontoauszugTableBody tr.bh-account-row');
  let count = 0;
  rows.forEach(r => {
    const groupKey = r.dataset.groupKey || '';
    const detailRow = groupKey ? document.querySelector(`#bhKontoauszugTableBody tr.bh-ka-detail-row[data-parent-group="${CSS.escape(groupKey)}"]`) : null;
    const text = (r.textContent + ' ' + (detailRow ? detailRow.textContent : '')).toLowerCase();
    const match = !query || text.includes(query);
    r.style.display = match ? '' : 'none';
    if (detailRow) {
      const isExpanded = window._bhKontoauszugExpandedGroups && window._bhKontoauszugExpandedGroups.has(groupKey);
      detailRow.style.display = (match && isExpanded) ? '' : 'none';
    }
    if (match) count++;
  });
  const badge = document.getElementById('bhKontoauszugCountBadge');
  const labelUnit = document.getElementById('bhKontoauszugTableBody')?.dataset?.rowUnit || 'Buchungen';
  if (badge) {
    badge.textContent = query ? `${count} von ${rows.length} ${labelUnit}` : `${rows.length} ${labelUnit}`;
  }
  const liveEl = document.getElementById('bhKontoauszugLiveStatus');
  if (liveEl) {
    liveEl.textContent = query ? `${count} von ${rows.length} ${labelUnit} stimmen mit dem Filter überein.` : `${rows.length} ${labelUnit} angezeigt.`;
  }
};

window.bhBuildKontoauszugExportRows = function(kontoCode) {
  const vm = window.bhBuildKontoauszugViewModel(kontoCode);
  if (!vm) return { vm: null, rows: [] };
  const fmtDate = window.bhFmtDate || (d => String(d || ''));
  const query = String(window._bhKontoauszugSearchQuery || '').toLowerCase().trim();

  let sortedRows = vm.filteredRows.slice();
  const sortCol = window._bhKontoauszugSortCol || 'datum';
  const asc = window._bhKontoauszugSortAsc !== undefined ? window._bhKontoauszugSortAsc : true;
  sortedRows.sort((a, b) => {
    let res = 0;
    if (sortCol === 'id') res = Number(a.id || 0) - Number(b.id || 0);
    else if (sortCol === 'datum') {
      res = window.bhKaParseDateMs(a.datum) - window.bhKaParseDateMs(b.datum);
      if (res === 0) res = Number(a.minId || a.id || 0) - Number(b.minId || b.id || 0);
    } else if (sortCol === 'beleg') res = String(a.beleg_nr || '').localeCompare(String(b.beleg_nr || ''), 'de');
    else if (sortCol === 'beschreibung') res = String(a.beschreibung || '').localeCompare(String(b.beschreibung || ''), 'de');
    else if (sortCol === 'gegenkonto') res = String(a.gegenKonto || '').localeCompare(String(b.gegenKonto || ''), 'de');
    else if (sortCol === 'soll') res = Number(a.sollVal || 0) - Number(b.sollVal || 0);
    else if (sortCol === 'haben') res = Number(a.habenVal || 0) - Number(b.habenVal || 0);
    else if (sortCol === 'saldo') res = Number(a.runningBalance || 0) - Number(b.runningBalance || 0);
    return asc ? res : -res;
  });

  if (query) {
    sortedRows = sortedRows.filter(r => {
      const childTxt = (r.childRows || []).map(c => `${c.beleg_nr} ${c.beschreibung} ${c.gegenKonto} ${c.gegenKontoName}`).join(' ');
      const txt = `${r.id} ${fmtDate(r.datum)} ${r.beleg_nr} ${r.beschreibung} ${r.gegenKonto} ${r.gegenKontoName} ${childTxt}`.toLowerCase();
      return txt.includes(query);
    });
  }

  const exportRows = [
    {
      datum: `01.01.${vm.year}`,
      valuta: '',
      beleg_nr: '-',
      positionen: '',
      beschreibung: 'Eröffnungsbilanz / Saldenvortrag',
      gegenkonto: '-',
      gegenkonto_name: '-',
      soll: '',
      haben: '',
      saldo: vm.opBalance.toFixed(2),
      abgleich: '-',
      auszug: '-'
    }
  ];

  sortedRows.forEach(r => {
    const statusLabel = !vm.isBankAccount
      ? '-'
      : (r.reconciliationStatus === 'abgeglichen'
          ? 'Abgeglichen'
          : (r.reconciliationStatus === 'abweichung' ? `Abweichung (${r.reconciliationDiff !== null ? r.reconciliationDiff.toFixed(2) : '?'})` : 'Offen'));
    exportRows.push({
      datum: fmtDate(r.datum),
      valuta: r.valutaDate ? fmtDate(r.valutaDate) : '',
      beleg_nr: r.beleg_nr || '',
      positionen: r.positionsCount || 1,
      beschreibung: String(r.beschreibung || ''),
      gegenkonto: r.gegenKonto || '',
      gegenkonto_name: r.gegenKontoName || '',
      soll: r.sollVal > 0 ? Number(r.sollVal).toFixed(2) : '',
      haben: r.habenVal > 0 ? Number(r.habenVal).toFixed(2) : '',
      saldo: Number(r.runningBalance).toFixed(2),
      abgleich: statusLabel,
      auszug: Array.isArray(r.statementSeqNrs) && r.statementSeqNrs.length > 0 ? r.statementSeqNrs.join(', ') : ''
    });
  });

  if (vm.isBankAccount && vm.visibleStatements.length > 0) {
    vm.visibleStatements.forEach(st => {
      if (st.stmtStatus === 'info_clav_only') {
        exportRows.push({
          datum: st.closingAvailDate ? fmtDate(st.closingAvailDate) : '',
          valuta: '',
          beleg_nr: st.label,
          positionen: '',
          beschreibung: `Informativer Verfügbarer Saldo (CLAV, nicht abgeglichen): ${st.currency} ${Number(st.closingAvailBalance || 0).toFixed(2)}`,
          gegenkonto: 'CAMT',
          gegenkonto_name: 'Verfügbarer Saldo (CLAV)',
          soll: '',
          haben: '',
          saldo: '',
          abgleich: 'Informativ (CLAV)',
          auszug: st.seqNr || st.rawId || ''
        });
      } else {
        exportRows.push({
          datum: st.closingBookedDate ? fmtDate(st.closingBookedDate) : '',
          valuta: '',
          beleg_nr: st.label,
          positionen: '',
          beschreibung: `Auszugssaldo-Abgleich (CLBD): Bank ${st.currency} ${Number(st.closingBookedBalance || 0).toFixed(2)} vs. Buch CHF ${Number(st.bookBalanceAtDate || 0).toFixed(2)}`,
          gegenkonto: 'CAMT',
          gegenkonto_name: `Differenz ${Number(st.diff || 0).toFixed(2)}`,
          soll: '',
          haben: '',
          saldo: Number(st.bookBalanceAtDate || 0).toFixed(2),
          abgleich: st.stmtStatus === 'abgeglichen' ? 'Abgeglichen' : `Abweichung (${Number(st.diff || 0).toFixed(2)})`,
          auszug: st.seqNr || st.rawId || ''
        });
      }
    });
  }

  exportRows.push({
    datum: `31.12.${vm.year}`,
    valuta: '',
    beleg_nr: 'SUMME',
    positionen: sortedRows.length,
    beschreibung: 'Kumulierte Summe / Endsaldo',
    gegenkonto: '',
    gegenkonto_name: '',
    soll: vm.totalSoll.toFixed(2),
    haben: vm.totalHaben.toFixed(2),
    saldo: vm.trueEndsaldo.toFixed(2),
    abgleich: '',
    auszug: ''
  });

  return { vm, rows: exportRows };
};

window.bhExportKontoauszugExcel = async function(kontoCode) {
  await (window.UIButtonKit && typeof window.UIButtonKit.withLoading === 'function'
    ? window.UIButtonKit.withLoading('#bha-excel-btn', async () => {
        const { vm, rows } = window.bhBuildKontoauszugExportRows(kontoCode);
        if (!vm || rows.length <= 2 && vm.filteredRows.length === 0) {
          if (window.bhAlert) {
            await window.bhAlert('Keine Buchungen vorhanden', `Für Konto ${vm ? vm.selectedKonto : kontoCode} liegen im aktuellen Filter keine Buchungen für den Excel-Export vor.`, 'info');
          }
          return;
        }
        const numericRows = rows.map(r => ({
          ...r,
          soll: r.soll !== '' ? Number(r.soll) : '',
          haben: r.haben !== '' ? Number(r.haben) : '',
          saldo: r.saldo !== '' ? Number(r.saldo) : ''
        }));
        const headers = vm.isBankAccount
          ? {
              datum: 'Datum',
              valuta: 'Valuta',
              beleg_nr: 'Beleg-Nr',
              positionen: 'Pos.',
              beschreibung: 'Beschreibung',
              gegenkonto: 'Gegenkonto',
              gegenkonto_name: 'Gegenkonto-Bezeichnung',
              soll: 'Soll (CHF)',
              haben: 'Haben (CHF)',
              saldo: 'Laufender Saldo (CHF)',
              abgleich: 'Abgleich-Status',
              auszug: 'Auszug-Nr'
            }
          : {
              datum: 'Datum',
              beleg_nr: 'Beleg-Nr',
              beschreibung: 'Beschreibung',
              gegenkonto: 'Gegenkonto',
              gegenkonto_name: 'Gegenkonto-Bezeichnung',
              soll: 'Soll (CHF)',
              haben: 'Haben (CHF)',
              saldo: 'Laufender Saldo (CHF)'
            };
        if (window.UIExportKit && typeof window.UIExportKit.dataToExcel === 'function') {
          window.UIExportKit.dataToExcel(numericRows, {
            headers,
            filename: `Kontoblatt_${vm.selectedKonto}_${vm.year}`,
            dateSuffix: false,
            sheetName: `Kontoblatt ${vm.selectedKonto}`,
            columnWidths: vm.isBankAccount ? [12, 12, 18, 6, 42, 14, 30, 14, 14, 18, 18, 14] : [12, 18, 42, 14, 30, 14, 14, 18]
          });
        } else if (window.bhAlert) {
          await window.bhAlert('Export-Fehler', 'UIExportKit.dataToExcel ist nicht verfügbar.', 'danger');
        }
      })
    : Promise.resolve());
};

window.bhExportKontoauszugCsv = function(kontoCode) {
  const { vm, rows } = window.bhBuildKontoauszugExportRows(kontoCode);
  if (!vm) return;
  if (rows.length <= 2 && vm.filteredRows.length === 0) {
    if (window.bhAlert) {
      window.bhAlert('Keine Buchungen vorhanden', `Für Konto ${vm.selectedKonto} liegen im aktuellen Filter keine Buchungen für den CSV-Export vor.`, 'info');
    }
    return;
  }

  const headers = vm.isBankAccount
    ? {
        datum: 'Datum',
        valuta: 'Valuta',
        beleg_nr: 'Beleg-Nr',
        positionen: 'Pos.',
        beschreibung: 'Beschreibung',
        gegenkonto: 'Gegenkonto',
        gegenkonto_name: 'Gegenkonto-Name',
        soll: 'Soll',
        haben: 'Haben',
        saldo: 'Saldo',
        abgleich: 'Abgleich',
        auszug: 'Auszug'
      }
    : {
        datum: 'Datum',
        beleg_nr: 'Beleg-Nr',
        beschreibung: 'Beschreibung',
        gegenkonto: 'Gegenkonto',
        gegenkonto_name: 'Gegenkonto-Name',
        soll: 'Soll',
        haben: 'Haben',
        saldo: 'Saldo'
      };

  if (window.UIExportKit && typeof window.UIExportKit.dataToCsv === 'function') {
    window.UIExportKit.dataToCsv(rows, {
      headers,
      filename: `Kontoblatt_${vm.selectedKonto}_${vm.year}.csv`,
      dateSuffix: false
    });
  }
};

window.bhPrintKontoauszug = function(kontoOverride = null) {
  const selectEl = document.getElementById('bha-konto-select');
  const selectedKonto = String(kontoOverride || (selectEl ? selectEl.value : '') || '').trim();
  const vm = window.bhBuildKontoauszugViewModel ? window.bhBuildKontoauszugViewModel(selectedKonto) : null;
  if (!vm) {
    window.print();
    return;
  }

  const isLiquidAccount = vm.isBankAccount || vm.selectedKonto === '1000';
  let htmlDoc = '';

  if (isLiquidAccount && typeof window.bhBuildBankCashAuditData === 'function' && typeof window.bhBuildBankCashAuditPrintHTML === 'function') {
    const baseOpts = window._bhBankCashAuditOpts || {};
    const singleOpts = {
      ...baseOpts,
      grouped: vm.isBankAccount ? Boolean(vm.isGrouped) : true,
      showRunningBalance: true,
      shortenText: baseOpts.shortenText !== false,
      pageBreakPerAccount: false,
      landscape: baseOpts.landscape !== false,
      accounts: [vm.selectedKonto],
      searchQuery: String(window._bhKontoauszugSearchQuery || '').trim(),
      onlyBankMovements: Boolean(vm.onlyBankMovements)
    };
    const auditData = window.bhBuildBankCashAuditData(vm.year, singleOpts);
    const sig = typeof window.bhGetGVSignatoriesForYear === 'function'
      ? window.bhGetGVSignatoriesForYear(vm.year)
      : { kassier: [], revisoren: [], ersatzrevisoren: [] };
    const docMeta = typeof window.bhGetGvDocMeta === 'function'
      ? window.bhGetGvDocMeta(vm.year, sig)
      : { ortDatum: 'Muhen', kassier: '', revisor1: '', revisor2: '' };
    htmlDoc = window.bhBuildBankCashAuditPrintHTML(auditData, singleOpts, docMeta, {
      singleAccountTitle: `Kontoblatt ${vm.selectedKonto} · ${vm.acc.bezeichnung || ''}`,
      hideSummaryTable: true,
      hideSignatures: true
    });
  } else {
    const esc = s => (typeof window.bhEscHtml === 'function' ? window.bhEscHtml(s) : String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'));
    const fmt = v => (typeof window.fmtChf === 'function' ? window.fmtChf(v) : `CHF ${Number(v || 0).toFixed(2)}`);
    const fmtDate = window.bhFmtDate || (d => String(d || ''));
    const { rows } = window.bhBuildKontoauszugExportRows(vm.selectedKonto);
    const bodyRows = rows.map(r => {
      const isSummary = r.beleg_nr === 'SUMME' || r.beleg_nr === '-';
      return `
        <tr class="${isSummary ? 'sum-row' : ''}">
          <td style="white-space:nowrap;">${esc(r.datum)}</td>
          <td class="code">${esc(r.beleg_nr)}</td>
          <td>${esc(r.beschreibung)}</td>
          <td class="code">${esc(r.gegenkonto)}${r.gegenkonto_name && r.gegenkonto_name !== '-' ? ` <span class="muted">${esc(r.gegenkonto_name)}</span>` : ''}</td>
          <td class="amount">${r.soll !== '' ? esc(fmt(Number(r.soll))) : ''}</td>
          <td class="amount">${r.haben !== '' ? esc(fmt(Number(r.haben))) : ''}</td>
          <td class="amount fw-bold">${r.saldo !== '' ? esc(fmt(Number(r.saldo))) : ''}</td>
        </tr>`;
    }).join('');
    htmlDoc = `<!DOCTYPE html>
<html lang="de">
<head>
  <meta charset="utf-8">
  <title>Kontoblatt ${esc(vm.selectedKonto)} (${vm.year})</title>
  <style>
    * { box-sizing: border-box; }
    body { font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif; color: #1e293b; margin: 0; padding: 14px; font-size: 9px; }
    .header { border-bottom: 2px solid #0f3a5d; padding-bottom: 6px; margin-bottom: 10px; display: flex; justify-content: space-between; align-items: baseline; }
    .header h1 { margin: 0; font-size: 15px; color: #0f3a5d; }
    .header .meta { font-size: 9.5px; color: #475569; }
    table { width: 100%; border-collapse: collapse; table-layout: fixed; font-size: 8.5px; }
    thead { display: table-header-group; }
    tr { break-inside: avoid; page-break-inside: avoid; }
    th { background: #f1f5f9; border-bottom: 1.2px solid #334155; padding: 4px; text-align: left; }
    td { padding: 3px 4px; border-bottom: 0.5px solid #e2e8f0; vertical-align: top; word-wrap: break-word; }
    .code { font-family: monospace; }
    .muted { color: #64748b; font-size: 8px; }
    .amount { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .fw-bold { font-weight: bold; }
    .sum-row td { background: #f8fafc; font-weight: bold; border-top: 1px solid #94a3b8; }
    @page { size: A4 landscape; margin: 1.0cm; }
    @media print { body { padding: 0; } }
  </style>
</head>
<body>
  <div class="header">
    <h1>Sportschützen Muhen · Kontoblatt ${esc(vm.selectedKonto)} – ${esc(vm.acc.bezeichnung || '')}</h1>
    <div class="meta">Geschäftsjahr ${vm.year} · Eröffnung: ${esc(fmt(vm.opBalance))} · Endsaldo: <strong>${esc(fmt(vm.trueEndsaldo))}</strong></div>
  </div>
  <table>
    <colgroup><col style="width:8%;"><col style="width:12%;"><col style="width:32%;"><col style="width:18%;"><col style="width:10%;"><col style="width:10%;"><col style="width:10%;"></colgroup>
    <thead><tr><th>Datum</th><th>Beleg-Nr</th><th>Beschreibung</th><th>Gegenkonto</th><th class="amount">Soll</th><th class="amount">Haben</th><th class="amount">Saldo</th></tr></thead>
    <tbody>${bodyRows}</tbody>
  </table>
  <script>window.onload = function() { setTimeout(function() { window.print(); }, 350); };</script>
</body>
</html>`;
  }

  const printWindow = window.open('', '_blank');
  if (!printWindow) {
    if (window.UIConfirmKit && typeof window.UIConfirmKit.alert === 'function') {
      window.UIConfirmKit.alert({ title: 'Popup blockiert', message: 'Das Druckfenster konnte nicht geöffnet werden. Bitte erlaube Popups für diese Seite.', type: 'warning' });
    }
    return;
  }
  printWindow.opener = null;
  printWindow.document.write(htmlDoc);
  printWindow.document.close();
};

window.bhOpenKontoauszugModal = function(kontoCode) {
  let modalEl = document.getElementById('bhModalKontoauszug');
  if (!modalEl) {
    modalEl = document.createElement('div');
    modalEl.id = 'bhModalKontoauszug';
    modalEl.className = 'modal fade';
    modalEl.tabIndex = -1;
    modalEl.setAttribute('aria-hidden', 'true');
    document.body.appendChild(modalEl);
  }

  // Einmalige Event-Delegation für Drilldown-Pfeile & sauberes Fokus-Reset beim Schliessen
  if (modalEl.dataset.kaBound !== '1') {
    modalEl.dataset.kaBound = '1';
    modalEl.addEventListener('hide.bs.modal', () => {
      if (document.activeElement && modalEl.contains(document.activeElement) && typeof document.activeElement.blur === 'function') {
        document.activeElement.blur();
      }
    });
    modalEl.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-ka-toggle-group]');
      if (!btn) return;
      e.stopPropagation();
      const groupKey = btn.getAttribute('data-ka-toggle-group');
      const detailId = btn.getAttribute('aria-controls');
      const detailRow = detailId ? document.getElementById(detailId) : null;
      if (!groupKey || !detailRow) return;

      const expanded = window._bhKontoauszugExpandedGroups.has(groupKey);
      if (expanded) {
        window._bhKontoauszugExpandedGroups.delete(groupKey);
        detailRow.classList.add('d-none');
        detailRow.style.display = 'none';
        btn.setAttribute('aria-expanded', 'false');
        const icon = btn.querySelector('i');
        if (icon) icon.className = 'fas fa-chevron-right';
      } else {
        window._bhKontoauszugExpandedGroups.add(groupKey);
        detailRow.classList.remove('d-none');
        detailRow.style.display = '';
        btn.setAttribute('aria-expanded', 'true');
        const icon = btn.querySelector('i');
        if (icon) icon.className = 'fas fa-chevron-down';
      }
    });
  }

  const vm = window.bhBuildKontoauszugViewModel(kontoCode);
  if (!vm) {
    if (window.bhAlert) {
      window.bhAlert('Hinweis', 'Keine Sachkonten vorhanden!', 'warning');
    }
    return;
  }

  const {
    acc,
    selectedKonto,
    year,
    isAssetOrExpense,
    isBankAccount,
    isGrouped,
    onlyBankMovements,
    showAllStatements,
    opBalance,
    trueEndsaldo,
    totalSoll,
    totalHaben,
    filteredRows,
    hiddenNonBankCount,
    hiddenNonBankNetImpact,
    visibleStatements,
    hiddenSubsumedCount,
    orphanReconciliations = []
  } = vm;

  // Sortierung nach Benutzerauswahl (ohne runningBalance neu zu rechnen!)
  const sortCol = window._bhKontoauszugSortCol || 'datum';
  const asc = window._bhKontoauszugSortAsc !== undefined ? window._bhKontoauszugSortAsc : true;
  const computedEntries = filteredRows.slice().sort((a, b) => {
    let res = 0;
    if (sortCol === 'id') res = Number(a.id || 0) - Number(b.id || 0);
    else if (sortCol === 'datum') {
      res = window.bhKaParseDateMs(a.datum) - window.bhKaParseDateMs(b.datum);
      if (res === 0) res = Number(a.minId || a.id || 0) - Number(b.minId || b.id || 0);
    } else if (sortCol === 'beleg') res = String(a.beleg_nr || '').localeCompare(String(b.beleg_nr || ''), 'de');
    else if (sortCol === 'beschreibung') res = String(a.beschreibung || '').localeCompare(String(b.beschreibung || ''), 'de');
    else if (sortCol === 'gegenkonto') res = String(a.gegenKonto || '').localeCompare(String(b.gegenKonto || ''), 'de');
    else if (sortCol === 'soll') res = Number(a.sollVal || 0) - Number(b.sollVal || 0);
    else if (sortCol === 'haben') res = Number(a.habenVal || 0) - Number(b.habenVal || 0);
    else if (sortCol === 'saldo') res = Number(a.runningBalance || 0) - Number(b.runningBalance || 0);
    return asc ? res : -res;
  });

  function sortIndicator(col) {
    if (sortCol === col) {
      return asc
        ? '<i class="fas fa-sort-up ms-1 text-primary" aria-hidden="true"></i>'
        : '<i class="fas fa-sort-down ms-1 text-primary" aria-hidden="true"></i>';
    }
    return '<i class="fas fa-sort ms-1 text-muted opacity-50" aria-hidden="true"></i>';
  }

  const sollColorClass = isAssetOrExpense ? 'text-primary' : 'text-danger';
  const habenColorClass = isAssetOrExpense ? 'text-danger' : 'text-success';
  const esc = window.bhEscHtml || (s => String(s ?? ''));
  const escJs = window.bhEscJs || (s => String(s ?? '').replace(/['"\\]/g, ''));
  const fmtDate = window.bhFmtDate || (d => String(d || ''));
  const fmtCur = (val, ccy = 'CHF') => window.fmtChf ? window.fmtChf(val, ccy) : `CHF ${Number(val || 0).toFixed(2)}`;

  const totalColSpan = isBankAccount ? 9 : 8;
  const colPrefixSpan = isBankAccount ? 5 : 5;

  const renderStmtCompareRow = (st) => {
    const periodText = (st.effFrom && st.effTo)
      ? `${fmtDate(st.effFrom)} – ${fmtDate(st.effTo)}`
      : (st.closingBookedDate ? fmtDate(st.closingBookedDate) : '');
    const overlapBadge = st.isSubsumed
      ? `<span class="badge bg-secondary-subtle text-dark border ms-1" title="Teilauszug, vollständig abgedeckt durch ${esc(st.subsumedByLabel)}">Teilauszug (abgedeckt durch ${esc(st.subsumedByLabel)})</span>`
      : (st.isOverlapping ? '<span class="badge bg-info-subtle text-dark border ms-1">Überlappend</span>' : '');
    const yearSpanBadge = st.isYearSpanning ? '<span class="badge bg-light text-dark border ms-1">Jahresübergreifend</span>' : '';

    if (st.stmtStatus === 'info_clav_only') {
      const clavText = st.closingAvailBalance !== null ? fmtCur(st.closingAvailBalance, st.currency) : '–';
      return `
        <tr class="bh-ka-stmt-row table-light tk-ignore-export">
          <td colspan="${totalColSpan}" class="py-2 px-3 small">
            <div class="d-flex justify-content-between align-items-center flex-wrap gap-2">
              <div>
                <i class="fas fa-info-circle text-secondary me-1" aria-hidden="true"></i>
                <strong>${esc(st.label)}</strong> (${esc(periodText)}) ${overlapBadge}${yearSpanBadge}
              </div>
              <div class="d-flex align-items-center gap-2 flex-wrap">
                <span class="text-muted">Verfügbarer Saldo (CLAV, rein informativ): <strong>${esc(clavText)}</strong></span>
                <span class="badge bg-secondary text-white"><i class="fas fa-minus-circle me-1" aria-hidden="true"></i>Kein gebuchter CLBD</span>
              </div>
            </div>
          </td>
        </tr>
      `;
    }

    const isOk = st.stmtStatus === 'abgeglichen';
    const rowCls = isOk ? 'bh-ka-stmt-ok' : 'bh-ka-stmt-diff';
    const statusBadge = isOk
      ? `<span class="badge bg-success text-white"><i class="fas fa-check-circle me-1" aria-hidden="true"></i>Abgeglichen · Diff. ${esc(fmtCur(0, st.currency))}</span>`
      : `<span class="badge bg-danger text-white"><i class="fas fa-exclamation-triangle me-1" aria-hidden="true"></i>Abweichung · Diff. ${esc(fmtCur(st.diff || 0, st.currency))}</span>`;
    const clavHint = st.closingAvailBalance !== null
      ? ` <span class="text-muted ms-2">(CLAV informativ: ${esc(fmtCur(st.closingAvailBalance, st.currency))})</span>`
      : '';
    const ccyWarn = st.currency !== 'CHF'
      ? ` <span class="badge bg-warning text-dark ms-1">Fremdwährung ${esc(st.currency)}</span>`
      : '';

    return `
      <tr class="bh-ka-stmt-row ${rowCls} tk-ignore-export">
        <td colspan="${totalColSpan}" class="py-2 px-3 small">
          <div class="d-flex justify-content-between align-items-center flex-wrap gap-2">
            <div>
              <i class="fas fa-university text-primary me-1" aria-hidden="true"></i>
              <strong>${esc(st.label)}</strong> (${esc(periodText)}, Stichtag ${esc(fmtDate(st.closingBookedDate))}) ${overlapBadge}${yearSpanBadge}${ccyWarn}
            </div>
            <div class="d-flex align-items-center gap-3 flex-wrap font-monospace">
              <span>Saldo laut Bank (CLBD): <strong>${esc(fmtCur(st.closingBookedBalance, st.currency))}</strong></span>
              <span>Buchsaldo per Stichtag: <strong>${esc(fmtCur(st.bookBalanceAtDate, 'CHF'))}</strong>${clavHint}</span>
              ${statusBadge}
            </div>
          </div>
        </td>
      </tr>
    `;
  };

  const renderRecBadge = (entry) => {
    const seqText = Array.isArray(entry.statementSeqNrs) && entry.statementSeqNrs.length > 0
      ? `Auszug ${entry.statementSeqNrs.map(s => (String(s).startsWith('#') || String(s).includes('.')) ? s : `#${s}`).join(', ')}`
      : '';
    if (entry.reconciliationStatus === 'abgeglichen') {
      return `
        <span class="badge bg-success-subtle text-success-emphasis border border-success-subtle" title="${esc(entry.matchReasons || 'Über CAMT abgeglichen')}">
          <i class="fas fa-check-circle me-1" aria-hidden="true"></i>Abgeglichen
        </span>
        ${seqText ? `<div class="text-muted font-monospace mt-1" style="font-size:10px;">${esc(seqText)}</div>` : ''}
      `;
    }
    if (entry.reconciliationStatus === 'abweichung') {
      const diffTxt = entry.reconciliationDiff !== null ? fmtCur(entry.reconciliationDiff) : 'Abweichung';
      return `
        <span class="badge bg-danger text-white" title="${esc(entry.matchReasons || 'Abweichung zwischen Bankauszug und Buchungssatz')}">
          <i class="fas fa-exclamation-triangle me-1" aria-hidden="true"></i>Abweichung (${esc(diffTxt)})
        </span>
        ${seqText ? `<div class="text-muted font-monospace mt-1" style="font-size:10px;">${esc(seqText)}</div>` : ''}
      `;
    }
    return `
      <span class="badge bg-warning-subtle text-dark border border-warning-subtle" title="Noch keinem importierten CAMT-Auszug zugeordnet">
        <i class="fas fa-clock me-1" aria-hidden="true"></i>Offen
      </span>
    `;
  };

  // Bei chronologischer Datum-Sortierung Auszugssalden inline an ihren Stichtagen platzieren
  const canInterleaveStmts = isBankAccount && sortCol === 'datum' && visibleStatements.length > 0;
  const remainingStmts = canInterleaveStmts ? visibleStatements.slice() : [];
  if (canInterleaveStmts && !asc) {
    remainingStmts.sort((a, b) => window.bhKaParseDateMs(b.closingBookedDate || b.effTo) - window.bhKaParseDateMs(a.closingBookedDate || a.effTo));
  }

  const rowsChunks = [];
  computedEntries.forEach((entry, idx) => {
    const entryMs = window.bhKaParseDateMs(entry.datum);
    if (canInterleaveStmts) {
      while (remainingStmts.length > 0) {
        const nextStmt = remainingStmts[0];
        const stmtMs = window.bhKaParseDateMs(nextStmt.closingBookedDate || nextStmt.effTo);
        const shouldPlaceBefore = asc ? (stmtMs < entryMs) : (stmtMs > entryMs);
        if (shouldPlaceBefore) {
          rowsChunks.push(renderStmtCompareRow(remainingStmts.shift()));
        } else {
          break;
        }
      }
    }

    const belegRaw = entry.beleg_nr || '';
    const belegJs = escJs(belegRaw);
    const belegHtml = belegRaw ? esc(belegRaw) : '–';
    const gegenJs = escJs(entry.gegenKonto || '');
    const gegenHtml = esc(entry.gegenKonto || '');
    const gegenNameHtml = esc(entry.gegenKontoName || '');
    const groupKey = `${year}|${selectedKonto}|${belegRaw || entry.id}`;
    const safeDomId = `bh-ka-detail-${idx}-${String(entry.id || idx).replace(/[^a-zA-Z0-9_-]/g, '')}`;
    const hasDrilldown = isBankAccount && isGrouped && entry.positionsCount > 1;
    const isExpanded = hasDrilldown && window._bhKontoauszugExpandedGroups.has(groupKey);

    const firstCellHtml = isBankAccount
      ? (hasDrilldown
          ? `<td class="tk-col-expand text-center">
               <button type="button" class="btn btn-sm btn-outline-secondary bh-ka-expand-btn" data-ka-toggle-group="${esc(groupKey)}" aria-expanded="${isExpanded ? 'true' : 'false'}" aria-controls="${safeDomId}" aria-label="Einzelpositionen für Beleg ${belegHtml} ein- oder ausblenden" title="${entry.positionsCount} Einzelpositionen anzeigen">
                 <i class="fas fa-chevron-${isExpanded ? 'down' : 'right'}" aria-hidden="true"></i>
               </button>
             </td>`
          : `<td class="tk-col-expand text-center text-muted small">·</td>`)
      : `<td class="font-monospace small text-muted tk-col-id">${esc(entry.id)}</td>`;

    const gegenCellHtml = entry.gegenKonto === 'diverse'
      ? `<span class="badge bg-info-subtle text-dark border border-info-subtle" title="${esc(entry.gegenKontoName)}">diverse</span>
         <span class="text-muted ms-1 small d-none d-md-inline">(${entry.distinctGegenkonten.length} Konten)</span>`
      : `<span class="bh-konto-badge clickable" style="cursor: pointer;" onclick="event.stopPropagation(); bhOpenKontoauszugModal('${gegenJs}')" title="Zu Gegenkonto ${gegenHtml} wechseln">${gegenHtml}</span>
         <span class="text-muted ms-1 small d-none d-md-inline">${gegenNameHtml}</span>`;

    const valutaHint = entry.valutaDate && entry.valutaDate !== window.bhKaToIsoDate(entry.datum)
      ? `<div class="text-muted" style="font-size:10px;">Valuta ${esc(fmtDate(entry.valutaDate))}</div>`
      : '';

    const posBadge = (isBankAccount && entry.positionsCount > 1)
      ? ` <span class="badge bg-light text-dark border ms-1" style="font-size:10px;">${entry.positionsCount} Pos.</span>`
      : '';

    rowsChunks.push(`
      <tr class="bh-account-row" data-group-key="${esc(groupKey)}" onclick="this.classList.toggle('bh-row-selected')" title="Klicken zum dauerhaften Hervorheben dieser Zeile">
        ${firstCellHtml}
        <td class="tk-col-datum"><span class="fw-semibold">${esc(fmtDate(entry.datum))}</span>${valutaHint}</td>
        <td class="tk-col-beleg"><span class="badge bg-light text-dark border font-monospace" style="font-size:11px;" title="Klicken zum Kopieren" onclick="event.stopPropagation(); navigator.clipboard?.writeText('${belegJs}'); window.showToast ? window.showToast('Beleg-Nr kopiert: ${belegJs}', 'info') : null;">${belegHtml}</span>${posBadge}</td>
        <td class="small fw-semibold text-dark tk-col-beschreibung">${esc(entry.beschreibung)}</td>
        <td class="tk-col-gegenkonto">${gegenCellHtml}</td>
        <td class="text-end fw-semibold ${sollColorClass} tk-col-soll">${entry.sollVal > 0 ? esc(fmtCur(entry.sollVal)) : '–'}</td>
        <td class="text-end fw-semibold ${habenColorClass} tk-col-haben">${entry.habenVal > 0 ? esc(fmtCur(entry.habenVal)) : '–'}</td>
        <td class="text-end fw-bold text-dark tk-col-saldo">${esc(fmtCur(entry.runningBalance))}</td>
        ${isBankAccount ? `<td class="tk-col-abgleich">${renderRecBadge(entry)}</td>` : ''}
      </tr>
    `);

    if (hasDrilldown) {
      const childRowsHtml = (entry.childRows || []).map(ch => {
        const chGegenJs = escJs(ch.gegenKonto || '');
        const chGegenHtml = esc(ch.gegenKonto || '');
        const dedBadge = ch.isCounterDeduction
          ? ' <span class="badge bg-warning-subtle text-dark border border-warning-subtle ms-1" style="font-size:10px;">Abzug / Rabatt</span>'
          : '';
        return `
          <div class="bh-ka-subrow">
            <div class="bh-ka-sub-beleg font-monospace small text-muted">${esc(ch.beleg_nr || ch.id)}</div>
            <div class="bh-ka-sub-desc small">${esc(ch.beschreibung)}${dedBadge}</div>
            <div class="bh-ka-sub-gegen">
              <span class="bh-konto-badge clickable" style="cursor: pointer;" onclick="event.stopPropagation(); bhOpenKontoauszugModal('${chGegenJs}')" title="Zu Gegenkonto ${chGegenHtml} wechseln">${chGegenHtml}</span>
              <span class="text-muted ms-1 small">${esc(ch.gegenKontoName || '')}</span>
            </div>
            <div class="bh-ka-sub-soll text-end small ${sollColorClass}">${ch.sollVal > 0 ? esc(fmtCur(ch.sollVal)) : '–'}</div>
            <div class="bh-ka-sub-haben text-end small ${habenColorClass}">${ch.habenVal > 0 ? esc(fmtCur(ch.habenVal)) : '–'}</div>
          </div>
        `;
      }).join('');

      rowsChunks.push(`
        <tr id="${safeDomId}" class="bh-ka-detail-row tk-ignore-export ${isExpanded ? '' : 'd-none'}" data-parent-group="${esc(groupKey)}">
          <td colspan="${totalColSpan}" class="p-0 bg-light">
            <div class="bh-ka-detail-box p-2 ps-3 ps-md-4 border-start border-3 border-primary">
              <div class="small text-muted fw-semibold mb-1">
                Einzelpositionen zu Beleg <code>${belegHtml}</code> (Netto-Bankfluss: <strong>${esc(fmtCur(entry.nettoBankfluss))}</strong>)
              </div>
              <div class="bh-ka-subgrid" role="table" aria-label="Einzelpositionen zu Beleg ${belegHtml}">
                <div class="bh-ka-subhead text-muted small border-bottom fw-semibold">
                  <div class="bh-ka-sub-beleg">Einzelbeleg</div>
                  <div class="bh-ka-sub-desc">Position / Text</div>
                  <div class="bh-ka-sub-gegen">Gegenkonto</div>
                  <div class="bh-ka-sub-soll text-end">Soll</div>
                  <div class="bh-ka-sub-haben text-end">Haben</div>
                </div>
                ${childRowsHtml}
              </div>
            </div>
          </td>
        </tr>
      `);
    }
  });

  if (canInterleaveStmts) {
    while (remainingStmts.length > 0) {
      rowsChunks.push(renderStmtCompareRow(remainingStmts.shift()));
    }
  }
  const rowsHtml = rowsChunks.join('');

  const allAccountsList = (window._bhKontenrahmen || []).slice();
  if (acc && !allAccountsList.some(a => String(a.konto).trim() === selectedKonto)) {
    allAccountsList.push(acc);
  }
  const kontoOptions = allAccountsList
    .sort((a, b) => parseInt(a.konto, 10) - parseInt(b.konto, 10))
    .map(a => `<option value="${esc(a.konto)}" ${String(a.konto).trim() === selectedKonto ? 'selected' : ''}>${esc(a.konto)} - ${esc(a.bezeichnung)} (${esc(window.bhGetAccountCategory ? window.bhGetAccountCategory(a).main : '')})</option>`)
    .join('');

  const isFs = window._bhKontoauszugIsFullscreen;
  const dialogSizeClass = isFs ? 'modal-fullscreen' : 'modal-xl';
  const rowUnitLabel = (isBankAccount && isGrouped) ? 'Belege' : 'Buchungen';

  const bankControlsHtml = isBankAccount ? `
    <div class="d-flex flex-wrap align-items-center gap-3 mb-3 p-2 px-3 bg-light border rounded-3">
      <div class="form-check form-switch mb-0">
        <input class="form-check-input" type="checkbox" role="switch" id="bha-opt-grouped" ${isGrouped ? 'checked' : ''} onchange="bhToggleKontoauszugOption('grouped', this.checked)">
        <label class="form-check-label small fw-semibold" for="bha-opt-grouped">Nach Beleg gruppiert (Netto-Bankfluss)</label>
      </div>
      <div class="form-check form-switch mb-0">
        <input class="form-check-input" type="checkbox" role="switch" id="bha-opt-only-bank" ${onlyBankMovements ? 'checked' : ''} onchange="bhToggleKontoauszugOption('onlyBank', this.checked)">
        <label class="form-check-label small fw-semibold" for="bha-opt-only-bank">Nur Bankbewegungen</label>
      </div>
      ${(hiddenSubsumedCount > 0 || showAllStatements) ? `
      <div class="form-check form-switch mb-0">
        <input class="form-check-input" type="checkbox" role="switch" id="bha-opt-all-stmts" ${showAllStatements ? 'checked' : ''} onchange="bhToggleKontoauszugOption('allStatements', this.checked)">
        <label class="form-check-label small fw-semibold" for="bha-opt-all-stmts">Alle Auszüge${hiddenSubsumedCount > 0 ? ` (${hiddenSubsumedCount} überlappende ausgeblendet)` : ''}</label>
      </div>
      ` : ''}
    </div>
  ` : '';

  const orphanNoticeHtml = (isBankAccount && orphanReconciliations.length > 0)
    ? `<div class="alert alert-warning py-2 px-3 mb-3 small border-0 shadow-sm" role="status">
         <div class="fw-bold mb-1"><i class="fas fa-unlink me-1" aria-hidden="true"></i>${orphanReconciliations.length} verwaiste(r) Bankabgleich(e) ohne Journal-Beleggruppe (${year})</div>
         <div class="mb-1">Diese Abgleichsdatensätze bleiben zur Nachvollziehbarkeit erhalten und werden nicht automatisch gelöscht oder geändert:</div>
         <ul class="mb-0 ps-3">${orphanReconciliations.map(o => {
           const dt = o.valuta_date || o.booking_date;
           const dtTxt = dt ? fmtDate(dt) : 'ohne Datum';
           const amtTxt = fmtCur(o.signed_amount, o.currency || 'CHF');
           return `<li><code>${esc(o.base_beleg_nr || '-')}</code> · CAMT ${esc(amtTxt)} (${esc(dtTxt)})${o.party_name ? ` · ${esc(o.party_name)}` : ''}</li>`;
         }).join('')}</ul>
       </div>`
    : '';

  const bankNoticesHtml = [
    window._bhBankMetaError
      ? `<div class="alert alert-danger py-2 px-3 mb-3 small" role="alert"><i class="fas fa-exclamation-triangle me-1" aria-hidden="true"></i><strong>Supabase-Fehler bei CAMT-Auszugsdaten:</strong> ${esc(window._bhBankMetaError)}</div>`
      : '',
    orphanNoticeHtml,
    (isBankAccount && hiddenNonBankCount > 0)
      ? `<div class="alert alert-info py-2 px-3 mb-3 small border-0 shadow-sm"><i class="fas fa-filter me-1" aria-hidden="true"></i><strong>Filter aktiv:</strong> ${hiddenNonBankCount} Buchung(en) ohne direkten Bankfluss ausgeblendet${Math.abs(hiddenNonBankNetImpact) >= 0.01 ? ` (Netto-Einfluss: ${esc(fmtCur(hiddenNonBankNetImpact))})` : ''}. Die Saldospalte zeigt weiterhin den vollständigen Buchsaldo.</div>`
      : '',
    (isBankAccount && !canInterleaveStmts && visibleStatements.length > 0)
      ? `<div class="mb-3 border rounded-3 overflow-hidden"><table class="table table-sm mb-0 exclude-responsive"><tbody>${visibleStatements.map(renderStmtCompareRow).join('')}</tbody></table></div>`
      : ''
  ].filter(Boolean).join('');

  modalEl.innerHTML = `
    <div class="modal-dialog modal-dialog-centered modal-dialog-scrollable ${dialogSizeClass}" id="bhModalKontoauszugDialog">
      <div class="modal-content border-0 rounded-4 shadow" style="background: linear-gradient(135deg, rgba(255,255,255,0.98) 0%, rgba(245,248,252,0.98) 100%); backdrop-filter: blur(15px);">
        <div class="modal-header bg-primary text-white border-0 py-2.5 rounded-top-4 d-flex justify-content-between align-items-center">
          <div class="d-flex align-items-center gap-2 flex-wrap">
            <h5 class="modal-title fw-bold mb-0"><i class="fas fa-file-invoice-dollar me-2" aria-hidden="true"></i>Kontoauszug / Kontoblatt (${year})</h5>
            <span class="badge bg-white text-primary fw-bold" id="bhKontoauszugCountBadge">${computedEntries.length} ${rowUnitLabel}</span>
          </div>
          <button type="button" class="btn-close btn-close-white" data-bs-dismiss="modal" aria-label="Schliessen"></button>
        </div>
        <div class="modal-body p-3 p-md-4">
          <div id="bhKontoauszugLiveStatus" class="visually-hidden" role="status" aria-live="polite"></div>
          <!-- Account selector & Live-Filter -->
          <div class="row g-3 mb-3 align-items-end">
            <div class="col-lg-5">
              <label for="bha-konto-select" class="form-label fw-bold small text-muted mb-1">Konto auswählen &amp; blättern</label>
              <div class="input-group">
                <button class="btn btn-outline-secondary border-2" type="button" onclick="bhNavigateKontoauszug(-1)" aria-label="Vorheriges Konto" title="Vorheriges Konto">
                  <i class="fas fa-chevron-left" aria-hidden="true"></i>
                </button>
                <select class="form-select fw-bold border-2" id="bha-konto-select" onchange="bhOpenKontoauszugModal(this.value)">
                  ${kontoOptions}
                </select>
                <button class="btn btn-outline-secondary border-2" type="button" onclick="bhNavigateKontoauszug(1)" aria-label="Nächstes Konto" title="Nächstes Konto">
                  <i class="fas fa-chevron-right" aria-hidden="true"></i>
                </button>
              </div>
            </div>
            <div class="col-lg-4">
              <label for="bhKontoauszugSearch" class="form-label fw-bold small text-muted mb-1">Live-Filter / Schnellsuche</label>
              <div class="input-group">
                <span class="input-group-text bg-white border-2"><i class="fas fa-search text-muted" aria-hidden="true"></i></span>
                <input type="text" id="bhKontoauszugSearch" class="form-control border-2" value="${esc(window._bhKontoauszugSearchQuery || '')}" placeholder="Text, Beleg, Betrag filtern..." oninput="bhFilterKontoauszug(this.value)" autocomplete="off">
              </div>
            </div>
            <div class="col-lg-3 text-lg-end d-flex align-items-center justify-content-lg-end gap-2 flex-wrap">
              <div id="bh-kontoauszug-col-toggle" class="d-inline-block"></div>
              <span class="badge bg-primary px-3 py-2 fs-7 rounded-pill text-wrap">
                ${esc(acc.klasse)} - ${esc(window.bhGetAccountCategory(acc).main)}
              </span>
            </div>
          </div>

          ${bankControlsHtml}
          ${bankNoticesHtml}

          <!-- KPI Header inside Modal -->
          <div class="row g-3 mb-3">
            <div class="col-6 col-sm-3">
              <div class="p-2.5 bg-white border border-light rounded-3 text-center shadow-sm">
                <div class="small text-muted fw-semibold" style="font-size: 11px;">Eröffnungssaldo</div>
                <h5 class="fw-bold mt-1 mb-0 text-dark">${esc(fmtCur(opBalance))}</h5>
              </div>
            </div>
            <div class="col-6 col-sm-3">
              <div class="p-2.5 bg-white border border-light rounded-3 text-center shadow-sm">
                <div class="small text-muted fw-semibold ${sollColorClass}" style="font-size: 11px;">Total Soll (+)</div>
                <h5 class="fw-bold mt-1 mb-0 ${sollColorClass}">${esc(fmtCur(totalSoll))}</h5>
              </div>
            </div>
            <div class="col-6 col-sm-3">
              <div class="p-2.5 bg-white border border-light rounded-3 text-center shadow-sm">
                <div class="small text-muted fw-semibold ${habenColorClass}" style="font-size: 11px;">Total Haben (-)</div>
                <h5 class="fw-bold mt-1 mb-0 ${habenColorClass}">${esc(fmtCur(totalHaben))}</h5>
              </div>
            </div>
            <div class="col-6 col-sm-3">
              <div class="p-2.5 border rounded-3 text-center shadow-sm" style="background-color: rgba(15,58,93,0.02); border-color: var(--primary) !important;">
                <div class="small text-muted fw-semibold" style="font-size: 11px;">Endsaldo (Buchsaldo)</div>
                <h5 class="fw-bold mt-1 mb-0 text-primary">${esc(fmtCur(trueEndsaldo))}</h5>
              </div>
            </div>
          </div>

          <!-- Ledgers Table -->
          <div class="table-responsive animate__animated animate__fadeIn border rounded-3 shadow-sm bg-white" id="bhKontoauszugTableWrap" tabindex="0" role="region" aria-label="Kontoauszug für Konto ${esc(selectedKonto)}" style="max-height: ${isFs ? 'calc(100dvh - 360px)' : 'min(480px, 54dvh)'}; overflow-y: auto;">
            <table id="bh-kontoauszug-modal-table" class="table table-hover align-middle bh-table mb-0 exclude-responsive">
              <thead class="table-light sticky-top" style="z-index: 2;">
                <tr>
                  ${isBankAccount
                    ? '<th class="tk-col-expand text-center" data-col-id="expand" data-col-name="Pos." style="width: 56px; min-width: 56px; white-space: nowrap;">Pos.</th>'
                    : `<th class="tk-col-id bh-sort-th" data-col-id="id" data-col-name="ID" tabindex="0" role="button" aria-sort="${sortCol === 'id' ? (asc ? 'ascending' : 'descending') : 'none'}" style="width: 65px; min-width: 65px; cursor: pointer; user-select: none;" onclick="bhSortKontoauszug('id')" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();bhSortKontoauszug('id');}" title="Klicken zum Sortieren nach ID">ID ${sortIndicator('id')}</th>`
                  }
                  <th class="tk-col-datum bh-sort-th" data-col-id="datum" data-col-name="Datum" tabindex="0" role="button" aria-sort="${sortCol === 'datum' ? (asc ? 'ascending' : 'descending') : 'none'}" style="width: 110px; min-width: 105px; white-space: nowrap; cursor: pointer; user-select: none;" onclick="bhSortKontoauszug('datum')" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();bhSortKontoauszug('datum');}" title="Klicken zum Sortieren nach Datum">
                    Datum ${sortIndicator('datum')}
                  </th>
                  <th class="tk-col-beleg bh-sort-th" data-col-id="beleg" data-col-name="Beleg-Nr" tabindex="0" role="button" aria-sort="${sortCol === 'beleg' ? (asc ? 'ascending' : 'descending') : 'none'}" style="width: 155px; min-width: 140px; white-space: nowrap; cursor: pointer; user-select: none;" onclick="bhSortKontoauszug('beleg')" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();bhSortKontoauszug('beleg');}" title="Klicken zum Sortieren nach Beleg-Nr">
                    Beleg-Nr ${sortIndicator('beleg')}
                  </th>
                  <th class="tk-col-beschreibung bh-sort-th" data-col-id="beschreibung" data-col-name="Beschreibung" tabindex="0" role="button" aria-sort="${sortCol === 'beschreibung' ? (asc ? 'ascending' : 'descending') : 'none'}" style="width: 260px; min-width: 220px; white-space: nowrap; cursor: pointer; user-select: none;" onclick="bhSortKontoauszug('beschreibung')" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();bhSortKontoauszug('beschreibung');}" title="Klicken zum Sortieren nach Beschreibung">
                    Beschreibung ${sortIndicator('beschreibung')}
                  </th>
                  <th class="tk-col-gegenkonto bh-sort-th" data-col-id="gegenkonto" data-col-name="Gegenkonto" tabindex="0" role="button" aria-sort="${sortCol === 'gegenkonto' ? (asc ? 'ascending' : 'descending') : 'none'}" style="width: 195px; min-width: 165px; white-space: nowrap; cursor: pointer; user-select: none;" onclick="bhSortKontoauszug('gegenkonto')" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();bhSortKontoauszug('gegenkonto');}" title="Klicken zum Sortieren nach Gegenkonto">
                    Gegenkonto ${sortIndicator('gegenkonto')}
                  </th>
                  <th class="text-end tk-col-soll bh-sort-th" data-col-id="soll" data-col-name="Soll" tabindex="0" role="button" aria-sort="${sortCol === 'soll' ? (asc ? 'ascending' : 'descending') : 'none'}" style="width: 115px; min-width: 105px; white-space: nowrap; cursor: pointer; user-select: none;" onclick="bhSortKontoauszug('soll')" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();bhSortKontoauszug('soll');}" title="Klicken zum Sortieren nach Soll">
                    Soll ${sortIndicator('soll')}
                  </th>
                  <th class="text-end tk-col-haben bh-sort-th" data-col-id="haben" data-col-name="Haben" tabindex="0" role="button" aria-sort="${sortCol === 'haben' ? (asc ? 'ascending' : 'descending') : 'none'}" style="width: 115px; min-width: 105px; white-space: nowrap; cursor: pointer; user-select: none;" onclick="bhSortKontoauszug('haben')" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();bhSortKontoauszug('haben');}" title="Klicken zum Sortieren nach Haben">
                    Haben ${sortIndicator('haben')}
                  </th>
                  <th class="text-end tk-col-saldo bh-sort-th" data-col-id="saldo" data-col-name="Saldo" tabindex="0" role="button" aria-sort="${sortCol === 'saldo' ? (asc ? 'ascending' : 'descending') : 'none'}" style="width: 130px; min-width: 120px; white-space: nowrap; cursor: pointer; user-select: none;" onclick="bhSortKontoauszug('saldo')" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();bhSortKontoauszug('saldo');}" title="Klicken zum Sortieren nach Saldo">
                    Saldo ${sortIndicator('saldo')}
                  </th>
                  ${isBankAccount ? '<th class="tk-col-abgleich" data-col-id="abgleich" data-col-name="Abgleich" style="width: 145px; min-width: 135px; white-space: nowrap;">Abgleich</th>' : ''}
                </tr>
              </thead>
              <tbody id="bhKontoauszugTableBody" data-row-unit="${rowUnitLabel}">
                <tr class="table-light italic tk-ignore-export">
                  <td colspan="${colPrefixSpan}" class="fw-bold text-muted small">Eröffnungsbilanz / Saldenvortrag</td>
                  <td class="text-end text-muted">–</td>
                  <td class="text-end text-muted">–</td>
                  <td class="text-end fw-bold text-muted">${esc(fmtCur(opBalance))}</td>
                  ${isBankAccount ? '<td class="text-muted small">–</td>' : ''}
                </tr>
                ${rowsHtml.length > 0 ? rowsHtml : `<tr><td colspan="${totalColSpan}" class="text-center text-muted py-4">Keine Buchungen auf diesem Konto im Jahr ${year} vorhanden.</td></tr>`}
                <tr class="bh-main-total-row sticky-bottom bg-white tk-ignore-export" style="border-top: 2px solid #dee2e6;">
                  <td colspan="${colPrefixSpan}" class="fw-bold">KUMULIERT / JAHRESSUMME</td>
                  <td class="text-end fw-bold ${sollColorClass}">${esc(fmtCur(totalSoll))}</td>
                  <td class="text-end fw-bold ${habenColorClass}">${esc(fmtCur(totalHaben))}</td>
                  <td class="text-end fw-bold text-primary">${esc(fmtCur(trueEndsaldo))}</td>
                  ${isBankAccount ? '<td></td>' : ''}
                </tr>
              </tbody>
            </table>
          </div>
        </div>
        <div class="modal-footer bg-light border-0 py-2.5 rounded-bottom-4 d-flex justify-content-between align-items-center flex-wrap gap-2">
          <div class="small text-muted">
            <i class="fas fa-info-circle text-primary me-1" aria-hidden="true"></i>
            <strong>Tipp:</strong> ${isBankAccount ? 'Klicke auf den Pfeil für Einzelpositionen oder auf eine Zeile zum Markieren.' : 'Klicke auf eine Zeile zum <strong>dauerhaften Markieren</strong>. Spaltentitel zum <strong>Sortieren</strong>.'}
          </div>
          <div class="d-flex flex-wrap gap-2">
            <button type="button" id="bha-excel-btn" class="btn btn-success btn-sm fw-bold px-3 shadow-sm" onclick="bhExportKontoauszugExcel('${escJs(selectedKonto)}')" title="Gruppiertes Kontoblatt als Excel (.xlsx) exportieren">
              <i class="fas fa-file-excel me-1" aria-hidden="true"></i>Excel (.xlsx)
            </button>
            <button type="button" class="btn btn-outline-success btn-sm fw-bold px-3 shadow-sm" onclick="bhExportKontoauszugCsv('${escJs(selectedKonto)}')" title="Als CSV exportieren">
              <i class="fas fa-file-csv me-1" aria-hidden="true"></i>CSV Export
            </button>
            <button type="button" class="btn btn-outline-primary btn-sm fw-bold px-3 shadow-sm" onclick="bhPrintKontoauszug()" title="Kontoblatt drucken / als PDF speichern">
              <i class="fas fa-print me-1" aria-hidden="true"></i>Drucken
            </button>
            <button type="button" class="btn btn-secondary btn-sm fw-bold px-3 shadow-sm" data-bs-dismiss="modal">Schliessen</button>
          </div>
        </div>
      </div>
    </div>
  `;

  const bootstrapModal = bootstrap.Modal.getInstance(modalEl) || new bootstrap.Modal(modalEl);
  bootstrapModal.show();

  const modalBodyEl = modalEl.querySelector('.modal-body');
  if (modalBodyEl) modalBodyEl.scrollTop = 0;

  if (window.TableKit && typeof window.TableKit.initTable === 'function') {
    const tkSuffix = isBankAccount ? 'bank' : 'std';
    window.TableKit.initTable('#bh-kontoauszug-modal-table', {
      id: `bh_kontoauszug_${tkSuffix}`,
      storagePrefix: 'bh_ka_',
      minWidth: 56,
      resizable: {
        minWidth: 56,
        columns: isBankAccount ? {
          expand: { defaultWidth: 56, minWidth: 56, resizable: false },
          datum: { defaultWidth: 110, minWidth: 100 },
          beleg: { defaultWidth: 155, minWidth: 135 },
          beschreibung: { defaultWidth: 260, minWidth: 220 },
          gegenkonto: { defaultWidth: 195, minWidth: 160 },
          soll: { defaultWidth: 115, minWidth: 100 },
          haben: { defaultWidth: 115, minWidth: 100 },
          saldo: { defaultWidth: 130, minWidth: 115 },
          abgleich: { defaultWidth: 145, minWidth: 130 }
        } : {
          id: { defaultWidth: 65, minWidth: 60 },
          datum: { defaultWidth: 110, minWidth: 100 },
          beleg: { defaultWidth: 155, minWidth: 135 },
          beschreibung: { defaultWidth: 260, minWidth: 220 },
          gegenkonto: { defaultWidth: 195, minWidth: 160 },
          soll: { defaultWidth: 115, minWidth: 100 },
          haben: { defaultWidth: 115, minWidth: 100 },
          saldo: { defaultWidth: 130, minWidth: 115 }
        }
      },
      lockedColumns: ['expand', 'id', 'saldo', 'abgleich'],
      reorderable: { lockedColumns: ['expand', 'id', 'saldo', 'abgleich'] },
      columnToggle: {
        container: '#bh-kontoauszug-col-toggle',
        storageKey: `bh_kontoauszug_cols_${tkSuffix}`
      },
      autoSync: true
    });
  } else if (window.TableKit && typeof window.TableKit.setupColumnToggle === 'function') {
    window.TableKit.setupColumnToggle('#bh-kontoauszug-modal-table', {
      container: '#bh-kontoauszug-col-toggle',
      storageKey: `bh_kontoauszug_cols_${isBankAccount ? 'bank' : 'std'}`
    });
  }

  if (window._bhKontoauszugSearchQuery) {
    window.bhFilterKontoauszug(window._bhKontoauszugSearchQuery);
  }
};

// POPUP-MODAL: MASSEN-BUDGETIERUNG & BUDGET-MATRIX EDITOR
window._bhmTargetYear = null;
window._bhmFilterMode = 'all';
window._bhmSearch = '';
window._bhmInitialValues = {};

window.bhOpenBudgetMatrixModal = async function(targetYearOverride = null) {
  if (!window.bhCanWrite || !window.bhCanWrite()) {
    if (window.bhAlert) await window.bhAlert('Keine Berechtigung', 'Du hast keine Berechtigung zum Bearbeiten des Budgets.', 'warning');
    return;
  }
  let modalEl = document.getElementById('bhModalBudgetMatrix');
  if (!modalEl) {
    modalEl = document.createElement('div');
    modalEl.id = 'bhModalBudgetMatrix';
    modalEl.className = 'modal fade';
    modalEl.tabIndex = -1;
    modalEl.setAttribute('aria-hidden', 'true');
    modalEl.innerHTML = `
      <div class="modal-dialog modal-dialog-centered modal-dialog-scrollable modal-xl">
        <div class="modal-content border-0 rounded-4 shadow" style="background: linear-gradient(135deg, rgba(255,255,255,0.98) 0%, rgba(245,248,252,0.98) 100%);">
          <div class="modal-header bg-primary text-white border-0 py-3 rounded-top-4">
            <div class="d-flex align-items-center justify-content-between w-100 me-3 flex-wrap gap-2">
              <h5 class="modal-title fw-bold mb-0" id="bhm-modal-title">
                <i class="fas fa-calculator me-2"></i>Massen-Budgetierung &amp; Schnell-Editor
              </h5>
              <div class="d-flex align-items-center gap-2">
                <label for="bhm-target-year" class="small fw-semibold mb-0 opacity-75">Zieljahr:</label>
                <select id="bhm-target-year" class="form-select form-select-sm fw-bold text-primary bg-white border-0 shadow-sm" style="width: auto;" onchange="bhBudgetMatrixChangeYear(this.value)"></select>
                <span class="badge bg-white text-primary fw-bold px-3 py-1.5 rounded-pill fs-7" id="bhm-account-count">0 Konten</span>
              </div>
            </div>
            <button type="button" class="btn-close btn-close-white" data-bs-dismiss="modal" aria-label="Schliessen"></button>
          </div>
          <div class="modal-body p-4" id="bhm-modal-body"></div>
          <div class="modal-footer bg-light border-0 py-3 rounded-bottom-4 justify-content-between">
            <div class="d-flex align-items-center gap-2">
              <button type="button" class="btn btn-secondary btn-sm fw-bold px-3 shadow-sm" data-bs-dismiss="modal">Abbrechen</button>
              <span class="small text-muted" id="bhm-visible-count"></span>
            </div>
            <button type="button" class="btn btn-success fw-bold px-4 py-2 shadow-sm" id="bhm-save-btn" onclick="bhSaveAllBudgets()">
              <i class="fas fa-save me-1.5"></i> <span id="bhm-save-btn-label">Gesamtes Budget speichern</span>
            </button>
          </div>
        </div>
      </div>
    `;
    document.body.appendChild(modalEl);
  }

  window._bhmTargetYear = Number(targetYearOverride || window._bhYear || new Date().getFullYear());
  window._bhmFilterMode = 'all';
  window._bhmSearch = '';

  window.bhRenderBudgetMatrixModalContent();

  const modal = bootstrap.Modal.getInstance(modalEl) || new bootstrap.Modal(modalEl);
  modal.show();
};

window.bhIsBudgetMatrixDirty = function() {
  const inputs = document.querySelectorAll('#bhModalBudgetMatrix .bhm-budget-input');
  const initial = window._bhmInitialValues || {};
  for (let i = 0; i < inputs.length; i++) {
    const inp = inputs[i];
    const k = inp.getAttribute('data-konto');
    if (String(inp.value || '0') !== String(initial[k] !== undefined ? initial[k] : '0')) {
      return true;
    }
  }
  return false;
};

window.bhBudgetMatrixChangeYear = async function(newYearVal) {
  const nextYear = Number(newYearVal);
  const oldYear = Number(window._bhmTargetYear);
  if (!Number.isInteger(nextYear) || nextYear === oldYear) return;

  if (window.bhIsBudgetMatrixDirty()) {
    const proceed = await window.bhConfirm(
      'Ungespeicherte Änderungen',
      `Du hast ungespeicherte Budget-Änderungen für ${oldYear}. Möchtest du wirklich zu ${nextYear} wechseln und deine Änderungen verwerfen?`,
      { type: 'warning', confirmText: 'Verwerfen & wechseln', cancelText: 'Abbrechen' }
    );
    if (!proceed) {
      const sel = document.getElementById('bhm-target-year');
      if (sel) sel.value = String(oldYear);
      return;
    }
  }

  window._bhmTargetYear = nextYear;
  window.bhRenderBudgetMatrixModalContent();
};

window.bhRenderBudgetMatrixModalContent = function() {
  const modalEl = document.getElementById('bhModalBudgetMatrix');
  const bodyEl = document.getElementById('bhm-modal-body');
  if (!modalEl || !bodyEl) return;

  const targetYear = Number(window._bhmTargetYear || window._bhYear || new Date().getFullYear());
  const prevYear = targetYear - 1;

  // Zieljahr-Dropdown aktualisieren
  const yearSel = document.getElementById('bhm-target-year');
  const years = window.bhGetAvailableYears ? window.bhGetAvailableYears() : [targetYear, prevYear];
  if (!years.includes(targetYear)) years.push(targetYear);
  years.sort((a, b) => b - a);
  if (yearSel) {
    yearSel.innerHTML = years.map(yr => `<option value="${yr}" ${yr === targetYear ? 'selected' : ''}>${yr}</option>`).join('');
  }

  const titleEl = document.getElementById('bhm-modal-title');
  if (titleEl) {
    titleEl.innerHTML = `<i class="fas fa-calculator me-2"></i>Massen-Budgetierung &amp; Schnell-Editor (${targetYear})`;
  }
  const saveLabelEl = document.getElementById('bhm-save-btn-label');
  if (saveLabelEl) {
    saveLabelEl.textContent = `Gesamtes Budget ${targetYear} speichern`;
  }

  // Alle Erfolgsrechnungskonten (Ertrag & Aufwand), sortiert nach Kontonummer
  const successAccounts = (window._bhKontenrahmen || [])
    .slice()
    .filter(acc => {
      const cat = window.bhGetAccountCategory ? window.bhGetAccountCategory(acc) : { main: '' };
      return cat.main === 'Ertrag' || cat.main === 'Aufwand';
    })
    .sort((a, b) => parseInt(a.konto, 10) - parseInt(b.konto, 10));

  const countBadge = document.getElementById('bhm-account-count');
  if (countBadge) {
    countBadge.textContent = `${successAccounts.length} Erfolgsrechnungskonten`;
  }

  const priorJournal = (window._bhJournal || []).filter(j => Number(j.jahr) === prevYear);
  const initialValues = {};

  const buildRow = (acc, catMain) => {
    const kCode = String(acc.konto).trim();
    const isExpense = (catMain === 'Aufwand');

    let balanceChange = 0;
    priorJournal.forEach(entry => {
      const soll = String(entry.konto_soll).trim();
      const haben = String(entry.konto_haben).trim();
      const amount = Number(entry.betrag || 0);
      if (soll === kCode) balanceChange += isExpense ? amount : -amount;
      if (haben === kCode) balanceChange += isExpense ? -amount : amount;
    });

    // Erfolgsrechnung startet jedes Geschäftsjahr bei 0 – kein Eröffnungssaldo addieren
    const prevActual = Math.round(balanceChange);
    const budObj = (window._bhBudget || []).find(b => String(b.konto).trim() === kCode);
    const prevBudget = budObj ? Math.round(Number(budObj['budget_' + prevYear] || 0)) : 0;
    const currentBudget = budObj ? Math.round(Number(budObj['budget_' + targetYear] || 0)) : 0;
    initialValues[kCode] = String(currentBudget);

    const badgeClass = catMain === 'Ertrag' ? 'bg-success' : 'bg-danger';
    const bezStr = String(acc.bezeichnung || '');
    const safeBez = window.bhEscHtml ? window.bhEscHtml(bezStr) : bezStr;
    const searchToken = (kCode + ' ' + bezStr).toLowerCase().replace(/"/g, '&quot;');

    return `
      <tr class="bh-account-row align-middle bhm-data-row"
          data-konto="${kCode}"
          data-cat="${catMain}"
          data-search="${searchToken}"
          data-prev-actual="${prevActual}"
          data-prev-budget="${prevBudget}">
        <td class="font-monospace fw-bold text-primary tk-col-konto" style="width: 80px;" data-col-id="konto">${kCode}</td>
        <td class="tk-col-bezeichnung" data-col-id="bezeichnung">
          <div class="fw-bold text-dark">${safeBez}</div>
          <span class="badge ${badgeClass} opacity-75" style="font-size:10px;">${catMain}</span>
        </td>
        <td class="text-end fw-semibold text-muted font-monospace tk-col-prev-actual" data-col-id="prev-actual">${window.fmtChf(prevActual)}</td>
        <td class="text-end fw-semibold text-secondary font-monospace tk-col-prev-budget" data-col-id="prev-budget">${prevBudget !== 0 ? window.fmtChf(prevBudget) : '–'}</td>
        <td class="tk-col-curr-budget" data-col-id="curr-budget" style="width: 225px;">
          <div class="input-group input-group-sm">
            <button type="button" class="btn btn-outline-secondary px-1.5" onclick="bhCopySingleBudgetFromPrevActual('${kCode}')" title="Vorjahres-Ist (${prevYear}) in dieses Feld übernehmen">
              <i class="fas fa-arrow-right"></i>
            </button>
            <span class="input-group-text bg-light font-monospace" style="font-size: 11px;">CHF</span>
            <input type="number" step="1" class="form-control form-control-sm fw-bold text-end bhm-budget-input" id="bhm-budget-${kCode}" value="${currentBudget}" data-konto="${kCode}" oninput="bhUpdateBudgetMatrixTotals()">
          </div>
        </td>
      </tr>
    `;
  };

  const ertragAccounts = successAccounts.filter(acc => (window.bhGetAccountCategory ? window.bhGetAccountCategory(acc).main : '') === 'Ertrag');
  const aufwandAccounts = successAccounts.filter(acc => (window.bhGetAccountCategory ? window.bhGetAccountCategory(acc).main : '') === 'Aufwand');

  const ertragRowsHtml = ertragAccounts.map(acc => buildRow(acc, 'Ertrag')).join('');
  const aufwandRowsHtml = aufwandAccounts.map(acc => buildRow(acc, 'Aufwand')).join('');

  window._bhmInitialValues = initialValues;

  const filterMode = window._bhmFilterMode || 'all';
  const searchVal = String(window._bhmSearch || '').replace(/"/g, '&quot;');

  bodyEl.innerHTML = `
    <!-- Live-Summenleiste -->
    <div class="row g-3 mb-3">
      <div class="col-md-4">
        <div class="border rounded-3 p-2.5 px-3 bg-white shadow-sm border-start border-success border-4 h-100">
          <div class="small text-muted fw-semibold">Budget Ertrag (${targetYear})</div>
          <div class="fs-5 fw-bold text-success font-monospace" id="bhm-kpi-ertrag">CHF 0.00</div>
          <div class="small text-muted font-monospace" id="bhm-kpi-ertrag-prev">Vorjahr Ist (${prevYear}): CHF 0.00</div>
        </div>
      </div>
      <div class="col-md-4">
        <div class="border rounded-3 p-2.5 px-3 bg-white shadow-sm border-start border-danger border-4 h-100">
          <div class="small text-muted fw-semibold">Budget Aufwand (${targetYear})</div>
          <div class="fs-5 fw-bold text-danger font-monospace" id="bhm-kpi-aufwand">CHF 0.00</div>
          <div class="small text-muted font-monospace" id="bhm-kpi-aufwand-prev">Vorjahr Ist (${prevYear}): CHF 0.00</div>
        </div>
      </div>
      <div class="col-md-4">
        <div class="border rounded-3 p-2.5 px-3 bg-white shadow-sm border-start border-primary border-4 h-100" id="bhm-kpi-result-card">
          <div class="small text-muted fw-semibold" id="bhm-kpi-result-label">Budgetiertes Ergebnis (${targetYear})</div>
          <div class="fs-5 fw-bold text-primary font-monospace" id="bhm-kpi-result">CHF 0.00</div>
          <div class="small text-muted font-monospace" id="bhm-kpi-result-prev">Vorjahr Ist (${prevYear}): CHF 0.00</div>
        </div>
      </div>
    </div>

    <!-- Toolbar mit Suche, Filtern & Schnell-Übernahme -->
    <div class="p-3 bg-light rounded-3 border mb-3">
      <div class="d-flex justify-content-between align-items-center flex-wrap gap-2 mb-2">
        <div class="d-flex align-items-center flex-wrap gap-2">
          <div class="input-group input-group-sm" style="width: 240px;">
            <span class="input-group-text bg-white"><i class="fas fa-search text-muted"></i></span>
            <input type="text" class="form-control" id="bhm-search-input" placeholder="Konto oder Text suchen..." value="${searchVal}" oninput="bhSetBudgetMatrixSearch(this.value)">
          </div>
          <div class="btn-group btn-group-sm" role="group" aria-label="Filter">
            <button type="button" class="btn btn-outline-secondary bhm-filter-btn ${filterMode === 'all' ? 'active' : ''}" data-filter="all" onclick="bhSetBudgetMatrixFilter('all')">Alle</button>
            <button type="button" class="btn btn-outline-secondary bhm-filter-btn ${filterMode === 'nonzero' ? 'active' : ''}" data-filter="nonzero" onclick="bhSetBudgetMatrixFilter('nonzero')">Nur &ne; 0</button>
            <button type="button" class="btn btn-outline-success bhm-filter-btn ${filterMode === 'ertrag' ? 'active' : ''}" data-filter="ertrag" onclick="bhSetBudgetMatrixFilter('ertrag')">Erträge</button>
            <button type="button" class="btn btn-outline-danger bhm-filter-btn ${filterMode === 'aufwand' ? 'active' : ''}" data-filter="aufwand" onclick="bhSetBudgetMatrixFilter('aufwand')">Aufwände</button>
          </div>
        </div>
        <div class="d-flex align-items-center flex-wrap gap-2">
          <button type="button" class="btn btn-sm btn-outline-primary fw-bold shadow-sm" onclick="bhCopyBudgetFromPrevActual()">
            <i class="fas fa-copy me-1"></i> Vorjahres-Ist (${prevYear}) kopieren
          </button>
          <button type="button" class="btn btn-sm btn-outline-secondary fw-bold shadow-sm" onclick="bhCopyBudgetFromPrevBudget()">
            <i class="fas fa-history me-1"></i> Vorjahres-Budget (${prevYear}) kopieren
          </button>
          <div id="bh-budget-matrix-col-toggle" class="d-inline-block"></div>
        </div>
      </div>
      <div class="small text-muted">
        <i class="fas fa-info-circle me-1"></i>Filter blenden Zeilen nur optisch aus – beim Speichern werden immer alle ${successAccounts.length} Erfolgsrechnungskonten für <strong>${targetYear}</strong> übernommen.
      </div>
    </div>

    <!-- Table matrix -->
    <div class="table-responsive" tabindex="0" role="region" aria-label="Budget-Matrix" style="max-height: 460px;">
      <table class="table table-hover align-middle bh-table mb-0 exclude-responsive" id="bh-budget-matrix-table">
        <thead>
          <tr>
            <th data-col-id="konto" class="tk-col-konto" style="width: 80px;">Konto</th>
            <th data-col-id="bezeichnung" class="tk-col-bezeichnung">Bezeichnung / Klasse</th>
            <th data-col-id="prev-actual" class="tk-col-prev-actual text-end" style="width: 150px;">Vorjahres-Ist (${prevYear})</th>
            <th data-col-id="prev-budget" class="tk-col-prev-budget text-end" style="width: 150px;">Vorjahres-Budget (${prevYear})</th>
            <th data-col-id="curr-budget" class="tk-col-curr-budget text-end" style="width: 225px;">Budget (${targetYear})</th>
          </tr>
        </thead>
        <tbody>
          ${ertragAccounts.length > 0 ? `
            <tr class="table-success bhm-group-header" data-group="Ertrag">
              <td colspan="5" class="fw-bold text-success small text-uppercase py-2">
                <i class="fas fa-arrow-trend-up me-1.5"></i>Erträge (Einnahmen) – ${ertragAccounts.length} Konten
              </td>
            </tr>
            ${ertragRowsHtml}
            <tr class="bh-subtotal-row bhm-subtotal-row bg-light" data-group="Ertrag">
              <td colspan="2" class="fw-bold text-success ps-3">Zwischensumme Erträge</td>
              <td class="text-end fw-bold text-muted font-monospace tk-col-prev-actual" id="bhm-subtotal-ertrag-prev-act">CHF 0.00</td>
              <td class="text-end fw-bold text-secondary font-monospace tk-col-prev-budget" id="bhm-subtotal-ertrag-prev-bud">CHF 0.00</td>
              <td class="text-end fw-bold text-success font-monospace tk-col-curr-budget" id="bhm-subtotal-ertrag-curr">CHF 0.00</td>
            </tr>
          ` : ''}
          ${aufwandAccounts.length > 0 ? `
            <tr class="table-danger bhm-group-header" data-group="Aufwand">
              <td colspan="5" class="fw-bold text-danger small text-uppercase py-2">
                <i class="fas fa-arrow-trend-down me-1.5"></i>Aufwände (Kosten) – ${aufwandAccounts.length} Konten
              </td>
            </tr>
            ${aufwandRowsHtml}
            <tr class="bh-subtotal-row bhm-subtotal-row bg-light" data-group="Aufwand">
              <td colspan="2" class="fw-bold text-danger ps-3">Zwischensumme Aufwände</td>
              <td class="text-end fw-bold text-muted font-monospace tk-col-prev-actual" id="bhm-subtotal-aufwand-prev-act">CHF 0.00</td>
              <td class="text-end fw-bold text-secondary font-monospace tk-col-prev-budget" id="bhm-subtotal-aufwand-prev-bud">CHF 0.00</td>
              <td class="text-end fw-bold text-danger font-monospace tk-col-curr-budget" id="bhm-subtotal-aufwand-curr">CHF 0.00</td>
            </tr>
          ` : ''}
          ${successAccounts.length === 0 ? '<tr><td colspan="5" class="text-center text-muted py-4">Keine Erfolgsrechnungskonten gefunden.</td></tr>' : ''}
        </tbody>
      </table>
    </div>
  `;

  window.bhUpdateBudgetMatrixTotals();
  window.bhApplyBudgetMatrixFilter();

  if (window.TableKit && typeof window.TableKit.setupColumnToggle === 'function') {
    setTimeout(() => {
      const toggleContainer = document.getElementById('bh-budget-matrix-col-toggle');
      if (toggleContainer) toggleContainer.innerHTML = '';
      window.TableKit.setupColumnToggle('#bh-budget-matrix-table', {
        container: toggleContainer,
        storageKey: 'tk_cols_bh_budget_matrix'
      });
    }, 50);
  }
};

window.bhUpdateBudgetMatrixTotals = function() {
  const rows = document.querySelectorAll('#bhModalBudgetMatrix tbody tr.bhm-data-row');
  const targetYear = Number(window._bhmTargetYear || window._bhYear || new Date().getFullYear());
  const prevYear = targetYear - 1;

  let ertragPrevAct = 0, ertragPrevBud = 0, ertragCurr = 0;
  let aufwandPrevAct = 0, aufwandPrevBud = 0, aufwandCurr = 0;

  rows.forEach(tr => {
    const cat = tr.getAttribute('data-cat');
    const prevAct = Number(tr.getAttribute('data-prev-actual') || 0);
    const prevBud = Number(tr.getAttribute('data-prev-budget') || 0);
    const inp = tr.querySelector('.bhm-budget-input');
    const currVal = inp ? Number(inp.value || 0) : 0;

    if (cat === 'Ertrag') {
      ertragPrevAct += prevAct;
      ertragPrevBud += prevBud;
      ertragCurr += currVal;
    } else if (cat === 'Aufwand') {
      aufwandPrevAct += prevAct;
      aufwandPrevBud += prevBud;
      aufwandCurr += currVal;
    }
  });

  const resultCurr = ertragCurr - aufwandCurr;
  const resultPrevAct = ertragPrevAct - aufwandPrevAct;

  const setText = (id, text) => {
    const el = document.getElementById(id);
    if (el) el.textContent = text;
  };

  setText('bhm-subtotal-ertrag-prev-act', window.fmtChf(ertragPrevAct));
  setText('bhm-subtotal-ertrag-prev-bud', window.fmtChf(ertragPrevBud));
  setText('bhm-subtotal-ertrag-curr', window.fmtChf(ertragCurr));

  setText('bhm-subtotal-aufwand-prev-act', window.fmtChf(aufwandPrevAct));
  setText('bhm-subtotal-aufwand-prev-bud', window.fmtChf(aufwandPrevBud));
  setText('bhm-subtotal-aufwand-curr', window.fmtChf(aufwandCurr));

  setText('bhm-kpi-ertrag', window.fmtChf(ertragCurr));
  setText('bhm-kpi-ertrag-prev', `Vorjahr Ist (${prevYear}): ${window.fmtChf(ertragPrevAct)}`);

  setText('bhm-kpi-aufwand', window.fmtChf(aufwandCurr));
  setText('bhm-kpi-aufwand-prev', `Vorjahr Ist (${prevYear}): ${window.fmtChf(aufwandPrevAct)}`);

  const resEl = document.getElementById('bhm-kpi-result');
  const resCard = document.getElementById('bhm-kpi-result-card');
  const resLabel = document.getElementById('bhm-kpi-result-label');
  if (resEl) {
    resEl.textContent = (resultCurr >= 0 ? '+ ' : '') + window.fmtChf(resultCurr);
    resEl.className = `fs-5 fw-bold font-monospace ${resultCurr >= 0 ? 'text-success' : 'text-danger'}`;
  }
  if (resCard) {
    resCard.className = `border rounded-3 p-2.5 px-3 bg-white shadow-sm border-start border-4 h-100 ${resultCurr >= 0 ? 'border-success' : 'border-danger'}`;
  }
  if (resLabel) {
    resLabel.textContent = resultCurr >= 0
      ? `Budgetierter Gewinn (${targetYear})`
      : `Budgetierter Verlust (${targetYear})`;
  }
  setText('bhm-kpi-result-prev', `Vorjahr Ist (${prevYear}): ${resultPrevAct >= 0 ? '+ ' : ''}${window.fmtChf(resultPrevAct)}`);
};

window.bhSetBudgetMatrixFilter = function(mode) {
  window._bhmFilterMode = mode || 'all';
  document.querySelectorAll('#bhModalBudgetMatrix .bhm-filter-btn').forEach(btn => {
    btn.classList.toggle('active', btn.getAttribute('data-filter') === window._bhmFilterMode);
  });
  window.bhApplyBudgetMatrixFilter();
};

window.bhSetBudgetMatrixSearch = function(query) {
  window._bhmSearch = String(query || '');
  window.bhApplyBudgetMatrixFilter();
};

window.bhApplyBudgetMatrixFilter = function() {
  const rows = document.querySelectorAll('#bhModalBudgetMatrix tbody tr.bhm-data-row');
  const mode = window._bhmFilterMode || 'all';
  const q = String(window._bhmSearch || '').toLowerCase().trim();

  let totalCount = 0;
  let visibleCount = 0;
  const visiblePerGroup = { Ertrag: 0, Aufwand: 0 };

  rows.forEach(tr => {
    totalCount++;
    const cat = tr.getAttribute('data-cat');
    const searchStr = tr.getAttribute('data-search') || '';
    const prevAct = Number(tr.getAttribute('data-prev-actual') || 0);
    const prevBud = Number(tr.getAttribute('data-prev-budget') || 0);
    const inp = tr.querySelector('.bhm-budget-input');
    const currVal = inp ? Number(inp.value || 0) : 0;

    let visible = true;
    if (mode === 'ertrag' && cat !== 'Ertrag') visible = false;
    else if (mode === 'aufwand' && cat !== 'Aufwand') visible = false;
    else if (mode === 'nonzero' && prevAct === 0 && prevBud === 0 && currVal === 0) visible = false;

    if (visible && q && !searchStr.includes(q)) visible = false;

    tr.classList.toggle('d-none', !visible);
    if (visible) {
      visibleCount++;
      if (visiblePerGroup[cat] !== undefined) visiblePerGroup[cat]++;
    }
  });

  ['Ertrag', 'Aufwand'].forEach(grp => {
    const showGroup = visiblePerGroup[grp] > 0;
    document.querySelectorAll(`#bhModalBudgetMatrix tbody tr[data-group="${grp}"]`).forEach(el => {
      el.classList.toggle('d-none', !showGroup);
    });
  });

  const visLabel = document.getElementById('bhm-visible-count');
  if (visLabel) {
    visLabel.textContent = visibleCount === totalCount
      ? `${totalCount} Konten`
      : `${visibleCount} von ${totalCount} sichtbar`;
  }
};

// Übernimmt Vorjahres-Ist für eine einzelne Zeile
window.bhCopySingleBudgetFromPrevActual = function(kCode) {
  const tr = document.querySelector(`#bhModalBudgetMatrix tbody tr.bhm-data-row[data-konto="${kCode}"]`);
  if (!tr) return;
  const prevAct = tr.getAttribute('data-prev-actual') || 0;
  const inp = tr.querySelector('.bhm-budget-input');
  if (inp) inp.value = prevAct;
  window.bhUpdateBudgetMatrixTotals();
};

// Übernimmt Vorjahres-Ist für alle Eingabefelder
window.bhCopyBudgetFromPrevActual = function() {
  const rows = document.querySelectorAll('#bhModalBudgetMatrix tbody tr.bhm-data-row');
  rows.forEach(tr => {
    const prevAct = tr.getAttribute('data-prev-actual') || 0;
    const input = tr.querySelector('.bhm-budget-input');
    if (input) input.value = prevAct;
  });
  window.bhUpdateBudgetMatrixTotals();
  window.bhApplyBudgetMatrixFilter();
  if (typeof showToast === 'function') showToast("📋 Vorjahres-Ist in alle Budgetfelder übernommen!", "info");
};

// Übernimmt Vorjahres-Budget für alle Eingabefelder
window.bhCopyBudgetFromPrevBudget = function() {
  const rows = document.querySelectorAll('#bhModalBudgetMatrix tbody tr.bhm-data-row');
  rows.forEach(tr => {
    const prevBud = tr.getAttribute('data-prev-budget') || 0;
    const input = tr.querySelector('.bhm-budget-input');
    if (input) input.value = prevBud;
  });
  window.bhUpdateBudgetMatrixTotals();
  window.bhApplyBudgetMatrixFilter();
  if (typeof showToast === 'function') showToast("📋 Vorjahres-Budget in alle Budgetfelder übernommen!", "info");
};

// Speichert alle Budgetwerte im Backend (inkl. ausgeblendeter Zeilen)
window.bhSaveAllBudgets = async function() {
  if (!window.bhCanWrite || !window.bhCanWrite()) {
    if (window.bhAlert) await window.bhAlert('Keine Berechtigung', 'Du hast keine Berechtigung zum Speichern des Budgets.', 'warning');
    return;
  }

  const runSave = async () => {
    const inputs = document.querySelectorAll('#bhModalBudgetMatrix .bhm-budget-input');
    const targetYear = parseInt(window._bhmTargetYear || window._bhYear || new Date().getFullYear(), 10);
    const records = [];
    const newInitial = {};
    inputs.forEach(inp => {
      const kCode = inp.getAttribute('data-konto');
      const val = Number(inp.value || 0);
      newInitial[kCode] = String(val);
      records.push({
        konto: kCode,
        jahr: targetYear,
        betrag: val,
        updated_at: new Date().toISOString()
      });
    });

    const sb = window.getBuchhaltungSupabaseClient ? window.getBuchhaltungSupabaseClient() : null;
    if (!sb) {
      throw new Error('Keine Datenbankverbindung verfügbar.');
    }

    const { error: sbErr } = await sb.from('accounting_budgets').upsert(records, { onConflict: 'konto,jahr' });
    if (sbErr) {
      throw new Error(sbErr.message || 'Fehler beim Speichern des Budgets in Supabase.');
    }

    window._bhmInitialValues = newInitial;
    const successCount = records.length;
    if (typeof showToast === 'function') {
      showToast(`🎉 Budget ${targetYear} für ${successCount} Konten erfolgreich gespeichert!`, 'success');
    } else if (window.bhAlert) {
      await window.bhAlert('Gespeichert', `🎉 Budget ${targetYear} für ${successCount} Konten erfolgreich gespeichert!`, 'info');
    }

    const modalEl = document.getElementById('bhModalBudgetMatrix');
    if (modalEl) {
      const modal = bootstrap.Modal.getInstance(modalEl);
      if (modal) modal.hide();
    }

    await loadBuchhaltungData(true, true);
  };

  try {
    if (window.UIButtonKit && typeof window.UIButtonKit.withLoading === 'function') {
      await window.UIButtonKit.withLoading('#bhm-save-btn', runSave);
    } else {
      await runSave();
    }
  } catch (err) {
    if (window.bhAlert) {
      await window.bhAlert('Fehler', 'Fehler beim Speichern des Budgets: ' + err.message, 'danger');
    }
  }
};

// =====================================================================
// MODAL: ZAHLUNGSAUFTRÄGE & SAMMEL-PAIN.001 VERWALTUNG
// =====================================================================
window._bhPayOrdersFilter = window._bhPayOrdersFilter || 'all';

window.bhOpenPaymentOrdersModal = async function() {
  let modalEl = document.getElementById('bhModalPaymentOrders');
  if (!modalEl) {
    modalEl = document.createElement('div');
    modalEl.id = 'bhModalPaymentOrders';
    modalEl.className = 'modal fade';
    modalEl.tabIndex = -1;
    modalEl.setAttribute('aria-hidden', 'true');
    document.body.appendChild(modalEl);
  }

  // Aktuelle Zahlungsaufträge aus Supabase frisch nachladen
  const supa = (typeof getBuchhaltungSupabaseClient === 'function') ? getBuchhaltungSupabaseClient() : window.supabaseClient;
  if (supa) {
    try {
      const { data, error } = await supa.from('accounting_payment_orders').select('*').order('created_at', { ascending: false });
      if (error) {
        if (typeof showError === 'function') showError('Zahlungsaufträge konnten nicht geladen werden: ' + error.message);
      } else if (Array.isArray(data)) {
        window._bhPaymentOrders = data;
      }
    } catch (err) {
      if (typeof showError === 'function') showError('Fehler beim Laden der Zahlungsaufträge: ' + err.message);
    }
  }

  window.bhRenderPaymentOrdersModalContent();
  const bsModal = new bootstrap.Modal(modalEl);
  bsModal.show();
};

window.bhSetPaymentOrdersFilter = function(filter) {
  window._bhPayOrdersFilter = filter;
  window.bhRenderPaymentOrdersModalContent();
};

window.bhRenderPaymentOrdersModalContent = function() {
  const modalEl = document.getElementById('bhModalPaymentOrders');
  if (!modalEl) return;

  const orders = window._bhPaymentOrders || [];
  const filter = window._bhPayOrdersFilter || 'all';
  const canEdit = window.bhCanWrite ? window.bhCanWrite() : false;
  const esc = window.bhEscHtml || (s => String(s ?? ''));
  const escJs = window.bhEscJs || (s => String(s ?? '').replace(/['"\\]/g, ''));
  const fmtDate = window.bhFmtDate || (d => String(d || ''));
  const fmtIban = (window.UIFormatKit && typeof window.UIFormatKit.formatIban === 'function')
    ? (v => window.UIFormatKit.formatIban(v))
    : (v => String(v || ''));

  const pendentCount = orders.filter(o => o.status === 'pendent').length;
  const exportedCount = orders.filter(o => o.status === 'exportiert').length;
  const executedCount = orders.filter(o => o.status === 'ausgefuehrt').length;
  const cancelledCount = orders.filter(o => o.status === 'storniert').length;

  let filtered = orders;
  if (filter === 'pendent') filtered = orders.filter(o => o.status === 'pendent');
  else if (filter === 'exportiert') filtered = orders.filter(o => o.status === 'exportiert');
  else if (filter === 'ausgefuehrt') filtered = orders.filter(o => o.status === 'ausgefuehrt');
  else if (filter === 'storniert') filtered = orders.filter(o => o.status === 'storniert');

  modalEl.innerHTML = `
    <div class="modal-dialog modal-dialog-centered modal-xl modal-dialog-scrollable" style="max-width: 1200px;">
      <div class="modal-content border-0 rounded-4 shadow">
        <div class="modal-header bg-primary text-white border-0 py-3 rounded-top-4">
          <div class="d-flex align-items-center gap-2">
            <i class="fas fa-file-export fa-lg"></i>
            <div>
              <h5 class="modal-title fw-bold mb-0">Zahlungsaufträge & ISO 20022 XML (pain.001)</h5>
              <div class="small text-white-50">Erfasste Vergütungen vor der Bank-Ausführung und CAMT-Verbuchung</div>
            </div>
          </div>
          <button type="button" class="btn-close btn-close-white" data-bs-dismiss="modal" aria-label="Schliessen"></button>
        </div>

        <div class="modal-body p-4 bg-light">
          <!-- Toolbar & Filter -->
          <div class="card p-3 mb-3 border-0 shadow-sm rounded-3 bg-white">
            <div class="d-flex justify-content-between align-items-center flex-wrap gap-2">
              <div class="btn-group btn-group-sm bh-po-filter-group" role="group" aria-label="Zahlungsaufträge filtern">
                <button type="button" class="btn ${filter === 'all' ? 'btn-primary fw-bold' : 'btn-outline-secondary'}" onclick="bhSetPaymentOrdersFilter('all')">
                  Alle (${orders.length})
                </button>
                <button type="button" class="btn ${filter === 'pendent' ? 'btn-warning fw-bold' : 'btn-outline-secondary'}" onclick="bhSetPaymentOrdersFilter('pendent')">
                  Pendent (${pendentCount})
                </button>
                <button type="button" class="btn ${filter === 'exportiert' ? 'btn-info text-white fw-bold' : 'btn-outline-secondary'}" onclick="bhSetPaymentOrdersFilter('exportiert')">
                  Exportiert (${exportedCount})
                </button>
                <button type="button" class="btn ${filter === 'ausgefuehrt' ? 'btn-success fw-bold' : 'btn-outline-secondary'}" onclick="bhSetPaymentOrdersFilter('ausgefuehrt')">
                  Ausgeführt (${executedCount})
                </button>
                <button type="button" class="btn ${filter === 'storniert' ? 'btn-secondary fw-bold' : 'btn-outline-secondary'}" onclick="bhSetPaymentOrdersFilter('storniert')">
                  Storniert (${cancelledCount})
                </button>
              </div>

              ${canEdit ? `
              <div class="d-flex align-items-center gap-2 flex-wrap">
                <button type="button" class="btn btn-sm btn-outline-warning text-dark fw-bold shadow-sm" onclick="if (typeof jmOpenGruppengewinneModal === 'function') jmOpenGruppengewinneModal();" title="Gruppengewinne (Konto 1301) verwalten & abrechnen">
                  <i class="fas fa-trophy me-1 text-warning"></i>Gruppengewinne (1301)
                </button>
                <button type="button" class="btn btn-sm btn-success fw-bold shadow-sm" id="bh-po-batch-export-btn" onclick="bhExportSelectedPaymentOrders()" disabled>
                  <i class="fas fa-file-code me-1.5"></i>Sammel-pain.001 exportieren (<span id="bh-po-selected-count">0</span>)
                </button>
                <button type="button" class="btn btn-sm btn-outline-primary fw-bold shadow-sm" onclick="bhOpenEntryModal(null)">
                  <i class="fas fa-plus me-1"></i>Neuer Zahlungsauftrag
                </button>
              </div>
              ` : ''}
            </div>
          </div>

          <!-- Tabelle -->
          <div class="card border-0 shadow-sm rounded-3 bg-white overflow-hidden">
            <div class="table-responsive" tabindex="0" role="region" aria-label="Zahlungsaufträge" style="max-height: 520px;">
              <table class="table table-hover align-middle mb-0 exclude-responsive" id="bh-po-table" style="font-size: 13.5px;">
                <thead class="table-light sticky-top">
                  <tr>
                    <th style="width: 40px;" class="text-center">
                      ${canEdit ? `<input type="checkbox" class="form-check-input" id="bh-po-select-all" onchange="bhToggleAllPaymentOrders(this.checked)" title="Alle offenen selektieren">` : ''}
                    </th>
                    <th style="width: 130px;">Auftrags-Nr.</th>
                    <th style="width: 100px;">Datum</th>
                    <th>Empfänger / Begünstigter</th>
                    <th style="width: 220px;">IBAN</th>
                    <th style="width: 120px;" class="text-end">Betrag (CHF)</th>
                    <th style="width: 100px;">Konto</th>
                    <th>Zweck</th>
                    <th style="width: 110px;" class="text-center">Status</th>
                    <th style="width: 120px;" class="text-center">Aktionen</th>
                  </tr>
                </thead>
                <tbody>
                  ${filtered.length === 0 ? `
                    <tr>
                      <td colspan="10" class="text-center py-5 text-muted">
                        <i class="fas fa-inbox fa-3x mb-2 opacity-50"></i>
                        <div>Keine Zahlungsaufträge für diesen Filter vorhanden.</div>
                      </td>
                    </tr>
                  ` : filtered.map(o => {
                    const isSelectable = canEdit && (o.status === 'pendent' || o.status === 'exportiert');
                    const statusBadge = (o.status === 'pendent') 
                      ? '<span class="badge bg-warning text-dark"><i class="fas fa-clock me-1"></i>Pendent</span>'
                      : (o.status === 'exportiert')
                        ? '<span class="badge bg-info text-white"><i class="fas fa-file-export me-1"></i>Exportiert</span>'
                        : (o.status === 'ausgefuehrt')
                          ? '<span class="badge bg-success"><i class="fas fa-check-circle me-1"></i>Ausgeführt</span>'
                          : '<span class="badge bg-secondary">Storniert</span>';
                    const idHtml = esc(o.id);
                    const idJs = escJs(o.id);

                    const posArr = Array.isArray(o.positions) ? o.positions : [];
                    const kontoSollLabel = posArr.length > 1 ? `Split (${posArr.length})` : (o.konto_soll || '');
                    const kontoHabenLabel = o.konto_haben || '1020';

                    return `
                      <tr id="bh-po-row-${idHtml}" class="${o.status === 'storniert' ? 'table-light text-muted' : ''}">
                        <td class="text-center">
                          ${canEdit ? `<input type="checkbox" class="form-check-input bh-po-row-cb" data-order-id="${idHtml}" ${isSelectable ? '' : 'disabled'} onchange="bhUpdatePaymentOrdersBatchSelection()">` : ''}
                        </td>
                        <td>
                          <span class="font-monospace fw-bold text-primary">${esc(o.order_nr)}</span>
                          ${o.source_invoice_id ? `<div class="small text-muted font-monospace" style="font-size:10px;">${esc(o.source_invoice_id)}</div>` : ''}
                        </td>
                        <td class="text-muted small">${esc(fmtDate(o.datum || ''))}</td>
                        <td>
                          <div class="fw-bold">${esc(o.recipient_name || '')}</div>
                          ${o.member_pn ? `<span class="badge bg-light text-muted border small">Nr. ${esc(o.member_pn)}</span>` : ''}
                        </td>
                        <td>
                          <span class="font-monospace small text-dark">${esc(fmtIban(o.recipient_iban || ''))}</span>
                        </td>
                        <td class="text-end fw-bold text-primary font-monospace">
                          ${typeof fmtChf === 'function' ? fmtChf(o.betrag) : 'CHF ' + Number(o.betrag).toFixed(2)}
                        </td>
                        <td>
                          <span class="badge bg-light text-dark border font-monospace" title="Gegenkonto (Soll)">${esc(kontoSollLabel)}</span>
                          <span class="badge bg-primary-subtle text-primary border border-primary-subtle font-monospace ms-1" title="Ausgangs-Bankkonto (Haben)">${esc(kontoHabenLabel)}</span>
                        </td>
                        <td class="small text-truncate" style="max-width: 220px;" title="${esc(o.beschreibung || '')}">
                          ${esc(o.beschreibung || '')}
                          ${o.cancel_reason ? `<div class="text-danger small" style="font-size:10px;"><i class="fas fa-ban me-1"></i>${esc(o.cancel_reason)}</div>` : ''}
                        </td>
                        <td class="text-center">${statusBadge}</td>
                        <td class="text-center">
                          <div class="btn-group btn-group-sm">
                            <button type="button" class="btn btn-light border py-0.5 px-1.5" onclick="bhPrintPaymentOrder('${idJs}')" title="Auszahlungsbeleg drucken">
                              <i class="fas fa-print text-primary"></i>
                            </button>
                            ${canEdit && o.status !== 'storniert' ? `
                              <button type="button" class="btn btn-light border py-0.5 px-1.5" onclick="bhDownloadSinglePaymentOrderXml('${idJs}')" title="Einzel-pain.001 XML herunterladen">
                                <i class="fas fa-file-code text-success"></i>
                              </button>
                              ${o.status === 'ausgefuehrt' ? `
                                <button type="button" class="btn btn-light border py-0.5 px-1.5" onclick="bhReverseExecutedPaymentOrder('${idJs}')" title="Ausgeführten Auftrag per Gegenbuchung stornieren (STO-)">
                                  <i class="fas fa-undo-alt text-danger"></i>
                                </button>
                              ` : `
                                <button type="button" class="btn btn-light border py-0.5 px-1.5" onclick="bhCancelOpenPaymentOrder('${idJs}')" title="Offenen Zahlungsauftrag stornieren">
                                  <i class="fas fa-ban text-warning"></i>
                                </button>
                              `}
                            ` : ''}
                          </div>
                        </td>
                      </tr>
                    `;
                  }).join('')}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        <div class="modal-footer bg-white border-0 py-2.5">
          <button type="button" class="btn btn-secondary px-4 fw-semibold" data-bs-dismiss="modal">Schliessen</button>
        </div>
      </div>
    </div>
  `;
};

window.bhToggleAllPaymentOrders = function(check) {
  document.querySelectorAll('.bh-po-row-cb:not(:disabled)').forEach(cb => {
    cb.checked = check;
  });
  window.bhUpdatePaymentOrdersBatchSelection();
};

window.bhUpdatePaymentOrdersBatchSelection = function() {
  const selectedCbs = Array.from(document.querySelectorAll('.bh-po-row-cb:checked'));
  const count = selectedCbs.length;
  const btn = document.getElementById('bh-po-batch-export-btn');
  const countSpan = document.getElementById('bh-po-selected-count');

  if (countSpan) countSpan.innerText = count;
  if (btn) {
    btn.disabled = (count === 0);
  }
};

window.bhExportSelectedPaymentOrders = async function() {
  if (!window.bhCanWrite || !window.bhCanWrite()) {
    if (window.bhAlert) await window.bhAlert('Keine Berechtigung', 'Du hast keine Berechtigung zum Exportieren von Zahlungsaufträgen.', 'warning');
    return;
  }

  const selectedCbs = Array.from(document.querySelectorAll('.bh-po-row-cb:checked'));
  const selectedIds = selectedCbs.map(cb => cb.getAttribute('data-order-id'));
  const orders = (window._bhPaymentOrders || []).filter(o => selectedIds.includes(String(o.id)));

  if (orders.length === 0) {
    if (window.bhAlert) await window.bhAlert('Auswahl fehlt', 'Bitte wähle mindestens einen Zahlungsauftrag aus.', 'warning');
    return;
  }

  const runExport = async () => {
    const ok = await window.bhDownloadPain001BatchXml(orders);
    if (ok) {
      window.bhRenderPaymentOrdersModalContent();
    }
  };

  if (window.UIButtonKit && typeof window.UIButtonKit.withLoading === 'function') {
    await window.UIButtonKit.withLoading('#bh-po-batch-export-btn', runExport);
  } else {
    await runExport();
  }
};

window.bhDownloadSinglePaymentOrderXml = async function(orderId) {
  if (!window.bhCanWrite || !window.bhCanWrite()) {
    if (window.bhAlert) await window.bhAlert('Keine Berechtigung', 'Du hast keine Berechtigung zum Exportieren von Zahlungsaufträgen.', 'warning');
    return;
  }
  const order = (window._bhPaymentOrders || []).find(o => String(o.id) === String(orderId));
  if (!order) return;
  const ok = await window.bhDownloadPain001BatchXml([order]);
  if (ok) {
    window.bhRenderPaymentOrdersModalContent();
  }
};

window.bhPrintPaymentOrder = function(orderId) {
  const order = (window._bhPaymentOrders || []).find(o => String(o.id) === String(orderId));
  if (!order) return;

  const recipientData = {
    name: order.recipient_name,
    iban: order.recipient_iban,
    street: order.recipient_street,
    zip: order.recipient_zip,
    city: order.recipient_city,
    personNumber: order.member_pn
  };

  const dummyEntry = {
    beleg_nr: order.order_nr,
    datum: order.datum,
    beschreibung: order.beschreibung,
    betrag: order.betrag,
    konto_soll: order.konto_soll,
    konto_haben: order.konto_haben || '1020'
  };

  bhPrintJournalBeleg([dummyEntry], order.beschreibung, recipientData);
};

window.bhResetModulesForCancelledPaymentOrder = async function(supa, order) {
  const warnings = [];
  if (!supa || !order) return warnings;
  const nowIso = new Date().toISOString();

  // 1. Verknüpfte Rechnung zurücksetzen
  if (order.source_invoice_id) {
    try {
      const { data: invRow, error: invSelErr } = await supa
        .from('invoices')
        .select('id, total_amount')
        .eq('id', order.source_invoice_id)
        .maybeSingle();
      if (invSelErr) throw invSelErr;
      if (invRow) {
        const { error: invUpErr } = await supa
          .from('invoices')
          .update({
            status: 'offen',
            open_amount: Number(invRow.total_amount || 0),
            payment_date: null,
            payment_method: null,
            document_ref: null,
            updated_at: nowIso
          })
          .eq('id', order.source_invoice_id);
        if (invUpErr) throw invUpErr;
        const cachedInv = (window._invoices || []).find(i => String(i.id) === String(order.source_invoice_id));
        if (cachedInv) {
          cachedInv.status = 'offen';
          cachedInv.open_amount = Number(invRow.total_amount || 0);
          cachedInv.payment_date = null;
          cachedInv.payment_method = null;
          cachedInv.document_ref = null;
        }
      }
    } catch (err) {
      warnings.push(`Rechnung ${order.source_invoice_id}: ${err.message || err}`);
    }
  }

  // 2. Verknüpften Jahresbeitrag zurücksetzen
  if (order.source_contribution_id) {
    try {
      const { error: hdrErr } = await supa
        .from('contributions_header')
        .update({
          status: 'offen',
          payment_date: null,
          payment_method: null,
          document_ref: null,
          updated_at: nowIso
        })
        .eq('id', order.source_contribution_id);
      if (hdrErr) throw hdrErr;
      const cachedHdr = (window._jbData || window._jbAllBeitraege || []).find(h => String(h.id) === String(order.source_contribution_id));
      if (cachedHdr) {
        cachedHdr.status = 'offen';
        cachedHdr.payment_date = null;
        cachedHdr.payment_method = null;
        cachedHdr.document_ref = null;
      }
      if (typeof window.jbInvalidateCache === 'function') {
        window.jbInvalidateCache({ refreshInvoices: true });
      }
    } catch (err) {
      warnings.push(`Jahresbeitrag ${order.source_contribution_id}: ${err.message || err}`);
    }
  }

  // 3. Verknüpfte Gruppengewinne freigeben (DB-Trigger synchronisiert group_competitions.status automatisch)
  if (order.id) {
    try {
      const { error: ggErr } = await supa
        .from('group_competition_members')
        .update({
          status: 'offen',
          payment_order_id: null
        })
        .eq('payment_order_id', order.id);
      if (ggErr) throw ggErr;
    } catch (err) {
      warnings.push(`Gruppengewinne: ${err.message || err}`);
    }
  }

  return warnings;
};

window.bhCancelOpenPaymentOrder = async function(orderId, explicitReason = '') {
  if (!window.bhCanWrite || !window.bhCanWrite()) {
    if (window.bhAlert) await window.bhAlert('Keine Berechtigung', 'Du hast keine Berechtigung zum Stornieren von Zahlungsaufträgen.', 'warning');
    return false;
  }

  const order = (window._bhPaymentOrders || []).find(o => String(o.id) === String(orderId));
  if (!order) return false;

  if (order.status === 'ausgefuehrt') {
    if (window.bhAlert) {
      await window.bhAlert(
        'Stornierung mit Gegenbuchung erforderlich',
        `Der Zahlungsauftrag ${order.order_nr} wurde bereits über die Bank ausgeführt und darf nicht gelöscht oder einfach abgebrochen werden. Bitte nutze «Stornieren (Gegenbuchung)».`,
        'warning'
      );
    }
    return false;
  }

  if (order.status === 'storniert') {
    if (window.bhAlert) await window.bhAlert('Bereits storniert', `Der Zahlungsauftrag ${order.order_nr} ist bereits storniert.`, 'info');
    return false;
  }

  let reason = String(explicitReason || '').trim();
  if (!reason) {
    const amtText = typeof window.fmtChf === 'function' ? window.fmtChf(order.betrag) : ('CHF ' + Number(order.betrag || 0).toFixed(2));
    const confirmed = window.bhConfirm
      ? await window.bhConfirm(
          'Zahlungsauftrag stornieren',
          `Möchtest du den offenen Zahlungsauftrag ${order.order_nr} an ${order.recipient_name} über ${amtText} wirklich stornieren? Verknüpfte Gutschriften/Rechnungen werden wieder auf «offen» zurückgesetzt.`,
          { type: 'warning', confirmText: 'Auftrag stornieren', cancelText: 'Abbrechen' }
        )
      : false;
    if (!confirmed) return false;
    reason = 'Vor Ausführung storniert';
  }

  const supa = (typeof getBuchhaltungSupabaseClient === 'function') ? getBuchhaltungSupabaseClient() : window.supabaseClient;
  if (!supa) {
    if (window.bhAlert) await window.bhAlert('Fehler', 'Keine Datenbankverbindung verfügbar.', 'danger');
    return false;
  }

  try {
    const nowIso = new Date().toISOString();
    const { error } = await supa
      .from('accounting_payment_orders')
      .update({
        status: 'storniert',
        cancelled_at: nowIso,
        cancel_reason: reason
      })
      .eq('id', orderId);
    if (error) {
      if (window.bhAlert) await window.bhAlert('Fehler', 'Fehler beim Stornieren des Auftrags: ' + error.message, 'danger');
      return false;
    }

    const warnings = await window.bhResetModulesForCancelledPaymentOrder(supa, order);
    order.status = 'storniert';
    order.cancelled_at = nowIso;
    order.cancel_reason = reason;

    if (typeof showSuccess === 'function') {
      showSuccess(`🚫 Zahlungsauftrag ${order.order_nr} storniert.${warnings.length ? ' Hinweis: ' + warnings.join('; ') : ''}`);
    }
    window.bhRenderPaymentOrdersModalContent();
    return true;
  } catch (err) {
    if (window.bhAlert) await window.bhAlert('Fehler', 'Fehler: ' + err.message, 'danger');
    return false;
  }
};

window.bhReverseExecutedPaymentOrder = async function(orderId, explicitReason = '') {
  if (!window.bhCanWrite || !window.bhCanWrite()) {
    if (window.bhAlert) await window.bhAlert('Keine Berechtigung', 'Du hast keine Berechtigung zum Stornieren von Zahlungsaufträgen.', 'warning');
    return false;
  }

  const order = (window._bhPaymentOrders || []).find(o => String(o.id) === String(orderId));
  if (!order) return false;

  if (order.status !== 'ausgefuehrt') {
    return await window.bhCancelOpenPaymentOrder(orderId, explicitReason);
  }

  const supa = (typeof getBuchhaltungSupabaseClient === 'function') ? getBuchhaltungSupabaseClient() : window.supabaseClient;
  if (!supa) {
    if (window.bhAlert) await window.bhAlert('Fehler', 'Keine Datenbankverbindung verfügbar.', 'danger');
    return false;
  }

  // Zugehörige Original-Journalbuchung(en) ermitteln (inkl. Split-Geschwisterzeilen)
  let originalEntries = [];
  if (order.journal_id) {
    const { data: firstRow, error: firstErr } = await supa
      .from('accounting_journal')
      .select('*')
      .eq('id', Number(order.journal_id))
      .maybeSingle();
    if (firstErr) {
      if (window.bhAlert) await window.bhAlert('Fehler', 'Originalbuchung konnte nicht geladen werden: ' + firstErr.message, 'danger');
      return false;
    }
    if (firstRow) {
      const baseBeleg = window.bhGetSplitBaseBeleg ? window.bhGetSplitBaseBeleg(firstRow.beleg_nr) : String(firstRow.beleg_nr || '').trim();
      const { data: yearRows, error: sibErr } = await supa
        .from('accounting_journal')
        .select('*')
        .eq('jahr', Number(firstRow.jahr))
        .ilike('beleg_nr', `${baseBeleg}%`);
      if (!sibErr && Array.isArray(yearRows)) {
        originalEntries = yearRows.filter(r => {
          const b = window.bhGetSplitBaseBeleg ? window.bhGetSplitBaseBeleg(r.beleg_nr) : String(r.beleg_nr || '').trim();
          return b === baseBeleg;
        });
      }
      if (originalEntries.length === 0) originalEntries = [firstRow];
    }
  }

  if (originalEntries.length === 0) {
    if (window.bhAlert) {
      await window.bhAlert(
        'Originalbuchung nicht gefunden',
        `Für den ausgeführten Zahlungsauftrag ${order.order_nr} wurde keine verknüpfte Journalbuchung (journal_id) gefunden. Bitte prüfe die Buchung manuell im Journal und erfasse eine Gegenbuchung.`,
        'warning'
      );
    }
    return false;
  }

  let reason = String(explicitReason || '').trim();
  if (!reason) {
    const confirmed = window.bhConfirm
      ? await window.bhConfirm(
          'Ausgeführten Zahlungsauftrag stornieren',
          `Für ${order.order_nr} (${order.recipient_name}) werden ${originalEntries.length} Originalbuchung(en) über einen neuen Storno-Beleg (STO-) mit getauschtem Soll/Haben gegengebucht. Die Originalzeilen bleiben revisionssicher im Journal erhalten. Möchtest du fortfahren?`,
          { type: 'danger', confirmText: 'Gegenbuchung erstellen', cancelText: 'Abbrechen' }
        )
      : false;
    if (!confirmed) return false;
    reason = `Storno ausgeführter Zahlungsauftrag ${order.order_nr}`;
  }

  try {
    const todayStr = new Date().toISOString().split('T')[0];
    const nowIso = new Date().toISOString();
    const stornoYear = Number(originalEntries[0].jahr || order.jahr || window._bhYear || new Date().getFullYear());

    const { baseBelegNr, data: reversalRows } = await window.bhInsertJournalWithRetry(supa, {
      year: stornoYear,
      prefix: 'STO-',
      buildRows: (assignedBase) => originalEntries.map((orig, idx) => {
        const suffix = originalEntries.length > 1 ? window.bhFormatSplitSuffix(idx) : '';
        const revSoll = String(orig.konto_haben).trim();
        const revHaben = String(orig.konto_soll).trim();
        return {
          jahr: stornoYear,
          datum: todayStr,
          beleg_nr: `${assignedBase}${suffix}`,
          beschreibung: `Storno ${orig.beleg_nr} (${order.order_nr}): ${orig.beschreibung} – Grund: ${reason}`,
          konto_soll: revSoll,
          konto_haben: revHaben,
          betrag: Math.abs(Number(orig.betrag || 0)),
          typ: 'Storno',
          buchungstyp: (typeof getBuchungstyp === 'function') ? getBuchungstyp(revSoll, revHaben) : 'TRANSIT',
          created_at: nowIso
        };
      })
    });

    const firstReversalId = reversalRows && reversalRows[0]?.id ? Number(reversalRows[0].id) : null;
    const { error: poUpErr } = await supa
      .from('accounting_payment_orders')
      .update({
        status: 'storniert',
        cancelled_at: nowIso,
        cancel_reason: reason,
        reversal_journal_id: firstReversalId
      })
      .eq('id', orderId);
    if (poUpErr) {
      throw new Error(`Gegenbuchung ${baseBelegNr} erstellt, aber Auftragsstatus konnte nicht aktualisiert werden: ${poUpErr.message}`);
    }

    const warnings = await window.bhResetModulesForCancelledPaymentOrder(supa, order);
    order.status = 'storniert';
    order.cancelled_at = nowIso;
    order.cancel_reason = reason;
    order.reversal_journal_id = firstReversalId;

    window._bhJournal = window._bhJournal || [];
    (reversalRows || []).forEach(r => window._bhJournal.push(r));
    if (typeof recalculateLiveAccountBalances === 'function') recalculateLiveAccountBalances();
    if (typeof updateAccountingKPIs === 'function') updateAccountingKPIs();
    if (typeof renderActiveAccountingTab === 'function') renderActiveAccountingTab();

    if (typeof showSuccess === 'function') {
      showSuccess(`↩️ Zahlungsauftrag ${order.order_nr} per Gegenbuchung ${baseBelegNr} (${originalEntries.length} Zeile(n)) storniert.${warnings.length ? ' Hinweis: ' + warnings.join('; ') : ''}`);
    }
    window.bhRenderPaymentOrdersModalContent();
    return { ok: true, stornoBelegNr: baseBelegNr, reversalRows };
  } catch (err) {
    if (window.bhAlert) await window.bhAlert('Fehler bei Stornierung', 'Fehler: ' + (err.message || err), 'danger');
    return false;
  }
};

window.bhDeletePaymentOrder = async function(orderId) {
  if (!window.bhCanWrite || !window.bhCanWrite()) {
    if (window.bhAlert) await window.bhAlert('Keine Berechtigung', 'Du hast keine Berechtigung zum Stornieren von Zahlungsaufträgen.', 'warning');
    return false;
  }

  const order = (window._bhPaymentOrders || []).find(o => String(o.id) === String(orderId));
  if (!order) return false;

  if (order.status === 'ausgefuehrt') {
    if (window.bhAlert) {
      await window.bhAlert(
        'Löschen gesperrt',
        `Der ausgeführte Zahlungsauftrag ${order.order_nr} darf nicht gelöscht werden. Bitte verwende den Stornierungsprozess mit Gegenbuchung (STO-).`,
        'warning'
      );
    }
    return false;
  }

  return await window.bhCancelOpenPaymentOrder(orderId);
};


