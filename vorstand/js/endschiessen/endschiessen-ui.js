// ==============================================================================
// endschiessen-ui.js
// Frontend UI & Cockpit für das Modul ENDSCHIESSEN (Saisonabschluss KK 50m)
// Sportschützen Muhen - TableKit, Inline-Editing & Final-Elimination
// ==============================================================================

function ensureEndschiessenStylesOnce() {
    if (document.getElementById('es-responsive-styles')) return;
    const style = document.createElement('style');
    style.id = 'es-responsive-styles';
    style.textContent = `
        /* =========================================================
           ENDSCHIESSEN KK 50m – RESPONSIVE, TOUCH & A11Y
           Strikt gekapselt auf #view-endschiessen & ES-Modale.
           Desktop (>= 1200px) bleibt optisch unverändert.
           ========================================================= */
        #view-endschiessen #endschiessen-container {
            container: es-workspace / inline-size;
        }
        #view-endschiessen .es-view-header > :not(button, input, select, a, label) {
            min-width: 0;
        }
        #view-endschiessen .es-view-header h2 {
            text-wrap: balance;
        }

        /* Spin-Buttons bei Punkte-Inputs unterdrücken (gekapselt) */
        #view-endschiessen .score-input::-webkit-outer-spin-button,
        #view-endschiessen .score-input::-webkit-inner-spin-button {
            -webkit-appearance: none;
            margin: 0;
        }
        #view-endschiessen .score-input[type=number] {
            -moz-appearance: textfield;
        }

        /* Stiche-Tab-Leiste & Modal-Tabs (einzeilig, wischbar) */
        #view-endschiessen .es-stiche-bar {
            display: flex;
            align-items: center;
            gap: 0.5rem;
        }
        #view-endschiessen #endschiessen-stiche-tabs,
        #endschiessen-add-shooter-modal #addShooterTabs {
            display: flex;
            flex-wrap: nowrap;
            overflow-x: auto;
            overflow-y: hidden;
            scroll-snap-type: inline proximity;
            scrollbar-width: none;
            gap: 4px;
            max-width: 100%;
            min-width: 0;
            scroll-padding-inline: 1rem;
        }
        #view-endschiessen #endschiessen-stiche-tabs::-webkit-scrollbar,
        #endschiessen-add-shooter-modal #addShooterTabs::-webkit-scrollbar {
            display: none;
        }
        #view-endschiessen #endschiessen-stiche-tabs .nav-item,
        #endschiessen-add-shooter-modal #addShooterTabs .nav-item {
            flex: 0 0 auto;
        }
        #view-endschiessen #endschiessen-stiche-tabs .nav-link,
        #endschiessen-add-shooter-modal #addShooterTabs .nav-link {
            white-space: nowrap;
            scroll-snap-align: start;
            border: 1px solid transparent;
        }
        /* SC 1.4.1: Aktiven Tab nicht allein über Farbe kennzeichnen */
        #view-endschiessen #endschiessen-stiche-tabs .nav-link.active,
        #endschiessen-add-shooter-modal #addShooterTabs .nav-link.active {
            border-color: var(--primary, #0f3a5d);
            box-shadow: inset 0 -2px 0 rgba(255, 255, 255, 0.55);
        }
        @container es-workspace (inline-size < 680px) {
            #view-endschiessen .es-stiche-bar {
                flex-wrap: wrap;
            }
            #view-endschiessen .es-new-stich-btn {
                width: 100%;
            }
        }

        /* Suchfeld, Tabellen-Mindestbreiten & Input-Klassen (Desktop 1:1 unverändert) */
        #view-endschiessen .es-search-group {
            max-width: 220px;
        }
        #view-endschiessen #endschiessen-main-table.es-table-endstich {
            min-width: 960px;
        }
        #view-endschiessen #endschiessen-main-table.es-table-standard {
            min-width: 660px;
        }
        #view-endschiessen #endschiessen-final-table {
            min-width: 1020px;
        }
        #view-endschiessen .es-passe-group {
            max-width: 175px;
            margin: auto;
        }
        #view-endschiessen .es-passe-pts {
            min-width: 50px;
            width: 50px;
            padding: 2px 4px;
        }
        #view-endschiessen .es-passe-dec {
            min-width: 72px;
            width: 75px;
            padding: 2px 4px;
        }
        #view-endschiessen .es-final-serie-input {
            max-width: 75px;
            margin: auto;
        }
        /* WCAG 2.2 AA SC 2.5.8 (>= 24x24px) auch auf Desktop */
        #view-endschiessen .es-remove-btn {
            min-width: 28px;
            min-height: 28px;
            display: inline-flex;
            align-items: center;
            justify-content: center;
        }
        #view-endschiessen .es-table-wrap {
            max-height: 65dvh;
            scroll-padding-bottom: max(1rem, env(safe-area-inset-bottom, 0px));
            overscroll-behavior-y: contain;
        }
        #endschiessen-add-shooter-modal .modal-body,
        #endschiessen-jm-sync-modal .modal-body {
            scroll-padding-bottom: max(1rem, env(safe-area-inset-bottom, 0px));
            overscroll-behavior-y: contain;
        }

        /* Mobile / iPad (<= 1199.98px): kompakte Sticky-Spalten, Desktop >= 1200px unverändert */
        @media (max-width: 1199.98px) {
            #view-endschiessen .es-sticky-rank {
                position: sticky;
                left: 0;
                z-index: 2;
                width: 48px;
                min-width: 48px;
                max-width: 48px;
                background-color: #ffffff;
            }
            #view-endschiessen .es-sticky-name {
                position: sticky;
                left: 48px;
                z-index: 2;
                width: 150px;
                min-width: 150px;
                max-width: 150px;
                background-color: #ffffff;
                border-right: 2px solid #dee2e6;
                overflow: hidden;
                text-overflow: ellipsis;
                white-space: nowrap;
            }
            #view-endschiessen thead .es-sticky-rank,
            #view-endschiessen thead .es-sticky-name {
                z-index: 6;
                background-color: #f8f9fa;
            }
            #view-endschiessen tr.table-warning .es-sticky-rank,
            #view-endschiessen tr.table-warning .es-sticky-name {
                background-color: #fff3cd;
            }
            #view-endschiessen tr.table-light .es-sticky-rank,
            #view-endschiessen tr.table-light .es-sticky-name {
                background-color: #f8f9fa;
            }
            #view-endschiessen tr.table-danger-subtle .es-sticky-rank,
            #view-endschiessen tr.table-danger-subtle .es-sticky-name {
                background-color: #f8d7da;
            }
            #view-endschiessen tr.table-warning-subtle .es-sticky-rank,
            #view-endschiessen tr.table-warning-subtle .es-sticky-name {
                background-color: #fff9e6;
            }
        }

        /* iPhone (<= 767.98px): max. ~39% Sticky-Breite (36 + 110 = 146px) */
        @media (max-width: 767.98px) {
            #view-endschiessen .es-sticky-rank {
                width: 36px;
                min-width: 36px;
                max-width: 36px;
            }
            #view-endschiessen .es-sticky-name {
                left: 36px;
                width: 110px;
                min-width: 110px;
                max-width: 110px;
            }
            #view-endschiessen .es-search-group {
                max-width: none;
                width: 100%;
                flex: 1 1 100%;
            }
            #view-endschiessen .es-header-actions {
                width: 100%;
            }
        }

        /* Projekt-Touch-Standard (44x44 CSS-px) & iOS 16px Auto-Zoom-Schutz */
        @media (pointer: coarse) {
            #view-endschiessen button:not(.btn-close),
            #view-endschiessen .nav-link,
            #view-endschiessen select,
            #view-endschiessen input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"]),
            #view-endschiessen .form-switch .form-check-label,
            #endschiessen-add-shooter-modal button:not(.btn-close),
            #endschiessen-add-shooter-modal .nav-link,
            #endschiessen-add-shooter-modal select,
            #endschiessen-add-shooter-modal input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"]),
            #endschiessen-jm-sync-modal button:not(.btn-close) {
                min-height: 44px;
            }
            #view-endschiessen .es-remove-btn {
                min-width: 44px;
                min-height: 44px;
            }
            #view-endschiessen .form-switch .form-check-label {
                display: inline-flex;
                align-items: center;
            }
            #view-endschiessen input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"]),
            #view-endschiessen select,
            #endschiessen-add-shooter-modal input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"]),
            #endschiessen-add-shooter-modal select {
                font-size: max(1rem, 1em) !important;
            }
            #view-endschiessen .es-passe-group {
                max-width: none;
            }
            #view-endschiessen .es-passe-pts {
                min-width: 62px;
                width: 62px;
            }
            #view-endschiessen .es-passe-dec {
                min-width: 86px;
                width: 86px;
            }
            #view-endschiessen .es-final-serie-input {
                min-width: 66px;
                max-width: none;
            }
            #view-endschiessen #endschiessen-main-table.es-table-endstich {
                min-width: 1060px;
            }
            #view-endschiessen #endschiessen-final-table {
                min-width: 1100px;
            }
        }

        /* Reduzierte Bewegung respektieren (WCAG 2.3.3 AAA / Projekt-SHOULD) */
        @media (prefers-reduced-motion: reduce) {
            #view-endschiessen *,
            #endschiessen-add-shooter-modal *,
            #endschiessen-jm-sync-modal * {
                transition: none !important;
                animation: none !important;
                scroll-behavior: auto !important;
            }
        }
    `;
    document.head.appendChild(style);
}
window.ensureEndschiessenStylesOnce = ensureEndschiessenStylesOnce;

function esScrollActiveTabHorizontally() {
    const tablist = document.getElementById('endschiessen-stiche-tabs');
    if (!tablist || tablist.scrollWidth <= tablist.clientWidth + 1) return;
    const activeBtn = tablist.querySelector('.nav-link.active');
    if (!activeBtn) return;
    const listRect = tablist.getBoundingClientRect();
    const btnRect = activeBtn.getBoundingClientRect();
    if (btnRect.left < listRect.left || btnRect.right > listRect.right) {
        const targetLeft = tablist.scrollLeft + (btnRect.left - listRect.left) - 16;
        tablist.scrollTo({ left: Math.max(0, targetLeft), behavior: 'smooth' });
    }
}
window.esScrollActiveTabHorizontally = esScrollActiveTabHorizontally;

function renderEndschiessenUI() {
    ensureEndschiessenStylesOnce();
    const container = document.getElementById('endschiessen-container');
    if (!container) return;

    const state = window.EndschiessenState;
    const year = state.currentYear;
    const season = state.currentSeason || {};
    const activeStich = state.stiche.find(s => s.code === state.activeStichCode) || state.stiche[0];
    if (activeStich && state.activeStichCode !== activeStich.code) {
        state.activeStichCode = activeStich.code;
    }

    const canManage = typeof hasWriteAccess === 'function' ? hasWriteAccess('endschiessen') : true;
    const isArchived = Boolean(season.is_archived);
    const hasUnlock = Boolean(state.activeUnlockWindow);
    const canEdit = canManage && (!isArchived || hasUnlock);
    const seasonsList = state.seasons || [];
    const hasActiveSeason = seasonsList.some(s => !s.is_archived);
    const existingYears = seasonsList.map(s => parseInt(s.jahr, 10)).filter(y => !isNaN(y));
    const nextEndYear = Math.max(new Date().getFullYear(), ...(existingYears.length ? existingYears : [new Date().getFullYear()])) + 1;
    const showArchiveAction = !isArchived;
    const showInitAction = isArchived && !hasActiveSeason;
    const archiveBannerHtml = (isArchived && window.SeasonGuardUI && typeof window.SeasonGuardUI.renderBannerHtml === 'function')
        ? window.SeasonGuardUI.renderBannerHtml({
            status: 'archived',
            isArchived: true,
            activeWindow: state.activeUnlockWindow,
            moduleName: 'endschiessen',
            contestType: '',
            year: year,
            unlockFnCall: 'unlockEndschiessenArchiveAction()',
            lockFnCall: 'lockEndschiessenArchiveAction()'
        })
        : '';

    container.innerHTML = `
        <!-- HEADER & TOOLBAR -->
        <div class="d-flex justify-content-between align-items-center mb-3 flex-wrap gap-2 es-view-header">
            <div class="d-flex align-items-center gap-2">
                <h2 class="mb-0 fw-bold text-primary" style="font-family: 'Outfit', sans-serif;">
                    🎯 Endschiessen <span class="text-secondary fw-normal">${escapeHtml(year)}</span>
                </h2>
                ${isArchived ? '<span class="badge bg-secondary ms-2"><i class="fas fa-lock me-1" aria-hidden="true"></i>Archiviert (Schreibgeschützt)</span>' : ''}
            </div>

            <div class="d-flex gap-2 align-items-center flex-wrap es-header-actions">
                <!-- Jahresauswahl -->
                <select id="endschiessen-year-select" class="form-select form-select-sm" style="width: auto;" aria-label="Saison auswählen" onchange="loadEndschiessenData(this.value)">
                    ${(state.seasons || []).map(s => `
                        <option value="${escapeHtml(s.jahr)}" ${s.jahr === year ? 'selected' : ''}>
                            ${escapeHtml(s.title || 'Endschiessen ' + s.jahr)} ${s.is_archived ? '(Archiv)' : ''}
                        </option>
                    `).join('')}
                </select>

                <!-- Status Öffentlich schalten -->
                <div class="form-check form-switch ms-2 me-1" title="Ranglisten auf Website und in der Mitglieder-PWA anzeigen">
                    <input class="form-check-input write-protected" type="checkbox" id="endschiessen-pub-switch" 
                           ${season.is_published ? 'checked' : ''} 
                           ${!canEdit ? 'disabled' : ''}
                           onchange="toggleEndschiessenPublish(this.checked)">
                    <label class="form-check-label small fw-semibold" for="endschiessen-pub-switch" id="endschiessen-pub-label">
                        ${season.is_published ? '<span class="text-success">● Öffentlich</span>' : '<span class="text-muted">○ Intern</span>'}
                    </label>
                </div>

                <!-- Live-Display / Beamer Schützenstube -->
                <button type="button" class="btn btn-sm btn-outline-info" onclick="openEndschiessenLiveScreen()" title="Festzelt- & Beamer-Modus für die Schützenstube öffnen">
                    <i class="fas fa-tv me-1" aria-hidden="true"></i>Live-Beamer
                </button>

                <!-- Jahresmeisterschaft Übertrag (bei archiviertem Endschiessen dauerhaft gesperrt!) -->
                <button type="button" class="btn btn-sm btn-outline-primary write-protected" 
                        ${!canManage || isArchived ? 'disabled' : ''}
                        onclick="openEndschiessenJMSyncModal()" title="${isArchived ? 'Aus archiviertem Endschiessen dauerhaft gesperrt' : 'Überträgt die Endstich-Ganzpunkte in die aktive Jahresmeisterschaft (nur möglich, wenn Endschiessen-Jahr und aktive JM übereinstimmen).'}">
                    <i class="fas fa-medal me-1" aria-hidden="true"></i>In JM übertragen
                </button>

                ${canManage && (showArchiveAction || showInitAction) ? `
                    <!-- Aktionen Dropdown (Saisonwechsel & Archivierung) -->
                    <div class="dropdown">
                        <button class="btn btn-sm btn-primary dropdown-toggle fw-semibold" type="button" data-bs-toggle="dropdown" aria-expanded="false">
                            <i class="fas fa-bolt me-1" aria-hidden="true"></i>Aktionen
                        </button>
                        <ul class="dropdown-menu dropdown-menu-end shadow-sm">
                            ${showInitAction ? `
                                <li title="Legt Endschiessen ${nextEndYear} intern (nicht öffentlich) an und übernimmt automatisch die Stiche vom Vorjahr (ohne Resultate)."><a class="dropdown-item text-primary" href="#" onclick="openInitEndschiessenSeasonModal(); return false;">
                                    <i class="fas fa-calendar-plus me-2" aria-hidden="true"></i>Neues Endschiessen-Jahr ${nextEndYear} vorbereiten…
                                </a></li>
                            ` : ''}
                            ${showArchiveAction ? `
                                <li title="Setzt Endschiessen ${escapeHtml(year)} auf schreibgeschützt. Der Website-Status (Öffentlich) bleibt erhalten; danach kannst du ${nextEndYear} anlegen."><a class="dropdown-item text-danger" href="#" onclick="archiveEndschiessenSeasonAction(); return false;">
                                    <i class="fas fa-lock me-2" aria-hidden="true"></i>Saison ${escapeHtml(year)} archivieren (schreibschützen)…
                                </a></li>
                            ` : ''}
                        </ul>
                    </div>
                ` : ''}

                <!-- PDF Drucken -->
                <button type="button" class="btn btn-sm btn-outline-secondary" onclick="printEndschiessenRangliste()" title="Druckfertige Rangliste generieren">
                    <i class="fas fa-print me-1" aria-hidden="true"></i>Drucken
                </button>

                <!-- Speichern Button (SaveButtonKit) -->
                <button id="btn-save-endschiessen" class="btn btn-sm btn-outline-secondary write-protected" disabled onclick="saveEndschiessenData()">
                    💾 Gespeichert
                </button>
            </div>
        </div>

        ${archiveBannerHtml}

        <!-- SCHÜTZENMEISTER SCHNELL-ANLEITUNG (Einklappbar) -->
        <div class="card mb-3 border-0 shadow-sm rounded-3 bg-light">
            <div class="card-body p-3">
                <button type="button" class="btn btn-link text-decoration-none px-0 py-1 w-100 d-flex justify-content-between align-items-center text-start" style="min-height: 24px;" data-bs-toggle="collapse" data-bs-target="#endschiessen-help-collapse" aria-expanded="true" aria-controls="endschiessen-help-collapse">
                    <span class="d-flex align-items-center gap-2">
                        <i class="fas fa-info-circle text-primary" aria-hidden="true"></i>
                        <span class="fw-bold text-dark small">💡 Kurzanleitung für den Schützenmeister (Hier klicken zum Ein-/Ausblenden)</span>
                    </span>
                    <i class="fas fa-chevron-down text-muted small" aria-hidden="true"></i>
                </button>
                <div class="collapse show mt-2 pt-2 border-top" id="endschiessen-help-collapse">
                    <div class="row g-2 small text-muted">
                        <div class="col-md-3">
                            <span class="fw-bold text-dark">1. Schützen laden:</span> Klicke unten auf <em>«Alle KK-Schützen vorladen»</em>, um alle Mitglieder mit Kleinkaliber-Lizenz direkt in die Liste zu holen.
                        </div>
                        <div class="col-md-3">
                            <span class="fw-bold text-dark">2. Endstich erfassen:</span> Trage für jeden Schützen Passe 1 & 2 (Punkte & Zehntel) ein. Das Total und beide Ränge berechnen sich automatisch.
                        </div>
                        <div class="col-md-3">
                            <span class="fw-bold text-dark">3. Meister-Final:</span> Wechsle zum Reiter <em>«Meister-Final»</em> und klicke auf <em>«Top 8 übernehmen»</em>. Das System scheidet nach Serien automatisch aus.
                        </div>
                        <div class="col-md-3">
                            <span class="fw-bold text-dark">4. Abschluss & JM:</span> Klicke oben auf <em>«In JM übertragen»</em> und aktiviere den Schalter <em>«Öffentlich»</em> für Website & App.
                        </div>
                    </div>
                </div>
            </div>
        </div>

        <!-- STICHE REITER (TABS) -->
        <div class="es-stiche-bar mb-3 bg-white p-2 rounded-3 shadow-sm border">
            <ul class="nav nav-pills gap-1 mb-0 flex-grow-1" id="endschiessen-stiche-tabs" role="tablist" aria-label="Stiche">
                ${(state.stiche || []).map(stich => `
                    <li class="nav-item" role="presentation">
                        <button type="button" role="tab" aria-selected="${stich.code === state.activeStichCode ? 'true' : 'false'}"
                                class="nav-link py-1.5 px-3 rounded-pill fw-semibold ${stich.code === state.activeStichCode ? 'active' : ''}" 
                                onclick="switchEndschiessenStich('${escapeHtml(stich.code)}')">
                            ${getStichIcon(stich.code)} ${escapeHtml(stich.title)}
                            <span class="badge bg-secondary-subtle text-dark ms-1" style="font-size: 0.72rem;">
                                ${(state.scoresByStich[stich.id] || []).length}
                            </span>
                        </button>
                    </li>
                `).join('')}
            </ul>

            ${canEdit ? `
                <button type="button" class="btn btn-sm btn-outline-primary rounded-pill py-1 px-3 flex-shrink-0 es-new-stich-btn" onclick="openNewStichModal()">
                    <i class="fas fa-plus me-1" aria-hidden="true"></i>Neuer Stich
                </button>
            ` : ''}
        </div>

        <!-- INHALT DES AKTIVEN REITERS -->
        <div id="endschiessen-stich-content">
            ${renderActiveStichView(activeStich, canEdit)}
        </div>
    `;

    esScrollActiveTabHorizontally();
    setupEndschiessenTableNavigation();
    initEndschiessenTableKit();
    updateEndschiessenSaveButton();
}
window.renderEndschiessenUI = renderEndschiessenUI;

/**
 * Icon je Stich-Typ ermitteln
 */
function getStichIcon(code) {
    switch (code) {
        case 'endstich': return '🏅';
        case 'final': return '🏆';
        case 'gaben': return '🥩';
        case 'glueck': return '🎲';
        case 'sie_er': return '👫';
        default: return '🎯';
    }
}

/**
 * Reiter-Wechsel
 */
function switchEndschiessenStich(stichCode) {
    window.EndschiessenState.activeStichCode = stichCode;
    renderEndschiessenUI();
}
window.switchEndschiessenStich = switchEndschiessenStich;

/**
 * Rendert die Ansicht des ausgewählten Stichs
 */
function renderActiveStichView(stich, canEdit) {
    if (!stich) return '<div class="alert alert-info">Kein Stich ausgewählt.</div>';

    // SPEZIALANSICHT: MEISTER-FINAL (TOP 8 AUSSCHEIDUNG)
    if (stich.code === 'final' || stich.modus === 'final_elimination') {
        return renderFinalEliminationView(stich, canEdit);
    }

    // STANDARD-ANSICHT: TABELLE (ENDSTICH, GABEN, DIFFERENZLER ETC.)
    return renderStandardStichTableView(stich, canEdit);
}

/**
 * Standard-Tabellenansicht (z. B. Endstich 20 Schuss)
 */
function renderStandardStichTableView(stich, canEdit) {
    const state = window.EndschiessenState;
    const scores = state.scoresByStich[stich.id] || [];
    const isEndstich = stich.code === 'endstich' || stich.modus === 'standard_20';
    const isDifferenzler = stich.modus === 'differenzler';
    const isTiefschuss = stich.modus === 'tiefschuss';

    return `
        <div class="card border-0 shadow-sm rounded-3 overflow-hidden">
            <div class="card-header bg-white border-bottom p-3 d-flex justify-content-between align-items-center flex-wrap gap-2">
                <div>
                    <h5 class="mb-0 fw-bold text-dark">${escapeHtml(stich.title)}</h5>
                    <small class="text-muted">${escapeHtml(stich.description || '')} (Scheibe: ${escapeHtml(stich.scheibe)}, ${stich.schusszahl} Schuss)</small>
                </div>
                <div class="d-flex gap-2 align-items-center flex-wrap">
                    <div class="input-group input-group-sm es-search-group">
                        <span class="input-group-text bg-light text-muted border-end-0"><i class="fas fa-search" aria-hidden="true"></i></span>
                        <input type="text" class="form-control border-start-0" id="endschiessen-search-input" placeholder="Schütze filtern..." aria-label="Schütze filtern"
                               oninput="const _v=this.value; window.portalRunDebounced ? portalRunDebounced('es-search', () => filterEndschiessenTable(_v), 140, true, _v) : filterEndschiessenTable(_v)">
                    </div>
                    <span id="endschiessen-count-badge" class="badge bg-light text-dark border py-1.5 px-2" role="status" aria-live="polite">
                        ${scores.length} Schütze(n)
                    </span>
                    
                    ${canEdit ? `
                        <button type="button" class="btn btn-sm btn-outline-secondary" onclick="preloadAllKKMembers('${stich.id}')" title="Alle lizenzierten G50m Schützen zur Tabelle hinzufügen">
                            <i class="fas fa-users me-1" aria-hidden="true"></i>Alle KK-Schützen vorladen
                        </button>
                        <button type="button" class="btn btn-sm btn-primary" onclick="openAddShooterModal('${stich.id}')">
                            <i class="fas fa-user-plus me-1" aria-hidden="true"></i>+ Schütze hinzufügen
                        </button>
                    ` : ''}
                </div>
            </div>

            <div class="table-responsive es-table-wrap" tabindex="0" role="region" aria-label="Resultate ${escapeHtml(stich.title)}">
                <table class="table table-hover align-middle mb-0 exclude-responsive ${isEndstich ? 'es-table-endstich' : 'es-table-standard'}" id="endschiessen-main-table">
                    <thead class="table-light sticky-top small text-muted text-uppercase" style="z-index: 5;">
                        <tr>
                            <th data-col-id="rang" data-col-name="Rang" data-sort-key="rang" style="width: 60px;" class="text-center tk-sortable es-sticky-rank">Rang</th>
                            <th data-col-id="name" data-col-name="Schütze" data-sort-key="name" style="min-width: 180px;" class="tk-sortable es-sticky-name">Schütze</th>
                            
                            ${isEndstich ? `
                                <th data-col-id="p1" data-col-name="Passe 1" style="min-width: 175px; width: 180px;" class="text-center">Passe 1 (Pkt / Zehntel)</th>
                                <th data-col-id="p2" data-col-name="Passe 2" style="min-width: 175px; width: 180px;" class="text-center">Passe 2 (Pkt / Zehntel)</th>
                                <th data-col-id="total" data-col-name="Total Pkt" data-sort-key="total" style="width: 95px;" class="text-center fw-bold text-dark tk-sortable">Total Pkt</th>
                                <th data-col-id="decimal" data-col-name="Zehntel" data-sort-key="decimal" style="width: 95px;" class="text-center text-primary tk-sortable">Zehntel</th>
                                <th data-col-id="rang_decimal" data-col-name="Rang 10tel" data-sort-key="rang_decimal" style="width: 85px;" class="text-center text-muted tk-sortable">Rang 10tel</th>
                            ` : ''}

                            ${isDifferenzler ? `
                                <th data-col-id="target" data-col-name="Zielwert" style="width: 100px;" class="text-center">Zielwert</th>
                                <th data-col-id="total" data-col-name="Ist-Punkte" data-sort-key="total" style="width: 100px;" class="text-center tk-sortable">Ist-Punkte</th>
                                <th data-col-id="diff" data-col-name="Differenz" data-sort-key="diff" style="width: 100px;" class="text-center fw-bold text-danger tk-sortable">Differenz</th>
                            ` : ''}

                            ${isTiefschuss ? `
                                <th data-col-id="total" data-col-name="Punkte Total" data-sort-key="total" style="width: 100px;" class="text-center tk-sortable">Punkte Total</th>
                                <th data-col-id="tiefschuss" data-col-name="Bester Tiefschuss" data-sort-key="tiefschuss" style="width: 110px;" class="text-center fw-bold text-primary tk-sortable">Bester Tiefschuss</th>
                            ` : ''}

                            ${!isEndstich && !isDifferenzler && !isTiefschuss ? `
                                <th data-col-id="total" data-col-name="Total Punkte" data-sort-key="total" style="width: 120px;" class="text-center fw-bold tk-sortable">Total Punkte</th>
                            ` : ''}

                            <th data-col-id="remark" data-col-name="Bemerkung" style="min-width: 120px;">Bemerkung</th>
                            ${canEdit ? '<th data-col-id="actions" data-col-name="" style="width: 50px;" class="text-center"></th>' : ''}
                        </tr>
                    </thead>
                    <tbody id="endschiessen-tbody">
                        ${scores.length === 0 ? `
                            <tr>
                                <td colspan="9" class="text-center py-5 text-muted">
                                    <i class="fas fa-bullseye fa-2x mb-2 text-secondary opacity-50"></i>
                                    <p class="mb-2">Noch keine Schützen für diesen Stich erfasst.</p>
                                    ${canEdit ? `
                                        <button type="button" class="btn btn-sm btn-primary" onclick="preloadAllKKMembers('${stich.id}')">
                                             <i class="fas fa-users me-1" aria-hidden="true"></i>Jetzt alle lizenzierten KK-Schützen laden
                                        </button>
                                    ` : ''}
                                </td>
                            </tr>
                        ` : scores.map((s, idx) => {
                            const name = s.member ? `${s.member.last_name} ${s.member.first_name}` : (s.guest_name || 'Unbekannt');
                            const isTop3 = s.rang_total <= 3;
                            const badgeColor = s.rang_total === 1 ? 'bg-warning text-dark' : (s.rang_total === 2 ? 'bg-secondary' : (s.rang_total === 3 ? 'bg-danger-subtle text-danger' : 'bg-light text-muted'));

                            return `
                                <tr data-id="${s.id}" data-score-id="${s.id}" class="${isTop3 ? 'table-warning-subtle' : ''}">
                                    <td class="text-center fw-bold es-sticky-rank" data-col-id="rang" data-cell="rang">
                                        <span class="badge ${badgeColor} rounded-pill px-2 py-1">${s.rang_total || (idx + 1)}</span>
                                    </td>
                                    <td class="es-sticky-name" data-col-id="name" data-cell="name">
                                        <div class="fw-semibold text-dark">${escapeHtml(name)}</div>
                                        ${s.member?.birth_date ? `<small class="text-muted" style="font-size: 0.75rem;">Jg. ${new Date(s.member.birth_date).getFullYear()}</small>` : ''}
                                    </td>

                                    ${isEndstich ? `
                                        <!-- Passe 1 (Ganzpunkte / Zehntel) -->
                                        <td class="text-center" data-col-id="p1" data-cell="p1">
                                            <div class="input-group input-group-sm flex-nowrap es-passe-group">
                                                <input type="number" step="1" min="0" max="100" inputmode="numeric" class="form-control text-center fw-semibold score-input es-passe-pts" 
                                                       aria-label="${escapeHtml(name)}, Passe 1 Punkte"
                                                       value="${s.passe_1_score || ''}" placeholder="98"
                                                       ${!canEdit ? 'readonly disabled' : ''}
                                                       oninput="onScoreInputChange('${stich.id}', '${s.id}', 'passe_1_score', this.value)">
                                                <span class="input-group-text px-1 text-muted" style="font-size: 0.8rem;">/</span>
                                                <input type="number" step="0.1" min="0" max="109.0" inputmode="decimal" class="form-control text-center text-primary fw-bold score-input es-passe-dec" 
                                                       aria-label="${escapeHtml(name)}, Passe 1 Zehntel"
                                                       value="${s.passe_1_decimal || ''}" placeholder="102.3"
                                                       ${!canEdit ? 'readonly disabled' : ''}
                                                       oninput="onScoreInputChange('${stich.id}', '${s.id}', 'passe_1_decimal', this.value)">
                                            </div>
                                        </td>

                                        <!-- Passe 2 (Ganzpunkte / Zehntel) -->
                                        <td class="text-center" data-col-id="p2" data-cell="p2">
                                            <div class="input-group input-group-sm flex-nowrap es-passe-group">
                                                <input type="number" step="1" min="0" max="100" inputmode="numeric" class="form-control text-center fw-semibold score-input es-passe-pts" 
                                                       aria-label="${escapeHtml(name)}, Passe 2 Punkte"
                                                       value="${s.passe_2_score || ''}" placeholder="100"
                                                       ${!canEdit ? 'readonly disabled' : ''}
                                                       oninput="onScoreInputChange('${stich.id}', '${s.id}', 'passe_2_score', this.value)">
                                                <span class="input-group-text px-1 text-muted" style="font-size: 0.8rem;">/</span>
                                                <input type="number" step="0.1" min="0" max="109.0" inputmode="decimal" class="form-control text-center text-primary fw-bold score-input es-passe-dec" 
                                                       aria-label="${escapeHtml(name)}, Passe 2 Zehntel"
                                                       value="${s.passe_2_decimal || ''}" placeholder="104.8"
                                                       ${!canEdit ? 'readonly disabled' : ''}
                                                       oninput="onScoreInputChange('${stich.id}', '${s.id}', 'passe_2_decimal', this.value)">
                                            </div>
                                        </td>

                                        <!-- Totals -->
                                        <td class="text-center fw-bold fs-6 text-dark" id="total-score-${s.id}" data-col-id="total" data-cell="total">
                                            ${s.total_score || 0}
                                        </td>
                                        <td class="text-center fw-semibold text-primary" id="total-decimal-${s.id}" data-col-id="decimal" data-cell="decimal">
                                            ${(s.total_decimal || 0).toFixed(1)}
                                        </td>
                                        <td class="text-center text-muted small" id="rang-decimal-${s.id}" data-col-id="rang_decimal" data-cell="rang_decimal">
                                            ${s.rang_decimal || '-'}
                                        </td>
                                    ` : ''}

                                    ${isDifferenzler ? `
                                        <td class="text-center" data-col-id="target" data-cell="target">
                                            <input type="number" inputmode="decimal" class="form-control form-control-sm text-center fw-bold" 
                                                   aria-label="${escapeHtml(name)}, Zielwert"
                                                   value="${s.target_score || ''}" placeholder="85"
                                                   ${!canEdit ? 'readonly disabled' : ''}
                                                   oninput="onScoreInputChange('${stich.id}', '${s.id}', 'target_score', this.value)">
                                        </td>
                                        <td class="text-center" data-col-id="total" data-cell="total">
                                            <input type="number" inputmode="decimal" class="form-control form-control-sm text-center fw-bold" 
                                                   aria-label="${escapeHtml(name)}, Ist-Punkte"
                                                   value="${s.total_score || ''}" placeholder="83"
                                                   ${!canEdit ? 'readonly disabled' : ''}
                                                   oninput="onScoreInputChange('${stich.id}', '${s.id}', 'total_score', this.value)">
                                        </td>
                                        <td class="text-center fw-bold text-danger fs-6" id="diff-score-${s.id}" data-col-id="diff" data-cell="diff">
                                            ${s.diff_score !== undefined && s.diff_score !== null ? s.diff_score : '-'}
                                        </td>
                                    ` : ''}

                                    ${isTiefschuss ? `
                                        <td class="text-center" data-col-id="total" data-cell="total">
                                            <input type="number" inputmode="decimal" class="form-control form-control-sm text-center fw-bold" 
                                                   aria-label="${escapeHtml(name)}, Punkte Total"
                                                   value="${s.total_score || ''}" placeholder="58"
                                                   ${!canEdit ? 'readonly disabled' : ''}
                                                   oninput="onScoreInputChange('${stich.id}', '${s.id}', 'total_score', this.value)">
                                        </td>
                                        <td class="text-center" data-col-id="tiefschuss" data-cell="tiefschuss">
                                            <input type="number" inputmode="numeric" class="form-control form-control-sm text-center fw-bold text-primary" 
                                                   aria-label="${escapeHtml(name)}, Bester Tiefschuss"
                                                   value="${s.tiefschuss || ''}" placeholder="982"
                                                   ${!canEdit ? 'readonly disabled' : ''}
                                                   oninput="onScoreInputChange('${stich.id}', '${s.id}', 'tiefschuss', this.value)">
                                        </td>
                                    ` : ''}

                                    ${!isEndstich && !isDifferenzler && !isTiefschuss ? `
                                        <td class="text-center" data-col-id="total" data-cell="total">
                                            <input type="number" inputmode="decimal" class="form-control form-control-sm text-center fw-bold fs-6" 
                                                   aria-label="${escapeHtml(name)}, Total Punkte"
                                                   value="${s.total_score || ''}" placeholder="0"
                                                   ${!canEdit ? 'readonly disabled' : ''}
                                                   oninput="onScoreInputChange('${stich.id}', '${s.id}', 'total_score', this.value)">
                                        </td>
                                    ` : ''}

                                    <td data-col-id="remark" data-cell="remark">
                                        <input type="text" class="form-control form-control-sm" 
                                               aria-label="${escapeHtml(name)}, Bemerkung"
                                               value="${escapeHtml(s.remark || '')}" placeholder="Optional..."
                                               ${!canEdit ? 'readonly disabled' : ''}
                                               oninput="onScoreInputChange('${stich.id}', '${s.id}', 'remark', this.value)">
                                    </td>

                                    ${canEdit ? `
                                        <td class="text-center" data-col-id="actions" data-cell="actions">
                                            <button type="button" class="btn btn-link text-danger opacity-75 hover-opacity-100 es-remove-btn p-1" 
                                                    aria-label="Schütze ${escapeHtml(name)} entfernen"
                                                    onclick="removeShooterFromStich('${stich.id}', '${s.id}')" title="Schütze entfernen">
                                                <i class="fas fa-trash-alt" aria-hidden="true"></i>
                                            </button>
                                        </td>
                                    ` : ''}
                                </tr>
                            `;
                        }).join('')}
                    </tbody>
                </table>
            </div>
        </div>
    `;
}

/**
 * Meister-Final Ansicht (Top 8 Ausscheidung nach Serien 1–8)
 */
function renderFinalEliminationView(stich, canEdit) {
    const state = window.EndschiessenState;
    const finalists = state.finalParticipants || [];

    return `
        <div class="card border-0 shadow-sm rounded-3 overflow-hidden">
            <div class="card-header bg-dark text-white p-3 d-flex justify-content-between align-items-center flex-wrap gap-2">
                <div>
                    <h5 class="mb-0 fw-bold"><i class="fas fa-trophy text-warning me-2"></i>Meister-Final (Top 8 Ausscheidung)</h5>
                    <small class="text-white-50">Die besten 8 Schützen des Endstichs kämpfen Schuss um Schuss um den Siegertitel.</small>
                </div>
                ${canEdit ? `
                    <button type="button" class="btn btn-sm btn-warning fw-bold" onclick="pullTop8FromEndstich()">
                        <i class="fas fa-sync-alt me-1"></i>Top 8 aus Endstich übernehmen
                    </button>
                ` : ''}
            </div>

            <div class="table-responsive es-table-wrap" tabindex="0" role="region" aria-label="Meister-Final Rangliste">
                <table class="table table-hover align-middle mb-0 exclude-responsive" id="endschiessen-final-table">
                    <thead class="table-light sticky-top small text-muted text-uppercase" style="z-index: 5;">
                        <tr>
                            <th data-col-id="rang" data-col-name="Rang" data-sort-key="rang" style="width: 60px;" class="text-center tk-sortable es-sticky-rank">Rang</th>
                            <th data-col-id="name" data-col-name="Schütze" data-sort-key="name" style="min-width: 180px;" class="tk-sortable es-sticky-name">Schütze</th>
                            <th data-col-id="s1" data-col-name="Serie 1" data-sort-key="s1" style="width: 80px;" class="text-center tk-sortable">Serie 1</th>
                            <th data-col-id="s2" data-col-name="Serie 2" data-sort-key="s2" style="width: 80px;" class="text-center tk-sortable">Serie 2</th>
                            <th data-col-id="s3" data-col-name="Serie 3" data-sort-key="s3" style="width: 80px;" class="text-center tk-sortable">Serie 3</th>
                            <th data-col-id="s4" data-col-name="Serie 4" data-sort-key="s4" style="width: 80px;" class="text-center tk-sortable">Serie 4</th>
                            <th data-col-id="s5" data-col-name="Serie 5" data-sort-key="s5" style="width: 80px;" class="text-center tk-sortable">Serie 5</th>
                            <th data-col-id="s6" data-col-name="Serie 6" data-sort-key="s6" style="width: 80px;" class="text-center tk-sortable">Serie 6</th>
                            <th data-col-id="s7" data-col-name="Serie 7" data-sort-key="s7" style="width: 80px;" class="text-center tk-sortable">Serie 7</th>
                            <th data-col-id="s8" data-col-name="Serie 8" data-sort-key="s8" style="width: 80px;" class="text-center tk-sortable">Serie 8</th>
                            <th data-col-id="total" data-col-name="Total" data-sort-key="total" style="width: 110px;" class="text-center fw-bold text-dark fs-6 tk-sortable">Total</th>
                            <th data-col-id="status" data-col-name="Status" style="min-width: 120px;" class="text-center">Status</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${finalists.length === 0 ? `
                            <tr>
                                <td colspan="12" class="text-center py-5 text-muted">
                                    <i class="fas fa-trophy fa-2x mb-2 text-warning opacity-50"></i>
                                    <p class="mb-2">Noch keine Finalisten geladen.</p>
                                    ${canEdit ? `
                                        <button type="button" class="btn btn-sm btn-warning fw-bold" onclick="pullTop8FromEndstich()">
                                            <i class="fas fa-magic me-1" aria-hidden="true"></i>Jetzt die Top 8 aus dem Endstich übernehmen
                                        </button>
                                    ` : ''}
                                </td>
                            </tr>
                        ` : finalists.map((f, idx) => {
                            const name = f.member ? `${f.member.last_name} ${f.member.first_name}` : 'Schütze ' + (idx + 1);
                            const rang = f.final_rang || (idx + 1);
                            const isWinner = rang === 1;
                            const isSilver = rang === 2;
                            const isBronze = rang === 3;
                            
                            let rowClass = '';
                            if (isWinner) rowClass = 'table-warning fw-bold';
                            else if (isSilver) rowClass = 'table-light fw-semibold';
                            else if (isBronze) rowClass = 'table-danger-subtle';

                            return `
                                <tr data-id="${f.id}" class="${rowClass}">
                                    <td class="text-center es-sticky-rank" data-col-id="rang" data-cell="rang">
                                        <span class="badge ${isWinner ? 'bg-warning text-dark' : (isSilver ? 'bg-secondary' : (isBronze ? 'bg-danger-subtle text-danger' : 'bg-light text-muted'))} rounded-pill px-2 py-1">
                                            ${rang}
                                        </span>
                                    </td>
                                    <td class="es-sticky-name" data-col-id="name" data-cell="name">
                                        <div class="fw-bold">${escapeHtml(name)}</div>
                                        <small class="text-muted" style="font-size: 0.72rem;">Start-Rang Endstich: ${f.start_rang}</small>
                                    </td>

                                    ${[1, 2, 3, 4, 5, 6, 7, 8].map(sNum => `
                                        <td class="text-center p-1" data-col-id="s${sNum}" data-cell="s${sNum}">
                                            <input type="number" inputmode="decimal" class="form-control form-control-sm text-center fw-semibold p-1 es-final-serie-input" 
                                                   aria-label="${escapeHtml(name)}, Serie ${sNum}"
                                                   data-field="s${sNum}"
                                                   value="${f['serie_' + sNum] || ''}" placeholder="-"
                                                   ${!canEdit ? 'readonly disabled' : ''}
                                                   oninput="onFinalSerieInputChange('${f.id}', 'serie_${sNum}', this.value)">
                                        </td>
                                    `).join('')}

                                    <td class="text-center fw-bold fs-6 text-dark" id="final-total-${f.id}" data-col-id="total" data-cell="total">
                                        ${f.total_score || 0}
                                    </td>

                                    <td class="text-center" data-col-id="status" data-cell="status">
                                        ${isWinner ? '<span class="badge bg-warning text-dark"><i class="fas fa-crown me-1"></i>Endschiessen-Meister</span>' : 
                                          isSilver ? '<span class="badge bg-secondary"><i class="fas fa-medal me-1"></i>2. Rang</span>' : 
                                          isBronze ? '<span class="badge bg-danger-subtle text-danger"><i class="fas fa-medal me-1"></i>3. Rang</span>' : 
                                          '<span class="badge bg-light text-muted">Finalist</span>'}
                                    </td>
                                </tr>
                            `;
                        }).join('')}
                    </tbody>
                </table>
            </div>
        </div>
    `;
}

/**
 * Punkteeingabe bei Standard-Stichen
 */
function onScoreInputChange(stichId, scoreId, field, value) {
    const state = window.EndschiessenState;
    const scores = state.scoresByStich[stichId] || [];
    const entry = scores.find(s => s.id === scoreId);
    if (!entry) return;

    entry[field] = value ? (field.includes('score') || field.includes('decimal') || field === 'tiefschuss' ? parseFloat(value) : value) : 0;

    // Totals sofort neu berechnen
    entry.total_score = (parseFloat(entry.passe_1_score) || 0) + (parseFloat(entry.passe_2_score) || 0);
    entry.total_decimal = (parseFloat(entry.passe_1_decimal) || 0) + (parseFloat(entry.passe_2_decimal) || 0);

    // DOM-Zellen für Sofort-Feedback aktualisieren
    const totalEl = document.getElementById(`total-score-${scoreId}`);
    if (totalEl) totalEl.innerText = entry.total_score;

    const decimalEl = document.getElementById(`total-decimal-${scoreId}`);
    if (decimalEl) decimalEl.innerText = entry.total_decimal.toFixed(1);

    // Differenzler Update
    if (field === 'target_score' || field === 'total_score') {
        const diffEl = document.getElementById(`diff-score-${scoreId}`);
        if (diffEl) {
            const diff = Math.abs((parseFloat(entry.total_score) || 0) - (parseFloat(entry.target_score) || 0));
            diffEl.innerText = diff;
        }
    }

    markEndschiessenUnsaved();
}
window.onScoreInputChange = onScoreInputChange;

/**
 * Punkteeingabe beim Meister-Final
 */
function onFinalSerieInputChange(finalId, field, value) {
    const state = window.EndschiessenState;
    const entry = state.finalParticipants.find(f => f.id === finalId);
    if (!entry) return;

    entry[field] = value ? parseFloat(value) : 0;
    state.finalParticipants = recalculateFinalRankings(state.finalParticipants);

    const totalEl = document.getElementById(`final-total-${finalId}`);
    if (totalEl) totalEl.innerText = entry.total_score;

    markEndschiessenUnsaved();
}
window.onFinalSerieInputChange = onFinalSerieInputChange;

/**
 * Zentrale Aktualisierung des Speichern-Buttons (SaveButtonKit)
 */
function updateEndschiessenSaveButton() {
    if (!window.SaveButtonKit) return;
    const canManage = typeof hasWriteAccess === 'function' ? hasWriteAccess('endschiessen') : true;
    const isArchived = Boolean(window.EndschiessenState.currentSeason?.is_archived);
    const hasUnlock = Boolean(window.EndschiessenState.activeUnlockWindow);
    const canEdit = canManage && (!isArchived || hasUnlock);
    const count = window.EndschiessenState.unsavedCount || (window.EndschiessenState.hasUnsavedChanges ? 1 : 0);
    window.SaveButtonKit.update('btn-save-endschiessen', {
        count: count,
        canWrite: canEdit,
        label: 'Speichern',
        savedLabel: 'Gespeichert'
    });
}
window.updateEndschiessenSaveButton = updateEndschiessenSaveButton;

/**
 * Markiert ungespeicherte Änderungen
 */
function markEndschiessenUnsaved() {
    window.EndschiessenState.hasUnsavedChanges = true;
    window.EndschiessenState.unsavedCount = (window.EndschiessenState.unsavedCount || 0) + 1;
    updateEndschiessenSaveButton();
}
window.markEndschiessenUnsaved = markEndschiessenUnsaved;

/**
 * Übernimmt die Top 8 aus dem Endstich in den Final
 */
async function pullTop8FromEndstich() {
    const state = window.EndschiessenState;
    const endstich = state.stiche.find(s => s.code === 'endstich');
    if (!endstich) {
        await UIConfirmKit.alert({ title: 'Hinweis', message: 'Endstich-Konfiguration nicht gefunden.', type: 'warning' });
        return;
    }

    const endstichScores = state.scoresByStich[endstich.id] || [];
    if (!endstichScores.length) {
        await UIConfirmKit.alert({ title: 'Keine Resultate', message: 'Im Endstich liegen noch keine Resultate vor.', type: 'info' });
        return;
    }

    // Top 8 filtern
    const top8 = endstichScores
        .filter(s => s.person_number)
        .slice(0, 8);

    if (!top8.length) {
        await UIConfirmKit.alert({ title: 'Keine Schützen', message: 'Es wurden keine lizenzierten Schützen im Endstich gefunden.', type: 'info' });
        return;
    }

    state.finalParticipants = top8.map((s, idx) => ({
        id: 'temp_final_' + Date.now() + '_' + idx,
        jahr: state.currentYear,
        person_number: s.person_number,
        member: s.member,
        start_rang: s.rang_total || (idx + 1),
        serie_1: 0,
        serie_2: 0,
        serie_3: 0,
        serie_4: 0,
        serie_5: 0,
        serie_6: 0,
        serie_7: 0,
        serie_8: 0,
        total_score: 0,
        final_rang: idx + 1
    }));

    markEndschiessenUnsaved();
    renderEndschiessenUI();
}
window.pullTop8FromEndstich = pullTop8FromEndstich;

/**
 * Alle lizenzierten KK-Mitglieder in den aktuellen Stich vorladen
 */
async function preloadAllKKMembers(stichId) {
    const state = window.EndschiessenState;
    const pool = state.kkMembersPool || [];
    if (!pool.length) {
        await UIConfirmKit.alert({ title: 'Keine Mitglieder', message: 'Es wurden keine lizenzierten Kleinkaliber-Mitglieder gefunden.', type: 'info' });
        return;
    }

    const existingScores = state.scoresByStich[stichId] || [];
    let addedCount = 0;

    for (const member of pool) {
        const exists = existingScores.some(s => s.person_number === member.person_number);
        if (!exists) {
            existingScores.push({
                id: 'temp_score_' + Date.now() + '_' + member.person_number,
                jahr: state.currentYear,
                stich_id: stichId,
                person_number: member.person_number,
                member: {
                    person_number: member.person_number,
                    first_name: member.first_name,
                    last_name: member.last_name,
                    birth_date: member.birth_year ? `${member.birth_year}-01-01` : null
                },
                passe_1_score: 0,
                passe_1_decimal: 0,
                passe_2_score: 0,
                passe_2_decimal: 0,
                total_score: 0,
                total_decimal: 0,
                rang_total: existingScores.length + 1
            });
            addedCount++;
        }
    }

    state.scoresByStich[stichId] = recalculateStichRankings(existingScores, 'standard_20');
    markEndschiessenUnsaved();
    renderEndschiessenUI();

    if (typeof showToast === 'function') {
        showToast(`${addedCount} lizenzierte KK-Schützen in den Stich geladen!`, "success");
    }
}
window.preloadAllKKMembers = preloadAllKKMembers;

/**
 * Schütze aus Stich entfernen
 */
async function removeShooterFromStich(stichId, scoreId) {
    const ok = await UIConfirmKit.confirm({
        title: 'Schütze entfernen',
        message: 'Möchtest du diesen Schützen wirklich aus dem Stich entfernen?',
        type: 'danger',
        confirmText: 'Entfernen',
        cancelText: 'Abbrechen'
    });
    if (!ok) return;

    const state = window.EndschiessenState;
    const scores = state.scoresByStich[stichId] || [];
    state.scoresByStich[stichId] = scores.filter(s => s.id !== scoreId);

    markEndschiessenUnsaved();
    renderEndschiessenUI();
}
window.removeShooterFromStich = removeShooterFromStich;

/**
 * Modal: Schütze hinzufügen
 */
function openAddShooterModal(stichId) {
    const state = window.EndschiessenState;
    const pool = state.kkMembersPool || [];

    let modal = document.getElementById('endschiessen-add-shooter-modal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'endschiessen-add-shooter-modal';
        modal.className = 'modal fade';
        modal.setAttribute('tabindex', '-1');
        modal.setAttribute('aria-labelledby', 'es-add-shooter-title');
        modal.setAttribute('aria-hidden', 'true');
        document.body.appendChild(modal);
    }

    modal.innerHTML = `
        <div class="modal-dialog modal-dialog-centered modal-dialog-scrollable">
            <div class="modal-content rounded-4 border-0 shadow-lg">
                <div class="modal-header bg-primary text-white py-3 px-3 px-md-4">
                    <h5 class="modal-title fw-bold" id="es-add-shooter-title"><i class="fas fa-user-plus me-2" aria-hidden="true"></i>Schütze hinzufügen</h5>
                    <button type="button" class="btn-close btn-close-white" data-bs-dismiss="modal" aria-label="Schliessen"></button>
                </div>
                <div class="modal-body p-3 p-md-4">
                    <ul class="nav nav-pills mb-3" id="addShooterTabs" role="tablist" aria-label="Schützentyp">
                        <li class="nav-item" role="presentation">
                            <button type="button" role="tab" aria-selected="true" class="nav-link active py-1 px-3" data-bs-toggle="pill" data-bs-target="#tab-kk-member">KK-Mitglied (Pool)</button>
                        </li>
                        <li class="nav-item" role="presentation">
                            <button type="button" role="tab" aria-selected="false" class="nav-link py-1 px-3" data-bs-toggle="pill" data-bs-target="#tab-guest-shooter">Gastschütze / Partner</button>
                        </li>
                    </ul>

                    <div class="tab-content">
                        <!-- TAB KK MITGLIED -->
                        <div class="tab-pane fade show active" id="tab-kk-member">
                            <label for="modal-select-member" class="form-label small fw-bold">Mitglied aus KK-Lizenzpool auswählen:</label>
                            <select id="modal-select-member" class="form-select mb-3">
                                <option value="">-- Schütze wählen --</option>
                                ${pool.map(m => `
                                    <option value="${m.person_number}">
                                        ${escapeHtml(m.last_name)} ${escapeHtml(m.first_name)} (Jg. ${m.birth_year}) ${m.is_junior ? '[U21]' : ''}
                                    </option>
                                `).join('')}
                            </select>
                            <button type="button" class="btn btn-primary w-100 fw-bold" onclick="confirmAddMemberToStich('${stichId}')">
                                Schütze hinzufügen
                            </button>
                        </div>

                        <!-- TAB GASTSCHÜTZE -->
                        <div class="tab-pane fade" id="tab-guest-shooter">
                            <label for="modal-guest-name" class="form-label small fw-bold">Name & Vorname des Gastschützen:</label>
                            <input type="text" id="modal-guest-name" class="form-control mb-3" placeholder="z. B. Hans Muster (Begleitung)">
                            <button type="button" class="btn btn-primary w-100 fw-bold" onclick="confirmAddGuestToStich('${stichId}')">
                                Gast hinzufügen
                            </button>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    `;

    const bsModal = bootstrap.Modal.getOrCreateInstance(modal);
    bsModal.show();
}
window.openAddShooterModal = openAddShooterModal;

function confirmAddMemberToStich(stichId) {
    const select = document.getElementById('modal-select-member');
    const pn = parseInt(select.value);
    if (!pn) return;

    const state = window.EndschiessenState;
    const member = state.kkMembersPool.find(m => m.person_number === pn);
    if (!member) return;

    const existingScores = state.scoresByStich[stichId] || [];
    existingScores.push({
        id: 'temp_score_' + Date.now() + '_' + pn,
        jahr: state.currentYear,
        stich_id: stichId,
        person_number: pn,
        member: {
            person_number: member.person_number,
            first_name: member.first_name,
            last_name: member.last_name,
            birth_date: member.birth_year ? `${member.birth_year}-01-01` : null
        },
        passe_1_score: 0,
        passe_1_decimal: 0,
        passe_2_score: 0,
        passe_2_decimal: 0,
        total_score: 0,
        total_decimal: 0,
        rang_total: existingScores.length + 1
    });

    state.scoresByStich[stichId] = recalculateStichRankings(existingScores, 'standard_20');
    markEndschiessenUnsaved();
    renderEndschiessenUI();

    const modalEl = document.getElementById('endschiessen-add-shooter-modal');
    if (modalEl) bootstrap.Modal.getInstance(modalEl)?.hide();

    if (typeof showToast === 'function') {
        showToast("Schütze hinzugefügt. Klicke oben auf «Speichern», um die Daten zu sichern.", "info");
    }
}
window.confirmAddMemberToStich = confirmAddMemberToStich;

function confirmAddGuestToStich(stichId) {
    const input = document.getElementById('modal-guest-name');
    const guestName = (input.value || '').trim();
    if (!guestName) return;

    const state = window.EndschiessenState;
    const existingScores = state.scoresByStich[stichId] || [];

    existingScores.push({
        id: 'temp_score_' + Date.now() + '_guest',
        jahr: state.currentYear,
        stich_id: stichId,
        guest_name: guestName,
        passe_1_score: 0,
        passe_1_decimal: 0,
        passe_2_score: 0,
        passe_2_decimal: 0,
        total_score: 0,
        total_decimal: 0,
        rang_total: existingScores.length + 1
    });

    state.scoresByStich[stichId] = recalculateStichRankings(existingScores, 'standard_20');
    markEndschiessenUnsaved();
    renderEndschiessenUI();

    const modalEl = document.getElementById('endschiessen-add-shooter-modal');
    if (modalEl) bootstrap.Modal.getInstance(modalEl)?.hide();

    if (typeof showToast === 'function') {
        showToast("Gastschütze hinzugefügt. Klicke oben auf «Speichern», um die Daten zu sichern.", "info");
    }
}
window.confirmAddGuestToStich = confirmAddGuestToStich;

/**
 * Filter für die Schützentabelle mit Treffer-Zähler (TableKit Standard)
 */
function filterEndschiessenTable(query) {
    const q = (query || '').toLowerCase().trim();
    const rows = document.querySelectorAll('#endschiessen-tbody tr[data-id]');
    let visibleCount = 0;
    rows.forEach(r => {
        const text = r.innerText.toLowerCase();
        const matches = !q || text.includes(q);
        r.style.display = matches ? '' : 'none';
        if (matches) visibleCount++;
    });
    const countBadge = document.getElementById('endschiessen-count-badge');
    if (countBadge) {
        countBadge.textContent = q ? `${visibleCount} von ${rows.length} Schützen` : `${rows.length} Schütze(n)`;
    }
}
window.filterEndschiessenTable = filterEndschiessenTable;

/**
 * Modal für die Übertragung in die Jahresmeisterschaft
 */
async function openEndschiessenJMSyncModal() {
    const state = window.EndschiessenState;
    const isArchived = Boolean(state.currentSeason?.is_archived);
    const endYear = Number(state.currentYear);
    const endstich = state.stiche.find(s => s.code === 'endstich');
    const scores = endstich ? (state.scoresByStich[endstich.id] || []) : [];

    let jmSeason = null;
    let jmLoadError = null;
    try {
        const client = getEndschiessenClient();
        const { data, error } = await client
            .from('jm_seasons')
            .select('jahr, season_year, is_archived')
            .eq('jahr', 'current')
            .maybeSingle();
        if (error) throw error;
        jmSeason = data;
    } catch (e) {
        jmLoadError = e.message || String(e);
    }

    const jmYear = jmSeason ? Number(jmSeason.season_year) : null;
    const yearMatches = Boolean(jmSeason && !jmSeason.is_archived && jmYear && jmYear === endYear);
    const isBlocked = isArchived || !yearMatches;

    let blockReasonHtml = '';
    if (isArchived) {
        blockReasonHtml = `<div class="alert alert-danger small mb-3"><i class="fas fa-lock me-2"></i><strong>Übertrag gesperrt:</strong> Das Endschiessen <strong>${escapeHtml(state.currentYear)}</strong> ist archiviert und darf nicht mehr in die aktive Jahresmeisterschaft übertragen werden.</div>`;
    } else if (jmLoadError) {
        blockReasonHtml = `<div class="alert alert-danger small mb-3"><i class="fas fa-exclamation-triangle me-2"></i><strong>Prüfung fehlgeschlagen:</strong> Die aktive Jahresmeisterschaft konnte nicht geladen werden (${escapeHtml(jmLoadError)}).</div>`;
    } else if (!jmSeason || jmSeason.is_archived) {
        blockReasonHtml = `<div class="alert alert-danger small mb-3"><i class="fas fa-exclamation-triangle me-2"></i><strong>Übertrag gesperrt:</strong> Es wurde keine aktive, nicht-archivierte Jahresmeisterschaft gefunden.</div>`;
    } else if (jmYear !== endYear) {
        blockReasonHtml = `<div class="alert alert-danger small mb-3"><i class="fas fa-ban me-2"></i><strong>Saison-Konflikt (Übertrag gesperrt):</strong> Du bist im Endschiessen <strong>${escapeHtml(state.currentYear)}</strong>, die aktive Jahresmeisterschaft steht aber auf <strong>${escapeHtml(jmYear || 'unbekannt')}</strong>. Ein Übertrag ist nur bei identischem Saisonjahr erlaubt.</div>`;
    }

    const unsavedWarnHtml = state.hasUnsavedChanges
        ? `<div class="alert alert-warning small mb-3"><i class="fas fa-save me-2"></i><strong>Hinweis:</strong> Du hast noch ungespeicherte Änderungen im Endschiessen. Speichere sie am besten zuerst, damit beide Module identisch sind.</div>`
        : '';

    const targetLabel = jmSeason
        ? `Jahresmeisterschaft ${escapeHtml(jmYear || '?')} (aktuell)`
        : 'Nicht verfügbar';

    let modal = document.getElementById('endschiessen-jm-sync-modal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'endschiessen-jm-sync-modal';
        modal.className = 'modal fade';
        modal.setAttribute('tabindex', '-1');
        modal.setAttribute('aria-labelledby', 'es-jm-sync-title');
        modal.setAttribute('aria-hidden', 'true');
        document.body.appendChild(modal);
    }

    modal.innerHTML = `
        <div class="modal-dialog modal-dialog-centered modal-dialog-scrollable" style="max-width: 520px;">
            <div class="modal-content rounded-4 border-0 shadow-lg">
                <div class="modal-header bg-primary text-white py-3 px-3 px-md-4">
                    <h5 class="modal-title fw-bold" id="es-jm-sync-title"><i class="fas fa-medal me-2" aria-hidden="true"></i>In Jahresmeisterschaft übertragen</h5>
                    <button type="button" class="btn-close btn-close-white" data-bs-dismiss="modal" aria-label="Schliessen"></button>
                </div>
                <div class="modal-body p-3 p-md-4">
                    ${blockReasonHtml}
                    ${unsavedWarnHtml}
                    <p class="text-muted small mb-3">
                        Möchtest du die Resultate des <strong>Endstichs (20 Schuss)</strong> für das Jahr <strong>${escapeHtml(state.currentYear)}</strong> direkt in die Spalte <em>«Endschiessen»</em> der aktiven Jahresmeisterschaft übertragen?
                    </p>
                    <div class="bg-light p-3 rounded-3 border mb-3">
                        <div class="d-flex justify-content-between mb-1">
                            <span class="small text-muted">Zielsaison:</span>
                            <span class="badge ${yearMatches && !isArchived ? 'bg-primary-subtle text-primary' : 'bg-danger-subtle text-danger'} fw-bold">${targetLabel}</span>
                        </div>
                        <div class="d-flex justify-content-between mb-1">
                            <span class="small text-muted">Zu übertragende Schützen:</span>
                            <span class="fw-bold text-dark">${scores.length} Schützen</span>
                        </div>
                        <div class="d-flex justify-content-between mb-1">
                            <span class="small text-muted">Bester Schütze:</span>
                            <span class="fw-bold text-primary">${scores[0]?.member ? escapeHtml(scores[0].member.last_name + ' ' + scores[0].member.first_name) : '-'} (${scores[0]?.total_score || 0} Pkt.)</span>
                        </div>
                        <div class="d-flex justify-content-between">
                            <span class="small text-muted">Abgleichs-Modus:</span>
                            <span class="text-muted small">Exakt nach Vorname & Nachname</span>
                        </div>
                    </div>
                    <div class="d-grid gap-2">
                        <button type="button" id="btn-execute-endschiessen-jm-sync" class="btn btn-primary fw-bold py-2.5 rounded-3" ${isBlocked ? 'disabled' : ''} onclick="executeJMSync()">
                            <i class="fas fa-check-circle me-1" aria-hidden="true"></i>Jetzt in Jahresmeisterschaft übertragen
                        </button>
                        <button type="button" class="btn btn-light py-2 text-muted" data-bs-dismiss="modal">Abbrechen</button>
                    </div>
                </div>
            </div>
        </div>
    `;

    const bsModal = bootstrap.Modal.getOrCreateInstance(modal);
    bsModal.show();
}
window.openEndschiessenJMSyncModal = openEndschiessenJMSyncModal;

async function executeJMSync() {
    const run = async () => {
        try {
            if (typeof showLoadingOverlay === 'function') showLoadingOverlay("Übertrage in Jahresmeisterschaft...");
            const res = await syncEndschiessenToJM();
            if (typeof showToast === 'function') {
                showToast(`Erfolgreich übertragen: ${res.updatedCount} Schützen in «${res.targetSeason}» (Spalte: ${res.columnTitle}) aktualisiert! ✓`, "success");
            }
            const modalEl = document.getElementById('endschiessen-jm-sync-modal');
            if (modalEl) bootstrap.Modal.getInstance(modalEl)?.hide();
        } catch (e) {
            await UIConfirmKit.alert({
                title: 'Fehler bei der Synchronisation',
                message: escapeHtml(e.message || String(e)),
                type: 'danger'
            });
        } finally {
            if (typeof hideLoadingOverlay === 'function') hideLoadingOverlay();
        }
    };

    if (window.UIButtonKit && typeof window.UIButtonKit.withLoading === 'function') {
        await window.UIButtonKit.withLoading('#btn-execute-endschiessen-jm-sync', run);
    } else {
        await run();
    }
}
window.executeJMSync = executeJMSync;

/**
 * Initialisiert TableKit Spaltensortierung und Resizing für das Endschiessen
 */
function initEndschiessenTableKit() {
    if (!window.TableKit) return;

    // 1. Haupttabelle (Endstich, Gaben, Differenzler etc.)
    const mainTable = document.getElementById('endschiessen-main-table');
    if (mainTable && typeof window.TableKit.initTable === 'function') {
        window.TableKit.initTable(mainTable, {
            id: 'endschiessen_main',
            storageKeyWidths: 'endschiessen_main_table_widths',
            reorderable: false,
            resizable: {
                minWidth: 50,
                columns: {
                    rang: { minWidth: 55, defaultWidth: 60, resizable: false },
                    actions: { minWidth: 40, defaultWidth: 50, resizable: false }
                }
            },
            sortable: {
                getValue: (row, key) => {
                    const cell = row.querySelector(`[data-cell="${key}"], [data-col-id="${key}"]`);
                    if (!cell) return '';
                    if (key === 'rang' || key === 'rang_decimal') {
                        const badge = cell.querySelector('.badge') || cell;
                        const num = parseInt(badge.textContent.trim(), 10);
                        return isNaN(num) ? 9999 : num;
                    }
                    if (key === 'total' || key === 'decimal' || key === 'diff' || key === 'tiefschuss') {
                        const num = parseFloat(cell.textContent.trim());
                        return isNaN(num) ? 0 : num;
                    }
                    return cell.textContent.trim();
                }
            }
        });
    }

    // 2. Meister-Final Tabelle
    const finalTable = document.getElementById('endschiessen-final-table');
    if (finalTable && typeof window.TableKit.initTable === 'function') {
        window.TableKit.initTable(finalTable, {
            id: 'endschiessen_final',
            storageKeyWidths: 'endschiessen_final_table_widths',
            reorderable: false,
            resizable: {
                minWidth: 50,
                columns: {
                    rang: { minWidth: 55, defaultWidth: 60, resizable: false }
                }
            },
            sortable: {
                getValue: (row, key) => {
                    const cell = row.querySelector(`[data-cell="${key}"], [data-col-id="${key}"]`);
                    if (!cell) return '';
                    if (key === 'rang') {
                        const badge = cell.querySelector('.badge') || cell;
                        const num = parseInt(badge.textContent.trim(), 10);
                        return isNaN(num) ? 9999 : num;
                    }
                    if (key === 'total') {
                        const num = parseFloat(cell.textContent.trim());
                        return isNaN(num) ? 0 : num;
                    }
                    if (/^s[1-8]$/.test(key)) {
                        const inp = cell.querySelector('input');
                        const val = parseFloat(inp ? inp.value : cell.textContent.trim());
                        return isNaN(val) ? 0 : val;
                    }
                    return cell.textContent.trim();
                }
            }
        });
    }
}
window.initEndschiessenTableKit = initEndschiessenTableKit;

/**
 * Veröffentlichungs-Status toggeln
 */
async function toggleEndschiessenPublish(isPub) {
    const label = document.getElementById('endschiessen-pub-label');
    const sw = document.getElementById('endschiessen-pub-switch');
    const rollback = () => {
        if (sw) sw.checked = !isPub;
        if (label) {
            label.innerHTML = !isPub ? '<span class="text-success">● Öffentlich</span>' : '<span class="text-muted">○ Intern</span>';
        }
    };

    const isArchived = Boolean(window.EndschiessenState.currentSeason?.is_archived);
    const hasUnlock = Boolean(window.EndschiessenState.activeUnlockWindow);
    if (isArchived && !hasUnlock) {
        rollback();
        await UIConfirmKit.alert({
            title: 'Archiviert & schreibgeschützt',
            message: 'Diese Endschiessen-Saison ist archiviert. Den Veröffentlichungsstatus kannst du nur in einem aktiven Admin-Korrekturfenster ändern.',
            type: 'warning'
        });
        return;
    }

    if (label) {
        label.innerHTML = isPub ? '<span class="text-success">● Öffentlich</span>' : '<span class="text-muted">○ Intern</span>';
    }

    try {
        const client = getEndschiessenClient();
        const year = window.EndschiessenState.currentYear;
        const { error } = await client
            .from('endschiessen_seasons')
            .update({ is_published: isPub, updated_at: new Date().toISOString() })
            .eq('jahr', year);

        if (error) throw error;

        if (window.EndschiessenState.currentSeason) {
            window.EndschiessenState.currentSeason.is_published = isPub;
        }
        const seasonItem = (window.EndschiessenState.seasons || []).find(s => s.jahr === year);
        if (seasonItem) {
            seasonItem.is_published = isPub;
        }

        if (typeof showToast === 'function') {
            showToast(isPub ? "Rangliste öffentlich freigegeben!" : "Rangliste wieder auf intern gesetzt.", "info");
        }
    } catch (e) {
        rollback();
        await UIConfirmKit.alert({
            title: 'Fehler bei der Freigabe',
            message: `Fehler beim Umschalten der Freigabe: ${escapeHtml(e.message || String(e))}`,
            type: 'danger'
        });
    }
}
window.toggleEndschiessenPublish = toggleEndschiessenPublish;

/**
 * Schützenstuben-Beamer / Live-Screen
 */
function openEndschiessenLiveScreen() {
    const year = window.EndschiessenState.currentYear;
    window.open(`live-endschiessen.html?jahr=${year}`, '_blank', 'noopener,noreferrer');
}
window.openEndschiessenLiveScreen = openEndschiessenLiveScreen;

/**
 * Drucken der Rangliste
 */
function printEndschiessenRangliste() {
    window.print();
}
window.printEndschiessenRangliste = printEndschiessenRangliste;

/**
 * Tastatur-Navigation (Pfeil runter / Pfeil hoch / Tab) für schnelle Schützenblatt-Erfassung
 */
function setupEndschiessenTableNavigation() {
    const inputs = document.querySelectorAll('.score-input');
    inputs.forEach((input, index) => {
        input.addEventListener('keydown', (e) => {
            if (e.isComposing) return;
            if (e.key === 'ArrowDown') {
                e.preventDefault();
                // 2 inputs weiter runter springen (gleiche Spalte in der nächsten Zeile)
                const next = inputs[index + 2];
                if (next) next.focus();
            } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                const prev = inputs[index - 2];
                if (prev) prev.focus();
            }
        });
    });
}
