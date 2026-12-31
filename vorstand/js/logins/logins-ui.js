// =========================================================
//  LOGINS - UI Rendering (Globaler Standard & TableKit)
// =========================================================

function ensureLoginsStylesOnce() {
  if (document.getElementById('logins-module-styles')) return;
  const style = document.createElement('style');
  style.id = 'logins-module-styles';
  style.textContent = `
    #view-logins .logins-workspace {
      container: logins-workspace / inline-size;
      scroll-padding-bottom: max(1rem, env(safe-area-inset-bottom));
    }

    #view-logins .logins-tabular,
    #view-logins #logins-tabs-nav .badge,
    #view-logins .tk-col-personnumber,
    #view-logins .tk-col-loginTime,
    #view-logins .tk-col-lastActive,
    #view-logins .tk-col-durationSec,
    #view-logins .tk-col-ip {
      font-variant-numeric: tabular-nums;
    }

    /* Aktiver Tab nicht allein durch Farbe (SC 1.4.1) */
    #view-logins #logins-tabs-nav .nav-link {
      position: relative;
    }
    #view-logins #logins-tabs-nav .nav-link[aria-selected="true"]::after {
      content: "";
      position: absolute;
      inset: auto 0 0;
      border-bottom: 3px solid var(--bs-primary, #0d6efd);
      pointer-events: none;
    }

    /* Desktop WCAG 2.2 AA SC 2.5.8 Mindestgrösse (28×28 px) für kompakte Aktionsbuttons */
    #view-logins .logins-action-btn {
      min-height: 28px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
    }
    #view-logins .logins-action-icon-btn {
      min-width: 28px;
      min-height: 28px;
    }

    #view-logins .logins-search-wrap {
      min-width: min(200px, 100%);
    }

    /* Deutlicher Tastatur-Fokusindikator (SC 2.4.7) */
    #view-logins :is(button, a, input, select, textarea, th[tabindex="0"], [role="region"][tabindex="0"]):focus-visible,
    #logins-modal :is(button, a, input, select, textarea, [tabindex="0"]):focus-visible {
      outline: 2px solid var(--bs-primary, #0d6efd);
      outline-offset: 2px;
    }

    #view-logins .logins-table-scroll {
      overscroll-behavior-x: contain;
    }

    #logins-modal .modal-dialog-scrollable .modal-content {
      max-height: calc(100dvh - 1.75rem);
    }
    #logins-modal .modal-body {
      overscroll-behavior-y: contain;
      scroll-padding-bottom: max(1rem, env(safe-area-inset-bottom));
    }
    #logins-modal .modal-footer {
      padding-bottom: max(0.5rem, env(safe-area-inset-bottom));
    }
    @media (max-width: 575.98px) {
      #logins-modal .modal-dialog-scrollable .modal-content {
        max-height: calc(100dvh - 1rem);
      }
    }

    /* Reduzierte Bewegung respektieren */
    @media (prefers-reduced-motion: reduce) {
      #view-logins .spinner-grow,
      #view-logins .spinner-border {
        animation-duration: 0.01ms !important;
        animation-iteration-count: 1 !important;
      }
    }

    /* Container Query: iPad / schmale Container (Desktop >= 1200 px bleibt unverändert) */
    @container logins-workspace (inline-size < 840px) {
      #view-logins .logins-header-bar > :not(button, input, select, a, label) {
        min-width: 0;
      }
      #view-logins #logins-tabs-nav {
        flex-wrap: nowrap;
        overflow-x: auto;
        scroll-snap-type: inline proximity;
        scrollbar-width: none;
        gap: 0.25rem;
        padding-inline-end: 1.25rem;
        -webkit-mask-image: linear-gradient(to right, #000 0%, #000 calc(100% - 16px), transparent 100%);
        mask-image: linear-gradient(to right, #000 0%, #000 calc(100% - 16px), transparent 100%);
      }
      #view-logins #logins-tabs-nav::-webkit-scrollbar {
        display: none;
      }
      #view-logins #logins-tabs-nav .nav-item {
        flex: 0 0 auto;
        scroll-snap-align: start;
      }
      #view-logins #logins-tabs-nav .nav-link {
        white-space: nowrap;
      }
      #view-logins #logins-table-rbac .logins-rbac-sticky-th {
        position: sticky;
        left: 0;
        z-index: 4;
        background-color: #f8f9fa;
        width: 175px;
        min-width: 175px;
        max-width: 175px;
        box-shadow: 2px 0 6px -3px rgba(0, 0, 0, 0.14);
      }
      #view-logins #logins-table-rbac .logins-rbac-sticky-td {
        position: sticky;
        left: 0;
        z-index: 2;
        background-color: #ffffff;
        width: 175px;
        min-width: 175px;
        max-width: 175px;
        box-shadow: 2px 0 6px -3px rgba(0, 0, 0, 0.14);
      }
    }

    @container logins-workspace (inline-size < 575.98px) {
      #view-logins #logins-table-rbac .logins-rbac-sticky-th,
      #view-logins #logins-table-rbac .logins-rbac-sticky-td {
        width: 135px;
        min-width: 135px;
        max-width: 135px;
      }
    }

    /* Touch-Standard (44×44 px) & iOS-Auto-Zoom-Schutz (max(16px, 1rem)) */
    @media (pointer: coarse) {
      #view-logins input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"]),
      #view-logins select,
      #view-logins textarea,
      #view-logins .form-control,
      #view-logins .form-select,
      #logins-modal input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"]),
      #logins-modal select,
      #logins-modal textarea,
      #logins-modal .form-control,
      #logins-modal .form-select {
        font-size: max(16px, 1rem) !important;
      }
      #view-logins button,
      #view-logins .logins-action-btn,
      #view-logins #logins-tabs-nav .nav-link,
      #view-logins input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"]),
      #view-logins select,
      #logins-modal button,
      #logins-modal input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"]),
      #logins-modal select {
        min-height: 44px;
      }
      #view-logins .logins-action-icon-btn,
      #logins-modal #lf-pw-toggle-btn {
        min-width: 44px;
        min-height: 44px;
      }
      #view-logins .logins-rbac-switch-wrap {
        min-width: 44px;
        min-height: 44px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
      }
    }
  `;
  document.head.appendChild(style);
}

function loginsMakeSortableTh(tab, key, label, colId) {
  const isSorted = LoginsState.sortKey[tab] === key;
  const ariaSort = isSorted ? ` aria-sort="${LoginsState.sortDir[tab] === 1 ? 'ascending' : 'descending'}"` : '';
  return `<th scope="col" data-col-id="${colId || key}" tabindex="0"${ariaSort} style="cursor:pointer;white-space:nowrap;user-select:none;" onclick="loginsSort('${key}')" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();loginsSort('${key}');}">${label}${loginsSortIcon(key)}</th>`;
}

function renderLoginsShell() {
  const container = document.getElementById('view-logins');
  if (!container) return;

  ensureLoginsStylesOnce();

  container.innerHTML = `
    <div class="logins-workspace">
    <!-- Header -->
    <div class="logins-header-bar d-flex justify-content-between align-items-center mb-3 flex-wrap gap-2">
      <div>
        <h2 class="mb-0 fw-bold text-primary"><i class="fas fa-user-lock me-2" aria-hidden="true"></i>Login- &amp; Zugangsverwaltung</h2>
        <small class="text-muted">Benutzerkonten, Rollenrechte &amp; Live-Sitzungen</small>
      </div>
      <div class="d-flex gap-2 flex-wrap align-items-center">
        <button type="button" class="btn btn-sm btn-outline-primary shadow-xs rounded-2 d-inline-flex align-items-center" onclick="fetchLoginsData()" id="btn-logins-reload" title="Aktuelle Daten neu laden">
          <i class="fas fa-sync-alt me-1.5" aria-hidden="true"></i> Aktualisieren
        </button>
      </div>
    </div>

    <!-- Tabs -->
    <ul class="nav nav-tabs mb-0 border-bottom-0" id="logins-tabs-nav" role="tablist" aria-label="Bereiche der Login- und Zugangsverwaltung">
      <li class="nav-item" role="presentation">
        <button type="button" class="nav-link active fw-medium" id="tab-btn-login_daten" role="tab" aria-selected="true"
                onclick="loginsSetTab('login_daten')">
          <i class="fas fa-user-shield me-1.5 text-primary" aria-hidden="true"></i>Vorstand &amp; Admins <span class="badge bg-primary ms-1.5 rounded-pill" id="logins-badge-login_daten">0</span>
        </button>
      </li>
      <li class="nav-item" role="presentation">
        <button type="button" class="nav-link fw-medium" id="tab-btn-app_login" role="tab" aria-selected="false"
                onclick="loginsSetTab('app_login')">
          <i class="fas fa-users me-1.5 text-info-emphasis" aria-hidden="true"></i>Vereinsmitglieder (App-Zugang) <span class="badge bg-secondary ms-1.5 rounded-pill" id="logins-badge-app_login">0</span>
        </button>
      </li>
      <li class="nav-item" role="presentation">
        <button type="button" class="nav-link fw-medium" id="tab-btn-login_sessions" role="tab" aria-selected="false"
                onclick="loginsSetTab('login_sessions')">
          <i class="fas fa-tower-broadcast me-1.5 text-success" aria-hidden="true"></i>Aktive Sitzungen &amp; Audit <span class="badge bg-secondary ms-1.5 rounded-pill" id="logins-badge-login_sessions">0</span>
        </button>
      </li>
      <li class="nav-item" role="presentation">
        <button type="button" class="nav-link fw-medium" id="tab-btn-role_permissions" role="tab" aria-selected="false"
                onclick="loginsSetTab('role_permissions')">
          <i class="fas fa-th me-1.5 text-warning-emphasis" aria-hidden="true"></i>Rollen &amp; Berechtigungen <span class="badge bg-secondary ms-1.5 rounded-pill" id="logins-badge-role_permissions">0</span>
        </button>
      </li>
    </ul>

    <!-- Toolbar: Search & Actions -->
    <div class="card border p-2 mb-3 shadow-xs rounded-bottom rounded-0" style="border-top: 1px solid #dee2e6 !important;">
      <div class="d-flex gap-2 align-items-center flex-wrap">
        <div class="flex-grow-1 position-relative logins-search-wrap">
          <i class="fas fa-search position-absolute" aria-hidden="true" style="left:12px;top:50%;transform:translateY(-50%);color:#6c757d;"></i>
          <input type="text" class="form-control form-control-sm ps-4 rounded-2" id="logins-search"
                 aria-label="Suchen nach Name, Benutzer, E-Mail oder Rolle"
                 placeholder="Suchen nach Name, Benutzer, E-Mail oder Rolle..." oninput="window.portalRunDebounced ? portalRunDebounced('logins-search', loginsRenderTable, 140, true, this.value) : loginsRenderTable()">
        </div>
        <div id="logins-col-toggle-container"></div>
        <button type="button" class="btn btn-sm btn-primary write-protected rounded-2 shadow-xs d-inline-flex align-items-center" id="btn-logins-add" onclick="loginsOpenAdd()">
          <i class="fas fa-plus me-1.5" aria-hidden="true"></i> Neu
        </button>
      </div>
    </div>

    <!-- Table container -->
    <div id="logins-table-wrapper">
      <div class="text-center text-muted py-5" role="status" aria-live="polite">
        <div class="spinner-border spinner-border-sm me-2 text-primary" aria-hidden="true"></div> Lade Daten aus Supabase...
      </div>
    </div>

    <!-- Modal (Globaler Standard UIModalKit) -->
    <div class="modal fade" id="logins-modal" tabindex="-1" aria-labelledby="logins-modal-title" aria-hidden="true">
      <div class="modal-dialog modal-lg modal-dialog-centered modal-dialog-scrollable">
        <div class="modal-content shadow-lg border-0 rounded-3 overflow-hidden">
          <div class="modal-header bg-primary text-white py-2.5 px-3">
            <h5 class="modal-title fw-bold" id="logins-modal-title">Eintrag</h5>
            <button type="button" class="btn-close btn-close-white" data-bs-dismiss="modal" aria-label="Schliessen"></button>
          </div>
          <div class="modal-body p-3 p-md-4" id="logins-modal-body" style="background-color: #f8fafc;"></div>
          <div class="modal-footer bg-white py-2 px-3 border-top d-flex justify-content-between align-items-center flex-wrap gap-2">
            <div>
              <button type="button" class="btn btn-sm btn-outline-danger d-none rounded-2" id="logins-btn-delete" onclick="loginsConfirmDelete()">
                <i class="fas fa-trash me-1" aria-hidden="true"></i> Löschen
              </button>
            </div>
            <div class="d-flex gap-2 flex-wrap">
              <button type="button" class="btn btn-sm btn-secondary px-3 rounded-2" data-bs-dismiss="modal">Abbrechen</button>
              <button type="button" class="btn btn-sm btn-primary px-3 rounded-2 fw-semibold" id="logins-btn-save" onclick="loginsSave()">
                <i class="fas fa-save me-1.5" aria-hidden="true"></i> Speichern
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
    </div>
  `;

  if (typeof bindLoginsTabKeyboard === 'function') {
    bindLoginsTabKeyboard();
  }
}

function loginsUpdateBadges() {
  const b1 = document.getElementById('logins-badge-login_daten');
  const b2 = document.getElementById('logins-badge-app_login');
  const b3 = document.getElementById('logins-badge-login_sessions');
  const b4 = document.getElementById('logins-badge-role_permissions');
  if (b1) b1.textContent = LoginsState.login_daten.length;
  if (b2) b2.textContent = LoginsState.app_login.length;
  if (b3) b3.textContent = LoginsState.login_sessions.length;
  if (b4) b4.textContent = LoginsState.role_permissions.length;
}

function loginsRenderTable() {
  const wrapper = document.getElementById('logins-table-wrapper');
  if (!wrapper || !LoginsState.loaded) return;

  const tab      = LoginsState.activeTab;
  const search   = (document.getElementById('logins-search')?.value || '').toLowerCase();
  const sortKey  = LoginsState.sortKey[tab];
  const sortDir  = LoginsState.sortDir[tab];
  const canWrite = typeof hasWriteAccess === 'function' ? hasWriteAccess('logins') : true;

  // Show/Hide Add button (nur für Vorstand & Admins)
  const addBtn = document.getElementById('btn-logins-add');
  if (addBtn) {
    if (tab !== 'login_daten') {
      addBtn.classList.add('d-none');
    } else {
      if (canWrite) addBtn.classList.remove('d-none');
    }
  }

  // 4. Tab: Rollen & Berechtigungs-Grid
  if (tab === 'role_permissions') {
    const toggleContainer = document.getElementById('logins-col-toggle-container');
    if (toggleContainer) toggleContainer.innerHTML = '';
    wrapper.innerHTML = renderRolePermissionsGrid(canWrite);
    return;
  }

  // Daten
  let rows = [...LoginsState[tab]];

  // Filtern
  if (search) {
    rows = rows.filter(r =>
      Object.values(r).some(v => String(v).toLowerCase().includes(search))
    );
  }

  // Sortieren
  rows.sort((a, b) => {
    let av = a[sortKey];
    let bv = b[sortKey];

    if (sortKey === 'loginTime' || sortKey === 'lastActive') {
      const ad = parseGermanDate(String(av));
      const bd = parseGermanDate(String(bv));
      return (ad.getTime() - bd.getTime()) * sortDir;
    } else if (sortKey === 'durationSec' || sortKey === 'durationMin') {
      return (Number(av || 0) - Number(bv || 0)) * sortDir;
    }

    const avStr = String(av || '').toLowerCase();
    const bvStr = String(bv || '').toLowerCase();
    return avStr < bvStr ? -sortDir : avStr > bvStr ? sortDir : 0;
  });

  if (rows.length === 0) {
    wrapper.innerHTML = `
      <div class="card p-4 text-center text-muted shadow-xs border rounded-3 bg-white">
        <i class="fas fa-search fa-2x mb-2 text-secondary opacity-50"></i>
        <h6>Keine Einträge gefunden</h6>
        <small>Passe die Suchkriterien an oder erfasse einen neuen Eintrag.</small>
      </div>`;
    return;
  }

  if (tab === 'login_daten') {
    wrapper.innerHTML = renderLoginDatenTable(rows, canWrite);
  } else if (tab === 'app_login') {
    wrapper.innerHTML = renderAppLoginTable(rows, canWrite);
  } else {
    wrapper.innerHTML = renderLoginSessionsTable(rows);
  }

  // TableKit initialisieren
  initTableKitForLogins(tab);
}

function initTableKitForLogins(tab) {
  if (typeof window.TableKit === 'undefined') return;

  const tableSelector = tab === 'login_daten' ? '#logins-table-admin'
    : tab === 'app_login' ? '#logins-table-members'
    : tab === 'login_sessions' ? '#logins-table-sessions' : null;

  if (!tableSelector) return;
  const tableEl = document.querySelector(tableSelector);
  if (!tableEl) return;

  if (typeof window.TableKit.initTable === 'function') {
    window.TableKit.initTable(tableSelector, {
      id: tab,
      storageKeyWidths: `tk_widths_${tab}`,
      storageKeyOrder: `tk_order_${tab}`,
      storageKeyCols: `tk_cols_${tab}`,
      resizable: true,
      reorderable: {
        lockedColumns: ['actions']
      },
      sortable: {
        onSort: (colId, dir) => {
          if (LoginsState.sortKey[tab] === colId) {
            LoginsState.sortDir[tab] = dir === 'desc' ? -1 : 1;
          }
        }
      },
      columnToggle: '#logins-col-toggle-container'
    });
  }
}

function renderRolePermissionsGrid(canWrite) {
  const search = (document.getElementById('logins-search')?.value || '').toLowerCase().trim();
  const perms = LoginsState.role_permissions || [];

  // Lookup-Set: role + '::' + permission
  const activeSet = new Set(perms.map(p => `${p.role}::${p.permission}`));

  let filteredModules = RBAC_MODULES.map(m => {
    const matchedPerms = m.permissions.filter(p => {
      if (!search) return true;
      return (
        m.module.toLowerCase().includes(search) ||
        p.key.toLowerCase().includes(search) ||
        p.label.toLowerCase().includes(search) ||
        (p.desc && p.desc.toLowerCase().includes(search))
      );
    });
    return { ...m, permissions: matchedPerms };
  }).filter(m => m.permissions.length > 0);

  if (filteredModules.length === 0) {
    return `<div class="alert alert-secondary text-center py-4 rounded-3 shadow-xs">Keine Berechtigungen zu diesem Suchbegriff gefunden.</div>`;
  }

  // Header Spalten für Rollen
  const roleHeadersHtml = RBAC_ROLES.map(r => `
    <th scope="col" class="text-center" style="width: 105px; font-size: 0.78rem;">
      <span class="badge ${r.badge} py-1 px-2 rounded-pill d-inline-block text-truncate" style="max-width: 95px;" title="${escapeHtml(r.label)}">
        ${escapeHtml(r.label)}
      </span>
    </th>
  `).join('');

  let tableBodyHtml = '';

  filteredModules.forEach(mod => {
    // Gruppen-Header Zeile
    tableBodyHtml += `
      <tr class="table-light">
        <td colspan="${2 + RBAC_ROLES.length}" class="py-2 px-3 fw-bold text-primary">
          <i class="fas ${mod.icon} me-2 text-primary" aria-hidden="true"></i>${escapeHtml(mod.module)}
          <span class="badge bg-light text-muted border ms-2 logins-tabular" style="font-size: 0.7rem;">${mod.permissions.length} Aktionen</span>
        </td>
      </tr>
    `;

    mod.permissions.forEach(p => {
      const cellsHtml = RBAC_ROLES.map(r => {
        // Admin ist Wildcard: immer voll aktiv und geschützt
        if (r.key === 'admin') {
          return `
            <td class="text-center bg-danger-subtle bg-opacity-25" style="vertical-align: middle;">
              <span class="badge bg-danger text-white rounded-pill px-2 py-0.5" style="font-size: 0.68rem;" title="System-Administrator besitzt Wildcard-Vollzugriff">
                <i class="fas fa-check me-0.5" aria-hidden="true"></i> Aktiv
              </span>
            </td>
          `;
        }

        const isChecked = activeSet.has(`${r.key}::${p.key}`);
        const disabledAttr = canWrite ? '' : 'disabled';
        const switchAriaLabel = `${r.label}: ${mod.module} – ${p.label} (${p.key})`;

        return `
          <td class="text-center" style="vertical-align: middle;">
            <div class="form-check form-switch d-inline-block m-0 p-0 logins-rbac-switch-wrap" style="min-height: auto;">
              <input class="form-check-input" type="checkbox" role="switch"
                     aria-label="${escapeHtml(switchAriaLabel)}"
                     style="cursor: ${canWrite ? 'pointer' : 'not-allowed'};"
                     ${isChecked ? 'checked' : ''}
                     ${disabledAttr}
                     onchange="toggleRolePermission('${escapeHtml(escapeJs(r.key))}', '${escapeHtml(escapeJs(p.key))}', this.checked, '${escapeHtml(escapeJs(p.desc || p.label))}')"
                     title="${escapeHtml(r.label)}: ${escapeHtml(p.key)}">
            </div>
          </td>
        `;
      }).join('');

      tableBodyHtml += `
        <tr>
          <td class="logins-rbac-sticky-td" style="vertical-align: middle; min-width: 220px;">
            <div class="fw-bold text-dark" style="font-size: 0.88rem;">${escapeHtml(p.label)}</div>
            <code class="text-muted" style="font-size: 0.72rem;">${escapeHtml(p.key)}</code>
          </td>
          <td class="text-muted small" style="vertical-align: middle; min-width: 200px; font-size: 0.8rem;">
            ${escapeHtml(p.desc || '—')}
          </td>
          ${cellsHtml}
        </tr>
      `;
    });
  });

  return `
    <div class="alert alert-info py-2.5 px-3 small mb-3 border-0 shadow-xs d-flex align-items-center justify-content-between flex-wrap gap-2 rounded-3" style="background-color: #f0f7ff; color: #0b4375;">
      <div>
        <i class="fas fa-shield-halved me-2 text-primary" aria-hidden="true"></i>
        <strong>Entkoppeltes RBAC-Berechtigungsmodell:</strong> Diese Matrix definiert die granularen Berechtigungen (<code>public.role_permissions</code>). Jede Änderung wird direkt in PostgreSQL persistiert und steuert Row Level Security (RLS) sowie Frontend-Schreibrechte.
      </div>
      <div>
        <span class="badge bg-primary rounded-pill px-2.5 py-1 logins-tabular">
          <i class="fas fa-key me-1" aria-hidden="true"></i> ${perms.length} Aktive Rollenzuweisungen
        </span>
      </div>
    </div>

    <div class="card shadow-xs border rounded-3 overflow-hidden">
      <div class="table-responsive logins-table-scroll" tabindex="0" role="region" aria-label="RBAC-Berechtigungsmatrix">
        <table class="table table-hover align-middle mb-0 exclude-responsive" id="logins-table-rbac" style="min-width: 1050px;">
          <thead class="table-light text-secondary border-bottom" style="font-size: 0.8rem; text-transform: uppercase; letter-spacing: 0.5px;">
            <tr>
              <th scope="col" class="logins-rbac-sticky-th" style="min-width: 220px;">Modul &amp; Granulare Aktion</th>
              <th scope="col" style="min-width: 200px;">Beschreibung / Wirkung</th>
              ${roleHeadersHtml}
            </tr>
          </thead>
          <tbody>
            ${tableBodyHtml}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

function renderLoginDatenTable(rows, canWrite) {
  const th = (key, label, colId) => loginsMakeSortableTh('login_daten', key, label, colId);

  const editBtn = canWrite
    ? (r) => {
        const safeJson = JSON.stringify(r)
          .replace(/&/g, '&amp;')
          .replace(/'/g, '&#39;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;');
        return `<button type="button" class="btn btn-sm btn-outline-primary py-0 px-2 rounded-2 logins-action-btn logins-action-icon-btn" title="Bearbeiten" aria-label="Admin ${escapeHtml(r.username)} bearbeiten" onclick='loginsOpenEdit(${safeJson})'>
                <i class="fas fa-pencil-alt" aria-hidden="true"></i>
              </button>`;
      }
    : () => '';

  const rows_html = rows.map(r => `
    <tr>
      <td data-col-id="username" class="tk-col-username">
        <div class="d-flex align-items-center gap-2">
          <div class="rounded-circle bg-primary-subtle text-primary fw-bold d-flex align-items-center justify-content-center" aria-hidden="true" style="width:28px;height:28px;font-size:0.75rem;">
            ${escapeHtml((r.username || '?').substring(0, 2).toUpperCase())}
          </div>
          <code class="text-primary fw-bold">${escapeHtml(r.username)}</code>
        </div>
      </td>
      <td data-col-id="personnumber" class="tk-col-personnumber">
        ${r.personnumber ? `<span class="badge bg-light text-dark border font-monospace">${escapeHtml(r.personnumber)}</span>` : '<span class="text-muted">–</span>'}
      </td>
      <td data-col-id="rolle" class="tk-col-rolle">
        ${(String(r.rolle || 'vorstand')).split(',').map(ro => `<span class="badge ${roleBadgeColor(ro.trim())} rounded-pill me-1">${escapeHtml(ro.trim())}</span>`).join('')}
      </td>
      <td data-col-id="anzeigename" class="tk-col-anzeigename fw-medium">${escapeHtml(r.anzeigename)}</td>
      <td data-col-id="mailadresse" class="tk-col-mailadresse text-muted small">${escapeHtml(r.mailadresse || r.mailanzeige || '—')}</td>
      <td data-col-id="auth_status" class="tk-col-auth_status text-center">
        ${r.passwort_hash 
          ? '<span class="badge bg-success-subtle text-success border border-success-subtle py-1 px-2 rounded-pill"><i class="fas fa-shield-alt me-1" aria-hidden="true"></i>Supabase Auth</span>' 
          : `<div class="d-inline-flex align-items-center gap-1 flex-wrap justify-content-center">
               <span class="badge bg-warning-subtle text-warning-emphasis border border-warning-subtle py-1 px-2 rounded-pill"><i class="fas fa-clock me-1" aria-hidden="true"></i>Ausstehend</span>
               ${canWrite && (r.mailadresse || r.mailanzeige) ? `<button type="button" class="btn btn-xs btn-outline-primary py-0 px-2 rounded-pill shadow-xs logins-action-btn" style="font-size:0.72rem;" title="Aktivierungs- / Reset-Mail senden" aria-label="Einladen – ${escapeHtml(r.username)}" onclick="loginsSendInvite('${escapeHtml(escapeJs(r.mailadresse || r.mailanzeige))}', '${escapeHtml(escapeJs(r.username))}')"><i class="fas fa-paper-plane me-1" aria-hidden="true"></i>Einladen</button>` : ''}
             </div>`}
      </td>
      <td class="text-end" style="white-space: nowrap;">${editBtn(r)}</td>
    </tr>`).join('');

  return `
    <div class="card shadow-xs border rounded-3 overflow-hidden">
      <div class="table-responsive logins-table-scroll" tabindex="0" role="region" aria-label="Vorstand und Administratoren">
        <table class="table table-hover align-middle mb-0 exclude-responsive" id="logins-table-admin" style="min-width:850px">
          <thead class="table-light text-secondary border-bottom" style="font-size: 0.8rem; text-transform: uppercase; letter-spacing: 0.5px;">
            <tr>
              ${th('username','Kürzel (intern)','username')}
              ${th('personnumber','PersonNr','personnumber')}
              ${th('rolle','Rollen','rolle')}
              ${th('anzeigename','Anzeigename','anzeigename')}
              ${th('mailadresse','E-Mail (Login)','mailadresse')}
              <th scope="col" data-col-id="auth_status" class="text-center">Auth-Status</th>
              <th scope="col" data-col-id="actions" style="width: 50px;"><span class="visually-hidden">Aktionen</span></th>
            </tr>
          </thead>
          <tbody>${rows_html}</tbody>
        </table>
      </div>
    </div>`;
}

function renderAppLoginTable(rows, canWrite) {
  const th = (key, label, colId) => loginsMakeSortableTh('app_login', key, label, colId);

  const rows_html = rows.map(r => {
    const hasEmail = Boolean(r.email && String(r.email).trim());
    const isActiveAuth = Boolean(r.passwort_hash);
    const fullName = `${r.firstname || ''} ${r.lastname || ''}`.trim();
    let statusHtml = '';
    if (!hasEmail) {
      statusHtml = '<span class="badge bg-danger-subtle text-danger border border-danger-subtle rounded-pill py-1 px-2"><i class="fas fa-envelope-open me-1" aria-hidden="true"></i>Keine E-Mail</span>';
    } else if (isActiveAuth) {
      statusHtml = '<span class="badge bg-success-subtle text-success border border-success-subtle rounded-pill py-1 px-2"><i class="fas fa-shield-check me-1" aria-hidden="true"></i>Konto aktiv</span>';
    } else {
      statusHtml = '<span class="badge bg-warning-subtle text-warning-emphasis border border-warning-subtle rounded-pill py-1 px-2"><i class="fas fa-clock me-1" aria-hidden="true"></i>Noch nicht aktiviert</span>';
    }

    const actionHtml = (canWrite && hasEmail)
      ? `<button type="button" class="btn btn-xs btn-outline-primary py-0 px-2 rounded-pill shadow-xs logins-action-btn" style="font-size:0.74rem;" title="Bestätigungscode zum Festlegen/Zurücksetzen des Passworts senden" aria-label="Zugangs-Mail – ${escapeHtml(fullName || r.email)}" onclick="loginsSendMemberAccessMail('${escapeHtml(escapeJs(r.email))}', '${escapeHtml(escapeJs(fullName))}')"><i class="fas fa-paper-plane me-1" aria-hidden="true"></i>Zugangs-Mail</button>`
      : '';

    return `
    <tr>
      <td data-col-id="personnumber" class="tk-col-personnumber"><span class="badge bg-light text-muted border font-monospace">${escapeHtml(r.personnumber)}</span></td>
      <td data-col-id="firstname" class="tk-col-firstname fw-medium">${escapeHtml(r.firstname)}</td>
      <td data-col-id="lastname" class="tk-col-lastname fw-medium">${escapeHtml(r.lastname)}</td>
      <td data-col-id="email" class="tk-col-email text-muted small">${escapeHtml(r.email || '—')}</td>
      <td data-col-id="status" class="tk-col-status text-center">${statusHtml}</td>
      <td class="text-end" style="white-space: nowrap;">${actionHtml}</td>
    </tr>`;
  }).join('');

  return `
    <div class="alert alert-info py-2 px-3 small mb-3 border-0 shadow-xs rounded-3" style="background-color: #f0f7ff; color: #0b4375;">
      <i class="fas fa-info-circle me-1.5 text-primary" aria-hidden="true"></i>
      Mitglieder melden sich in der App und auf der Website ausschliesslich mit ihrer <strong>E-Mail-Adresse</strong> und einem eigenen <strong>Passwort (mind. 8 Zeichen)</strong> an. Fehlt eine E-Mail-Adresse, trage sie bitte im Mitglieder-Modul nach.
    </div>
    <div class="card shadow-xs border rounded-3 overflow-hidden">
      <div class="table-responsive logins-table-scroll" tabindex="0" role="region" aria-label="Vereinsmitglieder App-Zugang">
        <table class="table table-hover align-middle mb-0 exclude-responsive" id="logins-table-members" style="min-width:700px">
          <thead class="table-light text-secondary border-bottom" style="font-size: 0.8rem; text-transform: uppercase; letter-spacing: 0.5px;">
            <tr>
              ${th('personnumber','PersonNr (SSV)','personnumber')}
              ${th('firstname','Vorname','firstname')}
              ${th('lastname','Nachname','lastname')}
              ${th('email','E-Mail (Login)','email')}
              <th scope="col" data-col-id="status" class="text-center">Zugangs-Status</th>
              <th scope="col" data-col-id="actions" style="width: 130px;" class="text-end">Aktion</th>
            </tr>
          </thead>
          <tbody>${rows_html}</tbody>
        </table>
      </div>
    </div>`;
}

function renderLoginSessionsTable(rows) {
  const th = (key, label, colId) => loginsMakeSortableTh('login_sessions', key, label, colId);

  // Statistik-Berechnungen
  const now = Date.now();
  const activeUserSet = new Set();
  let totalDurationSec = 0;
  let durationCount = 0;

  rows.forEach(r => {
    const lat = parseGermanDate(r.lastActive).getTime();
    if (now - lat < 300000 || r.isOnline) {
      activeUserSet.add(r.username);
    }
    const dSec = parseInt(r.durationSec || '0');
    if (dSec > 0) {
      totalDurationSec += dSec;
      durationCount++;
    }
  });

  const activeUsersCount = activeUserSet.size;
  const avgDurationSec = durationCount > 0 ? Math.round(totalDurationSec / durationCount) : 0;
  const friendlyAvgDur = formatDuration(avgDurationSec);

  const rows_html = rows.map(r => {
    const formattedDur = formatDuration(r.durationSec);
    const friendlyUA = simplifyUserAgent(r.userAgent);
    const deviceIcon = getDeviceIcon(r.userAgent);
    const lat = parseGermanDate(r.lastActive).getTime();
    const isOnlineNow = (now - lat < 300000) || r.isOnline;

    const statusBadge = isOnlineNow
      ? '<span class="badge bg-success-subtle text-success border border-success-subtle rounded-pill px-2 py-1"><span class="spinner-grow spinner-grow-sm text-success me-1 align-middle" style="width:6px;height:6px;" aria-hidden="true"></span>Online</span>'
      : '<span class="badge bg-light text-muted border rounded-pill px-2 py-1">Beendet</span>';

    return `
    <tr>
      <td data-col-id="username" class="tk-col-username">
        <div class="d-flex align-items-center gap-2">
          <code class="text-primary fw-bold">${escapeHtml(r.username)}</code>
        </div>
      </td>
      <td data-col-id="status" class="tk-col-status">${statusBadge}</td>
      <td data-col-id="loginTime" class="tk-col-loginTime small text-muted">${escapeHtml(r.loginTime)}</td>
      <td data-col-id="lastActive" class="tk-col-lastActive small text-dark">${escapeHtml(r.lastActive)}</td>
      <td data-col-id="durationSec" class="tk-col-durationSec fw-medium font-monospace small">${escapeHtml(formattedDur)}</td>
      <td data-col-id="ip" class="tk-col-ip small"><span class="badge bg-light text-dark border font-monospace">${escapeHtml(r.ip)}</span></td>
      <td data-col-id="userAgent" class="tk-col-userAgent small text-muted" title="${escapeHtml(r.userAgent)}">
        <i class="fas ${deviceIcon} me-1 text-secondary" aria-hidden="true"></i> ${escapeHtml(friendlyUA)}
      </td>
    </tr>`;
  }).join('');

  return `
    <div class="card p-3 shadow-xs mb-3 border bg-white rounded-3">
      <div class="row g-3">
        <div class="col-md-4">
          <div class="p-3 border rounded-3 text-center" style="background-color: #f8fafc;">
            <div class="text-muted mb-1 small text-uppercase fw-bold"><i class="fas fa-sign-in-alt me-1 text-primary" aria-hidden="true"></i> Sitzungen gesamt</div>
            <div class="h3 mb-0 text-primary fw-bold logins-tabular">${rows.length}</div>
          </div>
        </div>
        <div class="col-md-4">
          <div class="p-3 border rounded-3 text-center" style="background-color: #f0fdf4;">
            <div class="text-muted mb-1 small text-uppercase fw-bold"><i class="fas fa-users me-1 text-success" aria-hidden="true"></i> Aktive Vorstände online</div>
            <div class="h3 mb-0 text-success fw-bold d-flex align-items-center justify-content-center gap-2 logins-tabular">
              ${activeUsersCount > 0 ? '<span class="spinner-grow spinner-grow-sm text-success" style="width:10px;height:10px;" aria-hidden="true"></span>' : ''}
              ${activeUsersCount}
            </div>
          </div>
        </div>
        <div class="col-md-4">
          <div class="p-3 border rounded-3 text-center" style="background-color: #fef8ec;">
            <div class="text-muted mb-1 small text-uppercase fw-bold"><i class="fas fa-hourglass-half me-1 text-warning-emphasis" aria-hidden="true"></i> Durchschnitts-Dauer</div>
            <div class="h3 mb-0 text-dark fw-bold logins-tabular" style="font-size: 1.5rem;">${friendlyAvgDur}</div>
          </div>
        </div>
      </div>
    </div>

    <div class="card shadow-xs border rounded-3 overflow-hidden">
      <div class="table-responsive logins-table-scroll" tabindex="0" role="region" aria-label="Aktive Sitzungen und Auditlog">
        <table class="table table-hover align-middle mb-0 exclude-responsive" id="logins-table-sessions" style="min-width:800px">
          <thead class="table-light text-secondary border-bottom" style="font-size: 0.8rem; text-transform: uppercase; letter-spacing: 0.5px;">
            <tr>
              ${th('username','Benutzer','username')}
              <th scope="col" data-col-id="status" style="width: 100px;">Status</th>
              ${th('loginTime','Login-Zeit','loginTime')}
              ${th('lastActive','Letzte Aktivität','lastActive')}
              ${th('durationSec','Dauer','durationSec')}
              ${th('ip','IP-Adresse','ip')}
              ${th('userAgent','Gerät / Browser','userAgent')}
            </tr>
          </thead>
          <tbody>${rows_html}</tbody>
        </table>
      </div>
    </div>`;
}

// =========================================================
//  MODAL FORMULARE (Globaler Standard)
// =========================================================

function renderRoleChips(currentRolesStr) {
  const activeRoles = String(currentRolesStr || 'vorstand').split(',').map(r => r.trim().toLowerCase()).filter(Boolean);
  const ROLES = [
    { key: 'admin', label: 'Admin', color: 'danger' },
    { key: 'vorstand', label: 'Vorstand', color: 'primary' },
    { key: 'kassier', label: 'Kassier', color: 'success' },
    { key: 'aktuar', label: 'Aktuar', color: 'info' },
    { key: 'schuetzenmeister', label: 'Schützenmeister', color: 'warning' },
    { key: 'jungschuetzenleiter', label: 'Jungschützenleiter', color: 'dark' },
    { key: 'vermieter', label: 'Vermieter', color: 'secondary' }
  ];

  return ROLES.map(r => {
    const isAct = activeRoles.includes(r.key);
    const textColor = (r.color === 'warning' || r.color === 'info') ? 'text-dark' : 'text-white';
    return `
      <button type="button" class="btn btn-sm rounded-pill px-3 py-1 ${isAct ? `btn-${r.color} ${textColor}` : `btn-outline-${r.color}`} shadow-xs fw-medium"
              aria-pressed="${isAct ? 'true' : 'false'}"
              onclick="loginsToggleRoleChip('${r.key}')" id="role-chip-${r.key}">
        <i class="fas ${isAct ? 'fa-check' : 'fa-plus'} me-1" aria-hidden="true" style="font-size: 0.75rem;"></i>${r.label}
      </button>
    `;
  }).join('');
}

function loginDatenForm(r) {
  const v = (field) => escapeHtml(r ? (r[field] || '') : '');
  const curPN = r ? String(r.personnumber || r.PersonNumber || '').trim() : '';
  const safeCurPN = escapeHtml(curPN);

  const members = [...(window._mglData || [])]
    .filter(m => {
      const isDeceased = m.Deceased == 1 || m.Deceased === true || m.Deceased === '1' || String(m.Deceased).toLowerCase() === 'true' || Boolean(m.Todesdatum) || String(m.Status || '').toLowerCase().includes('verstorben');
      const isExited = Boolean(m.Vereinsaustritt) || Boolean(m.ExitDate) || String(m.Status || '').toLowerCase().includes('ausgetreten') || String(m.Status || '').toLowerCase().includes('ehemalig');
      if (curPN && curPN === String(m.PersonNumber || '').trim()) return true;
      return !isDeceased && !isExited;
    })
    .sort((a, b) => {
      const na = `${a.LastName || ''} ${a.FirstName || ''}`.trim().toLowerCase();
      const nb = `${b.LastName || ''} ${b.FirstName || ''}`.trim().toLowerCase();
      return na.localeCompare(nb, 'de');
    });

  const memberOptions = members.map(m => {
    const pn = String(m.PersonNumber || '').trim();
    const isSel = curPN && curPN === pn;
    const fn = m.FirstName || '';
    const ln = m.LastName || '';
    return `<option value="${escapeHtml(pn)}" ${isSel ? 'selected' : ''}>${escapeHtml(ln)} ${escapeHtml(fn)} (${escapeHtml(pn)})</option>`;
  }).join('');

  const linkedMember = curPN ? members.find(m => String(m.PersonNumber || '').trim() === curPN) : null;
  const linkedMemberName = linkedMember ? `${linkedMember.LastName || ''} ${linkedMember.FirstName || ''}`.trim() : '';
  const safeLinkedMemberName = escapeHtml(linkedMemberName);

  return `
    <div class="container-fluid p-0">
      <!-- Sektion 1: Verknüpfung mit Vereinsmitglied -->
      <div class="card mb-3 border shadow-xs rounded-3 overflow-hidden bg-white">
        <div class="card-header bg-light py-2 px-3 border-bottom d-flex justify-content-between align-items-center flex-wrap gap-2">
          <span class="fw-bold text-primary small text-uppercase">
            <i class="fas fa-id-badge me-1.5" aria-hidden="true"></i>1. Vereinszugehörigkeit &amp; Stammdaten
          </span>
          <div id="lf-link-status-badge">
            ${curPN 
              ? `<span class="badge bg-success-subtle text-success border border-success-subtle rounded-pill px-2.5 py-1"><i class="fas fa-link me-1" aria-hidden="true"></i>Mitglied verknüpft</span>` 
              : `<span class="badge bg-secondary-subtle text-secondary border border-secondary-subtle rounded-pill px-2.5 py-1"><i class="fas fa-user-tie me-1" aria-hidden="true"></i>Externes Konto</span>`}
          </div>
        </div>
        <div class="card-body p-3">
          <div class="row g-2 align-items-end">
            <div class="col-md-8">
              <label for="lf-member-select" class="form-label fw-semibold small mb-1 text-dark">
                <i class="fas fa-users me-1 text-primary" aria-hidden="true"></i> Vereinsmitglied zuordnen / wechseln
              </label>
              <select class="form-select" id="lf-member-select" onchange="loginsOnMemberSelect(this.value)">
                <option value="">-- Kein Mitglied verknüpft (Externer Administrator) --</option>
                ${memberOptions}
              </select>
            </div>
            <div class="col-md-4">
              <button type="button" class="btn btn-outline-danger w-100 ${curPN ? '' : 'd-none'}" id="btn-lf-unlink" onclick="loginsUnlinkMember()">
                <i class="fas fa-unlink me-1" aria-hidden="true"></i> Verknüpfung aufheben
              </button>
            </div>
          </div>
          
          <input type="hidden" id="lf-personnumber" value="${safeCurPN}">
          <div class="mt-2.5 ${curPN ? '' : 'd-none'}" id="lf-pn-display-wrap">
            <div class="alert alert-success border-success-subtle py-2 px-3 mb-0 small d-flex justify-content-between align-items-center">
              <div>
                <i class="fas fa-circle-check text-success me-1.5" aria-hidden="true"></i>
                Verknüpfte SSV-PersonNumber: <strong id="lf-pn-display" class="font-monospace">${safeCurPN}</strong>
                <span id="lf-member-name-display" class="fw-semibold text-dark ms-1.5">${safeLinkedMemberName ? `(${safeLinkedMemberName})` : ''}</span>
              </div>
            </div>
          </div>
          <div class="form-text small text-muted mt-1.5">
            Wähle ein Vereinsmitglied: PersonNumber, Name und E-Mail-Adresse werden bei Neuanlage automatisch abgeglichen.
          </div>
        </div>
      </div>

      <!-- Sektion 2: Benutzerkonto & Profil -->
      <div class="card mb-3 border shadow-xs rounded-3 overflow-hidden bg-white">
        <div class="card-header bg-light py-2 px-3 border-bottom">
          <span class="fw-bold text-primary small text-uppercase">
            <i class="fas fa-user me-1.5" aria-hidden="true"></i>2. Benutzerkonto &amp; Profil
          </span>
        </div>
        <div class="card-body p-3">
          <div class="row g-3">
            <div class="col-md-6">
              <label for="lf-username" class="form-label fw-bold small">Internes Kürzel <span class="text-danger">*</span></label>
              <div class="input-group">
                <span class="input-group-text bg-light text-muted" aria-hidden="true"><i class="fas fa-tag"></i></span>
                <input type="text" class="form-control" id="lf-username" autocomplete="off" value="${v('username')}" placeholder="z.B. d.muster" required>
              </div>
              <div class="form-text small text-muted">Nur intern für Audit &amp; Protokolle (Login erfolgt über die E-Mail-Adresse).</div>
            </div>
            <div class="col-md-6">
              <label for="lf-anzeigename" class="form-label fw-bold small">Anzeigename <span class="text-danger">*</span></label>
              <input type="text" class="form-control" id="lf-anzeigename" autocomplete="name" value="${v('anzeigename')}" placeholder="z.B. Daniel Muster" required>
              <div class="form-text small text-muted">Vollständiger Name für Begrüssung &amp; Logs.</div>
            </div>
            <div class="col-12">
              <label for="lf-mailadresse" class="form-label fw-bold small">E-Mail-Adresse (Login &amp; Supabase Auth) <span class="text-danger">*</span></label>
              <div class="input-group">
                <span class="input-group-text bg-light text-muted" aria-hidden="true"><i class="fas fa-envelope"></i></span>
                <input type="email" class="form-control" id="lf-mailadresse" autocomplete="email" value="${escapeHtml(r ? (r.mailadresse || r.mailanzeige || '') : '')}" placeholder="name@email.ch" required>
              </div>
              <div class="form-text small text-muted">Einzige Anmelde-Adresse für Portal-Login &amp; Passwort-Reset.</div>
            </div>
          </div>
        </div>
      </div>

      <!-- Sektion 3: Rollen & Berechtigungen -->
      <div class="card mb-3 border shadow-xs rounded-3 overflow-hidden bg-white">
        <div class="card-header bg-light py-2 px-3 border-bottom">
          <span class="fw-bold text-primary small text-uppercase">
            <i class="fas fa-shield-halved me-1.5" aria-hidden="true"></i>3. Rollen &amp; Autorisierung
          </span>
        </div>
        <div class="card-body p-3">
          <div id="lf-roles-label" class="form-label fw-bold small mb-2">Zugeordnete Rollen (Mehrfachauswahl möglich):</div>
          <div class="d-flex flex-wrap gap-2" id="lf-roles-container" role="group" aria-labelledby="lf-roles-label">
            ${renderRoleChips(r ? (r.rolle || 'vorstand') : 'vorstand')}
          </div>
          <input type="hidden" id="lf-rolle-val" value="${escapeHtml(r ? (r.rolle || 'vorstand') : 'vorstand')}">
          <div class="form-text small text-muted mt-2">
            Klicke auf die Rollen, um sie zu aktivieren oder zu deaktivieren. Berechtigungen werden kumulativ vererbt.
          </div>
        </div>
      </div>

      <!-- Sektion 4: Passwort & Sicherheit -->
      <div class="card border shadow-xs rounded-3 overflow-hidden bg-white">
        <div class="card-header bg-light py-2 px-3 border-bottom d-flex justify-content-between align-items-center flex-wrap gap-2">
          <span class="fw-bold text-primary small text-uppercase">
            <i class="fas fa-key me-1.5" aria-hidden="true"></i>4. Passwort &amp; Sicherheit
          </span>
          ${r && r.passwort_hash 
            ? '<span class="badge bg-success-subtle text-success border border-success-subtle rounded-pill px-2 py-0.5"><i class="fas fa-shield-check me-1" aria-hidden="true"></i>Supabase Auth aktiv</span>' 
            : '<span class="badge bg-warning-subtle text-warning-emphasis border border-warning-subtle rounded-pill px-2 py-0.5"><i class="fas fa-clock me-1" aria-hidden="true"></i>Passwort ausstehend</span>'}
        </div>
        <div class="card-body p-3">
          <div class="row g-2 align-items-center">
            <div class="col-md-7">
              <label for="lf-passwort" class="visually-hidden">Passwort</label>
              <div class="input-group">
                <span class="input-group-text bg-light text-muted" aria-hidden="true"><i class="fas fa-lock"></i></span>
                <input type="password" class="form-control" id="lf-passwort" autocomplete="new-password" minlength="12" aria-describedby="lf-passwort-hint" value="" placeholder="${r ? 'Leer lassen = unverändert' : 'Mindestens 12 Zeichen eingeben'}">
                <button id="lf-pw-toggle-btn" class="btn btn-outline-secondary" type="button" aria-label="Passwort anzeigen" aria-pressed="false" onclick="loginsTogglePw('lf-passwort', this)">
                  <i class="fas fa-eye" aria-hidden="true"></i>
                </button>
              </div>
            </div>
            <div id="lf-passwort-hint" class="col-md-5 small text-muted">
              ${r ? 'Nur ausfüllen, wenn ein neues Passwort gesetzt werden soll (mind. 12 Zeichen).' : 'Initiales Passwort für diesen Zugang (mindestens 12 Zeichen).'}
            </div>
          </div>
        </div>
      </div>
    </div>`;
}
