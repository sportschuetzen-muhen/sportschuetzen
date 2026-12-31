// ============================================================
// mail.js – Mail-Baustein Sportschützen Muhen
// ============================================================

// Injiziert modulbezogene Responsive-, Touch- und A11y-Styles genau einmal
window.ensureMailStylesOnce = function () {
  if (document.getElementById('mail-responsive-styles')) return;
  const style = document.createElement('style');
  style.id = 'mail-responsive-styles';

  style.textContent = `
    #view-mail .mail-workspace {
      container: mail-workspace / inline-size;
    }

    /* Tabular numerals fuer Zahlen, Zaehler, Codes & Daten */
    #view-mail table td,
    #view-mail .badge,
    #view-mail #copy-count,
    #mail-log-detail-modal table td {
      font-variant-numeric: tabular-nums;
    }

    /* Desktop-Filterbreiten Tab 2 (Desktop unveraendert) */
    #view-mail .mail-log-select {
      width: auto;
    }
    #view-mail .mail-log-search {
      width: 220px;
    }

    /* Tabellen-Schutz & Scroll-Hygiene */
    #view-mail #mail-tab-log,
    #view-mail #mail-log-container,
    #view-mail .mail-table-wrap {
      max-width: 100%;
      min-width: 0;
    }
    #view-mail .mail-table-wrap,
    #mail-log-detail-modal .mail-detail-table-wrap {
      position: relative;
      display: block;
      width: 100%;
      overflow-x: auto;
      overscroll-behavior-x: contain;
    }
    #view-mail #mail-recipients-table {
      min-width: 680px;
    }
    #view-mail #mail-log-table {
      min-width: 680px;
    }
    #view-mail .mail-log-open-btn {
      display: inline-flex;
      align-items: center;
      min-height: 28px;
      width: 100%;
      max-width: 100%;
      padding: 0;
      border: 0;
      background: transparent;
      color: inherit;
      text-align: left;
      font: inherit;
      cursor: pointer;
    }
    #view-mail .mail-reset-selection-btn {
      min-height: 28px;
      display: inline-flex;
      align-items: center;
    }
    #mail-log-detail-modal .mail-detail-table th {
      width: 130px;
      white-space: nowrap;
    }
    #mail-log-detail-modal .mail-detail-table td {
      overflow-wrap: anywhere;
      word-break: break-word;
    }

    /* Aktiver Tab nicht nur ueber Farbe erkennbar (SC 1.4.1 / Forced Colors) */
    #view-mail #mailTabs .nav-link[aria-selected="true"] {
      border-bottom-color: var(--primary, #0f3a5d);
    }

    /* Tastaturfokus (WCAG 2.2 AA SC 2.4.7) */
    #view-mail button:focus-visible,
    #view-mail a:focus-visible,
    #view-mail th[data-sort-key]:focus-visible,
    #view-mail .table-responsive[tabindex="0"]:focus-visible,
    #mail-log-detail-modal button:focus-visible {
      outline: 2px solid var(--primary, #0f3a5d);
      outline-offset: 2px;
    }

    /* WCAG 2.2 AA (SC 2.5.8) Mindestgroesse fuer kompakte Icon-Buttons */
    #view-mail .mail-copy-single-btn {
      flex-shrink: 0;
      min-width: 28px !important;
      min-height: 28px !important;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      text-decoration: none;
      color: #6c757d;
      opacity: 0.75;
    }

    /* Einzeilige, horizontal wischbare Tab-Leiste unterhalb 1200 px Desktop */
    @container mail-workspace (inline-size < 840px) {
      #view-mail #mailTabs {
        flex-wrap: nowrap;
        overflow-x: auto;
        max-width: 100%;
        scroll-snap-type: inline proximity;
        scroll-padding-inline: 12px;
        scrollbar-width: thin;
      }
      #view-mail #mailTabs .nav-item,
      #view-mail #mailTabs .nav-link {
        flex: 0 0 auto;
        white-space: nowrap;
        scroll-snap-align: start;
      }
    }

    @container mail-workspace (inline-size < 640px) {
      #view-mail #mail-provider-switcher {
        display: flex;
        flex-wrap: wrap;
        width: 100%;
        gap: 0.35rem;
      }
      #view-mail #mail-provider-switcher .btn {
        flex: 1 1 180px;
        border-radius: 0.375rem !important;
        margin-left: 0 !important;
      }
    }

    @media (max-width: 767.98px) {
      #mail-log-detail-modal .modal-dialog {
        margin: 0.5rem;
        max-height: calc(100dvh - 1rem);
      }
      #mail-log-detail-modal .modal-body {
        scroll-padding-bottom: max(24px, env(safe-area-inset-bottom));
        overscroll-behavior-y: contain;
      }
      #mail-log-detail-modal .modal-footer {
        flex-wrap: wrap;
        gap: 0.5rem;
        padding-bottom: max(0.75rem, env(safe-area-inset-bottom));
      }
    }

    @media (max-width: 575.98px) {
      #view-mail .mail-log-select,
      #view-mail .mail-log-search {
        width: 100%;
      }
      #view-mail .mail-log-smtp-btn {
        margin-left: 0 !important;
      }
      #view-mail #mail-filter-pills {
        display: flex;
        flex-wrap: wrap;
        width: 100%;
        gap: 0.25rem;
      }
      #view-mail #mail-filter-pills .btn {
        flex: 1 1 auto;
        border-radius: 0.375rem !important;
        margin-left: 0 !important;
      }
      #mail-log-detail-modal .mail-detail-table th {
        width: 105px;
        white-space: normal;
      }
    }

    /* Projekt-Touch-Standard (44x44 px & 16 px Auto-Zoom-Schutz) strikt unter pointer: coarse */
    @media (pointer: coarse) {
      #view-mail #mailTabs .nav-link,
      #view-mail .btn,
      #view-mail .list-group-item,
      #mail-log-detail-modal .btn {
        min-height: 44px;
      }
      #view-mail .dropdown-item {
        min-height: 44px;
        display: flex;
        align-items: center;
      }
      #view-mail .mail-copy-single-btn,
      #view-mail #btn-mailto,
      #view-mail #mail-search-clear-btn,
      #view-mail .mail-actions-dropdown-btn,
      #mail-log-detail-modal .btn-close {
        min-width: 44px !important;
        min-height: 44px !important;
      }
      #view-mail .mail-log-open-btn {
        min-height: 44px;
      }
      #view-mail input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"]),
      #view-mail select,
      #view-mail textarea {
        font-size: max(16px, 1rem) !important;
        min-height: 44px;
      }
    }

    @media (hover: hover) and (pointer: fine) {
      #view-mail .mail-copy-single-btn:hover {
        opacity: 1;
        color: var(--primary, #0f3a5d);
      }
    }

    @media (prefers-reduced-motion: reduce) {
      #view-mail,
      #view-mail *,
      #mail-log-detail-modal,
      #mail-log-detail-modal * {
        transition-duration: 0.01ms !important;
        animation-duration: 0.01ms !important;
        scroll-behavior: auto !important;
      }
    }
  `;

  document.head.appendChild(style);
};

function _mailScrollActiveTabIntoView(btn) {
  const tablist = document.getElementById('mailTabs');
  if (!tablist || !btn || tablist.scrollWidth <= tablist.clientWidth + 1) return;
  const listRect = tablist.getBoundingClientRect();
  const btnRect = btn.getBoundingClientRect();
  let targetLeft = tablist.scrollLeft;
  if (btnRect.left < listRect.left) {
    targetLeft += btnRect.left - listRect.left - 12;
  } else if (btnRect.right > listRect.right) {
    targetLeft += btnRect.right - listRect.right + 12;
  } else {
    return;
  }
  const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  tablist.scrollTo({
    left: Math.max(0, targetLeft),
    behavior: reduced ? 'auto' : 'smooth'
  });
}

function _mailInitTabsA11y() {
  const tablist = document.getElementById('mailTabs');
  if (!tablist || tablist.dataset.mailTabsBound === '1') return;
  tablist.dataset.mailTabsBound = '1';

  tablist.addEventListener('shown.bs.tab', (event) => {
    const activeTab = event.target;
    if (activeTab) _mailScrollActiveTabIntoView(activeTab);
  });

  tablist.addEventListener('keydown', (event) => {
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
    const nextBtn = tabs[nextIdx];
    if (window.bootstrap && window.bootstrap.Tab) {
      window.bootstrap.Tab.getOrCreateInstance(nextBtn).show();
    } else {
      nextBtn.click();
    }
    if (nextBtn.id === 'mail-log-tab' && typeof loadMailLogData === 'function') {
      loadMailLogData();
    }
    nextBtn.focus();
    _mailScrollActiveTabIntoView(nextBtn);
  });
}

function _mailSyncAriaSort(table) {
  if (!table || !table.tHead) return;
  table.tHead.querySelectorAll('th[data-sort-key]').forEach(th => {
    if (th.classList.contains('tk-sort-asc')) th.setAttribute('aria-sort', 'ascending');
    else if (th.classList.contains('tk-sort-desc')) th.setAttribute('aria-sort', 'descending');
    else th.setAttribute('aria-sort', 'none');
  });
}

function _mailBindSortableHeaders(table) {
  if (!table || !table.tHead) return;
  table.tHead.querySelectorAll('th[data-sort-key]').forEach(th => {
    if (!th.hasAttribute('tabindex')) th.setAttribute('tabindex', '0');
  });
  _mailSyncAriaSort(table);

  if (table.dataset.mailSortA11yBound === '1') return;
  table.dataset.mailSortA11yBound = '1';

  table.tHead.addEventListener('click', () => {
    setTimeout(() => _mailSyncAriaSort(table), 0);
  });

  table.tHead.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    if (event.target.closest('input, button, a, .tk-resizer')) return;
    const th = event.target.closest('th[data-sort-key]');
    if (!th) return;
    event.preventDefault();
    th.click();
    setTimeout(() => _mailSyncAriaSort(table), 0);
  });
}

const _mailGetSeg = m => m._segment || (typeof window.mglClassifyMember === 'function' ? window.mglClassifyMember(m).segment : 'passiv');

const MAIL_GRUPPEN_CONFIG = [
  {
    key: 'vorstand',
    label: '⭐ Vorstand',
    haupt: true,
    filter: m => Boolean(m._istVorstand)
  },
  {
    key: 'alle',
    label: '⭐ Alle Mitglieder',
    haupt: true,
    filter: () => true
  },
  {
    key: 'aktiv',
    label: '🎯 Alle Aktiven Schützen',
    haupt: false,
    filter: m => _mailGetSeg(m) === 'aktiv_lizenz'
  },
  {
    key: 'g50m',
    label: 'Gewehr 50m Schützen',
    haupt: false,
    filter: m => _mailGetSeg(m) === 'aktiv_lizenz' && (
      (m._aktiveLizenzen && m._aktiveLizenzen.some(l => String(l.MembershipCategory || l.LicenseType || '').toLowerCase().includes('50m'))) ||
      (m._lizenzen && m._lizenzen.some(l => String(l.MembershipCategory || l.LicenseType || '').toLowerCase().includes('50m') && (l.IsActive == 1 || l.IsActive === true) && !l.ExitDate))
    )
  },
  {
    key: 'g10m',
    label: 'Gewehr 10m Schützen',
    haupt: false,
    filter: m => _mailGetSeg(m) === 'aktiv_lizenz' && (
      (m._aktiveLizenzen && m._aktiveLizenzen.some(l => String(l.MembershipCategory || l.LicenseType || '').toLowerCase().includes('10m'))) ||
      (m._lizenzen && m._lizenzen.some(l => String(l.MembershipCategory || l.LicenseType || '').toLowerCase().includes('10m') && (l.IsActive == 1 || l.IsActive === true) && !l.ExitDate))
    )
  },
  {
    key: 'ehren',
    label: '🏅 Ehrenmitglieder',
    haupt: false,
    filter: m => Boolean(m._istEhren)
  },
  {
    key: 'passiv',
    label: '☕ Passivmitglieder',
    haupt: false,
    filter: m => _mailGetSeg(m) === 'passiv'
  }
];

let _mailAllMembers = [];
let _mailActiveGroups = new Set();
let _mailSelected = new Set();
let _mailLoaded = false;
window._mailTableFilter = 'all'; // 'all', 'with_email', 'no_email'
window._mailSearchTerm = '';
window._mailIncludeAdditional = false;

// ============================================================
// ADRESS-AUFLÖSUNG & HYGIENE
// ============================================================
function _mailCleanEmailStr(raw) {
  return String(raw || '').replace(/^[\s,;]+|[\s,;]+$/g, '').trim();
}

function _mailIsValidEmail(str) {
  return /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]{2,}$/.test(str);
}

function _mailResolveEmail(m) {
  const pRaw = _mailCleanEmailStr(m.PrimaryEmail || m.primary_email || m.Email || '');
  const aRaw = _mailCleanEmailStr(m.AdditionalEmail || m.additional_email || '');

  const hasPrimary = _mailIsValidEmail(pRaw);
  const hasAdditional = _mailIsValidEmail(aRaw);

  let activeEmail = '';
  let isFallback = false;

  if (hasPrimary) {
    activeEmail = pRaw;
  } else if (hasAdditional) {
    activeEmail = aRaw;
    isFallback = true;
  }

  return {
    primary: pRaw,
    additional: aRaw,
    hasPrimary,
    hasAdditional,
    activeEmail,
    isFallback,
    hasEmail: Boolean(activeEmail)
  };
}

function _getEmail(m) {
  return _mailResolveEmail(m).activeEmail;
}

function _mailGetMemberEmails(m, includeAdditional = Boolean(window._mailIncludeAdditional)) {
  const res = _mailResolveEmail(m);
  if (!res.hasEmail) return [];
  const list = [res.activeEmail];
  if (includeAdditional && res.hasAdditional && res.additional.toLowerCase() !== res.activeEmail.toLowerCase()) {
    list.push(res.additional);
  }
  return list;
}

function _mailHasMembersReadAccess() {
  if (!window.Perms || typeof window.Perms.isLoaded !== 'function' || !window.Perms.isLoaded()) return true;
  return window.Perms.hasAny(['members.view', 'members.manage']);
}

// ============================================================
// LADEN
// ============================================================
async function loadMailData(forceReload = false) {
  window.ensureMailStylesOnce();
  _mailInitTabsA11y();
  const container = document.getElementById('mail-container');

  if (!_mailHasMembersReadAccess()) {
    _mailAllMembers = [];
    _mailLoaded = false;
    if (container) {
      container.innerHTML = `
        <div class="alert alert-warning border-0 shadow-sm rounded-3">
          <i class="fas fa-lock me-2"></i>
          <strong>Fehlende Mitglieder-Einsicht:</strong> Um Empfängerlisten im Mail-Verteiler zusammenzustellen, benötigst du zusätzlich die Berechtigung <code>members.view</code>. Das Versandprotokoll steht dir im zweiten Tab weiterhin zur Verfügung.
        </div>`;
    }
    return;
  }

  if (_mailLoaded && !forceReload) {
    renderMailUI();
    return;
  }

  _mailActiveGroups.clear();
  _mailSelected.clear();

  // Cache-First Integration aus globalem Mitglieder-Store
  if (!forceReload && window._mglData && window._mglData.length > 0) {
    console.log('⚡ loadMailData: Lade Mitglieder aus globalem Cache...');
    _mailProcessMembers(window._mglData);
    _mailLoaded = true;
    renderMailUI();
    return;
  }

  _mailLoaded = false;
  _mailAllMembers = [];

  if (container) {
    container.innerHTML = `
      <div class="text-center py-5 text-muted">
        <i class="fas fa-circle-notch fa-spin fa-2x mb-3 text-primary"></i><br>
        Lade Mitgliederdaten für Verteiler...
      </div>`;
  }

  try {
    let list = [];
    if (typeof window.ensureMitgliederLoaded === 'function') {
      list = await window.ensureMitgliederLoaded(forceReload);
    } else {
      const supa = window.getSupabaseClient ? window.getSupabaseClient() : null;
      if (!supa) throw new Error('Supabase Client nicht verfügbar.');
      const [
        { data: members, error: mErr },
        { data: lics },
        { data: fns }
      ] = await Promise.all([
        supa.from('members').select('*').order('last_name', { ascending: true }),
        supa.from('member_licenses').select('*'),
        supa.from('member_functions').select('*')
      ]);
      if (mErr) throw mErr;
      const licMap = {};
      (lics || []).forEach(l => {
        const pn = String(l.person_number || '').trim();
        if (!pn) return;
        if (!licMap[pn]) licMap[pn] = [];
        licMap[pn].push({
          PersonNumber: l.person_number,
          MembershipCategory: l.membership_category,
          ExitDate: l.exit_date,
          IsActive: l.is_active ? 1 : 0
        });
      });
      const fnMap = {};
      (fns || []).forEach(f => {
        const pn = String(f.person_number || '').trim();
        if (!pn) return;
        if (!fnMap[pn]) fnMap[pn] = [];
        fnMap[pn].push(f);
      });
      const isBoardFn = f => {
        if (typeof window.mglIsBoardFunction === 'function') return window.mglIsBoardFunction(f);
        const cat = String(f?.official_function_category || '');
        if (/revisor|anlagewart|hausmeister|hauswart/i.test(cat)) return false;
        const rab = String(f?.rabattkategorie || '').trim().toUpperCase();
        if (rab === 'RA002') return false;
        return rab === 'RA001' || f?.use_on_board_and_functionary_report === true || /vorstand/i.test(cat);
      };
      const todayEnd = new Date();
      todayEnd.setHours(23, 59, 59, 999);
      list = (members || []).map(r => {
        const pn = String(r.person_number || '').trim();
        const mLics = licMap[pn] || [];
        const mFns = fnMap[pn] || [];
        const activeLics = mLics.filter(l => l.IsActive === 1 && (!l.ExitDate || new Date(l.ExitDate).getTime() > todayEnd.getTime()));
        const activeFns = mFns.filter(f => !f.official_function_exit_date || new Date(f.official_function_exit_date).getTime() > todayEnd.getTime());
        const activeBoardFns = activeFns.filter(isBoardFn);
        const isDeceased = Boolean(r.deceased);
        const isClubMember = !isDeceased && !r.club_exit_date && Boolean(r.is_active || r.is_passive || r.is_honorary);
        let segment = 'passiv';
        if (isDeceased) segment = 'verstorben';
        else if (!isClubMember) segment = 'ausgetreten';
        else if (activeLics.length > 0) segment = 'aktiv_lizenz';
        else if (r.is_honorary) segment = 'ehren_ohne_lizenz';
        const isAktivOhneLizenz = segment === 'passiv' && Boolean(r.is_active) && !Boolean(r.is_passive);
        const kats = activeLics.map(l => l.MembershipCategory).filter(Boolean);
        if (kats.length === 0) {
          if (segment === 'ehren_ohne_lizenz') kats.push('Ehrenmitglied');
          else if (segment === 'passiv') kats.push('Passiv');
        }
        return {
          PersonNumber: r.person_number,
          FirstName: r.first_name,
          LastName: r.last_name,
          PrimaryEmail: r.primary_email,
          AdditionalEmail: r.additional_email,
          IsActive: r.is_active ? 1 : 0,
          IsPassive: r.is_passive ? 1 : 0,
          IsHonoraryMember: r.is_honorary ? 1 : 0,
          Deceased: r.deceased ? 1 : 0,
          Vereinsaustritt: r.club_exit_date,
          _istEhren: Boolean(r.is_honorary),
          _istPassiv: Boolean(r.is_passive),
          _isClubMember: isClubMember,
          _segment: segment,
          _istAktivOhneLizenz: isAktivOhneLizenz,
          _lizenzen: mLics,
          _aktiveLizenzen: activeLics,
          _aktiveLizenzenCount: activeLics.length,
          _aktiveFunktionenCount: activeFns.length,
          _istVorstand: isClubMember && activeBoardFns.length > 0,
          _kategorien: kats,
          _kategorie: kats.join(', ')
        };
      });
    }

    _mailProcessMembers(list);
    _mailLoaded = true;
    renderMailUI();
  } catch (e) {
    console.error('❌ Fehler in loadMailData:', e);
    if (container) {
      container.innerHTML = `
        <div class="alert alert-danger">
          <i class="fas fa-exclamation-triangle me-2"></i>
          Verbindungsfehler beim Laden des Mailverteilers: ${escapeHtml(e.message)}
        </div>`;
    }
  }
}

function _mailProcessMembers(list) {
  const seen = new Set();
  _mailAllMembers = (list || []).filter(m => {
    const pn = String(m.PersonNumber || m.person_number || '');
    if (!pn || seen.has(pn)) return false;
    seen.add(pn);

    // Verstorbene + Ausgetretene immer raus
    if (m.Deceased == 1 || m.Deceased === true || String(m.Deceased).toLowerCase() === 'true' || m.deceased) return false;
    if (m.Vereinsaustritt || m.club_exit_date) return false;

    // Aktiv ODER Passiv ODER Ehrenmitglied einschliessen
    const istAktiv = m.IsActive == 1 || m.IsActive === true || String(m.IsActive).toLowerCase() === 'true' || m.is_active;
    const istPassiv = m.IsPassive == 1 || m.IsPassive === true || String(m.IsPassive).toLowerCase() === 'true' || m.is_passive;
    const istEhren = m.IsHonoraryMember == 1 || m.IsHonoraryMember === true || String(m.IsHonoraryMember).toLowerCase() === 'true' || m.is_honorary;
    return istAktiv || istPassiv || istEhren;
  });
}

// ============================================================
// UI AUFBAUEN
// ============================================================
function renderMailUI() {
  window.ensureMailStylesOnce();
  _mailInitTabsA11y();
  const container = document.getElementById('mail-container');
  if (!container) return;

  const counts = {};
  MAIL_GRUPPEN_CONFIG.forEach(g => {
    counts[g.key] = _mailAllMembers.filter(g.filter).length;
  });

  const hauptRows = MAIL_GRUPPEN_CONFIG
    .filter(g => g.haupt)
    .map(g => _gruppenCheckbox(g, counts[g.key]))
    .join('');
  const katRows = MAIL_GRUPPEN_CONFIG
    .filter(g => !g.haupt)
    .map(g => _gruppenCheckbox(g, counts[g.key]))
    .join('');

  container.innerHTML = `
    <div class="row g-4">
      <!-- LINKE SPALTE: VERTEILERGRUPPEN -->
      <div class="col-md-5 col-lg-4">
        <div class="card border-0 shadow-sm h-100" style="border-radius: 12px; overflow: hidden;">
          <div class="card-body p-0 d-flex flex-column">
            <div class="p-3 bg-light border-bottom d-flex justify-content-between align-items-center">
              <h6 class="mb-0 fw-bold text-uppercase text-secondary" style="letter-spacing: 0.5px; font-size: 0.8rem;">
                <i class="fas fa-layer-group me-1.5 text-primary"></i> Hauptverteiler
              </h6>
              <span class="badge bg-primary-subtle text-primary border border-primary-subtle rounded-pill font-monospace" style="font-size:0.75rem;">
                ${_mailAllMembers.length} Mitglieder
              </span>
            </div>
            <div class="list-group list-group-flush mb-2">
              ${hauptRows}
            </div>
            <div class="p-3 bg-light border-top border-bottom">
              <h6 class="mb-0 fw-bold text-uppercase text-secondary" style="letter-spacing: 0.5px; font-size: 0.8rem;">
                <i class="fas fa-tags me-1.5 text-info"></i> Nach Kategorie &amp; Status
              </h6>
            </div>
            <div class="list-group list-group-flush">
              ${katRows}
            </div>

            <!-- OPTIONEN -->
            <div class="p-3 border-top bg-light-subtle mt-auto">
              <div class="form-check form-switch mb-2">
                <input class="form-check-input" type="checkbox" role="switch" id="mail-include-additional"
                       ${window._mailIncludeAdditional ? 'checked' : ''}
                       onchange="mailToggleIncludeAdditional(this.checked)">
                <label class="form-check-label small fw-medium text-dark" for="mail-include-additional">
                  Zweitadressen zusätzlich mitnehmen
                </label>
                <div class="text-muted" style="font-size: 0.72rem;">
                  Nützlich z. B. für Junioren-Eltern oder geschäftliche + private Adresse.
                </div>
              </div>
              <div class="text-end pt-1">
                <button type="button" class="btn btn-sm btn-link text-decoration-none text-muted p-0 mail-reset-selection-btn" onclick="mailResetSelection()" style="font-size: 0.82rem;">
                  <i class="fas fa-undo me-1" aria-hidden="true"></i>Auswahl zurücksetzen
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- RECHTE SPALTE: GLOBAL MODEL EMPFÄNGERTABELLE -->
      <div class="col-md-7 col-lg-8">
        <div class="card border-0 shadow-sm h-100" style="border-radius: 12px;">
          <div class="card-body d-flex flex-column p-3 p-md-4">

            <!-- HEADER TOOLBAR -->
            <div class="d-flex flex-wrap align-items-center justify-content-between mb-3 pb-3 border-bottom gap-2">
              <div>
                <div id="mail-summary" class="fw-semibold text-dark fs-6" role="status" aria-live="polite">
                  👈 Wähle links mindestens eine Verteilergruppe aus.
                </div>
                <div id="mail-sub-summary" class="text-muted small"></div>
              </div>
              <div class="d-flex flex-wrap gap-2 align-items-center">
                <button type="button" class="btn btn-primary shadow-sm" onclick="mailKopieren()" id="btn-copy" disabled>
                  <i class="fas fa-copy me-1.5" aria-hidden="true"></i> Adressen kopieren <span id="copy-count" class="badge bg-white text-primary ms-1">0</span>
                </button>
                <button type="button" id="btn-mailto" class="btn btn-outline-secondary" onclick="mailOpenMailto()" disabled title="Im Standard-Mailprogramm öffnen" aria-label="Im Standard-Mailprogramm öffnen">
                  <i class="fas fa-envelope" aria-hidden="true"></i>
                </button>
                <div class="dropdown">
                  <button class="btn btn-outline-secondary dropdown-toggle mail-actions-dropdown-btn" type="button" data-bs-toggle="dropdown" aria-expanded="false" title="Weitere Aktionen" aria-label="Weitere Aktionen">
                    <i class="fas fa-ellipsis-v" aria-hidden="true"></i>
                  </button>
                  <ul class="dropdown-menu dropdown-menu-end shadow-sm border-0">
                    <li><button type="button" class="dropdown-item" onclick="mailCSV()"><i class="fas fa-file-csv me-2 text-success" aria-hidden="true"></i>Als CSV exportieren</button></li>
                    <li><button type="button" class="dropdown-item" onclick="mailExcel()"><i class="fas fa-file-excel me-2 text-primary" aria-hidden="true"></i>Als Excel exportieren</button></li>
                    <li><hr class="dropdown-divider"></li>
                    <li><button type="button" class="dropdown-item" onclick="loadMailData(true)"><i class="fas fa-sync me-2 text-primary" aria-hidden="true"></i>Mitglieder neu laden</button></li>
                  </ul>
                </div>
              </div>
            </div>

            <!-- ALERT BOXEN -->
            <div id="mail-missing-warning" class="alert alert-warning py-2 px-3 small d-none d-flex align-items-center mb-3 rounded-3 border-0 shadow-sm" role="alert">
              <i class="fas fa-exclamation-triangle fs-5 me-2 text-warning-emphasis" aria-hidden="true"></i>
              <div>
                <strong>Achtung:</strong> Für <span id="mail-missing-count" class="fw-bold"></span> ausgewählte Person(en) ist <strong>keine gültige E-Mail-Adresse</strong> hinterlegt. Diese werden beim Kopieren automatisch übersprungen.
              </div>
            </div>

            <div id="mail-bcc-hint" class="alert alert-info py-2 px-3 small d-none d-flex align-items-center mb-3 rounded-3 border-0 shadow-sm" style="background-color: rgba(15, 58, 93, 0.08); color: #0f3a5d;">
              <i class="fas fa-shield-halved fs-5 me-2 text-primary" aria-hidden="true"></i>
              <div>
                <strong>Datenschutz-Hinweis:</strong> Füge die kopierten Adressen im Mailprogramm bitte immer ins <strong>BCC-Feld</strong> (Blindkopie) ein, um die Privatsphäre aller Mitglieder zu schützen.
              </div>
            </div>

            <div id="mail-copy-success" class="alert alert-success py-2 px-3 small d-none d-flex align-items-center mb-3 rounded-3 border-0 shadow-sm" role="status" aria-live="polite">
              <i class="fas fa-check-circle fs-5 me-2" aria-hidden="true"></i> Adressen erfolgreich in die Zwischenablage kopiert!
            </div>

            <div id="mail-mailto-hint" class="alert alert-danger py-2 px-3 small d-none d-flex align-items-center mb-3 rounded-3 border-0 shadow-sm" role="alert">
              <i class="fas fa-ban fs-5 me-2" aria-hidden="true"></i>
              <div>
                <strong>Zu viele Empfänger (&gt; 30).</strong> Die «Mail öffnen»-Funktion ist gesperrt, um Mailprogramm-Abbrüche und Spamfilter zu verhindern. Bitte nutze «Adressen kopieren».
              </div>
            </div>

            <!-- LIVE-FILTER & SEARCH TOOLBAR (GLOBALES MODELL) -->
            <div id="mail-table-controls" class="d-none mb-3">
              <div class="row g-2 align-items-center">
                <div class="col-sm-5 col-md-4">
                  <div class="input-group input-group-sm">
                    <span class="input-group-text bg-white border-end-0 text-muted"><i class="fas fa-search" aria-hidden="true"></i></span>
                    <input type="search" class="form-control border-start-0" id="mail-table-search"
                           aria-label="Empfängerliste filtern" enterkeyhint="search"
                           placeholder="Filtere Name, E-Mail, Kategorie..."
                           value="${escapeHtml(window._mailSearchTerm || '')}"
                           oninput="mailOnSearch(this.value)">
                    <button class="btn btn-outline-secondary border-start-0 bg-white ${window._mailSearchTerm ? '' : 'd-none'}"
                            id="mail-search-clear-btn" onclick="mailClearSearch()" type="button" title="Suche leeren" aria-label="Suche leeren">
                      <i class="fas fa-times" aria-hidden="true"></i>
                    </button>
                  </div>
                </div>
                <div class="col-sm-7 col-md-8 d-flex flex-wrap gap-2 justify-content-sm-end align-items-center">
                  <div class="btn-group btn-group-sm" role="group" id="mail-filter-pills" aria-label="Nach E-Mail-Status filtern">
                    <button type="button" data-filter="all" aria-pressed="${window._mailTableFilter === 'all' ? 'true' : 'false'}" class="btn btn-outline-secondary ${window._mailTableFilter === 'all' ? 'active' : ''}" onclick="mailSetTableFilter('all')">
                      Alle (<span id="pill-count-all">0</span>)
                    </button>
                    <button type="button" data-filter="with_email" aria-pressed="${window._mailTableFilter === 'with_email' ? 'true' : 'false'}" class="btn btn-outline-secondary ${window._mailTableFilter === 'with_email' ? 'active' : ''}" onclick="mailSetTableFilter('with_email')">
                      <i class="fas fa-check text-success me-1" aria-hidden="true"></i>Mit Mail (<span id="pill-count-with">0</span>)
                    </button>
                    <button type="button" data-filter="no_email" aria-pressed="${window._mailTableFilter === 'no_email' ? 'true' : 'false'}" class="btn btn-outline-secondary ${window._mailTableFilter === 'no_email' ? 'active' : ''}" onclick="mailSetTableFilter('no_email')">
                      <i class="fas fa-times text-danger me-1" aria-hidden="true"></i>Ohne Mail (<span id="pill-count-without">0</span>)
                    </button>
                  </div>
                  <div id="mail-col-toggle"></div>
                </div>
              </div>
            </div>

            <!-- TABLE CONTAINER (GLOBALES TABLEKIT-MODELL) -->
            <div id="mail-preview-container" class="flex-grow-1 overflow-hidden d-flex flex-column">
              <div id="mail-preview" class="h-100">
                <div class="d-flex flex-column align-items-center justify-content-center h-100 text-muted py-5">
                  <i class="fas fa-users-rectangle fa-3x mb-3 text-secondary" aria-hidden="true"></i>
                  <p class="mb-0 fw-medium">Wähle mindestens eine Gruppe links aus, um Empfänger zu laden.</p>
                </div>
              </div>
            </div>

          </div>
        </div>
      </div>
    </div>`;
}

function _gruppenCheckbox(g, count) {
  const isChecked = _mailActiveGroups.has(g.key);
  return `
    <label class="list-group-item list-group-item-action d-flex justify-content-between align-items-center border-0 px-3 py-2.5 ${isChecked ? 'bg-light fw-semibold text-primary' : ''}" style="cursor: pointer;" id="label-${g.key}">
      <div class="d-flex align-items-center">
        <input class="form-check-input me-3 mt-0" type="checkbox" id="mg-${g.key}" onchange="mailGruppeToggle('${g.key}')" ${isChecked ? 'checked' : ''}>
        <span>${g.label}</span>
      </div>
      <span class="badge ${count > 0 ? (isChecked ? 'bg-primary' : 'bg-secondary') : 'bg-light text-muted border'} rounded-pill font-monospace">${count}</span>
    </label>`;
}

// ============================================================
// GRUPPENAUSWAHL & OPTIONEN
// ============================================================
function mailToggleIncludeAdditional(checked) {
  window._mailIncludeAdditional = Boolean(checked);
  _mailRenderSummary();
}

function mailGruppeToggle(key) {
  const cb = document.getElementById(`mg-${key}`);
  const isChecked = cb ? cb.checked : false;

  if (key === 'alle') {
    if (isChecked) {
      _mailActiveGroups.clear();
      _mailActiveGroups.add('alle');
      MAIL_GRUPPEN_CONFIG.forEach(g => {
        if (g.key !== 'alle') {
          const el = document.getElementById(`mg-${g.key}`);
          if (el) { el.checked = false; el.disabled = true; }
          const lbl = document.getElementById(`label-${g.key}`);
          if (lbl) { lbl.classList.add('text-muted', 'opacity-50'); lbl.classList.remove('bg-light', 'fw-semibold', 'text-primary'); }
        }
      });
    } else {
      _mailActiveGroups.delete('alle');
      MAIL_GRUPPEN_CONFIG.forEach(g => {
        const el = document.getElementById(`mg-${g.key}`);
        if (el) el.disabled = false;
        const lbl = document.getElementById(`label-${g.key}`);
        if (lbl) lbl.classList.remove('text-muted', 'opacity-50');
      });
    }
  } else {
    if (isChecked) {
      _mailActiveGroups.add(key);
    } else {
      _mailActiveGroups.delete(key);
    }
  }

  // Optisches Highlight aktualisieren
  MAIL_GRUPPEN_CONFIG.forEach(g => {
    const el = document.getElementById(`mg-${g.key}`);
    const lbl = document.getElementById(`label-${g.key}`);
    if (el && lbl && !el.disabled) {
      if (el.checked) {
        lbl.classList.add('bg-light', 'fw-semibold', 'text-primary');
      } else {
        lbl.classList.remove('bg-light', 'fw-semibold', 'text-primary');
      }
    }
  });

  _mailUpdateCandidatePool();
}

function mailResetSelection() {
  _mailActiveGroups.clear();
  _mailSelected.clear();
  window._mailSearchTerm = '';
  window._mailTableFilter = 'all';
  window._mailIncludeAdditional = false;

  const searchInput = document.getElementById('mail-table-search');
  if (searchInput) searchInput.value = '';
  const clearBtn = document.getElementById('mail-search-clear-btn');
  if (clearBtn) clearBtn.classList.add('d-none');
  const addSwitch = document.getElementById('mail-include-additional');
  if (addSwitch) addSwitch.checked = false;

  _mailUpdateFilterPillsUI();

  MAIL_GRUPPEN_CONFIG.forEach(g => {
    const el = document.getElementById(`mg-${g.key}`);
    const lbl = document.getElementById(`label-${g.key}`);
    if (el) { el.checked = false; el.disabled = false; }
    if (lbl) lbl.classList.remove('bg-light', 'fw-semibold', 'text-primary', 'text-muted', 'opacity-50');
  });

  _mailUpdateCandidatePool();
}

function _mailGetActiveCandidates() {
  if (_mailActiveGroups.size === 0) return [];
  if (_mailActiveGroups.has('alle')) return [..._mailAllMembers];

  const activeConfigs = MAIL_GRUPPEN_CONFIG.filter(g => _mailActiveGroups.has(g.key));
  const seen = new Set();
  const result = [];

  _mailAllMembers.forEach(m => {
    const pn = String(m.PersonNumber || m.person_number || '');
    if (seen.has(pn)) return;
    const matchesAny = activeConfigs.some(g => g.filter(m));
    if (matchesAny) {
      seen.add(pn);
      result.push(m);
    }
  });

  return result;
}

function _mailUpdateCandidatePool() {
  const candidates = _mailGetActiveCandidates();

  // Neu selektierte Kandidaten mit gültiger E-Mail automatisch anwählen
  _mailSelected.clear();
  candidates.forEach(m => {
    const res = _mailResolveEmail(m);
    if (res.hasEmail) {
      _mailSelected.add(String(m.PersonNumber || m.person_number || ''));
    }
  });

  _mailRenderSummary();
  _mailRenderPreview();
}

// ============================================================
// SUCHE & FILTER-PILLS FÜR DIE TABELLE
// ============================================================
function _mailUpdateFilterPillsUI() {
  const container = document.getElementById('mail-filter-pills');
  if (!container) return;
  container.querySelectorAll('button[data-filter]').forEach(btn => {
    const isActive = btn.dataset.filter === window._mailTableFilter;
    btn.classList.toggle('active', isActive);
    btn.setAttribute('aria-pressed', isActive ? 'true' : 'false');
  });
}

function mailOnSearch(val) {
  window._mailSearchTerm = (val || '').trim().toLowerCase();
  const clearBtn = document.getElementById('mail-search-clear-btn');
  if (clearBtn) clearBtn.classList.toggle('d-none', !window._mailSearchTerm);
  _mailRenderPreview();
}

function mailClearSearch() {
  window._mailSearchTerm = '';
  const input = document.getElementById('mail-table-search');
  if (input) input.value = '';
  const clearBtn = document.getElementById('mail-search-clear-btn');
  if (clearBtn) clearBtn.classList.add('d-none');
  _mailRenderPreview();
}

function mailSetTableFilter(filter) {
  window._mailTableFilter = filter || 'all';
  _mailUpdateFilterPillsUI();
  _mailRenderPreview();
}

// ============================================================
// EINZELSELEKTION & MASTER CHECKBOX
// ============================================================
function mailToggleSingleRecipient(pn, isChecked) {
  pn = String(pn);
  if (isChecked) {
    _mailSelected.add(pn);
  } else {
    _mailSelected.delete(pn);
  }
  _mailRenderSummary();
  _mailUpdateMasterCheckboxState();
}

function mailToggleAllVisible(isChecked) {
  const visible = _mailGetVisibleCandidates();
  visible.forEach(m => {
    const pn = String(m.PersonNumber || m.person_number || '');
    const res = _mailResolveEmail(m);
    if (isChecked) {
      if (res.hasEmail) _mailSelected.add(pn);
    } else {
      _mailSelected.delete(pn);
    }
  });

  _mailRenderSummary();
  _mailRenderPreview();
}

function _mailGetVisibleCandidates() {
  const candidates = _mailGetActiveCandidates();
  const search = window._mailSearchTerm;
  const filter = window._mailTableFilter;

  return candidates.filter(m => {
    const res = _mailResolveEmail(m);

    // Status Filter
    if (filter === 'with_email' && !res.hasEmail) return false;
    if (filter === 'no_email' && res.hasEmail) return false;

    // Suchfilter
    if (search) {
      const pn = m.PersonNumber || m.person_number || '';
      const ln = m.LastName || m.last_name || '';
      const fn = m.FirstName || m.first_name || '';
      const boardTag = m._istVorstand ? 'vorstand' : '';
      const hay = `${pn} ${ln} ${fn} ${res.primary} ${res.additional} ${_getKatLabel(m)} ${boardTag}`.toLowerCase();
      if (!hay.includes(search)) return false;
    }

    return true;
  });
}

function _mailUpdateMasterCheckboxState() {
  const master = document.getElementById('mail-master-check');
  if (!master) return;

  const visibleWithMail = _mailGetVisibleCandidates().filter(m => _mailResolveEmail(m).hasEmail);
  if (visibleWithMail.length === 0) {
    master.checked = false;
    master.indeterminate = false;
    return;
  }

  const selectedCount = visibleWithMail.filter(m => _mailSelected.has(String(m.PersonNumber || m.person_number || ''))).length;
  if (selectedCount === visibleWithMail.length) {
    master.checked = true;
    master.indeterminate = false;
  } else if (selectedCount > 0) {
    master.checked = false;
    master.indeterminate = true;
  } else {
    master.checked = false;
    master.indeterminate = false;
  }
}

// ============================================================
// SUMMARY & STATUSLEISTE
// ============================================================
function _mailRenderSummary() {
  const candidates = _mailGetActiveCandidates();
  const summaryEl = document.getElementById('mail-summary');
  const subSumEl = document.getElementById('mail-sub-summary');
  const controlsEl = document.getElementById('mail-table-controls');
  const hintEl = document.getElementById('mail-bcc-hint');
  const warnEl = document.getElementById('mail-missing-warning');
  const warnCount = document.getElementById('mail-missing-count');
  const mailtoBtn = document.getElementById('btn-mailto');
  const copyBtn = document.getElementById('btn-copy');
  const copyCount = document.getElementById('copy-count');
  const mailtoHint = document.getElementById('mail-mailto-hint');

  if (candidates.length === 0) {
    if (summaryEl) summaryEl.innerHTML = '👈 Wähle links mindestens eine Verteilergruppe aus.';
    if (subSumEl) subSumEl.textContent = '';
    if (controlsEl) controlsEl.classList.add('d-none');
    if (hintEl) hintEl.classList.add('d-none');
    if (warnEl) warnEl.classList.add('d-none');
    if (mailtoHint) mailtoHint.classList.add('d-none');
    if (mailtoBtn) mailtoBtn.disabled = true;
    if (copyBtn) copyBtn.disabled = true;
    if (copyCount) copyCount.textContent = '0';
    return;
  }

  if (controlsEl) controlsEl.classList.remove('d-none');

  const withEmail = candidates.filter(m => _mailResolveEmail(m).hasEmail);
  const withoutEmail = candidates.length - withEmail.length;
  const selectedWithEmail = candidates.filter(m => _mailSelected.has(String(m.PersonNumber || m.person_number || '')) && _mailResolveEmail(m).hasEmail);
  const effectiveEmails = _mailGetEffectiveEmails();

  // Filter-Pill Zähler aktualisieren
  const pillAll = document.getElementById('pill-count-all');
  const pillWith = document.getElementById('pill-count-with');
  const pillWithout = document.getElementById('pill-count-without');
  if (pillAll) pillAll.textContent = candidates.length;
  if (pillWith) pillWith.textContent = withEmail.length;
  if (pillWithout) pillWithout.textContent = withoutEmail;

  if (summaryEl) {
    const addrInfo = window._mailIncludeAdditional && effectiveEmails.length !== selectedWithEmail.length
      ? ` · ${effectiveEmails.length} Adressen inkl. Zweitadressen`
      : '';
    summaryEl.innerHTML = `
      <span class="text-dark fw-bold">${selectedWithEmail.length} Empfänger ausgewählt</span>
      <span class="text-muted fw-normal">(${withEmail.length} von ${candidates.length} Personen mit E-Mail${escapeHtml(addrInfo)})</span>`;
  }

  if (subSumEl) {
    const grpLabels = MAIL_GRUPPEN_CONFIG
      .filter(g => _mailActiveGroups.has(g.key))
      .map(g => g.label)
      .join(', ');
    subSumEl.innerHTML = `<span class="badge bg-light text-secondary border me-1">Aktive Gruppen:</span> ${escapeHtml(grpLabels)}`;
  }

  if (withoutEmail > 0) {
    if (warnCount) warnCount.textContent = withoutEmail;
    if (warnEl) warnEl.classList.remove('d-none');
  } else {
    if (warnEl) warnEl.classList.add('d-none');
  }

  if (hintEl) hintEl.classList.remove('d-none');

  const zuViele = effectiveEmails.length > 30;
  if (mailtoBtn) mailtoBtn.disabled = zuViele || effectiveEmails.length === 0;
  if (copyBtn) copyBtn.disabled = effectiveEmails.length === 0;
  if (copyCount) copyCount.textContent = effectiveEmails.length;
  if (mailtoHint) mailtoHint.classList.toggle('d-none', !zuViele);
}

// ============================================================
// VORSCHAU-TABELLE (GLOBALES TABLEKIT-MODELL)
// ============================================================
function _mailBuildRowHtml(m) {
  const pn = String(m.PersonNumber || m.person_number || '');
  const safePn = escapeHtml(pn);
  const res = _mailResolveEmail(m);
  const isSelected = _mailSelected.has(pn);
  const lastName = m.LastName || m.last_name || '–';
  const firstName = m.FirstName || m.first_name || '–';
  const displayName = `${lastName}, ${firstName}`;

  let emailHtml = '';
  if (res.hasEmail) {
    const copyBtn = `<button type="button" class="btn btn-link btn-sm p-0 ms-1 mail-copy-single-btn"
                        data-email="${escapeHtml(res.activeEmail)}"
                        onclick="mailCopySingle(this.dataset.email, event)"
                        title="Adresse kopieren"
                        aria-label="E-Mail-Adresse ${escapeHtml(res.activeEmail)} kopieren">
                        <i class="fa-regular fa-copy" aria-hidden="true"></i>
                      </button>`;
    emailHtml = `
      <div class="d-flex align-items-center">
        <span class="font-monospace text-dark fw-medium" style="font-size: 0.85rem;">${escapeHtml(res.activeEmail)}</span>
        ${copyBtn}
      </div>`;
    if (res.isFallback) {
      emailHtml += `<div class="small text-warning-emphasis" style="font-size: 0.72rem;"><i class="fas fa-info-circle me-1" aria-hidden="true"></i>Zweitadresse (Hauptadresse fehlt)</div>`;
    } else if (res.hasAdditional && res.additional.toLowerCase() !== res.primary.toLowerCase()) {
      emailHtml += `<div class="small text-muted font-monospace" style="font-size: 0.72rem;">+ ${escapeHtml(res.additional)}</div>`;
    }
  } else {
    emailHtml = `<span class="badge bg-danger-subtle text-danger border border-danger-subtle py-1 px-2 fw-semibold" style="font-size:0.72rem;"><i class="fas fa-times-circle me-1" aria-hidden="true"></i>Keine E-Mail</span>`;
  }

  let additionalHtml = '<span class="text-muted">–</span>';
  if (res.hasAdditional) {
    additionalHtml = `<span class="font-monospace small text-secondary">${escapeHtml(res.additional)}</span>`;
  } else if (res.additional) {
    additionalHtml = `<span class="text-danger small" title="Ungültiges Format">${escapeHtml(res.additional)}</span>`;
  }

  // Kategorie & Funktion Badges
  let katHtml = '–';
  const badges = [];
  if (m._istVorstand) {
    badges.push('<span class="badge bg-info text-dark">Vorstand</span>');
  }
  if (m._kategorien && m._kategorien.length > 0) {
    m._kategorien.forEach(k => {
      badges.push(typeof mglKatBadge === 'function' ? mglKatBadge(k) : `<span class="badge bg-secondary">${escapeHtml(k)}</span>`);
    });
  } else if (m._kategorie) {
    badges.push(typeof mglKatBadge === 'function' ? mglKatBadge(m._kategorie) : `<span class="badge bg-secondary">${escapeHtml(m._kategorie)}</span>`);
  }
  if (m._istEhren && !(m._kategorien || []).includes('Ehrenmitglied')) {
    badges.push('<span class="badge bg-warning text-dark">Ehrenmitglied</span>');
  }
  if (m._istAktivOhneLizenz) {
    badges.push('<span class="badge bg-light text-secondary border" title="Im SSV als Aktiv ohne Lizenz geführt – im Verein bei Passiv eingeordnet">Aktiv o. Liz.</span>');
  }
  if (badges.length > 0) katHtml = `<div class="d-flex flex-wrap gap-1">${badges.join(' ')}</div>`;

  let statusBadge = '';
  let statusSortVal = '';
  if (!res.hasEmail) {
    statusBadge = `<span class="badge bg-danger-subtle text-danger border border-danger-subtle">Keine E-Mail</span>`;
    statusSortVal = '3_Keine E-Mail';
  } else if (res.isFallback) {
    statusBadge = `<span class="badge bg-warning-subtle text-dark border border-warning-subtle">Zweitadresse</span>`;
    statusSortVal = '2_Zweitadresse';
  } else {
    statusBadge = `<span class="badge bg-success-subtle text-success border border-success-subtle">Hauptadresse</span>`;
    statusSortVal = '1_Hauptadresse';
  }

  const rowBg = !res.hasEmail ? 'background-color: rgba(220, 53, 69, 0.03);' : (isSelected ? 'background-color: rgba(15, 58, 93, 0.02);' : '');

  return `
    <tr style="${rowBg}" class="cursor-pointer" data-id="${safePn}" data-pn="${safePn}" onclick="mailRowClick(this.dataset.pn, event)">
      <td class="text-center align-middle tk-col-check" data-col-id="check" onclick="event.stopPropagation()">
        <input type="checkbox" class="form-check-input mt-0"
               id="chk-recipient-${safePn}"
               data-pn="${safePn}"
               aria-label="${escapeHtml(displayName)} auswählen"
               ${isSelected ? 'checked' : ''}
               ${!res.hasEmail ? 'disabled' : ''}
               onchange="mailToggleSingleRecipient(this.dataset.pn, this.checked)">
      </td>
      <td class="align-middle font-monospace text-muted small tk-col-pn" data-col-id="pn" data-cell="pn">${safePn}</td>
      <td class="align-middle fw-medium text-dark text-nowrap tk-col-name" data-col-id="name" data-cell="name">${escapeHtml(displayName)}</td>
      <td class="align-middle tk-col-email" data-col-id="email" data-cell="email" data-sort-value="${escapeHtml(res.activeEmail || 'zzz')}">${emailHtml}</td>
      <td class="align-middle tk-col-additional" data-col-id="additional" data-cell="additional">${additionalHtml}</td>
      <td class="align-middle tk-col-kat" data-col-id="kat" data-cell="kat">${katHtml}</td>
      <td class="align-middle tk-col-status" data-col-id="status" data-cell="status" data-sort-value="${statusSortVal}">${statusBadge}</td>
    </tr>`;
}

function _mailDestroyPreviewTable() {
  const existing = document.getElementById('mail-recipients-table');
  if (existing && existing._tkController && typeof existing._tkController.destroy === 'function') {
    existing._tkController.destroy();
  }
}

function _mailApplyActiveSort(table) {
  if (!table) return;
  const activeTh = table.querySelector('thead th.tk-sort-asc, thead th.tk-sort-desc');
  if (!activeTh) return;
  const key = activeTh.dataset.sortKey;
  if (!key) return;
  const dirMult = activeTh.classList.contains('tk-sort-desc') ? -1 : 1;
  const tbody = table.querySelector('tbody');
  if (!tbody) return;
  const rows = Array.from(tbody.querySelectorAll('tr[data-id]'));
  if (rows.length < 2) return;
  const getVal = (row) => {
    const cell = row.querySelector(`[data-cell="${key}"]`);
    if (!cell) return '';
    return cell.dataset.sortValue !== undefined ? cell.dataset.sortValue : cell.textContent.trim();
  };
  rows.sort((a, b) => String(getVal(a)).localeCompare(String(getVal(b)), 'de-CH', { numeric: true, sensitivity: 'base' }) * dirMult);
  rows.forEach(r => tbody.appendChild(r));
}

function _mailRenderPreview() {
  const container = document.getElementById('mail-preview');
  if (!container) return;

  const candidates = _mailGetActiveCandidates();
  if (candidates.length === 0) {
    _mailDestroyPreviewTable();
    container.innerHTML = `
      <div class="d-flex flex-column align-items-center justify-content-center h-100 text-muted py-5">
        <i class="fas fa-users-rectangle fa-3x mb-3 text-secondary" aria-hidden="true"></i>
        <p class="mb-0 fw-medium">Wähle mindestens eine Gruppe links aus, um Empfänger zu laden.</p>
      </div>`;
    return;
  }

  const visible = _mailGetVisibleCandidates();
  if (visible.length === 0) {
    _mailDestroyPreviewTable();
    container.innerHTML = `
      <div class="text-center py-5 text-muted border rounded-3 bg-white">
        <i class="fas fa-filter fa-2x mb-2 text-secondary" aria-hidden="true"></i>
        <p class="mb-1">Keine Empfänger für den aktuellen Such- oder Filterbegriff gefunden.</p>
        <button type="button" class="btn btn-sm btn-link" onclick="mailClearSearch(); mailSetTableFilter('all');">Filter zurücksetzen</button>
      </div>`;
    return;
  }

  // Standardsortierung nach Nachname, Vorname
  const sorted = [...visible].sort((a, b) => {
    const na = `${a.LastName || a.last_name || ''} ${a.FirstName || a.first_name || ''}`;
    const nb = `${b.LastName || b.last_name || ''} ${b.FirstName || b.first_name || ''}`;
    return na.localeCompare(nb, 'de-CH', { numeric: true, sensitivity: 'base' });
  });

  const rowsHtml = sorted.map(_mailBuildRowHtml).join('');
  let table = document.getElementById('mail-recipients-table');

  if (!table) {
    container.innerHTML = `
      <div class="table-responsive border rounded-3 bg-white mail-table-wrap" tabindex="0" role="region" aria-label="Empfängerliste Mail-Verteiler" style="min-height: 250px; max-height: 480px; overflow-y: auto;">
        <table class="table table-hover table-sm mb-0 align-middle exclude-responsive" id="mail-recipients-table" style="font-size: 0.88rem;">
          <thead class="table-light sticky-top shadow-sm" style="z-index: 2;">
            <tr>
              <th scope="col" class="text-center align-middle py-2.5 tk-col-check" data-col-id="check" data-col-toggle="false" style="width: 44px;">
                <input type="checkbox" class="form-check-input mt-0" id="mail-master-check" onchange="mailToggleAllVisible(this.checked)" title="Alle sichtbaren an-/abwählen" aria-label="Alle sichtbaren Empfänger auswählen">
              </th>
              <th scope="col" class="align-middle py-2.5 px-3 tk-col-pn" data-col-id="pn" data-col-name="SSV-Nummer" data-col-default="hidden" data-sort-key="pn">SSV-Nr.</th>
              <th scope="col" class="align-middle py-2.5 px-3 tk-col-name" data-col-id="name" data-col-name="Name, Vorname" data-sort-key="name">Name, Vorname</th>
              <th scope="col" class="align-middle py-2.5 px-3 tk-col-email" data-col-id="email" data-col-name="E-Mail-Adresse" data-sort-key="email">E-Mail-Adresse</th>
              <th scope="col" class="align-middle py-2.5 px-3 tk-col-additional" data-col-id="additional" data-col-name="Zweitadresse" data-col-default="hidden" data-sort-key="additional">Zweitadresse</th>
              <th scope="col" class="align-middle py-2.5 px-3 tk-col-kat" data-col-id="kat" data-col-name="Kategorie & Funktion" data-sort-key="kat">Kategorie &amp; Funktion</th>
              <th scope="col" class="align-middle py-2.5 px-3 tk-col-status" data-col-id="status" data-col-name="Status" data-sort-key="status">Status</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </div>`;

    table = document.getElementById('mail-recipients-table');
    if (window.TableKit && typeof window.TableKit.initTable === 'function' && table) {
      window.TableKit.initTable(table, {
        id: 'mail_recipients',
        storagePrefix: 'tk_mail_',
        reorderable: true,
        lockedColumns: ['check'],
        resizable: true,
        minWidth: 44,
        columns: {
          check: { resizable: false, minWidth: 44, defaultWidth: 44 },
          pn: { defaultWidth: 105 },
          status: { defaultWidth: 125 }
        },
        columnToggle: {
          container: '#mail-col-toggle'
        },
        sortable: {
          initialKey: 'name',
          initialDir: 'asc',
          getValue: (row, key) => {
            const cell = row.querySelector(`[data-cell="${key}"]`);
            if (!cell) return '';
            if (cell.dataset.sortValue !== undefined) return cell.dataset.sortValue;
            return cell.textContent.trim();
          }
        },
        autoSync: true
      });
    }
    _mailBindSortableHeaders(table);
  } else {
    const tbody = table.querySelector('tbody');
    if (tbody) {
      tbody.innerHTML = rowsHtml;
      _mailApplyActiveSort(table);
    }
    if (window.TableKit && typeof window.TableKit.syncTable === 'function') {
      window.TableKit.syncTable(table);
    }
    _mailBindSortableHeaders(table);
  }

  _mailUpdateMasterCheckboxState();
}

function mailRowClick(pn, evt) {
  if (evt.target.closest('input, button, a, label')) return;
  const cb = document.getElementById(`chk-recipient-${pn}`);
  if (cb && !cb.disabled) {
    cb.checked = !cb.checked;
    mailToggleSingleRecipient(pn, cb.checked);
  }
}

function _getKatLabel(m) {
  if (m._kategorien && m._kategorien.length > 0) return m._kategorien.join(', ');
  return m._kategorie || '–';
}

// ============================================================
// EXPORT & AKTIONEN
// ============================================================
function _mailGetEffectiveEmails() {
  const candidates = _mailGetActiveCandidates();
  const selectedMembers = candidates.filter(m => _mailSelected.has(String(m.PersonNumber || m.person_number || '')));

  const rawList = [];
  selectedMembers.forEach(m => {
    rawList.push(..._mailGetMemberEmails(m));
  });

  // Deduplizieren (lowercase), aber Original-Schreibweise erhalten
  const seen = new Set();
  const deduped = [];
  rawList.forEach(email => {
    const clean = email.trim();
    const low = clean.toLowerCase();
    if (clean && !seen.has(low)) {
      seen.add(low);
      deduped.push(clean);
    }
  });

  return deduped;
}

async function _mailShowCopyFallbackModal(payload, title = 'Adressen manuell kopieren') {
  if (window.UIConfirmKit && typeof window.UIConfirmKit.prompt === 'function') {
    await window.UIConfirmKit.prompt({
      title,
      message: 'Der direkte Zugriff auf die Zwischenablage wurde blockiert. Kopiere den Text mit <strong>Strg+C</strong>:',
      defaultValue: payload,
      confirmText: 'Schliessen',
      cancelText: 'Abbrechen',
      type: 'info'
    });
  }
}

async function mailKopieren() {
  const emails = _mailGetEffectiveEmails();
  if (!emails.length) {
    if (window.UIConfirmKit) {
      await window.UIConfirmKit.alert({
        title: 'Keine E-Mail-Adressen',
        message: 'In der aktuellen Auswahl sind keine gültigen E-Mail-Adressen vorhanden.',
        type: 'warning'
      });
    }
    return;
  }

  // Für Outlook/Thunderbird/BCC Semikolon + Leerzeichen
  const payload = emails.join('; ');

  if (navigator.clipboard && navigator.clipboard.writeText) {
    try {
      await navigator.clipboard.writeText(payload);
      const el = document.getElementById('mail-copy-success');
      if (el) {
        el.innerHTML = `<i class="fas fa-check-circle fs-5 me-2"></i> <strong>${emails.length} E-Mail-Adresse(n)</strong> erfolgreich in die Zwischenablage kopiert!`;
        el.classList.remove('d-none');
        setTimeout(() => el.classList.add('d-none'), 3500);
      }
      if (typeof showSuccess === 'function') {
        showSuccess(`${emails.length} Adressen kopiert`);
      }
    } catch (_) {
      await _mailShowCopyFallbackModal(payload);
    }
  } else {
    await _mailShowCopyFallbackModal(payload);
  }
}

async function mailCopySingle(email, evt) {
  if (evt) evt.stopPropagation();
  if (!email) return;

  if (navigator.clipboard && navigator.clipboard.writeText) {
    try {
      await navigator.clipboard.writeText(email);
      if (typeof showSuccess === 'function') {
        showSuccess(`Adresse kopiert: ${email}`);
      } else {
        const el = document.getElementById('mail-copy-success');
        if (el) {
          el.innerHTML = `<i class="fas fa-check-circle fs-5 me-2"></i> Adresse <strong>${escapeHtml(email)}</strong> kopiert!`;
          el.classList.remove('d-none');
          setTimeout(() => el.classList.add('d-none'), 2500);
        }
      }
    } catch (_) {
      await _mailShowCopyFallbackModal(email, 'Adresse manuell kopieren');
    }
  } else {
    await _mailShowCopyFallbackModal(email, 'Adresse manuell kopieren');
  }
}

async function mailOpenMailto() {
  const emails = _mailGetEffectiveEmails();
  if (!emails.length) return;

  if (emails.length > 30) {
    if (window.UIConfirmKit) {
      await window.UIConfirmKit.alert({
        title: 'Zu viele Empfänger (> 30)',
        message: 'Für mehr als 30 Empfänger ist der direkte Mailto-Aufruf gesperrt. Bitte kopiere die Adressen in die Zwischenablage.',
        type: 'warning'
      });
    }
    return;
  }

  // Gemäss RFC 6068 müssen Adressen einzeln URL-kodiert und mit unkodiertem Komma getrennt werden
  const bcc = emails.map(e => encodeURIComponent(e)).join(',');
  const mailtoUrl = 'mailto:?bcc=' + bcc;

  if (mailtoUrl.length > 1950) {
    if (window.UIConfirmKit) {
      await window.UIConfirmKit.alert({
        title: 'Adresszeile zu lang',
        message: 'Die erzeugte Mailto-URL überschreitet das Limit vieler Mailprogramme (~2000 Zeichen). Bitte nutze stattdessen «Adressen kopieren».',
        type: 'warning'
      });
    }
    return;
  }

  const a = document.createElement('a');
  a.href = mailtoUrl;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => document.body.removeChild(a), 100);
}

async function mailCSV() {
  const candidates = _mailGetActiveCandidates();
  const selectedMembers = candidates.filter(m => _mailSelected.has(String(m.PersonNumber || m.person_number || '')));
  if (!selectedMembers.length) {
    if (window.UIConfirmKit) {
      await window.UIConfirmKit.alert({
        title: 'Keine Empfänger ausgewählt',
        message: 'Bitte wähle mindestens ein Mitglied aus.',
        type: 'warning'
      });
    }
    return;
  }

  const csvEsc = (val) => `"${String(val || '').replace(/"/g, '""')}"`;
  const lines = ['"Personennummer";"Nachname";"Vorname";"E-Mail";"Zweitadresse";"Kategorie";"Vorstand"'];
  selectedMembers.forEach(m => {
    const res = _mailResolveEmail(m);
    const kat = _getKatLabel(m);
    const isVo = (m._istVorstand || Number(m._aktiveFunktionenCount || 0) > 0) ? 'Ja' : 'Nein';
    const pn = m.PersonNumber || m.person_number || '';
    lines.push([
      csvEsc(pn),
      csvEsc(m.LastName || m.last_name || ''),
      csvEsc(m.FirstName || m.first_name || ''),
      csvEsc(res.activeEmail),
      csvEsc(res.additional),
      csvEsc(kat),
      csvEsc(isVo)
    ].join(';'));
  });

  const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `muhen_mail_verteiler_${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { document.body.removeChild(a); URL.revokeObjectURL(url); }, 100);
}

async function mailExcel() {
  const candidates = _mailGetActiveCandidates();
  const selectedMembers = candidates.filter(m => _mailSelected.has(String(m.PersonNumber || m.person_number || '')));
  if (!selectedMembers.length) {
    if (window.UIConfirmKit) {
      await window.UIConfirmKit.alert({
        title: 'Keine Empfänger ausgewählt',
        message: 'Bitte wähle mindestens ein Mitglied aus.',
        type: 'warning'
      });
    }
    return;
  }

  if (window.UIExportKit && typeof window.UIExportKit.dataToExcel === 'function') {
    const exportRows = selectedMembers.map(m => {
      const res = _mailResolveEmail(m);
      return {
        pn: m.PersonNumber || m.person_number || '',
        lastName: m.LastName || m.last_name || '',
        firstName: m.FirstName || m.first_name || '',
        email: res.activeEmail,
        additional: res.additional,
        kategorie: _getKatLabel(m),
        vorstand: (m._istVorstand || Number(m._aktiveFunktionenCount || 0) > 0) ? 'Ja' : 'Nein'
      };
    });
    window.UIExportKit.dataToExcel(exportRows, {
      headers: {
        pn: 'SSV-Nummer',
        lastName: 'Nachname',
        firstName: 'Vorname',
        email: 'E-Mail',
        additional: 'Zweitadresse',
        kategorie: 'Kategorie',
        vorstand: 'Vorstand'
      },
      columnWidths: [14, 22, 20, 32, 32, 22, 12],
      sheetName: 'Mail-Verteiler',
      filename: 'muhen_mail_verteiler',
      dateSuffix: true
    });
  } else {
    await mailCSV();
  }
}

// ============================================================
// POSTFACH-SCHALTER (Infomaniak <-> Gmail in mail_engine_settings)
// ============================================================
let _mailProviderState = {
  provider: null,
  sender_email: null,
  updated_at: null
};

async function loadMailProviderConfig() {
  const badge = document.getElementById('mail-provider-badge');
  const meta = document.getElementById('mail-provider-meta');
  if (!badge) return;

  try {
    const sb = (typeof window.getSupabaseClient === 'function' ? window.getSupabaseClient() : null) ||
               window.supabaseClient ||
               (typeof supabase !== 'undefined' ? supabase : null);
    if (!sb) throw new Error('Supabase-Client nicht initialisiert.');

    const { data, error } = await sb.rpc('get_mail_provider_config');
    if (error) throw new Error(error.message);

    _mailProviderState = {
      provider: data?.provider === 'gmail' ? 'gmail' : 'infomaniak',
      sender_email: data?.sender_email || (data?.provider === 'gmail' ? 'sportschuetzen.muhen@gmail.com' : 'info@sportschuetzen-muhen.ch'),
      updated_at: data?.updated_at || null
    };
    _renderMailProviderBar();
  } catch (e) {
    console.error('❌ Fehler beim Laden des Mail-Providers:', e);
    badge.className = 'badge bg-danger';
    badge.textContent = 'Fehler beim Laden';
    if (meta) {
      meta.textContent = `Status konnte nicht geladen werden: ${e.message}`;
    }
  }
}

function _renderMailProviderBar() {
  const badge = document.getElementById('mail-provider-badge');
  const meta = document.getElementById('mail-provider-meta');
  const btnInfo = document.getElementById('btn-mail-provider-infomaniak');
  const btnGmail = document.getElementById('btn-mail-provider-gmail');
  if (!badge) return;

  const isGmail = _mailProviderState.provider === 'gmail';
  const canManage = window.Perms ? (window.Perms.has('mail.manage') || window.Perms.has('*')) : true;

  if (isGmail) {
    badge.className = 'badge bg-warning text-dark';
    badge.innerHTML = `<i class="fab fa-google me-1" aria-hidden="true"></i> Aktiv: Gmail · ${escapeHtml(_mailProviderState.sender_email || 'sportschuetzen.muhen@gmail.com')}`;
  } else {
    badge.className = 'badge bg-primary';
    badge.innerHTML = `<i class="fas fa-envelope me-1" aria-hidden="true"></i> Aktiv: Infomaniak · ${escapeHtml(_mailProviderState.sender_email || 'info@sportschuetzen-muhen.ch')}`;
  }

  if (btnInfo) {
    btnInfo.className = `btn btn-sm write-protected ${!isGmail ? 'btn-primary' : 'btn-outline-secondary'}`;
    btnInfo.disabled = !canManage;
    btnInfo.setAttribute('aria-pressed', !isGmail ? 'true' : 'false');
  }
  if (btnGmail) {
    btnGmail.className = `btn btn-sm write-protected ${isGmail ? 'btn-warning text-dark fw-semibold' : 'btn-outline-secondary'}`;
    btnGmail.disabled = !canManage;
    btnGmail.setAttribute('aria-pressed', isGmail ? 'true' : 'false');
  }

  if (meta) {
    const updatedTxt = _mailProviderState.updated_at
      ? `Zuletzt aktualisiert: ${_mailFormatDateTime(_mailProviderState.updated_at)} · `
      : '';
    meta.textContent = `${updatedTxt}Gilt für alle ausgehenden Portal-, Vermietungs- & Rechnungs-Mails. Auth-Mails (Login/Passwort) laufen separat über GoTrue.`;
  }
}

async function switchMailProvider(targetProvider, btnEl = null) {
  if (targetProvider !== 'infomaniak' && targetProvider !== 'gmail') return;
  if (_mailProviderState.provider === targetProvider) return;

  if (window.Perms && !window.Perms.has('mail.manage') && !window.Perms.has('*')) {
    if (window.UIConfirmKit) {
      await window.UIConfirmKit.alert({
        title: 'Keine Berechtigung',
        message: 'Zum Umschalten des Versand-Postfachs benötigst du die Berechtigung «Mail verwalten».',
        type: 'warning'
      });
    }
    return;
  }

  const targetLabel = targetProvider === 'gmail'
    ? 'Gmail (sportschuetzen.muhen@gmail.com)'
    : 'Infomaniak (info@sportschuetzen-muhen.ch)';

  if (window.UIConfirmKit && typeof window.UIConfirmKit.confirm === 'function') {
    const confirmed = await window.UIConfirmKit.confirm({
      title: 'Versand-Postfach umschalten?',
      message: `Möchtest du alle ausgehenden Portal-, Rechnungs- und Vermietungs-Mails ab sofort über <strong>${escapeHtml(targetLabel)}</strong> versenden?<br><br><span class="text-muted small">Hinweis: Supabase Auth-Mails (Passwort-Reset / Login-Code) bleiben davon unberührt.</span>`,
      type: 'warning',
      confirmText: 'Jetzt umschalten',
      cancelText: 'Abbrechen'
    });
    if (!confirmed) return;
  }

  const runSwitch = async () => {
    const sb = (typeof window.getSupabaseClient === 'function' ? window.getSupabaseClient() : null) ||
               window.supabaseClient ||
               (typeof supabase !== 'undefined' ? supabase : null);
    if (!sb) throw new Error('Supabase-Client nicht initialisiert.');

    const { data, error } = await sb.rpc('set_mail_provider_config', { p_provider: targetProvider });
    if (error) throw new Error(error.message);

    _mailProviderState = {
      provider: data?.provider === 'gmail' ? 'gmail' : 'infomaniak',
      sender_email: data?.sender_email || (targetProvider === 'gmail' ? 'sportschuetzen.muhen@gmail.com' : 'info@sportschuetzen-muhen.ch'),
      updated_at: data?.updated_at || new Date().toISOString()
    };
    _renderMailProviderBar();

    if (typeof showSuccess === 'function') {
      showSuccess(`Versand-Postfach auf ${targetLabel} umgestellt. Du kannst den Versand direkt mit «SMTP-Test senden» prüfen.`);
    } else if (window.UIConfirmKit) {
      await window.UIConfirmKit.alert({
        title: 'Versand-Postfach umgestellt',
        message: `Ausgehende Mails werden ab sofort über <strong>${escapeHtml(targetLabel)}</strong> versendet. Du kannst das direkt über «SMTP-Test senden» prüfen.`,
        type: 'info'
      });
    }
  };

  try {
    if (btnEl && window.UIButtonKit && typeof window.UIButtonKit.withLoading === 'function') {
      await window.UIButtonKit.withLoading(btnEl, runSwitch);
    } else {
      await runSwitch();
    }
  } catch (e) {
    console.error('❌ Fehler beim Umschalten des Mail-Providers:', e);
    if (typeof showError === 'function') {
      showError(`Fehler beim Umschalten: ${e.message}`);
    } else if (window.UIConfirmKit) {
      await window.UIConfirmKit.alert({
        title: 'Umschalten fehlgeschlagen',
        message: `Das Versand-Postfach konnte nicht umgestellt werden: ${escapeHtml(e.message)}`,
        type: 'danger'
      });
    }
  }
}

window.loadMailProviderConfig = loadMailProviderConfig;
window.switchMailProvider = switchMailProvider;

// ============================================================
// MAIL-LOG (Versandprotokoll aus public.mail_logs / Supabase)
// ============================================================
let _mailLogData = [];
let _mailLogLoaded = false;

/**
 * Lädt die letzten 500 Einträge aus public.mail_logs und rendert die Tabelle.
 * @param {boolean} force – true = Cache ignorieren
 * @param {HTMLElement} [btnEl] – optionaler Auslöser-Button für Double-Submit/Loading-Schutz
 */
async function loadMailLogData(force = false, btnEl = null) {
  window.ensureMailStylesOnce();
  _mailInitTabsA11y();
  const container = document.getElementById('mail-log-container');
  if (!container) return;

  loadMailProviderConfig();

  if (_mailLogLoaded && !force) {
    filterMailLog();
    return;
  }

  const runLoad = async () => {
    container.innerHTML = `
      <div class="text-center py-5 text-muted">
        <i class="fas fa-circle-notch fa-spin fa-2x mb-3"></i><br>Lade Versandprotokoll…
      </div>`;

    try {
      const sb = (typeof window.getSupabaseClient === 'function' ? window.getSupabaseClient() : null) ||
                 window.supabaseClient ||
                 (typeof supabase !== 'undefined' ? supabase : null);
      if (!sb) throw new Error('Supabase-Client nicht initialisiert.');

      const { data, error } = await sb
        .from('mail_logs')
        .select('id,module_ref,record_id,recipient_email,recipient_name,cc_email,subject,body_snippet,status,error_message,sender_name,sender_email,has_pdf,sent_via,sent_at')
        .order('sent_at', { ascending: false })
        .limit(500);

      if (error) throw new Error(error.message);

      _mailLogData = data || [];
      _mailLogLoaded = true;

      const badge = document.getElementById('mail-log-badge');
      if (badge) {
        badge.textContent = _mailLogData.length;
        badge.classList.remove('d-none');
      }

      filterMailLog();
    } catch (e) {
      container.innerHTML = `
        <div class="alert alert-danger">
          <i class="fas fa-exclamation-triangle me-2"></i>
          <strong>Fehler:</strong> ${escapeHtml(e.message)}
        </div>`;
    }
  };

  if (btnEl && window.UIButtonKit && typeof window.UIButtonKit.withLoading === 'function') {
    await window.UIButtonKit.withLoading(btnEl, runLoad);
  } else {
    await runLoad();
  }
}

/** Filtert _mailLogData anhand der drei Filter-Controls und rendert die Tabelle. */
function filterMailLog() {
  const moduleFilter = (document.getElementById('mail-log-filter-module')?.value || '').toLowerCase();
  const statusFilter = (document.getElementById('mail-log-filter-status')?.value || '').toLowerCase();
  const search = (document.getElementById('mail-log-search')?.value || '').trim().toLowerCase();

  const filtered = _mailLogData.filter(r => {
    if (moduleFilter && String(r.module_ref || '').toLowerCase() !== moduleFilter) return false;
    if (statusFilter && String(r.status || '').toLowerCase() !== statusFilter) return false;
    if (search) {
      const hay = `${r.recipient_email || ''} ${r.recipient_name || ''} ${r.subject || ''} ${r.record_id || ''}`.toLowerCase();
      if (!hay.includes(search)) return false;
    }
    return true;
  });

  _renderMailLogTable(filtered);
}

function _mailFormatDateTime(isoStr, includeSeconds = false) {
  if (!isoStr) return '–';
  if (window.UIFormatKit && typeof window.UIFormatKit.formatDateTime === 'function') {
    const formatted = window.UIFormatKit.formatDateTime(isoStr, { seconds: includeSeconds, fallback: '–' });
    if (formatted) return formatted;
  } else if (window.UIFormatKit && typeof window.UIFormatKit.dateTime === 'function') {
    const formatted = window.UIFormatKit.dateTime(isoStr, { seconds: includeSeconds, fallback: '–' });
    if (formatted) return formatted;
  }
  const d = new Date(isoStr);
  if (isNaN(d.getTime())) return '–';
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  const base = `${dd}.${mm}.${d.getFullYear()}, ${hh}:${mi}`;
  return includeSeconds ? `${base}:${String(d.getSeconds()).padStart(2, '0')}` : base;
}

/** Rendert die gefilterten Einträge als TableKit-Tabelle. */
function _renderMailLogTable(rows) {
  const container = document.getElementById('mail-log-container');
  if (!container) return;

  if (!rows.length) {
    container.innerHTML = `
      <div class="text-center text-muted py-5">
        <i class="fas fa-inbox fa-2x mb-2" aria-hidden="true"></i><br>Keine Einträge gefunden.
      </div>`;
    return;
  }

  const tbody = rows.map(r => {
    const statusBadge = _mailLogStatusBadge(r.status);
    const modLabel = _mailLogModuleLabel(r.module_ref);
    const sentAt = _mailFormatDateTime(r.sent_at);
    const pdfIcon = r.has_pdf ? '<i class="fas fa-paperclip text-muted" aria-hidden="true" title="PDF Anhang"></i><span class="visually-hidden">PDF vorhanden</span>' : '';
    const subject = escapeHtml(r.subject || '–');
    const recipient = escapeHtml(r.recipient_email || '–');
    const name = escapeHtml(r.recipient_name || '');
    const safeId = escapeHtml(r.id);

    return `
      <tr style="cursor:pointer" data-id="${safeId}" data-log-id="${safeId}" onclick="_showMailLogDetail(this.dataset.logId)">
        <td class="align-middle text-nowrap text-muted small" data-col-id="sent_at" data-cell="sent_at" data-sort-value="${escapeHtml(r.sent_at || '')}">${escapeHtml(sentAt)}</td>
        <td class="align-middle" data-col-id="module" data-cell="module">${modLabel}</td>
        <td class="align-middle" data-col-id="recipient" data-cell="recipient">
          <div class="fw-medium">${recipient}</div>
          ${name ? `<div class="text-muted small">${name}</div>` : ''}
        </td>
        <td class="align-middle" style="max-width:300px" data-col-id="subject" data-cell="subject">
          <button type="button" class="mail-log-open-btn text-truncate" data-log-id="${safeId}" onclick="event.stopPropagation(); _showMailLogDetail(this.dataset.logId)" aria-label="Details zu Mail «${subject}» an ${recipient} anzeigen">${subject}</button>
          ${r.record_id ? `<span class="badge bg-light text-dark border small">${escapeHtml(r.record_id)}</span>` : ''}
        </td>
        <td class="align-middle text-center" data-col-id="pdf" data-cell="pdf" data-sort-value="${r.has_pdf ? '1' : '0'}">${pdfIcon}</td>
        <td class="align-middle" data-col-id="status" data-cell="status">${statusBadge}</td>
      </tr>`;
  }).join('');

  container.innerHTML = `
    <div id="mail-log-count" class="text-muted small mb-2" role="status" aria-live="polite">${rows.length} Einträge</div>
    <div class="table-responsive border rounded-3 bg-white mail-table-wrap" tabindex="0" role="region" aria-label="Mail-Versandprotokoll">
      <table class="table table-hover table-sm mb-0 align-middle exclude-responsive" id="mail-log-table" style="font-size:0.875rem">
        <thead class="table-light">
          <tr>
            <th scope="col" data-col-id="sent_at" data-sort-key="sent_at">Datum</th>
            <th scope="col" data-col-id="module" data-sort-key="module">Modul</th>
            <th scope="col" data-col-id="recipient" data-sort-key="recipient">Empfänger</th>
            <th scope="col" data-col-id="subject" data-sort-key="subject">Betreff / Ref.</th>
            <th scope="col" class="text-center" data-col-id="pdf" data-sort-key="pdf"><i class="fas fa-paperclip" aria-hidden="true" title="PDF-Anhang"></i><span class="visually-hidden">PDF-Anhang</span></th>
            <th scope="col" data-col-id="status" data-sort-key="status">Status</th>
          </tr>
        </thead>
        <tbody>${tbody}</tbody>
      </table>
    </div>`;

  if (window.TableKit && typeof window.TableKit.initTable === 'function') {
    window.TableKit.initTable('#mail-log-table', {
      id: 'mail_log',
      storagePrefix: 'tk_mail_',
      reorderable: false,
      resizable: true,
      sortable: {
        getValue: (row, key) => {
          const cell = row.querySelector(`[data-cell="${key}"]`);
          if (!cell) return '';
          if (cell.dataset.sortValue !== undefined) return cell.dataset.sortValue;
          return cell.textContent.trim();
        }
      },
      autoSync: false
    });
  }
  _mailBindSortableHeaders(document.getElementById('mail-log-table'));
}

/** Zeigt Detailansicht eines Log-Eintrags (Klick auf Zeile). */
function _showMailLogDetail(itemOrId) {
  let r = null;
  if (typeof itemOrId === 'string') {
    r = _mailLogData.find(x => String(x.id) === itemOrId);
    if (!r) {
      try { r = JSON.parse(itemOrId); } catch (_) { r = null; }
    }
  } else if (itemOrId && typeof itemOrId === 'object') {
    r = itemOrId;
  }
  if (!r) return;

  const sentAt = _mailFormatDateTime(r.sent_at, true);
  const recipientDisplay = escapeHtml(r.recipient_email || '–') +
    (r.recipient_name ? ` (${escapeHtml(r.recipient_name)})` : '');

  const rows = [
    ['Datum',       escapeHtml(sentAt)],
    ['Modul',       escapeHtml(r.module_ref || '–')],
    ['Referenz-ID', escapeHtml(r.record_id || '–')],
    ['Empfänger',   recipientDisplay],
    ['CC',          escapeHtml(r.cc_email || '–')],
    ['Betreff',     escapeHtml(r.subject || '–')],
    ['Status',      _mailLogStatusBadge(r.status)],
    ['Absender',      escapeHtml(r.sender_name || '–')],
    ['Absender-Mail', escapeHtml(r.sender_email || '–')],
    ['Versandweg',    escapeHtml(r.sent_via || '–')],
    ['PDF-Anhang',  r.has_pdf ? '✅ Ja' : '–'],
    ['Vorschau',    r.body_snippet ? `<pre class="mb-0 p-2 bg-light rounded border" style="white-space:pre-wrap;font-size:0.8rem;max-height:200px;overflow:auto">${escapeHtml(r.body_snippet)}</pre>` : '–'],
    ...(r.error_message ? [['Fehlermeldung', `<span class="text-danger">${escapeHtml(r.error_message)}</span>`]] : [])
  ];

  const tableRows = rows.map(([k, v]) =>
    `<tr><th scope="row" class="text-muted fw-normal">${escapeHtml(k)}</th><td>${v}</td></tr>`
  ).join('');

  // Modal dynamisch erzeugen oder wiederverwenden
  let modal = document.getElementById('mail-log-detail-modal');
  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'mail-log-detail-modal';
    modal.className = 'modal fade';
    modal.tabIndex = -1;
    modal.setAttribute('aria-hidden', 'true');
    modal.setAttribute('aria-labelledby', 'mailLogDetailModalTitle');
    modal.innerHTML = `
      <div class="modal-dialog modal-lg modal-dialog-centered modal-dialog-scrollable">
        <div class="modal-content">
          <div class="modal-header">
            <h5 class="modal-title" id="mailLogDetailModalTitle"><i class="fas fa-envelope me-2" aria-hidden="true"></i>Mail-Log Detail</h5>
            <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Schliessen"></button>
          </div>
          <div class="modal-body" id="mail-log-detail-body"></div>
          <div class="modal-footer">
            <button type="button" class="btn btn-secondary" data-bs-dismiss="modal">Schliessen</button>
          </div>
        </div>
      </div>`;
    document.body.appendChild(modal);
  }

  document.getElementById('mail-log-detail-body').innerHTML =
    `<div class="table-responsive mail-detail-table-wrap"><table class="table table-sm table-borderless mb-0 exclude-responsive mail-detail-table">${tableRows}</table></div>`;

  bootstrap.Modal.getOrCreateInstance(modal).show();
}

/** Gibt ein farbiges Badge für den Mail-Status zurück. */
function _mailLogStatusBadge(status) {
  const map = {
    'gesendet':  '<span class="badge bg-success">✅ Gesendet</span>',
    'fehler':    '<span class="badge bg-danger">❌ Fehler</span>',
    'simuliert': '<span class="badge bg-warning text-dark">🧪 Simuliert</span>'
  };
  return map[status] || `<span class="badge bg-secondary">${escapeHtml(status || '–')}</span>`;
}

/** Gibt ein Emoji-Label für das Herkunftsmodul zurück. */
function _mailLogModuleLabel(ref) {
  const map = {
    'rechnung':            '💶 Rechnung',
    'mietvertrag':         '🏠 Mietvertrag',
    'jahresbeitrag':       '📋 Jahresbeitrag',
    'mahnung':             '⚠️ Mahnung',
    'anlasse':             '📅 Anlässe',
    'vermietung':          '🔑 Vermietung',
    'vermietung_test':     '🧪 Vermietung-Test',
    'mitglieder':          '👥 Mitglieder',
    'gv':                  '🏛️ GV',
    'manager':             '🎯 Manager',
    'jahresmeisterschaft': '🏅 Jahresmeisterschaft',
    'umfragen':            '📊 Umfragen',
    'kontakt':             '📬 Website-Kontakt',
    'auth':                '🔐 Auth',
    'logins':              '🪪 Logins',
    'ai_system':           '🤖 KI-System',
    'system_test':         '🧪 System-Test',
    'allgemein':           '✉️ Allgemein',
    'sonstige':            '📁 Sonstige',
    'unbekannt':           '❓ Unbekannt'
  };
  return map[ref] || escapeHtml(ref || '–');
}
