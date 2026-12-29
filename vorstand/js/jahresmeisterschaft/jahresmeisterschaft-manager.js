// === SUB-MODUL: JAHRESMEISTERSCHAFT - MANAGER & NATIVE SUPABASE ENGINE ===

// UIConfirmKit löst Promises sauber auf hidden.bs.modal auf; Rückwärtskompatibilität für jmWaitForDialogClose:
function jmWaitForDialogClose() {
    return Promise.resolve();
}
window.jmWaitForDialogClose = jmWaitForDialogClose;

async function saveJahresmeisterschaftData() {
    if (jmPendingUpdates.length === 0 && jmPendingMoves.length === 0 && !jmExclusionsChanged) {
        showSuccess("Keine Änderungen zum Speichern vorhanden.");
        return;
    }

    const tbody1 = document.getElementById('tbody-liga-1');
    if (tbody1 && tbody1.querySelectorAll('tr').length !== 8) {
        showError("Speichern blockiert: Liga 1 muss exakt 8 Schützen enthalten!");
        return;
    }

    const sb = getJMSupabaseClient();
    if (!sb || !window._jmIsSupabase) {
        showError("Supabase-Client ist nicht verfügbar.");
        return;
    }

    try {
        if (typeof updateJMSaveButtonState === 'function') updateJMSaveButtonState(true);
        showLoadingOverlay('Speichere Jahresmeisterschaft in Supabase...');

        // 1. Ausstehende Zelländerungen ins Grid übernehmen
        jmPendingUpdates.forEach(u => {
            if (jmRawGrid[u.r]) {
                jmRawGrid[u.r][u.c] = u.v;
            }
        });

        // 2. Gesamte Jahresmeisterschaft inklusive Top 4 Mannschaft, Top 2 Auswärtige & Totals live berechnen
        if (typeof recalculateJMRawGrid === 'function') {
            recalculateJMRawGrid(jmRawGrid);
        }

        const juniorList = Object.keys(jmJuniorExclusions).filter(k => jmJuniorExclusions[k] === true);

        // 3. Atomares Speichern via save_jm_season_atomic (inkl. Optimistic Lock auf jm_version)
        await saveJMSeasonAtomicClient(sb, {
            jahr: jmCurrentJahr,
            expectedVersion: jmCurrentVersion,
            rawGrid: jmRawGrid,
            juniorExclusions: juniorList
        });

        // Falls SMM-Rohrunden manuell editiert wurden, Resultate Mannschaft ebenfalls atomar synchronisieren
        let hasStatusColSmm = false;
        if (jmRawGrid[4]) hasStatusColSmm = jmRawGrid[4].some(v => String(v || '').trim().toLowerCase() === 'status');
        const rawSmmStart = hasStatusColSmm ? 34 : 33;
        const smmTouched = jmPendingUpdates.some(u => u.r >= 5 && u.c >= rawSmmStart && u.c <= rawSmmStart + 6);
        if (smmTouched && jmCurrentJahr === 'current') {
            try {
                await sb.rpc('sync_jm_to_contest_mannschaft', { p_year: jmCurrentSeasonYear, p_sync_teams: false });
                if (window.resultateState && window._resultateContestType === 'mannschaft') {
                    window.resultateState.rows = [];
                }
            } catch (syncErr) {
                console.warn('ℹ️ SMM-Punkteabgleich zu Resultate übersprungen:', syncErr.message);
            }
        }

        showSuccess("Erfolgreich atomar in Supabase gespeichert!");
        jmPendingUpdates = [];
        jmPendingMoves = [];
        jmExclusionsChanged = false;
        AppState.clearUnsaved();
        if (typeof updateJMSaveButtonState === 'function') {
            updateJMSaveButtonState();
        }
        renderJahresmeisterschaft(jmRawGrid);

    } catch (sbErr) {
        console.error("❌ Fehler beim Speichern in Supabase:", sbErr);
        const msg = sbErr.message || String(sbErr);
        if (msg.includes('CONFLICT_STALE_DATA') || sbErr.code === '40001') {
            await UIConfirmKit.alert({
                title: 'Zwischenzeitliche Änderung erkannt',
                message: `Die Jahresmeisterschaft wurde in der Zwischenzeit geändert (z. B. durch einen SMM-Import im Modul Resultate). Bitte lade die Seite neu, bevor du speicherst.<br><br><small class="text-muted">${escapeHtml(msg)}</small>`,
                type: 'warning'
            });
        } else {
            showError("Fehler beim Speichern in Supabase: " + msg);
        }
    } finally {
        hideLoadingOverlay();
        if (typeof updateJMSaveButtonState === 'function') {
            updateJMSaveButtonState();
        }
    }
}
window.saveJahresmeisterschaftData = saveJahresmeisterschaftData;

async function runJMAction(functionName, actionLabel) {
    // «Neues Jahr starten» hat weiter unten detaillierte Bestätigungen (Auf-/Abstieg, Archivierung) – keine doppelte Rückfrage
    if (functionName === 'archiviereJahresmeisterschaft') {
        const okArchive = await UIConfirmKit.confirm({
            title: 'Saison archivieren',
            message: 'Der aktuelle Stand wird als schreibgeschütztes Archiv gespeichert (inkl. Auf- und Absteiger-Badges). Die laufende Saison bleibt unverändert.<br><br>Tipp: Zum Saisonende zuerst archivieren, danach «Neues Jahr starten».',
            type: 'primary',
            confirmText: 'Archivieren'
        });
        if (!okArchive) return;
    } else if (functionName !== 'jahresmeisterschaftZuruecksetzen') {
        const okGeneric = await UIConfirmKit.confirm({
            title: 'Aktion ausführen',
            message: `Möchtest du die Aktion «${escapeHtml(actionLabel)}» ausführen?`,
            type: 'primary'
        });
        if (!okGeneric) return;
    }

    const sb = getJMSupabaseClient();
    if (!sb) {
        showError("Supabase-Client ist nicht verfügbar.");
        return;
    }

    try {
        if (functionName === 'archiviereJahresmeisterschaft') {
            const defaultYear = (typeof jmCurrentSeasonYear !== 'undefined' && jmCurrentSeasonYear) ? jmCurrentSeasonYear : new Date().getFullYear();
            const archivJahr = await UIConfirmKit.prompt({
                title: 'Saison archivieren',
                message: `Bitte gib das Jahr für das Archiv ein (Standard: <strong>${defaultYear}</strong>):`,
                defaultValue: String(defaultYear),
                inputType: 'number',
                confirmText: 'Archivieren',
                validate: (val) => {
                    const num = parseInt(val, 10);
                    if (!num || num < 2000 || num > 2100) return 'Bitte eine gültige vierstellige Jahreszahl (z. B. 2026) eingeben.';
                    return null;
                }
            });
            if (!archivJahr) {
                return;
            }

            showLoadingOverlay(`Archiviere Saison ${archivJahr} in Supabase...`);

            // Snapshot mit Status-Spalte und Badges erstellen
            const archivedGrid = createArchivedGridWithStatus(jmRawGrid);
            const juniorArchiveList = Object.keys(jmJuniorExclusions).filter(k => jmJuniorExclusions[k] === true);
            const archYearInt = parseInt(archivJahr, 10);

            // Prüfen, ob das Archiv bereits existiert (falls ja, braucht es wegen DB-Archivschutz ein Admin-Korrekturfenster!)
            const { data: existingArch } = await sb.from('jm_seasons').select('jahr, jm_version, is_archived').eq('jahr', String(archivJahr)).maybeSingle();
            if (existingArch) {
                await saveJMSeasonAtomicClient(sb, {
                    jahr: String(archivJahr),
                    expectedVersion: existingArch.jm_version,
                    rawGrid: archivedGrid,
                    juniorExclusions: juniorArchiveList
                });
            } else {
                const { error: insErr } = await sb.from('jm_seasons').insert({
                    jahr: String(archivJahr),
                    season_year: archYearInt,
                    title: `Jahresmeisterschaft ${archivJahr}`,
                    raw_grid: archivedGrid,
                    junior_exclusions: juniorArchiveList,
                    is_archived: true,
                    updated_at: new Date().toISOString()
                });
                if (insErr) throw insErr;

                if (typeof buildJMShootersPayload === 'function') {
                    const archShooters = await buildJMShootersPayload(String(archivJahr), archivedGrid, juniorArchiveList, archYearInt);
                    if (archShooters.length > 0) {
                        const { error: sErr } = await sb.from('jm_shooters').insert(archShooters);
                        if (sErr) throw sErr;
                    }
                }
            }

            showSuccess(`Saison ${archivJahr} wurde erfolgreich archiviert (inkl. Auf- und Absteiger-Badges)!`);
            setTimeout(() => loadJahresmeisterschaftData(true), 800);

        } else if (functionName === 'jahresmeisterschaftZuruecksetzen') {
            // 0. Prüfen, ob für das aktuelle season_year bereits ein aktuelles Archiv vorliegt
            const curSeasonYr = (typeof jmCurrentSeasonYear !== 'undefined' && jmCurrentSeasonYear) ? jmCurrentSeasonYear : new Date().getFullYear();
            const { data: archCheck } = await sb.from('jm_seasons').select('jahr, updated_at, is_archived').eq('jahr', String(curSeasonYr)).maybeSingle();
            if (!archCheck) {
                const okNoArch = await UIConfirmKit.confirm({
                    title: `Warnung: Kein Archiv für ${curSeasonYr} gefunden`,
                    message: `Für die laufende Saison <strong>${curSeasonYr}</strong> existiert noch kein Archiv-Snapshot!<br><br>Bitte führe zuerst <strong>«Archivieren (Aktuelles Jahr)»</strong> aus, damit keine Daten verloren gehen.<br><br>Trotzdem fortfahren?`,
                    type: 'danger',
                    confirmText: 'Trotzdem fortfahren'
                });
                if (!okNoArch) return;
            } else if (jmCurrentUpdatedAt && archCheck.updated_at && new Date(archCheck.updated_at) < new Date(jmCurrentUpdatedAt)) {
                const archDate = new Date(archCheck.updated_at).toLocaleDateString('de-CH');
                const curDate = new Date(jmCurrentUpdatedAt).toLocaleDateString('de-CH');
                const okStaleArch = await UIConfirmKit.confirm({
                    title: `Achtung: Archiv ${curSeasonYr} ist veraltet!`,
                    message: `Das bestehende Archiv <strong>${curSeasonYr}</strong> stammt vom <strong>${archDate}</strong>, der aktuelle Stand wurde aber zuletzt am <strong>${curDate}</strong> geändert!<br><br>Empfehlung: Aktualisiere zuerst das Archiv ${curSeasonYr} (als Admin via Korrekturfenster), bevor du das neue Jahr startest.<br><br>Möchtest du dennoch fortfahren?`,
                    type: 'danger',
                    confirmText: 'Trotzdem fortfahren'
                });
                if (!okStaleArch) return;
            }

            // 0b. Nicht-blockierender Buchhaltungs-Abschluss-Check
            if (window.SeasonGuardUI && typeof window.SeasonGuardUI.checkAccountingBeforeSeasonClose === 'function') {
                const accOk = await window.SeasonGuardUI.checkAccountingBeforeSeasonClose(curSeasonYr, `Jahresmeisterschaft ${curSeasonYr}`);
                if (!accOk) return;
            }

            // 1. Schützenrangliste auswerten
            const standing = analyzeJMStanding(jmRawGrid);
            if (!standing) {
                showError("Konnte Schützenrangliste für Auf- und Abstieg nicht ermitteln.");
                return;
            }

            const aufsteigerNamen = standing.aufsteiger.map(s => `${s.vorname} ${s.nachname}`).join(', ') || 'Keine';
            const absteigerNamen = standing.absteiger.map(s => `${s.vorname} ${s.nachname}`).join(', ') || 'Keine';

            // 2. Zieljahr explizit abfragen & Bestätigung mit Auf- und Abstieg
            const nextYearRes = await UIConfirmKit.prompt({
                title: 'Neues Jahr starten (Saisonwechsel & Auf-/Abstieg)',
                message:
                    `Folgende Schützen wechseln die Liga:<br>` +
                    `<strong class="text-success">▲ Aufsteiger in Liga 1:</strong> ${escapeHtml(aufsteigerNamen)}<br>` +
                    `<strong class="text-danger">▼ Absteiger in Liga 2:</strong> ${escapeHtml(absteigerNamen)}<br><br>` +
                    `Alle Resultate <strong>und alle alten Auswärtsschiessen-Spalten</strong> werden zurückgesetzt. Die aktive JM wechselt auf das gewählte Zieljahr:`,
                confirmText: `Saisonwechsel durchführen`,
                type: 'danger',
                fields: [{ name: 'targetYear', label: 'Neues Saisonjahr *', type: 'number', defaultValue: String(curSeasonYr + 1), required: true }],
                validate: (vals) => {
                    const y = parseInt(vals.targetYear, 10);
                    if (isNaN(y) || y < 2000 || y > 2100) return 'Bitte eine gültige vierstellige Jahreszahl eingeben.';
                    if (y === curSeasonYr) return `Das neue Saisonjahr darf nicht identisch mit ${curSeasonYr} sein.`;
                    return null;
                }
            });
            if (!nextYearRes) return;
            const targetSeasonYear = parseInt(nextYearRes.targetYear, 10);

            showLoadingOverlay(`Führe Saisonwechsel auf ${targetSeasonYear} & Auf-/Abstieg in Supabase aus...`);

            // 3. Neues Grid für 'current' mit transferierten Schützen & geleerten Auswärtsschiessen-Spalten aufbauen
            const newGrid = buildNewSeasonGrid(jmRawGrid, standing, targetSeasonYear);

            // 4. Atomar in Supabase speichern inkl. neuem season_year
            await saveJMSeasonAtomicClient(sb, {
                jahr: 'current',
                expectedVersion: jmCurrentVersion,
                rawGrid: newGrid,
                juniorExclusions: [],
                newSeasonYear: targetSeasonYear
            });
            jmRawGrid = newGrid;

            showSuccess(`Saison ${targetSeasonYear} erfolgreich gestartet! Liga 1 und 2 wurden aktualisiert und alte Auswärtsschiessen bereinigt.`);
            setTimeout(() => loadJahresmeisterschaftData(true), 800);
        }
    } catch (e) {
        showError("Fehler bei der Aktion: " + e.message);
    } finally {
        hideLoadingOverlay();
    }
}
window.runJMAction = runJMAction;

// Erstellt einen Snapshot der aktuellen Saison inklusive 'Status'-Spalte und Auf-/Absteiger-Badges
function createArchivedGridWithStatus(grid) {
    if (!grid || grid.length < 6) return grid;

    const archivedGrid = JSON.parse(JSON.stringify(grid));

    let hasStatusCol = false;
    let statusColIndex = -1;
    if (archivedGrid[4]) {
        for (let c = 0; c < archivedGrid[4].length; c++) {
            if (String(archivedGrid[4][c] || '').trim().toLowerCase() === 'status') {
                hasStatusCol = true;
                statusColIndex = c;
                break;
            }
        }
    }

    // Wenn noch keine Status-Spalte existiert: An Index 6 in allen Zeilen einfügen
    if (!hasStatusCol) {
        statusColIndex = 6;
        for (let r = 0; r < archivedGrid.length; r++) {
            if (!archivedGrid[r]) archivedGrid[r] = [];
            const cellVal = (r === 4) ? 'Status' : '';
            archivedGrid[r].splice(statusColIndex, 0, cellVal);
        }
    }

    const colTotal = 19; // Bei vorhandener Status-Spalte ist Total an Index 19

    // 1. Liga 1 Schützen (Zeilen 5 bis 12)
    const liga1Shooters = [];
    for (let r = 5; r <= 12; r++) {
        if (!archivedGrid[r]) continue;
        const nachname = String(archivedGrid[r][1] || '').trim();
        const vorname = String(archivedGrid[r][2] || '').trim();
        if (!nachname && !vorname) continue;
        const totalVal = parseFloat(String(archivedGrid[r][colTotal] || '').replace(/%/g, '').trim()) || 0;
        liga1Shooters.push({ rowIndex: r, nachname, vorname, total: totalVal });
    }
    liga1Shooters.sort((a, b) => b.total - a.total);

    // Die letzten 2 Schützen aus Liga 1 sind Absteiger
    const absteigerRows = new Set(liga1Shooters.slice(Math.max(0, liga1Shooters.length - 2)).map(s => s.rowIndex));

    // 2. Liga 2 Schützen (Zeilen 15 bis Ende)
    const liga2Shooters = [];
    for (let r = 15; r < archivedGrid.length; r++) {
        if (!archivedGrid[r]) continue;
        const nachname = String(archivedGrid[r][1] || '').trim();
        const vorname = String(archivedGrid[r][2] || '').trim();
        if (!nachname && !vorname) continue;
        const totalVal = parseFloat(String(archivedGrid[r][colTotal] || '').replace(/%/g, '').trim()) || 0;
        liga2Shooters.push({ rowIndex: r, nachname, vorname, total: totalVal });
    }
    liga2Shooters.sort((a, b) => b.total - a.total);

    // Die ersten 2 Schützen aus Liga 2 sind Aufsteiger
    const aufsteigerRows = new Set(liga2Shooters.slice(0, 2).map(s => s.rowIndex));

    // Status-Werte eintragen
    for (let r = 5; r < archivedGrid.length; r++) {
        if (!archivedGrid[r] || r === 13 || r === 14) continue;
        if (absteigerRows.has(r)) {
            archivedGrid[r][statusColIndex] = '▼ Abstieg';
        } else if (aufsteigerRows.has(r)) {
            archivedGrid[r][statusColIndex] = '▲ Aufstieg';
        } else {
            archivedGrid[r][statusColIndex] = '';
        }
    }

    return archivedGrid;
}
window.createArchivedGridWithStatus = createArchivedGridWithStatus;

// Analysiert das Grid und ermittelt die Aufsteiger (Liga 2) und Absteiger (Liga 1)
function analyzeJMStanding(grid) {
    if (!grid || grid.length < 6) return null;

    let hasStatusCol = false;
    if (grid[4]) {
        hasStatusCol = grid[4].some(c => String(c || '').trim().toLowerCase() === 'status');
    }
    const colTotal = hasStatusCol ? 19 : 18;

    const liga1Shooters = [];
    for (let r = 5; r <= 12; r++) {
        if (!grid[r]) continue;
        const nachname = String(grid[r][1] || '').trim();
        const vorname = String(grid[r][2] || '').trim();
        if (!nachname && !vorname) continue;
        const totalVal = parseFloat(String(grid[r][colTotal] || '').replace(/%/g, '').trim()) || 0;
        liga1Shooters.push({ rowIndex: r, nachname, vorname, total: totalVal, rowData: [...grid[r]] });
    }
    liga1Shooters.sort((a, b) => b.total - a.total);

    const liga2Shooters = [];
    for (let r = 15; r < grid.length; r++) {
        if (!grid[r]) continue;
        const nachname = String(grid[r][1] || '').trim();
        const vorname = String(grid[r][2] || '').trim();
        if (!nachname && !vorname) continue;
        const totalVal = parseFloat(String(grid[r][colTotal] || '').replace(/%/g, '').trim()) || 0;
        liga2Shooters.push({ rowIndex: r, nachname, vorname, total: totalVal, rowData: [...grid[r]] });
    }
    liga2Shooters.sort((a, b) => b.total - a.total);

    const absteigerCount = Math.min(2, Math.max(0, liga1Shooters.length - 6));
    const liga1Stay = liga1Shooters.slice(0, Math.max(0, liga1Shooters.length - absteigerCount));
    const absteiger = liga1Shooters.slice(Math.max(0, liga1Shooters.length - absteigerCount));

    const aufsteigerCount = Math.min(2, liga2Shooters.length);
    const aufsteiger = liga2Shooters.slice(0, aufsteigerCount);
    const liga2Stay = liga2Shooters.slice(aufsteigerCount);

    return {
        liga1Stay,
        absteiger,
        aufsteiger,
        liga2Stay
    };
}
window.analyzeJMStanding = analyzeJMStanding;

// Erstellt ein sauberes neues 2D-Grid für die neue Saison mit transferierten Schützen
function buildNewSeasonGrid(grid, standing, targetSeasonYear) {
    const { liga1Stay, aufsteiger, absteiger, liga2Stay } = standing;

    const newGrid = [];
    for (let r = 0; r <= 4; r++) {
        newGrid.push(grid[r] ? [...grid[r]] : []);
    }

    if (targetSeasonYear && Array.isArray(newGrid[0])) {
        newGrid[0][0] = `Jahresmeisterschaft ${targetSeasonYear}`;
    }

    let hasStatusCol = false;
    let statusColIndex = -1;
    if (newGrid[4]) {
        for (let c = 0; c < newGrid[4].length; c++) {
            if (String(newGrid[4][c] || '').trim().toLowerCase() === 'status') {
                hasStatusCol = true;
                statusColIndex = c;
                break;
            }
        }
    }

    const firstScoreCol = hasStatusCol ? 7 : 6;
    const dynamicStartCol = hasStatusCol ? 42 : 41;
    const colLen = (grid[0] && grid[0].length) ? grid[0].length : 60;

    // Alte dynamische Auswärtsschiessen-Spalten (>= Spalte 41/42) im neuen Jahr sauber leeren!
    for (let c = dynamicStartCol; c < colLen; c++) {
        if (newGrid[0]) newGrid[0][c] = '';
        if (newGrid[2]) newGrid[2][c] = '';
        if (newGrid[3]) newGrid[3][c] = '';
    }

    function createEmptyRowForShooter(originalRow, targetRang) {
        const row = new Array(colLen).fill('');
        for (let c = 0; c < firstScoreCol; c++) {
            row[c] = originalRow[c] !== undefined ? originalRow[c] : '';
        }
        row[0] = targetRang || '';
        if (hasStatusCol && statusColIndex !== -1) {
            row[statusColIndex] = '';
        }
        return row;
    }

    // Neue Liga 1: 6 Verbleibende + 2 Aufsteiger (exakt 8 Schützen)
    const newLiga1 = [...liga1Stay, ...aufsteiger];
    for (let i = 0; i < 8; i++) {
        if (newLiga1[i]) {
            newGrid.push(createEmptyRowForShooter(newLiga1[i].rowData, i + 1));
        } else {
            newGrid.push(new Array(colLen).fill(''));
        }
    }

    // Zeilen 13 und 14: Puffer- / Trennzeilen
    newGrid.push(grid[13] ? [...grid[13]] : new Array(colLen).fill(''));
    newGrid.push(grid[14] ? [...grid[14]] : new Array(colLen).fill(''));

    // Neue Liga 2: 2 Absteiger + verbleibende Liga 2 Schützen
    const newLiga2 = [...absteiger, ...liga2Stay];
    for (let i = 0; i < newLiga2.length; i++) {
        newGrid.push(createEmptyRowForShooter(newLiga2[i].rowData, i + 1));
    }

    return newGrid;
}
window.buildNewSeasonGrid = buildNewSeasonGrid;

async function runDeleteArchivedYearAction(jahr) {
    const confirmation = await UIConfirmKit.prompt({
        title: `Archiv ${jahr} unwiderruflich löschen`,
        message: `Bist du absolut sicher, dass du das gesamte Archiv für das Jahr <strong>${escapeHtml(jahr)}</strong> UNWIDERRUFLICH löschen möchtest?<br><br>Tippe <code>${escapeHtml(jahr)}</code> zur Bestätigung ein:`,
        type: 'danger',
        confirmText: 'Unwiderruflich löschen',
        cancelText: 'Abbrechen',
        placeholder: String(jahr),
        validate: (val) => {
            if (String(val || '').trim() !== String(jahr).trim()) {
                return `Bitte tippe exakt "${jahr}" ein, um das Löschen zu bestätigen.`;
            }
            return null;
        }
    });
    if (!confirmation) {
        return;
    }
    
    const sb = getJMSupabaseClient();
    if (!sb) {
        showError("Supabase-Client ist nicht verfügbar.");
        return;
    }

    try {
        showLoadingOverlay(`Lösche Archiv ${jahr}...`);
        await sb.from('jm_seasons').delete().eq('jahr', jahr);
        await sb.from('jm_shooters').delete().eq('jahr', jahr);

        showSuccess(`Archiv ${jahr} wurde erfolgreich gelöscht!`);
        jmCurrentJahr = "current";
        const select = document.getElementById('jm-history-select');
        if (select) {
            select.value = "current";
        }
        setTimeout(() => loadJahresmeisterschaftData(true), 800);
    } catch (e) {
        showError("Fehler beim Löschen: " + e.message);
    } finally {
        hideLoadingOverlay();
    }
}
window.runDeleteArchivedYearAction = runDeleteArchivedYearAction;

async function addNewAuswaertigesSchiessen() {
    let catalog = [];
    if (typeof window.loadJMSchuetzenfesteCatalog === 'function') {
        try {
            catalog = await window.loadJMSchuetzenfesteCatalog();
        } catch (_) {}
    }
    const catDatalist = (catalog || []).filter(c => c.is_active !== false).map(c => ({
        value: c.anlass,
        label: `${c.ort ? `${c.ort} · ` : ''}Max. ${c.max_punkte} Pkt.`
    }));

    const res = await UIConfirmKit.prompt({
        title: 'Neues Auswärtsschiessen anlegen',
        message: 'Wähle ein Schützenfest aus dem Katalog oder erfasse einen neuen Namen:',
        confirmText: 'Schiessen anlegen',
        cancelText: 'Abbrechen',
        fields: [
            { 
                name: 'name', 
                label: 'Name des Schiessens (Katalog-Auswahl oder Freitext)', 
                placeholder: 'z. B. Bärenmoos-Schiessen oder Freischiessen Zofingen', 
                datalist: catDatalist,
                required: true 
            },
            { 
                name: 'maxPunkte', 
                label: 'Max. Punkte', 
                type: 'number', 
                defaultValue: '100', 
                placeholder: '100', 
                required: true 
            }
        ],
        validate: (values) => {
            if (!values.name || values.name.trim() === '') {
                return 'Bitte gib einen Namen für das Schiessen ein.';
            }
            const pts = parseInt(values.maxPunkte, 10);
            if (isNaN(pts) || pts <= 0) {
                return 'Die maximale Punktzahl muss grösser als 0 sein (z. B. 100).';
            }
            return null;
        }
    });
    if (!res) return;

    let name = res.name.trim();
    const maxPunkte = parseInt(res.maxPunkte, 10);

    // Formatierung gemäss Standard «Anlass (Ortschaft) Jahr» (Variante A) anwenden
    if (typeof jmFormatCompetitionTitle === 'function') {
        const catItem = (catalog || []).find(c => c.anlass.toLowerCase() === name.toLowerCase());
        if (catItem) {
            name = jmFormatCompetitionTitle(catItem.anlass, catItem.ort, jmCurrentJahr);
        } else {
            name = jmFormatCompetitionTitle(name, '', jmCurrentJahr);
        }
    }

    const sb = getJMSupabaseClient();
    if (!sb || !jmRawGrid || jmRawGrid.length < 5) {
        showError("Supabase-Client oder Grid nicht verfügbar.");
        return;
    }

    try {
        showLoadingOverlay('Erstelle neues Auswärtsschießen in Supabase...');

        const compRow = jmRawGrid[2] || [];
        // Suche erste leere Spalte ab Spalte 41 oder hänge neue an
        let targetCol = -1;
        for (let c = 41; c < compRow.length; c++) {
            const t = String(compRow[c] || '').trim().toLowerCase();
            if (!t || t === '' || t.startsWith('spalte')) {
                targetCol = c;
                break;
            }
        }
        if (targetCol === -1) {
            targetCol = compRow.length;
        }

        // Neue Spaltendaten ins Grid eintragen
        if (!jmRawGrid[0]) jmRawGrid[0] = [];
        if (!jmRawGrid[2]) jmRawGrid[2] = [];
        if (!jmRawGrid[3]) jmRawGrid[3] = [];

        jmRawGrid[0][targetCol] = 'TRUE';
        jmRawGrid[2][targetCol] = name.trim();
        jmRawGrid[3][targetCol] = maxPunkte;

        // Alle Schützenzeilen initialisieren
        for (let r = 5; r < jmRawGrid.length; r++) {
            if (jmRawGrid[r]) {
                if (jmRawGrid[r][targetCol] === undefined) {
                    jmRawGrid[r][targetCol] = '';
                }
            }
        }

        if (typeof recalculateJMRawGrid === 'function') {
            recalculateJMRawGrid(jmRawGrid);
        }

        // Direkt atomar nach Supabase speichern (inkl. jm_version Optimistic Lock)
        const juniorAddList = Object.keys(jmJuniorExclusions).filter(k => jmJuniorExclusions[k] === true);
        await saveJMSeasonAtomicClient(sb, {
            jahr: jmCurrentJahr,
            expectedVersion: jmCurrentVersion,
            rawGrid: jmRawGrid,
            juniorExclusions: juniorAddList
        });

        showSuccess(`Auswärtsschießen '${name.trim()}' erfolgreich erstellt!`);
        renderJahresmeisterschaft(jmRawGrid);

    } catch (err) {
        showError("Fehler beim Erstellen: " + err.message);
    } finally {
        hideLoadingOverlay();
    }
}
window.addNewAuswaertigesSchiessen = addNewAuswaertigesSchiessen;

async function deleteAuswaertigesSchiessen(colIndex) {
    const sb = getJMSupabaseClient();
    if (!sb || !jmRawGrid || jmRawGrid.length < 5) {
        showError("Supabase-Client oder Grid nicht verfügbar.");
        return;
    }

    const compName = (jmRawGrid[2] && jmRawGrid[2][colIndex]) || `Spalte ${colIndex + 1}`;
    const confirmed = await UIConfirmKit.confirm({
        title: 'Auswärtsschiessen löschen',
        message: `Möchtest du das Auswärtsschiessen «${escapeHtml(compName)}» (Spalte ${colIndex + 1}) inklusive aller eingetragenen Punkte unwiderruflich löschen?`,
        type: 'danger',
        confirmText: 'Unwiderruflich löschen'
    });
    if (!confirmed) return;

    try {
        showLoadingOverlay(`Lösche Auswärtsschießen «${compName}»...`);

        // 1. Spaltendaten im Grid bereinigen
        if (jmRawGrid[0]) jmRawGrid[0][colIndex] = '';
        if (jmRawGrid[2]) jmRawGrid[2][colIndex] = '';
        if (jmRawGrid[3]) jmRawGrid[3][colIndex] = '';

        for (let r = 5; r < jmRawGrid.length; r++) {
            if (jmRawGrid[r]) {
                jmRawGrid[r][colIndex] = '';
            }
        }

        // 2. Gesamte Jahresmeisterschaft inklusive Top 2 Auswärtige & Totals live neu berechnen
        if (typeof recalculateJMRawGrid === 'function') {
            recalculateJMRawGrid(jmRawGrid);
        }

        // 3. Atomar nach Supabase speichern (inkl. jm_version Optimistic Lock)
        const juniorList = (typeof jmJuniorExclusions !== 'undefined')
            ? Object.keys(jmJuniorExclusions).filter(k => jmJuniorExclusions[k] === true)
            : [];

        await saveJMSeasonAtomicClient(sb, {
            jahr: jmCurrentJahr || 'current',
            expectedVersion: jmCurrentVersion,
            rawGrid: jmRawGrid,
            juniorExclusions: juniorList
        });

        showSuccess(`Auswärtsschießen «${compName}» wurde erfolgreich gelöscht.`);
        renderJahresmeisterschaft(jmRawGrid);

    } catch (err) {
        showError("Fehler beim Löschen: " + err.message);
    } finally {
        hideLoadingOverlay();
    }
}
window.deleteAuswaertigesSchiessen = deleteAuswaertigesSchiessen;

function openDeleteAuswaertigesModal() {
    if (!jmRawGrid || !jmRawGrid[2]) {
        showError("Grid-Daten nicht geladen.");
        return;
    }

    let hasStatusCol = false;
    if (jmRawGrid[4]) {
        hasStatusCol = jmRawGrid[4].some(cell => String(cell || '').trim().toLowerCase() === 'status');
    }
    const limitIndex = hasStatusCol ? 42 : 41;
    const compRow = jmRawGrid[2];

    const available = [];
    for (let c = limitIndex; c < compRow.length; c++) {
        const title = String(compRow[c] || '').trim();
        if (title && !title.toLowerCase().startsWith('spalte') && title.toLowerCase() !== 'leer') {
            available.push({ col: c, title });
        }
    }

    if (available.length === 0) {
        showInfo("Es sind aktuell keine Auswärtsschiessen zum Löschen vorhanden.");
        return;
    }

    // Modal dynamisch im DOM erzeugen oder aktualisieren
    let modalEl = document.getElementById('modal-delete-auswaertig');
    if (!modalEl) {
        modalEl = document.createElement('div');
        modalEl.id = 'modal-delete-auswaertig';
        modalEl.className = 'modal fade';
        modalEl.tabIndex = -1;
        modalEl.setAttribute('aria-labelledby', 'jm-delete-auswaertig-title');
        modalEl.setAttribute('aria-hidden', 'true');
        document.body.appendChild(modalEl);
    }

    modalEl.innerHTML = `
        <div class="modal-dialog modal-dialog-centered modal-dialog-scrollable">
            <div class="modal-content border-0 shadow-lg rounded-4">
                <div class="modal-header bg-danger text-white py-3 px-3 px-md-4">
                    <h5 class="modal-title fw-bold" id="jm-delete-auswaertig-title">
                        <i class="fas fa-trash-alt me-2" aria-hidden="true"></i>Auswärtiges Schiessen löschen
                    </h5>
                    <button type="button" class="btn-close btn-close-white" data-bs-dismiss="modal" aria-label="Schliessen"></button>
                </div>
                <div class="modal-body p-3 p-md-4">
                    <p class="text-muted small mb-3">
                        Wähle das Auswärtsschiessen aus, das du inklusive aller Punkte unwiderruflich aus der aktuellen Saison löschen möchtest.
                    </p>
                    <div class="mb-3">
                        <label for="select-delete-auswaertig" class="form-label fw-bold">Auswärtiges Schiessen</label>
                        <select id="select-delete-auswaertig" class="form-select">
                            ${available.map(a => `<option value="${a.col}">${escapeHtml(a.title)} (Spalte ${a.col + 1})</option>`).join('')}
                        </select>
                    </div>
                    <div class="alert alert-warning py-2 px-3 small mb-0">
                        <i class="fas fa-exclamation-triangle me-1" aria-hidden="true"></i>
                        <strong>Hinweis:</strong> Nach dem Löschen rückt automatisch das nächstbeste Auswärtsschiessen für alle Schützen nach.
                    </div>
                </div>
                <div class="modal-footer bg-light py-2 px-3 px-md-4 border-top flex-wrap gap-2">
                    <button type="button" class="btn btn-secondary rounded-pill px-3" data-bs-dismiss="modal">Abbrechen</button>
                    <button type="button" class="btn btn-danger rounded-pill px-4 fw-bold" id="btn-confirm-delete-ausw">
                        <i class="fas fa-trash-alt me-1" aria-hidden="true"></i>Unwiderruflich löschen
                    </button>
                </div>
            </div>
        </div>
    `;

    const bsModal = new bootstrap.Modal(modalEl);
    const confirmBtn = modalEl.querySelector('#btn-confirm-delete-ausw');
    confirmBtn.onclick = async () => {
        const sel = modalEl.querySelector('#select-delete-auswaertig');
        const colToDel = parseInt(sel.value, 10);
        bsModal.hide();
        if (!isNaN(colToDel)) {
            await deleteAuswaertigesSchiessen(colToDel);
        }
    };

    bsModal.show();
}
window.openDeleteAuswaertigesModal = openDeleteAuswaertigesModal;

