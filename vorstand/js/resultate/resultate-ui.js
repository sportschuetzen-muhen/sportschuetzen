// vorstand/js/resultate/resultate-ui.js
// =========================================================
//  RESULTATE (Mannschaft & G & G) - UI Rendering & Clean UX
//  Native Supabase Architecture mit Multi-Wettbewerbs-Support,
//  Runden-Filterung (Pills), Kompakt-Matrix & Aktionen-Dropdown
// =========================================================

async function loadResultateData(force = false) {
  ensureResultateShell();

  if (!force && resultateState.rows.length > 0 && document.getElementById('resultate-app')) {
    console.log("⚡ loadResultateData: Lade aus lokalem Cache...");
    return Promise.resolve();
  }

  setStatus("Lade…", false);
  renderLoading();

  const supa = getResultateSupabaseClient();
  const contestType = window._resultateContestType || "mannschaft";

  // 1. ZUERST SUPABASE PRÜFEN
  if (supa) {
    try {
      // Aktive Saison beim allerersten Laden aus contest_seasons / get_active_season_info holen (kein Datums-Auto-Sprung!)
      if (!window._resultateYearInitialized) {
        const { data: infoData } = await supa.rpc('get_active_season_info');
        const cInfo = infoData?.contests?.[contestType];
        const resolvedYear = cInfo?.active_year || cInfo?.latest_archived_year || infoData?.default_active_year || new Date().getFullYear();
        window._resultateYear = Number(resolvedYear);
        window._resultateYearInitialized = true;
      }

      const year = window._resultateYear || new Date().getFullYear();
      console.log(`📡 [Supabase] Lade Resultate für ${contestType} (${year})...`);
      
      // Parallel: Saison-Metadaten, JM-Version, Resultate, aktive Mitglieder, Teams
      const [seasonsMetaRes, jmMetaRes, resResult, membersResult, teamsResult, yearsResult] = await Promise.allSettled([
        supa.from('contest_seasons').select('*').eq('contest_type', contestType).order('year', { ascending: false }),
        supa.from('jm_seasons').select('jahr, season_year, jm_version, is_archived').eq('jahr', 'current').maybeSingle(),
        supa.from('contest_results').select('*').eq('contest_type', contestType).eq('year', year),
        supa.from('members').select('person_number, first_name, last_name, address_number, primary_email').eq('is_active', true),
        supa.from('contest_teams').select('team_name').eq('contest_type', contestType).eq('year', year).order('sort_order'),
        supa.from('contest_results').select('year').eq('contest_type', contestType)
      ]);

      const supaSeasonsMeta = (seasonsMetaRes.status === 'fulfilled' && !seasonsMetaRes.value.error) ? (seasonsMetaRes.value.data || []) : [];
      const supaJmMeta = (jmMetaRes.status === 'fulfilled' && !jmMetaRes.value.error) ? (jmMetaRes.value.data || null) : null;
      const supaRows = (resResult.status === 'fulfilled' && !resResult.value.error) ? (resResult.value.data || []) : null;
      const supaMembers = (membersResult.status === 'fulfilled' && !membersResult.value.error) ? (membersResult.value.data || []) : [];
      const supaTeams = (teamsResult.status === 'fulfilled' && !teamsResult.value.error) ? (teamsResult.value.data || []).map(t => t.team_name) : [];
      const supaYears = (yearsResult.status === 'fulfilled' && !yearsResult.value.error) ? (yearsResult.value.data || []) : [];

      if (supaRows !== null) {
        window._resultateIsSupabase = true;
        console.log(`✅ [Supabase] ${supaRows.length} Resultate-Zeilen geladen für ${contestType}.`);

        // Saison-Metadaten aufbauen
        const metaMap = {};
        supaSeasonsMeta.forEach(s => { metaMap[Number(s.year)] = s; });
        resultateState.seasonsMeta = metaMap;

        const currentMeta = metaMap[Number(year)] || null;
        resultateState.seasonStatus = currentMeta ? currentMeta.status : 'missing';
        resultateState.resultsVersion = currentMeta ? currentMeta.results_version : null;
        resultateState.setupVersion = currentMeta ? currentMeta.setup_version : null;
        resultateState.jmVersion = supaJmMeta ? supaJmMeta.jm_version : null;
        resultateState.jmSeasonYear = supaJmMeta ? supaJmMeta.season_year : null;

        // Aktives Admin-Korrekturfenster prüfen (falls archiviert)
        if (resultateState.seasonStatus === 'archived' && window.SeasonGuardUI) {
          resultateState.activeCorrectionWindow = await window.SeasonGuardUI.getActiveWindow('resultate', contestType, year);
        } else {
          resultateState.activeCorrectionWindow = null;
        }

        // Verfügbare Jahre primär aus contest_seasons + ergänzend aus contest_results
        const yearSet = new Set();
        supaSeasonsMeta.forEach(s => { if (s.year) yearSet.add(Number(s.year)); });
        supaYears.forEach(y => {
          const n = parseInt(y.year, 10);
          if (!isNaN(n)) yearSet.add(n);
        });
        const distinctYears = [...yearSet].sort((a, b) => b - a);
        if (distinctYears.length === 0) distinctYears.push(Number(year));
        resultateState.availableYears = distinctYears;

        resultateState.members = supaMembers.map(m => ({
          id: String(m.person_number),
          vorname: m.first_name || "",
          nachname: m.last_name || "",
          address_number: m.address_number || "",
          email: m.primary_email || ""
        }));

        resultateState.rows = supaRows.map(r => mapContestResultFromSupabase(r));
        if (contestType === 'gruppe') {
          resultateState.rows.sort((a, b) => {
            const stA = (a.stellung || 'liegend').toLowerCase();
            const stB = (b.stellung || 'liegend').toLowerCase();
            if (stA !== stB) return stA === 'liegend' ? -1 : 1;
            return (a.name || '').localeCompare(b.name || '', 'de');
          });
        }
        resultateState.teams = buildTeamsList(supaTeams, resultateState.rows);
        resultateState.isDirty = false;
        window._resultateOriginalRows = JSON.parse(JSON.stringify(resultateState.rows));

        ensureResultateShell(true);
        updateYearSelectorUI();
        renderUI();
        updateBackendBadge();
        setStatus("Alles geladen", false);
        updateResultateSaveButtonState(false);
        if (window.ResultMailInbox && typeof window.ResultMailInbox.refreshBadge === 'function') {
          window.ResultMailInbox.refreshBadge();
        }
        if (window.OfficialRankingsUI && typeof window.OfficialRankingsUI.refreshBadge === 'function') {
          window.OfficialRankingsUI.refreshBadge();
        }
        return;
      }
      throw new Error("Supabase Resultate-Abfrage fehlgeschlagen");
    } catch (supaErr) {
      console.error("❌ [Supabase] Fehler beim Laden der Resultate:", supaErr);
      const wrap = document.getElementById("resultate-wrap");
      if (wrap) wrap.innerHTML = `<div class="alert alert-danger shadow-sm">
        <i class="fas fa-exclamation-triangle me-2"></i>
        <strong>Fehler:</strong> Resultate konnten nicht aus Supabase geladen werden: ${escapeHtml(supaErr.message || String(supaErr))}
      </div>`;
      setStatus("Fehler", false);
    }
  } else {
    const wrap = document.getElementById("resultate-wrap");
    if (wrap) wrap.innerHTML = `<div class="alert alert-danger shadow-sm">
      <i class="fas fa-exclamation-triangle me-2"></i>
      <strong>Konfigurationsfehler:</strong> Supabase Client ist nicht initialisiert.
    </div>`;
    setStatus("Fehler", false);
  }
}
window.loadResultateData = loadResultateData;

function updateBackendBadge() {
  const badge = document.getElementById("resultate-backend-badge");
  if (badge) badge.remove();
}

async function switchResultateContest(type) {
  if (resultateState.isDirty) {
    const ok = await UIConfirmKit.confirm({
      title: 'Ungespeicherte Änderungen',
      message: 'Du hast ungespeicherte Änderungen. Möchtest du wirklich den Wettbewerb wechseln?',
      type: 'warning',
      confirmText: 'Wechseln'
    });
    if (!ok) return;
  }
  window._resultateContestType = type;
  window._resultateActiveRound = "all"; // Reset round filter
  if (type === 'grenzland' && window._resultateViewMode === 'ssv') {
    window._resultateViewMode = 'cards';
  }
  resultateState.rows = [];
  ensureResultateShell(true);
  loadResultateData(true);
}
window.switchResultateContest = switchResultateContest;

async function onResultateYearChange(yearVal) {
  if (resultateState.isDirty) {
    const ok = await UIConfirmKit.confirm({
      title: 'Ungespeicherte Änderungen',
      message: 'Du hast ungespeicherte Änderungen. Möchtest du wirklich die Saison wechseln?',
      type: 'warning',
      confirmText: 'Wechseln'
    });
    if (!ok) {
      const sel = document.getElementById('resultate-year-select');
      if (sel) sel.value = String(window._resultateYear);
      return;
    }
  }
  window._resultateYear = parseInt(yearVal, 10) || new Date().getFullYear();
  window._resultateYearInitialized = true;
  resultateState.rows = [];
  ensureResultateShell(true);
  await loadResultateData(true);
}
window.onResultateYearChange = onResultateYearChange;

function setResultateRoundFilter(filterKey) {
  window._resultateActiveRound = filterKey;
  window._resultateViewMode = "cards";
  renderUI();
}
window.setResultateRoundFilter = setResultateRoundFilter;

function setResultateViewMode(mode) {
  window._resultateViewMode = mode;
  renderUI();
}
window.setResultateViewMode = setResultateViewMode;

function isResultateWriteLocked() {
  const status = resultateState.seasonStatus || 'missing';
  if (status === 'missing') return true;
  if (status === 'archived') {
    return !resultateState.activeCorrectionWindow;
  }
  return false;
}
window.isResultateWriteLocked = isResultateWriteLocked;

function isResultateScoreInputLocked() {
  const status = resultateState.seasonStatus || 'missing';
  if (status === 'preparation') return true;
  return isResultateWriteLocked();
}
window.isResultateScoreInputLocked = isResultateScoreInputLocked;

function updateYearSelectorUI() {
  const sel = document.getElementById("resultate-year-select");
  if (!sel) return;

  const years = resultateState.availableYears && resultateState.availableYears.length > 0
    ? resultateState.availableYears
    : [window._resultateYear || new Date().getFullYear()];

  const activeY = Number(window._resultateYear);
  const metaMap = resultateState.seasonsMeta || {};

  sel.innerHTML = years.map(y => {
    const meta = metaMap[Number(y)];
    let suffix = '';
    if (meta?.status === 'active') suffix = ' (Aktiv)';
    else if (meta?.status === 'preparation') suffix = ' (Vorbereitung)';
    else if (meta?.status === 'archived') suffix = ' (Archiv)';
    else suffix = ' (Ohne Status)';
    const isSel = (Number(y) === activeY);
    return `<option value="${y}" ${isSel ? 'selected' : ''}>${y}${suffix}</option>`;
  }).join('');
}

function ensureResultateShell(forceRebuild = false) {
  const host = document.getElementById("resultate-container");
  if (!host) return;

  if (!forceRebuild && document.getElementById("resultate-app")) return;

  injectStylesOnce();

  const baseCanWrite = typeof hasWriteAccess === 'function' ? hasWriteAccess('resultate') : true;
  const seasonStatus = resultateState.seasonStatus || 'active';
  const canWrite = baseCanWrite && !isResultateWriteLocked();
  const canWriteScores = baseCanWrite && !isResultateScoreInputLocked();
  const currentContest = window._resultateContestType || "mannschaft";
  const limit = getContestLimit(currentContest);
  const activeYear = window._resultateYear || new Date().getFullYear();
  const isArchived = seasonStatus === 'archived';
  const isPrep = seasonStatus === 'preparation';
  const isMissing = seasonStatus === 'missing';
  const isActiveSeason = seasonStatus === 'active';

  const allMetaEntries = Object.values(resultateState.seasonsMeta || {});
  const existingPrepMeta = allMetaEntries.find(m => m && m.status === 'preparation') || null;
  const existingActiveMeta = allMetaEntries.find(m => m && m.status === 'active') || null;
  const allMetaYears = allMetaEntries.map(m => Number(m?.year)).filter(y => !isNaN(y) && y > 0);
  const nextPrepYear = Math.max(new Date().getFullYear(), Number(activeYear) || 0, ...allMetaYears) + 1;
  const canShowPrepare = !existingPrepMeta;
  const canShowArchive = isActiveSeason;
  const canShowActivate = isPrep;
  const activateBlockedByYear = (isPrep && existingActiveMeta && Number(existingActiveMeta.year) !== Number(activeYear))
    ? Number(existingActiveMeta.year)
    : null;
  const hasTopActionItems = Boolean(
    (canWriteScores && (currentContest === 'gruppe' || currentContest === 'mannschaft' || currentContest === 'grenzland')) ||
    canWrite ||
    (baseCanWrite && (currentContest === 'mannschaft' || currentContest === 'gruppe'))
  );
  const hasSeasonActionItems = canShowPrepare || canShowArchive || canShowActivate;
  const showActionsDropdown = baseCanWrite && (hasTopActionItems || hasSeasonActionItems);

  const statusBadgeHtml = isArchived
    ? '<span class="badge bg-secondary-subtle text-secondary border"><i class="fas fa-archive me-1"></i>Archiv</span>'
    : (isPrep
      ? '<span class="badge bg-warning-subtle text-warning-emphasis border border-warning-subtle"><i class="fas fa-clock me-1"></i>Vorbereitung</span>'
      : (isMissing
        ? '<span class="badge bg-danger-subtle text-danger border border-danger-subtle"><i class="fas fa-exclamation-triangle me-1"></i>Ohne Status</span>'
        : '<span class="badge bg-success-subtle text-success border border-success-subtle"><i class="fas fa-check-circle me-1"></i>Aktiv</span>'));

  const guardBannerHtml = window.SeasonGuardUI
    ? window.SeasonGuardUI.renderBannerHtml({
        status: seasonStatus,
        isArchived,
        activeWindow: resultateState.activeCorrectionWindow,
        moduleName: 'resultate',
        contestType: currentContest,
        year: activeYear,
        unlockFnCall: `openResultateCorrectionWindow()`,
        lockFnCall: `closeResultateCorrectionWindow()`
      })
    : '';

  let subtitle = "";
  let contestBadge = "";
  if (currentContest === "mannschaft") {
    contestBadge = "👥 Mannschaft (SMM)";
    subtitle = `7 Runden à 200 Pkt. Limit: max. ${limit} Schützen/Team.`;
  } else if (currentContest === "gruppe") {
    contestBadge = "🎯 Gruppe (SGM)";
    subtitle = `3 Runden à 2 Passen (P1+P2 à 100 Pkt). Limit: ${limit} Schützen (3 Liegend, 2 Kniend).`;
  } else {
    contestBadge = "🛡️ Grenzland";
    subtitle = `3 Runden à 100 Pkt. Limit: ${limit} Schützen/Team (Pool unbegrenzt).`;
  }

  host.innerHTML = `
    <div id="resultate-app">
      <!-- 1. HEADER-TOOLBAR MIT WETTBEWERB, SAISON & AKTIONEN -->
      <div class="resultate-header-bar d-flex justify-content-between align-items-center mb-3 sticky-top bg-white p-2.5 shadow-sm rounded-3 border" style="z-index: 600;">
        <div class="resultate-header-left d-flex align-items-center gap-3 flex-wrap">
          <div>
            <div class="d-flex align-items-center gap-2 flex-wrap">
              <h4 class="m-0 fw-bold resultate-title">🏁 Resultate</h4>
              <span class="badge bg-primary-subtle text-primary border">${contestBadge}</span>
              ${statusBadgeHtml}
            </div>
            <div class="small text-muted mt-0.5">${subtitle}</div>
          </div>

          <!-- Wettbewerbs-Auswahl Pills -->
          <div class="btn-group btn-group-sm resultate-contest-tabs" role="group" aria-label="Wettbewerb wählen">
            <button type="button" class="btn btn-outline-primary ${currentContest === 'mannschaft' ? 'active fw-bold' : ''}" onclick="switchResultateContest('mannschaft')">👥 Mannschaft<span id="resultate-tab-badge-mannschaft" class="badge rounded-pill bg-danger ms-1 d-none">0</span></button>
            <button type="button" class="btn btn-outline-primary ${currentContest === 'gruppe' ? 'active fw-bold' : ''}" onclick="switchResultateContest('gruppe')">🎯 Gruppe<span id="resultate-tab-badge-gruppe" class="badge rounded-pill bg-danger ms-1 d-none">0</span></button>
            <button type="button" class="btn btn-outline-primary ${currentContest === 'grenzland' ? 'active fw-bold' : ''}" onclick="switchResultateContest('grenzland')">🛡️ Grenzland</button>
          </div>

          <!-- Saison / Jahr Selector -->
          <div class="resultate-season-wrap d-flex align-items-center gap-1.5 ms-1">
            <label for="resultate-year-select" class="small text-muted fw-semibold mb-0">Saison:</label>
            <select id="resultate-year-select" class="form-select form-select-sm" style="width: auto; min-width: 125px;" onchange="onResultateYearChange(this.value)">
              <option value="${activeYear}">${activeYear}</option>
            </select>
          </div>
        </div>

        <!-- Rechte Werkzeugleiste (Mail-Inbox + Aktionen-Dropdown + SaveButtonKit) -->
        <div class="resultate-header-actions d-flex gap-2 flex-wrap align-items-center">
          <button id="btn-resultate-mail-inbox" class="btn btn-outline-primary btn-sm position-relative fw-semibold" type="button" onclick="window.ResultMailInbox && window.ResultMailInbox.openModal('resultate')" title="Automatisch empfangene Resultate-Mails prüfen">
            <i class="fas fa-envelope-open-text me-1"></i>Mail-Inbox
            <span id="resultate-mail-inbox-badge" class="position-absolute top-0 start-100 translate-middle badge rounded-pill bg-danger d-none">0</span>
          </button>
          ${showActionsDropdown ? `
            <!-- Dropdown: Aktionen -->
            <div class="dropdown">
              <button class="btn btn-outline-primary btn-sm dropdown-toggle fw-semibold" type="button" id="resultateActionsDropdown" data-bs-toggle="dropdown" aria-expanded="false">
                <i class="fas fa-bolt me-1"></i>Aktionen
              </button>
              <ul class="dropdown-menu dropdown-menu-end shadow-sm border-0 rounded-3" aria-labelledby="resultateActionsDropdown">
                ${canWriteScores && currentContest === 'gruppe' ? `
                  <li><a class="dropdown-item fw-bold text-success" href="#" onclick="triggerSgmExcelImport(); return false;">
                    <i class="fas fa-file-excel me-2"></i>SGM Standblatt importieren (Excel)
                  </a></li>
                  <li><hr class="dropdown-divider"></li>
                ` : ''}
                ${canWriteScores && currentContest === 'mannschaft' ? `
                  <li><a class="dropdown-item fw-bold text-success" href="#" onclick="window.SMMImportEngine.triggerUpload('resultate'); return false;">
                    <i class="fas fa-file-import me-2"></i>SMM Standblatt importieren (PDF / Excel)
                  </a></li>
                  <li><a class="dropdown-item" href="#" onclick="syncJmToContestMannschaftAction(); return false;">
                    <i class="fas fa-sync-alt text-primary me-2"></i>Aus Jahresmeisterschaft synchronisieren (nur Punkte)
                  </a></li>
                  <li><hr class="dropdown-divider"></li>
                ` : ''}
                ${canWriteScores && currentContest === 'grenzland' ? `
                  <li><a class="dropdown-item fw-bold text-success" href="#" onclick="triggerGrenzlandPdfImport(); return false;">
                    <i class="fas fa-file-pdf me-2"></i>Grenzland Rangliste importieren (PDF)
                  </a></li>
                  <li><hr class="dropdown-divider"></li>
                ` : ''}
                ${canWrite ? `
                  <li><a class="dropdown-item" href="#" title="Übernimmt die im Team Manager für ${activeYear} eingeteilten Teams &amp; Schützen (ohne Punkte). Falls dort noch nichts gespeichert ist, kannst du aus dem Vorjahr übernehmen oder leer starten." onclick="syncSetupToResultate(); return false;">
                    <i class="fas fa-users-cog text-info me-2"></i>Aus Team-Setup übernehmen (Teams synchronisieren)
                  </a></li>
                ` : ''}
                ${canWriteScores ? `
                  <li><a class="dropdown-item" href="#" onclick="openResultateOcrModal(); return false;">
                    <i class="fas fa-camera text-warning me-2"></i>KI-Standblattfoto einlesen (OCR)
                  </a></li>
                ` : ''}
                ${baseCanWrite && (currentContest === 'mannschaft' || currentContest === 'gruppe') ? `
                  <li><hr class="dropdown-divider"></li>
                  <li><a class="dropdown-item" href="#" onclick="window.OfficialRankingsUI && window.OfficialRankingsUI.openUploadModal(); return false;">
                    <i class="fas fa-file-pdf text-danger me-2"></i>Offizielle SSV-Rangliste hochladen (PDF)
                  </a></li>
                  <li><a class="dropdown-item" href="#" onclick="window.OfficialRankingsUI && window.OfficialRankingsUI.openSyncModal(); return false;">
                    <i class="fas fa-sync-alt text-primary me-2"></i>SSV-Ranglisten jetzt abrufen
                  </a></li>
                ` : ''}
                ${hasTopActionItems && hasSeasonActionItems ? `<li><hr class="dropdown-divider"></li>` : ''}
                ${canShowPrepare ? `
                  <li title="Legt die nächste Saison (${nextPrepYear}) im Status Vorbereitung an – die laufende Saison bleibt unverändert aktiv."><a class="dropdown-item text-primary" href="#" onclick="openInitContestSeasonModal(); return false;">
                    <i class="fas fa-calendar-plus me-2"></i>Neue Saison ${nextPrepYear} vorbereiten…
                  </a></li>
                ` : ''}
                ${canShowArchive ? `
                  <li title="Schliesst Saison ${activeYear} ab und setzt sie auf schreibgeschützt – Voraussetzung, bevor du danach die vorbereitete Folgesaison aktivierst."><a class="dropdown-item text-danger" href="#" onclick="archiveCurrentContestSeasonAction(); return false;">
                    <i class="fas fa-lock me-2"></i>Saison ${activeYear} archivieren (schreibschützen)…
                  </a></li>
                ` : ''}
                ${canShowActivate ? (activateBlockedByYear ? `
                  <li title="Noch gesperrt: Wechsle zuerst auf Saison ${activateBlockedByYear} und archiviere sie, bevor du ${activeYear} aktivierst."><span class="dropdown-item disabled text-muted" style="pointer-events: none;">
                    <i class="fas fa-rocket me-2"></i>Vorbereitete Saison ${activeYear} aktivieren… <small>(zuerst ${activateBlockedByYear} archivieren)</small>
                  </span></li>
                ` : `
                  <li title="Schaltet ${activeYear} für Portal, Website und App live. Tipp: Teams am besten vorher im Team Manager für ${activeYear} festlegen (sonst startet die Saison leer – bei Grenzland auch später per PDF-Import möglich)."><a class="dropdown-item text-success fw-bold" href="#" onclick="activateCurrentContestSeasonAction(); return false;">
                    <i class="fas fa-rocket me-2"></i>Vorbereitete Saison ${activeYear} aktivieren…
                  </a></li>
                `) : ''}
              </ul>
            </div>

            ${canWrite ? `
              <!-- Modal Trigger: Schütze hinzufügen -->
              <button class="btn btn-outline-success btn-sm fw-semibold" onclick="openAddShooterModal()" title="Neuen Schützen aus Mitgliederliste erfassen">
                <i class="fas fa-user-plus me-1"></i>+ Schütze
              </button>
            ` : ''}
          ` : (baseCanWrite && canWrite ? `
            <!-- Modal Trigger: Schütze hinzufügen -->
            <button class="btn btn-outline-success btn-sm fw-semibold" onclick="openAddShooterModal()" title="Neuen Schützen aus Mitgliederliste erfassen">
              <i class="fas fa-user-plus me-1"></i>+ Schütze
            </button>
          ` : '')}

          ${canWrite ? `<button id="btn-save-resultate" class="btn btn-sm btn-outline-secondary write-protected" disabled onclick="saveResultateData()">💾 Gespeichert</button>` : ''}
        </div>
      </div>

      <!-- 1b. ARCHIV- / VORBEREITUNGS- / KORREKTURFENSTER-BANNER -->
      <div id="resultate-guard-banner">${guardBannerHtml}</div>

      <!-- 2. RUNDEN-SUB-NAVIGATION & ANSICHTS-UMSCHALTER -->
      <div id="resultate-round-nav" class="d-flex justify-content-between align-items-center mb-3 flex-wrap gap-2 bg-light p-2 rounded-3 border">
        <!-- Rendered in renderRoundNavigation() -->
      </div>

      <!-- 3. STATUS-MELDUNG -->
      <div id="resultate-status" class="small text-muted mb-2 ps-1"></div>

      <!-- 4. HAUPT-INHALT -->
      <div class="card shadow-sm border-0">
        <div class="card-body p-2 p-md-3">
          <div id="resultate-wrap"></div>
        </div>
      </div>

      <!-- 5. MODAL: SCHÜTZE HINZUFÜGEN (SCHLANK & KOMPAKT) -->
      <div class="modal fade" id="modal-add-resultate-shooter" tabindex="-1" aria-labelledby="modalAddShooterLabel" aria-hidden="true">
        <div class="modal-dialog modal-dialog-centered">
          <div class="modal-content border-0 rounded-4 shadow">
            <div class="modal-header bg-primary text-white border-0 py-3 rounded-top-4">
              <h5 class="modal-title fw-bold" id="modalAddShooterLabel"><i class="fas fa-user-plus me-2"></i>Schütze zu ${escapeHtml(contestBadge)} hinzufügen</h5>
              <button type="button" class="btn-close btn-close-white" data-bs-dismiss="modal" aria-label="Close"></button>
            </div>
            <div class="modal-body p-4">
              <div class="mb-3">
                <label for="new-member-select" class="form-label fw-bold small text-muted">Mitglied wählen</label>
                <select id="new-member-select" class="form-select">
                  <option value="">— Mitglied wählen —</option>
                </select>
                <div id="avail-count" class="form-text text-muted small mt-1"></div>
              </div>

              ${currentContest === 'gruppe' ? `
              <div class="mb-3">
                <label for="new-start-stellung" class="form-label fw-bold small text-muted">Schiessstellung</label>
                <select id="new-start-stellung" class="form-select">
                  <option value="liegend">🛌 Liegend</option>
                  <option value="kniend">🧎 Kniend</option>
                </select>
              </div>
              ` : ''}

              <div class="row g-2 mb-3">
                <div class="col-6">
                  <label for="new-start-round" class="form-label fw-bold small text-muted">Start ab Runde</label>
                  <select id="new-start-round" class="form-select">
                    <option value="r1">Runde 1</option>
                    <option value="r2">Runde 2</option>
                    <option value="r3">Runde 3</option>
                    ${currentContest === 'mannschaft' ? `
                      <option value="r4">Runde 4</option>
                      <option value="r5">Runde 5</option>
                      <option value="r6">Runde 6</option>
                      <option value="r7">Runde 7</option>
                    ` : ''}
                  </select>
                </div>
                <div class="col-6">
                  <label for="new-start-team" class="form-label fw-bold small text-muted">Zuteilung / Team</label>
                  <select id="new-start-team" class="form-select">
                    <option value="">— Team wählen —</option>
                  </select>
                </div>
              </div>
            </div>
            <div class="modal-footer border-0 p-3 bg-light rounded-bottom-4">
              <button type="button" class="btn btn-outline-secondary" data-bs-dismiss="modal">Abbrechen</button>
              <button type="button" class="btn btn-primary fw-bold" onclick="confirmAddSelectedMember()">
                <i class="fas fa-check me-1"></i>Hinzufügen
              </button>
            </div>
          </div>
        </div>
      </div>

      <!-- 6. MODAL: KI OCR BILDERKENNUNG -->
      <div class="modal fade" id="resultate-ocr-modal" tabindex="-1" aria-labelledby="resultateOcrModalLabel" aria-hidden="true">
        <div class="modal-dialog modal-lg modal-dialog-centered">
          <div class="modal-content border-0 rounded-4 shadow" style="background: linear-gradient(135deg, rgba(255,255,255,0.98) 0%, rgba(245,248,252,0.98) 100%); backdrop-filter: blur(15px); -webkit-backdrop-filter: blur(15px);">
            <div class="modal-header bg-primary text-white border-0 py-3 rounded-top-4">
              <h5 class="modal-title fw-bold" id="resultateOcrModalLabel"><i class="fas fa-camera me-2"></i>KI-Bilderkennung für Resultate</h5>
              <button type="button" class="btn-close btn-close-white" data-bs-dismiss="modal" aria-label="Close"></button>
            </div>
            <div class="modal-body p-4">
              <div id="ocr-error-alert" class="alert alert-danger d-none" role="alert">
                <i class="fas fa-exclamation-triangle me-2"></i>
                <span id="ocr-error-text"></span>
              </div>
              <div id="ocr-step-upload">
                <div class="row g-2 mb-2">
                  <div class="col-6">
                    <label class="form-label fw-bold small text-muted">Ziel-Runde für die Resultate</label>
                    <select id="ocr-target-round" class="form-select">
                      <option value="r1">Runde 1</option>
                      <option value="r2">Runde 2</option>
                      <option value="r3">Runde 3</option>
                    </select>
                  </div>
                  <div class="col-6">
                    <div class="d-flex justify-content-between align-items-center mb-1">
                      <label class="form-label fw-bold small text-muted mb-0">KI-Erkennung</label>
                      <button type="button" class="btn btn-sm btn-outline-secondary py-0 px-1" style="font-size: 0.72rem;" onclick="window.openAiHealthModal()" title="KI-Modellstatus anzeigen">
                        <i class="fas fa-heartbeat text-danger me-1"></i>Status
                      </button>
                    </div>
                    <div class="p-1.5 px-2 rounded-2 bg-light border d-flex justify-content-between align-items-center">
                      <span class="small fw-semibold text-dark" style="font-size: 0.78rem;">
                        <i class="fas fa-wand-magic-sparkles text-primary me-1"></i>Smarte OCR (Auto)
                      </span>
                      <button type="button" class="btn btn-sm btn-link text-decoration-none text-muted p-0 role-protected" data-roles="admin" data-bs-toggle="collapse" data-bs-target="#ocr-admin-model-collapse" title="Modell manuell wählen (Admin)">
                        <i class="fas fa-sliders" style="font-size: 0.75rem;"></i>
                      </button>
                    </div>
                    <div class="collapse mt-1" id="ocr-admin-model-collapse">
                      <select id="ocr-model" class="form-select form-select-sm" style="font-size: 0.78rem;">
                        <option value="auto" selected>✨ Auto-Wahl (Empfohlen)</option>
                      </select>
                    </div>
                  </div>
                </div>
                <div id="ocr-model-desc" class="form-text text-muted mb-3 small d-none" style="min-height: 0;"></div>
                <div class="mb-4">
                  <label class="form-label fw-bold small text-muted">Foto auswählen oder aufnehmen</label>
                  <div class="border rounded p-4 text-center bg-light position-relative" style="cursor:pointer; border-style: dashed !important; transition: border-color 0.2s;" id="ocr-dropzone" onclick="document.getElementById('ocr-file-input').click()">
                    <i class="fas fa-file-image fa-3x text-muted mb-2"></i>
                    <p class="mb-0 text-muted fw-semibold">Bild oder PDF-Rangliste hierhin ziehen oder klicken zum Auswählen</p>
                    <div id="ocr-preview-container" class="mt-3 d-none">
                      <img id="ocr-image-preview" src="" class="img-fluid rounded border shadow-sm" style="max-height: 250px; max-width: 100%;">
                    </div>
                  </div>
                  <input type="file" id="ocr-file-input" accept="image/*,.heic,.heif,.pdf,application/pdf" style="display:none" onchange="onOcrFileSelected(event)">
                </div>
                <div class="d-grid">
                  <button type="button" class="btn btn-primary py-2.5 fw-bold rounded-3 shadow-sm" id="btn-start-ocr" onclick="startOcrAnalysis()" disabled>
                    <i class="fas fa-magic me-1"></i> Resultate erkennen
                  </button>
                </div>
              </div>
              <div id="ocr-step-loading" class="text-center py-5 d-none">
                <div class="spinner-border text-primary mb-3" style="width: 3rem; height: 3rem;" role="status"></div>
                <h5 class="fw-bold">Analysiere Foto mit Google Gemini...</h5>
                <p class="text-muted small">Dies kann einige Sekunden dauern. Bitte warten.</p>
              </div>
              <div id="ocr-step-results" class="d-none">
                <h6 class="fw-bold mb-3"><i class="fas fa-check-circle text-success me-1"></i> Erkannte Ergebnisse prüfen</h6>
                <div class="table-responsive" style="max-height: 300px; overflow-y: auto;">
                  <table class="table table-sm table-hover align-middle exclude-responsive">
                    <thead>
                      <tr>
                        <th style="width: 40px;"></th>
                        <th>Schütze</th>
                        <th>Aktuell</th>
                        <th>Erkannt (anpassbar)</th>
                      </tr>
                    </thead>
                    <tbody id="ocr-results-tbody">
                    </tbody>
                  </table>
                </div>
                <div class="d-flex justify-content-between mt-4">
                  <button type="button" class="btn btn-outline-secondary" onclick="resetOcrModal()">Anderes Bild</button>
                  <button type="button" class="btn btn-success fw-bold" onclick="applyOcrResults()">Ergebnisse übernehmen</button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- 7. MODAL: SAISON ARCHIVIEREN & NEUES JAHR STARTEN -->
      <div class="modal fade" id="modal-archive-resultate-season" tabindex="-1" aria-labelledby="modalArchiveSeasonLabel" aria-hidden="true">
        <div class="modal-dialog modal-dialog-centered">
          <div class="modal-content border-0 rounded-4 shadow">
            <div class="modal-header bg-danger text-white border-0 py-3 rounded-top-4">
              <h5 class="modal-title fw-bold" id="modalArchiveSeasonLabel"><i class="fas fa-archive me-2"></i>Saison archivieren & neues Jahr starten</h5>
              <button type="button" class="btn-close btn-close-white" data-bs-dismiss="modal" aria-label="Close"></button>
            </div>
            <div class="modal-body p-4">
              <div class="alert alert-info border-0 rounded-3 mb-3 small">
                <i class="fas fa-info-circle me-1"></i>
                Wettbewerb: <strong id="archive-modal-contest-badge"></strong><br>
                Das bisherige Archivjahr bleibt unverändert gespeichert und auf der Website abrufbar.
              </div>
              <div class="row g-3 mb-3">
                <div class="col-6">
                  <label class="form-label fw-bold small text-muted">Bisheriges Jahr (Archiv)</label>
                  <input type="number" id="archive-source-year" class="form-control bg-light" readonly disabled>
                </div>
                <div class="col-6">
                  <label for="archive-target-year" class="form-label fw-bold small text-primary">Neues Zieljahr *</label>
                  <input type="number" id="archive-target-year" class="form-control fw-bold border-primary" min="2000" max="2100" step="1">
                </div>
              </div>
              <div class="text-muted small">
                <strong>Was passiert beim Initialisieren?</strong>
                <ul class="ps-3 mb-0 mt-1">
                  <li>Alle Schützen & Team-Zuteilungen werden für das neue Jahr übernommen.</li>
                  <li>Sämtliche Rundenpunkte werden auf <code>null</code> zurückgesetzt.</li>
                  <li>Bei der Gruppenmeisterschaft (SGM) bleibt die Schiessstellung (Liegend/Kniend) erhalten.</li>
                </ul>
              </div>
              <div id="archive-warning-box" class="alert alert-warning border-0 rounded-3 mt-3 mb-0 small d-none">
                <i class="fas fa-exclamation-triangle me-1"></i>
                <span id="archive-warning-text"></span>
              </div>
            </div>
            <div class="modal-footer border-0 p-3 bg-light rounded-bottom-4">
              <button type="button" class="btn btn-outline-secondary" data-bs-dismiss="modal">Abbrechen</button>
              <button type="button" class="btn btn-danger fw-bold" id="btn-confirm-archive-season" onclick="executeArchiveSeasonAction()">
                <i class="fas fa-check me-1"></i>Saison jetzt initialisieren
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  `;
}

function openAddShooterModal() {
  const modalEl = document.getElementById('modal-add-resultate-shooter');
  if (modalEl) {
    renderMemberDropdown();
    const modal = bootstrap.Modal.getOrCreateInstance(modalEl);
    modal.show();
  }
}
window.openAddShooterModal = openAddShooterModal;

function openArchiveSeasonModal() {
  const modalEl = document.getElementById('modal-archive-resultate-season');
  if (!modalEl) return;

  const contestType = window._resultateContestType || "gruppe";
  const sourceYear = window._resultateYear || new Date().getFullYear();
  const defaultTargetYear = sourceYear + 1;

  let badgeText = "";
  if (contestType === "mannschaft") badgeText = "👥 Mannschaft (SMM)";
  else if (contestType === "gruppe") badgeText = "🎯 Gruppe (SGM)";
  else badgeText = "🛡️ Grenzland";

  const badgeEl = document.getElementById("archive-modal-contest-badge");
  if (badgeEl) badgeEl.innerText = badgeText;

  const srcInput = document.getElementById("archive-source-year");
  if (srcInput) srcInput.value = sourceYear;

  const targetInput = document.getElementById("archive-target-year");
  if (targetInput) targetInput.value = defaultTargetYear;

  const warnBox = document.getElementById("archive-warning-box");
  if (warnBox) warnBox.classList.add("d-none");

  const btnConfirm = document.getElementById("btn-confirm-archive-season");
  if (btnConfirm) {
    btnConfirm.disabled = false;
    btnConfirm.innerHTML = '<i class="fas fa-check me-1"></i>Saison jetzt initialisieren';
  }

  const modal = bootstrap.Modal.getOrCreateInstance(modalEl);
  modal.show();
}
window.openArchiveSeasonModal = openArchiveSeasonModal;

function injectStylesOnce() {
  if (document.getElementById("resultate-inline-style")) return;
  const s = document.createElement("style");
  s.id = "resultate-inline-style";
  s.textContent = `
    .round-head {
      background: #eef3f8;
      border-left: 5px solid #0f3a5d;
    }
    .round-1 { border-left-color: #0d6efd; }
    .round-2 { border-left-color: #198754; }
    .round-3 { border-left-color: #fd7e14; }
    .round-4 { border-left-color: #6f42c1; }
    .round-5 { border-left-color: #d63384; }
    .round-6 { border-left-color: #0dcaf0; }
    .round-7 { border-left-color: #20c997; }

    @property --res-fade-start {
      syntax: "<length>";
      inherits: false;
      initial-value: 0px;
    }
    @property --res-fade-end {
      syntax: "<length>";
      inherits: false;
      initial-value: 0px;
    }

    .resultate-header-bar {
      padding: 0.65rem 0.75rem;
    }
    .resultate-title {
      white-space: nowrap;
    }

    .team-card {
      border: 1px solid #e1e7ed;
      border-radius: 0.5rem;
    }
    .team-card-body {
      overflow-x: auto;
      container: team-card / inline-size;
      padding: 0.65rem;
    }
    .team-badge {
      font-size: 0.8rem;
    }
    .rowline {
      display: grid;
      grid-template-columns: minmax(130px, 1fr) 115px 85px;
      gap: 6px;
      align-items: center;
    }
    .rowline-header {
      display: grid;
      grid-template-columns: minmax(130px, 1fr) 115px 85px;
      gap: 6px;
      align-items: center;
      font-size: 0.72rem;
      letter-spacing: 0.3px;
      text-transform: uppercase;
      color: #6c757d;
      font-weight: 700;
      padding-bottom: 4px;
      margin-bottom: 8px;
      border-bottom: 1px solid #e9ecef;
    }
    .rowline-gruppe {
      display: grid;
      grid-template-columns: minmax(130px, 1.4fr) 72px 100px 52px 52px 48px;
      gap: 6px;
      align-items: center;
      min-width: 460px;
    }
    .rowline-gruppe-header {
      display: grid;
      grid-template-columns: minmax(130px, 1.4fr) 72px 100px 52px 52px 48px;
      gap: 6px;
      align-items: center;
      font-size: 0.72rem;
      letter-spacing: 0.3px;
      text-transform: uppercase;
      color: #6c757d;
      font-weight: 700;
      padding-bottom: 4px;
      margin-bottom: 8px;
      border-bottom: 1px solid #e9ecef;
      min-width: 460px;
    }
    .stellung-pill {
      font-size: 0.75rem;
      padding: 0.22rem 0.4rem;
      font-weight: 600;
      text-align: center;
      display: block;
      border-radius: 4px;
    }
    .points-input {
      text-align: right;
      font-weight: 600;
      padding: 0.25rem 0.35rem;
    }
    .matrix-input {
      max-width: 70px;
      text-align: right;
      font-weight: 600;
      padding: 0.2rem 0.4rem;
      font-size: 0.85rem;
    }
    .matrix-team-badge {
      font-size: 10px;
      padding: 2px 5px;
    }

    .resultate-matrix-wrap table {
      border-collapse: separate;
      border-spacing: 0;
    }
    .resultate-matrix-sticky-col {
      position: sticky;
      left: 0;
      z-index: 2;
      background-color: #ffffff;
      box-shadow: 2px 0 6px -2px rgba(15, 58, 93, 0.12);
    }
    .resultate-matrix-wrap thead .resultate-matrix-sticky-col {
      background-color: #f8f9fa;
      z-index: 4;
    }
    .resultate-matrix-wrap tbody tr:hover .resultate-matrix-sticky-col {
      background-color: #f1f5f9;
    }

    /* Container Queries: kompaktes 2-Zeilen-Layout nur auf Mobile/Tablet (< 1200px), wenn Team-Karte zu schmal ist (Desktop >= 1200px bleibt 100 % unverändert) */
    @media (max-width: 1199.98px) {
      @container team-card (max-width: 390px) {
        .rowline-header { display: none; }
        .rowline {
          grid-template-columns: minmax(0, 1fr) 92px;
          grid-template-rows: auto auto;
          gap: 6px 8px;
          padding-bottom: 10px;
          margin-bottom: 10px !important;
          border-bottom: 1px solid #eef2f6;
        }
        .rowline:last-child {
          padding-bottom: 0;
          margin-bottom: 0 !important;
          border-bottom: 0;
        }
        .rowline .name-cell {
          grid-column: 1 / -1;
          white-space: normal;
          overflow: visible;
          text-overflow: clip;
          font-size: 0.95rem;
        }
        .rowline .shooter-team-select,
        .rowline .shooter-points-input {
          min-height: 38px;
          font-size: 0.92rem;
        }
      }

      @container team-card (max-width: 470px) {
        .rowline-gruppe-header { display: none; }
        .rowline-gruppe {
          min-width: 0;
          grid-template-columns: minmax(0, 1fr) 68px 68px;
          grid-template-rows: auto auto;
          gap: 6px;
          padding-bottom: 10px;
          margin-bottom: 10px !important;
          border-bottom: 1px solid #eef2f6;
        }
        .rowline-gruppe:last-child {
          padding-bottom: 0;
          margin-bottom: 0 !important;
          border-bottom: 0;
        }
        .rowline-gruppe .name-cell {
          grid-column: 1 / 2;
          grid-row: 1;
          white-space: normal;
          overflow: visible;
          text-overflow: clip;
          font-size: 0.95rem;
        }
        .rowline-gruppe .gruppe-stellung-cell {
          grid-column: 2 / 3;
          grid-row: 1;
        }
        .rowline-gruppe .gruppe-sum-badge {
          grid-column: 3 / 4;
          grid-row: 1;
          height: 26px !important;
          font-size: 0.8rem;
        }
        .rowline-gruppe .gruppe-team-select {
          grid-column: 1 / 2;
          grid-row: 2;
          min-height: 38px;
        }
        .rowline-gruppe .gruppe-p1-input {
          grid-column: 2 / 3;
          grid-row: 2;
          min-height: 38px;
        }
        .rowline-gruppe .gruppe-p2-input {
          grid-column: 3 / 4;
          grid-row: 2;
          min-height: 38px;
        }
      }
    }

    /* Touch-Zielgrössen (44×44 px) & iOS-Auto-Zoom-Schutz (16 px) auf Touch-Geräten */
    @media (pointer: coarse) {
      #view-resultate input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"]),
      #view-resultate select,
      #view-resultate textarea,
      #resultate-app .shooter-team-select,
      #resultate-app .shooter-points-input,
      #resultate-app .gruppe-team-select,
      #resultate-app .gruppe-p1-input,
      #resultate-app .gruppe-p2-input,
      #endschiessen-add-shooter-modal input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"]),
      #endschiessen-add-shooter-modal select,
      #endschiessen-add-shooter-modal textarea,
      #rm-inbox-modal input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"]),
      #rm-inbox-modal select,
      #rm-inbox-modal textarea {
        font-size: max(16px, 1rem) !important;
        min-height: 44px;
      }
      #view-resultate button,
      #view-resultate .btn,
      #resultate-app .resultate-round-pills > .btn,
      #resultate-app .resultate-contest-tabs > .btn,
      #resultate-app .resultate-header-actions > .btn,
      #resultate-app .resultate-header-actions > .dropdown > .btn,
      #endschiessen-add-shooter-modal button,
      #endschiessen-add-shooter-modal .btn,
      #endschiessen-add-shooter-modal .nav-link,
      #rm-inbox-modal button,
      #rm-inbox-modal .btn {
        min-height: 44px;
      }
      #view-resultate .btn-sm,
      #rm-inbox-modal .btn-sm {
        min-width: 44px;
        min-height: 44px;
      }
    }

    /* Tablet & Mobile (< 1200px) — Desktop >= 1200px bleibt unverändert */
    @media (max-width: 1199.98px) {
      .resultate-header-bar {
        flex-wrap: wrap;
        align-items: flex-start !important;
        gap: 0.75rem;
      }
      .resultate-header-left {
        flex: 1 1 100%;
        min-width: 0;
        gap: 0.6rem !important;
      }
      .resultate-header-actions {
        flex: 1 1 100%;
        min-width: 0;
      }
      .resultate-round-nav-left {
        width: 100%;
        min-width: 0;
        max-width: 100%;
      }
      .resultate-round-pills {
        display: flex !important;
        flex-wrap: nowrap;
        overflow-x: auto;
        -webkit-overflow-scrolling: touch;
        scroll-snap-type: x proximity;
        max-width: 100%;
        width: 100%;
        gap: 6px;
        padding: 6px 4px 6px 0;
        scrollbar-width: thin;
      }
      .resultate-round-pills > .btn {
        flex: 0 0 auto;
        white-space: nowrap;
        scroll-snap-align: start;
        border-radius: 0.5rem !important;
        margin-left: 0 !important;
      }
      .resultate-round-pills #resultate-ssv-open-badge {
        position: static !important;
        transform: none !important;
        margin-left: 0.35rem;
        vertical-align: middle;
      }
    }

    @supports (animation-timeline: scroll(self inline)) {
      @media (max-width: 1199.98px) {
        .resultate-round-pills {
          --res-fade-size: 2rem;
          scroll-padding-inline: var(--res-fade-size);
          mask:
            linear-gradient(black, black) no-clip subtract,
            linear-gradient(to right, black, transparent) 0 0 / var(--res-fade-start) 100% no-repeat no-clip,
            linear-gradient(to right, transparent, black) 100% 0 / var(--res-fade-end) 100% no-repeat no-clip;
          animation: res-reveal-fade-start linear both, res-hide-fade-end linear both;
          animation-timeline: scroll(self inline);
          animation-range: 0 var(--res-fade-size), calc(100% - var(--res-fade-size)) 100%;
        }
      }
    }
    @keyframes res-reveal-fade-start {
      to { --res-fade-start: var(--res-fade-size); }
    }
    @keyframes res-hide-fade-end {
      from { --res-fade-end: var(--res-fade-size); }
    }

    /* Mobile (< 768px) */
    @media (max-width: 767.98px) {
      .resultate-header-bar {
        position: static !important;
        padding: 0.75rem !important;
        gap: 0.65rem;
      }
      .resultate-header-left {
        flex-direction: column;
        align-items: stretch !important;
      }
      .resultate-contest-tabs {
        display: flex !important;
        width: 100%;
      }
      .resultate-contest-tabs > .btn {
        flex: 1 1 0;
        min-width: 0;
        padding: 0.45rem 0.35rem;
        font-size: 0.82rem;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex-wrap: wrap;
        gap: 0.2rem;
        min-height: 40px;
      }
      .resultate-season-wrap {
        width: 100%;
        margin-left: 0 !important;
        justify-content: space-between;
      }
      .resultate-season-wrap select {
        flex: 1 1 auto;
        min-height: 38px;
      }
      .resultate-header-actions {
        display: grid !important;
        grid-template-columns: repeat(auto-fit, minmax(135px, 1fr));
        gap: 0.5rem !important;
        width: 100%;
      }
      .resultate-header-actions > .btn,
      .resultate-header-actions > .dropdown,
      .resultate-header-actions > .dropdown > .btn {
        width: 100%;
        min-height: 40px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
      }
      .resultate-header-actions #resultate-mail-inbox-badge {
        position: static !important;
        transform: none !important;
        margin-left: 0.35rem;
      }
      .resultate-export-actions {
        width: 100%;
      }
      .resultate-export-actions > .btn {
        flex: 1 1 auto;
        justify-content: center;
        margin-left: 0 !important;
        min-height: 38px;
      }
      .resultate-ssv-filter-pills {
        display: flex !important;
        flex-wrap: nowrap;
        overflow-x: auto;
        -webkit-overflow-scrolling: touch;
        max-width: 100%;
        width: 100%;
        gap: 6px;
        padding-bottom: 4px;
      }
      .resultate-ssv-filter-pills > .btn {
        flex: 0 0 auto;
        white-space: nowrap;
        border-radius: 0.5rem !important;
        margin-left: 0 !important;
      }
      .team-card-body {
        padding: 0.55rem;
      }
    }
  `;
  document.head.appendChild(s);
}

function renderLoading() {
  const wrap = document.getElementById("resultate-wrap");
  if (!wrap) return;
  wrap.innerHTML = `<div class="text-center p-4"><div class="spinner-border text-primary"></div><div class="text-muted mt-2">Lade Resultate…</div></div>`;
}

function renderUI() {
  renderRoundNavigation();
  renderMemberDropdown();
  renderRounds();
  setStatus(resultateState.isDirty ? "Ungespeicherte Änderungen" : "Alles gespeichert", resultateState.isDirty);
  updateResultateSaveButtonState();
}

function renderRoundNavigation() {
  const container = document.getElementById("resultate-round-nav");
  if (!container) return;

  const contestType = window._resultateContestType || "mannschaft";
  const roundCount = getContestRoundCount(contestType);
  const activeRound = window._resultateActiveRound || "all";
  const viewMode = window._resultateViewMode || "cards";
  const limit = getContestLimit(contestType);

  let pillsHtml = `
    <button type="button" class="btn btn-sm ${viewMode === 'cards' && activeRound === 'all' ? 'btn-primary fw-bold' : 'btn-outline-secondary'}" onclick="setResultateRoundFilter('all')">
      Alle Runden
    </button>
  `;

  for (let r = 1; r <= roundCount; r++) {
    const isAct = (viewMode === 'cards' && activeRound === `r${r}`);
    pillsHtml += `
      <button type="button" class="btn btn-sm ${isAct ? 'btn-primary fw-bold' : 'btn-outline-secondary'}" onclick="setResultateRoundFilter('r${r}')">
        Runde ${r}
      </button>
    `;
  }

  pillsHtml += `
    <button type="button" class="btn btn-sm ${viewMode === 'matrix' ? 'btn-dark fw-bold' : 'btn-outline-dark'}" onclick="setResultateViewMode('matrix')" title="Kompakte Gesamttabelle aller Runden">
      <i class="fas fa-table me-1"></i>📊 Kompakt-Matrix
    </button>
  `;

  if (contestType === 'mannschaft' || contestType === 'gruppe') {
    pillsHtml += `
      <button type="button" class="btn btn-sm ${viewMode === 'ssv' ? 'btn-warning fw-bold text-dark' : 'btn-outline-warning text-dark'} position-relative" onclick="setResultateViewMode('ssv')" title="Offizielle Swiss-Shooting-Ranglisten (SMM-G50 / SGM-G50) prüfen und freigeben">
        <i class="fas fa-award me-1"></i>SSV-Ranglisten
        <span id="resultate-ssv-open-badge" class="position-absolute top-0 start-100 translate-middle badge rounded-pill bg-danger d-none">0</span>
      </button>
    `;
  }

  container.innerHTML = `
    <div class="resultate-round-nav-left d-flex align-items-center gap-2 flex-wrap">
      <span class="small text-muted fw-semibold me-1"><i class="fas fa-filter me-1"></i>Ansicht:</span>
      <div class="btn-group btn-group-sm resultate-round-pills" role="group" aria-label="Runden und Ansichten">
        ${pillsHtml}
      </div>
      <div class="resultate-export-actions d-flex align-items-center gap-2 flex-wrap">
        <button type="button" class="btn btn-sm btn-success fw-bold shadow-sm d-inline-flex align-items-center ms-1" onclick="exportResultateMatrixToExcel()" title="Kompakt-Matrix als Excel-Datei (.xlsx) herunterladen">
          <i class="fas fa-file-excel me-1.5"></i>Excel Export
        </button>
        <button type="button" class="btn btn-sm btn-outline-success fw-bold shadow-sm d-inline-flex align-items-center ms-1 btn-export-excel-v2" onclick="exportResultateExcelV2()" title="Konsolidierte 6-Reiter Excel-Arbeitsmappe (Mannschaft, Gruppe, Grenzland – 3x Auswertung sortiert nach Schnitt, 3x Rohdaten)">
          <i class="fas fa-file-excel me-1.5 text-success"></i>📊 Excel (3-in-1 Mappe)
        </button>
      </div>
    </div>
    <div class="small text-muted">
      <strong>${resultateState.rows.length}</strong> Schützen | Team-Limit: <strong>${limit}</strong> / Team
    </div>
  `;

  requestAnimationFrame(() => {
    const scroller = container.querySelector('.resultate-round-pills');
    if (!scroller || scroller.scrollWidth <= scroller.clientWidth) return;
    const activeBtn = scroller.querySelector('.btn-primary, .btn-dark, .btn-warning');
    if (activeBtn && typeof activeBtn.scrollIntoView === 'function') {
      activeBtn.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  });
}

function renderMemberDropdown() {
  const sel = document.getElementById("new-member-select");
  const teamSel = document.getElementById("new-start-team");
  const cnt = document.getElementById("avail-count");
  if (!sel) return;

  const used = new Set(resultateState.rows.map(r => String(r.id)).filter(Boolean));
  const available = (resultateState.members || [])
    .filter(m => !used.has(String(m.id)))
    .sort((a,b) => (`${a.nachname} ${a.vorname}`).localeCompare(`${b.nachname} ${b.vorname}`, "de"));

  sel.innerHTML = `<option value="">— Mitglied wählen —</option>` + available.map(m => {
    const label = `${m.nachname} ${m.vorname}`.trim();
    const licInfo = m.address_number ? ` (Lizenz: ${m.address_number})` : '';
    return `<option value="${escapeHtml(m.id)}">${escapeHtml(label + licInfo)}</option>`;
  }).join("");

  if (teamSel) {
    const teamsPlusPool = [...resultateState.teams, POOL_LABEL];
    teamSel.innerHTML = `<option value="">— Team wählen —</option>` + teamsPlusPool.map(t =>
      `<option value="${escapeHtml(t)}">${escapeHtml(t)}</option>`
    ).join("");
  }

  if (cnt) cnt.innerText = `${available.length} Mitglieder verfügbar`;
}

function renderRounds() {
  const wrap = document.getElementById("resultate-wrap");
  if (!wrap) return;

  if (window._resultateViewMode === "matrix") {
    renderMatrixView(wrap);
    return;
  }

  if (window._resultateViewMode === "ssv" && window.OfficialRankingsUI && typeof window.OfficialRankingsUI.renderPanel === "function") {
    window.OfficialRankingsUI.renderPanel(wrap);
    return;
  }

  const teams = [...resultateState.teams];
  const teamsPlusPool = [...teams, POOL_LABEL];
  const contestType = window._resultateContestType || "mannschaft";
  const roundCount = getContestRoundCount(contestType);
  const activeRound = window._resultateActiveRound || "all";

  let html = "";
  if (activeRound === "all") {
    for (let i = 1; i <= roundCount; i++) {
      html += renderRoundSection(`Runde ${i}`, `r${i}`, `round-${i}`, teamsPlusPool);
    }
  } else {
    const rNum = parseInt(activeRound.replace(/\D/g, '') || "1", 10);
    html += renderRoundSection(`Runde ${rNum}`, activeRound, `round-${rNum}`, teamsPlusPool);
  }

  wrap.innerHTML = html;
}

function renderMatrixView(wrap) {
  const contestType = window._resultateContestType || "mannschaft";
  const roundCount = getContestRoundCount(contestType);
  const canWriteScores = (typeof hasWriteAccess === 'function' ? hasWriteAccess('resultate') : true) && !isResultateScoreInputLocked();

  if (!resultateState.rows || resultateState.rows.length === 0) {
    wrap.innerHTML = `<div class="text-center p-4 text-muted">— Keine Schützen erfasst. Klicke auf "+ Schütze" oder importiere ein Standblatt. —</div>`;
    return;
  }

  let tableHeaderCols = "";
  for (let r = 1; r <= roundCount; r++) {
    tableHeaderCols += `<th class="text-center" style="min-width: ${contestType === 'gruppe' ? '140px' : '90px'};">Runde ${r}</th>`;
  }

  let rowsHtml = "";
  const sortedMatrixRows = resultateState.rows.map((row, rowIndex) => ({ row, rowIndex }));
  if (contestType === "gruppe") {
    sortedMatrixRows.sort((a, b) => {
      const stA = (a.row.stellung || 'liegend').toLowerCase();
      const stB = (b.row.stellung || 'liegend').toLowerCase();
      if (stA !== stB) {
        return stA === 'liegend' ? -1 : 1;
      }
      return (a.row.name || '').localeCompare(b.row.name || '', 'de');
    });
  } else {
    sortedMatrixRows.sort((a, b) => (a.row.name || '').localeCompare(b.row.name || '', 'de'));
  }

  sortedMatrixRows.forEach(({ row, rowIndex }) => {
    let roundsCells = "";
    let shooterTotal = 0;

    for (let r = 1; r <= roundCount; r++) {
      const team = row[`r${r}_team`] || "";
      const p1 = row[`r${r}_p1`];
      const p2 = row[`r${r}_p2`];
      const p1Num = parseInt(p1 || "0", 10) || 0;
      const p2Num = parseInt(p2 || "0", 10) || 0;

      if (contestType === "gruppe") {
        shooterTotal += (p1Num + p2Num);
        const teamBadge = team ? `<span class="badge bg-secondary-subtle text-dark border matrix-team-badge mb-1">${escapeHtml(team)}</span>` : '<span class="text-muted" style="font-size:10px;">Pool</span>';
        roundsCells += `
          <td class="text-center align-middle">
            <div class="d-flex flex-column align-items-center">
              ${teamBadge}
              <div class="d-flex gap-1 align-items-center">
                <input class="form-control form-control-sm matrix-input"
                       data-row="${rowIndex}" data-round="r${r}" data-part="p1"
                       inputmode="numeric" placeholder="P1"
                       ${canWriteScores ? '' : 'disabled readonly'}
                       value="${escapeHtml(p1 ?? "")}"
                       oninput="onPointsInputEvent(event)">
                <input class="form-control form-control-sm matrix-input"
                       data-row="${rowIndex}" data-round="r${r}" data-part="p2"
                       inputmode="numeric" placeholder="P2"
                       ${canWriteScores ? '' : 'disabled readonly'}
                       value="${escapeHtml(p2 ?? "")}"
                       oninput="onPointsInputEvent(event)">
              </div>
              <span id="sum-r${r}-${rowIndex}" class="badge bg-dark mt-1" style="font-size:10px;">${(p1Num + p2Num > 0) ? (p1Num + p2Num) : '–'}</span>
            </div>
          </td>
        `;
      } else {
        shooterTotal += p1Num;
        const teamBadge = team ? `<span class="badge bg-secondary-subtle text-dark border matrix-team-badge mb-1">${escapeHtml(team)}</span>` : '<span class="text-muted" style="font-size:10px;">Pool</span>';
        roundsCells += `
          <td class="text-center align-middle">
            <div class="d-flex flex-column align-items-center">
              ${teamBadge}
              <input class="form-control form-control-sm matrix-input"
                     data-row="${rowIndex}" data-round="r${r}" data-part="p1"
                     inputmode="numeric" placeholder="${contestType === 'mannschaft' ? '0-200' : '0-100'}"
                     ${canWriteScores ? '' : 'disabled readonly'}
                     value="${escapeHtml(p1 ?? "")}"
                     oninput="onPointsInputEvent(event)">
            </div>
          </td>
        `;
      }
    }

    const stellungBadge = row.stellung === 'kniend'
      ? '<span class="badge bg-warning text-dark border">Kniend</span>'
      : '<span class="badge bg-info text-dark border">Liegend</span>';

    rowsHtml += `
      <tr>
        <td class="fw-bold align-middle resultate-matrix-sticky-col">${escapeHtml(row.name)}</td>
        <td class="align-middle">${stellungBadge}</td>
        ${roundsCells}
        <td class="text-center align-middle fw-bold fs-6">${shooterTotal > 0 ? shooterTotal : '–'}</td>
      </tr>
    `;
  });

  wrap.innerHTML = `
    <div class="d-flex justify-content-between align-items-center mb-2 px-1 flex-wrap gap-2">
      <div class="small text-muted">
        <i class="fas fa-info-circle me-1"></i><strong>Kompakt-Matrix:</strong> Alle Runden und Teams auf einen Blick. Änderungen werden direkt übernommen.
      </div>
      <div class="d-inline-flex align-items-center gap-1">
        <button type="button" class="btn btn-sm btn-success fw-bold shadow-sm d-inline-flex align-items-center" onclick="exportResultateMatrixToExcel()" title="Kompakt-Matrix aller Runden nach Excel (.xlsx) exportieren">
          <i class="fas fa-file-excel me-1.5"></i>Excel (.xlsx)
        </button>
        <button type="button" class="btn btn-sm btn-outline-success fw-bold shadow-sm d-inline-flex align-items-center btn-export-excel-v2" onclick="exportResultateExcelV2()" title="Konsolidierte 6-Reiter Excel-Arbeitsmappe (Mannschaft, Gruppe, Grenzland – 3x Auswertung sortiert nach Schnitt, 3x Rohdaten)">
          <i class="fas fa-file-excel me-1.5 text-success"></i>Excel (3-in-1)
        </button>
      </div>
    </div>
    <div class="table-responsive rounded-3 border resultate-matrix-wrap" tabindex="0" role="region" aria-label="Resultate Kompakt-Matrix">
      <table class="table table-sm table-hover align-middle mb-0 exclude-responsive">
        <thead class="table-light sticky-top">
          <tr>
            <th class="resultate-matrix-sticky-col" style="min-width: 160px;">Schütze</th>
            <th style="width: 80px;">Stellung</th>
            ${tableHeaderCols}
            <th class="text-center" style="width: 80px;">Total</th>
          </tr>
        </thead>
        <tbody>
          ${rowsHtml}
        </tbody>
      </table>
    </div>
  `;
}

function renderRoundSection(title, roundKey, roundClass, teamsPlusPool) {
  const contestType = window._resultateContestType || "grenzland";
  const limit = getContestLimit(contestType);

  // Gruppieren nach Team
  const grouped = new Map();
  teamsPlusPool.forEach(t => grouped.set(t, []));
  resultateState.rows.forEach((r, idx) => {
    const team = (r[`${roundKey}_team`] || "") || POOL_LABEL;
    if (!grouped.has(team)) grouped.set(team, []);
    grouped.get(team).push({ r, idx });
  });

  // Team Cards Grid
  const cardsHtml = teamsPlusPool.map(teamName => {
    const list = grouped.get(teamName) || [];
    const count = list.length;
    const isPool = (teamName === POOL_LABEL);

    // Sortierung innerhalb des Teams: Zuerst Liegend, dann Kniend
    if (contestType === "gruppe") {
      list.sort((a, b) => {
        const stA = (a.r.stellung || 'liegend').toLowerCase();
        const stB = (b.r.stellung || 'liegend').toLowerCase();
        if (stA !== stB) {
          return stA === 'liegend' ? -1 : 1;
        }
        return (a.r.name || '').localeCompare(b.r.name || '', 'de');
      });
    } else {
      list.sort((a, b) => (a.r.name || '').localeCompare(b.r.name || '', 'de'));
    }

    // Runden-Summe für das Team berechnen
    let teamTotal = 0;
    list.forEach(({ r }) => {
      const p1 = parseInt(r[`${roundKey}_p1`] || "0", 10) || 0;
      const p2 = (contestType === "gruppe") ? (parseInt(r[`${roundKey}_p2`] || "0", 10) || 0) : 0;
      teamTotal += (p1 + p2);
    });

    const safeTeamId = escapeHtml(teamName).replace(/[^a-zA-Z0-9_-]/g, '_');
    const totalBadge = (!isPool && teamTotal > 0)
      ? `<span id="team-total-${roundKey}-${safeTeamId}" class="badge bg-success-subtle text-success border fw-bold me-2">${teamTotal} Pkt</span>`
      : '';

    const header = `
      <div class="card-header bg-white d-flex justify-content-between align-items-center py-2 px-3">
        <div class="d-flex align-items-center gap-2">
          <span class="fw-bold">${escapeHtml(teamName)}</span>
          ${totalBadge}
        </div>
        <span class="badge ${isPool ? "bg-secondary" : (count > limit ? "bg-danger" : "bg-primary")} team-badge">
          ${count}${isPool ? "" : "/" + limit}
        </span>
      </div>
    `;

    const tableHeader = (list.length > 0)
      ? (contestType === "gruppe"
          ? `<div class="rowline-gruppe-header">
               <span>Schütze</span>
               <span class="text-center">Stellung</span>
               <span>Team</span>
               <span class="text-end pe-1">P1</span>
               <span class="text-end pe-1">P2</span>
               <span class="text-center">Total</span>
             </div>`
          : `<div class="rowline-header">
               <span>Schütze</span>
               <span>Team</span>
               <span class="text-end pe-1">Punkte</span>
             </div>`)
      : '';

    const body = list.length
      ? `${tableHeader}${list.map(({r, idx}) => renderShooterLine(idx, roundKey, teamsPlusPool)).join("")}`
      : `<div class="text-muted small p-3 text-center">— Keine Schützen zugeteilt —</div>`;

    // Bei Gruppe: 1 Spalte auf Mobile & iPad, 2 Spalten ab Desktop (xl >= 1200px)
    // Bei Mannschaft/Grenzland: 1 Spalte auf Mobile & iPad Hochformat (<992px), 2 Spalten auf iPad Querformat (lg), 3 Spalten ab Desktop (xl >= 1200px)
    const colClass = (contestType === "gruppe") ? "col-12 col-xl-6" : "col-12 col-lg-6 col-xl-4";

    return `
      <div class="${colClass}">
        <div class="card team-card h-100 shadow-sm border">
          ${header}
          <div class="card-body team-card-body">
            ${body}
          </div>
        </div>
      </div>
    `;
  }).join("");

  return `
    <div class="p-2 mb-3 rounded-3 round-head ${roundClass}">
      <div class="d-flex justify-content-between align-items-center flex-wrap gap-1">
        <h5 class="m-0 fw-bold">${escapeHtml(title)}</h5>
        <div class="small text-muted">Team-Limit: ${limit} (Pool unbegrenzt)</div>
      </div>
    </div>
    <div class="row g-3 mb-4">
      ${cardsHtml}
    </div>
  `;
}

function renderShooterLine(rowIndex, roundKey, teamsPlusPool) {
  const baseCanWrite = typeof hasWriteAccess === 'function' ? hasWriteAccess('resultate') : true;
  const canWrite = baseCanWrite && !isResultateWriteLocked();
  const canWriteScores = baseCanWrite && !isResultateScoreInputLocked();
  const r = resultateState.rows[rowIndex];
  const contestType = window._resultateContestType || "grenzland";
  const teamField = `${roundKey}_team`;
  const p1Field = `${roundKey}_p1`;
  const p2Field = `${roundKey}_p2`;

  const selected = (r[teamField] || "") || POOL_LABEL;
  const invalidP1 = (r[p1Field] === "" || isValidPoints(r[p1Field], contestType)) ? "" : "is-invalid";
  const invalidP2 = (r[p2Field] === "" || isValidPoints(r[p2Field], contestType)) ? "" : "is-invalid";

  const opts = teamsPlusPool.map(t => {
    const sel = (t === selected) ? "selected" : "";
    return `<option value="${escapeHtml(t)}" ${sel}>${escapeHtml(t)}</option>`;
  }).join("");

  if (contestType === "gruppe") {
    const stellungBadge = r.stellung === 'kniend'
      ? '<span class="badge bg-warning text-dark border stellung-pill">Kniend</span>'
      : '<span class="badge bg-info text-dark border stellung-pill">Liegend</span>';

    const p1 = parseInt(r[p1Field] || "0", 10) || 0;
    const p2 = parseInt(r[p2Field] || "0", 10) || 0;
    const sumText = (p1 + p2 > 0) ? String(p1 + p2) : "–";

    return `
      <div class="rowline-gruppe mb-2">
        <div class="name-cell text-truncate fw-bold" title="${escapeHtml(r.name)}">${escapeHtml(r.name)}</div>
        <div class="gruppe-stellung-cell">${stellungBadge}</div>
        <select class="form-select form-select-sm gruppe-team-select"
                data-row="${rowIndex}"
                data-round="${roundKey}"
                ${canWrite ? '' : 'disabled'}
                onchange="onTeamChangeEvent(event)">
          ${opts}
        </select>
        <input class="form-control form-control-sm points-input gruppe-p1-input ${invalidP1}"
               data-row="${rowIndex}"
               data-round="${roundKey}"
               data-part="p1"
               inputmode="numeric"
               placeholder="P1"
               ${canWriteScores ? '' : 'disabled readonly'}
               value="${escapeHtml(r[p1Field] ?? "")}"
               oninput="onPointsInputEvent(event)">
        <input class="form-control form-control-sm points-input gruppe-p2-input ${invalidP2}"
               data-row="${rowIndex}"
               data-round="${roundKey}"
               data-part="p2"
               inputmode="numeric"
               placeholder="P2"
               ${canWriteScores ? '' : 'disabled readonly'}
               value="${escapeHtml(r[p2Field] ?? "")}"
               oninput="onPointsInputEvent(event)">
        <span id="sum-${roundKey}-${rowIndex}" class="badge bg-dark fw-bold text-center d-flex align-items-center justify-content-center gruppe-sum-badge" style="height: 31px;">${sumText}</span>
      </div>
    `;
  }

  const placeholder = (contestType === "mannschaft") ? "0-200" : "0-100";

  return `
    <div class="rowline mb-2">
      <div class="name-cell text-truncate fw-bold" title="${escapeHtml(r.name)}">${escapeHtml(r.name)}</div>
      <select class="form-select form-select-sm shooter-team-select"
              data-row="${rowIndex}"
              data-round="${roundKey}"
              ${canWrite ? '' : 'disabled'}
              onchange="onTeamChangeEvent(event)">
        ${opts}
      </select>
      <input class="form-control form-control-sm points-input shooter-points-input ${invalidP1}"
             data-row="${rowIndex}"
             data-round="${roundKey}"
             data-part="p1"
             inputmode="numeric"
             placeholder="${placeholder}"
             ${canWriteScores ? '' : 'disabled readonly'}
             value="${escapeHtml(r[p1Field] ?? "")}"
             oninput="onPointsInputEvent(event)">
    </div>
  `;
}

function setStatus(text, dirty) {
  const el = document.getElementById("resultate-status");
  if (!el) return;
  el.innerText = text;
  el.classList.toggle("text-danger", !!dirty);
  el.classList.toggle("text-muted", !dirty);
}

function getResultateChangeCount() {
  if (!window._resultateOriginalRows || !resultateState?.rows) return resultateState?.isDirty ? 1 : 0;
  let count = 0;
  resultateState.rows.forEach(r => {
    const orig = window._resultateOriginalRows.find(o => String(o.id) === String(r.id));
    if (!orig) {
      count++;
    } else {
      let isChanged = false;
      if (r.stellung !== orig.stellung) isChanged = true;
      for (let i = 1; i <= 7; i++) {
        if (r[`r${i}_team`] !== orig[`r${i}_team`]) {
          isChanged = true;
          break;
        }
        if (r[`r${i}_p1`] !== orig[`r${i}_p1`]) {
          isChanged = true;
          break;
        }
        if (i <= 3 && r[`r${i}_p2`] !== orig[`r${i}_p2`]) {
          isChanged = true;
          break;
        }
      }
      if (isChanged) count++;
    }
  });
  return count;
}
window.getResultateChangeCount = getResultateChangeCount;

function updateResultateSaveButtonState(isSaving = false) {
  const baseCanWrite = typeof hasWriteAccess === 'function' ? hasWriteAccess('resultate') : true;
  const canWrite = baseCanWrite && !isResultateWriteLocked();
  const count = getResultateChangeCount();
  if (window.SaveButtonKit) {
    SaveButtonKit.update('btn-save-resultate', {
      count,
      canWrite,
      isSaving
    });
  }
}
window.updateResultateSaveButtonState = updateResultateSaveButtonState;

/**
 * Exportiert die aktuelle Kompakt-Matrix (Grenzland, Gruppe, Mannschaft) nach Excel (.xlsx).
 */
function exportResultateMatrixToExcel() {
  if (typeof XLSX === 'undefined') {
    alert("Fehler: Excel-Bibliothek (SheetJS) ist nicht geladen.");
    return;
  }

  if (!resultateState.rows || resultateState.rows.length === 0) {
    alert("Keine Resultate zum Exportieren vorhanden.");
    return;
  }

  const contestType = window._resultateContestType || "mannschaft";
  const year = window._resultateYear || new Date().getFullYear();
  const roundCount = getContestRoundCount(contestType);

  let contestTitle = "Resultate";
  if (contestType === "gruppe") contestTitle = "SGM Gruppenmeisterschaft";
  else if (contestType === "mannschaft") contestTitle = "SMM Mannschaftsmeisterschaft";
  else if (contestType === "grenzland") contestTitle = "Grenzland-Cup";

  // Sortierung analog Matrix-View
  const sortedRows = [...resultateState.rows];
  if (contestType === "gruppe") {
    sortedRows.sort((a, b) => {
      const stA = (a.stellung || 'liegend').toLowerCase();
      const stB = (b.stellung || 'liegend').toLowerCase();
      if (stA !== stB) {
        return stA === 'liegend' ? -1 : 1;
      }
      return (a.name || '').localeCompare(b.name || '', 'de');
    });
  } else {
    sortedRows.sort((a, b) => (a.name || '').localeCompare(b.name || '', 'de'));
  }

  const headerRow = ['Schütze', 'Lizenz', 'Stellung'];
  if (contestType === "gruppe") {
    for (let r = 1; r <= roundCount; r++) {
      headerRow.push(`R${r} Team`, `R${r} P1`, `R${r} P2`, `R${r} Total`);
    }
  } else {
    for (let r = 1; r <= roundCount; r++) {
      headerRow.push(`R${r} Team`, `R${r} Punkte`);
    }
  }
  headerRow.push('Gesamttotal', 'Schnitt (Ø)');

  const dataRows = [];
  const colTotals = {};
  const colCounts = {};

  sortedRows.forEach(row => {
    const mem = (resultateState.members || []).find(m => String(m.id) === String(row.id));
    const lizenz = mem?.address_number || '';
    const stellung = (row.stellung || 'liegend').charAt(0).toUpperCase() + (row.stellung || 'liegend').slice(1);

    const rowData = [row.name || 'Unbekannt', lizenz, stellung];
    let shooterTotal = 0;
    let shooterRoundsCount = 0;

    for (let r = 1; r <= roundCount; r++) {
      const team = row[`r${r}_team`] || 'Pool';
      const p1Raw = row[`r${r}_p1`];
      const p2Raw = row[`r${r}_p2`];
      const p1 = (p1Raw !== "" && p1Raw != null) ? parseInt(p1Raw, 10) : null;
      const p2 = (p2Raw !== "" && p2Raw != null) ? parseInt(p2Raw, 10) : null;

      if (contestType === "gruppe") {
        const rSum = (p1 !== null || p2 !== null) ? ((p1 || 0) + (p2 || 0)) : null;
        rowData.push(team, p1 !== null ? p1 : '', p2 !== null ? p2 : '', rSum !== null ? rSum : '');

        if (p1 !== null) {
          colTotals[`r${r}_p1`] = (colTotals[`r${r}_p1`] || 0) + p1;
          colCounts[`r${r}_p1`] = (colCounts[`r${r}_p1`] || 0) + 1;
        }
        if (p2 !== null) {
          colTotals[`r${r}_p2`] = (colTotals[`r${r}_p2`] || 0) + p2;
          colCounts[`r${r}_p2`] = (colCounts[`r${r}_p2`] || 0) + 1;
        }
        if (rSum !== null) {
          colTotals[`r${r}_tot`] = (colTotals[`r${r}_tot`] || 0) + rSum;
          colCounts[`r${r}_tot`] = (colCounts[`r${r}_tot`] || 0) + 1;
          shooterTotal += rSum;
          shooterRoundsCount++;
        }
      } else {
        rowData.push(team, p1 !== null ? p1 : '');
        if (p1 !== null) {
          colTotals[`r${r}_p1`] = (colTotals[`r${r}_p1`] || 0) + p1;
          colCounts[`r${r}_p1`] = (colCounts[`r${r}_p1`] || 0) + 1;
          shooterTotal += p1;
          shooterRoundsCount++;
        }
      }
    }

    const schnitt = shooterRoundsCount > 0 ? (shooterTotal / shooterRoundsCount).toFixed(1) : '';
    rowData.push(shooterTotal > 0 ? shooterTotal : '', schnitt);
    dataRows.push(rowData);
  });

  // Durchschnittszeile
  const avgRow = ['DURCHSCHNITT (Ø)', '', ''];
  for (let r = 1; r <= roundCount; r++) {
    if (contestType === "gruppe") {
      const avgP1 = colCounts[`r${r}_p1`] ? (colTotals[`r${r}_p1`] / colCounts[`r${r}_p1`]).toFixed(1) : '';
      const avgP2 = colCounts[`r${r}_p2`] ? (colTotals[`r${r}_p2`] / colCounts[`r${r}_p2`]).toFixed(1) : '';
      const avgTot = colCounts[`r${r}_tot`] ? (colTotals[`r${r}_tot`] / colCounts[`r${r}_tot`]).toFixed(1) : '';
      avgRow.push('', avgP1, avgP2, avgTot);
    } else {
      const avgP1 = colCounts[`r${r}_p1`] ? (colTotals[`r${r}_p1`] / colCounts[`r${r}_p1`]).toFixed(1) : '';
      avgRow.push('', avgP1);
    }
  }
  avgRow.push('', '');

  const wsData = [
    [`Sportschützen Muhen - Resultate Matrix: ${contestTitle} (${year})`],
    [`Erstellt am: ${new Date().toLocaleDateString('de-CH')} ${new Date().toLocaleTimeString('de-CH', { hour: '2-digit', minute: '2-digit' })} | ${sortedRows.length} Schützen`],
    [],
    headerRow,
    ...dataRows,
    [],
    avgRow
  ];

  const ws = XLSX.utils.aoa_to_sheet(wsData);

  // Spaltenbreiten anpassen
  const colWidths = [{ wch: 22 }, { wch: 12 }, { wch: 12 }];
  if (contestType === "gruppe") {
    for (let r = 1; r <= roundCount; r++) {
      colWidths.push({ wch: 12 }, { wch: 8 }, { wch: 8 }, { wch: 10 });
    }
  } else {
    for (let r = 1; r <= roundCount; r++) {
      colWidths.push({ wch: 12 }, { wch: 10 });
    }
  }
  colWidths.push({ wch: 12 }, { wch: 12 });
  ws['!cols'] = colWidths;

  const wb = XLSX.utils.book_new();
  const sheetName = `${contestType.charAt(0).toUpperCase() + contestType.slice(1)}_${year}`.substring(0, 31);
  XLSX.utils.book_append_sheet(wb, ws, sheetName);

  const todayIso = new Date().toISOString().split('T')[0];
  const fileName = `Sportschuetzen_Muhen_${contestType}_Matrix_${year}_${todayIso}.xlsx`;
  XLSX.writeFile(wb, fileName);
}
window.exportResultateMatrixToExcel = exportResultateMatrixToExcel;

/**
 * Konsolidierter 6-Reiter Excel-Export mit ExcelJS via Supabase Edge Function:
 * - 3 Auswertungs-Reiter zuerst: Auswertung_Mannschaft, Auswertung_Gruppe, Auswertung_Grenzland (absteigend nach Schnitt)
 * - 3 Rohdaten-Reiter danach: Rohdaten_Mannschaft, Rohdaten_Gruppe, Rohdaten_Grenzland
 */
async function exportResultateExcelV2() {
  const year = window._resultateYear || new Date().getFullYear();

  const buttons = document.querySelectorAll('.btn-export-excel-v2');
  buttons.forEach(btn => {
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner-border spinner-border-sm me-1.5" role="status" aria-hidden="true"></span>Generiere 3-in-1 Excel...';
  });

  try {
    const supabaseUrl = window.SUPABASE_CONFIG?.url || "https://supabase-muhen.danfamily.uk";
    const defaultAnonKey = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJyb2xlIjoiYW5vbiIsImlzcyI6InN1cGFiYXNlIiwiaWF0IjoxNzg5ODI0MTM4LCJleHAiOjE5NDc1MDQxMzh9.N6UO60NvNYVRcYc4gcDzwNGp676PNM5SkqGcbayzY3M';
    const anonKey = window.SUPABASE_CONFIG?.anonKey || defaultAnonKey;
    const session = window.authModule?.getSession?.() || null;
    const token = session?.access_token || anonKey;

    const endpoint = `${supabaseUrl}/functions/v1/export-results-excel?year=${encodeURIComponent(year)}`;

    const response = await fetch(endpoint, {
      method: "GET",
      headers: {
        "apikey": anonKey,
        "Authorization": `Bearer ${token}`
      }
    });

    if (!response.ok) {
      let errMsg = `HTTP ${response.status}: ${response.statusText}`;
      try {
        const errJson = await response.json();
        if (errJson && errJson.error) errMsg = errJson.error;
      } catch (_) {}
      throw new Error(errMsg);
    }

    const blob = await response.blob();
    const downloadUrl = window.URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = downloadUrl;
    const todayIso = new Date().toISOString().split("T")[0];
    a.download = `Sportschuetzen_Muhen_Wettkaempfe_Gesamtauswertung_${year}_${todayIso}.xlsx`;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      document.body.removeChild(a);
      window.URL.revokeObjectURL(downloadUrl);
    }, 150);

    if (typeof showToast === 'function') {
      showToast("3-in-1 Excel-Gesamtauswertung erfolgreich generiert!", "success");
    }
  } catch (err) {
    console.error("❌ Fehler beim konsolidierten Excel-Export:", err);
    alert("Fehler beim Erstellen der Excel-Gesamtauswertung: " + (err.message || String(err)));
  } finally {
    buttons.forEach(btn => {
      btn.disabled = false;
      btn.innerHTML = '<i class="fas fa-file-excel me-1.5 text-success"></i>📊 Excel (3-in-1 Mappe)';
    });
  }
}
window.exportResultateExcelV2 = exportResultateExcelV2;


