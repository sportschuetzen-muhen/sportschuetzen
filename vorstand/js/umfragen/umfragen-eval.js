// === SUB-MODUL: UMFRAGEN & ANMELDUNGEN - AUSWERTUNG & GRUPPEN ===

async function selectEventForParticipants(eventId) {
    currentEventId = eventId;
    loadParticipantsIfEventSelected();
}

async function fetchEventParticipants(eventId) {
    if (!eventId) return [];
    if (window._umfragenParticipantsCache && window._umfragenParticipantsCache[eventId]) {
        return window._umfragenParticipantsCache[eventId];
    }
    await ensureMembersLookup();

    // 1. Supabase Abfrage
    const supa = (typeof getPollSupabaseClient === 'function') ? getPollSupabaseClient() : (window.supabaseClient || null);
    if (supa) {
        try {
            const { data, error } = await supa
                .from('poll_responses')
                .select('*')
                .eq('event_id', String(eventId))
                .eq('attending', true);
            if (!error && Array.isArray(data)) {
                const pData = data.map(r => {
                    let liz = String(r.lizenz || '').trim();
                    let m = (membersLookup && (membersLookup[liz] || membersLookup[liz.padStart(6, '0')]));
                    let memberName = m ? `${m.LastName || ''} ${m.FirstName || ''}`.trim() : `Lizenz ${liz}`;
                    return {
                        lizenz: liz,
                        name: memberName,
                        count: parseInt(r.count) || 1,
                        essen: parseInt(r.essen) || 0,
                        vegi: parseInt(r.vegi) || 0,
                        grund: r.grund || '',
                        optionids: r.optionids || '',
                        answers: (r.answers && typeof r.answers === 'object') ? r.answers : {}
                    };
                });
                window._umfragenParticipantsCache = window._umfragenParticipantsCache || {};
                window._umfragenParticipantsCache[eventId] = pData;
                return pData;
            } else if (error) {
                console.error("Supabase fetchEventParticipants Fehler:", error.message);
            }
        } catch (supaErr) {
            console.warn("Supabase fetchEventParticipants fehlgeschlagen:", supaErr);
        }
    }

    return [];
}
window.fetchEventParticipants = fetchEventParticipants;

async function loadParticipantsIfEventSelected() {
    if(!currentEventId) return;
    const listDiv = document.getElementById('umfragen-teilnehmer-list');
    const mailBtn = document.getElementById('btn-umfragen-mail');
    if(!listDiv) return;

    const hasCache = window._umfragenParticipantsCache && window._umfragenParticipantsCache[currentEventId];
    if (!hasCache) {
        listDiv.innerHTML = `<div class="spinner-border spinner-border-sm text-primary"></div> Lade Teilnehmer...`;
        if(mailBtn) mailBtn.disabled = true;
    }
    
    try {
        await ensureMembersLookup();
        let pData = await fetchEventParticipants(currentEventId);
        // pData ist ein Array von {lizenz, name} (GAS liefert Lizenz + Name)
        pData.sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'de-CH'));
        
        eventParticipants = [];

        let sumCount = 0;
        let sumEssen = 0;
        let sumVegi = 0;
        pData.forEach(p => {
            sumCount += parseInt(p.count) || 1;
            sumEssen += parseInt(p.essen) || 0;
            sumVegi += parseInt(p.vegi) || 0;
        });

        // Cross-Referenz Adresse
        let html = '';
        if (pData.length > 0) {
            html += `
            <div class="d-flex flex-wrap gap-3 justify-content-center bg-light p-2 rounded border mb-3 text-center">
                <span class="text-primary fw-bold" style="font-size:0.85rem;"><i class="fas fa-users" aria-hidden="true"></i> Personen: ${sumCount}</span>
                <span class="text-success fw-bold" style="font-size:0.85rem;"><i class="fas fa-utensils" aria-hidden="true"></i> Standard-Essen: ${sumEssen}</span>
                <span class="text-warning-emphasis fw-bold" style="font-size:0.85rem;"><i class="fas fa-leaf text-success" aria-hidden="true"></i> Vegi-Essen: ${sumVegi}</span>
            </div>
            `;
        }

        const currentEv = (umfragenState || []).find(e => String(e.id) === String(currentEventId));
        const qSchema = (currentEv && Array.isArray(currentEv.questions_schema)) ? currentEv.questions_schema : [];

        html += `<div class="table-responsive" tabindex="0" role="region" aria-label="Angemeldete Teilnehmer"><table class="table table-sm table-striped align-middle mb-0 exclude-responsive" style="min-width: 640px;">
            <thead><tr>
                <th scope="col">Lizenz</th>
                <th scope="col">Name</th>
                <th scope="col">Adresse (aus DB)</th>
                <th scope="col">Begl.</th>
                <th scope="col">Essen</th>
                <th scope="col">Vegi</th>
                ${qSchema.map(q => `<th scope="col">${escapeHtml(q.title || 'Frage')}</th>`).join('')}
            </tr></thead>
            <tbody>`;

        if(pData.length === 0) {
            html += `<tr><td colspan="${6 + qSchema.length}" class="text-center text-muted">Niemand hat sich bisher angemeldet.</td></tr></tbody>`;
        } else {
            pData.forEach(p => {
                let liz = String(p.lizenz || '').trim();
                if (liz.length <= 6 && liz.length > 0) liz = liz.padStart(6, '0');
                
                let m = membersLookup[liz] || membersLookup[String(p.lizenz).trim()];
                
                let addrStr = "-";
                let emailStr = "";
                let nameVorname = p.name;

                let vorname = "";
                let nachname = "";
                let jahrgang = "–";
                let strasse = "";
                let plz = "";
                let ort = "";

                if(m) {
                    addrStr = `${m.Street || ''}, ${m.PostCode || ''} ${m.City || ''}`.trim();
                    if(addrStr === ',') addrStr = "-";
                    emailStr = m.PrimaryEmail || m.AdditionalEmail || "";
                    if(m.LastName && m.FirstName) nameVorname = `${m.LastName} ${m.FirstName}`;
                    
                    vorname = m.FirstName || "";
                    nachname = m.LastName || "";
                    jahrgang = m.BirthDate ? m.BirthDate.split('-')[0] : "–";
                    strasse = m.Street || "";
                    plz = m.PostCode || "";
                    ort = m.City || "";
                }

                // Für den E-Mail-Generator hinzufügen
                eventParticipants.push({
                    lizenz: liz,
                    name: nameVorname,
                    email: emailStr,
                    address: addrStr,
                    count: p.count,
                    essen: p.essen,
                    vegi: p.vegi || 0,
                    vorname: vorname,
                    nachname: nachname,
                    jahrgang: jahrgang,
                    strasse: strasse,
                    plz: plz,
                    ort: ort,
                    answers: p.answers || {}
                });

                let extraAnswersHtml = '';
                qSchema.forEach(q => {
                    let ansVal = p.answers ? p.answers[q.id] : undefined;
                    if (ansVal === undefined || ansVal === null || ansVal === '') {
                        extraAnswersHtml += `<td class="text-muted">–</td>`;
                    } else if (Array.isArray(ansVal)) {
                        extraAnswersHtml += `<td><span class="badge bg-light text-dark border">${escapeHtml(ansVal.join(', '))}</span></td>`;
                    } else if (typeof ansVal === 'boolean') {
                        extraAnswersHtml += `<td>${ansVal ? '✅ Ja' : '❌ Nein'}</td>`;
                    } else {
                        extraAnswersHtml += `<td>${escapeHtml(String(ansVal))}</td>`;
                    }
                });

                html += `<tr>
                    <td><small class="text-muted">${escapeHtml(liz)}</small></td>
                    <td><b>${escapeHtml(nameVorname)}</b></td>
                    <td><small>${escapeHtml(addrStr)}</small></td>
                    <td>${p.count > 1 ? '<span class="badge bg-info text-dark">+'+(p.count-1)+'</span>' : '-'}</td>
                    <td>${p.essen > 0 ? '<span class="badge bg-success">'+p.essen+'</span>' : '-'}</td>
                    <td>${p.vegi > 0 ? '<span class="badge bg-warning text-dark">'+p.vegi+'</span>' : '-'}</td>
                    ${extraAnswersHtml}
                </tr>`;
            });

            // Totale im Tabellenfuss (tfoot)
            html += `</tbody>
            <tfoot class="table-light border-top border-dark-subtle fw-bold">
                <tr>
                    <td colspan="3" class="text-end text-muted small">Summe / Totale:</td>
                    <td class="text-center"><span class="badge bg-info text-dark" title="Gesamtzahl Personen">${sumCount} Pers.</span></td>
                    <td class="text-center"><span class="badge bg-success" title="Gesamtzahl Essen">${sumEssen}</span></td>
                    <td class="text-center"><span class="badge bg-warning text-dark" title="Gesamtzahl Vegi">${sumVegi}</span></td>
                    ${qSchema.length > 0 ? `<td colspan="${qSchema.length}"></td>` : ''}
                </tr>
            </tfoot>`;
        }
        
        html += `</table></div>`;
        listDiv.innerHTML = html;

        if(eventParticipants.length > 0) {
            if(mailBtn) mailBtn.disabled = false;
            const icsBtn = document.getElementById('btn-umfragen-ics');
            if(icsBtn) icsBtn.disabled = false;
        }

    } catch(e) {
        listDiv.innerHTML = `<div class="text-danger">Fehler: ${escapeHtml(e.message)}</div>`;
    }
}

function downloadSelectedEventICS() {
    if (!currentEventId) return;
    const ev = (umfragenState || []).find(e => String(e.id) === String(currentEventId));
    if (!ev) {
        if (typeof umfAlert === 'function') umfAlert('Bitte wähle zuerst einen Event aus.', 'Kein Event gewählt', 'warning');
        return;
    }
    const title = ev.title || 'Sportschützen Event';
    const dateVal = ev.datum || ev.datum_iso;
    downloadEventICS(title, dateVal, '19:00', 'Schützenhaus Muhen', 'Vereinsanlass Sportschützen Muhen (Erinnerung 1 Tag & 1 Std. vorher)');
}

function generateMailForParticipants() {
    if(eventParticipants.length === 0) return;

    // Finde alle gültigen E-Mails
    const emails = eventParticipants.map(p => p.email).filter(e => e && e.trim() !== "");
    
    if(emails.length === 0) {
        if (typeof umfAlert === 'function') umfAlert('Keiner der Teilnehmer hat eine hinterlegte E-Mail-Adresse.', 'Keine E-Mail-Adresse', 'warning');
        return;
    }

    const currentEv = (umfragenState || []).find(e => String(e.id) === String(currentEventId));
    const evTitle = currentEv ? (currentEv.title || 'Event') : 'Event';
    const evDatumRaw = currentEv ? (currentEv.datum || currentEv.datum_iso) : '';
    const evDatumText = formatSwissDateWithWeekday(evDatumRaw);

    const calUrl = currentEv ? generateGoogleCalendarUrl(evTitle, evDatumRaw, '19:00', 'Schützenhaus Muhen', 'Sportschützen Muhen Anlass') : '';

    const bcc = emails.join(",");
    const subject = encodeURIComponent(`Infos zum Anlass: ${evTitle} am ${evDatumText}`);
    
    let textBody = `Hallo zusammen,\n\n`;
    textBody += `Hier sind die Informationen zum Anlass "${evTitle}":\n\n`;
    textBody += `📅 Wann: ${evDatumText}\n`;
    textBody += `📍 Wo: Schützenhaus Muhen\n\n`;
    if (calUrl && calUrl !== '#') {
        textBody += `📅 Kalendereintrag (Google Calendar, inkl. 1 Tag & 1 Std. Erinnerung):\n${calUrl}\n\n`;
    }
    textBody += `🔑 HINWEIS ZUM APP-LOGIN:\n`;
    textBody += `1. Beim Öffnen der App werden die Teilnehmer geladen (Anzeige: "Lade Teilnehmer...").\n`;
    textBody += `2. Sobald das Laden abgeschlossen ist, steht im Auswahlfeld "-- Bitte wählen --". Erst dann wähle deinen Namen aus.\n`;
    textBody += `3. Gib deine 6-stellige PIN ein.\n`;
    textBody += `💡 Wichtig: Die PIN ist immer 6-stellig! Wer eine 4- oder 5-stellige Nummer hat, gibt vorher bitte die Null(en) am Anfang ein (z. B. 012345 statt 12345).\n\n`;
    textBody += `Sportliche Grüsse\nSportschützen Muhen`;

    const mailmailto = `mailto:?bcc=${bcc}&subject=${subject}&body=${encodeURIComponent(textBody)}`;
    window.location.href = mailmailto;
}

async function selectEventForGroups(eventId) {
    currentGroupEventId = eventId;
    loadGroupsIfEventSelected();
}

async function loadGroupsIfEventSelected() {
    if(!currentGroupEventId) return;
    const container = document.getElementById('umfragen-gruppen-container');
    const mailBtn = document.getElementById('btn-generate-group-mail');
    if(!container) return;

    const hasCache = window._umfragenParticipantsCache && window._umfragenParticipantsCache[currentGroupEventId];
    if (!hasCache) {
        container.innerHTML = `<div class="spinner-border spinner-border-sm text-primary"></div> Lade Teilnehmer & bilde Gruppen...`;
        mailBtn.disabled = true;
    }

    try {
        await ensureMembersLookup();

        let pData = await fetchEventParticipants(currentGroupEventId);
        
        pData.sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'de-CH'));
        currentGroupParticipants = [];

        pData.forEach(p => {
            let liz = String(p.lizenz || '').trim();
            if (liz.length <= 6 && liz.length > 0) liz = liz.padStart(6, '0');
            
            let m = membersLookup[liz] || membersLookup[String(p.lizenz).trim()];
            
            if(m) {
                // Nur Personen mit vollständigen Daten für die Gruppenanmeldung
                currentGroupParticipants.push({
                    lizenz: liz,
                    vorname: m.FirstName || '',
                    nachname: m.LastName || '',
                    jahrgang: m.BirthDate ? m.BirthDate.split('-')[0] : '–',
                    strasse: m.Street || '',
                    plz: m.PostCode || '',
                    ort: m.City || '',
                    name: `${m.LastName} ${m.FirstName}`
                });
            }
        });

        renderGroups(container, mailBtn);

    } catch(e) {
        container.innerHTML = `<div class="text-danger">Fehler: ${escapeHtml(e.message)}</div>`;
    }
}

function updateGroupCardCounters(container) {
    if (!container) return;
    const cards = container.querySelectorAll('.card');
    cards.forEach((card, idx) => {
        const rowCount = card.querySelectorAll('tbody tr').length;
        const badge = card.querySelector('.badge');
        if (badge) badge.innerText = `${rowCount} / 5`;

        const header = card.querySelector('.card-header');
        const headerSpan = header ? header.querySelector('.fw-bold') : null;
        const isFull = rowCount === 5;
        const isOver = rowCount > 5;

        if (headerSpan) {
            if (isOver) {
                headerSpan.innerText = `Muhen ${idx + 1} (Zu viele!)`;
            } else if (!isFull) {
                headerSpan.innerText = `Muhen ${idx + 1} (Unvollständig)`;
            } else {
                headerSpan.innerText = `Muhen ${idx + 1}`;
            }
        }

        if (header) {
            if (isOver) {
                header.classList.remove('bg-warning', 'bg-primary', 'text-dark', 'text-white');
                header.classList.add('bg-danger', 'text-white');
            } else if (isFull) {
                header.classList.remove('bg-warning', 'bg-danger', 'text-dark', 'text-white');
                header.classList.add('bg-primary', 'text-white');
            } else {
                header.classList.remove('bg-primary', 'bg-danger', 'text-white');
                header.classList.add('bg-warning', 'text-dark');
            }
        }
    });
}

function moveGroupParticipantRow(btn, dir) {
    const row = btn.closest('tr');
    const container = document.getElementById('umfragen-gruppen-container');
    if (!row || !container) return;
    const currentTbody = row.closest('tbody.sortable-group-list');
    if (!currentTbody) return;
    const tbodies = Array.from(container.querySelectorAll('tbody.sortable-group-list'));
    const bodyIdx = tbodies.indexOf(currentTbody);
    let moved = false;

    if (dir < 0) {
        const prev = row.previousElementSibling;
        if (prev) {
            prev.before(row);
            moved = true;
        } else if (bodyIdx > 0) {
            tbodies[bodyIdx - 1].appendChild(row);
            moved = true;
        }
    } else if (dir > 0) {
        const next = row.nextElementSibling;
        if (next) {
            next.after(row);
            moved = true;
        } else if (bodyIdx >= 0 && bodyIdx < tbodies.length - 1) {
            const targetTbody = tbodies[bodyIdx + 1];
            targetTbody.insertBefore(row, targetTbody.firstElementChild);
            moved = true;
        }
    }

    if (moved) {
        updateGroupCardCounters(container);
        btn.focus({ preventScroll: true });
        const statusEl = document.getElementById('umfragen-gruppen-status');
        if (statusEl) {
            const card = row.closest('.card');
            const gLabel = card?.querySelector('.card-header .fw-bold')?.innerText || 'Gruppe';
            const pName = row.querySelector('b')?.innerText || 'Schütze';
            statusEl.textContent = `${pName} nach ${dir < 0 ? 'oben' : 'unten'} verschoben (${gLabel}).`;
        }
    }
}
window.moveGroupParticipantRow = moveGroupParticipantRow;

function renderGroups(container, mailBtn) {
    if (currentGroupParticipants.length === 0) {
        container.innerHTML = `<div class="alert alert-info">Noch keine Anmeldungen für diesen Anlass vorhanden.</div>`;
        return;
    }

    mailBtn.disabled = false;

    // Gruppierung in 5er Blöcke
    const groups = [];
    for (let i = 0; i < currentGroupParticipants.length; i += 5) {
        groups.push(currentGroupParticipants.slice(i, i + 5));
    }

    let html = `<div id="umfragen-gruppen-status" class="visually-hidden" role="status" aria-live="polite"></div>`;
    groups.forEach((group, idx) => {
        const isFull = group.length === 5;
        const groupName = `Muhen ${idx + 1}`;
        
        html += `
            <div class="card mb-3 border-0 shadow-sm">
                <div class="card-header ${isFull ? 'bg-primary text-white' : 'bg-warning text-dark'} py-2 d-flex justify-content-between align-items-center">
                    <span class="fw-bold">${groupName} ${!isFull ? '(Unvollständig)' : ''}</span>
                    <span class="badge bg-light text-dark">${group.length} / 5</span>
                </div>
                <div class="card-body p-0">
                    <div class="table-responsive" tabindex="0" role="region" aria-label="Gruppe ${groupName}">
                    <table class="table table-sm table-hover mb-0 exclude-responsive" style="min-width: 520px;">
                        <colgroup>
                            <col style="width: 22%;">
                            <col style="width: 40%;">
                            <col style="width: 14%;">
                            <col style="width: 24%;">
                        </colgroup>
                        <thead class="table-light small">
                            <tr>
                                <th scope="col">Lizenz</th>
                                <th scope="col">Name</th>
                                <th scope="col">Jahrgang</th>
                                <th scope="col">Ort</th>
                            </tr>
                        </thead>
                        <tbody class="small sortable-group-list">
                            ${group.map(p => `
                                <tr data-lizenz="${escapeHtml(p.lizenz)}">
                                    <td class="text-nowrap"><span class="umf-drag-handle" aria-hidden="true" title="Zum Verschieben ziehen"><i class="fa-solid fa-grip-vertical text-muted"></i></span>${escapeHtml(p.lizenz)}</td>
                                    <td>
                                        <span class="d-inline-flex align-items-center flex-wrap gap-1">
                                            <b>${escapeHtml(p.name)}</b>
                                            <span class="umf-group-move-controls ms-1">
                                                <button type="button" class="btn btn-outline-secondary btn-xs py-0 px-1" aria-label="${escapeHtml(p.name)} nach oben verschieben" onclick="moveGroupParticipantRow(this, -1)">↑</button>
                                                <button type="button" class="btn btn-outline-secondary btn-xs py-0 px-1" aria-label="${escapeHtml(p.name)} nach unten verschieben" onclick="moveGroupParticipantRow(this, 1)">↓</button>
                                            </span>
                                        </span>
                                    </td>
                                    <td>${escapeHtml(p.jahrgang)}</td>
                                    <td>${escapeHtml(p.ort)}</td>
                                </tr>
                            `).join('')}
                        </tbody>
                    </table>
                    </div>
                </div>
            </div>
        `;
    });

    container.innerHTML = html;

    // Drag & Drop für Gruppen initialisieren (dedizierter Griff blockiert kein Touch-Scroll)
    if (typeof Sortable !== 'undefined') {
        const lists = container.querySelectorAll('.sortable-group-list');
        lists.forEach(list => {
            new Sortable(list, {
                group: 'shared',
                animation: 150,
                handle: '.umf-drag-handle',
                onEnd: function () {
                    updateGroupCardCounters(container);
                }
            });
        });
    }
}

async function generateGroupMail() {
    if (currentGroupParticipants.length === 0) return;

    if (!hasWriteAccess || !hasWriteAccess('umfragen')) {
        await umfAlert('Du hast keine Berechtigung zum Mailversand.', 'Keine Berechtigung', 'danger');
        return;
    }

    const event = umfragenState.find(e => e.id === currentGroupEventId);
    const eventTitle = event ? event.title : "Schiessanlass";

    const senderName = window.currentUser || "Vorstand";
    const rolleExtern = localStorage.getItem('portal_rolle_extern') || "";

    // Gruppen aus dem DOM lesen (berücksichtigt Drag & Drop)
    const groups = [];
    const container = document.getElementById('umfragen-gruppen-container');
    if (container) {
        const cards = container.querySelectorAll('.card');
        cards.forEach(card => {
            const rows = card.querySelectorAll('tbody tr');
            if (rows.length > 0) {
                const group = [];
                rows.forEach(row => {
                    const liz = row.dataset.lizenz;
                    const p = currentGroupParticipants.find(x => x.lizenz === liz);
                    if (p) group.push(p);
                });
                groups.push(group);
            }
        });
    } else {
        // Fallback
        for (let i = 0; i < currentGroupParticipants.length; i += 5) {
            groups.push(currentGroupParticipants.slice(i, i + 5));
        }
    }

    // 1. Gruppentabellen generieren
    let groupsTablesHtml = '';
    groups.forEach((group, idx) => {
        const isFull = group.length === 5;
        const tnChar = isFull ? 'G' : 'E';
        
        groupsTablesHtml += `
        <div style="margin-top:25px;">
            ${isFull ? `<h3 style="margin-bottom:8px; color:#0d6efd; font-size:16px;">Muhen ${idx + 1}</h3>` : `<h3 style="margin-bottom:8px; color:#6c757d; font-size:16px;">Einzelschützen</h3>`}

            <table style="width:100%; border-collapse:collapse; font-size:13px;">
                <thead>
                    <tr style="background:#f1f3f5;">
                        <th style="border:1px solid #ddd; padding:6px; text-align:center;">TN</th>
                        <th style="border:1px solid #ddd; padding:6px;">Lizenz</th>
                        <th style="border:1px solid #ddd; padding:6px;">Name Vorname</th>
                        <th style="border:1px solid #ddd; padding:6px; text-align:center;">Jg</th>
                        <th style="border:1px solid #ddd; padding:6px;">Strasse</th>
                        <th style="border:1px solid #ddd; padding:6px;">PLZ Ort</th>
                    </tr>
                </thead>
                <tbody>
        `;

        group.forEach(p => {
            groupsTablesHtml += `
                <tr>
                    <td style="border:1px solid #ddd; padding:6px; text-align:center; font-weight:bold;">${tnChar}</td>
                    <td style="border:1px solid #ddd; padding:6px;">${p.lizenz}</td>
                    <td style="border:1px solid #ddd; padding:6px;">${p.nachname} ${p.vorname}</td>
                    <td style="border:1px solid #ddd; padding:6px; text-align:center;">${p.jahrgang}</td>
                    <td style="border:1px solid #ddd; padding:6px;">${p.strasse}</td>
                    <td style="border:1px solid #ddd; padding:6px;">${p.plz} ${p.ort}</td>
                </tr>
            `;
        });

        // leere Zeilen auffüllen → wichtig für saubere Tabelle
        for (let i = group.length; i < 5; i++) {
            groupsTablesHtml += `
                <tr>
                    <td style="border:1px solid #ddd; padding:6px;">&nbsp;</td>
                    <td style="border:1px solid #ddd; padding:6px;">&nbsp;</td>
                    <td style="border:1px solid #ddd; padding:6px;">&nbsp;</td>
                    <td style="border:1px solid #ddd; padding:6px;">&nbsp;</td>
                    <td style="border:1px solid #ddd; padding:6px;">&nbsp;</td>
                    <td style="border:1px solid #ddd; padding:6px;">&nbsp;</td>
                </tr>
            `;
        }

        groupsTablesHtml += `
                </tbody>
            </table>

            <div style="font-size:12px; margin-top:5px; color:#666;">
                G = Gruppenschütze &nbsp;&nbsp;|&nbsp;&nbsp; E = Einzelschütze
            </div>
        </div>
        `;
    });

    // 2. Vorlage gruppenanmeldung aus Supabase / Cache laden
    let tpl = (window._docTemplatesData || []).find(t => t.code === 'gruppenanmeldung' || t.id === 'gruppenanmeldung');
    if (!tpl) {
        const supa = (typeof getGVSupabaseClient === 'function') ? getGVSupabaseClient() : (window.supabaseClient || null);
        if (supa) {
            const { data } = await supa.from('document_templates').select('*').eq('code', 'gruppenanmeldung').maybeSingle();
            if (data) tpl = data;
        }
    }

    let subject = tpl?.mail_subject || `Gruppenanmeldung Sportschützen Muhen für {anlass}`;
    let bodyContent = tpl?.mail_body || `<p>Guten Tag</p><p>Wir nehmen gerne teil an eurem Anlass <strong>{anlass}</strong>.</p><p style="color:#555;">Ein allfälliger Gruppengewinn ist bitte mittels beiliegendem Einzahlungsschein zu begleichen.</p>{gruppen_tabellen}<p style="margin-top:25px;">Besten Dank für die Organisation und «Guet Schuss»!</p><p>Freundliche Grüsse</p><p>Sportschützen Muhen</p><p>{absender_name}</p>`;

    const senderFull = `${senderName}${rolleExtern ? `<br>${rolleExtern}` : ''}`;
    subject = subject.replace(/\{anlass\}/gi, eventTitle);
    bodyContent = bodyContent
        .replace(/\{anlass\}/gi, eventTitle)
        .replace(/\{gruppen_tabellen\}/gi, groupsTablesHtml)
        .replace(/\{absender_name\}/gi, senderFull);

    const emailHtml = (typeof window.renderClubEmailHtml === 'function')
        ? window.renderClubEmailHtml({
            title: subject,
            subtitle: `Gruppenanmeldung – ${eventTitle}`,
            contentHtml: bodyContent,
            senderInfo: ''
        })
        : `<div style="font-family: Arial, sans-serif; font-size:14px; color:#333; max-width:700px;">${bodyContent}</div>`;

    try {
        const recipient = await umfPrompt('Empfänger-E-Mail-Adresse für die Gruppenanmeldung:', {
            title: 'Gruppenanmeldung versenden',
            defaultValue: 'info@sportschuetzen-muhen.ch',
            placeholder: 'name@verein.ch',
            inputType: 'email',
            confirmText: 'Senden'
        });
        if (!recipient) return;

        if (typeof window.sendMailViaEngine === 'function') {
            const mailRes = await window.sendMailViaEngine({
                to: [recipient.trim()],
                subject: subject,
                html: emailHtml,
                module: 'umfragen'
            });
            if (!mailRes.success) {
                throw new Error(mailRes.error || "E-Mail-Versand fehlgeschlagen");
            }
            await umfAlert('Gruppenanmeldung erfolgreich versendet!', 'Gesendet', 'info');
        } else {
            throw new Error("Mail Engine steht nicht zur Verfügung.");
        }
    } catch (e) {
        await umfAlert('Fehler beim Mailversand: ' + e.message, 'Fehler', 'danger');
    }
}
