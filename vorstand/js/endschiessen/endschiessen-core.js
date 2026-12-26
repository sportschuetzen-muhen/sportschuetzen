// ==============================================================================
// endschiessen-core.js
// Fachmodul ENDSCHIESSEN (Saisonabschluss KK 50m) - State & Backend Engine
// Sportschützen Muhen - Supabase Single Source of Truth
// ==============================================================================

const EndschiessenState = {
    currentYear: null,
    seasons: [],
    currentSeason: null,
    activeUnlockWindow: null,
    stiche: [],
    activeStichCode: 'endstich',
    scoresByStich: {},          // { [stichId]: [ scoreObj, ... ] }
    finalParticipants: [],      // [ { person_number, start_rang, serie_1..8, total, ... } ]
    kkMembersPool: [],          // Aktive Mitglieder mit Kleinkaliber/50m-Lizenz
    hasUnsavedChanges: false,
    unsavedCount: 0,
    isLoading: false,
    isSyncing: false
};
window.EndschiessenState = EndschiessenState;

/**
 * Supabase Client Helper
 */
function getEndschiessenClient() {
    if (typeof window.getSupabaseClient === 'function') {
        return window.getSupabaseClient();
    }
    if (window.supabase) {
        return window.supabase;
    }
    throw new Error("Supabase Client nicht verfügbar.");
}

/**
 * Haupt-Ladefunktion für das Endschiessen
 */
async function loadEndschiessenData(forceYear = null) {
    const client = getEndschiessenClient();
    EndschiessenState.isLoading = true;
    if (typeof showLoadingOverlay === 'function') showLoadingOverlay("Lade Endschiessen...");

    try {
        // 1. Alle verfügbaren Saisons laden
        const { data: seasons, error: seasonsErr } = await client
            .from('endschiessen_seasons')
            .select('*')
            .order('jahr', { ascending: false });

        if (seasonsErr) throw seasonsErr;
        EndschiessenState.seasons = seasons || [];

        // Ziel-Jahr bestimmen: explizit > aktueller State > neueste nicht-archivierte Saison
        let selectedYear = null;
        if (forceYear && EndschiessenState.seasons.find(s => s.jahr === String(forceYear))) {
            selectedYear = String(forceYear);
        } else if (EndschiessenState.currentYear && EndschiessenState.seasons.find(s => s.jahr === String(EndschiessenState.currentYear))) {
            selectedYear = String(EndschiessenState.currentYear);
        } else {
            selectedYear = EndschiessenState.seasons.find(s => !s.is_archived)?.jahr
                || EndschiessenState.seasons[0]?.jahr
                || String(new Date().getFullYear());
        }
        EndschiessenState.currentYear = selectedYear;
        EndschiessenState.currentSeason = EndschiessenState.seasons.find(s => s.jahr === selectedYear) || null;

        // 1b. Aktives Admin-Korrekturfenster prüfen (nur falls archiviert)
        if (EndschiessenState.currentSeason?.is_archived && window.SeasonGuardUI && typeof window.SeasonGuardUI.getActiveWindow === 'function') {
            EndschiessenState.activeUnlockWindow = await window.SeasonGuardUI.getActiveWindow('endschiessen', '', selectedYear);
        } else {
            EndschiessenState.activeUnlockWindow = null;
        }

        // 2. Stiche der aktuellen Saison laden
        const { data: stiche, error: sticheErr } = await client
            .from('endschiessen_stiche')
            .select('*')
            .eq('jahr', selectedYear)
            .order('sort_order', { ascending: true });

        if (sticheErr) throw sticheErr;
        EndschiessenState.stiche = stiche || [];

        // 3. Resultate aller Stiche laden (inklusive Mitglieder-Stammdaten)
        const { data: scores, error: scoresErr } = await client
            .from('endschiessen_scores')
            .select(`
                *,
                member:members(person_number, first_name, last_name, birth_date)
            `)
            .eq('jahr', selectedYear);

        if (scoresErr) throw scoresErr;

        // Nach Stich gruppieren und Ränge berechnen
        EndschiessenState.scoresByStich = {};
        for (const stich of EndschiessenState.stiche) {
            const stichScores = (scores || []).filter(s => s.stich_id === stich.id);
            EndschiessenState.scoresByStich[stich.id] = recalculateStichRankings(stichScores, stich.modus);
        }

        // 4. Final-Serien laden
        const { data: finalRows, error: finalErr } = await client
            .from('endschiessen_final_series')
            .select(`
                *,
                member:members(person_number, first_name, last_name, birth_date)
            `)
            .eq('jahr', selectedYear)
            .order('start_rang', { ascending: true });

        if (finalErr) throw finalErr;
        EndschiessenState.finalParticipants = recalculateFinalRankings(finalRows || []);

        // 5. KK-Schützenpool aus members + member_licenses laden
        await loadKKShooterPool();

        // 6. UI Rendern
        if (typeof renderEndschiessenUI === 'function') {
            renderEndschiessenUI();
        }

        EndschiessenState.hasUnsavedChanges = false;
        EndschiessenState.unsavedCount = 0;
        if (typeof updateEndschiessenSaveButton === 'function') {
            updateEndschiessenSaveButton();
        } else if (window.SaveButtonKit) {
            window.SaveButtonKit.update('btn-save-endschiessen', { count: 0 });
        }

    } catch (err) {
        console.error("❌ Fehler beim Laden von Endschiessen:", err);
        if (typeof showError === 'function') {
            showError("Fehler beim Laden des Endschiessens: " + err.message);
        }
    } finally {
        EndschiessenState.isLoading = false;
        if (typeof hideLoadingOverlay === 'function') hideLoadingOverlay();
    }
}
window.loadEndschiessenData = loadEndschiessenData;

/**
 * Lädt alle aktiven Mitglieder mit Kleinkaliber-/50m-Lizenz
 */
async function loadKKShooterPool() {
    try {
        const client = getEndschiessenClient();
        const { data: members, error } = await client
            .from('members')
            .select(`
                person_number,
                first_name,
                last_name,
                birth_date,
                is_active,
                member_licenses(membership_category, license_category, license_type, is_active)
            `)
            .eq('is_active', true)
            .order('last_name', { ascending: true });

        if (error) throw error;

        // Filtern nach aktiven G50m-Lizenzen (U21 relativ zum gewählten Saisonjahr)
        const refYear = Number(EndschiessenState.currentYear) || new Date().getFullYear();
        const kkPool = (members || []).filter(m => {
            const lic = m.member_licenses || [];
            return lic.some(l => 
                l.is_active && 
                l.membership_category && 
                (l.membership_category.includes('50m') || l.membership_category.toLowerCase().includes('kleinkaliber'))
            );
        }).map(m => {
            const birthYear = m.birth_date ? new Date(m.birth_date).getFullYear() : 0;
            return {
                person_number: m.person_number,
                first_name: m.first_name,
                last_name: m.last_name,
                birth_year: birthYear,
                is_junior: birthYear > 0 && birthYear >= (refYear - 20)
            };
        });

        EndschiessenState.kkMembersPool = kkPool;
    } catch (e) {
        console.warn("⚠️ Konnte KK-Schützenpool nicht laden:", e);
    }
}

/**
 * Rangierung innerhalb eines Stichs berechnen
 */
function recalculateStichRankings(scores, modus) {
    if (!scores || !scores.length) return [];

    const list = [...scores];

    if (modus === 'standard_20') {
        // Endstich 20 Schuss:
        // 1. Total Ganzpunkte absteigend
        // 2. Zehnteltotal absteigend (Tiebreaker)
        // 3. Passe 2 Ganzpunkte
        // 4. Passe 2 Zehntel
        list.sort((a, b) => {
            if ((b.total_score || 0) !== (a.total_score || 0)) {
                return (b.total_score || 0) - (a.total_score || 0);
            }
            if ((b.total_decimal || 0) !== (a.total_decimal || 0)) {
                return (b.total_decimal || 0) - (a.total_decimal || 0);
            }
            if ((b.passe_2_score || 0) !== (a.passe_2_score || 0)) {
                return (b.passe_2_score || 0) - (a.passe_2_score || 0);
            }
            return (b.passe_2_decimal || 0) - (a.passe_2_decimal || 0);
        });

        // Ränge für Total vergeben
        list.forEach((item, idx) => {
            item.rang_total = idx + 1;
        });

        // Separate Zehntel-Ränge vergeben
        const decimalSorted = [...list].sort((a, b) => (b.total_decimal || 0) - (a.total_decimal || 0));
        decimalSorted.forEach((item, idx) => {
            const original = list.find(x => x.id === item.id);
            if (original) original.rang_decimal = idx + 1;
        });

    } else if (modus === 'differenzler') {
        // Differenzler: Kleinste Abweichung gewinnt
        list.forEach(item => {
            const target = parseFloat(item.target_score) || 0;
            const actual = parseFloat(item.total_score) || 0;
            item.diff_score = Math.abs(actual - target);
        });

        list.sort((a, b) => {
            if ((a.diff_score || 0) !== (b.diff_score || 0)) {
                return (a.diff_score || 0) - (b.diff_score || 0);
            }
            return (b.total_score || 0) - (a.total_score || 0); // Bei gleicher Differenz: höheres Total gewinnt
        });

        list.forEach((item, idx) => {
            item.rang_total = idx + 1;
        });

    } else if (modus === 'tiefschuss') {
        // Gabenstich: Bester Tiefschuss/Teiler (kleinster Wert gewinnt) ODER höchstes Total
        list.sort((a, b) => {
            if (a.tiefschuss && b.tiefschuss) {
                return a.tiefschuss - b.tiefschuss;
            }
            return (b.total_score || 0) - (a.total_score || 0);
        });

        list.forEach((item, idx) => {
            item.rang_total = idx + 1;
        });

    } else {
        // Standard-Sortierung nach Total absteigend
        list.sort((a, b) => (b.total_score || 0) - (a.total_score || 0));
        list.forEach((item, idx) => {
            item.rang_total = idx + 1;
        });
    }

    return list;
}

/**
 * Berechnet Totals, Ränge und Eliminationen für den Final (Serien 1 bis 8)
 */
function recalculateFinalRankings(participants) {
    if (!participants || !participants.length) return [];

    const list = [...participants];

    // Total für jeden Teilnehmer berechnen
    list.forEach(p => {
        p.total_score = 
            (parseFloat(p.serie_1) || 0) +
            (parseFloat(p.serie_2) || 0) +
            (parseFloat(p.serie_3) || 0) +
            (parseFloat(p.serie_4) || 0) +
            (parseFloat(p.serie_5) || 0) +
            (parseFloat(p.serie_6) || 0) +
            (parseFloat(p.serie_7) || 0) +
            (parseFloat(p.serie_8) || 0);
    });

    // Nach Total absteigend sortieren
    list.sort((a, b) => (b.total_score || 0) - (a.total_score || 0));

    // Elimination nach Schweizer Modus:
    // Nach Serie 1 & 2: Rang 8 scheidet aus
    // Nach Serie 3: Rang 7 scheidet aus
    // Nach Serie 4: Rang 6 scheidet aus
    // Nach Serie 5: Rang 5 scheidet aus
    // Nach Serie 6: Rang 4 scheidet aus (Rang 3 Bronze)
    // Nach Serie 7: Gold & Silber Duell
    list.forEach((p, idx) => {
        p.final_rang = idx + 1;
    });

    return list;
}

/**
 * Speichert alle aktuellen Änderungen atomar in Supabase
 */
async function saveEndschiessenData() {
    const client = getEndschiessenClient();
    const btn = document.getElementById('btn-save-endschiessen');
    if (window.SaveButtonKit) {
        window.SaveButtonKit.update('btn-save-endschiessen', { isSaving: true });
    } else if (btn) {
        btn.disabled = true;
        btn.innerHTML = `<span class="spinner-border spinner-border-sm me-1"></span> Speichern...`;
    }

    try {
        const year = EndschiessenState.currentYear;
        if (EndschiessenState.currentSeason?.is_archived && !EndschiessenState.activeUnlockWindow) {
            throw new Error(`Endschiessen ${year} ist archiviert und schreibgeschützt.`);
        }

        // 0. Vor dem Speichern alle Ränge und Totals verbindlich neu berechnen
        for (const stich of EndschiessenState.stiche) {
            const rawScores = EndschiessenState.scoresByStich[stich.id] || [];
            rawScores.forEach(entry => {
                if (stich.code === 'endstich' || stich.modus === 'standard_20') {
                    entry.total_score = (parseFloat(entry.passe_1_score) || 0) + (parseFloat(entry.passe_2_score) || 0);
                    entry.total_decimal = (parseFloat(entry.passe_1_decimal) || 0) + (parseFloat(entry.passe_2_decimal) || 0);
                }
            });
            EndschiessenState.scoresByStich[stich.id] = recalculateStichRankings(rawScores, stich.modus);
        }

        // 1. Scores speichern (Trennung von Insert für neue und Upsert für bestehende Zeilen)
        const newScoresToInsert = [];
        const existingScoresToUpsert = [];

        for (const stichId in EndschiessenState.scoresByStich) {
            const scores = EndschiessenState.scoresByStich[stichId] || [];
            for (const s of scores) {
                const isTemp = !s.id || String(s.id).startsWith('temp_');
                const row = {
                    jahr: year,
                    stich_id: s.stich_id,
                    person_number: s.person_number || null,
                    guest_name: s.guest_name || null,
                    passe_1_score: parseFloat(s.passe_1_score) || 0,
                    passe_1_decimal: parseFloat(s.passe_1_decimal) || 0,
                    passe_2_score: parseFloat(s.passe_2_score) || 0,
                    passe_2_decimal: parseFloat(s.passe_2_decimal) || 0,
                    total_score: parseFloat(s.total_score) || 0,
                    total_decimal: parseFloat(s.total_decimal) || 0,
                    target_score: s.target_score ? parseFloat(s.target_score) : null,
                    diff_score: s.diff_score ? parseFloat(s.diff_score) : null,
                    tiefschuss: s.tiefschuss ? parseInt(s.tiefschuss) : null,
                    rang_total: s.rang_total || null,
                    rang_decimal: s.rang_decimal || null,
                    remark: s.remark || null,
                    updated_at: new Date().toISOString()
                };

                if (isTemp) {
                    newScoresToInsert.push(row);
                } else {
                    row.id = s.id;
                    existingScoresToUpsert.push(row);
                }
            }
        }

        if (newScoresToInsert.length > 0) {
            const { error: insErr } = await client
                .from('endschiessen_scores')
                .insert(newScoresToInsert);
            if (insErr) throw insErr;
        }

        if (existingScoresToUpsert.length > 0) {
            const { error: scoreSaveErr } = await client
                .from('endschiessen_scores')
                .upsert(existingScoresToUpsert);
            if (scoreSaveErr) throw scoreSaveErr;
        }

        // 2. Final-Serien speichern
        if (EndschiessenState.finalParticipants && EndschiessenState.finalParticipants.length > 0) {
            const newFinals = [];
            const existingFinals = [];

            for (const f of EndschiessenState.finalParticipants) {
                const isTemp = !f.id || String(f.id).startsWith('temp_');
                const row = {
                    jahr: year,
                    person_number: f.person_number,
                    start_rang: f.start_rang,
                    serie_1: parseFloat(f.serie_1) || 0,
                    serie_2: parseFloat(f.serie_2) || 0,
                    serie_3: parseFloat(f.serie_3) || 0,
                    serie_4: parseFloat(f.serie_4) || 0,
                    serie_5: parseFloat(f.serie_5) || 0,
                    serie_6: parseFloat(f.serie_6) || 0,
                    serie_7: parseFloat(f.serie_7) || 0,
                    serie_8: parseFloat(f.serie_8) || 0,
                    total_score: parseFloat(f.total_score) || 0,
                    final_rang: f.final_rang || null,
                    is_eliminated: f.is_eliminated || false,
                    eliminated_in_serie: f.eliminated_in_serie || null,
                    updated_at: new Date().toISOString()
                };

                if (isTemp) {
                    newFinals.push(row);
                } else {
                    row.id = f.id;
                    existingFinals.push(row);
                }
            }

            if (newFinals.length > 0) {
                const { error: insFErr } = await client
                    .from('endschiessen_final_series')
                    .insert(newFinals);
                if (insFErr) throw insFErr;
            }

            if (existingFinals.length > 0) {
                const { error: finalSaveErr } = await client
                    .from('endschiessen_final_series')
                    .upsert(existingFinals);
                if (finalSaveErr) throw finalSaveErr;
            }
        }

        // Erfolgs-Feedback
        EndschiessenState.hasUnsavedChanges = false;
        EndschiessenState.unsavedCount = 0;
        if (typeof updateEndschiessenSaveButton === 'function') {
            updateEndschiessenSaveButton();
        } else if (window.SaveButtonKit) {
            window.SaveButtonKit.update('btn-save-endschiessen', { count: 0 });
        }

        if (typeof showToast === 'function') {
            showToast("Resultate des Endschiessens erfolgreich gespeichert! ✓", "success");
        }

        // Daten neu laden, um frische IDs zu erhalten
        await loadEndschiessenData(year);

    } catch (err) {
        console.error("❌ Fehler beim Speichern von Endschiessen:", err);
        if (typeof showError === 'function') {
            showError("Fehler beim Speichern: " + err.message);
        }
        if (typeof updateEndschiessenSaveButton === 'function') {
            updateEndschiessenSaveButton();
        } else if (btn) {
            btn.disabled = false;
        }
    }
}
window.saveEndschiessenData = saveEndschiessenData;

/**
 * Überträgt die Endstich-Ganzpunkte direkt in die Jahresmeisterschaft (jm_seasons)
 */
async function syncEndschiessenToJM() {
    const client = getEndschiessenClient();
    const year = EndschiessenState.currentYear;

    if (EndschiessenState.currentSeason?.is_archived) {
        throw new Error(`Das Endschiessen ${year} ist archiviert und darf nicht mehr in die aktive Jahresmeisterschaft übertragen werden.`);
    }
    
    // Endstich finden
    const endstich = EndschiessenState.stiche.find(s => s.code === 'endstich');
    if (!endstich) {
        throw new Error("Endstich-Konfiguration nicht gefunden.");
    }

    const scores = EndschiessenState.scoresByStich[endstich.id] || [];
    if (!scores.length) {
        throw new Error("Keine Endstich-Resultate vorhanden, die übertragen werden könnten.");
    }

    // 1. Aktive Jahresmeisterschaft ('current') strikt ohne Archiv-Fallback laden
    const { data: jmSeason, error: jmErr } = await client
        .from('jm_seasons')
        .select('*')
        .eq('jahr', 'current')
        .maybeSingle();

    if (jmErr) throw jmErr;

    if (!jmSeason || jmSeason.is_archived || !jmSeason.raw_grid || !Array.isArray(jmSeason.raw_grid)) {
        throw new Error(`Keine aktive, nicht-archivierte Jahresmeisterschaft ('current') gefunden.`);
    }

    const jmYear = Number(jmSeason.season_year);
    const endYear = Number(year);
    if (!jmYear || jmYear !== endYear) {
        throw new Error(
            `Saison-Konflikt: Endschiessen ${endYear} darf nicht in die aktive Jahresmeisterschaft ${jmYear || 'unbekannt'} übertragen werden. Ein Übertrag ist nur erlaubt, wenn Endschiessen-Jahr und aktive Jahresmeisterschaft übereinstimmen.`
        );
    }

    const grid = JSON.parse(JSON.stringify(jmSeason.raw_grid));
    
    // Endschiessen-Spalte suchen (Zeile 3, Index 2 ist Header)
    const headerRow = grid[2] || [];
    let endschiessenColIdx = -1;
    let endschiessenColIdxPct = -1;

    for (let c = 0; c < headerRow.length; c++) {
        const title = String(headerRow[c] || '').trim().toLowerCase();
        if ((title.includes('endschiessen') || title.includes('schlussmatch')) && !title.includes('%')) {
            endschiessenColIdx = c;
        } else if ((title.includes('endschiessen') || title.includes('schlussmatch')) && title.includes('%')) {
            endschiessenColIdxPct = c;
        }
    }

    if (endschiessenColIdx === -1) {
        throw new Error("In der Jahresmeisterschaft wurde keine Spalte mit 'Endschiessen' oder 'Schlussmatch' gefunden.");
    }

    // Schützenzeilen abgleichen (ab Zeile 5, Index 4)
    // Grid: col 1 = Nachname, col 2 = Vorname, col 4 = Lizenz/Personen-Nr.
    let updatedCount = 0;
    const nameColIdx = 1;
    const vornameColIdx = 2;
    const licenseColIdx = 4;

    for (let r = 4; r < grid.length; r++) {
        const row = grid[r];
        if (!row || (!row[nameColIdx] && !row[vornameColIdx])) continue;

        const rowLast = String(row[nameColIdx] || '').trim().toLowerCase();
        const rowFirst = String(row[vornameColIdx] || '').trim().toLowerCase();
        const rowLicense = String(row[licenseColIdx] || '').trim();

        // Passenden Schützen im Endstich suchen:
        // Exakter Abgleich von Nachname UND Vorname (verhindert Fehlzuordnungen bei gleichem Nachnamen!)
        const match = scores.find(s => {
            if (s.member) {
                const mLast = String(s.member.last_name || '').trim().toLowerCase();
                const mFirst = String(s.member.first_name || '').trim().toLowerCase();
                if (rowLast === mLast && rowFirst === mFirst) return true;
                if (s.person_number && rowLicense && rowLicense === String(s.person_number).trim()) return true;
            }
            if (s.guest_name) {
                const g = s.guest_name.trim().toLowerCase();
                if (g === `${rowLast} ${rowFirst}` || g === `${rowFirst} ${rowLast}`) return true;
            }
            return false;
        });

        if (match && match.total_score > 0) {
            // Endstich Total (max 200) eintragen
            row[endschiessenColIdx] = match.total_score;
            if (endschiessenColIdxPct !== -1) {
                row[endschiessenColIdxPct] = Number(((match.total_score / 200) * 100).toFixed(2));
            }
            updatedCount++;
        }
    }

    // Optional: Gesamte Jahresmeisterschaft inklusive Streichresultat & Totals neu berechnen
    if (typeof recalculateJMRawGrid === 'function') {
        try {
            recalculateJMRawGrid(grid);
        } catch (calcErr) {
            console.warn("⚠️ recalculateJMRawGrid Warnung:", calcErr);
        }
    }

    // Grid atomar zurückschreiben in aktive Zielsaison ('current') mit jm_version Optimistic Lock
    // (Archivierte Jahres-Snapshots werden NIEMALS stillschweigend überschrieben!)
    if (typeof window.saveJMSeasonAtomicClient !== 'function') {
        throw new Error('saveJMSeasonAtomicClient ist nicht verfügbar.');
    }
    await window.saveJMSeasonAtomicClient(client, {
        jahr: jmSeason.jahr,
        expectedVersion: jmSeason.jm_version,
        rawGrid: grid,
        juniorExclusions: jmSeason.junior_exclusions || []
    });

    return {
        success: true,
        updatedCount: updatedCount,
        columnTitle: headerRow[endschiessenColIdx],
        targetSeason: jmSeason.jahr === 'current' ? `Jahresmeisterschaft (aktuell ${jmSeason.season_year || ''})` : jmSeason.jahr
    };
}
window.syncEndschiessenToJM = syncEndschiessenToJM;

/**
 * Archiviert die aktuell gewählte Endschiessen-Saison (inkl. FiBu-Abschluss-Check).
 */
async function archiveEndschiessenSeasonAction() {
    const canManage = typeof hasWriteAccess === 'function' ? hasWriteAccess('endschiessen') : true;
    if (!canManage) {
        await UIConfirmKit.alert({
            title: 'Keine Berechtigung',
            message: 'Du hast keine Schreibberechtigung für das Modul Endschiessen.',
            type: 'warning'
        });
        return;
    }

    const year = String(EndschiessenState.currentYear || '');
    if (!year) return;

    if (EndschiessenState.hasUnsavedChanges) {
        await UIConfirmKit.alert({
            title: 'Ungespeicherte Änderungen',
            message: `Bitte speichere zuerst deine offenen Änderungen für <strong>Endschiessen ${escapeHtml(year)}</strong>, bevor du die Saison archivierst.`,
            type: 'warning'
        });
        return;
    }

    if (EndschiessenState.currentSeason?.is_archived) {
        await UIConfirmKit.alert({
            title: 'Bereits archiviert',
            message: `Das Endschiessen <strong>${escapeHtml(year)}</strong> ist bereits schreibgeschützt im Archiv.`,
            type: 'info'
        });
        return;
    }

    // Nicht-blockierender Buchhaltungs-Abschluss-Check
    if (window.SeasonGuardUI && typeof window.SeasonGuardUI.checkAccountingBeforeSeasonClose === 'function') {
        const accOk = await window.SeasonGuardUI.checkAccountingBeforeSeasonClose(Number(year), `Endschiessen ${year}`);
        if (!accOk) return;
    }

    const ok = await UIConfirmKit.confirm({
        title: `Endschiessen ${year} unwiderruflich archivieren?`,
        message: `Die Saison <strong>Endschiessen ${escapeHtml(year)}</strong> wird auf <strong>Archiv (schreibgeschützt)</strong> gesetzt.<br><br>Spätere Korrekturen sind danach nur noch über ein zeitbegrenztes, protokolliertes Admin-Korrekturfenster möglich. Eine Übertragung in die Jahresmeisterschaft ist aus einem archivierten Endschiessen dauerhaft gesperrt.<br><br>Der Veröffentlichungsstatus (Website/App) bleibt erhalten.`,
        type: 'danger',
        confirmText: `Endschiessen ${year} archivieren`,
        cancelText: 'Abbrechen'
    });
    if (!ok) return;

    try {
        const client = getEndschiessenClient();
        const { error } = await client.rpc('archive_endschiessen_season', {
            p_year: year,
            p_reason: `Saisonabschluss Endschiessen ${year} via Vorstandsportal`
        });
        if (error) throw error;

        if (typeof showToast === 'function') {
            showToast(`Endschiessen ${year} wurde archiviert.`, 'success');
        }
        await UIConfirmKit.alert({
            title: 'Saison archiviert',
            message: `Das Endschiessen <strong>${escapeHtml(year)}</strong> ist jetzt schreibgeschützt im Archiv gespeichert.`,
            type: 'info'
        });
        await loadEndschiessenData(year);
    } catch (err) {
        await UIConfirmKit.alert({
            title: 'Fehler beim Archivieren',
            message: escapeHtml(err.message || String(err)),
            type: 'danger'
        });
    }
}
window.archiveEndschiessenSeasonAction = archiveEndschiessenSeasonAction;

/**
 * Legt eine neue Endschiessen-Saison an (unveröffentlicht, Stiche vom Vorjahr kopiert).
 */
async function openInitEndschiessenSeasonModal() {
    const canManage = typeof hasWriteAccess === 'function' ? hasWriteAccess('endschiessen') : true;
    if (!canManage) {
        await UIConfirmKit.alert({
            title: 'Keine Berechtigung',
            message: 'Du hast keine Schreibberechtigung für das Modul Endschiessen.',
            type: 'warning'
        });
        return;
    }

    const existingYears = (EndschiessenState.seasons || [])
        .map(s => parseInt(s.jahr, 10))
        .filter(y => !isNaN(y));
    const maxYear = Math.max(new Date().getFullYear(), ...(existingYears.length ? existingYears : [new Date().getFullYear()]));
    const defaultTarget = maxYear + 1;
    const sourceYear = EndschiessenState.seasons?.[0]?.jahr || '';

    const res = await UIConfirmKit.prompt({
        title: 'Neues Endschiessen-Jahr vorbereiten',
        message: `Lege eine neue, noch <strong>interne (nicht veröffentlichte)</strong> Endschiessen-Saison an.<br><br>Die Stich-Definitionen werden aus <strong>${escapeHtml(sourceYear || 'der letzten Saison')}</strong> übernommen (ohne Resultate und ohne Final-Teilnehmer).`,
        type: 'primary',
        confirmText: 'Saison anlegen',
        cancelText: 'Abbrechen',
        fields: [{
            name: 'targetYear',
            label: 'Zieljahr *',
            type: 'number',
            defaultValue: String(defaultTarget),
            required: true
        }],
        validate: (vals) => {
            const y = parseInt(vals.targetYear, 10);
            if (isNaN(y) || y < 2000 || y > 2100) return 'Bitte gib eine gültige vierstellige Jahreszahl (2000–2100) ein.';
            if (existingYears.includes(y)) return `Die Endschiessen-Saison ${y} existiert bereits.`;
            return null;
        }
    });
    if (!res) return;

    const targetYear = String(parseInt(res.targetYear, 10));
    try {
        const client = getEndschiessenClient();
        const { data, error } = await client.rpc('init_endschiessen_season', {
            p_target_year: targetYear,
            p_copy_stiche_from_year: sourceYear || null,
            p_reason: `Neues Endschiessen-Jahr ${targetYear} via Vorstandsportal angelegt`
        });
        if (error) throw error;

        if (typeof showToast === 'function') {
            showToast(`Endschiessen ${targetYear} angelegt (${data?.copied_stiche_count ?? 0} Stiche übernommen).`, 'success');
        }
        await loadEndschiessenData(targetYear);
    } catch (err) {
        await UIConfirmKit.alert({
            title: 'Fehler beim Anlegen',
            message: escapeHtml(err.message || String(err)),
            type: 'danger'
        });
    }
}
window.openInitEndschiessenSeasonModal = openInitEndschiessenSeasonModal;

async function unlockEndschiessenArchiveAction() {
    if (!window.SeasonGuardUI) return;
    await window.SeasonGuardUI.openCorrectionWindow('endschiessen', '', Number(EndschiessenState.currentYear), async () => {
        await loadEndschiessenData(EndschiessenState.currentYear);
    });
}
window.unlockEndschiessenArchiveAction = unlockEndschiessenArchiveAction;

async function lockEndschiessenArchiveAction() {
    const winId = EndschiessenState.activeUnlockWindow?.id;
    if (!window.SeasonGuardUI || !winId) return;
    await window.SeasonGuardUI.closeCorrectionWindow(winId, async () => {
        await loadEndschiessenData(EndschiessenState.currentYear);
    });
}
window.lockEndschiessenArchiveAction = lockEndschiessenArchiveAction;
