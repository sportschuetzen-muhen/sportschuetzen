// === SUB-MODUL: MITGLIEDER - UI ===

// Injiziert modulbezogene Responsive-, Touch-, Modal- und A11y-Styles genau einmal
window.ensureMitgliederStylesOnce = function () {
  if (document.getElementById('mitglieder-responsive-styles')) return;
  const style = document.createElement('style');
  style.id = 'mitglieder-responsive-styles';
  const scope = '#view-mitglieder';
  const modals = ['#mglModalDetail', '#mglModalNeu', '#mglCloseManualFnModal', '#mglModalExport'];
  const allScopes = [scope, ...modals];
  const modalInputs = allScopes
    .map(s => `${s} input:not([type="checkbox"]):not([type="radio"]):not([type="range"]), ${s} select, ${s} textarea`)
    .join(', ');
  const modalCloseBtns = modals.map(m => `${m} .btn-close`).join(', ');
  const modalBtns = modals.map(m => `${m} .btn`).join(', ');
  const modalBodies = modals.map(m => `${m} .modal-body`).join(', ');
  const modalFooters = modals.map(m => `${m} .modal-footer`).join(', ');
  const modalDialogsNonFs = modals.filter(m => m !== '#mglModalDetail').map(m => `${m} .modal-dialog`).join(', ');
  const reducedNodes = allScopes.map(s => `${s}, ${s} *`).join(', ');

  style.textContent = `
    #view-mitglieder #mitglieder-container {
      container: mgl-workspace / inline-size;
    }

    /* Migrierte Modul-Styles (strikt auf #view-mitglieder & Modale gekapselt) */
    #view-mitglieder .mgl-stat-card {
      background: #fff; border: 1px solid rgba(0,0,0,0.06); border-radius: 12px;
      box-shadow: 0 4px 14px rgba(0,0,0,.03);
      transition: all 0.25s cubic-bezier(0.4, 0, 0.2, 1);
    }
    #view-mitglieder .mgl-stat-title { font-size: .78rem; color: #6b7280; font-weight: 600; }
    #view-mitglieder .mgl-stat-value { font-size: 1.65rem; font-weight: 700; color: #0f3a5d; font-variant-numeric: tabular-nums; }
    #view-mitglieder .mgl-profile-head,
    #mglModalDetail .mgl-profile-head {
      background: #fff; border-radius: 14px; padding: 22px;
      box-shadow: 0 8px 24px rgba(0,0,0,.06);
    }
    #view-mitglieder .mgl-avatar,
    #mglModalDetail .mgl-avatar {
      width: 68px; height: 68px; border-radius: 50%;
      background: #0f3a5d; color: #fff; font-weight: 700;
      display: flex; align-items: center; justify-content: center;
      font-size: 1.35rem; flex: 0 0 auto;
    }
    #view-mitglieder .mgl-profile-name,
    #mglModalDetail .mgl-profile-name { font-size: 1.4rem; font-weight: 700; color: #111827; }
    #view-mitglieder .mgl-profile-meta,
    #mglModalDetail .mgl-profile-meta { font-size: .9rem; color: #6b7280; }
    #view-mitglieder .mgl-badge-row,
    #mglModalDetail .mgl-badge-row { display: flex; flex-wrap: wrap; gap: .45rem; margin-top: .55rem; }
    #view-mitglieder .mgl-chip,
    #mglModalDetail .mgl-chip {
      display: inline-flex; align-items: center; gap: .35rem;
      padding: .34rem .72rem; border-radius: 999px;
      font-size: .78rem; font-weight: 600;
    }
    #view-mitglieder .mgl-chip.green, #mglModalDetail .mgl-chip.green { background: #198754; color: #fff; }
    #view-mitglieder .mgl-chip.blue, #mglModalDetail .mgl-chip.blue { background: #2563eb; color: #fff; }
    #view-mitglieder .mgl-chip.gold, #mglModalDetail .mgl-chip.gold { background: #f59e0b; color: #fff; }
    #view-mitglieder .mgl-chip.gray, #mglModalDetail .mgl-chip.gray { background: #6c757d; color: #fff; }
    #view-mitglieder .mgl-chip.light, #mglModalDetail .mgl-chip.light { background: #eef2f7; color: #334155; }
    #view-mitglieder .mgl-clickable-sort { cursor: pointer; user-select: none; white-space: nowrap; }
    #view-mitglieder .mgl-sort-ind { font-size: .72rem; opacity: .7; }
    #mglModalDetail .mgl-timeline { position: relative; padding-left: 34px; }
    #mglModalDetail .mgl-timeline:before {
      content: ""; position: absolute; left: 13px; top: 0; bottom: 0; width: 2px; background: #e5e7eb;
    }
    #mglModalDetail .mgl-timeline-item { position: relative; margin-bottom: 16px; }
    #mglModalDetail .mgl-timeline-dot {
      position: absolute; left: -26px; top: 10px; width: 10px; height: 10px; border-radius: 50%;
    }
    #mglModalDetail .mgl-timeline-card {
      background: #fff; border-radius: 10px; padding: 12px 14px;
      box-shadow: 0 4px 14px rgba(0,0,0,.05);
    }
    #mglModalDetail .mgl-timeline-title { font-weight: 700; color: #111827; }
    #mglModalDetail .mgl-timeline-date { font-size: .78rem; color: #6b7280; }
    #mglModalDetail .mgl-timeline-meta { font-size: .74rem; color: #94a3b8; }
    #mglModalDetail .mgl-detail-stats {
      display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 14px;
    }
    #mglModalDetail .mgl-overview-card {
      background: #fff; border-radius: 10px; padding: 16px;
      box-shadow: 0 4px 12px rgba(0,0,0,.05);
    }
    #mglModalDetail .mgl-overview-label { font-size: .78rem; color: #6b7280; }
    #mglModalDetail .mgl-overview-value { font-size: 1.35rem; font-weight: 700; margin-top: 2px; font-variant-numeric: tabular-nums; }
    #mglModalDetail .mgl-tab-wrap .nav-link { font-weight: 600; }
    #view-mitglieder .mgl-empty,
    #mglModalDetail .mgl-empty {
      background: #fff; border-radius: 10px; padding: 28px; color: #6b7280;
      text-align: center; border: 1px dashed #d1d5db;
    }
    #view-mitglieder .cursor-pointer,
    #mglModalExport .cursor-pointer { cursor: pointer; }
    #view-mitglieder .mgl-pill-tab {
      background: white; border: 1px solid #dee2e6; border-radius: 20px;
      padding: 5px 15px; font-size: 0.82rem; font-weight: 600; color: #495057;
      transition: all 0.2s ease; cursor: pointer; display: inline-flex; align-items: center; gap: 6px;
      user-select: none;
    }
    #view-mitglieder .mgl-pill-tab.active { background: #0f3a5d; color: white; border-color: #0f3a5d; }

    /* Migrierte SSV-Import-Styles (strikt auf #view-mitglieder gekapselt) */
    #view-mitglieder .import-dropzone {
      border: 2px dashed var(--border);
      border-radius: var(--radius-lg);
      background: white;
      padding: 3rem 2rem;
      text-align: center;
      transition: var(--transition);
      cursor: pointer;
    }
    #view-mitglieder .import-dropzone.dragover {
      border-color: var(--primary);
      background: var(--primary-light);
    }
    #view-mitglieder .import-dropzone i {
      color: var(--primary);
      font-size: 3rem;
      margin-bottom: 1.2rem;
      transition: var(--transition);
    }
    #view-mitglieder .diff-row-green { background-color: #d9ead3 !important; }
    #view-mitglieder .diff-row-yellow { background-color: #fff2cc !important; }
    #view-mitglieder .diff-row-red { background-color: #f4cccc !important; }
    #view-mitglieder .diff-row-blue { background-color: #e1f5fe !important; }
    #view-mitglieder .diff-row-orange { background-color: #ffe0b2 !important; }
    #view-mitglieder .diff-badge {
      font-size: 0.72rem; font-weight: 700; padding: 0.25rem 0.5rem;
      border-radius: 4px; text-transform: uppercase; display: inline-block; white-space: nowrap;
    }
    #view-mitglieder .diff-badge.green { background: #2e7d32; color: white; }
    #view-mitglieder .diff-badge.yellow { background: #f57f17; color: white; }
    #view-mitglieder .diff-badge.red { background: #c2185b; color: white; }
    #view-mitglieder .diff-badge.blue { background: #0288d1; color: white; }
    #view-mitglieder .diff-badge.orange { background: #e65100; color: white; }
    #view-mitglieder .table-import-preview td { vertical-align: middle; }

    /* Tabular numerals fuer Tabellen & Badges */
    #view-mitglieder table td,
    #mglModalDetail table td,
    #view-mitglieder .badge {
      font-variant-numeric: tabular-nums;
    }

    /* Tastaturfokus (WCAG 2.2 AA) */
    #view-mitglieder .mgl-pill-tab:focus-visible,
    #view-mitglieder .mgl-clickable-sort:focus-visible,
    #mglDetailTabs .nav-link:focus-visible,
    #mglDropzone:focus-visible,
    #mglModalExport .mgl-preset-card:focus-visible,
    #view-mitglieder .table-responsive[tabindex="0"]:focus-visible,
    #mglModalDetail .table-responsive[tabindex="0"]:focus-visible,
    ${allScopes.map(s => `${s} button:focus-visible`).join(', ')} {
      outline: 2px solid var(--primary, #0f3a5d);
      outline-offset: 2px;
    }

    /* Tabellen-Scroll-Schutz & Mindestbreite gegen Spaltenquetschung auf 375px */
    #view-mitglieder .table-responsive,
    #mglModalDetail .table-responsive {
      overscroll-behavior-x: contain;
    }
    #view-mitglieder .table-responsive > table.exclude-responsive {
      min-width: 780px;
    }
    #view-mitglieder .tk-col-name,
    #view-mitglieder #mgl-jubilaeen-table [data-col-id="member"],
    #view-mitglieder #mgl-aemter-table [data-col-id="member"] {
      min-width: 170px;
    }

    /* WCAG 2.2 AA Mindestgroesse fuer kompakte Icon-/Listen-Buttons (alle Pointer) */
    #view-mitglieder .btn-sm.py-0,
    #mglModalDetail .btn-sm.py-0,
    #mglModalDetail .btn-xs {
      min-width: 28px;
      min-height: 28px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
    }

    /* Container-Query unterhalb 1200 px Desktop */
    @container mgl-workspace (inline-size < 840px) {
      #mgl-main-tabs {
        flex-wrap: nowrap !important;
        overflow-x: auto;
        max-width: 100%;
        scrollbar-width: thin;
        scroll-padding-inline: 12px;
      }
      #mgl-main-tabs .mgl-pill-tab {
        flex: 0 0 auto;
        white-space: nowrap;
      }
    }

    @media (max-width: 767.98px) {
      #mglDetailTabs {
        flex-wrap: nowrap;
        overflow-x: auto;
        max-width: 100%;
        scrollbar-width: thin;
        scroll-padding-inline: 12px;
      }
      #mglDetailTabs .nav-item,
      #mglDetailTabs .nav-link {
        flex: 0 0 auto;
        white-space: nowrap;
      }
      ${modalDialogsNonFs} {
        margin: 0.5rem;
        max-height: calc(100dvh - 1rem);
      }
      #mglModalDetail .modal-dialog {
        max-height: 100dvh;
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
      #view-mitglieder .mgl-search-wrap {
        width: 100% !important;
      }
      #view-mitglieder .import-dropzone {
        padding: 1.75rem 1rem;
      }
    }

    /* Projekt-Touch-Standard (44x44 px & 16 px Auto-Zoom-Schutz) strikt unter pointer: coarse */
    @media (pointer: coarse) {
      #view-mitglieder .mgl-pill-tab,
      #mglDetailTabs .nav-link,
      #view-mitglieder .btn-sm,
      #view-mitglieder .btn-group .btn,
      ${modalBtns} {
        min-height: 44px;
      }
      ${modalCloseBtns},
      #mglSortDirBtn,
      #mglBtnRefresh,
      #view-mitglieder .btn-sm.py-0,
      #view-mitglieder .btn-sm.rounded-circle,
      #mglModalDetail .btn-sm.py-0,
      #mglModalDetail .btn-xs {
        min-width: 44px;
        min-height: 44px;
      }
      ${modalInputs} {
        font-size: max(16px, 1rem) !important;
        min-height: 44px;
      }
    }

    @media (hover: hover) and (pointer: fine) {
      #view-mitglieder .mgl-stat-card:hover {
        transform: translateY(-3px);
        box-shadow: 0 8px 20px rgba(15, 58, 93, 0.08);
      }
      #view-mitglieder .mgl-pill-tab:hover { background: #f1f3f5; }
      #view-mitglieder .mgl-pill-tab.active:hover { background: #0f3a5d; }
      #view-mitglieder .mgl-clickable-sort:hover { opacity: .85; }
      #view-mitglieder .hover-opacity-100:hover { opacity: 1 !important; }
      #view-mitglieder .import-dropzone:hover {
        border-color: var(--primary);
        background: var(--primary-light);
      }
      #view-mitglieder .import-dropzone:hover i {
        transform: translateY(-4px);
      }
    }

    @media (prefers-reduced-motion: reduce) {
      ${reducedNodes} {
        transition-duration: 0.01ms !important;
        animation-duration: 0.01ms !important;
      }
    }
  `;
  document.head.appendChild(style);
};

// Tastaturnavigation für Haupt-Tablist (#mgl-main-tabs)
window.mglHandleMainTabsKeydown = function (event) {
  const tablist = document.getElementById('mgl-main-tabs');
  if (!tablist) return;
  const tabs = Array.from(tablist.querySelectorAll('[role="tab"]'));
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
  const nextTab = tabs[nextIdx].getAttribute('data-mgl-tab');
  if (nextTab && typeof mglSwitchTab === 'function') {
    mglSwitchTab(nextTab);
    setTimeout(() => document.querySelector(`#mgl-main-tabs [data-mgl-tab="${nextTab}"]`)?.focus(), 0);
  }
};

function renderMitgliederView(data) {
  window.ensureMitgliederStylesOnce();
  const canEdit = typeof hasWriteAccess !== 'function' || hasWriteAccess('members');
  if (_mglActiveTab === 'import' && !canEdit) {
    _mglActiveTab = 'liste';
  }
  const listTabActive = _mglActiveTab === 'liste' ? 'active' : '';
  const analyseTabActive = _mglActiveTab === 'analyse' ? 'active' : '';

  document.getElementById('mitglieder-container').innerHTML = `
    <!-- Navigation Tabs -->
    <div class="d-flex flex-wrap gap-2 mb-3 border-bottom pb-2" id="mgl-main-tabs" role="tablist" aria-label="Mitglieder-Bereiche" onkeydown="mglHandleMainTabsKeydown(event)">
      <button type="button" role="tab" data-mgl-tab="liste" aria-selected="${_mglActiveTab === 'liste' ? 'true' : 'false'}" tabindex="${_mglActiveTab === 'liste' ? '0' : '-1'}" class="mgl-pill-tab ${listTabActive}" onclick="mglSwitchTab('liste')">
        <i class="fas fa-list-ul me-1"></i> Mitgliederliste
      </button>
      <button type="button" role="tab" data-mgl-tab="jubilaeen" aria-selected="${_mglActiveTab === 'jubilaeen' ? 'true' : 'false'}" tabindex="${_mglActiveTab === 'jubilaeen' ? '0' : '-1'}" class="mgl-pill-tab ${_mglActiveTab === 'jubilaeen' ? 'active' : ''}" onclick="mglSwitchTab('jubilaeen')">
        <i class="fas fa-award me-1"></i> Jubiläen &amp; Vereinsjahre
      </button>
      <button type="button" role="tab" data-mgl-tab="analyse" aria-selected="${_mglActiveTab === 'analyse' ? 'true' : 'false'}" tabindex="${_mglActiveTab === 'analyse' ? '0' : '-1'}" class="mgl-pill-tab ${analyseTabActive}" onclick="mglSwitchTab('analyse')">
        <i class="fas fa-chart-pie me-1"></i> Mitglieder-Analyse
      </button>
      ${canEdit ? `
      <button type="button" role="tab" data-mgl-tab="import" aria-selected="${_mglActiveTab === 'import' ? 'true' : 'false'}" tabindex="${_mglActiveTab === 'import' ? '0' : '-1'}" class="mgl-pill-tab ${_mglActiveTab === 'import' ? 'active' : ''}" onclick="mglSwitchTab('import')">
        <i class="fas fa-file-upload me-1"></i> SSV-Import
      </button>` : ''}
    </div>

    <!-- AUFKLAPPBARER HINWEIS ZUR DATENPFLEGE (SSV & JAHRESBEITRAG) -->
    <div class="card border-0 shadow-xs mb-3" style="background: #f0f9ff; border-left: 4px solid #0284c7 !important; border-radius: 10px;">
      <button class="btn btn-link text-decoration-none text-start d-flex align-items-center justify-content-between w-100 px-3 py-2 text-dark"
              type="button"
              data-bs-toggle="collapse"
              data-bs-target="#mglSsvGuideCollapse"
              aria-expanded="false"
              aria-controls="mglSsvGuideCollapse"
              onclick="const ico = this.querySelector('.mgl-guide-chevron'); if (ico) ico.classList.toggle('fa-rotate-180');">
        <span class="small fw-semibold" style="color: #0369a1;">
          <i class="fas fa-circle-info me-2"></i>Hinweis zur Datenpflege: Warum sind Änderungen hier eingeschränkt? (SSV &amp; Jahresbeitrag)
        </span>
        <i class="fas fa-chevron-down small text-muted mgl-guide-chevron" style="transition: transform 0.2s ease;"></i>
      </button>
      <div class="collapse" id="mglSsvGuideCollapse">
        <div class="px-3 pb-3 pt-1 small text-dark" style="line-height: 1.55;">
          <ul class="mb-0 ps-3 d-grid gap-2">
            <li>
              <strong>Warum sind Personalien, Adressen, Lizenzen &amp; SSV-Funktionen schreibgeschützt?</strong><br>
              Der SSV (VVA-Portal) ist für Verbands-Stammdaten, Schiesslizenzen und offizielle Funktionen das führende System. Direkte Änderungen hier im Portal würden beim nächsten SSV-Import überschrieben oder zu Abweichungen mit dem Verband führen.
            </li>
            <li>
              <strong>So gehst du bei Mutationen vor:</strong><br>
              Name, Adresse, E-Mail, Telefon, Lizenzwechsel, Austritte sowie alle offiziellen Funktionen mutierst du zuerst im <strong>VVA-Portal des SSV</strong> → aktuelles <em>Mitgliederverzeichnis (.xlsx)</em> exportieren → hier im Tab <strong>«SSV-Import»</strong> hochladen und in der Vorschau freigeben.
            </li>
            <li>
              <strong>Alle Funktionen, die im SSV erfasst bzw. beendet werden müssen:</strong><br>
              <span class="text-muted">Vorstand:</span> Präsident, Vizepräsident, Kassier, Aktuar, Beisitzer, Vorstandsmitglied, Mitgliederverwalter, Schützenmeister Gewehr 50m, Schützenmeister Gewehr 10m, Juniorenleiter Gewehr 50 m, Juniorenleiter Gewehr 10 m<br>
              <span class="text-muted">Anlage:</span> Anlagewart / Verwalter<br>
              <span class="text-muted">Weitere:</span> Revisor, Fähnrich, Trainer C
            </li>
            <li>
              <strong>Direkte Auswirkung auf den Jahresbeitrag</strong> <span class="text-muted">(aktuelle Ansätze aus der Gebührenordnung):</span><br>
              • <strong>Vorstand (<code>RA001</code>):</strong> Rabatt von <span id="mglGuideFeeRA001" class="fw-semibold">wird geladen…</span> auf den Grundbeitrag (für alle oben genannten Vorstandsfunktionen; <em>nicht</em> für Revisor, Fähnrich oder Trainer C).<br>
              • <strong>Anlagewart / Verwalter (<code>RA002</code>):</strong> Gutschrift von <span id="mglGuideFeeRA002" class="fw-semibold">wird geladen…</span> (darf auch zu einer Auszahlung führen).<br>
              • <strong>Ehrenmitglied (<code>JB004</code>):</strong> Grundbeitrag <span id="mglGuideFeeJB004" class="fw-semibold">wird geladen…</span> (Lizenzen, Schützenhaus und Wettkämpfe werden regulär verrechnet).
            </li>
            <li>
              <strong>Einheitliche Gruppen im Portal (Mitglieder, Mail, Push, Umfragen, GV):</strong><br>
              • <strong>Aktiv (mit Lizenz):</strong> Alle lebenden Mitglieder mit mind. einer aktiven SSV-Lizenz (inkl. schiessender Ehrenmitglieder).<br>
              • <strong>Passiv:</strong> Passivmitglieder <em>sowie</em> im SSV als <code>Aktiv ohne Liz.</code> geführte Personen (ohne Ehrenmitglieder).<br>
              • <strong>Ehrenmitglieder:</strong> Immer in <em>Alle Mitglieder</em> und separat unter <em>Ehrenmitglieder</em>. Ehrenmitglieder ohne Lizenz erscheinen weder bei <em>Aktiv</em> noch bei <em>Passiv</em>.
            </li>
            <li>
              <strong>Was du direkt hier im Portal pflegen kannst (SSV-quellgeschützt):</strong><br>
              Im Mitglieds-Detail pflegst du ausschliesslich folgende vereinsinterne Angaben, die beim SSV-Import erhalten bleiben: <strong>Porträtfoto</strong>, <strong>IBAN / Zahlungsdaten</strong>, <strong>Rechnungsversand</strong>, <strong>«Nie mahnen»</strong> sowie im Tab <em>«Funktionen»</em> die <strong>Homepage-Sichtbarkeit</strong> aktiver Vorstandsfunktionen.
            </li>
          </ul>
        </div>
      </div>
    </div>

    <!-- TAB-INHALTE -->
    <div id="mglTabContent"></div>

    <!-- DETAIL MODAL -->
    <div class="modal fade" id="mglModalDetail" tabindex="-1" aria-labelledby="mglDetailTitle">
      <div class="modal-dialog modal-xl modal-fullscreen-lg-down modal-dialog-scrollable">
        <div class="modal-content border-0 shadow-lg position-relative">
          <div class="modal-header border-0 bg-primary text-white" style="border-radius: 8px 8px 0 0;">
            <h5 class="modal-title fw-bold" id="mglDetailTitle">Mitglied</h5>
            <button type="button" class="btn-close btn-close-white" data-bs-dismiss="modal" aria-label="Schliessen"></button>
          </div>
          <div class="modal-body p-0" id="mglDetailBody"></div>
        </div>
      </div>
    </div>

    <!-- NEU MODAL -->
    <div class="modal fade" id="mglModalNeu" tabindex="-1" aria-labelledby="mglNeuTitle">
      <div class="modal-dialog modal-lg modal-dialog-scrollable">
        <div class="modal-content">
          <div class="modal-header">
            <h5 class="modal-title fw-bold" id="mglNeuTitle">Neues Mitglied (intern)</h5>
            <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Schliessen"></button>
          </div>
          <div class="modal-body">
            <div class="alert alert-info small">
              <i class="fas fa-info-circle"></i>
              Nur für Schüler &lt;16 ohne SSV-Lizenz. Reguläre Mitglieder werden via SSV-Import erfasst.
            </div>
            <div class="row g-3">
              <div class="col-md-6">
                <label class="form-label">Vorname *</label>
                <input type="text" class="form-control" id="nmVorname">
              </div>
              <div class="col-md-6">
                <label class="form-label">Nachname *</label>
                <input type="text" class="form-control" id="nmNachname">
              </div>
              <div class="col-md-6">
                <label class="form-label">Geburtsdatum *</label>
                <input type="date" class="form-control" id="nmGeburt">
              </div>
              <div class="col-md-6">
                <label class="form-label">E-Mail</label>
                <input type="email" class="form-control" id="nmEmail">
              </div>
              <div class="col-md-6">
                <label class="form-label">Strasse</label>
                <input type="text" class="form-control" id="nmStrasse">
              </div>
              <div class="col-md-3">
                <label class="form-label">PLZ</label>
                <input type="text" class="form-control" id="nmPlz">
              </div>
              <div class="col-md-3">
                <label class="form-label">Ort</label>
                <input type="text" class="form-control" id="nmOrt">
              </div>
              <div class="col-md-6">
                <label class="form-label">Telefon</label>
                <input type="text" class="form-control" id="nmTel">
              </div>
            </div>
          </div>
          <div class="modal-footer">
            <button type="button" class="btn btn-secondary" data-bs-dismiss="modal">Abbrechen</button>
            <button type="button" class="btn btn-primary" id="mglBtnSaveNeu" onclick="mglSaveNeu()">
              <i class="fas fa-save"></i> Erstellen
            </button>
          </div>
        </div>
      </div>
    </div>
  `;

  // Render correct tab
  if (_mglActiveTab === 'liste') {
    mglRenderListe(data);
  } else if (_mglActiveTab === 'jubilaeen') {
    mglRenderJubilaeen(data);
  } else if (_mglActiveTab === 'analyse') {
    mglRenderAnalyse(data);
  } else if (_mglActiveTab === 'import') {
    mglRenderImport();
  }

  // Dynamische Beträge aus gebuehren_config für den SSV-Hinweis nachladen
  if (typeof mglLoadGuideFeeHints === 'function') {
    mglLoadGuideFeeHints();
  }

  // Safari-17.4+-sicheres horizontales Scrollen des aktiven Tabs
  const mainTablist = document.getElementById('mgl-main-tabs');
  const activeTabBtn = mainTablist?.querySelector('[role="tab"][aria-selected="true"]');
  if (mainTablist && activeTabBtn && mainTablist.scrollWidth > mainTablist.clientWidth) {
    const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const targetLeft = activeTabBtn.offsetLeft - Math.max(0, (mainTablist.clientWidth - activeTabBtn.offsetWidth) / 2);
    mainTablist.scrollTo({ left: Math.max(0, targetLeft), behavior: reduced ? 'auto' : 'smooth' });
  }
}

function mglSwitchTab(tab) {
  if (tab === 'import' && typeof hasWriteAccess === 'function' && !hasWriteAccess('members')) {
    tab = 'liste';
  }
  _mglActiveTab = tab;
  renderMitgliederView(_mglData);
  if (tab === 'liste') {
    mglFilter();
  }
}

function mglStatusBadge(m) {
  const cls = typeof window.mglClassifyMember === 'function' ? window.mglClassifyMember(m) : null;
  const seg = m._segment || (cls ? cls.segment : 'passiv');
  const isEhren = Boolean(m._istEhren || (cls && cls.isHon));
  const isAktivOhneLiz = Boolean(m._istAktivOhneLizenz || (cls && cls.isAktivOhneLizenz));
  const isU21 = typeof mglIsU21 === 'function' ? mglIsU21(m) : false;
  const u21Badge = isU21 ? ' <span class="badge bg-info text-dark ms-1" title="Nachwuchs / Jugend (U21)"><i class="fas fa-child me-1"></i>U21</span>' : '';

  if (seg === 'verstorben') return '<span class="badge bg-dark">† Verstorben</span>';
  if (isEhren) {
    const yr = m._ernennungsjahr || (m.HonoraryMemberSince ? (window.mglExtractYear ? window.mglExtractYear(m.HonoraryMemberSince) : new Date(m.HonoraryMemberSince).getFullYear()) : null);
    const yrBadge = yr && !isNaN(yr) ? ` (${yr})` : '';
    const ohneLizBadge = seg === 'ehren_ohne_lizenz'
      ? ' <span class="badge bg-light text-secondary border ms-1" title="Ehrenmitglied ohne aktive SSV-Lizenz">ohne Lizenz</span>'
      : '';
    return `<span class="badge bg-warning text-dark" title="Ehrenmitglied${yrBadge ? ' seit ' + yr : ''}"><i class="fas fa-medal me-1"></i>Ehrenmitglied${yrBadge}</span>${ohneLizBadge}${u21Badge}`;
  }
  if (seg === 'passiv') {
    const aolBadge = isAktivOhneLiz
      ? ' <span class="badge bg-light text-secondary border ms-1" title="Im SSV als Aktiv ohne Lizenz geführt – im Verein bei Passiv eingeordnet">Aktiv o. Liz.</span>'
      : '';
    return `<span class="badge bg-secondary">Passiv</span>${aolBadge}${u21Badge}`;
  }
  if (seg === 'aktiv_lizenz') return `<span class="badge bg-success">Aktiv</span>${u21Badge}`;
  return `<span class="badge bg-dark">Inaktiv</span>${u21Badge}`;
}

function mglKatBadge(kat) {
  if (!kat) return '<span class="badge bg-light text-dark">–</span>';
  const safeKat = escapeHtml(String(kat));
  if (/vorstand/i.test(kat)) return `<span class="badge bg-info text-dark">${safeKat}</span>`;
  if (/ehren/i.test(kat)) return `<span class="badge bg-warning text-dark">${safeKat}</span>`;
  if (/passiv/i.test(kat)) return `<span class="badge bg-secondary">${safeKat}</span>`;
  if (/aktiv.*a/i.test(kat)) return `<span class="badge bg-primary">${safeKat}</span>`;
  if (/aktiv.*b/i.test(kat)) return `<span class="badge" style="background:#4a90d9">${safeKat}</span>`;
  if (/junior|schüler/i.test(kat)) return `<span class="badge bg-success">${safeKat}</span>`;
  return `<span class="badge bg-secondary">${safeKat}</span>`;
}

function mglFormatLicenseBadge(licOrCat) {
  const cat = typeof licOrCat === 'string' ? licOrCat : (licOrCat?.MembershipCategory || licOrCat?.membership_category || '');
  if (!cat) return '';

  const isB = /aktiv-b/i.test(cat) || licOrCat?.LicenseCategory === 'B';
  const isAuflage = /auflage/i.test(cat);
  const is50m = /50m/i.test(cat);
  const is10m = /10m/i.test(cat);

  let label = '';
  let badgeClass = '';

  if (is50m && isAuflage) {
    label = `G50m Aufl.${isB ? ' (B)' : ' (A)'}`;
    badgeClass = 'bg-primary-subtle text-primary-emphasis border border-primary-subtle';
  } else if (is50m) {
    label = `G50m${isB ? ' (B)' : ' (A)'}`;
    badgeClass = isB ? 'bg-info-subtle text-info-emphasis border border-info-subtle' : 'bg-primary text-white';
  } else if (is10m && isAuflage) {
    label = `G10m Aufl.${isB ? ' (B)' : ' (A)'}`;
    badgeClass = 'bg-warning-subtle text-warning-emphasis border border-warning-subtle';
  } else if (is10m) {
    label = `G10m${isB ? ' (B)' : ' (A)'}`;
    badgeClass = isB ? 'bg-secondary-subtle text-secondary-emphasis border border-secondary-subtle' : 'bg-info text-dark';
  } else {
    label = cat;
    badgeClass = 'bg-light text-dark border';
  }

  return `<span class="badge ${badgeClass} font-monospace" style="font-size: 0.72rem; padding: 3px 6px;" title="${escapeHtml(cat)}">${escapeHtml(label)}</span>`;
}
window.mglFormatLicenseBadge = mglFormatLicenseBadge;

function mglFormatFunctionBadge(fn) {
  const name = typeof fn === 'string' ? fn : (fn?.OfficialFunctionCategory || fn?.official_function_category || '');
  if (!name) return '';

  let icon = 'fas fa-briefcase';
  let badgeClass = 'bg-secondary-subtle text-secondary-emphasis border border-secondary-subtle';
  let customStyle = '';

  if (/revisor/i.test(name)) {
    icon = 'fas fa-balance-scale';
    badgeClass = '';
    customStyle = 'background:#f3e8ff; color:#6b21a8; border:1px solid #d8b4fe;';
  } else if (/fähnrich|faehnrich/i.test(name)) {
    icon = 'fas fa-flag';
    badgeClass = 'bg-danger-subtle text-danger-emphasis border border-danger-subtle';
  } else if (/anlagewart|hausmeister|hauswart/i.test(name)) {
    icon = 'fas fa-tools';
    badgeClass = '';
    customStyle = 'background:#ccfbf1; color:#115e59; border:1px solid #99f6e4;';
  } else if (/präsident/i.test(name) && !/vize/i.test(name)) {
    icon = 'fas fa-crown';
    badgeClass = 'bg-warning text-dark border border-warning shadow-xs';
  } else if (/vize/i.test(name)) {
    icon = 'fas fa-user-tie';
    badgeClass = 'bg-warning-subtle text-warning-emphasis border border-warning-subtle';
  } else if (/kassier/i.test(name)) {
    icon = 'fas fa-coins';
    badgeClass = 'bg-success-subtle text-success-emphasis border border-success-subtle';
  } else if (/schützenmeister/i.test(name)) {
    icon = 'fas fa-crosshairs';
    badgeClass = 'bg-primary-subtle text-primary-emphasis border border-primary-subtle';
  } else if (/junior/i.test(name) || /leiter/i.test(name)) {
    icon = 'fas fa-graduation-cap';
    badgeClass = 'bg-info-subtle text-info-emphasis border border-info-subtle';
  } else if (/verwalter/i.test(name) || /aktuar/i.test(name)) {
    icon = 'fas fa-address-book';
    badgeClass = 'bg-info-subtle text-info-emphasis border border-info-subtle';
  }

  return `<span class="badge ${badgeClass}" style="font-size: 0.72rem; padding: 3px 7px; ${customStyle}" title="${escapeHtml(name)}"><i class="${icon} me-1"></i>${escapeHtml(name)}</span>`;
}
window.mglFormatFunctionBadge = mglFormatFunctionBadge;

function mglAltersklasseBadge(m) {
  const altersklasse = m._altersklasse || (typeof mglCalcAltersklasse === 'function' ? mglCalcAltersklasse(m.BirthDate) : '');
  if (!altersklasse) return '';
  if (altersklasse === 'U21') return '<span class="badge bg-info-subtle text-info-emphasis border border-info-subtle" style="font-size:0.68rem;" title="Nachwuchs / U21">U21</span>';
  if (altersklasse === 'Elite') return '<span class="badge bg-light text-secondary border border-light-subtle" style="font-size:0.68rem;" title="Elite (21-45 Jahre)">Elite</span>';
  if (altersklasse === 'Senior') return '<span class="badge bg-secondary-subtle text-secondary-emphasis border border-secondary-subtle" style="font-size:0.68rem;" title="Senior (46-59 Jahre)">Senior</span>';
  if (altersklasse === 'Veteran') return '<span class="badge bg-warning-subtle text-warning-emphasis border border-warning-subtle" style="font-size:0.68rem;" title="Veteran (60-69 Jahre)">Veteran</span>';
  if (altersklasse === 'Seniorveteran') return '<span class="badge bg-dark-subtle text-dark-emphasis border border-dark-subtle" style="font-size:0.68rem;" title="Seniorveteran (ab 70 Jahre)">Seniorveteran</span>';
  return '';
}
window.mglAltersklasseBadge = mglAltersklasseBadge;

function mglRenderAnalyse(data) {
  const isTrue = val => val === true || val === 1 || val === '1' || String(val).toLowerCase() === 'ja' || String(val).toLowerCase() === 'true';

  // Einheitliche Basis: alle lebenden Vereinsmitglieder (Single Source of Truth)
  const getSeg = m => m._segment || (typeof window.mglClassifyMember === 'function' ? window.mglClassifyMember(m).segment : 'passiv');
  const activeMembers = data.filter(m =>
    m._isClubMember !== undefined
      ? Boolean(m._isClubMember)
      : (typeof window.mglClassifyMember === 'function' ? window.mglClassifyMember(m).isClubMember : !isTrue(m.Deceased))
  );

  const total = activeMembers.length;
  const totalPassive = activeMembers.filter(m => getSeg(m) === 'passiv').length;
  const totalEhren = activeMembers.filter(m => Boolean(m._istEhren)).length;
  
  const femaleCount = activeMembers.filter(m => m.Gender === 'F' || m.Gender === 'W' || String(m.Gender).toLowerCase().startsWith('w')).length;
  const maleCount = activeMembers.filter(m => m.Gender === 'M' || String(m.Gender).toLowerCase().startsWith('m')).length;
  
  const femalePct = total > 0 ? Math.round((femaleCount / total) * 100) : 0;
  const malePct = total > 0 ? Math.round((maleCount / total) * 100) : 0;

  const currentYear = new Date().getFullYear();
  let junior = 0, elite = 0, senior = 0, veteran = 0, seniorveteran = 0;
  
  activeMembers.forEach(m => {
    if (!m.BirthDate) return;
    const d = new Date(m.BirthDate);
    if (isNaN(d.getTime())) return;
    const age = currentYear - d.getFullYear();
    if (age <= 20) junior++;
    else if (age <= 45) elite++;
    else if (age <= 59) senior++;
    else if (age <= 69) veteran++;
    else seniorveteran++;
  });

  const activeCount = activeMembers.length;
  const juniorPct = activeCount > 0 ? Math.round((junior / activeCount) * 100) : 0;
  const elitePct = activeCount > 0 ? Math.round((elite / activeCount) * 100) : 0;
  const seniorPct = activeCount > 0 ? Math.round((senior / activeCount) * 100) : 0;
  const veteranPct = activeCount > 0 ? Math.round((veteran / activeCount) * 100) : 0;
  const svPct = activeCount > 0 ? Math.round((seniorveteran / activeCount) * 100) : 0;

  let g50 = { total: 0, aktivA: 0, aktivB: 0, aktivAAuflage: 0, aktivBAuflage: 0 };
  let g10 = { total: 0, aktivA: 0, aktivB: 0, aktivAAuflage: 0, aktivBAuflage: 0 };
  let kombi = { total: 0, aktivA: 0, aktivB: 0, aktivAAuflage: 0, aktivBAuflage: 0 };

  activeMembers.forEach(m => {
    // Verwende vorverlegte Lizenzen aus Cache falls nicht direkt am Objekt vorhanden
    const rawLizz = m._lizenzen || window._mglLizenzenCache?.[String(m.PersonNumber)] || _mglLizenzenCache?.[String(m.PersonNumber)] || [];
    // Nur aktive Lizenzen betrachten (kein ExitDate und aktiv-Flag)
    const lizz = rawLizz.filter(l => 
      (l.IsActive === undefined || isTrue(l.IsActive)) && 
      !String(l.ExitDate || '').trim()
    );

    let hasG50 = false;
    let hasG10 = false;

    lizz.forEach(l => {
      const c = String(l.MembershipCategory || '').toLowerCase();
      if (c.includes('g50') || c.includes('50m')) hasG50 = true;
      if (c.includes('g10') || c.includes('10m')) hasG10 = true;
    });

    // 1. Distanz-Zählungen einzeln
    lizz.forEach(l => {
      const c = String(l.MembershipCategory || '').toLowerCase();
      const isA = c.includes('aktiv-a') || c.includes('aktiv a');
      const isB = c.includes('aktiv-b') || c.includes('aktiv b');
      const isAuflage = c.includes('auflage') || c.includes('aufgelegt') || c.includes('aufg');
      
      if (c.includes('g50') || c.includes('50m')) {
        g50.total++;
        if (isA && isAuflage) g50.aktivAAuflage++;
        else if (isA) g50.aktivA++;
        else if (isB && isAuflage) g50.aktivBAuflage++;
        else if (isB) g50.aktivB++;
      }
      if (c.includes('g10') || c.includes('10m')) {
        g10.total++;
        if (isA && isAuflage) g10.aktivAAuflage++;
        else if (isA) g10.aktivA++;
        else if (isB && isAuflage) g10.aktivBAuflage++;
        else if (isB) g10.aktivB++;
      }
    });

    // 2. Kombi-Zählung (wenn beides vorhanden)
    if (hasG50 && hasG10) {
      kombi.total++;
      const isA = lizz.some(l => {
        const c = String(l.MembershipCategory || '').toLowerCase();
        return c.includes('aktiv-a') || c.includes('aktiv a');
      });
      const isB = lizz.some(l => {
        const c = String(l.MembershipCategory || '').toLowerCase();
        return c.includes('aktiv-b') || c.includes('aktiv b');
      });
      const isAuflage = lizz.some(l => {
        const c = String(l.MembershipCategory || '').toLowerCase();
        return c.includes('auflage') || c.includes('aufgelegt') || c.includes('aufg');
      });

      if (isA && isAuflage) kombi.aktivAAuflage++;
      else if (isA) kombi.aktivA++;
      else if (isB && isAuflage) kombi.aktivBAuflage++;
      else if (isB) kombi.aktivB++;
    }
  });

  let licensesHtml = '';

  // Gewehr 50m (KK)
  if (g50.total > 0) {
    const g50PctA = total > 0 ? Math.round((g50.aktivA / total) * 100) : 0;
    const g50PctB = total > 0 ? Math.round((g50.aktivB / total) * 100) : 0;
    const g50PctAA = total > 0 ? Math.round((g50.aktivAAuflage / total) * 100) : 0;
    const g50PctBA = total > 0 ? Math.round((g50.aktivBAuflage / total) * 100) : 0;

    licensesHtml += `
      <div class="mb-4">
        <div class="d-flex justify-content-between mb-1 small fw-bold text-dark" style="font-size:0.9rem">
          <span>Gewehr 50m (KK)</span>
          <span>${g50.total} Lizenzen</span>
        </div>
        <div class="progress mb-2" style="height: 12px; border-radius: 6px;">
          ${g50.aktivA > 0 ? `<div class="progress-bar bg-success" style="width: ${g50PctA}%; border-right: 2px solid #fff;" title="Aktiv-A: ${g50.aktivA}"></div>` : ''}
          ${g50.aktivB > 0 ? `<div class="progress-bar bg-success" style="width: ${g50PctB}%; opacity: 0.75; border-right: 2px solid #fff;" title="Aktiv-B: ${g50.aktivB}"></div>` : ''}
          ${g50.aktivAAuflage > 0 ? `<div class="progress-bar bg-success progress-bar-striped" style="width: ${g50PctAA}%; opacity: 0.5; border-right: 2px solid #fff;" title="Aktiv-A aufgelegt: ${g50.aktivAAuflage}"></div>` : ''}
          ${g50.aktivBAuflage > 0 ? `<div class="progress-bar bg-success progress-bar-striped" style="width: ${g50PctBA}%; opacity: 0.35; border-right: 2px solid #fff;" title="Aktiv-B aufgelegt: ${g50.aktivBAuflage}"></div>` : ''}
        </div>
        <div class="d-flex flex-column gap-3 mt-3 ps-3 ms-2 border-start" style="border-left: 3px solid #dee2e6 !important;">
    `;
    
    if (g50.aktivA > 0) {
      const pct = total > 0 ? Math.round((g50.aktivA / total) * 100) : 0;
      licensesHtml += `
          <div>
            <div class="d-flex justify-content-between mb-1 small text-dark fw-semibold" style="font-size:0.8rem">
              <span>Aktiv-A</span>
              <span>${g50.aktivA} Lizenzen</span>
            </div>
            <div class="progress" style="height: 6px;">
              <div class="progress-bar bg-success" style="width: ${pct}%"></div>
            </div>
          </div>
      `;
    }
    if (g50.aktivB > 0) {
      const pct = total > 0 ? Math.round((g50.aktivB / total) * 100) : 0;
      licensesHtml += `
          <div>
            <div class="d-flex justify-content-between mb-1 small text-dark fw-semibold" style="font-size:0.8rem">
              <span>Aktiv-B</span>
              <span>${g50.aktivB} Lizenzen</span>
            </div>
            <div class="progress" style="height: 6px;">
              <div class="progress-bar bg-success" style="width: ${pct}%; opacity: 0.75;"></div>
            </div>
          </div>
      `;
    }
    if (g50.aktivAAuflage > 0) {
      const pct = total > 0 ? Math.round((g50.aktivAAuflage / total) * 100) : 0;
      licensesHtml += `
          <div>
            <div class="d-flex justify-content-between mb-1 small text-dark fw-semibold" style="font-size:0.8rem">
              <span>Aktiv-A aufgelegt</span>
              <span>${g50.aktivAAuflage} Lizenzen</span>
            </div>
            <div class="progress" style="height: 6px;">
              <div class="progress-bar bg-success progress-bar-striped" style="width: ${pct}%; opacity: 0.5;"></div>
            </div>
          </div>
      `;
    }
    if (g50.aktivBAuflage > 0) {
      const pct = total > 0 ? Math.round((g50.aktivBAuflage / total) * 100) : 0;
      licensesHtml += `
          <div>
            <div class="d-flex justify-content-between mb-1 small text-dark fw-semibold" style="font-size:0.8rem">
              <span>Aktiv-B aufgelegt</span>
              <span>${g50.aktivBAuflage} Lizenzen</span>
            </div>
            <div class="progress" style="height: 6px;">
              <div class="progress-bar bg-success progress-bar-striped" style="width: ${pct}%; opacity: 0.35;"></div>
            </div>
          </div>
      `;
    }
    
    licensesHtml += `
        </div>
      </div>
    `;
  }

  // Luftgewehr 10m
  if (g10.total > 0) {
    const g10PctA = total > 0 ? Math.round((g10.aktivA / total) * 100) : 0;
    const g10PctB = total > 0 ? Math.round((g10.aktivB / total) * 100) : 0;
    const g10PctAA = total > 0 ? Math.round((g10.aktivAAuflage / total) * 100) : 0;
    const g10PctBA = total > 0 ? Math.round((g10.aktivBAuflage / total) * 100) : 0;

    licensesHtml += `
      <div class="mb-4">
        <div class="d-flex justify-content-between mb-1 small fw-bold text-dark" style="font-size:0.9rem">
          <span>Luftgewehr 10m</span>
          <span>${g10.total} Lizenzen</span>
        </div>
        <div class="progress mb-2" style="height: 12px; border-radius: 6px;">
          ${g10.aktivA > 0 ? `<div class="progress-bar bg-primary" style="width: ${g10PctA}%; border-right: 2px solid #fff;" title="Aktiv-A: ${g10.aktivA}"></div>` : ''}
          ${g10.aktivB > 0 ? `<div class="progress-bar bg-info text-dark" style="width: ${g10PctB}%; border-right: 2px solid #fff;" title="Aktiv-B: ${g10.aktivB}"></div>` : ''}
          ${g10.aktivAAuflage > 0 ? `<div class="progress-bar bg-primary progress-bar-striped" style="width: ${g10PctAA}%; opacity: 0.5; border-right: 2px solid #fff;" title="Aktiv-A aufgelegt: ${g10.aktivAAuflage}"></div>` : ''}
          ${g10.aktivBAuflage > 0 ? `<div class="progress-bar bg-info progress-bar-striped" style="width: ${g10PctBA}%; opacity: 0.5; border-right: 2px solid #fff;" title="Aktiv-B aufgelegt: ${g10.aktivBAuflage}"></div>` : ''}
        </div>
        <div class="d-flex flex-column gap-3 mt-3 ps-3 ms-2 border-start" style="border-left: 3px solid #dee2e6 !important;">
    `;
    
    if (g10.aktivA > 0) {
      const pct = total > 0 ? Math.round((g10.aktivA / total) * 100) : 0;
      licensesHtml += `
          <div>
            <div class="d-flex justify-content-between mb-1 small text-dark fw-semibold" style="font-size:0.8rem">
              <span>Aktiv-A</span>
              <span>${g10.aktivA} Lizenzen</span>
            </div>
            <div class="progress" style="height: 6px;">
              <div class="progress-bar bg-primary" style="width: ${pct}%"></div>
            </div>
          </div>
      `;
    }
    if (g10.aktivB > 0) {
      const pct = total > 0 ? Math.round((g10.aktivB / total) * 100) : 0;
      licensesHtml += `
          <div>
            <div class="d-flex justify-content-between mb-1 small text-dark fw-semibold" style="font-size:0.8rem">
              <span>Aktiv-B</span>
              <span>${g10.aktivB} Lizenzen</span>
            </div>
            <div class="progress" style="height: 6px;">
              <div class="progress-bar bg-info" style="width: ${pct}%"></div>
            </div>
          </div>
      `;
    }
    if (g10.aktivAAuflage > 0) {
      const pct = total > 0 ? Math.round((g10.aktivAAuflage / total) * 100) : 0;
      licensesHtml += `
          <div>
            <div class="d-flex justify-content-between mb-1 small text-dark fw-semibold" style="font-size:0.8rem">
              <span>Aktiv-A aufgelegt</span>
              <span>${g10.aktivAAuflage} Lizenzen</span>
            </div>
            <div class="progress" style="height: 6px;">
              <div class="progress-bar bg-primary progress-bar-striped" style="width: ${pct}%; opacity: 0.5;"></div>
            </div>
          </div>
      `;
    }
    if (g10.aktivBAuflage > 0) {
      const pct = total > 0 ? Math.round((g10.aktivBAuflage / total) * 100) : 0;
      licensesHtml += `
          <div>
            <div class="d-flex justify-content-between mb-1 small text-dark fw-semibold" style="font-size:0.8rem">
              <span>Aktiv-B aufgelegt</span>
              <span>${g10.aktivBAuflage} Lizenzen</span>
            </div>
            <div class="progress" style="height: 6px;">
              <div class="progress-bar bg-info progress-bar-striped" style="width: ${pct}%; opacity: 0.5;"></div>
            </div>
          </div>
      `;
    }
    
    licensesHtml += `
        </div>
      </div>
    `;
  }

  // Kombiniert Gewehr 50m & 10m
  if (kombi.total > 0) {
    const kombiPctA = total > 0 ? Math.round((kombi.aktivA / total) * 100) : 0;
    const kombiPctB = total > 0 ? Math.round((kombi.aktivB / total) * 100) : 0;
    const kombiPctAA = total > 0 ? Math.round((kombi.aktivAAuflage / total) * 100) : 0;
    const kombiPctBA = total > 0 ? Math.round((kombi.aktivBAuflage / total) * 100) : 0;

    licensesHtml += `
      <div class="mb-4">
        <div class="d-flex justify-content-between mb-1 small fw-bold text-dark" style="font-size:0.9rem">
          <span>Kombiniert (50m & 10m)</span>
          <span>${kombi.total} Mitglieder</span>
        </div>
        <div class="progress mb-2" style="height: 12px; border-radius: 6px;">
          ${kombi.aktivA > 0 ? `<div class="progress-bar" style="width: ${kombiPctA}%; background-color: #6f42c1 !important; border-right: 2px solid #fff;" title="Aktiv-A: ${kombi.aktivA}"></div>` : ''}
          ${kombi.aktivB > 0 ? `<div class="progress-bar" style="width: ${kombiPctB}%; background-color: #6f42c1 !important; opacity: 0.75; border-right: 2px solid #fff;" title="Aktiv-B: ${kombi.aktivB}"></div>` : ''}
          ${kombi.aktivAAuflage > 0 ? `<div class="progress-bar progress-bar-striped" style="width: ${kombiPctAA}%; background-color: #6f42c1 !important; opacity: 0.5; border-right: 2px solid #fff;" title="Aktiv-A aufgelegt: ${kombi.aktivAAuflage}"></div>` : ''}
          ${kombi.aktivBAuflage > 0 ? `<div class="progress-bar progress-bar-striped" style="width: ${kombiPctBA}%; background-color: #6f42c1 !important; opacity: 0.35; border-right: 2px solid #fff;" title="Aktiv-B aufgelegt: ${kombi.aktivBAuflage}"></div>` : ''}
        </div>
        <div class="d-flex flex-column gap-3 mt-3 ps-3 ms-2 border-start" style="border-left: 3px solid #dee2e6 !important;">
    `;
    
    if (kombi.aktivA > 0) {
      const pct = total > 0 ? Math.round((kombi.aktivA / total) * 100) : 0;
      licensesHtml += `
          <div>
            <div class="d-flex justify-content-between mb-1 small text-dark fw-semibold" style="font-size:0.8rem">
              <span>Aktiv-A</span>
              <span>${kombi.aktivA} Lizenzen</span>
            </div>
            <div class="progress" style="height: 6px;">
              <div class="progress-bar" style="width: ${pct}%; background-color: #6f42c1 !important;"></div>
            </div>
          </div>
      `;
    }
    if (kombi.aktivB > 0) {
      const pct = total > 0 ? Math.round((kombi.aktivB / total) * 100) : 0;
      licensesHtml += `
          <div>
            <div class="d-flex justify-content-between mb-1 small text-dark fw-semibold" style="font-size:0.8rem">
              <span>Aktiv-B</span>
              <span>${kombi.aktivB} Lizenzen</span>
            </div>
            <div class="progress" style="height: 6px;">
              <div class="progress-bar" style="width: ${pct}%; background-color: #6f42c1 !important; opacity: 0.75;"></div>
            </div>
          </div>
      `;
    }
    if (kombi.aktivAAuflage > 0) {
      const pct = total > 0 ? Math.round((kombi.aktivAAuflage / total) * 100) : 0;
      licensesHtml += `
          <div>
            <div class="d-flex justify-content-between mb-1 small text-dark fw-semibold" style="font-size:0.8rem">
              <span>Aktiv-A aufgelegt</span>
              <span>${kombi.aktivAAuflage} Lizenzen</span>
            </div>
            <div class="progress" style="height: 6px;">
              <div class="progress-bar progress-bar-striped" style="width: ${pct}%; background-color: #6f42c1 !important; opacity: 0.5;"></div>
            </div>
          </div>
      `;
    }
    if (kombi.aktivBAuflage > 0) {
      const pct = total > 0 ? Math.round((kombi.aktivBAuflage / total) * 100) : 0;
      licensesHtml += `
          <div>
            <div class="d-flex justify-content-between mb-1 small text-dark fw-semibold" style="font-size:0.8rem">
              <span>Aktiv-B aufgelegt</span>
              <span>${kombi.aktivBAuflage} Lizenzen</span>
            </div>
            <div class="progress" style="height: 6px;">
              <div class="progress-bar progress-bar-striped" style="width: ${pct}%; background-color: #6f42c1 !important; opacity: 0.35;"></div>
            </div>
          </div>
      `;
    }
    
    licensesHtml += `
        </div>
      </div>
    `;
  }

  const ehrenListe = activeMembers
    .filter(m => m._istEhren)
    .sort((a, b) => String(a.HonoraryMemberSince || '').localeCompare(String(b.HonoraryMemberSince || '')));

  const vorstandListe = activeMembers
    .filter(m => Boolean(m._istVorstand))
    .sort((a, b) => String(a.LastName || '').localeCompare(String(b.LastName || '')));

  const passivListe = activeMembers
    .filter(m => getSeg(m) === 'passiv')
    .sort((a, b) => String(a.LastName || '').localeCompare(String(b.LastName || '')));

  document.getElementById('mglTabContent').innerHTML = `
    <div class="row g-3 mb-4">
      <div class="col-6 col-md-3">
        <div class="mgl-stat-card p-3 h-100 border-start border-4" style="border-left-color: #0f3a5d !important;">
          <div class="mgl-stat-title text-uppercase mb-1">Mitglieder Total</div>
          <div class="mgl-stat-value">${total}</div>
          <div class="small text-muted" style="font-size:0.7rem">Lebende Mitglieder im System</div>
        </div>
      </div>
      <div class="col-6 col-md-3">
        <div class="mgl-stat-card p-3 h-100 border-start border-4" style="border-left-color: #198754 !important;">
          <div class="mgl-stat-title text-uppercase mb-1">Aktive Lizenzierte</div>
          <div class="mgl-stat-value text-success">${activeMembers.filter(m => Number(m._aktiveLizenzenCount || 0) > 0).length}</div>
          <div class="small text-muted" style="font-size:0.7rem">Aktiv mit gültiger SSV Lizenz</div>
        </div>
      </div>
      <div class="col-6 col-md-3">
        <div class="mgl-stat-card p-3 h-100 border-start border-4" style="border-left-color: #f59e0b !important;">
          <div class="mgl-stat-title text-uppercase mb-1">Ehrenmitglieder</div>
          <div class="mgl-stat-value text-warning">${totalEhren}</div>
          <div class="small text-muted" style="font-size:0.7rem">Besondere Verdienste</div>
        </div>
      </div>
      <div class="col-6 col-md-3">
        <div class="mgl-stat-card p-3 h-100 border-start border-4" style="border-left-color: #6c757d !important;">
          <div class="mgl-stat-title text-uppercase mb-1">Passivmitglieder</div>
          <div class="mgl-stat-value text-secondary">${totalPassive}</div>
          <div class="small text-muted" style="font-size:0.7rem">Unterstützende Mitglieder</div>
        </div>
      </div>
    </div>

    <div class="row g-4 mb-4">
      <div class="col-12 col-md-6">
        <div class="card border-0 shadow-sm p-4 h-100">
          <h5 class="fw-bold mb-3 text-dark"><i class="fas fa-venus-mars text-primary me-2"></i>Geschlechterverteilung</h5>
          <div class="d-flex justify-content-between mb-2 fw-semibold small">
            <span>♂️ Männlich (${maleCount})</span>
            <span>♀️ Weiblich (${femaleCount})</span>
          </div>
          <div class="progress" style="height: 24px; border-radius: 12px; font-size: 0.8rem; font-weight: bold;">
            <div class="progress-bar" style="width: ${malePct}%; background-color: #0f3a5d;" aria-valuenow="${malePct}" aria-valuemin="0" aria-valuemax="100">${malePct}%</div>
            <div class="progress-bar bg-danger" style="width: ${femalePct}%;" aria-valuenow="${femalePct}" aria-valuemin="0" aria-valuemax="100">${femalePct}%</div>
          </div>
          
          <h5 class="fw-bold mb-3 mt-4 text-dark"><i class="fas fa-award text-primary me-2"></i>Lizenzen & Disziplinen</h5>
          <div class="d-flex flex-column gap-3">
            ${licensesHtml}
          </div>
        </div>
      </div>

      <div class="col-12 col-md-6">
        <div class="card border-0 shadow-sm p-4 h-100">
          <h5 class="fw-bold mb-3 text-dark"><i class="fas fa-birthday-cake text-primary me-2"></i>Altersstruktur (Aktive)</h5>
          
          <div class="d-flex flex-column gap-2">
            <div>
              <div class="d-flex justify-content-between mb-1 small fw-semibold">
                <span>👶 Schüler & Junioren (≤20 Jahre)</span>
                <span>${junior} (${juniorPct}%)</span>
              </div>
              <div class="progress" style="height: 10px;">
                <div class="progress-bar" style="background-color: #20c997; width: ${juniorPct}%"></div>
              </div>
            </div>
            
            <div>
              <div class="d-flex justify-content-between mb-1 small fw-semibold">
                <span>🎯 Elite / Aktiv (21–45 Jahre)</span>
                <span>${elite} (${elitePct}%)</span>
              </div>
              <div class="progress" style="height: 10px;">
                <div class="progress-bar" style="background-color: #0d6efd; width: ${elitePct}%"></div>
              </div>
            </div>
            
            <div>
              <div class="d-flex justify-content-between mb-1 small fw-semibold">
                <span>👨 Senioren (46–59 Jahre)</span>
                <span>${senior} (${seniorPct}%)</span>
              </div>
              <div class="progress" style="height: 10px;">
                <div class="progress-bar" style="background-color: #6f42c1; width: ${seniorPct}%"></div>
              </div>
            </div>
            
            <div>
              <div class="d-flex justify-content-between mb-1 small fw-semibold">
                <span>👴 Veteranen (60–69 Jahre)</span>
                <span>${veteran} (${veteranPct}%)</span>
              </div>
              <div class="progress" style="height: 10px;">
                <div class="progress-bar" style="background-color: #fd7e14; width: ${veteranPct}%"></div>
              </div>
            </div>
            
            <div>
              <div class="d-flex justify-content-between mb-1 small fw-semibold">
                <span>🏆 Seniorveteranen (≥70 Jahre)</span>
                <span>${seniorveteran} (${svPct}%)</span>
              </div>
              <div class="progress" style="height: 10px;">
                <div class="progress-bar" style="background-color: #dc3545; width: ${svPct}%"></div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>

    <div class="row g-4">
      <div class="col-12 col-lg-4">
        <div class="card border-0 shadow-sm p-4 h-100">
          <h5 class="fw-bold mb-3 text-dark text-warning"><i class="fas fa-trophy me-2"></i>🏆 Ehrentafel</h5>
          <div style="max-height: 280px; overflow-y: auto;">
            ${ehrenListe.length > 0 ? `
              <ul class="list-group list-group-flush">
                ${ehrenListe.map(m => {
                  const pn = String(m.PersonNumber || '').trim();
                  const yr = m._ernennungsjahr || (m.HonoraryMemberSince ? (window.mglExtractYear ? window.mglExtractYear(m.HonoraryMemberSince) : new Date(m.HonoraryMemberSince).getFullYear()) : null);
                  const yrBadge = yr ? `Ernannt ${yr}` : (m.HonoraryMemberSince ? `seit ${mglFmtDate(m.HonoraryMemberSince)}` : 'Ehrenmitglied');
                  return `
                    <li class="list-group-item d-flex justify-content-between align-items-center px-0">
                      <div>
                        <a href="#" class="text-decoration-none fw-bold text-dark" onclick="mglOpenDetail('${escapeJs(pn)}'); return false;">
                          ${escapeHtml(m.FirstName)} ${escapeHtml(m.LastName)}
                        </a>
                      </div>
                      <span class="badge bg-warning-subtle text-warning-emphasis border border-warning-subtle rounded-pill px-2 py-1 small fw-semibold"><i class="fas fa-medal me-1"></i>${yrBadge}</span>
                    </li>
                  `;
                }).join('')}
              </ul>
            ` : '<div class="text-center text-muted py-4">Keine Ehrenmitglieder eingetragen</div>'}
          </div>
        </div>
      </div>

      <div class="col-12 col-lg-4">
        <div class="card border-0 shadow-sm p-4 h-100">
          <h5 class="fw-bold mb-3 text-dark"><i class="fas fa-user-tie text-primary me-2"></i>💼 Vorstand & Funktionäre</h5>
          <div style="max-height: 280px; overflow-y: auto;">
            ${vorstandListe.length > 0 ? `
              <ul class="list-group list-group-flush">
                ${vorstandListe.map(m => {
                  const pn = String(m.PersonNumber || '').trim();
                  const activeFns = (window._mglFunktionenCache?.[pn] || []).filter(f => typeof mglIsFunctionActive === 'function' ? mglIsFunctionActive(f) : !f.OfficialFunctionExitDate);
                  const fnList = activeFns.map(f => f.OfficialFunctionCategory).join(', ') || m._kategorie || 'Funktionär';
                  return `
                    <li class="list-group-item d-flex justify-content-between align-items-center px-0">
                      <div>
                        <a href="#" class="text-decoration-none fw-bold text-dark" onclick="mglOpenDetail('${escapeJs(pn)}'); return false;">
                          ${escapeHtml(m.FirstName)} ${escapeHtml(m.LastName)}
                        </a>
                        <div class="text-primary small" style="font-size: 0.78rem;">
                          <i class="fas fa-briefcase me-1 opacity-75"></i>${escapeHtml(fnList)}
                        </div>
                      </div>
                      <button class="btn btn-outline-primary btn-sm py-0 px-2" onclick="mglOpenDetail('${escapeJs(pn)}')" title="Profil öffnen">
                        <i class="fas fa-eye"></i>
                      </button>
                    </li>
                  `;
                }).join('')}
              </ul>
            ` : '<div class="text-center text-muted py-4">Keine Funktionäre eingetragen</div>'}
          </div>
        </div>
      </div>

      <div class="col-12 col-lg-4">
        <div class="card border-0 shadow-sm p-4 h-100">
          <h5 class="fw-bold mb-3 text-dark"><i class="fas fa-users text-secondary me-2"></i>👥 Passivmitglieder</h5>
          <div style="max-height: 280px; overflow-y: auto;">
            ${passivListe.length > 0 ? `
              <ul class="list-group list-group-flush">
                ${passivListe.map(m => {
                  const pn = String(m.PersonNumber || '').trim();
                  const ort = [m.PostCode, m.City].filter(Boolean).join(' ');
                  return `
                    <li class="list-group-item d-flex justify-content-between align-items-center px-0">
                      <div>
                        <a href="#" class="text-decoration-none fw-bold text-dark" onclick="mglOpenDetail('${escapeJs(pn)}'); return false;">
                          ${escapeHtml(m.FirstName)} ${escapeHtml(m.LastName)}
                        </a>
                        ${ort ? `<div class="text-muted small" style="font-size: 0.75rem;"><i class="fas fa-map-marker-alt me-1 opacity-75"></i>${escapeHtml(ort)}</div>` : ''}
                      </div>
                      <button class="btn btn-outline-secondary btn-sm py-0 px-2" onclick="mglOpenDetail('${escapeJs(pn)}')" title="Profil öffnen">
                        <i class="fas fa-eye"></i>
                      </button>
                    </li>
                  `;
                }).join('')}
              </ul>
            ` : '<div class="text-center text-muted py-4">Keine Passivmitglieder eingetragen</div>'}
          </div>
        </div>
      </div>
    </div>
  `;
}

// ==============================================================================
// SUB-MODUL: MITGLIEDER - JUBILÄEN & VEREINSJAHRE
// ==============================================================================

window._mglJubileeYear = window._mglJubileeYear || new Date().getFullYear();
window._mglJubileeFilter = window._mglJubileeFilter || 'alle';
window._mglJubileeScope = window._mglJubileeScope || 'aktiv_passiv';
window._mglJubileeMode = window._mglJubileeMode || 'verein';
window._mglOfficeGroupFilter = window._mglOfficeGroupFilter || 'alle';
window._mglOfficeMilestoneFilter = window._mglOfficeMilestoneFilter || 'alle';
window._mglOfficeIncludeFormer = Boolean(window._mglOfficeIncludeFormer);

function mglSetJubileeYear(yr) {
  window._mglJubileeYear = parseInt(yr, 10) || new Date().getFullYear();
  mglRenderJubilaeen(window._mglData);
}
window.mglSetJubileeYear = mglSetJubileeYear;

function mglSetJubileeFilter(ms) {
  window._mglJubileeFilter = String(ms);
  mglRenderJubilaeen(window._mglData);
}
window.mglSetJubileeFilter = mglSetJubileeFilter;

function mglSetJubileeScope(scope) {
  window._mglJubileeScope = scope;
  mglRenderJubilaeen(window._mglData);
}
window.mglSetJubileeScope = mglSetJubileeScope;

function mglSetJubileeMode(mode) {
  window._mglJubileeMode = mode === 'aemter' ? 'aemter' : 'verein';
  mglRenderJubilaeen(window._mglData);
}
window.mglSetJubileeMode = mglSetJubileeMode;

function mglSetOfficeGroupFilter(groupKey) {
  window._mglOfficeGroupFilter = String(groupKey || 'alle');
  mglRenderJubilaeen(window._mglData);
}
window.mglSetOfficeGroupFilter = mglSetOfficeGroupFilter;

function mglSetOfficeMilestoneFilter(ms) {
  window._mglOfficeMilestoneFilter = String(ms || 'alle');
  mglRenderJubilaeen(window._mglData);
}
window.mglSetOfficeMilestoneFilter = mglSetOfficeMilestoneFilter;

function mglSetOfficeIncludeFormer(includeFormer) {
  window._mglOfficeIncludeFormer = Boolean(includeFormer);
  mglRenderJubilaeen(window._mglData);
}
window.mglSetOfficeIncludeFormer = mglSetOfficeIncludeFormer;

function mglOfficeGroupBadge(groupKey, groupLabel) {
  const safeLabel = escapeHtml(groupLabel || groupKey || '');
  if (groupKey === 'vorstand') {
    return `<span class="badge bg-primary-subtle text-primary-emphasis border border-primary-subtle text-nowrap"><i class="fas fa-user-tie me-1"></i>${safeLabel || 'Vorstand'}</span>`;
  }
  if (groupKey === 'revisor') {
    return `<span class="badge text-nowrap" style="background:#f3e8ff; color:#6b21a8; border:1px solid #d8b4fe;"><i class="fas fa-balance-scale me-1"></i>${safeLabel || 'Revisor'}</span>`;
  }
  if (groupKey === 'faehnrich') {
    return `<span class="badge bg-danger-subtle text-danger-emphasis border border-danger-subtle text-nowrap"><i class="fas fa-flag me-1"></i>${safeLabel || 'Fähnrich'}</span>`;
  }
  if (groupKey === 'anlagenwart') {
    return `<span class="badge text-nowrap" style="background:#ccfbf1; color:#115e59; border:1px solid #99f6e4;"><i class="fas fa-tools me-1"></i>${safeLabel || 'Anlagenwart'}</span>`;
  }
  return `<span class="badge bg-light text-dark border text-nowrap">${safeLabel}</span>`;
}
window.mglOfficeGroupBadge = mglOfficeGroupBadge;

function mglOfficeJubileeBadge(milestone, customText) {
  const m = Number(milestone);
  if (m >= 25) {
    return `<span class="badge shadow-xs text-nowrap" style="background: linear-gradient(135deg, #d97706, #f59e0b); color: #fff; border: 1px solid #fbbf24;"><i class="fas fa-crown me-1"></i>${customText || `${m} Jahre im Amt`}</span>`;
  }
  if (m === 20) {
    return `<span class="badge bg-primary text-white text-nowrap"><i class="fas fa-award me-1"></i>${customText || '20 Jahre im Amt'}</span>`;
  }
  if (m === 15) {
    return `<span class="badge bg-info-subtle text-info-emphasis border border-info-subtle text-nowrap"><i class="fas fa-star me-1"></i>${customText || '15 Jahre im Amt'}</span>`;
  }
  if (m === 10) {
    return `<span class="badge shadow-xs text-nowrap" style="background: linear-gradient(135deg, #64748b, #94a3b8); color: #fff; border: 1px solid #cbd5e1;"><i class="fas fa-medal me-1"></i>${customText || '10 Jahre im Amt'}</span>`;
  }
  if (m === 5) {
    return `<span class="badge bg-success-subtle text-success-emphasis border border-success-subtle text-nowrap"><i class="fas fa-certificate me-1"></i>${customText || '5 Jahre im Amt'}</span>`;
  }
  return `<span class="badge bg-light text-dark border text-nowrap">${customText || `${m} Jahre im Amt`}</span>`;
}
window.mglOfficeJubileeBadge = mglOfficeJubileeBadge;

function mglJubileeBadge(milestone, customText) {
  const m = Number(milestone);
  if (m === 25) {
    return `<span class="badge shadow-xs text-nowrap" style="background: linear-gradient(135deg, #64748b, #94a3b8); color: #fff; border: 1px solid #cbd5e1;"><i class="fas fa-medal me-1"></i>${customText || '🥈 25 Jahre (Silber)'}</span>`;
  }
  if (m === 50) {
    return `<span class="badge shadow-xs text-nowrap" style="background: linear-gradient(135deg, #d97706, #f59e0b); color: #fff; border: 1px solid #fbbf24;"><i class="fas fa-crown me-1"></i>${customText || '🥇 50 Jahre (Gold)'}</span>`;
  }
  if (m === 60) {
    return `<span class="badge shadow-xs text-nowrap" style="background: linear-gradient(135deg, #0284c7, #38bdf8); color: #fff; border: 1px solid #38bdf8;"><i class="fas fa-gem me-1"></i>${customText || '💎 60 Jahre (Diamant)'}</span>`;
  }
  if (m >= 65) {
    return `<span class="badge bg-danger-subtle text-danger border border-danger-subtle text-nowrap"><i class="fas fa-crown me-1"></i>${customText || m + ' Jahre (Kranz)'}</span>`;
  }
  if (m === 40) {
    return `<span class="badge bg-warning-subtle text-dark border border-warning text-nowrap"><i class="fas fa-star me-1 text-warning"></i>${customText || '⭐ 40 Jahre'}</span>`;
  }
  if (m === 30) {
    return `<span class="badge bg-info-subtle text-info-emphasis border border-info-subtle text-nowrap"><i class="fas fa-award me-1"></i>${customText || '🏅 30 Jahre'}</span>`;
  }
  if (m === 20) {
    return `<span class="badge bg-primary-subtle text-primary border border-primary-subtle text-nowrap"><i class="fas fa-bullseye me-1"></i>${customText || '🎯 20 Jahre'}</span>`;
  }
  if (m === 10) {
    return `<span class="badge bg-secondary-subtle text-secondary border border-secondary-subtle text-nowrap"><i class="fas fa-certificate me-1"></i>${customText || '🥉 10 Jahre'}</span>`;
  }
  return `<span class="badge bg-light text-dark border text-nowrap">${customText || m + ' Jahre'}</span>`;
}
window.mglJubileeBadge = mglJubileeBadge;

function mglExportJubilaeenExcel() {
  if (window.UIExportKit?.tableToExcel) {
    const targetYear = window._mglJubileeYear || new Date().getFullYear();
    if (window._mglJubileeMode === 'aemter') {
      window.UIExportKit.tableToExcel('#mgl-aemter-table', {
        filename: `Amtsjahre_Funktionen_Sportschuetzen_Muhen_${targetYear}`,
        sheetName: `Ämter ${targetYear}`
      });
    } else {
      window.UIExportKit.tableToExcel('#mgl-jubilaeen-table', {
        filename: `Vereinsjubilaeen_Sportschuetzen_Muhen_${targetYear}`,
        sheetName: `Jubiläen ${targetYear}`
      });
    }
  } else if (window.UIConfirmKit?.alert) {
    window.UIConfirmKit.alert({
      title: 'Export nicht bereit',
      message: 'Das Excel-Exportmodul ist aktuell nicht verfügbar.',
      type: 'warning'
    });
  }
}
window.mglExportJubilaeenExcel = mglExportJubilaeenExcel;

function mglGetActiveOfficeBadgesHtml(member) {
  const pn = String(member?.PersonNumber || '').trim();
  const fns = window._mglFunktionenCache?.[pn] || member?._funktionen || [];
  const activeOfficeFns = fns.filter(f => {
    const isAct = typeof mglIsFunctionActive === 'function' ? mglIsFunctionActive(f) : !f.OfficialFunctionExitDate;
    if (!isAct) return false;
    return typeof window.mglClassifyOfficeFunction === 'function'
      ? Boolean(window.mglClassifyOfficeFunction(f))
      : true;
  });
  if (!activeOfficeFns.length) return '';
  return activeOfficeFns.map(f => typeof mglFormatFunctionBadge === 'function' ? mglFormatFunctionBadge(f) : escapeHtml(f.OfficialFunctionCategory || '')).join(' ');
}

function mglRenderJubilaeen(data) {
  const allList = Array.isArray(data) ? data : (Array.isArray(window._mglData) ? window._mglData : []);
  const targetYear = window._mglJubileeYear || new Date().getFullYear();
  const mode = window._mglJubileeMode === 'aemter' ? 'aemter' : 'verein';
  const currentCalYear = new Date().getFullYear();

  // Amts- & Funktionszeilen einmalig für den Umschalter und die Ämter-Ansicht berechnen
  const allOfficeRows = typeof window.mglBuildOfficeTenureRows === 'function'
    ? window.mglBuildOfficeTenureRows(allList, targetYear)
    : [];
  const activeOfficeRows = allOfficeRows.filter(r => r.isActive);

  // Gemeinsamer Umschalter + Jahr + Export
  const headerToolbarHtml = `
    <div class="d-flex flex-wrap justify-content-between align-items-center gap-3">
      <div>
        <h4 class="fw-bold mb-1 text-dark d-flex align-items-center gap-2">
          <span class="fs-3">${mode === 'aemter' ? '👔' : '🏆'}</span> Jubiläen &amp; Vereinsjahre
        </h4>
        <div class="text-muted small">
          ${mode === 'aemter'
            ? 'Amtsjahre &amp; Funktionsjubiläen für Vorstand, Revisor, Fähnrich und Anlagenwart.'
            : 'Ehrungen für die Generalversammlung, runde Meilensteine &amp; Bestenliste nach Vereinsjahren.'}
        </div>
      </div>
      <div class="d-flex flex-wrap align-items-center gap-2 mw-100">
        <!-- Zieljahr-Auswahl -->
        <div class="d-flex flex-wrap align-items-center gap-1 bg-white p-1 rounded-3 border shadow-xs mw-100">
          <span class="small text-muted px-2 fw-semibold">Jubiläumsjahr:</span>
          <button class="btn btn-sm ${targetYear === currentCalYear ? 'btn-primary' : 'btn-outline-secondary'} py-1 px-2" onclick="mglSetJubileeYear(${currentCalYear})">
            ${currentCalYear} (Aktuell)
          </button>
          <button class="btn btn-sm ${targetYear === currentCalYear + 1 ? 'btn-primary' : 'btn-outline-secondary'} py-1 px-2" onclick="mglSetJubileeYear(${currentCalYear + 1})">
            ${currentCalYear + 1} (Kommende GV)
          </button>
          <select class="form-select form-select-sm" style="width: 100px;" onchange="mglSetJubileeYear(this.value)">
            ${[currentCalYear - 2, currentCalYear - 1, currentCalYear, currentCalYear + 1, currentCalYear + 2].map(y => `
              <option value="${y}" ${y === targetYear ? 'selected' : ''}>${y}</option>
            `).join('')}
          </select>
        </div>

        <!-- Excel-Export Button -->
        <button class="btn btn-sm btn-outline-success ms-md-2" onclick="mglExportJubilaeenExcel()" title="${mode === 'aemter' ? 'Amtsjahre und Funktionsjubiläen als Excel-Datei exportieren' : 'Jubiläumsliste und Rangliste als Excel-Datei exportieren'}">
          <i class="fas fa-file-excel me-1"></i> Excel-Export
        </button>
      </div>
    </div>

    <!-- UMSCHALTER: VEREINSJAHRE | ÄMTER & FUNKTIONEN -->
    <div class="d-flex flex-wrap align-items-center gap-2 mt-3 pt-3 border-top">
      <button type="button" aria-pressed="${mode === 'verein' ? 'true' : 'false'}" class="mgl-pill-tab ${mode === 'verein' ? 'active' : ''}" onclick="mglSetJubileeMode('verein')">
        <i class="fas fa-award"></i> Vereinsjahre
      </button>
      <button type="button" aria-pressed="${mode === 'aemter' ? 'true' : 'false'}" class="mgl-pill-tab ${mode === 'aemter' ? 'active' : ''}" onclick="mglSetJubileeMode('aemter')">
        <i class="fas fa-user-tie"></i> Ämter &amp; Funktionen
        <span class="badge rounded-pill ${mode === 'aemter' ? 'bg-white text-dark' : 'bg-light text-dark'} ms-1" style="font-size:0.7rem">${activeOfficeRows.length}</span>
      </button>
    </div>
  `;

  if (mode === 'aemter') {
    const includeFormer = Boolean(window._mglOfficeIncludeFormer);
    const groupFilter = window._mglOfficeGroupFilter || 'alle';
    const msFilter = window._mglOfficeMilestoneFilter || 'alle';

    const scopedRows = includeFormer ? allOfficeRows : activeOfficeRows;

    const cntVorstandAll = scopedRows.filter(r => r.groupKey === 'vorstand').length;
    const cntRevisorAll = scopedRows.filter(r => r.groupKey === 'revisor').length;
    const cntFaehnrichAll = scopedRows.filter(r => r.groupKey === 'faehnrich').length;
    const cntAnlagenwartAll = scopedRows.filter(r => r.groupKey === 'anlagenwart').length;

    const activeVorstandCnt = activeOfficeRows.filter(r => r.groupKey === 'vorstand').length;
    const activeRevisorCnt = activeOfficeRows.filter(r => r.groupKey === 'revisor').length;
    const activeFaehnrichCnt = activeOfficeRows.filter(r => r.groupKey === 'faehnrich').length;
    const activeAnlagenwartCnt = activeOfficeRows.filter(r => r.groupKey === 'anlagenwart').length;
    const activeOtherCnt = activeRevisorCnt + activeFaehnrichCnt + activeAnlagenwartCnt;

    const groupFilteredRows = groupFilter === 'alle'
      ? scopedRows
      : scopedRows.filter(r => r.groupKey === groupFilter);

    const allCelebratorsScope = scopedRows.filter(r => r.isCelebrator);
    const celebratorsGroup = groupFilteredRows.filter(r => r.isCelebrator);
    const displayCelebrators = celebratorsGroup.filter(r => {
      if (msFilter === 'alle') return true;
      if (msFilter === '25plus') return r.yearsInTarget >= 25;
      return r.yearsInTarget === parseInt(msFilter, 10);
    }).sort((a, b) =>
      b.yearsInTarget - a.yearsInTarget ||
      a.groupOrder - b.groupOrder ||
      String(a.member.LastName || '').localeCompare(String(b.member.LastName || ''))
    );

    const rankingList = [...groupFilteredRows].sort((a, b) =>
      (b.isActive ? 1 : 0) - (a.isActive ? 1 : 0) ||
      b.yearsInTarget - a.yearsInTarget ||
      a.groupOrder - b.groupOrder ||
      String(a.member.LastName || '').localeCompare(String(b.member.LastName || ''))
    );

    const longestEntry = [...scopedRows].sort((a, b) => b.yearsInTarget - a.yearsInTarget || a.groupOrder - b.groupOrder)[0] || null;

    document.getElementById('mglTabContent').innerHTML = `
      <!-- HEADER & AKTIONEN -->
      <div class="card border-0 shadow-sm mb-4" style="background: linear-gradient(135deg, rgba(15, 58, 93, 0.04) 0%, rgba(245, 158, 11, 0.06) 100%); border-radius: 14px;">
        <div class="card-body p-3 p-md-4">
          ${headerToolbarHtml}

          <!-- STATS KARTEN -->
          <div class="row g-2 g-md-3 mt-3">
            <div class="col-6 col-md-3">
              <div class="mgl-stat-card p-3 h-100 border-start border-4 border-warning">
                <div class="mgl-stat-title text-uppercase mb-1">Amtsjubilare ${targetYear}</div>
                <div class="mgl-stat-value text-warning">${allCelebratorsScope.length}</div>
                <div class="small text-muted" style="font-size:0.7rem">Runde 5er-Amtsjubiläen</div>
              </div>
            </div>
            <div class="col-6 col-md-3">
              <div class="mgl-stat-card p-3 h-100 border-start border-4 border-primary">
                <div class="mgl-stat-title text-uppercase mb-1">Vorstand (amtierend)</div>
                <div class="mgl-stat-value text-primary">${activeVorstandCnt}</div>
                <div class="small text-muted" style="font-size:0.7rem">Aktive Vorstandsmitglieder</div>
              </div>
            </div>
            <div class="col-6 col-md-3">
              <div class="mgl-stat-card p-3 h-100 border-start border-4 border-secondary">
                <div class="mgl-stat-title text-uppercase mb-1">Weitere Vereinsämter</div>
                <div class="mgl-stat-value text-secondary">${activeOtherCnt}</div>
                <div class="small text-muted" style="font-size:0.7rem">${activeRevisorCnt} Rev. · ${activeFaehnrichCnt} Fähnr. · ${activeAnlagenwartCnt} Anl.</div>
              </div>
            </div>
            <div class="col-6 col-md-3">
              <div class="mgl-stat-card p-3 h-100 border-start border-4 border-success">
                <div class="mgl-stat-title text-uppercase mb-1">Längste Amtszeit</div>
                <div class="mgl-stat-value text-success">${longestEntry ? `${longestEntry.yearsInTarget} Jahre` : '0 Jahre'}</div>
                <div class="small text-muted text-truncate" style="font-size:0.7rem">
                  ${longestEntry ? `${escapeHtml((longestEntry.member.FirstName || '') + ' ' + (longestEntry.member.LastName || ''))} (${escapeHtml(longestEntry.groupLabel)})` : 'Keine Einträge'}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- FILTERLEISTE: BEREICH & UMFANG -->
      <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-2">
        <div class="d-flex flex-wrap gap-1 align-items-center">
          <span class="text-muted small me-2" style="font-weight: 600;">Bereich:</span>
          <button type="button" aria-pressed="${groupFilter === 'alle' ? 'true' : 'false'}" class="mgl-pill-tab ${groupFilter === 'alle' ? 'active' : ''}" onclick="mglSetOfficeGroupFilter('alle')">
            Alle Ämter <span class="badge rounded-pill bg-light text-dark ms-1" style="font-size:0.7rem">${scopedRows.length}</span>
          </button>
          <button type="button" aria-pressed="${groupFilter === 'vorstand' ? 'true' : 'false'}" class="mgl-pill-tab ${groupFilter === 'vorstand' ? 'active' : ''}" onclick="mglSetOfficeGroupFilter('vorstand')">
            <i class="fas fa-user-tie"></i> Vorstand <span class="badge rounded-pill bg-light text-dark ms-1" style="font-size:0.7rem">${cntVorstandAll}</span>
          </button>
          <button type="button" aria-pressed="${groupFilter === 'revisor' ? 'true' : 'false'}" class="mgl-pill-tab ${groupFilter === 'revisor' ? 'active' : ''}" onclick="mglSetOfficeGroupFilter('revisor')">
            <i class="fas fa-balance-scale"></i> Revisor <span class="badge rounded-pill bg-light text-dark ms-1" style="font-size:0.7rem">${cntRevisorAll}</span>
          </button>
          <button type="button" aria-pressed="${groupFilter === 'faehnrich' ? 'true' : 'false'}" class="mgl-pill-tab ${groupFilter === 'faehnrich' ? 'active' : ''}" onclick="mglSetOfficeGroupFilter('faehnrich')">
            <i class="fas fa-flag"></i> Fähnrich <span class="badge rounded-pill bg-light text-dark ms-1" style="font-size:0.7rem">${cntFaehnrichAll}</span>
          </button>
          <button type="button" aria-pressed="${groupFilter === 'anlagenwart' ? 'true' : 'false'}" class="mgl-pill-tab ${groupFilter === 'anlagenwart' ? 'active' : ''}" onclick="mglSetOfficeGroupFilter('anlagenwart')">
            <i class="fas fa-tools"></i> Anlagenwart <span class="badge rounded-pill bg-light text-dark ms-1" style="font-size:0.7rem">${cntAnlagenwartAll}</span>
          </button>
        </div>

        <div class="d-flex align-items-center gap-1">
          <span class="text-muted small me-1">Umfang:</span>
          <div class="btn-group btn-group-sm" role="group">
            <button type="button" class="btn btn-outline-secondary ${!includeFormer ? 'active' : ''}" onclick="mglSetOfficeIncludeFormer(false)">Nur amtierend</button>
            <button type="button" class="btn btn-outline-secondary ${includeFormer ? 'active' : ''}" onclick="mglSetOfficeIncludeFormer(true)">Inkl. Ehemalige</button>
          </div>
        </div>
      </div>

      <!-- MEILENSTEIN-CHIPS FÜR AMTSJUBILÄEN -->
      <div class="d-flex flex-wrap gap-1 align-items-center mb-3">
        <span class="text-muted small me-2" style="font-weight: 600;">Amtsjubiläen ${targetYear}:</span>
        <button type="button" aria-pressed="${msFilter === 'alle' ? 'true' : 'false'}" class="mgl-pill-tab ${msFilter === 'alle' ? 'active' : ''}" onclick="mglSetOfficeMilestoneFilter('alle')">
          Alle <span class="badge rounded-pill bg-light text-dark ms-1" style="font-size:0.7rem">${celebratorsGroup.length}</span>
        </button>
        <button type="button" aria-pressed="${msFilter === '5' ? 'true' : 'false'}" class="mgl-pill-tab ${msFilter === '5' ? 'active' : ''}" onclick="mglSetOfficeMilestoneFilter('5')">
          5 Jahre <span class="badge rounded-pill bg-light text-dark ms-1" style="font-size:0.7rem">${celebratorsGroup.filter(c => c.yearsInTarget === 5).length}</span>
        </button>
        <button type="button" aria-pressed="${msFilter === '10' ? 'true' : 'false'}" class="mgl-pill-tab ${msFilter === '10' ? 'active' : ''}" onclick="mglSetOfficeMilestoneFilter('10')">
          10 Jahre <span class="badge rounded-pill bg-light text-dark ms-1" style="font-size:0.7rem">${celebratorsGroup.filter(c => c.yearsInTarget === 10).length}</span>
        </button>
        <button type="button" aria-pressed="${msFilter === '15' ? 'true' : 'false'}" class="mgl-pill-tab ${msFilter === '15' ? 'active' : ''}" onclick="mglSetOfficeMilestoneFilter('15')">
          15 Jahre <span class="badge rounded-pill bg-light text-dark ms-1" style="font-size:0.7rem">${celebratorsGroup.filter(c => c.yearsInTarget === 15).length}</span>
        </button>
        <button type="button" aria-pressed="${msFilter === '20' ? 'true' : 'false'}" class="mgl-pill-tab ${msFilter === '20' ? 'active' : ''}" onclick="mglSetOfficeMilestoneFilter('20')">
          20 Jahre <span class="badge rounded-pill bg-light text-dark ms-1" style="font-size:0.7rem">${celebratorsGroup.filter(c => c.yearsInTarget === 20).length}</span>
        </button>
        <button type="button" aria-pressed="${msFilter === '25plus' ? 'true' : 'false'}" class="mgl-pill-tab ${msFilter === '25plus' ? 'active' : ''}" onclick="mglSetOfficeMilestoneFilter('25plus')">
          25+ Jahre <span class="badge rounded-pill bg-light text-dark ms-1" style="font-size:0.7rem">${celebratorsGroup.filter(c => c.yearsInTarget >= 25).length}</span>
        </button>
      </div>

      <!-- SEKTION 1: AMTSJUBILARE DES JAHRES -->
      <div class="mb-4">
        <div class="d-flex justify-content-between align-items-center mb-2">
          <h5 class="fw-bold text-dark mb-0 d-flex align-items-center gap-2">
            <span>🎉</span> Amtsjubilare im Jahr ${targetYear}
            <span class="badge bg-warning text-dark fs-6">${displayCelebrators.length}</span>
          </h5>
          <span class="small text-muted">5er-Meilensteine in Vorstand, Revisorat, Fahnen- und Anlagewartamt</span>
        </div>

        ${displayCelebrators.length > 0 ? `
          <div class="row g-3">
            ${displayCelebrators.map(item => {
              const m = item.member;
              const pn = String(m.PersonNumber || '');
              const name = escapeHtml((m.FirstName || '') + ' ' + (m.LastName || ''));
              const city = escapeHtml(m.City || '');
              const initials = `${(m.FirstName || '').charAt(0)}${(m.LastName || '').charAt(0)}`.trim() || '??';
              const shownFns = item.activeFunctions.length > 0 ? item.activeFunctions : item.formerFunctions.slice(0, 2);
              const fnBadgesHtml = shownFns.map(f => typeof mglFormatFunctionBadge === 'function' ? mglFormatFunctionBadge(f) : escapeHtml(f.OfficialFunctionCategory || '')).join(' ');

              return `
                <div class="col-sm-6 col-md-4 col-lg-3">
                  <div class="card border-0 shadow-sm h-100 position-relative" style="border-radius: 12px; transition: transform 0.2s;" onmouseenter="this.style.transform='translateY(-2px)'" onmouseleave="this.style.transform='none'">
                    <div class="card-body p-3 d-flex flex-column">
                      <div class="d-flex align-items-start justify-content-between gap-2 mb-2">
                        <div class="rounded-circle text-white d-flex align-items-center justify-content-center fw-bold flex-shrink-0" style="width: 46px; height: 46px; background: linear-gradient(135deg, var(--primary) 0%, #1e4b7a 100%); font-size: 1rem; overflow: hidden;">
                          ${m.AvatarUrl ? `<img src="${escapeHtml(m.AvatarUrl)}" alt="${name}" style="width:100%; height:100%; object-fit:cover;">` : initials}
                        </div>
                        <div>${mglOfficeJubileeBadge(item.yearsInTarget)}</div>
                      </div>

                      <div class="fw-bold text-dark text-truncate fs-6" title="${name}">
                        <a href="#" class="text-dark text-decoration-none" onclick="mglOpenDetail('${escapeJs(pn)}'); return false;">${name}</a>
                      </div>
                      ${city ? `<div class="text-muted small" style="font-size:0.75rem;"><i class="fas fa-location-dot me-1 text-muted opacity-50"></i>${city}</div>` : ''}

                      <div class="d-flex flex-wrap gap-1 my-2">
                        ${mglOfficeGroupBadge(item.groupKey, item.groupLabel)}
                        ${item.isActive ? '' : '<span class="badge bg-secondary">Ehemalig</span>'}
                      </div>
                      <div class="d-flex flex-wrap gap-1 mb-2">
                        ${fnBadgesHtml}
                      </div>

                      <div class="mt-auto pt-2 border-top small text-muted">
                        <div class="d-flex justify-content-between">
                          <span>Im Amt seit:</span>
                          <span class="fw-semibold text-dark">${mglFmtDate(item.firstEntryDate)}</span>
                        </div>
                        <div class="d-flex justify-content-between mt-1">
                          <span>Amtsjahre ${targetYear}:</span>
                          <span class="fw-bold text-primary">${item.yearsInTarget} Jahre</span>
                        </div>
                      </div>

                      <button class="btn btn-sm btn-outline-primary mt-2 w-100" onclick="mglOpenDetail('${escapeJs(pn)}')">
                        <i class="fas fa-eye me-1"></i> Details anzeigen
                      </button>
                    </div>
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        ` : `
          <div class="card border-0 shadow-sm p-4 text-center text-muted">
            <i class="fas fa-calendar-times fa-2x mb-2 text-muted opacity-50"></i>
            <h6 class="fw-bold text-dark">Keine Amtsjubilare für deine Auswahl im Jahr ${targetYear}</h6>
            <p class="small mb-0">Passe den Bereich, den Meilenstein oder den Umfang an, um weitere Einträge zu sehen.</p>
          </div>
        `}
      </div>

      <!-- SEKTION 2: RANGLISTE NACH AMTSJAHREN -->
      <div class="card border-0 shadow-sm mt-4">
        <div class="card-header bg-white border-0 py-3 d-flex flex-wrap justify-content-between align-items-center gap-2">
          <div>
            <h5 class="fw-bold text-dark mb-0 d-flex align-items-center gap-2">
              <span>🎖️</span> Rangliste nach Amtsjahren
              <span class="badge bg-secondary rounded-pill small">${rankingList.length}</span>
            </h5>
            <span class="small text-muted">Überlappungsfreie Amtszeiten pro Bereich – parallele Vorstandsämter werden nicht doppelt gezählt.</span>
          </div>
          <div id="mgl-aemter-col-toggle"></div>
        </div>
        <div class="card-body p-0">
          <div class="table-responsive" tabindex="0" role="region" aria-label="Rangliste nach Amtsjahren">
            <table class="table table-hover table-sm mb-0 align-middle exclude-responsive" id="mgl-aemter-table">
              <thead class="table-light sticky-top small text-muted text-uppercase" style="font-size: 11px; z-index: 10;">
                <tr>
                  <th data-col-id="rank" data-col-name="Rang" class="py-2 text-center" style="width: 50px;">#</th>
                  <th data-col-id="member" data-col-name="Mitglied" class="py-2">Mitglied</th>
                  <th data-col-id="group" data-col-name="Bereich" class="py-2">Bereich</th>
                  <th data-col-id="functions" data-col-name="Funktion(en)" class="py-2">Funktion(en)</th>
                  <th data-col-id="status" data-col-name="Status" class="py-2">Status</th>
                  <th data-col-id="since" data-col-name="Im Amt seit" class="py-2">Im Amt seit</th>
                  <th data-col-id="years" data-col-name="Amtsjahre" class="py-2 text-center" style="width: 145px;">Amtsjahre (${targetYear})</th>
                  <th data-col-id="next" data-col-name="Nächstes Amtsjubiläum" class="py-2">Nächstes Amtsjubiläum</th>
                  <th data-col-id="actions" data-col-name="Aktionen" class="text-end py-2" style="width: 80px;"></th>
                </tr>
              </thead>
              <tbody>
                ${rankingList.length > 0 ? rankingList.map((item, idx) => {
                  const m = item.member;
                  const pn = String(m.PersonNumber || '');
                  const name = escapeHtml((m.FirstName || '') + ' ' + (m.LastName || ''));
                  const city = escapeHtml(m.City || '');
                  const activeFnHtml = item.activeFunctions.map(f => typeof mglFormatFunctionBadge === 'function' ? mglFormatFunctionBadge(f) : escapeHtml(f.OfficialFunctionCategory || '')).join(' ');
                  const formerNotesHtml = item.formerFunctions.length > 0
                    ? item.formerFunctions.map(f => {
                        const fCat = escapeHtml(f.OfficialFunctionCategory || f.official_function_category || '');
                        const sYr = window.mglExtractYear ? window.mglExtractYear(f.OfficialFunctionEntryDate || f.official_function_entry_date) : '';
                        const eYr = window.mglExtractYear ? window.mglExtractYear(f.OfficialFunctionExitDate || f.official_function_exit_date) : '';
                        const span = (sYr || eYr) ? ` (${sYr || '?'}–${eYr || '?'})` : '';
                        return `<div class="text-muted small" style="font-size: 0.72rem;">${item.isActive ? 'ehemalig: ' : ''}${fCat}${span}</div>`;
                      }).join('')
                    : '';

                  const endYearText = !item.isActive && item.lastExitDate
                    ? (window.mglExtractYear ? window.mglExtractYear(item.lastExitDate) : '')
                    : '';
                  const sinceSub = item.isActive
                    ? `seit ${item.firstEntryYear || '–'}`
                    : `${item.firstEntryYear || '?'}–${endYearText || '?'}`;

                  let nextHtml = '–';
                  if (item.isCelebrator) {
                    nextHtml = `<span class="badge bg-success shadow-xs"><i class="fas fa-award me-1"></i>Feiert ${item.yearsInTarget} Amtsjahre in ${targetYear}!</span>`;
                  } else if (item.isActive && item.nextJubilee) {
                    const nj = item.nextJubilee;
                    const inText = nj.inYears === 1 ? 'nächstes Jahr' : `in ${nj.inYears} Jahren`;
                    nextHtml = `<span class="badge bg-light text-dark border"><i class="fas fa-hourglass-half me-1 text-muted"></i>${nj.milestone} Jahre in ${nj.jubileeYear} <span class="text-muted fw-normal">(${inText})</span></span>`;
                  } else if (!item.isActive && item.lastExitDate) {
                    nextHtml = `<span class="text-muted small">Beendet ${mglFmtDate(item.lastExitDate)}</span>`;
                  }

                  const pct = Math.min(100, Math.round((item.yearsInTarget / 25) * 100));

                  return `
                    <tr class="${item.isActive ? '' : 'opacity-75'}">
                      <td data-col-id="rank" class="text-center font-monospace fw-bold text-muted small">${idx + 1}</td>
                      <td data-col-id="member">
                        <a href="#" class="text-decoration-none fw-semibold text-dark" onclick="mglOpenDetail('${escapeJs(pn)}'); return false;">
                          ${name}
                        </a>
                        ${city ? `<div class="text-muted small" style="font-size:0.74rem;"><i class="fas fa-location-dot me-1 text-muted opacity-50"></i>${city}</div>` : ''}
                      </td>
                      <td data-col-id="group">${mglOfficeGroupBadge(item.groupKey, item.groupLabel)}</td>
                      <td data-col-id="functions">
                        ${activeFnHtml ? `<div class="d-flex flex-wrap gap-1 mb-1">${activeFnHtml}</div>` : ''}
                        ${formerNotesHtml}
                      </td>
                      <td data-col-id="status">
                        ${item.isActive
                          ? '<span class="badge bg-success">Amtierend</span>'
                          : '<span class="badge bg-secondary">Ehemalig</span>'}
                      </td>
                      <td data-col-id="since" class="small text-nowrap">
                        <div>${mglFmtDate(item.firstEntryDate)}</div>
                        <div class="text-muted" style="font-size: 0.72rem;">${escapeHtml(sinceSub)}</div>
                      </td>
                      <td data-col-id="years" class="text-center">
                        <div class="fw-bold fs-6 text-primary">${item.yearsInTarget} Jahre</div>
                        <div class="progress" style="height: 4px; width: 80px; margin: 2px auto 0 auto;" title="${item.yearsInTarget} Jahre">
                          <div class="progress-bar ${item.yearsInTarget >= 20 ? 'bg-warning' : (item.yearsInTarget >= 10 ? 'bg-success' : 'bg-primary')}" style="width: ${pct}%;"></div>
                        </div>
                      </td>
                      <td data-col-id="next">${nextHtml}</td>
                      <td data-col-id="actions" class="text-end text-nowrap">
                        <button class="btn btn-outline-primary btn-sm py-0 px-2" onclick="mglOpenDetail('${escapeJs(pn)}')" title="Mitgliedsprofil öffnen">
                          <i class="fas fa-eye"></i>
                        </button>
                      </td>
                    </tr>
                  `;
                }).join('') : `
                  <tr>
                    <td colspan="9" class="text-center text-muted py-4">Keine Einträge für deine aktuelle Filterauswahl gefunden.</td>
                  </tr>
                `}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    `;

    if (typeof window.TableKit?.initTable === 'function') {
      window.TableKit.initTable('#mgl-aemter-table', {
        id: 'portal_mgl_aemter_v1',
        storageKeyWidths: 'portal_mgl_aemter_widths_v1',
        storageKeyOrder: 'portal_mgl_aemter_order_v1',
        storageKeyCols: 'portal_mgl_aemter_cols_v1',
        resizable: {
          minWidth: 50,
          columns: {
            rank: { minWidth: 40, defaultWidth: 50, resizable: false },
            actions: { minWidth: 70, defaultWidth: 80, resizable: false }
          }
        },
        columnToggle: '#mgl-aemter-col-toggle'
      });
    }
    return;
  }

  // === MODUS: VEREINSJAHRE (bestehende Ansicht + Funktions-Spalte & -Badges) ===
  const scope = window._mglJubileeScope || 'aktiv_passiv';
  const filterMs = window._mglJubileeFilter || 'alle';

  // Scope-Filterung
  const filteredMembers = allList.filter(m => {
    const isDeceased = m.Deceased == 1 || m.Deceased === true || m.Deceased === '1';
    if (scope === 'aktiv') {
      return (m.IsActive == 1 || m.IsActive === true || m.IsActive === '1') && !isDeceased;
    }
    if (scope === 'aktiv_passiv') {
      return ((m.IsActive == 1 || m.IsActive === true || m.IsActive === '1') || m._istPassiv || m._istEhren) && !isDeceased;
    }
    return true; // 'alle' inkl. Archiv & Verstorbene
  });

  // Berechnung der Mitgliedsjahre im Zieljahr
  const membersWithYears = filteredMembers.map(m => {
    const entryDate = m.ClubEntryDate || m.FirstClubEntryDateSSV;
    const entryYear = window.mglExtractYear ? window.mglExtractYear(entryDate) : (entryDate ? new Date(entryDate).getFullYear() : null);
    const exitYear = m.Vereinsaustritt ? (window.mglExtractYear ? window.mglExtractYear(m.Vereinsaustritt) : new Date(m.Vereinsaustritt).getFullYear()) : null;
    
    let yearsInTarget = null;
    if (entryYear && entryYear > 1900) {
      const effEnd = exitYear && exitYear < targetYear ? exitYear : targetYear;
      yearsInTarget = Math.max(0, effEnd - entryYear);
    }

    const isCelebrator = yearsInTarget && yearsInTarget > 0 && (window.JUBILEE_MILESTONES ? window.JUBILEE_MILESTONES.includes(yearsInTarget) : [10, 20, 25, 30, 40, 50, 60, 65, 70, 75, 80].includes(yearsInTarget)) && (!exitYear || exitYear >= targetYear);
    const nextJubilee = (!exitYear && entryDate && window.mglNextJubilee) ? window.mglNextJubilee(entryDate, targetYear) : null;

    return {
      member: m,
      entryDate,
      entryYear,
      exitYear,
      yearsInTarget: yearsInTarget || 0,
      isCelebrator,
      nextJubilee
    };
  }).filter(item => item.entryYear && item.entryYear > 1900);

  // Jubilare des Zieljahres
  const allCelebrators = membersWithYears.filter(item => item.isCelebrator);
  
  // Meilenstein-Filter anwenden auf Jubilare
  const displayCelebrators = allCelebrators.filter(item => {
    if (filterMs === 'alle') return true;
    if (filterMs === '65plus') return item.yearsInTarget >= 65;
    return item.yearsInTarget === parseInt(filterMs, 10);
  }).sort((a, b) => b.yearsInTarget - a.yearsInTarget || String(a.member.LastName || '').localeCompare(String(b.member.LastName || '')));

  // Gesamtrangliste sortiert nach Dienstjahren
  const rankingList = [...membersWithYears].sort((a, b) => b.yearsInTarget - a.yearsInTarget || String(a.member.LastName || '').localeCompare(String(b.member.LastName || '')));

  // Statistiken
  const countSilber = allCelebrators.filter(c => c.yearsInTarget === 25).length;
  const countGold = allCelebrators.filter(c => c.yearsInTarget === 50).length;
  const maxYears = rankingList.length > 0 ? rankingList[0].yearsInTarget : 0;

  document.getElementById('mglTabContent').innerHTML = `
    <!-- HEADER & AKTIONEN -->
    <div class="card border-0 shadow-sm mb-4" style="background: linear-gradient(135deg, rgba(15, 58, 93, 0.04) 0%, rgba(245, 158, 11, 0.06) 100%); border-radius: 14px;">
      <div class="card-body p-3 p-md-4">
        ${headerToolbarHtml}

        <!-- STATS KARTEN -->
        <div class="row g-2 g-md-3 mt-3">
          <div class="col-6 col-md-3">
            <div class="mgl-stat-card p-3 h-100 border-start border-4 border-warning">
              <div class="mgl-stat-title text-uppercase mb-1">Jubilare im Jahr ${targetYear}</div>
              <div class="mgl-stat-value text-warning">${allCelebrators.length}</div>
              <div class="small text-muted" style="font-size:0.7rem">Runde Vereinsjubiläen</div>
            </div>
          </div>
          <div class="col-6 col-md-3">
            <div class="mgl-stat-card p-3 h-100 border-start border-4 border-secondary">
              <div class="mgl-stat-title text-uppercase mb-1">Silber (25 Jahre)</div>
              <div class="mgl-stat-value text-secondary">${countSilber}</div>
              <div class="small text-muted" style="font-size:0.7rem">Eintritt ${targetYear - 25}</div>
            </div>
          </div>
          <div class="col-6 col-md-3">
            <div class="mgl-stat-card p-3 h-100 border-start border-4 border-primary">
              <div class="mgl-stat-title text-uppercase mb-1">Gold (50 Jahre)</div>
              <div class="mgl-stat-value text-primary">${countGold}</div>
              <div class="small text-muted" style="font-size:0.7rem">Eintritt ${targetYear - 50}</div>
            </div>
          </div>
          <div class="col-6 col-md-3">
            <div class="mgl-stat-card p-3 h-100 border-start border-4 border-success">
              <div class="mgl-stat-title text-uppercase mb-1">Spitzenreiter</div>
              <div class="mgl-stat-value text-success">${maxYears} Jahre</div>
              <div class="small text-muted" style="font-size:0.7rem">Längste Vereinszugehörigkeit</div>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- FILTERLEISTEN: SCOPE & MEILENSTEINE -->
    <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
      <!-- Meilenstein Filter Chips -->
      <div class="d-flex flex-wrap gap-1 align-items-center">
        <span class="text-muted small me-2" style="font-weight: 600;">Jubiläen ${targetYear}:</span>
        <button type="button" aria-pressed="${filterMs === 'alle' ? 'true' : 'false'}" class="mgl-pill-tab ${filterMs === 'alle' ? 'active' : ''}" onclick="mglSetJubileeFilter('alle')">
          Alle Jubilare <span class="badge rounded-pill bg-light text-dark ms-1" style="font-size:0.7rem">${allCelebrators.length}</span>
        </button>
        <button type="button" aria-pressed="${filterMs === '25' ? 'true' : 'false'}" class="mgl-pill-tab ${filterMs === '25' ? 'active' : ''}" onclick="mglSetJubileeFilter('25')">
          🥈 25 Jahre (Silber) <span class="badge rounded-pill bg-light text-dark ms-1" style="font-size:0.7rem">${countSilber}</span>
        </button>
        <button type="button" aria-pressed="${filterMs === '50' ? 'true' : 'false'}" class="mgl-pill-tab ${filterMs === '50' ? 'active' : ''}" onclick="mglSetJubileeFilter('50')">
          🥇 50 Jahre (Gold) <span class="badge rounded-pill bg-light text-dark ms-1" style="font-size:0.7rem">${countGold}</span>
        </button>
        <button type="button" aria-pressed="${filterMs === '40' ? 'true' : 'false'}" class="mgl-pill-tab ${filterMs === '40' ? 'active' : ''}" onclick="mglSetJubileeFilter('40')">
          ⭐ 40 Jahre <span class="badge rounded-pill bg-light text-dark ms-1" style="font-size:0.7rem">${allCelebrators.filter(c => c.yearsInTarget === 40).length}</span>
        </button>
        <button type="button" aria-pressed="${filterMs === '30' ? 'true' : 'false'}" class="mgl-pill-tab ${filterMs === '30' ? 'active' : ''}" onclick="mglSetJubileeFilter('30')">
          🏅 30 Jahre <span class="badge rounded-pill bg-light text-dark ms-1" style="font-size:0.7rem">${allCelebrators.filter(c => c.yearsInTarget === 30).length}</span>
        </button>
        <button type="button" aria-pressed="${filterMs === '20' ? 'true' : 'false'}" class="mgl-pill-tab ${filterMs === '20' ? 'active' : ''}" onclick="mglSetJubileeFilter('20')">
          🎯 20 Jahre <span class="badge rounded-pill bg-light text-dark ms-1" style="font-size:0.7rem">${allCelebrators.filter(c => c.yearsInTarget === 20).length}</span>
        </button>
        <button type="button" aria-pressed="${filterMs === '10' ? 'true' : 'false'}" class="mgl-pill-tab ${filterMs === '10' ? 'active' : ''}" onclick="mglSetJubileeFilter('10')">
          🥉 10 Jahre <span class="badge rounded-pill bg-light text-dark ms-1" style="font-size:0.7rem">${allCelebrators.filter(c => c.yearsInTarget === 10).length}</span>
        </button>
      </div>

      <!-- Scope Filter -->
      <div class="d-flex align-items-center gap-1">
        <span class="text-muted small me-1">Umfang:</span>
        <div class="btn-group btn-group-sm" role="group">
          <button type="button" class="btn btn-outline-secondary ${scope === 'aktiv' ? 'active' : ''}" onclick="mglSetJubileeScope('aktiv')">Nur Aktive</button>
          <button type="button" class="btn btn-outline-secondary ${scope === 'aktiv_passiv' ? 'active' : ''}" onclick="mglSetJubileeScope('aktiv_passiv')">Aktiv &amp; Passiv</button>
          <button type="button" class="btn btn-outline-secondary ${scope === 'alle' ? 'active' : ''}" onclick="mglSetJubileeScope('alle')">Alle inkl. Archiv</button>
        </div>
      </div>
    </div>

    <!-- SEKTION 1: JUBILARE DES JAHRES (KARTEN) -->
    <div class="mb-4">
      <div class="d-flex justify-content-between align-items-center mb-2">
        <h5 class="fw-bold text-dark mb-0 d-flex align-items-center gap-2">
          <span>🎉</span> Jubilare im Jahr ${targetYear}
          <span class="badge bg-warning text-dark fs-6">${displayCelebrators.length}</span>
        </h5>
        <span class="small text-muted">Kandidaten für die GV-Ehrung im Jahr ${targetYear}</span>
      </div>

      ${displayCelebrators.length > 0 ? `
        <div class="row g-3">
          ${displayCelebrators.map(item => {
            const m = item.member;
            const pn = String(m.PersonNumber || '');
            const name = escapeHtml((m.FirstName || '') + ' ' + (m.LastName || ''));
            const city = escapeHtml(m.City || '');
            const initials = `${(m.FirstName || '').charAt(0)}${(m.LastName || '').charAt(0)}`.trim() || '??';
            const jubileeBadgeHtml = mglJubileeBadge(item.yearsInTarget);
            const statusBadgeHtml = mglStatusBadge(m);
            const officeBadgesHtml = mglGetActiveOfficeBadgesHtml(m);

            return `
              <div class="col-sm-6 col-md-4 col-lg-3">
                <div class="card border-0 shadow-sm h-100 position-relative" style="border-radius: 12px; transition: transform 0.2s;" onmouseenter="this.style.transform='translateY(-2px)'" onmouseleave="this.style.transform='none'">
                  <div class="card-body p-3 d-flex flex-column">
                    <div class="d-flex align-items-start justify-content-between mb-2">
                      <div class="rounded-circle text-white d-flex align-items-center justify-content-center fw-bold flex-shrink-0" style="width: 46px; height: 46px; background: linear-gradient(135deg, var(--primary) 0%, #1e4b7a 100%); font-size: 1rem; overflow: hidden;">
                        ${m.AvatarUrl ? `<img src="${escapeHtml(m.AvatarUrl)}" alt="${name}" style="width:100%; height:100%; object-fit:cover;">` : initials}
                      </div>
                      <div>
                        ${jubileeBadgeHtml}
                      </div>
                    </div>

                    <div class="fw-bold text-dark text-truncate fs-6" title="${name}">
                      <a href="#" class="text-dark text-decoration-none" onclick="mglOpenDetail('${escapeJs(pn)}'); return false;">${name}</a>
                    </div>
                    ${city ? `<div class="text-muted small" style="font-size:0.75rem;"><i class="fas fa-location-dot me-1 text-muted opacity-50"></i>${city}</div>` : ''}

                    <div class="d-flex flex-wrap gap-1 my-2">
                      ${statusBadgeHtml}
                    </div>
                    ${officeBadgesHtml ? `<div class="d-flex flex-wrap gap-1 mb-2">${officeBadgesHtml}</div>` : ''}

                    <div class="mt-auto pt-2 border-top small text-muted">
                      <div class="d-flex justify-content-between">
                        <span>Eintritt:</span>
                        <span class="fw-semibold text-dark">${mglFmtDate(item.entryDate)}</span>
                      </div>
                      <div class="d-flex justify-content-between mt-1">
                        <span>Vereinsjahre ${targetYear}:</span>
                        <span class="fw-bold text-primary">${item.yearsInTarget} Jahre</span>
                      </div>
                    </div>

                    <button type="button" class="btn btn-sm btn-outline-primary mt-2 w-100" onclick="mglOpenDetail('${escapeJs(pn)}')">
                      <i class="fas fa-eye me-1"></i> Details anzeigen
                    </button>
                  </div>
                </div>
              </div>
            `;
          }).join('')}
        </div>
      ` : `
        <div class="card border-0 shadow-sm p-4 text-center text-muted">
          <i class="fas fa-calendar-times fa-2x mb-2 text-muted opacity-50"></i>
          <h6 class="fw-bold text-dark">Keine Jubilare für deine gewählten Filter im Jahr ${targetYear}</h6>
          <p class="small mb-0">Im Jahr ${targetYear} steht unter den gewählten Kriterien kein Meilenstein-Jubiläum an.</p>
        </div>
      `}
    </div>

    <!-- SEKTION 2: GESAMTRANGLISTE ALLER MITGLIEDER NACH VEREINSJAHREN -->
    <div class="card border-0 shadow-sm mt-4">
      <div class="card-header bg-white border-0 py-3 d-flex flex-wrap justify-content-between align-items-center gap-2">
        <div>
          <h5 class="fw-bold text-dark mb-0 d-flex align-items-center gap-2">
            <span>🎖️</span> Gesamtrangliste nach Vereinsjahren
            <span class="badge bg-secondary rounded-pill small">${rankingList.length}</span>
          </h5>
          <span class="small text-muted">Vollständige Rangfolge aller Vereinsmitglieder geordnet nach Treuejahren im Verein.</span>
        </div>
        <div id="mgl-jubilaeen-col-toggle"></div>
      </div>
      <div class="card-body p-0">
        <div class="table-responsive" tabindex="0" role="region" aria-label="Gesamtrangliste nach Vereinsjahren">
          <table class="table table-hover table-sm mb-0 align-middle exclude-responsive" id="mgl-jubilaeen-table">
            <thead class="table-light sticky-top small text-muted text-uppercase" style="font-size: 11px; z-index: 10;">
              <tr>
                <th data-col-id="rank" data-col-name="Rang" class="py-2 text-center" style="width: 50px;">#</th>
                <th data-col-id="member" data-col-name="Mitglied" class="py-2">Mitglied</th>
                <th data-col-id="status" data-col-name="Status" class="py-2">Status</th>
                <th data-col-id="functions" data-col-name="Funktionen / Ämter" class="py-2">Funktionen / Ämter</th>
                <th data-col-id="entry" data-col-name="Vereinseintritt" class="py-2">Vereinseintritt</th>
                <th data-col-id="years" data-col-name="Vereinsjahre" class="py-2 text-center" style="width: 140px;">Vereinsjahre (${targetYear})</th>
                <th data-col-id="next" data-col-name="Nächstes Jubiläum" class="py-2">Nächstes Jubiläum</th>
                <th data-col-id="actions" data-col-name="Aktionen" class="text-end py-2" style="width: 80px;"></th>
              </tr>
            </thead>
            <tbody>
              ${rankingList.map((item, idx) => {
                const m = item.member;
                const pn = String(m.PersonNumber || '');
                const name = escapeHtml((m.FirstName || '') + ' ' + (m.LastName || ''));
                const city = escapeHtml(m.City || '');
                const statusBadgeHtml = mglStatusBadge(m);
                const officeBadgesHtml = mglGetActiveOfficeBadgesHtml(m);
                const next = item.nextJubilee;
                
                let nextHtml = '–';
                if (item.isCelebrator) {
                  nextHtml = `<span class="badge bg-success shadow-xs"><i class="fas fa-award me-1"></i>Feiert ${item.yearsInTarget} Jahre in ${targetYear}!</span>`;
                } else if (next) {
                  const badgeIcon = next.milestone === 50 ? '🥇' : (next.milestone === 25 ? '🥈' : '🎖');
                  const inText = next.inYears === 1 ? 'nächstes Jahr' : `in ${next.inYears} Jahren`;
                  nextHtml = `<span class="badge bg-light text-dark border"><i class="fas fa-hourglass-half me-1 text-muted"></i>${badgeIcon} ${next.milestone} Jahre in ${next.jubileeYear} <span class="text-muted fw-normal">(${inText})</span></span>`;
                }

                // Fortschrittsbalken relativ zu 50 Jahren
                const pct = Math.min(100, Math.round((item.yearsInTarget / 50) * 100));

                return `
                  <tr>
                    <td data-col-id="rank" class="text-center font-monospace fw-bold text-muted small">${idx + 1}</td>
                    <td data-col-id="member">
                      <a href="#" class="text-decoration-none fw-semibold text-dark" onclick="mglOpenDetail('${escapeJs(pn)}'); return false;">
                        ${name}
                      </a>
                      ${city ? `<div class="text-muted small" style="font-size:0.74rem;"><i class="fas fa-location-dot me-1 text-muted opacity-50"></i>${city}</div>` : ''}
                    </td>
                    <td data-col-id="status">${statusBadgeHtml}</td>
                    <td data-col-id="functions">${officeBadgesHtml ? `<div class="d-flex flex-wrap gap-1">${officeBadgesHtml}</div>` : '<span class="text-muted small">–</span>'}</td>
                    <td data-col-id="entry" class="small text-nowrap">
                      <div>${mglFmtDate(item.entryDate)}</div>
                      <div class="text-muted" style="font-size: 0.72rem;">Eintritt ${item.entryYear}</div>
                    </td>
                    <td data-col-id="years" class="text-center">
                      <div class="fw-bold fs-6 text-primary">${item.yearsInTarget} Jahre</div>
                      <div class="progress" style="height: 4px; width: 80px; margin: 2px auto 0 auto;" title="${item.yearsInTarget} Jahre">
                        <div class="progress-bar ${item.yearsInTarget >= 50 ? 'bg-warning' : (item.yearsInTarget >= 25 ? 'bg-secondary' : 'bg-primary')}" style="width: ${pct}%;"></div>
                      </div>
                    </td>
                    <td data-col-id="next">${nextHtml}</td>
                    <td data-col-id="actions" class="text-end text-nowrap">
                      <button class="btn btn-outline-primary btn-sm py-0 px-2" onclick="mglOpenDetail('${escapeJs(pn)}')" title="Mitgliedsprofil öffnen">
                        <i class="fas fa-eye"></i>
                      </button>
                    </td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  `;

  if (typeof window.TableKit?.initTable === 'function') {
    window.TableKit.initTable('#mgl-jubilaeen-table', {
      id: 'portal_mgl_jubilaeen_v2',
      storageKeyWidths: 'portal_mgl_jubilaeen_widths_v2',
      storageKeyOrder: 'portal_mgl_jubilaeen_order_v2',
      storageKeyCols: 'portal_mgl_jubilaeen_cols_v2',
      resizable: {
        minWidth: 50,
        columns: {
          rank: { minWidth: 40, defaultWidth: 50, resizable: false },
          actions: { minWidth: 70, defaultWidth: 80, resizable: false }
        }
      },
      columnToggle: '#mgl-jubilaeen-col-toggle'
    });
  }
}
window.mglRenderJubilaeen = mglRenderJubilaeen;

// Lädt die aktuellen Beträge für RA001, RA002 und JB004 dynamisch aus gebuehren_config
async function mglLoadGuideFeeHints() {
  const formatMoney = (val) => {
    const num = Math.abs(Number(val));
    if (!Number.isFinite(num)) return 'gemäss Gebührenordnung';
    if (window.UIFormatKit && typeof window.UIFormatKit.formatCurrency === 'function') {
      return window.UIFormatKit.formatCurrency(num);
    }
    if (window.UIFormatKit && typeof window.UIFormatKit.money === 'function') {
      return window.UIFormatKit.money(num, { fallback: 'gemäss Gebührenordnung' });
    }
    return `CHF ${num.toFixed(2)}`;
  };

  const applyFees = (rows) => {
    const map = {};
    (rows || []).forEach(r => {
      const k = String(r.key || '').trim().toUpperCase();
      if (k) map[k] = r.betrag;
    });
    ['RA001', 'RA002', 'JB004'].forEach(key => {
      const el = document.getElementById(`mglGuideFee${key}`);
      if (!el) return;
      if (map[key] !== undefined && map[key] !== null) {
        el.textContent = formatMoney(map[key]);
      } else {
        el.textContent = 'gemäss Gebührenordnung';
      }
    });
  };

  if (Array.isArray(window._jbGebuehren) && window._jbGebuehren.length > 0) {
    applyFees(window._jbGebuehren);
    return;
  }

  if (Array.isArray(window._mglGuideFeesCache) && window._mglGuideFeesCache.length > 0) {
    applyFees(window._mglGuideFeesCache);
    return;
  }

  try {
    const supa = window.supa;
    if (!supa) {
      applyFees([]);
      return;
    }
    const { data, error } = await supa
      .from('gebuehren_config')
      .select('key, betrag')
      .in('key', ['RA001', 'RA002', 'JB004']);
    if (error) {
      console.warn('[Mitglieder] Konnte Gebühren-Hinweise nicht laden:', error.message);
      applyFees([]);
      return;
    }
    window._mglGuideFeesCache = Array.isArray(data) ? data : [];
    applyFees(window._mglGuideFeesCache);
  } catch (err) {
    console.warn('[Mitglieder] Fehler beim Laden der Gebühren-Hinweise:', err);
    applyFees([]);
  }
}
window.mglLoadGuideFeeHints = mglLoadGuideFeeHints;
