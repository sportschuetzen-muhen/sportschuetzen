// === SUB-MODUL: UMFRAGEN & ANMELDUNGEN - UI ===

function ensureUmfragenStylesOnce() {
  if (document.getElementById('umfragen-responsive-styles')) return;
  const style = document.createElement('style');
  style.id = 'umfragen-responsive-styles';
  style.textContent = `
    /* Scoped Container-Kontext für das Modul Anlässe & Umfragen */
    #view-umfragen #umfragen-container {
      container-type: inline-size;
      container-name: umfragen-workspace;
    }

    /* Dynamische Scroll-Höhen statt starrer Pixelwerte */
    #view-umfragen .umf-scroll-500 {
      max-height: min(500px, 60dvh);
    }
    #view-umfragen .umf-scroll-450 {
      max-height: min(450px, 55dvh);
      overflow-y: auto;
    }

    /* Tastaturbedienbare Sortier-Buttons in den Historie-Tabellen */
    #view-umfragen .umf-sort-btn {
      appearance: none;
      background: transparent;
      border: 0;
      color: inherit;
      font: inherit;
      font-weight: 600;
      padding: 4px 2px;
      min-height: 28px;
      width: 100%;
      display: inline-flex;
      align-items: center;
      justify-content: flex-start;
      gap: 4px;
      cursor: pointer;
      text-align: left;
    }
    #view-umfragen th.text-center .umf-sort-btn {
      justify-content: center;
      text-align: center;
    }
    #view-umfragen .umf-sort-btn:focus-visible,
    #view-umfragen [role="region"][tabindex="0"]:focus-visible,
    #view-umfragen .umf-drag-handle:focus-visible {
      outline: 2px solid #0d6efd;
      outline-offset: 2px;
      border-radius: 4px;
    }

    /* Desktop-Filterbreiten (bleiben >= 1200px wie bisher) */
    #view-umfragen .umf-hist-select {
      width: auto;
      max-width: 250px;
    }
    #view-umfragen .umf-hist-search {
      width: 180px;
    }
    #view-umfragen .umf-pk-search {
      width: 200px;
    }

    /* WCAG 2.2 AA (SC 2.5.8): Mindestzielgrösse >= 24px (praktisch 28px) */
    #view-umfragen .btn-xs,
    #view-umfragen .umf-icon-btn {
      min-height: 28px;
      min-width: 28px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
    }

    /* Dedizierter Drag-Griff für Gruppenschiessen (kein Scroll-Blocker auf Zeile) */
    #view-umfragen .umf-drag-handle {
      cursor: grab;
      touch-action: none;
      -webkit-user-select: none;
      user-select: none;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-width: 24px;
      min-height: 24px;
      padding: 2px 4px;
      margin-right: 4px;
      border-radius: 4px;
      vertical-align: middle;
    }
    #view-umfragen .umf-drag-handle:active {
      cursor: grabbing;
    }

    /* Desktop (>= 1200px & fine pointer): ↑/↓ Move-Buttons visuell unauffällig bis Tastaturfokus */
    #view-umfragen .umf-group-move-controls {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip-path: inset(50%);
      white-space: nowrap;
      opacity: 0;
    }
    #view-umfragen .umf-group-move-controls:focus-within {
      position: static;
      width: auto;
      height: auto;
      overflow: visible;
      clip-path: none;
      opacity: 1;
      display: inline-flex;
      align-items: center;
      gap: 4px;
      vertical-align: middle;
    }

    /* Hover-Feedback ausschliesslich auf Geräten mit echtem Hover */
    @media (hover: hover) and (pointer: fine) {
      #view-umfragen .umf-sort-btn:hover {
        color: #0d6efd;
      }
      #view-umfragen .umf-drag-handle:hover {
        background-color: rgba(13, 110, 253, 0.08);
      }
    }

    /* Tab-Leiste & Mobile/Tablet-Reflow (fixes #umfragenTab vs. #umfragen-tabs) */
    @media (max-width: 1199.98px) {
      #view-umfragen #umfragen-tabs {
        display: flex;
        flex-wrap: nowrap;
        overflow-x: auto;
        overflow-y: hidden;
        scrollbar-width: none;
        scroll-snap-type: x proximity;
        gap: 4px;
        border-bottom: 1px solid #dee2e6;
        padding-bottom: 2px;
      }
      #view-umfragen #umfragen-tabs::-webkit-scrollbar {
        display: none;
      }
      #view-umfragen #umfragen-tabs .nav-item {
        flex: 0 0 auto;
        scroll-snap-align: start;
      }
      #view-umfragen #umfragen-tabs .nav-link {
        white-space: nowrap;
      }
      #view-umfragen .umf-toolbar-wrap,
      #view-umfragen .umf-filter-controls {
        flex-wrap: wrap;
        width: 100%;
      }
      #view-umfragen .umf-hist-select,
      #view-umfragen .umf-hist-search,
      #view-umfragen .umf-pk-search,
      #view-umfragen #umfragen-search-input {
        flex: 1 1 180px;
        width: 100%;
        max-width: 100%;
      }
      #view-umfragen #umfragen-status-pills {
        display: flex;
        flex-wrap: wrap;
        gap: 4px;
        max-width: 100%;
      }
      #view-umfragen .umf-group-move-controls {
        position: static;
        width: auto;
        height: auto;
        overflow: visible;
        clip-path: none;
        opacity: 1;
        display: inline-flex;
        align-items: center;
        gap: 4px;
        vertical-align: middle;
      }
    }

    @container umfragen-workspace (inline-size < 840px) {
      #view-umfragen #umfragen-tabs {
        display: flex;
        flex-wrap: nowrap;
        overflow-x: auto;
        overflow-y: hidden;
        scrollbar-width: none;
        scroll-snap-type: x proximity;
        gap: 4px;
        border-bottom: 1px solid #dee2e6;
        padding-bottom: 2px;
      }
      #view-umfragen #umfragen-tabs::-webkit-scrollbar {
        display: none;
      }
      #view-umfragen #umfragen-tabs .nav-item {
        flex: 0 0 auto;
        scroll-snap-align: start;
      }
      #view-umfragen #umfragen-tabs .nav-link {
        white-space: nowrap;
      }
      #view-umfragen .umf-filter-controls {
        flex-wrap: wrap;
        width: 100%;
      }
      #view-umfragen .umf-hist-select,
      #view-umfragen .umf-hist-search,
      #view-umfragen .umf-pk-search {
        flex: 1 1 160px;
        width: 100%;
        max-width: 100%;
      }
      #view-umfragen .umf-group-move-controls {
        position: static;
        width: auto;
        height: auto;
        overflow: visible;
        clip-path: none;
        opacity: 1;
        display: inline-flex;
        align-items: center;
        gap: 4px;
      }
    }

    /* Projekt-Touch-Standard (44×44 px & 16 px Auto-Zoom-Schutz unter pointer: coarse) */
    @media (pointer: coarse) {
      #view-umfragen :is(input:not([type="checkbox"]):not([type="radio"]), select, textarea),
      #gv-manual-rsvp-modal :is(input:not([type="checkbox"]):not([type="radio"]), select, textarea) {
        font-size: max(16px, 1rem) !important;
        min-height: 44px;
      }
      #view-umfragen :is(.nav-link, .tk-pill-btn, button, .btn, a.btn, .umf-sort-btn),
      #gv-manual-rsvp-modal :is(button, .btn, .btn-close, label.btn) {
        min-height: 44px;
        min-width: 44px;
      }
      #view-umfragen .umf-drag-handle {
        min-width: 44px;
        min-height: 44px;
      }
      #view-umfragen .event-mobile-card .form-check {
        display: inline-flex;
        align-items: center;
        min-height: 44px;
        gap: 6px;
      }
      #view-umfragen .event-mobile-card .form-check-label {
        min-height: 44px;
        display: inline-flex;
        align-items: center;
      }
      #view-umfragen .umf-group-move-controls {
        position: static;
        width: auto;
        height: auto;
        overflow: visible;
        clip-path: none;
        opacity: 1;
        display: inline-flex;
        align-items: center;
        gap: 4px;
      }
    }

    /* Modal #gv-manual-rsvp-modal: dvh + Safe Area + schmale Viewports */
    #gv-manual-rsvp-modal .modal-dialog {
      max-height: calc(100dvh - 1rem);
    }
    #gv-manual-rsvp-modal .modal-content {
      max-height: calc(100dvh - 1rem);
    }
    #gv-manual-rsvp-modal .modal-footer {
      flex-wrap: wrap;
      gap: 0.5rem;
      padding-bottom: max(0.5rem, env(safe-area-inset-bottom, 0px));
    }
    @media (max-width: 575.98px) {
      #gv-manual-rsvp-modal .umf-rsvp-status-group {
        display: flex;
        flex-direction: column;
        width: 100%;
        gap: 6px;
      }
      #gv-manual-rsvp-modal .umf-rsvp-status-group > .btn {
        border-radius: 0.375rem !important;
        margin-left: 0 !important;
      }
    }
  `;
  document.head.appendChild(style);
}
window.ensureUmfragenStylesOnce = ensureUmfragenStylesOnce;

function renderUmfragenUI(container) {
  if (!container) return;
  ensureUmfragenStylesOnce();
  const canWrite = typeof hasWriteAccess === 'function' ? hasWriteAccess('umfragen') : true;
  
  // Haupt-Layout mit Tabs
  container.innerHTML = `
    <ul class="nav nav-tabs mb-3" id="umfragen-tabs" role="tablist" aria-label="Umfragen-Bereiche">
        <li class="nav-item" role="presentation"><a class="nav-link active" id="tab-btn-umfragen-events" data-bs-toggle="tab" href="#tab-umfragen-events" role="tab" aria-controls="tab-umfragen-events" aria-selected="true">🗓️ Events verwalten</a></li>
        <li class="nav-item" role="presentation"><a class="nav-link" id="tab-btn-umfragen-teilnehmer" data-bs-toggle="tab" href="#tab-umfragen-teilnehmer" role="tab" aria-controls="tab-umfragen-teilnehmer" aria-selected="false" onclick="loadParticipantsIfEventSelected()">👥 Vereinsanlässe Auswertung</a></li>
        <li class="nav-item" role="presentation"><a class="nav-link" id="tab-btn-umfragen-gruppen" data-bs-toggle="tab" href="#tab-umfragen-gruppen" role="tab" aria-controls="tab-umfragen-gruppen" aria-selected="false" onclick="loadGroupsIfEventSelected()">🎯 Gruppenschiessen Anmeldung</a></li>
        <li class="nav-item" role="presentation"><a class="nav-link" id="tab-btn-umfragen-historie" data-bs-toggle="tab" href="#tab-umfragen-historie" role="tab" aria-controls="tab-umfragen-historie" aria-selected="false" onclick="loadUmfragenHistorie()">📜 Rückmeldungen & Status komplett</a></li>
        <li class="nav-item" role="presentation"><a class="nav-link" id="tab-btn-umfragen-personenkreise" data-bs-toggle="tab" href="#tab-umfragen-personenkreise" role="tab" aria-controls="tab-umfragen-personenkreise" aria-selected="false" onclick="loadUmfragenPersonenkreise()">👥 Einladungskreise</a></li>
        <li class="nav-item" role="presentation"><a class="nav-link" id="tab-btn-umfragen-controlling" data-bs-toggle="tab" href="#tab-umfragen-controlling" role="tab" aria-controls="tab-umfragen-controlling" aria-selected="false">🏛️ GV-Schaltzentrale</a></li>
    </ul>

    <div class="tab-content">
        <!-- TAB 1: EVENTS VERWALTEN -->
        <div class="tab-pane fade show active" id="tab-umfragen-events" role="tabpanel" aria-labelledby="tab-btn-umfragen-events">
            <!-- Hinweis für Generalversammlung -->
            <div class="alert alert-light border py-2.5 px-3 small rounded-3 mb-2 text-muted d-flex align-items-center justify-content-between flex-wrap gap-2 shadow-xs">
                <div class="d-flex align-items-center gap-2">
                    <i class="fas fa-landmark text-primary" aria-hidden="true"></i>
                    <span><strong>Tipp für die Generalversammlung:</strong> Damit Anmeldungen und Menüwünsche automatisch mit der GV-Schaltzentrale und der Mitglieder-App verknüpft werden, muss der Titel das Wort <strong>«Generalversammlung»</strong> enthalten (Gross-/Kleinschreibung egal).</span>
                </div>
                <button type="button" class="btn btn-xs btn-outline-primary py-1 px-2.5 rounded-2" onclick="navTo('gv-dossier')">
                    <i class="fas fa-external-link-alt me-1" aria-hidden="true"></i> Zur GV-Schaltzentrale
                </button>
            </div>

            <div class="d-flex justify-content-between align-items-center mb-2 flex-wrap gap-2 umf-toolbar-wrap">
                <div class="d-flex align-items-center gap-2 flex-wrap">
                    ${canWrite ? `
                    <button type="button" class="btn btn-sm btn-success write-protected" onclick="addUmfrageEvent()">+ Neuer Event</button>
                    <button type="button" id="btn-save-umfragen" class="btn btn-sm btn-outline-secondary write-protected" disabled onclick="saveUmfragenData()">💾 Gespeichert</button>
                    ` : ''}
                    <div class="vr mx-1 d-none d-md-block"></div>
                    <!-- TableKit Filter-Pills -->
                    <div class="tk-filter-pills" id="umfragen-status-pills" role="group" aria-label="Events filtern nach Typ">
                        <button type="button" class="tk-pill-btn active" data-filter="all">Alle</button>
                        <button type="button" class="tk-pill-btn" data-filter="aktiv">Nur Aktive</button>
                        <button type="button" class="tk-pill-btn" data-filter="schiessen">Gruppenschiessen 🎯</button>
                        <button type="button" class="tk-pill-btn" data-filter="gv">Generalversammlung 🏛️</button>
                    </div>
                </div>
                <div class="d-flex align-items-center gap-2 flex-wrap umf-filter-controls">
                    <!-- Live-Suche -->
                    <div class="position-relative" style="min-width: 190px; flex: 1 1 190px;">
                        <input type="text" id="umfragen-search-input" class="form-control form-control-sm ps-4" placeholder="Events filtern..." aria-label="Events filtern">
                        <i class="fas fa-search position-absolute text-muted" style="left: 10px; top: 50%; transform: translateY(-50%); font-size: 0.8rem;" aria-hidden="true"></i>
                    </div>
                    <!-- Spalten-Ausblender (TableKit Standard) -->
                    <div id="umfragenColToggleContainer" class="d-inline-block"></div>
                    <!-- Excel-Export (TableKit Standard) -->
                    <button type="button" class="btn btn-sm btn-outline-success py-1 fw-bold" onclick="if(window.UIExportKit)UIExportKit.exportTableToExcel('#umfragen-events-table', 'Events_Umfragen.xlsx')" title="Tabelle als Excel exportieren">
                        <i class="fas fa-file-excel me-1" aria-hidden="true"></i>Excel
                    </button>
                </div>
            </div>
            <!-- Mobile Ansicht: Touch-optimierte Karten -->
            <div id="umfragen-events-cards" class="d-md-none"></div>

            <!-- Desktop & Tablet Ansicht: 13-Spalten-Tabelle mit TableKit-Standard -->
            <div class="table-responsive bg-white border rounded d-none d-md-block" tabindex="0" role="region" aria-label="Events-Verwaltungstabelle">
                <table id="umfragen-events-table" class="table table-sm table-hover mb-0 exclude-responsive" style="min-width: 1080px;">
                    <thead class="table-light">
                        <tr>
                            <th scope="col" data-col-id="id" data-col-name="ID" class="tk-sortable" style="width: 110px;">ID</th>
                            <th scope="col" data-col-id="title" data-col-name="Titel" class="tk-sortable">Titel</th>
                            <th scope="col" data-col-id="datum" data-col-name="Datum" class="tk-sortable" style="width: 140px;">Datum</th>
                            <th scope="col" data-col-id="gruppe" data-col-name="Personenkreis" class="tk-sortable" style="width: 115px;">Personenkreis</th>
                            <th scope="col" data-col-id="schiessanlass" data-col-name="Ext. Gruppenschiessen" class="text-center tk-sortable" style="width: 115px;" title="Auswärtiges Gruppenschiessen mit Terminauswahl (Poll) & 5er-Teams. Begleitung, Essen und Abmeldegrund entfallen hier.">Ext. Gruppen-<br>schiessen 🎯</th>
                            <th scope="col" data-col-id="aktiv" data-col-name="Aktiv" class="text-center tk-sortable" style="width: 70px;">Aktiv</th>
                            <th scope="col" data-col-id="showparticipants" data-col-name="Teilnehmer sichtbar" class="text-center tk-sortable" style="width: 90px;">Teilnehmer<br>sichtbar</th>
                            <th scope="col" data-col-id="frage_begleitung" data-col-name="Frage: Begleitung" class="text-center tk-sortable" style="width: 85px;">Frage:<br>Begleitung</th>
                            <th scope="col" data-col-id="frage_essen" data-col-name="Frage: Essen" class="text-center tk-sortable" style="width: 75px;">Frage:<br>Essen</th>
                            <th scope="col" data-col-id="frage_grund" data-col-name="Frage: Abmeldegrund" class="text-center tk-sortable" style="width: 105px;">Frage:<br>Abmeldegrund 💬</th>
                            <th scope="col" data-col-id="questions" data-col-name="Zusatzfragen" class="text-center" style="width: 110px;">Zusatzfragen 📝</th>
                            <th scope="col" data-col-id="dokument" data-col-name="Dokument / Link" style="min-width: 175px;">Dokument / Link 📄</th>
                            <th scope="col" data-col-id="aktionen" data-col-name="Aktionen" data-col-toggle="false" class="text-center" style="width: 50px;"></th>
                        </tr>
                    </thead>
                    <tbody id="umfragen-events-body"></tbody>
                </table>
                <datalist id="umfragen-gruppe-list"></datalist>
            </div>
        </div>

        <!-- TAB 2: TEILNEHMER AUSWERTUNG -->
        <div class="tab-pane fade" id="tab-umfragen-teilnehmer" role="tabpanel" aria-labelledby="tab-btn-umfragen-teilnehmer">
            <div class="row g-3">
                <div class="col-md-5">
                    <div class="card shadow-sm border-0 p-3">
                        <label class="form-label fw-bold" for="umfragen-event-selector">Event auswählen</label>
                        <select class="form-select" id="umfragen-event-selector" onchange="selectEventForParticipants(this.value)">
                            <option value="">-- Bitte wählen --</option>
                            ${(umfragenState || []).filter(e => !isTrue(e.schiessanlass)).map(e => `<option value="${escapeHtml(e.id)}">${escapeHtml(e.title || 'Ohne Titel')} (${formatSwissDateWithWeekday(e.datum)})</option>`).join('')}
                        </select>
                    </div>
                </div>
                <div class="col-md-7">
                    <div class="card shadow-sm border-0 p-3 h-100">
                        <div class="d-flex justify-content-between align-items-center mb-2 flex-wrap gap-2">
                             <h5 class="card-title mb-0">Angemeldete Teilnehmer ("Ja")</h5>
                             <div class="d-flex flex-wrap gap-2">
                                  <button type="button" class="btn btn-sm btn-outline-secondary" id="btn-umfragen-ics" onclick="downloadSelectedEventICS()" disabled title="Kalendereintrag (.ics) mit 1 Tag & 1 Std. Erinnerung">
                                      📅 Kalendereintrag (.ics)
                                  </button>
                                  <button type="button" class="btn btn-sm btn-primary" id="btn-umfragen-mail" onclick="generateMailForParticipants()" disabled>
                                      📧 Mail an Teilnehmer
                                  </button>
                             </div>
                        </div>
                        <div id="umfragen-teilnehmer-list" class="small mt-2">
                            <div class="text-muted">Bitte wähle links einen Event aus.</div>
                        </div>
                    </div>
                </div>
            </div>
        </div>

        <!-- TAB 3: GRUPPEN AUTOMATISIERUNG -->
        <div class="tab-pane fade" id="tab-umfragen-gruppen" role="tabpanel" aria-labelledby="tab-btn-umfragen-gruppen">
            <div class="row g-3">
                <div class="col-md-4">
                    <div class="card shadow-sm border-0 p-3">
                        <label class="form-label fw-bold" for="umfragen-gruppen-event-selector">Gruppenschiessen wählen</label>
                        <select class="form-select" id="umfragen-gruppen-event-selector" onchange="selectEventForGroups(this.value)">
                            <option value="">-- Bitte wählen --</option>
                            ${(umfragenState || []).filter(e => isTrue(e.schiessanlass)).map(e => `<option value="${escapeHtml(e.id)}">${escapeHtml(e.title)} (${formatSwissDateWithWeekday(e.datum)})</option>`).join('')}
                        </select>
                        <div class="mt-3 small text-muted">
                            <i class="fas fa-info-circle" aria-hidden="true"></i> Nur Events, die als 🎯 <b>Ext. Gruppenschiessen</b> markiert sind, erscheinen hier.
                        </div>
                    </div>
                </div>
                <div class="col-md-8">
                    <div class="card shadow-sm border-0 p-3">
                        <div class="d-flex justify-content-between align-items-center mb-3 flex-wrap gap-2">
                            <h5 class="card-title mb-0">Gruppen-Vorschlag (5er Teams)</h5>
                            <button type="button" class="btn btn-sm btn-primary" id="btn-generate-group-mail" onclick="generateGroupMail()" disabled>
                                📧 Gruppen-Anmeldung Mail
                            </button>
                        </div>
                        <div id="umfragen-gruppen-container" class="small">
                            <div class="text-muted">Wähle einen Schiessanlass aus, um die Gruppenbildung zu sehen.</div>
                        </div>
                    </div>
                </div>
            </div>
        </div>

        <!-- TAB 5: HISTORIE & TRACKING -->
        <div class="tab-pane fade" id="tab-umfragen-historie" role="tabpanel" aria-labelledby="tab-btn-umfragen-historie">
            <div class="row g-3">
                <div class="col-md-12">
                    <div class="card shadow-sm border-0 p-3">
                        <div class="d-flex flex-wrap gap-2 justify-content-between align-items-center mb-3">
                            <h5 class="card-title mb-0">📜 Aktivitäts-Log & Gelesen-Tracking</h5>
                            <div class="d-flex gap-2 align-items-center umf-filter-controls">
                                <label class="form-label mb-0 small fw-bold" for="hist-event-filter">Event:</label>
                                <select class="form-select form-select-sm umf-hist-select" id="hist-event-filter" onchange="filterHistorieData()">
                                    <option value="">-- Alle Events --</option>
                                </select>
                                <input type="text" class="form-control form-control-sm umf-hist-search" id="hist-search-input" oninput="filterHistorieData()" placeholder="🔍 Mitglied suchen..." aria-label="Mitglied in Historie suchen">
                                <button type="button" class="btn btn-sm btn-outline-secondary" onclick="loadUmfragenHistorie(true)">
                                    🔄 Aktualisieren
                                </button>
                            </div>
                        </div>
                        <ul class="nav nav-pills mb-3" id="pills-tab" role="tablist">
                            <li class="nav-item" role="presentation">
                                <button class="nav-link active btn-sm" id="pills-rsvp-tab" data-bs-toggle="pill" data-bs-target="#pills-rsvp" type="button" role="tab" aria-controls="pills-rsvp" aria-selected="true">💬 An-/Abmeldungen</button>
                            </li>
                            <li class="nav-item" role="presentation">
                                <button class="nav-link btn-sm" id="pills-views-tab" data-bs-toggle="pill" data-bs-target="#pills-views" type="button" role="tab" aria-controls="pills-views" aria-selected="false">👁️ Gelesen-Tracking</button>
                            </li>
                        </ul>
                        <div class="tab-content" id="pills-tabContent">
                            <div class="tab-pane fade show active" id="pills-rsvp" role="tabpanel" aria-labelledby="pills-rsvp-tab">
                                <div class="table-responsive umf-scroll-500" tabindex="0" role="region" aria-label="Historie der An- und Abmeldungen">
                                    <table id="umfragen-hist-rsvp-table" class="table table-sm table-striped align-middle mb-0 exclude-responsive" style="min-width: 680px;">
                                        <thead class="table-light">
                                            <tr>
                                                <th scope="col" aria-sort="descending"><button type="button" class="umf-sort-btn" data-sort-col="timestamp" onclick="sortHistorieTable('rsvp', 'timestamp')"><span>Zeitpunkt</span><span aria-hidden="true">⇅</span></button></th>
                                                <th scope="col"><button type="button" class="umf-sort-btn" data-sort-col="name" onclick="sortHistorieTable('rsvp', 'name')"><span>Mitglied</span><span aria-hidden="true">⇅</span></button></th>
                                                <th scope="col"><button type="button" class="umf-sort-btn" data-sort-col="event" onclick="sortHistorieTable('rsvp', 'event')"><span>Event</span><span aria-hidden="true">⇅</span></button></th>
                                                <th scope="col" class="text-center"><button type="button" class="umf-sort-btn" data-sort-col="status" onclick="sortHistorieTable('rsvp', 'status')"><span>Status / Grund</span><span aria-hidden="true">⇅</span></button></th>
                                                <th scope="col" class="text-center"><button type="button" class="umf-sort-btn" data-sort-col="count" onclick="sortHistorieTable('rsvp', 'count')"><span>Begl.</span><span aria-hidden="true">⇅</span></button></th>
                                                <th scope="col" class="text-center"><button type="button" class="umf-sort-btn" data-sort-col="essen" onclick="sortHistorieTable('rsvp', 'essen')"><span>Essen / Vegi</span><span aria-hidden="true">⇅</span></button></th>
                                            </tr>
                                        </thead>
                                        <tbody id="hist-rsvp-body">
                                            <tr><td colspan="6" class="text-center text-muted py-3">Lade Daten...</td></tr>
                                        </tbody>
                                    </table>
                                </div>
                            </div>
                            <div class="tab-pane fade" id="pills-views" role="tabpanel" aria-labelledby="pills-views-tab">
                                <div class="table-responsive umf-scroll-500" tabindex="0" role="region" aria-label="Gelesen-Tracking">
                                    <table id="umfragen-hist-views-table" class="table table-sm table-striped align-middle mb-0 exclude-responsive" style="min-width: 560px;">
                                        <thead class="table-light">
                                            <tr>
                                                <th scope="col" aria-sort="descending"><button type="button" class="umf-sort-btn" data-sort-col="timestamp" onclick="sortHistorieTable('views', 'timestamp')"><span>Zeitpunkt</span><span aria-hidden="true">⇅</span></button></th>
                                                <th scope="col"><button type="button" class="umf-sort-btn" data-sort-col="name" onclick="sortHistorieTable('views', 'name')"><span>Mitglied</span><span aria-hidden="true">⇅</span></button></th>
                                                <th scope="col"><button type="button" class="umf-sort-btn" data-sort-col="event" onclick="sortHistorieTable('views', 'event')"><span>Event / Ort</span><span aria-hidden="true">⇅</span></button></th>
                                                <th scope="col"><button type="button" class="umf-sort-btn" data-sort-col="info" onclick="sortHistorieTable('views', 'info')"><span>Aktion/Info</span><span aria-hidden="true">⇅</span></button></th>
                                            </tr>
                                        </thead>
                                        <tbody id="hist-views-body">
                                            <tr><td colspan="4" class="text-center text-muted py-3">Lade Daten...</td></tr>
                                        </tbody>
                                    </table>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </div>

        <!-- TAB 6: PERSONENKREISE -->
        <div class="tab-pane fade" id="tab-umfragen-personenkreise" role="tabpanel" aria-labelledby="tab-btn-umfragen-personenkreise">
            <div class="card shadow-sm border-0 p-3">
                <div class="d-flex flex-wrap gap-2 justify-content-between align-items-center mb-3">
                    <h5 class="card-title mb-0">👥 Mitglieder & Personenkreise</h5>
                    <div class="d-flex gap-2 umf-filter-controls">
                        <input type="text" class="form-control form-control-sm umf-pk-search" id="personenkreise-search" oninput="filterPersonenkreise()" placeholder="🔍 Mitglied suchen..." aria-label="Mitglied in Einladungskreisen suchen">
                        <button type="button" class="btn btn-sm btn-outline-secondary" onclick="loadUmfragenPersonenkreise(true)">
                            🔄 Aktualisieren
                        </button>
                    </div>
                </div>
                <div class="row g-3">
                    <div class="col-md-6 col-xl-3">
                        <div class="card h-100 border-light shadow-sm">
                            <div class="card-header bg-primary text-white py-2 d-flex justify-content-between align-items-center">
                                <span class="fw-bold">🎯 Aktiv-Verteiler</span>
                                <span class="badge bg-light text-primary" id="count-pk-aktiv">0</span>
                            </div>
                            <div class="card-body p-0 umf-scroll-450">
                                <ul class="list-group list-group-flush small" id="list-pk-aktiv"></ul>
                            </div>
                        </div>
                    </div>
                    <div class="col-md-6 col-xl-3">
                        <div class="card h-100 border-light shadow-sm">
                            <div class="card-header bg-secondary text-white py-2 d-flex justify-content-between align-items-center">
                                <span class="fw-bold">☕ Passiv-Verteiler</span>
                                <span class="badge bg-light text-secondary" id="count-pk-passiv">0</span>
                            </div>
                            <div class="card-body p-0 umf-scroll-450">
                                <ul class="list-group list-group-flush small" id="list-pk-passiv"></ul>
                            </div>
                        </div>
                    </div>
                    <div class="col-md-6 col-xl-3">
                        <div class="card h-100 border-light shadow-sm">
                            <div class="card-header bg-warning text-dark py-2 d-flex justify-content-between align-items-center">
                                <span class="fw-bold">🏅 Ehrenmitglieder</span>
                                <span class="badge bg-light text-dark" id="count-pk-ehren">0</span>
                            </div>
                            <div class="card-body p-0 umf-scroll-450">
                                <ul class="list-group list-group-flush small" id="list-pk-ehren"></ul>
                            </div>
                        </div>
                    </div>
                    <div class="col-md-6 col-xl-3">
                        <div class="card h-100 border-light shadow-sm">
                            <div class="card-header bg-dark text-white py-2 d-flex justify-content-between align-items-center">
                                <span class="fw-bold">👥 Alle Mitglieder</span>
                                <span class="badge bg-light text-dark" id="count-pk-alle">0</span>
                            </div>
                            <div class="card-body p-0 umf-scroll-450">
                                <ul class="list-group list-group-flush small" id="list-pk-alle"></ul>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </div>

        <!-- TAB 4: GENERALVERSAMMLUNG (WEITERLEITUNG IN GV-SCHALTZENTRALE) -->
        <div class="tab-pane fade" id="tab-umfragen-controlling" role="tabpanel" aria-labelledby="tab-btn-umfragen-controlling">
            <div class="card border-0 rounded-4 p-4 shadow-sm bg-white">
                <div class="d-flex align-items-center gap-3 mb-3 flex-wrap">
                    <div class="rounded-3 bg-primary text-white d-flex align-items-center justify-content-center flex-shrink-0" style="width: 50px; height: 50px; font-size: 1.5rem;">
                        <i class="fas fa-landmark" aria-hidden="true"></i>
                    </div>
                    <div>
                        <h5 class="mb-1 fw-bold text-dark">Generalversammlung – Vollständig in die GV-Schaltzentrale integriert</h5>
                        <p class="text-muted small mb-0">Die Planung, Traktanden, Beilagen, Mailaussendungen sowie Anmeldungen und die Menüzählung für den Wirt werden jetzt zentral im Modul <strong>Generalversammlung</strong> verwaltet.</p>
                    </div>
                </div>

                <div class="alert alert-light border py-3 px-3 rounded-3 mb-4">
                    <div class="d-flex align-items-start gap-2">
                        <i class="fas fa-info-circle text-primary mt-1" aria-hidden="true"></i>
                        <div class="small text-muted">
                            <strong>Wichtiger Hinweis zur automatischen Verknüpfung:</strong><br>
                            Damit eine Umfrage für die Generalversammlung automatisch von der GV-Schaltzentrale und der Mitglieder-App erkannt und mit Traktanden/Einladung verknüpft wird, muss ihr Titel im Reiter <em>«Events verwalten»</em> zwingend das Wort <strong>«Generalversammlung»</strong> enthalten (Gross-/Kleinschreibung egal, z. B. <em>«100. Generalversammlung 2026»</em>).
                        </div>
                    </div>
                </div>

                <div class="d-flex gap-2 flex-wrap">
                    <button type="button" class="btn btn-primary fw-bold px-4 py-2.5 rounded-3 shadow-sm" onclick="navTo('gv-dossier')">
                        <i class="fas fa-external-link-alt me-1.5" aria-hidden="true"></i> Direkt zur GV-Schaltzentrale wechseln
                    </button>
                </div>
            </div>
        </div>
    </div>

    <!-- MODAL: Manuelle GV-Teilnahme / E-Mail-Abmeldung erfassen -->
    <div class="modal fade" id="gv-manual-rsvp-modal" tabindex="-1" aria-labelledby="gv-rsvp-modal-title" aria-hidden="true">
        <div class="modal-dialog modal-dialog-centered modal-dialog-scrollable">
            <div class="modal-content shadow">
                <div class="modal-header bg-dark text-white py-2">
                    <h6 class="modal-title mb-0" id="gv-rsvp-modal-title"><i class="fas fa-user-check me-2 text-primary" aria-hidden="true"></i>GV-Teilnahme verwalten</h6>
                    <button type="button" class="btn-close btn-close-white" data-bs-dismiss="modal" aria-label="Schliessen"></button>
                </div>
                <div class="modal-body p-3">
                    <input type="hidden" id="gv-rsvp-member-lizenz" value="">
                    <input type="hidden" id="gv-rsvp-member-name" value="">
                    
                    <div class="d-flex justify-content-between align-items-center mb-3 pb-2 border-bottom flex-wrap gap-2">
                        <div>
                            <div class="fw-bold fs-6 text-dark" id="gv-rsvp-display-name">-</div>
                            <div class="text-muted small" id="gv-rsvp-display-meta">Lizenz / PIN: -</div>
                        </div>
                        <div id="gv-rsvp-current-badge"></div>
                    </div>

                    <div class="form-label fw-bold small text-muted text-uppercase mb-2">Teilnahmestatus festlegen:</div>
                    <div class="btn-group w-100 mb-3 umf-rsvp-status-group" role="group" aria-label="Teilnahmestatus festlegen">
                        <input type="radio" class="btn-check" name="gv-rsvp-status-radio" id="gv-radio-nein" value="nein" onchange="onGvStatusRadioChanged('nein')">
                        <label class="btn btn-outline-danger btn-sm fw-bold py-2" for="gv-radio-nein">
                            <i class="fas fa-times-circle me-1" aria-hidden="true"></i> Abgemeldet (Nein)
                        </label>

                        <input type="radio" class="btn-check" name="gv-rsvp-status-radio" id="gv-radio-ja" value="ja" onchange="onGvStatusRadioChanged('ja')">
                        <label class="btn btn-outline-success btn-sm fw-bold py-2" for="gv-radio-ja">
                            <i class="fas fa-check-circle me-1" aria-hidden="true"></i> Angemeldet (Ja)
                        </label>

                        <input type="radio" class="btn-check" name="gv-rsvp-status-radio" id="gv-radio-offen" value="offen" onchange="onGvStatusRadioChanged('offen')">
                        <label class="btn btn-outline-secondary btn-sm py-2" for="gv-radio-offen" title="Eintrag entfernen und wieder auf unentschieden setzen">
                            <i class="fas fa-undo me-1" aria-hidden="true"></i> Offen
                        </label>
                    </div>

                    <!-- BEREICH: ABMELDUNG (NEIN) -->
                    <div id="gv-rsvp-section-nein" class="p-3 bg-light rounded border mb-3">
                        <label class="form-label small fw-bold text-danger mb-1" for="gv-rsvp-reason-preset">
                            <i class="fas fa-comment-dots me-1" aria-hidden="true"></i> Abmeldegrund:
                        </label>
                        <select class="form-select form-select-sm mb-2" id="gv-rsvp-reason-preset" onchange="onGvReasonPresetChanged(this.value)">
                            <option value="Abmeldung via E-Mail">✉️ Abmeldung via E-Mail (Standard)</option>
                            <option value="Abmeldung telefonisch / persönlich">📞 Abmeldung telefonisch / persönlich</option>
                            <option value="Ferien / Auslandabwesend">✈️ Ferien / Auslandabwesend</option>
                            <option value="Beruflich verhindert">💼 Beruflich verhindert</option>
                            <option value="Krankheitsbedingt / Unfall">🩹 Krankheitsbedingt / Unfall</option>
                            <option value="Familienanlass">👨‍👩‍👦 Familienanlass</option>
                            <option value="custom">✏️ Eigene Begründung eingeben...</option>
                        </select>
                        <label class="visually-hidden" for="gv-rsvp-reason-custom">Individueller Abmeldegrund</label>
                        <input type="text" class="form-control form-control-sm" id="gv-rsvp-reason-custom" placeholder="Details oder individuelle Bemerkung..." value="Abmeldung via E-Mail">
                    </div>

                    <!-- BEREICH: ANMELDUNG (JA) -->
                    <div id="gv-rsvp-section-ja" class="p-3 bg-light rounded border mb-3 d-none">
                        <div class="row g-2 mb-2">
                            <div class="col-12 col-sm-4">
                                <label class="form-label small fw-bold mb-1" for="gv-rsvp-count">Personen:</label>
                                <input type="number" inputmode="numeric" class="form-control form-control-sm text-center" id="gv-rsvp-count" value="1" min="1" max="10">
                            </div>
                            <div class="col-12 col-sm-4">
                                <label class="form-label small fw-bold mb-1" for="gv-rsvp-essen">Standard-Essen:</label>
                                <input type="number" inputmode="numeric" class="form-control form-control-sm text-center" id="gv-rsvp-essen" value="1" min="0" max="10">
                            </div>
                            <div class="col-12 col-sm-4">
                                <label class="form-label small fw-bold mb-1" for="gv-rsvp-vegi">Vegi-Essen:</label>
                                <input type="number" inputmode="numeric" class="form-control form-control-sm text-center" id="gv-rsvp-vegi" value="0" min="0" max="10">
                            </div>
                        </div>
                        <div class="form-text small text-muted"><i class="fas fa-info-circle me-1" aria-hidden="true"></i> Essen für das Mitglied und allfällige Begleitpersonen.</div>
                    </div>

                    <!-- BEREICH: OFFEN -->
                    <div id="gv-rsvp-section-offen" class="alert alert-warning small py-2 px-3 mb-3 d-none">
                        <i class="fas fa-exclamation-triangle me-1" aria-hidden="true"></i> Der bestehende Eintrag wird aus dem Eventplaner gelöscht. Das Mitglied gilt danach wieder als <b>„Offen“</b> (noch nicht geantwortet) und würde beim Mahnlauf wieder berücksichtigt werden.
                    </div>
                </div>
                <div class="modal-footer bg-light py-2">
                    <button type="button" class="btn btn-sm btn-secondary" data-bs-dismiss="modal">Abbrechen</button>
                    <button type="button" class="btn btn-sm btn-primary px-3 fw-bold" id="gv-rsvp-save-btn" onclick="submitGvManualRSVP()">
                        <i class="fas fa-save me-1" aria-hidden="true"></i> Speichern
                    </button>
                </div>
            </div>
        </div>
    </div>
  `;

  // Horizontales Tab-Auto-Scrolling (ohne vertikales scrollIntoView wegen Safari 17.4+)
  const tabListEl = container.querySelector('#umfragen-tabs');
  if (tabListEl) {
    tabListEl.addEventListener('shown.bs.tab', (ev) => {
      const activeTab = ev.target;
      if (!activeTab) return;
      tabListEl.querySelectorAll('.nav-link').forEach((link) => {
        link.setAttribute('aria-selected', link === activeTab ? 'true' : 'false');
      });
      if (tabListEl.scrollWidth > tabListEl.clientWidth) {
        const prefersReduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        tabListEl.scrollTo({
          left: Math.max(0, activeTab.offsetLeft - 12),
          behavior: prefersReduced ? 'auto' : 'smooth'
        });
      }
    });
  }

  renderUmfragenEventsList();
  if (typeof initTableKitForUmfragen === 'function') initTableKitForUmfragen();
  if (typeof updateUmfragenSaveButtonState === 'function') updateUmfragenSaveButtonState();
}

async function ensureMembersLookup() {
    if(membersLookup !== null) return;
    membersLookup = {};
    try {
        // Verwende den globalen Cache window._mglData oder den zentralen deduplizierten Loader
        let members = window._mglData || [];
        if (members.length === 0) {
            if (typeof window.ensureMitgliederLoaded === 'function') {
                members = await window.ensureMitgliederLoaded();
            } else if (window.AppCache) {
                const cached = window.AppCache.get('mitglieder');
                if (cached && Array.isArray(cached.data)) {
                    members = cached.data;
                }
            }
        }
        members.forEach(m => {
            if(m.PersonNumber) {
                membersLookup[String(m.PersonNumber).trim()] = m;
            }
            if(m.AddressNumber) {
                membersLookup[String(m.AddressNumber).trim()] = m;
                membersLookup[String(m.AddressNumber).trim().padStart(6, '0')] = m;
            }
        });
    } catch(e) {
        console.error("Fehler beim Laden der Mitglieder-Adressen", e);
    }
}

function updateGVBackendBadge() {
    const badge = document.getElementById('gv-backend-badge');
    if (badge) badge.remove();
}
window.updateGVBackendBadge = updateGVBackendBadge;

function getUmfragenChangeCount() {
    if (!window._umfragenOriginalState || !Array.isArray(umfragenState)) return 0;
    let count = 0;
    const origMap = new Map((window._umfragenOriginalState || []).map(e => [String(e.id), e]));
    const currMap = new Map((umfragenState || []).map(e => [String(e.id), e]));

    umfragenState.forEach(e => {
        const orig = origMap.get(String(e.id));
        if (!orig || JSON.stringify(e) !== JSON.stringify(orig)) {
            count++;
        }
    });

    (window._umfragenOriginalState || []).forEach(e => {
        if (!currMap.has(String(e.id))) {
            count++;
        }
    });
    return count;
}
window.getUmfragenChangeCount = getUmfragenChangeCount;

function updateUmfragenSaveButtonState(isSaving = false) {
    let canWrite = (typeof hasWriteAccess === 'function') ? hasWriteAccess('umfragen') : (window.currentRoles || []).includes('admin');
    const count = getUmfragenChangeCount();
    if (window.SaveButtonKit) {
        SaveButtonKit.update('btn-save-umfragen', {
            count,
            canWrite,
            isSaving
        });
    }
}
window.updateUmfragenSaveButtonState = updateUmfragenSaveButtonState;
