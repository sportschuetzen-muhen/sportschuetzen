// =========================================================
//  MODULE: INVENTAR - UI
//  - UI Shell, Tab-Navigation, Dropdowns & Booking Field Toggles
// =========================================================

function ensureInventarStylesOnce() {
    if (document.getElementById('inventar-responsive-styles')) return;
    const style = document.createElement('style');
    style.id = 'inventar-responsive-styles';
    style.textContent = `
        #view-inventar #inventar-container {
            container: inv-workspace / inline-size;
        }
        #view-inventar .sig-container {
            border: 1px solid #ccc;
            background: #fff;
            height: 150px;
            border-radius: 8px;
            overflow: hidden;
        }
        #view-inventar .sig-container canvas {
            width: 100% !important;
            height: 100% !important;
            touch-action: none;
        }
        #view-inventar .nav-btn {
            font-weight: bold;
            border-radius: 10px;
            padding: 8px 16px;
        }
        #view-inventar .table-sm {
            font-size: 0.85rem;
        }
        #view-inventar .warenkorb-card {
            border: 2px dashed #0d6efd;
            border-radius: 10px;
            background: #f8f9ff;
            overflow-x: auto;
            max-width: 100%;
        }
        #view-inventar #warenkorb-list {
            overflow-x: auto;
            max-width: 100%;
        }

        /* Sticky Spalten für Bestandsliste (ID links, Aktionen rechts) */
        #view-inventar #inventory-table th.inv-col-sticky-id,
        #view-inventar #inventory-table td.inv-col-sticky-id {
            position: sticky !important;
            left: 0 !important;
            background-color: #ffffff !important;
            z-index: 10 !important;
        }
        #view-inventar #inventory-table thead th.inv-col-sticky-id {
            background-color: #f8fafc !important;
            z-index: 22 !important;
        }
        #view-inventar #inventory-table th.inv-col-sticky-action,
        #view-inventar #inventory-table td.inv-col-sticky-action {
            position: sticky !important;
            right: 0 !important;
            background-color: #ffffff !important;
            box-shadow: -4px 0 8px rgba(0, 0, 0, 0.06);
            z-index: 10 !important;
        }
        #view-inventar #inventory-table thead th.inv-col-sticky-action {
            background-color: #f8fafc !important;
            z-index: 22 !important;
        }
        @media (hover: hover) and (pointer: fine) {
            #view-inventar #inventory-table tr:hover td.inv-col-sticky-id,
            #view-inventar #inventory-table tr:hover td.inv-col-sticky-action {
                background-color: #f1f5f9 !important;
            }
        }

        /* Toolbar-Ebene & Dropdown-Sicherheit gegen Header-Überlagerung */
        #view-inventar .inv-toolbar-card {
            position: relative !important;
            z-index: 45 !important;
            overflow: visible !important;
        }
        #view-inventar .inv-dropdown-menu {
            z-index: 1070 !important;
            min-width: 260px;
            max-width: calc(100vw - 1.5rem);
            background-color: #ffffff !important;
            border: 1px solid rgba(0, 0, 0, 0.08) !important;
            box-shadow: 0 10px 25px -5px rgba(15, 23, 42, 0.2), 0 8px 10px -6px rgba(15, 23, 42, 0.2) !important;
        }

        /* Kontrast-Fix für Status-Pill "Ausgegeben" (WCAG 2.2 AA SC 1.4.3) */
        #view-inventar .inv-status-pills .btn-outline-warning {
            color: #92400e;
            border-color: #d97706;
        }
        #view-inventar .inv-status-pills .btn-outline-warning:hover,
        #view-inventar .inv-status-pills .btn-outline-warning.active {
            color: #212529;
            background-color: #ffc107;
            border-color: #ffc107;
        }

        /* Mindest-Zielgrössen Desktop (WCAG 2.2 AA SC 2.5.8 >= 24x24 px) */
        #view-inventar .inv-icon-btn {
            min-width: 30px;
            min-height: 30px;
            display: inline-flex;
            align-items: center;
            justify-content: center;
        }
        #view-inventar .inv-cart-remove-btn {
            min-width: 28px;
            min-height: 28px;
            display: inline-flex;
            align-items: center;
            justify-content: center;
        }
        #view-inventar .inv-sig-clear-btn {
            min-height: 28px;
            padding: 2px 6px;
            display: inline-flex;
            align-items: center;
        }
        #view-inventar .inv-quick-btn {
            min-height: 28px;
            display: inline-flex;
            align-items: center;
            justify-content: center;
        }

        /* Import-Vorschau-Tabelle */
        #invModalExcelImport #inv-import-preview-table {
            font-size: 0.8125rem;
        }

        /* Modale: dynamische Höhe (dvh), Safe Areas & Tastatur-Scrollpolster */
        #modal-inventar-item .modal-dialog-scrollable,
        #invModalExcelImport .modal-dialog-scrollable {
            max-height: calc(100dvh - 1rem);
            margin-top: 0.5rem;
            margin-bottom: 0.5rem;
        }
        #modal-inventar-item #form-inventar-item {
            display: flex;
            flex-direction: column;
            flex: 1 1 auto;
            min-height: 0;
            overflow: hidden;
        }
        #modal-inventar-item .modal-body,
        #invModalExcelImport .modal-body {
            overflow-y: auto;
            flex: 1 1 auto;
            min-height: 0;
            overscroll-behavior-y: contain;
            scroll-padding-bottom: 5rem;
        }
        #modal-inventar-item .modal-footer,
        #invModalExcelImport .modal-footer {
            padding-bottom: max(0.625rem, env(safe-area-inset-bottom, 0px));
        }

        /* Container Queries: Buchungsraster (iPad Hochformat & iPhone) */
        @container inv-workspace (inline-size >= 640px) and (inline-size < 840px) {
            #view-inventar .inv-booking-grid > .inv-booking-col:nth-child(1),
            #view-inventar .inv-booking-grid > .inv-booking-col:nth-child(2) {
                flex: 0 0 50%;
                max-width: 50%;
            }
            #view-inventar .inv-booking-grid > .inv-booking-col:nth-child(2) {
                border-right: none !important;
            }
            #view-inventar .inv-booking-grid > .inv-booking-col:nth-child(3) {
                flex: 0 0 100%;
                max-width: 100%;
                border-top: 1px solid #e2e8f0;
                padding-top: 1rem;
                margin-top: 0.5rem;
            }
        }
        @container inv-workspace (inline-size < 640px) {
            #view-inventar .inv-booking-grid > .inv-booking-col {
                flex: 0 0 100%;
                max-width: 100%;
                border-right: none !important;
            }
            #view-inventar .inv-booking-grid > .inv-booking-col:not(:last-child) {
                border-bottom: 1px solid #e2e8f0;
                padding-bottom: 1rem;
                margin-bottom: 0.25rem;
            }
        }

        /* Tabellen-Mindestbreiten unter <= 1199.98 px */
        @media (max-width: 1199.98px) {
            #view-inventar #pfand-table { min-width: 640px; }
            #view-inventar #table-offene-ausleihen { min-width: 620px; }
            #view-inventar #table-transaktionen { min-width: 760px; }
            #view-inventar #table-protokoll { min-width: 560px; }
            #view-inventar #warenkorb-list table { min-width: 420px; }
            #invModalExcelImport #inv-import-preview-table { min-width: 720px; }
        }

        /* Mobile (<= 767.98 px) */
        @media (max-width: 767.98px) {
            #view-inventar .inv-nav-tabs {
                flex-wrap: nowrap !important;
                overflow-x: auto;
                scroll-snap-type: inline proximity;
                scrollbar-width: none;
                padding-bottom: 2px;
            }
            #view-inventar .inv-nav-tabs::-webkit-scrollbar {
                display: none;
            }
            #view-inventar .inv-nav-tabs .nav-btn {
                flex: 0 0 auto;
                white-space: nowrap;
                scroll-snap-align: start;
            }
            #view-inventar .inv-booking-col.border-end {
                border-right: none !important;
                border-bottom: 1px solid #e2e8f0;
                padding-bottom: 1rem;
                margin-bottom: 0.25rem;
            }
            #view-inventar .inv-status-pills {
                display: flex;
                flex-wrap: wrap;
                gap: 0.35rem;
            }
            #view-inventar .inv-status-pills > .btn {
                border-radius: 0.375rem !important;
                margin-left: 0 !important;
            }
            #view-inventar #inv-filter-dropdowns-row select {
                flex: 1 1 140px;
                width: auto !important;
            }
            #view-inventar .inv-toolbar-search,
            #view-inventar #filter-liste {
                flex: 1 1 100%;
                width: 100% !important;
                min-width: 0 !important;
            }
            #view-inventar .inv-journal-search {
                max-width: 100% !important;
                flex: 1 1 100%;
            }
            #view-inventar #inventory-table th.inv-col-sticky-id,
            #view-inventar #inventory-table td.inv-col-sticky-id {
                min-width: 58px;
                max-width: 68px;
            }
            #view-inventar #inventory-table th.inv-col-sticky-action,
            #view-inventar #inventory-table td.inv-col-sticky-action {
                position: static !important;
                box-shadow: none !important;
            }
        }

        /* Touch-Standard (44x44 px) & iOS Auto-Zoom-Schutz (>= 16 px) */
        @media (pointer: coarse) {
            #view-inventar input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"]),
            #view-inventar select,
            #view-inventar textarea,
            #modal-inventar-item input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"]),
            #modal-inventar-item select,
            #modal-inventar-item textarea,
            #invModalExcelImport input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"]),
            #invModalExcelImport select,
            #invModalExcelImport textarea {
                font-size: max(1rem, 1em) !important;
                min-height: 44px;
            }
            #view-inventar .nav-btn,
            #view-inventar .btn,
            #modal-inventar-item .btn,
            #invModalExcelImport .btn {
                min-height: 44px;
                display: inline-flex;
                align-items: center;
            }
            #view-inventar .dropdown-item {
                min-height: 44px;
                display: flex;
                align-items: center;
            }
            #view-inventar .inv-icon-btn,
            #view-inventar .inv-cart-remove-btn {
                min-width: 44px;
                min-height: 44px;
                justify-content: center;
            }
            #view-inventar #link-fibu-adjust-konto a {
                min-height: 44px;
                display: inline-flex;
                align-items: center;
            }
        }

        @media (prefers-reduced-motion: reduce) {
            #view-inventar .animate__animated {
                animation: none !important;
                transition: none !important;
            }
        }
    `;
    document.head.appendChild(style);
}

// =========================================================
//  UI SHELL
// =========================================================
function renderInventarUI(container) {
    ensureInventarStylesOnce();
    container.innerHTML = `
        <div class="d-flex flex-wrap gap-2 mb-4 align-items-center inv-nav-tabs" role="tablist" aria-label="Inventar-Bereiche">
            ${canAdd() ? `
            <button type="button" role="tab" aria-selected="false" class="btn btn-primary nav-btn" id="inv-btn-ausgabe"
                    onclick="localStorage.setItem('inventar-activeTab','ausgabe'); showInventarSection('ausgabe')">
                📤 Buchung
            </button>` : ''}
            <button type="button" role="tab" aria-selected="false" class="btn ${!canAdd() ? 'btn-primary' : 'btn-outline-secondary'} nav-btn" id="inv-btn-liste"
                    onclick="localStorage.setItem('inventar-activeTab','liste'); showInventarSection('liste')">
                📦 Bestand
            </button>
            <button type="button" role="tab" aria-selected="false" class="btn btn-outline-secondary nav-btn" id="inv-btn-journal"
                    onclick="localStorage.setItem('inventar-activeTab','journal'); showInventarSection('journal')">
                📖 Journal
            </button>
            <button type="button" role="tab" aria-selected="false" class="btn btn-outline-secondary nav-btn" id="inv-btn-finanzen"
                    onclick="localStorage.setItem('inventar-activeTab','finanzen'); showInventarSection('finanzen')">
                💰 Finanzen
            </button>
        </div>

        <!-- SECTION: BUCHUNG -->
        <div id="inv-section-ausgabe" class="inv-section" role="tabpanel" aria-labelledby="inv-btn-ausgabe">
            <div class="card border-0 shadow-sm p-3 p-md-4">
                <form id="form-ausgabe" onsubmit="handleInventarSubmit(event)">
                    <div class="row g-3 inv-booking-grid">

                        <!-- Links: Artikel erfassen -->
                        <div class="col-md-4 border-end inv-booking-col">
                            <h6 class="fw-bold text-muted mb-3 text-uppercase">Artikel erfassen</h6>

                            <label for="select-action" class="form-label fw-bold">Aktion</label>
                            <select id="select-action" class="form-select mb-3"
                                    onchange="toggleBookingFields(); warenkorb=[]; renderWarenkorb();">
                                <option value="verkauf" selected>💰 Verkauf</option>
                                <option value="checkout">📤 Ausgabe</option>
                                <option value="checkin">📥 Rückgabe</option>
                            </select>

                            <label for="select-mitglied" class="form-label fw-bold">Mitglied</label>
                            <select id="select-mitglied" class="form-select mb-3"
                                    onchange="updateSubOptions()" required></select>
                            
                            <div id="container-mitglied-ausleihen" class="d-none mb-3"></div>

                            <label for="select-kategorie" class="form-label fw-bold">Kategorie</label>
                            <select id="select-kategorie" class="form-select mb-3"
                                    onchange="updateSubOptions()">
                                <option value="gewehr">Gewehr</option>
                                <option value="schluessel">Schlüssel</option>
                                <option value="kleidung" selected>Kleidung</option>
                                <option value="schiessbekleidung">Schiessbekleidung</option>
                            </select>

                            <label for="select-gegenstand" class="form-label fw-bold">Gegenstand</label>
                            <select id="select-gegenstand" class="form-select mb-3" onchange="onGegenstandSelect()"></select>

                            <div id="container-zustand-abgabe">
                                <label for="select-zustand-abgabe" class="form-label fw-bold text-primary">Zustand bei Abgabe</label>
                                <select id="select-zustand-abgabe" class="form-select mb-3"></select>
                            </div>
                            <div id="container-zustand-rueckgabe" class="d-none">
                                <label for="select-zustand-rueckgabe" class="form-label fw-bold text-danger">Zustand bei Rückgabe</label>
                                <select id="select-zustand-rueckgabe" class="form-select mb-3"></select>
                            </div>

                            <div class="row g-2 mb-3">
                                <div class="col-12 col-sm-6">
                                    <label for="pfand-betrag" class="form-label fw-bold small" id="label-betrag">Pfandbetrag CHF</label>
                                    <input type="number" inputmode="decimal" id="pfand-betrag" class="form-control"
                                           placeholder="0.00" step="0.01">
                                    <div id="inv-verkauf-sponsoring-hint" class="d-none" aria-live="polite"></div>
                                </div>
                                <div class="col-12 col-sm-6" id="container-pfand-einnahme">
                                    <label for="pfand-einnahme" class="form-label fw-bold small">Pfand Einnahme</label>
                                    <select id="pfand-einnahme" class="form-select" onchange="onPfandEinnahmeChange(this.value)">
                                        <option value="Einzahlungsschein" selected>Ja – QR-Rechnung (Einzahlungsschein)</option>
                                        <option value="Bar">Ja – Bar (Pfand-Kasse)</option>
                                        <option value="Twint">Ja – Twint</option>
                                        <option value="Nein">Nein (kein Pfand / nicht bezahlt)</option>
                                    </select>
                                </div>
                                <div class="col-12 col-sm-6 d-none" id="container-pfand-retour">
                                    <label for="pfand-retour" class="form-label fw-bold small">Pfand Retour</label>
                                    <select id="pfand-retour" class="form-select">
                                        <option value="Bar" selected>Ja – Bar retour</option>
                                        <option value="Twint">Ja – Twint retour</option>
                                        <option value="Banküberweisung">Ja – Banküberweisung</option>
                                        <option value="Nein">Nein (nicht ausbezahlt)</option>
                                    </select>
                                </div>
                                <div class="col-12 col-sm-6 d-none" id="container-verkauf-methode">
                                    <label for="verkauf-methode" class="form-label fw-bold small">Zahlungsart</label>
                                    <select id="verkauf-methode" class="form-select">
                                        <option value="Bar">Bar</option>
                                        <option value="Twint">Twint</option>
                                        <option value="Einzahlungsschein">Einzahlungsschein (QR-Rechnung)</option>
                                    </select>
                                </div>
                                <div class="col-12 d-none mt-2" id="container-verkauf-konto">
                                    <div class="d-flex align-items-center justify-content-between p-2 rounded-2 border bg-light-subtle flex-wrap gap-2">
                                        <div class="small text-muted d-flex align-items-center gap-1.5" id="label-verkauf-konto-wrap">
                                            <i class="fas fa-book text-secondary" aria-hidden="true"></i>
                                            <span id="label-verkauf-konto-title">Buchungskonto:</span>
                                            <span class="badge bg-white text-dark border font-monospace" id="badge-verkauf-konto">8121</span>
                                        </div>
                                        <span id="link-fibu-adjust-konto" class="small d-none">
                                            <a href="#" onclick="event.preventDefault(); showInventarSection('finanzen'); setTimeout(() => document.getElementById('inv-fibu-settings-card')?.scrollIntoView({ behavior: 'smooth' }), 100);" class="text-decoration-none text-primary" style="font-size: 11px;">
                                                <i class="fas fa-cog me-1" aria-hidden="true"></i>Konti verwalten
                                            </a>
                                        </span>
                                    </div>
                                </div>
                                <div class="col-12 d-none mt-2" id="container-verkauf-info-banner">
                                    <div class="alert alert-info py-2 px-3 mb-0 border-0 rounded-3 shadow-xs" style="font-size: 11px; background-color: #e0f2fe; color: #0369a1;">
                                        <i class="fas fa-sync-alt me-1 fw-bold text-primary" aria-hidden="true"></i>
                                        <strong>Automatische Buchhaltung & Rechnungs-Erstellung:</strong><br>
                                        • <strong>Bar / Twint:</strong> Bucht automatisch im Kassabuch (Soll 1000/1020 an Haben <span id="label-verwendungs-konto" class="fw-bold">8121</span>).<br>
                                        • <strong>Einzahlungsschein:</strong> Erstellt eine QR-Rechnung im Modul Rechnungen (bereit für Prüfung, Einzel- oder Massenversand).
                                    </div>
                                </div>
                            </div>

                            <button type="button" class="btn btn-outline-primary w-100 justify-content-center"
                                    onclick="warenkorbAdd()">
                                ＋ Zum Warenkorb hinzufügen
                            </button>
                        </div>

                        <!-- Mitte: Warenkorb + Bemerkungen -->
                        <div class="col-md-4 border-end inv-booking-col">
                            <h6 class="fw-bold text-muted mb-3 text-uppercase">🛒 Warenkorb</h6>
                            <div class="warenkorb-card p-3 mb-3">
                                <div id="warenkorb-list">
                                    <p class="text-muted small mb-0">Noch keine Gegenstände.</p>
                                </div>
                            </div>
                            <label for="trans-bemerkungen" class="form-label fw-bold">Bemerkungen</label>
                            <textarea id="trans-bemerkungen" class="form-control" rows="4"></textarea>
                        </div>

                        <!-- Rechts: Unterschriften -->
                        <div class="col-md-4 inv-booking-col">
                            <h6 class="fw-bold text-muted mb-3 text-uppercase">Unterschriften</h6>

                            <span class="form-label fw-bold d-block">Mitglied</span>
                            <div class="sig-container mb-1">
                                <canvas id="sig-mitglied" role="img" aria-label="Unterschriftsfeld Mitglied"></canvas>
                            </div>
                            <button type="button" class="btn btn-sm btn-link text-danger p-0 mb-3 inv-sig-clear-btn"
                                    aria-label="Unterschrift Mitglied löschen"
                                    onclick="sigPadMitglied.clear()">Löschen</button>

                            <div class="alert alert-light border py-2 mb-3 small">
                                <i class="fas fa-user-check text-success" aria-hidden="true"></i>
                                Verantwortlich:<br>
                                <strong id="inv-verantwortlicher-label"></strong>
                            </div>

                            <span class="form-label fw-bold d-block">Vorstand</span>
                            <div class="sig-container mb-1">
                                <canvas id="sig-vorstand" role="img" aria-label="Unterschriftsfeld Vorstand"></canvas>
                            </div>
                            <button type="button" class="btn btn-sm btn-link text-danger p-0 inv-sig-clear-btn"
                                    aria-label="Unterschrift Vorstand löschen"
                                    onclick="sigPadVorstand.clear()">Löschen</button>
                        </div>
                    </div>

                    <button type="submit" id="btn-warenkorb-submit" disabled
                            class="btn btn-success w-100 mt-4 py-3 fw-bold inv-submit justify-content-center">
                        ✅ Warenkorb buchen &amp; Quittung erstellen
                    </button>
                </form>
            </div>
        </div>

        <!-- SECTION: BESTAND -->
        <div id="inv-section-liste" class="inv-section d-none" role="tabpanel" aria-labelledby="inv-btn-liste">
            <div class="card border-0 shadow-sm p-3 p-md-4 rounded-3">
                <div class="d-flex justify-content-between align-items-center mb-3 flex-wrap gap-2">
                    <div>
                        <h4 class="mb-0 fw-bold text-primary"><i class="fas fa-boxes-stacked me-2" aria-hidden="true"></i>Bestandsliste</h4>
                        <small class="text-muted">Vereinsinventar, Sportgeräte & Bekleidung</small>
                    </div>
                </div>

                <!-- Toolbar & Filter -->
                <div class="card border p-2 mb-3 shadow-xs rounded-3 bg-light inv-toolbar-card">
                    <div class="d-flex gap-2 align-items-center flex-wrap">
                        <div class="flex-grow-1 position-relative inv-toolbar-search" style="min-width: 220px;">
                            <i class="fas fa-search position-absolute" aria-hidden="true" style="left:12px;top:50%;transform:translateY(-50%);color:#aaa;"></i>
                            <input type="text" class="form-control form-control-sm ps-4 rounded-2 bg-white" id="inv-search-input"
                                   aria-label="Bestand durchsuchen" enterkeyhint="search"
                                   placeholder="Bestand durchsuchen (ID, Typ, Modell, Grösse, Besitzer...)" oninput="window.portalRunDebounced ? portalRunDebounced('inv-search', renderInventoryTable, 140, true, this.value) : renderInventoryTable()">
                        </div>
                        <select id="filter-liste" class="form-select form-select-sm w-auto rounded-2 bg-white border"
                                aria-label="Inventar-Kategorie auswählen"
                                onchange="if(typeof onInventarCategoryChange==='function'){onInventarCategoryChange();}else{renderInventoryTable();}">
                            <option value="Inventar_Kleidung" selected>👕 Vereinskleidung</option>
                            <option value="Inventar_Schluessel">🔑 Schlüssel</option>
                            <option value="Inventar_Gewehre">🔫 Gewehre</option>
                            <option value="Inventar_Schiessbekleidung">🎯 Schiessbekleidung</option>
                            <option value="Personendaten">👥 Mitglieder</option>
                        </select>
                        <div id="inv-col-toggle-container"></div>
                        ${canAdd() ? `
                        <button type="button" class="btn btn-sm btn-primary fw-semibold rounded-2 shadow-xs d-inline-flex align-items-center" onclick="openInventarItemModal()" title="Neuen Gegenstand erfassen">
                            <i class="fas fa-plus me-1.5" aria-hidden="true"></i> Neuer Artikel
                        </button>
                        <button type="button" class="btn btn-sm btn-outline-success fw-semibold rounded-2 shadow-xs d-inline-flex align-items-center" onclick="openInventarExcelImportModal()" title="Inventargegenstände aus Excel oder CSV importieren">
                            <i class="fas fa-file-import me-1.5" aria-hidden="true"></i> Excel-Import
                        </button>` : ''}

                        <!-- Excel-Export Dropdown (Gefiltert, Aktuelle Kategorie & Gesamtes Inventar) -->
                        <div class="dropdown d-inline-block">
                            <button type="button" class="btn btn-sm btn-outline-secondary dropdown-toggle fw-semibold rounded-2 shadow-xs d-inline-flex align-items-center" data-bs-toggle="dropdown" data-bs-popper-config='{"strategy":"fixed"}' data-bs-boundary="viewport" aria-expanded="false" title="Bestand in Excel (.xlsx) exportieren">
                                <i class="fas fa-file-excel me-1.5 text-success" aria-hidden="true"></i> Excel-Export
                            </button>
                            <ul class="dropdown-menu dropdown-menu-end shadow-lg border-0 rounded-3 inv-dropdown-menu">
                                <li><a class="dropdown-item py-2 fw-medium" href="#" onclick="exportInventarExcel('filtered'); return false;"><i class="fas fa-filter me-2 text-primary" aria-hidden="true"></i>Aktuelle Filterung / Ansicht (.xlsx)</a></li>
                                <li><a class="dropdown-item py-2 fw-medium" href="#" onclick="exportInventarExcel('current'); return false;"><i class="fas fa-layer-group me-2 text-secondary" aria-hidden="true"></i>Ganze Kategorie (ohne Filter) (.xlsx)</a></li>
                                <li><hr class="dropdown-divider my-1"></li>
                                <li><a class="dropdown-item py-2 fw-medium" href="#" onclick="exportInventarExcel('all'); return false;"><i class="fas fa-boxes-stacked me-2 text-success" aria-hidden="true"></i>Gesamtes Inventar (Alle 4 Kategorien) (.xlsx)</a></li>
                            </ul>
                        </div>

                        <!-- Drucken / PDF Dropdown (Gefiltert, Aktuelle Kategorie & Gesamtes Inventar) -->
                        <div class="dropdown d-inline-block">
                            <button type="button" class="btn btn-sm btn-outline-secondary dropdown-toggle fw-semibold rounded-2 shadow-xs d-inline-flex align-items-center" data-bs-toggle="dropdown" data-bs-popper-config='{"strategy":"fixed"}' data-bs-boundary="viewport" aria-expanded="false" title="Bestand drucken oder als PDF speichern">
                                <i class="fas fa-print me-1.5 text-dark" aria-hidden="true"></i> Drucken
                            </button>
                            <ul class="dropdown-menu dropdown-menu-end shadow-lg border-0 rounded-3 inv-dropdown-menu">
                                <li><a class="dropdown-item py-2 fw-medium" href="#" onclick="printInventarBestand('filtered'); return false;"><i class="fas fa-filter me-2 text-primary" aria-hidden="true"></i>Aktuelle Filterung drucken</a></li>
                                <li><a class="dropdown-item py-2 fw-medium" href="#" onclick="printInventarBestand('current'); return false;"><i class="fas fa-layer-group me-2 text-secondary" aria-hidden="true"></i>Ganze Kategorie drucken</a></li>
                                <li><hr class="dropdown-divider my-1"></li>
                                <li><a class="dropdown-item py-2 fw-medium" href="#" onclick="printInventarBestand('all'); return false;"><i class="fas fa-boxes-stacked me-2 text-dark" aria-hidden="true"></i>Gesamtes Inventar drucken</a></li>
                            </ul>
                        </div>
                    </div>

                    <!-- Zeile 2: Status-Pills & Treffer-Statistik -->
                    <div class="d-flex gap-2 align-items-center justify-content-between flex-wrap mt-2 pt-2 border-top">
                        <div class="btn-group btn-group-sm inv-status-pills flex-wrap" role="group" aria-label="Status Filter">
                            <button type="button" class="btn btn-secondary active fw-semibold" aria-pressed="true" data-status="all" onclick="setInventarStatusFilter('all')" title="Alle Gegenstände anzeigen">
                                Alle <span class="badge bg-white text-dark ms-1" id="inv-count-all">0</span>
                            </button>
                            <button type="button" class="btn btn-outline-success fw-semibold" aria-pressed="false" data-status="Im Lager" onclick="setInventarStatusFilter('Im Lager')" title="Nur freie Gegenstände im Lager anzeigen">
                                <i class="fas fa-box me-1" aria-hidden="true"></i>Im Lager <span class="badge bg-success-subtle text-success ms-1" id="inv-count-lager">0</span>
                            </button>
                            <button type="button" class="btn btn-outline-warning fw-semibold" aria-pressed="false" data-status="Ausgegeben" onclick="setInventarStatusFilter('Ausgegeben')" title="Nur ausgegebene / ausgeliehene Gegenstände anzeigen">
                                <i class="fas fa-hand-holding me-1" aria-hidden="true"></i>Ausgegeben <span class="badge bg-warning-subtle text-warning-emphasis ms-1" id="inv-count-ausgegeben">0</span>
                            </button>
                            <button type="button" class="btn btn-outline-primary fw-semibold" aria-pressed="false" data-status="Verkauft" onclick="setInventarStatusFilter('Verkauft')" title="Nur verkaufte Gegenstände anzeigen">
                                <i class="fas fa-shopping-bag me-1" aria-hidden="true"></i>Verkauft <span class="badge bg-primary-subtle text-primary ms-1" id="inv-count-verkauft">0</span>
                            </button>
                            <button type="button" class="btn btn-outline-danger fw-semibold d-none" aria-pressed="false" data-status="Defekt" id="btn-status-defekt" onclick="setInventarStatusFilter('Defekt')" title="Nur defekte Gegenstände anzeigen">
                                <i class="fas fa-triangle-exclamation me-1" aria-hidden="true"></i>Defekt <span class="badge bg-danger-subtle text-danger ms-1" id="inv-count-defekt">0</span>
                            </button>
                        </div>
                        <div class="d-flex align-items-center gap-2 ms-auto">
                            <button type="button" id="btn-inv-reset-filters" class="btn btn-sm btn-outline-danger rounded-2 d-none fw-semibold" onclick="resetInventarFilters(true)" title="Alle gesetzten Filter zurücksetzen">
                                <i class="fas fa-times me-1" aria-hidden="true"></i>Filter zurücksetzen
                            </button>
                            <span class="small text-muted fw-bold" id="inv-filter-stats" role="status" aria-live="polite">Lade Bestand...</span>
                        </div>
                    </div>

                    <!-- Zeile 3: Detail-Filter Dropdowns (Typ, Modell, Hersteller, Grösse, Besitzer, Sponsor) -->
                    <div id="inv-filter-dropdowns-row" class="d-flex gap-2 align-items-center flex-wrap mt-2 pt-2 border-top">
                        <span class="small fw-bold text-muted d-flex align-items-center me-1">
                            <i class="fas fa-sliders-h text-primary me-1" aria-hidden="true"></i>Filter:
                        </span>
                        <select id="inv-filter-typ" class="form-select form-select-sm w-auto rounded-2 bg-white" onchange="renderInventoryTable()" title="Nach Typ filtern" aria-label="Nach Typ filtern">
                            <option value="">👕 Alle Typen</option>
                        </select>
                        <select id="inv-filter-modell" class="form-select form-select-sm w-auto rounded-2 bg-white" onchange="renderInventoryTable()" title="Nach Modell filtern" aria-label="Nach Modell filtern">
                            <option value="">🏷️ Alle Modelle</option>
                        </select>
                        <select id="inv-filter-hersteller" class="form-select form-select-sm w-auto rounded-2 bg-white" onchange="renderInventoryTable()" title="Nach Hersteller filtern" aria-label="Nach Hersteller filtern">
                            <option value="">🏭 Alle Hersteller</option>
                        </select>
                        <select id="inv-filter-groesse" class="form-select form-select-sm w-auto rounded-2 bg-white" onchange="renderInventoryTable()" title="Nach Grösse filtern" aria-label="Nach Grösse filtern">
                            <option value="">📏 Alle Grössen</option>
                        </select>
                        <select id="inv-filter-besitzer" class="form-select form-select-sm w-auto rounded-2 bg-white" onchange="renderInventoryTable()" title="Nach aktuellem Besitzer filtern" aria-label="Nach aktuellem Besitzer filtern">
                            <option value="">👤 Alle Besitzer</option>
                        </select>
                        <select id="inv-filter-distanz" class="form-select form-select-sm w-auto rounded-2 bg-white d-none" onchange="renderInventoryTable()" title="Nach Distanz filtern" aria-label="Nach Distanz filtern">
                            <option value="">🎯 Alle Distanzen</option>
                        </select>
                        <select id="inv-filter-bezeichnung" class="form-select form-select-sm w-auto rounded-2 bg-white d-none" onchange="renderInventoryTable()" title="Nach Bezeichnung filtern" aria-label="Nach Bezeichnung filtern">
                            <option value="">🔑 Alle Bezeichnungen</option>
                        </select>
                        <select id="inv-filter-sponsor" class="form-select form-select-sm w-auto rounded-2 bg-white d-none" onchange="renderInventoryTable()" title="Nach Sponsor-Firma filtern" aria-label="Nach Sponsor-Firma filtern">
                            <option value="">🤝 Alle Sponsoren</option>
                        </select>
                    </div>
                </div>

                <div class="table-responsive rounded-3 border" tabindex="0" role="region" aria-label="Bestandsliste" style="min-height: 380px;">
                    <table class="table table-hover table-sm align-middle mb-0 exclude-responsive"
                           id="inventory-table"></table>
                </div>
            </div>
        </div>

        <!-- SECTION: FINANZEN -->
        <div id="inv-section-finanzen" class="inv-section d-none" role="tabpanel" aria-labelledby="inv-btn-finanzen">
            <!-- FIBU KONTEN KONFIGURATION (Nur für Kassier & Admin) -->
            <div id="inv-fibu-settings-card" class="card border-0 shadow-sm p-3 p-md-4 mb-4 d-none">
                <div class="d-flex justify-content-between align-items-center flex-wrap gap-2 mb-3">
                    <h5 class="fw-bold mb-0 text-slate-800 d-inline-flex align-items-center">
                        <i class="fas fa-cog me-2 text-primary" aria-hidden="true"></i> Standard-Habenkonten für Buchhaltung & Rechnungen
                    </h5>
                    <span class="badge bg-primary-subtle text-primary border border-primary-subtle px-2.5 py-1">
                        <i class="fas fa-lock me-1" aria-hidden="true"></i>Nur Kassier & Admin
                    </span>
                </div>
                <p class="text-muted small mb-3">
                    Hier legst du fest, auf welche Konten des Schweizer KMU-Kontenrahmens Materialverkäufe (Ertrag) und Kautionen (Passiven) automatisch im Kassabuch und auf QR-Rechnungen verbucht werden.
                </p>
                <div class="row g-3">
                    <div class="col-md-6">
                        <label for="cfg-inventar-konto-verkauf" class="form-label fw-bold small text-success mb-1">
                            <i class="fas fa-tag me-1" aria-hidden="true"></i>Materialverkauf (Erfolgsrechnung / Ertrag)
                        </label>
                        <div class="input-group input-group-sm">
                            <input type="text" id="cfg-inventar-konto-verkauf" class="form-control font-monospace" list="inv-konten-datalist-verkauf" placeholder="z. B. 8121 | Kleiderverkauf">
                        </div>
                        <datalist id="inv-konten-datalist-verkauf"></datalist>
                        <div class="form-text small" style="font-size: 11px;">
                            Empfohlen: <code>8121</code> (Kleiderverkauf) oder <code>3655</code> (Verkauf Vereinsinventar).
                        </div>
                    </div>
                    <div class="col-md-6">
                        <label for="cfg-inventar-konto-depot" class="form-label fw-bold small text-primary mb-1">
                            <i class="fas fa-shield-alt me-1" aria-hidden="true"></i>Kautionen & Depots bei Ausgabe (Bilanz / Passiven)
                        </label>
                        <div class="input-group input-group-sm">
                            <input type="text" id="cfg-inventar-konto-depot" class="form-control font-monospace" list="inv-konten-datalist-depot" placeholder="z. B. 2030 | Kautionen und Depots">
                        </div>
                        <datalist id="inv-konten-datalist-depot"></datalist>
                        <div class="form-text small" style="font-size: 11px;">
                            Standard: <code>2030</code> (Kautionen und Depots - Fremdkapital/Passiven).
                        </div>
                    </div>
                    <div class="col-12 text-end pt-2">
                        <button type="button" class="btn btn-sm btn-primary px-3 shadow-xs" id="btn-save-inv-fibu-konten" onclick="saveInventarFibuKonten()">
                            <i class="fas fa-save me-1" aria-hidden="true"></i> Konten-Einstellung speichern
                        </button>
                    </div>
                </div>
            </div>

            <div class="row g-3 mb-4" id="finanz-stats"></div>
            <div class="card border-0 shadow-sm p-3 p-md-4">
                <div class="d-flex justify-content-between align-items-center flex-wrap gap-2 mb-3">
                    <h4>Pfand-Journal (Offen)</h4>
                    <div class="d-flex align-items-center gap-2">
                        <button type="button" class="btn btn-sm btn-outline-primary fw-bold" onclick="invOpenDepositSnapshotsModal()" title="Stichtagslisten der offenen Depots (inkl. Abgleich Konto 2030)">
                            <i class="fas fa-clipboard-list me-1" aria-hidden="true"></i> Stichtagslisten
                        </button>
                        <button type="button" class="btn btn-sm btn-outline-secondary inv-icon-btn" onclick="renderFinanzen()" aria-label="Pfand-Journal aktualisieren" title="Aktualisieren">
                            <i class="fas fa-sync" aria-hidden="true"></i>
                        </button>
                    </div>
                </div>
                <div class="table-responsive rounded-3 border" tabindex="0" role="region" aria-label="Pfand-Journal">
                    <table class="table table-hover table-sm align-middle mb-0 exclude-responsive" id="pfand-table">
                        <thead class="table-light border-bottom">
                            <tr>
                                <th>Datum</th>
                                <th>Mitglied</th>
                                <th>Kategorie</th>
                                <th>Gegenstand</th>
                                <th>Zahlungsart / QR-Rechnung</th>
                                <th class="text-end">Betrag</th>
                            </tr>
                        </thead>
                        <tbody id="pfand-table-body"></tbody>
                    </table>
                </div>
            </div>
        </div>

        <!-- SECTION: JOURNAL -->
        <div id="inv-section-journal" class="inv-section d-none" role="tabpanel" aria-labelledby="inv-btn-journal">
            <div class="card border-0 shadow-sm p-3 p-md-4 mb-4">
                <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
                    <div>
                        <h4 class="fw-bold mb-0 text-slate-800 d-inline-flex align-items-center">
                            <span class="me-2" aria-hidden="true">📖</span> Material-Bewegungen
                        </h4>
                        <div class="small text-muted" id="journal-trans-stats" role="status" aria-live="polite">Lade Transaktionen...</div>
                    </div>
                    <div class="d-flex flex-wrap align-items-center gap-2">
                        <div class="input-group input-group-sm inv-journal-search" style="max-width: 250px;">
                            <span class="input-group-text bg-white border-end-0 text-muted"><i class="fas fa-search" aria-hidden="true"></i></span>
                            <input type="text" id="inv-search-transaktionen" class="form-control border-start-0" placeholder="Bewegungen suchen..." aria-label="Material-Bewegungen durchsuchen" enterkeyhint="search" oninput="window.portalRunDebounced ? portalRunDebounced('inv-tx-search', renderTransaktionenTable, 140, true, this.value) : renderTransaktionenTable()">
                        </div>
                        <select id="inv-filter-trans-aktion" class="form-select form-select-sm w-auto rounded-2 bg-white" aria-label="Nach Aktion filtern" onchange="renderTransaktionenTable()">
                            <option value="">Alle Aktionen</option>
                            <option value="AUSGABE">Ausgabe</option>
                            <option value="RÜCKGABE">Rückgabe</option>
                            <option value="VERKAUF">Verkauf</option>
                            <option value="STORNO">Storno</option>
                        </select>
                        <div id="tk-toggle-transaktionen"></div>
                    </div>
                </div>
                <div class="table-responsive rounded-3 border" tabindex="0" role="region" aria-label="Material-Bewegungen">
                    <table class="table table-hover table-sm align-middle mb-0 exclude-responsive" id="table-transaktionen"></table>
                </div>
            </div>

            <div class="card border-0 shadow-sm p-3 p-md-4">
                <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
                    <div>
                        <h4 class="fw-bold mb-0 text-slate-800 d-inline-flex align-items-center">
                            <span class="me-2" aria-hidden="true">🛡️</span> Admin-Protokoll
                        </h4>
                        <div class="small text-muted" id="journal-protokoll-stats" role="status" aria-live="polite">Lade Protokoll...</div>
                    </div>
                    <div class="d-flex flex-wrap align-items-center gap-2">
                        <div class="input-group input-group-sm inv-journal-search" style="max-width: 250px;">
                            <span class="input-group-text bg-white border-end-0 text-muted"><i class="fas fa-search" aria-hidden="true"></i></span>
                            <input type="text" id="inv-search-protokoll" class="form-control border-start-0" placeholder="Protokoll durchsuchen..." aria-label="Admin-Protokoll durchsuchen" enterkeyhint="search" oninput="window.portalRunDebounced ? portalRunDebounced('inv-prot-search', renderProtokollTable, 140, true, this.value) : renderProtokollTable()">
                        </div>
                        <div id="tk-toggle-protokoll"></div>
                    </div>
                </div>
                <div class="table-responsive rounded-3 border" tabindex="0" role="region" aria-label="Admin-Protokoll">
                    <table class="table table-hover table-sm align-middle mb-0 exclude-responsive" id="table-protokoll"></table>
                </div>
            </div>
        </div>

        <!-- MODAL: NEUER ARTIKEL / ARTIKEL BEARBEITEN -->
        <div class="modal fade" id="modal-inventar-item" tabindex="-1" aria-labelledby="modal-inventar-item-title" aria-hidden="true">
            <div class="modal-dialog modal-lg modal-dialog-centered modal-dialog-scrollable">
                <div class="modal-content shadow-lg border-0 rounded-3 overflow-hidden">
                    <div class="modal-header bg-primary text-white py-2.5 px-3">
                        <div>
                            <h5 class="modal-title fw-bold mb-0" id="modal-inventar-item-title"><i class="fas fa-box me-2" aria-hidden="true"></i>Artikel erfassen</h5>
                            <small class="text-white opacity-90">Vereinsinventar & Sachwerte verwalten</small>
                        </div>
                        <button type="button" class="btn-close btn-close-white" data-bs-dismiss="modal" aria-label="Schliessen"></button>
                    </div>
                    <form id="form-inventar-item" onsubmit="saveInventarItemModal(event)">
                        <div class="modal-body p-3 p-md-4" style="background-color: #f8fafc;">
                            <input type="hidden" id="item-modal-id" name="ID">
                            
                            <!-- Du-Form Benutzer-Hinweis für Datalist / Freitexteingabe -->
                            <div class="alert alert-info border-0 rounded-3 py-2 px-3 small mb-3 shadow-xs d-flex align-items-center">
                                <i class="fas fa-lightbulb text-warning fs-5 me-2.5" aria-hidden="true"></i>
                                <div>
                                    <strong>Flexibles Erfassen:</strong> Bei Feldern wie <em>Typ</em> und <em>Grösse</em> kannst du bestehende Werte aus der Liste wählen <u>oder</u> direkt neue Begriffe / Grössen eintippen. Neue Werte werden beim Speichern automatisch dauerhaft in deine Auswahlliste übernommen.
                                </div>
                            </div>

                            <div class="row g-3 mb-3 bg-white p-3 rounded-3 border">
                                <div class="col-md-6">
                                    <label for="item-modal-category" class="form-label fw-bold small text-muted text-uppercase mb-1">Kategorie</label>
                                    <select id="item-modal-category" class="form-select form-select-sm" onchange="renderItemModalFields(this.value)" required>
                                        <option value="Inventar_Kleidung">👕 Kleidung</option>
                                        <option value="Inventar_Schluessel">🔑 Schlüssel</option>
                                        <option value="Inventar_Gewehre">🔫 Gewehr</option>
                                        <option value="Inventar_Schiessbekleidung">🎯 Schiessbekleidung</option>
                                    </select>
                                </div>
                                <div class="col-md-6" id="container-item-modal-status" style="display:none;">
                                    <label for="item-modal-status" class="form-label fw-bold small text-muted text-uppercase mb-1">Status</label>
                                    <select id="item-modal-status" name="Status" class="form-select form-select-sm">
                                        <option value="Im Lager">Im Lager</option>
                                        <option value="Ausgegeben">Ausgegeben</option>
                                        <option value="Defekt">Defekt</option>
                                        <option value="Verkauft">Verkauft</option>
                                        <option value="Ausgemustert">Ausgemustert</option>
                                    </select>
                                </div>
                            </div>

                            <div id="item-modal-fields" class="row"></div>
                        </div>
                        <div class="modal-footer bg-white border-top py-2.5 px-3 d-flex flex-wrap gap-2 justify-content-between align-items-center">
                            <div>
                                <button type="button" class="btn btn-sm btn-outline-danger d-none rounded-2" id="btn-item-modal-delete" onclick="deleteItemFromModal()">
                                    <i class="fas fa-trash me-1" aria-hidden="true"></i> Löschen
                                </button>
                            </div>
                            <div class="d-flex flex-wrap gap-2">
                                <button type="button" class="btn btn-sm btn-secondary px-3 rounded-2" data-bs-dismiss="modal">Abbrechen</button>
                                <button type="submit" class="btn btn-sm btn-primary px-3 rounded-2 fw-semibold shadow-sm" id="btn-item-modal-save">
                                    <i class="fas fa-save me-1.5" aria-hidden="true"></i> Speichern
                                </button>
                            </div>
                        </div>
                    </form>
                </div>
            </div>
        </div>
    `;
}

// =========================================================
//  NAV
// =========================================================
function showInventarSection(id) {
    if (id === 'admin') id = 'liste';
    localStorage.setItem('inventar-activeTab', id);
    document.querySelectorAll('.inv-section').forEach(s => s.classList.add('d-none'));
    const el = document.getElementById('inv-section-' + id);
    if (el) el.classList.remove('d-none');
    document.querySelectorAll('#inventar-container .nav-btn').forEach(b => {
        b.classList.remove('btn-primary');
        b.classList.add('btn-outline-secondary');
        b.setAttribute('aria-selected', 'false');
    });
    const active = document.getElementById('inv-btn-' + id);
    if (active) {
        active.classList.remove('btn-outline-secondary');
        active.classList.add('btn-primary');
        active.setAttribute('aria-selected', 'true');
        const tablist = active.closest('.inv-nav-tabs');
        if (tablist && tablist.scrollWidth > tablist.clientWidth) {
            const prefersReduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
            tablist.scrollTo({
                left: Math.max(0, active.offsetLeft - 12),
                behavior: prefersReduced ? 'auto' : 'smooth'
            });
        }
    }

    // Render-Trigger beim Tab-Wechsel
    if (id === 'liste') renderInventoryTable();
    if (id === 'finanzen') renderFinanzen();
    if (id === 'journal') renderJournalTables();
}

// =========================================================
//  DROPDOWNS
// =========================================================
function fillInventarDropdowns() {
    if (!inventarState?.mitglieder) return;

    // Finde alle IDs, die aktuell etwas ausgeliehen haben
    const currentPossessors = new Set();
    ['gewehre','schluessel','kleidung','schiessbekleidung'].forEach(k => {
        (inventarState[k] || []).forEach(i => {
            if (i.Aktueller_Besitzer_ID && i.Aktueller_Besitzer_ID != "0" && i.Aktueller_Besitzer_ID != "") {
                currentPossessors.add(i.Aktueller_Besitzer_ID.toString());
            }
        });
    });

    const sorted = [...inventarState.mitglieder]
      .filter(m => {
          const isAktivPassiv = (m.Status === 'Aktiv' || m.Status === 'Passiv');
          const hasMaterial = currentPossessors.has(m.ID.toString());
          return isAktivPassiv || hasMaterial;
      })
      .sort((a, b) => a.Nachname.localeCompare(b.Nachname));
    
    document.getElementById('select-mitglied').innerHTML =
        '<option value="">-- wählen --</option>' +
        sorted.map(m => {
            let label = `${m.Nachname} ${m.Vorname}`;
            if (m.Status === 'Verstorben') label += ' †';
            else if (m.Status === 'Ehemalig') label += ' (Ehem.)';
            else if (m.Status === 'Passiv') label += ' (Passiv)';
            return `<option value="${m.ID}">${label}</option>`;
        }).join('');

    if (inventarState.config) {
        const zOpts = '<option value="">-- wählen --</option>' +
            inventarState.config.map(c => c.Transaktion_Zustand).filter(v => v)
                .map(v => {
                    const isOk = (v.toLowerCase() === 'ok' || v.toLowerCase() === 'i.o.');
                    return `<option value="${v}" ${isOk ? 'selected' : ''}>${v}</option>`;
                }).join('');
        document.getElementById('select-zustand-abgabe').innerHTML    = zOpts;
        document.getElementById('select-zustand-rueckgabe').innerHTML = zOpts;
    }
    fillInventarKontenDropdown();
    toggleBookingFields(); // Sorgt dafür, dass UI-State zur default action (Verkauf) passt
}

function fillInventarKontenDropdown() {
    let list = window._bhKontenrahmen;
    if (!list || list.length === 0) {
        try {
            const cached = localStorage.getItem('bh_kontenrahmen');
            if (cached) list = JSON.parse(cached);
        } catch (e) {}
    }
    let datalist = document.getElementById('inv-konten-datalist');
    if (!datalist) {
        datalist = document.createElement('datalist');
        datalist.id = 'inv-konten-datalist';
        document.body.appendChild(datalist);
    }
    if (list && list.length > 0) {
        datalist.innerHTML = list.map(k => `<option value="${escapeHtml(k.konto)} | ${escapeHtml(k.bezeichnung)}">`).join('');
    }
}
window.fillInventarKontenDropdown = fillInventarKontenDropdown;

function toggleBookingFields() {
    const action = document.getElementById('select-action').value;
    const isCheckout = action === 'checkout';
    const isVerkauf = action === 'verkauf';
    
    document.getElementById('container-zustand-abgabe').classList.toggle('d-none', !isCheckout && !isVerkauf);
    document.getElementById('container-zustand-rueckgabe').classList.toggle('d-none', isCheckout || isVerkauf);
    
    document.getElementById('container-pfand-einnahme').classList.toggle('d-none', !isCheckout);
    document.getElementById('container-pfand-retour').classList.toggle('d-none', action !== 'checkin');
    document.getElementById('container-verkauf-methode').classList.toggle('d-none', !isVerkauf);
    
    // Konto-Badge bei Verkauf UND bei Ausgabe (Depot) dezent anzeigen
    const kontoContainer = document.getElementById('container-verkauf-konto');
    const labelTitle = document.getElementById('label-verkauf-konto-title');
    const badgeKonto = document.getElementById('badge-verkauf-konto');
    const linkAdjust = document.getElementById('link-fibu-adjust-konto');
    
    const canManageFibu = (typeof userHasRole === 'function' && (userHasRole('kassier') || userHasRole('admin'))) || (window.Perms && (window.Perms.has('buchhaltung.manage') || window.Perms.has('*')));
    if (linkAdjust) linkAdjust.classList.toggle('d-none', !canManageFibu);
    
    if (kontoContainer) {
        kontoContainer.classList.toggle('d-none', !isVerkauf && !isCheckout);
        if (isVerkauf) {
            const savedVerkaufKonto = getInventarDefaultHabenKonto('verkauf');
            if (labelTitle) labelTitle.textContent = 'Ertragskonto (Verkauf):';
            const kDesc = getKontoBezeichnung(savedVerkaufKonto);
            if (badgeKonto) badgeKonto.textContent = `${savedVerkaufKonto}${kDesc ? ' (' + kDesc + ')' : ''}`;
            const lblVerw = document.getElementById('label-verwendungs-konto');
            if (lblVerw) lblVerw.innerText = savedVerkaufKonto;
        } else if (isCheckout) {
            const savedDepotKonto = getInventarDefaultHabenKonto('depot');
            if (labelTitle) labelTitle.textContent = 'Kautionskonto (Passiven):';
            const kDesc = getKontoBezeichnung(savedDepotKonto);
            if (badgeKonto) badgeKonto.textContent = `${savedDepotKonto}${kDesc ? ' (' + kDesc + ')' : ''}`;
        }
    }
    
    document.getElementById('container-verkauf-info-banner')?.classList.toggle('d-none', !isVerkauf);
    
    // Label umschalten für Betrag
    const labelBetrag = document.getElementById('label-betrag');
    if (isVerkauf) {
        labelBetrag.innerText = 'Endpreis für Mitglied CHF';
    } else {
        labelBetrag.innerText = 'Pfandbetrag CHF';
    }
    
    // Beim Verkauf dürfen nur verkäufliche Artikel (Kleidung / Schiessbekleidung) gewählt werden
    const katSel = document.getElementById('select-kategorie');
    if (katSel) {
        Array.from(katSel.options).forEach(opt => {
            const disallowedForSale = isVerkauf && (opt.value === 'gewehr' || opt.value === 'schluessel');
            opt.disabled = disallowedForSale;
        });
        if (isVerkauf && (katSel.value === 'gewehr' || katSel.value === 'schluessel')) {
            katSel.value = 'kleidung';
        }
    }

    updateSubOptions();
}

function getKontoBezeichnung(kontoNum) {
    if (!kontoNum) return '';
    const clean = String(kontoNum).split('|')[0].trim();
    let list = window._bhKontenrahmen;
    if (!list || list.length === 0) {
        try {
            const cached = localStorage.getItem('bh_kontenrahmen');
            if (cached) list = JSON.parse(cached);
        } catch (e) {}
    }
    if (list && list.length > 0) {
        const found = list.find(k => String(k.konto).trim() === clean);
        if (found && found.bezeichnung) return found.bezeichnung;
    }
    const defaults = {
        '8121': 'Kleiderverkauf',
        '3655': 'Verkauf Vereinsinventar',
        '2030': 'Kautionen und Depots',
        '8501': 'Kleidereinkauf'
    };
    return defaults[clean] || '';
}
window.getKontoBezeichnung = getKontoBezeichnung;

function getInventarDefaultHabenKonto(type) {
    const isDepot = (type === 'depot');
    const cfgKey = isDepot ? 'inventar_haben_konto_depot' : 'inventar_haben_konto_verkauf';
    const fallback = isDepot ? '2030' : '8121';

    // 1. Aus Supabase inventory_config (in inventarState.rawConfig)
    if (inventarState?.rawConfig) {
        const found = inventarState.rawConfig.find(c => c.config_key === cfgKey);
        if (found && found.value) return found.value;
    }
    // 2. Aus localStorage
    const storageKey = isDepot ? 'inventar_preferred_haben_konto_depot' : 'inventar_preferred_haben_konto_verkauf';
    const local = localStorage.getItem(storageKey);
    if (local) {
        // Sanity Check: Depot darf kein Ertragskonto 8121/8501 sein
        if (isDepot && (local === '8121' || local === '8501')) {
            localStorage.setItem(storageKey, '2030');
            return '2030';
        }
        return local;
    }

    return fallback;
}
window.getInventarDefaultHabenKonto = getInventarDefaultHabenKonto;

async function fillInventarFibuKontenForm() {
    const vInput = document.getElementById('cfg-inventar-konto-verkauf');
    const dInput = document.getElementById('cfg-inventar-konto-depot');
    if (!vInput || !dInput) return;

    const vkKonto = getInventarDefaultHabenKonto('verkauf');
    const dpKonto = getInventarDefaultHabenKonto('depot');

    const vkDesc = getKontoBezeichnung(vkKonto);
    const dpDesc = getKontoBezeichnung(dpKonto);

    vInput.value = vkDesc ? `${vkKonto} | ${vkDesc}` : vkKonto;
    dInput.value = dpDesc ? `${dpKonto} | ${dpDesc}` : dpKonto;

    // Kontenliste laden falls noch nicht vorhanden
    let list = window._bhKontenrahmen;
    if (!list || list.length === 0) {
        const supa = (typeof getInventarSupabaseClient === 'function') ? getInventarSupabaseClient() : (window.supabaseClient || null);
        if (supa) {
            try {
                const { data } = await supa.from('accounting_accounts').select('konto, bezeichnung, klasse').order('konto');
                if (data && data.length > 0) {
                    list = data;
                    window._bhKontenrahmen = data;
                    try { localStorage.setItem('bh_kontenrahmen', JSON.stringify(data)); } catch (_) {}
                }
            } catch (e) {
                console.warn("Konnte Kontenrahmen nicht laden:", e);
            }
        }
    }

    if (list && list.length > 0) {
        const dlVk = document.getElementById('inv-konten-datalist-verkauf');
        const dlDp = document.getElementById('inv-konten-datalist-depot');
        if (dlVk) {
            dlVk.innerHTML = list
                .filter(k => k.klasse === 'Ertrag' || k.konto.startsWith('3') || k.konto.startsWith('8'))
                .map(k => `<option value="${escapeHtml(k.konto)} | ${escapeHtml(k.bezeichnung)}">`)
                .join('');
        }
        if (dlDp) {
            dlDp.innerHTML = list
                .filter(k => k.klasse === 'Passiven' || k.konto.startsWith('2'))
                .map(k => `<option value="${escapeHtml(k.konto)} | ${escapeHtml(k.bezeichnung)}">`)
                .join('');
        }
    }
}
window.fillInventarFibuKontenForm = fillInventarFibuKontenForm;

async function saveInventarFibuKonten() {
    const vInput = document.getElementById('cfg-inventar-konto-verkauf');
    const dInput = document.getElementById('cfg-inventar-konto-depot');
    if (!vInput || !dInput) return;

    const rawVk = (vInput.value || '').split('|')[0].trim();
    const rawDp = (dInput.value || '').split('|')[0].trim();

    if (!rawVk) {
        await invAlert('Eingabe unvollständig', 'Bitte gib ein gültiges Ertragskonto für den Materialverkauf an (z. B. 8121 oder 3655).', 'warning');
        return;
    }
    if (!rawDp) {
        await invAlert('Eingabe unvollständig', 'Bitte gib ein gültiges Kautionskonto für Depots an (Standard: 2030).', 'warning');
        return;
    }

    const saveAction = async () => {
        const supa = (typeof getInventarSupabaseClient === 'function') ? getInventarSupabaseClient() : (window.supabaseClient || null);
        if (!supa) throw new Error("Supabase-Verbindung nicht verfügbar.");

        // In Supabase bereinigen und neu setzen
        await supa.from('inventory_config').delete().in('config_key', ['inventar_haben_konto_verkauf', 'inventar_haben_konto_depot']);
        const { error } = await supa.from('inventory_config').insert([
            { config_key: 'inventar_haben_konto_verkauf', value: rawVk, sort_order: 1 },
            { config_key: 'inventar_haben_konto_depot', value: rawDp, sort_order: 2 }
        ]);

        if (error) throw error;

        // Lokaler Cache & State
        localStorage.setItem('inventar_preferred_haben_konto_verkauf', rawVk);
        localStorage.setItem('inventar_preferred_haben_konto_depot', rawDp);

        if (inventarState?.rawConfig) {
            inventarState.rawConfig = inventarState.rawConfig.filter(c => c.config_key !== 'inventar_haben_konto_verkauf' && c.config_key !== 'inventar_haben_konto_depot');
            inventarState.rawConfig.push({ config_key: 'inventar_haben_konto_verkauf', value: rawVk, sort_order: 1 });
            inventarState.rawConfig.push({ config_key: 'inventar_haben_konto_depot', value: rawDp, sort_order: 2 });
        }

        // Buchungsmasken-Badges aktualisieren
        if (typeof toggleBookingFields === 'function') {
            toggleBookingFields();
        }

        await invAlert(
            'Konten gespeichert',
            `Die Standardkonten wurden erfolgreich gespeichert:\n\n• Materialverkauf (Ertrag): ${rawVk} (${getKontoBezeichnung(rawVk)})\n• Kautionen & Depots (Passiven): ${rawDp} (${getKontoBezeichnung(rawDp)})`,
            'info'
        );
    };

    if (window.UIButtonKit && typeof window.UIButtonKit.withLoading === 'function') {
        await window.UIButtonKit.withLoading('#btn-save-inv-fibu-konten', saveAction);
    } else {
        await saveAction();
    }
}
window.saveInventarFibuKonten = saveInventarFibuKonten;

function updateSubOptions() {
    if (!inventarState) return;
    const kat    = document.getElementById('select-kategorie').value;
    const action = document.getElementById('select-action').value;
    const mitgliedId = document.getElementById('select-mitglied').value;
    const keyMap = { "gewehr":"gewehre","schluessel":"schluessel",
                     "kleidung":"kleidung","schiessbekleidung":"schiessbekleidung" };
    const items  = inventarState[keyMap[kat]] || [];

    // --- UX-HIGHLIGHT: Ausgeliehenes Material des Mitglieds anzeigen ---
    const containerHoldings = document.getElementById('container-mitglied-ausleihen');
    if (containerHoldings) {
        if (action === 'checkin' && mitgliedId) {
            let memberItems = [];
            const allKeyMap = { "gewehr":"gewehre","schluessel":"schluessel",
                                "kleidung":"kleidung","schiessbekleidung":"schiessbekleidung" };
            Object.keys(allKeyMap).forEach(k => {
                (inventarState[allKeyMap[k]] || []).forEach(item => {
                    if (item.Aktueller_Besitzer_ID && String(item.Aktueller_Besitzer_ID) === String(mitgliedId) && (item.Status || '').toLowerCase() !== 'verkauft') {
                        memberItems.push({ kat: k, item: item, label: getItemLabel(k, item) });
                    }
                });
            });

            if (memberItems.length === 0) {
                containerHoldings.className = 'mb-3';
                containerHoldings.innerHTML = `
                    <div class="alert alert-info py-2 px-3 small mb-0 border-0 rounded-3 shadow-xs">
                        <i class="fas fa-check-circle me-1 text-success"></i>Dieses Mitglied hat aktuell <b>keine offenen Ausleihen</b>.
                    </div>`;
            } else {
                containerHoldings.className = 'mb-3';
                containerHoldings.innerHTML = `
                    <div class="card border border-primary border-opacity-25 shadow-xs p-2.5 rounded-3 bg-white">
                        <div class="d-flex justify-content-between align-items-center mb-1 pb-1 border-bottom">
                            <span class="small fw-bold text-primary">
                                <i class="fas fa-box-open me-1"></i>Aktuell ausgeliehen (${memberItems.length}):
                            </span>
                            ${memberItems.length > 1 ? `
                            <button type="button" class="btn btn-xs btn-outline-primary fw-bold py-0.5 px-2 inv-quick-btn" 
                                    onclick="addAllMemberItemsToReturnCart('${mitgliedId}')" style="font-size: 11px;">
                                <i class="fas fa-bolt me-1" aria-hidden="true"></i>Alle retournieren
                            </button>` : ''}
                        </div>
                        <div class="list-group list-group-flush">
                            ${memberItems.map(m => {
                                const openPfand = (inventarState?.pfand || []).find(p => 
                                    String(p.Mitglied_ID) === String(mitgliedId) && 
                                    String(p.Inventar_ID) === String(m.item.ID) && 
                                    (p.Status||'').toLowerCase() === 'offen'
                                );
                                const pfandInfo = openPfand ? `CHF ${parseFloat(openPfand.Betrag).toFixed(2)} (${openPfand.Zahlungsart||'Bar'})` : (m.item.Depotbetrag ? `CHF ${parseFloat(m.item.Depotbetrag).toFixed(2)}` : 'Kein Pfand');
                                const isInCart = warenkorb.some(w => w.itemId.toString() === m.item.ID.toString() && w.kategorie === m.kat);
                                return `
                                <div class="d-flex justify-content-between align-items-center py-1.5 small border-bottom border-light">
                                    <div>
                                        <span class="badge bg-secondary me-1 text-uppercase" style="font-size: 9px;">${m.kat}</span>
                                        <strong>${m.label}</strong>
                                        <div class="text-muted" style="font-size: 10px;">Pfand: <span class="fw-semibold text-dark">${pfandInfo}</span></div>
                                    </div>
                                    <button type="button" class="btn btn-sm ${isInCart ? 'btn-success disabled' : 'btn-outline-primary'} py-0 px-2 inv-quick-btn" 
                                            style="font-size: 11px;" 
                                            onclick="quickSelectMemberItem('${m.kat}', '${m.item.ID}')">
                                        ${isInCart ? '✓ Im Korb' : '📥 Wählen'}
                                    </button>
                                </div>`;
                            }).join('')}
                        </div>
                    </div>`;
            }
        } else {
            containerHoldings.className = 'd-none mb-3';
            containerHoldings.innerHTML = '';
        }
    }

    // Sortierung: Bei Rückgabe die Gegenstände dieses Mitglieds ganz oben anzeigen!
    const sortedItems = [...items].sort((a, b) => {
        if (action === 'checkin' && mitgliedId) {
            const aMine = String(a.Aktueller_Besitzer_ID) === String(mitgliedId);
            const bMine = String(b.Aktueller_Besitzer_ID) === String(mitgliedId);
            if (aMine && !bMine) return -1;
            if (!aMine && bMine) return 1;
        }
        return 0;
    });

    document.getElementById('select-gegenstand').innerHTML = sortedItems.map(i => {
        const isVerkauft = (i.Status || '').toLowerCase() === 'verkauft';
        const isMine = action === 'checkin' && mitgliedId && String(i.Aktueller_Besitzer_ID) === String(mitgliedId);
        const isOut = (i.Aktueller_Besitzer_ID &&
                      i.Aktueller_Besitzer_ID.toString() !== "0" &&
                      i.Aktueller_Besitzer_ID.toString() !== "") || isVerkauft;
        const isInCart = warenkorb.some(w => w.itemId.toString() === i.ID.toString() && w.kategorie === kat);
        
        // Verkauf und Checkout sind blockiert wenn isOut oder isVerkauft, Checkin nur wenn !isOut bzw. !isVerkauft
        const disabled = ((action === 'checkout' || action === 'verkauf') && isOut) || 
                         (action === 'checkin' && (!isOut || isVerkauft)) || 
                         isInCart;
        // Bei Rückgabe: nur Items des gewählten Mitglieds aktivieren
        const wrongOwner = action === 'checkin' && isOut && !isVerkauft && mitgliedId && !isMine;
        const label = getItemLabel(kat, i);
        
        let statusIcon = isVerkauft ? '❌ (Verkauft)' : (isOut ? (isMine ? '⭐ (Bei Mitglied)' : '🔴') : '🟢');
        if (isInCart) statusIcon = '🛒';

        return `<option value="${i.ID}" ${isMine ? 'class="fw-bold text-primary"' : ''}
            ${(disabled || wrongOwner) ? 'disabled style="color:#ccc"' : ''}>
            ${label} ${statusIcon}
        </option>`;
    }).join('');
    
    // Initial den Betrag laden (Kaufpreis bei Verkauf ODER Depotbetrag bei Ausleihe)
    onGegenstandSelect();
}

window.quickSelectMemberItem = function(kat, itemId) {
    document.getElementById('select-kategorie').value = kat;
    updateSubOptions();
    document.getElementById('select-gegenstand').value = itemId;
    onGegenstandSelect();
};

window.addAllMemberItemsToReturnCart = function(mitgliedId) {
    const allKeyMap = { "gewehr":"gewehre","schluessel":"schluessel",
                        "kleidung":"kleidung","schiessbekleidung":"schiessbekleidung" };
    let addedCount = 0;
    const unpaidWarnings = [];
    Object.keys(allKeyMap).forEach(k => {
        (inventarState[allKeyMap[k]] || []).forEach(item => {
            if (item.Aktueller_Besitzer_ID && String(item.Aktueller_Besitzer_ID) === String(mitgliedId) && (item.Status || '').toLowerCase() !== 'verkauft') {
                const itemId = item.ID.toString();
                if (!warenkorb.some(w => w.itemId.toString() === itemId && w.kategorie === k)) {
                    const label = getItemLabel(k, item);
                    const openPfand = (inventarState?.pfand || []).find(p => 
                        String(p.Mitglied_ID) === String(mitgliedId) && 
                        String(p.Inventar_ID) === String(itemId) && 
                        (p.Status||'').toLowerCase() === 'offen'
                    );
                    let pfand = 0;
                    let retourFlag = 'Nein';
                    let retourMethode = 'Bar';
                    if (openPfand && parseFloat(openPfand.Betrag) > 0) {
                        const invUnpaid = Boolean(openPfand.invoice_id) && String(openPfand.Invoice_Status || '').toLowerCase() !== 'bezahlt';
                        if (invUnpaid) {
                            unpaidWarnings.push(`${label} (${openPfand.invoice_id})`);
                        } else {
                            pfand = parseFloat(openPfand.Betrag);
                            retourFlag = 'Ja';
                            const art = (openPfand.Zahlungsart || '').toLowerCase();
                            if (art.includes('twint')) retourMethode = 'Twint';
                            else if (art.includes('einzahlungsschein') || art.includes('rechnung')) retourMethode = 'Banküberweisung';
                        }
                    }
                    warenkorb.push({
                        itemId: itemId,
                        kategorie: k,
                        label: label,
                        zustandAbgabe: 'i.O.',
                        zustandRueckgabe: 'i.O.',
                        pfandBetrag: pfand,
                        pfandEinnahme: 'Nein',
                        pfandMethode: null,
                        pfandRetour: retourFlag,
                        pfandRetourMethode: retourMethode,
                        verkaufMethode: null
                    });
                    addedCount++;
                }
            }
        });
    });
    if (addedCount > 0) {
        renderWarenkorb();
        updateSubOptions();
    }
    if (unpaidWarnings.length > 0) {
        invAlert(
            'Unbezahlte Depot-Rechnung',
            `Für folgende Artikel ist noch eine unbezahlte Depot-Rechnung offen:<br><strong>${unpaidWarnings.map(invEscapeHtml).join('<br>')}</strong><br><br>Es wird daher <strong>keine Pfand-Rückerstattung</strong> vorselektiert. Bitte storniere die offene Rechnung im Modul «Rechnungen», falls kein Geld eingegangen ist.`,
            'warning'
        );
    }
};

function onGegenstandSelect() {
    const action = document.getElementById('select-action').value;
    const kat = document.getElementById('select-kategorie').value;
    const itemId = document.getElementById('select-gegenstand').value;
    const sponsorHintEl = document.getElementById('inv-verkauf-sponsoring-hint');
    if (!itemId) {
        if (sponsorHintEl) sponsorHintEl.className = 'd-none';
        return;
    }

    const keyMap = { "gewehr":"gewehre","schluessel":"schluessel",
                     "kleidung":"kleidung","schiessbekleidung":"schiessbekleidung" };
    const item = (inventarState[keyMap[kat]] || []).find(i => i.ID.toString() === itemId.toString());
    
    if (item) {
        if (action === 'verkauf') {
            // 1. Verkauf: Verkaufspreis (Mitgliederpreis) vorblenden, sonst Kaufpreis
            let preisRaw = item.Verkaufspreis || item.selling_price || item.Kaufpreis || item.Preis || item.kaufpreis || 0;
            const rawSponsor = item.Sponsoring !== undefined && item.Sponsoring !== null && item.Sponsoring !== '' ? item.Sponsoring : item.discount_amount;
            if (preisRaw && preisRaw !== "") {
                const preis = parseFloat(preisRaw.toString().replace("'", "").replace("CHF", "").trim());
                if (!isNaN(preis) && preis > 0) {
                    document.getElementById('pfand-betrag').value = preis.toFixed(2);
                    if (sponsorHintEl) {
                        const sponsorNum = parseFloat(rawSponsor) || 0;
                        if (sponsorNum > 0) {
                            const rawKatalog = item.Katalogpreis || item.retail_price || (item.Kaufpreis ? parseFloat(item.Kaufpreis) : (preis + sponsorNum));
                            const sponsorTitle = (item.Sponsor_Firma || item.sponsor_company || 'Sponsoring Beitrag').trim();
                            sponsorHintEl.className = 'small text-danger fw-semibold mt-1 d-block';
                            sponsorHintEl.innerHTML = `<i class="fas fa-handshake me-1"></i>Verkaufspreis gerundet CHF ${parseFloat(rawKatalog).toFixed(2)} abzgl. ${escapeHtml(sponsorTitle)} -CHF ${sponsorNum.toFixed(2)} = <strong>Endpreis für Mitglied CHF ${preis.toFixed(2)}</strong>`;
                        } else {
                            sponsorHintEl.className = 'd-none';
                        }
                    }
                    return;
                }
            }
            if (sponsorHintEl) sponsorHintEl.className = 'd-none';
        } else {
            if (sponsorHintEl) sponsorHintEl.className = 'd-none';
        }
        if (action === 'checkout') {
            // 2. Ausleihe (Option B): Depotbetrag vorblenden
            let depotRaw = item.Depotbetrag || item.Depot || item.depot || item.Pfandbetrag || item.Pfand || 0;
            if (depotRaw && depotRaw !== "") {
                const depot = parseFloat(depotRaw.toString().replace("'", "").replace("CHF", "").trim());
                if (!isNaN(depot) && depot > 0) {
                    document.getElementById('pfand-betrag').value = depot.toFixed(2);
                    return;
                }
            }
            document.getElementById('pfand-betrag').value = '';
            document.getElementById('pfand-betrag').placeholder = 'Pfandbetrag z.B. 50.00';
            return;
        } else if (action === 'checkin') {
            // 3. Rückgabe: Ausschliesslich effektiv bezahltes offenes Pfand aus inventory_deposits verwenden
            const mitgliedId = document.getElementById('select-mitglied').value;
            const retSelect = document.getElementById('pfand-retour');
            const openPfand = (inventarState?.pfand || []).find(p => 
                String(p.Mitglied_ID) === String(mitgliedId) && 
                String(p.Inventar_ID) === String(itemId) && 
                (p.Status || '').toLowerCase() === 'offen'
            );
            if (openPfand && parseFloat(openPfand.Betrag) > 0) {
                const invUnpaid = Boolean(openPfand.invoice_id) && String(openPfand.Invoice_Status || '').toLowerCase() !== 'bezahlt';
                if (invUnpaid) {
                    document.getElementById('pfand-betrag').value = '0.00';
                    if (retSelect) retSelect.value = 'Nein';
                    if (sponsorHintEl) {
                        sponsorHintEl.className = 'small text-warning-emphasis bg-warning-subtle border border-warning rounded p-2 mt-1 d-block';
                        sponsorHintEl.innerHTML = `<i class="fas fa-exclamation-triangle me-1"></i>Offene Depot-Rechnung <strong>${invEscapeHtml(openPfand.invoice_id)}</strong> ist noch nicht bezahlt – keine Pfand-Rückzahlung möglich.`;
                    }
                    return;
                }
                document.getElementById('pfand-betrag').value = parseFloat(openPfand.Betrag).toFixed(2);
                if (retSelect) {
                    const art = (openPfand.Zahlungsart || '').toLowerCase();
                    if (art.includes('twint')) retSelect.value = 'Twint';
                    else if (art.includes('einzahlungsschein') || art.includes('rechnung')) retSelect.value = 'Banküberweisung';
                    else retSelect.value = 'Bar';
                }
                return;
            }
            if (retSelect) retSelect.value = 'Nein';
        }
    }
    document.getElementById('pfand-betrag').value = '';
}

function onPfandEinnahmeChange(val) {
    const pInput = document.getElementById('pfand-betrag');
    if (!pInput) return;
    if (val === 'Nein') {
        pInput.classList.remove('is-invalid');
    } else {
        if (!pInput.value || parseFloat(pInput.value) <= 0) {
            pInput.placeholder = 'Pfandbetrag z.B. 50.00';
            pInput.focus();
        }
    }
}
window.onPfandEinnahmeChange = onPfandEinnahmeChange;

function showJournalConfirmationAlert(message) {
    const journalSection = document.getElementById('inv-section-journal');
    if (!journalSection) return;

    // Bestehenden Alert entfernen falls vorhanden
    const oldAlert = journalSection.querySelector('.journal-booking-alert');
    if (oldAlert) oldAlert.remove();

    const alertHtml = `
        <div class="alert alert-success alert-dismissible fade show mb-4 shadow-sm border-start border-success border-4 journal-booking-alert animate__animated animate__fadeInDown" role="alert" style="border-radius: 8px;">
            <div class="d-flex align-items-center justify-content-between flex-wrap gap-2">
                <div class="d-flex align-items-center">
                    <i class="fas fa-check-circle me-3 text-success" style="font-size: 1.5rem;"></i>
                    <div>
                        <h6 class="alert-heading fw-bold mb-1" style="font-size: 1rem; color: #198754;">Buchung erfolgreich durchgeführt!</h6>
                        <p class="mb-0 small text-dark">${message} Bitte überprüfe die Buchung kurz unten in der Liste.</p>
                    </div>
                </div>
                <button type="button" class="btn btn-sm btn-success fw-bold px-3 py-1.5" data-bs-dismiss="alert" style="border-radius: 6px;">✓ Verstanden</button>
            </div>
        </div>
    `;
    
    // Ganz oben einfügen
    journalSection.insertAdjacentHTML('afterbegin', alertHtml);
}

// =========================================================
//  INVENTAR EXPORT & PRINT ENGINE (SheetJS & Native Print)
// =========================================================
function formatChfNum(val) {
    if (val === null || val === undefined || val === '') return '';
    const n = parseFloat(val);
    return isNaN(n) ? '' : n.toFixed(2);
}

function getCategoryExportRows(targetKey, onlyFiltered = false) {
    if (!inventarState) return [];
    const catMap = {
        'Inventar_Kleidung': { key: 'kleidung', name: 'Vereinskleidung' },
        'Inventar_Schluessel': { key: 'schluessel', name: 'Schlüssel' },
        'Inventar_Gewehre': { key: 'gewehre', name: 'Gewehre' },
        'Inventar_Schiessbekleidung': { key: 'schiessbekleidung', name: 'Schiessbekleidung' },
        'kleidung': { key: 'kleidung', name: 'Vereinskleidung' },
        'schluessel': { key: 'schluessel', name: 'Schlüssel' },
        'gewehre': { key: 'gewehre', name: 'Gewehre' },
        'schiessbekleidung': { key: 'schiessbekleidung', name: 'Schiessbekleidung' }
    };
    const catInfo = catMap[targetKey];
    if (!catInfo) return [];
    const items = (onlyFiltered && Array.isArray(window._lastFilteredInventoryItems))
        ? window._lastFilteredInventoryItems
        : (inventarState[catInfo.key] || []);

    if (catInfo.key === 'kleidung') {
        return items.map(r => ({
            'ID': r.ID || '',
            'Typ': r.Typ || '',
            'Modell': r.Modell || '',
            'Hersteller': r.Hersteller || '',
            'Grösse': r.Groesse || '',
            'Kaufdatum': r.Kaufdatum ? formatCH(r.Kaufdatum) : '',
            'Verkaufspreis gerundet CHF': formatChfNum(r.Katalogpreis),
            'Sponsoring Beitrag CHF': formatChfNum(r.Sponsoring),
            'Sponsor-Firma': r.Sponsor_Firma || '',
            'Endpreis für Mitglied CHF': formatChfNum(r.Verkaufspreis),
            'Total Einstandspreis CHF': formatChfNum(r.Kaufpreis),
            'Einstandspreis Material CHF': formatChfNum(r.Grundpreis),
            'Einstandspreis Druck CHF': formatChfNum(r.Veredelung),
            'Depot CHF': formatChfNum(r.Depotbetrag),
            'Status': r.Status || 'Im Lager',
            'Aktueller Besitzer': getInventarNameFromId(r.Aktueller_Besitzer_ID)
        }));
    }
    if (catInfo.key === 'schluessel') {
        return items.map(r => ({
            'ID': r.ID || '',
            'Bezeichnung': r.Bezeichnung || '',
            'Schlüsselnummer': r.Nummer || '',
            'Depot CHF': formatChfNum(r.Depotbetrag),
            'Status': r.Status || 'Im Lager',
            'Aktueller Besitzer': getInventarNameFromId(r.Aktueller_Besitzer_ID)
        }));
    }
    if (catInfo.key === 'gewehre') {
        return items.map(r => ({
            'ID': r.ID || '',
            'Hersteller': r.Hersteller || '',
            'Modell': r.Modell || '',
            'Laufnummer': r.Laufnummer || '',
            'Diopter': r.Diopter || '',
            'Ringkorn': r.Ringkorn || '',
            'Schaft': r.Schaft || '',
            'Zubehör': r.Zubehoer || '',
            'Spezielles': r.Spezielles || '',
            'Distanz': r.Distanz || '',
            'Eigentümer': getInventarNameFromId(r.Eigentümer_ID),
            'Gespendet von': getInventarNameFromId(r.Gespendet_ID),
            'Spender-/Kaufjahr': r.Kauf_Spender_Jahr || '',
            'Verkäufer': getInventarNameFromId(r.Verkaeufer_ID),
            'Total Einstandspreis CHF': formatChfNum(r.Kaufpreis),
            'Depot CHF': formatChfNum(r.Depotbetrag),
            'Status': r.Status || 'Im Lager',
            'Aktueller Besitzer': getInventarNameFromId(r.Aktueller_Besitzer_ID)
        }));
    }
    if (catInfo.key === 'schiessbekleidung') {
        return items.map(r => ({
            'ID': r.ID || '',
            'Typ': r.Typ || '',
            'Modell': r.Modell || '',
            'Hersteller': r.Hersteller || '',
            'Grösse': r.Groesse || '',
            'Kaufdatum': r.Kaufdatum ? formatCH(r.Kaufdatum) : '',
            'Sponsor-Firma': r.Sponsor_Firma || '',
            'Total Einstandspreis CHF': formatChfNum(r.Kaufpreis),
            'Depot CHF': formatChfNum(r.Depotbetrag),
            'Status': r.Status || 'Im Lager',
            'Aktueller Besitzer': getInventarNameFromId(r.Aktueller_Besitzer_ID)
        }));
    }
    return [];
}

window.exportInventarExcel = function(scope = 'current') {
    if (typeof XLSX === 'undefined') {
        invAlert('Bibliothek fehlt', 'SheetJS (XLSX) Bibliothek ist im Portal nicht verfügbar.', 'danger');
        return;
    }
    if (!inventarState) {
        invAlert('Keine Daten', 'Keine Inventardaten geladen.', 'warning');
        return;
    }

    const todayStr = new Date().toISOString().slice(0, 10);
    const wb = XLSX.utils.book_new();

    const catLabels = {
        'Inventar_Kleidung': 'Vereinskleidung',
        'Inventar_Schluessel': 'Schlüssel',
        'Inventar_Gewehre': 'Gewehre',
        'Inventar_Schiessbekleidung': 'Schiessbekleidung'
    };

    if (scope === 'filtered' || scope === 'current') {
        const currentTarget = document.getElementById('filter-liste')?.value || 'Inventar_Kleidung';
        if (currentTarget === 'Personendaten') {
            invAlert('Hinweis', 'Mitglieder-Export steht direkt im Modul «Mitglieder» zur Verfügung.', 'info');
            return;
        }
        const isFiltered = (scope === 'filtered');
        const rows = getCategoryExportRows(currentTarget, isFiltered);
        if (rows.length === 0) {
            invAlert('Keine Datensätze', isFiltered ? 'Keine Datensätze entsprechen deiner aktuellen Filterung.' : 'Keine Datensätze in dieser Kategorie vorhanden.', 'warning');
            return;
        }
        const baseName = (catLabels[currentTarget] || 'Bestand').slice(0, 20);
        const sheetName = (isFiltered ? `${baseName}_Filter` : baseName).slice(0, 31);
        const ws = XLSX.utils.json_to_sheet(rows);
        XLSX.utils.book_append_sheet(wb, ws, sheetName);
        XLSX.writeFile(wb, `Inventar_${sheetName}_${todayStr}.xlsx`);
    } else {
        const categories = [
            { key: 'Inventar_Kleidung', name: 'Vereinskleidung' },
            { key: 'Inventar_Schluessel', name: 'Schlüssel' },
            { key: 'Inventar_Gewehre', name: 'Gewehre' },
            { key: 'Inventar_Schiessbekleidung', name: 'Schiessbekleidung' }
        ];

        let totalExported = 0;
        categories.forEach(c => {
            const rows = getCategoryExportRows(c.key, false);
            if (rows.length > 0) {
                const ws = XLSX.utils.json_to_sheet(rows);
                XLSX.utils.book_append_sheet(wb, ws, c.name.slice(0, 31));
                totalExported += rows.length;
            }
        });

        if (totalExported === 0) {
            invAlert('Keine Datensätze', 'Keine Inventargegenstände zum Exportieren vorhanden.', 'warning');
            return;
        }
        XLSX.writeFile(wb, `Vereinsinventar_Gesamtbestand_${todayStr}.xlsx`);
    }
};

window.printInventarBestand = function(scope = 'current') {
    if (!inventarState) {
        invAlert('Keine Daten', 'Keine Inventardaten vorhanden.', 'warning');
        return;
    }

    const catLabels = {
        'Inventar_Kleidung': 'Vereinskleidung',
        'Inventar_Schluessel': 'Schlüssel',
        'Inventar_Gewehre': 'Gewehre',
        'Inventar_Schiessbekleidung': 'Schiessbekleidung'
    };

    const categoriesToPrint = [];
    if (scope === 'filtered' || scope === 'current') {
        const currentTarget = document.getElementById('filter-liste')?.value || 'Inventar_Kleidung';
        if (currentTarget === 'Personendaten') {
            invAlert('Hinweis', 'Druckfunktion für Mitglieder befindet sich im Modul «Mitglieder».', 'info');
            return;
        }
        const isFiltered = (scope === 'filtered');
        categoriesToPrint.push({
            key: currentTarget,
            label: (catLabels[currentTarget] || currentTarget) + (isFiltered ? ' (Gefiltert)' : ''),
            isFiltered: isFiltered
        });
    } else {
        categoriesToPrint.push(
            { key: 'Inventar_Kleidung', label: 'Vereinskleidung', isFiltered: false },
            { key: 'Inventar_Schluessel', label: 'Schlüssel', isFiltered: false },
            { key: 'Inventar_Gewehre', label: 'Gewehre', isFiltered: false },
            { key: 'Inventar_Schiessbekleidung', label: 'Schiessbekleidung', isFiltered: false }
        );
    }

    const todayDate = new Date().toLocaleDateString('de-CH');
    const todayTime = new Date().toLocaleTimeString('de-CH', { hour: '2-digit', minute: '2-digit' });

    let sectionsHtml = '';
    let totalItems = 0;
    let totalLager = 0;
    let totalAusleihe = 0;

    categoriesToPrint.forEach(cat => {
        const rows = getCategoryExportRows(cat.key, Boolean(cat.isFiltered));
        if (rows.length === 0) return;

        totalItems += rows.length;
        const lagerCount = rows.filter(r => (r.Status || '').toLowerCase().includes('lager')).length;
        const ausleiheCount = rows.filter(r => (r.Status || '').toLowerCase().includes('ausgegeben') || (r.Status || '').toLowerCase().includes('ausleihe')).length;
        totalLager += lagerCount;
        totalAusleihe += ausleiheCount;

        const headers = Object.keys(rows[0]);

        sectionsHtml += `
            <div class="category-section mb-4">
                <div class="section-header d-flex justify-content-between align-items-center mb-2 pb-1 border-bottom">
                    <h5 class="fw-bold mb-0 text-primary">${cat.label}</h5>
                    <span class="badge bg-light text-dark border">${rows.length} Gegenstände (${lagerCount} im Lager, ${ausleiheCount} ausgegeben)</span>
                </div>
                <table class="print-table mb-4">
                    <thead>
                        <tr>
                            ${headers.map(h => `<th class="${h.includes('CHF') ? 'text-end' : ''}">${h}</th>`).join('')}
                        </tr>
                    </thead>
                    <tbody>
                        ${rows.map(r => `
                            <tr>
                                ${headers.map(h => {
                                    const val = r[h] !== undefined && r[h] !== null ? r[h] : '';
                                    if (h === 'Status') {
                                        const badgeClass = String(val).toLowerCase().includes('lager') ? 'status-lager' : (String(val).toLowerCase().includes('aus') ? 'status-ausleihe' : 'status-other');
                                        return `<td><span class="status-badge ${badgeClass}">${val}</span></td>`;
                                    }
                                    if (h.includes('CHF')) {
                                        return `<td class="text-end font-monospace">${val ? (h.includes('Sponsoring') ? '-CHF ' : 'CHF ') + val : '-'}</td>`;
                                    }
                                    return `<td>${invEscapeHtml(val || '-')}</td>`;
                                }).join('')}
                            </tr>
                        `).join('')}
                    </tbody>
                </table>
            </div>
        `;
    });

    if (totalItems === 0) {
        invAlert('Keine Datensätze', 'Keine Datensätze zum Drucken vorhanden.', 'warning');
        return;
    }

    const printWin = window.open('', '_blank', 'width=1150,height=850');
    if (!printWin) {
        invAlert('Popup blockiert', 'Popup-Fenster wurde vom Browser blockiert. Bitte erlaube Popups für diese Seite.', 'warning');
        return;
    }
    printWin.opener = null;

    printWin.document.write(`
        <!DOCTYPE html>
        <html lang="de">
        <head>
            <meta charset="UTF-8">
            <title>Inventarbestand - Sportschützen Muhen</title>
            <link href="https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/css/bootstrap.min.css" rel="stylesheet" integrity="sha384-QWTKZyjpPEjISv5WaRU9OFeRpok6YctnYmDr5pNlyT2bRjXh0JMhjY6hW+ALEwIH" crossorigin="anonymous">
            <style>
                @page { size: A4 landscape; margin: 10mm; }
                body {
                    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif;
                    font-size: 11px;
                    color: #1e293b;
                    background: #fff;
                    padding: 10px;
                }
                .print-header {
                    border-bottom: 2px solid #0f3a5d;
                    padding-bottom: 10px;
                    margin-bottom: 15px;
                }
                .print-logo-title {
                    font-size: 1.4rem;
                    font-weight: 800;
                    color: #0f3a5d;
                    letter-spacing: -0.5px;
                }
                .kpi-box {
                    background: #f8fafc;
                    border: 1px solid #e2e8f0;
                    border-radius: 6px;
                    padding: 6px 12px;
                    text-align: center;
                }
                .kpi-box .val {
                    font-size: 1.1rem;
                    font-weight: 700;
                    color: #0f3a5d;
                }
                .kpi-box .lbl {
                    font-size: 10px;
                    color: #64748b;
                    text-transform: uppercase;
                }
                .print-table {
                    width: 100%;
                    border-collapse: collapse;
                    font-size: 10px;
                }
                .print-table th {
                    background-color: #f1f5f9;
                    color: #334155;
                    font-weight: 700;
                    padding: 5px 6px;
                    border: 1px solid #cbd5e1;
                    white-space: nowrap;
                }
                .print-table td {
                    padding: 4px 6px;
                    border: 1px solid #e2e8f0;
                    vertical-align: middle;
                }
                .print-table tr:nth-child(even) td {
                    background-color: #f8fafc;
                }
                .status-badge {
                    display: inline-block;
                    padding: 1px 6px;
                    border-radius: 4px;
                    font-size: 9px;
                    font-weight: 600;
                }
                .status-lager { background: #dcfce7; color: #166534; }
                .status-ausleihe { background: #fef3c7; color: #92400e; }
                .status-other { background: #f1f5f9; color: #475569; }
                @media print {
                    .no-print { display: none !important; }
                    body { padding: 0; }
                    .category-section { page-break-inside: auto; }
                    tr { page-break-inside: avoid; }
                }
            </style>
        </head>
        <body>
            <div class="print-header d-flex justify-content-between align-items-center">
                <div>
                    <div class="print-logo-title">Sportschützen Muhen</div>
                    <div class="text-muted" style="font-size: 12px; font-weight: 600;">Vereinsinventar – Bestandsliste</div>
                    <div class="text-muted" style="font-size: 10px;">Stichtag: ${todayDate} um ${todayTime} Uhr</div>
                </div>
                <div class="d-flex gap-2">
                    <div class="kpi-box"><div class="val">${totalItems}</div><div class="lbl">Total Artikel</div></div>
                    <div class="kpi-box"><div class="val text-success">${totalLager}</div><div class="lbl">Im Lager</div></div>
                    <div class="kpi-box"><div class="val text-warning">${totalAusleihe}</div><div class="lbl">Ausgegeben</div></div>
                </div>
            </div>

            <div class="no-print mb-3 text-end">
                <button class="btn btn-primary btn-sm px-3 fw-bold" onclick="window.print()">
                    🖨️ Jetzt drucken / Als PDF speichern
                </button>
                <button class="btn btn-outline-secondary btn-sm px-3 ms-2" onclick="window.close()">
                    Schliessen
                </button>
            </div>

            ${sectionsHtml}

            <script>
                window.onload = function() {
                    setTimeout(function() {
                        window.print();
                    }, 300);
                };
            </script>
        </body>
        </html>
    `);
    printWin.document.close();
};
