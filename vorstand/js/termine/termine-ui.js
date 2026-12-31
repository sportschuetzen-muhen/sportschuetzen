/**
 * termine-ui.js
 * Modul: JAHRESPROGRAMM (Termine, Anlässe & Orte) - UI & RENDERING
 *
 * Implementiert den TableKit-Standard:
 * - Spalten-Sortierung (Header-Klick mit Sort-Indikator)
 * - Drag & Drop Verschiebung von Zeilen (Reordering mit Handle ⋮⋮)
 * - Live-Filterung (Suchfeld & Status-Pills)
 * - Einklappbare Sektionen für Stammdaten
 */

let termineFilterCtrl = null;

function canWriteTermine() {
  return (typeof hasWriteAccess === 'function') ? hasWriteAccess('termine') : false;
}

function normalizeTerminMapUrl(raw) {
  const val = String(raw || '').trim();
  if (!val) return '';
  if (/^https?:\/\//i.test(val)) return val;
  if (/^(javascript|data|vbscript):/i.test(val)) return '';
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(val)}`;
}

function ensureTermineStylesOnce() {
  if (document.getElementById('termine-inline-style')) return;
  const s = document.createElement('style');
  s.id = 'termine-inline-style';
  s.textContent = `
    #view-termine #termine-container {
      position: relative;
      padding-bottom: 90px;
      container: termine-workspace / inline-size;
    }
    #view-termine #termine-container .termine-overlay {
      position: absolute;
      inset: 0;
      background: rgba(255, 255, 255, 0.85);
      display: flex;
      align-items: center;
      justify-content: center;
      z-index: 2000;
      border-radius: 12px;
    }
    #view-termine #termine-container .row-provisorisch { background-color: #fff8e1 !important; }
    #view-termine #termine-container .row-abgesagt { opacity: .72; text-decoration: line-through; background-color: #f8f9fa !important; }
    #view-termine #termine-container .row-warn { background-color: #fff3cd !important; }

    #view-termine .termine-map-btn {
      color: #0d6efd;
      text-decoration: none;
      font-size: 0.9rem;
      min-width: 28px;
      min-height: 28px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
    }
    @media (hover: hover) and (pointer: fine) {
      #view-termine .termine-map-btn:hover {
        color: #0a58ca;
      }
    }

    /* Mindest-Zielgrössen Desktop (WCAG 2.2 AA SC 2.5.8 >= 24x24 px) */
    #view-termine .termine-icon-btn {
      min-width: 28px;
      min-height: 28px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
    }
    #view-termine .termine-hdr-btn {
      min-height: 28px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
    }

    /* Ort-Eingabe Desktop */
    #view-termine #edit-orte .termine-ort-name-input {
      flex: 0 0 45%;
      width: 45%;
    }

    /* Touch-Verschiebe-Buttons auf Desktop ausgeblendet */
    #view-termine .termine-touch-move-group {
      display: none;
    }

    /* Container Query: Stammdaten auf iPad Hochformat & iPhone stapeln */
    @container termine-workspace (inline-size < 840px) {
      #view-termine .termine-master-grid > .termine-master-col {
        flex: 0 0 100%;
        max-width: 100%;
      }
    }

    /* Tablet & Mobile (<= 1199.98 px) */
    @media (max-width: 1199.98px) {
      #view-termine #termine-container {
        padding-bottom: calc(120px + env(safe-area-inset-bottom, 0px));
      }
      #view-termine #termine-table {
        min-width: 960px !important;
      }
    }

    /* Mobile (<= 767.98 px) */
    @media (max-width: 767.98px) {
      #view-termine #termine-tabs {
        flex-wrap: nowrap !important;
        overflow-x: auto;
        scroll-snap-type: inline proximity;
        scrollbar-width: none;
        padding-bottom: 2px;
      }
      #view-termine #termine-tabs::-webkit-scrollbar {
        display: none;
      }
      #view-termine #termine-tabs .nav-item {
        flex: 0 0 auto;
      }
      #view-termine #termine-tabs .nav-link {
        white-space: nowrap;
        scroll-snap-align: start;
      }
      #view-termine .termine-search-group {
        max-width: 100% !important;
        flex: 1 1 100%;
      }
      #view-termine #termine-status-pills {
        display: flex;
        flex-wrap: wrap;
        gap: 0.35rem;
      }
      #view-termine #edit-orte .tk-draggable-item {
        flex-wrap: wrap;
      }
      #view-termine #edit-orte .termine-ort-name-input {
        flex: 1 1 0;
        width: auto;
        min-width: 0;
      }
      #view-termine #edit-orte .termine-ort-map-group {
        flex: 1 0 100%;
        order: 3;
      }
    }

    /* Touch-Standard (44x44 px), iOS Auto-Zoom-Schutz (>= 16 px) & Single-Pointer-Reordering */
    @media (pointer: coarse) {
      #view-termine input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"]),
      #view-termine select,
      #view-termine textarea {
        font-size: max(1rem, 1em) !important;
        min-height: 44px;
      }
      #view-termine .nav-link,
      #view-termine .btn,
      #view-termine .tk-pill-btn {
        min-height: 44px;
        min-width: 44px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
      }
      #view-termine .termine-icon-btn,
      #view-termine .termine-map-btn {
        min-width: 44px;
        min-height: 44px;
        justify-content: center;
      }
      #view-termine .tk-drag-handle {
        display: none !important;
      }
      #view-termine .termine-touch-move-group {
        display: inline-flex;
        align-items: center;
        gap: 4px;
      }
      #view-termine .termine-touch-move-group .btn {
        min-width: 44px;
        min-height: 44px;
        padding: 0;
        justify-content: center;
      }
      #view-termine .tk-col-drag {
        min-width: 100px;
      }
    }
  `;
  document.head.appendChild(s);
}

function showTermineOverlay(show, text) {
  const container = document.getElementById('termine-container');
  if (!container) return;

  let overlay = container.querySelector('.termine-overlay');
  if (!overlay) {
    overlay = document.createElement('div');
    overlay.className = 'termine-overlay';
    overlay.setAttribute('role', 'status');
    overlay.setAttribute('aria-live', 'polite');
    overlay.innerHTML = `
      <div class="text-center p-4 bg-white border rounded-3 shadow-sm">
        <div class="spinner-border text-primary" aria-hidden="true"></div>
        <div class="mt-2 small text-muted" id="termine-overlay-text">Lade…</div>
      </div>
    `;
    container.appendChild(overlay);
  }

  const t = overlay.querySelector('#termine-overlay-text');
  if (t) t.innerText = text || 'Lade…';
  overlay.style.display = show ? 'flex' : 'none';
}

function renderTermineUI(container) {
  if (!container || !adminState) return;
  const canWrite = canWriteTermine();

  container.innerHTML = `
    <div class="d-flex justify-content-between align-items-center mb-3 flex-wrap gap-2">
      <ul class="nav nav-pills" id="termine-tabs" role="tablist" aria-label="Jahresprogramm-Bereiche">
        <li class="nav-item" role="presentation">
          <a class="nav-link active" id="termine-tab-kalender" role="tab" aria-selected="true" aria-controls="tab-kalender" data-bs-toggle="tab" href="#tab-kalender">
            📅 Jahresprogramm <span class="badge bg-secondary ms-1" id="termine-count-badge">0</span>
          </a>
        </li>
        <li class="nav-item" role="presentation">
          <a class="nav-link" id="termine-tab-stammdaten" role="tab" aria-selected="false" aria-controls="tab-stammdaten" data-bs-toggle="tab" href="#tab-stammdaten">
            📍 Anlässe & Orte (Stammdaten)
          </a>
        </li>
      </ul>
    </div>

    <div class="tab-content">
      <!-- TAB 1: TERMINE / JAHRESPROGRAMM -->
      <div class="tab-pane fade show active" id="tab-kalender" role="tabpanel" aria-labelledby="termine-tab-kalender">
        <div class="card border-0 shadow-sm mb-3">
          <div class="card-body p-3">
            <div class="d-flex justify-content-between align-items-center flex-wrap gap-2">
              <div class="d-flex align-items-center flex-wrap gap-2">
                <button type="button" class="btn btn-sm btn-success write-protected ${!canWrite ? 'd-none' : ''}" onclick="addTerminRow()">
                  <i class="fas fa-plus me-1" aria-hidden="true"></i> Neuer Termin
                </button>
                <button type="button" id="btn-save-termine" class="btn btn-sm btn-outline-secondary btn-save write-protected ${!canWrite ? 'd-none' : ''}" disabled onclick="saveTermineData()">
                  💾 Gespeichert
                </button>
                <div class="vr mx-1 d-none d-md-block ${!canWrite ? 'd-none' : ''}"></div>
                <!-- TableKit Filter-Pills -->
                <div class="tk-filter-pills" id="termine-status-pills">
                  <button type="button" class="tk-pill-btn active" data-filter="all">Alle</button>
                  <button type="button" class="tk-pill-btn" data-filter="active-only">Nur Aktive (ohne Abgesagt)</button>
                  <button type="button" class="tk-pill-btn" data-filter="fix">Fix</button>
                  <button type="button" class="tk-pill-btn" data-filter="provisorisch">Provisorisch</button>
                  <button type="button" class="tk-pill-btn" data-filter="abgesagt">Abgesagt</button>
                </div>
              </div>
              <!-- Suchfeld, Spalten Toggle & Excel Export -->
              <div class="d-flex align-items-center flex-wrap gap-2">
                <div class="input-group input-group-sm termine-search-group" style="max-width: 240px;">
                  <span class="input-group-text bg-white border-end-0"><i class="fas fa-search text-muted" aria-hidden="true"></i></span>
                  <input type="search" id="termine-search-input" class="form-control border-start-0 tk-search-input" placeholder="Termine filtern…" aria-label="Termine filtern" enterkeyhint="search">
                </div>
                <div id="termine-column-toggle"></div>
                <button type="button" class="btn btn-sm btn-outline-success py-1 fw-bold" onclick="exportTermineToExcel()" title="Jahresprogramm nach Excel exportieren">
                  <i class="fas fa-file-excel me-1" aria-hidden="true"></i>Excel
                </button>
              </div>
            </div>
          </div>
        </div>

        <!-- TABELLE -->
        <div class="table-responsive bg-white border rounded-3 shadow-sm" tabindex="0" role="region" aria-label="Jahresprogramm-Tabelle">
          <table class="table table-sm table-hover align-middle mb-0 exclude-responsive" id="termine-table" style="min-width: 860px;">
            <thead class="table-light">
              <tr>
                <th data-col-id="drag" style="width: 40px;" class="text-center" title="Manuell verschieben (Drag & Drop)">⋮⋮</th>
                <th data-sort-key="datum" data-col-id="datum" data-col-name="Datum" style="width: 140px;">Datum</th>
                <th data-sort-key="startzeit" data-col-id="startzeit" data-col-name="Start" style="width: 95px;">Start</th>
                <th data-sort-key="endzeit" data-col-id="endzeit" data-col-name="Ende" style="width: 95px;">Ende</th>
                <th data-sort-key="anlasstitel" data-col-id="anlasstitel" data-col-name="Anlass">Anlass</th>
                <th data-sort-key="ort" data-col-id="ort" data-col-name="Ort / Map">Ort / Map</th>
                <th data-sort-key="kategorie" data-col-id="kategorie" data-col-name="Kategorie" style="width: 130px;">Kategorie</th>
                <th data-sort-key="status" data-col-id="status" data-col-name="Status" style="width: 130px;">Status</th>
                <th data-col-id="actions" style="width: 45px;"></th>
              </tr>
            </thead>
            <tbody id="termine-body"></tbody>
          </table>
        </div>
        <div class="small text-muted mt-2 d-flex justify-content-between flex-wrap gap-2">
          <span><i class="fas fa-info-circle me-1" aria-hidden="true"></i>Tipp: Klicke auf die Spaltenüberschriften zum <strong>Sortieren</strong>${canWrite ? ' oder ziehe Zeilen an <strong>⋮⋮</strong> zum <strong>Verschieben</strong>' : ''}.</span>
          <span id="termine-filter-status" class="fw-bold" role="status" aria-live="polite"></span>
        </div>
      </div>

      <!-- TAB 2: STAMMDATEN (ANLÄSSE & ORTE) -->
      <div class="tab-pane fade" id="tab-stammdaten" role="tabpanel" aria-labelledby="termine-tab-stammdaten">
        <div class="row g-3 termine-master-grid">
          <!-- ANLASS-TYPEN -->
          <div class="col-md-6 termine-master-col">
            <div class="card shadow-sm border-0 h-100">
              <div class="card-header bg-white border-bottom d-flex justify-content-between align-items-center flex-wrap gap-2 py-2">
                <h6 class="mb-0 fw-bold" id="header-anlaesse">
                  <i class="fas fa-bullseye text-primary me-2" aria-hidden="true"></i>Anlass-Typen
                </h6>
                <div class="d-flex gap-1">
                  <button type="button" class="btn btn-outline-secondary btn-sm py-0 px-2 termine-hdr-btn write-protected ${!canWrite ? 'd-none' : ''}" onclick="sortAnlaesseAZ()" title="Alphabetisch sortieren (A-Z)">
                    A–Z <i class="fas fa-sort-alpha-down ms-1" aria-hidden="true"></i>
                  </button>
                  <button type="button" class="btn btn-primary btn-sm py-0 px-2 termine-hdr-btn write-protected ${!canWrite ? 'd-none' : ''}" onclick="addAnlass()">
                    + Typ
                  </button>
                </div>
              </div>
              <div class="card-body p-3" id="content-anlaesse">
                <p class="small text-muted mb-2">Reihenfolge bestimmt die Anordnung im Dropdown.${canWrite ? ' Per <strong>⋮⋮</strong> verschiebbar.' : ''}</p>
                <div id="edit-anlaesse" class="d-flex flex-column gap-2"></div>
              </div>
            </div>
          </div>

          <!-- ORTE & MAPS -->
          <div class="col-md-6 termine-master-col">
            <div class="card shadow-sm border-0 h-100">
              <div class="card-header bg-white border-bottom d-flex justify-content-between align-items-center flex-wrap gap-2 py-2">
                <h6 class="mb-0 fw-bold" id="header-orte">
                  <i class="fas fa-map-marker-alt text-danger me-2" aria-hidden="true"></i>Orte & Google Maps
                </h6>
                <div class="d-flex gap-1">
                  <button type="button" class="btn btn-outline-secondary btn-sm py-0 px-2 termine-hdr-btn write-protected ${!canWrite ? 'd-none' : ''}" onclick="sortOrteAZ()" title="Alphabetisch sortieren (A-Z)">
                    A–Z <i class="fas fa-sort-alpha-down ms-1" aria-hidden="true"></i>
                  </button>
                  <button type="button" class="btn btn-primary btn-sm py-0 px-2 termine-hdr-btn write-protected ${!canWrite ? 'd-none' : ''}" onclick="addOrt()">
                    + Ort
                  </button>
                </div>
              </div>
              <div class="card-body p-3" id="content-orte">
                <p class="small text-muted mb-2">Orte und Google Maps Links.${canWrite ? ' Reihenfolge per <strong>⋮⋮</strong> frei verschiebbar.' : ''}</p>
                <div id="edit-orte" class="d-flex flex-column gap-2"></div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  `;

  renderTermineList();
  renderDropdownEditor();
  bindTermineEventsOnce();
  initTableKitForTermine();
  applyWriteProtection();
  updateTermineSaveButtonState();
}

function renderTermineList() {
  const tbody = document.getElementById('termine-body');
  if (!tbody || !adminState?.termine) return;

  const canWrite = canWriteTermine();
  const anlassList = adminState.dropdowns?.anlaesse || [];
  const orteList = adminState.dropdowns?.orteMitMaps || [];
  const katList = adminState.dropdowns?.kategorien || ['Jahresprogramm', 'Schiesstermine'];

  if (adminState.termine.length === 0) {
    tbody.innerHTML = `
      <tr class="tk-ignore-export">
        <td colspan="9" class="text-center text-muted py-4">
          Noch keine Termine erfasst.${canWrite ? ' Klicke auf <strong>+ Neuer Termin</strong>, um einen Eintrag anzulegen.' : ''}
        </td>
      </tr>
    `;
  } else {
    tbody.innerHTML = adminState.termine.map((t, idx) => {
      const status = String(t.status || '').toLowerCase();
      let rowClass = '';
      if (status === 'abgesagt') rowClass = 'row-abgesagt';
      else if (status === 'provisorisch') rowClass = 'row-provisorisch';
      else if (!t.datum) rowClass = 'row-warn';

      const mapUrl = normalizeTerminMapUrl(t.austragungsorte_map);
      const mapBtn = mapUrl
        ? `<a href="${escapeHtml(mapUrl)}" target="_blank" rel="noopener noreferrer" class="termine-map-btn" title="Google Maps öffnen" aria-label="Ort in Google Maps öffnen"><i class="fas fa-map-marked-alt" aria-hidden="true"></i></a>`
        : '';

      const hasUnknownAnlass = t.anlasstitel && !anlassList.includes(t.anlasstitel);
      const hasUnknownOrt = t.ort && !orteList.some(o => o[0] === t.ort);
      const isFirst = idx === 0;
      const isLast = idx === adminState.termine.length - 1;

      return `
        <tr data-id="${escapeHtml(String(t.id))}" class="tk-draggable-item ${rowClass}" draggable="${canWrite ? 'true' : 'false'}" data-index="${idx}">
          <td class="text-center align-middle tk-col-drag" data-col-id="drag">
            <span class="tk-drag-handle ${!canWrite ? 'd-none' : ''}" title="Zeile ziehen zum Verschieben">⋮⋮</span>
            <span class="termine-touch-move-group write-protected ${!canWrite ? 'd-none' : ''}">
              <button type="button" class="btn btn-sm btn-outline-secondary" data-action="move-up" aria-label="Termin nach oben verschieben" ${isFirst ? 'disabled' : ''}>↑</button>
              <button type="button" class="btn btn-sm btn-outline-secondary" data-action="move-down" aria-label="Termin nach unten verschieben" ${isLast ? 'disabled' : ''}>↓</button>
            </span>
          </td>
          <td class="tk-col-datum" data-col-id="datum">
            <input data-field="datum" type="date" class="form-control form-control-sm write-protected" aria-label="Datum"
              value="${isoDate(t.datum)}" ${!canWrite ? 'readonly disabled' : ''}>
          </td>
          <td class="tk-col-startzeit" data-col-id="startzeit">
            <input data-field="startzeit" type="time" class="form-control form-control-sm write-protected" aria-label="Startzeit"
              value="${formatTime(t.startzeit)}" ${!canWrite ? 'readonly disabled' : ''}>
          </td>
          <td class="tk-col-endzeit" data-col-id="endzeit">
            <input data-field="endzeit" type="time" class="form-control form-control-sm write-protected" aria-label="Endzeit"
              value="${formatTime(t.endzeit)}" ${!canWrite ? 'readonly disabled' : ''}>
          </td>
          <td class="tk-col-anlasstitel" data-col-id="anlasstitel">
            <select data-field="anlasstitel" class="form-select form-select-sm write-protected" aria-label="Anlass" ${!canWrite ? 'readonly disabled' : ''}>
              <option value="">-- Anlass --</option>
              ${hasUnknownAnlass ? `<option value="${escapeHtml(t.anlasstitel)}" selected>${escapeHtml(t.anlasstitel)}</option>` : ''}
              ${anlassList.map(a =>
                `<option value="${escapeHtml(a)}" ${a === t.anlasstitel ? 'selected' : ''}>${escapeHtml(a)}</option>`
              ).join('')}
            </select>
          </td>
          <td class="tk-col-ort" data-col-id="ort">
            <div class="d-flex align-items-center gap-1">
              <select data-field="ort" class="form-select form-select-sm write-protected" aria-label="Ort" ${!canWrite ? 'readonly disabled' : ''}>
                <option value="">-- Ort --</option>
                ${hasUnknownOrt ? `<option value="${escapeHtml(t.ort)}" selected>${escapeHtml(t.ort)}</option>` : ''}
                ${orteList.map(o =>
                  `<option value="${escapeHtml(o[0])}" ${o[0] === t.ort ? 'selected' : ''}>${escapeHtml(o[0])}</option>`
                ).join('')}
              </select>
              <span class="ort-map-icon">${mapBtn}</span>
            </div>
          </td>
          <td class="tk-col-kategorie" data-col-id="kategorie">
            <select data-field="kategorie" class="form-select form-select-sm write-protected" aria-label="Kategorie" ${!canWrite ? 'readonly disabled' : ''}>
              ${katList.map(k =>
                `<option value="${escapeHtml(k)}" ${k === t.kategorie ? 'selected' : ''}>${escapeHtml(k)}</option>`
              ).join('')}
            </select>
          </td>
          <td class="tk-col-status" data-col-id="status">
            <select data-field="status" class="form-select form-select-sm write-protected" aria-label="Status" ${!canWrite ? 'readonly disabled' : ''}>
              ${['fix', 'provisorisch', 'abgesagt'].map(s =>
                `<option value="${s}" ${s === t.status ? 'selected' : ''}>${s}</option>`
              ).join('')}
            </select>
          </td>
          <td class="text-center tk-col-actions" data-col-id="actions">
            <button type="button" class="btn btn-link text-danger p-0 termine-icon-btn write-protected ${!canWrite ? 'd-none' : ''}" data-action="remove" title="Termin löschen" aria-label="Termin löschen">
              <i class="fas fa-trash-alt" aria-hidden="true"></i>
            </button>
          </td>
        </tr>
      `;
    }).join('');
  }

  const countBadge = document.getElementById('termine-count-badge');
  if (countBadge) countBadge.innerText = adminState.termine.length;
  if (window._termineColReorder) window._termineColReorder.apply();
  if (window._termineColToggle) window._termineColToggle.apply();
}

function renderDropdownEditor() {
  if (!adminState?.dropdowns) adminState.dropdowns = { anlaesse: [], orteMitMaps: [], kategorien: [] };

  const canWrite = canWriteTermine();
  const a = document.getElementById('edit-anlaesse');
  const o = document.getElementById('edit-orte');

  if (a) {
    const arr = adminState.dropdowns.anlaesse || [];
    a.innerHTML = arr.map((val, i) => `
      <div class="d-flex align-items-center gap-2 tk-draggable-item p-1 bg-light rounded" data-index="${i}" data-id="anlass_${i}" draggable="${canWrite ? 'true' : 'false'}">
        <span class="tk-drag-handle ${!canWrite ? 'd-none' : ''}" title="Verschieben">⋮⋮</span>
        <span class="termine-touch-move-group write-protected ${!canWrite ? 'd-none' : ''}">
          <button type="button" class="btn btn-sm btn-outline-secondary" data-action="move-anlass-up" data-index="${i}" aria-label="Anlass nach oben verschieben" ${i === 0 ? 'disabled' : ''}>↑</button>
          <button type="button" class="btn btn-sm btn-outline-secondary" data-action="move-anlass-down" data-index="${i}" aria-label="Anlass nach unten verschieben" ${i === arr.length - 1 ? 'disabled' : ''}>↓</button>
        </span>
        <input type="text" class="form-control form-control-sm write-protected bg-white"
          value="${escapeHtml(val || '')}"
          placeholder="Anlass-Bezeichnung" aria-label="Anlass-Bezeichnung"
          onchange="onAnlassInputChange(${i}, this.value)" ${!canWrite ? 'readonly disabled' : ''}>
        <button type="button" class="btn btn-outline-danger btn-sm termine-icon-btn write-protected ${!canWrite ? 'd-none' : ''}" onclick="removeAnlass(${i})" title="Entfernen" aria-label="Anlass entfernen">✕</button>
      </div>
    `).join('');
  }

  if (o) {
    const arr = (adminState.dropdowns.orteMitMaps || []).map(p => [String(p?.[0] || ''), String(p?.[1] || '')]);
    adminState.dropdowns.orteMitMaps = arr;

    o.innerHTML = arr.map((pair, i) => `
      <div class="d-flex align-items-center gap-2 tk-draggable-item p-1 bg-light rounded" data-index="${i}" data-id="ort_${i}" draggable="${canWrite ? 'true' : 'false'}">
        <span class="tk-drag-handle ${!canWrite ? 'd-none' : ''}" title="Verschieben">⋮⋮</span>
        <span class="termine-touch-move-group write-protected ${!canWrite ? 'd-none' : ''}">
          <button type="button" class="btn btn-sm btn-outline-secondary" data-action="move-ort-up" data-index="${i}" aria-label="Ort nach oben verschieben" ${i === 0 ? 'disabled' : ''}>↑</button>
          <button type="button" class="btn btn-sm btn-outline-secondary" data-action="move-ort-down" data-index="${i}" aria-label="Ort nach unten verschieben" ${i === arr.length - 1 ? 'disabled' : ''}>↓</button>
        </span>
        <input type="text" class="form-control form-control-sm write-protected bg-white termine-ort-name-input"
          placeholder="Ort" value="${escapeHtml(pair[0] || '')}" aria-label="Ortsname"
          onchange="onOrtInputChange(${i}, 0, this.value)" ${!canWrite ? 'readonly disabled' : ''}>
        <div class="input-group input-group-sm termine-ort-map-group">
          <input type="text" inputmode="url" class="form-control form-control-sm write-protected bg-white"
            placeholder="Google Maps Link" value="${escapeHtml(pair[1] || '')}" aria-label="Google Maps Link"
            onchange="onOrtInputChange(${i}, 1, this.value)" ${!canWrite ? 'readonly disabled' : ''}>
          ${normalizeTerminMapUrl(pair[1]) ? `<a href="${escapeHtml(normalizeTerminMapUrl(pair[1]))}" target="_blank" rel="noopener noreferrer" class="btn btn-outline-secondary termine-icon-btn" title="Karte öffnen" aria-label="Google Maps Link öffnen"><i class="fas fa-external-link-alt" aria-hidden="true"></i></a>` : ''}
        </div>
        <button type="button" class="btn btn-outline-danger btn-sm termine-icon-btn write-protected ${!canWrite ? 'd-none' : ''}" onclick="removeOrt(${i})" title="Entfernen" aria-label="Ort entfernen">✕</button>
      </div>
    `).join('');
  }
}

// =========================================================
//  TABLEKIT INITIALISIERUNG
// =========================================================
function initTableKitForTermine() {
  if (typeof window.TableKit === 'undefined') {
    console.warn('TableKit noch nicht bereit.');
    return;
  }

  const tableEl = document.getElementById('termine-table');
  if (!tableEl || tableEl.dataset.tkInitialized === '1') return;
  tableEl.dataset.tkInitialized = '1';

  const canWrite = canWriteTermine();

  // 1. Spalten-Sortierung (reine Ansichts-Sortierung ohne künstlichen Dirty-State)
  window.TableKit.makeSortable(tableEl, {
    onSort: (key, dir) => {
      if (!adminState?.termine) return;
      adminState.termine.sort((a, b) => {
        let valA = a[key];
        let valB = b[key];
        if (key === 'datum') {
          return dir === 'desc'
            ? (new Date(b.datum || '1970-01-01') - new Date(a.datum || '1970-01-01'))
            : (new Date(a.datum || '9999-12-31') - new Date(b.datum || '9999-12-31'));
        }
        valA = String(valA || '').toLowerCase();
        valB = String(valB || '').toLowerCase();
        return dir === 'desc' ? valB.localeCompare(valA, 'de-CH') : valA.localeCompare(valB, 'de-CH');
      });
      renderTermineList();
      if (termineFilterCtrl) termineFilterCtrl.apply();
    }
  });

  // 2–4. Drag & Drop Reordering (nur mit Schreibrecht aktivieren)
  if (canWrite) {
    window.TableKit.makeDraggable(document.getElementById('termine-body'), {
      itemSelector: 'tr[data-id]',
      onReorder: (newIds) => {
        if (!adminState?.termine || !canWriteTermine()) return;
        const termMap = new Map(adminState.termine.map(t => [String(t.id), t]));
        const reordered = [];
        newIds.forEach((id, idx) => {
          const t = termMap.get(String(id));
          if (t) {
            t.sort_order = idx + 1;
            reordered.push(t);
          }
        });
        adminState.termine.forEach(t => {
          if (!newIds.includes(String(t.id))) reordered.push(t);
        });
        adminState.termine = reordered;
        if (window.markUnsaved) window.markUnsaved();
        updateTermineSaveButtonState();
        console.log('🔄 Termine neu angeordnet via Drag & Drop.');
      }
    });

    window.TableKit.makeDraggable(document.getElementById('edit-anlaesse'), {
      itemSelector: '.tk-draggable-item',
      onReorder: (_, items) => {
        if (!canWriteTermine()) return;
        const newAnlaesse = items.map(el => el.querySelector('input')?.value || '').filter(Boolean);
        adminState.dropdowns.anlaesse = newAnlaesse;
        if (window.markUnsaved) window.markUnsaved();
        updateTermineSaveButtonState();
      }
    });

    window.TableKit.makeDraggable(document.getElementById('edit-orte'), {
      itemSelector: '.tk-draggable-item',
      onReorder: (_, items) => {
        if (!canWriteTermine()) return;
        const newOrte = items.map(el => {
          const inputs = el.querySelectorAll('input');
          return [inputs[0]?.value || '', inputs[1]?.value || ''];
        }).filter(p => p[0]);
        adminState.dropdowns.orteMitMaps = newOrte;
        if (window.markUnsaved) window.markUnsaved();
        updateTermineSaveButtonState();
      }
    });
  }

  // 5. Filterung & Suche
  termineFilterCtrl = window.TableKit.setupFilter({
    searchInput: '#termine-search-input',
    pillsContainer: '#termine-status-pills',
    container: '#termine-body',
    rowSelector: 'tr[data-id]',
    countBadge: '#termine-count-badge',
    getStatus: (row) => row.querySelector('[data-field="status"]')?.value || '',
    onFilterChange: (visibleCount) => {
      const statusSpan = document.getElementById('termine-filter-status');
      if (statusSpan) {
        statusSpan.innerText = `${visibleCount} von ${adminState.termine.length} angezeigt`;
      }
    }
  });

  if (termineFilterCtrl) termineFilterCtrl.apply();

  // 6. Einklappbare Sektionen
  window.TableKit.setupCollapsible(
    document.getElementById('header-anlaesse'),
    document.getElementById('content-anlaesse'),
    'termine_anlaesse'
  );
  window.TableKit.setupCollapsible(
    document.getElementById('header-orte'),
    document.getElementById('content-orte'),
    'termine_orte'
  );

  // 7. Spalten-Verschiebung per Drag & Drop
  if (typeof window.TableKit.makeColumnReorderable === 'function') {
    window._termineColReorder = window.TableKit.makeColumnReorderable('#termine-table', {
      storageKey: 'termine_columns_order',
      lockedColumns: ['drag', 'actions']
    });
  }

  // 8. Spalten-Sichtbarkeit / Ein- und Ausblenden
  if (typeof window.TableKit.setupColumnToggle === 'function') {
    window._termineColToggle = window.TableKit.setupColumnToggle('#termine-table', {
      container: '#termine-column-toggle',
      storageKey: 'termine_columns_visibility'
    });
  }

  // 9. Spaltenbreiten anpassen
  if (typeof window.TableKit.makeResizable === 'function') {
    window.TableKit.makeResizable('#termine-table', {
      storageKey: 'termine_columns_widths',
      columns: {
        'drag': { resizable: false, defaultWidth: 40 },
        'actions': { resizable: false, defaultWidth: 45 }
      }
    });
  }
}

// =========================================================
//  EVENTS & MUTATIONEN
// =========================================================
function bindTermineEventsOnce() {
  const root = document.getElementById('termine-container');
  if (!root || root.dataset.eventsBound === '1') return;
  root.dataset.eventsBound = '1';

  root.addEventListener('shown.bs.tab', (e) => {
    const activeTab = e.target;
    if (!activeTab?.closest('#termine-tabs')) return;
    const tablist = document.getElementById('termine-tabs');
    if (!tablist) return;
    tablist.querySelectorAll('.nav-link').forEach(link => {
      link.setAttribute('aria-selected', link === activeTab ? 'true' : 'false');
    });
    if (tablist.scrollWidth > tablist.clientWidth) {
      const prefersReduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      tablist.scrollTo({
        left: Math.max(0, activeTab.offsetLeft - 12),
        behavior: prefersReduced ? 'auto' : 'smooth'
      });
    }
  });

  root.addEventListener('change', (e) => {
    const el = e.target;
    if (!el?.dataset?.field) return;
    if (!el.closest('#termine-body')) return;
    if (!canWriteTermine()) return;

    if (window.markUnsaved) window.markUnsaved();

    const tr = el.closest('tr[data-id]');
    if (!tr) return;

    const id = tr.dataset.id;
    const field = el.dataset.field;

    setTerminFieldById(id, field, el.value);

    if (field === 'datum') {
      applyDefaultsOnDateSetById(id);
      const t = adminState.termine.find(x => String(x.id) === String(id));
      if (t) {
        tr.querySelector('[data-field="startzeit"]').value = formatTime(t.startzeit);
        tr.querySelector('[data-field="endzeit"]').value = formatTime(t.endzeit);
        tr.querySelector('[data-field="kategorie"]').value = t.kategorie;
        tr.querySelector('[data-field="status"]').value = t.status;
      }
    }

    if (field === 'ort') {
      applyOrtMapById(id, el.value);
      const t = adminState.termine.find(x => String(x.id) === String(id));
      const iconSpan = tr.querySelector('.ort-map-icon');
      if (iconSpan) {
        const normalizedUrl = normalizeTerminMapUrl(t?.austragungsorte_map);
        iconSpan.innerHTML = normalizedUrl
          ? `<a href="${escapeHtml(normalizedUrl)}" target="_blank" rel="noopener noreferrer" class="termine-map-btn" title="Google Maps öffnen" aria-label="Ort in Google Maps öffnen"><i class="fas fa-map-marked-alt" aria-hidden="true"></i></a>`
          : '';
      }
    }

    const t = adminState.termine.find(x => String(x.id) === String(id));
    if (t) {
      tr.className = 'tk-draggable-item';
      const status = String(t.status || '').toLowerCase();
      if (status === 'abgesagt') tr.classList.add('row-abgesagt');
      else if (status === 'provisorisch') tr.classList.add('row-provisorisch');
      else if (!t.datum) tr.classList.add('row-warn');
    }

    updateTermineSaveButtonState();
  });

  root.addEventListener('click', (e) => {
    const moveBtn = e.target.closest('button[data-action^="move-"]');
    if (moveBtn) {
      if (!canWriteTermine()) return;
      const action = moveBtn.dataset.action;
      if (action === 'move-up' || action === 'move-down') {
        const tr = moveBtn.closest('tr[data-id]');
        if (!tr || !adminState?.termine) return;
        const idx = adminState.termine.findIndex(t => String(t.id) === String(tr.dataset.id));
        const targetIdx = action === 'move-up' ? idx - 1 : idx + 1;
        if (idx < 0 || targetIdx < 0 || targetIdx >= adminState.termine.length) return;
        [adminState.termine[idx], adminState.termine[targetIdx]] = [adminState.termine[targetIdx], adminState.termine[idx]];
        adminState.termine.forEach((t, i) => { t.sort_order = i + 1; });
        if (window.markUnsaved) window.markUnsaved();
        renderTermineList();
        if (termineFilterCtrl) termineFilterCtrl.apply();
        updateTermineSaveButtonState();
        return;
      }
      if (action === 'move-anlass-up' || action === 'move-anlass-down') {
        const idx = parseInt(moveBtn.dataset.index, 10);
        const arr = adminState?.dropdowns?.anlaesse;
        const targetIdx = action === 'move-anlass-up' ? idx - 1 : idx + 1;
        if (!Array.isArray(arr) || isNaN(idx) || targetIdx < 0 || targetIdx >= arr.length) return;
        [arr[idx], arr[targetIdx]] = [arr[targetIdx], arr[idx]];
        if (window.markUnsaved) window.markUnsaved();
        renderDropdownEditor();
        syncTermineDropdownsInTable();
        updateTermineSaveButtonState();
        return;
      }
      if (action === 'move-ort-up' || action === 'move-ort-down') {
        const idx = parseInt(moveBtn.dataset.index, 10);
        const arr = adminState?.dropdowns?.orteMitMaps;
        const targetIdx = action === 'move-ort-up' ? idx - 1 : idx + 1;
        if (!Array.isArray(arr) || isNaN(idx) || targetIdx < 0 || targetIdx >= arr.length) return;
        [arr[idx], arr[targetIdx]] = [arr[targetIdx], arr[idx]];
        if (window.markUnsaved) window.markUnsaved();
        renderDropdownEditor();
        syncTermineDropdownsInTable();
        updateTermineSaveButtonState();
        return;
      }
    }

    const btn = e.target.closest('button[data-action="remove"]');
    if (!btn || !btn.closest('#termine-body')) return;
    if (!canWriteTermine()) return;

    const tr = btn.closest('tr[data-id]');
    if (!tr) return;

    removeTerminById(tr.dataset.id);
  });
}

function applyOrtMapById(id, ortName) {
  const idx = adminState.termine.findIndex(t => String(t.id) === String(id));
  if (idx < 0) return;
  const found = (adminState.dropdowns.orteMitMaps || []).find(o => o[0] === ortName);
  adminState.termine[idx].austragungsorte_map = found ? (found[1] || '') : '';
}

function setTerminFieldById(id, field, value) {
  const idx = adminState.termine.findIndex(t => String(t.id) === String(id));
  if (idx < 0) return;
  adminState.termine[idx][field] = value;
}

async function removeTerminById(id) {
  if (!canWriteTermine()) return;
  const t = adminState?.termine?.find(x => String(x.id) === String(id));
  const titleLabel = t?.anlasstitel ? `«${escapeHtml(t.anlasstitel)}»` : 'diesen Termin';

  if (window.UIConfirmKit) {
    const ok = await UIConfirmKit.confirm({
      title: 'Termin löschen?',
      message: `Möchtest du ${titleLabel} wirklich aus dem Jahresprogramm entfernen?`,
      type: 'danger',
      confirmText: 'Löschen',
      cancelText: 'Abbrechen'
    });
    if (!ok) return;
  }

  adminState.termine = adminState.termine.filter(item => String(item.id) !== String(id));
  if (window.markUnsaved) window.markUnsaved();
  renderTermineList();
  if (termineFilterCtrl) termineFilterCtrl.apply();
  updateTermineSaveButtonState();
}

function addTerminRow() {
  if (!canWriteTermine()) return;
  if (window.markUnsaved) window.markUnsaved();
  adminState.termine.unshift({
    id: generateTerminId(),
    datum: '',
    startzeit: '19:00',
    endzeit: '22:00',
    anlasstitel: '',
    ort: (adminState.dropdowns.orteMitMaps?.[0]?.[0] || 'Schiessanlage Muhen'),
    kategorie: 'Jahresprogramm',
    status: 'provisorisch',
    austragungsorte_map: (adminState.dropdowns.orteMitMaps?.[0]?.[1] || ''),
    typ: 'verein',
    sort_order: 0
  });
  renderTermineList();
  if (termineFilterCtrl) termineFilterCtrl.apply();
  updateTermineSaveButtonState();
}

function syncTermineDropdownsInTable() {
  renderTermineList();
  if (termineFilterCtrl) termineFilterCtrl.apply();
}

function onAnlassInputChange(index, value) {
  if (!canWriteTermine() || !adminState?.dropdowns?.anlaesse) return;
  adminState.dropdowns.anlaesse[index] = value;
  if (window.markUnsaved) window.markUnsaved();
  syncTermineDropdownsInTable();
  updateTermineSaveButtonState();
}

function onOrtInputChange(index, pairIdx, value) {
  if (!canWriteTermine() || !adminState?.dropdowns?.orteMitMaps?.[index]) return;
  adminState.dropdowns.orteMitMaps[index][pairIdx] = value;
  if (window.markUnsaved) window.markUnsaved();
  syncTermineDropdownsInTable();
  updateTermineSaveButtonState();
}

function addAnlass() {
  if (!canWriteTermine()) return;
  if (window.markUnsaved) window.markUnsaved();
  adminState.dropdowns.anlaesse = adminState.dropdowns.anlaesse || [];
  adminState.dropdowns.anlaesse.push('');
  renderDropdownEditor();
  syncTermineDropdownsInTable();
  updateTermineSaveButtonState();
}

function removeAnlass(i) {
  if (!canWriteTermine()) return;
  if (window.markUnsaved) window.markUnsaved();
  adminState.dropdowns.anlaesse.splice(i, 1);
  renderDropdownEditor();
  syncTermineDropdownsInTable();
  updateTermineSaveButtonState();
}

function sortAnlaesseAZ() {
  if (!canWriteTermine() || !adminState?.dropdowns?.anlaesse) return;
  if (window.markUnsaved) window.markUnsaved();
  adminState.dropdowns.anlaesse.sort((a, b) => a.localeCompare(b, 'de-CH'));
  renderDropdownEditor();
  syncTermineDropdownsInTable();
  updateTermineSaveButtonState();
}

function addOrt() {
  if (!canWriteTermine()) return;
  if (window.markUnsaved) window.markUnsaved();
  adminState.dropdowns.orteMitMaps = adminState.dropdowns.orteMitMaps || [];
  adminState.dropdowns.orteMitMaps.push(['', '']);
  renderDropdownEditor();
  syncTermineDropdownsInTable();
  updateTermineSaveButtonState();
}

function removeOrt(i) {
  if (!canWriteTermine()) return;
  if (window.markUnsaved) window.markUnsaved();
  adminState.dropdowns.orteMitMaps.splice(i, 1);
  renderDropdownEditor();
  syncTermineDropdownsInTable();
  updateTermineSaveButtonState();
}

function sortOrteAZ() {
  if (!canWriteTermine() || !adminState?.dropdowns?.orteMitMaps) return;
  if (window.markUnsaved) window.markUnsaved();
  adminState.dropdowns.orteMitMaps.sort((a, b) => (a[0] || '').localeCompare(b[0] || '', 'de-CH'));
  renderDropdownEditor();
  syncTermineDropdownsInTable();
  updateTermineSaveButtonState();
}

function exportTermineToExcel() {
  if (window.UIExportKit && typeof window.UIExportKit.exportTableToExcel === 'function') {
    window.UIExportKit.exportTableToExcel('#termine-table', 'Jahresprogramm_Muhen.xlsx');
  } else if (window.UIExportKit && typeof window.UIExportKit.tableToExcel === 'function') {
    window.UIExportKit.tableToExcel('#termine-table', { filename: 'Jahresprogramm_Muhen' });
  } else if (window.UIConfirmKit) {
    UIConfirmKit.alert({
      title: 'Export-Fehler',
      message: 'Das Excel-Export-Toolkit steht derzeit nicht zur Verfügung.',
      type: 'danger'
    });
  }
}

function applyWriteProtection() {
  const container = document.getElementById('termine-container');
  if (!container || typeof hasWriteAccess !== 'function') return;

  const canWrite = canWriteTermine();
  container.querySelectorAll('.write-protected').forEach(el => {
    if (!canWrite) {
      if (el.tagName === 'BUTTON' || el.classList.contains('btn')) {
        el.classList.add('d-none');
      } else {
        el.setAttribute('disabled', 'true');
        el.setAttribute('readonly', 'true');
      }
    }
  });
}

function getTermineChangeCount() {
  if (!originalAdminState || !adminState) return 0;
  let count = 0;
  const currTermine = adminState.termine || [];
  const origTermine = originalAdminState.termine || [];
  const origMap = new Map(origTermine.map(t => [String(t.id), t]));
  const currMap = new Map(currTermine.map(t => [String(t.id), t]));

  currTermine.forEach(t => {
    const orig = origMap.get(String(t.id));
    if (!orig || JSON.stringify(t) !== JSON.stringify(orig)) {
      count++;
    }
  });

  origTermine.forEach(t => {
    if (!currMap.has(String(t.id))) {
      count++;
    }
  });

  if (JSON.stringify(adminState.dropdowns?.anlaesse) !== JSON.stringify(originalAdminState.dropdowns?.anlaesse)) {
    count++;
  }
  if (JSON.stringify(adminState.dropdowns?.orteMitMaps) !== JSON.stringify(originalAdminState.dropdowns?.orteMitMaps)) {
    count++;
  }

  return count;
}
window.getTermineChangeCount = getTermineChangeCount;

function updateTermineSaveButtonState(isSaving = false) {
  const canWrite = canWriteTermine();
  const count = getTermineChangeCount();
  if (window.SaveButtonKit) {
    SaveButtonKit.update('btn-save-termine', {
      count,
      canWrite,
      isSaving
    });
    const btn = document.getElementById('btn-save-termine');
    if (btn) btn.classList.add('btn-save');
  }
}
window.updateTermineSaveButtonState = updateTermineSaveButtonState;
