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

    // 3B. GRUPPE / GRENZLAND: Atomare RPC public.save_contest_results_atomic (kein Client-TOCTOU-Upsert!)
    if (contestType === 'gruppe' || contestType === 'grenzland') {
      const origRows = window._resultateOriginalRows || [];
      const changedEntries = [];

      resultateState.rows.forEach(r => {
        const orig = origRows.find(o => String(o.id) === String(r.id));
        const roundsObj = {};
        let rowChanged = !orig || r.stellung !== orig.stellung || (r._autoR2 !== false) !== (orig._autoR2 !== false) || (r._autoR3 !== false) !== (orig._autoR3 !== false);

        for (let i = 1; i <= 3; i++) {
          const teamVal = (r[`r${i}_team`] || '').trim() === POOL_LABEL ? '' : (r[`r${i}_team`] || '').trim();
          const origTeam = orig ? ((orig[`r${i}_team`] || '').trim() === POOL_LABEL ? '' : (orig[`r${i}_team`] || '').trim()) : null;
          const p1Raw = r[`r${i}_p1`];
          const p1Val = (p1Raw === '' || p1Raw === null || p1Raw === undefined) ? null : parseInt(String(p1Raw), 10);
          const origP1Raw = orig ? orig[`r${i}_p1`] : null;
          const origP1Val = (origP1Raw === '' || origP1Raw === null || origP1Raw === undefined) ? null : parseInt(String(origP1Raw), 10);

          if (contestType === 'gruppe') {
            const p2Raw = r[`r${i}_p2`];
            const p2Val = (p2Raw === '' || p2Raw === null || p2Raw === undefined) ? null : parseInt(String(p2Raw), 10);
            const origP2Raw = orig ? orig[`r${i}_p2`] : null;
            const origP2Val = (origP2Raw === '' || origP2Raw === null || origP2Raw === undefined) ? null : parseInt(String(origP2Raw), 10);

            if (!orig || teamVal !== origTeam || p1Val !== origP1Val || p2Val !== origP2Val) {
              roundsObj[String(i)] = { team: teamVal, p1: p1Val, p2: p2Val };
              rowChanged = true;
            }
          } else {
            if (!orig || teamVal !== origTeam || p1Val !== origP1Val) {
              roundsObj[String(i)] = { team: teamVal, p1: p1Val };
              rowChanged = true;
            }
          }
        }

        if (rowChanged) {
          changedEntries.push({
            person_number: String(r.id),
            name: String(r.name || '').trim(),
            stellung: contestType === 'gruppe' ? String(r.stellung || 'liegend').toLowerCase() : 'liegend',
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

      const { data: rpcRes, error: rpcErr } = await supa.rpc('save_contest_results_atomic', {
        p_contest_type: contestType,
        p_year: Number(year),
        p_expected_results_version: resultateState.resultsVersion,
        p_entries: changedEntries,
        p_rounds: [1, 2, 3],
        p_sync_setups: false,
        p_expected_setup_version: null
      });
      if (rpcErr) throw rpcErr;

      resultateState.resultsVersion = rpcRes?.results_version ?? resultateState.resultsVersion;
      if (resultateState.seasonsMeta && resultateState.seasonsMeta[Number(year)]) {
        resultateState.seasonsMeta[Number(year)].results_version = resultateState.resultsVersion;
      }

      window._resultateIsSupabase = true;
      resultateState.isDirty = false;
      window._resultateOriginalRows = JSON.parse(JSON.stringify(resultateState.rows));
      setStatus("✅ Atomar gespeichert", false);
      if (typeof showToast === 'function') showToast('✅ Resultate atomar gespeichert.', 'success');
      if (typeof updateResultateSaveButtonState === 'function') updateResultateSaveButtonState(false);
      return;
    }

    throw new Error(`Kein atomarer Schreibpfad für (${contestType}, ${year}, Status ${resultateState.seasonStatus}) verfügbar.`);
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
                  <div class="fw-bold text-dark mb-1"><i class="fas fa-history text-info me-2"></i>Aus Vorjahr (${prevYear}) übernehmen (Stand letzte Runde)</div>
                  <div class="small text-muted mb-3">
                    Übernimmt die Team-Einteilung der letzten gespielten Runde aus ${prevYear} (Runde 7 bei Mannschaft, Runde 3 bei Gruppe/Grenzland) – ohne Punkte und ohne Überbelegung.
                    ${prevCount > 0 ? `<br><span class="badge bg-info-subtle text-info border border-info-subtle mt-1">${prevCount} Schützen verfügbar</span>` : ''}
                  </div>
                </div>
                <button class="btn btn-outline-primary btn-sm fw-bold w-100 mt-2" onclick="importSetupFromPreviousYearAction('${escapeHtml(contestType)}', ${year}, ${prevYear})">
                  <i class="fas fa-arrow-alt-circle-down me-1"></i>Aus Vorjahr (${prevYear}, letzte Runde) laden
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
 * Ermittelt aus contest_results eines Jahres die letzte belegte Runde
 * (Runde 7 bei Mannschaft, Runde 3 bei Gruppe/Grenzland) ohne Überbelegung durch Ersatzschützen.
 */
function resolveLastRoundShooters(resRows, contestType) {
  const rows = Array.isArray(resRows) ? resRows : [];
  const maxRound = (contestType === 'mannschaft') ? 7 : 3;

  for (let r = maxRound; r >= 1; r--) {
    const col = `r${r}_team`;
    const inRound = rows.filter(row => {
      const t = String(row[col] || '').trim();
      return t && t !== POOL_LABEL;
    });
    if (inRound.length > 0) {
      const shooters = inRound.map(row => ({
        person_number: String(row.person_number),
        name: row.name,
        team: String(row[col] || '').trim(),
        stellung: contestType === 'gruppe'
          ? (String(row.stellung || '').toLowerCase().includes('kniend') ? 'kniend' : 'liegend')
          : 'main'
      }));
      return { roundNumber: r, shooters };
    }
  }

  return { roundNumber: null, shooters: [] };
}
window.resolveLastRoundShooters = resolveLastRoundShooters;

/**
 * Synchronisiert bestehende contest_results ins contest_setups (Team Manager, Stand letzte Runde).
 */
async function syncResultsToSetupAction(contestType, year) {
  const supa = getResultateSupabaseClient();
  if (!supa) {
    await UIConfirmKit.alert({ title: 'Fehler', message: 'Kein Supabase-Client verfügbar.', type: 'danger' });
    return;
  }

  try {
    const { data: resRows, error: rErr } = await supa
      .from('contest_results')
      .select('*')
      .eq('contest_type', contestType)
      .eq('year', year);

    if (rErr) throw rErr;
    if (!resRows || resRows.length === 0) {
      await UIConfirmKit.alert({ title: 'Keine Daten', message: `Keine Resultate für ${escapeHtml(contestType)} (${year}) gefunden.`, type: 'info' });
      return;
    }

    const { roundNumber, shooters } = resolveLastRoundShooters(resRows, contestType);
    if (shooters.length === 0) {
      await UIConfirmKit.alert({ title: 'Keine Team-Zuteilungen', message: `In den Resultaten von ${escapeHtml(contestType)} (${year}) sind keine Team-Zuteilungen hinterlegt.`, type: 'info' });
      return;
    }

    const setupRows = shooters.map((s, idx) => ({
      id: `setup_${contestType}_${year}_${s.person_number}`,
      contest_type: contestType,
      year: year,
      person_number: s.person_number,
      name: s.name,
      team: s.team === POOL_LABEL ? "" : s.team,
      stellung: s.stellung,
      sort_order: idx + 1
    }));

    // Zuerst bestehende Setups für diesen Contest & Jahr löschen (verhindert alte Verwaiste)
    const { error: dErr } = await supa.from('contest_setups').delete().eq('contest_type', contestType).eq('year', year);
    if (dErr) throw dErr;

    const { error: sErr } = await supa.from('contest_setups').upsert(setupRows, {
      onConflict: 'contest_type,year,person_number'
    });
    if (sErr) throw sErr;

    const modalEl = document.getElementById('modal-empty-setup-dialog');
    if (modalEl) {
      const modal = bootstrap.Modal.getInstance(modalEl);
      if (modal) modal.hide();
    }

    await UIConfirmKit.alert({
      title: 'Team-Setup synchronisiert',
      message: `${setupRows.length} Schützen aus den Resultaten (Stand Runde ${roundNumber}) wurden ins Team-Setup (Team Manager) übernommen.`,
      type: 'info'
    });
    await loadResultateData(true);
  } catch (err) {
    console.error("Fehler beim Synchronisieren der Resultate ins Setup:", err);
    await UIConfirmKit.alert({ title: 'Fehler bei der Synchronisation', message: escapeHtml(err.message || String(err)), type: 'danger' });
  }
}
window.syncResultsToSetupAction = syncResultsToSetupAction;

/**
 * Übernimmt Schützen und Team-Zuweisungen aus der letzten gespielten Runde des Vorjahres (Punkte null).
 * Fällt nur auf contest_setups zurück, falls im Vorjahr keine belegten Runden vorliegen.
 */
async function importSetupFromPreviousYearAction(contestType, year, prevYear) {
  const supa = getResultateSupabaseClient();
  if (!supa) {
    await UIConfirmKit.alert({ title: 'Fehler', message: 'Kein Supabase-Client verfügbar.', type: 'danger' });
    return;
  }

  try {
    let sourceShooters = [];
    let usedRound = null;

    // 1. Primär: letzte belegte Runde aus contest_results des Vorjahres (verhindert Überbelegung)
    const { data: prevResults, error: rErr } = await supa
      .from('contest_results')
      .select('*')
      .eq('contest_type', contestType)
      .eq('year', prevYear);
    if (rErr) throw rErr;

    if (prevResults && prevResults.length > 0) {
      const resolved = resolveLastRoundShooters(prevResults, contestType);
      sourceShooters = resolved.shooters;
      usedRound = resolved.roundNumber;
    }

    // 2. Fallback: contest_setups des Vorjahres, falls keine Resultate-Runde belegt ist
    if (sourceShooters.length === 0) {
      const { data: prevSetups, error: sErr } = await supa
        .from('contest_setups')
        .select('*')
        .eq('contest_type', contestType)
        .eq('year', prevYear);
      if (sErr) throw sErr;

      if (prevSetups && prevSetups.length > 0) {
        sourceShooters = prevSetups
          .filter(s => String(s.team || '').trim() && String(s.team || '').trim() !== POOL_LABEL)
          .map(s => ({
            person_number: String(s.person_number),
            name: s.name,
            team: String(s.team || '').trim(),
            stellung: contestType === 'gruppe'
              ? (String(s.stellung || '').toLowerCase().includes('kniend') ? 'kniend' : 'liegend')
              : 'main'
          }));
      }
    }

    if (sourceShooters.length === 0) {
      await UIConfirmKit.alert({
        title: `Keine Vorjahresdaten (${prevYear})`,
        message: `Im Vorjahr (${prevYear}) wurden für <strong>${escapeHtml(contestType)}</strong> weder belegte Runden in den Resultaten noch Team-Setups gefunden.`,
        type: 'info'
      });
      return;
    }

    const defaultLimit = contestType === 'mannschaft' ? 8 : (contestType === 'gruppe' ? 5 : 4);
    const teamNames = Array.from(new Set(sourceShooters.map(s => s.team).filter(Boolean))).sort();
    const teamRows = teamNames.map((tName, idx) => ({
      id: `${contestType}_${year}_${tName.toLowerCase().replace(/[^a-z0-9]/g, '_')}`,
      contest_type: contestType,
      year: year,
      team_name: tName,
      max_shooters: defaultLimit,
      sort_order: (idx + 1) * 10
    }));

    const newSetups = sourceShooters.map((s, idx) => ({
      id: `setup_${contestType}_${year}_${s.person_number}`,
      contest_type: contestType,
      year: year,
      person_number: s.person_number,
      name: s.name,
      team: s.team === POOL_LABEL ? "" : s.team,
      stellung: s.stellung,
      sort_order: idx + 1
    }));

    const newResults = sourceShooters.map(s => {
      const row = {
        id: `${contestType}_${year}_${s.person_number}`,
        contest_type: contestType,
        year: year,
        person_number: s.person_number,
        name: s.name,
        stellung: contestType === 'gruppe' ? s.stellung : 'liegend',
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

    // Sicherstellen, dass alle benötigten Teams in contest_teams existieren
    if (teamRows.length > 0) {
      const { error: tErr } = await supa.from('contest_teams').upsert(teamRows, { onConflict: 'contest_type,year,team_name' });
      if (tErr) throw tErr;
    }

    // Sauberes Ersetzen für das neue Jahr (kein Überfüllen durch Altbestände)
    const [delS, delR] = await Promise.all([
      supa.from('contest_setups').delete().eq('contest_type', contestType).eq('year', year),
      supa.from('contest_results').delete().eq('contest_type', contestType).eq('year', year)
    ]);
    if (delS.error) throw delS.error;
    if (delR.error) throw delR.error;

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

    const roundNote = usedRound ? `Stand Runde ${usedRound}` : 'Team-Setup';
    await UIConfirmKit.alert({
      title: 'Vorjahres-Übernahme erfolgreich',
      message: `<strong>${sourceShooters.length} Schützen</strong> aus der Saison <strong>${prevYear} (${roundNote})</strong> wurden ohne Punkte für <strong>${year}</strong> übernommen.`,
      type: 'info'
    });
    await loadResultateData(true);
  } catch (err) {
    console.error("Fehler beim Vorjahres-Import:", err);
    await UIConfirmKit.alert({ title: 'Fehler bei der Übernahme', message: escapeHtml(err.message || String(err)), type: 'danger' });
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
    const proceed = await UIConfirmKit.confirm({
      title: 'Bestehende Einträge entfernen?',
      message: `Möchtest du alle bestehenden Einträge (<strong>${currentCount} Schützen</strong>) für <strong>${escapeHtml(contestTitle)} (${year})</strong> wirklich entfernen?<br><br>Die Einträge werden gelöscht, damit du mit leeren Teams auf den offiziellen PDF-Ranglisten-Import warten kannst.`,
      type: 'warning',
      confirmText: 'Einträge entfernen'
    });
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
      await UIConfirmKit.alert({
        title: 'Teams geleert',
        message: `Die bestehenden Daten für <strong>${escapeHtml(contestTitle)} (${year})</strong> wurden entfernt.<br><br>Die Teams sind nun leer. Sobald die erste offizielle Rangliste (PDF) vorliegt, wähle im Menü «⚡ Aktionen → Grenzland Rangliste importieren (PDF)». Die Teams und Schützen werden dabei vollautomatisch gebildet.`,
        type: 'info'
      });
    } catch (err) {
      console.error("Fehler beim Bereinigen der Teams:", err);
      await UIConfirmKit.alert({ title: 'Fehler beim Bereinigen', message: escapeHtml(err.message || String(err)), type: 'danger' });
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
  const allMetaEntries = Object.values(resultateState.seasonsMeta || {});
  const allMetaYears = Object.keys(resultateState.seasonsMeta || {}).map(Number).filter(y => !isNaN(y) && y > 0);
  const defaultTargetYear = Math.max(new Date().getFullYear(), sourceYear, ...allMetaYears) + 1;
  const activeMeta = allMetaEntries.find(m => m && m.status === 'active');
  const latestNonPrepMeta = allMetaEntries
    .filter(m => m && m.status !== 'preparation')
    .sort((a, b) => Number(b.year) - Number(a.year))[0];
  const effectiveSourceYear = Number(activeMeta?.year || latestNonPrepMeta?.year || sourceYear);
  const contestLabel = contestType === 'mannschaft' ? 'Mannschaft (SMM)' : (contestType === 'gruppe' ? 'Gruppe (SGM)' : 'Grenzland');

  const res = await UIConfirmKit.prompt({
    title: `Neue Saison vorbereiten (${contestLabel})`,
    message: `Erstellt eine neue Saison im Status <strong>Vorbereitung</strong>. Die bestehende Saison ${effectiveSourceYear} bleibt dabei vollständig unverändert.`,
    confirmText: 'Vorbereitungssaison anlegen',
    fields: [
      {
        name: 'targetYear',
        label: 'Neues Zieljahr *',
        type: 'number',
        defaultValue: String(defaultTargetYear),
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
    title: `Teams aus ${effectiveSourceYear} übernehmen oder leer starten?`,
    message: `Empfehlung: Lege die Saison zuerst <strong>leer</strong> an und stelle die Teams später im Team Manager zusammen.<br><br>Alternativ kannst du direkt die Team-Einteilung der <strong>letzten gespielten Runde aus ${effectiveSourceYear}</strong> (ohne Punkte und ohne Überbelegung) als Startgerüst übernehmen.`,
    type: 'primary',
    confirmText: 'Aus Vorjahr (letzte Runde) übernehmen',
    cancelText: 'Leer anlegen (Empfohlen)'
  });

  try {
    const { data, error } = await supa.rpc('init_contest_season', {
      p_contest_type: contestType,
      p_source_year: effectiveSourceYear,
      p_target_year: targetYear,
      p_copy_teams: copyTeams
    });
    if (error) throw error;

    const roundInfo = data?.source_round ? ` (Stand Runde ${data.source_round})` : '';
    await UIConfirmKit.alert({
      title: 'Vorbereitungssaison angelegt',
      message: `Saison <strong>${targetYear}</strong> (${escapeHtml(contestLabel)}) wurde im Status <strong>Vorbereitung</strong> erstellt${roundInfo}.<br><br>` +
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

  if (window.SeasonGuardUI && typeof window.SeasonGuardUI.checkAccountingBeforeSeasonClose === 'function') {
    const accOk = await window.SeasonGuardUI.checkAccountingBeforeSeasonClose(year, `${contestLabel} ${year}`);
    if (!accOk) return;
  }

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

