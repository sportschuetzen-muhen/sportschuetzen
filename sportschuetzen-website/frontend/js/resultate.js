(() => {
    'use strict';

    document.addEventListener("DOMContentLoaded", () => {
        initDashboard();
    });

    // Global state to store raw results for detailed lookups
    let rawGM = [];
    let rawGC = [];
    let rawMannschaft = [];
    let activeSeasonInfo = null; // von rpc/get_active_season_info (kein automatischer Sprung am 01.01.!)

    const SUPABASE_REST_URL = window.SUPABASE_REST_URL || "https://supabase-muhen.danfamily.uk/rest/v1";
    const SUPABASE_ANON_KEY = window.SUPABASE_ANON_KEY || "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJyb2xlIjoiYW5vbiIsImlzcyI6InN1cGFiYXNlIiwiaWF0IjoxNzg5ODI0MTM4LCJleHAiOjE5NDc1MDQxMzh9.N6UO60NvNYVRcYc4gcDzwNGp676PNM5SkqGcbayzY3M";

    function resolveExplicitContestYear(contestType, yearParam) {
        if (yearParam && yearParam !== 'aktuell' && yearParam !== 'current') {
            return parseInt(yearParam, 10);
        }
        const cInfo = activeSeasonInfo?.contests?.[contestType];
        // Niemals still auf 'preparation' oder new Date().getFullYear() wechseln!
        if (cInfo?.active_year) return Number(cInfo.active_year);
        if (cInfo?.latest_archived_year) return Number(cInfo.latest_archived_year);
        if (activeSeasonInfo?.default_active_year) return Number(activeSeasonInfo.default_active_year);
        return new Date().getFullYear();
    }

    async function fetchActiveSeasonInfo() {
        try {
            const res = await fetch(`${SUPABASE_REST_URL}/rpc/get_active_season_info`, {
                method: 'POST',
                headers: {
                    'apikey': SUPABASE_ANON_KEY,
                    'Authorization': `Bearer ${SUPABASE_ANON_KEY}`,
                    'Content-Type': 'application/json'
                },
                body: '{}',
                cache: 'no-store'
            });
            if (res.ok) {
                activeSeasonInfo = await res.json();
            }
        } catch (e) {
            console.warn('Konnte get_active_season_info nicht laden:', e);
        }
        return activeSeasonInfo;
    }

// === SWR CACHING HELPER ===
// Zeigt gecachte Daten sofort an (keine Ladezeit!) und aktualisiert im Hintergrund
async function fetchWithSWRCache(url, cacheKey, onSuccess, onError) {
    let hasRenderedCache = false;
    try {
        const cached = sessionStorage.getItem(cacheKey);
        if (cached) {
            const parsed = JSON.parse(cached);
            if (parsed && parsed.data) {
                onSuccess(parsed.data, true);
                hasRenderedCache = true;
            }
        }
    } catch (e) {
        console.warn('Cache-Lesefehler:', e);
    }

    try {
        const headers = url.includes('supabase') ? {
            'apikey': SUPABASE_ANON_KEY,
            'Authorization': `Bearer ${SUPABASE_ANON_KEY}`
        } : {};
        const response = await fetch(url, { headers });
        if (!response.ok) throw new Error("HTTP Fehler " + response.status);
        const data = await response.json();
        
        try {
            sessionStorage.setItem(cacheKey, JSON.stringify({
                timestamp: Date.now(),
                data: data
            }));
        } catch (e) {
            // QuotaExceeded oder private browsing
        }
        
        onSuccess(data, false);
    } catch (err) {
        if (!hasRenderedCache) {
            onError(err);
        } else {
            console.info('Hintergrund-Update fehlgeschlagen, gecachte Daten bleiben aktiv:', err.message);
        }
    }
}

function renderSeasonSelectOptions(selectElement, extraYears = []) {
    if (!selectElement) return;
    const currentVal = selectElement.value || "aktuell";
    const activeYear = resolveExplicitContestYear('mannschaft', 'aktuell');
    const yearsSet = new Set();

    if (Array.isArray(activeSeasonInfo?.jm_archived_years)) {
        activeSeasonInfo.jm_archived_years.forEach(y => {
            if (y) yearsSet.add(String(y));
        });
    }
    if (activeSeasonInfo?.contests) {
        ['mannschaft', 'gruppe', 'grenzland'].forEach(ct => {
            (activeSeasonInfo.contests[ct]?.archived_years || []).forEach(y => {
                if (y) yearsSet.add(String(y));
            });
        });
    }
    if (Array.isArray(activeSeasonInfo?.endschiessen_published_years)) {
        activeSeasonInfo.endschiessen_published_years.forEach(y => {
            if (y) yearsSet.add(String(y));
        });
    }
    extraYears.forEach(y => {
        if (y && y !== 'current') yearsSet.add(String(y));
    });

    const archivedYears = Array.from(yearsSet)
        .filter(y => String(y) !== String(activeYear))
        .sort((a, b) => parseInt(b, 10) - parseInt(a, 10));

    selectElement.innerHTML = '';

    const curOpt = document.createElement('option');
    curOpt.value = 'aktuell';
    curOpt.textContent = `Aktuelle Saison (${activeYear})`;
    selectElement.appendChild(curOpt);

    archivedYears.forEach(y => {
        const opt = document.createElement('option');
        opt.value = y;
        opt.textContent = `Saison ${y}`;
        selectElement.appendChild(opt);
    });

    if ([...selectElement.options].some(o => o.value === currentVal)) {
        selectElement.value = currentVal;
    }
}

async function initDashboard() {
    const selectElement = document.getElementById('jahr-select');
    if (!selectElement) return;

    // 1. Explizite aktive Saison inkl. Archiven aus Supabase laden (kein automatischer Sprung am 01.01.!)
    await fetchActiveSeasonInfo();
    renderSeasonSelectOptions(selectElement);

    // 2. Verfügbare Archiv-Saisons dynamisch aus Supabase nachladen (SWR + Fallback)
    loadAvailableSeasons(selectElement);

    // 3. Tab switching logic mit voller ARIA-Barrierefreiheit
    document.querySelectorAll('.tab-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            document.querySelectorAll('.tab-btn').forEach(b => {
                b.classList.remove('active');
                b.setAttribute('aria-selected', 'false');
            });
            document.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));
            
            btn.classList.add('active');
            btn.setAttribute('aria-selected', 'true');
            const tabId = btn.getAttribute('data-tab');
            const targetContent = document.getElementById(tabId);
            if (targetContent) {
                targetContent.classList.add('active');
            }

            // Update helper text depending on tab
            const subtitleEl = document.getElementById('info-subtitle');
            if (tabId === 'tab-jm') {
                subtitleEl.textContent = "Tippe auf einen Schützen für detaillierte Jahresresultate.";
            } else if (tabId === 'tab-gruppe') {
                subtitleEl.textContent = "Tippe auf ein Rundenresultat für Einzelschützen-Details.";
            } else if (tabId === 'tab-mannschaft') {
                subtitleEl.textContent = "Tippe auf ein Rundenresultat für detaillierte Mannschafts-Einzelwerte.";
            } else if (tabId === 'tab-endschiessen') {
                subtitleEl.textContent = "Offizielle Ranglisten des Endschiessens (Saisonabschluss Kleinkaliber 50 m).";
                loadEndschiessen(selectElement ? selectElement.value : 'aktuell');
            }
        });
    });

    // 4. Load initial data when year changes or on load
    selectElement.addEventListener('change', () => {
        loadAllData(selectElement.value);
    });

    // 5. URL-Hash / Parameter Support (z. B. #endschiessen oder ?tab=endschiessen)
    const urlParams = new URLSearchParams(window.location.search);
    const hash = window.location.hash.replace(/^#/, '');
    const tabParam = urlParams.get('tab') || (hash === 'endschiessen' ? 'tab-endschiessen' : hash);
    if (tabParam) {
        const targetBtn = document.querySelector(`.tab-btn[data-tab="${tabParam}"]`) || 
                          document.querySelector(`.tab-btn[data-tab="tab-${tabParam}"]`);
        if (targetBtn) targetBtn.click();
    }

    // Initial load
    loadAllData("aktuell");
}

async function loadAvailableSeasons(selectElement) {
    const cacheKey = "res_cache_v4_available_seasons";
    fetchWithSWRCache(
        `${SUPABASE_REST_URL}/jm_seasons?select=jahr,title,is_archived,season_year&order=jahr.desc`,
        cacheKey,
        async (seasons) => {
            const extraYears = [];
            if (Array.isArray(seasons)) {
                seasons.filter(s => s.jahr !== 'current' && s.is_archived).forEach(s => extraYears.push(String(s.jahr)));
            }

            // Auch publizierte Endschiessen-Jahre einbeziehen
            try {
                const resEnd = await fetch(`${SUPABASE_REST_URL}/endschiessen_seasons?is_published=eq.true&select=jahr`, {
                    headers: {
                        'apikey': SUPABASE_ANON_KEY,
                        'Authorization': `Bearer ${SUPABASE_ANON_KEY}`
                    },
                    cache: 'no-store'
                });
                if (resEnd.ok) {
                    const eYears = await resEnd.json();
                    if (Array.isArray(eYears)) {
                        eYears.forEach(item => {
                            if (item.jahr && item.jahr !== 'current') extraYears.push(String(item.jahr));
                        });
                    }
                }
            } catch (e) {
                // Ignore
            }

            renderSeasonSelectOptions(selectElement, extraYears);
        },
        (err) => {
            console.warn("Konnte verfügbare Saisons nicht aus Supabase laden:", err);
            renderSeasonSelectOptions(selectElement);
        }
    );
}

function loadAllData(selectedYear) {
    // Show spinner inside all tbody tables only if no cache exists
    const spinners = `<tr class="no-hover"><td colspan="8"><div class="results-loading"><div class="spinner"></div>Daten werden geladen...</div></td></tr>`;
    document.getElementById('tbody-liga1').innerHTML = spinners;
    document.getElementById('tbody-liga2').innerHTML = spinners;
    const u21Spin = document.getElementById('tbody-u21');
    if (u21Spin) u21Spin.innerHTML = spinners;
    document.getElementById('tbody-gm').innerHTML = spinners;
    document.getElementById('tbody-gc').innerHTML = spinners;
    document.getElementById('tbody-mannschaft').innerHTML = spinners;

    const mobileContainer = document.getElementById('mobile-mannschaft-container');
    if (mobileContainer) {
        mobileContainer.innerHTML = '<div class="results-loading p-4 text-center"><div class="spinner"></div>Lade Mannschaftsdaten...</div>';
    }

    // Load JM data (Maps "aktuell" to "current" for this API)
    const jmYear = selectedYear === "aktuell" ? "current" : selectedYear;
    loadJahresmeisterschaft(jmYear);

    // Load Group & Grenzland & Mannschaft & Endschiessen
    const groupYear = selectedYear === "aktuell" ? "aktuell" : selectedYear;
    loadGruppeGrenzland(groupYear);
    loadMannschaft(groupYear);
    loadEndschiessen(selectedYear);
}

function isJuniorCompExcluded(compName, exclusions) {
    const nameNorm = String(compName || '').trim().toLowerCase();
    if (!nameNorm || nameNorm === 'leer') return true;
    const list = (Array.isArray(exclusions) ? exclusions : [])
        .map(x => String(x || '').trim().toLowerCase())
        .filter(Boolean);
    if (list.includes(nameNorm)) return true;
    if (nameNorm.startsWith('mannschaft')) {
        return list.includes('mannschaft') || list.includes('mannschaftsschießen') || list.includes('mannschaftsschiessen');
    }
    return false;
}

function evaluateJuniorShooter(shooter) {
    const exclusions = shooter?.details?.junior_exclusions || [];
    const rawSchiessen = Array.isArray(shooter?.schiessen) ? shooter.schiessen : [];
    const juniorSchiessen = rawSchiessen.filter(s => s && s.name && !isJuniorCompExcluded(s.name, exclusions));
    const activeCount = juniorSchiessen.length;
    const juniorMaxPercent = activeCount > 1 ? (activeCount - 1) * 100 : activeCount * 100;
    const validPcts = juniorSchiessen
        .map(s => Math.round((Number(s.prozent) || 0) * 100) / 100)
        .filter(p => p > 0);
    const juniorStreich = (activeCount > 1 && validPcts.length >= activeCount)
        ? Math.round(Math.min(...validPcts) * 100) / 100
        : 0;
    const sumPct = validPcts.reduce((acc, v) => acc + v, 0);
    const juniorTotal = Math.max(0, Math.round((sumPct - juniorStreich) * 100) / 100);
    return {
        ...shooter,
        total: juniorTotal,
        streichresultat_prz: juniorStreich,
        schiessen: juniorSchiessen,
        _juniorMaxPercent: juniorMaxPercent
    };
}

// === TAB 1: JAHRESMEISTERSCHAFT ===
async function loadJahresmeisterschaft(yearParam) {
    const jmYear = (yearParam === "aktuell" || yearParam === "current") ? "current" : yearParam;
    const API_URL = `${SUPABASE_REST_URL}/jm_shooters?select=id,jahr,name,liga,rang,total,streichresultat_prz,status,is_junior,details&jahr=eq.${encodeURIComponent(jmYear)}&order=liga.asc,rang.asc`;
    const fmt = v => isFinite(v) ? Number(v).toFixed(2) : "0.00";
    const arr = v => Array.isArray(v) ? v : [];
    const cacheKey = `res_cache_jm_v3_${yearParam}`;

    fetchWithSWRCache(
        API_URL,
        cacheKey,
        (data) => {
            let liga1 = [];
            let liga2 = [];
            let junioren = [];
            let parsedList = [];
            if (data && (data.liga1 || data.liga2)) {
                liga1 = data.liga1 || [];
                liga2 = (data.liga2 || []).filter(s => (Number(s.total) || 0) > 0);
                junioren = (data.junioren || []).filter(s => (Number(s.total) || 0) > 0);
            } else if (Array.isArray(data)) {
                parsedList = data.map(s => ({
                    ...s,
                    schiessen: s.details?.schiessen || [],
                    mannschaft: s.details?.mannschaft || [],
                    auswaerts: s.details?.auswaerts || []
                }));
                liga1 = parsedList
                    .filter(s => Number(s.liga) === 1)
                    .sort((a, b) => (Number(b.total) || 0) - (Number(a.total) || 0))
                    .map((s, idx) => ({ ...s, rang: idx + 1, status: idx >= 6 ? 'abstieg' : 'neutral' }));

                liga2 = parsedList
                    .filter(s => Number(s.liga) === 2 && (Number(s.total) || 0) > 0)
                    .sort((a, b) => (Number(b.total) || 0) - (Number(a.total) || 0))
                    .map((s, idx) => ({ ...s, rang: idx + 1, status: idx < 2 ? 'aufstieg' : 'neutral' }));

                junioren = parsedList
                    .filter(s => s.is_junior)
                    .map(evaluateJuniorShooter)
                    .filter(s => (Number(s.total) || 0) > 0)
                    .sort((a, b) => (Number(b.total) || 0) - (Number(a.total) || 0))
                    .map((s, idx) => ({ ...s, rang: idx + 1, status: 'neutral' }));
            }
            const allShooters = [...liga1, ...liga2];
            const refShooter = allShooters[0] || parsedList[0];
            const ligaActiveCount = arr(refShooter?.schiessen).filter(c => c && c.name && c.name.toLowerCase() !== 'leer').length;
            const ligaMaxPercent = Number(refShooter?.details?.max_total_prz) || (ligaActiveCount > 1 ? (ligaActiveCount - 1) * 100 : (ligaActiveCount * 100 || 800));
            const refJrEval = refShooter ? evaluateJuniorShooter(refShooter) : null;
            const juniorMaxPercent = (junioren[0]?._juniorMaxPercent !== undefined)
                ? junioren[0]._juniorMaxPercent
                : (refJrEval ? refJrEval._juniorMaxPercent : (Number(refShooter?.details?.junior_max_total_prz) || ligaMaxPercent));

            renderLiga(1, liga1, 'tbody-liga1', fmt, arr, ligaMaxPercent);
            renderLiga(2, liga2, 'tbody-liga2', fmt, arr, ligaMaxPercent);
            renderLiga("u21", junioren, 'tbody-u21', fmt, arr, juniorMaxPercent);

            // Spaltenkopf mit dynamischem Maximum aktualisieren
            document.querySelectorAll('#table-liga1 .col-total, #table-liga2 .col-total').forEach(el => {
                if (el.tagName.toLowerCase() === 'th') {
                    el.innerHTML = `Total <span class="max-badge" style="font-size:0.75rem; font-weight:normal; opacity:0.85;">(max. ${ligaMaxPercent}%)</span>`;
                }
            });
            document.querySelectorAll('#table-u21 .col-total').forEach(el => {
                if (el.tagName.toLowerCase() === 'th') {
                    el.innerHTML = `Total <span class="max-badge" style="font-size:0.75rem; font-weight:normal; opacity:0.85;">(max. ${juniorMaxPercent}%)</span>`;
                }
            });
        },
        (err) => {
            console.error("Fehler beim Laden der Jahresmeisterschaft:", err);
            const errorRow = `<tr><td colspan="3"><div class="results-error-msg">Jahresmeisterschaft konnte nicht geladen werden.</div></td></tr>`;
            document.getElementById('tbody-liga1').innerHTML = errorRow;
            document.getElementById('tbody-liga2').innerHTML = errorRow;
            const u21Tbody = document.getElementById('tbody-u21');
            if (u21Tbody) u21Tbody.innerHTML = errorRow;
        }
    );
}

function renderLiga(ligaNr, listData, tbodyId, fmt, arr, maxPercent) {
    const tbody = document.getElementById(tbodyId);
    if (!tbody) return;

    if (!listData || listData.length === 0) {
        tbody.innerHTML = `<tr><td colspan="3" class="text-center text-muted" style="padding:2rem;">Keine Ranglistendaten für diese Saison vorhanden.</td></tr>`;
        return;
    }

    let html = "";
    const hasAnyPoints = arr(listData).some(s => (Number(s.total) || 0) > 0);
    arr(listData).forEach((t, i) => {
        const detailRowId = `detail-jm-${tbodyId}-${i}`;
        
        let rowClass = "clickable-row";
        let statusLabel = "";
        
        if (hasAnyPoints && (t.status === 'abstieg' || (ligaNr === 1 && i >= listData.length - 2))) {
            rowClass += " down-status";
            statusLabel = '<span class="status-lbl down">Abstieg</span>';
        } else if (hasAnyPoints && (t.status === 'aufstieg' || (ligaNr === 2 && i < 2))) {
            rowClass += " up-status";
            statusLabel = '<span class="status-lbl up">Aufstieg</span>';
        }

        const safeName = escapeHtml(t.name || "-");
        html += `
            <tr class="${rowClass}" 
                tabindex="0" 
                role="button" 
                aria-expanded="false" 
                aria-controls="${detailRowId}" 
                aria-label="Rang ${t.rang || i+1}: ${safeName}, Total ${fmt(t.total)} Punkte. Klicke für Details."
                onclick="window.toggleRow('${detailRowId}', this)"
                onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault(); window.toggleRow('${detailRowId}', this);}">
                <td class="col-rang"><b>${t.rang || "-"}</b>${statusLabel}</td>
                <td class="col-name">${safeName}</td>
                <td class="col-total"><b>${fmt(t.total)}</b></td>
            </tr>
            <tr id="${detailRowId}" class="detail-row" role="region" aria-label="Detailresultate ${safeName}">
                <td colspan="3">
                    <div class="detail-container">
                        <div class="detail-grid-3">
                            <!-- Meisterschaft -->
                            <div class="detail-box">
                                <h4><span>Meisterschaft</span><span>Pkt (%)</span></h4>
                                <ul class="detail-list">
        `;

        let used = false;
        const streich = Number(t.streichresultat_prz) || 0;
        
        const validSchiessen = arr(t.schiessen).filter(s => {
            if (!s || !s.name || s.name.toLowerCase() === 'leer') return false;
            // Ausgeschlossene Spalten ohne Checkbox (z.B. Auswärtiges 2 mit 0 Punkten) nicht anzeigen
            if (s.name.toLowerCase() === 'auswärtiges 2' && (Number(s.punkte) || 0) === 0 && (Number(s.prozent) || 0) === 0) return false;
            return true;
        });

        validSchiessen.forEach(s => {
            const p = Number(s.prozent);
            const isStreich = !used && streich > 0 && Math.abs(p - streich) < 0.0001;
            if (isStreich) used = true;
            
            html += `
                <li class="${isStreich ? 'is-streich' : ''}">
                    <span>${escapeHtml(s.name)}</span>
                    <span><b>${escapeHtml(s.punkte)}</b> (${fmt(p)}%)</span>
                </li>
            `;
        });

        html += `
                                </ul>
                                <div class="detail-box-footer" style="border-top: 1px solid #e2e8f0; margin-top: 8px; padding-top: 6px; font-weight: 700; display: flex; justify-content: space-between; font-size: 0.85rem;">
                                    <span>Gesamttotal:</span>
                                    <span style="color: var(--primary-color);">${fmt(t.total)} % <small style="font-weight: normal; opacity: 0.75;">(max. ${maxPercent ?? 800}%)</small></span>
                                </div>
                            </div>
                            <!-- Mannschaft -->
                            <div class="detail-box">
                                <h4><span>Mannschaft</span><span>Pkt</span></h4>
                                <ul class="detail-list">
        `;

        arr(t.mannschaft).forEach((m, j) => {
            html += `
                <li>
                    <span>Runde ${j + 1}</span>
                    <span><b>${m.punkte || "-"}</b></span>
                </li>
            `;
        });

        html += `
                                </ul>
                            </div>
                            <!-- Auswärts -->
                            <div class="detail-box">
                                <h4><span>Auswärts</span><span>Pkt</span></h4>
                                <ul class="detail-list">
        `;

        const au = arr(t.auswaerts);
        if (au.length > 0) {
            au.forEach(a => {
                html += `
                    <li>
                        <span>${escapeHtml(a.name)}</span>
                        <span><b>${escapeHtml(a.punkte)}</b></span>
                    </li>
                `;
            });
        } else {
            html += `<li class="text-center text-muted" style="border:none; padding-top: 1rem;">Keine Resultate</li>`;
        }

        html += `
                                </ul>
                            </div>
                        </div>
                    </div>
                </td>
            </tr>
        `;
    });

    tbody.innerHTML = html;
}

window.toggleRow = (detailRowId, triggerEl) => {
    const el = document.getElementById(detailRowId);
    if (!el) return;
    const isVisible = el.style.display === "table-row";
    
    // Close other open detail rows
    document.querySelectorAll('.detail-row').forEach(row => {
        if (row.id.startsWith('detail-jm-')) {
            row.style.display = 'none';
        }
    });
    document.querySelectorAll('.table-results tr[aria-expanded="true"]').forEach(tr => {
        if (tr.getAttribute('aria-controls') && tr.getAttribute('aria-controls').startsWith('detail-jm-')) {
            tr.setAttribute('aria-expanded', 'false');
        }
    });
    
    el.style.display = isVisible ? "none" : "table-row";
    if (triggerEl) {
        triggerEl.setAttribute('aria-expanded', isVisible ? "false" : "true");
    }
};

// === TAB 2: GRUPPE & GRENZLAND ===
async function loadGruppeGrenzland(yearParam) {
    const gmYear = resolveExplicitContestYear('gruppe', yearParam);
    const gcYear = resolveExplicitContestYear('grenzland', yearParam);
    const cacheKeyGM = `res_cache_v3_gm_${gmYear}`;
    const cacheKeyGC = `res_cache_v3_gc_${gcYear}`;

    loadOfficialSsvRankings('sgm', yearParam);
    loadOfficialSsvRankings('grenzland', yearParam);

    const CONTEST_COLS = 'id,contest_type,year,name,stellung,r1_team,r1_p1,r1_p2,r2_team,r2_p1,r2_p2,r3_team,r3_p1,r3_p2';
    fetchWithSWRCache(
        `${SUPABASE_REST_URL}/contest_results?select=${CONTEST_COLS}&contest_type=eq.gruppe&year=eq.${gmYear}&order=name.asc`,
        cacheKeyGM,
        (data) => {
            rawGM = (Array.isArray(data) ? data : []).map(r => ({
                name: r.name,
                stellung: r.stellung || 'liegend',
                r1Team: r.r1_team || '',
                r1P1: r.r1_p1 || 0,
                r1P2: r.r1_p2 || 0,
                r2Team: r.r2_team || '',
                r2P1: r.r2_p1 || 0,
                r2P2: r.r2_p2 || 0,
                r3Team: r.r3_team || '',
                r3P1: r.r3_p1 || 0,
                r3P2: r.r3_p2 || 0
            }));
            rawGM.sort((a, b) => {
                const stA = (a.stellung || 'liegend').toLowerCase();
                const stB = (b.stellung || 'liegend').toLowerCase();
                if (stA !== stB) return stA === 'liegend' ? -1 : 1;
                return (a.name || '').localeCompare(b.name || '', 'de');
            });
            buildGroupTable("gm", rawGM, "tbody-gm");
        },
        (err) => {
            console.error("Fehler beim Laden von GM:", err);
            document.getElementById('tbody-gm').innerHTML = `<tr><td colspan="4"><div class="results-error-msg">Gruppendaten konnten nicht geladen werden.</div></td></tr>`;
        }
    );

    fetchWithSWRCache(
        `${SUPABASE_REST_URL}/contest_results?select=${CONTEST_COLS}&contest_type=eq.grenzland&year=eq.${gcYear}&order=name.asc`,
        cacheKeyGC,
        (data) => {
            rawGC = (Array.isArray(data) ? data : []).map(r => ({
                name: r.name,
                stellung: r.stellung || 'liegend',
                r1Team: r.r1_team || '',
                r1Pkt: r.r1_p1 || 0,
                r2Team: r.r2_team || '',
                r2Pkt: r.r2_p1 || 0,
                r3Team: r.r3_team || '',
                r3Pkt: r.r3_p1 || 0
            }));
            buildGroupTable("gc", rawGC, "tbody-gc");
        },
        (err) => {
            console.error("Fehler beim Laden von GC:", err);
            document.getElementById('tbody-gc').innerHTML = `<tr><td colspan="4"><div class="results-error-msg">Grenzlanddaten konnten nicht geladen werden.</div></td></tr>`;
        }
    );
}

function buildGroupTable(type, data, tbodyId) {
    const tbody = document.getElementById(tbodyId);
    if (!tbody) return;

    if (!data || data.length === 0) {
        tbody.innerHTML = `<tr><td colspan="4" class="text-center text-muted" style="padding:2rem;">Keine Gruppen-Resultate in dieser Saison.</td></tr>`;
        return;
    }

    const teams = [...new Set(data.flatMap(r => [r.r1Team, r.r2Team, r.r3Team]).filter(Boolean))].sort();
    let html = "";

    teams.forEach((team, tIdx) => {
        const detailRowId = `detail-row-${type}-${tIdx}`;
        const safeTeamHtml = escapeHtml(team);
        const safeTeamJs = team.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
        html += `<tr><td class="col-name" style="padding-left:12px;">${safeTeamHtml}</td>`;
        
        for (let r = 1; r <= 3; r++) {
            const teamRows = data.filter(p => p[`r${r}Team`] === team);
            const sum = teamRows.reduce((a, b) => a + (type === "gm" ? (b[`r${r}P1`] + b[`r${r}P2`]) : b[`r${r}Pkt`]), 0);
            const avg = teamRows.length > 0 ? sum / teamRows.length : 0;
            const hmClass = getHMClass(avg, type);

            html += `
                <td class="cell-round ${hmClass}" 
                    tabindex="0" 
                    role="button"
                    aria-label="${type === 'gm' ? 'Gruppe' : 'Grenzland'} ${safeTeamHtml}, Runde ${r}: ${sum || 'noch nicht geschossen'}. Klicken für Details."
                    onclick="window.toggleGroupDetail('${type}', '${safeTeamJs}', ${r}, ${tIdx})"
                    onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault(); window.toggleGroupDetail('${type}', '${safeTeamJs}', ${r}, ${tIdx});}">
                    <b>${sum || "–"}</b>
                </td>
            `;
        }
        
        html += `</tr>
        <tr id="${detailRowId}" class="detail-row" role="region" aria-label="Details für ${safeTeamHtml}">
            <td colspan="4">
                <div id="detail-container-${type}-${tIdx}" class="detail-container" style="display:none;"></div>
            </td>
        </tr>`;
    });

    tbody.innerHTML = html;
}

window.toggleGroupDetail = (type, team, round, tIdx) => {
    const detailRowId = `detail-row-${type}-${tIdx}`;
    const detailContainerId = `detail-container-${type}-${tIdx}`;
    
    const detailRow = document.getElementById(detailRowId);
    const detailContainer = document.getElementById(detailContainerId);
    if (!detailRow || !detailContainer) return;

    const isCurrentlyOpen = detailRow.style.display === 'table-row' && detailContainer.getAttribute('data-active-round') === round.toString();
    
    // Close other group details
    document.querySelectorAll('.detail-row').forEach(row => {
        if (row.id.startsWith(`detail-row-${type}-`)) {
            row.style.display = 'none';
        }
    });

    if (isCurrentlyOpen) {
        detailRow.style.display = 'none';
        return;
    }

    const data = type === "gm" ? rawGM : rawGC;
    const teamRows = data.filter(p => p[`r${round}Team`] === team);
    if (teamRows.length === 0) return;

    if (type === "gm") {
        teamRows.sort((a, b) => {
            const stA = (a.stellung || 'liegend').toLowerCase();
            const stB = (b.stellung || 'liegend').toLowerCase();
            if (stA !== stB) {
                return stA === 'liegend' ? -1 : 1;
            }
            return (a.name || '').localeCompare(b.name || '', 'de');
        });
    }

    let html = `
        <div style="display: flex; justify-content: space-between; align-items: center; border-bottom: 2px solid var(--glass-border); padding-bottom: 0.5rem; margin-bottom: 1rem;">
            <h4 style="margin: 0; color: var(--primary-color);">${escapeHtml(team)} &ndash; Runde ${round} Details</h4>
            <button type="button" class="btn btn-secondary" style="padding: 4px 8px; font-size: 0.75rem; cursor:pointer; white-space:nowrap; flex-shrink:0;" onclick="document.getElementById('${detailRowId}').style.display='none'">Schliessen &times;</button>
        </div>
        ${buildInlineOfficialBannerHtml(type === 'gm' ? 'sgm' : 'grenzland', team, round)}
        <div style="display: flex; flex-direction: column; gap: 0.5rem;">
    `;

    let total = 0;
    teamRows.forEach(p => {
        if (type === "gm") {
            const p1 = p[`r${round}P1`];
            const p2 = p[`r${round}P2`];
            const sub = p1 + p2;
            total += sub;
            const avg = sub / 2;
            const hm = getHMClass(avg, "gm", p.stellung);
            
            html += `
                <div style="display: flex; justify-content: space-between; align-items: center; padding: 0.45rem 0.5rem; border-bottom: 1px dashed rgba(15, 58, 93, 0.05);">
                    <span>${escapeHtml(p.name)} <small class="text-muted" style="margin-left: 5px;">(${escapeHtml(p.stellung)})</small></span>
                    <div style="display: flex; align-items: center; gap: 0.75rem;">
                        <span class="text-muted" style="font-size: 0.85rem;">${p1} / ${p2}</span>
                        <span class="stellung-badge ${hm}" style="font-weight: 800; font-size: 0.9rem;">${sub}</span>
                    </div>
                </div>
            `;
        } else {
            const pkt = p[`r${round}Pkt`];
            total += pkt;
            const hm = getHMClass(pkt, "gc", p.stellung);
            
            html += `
                <div style="display: flex; justify-content: space-between; align-items: center; padding: 0.45rem 0.5rem; border-bottom: 1px dashed rgba(15, 58, 93, 0.05);">
                    <span>${escapeHtml(p.name)} <small class="text-muted" style="margin-left: 5px;">(${escapeHtml(p.stellung)})</small></span>
                    <span class="stellung-badge ${hm}" style="font-weight: 800; font-size: 0.9rem;">${pkt}</span>
                </div>
            `;
        }
    });

    html += `
        <div style="display: flex; justify-content: space-between; align-items: center; padding: 0.75rem 0.5rem; font-weight: 800; color: var(--primary-color); border-top: 2px solid var(--primary-color); margin-top: 0.5rem;">
            <span>Gesamt:</span>
            <span style="font-size: 1.1rem;">${total}</span>
        </div>
        </div>
    `;

    detailContainer.innerHTML = html;
    detailContainer.setAttribute('data-active-round', round.toString());
    detailRow.style.display = 'table-row';
    detailContainer.style.display = 'block';
};

// === TAB 3: MANNSCHAFT ===
async function loadMannschaft(yearParam) {
    const tbody = document.getElementById('tbody-mannschaft');
    if (!tbody) return;

    const yearFilter = resolveExplicitContestYear('mannschaft', yearParam);
    const cacheKeyMS = `res_cache_v3_ms_${yearFilter}`;

    loadOfficialSsvRankings('smm', yearParam);

    const MANNSCHAFT_COLS = 'id,contest_type,year,name,stellung,r1_team,r1_p1,r2_team,r2_p1,r3_team,r3_p1,r4_team,r4_p1,r5_team,r5_p1,r6_team,r6_p1,r7_team,r7_p1';
    fetchWithSWRCache(
        `${SUPABASE_REST_URL}/contest_results?select=${MANNSCHAFT_COLS}&contest_type=eq.mannschaft&year=eq.${yearFilter}&order=name.asc`,
        cacheKeyMS,
        (data) => {
            rawMannschaft = (Array.isArray(data) ? data : []).map(r => ({
                name: r.name,
                r1Team: r.r1_team || '',
                r1Pkt: r.r1_p1 || 0,
                r2Team: r.r2_team || '',
                r2Pkt: r.r2_p1 || 0,
                r3Team: r.r3_team || '',
                r3Pkt: r.r3_p1 || 0,
                r4Team: r.r4_team || '',
                r4Pkt: r.r4_p1 || 0,
                r5Team: r.r5_team || '',
                r5Pkt: r.r5_p1 || 0,
                r6Team: r.r6_team || '',
                r6Pkt: r.r6_p1 || 0,
                r7Team: r.r7_team || '',
                r7Pkt: r.r7_p1 || 0
            }));

            if (!rawMannschaft || rawMannschaft.length === 0) {
                tbody.innerHTML = `<tr><td colspan="8" class="text-center text-muted" style="padding:2rem;">Keine Mannschafts-Resultate in dieser Saison.</td></tr>`;
                const mobCont = document.getElementById('mobile-mannschaft-container');
                if (mobCont) mobCont.innerHTML = `<p class="text-center text-muted p-4">Keine Mannschafts-Resultate in dieser Saison.</p>`;
                return;
            }

            const teams = [...new Set(rawMannschaft.flatMap(r => {
                let t = [];
                for (let i = 1; i <= 7; i++) if (r[`r${i}Team`]) t.push(r[`r${i}Team`]);
                return t;
            }))].sort();

            // 1. Desktop Table rendern
            let html = "";
            teams.forEach((team, tIdx) => {
                const detailRowId = `detail-row-ms-${tIdx}`;
                const safeTeamHtml = escapeHtml(team);
                const safeTeamJs = team.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
                html += `<tr><td class="col-name" style="padding-left:15px; width:30%;">${safeTeamHtml}</td>`;
                
                for (let r = 1; r <= 7; r++) {
                    const teamData = rawMannschaft.filter(p => p[`r${r}Team`] === team && p[`r${r}Pkt`] > 0);
                    const sum = teamData.reduce((a, b) => a + b[`r${r}Pkt`], 0);
                    const avg = teamData.length > 0 ? sum / teamData.length : 0;
                    const hmClass = getHeatmapClass(avg);

                    html += `
                        <td class="cell-round ${hmClass}" 
                            tabindex="0" 
                            role="button"
                            aria-label="Mannschaft ${safeTeamHtml}, Runde ${r}: ${sum || 'noch nicht geschossen'}. Klicken für Details."
                            onclick="window.toggleMannschaftDetail('${safeTeamJs}', ${r}, '${tIdx}')"
                            onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault(); window.toggleMannschaftDetail('${safeTeamJs}', ${r}, '${tIdx}');}">
                            <b>${sum || "–"}</b>
                        </td>
                    `;
                }

                html += `</tr>
                <tr id="${detailRowId}" class="detail-row" role="region" aria-label="Details für ${safeTeamHtml}">
                    <td colspan="8">
                        <div id="detail-container-ms-${tIdx}" class="detail-container" style="display:none;"></div>
                    </td>
                </tr>`;
            });

            tbody.innerHTML = html;

            // 2. Adaptive Mobile Cards rendern (Kein horizontales Scrollen mehr!)
            buildMobileMannschaftCards(teams, rawMannschaft);
        },
        (err) => {
            console.error("Fehler beim Laden der Mannschaftsdaten:", err);
            tbody.innerHTML = `<tr><td colspan="8"><div class="results-error-msg">Mannschaftsdaten konnten nicht geladen werden.</div></td></tr>`;
            const mobCont = document.getElementById('mobile-mannschaft-container');
            if (mobCont) mobCont.innerHTML = `<div class="results-error-msg p-3">Mannschaftsdaten konnten nicht geladen werden.</div>`;
        }
    );
}

// Adaptive Mobile Card Generator
function buildMobileMannschaftCards(teams, data) {
    const mobileContainer = document.getElementById('mobile-mannschaft-container');
    if (!mobileContainer) return;

    if (!teams || teams.length === 0) {
        mobileContainer.innerHTML = '<p class="text-center text-muted p-3">Keine Resultate vorhanden.</p>';
        return;
    }

    let html = "";
    teams.forEach((team, tIdx) => {
        let grandTotal = 0;
        let roundChipsHtml = "";

        const safeTeamHtml = escapeHtml(team);
        const safeTeamJs = team.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
        for (let r = 1; r <= 7; r++) {
            const teamData = data.filter(p => p[`r${r}Team`] === team && p[`r${r}Pkt`] > 0);
            const sum = teamData.reduce((a, b) => a + b[`r${r}Pkt`], 0);
            grandTotal += sum;
            const avg = teamData.length > 0 ? sum / teamData.length : 0;
            const hmClass = getHeatmapClass(avg);

            roundChipsHtml += `
                <button type="button" 
                        class="mobile-round-chip ${hmClass}" 
                        aria-label="Runde ${r}: ${sum || 'noch nicht geschossen'}. Details anzeigen"
                        onclick="window.toggleMannschaftDetail('${safeTeamJs}', ${r}, 'mob-${tIdx}')">
                    <span class="chip-rnd">R${r}</span>
                    <span class="chip-val">${sum || '–'}</span>
                </button>
            `;
        }

        const detailRowId = `detail-row-ms-mob-${tIdx}`;

        html += `
            <div class="glass-card mobile-team-card">
                <div class="team-card-header">
                    <div class="team-card-title">
                        <span style="font-size: 1.2rem;">🎯</span>
                        <h4>${safeTeamHtml}</h4>
                    </div>
                    <span class="team-total-badge">Total: <b>${grandTotal > 0 ? grandTotal : '–'}</b> Pkt</span>
                </div>
                <div class="team-rounds-grid">
                    ${roundChipsHtml}
                </div>
                <div id="${detailRowId}" class="detail-row mobile-detail-row" style="display:none; margin-top:12px;">
                    <div id="detail-container-ms-mob-${tIdx}" class="detail-container" style="display:none;"></div>
                </div>
            </div>
        `;
    });

    mobileContainer.innerHTML = html;
}

window.toggleMannschaftDetail = (team, round, tIdx) => {
    const detailRowId = `detail-row-ms-${tIdx}`;
    const detailContainerId = `detail-container-ms-${tIdx}`;
    
    const detailRow = document.getElementById(detailRowId);
    const detailContainer = document.getElementById(detailContainerId);
    if (!detailRow || !detailContainer) return;

    const isCurrentlyOpen = (detailRow.style.display === 'table-row' || detailRow.style.display === 'block') && 
                            detailContainer.getAttribute('data-active-round') === round.toString();
    
    // Close other team details
    document.querySelectorAll('.detail-row').forEach(row => {
        if (row.id.startsWith('detail-row-ms-')) {
            row.style.display = 'none';
        }
    });

    if (isCurrentlyOpen) {
        detailRow.style.display = 'none';
        return;
    }

    const list = rawMannschaft.filter(p => p[`r${round}Team`] === team && p[`r${round}Pkt`] > 0);
    if (list.length === 0) return;

    let total = 0;
    let html = `
        <div style="display: flex; justify-content: space-between; align-items: center; border-bottom: 2px solid var(--glass-border); padding-bottom: 0.5rem; margin-bottom: 1rem;">
            <h4 style="margin: 0; color: var(--primary-color); font-size:1.1rem;">${escapeHtml(team)} &ndash; Runde ${round}</h4>
            <button type="button" class="btn btn-secondary" style="padding: 4px 8px; font-size: 0.75rem; cursor:pointer; white-space:nowrap; flex-shrink:0;" onclick="document.getElementById('${detailRowId}').style.display='none'">Schliessen &times;</button>
        </div>
        ${buildInlineOfficialBannerHtml('smm', team, round)}
        <div style="display: flex; flex-direction: column; gap: 0.5rem;">
    `;

    list.forEach(p => {
        const val = p[`r${round}Pkt`];
        total += val;
        const hm = getHeatmapClass(val);
        
        html += `
            <div style="display: flex; justify-content: space-between; align-items: center; padding: 0.45rem 0.5rem; border-bottom: 1px dashed rgba(15, 58, 93, 0.05);">
                <span style="font-weight: 600;">${escapeHtml(p.name)}</span>
                <span class="stellung-badge ${hm}" style="font-weight: 800; font-size: 0.9rem;">${val}</span>
            </div>
        `;
    });

    html += `
        <div style="display: flex; justify-content: space-between; align-items: center; padding: 0.75rem 0.5rem; font-weight: 800; color: var(--primary-color); border-top: 2px solid var(--primary-color); margin-top: 0.5rem;">
            <span>Gesamt:</span>
            <span style="font-size: 1.1rem;">${total}</span>
        </div>
        </div>
    `;

    detailContainer.innerHTML = html;
    detailContainer.setAttribute('data-active-round', round.toString());
    
    // Check if mobile or desktop
    const isMobile = String(tIdx).startsWith('mob-');
    detailRow.style.display = isMobile ? 'block' : 'table-row';
    detailContainer.style.display = 'block';
};

// === CORE UTILITIES ===

function getHMClass(val, type, stellung = "") {
    if (!val || val === 0) return "";
    let bonus = stellung.toLowerCase().includes("kniend") ? 3 : 0;
    if (type === "gm") {
        if (val + bonus >= 196) return "hm-top";
        if (val + bonus >= 191) return "hm-high";
        if (val + bonus >= 186) return "hm-mid";
    } else {
        if (val >= 98) return "hm-top";
        if (val >= 96) return "hm-high";
        if (val >= 94) return "hm-mid";
    }
    return "hm-low";
}

function getHeatmapClass(val) {
    if (!val || val === 0) return "";
    if (val >= 197) return "hm-top";
    if (val >= 191) return "hm-high";
    if (val >= 185) return "hm-mid";
    return "hm-low";
}

function getTrend(curr, prev) {
    if (!prev || prev === 0 || !curr || curr === 0) return "";
    if (curr > prev) return '<span class="trend-ind up" title="Verbesserung gegenüber Vorrunde">▲</span>';
    if (curr < prev) return '<span class="trend-ind down" title="Verschlechterung gegenüber Vorrunde">▼</span>';
    return '<span class="trend-ind steady" title="Konstante Leistung">▶</span>';
}

function escapeHtml(str) {
    if (!str) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}

// === TAB 4: ENDSCHIESSEN (SAISONABSCHLUSS KK 50M) ===
async function loadEndschiessen(selectedYear) {
    const loadingEl = document.getElementById('endschiessen-loading-state');
    const contentEl = document.getElementById('endschiessen-content-container');
    const emptyEl = document.getElementById('endschiessen-empty-state');
    const tbodyEndstich = document.getElementById('tbody-endschiessen-endstich');
    const tbodyFinal = document.getElementById('tbody-endschiessen-final');
    const finalCard = document.getElementById('endschiessen-final-card');
    const otherContainer = document.getElementById('endschiessen-other-stiche-container');
    const tabBtn = document.getElementById('tab-btn-endschiessen');

    if (!contentEl) return;

    if (loadingEl) loadingEl.style.display = 'block';
    if (contentEl) contentEl.style.display = 'none';
    if (emptyEl) emptyEl.style.display = 'none';

    try {
        // Strikt pro Jahr abfragen (kein Fallback von 2027 auf 2026!)
        const explicitEndYear = String(
            (selectedYear && selectedYear !== 'aktuell' && selectedYear !== 'current')
                ? selectedYear
                : (activeSeasonInfo?.jm_active_year || resolveExplicitContestYear('mannschaft', 'aktuell'))
        );

        const resRpc = await fetch(`${SUPABASE_REST_URL}/rpc/get_endschiessen_public_results`, {
            method: 'POST',
            headers: {
                'apikey': SUPABASE_ANON_KEY,
                'Authorization': `Bearer ${SUPABASE_ANON_KEY}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                p_year: explicitEndYear
            }),
            cache: 'no-store'
        });

        if (!resRpc.ok) {
            throw new Error(`HTTP ${resRpc.status}`);
        }
        const rpcData = await resRpc.json();
        const seasonObj = rpcData && rpcData.published ? rpcData.season : null;
        const targetYear = seasonObj ? seasonObj.jahr : explicitEndYear;

        if (!seasonObj) {
            if (loadingEl) loadingEl.style.display = 'none';
            if (contentEl) contentEl.style.display = 'none';
            if (emptyEl) {
                emptyEl.style.display = 'block';
                const emptyTitle = emptyEl.querySelector('h3');
                const emptyText = emptyEl.querySelector('p');
                if (emptyTitle) emptyTitle.textContent = `Endschiessen ${targetYear || ''} noch nicht freigegeben`;
                if (emptyText) emptyText.textContent = 'Die Resultate für dieses Jahr sind noch nicht öffentlich freigegeben oder das Schiessen hat noch nicht stattgefunden.';
            }
            return;
        }

        if (emptyEl) emptyEl.style.display = 'none';

        const stiche = Array.isArray(rpcData.stiche) ? rpcData.stiche : [];
        const scores = Array.isArray(rpcData.scores) ? rpcData.scores : [];
        const finals = Array.isArray(rpcData.finals) ? rpcData.finals : [];

        // Endstich herausfiltern
        const endstichDef = stiche.find(s => s.code === 'endstich') || stiche[0];
        const endstichScores = endstichDef ? scores.filter(s => s.stich_id === endstichDef.id) : [];

        // Strikt reglementarisch sortieren (Single Source of Truth im Frontend):
        // 1. Höhere Summe Ganzpunkte (total_score) absteigend
        // 2. Bei Punktgleichheit: Höheres Zehnteltotal (total_decimal) absteigend als Tiebreaker
        // 3. Bei weiterer Gleichheit: Bessere zweite Passe Ganzpunkte (passe_2_score) absteigend
        // 4. Bessere zweite Passe Zehntel (passe_2_decimal) absteigend
        endstichScores.sort((a, b) => {
            const totA = parseFloat(a.total_score) || 0;
            const totB = parseFloat(b.total_score) || 0;
            if (totB !== totA) return totB - totA;
            const decA = parseFloat(a.total_decimal) || 0;
            const decB = parseFloat(b.total_decimal) || 0;
            if (decB !== decA) return decB - decA;
            const p2A = parseFloat(a.passe_2_score) || 0;
            const p2B = parseFloat(b.passe_2_score) || 0;
            if (p2B !== p2A) return p2B - p2A;
            return (parseFloat(b.passe_2_decimal) || 0) - (parseFloat(a.passe_2_decimal) || 0);
        });

        // Separate Zehntel-Ränge für "Rang 10tel" exakt ermitteln (reine Zehntelwertung)
        const decSorted = [...endstichScores].sort((a, b) => (parseFloat(b.total_decimal) || 0) - (parseFloat(a.total_decimal) || 0));
        const decRankMap = new Map();
        decSorted.forEach((item, idx) => {
            decRankMap.set(item.id, idx + 1);
        });

        // Offizielle Ränge sichern
        endstichScores.forEach((s, idx) => {
            s.official_rang = idx + 1;
        });

        // Endstich rendern mit Sortier-Unterstützung
        let currentEndstich = [...endstichScores];
        let endstichSortKey = 'rang';
        let endstichSortDir = 'asc';

        function renderEndstichRows(list) {
            if (!tbodyEndstich) return;
            if (list.length === 0) {
                tbodyEndstich.innerHTML = `<tr><td colspan="7" class="text-center py-4" style="color: var(--text-muted);">Noch keine Endstich-Resultate vorhanden.</td></tr>`;
                return;
            }
            tbodyEndstich.innerHTML = list.map((s, idx) => {
                const name = s.member ? `${s.member.last_name} ${s.member.first_name}` : (s.guest_name || 'Unbekannt');
                const jg = s.member?.birth_year
                    ? ` (${s.member.birth_year})`
                    : (s.member?.birth_date ? ` (${new Date(s.member.birth_date).getFullYear()})` : '');
                const rang = s.official_rang || (idx + 1);
                const decRang = decRankMap.get(s.id) || s.rang_decimal || '-';
                const rankBadge = rang === 1 
                    ? `<span class="col-rang-badge col-rang-1">🥇 1</span>` 
                    : (rang === 2 
                        ? `<span class="col-rang-badge col-rang-2">🥈 2</span>` 
                        : (rang === 3 
                            ? `<span class="col-rang-badge col-rang-3">🥉 3</span>` 
                            : `<strong>${rang}</strong>`));
                return `
                    <tr>
                        <td class="col-rang">${rankBadge}</td>
                        <td class="col-name">${escapeHtml(name)}<span style="font-size: 0.75rem; color: var(--text-muted); font-weight: normal; margin-left: 4px;">${jg}</span></td>
                        <td style="text-align: center;">${s.passe_1_score || 0} <span style="font-size: 0.8rem; color: var(--text-muted);">(${Number(s.passe_1_decimal || 0).toFixed(1)})</span></td>
                        <td style="text-align: center;">${s.passe_2_score || 0} <span style="font-size: 0.8rem; color: var(--text-muted);">(${Number(s.passe_2_decimal || 0).toFixed(1)})</span></td>
                        <td class="col-total"><b>${s.total_score || 0}</b></td>
                        <td style="text-align: center; font-weight: 700; color: var(--primary-color);">${Number(s.total_decimal || 0).toFixed(1)}</td>
                        <td style="text-align: center; color: var(--text-muted); font-size: 0.85rem;">${decRang}</td>
                    </tr>
                `;
            }).join('');
        }

        function sortEndstich(key) {
            if (endstichSortKey === key) {
                endstichSortDir = endstichSortDir === 'asc' ? 'desc' : 'asc';
            } else {
                endstichSortKey = key;
                endstichSortDir = (key === 'rang' || key === 'name' || key === 'rang_decimal') ? 'asc' : 'desc';
            }
            const mult = endstichSortDir === 'desc' ? -1 : 1;
            currentEndstich.sort((a, b) => {
                if (key === 'rang') return (a.official_rang - b.official_rang) * mult;
                if (key === 'name') {
                    const nameA = a.member ? `${a.member.last_name} ${a.member.first_name}` : (a.guest_name || '');
                    const nameB = b.member ? `${b.member.last_name} ${b.member.first_name}` : (b.guest_name || '');
                    return nameA.localeCompare(nameB, 'de-CH') * mult;
                }
                if (key === 'p1') return ((parseFloat(a.passe_1_score) || 0) - (parseFloat(b.passe_1_score) || 0)) * mult;
                if (key === 'p2') return ((parseFloat(a.passe_2_score) || 0) - (parseFloat(b.passe_2_score) || 0)) * mult;
                if (key === 'total') return ((parseFloat(a.total_score) || 0) - (parseFloat(b.total_score) || 0)) * mult;
                if (key === 'decimal') return ((parseFloat(a.total_decimal) || 0) - (parseFloat(b.total_decimal) || 0)) * mult;
                if (key === 'rang_decimal') {
                    const rA = decRankMap.get(a.id) || 9999;
                    const rB = decRankMap.get(b.id) || 9999;
                    return (rA - rB) * mult;
                }
                return 0;
            });
            const table = document.getElementById('table-endschiessen-endstich');
            if (table) {
                table.querySelectorAll('th.sortable-col').forEach(th => {
                    th.classList.remove('sort-asc', 'sort-desc');
                    const ic = th.querySelector('.sort-icon');
                    if (ic) ic.textContent = '↕';
                    if (th.getAttribute('data-sort') === endstichSortKey) {
                        th.classList.add(endstichSortDir === 'asc' ? 'sort-asc' : 'sort-desc');
                        if (ic) ic.textContent = endstichSortDir === 'asc' ? '▲' : '▼';
                    }
                });
            }
            renderEndstichRows(currentEndstich);
        }

        const endstichTable = document.getElementById('table-endschiessen-endstich');
        if (endstichTable) {
            endstichTable.querySelectorAll('th.sortable-col').forEach(th => {
                th.replaceWith(th.cloneNode(true));
            });
            endstichTable.querySelectorAll('th.sortable-col').forEach(th => {
                th.addEventListener('click', () => {
                    const key = th.getAttribute('data-sort');
                    if (key) sortEndstich(key);
                });
            });
        }
        renderEndstichRows(currentEndstich);

        // Meister-Final rendern mit interaktiver Sortierung (inkl. Serien 1-7)
        if (tbodyFinal && finalCard) {
            if (finals.length > 0) {
                finalCard.style.display = 'block';
                let currentFinals = [...finals];
                let finalSortKey = 'rang';
                let finalSortDir = 'asc';

                function renderFinalRows(list) {
                    tbodyFinal.innerHTML = list.map((f, idx) => {
                        const name = f.member ? `${f.member.last_name} ${f.member.first_name}` : `Schütze ${idx + 1}`;
                        const rang = f.final_rang || (idx + 1);
                        const rankBadge = rang === 1 
                            ? `<span class="col-rang-badge col-rang-1">🥇 1</span>` 
                            : (rang === 2 
                                ? `<span class="col-rang-badge col-rang-2">🥈 2</span>` 
                                : (rang === 3 
                                    ? `<span class="col-rang-badge col-rang-3">🥉 3</span>` 
                                    : `<strong>${rang}</strong>`));
                        const badge = rang === 1 
                            ? '<span class="col-rang-badge col-rang-1">🥇 Meister</span>' 
                            : (rang === 2 
                                ? '<span class="col-rang-badge col-rang-2">🥈 2. Rang</span>' 
                                : (rang === 3 
                                    ? '<span class="col-rang-badge col-rang-3">🥉 3. Rang</span>' 
                                    : '<span class="badge" style="background: rgba(15, 58, 93, 0.08); color: var(--primary-color); padding: 4px 8px; border-radius: 12px; font-size: 0.75rem;">Finalist</span>'));
                        return `
                            <tr>
                                <td class="col-rang">${rankBadge}</td>
                                <td class="col-name">${escapeHtml(name)}</td>
                                <td style="text-align: center;">${f.serie_1 || '-'}</td>
                                <td style="text-align: center;">${f.serie_2 || '-'}</td>
                                <td style="text-align: center;">${f.serie_3 || '-'}</td>
                                <td style="text-align: center;">${f.serie_4 || '-'}</td>
                                <td style="text-align: center;">${f.serie_5 || '-'}</td>
                                <td style="text-align: center;">${f.serie_6 || '-'}</td>
                                <td style="text-align: center;">${f.serie_7 || '-'}</td>
                                <td class="col-total"><b>${f.total_score || 0}</b></td>
                                <td style="text-align: center;">${badge}</td>
                            </tr>
                        `;
                    }).join('');
                }

                function sortFinals(key) {
                    if (finalSortKey === key) {
                        finalSortDir = finalSortDir === 'asc' ? 'desc' : 'asc';
                    } else {
                        finalSortKey = key;
                        // Serien und Total standardmässig absteigend (höchste Punktzahl oben), Rang/Name aufsteigend
                        finalSortDir = (key === 'rang' || key === 'name') ? 'asc' : 'desc';
                    }
                    const mult = finalSortDir === 'desc' ? -1 : 1;
                    currentFinals.sort((a, b) => {
                        if (key === 'rang') {
                            return ((a.final_rang || 99) - (b.final_rang || 99)) * mult;
                        }
                        if (key === 'name') {
                            const nameA = a.member ? `${a.member.last_name} ${a.member.first_name}` : '';
                            const nameB = b.member ? `${b.member.last_name} ${b.member.first_name}` : '';
                            return nameA.localeCompare(nameB, 'de-CH') * mult;
                        }
                        if (key === 'total') {
                            return ((parseFloat(a.total_score) || 0) - (parseFloat(b.total_score) || 0)) * mult;
                        }
                        if (/^s[1-8]$/.test(key)) {
                            const sNum = key.substring(1);
                            const valA = parseFloat(a['serie_' + sNum]) || 0;
                            const valB = parseFloat(b['serie_' + sNum]) || 0;
                            return (valA - valB) * mult;
                        }
                        return 0;
                    });

                    const finalTable = document.getElementById('table-endschiessen-final');
                    if (finalTable) {
                        finalTable.querySelectorAll('th.sortable-col').forEach(th => {
                            th.classList.remove('sort-asc', 'sort-desc');
                            const ic = th.querySelector('.sort-icon');
                            if (ic) ic.textContent = '↕';
                            if (th.getAttribute('data-sort') === finalSortKey) {
                                th.classList.add(finalSortDir === 'asc' ? 'sort-asc' : 'sort-desc');
                                if (ic) ic.textContent = finalSortDir === 'asc' ? '▲' : '▼';
                            }
                        });
                    }
                    renderFinalRows(currentFinals);
                }

                const finalTable = document.getElementById('table-endschiessen-final');
                if (finalTable) {
                    finalTable.querySelectorAll('th.sortable-col').forEach(th => {
                        th.replaceWith(th.cloneNode(true));
                    });
                    finalTable.querySelectorAll('th.sortable-col').forEach(th => {
                        th.addEventListener('click', () => {
                            const key = th.getAttribute('data-sort');
                            if (key) sortFinals(key);
                        });
                    });
                }

                renderFinalRows(currentFinals);
            } else {
                finalCard.style.display = 'none';
            }
        }

        // Weitere Stiche (Gaben, Differenzler etc.) rendern falls vorhanden
        if (otherContainer) {
            const otherStiche = stiche.filter(s => s.code !== 'endstich' && s.code !== 'final');
            if (otherStiche.length > 0) {
                otherContainer.innerHTML = otherStiche.map(st => {
                    const stScores = scores.filter(s => s.stich_id === st.id);
                    if (!stScores.length) return '';

                    if (st.modus === 'differenzler') {
                        stScores.forEach(item => {
                            const target = parseFloat(item.target_score) || 0;
                            const actual = parseFloat(item.total_score) || 0;
                            item.diff_score = Math.abs(actual - target);
                        });
                        stScores.sort((a, b) => {
                            if ((a.diff_score || 0) !== (b.diff_score || 0)) {
                                return (a.diff_score || 0) - (b.diff_score || 0);
                            }
                            return (parseFloat(b.total_score) || 0) - (parseFloat(a.total_score) || 0);
                        });
                    } else if (st.modus === 'tiefschuss') {
                        stScores.sort((a, b) => {
                            if (a.tiefschuss && b.tiefschuss) {
                                return a.tiefschuss - b.tiefschuss;
                            }
                            return (parseFloat(b.total_score) || 0) - (parseFloat(a.total_score) || 0);
                        });
                    } else {
                        stScores.sort((a, b) => (parseFloat(b.total_score) || 0) - (parseFloat(a.total_score) || 0));
                    }

                    return `
                        <div class="results-card" style="margin-bottom: 1.5rem;">
                            <h3>${escapeHtml(st.title)}</h3>
                            <p style="font-size: 0.8rem; color: var(--text-muted); margin-bottom: 1rem;">${escapeHtml(st.description || '')}</p>
                            <div class="table-responsive" tabindex="0" role="region" aria-label="${escapeHtml(st.title)}">
                                <table class="table-results">
                                    <thead>
                                        <tr>
                                            <th scope="col" class="col-rang">Rang</th>
                                            <th scope="col" class="col-name">Schütze</th>
                                            ${st.modus === 'differenzler' ? '<th scope="col" style="text-align: center;">Ziel</th><th scope="col" style="text-align: center;">Ist</th><th scope="col" class="col-total">Diff</th>' : ''}
                                            ${st.modus === 'tiefschuss' ? '<th scope="col" class="col-total">Total</th><th scope="col" style="text-align: center;">Tiefschuss</th>' : ''}
                                            ${st.modus !== 'differenzler' && st.modus !== 'tiefschuss' ? '<th scope="col" class="col-total">Total</th>' : ''}
                                        </tr>
                                    </thead>
                                    <tbody>
                                        ${stScores.map((s, sIdx) => {
                                            const sName = s.member ? `${s.member.last_name} ${s.member.first_name}` : (s.guest_name || 'Unbekannt');
                                            const sRang = sIdx + 1;
                                            const sRankBadge = sRang === 1 
                                                ? `<span class="col-rang-badge col-rang-1">🥇 1</span>` 
                                                : (sRang === 2 
                                                    ? `<span class="col-rang-badge col-rang-2">🥈 2</span>` 
                                                    : (sRang === 3 
                                                        ? `<span class="col-rang-badge col-rang-3">🥉 3</span>` 
                                                        : `<strong>${sRang}</strong>`));
                                            return `
                                                <tr>
                                                    <td class="col-rang">${sRankBadge}</td>
                                                    <td class="col-name">${escapeHtml(sName)}</td>
                                                    ${st.modus === 'differenzler' ? `<td style="text-align: center;">${s.target_score || '-'}</td><td style="text-align: center;">${s.total_score || '-'}</td><td class="col-total" style="color: #ef4444; font-weight: 800;">${s.diff_score !== null ? s.diff_score : '-'}</td>` : ''}
                                                    ${st.modus === 'tiefschuss' ? `<td class="col-total">${s.total_score || 0}</td><td style="text-align: center; color: var(--primary-color); font-weight: 700;">${s.tiefschuss || '-'}</td>` : ''}
                                                    ${st.modus !== 'differenzler' && st.modus !== 'tiefschuss' ? `<td class="col-total">${s.total_score || 0}</td>` : ''}
                                                </tr>
                                            `;
                                        }).join('')}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    `;
                }).join('');
            } else {
                otherContainer.innerHTML = '';
            }
        }

        if (loadingEl) loadingEl.style.display = 'none';
        if (emptyEl) emptyEl.style.display = 'none';
        if (contentEl) contentEl.style.display = 'block';

    } catch (err) {
        console.warn("Fehler beim Laden des Endschiessens:", err);
        if (loadingEl) loadingEl.style.display = 'none';
        if (emptyEl) {
            emptyEl.style.display = 'block';
            emptyEl.querySelector('p').textContent = "Fehler beim Laden der Endschiessen-Daten: " + err.message;
        }
    }
}

// === OFFIZIELLE SWISS-SHOOTING-RANGLISTEN (LAYOUT 1: STATUS-KARTEN + RUNDEN-HISTORIE) ===
const SSV_SHARE_CODE_RE = /^[A-Za-z0-9_-]{12,32}$/;
const ssvOfficialState = {
    smm: { containerId: 'ssv-official-smm', rows: [], year: null, selectedRound: null },
    sgm: { containerId: 'ssv-official-sgm', rows: [], year: null, selectedRound: null },
    grenzland: { containerId: 'ssv-official-grenzland', rows: [], year: null, selectedRound: null }
};

function normSsvKey(val) {
    return String(val || '').trim().toLowerCase();
}

function fmtSwissInt(val) {
    if (val === null || val === undefined || val === '') return '–';
    const n = Number(val);
    if (!isFinite(n)) return escapeHtml(val);
    const rounded = Math.round(n);
    const sign = rounded < 0 ? '-' : '';
    return sign + String(Math.abs(rounded)).replace(/\B(?=(\d{3})+(?!\d))/g, "'");
}

function safeHttpsUrl(rawUrl) {
    if (!rawUrl) return '';
    try {
        const u = new URL(String(rawUrl));
        return u.protocol === 'https:' ? u.toString() : '';
    } catch (_) {
        return '';
    }
}

function buildSharePdfUrl(shareCode) {
    const code = String(shareCode || '').trim();
    return SSV_SHARE_CODE_RE.test(code) ? `https://rangliste.sportschuetzen-muhen.ch/d/${code}` : '';
}

function dedupeOfficialRows(rows) {
    const map = new Map();
    (Array.isArray(rows) ? rows : []).forEach((r) => {
        const rnd = Number(r.runde);
        const rKey = Number.isFinite(rnd) && rnd >= 1 ? String(rnd) : 'none';
        const kat = normSsvKey(r.kategorie || 'elite');
        const key = `${rKey}::${kat}::${normSsvKey(r.mannschaft)}`;
        if (!map.has(key) || r.wertungstyp === 'kumuliert_gesamt') {
            map.set(key, r);
        }
    });
    return Array.from(map.values());
}

function getAvailableOfficialRounds(rows) {
    return [...new Set(
        (Array.isArray(rows) ? rows : [])
            .map((r) => Number(r.runde))
            .filter((n) => Number.isFinite(n) && n >= 1)
    )].sort((a, b) => a - b);
}

function pickOfficialEntriesForRound(rows, wettbewerb, targetRound) {
    if (!Array.isArray(rows) || rows.length === 0) return [];
    let picked = rows;
    if (Number.isFinite(targetRound) && targetRound >= 1) {
        const exact = rows.filter((r) => Number(r.runde) === targetRound);
        if (exact.length > 0) {
            picked = exact;
        }
    } else {
        const rounds = getAvailableOfficialRounds(rows);
        if (rounds.length > 0) {
            const maxRound = rounds[rounds.length - 1];
            picked = rows.filter((r) => Number(r.runde) === maxRound);
        }
    }

    const byKatTeam = new Map();
    picked.forEach((r) => {
        const kat = normSsvKey(r.kategorie || 'elite');
        const key = `${kat}::${normSsvKey(r.mannschaft)}`;
        if (!byKatTeam.has(key) || r.wertungstyp === 'kumuliert_gesamt') {
            byKatTeam.set(key, r);
        }
    });

    const selected = Array.from(byKatTeam.values());
    const katOrder = { elite: 0, u21: 1, auflage: 2, alle: 3 };
    selected.sort((a, b) => {
        if (wettbewerb === 'sgm') {
            const ka = katOrder[normSsvKey(a.kategorie || 'elite')] ?? 9;
            const kb = katOrder[normSsvKey(b.kategorie || 'elite')] ?? 9;
            if (ka !== kb) return ka - kb;
        }
        return String(a.mannschaft || '').localeCompare(String(b.mannschaft || ''), 'de', { numeric: true });
    });
    return selected;
}

function getOfficialTeamHistory(rows, mannschaft, kategorie) {
    const tKey = normSsvKey(mannschaft);
    const kKey = normSsvKey(kategorie || 'elite');
    return (Array.isArray(rows) ? rows : [])
        .filter((r) => normSsvKey(r.mannschaft) === tKey && normSsvKey(r.kategorie || 'elite') === kKey && Number.isFinite(Number(r.runde)) && Number(r.runde) >= 1)
        .sort((a, b) => Number(a.runde) - Number(b.runde));
}

function buildRankDeltaHtml(curr, prev) {
    const curRank = Number(curr?.rang);
    const prevRank = Number(prev?.rang);
    if (!Number.isFinite(curRank) || curRank < 1 || !Number.isFinite(prevRank) || prevRank < 1) return '';
    const diff = prevRank - curRank;
    if (diff > 0) return `<span class="ssv-rank-delta is-up" title="${diff} Rang besser als in der Vorrunde">▲${diff}</span>`;
    if (diff < 0) return `<span class="ssv-rank-delta is-down" title="${Math.abs(diff)} Rang tiefer als in der Vorrunde">▼${Math.abs(diff)}</span>`;
    return `<span class="ssv-rank-delta is-same" title="Gleicher Rang wie in der Vorrunde">=</span>`;
}

function getRankBadgeClass(rang) {
    const r = Number(rang);
    if (r === 1) return 'ssv-rank-badge ssv-rank-top1';
    if (r === 2) return 'ssv-rank-badge ssv-rank-top2';
    if (r === 3) return 'ssv-rank-badge ssv-rank-top3';
    return 'ssv-rank-badge';
}

function buildOfficialStatusLabel(entries, wettbewerb, year, allRounds) {
    const maxSeasonRounds = wettbewerb === 'smm' ? 7 : 3;
    const nums = entries.map((e) => Number(e.runde)).filter((n) => Number.isFinite(n) && n >= 1);
    const currentRound = nums.length > 0 ? Math.max(...nums) : null;
    const latestRound = Array.isArray(allRounds) && allRounds.length > 0 ? allRounds[allRounds.length - 1] : currentRound;
    if (currentRound === maxSeasonRounds) {
        return `Schlussrangliste nach Runde ${currentRound} (${year})`;
    }
    if (currentRound) {
        const suffix = (latestRound && currentRound < latestRound) ? ' – Archivstand' : '';
        return `Stand nach Runde ${currentRound} (${year})${suffix}`;
    }
    return `Offizieller Stand (${year})`;
}

function buildRoundTablistHtml(wettbewerb, rounds, selectedRound) {
    if (!Array.isArray(rounds) || rounds.length <= 1) return '';
    const ariaLbl = wettbewerb === 'smm'
        ? 'Runde der offiziellen SMM-Rangliste wählen'
        : wettbewerb === 'sgm'
            ? 'Runde der offiziellen SGM-Rangliste wählen'
            : 'Runde der offiziellen Rangliste wählen';
    return `<div class="ssv-round-tablist" role="tablist" aria-label="${escapeHtml(ariaLbl)}">
        ${rounds.map((r) => `<button type="button" role="tab" class="ssv-round-tab" data-ssv-switch-comp="${escapeHtml(wettbewerb)}" data-ssv-switch-round="${r}" aria-selected="${r === selectedRound ? 'true' : 'false'}">R${r}</button>`).join('')}
    </div>`;
}

function renderSourceFooterHtml(entries) {
    const overviewUrl = entries.map((e) => safeHttpsUrl(e.quelle_uebersichts_url)).find(Boolean) || '';
    const stand = entries.map((e) => String(e.stand || '').trim()).find(Boolean) || '';
    return `
        <p class="ssv-source-footer">
            <span>Quelle: Swiss Shooting${stand ? ` · Stand ${escapeHtml(stand)}` : ''}</span>
            ${overviewUrl ? `<a href="${escapeHtml(overviewUrl)}" target="_blank" rel="noopener noreferrer">Offizielle Übersichtsseite ↗</a>` : ''}
        </p>
    `;
}

function buildInlineOfficialBannerHtml(wettbewerb, team, round) {
    const st = ssvOfficialState[wettbewerb];
    if (!st || !Array.isArray(st.rows) || st.rows.length === 0) return '';
    const tKey = normSsvKey(team);
    const rNum = Number(round);
    const matches = st.rows.filter((r) => normSsvKey(r.mannschaft) === tKey && Number(r.runde) === rNum);
    if (matches.length === 0) return '';
    const e = matches.find((r) => normSsvKey(r.kategorie) === 'elite') || matches[0];
    const pdfUrl = buildSharePdfUrl(e.share_code);
    const rangTxt = e.rang ? `${escapeHtml(e.rang)}. Rang` : '–';
    let cls = 'ssv-inline-round-banner';
    let detail = '';

    if (wettbewerb === 'smm') {
        const mr = String(e.extra_meta?.match_result || '').toLowerCase();
        if (mr === 'sieg') cls += ' win';
        else if (mr === 'niederlage') cls += ' loss';
        const mrLbl = mr === 'sieg' ? 'Sieg' : (mr === 'niederlage' ? 'Niederlage' : (mr === 'unentschieden' ? 'Unentschieden' : ''));
        detail = `${fmtSwissInt(e.match_punkte)} MP`;
        if (e.gegner) {
            detail += ` · vs. ${escapeHtml(e.gegner)} (${fmtSwissInt(e.runden_punkte)}:${fmtSwissInt(e.gegner_punkte)}${mrLbl ? `, ${escapeHtml(mrLbl)}` : ''})`;
        }
    } else {
        const q = String(e.qualifikation_flag || '').trim().toUpperCase();
        const qTxt = q === 'F' ? ' · Final' : (q === 'R' ? ' · Reserve' : '');
        detail = `Total ${fmtSwissInt(e.punkte)} Pkt${escapeHtml(qTxt)}`;
    }

    return `<div class="${cls}">
        <span>🏆 <strong>Offiziell R${escapeHtml(round)}:</strong> ${rangTxt} · ${detail}</span>
        ${pdfUrl ? `<a class="ssv-inline-pdf-link" href="${escapeHtml(pdfUrl)}" target="_blank" rel="noopener noreferrer">📄 PDF</a>` : ''}
    </div>`;
}

function buildRankSparklineSvg(wettbewerb, history, currentRound, teamName) {
    const valid = (Array.isArray(history) ? history : [])
        .filter((h) => Number.isFinite(Number(h.rang)) && Number(h.rang) >= 1 && Number.isFinite(Number(h.runde)) && Number(h.runde) >= 1)
        .sort((a, b) => Number(a.runde) - Number(b.runde));
    if (valid.length < 2) return '';

    const isSmm = wettbewerb === 'smm';
    const W = 280;
    const H = 104;
    const padL = isSmm ? 30 : 32;
    const padR = 14;
    const padT = 22;
    const padB = 20;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;

    const ranks = valid.map((h) => Number(h.rang));
    let minRank;
    let maxRank;
    let gridTicks;
    if (isSmm) {
        minRank = 1;
        maxRank = Math.max(8, ...ranks);
        gridTicks = [1, 4, maxRank];
    } else {
        const rawMin = Math.min(...ranks);
        const rawMax = Math.max(...ranks);
        const span = Math.max(4, rawMax - rawMin);
        const pad = Math.ceil(span * 0.15);
        minRank = Math.max(1, rawMin - pad);
        maxRank = rawMax + pad;
        const mid = Math.round((minRank + maxRank) / 2);
        gridTicks = (maxRank - minRank >= 6) ? [minRank, mid, maxRank] : [minRank, maxRank];
    }
    gridTicks = [...new Set(gridTicks)];

    const yForRank = (r) => {
        if (maxRank === minRank) return padT + plotH / 2;
        return padT + ((r - minRank) / (maxRank - minRank)) * plotH;
    };
    const xForIdx = (i) => (valid.length === 1 ? padL + plotW / 2 : padL + (i / (valid.length - 1)) * plotW);

    let bandsHtml = '';
    if (isSmm) {
        const topEnd = yForRank(2.5);
        const botStart = yForRank(6.5);
        const botEnd = yForRank(maxRank) + 3;
        bandsHtml = `<rect x="${padL}" y="${padT - 3}" width="${plotW}" height="${Math.max(0, topEnd - (padT - 3)).toFixed(1)}" fill="rgba(22, 163, 74, 0.08)" rx="2"/>`
            + `<rect x="${padL}" y="${botStart.toFixed(1)}" width="${plotW}" height="${Math.max(0, botEnd - botStart).toFixed(1)}" fill="rgba(220, 38, 38, 0.07)" rx="2"/>`;
    }

    const gridHtml = gridTicks.map((t) => {
        const y = yForRank(t).toFixed(1);
        return `<line x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}" stroke="#e2e8f0" stroke-width="1" stroke-dasharray="2 2"/>`
            + `<text x="${padL - 5}" y="${(Number(y) + 3.2).toFixed(1)}" text-anchor="end" font-size="9.5" fill="#64748b" font-weight="600">${t}.</text>`;
    }).join('');

    const coords = valid.map((h, i) => ({
        h,
        x: xForIdx(i),
        y: yForRank(Number(h.rang))
    }));
    const linePts = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
    const areaPts = `${coords[0].x.toFixed(1)},${(padT + plotH).toFixed(1)} ${linePts} ${coords[coords.length - 1].x.toFixed(1)},${(padT + plotH).toFixed(1)}`;

    const pointsHtml = coords.map((c) => {
        const h = c.h;
        const rNum = Number(h.runde);
        const rankNum = Number(h.rang);
        const isCurrent = rNum === Number(currentRound);
        const mr = String(h.extra_meta?.match_result || '').toLowerCase();
        const dotColor = isSmm
            ? (mr === 'sieg' ? '#16a34a' : (mr === 'niederlage' ? '#dc2626' : '#64748b'))
            : '#0f3c5c';
        const mrLbl = mr === 'sieg' ? ' · Sieg' : (mr === 'niederlage' ? ' · Niederlage' : (mr === 'unentschieden' ? ' · Unentschieden' : ''));
        const tip = isSmm
            ? `Runde ${rNum}: ${rankNum}. Rang${mrLbl}${h.gegner ? ` vs. ${h.gegner}` : ''}`
            : `Runde ${rNum}: ${rankNum}. Rang · ${fmtSwissInt(h.punkte)} Pkt`;
        const lblY = c.y < padT + 14 ? c.y + (isCurrent ? 18 : 15) : c.y - (isCurrent ? 12 : 8.5);
        const xStr = c.x.toFixed(1);
        const yStr = c.y.toFixed(1);

        return `<g class="ssv-chart-point" role="button" tabindex="0" data-ssv-switch-comp="${escapeHtml(wettbewerb)}" data-ssv-switch-round="${rNum}" aria-label="${escapeHtml(tip)}"${isCurrent ? ' aria-current="true"' : ''}>
            <title>${escapeHtml(tip)}</title>
            <circle cx="${xStr}" cy="${yStr}" r="13" fill="transparent"/>
            ${isCurrent ? `<circle cx="${xStr}" cy="${yStr}" r="8" fill="none" stroke="#0f3c5c" stroke-width="1.6"/>` : ''}
            <circle cx="${xStr}" cy="${yStr}" r="${isCurrent ? '5' : '4.2'}" fill="${dotColor}" stroke="#fff" stroke-width="1.5"/>
            <text x="${xStr}" y="${lblY.toFixed(1)}" text-anchor="middle" font-size="9.5" font-weight="${isCurrent ? '800' : '700'}" fill="${isCurrent ? '#0f3c5c' : '#334155'}">${rankNum}.</text>
            <text x="${xStr}" y="99" text-anchor="middle" font-size="9.5" font-weight="${isCurrent ? '800' : '600'}" fill="${isCurrent ? '#0f3c5c' : '#64748b'}">R${rNum}</text>
        </g>`;
    }).join('');

    const firstR = valid[0].runde;
    const lastR = valid[valid.length - 1].runde;
    const heading = isSmm ? `Liga-Rangverlauf (R${firstR}–R${lastR})` : `Rangverlauf (R${firstR}–R${lastR})`;
    const legendHtml = isSmm
        ? `<span class="ssv-rank-chart-legend"><span class="ssv-legend-dot win"></span>Sieg <span class="ssv-legend-dot loss"></span>Niederl.</span>`
        : '';

    return `<div class="ssv-rank-chart">
        <div class="ssv-rank-chart-head"><span>${escapeHtml(heading)}</span>${legendHtml}</div>
        <svg class="ssv-rank-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${escapeHtml(`${heading} ${teamName || ''}`)}">
            ${bandsHtml}
            ${gridHtml}
            <polygon points="${areaPts}" fill="rgba(15, 60, 92, 0.06)"/>
            <polyline points="${linePts}" fill="none" stroke="#0f3c5c" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
            ${pointsHtml}
        </svg>
    </div>`;
}

function buildTeamHistoryDisclosureHtml(wettbewerb, history, currentRound) {
    if (!Array.isArray(history) || history.length <= 1) return '';
    const firstR = history[0].runde;
    const lastR = history[history.length - 1].runde;
    const itemsHtml = history.map((h) => {
        const isCurrent = Number(h.runde) === Number(currentRound);
        const hPdfUrl = buildSharePdfUrl(h.share_code);
        const rangTxt = h.rang ? `${escapeHtml(h.rang)}. Rang` : '–';
        let itemCls = 'ssv-history-item';
        let meta = '';
        if (wettbewerb === 'smm') {
            const mr = String(h.extra_meta?.match_result || '').toLowerCase();
            if (mr === 'sieg') itemCls += ' win';
            else if (mr === 'niederlage') itemCls += ' loss';
            const mrLbl = mr === 'sieg' ? 'Sieg' : (mr === 'niederlage' ? 'Niederlage' : (mr === 'unentschieden' ? 'Unentschieden' : ''));
            meta = `<strong>${rangTxt}</strong> · ${fmtSwissInt(h.match_punkte)} MP · ${fmtSwissInt(h.punkte)} Pkt`;
            if (h.gegner) {
                meta += ` · vs. ${escapeHtml(h.gegner)} (${fmtSwissInt(h.runden_punkte)}:${fmtSwissInt(h.gegner_punkte)}${mrLbl ? `, ${escapeHtml(mrLbl)}` : ''})`;
            }
        } else {
            meta = `<strong>${rangTxt}</strong> · ${fmtSwissInt(h.punkte)} Pkt`;
        }
        if (isCurrent) itemCls += ' is-current';
        return `<li class="${itemCls}">
            <button type="button" class="ssv-history-round-btn" data-ssv-switch-comp="${escapeHtml(wettbewerb)}" data-ssv-switch-round="${escapeHtml(h.runde)}"${isCurrent ? ' aria-current="true"' : ''}>R${escapeHtml(h.runde)}</button>
            <span class="ssv-history-meta">${meta}</span>
            ${hPdfUrl ? `<a class="ssv-history-pdf" href="${escapeHtml(hPdfUrl)}" target="_blank" rel="noopener noreferrer">PDF</a>` : ''}
        </li>`;
    }).join('');

    return `<details class="ssv-table-disclosure">
        <summary>Rundenverlauf (R${escapeHtml(firstR)}–R${escapeHtml(lastR)})</summary>
        <ul class="ssv-history-list">${itemsHtml}</ul>
    </details>`;
}

function renderOfficialSmmCards(container, rawRows, year, selectedRound) {
    const allRounds = getAvailableOfficialRounds(rawRows);
    const entries = pickOfficialEntriesForRound(rawRows, 'smm', selectedRound);
    if (entries.length === 0) {
        container.hidden = true;
        container.innerHTML = '';
        return;
    }

    const statusLabel = buildOfficialStatusLabel(entries, 'smm', year, allRounds);
    const cardsHtml = entries.map((e, idx) => {
        const history = getOfficialTeamHistory(rawRows, e.mannschaft, e.kategorie);
        const hIdx = history.findIndex((h) => Number(h.runde) === Number(e.runde));
        const prevRow = hIdx > 0 ? history[hIdx - 1] : null;
        const deltaHtml = buildRankDeltaHtml(e, prevRow);
        const rangTxt = e.rang ? `${escapeHtml(e.rang)}. Rang${e.ist_geteilter_rang ? ' (get.)' : ''}` : '–';
        const matchResult = String(e.extra_meta?.match_result || '').toLowerCase();
        const duelCls = matchResult === 'sieg'
            ? 'ssv-duel-line ssv-res-win'
            : matchResult === 'niederlage'
                ? 'ssv-duel-line ssv-res-loss'
                : 'ssv-duel-line ssv-res-draw';
        const outcomeLabel = matchResult === 'sieg'
            ? 'Sieg'
            : matchResult === 'niederlage'
                ? 'Niederlage'
                : matchResult === 'unentschieden'
                    ? 'Unentschieden'
                    : '';

        const duelHtml = e.gegner
            ? `<div class="${duelCls}">
                 <strong>Runde ${escapeHtml(e.runde ?? '–')}:</strong> vs. ${escapeHtml(e.gegner)}
                 (${fmtSwissInt(e.runden_punkte)} : ${fmtSwissInt(e.gegner_punkte)})
                 ${outcomeLabel ? `<span class="ssv-duel-outcome">${escapeHtml(outcomeLabel)}</span>` : ''}
               </div>`
            : '';

        const groupTable = Array.isArray(e.extra_meta?.group_table) ? e.extra_meta.group_table : [];
        const tableHtml = groupTable.length > 0
            ? `<details class="ssv-table-disclosure">
                 <summary>8er-Gruppentabelle anzeigen</summary>
                 <div class="ssv-table-scroll" tabindex="0" role="region" aria-label="Ligatabelle ${escapeHtml(e.liga_gruppe || e.mannschaft)}">
                   <table class="ssv-league-table">
                     <thead>
                       <tr>
                         <th scope="col">Rang</th>
                         <th scope="col">Mannschaft</th>
                         <th scope="col" class="num">MP</th>
                         <th scope="col" class="num">Gesamt</th>
                       </tr>
                     </thead>
                     <tbody>
                       ${groupTable.map((g) => `
                         <tr class="${g.is_muhen ? 'is-muhen' : ''}">
                           <td>${escapeHtml(g.rang)}.</td>
                           <td>${escapeHtml(g.team)}</td>
                           <td class="num">${fmtSwissInt(g.match_punkte)}</td>
                           <td class="num">${fmtSwissInt(g.gesamt_punkte)}</td>
                         </tr>
                       `).join('')}
                     </tbody>
                   </table>
                 </div>
               </details>`
            : '';

        const chartHtml = buildRankSparklineSvg('smm', history, e.runde, e.mannschaft);
        const historyHtml = buildTeamHistoryDisclosureHtml('smm', history, e.runde);
        const pdfUrl = buildSharePdfUrl(e.share_code);
        const footerHtml = pdfUrl
            ? `<div class="ssv-card-footer">
                 <a class="ssv-pdf-link" href="${escapeHtml(pdfUrl)}" target="_blank" rel="noopener noreferrer">📄 Offizielle Rangliste R${escapeHtml(e.runde ?? '')} (PDF)</a>
               </div>`
            : '';

        return `
            <article class="ssv-status-card" data-ssv-card="${idx}">
                <header class="ssv-card-header">
                    <div class="ssv-card-title-group">
                        <h4 class="ssv-card-title">${escapeHtml(e.mannschaft)}</h4>
                        <p class="ssv-card-subtitle">${escapeHtml(e.liga_gruppe || 'SMM-G50')}</p>
                    </div>
                    <span class="ssv-rank-group">${deltaHtml}<span class="${getRankBadgeClass(e.rang)}">${rangTxt}</span></span>
                </header>
                <div class="ssv-meta-chips">
                    <span class="ssv-chip">${fmtSwissInt(e.match_punkte)} MP</span>
                    <span class="ssv-chip">${fmtSwissInt(e.punkte)} Pkt</span>
                </div>
                ${duelHtml}
                ${chartHtml}
                ${tableHtml}
                ${historyHtml}
                ${footerHtml}
            </article>
        `;
    }).join('');

    container.innerHTML = `
        <div class="ssv-section-header">
            <h3 class="ssv-section-title">🏆 Offizielle SSV-Klassierung (SMM-G50)</h3>
            <span class="ssv-section-meta">${escapeHtml(statusLabel)}</span>
            ${buildRoundTablistHtml('smm', allRounds, selectedRound)}
        </div>
        <div class="ssv-cards-grid">${cardsHtml}</div>
        ${renderSourceFooterHtml(entries)}
    `;
    container.hidden = false;
}

function renderOfficialSgmCards(container, rawRows, year, selectedRound, wettbewerb = 'sgm') {
    const allRounds = getAvailableOfficialRounds(rawRows);
    const entries = pickOfficialEntriesForRound(rawRows, wettbewerb, selectedRound);
    if (entries.length === 0) {
        container.hidden = true;
        container.innerHTML = '';
        return;
    }

    const sectionTitle = wettbewerb === 'grenzland'
        ? '🏆 Offizielle Rangliste (Grenzlandcup)'
        : '🏆 Offizielle SSV-Klassierung (SGM-G50)';
    const statusLabel = buildOfficialStatusLabel(entries, wettbewerb, year, allRounds);
    const cardsHtml = entries.map((e, idx) => {
        const history = getOfficialTeamHistory(rawRows, e.mannschaft, e.kategorie);
        const hIdx = history.findIndex((h) => Number(h.runde) === Number(e.runde));
        const prevRow = hIdx > 0 ? history[hIdx - 1] : null;
        const deltaHtml = buildRankDeltaHtml(e, prevRow);
        const kat = normSsvKey(e.kategorie || 'elite');
        const katLabel = kat === 'u21' ? 'U21 Junioren' : 'Elite';
        const katChipCls = kat === 'u21' ? 'ssv-chip ssv-chip-kat-u21' : 'ssv-chip';
        const rangTxt = e.rang ? `${escapeHtml(e.rang)}. Rang${e.ist_geteilter_rang ? ' (get.)' : ''}` : '–';
        const qualiFlag = String(e.qualifikation_flag || '').trim().toUpperCase();
        const qualiChip = qualiFlag === 'F'
            ? '<span class="ssv-chip ssv-chip-quali">Final qualifiziert</span>'
            : qualiFlag === 'R'
                ? '<span class="ssv-chip ssv-chip-reserve">Reserve</span>'
                : '';
        const awardChip = e.auszeichnung_flag ? '<span class="ssv-chip" title="Kranz / Auszeichnung">★ Auszeichnung</span>' : '';

        const roundScores = e.extra_meta && typeof e.extra_meta.round_scores === 'object' ? e.extra_meta.round_scores : null;
        const roundKeys = roundScores ? Object.keys(roundScores).sort((a, b) => Number(a) - Number(b)) : [];
        const roundsHtml = roundKeys.length > 0
            ? `<div class="ssv-round-pills">${roundKeys.map((k) => `<span class="ssv-round-pill">R${escapeHtml(k)}: <strong>${fmtSwissInt(roundScores[k])}</strong></span>`).join('')}</div>`
            : '';

        const chartHtml = buildRankSparklineSvg(wettbewerb, history, e.runde, e.mannschaft);
        const historyHtml = buildTeamHistoryDisclosureHtml(wettbewerb, history, e.runde);
        const pdfUrl = buildSharePdfUrl(e.share_code);
        const footerHtml = pdfUrl
            ? `<div class="ssv-card-footer">
                 <a class="ssv-pdf-link" href="${escapeHtml(pdfUrl)}" target="_blank" rel="noopener noreferrer">📄 Offizielle Rangliste R${escapeHtml(e.runde ?? '')} (PDF)</a>
               </div>`
            : '';

        return `
            <article class="ssv-status-card" data-ssv-sgm-card="${idx}">
                <header class="ssv-card-header">
                    <div class="ssv-card-title-group">
                        <h4 class="ssv-card-title">${escapeHtml(e.mannschaft)}</h4>
                        <p class="ssv-card-subtitle">${escapeHtml(e.liga_gruppe || (wettbewerb === 'grenzland' ? 'Grenzlandcup' : 'SGM-G50'))}</p>
                    </div>
                    <span class="ssv-rank-group">${deltaHtml}<span class="${getRankBadgeClass(e.rang)}">${rangTxt}</span></span>
                </header>
                <div class="ssv-meta-chips">
                    ${wettbewerb === 'sgm' ? `<span class="${katChipCls}">${escapeHtml(katLabel)}</span>` : ''}
                    <span class="ssv-chip">${fmtSwissInt(e.punkte)} Pkt</span>
                    ${qualiChip}
                    ${awardChip}
                </div>
                ${roundsHtml}
                ${chartHtml}
                ${historyHtml}
                ${footerHtml}
            </article>
        `;
    }).join('');

    container.innerHTML = `
        <div class="ssv-section-header">
            <h3 class="ssv-section-title">${escapeHtml(sectionTitle)}</h3>
            <span class="ssv-section-meta">${escapeHtml(statusLabel)}</span>
            ${buildRoundTablistHtml(wettbewerb, allRounds, selectedRound)}
        </div>
        <div class="ssv-cards-grid">${cardsHtml}</div>
        ${renderSourceFooterHtml(entries)}
    `;
    container.hidden = false;
}

function renderOfficialSsvSection(wettbewerb) {
    const st = ssvOfficialState[wettbewerb];
    if (!st) return;
    const container = document.getElementById(st.containerId);
    if (!container) return;
    if (wettbewerb === 'smm') {
        renderOfficialSmmCards(container, st.rows, st.year, st.selectedRound);
    } else {
        renderOfficialSgmCards(container, st.rows, st.year, st.selectedRound, wettbewerb);
    }
}

function bindOfficialSsvInteractions(wettbewerb) {
    const st = ssvOfficialState[wettbewerb];
    const container = st ? document.getElementById(st.containerId) : null;
    if (!container || container.dataset.ssvBound === '1') return;
    container.dataset.ssvBound = '1';

    container.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-ssv-switch-comp][data-ssv-switch-round]');
        if (!btn) return;
        const comp = btn.dataset.ssvSwitchComp;
        const nextRound = Number(btn.dataset.ssvSwitchRound);
        if (comp !== wettbewerb || !Number.isFinite(nextRound)) return;
        if (st.selectedRound !== nextRound) {
            st.selectedRound = nextRound;
            renderOfficialSsvSection(wettbewerb);
            const focusTarget = container.querySelector(`.ssv-round-tab[data-ssv-switch-round="${nextRound}"]`);
            if (focusTarget && typeof focusTarget.scrollIntoView === 'function') {
                focusTarget.scrollIntoView({ block: 'nearest', inline: 'nearest' });
            }
        }
    });

    container.addEventListener('keydown', (e) => {
        const pt = e.target.closest('.ssv-chart-point[data-ssv-switch-comp][data-ssv-switch-round]');
        if (pt && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault();
            const nextRound = Number(pt.dataset.ssvSwitchRound);
            if (pt.dataset.ssvSwitchComp === wettbewerb && Number.isFinite(nextRound) && st.selectedRound !== nextRound) {
                st.selectedRound = nextRound;
                renderOfficialSsvSection(wettbewerb);
            }
            return;
        }
        const tab = e.target.closest('.ssv-round-tab[role="tab"]');
        if (!tab) return;
        const tabs = Array.from(container.querySelectorAll('.ssv-round-tab[role="tab"]'));
        const idx = tabs.indexOf(tab);
        if (idx < 0 || tabs.length < 2) return;
        let nextIdx = -1;
        if (e.key === 'ArrowRight') nextIdx = (idx + 1) % tabs.length;
        else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + tabs.length) % tabs.length;
        else if (e.key === 'Home') nextIdx = 0;
        else if (e.key === 'End') nextIdx = tabs.length - 1;
        if (nextIdx < 0) return;
        e.preventDefault();
        const nextRound = Number(tabs[nextIdx].dataset.ssvSwitchRound);
        st.selectedRound = nextRound;
        renderOfficialSsvSection(wettbewerb);
        const focusTarget = container.querySelector(`.ssv-round-tab[data-ssv-switch-round="${nextRound}"]`);
        if (focusTarget) {
            focusTarget.focus();
            if (typeof focusTarget.scrollIntoView === 'function') {
                focusTarget.scrollIntoView({ block: 'nearest', inline: 'nearest' });
            }
        }
    });
}

async function loadOfficialSsvRankings(wettbewerb, yearParam) {
    const st = ssvOfficialState[wettbewerb];
    if (!st) return;
    const container = document.getElementById(st.containerId);
    if (!container) return;

    bindOfficialSsvInteractions(wettbewerb);

    const contestType = wettbewerb === 'smm' ? 'mannschaft' : (wettbewerb === 'grenzland' ? 'grenzland' : 'gruppe');
    const resolvedYear = resolveExplicitContestYear(contestType, yearParam);
    const cacheKey = `res_cache_v2_ssv_${wettbewerb}_${resolvedYear}`;
    const url = `${SUPABASE_REST_URL}/v_public_official_rankings?wettbewerb=eq.${encodeURIComponent(wettbewerb)}&saison_jahr=eq.${encodeURIComponent(resolvedYear)}&order=runde.asc.nullslast,mannschaft.asc`;

    fetchWithSWRCache(
        url,
        cacheKey,
        (data) => {
            const rows = dedupeOfficialRows(data);
            const rounds = getAvailableOfficialRounds(rows);
            const prevYear = st.year;
            st.rows = rows;
            st.year = resolvedYear;
            if (prevYear !== resolvedYear || !rounds.includes(st.selectedRound)) {
                st.selectedRound = rounds.length > 0 ? rounds[rounds.length - 1] : null;
            }
            renderOfficialSsvSection(wettbewerb);
        },
        () => {
            st.rows = [];
            st.year = resolvedYear;
            st.selectedRound = null;
            container.hidden = true;
            container.innerHTML = '';
        }
    );
}

})();
