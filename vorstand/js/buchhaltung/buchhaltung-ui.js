// =====================================================================
// MODUL: BUCHHALTUNG & KMU-FINANZBERICHTE - UI
// =====================================================================

// Injiziert modulbezogene Responsive-, Touch- und A11y-Styles genau einmal
window.ensureBuchhaltungStylesOnce = function () {
  if (document.getElementById('buchhaltung-responsive-styles')) return;
  const style = document.createElement('style');
  style.id = 'buchhaltung-responsive-styles';
  const modalScope = [
    '#bhModalJournalHelp',
    '#bhModalKonto',
    '#bhModalNewEntry',
    '#bhModalDeleteJournalEntry',
    '#bhModalDeleteSplit',
    '#bhModalSplitGroupEdit',
    '#bhModalBatchDeleteJournal',
    '#bhModalKontoauszug',
    '#bhModalBudgetMatrix',
    '#bhModalPaymentOrders',
    '#bhModalYearClosing',
    '#bhModalRuleEditor',
    '#bhModalManageRules',
    '#bhModalRevisorenbericht',
    '#bhBankSplitModal',
    '#bhModalAssign'
  ];
  const modalBodies = modalScope.map(m => `${m} .modal-body`).join(', ');
  const modalFooters = modalScope.map(m => `${m} .modal-footer`).join(', ');
  const modalDialogs = modalScope.map(m => `${m} .modal-dialog`).join(', ');
  const modalScrollables = modalScope.map(m => `${m} .table-responsive`).join(', ');
  const modalBtns = modalScope.map(m => `${m} .modal-footer .btn`).join(', ');
  const modalCloseBtns = modalScope.map(m => `${m} .btn-close`).join(', ');
  const modalInputs = ['#view-buchhaltung', ...modalScope]
    .map(s => `${s} input:not([type="checkbox"]):not([type="radio"]):not([type="range"]), ${s} select, ${s} textarea`)
    .join(', ');
  const modalReduced = ['#view-buchhaltung', ...modalScope]
    .map(s => `${s}, ${s} *`)
    .join(', ');

  style.textContent = `
    #view-buchhaltung #buchhaltung-container {
      container: bh-workspace / inline-size;
    }

    /* Tabular numerals fuer sauber ausgerichtete Betraege */
    #bh-kpi-aktiven,
    #bh-kpi-passiven,
    #bh-kpi-profit,
    #view-buchhaltung .bh-table td.text-end,
    #bhBankTable td.text-end,
    #bh-kontoauszug-modal-table td.text-end,
    #bh-budget-matrix-table td.text-end,
    #bh-po-table td.text-end,
    #view-buchhaltung .font-monospace {
      font-variant-numeric: tabular-nums;
    }

    /* Desktop-identische Klassen als Ersatz fuer Inline-font-size auf Inputs/Selects */
    #view-buchhaltung .bh-compact-select-11,
    #bhModalNewEntry .bh-compact-select-11 {
      font-size: 11px;
      width: auto;
    }
    #view-buchhaltung .bh-compact-input-12,
    #bhModalAssign .bh-compact-input-12 {
      font-size: 12px;
    }

    /* Tastaturfokus (WCAG 2.2 AA) */
    #view-buchhaltung .bh-tab-btn:focus-visible,
    #view-buchhaltung .bh-sort-header:focus-visible,
    #view-buchhaltung .bh-sort-th:focus-visible,
    #view-buchhaltung .bh-edit-btn:focus-visible,
    #bh-kontoauszug-modal-table th.bh-sort-th:focus-visible,
    #view-buchhaltung .table-responsive[tabindex="0"]:focus-visible,
    ${modalScope.map(m => `${m} .table-responsive[tabindex="0"]:focus-visible`).join(', ')} {
      outline: 2px solid var(--primary, #0f3a5d);
      outline-offset: 2px;
    }

    /* Tabellen-Scroll-Schutz & Mindestbreite gegen Quetschen */
    #bh-manage-rules-table {
      min-width: 920px;
    }
    #view-buchhaltung .table-responsive,
    ${modalScrollables} {
      overscroll-behavior-x: contain;
    }

    /* WCAG 2.2 AA Mindestgroesse fuer kompakte Icon-Buttons (alle Pointer, Desktop unveraendert schlank) */
    #view-buchhaltung .bh-edit-btn,
    #bhModalKontoauszug .bh-ka-expand-btn {
      min-width: 28px;
      min-height: 28px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      padding: 2px 6px;
    }

    /* Bank-Kontoblatt: Drilldown-Zeilen & CAMT-Auszugssalden */
    #bhModalKontoauszug .bh-ka-stmt-ok td {
      background-color: #eef9f2;
      border-top: 1px solid #b7e4c7;
      border-bottom: 1px solid #b7e4c7;
      color: #0f5132;
    }
    #bhModalKontoauszug .bh-ka-stmt-diff td {
      background-color: #fdf1f2;
      border-top: 1px solid #f5c2c7;
      border-bottom: 1px solid #f5c2c7;
      color: #842029;
    }
    #bhModalKontoauszug .bh-ka-detail-row > td {
      background-color: #f8fafc;
    }
    #bhModalKontoauszug #bh-kontoauszug-modal-table {
      min-width: 1220px;
    }
    #bhModalKontoauszug .bh-ka-subgrid {
      display: grid;
      grid-template-columns: 155px minmax(220px, 1fr) 220px 115px 115px;
      gap: 0;
      min-width: 825px;
    }
    #bhModalKontoauszug .bh-ka-subhead,
    #bhModalKontoauszug .bh-ka-subrow {
      display: contents;
    }
    #bhModalKontoauszug .bh-ka-subhead > div,
    #bhModalKontoauszug .bh-ka-subrow > div {
      padding: 0.3rem 0.5rem;
      font-variant-numeric: tabular-nums;
      border-bottom: 1px solid #e9ecef;
      display: flex;
      align-items: center;
    }
    #bhModalKontoauszug .bh-ka-subhead > div.text-end,
    #bhModalKontoauszug .bh-ka-subrow > div.text-end {
      justify-content: flex-end;
    }
    #bhModalKontoauszug .bh-ka-expand-btn:focus-visible {
      outline: 2px solid var(--primary, #0f3a5d);
      outline-offset: 2px;
    }

    /* Container-Query unterhalb 1200 px Desktop (1200 - 260 Sidebar ≈ 892 px) */
    @container bh-workspace (inline-size < 840px) {
      #bh-tabs {
        display: flex;
        flex-wrap: nowrap;
        overflow-x: auto;
        max-width: 100%;
        scrollbar-width: thin;
        scroll-padding-inline: 12px;
        padding-bottom: 4px;
      }
      #bh-tabs .bh-tab-btn {
        flex: 0 0 auto;
        white-space: nowrap;
      }
      .bh-toolbar-actions {
        width: 100%;
      }
      #view-buchhaltung .bh-export-view-group {
        flex-wrap: wrap;
      }
      #view-buchhaltung .bh-export-view-group > .btn {
        flex: 1 1 45%;
      }
      #bh-journal-table {
        min-width: 880px;
      }
      #bh-konten-table {
        min-width: 780px;
      }
      #bhBankTable {
        min-width: 960px;
      }
    }

    @media (max-width: 991.98px) {
      #bh-ks-table {
        min-width: 740px;
      }
      #bh-split-table {
        min-width: 860px;
      }
      #bh-po-table {
        min-width: 900px;
      }
      #bh-budget-matrix-table {
        min-width: 720px;
      }
      #bh-kontoauszug-modal-table {
        min-width: 1120px;
      }
    }

    @media (max-width: 767.98px) {
      #view-buchhaltung .bh-export-view-group {
        display: flex;
        flex-direction: column;
        width: 100%;
      }
      #view-buchhaltung .bh-export-view-group > .btn {
        border-radius: 6px !important;
        width: 100%;
        text-align: left;
      }
      #bhModalPaymentOrders .bh-po-filter-group {
        display: flex;
        flex-wrap: wrap;
        gap: 4px;
      }
      #bhModalPaymentOrders .bh-po-filter-group > .btn {
        border-radius: 6px !important;
      }
      ${modalDialogs} {
        margin: 0.5rem auto;
        max-height: calc(100dvh - 1rem);
        min-height: 0;
        align-items: flex-start;
      }
      ${modalBodies} {
        scroll-padding-bottom: max(24px, env(safe-area-inset-bottom));
        overscroll-behavior-y: contain;
      }
      ${modalFooters} {
        flex-wrap: wrap;
        gap: 8px;
        padding-bottom: max(0.75rem, env(safe-area-inset-bottom));
      }
    }

    @media (max-width: 575.98px) {
      #view-buchhaltung .bh-chart-box {
        height: 240px !important;
      }
    }

    /* Projekt-Touch-Standard (44x44 px & 16 px Auto-Zoom-Schutz) strikt unter pointer: coarse */
    @media (pointer: coarse) {
      #view-buchhaltung .bh-tab-btn,
      #view-buchhaltung .btn,
      #view-buchhaltung .btn-sm,
      #view-buchhaltung .btn-xs,
      #view-buchhaltung .bh-toolbar-actions .btn,
      #view-buchhaltung .bh-toolbar-actions .form-select,
      #view-buchhaltung .bh-export-view-group .btn,
      #bhModalNewEntry .btn,
      #bhModalNewEntry .form-control,
      #bhModalNewEntry .form-select,
      #bhModalPaymentOrders .btn,
      ${modalBtns} {
        min-height: 44px;
      }
      #view-buchhaltung .bh-edit-btn,
      #bhModalPaymentOrders .btn-group .btn,
      #bhModalKontoauszug .bh-ka-expand-btn,
      ${modalCloseBtns} {
        min-width: 44px;
        min-height: 44px;
      }
      #bhModalKontoauszug .form-check-label {
        display: inline-flex;
        align-items: center;
        min-height: 44px;
      }
      ${modalInputs} {
        font-size: max(16px, 1rem) !important;
      }
    }

    @media (hover: hover) and (pointer: fine) {
      #view-buchhaltung .bh-sort-header:hover,
      #view-buchhaltung .bh-sort-th:hover,
      #bh-kontoauszug-modal-table th.bh-sort-th:hover {
        background-color: rgba(15, 58, 93, 0.06);
      }
      #view-buchhaltung .bh-edit-btn:hover {
        background-color: rgba(15, 58, 93, 0.08);
      }
    }

    @media (prefers-reduced-motion: reduce) {
      ${modalReduced} {
        transition-duration: 0.01ms !important;
        animation-duration: 0.01ms !important;
      }
    }
  `;
  document.head.appendChild(style);
};

// Globaler Hook für Navigation (wird aus main.js aufgerufen)
window.renderBuchhaltung = function () {
  window.ensureBuchhaltungStylesOnce();
  const container = document.getElementById('buchhaltung-container');
  if (!container) return;

  // Grundgerüst zeichnen
  container.innerHTML = `
    <!-- KPI Header -->
    <div class="row g-3 mb-4" id="bh-kpi-container">
      <div class="col-md-4">
        <div class="bh-metric-card info shadow-sm">
          <div class="small text-muted fw-semibold">Bilanzsumme (Aktiven)</div>
          <h2 class="fw-bold mt-1 mb-0 text-dark" id="bh-kpi-aktiven">CHF 0.00</h2>
        </div>
      </div>
      <div class="col-md-4">
        <div class="bh-metric-card shadow-sm">
          <div class="small text-muted fw-semibold">Verbindlichkeiten & Eigenkapital</div>
          <h2 class="fw-bold mt-1 mb-0 text-dark" id="bh-kpi-passiven">CHF 0.00</h2>
        </div>
      </div>
      <div class="col-md-4">
        <div class="bh-metric-card success shadow-sm" id="bh-kpi-profit-card">
          <div class="small text-muted fw-semibold" id="bh-kpi-profit-label">Netto-Gewinn (${window._bhYear})</div>
          <h2 class="fw-bold mt-1 mb-0 text-success" id="bh-kpi-profit">CHF 0.00</h2>
        </div>
      </div>
    </div>
    
    <!-- Tab Navigation -->
    <div class="d-flex border-bottom mb-4 align-items-center justify-content-between flex-wrap" style="gap: 10px;">
      <div class="d-flex" id="bh-tabs" role="tablist" aria-label="Buchhaltungs-Bereiche" style="gap: 5px;" onkeydown="bhHandleTabsKeydown(event)">
        <button type="button" class="bh-tab-btn ${window._bhActiveTab === 'berichte' ? 'active' : ''}" role="tab" data-bh-tab="berichte" aria-selected="${window._bhActiveTab === 'berichte' ? 'true' : 'false'}" tabindex="${window._bhActiveTab === 'berichte' ? '0' : '-1'}" onclick="bhSwitchTab('berichte')">
          <i class="fas fa-file-invoice-dollar me-1.5"></i> KMU-Finanzberichte
        </button>
        <button type="button" class="bh-tab-btn ${window._bhActiveTab === 'journal' ? 'active' : ''}" role="tab" data-bh-tab="journal" aria-selected="${window._bhActiveTab === 'journal' ? 'true' : 'false'}" tabindex="${window._bhActiveTab === 'journal' ? '0' : '-1'}" onclick="bhSwitchTab('journal')">
          <i class="fas fa-list-ul me-1.5"></i> Kassabuch-Journal
        </button>
        <button type="button" class="bh-tab-btn ${window._bhActiveTab === 'bankabgleich' ? 'active' : ''}" role="tab" data-bh-tab="bankabgleich" aria-selected="${window._bhActiveTab === 'bankabgleich' ? 'true' : 'false'}" tabindex="${window._bhActiveTab === 'bankabgleich' ? '0' : '-1'}" onclick="bhSwitchTab('bankabgleich')">
          <i class="fas fa-university me-1.5"></i> Bankabgleich (CAMT)
        </button>
        <button type="button" class="bh-tab-btn ${window._bhActiveTab === 'konten' ? 'active' : ''}" role="tab" data-bh-tab="konten" aria-selected="${window._bhActiveTab === 'konten' ? 'true' : 'false'}" tabindex="${window._bhActiveTab === 'konten' ? '0' : '-1'}" onclick="bhSwitchTab('konten')">
          <i class="fas fa-book me-1.5"></i> Kontenrahmen & Budget
        </button>
        <button type="button" class="bh-tab-btn ${window._bhActiveTab === 'analyse' ? 'active' : ''}" role="tab" data-bh-tab="analyse" aria-selected="${window._bhActiveTab === 'analyse' ? 'true' : 'false'}" tabindex="${window._bhActiveTab === 'analyse' ? '0' : '-1'}" onclick="bhSwitchTab('analyse')">
          <i class="fas fa-chart-pie me-1.5"></i> Budget & Jahresvergleich
        </button>
        <button type="button" class="bh-tab-btn ${window._bhActiveTab === 'cockpit' ? 'active' : ''}" role="tab" data-bh-tab="cockpit" aria-selected="${window._bhActiveTab === 'cockpit' ? 'true' : 'false'}" tabindex="${window._bhActiveTab === 'cockpit' ? '0' : '-1'}" onclick="bhSwitchTab('cockpit')">
          <i class="fas fa-store me-1.5"></i> Betriebs-Cockpit
        </button>
        <button type="button" class="bh-tab-btn ${window._bhActiveTab === 'gvexport' ? 'active' : ''}" role="tab" data-bh-tab="gvexport" aria-selected="${window._bhActiveTab === 'gvexport' ? 'true' : 'false'}" tabindex="${window._bhActiveTab === 'gvexport' ? '0' : '-1'}" onclick="bhSwitchTab('gvexport')">
          <i class="fas fa-print me-1.5"></i> GV-Export
        </button>
        <button type="button" class="bh-tab-btn ${window._bhActiveTab === 'steuern' ? 'active' : ''}" role="tab" data-bh-tab="steuern" aria-selected="${window._bhActiveTab === 'steuern' ? 'true' : 'false'}" tabindex="${window._bhActiveTab === 'steuern' ? '0' : '-1'}" onclick="bhSwitchTab('steuern')">
          <i class="fas fa-landmark me-1.5"></i> Steuern
        </button>
      </div>
      <div class="d-flex align-items-center mb-2 mb-md-0 flex-wrap bh-toolbar-actions" style="gap: 8px;">
        <select class="form-select form-select-sm" id="bh-year-select" aria-label="Geschäftsjahr wählen" onchange="bhChangeYear(this.value)" style="width: auto;">
          ${(window.bhGetAvailableYears ? window.bhGetAvailableYears() : [new Date().getFullYear() + 1, new Date().getFullYear(), new Date().getFullYear() - 1]).map(yr => `<option value="${yr}" ${Number(window._bhYear) === yr ? 'selected' : ''}>Jahr: ${yr}</option>`).join('')}
        </select>
        ${(() => {
          const yr = Number(window._bhYear);
          const isClosed = typeof window.bhIsYearClosed === 'function' && window.bhIsYearClosed(yr);
          const canWrite = typeof window.bhCanWrite === 'function' ? window.bhCanWrite() : (typeof hasWriteAccess === 'function' ? hasWriteAccess('buchhaltung') : false);
          if (isClosed) {
            return `<button type="button" id="bh-btn-year-closing" class="btn btn-sm btn-success fw-bold shadow-sm" onclick="if (typeof bhOpenYearClosingModal === 'function') bhOpenYearClosingModal(window._bhYear);" title="Das Geschäftsjahr ${yr} ist abgeschlossen. Klicke hier für Details und Protokoll.">
              <i class="fas fa-lock me-1"></i> Abgeschlossen ${yr}
            </button>`;
          }
          if (canWrite) {
            return `<button type="button" id="bh-btn-year-closing" class="btn btn-sm btn-outline-dark fw-bold shadow-sm" onclick="if (typeof bhOpenYearClosingModal === 'function') bhOpenYearClosingModal(window._bhYear);" title="Jahresabschluss-Assistent für ${yr} öffnen (Vorprüfung & Abschlussbuchung 9200 ↔ 2810)">
              <i class="fas fa-calendar-check me-1"></i> Jahresabschluss ${yr}
            </button>`;
          }
          return `<button type="button" id="bh-btn-year-closing" class="btn btn-sm btn-outline-dark fw-bold shadow-sm d-none" onclick="if (typeof bhOpenYearClosingModal === 'function') bhOpenYearClosingModal(window._bhYear);"></button>`;
        })()}
        ${(typeof window.bhCanWrite === 'function' ? window.bhCanWrite() : (typeof hasWriteAccess === 'function' ? hasWriteAccess('buchhaltung') : false)) ? `
        <button type="button" class="btn btn-sm btn-outline-warning text-dark fw-bold shadow-sm" onclick="if (typeof jmOpenGruppengewinneModal === 'function') jmOpenGruppengewinneModal();" title="Gruppengewinne (Konto 1301) verwalten & abrechnen">
          <i class="fas fa-trophy me-1 text-warning"></i> Gruppengewinne (1301)
        </button>
        <button type="button" class="btn btn-sm btn-outline-primary fw-bold shadow-sm" onclick="bhOpenPaymentOrdersModal()" title="Zahlungsaufträge verwalten & Sammel-pain.001 exportieren">
          <i class="fas fa-file-export me-1"></i> Zahlungsaufträge
        </button>
        <button type="button" class="btn btn-sm btn-primary fw-bold shadow-sm" onclick="bhOpenEntryModal(null)">
          <i class="fas fa-plus me-1"></i> Buchung erfassen
        </button>
        ` : ''}
      </div>
    </div>
    
    <!-- Globaler CAMT-Nachhol- & Konflikthinweis (über alle Tabs sichtbar, ohne automatische Synchronisation) -->
    <div id="bhGlobalPendingCamtSyncBanner">${typeof window.bhBankPendingSyncBannerHTML === 'function' ? window.bhBankPendingSyncBannerHTML() : ''}</div>

    <!-- Content Container -->
    <div id="bh-tab-content-container">
      <!-- Tabs werden hier dynamisch gerendert -->
    </div>
  `;

  if (typeof window.bhRestorePendingCamtSyncQueue === 'function') {
    window.bhRestorePendingCamtSyncQueue();
  }
  if (typeof window.bhBankUpdatePendingSyncBanner === 'function') {
    window.bhBankUpdatePendingSyncBanner();
  }

  // Bei Rückkehr oder Initialisierung: Falls Cache vorhanden, sofort rendern & im Hintergrund mit Supabase synchronisieren
  if (window._bhJournal && window._bhJournal.length > 0 && window._bhKontenrahmen && window._bhKontenrahmen.length > 0) {
    renderActiveAccountingTab();
    return loadBuchhaltungData(true, true);
  }
  return loadBuchhaltungData(false, true);
};

// Tastaturnavigation für Tablist (#bh-tabs)
window.bhHandleTabsKeydown = function (event) {
  const tablist = document.getElementById('bh-tabs');
  if (!tablist) return;
  const tabs = Array.from(tablist.querySelectorAll('.bh-tab-btn'));
  if (!tabs.length) return;
  const idx = tabs.indexOf(document.activeElement);
  if (idx === -1) return;

  let nextIdx = -1;
  if (event.key === 'ArrowRight') nextIdx = (idx + 1) % tabs.length;
  else if (event.key === 'ArrowLeft') nextIdx = (idx - 1 + tabs.length) % tabs.length;
  else if (event.key === 'Home') nextIdx = 0;
  else if (event.key === 'End') nextIdx = tabs.length - 1;
  if (nextIdx === -1) return;

  event.preventDefault();
  const nextTab = tabs[nextIdx];
  const tabName = nextTab.getAttribute('data-bh-tab');
  if (tabName) window.bhSwitchTab(tabName);
  nextTab.focus();
};

// Schaltet Tabs um
window.bhSwitchTab = function (tabName) {
  window._bhActiveTab = tabName;

  const tablist = document.querySelector('#buchhaltung-container #bh-tabs');
  if (tablist) {
    let activeBtn = null;
    tablist.querySelectorAll('.bh-tab-btn').forEach(btn => {
      const isTarget = btn.getAttribute('data-bh-tab') === tabName;
      btn.classList.toggle('active', isTarget);
      btn.setAttribute('aria-selected', isTarget ? 'true' : 'false');
      btn.setAttribute('tabindex', isTarget ? '0' : '-1');
      if (isTarget) activeBtn = btn;
    });
    if (activeBtn && tablist.scrollWidth > tablist.clientWidth) {
      const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      const targetLeft = activeBtn.offsetLeft - Math.max(0, (tablist.clientWidth - activeBtn.offsetWidth) / 2);
      tablist.scrollTo({ left: Math.max(0, targetLeft), behavior: reduced ? 'auto' : 'smooth' });
    }
  }

  renderActiveAccountingTab();
};

// Ändert das aktive Buchhaltungsjahr
window.bhChangeYear = function (year) {
  window._bhYear = Number(year);

  if (window._bhBankTransactions && window._bhBankTransactions.length > 0 && typeof bhBankMatchAll === 'function') {
    window._bhBankMatchResults = bhBankMatchAll(window._bhBankTransactions);
  }

  recalculateLiveAccountBalances();
  updateAccountingKPIs();
  if (typeof window.bhUpdateClosingToolbarButton === 'function') {
    window.bhUpdateClosingToolbarButton();
  }
  renderActiveAccountingTab();
};

// Rendert den Inhalt des aktiven Tabs
window.renderActiveAccountingTab = function () {
  const content = document.getElementById('bh-tab-content-container');
  if (!content) return;

  if (window._bhActiveTab === 'berichte') {
    renderTabBerichte(content);
  } else if (window._bhActiveTab === 'journal') {
    renderTabJournal(content);
  } else if (window._bhActiveTab === 'bankabgleich') {
    if (typeof renderTabBankabgleich === 'function') {
      renderTabBankabgleich(content);
    } else {
      content.innerHTML = `<div class="alert alert-info py-4 text-center"><i class="fas fa-spinner fa-spin me-2"></i> Lade Bankabgleich (CAMT.053)...</div>`;
    }
  } else if (window._bhActiveTab === 'konten') {
    renderTabKontenrahmen(content);
  } else if (window._bhActiveTab === 'analyse') {
    if (typeof renderTabAnalyse === 'function') {
      renderTabAnalyse(content);
    } else {
      content.innerHTML = `<div class="alert alert-info py-4 text-center"><i class="fas fa-spinner fa-spin me-2"></i> Lade Controlling-Diagramme...</div>`;
    }
  } else if (window._bhActiveTab === 'cockpit') {
    if (typeof renderTabCockpit === 'function') {
      renderTabCockpit(content);
    } else {
      content.innerHTML = `<div class="alert alert-info py-4 text-center"><i class="fas fa-spinner fa-spin me-2"></i> Lade Betriebs-Cockpit...</div>`;
    }
  } else if (window._bhActiveTab === 'gvexport') {
    if (typeof renderTabGVExport === 'function') {
      renderTabGVExport(content);
    } else {
      content.innerHTML = `<div class="alert alert-info py-4 text-center"><i class="fas fa-spinner fa-spin me-2"></i> Lade GV-Export...</div>`;
    }
  } else if (window._bhActiveTab === 'steuern') {
    if (typeof renderTabSteuern === 'function') {
      renderTabSteuern(content);
    } else {
      content.innerHTML = `<div class="alert alert-info py-4 text-center"><i class="fas fa-spinner fa-spin me-2"></i> Lade Steuern...</div>`;
    }
  }
};

// Sortier-Mechanismus für Kassabuch-Journal
window.bhSortJournal = function (col) {
  if (window._bhJournalSortCol === col) {
    window._bhJournalSortAsc = !window._bhJournalSortAsc;
  } else {
    window._bhJournalSortCol = col;
    window._bhJournalSortAsc = true;
  }
  renderActiveAccountingTab();
};

// Sortier-Mechanismus für Kontenrahmen
window.bhSortKonten = function (col) {
  if (window._bhKontenSortCol === col) {
    window._bhKontenSortAsc = !window._bhKontenSortAsc;
  } else {
    window._bhKontenSortCol = col;
    window._bhKontenSortAsc = true;
  }
  renderActiveAccountingTab();
};

// Rendert Untergruppen-Zeilen und berechnet deren Subsumme
window.renderSubgroupRows = function (accounts, subgroupTitle) {
  if (accounts.length === 0) return '';
  const sum = accounts.reduce((s, acc) => s + Number(acc._endsaldo || 0), 0);

  let html = `
    <tr class="table-light">
      <td colspan="3" class="ps-3 fw-bold text-muted small" style="background-color: rgba(15,58,93,0.02);">${bhEscHtml(subgroupTitle)}</td>
    </tr>
  `;

  accounts.forEach(acc => {
    const safeKonto = bhEscHtml(acc.konto);
    const safeKontoJs = bhEscJs(acc.konto);
    let proMemoriaHTML = '';
    if (String(acc.konto).trim() === '1510' && window._bhProMemoriaGewehreCount > 0) {
      const pmVal = window._bhProMemoriaGewehreCount * 0.5;
      proMemoriaHTML = `
        <div class="small text-muted mt-1 ps-2 border-start border-primary" style="font-size: 11px; font-style: italic;">
          <i class="fas fa-crosshairs me-1 text-primary"></i> 
          Pro Memoria (Inventar): ${window._bhProMemoriaGewehreCount} Gewehre (à CHF 0.50 = ${fmtChf(pmVal)})
        </div>
      `;
    }

    html += `
      <tr class="bh-detail-row bh-account-row">
        <td class="ps-4 font-monospace" style="width: 80px;">
          <a href="#" onclick="bhOpenKontoauszugModal('${safeKontoJs}'); return false;" class="text-primary fw-bold text-decoration-none" title="Kontoauszug anzeigen">${safeKonto}</a>
        </td>
        <td class="ps-3">
          ${bhEscHtml(acc.bezeichnung)}
          ${proMemoriaHTML}
        </td>
        <td class="text-end fw-semibold text-dark">${fmtChf(acc._endsaldo)}</td>
      </tr>
    `;
  });

  html += `
    <tr class="bh-subtotal-row">
      <td colspan="2" class="ps-3 text-muted italic">Subtotal ${bhEscHtml(subgroupTitle)}</td>
      <td class="text-end fw-bold text-dark">${fmtChf(sum)}</td>
    </tr>
  `;

  return html;
};

// RENDERING: TAB 1 – KMU-FINANZBERICHTE (BILANZ & ERFOLGSRECHNUNG)
window.renderTabBerichte = function (container) {
  const tree = {};
  window._bhKontenrahmen.forEach(acc => {
    const cat = bhGetAccountCategory(acc);
    if (!tree[cat.main]) tree[cat.main] = {};
    if (!tree[cat.main][cat.sub]) tree[cat.main][cat.sub] = {};
    if (!tree[cat.main][cat.sub][cat.detail]) tree[cat.main][cat.sub][cat.detail] = [];
    tree[cat.main][cat.sub][cat.detail].push(acc);
  });

  function getClassTotal(mainClass) {
    if (!tree[mainClass]) return 0;
    let total = 0;
    Object.keys(tree[mainClass]).forEach(sub => {
      Object.keys(tree[mainClass][sub]).forEach(detail => {
        tree[mainClass][sub][detail].forEach(acc => {
          total += Number(acc._endsaldo || 0);
        });
      });
    });
    return total;
  }

  const totalAktiven = getClassTotal('Aktiven');
  const sumErtrag = getClassTotal('Ertrag');
  const sumAufwand = getClassTotal('Aufwand');
  const gewinnVerlust = sumErtrag - sumAufwand;
  const eqSummary = window.bhGetEquityResultSummary ? window.bhGetEquityResultSummary(window._bhYear) : {
    year: window._bhYear,
    netIncome: gewinnVerlust,
    bookedResult: 0,
    hasClosingEntries: false,
    currentUnbookedResult: gewinnVerlust,
    priorUnbookedResult: 0,
    unclosedPriorYears: []
  };
  const totalPassiven = getClassTotal('Passiven') + eqSummary.priorUnbookedResult + eqSummary.currentUnbookedResult;

  function renderClassHTML(mainClass) {
    let html = '';
    if (!tree[mainClass]) return html;

    const subs = Object.keys(tree[mainClass]).sort((a, b) => {
      if (a.includes('Umlauf')) return -1;
      if (b.includes('Umlauf')) return 1;
      if (a.includes('Kurzfristig')) return -1;
      if (b.includes('Kurzfristig')) return 1;
      if (a.includes('Langfristig')) return -1;
      if (b.includes('Langfristig')) return 1;
      return 0;
    });

    subs.forEach(sub => {
      html += `<tr class="bh-sub-header"><td colspan="3"><i class="fas fa-folder-open me-2 text-primary"></i>${sub}</td></tr>`;

      const details = Object.keys(tree[mainClass][sub]).sort();
      let subSum = 0;

      details.forEach(detail => {
        const accounts = tree[mainClass][sub][detail];
        accounts.sort((a, b) => parseInt(a.konto) - parseInt(b.konto));

        const detailSum = accounts.reduce((sum, acc) => sum + Number(acc._endsaldo || 0), 0);
        subSum += detailSum;

        html += renderSubgroupRows(accounts, detail);
      });

      if (mainClass === 'Passiven' && sub === 'Eigenkapital') {
        let equityExtraHTML = '';
        let equityExtraSum = 0;

        if (Math.abs(eqSummary.priorUnbookedResult) >= 0.01) {
          const priorYearsLabel = eqSummary.unclosedPriorYears.map(p => p.year).join(', ');
          const priorClass = eqSummary.priorUnbookedResult >= 0 ? 'text-success' : 'text-danger';
          equityExtraHTML += `
            <tr class="bh-detail-row bh-account-row italic">
              <td class="ps-4 text-muted font-monospace" style="width: 80px;">2970</td>
              <td class="ps-3 fw-semibold ${priorClass}">
                <i class="fas fa-clock-rotate-left me-1.5"></i>
                Vorjahres-Ergebnisvortrag (noch nicht verbucht: ${bhEscHtml(priorYearsLabel)})
              </td>
              <td class="text-end fw-bold ${priorClass}">${fmtChf(eqSummary.priorUnbookedResult)}</td>
            </tr>
          `;
          equityExtraSum += eqSummary.priorUnbookedResult;
        }

        if (eqSummary.hasClosingEntries) {
          equityExtraHTML += `
            <tr class="bh-detail-row bh-account-row italic">
              <td class="ps-4 text-muted font-monospace" style="width: 80px;">9200</td>
              <td class="ps-3 text-muted small">
                <i class="fas fa-check-circle text-success me-1.5"></i>
                Abschlussbuchung bereits ins Vereinskapital verbucht (nicht doppelt addiert)
              </td>
              <td class="text-end text-muted small">${fmtChf(eqSummary.bookedResult)}</td>
            </tr>
          `;
        }

        if (Math.abs(eqSummary.currentUnbookedResult) >= 0.01) {
          const curVal = eqSummary.currentUnbookedResult;
          const curClass = curVal >= 0 ? 'text-success' : 'text-danger';
          const curLabel = eqSummary.hasClosingEntries
            ? 'Noch nicht verbuchte Ergebnis-Differenz (Nachbuchungen)'
            : 'Jahresergebnis (Erfolgsrechnung)';
          equityExtraHTML += `
            <tr class="bh-detail-row bh-account-row italic">
              <td class="ps-4 text-muted font-monospace" style="width: 80px;">2990</td>
              <td class="ps-3 fw-bold ${curClass}">
                <i class="fas ${curVal >= 0 ? 'fa-arrow-trend-up' : 'fa-arrow-trend-down'} me-1.5"></i>
                ${curLabel}
              </td>
              <td class="text-end fw-bold ${curClass}">${fmtChf(curVal)}</td>
            </tr>
          `;
          equityExtraSum += curVal;
        }

        if (equityExtraHTML) {
          const totalClass = equityExtraSum >= 0 ? 'text-success' : 'text-danger';
          equityExtraHTML += `
            <tr class="bh-subtotal-row">
              <td colspan="2" class="ps-3 text-muted italic">Ergebnis-Übertrag (pro Memoria)</td>
              <td class="text-end fw-bold ${totalClass}">${fmtChf(equityExtraSum)}</td>
            </tr>
          `;
          html += equityExtraHTML;
          subSum += equityExtraSum;
        }
      }

      html += `
        <tr class="bh-subtotal-row bg-light" style="border-top: 1.5px solid #6c757d;">
          <td colspan="2" class="fw-bold ps-2 text-primary">Total ${sub}</td>
          <td class="text-end fw-bold text-primary">${fmtChf(subSum)}</td>
        </tr>
      `;
    });

    return html;
  }

  function renderErfolgsrechnungHTML(mainClass) {
    let html = '';
    if (!tree[mainClass]) return html;

    function getMinKontoInSub(sub) {
      let min = 999999;
      if (!tree[mainClass][sub]) return min;
      Object.keys(tree[mainClass][sub]).forEach(d => {
        (tree[mainClass][sub][d] || []).forEach(acc => {
          const num = parseInt(acc.konto, 10);
          if (!isNaN(num) && num < min) min = num;
        });
      });
      return min;
    }

    function getMinKontoInDetail(sub, detail) {
      let min = 999999;
      const accs = tree[mainClass][sub] && tree[mainClass][sub][detail];
      if (Array.isArray(accs)) {
        accs.forEach(acc => {
          const num = parseInt(acc.konto, 10);
          if (!isNaN(num) && num < min) min = num;
        });
      }
      return min;
    }

    const subs = Object.keys(tree[mainClass]).sort((a, b) => getMinKontoInSub(a) - getMinKontoInSub(b));
    subs.forEach(sub => {
      const details = Object.keys(tree[mainClass][sub]).sort((a, b) => getMinKontoInDetail(sub, a) - getMinKontoInDetail(sub, b));
      details.forEach(detail => {
        const accounts = tree[mainClass][sub][detail];
        accounts.sort((a, b) => parseInt(a.konto, 10) - parseInt(b.konto, 10));
        html += renderSubgroupRows(accounts, detail);
      });
    });

    return html;
  }

  const aktivenHTML = renderClassHTML('Aktiven');
  const passivenHTML = renderClassHTML('Passiven');
  const ertraegeHTML = renderErfolgsrechnungHTML('Ertrag');
  const aufwaendeHTML = renderErfolgsrechnungHTML('Aufwand');

  container.innerHTML = `
    <div class="row g-4">
      
      <!-- 1. LIVE-BILANZ (Side-by-Side) -->
      <div class="col-12">
        <div class="bh-report-section shadow-sm border border-light">
          <div class="d-flex justify-content-between align-items-center mb-4 flex-wrap" style="gap:10px;">
            <h4 class="fw-bold text-primary mb-0"><i class="fas fa-balance-scale me-2"></i>Live-Bilanz (${window._bhYear})</h4>
            <div class="d-flex align-items-center gap-2 flex-wrap">
              <button type="button" class="btn btn-sm btn-outline-primary fw-semibold shadow-sm" onclick="window._bhActiveExportView = 'gv_auswertung'; bhSwitchTab('gvexport');" title="Bilanz, Erfolgsrechnung und Budget für die GV drucken oder als Excel exportieren">
                <i class="fas fa-print me-1"></i> GV-Druck / Excel-Export
              </button>
              <span class="badge bg-primary px-3 py-1.5 fs-7 rounded-pill">Doppelte Buchhaltung</span>
            </div>
          </div>
          ${typeof window.bhRenderClosedYearBannerHtml === 'function' ? window.bhRenderClosedYearBannerHtml(window._bhYear) : ''}
          ${eqSummary.unclosedPriorYears && eqSummary.unclosedPriorYears.length > 0 ? `
            <div class="alert alert-warning py-2 px-3 mb-4 small border-0 shadow-sm d-flex align-items-start gap-2">
              <i class="fas fa-exclamation-triangle mt-1 text-warning"></i>
              <div>
                <strong>Hinweis zum Jahresabschluss:</strong> Folgende Vorjahre sind noch nicht vollständig per Abschlussbuchung (<code>9200 &harr; 2810</code>) ins Vereinskapital übertragen worden und werden unten pro Memoria unter <strong>2970</strong> ausgewiesen, damit deine Bilanz ausgeglichen bleibt:
                <div class="mt-1">
                  ${eqSummary.unclosedPriorYears.map(p => `<span class="badge bg-white text-dark border me-1 mb-1">${p.year}: ${fmtChf(p.unbooked)}</span>`).join('')}
                </div>
              </div>
            </div>
          ` : ''}
          
          <div class="row g-4">
            <!-- Aktiven links -->
            <div class="col-lg-6 border-end">
              <h5 class="fw-bold text-dark border-bottom pb-2 mb-3"><i class="fas fa-arrow-circle-down text-primary me-2"></i>Aktiven (Vermögenswerte)</h5>
              <div class="table-responsive" tabindex="0" role="region" aria-label="Bilanz Aktiven">
                <table class="table table-sm table-hover align-middle mb-0 exclude-responsive">
                  <thead>
                    <tr>
                      <th style="width: 80px;">Konto</th>
                      <th>Bezeichnung</th>
                      <th class="text-end" style="width: 150px;">Saldo</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${aktivenHTML}
                    <tr class="bh-main-total-row">
                      <td colspan="2">TOTAL AKTIVEN</td>
                      <td class="text-end">${fmtChf(totalAktiven)}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
            
            <!-- Passiven rechts -->
            <div class="col-lg-6">
              <h5 class="fw-bold text-dark border-bottom pb-2 mb-3"><i class="fas fa-arrow-circle-up text-success me-2"></i>Passiven (Kapital & Schulden)</h5>
              <div class="table-responsive" tabindex="0" role="region" aria-label="Bilanz Passiven">
                <table class="table table-sm table-hover align-middle mb-0 exclude-responsive">
                  <thead>
                    <tr>
                      <th style="width: 80px;">Konto</th>
                      <th>Bezeichnung</th>
                      <th class="text-end" style="width: 150px;">Saldo</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${passivenHTML}
                    <tr class="bh-main-total-row">
                      <td colspan="2">TOTAL PASSIVEN</td>
                      <td class="text-end">${fmtChf(totalPassiven)}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      </div>
      
      <!-- 2. STRUKTURIERTE ERFOLGSRECHNUNG -->
      <div class="col-12">
        <div class="bh-report-section shadow-sm border border-light">
          <div class="d-flex justify-content-between align-items-center mb-4 flex-wrap" style="gap:10px;">
            <h4 class="fw-bold text-primary mb-0"><i class="fas fa-chart-line me-2"></i>Erfolgsrechnung (${window._bhYear})</h4>
            <span class="badge ${gewinnVerlust >= 0 ? 'bg-success' : 'bg-danger'} px-3 py-1.5 fs-7 rounded-pill">
              ${gewinnVerlust >= 0 ? 'Reingewinn' : 'Reinverlust'}: ${fmtChf(Math.abs(gewinnVerlust))}
            </span>
          </div>
          
          <div class="row g-4">
            <!-- Ertrag links -->
            <div class="col-lg-6 border-end">
              <h5 class="fw-bold text-success border-bottom pb-2 mb-3"><i class="fas fa-arrow-trend-up me-2"></i>Ertrag (Einnahmen)</h5>
              <div class="table-responsive" tabindex="0" role="region" aria-label="Erfolgsrechnung Ertrag">
                <table class="table table-sm table-hover align-middle mb-0 exclude-responsive">
                  <thead>
                    <tr>
                      <th style="width: 80px;">Konto</th>
                      <th>Bezeichnung</th>
                      <th class="text-end" style="width: 150px;">Saldo</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${ertraegeHTML}
                    <tr class="bh-main-total-row text-success">
                      <td colspan="2">TOTAL ERTRAG</td>
                      <td class="text-end">${fmtChf(sumErtrag)}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
            
            <!-- Aufwand rechts -->
            <div class="col-lg-6">
              <h5 class="fw-bold text-danger border-bottom pb-2 mb-3"><i class="fas fa-arrow-trend-down me-2"></i>Aufwand (Kosten)</h5>
              <div class="table-responsive" tabindex="0" role="region" aria-label="Erfolgsrechnung Aufwand">
                <table class="table table-sm table-hover align-middle mb-0 exclude-responsive">
                  <thead>
                    <tr>
                      <th style="width: 80px;">Konto</th>
                      <th>Bezeichnung</th>
                      <th class="text-end" style="width: 150px;">Saldo</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${aufwaendeHTML}
                    <tr class="bh-main-total-row text-danger">
                      <td colspan="2">TOTAL AUFWAND</td>
                      <td class="text-end">${fmtChf(sumAufwand)}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </div>
          
          <!-- Erfolgs-Leiste unten -->
          <div class="mt-4 p-3 rounded-3 d-flex justify-content-between align-items-center flex-wrap shadow-sm border" style="background: linear-gradient(135deg, #f8f9fa 0%, #e9ecef 100%); gap: 15px;">
            <div>
              <span class="text-muted fw-semibold small">Erfolgsberechnung:</span>
              <h5 class="fw-bold mb-0 text-dark">
                ${fmtChf(sumErtrag)} (Ertrag) &minus; ${fmtChf(sumAufwand)} (Aufwand)
              </h5>
            </div>
            <div class="text-end">
              <span class="text-muted fw-semibold small">Jahresergebnis (${window._bhYear}):</span>
              <h4 class="fw-extrabold mb-0 ${gewinnVerlust >= 0 ? 'text-success' : 'text-danger'}">
                <i class="fas ${gewinnVerlust >= 0 ? 'fa-circle-check' : 'fa-circle-exclamation'} me-1.5"></i>
                ${gewinnVerlust >= 0 ? 'Reingewinn' : 'Reinverlust'}: ${fmtChf(Math.abs(gewinnVerlust))}
              </h4>
            </div>
          </div>
          
        </div>
      </div>
      
    </div>
  `;
};

// RENDERING: TAB 2 – KASSABUCH-JOURNAL
window._bhSelectedJournalIds = window._bhSelectedJournalIds || new Set();
window._bhLastCheckedJournalId = null;
window._bhJournalAnchorId = null;
// ---------------------------------------------------------------------
// Hilfsfunktionen zur vorzeichen- und verbundkorrekten Journal-Summierung
// ---------------------------------------------------------------------
window.bhGetJournalItemSign = function (item) {
  if (!item) return 1;
  const s = String(item.konto_soll || '').trim();
  const h = String(item.konto_haben || '').trim();
  const rawTyp = typeof window.bhResolveItemBuchungstyp === 'function' ? window.bhResolveItemBuchungstyp(item) : (item.buchungstyp || window.getBuchungstyp(s, h));
  const bTyp = String(rawTyp || '').toUpperCase().trim();

  // Ertragsminderung (Ertragskonto im Soll oder Bank/Kasse im Haben bei Ertrag)
  if (bTyp === 'ERTRAG' && (s.startsWith('3') || h.startsWith('102') || h.startsWith('100') || h.startsWith('1021') || h.startsWith('1022'))) {
    return -1;
  }
  // Aufwandsminderung (Aufwandskonto im Haben oder Bank/Kasse im Soll bei Aufwand)
  if (bTyp === 'AUFWAND' && (h.startsWith('4') || h.startsWith('5') || h.startsWith('6') || h.startsWith('7') || h.startsWith('8') || s.startsWith('102') || s.startsWith('100'))) {
    return 1;
  }
  if (bTyp === 'AUFWAND') return -1;
  if (bTyp === 'ERTRAG') return 1;

  // Liquiditätskonten als Fallback
  if (s.startsWith('102') || s.startsWith('100')) return 1;
  if (h.startsWith('102') || h.startsWith('100')) return -1;
  return 1;
};

window.bhCalcJournalItemsSignedTotal = function (items) {
  if (!Array.isArray(items) || items.length === 0) return 0;
  // Wenn alle ausgewählten Buchungen zu genau einem Split-Verbund gehören: Netto-Saldo des Verbunds
  const baseBelegs = Array.from(new Set(items.map(e => (typeof window.bhGetSplitBaseBeleg === 'function' ? window.bhGetSplitBaseBeleg(e.beleg_nr) : e.beleg_nr)).filter(Boolean)));
  if (baseBelegs.length === 1 && typeof window.bhCalcSplitGroupBalance === 'function') {
    const bal = window.bhCalcSplitGroupBalance(items, baseBelegs[0]);
    return bal.netAmount;
  }
  let sum = 0;
  items.forEach(item => {
    const sign = window.bhGetJournalItemSign(item);
    sum += sign * (Number(item.betrag) || 0);
  });
  return Math.round(sum * 100) / 100;
};

window.bhToggleJournalIncompleteFilter = function () {
  window._bhJournalFilterIncomplete = !window._bhJournalFilterIncomplete;
  if (window._bhJournalFilterIncomplete) {
    window._bhJournalFilterTransit = false;
  }
  const container = document.getElementById('bh-tab-content-container');
  if (container && typeof window.renderTabJournal === 'function') {
    window.renderTabJournal(container);
  }
};

window.bhToggleJournalTransitFilter = function () {
  window._bhJournalFilterTransit = !window._bhJournalFilterTransit;
  if (window._bhJournalFilterTransit) {
    window._bhJournalFilterIncomplete = false;
  }
  const container = document.getElementById('bh-tab-content-container');
  if (container && typeof window.renderTabJournal === 'function') {
    window.renderTabJournal(container);
  }
};

window.renderTabJournal = function (container) {
  const canWrite = typeof window.bhCanWrite === 'function' ? window.bhCanWrite() : (typeof hasWriteAccess === 'function' ? hasWriteAccess('buchhaltung') : false);
  const yearClosed = typeof window.bhIsYearClosed === 'function' ? window.bhIsYearClosed(window._bhYear) : false;
  const tableResp = container.querySelector('.table-responsive');
  const tableScrollTop = tableResp ? tableResp.scrollTop : 0;
  const windowScrollTop = window.scrollY || document.documentElement.scrollTop;

  // Aktiven Suchfilter aus bestehendem Feld oder State sichern
  const searchInputOld = container.querySelector('#bh-journal-search');
  const savedSearchQuery = searchInputOld ? searchInputOld.value : (window._bhSavedJournalSearchQuery || '');
  window._bhSavedJournalSearchQuery = savedSearchQuery;

  let filteredJournal = window._bhJournal.filter(j => Number(j.jahr) === Number(window._bhYear));

  // Zähle unvollständige Buchungen (fehlendes Soll- oder Haben-Konto)
  const incompleteCount = filteredJournal.filter(j => !String(j.konto_soll || '').trim() || !String(j.konto_haben || '').trim()).length;

  // Zähle noch abzuklärende Buchungen auf Klärungskonto 1090 (Transit)
  const isTransitItem = (j) => String(j.konto_soll || '').trim() === '1090' || String(j.konto_haben || '').trim() === '1090';
  const transitKlaerungCount = filteredJournal.filter(isTransitItem).length;

  // Filter nach unvollständigen Buchungen anwenden (falls aktiviert)
  if (window._bhJournalFilterIncomplete) {
    filteredJournal = filteredJournal.filter(j => !String(j.konto_soll || '').trim() || !String(j.konto_haben || '').trim());
  } else if (window._bhJournalFilterTransit) {
    filteredJournal = filteredJournal.filter(isTransitItem);
  }

  // Bereinige Selektion von nicht mehr existierenden IDs
  const currentIds = new Set(filteredJournal.map(j => Number(j.id)));
  window._bhSelectedJournalIds.forEach(id => {
    if (!currentIds.has(Number(id))) window._bhSelectedJournalIds.delete(id);
  });

  const col = window._bhJournalSortCol;
  const asc = window._bhJournalSortAsc;

  filteredJournal.sort((a, b) => {
    let valA = a[col];
    let valB = b[col];

    if (col === 'buchungstyp') {
      valA = typeof window.bhResolveItemBuchungstyp === 'function' ? window.bhResolveItemBuchungstyp(a) : (a.buchungstyp || window.getBuchungstyp(a.konto_soll, a.konto_haben));
      valB = typeof window.bhResolveItemBuchungstyp === 'function' ? window.bhResolveItemBuchungstyp(b) : (b.buchungstyp || window.getBuchungstyp(b.konto_soll, b.konto_haben));
    }

    if (col === 'id' || col === 'betrag' || col === 'jahr') {
      valA = Number(valA || 0);
      valB = Number(valB || 0);
    } else {
      valA = String(valA || '').toLowerCase();
      valB = String(valB || '').toLowerCase();
    }

    if (valA < valB) return asc ? -1 : 1;
    if (valA > valB) return asc ? 1 : -1;
    return 0;
  });

  // Berechne Summe der ausgewählten Buchungen (vorzeichen- & verbundkorrekt)
  const selectedItems = filteredJournal.filter(item => window._bhSelectedJournalIds.has(Number(item.id)));
  const selectedTotal = window.bhCalcJournalItemsSignedTotal ? window.bhCalcJournalItemsSignedTotal(selectedItems) : selectedItems.reduce((s, it) => s + Number(it.betrag || 0), 0);
  const selectedCount = window._bhSelectedJournalIds.size;

  const journalRows = filteredJournal.map(item => {
    const cleanSoll = String(item.konto_soll || '').trim();
    const cleanHaben = String(item.konto_haben || '').trim();
    const rawTyp = typeof window.bhResolveItemBuchungstyp === 'function' ? window.bhResolveItemBuchungstyp(item) : (item.buchungstyp || window.getBuchungstyp(cleanSoll, cleanHaben));
    const bTyp = String(rawTyp || '').toUpperCase().trim();
    const isAufwand = bTyp === 'AUFWAND';
    const isErtrag = bTyp === 'ERTRAG';
    const isSelected = window._bhSelectedJournalIds.has(Number(item.id));

    const isIncomplete = !cleanSoll || !cleanHaben;
    const isTransitKlaerung = cleanSoll === '1090' || cleanHaben === '1090';

    const isErtragsMinderung = isErtrag && (cleanSoll.startsWith('3') || cleanHaben.startsWith('102') || cleanHaben.startsWith('100'));
    const isAufwandsMinderung = isAufwand && (cleanHaben.startsWith('4') || cleanHaben.startsWith('5') || cleanHaben.startsWith('6') || cleanHaben.startsWith('7') || cleanHaben.startsWith('8') || cleanSoll.startsWith('102') || cleanSoll.startsWith('100'));

    let rowClass = isSelected ? 'bh-row-selected' : '';
    let rowStyle = '';
    let rowTitle = 'Klicken zum Auswählen (Shift/Ctrl + Pfeiltasten für Mehrfachauswahl)';

    if (isIncomplete) {
      rowClass += ' bh-row-incomplete table-warning';
      rowStyle = 'background-color: #fff9e6 !important; border-left: 4px solid #fd7e14;';
      rowTitle = '⚠️ Unvollständige Buchung: Gegenkonto fehlt! Klicken zum Auswählen / Stift-Icon zum Nachführen';
    } else if (isTransitKlaerung) {
      rowClass += ' bh-row-transit-klaerung';
      rowStyle = 'background-color: #f0faff !important; border-left: 4px solid #0dcaf0;';
      rowTitle = '⏳ Klärungskonto 1090: Gegenkonto muss noch final zugeordnet werden! Stift-Icon zum Umkontieren anklicken.';
    }

    let amountClass = 'text-secondary';
    let amountSign = '';
    let badgeClass = 'bg-secondary text-white';
    let badgeLabel = isTransitKlaerung ? 'KLÄRUNG 1090' : (bTyp || 'BUCHUNG');

    if (isAufwand) {
      if (isAufwandsMinderung) {
        amountClass = 'text-success';
        amountSign = '+ ';
        badgeClass = 'bg-success text-white';
        badgeLabel = 'AUFWANDSMINDERUNG';
      } else {
        amountClass = 'text-danger';
        amountSign = '- ';
        badgeClass = 'bg-danger text-white';
        badgeLabel = 'AUFWAND';
      }
    } else if (isErtrag) {
      if (isErtragsMinderung) {
        amountClass = 'text-danger';
        amountSign = '- ';
        badgeClass = 'bg-danger text-white';
        badgeLabel = 'ERTRAG (ABZUG)';
      } else {
        amountClass = 'text-success';
        amountSign = '+ ';
        badgeClass = 'bg-success text-white';
        badgeLabel = 'ERTRAG';
      }
    } else if (bTyp === 'TRANSIT') {
      const isGeldtransit = cleanSoll === '1099' || cleanHaben === '1099';
      amountClass = isTransitKlaerung ? 'text-info fw-bold' : (isGeldtransit ? 'text-primary fw-semibold' : 'text-muted');
      badgeClass = isTransitKlaerung ? 'bg-info text-dark' : (isGeldtransit ? 'bg-primary-subtle text-primary border border-primary-subtle' : 'bg-secondary text-white');
      badgeLabel = isTransitKlaerung ? 'KLÄRUNG 1090' : (isGeldtransit ? 'GELDTRANSIT' : 'TRANSIT');
    }

    return `
    <tr class="bh-account-row ${rowClass}" style="${rowStyle}" data-journal-id="${item.id}" tabindex="0" onclick="bhHandleJournalRowClick(event, ${item.id})" title="${rowTitle}">
      <td data-col-id="select" class="text-center tk-col-select" style="width: 40px;" onclick="event.stopPropagation()">
        <input type="checkbox" class="form-check-input cursor-pointer bh-journal-check" data-id="${item.id}" ${isSelected ? 'checked' : ''} onchange="bhToggleJournalRow(${item.id}, this.checked, event)" title="Zeile auswählen">
      </td>
      <td data-col-id="id" class="fw-semibold text-muted small tk-col-id">${item.id}</td>
      <td data-col-id="datum" class="tk-col-datum">${bhFmtDate(item.datum)}</td>
      <td data-col-id="beleg_nr" class="fw-bold text-dark small tk-col-beleg_nr">${bhEscHtml(item.beleg_nr)}</td>
      <td data-col-id="beschreibung" class="small fw-semibold tk-col-beschreibung">${bhEscHtml(item.beschreibung)}</td>
      <td data-col-id="konto_soll" class="tk-col-konto_soll">
        ${cleanSoll ? `
          <span class="bh-konto-badge bh-konto-soll-badge clickable ${cleanSoll === '1090' ? 'bg-info text-dark fw-bold' : ''}" style="cursor: pointer;" onclick="event.stopPropagation(); bhOpenKontoauszugModal('${bhEscJs(cleanSoll)}')" title="Kontoblatt für Konto ${bhEscHtml(item.konto_soll)} öffnen">${bhEscHtml(item.konto_soll)}</span> 
          ${cleanSoll === '1090' ? '<span class="badge bg-info-subtle text-info-emphasis border border-info-subtle ms-1" style="font-size:10px;"><i class="fas fa-clock me-1"></i>Klärung</span>' : ''}
          ${cleanSoll === '1099' ? '<span class="badge bg-primary-subtle text-primary border border-primary-subtle ms-1" style="font-size:10px;"><i class="fas fa-exchange-alt me-1"></i>Geldtransit</span>' : ''}
          <span class="text-muted ms-1 small">${bhEscHtml(getAccountNameByCode(item.konto_soll))}</span>
        ` : `
          <span class="badge bg-warning text-dark border border-warning" title="Soll-Konto fehlt (Klicken auf Bearbeiten zum Nacherfassen)">
            <i class="fas fa-exclamation-triangle me-1"></i>Soll fehlt
          </span>
        `}
      </td>
      <td data-col-id="konto_haben" class="tk-col-konto_haben">
        ${cleanHaben ? `
          <span class="bh-konto-badge bh-konto-haben-badge clickable ${cleanHaben === '1090' ? 'bg-info text-dark fw-bold' : ''}" style="cursor: pointer;" onclick="event.stopPropagation(); bhOpenKontoauszugModal('${bhEscJs(cleanHaben)}')" title="Kontoblatt für Konto ${bhEscHtml(item.konto_haben)} öffnen">${bhEscHtml(item.konto_haben)}</span> 
          ${cleanHaben === '1090' ? '<span class="badge bg-info-subtle text-info-emphasis border border-info-subtle ms-1" style="font-size:10px;"><i class="fas fa-clock me-1"></i>Klärung</span>' : ''}
          ${cleanHaben === '1099' ? '<span class="badge bg-primary-subtle text-primary border border-primary-subtle ms-1" style="font-size:10px;"><i class="fas fa-exchange-alt me-1"></i>Geldtransit</span>' : ''}
          <span class="text-muted ms-1 small">${bhEscHtml(getAccountNameByCode(item.konto_haben))}</span>
        ` : `
          <span class="badge bg-warning text-dark border border-warning" title="Haben-Konto fehlt (Klicken auf Bearbeiten zum Nacherfassen)">
            <i class="fas fa-exclamation-triangle me-1"></i>Haben fehlt
          </span>
        `}
      </td>
      <td data-col-id="betrag" class="text-end fw-bold ${amountClass} tk-col-betrag" style="white-space: nowrap;">${amountSign}${fmtChf(item.betrag)}</td>
      <td data-col-id="buchungstyp" class="tk-col-buchungstyp">
        <span class="badge ${badgeClass} border-0 small me-1 mb-1 mb-sm-0">${bhEscHtml(badgeLabel)}</span>
        <span class="badge bg-light text-dark border small">${bhEscHtml(item.typ || 'Rechnung')}</span>
      </td>
      <td data-col-id="aktionen" class="text-end tk-col-aktionen" style="white-space: nowrap;" onclick="event.stopPropagation()">
        <button type="button" class="bh-edit-btn text-primary" onclick="bhPrintJournalBeleg(${item.id})" title="Kassenbeleg drucken / als PDF ablegen" aria-label="Kassenbeleg ${bhEscHtml(item.beleg_nr)} drucken">
          <i class="fas fa-print"></i>
        </button>
        ${canWrite && !yearClosed ? `
        <button type="button" class="bh-edit-btn ms-1 ${isTransitKlaerung ? 'text-info fw-bold' : ''}" onclick="bhOpenEntryModal(${item.id})" title="${isTransitKlaerung ? 'Klärungskonto 1090 umkontieren (Gegenkonto final zuweisen)' : 'Buchung bearbeiten (z. B. Gegenkonto nachführen)'}" aria-label="Buchung ${bhEscHtml(item.beleg_nr)} bearbeiten">
          <i class="fas fa-edit"></i>
        </button>
        <button type="button" class="bh-edit-btn ms-1 text-primary" onclick="bhConvertEntryToSplit(${item.id})" title="In Split-Buchung aufteilen (oder Split-Verbund bearbeiten)" aria-label="Buchung ${bhEscHtml(item.beleg_nr)} in Split-Buchung aufteilen">
          <i class="fas fa-layer-group"></i>
        </button>
        <button type="button" class="bh-edit-btn text-danger ms-1" onclick="bhDeleteJournalEntry(${item.id})" title="Buchung löschen" aria-label="Buchung ${bhEscHtml(item.beleg_nr)} löschen">
          <i class="fas fa-trash-alt"></i>
        </button>
        ` : (canWrite && yearClosed ? `
        <button type="button" class="bh-edit-btn ms-1 text-muted" disabled title="Geschäftsjahr ${window._bhYear} ist abgeschlossen (schreibgeschützt)" aria-label="Buchung schreibgeschützt">
          <i class="fas fa-lock"></i>
        </button>
        ` : '')}
      </td>
    </tr>
  `;
  }).join('');

  container.innerHTML = `
    <div class="bh-report-section border border-light shadow-sm">
      <div class="d-flex justify-content-between align-items-center mb-3 flex-wrap" style="gap: 10px;">
        <h4 class="fw-bold text-primary mb-0"><i class="fas fa-receipt me-2"></i>Kassabuch-Journal (${window._bhYear})</h4>
        <div class="d-flex align-items-center flex-wrap" style="gap: 8px;">
          <input type="text" class="form-control form-control-sm" id="bh-journal-search" placeholder="🔎 Beleg suchen..." value="${escapeHtml(savedSearchQuery)}" oninput="const _v=this.value; window.portalRunDebounced ? portalRunDebounced('bh-journal-search', () => bhFilterJournal(_v), 140, true, _v) : bhFilterJournal(_v)" style="max-width: 180px;">
          ${transitKlaerungCount > 0 ? `
            <button type="button" class="btn btn-sm ${window._bhJournalFilterTransit ? 'btn-info fw-bold text-dark shadow-sm' : 'btn-outline-info text-dark'}" 
                    onclick="bhToggleJournalTransitFilter()" 
                    title="Nur Buchungssätze anzeigen, die über das Klärungskonto 1090 gebucht wurden und noch final zugeordnet werden müssen">
              <i class="fas fa-clock text-info me-1"></i>Klärung 1090 (${transitKlaerungCount})
            </button>
          ` : ''}
          <button type="button" class="btn btn-sm ${window._bhJournalFilterIncomplete ? 'btn-warning fw-bold text-dark shadow-sm' : 'btn-outline-warning text-dark'}" 
                  onclick="bhToggleJournalIncompleteFilter()" 
                  title="Nur Buchungssätze anzeigen, bei denen Soll- oder Haben-Konto fehlt">
            <i class="fas fa-exclamation-triangle me-1"></i>Unvollständig (${incompleteCount})
          </button>
          <div id="bh-journal-column-toggle" class="d-inline-block"></div>
          <span class="badge bg-secondary p-2 rounded-2">${filteredJournal.length} Buchungen</span>
        </div>
      </div>

      ${typeof window.bhRenderClosedYearBannerHtml === 'function' ? window.bhRenderClosedYearBannerHtml(window._bhYear) : ''}

      <!-- Hilfe-Hint zur Zeilenmarkierung & Tastaturnavigation -->
      <div class="d-flex align-items-center justify-content-between p-2 mb-3 rounded-2 bg-light border text-muted small flex-wrap" style="font-size: 0.82rem; gap: 8px;">
        <div class="d-flex align-items-center flex-wrap" style="gap: 6px;">
          <i class="fas fa-keyboard text-primary me-1"></i>
          <span><strong>Tipp:</strong> Zeile anklicken, dann mit <kbd class="bg-dark text-white px-1.5 py-0.5 rounded">Shift</kbd> + <kbd class="bg-dark text-white px-1.5 py-0.5 rounded">↓</kbd>/<kbd class="bg-dark text-white px-1.5 py-0.5 rounded">↑</kbd> Bereich markieren, <kbd class="bg-dark text-white px-1.5 py-0.5 rounded">Ctrl</kbd> + <kbd class="bg-dark text-white px-1.5 py-0.5 rounded">↓</kbd>/<kbd class="bg-dark text-white px-1.5 py-0.5 rounded">↑</kbd> hinzufügen, <kbd class="bg-dark text-white px-1.5 py-0.5 rounded">Leertaste</kbd> zum Auswählen.</span>
        </div>
        <button type="button" class="btn btn-link btn-sm text-decoration-none p-0 text-primary fw-semibold" onclick="bhOpenJournalHelpModal()" title="Vollständige Übersicht der Shortcuts">
          <i class="fas fa-question-circle me-1"></i>Alle Shortcuts
        </button>
      </div>

      <!-- Kontextuelle Batch-Aktionsleiste für Mehrfachauswahl -->
      <div id="bh-journal-batch-bar" class="alert alert-primary d-flex justify-content-between align-items-center py-2 px-3 mb-3 rounded-3 shadow-sm border-primary ${selectedCount > 0 ? '' : 'd-none'}" style="background: #e7f1ff; border-left: 4px solid #0d6efd;">
        <div class="d-flex align-items-center flex-wrap" style="gap: 12px;">
          <span class="fw-bold text-primary">
            <i class="fas fa-check-square me-1.5"></i>
            <span id="bh-journal-selected-count">${selectedCount}</span> Buchung(en) ausgewählt
          </span>
          <span class="badge bg-white text-dark border px-2 py-1 shadow-sm font-monospace" id="bh-journal-selected-sum">
            Total: ${fmtChf(selectedTotal)}
          </span>
        </div>
        <div class="d-flex align-items-center" style="gap: 8px;">
          <button type="button" class="btn btn-sm btn-primary shadow-sm fw-semibold" onclick="bhPrintSelectedJournalBelege()" title="Ausgewählte Buchungen als Sammelbeleg drucken / als PDF speichern">
            <i class="fas fa-print me-1"></i>Sammelbeleg drucken (<span id="bh-journal-btn-print-count">${selectedCount}</span>)
          </button>
          <button type="button" class="btn btn-sm btn-outline-secondary bg-white" onclick="bhClearJournalSelection()">
            <i class="fas fa-times me-1"></i>Auswahl aufheben
          </button>
          ${canWrite && !yearClosed ? `
          <button type="button" class="btn btn-sm btn-danger shadow-sm fw-semibold" onclick="bhConfirmDeleteSelectedJournalEntries()">
            <i class="fas fa-trash-alt me-1"></i>Ausgewählte löschen (<span id="bh-journal-btn-count">${selectedCount}</span>)
          </button>
          ` : ''}
        </div>
      </div>
      
      <div class="table-responsive" tabindex="0" role="region" aria-label="Kassabuch-Journal" style="max-height: 520px;">
        <table id="bh-journal-table" class="table table-hover align-middle bh-table mb-0 exclude-responsive">
          <thead>
            <tr>
              <th style="width: 40px;" class="text-center tk-col-select" data-col-id="select" data-col-name="Auswahl">
                <input type="checkbox" class="form-check-input cursor-pointer" id="bh-journal-select-all" aria-label="Alle sichtbaren Buchungen auswählen" onchange="bhToggleJournalSelectAll(this.checked)" title="Alle sichtbaren auswählen">
              </th>
              <th class="bh-sort-header tk-col-id" data-col-id="id" data-col-name="ID" tabindex="0" role="button" aria-sort="${col === 'id' ? (asc ? 'ascending' : 'descending') : 'none'}" onclick="bhSortJournal('id')" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();bhSortJournal('id');}">ID ${bhGetSortIndicator(col, 'id', asc)}</th>
              <th class="bh-sort-header tk-col-datum" data-col-id="datum" data-col-name="Datum" tabindex="0" role="button" aria-sort="${col === 'datum' ? (asc ? 'ascending' : 'descending') : 'none'}" onclick="bhSortJournal('datum')" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();bhSortJournal('datum');}">Datum ${bhGetSortIndicator(col, 'datum', asc)}</th>
              <th class="bh-sort-header tk-col-beleg_nr" data-col-id="beleg_nr" data-col-name="Beleg-Nr" tabindex="0" role="button" aria-sort="${col === 'beleg_nr' ? (asc ? 'ascending' : 'descending') : 'none'}" onclick="bhSortJournal('beleg_nr')" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();bhSortJournal('beleg_nr');}">Beleg-Nr ${bhGetSortIndicator(col, 'beleg_nr', asc)}</th>
              <th class="bh-sort-header tk-col-beschreibung" data-col-id="beschreibung" data-col-name="Beschreibung" tabindex="0" role="button" aria-sort="${col === 'beschreibung' ? (asc ? 'ascending' : 'descending') : 'none'}" onclick="bhSortJournal('beschreibung')" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();bhSortJournal('beschreibung');}">Beschreibung ${bhGetSortIndicator(col, 'beschreibung', asc)}</th>
              <th class="bh-sort-header tk-col-konto_soll" data-col-id="konto_soll" data-col-name="Soll-Konto" tabindex="0" role="button" aria-sort="${col === 'konto_soll' ? (asc ? 'ascending' : 'descending') : 'none'}" onclick="bhSortJournal('konto_soll')" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();bhSortJournal('konto_soll');}">Soll-Konto ${bhGetSortIndicator(col, 'konto_soll', asc)}</th>
              <th class="bh-sort-header tk-col-konto_haben" data-col-id="konto_haben" data-col-name="Haben-Konto" tabindex="0" role="button" aria-sort="${col === 'konto_haben' ? (asc ? 'ascending' : 'descending') : 'none'}" onclick="bhSortJournal('konto_haben')" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();bhSortJournal('konto_haben');}">Haben-Konto ${bhGetSortIndicator(col, 'konto_haben', asc)}</th>
              <th class="bh-sort-header text-end tk-col-betrag" data-col-id="betrag" data-col-name="Betrag" tabindex="0" role="button" aria-sort="${col === 'betrag' ? (asc ? 'ascending' : 'descending') : 'none'}" onclick="bhSortJournal('betrag')" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();bhSortJournal('betrag');}">Betrag ${bhGetSortIndicator(col, 'betrag', asc)}</th>
              <th class="bh-sort-header tk-col-buchungstyp" data-col-id="buchungstyp" data-col-name="Typ" tabindex="0" role="button" aria-sort="${col === 'buchungstyp' ? (asc ? 'ascending' : 'descending') : 'none'}" onclick="bhSortJournal('buchungstyp')" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();bhSortJournal('buchungstyp');}">Typ / Buchungstyp ${bhGetSortIndicator(col, 'buchungstyp', asc)}</th>
              <th class="text-end tk-col-aktionen" data-col-id="aktionen" data-col-name="Aktionen" style="width: 105px;">Aktion</th>
            </tr>
          </thead>
          <tbody id="bh-journal-tbody">
            ${journalRows.length > 0 ? journalRows : '<tr><td colspan="10" class="text-center text-muted py-4">Keine Buchungssätze für dieses Jahr vorhanden.</td></tr>'}
          </tbody>
        </table>
      </div>
    </div>
  `;

  const tableRespNew = container.querySelector('.table-responsive');

  // 1. Gespeicherten Suchfilter sofort wieder anwenden
  if (savedSearchQuery) {
    bhFilterJournal(savedSearchQuery);
  }

  // 2. Beleg-Verankerung: Wenn ein Beleg aktiv selektiert/fokussiert ist, diesen verlässlich sichtbar halten
  const targetFocusId = window._bhJournalFocusId || (window._bhSelectedJournalIds && window._bhSelectedJournalIds.size === 1 ? Array.from(window._bhSelectedJournalIds)[0] : null);

  const scrollTargetIntoView = () => {
    if (targetFocusId) {
      const targetRow = container.querySelector(`#bh-journal-tbody tr[data-journal-id="${targetFocusId}"]`);
      if (targetRow) {
        targetRow.scrollIntoView({ block: 'nearest', behavior: 'auto' });
        return true;
      }
    }
    return false;
  };

  if (!scrollTargetIntoView() && tableRespNew && tableScrollTop) {
    tableRespNew.scrollTop = tableScrollTop;
  }
  window.scrollTo(0, windowScrollTop);
  bhUpdateJournalMasterCheckbox();

  if (window.TableKit && typeof window.TableKit.initTable === 'function') {
    window._bhJournalTableController = window.TableKit.initTable('#bh-journal-table', {
      id: 'bh_journal',
      storageKeyWidths: 'bh_journal_widths',
      storageKeyOrder: 'bh_journal_order',
      storageKeyCols: 'bh_journal_cols',
      resizable: {
        minWidth: 40,
        columns: {
          select: { minWidth: 40, defaultWidth: 40, resizable: false },
          aktionen: { minWidth: 90, defaultWidth: 105 }
        }
      },
      reorderable: {
        lockedColumns: ['select', 'aktionen']
      },
      columnToggle: '#bh-journal-column-toggle'
    });
  }

  // Zusätzliche Absicherung nach TableKit sync (Spaltenbreiten/MutationObserver 15ms):
  if (targetFocusId) {
    setTimeout(scrollTargetIntoView, 35);
  }
};

// Hilfsfunktion: Aktualisiert die visuelle Darstellung der Selektion (Aktionsleiste & Master-Checkbox)
window.bhUpdateJournalSelectionUI = function () {
  const batchBar = document.getElementById('bh-journal-batch-bar');
  const countEl = document.getElementById('bh-journal-selected-count');
  const btnCountEl = document.getElementById('bh-journal-btn-count');
  const btnPrintCountEl = document.getElementById('bh-journal-btn-print-count');
  const sumEl = document.getElementById('bh-journal-selected-sum');

  const selectedCount = window._bhSelectedJournalIds.size;

  if (selectedCount > 0) {
    const selectedItems = (window._bhJournal || []).filter(j => window._bhSelectedJournalIds.has(Number(j.id)));
    const total = window.bhCalcJournalItemsSignedTotal ? window.bhCalcJournalItemsSignedTotal(selectedItems) : selectedItems.reduce((s, it) => s + Number(it.betrag || 0), 0);
    const fmt = (v) => window.UIFormatKit ? window.UIFormatKit.formatCurrency(v) : ('CHF ' + Number(v).toFixed(2));

    if (batchBar) batchBar.classList.remove('d-none');
    if (countEl) countEl.textContent = selectedCount;
    if (btnCountEl) btnCountEl.textContent = selectedCount;
    if (btnPrintCountEl) btnPrintCountEl.textContent = selectedCount;
    if (sumEl) sumEl.textContent = 'Total: ' + fmt(total);
  } else {
    if (batchBar) batchBar.classList.add('d-none');
  }

  bhUpdateJournalMasterCheckbox();
};

window.bhPrintSelectedJournalBelege = async function () {
  const selectedIds = Array.from(window._bhSelectedJournalIds || []);
  if (selectedIds.length === 0) {
    await window.bhAlert('Keine Auswahl', 'Bitte wähle mindestens eine Buchung aus.', 'warning');
    return;
  }
  if (typeof bhPrintJournalBeleg === 'function') {
    bhPrintJournalBeleg(selectedIds);
  }
};

// Master-Checkbox (Tri-State: checked, indeterminate, unchecked)
window.bhUpdateJournalMasterCheckbox = function () {
  const masterCheck = document.getElementById('bh-journal-select-all');
  if (!masterCheck) return;

  const visibleRows = Array.from(document.querySelectorAll('#bh-journal-tbody tr[data-journal-id]:not(.d-none)'));
  if (visibleRows.length === 0) {
    masterCheck.checked = false;
    masterCheck.indeterminate = false;
    return;
  }

  let visibleCheckedCount = 0;
  visibleRows.forEach(row => {
    const id = Number(row.getAttribute('data-journal-id'));
    if (window._bhSelectedJournalIds.has(id)) {
      visibleCheckedCount++;
    }
  });

  if (visibleCheckedCount === 0) {
    masterCheck.checked = false;
    masterCheck.indeterminate = false;
  } else if (visibleCheckedCount === visibleRows.length) {
    masterCheck.checked = true;
    masterCheck.indeterminate = false;
  } else {
    masterCheck.checked = false;
    masterCheck.indeterminate = true;
  }
};

// Hilfsfunktion: Setzt die visuelle und Status-Selektion einer einzelnen Zeile
window.bhSetJournalRowVisual = function (row, id, isSelected) {
  const numId = Number(id);
  if (isSelected) {
    window._bhSelectedJournalIds.add(numId);
    if (row) row.classList.add('bh-row-selected');
  } else {
    window._bhSelectedJournalIds.delete(numId);
    if (row) row.classList.remove('bh-row-selected');
  }
  if (row) {
    const cb = row.querySelector('.bh-journal-check');
    if (cb) cb.checked = isSelected;
  }
};

// Bereichsauswahl zwischen Anker und Ziel-Zeile
window.bhSelectJournalRange = function (targetId) {
  const visibleRows = Array.from(document.querySelectorAll('#bh-journal-tbody tr[data-journal-id]:not(.d-none)'));
  if (visibleRows.length === 0) return;

  const numTargetId = Number(targetId);
  const anchorId = (window._bhJournalAnchorId !== null)
    ? window._bhJournalAnchorId
    : (window._bhLastCheckedJournalId !== null ? window._bhLastCheckedJournalId : Number(visibleRows[0].getAttribute('data-journal-id')));

  const startIdx = visibleRows.findIndex(r => Number(r.getAttribute('data-journal-id')) === anchorId);
  const targetIdx = visibleRows.findIndex(r => Number(r.getAttribute('data-journal-id')) === numTargetId);

  if (startIdx === -1 || targetIdx === -1) return;

  const min = Math.min(startIdx, targetIdx);
  const max = Math.max(startIdx, targetIdx);

  for (let i = 0; i < visibleRows.length; i++) {
    const rId = Number(visibleRows[i].getAttribute('data-journal-id'));
    const inRange = (i >= min && i <= max);
    window.bhSetJournalRowVisual(visibleRows[i], rId, inRange);
  }

  window._bhJournalFocusId = numTargetId;
  window._bhLastCheckedJournalId = numTargetId;
  window.bhUpdateJournalSelectionUI();
};

// Klick auf Tabellenzeile zum Auswählen
window.bhHandleJournalRowClick = function (event, id) {
  if (event.target.closest('a, button, input, select')) return;
  const numId = Number(id);
  const targetRow = document.querySelector(`#bh-journal-tbody tr[data-journal-id="${numId}"]`);
  if (targetRow) {
    targetRow.focus({ preventScroll: true });
  }

  const visibleRows = Array.from(document.querySelectorAll('#bh-journal-tbody tr[data-journal-id]:not(.d-none)'));

  // Shift + Klick: Bereich markieren
  if (event.shiftKey && (window._bhJournalAnchorId !== null || window._bhLastCheckedJournalId !== null)) {
    window.bhSelectJournalRange(numId);
    return;
  }

  // Ctrl / Cmd + Klick: Zeile toggeln (Mehrfachauswahl ergänzen)
  if (event.ctrlKey || event.metaKey) {
    const isSelected = window._bhSelectedJournalIds.has(numId);
    if (targetRow) {
      window.bhSetJournalRowVisual(targetRow, numId, !isSelected);
    }
    window._bhJournalAnchorId = numId;
    window._bhJournalFocusId = numId;
    window._bhLastCheckedJournalId = numId;
    window.bhUpdateJournalSelectionUI();
    return;
  }

  // Normaler Mausklick ohne Modifikatortasten:
  // Zeile als Startpunkt auswählen (ersetzt vorherige Auswahl für saubere Bereichsnavigation)
  for (let i = 0; i < visibleRows.length; i++) {
    const rId = Number(visibleRows[i].getAttribute('data-journal-id'));
    window.bhSetJournalRowVisual(visibleRows[i], rId, rId === numId);
  }
  window._bhJournalAnchorId = numId;
  window._bhJournalFocusId = numId;
  window._bhLastCheckedJournalId = numId;
  window.bhUpdateJournalSelectionUI();
};

// Einzelne Zeile über Checkbox toggeln
window.bhToggleJournalRow = function (id, isChecked, event) {
  const numId = Number(id);
  if (event && event.shiftKey && (window._bhJournalAnchorId !== null || window._bhLastCheckedJournalId !== null)) {
    window.bhSelectJournalRange(numId);
    return;
  }
  const targetRow = document.querySelector(`#bh-journal-tbody tr[data-journal-id="${numId}"]`);
  if (targetRow) {
    window.bhSetJournalRowVisual(targetRow, numId, isChecked);
  }
  window._bhJournalAnchorId = numId;
  window._bhJournalFocusId = numId;
  window._bhLastCheckedJournalId = numId;
  window.bhUpdateJournalSelectionUI();
};

// Zentrale Prüfung, ob der Buchhaltungs-Journal-Tastatur-Handler das Event übernehmen darf
window.bhShouldHandleJournalKeyDown = function (event) {
  if (!event) return false;
  const viewEl = document.getElementById('view-buchhaltung');
  if (!viewEl || !viewEl.classList.contains('active')) return false;
  if (window._bhActiveTab !== 'journal') return false;
  if (document.querySelector('.modal.show')) return false;
  if (event.isComposing || event.keyCode === 229) return false;

  const isEditableTarget = (el) => {
    if (!el || el.nodeType !== 1) return false;
    if (el.isContentEditable) return true;
    if (typeof el.closest === 'function') {
      if (el.closest('[contenteditable="true"], [contenteditable=""], .club-wysiwyg-content')) return true;
      if (el.closest('input:not(.bh-journal-check), textarea, select')) return true;
    }
    return false;
  };
  if (isEditableTarget(event.target) || isEditableTarget(document.activeElement)) {
    return false;
  }

  const t = event.target;
  const isRoot = (t === document.body || t === document.documentElement || t === document || t === window);
  const inModule = Boolean(t && t.nodeType === 1 && viewEl.contains(t));
  return inModule || isRoot;
};

// Tastaturnavigation für das Kassabuch-Journal:
// Pfeil Runter / Rauf, Shift + Pfeiltasten, Ctrl + Pfeiltasten, Leertaste, Strg+A, Escape
window.bhHandleJournalKeyDown = function (event) {
  if (!window.bhShouldHandleJournalKeyDown(event)) {
    return;
  }

  const key = event.key;
  if (!['ArrowDown', 'ArrowUp', ' ', 'Spacebar', 'a', 'A', 'Escape'].includes(key)) {
    return;
  }

  const visibleRows = Array.from(document.querySelectorAll('#bh-journal-tbody tr[data-journal-id]:not(.d-none)'));
  if (visibleRows.length === 0) return;

  // Escape: Gesamte Auswahl aufheben
  if (key === 'Escape') {
    event.preventDefault();
    window.bhClearJournalSelection();
    return;
  }

  // Strg + A / Cmd + A: Alle sichtbaren Zeilen markieren
  if ((event.ctrlKey || event.metaKey) && (key === 'a' || key === 'A')) {
    event.preventDefault();
    window.bhToggleJournalSelectAll(true);
    return;
  }

  // Leertaste: Auswahl der fokussierten Zeile toggeln
  if (key === ' ' || key === 'Spacebar') {
    event.preventDefault();
    let currIdx = -1;
    if (window._bhJournalFocusId !== null) {
      currIdx = visibleRows.findIndex(r => Number(r.getAttribute('data-journal-id')) === window._bhJournalFocusId);
    }
    if (currIdx === -1) {
      currIdx = visibleRows.indexOf(document.activeElement.closest('tr[data-journal-id]'));
    }
    if (currIdx !== -1) {
      const r = visibleRows[currIdx];
      const rId = Number(r.getAttribute('data-journal-id'));
      const isSel = window._bhSelectedJournalIds.has(rId);
      window.bhSetJournalRowVisual(r, rId, !isSel);
      window._bhJournalAnchorId = rId;
      window._bhJournalFocusId = rId;
      window._bhLastCheckedJournalId = rId;
      window.bhUpdateJournalSelectionUI();
    }
    return;
  }

  // Pfeil runter / Pfeil rauf
  if (key === 'ArrowDown' || key === 'ArrowUp') {
    event.preventDefault();
    const dir = key === 'ArrowDown' ? 1 : -1;

    let currIdx = -1;
    if (window._bhJournalFocusId !== null) {
      currIdx = visibleRows.findIndex(r => Number(r.getAttribute('data-journal-id')) === window._bhJournalFocusId);
    }
    if (currIdx === -1) {
      currIdx = visibleRows.indexOf(document.activeElement.closest('tr[data-journal-id]'));
    }
    if (currIdx === -1) {
      const firstSelectedId = Array.from(window._bhSelectedJournalIds)[0];
      if (firstSelectedId) {
        currIdx = visibleRows.findIndex(r => Number(r.getAttribute('data-journal-id')) === Number(firstSelectedId));
      }
    }
    if (currIdx === -1) {
      currIdx = dir === 1 ? 0 : visibleRows.length - 1;
    }

    const nextIdx = Math.max(0, Math.min(visibleRows.length - 1, currIdx + dir));
    const nextRow = visibleRows[nextIdx];
    const nextId = Number(nextRow.getAttribute('data-journal-id'));

    if (event.shiftKey) {
      // Shift + Pfeiltaste: Bereichsauswahl dynamisch vergrössern / verkleinern
      let anchorIdx = -1;
      if (window._bhJournalAnchorId !== null) {
        anchorIdx = visibleRows.findIndex(r => Number(r.getAttribute('data-journal-id')) === window._bhJournalAnchorId);
      }
      if (anchorIdx === -1) {
        anchorIdx = currIdx;
        window._bhJournalAnchorId = Number(visibleRows[currIdx].getAttribute('data-journal-id'));
      }

      const min = Math.min(anchorIdx, nextIdx);
      const max = Math.max(anchorIdx, nextIdx);

      for (let i = 0; i < visibleRows.length; i++) {
        const rId = Number(visibleRows[i].getAttribute('data-journal-id'));
        const inRange = (i >= min && i <= max);
        window.bhSetJournalRowVisual(visibleRows[i], rId, inRange);
      }
      window._bhJournalFocusId = nextId;
      window._bhLastCheckedJournalId = nextId;
    } else if (event.ctrlKey || event.metaKey) {
      // Ctrl + Pfeiltaste: Zusätzliche Zeile zur Auswahl hinzufügen (wie vom User gewünscht)
      window.bhSetJournalRowVisual(nextRow, nextId, true);
      window._bhJournalFocusId = nextId;
      window._bhLastCheckedJournalId = nextId;
      if (window._bhJournalAnchorId === null) {
        window._bhJournalAnchorId = nextId;
      }
    } else {
      // Pfeiltaste ohne Modifikator: Auswahl bewegt sich mit Cursor
      for (let i = 0; i < visibleRows.length; i++) {
        const rId = Number(visibleRows[i].getAttribute('data-journal-id'));
        window.bhSetJournalRowVisual(visibleRows[i], rId, rId === nextId);
      }
      window._bhJournalAnchorId = nextId;
      window._bhJournalFocusId = nextId;
      window._bhLastCheckedJournalId = nextId;
    }

    nextRow.focus({ preventScroll: true });
    nextRow.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    window.bhUpdateJournalSelectionUI();
  }
};

// Globaler Tastatur-Listener für den Journal-Tab (einmalig registrieren)
if (!window._bhJournalKeydownListenerAttached) {
  window._bhJournalKeydownListenerAttached = true;
  window.addEventListener('keydown', function (event) {
    if (window.bhShouldHandleJournalKeyDown(event)) {
      window.bhHandleJournalKeyDown(event);
    }
  });
}

// "Alle sichtbaren auswählen" Umschalter
window.bhToggleJournalSelectAll = function (isChecked) {
  const visibleRows = Array.from(document.querySelectorAll('#bh-journal-tbody tr[data-journal-id]:not(.d-none)'));

  visibleRows.forEach(row => {
    const id = Number(row.getAttribute('data-journal-id'));
    window.bhSetJournalRowVisual(row, id, isChecked);
  });

  if (isChecked && visibleRows.length > 0) {
    window._bhJournalAnchorId = Number(visibleRows[0].getAttribute('data-journal-id'));
    window._bhJournalFocusId = Number(visibleRows[visibleRows.length - 1].getAttribute('data-journal-id'));
    window._bhLastCheckedJournalId = window._bhJournalFocusId;
  } else {
    window._bhJournalAnchorId = null;
    window._bhJournalFocusId = null;
    window._bhLastCheckedJournalId = null;
  }

  window.bhUpdateJournalSelectionUI();
};

// Auswahl vollständig leeren
window.bhClearJournalSelection = function () {
  window._bhSelectedJournalIds.clear();
  window._bhLastCheckedJournalId = null;
  window._bhJournalAnchorId = null;
  window._bhJournalFocusId = null;

  document.querySelectorAll('#bh-journal-tbody tr[data-journal-id]').forEach(row => {
    row.classList.remove('bh-row-selected');
    const cb = row.querySelector('.bh-journal-check');
    if (cb) cb.checked = false;
  });

  window.bhUpdateJournalSelectionUI();
};

// Modal: Hilfe zu Tastaturkürzeln & Zeilenauswahl im Kassabuch-Journal
window.bhOpenJournalHelpModal = function () {
  let modalEl = document.getElementById('bhModalJournalHelp');
  if (!modalEl) {
    modalEl = document.createElement('div');
    modalEl.id = 'bhModalJournalHelp';
    modalEl.className = 'modal fade';
    modalEl.tabIndex = -1;
    modalEl.setAttribute('aria-hidden', 'true');
    modalEl.setAttribute('aria-labelledby', 'bh-journal-help-title');
    document.body.appendChild(modalEl);
  }

  modalEl.innerHTML = `
    <div class="modal-dialog modal-dialog-centered modal-lg modal-dialog-scrollable">
      <div class="modal-content shadow-lg border-0 rounded-4">
        <div class="modal-header bg-primary text-white py-3">
          <h5 class="modal-title fw-bold" id="bh-journal-help-title">
            <i class="fas fa-keyboard me-2"></i>Tastaturkürzel & Schnellauswahl im Kassabuch
          </h5>
          <button type="button" class="btn-close btn-close-white" data-bs-dismiss="modal" aria-label="Schliessen"></button>
        </div>
        <div class="modal-body p-4">
          <p class="text-muted small mb-3">
            Im Kassabuch-Journal können Buchungen schnell und effizient mit der Tastatur oder der Maus markiert und als Stapel bearbeitet werden:
          </p>
          <div class="table-responsive" tabindex="0" role="region" aria-label="Übersicht der Tastaturkürzel">
            <table class="table table-bordered table-hover align-middle mb-0 small exclude-responsive">
              <thead class="table-light">
                <tr>
                  <th style="width: 240px;">Tastenkürzel / Maus</th>
                  <th>Aktion / Funktion</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td><span class="badge bg-secondary font-monospace">Mausklick</span> auf Zeile</td>
                  <td><strong>Startpunkt setzen:</strong> Wählt die Buchung aus und setzt den Anker für die Tastaturnavigation.</td>
                </tr>
                <tr>
                  <td><kbd class="bg-dark text-white px-1.5 py-0.5 rounded">Shift</kbd> + <kbd class="bg-dark text-white px-1.5 py-0.5 rounded">↓</kbd> / <kbd class="bg-dark text-white px-1.5 py-0.5 rounded">↑</kbd></td>
                  <td><strong>Bereichsauswahl:</strong> Erweitert oder verkleinert die Auswahl dynamisch zeilenweise ausgehend vom Startpunkt.</td>
                </tr>
                <tr>
                  <td><kbd class="bg-dark text-white px-1.5 py-0.5 rounded">Ctrl</kbd> + <kbd class="bg-dark text-white px-1.5 py-0.5 rounded">↓</kbd> / <kbd class="bg-dark text-white px-1.5 py-0.5 rounded">↑</kbd></td>
                  <td><strong>Zeile hinzufügen:</strong> Gezieltes Hinzufügen der nachfolgenden Zeile zur Auswahl.</td>
                </tr>
                <tr>
                  <td><kbd class="bg-dark text-white px-1.5 py-0.5 rounded">Shift</kbd> + <span class="badge bg-secondary font-monospace">Mausklick</span></td>
                  <td><strong>Blockauswahl:</strong> Markiert alle Zeilen zwischen der vorherigen und der angeklickten Zeile.</td>
                </tr>
                <tr>
                  <td><kbd class="bg-dark text-white px-1.5 py-0.5 rounded">Ctrl</kbd> + <span class="badge bg-secondary font-monospace">Mausklick</span></td>
                  <td><strong>Einzelzeile umschalten:</strong> Wählt die Zeile an oder ab, ohne bestehende Markierungen zu verwerfen.</td>
                </tr>
                <tr>
                  <td><kbd class="bg-dark text-white px-1.5 py-0.5 rounded">↓</kbd> / <kbd class="bg-dark text-white px-1.5 py-0.5 rounded">↑</kbd> <em>(ohne Zusatztaste)</em></td>
                  <td><strong>Zeilenweise navigieren:</strong> Verschiebt die Auswahl schrittweise auf die nächste Zeile.</td>
                </tr>
                <tr>
                  <td><kbd class="bg-dark text-white px-1.5 py-0.5 rounded">Leertaste</kbd></td>
                  <td><strong>Auswahl umschalten:</strong> Schaltet die Markierung der aktuell fokussierten Zeile ein oder aus.</td>
                </tr>
                <tr>
                  <td><kbd class="bg-dark text-white px-1.5 py-0.5 rounded">Ctrl</kbd> + <kbd class="bg-dark text-white px-1.5 py-0.5 rounded">A</kbd></td>
                  <td><strong>Alles auswählen:</strong> Markiert alle aktuell sichtbaren Buchungssätze.</td>
                </tr>
                <tr>
                  <td><kbd class="bg-dark text-white px-1.5 py-0.5 rounded">Escape</kbd></td>
                  <td><strong>Auswahl aufheben:</strong> Hebt alle bestehenden Markierungen auf.</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
        <div class="modal-footer bg-light border-0 py-2.5 rounded-bottom-4">
          <button type="button" class="btn btn-secondary btn-sm fw-bold px-3 shadow-sm" data-bs-dismiss="modal">Schliessen</button>
        </div>
      </div>
    </div>
  `;

  const modal = bootstrap.Modal.getOrCreateInstance(modalEl);
  modal.show();
};

// Hilfsfunktion: Sucht den Kontonamen anhand der Nummer
window.getAccountNameByCode = function (code) {
  const acc = window._bhKontenrahmen.find(a => String(a.konto).trim() === String(code).trim());
  return acc ? acc.bezeichnung : 'Unbekannt';
};

// Live filter im Journal
window.bhFilterJournal = function (query) {
  window._bhSavedJournalSearchQuery = query || '';
  const q = String(query || '').toLowerCase().trim();
  const rows = document.querySelectorAll('#bh-journal-tbody tr[data-journal-id]');

  rows.forEach(row => {
    const text = row.textContent.toLowerCase();
    if (text.includes(q)) {
      row.classList.remove('d-none');
    } else {
      row.classList.add('d-none');
    }
  });

  bhUpdateJournalMasterCheckbox();
};

// Zeilen-Klick Handler für Kontenrahmen
window.bhHandleAccountRowClick = function (event, konto, rowIndex) {
  if (event.target.closest('a, button, input, select')) return;
  if (!(window.bhCanWrite ? window.bhCanWrite() : false)) return;
  if (typeof window.bhOpenKontoModal === 'function') {
    window.bhOpenKontoModal(konto, rowIndex);
  }
};

// RENDERING: TAB 3 – KONTENRAHMEN & BUDGET
window.renderTabKontenrahmen = function (container) {
  const canWrite = typeof window.bhCanWrite === 'function' ? window.bhCanWrite() : (typeof hasWriteAccess === 'function' ? hasWriteAccess('buchhaltung') : false);
  let sortedKonten = [...window._bhKontenrahmen];
  const col = window._bhKontenSortCol;
  const asc = window._bhKontenSortAsc;

  sortedKonten.sort((a, b) => {
    let valA, valB;
    if (col === '_veraenderung' || col === '_endsaldo') {
      valA = Number(a[col] || 0);
      valB = Number(b[col] || 0);
    } else if (col === 'eroeffnungssaldo') {
      valA = Number(a._dynamicEroeffnungssaldo || 0);
      valB = Number(b._dynamicEroeffnungssaldo || 0);
    } else if (col === 'budget') {
      const catA = bhGetAccountCategory(a);
      const catB = bhGetAccountCategory(b);
      const isSuccessA = catA.main === 'Ertrag' || catA.main === 'Aufwand';
      const isSuccessB = catB.main === 'Ertrag' || catB.main === 'Aufwand';
      const budA = isSuccessA ? window._bhBudget.find(x => String(x.konto).trim() === String(a.konto).trim()) : null;
      const budB = isSuccessB ? window._bhBudget.find(x => String(x.konto).trim() === String(b.konto).trim()) : null;
      valA = Number(budA ? (budA['budget_' + window._bhYear] || 0) : 0);
      valB = Number(budB ? (budB['budget_' + window._bhYear] || 0) : 0);
    } else if (col === 'konto') {
      valA = Number(a.konto || 0);
      valB = Number(b.konto || 0);
    } else {
      valA = String(a[col] || '').toLowerCase();
      valB = String(b[col] || '').toLowerCase();
    }

    if (valA < valB) return asc ? -1 : 1;
    if (valA > valB) return asc ? 1 : -1;
    return 0;
  });

  let totalBudgetErtrag = 0;
  let totalBudgetAufwand = 0;
  let hasAnyBudget = false;

  const tableRows = sortedKonten.map(acc => {
    let classLabel = 'Aktiven';
    let classColor = 'bg-primary';
    const cat = bhGetAccountCategory(acc);
    if (cat.main === 'Passiven') { classLabel = 'Passiven'; classColor = 'bg-secondary'; }
    if (cat.main === 'Ertrag') { classLabel = 'Ertrag'; classColor = 'bg-success'; }
    if (cat.main === 'Aufwand') { classLabel = 'Aufwand'; classColor = 'bg-danger'; }
    if (cat.main === 'Abschluss') { classLabel = 'Abschluss'; classColor = 'bg-dark'; }

    const isSuccessAccount = (cat.main === 'Ertrag' || cat.main === 'Aufwand');
    const bud = isSuccessAccount ? window._bhBudget.find(b => String(b.konto).trim() === String(acc.konto).trim()) : null;
    const budgetVal = bud ? Number(bud['budget_' + window._bhYear] || 0) : 0;
    if (isSuccessAccount && budgetVal !== 0) {
      hasAnyBudget = true;
      if (cat.main === 'Ertrag') totalBudgetErtrag += budgetVal;
      if (cat.main === 'Aufwand') totalBudgetAufwand += budgetVal;
    }

    const safeKonto = bhEscHtml(acc.konto);
    const safeKontoJs = bhEscJs(acc.konto);

    return `
      <tr class="bh-account-row" ${canWrite ? `onclick="bhHandleAccountRowClick(event, '${safeKontoJs}', ${acc._rowIndex || 'null'})" title="Klicken zum Bearbeiten von Konto ${safeKonto}"` : ''}>
        <td data-col-id="konto" class="tk-col-konto"><a href="#" onclick="event.stopPropagation(); bhOpenKontoauszugModal('${safeKontoJs}'); return false;" class="bh-konto-badge text-primary text-decoration-none" title="Kontoauszug anzeigen">${safeKonto}</a></td>
        <td data-col-id="bezeichnung" class="fw-bold text-dark tk-col-bezeichnung">${bhEscHtml(acc.bezeichnung)}</td>
        <td data-col-id="klasse" class="tk-col-klasse"><span class="badge ${classColor} opacity-75">${bhEscHtml(classLabel)}</span></td>
        <td data-col-id="eroeffnungssaldo" class="text-end text-muted tk-col-eroeffnungssaldo">${fmtChf(acc._dynamicEroeffnungssaldo)}</td>
        <td data-col-id="veraenderung" class="text-end ${acc._veraenderung >= 0 ? 'text-success' : 'text-danger'} tk-col-veraenderung">
          ${acc._veraenderung >= 0 ? '+' : ''}${fmtChf(acc._veraenderung)}
        </td>
        <td data-col-id="endsaldo" class="text-end fw-bold text-primary tk-col-endsaldo">${fmtChf(acc._endsaldo)}</td>
        <td data-col-id="budget" class="text-end fw-semibold text-secondary tk-col-budget">${isSuccessAccount && budgetVal !== 0 ? fmtChf(budgetVal) : '–'}</td>
        <td data-col-id="aktionen" class="text-end tk-col-aktionen" style="white-space: nowrap;">
          ${canWrite ? `
          <button type="button" class="bh-edit-btn" onclick="event.stopPropagation(); bhOpenKontoModal('${safeKontoJs}', ${acc._rowIndex || 'null'})" title="Konto bearbeiten" aria-label="Konto ${safeKonto} bearbeiten">
            <i class="fas fa-edit"></i>
          </button>
          <button type="button" class="bh-edit-btn text-danger ms-1" onclick="event.stopPropagation(); bhDeleteKonto('${safeKontoJs}')" title="Konto löschen" aria-label="Konto ${safeKonto} löschen">
            <i class="fas fa-trash-alt"></i>
          </button>
          ` : ''}
        </td>
      </tr>
    `;
  }).join('');

  const invVkKonto = localStorage.getItem('inventar_preferred_haben_konto_verkauf') || '8121';
  const invDpKonto = localStorage.getItem('inventar_preferred_haben_konto_depot') || '2030';

  container.innerHTML = `
    <div class="bh-report-section border border-light shadow-sm">
      <div class="d-flex justify-content-between align-items-center mb-3 flex-wrap" style="gap:10px;">
        <h4 class="fw-bold text-primary mb-0"><i class="fas fa-university me-2"></i>KMU-Kontenrahmen & Budget (${window._bhYear})</h4>
        <div class="d-flex align-items-center flex-wrap" style="gap: 10px;">
          ${canWrite ? `
          <button type="button" class="btn btn-sm btn-outline-secondary fw-semibold shadow-sm me-1" onclick="bhJumpToInventarKonten()" title="Standardkonten für Inventar-Verkauf & Depots verwalten">
            <i class="fas fa-boxes me-1 text-primary"></i> Inventar-Konten
          </button>
          <button type="button" class="btn btn-sm btn-outline-success fw-bold shadow-sm me-1" onclick="bhOpenBudgetMatrixModal()">
            <i class="fas fa-calculator me-1"></i> Budget-Matrix Editor
          </button>
          <button type="button" class="btn btn-sm btn-outline-primary fw-bold shadow-sm" onclick="bhOpenKontoModal(null)">
            <i class="fas fa-plus-circle me-1"></i> Konto hinzufügen
          </button>
          ` : ''}
          <div id="bh-konten-column-toggle" class="d-inline-block"></div>
          <span class="badge bg-primary px-3 py-2 rounded-2">${window._bhKontenrahmen.length} Konten</span>
        </div>
      </div>

      <div class="alert alert-light border d-flex justify-content-between align-items-center py-2 px-3 mb-2 rounded-2 shadow-xs" style="background-color: #f8fafc;">
        <div class="small text-muted d-flex align-items-center flex-wrap gap-2">
          <span><i class="fas fa-boxes text-primary me-1"></i><strong>Inventar-Kontierung:</strong></span>
          <span>Verkauf (Ertrag): <span class="badge bg-white text-dark border font-monospace">${escapeHtml(invVkKonto)}</span></span>
          <span>•</span>
          <span>Kautionen (Passiven): <span class="badge bg-white text-dark border font-monospace">${escapeHtml(invDpKonto)}</span></span>
        </div>
        <button type="button" class="btn btn-sm btn-outline-primary py-0 px-2 fw-semibold" style="font-size: 11px;" onclick="bhJumpToInventarKonten()" title="Zu den Inventar-Kontoeinstellungen wechseln">
          <i class="fas fa-external-link-alt me-1"></i>In Inventar anpassen
        </button>
      </div>

      ${(() => {
        const budgetResult = totalBudgetErtrag - totalBudgetAufwand;
        const resultClass = budgetResult >= 0 ? 'text-success' : 'text-danger';
        return `
      <div class="alert alert-light border d-flex justify-content-between align-items-center py-2 px-3 mb-3 rounded-2 shadow-xs flex-wrap gap-2" style="background-color: #f8fafc;">
        <div class="small d-flex align-items-center flex-wrap gap-3">
          <span class="text-muted"><i class="fas fa-calculator text-success me-1"></i><strong>Budget ${window._bhYear}:</strong></span>
          ${hasAnyBudget ? `
            <span>Ertrag: <strong class="text-success font-monospace">${fmtChf(totalBudgetErtrag)}</strong></span>
            <span>Aufwand: <strong class="text-danger font-monospace">${fmtChf(totalBudgetAufwand)}</strong></span>
            <span>Ergebnis: <strong class="${resultClass} font-monospace">${budgetResult >= 0 ? '+' : ''}${fmtChf(budgetResult)}</strong></span>
          ` : `
            <span class="text-muted fst-italic">Für ${window._bhYear} ist noch kein Budget erfasst.</span>
          `}
        </div>
        ${canWrite ? `
        <button type="button" class="btn btn-sm btn-outline-success py-0 px-2 fw-semibold" style="font-size: 11px;" onclick="bhOpenBudgetMatrixModal(${Number(window._bhYear)})" title="Budget-Matrix Editor für ${window._bhYear} öffnen">
          <i class="fas fa-edit me-1"></i>${hasAnyBudget ? 'Budget bearbeiten' : `Budget ${window._bhYear} erstellen`}
        </button>
        ` : ''}
      </div>`;
      })()}
      
      <div class="table-responsive" tabindex="0" role="region" aria-label="KMU-Kontenrahmen und Budget">
        <table id="bh-konten-table" class="table table-hover align-middle bh-table mb-0 exclude-responsive">
          <thead>
            <tr>
              <th class="bh-sort-header tk-col-konto" data-col-id="konto" data-col-name="Konto" tabindex="0" role="button" aria-sort="${col === 'konto' ? (asc ? 'ascending' : 'descending') : 'none'}" onclick="bhSortKonten('konto')" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();bhSortKonten('konto');}">Konto ${bhGetSortIndicator(col, 'konto', asc)}</th>
              <th class="bh-sort-header tk-col-bezeichnung" data-col-id="bezeichnung" data-col-name="Bezeichnung" tabindex="0" role="button" aria-sort="${col === 'bezeichnung' ? (asc ? 'ascending' : 'descending') : 'none'}" onclick="bhSortKonten('bezeichnung')" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();bhSortKonten('bezeichnung');}">Bezeichnung ${bhGetSortIndicator(col, 'bezeichnung', asc)}</th>
              <th class="bh-sort-header tk-col-klasse" data-col-id="klasse" data-col-name="Klassifizierung" tabindex="0" role="button" aria-sort="${col === 'klasse' ? (asc ? 'ascending' : 'descending') : 'none'}" onclick="bhSortKonten('klasse')" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();bhSortKonten('klasse');}">Klassifizierung ${bhGetSortIndicator(col, 'klasse', asc)}</th>
              <th class="bh-sort-header text-end tk-col-eroeffnungssaldo" data-col-id="eroeffnungssaldo" data-col-name="Eröffnungssaldo" tabindex="0" role="button" aria-sort="${col === 'eroeffnungssaldo' ? (asc ? 'ascending' : 'descending') : 'none'}" onclick="bhSortKonten('eroeffnungssaldo')" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();bhSortKonten('eroeffnungssaldo');}">Eröffnungssaldo ${bhGetSortIndicator(col, 'eroeffnungssaldo', asc)}</th>
              <th class="bh-sort-header text-end tk-col-veraenderung" data-col-id="veraenderung" data-col-name="Veränderung" tabindex="0" role="button" aria-sort="${col === '_veraenderung' ? (asc ? 'ascending' : 'descending') : 'none'}" onclick="bhSortKonten('_veraenderung')" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();bhSortKonten('_veraenderung');}">Veränderung ${bhGetSortIndicator(col, '_veraenderung', asc)}</th>
              <th class="bh-sort-header text-end tk-col-endsaldo" data-col-id="endsaldo" data-col-name="Endsaldo" tabindex="0" role="button" aria-sort="${col === '_endsaldo' ? (asc ? 'ascending' : 'descending') : 'none'}" onclick="bhSortKonten('_endsaldo')" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();bhSortKonten('_endsaldo');}">Endsaldo ${bhGetSortIndicator(col, '_endsaldo', asc)}</th>
              <th class="bh-sort-header text-end tk-col-budget" data-col-id="budget" data-col-name="Budget" tabindex="0" role="button" aria-sort="${col === 'budget' ? (asc ? 'ascending' : 'descending') : 'none'}" onclick="bhSortKonten('budget')" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();bhSortKonten('budget');}">Budget (${window._bhYear}) ${bhGetSortIndicator(col, 'budget', asc)}</th>
              <th class="text-end tk-col-aktionen" data-col-id="aktionen" data-col-name="Aktionen" style="width: 80px;">Aktion</th>
            </tr>
          </thead>
          <tbody>
            ${tableRows}
          </tbody>
        </table>
      </div>
    </div>
  `;

  if (window.TableKit && typeof window.TableKit.initTable === 'function') {
    window._bhKontenTableController = window.TableKit.initTable('#bh-konten-table', {
      id: 'bh_konten',
      storageKeyWidths: 'bh_konten_widths',
      storageKeyOrder: 'bh_konten_order',
      storageKeyCols: 'bh_konten_cols',
      resizable: {
        minWidth: 50,
        columns: {
          konto: { minWidth: 60, defaultWidth: 80 },
          aktionen: { minWidth: 70, defaultWidth: 80, resizable: false }
        }
      },
      reorderable: {
        lockedColumns: ['konto', 'aktionen']
      },
      columnToggle: '#bh-konten-column-toggle'
    });
  }
};

window.bhJumpToInventarKonten = function () {
  window._inventarRequestedTab = 'finanzen';
  localStorage.setItem('inventar-activeTab', 'finanzen');
  if (typeof navTo === 'function') {
    navTo('inventar');
  } else if (typeof showView === 'function') {
    showView('inventar');
  }
  setTimeout(() => {
    if (typeof showInventarSection === 'function') {
      showInventarSection('finanzen');
      setTimeout(() => {
        const el = document.getElementById('inv-fibu-settings-card');
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'center' });
          el.classList.add('border-primary', 'shadow');
          setTimeout(() => el.classList.remove('border-primary', 'shadow'), 2200);
        }
      }, 250);
    }
  }, 350);
};
