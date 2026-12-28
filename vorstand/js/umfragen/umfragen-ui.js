// === SUB-MODUL: UMFRAGEN & ANMELDUNGEN - UI ===

function renderUmfragenUI(container) {
  if (!container) return;
  const canWrite = typeof hasWriteAccess === 'function' ? hasWriteAccess('umfragen') : true;
  
  // Haupt-Layout mit Tabs
  container.innerHTML = `
    <ul class="nav nav-tabs mb-3" id="umfragen-tabs">
        <li class="nav-item"><a class="nav-link active" data-bs-toggle="tab" href="#tab-umfragen-events">🗓️ Events verwalten</a></li>
        <li class="nav-item"><a class="nav-link" data-bs-toggle="tab" href="#tab-umfragen-teilnehmer" onclick="loadParticipantsIfEventSelected()">👥 Vereinsanlässe Auswertung</a></li>
        <li class="nav-item"><a class="nav-link" data-bs-toggle="tab" href="#tab-umfragen-gruppen" onclick="loadGroupsIfEventSelected()">🎯 Gruppenschiessen Anmeldung</a></li>
        <li class="nav-item"><a class="nav-link" data-bs-toggle="tab" href="#tab-umfragen-historie" onclick="loadUmfragenHistorie()">📜 Rückmeldungen & Status komplett</a></li>
        <li class="nav-item"><a class="nav-link" data-bs-toggle="tab" href="#tab-umfragen-personenkreise" onclick="loadUmfragenPersonenkreise()">👥 Einladungskreise</a></li>
        <li class="nav-item"><a class="nav-link" data-bs-toggle="tab" href="#tab-umfragen-controlling">🏛️ GV-Schaltzentrale</a></li>
    </ul>

    <div class="tab-content">
        <!-- TAB 1: EVENTS VERWALTEN -->
        <div class="tab-pane fade show active" id="tab-umfragen-events">
            <!-- Hinweis für Generalversammlung -->
            <div class="alert alert-light border py-2.5 px-3 small rounded-3 mb-2 text-muted d-flex align-items-center justify-content-between flex-wrap gap-2 shadow-xs">
                <div class="d-flex align-items-center gap-2">
                    <i class="fas fa-landmark text-primary"></i>
                    <span><strong>Tipp für die Generalversammlung:</strong> Damit Anmeldungen und Menüwünsche automatisch mit der GV-Schaltzentrale und der Mitglieder-App verknüpft werden, muss der Titel das Wort <strong>«Generalversammlung»</strong> enthalten (Gross-/Kleinschreibung egal).</span>
                </div>
                <button class="btn btn-xs btn-outline-primary py-1 px-2.5 rounded-2" onclick="navTo('gv-dossier')">
                    <i class="fas fa-external-link-alt me-1"></i> Zur GV-Schaltzentrale
                </button>
            </div>

            <div class="d-flex justify-content-between align-items-center mb-2 flex-wrap gap-2">
                <div class="d-flex align-items-center gap-2 flex-wrap">
                    ${canWrite ? `
                    <button class="btn btn-sm btn-success write-protected" onclick="addUmfrageEvent()">+ Neuer Event</button>
                    <button id="btn-save-umfragen" class="btn btn-sm btn-outline-secondary write-protected" disabled onclick="saveUmfragenData()">💾 Gespeichert</button>
                    ` : ''}
                    <div class="vr mx-1 d-none d-md-block"></div>
                    <!-- TableKit Filter-Pills -->
                    <div class="tk-filter-pills" id="umfragen-status-pills">
                        <button type="button" class="tk-pill-btn active" data-filter="all">Alle</button>
                        <button type="button" class="tk-pill-btn" data-filter="aktiv">Nur Aktive</button>
                        <button type="button" class="tk-pill-btn" data-filter="schiessen">Gruppenschiessen 🎯</button>
                        <button type="button" class="tk-pill-btn" data-filter="gv">Generalversammlung 🏛️</button>
                    </div>
                </div>
                <div class="d-flex align-items-center gap-2 flex-wrap">
                    <!-- Live-Suche -->
                    <div class="position-relative" style="min-width: 190px;">
                        <input type="text" id="umfragen-search-input" class="form-control form-control-sm ps-4" placeholder="Events filtern...">
                        <i class="fas fa-search position-absolute text-muted" style="left: 10px; top: 9px; font-size: 0.8rem;"></i>
                    </div>
                    <!-- Spalten-Ausblender (TableKit Standard) -->
                    <div id="umfragenColToggleContainer" class="d-inline-block"></div>
                    <!-- Excel-Export (TableKit Standard) -->
                    <button class="btn btn-sm btn-outline-success py-1 fw-bold" onclick="if(window.UIExportKit)UIExportKit.exportTableToExcel('#umfragen-events-table', 'Events_Umfragen.xlsx')" title="Tabelle als Excel exportieren">
                        <i class="fas fa-file-excel me-1"></i>Excel
                    </button>
                </div>
            </div>
            <!-- Mobile Ansicht: Touch-optimierte Karten -->
            <div id="umfragen-events-cards" class="d-md-none"></div>

            <!-- Desktop & Tablet Ansicht: 13-Spalten-Tabelle mit TableKit-Standard -->
            <div class="table-responsive bg-white border rounded d-none d-md-block">
                <table id="umfragen-events-table" class="table table-sm table-hover mb-0" style="min-width: 1080px;">
                    <thead class="table-light">
                        <tr>
                            <th data-col-id="id" data-col-name="ID" class="tk-sortable" style="width: 110px;">ID</th>
                            <th data-col-id="title" data-col-name="Titel" class="tk-sortable">Titel</th>
                            <th data-col-id="datum" data-col-name="Datum" class="tk-sortable" style="width: 140px;">Datum</th>
                            <th data-col-id="gruppe" data-col-name="Personenkreis" class="tk-sortable" style="width: 115px;">Personenkreis</th>
                            <th data-col-id="schiessanlass" data-col-name="Ext. Gruppenschiessen" class="text-center tk-sortable" style="width: 115px;" title="Auswärtiges Gruppenschiessen mit Terminauswahl (Poll) & 5er-Teams. Begleitung, Essen und Abmeldegrund entfallen hier.">Ext. Gruppen-<br>schiessen 🎯</th>
                            <th data-col-id="aktiv" data-col-name="Aktiv" class="text-center tk-sortable" style="width: 70px;">Aktiv</th>
                            <th data-col-id="showparticipants" data-col-name="Teilnehmer sichtbar" class="text-center tk-sortable" style="width: 90px;">Teilnehmer<br>sichtbar</th>
                            <th data-col-id="frage_begleitung" data-col-name="Frage: Begleitung" class="text-center tk-sortable" style="width: 85px;">Frage:<br>Begleitung</th>
                            <th data-col-id="frage_essen" data-col-name="Frage: Essen" class="text-center tk-sortable" style="width: 75px;">Frage:<br>Essen</th>
                            <th data-col-id="frage_grund" data-col-name="Frage: Abmeldegrund" class="text-center tk-sortable" style="width: 105px;">Frage:<br>Abmeldegrund 💬</th>
                            <th data-col-id="questions" data-col-name="Zusatzfragen" class="text-center" style="width: 110px;">Zusatzfragen 📝</th>
                            <th data-col-id="dokument" data-col-name="Dokument / Link" style="min-width: 175px;">Dokument / Link 📄</th>
                            <th data-col-id="aktionen" data-col-name="Aktionen" data-col-toggle="false" class="text-center" style="width: 50px;"></th>
                        </tr>
                    </thead>
                    <tbody id="umfragen-events-body"></tbody>
                </table>
                <datalist id="umfragen-gruppe-list"></datalist>
            </div>
        </div>

        <!-- TAB 2: TEILNEHMER AUSWERTUNG -->
        <div class="tab-pane fade" id="tab-umfragen-teilnehmer">
            <div class="row g-3">
                <div class="col-md-5">
                    <div class="card shadow-sm border-0 p-3">
                        <label class="form-label fw-bold">Event Auswählen</label>
                        <select class="form-select" id="umfragen-event-selector" onchange="selectEventForParticipants(this.value)">
                            <option value="">-- Bitte wählen --</option>
                            ${(umfragenState || []).filter(e => !isTrue(e.schiessanlass)).map(e => `<option value="${escapeHtml(e.id)}">${escapeHtml(e.title || 'Ohne Titel')} (${formatSwissDateWithWeekday(e.datum)})</option>`).join('')}
                        </select>
                    </div>
                </div>
                <div class="col-md-7">
                    <div class="card shadow-sm border-0 p-3 h-100">
                        <div class="d-flex justify-content-between align-items-center mb-2">
                             <h5 class="card-title mb-0">Angemeldete Teilnehmer ("Ja")</h5>
                             <div class="d-flex gap-2">
                                  <button class="btn btn-sm btn-outline-secondary" id="btn-umfragen-ics" onclick="downloadSelectedEventICS()" disabled title="Kalendereintrag (.ics) mit 1 Tag & 1 Std. Erinnerung">
                                      📅 Kalendereintrag (.ics)
                                  </button>
                                  <button class="btn btn-sm btn-primary" id="btn-umfragen-mail" onclick="generateMailForParticipants()" disabled>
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
        <div class="tab-pane fade" id="tab-umfragen-gruppen">
            <div class="row g-3">
                <div class="col-md-4">
                    <div class="card shadow-sm border-0 p-3">
                        <label class="form-label fw-bold">Gruppenschiessen wählen</label>
                        <select class="form-select" id="umfragen-gruppen-event-selector" onchange="selectEventForGroups(this.value)">
                            <option value="">-- Bitte wählen --</option>
                            ${(umfragenState || []).filter(e => isTrue(e.schiessanlass)).map(e => `<option value="${escapeHtml(e.id)}">${escapeHtml(e.title)} (${formatSwissDateWithWeekday(e.datum)})</option>`).join('')}
                        </select>
                        <div class="mt-3 small text-muted">
                            <i class="fas fa-info-circle"></i> Nur Events, die als 🎯 <b>Ext. Gruppenschiessen</b> markiert sind, erscheinen hier.
                        </div>
                    </div>
                </div>
                <div class="col-md-8">
                    <div class="card shadow-sm border-0 p-3">
                        <div class="d-flex justify-content-between align-items-center mb-3">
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
        <div class="tab-pane fade" id="tab-umfragen-historie">
            <div class="row g-3">
                <div class="col-md-12">
                    <div class="card shadow-sm border-0 p-3">
                        <div class="d-flex flex-wrap gap-2 justify-content-between align-items-center mb-3">
                            <h5 class="card-title mb-0">📜 Aktivitäts-Log & Gelesen-Tracking</h5>
                            <div class="d-flex gap-2 align-items-center">
                                <label class="form-label mb-0 small fw-bold">Event:</label>
                                <select class="form-select form-select-sm" id="hist-event-filter" onchange="filterHistorieData()" style="width: auto; max-width: 250px;">
                                    <option value="">-- Alle Events --</option>
                                </select>
                                <input type="text" class="form-control form-control-sm" id="hist-search-input" oninput="filterHistorieData()" placeholder="🔍 Mitglied suchen..." style="width: 180px;">
                                <button class="btn btn-sm btn-outline-secondary" onclick="loadUmfragenHistorie(true)">
                                    🔄 Aktualisieren
                                </button>
                            </div>
                        </div>
                        <ul class="nav nav-pills mb-3" id="pills-tab" role="tablist">
                            <li class="nav-item" role="presentation">
                                <button class="nav-link active btn-sm" id="pills-rsvp-tab" data-bs-toggle="pill" data-bs-target="#pills-rsvp" type="button" role="tab">💬 An-/Abmeldungen</button>
                            </li>
                            <li class="nav-item" role="presentation">
                                <button class="nav-link btn-sm" id="pills-views-tab" data-bs-toggle="pill" data-bs-target="#pills-views" type="button" role="tab">👁️ Gelesen-Tracking</button>
                            </li>
                        </ul>
                        <div class="tab-content" id="pills-tabContent">
                            <div class="tab-pane fade show active" id="pills-rsvp" role="tabpanel">
                                <div class="table-responsive" style="max-height: 500px;">
                                    <table class="table table-sm table-striped align-middle mb-0">
                                        <thead class="table-light">
                                            <tr style="cursor:pointer; user-select:none;">
                                                <th onclick="sortHistorieTable('rsvp', 'timestamp')">Zeitpunkt ⇅</th>
                                                <th onclick="sortHistorieTable('rsvp', 'name')">Mitglied ⇅</th>
                                                <th onclick="sortHistorieTable('rsvp', 'event')">Event ⇅</th>
                                                <th class="text-center" onclick="sortHistorieTable('rsvp', 'status')">Status / Grund ⇅</th>
                                                <th class="text-center" onclick="sortHistorieTable('rsvp', 'count')">Begl. ⇅</th>
                                                <th class="text-center" onclick="sortHistorieTable('rsvp', 'essen')">Essen / Vegi ⇅</th>
                                            </tr>
                                        </thead>
                                        <tbody id="hist-rsvp-body">
                                            <tr><td colspan="6" class="text-center text-muted py-3">Lade Daten...</td></tr>
                                        </tbody>
                                    </table>
                                </div>
                            </div>
                            <div class="tab-pane fade" id="pills-views" role="tabpanel">
                                <div class="table-responsive" style="max-height: 500px;">
                                    <table class="table table-sm table-striped align-middle mb-0">
                                        <thead class="table-light">
                                            <tr style="cursor:pointer; user-select:none;">
                                                <th onclick="sortHistorieTable('views', 'timestamp')">Zeitpunkt ⇅</th>
                                                <th onclick="sortHistorieTable('views', 'name')">Mitglied ⇅</th>
                                                <th onclick="sortHistorieTable('views', 'event')">Event / Ort ⇅</th>
                                                <th onclick="sortHistorieTable('views', 'info')">Aktion/Info ⇅</th>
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
        <div class="tab-pane fade" id="tab-umfragen-personenkreise">
            <div class="card shadow-sm border-0 p-3">
                <div class="d-flex flex-wrap gap-2 justify-content-between align-items-center mb-3">
                    <h5 class="card-title mb-0">👥 Mitglieder & Personenkreise</h5>
                    <div class="d-flex gap-2">
                        <input type="text" class="form-control form-control-sm" id="personenkreise-search" oninput="filterPersonenkreise()" placeholder="🔍 Mitglied suchen..." style="width: 200px;">
                        <button class="btn btn-sm btn-outline-secondary" onclick="loadUmfragenPersonenkreise(true)">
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
                            <div class="card-body p-0" style="max-height: 450px; overflow-y: auto;">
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
                            <div class="card-body p-0" style="max-height: 450px; overflow-y: auto;">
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
                            <div class="card-body p-0" style="max-height: 450px; overflow-y: auto;">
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
                            <div class="card-body p-0" style="max-height: 450px; overflow-y: auto;">
                                <ul class="list-group list-group-flush small" id="list-pk-alle"></ul>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </div>

        <!-- TAB 4: GENERALVERSAMMLUNG (WEITERLEITUNG IN GV-SCHALTZENTRALE) -->
        <div class="tab-pane fade" id="tab-umfragen-controlling">
            <div class="card border-0 rounded-4 p-4 shadow-sm bg-white">
                <div class="d-flex align-items-center gap-3 mb-3">
                    <div class="rounded-3 bg-primary text-white d-flex align-items-center justify-content-center" style="width: 50px; height: 50px; font-size: 1.5rem;">
                        <i class="fas fa-landmark"></i>
                    </div>
                    <div>
                        <h5 class="mb-1 fw-bold text-dark">Generalversammlung – Vollständig in die GV-Schaltzentrale integriert</h5>
                        <p class="text-muted small mb-0">Die Planung, Traktanden, Beilagen, Mailaussendungen sowie Anmeldungen und die Menüzählung für den Wirt werden jetzt zentral im Modul <strong>Generalversammlung</strong> verwaltet.</p>
                    </div>
                </div>

                <div class="alert alert-light border py-3 px-3 rounded-3 mb-4">
                    <div class="d-flex align-items-start gap-2">
                        <i class="fas fa-info-circle text-primary mt-1"></i>
                        <div class="small text-muted">
                            <strong>Wichtiger Hinweis zur automatischen Verknüpfung:</strong><br>
                            Damit eine Umfrage für die Generalversammlung automatisch von der GV-Schaltzentrale und der Mitglieder-App erkannt und mit Traktanden/Einladung verknüpft wird, muss ihr Titel im Reiter <em>«Events verwalten»</em> zwingend das Wort <strong>«Generalversammlung»</strong> enthalten (Gross-/Kleinschreibung egal, z. B. <em>«100. Generalversammlung 2026»</em>).
                        </div>
                    </div>
                </div>

                <div class="d-flex gap-2">
                    <button class="btn btn-primary fw-bold px-4 py-2.5 rounded-3 shadow-sm" onclick="navTo('gv-dossier')">
                        <i class="fas fa-external-link-alt me-1.5"></i> Direkt zur GV-Schaltzentrale wechseln
                    </button>
                </div>
            </div>
        </div>
    </div>

    <!-- MODAL: Manuelle GV-Teilnahme / E-Mail-Abmeldung erfassen -->
    <div class="modal fade" id="gv-manual-rsvp-modal" tabindex="-1" aria-hidden="true">
        <div class="modal-dialog modal-dialog-centered">
            <div class="modal-content shadow">
                <div class="modal-header bg-dark text-white py-2">
                    <h6 class="modal-title mb-0" id="gv-rsvp-modal-title"><i class="fas fa-user-check me-2 text-primary"></i>GV-Teilnahme verwalten</h6>
                    <button type="button" class="btn-close btn-close-white" data-bs-dismiss="modal" aria-label="Schliessen"></button>
                </div>
                <div class="modal-body p-3">
                    <input type="hidden" id="gv-rsvp-member-lizenz" value="">
                    <input type="hidden" id="gv-rsvp-member-name" value="">
                    
                    <div class="d-flex justify-content-between align-items-center mb-3 pb-2 border-bottom">
                        <div>
                            <div class="fw-bold fs-6 text-dark" id="gv-rsvp-display-name">-</div>
                            <div class="text-muted small" id="gv-rsvp-display-meta">Lizenz / PIN: -</div>
                        </div>
                        <div id="gv-rsvp-current-badge"></div>
                    </div>

                    <label class="form-label fw-bold small text-muted text-uppercase mb-2">Teilnahmestatus festlegen:</label>
                    <div class="btn-group w-100 mb-3" role="group">
                        <input type="radio" class="btn-check" name="gv-rsvp-status-radio" id="gv-radio-nein" value="nein" onchange="onGvStatusRadioChanged('nein')">
                        <label class="btn btn-outline-danger btn-sm fw-bold py-2" for="gv-radio-nein">
                            <i class="fas fa-times-circle me-1"></i> Abgemeldet (Nein)
                        </label>

                        <input type="radio" class="btn-check" name="gv-rsvp-status-radio" id="gv-radio-ja" value="ja" onchange="onGvStatusRadioChanged('ja')">
                        <label class="btn btn-outline-success btn-sm fw-bold py-2" for="gv-radio-ja">
                            <i class="fas fa-check-circle me-1"></i> Angemeldet (Ja)
                        </label>

                        <input type="radio" class="btn-check" name="gv-rsvp-status-radio" id="gv-radio-offen" value="offen" onchange="onGvStatusRadioChanged('offen')">
                        <label class="btn btn-outline-secondary btn-sm py-2" for="gv-radio-offen" title="Eintrag entfernen und wieder auf unentschieden setzen">
                            <i class="fas fa-undo me-1"></i> Offen
                        </label>
                    </div>

                    <!-- BEREICH: ABMELDUNG (NEIN) -->
                    <div id="gv-rsvp-section-nein" class="p-3 bg-light rounded border mb-3">
                        <label class="form-label small fw-bold text-danger mb-1">
                            <i class="fas fa-comment-dots me-1"></i> Abmeldegrund:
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
                        <input type="text" class="form-control form-control-sm" id="gv-rsvp-reason-custom" placeholder="Details oder individuelle Bemerkung..." value="Abmeldung via E-Mail">
                    </div>

                    <!-- BEREICH: ANMELDUNG (JA) -->
                    <div id="gv-rsvp-section-ja" class="p-3 bg-light rounded border mb-3 d-none">
                        <div class="row g-2 mb-2">
                            <div class="col-4">
                                <label class="form-label small fw-bold mb-1">Personen:</label>
                                <input type="number" class="form-control form-control-sm text-center" id="gv-rsvp-count" value="1" min="1" max="10">
                            </div>
                            <div class="col-4">
                                <label class="form-label small fw-bold mb-1">Standard-Essen:</label>
                                <input type="number" class="form-control form-control-sm text-center" id="gv-rsvp-essen" value="1" min="0" max="10">
                            </div>
                            <div class="col-4">
                                <label class="form-label small fw-bold mb-1">Vegi-Essen:</label>
                                <input type="number" class="form-control form-control-sm text-center" id="gv-rsvp-vegi" value="0" min="0" max="10">
                            </div>
                        </div>
                        <div class="form-text small text-muted"><i class="fas fa-info-circle me-1"></i> Essen für das Mitglied und allfällige Begleitpersonen.</div>
                    </div>

                    <!-- BEREICH: OFFEN -->
                    <div id="gv-rsvp-section-offen" class="alert alert-warning small py-2 px-3 mb-3 d-none">
                        <i class="fas fa-exclamation-triangle me-1"></i> Der bestehende Eintrag wird aus dem Eventplaner gelöscht. Das Mitglied gilt danach wieder als <b>„Offen“</b> (noch nicht geantwortet) und würde beim Mahnlauf wieder berücksichtigt werden.
                    </div>
                </div>
                <div class="modal-footer bg-light py-2">
                    <button type="button" class="btn btn-sm btn-secondary" data-bs-dismiss="modal">Abbrechen</button>
                    <button type="button" class="btn btn-sm btn-primary px-3 fw-bold" id="gv-rsvp-save-btn" onclick="submitGvManualRSVP()">
                        <i class="fas fa-save me-1"></i> Speichern
                    </button>
                </div>
            </div>
        </div>
    </div>
  `;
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
