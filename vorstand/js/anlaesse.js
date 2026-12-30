/**
 * anlaesse.js
 * Modul: ANLÄSSE & Controlling (Native Supabase Integration)
 * Projektauftrag Punkte 12–17:
 * - Mengenrechner & Artikelplanung
 * - Bestellwesen & Lieferanten
 * - Checklisten & Vorbereitung (6 Phasen)
 * - Helfer / Stände & Schichten mit Bestätigung
 * - Vorlagenverwaltung & Duplizierung (create_event_from_template)
 * - Event-Controlling & Marge (v_event_controlling)
 */

window.AnlaesseModule = (function () {
    // ─────────────────────────────────────────────────────────────
    // STATE
    // ─────────────────────────────────────────────────────────────
    const state = {
        events: [],
        activeEventId: null,
        items: [],
        orders: [],
        checklists: [],
        shifts: [],
        shiftAssignments: [],
        controlling: null,
        activeTab: 'events',       // 'events', 'items', 'orders', 'checklists', 'shifts', 'controlling'
        shiftViewMode: 'aplano',   // 'aplano' (Matrix Timeline) oder 'cards' (Karten-Liste)
        filterCategory: 'all',
        filterStatus: 'all',
        filterPhase: 'all',
        searchQuery: '',
        isLoading: false,
        isRecalculating: false
    };

    function getClient() {
        if (typeof window.getSupabaseClient === 'function') {
            return window.getSupabaseClient();
        }
        return window.supabaseClient || null;
    }

    // ─────────────────────────────────────────────────────────────
    // FORMATIERUNG & UTILS
    // ─────────────────────────────────────────────────────────────
    function formatCHF(num) {
        const val = parseFloat(num) || 0;
        return 'CHF ' + val.toLocaleString('de-CH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    }

    function formatDate(dateStr) {
        if (!dateStr) return '–';
        const parts = dateStr.split('-');
        if (parts.length === 3) {
            return `${parts[2]}.${parts[1]}.${parts[0]}`;
        }
        return dateStr;
    }

    function formatTime(timeStr) {
        if (!timeStr) return '';
        return timeStr.substring(0, 5);
    }

    function escapeHtml(str) {
        if (str === null || str === undefined) return '';
        return String(str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#039;');
    }

    function ensureAnlaesseStylesOnce() {
        if (document.getElementById('anlaesse-responsive-styles')) return;
        const style = document.createElement('style');
        style.id = 'anlaesse-responsive-styles';
        style.textContent = `
            #view-anlaesse .anlaesse-wrapper {
                container: anlaesse-workspace / inline-size;
            }
            #view-anlaesse .custom-tabs {
                scroll-snap-type: inline proximity;
                scrollbar-width: none;
            }
            #view-anlaesse .custom-tabs::-webkit-scrollbar {
                display: none;
            }
            #view-anlaesse .custom-tabs .nav-link {
                scroll-snap-align: start;
            }
            #view-anlaesse .anl-icon-circle {
                flex-shrink: 0;
            }
            #view-anlaesse .anl-icon-btn {
                min-width: 28px;
                min-height: 28px;
                display: inline-flex;
                align-items: center;
                justify-content: center;
            }
            #view-anlaesse .anl-compact-btn {
                min-height: 28px;
                display: inline-flex;
                align-items: center;
                justify-content: center;
            }
            #view-anlaesse .modal-dialog-scrollable {
                max-height: calc(100dvh - 1rem);
            }
            #view-anlaesse .modal-body {
                overscroll-behavior-y: contain;
                scroll-padding-bottom: 4rem;
            }
            #view-anlaesse .anl-modal-actions {
                padding-bottom: max(0.25rem, env(safe-area-inset-bottom, 0px));
            }
            @media (max-width: 1199.98px) {
                #view-anlaesse #anl-table-items { min-width: 980px; }
                #view-anlaesse #anl-table-orders { min-width: 780px; }
                #view-anlaesse #anl-table-controlling { min-width: 640px; }
            }
            @media (max-width: 767.98px) {
                #view-anlaesse .anl-filter-pills {
                    display: flex;
                    flex-wrap: wrap;
                    gap: 0.3rem;
                    border-radius: 1rem !important;
                }
                #view-anlaesse .anl-filter-pills > .btn {
                    border-radius: 999px !important;
                    margin-left: 0 !important;
                }
                #view-anlaesse .anl-search-group {
                    max-width: 100% !important;
                    flex: 1 1 100%;
                }
                #view-anlaesse .anl-matrix-area-col {
                    width: 145px !important;
                    min-width: 135px;
                    max-width: 150px;
                    padding: 10px !important;
                }
            }
            @media (pointer: coarse) {
                #view-anlaesse input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"]),
                #view-anlaesse select,
                #view-anlaesse textarea {
                    font-size: max(1rem, 1em) !important;
                    min-height: 44px;
                }
                #view-anlaesse .nav-link,
                #view-anlaesse .btn {
                    min-height: 44px;
                    display: inline-flex;
                    align-items: center;
                    justify-content: center;
                }
                #view-anlaesse .anl-icon-btn {
                    min-width: 44px;
                    min-height: 44px;
                    justify-content: center;
                }
                #view-anlaesse .anl-switch-wrap {
                    min-height: 44px;
                    display: inline-flex;
                    align-items: center;
                }
            }
        `;
        document.head.appendChild(style);
    }

    async function anlAlert(title, message, type = 'info') {
        if (window.UIConfirmKit && typeof window.UIConfirmKit.alert === 'function') {
            await window.UIConfirmKit.alert({ title, message, type });
        } else {
            console.error('[Anlässe]', title ? `${title}: ${message}` : message);
        }
    }

    async function anlConfirm(options) {
        if (window.UIConfirmKit && typeof window.UIConfirmKit.confirm === 'function') {
            return await window.UIConfirmKit.confirm(options);
        }
        console.error('[Anlässe] UIConfirmKit nicht verfügbar – Bestätigung abgebrochen:', options?.title || options?.message);
        return false;
    }

    function showToast(message, type = 'success') {
        const alertBox = document.createElement('div');
        alertBox.className = `alert alert-${type} alert-dismissible fade show position-fixed shadow-lg`;
        alertBox.setAttribute('role', 'status');
        alertBox.setAttribute('aria-live', 'polite');
        alertBox.style.cssText = 'top: max(16px, env(safe-area-inset-top, 0px)); right: 12px; z-index: 9999; max-width: min(400px, calc(100vw - 24px)); border-radius: 12px;';
        alertBox.innerHTML = `
            <div class="d-flex align-items-center">
                <i class="fas fa-${type === 'success' ? 'check-circle' : 'exclamation-circle'} me-2 fs-5" aria-hidden="true"></i>
                <div class="flex-grow-1">${message}</div>
                <button type="button" class="btn-close ms-2" data-bs-dismiss="alert" aria-label="Schliessen"></button>
            </div>
        `;
        document.body.appendChild(alertBox);
        setTimeout(() => {
            alertBox.classList.remove('show');
            setTimeout(() => alertBox.remove(), 300);
        }, 4000);
    }

    // ─────────────────────────────────────────────────────────────
    // DATA FETCHING (Supabase REST API)
    // ─────────────────────────────────────────────────────────────
    async function loadData() {
        const supa = getClient();
        if (!supa) {
            console.error('Supabase Client nicht bereit.');
            renderError('Supabase Verbindung nicht initialisiert. Bitte Seite neu laden.');
            return;
        }

        state.isLoading = true;
        renderLoadingIndicator(true);

        try {
            // 1. Events laden
            const { data: events, error: errEvents } = await supa
                .from('events')
                .select('*')
                .order('event_date', { ascending: false });

            if (errEvents) throw errEvents;
            state.events = events || [];

            // Standard-Event wählen falls keines gewählt oder altes gelöscht
            if (state.events.length > 0) {
                if (!state.activeEventId || !state.events.some(e => e.id === state.activeEventId)) {
                    // Bevorzuge nicht-Vorlagen, sonst erstes Event
                    const defaultEv = state.events.find(e => !e.is_template) || state.events[0];
                    state.activeEventId = defaultEv ? defaultEv.id : null;
                }
            } else {
                state.activeEventId = null;
            }

            // 2. Details für das aktive Event laden
            if (state.activeEventId) {
                await loadActiveEventDetails(state.activeEventId);
            }

            renderShell();
        } catch (err) {
            console.error('Fehler beim Laden der Anlässe-Daten:', err);
            showToast('Fehler beim Laden der Daten aus Supabase: ' + (err.message || err), 'danger');
            renderShell();
        } finally {
            state.isLoading = false;
            renderLoadingIndicator(false);
        }
    }

    async function loadActiveEventDetails(eventId) {
        const supa = getClient();
        if (!supa || !eventId) return;

        try {
            const [resItems, resOrders, resChecklists, resShifts, resControlling] = await Promise.all([
                supa.from('event_items').select('*').eq('event_id', eventId).order('category'),
                supa.from('event_orders').select('*').eq('event_id', eventId).order('delivery_date'),
                supa.from('event_checklists').select('*').eq('event_id', eventId).order('due_date'),
                supa.from('event_shifts').select('*').eq('event_id', eventId).order('start_time'),
                supa.from('v_event_controlling').select('*').eq('event_id', eventId).maybeSingle()
            ]);

            state.items = resItems.data || [];
            state.orders = resOrders.data || [];
            state.checklists = resChecklists.data || [];
            state.shifts = resShifts.data || [];
            state.controlling = resControlling.data || null;

            // Schicht-Zuweisungen für alle Schichten dieses Events laden
            if (state.shifts.length > 0) {
                const shiftIds = state.shifts.map(s => s.id);
                const { data: assignments } = await supa
                    .from('event_shift_assignments')
                    .select('*')
                    .in('shift_id', shiftIds);
                state.shiftAssignments = assignments || [];
            } else {
                state.shiftAssignments = [];
            }
        } catch (err) {
            console.error('Fehler beim Laden der Event-Details:', err);
            showToast('Fehler beim Laden der Event-Details: ' + err.message, 'danger');
        }
    }

    async function setActiveEvent(eventId, jumpToTab = null) {
        state.activeEventId = eventId;
        if (jumpToTab) {
            state.activeTab = jumpToTab;
        }
        await loadActiveEventDetails(eventId);
        renderShell();
    }

    // ─────────────────────────────────────────────────────────────
    // RENDERING: HAUPT-LAYOUT (SHELL)
    // ─────────────────────────────────────────────────────────────
    function renderShell() {
        ensureAnlaesseStylesOnce();
        const container = document.getElementById('view-anlaesse');
        if (!container) return;

        const activeEvent = state.events.find(e => e.id === state.activeEventId);

        container.innerHTML = `
            <div class="anlaesse-wrapper">
                <!-- TOP HEADER -->
                <div class="d-flex justify-content-between align-items-start mb-4 flex-wrap gap-3 pb-3 border-bottom">
                    <div>
                        <div class="d-flex align-items-center flex-wrap gap-2 mb-1">
                            <h2 class="fw-bold mb-0 text-primary" style="letter-spacing: -0.5px;">
                                <i class="fas fa-calendar-star me-2 text-primary" aria-hidden="true"></i>Anlässe & Controlling
                            </h2>
                            <span class="badge rounded-pill bg-success-subtle text-success border border-success-subtle px-2.5 py-1 small fw-semibold">
                                <i class="fas fa-bolt me-1" aria-hidden="true"></i>Supabase Native
                            </span>
                        </div>
                        <p class="text-muted small mb-0">
                            Event-Management, interaktiver Mengenrechner, Checklisten, Helfer-Disposition & Deckungsbeitrag (Punkte 12–17)
                        </p>
                    </div>

                    <!-- ACTION BUTTONS -->
                    <div class="d-flex align-items-center gap-2 flex-wrap">
                        <button type="button" class="btn btn-outline-secondary btn-sm px-3 shadow-sm rounded-pill" onclick="AnlaesseModule.reload()" title="Daten aus Supabase neu laden">
                            <i class="fas fa-arrows-rotate me-1 ${state.isLoading ? 'fa-spin' : ''}" aria-hidden="true"></i>Aktualisieren
                        </button>
                        ${(typeof hasWriteAccess === 'function' ? hasWriteAccess('anlaesse') : true) ? `
                        <button type="button" class="btn btn-outline-primary btn-sm px-3 shadow-sm rounded-pill" onclick="AnlaesseModule.openDuplicateModal()">
                            <i class="fas fa-copy me-1" aria-hidden="true"></i>Aus Vorlage erzeugen
                        </button>
                        <button type="button" class="btn btn-primary btn-sm px-3 shadow-sm rounded-pill fw-bold" onclick="AnlaesseModule.openCreateModal()" style="background: linear-gradient(135deg, #0f3a5d, #1e4b7a); border: none;">
                            <i class="fas fa-plus me-1" aria-hidden="true"></i>Neuer Anlass
                        </button>
                        ` : ''}
                    </div>
                </div>

                <!-- EVENT CONTEXT BAR & SELECTOR -->
                <div class="card border-0 shadow-sm rounded-4 p-3 mb-4" style="background: linear-gradient(135deg, rgba(255,255,255,0.95), rgba(240,244,248,0.95)); border: 1px solid rgba(15,58,93,0.08);">
                    <div class="row g-3 align-items-center">
                        <div class="col-lg-5 col-md-6">
                            <label for="anlaesse-event-select" class="form-label small fw-bold text-muted mb-1">
                                <i class="fas fa-filter me-1 text-primary" aria-hidden="true"></i>Aktiver Anlass / Vorlage:
                            </label>
                            <div class="input-group">
                                <span class="input-group-text bg-white border-end-0"><i class="fas fa-calendar-day text-primary" aria-hidden="true"></i></span>
                                <select class="form-select border-start-0 fw-semibold" id="anlaesse-event-select" onchange="AnlaesseModule.onSelectEvent(this.value)">
                                    ${state.events.length === 0 ? '<option value="">Keine Anlässe vorhanden</option>' : ''}
                                    <optgroup label="📅 Geplante & Aktive Events">
                                        ${state.events.filter(e => !e.is_template).map(e => `
                                            <option value="${e.id}" ${e.id === state.activeEventId ? 'selected' : ''}>
                                                ${escapeHtml(e.name)} (${formatDate(e.event_date)}) – ${e.expected_visitors} Besucher
                                            </option>
                                        `).join('')}
                                    </optgroup>
                                    <optgroup label="📋 Event-Vorlagen">
                                        ${state.events.filter(e => e.is_template).map(e => `
                                            <option value="${e.id}" ${e.id === state.activeEventId ? 'selected' : ''}>
                                                [Vorlage] ${escapeHtml(e.name)} (Basis: ${e.expected_visitors} Besucher)
                                            </option>
                                        `).join('')}
                                    </optgroup>
                                </select>
                            </div>
                        </div>

                        ${activeEvent ? `
                            <div class="col-lg-7 col-md-6">
                                <div class="d-flex flex-wrap align-items-center justify-content-md-end gap-3 mt-2 mt-md-0">
                                    <div class="text-md-end">
                                        <div class="small text-muted">Datum & Ort</div>
                                        <div class="fw-bold text-dark">
                                            <i class="fas fa-calendar-alt text-muted me-1" aria-hidden="true"></i>${formatDate(activeEvent.event_date)} 
                                            <span class="text-muted fw-normal ms-1">(${formatTime(activeEvent.start_time)} Uhr)</span>
                                        </div>
                                    </div>
                                    <div class="vr d-none d-md-block" style="height: 30px;"></div>
                                    <div class="text-md-end">
                                        <div class="small text-muted">Erwartete Besucher</div>
                                        <div class="fw-bold text-primary fs-6">
                                            <i class="fas fa-users text-primary me-1" aria-hidden="true"></i>${activeEvent.expected_visitors} Pers.
                                        </div>
                                    </div>
                                    <div class="vr d-none d-md-block" style="height: 30px;"></div>
                                    <div class="text-md-end">
                                        <div class="small text-muted">Budget</div>
                                        <div class="fw-bold text-success">
                                            ${formatCHF(activeEvent.budget)}
                                        </div>
                                    </div>
                                    <div>
                                        ${getStatusBadge(activeEvent.status, activeEvent.is_template)}
                                    </div>
                                </div>
                            </div>
                        ` : ''}
                    </div>
                </div>

                <!-- NAVIGATION TABS -->
                <ul class="nav nav-pills custom-tabs mb-4 p-1.5 rounded-pill bg-white shadow-sm border" role="tablist" aria-label="Anlässe-Bereiche" style="max-width: 100%; overflow-x: auto; flex-wrap: nowrap;">
                    <li class="nav-item" role="presentation">
                        <button type="button" role="tab" data-tab="events" aria-selected="${state.activeTab === 'events' ? 'true' : 'false'}" class="nav-link text-nowrap fw-bold px-3 py-2 rounded-pill ${state.activeTab === 'events' ? 'active bg-primary text-white' : 'text-secondary'}" onclick="AnlaesseModule.switchTab('events')">
                            <i class="fas fa-th-list me-1.5" aria-hidden="true"></i>Übersicht & Anlässe
                            <span class="badge rounded-pill ${state.activeTab === 'events' ? 'bg-white text-primary' : 'bg-light text-dark'} ms-1">${state.events.length}</span>
                        </button>
                    </li>
                    <li class="nav-item" role="presentation">
                        <button type="button" role="tab" data-tab="items" aria-selected="${state.activeTab === 'items' ? 'true' : 'false'}" class="nav-link text-nowrap fw-bold px-3 py-2 rounded-pill ${state.activeTab === 'items' ? 'active bg-primary text-white' : 'text-secondary'}" onclick="AnlaesseModule.switchTab('items')" ${!state.activeEventId ? 'disabled' : ''}>
                            <i class="fas fa-scale-balanced me-1.5" aria-hidden="true"></i>Mengenrechner
                            <span class="badge rounded-pill ${state.activeTab === 'items' ? 'bg-white text-primary' : 'bg-light text-dark'} ms-1">${state.items.length}</span>
                        </button>
                    </li>
                    <li class="nav-item" role="presentation">
                        <button type="button" role="tab" data-tab="orders" aria-selected="${state.activeTab === 'orders' ? 'true' : 'false'}" class="nav-link text-nowrap fw-bold px-3 py-2 rounded-pill ${state.activeTab === 'orders' ? 'active bg-primary text-white' : 'text-secondary'}" onclick="AnlaesseModule.switchTab('orders')" ${!state.activeEventId ? 'disabled' : ''}>
                            <i class="fas fa-truck-ramp-box me-1.5" aria-hidden="true"></i>Bestellwesen
                            <span class="badge rounded-pill ${state.activeTab === 'orders' ? 'bg-white text-primary' : 'bg-light text-dark'} ms-1">${state.orders.length}</span>
                        </button>
                    </li>
                    <li class="nav-item" role="presentation">
                        <button type="button" role="tab" data-tab="checklists" aria-selected="${state.activeTab === 'checklists' ? 'true' : 'false'}" class="nav-link text-nowrap fw-bold px-3 py-2 rounded-pill ${state.activeTab === 'checklists' ? 'active bg-primary text-white' : 'text-secondary'}" onclick="AnlaesseModule.switchTab('checklists')" ${!state.activeEventId ? 'disabled' : ''}>
                            <i class="fas fa-list-check me-1.5" aria-hidden="true"></i>Checklisten
                            <span class="badge rounded-pill ${state.activeTab === 'checklists' ? 'bg-white text-primary' : 'bg-light text-dark'} ms-1">${state.checklists.length}</span>
                        </button>
                    </li>
                    <li class="nav-item" role="presentation">
                        <button type="button" role="tab" data-tab="shifts" aria-selected="${state.activeTab === 'shifts' ? 'true' : 'false'}" class="nav-link text-nowrap fw-bold px-3 py-2 rounded-pill ${state.activeTab === 'shifts' ? 'active bg-primary text-white' : 'text-secondary'}" onclick="AnlaesseModule.switchTab('shifts')" ${!state.activeEventId ? 'disabled' : ''}>
                            <i class="fas fa-users-gear me-1.5" aria-hidden="true"></i>Helfer & Stände
                            <span class="badge rounded-pill ${state.activeTab === 'shifts' ? 'bg-white text-primary' : 'bg-light text-dark'} ms-1">${state.shifts.length}</span>
                        </button>
                    </li>
                    <li class="nav-item" role="presentation">
                        <button type="button" role="tab" data-tab="controlling" aria-selected="${state.activeTab === 'controlling' ? 'true' : 'false'}" class="nav-link text-nowrap fw-bold px-3 py-2 rounded-pill ${state.activeTab === 'controlling' ? 'active bg-primary text-white' : 'text-secondary'}" onclick="AnlaesseModule.switchTab('controlling')" ${!state.activeEventId ? 'disabled' : ''}>
                            <i class="fas fa-chart-line me-1.5" aria-hidden="true"></i>Controlling & Marge
                        </button>
                    </li>
                </ul>

                <!-- TAB CONTENT -->
                <div id="anlaesse-tab-content" role="tabpanel">
                    ${renderCurrentTab()}
                </div>
            </div>

            <!-- MODAL CONTAINERS -->
            <div id="anlaesse-modal-container"></div>
        `;
    }

    function renderCurrentTab() {
        switch (state.activeTab) {
            case 'events':
                return renderEventsTab();
            case 'items':
                return renderItemsTab();
            case 'orders':
                return renderOrdersTab();
            case 'checklists':
                return renderChecklistsTab();
            case 'shifts':
                return renderShiftsTab();
            case 'controlling':
                return renderControllingTab();
            default:
                return renderEventsTab();
        }
    }

    function renderLoadingIndicator(show) {
        const btn = document.querySelector('button[onclick="AnlaesseModule.reload()"] i');
        if (btn) {
            if (show) btn.classList.add('fa-spin');
            else btn.classList.remove('fa-spin');
        }
    }

    function renderError(msg) {
        const container = document.getElementById('view-anlaesse');
        if (!container) return;
        container.innerHTML = `
            <div class="alert alert-danger shadow-sm rounded-4 p-4 text-center">
                <i class="fas fa-triangle-exclamation fa-3x mb-3 text-danger"></i>
                <h4 class="fw-bold">Verbindungsfehler</h4>
                <p class="mb-3">${escapeHtml(msg)}</p>
                <button class="btn btn-outline-danger px-4 rounded-pill" onclick="AnlaesseModule.reload()">
                    <i class="fas fa-redo me-1"></i>Erneut versuchen
                </button>
            </div>
        `;
    }

    function getStatusBadge(status, isTemplate) {
        if (isTemplate) {
            return `<span class="badge bg-purple-subtle text-purple border border-purple-subtle rounded-pill px-2.5 py-1.5 font-monospace" style="background-color: #f3e8ff; color: #7e22ce;">
                <i class="fas fa-bookmark me-1"></i>Vorlage
            </span>`;
        }
        switch (status) {
            case 'planned':
                return `<span class="badge bg-primary-subtle text-primary border border-primary-subtle rounded-pill px-2.5 py-1.5">
                    <i class="fas fa-clock me-1"></i>Geplant
                </span>`;
            case 'active':
                return `<span class="badge bg-success-subtle text-success border border-success-subtle rounded-pill px-2.5 py-1.5">
                    <i class="fas fa-play me-1"></i>Aktiv
                </span>`;
            case 'completed':
                return `<span class="badge bg-secondary-subtle text-secondary border border-secondary-subtle rounded-pill px-2.5 py-1.5">
                    <i class="fas fa-check-double me-1"></i>Abgeschlossen
                </span>`;
            case 'cancelled':
                return `<span class="badge bg-danger-subtle text-danger border border-danger-subtle rounded-pill px-2.5 py-1.5">
                    <i class="fas fa-ban me-1"></i>Abgesagt
                </span>`;
            default:
                return `<span class="badge bg-light text-dark border rounded-pill px-2.5 py-1.5">
                    ${escapeHtml(status)}
                </span>`;
        }
    }

    // ─────────────────────────────────────────────────────────────
    // TAB 1: 📅 ÜBERSICHT & ANLÄSSE
    // ─────────────────────────────────────────────────────────────
    function getFilteredEvents() {
        let filtered = state.events;

        if (state.filterStatus === 'templates') {
            filtered = filtered.filter(e => e.is_template);
        } else if (state.filterStatus !== 'all') {
            filtered = filtered.filter(e => !e.is_template && e.status === state.filterStatus);
        }

        if (state.searchQuery.trim()) {
            const q = state.searchQuery.toLowerCase().trim();
            filtered = filtered.filter(e =>
                (e.name && e.name.toLowerCase().includes(q)) ||
                (e.location && e.location.toLowerCase().includes(q)) ||
                (e.manager_name && e.manager_name.toLowerCase().includes(q))
            );
        }
        return filtered;
    }

    function renderEventCardsHtml() {
        const filtered = getFilteredEvents();
        if (filtered.length === 0) {
            return `
                <div class="col-12 text-center py-5 text-muted">
                    <i class="fas fa-calendar-xmark fa-3x mb-3 text-secondary opacity-50" aria-hidden="true"></i>
                    <p class="mb-0">Keine Anlässe für diesen Filter gefunden.</p>
                </div>`;
        }
        return filtered.map(ev => `
            <div class="col-xl-4 col-md-6">
                <div class="card h-100 border rounded-4 p-3.5 shadow-sm transition-hover ${ev.id === state.activeEventId ? 'border-primary' : 'border-light'}" style="background: ${ev.id === state.activeEventId ? '#f8fafc' : '#ffffff'}; position: relative;">
                    ${ev.id === state.activeEventId ? `
                        <span class="position-absolute top-0 start-50 translate-middle badge rounded-pill bg-primary px-3 py-1 shadow-sm small">
                            <i class="fas fa-check-circle me-1" aria-hidden="true"></i>Aktiv ausgewählt
                        </span>
                    ` : ''}

                    <div class="d-flex justify-content-between align-items-start gap-2 mb-2">
                        <h5 class="fw-bold text-dark mb-0 line-clamp-1" title="${escapeHtml(ev.name)}">
                            ${escapeHtml(ev.name)}
                        </h5>
                        <div>${getStatusBadge(ev.status, ev.is_template)}</div>
                    </div>

                    <p class="text-muted small mb-3 line-clamp-2" style="min-height: 38px;">
                        ${escapeHtml(ev.description || 'Keine Beschreibung hinterlegt.')}
                    </p>

                    <div class="bg-light rounded-3 p-2.5 mb-3 small">
                        <div class="d-flex justify-content-between mb-1">
                            <span class="text-muted"><i class="fas fa-calendar-day me-1 text-primary" aria-hidden="true"></i>Datum:</span>
                            <span class="fw-semibold">${formatDate(ev.event_date)} (${formatTime(ev.start_time)} - ${formatTime(ev.end_time)})</span>
                        </div>
                        <div class="d-flex justify-content-between mb-1">
                            <span class="text-muted"><i class="fas fa-location-dot me-1 text-danger" aria-hidden="true"></i>Ort:</span>
                            <span class="fw-semibold">${escapeHtml(ev.location)}</span>
                        </div>
                        <div class="d-flex justify-content-between mb-1">
                            <span class="text-muted"><i class="fas fa-user-tie me-1 text-secondary" aria-hidden="true"></i>Leitung:</span>
                            <span class="fw-semibold">${escapeHtml(ev.manager_name || '–')}</span>
                        </div>
                        <div class="d-flex justify-content-between">
                            <span class="text-muted"><i class="fas fa-users me-1 text-info-emphasis" aria-hidden="true"></i>Besucher:</span>
                            <span class="fw-bold text-primary">${ev.expected_visitors} Pers. (Budget: ${formatCHF(ev.budget)})</span>
                        </div>
                    </div>

                    <!-- Card Actions -->
                    <div class="d-flex justify-content-between align-items-center flex-wrap gap-2 mt-auto pt-2 border-top">
                        <button type="button" class="btn btn-sm ${ev.id === state.activeEventId ? 'btn-primary' : 'btn-outline-primary'} rounded-pill px-3 fw-semibold" onclick="AnlaesseModule.setActiveEvent('${ev.id}', 'items')">
                            <i class="fas fa-arrow-right me-1" aria-hidden="true"></i>Öffnen
                        </button>
                        ${(typeof hasWriteAccess === 'function' ? hasWriteAccess('anlaesse') : true) ? `
                        <div class="d-flex gap-1">
                            ${ev.is_template ? `
                                <button type="button" class="btn btn-sm btn-outline-success rounded-pill px-2.5" onclick="AnlaesseModule.openDuplicateModal('${ev.id}')" title="Aus dieser Vorlage einen Anlass erstellen">
                                    <i class="fas fa-plus me-1" aria-hidden="true"></i>Verwenden
                                </button>
                            ` : `
                                <button type="button" class="btn btn-sm btn-outline-secondary rounded-pill px-2 anl-icon-btn" onclick="AnlaesseModule.openEditModal('${ev.id}')" title="Bearbeiten" aria-label="Anlass ${escapeHtml(ev.name)} bearbeiten">
                                    <i class="fas fa-pencil" aria-hidden="true"></i>
                                </button>
                            `}
                            <button type="button" class="btn btn-sm btn-outline-danger rounded-pill px-2 anl-icon-btn" onclick="AnlaesseModule.deleteEvent('${ev.id}')" title="Löschen" aria-label="Anlass ${escapeHtml(ev.name)} löschen">
                                <i class="fas fa-trash" aria-hidden="true"></i>
                            </button>
                        </div>
                        ` : ''}
                    </div>
                </div>
            </div>
        `).join('');
    }

    function renderEventsTab() {
        return `
            <div class="card border-0 shadow-sm rounded-4 p-3 p-md-4 bg-white">
                <!-- Filter & Search Toolbar -->
                <div class="d-flex justify-content-between align-items-center mb-4 flex-wrap gap-2">
                    <!-- Filter Pills -->
                    <div class="btn-group btn-group-sm rounded-pill p-1 bg-light border anl-filter-pills" role="group" aria-label="Anlass-Status Filter">
                        <button type="button" class="btn rounded-pill fw-semibold ${state.filterStatus === 'all' ? 'btn-primary text-white shadow-sm' : 'btn-light text-muted'}" onclick="AnlaesseModule.setEventFilter('all')">
                            Alle Anlässe
                        </button>
                        <button type="button" class="btn rounded-pill fw-semibold ${state.filterStatus === 'planned' ? 'btn-primary text-white shadow-sm' : 'btn-light text-muted'}" onclick="AnlaesseModule.setEventFilter('planned')">
                            Geplant
                        </button>
                        <button type="button" class="btn rounded-pill fw-semibold ${state.filterStatus === 'active' ? 'btn-primary text-white shadow-sm' : 'btn-light text-muted'}" onclick="AnlaesseModule.setEventFilter('active')">
                            Aktiv
                        </button>
                        <button type="button" class="btn rounded-pill fw-semibold ${state.filterStatus === 'completed' ? 'btn-primary text-white shadow-sm' : 'btn-light text-muted'}" onclick="AnlaesseModule.setEventFilter('completed')">
                            Abgeschlossen
                        </button>
                        <button type="button" class="btn rounded-pill fw-semibold ${state.filterStatus === 'templates' ? 'btn-primary text-white shadow-sm' : 'btn-light text-muted'}" onclick="AnlaesseModule.setEventFilter('templates')">
                            <i class="fas fa-bookmark me-1 text-warning-emphasis" aria-hidden="true"></i>Vorlagen
                        </button>
                    </div>

                    <!-- Search Input -->
                    <div class="input-group input-group-sm anl-search-group" style="max-width: 280px;">
                        <span class="input-group-text bg-light border-end-0"><i class="fas fa-search text-muted" aria-hidden="true"></i></span>
                        <input type="search" class="form-control bg-light border-start-0" placeholder="Anlass suchen..." aria-label="Anlass suchen" enterkeyhint="search" value="${escapeHtml(state.searchQuery)}" oninput="AnlaesseModule.onSearch(this.value)">
                    </div>
                </div>

                <!-- Event Grid -->
                <div class="row g-3" id="anlaesse-events-grid">
                    ${renderEventCardsHtml()}
                </div>
            </div>
        `;
    }

    // ─────────────────────────────────────────────────────────────
    // TAB 2: ⚖️ MENGENRECHNER & ARTIKELPLANUNG
    // ─────────────────────────────────────────────────────────────
    function renderItemsTab() {
        const activeEvent = state.events.find(e => e.id === state.activeEventId);
        if (!activeEvent) {
            return `<div class="alert alert-warning">Bitte wähle zuerst einen Anlass aus.</div>`;
        }

        const categories = ['Alle', 'Festwirtschaft', 'Grill', 'Getränke', 'Bar', 'Depot', 'Munition', 'Infrastruktur'];

        let filteredItems = state.items;
        if (state.filterCategory !== 'all' && state.filterCategory !== 'Alle') {
            filteredItems = filteredItems.filter(i => i.category === state.filterCategory);
        }

        // Berechnete Gesamtsummen für Mengenplanung
        const totalPlannedCost = filteredItems.reduce((acc, i) => acc + ((parseFloat(i.order_qty) || 0) * (parseFloat(i.cost_price) || 0)), 0);
        const totalPlannedRevenue = filteredItems.reduce((acc, i) => acc + ((parseFloat(i.order_qty) || 0) * (parseFloat(i.sales_price) || 0)), 0);
        const totalActualCost = filteredItems.reduce((acc, i) => acc + ((parseFloat(i.actual_qty) || 0) * (parseFloat(i.cost_price) || 0)), 0);
        const totalActualRevenue = filteredItems.reduce((acc, i) => acc + ((parseFloat(i.sold_qty) || 0) * (parseFloat(i.sales_price) || 0)), 0);

        return `
            <div class="card border-0 shadow-sm rounded-4 p-3 p-md-4 bg-white">
                <!-- FORMEL-BANNER & MENGENRECHNER HEADER -->
                <div class="p-3.5 rounded-4 mb-4" style="background: linear-gradient(135deg, rgba(15,58,93,0.04), rgba(30,75,122,0.08)); border: 1px solid rgba(15,58,93,0.12);">
                    <div class="d-flex justify-content-between align-items-center flex-wrap gap-3">
                        <div>
                            <div class="d-flex align-items-center flex-wrap gap-2 mb-1">
                                <h5 class="fw-bold mb-0 text-primary">
                                    <i class="fas fa-calculator me-2" aria-hidden="true"></i>Interaktiver Mengenrechner
                                </h5>
                                <span class="badge bg-primary rounded-pill px-2.5 py-1">
                                    Formel: Besucher × Faktor × Sicherheit
                                </span>
                            </div>
                            <div class="text-muted small">
                                Basis: <strong class="text-dark">${activeEvent.expected_visitors} Besucher</strong>.
                                Bei Änderung der Besucherzahl werden alle Artikel-Empfehlungen automatisch dynamisch angepasst.
                            </div>
                        </div>

                        <!-- QUICK VISITOR RESCALING -->
                        <div class="d-flex align-items-center flex-wrap gap-2">
                            <div class="input-group input-group-sm" style="max-width: 220px;">
                                <span class="input-group-text bg-white fw-semibold">Besucher:</span>
                                <input type="number" inputmode="numeric" class="form-control text-center fw-bold" id="quick-visitors-input" aria-label="Erwartete Besucher" value="${activeEvent.expected_visitors}" min="1" max="10000">
                                <button class="btn btn-outline-primary fw-semibold" type="button" onclick="AnlaesseModule.recalcWithVisitors()" title="Empfohlene Mengen für neue Besucherzahl berechnen" aria-label="Mengen für neue Besucherzahl neu berechnen">
                                    <i class="fas fa-sync-alt ${state.isRecalculating ? 'fa-spin' : ''}" aria-hidden="true"></i>
                                </button>
                            </div>
                            ${(typeof hasWriteAccess === 'function' ? hasWriteAccess('anlaesse') : true) ? `
                            <button type="button" class="btn btn-success btn-sm rounded-pill px-3 fw-bold shadow-sm" onclick="AnlaesseModule.openAddItemModal()">
                                <i class="fas fa-plus me-1" aria-hidden="true"></i>Artikel hinzufügen
                            </button>
                            ` : ''}
                        </div>
                    </div>

                    <!-- FINANCIAL KPI SUMMARY BAR -->
                    <div class="row g-2 mt-3 pt-3 border-top border-secondary-subtle">
                        <div class="col-sm-3 col-6">
                            <div class="small text-muted">Geplante Kosten (Einkauf):</div>
                            <div class="fw-bold text-dark fs-6">${formatCHF(totalPlannedCost)}</div>
                        </div>
                        <div class="col-sm-3 col-6">
                            <div class="small text-muted">Geplanter Erlös (Verkauf):</div>
                            <div class="fw-bold text-primary fs-6">${formatCHF(totalPlannedRevenue)}</div>
                        </div>
                        <div class="col-sm-3 col-6">
                            <div class="small text-muted">Erwartete Marge:</div>
                            <div class="fw-bold text-success fs-6">${formatCHF(totalPlannedRevenue - totalPlannedCost)}</div>
                        </div>
                        <div class="col-sm-3 col-6">
                            <div class="small text-muted">Effektiver Erlös (Ist):</div>
                            <div class="fw-bold text-info-emphasis fs-6">${formatCHF(totalActualRevenue)}</div>
                        </div>
                    </div>
                </div>

                <!-- CATEGORY FILTER PILLS -->
                <div class="d-flex justify-content-between align-items-center mb-3 flex-wrap gap-2">
                    <div class="d-flex gap-1 flex-wrap">
                        ${categories.map(cat => `
                            <button type="button" class="btn btn-sm rounded-pill fw-semibold ${state.filterCategory === cat || (state.filterCategory === 'all' && cat === 'Alle') ? 'btn-primary text-white shadow-sm' : 'btn-light text-muted border'}" onclick="AnlaesseModule.setCategoryFilter('${cat}')">
                                ${cat}
                            </button>
                        `).join('')}
                    </div>
                    <div class="text-muted small">
                        ${filteredItems.length} Artikel in dieser Ansicht
                    </div>
                </div>

                <!-- ARTIKEL TABELLE -->
                <div class="table-responsive" tabindex="0" role="region" aria-label="Mengenrechner Artikelplanung">
                    <table class="table table-hover align-middle mb-0 exclude-responsive" id="anl-table-items">
                        <thead class="table-light text-muted small text-uppercase">
                            <tr>
                                <th>Artikel / Kategorie</th>
                                <th class="text-center">Einheit</th>
                                <th class="text-end">EK (CHF)</th>
                                <th class="text-end">VK (CHF)</th>
                                <th class="text-center" title="Menge pro Besucher">Faktor / Pers.</th>
                                <th class="text-center" title="Sicherheitsaufschlag">Sicherheit</th>
                                <th class="text-end bg-primary-subtle text-primary fw-bold" title="Empfohlene Menge nach Formel">Empfohlen</th>
                                <th class="text-end fw-bold">Bestellt</th>
                                <th class="text-end">Geliefert</th>
                                <th class="text-end">Verkauft</th>
                                <th class="text-end">Rest</th>
                                <th class="text-center" style="width: 100px;">Aktionen</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${filteredItems.length === 0 ? `
                                <tr>
                                    <td colspan="12" class="text-center py-4 text-muted">
                                        Keine Artikel in dieser Kategorie vorhanden. Klicke auf „Artikel hinzufügen“.
                                    </td>
                                </tr>
                            ` : filteredItems.map(item => {
                                const ek = parseFloat(item.cost_price) || 0;
                                const vk = parseFloat(item.sales_price) || 0;
                                const marginPct = vk > 0 ? Math.round(((vk - ek) / vk) * 100) : 0;
                                return `
                                    <tr>
                                        <td>
                                            <div class="fw-bold text-dark">${escapeHtml(item.item_name)}</div>
                                            <span class="badge ${item.category === 'Depot' ? 'bg-warning-subtle text-dark border-warning-subtle' : 'bg-light text-secondary'} border small">${escapeHtml(item.category)}</span>
                                            ${parseFloat(item.depot_amount) > 0 ? `<span class="badge bg-success-subtle text-success border border-success-subtle small ms-1" title="Automatisches Becherpfand beim Kassieren"><i class="fas fa-recycle me-1" aria-hidden="true"></i>+${parseFloat(item.depot_amount).toFixed(2)} Depot</span>` : ''}
                                        </td>
                                        <td class="text-center">
                                            <span class="badge bg-light text-dark font-monospace">${escapeHtml(item.unit)}</span>
                                        </td>
                                        <td class="text-end font-monospace">${ek.toFixed(2)}</td>
                                        <td class="text-end font-monospace">
                                            ${vk.toFixed(2)}
                                            <div class="small text-success" style="font-size: 0.72rem;">+${marginPct}%</div>
                                        </td>
                                        <td class="text-center font-monospace">${parseFloat(item.qty_per_visitor).toFixed(2)}</td>
                                        <td class="text-center font-monospace">${parseFloat(item.safety_factor).toFixed(2)}</td>
                                        <td class="text-end bg-primary-subtle font-monospace fw-bold text-primary">
                                            ${parseFloat(item.recommended_qty).toFixed(1)}
                                        </td>
                                        <td class="text-end font-monospace fw-bold">
                                            <input type="number" inputmode="decimal" class="form-control form-control-sm text-end d-inline-block font-monospace fw-bold" style="width: 85px;" aria-label="Bestellte Menge ${escapeHtml(item.item_name)}" value="${item.order_qty}" ${(typeof hasWriteAccess === 'function' ? hasWriteAccess('anlaesse') : true) ? '' : 'disabled readonly'} onchange="AnlaesseModule.updateItemQuantity('${item.id}', 'order_qty', this.value)">
                                        </td>
                                        <td class="text-end font-monospace">
                                            <input type="number" inputmode="decimal" class="form-control form-control-sm text-end d-inline-block font-monospace" style="width: 80px;" aria-label="Gelieferte Menge ${escapeHtml(item.item_name)}" value="${item.actual_qty}" ${(typeof hasWriteAccess === 'function' ? hasWriteAccess('anlaesse') : true) ? '' : 'disabled readonly'} onchange="AnlaesseModule.updateItemQuantity('${item.id}', 'actual_qty', this.value)">
                                        </td>
                                        <td class="text-end font-monospace">
                                            <input type="number" inputmode="decimal" class="form-control form-control-sm text-end d-inline-block font-monospace" style="width: 80px;" aria-label="Verkaufte Menge ${escapeHtml(item.item_name)}" value="${item.sold_qty}" ${(typeof hasWriteAccess === 'function' ? hasWriteAccess('anlaesse') : true) ? '' : 'disabled readonly'} onchange="AnlaesseModule.updateItemQuantity('${item.id}', 'sold_qty', this.value)">
                                        </td>
                                        <td class="text-end font-monospace fw-semibold ${parseFloat(item.remaining_qty) > 0 ? 'text-warning-emphasis' : 'text-muted'}">
                                            ${(parseFloat(item.actual_qty || item.order_qty) - parseFloat(item.sold_qty)).toFixed(1)}
                                        </td>
                                        <td class="text-center">
                                            ${(typeof hasWriteAccess === 'function' ? hasWriteAccess('anlaesse') : true) ? `
                                            <div class="btn-group btn-group-sm">
                                                <button type="button" class="btn btn-outline-secondary btn-sm anl-icon-btn" onclick="AnlaesseModule.openEditItemModal('${item.id}')" title="Artikel bearbeiten" aria-label="Artikel ${escapeHtml(item.item_name)} bearbeiten">
                                                    <i class="fas fa-pencil" aria-hidden="true"></i>
                                                </button>
                                                <button type="button" class="btn btn-outline-danger btn-sm anl-icon-btn" onclick="AnlaesseModule.deleteItem('${item.id}')" title="Löschen" aria-label="Artikel ${escapeHtml(item.item_name)} löschen">
                                                    <i class="fas fa-trash" aria-hidden="true"></i>
                                                </button>
                                            </div>
                                            ` : '<span class="text-muted">–</span>'}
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

    // ─────────────────────────────────────────────────────────────
    // TAB 3: 🛒 BESTELLWESEN & LIEFERANTEN
    // ─────────────────────────────────────────────────────────────
    function renderOrdersTab() {
        const totalOrderSum = state.orders.reduce((acc, o) => acc + (parseFloat(o.total_price) || 0), 0);

        return `
            <div class="card border-0 shadow-sm rounded-4 p-3 p-md-4 bg-white">
                <div class="d-flex justify-content-between align-items-center mb-4 flex-wrap gap-2">
                    <div>
                        <h5 class="fw-bold mb-1 text-primary">
                            <i class="fas fa-truck-ramp-box me-2" aria-hidden="true"></i>Lieferanten-Bestellungen
                        </h5>
                        <p class="text-muted small mb-0">Bestellübersicht, Liefertermine und Status für den Anlass</p>
                    </div>
                    <div class="d-flex align-items-center flex-wrap gap-2 gap-sm-3">
                        <div class="text-end">
                            <div class="small text-muted">Bestellvolumen gesamt:</div>
                            <div class="fw-bold text-success fs-5">${formatCHF(totalOrderSum)}</div>
                        </div>
                        ${(typeof hasWriteAccess === 'function' ? hasWriteAccess('anlaesse') : true) ? `
                        <button type="button" class="btn btn-primary btn-sm rounded-pill px-3 fw-bold shadow-sm" onclick="AnlaesseModule.openAddOrderModal()">
                            <i class="fas fa-plus me-1" aria-hidden="true"></i>Bestellung erfassen
                        </button>
                        ` : ''}
                    </div>
                </div>

                <div class="table-responsive" tabindex="0" role="region" aria-label="Lieferanten-Bestellungen">
                    <table class="table table-hover align-middle mb-0 exclude-responsive" id="anl-table-orders">
                        <thead class="table-light text-muted small text-uppercase">
                            <tr>
                                <th>Lieferant & Kontakt</th>
                                <th>Artikel / Beschreibung</th>
                                <th class="text-center">Menge</th>
                                <th class="text-end">Gesamtpreis</th>
                                <th class="text-center">Liefertermin</th>
                                <th class="text-center">Status</th>
                                <th class="text-center" style="width: 120px;">Aktionen</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${state.orders.length === 0 ? `
                                <tr>
                                    <td colspan="7" class="text-center py-4 text-muted">
                                        Noch keine Lieferanten-Bestellungen für diesen Anlass erfasst.
                                    </td>
                                </tr>
                            ` : state.orders.map(o => `
                                <tr>
                                    <td>
                                        <div class="fw-bold text-dark">${escapeHtml(o.supplier_name)}</div>
                                        <div class="small text-muted">${escapeHtml(o.supplier_contact || '–')}</div>
                                    </td>
                                    <td>
                                        <div class="fw-semibold text-dark">${escapeHtml(o.item_description)}</div>
                                        ${o.notes ? `<div class="small text-muted">${escapeHtml(o.notes)}</div>` : ''}
                                    </td>
                                    <td class="text-center font-monospace fw-bold">
                                        ${parseFloat(o.quantity).toFixed(1)} ${escapeHtml(o.unit)}
                                    </td>
                                    <td class="text-end font-monospace fw-bold text-dark">
                                        ${formatCHF(o.total_price)}
                                    </td>
                                    <td class="text-center small">
                                        <div><i class="fas fa-calendar-day me-1 text-primary" aria-hidden="true"></i>${formatDate(o.delivery_date)}</div>
                                        ${o.delivery_time ? `<div class="text-muted">${formatTime(o.delivery_time)} Uhr</div>` : ''}
                                    </td>
                                    <td class="text-center">
                                        <select class="form-select form-select-sm fw-semibold" aria-label="Bestellstatus ${escapeHtml(o.item_description)}" style="width: auto; margin: 0 auto;" ${(typeof hasWriteAccess === 'function' ? hasWriteAccess('anlaesse') : true) ? '' : 'disabled'} onchange="AnlaesseModule.updateOrderStatus('${o.id}', this.value)">
                                            <option value="draft" ${o.status === 'draft' ? 'selected' : ''}>📝 Entwurf</option>
                                            <option value="ordered" ${o.status === 'ordered' ? 'selected' : ''}>📤 Bestellt</option>
                                            <option value="confirmed" ${o.status === 'confirmed' ? 'selected' : ''}>✅ Bestätigt</option>
                                            <option value="delivered" ${o.status === 'delivered' ? 'selected' : ''}>📦 Geliefert</option>
                                            <option value="cancelled" ${o.status === 'cancelled' ? 'selected' : ''}>❌ Storniert</option>
                                        </select>
                                    </td>
                                    <td class="text-center">
                                        ${(typeof hasWriteAccess === 'function' ? hasWriteAccess('anlaesse') : true) ? `
                                        <button type="button" class="btn btn-outline-danger btn-sm rounded-pill px-2.5 anl-icon-btn" onclick="AnlaesseModule.deleteOrder('${o.id}')" title="Löschen" aria-label="Bestellung ${escapeHtml(o.item_description)} löschen">
                                            <i class="fas fa-trash" aria-hidden="true"></i>
                                        </button>
                                        ` : '<span class="text-muted">–</span>'}
                                    </td>
                                </tr>
                            `).join('')}
                        </tbody>
                    </table>
                </div>
            </div>
        `;
    }

    // ─────────────────────────────────────────────────────────────
    // TAB 4: ✅ CHECKLISTEN & VORBEREITUNG (6 PHASEN)
    // ─────────────────────────────────────────────────────────────
    function renderChecklistsTab() {
        const phases = ['Vorbereitung', 'Einkauf', 'Aufbau', 'Durchführung', 'Abbau', 'Nachbereitung'];

        // Statistiken
        const totalTasks = state.checklists.length;
        const doneTasks = state.checklists.filter(c => c.status === 'completed').length;
        const pct = totalTasks > 0 ? Math.round((doneTasks / totalTasks) * 100) : 0;

        return `
            <div class="card border-0 shadow-sm rounded-4 p-3 p-md-4 bg-white">
                <div class="d-flex justify-content-between align-items-center mb-4 flex-wrap gap-2">
                    <div>
                        <h5 class="fw-bold mb-1 text-primary">
                            <i class="fas fa-list-check me-2" aria-hidden="true"></i>Checklisten & Phasen-Aufgaben
                        </h5>
                        <p class="text-muted small mb-0">Systematische Vorbereitung in 6 Phasen von der Planung bis zur Nachbereitung</p>
                    </div>
                    <div class="d-flex align-items-center flex-wrap gap-2 gap-sm-3">
                        <div class="text-end">
                            <div class="small text-muted">Fortschritt: ${doneTasks} von ${totalTasks} Aufgaben</div>
                            <div class="progress" style="width: 140px; height: 8px;">
                                <div class="progress-bar bg-success" role="progressbar" style="width: ${pct}%;" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100" aria-label="Checklisten-Fortschritt"></div>
                            </div>
                        </div>
                        <button type="button" class="btn btn-primary btn-sm rounded-pill px-3 fw-bold shadow-sm" onclick="AnlaesseModule.openAddChecklistModal()">
                            <i class="fas fa-plus me-1" aria-hidden="true"></i>Aufgabe anlegen
                        </button>
                    </div>
                </div>

                <!-- PHASEN-ACCORDION ODER GRUPPIERUNG -->
                <div class="row g-3">
                    ${phases.map(phase => {
                        const phaseTasks = state.checklists.filter(c => c.phase === phase);
                        const phaseDone = phaseTasks.filter(c => c.status === 'completed').length;
                        return `
                            <div class="col-lg-6">
                                <div class="card h-100 border rounded-4 p-3.5 shadow-sm" style="background: #ffffff;">
                                    <div class="d-flex justify-content-between align-items-center flex-wrap gap-2 mb-3 pb-2 border-bottom">
                                        <div class="d-flex align-items-center gap-2">
                                            <span class="badge rounded-pill bg-primary px-2.5 py-1">
                                                ${getPhaseIcon(phase)} ${phase}
                                            </span>
                                            <span class="small text-muted fw-semibold">(${phaseDone}/${phaseTasks.length} erledigt)</span>
                                        </div>
                                        <button type="button" class="btn btn-sm btn-outline-primary rounded-pill py-0 px-2 anl-compact-btn" style="font-size: 0.75rem;" onclick="AnlaesseModule.openAddChecklistModal('${phase}')">
                                            <i class="fas fa-plus me-1" aria-hidden="true"></i>Task
                                        </button>
                                    </div>

                                    <div class="d-flex flex-column gap-2">
                                        ${phaseTasks.length === 0 ? `
                                            <div class="text-muted small text-center py-3">Keine Aufgaben in dieser Phase.</div>
                                        ` : phaseTasks.map(t => `
                                            <div class="d-flex align-items-center justify-content-between p-2 rounded-3 border ${t.status === 'completed' ? 'bg-light opacity-75' : 'bg-white'}" style="transition: all 0.2s;">
                                                <div class="d-flex align-items-center gap-2.5 flex-grow-1" style="min-width: 0;">
                                                    <input class="form-check-input mt-0 fs-5 flex-shrink-0" type="checkbox" aria-label="Aufgabe ${escapeHtml(t.task)} erledigt" ${t.status === 'completed' ? 'checked' : ''} onchange="AnlaesseModule.toggleChecklist('${t.id}', this.checked)" style="cursor: pointer;">
                                                    <div style="min-width: 0;">
                                                        <div class="fw-semibold text-dark ${t.status === 'completed' ? 'text-decoration-line-through text-muted' : ''}">
                                                            ${escapeHtml(t.task)}
                                                        </div>
                                                        <div class="d-flex align-items-center flex-wrap gap-2 small text-muted">
                                                            ${t.assigned_to ? `<span><i class="fas fa-user text-secondary me-1" aria-hidden="true"></i>${escapeHtml(t.assigned_to)}</span>` : ''}
                                                            ${t.due_date ? `<span><i class="fas fa-clock text-primary me-1" aria-hidden="true"></i>${formatDate(t.due_date)}</span>` : ''}
                                                        </div>
                                                    </div>
                                                </div>
                                                <div class="d-flex align-items-center gap-1.5 ms-2 flex-shrink-0">
                                                    ${getPriorityBadge(t.priority)}
                                                    <button type="button" class="btn btn-sm btn-link text-danger p-0 ms-1 anl-icon-btn" onclick="AnlaesseModule.deleteChecklist('${t.id}')" title="Löschen" aria-label="Aufgabe ${escapeHtml(t.task)} löschen">
                                                        <i class="fas fa-times" aria-hidden="true"></i>
                                                    </button>
                                                </div>
                                            </div>
                                        `).join('')}
                                    </div>
                                </div>
                            </div>
                        `;
                    }).join('')}
                </div>
            </div>
        `;
    }

    function getPhaseIcon(phase) {
        switch (phase) {
            case 'Vorbereitung': return '<i class="fas fa-clipboard-list me-1"></i>';
            case 'Einkauf': return '<i class="fas fa-basket-shopping me-1"></i>';
            case 'Aufbau': return '<i class="fas fa-hammer me-1"></i>';
            case 'Durchführung': return '<i class="fas fa-champagne-glasses me-1"></i>';
            case 'Abbau': return '<i class="fas fa-dolly me-1"></i>';
            case 'Nachbereitung': return '<i class="fas fa-receipt me-1"></i>';
            default: return '<i class="fas fa-check me-1"></i>';
        }
    }

    function getPriorityBadge(priority) {
        switch (priority) {
            case 'urgent':
                return '<span class="badge bg-danger rounded-pill px-2 py-0.5" style="font-size: 0.7rem;">Dringend</span>';
            case 'high':
                return '<span class="badge bg-warning text-dark rounded-pill px-2 py-0.5" style="font-size: 0.7rem;">Hoch</span>';
            case 'medium':
                return '<span class="badge bg-primary-subtle text-primary rounded-pill px-2 py-0.5" style="font-size: 0.7rem;">Mittel</span>';
            case 'low':
                return '<span class="badge bg-light text-muted border rounded-pill px-2 py-0.5" style="font-size: 0.7rem;">Tief</span>';
            default:
                return '';
        }
    }

    // ─────────────────────────────────────────────────────────────
    // TAB 5: 👥 HELFER & STÄNDE / SCHICHTEN
    // ─────────────────────────────────────────────────────────────
    // ─────────────────────────────────────────────────────────────
    // TAB 5: 👥 HELFER & STÄNDE / SCHICHTEN (APLANO-MATRIX)
    // ─────────────────────────────────────────────────────────────
    function getStationMeta(areaName) {
        const name = (areaName || '').toLowerCase();
        if (name.includes('kasse')) return { icon: '💵', color: '#10b981' };
        if (name.includes('grill') || name.includes('küche') || name.includes('essen')) return { icon: '🥩', color: '#ef4444' };
        if (name.includes('ausschank') || name.includes('bier') || name.includes('getränk')) return { icon: '🍺', color: '#f59e0b' };
        if (name.includes('bar') || name.includes('drink')) return { icon: '🍸', color: '#8b5cf6' };
        if (name.includes('service') || name.includes('tisch')) return { icon: '🍽️', color: '#3b82f6' };
        if (name.includes('springer') || name.includes('abwasch') || name.includes('reinigung')) return { icon: '🧹', color: '#64748b' };
        if (name.includes('standblatt') || name.includes('schiess') || name.includes('büro')) return { icon: '🎯', color: '#0ea5e9' };
        return { icon: '📍', color: '#0284c7' };
    }

    function getInitials(name) {
        if (!name) return '??';
        const parts = name.trim().split(/\s+/);
        if (parts.length === 1) return parts[0].substring(0, 2).toUpperCase();
        return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
    }

    function renderShiftsTab() {
        const totalHelpersNeeded = state.shifts.reduce((acc, s) => acc + (parseInt(s.required_helpers) || 1), 0);
        const totalHelpersAssigned = state.shiftAssignments.length;
        const fillPercentage = totalHelpersNeeded > 0 ? Math.round((totalHelpersAssigned / totalHelpersNeeded) * 100) : 0;
        const isManager = (typeof hasWriteAccess === 'function' ? hasWriteAccess('anlaesse') : true);

        return `
            <div class="card border-0 shadow-sm rounded-4 p-3 p-md-4 bg-white">
                <!-- KOPFZEILE MIT STATS & AKTIONEN -->
                <div class="d-flex justify-content-between align-items-center mb-4 flex-wrap gap-3 pb-3 border-bottom">
                    <div>
                        <div class="d-flex align-items-center flex-wrap gap-2 mb-1">
                            <span class="badge bg-primary text-white px-2.5 py-1 rounded-pill fw-bold" style="font-size: 0.75rem;">
                                <i class="fas fa-calendar-check me-1" aria-hidden="true"></i>Aplano Schichtplaner
                            </span>
                            <h5 class="fw-bold mb-0 text-dark">Helfer, Stände & Einsatzplanung</h5>
                        </div>
                        <p class="text-muted small mb-0">Einsatzplanung für Grill, Ausschank, Kasse, Service & Helfer-Zuteilungen</p>
                    </div>

                    <!-- RECHTE AKTIONEN: VIEW-TOGGLE, PRINT, ADD -->
                    <div class="d-flex align-items-center gap-2 flex-wrap">
                        <!-- BESETZUNGS-FORTSCHRITT -->
                        <div class="bg-light px-3 py-1.5 rounded-pill border d-flex align-items-center gap-2">
                            <span class="small text-muted fw-semibold">Besetzung:</span>
                            <span class="fw-bold ${totalHelpersAssigned >= totalHelpersNeeded ? 'text-success' : 'text-warning-emphasis'}">
                                ${totalHelpersAssigned}/${totalHelpersNeeded} (${fillPercentage}%)
                            </span>
                            <div class="progress" style="width: 60px; height: 6px;">
                                <div class="progress-bar ${totalHelpersAssigned >= totalHelpersNeeded ? 'bg-success' : 'bg-warning'}" style="width: ${Math.min(fillPercentage, 100)}%;"></div>
                            </div>
                        </div>

                        <!-- ANSICHT-UMSCHALTER (APLANO MATRIX VS. KARTEN) -->
                        <div class="btn-group btn-group-sm rounded-pill shadow-sm" role="group" aria-label="Schichtplan-Ansicht">
                            <button type="button" class="btn ${state.shiftViewMode === 'aplano' ? 'btn-primary fw-bold' : 'btn-outline-secondary'}" onclick="AnlaesseModule.setShiftViewMode('aplano')" title="Aplano Timeline Matrix">
                                <i class="fas fa-table-cells me-1" aria-hidden="true"></i>Aplano Matrix
                            </button>
                            <button type="button" class="btn ${state.shiftViewMode === 'cards' ? 'btn-primary fw-bold' : 'btn-outline-secondary'}" onclick="AnlaesseModule.setShiftViewMode('cards')" title="Karten-Liste">
                                <i class="fas fa-id-card me-1" aria-hidden="true"></i>Karten
                            </button>
                        </div>

                        <!-- DRUCK-BUTTON -->
                        <button type="button" class="btn btn-outline-secondary btn-sm rounded-pill px-3 fw-semibold shadow-sm" onclick="AnlaesseModule.printShiftSchedule()" title="Schichtplan für Aushang im Festzelt drucken">
                            <i class="fas fa-print me-1" aria-hidden="true"></i>Drucken (A4)
                        </button>

                        ${isManager ? `
                        <button type="button" class="btn btn-primary btn-sm rounded-pill px-3 fw-bold shadow-sm" onclick="AnlaesseModule.openAddShiftModal()">
                            <i class="fas fa-plus me-1" aria-hidden="true"></i>Schicht hinzufügen
                        </button>
                        ` : ''}
                    </div>
                </div>

                <!-- FREIGABE IM MITGLIEDERBEREICH BANNER -->
                <div class="card p-3 shadow-sm border-0 rounded-4 mb-4" style="background: rgba(14, 165, 233, 0.05); border: 1px solid rgba(14, 165, 233, 0.2) !important;">
                    <div class="d-flex justify-content-between align-items-center flex-wrap gap-3">
                        <div class="d-flex align-items-center gap-3">
                            <div class="rounded-circle d-flex align-items-center justify-content-center anl-icon-circle" aria-hidden="true" style="width: 40px; height: 40px; font-size: 1.2rem; background: rgba(14, 165, 233, 0.15); color: #0ea5e9;">
                                👥
                            </div>
                            <div>
                                <div class="fw-bold text-dark">Freigabe im Mitgliederbereich (Website intern.html)</div>
                                <div class="small text-muted" id="schichtplan-visibility-desc">
                                    Steuere, ob der Tab «📅 Helfer- &amp; Schichtplan» für Vereinsmitglieder auf der Website sichtbar ist.
                                </div>
                            </div>
                        </div>
                        <div class="d-flex align-items-center flex-wrap gap-2">
                            <div class="form-check form-switch fs-5 mb-0 anl-switch-wrap">
                                <input class="form-check-input" type="checkbox" role="switch" id="toggle-schichtplan-visibility" aria-describedby="schichtplan-visibility-desc" onchange="AnlaesseModule.toggleSchichtplanVisibility(this.checked)">
                                <label class="form-check-label visually-hidden" for="toggle-schichtplan-visibility">Helfer- und Schichtplan im Mitgliederbereich freigeben</label>
                            </div>
                            <span class="badge rounded-pill px-3 py-2 fw-bold bg-light text-secondary border" id="badge-schichtplan-visibility" role="status" aria-live="polite" style="font-size: 0.85rem;">
                                Wird geladen...
                            </span>
                        </div>
                    </div>
                </div>

                ${state.shifts.length === 0 ? `
                    <div class="text-center py-5 text-muted">
                        <i class="fas fa-person-circle-question fa-3x mb-3 text-secondary opacity-50" aria-hidden="true"></i>
                        <h6 class="fw-bold text-dark">Noch keine Schichten oder Stände definiert</h6>
                        <p class="small text-muted mb-3">Erstelle jetzt die Schichten für Grill, Kasse, Ausschank und Service.</p>
                        ${isManager ? `
                        <button type="button" class="btn btn-primary btn-sm rounded-pill px-4 fw-bold shadow-sm" onclick="AnlaesseModule.openAddShiftModal()">
                            <i class="fas fa-plus me-1" aria-hidden="true"></i>Erste Schicht anlegen
                        </button>
                        ` : ''}
                    </div>
                ` : (state.shiftViewMode === 'aplano' ? renderAplanoMatrix(isManager) : renderShiftCards(isManager))}
            </div>
        `;
    }

    // APLANO TIMELINE MATRIX LAYOUT
    function renderAplanoMatrix(isManager) {
        // 1. Alle eindeutigen Bereiche / Stände ermitteln
        const distinctAreas = Array.from(new Set(state.shifts.map(s => s.area))).filter(Boolean);
        if (distinctAreas.length === 0) distinctAreas.push('Allgemein');

        // 2. Alle eindeutigen Zeitslots ermitteln
        const slotsMap = new Map();
        state.shifts.forEach(s => {
            const startClean = s.start_time.substring(0, 5);
            const endClean = s.end_time.substring(0, 5);
            const key = `${startClean} - ${endClean}`;
            if (!slotsMap.has(key)) {
                slotsMap.set(key, { key, startClean, endClean });
            }
        });

        const sortedSlots = Array.from(slotsMap.values()).sort((a, b) => a.startClean.localeCompare(b.startClean));

        return `
            <div class="aplano-matrix-container table-responsive rounded-4 border shadow-sm" tabindex="0" role="region" aria-label="Aplano Schicht-Matrix" style="overflow-x: auto; background: #ffffff;">
                <table class="table table-bordered mb-0 align-middle exclude-responsive" id="anl-table-matrix" style="min-width: 800px; border-collapse: separate; border-spacing: 0;">
                    <thead style="background: #f8fafc;">
                        <tr>
                            <th class="anl-matrix-area-col" style="width: 240px; padding: 14px 18px; border-bottom: 2px solid #e2e8f0; font-size: 0.85rem; font-weight: 800; color: #475569; text-transform: uppercase; letter-spacing: 0.5px;">
                                Bereich / Stand
                            </th>
                            ${sortedSlots.map(slot => `
                                <th style="padding: 14px 18px; border-bottom: 2px solid #e2e8f0; min-width: 220px; font-size: 0.9rem; font-weight: 800; color: #1e293b;">
                                    <div><i class="fas fa-clock text-primary me-1.5 opacity-75" aria-hidden="true"></i>${slot.startClean} – ${slot.endClean} Uhr</div>
                                </th>
                            `).join('')}
                        </tr>
                    </thead>
                    <tbody>
                        ${distinctAreas.map(area => {
                            const meta = getStationMeta(area);
                            return `
                                <tr>
                                    <!-- STAND-HEADER SPALTE -->
                                    <td class="anl-matrix-area-col" style="background: #fafafa; border-right: 2px solid #e2e8f0; border-left: 5px solid ${meta.color}; padding: 16px;">
                                        <div class="d-flex align-items-center gap-2.5">
                                            <span aria-hidden="true" style="font-size: 1.5rem; line-height: 1;">${meta.icon}</span>
                                            <div>
                                                <div class="fw-bold text-dark" style="font-size: 0.98rem;">${escapeHtml(area)}</div>
                                                <span class="small text-muted" style="font-size: 0.75rem;">Standort & Station</span>
                                            </div>
                                        </div>
                                    </td>

                                    <!-- ZEITSLOT ZELLEN -->
                                    ${sortedSlots.map(slot => {
                                        const matchingShifts = state.shifts.filter(s => 
                                            s.area === area && 
                                            s.start_time.substring(0, 5) === slot.startClean && 
                                            s.end_time.substring(0, 5) === slot.endClean
                                        );

                                        if (matchingShifts.length === 0) {
                                            return `
                                                <td style="background: #ffffff; padding: 12px; vertical-align: top; text-align: center;">
                                                    ${isManager ? `
                                                    <button type="button" class="btn btn-sm btn-outline-dashed text-muted w-100 py-3 rounded-3" style="border: 1px dashed #cbd5e1; font-size: 0.8rem;" onclick="AnlaesseModule.openAddShiftModal('${escapeHtml(escapeJs(area))}', '${escapeHtml(escapeJs(slot.startClean))}', '${escapeHtml(escapeJs(slot.endClean))}')">
                                                        <i class="fas fa-plus me-1 text-primary" aria-hidden="true"></i>Schicht anlegen
                                                    </button>
                                                    ` : '<span class="text-muted small opacity-50">–</span>'}
                                                </td>
                                            `;
                                        }

                                        return `
                                            <td style="background: #ffffff; padding: 12px; vertical-align: top;">
                                                <div class="d-flex flex-column gap-2">
                                                    ${matchingShifts.map(sh => renderAplanoShiftCard(sh, meta, isManager)).join('')}
                                                </div>
                                            </td>
                                        `;
                                    }).join('')}
                                </tr>
                            `;
                        }).join('')}
                    </tbody>
                </table>
            </div>
        `;
    }

    // EINZELNE APLANO SCHICHT-KARTE IN DER MATRIX
    function renderAplanoShiftCard(shift, meta, isManager) {
        const assignments = state.shiftAssignments.filter(a => a.shift_id === shift.id);
        const req = shift.required_helpers || 1;
        const count = assignments.length;

        let statusClass = 'bg-success-subtle text-success border-success-subtle';
        let statusText = `● ${count}/${req} Voll`;
        if (count === 0) {
            statusClass = 'bg-danger-subtle text-danger border-danger-subtle';
            statusText = `● 0/${req} Offen`;
        } else if (count < req) {
            statusClass = 'bg-warning-subtle text-warning-emphasis border-warning-subtle';
            statusText = `● ${count}/${req} Teilweise`;
        }

        return `
            <div class="card border rounded-3 p-2.5 shadow-sm" style="background: #ffffff; border-top: 3px solid ${meta.color} !important;">
                <div class="d-flex justify-content-between align-items-center mb-1.5">
                    <span class="badge ${statusClass} border rounded-pill px-2 py-0.5" style="font-size: 0.72rem; font-weight: 700;">
                        ${statusText}
                    </span>
                    <span class="small fw-bold text-dark" style="font-size: 0.8rem;">
                        ${escapeHtml(shift.role_name)}
                    </span>
                </div>

                ${shift.description ? `
                    <div class="text-muted small mb-2 text-truncate" style="font-size: 0.75rem;" title="${escapeHtml(shift.description)}">
                        ${escapeHtml(shift.description)}
                    </div>
                ` : ''}

                <!-- HELFER-LISTE -->
                <div class="d-flex flex-column gap-1 mb-2">
                    ${assignments.map(a => `
                        <div class="d-flex justify-content-between align-items-center p-1.5 rounded-2 bg-light border" style="font-size: 0.78rem;">
                            <div class="d-flex align-items-center gap-1.5 text-truncate" style="max-width: 80%;">
                                <div class="rounded-circle bg-primary text-white d-flex align-items-center justify-content-center fw-bold" style="width: 20px; height: 20px; font-size: 0.65rem; flex-shrink: 0;">
                                    ${getInitials(a.helper_name)}
                                </div>
                                <span class="fw-semibold text-dark text-truncate" title="${escapeHtml(a.helper_name)}">
                                    ${escapeHtml(a.helper_name)}
                                </span>
                            </div>
                            <div class="d-flex align-items-center gap-1">
                                ${isManager ? `
                                <button type="button" class="btn btn-sm text-danger p-0 border-0 bg-transparent anl-icon-btn" onclick="AnlaesseModule.removeHelperAssignment('${a.id}')" title="Zuteilung aufheben" aria-label="Zuteilung für ${escapeHtml(a.helper_name)} aufheben">
                                    <i class="fas fa-times" aria-hidden="true" style="font-size: 0.75rem;"></i>
                                </button>
                                ` : ''}
                            </div>
                        </div>
                    `).join('')}
                </div>

                <!-- AKTIONEN -->
                <div class="d-flex justify-content-between align-items-center mt-auto pt-1.5 border-top">
                    ${(isManager && count < req) ? `
                    <button type="button" class="btn btn-sm btn-outline-primary rounded-pill py-0.5 px-2 anl-compact-btn" style="font-size: 0.72rem; font-weight: 600;" onclick="AnlaesseModule.openAssignHelperModal('${shift.id}')">
                        <i class="fas fa-user-plus me-1" aria-hidden="true"></i>Helfer zuweisen
                    </button>
                    ` : '<div></div>'}

                    ${isManager ? `
                    <button type="button" class="btn btn-sm text-muted p-0 border-0 bg-transparent ms-auto anl-icon-btn" onclick="AnlaesseModule.deleteShift('${shift.id}')" title="Schicht löschen" aria-label="Schicht ${escapeHtml(shift.role_name)} löschen">
                        <i class="fas fa-trash-can" aria-hidden="true" style="font-size: 0.75rem;"></i>
                    </button>
                    ` : ''}
                </div>
            </div>
        `;
    }

    // ALTERNATIVE DETAIL-KARTEN ANSICHT
    function renderShiftCards(isManager) {
        return `
            <div class="row g-3">
                ${state.shifts.map(shift => {
                    const assignments = state.shiftAssignments.filter(a => a.shift_id === shift.id);
                    const isFilled = assignments.length >= shift.required_helpers;
                    const meta = getStationMeta(shift.area);

                    return `
                        <div class="col-lg-6">
                            <div class="card h-100 border rounded-4 p-3.5 shadow-sm ${isFilled ? 'border-success-subtle' : 'border-warning-subtle'}" style="background: #ffffff; border-left: 5px solid ${meta.color} !important;">
                                <div class="d-flex justify-content-between align-items-start mb-2">
                                    <div>
                                        <span class="badge bg-light text-primary border fw-bold px-2.5 py-1 mb-1">
                                            ${meta.icon} ${escapeHtml(shift.area)}
                                        </span>
                                        <h5 class="fw-bold text-dark mb-0">${escapeHtml(shift.role_name)}</h5>
                                    </div>
                                    <div>
                                        <span class="badge ${isFilled ? 'bg-success-subtle text-success border border-success-subtle' : 'bg-warning-subtle text-warning-emphasis border border-warning-subtle'} rounded-pill px-2.5 py-1">
                                            ${assignments.length} / ${shift.required_helpers} Helfer
                                        </span>
                                    </div>
                                </div>

                                <div class="small text-muted mb-3">
                                    <i class="fas fa-clock text-primary me-1" aria-hidden="true"></i>${formatTime(shift.start_time)} – ${formatTime(shift.end_time)} Uhr
                                    ${shift.description ? `<div class="mt-1 text-secondary">${escapeHtml(shift.description)}</div>` : ''}
                                </div>

                                <!-- EINGETEILTE HELFER -->
                                <div class="border-top pt-2.5 mb-3">
                                    <div class="d-flex justify-content-between align-items-center flex-wrap gap-2 mb-2">
                                        <span class="small fw-bold text-muted text-uppercase">Eingeteilte Helfer:</span>
                                        ${isManager ? `
                                        <button type="button" class="btn btn-sm btn-outline-primary rounded-pill py-0 px-2 anl-compact-btn" style="font-size: 0.75rem;" onclick="AnlaesseModule.openAssignHelperModal('${shift.id}')">
                                            <i class="fas fa-user-plus me-1" aria-hidden="true"></i>Helfer zuweisen
                                        </button>
                                        ` : ''}
                                    </div>

                                    <div class="d-flex flex-column gap-1.5">
                                        ${assignments.length === 0 ? `
                                            <div class="text-muted small fst-italic py-1">Noch kein Helfer eingeteilt.</div>
                                        ` : assignments.map(a => `
                                            <div class="d-flex justify-content-between align-items-center p-2 rounded-3 bg-light border">
                                                <div class="d-flex align-items-center gap-2">
                                                    <div class="rounded-circle bg-primary text-white d-flex align-items-center justify-content-center fw-bold anl-icon-circle" style="width: 24px; height: 24px; font-size: 0.7rem;">
                                                        ${getInitials(a.helper_name)}
                                                    </div>
                                                    <div>
                                                        <div class="fw-semibold text-dark small">${escapeHtml(a.helper_name)}</div>
                                                        <div class="text-muted" style="font-size: 0.72rem;">${escapeHtml(a.helper_phone || a.helper_email || '')}</div>
                                                    </div>
                                                </div>
                                                <div class="d-flex align-items-center gap-1">
                                                    ${isManager ? `
                                                    <button type="button" class="btn btn-sm ${a.confirmed_by_helper ? 'btn-success' : 'btn-outline-secondary'} py-0 px-2 rounded-pill anl-compact-btn" style="font-size: 0.72rem;" onclick="AnlaesseModule.toggleHelperConfirmation('${a.id}', ${!a.confirmed_by_helper})" title="Bestätigungsstatus umschalten">
                                                        <i class="fas ${a.confirmed_by_helper ? 'fa-check-circle' : 'fa-clock'} me-1" aria-hidden="true"></i>${a.confirmed_by_helper ? 'Bestätigt' : 'Offen'}
                                                    </button>
                                                    <button type="button" class="btn btn-sm btn-link text-danger p-0 ms-1 anl-icon-btn" onclick="AnlaesseModule.removeHelperAssignment('${a.id}')" title="Helfer entfernen" aria-label="Helfer ${escapeHtml(a.helper_name)} entfernen">
                                                        <i class="fas fa-trash" aria-hidden="true"></i>
                                                    </button>
                                                    ` : `
                                                    <span class="badge ${a.confirmed_by_helper ? 'bg-success' : 'bg-secondary'} small">
                                                        ${a.confirmed_by_helper ? 'Bestätigt' : 'Offen'}
                                                    </span>
                                                    `}
                                                </div>
                                            </div>
                                        `).join('')}
                                    </div>
                                </div>

                                ${isManager ? `
                                <div class="d-flex justify-content-end mt-auto pt-2 border-top">
                                    <button type="button" class="btn btn-sm btn-outline-danger rounded-pill px-2.5 py-0.5 anl-compact-btn" style="font-size: 0.75rem;" onclick="AnlaesseModule.deleteShift('${shift.id}')">
                                        <i class="fas fa-trash me-1" aria-hidden="true"></i>Schicht löschen
                                    </button>
                                </div>
                                ` : ''}
                            </div>
                        </div>
                    `;
                }).join('')}
            </div>
        `;
    }

    function setShiftViewMode(mode) {
        state.shiftViewMode = mode;
        switchTab('shifts');
    }

    function printShiftSchedule() {
        const activeEvent = state.events.find(e => e.id === state.activeEventId);
        const eventTitle = activeEvent ? activeEvent.name : 'Vereinsanlass';
        const eventDate = activeEvent ? formatDate(activeEvent.event_date) : '';

        const printWin = window.open('', '_blank');
        if (!printWin) {
            anlAlert('Popup blockiert', 'Der Popup-Blocker verhindert das Druckfenster. Bitte erlaube Popups für diese Seite.', 'warning');
            return;
        }
        printWin.opener = null;

        const distinctAreas = Array.from(new Set(state.shifts.map(s => s.area))).filter(Boolean);

        const rowsHtml = distinctAreas.map(area => {
            const areaShifts = state.shifts.filter(s => s.area === area).sort((a, b) => a.start_time.localeCompare(b.start_time));
            return `
                <tr>
                    <td style="font-weight: bold; background: #f1f5f9; padding: 10px; border: 1px solid #cbd5e1; width: 200px;">
                        ${escapeHtml(area)}
                    </td>
                    <td style="padding: 10px; border: 1px solid #cbd5e1;">
                        <div style="display: flex; flex-direction: column; gap: 8px;">
                            ${areaShifts.map(sh => {
                                const assignments = state.shiftAssignments.filter(a => a.shift_id === sh.id);
                                return `
                                    <div style="border-bottom: 1px dotted #ccc; padding-bottom: 4px;">
                                        <strong>${formatTime(sh.start_time)} – ${formatTime(sh.end_time)} Uhr:</strong> ${escapeHtml(sh.role_name)} 
                                        (${assignments.length}/${sh.required_helpers} Helfer)<br>
                                        <span style="color: #333;">Helfer: ${assignments.length > 0 ? assignments.map(a => `${escapeHtml(a.helper_name)}${a.helper_phone ? ` (${escapeHtml(a.helper_phone)})` : ''}`).join(', ') : '<em>Noch niemand eingeteilt</em>'}</span>
                                    </div>
                                `;
                            }).join('')}
                        </div>
                    </td>
                </tr>
            `;
        }).join('');

        printWin.document.write(`
            <!DOCTYPE html>
            <html>
            <head>
                <title>Schichtplan – ${escapeHtml(eventTitle)}</title>
                <style>
                    body { font-family: -apple-system, Arial, sans-serif; margin: 20px; color: #111; }
                    h2 { margin: 0 0 4px 0; color: #0f3a5d; }
                    .meta { color: #666; margin-bottom: 20px; font-size: 14px; }
                    table { width: 100%; border-collapse: collapse; font-size: 13px; }
                    @media print {
                        @page { size: landscape; margin: 15mm; }
                        body { margin: 0; }
                    }
                </style>
            </head>
            <body>
                <h2>🎯 Sportschützen Muhen – Helfer- &amp; Schichtplan</h2>
                <div class="meta"><strong>Anlass:</strong> ${escapeHtml(eventTitle)} | <strong>Datum:</strong> ${eventDate} | Stand: ${new Date().toLocaleDateString('de-CH')}</div>
                <table>
                    <thead>
                        <tr style="background: #0f3a5d; color: white;">
                            <th style="padding: 8px; border: 1px solid #0f3a5d; text-align: left;">Stand / Bereich</th>
                            <th style="padding: 8px; border: 1px solid #0f3a5d; text-align: left;">Schichten &amp; eingeteilte Helfer</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${rowsHtml}
                    </tbody>
                </table>
                <script>
                    window.onload = function() { window.print(); }
                </script>
            </body>
            </html>
        `);
        printWin.document.close();
    }

    // ─────────────────────────────────────────────────────────────
    // TAB 6: 📊 EVENT-CONTROLLING & MARGE (v_event_controlling)
    // ─────────────────────────────────────────────────────────────
    function renderControllingTab() {
        const c = state.controlling;
        const activeEvent = state.events.find(e => e.id === state.activeEventId);

        if (!activeEvent) {
            return `<div class="alert alert-warning">Bitte wähle zuerst einen Anlass aus.</div>`;
        }

        const plannedCost = parseFloat(c ? c.planned_cost : 0) || 0;
        const actualCost = parseFloat(c ? c.actual_cost : 0) || 0;
        const plannedRevenue = parseFloat(c ? c.planned_revenue : 0) || 0;
        const actualRevenue = parseFloat(c ? c.actual_revenue : 0) || 0;
        const grossMargin = actualRevenue > 0 ? (actualRevenue - actualCost) : (plannedRevenue - plannedCost);
        const totalHelperHours = parseFloat(c ? c.total_helper_hours : 0) || 0;
        const marginPerHour = totalHelperHours > 0 ? (grossMargin / totalHelperHours) : 0;

        return `
            <div class="card border-0 shadow-sm rounded-4 p-3 p-md-4 bg-white">
                <div class="d-flex justify-content-between align-items-center mb-4 flex-wrap gap-2">
                    <div>
                        <h5 class="fw-bold mb-1 text-primary">
                            <i class="fas fa-chart-pie me-2" aria-hidden="true"></i>Event-Controlling & Marge
                        </h5>
                        <p class="text-muted small mb-0">Echtzeit-Auswertung über PostgreSQL View <code>v_event_controlling</code> (Punkt 16)</p>
                    </div>
                    <span class="badge bg-primary-subtle text-primary border border-primary-subtle rounded-pill px-3 py-1.5 fw-semibold">
                        <i class="fas fa-calendar-check me-1" aria-hidden="true"></i>${escapeHtml(activeEvent.name)}
                    </span>
                </div>

                <!-- 4 KPI KACHELN -->
                <div class="row g-3 mb-4">
                    <!-- Kachel 1: Kosten -->
                    <div class="col-lg-3 col-sm-6">
                        <div class="card p-3.5 border-0 rounded-4 shadow-sm h-100" style="background: linear-gradient(135deg, #fef2f2, #fee2e2);">
                            <div class="d-flex justify-content-between align-items-start mb-2">
                                <span class="small fw-bold text-danger text-uppercase">Gesamtkosten</span>
                                <i class="fas fa-receipt text-danger fs-5 opacity-75" aria-hidden="true"></i>
                            </div>
                            <h3 class="fw-bold text-dark mb-1">${formatCHF(actualCost > 0 ? actualCost : plannedCost)}</h3>
                            <div class="small text-muted">
                                Soll: ${formatCHF(plannedCost)} | Ist: ${formatCHF(actualCost)}
                            </div>
                        </div>
                    </div>

                    <!-- Kachel 2: Erlös -->
                    <div class="col-lg-3 col-sm-6">
                        <div class="card p-3.5 border-0 rounded-4 shadow-sm h-100" style="background: linear-gradient(135deg, #eff6ff, #dbeafe);">
                            <div class="d-flex justify-content-between align-items-start mb-2">
                                <span class="small fw-bold text-primary text-uppercase">Einnahmen (Erlös)</span>
                                <i class="fas fa-cash-register text-primary fs-5 opacity-75" aria-hidden="true"></i>
                            </div>
                            <h3 class="fw-bold text-dark mb-1">${formatCHF(actualRevenue > 0 ? actualRevenue : plannedRevenue)}</h3>
                            <div class="small text-muted">
                                Soll: ${formatCHF(plannedRevenue)} | Ist: ${formatCHF(actualRevenue)}
                            </div>
                        </div>
                    </div>

                    <!-- Kachel 3: Bruttomarge -->
                    <div class="col-lg-3 col-sm-6">
                        <div class="card p-3.5 border-0 rounded-4 shadow-sm h-100" style="background: linear-gradient(135deg, #ecfdf5, #d1fae5);">
                            <div class="d-flex justify-content-between align-items-start mb-2">
                                <span class="small fw-bold text-success text-uppercase">Bruttomarge (Gewinn)</span>
                                <i class="fas fa-sack-dollar text-success fs-5 opacity-75" aria-hidden="true"></i>
                            </div>
                            <h3 class="fw-bold text-success mb-1">${formatCHF(grossMargin)}</h3>
                            <div class="small text-muted">
                                Marge: ${plannedRevenue > 0 ? Math.round((grossMargin / plannedRevenue) * 100) : 0}% vom Umsatz
                            </div>
                        </div>
                    </div>

                    <!-- Kachel 4: Helfer-Effizienz -->
                    <div class="col-lg-3 col-sm-6">
                        <div class="card p-3.5 border-0 rounded-4 shadow-sm h-100" style="background: linear-gradient(135deg, #faf5ff, #f3e8ff);">
                            <div class="d-flex justify-content-between align-items-start mb-2">
                                <span class="small fw-bold text-purple text-uppercase" style="color: #7e22ce;">Helfer-Effizienz</span>
                                <i class="fas fa-stopwatch text-purple fs-5 opacity-75" aria-hidden="true" style="color: #7e22ce;"></i>
                            </div>
                            <h3 class="fw-bold text-dark mb-1">${marginPerHour.toFixed(2)} <span class="fs-6 fw-normal">CHF/Std.</span></h3>
                            <div class="small text-muted">
                                ${totalHelperHours.toFixed(1)} Helfer-Stunden geleistet
                            </div>
                        </div>
                    </div>
                </div>

                <!-- KATEGORIE-FINANZÜBERSICHT -->
                <h6 class="fw-bold text-dark mb-3">
                    <i class="fas fa-table-list me-1 text-primary" aria-hidden="true"></i>Finanzübersicht nach Sparten / Warengruppen
                </h6>
                <div class="table-responsive" tabindex="0" role="region" aria-label="Finanzübersicht nach Sparten">
                    <table class="table table-hover align-middle mb-0 exclude-responsive" id="anl-table-controlling">
                        <thead class="table-light text-muted small text-uppercase">
                            <tr>
                                <th>Kategorie / Sparte</th>
                                <th class="text-center">Artikelanzahl</th>
                                <th class="text-end">Kosten (Soll)</th>
                                <th class="text-end">Erlös (Soll)</th>
                                <th class="text-end">Bruttomarge</th>
                                <th class="text-end">Marge %</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${['Festwirtschaft', 'Grill', 'Getränke', 'Bar', 'Depot', 'Munition', 'Infrastruktur'].map(cat => {
                                const catItems = state.items.filter(i => i.category === cat);
                                if (catItems.length === 0) return '';
                                const cost = catItems.reduce((acc, i) => acc + ((parseFloat(i.order_qty) || 0) * (parseFloat(i.cost_price) || 0)), 0);
                                const rev = catItems.reduce((acc, i) => acc + ((parseFloat(i.order_qty) || 0) * (parseFloat(i.sales_price) || 0)), 0);
                                const m = rev - cost;
                                const pct = rev > 0 ? Math.round((m / rev) * 100) : 0;
                                return `
                                    <tr>
                                        <td class="fw-bold text-dark"><i class="fas fa-tag me-1 text-secondary"></i>${cat}</td>
                                        <td class="text-center">${catItems.length}</td>
                                        <td class="text-end font-monospace">${formatCHF(cost)}</td>
                                        <td class="text-end font-monospace">${formatCHF(rev)}</td>
                                        <td class="text-end font-monospace fw-bold text-success">${formatCHF(m)}</td>
                                        <td class="text-end font-monospace fw-semibold">${pct}%</td>
                                    </tr>
                                `;
                            }).join('')}
                        </tbody>
                    </table>
                </div>
            </div>
        `;
    }

    // ─────────────────────────────────────────────────────────────
    // INTERAKTIONEN & CRUD AKTIONEN
    // ─────────────────────────────────────────────────────────────

    // Tab-Wechsel
    function switchTab(tabKey) {
        state.activeTab = tabKey;
        const content = document.getElementById('anlaesse-tab-content');
        if (content) {
            content.innerHTML = renderCurrentTab();
        }
        // Button styles & aria-selected aktualisieren
        const tablist = document.querySelector('#view-anlaesse .custom-tabs');
        document.querySelectorAll('#view-anlaesse .custom-tabs .nav-link').forEach(btn => {
            btn.classList.remove('active', 'bg-primary', 'text-white');
            btn.classList.add('text-secondary');
            btn.setAttribute('aria-selected', 'false');
        });
        const activeBtn = document.querySelector(`#view-anlaesse .custom-tabs button[data-tab="${tabKey}"]`)
            || document.querySelector(`#view-anlaesse .custom-tabs button[onclick*="'${tabKey}'"]`);
        if (activeBtn) {
            activeBtn.classList.add('active', 'bg-primary', 'text-white');
            activeBtn.classList.remove('text-secondary');
            activeBtn.setAttribute('aria-selected', 'true');
            if (tablist && tablist.scrollWidth > tablist.clientWidth) {
                const prefersReduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
                tablist.scrollTo({
                    left: Math.max(0, activeBtn.offsetLeft - 12),
                    behavior: prefersReduced ? 'auto' : 'smooth'
                });
            }
        }
        if (tabKey === 'shifts') {
            setTimeout(loadSchichtplanVisibility, 50);
        }
    }

    function setCategoryFilter(cat) {
        state.filterCategory = cat;
        switchTab('items');
    }

    function setEventFilter(status) {
        state.filterStatus = status;
        switchTab('events');
    }

    function onSearch(query) {
        state.searchQuery = query;
        const grid = document.getElementById('anlaesse-events-grid');
        if (grid && state.activeTab === 'events') {
            grid.innerHTML = renderEventCardsHtml();
            return;
        }
        const content = document.getElementById('anlaesse-tab-content');
        if (content && state.activeTab === 'events') {
            content.innerHTML = renderEventsTab();
        }
    }

    function onSelectEvent(eventId) {
        if (!eventId) return;
        setActiveEvent(eventId);
    }

    // Dynamic Recalculation of Items based on Visitors input
    async function recalcWithVisitors() {
        const input = document.getElementById('quick-visitors-input');
        if (!input) return;
        const newVisitors = parseInt(input.value) || 0;
        if (newVisitors <= 0) {
            showToast('Bitte eine gültige Besucherzahl grösser als 0 eingeben.', 'warning');
            return;
        }

        const supa = getClient();
        if (!supa || !state.activeEventId) return;

        state.isRecalculating = true;
        renderLoadingIndicator(true);

        try {
            // 1. Event visitors in DB aktualisieren
            await supa.from('events').update({ expected_visitors: newVisitors }).eq('id', state.activeEventId);

            // 2. Empfohlene Mengen aller Artikel neu berechnen und speichern
            for (const item of state.items) {
                const qtyPerVis = parseFloat(item.qty_per_visitor) || 0;
                const safety = parseFloat(item.safety_factor) || 1.10;
                const recQty = Math.round((newVisitors * qtyPerVis * safety) * 10) / 10;

                await supa.from('event_items').update({
                    recommended_qty: recQty,
                    order_qty: recQty // Auch Bestellmenge synchronisieren
                }).eq('id', item.id);
            }

            showToast(`Mengenrechner für ${newVisitors} Besucher neu berechnet!`, 'success');
            await loadData();
        } catch (err) {
            console.error('Fehler bei Neuberechnung:', err);
            showToast('Fehler bei Neuberechnung: ' + err.message, 'danger');
        } finally {
            state.isRecalculating = false;
            renderLoadingIndicator(false);
        }
    }

    // Inline Quantity Update for Items
    async function updateItemQuantity(itemId, field, val) {
        const supa = getClient();
        if (!supa) return;
        const numVal = parseFloat(val) || 0;
        try {
            const patch = {};
            patch[field] = numVal;
            const { error } = await supa.from('event_items').update(patch).eq('id', itemId);
            if (error) throw error;
            showToast('Menge gespeichert', 'success');
            // Details im Hintergrund neu laden für Controlling-Aktualisierung
            if (state.activeEventId) {
                await loadActiveEventDetails(state.activeEventId);
            }
        } catch (err) {
            console.error('Fehler beim Aktualisieren der Menge:', err);
            showToast('Fehler: ' + err.message, 'danger');
        }
    }

    // Checklist Toggle
    async function toggleChecklist(taskId, isChecked) {
        const supa = getClient();
        if (!supa) return;
        const newStatus = isChecked ? 'completed' : 'pending';
        try {
            const { error } = await supa.from('event_checklists').update({ status: newStatus }).eq('id', taskId);
            if (error) throw error;
            // Lokalen State aktualisieren
            const task = state.checklists.find(t => t.id === taskId);
            if (task) task.status = newStatus;
            switchTab('checklists');
        } catch (err) {
            console.error('Fehler beim Aktualisieren der Aufgabe:', err);
            showToast('Fehler: ' + err.message, 'danger');
        }
    }

    // Helper Confirmation Toggle
    async function toggleHelperConfirmation(assignmentId, confirmed) {
        const supa = getClient();
        if (!supa) return;
        try {
            const { error } = await supa.from('event_shift_assignments').update({
                confirmed_by_helper: confirmed,
                confirmation_date: confirmed ? new Date().toISOString() : null
            }).eq('id', assignmentId);
            if (error) throw error;
            showToast(confirmed ? 'Einsatz bestätigt' : 'Bestätigung zurückgesetzt', 'success');
            await loadActiveEventDetails(state.activeEventId);
            switchTab('shifts');
        } catch (err) {
            console.error('Fehler bei Bestätigung:', err);
            showToast('Fehler: ' + err.message, 'danger');
        }
    }

    // Order Status Update
    async function updateOrderStatus(orderId, newStatus) {
        const supa = getClient();
        if (!supa) return;
        try {
            const { error } = await supa.from('event_orders').update({ status: newStatus }).eq('id', orderId);
            if (error) throw error;
            showToast('Bestellstatus aktualisiert', 'success');
        } catch (err) {
            console.error('Fehler beim Aktualisieren des Bestellstatus:', err);
            showToast('Fehler: ' + err.message, 'danger');
        }
    }

    // ─────────────────────────────────────────────────────────────
    // MODALS: ANLASS ERSTELLEN & AUS VORLAGE DUPLIZIEREN
    // ─────────────────────────────────────────────────────────────
    function openCreateModal() {
        if (typeof hasWriteAccess === 'function' && !hasWriteAccess('anlaesse')) {
            anlAlert('Keine Berechtigung', 'Du hast keine Berechtigung zum Erfassen von Anlässen.', 'danger');
            return;
        }
        const modalContainer = document.getElementById('anlaesse-modal-container');
        if (!modalContainer) return;

        modalContainer.innerHTML = `
            <div class="modal fade" id="modal-create-event" tabindex="-1" aria-labelledby="modal-create-event-title" aria-hidden="true">
                <div class="modal-dialog modal-dialog-centered modal-lg modal-dialog-scrollable">
                    <div class="modal-content border-0 shadow-lg rounded-4">
                        <div class="modal-header bg-primary text-white border-0 py-3">
                            <h5 class="modal-title fw-bold" id="modal-create-event-title"><i class="fas fa-calendar-plus me-2" aria-hidden="true"></i>Neuen Anlass erfassen</h5>
                            <button type="button" class="btn-close btn-close-white" data-bs-dismiss="modal" aria-label="Schliessen"></button>
                        </div>
                        <div class="modal-body p-3 p-md-4">
                            <form id="form-create-event" onsubmit="AnlaesseModule.submitCreateEvent(event)">
                                <div class="row g-3">
                                    <div class="col-md-8">
                                        <label for="ev-name" class="form-label small fw-bold">Name des Anlasses *</label>
                                        <input type="text" class="form-control" id="ev-name" required placeholder="z.B. Cupschiessen 2026">
                                    </div>
                                    <div class="col-md-4">
                                        <label for="ev-status" class="form-label small fw-bold">Status</label>
                                        <select class="form-select" id="ev-status">
                                            <option value="planned" selected>Geplant</option>
                                            <option value="active">Aktiv</option>
                                            <option value="draft">Entwurf</option>
                                        </select>
                                    </div>
                                    <div class="col-12 col-sm-4">
                                        <label for="ev-date" class="form-label small fw-bold">Datum *</label>
                                        <input type="date" class="form-control" id="ev-date" required value="${new Date().toISOString().split('T')[0]}">
                                    </div>
                                    <div class="col-6 col-sm-4">
                                        <label for="ev-start" class="form-label small fw-bold">Startzeit *</label>
                                        <input type="time" class="form-control" id="ev-start" required value="09:00">
                                    </div>
                                    <div class="col-6 col-sm-4">
                                        <label for="ev-end" class="form-label small fw-bold">Endzeit</label>
                                        <input type="time" class="form-control" id="ev-end" value="17:00">
                                    </div>
                                    <div class="col-md-6">
                                        <label for="ev-location" class="form-label small fw-bold">Ort</label>
                                        <input type="text" class="form-control" id="ev-location" value="Schiessanlage Muhen">
                                    </div>
                                    <div class="col-md-6">
                                        <label for="ev-manager" class="form-label small fw-bold">Verantwortlicher / Leitung</label>
                                        <input type="text" class="form-control" id="ev-manager" placeholder="z.B. Wirtschaftschef">
                                    </div>
                                    <div class="col-12 col-sm-6">
                                        <label for="ev-visitors" class="form-label small fw-bold">Erwartete Besucher (für Mengenrechner)</label>
                                        <input type="number" inputmode="numeric" class="form-control" id="ev-visitors" value="100" min="0">
                                    </div>
                                    <div class="col-12 col-sm-6">
                                        <label for="ev-budget" class="form-label small fw-bold">Budget (CHF)</label>
                                        <input type="number" inputmode="decimal" step="0.01" class="form-control" id="ev-budget" value="1500.00">
                                    </div>
                                    <div class="col-12">
                                        <label for="ev-desc" class="form-label small fw-bold">Beschreibung / Notizen</label>
                                        <textarea class="form-control" id="ev-desc" rows="2" placeholder="Zusätzliche Infos zum Festbetrieb..."></textarea>
                                    </div>
                                    <div class="col-12">
                                        <div class="form-check form-switch">
                                            <input class="form-check-input" type="checkbox" id="ev-is-template">
                                            <label class="form-check-label fw-semibold" for="ev-is-template">
                                                Als Vorlage speichern (kann für künftige Anlässe dupliziert werden)
                                            </label>
                                        </div>
                                    </div>
                                </div>
                                <div class="d-flex justify-content-end flex-wrap gap-2 mt-4 pt-3 border-top anl-modal-actions">
                                    <button type="button" class="btn btn-light rounded-pill px-4" data-bs-dismiss="modal">Abbrechen</button>
                                    <button type="submit" class="btn btn-primary rounded-pill px-4 fw-bold">Anlass speichern</button>
                                </div>
                            </form>
                        </div>
                    </div>
                </div>
            </div>
        `;

        const modal = bootstrap.Modal.getOrCreateInstance(document.getElementById('modal-create-event'));
        modal.show();
    }

    async function submitCreateEvent(e) {
        e.preventDefault();
        const supa = getClient();
        if (!supa) return;

        const newEvent = {
            name: document.getElementById('ev-name').value.trim(),
            status: document.getElementById('ev-status').value,
            event_date: document.getElementById('ev-date').value,
            start_time: document.getElementById('ev-start').value,
            end_time: document.getElementById('ev-end').value || null,
            location: document.getElementById('ev-location').value.trim(),
            manager_name: document.getElementById('ev-manager').value.trim(),
            expected_visitors: parseInt(document.getElementById('ev-visitors').value) || 0,
            budget: parseFloat(document.getElementById('ev-budget').value) || 0,
            description: document.getElementById('ev-desc').value.trim(),
            is_template: document.getElementById('ev-is-template').checked
        };

        try {
            const { data, error } = await supa.from('events').insert([newEvent]).select().single();
            if (error) throw error;
            showToast('Anlass erfolgreich erstellt!', 'success');
            bootstrap.Modal.getInstance(document.getElementById('modal-create-event')).hide();
            await loadData();
            if (data && data.id) {
                setActiveEvent(data.id, 'items');
            }
        } catch (err) {
            console.error('Fehler beim Erstellen des Anlasses:', err);
            showToast('Fehler: ' + err.message, 'danger');
        }
    }

    // Duplizieren aus Vorlage (RPC)
    function openDuplicateModal(preselectTemplateId = null) {
        if (typeof hasWriteAccess === 'function' && !hasWriteAccess('anlaesse')) {
            anlAlert('Keine Berechtigung', 'Du hast keine Berechtigung zum Erfassen von Anlässen.', 'danger');
            return;
        }
        const templates = state.events.filter(e => e.is_template);
        if (templates.length === 0) {
            showToast('Keine Vorlagen vorhanden. Markiere einen Anlass als Vorlage, um ihn zu duplizieren.', 'info');
            return;
        }

        const modalContainer = document.getElementById('anlaesse-modal-container');
        if (!modalContainer) return;

        const selTpl = preselectTemplateId || templates[0].id;
        const currentTpl = templates.find(t => t.id === selTpl) || templates[0];

        modalContainer.innerHTML = `
            <div class="modal fade" id="modal-duplicate-event" tabindex="-1" aria-labelledby="modal-duplicate-event-title" aria-hidden="true">
                <div class="modal-dialog modal-dialog-centered modal-dialog-scrollable">
                    <div class="modal-content border-0 shadow-lg rounded-4">
                        <div class="modal-header bg-primary text-white border-0 py-3">
                            <h5 class="modal-title fw-bold" id="modal-duplicate-event-title"><i class="fas fa-copy me-2" aria-hidden="true"></i>Anlass aus Vorlage erstellen</h5>
                            <button type="button" class="btn-close btn-close-white" data-bs-dismiss="modal" aria-label="Schliessen"></button>
                        </div>
                        <div class="modal-body p-3 p-md-4">
                            <form id="form-duplicate-event" onsubmit="AnlaesseModule.submitDuplicateTemplate(event)">
                                <div class="mb-3">
                                    <label for="dup-template-id" class="form-label small fw-bold">Vorlage auswählen *</label>
                                    <select class="form-select fw-semibold" id="dup-template-id" onchange="AnlaesseModule.onTemplateChange(this.value)">
                                        ${templates.map(t => `
                                            <option value="${t.id}" ${t.id === selTpl ? 'selected' : ''}>
                                                ${escapeHtml(t.name)} (Basis: ${t.expected_visitors} Besucher)
                                            </option>
                                        `).join('')}
                                    </select>
                                </div>
                                <div class="mb-3">
                                    <label for="dup-name" class="form-label small fw-bold">Name des neuen Anlasses *</label>
                                    <input type="text" class="form-control fw-bold" id="dup-name" required value="${escapeHtml(currentTpl.name.replace('Vorlage: ', ''))} 2026">
                                </div>
                                <div class="mb-3">
                                    <label for="dup-date" class="form-label small fw-bold">Datum des neuen Anlasses *</label>
                                    <input type="date" class="form-control" id="dup-date" required value="${new Date().toISOString().split('T')[0]}">
                                </div>
                                <div class="mb-3">
                                    <label for="dup-visitors" class="form-label small fw-bold">Erwartete Besucher (skaliert alle Mengen automatisch)</label>
                                    <input type="number" inputmode="numeric" class="form-control" id="dup-visitors" value="${currentTpl.expected_visitors}" min="1">
                                    <div class="form-text small text-muted">
                                        Die gespeicherten Faktoren pro Besucher werden automatisch mit dieser Besucherzahl multipliziert.
                                    </div>
                                </div>
                                <div class="d-flex justify-content-end flex-wrap gap-2 mt-4 pt-3 border-top anl-modal-actions">
                                    <button type="button" class="btn btn-light rounded-pill px-4" data-bs-dismiss="modal">Abbrechen</button>
                                    <button type="submit" class="btn btn-primary rounded-pill px-4 fw-bold">
                                        <i class="fas fa-magic me-1" aria-hidden="true"></i>Jetzt duplizieren
                                    </button>
                                </div>
                            </form>
                        </div>
                    </div>
                </div>
            </div>
        `;

        const modal = bootstrap.Modal.getOrCreateInstance(document.getElementById('modal-duplicate-event'));
        modal.show();
    }

    function onTemplateChange(tplId) {
        const tpl = state.events.find(e => e.id === tplId);
        if (tpl) {
            document.getElementById('dup-name').value = tpl.name.replace('Vorlage: ', '') + ' 2026';
            document.getElementById('dup-visitors').value = tpl.expected_visitors;
        }
    }

    async function submitDuplicateTemplate(e) {
        e.preventDefault();
        const supa = getClient();
        if (!supa) return;

        const templateId = document.getElementById('dup-template-id').value;
        const newName = document.getElementById('dup-name').value.trim();
        const newDate = document.getElementById('dup-date').value;
        const newVisitors = parseInt(document.getElementById('dup-visitors').value) || null;

        try {
            // Aufruf der PostgreSQL Stored Procedure create_event_from_template
            const { data: newEventId, error } = await supa.rpc('create_event_from_template', {
                template_id: templateId,
                new_event_name: newName,
                new_event_date: newDate,
                new_expected_visitors: newVisitors
            });

            if (error) throw error;

            showToast(`Anlass „${newName}“ erfolgreich aus Vorlage erzeugt!`, 'success');
            bootstrap.Modal.getInstance(document.getElementById('modal-duplicate-event')).hide();
            await loadData();
            if (newEventId) {
                setActiveEvent(newEventId, 'items');
            }
        } catch (err) {
            console.error('Fehler beim Duplizieren der Vorlage:', err);
            showToast('Fehler: ' + err.message, 'danger');
        }
    }

    // Event löschen
    async function deleteEvent(eventId) {
        if (typeof hasWriteAccess === 'function' && !hasWriteAccess('anlaesse')) {
            await anlAlert('Keine Berechtigung', 'Du hast keine Berechtigung zum Löschen von Anlässen.', 'danger');
            return;
        }
        const ev = state.events.find(e => e.id === eventId);
        if (!ev) return;
        const ok = await anlConfirm({
            title: 'Anlass löschen?',
            message: `Möchtest du den Anlass <strong>«${escapeHtml(ev.name)}»</strong> wirklich unwiderruflich löschen? Alle zugehörigen Artikel, Checklisten und Schichten werden entfernt.`,
            type: 'danger',
            confirmText: 'Unwiderruflich löschen',
            cancelText: 'Abbrechen'
        });
        if (!ok) return;

        const supa = getClient();
        if (!supa) return;

        try {
            const { error } = await supa.from('events').delete().eq('id', eventId);
            if (error) throw error;
            showToast('Anlass gelöscht.', 'success');
            if (state.activeEventId === eventId) {
                state.activeEventId = null;
            }
            await loadData();
        } catch (err) {
            console.error('Fehler beim Löschen des Anlasses:', err);
            showToast('Fehler: ' + err.message, 'danger');
        }
    }

    // ─────────────────────────────────────────────────────────────
    // MODALS: ARTIKEL HINZUFÜGEN / BEARBEITEN
    // ─────────────────────────────────────────────────────────────
    function openAddItemModal(editItemId = null) {
        if (typeof hasWriteAccess === 'function' && !hasWriteAccess('anlaesse')) {
            anlAlert('Keine Berechtigung', 'Du hast keine Berechtigung zum Bearbeiten von Artikeln.', 'danger');
            return;
        }
        if (!state.activeEventId) {
            showToast('Bitte zuerst einen Anlass auswählen.', 'warning');
            return;
        }

        const editItem = editItemId ? state.items.find(i => i.id === editItemId) : null;
        const modalContainer = document.getElementById('anlaesse-modal-container');
        if (!modalContainer) return;

        modalContainer.innerHTML = `
            <div class="modal fade" id="modal-item" tabindex="-1" aria-labelledby="modal-item-title" aria-hidden="true">
                <div class="modal-dialog modal-dialog-centered modal-dialog-scrollable">
                    <div class="modal-content border-0 shadow-lg rounded-4">
                        <div class="modal-header bg-primary text-white border-0 py-3">
                            <h5 class="modal-title fw-bold" id="modal-item-title">
                                <i class="fas ${editItem ? 'fa-pencil' : 'fa-plus'} me-2" aria-hidden="true"></i>
                                ${editItem ? 'Artikel bearbeiten' : 'Artikel zur Mengenplanung hinzufügen'}
                            </h5>
                            <button type="button" class="btn-close btn-close-white" data-bs-dismiss="modal" aria-label="Schliessen"></button>
                        </div>
                        <div class="modal-body p-3 p-md-4">
                            <form id="form-item" onsubmit="AnlaesseModule.submitItem(event, '${editItemId || ''}')">
                                <div class="row g-3">
                                    <div class="col-md-8">
                                        <label for="itm-name" class="form-label small fw-bold">Artikelname *</label>
                                        <input type="text" class="form-control" id="itm-name" required value="${editItem ? escapeHtml(editItem.item_name) : ''}" placeholder="z.B. Bratwurst mit Bürli">
                                    </div>
                                    <div class="col-md-4">
                                        <label for="itm-category" class="form-label small fw-bold">Kategorie</label>
                                        <select class="form-select" id="itm-category">
                                            <option value="Festwirtschaft" ${editItem && editItem.category === 'Festwirtschaft' ? 'selected' : ''}>Festwirtschaft</option>
                                            <option value="Grill" ${editItem && editItem.category === 'Grill' ? 'selected' : (!editItem ? 'selected' : '')}>Grill</option>
                                            <option value="Getränke" ${editItem && editItem.category === 'Getränke' ? 'selected' : ''}>Getränke</option>
                                            <option value="Bar" ${editItem && editItem.category === 'Bar' ? 'selected' : ''}>Bar</option>
                                            <option value="Depot" ${editItem && editItem.category === 'Depot' ? 'selected' : ''}>Depot &amp; Kaution</option>
                                            <option value="Munition" ${editItem && editItem.category === 'Munition' ? 'selected' : ''}>Munition</option>
                                            <option value="Infrastruktur" ${editItem && editItem.category === 'Infrastruktur' ? 'selected' : ''}>Infrastruktur</option>
                                        </select>
                                    </div>
                                    <div class="col-12 col-sm-4">
                                        <label for="itm-unit" class="form-label small fw-bold">Einheit</label>
                                        <select class="form-select" id="itm-unit">
                                            <option value="Stk" ${editItem && editItem.unit === 'Stk' ? 'selected' : ''}>Stk</option>
                                            <option value="Flasche" ${editItem && editItem.unit === 'Flasche' ? 'selected' : ''}>Flasche</option>
                                            <option value="Portion" ${editItem && editItem.unit === 'Portion' ? 'selected' : ''}>Portion</option>
                                            <option value="Liter" ${editItem && editItem.unit === 'Liter' ? 'selected' : ''}>Liter</option>
                                            <option value="kg" ${editItem && editItem.unit === 'kg' ? 'selected' : ''}>kg</option>
                                        </select>
                                    </div>
                                    <div class="col-6 col-sm-4">
                                        <label for="itm-cost" class="form-label small fw-bold">Einkaufspreis (CHF)</label>
                                        <input type="number" inputmode="decimal" step="0.05" class="form-control text-end" id="itm-cost" value="${editItem ? editItem.cost_price : '2.50'}">
                                    </div>
                                    <div class="col-6 col-sm-4">
                                        <label for="itm-sales" class="form-label small fw-bold">Verkaufspreis (CHF)</label>
                                        <input type="number" inputmode="decimal" step="0.05" class="form-control text-end" id="itm-sales" value="${editItem ? editItem.sales_price : '6.00'}">
                                    </div>
                                    <div class="col-12 col-sm-4">
                                        <label for="itm-depot" class="form-label small fw-bold">Depot / Kaution (CHF)</label>
                                        <input type="number" inputmode="decimal" step="0.05" class="form-control text-end" id="itm-depot" value="${editItem ? (editItem.depot_amount || '0.00') : '0.00'}" placeholder="0.00">
                                        <div class="form-text small" style="font-size: 0.72rem;">Autom. Becherpfand an Kasse</div>
                                    </div>
                                    <div class="col-12 col-sm-6">
                                        <label for="itm-qty-vis" class="form-label small fw-bold">Menge pro Besucher (Faktor)</label>
                                        <input type="number" inputmode="decimal" step="0.05" class="form-control text-center" id="itm-qty-vis" value="${editItem ? editItem.qty_per_visitor : '0.80'}">
                                        <div class="form-text small">z.B. 0.8 = 80 Würste auf 100 Gäste</div>
                                    </div>
                                    <div class="col-12 col-sm-6">
                                        <label for="itm-safety" class="form-label small fw-bold">Sicherheitsfaktor</label>
                                        <input type="number" inputmode="decimal" step="0.05" class="form-control text-center" id="itm-safety" value="${editItem ? editItem.safety_factor : '1.10'}">
                                        <div class="form-text small">1.10 = +10% Sicherheitsreserve</div>
                                    </div>
                                </div>
                                <div class="d-flex justify-content-end flex-wrap gap-2 mt-4 pt-3 border-top anl-modal-actions">
                                    <button type="button" class="btn btn-light rounded-pill px-4" data-bs-dismiss="modal">Abbrechen</button>
                                    <button type="submit" class="btn btn-primary rounded-pill px-4 fw-bold">Speichern</button>
                                </div>
                            </form>
                        </div>
                    </div>
                </div>
            </div>
        `;

        const modal = bootstrap.Modal.getOrCreateInstance(document.getElementById('modal-item'));
        modal.show();
    }

    function openEditItemModal(itemId) {
        openAddItemModal(itemId);
    }

    async function submitItem(e, editItemId) {
        e.preventDefault();
        const supa = getClient();
        if (!supa || !state.activeEventId) return;

        const activeEvent = state.events.find(ev => ev.id === state.activeEventId);
        const visitors = activeEvent ? activeEvent.expected_visitors : 100;

        const cost = parseFloat(document.getElementById('itm-cost').value) || 0;
        const sales = parseFloat(document.getElementById('itm-sales').value) || 0;
        const depot = parseFloat(document.getElementById('itm-depot') ? document.getElementById('itm-depot').value : 0) || 0;
        const qtyPerVis = parseFloat(document.getElementById('itm-qty-vis').value) || 0;
        const safety = parseFloat(document.getElementById('itm-safety').value) || 1.10;
        const recQty = Math.round((visitors * qtyPerVis * safety) * 10) / 10;

        const payload = {
            event_id: state.activeEventId,
            item_name: document.getElementById('itm-name').value.trim(),
            category: document.getElementById('itm-category').value,
            unit: document.getElementById('itm-unit').value,
            cost_price: cost,
            sales_price: sales,
            depot_amount: depot,
            qty_per_visitor: qtyPerVis,
            safety_factor: safety,
            recommended_qty: recQty
        };

        try {
            if (editItemId) {
                const { error } = await supa.from('event_items').update(payload).eq('id', editItemId);
                if (error) throw error;
                showToast('Artikel aktualisiert!', 'success');
            } else {
                payload.order_qty = recQty; // Standardmässig Empfehlung übernehmen
                const { error } = await supa.from('event_items').insert([payload]);
                if (error) throw error;
                showToast('Artikel hinzugefügt!', 'success');
            }

            bootstrap.Modal.getInstance(document.getElementById('modal-item')).hide();
            await loadActiveEventDetails(state.activeEventId);
            switchTab('items');
        } catch (err) {
            console.error('Fehler beim Speichern des Artikels:', err);
            showToast('Fehler: ' + err.message, 'danger');
        }
    }

    async function deleteItem(itemId) {
        if (typeof hasWriteAccess === 'function' && !hasWriteAccess('anlaesse')) {
            await anlAlert('Keine Berechtigung', 'Du hast keine Berechtigung zum Löschen von Artikeln.', 'danger');
            return;
        }
        const ok = await anlConfirm({
            title: 'Artikel entfernen?',
            message: 'Möchtest du diesen Artikel wirklich aus der Mengenplanung entfernen?',
            type: 'danger',
            confirmText: 'Entfernen',
            cancelText: 'Abbrechen'
        });
        if (!ok) return;
        const supa = getClient();
        if (!supa) return;
        try {
            const { error } = await supa.from('event_items').delete().eq('id', itemId);
            if (error) throw error;
            showToast('Artikel gelöscht.', 'success');
            await loadActiveEventDetails(state.activeEventId);
            switchTab('items');
        } catch (err) {
            console.error('Fehler beim Löschen des Artikels:', err);
            showToast('Fehler: ' + err.message, 'danger');
        }
    }

    // ─────────────────────────────────────────────────────────────
    // MODALS: BESTELLUNG / CHECKLISTE / SCHICHT / HELFER
    // ─────────────────────────────────────────────────────────────
    function openAddOrderModal() {
        if (typeof hasWriteAccess === 'function' && !hasWriteAccess('anlaesse')) {
            anlAlert('Keine Berechtigung', 'Du hast keine Berechtigung zum Erfassen von Bestellungen.', 'danger');
            return;
        }
        if (!state.activeEventId) return;
        const modalContainer = document.getElementById('anlaesse-modal-container');
        if (!modalContainer) return;

        modalContainer.innerHTML = `
            <div class="modal fade" id="modal-order" tabindex="-1" aria-labelledby="modal-order-title" aria-hidden="true">
                <div class="modal-dialog modal-dialog-centered modal-dialog-scrollable">
                    <div class="modal-content border-0 shadow-lg rounded-4">
                        <div class="modal-header bg-primary text-white border-0 py-3">
                            <h5 class="modal-title fw-bold" id="modal-order-title"><i class="fas fa-truck me-2" aria-hidden="true"></i>Bestellung erfassen</h5>
                            <button type="button" class="btn-close btn-close-white" data-bs-dismiss="modal" aria-label="Schliessen"></button>
                        </div>
                        <div class="modal-body p-3 p-md-4">
                            <form id="form-order" onsubmit="AnlaesseModule.submitOrder(event)">
                                <div class="mb-3">
                                    <label for="ord-supplier" class="form-label small fw-bold">Lieferant *</label>
                                    <input type="text" class="form-control" id="ord-supplier" required placeholder="z.B. Metzgerei Müller / Getränke AG">
                                </div>
                                <div class="mb-3">
                                    <label for="ord-contact" class="form-label small fw-bold">Kontakt / Telefon / Mail</label>
                                    <input type="text" class="form-control" id="ord-contact" placeholder="062 123 45 67">
                                </div>
                                <div class="mb-3">
                                    <label for="ord-desc" class="form-label small fw-bold">Artikel / Beschreibung *</label>
                                    <input type="text" class="form-control" id="ord-desc" required placeholder="120x Bratwürste, 60x Cervelats">
                                </div>
                                <div class="row g-2 mb-3">
                                    <div class="col-12 col-sm-6">
                                        <label for="ord-qty" class="form-label small fw-bold">Menge & Einheit</label>
                                        <div class="input-group">
                                            <input type="number" inputmode="decimal" step="0.5" class="form-control" id="ord-qty" value="1">
                                            <input type="text" class="form-control" id="ord-unit" aria-label="Einheit" value="Stk" style="max-width: 75px;">
                                        </div>
                                    </div>
                                    <div class="col-12 col-sm-6">
                                        <label for="ord-price" class="form-label small fw-bold">Gesamtbetrag (CHF)</label>
                                        <input type="number" inputmode="decimal" step="0.05" class="form-control text-end" id="ord-price" value="0.00">
                                    </div>
                                </div>
                                <div class="row g-2 mb-3">
                                    <div class="col-12 col-sm-6">
                                        <label for="ord-date" class="form-label small fw-bold">Lieferdatum</label>
                                        <input type="date" class="form-control" id="ord-date" value="${new Date().toISOString().split('T')[0]}">
                                    </div>
                                    <div class="col-12 col-sm-6">
                                        <label for="ord-time" class="form-label small fw-bold">Lieferzeit</label>
                                        <input type="time" class="form-control" id="ord-time" value="10:00">
                                    </div>
                                </div>
                                <div class="d-flex justify-content-end flex-wrap gap-2 mt-4 pt-3 border-top anl-modal-actions">
                                    <button type="button" class="btn btn-light rounded-pill px-4" data-bs-dismiss="modal">Abbrechen</button>
                                    <button type="submit" class="btn btn-primary rounded-pill px-4 fw-bold">Bestellung anlegen</button>
                                </div>
                            </form>
                        </div>
                    </div>
                </div>
            </div>
        `;

        const modal = bootstrap.Modal.getOrCreateInstance(document.getElementById('modal-order'));
        modal.show();
    }

    async function submitOrder(e) {
        e.preventDefault();
        const supa = getClient();
        if (!supa || !state.activeEventId) return;

        const payload = {
            event_id: state.activeEventId,
            supplier_name: document.getElementById('ord-supplier').value.trim(),
            supplier_contact: document.getElementById('ord-contact').value.trim(),
            item_description: document.getElementById('ord-desc').value.trim(),
            quantity: parseFloat(document.getElementById('ord-qty').value) || 1,
            unit: document.getElementById('ord-unit').value.trim() || 'Stk',
            total_price: parseFloat(document.getElementById('ord-price').value) || 0,
            delivery_date: document.getElementById('ord-date').value || null,
            delivery_time: document.getElementById('ord-time').value || null,
            status: 'ordered'
        };

        try {
            const { error } = await supa.from('event_orders').insert([payload]);
            if (error) throw error;
            showToast('Bestellung erfolgreich angelegt!', 'success');
            bootstrap.Modal.getInstance(document.getElementById('modal-order')).hide();
            await loadActiveEventDetails(state.activeEventId);
            switchTab('orders');
        } catch (err) {
            console.error('Fehler beim Anlegen der Bestellung:', err);
            showToast('Fehler: ' + err.message, 'danger');
        }
    }

    async function deleteOrder(orderId) {
        if (typeof hasWriteAccess === 'function' && !hasWriteAccess('anlaesse')) {
            await anlAlert('Keine Berechtigung', 'Du hast keine Berechtigung zum Löschen von Bestellungen.', 'danger');
            return;
        }
        const ok = await anlConfirm({
            title: 'Bestellung löschen?',
            message: 'Möchtest du diese Bestellung wirklich löschen?',
            type: 'danger',
            confirmText: 'Löschen',
            cancelText: 'Abbrechen'
        });
        if (!ok) return;
        const supa = getClient();
        if (!supa) return;
        try {
            const { error } = await supa.from('event_orders').delete().eq('id', orderId);
            if (error) throw error;
            showToast('Bestellung gelöscht.', 'success');
            await loadActiveEventDetails(state.activeEventId);
            switchTab('orders');
        } catch (err) {
            console.error('Fehler:', err);
            showToast('Fehler: ' + err.message, 'danger');
        }
    }

    function openAddChecklistModal(preselectedPhase = 'Vorbereitung') {
        if (!state.activeEventId) return;
        const modalContainer = document.getElementById('anlaesse-modal-container');
        if (!modalContainer) return;

        modalContainer.innerHTML = `
            <div class="modal fade" id="modal-checklist" tabindex="-1" aria-labelledby="modal-checklist-title" aria-hidden="true">
                <div class="modal-dialog modal-dialog-centered modal-dialog-scrollable">
                    <div class="modal-content border-0 shadow-lg rounded-4">
                        <div class="modal-header bg-primary text-white border-0 py-3">
                            <h5 class="modal-title fw-bold" id="modal-checklist-title"><i class="fas fa-list-check me-2" aria-hidden="true"></i>Aufgabe hinzufügen</h5>
                            <button type="button" class="btn-close btn-close-white" data-bs-dismiss="modal" aria-label="Schliessen"></button>
                        </div>
                        <div class="modal-body p-3 p-md-4">
                            <form id="form-checklist" onsubmit="AnlaesseModule.submitChecklist(event)">
                                <div class="mb-3">
                                    <label for="chk-phase" class="form-label small fw-bold">Phase *</label>
                                    <select class="form-select" id="chk-phase">
                                        <option value="Vorbereitung" ${preselectedPhase === 'Vorbereitung' ? 'selected' : ''}>Vorbereitung</option>
                                        <option value="Einkauf" ${preselectedPhase === 'Einkauf' ? 'selected' : ''}>Einkauf</option>
                                        <option value="Aufbau" ${preselectedPhase === 'Aufbau' ? 'selected' : ''}>Aufbau</option>
                                        <option value="Durchführung" ${preselectedPhase === 'Durchführung' ? 'selected' : ''}>Durchführung</option>
                                        <option value="Abbau" ${preselectedPhase === 'Abbau' ? 'selected' : ''}>Abbau</option>
                                        <option value="Nachbereitung" ${preselectedPhase === 'Nachbereitung' ? 'selected' : ''}>Nachbereitung</option>
                                    </select>
                                </div>
                                <div class="mb-3">
                                    <label for="chk-task" class="form-label small fw-bold">Aufgabe / Task *</label>
                                    <input type="text" class="form-control" id="chk-task" required placeholder="z.B. Festbänke aus Zivilschutzanlage holen">
                                </div>
                                <div class="row g-2 mb-3">
                                    <div class="col-12 col-sm-6">
                                        <label for="chk-assigned" class="form-label small fw-bold">Verantwortlich</label>
                                        <input type="text" class="form-control" id="chk-assigned" placeholder="z.B. Bauchef">
                                    </div>
                                    <div class="col-12 col-sm-6">
                                        <label for="chk-priority" class="form-label small fw-bold">Priorität</label>
                                        <select class="form-select" id="chk-priority">
                                            <option value="medium" selected>Mittel</option>
                                            <option value="high">Hoch</option>
                                            <option value="urgent">Dringend</option>
                                            <option value="low">Tief</option>
                                        </select>
                                    </div>
                                </div>
                                <div class="mb-3">
                                    <label for="chk-due" class="form-label small fw-bold">Fälligkeit (Due Date)</label>
                                    <input type="date" class="form-control" id="chk-due">
                                </div>
                                <div class="d-flex justify-content-end flex-wrap gap-2 mt-4 pt-3 border-top anl-modal-actions">
                                    <button type="button" class="btn btn-light rounded-pill px-4" data-bs-dismiss="modal">Abbrechen</button>
                                    <button type="submit" class="btn btn-primary rounded-pill px-4 fw-bold">Aufgabe speichern</button>
                                </div>
                            </form>
                        </div>
                    </div>
                </div>
            </div>
        `;

        const modal = bootstrap.Modal.getOrCreateInstance(document.getElementById('modal-checklist'));
        modal.show();
    }

    async function submitChecklist(e) {
        e.preventDefault();
        const supa = getClient();
        if (!supa || !state.activeEventId) return;

        const payload = {
            event_id: state.activeEventId,
            phase: document.getElementById('chk-phase').value,
            task: document.getElementById('chk-task').value.trim(),
            assigned_to: document.getElementById('chk-assigned').value.trim() || null,
            priority: document.getElementById('chk-priority').value,
            due_date: document.getElementById('chk-due').value || null,
            status: 'pending'
        };

        try {
            const { error } = await supa.from('event_checklists').insert([payload]);
            if (error) throw error;
            showToast('Aufgabe hinzugefügt!', 'success');
            bootstrap.Modal.getInstance(document.getElementById('modal-checklist')).hide();
            await loadActiveEventDetails(state.activeEventId);
            switchTab('checklists');
        } catch (err) {
            console.error('Fehler:', err);
            showToast('Fehler: ' + err.message, 'danger');
        }
    }

    async function deleteChecklist(taskId) {
        const supa = getClient();
        if (!supa) return;
        try {
            const { error } = await supa.from('event_checklists').delete().eq('id', taskId);
            if (error) throw error;
            showToast('Aufgabe gelöscht.', 'success');
            await loadActiveEventDetails(state.activeEventId);
            switchTab('checklists');
        } catch (err) {
            console.error('Fehler:', err);
            showToast('Fehler: ' + err.message, 'danger');
        }
    }

    function openAddShiftModal(prefilledArea = '', prefilledStart = '', prefilledEnd = '') {
        if (typeof hasWriteAccess === 'function' && !hasWriteAccess('anlaesse')) {
            anlAlert('Keine Berechtigung', 'Du hast keine Berechtigung zum Erfassen von Schichten.', 'danger');
            return;
        }
        if (!state.activeEventId) return;
        const modalContainer = document.getElementById('anlaesse-modal-container');
        if (!modalContainer) return;

        const activeEvent = state.events.find(e => e.id === state.activeEventId);
        const evDate = activeEvent ? activeEvent.event_date : new Date().toISOString().split('T')[0];

        modalContainer.innerHTML = `
            <div class="modal fade" id="modal-shift" tabindex="-1" aria-labelledby="modal-shift-title" aria-hidden="true">
                <div class="modal-dialog modal-dialog-centered modal-dialog-scrollable">
                    <div class="modal-content border-0 shadow-lg rounded-4">
                        <div class="modal-header bg-primary text-white border-0 py-3">
                            <h5 class="modal-title fw-bold" id="modal-shift-title"><i class="fas fa-users-gear me-2" aria-hidden="true"></i>Neue Schicht erfassen</h5>
                            <button type="button" class="btn-close btn-close-white" data-bs-dismiss="modal" aria-label="Schliessen"></button>
                        </div>
                        <div class="modal-body p-3 p-md-4">
                            <form id="form-shift" onsubmit="AnlaesseModule.submitShift(event)">
                                <div class="row g-2 mb-3">
                                    <div class="col-12 col-sm-6">
                                        <label for="sh-area" class="form-label small fw-bold">Bereich / Stand *</label>
                                        <input type="text" class="form-control" id="sh-area" required placeholder="z.B. Grill / Kasse" value="${escapeHtml(prefilledArea)}">
                                    </div>
                                    <div class="col-12 col-sm-6">
                                        <label for="sh-role" class="form-label small fw-bold">Funktion / Rolle *</label>
                                        <input type="text" class="form-control" id="sh-role" required placeholder="z.B. Grillmeister / Kassier">
                                    </div>
                                </div>
                                <div class="row g-2 mb-3">
                                    <div class="col-12 col-sm-4">
                                        <label for="sh-date" class="form-label small fw-bold">Datum *</label>
                                        <input type="date" class="form-control" id="sh-date" required value="${evDate}">
                                    </div>
                                    <div class="col-6 col-sm-4">
                                        <label for="sh-start" class="form-label small fw-bold">Startzeit *</label>
                                        <input type="time" class="form-control" id="sh-start" required value="${prefilledStart || '17:00'}">
                                    </div>
                                    <div class="col-6 col-sm-4">
                                        <label for="sh-end" class="form-label small fw-bold">Endzeit *</label>
                                        <input type="time" class="form-control" id="sh-end" required value="${prefilledEnd || '21:00'}">
                                    </div>
                                </div>
                                <div class="mb-3">
                                    <label for="sh-required" class="form-label small fw-bold">Benötigte Helfer (Anzahl Personen) *</label>
                                    <input type="number" inputmode="numeric" class="form-control" id="sh-required" value="2" min="1">
                                </div>
                                <div class="mb-3">
                                    <label for="sh-desc" class="form-label small fw-bold">Aufgaben-Kurzbeschreibung</label>
                                    <textarea class="form-control" id="sh-desc" rows="2" placeholder="Was beinhaltet diese Schicht?"></textarea>
                                </div>
                                <div class="d-flex justify-content-end flex-wrap gap-2 mt-4 pt-3 border-top anl-modal-actions">
                                    <button type="button" class="btn btn-light rounded-pill px-4" data-bs-dismiss="modal">Abbrechen</button>
                                    <button type="submit" class="btn btn-primary rounded-pill px-4 fw-bold">Schicht anlegen</button>
                                </div>
                            </form>
                        </div>
                    </div>
                </div>
            </div>
        `;

        const modal = bootstrap.Modal.getOrCreateInstance(document.getElementById('modal-shift'));
        modal.show();
    }

    async function submitShift(e) {
        e.preventDefault();
        const supa = getClient();
        if (!supa || !state.activeEventId) return;

        const payload = {
            event_id: state.activeEventId,
            area: document.getElementById('sh-area').value.trim(),
            role_name: document.getElementById('sh-role').value.trim(),
            shift_date: document.getElementById('sh-date').value,
            start_time: document.getElementById('sh-start').value,
            end_time: document.getElementById('sh-end').value,
            required_helpers: parseInt(document.getElementById('sh-required').value) || 1,
            description: document.getElementById('sh-desc').value.trim() || null
        };

        try {
            const { error } = await supa.from('event_shifts').insert([payload]);
            if (error) throw error;
            showToast('Schicht erfolgreich angelegt!', 'success');
            bootstrap.Modal.getInstance(document.getElementById('modal-shift')).hide();
            await loadActiveEventDetails(state.activeEventId);
            switchTab('shifts');
        } catch (err) {
            console.error('Fehler:', err);
            showToast('Fehler: ' + err.message, 'danger');
        }
    }

    async function deleteShift(shiftId) {
        if (typeof hasWriteAccess === 'function' && !hasWriteAccess('anlaesse')) {
            await anlAlert('Keine Berechtigung', 'Du hast keine Berechtigung zum Löschen von Schichten.', 'danger');
            return;
        }
        const ok = await anlConfirm({
            title: 'Schicht entfernen?',
            message: 'Möchtest du diese Schicht und alle zugeordneten Helfer wirklich entfernen?',
            type: 'danger',
            confirmText: 'Entfernen',
            cancelText: 'Abbrechen'
        });
        if (!ok) return;
        const supa = getClient();
        if (!supa) return;
        try {
            const { error } = await supa.from('event_shifts').delete().eq('id', shiftId);
            if (error) throw error;
            showToast('Schicht gelöscht.', 'success');
            await loadActiveEventDetails(state.activeEventId);
            switchTab('shifts');
        } catch (err) {
            console.error('Fehler:', err);
            showToast('Fehler: ' + err.message, 'danger');
        }
    }

    function openAssignHelperModal(shiftId) {
        if (typeof hasWriteAccess === 'function' && !hasWriteAccess('anlaesse')) {
            anlAlert('Keine Berechtigung', 'Du hast keine Berechtigung zum Zuweisen von Helfern.', 'danger');
            return;
        }
        const shift = state.shifts.find(s => s.id === shiftId);
        if (!shift) return;

        const modalContainer = document.getElementById('anlaesse-modal-container');
        if (!modalContainer) return;

        modalContainer.innerHTML = `
            <div class="modal fade" id="modal-assign-helper" tabindex="-1" aria-labelledby="modal-assign-helper-title" aria-hidden="true">
                <div class="modal-dialog modal-dialog-centered modal-dialog-scrollable">
                    <div class="modal-content border-0 shadow-lg rounded-4">
                        <div class="modal-header bg-primary text-white border-0 py-3">
                            <h5 class="modal-title fw-bold" id="modal-assign-helper-title"><i class="fas fa-user-plus me-2" aria-hidden="true"></i>Helfer einteilen</h5>
                            <button type="button" class="btn-close btn-close-white" data-bs-dismiss="modal" aria-label="Schliessen"></button>
                        </div>
                        <div class="modal-body p-3 p-md-4">
                            <form id="form-assign-helper" onsubmit="AnlaesseModule.submitAssignHelper(event, '${shiftId}')">
                                <div class="bg-light rounded-3 p-2.5 mb-3 small">
                                    <div class="fw-bold text-dark">${escapeHtml(shift.area)}: ${escapeHtml(shift.role_name)}</div>
                                    <div class="text-muted">${formatTime(shift.start_time)} – ${formatTime(shift.end_time)} Uhr</div>
                                </div>
                                <div class="mb-3">
                                    <label for="hlp-name" class="form-label small fw-bold">Name des Helfers (Mitglied / Gast) *</label>
                                    <input type="text" class="form-control" id="hlp-name" required placeholder="Vorname Nachname">
                                </div>
                                <div class="row g-2 mb-3">
                                    <div class="col-12 col-sm-6">
                                        <label for="hlp-phone" class="form-label small fw-bold">Mobiltelefon</label>
                                        <input type="tel" class="form-control" id="hlp-phone" placeholder="079 123 45 67">
                                    </div>
                                    <div class="col-12 col-sm-6">
                                        <label for="hlp-email" class="form-label small fw-bold">E-Mail</label>
                                        <input type="email" class="form-control" id="hlp-email" placeholder="name@beispiel.ch">
                                    </div>
                                </div>
                                <div class="mb-3">
                                    <div class="form-check form-switch">
                                        <input class="form-check-input" type="checkbox" id="hlp-confirmed" checked>
                                        <label class="form-check-label small fw-semibold" for="hlp-confirmed">
                                            Direkt als «Bestätigt» markieren
                                        </label>
                                    </div>
                                </div>
                                <div class="d-flex justify-content-end flex-wrap gap-2 mt-4 pt-3 border-top anl-modal-actions">
                                    <button type="button" class="btn btn-light rounded-pill px-4" data-bs-dismiss="modal">Abbrechen</button>
                                    <button type="submit" class="btn btn-primary rounded-pill px-4 fw-bold">Helfer zuweisen</button>
                                </div>
                            </form>
                        </div>
                    </div>
                </div>
            </div>
        `;

        const modal = bootstrap.Modal.getOrCreateInstance(document.getElementById('modal-assign-helper'));
        modal.show();
    }

    async function submitAssignHelper(e, shiftId) {
        e.preventDefault();
        const supa = getClient();
        if (!supa) return;

        const isConfirmed = document.getElementById('hlp-confirmed').checked;
        const payload = {
            shift_id: shiftId,
            helper_name: document.getElementById('hlp-name').value.trim(),
            helper_phone: document.getElementById('hlp-phone').value.trim() || null,
            helper_email: document.getElementById('hlp-email').value.trim() || null,
            confirmed_by_helper: isConfirmed,
            confirmation_date: isConfirmed ? new Date().toISOString() : null
        };

        try {
            const { error } = await supa.from('event_shift_assignments').insert([payload]);
            if (error) throw error;
            showToast('Helfer erfolgreich eingeteilt!', 'success');
            bootstrap.Modal.getInstance(document.getElementById('modal-assign-helper')).hide();
            await loadActiveEventDetails(state.activeEventId);
            switchTab('shifts');
        } catch (err) {
            console.error('Fehler:', err);
            showToast('Fehler: ' + err.message, 'danger');
        }
    }

    async function removeHelperAssignment(assignmentId) {
        const ok = await anlConfirm({
            title: 'Helfer austragen?',
            message: 'Möchtest du diesen Helfer wirklich aus dieser Schicht austragen?',
            type: 'danger',
            confirmText: 'Austragen',
            cancelText: 'Abbrechen'
        });
        if (!ok) return;
        const supa = getClient();
        if (!supa) return;
        try {
            const { error } = await supa.from('event_shift_assignments').delete().eq('id', assignmentId);
            if (error) throw error;
            showToast('Helfer ausgetragen.', 'success');
            await loadActiveEventDetails(state.activeEventId);
            switchTab('shifts');
        } catch (err) {
            console.error('Fehler:', err);
            showToast('Fehler: ' + err.message, 'danger');
        }
    }

    // ─────────────────────────────────────────────────────────────
    // FREIGABE-STEUERUNG FÜR DIE WEBSITE (INTERN.HTML)
    // ─────────────────────────────────────────────────────────────
    async function loadSchichtplanVisibility() {
        const supa = getClient();
        if (!supa) return;
        try {
            const { data } = await supa
                .from('system_app_configs')
                .select('value')
                .eq('key', 'member_schichtplan_enabled')
                .maybeSingle();
            const isEnabled = data ? data.value === 'true' : false;
            updateSchichtplanToggleUI(isEnabled);
        } catch (e) {
            console.warn('Fehler beim Laden der Schichtplan-Sichtbarkeit:', e);
        }
    }

    function updateSchichtplanToggleUI(enabled) {
        const toggle = document.getElementById('toggle-schichtplan-visibility');
        const badge = document.getElementById('badge-schichtplan-visibility');
        const desc = document.getElementById('schichtplan-visibility-desc');
        if (toggle) toggle.checked = enabled;
        if (badge) {
            badge.className = `badge rounded-pill px-3 py-2 fw-bold ${enabled ? 'bg-success text-white' : 'bg-light text-secondary border'}`;
            badge.textContent = enabled ? '🟢 Für Mitglieder freigegeben' : '⚪ Für Mitglieder ausgeblendet';
        }
        if (desc) {
            desc.textContent = enabled 
                ? 'Aktiv: Der Tab «📅 Helfer- & Schichtplan» ist im Mitgliederbereich (intern.html) für alle sichtbar.'
                : 'Inaktiv: Der Schichtplan ist im Mitgliederbereich für normale Mitglieder ausgeblendet.';
        }
    }

    async function toggleSchichtplanVisibility(enabled) {
        const supa = getClient();
        if (!supa) {
            await anlAlert('Verbindungsfehler', 'Keine Verbindung zu Supabase verfügbar. Bitte lade die Seite neu.', 'danger');
            updateSchichtplanToggleUI(!enabled);
            return;
        }
        try {
            const { error } = await supa
                .from('system_app_configs')
                .upsert({ 
                    key: 'member_schichtplan_enabled', 
                    value: enabled ? 'true' : 'false', 
                    description: 'Sichtbarkeit des Helfer- & Schichtplans im Mitgliederbereich (intern.html)',
                    category: 'website' 
                }, { onConflict: 'key' });
            if (error) throw error;
            updateSchichtplanToggleUI(enabled);
            if (typeof showToast === 'function') {
                showToast(enabled ? 'Helfer- & Schichtplan für Mitglieder freigegeben!' : 'Schichtplan für Mitglieder ausgeblendet.', 'success');
            }
        } catch (err) {
            console.error('Fehler:', err);
            updateSchichtplanToggleUI(!enabled);
            if (typeof showToast === 'function') {
                showToast('Fehler beim Speichern: ' + (err.message || err), 'danger');
            }
        }
    }

    // ─────────────────────────────────────────────────────────────
    // PUBLIC API DES MODULS
    // ─────────────────────────────────────────────────────────────
    return {
        load: loadData,
        reload: loadData,
        setActiveEvent: setActiveEvent,
        switchTab: switchTab,
        setCategoryFilter: setCategoryFilter,
        setEventFilter: setEventFilter,
        onSearch: onSearch,
        onSelectEvent: onSelectEvent,
        recalcWithVisitors: recalcWithVisitors,
        updateItemQuantity: updateItemQuantity,
        toggleChecklist: toggleChecklist,
        toggleHelperConfirmation: toggleHelperConfirmation,
        updateOrderStatus: updateOrderStatus,
        openCreateModal: openCreateModal,
        submitCreateEvent: submitCreateEvent,
        openDuplicateModal: openDuplicateModal,
        onTemplateChange: onTemplateChange,
        submitDuplicateTemplate: submitDuplicateTemplate,
        deleteEvent: deleteEvent,
        openAddItemModal: openAddItemModal,
        openEditItemModal: openEditItemModal,
        submitItem: submitItem,
        deleteItem: deleteItem,
        openAddOrderModal: openAddOrderModal,
        submitOrder: submitOrder,
        deleteOrder: deleteOrder,
        openAddChecklistModal: openAddChecklistModal,
        submitChecklist: submitChecklist,
        deleteChecklist: deleteChecklist,
        openAddShiftModal: openAddShiftModal,
        submitShift: submitShift,
        deleteShift: deleteShift,
        setShiftViewMode: setShiftViewMode,
        printShiftSchedule: printShiftSchedule,
        openAssignHelperModal: openAssignHelperModal,
        submitAssignHelper: submitAssignHelper,
        removeHelperAssignment: removeHelperAssignment,
        loadSchichtplanVisibility: loadSchichtplanVisibility,
        toggleSchichtplanVisibility: toggleSchichtplanVisibility
    };
})();

// Global für main.js navTo bereitstellen
window.loadAnlaesseData = function () {
    return window.AnlaesseModule.load();
};
