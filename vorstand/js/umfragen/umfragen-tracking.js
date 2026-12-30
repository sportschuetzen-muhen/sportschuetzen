// === SUB-MODUL: UMFRAGEN & ANMELDUNGEN - TRACKING & HISTORIE ===

async function loadUmfragenHistorie(force = false) {
    const rsvpBody = document.getElementById('hist-rsvp-body');
    const viewsBody = document.getElementById('hist-views-body');
    if (!rsvpBody || !viewsBody) return;

    const hasLogs = rawResponsesLog.length > 0 && rawViewsLog.length > 0;
    if (force || !hasLogs) {
        rsvpBody.innerHTML = `<tr><td colspan="6" class="text-center text-muted py-3"><div class="spinner-border spinner-border-sm text-primary me-2"></div>Lade Historie...</td></tr>`;
        viewsBody.innerHTML = `<tr><td colspan="4" class="text-center text-muted py-3"><div class="spinner-border spinner-border-sm text-primary me-2"></div>Lade Gelesen-Logs...</td></tr>`;
    }

    try {
        await ensureMembersLookup();

        if (force || !hasLogs) {
            // 1. Hole rohe Logs aus Supabase
            const supa = (typeof getPollSupabaseClient === 'function') ? getPollSupabaseClient() : (window.supabaseClient || null);
            if (supa) {
                try {
                    const [resLog, resViews] = await Promise.all([
                        supa.from('poll_responses_log').select('*').order('zeitstempel', { ascending: false }).limit(200),
                        supa.from('poll_views').select('*').order('zeitpunkt', { ascending: false }).limit(200)
                    ]);
                    if (!resLog.error && !resViews.error) {
                        rawResponsesLog = (resLog.data || []).map(l => ({
                            eventid: l.event_id,
                            lizenz: l.lizenz,
                            attending: l.action !== 'reset_to_open',
                            count: l.count,
                            essen: l.essen,
                            vegi: l.vegi,
                            grund: l.grund,
                            timestamp: l.zeitstempel
                        }));
                        rawViewsLog = (resViews.data || []).map(v => ({
                            eventid: v.event_id,
                            lizenz: v.lizenz,
                            zeitpunkt: v.zeitpunkt,
                            info: v.info
                        }));
                    } else {
                        console.error("Supabase Tracking-Log Abfragefehler:", resLog.error || resViews.error);
                    }
                } catch (supaErr) {
                    console.warn("Supabase Tracking-Log Abfrage fehlgeschlagen:", supaErr);
                }
            } else {
                console.error("Supabase-Client nicht verfügbar für Tracking-Logs");
            }

            // Sortieren nach Timestamp absteigend
            const parseTime = (t) => t ? new Date(t).getTime() : 0;
            rawResponsesLog.sort((a, b) => parseTime(b.timestamp) - parseTime(a.timestamp));
            rawViewsLog.sort((a, b) => parseTime(b.zeitpunkt || b.timestamp) - parseTime(a.zeitpunkt || a.timestamp));
        }

        // 2. Event-Filter befüllen
        const filterSelect = document.getElementById('hist-event-filter');
        if (filterSelect) {
            // Hole eindeutige Events aus Events in State ODER Logs
            const eventsMap = {};
            (umfragenState || []).forEach(e => {
                if (e.id) eventsMap[e.id] = e.title;
            });
            rawResponsesLog.forEach(log => {
                const evId = getEventIdFromLog(log);
                if (evId && !eventsMap[evId]) {
                    eventsMap[evId] = `Unbekanntes Event (${evId})`;
                }
            });

            // Aktuell ausgewählten Wert beibehalten
            const curVal = filterSelect.value;
            filterSelect.innerHTML = '<option value="">-- Alle Events --</option>' +
                Object.entries(eventsMap).map(([id, title]) => `<option value="${escapeHtml(id)}">${escapeHtml(title)}</option>`).join('');
            filterSelect.value = curVal;
        }

        filterHistorieData();

    } catch (e) {
        rsvpBody.innerHTML = `<tr><td colspan="6" class="text-center text-danger py-3">Fehler: ${escapeHtml(e.message)}</td></tr>`;
        viewsBody.innerHTML = `<tr><td colspan="4" class="text-center text-danger py-3">Fehler: ${escapeHtml(e.message)}</td></tr>`;
    }
}

let _histRsvpSortCol = 'timestamp';
let _histRsvpSortAsc = false;
let _histViewsSortCol = 'timestamp';
let _histViewsSortAsc = false;

function parseTimestampDate(ts) {
    if (!ts) return null;
    if (ts instanceof Date) return ts;

    // 1. Falls Schweizer Format mit Punkten (DD.MM.YYYY) vorliegt, manuell parsen,
    // um US-Fehlinterpretationen durch "new Date()" (z.B. 12.08. als 8. Dezember) zu verhindern.
    if (typeof ts === 'string' && ts.includes('.')) {
        const parts = ts.trim().split(/[\s,T]+/);
        const dateParts = parts[0].split('.');
        if (dateParts.length === 3) {
            const day = parseInt(dateParts[0], 10);
            const month = parseInt(dateParts[1], 10) - 1;
            const year = parseInt(dateParts[2], 10);
            let hours = 0, minutes = 0, seconds = 0;
            if (parts[1]) {
                const timeParts = parts[1].split(':');
                hours = parseInt(timeParts[0], 10) || 0;
                minutes = parseInt(timeParts[1], 10) || 0;
                seconds = parseInt(timeParts[2], 10) || 0;
            }
            const d = new Date(year, month, day, hours, minutes, seconds);
            if (!isNaN(d.getTime())) return d;
        }
    }

    // 2. Fallback auf Standard-Parser für ISO-Strings etc.
    let d = new Date(ts);
    if (!isNaN(d.getTime())) return d;

    return null;
}

function updateHistorieSortAria(tabType) {
    const tableId = tabType === 'rsvp' ? 'umfragen-hist-rsvp-table' : 'umfragen-hist-views-table';
    const activeCol = tabType === 'rsvp' ? _histRsvpSortCol : _histViewsSortCol;
    const isAsc = tabType === 'rsvp' ? _histRsvpSortAsc : _histViewsSortAsc;
    const tableEl = document.getElementById(tableId);
    if (!tableEl) return;
    tableEl.querySelectorAll('thead th').forEach((th) => th.removeAttribute('aria-sort'));
    const activeBtn = tableEl.querySelector(`thead button[data-sort-col="${activeCol}"]`);
    const activeTh = activeBtn ? activeBtn.closest('th') : null;
    if (activeTh) activeTh.setAttribute('aria-sort', isAsc ? 'ascending' : 'descending');
}

function sortHistorieTable(tabType, colKey) {
    if (tabType === 'rsvp') {
        if (_histRsvpSortCol === colKey) _histRsvpSortAsc = !_histRsvpSortAsc;
        else { _histRsvpSortCol = colKey; _histRsvpSortAsc = true; }
    } else {
        if (_histViewsSortCol === colKey) _histViewsSortAsc = !_histViewsSortAsc;
        else { _histViewsSortCol = colKey; _histViewsSortAsc = true; }
    }
    updateHistorieSortAria(tabType);
    filterHistorieData();
}

function filterHistorieData() {
    updateHistorieSortAria('rsvp');
    updateHistorieSortAria('views');
    const rsvpBody = document.getElementById('hist-rsvp-body');
    const viewsBody = document.getElementById('hist-views-body');
    if (!rsvpBody || !viewsBody) return;

    const eventFilter = document.getElementById('hist-event-filter')?.value || '';
    const searchFilter = (document.getElementById('hist-search-input')?.value || '').toLowerCase().trim();

    // Mapping für Namenauflösung
    const eventsMap = {};
    (umfragenState || []).forEach(e => {
        if (e.id) eventsMap[e.id] = e.title;
    });

    const formatTimestamp = (ts) => {
        const d = parseTimestampDate(ts);
        if (!d) return ts ? escapeHtml(String(ts)) : '-';
        return d.toLocaleString('de-CH', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
    };

    // 1. Responses Log filtern & sortieren
    let filteredResponses = rawResponsesLog.filter(log => {
        const evId = getEventIdFromLog(log);
        const matchesEvent = !eventFilter || String(evId) === eventFilter;

        let name = "Lizenz " + log.lizenz;
        let liz = String(log.lizenz || '').trim();
        if (liz.length <= 6 && liz.length > 0) liz = liz.padStart(6, '0');
        const m = membersLookup[liz] || membersLookup[String(log.lizenz).trim()];
        if (m) name = `${m.LastName} ${m.FirstName}`;

        const matchesSearch = !searchFilter ||
            name.toLowerCase().includes(searchFilter) ||
            String(log.lizenz).includes(searchFilter);

        return matchesEvent && matchesSearch;
    });

    // Sortierung anwenden
    filteredResponses.sort((a, b) => {
        let valA, valB;
        if (_histRsvpSortCol === 'timestamp') {
            const dA = parseTimestampDate(a.timestamp);
            const dB = parseTimestampDate(b.timestamp);
            valA = dA ? dA.getTime() : 0;
            valB = dB ? dB.getTime() : 0;
        } else if (_histRsvpSortCol === 'name') {
            const getMemberName = (l) => {
                let liz = String(l.lizenz || '').trim();
                if (liz.length <= 6 && liz.length > 0) liz = liz.padStart(6, '0');
                const m = membersLookup[liz] || membersLookup[String(l.lizenz).trim()];
                return m ? `${m.LastName} ${m.FirstName}` : String(l.lizenz);
            };
            valA = getMemberName(a).toLowerCase();
            valB = getMemberName(b).toLowerCase();
        } else if (_histRsvpSortCol === 'event') {
            valA = (eventsMap[getEventIdFromLog(a)] || '').toLowerCase();
            valB = (eventsMap[getEventIdFromLog(b)] || '').toLowerCase();
        } else if (_histRsvpSortCol === 'status') {
            valA = isTrue(a.teilnahme !== undefined ? a.teilnahme : a.attending) ? 1 : 0;
            valB = isTrue(b.teilnahme !== undefined ? b.teilnahme : b.attending) ? 1 : 0;
        } else if (_histRsvpSortCol === 'count') {
            valA = parseInt(a.anzahl_teilnehmer !== undefined ? a.anzahl_teilnehmer : a.count) || 1;
            valB = parseInt(b.anzahl_teilnehmer !== undefined ? b.anzahl_teilnehmer : b.count) || 1;
        } else if (_histRsvpSortCol === 'essen') {
            valA = parseInt(a.anzahl_essen !== undefined ? a.anzahl_essen : a.essen) || 0;
            valB = parseInt(b.anzahl_essen !== undefined ? b.anzahl_essen : b.essen) || 0;
        }
        if (valA < valB) return _histRsvpSortAsc ? -1 : 1;
        if (valA > valB) return _histRsvpSortAsc ? 1 : -1;
        return 0;
    });

    if (filteredResponses.length === 0) {
        rsvpBody.innerHTML = `<tr><td colspan="6" class="text-center text-muted py-3">Keine Einträge für die Auswahl gefunden.</td></tr>`;
    } else {
        rsvpBody.innerHTML = filteredResponses.map(log => {
            let name = "Lizenz " + log.lizenz;
            let liz = String(log.lizenz || '').trim();
            if (liz.length <= 6 && liz.length > 0) liz = liz.padStart(6, '0');
            const m = membersLookup[liz] || membersLookup[String(log.lizenz).trim()];
            if (m) name = `<b>${m.LastName} ${m.FirstName}</b>`;

            const evId = getEventIdFromLog(log);
            const evTitle = eventsMap[evId] || `Event ${evId}`;
            const attending = isTrue(log.teilnahme !== undefined ? log.teilnahme : log.attending);
            const grundText = (log.grund || log.reason || '').trim();
            let statusBadge = attending
                ? `<span class="badge bg-success-subtle text-success border border-success-subtle px-2 py-1"><i class="fa-solid fa-check me-1"></i>Angemeldet</span>`
                : `<span class="badge bg-danger-subtle text-danger border border-danger-subtle px-2 py-1"><i class="fa-solid fa-xmark me-1"></i>Abgemeldet</span>`;

            if (!attending && grundText) {
                statusBadge += `<br><small class="text-danger-emphasis fst-italic mt-1 d-block">💬 ${escapeHtml(grundText)}</small>`;
            }

            const countVal = log.anzahl_teilnehmer !== undefined ? log.anzahl_teilnehmer : log.count;
            const essenVal = log.anzahl_essen !== undefined ? log.anzahl_essen : log.essen;
            const vegiVal = log.anzahl_vegi !== undefined ? log.anzahl_vegi : (log.vegi || 0);

            let essenStr = '-';
            if (parseInt(essenVal) > 0) {
                essenStr = `<span class="badge bg-warning text-dark" title="Standard">${parseInt(essenVal)}</span>`;
                if (parseInt(vegiVal) > 0) {
                    essenStr += ` <span class="badge bg-success-subtle text-success border border-success-subtle" title="Vegetarisch">Vegi: ${parseInt(vegiVal)}</span>`;
                }
            }

            return `<tr>
                <td class="text-muted small">${formatTimestamp(log.timestamp)}</td>
                <td>${name} <small class="text-muted">(${escapeHtml(log.lizenz)})</small></td>
                <td>${escapeHtml(evTitle)}</td>
                <td class="text-center">${statusBadge}</td>
                <td class="text-center">${parseInt(countVal) > 1 ? `<span class="badge bg-info text-dark">+${parseInt(countVal)-1}</span>` : '-'}</td>
                <td class="text-center">${essenStr}</td>
            </tr>`;
        }).join('');
    }

    // 2. Views Log rendern
    const filteredViews = rawViewsLog.filter(view => {
        const evId = getEventIdFromLog(view);
        const matchesEvent = !eventFilter || String(evId) === eventFilter;

        let name = "Lizenz " + view.lizenz;
        let liz = String(view.lizenz || '').trim();
        if (liz.length <= 6 && liz.length > 0) liz = liz.padStart(6, '0');
        const m = membersLookup[liz] || membersLookup[String(view.lizenz).trim()];
        if (m) name = `${m.LastName} ${m.FirstName}`;

        const matchesSearch = !searchFilter ||
            name.toLowerCase().includes(searchFilter) ||
            String(view.lizenz).includes(searchFilter);

        return matchesEvent && matchesSearch;
    });

    // Sortierung anwenden
    filteredViews.sort((a, b) => {
        let valA, valB;
        if (_histViewsSortCol === 'timestamp') {
            const dA = parseTimestampDate(a.zeitpunkt || a.timestamp);
            const dB = parseTimestampDate(b.zeitpunkt || b.timestamp);
            valA = dA ? dA.getTime() : 0;
            valB = dB ? dB.getTime() : 0;
        } else if (_histViewsSortCol === 'name') {
            const getMemberName = (l) => {
                let liz = String(l.lizenz || '').trim();
                if (liz.length <= 6 && liz.length > 0) liz = liz.padStart(6, '0');
                const m = membersLookup[liz] || membersLookup[String(l.lizenz).trim()];
                return m ? `${m.LastName} ${m.FirstName}` : String(l.lizenz);
            };
            valA = getMemberName(a).toLowerCase();
            valB = getMemberName(b).toLowerCase();
        } else if (_histViewsSortCol === 'event') {
            const getEventTitle = (l) => {
                const evId = getEventIdFromLog(l);
                if (evId === 'APP_OPEN') return 'portal geöffnet';
                return (eventsMap[evId] || '').toLowerCase();
            };
            valA = getEventTitle(a);
            valB = getEventTitle(b);
        } else if (_histViewsSortCol === 'info') {
            valA = String(a.info || 'Gesehen').toLowerCase();
            valB = String(b.info || 'Gesehen').toLowerCase();
        }
        if (valA < valB) return _histViewsSortAsc ? -1 : 1;
        if (valA > valB) return _histViewsSortAsc ? 1 : -1;
        return 0;
    });

    if (filteredViews.length === 0) {
        viewsBody.innerHTML = `<tr><td colspan="4" class="text-center text-muted py-3">Keine Einträge für die Auswahl gefunden.</td></tr>`;
    } else {
        viewsBody.innerHTML = filteredViews.map(view => {
            let name = "Lizenz " + view.lizenz;
            let liz = String(view.lizenz || '').trim();
            if (liz.length <= 6 && liz.length > 0) liz = liz.padStart(6, '0');
            const m = membersLookup[liz] || membersLookup[String(view.lizenz).trim()];
            if (m) name = `<b>${m.LastName} ${m.FirstName}</b>`;

            const evId = getEventIdFromLog(view);
            let evTitle = eventsMap[evId] || `Event ${evId}`;
            if (evId === 'APP_OPEN') evTitle = `📱 Portal geöffnet`;

            return `<tr>
                <td class="text-muted small">${formatTimestamp(view.zeitpunkt || view.timestamp)}</td>
                <td>${name} <small class="text-muted">(${escapeHtml(view.lizenz)})</small></td>
                <td>${escapeHtml(evTitle)}</td>
                <td><span class="text-secondary small">${escapeHtml(view.info || 'Gesehen')}</span></td>
            </tr>`;
        }).join('');
    }
}

async function loadUmfragenPersonenkreise(force = false) {
    const listAktiv = document.getElementById('list-pk-aktiv');
    const listPassiv = document.getElementById('list-pk-passiv');
    const listEhren = document.getElementById('list-pk-ehren');
    const listAlle = document.getElementById('list-pk-alle');
    if (!listAktiv || !listPassiv || !listAlle) return;

    const hasMembers = rawUmfragenMembers.length > 0;
    if (force || !hasMembers) {
        const loadingHtml = `<li class="list-group-item text-center text-muted py-3"><div class="spinner-border spinner-border-sm text-primary me-2"></div>Lade...</li>`;
        listAktiv.innerHTML = loadingHtml;
        listPassiv.innerHTML = loadingHtml;
        if (listEhren) listEhren.innerHTML = loadingHtml;
        listAlle.innerHTML = loadingHtml;
    }

    try {
        if (force || !hasMembers) {
            let data = [];
            if (!window._mglData || window._mglData.length === 0) {
                if (typeof window.ensureMitgliederLoaded === 'function') {
                    await window.ensureMitgliederLoaded();
                }
            }
            if (window._mglData && window._mglData.length > 0) {
                console.log("⚡ loadUmfragenPersonenkreise: Verwende einheitliche Mitglieder-Segmente aus Supabase...");
                data = window._mglData.filter(m => {
                    if (m._isClubMember !== undefined) return Boolean(m._isClubMember);
                    return typeof window.mglClassifyMember === 'function' ? window.mglClassifyMember(m).isClubMember : true;
                }).map(m => {
                    const cls = typeof window.mglClassifyMember === 'function' ? window.mglClassifyMember(m) : null;
                    const seg = m._segment || (cls ? cls.segment : 'passiv');
                    const isEhren = Boolean(m._istEhren || (cls && cls.isHon));
                    const isAktivOhneLizenz = Boolean(m._istAktivOhneLizenz || (cls && cls.isAktivOhneLizenz));
                    return {
                        name: `${m.LastName || ''} ${m.FirstName || ''}`.trim() || m.PrimaryEmail || 'Unbekannt',
                        mail: String(m.PrimaryEmail || m.AdditionalEmail || '').trim(),
                        lizenz: String(m.AddressNumber ? String(m.AddressNumber).padStart(6, '0') : (m.PersonNumber || '')).trim(),
                        segment: seg,
                        isHonorary: isEhren,
                        isAktivOhneLizenz,
                        gruppe: seg === 'aktiv_lizenz' ? 'aktiv' : (seg === 'ehren_ohne_lizenz' ? 'ehren' : 'passiv')
                    };
                });
            }

            rawUmfragenMembers = Array.isArray(data) ? data : [];
        }
        filterPersonenkreise();

    } catch (e) {
        const errHtml = `<li class="list-group-item text-center text-danger py-3">Fehler: ${escapeHtml(e.message)}</li>`;
        listAktiv.innerHTML = errHtml;
        listPassiv.innerHTML = errHtml;
        if (listEhren) listEhren.innerHTML = errHtml;
        listAlle.innerHTML = errHtml;
    }
}

function filterPersonenkreise() {
    const listAktiv = document.getElementById('list-pk-aktiv');
    const listPassiv = document.getElementById('list-pk-passiv');
    const listEhren = document.getElementById('list-pk-ehren');
    const listAlle = document.getElementById('list-pk-alle');
    if (!listAktiv || !listPassiv || !listAlle) return;

    const search = (document.getElementById('personenkreise-search')?.value || '').toLowerCase().trim();

    const filtered = rawUmfragenMembers.filter(m => {
        if (!search) return true;
        return String(m.name || '').toLowerCase().includes(search) ||
               String(m.lizenz || '').includes(search) ||
               String(m.mail || '').toLowerCase().includes(search);
    }).sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'de-CH'));

    const buildItem = (m) => {
        const mailStr = m.mail ? `<div class="text-muted small mt-1"><i class="fa-regular fa-envelope me-1"></i>${escapeHtml(m.mail)}</div>` : '';
        const aolBadge = m.isAktivOhneLizenz ? ' <span class="badge bg-light text-secondary border ms-1" style="font-size:0.65rem;">Aktiv o. Liz.</span>' : '';
        const ehrenBadge = m.isHonorary && m.segment === 'ehren_ohne_lizenz' ? ' <span class="badge bg-warning-subtle text-warning-emphasis border border-warning-subtle ms-1" style="font-size:0.65rem;">o. Liz.</span>' : '';
        return `
            <li class="list-group-item py-2 px-3 hover-item">
                <div class="d-flex justify-content-between align-items-start">
                    <div>
                        <div class="fw-bold text-dark">${escapeHtml(m.name)}${aolBadge}${ehrenBadge}</div>
                        ${mailStr}
                    </div>
                    <span class="badge bg-light text-dark border small text-muted font-monospace">${escapeHtml(m.lizenz || '–')}</span>
                </div>
            </li>
        `;
    };

    const aktivMembers = filtered.filter(m => m.segment === 'aktiv_lizenz');
    const passivMembers = filtered.filter(m => m.segment === 'passiv');
    const ehrenMembers = filtered.filter(m => Boolean(m.isHonorary));
    const alleMembers = filtered;

    // Counts aktualisieren
    document.getElementById('count-pk-aktiv').innerText = aktivMembers.length;
    document.getElementById('count-pk-passiv').innerText = passivMembers.length;
    const ehrenCountEl = document.getElementById('count-pk-ehren');
    if (ehrenCountEl) ehrenCountEl.innerText = ehrenMembers.length;
    document.getElementById('count-pk-alle').innerText = alleMembers.length;

    // Listen aktualisieren
    if (aktivMembers.length === 0) {
        listAktiv.innerHTML = `<li class="list-group-item text-center text-muted py-3">Keine aktiven Mitglieder</li>`;
    } else {
        listAktiv.innerHTML = aktivMembers.map(buildItem).join('');
    }

    if (passivMembers.length === 0) {
        listPassiv.innerHTML = `<li class="list-group-item text-center text-muted py-3">Keine passiven Mitglieder</li>`;
    } else {
        listPassiv.innerHTML = passivMembers.map(buildItem).join('');
    }

    if (listEhren) {
        if (ehrenMembers.length === 0) {
            listEhren.innerHTML = `<li class="list-group-item text-center text-muted py-3">Keine Ehrenmitglieder</li>`;
        } else {
            listEhren.innerHTML = ehrenMembers.map(buildItem).join('');
        }
    }

    if (alleMembers.length === 0) {
        listAlle.innerHTML = `<li class="list-group-item text-center text-muted py-3">Keine Mitglieder gefunden</li>`;
    } else {
        listAlle.innerHTML = alleMembers.map(buildItem).join('');
    }
}
