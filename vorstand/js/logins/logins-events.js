// =========================================================
//  LOGINS - Events & Navigation (Globaler Standard)
// =========================================================

async function loadLoginsData(force = false) {
  if (typeof loadMitgliederData === 'function' && (!window._mglData || window._mglData.length === 0)) {
    loadMitgliederData(false).catch(() => {});
  }
  if (!force && LoginsState.loaded && document.getElementById('tab-btn-login_daten')) {
    console.log("⚡ loadLoginsData: Lade aus lokalem Cache...");
    return;
  }
  renderLoginsShell();
  await fetchLoginsData();
}

function refreshMemberSelectIfEmpty(currentPN) {
  const sel = document.getElementById('lf-member-select');
  if (!sel) return;
  if (!window._mglData || window._mglData.length === 0) {
    if (typeof loadMitgliederData === 'function') {
      loadMitgliederData(false).then(() => {
        const selNow = document.getElementById('lf-member-select');
        if (!selNow) return;
        const cur = String(currentPN || document.getElementById('lf-personnumber')?.value || '').trim();
        const members = [...(window._mglData || [])]
          .filter(m => {
            const isDeceased = m.Deceased == 1 || m.Deceased === true || m.Deceased === '1' || String(m.Deceased).toLowerCase() === 'true' || Boolean(m.Todesdatum) || String(m.Status || '').toLowerCase().includes('verstorben');
            const isExited = Boolean(m.Vereinsaustritt) || Boolean(m.ExitDate) || String(m.Status || '').toLowerCase().includes('ausgetreten') || String(m.Status || '').toLowerCase().includes('ehemalig');
            if (cur && cur === String(m.PersonNumber || '').trim()) return true;
            return !isDeceased && !isExited;
          })
          .sort((a, b) => {
            const na = `${a.LastName || ''} ${a.FirstName || ''}`.trim().toLowerCase();
            const nb = `${b.LastName || ''} ${b.FirstName || ''}`.trim().toLowerCase();
            return na.localeCompare(nb, 'de');
          });
        let opts = '<option value="">-- Kein Mitglied verknüpft (Externer Administrator) --</option>';
        opts += members.map(m => {
          const pn = String(m.PersonNumber || '').trim();
          const isSel = cur && cur === pn;
          return `<option value="${escapeHtml(pn)}" ${isSel ? 'selected' : ''}>${escapeHtml(m.LastName || '')} ${escapeHtml(m.FirstName || '')} (${escapeHtml(pn)})</option>`;
        }).join('');
        selNow.innerHTML = opts;

        if (cur) {
          const m = members.find(x => String(x.PersonNumber || '').trim() === cur);
          const nameDisplay = document.getElementById('lf-member-name-display');
          if (nameDisplay && m) {
            nameDisplay.textContent = `(${m.LastName || ''} ${m.FirstName || ''})`.trim();
          }
          const unlinkBtn = document.getElementById('btn-lf-unlink');
          if (unlinkBtn) unlinkBtn.classList.remove('d-none');
          const pnWrap = document.getElementById('lf-pn-display-wrap');
          if (pnWrap) pnWrap.classList.remove('d-none');
        }
      }).catch(e => console.warn("Mitglieder-Ladefehler für Login-Modal:", e));
    }
  }
}

function bindLoginsTabKeyboard() {
  const tablist = document.getElementById('logins-tabs-nav');
  if (!tablist || tablist.dataset.loginsKeysBound === '1') return;
  tablist.dataset.loginsKeysBound = '1';
  tablist.addEventListener('keydown', (e) => {
    const tabs = [...tablist.querySelectorAll('[role="tab"]')];
    if (!tabs.length) return;
    const idx = tabs.indexOf(e.target);
    if (idx === -1) return;
    let nextIdx = -1;
    if (e.key === 'ArrowRight') nextIdx = (idx + 1) % tabs.length;
    else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + tabs.length) % tabs.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = tabs.length - 1;
    if (nextIdx === -1) return;
    e.preventDefault();
    const target = tabs[nextIdx];
    target.click();
    target.focus();
  });
}

function loginsSetTab(tab) {
  LoginsState.activeTab = tab;
  document.querySelectorAll('#logins-tabs-nav .nav-link').forEach(el => {
    el.classList.remove('active');
    el.setAttribute('aria-selected', 'false');
  });
  const btn = document.getElementById('tab-btn-' + tab);
  if (btn) {
    btn.classList.add('active');
    btn.setAttribute('aria-selected', 'true');

    // Safari-17.4+-sicheres horizontales Nachführen (ohne scrollIntoView)
    const tablist = document.getElementById('logins-tabs-nav');
    if (tablist && tablist.scrollWidth > tablist.clientWidth) {
      const prefersReducedMotion = typeof window.matchMedia === 'function'
        && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      const listRect = tablist.getBoundingClientRect();
      const btnRect = btn.getBoundingClientRect();
      const targetLeft = Math.max(
        0,
        tablist.scrollLeft + (btnRect.left - listRect.left) - (tablist.clientWidth - btnRect.width) / 2
      );
      tablist.scrollTo({
        left: targetLeft,
        behavior: prefersReducedMotion ? 'auto' : 'smooth'
      });
    }
  }

  // Suchfeld leeren
  const sf = document.getElementById('logins-search');
  if (sf) sf.value = '';

  loginsRenderTable();
}

function loginsSort(key) {
  const tab = LoginsState.activeTab;
  if (LoginsState.sortKey[tab] === key) {
    LoginsState.sortDir[tab] *= -1;
  } else {
    LoginsState.sortKey[tab] = key;
    LoginsState.sortDir[tab] = 1;
  }
  loginsRenderTable();
}

function loginsSortIcon(key) {
  const tab = LoginsState.activeTab;
  if (LoginsState.sortKey[tab] !== key) return '<i class="fas fa-sort text-muted ms-1" aria-hidden="true" style="font-size:0.7em"></i>';
  return LoginsState.sortDir[tab] === 1
    ? '<i class="fas fa-sort-up ms-1 text-primary" aria-hidden="true" style="font-size:0.7em"></i>'
    : '<i class="fas fa-sort-down ms-1 text-primary" aria-hidden="true" style="font-size:0.7em"></i>';
}

function loginsOpenAdd() {
  const tab = LoginsState.activeTab;
  if (tab !== 'login_daten') return;

  const modalTitle = document.getElementById('logins-modal-title');
  if (modalTitle) {
    modalTitle.innerHTML = '<i class="fas fa-user-plus me-2" aria-hidden="true"></i>Neuer Admin-Zugang';
  }
  
  const delBtn = document.getElementById('logins-btn-delete');
  if (delBtn) delBtn.classList.add('d-none');
  
  const modalBody = document.getElementById('logins-modal-body');
  if (modalBody) {
    modalBody.innerHTML = loginDatenForm(null);
  }

  refreshMemberSelectIfEmpty(null);

  window._loginsEditMode = 'add';
  window._loginsEditRow  = null;

  const modalEl = document.getElementById('logins-modal');
  if (modalEl) {
    if (window.UIModalKit?.makeMovableAndResizable) {
      window.UIModalKit.makeMovableAndResizable(modalEl);
    }
    const modal = bootstrap.Modal.getOrCreateInstance(modalEl);
    modal.show();
  }
}

function loginsOpenEdit(record) {
  const tab = LoginsState.activeTab;
  if (tab !== 'login_daten') return;

  const modalTitle = document.getElementById('logins-modal-title');
  if (modalTitle) {
    modalTitle.innerHTML = `<i class="fas fa-user-pen me-2" aria-hidden="true"></i>Admin bearbeiten: <span class="fw-normal text-white">${escapeHtml(record.username || '')}</span>`;
  }

  const delBtn = document.getElementById('logins-btn-delete');
  if (delBtn) delBtn.classList.remove('d-none');

  const modalBody = document.getElementById('logins-modal-body');
  if (modalBody) {
    modalBody.innerHTML = loginDatenForm(record);
  }

  refreshMemberSelectIfEmpty(record.personnumber || record.PersonNumber);
  const pwInput = document.getElementById('lf-passwort');
  if (pwInput) pwInput.value = '';

  window._loginsEditMode = 'edit';
  window._loginsEditRow  = record;

  const modalEl = document.getElementById('logins-modal');
  if (modalEl) {
    if (window.UIModalKit?.makeMovableAndResizable) {
      window.UIModalKit.makeMovableAndResizable(modalEl);
    }
    const modal = bootstrap.Modal.getOrCreateInstance(modalEl);
    modal.show();
  }
}

// =========================================================
//  Modal Interaktions-Handler (Globaler Standard)
// =========================================================

window.loginsUnlinkMember = function() {
  const pnInput = document.getElementById('lf-personnumber');
  const sel = document.getElementById('lf-member-select');
  const pnWrap = document.getElementById('lf-pn-display-wrap');
  const pnDisplay = document.getElementById('lf-pn-display');
  const nameDisplay = document.getElementById('lf-member-name-display');
  const unlinkBtn = document.getElementById('btn-lf-unlink');
  const badgeWrap = document.getElementById('lf-link-status-badge');

  if (pnInput) pnInput.value = '';
  if (sel) sel.value = '';
  if (pnWrap) pnWrap.classList.add('d-none');
  if (pnDisplay) pnDisplay.textContent = '';
  if (nameDisplay) nameDisplay.textContent = '';
  if (unlinkBtn) unlinkBtn.classList.add('d-none');
  if (badgeWrap) {
    badgeWrap.innerHTML = '<span class="badge bg-secondary-subtle text-secondary border border-secondary-subtle rounded-pill px-2.5 py-1"><i class="fas fa-user-tie me-1" aria-hidden="true"></i>Externes Konto</span>';
  }
};

window.loginsToggleRoleChip = function(roleKey) {
  const input = document.getElementById('lf-rolle-val');
  if (!input) return;

  let roles = (input.value || '').split(',').map(r => r.trim().toLowerCase()).filter(Boolean);
  const idx = roles.indexOf(roleKey.toLowerCase());

  if (idx !== -1) {
    // Mindestens eine Rolle muss gewählt bleiben
    if (roles.length > 1) {
      roles.splice(idx, 1);
    } else {
      if (typeof showError === 'function') showError("Mindestens eine Rolle muss zugewiesen sein.");
      return;
    }
  } else {
    roles.push(roleKey.toLowerCase());
  }

  input.value = roles.join(',');
  const container = document.getElementById('lf-roles-container');
  if (container) {
    container.innerHTML = renderRoleChips(input.value);
  }
};
