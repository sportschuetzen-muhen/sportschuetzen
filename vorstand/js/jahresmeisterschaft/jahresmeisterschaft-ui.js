// === SUB-MODUL: JAHRESMEISTERSCHAFT - UI ===

function ensureJMResponsiveStylesOnce() {
    if (document.getElementById('jm-responsive-styles')) return;
    const style = document.createElement('style');
    style.id = 'jm-responsive-styles';
    style.textContent = `
        /* =========================================================
           JAHRESMEISTERSCHAFT KK – RESPONSIVE, TOUCH & A11Y
           Strikt gekapselt auf #view-jahresmeisterschaft & JM-Modale.
           Desktop (>= 1200px) bleibt optisch unverändert.
           ========================================================= */
        #view-jahresmeisterschaft #jahresmeisterschaft-container {
            container: jm-workspace / inline-size;
        }
        #view-jahresmeisterschaft .jm-view-header > :not(button, input, select, a, label) {
            min-width: 0;
        }
        #view-jahresmeisterschaft .jm-view-header h2 {
            text-wrap: balance;
        }

        /* Einzeilige, wischbare Tab-Leisten (#jmTab & Inbox-Pills) */
        #view-jahresmeisterschaft #jmTab,
        #jm-standblatt-inbox-modal #jm-inbox-pills {
            display: flex;
            flex-wrap: nowrap;
            overflow-x: auto;
            overflow-y: hidden;
            scroll-snap-type: inline proximity;
            scrollbar-width: none;
            gap: 4px;
            max-width: 100%;
            scroll-padding-inline: 1rem;
        }
        #view-jahresmeisterschaft #jmTab::-webkit-scrollbar,
        #jm-standblatt-inbox-modal #jm-inbox-pills::-webkit-scrollbar {
            display: none;
        }
        #view-jahresmeisterschaft #jmTab .nav-item,
        #jm-standblatt-inbox-modal #jm-inbox-pills .nav-item {
            flex: 0 0 auto;
        }
        #view-jahresmeisterschaft #jmTab .nav-link,
        #jm-standblatt-inbox-modal #jm-inbox-pills .nav-link {
            white-space: nowrap;
            scroll-snap-align: start;
        }
        /* SC 1.4.1: Aktiven Tab nicht allein über Farbe kennzeichnen */
        #view-jahresmeisterschaft #jmTab .nav-link {
            border-bottom: 3px solid transparent !important;
        }
        #view-jahresmeisterschaft #jmTab .nav-link.active {
            border-bottom-color: var(--primary, #0f3a5d) !important;
            background: #ffffff !important;
        }
        @container jm-workspace (inline-size < 780px) {
            #view-jahresmeisterschaft .jm-tabs-toolbar {
                flex-direction: column;
                align-items: stretch !important;
            }
            #view-jahresmeisterschaft #jmTab {
                width: 100%;
                padding-bottom: 2px;
            }
            #view-jahresmeisterschaft .jm-view-mode-bar {
                flex-wrap: wrap;
            }
        }

        /* Sticky-Spalten (Desktop-Breiten 1:1 unverändert) */
        #view-jahresmeisterschaft .jm-sticky-settings {
            width: 240px;
            min-width: 240px;
            max-width: 240px;
            position: sticky;
            left: 0;
            z-index: 2;
            background-color: #ffffff;
            border-right: 2px solid #dee2e6;
        }
        #view-jahresmeisterschaft .jm-sticky-settings.jm-has-status {
            width: 340px;
            min-width: 340px;
            max-width: 340px;
        }
        #view-jahresmeisterschaft thead .jm-sticky-settings {
            z-index: 4;
            background-color: #f8f9fa;
        }
        #view-jahresmeisterschaft .jm-sticky-shooter {
            width: 200px;
            min-width: 200px;
            max-width: 200px;
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
            position: sticky;
            left: 0;
            z-index: 2;
            background-color: #ffffff;
            border-right: 2px solid #dee2e6;
        }
        #view-jahresmeisterschaft thead .jm-sticky-shooter {
            z-index: 4;
            background-color: #f8f9fa;
        }
        #view-jahresmeisterschaft .jm-sticky-jr-rank {
            width: 60px;
            min-width: 60px;
            max-width: 60px;
            position: sticky;
            left: 0;
            z-index: 2;
            background-color: #ffffff;
        }
        #view-jahresmeisterschaft .jm-sticky-jr-name {
            width: 200px;
            min-width: 200px;
            max-width: 200px;
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
            position: sticky;
            left: 60px;
            z-index: 2;
            background-color: #ffffff;
            border-right: 2px solid #dee2e6;
        }
        #view-jahresmeisterschaft thead .jm-sticky-jr-rank,
        #view-jahresmeisterschaft thead .jm-sticky-jr-name {
            z-index: 4;
            background-color: #f8f9fa;
        }
        #view-jahresmeisterschaft .jm-sticky-matrix-rank {
            width: 44px;
            min-width: 44px;
            max-width: 44px;
            position: sticky;
            left: 0;
            z-index: 2;
            background-color: #ffffff;
        }
        #view-jahresmeisterschaft .jm-sticky-matrix-name {
            width: 210px;
            min-width: 210px;
            max-width: 210px;
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
            position: sticky;
            left: 44px;
            z-index: 2;
            background-color: #ffffff;
            border-right: 2px solid #dee2e6;
        }
        #view-jahresmeisterschaft thead .jm-sticky-matrix-rank,
        #view-jahresmeisterschaft thead .jm-sticky-matrix-name {
            z-index: 4;
            background-color: #f8f9fa;
        }

        /* Schriftgrössen über CSS-Klassen statt Inline-Styles (Desktop identisch, Touch >= 16px) */
        #view-jahresmeisterschaft .jm-matrix-input {
            font-size: 0.9rem;
        }
        #jmGruppengewinnEditModal .jme-shooter-pts,
        #jmGruppengewinnEditModal .jme-shooter-stich {
            font-size: 12px;
        }
        #jmGruppengewinnEditModal .jme-shooter-method {
            font-size: 11.5px;
        }
        #jmGruppengewinnEditModal .jme-shooter-iban {
            font-size: 11px;
        }

        /* Mindestbreiten für Modal- & Gruppengewinne-Tabellen */
        #view-jahresmeisterschaft #jm-gg-main-table,
        #jmGruppengewinneModal #jm-gg-main-table {
            min-width: 920px;
        }
        #jmGruppengewinnEditModal #jme-shooters-table {
            table-layout: fixed;
            width: 100%;
            min-width: 980px;
        }
        #jm-import-modal .jm-import-preview-table {
            min-width: 680px;
        }
        #jm-standblatt-inbox-modal .jm-inbox-table {
            min-width: 780px;
        }
        #jm-standblatt-inbox-modal .jm-detail-compare-table {
            min-width: 560px;
        }
        #jm-schuetzenfeste-modal #jm-catalog-table {
            min-width: 780px;
        }
        #jm-schuetzenfeste-modal .jm-catalog-search-group {
            width: 280px;
            max-width: 100%;
        }
        #view-jahresmeisterschaft .jm-gg-search-group,
        #jmGruppengewinneModal .jm-gg-search-group {
            width: 220px;
            max-width: 100%;
        }
        #jm-import-modal .jm-quick-max-btn {
            font-size: 0.72rem;
            padding: 0.25rem 0.55rem;
            line-height: 1.2;
        }

        /* Scroll-Polster & Overscroll-Schutz für JM-Modal-Bodies */
        #jm-import-modal .modal-body,
        #jm-standblatt-inbox-modal .modal-body,
        #jm-schuetzenfeste-modal .modal-body,
        #jm-schuetzenfest-edit-modal .modal-body,
        #jmGruppengewinneModal .modal-body,
        #jmGruppengewinnEditModal .modal-body,
        #jmShooterGgSupplementModal .modal-body,
        #modal-delete-auswaertig .modal-body {
            scroll-padding-bottom: max(1rem, env(safe-area-inset-bottom, 0px));
            overscroll-behavior-y: contain;
        }

        /* iPad (<= 1199.98px): kompakte Sticky-Spalten */
        @media (max-width: 1199.98px) {
            #view-jahresmeisterschaft .jm-sticky-settings,
            #view-jahresmeisterschaft .jm-sticky-settings.jm-has-status {
                width: 175px;
                min-width: 175px;
                max-width: 175px;
            }
            #view-jahresmeisterschaft .jm-sticky-shooter {
                width: 165px;
                min-width: 165px;
                max-width: 165px;
            }
            #view-jahresmeisterschaft .jm-sticky-jr-rank {
                width: 44px;
                min-width: 44px;
                max-width: 44px;
            }
            #view-jahresmeisterschaft .jm-sticky-jr-name {
                left: 44px;
                width: 155px;
                min-width: 155px;
                max-width: 155px;
            }
            #view-jahresmeisterschaft .jm-sticky-matrix-rank {
                width: 38px;
                min-width: 38px;
                max-width: 38px;
            }
            #view-jahresmeisterschaft .jm-sticky-matrix-name {
                left: 38px;
                width: 160px;
                min-width: 160px;
                max-width: 160px;
            }
        }

        /* iPhone (<= 767.98px): max. ~38% Sticky-Breite & flexible Suchleisten */
        @media (max-width: 767.98px) {
            #view-jahresmeisterschaft .jm-header-actions {
                width: 100%;
            }
            #view-jahresmeisterschaft .jm-sticky-settings,
            #view-jahresmeisterschaft .jm-sticky-settings.jm-has-status {
                width: 128px;
                min-width: 128px;
                max-width: 128px;
            }
            #view-jahresmeisterschaft .jm-sticky-shooter {
                width: 132px;
                min-width: 132px;
                max-width: 132px;
            }
            #view-jahresmeisterschaft .jm-sticky-jr-rank {
                width: 36px;
                min-width: 36px;
                max-width: 36px;
            }
            #view-jahresmeisterschaft .jm-sticky-jr-name {
                left: 36px;
                width: 112px;
                min-width: 112px;
                max-width: 112px;
            }
            #view-jahresmeisterschaft .jm-sticky-matrix-rank {
                width: 34px;
                min-width: 34px;
                max-width: 34px;
            }
            #view-jahresmeisterschaft .jm-sticky-matrix-name {
                left: 34px;
                width: 114px;
                min-width: 114px;
                max-width: 114px;
            }
            #jm-schuetzenfeste-modal .jm-catalog-search-group,
            #view-jahresmeisterschaft .jm-gg-search-group,
            #jmGruppengewinneModal .jm-gg-search-group {
                width: 100%;
                flex: 1 1 100%;
            }
            #view-jahresmeisterschaft .jm-gg-filter-pills,
            #jmGruppengewinneModal .jm-gg-filter-pills,
            #jmGruppengewinnEditModal #jme-anlass-typ-group {
                display: flex;
                flex-wrap: wrap;
                max-width: 100%;
            }
            #jmGruppengewinnEditModal .modal-dialog {
                width: auto !important;
                max-width: calc(100vw - 1rem) !important;
                margin: 0.5rem auto;
            }
        }

        /* Projekt-Touch-Standard (44x44 CSS-px) & iOS 16px Auto-Zoom-Schutz */
        @media (pointer: coarse) {
            #view-jahresmeisterschaft button:not(.btn-close),
            #view-jahresmeisterschaft .nav-link,
            #view-jahresmeisterschaft select,
            #view-jahresmeisterschaft input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"]),
            #view-jahresmeisterschaft .form-switch .form-check-label,
            #jm-import-modal button:not(.btn-close),
            #jm-import-modal select,
            #jm-import-modal input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"]),
            #jm-standblatt-inbox-modal button:not(.btn-close),
            #jm-standblatt-inbox-modal .nav-link,
            #jm-standblatt-inbox-modal select,
            #jm-schuetzenfeste-modal button:not(.btn-close),
            #jm-schuetzenfeste-modal input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"]),
            #jm-schuetzenfest-edit-modal button:not(.btn-close),
            #jm-schuetzenfest-edit-modal input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"]),
            #jm-schuetzenfest-edit-modal select,
            #jm-schuetzenfest-edit-modal textarea,
            #jmGruppengewinneModal button:not(.btn-close),
            #jmGruppengewinneModal select,
            #jmGruppengewinneModal input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"]),
            #jmGruppengewinnEditModal button:not(.btn-close),
            #jmGruppengewinnEditModal label.btn,
            #jmGruppengewinnEditModal select,
            #jmGruppengewinnEditModal input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"]),
            #jmShooterGgSupplementModal button:not(.btn-close),
            #modal-delete-auswaertig button:not(.btn-close),
            #modal-delete-auswaertig select {
                min-height: 44px;
            }
            #view-jahresmeisterschaft .jm-icon-btn,
            #jm-import-modal .jm-icon-btn,
            #jm-standblatt-inbox-modal .jm-icon-btn,
            #jm-schuetzenfeste-modal .jm-icon-btn,
            #jm-schuetzenfeste-modal button:not(.btn-close),
            #jm-schuetzenfeste-modal #jm-catalog-table .btn,
            #jmGruppengewinneModal .jm-icon-btn,
            #jmGruppengewinnEditModal .jm-icon-btn {
                min-width: 44px !important;
                display: inline-flex;
                align-items: center;
                justify-content: center;
            }
            #view-jahresmeisterschaft .form-switch .form-check-label {
                display: inline-flex;
                align-items: center;
            }
            #view-jahresmeisterschaft input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"]),
            #view-jahresmeisterschaft select,
            #view-jahresmeisterschaft textarea,
            #jm-import-modal input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"]),
            #jm-import-modal select,
            #jm-import-modal textarea,
            #jm-standblatt-inbox-modal select,
            #jm-schuetzenfeste-modal input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"]),
            #jm-schuetzenfest-edit-modal input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"]),
            #jm-schuetzenfest-edit-modal select,
            #jm-schuetzenfest-edit-modal textarea,
            #jmGruppengewinneModal input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"]),
            #jmGruppengewinneModal select,
            #jmGruppengewinnEditModal input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"]),
            #jmGruppengewinnEditModal select,
            #modal-delete-auswaertig select {
                font-size: max(1rem, 1em) !important;
            }
            #jmGruppengewinnEditModal #jme-shooters-table {
                min-width: 1120px;
            }
        }

        /* Hover-Effekte sauber auf echte Mauszeiger begrenzen */
        @media (hover: hover) and (pointer: fine) {
            #jm-import-modal .hover-lift:hover {
                transform: translateY(-2px);
            }
        }

        /* Reduzierte Bewegung respektieren (WCAG 2.3.3 AAA / Projekt-SHOULD) */
        @media (prefers-reduced-motion: reduce) {
            #view-jahresmeisterschaft *,
            #jm-import-modal *,
            #jm-standblatt-inbox-modal *,
            #jm-schuetzenfeste-modal *,
            #jmGruppengewinnEditModal * {
                transition: none !important;
                animation: none !important;
                scroll-behavior: auto !important;
            }
        }
    `;
    document.head.appendChild(style);
}
window.ensureJMResponsiveStylesOnce = ensureJMResponsiveStylesOnce;

let jmViewMode = 'points'; // 'points' | 'percent' | 'both'
window.jmViewMode = jmViewMode;
let jmActiveTab = 'ligen'; // 'ligen' | 'junioren' | 'matrix' | 'gruppengewinne'
window.jmActiveTab = jmActiveTab;

function jmScrollTabHorizontally(tabBtn) {
    if (!tabBtn) return;
    const tablist = tabBtn.closest('#jmTab');
    if (!tablist || tablist.scrollWidth <= tablist.clientWidth + 1) return;
    const listRect = tablist.getBoundingClientRect();
    const btnRect = tabBtn.getBoundingClientRect();
    if (btnRect.left < listRect.left || btnRect.right > listRect.right) {
        const targetLeft = tablist.scrollLeft + (btnRect.left - listRect.left) - 16;
        tablist.scrollTo({ left: Math.max(0, targetLeft), behavior: 'smooth' });
    }
}
window.jmScrollTabHorizontally = jmScrollTabHorizontally;

function jmSetActiveTab(tab) {
    jmActiveTab = tab;
    window.jmActiveTab = tab;
    const activeBtn = document.getElementById(`${tab}-tab`);
    if (activeBtn) jmScrollTabHorizontally(activeBtn);
    if (tab === 'junioren') {
        renderJuniorenTabContent();
    } else if (tab === 'matrix') {
        renderMatrixTabContent();
    } else if (tab === 'gruppengewinne') {
        if (typeof window.jmRenderGruppengewinneTabPane === 'function') {
            window.jmRenderGruppengewinneTabPane();
        }
    }
}
window.jmSetActiveTab = jmSetActiveTab;

function setJMViewMode(mode) {
    jmViewMode = mode;
    window.jmViewMode = mode;

    // Aktuellen Tab im DOM abfragen, um Zurückspringen zu verhindern
    const activeNav = document.querySelector('#jmTab .nav-link.active');
    if (activeNav && activeNav.id === 'junioren-tab') {
        jmActiveTab = 'junioren';
    } else if (activeNav && activeNav.id === 'matrix-tab') {
        jmActiveTab = 'matrix';
    } else if (activeNav && activeNav.id === 'gruppengewinne-tab') {
        jmActiveTab = 'gruppengewinne';
    } else if (activeNav && activeNav.id === 'ligen-tab') {
        jmActiveTab = 'ligen';
    }

    if (typeof jmRawGrid !== 'undefined' && Array.isArray(jmRawGrid) && jmRawGrid.length > 5) {
        renderJahresmeisterschaft(jmRawGrid);
    }
}
window.setJMViewMode = setJMViewMode;

function updateJMSaveButtonState(isSaving = false) {
    const saveBtn = document.getElementById('btn-save-jm') || document.querySelector('button[onclick="saveJahresmeisterschaftData()"]');
    if (!saveBtn) return;
    const canWrite = (typeof hasWriteAccess === 'function') ? hasWriteAccess('jahresmeisterschaft') : true;
    if (jmCurrentJahr !== "current" || !canWrite) {
        saveBtn.disabled = true;
        saveBtn.classList.add('d-none');
        return;
    }
    const changeCount = (jmPendingUpdates.length || 0) + (jmPendingMoves.length || 0) + (jmExclusionsChanged ? 1 : 0);
    if (window.SaveButtonKit) {
        SaveButtonKit.update(saveBtn, {
            count: changeCount,
            canWrite: true,
            isSaving: isSaving
        });
    } else {
        saveBtn.classList.remove('d-none');
        if (isSaving) {
            saveBtn.disabled = true;
            saveBtn.className = 'btn btn-sm btn-warning write-protected fw-bold';
            saveBtn.innerHTML = `<span class="spinner-border spinner-border-sm me-1"></span> Speichern...`;
        } else if (changeCount > 0) {
            saveBtn.disabled = false;
            saveBtn.className = 'btn btn-sm btn-warning write-protected fw-bold';
            saveBtn.innerHTML = `<i class="fas fa-save me-1"></i> Speichern (${changeCount})`;
        } else {
            saveBtn.disabled = true;
            saveBtn.className = 'btn btn-sm btn-outline-secondary write-protected';
            saveBtn.innerHTML = `💾 Gespeichert`;
        }
    }
}
window.updateJMSaveButtonState = updateJMSaveButtonState;

function renderJahresmeisterschaft(grid) {
    ensureJMResponsiveStylesOnce();
    if (!grid || grid.length < 10) {
        document.getElementById('jahresmeisterschaft-container').innerHTML = '<div class="alert alert-warning">Ungültige Datenstruktur empfangen.</div>';
        return;
    }

    let canWrite = (typeof hasWriteAccess === 'function') ? hasWriteAccess('jahresmeisterschaft') : true;
    if (jmCurrentJahr !== "current") {
        canWrite = false;
    }

    // Speichern-Button und Aktions-Buttons im Header steuern
    updateJMSaveButtonState();

    const actionsDropdown = document.getElementById('jm-actions-menu')?.closest('.dropdown');
    if (actionsDropdown) {
        actionsDropdown.classList.toggle('d-none', !canWrite);
    }

    // Live-Badge aktualisieren
    if (typeof updateJMSupabaseBadge === 'function') {
        updateJMSupabaseBadge(window._jmIsSupabase);
    }

    // Aktionen-Menü dynamisch füllen
    const actionsMenu = document.getElementById('jm-actions-menu');
    if (actionsMenu && canWrite) {
        if (jmCurrentJahr === "current") {
            const curYr = Number(window.jmCurrentSeasonYear || new Date().getFullYear());
            const existingArch = (window.jmSeasonsMeta || []).find(s => String(s.jahr) === String(curYr) && s.is_archived) || null;
            const archIsUpToDate = Boolean(existingArch && (!window.jmCurrentUpdatedAt || !existingArch.updated_at || new Date(existingArch.updated_at) >= new Date(window.jmCurrentUpdatedAt)));
            const archiveMenuItemHtml = archIsUpToDate
                ? `<li title="Für ${curYr} existiert bereits ein aktuelles, schreibgeschütztes Archiv. Du kannst direkt «Neues Jahr starten» ausführen."><span class="dropdown-item disabled text-success" style="pointer-events: none;"><i class="fas fa-check-circle me-2"></i>Saison ${curYr} bereits archiviert</span></li>`
                : existingArch
                    ? `<li title="Für ${curYr} existiert bereits ein älteres, schreibgeschütztes Archiv. Zum Aktualisieren wechsle oben ins Archiv ${curYr} und öffne dort als Admin ein Korrekturfenster."><span class="dropdown-item disabled text-warning" style="pointer-events: none;"><i class="fas fa-exclamation-triangle me-2"></i>Archiv ${curYr} vorhanden (veraltet)</span></li>`
                    : `<li title="Speichert den aktuellen Endstand (${curYr}) inkl. Auf-/Abstieg-Badges als schreibgeschütztes Jahresarchiv. Führe dies immer vor «Neues Jahr starten» aus."><a class="dropdown-item text-warning" href="#" onclick="runJMAction('archiviereJahresmeisterschaft', 'Jahr archivieren'); return false;"><i class="fas fa-archive me-2"></i>Saison ${curYr} archivieren</a></li>`;
            actionsMenu.innerHTML = `
                <li><a class="dropdown-item text-primary fw-semibold" href="#" onclick="openJMStandblattInboxModal()"><i class="fas fa-inbox me-2"></i>Eingereichte Standblätter...</a></li>
                <li><a class="dropdown-item text-success fw-semibold" href="#" onclick="openJMImportModal()"><i class="fas fa-file-import me-2"></i>Resultate importieren...</a></li>
                <li><hr class="dropdown-divider"></li>
                ${archiveMenuItemHtml}
                <li title="Führt Auf- und Abstieg durch (Top 2 hoch, letzte 2 runter), setzt alle Resultate sowie alte Auswärtsschiessen-Spalten zurück und wechselt auf das neue Jahr. Vorher unbedingt archivieren!"><a class="dropdown-item text-danger" href="#" onclick="runJMAction('jahresmeisterschaftZuruecksetzen', 'Neues Jahr starten')"><i class="fas fa-calendar-plus me-2"></i>Neues Jahr starten (Saisonwechsel &amp; Auf-/Abstieg)</a></li>
            `;
        } else {
            actionsMenu.innerHTML = `
                <li><a class="dropdown-item text-danger fw-bold" href="#" onclick="runDeleteArchivedYearAction('${jmCurrentJahr}')"><i class="fas fa-trash-alt me-2"></i>Archiv ${jmCurrentJahr} unwiderruflich löschen</a></li>
            `;
        }
    }

    // Statusspalte (Auf-/Abstieg) ermitteln
    let hasStatusCol = false;
    let statusColIndex = -1;
    if (grid[4]) {
        for (let c = 0; c < grid[4].length; c++) {
            const val = String(grid[4][c] || '').trim().toLowerCase();
            if (val === 'status') {
                hasStatusCol = true;
                statusColIndex = c;
                break;
            }
        }
    }

    // Dynamisches Maximum & Live-Berechnung ausführen
    const maxPercent = (typeof recalculateJMRawGrid === 'function')
        ? recalculateJMRawGrid(grid)
        : 1000;
    const colTotal = hasStatusCol ? 19 : 18;

    // Spaltenindizes anpassen (dynamisch bei verschobenen Spalten durch Status)
    const baseHeaderCols = [6,7,8,9,10,11,12,13,14,15,16,17, 41,42,43,44,45,46,47,48,49,50,51];
    const baseShooterCols = [6, 7, 8, 33, 34, 35, 36, 37, 38, 39, 13, 14, 15, 16, 17, 18, 27, 28, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51];

    const activeHeaderCols = baseHeaderCols.map(c => (hasStatusCol && c >= 6) ? c + 1 : c);
    const activeShooterCols = baseShooterCols.map(c => (hasStatusCol && c >= 6) ? c + 1 : c);

    // Spalten ab Spalte 42 (Index 41 / 42) filtern: nur anzeigen wenn ein Wettkampftitel vorhanden ist
    const limitIndex = hasStatusCol ? 42 : 41;
    const filteredHeaderCols = activeHeaderCols.filter(c => {
        if (c < limitIndex) return true;
        return hasValidTitle(grid, c);
    });

    // Nur Spalten anzeigen, die aktiv sind UND ab Spalte 42 einen Titel haben
    const visibleShooterCols = activeShooterCols.filter(c => {
        if (c >= limitIndex && !hasValidTitle(grid, c)) return false;
        return isColumnActive(grid, c);
    });

    let settingsHtml = `
        <div class="card rounded-4 border-0 shadow-sm mb-4">
            <div class="card-header bg-white py-3 px-4 border-bottom d-flex justify-content-between align-items-center flex-wrap gap-2">
                <button type="button" class="btn btn-link text-decoration-none p-0 text-start" title="Wettkämpfe, Maximalpunkte und Häkchen ein- bzw. ausblenden"
                        aria-expanded="${window._jmSettingsOpen ? 'true' : 'false'}" aria-controls="jm-settings-body"
                        onclick="window._jmSettingsOpen = !window._jmSettingsOpen; this.setAttribute('aria-expanded', String(window._jmSettingsOpen)); document.getElementById('jm-settings-body').classList.toggle('d-none', !window._jmSettingsOpen); this.querySelector('.jm-settings-chevron').className = 'fas ms-2 jm-settings-chevron ' + (window._jmSettingsOpen ? 'fa-chevron-up' : 'fa-chevron-down');">
                    <h5 class="mb-0 fw-bold text-primary d-inline"><i class="fas fa-sliders-h text-primary me-2" aria-hidden="true"></i>Wettkämpfe &amp; Maximalpunkte</h5>
                    <span class="badge bg-secondary-subtle text-secondary border ms-2 fw-normal">Für Fortgeschrittene</span>
                    <i class="fas ms-2 jm-settings-chevron ${window._jmSettingsOpen ? 'fa-chevron-up' : 'fa-chevron-down'} text-primary" aria-hidden="true"></i>
                </button>
                ${canWrite ? `
                    <div class="d-flex gap-2 flex-wrap">
                        <button class="btn btn-sm btn-primary rounded-pill fw-semibold shadow-xs" onclick="addNewAuswaertigesSchiessen()" title="Legt eine neue Spalte für ein Auswärtsschiessen an (Name und Maximalpunkte werden abgefragt)"><i class="fas fa-plus me-1" aria-hidden="true"></i>Neues Auswärtiges Schiessen</button>
                        <button class="btn btn-sm btn-outline-danger rounded-pill fw-semibold shadow-xs" onclick="openDeleteAuswaertigesModal()"><i class="fas fa-trash-alt me-1" aria-hidden="true"></i>Auswärtiges Schiessen löschen</button>
                    </div>
                ` : ''}
                <div class="dropdown">
                    <button class="btn btn-sm btn-outline-success rounded-pill fw-semibold shadow-xs dropdown-toggle" type="button" data-bs-toggle="dropdown" title="Liste der Auswärtsschiessen als PDF oder Excel ausgeben"><i class="fas fa-file-export me-1" aria-hidden="true"></i>Auswärtsschiessen exportieren</button>
                    <ul class="dropdown-menu dropdown-menu-end">
                        <li><a class="dropdown-item" href="#" onclick="event.preventDefault(); jmExportAuswaertigPdf()"><i class="fas fa-file-pdf text-danger me-2" aria-hidden="true"></i>Als PDF</a></li>
                        <li><a class="dropdown-item" href="#" onclick="event.preventDefault(); jmExportAuswaertigExcel()"><i class="fas fa-file-excel text-success me-2" aria-hidden="true"></i>Als Excel (.xlsx)</a></li>
                    </ul>
                </div>
            </div>
            <div id="jm-settings-body" class="card-body p-0 overflow-auto ${window._jmSettingsOpen ? '' : 'd-none'}" tabindex="0" role="region" aria-label="Wettkämpfe und Maximalpunkte">
                <div class="small text-muted px-4 py-2 border-bottom bg-light">
                    Hier legst du fest, welche Wettkämpfe zählen (Häkchen bei «Aktiv»), wie sie heissen und wie viele Punkte maximal möglich sind. Auswärtsschiessen fügst du oben mit «Neues Auswärtiges Schiessen» hinzu. Die Resultate selbst trägst du in den Ranglisten weiter unten ein.
                </div>
                <table class="table table-bordered table-sm align-middle mb-0 exclude-responsive" style="min-width: 800px; font-size: 0.85rem; table-layout: fixed;">
                    <thead class="table-light">
                        <tr>
                            <th scope="col" class="jm-sticky-settings ${hasStatusCol ? 'jm-has-status' : ''}">Einstellung</th>
                            ${filteredHeaderCols.map((c, colIndex) => {
                                const bgStyle = (colIndex % 2 === 1) ? 'background-color: #eef2f6;' : '';
                                let titleStr = grid[2][c] || ('Spalte '+(c+1));
                                if (c === colTotal) titleStr = `Total (max. ${maxPercent}%)`;
                                const colWidth = (c >= limitIndex) ? '125px' : '90px';
                                return `<th style="width: ${colWidth}; min-width: ${colWidth}; max-width: ${colWidth}; ${bgStyle}" class="text-center text-truncate" title="${escapeHtml(titleStr)}">${escapeHtml(titleStr)}</th>`;
                            }).join('')}
                        </tr>
                    </thead>
                    <tbody>
                        <!-- Checkboxen (Zeile 1) -->
                        <tr>
                            <td class="jm-sticky-settings ${hasStatusCol ? 'jm-has-status' : ''}"><strong>Aktiv (Checkboxen)</strong></td>
                            ${filteredHeaderCols.map((c, colIndex) => {
                                const limit = hasStatusCol ? 18 : 17;
                                const bgStyle = (colIndex % 2 === 1) ? 'background-color: #f7f9fc;' : '';
                                const colWidth = (c >= limitIndex) ? '125px' : '90px';
                                if (c <= limit) {
                                    const val = grid[0][c] || '';
                                    const isChecked = ['ja','j','x','1','true','yes','✓','✔','☑'].includes(val.toString().trim().toLowerCase());
                                    return `<td class="text-center" style="width: ${colWidth}; min-width: ${colWidth}; max-width: ${colWidth}; ${bgStyle}"><input type="checkbox" class="form-check-input write-protected" aria-label="${escapeHtml(grid[2][c] || ('Spalte '+(c+1)))} aktiv" ${canWrite ? '' : 'disabled'} ${isChecked ? 'checked' : ''} onchange="handleCellEdit(0, ${c}, this.checked ? 'TRUE' : 'FALSE')"></td>`;
                                }
                                return `<td class="bg-light" style="width: ${colWidth}; min-width: ${colWidth}; max-width: ${colWidth}; ${bgStyle}"></td>`;
                            }).join('')}
                        </tr>
                        <!-- Titel (Zeile 3) -->
                        <tr>
                            <td class="jm-sticky-settings ${hasStatusCol ? 'jm-has-status' : ''}"><strong>Wettkampf Titel</strong></td>
                            ${filteredHeaderCols.map((c, colIndex) => {
                                const val = grid[2][c] || '';
                                const bgStyle = (colIndex % 2 === 1) ? 'background-color: #f7f9fc;' : '';
                                const inputStyle = (colIndex % 2 === 1) ? 'background-color: #f7f9fc;' : '';
                                const colWidth = (c >= limitIndex) ? '125px' : '90px';
                                if (c >= limitIndex && canWrite) {
                                    return `
                                        <td style="width: ${colWidth}; min-width: ${colWidth}; max-width: ${colWidth}; ${bgStyle}" class="p-1">
                                            <div class="input-group input-group-sm">
                                                <input type="text" class="form-control form-control-sm write-protected text-center px-1" style="${inputStyle}" aria-label="Titel für Auswärtsschiessen ${escapeHtml(val)}" value="${escapeHtml(val)}" onchange="handleCellEdit(2, ${c}, this.value)">
                                                <button type="button" class="btn btn-outline-danger btn-sm px-2 write-protected jm-icon-btn" title="Auswärtiges Schiessen «${escapeHtml(val)}» löschen" aria-label="Auswärtiges Schiessen ${escapeHtml(val)} löschen" onclick="deleteAuswaertigesSchiessen(${c})"><i class="fas fa-trash-alt" aria-hidden="true"></i></button>
                                            </div>
                                        </td>
                                    `;
                                }
                                return `<td style="width: ${colWidth}; min-width: ${colWidth}; max-width: ${colWidth}; ${bgStyle}"><input type="text" class="form-control form-control-sm write-protected text-center" style="width: 100%; ${inputStyle}" aria-label="Titel Spalte ${c + 1}" ${canWrite ? '' : 'disabled readonly'} value="${escapeHtml(val)}" onchange="handleCellEdit(2, ${c}, this.value)"></td>`;
                            }).join('')}
                        </tr>
                        <!-- Max Werte (Zeile 4) -->
                        <tr>
                            <td class="jm-sticky-settings ${hasStatusCol ? 'jm-has-status' : ''}"><strong>Max. Punkte</strong></td>
                            ${filteredHeaderCols.map((c, colIndex) => {
                                const val = grid[3][c] || '';
                                const bgStyle = (colIndex % 2 === 1) ? 'background-color: #f7f9fc;' : '';
                                const inputStyle = (colIndex % 2 === 1) ? 'background-color: #f7f9fc;' : '';
                                const colWidth = (c >= limitIndex) ? '125px' : '90px';
                                return `<td style="width: ${colWidth}; min-width: ${colWidth}; max-width: ${colWidth}; ${bgStyle}"><input type="text" inputmode="decimal" class="form-control form-control-sm write-protected text-center" style="width: 100%; ${inputStyle}" aria-label="Max. Punkte ${escapeHtml(grid[2][c] || ('Spalte '+(c+1)))}" ${canWrite ? '' : 'disabled readonly'} value="${escapeHtml(val)}" onchange="handleCellEdit(3, ${c}, this.value)"></td>`;
                            }).join('')}
                        </tr>
                    </tbody>
                </table>
            </div>
        </div>
    `;

    // LIGA 1
    let ligenHtml = buildLigaTable("Liga 1", grid, 5, 12, canWrite, hasStatusCol, statusColIndex, visibleShooterCols, maxPercent);
    
    // LIGA 2
    ligenHtml += buildLigaTable("Liga 2", grid, 15, grid.length - 1, canWrite, hasStatusCol, statusColIndex, visibleShooterCols, maxPercent);

    // Tabs definieren mit Berücksichtigung von jmActiveTab
    const isLigenActive = (jmActiveTab === 'ligen');
    const isJuniorenActive = (jmActiveTab === 'junioren');
    const isMatrixActive = (jmActiveTab === 'matrix');
    const isGruppengewinneActive = (jmActiveTab === 'gruppengewinne');

    // Hinweisbanner: Archiv (schreibgeschützt inkl. Admin-Korrekturfenster) bzw. reine Leserechte
    let jmInfoBanner = '';
    if (jmCurrentJahr !== "current" || window.jmCurrentIsArchived) {
        if (window.SeasonGuardUI) {
            jmInfoBanner = window.SeasonGuardUI.renderBannerHtml({
                status: 'archived',
                isArchived: true,
                activeWindow: window.jmActiveCorrectionWindow,
                moduleName: 'jahresmeisterschaft',
                contestType: '',
                year: window.jmCurrentSeasonYear || jmCurrentJahr,
                unlockFnCall: `window.SeasonGuardUI.openCorrectionWindow('jahresmeisterschaft', '', ${Number(window.jmCurrentSeasonYear || jmCurrentJahr)}, () => loadJahresmeisterschaftData(true))`,
                lockFnCall: `window.SeasonGuardUI.closeCorrectionWindow('${window.jmActiveCorrectionWindow?.id || ''}', () => loadJahresmeisterschaftData(true))`
            });
        } else {
            jmInfoBanner = `
                <div class="alert alert-secondary d-flex align-items-start mb-3 rounded-4">
                    <i class="fas fa-lock me-3 mt-1"></i>
                    <div><strong>Archiv ${escapeHtml(jmCurrentJahr)} – schreibgeschützt.</strong> Du siehst den Stand der abgeschlossenen Saison und kannst nichts ändern. Um Resultate zu erfassen, wähle oben im Auswahlfeld «Jahresmeisterschaft (aktuell)».</div>
                </div>`;
        }
    } else if (!canWrite) {
        jmInfoBanner = `
            <div class="alert alert-info d-flex align-items-start mb-3 rounded-4">
                <i class="fas fa-eye me-3 mt-1"></i>
                <div><strong>Nur Ansicht.</strong> Du kannst die Ranglisten ansehen und exportieren, aber keine Resultate ändern.</div>
            </div>`;
    }

    // Kurzanleitung für Neueinsteiger (aufklappbar)
    const jmHelpHtml = `
        <details class="mb-3 border rounded-4 bg-white shadow-xs">
            <summary class="px-4 py-2 fw-semibold text-primary" style="cursor:pointer;"><i class="fas fa-question-circle me-2"></i>So funktioniert die Jahresmeisterschaft (Kurzanleitung)</summary>
            <div class="px-4 pb-3 pt-2 small text-muted">
                <ul class="mb-2 ps-3">
                    <li><strong>Resultate erfassen:</strong> Tippe die Punkte direkt in die Zelle des Schützen ein. Prozente, Streichresultat, Top&nbsp;4 SMM, «Auswärtiges 1/2» und das Total berechnet das System selbst.</li>
                    <li><strong>Automatisch übernehmen:</strong> Über «⚙️ Aktionen → Resultate importieren…» liest du Excel, PDF oder Fotos ein. Von Schützen eingereichte Belege findest du unter «Standblätter».</li>
                    <li><strong>Speichern nicht vergessen:</strong> Der Button oben rechts zeigt, wie viele Änderungen noch nicht gespeichert sind. Erst nach dem Speichern sind sie für alle sichtbar.</li>
                    <li><strong>Auswärtsschiessen &amp; Gruppengewinne:</strong> Erfasse jedes Schiessen in seiner eigenen Spalte. Die zwei prozentual besten zählen automatisch (gelb markiert). Im Reiter <strong>«🏆 Gruppengewinne (1301)»</strong> verwaltest du die Gruppenresultate, überträgst Gewinne mit 1 Klick in den Jahresbeitrag und exportierst die Auswertung als PDF oder Word für den Jahresbericht.</li>
                    <li><strong>Saisonende:</strong> Zuerst «Archivieren», danach «Neues Jahr starten» (Auf- und Abstieg). Alte Saisons wählst du oben im Auswahlfeld aus; sie sind schreibgeschützt.</li>
                </ul>
                <div><span class="badge bg-warning-subtle text-warning-emphasis border border-warning-subtle me-1">gelb</span>zählendes Auswärtsresultat
                    <span class="badge bg-success-subtle text-success border border-success-subtle ms-3 me-1">grün</span>zählende SMM-Runde (Top&nbsp;4)
                    <span class="ms-3 me-1 text-decoration-line-through">durchgestrichen</span>Streichresultat bzw. Streichrunde</div>
            </div>
        </details>`;

    // Bootstrap Tab-Layout mit Ansichts-Umschalter (Punkte / % / Kombi)
    let html = `
        ${jmInfoBanner}
        <div class="d-flex justify-content-between align-items-center mb-3 flex-wrap gap-2 jm-tabs-toolbar">
            <ul class="nav nav-tabs border-bottom-0 mb-0" id="jmTab" role="tablist">
                <li class="nav-item" role="presentation">
                    <button class="nav-link ${isLigenActive ? 'active' : ''} fw-bold text-dark px-4 py-2 border-0" id="ligen-tab" data-bs-toggle="tab" data-bs-target="#ligen-pane" type="button" role="tab" style="border-radius: var(--radius-sm) var(--radius-sm) 0 0; margin-right: 4px; background: rgba(0,0,0,0.03);" title="Rangliste Liga 1 und Liga 2: hier erfasst du die Resultate" onclick="jmSetActiveTab('ligen')">
                        <i class="fas fa-list-ol me-2" aria-hidden="true"></i>1. & 2. Liga
                    </button>
                </li>
                <li class="nav-item" role="presentation">
                    <button class="nav-link ${isJuniorenActive ? 'active' : ''} fw-bold text-dark px-4 py-2 border-0" id="junioren-tab" data-bs-toggle="tab" data-bs-target="#junioren-pane" type="button" role="tab" style="border-radius: var(--radius-sm) var(--radius-sm) 0 0; margin-right: 4px; background: rgba(0,0,0,0.03);" title="Eigene Rangliste für Nachwuchsschützen (U21) mit wählbaren Wettkämpfen" onclick="jmSetActiveTab('junioren')">
                        <i class="fas fa-user-graduate me-2" aria-hidden="true"></i>Junioren-Wertung (U21)
                    </button>
                </li>
                <li class="nav-item" role="presentation">
                    <button class="nav-link ${isMatrixActive ? 'active' : ''} fw-bold text-dark px-4 py-2 border-0" id="matrix-tab" data-bs-toggle="tab" data-bs-target="#matrix-pane" type="button" role="tab" style="border-radius: var(--radius-sm) var(--radius-sm) 0 0; margin-right: 4px; background: rgba(0,0,0,0.03);" title="Alle Spalten auf einen Blick (nur Ansicht, mit Excel-Export)" onclick="jmSetActiveTab('matrix')">
                        <i class="fas fa-table me-2" aria-hidden="true"></i>Gesamt-Matrix (Alle Spalten)
                    </button>
                </li>
                <li class="nav-item" role="presentation">
                    <button class="nav-link ${isGruppengewinneActive ? 'active' : ''} fw-bold text-dark px-4 py-2 border-0 position-relative" id="gruppengewinne-tab" data-bs-toggle="tab" data-bs-target="#gruppengewinne-pane" type="button" role="tab" style="border-radius: var(--radius-sm) var(--radius-sm) 0 0; background: rgba(255,193,7,0.12);" title="Auswärtige Schützengewinne Gruppen &amp; Einzel (Konto 1301), Schützen-Zuweisung, Übertrag in Jahresbeitrag &amp; Jahresbericht-Export" onclick="jmSetActiveTab('gruppengewinne')">
                        <i class="fas fa-trophy me-2 text-warning" aria-hidden="true"></i>Schützengewinne (1301)
                        <span id="jm-gg-tab-badge" class="badge rounded-pill bg-warning text-dark ms-1 d-none" style="font-size: 0.7rem;"></span>
                    </button>
                </li>
            </ul>
            <div class="d-flex align-items-center gap-2 jm-view-mode-bar">
                <span class="small text-muted fw-semibold me-1"><i class="fas fa-eye me-1" aria-hidden="true"></i>Wertung:</span>
                <div class="btn-group btn-group-sm rounded-pill shadow-xs p-1 bg-white border flex-wrap" role="group" aria-label="Ansichtsmodus">
                    <button type="button" class="btn btn-sm rounded-pill px-3 fw-semibold ${jmViewMode === 'points' ? 'btn-primary' : 'btn-light text-muted'}" onclick="setJMViewMode('points')" title="Punkte anzeigen">
                        <i class="fas fa-bullseye me-1" aria-hidden="true"></i>Punkte
                    </button>
                    <button type="button" class="btn btn-sm rounded-pill px-3 fw-semibold ${jmViewMode === 'percent' ? 'btn-primary' : 'btn-light text-muted'}" onclick="setJMViewMode('percent')" title="Berechnete Prozente (%) anzeigen">
                        <i class="fas fa-percent me-1" aria-hidden="true"></i>Prozent (%)
                    </button>
                    <button type="button" class="btn btn-sm rounded-pill px-3 fw-semibold ${jmViewMode === 'both' ? 'btn-primary' : 'btn-light text-muted'}" onclick="setJMViewMode('both')" title="Punkte und Prozente gleichzeitig anzeigen">
                        <i class="fas fa-columns me-1" aria-hidden="true"></i>Punkte &amp; %
                    </button>
                </div>
            </div>
        </div>
        <div class="tab-content" id="jmTabContent">
            <div class="tab-pane fade ${isLigenActive ? 'show active' : ''}" id="ligen-pane" role="tabpanel" aria-labelledby="ligen-tab">
                <!-- Kurzanleitung & Allgemeine Einstellungen -->
                ${jmHelpHtml}
                ${settingsHtml}
                ${ligenHtml}
            </div>
            <div class="tab-pane fade ${isJuniorenActive ? 'show active' : ''}" id="junioren-pane" role="tabpanel" aria-labelledby="junioren-tab">
                <div class="text-center py-4 text-muted"><i class="fas fa-spinner fa-spin me-2"></i>Lade Junioren-Daten...</div>
            </div>
            <div class="tab-pane fade ${isMatrixActive ? 'show active' : ''}" id="matrix-pane" role="tabpanel" aria-labelledby="matrix-tab">
                <div class="text-center py-4 text-muted"><i class="fas fa-spinner fa-spin me-2"></i>Lade Gesamt-Matrix...</div>
            </div>
            <div class="tab-pane fade ${isGruppengewinneActive ? 'show active' : ''}" id="gruppengewinne-pane" role="tabpanel" aria-labelledby="gruppengewinne-tab">
                <div class="text-center py-4 text-muted"><i class="fas fa-spinner fa-spin me-2"></i>Lade Gruppengewinne (Konto 1301)...</div>
            </div>
        </div>
    `;

    document.getElementById('jahresmeisterschaft-container').innerHTML = html;

    // Drag & Drop unter dem Jahr deaktiviert (Auf- und Abstieg erfolgt kontrolliert beim Saisonwechsel)
    
    // Check sizes initially
    checkLigaSizes();

    // Falls der Junioren-, Matrix- oder Gruppengewinne-Tab aktiv war, Inhalt sofort rendern
    if (isJuniorenActive) {
        renderJuniorenTabContent();
    } else if (isMatrixActive) {
        renderMatrixTabContent();
    } else if (isGruppengewinneActive && typeof window.jmRenderGruppengewinneTabPane === 'function') {
        window.jmRenderGruppengewinneTabPane();
    }

    // Tab-Badge für offene Gruppengewinne im Hintergrund aktualisieren
    if (typeof window.jmRefreshGruppengewinneBadge === 'function') {
        window.jmRefreshGruppengewinneBadge();
    }
}

function checkLigaSizes() {
    const tbody1 = document.getElementById('tbody-liga-1');
    if (!tbody1) return;
    const count = tbody1.querySelectorAll('tr').length;
    let banner = document.getElementById('liga1-warning-banner');
    
    if (count !== 8) {
        if (!banner) {
            banner = document.createElement('div');
            banner.id = 'liga1-warning-banner';
            banner.className = 'alert alert-danger fw-bold mt-3 mb-3 animate__animated animate__fadeIn';
            const card = tbody1.closest('.card');
            card.parentNode.insertBefore(banner, card);
        }
        banner.innerHTML = `<i class="fas fa-exclamation-triangle me-2"></i>Achtung: Liga 1 muss exakt 8 Schützen enthalten! (Aktuell: ${count}) <span class="fw-normal">Speichern ist erst möglich, wenn es genau 8 sind. Die Liga-Zuteilung ändert sich nur beim Saisonwechsel; melde dich bei Unklarheiten beim Administrator.</span>`;
    } else if (banner) {
        banner.remove();
    }
}

function buildLigaTable(title, grid, startRow, endRow, canWrite, hasStatusCol, statusColIndex, visibleShooterCols, maxPercent) {
    let tbodyHtml = '';
    
    const limitIndex = hasStatusCol ? 42 : 41;
    const rawStart = hasStatusCol ? 34 : 33;
    const rawEnd = hasStatusCol ? 40 : 39;
    const rawCols = [rawStart, rawStart + 1, rawStart + 2, rawStart + 3, rawStart + 4, rawStart + 5, rawStart + 6];

    // Gültige Schützen ermitteln und nach Total in % absteigend sortieren
    const shooterRows = [];
    for (let r = startRow; r <= endRow; r++) {
        if (!grid[r]) continue;
        const vorname = grid[r][2] || ''; // C
        const nachname = grid[r][1] || ''; // B
        if (!nachname && !vorname) continue;
        shooterRows.push({ rowIndex: r, rowData: grid[r] });
    }

    const totalCol = hasStatusCol ? 19 : 18;

    // Anzahl zählender Auswärtsresultate (Checkboxen «Auswärtiges 1/2» in Zeile 0) für die Markierung
    const auswSlotCols = hasStatusCol ? [15, 16] : [14, 15];
    const auswSlots = auswSlotCols.filter(sc => ['ja','j','x','1','true','yes','✓','✔','☑'].includes(String(grid[0] && grid[0][sc] !== undefined ? grid[0][sc] : '').trim().toLowerCase())).length;
    const colStreich = hasStatusCol ? 32 : 31;
    shooterRows.sort((a, b) => {
        const valA = parseFloat(String(a.rowData[totalCol] || '').replace(/%/g, '').trim()) || 0;
        const valB = parseFloat(String(b.rowData[totalCol] || '').replace(/%/g, '').trim()) || 0;
        return valB - valA;
    });

    for (const s of shooterRows) {
        const r = s.rowIndex;
        const vorname = s.rowData[2] || '';
        const nachname = s.rowData[1] || '';
        const shooterStreich = parseFloat(String(s.rowData[colStreich] || '0').replace(',', '.')) || 0;
        let streichMarked = false; // Garantiert, dass bei identischen Tiefstwerten visuell nur genau 1 Resultat gestrichen wird

        // Zählende Auswärtsresultate (prozentual beste, gemäss aktiven Slots «Auswärtiges 1/2») ermitteln
        const countedAuswCols = new Set();
        if (auswSlots > 0) {
            const auswResults = [];
            visibleShooterCols.forEach(vc => {
                if (vc < limitIndex) return;
                const pts = parseFloat(String(s.rowData[vc] === undefined || s.rowData[vc] === null ? '' : s.rowData[vc]).replace(',', '.'));
                const maxPts = parseFloat(String(grid[3][vc] || '').replace(',', '.')) || 100;
                if (!isNaN(pts) && pts > 0 && maxPts > 0) auswResults.push({ col: vc, pct: (pts / maxPts) * 100 });
            });
            auswResults.sort((a, b) => b.pct - a.pct).slice(0, auswSlots).forEach(x => countedAuswCols.add(x.col));
        }

        // Die 4 besten Mannschaftsrunden für diesen Schützen ermitteln
        const mRounds = [];
        rawCols.forEach(colIdx => {
            const rawVal = s.rowData[colIdx];
            const num = parseFloat(String(rawVal || '').replace(',', '.'));
            if (!isNaN(num) && num > 0) {
                mRounds.push({ col: colIdx, score: num });
            }
        });
        mRounds.sort((a, b) => b.score - a.score);
        const top4MannschaftCols = new Set(mRounds.slice(0, 4).map(item => item.col));

        let statusTd = '';
        if (hasStatusCol && statusColIndex !== -1) {
            const statusVal = String(s.rowData[statusColIndex] || '').trim();
            let badgeHtml = '';
            if (statusVal.includes('Aufstieg')) {
                badgeHtml = `<span class="badge bg-success">${escapeHtml(statusVal)}</span>`;
            } else if (statusVal.includes('Abstieg')) {
                badgeHtml = `<span class="badge bg-danger">${escapeHtml(statusVal)}</span>`;
            } else if (statusVal !== '') {
                badgeHtml = `<span class="badge bg-secondary">${escapeHtml(statusVal)}</span>`;
            }
            statusTd = `<td style="width: 100px; min-width: 100px; max-width: 100px;" class="text-center">${badgeHtml}</td>`;
        }

        tbodyHtml += `<tr data-row="${r}">
            <td class="fw-bold jm-sticky-shooter">${escapeHtml(vorname)} ${escapeHtml(nachname)}</td>
            ${statusTd}
            ${visibleShooterCols.map((c, colIndex) => {
                let val = s.rowData[c] || '';
                if (typeof val === 'string' && (val.includes('#NUM!') || val.includes('#REF!'))) {
                    val = '';
                }
                const colTitle = String(grid[2][c] || '').trim().toLowerCase();
                const isAuswaertiges = colTitle.includes('auswärts') || colTitle.includes('ausw');
                const isPercent = colTitle.includes('%');
                const isTotal = colTitle.includes('total') || colTitle === 'tot' || colTitle === 't';
                const isMannschaft = colTitle.includes('mannschaft');
                
                const bgStyle = (colIndex % 2 === 1) ? 'background-color: #f7f9fc;' : '';
                const inputStyle = (colIndex % 2 === 1) ? 'background-color: #f7f9fc;' : '';
                
                if (isTotal) {
                    const totalBg = (colIndex % 2 === 1) ? 'background-color: #e2e6ea;' : '';
                    const totalText = val !== '' ? (escapeHtml(val) + ' %') : '0.00 %';
                    return `<td style="width: 90px; min-width: 90px; max-width: 90px; ${bgStyle}">
                        <input type="text" class="form-control form-control-sm fw-bold text-center text-primary" 
                               style="width: 100%; ${totalBg}" readonly value="${totalText}" 
                               data-cell="total" data-r="${r}" data-c="${c}">
                    </td>`;
                }

                // Auswärtsschiessen (ab Spalte limitIndex / 41 bzw. 42) sind reine Punkteresultate (z. B. 95)
                const isSingleAuswaertig = (c >= limitIndex);
                if (isSingleAuswaertig) {
                    const isCountedAusw = countedAuswCols.has(c);
                    const countedStyle = isCountedAusw ? 'background-color: #fff3cd; font-weight: 700; border-color: #ffc107;' : '';
                    return `<td style="width: 90px; min-width: 90px; max-width: 90px; ${bgStyle}">
                        <input type="text" inputmode="decimal" class="form-control form-control-sm write-protected text-center" 
                               style="width: 100%; ${inputStyle} ${countedStyle}" ${canWrite ? '' : 'disabled readonly'} 
                               value="${escapeHtml(val)}" 
                               data-r="${r}" data-c="${c}" data-cell="input"
                               aria-label="${escapeHtml(vorname)} ${escapeHtml(nachname)}, ${escapeHtml(grid[2][c] || ('Spalte ' + (c + 1)))}"
                               title="${escapeHtml(grid[2][c] || '')}: ${escapeHtml(val)} Punkte${isCountedAusw ? ' – zählt für die Jahresmeisterschaft (eines der besten Auswärtsresultate)' : ''}" 
                               onchange="handleCellEdit(${r}, ${c}, this.value, this)"
                               onkeydown="handleCellKeydown(event, ${r}, ${c}, this)">
                    </td>`;
                }

                // Prozentwert für die Zelle ermitteln
                let pct = 0;
                let pctStr = '';
                const rawNum = parseFloat(String(val).replace(',', '.'));
                if (!isNaN(rawNum) && rawNum > 0) {
                    pct = getColumnPercentage(grid, r, c, hasStatusCol);
                    if (pct > 0) {
                        pctStr = (Math.round(pct * 100) / 100).toFixed(2) + '%';
                    }
                }

                // Prüfen auf Mannschaftsrunde (Top 4 vs Streichrunde)
                const isRawMannschaft = (c >= rawStart && c <= rawEnd);
                let isMannschaftStreich = false;
                let isCountedMannschaft = false;
                if (isRawMannschaft && rawNum > 0) {
                    if (top4MannschaftCols.has(c)) {
                        isCountedMannschaft = true;
                    } else {
                        isMannschaftStreich = true;
                    }
                }

                // Prüfen ob dieser Wettkampf das Haupt-Streichresultat des Schützen ist (genau ein Treffer!)
                // WICHTIG: Gilt nur für Meisterschaftswettkämpfe, NICHT für die Rohrunden der Mannschaft!
                let isStreich = false;
                if (!isRawMannschaft && !streichMarked && pct > 0 && shooterStreich > 0 && Math.abs(pct - shooterStreich) < 0.05) {
                    isStreich = true;
                    streichMarked = true;
                }

                let cellContent = '';

                const normalCol = (hasStatusCol && c >= 6) ? c - 1 : c;
                const isTopAuswaertiges = (normalCol === 14 || normalCol === 15);

                if (isTopAuswaertiges || isPercent) {
                    const calcBg = (colIndex % 2 === 1) ? 'background-color: #e2e6ea;' : '';
                    let displayVal = escapeHtml(val);
                    if (jmViewMode === 'percent' && pctStr) displayVal = pctStr;

                    const titleTooltip = isTopAuswaertiges 
                        ? `Auswärtiges ${normalCol === 14 ? '1' : '2'} (wird automatisch aus den beiden besten Auswärtsschiessen ermittelt)${pctStr ? ` | ${pctStr}` : ''}`
                        : (pctStr ? `Wert: ${escapeHtml(val)} | Prozent: ${pctStr}` : '');

                    cellContent = `
                        <input type="text" class="form-control form-control-sm write-protected text-center" 
                               style="width: 100%; cursor: default; ${calcBg}" readonly value="${displayVal}" 
                               data-r="${r}" data-c="${c}"
                               title="${titleTooltip}">
                    `;
                    if (jmViewMode === 'both' && pctStr) {
                        cellContent += `
                            <div class="mt-1 d-flex justify-content-center">
                                <span class="badge ${isStreich ? 'bg-warning-subtle text-danger border border-warning' : 'bg-primary-subtle text-primary border border-primary-subtle'} px-1 py-0" 
                                      style="font-size: 10px; font-weight: 600;" 
                                      title="${isStreich ? `Streichresultat (-${shooterStreich}%)` : `Prozentwert: ${pctStr}`}">
                                    ${isStreich ? '<i class="fas fa-strikethrough me-1"></i>' : ''}${pctStr}
                                </span>
                            </div>
                        `;
                    }
                } else if (jmViewMode === 'percent') {
                    // Modus Prozent: Zeigt die berechneten % an
                    const displayVal = pctStr || (val ? '0%' : '–');
                    const isStruck = isStreich || isMannschaftStreich;
                    const isGreen = isCountedMannschaft && !isStruck;
                    cellContent = `
                        <div class="position-relative">
                            <input type="text" class="form-control form-control-sm text-center ${isStruck ? 'text-muted text-decoration-line-through opacity-75' : (isGreen ? 'text-success fw-bold' : (pct > 0 ? 'text-primary fw-bold' : 'text-muted'))}" 
                                   style="width: 100%; ${inputStyle}" readonly value="${displayVal}"
                                   data-r="${r}" data-c="${c}"
                                   title="${escapeHtml(val)} Punkte (Max: ${grid[3][c] || '–'})${isMannschaftStreich ? ' [SMM Streichrunde (zählt nicht)]' : (isCountedMannschaft ? ' [Top 4 SMM gewertet]' : (isStreich ? ' [Haupt-Streichresultat]' : ''))}">
                        </div>
                    `;
                } else if (jmViewMode === 'both') {
                    // Modus Kombi: Punkte-Eingabefeld + intelligenter Badge
                    const isStruck = isStreich || isMannschaftStreich;
                    let badgeClass = 'bg-primary-subtle text-primary border border-primary-subtle';
                    let badgeTitle = `Prozentwert: ${pctStr}`;
                    let badgeIcon = '';
                    if (isMannschaftStreich) {
                        badgeClass = 'bg-secondary-subtle text-muted border border-secondary-subtle text-decoration-line-through';
                        badgeTitle = 'Streichrunde SMM (zählt nicht)';
                        badgeIcon = '<i class="fas fa-strikethrough me-1"></i>';
                    } else if (isCountedMannschaft) {
                        badgeClass = 'bg-success-subtle text-success border border-success-subtle';
                        badgeTitle = 'Zählt für Jahresmeisterschaft (Top 4 SMM)';
                        badgeIcon = '<i class="fas fa-check me-1"></i>';
                    } else if (isStreich) {
                        badgeClass = 'bg-warning-subtle text-danger border border-warning';
                        badgeTitle = `Haupt-Streichresultat (-${shooterStreich}%)`;
                        badgeIcon = '<i class="fas fa-strikethrough me-1"></i>';
                    }

                    cellContent = `
                        <div class="d-flex flex-column align-items-center">
                            <input type="text" inputmode="decimal" class="form-control form-control-sm write-protected text-center ${isStruck ? 'text-decoration-line-through text-muted opacity-75' : (isCountedMannschaft ? 'fw-semibold' : '')}" 
                                   style="width: 100%; ${inputStyle}" ${canWrite ? '' : 'disabled readonly'} 
                                   value="${escapeHtml(val)}" 
                                   data-r="${r}" data-c="${c}" data-cell="input"
                                   aria-label="${escapeHtml(vorname)} ${escapeHtml(nachname)}, ${escapeHtml(grid[2][c] || ('Spalte ' + (c + 1)))}"
                                   onchange="handleCellEdit(${r}, ${c}, this.value, this)"
                                   onkeydown="handleCellKeydown(event, ${r}, ${c}, this)">
                            <div class="mt-1" style="min-height: 16px;">
                                ${pctStr ? `
                                    <span class="badge ${badgeClass} px-1 py-0" 
                                          style="font-size: 10px; font-weight: 600;" 
                                          title="${badgeTitle}">
                                        ${badgeIcon}${pctStr}
                                    </span>
                                ` : ''}
                            </div>
                        </div>
                    `;
                } else {
                    // Modus Standard (Punkte)
                    const isStruck = isStreich || isMannschaftStreich;
                    let titleNote = '';
                    if (isMannschaftStreich) titleNote = ' | Streichrunde SMM (zählt nicht)';
                    else if (isCountedMannschaft) titleNote = ' | Top 4 SMM gewertet';
                    else if (isStreich) titleNote = ' | Haupt-Streichresultat';

                    cellContent = `
                        <input type="text" inputmode="decimal" class="form-control form-control-sm write-protected text-center ${isStruck ? 'text-muted text-decoration-line-through opacity-75' : (isCountedMannschaft ? 'fw-bold' : '')}" 
                               style="width: 100%; ${inputStyle}" ${canWrite ? '' : 'disabled readonly'} 
                               value="${escapeHtml(val)}" 
                               data-r="${r}" data-c="${c}" data-cell="input"
                               aria-label="${escapeHtml(vorname)} ${escapeHtml(nachname)}, ${escapeHtml(grid[2][c] || ('Spalte ' + (c + 1)))}"
                               title="${pctStr ? `Prozent: ${pctStr}` : ''}${titleNote}"
                               onchange="handleCellEdit(${r}, ${c}, this.value, this)"
                               onkeydown="handleCellKeydown(event, ${r}, ${c}, this)">
                    `;
                }

                return `<td style="width: 90px; min-width: 90px; max-width: 90px; ${bgStyle}">${cellContent}</td>`;
            }).join('')}
        </tr>`;
    }

    const tbodyId = title.replace(/\s+/g, '-').toLowerCase();
    const statusTh = hasStatusCol ? `<th style="width: 100px; min-width: 100px; max-width: 100px;">Status</th>` : '';

    return `
        <div class="card rounded-4 border-0 shadow-sm mb-4">
            <div class="card-header bg-white py-3 px-4 border-bottom d-flex justify-content-between align-items-center">
                <h5 class="mb-0 fw-bold text-primary"><i class="fas fa-trophy text-warning me-2"></i>${title}</h5>
            </div>
            <div class="card-body p-0 overflow-auto" tabindex="0" role="region" aria-label="Rangliste ${escapeHtml(title)}">
                <table class="table table-hover table-sm align-middle mb-0 exclude-responsive" style="min-width: 800px; font-size: 0.9rem; table-layout: fixed;">
                    <thead class="table-light">
                        <tr>
                            <th scope="col" class="jm-sticky-shooter">Schütze</th>
                            ${statusTh}
                            ${visibleShooterCols.map((c, colIndex) => {
                                const bgStyle = (colIndex % 2 === 1) ? 'background-color: #eef2f6;' : '';
                                let titleStr = grid[2][c] || ('Spalte '+(c+1));
                                let headerHtml = escapeHtml(titleStr);
                                let thTitle = titleStr;
                                if (c === totalCol) {
                                    titleStr = `Total (max. ${maxPercent || 1000}%)`;
                                    headerHtml = escapeHtml(titleStr);
                                    thTitle = titleStr;
                                } else if (c >= rawStart && c <= rawEnd) {
                                    const rNum = c - rawStart + 1;
                                    thTitle = `Mannschaftsmeisterschaft Runde ${rNum} (Die besten 4 Runden zählen)`;
                                    headerHtml = `<div class="d-flex flex-column align-items-center" style="line-height: 1.1;"><span class="badge bg-info-subtle text-info-emphasis border border-info-subtle px-1 py-0 mb-1" style="font-size: 8px; font-weight: 700;">SMM</span><span>R${rNum}</span></div>`;
                                }
                                return `<th style="width: 90px; min-width: 90px; max-width: 90px; ${bgStyle}" class="text-center text-truncate align-middle" title="${escapeHtml(thTitle)}">${headerHtml}</th>`;
                            }).join('')}
                        </tr>
                    </thead>
                    <tbody id="tbody-${tbodyId}">
                        ${tbodyHtml}
                    </tbody>
                </table>
            </div>
        </div>
    `;
}

function getCompCategory(c, hasStatusCol, grid = (typeof jmRawGrid !== 'undefined' ? jmRawGrid : null)) {
    if (!grid || !grid[2]) return null;
    const colTotal = hasStatusCol ? 19 : 18;
    const firstCompCol = hasStatusCol ? 7 : 6;
    const normalCol = (hasStatusCol && c >= 6) ? c - 1 : c;

    // Fix verdrahtet ist ausschliesslich die Mannschaft (Spalten 9..12 bzw. Runden 33..39)
    if ((normalCol >= 9 && normalCol <= 12) || (normalCol >= 33 && normalCol <= 39)) {
        return "Mannschaft";
    }

    // Alle anderen Meisterschafts-Wettkämpfe vor TOTAL nehmen ihren Namen dynamisch aus Zeile 3 (grid[2][c])
    if (c >= firstCompCol && c < colTotal) {
        const title = String(grid[2][c] || '').trim();
        return title || (`Spalte ${c + 1}`);
    }

    return null;
}

function isCategoryExcluded(grid, category, hasStatusCol) {
    if (!category) return false;
    // Unterstützung für "Mannschaft" sowie historisches "Mannschaftsschießen"
    if (category === "Mannschaft" || category === "Mannschaftsschießen") {
        return jmJuniorExclusions["Mannschaft"] === true || jmJuniorExclusions["Mannschaftsschießen"] === true;
    }
    return jmJuniorExclusions[category] === true;
}

function getJuniorCategories(grid, hasStatusCol) {
    if (!grid || !grid[2]) return [];
    const colTotal = hasStatusCol ? 19 : 18;
    const firstCompCol = hasStatusCol ? 7 : 6;
    const categories = [];
    const seen = new Set();

    for (let c = firstCompCol; c < colTotal; c++) {
        const cat = getCompCategory(c, hasStatusCol, grid);
        if (cat && cat.toLowerCase() !== 'leer' && !seen.has(cat)) {
            seen.add(cat);
            categories.push(cat);
        }
    }
    return categories;
}

function getColumnPercentage(grid, r, c, hasStatusCol) {
    if (!grid || !grid[r]) return 0;
    const colTotal = hasStatusCol ? 19 : 18;
    const limitIndex = hasStatusCol ? 42 : 41;

    // Auswärtsschiessen ab limitIndex sind reine Punkteresultate ohne Prozentwert
    if (c >= limitIndex) {
        return 0;
    }

    const title = String(grid[2][c] || '').trim();
    if (!title || title.toLowerCase() === 'leer') return 0;

    // Sonderfall Auswärtiges 1 & 2
    const normalCol = (hasStatusCol && c >= 6) ? c - 1 : c;
    if (normalCol === 14) {
        const pctCol = hasStatusCol ? 28 : 27;
        return parseFloat(String(grid[r][pctCol] || '').replace(/%/g, '').trim()) || 0;
    }
    if (normalCol === 15) {
        const pctCol = hasStatusCol ? 29 : 28;
        return parseFloat(String(grid[r][pctCol] || '').replace(/%/g, '').trim()) || 0;
    }

    // Sonderfall Roh-Mannschaftsrunden 33..39 (bzw. 34..40):
    // Maximum ist 200 Punkte; darf NICHT in den Spalten 'Mannschaft #1..#4 %' nachgeschlagen werden!
    const rawStart = hasStatusCol ? 34 : 33;
    const rawEnd = hasStatusCol ? 40 : 39;
    if (c >= rawStart && c <= rawEnd) {
        const val = parseFloat(String(grid[r][c] || '').replace(',', '.').trim());
        const maxVal = parseFloat(String(grid[3][c] || '').replace(',', '.').trim()) || 200;
        if (isNaN(val) || val <= 0 || isNaN(maxVal) || maxVal <= 0) return 0;
        return (val / maxVal) * 100;
    }

    // 1. Suche nach korrespondierender Spalte '<Wettkampf> %'
    const pctCol = grid[2].findIndex((t, idx) => idx > colTotal && String(t || '').trim().toLowerCase() === (title.toLowerCase() + ' %'));
    if (pctCol !== -1 && grid[r][pctCol] !== undefined && grid[r][pctCol] !== '') {
        const p = parseFloat(String(grid[r][pctCol]).replace(/%/g, '').replace(',', '.').trim());
        if (!isNaN(p) && p > 0) return p;
    }

    // 2. Fallback: Punkte geteilt durch Max-Punkte
    const val = parseFloat(String(grid[r][c] || '').replace(',', '.').trim());
    const maxVal = parseFloat(String(grid[3][c] || '').replace(',', '.').trim());
    if (isNaN(val) || isNaN(maxVal) || maxVal <= 0) return 0;
    return (val / maxVal) * 100;
}

function renderJuniorenTabContent() {
    const grid = jmRawGrid;
    if (!grid || grid.length < 10) return;

    let canWrite = hasWriteAccess('jahresmeisterschaft');
    if (jmCurrentJahr !== "current") {
        canWrite = false;
    }

    // Statusspalte (Auf-/Abstieg) ermitteln
    let hasStatusCol = false;
    if (grid[4]) {
        hasStatusCol = grid[4].some(val => String(val || '').trim().toLowerCase() === 'status');
    }

    const baseHeaderCols = [6,7,8,9,10,11,12,13,14,15,16,17, 41,42,43,44,45,46,47,48,49,50,51];
    const baseShooterCols = [6, 7, 8, 33, 34, 35, 36, 37, 38, 39, 13, 14, 15, 16, 17, 18, 27, 28, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51];

    const activeHeaderCols = baseHeaderCols.map(c => (hasStatusCol && c >= 6) ? c + 1 : c);
    const activeShooterCols = baseShooterCols.map(c => (hasStatusCol && c >= 6) ? c + 1 : c);

    const limitIndex = hasStatusCol ? 42 : 41;
    const visibleShooterCols = activeShooterCols.filter(c => {
        if (c >= limitIndex && !hasValidTitle(grid, c)) return false;
        return isColumnActive(grid, c);
    });

    // Dynamische Kategorien aus Zeile 3 ermitteln (nur Mannschaft fix verdrahtet)
    const juniorCategories = getJuniorCategories(grid, hasStatusCol);

    // Schalter UI rendern
    let switchesHtml = `
        <div class="card shadow-sm mb-4">
            <div class="card-header bg-secondary text-white">
                <h5 class="mb-0"><i class="fas fa-sliders-h me-2"></i>Wettkämpfe für Junioren-Wertung filtern</h5>
            </div>
            <div class="card-body">
                <p class="small text-muted mb-3">Deaktiviere Schalter, um die entsprechenden Resultate aus dem Total der Junioren auszuschliessen.</p>
                <div class="d-flex flex-wrap gap-4">
    `;

    juniorCategories.forEach(comp => {
        const isExcluded = isCategoryExcluded(grid, comp, hasStatusCol);
        const switchId = 'switch-junior-' + comp.replace(/[^a-zA-Z0-9_-]/g, '_');
        switchesHtml += `
            <div class="form-check form-switch form-check-inline">
                <input class="form-check-input" type="checkbox" role="switch" id="${switchId}" data-comp="${escapeHtml(comp)}" ${isExcluded ? '' : 'checked'} ${canWrite ? '' : 'disabled'} onchange="handleJuniorSwitchChange(this)">
                <label class="form-check-label fw-semibold" for="${switchId}">${escapeHtml(comp)}</label>
            </div>
        `;
    });

    switchesHtml += `
                </div>
            </div>
        </div>
    `;

    // Junioren filtern & Berechnen
    let jahrgangColIdx = -1;
    if (grid[4]) {
        jahrgangColIdx = grid[4].findIndex(val => String(val || '').trim().toLowerCase() === 'jahrgang');
    }
    if (jahrgangColIdx === -1) jahrgangColIdx = 3;

    const currentYear = (typeof jmResolveActiveSeasonYear === 'function')
        ? jmResolveActiveSeasonYear()
        : ((jmCurrentJahr && jmCurrentJahr !== "current" && parseInt(jmCurrentJahr, 10)) || window.jmCurrentSeasonYear || new Date().getFullYear());
    const juniors = [];
    const totalCol = hasStatusCol ? 19 : 18;
    const rawStart = hasStatusCol ? 34 : 33;
    const rawEnd = hasStatusCol ? 40 : 39;
    const seasonJrMeta = (typeof jmEvaluateJuniorForGridRow === 'function')
        ? jmEvaluateJuniorForGridRow(grid, -1, hasStatusCol, jmJuniorExclusions)
        : { maxPercent: 800 };
    const juniorMaxPercent = seasonJrMeta.maxPercent;

    for (let r = 5; r < grid.length; r++) {
        if (r === 13 || r === 14) continue; // Excluded rows
        if (!grid[r]) continue;
        const vorname = grid[r][2] || '';
        const nachname = grid[r][1] || '';
        if (!nachname && !vorname) continue;

        let jg = 0;
        const rawJg = grid[r][jahrgangColIdx];
        if (rawJg) {
            const match = String(rawJg).match(/\b(19|20)\d{2}\b/);
            jg = match ? parseInt(match[0]) : 0;
        }
        if (jg <= 0 || (currentYear - jg) > 21) continue;

        const jrEval = (typeof jmEvaluateJuniorForGridRow === 'function')
            ? jmEvaluateJuniorForGridRow(grid, r, hasStatusCol, jmJuniorExclusions)
            : { total: parseFloat(String(grid[r][totalCol] || '').replace(/%/g, '').trim()) || 0, streich: 0 };

        juniors.push({
            rowIndex: r,
            vorname,
            nachname,
            jahrgang: jg,
            originalRow: grid[r],
            virtualTotal: jrEval.total,
            juniorStreich: jrEval.streich
        });
    }

    // Sort juniors
    juniors.sort((a, b) => b.virtualTotal - a.virtualTotal);

    // Junioren-Tabelle rendern
    let tableHtml = `
        <div class="card shadow-sm mb-4">
            <div class="card-header bg-primary text-white">
                <h5 class="mb-0"><i class="fas fa-user-graduate me-2"></i>Rangliste U21 Junioren</h5>
            </div>
            <div class="card-body overflow-auto" tabindex="0" role="region" aria-label="Rangliste U21 Junioren">
                <table class="table table-hover table-sm align-middle exclude-responsive" style="min-width: 800px; font-size: 0.9rem; table-layout: fixed;">
                    <thead class="table-light">
                        <tr>
                            <th scope="col" class="jm-sticky-jr-rank">Rang</th>
                            <th scope="col" class="jm-sticky-jr-name">Schütze</th>
                            <th style="width: 80px;" class="text-center">Jahrgang</th>
                            <th style="width: 130px;" class="text-center">Virtuelles Total<div class="small fw-normal text-muted" style="font-size: 0.75rem;">(max. ${juniorMaxPercent}%)</div></th>
                            ${visibleShooterCols.map((c, colIndex) => {
                                const bgStyle = (colIndex % 2 === 1) ? 'background-color: #eef2f6;' : '';
                                return `<th style="width: 90px; min-width: 90px; max-width: 90px; ${bgStyle}" class="text-center text-truncate" title="${escapeHtml(grid[2][c] || '')}">${escapeHtml(grid[2][c] || ('Spalte '+(c+1)))}</th>`;
                            }).join('')}
                        </tr>
                    </thead>
                    <tbody>
    `;

    if (juniors.length === 0) {
        tableHtml += `<tr><td colspan="${4 + visibleShooterCols.length}" class="text-center py-4 text-muted">Keine Junioren (U21) registriert oder aktiv.</td></tr>`;
    } else {
        juniors.forEach((jr, idx) => {
            let jrStreichMarked = false;
            tableHtml += `
                <tr>
                    <td class="fw-bold text-center jm-sticky-jr-rank">${idx + 1}</td>
                    <td class="fw-bold jm-sticky-jr-name">${escapeHtml(jr.vorname)} ${escapeHtml(jr.nachname)}</td>
                    <td class="text-center">${jr.jahrgang}</td>
                    <td class="text-center text-primary fw-bold">${jr.virtualTotal.toFixed(2)} %</td>
                    ${visibleShooterCols.map((c, colIndex) => {
                        let val = jr.originalRow[c] || '';
                        if (typeof val === 'string' && (val.includes('#NUM!') || val.includes('#REF!'))) {
                            val = '-';
                        }
                        const colTitle = String(grid[2][c] || '').trim().toLowerCase();
                        const isTotal = colTitle.includes('total') || colTitle === 'tot' || colTitle === 't';
                        const bgStyle = (colIndex % 2 === 1) ? 'background-color: #f7f9fc;' : '';
                        
                        const cat = getCompCategory(c, hasStatusCol, grid);
                        const isExcluded = cat && isCategoryExcluded(grid, cat, hasStatusCol);
                        const isRawMannschaft = (c >= rawStart && c <= rawEnd);
                        const isSingleAuswaertig = (c >= limitIndex);

                        let pct = 0;
                        let pctStr = '';
                        if (!isTotal && val !== '' && val !== '-' && !isSingleAuswaertig) {
                            pct = getColumnPercentage(grid, jr.rowIndex, c, hasStatusCol);
                            pctStr = pct > 0 ? (Math.round(pct * 100) / 100).toFixed(2) + '%' : '';
                        }

                        let isJrStreich = false;
                        if (!isExcluded && !isTotal && !isSingleAuswaertig && !isRawMannschaft && !jrStreichMarked && pct > 0 && jr.juniorStreich > 0 && Math.abs(pct - jr.juniorStreich) < 0.05) {
                            isJrStreich = true;
                            jrStreichMarked = true;
                        }

                        const cellStyle = (isExcluded || isJrStreich) ? 'text-decoration: line-through; opacity: 0.55;' : '';
                        const cellTitle = isJrStreich ? ` title="Haupt-Streichresultat Junioren (-${jr.juniorStreich.toFixed(2)}%)"` : '';
                        const tdBg = isTotal ? 'background-color: #e2e6ea;' : bgStyle;

                        let displayVal = escapeHtml(val);
                        if (!isTotal && val !== '' && val !== '-' && !isSingleAuswaertig) {
                            if (jmViewMode === 'percent' && pctStr) {
                                displayVal = `<span class="fw-bold ${isJrStreich ? 'text-danger' : 'text-primary'}">${pctStr}</span>`;
                            } else if (jmViewMode === 'both' && pctStr) {
                                displayVal = `
                                    <div class="d-flex flex-column align-items-center">
                                        <span>${escapeHtml(val)}</span>
                                        <span class="badge ${isJrStreich ? 'bg-warning-subtle text-danger border border-warning' : 'bg-primary-subtle text-primary border border-primary-subtle'} px-1 py-0 mt-1" style="font-size: 10px; font-weight: 600;">${isJrStreich ? '<i class="fas fa-strikethrough me-1"></i>' : ''}${pctStr}</span>
                                    </div>
                                `;
                            }
                        }

                        return `<td class="text-center" style="width: 90px; min-width: 90px; max-width: 90px; ${tdBg}; ${cellStyle}"${cellTitle}>${displayVal}</td>`;
                    }).join('')}
                </tr>
            `;
        });
    }

    tableHtml += `
                    </tbody>
                </table>
            </div>
        </div>
    `;

    document.getElementById('junioren-pane').innerHTML = switchesHtml + tableHtml;
}

// === GESAMT-MATRIX (ALLE SPALTEN) ===
window._jmMatrixShowPct = false;

function renderMatrixTabContent() {
    const pane = document.getElementById('matrix-pane');
    if (!pane) return;
    const grid = jmRawGrid;
    if (!grid || grid.length < 6) {
        pane.innerHTML = '<div class="alert alert-warning">Keine Daten für die Gesamt-Matrix verfügbar.</div>';
        return;
    }

    let canWrite = (typeof hasWriteAccess === 'function') ? hasWriteAccess('jahresmeisterschaft') : true;
    if (jmCurrentJahr !== "current") {
        canWrite = false;
    }

    // Statusspalte ermitteln
    let hasStatusCol = false;
    let statusColIndex = -1;
    if (grid[4]) {
        for (let c = 0; c < grid[4].length; c++) {
            const val = String(grid[4][c] || '').trim().toLowerCase();
            if (val === 'status') {
                hasStatusCol = true;
                statusColIndex = c;
                break;
            }
        }
    }

    const colTotal = hasStatusCol ? 19 : 18;
    const colStreich = hasStatusCol ? 32 : 31;
    const rawStart = hasStatusCol ? 34 : 33;
    const rawEnd = hasStatusCol ? 40 : 39;
    const limitIndex = hasStatusCol ? 42 : 41;

    // Spaltengruppen definieren:
    // 1. Hauptwettkämpfe (Verband, Kantonalstich, Vereinswettkampf, Endschiessen, evtl. Eidgenössisches)
    const hauptCols = [];
    [hasStatusCol ? 7 : 6, hasStatusCol ? 8 : 7, hasStatusCol ? 9 : 8, hasStatusCol ? 14 : 13, hasStatusCol ? 17 : 16].forEach(c => {
        if (c < grid[2].length && hasValidTitle(grid, c)) {
            hauptCols.push(c);
        }
    });

    // 2. Top 4 Mannschaft
    const top4Cols = [
        hasStatusCol ? 10 : 9,
        hasStatusCol ? 11 : 10,
        hasStatusCol ? 12 : 11,
        hasStatusCol ? 13 : 12
    ];

    // 3. SMM Runden 1 bis 7
    const smmCols = [];
    for (let c = rawStart; c <= rawEnd; c++) {
        if (c < grid[2].length) {
            smmCols.push(c);
        }
    }

    // 4. Top 2 Auswärtige
    const topAuswCols = [
        hasStatusCol ? 15 : 14,
        hasStatusCol ? 16 : 15
    ];

    // 5. Alle Auswärtigen Schiessen
    const auswCols = [];
    for (let c = limitIndex; c < grid[2].length; c++) {
        if (hasValidTitle(grid, c) && isColumnActive(grid, c)) {
            auswCols.push(c);
        }
    }

    // 6. Roh-Prozentspalten (optional einblendbar)
    const showPct = Boolean(window._jmMatrixShowPct);
    const pctCols = [];
    if (showPct) {
        const startPct = hasStatusCol ? 20 : 19;
        const endPct = hasStatusCol ? 31 : 30;
        for (let c = startPct; c <= endPct; c++) {
            if (c < grid[2].length && hasValidTitle(grid, c)) {
                pctCols.push(c);
            }
        }
    }

    let matrixHtml = `
        <div class="card rounded-4 border-0 shadow-sm mb-4">
            <div class="card-header bg-white py-3 px-4 border-bottom d-flex justify-content-between align-items-center flex-wrap gap-2">
                <div>
                    <h5 class="mb-1 fw-bold text-primary"><i class="fas fa-table text-primary me-2"></i>Gesamt-Matrix (Alle Spalten)</h5>
                    <p class="text-muted small mb-0">Vollständige 2D-Übersicht aller Meisterschafts-, Mannschafts- (Top 4 &amp; R1–7), Auswärtigen Resultate sowie U21-Junioren.</p>
                </div>
                <div class="d-flex align-items-center gap-3 flex-wrap">
                    <button type="button" class="btn btn-sm btn-success fw-bold shadow-sm d-inline-flex align-items-center" onclick="jmExportMatrixExcel()" title="Gesamte Matrix (Liga 1, Liga 2, U21 Junioren) nach Excel (.xlsx) exportieren">
                        <i class="fas fa-file-excel me-1.5"></i>Excel (.xlsx)
                    </button>
                    <div class="form-check form-switch mb-0">
                        <input class="form-check-input" type="checkbox" id="matrix-toggle-pct" onchange="window._jmMatrixShowPct = this.checked; renderMatrixTabContent();" ${showPct ? 'checked' : ''}>
                        <label class="form-check-label small fw-semibold text-muted" for="matrix-toggle-pct">Roh-Prozente (%) einblenden</label>
                    </div>
                    <div class="d-flex align-items-center gap-1 flex-wrap">
                        <span class="badge bg-primary-subtle text-primary border border-primary-subtle px-2 py-1"><i class="fas fa-trophy me-1"></i>Meisterschaft</span>
                        <span class="badge bg-success-subtle text-success border border-success-subtle px-2 py-1"><i class="fas fa-check-circle me-1"></i>Top 4 SMM</span>
                        <span class="badge bg-info-subtle text-info-emphasis border border-info-subtle px-2 py-1"><i class="fas fa-users me-1"></i>SMM R1–7</span>
                        <span class="badge bg-warning-subtle text-warning-emphasis border border-warning-subtle px-2 py-1"><i class="fas fa-star me-1"></i>Top Auswärtige</span>
                        <span class="badge bg-secondary-subtle text-secondary border border-secondary-subtle px-2 py-1"><i class="fas fa-map-marker-alt me-1"></i>Auswärtige</span>
                        <span class="badge bg-dark text-white border px-2 py-1"><i class="fas fa-calculator me-1"></i>Total &amp; Streich</span>
                    </div>
                </div>
            </div>
        </div>
    `;

    matrixHtml += buildMatrixLigaTable("Liga 1 (Gesamt-Matrix)", grid, 5, 12, canWrite, hasStatusCol, statusColIndex, hauptCols, top4Cols, smmCols, topAuswCols, auswCols, pctCols, showPct, colStreich, colTotal, 'liga1');
    matrixHtml += buildMatrixLigaTable("Liga 2 (Gesamt-Matrix)", grid, 15, grid.length - 1, canWrite, hasStatusCol, statusColIndex, hauptCols, top4Cols, smmCols, topAuswCols, auswCols, pctCols, showPct, colStreich, colTotal, 'liga2');
    matrixHtml += buildMatrixJuniorenTable("Junioren-Wertung U21 (Gesamt-Matrix)", grid, canWrite, hasStatusCol, statusColIndex, hauptCols, top4Cols, smmCols, topAuswCols, auswCols, pctCols, showPct, colStreich, colTotal, 'junioren');

    pane.innerHTML = matrixHtml;
    setTimeout(initMatrixScrollbars, 50);
}
window.renderMatrixTabContent = renderMatrixTabContent;

function buildMatrixLigaTable(title, grid, startRow, endRow, canWrite, hasStatusCol, statusColIndex, hauptCols, top4Cols, smmCols, topAuswCols, auswCols, pctCols, showPct, colStreich, colTotal, tableKey = 'liga1') {
    const rawStart = hasStatusCol ? 34 : 33;
    const rawEnd = hasStatusCol ? 40 : 39;
    const rawCols = [rawStart, rawStart + 1, rawStart + 2, rawStart + 3, rawStart + 4, rawStart + 5, rawStart + 6];

    let jahrgangColIdx = -1;
    if (grid[4]) {
        jahrgangColIdx = grid[4].findIndex(val => String(val || '').trim().toLowerCase() === 'jahrgang');
    }
    if (jahrgangColIdx === -1) jahrgangColIdx = 3;

    const currentYear = (typeof jmResolveActiveSeasonYear === 'function')
        ? jmResolveActiveSeasonYear()
        : ((jmCurrentJahr && jmCurrentJahr !== "current" && parseInt(jmCurrentJahr, 10)) || window.jmCurrentSeasonYear || new Date().getFullYear());

    const shooterRows = [];
    for (let r = startRow; r <= endRow; r++) {
        if (!grid[r]) continue;
        const vorname = grid[r][2] || '';
        const nachname = grid[r][1] || '';
        if (!nachname && !vorname) continue;

        let jg = 0;
        const rawJg = grid[r][jahrgangColIdx];
        if (rawJg) {
            const match = String(rawJg).match(/\b(19|20)\d{2}\b/);
            jg = match ? parseInt(match[0]) : 0;
        }

        shooterRows.push({ rowIndex: r, rowData: grid[r], jahrgang: jg, isJunior: (jg > 0 && (currentYear - jg) <= 21) });
    }

    shooterRows.sort((a, b) => {
        const valA = parseFloat(String(a.rowData[colTotal] || '').replace(/%/g, '').trim()) || 0;
        const valB = parseFloat(String(b.rowData[colTotal] || '').replace(/%/g, '').trim()) || 0;
        return valB - valA;
    });

    const allMatrixCols = [
        ...hauptCols,
        ...top4Cols,
        ...smmCols,
        ...topAuswCols,
        ...auswCols,
        ...(showPct ? pctCols : []),
        colStreich,
        colTotal
    ];

    let tbodyHtml = '';
    for (let sIdx = 0; sIdx < shooterRows.length; sIdx++) {
        const s = shooterRows[sIdx];
        const r = s.rowIndex;
        const vorname = s.rowData[2] || '';
        const nachname = s.rowData[1] || '';
        const shooterStreich = parseFloat(String(s.rowData[colStreich] || '0').replace(',', '.')) || 0;
        let streichMarked = false;

        // Top 4 SMM Runden für diesen Schützen ermitteln
        const mRounds = [];
        rawCols.forEach(colIdx => {
            const rawVal = s.rowData[colIdx];
            const num = parseFloat(String(rawVal || '').replace(',', '.'));
            if (!isNaN(num) && num > 0) {
                mRounds.push({ col: colIdx, score: num });
            }
        });
        mRounds.sort((a, b) => b.score - a.score);
        const top4MannschaftCols = new Set(mRounds.slice(0, 4).map(item => item.col));

        let statusTd = '';
        if (hasStatusCol && statusColIndex !== -1) {
            const statusVal = String(s.rowData[statusColIndex] || '').trim();
            let badgeHtml = '';
            if (statusVal.includes('Aufstieg')) {
                badgeHtml = `<span class="badge bg-success">${escapeHtml(statusVal)}</span>`;
            } else if (statusVal.includes('Abstieg')) {
                badgeHtml = `<span class="badge bg-danger">${escapeHtml(statusVal)}</span>`;
            } else if (statusVal !== '') {
                badgeHtml = `<span class="badge bg-secondary">${escapeHtml(statusVal)}</span>`;
            }
            statusTd = `<td style="min-width: 90px; white-space: nowrap;" class="text-center">${badgeHtml}</td>`;
        }

        tbodyHtml += `<tr data-row="${r}">
            <td class="text-center text-muted fw-bold jm-sticky-matrix-rank">${sIdx + 1}</td>
            <td class="fw-bold jm-sticky-matrix-name">
                ${escapeHtml(vorname)} ${escapeHtml(nachname)}
                ${s.isJunior ? '<span class="badge bg-info-subtle text-info-emphasis border border-info-subtle ms-1" style="font-size: 10px;" title="U21 Junior">U21</span>' : ''}
            </td>
            ${statusTd}
            ${allMatrixCols.map((c, colIndex) => {
                let val = s.rowData[c] || '';
                if (typeof val === 'string' && (val.includes('#NUM!') || val.includes('#REF!'))) {
                    val = '';
                }
                const isTotal = (c === colTotal);
                const isStreichCol = (c === colStreich);
                const isRawMannschaft = (c >= rawStart && c <= rawEnd);
                const isTop4Mannschaft = top4Cols.includes(c);
                const isTopAusw = topAuswCols.includes(c);

                const bgStyle = (colIndex % 2 === 1) ? 'background-color: #f7f9fc;' : '';
                const inputStyle = (colIndex % 2 === 1) ? 'background-color: #f7f9fc;' : '';

                if (isTotal) {
                    const totalText = val !== '' ? (escapeHtml(val) + ' %') : '0.00 %';
                    return `<td style="min-width: 96px; padding: 4px 6px; background-color: #212529; color: #fff;">
                        <input type="text" class="form-control form-control-sm fw-bold text-center text-white bg-dark border-0 px-1 py-1 jm-matrix-input" style="width: 100%; min-width: 68px;" readonly value="${totalText}">
                    </td>`;
                }

                if (isStreichCol) {
                    const streichText = val !== '' && parseFloat(val) > 0 ? (escapeHtml(val) + ' %') : '–';
                    return `<td style="min-width: 90px; padding: 4px 6px; background-color: #fff3cd;">
                        <input type="text" class="form-control form-control-sm fw-bold text-center text-danger border-warning px-1 py-1 jm-matrix-input" style="width: 100%; min-width: 62px; background-color: #fff3cd;" readonly value="${streichText}" title="Haupt-Streichresultat der Jahresmeisterschaft">
                    </td>`;
                }

                if (auswCols.includes(c)) {
                    return `<td style="min-width: 82px; padding: 4px 6px; ${bgStyle}">
                        <input type="text" inputmode="decimal" class="form-control form-control-sm write-protected text-center px-1 py-1 fw-bold jm-matrix-input" 
                               style="width: 100%; min-width: 60px; ${inputStyle}" ${canWrite ? '' : 'disabled readonly'} 
                               aria-label="${escapeHtml(vorname)} ${escapeHtml(nachname)}, ${escapeHtml(grid[2][c] || ('Spalte ' + (c + 1)))}"
                               value="${escapeHtml(val)}" 
                               title="${escapeHtml(grid[2][c] || '')}: ${escapeHtml(val)} Punkte" 
                               onchange="handleCellEdit(${r}, ${c}, this.value, this)">
                    </td>`;
                }

                // Prozentwert ermitteln
                let pct = 0;
                let pctStr = '';
                const rawNum = parseFloat(String(val).replace(',', '.'));
                if (!isNaN(rawNum) && rawNum > 0) {
                    pct = getColumnPercentage(grid, r, c, hasStatusCol);
                    if (pct > 0) {
                        pctStr = (Math.round(pct * 100) / 100).toFixed(2) + '%';
                    }
                }

                let isMannschaftStreich = false;
                let isCountedMannschaft = false;
                if (isRawMannschaft && rawNum > 0) {
                    if (top4MannschaftCols.has(c)) {
                        isCountedMannschaft = true;
                    } else {
                        isMannschaftStreich = true;
                    }
                }

                // Streich-Check für Hauptwettkämpfe
                let isStreich = false;
                if (!isRawMannschaft && !streichMarked && pct > 0 && shooterStreich > 0 && Math.abs(pct - shooterStreich) < 0.05) {
                    isStreich = true;
                    streichMarked = true;
                }

                // Farbliche Hervorhebung von Top 4 und Top Auswärtig
                let colCategoryStyle = inputStyle;
                if (isTop4Mannschaft) {
                    colCategoryStyle = 'background-color: #e8f5e9; font-weight: 700; color: #2e7d32;';
                } else if (isTopAusw) {
                    colCategoryStyle = 'background-color: #fffde7; font-weight: 700; color: #f57f17;';
                }

                let cellContent = '';
                if (jmViewMode === 'percent') {
                    let displayVal = pctStr || (val ? '0%' : '–');
                    cellContent = `
                        <input type="text" class="form-control form-control-sm text-center px-1 py-1 fw-bold jm-matrix-input ${isMannschaftStreich || isStreich ? 'text-decoration-line-through text-muted opacity-75' : (isCountedMannschaft ? 'text-success' : '')}" 
                               style="width: 100%; min-width: 64px; ${colCategoryStyle}" readonly value="${displayVal}"
                               title="${escapeHtml(val)} Punkte (Max: ${grid[3][c] || '–'})${isMannschaftStreich ? ' [SMM Streichrunde]' : (isStreich ? ' [Haupt-Streichresultat]' : '')}">
                    `;
                } else if (jmViewMode === 'both') {
                    let badgeHtml = '';
                    if (isMannschaftStreich && pctStr) {
                        badgeHtml = `<span class="badge bg-secondary-subtle text-muted border border-secondary-subtle px-1 py-0 text-decoration-line-through" style="font-size: 10px;" title="Streichrunde SMM (zählt nicht)"><i class="fas fa-strikethrough me-1"></i>${pctStr}</span>`;
                    } else if (isCountedMannschaft && pctStr) {
                        badgeHtml = `<span class="badge bg-success-subtle text-success border border-success-subtle px-1 py-0" style="font-size: 10px; font-weight: 700;" title="Zählt für Jahresmeisterschaft (Top 4 SMM)"><i class="fas fa-check me-1"></i>${pctStr}</span>`;
                    } else if (isStreich && pctStr) {
                        badgeHtml = `<span class="badge bg-warning-subtle text-danger border border-warning px-1 py-0" style="font-size: 10px; font-weight: 700;" title="Haupt-Streichresultat (-${shooterStreich}%)"><i class="fas fa-strikethrough me-1"></i>${pctStr}</span>`;
                    } else if (pctStr) {
                        badgeHtml = `<span class="badge bg-primary-subtle text-primary border border-primary-subtle px-1 py-0" style="font-size: 10px; font-weight: 600;">${pctStr}</span>`;
                    }

                    cellContent = `
                        <div class="d-flex flex-column align-items-center">
                            <input type="text" inputmode="decimal" class="form-control form-control-sm write-protected text-center px-1 py-1 fw-bold jm-matrix-input ${isMannschaftStreich || isStreich ? 'text-decoration-line-through text-muted opacity-75' : ''}" 
                                   style="width: 100%; min-width: 60px; ${colCategoryStyle}" ${canWrite ? '' : 'disabled readonly'} 
                                   value="${escapeHtml(val)}" 
                                   data-r="${r}" data-c="${c}" data-cell="input"
                                   aria-label="${escapeHtml(vorname)} ${escapeHtml(nachname)}, ${escapeHtml(grid[2][c] || ('Spalte ' + (c + 1)))}"
                                   onchange="handleCellEdit(${r}, ${c}, this.value, this)"
                                   onkeydown="handleCellKeydown(event, ${r}, ${c}, this)">
                            <div class="mt-1" style="min-height: 16px;">
                                ${badgeHtml}
                            </div>
                        </div>
                    `;
                } else {
                    // Standard: Punkte
                    cellContent = `
                        <input type="text" inputmode="decimal" class="form-control form-control-sm write-protected text-center px-1 py-1 fw-bold jm-matrix-input ${isMannschaftStreich || isStreich ? 'text-muted text-decoration-line-through opacity-75' : ''}" 
                               style="width: 100%; min-width: 60px; ${colCategoryStyle}" ${canWrite ? '' : 'disabled readonly'} 
                               value="${escapeHtml(val)}" 
                               data-r="${r}" data-c="${c}" data-cell="input"
                               aria-label="${escapeHtml(vorname)} ${escapeHtml(nachname)}, ${escapeHtml(grid[2][c] || ('Spalte ' + (c + 1)))}"
                               title="${pctStr ? `Prozent: ${pctStr}` : ''}${isMannschaftStreich ? ' [SMM Streichrunde]' : (isCountedMannschaft ? ' [Top 4 SMM]' : '')}"
                               onchange="handleCellEdit(${r}, ${c}, this.value, this)"
                               onkeydown="handleCellKeydown(event, ${r}, ${c}, this)">
                    `;
                }

                return `<td style="min-width: 82px; padding: 4px 6px; ${bgStyle}">${cellContent}</td>`;
            }).join('')}
        </tr>`;
    }

    const statusThTop = hasStatusCol ? `<th rowspan="2" style="min-width: 90px;" class="align-middle text-center bg-light">Status</th>` : '';
    const wrapperId = `matrix-wrapper-${tableKey}`;
    const topScrollId = `matrix-topscroll-${tableKey}`;
    const topInnerId = `matrix-topinner-${tableKey}`;
    const tableId = `matrix-table-${tableKey}`;

    return `
        <div class="card rounded-4 border-0 shadow-sm mb-4">
            <div class="card-header bg-white py-3 px-4 border-bottom d-flex justify-content-between align-items-center flex-wrap gap-2">
                <h5 class="mb-0 fw-bold text-primary"><i class="fas fa-trophy text-warning me-2"></i>${title}</h5>
                <div class="d-flex align-items-center gap-2">
                    <span class="small text-muted d-none d-sm-inline"><i class="fas fa-arrows-alt-h me-1"></i>Horizontal scrollen:</span>
                    <div class="btn-group btn-group-sm shadow-xs" role="group">
                        <button type="button" class="btn btn-outline-secondary py-1 px-2.5" title="Nach links scrollen" onclick="scrollMatrixContainer('${wrapperId}', -350)">
                            <i class="fas fa-chevron-left me-1" aria-hidden="true"></i>Links
                        </button>
                        <button type="button" class="btn btn-outline-secondary py-1 px-2.5" title="Nach rechts scrollen" onclick="scrollMatrixContainer('${wrapperId}', 350)">
                            Rechts<i class="fas fa-chevron-right ms-1" aria-hidden="true"></i>
                        </button>
                    </div>
                </div>
            </div>
            <!-- Oberer synchroner Scrollbalken für sofortige Sichtbarkeit -->
            <div id="${topScrollId}" class="overflow-x-auto border-bottom bg-light d-none d-md-block" style="height: 14px; overflow-y: hidden;" onscroll="syncMatrixScroll('${topScrollId}', '${wrapperId}')">
                <div id="${topInnerId}" style="height: 14px; width: 2800px;"></div>
            </div>
            <div id="${wrapperId}" class="card-body p-0 overflow-auto" tabindex="0" role="region" aria-label="${escapeHtml(title)}" onscroll="syncMatrixScroll('${wrapperId}', '${topScrollId}')">
                <table id="${tableId}" class="table table-hover table-sm align-middle mb-0 exclude-responsive" style="width: max-content; min-width: 100%; font-size: 0.85rem; border-collapse: separate; border-spacing: 0;">
                    <thead class="table-light">
                        <!-- Zeile 1: Gruppen-Header -->
                        <tr>
                            <th rowspan="2" class="align-middle text-center jm-sticky-matrix-rank">#</th>
                            <th rowspan="2" class="align-middle jm-sticky-matrix-name">Schütze</th>
                            ${statusThTop}
                            <th colspan="${hauptCols.length}" class="text-center bg-primary text-white py-1 fw-bold" style="font-size: 0.8rem;"><i class="fas fa-trophy me-1"></i>Haupt-Wettkämpfe</th>
                            <th colspan="${top4Cols.length}" class="text-center bg-success text-white py-1 fw-bold" style="font-size: 0.8rem;"><i class="fas fa-check-circle me-1"></i>Top 4 SMM (Gewertet)</th>
                            <th colspan="${smmCols.length}" class="text-center bg-info text-white py-1 fw-bold" style="font-size: 0.8rem;"><i class="fas fa-users me-1"></i>SMM Einzelrunden (1–7)</th>
                            <th colspan="${topAuswCols.length}" class="text-center bg-warning text-dark py-1 fw-bold" style="font-size: 0.8rem;"><i class="fas fa-star me-1"></i>Top Auswärtige</th>
                            <th colspan="${auswCols.length}" class="text-center bg-secondary text-white py-1 fw-bold" style="font-size: 0.8rem;"><i class="fas fa-map-marker-alt me-1"></i>Auswärtige Schiessen</th>
                            ${showPct ? `<th colspan="${pctCols.length}" class="text-center bg-light text-muted py-1 fw-bold" style="font-size: 0.8rem;">Roh-Prozente (%)</th>` : ''}
                            <th colspan="2" class="text-center bg-dark text-white py-1 fw-bold" style="font-size: 0.8rem;"><i class="fas fa-calculator me-1"></i>Wertung</th>
                        </tr>
                        <!-- Zeile 2: Spaltentitel & Max -->
                        <tr>
                            ${allMatrixCols.map((c, colIndex) => {
                                let titleStr = grid[2][c] || ('Spalte ' + (c + 1));
                                const maxPts = grid[3][c] ? ` (${grid[3][c]})` : '';
                                const bgStyle = (colIndex % 2 === 1) ? 'background-color: #eef2f6;' : '';

                                if (c === colTotal) {
                                    return `<th style="min-width: 96px; padding: 6px 4px; background-color: #212529; color: #fff;" class="text-center align-middle" title="Gesamttotal in %">Total %</th>`;
                                }
                                if (c === colStreich) {
                                    return `<th style="min-width: 90px; padding: 6px 4px; background-color: #fff3cd; color: #856404;" class="text-center align-middle" title="Haupt-Streichresultat">Streich %</th>`;
                                }
                                if (c >= rawStart && c <= rawEnd) {
                                    const rNum = c - rawStart + 1;
                                    return `<th style="min-width: 82px; padding: 6px 4px; ${bgStyle}" class="text-center align-middle" title="SMM Runde ${rNum} (Max. 200 Pkt. - Top 4 zählen)">R${rNum}</th>`;
                                }
                                if (top4Cols.includes(c)) {
                                    const idx = top4Cols.indexOf(c) + 1;
                                    return `<th style="min-width: 82px; padding: 6px 4px; background-color: #e8f5e9; color: #2e7d32;" class="text-center align-middle" title="Top ${idx} Mannschaft (Max. 200 Pkt.)">Top #${idx}</th>`;
                                }
                                if (topAuswCols.includes(c)) {
                                    const idx = topAuswCols.indexOf(c) + 1;
                                    return `<th style="min-width: 82px; padding: 6px 4px; background-color: #fffde7; color: #f57f17;" class="text-center align-middle" title="Top ${idx} Auswärtiges Schiessen">Top #${idx}</th>`;
                                }

                                return `<th style="min-width: 82px; padding: 6px 4px; ${bgStyle}" class="text-center align-middle" title="${escapeHtml(titleStr)}${escapeHtml(maxPts)}">
                                    <div class="text-nowrap px-1">${escapeHtml(titleStr)}</div>
                                    ${maxPts ? `<div class="small text-muted fw-normal" style="font-size: 0.72rem;">${escapeHtml(maxPts)}</div>` : ''}
                                </th>`;
                            }).join('')}
                        </tr>
                    </thead>
                    <tbody>
                        ${tbodyHtml}
                    </tbody>
                </table>
            </div>
        </div>
    `;
}

function buildMatrixJuniorenTable(title, grid, canWrite, hasStatusCol, statusColIndex, hauptCols, top4Cols, smmCols, topAuswCols, auswCols, pctCols, showPct, colStreich, colTotal, tableKey = 'junioren') {
    const rawStart = hasStatusCol ? 34 : 33;
    const rawEnd = hasStatusCol ? 40 : 39;
    const rawCols = [rawStart, rawStart + 1, rawStart + 2, rawStart + 3, rawStart + 4, rawStart + 5, rawStart + 6];

    let jahrgangColIdx = -1;
    if (grid[4]) {
        jahrgangColIdx = grid[4].findIndex(val => String(val || '').trim().toLowerCase() === 'jahrgang');
    }
    if (jahrgangColIdx === -1) jahrgangColIdx = 3;

    const currentYear = (typeof jmResolveActiveSeasonYear === 'function')
        ? jmResolveActiveSeasonYear()
        : ((jmCurrentJahr && jmCurrentJahr !== "current" && parseInt(jmCurrentJahr, 10)) || window.jmCurrentSeasonYear || new Date().getFullYear());
    const juniorRows = [];
    const seasonJrMeta = (typeof jmEvaluateJuniorForGridRow === 'function')
        ? jmEvaluateJuniorForGridRow(grid, -1, hasStatusCol, jmJuniorExclusions)
        : { maxPercent: 800 };
    const juniorMaxPercent = seasonJrMeta.maxPercent;

    for (let r = 5; r < grid.length; r++) {
        if (r === 13 || r === 14) continue;
        if (!grid[r]) continue;
        const vorname = grid[r][2] || '';
        const nachname = grid[r][1] || '';
        if (!nachname && !vorname) continue;

        let jg = 0;
        const rawJg = grid[r][jahrgangColIdx];
        if (rawJg) {
            const match = String(rawJg).match(/\b(19|20)\d{2}\b/);
            jg = match ? parseInt(match[0]) : 0;
        }
        if (jg <= 0 || (currentYear - jg) > 21) continue;

        const jrEval = (typeof jmEvaluateJuniorForGridRow === 'function')
            ? jmEvaluateJuniorForGridRow(grid, r, hasStatusCol, jmJuniorExclusions)
            : { total: parseFloat(String(grid[r][colTotal] || '').replace(/%/g, '').trim()) || 0, streich: 0 };

        juniorRows.push({
            rowIndex: r,
            rowData: grid[r],
            vorname,
            nachname,
            jahrgang: jg,
            virtualTotal: jrEval.total,
            juniorStreich: jrEval.streich
        });
    }

    juniorRows.sort((a, b) => b.virtualTotal - a.virtualTotal);

    const allMatrixCols = [
        ...hauptCols,
        ...top4Cols,
        ...smmCols,
        ...topAuswCols,
        ...auswCols,
        ...(showPct ? pctCols : []),
        colStreich,
        colTotal
    ];

    let tbodyHtml = '';
    if (juniorRows.length === 0) {
        tbodyHtml = `<tr><td colspan="${allMatrixCols.length + 3}" class="text-center py-4 text-muted">Keine U21-Junioren registriert oder aktiv.</td></tr>`;
    } else {
        for (let sIdx = 0; sIdx < juniorRows.length; sIdx++) {
            const s = juniorRows[sIdx];
            const r = s.rowIndex;
            const vorname = s.vorname;
            const nachname = s.nachname;
            const shooterStreich = Number(s.juniorStreich) || 0;
            let streichMarked = false;

            const mRounds = [];
            rawCols.forEach(colIdx => {
                const rawVal = s.rowData[colIdx];
                const num = parseFloat(String(rawVal || '').replace(',', '.'));
                if (!isNaN(num) && num > 0) {
                    mRounds.push({ col: colIdx, score: num });
                }
            });
            mRounds.sort((a, b) => b.score - a.score);
            const top4MannschaftCols = new Set(mRounds.slice(0, 4).map(item => item.col));

            tbodyHtml += `<tr data-row="${r}">
                <td class="text-center text-muted fw-bold jm-sticky-matrix-rank">${sIdx + 1}</td>
                <td class="fw-bold jm-sticky-matrix-name">
                    ${escapeHtml(vorname)} ${escapeHtml(nachname)}
                    <span class="badge bg-info-subtle text-info-emphasis border border-info-subtle ms-1" style="font-size: 10px;">${s.jahrgang}</span>
                </td>
                <td style="min-width: 90px; white-space: nowrap;" class="text-center">
                    <span class="badge bg-success-subtle text-success border border-success-subtle">U21</span>
                </td>
                ${allMatrixCols.map((c, colIndex) => {
                    let val = s.rowData[c] || '';
                    if (typeof val === 'string' && (val.includes('#NUM!') || val.includes('#REF!'))) {
                        val = '';
                    }
                    const isTotal = (c === colTotal);
                    const isStreichCol = (c === colStreich);
                    const isRawMannschaft = (c >= rawStart && c <= rawEnd);
                    const isTop4Mannschaft = top4Cols.includes(c);
                    const isTopAusw = topAuswCols.includes(c);

                    const bgStyle = (colIndex % 2 === 1) ? 'background-color: #f7f9fc;' : '';
                    const inputStyle = (colIndex % 2 === 1) ? 'background-color: #f7f9fc;' : '';

                    if (isTotal) {
                        const totalText = `${s.virtualTotal.toFixed(2)} %`;
                        return `<td style="min-width: 96px; padding: 4px 6px; background-color: #198754; color: #fff;">
                            <input type="text" class="form-control form-control-sm fw-bold text-center text-white bg-success border-0 px-1 py-1 jm-matrix-input" style="width: 100%; min-width: 68px;" readonly value="${totalText}" title="Virtuelles Junioren-Total: ${totalText} (Original: ${escapeHtml(val)} %)">
                        </td>`;
                    }

                    if (isStreichCol) {
                        const streichText = shooterStreich > 0 ? (shooterStreich.toFixed(2) + ' %') : '–';
                        return `<td style="min-width: 90px; padding: 4px 6px; background-color: #fff3cd;">
                            <input type="text" class="form-control form-control-sm fw-bold text-center text-danger border-warning px-1 py-1 jm-matrix-input" style="width: 100%; min-width: 62px; background-color: #fff3cd;" readonly value="${streichText}" title="Haupt-Streichresultat Junioren">
                        </td>`;
                    }

                    if (auswCols.includes(c)) {
                        return `<td style="min-width: 82px; padding: 4px 6px; ${bgStyle}">
                            <input type="text" inputmode="decimal" class="form-control form-control-sm write-protected text-center px-1 py-1 fw-bold jm-matrix-input" 
                                   style="width: 100%; min-width: 60px; ${inputStyle}" ${canWrite ? '' : 'disabled readonly'} 
                                   aria-label="${escapeHtml(vorname)} ${escapeHtml(nachname)}, ${escapeHtml(grid[2][c] || ('Spalte ' + (c + 1)))}"
                                   value="${escapeHtml(val)}" 
                                   title="${escapeHtml(grid[2][c] || '')}: ${escapeHtml(val)} Punkte" 
                                   onchange="handleCellEdit(${r}, ${c}, this.value, this)">
                        </td>`;
                    }

                    let pct = 0;
                    let pctStr = '';
                    const rawNum = parseFloat(String(val).replace(',', '.'));
                    if (!isNaN(rawNum) && rawNum > 0) {
                        pct = getColumnPercentage(grid, r, c, hasStatusCol);
                        if (pct > 0) {
                            pctStr = (Math.round(pct * 100) / 100).toFixed(2) + '%';
                        }
                    }

                    let isMannschaftStreich = false;
                    let isCountedMannschaft = false;
                    if (isRawMannschaft && rawNum > 0) {
                        if (top4MannschaftCols.has(c)) {
                            isCountedMannschaft = true;
                        } else {
                            isMannschaftStreich = true;
                        }
                    }

                    const cat = getCompCategory(c, hasStatusCol, grid);
                    const isExcluded = cat && isCategoryExcluded(grid, cat, hasStatusCol);

                    let isStreich = false;
                    if (!isExcluded && !isRawMannschaft && !streichMarked && pct > 0 && shooterStreich > 0 && Math.abs(pct - shooterStreich) < 0.05) {
                        isStreich = true;
                        streichMarked = true;
                    }

                    let colCategoryStyle = inputStyle;
                    if (isTop4Mannschaft) {
                        colCategoryStyle = 'background-color: #e8f5e9; font-weight: 700; color: #2e7d32;';
                    } else if (isTopAusw) {
                        colCategoryStyle = 'background-color: #fffde7; font-weight: 700; color: #f57f17;';
                    }

                    let cellContent = '';
                    if (jmViewMode === 'percent') {
                        let displayVal = pctStr || (val ? '0%' : '–');
                        cellContent = `
                            <input type="text" class="form-control form-control-sm text-center px-1 py-1 fw-bold jm-matrix-input ${isMannschaftStreich || isStreich ? 'text-decoration-line-through text-muted opacity-75' : (isCountedMannschaft ? 'text-success' : '')}" 
                                   style="width: 100%; min-width: 64px; ${colCategoryStyle}" readonly value="${displayVal}"
                                   title="${escapeHtml(val)} Punkte (Max: ${grid[3][c] || '–'})">
                        `;
                    } else if (jmViewMode === 'both') {
                        let badgeHtml = '';
                        if (isMannschaftStreich && pctStr) {
                            badgeHtml = `<span class="badge bg-secondary-subtle text-muted border border-secondary-subtle px-1 py-0 text-decoration-line-through" style="font-size: 10px;" title="Streichrunde SMM (zählt nicht)"><i class="fas fa-strikethrough me-1"></i>${pctStr}</span>`;
                        } else if (isCountedMannschaft && pctStr) {
                            badgeHtml = `<span class="badge bg-success-subtle text-success border border-success-subtle px-1 py-0" style="font-size: 10px; font-weight: 700;" title="Top 4 SMM gewertet"><i class="fas fa-check me-1"></i>${pctStr}</span>`;
                        } else if (isStreich && pctStr) {
                            badgeHtml = `<span class="badge bg-warning-subtle text-danger border border-warning px-1 py-0" style="font-size: 10px; font-weight: 700;" title="Haupt-Streichresultat (-${shooterStreich}%)"><i class="fas fa-strikethrough me-1"></i>${pctStr}</span>`;
                        } else if (pctStr) {
                            badgeHtml = `<span class="badge bg-primary-subtle text-primary border border-primary-subtle px-1 py-0" style="font-size: 10px; font-weight: 600;">${pctStr}</span>`;
                        }

                        cellContent = `
                            <div class="d-flex flex-column align-items-center">
                                <input type="text" inputmode="decimal" class="form-control form-control-sm write-protected text-center px-1 py-1 fw-bold jm-matrix-input ${isMannschaftStreich || isStreich ? 'text-decoration-line-through text-muted opacity-75' : ''}" 
                                       style="width: 100%; min-width: 60px; ${colCategoryStyle}" ${canWrite ? '' : 'disabled readonly'} 
                                       value="${escapeHtml(val)}" 
                                       data-r="${r}" data-c="${c}" data-cell="input"
                                       aria-label="${escapeHtml(vorname)} ${escapeHtml(nachname)}, ${escapeHtml(grid[2][c] || ('Spalte ' + (c + 1)))}"
                                       onchange="handleCellEdit(${r}, ${c}, this.value, this)"
                                       onkeydown="handleCellKeydown(event, ${r}, ${c}, this)">
                                <div class="mt-1" style="min-height: 16px;">
                                    ${badgeHtml}
                                </div>
                            </div>
                        `;
                    } else {
                        cellContent = `
                            <input type="text" inputmode="decimal" class="form-control form-control-sm write-protected text-center px-1 py-1 fw-bold jm-matrix-input ${isMannschaftStreich || isStreich ? 'text-muted text-decoration-line-through opacity-75' : ''}" 
                                   style="width: 100%; min-width: 60px; ${colCategoryStyle}" ${canWrite ? '' : 'disabled readonly'} 
                                   value="${escapeHtml(val)}" 
                                   data-r="${r}" data-c="${c}" data-cell="input"
                                   aria-label="${escapeHtml(vorname)} ${escapeHtml(nachname)}, ${escapeHtml(grid[2][c] || ('Spalte ' + (c + 1)))}"
                                   onchange="handleCellEdit(${r}, ${c}, this.value, this)"
                                   onkeydown="handleCellKeydown(event, ${r}, ${c}, this)">
                        `;
                    }

                    return `<td style="min-width: 82px; padding: 4px 6px; ${bgStyle}">${cellContent}</td>`;
                }).join('')}
            </tr>`;
        }
    }

    const wrapperId = `matrix-wrapper-${tableKey}`;
    const topScrollId = `matrix-topscroll-${tableKey}`;
    const topInnerId = `matrix-topinner-${tableKey}`;
    const tableId = `matrix-table-${tableKey}`;

    return `
        <div class="card rounded-4 border-0 shadow-sm mb-4">
            <div class="card-header bg-white py-3 px-4 border-bottom d-flex justify-content-between align-items-center flex-wrap gap-2">
                <h5 class="mb-0 fw-bold text-success"><i class="fas fa-user-graduate text-success me-2"></i>${title}</h5>
                <div class="d-flex align-items-center gap-2">
                    <span class="small text-muted d-none d-sm-inline"><i class="fas fa-arrows-alt-h me-1"></i>Horizontal scrollen:</span>
                    <div class="btn-group btn-group-sm shadow-xs" role="group">
                        <button type="button" class="btn btn-outline-secondary py-1 px-2.5" title="Nach links scrollen" onclick="scrollMatrixContainer('${wrapperId}', -350)">
                            <i class="fas fa-chevron-left me-1" aria-hidden="true"></i>Links
                        </button>
                        <button type="button" class="btn btn-outline-secondary py-1 px-2.5" title="Nach rechts scrollen" onclick="scrollMatrixContainer('${wrapperId}', 350)">
                            Rechts<i class="fas fa-chevron-right ms-1" aria-hidden="true"></i>
                        </button>
                    </div>
                </div>
            </div>
            <div id="${topScrollId}" class="overflow-x-auto border-bottom bg-light d-none d-md-block" style="height: 14px; overflow-y: hidden;" onscroll="syncMatrixScroll('${topScrollId}', '${wrapperId}')">
                <div id="${topInnerId}" style="height: 14px; width: 2800px;"></div>
            </div>
            <div id="${wrapperId}" class="card-body p-0 overflow-auto" tabindex="0" role="region" aria-label="${escapeHtml(title)}" onscroll="syncMatrixScroll('${wrapperId}', '${topScrollId}')">
                <table id="${tableId}" class="table table-hover table-sm align-middle mb-0 exclude-responsive" style="width: max-content; min-width: 100%; font-size: 0.85rem; border-collapse: separate; border-spacing: 0;">
                    <thead class="table-light">
                        <tr>
                            <th rowspan="2" class="align-middle text-center jm-sticky-matrix-rank">#</th>
                            <th rowspan="2" class="align-middle jm-sticky-matrix-name">Schütze</th>
                            <th rowspan="2" style="min-width: 90px;" class="align-middle text-center bg-light">Wertung</th>
                            <th colspan="${hauptCols.length}" class="text-center bg-primary text-white py-1 fw-bold" style="font-size: 0.8rem;"><i class="fas fa-trophy me-1"></i>Haupt-Wettkämpfe</th>
                            <th colspan="${top4Cols.length}" class="text-center bg-success text-white py-1 fw-bold" style="font-size: 0.8rem;"><i class="fas fa-check-circle me-1"></i>Top 4 SMM (Gewertet)</th>
                            <th colspan="${smmCols.length}" class="text-center bg-info text-white py-1 fw-bold" style="font-size: 0.8rem;"><i class="fas fa-users me-1"></i>SMM Einzelrunden (1–7)</th>
                            <th colspan="${topAuswCols.length}" class="text-center bg-warning text-dark py-1 fw-bold" style="font-size: 0.8rem;"><i class="fas fa-star me-1"></i>Top Auswärtige</th>
                            <th colspan="${auswCols.length}" class="text-center bg-secondary text-white py-1 fw-bold" style="font-size: 0.8rem;"><i class="fas fa-map-marker-alt me-1"></i>Auswärtige Schiessen</th>
                            ${showPct ? `<th colspan="${pctCols.length}" class="text-center bg-light text-muted py-1 fw-bold" style="font-size: 0.8rem;">Roh-Prozente (%)</th>` : ''}
                            <th colspan="2" class="text-center bg-dark text-white py-1 fw-bold" style="font-size: 0.8rem;"><i class="fas fa-calculator me-1"></i>Wertung</th>
                        </tr>
                        <tr>
                            ${allMatrixCols.map((c, colIndex) => {
                                let titleStr = grid[2][c] || ('Spalte ' + (c + 1));
                                const maxPts = grid[3][c] ? ` (${grid[3][c]})` : '';
                                const bgStyle = (colIndex % 2 === 1) ? 'background-color: #eef2f6;' : '';

                                if (c === colTotal) {
                                    return `<th style="min-width: 96px; padding: 6px 4px; background-color: #198754; color: #fff;" class="text-center align-middle" title="Virtuelles Total in % (max. ${juniorMaxPercent}%)">Total %<div class="small fw-normal opacity-75" style="font-size: 0.7rem;">(max. ${juniorMaxPercent}%)</div></th>`;
                                }
                                if (c === colStreich) {
                                    return `<th style="min-width: 90px; padding: 6px 4px; background-color: #fff3cd; color: #856404;" class="text-center align-middle" title="Haupt-Streichresultat">Streich %</th>`;
                                }
                                if (c >= rawStart && c <= rawEnd) {
                                    const rNum = c - rawStart + 1;
                                    return `<th style="min-width: 82px; padding: 6px 4px; ${bgStyle}" class="text-center align-middle" title="SMM Runde ${rNum}">R${rNum}</th>`;
                                }
                                if (top4Cols.includes(c)) {
                                    const idx = top4Cols.indexOf(c) + 1;
                                    return `<th style="min-width: 82px; padding: 6px 4px; background-color: #e8f5e9; color: #2e7d32;" class="text-center align-middle">Top #${idx}</th>`;
                                }
                                if (topAuswCols.includes(c)) {
                                    const idx = topAuswCols.indexOf(c) + 1;
                                    return `<th style="min-width: 82px; padding: 6px 4px; background-color: #fffde7; color: #f57f17;" class="text-center align-middle">Top #${idx}</th>`;
                                }

                                return `<th style="min-width: 82px; padding: 6px 4px; ${bgStyle}" class="text-center align-middle" title="${escapeHtml(titleStr)}${escapeHtml(maxPts)}">
                                    <div class="text-nowrap px-1">${escapeHtml(titleStr)}</div>
                                    ${maxPts ? `<div class="small text-muted fw-normal" style="font-size: 0.72rem;">${escapeHtml(maxPts)}</div>` : ''}
                                </th>`;
                            }).join('')}
                        </tr>
                    </thead>
                    <tbody>
                        ${tbodyHtml}
                    </tbody>
                </table>
            </div>
        </div>
    `;
}

// === SCROLL-STEUERUNG & INITIALISIERUNG ===
function scrollMatrixContainer(wrapperId, offset) {
    const el = document.getElementById(wrapperId);
    if (el) {
        el.scrollBy({ left: offset, behavior: 'smooth' });
    }
}
window.scrollMatrixContainer = scrollMatrixContainer;

function syncMatrixScroll(fromId, toId) {
    const fromEl = document.getElementById(fromId);
    const toEl = document.getElementById(toId);
    if (!fromEl || !toEl) return;
    if (Math.abs(toEl.scrollLeft - fromEl.scrollLeft) > 1) {
        toEl.scrollLeft = fromEl.scrollLeft;
    }
}
window.syncMatrixScroll = syncMatrixScroll;

function initMatrixScrollbars() {
    ['liga1', 'liga2', 'junioren'].forEach(key => {
        const wrapper = document.getElementById(`matrix-wrapper-${key}`);
        const topScroll = document.getElementById(`matrix-topscroll-${key}`);
        const topInner = document.getElementById(`matrix-topinner-${key}`);
        const table = document.getElementById(`matrix-table-${key}`);

        if (wrapper && topScroll && topInner && table) {
            topInner.style.width = `${table.scrollWidth}px`;

            if (!wrapper.dataset.wheelBound) {
                wrapper.dataset.wheelBound = "true";
                wrapper.addEventListener('wheel', (e) => {
                    if (e.deltaY !== 0 && !e.shiftKey) {
                        if (wrapper.scrollWidth > wrapper.clientWidth) {
                            e.preventDefault();
                            wrapper.scrollLeft += e.deltaY;
                        }
                    }
                }, { passive: false });
            }
        }
    });
}
window.initMatrixScrollbars = initMatrixScrollbars;

// === EXCEL-EXPORT (SHEETJS .XLSX) ===
function jmExportMatrixExcel() {
    if (typeof XLSX === 'undefined') {
        UIConfirmKit.alert({ title: 'Export nicht möglich', message: 'Die Excel-Bibliothek (SheetJS) ist nicht geladen. Lade die Seite neu und versuche es nochmals.', type: 'danger' });
        return;
    }

    const grid = jmRawGrid;
    if (!grid || grid.length < 6) {
        UIConfirmKit.alert({ title: 'Keine Daten', message: 'Es sind keine Daten zum Exportieren vorhanden.', type: 'warning' });
        return;
    }

    let hasStatusCol = false;
    let statusColIndex = -1;
    if (grid[4]) {
        for (let c = 0; c < grid[4].length; c++) {
            const val = String(grid[4][c] || '').trim().toLowerCase();
            if (val === 'status') {
                hasStatusCol = true;
                statusColIndex = c;
                break;
            }
        }
    }

    const colTotal = hasStatusCol ? 19 : 18;
    const colStreich = hasStatusCol ? 32 : 31;
    const rawStart = hasStatusCol ? 34 : 33;
    const rawEnd = hasStatusCol ? 40 : 39;
    const limitIndex = hasStatusCol ? 42 : 41;

    const hauptCols = [];
    [hasStatusCol ? 7 : 6, hasStatusCol ? 8 : 7, hasStatusCol ? 9 : 8, hasStatusCol ? 14 : 13, hasStatusCol ? 17 : 16].forEach(c => {
        if (c < grid[2].length && hasValidTitle(grid, c)) {
            hauptCols.push(c);
        }
    });

    const top4Cols = [
        hasStatusCol ? 10 : 9,
        hasStatusCol ? 11 : 10,
        hasStatusCol ? 12 : 11,
        hasStatusCol ? 13 : 12
    ];

    const smmCols = [];
    for (let c = rawStart; c <= rawEnd; c++) {
        if (c < grid[2].length) smmCols.push(c);
    }

    const topAuswCols = [
        hasStatusCol ? 15 : 14,
        hasStatusCol ? 16 : 15
    ];

    const auswCols = [];
    for (let c = limitIndex; c < grid[2].length; c++) {
        if (hasValidTitle(grid, c) && isColumnActive(grid, c)) {
            auswCols.push(c);
        }
    }

    const allMatrixCols = [
        ...hauptCols,
        ...top4Cols,
        ...smmCols,
        ...topAuswCols,
        ...auswCols,
        colStreich,
        colTotal
    ];

    const wb = XLSX.utils.book_new();

    function createMatrixSheet(title, rows, isJunioren = false, juniorMaxPercent = null) {
        const aoa = [];
        
        // Zeile 1: Gruppentitel
        const headerRow1 = ['Rang', 'Schütze'];
        if (hasStatusCol && !isJunioren) headerRow1.push('Status');
        if (isJunioren) headerRow1.push('Jahrgang');

        hauptCols.forEach((_, idx) => headerRow1.push(idx === 0 ? 'Haupt-Wettkämpfe' : ''));
        top4Cols.forEach((_, idx) => headerRow1.push(idx === 0 ? 'Top 4 SMM (Gewertet)' : ''));
        smmCols.forEach((_, idx) => headerRow1.push(idx === 0 ? 'SMM Einzelrunden (1-7)' : ''));
        topAuswCols.forEach((_, idx) => headerRow1.push(idx === 0 ? 'Top Auswärtige' : ''));
        auswCols.forEach((_, idx) => headerRow1.push(idx === 0 ? 'Auswärtige Schiessen' : ''));
        headerRow1.push('Wertung');
        headerRow1.push('Wertung');
        aoa.push(headerRow1);

        // Zeile 2: Spaltentitel & Max
        const headerRow2 = ['#', 'Name'];
        if (hasStatusCol && !isJunioren) headerRow2.push('Status');
        if (isJunioren) headerRow2.push('Jahrgang');

        allMatrixCols.forEach(c => {
            let titleStr = grid[2][c] || ('Spalte ' + (c + 1));
            const maxPts = grid[3][c] ? ` (${grid[3][c]})` : '';
            if (c === colTotal) {
                headerRow2.push(isJunioren ? `Virtuelles Total %${juniorMaxPercent !== null ? ` (max. ${juniorMaxPercent}%)` : ''}` : 'Total %');
            } else if (c === colStreich) {
                headerRow2.push('Streich %');
            } else if (c >= rawStart && c <= rawEnd) {
                headerRow2.push(`SMM R${c - rawStart + 1}${maxPts}`);
            } else if (top4Cols.includes(c)) {
                headerRow2.push(`Top #${top4Cols.indexOf(c) + 1} SMM`);
            } else if (topAuswCols.includes(c)) {
                headerRow2.push(`Top #${topAuswCols.indexOf(c) + 1} Ausw`);
            } else {
                headerRow2.push(`${titleStr}${maxPts}`);
            }
        });
        aoa.push(headerRow2);

        // Datenzeilen
        rows.forEach((s, idx) => {
            const rowData = [
                idx + 1,
                `${s.vorname} ${s.nachname}`.trim()
            ];
            if (hasStatusCol && !isJunioren) {
                rowData.push(s.status || '');
            }
            if (isJunioren) {
                rowData.push(s.jahrgang || '');
            }

            allMatrixCols.forEach(c => {
                let val = s.rowData[c] || '';
                if (typeof val === 'string' && (val.includes('#NUM!') || val.includes('#REF!'))) {
                    val = '';
                }

                if (c === colTotal) {
                    if (isJunioren) {
                        rowData.push(Number(s.virtualTotal.toFixed(2)));
                    } else {
                        const num = parseFloat(String(val).replace(/%/g, '').replace(',', '.'));
                        rowData.push(!isNaN(num) ? num : val);
                    }
                } else if (c === colStreich) {
                    if (isJunioren) {
                        rowData.push(s.juniorStreich > 0 ? Number(s.juniorStreich.toFixed(2)) : '');
                    } else {
                        const num = parseFloat(String(val).replace(/%/g, '').replace(',', '.'));
                        rowData.push(!isNaN(num) && num > 0 ? num : '');
                    }
                } else {
                    const num = parseFloat(String(val).replace(',', '.'));
                    rowData.push(!isNaN(num) ? num : val);
                }
            });
            aoa.push(rowData);
        });

        const ws = XLSX.utils.aoa_to_sheet(aoa);

        const colWidths = [];
        aoa.forEach(r => {
            r.forEach((val, cIdx) => {
                const len = val !== null && val !== undefined ? String(val).length : 0;
                colWidths[cIdx] = Math.max(colWidths[cIdx] || 8, len + 2);
            });
        });
        ws['!cols'] = colWidths.map(w => ({ wch: Math.min(Math.max(w, 8), 32) }));

        return ws;
    }

    // Liga 1
    const shooterRows1 = [];
    for (let r = 5; r <= 12; r++) {
        if (!grid[r]) continue;
        const vorname = grid[r][2] || '';
        const nachname = grid[r][1] || '';
        if (!nachname && !vorname) continue;
        const status = (hasStatusCol && statusColIndex !== -1) ? (grid[r][statusColIndex] || '') : '';
        shooterRows1.push({ vorname, nachname, status, rowData: grid[r] });
    }
    shooterRows1.sort((a, b) => {
        const valA = parseFloat(String(a.rowData[colTotal] || '').replace(/%/g, '').trim()) || 0;
        const valB = parseFloat(String(b.rowData[colTotal] || '').replace(/%/g, '').trim()) || 0;
        return valB - valA;
    });

    // Liga 2
    const shooterRows2 = [];
    for (let r = 15; r < grid.length; r++) {
        if (!grid[r]) continue;
        const vorname = grid[r][2] || '';
        const nachname = grid[r][1] || '';
        if (!nachname && !vorname) continue;
        const status = (hasStatusCol && statusColIndex !== -1) ? (grid[r][statusColIndex] || '') : '';
        shooterRows2.push({ vorname, nachname, status, rowData: grid[r] });
    }
    shooterRows2.sort((a, b) => {
        const valA = parseFloat(String(a.rowData[colTotal] || '').replace(/%/g, '').trim()) || 0;
        const valB = parseFloat(String(b.rowData[colTotal] || '').replace(/%/g, '').trim()) || 0;
        return valB - valA;
    });

    // Junioren U21
    let jahrgangColIdx = -1;
    if (grid[4]) {
        jahrgangColIdx = grid[4].findIndex(val => String(val || '').trim().toLowerCase() === 'jahrgang');
    }
    if (jahrgangColIdx === -1) jahrgangColIdx = 3;

    const currentYear = (typeof jmResolveActiveSeasonYear === 'function')
        ? jmResolveActiveSeasonYear()
        : ((jmCurrentJahr && jmCurrentJahr !== "current" && parseInt(jmCurrentJahr, 10)) || window.jmCurrentSeasonYear || new Date().getFullYear());
    const juniorRows = [];
    const seasonJrMetaExport = (typeof jmEvaluateJuniorForGridRow === 'function')
        ? jmEvaluateJuniorForGridRow(grid, -1, hasStatusCol, jmJuniorExclusions)
        : { maxPercent: 800 };
    const juniorMaxPercentExport = seasonJrMetaExport.maxPercent;

    for (let r = 5; r < grid.length; r++) {
        if (r === 13 || r === 14) continue;
        if (!grid[r]) continue;
        const vorname = grid[r][2] || '';
        const nachname = grid[r][1] || '';
        if (!nachname && !vorname) continue;

        let jg = 0;
        const rawJg = grid[r][jahrgangColIdx];
        if (rawJg) {
            const match = String(rawJg).match(/\b(19|20)\d{2}\b/);
            jg = match ? parseInt(match[0]) : 0;
        }
        if (jg <= 0 || (currentYear - jg) > 21) continue;

        const jrEval = (typeof jmEvaluateJuniorForGridRow === 'function')
            ? jmEvaluateJuniorForGridRow(grid, r, hasStatusCol, jmJuniorExclusions)
            : { total: parseFloat(String(grid[r][colTotal] || '').replace(/%/g, '').trim()) || 0, streich: 0 };

        juniorRows.push({
            vorname,
            nachname,
            jahrgang: jg,
            virtualTotal: jrEval.total,
            juniorStreich: jrEval.streich,
            rowData: grid[r]
        });
    }
    juniorRows.sort((a, b) => b.virtualTotal - a.virtualTotal);

    const ws1 = createMatrixSheet("Liga 1", shooterRows1, false);
    const ws2 = createMatrixSheet("Liga 2", shooterRows2, false);
    const wsJun = createMatrixSheet("Junioren U21", juniorRows, true, juniorMaxPercentExport);

    XLSX.utils.book_append_sheet(wb, ws1, "Liga 1");
    XLSX.utils.book_append_sheet(wb, ws2, "Liga 2");
    XLSX.utils.book_append_sheet(wb, wsJun, "Junioren U21");

    const yearStr = (typeof jmResolveActiveSeasonYear === 'function')
        ? jmResolveActiveSeasonYear()
        : ((jmCurrentJahr && jmCurrentJahr !== 'current') ? jmCurrentJahr : (window.jmCurrentSeasonYear || new Date().getFullYear()));
    const todayIso = new Date().toISOString().split('T')[0];
    const filename = `Sportschuetzen_Muhen_Jahresmeisterschaft_${yearStr}_Gesamtmatrix_${todayIso}.xlsx`;

    XLSX.writeFile(wb, filename);
}
window.jmExportMatrixExcel = jmExportMatrixExcel;

