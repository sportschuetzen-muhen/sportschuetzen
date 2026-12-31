// =========================================================
//  MODULE: INVENTAR - JOURNAL
//  - Transaktionen, Offene Ausleihen, Finanzen/Pfand, Protokoll
// =========================================================

// =========================================================
//  JOURNAL TABELLEN
// =========================================================
function renderJournalTables() {
    if (!inventarState) return;
    renderOffeneAusleihen();
    renderTransaktionenTable();
    renderProtokollTable();
}

// ── Offene Ausleihen ──
function sortAusleihen(col) {
    ausleihenSortDir = ausleihenSortCol === col
        ? (ausleihenSortDir === 'asc' ? 'desc' : 'asc') : 'asc';
    ausleihenSortCol = col;
    renderOffeneAusleihen();
}

function renderOffeneAusleihen() {
    const journalSection = document.getElementById('inv-section-journal');
    if (!journalSection) return;

    const keyMap = {
        "gewehre":"gewehr","schluessel":"schluessel",
        "kleidung":"kleidung","schiessbekleidung":"schiessbekleidung"
    };

    let allRows = [];
    Object.keys(keyMap).forEach(key => {
        (inventarState[key] || []).forEach(item => {
            const besitzer = item.Aktueller_Besitzer_ID;
            if (!besitzer || besitzer.toString()==="0" || besitzer.toString()==="") return;
            if ((item.Status || '').toLowerCase() === 'verkauft') return;

            const mitglied  = getInventarNameFromId(besitzer);
            const itemLabel = getItemLabel(keyMap[key], item);
            const pfand     = (inventarState.pfand || []).find(p =>
                String(p.Mitglied_ID || '') === String(besitzer) &&
                String(p.Inventar_ID || '') === String(item.ID) &&
                (p.Status || '').toLowerCase() === 'offen');
            const pfandNum  = pfand ? parseFloat(pfand.Betrag || 0) : 0;
            const pfandStr  = pfand ? UIFormatKit.money(pfandNum) : '-';

            const trans = [...(inventarState.transaktionen || [])]
                .sort((a, b) => new Date(b.Zeitstempel || 0).getTime() - new Date(a.Zeitstempel || 0).getTime())
                .find(t => {
                    const ak = (t.Aktion || '').toUpperCase();
                    if (ak !== 'AUSGABE' && ak !== 'CHECKOUT') return false;
                    if (String(t.Aktueller_Besitzer_ID || '') !== String(besitzer)) return false;
                    if (String(t.Inventar_ID || '') === String(item.ID)) return true;
                    const numT = parseInt(t.Inventar_ID, 10);
                    const numI = parseInt(item.ID.toString().replace(/\D/g, ''), 10);
                    return !isNaN(numT) && !isNaN(numI) && numT === numI &&
                           (t.Kategorie || '').toLowerCase() === keyMap[key];
                });
            const seit     = trans?.Zeitstempel ? formatCH(trans.Zeitstempel) : '-';
            const seitDate = trans?.Zeitstempel ? new Date(trans.Zeitstempel) : new Date(0);
            allRows.push({ mitglied, kategorie:keyMap[key], itemLabel, seit, seitDate, pfandNum, pfandStr, besitzer, katKey: keyMap[key], itemId: item.ID });
        });
    });

    if (!journalSection.querySelector('.offene-ausleihen-card')) {
        const cardHtml = `
            <div class="card border-0 shadow-sm p-3 p-md-4 mb-4 offene-ausleihen-card">
                <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
                    <div>
                        <h4 class="fw-bold mb-0 text-slate-800 d-inline-flex align-items-center">
                            <span class="me-2" aria-hidden="true">📋</span> Offene Ausleihen
                        </h4>
                        <div class="small text-muted" id="journal-ausleihen-stats" role="status" aria-live="polite"></div>
                    </div>
                    <div class="d-flex flex-wrap align-items-center gap-2">
                        <div class="input-group input-group-sm inv-journal-search" style="max-width: 250px;">
                            <span class="input-group-text bg-white border-end-0 text-muted"><i class="fas fa-search" aria-hidden="true"></i></span>
                            <input type="text" id="inv-search-ausleihen" class="form-control border-start-0" placeholder="Ausleihen durchsuchen..." aria-label="Offene Ausleihen durchsuchen" enterkeyhint="search" oninput="window.portalRunDebounced ? portalRunDebounced('inv-ausleihen-search', renderOffeneAusleihen, 140, true, this.value) : renderOffeneAusleihen()">
                        </div>
                        <div id="tk-toggle-ausleihen"></div>
                    </div>
                </div>
                <div class="table-responsive rounded-3 border" tabindex="0" role="region" aria-label="Offene Ausleihen">
                    <table class="table table-hover table-sm align-middle mb-0 exclude-responsive" id="table-offene-ausleihen"></table>
                </div>
            </div>`;
        journalSection.insertAdjacentHTML('afterbegin', cardHtml);
    }

    const searchInput = document.getElementById('inv-search-ausleihen');
    const search = (searchInput?.value || '').toLowerCase().trim();
    let rows = [...allRows];
    if (search) {
        rows = rows.filter(r =>
            r.mitglied.toLowerCase().includes(search) ||
            r.kategorie.toLowerCase().includes(search) ||
            r.itemLabel.toLowerCase().includes(search) ||
            r.seit.toLowerCase().includes(search) ||
            r.pfandStr.toLowerCase().includes(search)
        );
    }

    rows.sort((a, b) => {
        let res = 0;
        if (ausleihenSortCol === 'mitglied') {
            res = a.mitglied.localeCompare(b.mitglied, 'de-CH', { sensitivity: 'base' });
        } else if (ausleihenSortCol === 'kat') {
            res = a.kategorie.localeCompare(b.kategorie, 'de-CH');
        } else if (ausleihenSortCol === 'gegen') {
            res = a.itemLabel.localeCompare(b.itemLabel, 'de-CH', { numeric: true });
        } else if (ausleihenSortCol === 'pfand') {
            res = a.pfandNum - b.pfandNum;
        } else {
            res = a.seitDate - b.seitDate;
        }
        return ausleihenSortDir === 'asc' ? res : -res;
    });

    const statsEl = document.getElementById('journal-ausleihen-stats');
    if (statsEl) {
        statsEl.innerHTML = search
            ? `<span class="text-primary fw-bold">Zeige ${rows.length}</span> von ${allRows.length} Ausleihen`
            : `${rows.length} Gegenstände aktuell ausgeliehen`;
    }

    const tableEl = document.getElementById('table-offene-ausleihen');
    if (!tableEl) return;

    const sh = (l, c, id) => sortHeader(l, c, ausleihenSortCol, ausleihenSortDir, 'sortAusleihen', id);
    let tableHtml = `<thead class="table-light border-bottom"><tr>
        ${sh('Mitglied', 'mitglied', 'col_mitglied')}
        ${sh('Kategorie', 'kat', 'col_kategorie')}
        ${sh('Gegenstand', 'gegen', 'col_gegenstand')}
        ${sh('Seit', 'seit', 'col_seit')}
        ${sh('Pfand', 'pfand', 'col_pfand')}
        <th class="text-center" data-col-id="col_aktionen" data-col-toggle="false">Aktion</th>
    </tr></thead><tbody>`;

    if (rows.length === 0) {
        tableHtml += `<tr><td colspan="6" class="text-muted text-center py-3">${search ? 'Keine passenden Ausleihen gefunden' : '✅ Keine offenen Ausleihen'}</td></tr>`;
    } else {
        rows.forEach(r => {
            const jsMitglied = invEscapeHtml(String(r.besitzer || '')).replace(/'/g, "\\'");
            const jsKat = invEscapeHtml(String(r.katKey || '')).replace(/'/g, "\\'");
            const jsItem = invEscapeHtml(String(r.itemId || '')).replace(/'/g, "\\'");
            tableHtml += `<tr>
                <td data-col-id="col_mitglied"><span class="fw-semibold text-dark">${invEscapeHtml(r.mitglied)}</span></td>
                <td data-col-id="col_kategorie"><span class="badge bg-secondary-subtle text-secondary border">${invEscapeHtml(r.kategorie)}</span></td>
                <td data-col-id="col_gegenstand">${invEscapeHtml(r.itemLabel)}</td>
                <td data-col-id="col_seit"><span class="font-monospace small text-muted">${invEscapeHtml(r.seit)}</span></td>
                <td data-col-id="col_pfand"><span class="font-monospace fw-bold ${r.pfandNum > 0 ? 'text-primary' : 'text-muted'}">${invEscapeHtml(r.pfandStr)}</span></td>
                <td data-col-id="col_aktionen" class="text-center">
                    <button type="button" class="btn btn-xs btn-outline-success fw-bold py-0.5 px-2 inv-quick-btn"
                            onclick="startCheckinFromJournal('${jsMitglied}', '${jsKat}', '${jsItem}')"
                            title="Rückgabe erfassen">
                        <i class="fas fa-undo me-1" aria-hidden="true"></i>Rückgabe
                    </button>
                </td>
            </tr>`;
        });
    }
    tableHtml += `</tbody>`;
    tableEl.innerHTML = tableHtml;

    // TableKit All-in-One Initialisierung für Offene Ausleihen
    if (window.TableKit?.initTable) {
        window.TableKit.initTable('#table-offene-ausleihen', {
            id: 'inv_ausleihen',
            storageKeyWidths: 'tk_inv_widths_ausleihen',
            storageKeyOrder: 'tk_inv_order_ausleihen',
            storageKeyCols: 'tk_inv_cols_ausleihen',
            resizable: {
                columns: {
                    'col_aktionen': { resizable: false, defaultWidth: 95 }
                }
            },
            reorderable: {
                lockedColumns: ['col_aktionen']
            },
            columnToggle: '#tk-toggle-ausleihen'
        });
    }
}

window.startCheckinFromJournal = function(mitgliedId, kat, itemId) {
    warenkorb = [];
    if (typeof renderWarenkorb === 'function') renderWarenkorb();
    localStorage.setItem('inventar-activeTab', 'ausgabe');
    showInventarSection('ausgabe');
    document.getElementById('select-action').value = 'checkin';
    toggleBookingFields();
    document.getElementById('select-mitglied').value = mitgliedId;
    document.getElementById('select-kategorie').value = kat;
    updateSubOptions();
    document.getElementById('select-gegenstand').value = itemId;
    onGegenstandSelect();
};

// ── Material-Bewegungen ──
function sortTransaktionen(col) {
    journalSortDir = journalSortCol===col
        ? (journalSortDir==='asc'?'desc':'asc') : 'desc';
    journalSortCol = col;
    renderTransaktionenTable();
}

function renderTransaktionenTable() {
    const transTable = document.getElementById('table-transaktionen');
    if (!transTable) return;
    const sh = (l,c,id) => sortHeader(l,c,journalSortCol,journalSortDir,'sortTransaktionen',id);

    const rawTrans = inventarState?.transaktionen || [];
    if (!rawTrans.length) {
        transTable.innerHTML = `<thead class="table-light border-bottom"><tr>
            <th>Datum</th><th>Mitglied</th><th>Aktion</th>
            <th>Kategorie</th><th>Gegenstand</th><th>Bemerkung</th><th class="text-center">Aktionen</th>
        </tr></thead>
        <tbody><tr><td colspan="7" class="text-center text-muted py-4">Noch keine Transaktionen.</td></tr></tbody>`;
        const statsEl = document.getElementById('journal-trans-stats');
        if (statsEl) statsEl.innerText = '0 Transaktionen';
        return;
    }

    const search = (document.getElementById('inv-search-transaktionen')?.value || '').toLowerCase().trim();
    const filterAktion = (document.getElementById('inv-filter-trans-aktion')?.value || '').toUpperCase().trim();

    let transList = rawTrans;
    if (filterAktion) {
        transList = transList.filter(t => {
            const ak = (t.Aktion || '').toUpperCase();
            if (filterAktion === 'RÜCKGABE') return ak === 'RÜCKGABE' || ak === 'CHECKIN';
            if (filterAktion === 'AUSGABE') return ak === 'AUSGABE' || ak === 'CHECKOUT';
            if (filterAktion === 'VERKAUF') return ak === 'VERKAUF';
            if (filterAktion === 'STORNO') return ak === 'STORNO' || (t.Bemerkungen || '').includes('[STORNIERT]');
            return ak === filterAktion;
        });
    }
    if (search) {
        transList = transList.filter(t => {
            const mName = getInventarNameFromId(t.Aktueller_Besitzer_ID).toLowerCase();
            const label = getItemLabelFromTrans(t).toLowerCase();
            const invId = String(t.invoice_id || t.Invoice_ID || '').toLowerCase();
            const itemCode = String(t.Inventar_ID || '').toLowerCase();
            const notes = String(t.Bemerkungen || '').toLowerCase();
            const ak = String(t.Aktion || '').toLowerCase();
            return mName.includes(search) || label.includes(search) || invId.includes(search) || itemCode.includes(search) || notes.includes(search) || ak.includes(search);
        });
    }

    // Gruppierung: gleicher Besitzer + Aktion + Zeitstempel ±10 Sek
    const groups = [];
    const used   = new Set();
    const sorted = [...transList]
        .sort((a, b) => new Date(b.Zeitstempel) - new Date(a.Zeitstempel));

    sorted.forEach((t, i) => {
        if (used.has(i)) return;
        const group = [t];
        used.add(i);
        const tMs = new Date(t.Zeitstempel).getTime();
        sorted.forEach((t2, j) => {
            if (used.has(j)) return;
            const t2Ms = new Date(t2.Zeitstempel).getTime();
            if (Math.abs(tMs - t2Ms) <= 10000 &&
                t2.Aktueller_Besitzer_ID === t.Aktueller_Besitzer_ID &&
                (t2.Aktion||"").toUpperCase() === (t.Aktion||"").toUpperCase()) {
                group.push(t2);
                used.add(j);
            }
        });
        groups.push(group);
    });

    // Sortierung
    groups.sort((a, b) => {
        const dA  = new Date(a[0].Zeitstempel).getTime();
        const dB  = new Date(b[0].Zeitstempel).getTime();
        const mA  = getInventarNameFromId(a[0].Aktueller_Besitzer_ID);
        const mB  = getInventarNameFromId(b[0].Aktueller_Besitzer_ID);
        const akA = a[0].Aktion || '';
        const akB = b[0].Aktion || '';
        let res = 0;
        if      (journalSortCol==='mitgl') { res = mA.localeCompare(mB, 'de-CH', { sensitivity: 'base' }); }
        else if (journalSortCol==='aktion'){ res = akA.localeCompare(akB, 'de-CH'); }
        else if (journalSortCol==='kat')   { res = String(a[0].Kategorie||'').localeCompare(String(b[0].Kategorie||''), 'de-CH'); }
        else if (journalSortCol==='gegen') { res = getItemLabelFromTrans(a[0]).localeCompare(getItemLabelFromTrans(b[0]), 'de-CH', { numeric: true }); }
        else                               { res = dA - dB; }
        return journalSortDir==='asc' ? res : -res;
    });

    const statsEl = document.getElementById('journal-trans-stats');
    if (statsEl) {
        statsEl.innerHTML = (search || filterAktion)
            ? `<span class="text-primary fw-bold">Zeige ${groups.length}</span> Buchungsgruppen von ${rawTrans.length} Positionen`
            : `${groups.length} Buchungsgruppen (${rawTrans.length} Positionen)`;
    }

    let html = `<thead class="table-light"><tr class="border-bottom">
        ${sh('Datum','datum','col_datum')}
        ${sh('Mitglied','mitgl','col_mitglied')}
        ${sh('Aktion','aktion','col_aktion')}
        ${sh('Kategorie','kat','col_kategorie')}
        ${sh('Gegenstand','gegen','col_gegenstand')}
        ${sh('Bemerkung','bem','col_bemerkung')}
        <th class="text-center" data-col-id="col_aktionen" data-col-toggle="false">Aktionen</th>
    </tr></thead><tbody>`;

    if (groups.length === 0) {
        html += `<tr><td colspan="7" class="text-muted text-center py-4">Keine passenden Buchungen gefunden.</td></tr>`;
    } else {
        groups.forEach(group => {
            const rowspan = group.length;
            group.forEach((t, idx) => {
                const date       = formatCH(t.Zeitstempel);
                const mitglied   = getInventarNameFromId(t.Aktueller_Besitzer_ID);
                const aktion     = (t.Aktion||"").toUpperCase();
                const istStorno  = aktion === 'STORNO' || (t.Bemerkungen||'').includes('[STORNIERT]');
                const istVerkauf = aktion === 'VERKAUF';
                const istAusgabe = aktion === 'AUSGABE' || aktion === 'CHECKOUT';
                const invIdRaw   = t.invoice_id || t.Invoice_ID;
                const invBadge   = invIdRaw ? ` <span class="badge bg-light text-primary border ms-1" title="Verknüpfte Rechnung: ${invEscapeHtml(invIdRaw)}"><i class="fas fa-file-invoice me-1"></i>${invEscapeHtml(invIdRaw)}</span>` : '';
                let aktionBadge  = `<span class="badge bg-success-subtle text-success border border-success-subtle">Rückgabe</span>${invBadge}`;
                if (istStorno) {
                    aktionBadge  = `<span class="badge bg-danger-subtle text-danger border border-danger-subtle fw-bold"><i class="fas fa-ban me-1"></i>Storniert</span>${invBadge}`;
                } else if (istVerkauf) {
                    const methodeStr = t.Zahlungsart ? ` <span class="badge bg-light text-dark border ms-1">${invEscapeHtml(t.Zahlungsart)}</span>` : '';
                    aktionBadge  = `<span class="badge bg-info-subtle text-info-emphasis border border-info-subtle fw-bold">Verkauf</span>${methodeStr}${invBadge}`;
                } else if (istAusgabe) {
                    const pfandStr = parseFloat(t.Pfandbetrag) > 0 ? ` <span class="badge bg-warning-subtle text-warning-emphasis border border-warning-subtle ms-1" title="Pfand: ${invEscapeHtml(UIFormatKit.money(t.Pfandbetrag))} (${invEscapeHtml(t.Zahlungsart || '-')})">Pfand ${invEscapeHtml(UIFormatKit.money(t.Pfandbetrag))}</span>` : '';
                    aktionBadge  = `<span class="badge bg-primary-subtle text-primary border border-primary-subtle">Ausgabe</span>${pfandStr}${invBadge}`;
                } else if (parseFloat(t.Pfandbetrag) > 0) {
                    const retourStr = ` <span class="badge bg-light text-dark border ms-1">Pfand-Retour</span>`;
                    aktionBadge  = `<span class="badge bg-success-subtle text-success border border-success-subtle">Rückgabe</span>${retourStr}${invBadge}`;
                }
                const kat        = t.Kategorie || '-';
                const gegenstand = getItemLabelFromTrans(t);

                let actionCell = '';
                if (idx === 0) {
                    const safeGroup = encodeURIComponent(JSON.stringify(group));
                    const backendPdfUrl = group[0].PDF_URL || "";
                    const bustedPdfUrl = backendPdfUrl ? `${backendPdfUrl}${backendPdfUrl.includes('?') ? '&' : '?'}t=${Date.now()}` : "";
                    const isGroupCancelled = group.some(gt => (gt.Aktion||'').toUpperCase() === 'STORNO' || (gt.Bemerkungen||'').includes('[STORNIERT]'));
                    const pdfBtn = bustedPdfUrl
                        ? `<a href="${invEscapeHtml(bustedPdfUrl)}" target="_blank"
                              class="btn btn-sm btn-outline-success py-1 px-2 rounded-2 inv-icon-btn" title="Quittungs-PDF öffnen" aria-label="Quittungs-PDF öffnen"><i class="fas fa-file-pdf" aria-hidden="true"></i></a>`
                        : `<button type="button" class="btn btn-sm btn-outline-secondary py-1 px-2 rounded-2 inv-icon-btn"
                                   title="PDF lokal generieren" aria-label="Quittungs-PDF generieren"
                                   onclick="regeneratePDF('${safeGroup}')"><i class="fas fa-file-pdf" aria-hidden="true"></i></button>`;

                    const stornoBtn = isGroupCancelled
                        ? `<span class="badge bg-secondary-subtle text-secondary border border-secondary-subtle py-1 px-2" title="Buchung bereits storniert">Storniert</span>`
                        : (canDelete() ? `<button type="button" class="btn btn-sm btn-outline-danger py-1 px-2 rounded-2"
                                    title="Buchung stornieren / rückgängig machen"
                                    onclick="storniereInventarBuchung('${safeGroup}')">
                                <i class="fas fa-undo me-1" aria-hidden="true"></i>Storno
                            </button>` : '');

                    actionCell = `<td rowspan="${rowspan}" data-col-id="col_aktionen" class="text-center align-middle" style="white-space:nowrap;">
                        <div class="d-inline-flex gap-1 align-items-center">
                            ${pdfBtn}
                            ${stornoBtn}
                        </div>
                    </td>`;
                }
                html += `<tr>
                    <td data-col-id="col_datum"><span class="font-monospace small text-muted">${invEscapeHtml(date)}</span></td>
                    <td data-col-id="col_mitglied"><span class="fw-semibold text-dark">${invEscapeHtml(mitglied)}</span></td>
                    <td data-col-id="col_aktion">${aktionBadge}</td>
                    <td data-col-id="col_kategorie"><span class="badge bg-secondary-subtle text-secondary border">${invEscapeHtml(kat)}</span></td>
                    <td data-col-id="col_gegenstand">${invEscapeHtml(gegenstand)}</td>
                    <td data-col-id="col_bemerkung"><small class="text-muted">${invEscapeHtml(t.Bemerkungen||'-')}</small></td>
                    ${actionCell}
                </tr>`;
            });
        });
    }
    transTable.innerHTML = html + "</tbody>";

    // TableKit All-in-One Initialisierung für Transaktionen
    if (window.TableKit?.initTable) {
        window.TableKit.initTable('#table-transaktionen', {
            id: 'inv_transaktionen',
            storageKeyWidths: 'tk_inv_widths_transaktionen',
            storageKeyOrder: 'tk_inv_order_transaktionen',
            storageKeyCols: 'tk_inv_cols_transaktionen',
            resizable: {
                columns: {
                    'col_aktionen': { resizable: false, defaultWidth: 105 }
                }
            },
            reorderable: {
                lockedColumns: ['col_aktionen']
            },
            columnToggle: '#tk-toggle-transaktionen'
        });
    }
}

// =========================================================
//  STORNO / RÜCKGÄNGIG MACHEN EINER BUCHUNG
// =========================================================
window.storniereInventarBuchung = async function(safeGroup) {
    if (!canDelete()) {
        await invAlert('Keine Berechtigung', 'Du hast keine Berechtigung zum Stornieren von Buchungen.', 'danger');
        return;
    }
    let group = [];
    try {
        group = JSON.parse(decodeURIComponent(safeGroup));
    } catch (e) {
        await invAlert('Fehler', 'Fehler beim Lesen der Buchungsdaten.', 'danger');
        return;
    }
    if (!group || !group.length) return;

    const first = group[0];
    const mitgliedName = getInventarNameFromId(first.Aktueller_Besitzer_ID);
    const datumStr = formatCH(first.Zeitstempel);
    const count = group.length;

    const warnHtml = `Möchtest du diese Buchung wirklich stornieren / rückgängig machen?<br><br>` +
        `• <strong>Datum:</strong> ${invEscapeHtml(datumStr)}<br>` +
        `• <strong>Aktion:</strong> ${invEscapeHtml(first.Aktion)}<br>` +
        `• <strong>Mitglied:</strong> ${invEscapeHtml(mitgliedName)}<br>` +
        `• <strong>Positionen:</strong> ${count} Gegenstand/Gegenstände<br><br>` +
        `<strong>Auswirkungen:</strong><br>` +
        `1. Artikelbestand wird auf den vorherigen Status zurückgestellt (z. B. zurück ins Lager).<br>` +
        `2. Zugehörige Pfandeinträge werden zurückgesetzt / storniert.<br>` +
        `3. Eine verknüpfte QR-Rechnung im Modul Rechnungen wird automatisch storniert.<br>` +
        `<small class="text-muted">(Hinweis: Bar-Kassenbuchungen bleiben unverändert).</small>`;

    const confirmed = await invConfirm({
        title: 'Inventar-Buchung stornieren?',
        message: warnHtml,
        type: 'danger',
        confirmText: 'Verbindlich stornieren',
        cancelText: 'Abbrechen'
    });
    if (!confirmed) return;

    setInventarBusy(true);
    const supa = (typeof getInventarSupabaseClient === 'function') ? getInventarSupabaseClient() : (window.supabaseClient || null);
    if (!supa) {
        await invAlert('Verbindungsfehler', 'Supabase Client ist nicht verfügbar.', 'danger');
        setInventarBusy(false);
        return;
    }

    try {
        const nowIso = new Date().toISOString();
        let invoicesCancelled = [];

        // 0. Vorab verknüpfte Rechnungs-IDs der gesamten Buchungsgruppe ermitteln (Zwei-Wege-Identifikation)
        const groupInvoiceIds = new Set();
        group.forEach(t => {
            const iId = String(t.invoice_id || t.Invoice_ID || '').trim();
            if (iId) groupInvoiceIds.add(iId);
        });

        // Fallback für Altdaten vor Migration 66 (falls keine invoice_id auf Transaktion hinterlegt war)
        if (groupInvoiceIds.size === 0) {
            for (const t of group) {
                const itemId = String(t.Inventar_ID || '').trim();
                if (!itemId) continue;
                try {
                    const { data: positions } = await supa.from('invoice_positions')
                        .select('invoice_id')
                        .eq('source_field', itemId);
                    (positions || []).forEach(p => {
                        if (p.invoice_id) groupInvoiceIds.add(String(p.invoice_id).trim());
                    });

                    const { data: directInvs } = await supa.from('invoices')
                        .select('id')
                        .eq('source_module', 'inventar')
                        .eq('source_id', itemId);
                    (directInvs || []).forEach(di => {
                        if (di.id) groupInvoiceIds.add(String(di.id).trim());
                    });
                } catch (e) {
                    console.warn("Altdaten-Rechnungslookup Hinweis:", e);
                }
            }
        }

        // 1. Verknüpfte Rechnungen im Rechnungsmodul stornieren oder löschen
        for (const invId of groupInvoiceIds) {
            try {
                const { data: invData, error: fetchErr } = await supa.from('invoices')
                    .select('id, mail_status, status, total_amount, open_amount')
                    .eq('id', invId)
                    .maybeSingle();

                if (fetchErr) {
                    console.warn(`Fehler beim Laden der Rechnung ${invId}:`, fetchErr);
                    continue;
                }

                if (!invData) continue;

                // Prüfen, ob Zahlungen existieren
                const { count: paymentCount } = await supa.from('invoice_payments')
                    .select('*', { count: 'exact', head: true })
                    .eq('invoice_id', invId);

                const hasPayments = (paymentCount && paymentCount > 0) ||
                    (invData.open_amount !== null && Number(invData.open_amount) < Number(invData.total_amount));

                if (invData.status !== 'bezahlt' && !hasPayments) {
                    if (invData.mail_status === 'entwurf') {
                        // Entwurf: Positionen & Rechnung sauber physisch löschen
                        await supa.from('invoice_positions').delete().eq('invoice_id', invId);
                        await supa.from('invoices').delete().eq('id', invId);

                        // Referenzen in Transaktionen und Depots entkoppeln
                        await supa.from('inventory_transactions').update({ invoice_id: null }).eq('invoice_id', invId);
                        await supa.from('inventory_deposits').update({ invoice_id: null }).eq('invoice_id', invId);

                        // Sofort aus In-Memory Rechnungs-Cache entfernen
                        if (Array.isArray(window._invoices)) {
                            const remIdx = window._invoices.findIndex(i => String(i.id) === String(invId));
                            if (remIdx !== -1) window._invoices.splice(remIdx, 1);
                        }
                        invoicesCancelled.push(`${invId} (gelöscht)`);
                    } else {
                        // Versendet/Festgeschrieben: Revisionssicher via RechnungsCore stornieren
                        if (window.RechnungsCore && typeof window.RechnungsCore.cancelInvoice === 'function') {
                            await window.RechnungsCore.cancelInvoice(invId, 'Storniert über Inventar-Journal');
                        } else {
                            await supa.from('invoices').update({
                                status: 'storniert',
                                cancel_reason: 'Storniert über Inventar-Journal',
                                cancelled_at: nowIso,
                                open_amount: 0.00,
                                updated_at: nowIso
                            }).eq('id', invId);
                        }
                        invoicesCancelled.push(`${invId} (storniert)`);
                    }
                }
            } catch (invErr) {
                console.warn("Hinweis bei Rechnungs-Prüfung/Storno:", invErr);
            }
        }

        // 2. Artikelbestand, Pfand und Transaktionen zurücksetzen
        for (const t of group) {
            const itemId = String(t.Inventar_ID || '').trim();
            const memberId = t.Aktueller_Besitzer_ID ? parseInt(t.Aktueller_Besitzer_ID) : null;
            const tAction = (t.Aktion || '').toUpperCase();

            // A. Artikelbestand zurücksetzen in inventory_items
            if (itemId) {
                if (tAction === 'VERKAUF' || tAction === 'AUSGABE' || tAction === 'CHECKOUT') {
                    // War ausgegeben/verkauft -> wieder zurück ins Lager
                    await supa.from('inventory_items')
                        .update({ status: 'Im Lager', current_owner_id: null, updated_at: nowIso })
                        .eq('id', itemId);
                } else if (tAction === 'CHECKIN') {
                    // War zurückgegeben -> wieder als ausgegeben an das Mitglied markieren
                    await supa.from('inventory_items')
                        .update({ status: 'Ausgegeben', current_owner_id: memberId, updated_at: nowIso })
                        .eq('id', itemId);
                }
            }

            // B. Pfandkasse in inventory_deposits bereinigen
            if (itemId && memberId) {
                if (tAction === 'AUSGABE' || tAction === 'CHECKOUT') {
                    // Offenes Pfand stornieren
                    await supa.from('inventory_deposits')
                        .update({ status: 'Storniert', updated_at: nowIso })
                        .eq('member_id', memberId)
                        .eq('item_id', itemId)
                        .eq('status', 'Offen');
                } else if (tAction === 'CHECKIN') {
                    // Ausschliesslich das zuletzt retournierte Pfand wieder auf 'Offen' zurücksetzen
                    const { data: recentRetours } = await supa.from('inventory_deposits')
                        .select('id')
                        .eq('member_id', memberId)
                        .eq('item_id', itemId)
                        .eq('status', 'Retour')
                        .order('date_returned', { ascending: false })
                        .limit(1);
                    if (recentRetours && recentRetours.length > 0) {
                        await supa.from('inventory_deposits')
                            .update({ status: 'Offen', date_returned: null, updated_at: nowIso })
                            .eq('id', recentRetours[0].id);
                    }
                }
            }

            // C. Transaktion in inventory_transactions als STORNO markieren
            const txDbId = t.db_id || t.id;
            if (txDbId) {
                await supa.from('inventory_transactions')
                    .update({
                        action: 'STORNO',
                        notes: `[STORNIERT ${new Date().toLocaleDateString('de-CH')}] ` + (t.Bemerkungen || '')
                    })
                    .eq('id', txDbId);
            } else if (itemId && t.Zeitstempel) {
                await supa.from('inventory_transactions')
                    .update({
                        action: 'STORNO',
                        notes: `[STORNIERT ${new Date().toLocaleDateString('de-CH')}] ` + (t.Bemerkungen || '')
                    })
                    .eq('item_id', itemId)
                    .eq('timestamp', t.Zeitstempel);
            }
        }

        // 3. Revisions-Auditlog erfassen
        await supa.from('inventory_audit_log').insert([{
            timestamp: nowIso,
            user_name: (window.currentUser || localStorage.getItem('portal_user') || 'Vorstand'),
            action: 'cancelBooking',
            details: `Buchung (${first.Aktion}) für Mitglied ${mitgliedName} (${count} Positionen) storniert.${invoicesCancelled.length ? ' Verknüpfte Rechnungen: ' + invoicesCancelled.join(', ') : ''}`
        }]);

        // 4. Caches invalidieren & UI neu laden
        if (typeof window.loadRechnungenData === 'function') {
            window.loadRechnungenData(true, true).catch(() => {});
        }
        if (typeof window.renderRechnungen === 'function') {
            try { window.renderRechnungen(); } catch (_) {}
        }
        await loadInventarData(true);

        const infoFeedback = invoicesCancelled.length 
            ? `Buchung erfolgreich storniert! Artikelbestand zurückgestellt & Rechnung <strong>${invEscapeHtml(invoicesCancelled.join(', '))}</strong> storniert.`
            : `Buchung erfolgreich storniert! Artikelbestand und Pfandstatus wurden zurückgestellt.`;

        await invAlert('Storniert', infoFeedback, 'success');

    } catch (err) {
        console.error("Fehler beim Stornieren:", err);
        await invAlert('Stornierungsfehler', invEscapeHtml(err.message), 'danger');
    } finally {
        setInventarBusy(false);
    }
};

// =========================================================
//  FINANZEN & PFAND
// =========================================================
function renderFinanzen() {
    if (!inventarState?.pfand) return;

    // FiBu-Standardkonten Konfigurationskarte (Nur für Kassier & Admin)
    const canManageFibu = (typeof userHasRole === 'function' && (userHasRole('kassier') || userHasRole('admin'))) || (window.Perms && (window.Perms.has('buchhaltung.manage') || window.Perms.has('*')));
    const card = document.getElementById('inv-fibu-settings-card');
    if (card) {
        card.classList.toggle('d-none', !canManageFibu);
        if (canManageFibu && typeof window.fillInventarFibuKontenForm === 'function') {
            window.fillInventarFibuKontenForm();
        }
    }

    // Aktuelle Rechnungsstati dynamisch mit window._invoices abgleichen (falls im Portal frisch bezahlt)
    if (window._invoices && Array.isArray(window._invoices)) {
        inventarState.pfand.forEach(p => {
            if (p.invoice_id) {
                const liveInv = window._invoices.find(i => String(i.id).trim() === String(p.invoice_id).trim());
                if (liveInv) {
                    p.Invoice_Status = liveInv.status;
                    p.Invoice_Open = Number(liveInv.open_amount || 0);
                    p.Invoice_Total = Number(liveInv.total_amount || 0);
                }
            }
        });
    }

    const offene = inventarState.pfand.filter(p => p.Status === 'Offen');
    const total  = offene.reduce((sum, p) => sum + (parseFloat(p.Betrag) || 0), 0);

    // Unterteilung: Bereits erhalten (Bar/Twint/Rechnung bezahlt) vs. Ausstehende QR-Rechnungen
    const bezahltTotal = offene.reduce((sum, p) => {
        const isPaid = (p.Invoice_Status === 'bezahlt') || 
                       (!p.invoice_id && (p.Zahlungsart || '').toLowerCase().includes('bar')) ||
                       (!p.invoice_id && (p.Zahlungsart || '').toLowerCase().includes('twint'));
        return isPaid ? sum + (parseFloat(p.Betrag) || 0) : sum;
    }, 0);
    const ausstehendRechnungTotal = Math.max(0, total - bezahltTotal);
    
    // Stats Karten
    const statsEl = document.getElementById('finanz-stats');
    if (statsEl) {
        const katStats = offene.reduce((acc, p) => {
            acc[p.Kategorie] = (acc[p.Kategorie] || 0) + (parseFloat(p.Betrag) || 0);
            return acc;
        }, {});

        statsEl.innerHTML = `
            <div class="col-md-5">
                <div class="card border-0 shadow-sm p-3 bg-primary text-white h-100">
                    <div class="small text-uppercase fw-bold opacity-75">Pfand-Kasse (Offen)</div>
                    <div class="fs-2 fw-bold">CHF ${total.toFixed(2)}</div>
                    <div class="small opacity-90 mt-1 d-flex flex-wrap gap-2 pt-1 border-top border-white-50">
                        <span><i class="fas fa-check-circle me-1"></i>Bezahlt/Erhalten: <strong>CHF ${bezahltTotal.toFixed(2)}</strong></span>
                        ${ausstehendRechnungTotal > 0 ? `<span><i class="fas fa-clock me-1 text-warning"></i>Offene Rechnungen: <strong>CHF ${ausstehendRechnungTotal.toFixed(2)}</strong></span>` : ''}
                    </div>
                </div>
            </div>
            <div class="col-md-7">
                <div class="card border-0 shadow-sm p-3 h-100">
                    <div class="small text-uppercase fw-bold text-muted mb-2">Nach Kategorie</div>
                    <div class="d-flex flex-wrap gap-2">
                        ${Object.entries(katStats).map(([kat, val]) => `
                            <div>
                                <span class="badge bg-light text-dark border px-2.5 py-1.5">${kat}: <strong>CHF ${val.toFixed(2)}</strong></span>
                            </div>
                        `).join('')}
                    </div>
                </div>
            </div>
        `;
    }

    // Tabelle
    const tbody = document.getElementById('pfand-table-body');
    if (tbody) {
        if (offene.length === 0) {
            tbody.innerHTML = '<tr><td colspan="6" class="text-center py-4 text-muted">Kein offenes Pfand vorhanden.</td></tr>';
            return;
        }

        tbody.innerHTML = offene.map(p => {
            const mitglied = getInventarNameFromId(p.Mitglied_ID);
            const keyMap = { "gewehr":"gewehre","schluessel":"schluessel",
                             "kleidung":"kleidung","schiessbekleidung":"schiessbekleidung" };
            const item = (inventarState[keyMap[p.Kategorie]] || []).find(it => it.ID.toString() === p.Inventar_ID.toString());
            const label = item ? getItemLabel(p.Kategorie, item) : p.Inventar_ID;

            let paymentBadge = '';
            if (p.invoice_id) {
                const invStatus = (p.Invoice_Status || 'offen').toLowerCase();
                if (invStatus === 'bezahlt') {
                    paymentBadge = `
                        <div class="d-inline-flex align-items-center gap-1.5">
                            <span class="badge bg-light text-primary border font-monospace" title="QR-Rechnung ${p.invoice_id}"><i class="fas fa-file-invoice me-1"></i>${p.invoice_id}</span>
                            <span class="badge bg-success-subtle text-success border border-success-subtle fw-semibold"><i class="fas fa-check-circle me-1"></i>Bezahlt</span>
                        </div>`;
                } else if (invStatus === 'storniert') {
                    paymentBadge = `
                        <div class="d-inline-flex align-items-center gap-1.5">
                            <span class="badge bg-light text-muted border font-monospace text-decoration-line-through">${p.invoice_id}</span>
                            <span class="badge bg-danger-subtle text-danger border border-danger-subtle"><i class="fas fa-ban me-1"></i>Storniert</span>
                        </div>`;
                } else if (invStatus.includes('teilweise')) {
                    paymentBadge = `
                        <div class="d-inline-flex align-items-center gap-1.5">
                            <span class="badge bg-light text-primary border font-monospace"><i class="fas fa-file-invoice me-1"></i>${p.invoice_id}</span>
                            <span class="badge bg-info-subtle text-info-emphasis border border-info-subtle"><i class="fas fa-adjust me-1"></i>Teilzahlung</span>
                        </div>`;
                } else {
                    paymentBadge = `
                        <div class="d-inline-flex align-items-center gap-1.5">
                            <span class="badge bg-light text-primary border font-monospace"><i class="fas fa-file-invoice me-1"></i>${p.invoice_id}</span>
                            <span class="badge bg-warning-subtle text-warning-emphasis border border-warning-subtle fw-semibold"><i class="fas fa-clock me-1"></i>Rechnung offen</span>
                        </div>`;
                }
            } else if ((p.Zahlungsart || '').toLowerCase().includes('bar')) {
                paymentBadge = `<span class="badge bg-success-subtle text-success border border-success-subtle"><i class="fas fa-coins me-1"></i>Bar bezahlt</span>`;
            } else if ((p.Zahlungsart || '').toLowerCase().includes('twint')) {
                paymentBadge = `<span class="badge bg-info-subtle text-info-emphasis border border-info-subtle"><i class="fas fa-mobile-alt me-1" aria-hidden="true"></i>Twint bezahlt</span>`;
            } else {
                paymentBadge = `<span class="badge bg-light text-secondary border">${p.Zahlungsart || '-'}</span>`;
            }

            return `<tr>
                <td>${formatCH(p.Datum_Einnahme)}</td>
                <td class="fw-bold">${mitglied}</td>
                <td><span class="badge bg-secondary">${p.Kategorie}</span></td>
                <td><small class="fw-semibold">${label}</small></td>
                <td>${paymentBadge}</td>
                <td class="text-end fw-bold font-monospace">CHF ${(parseFloat(p.Betrag)||0).toFixed(2)}</td>
            </tr>`;
        }).join('');
    }
}

// ── Admin-Protokoll ──
function sortProtokoll(col) {
    protokollSortDir = protokollSortCol===col
        ? (protokollSortDir==='asc'?'desc':'asc') : 'desc';
    protokollSortCol = col;
    renderProtokollTable();
}

function renderProtokollTable() {
    const logTable = document.getElementById('table-protokoll');
    if (!logTable) return;
    const sh = (l,c,id) => sortHeader(l,c,protokollSortCol,protokollSortDir,'sortProtokoll',id);

    const rawProt = inventarState?.protokoll || [];
    if (!rawProt.length) {
        logTable.innerHTML = `<thead class="table-light border-bottom"><tr>
            <th>Zeit</th><th>Nutzer</th><th>Aktion</th><th>Details</th>
        </tr></thead>
        <tbody><tr><td colspan="4" class="text-center text-muted py-4">Keine Admin-Aktionen protokolliert.</td></tr></tbody>`;
        const statsEl = document.getElementById('journal-protokoll-stats');
        if (statsEl) statsEl.innerText = '0 Einträge';
        return;
    }

    const search = (document.getElementById('inv-search-protokoll')?.value || '').toLowerCase().trim();

    let rows = rawProt.map(p => ({
        ts:      p.Zeitstempel,
        tsDate:  new Date(p.Zeitstempel||0),
        nutzer:  p['Nutzer (Vorstand)'] || '-',
        aktion:  p.Aktion  || '-',
        details: [p.Details, p['']].filter(v=>v&&v!=='').join(' | ') || '-'
    }));

    if (search) {
        rows = rows.filter(r =>
            r.nutzer.toLowerCase().includes(search) ||
            r.aktion.toLowerCase().includes(search) ||
            r.details.toLowerCase().includes(search) ||
            formatCHDateTime(r.ts).toLowerCase().includes(search)
        );
    }

    rows.sort((a, b) => {
        let res = 0;
        if      (protokollSortCol==='nutzer') { res = a.nutzer.localeCompare(b.nutzer, 'de-CH', { sensitivity: 'base' }); }
        else if (protokollSortCol==='akt' || protokollSortCol==='aktion') { res = a.aktion.localeCompare(b.aktion, 'de-CH'); }
        else if (protokollSortCol==='details') { res = a.details.localeCompare(b.details, 'de-CH'); }
        else                                  { res = a.tsDate - b.tsDate; }
        return protokollSortDir==='asc' ? res : -res;
    });

    const statsEl = document.getElementById('journal-protokoll-stats');
    if (statsEl) {
        statsEl.innerHTML = search
            ? `<span class="text-primary fw-bold">Zeige ${rows.length}</span> von ${rawProt.length} Einträgen`
            : `${rows.length} Protokoll-Einträge`;
    }

    let html = `<thead class="table-light"><tr class="border-bottom">
        ${sh('Zeit','zeit','col_zeit')}
        ${sh('Nutzer','nutzer','col_nutzer')}
        ${sh('Aktion','akt','col_aktion')}
        ${sh('Details','details','col_details')}
    </tr></thead><tbody>`;

    if (rows.length === 0) {
        html += `<tr><td colspan="4" class="text-center text-muted py-4">Keine passenden Protokolleinträge gefunden.</td></tr>`;
    } else {
        rows.forEach(r => {
            html += `<tr>
                <td data-col-id="col_zeit"><small class="text-muted font-monospace">${invEscapeHtml(formatCHDateTime(r.ts))}</small></td>
                <td data-col-id="col_nutzer"><span class="fw-semibold text-dark">${invEscapeHtml(r.nutzer)}</span></td>
                <td data-col-id="col_aktion"><span class="badge bg-light text-primary border">${invEscapeHtml(r.aktion)}</span></td>
                <td data-col-id="col_details"><small class="text-secondary">${invEscapeHtml(r.details)}</small></td>
            </tr>`;
        });
    }
    logTable.innerHTML = html + "</tbody>";

    // TableKit All-in-One Initialisierung für Protokoll
    if (window.TableKit?.initTable) {
        window.TableKit.initTable('#table-protokoll', {
            id: 'inv_protokoll',
            storageKeyWidths: 'tk_inv_widths_protokoll',
            storageKeyOrder: 'tk_inv_order_protokoll',
            storageKeyCols: 'tk_inv_cols_protokoll',
            resizable: true,
            reorderable: true,
            columnToggle: '#tk-toggle-protokoll'
        });
    }
}

// Window-Exporte
window.sortAusleihen = sortAusleihen;
window.renderOffeneAusleihen = renderOffeneAusleihen;
window.sortTransaktionen = sortTransaktionen;
window.renderTransaktionenTable = renderTransaktionenTable;
window.sortProtokoll = sortProtokoll;
window.renderProtokollTable = renderProtokollTable;
window.renderJournalTables = renderJournalTables;

// ==============================================================================
// Depot-Stichtagslisten (Pfand-Kasse / Konto 2030)
// Quelle: public.inventory_deposit_snapshots (automatisch am 31.12. via pg_cron,
// manuell via RPC create_deposit_snapshot). Enthält Namens-Snapshot & Abgleich Konto 2030.
// ==============================================================================
(function () {
    const MODAL_ID = 'inv-deposit-snapshots-modal';
    let _snapshots = [];

    function getSupa() {
        return (typeof getInventarSupabaseClient === 'function') ? getInventarSupabaseClient() : (window.supabaseClient || null);
    }

    function canCreateSnapshot() {
        const p = window.Perms;
        return !!(p && (p.has('inventar.manage') || p.has('buchhaltung.manage') || p.has('*')))
            || (typeof userHasRole === 'function' && userHasRole('admin'));
    }

    function money(v) { return UIFormatKit.formatCurrency(Number(v) || 0); }
    function esc(s) { return invEscapeHtml(String(s ?? '')); }
    function diffBadge(d) {
        const diff = Number(d) || 0;
        return Math.abs(diff) < 0.01
            ? '<span class="badge bg-success-subtle text-success border border-success-subtle">Abgestimmt</span>'
            : `<span class="badge bg-danger-subtle text-danger border border-danger-subtle">Differenz ${esc(money(diff))}</span>`;
    }

    function ensureModal() {
        let el = document.getElementById(MODAL_ID);
        if (el) return el;
        el = document.createElement('div');
        el.className = 'modal fade';
        el.id = MODAL_ID;
        el.tabIndex = -1;
        el.setAttribute('aria-labelledby', MODAL_ID + '-title');
        el.setAttribute('aria-hidden', 'true');
        el.innerHTML = `
            <div class="modal-dialog modal-xl modal-dialog-scrollable">
                <div class="modal-content">
                    <div class="modal-header">
                        <h5 class="modal-title" id="${MODAL_ID}-title"><i class="fas fa-clipboard-list me-2" aria-hidden="true"></i>Depot-Stichtagslisten (Pfand-Kasse)</h5>
                        <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Schliessen"></button>
                    </div>
                    <div class="modal-body" id="${MODAL_ID}-body"></div>
                </div>
            </div>`;
        document.body.appendChild(el);
        return el;
    }

    async function loadSnapshots() {
        const supa = getSupa();
        if (!supa) throw new Error('Keine Datenbankverbindung verfügbar.');
        const { data, error } = await supa.from('inventory_deposit_snapshots')
            .select('id, stichtag, source, entry_count, total_open, total_unpaid, total_received, balance_2030, diff_2030, created_at')
            .order('stichtag', { ascending: false });
        if (error) throw new Error(error.message || 'Stichtagslisten konnten nicht geladen werden.');
        _snapshots = data || [];
    }

    function renderList() {
        const body = document.getElementById(MODAL_ID + '-body');
        if (!body) return;
        const today = new Date().toISOString().slice(0, 10);
        const createBox = canCreateSnapshot() ? `
            <div class="d-flex flex-wrap align-items-end gap-2 mb-3 p-3 border rounded-3 bg-light">
                <div>
                    <label for="inv-snap-date" class="form-label small fw-bold mb-1">Neue Stichtagsliste erstellen</label>
                    <input type="date" id="inv-snap-date" class="form-control form-control-sm" value="${today}" max="${today}">
                </div>
                <button type="button" id="inv-snap-create-btn" class="btn btn-sm btn-primary fw-bold" onclick="invCreateDepositSnapshot()">
                    <i class="fas fa-plus me-1" aria-hidden="true"></i> Erstellen
                </button>
                <div class="form-text small ms-md-2">Am 31.12. wird die Liste automatisch erstellt. Eine bestehende Liste desselben Datums wird ersetzt.</div>
            </div>` : '';
        const rows = _snapshots.map(s => `
            <tr>
                <td class="fw-bold">${esc(UIFormatKit.formatDate(s.stichtag))}</td>
                <td>${s.source === 'auto' ? '<span class="badge bg-secondary-subtle text-secondary border">Automatisch</span>' : '<span class="badge bg-primary-subtle text-primary border border-primary-subtle">Manuell</span>'}</td>
                <td class="text-end">${esc(s.entry_count)}</td>
                <td class="text-end font-monospace">${esc(money(s.total_open))}</td>
                <td class="text-end font-monospace">${esc(money(s.total_received))}</td>
                <td class="text-end font-monospace">${esc(money(s.balance_2030))}</td>
                <td>${diffBadge(s.diff_2030)}</td>
                <td class="text-end text-nowrap">
                    <button type="button" class="btn btn-sm btn-outline-primary" onclick="invShowDepositSnapshot('${esc(s.id)}')" aria-label="Details anzeigen"><i class="fas fa-eye" aria-hidden="true"></i></button>
                    <button type="button" class="btn btn-sm btn-outline-success" onclick="invExportDepositSnapshot('${esc(s.id)}')" aria-label="Excel-Export"><i class="fas fa-file-excel" aria-hidden="true"></i></button>
                    <button type="button" class="btn btn-sm btn-outline-secondary" onclick="invPrintDepositSnapshot('${esc(s.id)}')" aria-label="Drucken oder als PDF speichern"><i class="fas fa-print" aria-hidden="true"></i></button>
                </td>
            </tr>`).join('');
        body.innerHTML = `
            ${createBox}
            <div class="alert alert-info small py-2">
                <i class="fas fa-info-circle me-1" aria-hidden="true"></i>
                <strong>Abgleich:</strong> Erhaltene Depots (bezahlt oder bar/Twint) müssen dem Saldo von Konto <code>2030</code> entsprechen. Noch nicht bezahlte Pfandrechnungen sind in der Liste enthalten, aber noch nicht im Konto gebucht.
            </div>
            <div class="table-responsive rounded-3 border" tabindex="0" role="region" aria-label="Stichtagslisten">
                <table class="table table-hover table-sm align-middle mb-0 exclude-responsive">
                    <thead class="table-light">
                        <tr>
                            <th>Stichtag</th><th>Quelle</th><th class="text-end">Anzahl</th>
                            <th class="text-end">Offen total</th><th class="text-end">Davon erhalten</th>
                            <th class="text-end">Saldo 2030</th><th>Abgleich</th><th class="text-end">Aktionen</th>
                        </tr>
                    </thead>
                    <tbody>${rows || '<tr><td colspan="8" class="text-center text-muted py-4">Noch keine Stichtagslisten vorhanden.</td></tr>'}</tbody>
                </table>
            </div>`;
    }

    async function fetchFull(id) {
        const supa = getSupa();
        const { data, error } = await supa.from('inventory_deposit_snapshots').select('*').eq('id', id).single();
        if (error) throw new Error(error.message || 'Stichtagsliste konnte nicht geladen werden.');
        return data;
    }

    function entriesToRows(snap) {
        return (snap.entries || []).map(e => ({
            name: e.name || 'Unbekannt',
            category: e.category || '',
            item_id: e.item_id || '',
            date_out: e.date_out ? UIFormatKit.formatDate(String(e.date_out).slice(0, 10)) : '',
            payment: e.invoice_id ? `${e.invoice_id} (${e.invoice_status || 'offen'})` : (e.payment_method || ''),
            paid: e.paid ? 'Erhalten' : 'Ausstehend',
            amount: Number(e.amount) || 0
        }));
    }

    window.invOpenDepositSnapshotsModal = async function () {
        const el = ensureModal();
        const body = document.getElementById(MODAL_ID + '-body');
        body.innerHTML = '<div class="text-center text-muted py-4"><i class="fas fa-spinner fa-spin me-2" aria-hidden="true"></i>Lade Stichtagslisten…</div>';
        bootstrap.Modal.getOrCreateInstance(el).show();
        try {
            await loadSnapshots();
            renderList();
        } catch (e) {
            body.innerHTML = `<div class="alert alert-danger">${esc(e.message)}</div>`;
        }
    };

    window.invCreateDepositSnapshot = async function () {
        const dateEl = document.getElementById('inv-snap-date');
        const stichtag = dateEl && dateEl.value;
        if (!stichtag) {
            await UIConfirmKit.alert({ title: 'Stichtag fehlt', message: 'Wähle zuerst einen Stichtag aus.', type: 'warning' });
            return;
        }
        const exists = _snapshots.some(s => String(s.stichtag).slice(0, 10) === stichtag);
        if (exists) {
            const ok = await UIConfirmKit.confirm({
                title: 'Stichtagsliste ersetzen?',
                message: `Für den ${UIFormatKit.formatDate(stichtag)} existiert bereits eine Liste. Soll sie mit dem aktuellen Stand neu erstellt werden?`,
                type: 'warning', confirmText: 'Ersetzen', cancelText: 'Abbrechen'
            });
            if (!ok) return;
        }
        await UIButtonKit.withLoading('#inv-snap-create-btn', async () => {
            try {
                const supa = getSupa();
                const { error } = await supa.rpc('create_deposit_snapshot', { p_stichtag: stichtag, p_source: 'manual' });
                if (error) throw new Error(error.message || 'Stichtagsliste konnte nicht erstellt werden.');
                await loadSnapshots();
                renderList();
            } catch (e) {
                await UIConfirmKit.alert({ title: 'Fehler', message: e.message, type: 'danger' });
            }
        });
    };

    window.invShowDepositSnapshot = async function (id) {
        const body = document.getElementById(MODAL_ID + '-body');
        try {
            const snap = await fetchFull(id);
            const rows = entriesToRows(snap).map(r => `
                <tr>
                    <td>${esc(r.name)}</td><td>${esc(r.category)}</td><td>${esc(r.item_id)}</td>
                    <td>${esc(r.date_out)}</td><td>${esc(r.payment)}</td>
                    <td>${r.paid === 'Erhalten' ? '<span class="badge bg-success-subtle text-success border border-success-subtle">Erhalten</span>' : '<span class="badge bg-warning-subtle text-warning-emphasis border border-warning-subtle">Ausstehend</span>'}</td>
                    <td class="text-end font-monospace">${esc(money(r.amount))}</td>
                </tr>`).join('');
            body.innerHTML = `
                <button type="button" class="btn btn-sm btn-outline-secondary mb-3" onclick="invOpenDepositSnapshotsModal()"><i class="fas fa-arrow-left me-1" aria-hidden="true"></i> Zurück zur Übersicht</button>
                <h6 class="fw-bold">Offene Depots per ${esc(UIFormatKit.formatDate(snap.stichtag))} ${diffBadge(snap.diff_2030)}</h6>
                <div class="small text-muted mb-3">
                    Offen total: <strong>${esc(money(snap.total_open))}</strong> ·
                    erhalten: <strong>${esc(money(snap.total_received))}</strong> ·
                    ausstehend: <strong>${esc(money(snap.total_unpaid))}</strong> ·
                    Saldo Konto 2030: <strong>${esc(money(snap.balance_2030))}</strong>
                </div>
                <div class="table-responsive rounded-3 border" tabindex="0" role="region" aria-label="Depots per Stichtag">
                    <table class="table table-sm align-middle mb-0 exclude-responsive">
                        <thead class="table-light"><tr><th>Mitglied</th><th>Kategorie</th><th>Gegenstand</th><th>Ausgabe</th><th>Zahlung / Rechnung</th><th>Status</th><th class="text-end">Betrag</th></tr></thead>
                        <tbody>${rows || '<tr><td colspan="7" class="text-center text-muted py-4">Keine offenen Depots.</td></tr>'}</tbody>
                    </table>
                </div>`;
        } catch (e) {
            await UIConfirmKit.alert({ title: 'Fehler', message: e.message, type: 'danger' });
        }
    };

    window.invExportDepositSnapshot = async function (id) {
        try {
            const snap = await fetchFull(id);
            const data = entriesToRows(snap);
            if (!data.length) {
                await UIConfirmKit.alert({ title: 'Keine Daten', message: 'Zu diesem Stichtag gab es keine offenen Depots.', type: 'info' });
                return;
            }
            UIExportKit.dataToExcel(data, {
                headers: { name: 'Mitglied', category: 'Kategorie', item_id: 'Gegenstand', date_out: 'Ausgabe', payment: 'Zahlung / Rechnung', paid: 'Status', amount: 'Betrag CHF' },
                columnWidths: [28, 14, 14, 12, 30, 12, 12],
                sheetName: 'Depots',
                filename: `Depot-Stichtag_${String(snap.stichtag).slice(0, 10)}`,
                dateSuffix: false
            });
        } catch (e) {
            await UIConfirmKit.alert({ title: 'Export-Fehler', message: e.message, type: 'danger' });
        }
    };

    window.invPrintDepositSnapshot = async function (id) {
        try {
            const snap = await fetchFull(id);
            const rows = entriesToRows(snap).map(r => `<tr><td>${esc(r.name)}</td><td>${esc(r.category)}</td><td>${esc(r.item_id)}</td><td>${esc(r.date_out)}</td><td>${esc(r.payment)}</td><td>${esc(r.paid)}</td><td style="text-align:right">${esc(money(r.amount))}</td></tr>`).join('');
            const w = window.open('', '_blank');
            if (!w) {
                await UIConfirmKit.alert({ title: 'Pop-up blockiert', message: 'Erlaube Pop-ups für dieses Portal, damit die Liste gedruckt werden kann.', type: 'warning' });
                return;
            }
            w.document.write(`<!DOCTYPE html><html lang="de"><head><meta charset="utf-8"><title>Depot-Stichtagsliste ${esc(UIFormatKit.formatDate(snap.stichtag))}</title>
                <style>body{font-family:Arial,sans-serif;font-size:12px;margin:20mm}h1{font-size:18px}table{width:100%;border-collapse:collapse;margin-top:12px}th,td{border:1px solid #bbb;padding:4px 6px}th{background:#eee;text-align:left}thead{display:table-header-group}tr{break-inside:avoid}.sum td{font-weight:bold;background:#f6f6f6}</style></head><body>
                <h1>Sportschützen Muhen – Offene Depots (Pfand-Kasse) per ${esc(UIFormatKit.formatDate(snap.stichtag))}</h1>
                <p>Offen total: <strong>${esc(money(snap.total_open))}</strong> · erhalten: <strong>${esc(money(snap.total_received))}</strong> · ausstehend: <strong>${esc(money(snap.total_unpaid))}</strong><br>
                Saldo Konto 2030: <strong>${esc(money(snap.balance_2030))}</strong> · Differenz (erhalten − Saldo): <strong>${esc(money(snap.diff_2030))}</strong></p>
                <table><thead><tr><th>Mitglied</th><th>Kategorie</th><th>Gegenstand</th><th>Ausgabe</th><th>Zahlung / Rechnung</th><th>Status</th><th style="text-align:right">Betrag</th></tr></thead>
                <tbody>${rows}<tr class="sum"><td colspan="6">Total offene Depots</td><td style="text-align:right">${esc(money(snap.total_open))}</td></tr></tbody></table>
                <p style="margin-top:16px;color:#666">Erstellt am ${esc(UIFormatKit.formatDate(String(snap.created_at).slice(0, 10)))} (${snap.source === 'auto' ? 'automatisch' : 'manuell'}).</p>
                <script>window.onload=function(){window.print();}<\/script></body></html>`);
            w.document.close();
        } catch (e) {
            await UIConfirmKit.alert({ title: 'Druck-Fehler', message: e.message, type: 'danger' });
        }
    };
})();
