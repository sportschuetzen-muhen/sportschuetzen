// =========================================================
//  RESULTATE (Mannschaft & G & G) - Actions / Server Requests
//  Native Supabase Architecture mit Multi-Wettbewerbs-Support
// =========================================================

async function saveResultateData() {
  if (typeof hasWriteAccess === 'function' && !hasWriteAccess('resultate')) {
    await UIConfirmKit.alert({ title: 'Keine Berechtigung', message: 'Keine Schreibberechtigung für das Modul Resultate.', type: 'danger' });
    return;
  }

  if (typeof isResultateWriteLocked === 'function' && isResultateWriteLocked()) {
    await UIConfirmKit.alert({ title: 'Schreibgeschützt', message: 'Diese Saison ist archiviert oder ohne gültigen Status. Öffne als Admin bei Bedarf ein zeitbegrenztes Korrekturfenster.', type: 'warning' });
    return;
  }

  const contestType = window._resultateContestType || "grenzland";
  const year = window._resultateYear || new Date().getFullYear();
  const supa = getResultateSupabaseClient();
  const limit = getContestLimit(contestType);
  const roundCount = getContestRoundCount(contestType);
  const maxPts = (contestType === "mannschaft") ? 200 : 100;

  // 1. Validierung Punkte
  for (const r of resultateState.rows) {
    if (!r.id) {
      await UIConfirmKit.alert({ title: 'Fehlende ID', message: 'Es gibt eine Zeile ohne ID / Personennummer.', type: 'warning' });
      return;
    }
    for (let i = 1; i <= roundCount; i++) {
      if (!isValidPoints(r[`r${i}_p1`], contestType)) {
        await UIConfirmKit.alert({ title: 'Ungültige Punkte', message: `Bitte korrigiere die Punkte bei ${escapeHtml(r.name)}: Runde ${i} muss zwischen 0 und ${maxPts} liegen.`, type: 'warning' });
        return;
      }
      if (contestType === "gruppe" && i <= 3) {
        if (!isValidPoints(r[`r${i}_p2`], contestType)) {
          await UIConfirmKit.alert({ title: 'Ungültige Punkte', message: `Bitte korrigiere die Punkte bei ${escapeHtml(r.name)}: Runde ${i} (Passe 2) muss zwischen 0 und 100 liegen.`, type: 'warning' });
          return;
        }
      }
    }
  }

  // 2. Limit-Check (Sperre) – max X pro Team, Pool ausgenommen
  for (let i = 1; i <= roundCount; i++) {
    const rk = `r${i}`;
    const counts = new Map();
    resultateState.rows.forEach(r => {
      const t = (r[`${rk}_team`] || "").trim();
      if (!t || t === POOL_LABEL) return;
      counts.set(t, (counts.get(t) || 0) + 1);
    });
    for (const [team, cnt] of counts.entries()) {
      if (cnt > limit) {
        await UIConfirmKit.alert({ title: 'Team-Limit überschritten', message: `Runde ${i}: Team «${escapeHtml(team)}» hat ${cnt} Zuteilungen (max. ${limit}). Bitte korrigieren (Pool ist unbegrenzt).`, type: 'warning' });
        return;
      }
    }
  }

  if (!supa) {
    await UIConfirmKit.alert({ title: 'Fehler', message: 'Kein Supabase Client verfügbar.', type: 'danger' });
    setStatus("Fehler beim Speichern", true);
    return;
  }

  if (typeof updateResultateSaveButtonState === 'function') {
    updateResultateSaveButtonState(true);
  }

  try {
    // 3A. MANNSCHAFT (aktive Saison oder Admin-Korrekturfenster auf aktiver JM): ATOMARER SINGLE-WRITE-PATH!
    if (contestType === 'mannschaft' && resultateState.seasonStatus !== 'preparation' && resultateState.jmSeasonYear === Number(year)) {
      const origRows = window._resultateOriginalRows || [];
      const changedEntries = [];
      const touchedRounds = new Set();

      resultateState.rows.forEach(r => {
        const orig = origRows.find(o => String(o.id) === String(r.id));
        const roundsObj = {};
        let rowChanged = !orig || r.stellung !== orig.stellung;

        for (let i = 1; i <= 7; i++) {
          const teamVal = (r[`r${i}_team`] || '').trim() === POOL_LABEL ? '' : (r[`r${i}_team`] || '').trim();
          const origTeam = orig ? ((orig[`r${i}_team`] || '').trim() === POOL_LABEL ? '' : (orig[`r${i}_team`] || '').trim()) : null;
          const ptsRaw = r[`r${i}_p1`];
          const ptsVal = (ptsRaw === '' || ptsRaw === null || ptsRaw === undefined) ? null : parseInt(String(ptsRaw), 10);
          const origPtsRaw = orig ? orig[`r${i}_p1`] : null;
          const origPtsVal = (origPtsRaw === '' || origPtsRaw === null || origPtsRaw === undefined) ? null : parseInt(String(origPtsRaw), 10);

          if (!orig || teamVal !== origTeam || ptsVal !== origPtsVal) {
            roundsObj[String(i)] = { team: teamVal, points: ptsVal };
            touchedRounds.add(i);
            rowChanged = true;
          }
        }

        if (rowChanged) {
          changedEntries.push({
            person_number: String(r.id),
            name: String(r.name || '').trim(),
            stellung: String(r.stellung || 'liegend'),
            is_auto_r2: r._autoR2 !== false,
            is_auto_r3: r._autoR3 !== false,
            rounds: roundsObj
          });
        }
      });

      if (changedEntries.length === 0) {
        resultateState.isDirty = false;
        setStatus("✅ Gespeichert", false);
        if (typeof updateResultateSaveButtonState === 'function') updateResultateSaveButtonState(false);
        return;
      }

      const roundsArr = touchedRounds.size > 0 ? Array.from(touchedRounds).sort((a, b) => a - b) : [1];
      const { data: rpcRes, error: rpcErr } = await supa.rpc('save_smm_results_atomic', {
        p_year: Number(year),
        p_source: 'resultate_save',
        p_rounds: roundsArr,
        p_expected_results_version: resultateState.resultsVersion,
        p_expected_jm_version: resultateState.jmVersion,
        p_entries: changedEntries
      });

      if (rpcErr) throw rpcErr;

      resultateState.resultsVersion = rpcRes?.results_version ?? resultateState.resultsVersion;
      resultateState.jmVersion = rpcRes?.jm_version ?? resultateState.jmVersion;
      if (resultateState.seasonsMeta && resultateState.seasonsMeta[Number(year)]) {
        resultateState.seasonsMeta[Number(year)].results_version = resultateState.resultsVersion;
      }

      // JM-Cache invalidieren, damit beim Modulwechsel frisch geladen wird
      const jmSel = document.getElementById('jm-history-select');
      if (jmSel) delete jmSel.dataset.loadedYear;

      resultateState.isDirty = false;
      window._resultateOriginalRows = JSON.parse(JSON.stringify(resultateState.rows));
      setStatus("✅ Atomar gespeichert (inkl. JM-Sync)", false);
      if (typeof showToast === 'function') showToast('✅ Resultate & Jahresmeisterschaft atomar gespeichert.', 'success');
      if (typeof updateResultateSaveButtonState === 'function') updateResultateSaveButtonState(false);
      return;
    }

    // 3B. GRUPPE / GRENZLAND / PREPARATION: Optimistic-Lock-Prüfung auf contest_seasons.results_version
    const { data: curSeason, error: csErr } = await supa
      .from('contest_seasons')
      .select('status, results_version')
      .eq('contest_type', contestType)
      .eq('year', year)
      .maybeSingle();

    if (csErr) throw csErr;
    if (!curSeason) throw new Error(`SEASON_METADATA_MISSING: Für ${contestType} (${year}) fehlen Saison-Metadaten.`);
    if (resultateState.resultsVersion !== null && Number(curSeason.results_version) !== Number(resultateState.resultsVersion)) {
      throw new Error(`CONFLICT_STALE_DATA: Die Resultate wurden inzwischen geändert (erwartet v${resultateState.resultsVersion}, aktuell v${curSeason.results_version}).`);
    }

    const supaRows = resultateState.rows.map(r => mapContestResultToSupabase(r, contestType, year));
    const { error } = await supa.from('contest_results').upsert(supaRows, {
      onConflict: 'contest_type,year,person_number'
    });
    if (error) throw error;

    // Neue results_version nachladen
    const { data: newSeason } = await supa
      .from('contest_seasons')
      .select('results_version')
      .eq('contest_type', contestType)
      .eq('year', year)
      .maybeSingle();
    if (newSeason) {
      resultateState.resultsVersion = newSeason.results_version;
      if (resultateState.seasonsMeta && resultateState.seasonsMeta[Number(year)]) {
        resultateState.seasonsMeta[Number(year)].results_version = newSeason.results_version;
      }
    }

    window._resultateIsSupabase = true;
    resultateState.isDirty = false;
    window._resultateOriginalRows = JSON.parse(JSON.stringify(resultateState.rows));
    setStatus("✅ Gespeichert", false);
    if (typeof showToast === 'function') showToast('✅ Resultate gespeichert.', 'success');
    if (typeof updateResultateSaveButtonState === 'function') updateResultateSaveButtonState(false);
  } catch (supaErr) {
    const msg = supaErr.message || String(supaErr);
    const isConflict = msg.includes('CONFLICT_STALE_DATA') || supaErr.code === '40001';
    if (typeof updateResultateSaveButtonState === 'function') updateResultateSaveButtonState(false);
    setStatus("Fehler beim Speichern", true);
    if (isConflict) {
      const reloadNow = await UIConfirmKit.confirm({
        title: 'Zwischenzeitliche Änderung erkannt',
        message: `Die Daten wurden zwischenzeitlich in einem anderen Fenster oder Modul aktualisiert. Um Überschreibungen zu verhindern, wurde nicht gespeichert.<br><br><small class="text-muted">${escapeHtml(msg)}</small><br><br>Möchtest du jetzt den aktuellen Stand neu laden?`,
        type: 'warning',
        confirmText: 'Neu laden',
        cancelText: 'Hier bleiben'
      });
      if (reloadNow) await loadResultateData(true);
    } else {
      await UIConfirmKit.alert({
        title: 'Fehler beim Speichern',
        message: escapeHtml(msg),
        type: 'danger'
      });
    }
  }
}

async function syncSetupToResultate() {
  if (typeof isResultateWriteLocked === 'function' && isResultateWriteLocked()) {
    await UIConfirmKit.alert({ title: 'Schreibgeschützt', message: 'Diese Saison ist archiviert oder ohne gültigen Status.', type: 'warning' });
    return;
  }
  const btn = document.querySelector('button[onclick="syncSetupToResultate()"]');
  const origText = btn ? btn.innerHTML : '';
  if (btn) { btn.disabled = true; btn.innerHTML = '⏳ Syncing…'; }

  const supa = getResultateSupabaseClient();
  const contestType = window._resultateContestType || "grenzland";
  const year = window._resultateYear || new Date().getFullYear();
  const contestTitle = contestType === 'grenzland' ? 'Grenzland-Cup' : (contestType === 'mannschaft' ? 'Mannschaft' : 'Gruppe (SGM)');

  if (supa) {
    try {
      // 1. Setups aus contest_setups abfragen
      const { data: setupData, error: sErr } = await supa
        .from('contest_setups')
        .select('*')
        .eq('contest_type', contestType)
        .eq('year', year);

      if (sErr) throw sErr;

      if (!setupData || setupData.length === 0) {
        // Keine Schützen im Setup erfasst -> Intelligenter Dialog mit Optionen
        await openEmptySetupModal(contestType, year);
        return;
      }

      // 2. Bestehende Resultate für diesen Contest & Jahr laden
      const { data: existingRows, error: rErr } = await supa
        .from('contest_results')
        .select('*')
        .eq('contest_type', contestType)
        .eq('year', year);

      if (rErr) throw rErr;

      const setupShooterMap = new Map(setupData.map(s => [String(s.person_number), s]));
      const existingShooterMap = new Map((existingRows || []).map(r => [String(r.person_number), r]));

      // Sicherheitsbestätigung vor dem Ersetzen der Teams
      const proceed = confirm(
        `Möchtest du die Teams für ${contestTitle} (${year}) aus dem Team-Setup übernehmen?\n\n` +
        `Die Teams werden durch die ${setupData.length} Schützen aus dem Team Manager ersetzt.\n` +
        `• Schützen im Setup werden ihren Teams und Stellungen zugewiesen.\n` +
        `• Bestehende Schützen mit Punkten, die nicht mehr im Team sind, werden in den Pool verschoben.\n` +
        `• Bisherige Schützen ohne Punkte, die nicht im Setup sind, werden entfernt.`
      );
      if (!proceed) return;

      setStatus(`Synchronisiere Team-Setup für ${contestTitle} (${year})…`, false);

      const toUpsert = [];
      const toDeletePersonNumbers = [];

      // 3. Alle Schützen aus dem Setup übernehmen
      for (const s of setupData) {
        const pNum = String(s.person_number);
        const team = (s.team || "").trim();
        const stellung = s.stellung || "liegend";
        const existing = existingShooterMap.get(pNum);

        if (existing) {
          // Bestehender Schütze: Team und Stellung aktualisieren, geschossene Punkte behalten
          const updated = { ...existing };
          updated.name = s.name || existing.name;
          updated.stellung = stellung;
          for (let i = 1; i <= 7; i++) {
            updated[`r${i}_team`] = team;
          }
          toUpsert.push(updated);
        } else {
          // Neuer Schütze: In contest_results anlegen mit Team & Stellung, Punkte null
          const newRow = {
            id: `${contestType}_${year}_${pNum}`,
            contest_type: contestType,
            year: year,
            person_number: pNum,
            name: s.name,
            stellung: stellung,
            is_auto_r2: true,
            is_auto_r3: true
          };
          for (let i = 1; i <= 7; i++) {
            newRow[`r${i}_team`] = team;
            newRow[`r${i}_p1`] = null;
            if (i <= 3) newRow[`r${i}_p2`] = null;
          }
          toUpsert.push(newRow);
        }
      }

      // 4. Bestehende Schützen prüfen, die NICHT im Team-Setup sind
      let movedToPoolCount = 0;
      for (const [pNum, existing] of existingShooterMap.entries()) {
        if (!setupShooterMap.has(pNum)) {
          // Hat dieser Schütze geschossene Punkte?
          const hasPoints = [1, 2, 3, 4, 5, 6, 7].some(i => {
            const p1 = existing[`r${i}_p1`];
            const p2 = existing[`r${i}_p2`];
            return (p1 !== null && p1 !== "" && p1 !== undefined) || (p2 !== null && p2 !== "" && p2 !== undefined);
          });

          if (hasPoints) {
            // Hat Punkte: In den Pool verschieben (team = ""), damit keine Resultate verloren gehen, aber Teams sauber bleiben!
            const inPool = { ...existing };
            for (let i = 1; i <= 7; i++) {
              inPool[`r${i}_team`] = "";
            }
            toUpsert.push(inPool);
            movedToPoolCount++;
          } else {
            // Hat KEINE Punkte und ist nicht im Setup: Aus Resultaten entfernen (ersetzt)
            toDeletePersonNumbers.push(pNum);
          }
        }
      }

      // 5. In Supabase ausführen
      if (toDeletePersonNumbers.length > 0) {
        const { error: delErr } = await supa
          .from('contest_results')
          .delete()
          .eq('contest_type', contestType)
          .eq('year', year)
          .in('person_number', toDeletePersonNumbers);
        if (delErr) throw delErr;
      }

      if (toUpsert.length > 0) {
        const { error: upsErr } = await supa
          .from('contest_results')
          .upsert(toUpsert, { onConflict: 'contest_type,year,person_number' });
        if (upsErr) throw upsErr;
      }

      let infoMsg = `✅ Erfolgreich: Teams für ${contestTitle} (${year}) wurden aus dem Team-Setup übernommen.\n\n` +
        `• ${setupData.length} Schützen im Team-Setup synchronisiert.`;
      if (movedToPoolCount > 0) {
        infoMsg += `\n• ${movedToPoolCount} Schütze(n) mit Punkten in den Pool verschoben.`;
      }
      if (toDeletePersonNumbers.length > 0) {
        infoMsg += `\n• ${toDeletePersonNumbers.length} ersetzte(r) Schütze(n) ohne Punkte entfernt.`;
      }

      alert(infoMsg);
      await loadResultateData(true);
    } catch (err) {
      console.warn("Supabase Setup-Sync:", err);
      alert("Fehler beim Synchronisieren des Setups: " + (err.message || err));
    } finally {
      if (btn) { btn.disabled = false; btn.innerHTML = origText; }
    }
  } else {
    alert("Fehler: Kein Supabase-Client verfügbar.");
    if (btn) { btn.disabled = false; btn.innerHTML = origText; }
  }
}

/**
 * Öffnet einen Auswahldialog wenn im Team Manager (contest_setups) für diesen Wettbewerb
 * noch keine Schützen erfasst sind (z. B. bei Grenzland vor dem ersten PDF-Import).
 */
async function openEmptySetupModal(contestType, year) {
  const supa = getResultateSupabaseClient();
  const prevYear = year - 1;
  let prevCount = 0;
  let currentResCount = 0;

  if (supa) {
    try {
      const [prevSetupsRes, prevResultsRes, curResultsRes] = await Promise.allSettled([
        supa.from('contest_setups').select('person_number', { count: 'exact', head: true }).eq('contest_type', contestType).eq('year', prevYear),
        supa.from('contest_results').select('person_number', { count: 'exact', head: true }).eq('contest_type', contestType).eq('year', prevYear),
        supa.from('contest_results').select('person_number', { count: 'exact', head: true }).eq('contest_type', contestType).eq('year', year)
      ]);
      const prevSetupsCnt = (prevSetupsRes.status === 'fulfilled' && prevSetupsRes.value.count) || 0;
      const prevResCnt = (prevResultsRes.status === 'fulfilled' && prevResultsRes.value.count) || 0;
      prevCount = prevSetupsCnt || prevResCnt;
      currentResCount = (curResultsRes.status === 'fulfilled' && curResultsRes.value.count) || 0;
    } catch (e) {
      console.warn("Konnte Vorjahres-Zähler nicht ermitteln:", e);
    }
  }

  let modalEl = document.getElementById('modal-empty-setup-dialog');
  if (!modalEl) {
    modalEl = document.createElement('div');
    modalEl.id = 'modal-empty-setup-dialog';
    modalEl.className = 'modal fade';
    modalEl.tabIndex = -1;
    document.body.appendChild(modalEl);
  }

  const contestTitle = contestType === 'grenzland' ? 'Grenzland-Cup' : (contestType === 'mannschaft' ? 'Mannschaft' : 'Gruppe (SGM)');

  modalEl.innerHTML = `
    <div class="modal-dialog modal-dialog-centered modal-lg">
      <div class="modal-content border-0 shadow-lg rounded-4 overflow-hidden">
        <div class="modal-header bg-dark text-white border-0 py-3">
          <h5 class="modal-title fw-bold">
            <i class="fas fa-users-cog text-info me-2"></i>Team-Setup für ${escapeHtml(contestTitle)} (${year})
          </h5>
          <button type="button" class="btn-close btn-close-white" data-bs-dismiss="modal" aria-label="Close"></button>
        </div>
        <div class="modal-body p-4">
          <div class="alert alert-warning border-0 rounded-3 d-flex align-items-center mb-4">
            <i class="fas fa-exclamation-circle fa-2x text-warning me-3"></i>
            <div>
              <div class="fw-bold">Keine Schützen im Team Manager erfasst</div>
              <div class="small text-muted">
                In <code>public.contest_setups</code> wurden für <strong>${escapeHtml(contestTitle)} (${year})</strong> bisher keine Schützen-Zuteilungen hinterlegt.
              </div>
            </div>
          </div>

          <p class="text-muted mb-3">Wie möchtest du das Team-Setup initialisieren?</p>

          <div class="row g-3">
            ${currentResCount > 0 ? `
              <div class="col-12">
                <div class="card border rounded-3 p-3 h-100 bg-light border-primary-subtle shadow-sm">
                  <div class="d-flex justify-content-between align-items-center flex-wrap gap-2">
                    <div>
                      <div class="fw-bold text-dark"><i class="fas fa-database text-primary me-2"></i>Aus bestehenden Resultaten (${currentResCount} Schützen)</div>
                      <div class="small text-muted">Für ${year} sind bereits Schützen in den Resultaten vorhanden. Diese jetzt ins Team-Setup (Team Manager) übernehmen.</div>
                    </div>
                    <button class="btn btn-primary fw-bold btn-sm px-3" onclick="syncResultsToSetupAction('${escapeHtml(contestType)}', ${year})">
                      <i class="fas fa-sync-alt me-1"></i>Jetzt übernehmen
                    </button>
                  </div>
                </div>
              </div>
            ` : ''}

            <div class="col-12 col-md-6">
              <div class="card border rounded-3 p-3 h-100 bg-light d-flex flex-column justify-content-between shadow-sm">
                <div>
                  <div class="fw-bold text-dark mb-1"><i class="fas fa-history text-info me-2"></i>Aus Vorjahr (${prevYear}) übernehmen</div>
                  <div class="small text-muted mb-3">
                    Übernimmt die Schützen und Team-Zuteilungen aus der Saison ${prevYear} (ohne Punkte).
                    ${prevCount > 0 ? `<br><span class="badge bg-info-subtle text-info border border-info-subtle mt-1">${prevCount} Schützen verfügbar</span>` : ''}
                  </div>
                </div>
                <button class="btn btn-outline-primary btn-sm fw-bold w-100 mt-2" onclick="importSetupFromPreviousYearAction('${escapeHtml(contestType)}', ${year}, ${prevYear})">
                  <i class="fas fa-arrow-alt-circle-down me-1"></i>Aus Vorjahr (${prevYear}) laden
                </button>
              </div>
            </div>

            <div class="col-12 col-md-6">
              <div class="card border rounded-3 p-3 h-100 bg-light d-flex flex-column justify-content-between shadow-sm">
                <div>
                  <div class="fw-bold text-dark mb-1"><i class="fas fa-file-pdf text-success me-2"></i>Teams leer lassen</div>
                  <div class="small text-muted mb-3">
                    Empfohlen bei Grenzland: Die Teams bleiben vorerst leer. Vorhandene Schützen-Einträge für diese Saison werden entfernt. Sobald die erste offizielle PDF-Rangliste vorliegt, werden die Teams und Schützen beim Ranglisten-Import vollautomatisch gebildet.
                  </div>
                </div>
                <button class="btn btn-outline-success btn-sm fw-bold w-100 mt-2" onclick="leaveTeamsEmptyForPdfAction('${escapeHtml(contestType)}', ${year})">
                  <i class="fas fa-check me-1"></i>Teams leer lassen & auf PDF warten
                </button>
              </div>
            </div>
          </div>
        </div>
        <div class="modal-footer border-0 bg-light p-3">
          <button type="button" class="btn btn-secondary btn-sm px-3" data-bs-dismiss="modal">Abbrechen</button>
        </div>
      </div>
    </div>
  `;

  const modal = bootstrap.Modal.getOrCreateInstance(modalEl);
  modal.show();
}
window.openEmptySetupModal = openEmptySetupModal;

/**
 * Synchronisiert bestehende contest_results ins contest_setups (Team Manager).
 */
async function syncResultsToSetupAction(contestType, year) {
  const supa = getResultateSupabaseClient();
  if (!supa) return alert("Kein Supabase Client verfügbar.");

  try {
    const { data: resRows, error: rErr } = await supa
      .from('contest_results')
      .select('*')
      .eq('contest_type', contestType)
      .eq('year', year);

    if (rErr) throw rErr;
    if (!resRows || resRows.length === 0) {
      alert(`Keine Resultate für ${contestType} (${year}) gefunden.`);
      return;
    }

    const setupRows = resRows.map(r => {
      const team = (r.r1_team || r.r2_team || r.r3_team || "").trim();
      return {
        id: `setup_${contestType}_${year}_${r.person_number}`,
        contest_type: contestType,
        year: year,
        person_number: String(r.person_number),
        name: r.name,
        team: team === POOL_LABEL ? "" : team,
        stellung: r.stellung || "liegend"
      };
    });

    // Zuerst bestehende Setups für diesen Contest & Jahr löschen (verhindert alte Verwaiste)
    await supa.from('contest_setups').delete().eq('contest_type', contestType).eq('year', year);

    const { error: sErr } = await supa.from('contest_setups').upsert(setupRows, {
      onConflict: 'contest_type,year,person_number'
    });
    if (sErr) throw sErr;

    const modalEl = document.getElementById('modal-empty-setup-dialog');
    if (modalEl) {
      const modal = bootstrap.Modal.getInstance(modalEl);
      if (modal) modal.hide();
    }

    alert(`✅ Erfolgreich: ${setupRows.length} Schützen aus den Resultaten ins Team-Setup (Team Manager) übernommen.`);
    await loadResultateData(true);
  } catch (err) {
    console.error("Fehler beim Synchronisieren der Resultate ins Setup:", err);
    alert("Fehler bei der Synchronisation: " + (err.message || err));
  }
}
window.syncResultsToSetupAction = syncResultsToSetupAction;

/**
 * Übernimmt Schützen und Team-Zuweisungen aus dem Vorjahr (Punkte null).
 */
async function importSetupFromPreviousYearAction(contestType, year, prevYear) {
  const supa = getResultateSupabaseClient();
  if (!supa) return alert("Kein Supabase Client verfügbar.");

  try {
    let sourceShooters = [];
    const { data: prevSetups, error: sErr } = await supa
      .from('contest_setups')
      .select('*')
      .eq('contest_type', contestType)
      .eq('year', prevYear);

    if (!sErr && prevSetups && prevSetups.length > 0) {
      sourceShooters = prevSetups.map(s => ({
        person_number: String(s.person_number),
        name: s.name,
        team: (s.team || "").trim(),
        stellung: s.stellung || "liegend"
      }));
    } else {
      const { data: prevResults, error: rErr } = await supa
        .from('contest_results')
        .select('*')
        .eq('contest_type', contestType)
        .eq('year', prevYear);

      if (!rErr && prevResults && prevResults.length > 0) {
        sourceShooters = prevResults.map(r => ({
          person_number: String(r.person_number),
          name: r.name,
          team: (r.r1_team || r.r2_team || r.r3_team || "").trim(),
          stellung: r.stellung || "liegend"
        }));
      }
    }

    if (sourceShooters.length === 0) {
      alert(`ℹ️ Im Vorjahr (${prevYear}) wurden für ${contestType} keine Schützen im Setup oder in den Resultaten gefunden.`);
      return;
    }

    const newSetups = sourceShooters.map(s => ({
      id: `setup_${contestType}_${year}_${s.person_number}`,
      contest_type: contestType,
      year: year,
      person_number: s.person_number,
      name: s.name,
      team: s.team === POOL_LABEL ? "" : s.team,
      stellung: s.stellung || "liegend"
    }));

    const newResults = sourceShooters.map(s => {
      const row = {
        id: `${contestType}_${year}_${s.person_number}`,
        contest_type: contestType,
        year: year,
        person_number: s.person_number,
        name: s.name,
        stellung: s.stellung || "liegend",
        is_auto_r2: true,
        is_auto_r3: true
      };
      for (let i = 1; i <= 7; i++) {
        row[`r${i}_team`] = s.team;
        row[`r${i}_p1`] = null;
        if (i <= 3) row[`r${i}_p2`] = null;
      }
      return row;
    });

    // Sauberes Ersetzen für das neue Jahr (kein Überfüllen durch Altbestände)
    await Promise.all([
      supa.from('contest_setups').delete().eq('contest_type', contestType).eq('year', year),
      supa.from('contest_results').delete().eq('contest_type', contestType).eq('year', year)
    ]);

    const [insSetupsRes, insResultsRes] = await Promise.all([
      supa.from('contest_setups').upsert(newSetups, { onConflict: 'contest_type,year,person_number' }),
      supa.from('contest_results').upsert(newResults, { onConflict: 'contest_type,year,person_number' })
    ]);

    if (insSetupsRes.error) throw insSetupsRes.error;
    if (insResultsRes.error) throw insResultsRes.error;

    const modalEl = document.getElementById('modal-empty-setup-dialog');
    if (modalEl) {
      const modal = bootstrap.Modal.getInstance(modalEl);
      if (modal) modal.hide();
    }

    alert(`✅ Erfolgreich: ${sourceShooters.length} Schützen aus der Saison ${prevYear} für ${year} übernommen.`);
    await loadResultateData(true);
  } catch (err) {
    console.error("Fehler beim Vorjahres-Import:", err);
    alert("Fehler bei der Vorjahres-Übernahme: " + (err.message || err));
  }
}
window.importSetupFromPreviousYearAction = importSetupFromPreviousYearAction;

/**
 * Belässt Teams leer, damit diese beim ersten PDF-Ranglisten-Import gebildet werden.
 * Bereinigt bestehende Daten in contest_results und contest_setups für diese Saison.
 */
async function leaveTeamsEmptyForPdfAction(contestType, year) {
  if (typeof isResultateWriteLocked === 'function' && isResultateWriteLocked()) {
    await UIConfirmKit.alert({ title: 'Schreibgeschützt', message: 'Diese Saison ist archiviert oder ohne gültigen Status.', type: 'warning' });
    return;
  }
  const supa = getResultateSupabaseClient();
  const contestTitle = contestType === 'grenzland' ? 'Grenzland-Cup' : (contestType === 'mannschaft' ? 'Mannschaft' : 'Gruppe (SGM)');
  const currentCount = (resultateState.rows && resultateState.rows.length) || 0;

  if (currentCount > 0) {
    const proceed = confirm(
      `Möchtest du alle bestehenden Einträge (${currentCount} Schützen) für ${contestTitle} (${year}) wirklich entfernen?\n\n` +
      `Die Einträge werden gelöscht, damit du mit leeren Teams auf den offiziellen PDF-Ranglisten-Import warten kannst.`
    );
    if (!proceed) return;
  }

  const modalEl = document.getElementById('modal-empty-setup-dialog');
  if (modalEl) {
    const modal = bootstrap.Modal.getInstance(modalEl);
    if (modal) modal.hide();
  }

  if (supa) {
    try {
      setStatus(`Bereinige Daten für ${contestTitle} (${year})…`, false);

      // 1. contest_results für diese Saison löschen
      const { error: delResErr } = await supa
        .from('contest_results')
        .delete()
        .eq('contest_type', contestType)
        .eq('year', year);
      if (delResErr) throw delResErr;

      // 2. contest_setups für diese Saison bereinigen
      const { error: delSetupErr } = await supa
        .from('contest_setups')
        .delete()
        .eq('contest_type', contestType)
        .eq('year', year);
      if (delSetupErr) console.warn("Hinweis beim Löschen von contest_setups:", delSetupErr);

      // 3. Lokalen State leeren
      resultateState.rows = [];
      resultateState.isDirty = false;
      window._resultateOriginalRows = [];

      // 4. UI neu laden & synchronisieren
      await loadResultateData(true);

      setStatus(`Teams für ${contestTitle} geleert (bereit für PDF-Ranglisten-Import)`, false);
      alert(`✅ Die bestehenden Daten für ${contestTitle} (${year}) wurden entfernt.\n\nDie Teams sind nun leer. Sobald die erste offizielle Rangliste (PDF) vorliegt, wähle im Menü «⚡ Aktionen -> Grenzland Rangliste importieren (PDF)». Die Teams und Schützen werden dabei vollautomatisch gebildet.`);
    } catch (err) {
      console.error("Fehler beim Bereinigen der Teams:", err);
      alert("Fehler beim Entfernen der bestehenden Daten: " + (err.message || err));
      setStatus("Fehler beim Bereinigen", true);
    }
  } else {
    resultateState.rows = [];
    resultateState.isDirty = false;
    window._resultateOriginalRows = [];
    renderUI();
    setStatus(`Teams für ${contestTitle} lokal geleert`, false);
  }
}
window.leaveTeamsEmptyForPdfAction = leaveTeamsEmptyForPdfAction;

async function syncJmToContestMannschaftAction() {
  const supa = getResultateSupabaseClient();
  if (!supa) {
    await UIConfirmKit.alert({ title: 'Fehler', message: 'Kein Supabase-Client verfügbar.', type: 'danger' });
    return;
  }
  const year = window._resultateYear || new Date().getFullYear();
  const confirmed = await UIConfirmKit.confirm({
    title: 'Punkte aus Jahresmeisterschaft synchronisieren',
    message: `Möchtest du die SMM-Rundenpunkte (1–7) für <strong>${year}</strong> aus der Jahresmeisterschaft übernehmen?<br><br>Team-Zuteilungen aus dem Team Manager werden dabei <strong>nicht</strong> verändert (reiner Punkte-Abgleich).`,
    type: 'primary',
    confirmText: 'Punkte synchronisieren'
  });
  if (!confirmed) return;

  try {
    setStatus("Synchronisiere Punkte aus Jahresmeisterschaft…", false);
    const { data, error } = await supa.rpc('sync_jm_to_contest_mannschaft', {
      p_year: Number(year),
      p_sync_teams: false
    });
    if (error) throw error;

    await UIConfirmKit.alert({
      title: 'Synchronisation erfolgreich',
      message: `• ${data?.updated_count || 0} Schützen-Ergebnisse wurden aktualisiert.<br>• Team-Zuteilungen blieben unverändert.`,
      type: 'info'
    });
    await loadResultateData(true);
  } catch (err) {
    console.error("Fehler bei JM-Synchronisation:", err);
    await UIConfirmKit.alert({ title: 'Fehler bei der Synchronisation', message: escapeHtml(err.message || String(err)), type: 'danger' });
    setStatus("Fehler", true);
  }
}
window.syncJmToContestMannschaftAction = syncJmToContestMannschaftAction;

async function pushOneSignalGrenzland() {
  await UIConfirmKit.alert({
    title: 'Push-Mitteilungen',
    message: 'Mobile Push-Mitteilungen werden über native Supabase Edge Functions verwaltet.',
    type: 'info'
  });
}

async function openResultateCorrectionWindow() {
  const contestType = window._resultateContestType || 'mannschaft';
  const year = window._resultateYear || new Date().getFullYear();
  if (!window.SeasonGuardUI) return;
  await window.SeasonGuardUI.openCorrectionWindow('resultate', contestType, year, async () => {
    await loadResultateData(true);
  });
}
window.openResultateCorrectionWindow = openResultateCorrectionWindow;

async function closeResultateCorrectionWindow() {
  const win = resultateState.activeCorrectionWindow;
  if (!win || !window.SeasonGuardUI) return;
  await window.SeasonGuardUI.closeCorrectionWindow(win.id, async () => {
    await loadResultateData(true);
  });
}
window.closeResultateCorrectionWindow = closeResultateCorrectionWindow;

async function openInitContestSeasonModal() {
  const supa = getResultateSupabaseClient();
  if (!supa) return;
  const contestType = window._resultateContestType || 'mannschaft';
  const sourceYear = Number(window._resultateYear || new Date().getFullYear());
  const contestLabel = contestType === 'mannschaft' ? 'Mannschaft (SMM)' : (contestType === 'gruppe' ? 'Gruppe (SGM)' : 'Grenzland');

  const res = await UIConfirmKit.prompt({
    title: `Neue Saison vorbereiten (${contestLabel})`,
    message: `Erstellt eine neue Saison im Status <strong>Vorbereitung</strong>. Die bestehende Saison ${sourceYear} bleibt dabei vollständig unverändert.`,
    confirmText: 'Vorbereitungssaison anlegen',
    fields: [
      {
        name: 'targetYear',
        label: 'Neues Zieljahr *',
        type: 'number',
        defaultValue: String(sourceYear + 1),
        required: true
      }
    ],
    validate: (vals) => {
      const y = parseInt(vals.targetYear, 10);
      if (isNaN(y) || y < 2000 || y > 2100) return 'Bitte gib ein gültiges Jahr zwischen 2000 und 2100 ein.';
      if (resultateState.seasonsMeta && resultateState.seasonsMeta[y]) return `Die Saison ${y} existiert bereits.`;
      return null;
    }
  });
  if (!res) return;

  const targetYear = parseInt(res.targetYear, 10);
  const copyTeams = await UIConfirmKit.confirm({
    title: 'Teams & Schützen übernehmen?',
    message: `Möchtest du die Teams und Schützen (ohne Punkte) aus der Saison ${sourceYear} als Startgerüst in ${targetYear} übernehmen?`,
    type: 'primary',
    confirmText: 'Ja, Teams übernehmen',
    cancelText: 'Nein, leer anlegen'
  });

  try {
    const { data, error } = await supa.rpc('init_contest_season', {
      p_contest_type: contestType,
      p_source_year: sourceYear,
      p_target_year: targetYear,
      p_copy_teams: copyTeams
    });
    if (error) throw error;

    await UIConfirmKit.alert({
      title: 'Vorbereitungssaison angelegt',
      message: `Saison <strong>${targetYear}</strong> (${escapeHtml(contestLabel)}) wurde im Status <strong>Vorbereitung</strong> erstellt.<br><br>` +
               `• Teams kopiert: ${data?.copied_teams ?? 0}<br>• Setups kopiert: ${data?.copied_setups ?? 0}<br>• Schützen-Gerüst: ${data?.copied_results ?? 0}`,
      type: 'info'
    });
    window._resultateYear = targetYear;
    await loadResultateData(true);
  } catch (err) {
    await UIConfirmKit.alert({ title: 'Fehler', message: escapeHtml(err.message || String(err)), type: 'danger' });
  }
}
window.openInitContestSeasonModal = openInitContestSeasonModal;

async function archiveCurrentContestSeasonAction() {
  const supa = getResultateSupabaseClient();
  if (!supa) return;
  const contestType = window._resultateContestType || 'mannschaft';
  const year = Number(window._resultateYear || new Date().getFullYear());
  const contestLabel = contestType === 'mannschaft' ? 'Mannschaft (SMM)' : (contestType === 'gruppe' ? 'Gruppe (SGM)' : 'Grenzland');

  const ok = await UIConfirmKit.confirm({
    title: `Saison ${year} unwiderruflich archivieren?`,
    message: `Die Saison <strong>${contestLabel} ${year}</strong> wird auf <strong>Archiv (schreibgeschützt)</strong> gesetzt.<br><br>Spätere Korrekturen sind danach nur noch über ein zeitbegrenztes, protokolliertes Admin-Korrekturfenster möglich. Es wird automatisch <strong>kein</strong> neues Jahr gestartet.`,
    type: 'danger',
    confirmText: `Saison ${year} archivieren`
  });
  if (!ok) return;

  try {
    const { error } = await supa.rpc('archive_contest_season', {
      p_contest_type: contestType,
      p_year: year,
      p_reason: `Saisonabschluss ${year} via Vorstandsportal`
    });
    if (error) throw error;

    await UIConfirmKit.alert({
      title: 'Saison archiviert',
      message: `Die Saison <strong>${contestLabel} ${year}</strong> ist jetzt schreibgeschützt im Archiv gespeichert.`,
      type: 'info'
    });
    await loadResultateData(true);
  } catch (err) {
    await UIConfirmKit.alert({ title: 'Fehler beim Archivieren', message: escapeHtml(err.message || String(err)), type: 'danger' });
  }
}
window.archiveCurrentContestSeasonAction = archiveCurrentContestSeasonAction;

async function activateCurrentContestSeasonAction() {
  const supa = getResultateSupabaseClient();
  if (!supa) return;
  const contestType = window._resultateContestType || 'mannschaft';
  const year = Number(window._resultateYear || new Date().getFullYear());
  const contestLabel = contestType === 'mannschaft' ? 'Mannschaft (SMM)' : (contestType === 'gruppe' ? 'Gruppe (SGM)' : 'Grenzland');

  const ok = await UIConfirmKit.confirm({
    title: `Saison ${year} aktivieren?`,
    message: `Die Vorbereitungssaison <strong>${contestLabel} ${year}</strong> wird zur <strong>aktiven Saison</strong> (für Portal, Website und App).<br><br>Falls eine frühere Saison noch aktiv ist, blockiert das System den Vorgang bis diese bewusst archiviert wurde.`,
    type: 'warning',
    confirmText: `Saison ${year} aktivieren`
  });
  if (!ok) return;

  try {
    const { error } = await supa.rpc('activate_contest_season', {
      p_contest_type: contestType,
      p_target_year: year,
      p_reason: `Saisonstart ${year} via Vorstandsportal`
    });
    if (error) throw error;

    await UIConfirmKit.alert({
      title: 'Saison aktiviert',
      message: `Die Saison <strong>${contestLabel} ${year}</strong> ist jetzt aktiv.`,
      type: 'info'
    });
    await loadResultateData(true);
  } catch (err) {
    await UIConfirmKit.alert({
      title: 'Aktivierung nicht möglich',
      message: escapeHtml(err.message || String(err)),
      type: 'danger'
    });
  }
}
window.activateCurrentContestSeasonAction = activateCurrentContestSeasonAction;

async function executeArchiveSeasonAction() {
  // Rückwärtskompatibilität -> leitet auf die getrennte Vorbereitungs-Aktion um
  await openInitContestSeasonModal();
}
window.executeArchiveSeasonAction = executeArchiveSeasonAction;

