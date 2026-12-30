// =====================================================================
// MODUL: RECHNUNGEN & PDF-COCKPIT - ARTIKELSTAMM & STANDARD-POSITIONEN
// =====================================================================

const RN_TEMPLATE_DEFAULT_CATEGORIES = [
  { value: 'Vermietung', label: 'Schützenhaus Vermietung', defaultKonto: '3650' },
  { value: 'Konsumationen', label: 'Konsumationen (Essen / Getränke / Arbeit)', defaultKonto: '3651' },
  { value: 'Schulsport', label: 'Schulsport / Kurse', defaultKonto: '3424' },
  { value: 'Sonstige', label: 'Sonstige / Diverse', defaultKonto: '3650' }
];

function rnGetCategoryDefaultKonto(category) {
  const match = RN_TEMPLATE_DEFAULT_CATEGORIES.find(c => c.value === category);
  return match ? match.defaultKonto : '';
}

function rnGetCategoryBadgeClass(category) {
  if (category === 'Vermietung') return 'bg-primary-subtle text-primary border border-primary-subtle';
  if (category === 'Konsumationen') return 'bg-success-subtle text-success border border-success-subtle';
  if (category === 'Schulsport') return 'bg-danger-subtle text-danger border border-danger-subtle';
  return 'bg-light text-dark border';
}

// Schweizer Preis-Eingabe fehlertolerant parsen (Punkt & Komma, Tausender-Apostroph)
function rnParseChfInput(raw) {
  const str = String(raw ?? '').trim();
  if (str === '') return { empty: true, invalid: false, value: 0 };

  let normalized = str.replace(/[\s'’]/g, '');
  const hasComma = normalized.includes(',');
  const hasDot = normalized.includes('.');
  if (hasComma && hasDot) {
    return { empty: false, invalid: true, value: NaN };
  }
  if (hasComma) {
    if ((normalized.match(/,/g) || []).length > 1) {
      return { empty: false, invalid: true, value: NaN };
    }
    normalized = normalized.replace(',', '.');
  } else if ((normalized.match(/\./g) || []).length > 1) {
    return { empty: false, invalid: true, value: NaN };
  }

  if (!/^\d+(\.\d+)?$/.test(normalized)) {
    return { empty: false, invalid: true, value: NaN };
  }

  const num = Number(normalized);
  if (!Number.isFinite(num) || num < 0) {
    return { empty: false, invalid: true, value: NaN };
  }

  return {
    empty: false,
    invalid: false,
    value: Math.round(num * 100) / 100
  };
}

function rnFormatPriceInputValue(val) {
  const num = Number(val);
  return Number.isFinite(num) && num > 0 ? num.toFixed(2) : '';
}

function rnResolveKontoLabel(kontoNr) {
  const nr = String(kontoNr || '').split('|')[0].trim();
  if (!nr || !Array.isArray(window._bhKontenrahmen)) return '';
  const hit = window._bhKontenrahmen.find(k => String(k.konto) === nr);
  return hit && hit.bezeichnung ? String(hit.bezeichnung) : '';
}

function rnFormatKontoInputValue(kontoNr) {
  const nr = String(kontoNr || '').split('|')[0].trim();
  if (!nr) return '';
  const label = rnResolveKontoLabel(nr);
  return label ? `${nr} | ${label}` : nr;
}

function rnBuildTemplateRowsHtml(templates) {
  if (!templates.length) {
    return `<tr><td colspan="5" class="text-center text-muted py-4"><i class="fas fa-info-circle me-2"></i>Keine passenden Standard-Positionen gefunden.</td></tr>`;
  }

  const sortedTemplates = [...templates].sort((a, b) => {
    const catCmp = (a.category || '').localeCompare(b.category || '', 'de-CH');
    if (catCmp !== 0) return catCmp;
    return (a.desc || '').localeCompare(b.desc || '', 'de-CH');
  });

  return sortedTemplates.map((t) => {
    const priceNum = Number(t.price || 0);
    const priceLabel = priceNum > 0
      ? (window.UIFormatKit && typeof window.UIFormatKit.formatCurrency === 'function'
          ? window.UIFormatKit.formatCurrency(priceNum)
          : `CHF ${priceNum.toFixed(2)}`)
      : '<span class="text-muted fw-normal">Flexibler Preis</span>';

    const cat = t.category || 'Sonstige';
    const catBadge = rnGetCategoryBadgeClass(cat);
    const safeId = escapeJs(String(t.id || ''));
    const dataId = escapeHtml(String(t.id || ''));
    const kontoVal = String(t.habenkonto || t.konto || '').trim();
    const kontoLabel = rnResolveKontoLabel(kontoVal);

    const kontoHtml = kontoVal
      ? `<div class="d-flex flex-column align-items-center" title="${escapeHtml(kontoLabel ? `${kontoVal} – ${kontoLabel}` : kontoVal)}">
           <span class="badge bg-light text-primary font-monospace border">${escapeHtml(kontoVal)}</span>
           ${kontoLabel ? `<span class="text-muted small text-truncate mt-0.5" style="max-width: 170px; font-size: 11px;">${escapeHtml(kontoLabel)}</span>` : ''}
         </div>`
      : '<span class="text-muted small">–</span>';

    return `
      <tr class="bh-account-row" data-id="${dataId}" data-price="${priceNum}">
        <td data-col-id="cat" data-cell="cat" class="tk-col-cat"><span class="badge ${catBadge} px-2.5 py-1.5">${escapeHtml(cat)}</span></td>
        <td data-col-id="desc" data-cell="desc" class="fw-bold text-dark tk-col-desc">${escapeHtml(t.desc)}</td>
        <td data-col-id="price" data-cell="price" class="text-end font-monospace fw-bold tk-col-price">${priceLabel}</td>
        <td data-col-id="konto" data-cell="konto" class="text-center tk-col-konto">${kontoHtml}</td>
        <td data-col-id="actions" class="text-end tk-col-actions">
          <button type="button" class="btn btn-xs btn-outline-warning me-1 write-protected" onclick="rnOpenTemplateModal('${safeId}')" aria-label="Position ${escapeHtml(t.desc)} bearbeiten" title="Position bearbeiten">
            <i class="fas fa-edit" aria-hidden="true"></i>
          </button>
          <button type="button" class="btn btn-xs btn-outline-danger write-protected" onclick="rnDeleteTemplate('${safeId}')" aria-label="Position ${escapeHtml(t.desc)} löschen" title="Position löschen">
            <i class="fas fa-trash-alt" aria-hidden="true"></i>
          </button>
        </td>
      </tr>
    `;
  }).join('');
}

function rnGetFilteredTemplates() {
  const all = Array.isArray(window._invoiceTemplates) ? window._invoiceTemplates : [];
  const search = String(window._rnTemplatesSearch || '').trim().toLowerCase();
  const catFilter = String(window._rnTemplatesCategoryFilter || 'alle');

  return all.filter(t => {
    if (catFilter !== 'alle' && (t.category || 'Sonstige') !== catFilter) {
      return false;
    }
    if (!search) return true;
    const kontoVal = String(t.habenkonto || t.konto || '');
    const kontoLabel = rnResolveKontoLabel(kontoVal);
    const haystack = `${t.desc || ''} ${t.category || ''} ${kontoVal} ${kontoLabel}`.toLowerCase();
    return haystack.includes(search);
  });
}

window.rnUpdateTemplatesTableBody = function() {
  const tbody = document.getElementById('rn-templates-tbody');
  if (!tbody) return;
  const all = Array.isArray(window._invoiceTemplates) ? window._invoiceTemplates : [];
  const filtered = rnGetFilteredTemplates();
  tbody.innerHTML = rnBuildTemplateRowsHtml(filtered);

  const countEl = document.getElementById('rn-templates-count');
  if (countEl) {
    countEl.textContent = filtered.length === all.length
      ? `${all.length} Position${all.length === 1 ? '' : 'en'}`
      : `${filtered.length} / ${all.length}`;
  }

  if (typeof window.rnApplyWriteProtection === 'function') {
    window.rnApplyWriteProtection(tbody);
  }
};

window.rnOnTemplatesSearchInput = function(val) {
  window._rnTemplatesSearch = val;
  window.rnUpdateTemplatesTableBody();
};

window.rnOnTemplatesCategoryChange = function(val) {
  window._rnTemplatesCategoryFilter = val;
  window.rnUpdateTemplatesTableBody();
};

window.rnExportTemplatesToExcel = function() {
  if (window.UIExportKit && typeof window.UIExportKit.tableToExcel === 'function') {
    window.UIExportKit.tableToExcel('#rn-templates-table', {
      filename: 'Artikelstamm_Standardpositionen',
      sheetName: 'Artikelstamm',
      excludeHiddenColumns: true
    });
  } else if (window.UIConfirmKit) {
    window.UIConfirmKit.alert({
      title: 'Export-Fehler',
      message: 'Das UIExportKit steht derzeit nicht zur Verfügung.',
      type: 'danger'
    });
  } else if (typeof showError === 'function') {
    showError('Das UIExportKit steht derzeit nicht zur Verfügung.');
  }
};

window.renderTabTemplates = function(content) {
  if (typeof window.rnInitializeTemplates === 'function') {
    window.rnInitializeTemplates();
  }
  window._rnTemplatesSearch = window._rnTemplatesSearch || '';
  window._rnTemplatesCategoryFilter = window._rnTemplatesCategoryFilter || 'alle';

  // Kontenrahmen einmalig nachladen, falls noch leer (z. B. direkter Einstieg in Rechnungen)
  if ((!Array.isArray(window._bhKontenrahmen) || window._bhKontenrahmen.length === 0)
      && !window._rnTemplatesKontenTried
      && typeof window.rnEnsureKontenrahmen === 'function') {
    window._rnTemplatesKontenTried = true;
    window.rnEnsureKontenrahmen().then(list => {
      if (Array.isArray(list) && list.length > 0 && window._rechnungenActiveTab === 'templates') {
        renderActiveRechnungenTab();
      }
    }).catch(() => {});
  }

  const allTemplates = Array.isArray(window._invoiceTemplates) ? window._invoiceTemplates : [];
  const filteredTemplates = rnGetFilteredTemplates();

  // Alle vorhandenen Kategorien inkl. Standardkategorien sammeln
  const categorySet = new Set(RN_TEMPLATE_DEFAULT_CATEGORIES.map(c => c.value));
  allTemplates.forEach(t => {
    if (t.category) categorySet.add(t.category);
  });
  const categoryOptions = [...categorySet]
    .sort((a, b) => a.localeCompare(b, 'de-CH'))
    .map(cat => `<option value="${escapeHtml(cat)}" ${window._rnTemplatesCategoryFilter === cat ? 'selected' : ''}>${escapeHtml(cat)}</option>`)
    .join('');

  const countLabel = filteredTemplates.length === allTemplates.length
    ? `${allTemplates.length} Position${allTemplates.length === 1 ? '' : 'en'}`
    : `${filteredTemplates.length} / ${allTemplates.length}`;

  content.innerHTML = `
    <div class="card border border-light shadow-sm p-3 p-md-4">
      <div class="d-flex justify-content-between align-items-center mb-3 flex-wrap gap-2">
        <div class="d-flex align-items-center gap-2 flex-wrap">
          <h5 class="fw-bold text-primary mb-0"><i class="fas fa-boxes-stacked me-2" aria-hidden="true"></i>Artikelstamm & Standard-Positionen verwalten</h5>
          <span class="badge bg-primary-subtle text-primary border border-primary-subtle rounded-pill" id="rn-templates-count" role="status" aria-live="polite">${escapeHtml(countLabel)}</span>
        </div>
        <div class="d-flex gap-2 align-items-center flex-wrap">
          <div id="rn-templates-col-toggle"></div>
          <button type="button" class="btn btn-sm btn-outline-success fw-semibold" onclick="rnExportTemplatesToExcel()" title="Als Excel-Datei exportieren">
            <i class="fas fa-file-excel me-1" aria-hidden="true"></i> Excel
          </button>
          <button type="button" class="btn btn-sm btn-success fw-bold shadow-sm write-protected" onclick="rnOpenTemplateModal(null)">
            <i class="fas fa-plus-circle me-1" aria-hidden="true"></i> Artikel / Position hinzufügen
          </button>
        </div>
      </div>

      <p class="text-muted small mb-3">
        Hier kannst du den Artikelstamm und die Standard-Positionen verwalten, die in den Rechnungserstellungs- und Bearbeitungsdialogen unter <strong>„Standard-Positionen“</strong> zur Schnellauswahl angeboten werden.
      </p>

      <div class="row g-2 mb-3 align-items-center">
        <div class="col-md-5 col-lg-4">
          <div class="input-group input-group-sm">
            <span class="input-group-text bg-light text-muted"><i class="fas fa-search" aria-hidden="true"></i></span>
            <input type="text" class="form-control" id="rn-templates-search"
                   value="${escapeHtml(window._rnTemplatesSearch)}"
                   aria-label="Artikelstamm durchsuchen"
                   placeholder="Suchen nach Beschreibung, Kategorie oder Konto..."
                   oninput="rnOnTemplatesSearchInput(this.value)">
          </div>
        </div>
        <div class="col-md-4 col-lg-3">
          <select class="form-select form-select-sm" id="rn-templates-cat-filter" aria-label="Artikelstamm nach Kategorie filtern" onchange="rnOnTemplatesCategoryChange(this.value)">
            <option value="alle" ${window._rnTemplatesCategoryFilter === 'alle' ? 'selected' : ''}>Alle Kategorien</option>
            ${categoryOptions}
          </select>
        </div>
      </div>

      <div class="table-responsive" tabindex="0" role="region" aria-label="Artikelstamm und Standard-Positionen">
        <table class="table table-hover align-middle bh-table mb-0 exclude-responsive" id="rn-templates-table" style="font-size: 13.5px;">
          <thead>
            <tr>
              <th data-col-id="cat" data-col-name="Kategorie" data-sort-key="cat" style="width: 140px;">Kategorie</th>
              <th data-col-id="desc" data-col-name="Beschreibung" data-sort-key="desc">Dienstleistung / Ware (Beschreibung)</th>
              <th data-col-id="price" data-col-name="Standard-Richtpreis" data-sort-key="price" class="text-end" style="width: 170px;">Standard-Richtpreis</th>
              <th data-col-id="konto" data-col-name="Haben-Konto" data-sort-key="konto" class="text-center" style="width: 190px;">Haben-Konto</th>
              <th data-col-id="actions" data-col-name="Aktionen" class="text-end" style="width: 110px;">Aktionen</th>
            </tr>
          </thead>
          <tbody id="rn-templates-tbody">
            ${rnBuildTemplateRowsHtml(filteredTemplates)}
          </tbody>
        </table>
      </div>
    </div>
  `;

  if (window.TableKit && typeof window.TableKit.initTable === 'function') {
    window._rnTemplatesTableController = window.TableKit.initTable('#rn-templates-table', {
      id: 'rn_templates_table',
      storageKeyWidths: 'rn_templates_table_col_widths',
      storageKeyOrder: 'rn_templates_table_col_order',
      storageKeyCols: 'rn_templates_table_cols',
      sortable: {
        getValue: (row, key) => {
          if (key === 'price') return Number(row.dataset.price || 0);
          const cell = row.querySelector(`[data-cell="${key}"]`);
          return cell ? cell.textContent.trim() : '';
        }
      },
      resizable: {
        minWidth: 50,
        columns: {
          actions: { minWidth: 90, defaultWidth: 110 }
        }
      },
      reorderable: {
        lockedColumns: ['actions']
      },
      columnToggle: '#rn-templates-col-toggle'
    });
  }
};

function rnGetTemplatesDatalistHtml(datalistId = 'rnt-konten-datalist') {
  if (typeof window.getRnKontenDatalistHtml === 'function') {
    return window.getRnKontenDatalistHtml(datalistId);
  }
  const list = Array.isArray(window._bhKontenrahmen) ? window._bhKontenrahmen : [];
  const options = list.map(k => `<option value="${escapeHtml(k.konto)} | ${escapeHtml(k.bezeichnung)}">`).join('');
  return `<datalist id="${escapeHtml(datalistId)}">${options}</datalist>`;
}

// Modal für Standard-Position hinzufügen / bearbeiten
window.rnOpenTemplateModal = async function(templateId = null) {
  let modalEl = document.getElementById('rnModalTemplateEdit');
  if (!modalEl) {
    modalEl = document.createElement('div');
    modalEl.id = 'rnModalTemplateEdit';
    modalEl.className = 'modal fade';
    modalEl.tabIndex = -1;
    modalEl.setAttribute('aria-labelledby', 'rnModalTemplateEditTitle');
    modalEl.setAttribute('aria-hidden', 'true');
    document.body.appendChild(modalEl);
  }

  // Sicherstellen, dass Kontenrahmen-Vorschläge im Modal geladen sind
  if (typeof window.rnEnsureKontenrahmen === 'function') {
    await window.rnEnsureKontenrahmen();
  }

  const isNew = templateId === null || templateId === undefined || templateId === '';
  const templates = Array.isArray(window._invoiceTemplates) ? window._invoiceTemplates : [];
  const existing = isNew ? null : templates.find(x => String(x.id) === String(templateId));

  if (!isNew && !existing) {
    if (window.UIConfirmKit) {
      await UIConfirmKit.alert({
        title: 'Position nicht gefunden',
        message: 'Die gewählte Standard-Position konnte nicht mehr gefunden werden. Bitte lade die Ansicht neu.',
        type: 'warning'
      });
    }
    return;
  }

  const t = existing || {
    id: '',
    category: 'Vermietung',
    desc: '',
    price: 0,
    habenkonto: rnGetCategoryDefaultKonto('Vermietung')
  };

  const tIdParam = isNew ? 'null' : `'${escapeJs(String(t.id))}'`;
  const currentCat = String(t.category || 'Vermietung');
  const hasCustomCat = currentCat && !RN_TEMPLATE_DEFAULT_CATEGORIES.some(c => c.value === currentCat);
  const categoryOptionsHtml = [
    ...RN_TEMPLATE_DEFAULT_CATEGORIES.map(c =>
      `<option value="${escapeHtml(c.value)}" ${currentCat === c.value ? 'selected' : ''}>${escapeHtml(c.label)}</option>`
    ),
    ...(hasCustomCat ? [`<option value="${escapeHtml(currentCat)}" selected>${escapeHtml(currentCat)}</option>`] : [])
  ].join('');

  const priceDisplayVal = rnFormatPriceInputValue(t.price);
  const kontoDisplayVal = rnFormatKontoInputValue(t.habenkonto || t.konto || '');
  const hasKontenList = Array.isArray(window._bhKontenrahmen) && window._bhKontenrahmen.length > 0;

  modalEl.innerHTML = `
    <div class="modal-dialog modal-dialog-centered modal-dialog-scrollable">
      <div class="modal-content border-0 rounded-4 shadow">
        <div class="modal-header bg-primary text-white border-0 py-3 rounded-top-4">
          <h5 class="modal-title fw-bold" id="rnModalTemplateEditTitle"><i class="fas fa-boxes-stacked me-2" aria-hidden="true"></i>${isNew ? 'Standard-Position hinzufügen' : 'Standard-Position bearbeiten'}</h5>
          <button type="button" class="btn-close btn-close-white" data-bs-dismiss="modal" aria-label="Schliessen"></button>
        </div>
        <div class="modal-body p-3 p-md-4">
          <form id="rnt-template-form" onsubmit="rnSaveTemplate(event, ${tIdParam})" novalidate>
            <div class="mb-3">
              <label class="form-label fw-bold small text-muted" for="rnt-category">Kategorie</label>
              <select class="form-select" id="rnt-category" required>
                ${categoryOptionsHtml}
              </select>
            </div>

            <div class="mb-3">
              <label class="form-label fw-bold small text-muted" for="rnt-desc">Beschreibung der Dienstleistung / Ware</label>
              <input type="text" class="form-control fw-semibold" id="rnt-desc" required value="${escapeHtml(t.desc || '')}" placeholder="z. B. Süssgetränk 0.5 l">
              <div class="invalid-feedback">Bitte gib eine Beschreibung ein.</div>
            </div>

            <div class="mb-3">
              <label class="form-label fw-bold small text-muted" for="rnt-price">Standard-Richtpreis (Optional)</label>
              <div class="input-group">
                <span class="input-group-text bg-light text-muted">CHF</span>
                <input type="text" inputmode="decimal" autocomplete="off"
                       class="form-control text-end font-monospace"
                       id="rnt-price"
                       value="${escapeHtml(priceDisplayVal)}"
                       placeholder="z. B. 3.50 (leer = flexibler Preis)">
              </div>
              <div id="rnt-price-feedback" class="text-danger small mt-1" style="display: none;"></div>
              <div class="form-text text-muted small mt-1">Du kannst Punkt oder Komma verwenden (z. B. <code>3.15</code> oder <code>3,15</code>). Lasse das Feld leer für einen flexiblen Preis.</div>
            </div>

            <div class="mb-4">
              <label class="form-label fw-bold small text-primary mb-1" for="rnt-habenkonto">
                <i class="fas fa-book me-1"></i>Haben-Konto (Buchhaltung) *
              </label>
              <input type="text" class="form-control font-monospace" id="rnt-habenkonto" required
                     list="rnt-konten-datalist"
                     value="${escapeHtml(kontoDisplayVal)}"
                     placeholder="Konto wählen oder eingeben (z. B. 3651)">
              <div class="invalid-feedback">Bitte gib ein gültiges Haben-Konto an.</div>
              <div class="form-text text-muted small mt-1">
                Wird beim Einfügen dieser Standard-Position automatisch als Gegenkonto übernommen.${hasKontenList ? '' : ' <span class="text-warning">(Kontovorschläge derzeit nicht verfügbar – Kontonummer kann direkt eingetragen werden.)</span>'}
              </div>
            </div>
            ${rnGetTemplatesDatalistHtml('rnt-konten-datalist')}

            <div class="d-grid">
              <button type="submit" id="rnt-submit-btn" class="btn btn-primary py-2.5 fw-bold rounded-3 shadow-sm write-protected">
                <i class="fas fa-save me-1"></i> Speichern
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  `;

  // Live-Validierung & sanfte Formatierung beim Verlassen des Preisfeldes
  const priceEl = modalEl.querySelector('#rnt-price');
  const priceFbEl = modalEl.querySelector('#rnt-price-feedback');
  if (priceEl) {
    priceEl.addEventListener('input', () => {
      priceEl.classList.remove('is-invalid');
      priceEl.removeAttribute('aria-invalid');
      if (priceFbEl) {
        priceFbEl.style.display = 'none';
        priceFbEl.textContent = '';
      }
    });
    priceEl.addEventListener('blur', () => {
      const parsed = rnParseChfInput(priceEl.value);
      if (parsed.invalid) {
        priceEl.classList.add('is-invalid');
        priceEl.setAttribute('aria-invalid', 'true');
        if (priceFbEl) {
          priceFbEl.textContent = 'Bitte gib einen gültigen Betrag ab 0.00 ein (z. B. 3.15 oder 3,15).';
          priceFbEl.style.display = 'block';
        }
        return;
      }
      priceEl.classList.remove('is-invalid');
      priceEl.removeAttribute('aria-invalid');
      if (priceFbEl) {
        priceFbEl.style.display = 'none';
        priceFbEl.textContent = '';
      }
      priceEl.value = parsed.empty || parsed.value === 0 ? '' : parsed.value.toFixed(2);
    });
  }

  const descEl = modalEl.querySelector('#rnt-desc');
  if (descEl) {
    descEl.addEventListener('input', () => {
      descEl.classList.remove('is-invalid');
      descEl.removeAttribute('aria-invalid');
    });
  }

  // Bei neuen Positionen: Kategorie-Wechsel setzt Default-Konto solange nicht manuell editiert
  const catEl = modalEl.querySelector('#rnt-category');
  const kontoEl = modalEl.querySelector('#rnt-habenkonto');
  if (kontoEl) {
    kontoEl.addEventListener('input', () => {
      kontoEl.dataset.userEdited = '1';
      kontoEl.classList.remove('is-invalid');
      kontoEl.removeAttribute('aria-invalid');
    });
  }
  if (isNew && catEl && kontoEl) {
    catEl.addEventListener('change', () => {
      if (kontoEl.dataset.userEdited === '1') return;
      const defKonto = rnGetCategoryDefaultKonto(catEl.value);
      kontoEl.value = defKonto ? rnFormatKontoInputValue(defKonto) : '';
    });
  }

  if (typeof window.rnApplyWriteProtection === 'function') {
    window.rnApplyWriteProtection(modalEl);
  }

  const modal = bootstrap.Modal.getOrCreateInstance(modalEl);
  modal.show();
};

window.rnSaveTemplate = async function(event, templateId) {
  event.preventDefault();
  if (typeof hasWriteAccess === 'function' && !hasWriteAccess('rechnungen')) {
    if (window.UIConfirmKit) await UIConfirmKit.alert({ title: 'Keine Berechtigung', message: 'Du hast keine Schreibberechtigung für das Rechnungsmodul.', type: 'warning' });
    return;
  }

  const catEl = document.getElementById('rnt-category');
  const descEl = document.getElementById('rnt-desc');
  const priceEl = document.getElementById('rnt-price');
  const priceFbEl = document.getElementById('rnt-price-feedback');
  const kontoEl = document.getElementById('rnt-habenkonto');

  const category = catEl ? catEl.value : 'Sonstige';
  const desc = descEl ? descEl.value.trim() : '';
  const parsedPrice = rnParseChfInput(priceEl ? priceEl.value : '');
  const rawHabenkonto = kontoEl ? kontoEl.value.trim() : '';
  const habenkonto = rawHabenkonto.split('|')[0].trim();

  if (!desc) {
    if (descEl) {
      descEl.classList.add('is-invalid');
      descEl.setAttribute('aria-invalid', 'true');
      descEl.focus();
    }
    return;
  }

  if (parsedPrice.invalid) {
    if (priceEl) {
      priceEl.classList.add('is-invalid');
      priceEl.setAttribute('aria-invalid', 'true');
      priceEl.focus();
    }
    if (priceFbEl) {
      priceFbEl.textContent = 'Bitte gib einen gültigen Betrag ab 0.00 ein (z. B. 3.15 oder 3,15).';
      priceFbEl.style.display = 'block';
    }
    return;
  }

  if (!habenkonto) {
    if (kontoEl) {
      kontoEl.classList.add('is-invalid');
      kontoEl.setAttribute('aria-invalid', 'true');
      kontoEl.focus();
    }
    return;
  }

  const submitBtn = document.getElementById('rnt-submit-btn') || event.target?.querySelector('button[type="submit"]');
  const isNew = templateId === null || templateId === undefined || templateId === '';
  const sb = typeof getRechnungenSupabaseClient === 'function' ? getRechnungenSupabaseClient() : null;
  if (!sb) {
    if (window.UIConfirmKit) {
      await UIConfirmKit.alert({ title: 'Konfigurationsfehler', message: 'Supabase Client ist nicht initialisiert. Vorlage kann nicht gespeichert werden.', type: 'danger' });
    } else {
      showError('Supabase Client ist nicht initialisiert.');
    }
    return;
  }

  const executeSave = async () => {
    try {
      const payload = {
        category: category,
        description: desc,
        price: parsedPrice.empty ? 0 : parsedPrice.value,
        habenkonto: habenkonto,
        updated_at: new Date().toISOString()
      };

      const { error } = isNew
        ? await sb.from('invoice_templates').insert([payload])
        : await sb.from('invoice_templates').update(payload).eq('id', String(templateId));

      if (error) throw error;

      showSuccess(isNew ? '🎉 Standard-Position erfolgreich hinzugefügt!' : '🎉 Standard-Position aktualisiert!');
      const modalEl = document.getElementById('rnModalTemplateEdit');
      const modal = modalEl ? bootstrap.Modal.getInstance(modalEl) : null;
      if (modal) modal.hide();

      await loadInvoiceTemplatesData();
      renderActiveRechnungenTab();
    } catch (sbErr) {
      console.error('❌ [Supabase] Template save error:', sbErr);
      if (window.UIConfirmKit) {
        await UIConfirmKit.alert({ title: 'Speicherfehler', message: `Fehler beim Speichern der Vorlage in Supabase: ${escapeHtml(sbErr.message || String(sbErr))}`, type: 'danger' });
      } else {
        showError('Fehler beim Speichern der Vorlage in Supabase: ' + (sbErr.message || sbErr));
      }
    }
  };

  if (window.UIButtonKit && submitBtn) {
    await UIButtonKit.withLoading(submitBtn, executeSave);
  } else {
    await executeSave();
  }
};

window.rnDeleteTemplate = async function(templateId) {
  if (typeof hasWriteAccess === 'function' && !hasWriteAccess('rechnungen')) {
    if (window.UIConfirmKit) await UIConfirmKit.alert({ title: 'Keine Berechtigung', message: 'Du hast keine Schreibberechtigung für das Rechnungsmodul.', type: 'warning' });
    return;
  }

  const isServerTpl = templateId !== null && templateId !== undefined && templateId !== '';
  if (!isServerTpl) {
    if (window.UIConfirmKit) {
      await UIConfirmKit.alert({ title: 'Ungültige Vorlage', message: 'Die Vorlagen-ID fehlt.', type: 'warning' });
    }
    return;
  }

  const templates = Array.isArray(window._invoiceTemplates) ? window._invoiceTemplates : [];
  const tpl = templates.find(x => String(x.id) === String(templateId));
  const desc = tpl && tpl.desc ? tpl.desc : 'diese Position';

  const ok = await UIConfirmKit.confirm({
    title: 'Standard-Position löschen?',
    message: `Möchtest du die Standard-Position <strong>${escapeHtml(desc)}</strong> wirklich aus dem Artikelstamm löschen?`,
    type: 'danger',
    confirmText: 'Löschen'
  });
  if (!ok) return;

  const sb = typeof getRechnungenSupabaseClient === 'function' ? getRechnungenSupabaseClient() : null;
  if (!sb) {
    if (window.UIConfirmKit) {
      await UIConfirmKit.alert({ title: 'Konfigurationsfehler', message: 'Supabase Client ist nicht initialisiert. Vorlage kann nicht gelöscht werden.', type: 'danger' });
    } else {
      showError('Supabase Client ist nicht initialisiert.');
    }
    return;
  }

  try {
    const { error } = await sb.from('invoice_templates').delete().eq('id', String(templateId));
    if (error) throw error;
    console.log(`✅ [Supabase] Template ${templateId} deleted from Supabase.`);
    showSuccess('🗑️ Standard-Position erfolgreich gelöscht!');
    await loadInvoiceTemplatesData();
    renderActiveRechnungenTab();
  } catch (sbErr) {
    console.error('❌ [Supabase] Template delete error:', sbErr);
    if (window.UIConfirmKit) {
      await UIConfirmKit.alert({ title: 'Löschfehler', message: `Fehler beim Löschen der Vorlage in Supabase: ${escapeHtml(sbErr.message || String(sbErr))}`, type: 'danger' });
    } else {
      showError('Fehler beim Löschen in Supabase: ' + (sbErr.message || sbErr));
    }
  }
};
