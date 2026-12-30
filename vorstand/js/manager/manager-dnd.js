// =========================================================
//  MODULE: MANAGER - DND (DRAG & DROP)
//  - Desktop Drag & Drop, Touch Drag & Drop & Tap-to-assign
// =========================================================

function initDragAndDrop() {
    let dragSrcEl = null;
    let dragId = null;
    let touchClone = null;

    // Globales Touch-Tracking, um emulierte Drag-Events auf Touchscreens zu verhindern
    document.addEventListener('touchstart', () => {
        window.isTouching = true;
    }, { passive: true });
    
    document.addEventListener('touchend', () => {
        setTimeout(() => {
            window.isTouching = false;
        }, 100);
    }, { passive: true });

    document.addEventListener('touchcancel', () => {
        window.isTouching = false;
    }, { passive: true });

    // --- DESKTOP ---
    document.addEventListener('dragstart', (e) => {
        if (typeof hasWriteAccess === 'function' && !hasWriteAccess('manager')) {
            e.preventDefault();
            return;
        }
        if (window.isTouching) {
            e.preventDefault();
            return;
        }
        const el = e.target.closest('.draggable-player');
        if (!el) return;
        dragSrcEl = el;
        dragId = el.dataset.id;
        el.classList.add('dragging');
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', dragId);
        document.body.classList.add('body-dragging');
        setTimeout(() => el.style.opacity = '0.4', 0);
    });

    document.addEventListener('dragend', (e) => {
        const el = e.target.closest('.draggable-player');
        if (el) {
            el.style.opacity = '1';
            el.classList.remove('dragging');
        }
        removeDropHighlights();
        dragSrcEl = null;
        dragId = null;
        document.body.classList.remove('body-dragging');
    });

    document.addEventListener('dragover', (e) => {
        e.preventDefault();
    });

    document.addEventListener('dragenter', (e) => {
        const zone = e.target.closest('.dropzone');
        if (zone) zone.classList.add('drag-over');
    });

    document.addEventListener('dragleave', (e) => {
        const zone = e.target.closest('.dropzone');
        if (zone) {
            if (!e.relatedTarget || !(e.relatedTarget instanceof Node) || !zone.contains(e.relatedTarget)) {
                zone.classList.remove('drag-over');
            }
        }
    });

    document.addEventListener('drop', (e) => {
        e.preventDefault();
        const zone = e.target.closest('.dropzone');
        if (zone && dragId) handleDrop(dragId, zone);
        removeDropHighlights();
        document.body.classList.remove('body-dragging');
    });

    // --- MOBILE TOUCH (iOS-safe) ---
    function onTouchMove(e) {
        if (!dragId || !touchClone) return;
        e.preventDefault();
        const touch = e.touches[0];
        moveClone(touch.clientX, touch.clientY);
        removeDropHighlights();
        
        // WICHTIG: Klon kurz ausblenden, damit elementFromPoint das Element darunter findet
        touchClone.style.display = 'none';
        const elemBelow = document.elementFromPoint(touch.clientX, touch.clientY);
        touchClone.style.display = 'block';
        
        const zone = elemBelow ? elemBelow.closest('.dropzone') : null;
        if (zone) zone.classList.add('drag-over');
    }

    function moveClone(x, y) {
        if (touchClone) {
            touchClone.style.left = (x - 20) + 'px';
            touchClone.style.top  = (y - 20) + 'px';
        }
    }

    function cleanupTouch() {
        if (touchClone) touchClone.remove();
        if (dragSrcEl) {
            dragSrcEl.style.opacity = '1';
            dragSrcEl.classList.remove('dragging');
        }
        removeDropHighlights();
        document.querySelectorAll('.drag-clone').forEach(el => el.remove());
        document.querySelectorAll('.draggable-player').forEach(el => el.style.opacity = '1');
        dragId = null; touchClone = null; dragSrcEl = null;
        document.body.classList.remove('body-dragging');

        // Listener entfernen
        document.removeEventListener('touchmove', onTouchMove);
    }

    document.addEventListener('touchstart', (e) => {
        const handle = e.target.closest('.drag-handle');
        const el = handle ? handle.closest('.draggable-player') : null;
        if (!el) return;

        e.preventDefault();
        dragId = el.dataset.id;
        dragSrcEl = el;
        el.classList.add('dragging');
        touchClone = el.cloneNode(true);
        touchClone.classList.add('drag-clone');
        document.body.appendChild(touchClone);
        const touch = e.touches[0];
        moveClone(touch.clientX, touch.clientY);
        el.style.opacity = '0.4';
        document.body.classList.add('body-dragging');
        if (navigator.vibrate) navigator.vibrate(25);

        // touchmove aktivieren
        document.addEventListener('touchmove', onTouchMove, { passive: false });
    }, { passive: false });

    document.addEventListener('touchend', (e) => {
        if (!dragId) return;
        const touch = e.changedTouches[0];
        if (touchClone) touchClone.style.display = 'none';
        const elemBelow = document.elementFromPoint(touch.clientX, touch.clientY);
        const zone = elemBelow ? elemBelow.closest('.dropzone') : null;
        if (zone) handleDrop(dragId, zone);
        cleanupTouch();
    });

    document.addEventListener('touchcancel', (e) => {
        cleanupTouch();
    });

    // --- MOBILE TAP DETECTION (separate from drag-handle drag) ---
    let tapEl = null;
    let tapT0 = 0;
    let tapX0 = 0;
    let tapY0 = 0;
    let tapMoved = false;

    document.addEventListener('touchstart', (e) => {
        if (e.target.closest('.drag-handle')) return;
        const el = e.target.closest('.draggable-player');
        if (!el) return;
        tapEl = el;
        tapT0 = Date.now();
        tapX0 = e.touches[0].clientX;
        tapY0 = e.touches[0].clientY;
        tapMoved = false;
    }, { passive: true });

    document.addEventListener('touchmove', (e) => {
        if (!tapEl) return;
        const dx = e.touches[0].clientX - tapX0;
        const dy = e.touches[0].clientY - tapY0;
        if (Math.sqrt(dx * dx + dy * dy) > 10) tapMoved = true;
    }, { passive: true });

    document.addEventListener('touchend', (e) => {
        const el = tapEl;
        tapEl = null;
        if (!el) return;
        if (tapMoved) return;
        if (Date.now() - tapT0 > 300) return;

        const playerId = el.dataset.id;
        const teamZoneEl = el.closest('[data-target-type="team"]');
        const inTeam = !!teamZoneEl;
        const teamName = teamZoneEl ? teamZoneEl.dataset.team : '';

        handlePlayerTap(playerId, inTeam, teamName);
    }, { passive: true });

    // --- KEYBOARD / SINGLE-POINTER ALTERNATIVE (WCAG 2.1.1 / SC 2.5.7) ---
    document.addEventListener('keydown', (e) => {
        if (e.isComposing) return;
        if (e.key !== 'Enter' && e.key !== ' ') return;
        const el = e.target.closest('.draggable-player');
        if (!el) return;
        if (typeof hasWriteAccess === 'function' && !hasWriteAccess('manager')) return;
        e.preventDefault();
        const playerId = el.dataset.id;
        const teamZoneEl = el.closest('[data-target-type="team"]');
        const inTeam = !!teamZoneEl;
        const teamName = teamZoneEl ? teamZoneEl.dataset.team : '';
        handlePlayerTap(playerId, inTeam, teamName);
    });
}

function removeDropHighlights() {
    document.querySelectorAll('.dropzone').forEach(z => z.classList.remove('drag-over'));
}

// =========================================================
//  STATE LOGIC & UPDATERS
// =========================================================
function handleDrop(playerId, targetZone) {
    const targetType = targetZone.dataset.targetType;

    // Haptic Feedback bei Drop
    if (navigator.vibrate) navigator.vibrate(20);

    if (targetType === "mail") {
        copyToMail(playerId);
        return;
    }

    if (targetType === "pool") {
        movePlayerInState(playerId, null, null);
        renderContestUI();
        return;
    }

    if (targetType === "team") {
        const limit = parseInt(targetZone.dataset.limit, 10);
        const teamName = targetZone.dataset.team;
        const zoneKey = targetZone.dataset.zone;
        const team = appState.teams.find(t => t.name === teamName);
        if (!team) return;

        const currentCount = team.shooters.filter(s =>
            s.zone === zoneKey && String(s.id) !== String(playerId)
        ).length;
        if (currentCount >= limit) return; // Zone voll

        // Success Haptic Pattern bei erfolgreichem Zuweisen
        if (navigator.vibrate) setTimeout(() => navigator.vibrate([30, 50, 30]), 50);

        movePlayerInState(playerId, teamName, zoneKey);
        renderContestUI();
    }
}

function movePlayerInState(id, targetTeam, targetZone) {
    appState.isDirty = true;
    window.markUnsaved();
    let player = null;
    const sid = String(id);

    const poolIdx = appState.pool.findIndex(p => String(p.id) === sid);
    if (poolIdx > -1) {
        player = appState.pool.splice(poolIdx, 1)[0];
    } else {
        for (let t of appState.teams) {
            const idx = t.shooters.findIndex(s => String(s.id) === sid);
            if (idx > -1) { player = t.shooters.splice(idx, 1)[0]; break; }
        }
    }

    if (!player) return;

    if (!targetTeam) {
        player.zone = null;
        appState.pool.push(player);
    } else {
        const team = appState.teams.find(t => t.name === targetTeam);
        if (team) { player.zone = targetZone; team.shooters.push(player); }
    }
}

function copyToMail(id) {
    const sid = String(id);
    let player = appState.pool.find(p => String(p.id) === sid);
    if (!player) {
        for (let t of appState.teams) {
            player = t.shooters.find(s => String(s.id) === sid);
            if (player) break;
        }
    }
    if (player && !appState.mailList.find(m => String(m.id) === sid)) {
        appState.mailList.push({ ...player });
        renderContestUI();
    }
}

function removeFromMail(id) {
    appState.mailList = appState.mailList.filter(m => String(m.id) !== String(id));
    renderContestUI();
}

function addTeamToState(silent = false) {
    if (typeof hasWriteAccess === 'function' && !hasWriteAccess('manager')) {
        if (window.UIConfirmKit) {
            UIConfirmKit.alert({
                title: 'Keine Berechtigung',
                message: 'Du hast keine Berechtigung zum Bearbeiten von Teams.',
                type: 'danger'
            });
        } else if (typeof showError === 'function') {
            showError('Du hast keine Berechtigung zum Bearbeiten von Teams.');
        }
        return;
    }
    window.markUnsaved();
    const config = CONTEST_CONFIG[appState.activeModule];
    let nextNum = 1;
    const existingNums = appState.teams.map(t => {
        const match = t.name.match(/(\d+)$/);
        return match ? parseInt(match[1], 10) : 0;
    });
    while (existingNums.includes(nextNum)) nextNum++;
    appState.teams.push({ name: `${config.baseTeamName} ${nextNum}`, shooters: [] });
    if (!silent) renderContestUI();
}

async function removeTeamFromState(teamName) {
    if (typeof hasWriteAccess === 'function' && !hasWriteAccess('manager')) {
        if (window.UIConfirmKit) {
            await UIConfirmKit.alert({
                title: 'Keine Berechtigung',
                message: 'Du hast keine Berechtigung zum Löschen von Teams.',
                type: 'danger'
            });
        } else if (typeof showError === 'function') {
            showError('Du hast keine Berechtigung zum Löschen von Teams.');
        }
        return;
    }
    const ok = window.UIConfirmKit
        ? await UIConfirmKit.confirm({
            title: 'Team löschen?',
            message: `Möchtest du das Team «${escapeHtml(teamName)}» wirklich löschen? Eingeteilte Schützen werden in den Pool zurückgelegt.`,
            type: 'danger',
            confirmText: 'Löschen',
            cancelText: 'Abbrechen'
        })
        : false;
    if (!ok) return;
    window.markUnsaved();
    const idx = appState.teams.findIndex(t => t.name === teamName);
    if (idx === -1) return;
    appState.teams[idx].shooters.forEach(s => { s.zone = null; appState.pool.push(s); });
    appState.teams.splice(idx, 1);
    renderContestUI();
}

function filterPool(val) {
    val = String(val || "").toLowerCase();
    document.querySelectorAll('.dropzone[data-target-type="pool"] .draggable-player').forEach(el => {
        el.style.display = el.innerText.toLowerCase().includes(val) ? '' : 'none';
    });
}

// Stellt den Pool-Filter nach einem re-render wieder her (wird von renderContestUI aufgerufen)
function restorePoolFilter() {
    const input = document.querySelector('.pool-body')?.closest('.card')?.querySelector('input[type="text"]');
    if (input && input.value) filterPool(input.value);
}
