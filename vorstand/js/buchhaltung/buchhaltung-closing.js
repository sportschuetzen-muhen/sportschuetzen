// =====================================================================
// MODUL: BUCHHALTUNG – GEFÜHRTER JAHRESABSCHLUSS-ASSISTENT (9200 ↔ 2810)
// =====================================================================

window._bhClosingPreview = null;

// Aktualisiert den Toolbar-Button «Jahresabschluss <Jahr>» / «Abgeschlossen <Jahr>»
window.bhUpdateClosingToolbarButton = function () {
  const btn = document.getElementById('bh-btn-year-closing');
  if (!btn) return;
  const yr = Number(window._bhYear || new Date().getFullYear());
  const isClosed = typeof window.bhIsYearClosed === 'function' ? window.bhIsYearClosed(yr) : false;
  const canWrite = typeof window.bhCanWrite === 'function' ? window.bhCanWrite() : false;

  if (isClosed) {
    btn.className = 'btn btn-sm btn-success fw-bold shadow-sm';
    btn.title = `Das Geschäftsjahr ${yr} ist abgeschlossen. Klicke hier für Details und Protokoll.`;
    btn.innerHTML = `<i class="fas fa-lock me-1"></i> Abgeschlossen ${yr}`;
    btn.classList.remove('d-none');
  } else if (canWrite) {
    btn.className = 'btn btn-sm btn-outline-dark fw-bold shadow-sm';
    btn.title = `Jahresabschluss-Assistent für ${yr} öffnen (Vorprüfung & Abschlussbuchung 9200 ↔ 2810)`;
    btn.innerHTML = `<i class="fas fa-calendar-check me-1"></i> Jahresabschluss ${yr}`;
    btn.classList.remove('d-none');
  } else {
    btn.classList.add('d-none');
  }
};

// Öffnet ein kompaktes Sperr-Banner-HTML für abgeschlossene Geschäftsjahre
window.bhRenderClosedYearBannerHtml = function (year) {
  const yr = Number(year || window._bhYear);
  if (!(typeof window.bhIsYearClosed === 'function' && window.bhIsYearClosed(yr))) return '';
  return `
    <div class="alert alert-success py-2 px-3 mb-3 small border-0 shadow-sm d-flex justify-content-between align-items-center flex-wrap gap-2">
      <div class="d-flex align-items-center gap-2">
        <i class="fas fa-lock text-success"></i>
        <span>
          <strong>Geschäftsjahr ${yr} ist abgeschlossen.</strong>
          Buchungen, Änderungen und Löschungen sind serverseitig gesperrt. Folgejahre bleiben uneingeschränkt buchbar.
        </span>
      </div>
      <button type="button" class="btn btn-sm btn-outline-success py-0.5 px-2.5 fw-semibold" onclick="bhOpenYearClosingModal(${yr})">
        <i class="fas fa-clipboard-check me-1"></i>Abschlussdetails
      </button>
    </div>
  `;
};

// Direktabsprung aus der Checkliste in den jeweiligen Bereich
window.bhJumpFromClosingCheck = function (hint) {
  const modalEl = document.getElementById('bhModalYearClosing');
  const closeModal = () => {
    if (modalEl) {
      const inst = bootstrap.Modal.getInstance(modalEl);
      if (inst) inst.hide();
    }
  };

  if (hint === 'journal_1090') {
    closeModal();
    window._bhJournalFilterTransit = true;
    window._bhJournalFilterIncomplete = false;
    if (typeof window.bhSwitchTab === 'function') window.bhSwitchTab('journal');
  } else if (hint === 'journal_incomplete') {
    closeModal();
    window._bhJournalFilterIncomplete = true;
    window._bhJournalFilterTransit = false;
    if (typeof window.bhSwitchTab === 'function') window.bhSwitchTab('journal');
  } else if (hint === 'konto_1099' || hint === 'konto_1301' || hint === 'konto_2040') {
    const code = hint.replace('konto_', '');
    closeModal();
    if (typeof window.bhOpenKontoauszugModal === 'function') window.bhOpenKontoauszugModal(code);
  } else if (hint === 'payment_orders') {
    closeModal();
    if (typeof window.bhOpenPaymentOrdersModal === 'function') window.bhOpenPaymentOrdersModal();
  } else if (hint === 'group_competitions') {
    closeModal();
    if (typeof window.jmOpenGruppengewinneModal === 'function') window.jmOpenGruppengewinneModal();
  }
};

function _bhClosingActionLabel(hint) {
  if (hint === 'journal_1090') return 'Klärung 1090 im Journal öffnen';
  if (hint === 'journal_incomplete') return 'Unvollständige im Journal öffnen';
  if (hint === 'konto_1099') return 'Kontoblatt 1099 öffnen';
  if (hint === 'konto_1301') return 'Kontoblatt 1301 öffnen';
  if (hint === 'konto_2040') return 'Kontoblatt 2040 öffnen';
  if (hint === 'payment_orders') return 'Zahlungsaufträge öffnen';
  if (hint === 'group_competitions') return 'Schützengewinne (1301) öffnen';
  return '';
}

function _bhRenderClosingCheckItems(items, variant) {
  if (!Array.isArray(items) || items.length === 0) return '';
  const cfg = {
    danger:  { cls: 'alert-danger',  icon: 'fa-circle-xmark text-danger',       badge: 'bg-danger text-white',       label: 'Blocker' },
    warning: { cls: 'alert-warning', icon: 'fa-triangle-exclamation text-warning', badge: 'bg-warning text-dark',       label: 'Warnung' },
    info:    { cls: 'alert-info',    icon: 'fa-circle-info text-info',          badge: 'bg-info text-dark',          label: 'Info' },
    success: { cls: 'alert-light border', icon: 'fa-circle-check text-success', badge: 'bg-success text-white',      label: 'OK' }
  }[variant] || { cls: 'alert-light border', icon: 'fa-circle-info text-secondary', badge: 'bg-secondary text-white', label: 'Info' };

  return items.map(item => {
    const hasAmount = item.amount !== null && item.amount !== undefined && item.amount !== '';
    const amountHtml = hasAmount
      ? `<span class="badge bg-white text-dark border font-monospace ms-auto text-nowrap">${bhEscHtml(fmtChf(Number(item.amount)))}</span>`
      : '';
    const actionLabel = _bhClosingActionLabel(item.action_hint);
    const actionBtn = actionLabel
      ? `<div class="mt-1.5"><button type="button" class="btn btn-sm btn-outline-dark py-0 px-2" style="font-size: 11.5px;" onclick="bhJumpFromClosingCheck('${bhEscJs(item.action_hint)}')"><i class="fas fa-arrow-up-right-from-square me-1"></i>${bhEscHtml(actionLabel)}</button></div>`
      : '';

    return `
      <div class="alert ${cfg.cls} py-2 px-3 mb-2 d-flex align-items-start gap-2.5 small">
        <i class="fas ${cfg.icon} mt-1"></i>
        <div class="flex-grow-1">
          <div class="d-flex align-items-center gap-2 flex-wrap">
            <span class="badge ${cfg.badge}" style="font-size: 10px;">${cfg.label}</span>
            <strong class="text-dark">${bhEscHtml(item.title || '')}</strong>
            ${amountHtml}
          </div>
          <div class="text-muted mt-0.5">${bhEscHtml(item.detail || '')}</div>
          ${actionBtn}
        </div>
      </div>
    `;
  }).join('');
}

function _bhRenderClosingHistory(history, legacyClosing) {
  let html = '';

  if (legacyClosing) {
    html += `
      <div class="card border-success-subtle bg-success-subtle mb-3 rounded-3">
        <div class="card-body py-2.5 px-3 small">
          <div class="d-flex align-items-center justify-content-between flex-wrap gap-2">
            <div>
              <i class="fas fa-shield-halved text-success me-1.5"></i>
              <strong>Historischer Abschluss (Legacy-Beleg #${bhEscHtml(legacyClosing.id)})</strong>
            </div>
            <span class="badge bg-success text-white font-monospace">${bhEscHtml(legacyClosing.beleg_nr)}</span>
          </div>
          <div class="mt-1.5 text-dark">
            Datum: <strong>${bhFmtDate(legacyClosing.datum)}</strong> &middot;
            Buchung: <span class="font-monospace">Soll ${bhEscHtml(legacyClosing.konto_soll)}</span> an <span class="font-monospace">Haben ${bhEscHtml(legacyClosing.konto_haben)}</span> &middot;
            Betrag: <strong>${fmtChf(Number(legacyClosing.betrag || 0))}</strong> (${bhEscHtml(legacyClosing.beschreibung || '')})
          </div>
          <div class="text-muted mt-1" style="font-size: 11.5px;">
            Dieser historische Abschluss ist dauerhaft schreibgeschützt und kann nicht über den Assistenten wiedereröffnet werden.
          </div>
        </div>
      </div>
    `;
  }

  if (Array.isArray(history) && history.length > 0) {
    const fmtDateTime = (iso) => {
      if (!iso) return '–';
      try {
        const d = new Date(iso);
        return d.toLocaleString('de-CH', { dateStyle: 'medium', timeStyle: 'short' });
      } catch (_) {
        return String(iso);
      }
    };

    html += `
      <div class="mt-3">
        <h6 class="fw-bold text-secondary small text-uppercase mb-2"><i class="fas fa-clock-rotate-left me-1.5"></i>Abschluss- &amp; Wiederöffnungsprotokoll</h6>
        <div class="list-group list-group-flush border rounded-3 overflow-hidden">
          ${history.map(h => {
            const isActive = h.status === 'closed';
            return `
              <div class="list-group-item py-2.5 px-3 small ${isActive ? 'bg-success-subtle' : 'bg-light'}">
                <div class="d-flex justify-content-between align-items-center flex-wrap gap-2">
                  <div>
                    <span class="badge ${isActive ? 'bg-success' : 'bg-secondary'} me-1.5">${isActive ? 'Aktiv abgeschlossen' : 'Wiedereröffnet (storniert)'}</span>
                    <strong>Ergebnis: ${fmtChf(Number(h.net_income || 0))}</strong>
                    ${h.closing_journal_id ? `<span class="text-muted ms-1">(Journal #${bhEscHtml(h.closing_journal_id)})</span>` : `<span class="text-muted ms-1">(CHF 0.00 – ohne Journalzeile)</span>`}
                  </div>
                  <span class="text-muted">${bhEscHtml(fmtDateTime(h.closed_at))}</span>
                </div>
                <div class="text-muted mt-1">
                  Abgeschlossen von: <strong>${bhEscHtml(h.closed_email || 'System')}</strong>
                  ${h.closing_note ? ` &middot; Notiz: «${bhEscHtml(h.closing_note)}»` : ''}
                </div>
                ${!isActive ? `
                  <div class="text-danger mt-1 pt-1 border-top border-danger-subtle">
                    <i class="fas fa-rotate-left me-1"></i>
                    Wiedereröffnet am ${bhEscHtml(fmtDateTime(h.reopened_at))} von <strong>${bhEscHtml(h.reopened_email || 'Admin')}</strong>
                    ${h.reversal_journal_id ? `(Storno-Journal #${bhEscHtml(h.reversal_journal_id)})` : ''}
                    &middot; Grund: «${bhEscHtml(h.reopen_reason || '')}»
                  </div>
                ` : ''}
              </div>
            `;
          }).join('')}
        </div>
      </div>
    `;
  }

  return html;
}

window.bhRenderYearClosingModalContent = function (preview) {
  const modalBody = document.getElementById('bh-year-closing-body');
  const modalTitle = document.getElementById('bh-year-closing-title');
  const modalHeader = document.getElementById('bh-year-closing-header');
  const modalFooter = document.getElementById('bh-year-closing-footer');
  if (!modalBody || !preview) return;

  const year = Number(preview.year);
  const isClosed = Boolean(preview.is_closed);
  const canWrite = typeof window.bhCanWrite === 'function' ? window.bhCanWrite() : false;
  const isAdmin = typeof window.bhIsAdmin === 'function' ? window.bhIsAdmin() : false;
  const blockers = Array.isArray(preview.blockers) ? preview.blockers : [];
  const warnings = Array.isArray(preview.warnings) ? preview.warnings : [];
  const infos = Array.isArray(preview.infos) ? preview.infos : [];
  const okItems = Array.isArray(preview.ok_items) ? preview.ok_items : [];
  const bp = preview.booking_preview || {};
  const bal = preview.balances_as_of_cutoff || {};
  const netIncome = Number(preview.net_income || 0);
  const totalRev = Number(preview.total_rev || 0);
  const totalExp = Number(preview.total_exp || 0);
  const hasBlockers = blockers.length > 0;
  const hasWarnings = warnings.length > 0;

  if (modalHeader) {
    modalHeader.className = `modal-header ${isClosed ? 'bg-success' : 'bg-dark'} text-white border-0 py-3 rounded-top-4`;
  }
  if (modalTitle) {
    modalTitle.innerHTML = isClosed
      ? `<i class="fas fa-lock me-2"></i>Geschäftsjahr ${year} – Abgeschlossen`
      : `<i class="fas fa-calendar-check me-2"></i>Jahresabschluss-Assistent ${year}`;
  }

  // Erfolgsrechnungs-Zusammenfassung & Stichtags-Konten
  let html = `
    <div class="alert alert-light border py-2 px-3 mb-3 small d-flex align-items-center justify-content-between flex-wrap gap-2">
      <div>
        <i class="fas fa-calendar-day text-primary me-1.5"></i>
        Alle Prüfsalden werden stichtagsgenau per <strong>31.12.${year}</strong> berechnet. Buchungen aus Folgejahren beeinflussen diese Prüfung nicht.
      </div>
      <span class="badge ${isClosed ? 'bg-success' : 'bg-primary'} rounded-pill px-2.5 py-1">
        ${isClosed ? 'Abgeschlossen &amp; gesperrt' : 'Offen'}
      </span>
    </div>

    <div class="row g-2 mb-3">
      <div class="col-md-4">
        <div class="p-3 rounded-3 border bg-light h-100">
          <div class="small text-muted fw-semibold">Netto-Ertrag (${year})</div>
          <div class="fs-5 fw-bold text-success font-monospace">${fmtChf(totalRev)}</div>
        </div>
      </div>
      <div class="col-md-4">
        <div class="p-3 rounded-3 border bg-light h-100">
          <div class="small text-muted fw-semibold">Netto-Aufwand (${year})</div>
          <div class="fs-5 fw-bold text-danger font-monospace">${fmtChf(totalExp)}</div>
        </div>
      </div>
      <div class="col-md-4">
        <div class="p-3 rounded-3 border ${netIncome >= 0 ? 'bg-success-subtle border-success-subtle' : 'bg-danger-subtle border-danger-subtle'} h-100">
          <div class="small text-muted fw-semibold">${netIncome > 0 ? 'Jahresgewinn' : (netIncome < 0 ? 'Jahresverlust' : 'Ausgeglichenes Ergebnis')} (${year})</div>
          <div class="fs-5 fw-bold ${netIncome >= 0 ? 'text-success' : 'text-danger'} font-monospace">${fmtChf(netIncome)}</div>
        </div>
      </div>
    </div>

    <div class="row g-2 mb-3 small">
      <div class="col-6 col-md-3">
        <div class="p-2 rounded-2 border text-center ${Math.abs(Number(bal['1090'] || 0)) >= 0.01 ? 'bg-danger-subtle border-danger-subtle' : 'bg-white'}">
          <div class="text-muted">1090 Klärung</div>
          <div class="fw-bold font-monospace">${fmtChf(Number(bal['1090'] || 0))}</div>
        </div>
      </div>
      <div class="col-6 col-md-3">
        <div class="p-2 rounded-2 border text-center ${Math.abs(Number(bal['1099'] || 0)) >= 0.01 ? 'bg-warning-subtle border-warning-subtle' : 'bg-white'}">
          <div class="text-muted">1099 Geldtransit</div>
          <div class="fw-bold font-monospace">${fmtChf(Number(bal['1099'] || 0))}</div>
        </div>
      </div>
      <div class="col-6 col-md-3">
        <div class="p-2 rounded-2 border text-center bg-white">
          <div class="text-muted">1301 Schützengew.</div>
          <div class="fw-bold font-monospace">${fmtChf(Number(bal['1301'] || 0))}</div>
        </div>
      </div>
      <div class="col-6 col-md-3">
        <div class="p-2 rounded-2 border text-center bg-white">
          <div class="text-muted">2040 Guthaben</div>
          <div class="fw-bold font-monospace">${fmtChf(Number(bal['2040'] || 0))}</div>
        </div>
      </div>
    </div>
  `;

  if (!isClosed) {
    // Buchungsvorschau
    html += `
      <div class="card border-primary-subtle mb-3 rounded-3">
        <div class="card-header bg-primary-subtle text-primary fw-bold py-2 px-3 small">
          <i class="fas fa-book-journal-whills me-1.5"></i>Vorschau der Abschlussbuchung per 31.12.${year}
        </div>
        <div class="card-body py-2.5 px-3 small">
          ${bp.is_zero_result ? `
            <div class="d-flex align-items-center gap-2 text-dark">
              <i class="fas fa-equals text-primary"></i>
              <span>Das Jahresergebnis beträgt exakt <strong>CHF 0.00</strong>. Es wird keine künstliche 0-CHF-Journalbuchung erzeugt, aber das Jahr wird verbindlich im Abschlussprotokoll gesperrt.</span>
            </div>
          ` : `
            <div class="row g-2 align-items-center">
              <div class="col-sm-3"><span class="text-muted">Datum:</span><br><strong>${bhFmtDate(bp.datum)}</strong></div>
              <div class="col-sm-3"><span class="text-muted">Beleg-Nr.:</span><br><span class="badge bg-dark font-monospace">${bhEscHtml(bp.beleg_nr || 'Abschluss')}</span></div>
              <div class="col-sm-3"><span class="text-muted">Buchungssatz:</span><br><strong class="font-monospace">Soll ${bhEscHtml(bp.konto_soll)}</strong> an <strong class="font-monospace">Haben ${bhEscHtml(bp.konto_haben)}</strong></div>
              <div class="col-sm-3 text-sm-end"><span class="text-muted">Betrag:</span><br><strong class="fs-6 font-monospace ${bp.result_type === 'gewinn' ? 'text-success' : 'text-danger'}">${fmtChf(Number(bp.betrag || 0))}</strong></div>
            </div>
            <div class="text-muted mt-1.5">Text: «${bhEscHtml(bp.beschreibung || '')}»</div>
          `}
        </div>
      </div>
    `;

    // Vorprüfungs-Checkliste
    html += `<h6 class="fw-bold text-dark small text-uppercase mb-2"><i class="fas fa-list-check me-1.5 text-primary"></i>Vorprüfungs-Checkliste</h6>`;
    html += _bhRenderClosingCheckItems(blockers, 'danger');
    html += _bhRenderClosingCheckItems(warnings, 'warning');
    html += _bhRenderClosingCheckItems(infos, 'info');
    if (okItems.length > 0) {
      html += `
        <details class="mb-3" ${(!hasBlockers && !hasWarnings) ? 'open' : ''}>
          <summary class="small fw-semibold text-success mb-2" style="cursor: pointer;">
            <i class="fas fa-circle-check me-1"></i>${okItems.length} bestandene Prüfungen anzeigen
          </summary>
          ${_bhRenderClosingCheckItems(okItems, 'success')}
        </details>
      `;
    }

    // Offene Zahlungsaufträge Detail-Liste
    const openPos = Array.isArray(preview.open_payment_orders) ? preview.open_payment_orders : [];
    if (openPos.length > 0) {
      html += `
        <div class="border rounded-3 p-2.5 mb-3 bg-warning-subtle small">
          <div class="fw-bold text-dark mb-1.5"><i class="fas fa-file-export me-1 text-warning"></i>Offene Zahlungsaufträge in ${year}:</div>
          <ul class="mb-0 ps-3">
            ${openPos.map(po => `
              <li>
                <span class="font-monospace fw-semibold">${bhEscHtml(po.order_nr)}</span> &middot;
                ${bhEscHtml(po.recipient_name)} &middot;
                <strong>${fmtChf(Number(po.betrag || 0))}</strong>
                <span class="badge bg-white text-dark border ms-1">${bhEscHtml(po.status)}</span>
                <span class="text-muted ms-1">(${bhFmtDate(po.datum)})</span>
              </li>
            `).join('')}
          </ul>
        </div>
      `;
    }

    // Abschluss-Optionen (Notiz + Warnungs-Quittierung)
    if (canWrite && !hasBlockers) {
      html += `
        <div class="border rounded-3 p-3 bg-light mt-2">
          <div class="mb-2">
            <label for="bh-closing-note" class="form-label small fw-bold text-dark mb-1">Optionale Abschluss-Notiz (z. B. Revisorenhinweis)</label>
            <textarea id="bh-closing-note" class="form-control form-control-sm" rows="2" placeholder="Optional: kurze Notiz für das Abschlussprotokoll..."></textarea>
          </div>
          ${hasWarnings ? `
            <div class="form-check mt-2">
              <input class="form-check-input" type="checkbox" id="bh-closing-ack-warnings" onchange="const b = document.getElementById('bh-btn-execute-closing'); if (b) b.disabled = !this.checked;">
              <label class="form-check-label small fw-semibold text-dark" for="bh-closing-ack-warnings">
                Ich habe die offenen Warnungen geprüft und möchte das Geschäftsjahr <strong>${year}</strong> trotzdem verbindlich abschliessen.
              </label>
            </div>
          ` : ''}
        </div>
      `;
    }
  } else {
    // Geschlossenes Jahr: Infos & Admin-Wiederöffnung
    html += _bhRenderClosingCheckItems(infos, 'info');

    if (isAdmin && preview.can_reopen) {
      html += `
        <div class="card border-danger-subtle mt-3 rounded-3">
          <div class="card-header bg-danger-subtle text-danger fw-bold py-2 px-3 small">
            <i class="fas fa-rotate-left me-1.5"></i>Geschäftsjahr ${year} wiedereröffnen (nur Admin)
          </div>
          <div class="card-body py-3 px-3 small">
            <p class="text-muted mb-2">
              Die Wiederöffnung bucht eine revisionssichere <strong>Storno-Gegenbuchung</strong> (<span class="font-monospace">STO-${year}-xxx</span>) und protokolliert deine Begründung dauerhaft. Die ursprüngliche Abschlussbuchung bleibt im Journal erhalten.
            </p>
            <div class="mb-2">
              <label for="bh-reopen-reason" class="form-label fw-bold text-dark mb-1">Begründung (Pflichtfeld, mind. 10 Zeichen)</label>
              <textarea id="bh-reopen-reason" class="form-control form-control-sm" rows="2" placeholder="z. B. Korrektur nach Rückmeldung der Revisoren..."></textarea>
            </div>
            <button type="button" class="btn btn-sm btn-danger fw-bold" id="bh-btn-reopen-year" onclick="bhExecuteReopenYear(${year})">
              <i class="fas fa-unlock me-1"></i>Jahr ${year} mit Storno wiedereröffnen
            </button>
          </div>
        </div>
      `;
    }
  }

  // Abschluss-Historie immer unten anhängen, falls vorhanden
  html += _bhRenderClosingHistory(preview.history, preview.legacy_closing);

  modalBody.innerHTML = html;

  if (modalFooter) {
    if (!isClosed && canWrite) {
      modalFooter.innerHTML = `
        <button type="button" class="btn btn-sm btn-outline-secondary" onclick="bhOpenYearClosingModal(${year})">
          <i class="fas fa-sync-alt me-1"></i>Prüfung aktualisieren
        </button>
        <div class="ms-auto d-flex gap-2">
          <button type="button" class="btn btn-sm btn-secondary" data-bs-dismiss="modal">Abbrechen</button>
          <button type="button" class="btn btn-sm btn-dark fw-bold px-3" id="bh-btn-execute-closing"
            onclick="bhExecuteYearClosing(${year})"
            ${(hasBlockers || hasWarnings) ? 'disabled' : ''}>
            <i class="fas fa-lock me-1"></i>Geschäftsjahr ${year} abschliessen
          </button>
        </div>
      `;
    } else {
      modalFooter.innerHTML = `
        <button type="button" class="btn btn-sm btn-outline-secondary" onclick="bhOpenYearClosingModal(${year})">
          <i class="fas fa-sync-alt me-1"></i>Aktualisieren
        </button>
        <button type="button" class="btn btn-sm btn-secondary ms-auto" data-bs-dismiss="modal">Schliessen</button>
      `;
    }
  }
};

// Öffnet das Modal und lädt die serverseitige Stichtagsvorschau
window.bhOpenYearClosingModal = async function (targetYear) {
  const year = Number(targetYear !== undefined && targetYear !== null ? targetYear : (window._bhYear || new Date().getFullYear()));
  const supa = typeof window.getBuchhaltungSupabaseClient === 'function' ? window.getBuchhaltungSupabaseClient() : null;
  if (!supa) {
    await window.bhAlert('Verbindungsfehler', 'Die Datenbankverbindung zu Supabase ist nicht verfügbar.', 'danger');
    return;
  }

  let modalEl = document.getElementById('bhModalYearClosing');
  if (!modalEl) {
    modalEl = document.createElement('div');
    modalEl.id = 'bhModalYearClosing';
    modalEl.className = 'modal fade';
    modalEl.tabIndex = -1;
    modalEl.setAttribute('aria-hidden', 'true');
    modalEl.innerHTML = `
      <div class="modal-dialog modal-dialog-centered modal-lg modal-dialog-scrollable">
        <div class="modal-content border-0 rounded-4 shadow">
          <div id="bh-year-closing-header" class="modal-header bg-dark text-white border-0 py-3 rounded-top-4">
            <h5 class="modal-title fw-bold" id="bh-year-closing-title">
              <i class="fas fa-calendar-check me-2"></i>Jahresabschluss-Assistent ${year}
            </h5>
            <button type="button" class="btn-close btn-close-white" data-bs-dismiss="modal" aria-label="Schliessen"></button>
          </div>
          <div class="modal-body p-4" id="bh-year-closing-body">
            <div class="text-center py-4">
              <div class="spinner-border text-primary" role="status"></div>
              <p class="mt-2 text-muted small mb-0">Prüfe Kontensalden per 31.12.${year}...</p>
            </div>
          </div>
          <div class="modal-footer bg-light border-0 py-2.5 px-4 rounded-bottom-4 d-flex align-items-center" id="bh-year-closing-footer">
            <button type="button" class="btn btn-sm btn-secondary ms-auto" data-bs-dismiss="modal">Schliessen</button>
          </div>
        </div>
      </div>
    `;
    document.body.appendChild(modalEl);
  } else {
    const body = document.getElementById('bh-year-closing-body');
    if (body) {
      body.innerHTML = `
        <div class="text-center py-4">
          <div class="spinner-border text-primary" role="status"></div>
          <p class="mt-2 text-muted small mb-0">Prüfe Kontensalden per 31.12.${year}...</p>
        </div>
      `;
    }
  }

  const bsModal = bootstrap.Modal.getOrCreateInstance(modalEl);
  bsModal.show();

  try {
    const { data, error } = await supa.rpc('preview_accounting_year_close', { p_year: year });
    if (error) throw error;
    window._bhClosingPreview = data;
    window.bhRenderYearClosingModalContent(data);
  } catch (err) {
    console.error('Fehler bei preview_accounting_year_close:', err);
    const body = document.getElementById('bh-year-closing-body');
    if (body) {
      body.innerHTML = `
        <div class="alert alert-danger mb-0">
          <i class="fas fa-exclamation-triangle me-2"></i>
          <strong>Prüfung fehlgeschlagen:</strong> ${bhEscHtml(err?.message || String(err))}
        </div>
      `;
    }
  }
};

// Führt den atomaren Abschluss-RPC aus
window.bhExecuteYearClosing = async function (year) {
  const preview = window._bhClosingPreview;
  if (!preview || Number(preview.year) !== Number(year)) {
    await window.bhAlert('Hinweis', 'Bitte lade die Abschlussvorschau zuerst neu.', 'warning');
    return;
  }
  if (!window.bhCanWrite || !window.bhCanWrite()) {
    await window.bhAlert('Keine Berechtigung', 'Du hast keine Schreibberechtigung für die Buchhaltung.', 'warning');
    return;
  }

  const hasWarnings = Array.isArray(preview.warnings) && preview.warnings.length > 0;
  const ackCheckbox = document.getElementById('bh-closing-ack-warnings');
  const acknowledged = hasWarnings ? Boolean(ackCheckbox && ackCheckbox.checked) : true;
  if (hasWarnings && !acknowledged) {
    await window.bhAlert('Bestätigung fehlt', 'Bitte bestätige zuerst die offenen Warnungen über die Checkbox.', 'warning');
    return;
  }

  const noteEl = document.getElementById('bh-closing-note');
  const note = noteEl ? noteEl.value.trim() : '';
  const expectedNetIncome = Number(preview.net_income || 0);
  const bp = preview.booking_preview || {};

  const summaryMsg = bp.is_zero_result
    ? `Möchtest du das Geschäftsjahr <strong>${year}</strong> verbindlich abschliessen?<br><br>Ergebnis: <strong>CHF 0.00</strong> (keine 0-CHF-Journalbuchung). Danach sind Buchungen, Änderungen und Budgets für ${year} serverseitig gesperrt.`
    : `Möchtest du das Geschäftsjahr <strong>${year}</strong> verbindlich abschliessen?<br><br>Buchung per <strong>31.12.${year}</strong>:<br>Beleg <span class="font-monospace">${bhEscHtml(bp.beleg_nr)}</span> &middot; <strong>Soll ${bhEscHtml(bp.konto_soll)} an Haben ${bhEscHtml(bp.konto_haben)}</strong> &middot; <strong>${bhEscHtml(fmtChf(Number(bp.betrag || 0)))}</strong><br><br>Danach sind Buchungen, Änderungen und Budgets für ${year} serverseitig gesperrt.`;

  const confirmed = await window.bhConfirm(`Geschäftsjahr ${year} abschliessen?`, summaryMsg, {
    type: 'warning',
    confirmText: `Jetzt verbindlich abschliessen`,
    cancelText: 'Abbrechen',
    focusCancel: true
  });
  if (!confirmed) return;

  const supa = typeof window.getBuchhaltungSupabaseClient === 'function' ? window.getBuchhaltungSupabaseClient() : null;
  if (!supa) {
    await window.bhAlert('Verbindungsfehler', 'Die Datenbankverbindung zu Supabase ist nicht verfügbar.', 'danger');
    return;
  }

  const runClose = async () => {
    try {
      const { data, error } = await supa.rpc('close_accounting_year', {
        p_year: Number(year),
        p_expected_net_income: expectedNetIncome,
        p_acknowledge_warnings: acknowledged,
        p_note: note || null
      });
      if (error) throw error;

      if (typeof window.showSuccess === 'function') {
        window.showSuccess(`Geschäftsjahr ${year} erfolgreich abgeschlossen!`);
      } else {
        await window.bhAlert('Abgeschlossen', `Das Geschäftsjahr ${year} wurde erfolgreich abgeschlossen (${data?.is_zero_result ? 'CHF 0.00 ohne Journalbuchung' : 'Beleg ' + bhEscHtml(data?.beleg_nr || '')}).`, 'info');
      }

      if (typeof window.loadBuchhaltungData === 'function') {
        await window.loadBuchhaltungData(true, true);
      }
      await window.bhOpenYearClosingModal(year);
    } catch (err) {
      const msg = String(err?.message || err);
      if (msg.includes('STALE_NET_INCOME')) {
        await window.bhAlert('Ansicht veraltet', 'Das Jahresergebnis hat sich zwischenzeitlich geändert. Ich lade die Vorschau jetzt neu, damit du die aktuellen Zahlen prüfen kannst.', 'warning');
        await window.bhOpenYearClosingModal(year);
        return;
      }
      await window.bhAlert('Abschluss fehlgeschlagen', `Der Jahresabschluss ${year} konnte nicht ausgeführt werden:<br>${bhEscHtml(msg)}`, 'danger');
    }
  };

  if (window.UIButtonKit && typeof window.UIButtonKit.withLoading === 'function') {
    await window.UIButtonKit.withLoading('#bh-btn-execute-closing', runClose);
  } else {
    await runClose();
  }
};

// Führt die revisionssichere Wiederöffnung mit Storno-Gegenbuchung aus (nur admin)
window.bhExecuteReopenYear = async function (year) {
  if (!(typeof window.bhIsAdmin === 'function' && window.bhIsAdmin())) {
    await window.bhAlert('Keine Berechtigung', 'Nur Administratoren dürfen ein abgeschlossenes Geschäftsjahr wiedereröffnen.', 'warning');
    return;
  }

  const reasonEl = document.getElementById('bh-reopen-reason');
  const reason = reasonEl ? reasonEl.value.trim() : '';
  if (reason.length < 10) {
    await window.bhAlert('Begründung erforderlich', 'Bitte gib eine aussagekräftige Begründung mit mindestens 10 Zeichen ein.', 'warning');
    return;
  }

  const confirmed = await window.bhConfirm(
    `Geschäftsjahr ${year} wiedereröffnen?`,
    `Es wird eine revisionssichere <strong>Storno-Gegenbuchung</strong> (<span class="font-monospace">STO-${year}-xxx</span>) erstellt und der Periodenschutz für <strong>${year}</strong> aufgehoben.<br><br>Grund: «${bhEscHtml(reason)}»`,
    { type: 'danger', confirmText: 'Mit Storno wiedereröffnen', cancelText: 'Abbrechen', focusCancel: true }
  );
  if (!confirmed) return;

  const supa = typeof window.getBuchhaltungSupabaseClient === 'function' ? window.getBuchhaltungSupabaseClient() : null;
  if (!supa) {
    await window.bhAlert('Verbindungsfehler', 'Die Datenbankverbindung zu Supabase ist nicht verfügbar.', 'danger');
    return;
  }

  const runReopen = async () => {
    try {
      const { data, error } = await supa.rpc('reopen_accounting_year', {
        p_year: Number(year),
        p_reason: reason
      });
      if (error) throw error;

      if (typeof window.showSuccess === 'function') {
        window.showSuccess(`Geschäftsjahr ${year} wiedereröffnet (Storno ${data?.reversal_beleg_nr || 'ohne Journalbuchung'}).`);
      } else {
        await window.bhAlert('Wiedereröffnet', `Das Geschäftsjahr ${year} wurde wiedereröffnet${data?.reversal_beleg_nr ? ` (Stornobeleg ${bhEscHtml(data.reversal_beleg_nr)})` : ''}.`, 'info');
      }

      if (typeof window.loadBuchhaltungData === 'function') {
        await window.loadBuchhaltungData(true, true);
      }
      await window.bhOpenYearClosingModal(year);
    } catch (err) {
      await window.bhAlert('Wiederöffnung fehlgeschlagen', bhEscHtml(err?.message || String(err)), 'danger');
    }
  };

  if (window.UIButtonKit && typeof window.UIButtonKit.withLoading === 'function') {
    await window.UIButtonKit.withLoading('#bh-btn-reopen-year', runReopen);
  } else {
    await runReopen();
  }
};
