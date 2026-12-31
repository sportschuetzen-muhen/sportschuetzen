// === SUB-MODUL: VERMIETUNG - LISTE & FILTER & SORTIERUNG ===

let currentSortField = 'datum';

// Gemeinsamer Helper für den Zahlungsstatus-Badge (Desktop-Tabelle & Mobile-Cards)
function getVermietungPaymentBadgeHtml(d) {
  const sRaiff = String(d.status_raiffeisen || (d.raw && d.raw.status_raiffeisen) || '').toLowerCase();
  const isFibu = sRaiff === 'fibu_gebucht';
  const isBankNotified = sRaiff === 'bank_notified' || sRaiff === 'info_mail' || (d.is_paid && !isFibu);

  if (isFibu) {
    return `
      <div class="mt-1">
        <span class="badge rounded-pill text-white px-2 py-1"
              style="background-color: #166534; font-size: 0.69rem; font-weight: 600; letter-spacing: 0.2px;"
              title="Zahlung in FIBU via CAMT verbucht (${escapeHtml(d.datum_raiffeisen || '')})">
          <i class="fas fa-check-double me-1" aria-hidden="true"></i>FIBU gebucht
        </span>
      </div>`;
  }
  if (isBankNotified) {
    return `
      <div class="mt-1">
        <span class="badge rounded-pill px-2 py-1"
              style="background-color: #dcfce7; color: #15803d; border: 1px solid #86efac; font-size: 0.69rem; font-weight: 600; letter-spacing: 0.2px;"
              title="Info-Mail Bank erhalten (${escapeHtml(d.datum_raiffeisen || '')})">
          <i class="fas fa-envelope-open-text me-1" aria-hidden="true"></i>Info-Mail Bank
        </span>
      </div>`;
  }
  return '';
}

// Generiert Tabellenzeilen für Reservationen mit modernem Hover-Effekt und TableKit Spalten-IDs
function renderVermietungRows(daten) {
  if (!daten || daten.length === 0) {
    return '<tr><td colspan="8" class="text-center text-muted py-4"><i class="fas fa-inbox fa-2x mb-2 text-muted" style="opacity:0.3;"></i><br>Keine Reservationen gefunden</td></tr>';
  }
  return daten.map(d => {
    const statusColor = getStatusColor(d.status);
    const statusLabel = getStatusLabel(d.status);
    const rowId = d.id || d.row;
    const paymentBadge = getVermietungPaymentBadgeHtml(d);

    return `
      <tr style="cursor:pointer; vertical-align: middle;" onclick="openVermietungModal('${rowId}')">
        <td data-col-id="mietdatum" class="fw-bold text-nowrap">${escapeHtml(d.mietdatum || '–')}</td>
        <td data-col-id="name">${escapeHtml((d.vorname || '') + ' ' + (d.nachname || ''))}</td>
        <td data-col-id="vertragsnr" class="text-nowrap"><small class="badge bg-light text-dark border fw-semibold">${escapeHtml(d.vertragsnr || '')}</small></td>
        <td data-col-id="festbeginn" class="text-nowrap">${escapeHtml(d.festbeginn || '–')}</td>
        <td data-col-id="kontakt"><small class="text-muted">${escapeHtml(d.email || d.telefon || '–')}</small></td>
        <td data-col-id="mietbetrag" class="fw-bold text-dark text-nowrap">${escapeHtml(d.mietbetrag || '–')}</td>
        <td data-col-id="status" class="text-nowrap">
          <span class="badge px-2 py-1 rounded-pill" style="background:${statusColor}22; color:${statusColor}; border: 1px solid ${statusColor}44; font-size:0.75rem; font-weight:600;">
            ${escapeHtml(statusLabel)}
          </span>
          ${paymentBadge}
        </td>
        <td data-col-id="aktionen" class="text-end">
          <button type="button" class="btn btn-outline-secondary btn-sm py-0 px-2 vm-row-detail-btn" style="font-size:0.8rem; font-weight:bold;"
                  aria-label="Details öffnen"
                  onclick="event.stopPropagation();openVermietungModal('${rowId}')">›
          </button>
        </td>
      </tr>`;
  }).join('');
}

// Rendert Reservationen als Mobile- & iPad-Hochformat-Cards (bis 991px) ohne verschachtelte interaktive Elemente
function renderVermietungMobileCards(daten) {
  if (!daten || daten.length === 0) {
    return '<div class="col-12"><div class="text-center text-muted py-4 border rounded bg-white"><i class="fas fa-inbox fa-2x mb-2 text-muted" style="opacity:0.3;" aria-hidden="true"></i><br>Keine Reservationen gefunden</div></div>';
  }
  return daten.map((d, idx) => {
    const statusColor = getStatusColor(d.status);
    const statusLabel = getStatusLabel(d.status);
    const rowId = String(d.id || d.row || '');
    const fullName = `${d.vorname || ''} ${d.nachname || ''}`.trim() || '–';
    const paymentBadge = getVermietungPaymentBadgeHtml(d);
    const contactText = d.email || d.telefon || '';
    const hasFestbeginn = d.festbeginn && d.festbeginn !== '–';

    return `
      <div class="col-12 col-md-6" role="listitem">
        <article class="card vm-mobile-card border-0 shadow-sm h-100 position-relative p-3"
                 style="border-left: 4px solid ${statusColor} !important;"
                 aria-labelledby="vm-card-title-${idx}">
          <div class="d-flex flex-wrap justify-content-between align-items-start gap-2 mb-2">
            <span class="fw-bold text-dark text-nowrap">${escapeHtml(d.mietdatum || '–')}</span>
            <div class="text-end">
              <span class="badge px-2 py-1 rounded-pill" style="background:${statusColor}22; color:${statusColor}; border: 1px solid ${statusColor}44; font-size:0.74rem; font-weight:600;">
                ${escapeHtml(statusLabel)}
              </span>
              ${paymentBadge}
            </div>
          </div>

          <h6 id="vm-card-title-${idx}" class="fw-bold text-dark mb-2">${escapeHtml(fullName)}</h6>

          <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-2">
            <span class="badge bg-light text-dark border fw-semibold">${escapeHtml(d.vertragsnr || '–')}</span>
            <span class="fw-bold text-dark text-nowrap">${escapeHtml(d.mietbetrag || '–')}</span>
          </div>

          ${(hasFestbeginn || contactText) ? `
          <div class="small text-muted mb-2 text-break">
            ${hasFestbeginn ? `<span class="me-2 text-nowrap"><i class="far fa-clock me-1" aria-hidden="true"></i>${escapeHtml(d.festbeginn)}</span>` : ''}
            ${contactText ? `<span><i class="far fa-envelope me-1" aria-hidden="true"></i>${escapeHtml(contactText)}</span>` : ''}
          </div>` : ''}

          <div class="mt-auto pt-2 border-top d-flex justify-content-end">
            <button type="button"
                    class="btn btn-sm btn-outline-primary stretched-link vm-card-detail-btn"
                    data-vm-open-id="${escapeHtml(rowId)}"
                    aria-label="Details für ${escapeHtml(fullName)} (${escapeHtml(d.vertragsnr || d.mietdatum || '')}) öffnen">
              Details <i class="fas fa-chevron-right ms-1" aria-hidden="true"></i>
            </button>
          </div>
        </article>
      </div>`;
  }).join('');
}

// Filtert Reservationen über Klick-Pill-Schaltflächen
function filterVermietungPill(filter) {
  aktuellerFilter = filter;
  
  // Alle Pills aktualisieren (Aktiv/Inaktiv Klasse & aria-pressed setzen)
  const pills = document.querySelectorAll('#vermietung-filter-pills .filter-pill');
  const mapping = { alle: 0, offen: 1, gemahnt: 2, bezahlt: 3, storniert: 4, anfragen: 5 };
  pills.forEach((pill, i) => {
    const pillFilter = pill.getAttribute('data-filter');
    const isActive = pillFilter ? pillFilter === filter : i === mapping[filter];
    pill.classList.toggle('active', isActive);
    pill.setAttribute('aria-pressed', isActive ? 'true' : 'false');
  });

  applyFiltersAndSearch();
}

// Sucht in Echtzeit innerhalb der Reservationen
function searchReservations(query) {
  reservationSearchQuery = query;
  applyFiltersAndSearch();
}

// Sucht und filtert gleichzeitig mit Spalten-Sichtbarkeit Synchronisation
function applyFiltersAndSearch() {
  const query = (reservationSearchQuery || '').toLowerCase().trim();
  let gefiltert = vermietungDaten;
  
  // 1. Status Filter anwenden
  if (aktuellerFilter === 'offen') {
    gefiltert = vermietungDaten.filter(d => {
      const s = String(d.status || '').toLowerCase();
      return s.includes("01") || s === 'contract_sent';
    });
  } else if (aktuellerFilter === 'gemahnt') {
    gefiltert = vermietungDaten.filter(d => {
      const s = String(d.status || '').toLowerCase();
      return s.includes("02") || s === 'reminded';
    });
  } else if (aktuellerFilter === 'bezahlt') {
    gefiltert = vermietungDaten.filter(d => {
      const s = String(d.status || '').toLowerCase();
      return s.includes("03") || s.includes("04") || s === 'paid' || s === 'keys_issued' || s === 'completed';
    });
  } else if (aktuellerFilter === 'storniert') {
    gefiltert = vermietungDaten.filter(d => {
      const s = String(d.status || '').toLowerCase();
      return s.includes("05") || s === 'cancelled';
    });
  } else if (aktuellerFilter === 'anfragen') {
    gefiltert = vermietungDaten.filter(d => {
      const s = String(d.status || '').toLowerCase();
      return d.is_inquiry === true || s === 'inquiry';
    });
  }

  // 2. Suchtext Filter anwenden
  if (query) {
    gefiltert = gefiltert.filter(d => {
      const fullname = ((d.vorname || '') + ' ' + (d.nachname || '')).toLowerCase();
      return fullname.includes(query) ||
             (d.vertragsnr || '').toLowerCase().includes(query) ||
             (d.email || '').toLowerCase().includes(query) ||
             (d.mietdatum || '').toLowerCase().includes(query) ||
             (d.festbeginn || '').toLowerCase().includes(query) ||
             (d.telefon || '').toLowerCase().includes(query) ||
             (d.wohnort || '').toLowerCase().includes(query);
    });
  }

  const tbody = document.getElementById('vermietung-tbody');
  if (tbody) {
    tbody.innerHTML = renderVermietungRows(gefiltert);
    // Bestehenden TableKit-Zustand synchronisieren, ohne TableKit neu zu initialisieren
    if (window._vmTableController && typeof window._vmTableController.sync === 'function') {
      window._vmTableController.sync();
    } else {
      if (window._vmColReorder && typeof window._vmColReorder.apply === 'function') {
        window._vmColReorder.apply();
      }
      if (window._vmColToggle && typeof window._vmColToggle.apply === 'function') {
        window._vmColToggle.apply();
      }
    }
  }

  // Mobile- & iPad-Hochformat-Cards synchron aus demselben gefilterten Datensatz aktualisieren
  const mobileCards = document.getElementById('vermietung-mobile-cards');
  if (mobileCards) {
    mobileCards.innerHTML = renderVermietungMobileCards(gefiltert);
  }
}

// Suchfunktion für Stornorückmeldungen
function searchFeedback(query) {
  feedbackSearchQuery = query;
  renderFeedbackCards();
}

// Rendert die Stornorückmeldungen als übersichtliche Cards mit Dringlichkeits-Highlight
function renderFeedbackCards() {
  const container = document.getElementById('feedback-cards-container');
  if (!container) return;

  const query = (feedbackSearchQuery || '').toLowerCase().trim();
  const filtered = stornoFeedbackDaten.filter(f => {
    if (!query) return true;
    return (f.vertragsnr || '').toLowerCase().includes(query) ||
           (f.grund || '').toLowerCase().includes(query) ||
           (f.bemerkung || '').toLowerCase().includes(query) ||
           (f.zeitstempel || '').toLowerCase().includes(query);
  });

  if (filtered.length === 0) {
    container.innerHTML = '<div class="text-center text-muted py-5"><i class="fas fa-comment-slash fa-2x mb-2" style="opacity:0.3;"></i><br>Keine Stornorückmeldungen vorhanden</div>';
    return;
  }

  container.innerHTML = filtered.map(f => {
    const isUrgent = Boolean(f.is_urgent || (f.grund && f.grund.includes("bereits getätigt")));
    return `
      <div class="card feedback-card ${isUrgent ? 'urgent' : ''} shadow-sm mb-3 p-3 border-0">
        <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-2">
          <span class="badge rounded-pill ${isUrgent ? 'bg-danger text-white' : 'bg-secondary-subtle text-secondary border border-secondary-subtle'} px-2 py-1" style="font-size: 0.72rem; font-weight:600;">
            ${isUrgent ? '⚠️ Dringend: Zahlung erfolgt' : 'Storno-Rückmeldung'}
          </span>
          <small class="text-muted fw-semibold"><i class="far fa-calendar-alt me-1"></i>${escapeHtml(f.zeitstempel)}</small>
        </div>
        <h6 class="fw-bold text-dark mb-1">Vertrags-Nr.: <span class="text-primary">${escapeHtml(f.vertragsnr)}</span></h6>
        <p class="mb-2" style="font-size:0.88rem;"><strong>Grund:</strong> <span class="${isUrgent ? 'text-danger fw-bold' : 'text-dark fw-semibold'}">${escapeHtml(f.grund)}</span></p>
        ${f.bemerkung ? `
          <div class="mt-2 p-2 bg-light border-start ${isUrgent ? 'border-danger' : 'border-secondary-subtle'} rounded-end" style="font-style: italic; font-size:0.85rem;">
            💬 "${escapeHtml(f.bemerkung)}"
          </div>
        ` : ''}
      </div>
    `;
  }).join('');
}

// Synchronisiert Desktop-Tabellenheader (aria-sort/Icons) und mobiles Sortier-Control auf denselben Zustand
function syncVermietungSortUi() {
  const activeColId = currentSortField === 'datum' ? 'mietdatum' : (currentSortField === 'betrag' ? 'mietbetrag' : currentSortField);

  document.querySelectorAll('#vermietung-table th.tk-sortable').forEach(th => {
    th.classList.remove('tk-sort-asc', 'tk-sort-desc');
    th.setAttribute('aria-sort', 'none');
    const icon = th.querySelector('.tk-sort-icon');
    if (icon) icon.className = 'fas fa-sort text-muted ms-1 tk-sort-icon';
  });

  const activeTh = document.querySelector(`#vermietung-table th[data-col-id="${activeColId}"]`);
  if (activeTh) {
    activeTh.classList.add(sortAsc ? 'tk-sort-asc' : 'tk-sort-desc');
    activeTh.setAttribute('aria-sort', sortAsc ? 'ascending' : 'descending');
    const icon = activeTh.querySelector('.tk-sort-icon');
    if (icon) {
      icon.className = `fas fa-sort-${sortAsc ? 'up' : 'down'} text-primary ms-1 tk-sort-icon`;
    }
  }

  const fieldSelect = document.getElementById('vm-mobile-sort-field');
  if (fieldSelect && fieldSelect.value !== currentSortField) {
    fieldSelect.value = currentSortField;
  }

  const dirBtn = document.getElementById('vm-mobile-sort-dir');
  if (dirBtn) {
    dirBtn.setAttribute('aria-pressed', sortAsc ? 'false' : 'true');
    dirBtn.setAttribute('aria-label', sortAsc ? 'Aktuell aufsteigend – auf absteigend umstellen' : 'Aktuell absteigend – auf aufsteigend umstellen');
    dirBtn.innerHTML = sortAsc
      ? '<i class="fas fa-sort-amount-down-alt me-1" aria-hidden="true"></i>Aufsteigend'
      : '<i class="fas fa-sort-amount-up me-1" aria-hidden="true"></i>Absteigend';
  }
}

// Sortiert die Reservationen flexibel nach beliebigen Spalten auf- oder absteigend
function sortVermietung(field = 'datum', opts = {}) {
  const options = (opts && typeof opts === 'object') ? opts : {};
  if (options.toggleDirection) {
    currentSortField = field || currentSortField;
    sortAsc = !sortAsc;
  } else if (options.preserveDirection) {
    currentSortField = field;
  } else if (currentSortField === field) {
    sortAsc = !sortAsc;
  } else {
    currentSortField = field;
    sortAsc = true;
  }

  const toDate = d => {
    if (d.start_date_iso) return new Date(d.start_date_iso);
    const p = (d.mietdatum || "").split(".");
    return p.length === 3 ? new Date(p[2], p[1]-1, p[0]) : new Date(0);
  };

  const sorted = [...vermietungDaten].sort((a, b) => {
    let res = 0;
    if (currentSortField === 'datum') {
      res = toDate(a) - toDate(b);
    } else if (currentSortField === 'name') {
      const na = `${a.last_name || a.nachname || ''} ${a.first_name || a.vorname || ''}`.toLowerCase();
      const nb = `${b.last_name || b.nachname || ''} ${b.first_name || b.vorname || ''}`.toLowerCase();
      res = na.localeCompare(nb, 'de');
    } else if (currentSortField === 'vertragsnr') {
      res = (a.vertragsnr || '').localeCompare(b.vertragsnr || '');
    } else if (currentSortField === 'festbeginn') {
      res = (a.festbeginn || '').localeCompare(b.festbeginn || '');
    } else if (currentSortField === 'kontakt') {
      res = (a.email || a.telefon || '').localeCompare(b.email || b.telefon || '');
    } else if (currentSortField === 'betrag') {
      const amtA = Number(a.betrag_raw || 0);
      const amtB = Number(b.betrag_raw || 0);
      res = amtA - amtB;
    } else if (currentSortField === 'status') {
      res = (a.status || '').localeCompare(b.status || '');
    }
    return sortAsc ? res : -res;
  });

  vermietungDaten = sorted;
  applyFiltersAndSearch();
  syncVermietungSortUi();
}

