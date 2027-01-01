// ==============================================================================
// Buchhaltung – Tab «Steuern» (Veranlagungen, Scans & 7-Jahres-Verlustvortrag)
// Tabellen: public.tax_assessments, public.tax_assessment_documents
// Storage:  privater Bucket «accounting-documents» (Pfad: steuern/<Steuerjahr>/...)
// Rechte:   Einsehen = buchhaltung.view, Schreiben = buchhaltung.manage (via RLS)
// ==============================================================================
(function () {
  const BUCKET = 'accounting-documents';
  const LOSS_YEARS = 7; // Verluste der 7 Vorjahre sind verrechenbar (juristische Personen)
  const MODAL_ID = 'bh-tax-modal';
  const DOC_TYPES = {
    veranlagung: 'Veranlagungsverfügung',
    rechnung: 'Steuerrechnung',
    steuererklaerung: 'Steuererklärung',
    sonstiges: 'Sonstiges'
  };
  const ALLOWED_MIME = ['application/pdf', 'image/png', 'image/jpeg'];
  const FIRST_TAX_YEAR = 2025; // ältestes erfassbares Steuerjahr im Dropdown
  const LIMIT_LEVELS = { bund: 'Bund', kanton: 'Kanton' };
  const isHeicFile = f => /\.(heic|heif)$/i.test(f.name || '') || /image\/hei(c|f)/i.test(f.type || '');
  const MAX_FILE_BYTES = 25 * 1024 * 1024;

  let _rows = [];
  let _docs = [];
  let _limits = [];
  let _refYear = null;

  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = v => (v === '' || v === null || v === undefined || isNaN(Number(v))) ? 0 : Number(v);
  const chf = v => (window.UIFormatKit ? UIFormatKit.formatCurrency(Number(v) || 0) : 'CHF ' + (Number(v) || 0).toFixed(2));
  const canWrite = () => (typeof window.bhCanWrite === 'function' ? window.bhCanWrite() : false);
  const getSb = () => (window.getBuchhaltungSupabaseClient ? window.getBuchhaltungSupabaseClient() : null);

  // ----------------------------------------------------------------------------
  // Verlustvortrag: FIFO-Verrechnung über maximal 7 Vorjahre (reine Funktion)
  // rows: [{ steuerjahr, verlust_entstanden, verlust_verrechnet }]
  // ----------------------------------------------------------------------------
  window.bhComputeTaxLossPools = function (rows, refYear) {
    const sorted = [...rows].sort((a, b) => a.steuerjahr - b.steuerjahr);
    const pools = sorted
      .filter(r => num(r.verlust_entstanden) > 0)
      .map(r => ({
        year: r.steuerjahr,
        entstanden: Math.round(num(r.verlust_entstanden) * 100) / 100,
        verrechnet: 0,
        rest: Math.round(num(r.verlust_entstanden) * 100) / 100,
        lastUsableYear: r.steuerjahr + LOSS_YEARS
      }));
    const shortfalls = [];

    sorted.forEach(r => {
      let need = Math.round(num(r.verlust_verrechnet) * 100) / 100;
      if (need <= 0) return;
      pools
        .filter(p => p.year < r.steuerjahr && r.steuerjahr <= p.lastUsableYear && p.rest > 0)
        .forEach(p => {
          if (need <= 0) return;
          const take = Math.min(p.rest, need);
          p.rest = Math.round((p.rest - take) * 100) / 100;
          p.verrechnet = Math.round((p.verrechnet + take) * 100) / 100;
          need = Math.round((need - take) * 100) / 100;
        });
      if (need > 0.005) shortfalls.push({ steuerjahr: r.steuerjahr, fehlbetrag: need });
    });

    pools.forEach(p => {
      if (p.rest <= 0.005) p.status = 'aufgebraucht';
      else if (refYear > p.lastUsableYear) p.status = 'verfallen';
      else if (p.lastUsableYear - refYear <= 1) p.status = 'laeuft_ab';
      else p.status = 'nutzbar';
    });

    const usable = pools.filter(p => p.status === 'nutzbar' || p.status === 'laeuft_ab');
    return {
      pools,
      shortfalls,
      usableTotal: Math.round(usable.reduce((s, p) => s + p.rest, 0) * 100) / 100,
      expiredTotal: Math.round(pools.filter(p => p.status === 'verfallen').reduce((s, p) => s + p.rest, 0) * 100) / 100,
      nextExpiry: usable.length ? usable.reduce((m, p) => (p.lastUsableYear < m.lastUsableYear ? p : m), usable[0]) : null
    };
  };

  // ----------------------------------------------------------------------------
  // Daten laden
  // ----------------------------------------------------------------------------
  async function loadTaxData() {
    const sb = getSb();
    if (!sb) throw new Error('Keine Datenbankverbindung verfügbar.');
    const [a, d, l] = await Promise.all([
      sb.from('tax_assessments').select('*').order('steuerjahr', { ascending: false }),
      sb.from('tax_assessment_documents').select('*').order('created_at', { ascending: false }),
      sb.from('tax_exemption_limits').select('*').order('gueltig_ab', { ascending: false })
    ]);
    if (l.error) throw new Error(l.error.message || 'Freigrenzen konnten nicht geladen werden.');
    _limits = l.data || [];
    if (a.error) throw new Error(a.error.message || 'Veranlagungen konnten nicht geladen werden.');
    if (d.error) throw new Error(d.error.message || 'Steuer-Dokumente konnten nicht geladen werden.');
    _rows = a.data || [];
    _docs = d.data || [];
  }

  // Freigrenze einer Ebene für ein Steuerjahr: Eintrag mit grösstem gueltig_ab <= Steuerjahr
  function limitFor(ebene, year) {
    const hit = _limits.filter(x => x.ebene === ebene && x.gueltig_ab <= year).sort((a, b) => b.gueltig_ab - a.gueltig_ab)[0];
    return hit ? num(hit.freigrenze) : null;
  }

  function defaultRefYear() {
    const maxYear = _rows.reduce((m, r) => Math.max(m, r.steuerjahr), 0);
    return maxYear ? maxYear + 1 : new Date().getFullYear();
  }

  // ----------------------------------------------------------------------------
  // Tab-Rendering
  // ----------------------------------------------------------------------------
  window.renderTabSteuern = async function (container) {
    if (!container) return;
    container.innerHTML = '<div class="text-center text-muted py-5"><i class="fas fa-spinner fa-spin me-2" aria-hidden="true"></i>Lade Steuerdaten…</div>';
    try {
      await loadTaxData();
    } catch (e) {
      container.innerHTML = `<div class="alert alert-danger"><i class="fas fa-exclamation-triangle me-2" aria-hidden="true"></i>${esc(e.message)}</div>`;
      return;
    }
    if (_refYear === null) _refYear = defaultRefYear();
    paintTab(container);
  };

  function statusBadge(p) {
    switch (p.status) {
      case 'aufgebraucht': return '<span class="badge bg-secondary-subtle text-secondary border">Aufgebraucht</span>';
      case 'verfallen': return '<span class="badge bg-danger-subtle text-danger border border-danger-subtle">Verfallen</span>';
      case 'laeuft_ab': return '<span class="badge bg-warning-subtle text-warning-emphasis border border-warning-subtle">Läuft bald ab</span>';
      default: return '<span class="badge bg-success-subtle text-success border border-success-subtle">Verrechenbar</span>';
    }
  }

  function paintTab(container) {
    const write = canWrite();
    const calc = window.bhComputeTaxLossPools(_rows, _refYear);
    const docCount = id => _docs.filter(d => d.assessment_id === id).length;
    const years = [];
    const maxY = Math.max(new Date().getFullYear() + 1, _refYear);
    for (let y = maxY; y >= maxY - 12; y--) years.push(y);

    const poolRows = calc.pools.slice().sort((a, b) => b.year - a.year).map(p => `
      <tr>
        <td class="fw-bold">${esc(p.year)}</td>
        <td class="text-end font-monospace">${esc(chf(p.entstanden))}</td>
        <td class="text-end font-monospace">${esc(chf(p.verrechnet))}</td>
        <td class="text-end font-monospace fw-bold">${esc(chf(p.status === 'verfallen' ? 0 : p.rest))}</td>
        <td class="text-end font-monospace text-muted">${p.status === 'verfallen' ? esc(chf(p.rest)) : '–'}</td>
        <td>bis Steuerjahr ${esc(p.lastUsableYear)}</td>
        <td>${statusBadge(p)}</td>
      </tr>`).join('');

    const shortfallHtml = calc.shortfalls.length ? `
      <div class="alert alert-warning small py-2 mb-3" role="alert">
        <i class="fas fa-exclamation-triangle me-1" aria-hidden="true"></i>
        <strong>Plausibilität:</strong> ${calc.shortfalls.map(s => `Im Steuerjahr ${esc(s.steuerjahr)} wurden ${esc(chf(s.fehlbetrag))} mehr Verlust verrechnet, als aus den 7 Vorjahren verfügbar war.`).join(' ')}
        Prüfe die erfassten Beträge.
      </div>` : '';

    const assessRows = _rows.map(r => `
      <tr>
        <td class="fw-bold">${esc(r.steuerjahr)}</td>
        <td>${r.status === 'provisorisch' ? '<span class="badge bg-warning-subtle text-warning-emphasis border border-warning-subtle">Provisorisch</span>' : '<span class="badge bg-success-subtle text-success border border-success-subtle">Definitiv</span>'}</td>
        <td>${r.veranlagungsdatum ? esc(UIFormatKit.formatDate(r.veranlagungsdatum)) : '–'}</td>
        <td class="text-end font-monospace">${esc(chf(r.steuerbarer_gewinn_bund))}</td>
        <td class="text-end font-monospace">${esc(chf(r.steuerbarer_gewinn))}</td>
        <td class="text-end font-monospace">${num(r.verlust_entstanden) > 0 ? esc(chf(r.verlust_entstanden)) : '–'}</td>
        <td class="text-end font-monospace">${num(r.verlust_verrechnet) > 0 ? esc(chf(r.verlust_verrechnet)) : '–'}</td>
        <td class="text-end font-monospace fw-bold">${esc(chf(r.steuer_total))}</td>
        <td class="text-center"><span class="badge ${docCount(r.id) ? 'bg-primary-subtle text-primary border border-primary-subtle' : 'bg-light text-muted border'}"><i class="fas fa-paperclip me-1" aria-hidden="true"></i>${docCount(r.id)}</span></td>
        <td class="text-end text-nowrap">
          <button type="button" class="btn btn-sm btn-outline-primary" onclick="bhOpenTaxModal('${esc(r.id)}')" aria-label="${write ? 'Bearbeiten' : 'Ansehen'}"><i class="fas ${write ? 'fa-pen' : 'fa-eye'}" aria-hidden="true"></i></button>
          ${write ? `<button type="button" class="btn btn-sm btn-outline-danger" onclick="bhDeleteTaxAssessment('${esc(r.id)}')" aria-label="Löschen"><i class="fas fa-trash" aria-hidden="true"></i></button>` : ''}
        </td>
      </tr>`).join('');

    container.innerHTML = `
      <div class="row g-3 mb-4">
        <div class="col-md-4">
          <div class="bh-metric-card success shadow-sm h-100">
            <div class="small text-muted fw-semibold">Verrechenbarer Verlustvortrag für Steuerjahr ${esc(_refYear)}</div>
            <h3 class="fw-bold mt-1 mb-0">${esc(chf(calc.usableTotal))}</h3>
            <div class="small text-muted mt-1">FIFO, max. ${LOSS_YEARS} Vorjahre</div>
          </div>
        </div>
        <div class="col-md-4">
          <div class="bh-metric-card shadow-sm h-100">
            <div class="small text-muted fw-semibold">Nächster Verfall</div>
            <h3 class="fw-bold mt-1 mb-0">${calc.nextExpiry ? esc(chf(calc.nextExpiry.rest)) : '–'}</h3>
            <div class="small text-muted mt-1">${calc.nextExpiry ? `Verlust ${esc(calc.nextExpiry.year)} ist verrechenbar bis Steuerjahr ${esc(calc.nextExpiry.lastUsableYear)}` : 'Kein offener Verlustvortrag'}</div>
          </div>
        </div>
        <div class="col-md-4">
          <div class="bh-metric-card shadow-sm h-100">
            <div class="small text-muted fw-semibold">Bereits verfallene Verluste</div>
            <h3 class="fw-bold mt-1 mb-0 ${calc.expiredTotal > 0 ? 'text-danger' : ''}">${esc(chf(calc.expiredTotal))}</h3>
            <div class="small text-muted mt-1">Nicht mehr verrechenbar</div>
          </div>
        </div>
      </div>

      ${shortfallHtml}

      ${compareOverviewHtml()}

      <div class="card border-0 shadow-sm p-3 mb-4">
        <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-2">
          <h5 class="fw-bold mb-0"><i class="fas fa-chart-line me-2 text-primary" aria-hidden="true"></i>Verlustvortrag (7-Jahres-Regel)</h5>
          <div class="d-flex align-items-center gap-2">
            <label for="bh-tax-refyear" class="small fw-semibold mb-0">Stichtag Steuerjahr</label>
            <select id="bh-tax-refyear" class="form-select form-select-sm w-auto" onchange="bhTaxChangeRefYear(this.value)">
              ${years.map(y => `<option value="${y}" ${y === _refYear ? 'selected' : ''}>${y}</option>`).join('')}
            </select>
          </div>
        </div>
        <div class="table-responsive rounded-3 border" tabindex="0" role="region" aria-label="Verlustvortrag">
          <table class="table table-sm align-middle mb-0 exclude-responsive">
            <thead class="table-light"><tr>
              <th>Verlustjahr</th><th class="text-end">Entstanden</th><th class="text-end">Verrechnet</th>
              <th class="text-end">Noch verrechenbar</th><th class="text-end">Verfallen</th><th>Nutzbar</th><th>Status</th>
            </tr></thead>
            <tbody>${poolRows || '<tr><td colspan="7" class="text-center text-muted py-4">Noch keine Verluste erfasst.</td></tr>'}</tbody>
          </table>
        </div>
      </div>

      <div class="card border-0 shadow-sm p-3">
        <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-2">
          <h5 class="fw-bold mb-0"><i class="fas fa-file-invoice me-2 text-primary" aria-hidden="true"></i>Steuerveranlagungen</h5>
          <div class="d-flex gap-2">
            <button type="button" class="btn btn-sm btn-outline-success fw-bold" onclick="bhExportTaxAssessments()"><i class="fas fa-file-excel me-1" aria-hidden="true"></i> Excel</button>
            ${write ? '<button type="button" class="btn btn-sm btn-primary fw-bold" onclick="bhOpenTaxModal(null)"><i class="fas fa-plus me-1" aria-hidden="true"></i> Steuerjahr erfassen</button>' : ''}
          </div>
        </div>
        <div class="table-responsive rounded-3 border" tabindex="0" role="region" aria-label="Steuerveranlagungen">
          <table class="table table-hover table-sm align-middle mb-0 exclude-responsive" id="bh-tax-table">
            <thead class="table-light"><tr>
              <th>Steuerjahr</th><th>Status</th><th>Veranlagung</th><th class="text-end">Gewinn Bund</th><th class="text-end">Gewinn Kanton</th>
              <th class="text-end">Verlust entstanden</th><th class="text-end">Verlust verrechnet</th>
              <th class="text-end">Steuer total</th><th class="text-center">Scans</th><th class="text-end">Aktionen</th>
            </tr></thead>
            <tbody>${assessRows || '<tr><td colspan="10" class="text-center text-muted py-4">Noch keine Veranlagungen erfasst. Mit «Steuerjahr erfassen» legst du das erste Jahr an.</td></tr>'}</tbody>
          </table>
        </div>
      </div>

      ${limitsCardHtml(write)}`;
  }

  // ----------------------------------------------------------------------------
  // Freigrenzen (pflegbar)
  // ----------------------------------------------------------------------------
  // Übersicht: Abgleich je Steuerjahr (ab FIRST_TAX_YEAR, nur Jahre mit Buchungen oder Veranlagung)
  function compareOverviewHtml() {
    if (typeof window.bhGetNetIncomeForYear !== 'function') return '';
    const cur = new Date().getFullYear();
    const journal = window._bhJournal || [];
    const cards = [];
    for (let y = cur + 1; y >= FIRST_TAX_YEAR; y--) {
      const r = _rows.find(x => x.steuerjahr === y);
      if (!r && !journal.some(e => Number(e.jahr) === y)) continue;
      const v = r
        ? { entst: num(r.verlust_entstanden), verr: num(r.verlust_verrechnet), gewinnKt: num(r.steuerbarer_gewinn), hasAssessment: true }
        : { entst: 0, verr: 0, gewinnKt: 0, hasAssessment: false };
      cards.push(`<div class="col-lg-6">${buildCompare(y, v)}</div>`);
    }
    if (!cards.length) return '';
    return `
      <div class="card border-0 shadow-sm p-3 mb-4">
        <h5 class="fw-bold mb-1"><i class="fas fa-balance-scale me-2 text-primary" aria-hidden="true"></i>Abgleich mit der Buchhaltung</h5>
        <div class="small text-muted mb-3">Offene Jahre zeigen eine Vorschau, abgeschlossene Jahre den Vergleich mit der Veranlagung (Toleranz ${esc(chf(COMPARE_TOLERANCE))} wegen Rundung auf ganze Franken).</div>
        <div class="row g-3">${cards.join('')}</div>
      </div>`;
  }

  function limitsCardHtml(write) {
    const rows = _limits.slice().sort((a, b) => a.ebene.localeCompare(b.ebene) || b.gueltig_ab - a.gueltig_ab).map(x => `
      <tr>
        <td class="fw-bold">${esc(LIMIT_LEVELS[x.ebene] || x.ebene)}</td>
        <td>ab Steuerjahr ${esc(x.gueltig_ab)}</td>
        <td class="text-end font-monospace">${esc(chf(x.freigrenze))}</td>
        <td class="text-end">${write ? `<button type="button" class="btn btn-sm btn-outline-danger" onclick="bhDeleteTaxLimit('${esc(x.id)}')" aria-label="Freigrenze löschen"><i class="fas fa-trash" aria-hidden="true"></i></button>` : ''}</td>
      </tr>`).join('');
    return `
      <div class="card border-0 shadow-sm p-3 mt-4">
        <h5 class="fw-bold mb-1"><i class="fas fa-sliders-h me-2 text-primary" aria-hidden="true"></i>Freigrenzen (steuerfreier Gewinn)</h5>
        <div class="small text-muted mb-2">Bis zu diesem steuerbaren Gewinn fällt keine Steuer an. Es gilt der Eintrag mit dem höchsten «ab Steuerjahr», der nicht nach dem Steuerjahr liegt.</div>
        <div class="table-responsive rounded-3 border" tabindex="0" role="region" aria-label="Freigrenzen">
          <table class="table table-sm align-middle mb-0 exclude-responsive">
            <thead class="table-light"><tr><th>Ebene</th><th>Gültig</th><th class="text-end">Freigrenze</th><th class="text-end">Aktionen</th></tr></thead>
            <tbody>${rows || '<tr><td colspan="4" class="text-center text-muted py-3">Keine Freigrenzen erfasst.</td></tr>'}</tbody>
          </table>
        </div>
        ${write ? `
        <div class="d-flex flex-wrap align-items-end gap-2 mt-3">
          <div><label for="bh-lim-ebene" class="form-label small fw-bold mb-1">Ebene</label>
            <select id="bh-lim-ebene" class="form-select form-select-sm">${Object.entries(LIMIT_LEVELS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></div>
          <div><label for="bh-lim-ab" class="form-label small fw-bold mb-1">Gültig ab Steuerjahr</label>
            <input type="number" id="bh-lim-ab" class="form-control form-control-sm" step="1" min="1990" max="2100" value="${FIRST_TAX_YEAR}"></div>
          <div><label for="bh-lim-betrag" class="form-label small fw-bold mb-1">Freigrenze (CHF)</label>
            <input type="number" id="bh-lim-betrag" class="form-control form-control-sm" step="0.01" min="0"></div>
          <button type="button" id="bh-lim-save-btn" class="btn btn-sm btn-outline-primary fw-bold" onclick="bhSaveTaxLimit()"><i class="fas fa-save me-1" aria-hidden="true"></i> Speichern</button>
        </div>
        <div class="form-text small">Gleiche Ebene und gleiches «ab Steuerjahr» überschreiben den bestehenden Eintrag.</div>` : ''}
      </div>`;
  }

  window.bhSaveTaxLimit = async function () {
    const ebene = document.getElementById('bh-lim-ebene').value;
    const ab = parseInt(document.getElementById('bh-lim-ab').value, 10);
    const raw = document.getElementById('bh-lim-betrag').value;
    const betrag = num(raw);
    if (!ab || ab < 1990 || ab > 2100 || raw === '' || betrag < 0) {
      await UIConfirmKit.alert({ title: 'Angaben unvollständig', message: 'Gib ein Steuerjahr zwischen 1990 und 2100 und einen Betrag von 0 oder mehr ein.', type: 'warning' });
      return;
    }
    await UIButtonKit.withLoading('#bh-lim-save-btn', async () => {
      try {
        const sb = getSb();
        if (!sb) throw new Error('Keine Datenbankverbindung verfügbar.');
        const { data: u } = await sb.auth.getUser();
        const { error } = await sb.from('tax_exemption_limits').upsert(
          { ebene, gueltig_ab: ab, freigrenze: betrag, updated_by: u && u.user ? u.user.id : null, updated_at: new Date().toISOString() },
          { onConflict: 'ebene,gueltig_ab' });
        if (error) throw new Error(error.message || 'Speichern fehlgeschlagen.');
        await refresh();
      } catch (e) {
        await UIConfirmKit.alert({ title: 'Speichern fehlgeschlagen', message: e.message, type: 'danger' });
      }
    });
  };

  window.bhDeleteTaxLimit = async function (id) {
    const x = _limits.find(l => l.id === id);
    if (!x) return;
    const ok = await UIConfirmKit.confirm({
      title: 'Freigrenze löschen?',
      message: `Die Freigrenze ${LIMIT_LEVELS[x.ebene] || x.ebene} ab Steuerjahr ${x.gueltig_ab} (${chf(x.freigrenze)}) wird gelöscht.`,
      type: 'danger', confirmText: 'Löschen', cancelText: 'Abbrechen'
    });
    if (!ok) return;
    try {
      const { error } = await getSb().from('tax_exemption_limits').delete().eq('id', id);
      if (error) throw new Error(error.message || 'Löschen fehlgeschlagen.');
      await refresh();
    } catch (e) {
      await UIConfirmKit.alert({ title: 'Löschen fehlgeschlagen', message: e.message, type: 'danger' });
    }
  };

  window.bhTaxChangeRefYear = function (y) {
    _refYear = Number(y);
    const c = document.getElementById('bh-tab-content-container');
    if (c && window._bhActiveTab === 'steuern') paintTab(c);
  };

  function refresh() {
    const c = document.getElementById('bh-tab-content-container');
    if (c && window._bhActiveTab === 'steuern') return window.renderTabSteuern(c);
  }

  // ----------------------------------------------------------------------------
  // Modal: Erfassen / Bearbeiten + Dokumente
  // ----------------------------------------------------------------------------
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
            <h5 class="modal-title" id="${MODAL_ID}-title"></h5>
            <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Schliessen"></button>
          </div>
          <div class="modal-body" id="${MODAL_ID}-body"></div>
        </div>
      </div>`;
    document.body.appendChild(el);
    return el;
  }

  function field(id, label, value, opts = {}) {
    const type = opts.type || 'number';
    const step = type === 'number' ? ' step="0.01"' : '';
    const ro = opts.disabled ? ' disabled' : '';
    return `<div class="${opts.col || 'col-md-4'}">
      <label for="${id}" class="form-label small fw-bold mb-1">${label}</label>
      <input type="${type}" id="${id}" class="form-control form-control-sm" value="${esc(value)}"${step}${ro}${opts.attrs ? ' ' + opts.attrs : ''}>
      ${opts.help ? `<div class="form-text small">${opts.help}</div>` : ''}
    </div>`;
  }

  window.bhOpenTaxModal = function (id) {
    const el = ensureModal();
    const r = id ? _rows.find(x => x.id === id) : null;
    const write = canWrite();
    const dis = !write;
    document.getElementById(MODAL_ID + '-title').innerHTML =
      `<i class="fas fa-file-invoice me-2" aria-hidden="true"></i>${r ? `Steuerjahr ${esc(r.steuerjahr)}` : 'Steuerjahr erfassen'}`;

    const docs = r ? _docs.filter(d => d.assessment_id === r.id) : [];
    const docSection = r ? `
      <hr class="my-4">
      <h6 class="fw-bold" id="bh-tax-doc-heading"><i class="fas fa-paperclip me-1" aria-hidden="true"></i>Scans &amp; Belege</h6>
      <div id="bh-tax-doc-list">${docListHtml(r.id, write)}</div>
      ${write ? `
      <div class="d-flex flex-wrap align-items-end gap-2">
        <div>
          <label for="bh-tax-doc-type" class="form-label small fw-bold mb-1">Art des Dokuments</label>
          <select id="bh-tax-doc-type" class="form-select form-select-sm">
            ${Object.entries(DOC_TYPES).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}
          </select>
        </div>
        <div>
          <label for="bh-tax-doc-file" class="form-label small fw-bold mb-1">Datei (PDF, JPG, PNG oder HEIC, max. 25 MB)</label>
          <input type="file" id="bh-tax-doc-file" class="form-control form-control-sm" accept=".pdf,.png,.jpg,.jpeg,.heic,.heif,application/pdf,image/png,image/jpeg,image/heic,image/heif">
        </div>
        <button type="button" id="bh-tax-doc-upload-btn" class="btn btn-sm btn-outline-primary fw-bold" onclick="bhUploadTaxDocument('${esc(r.id)}')"><i class="fas fa-upload me-1" aria-hidden="true"></i> Hochladen</button>
      </div>
      <div id="bh-tax-doc-status" class="small mt-2" role="status" aria-live="polite"></div>` : ''}` : `
      <div class="alert alert-info small mt-4 mb-0"><i class="fas fa-info-circle me-1" aria-hidden="true"></i>Speichere zuerst das Steuerjahr. Danach kannst du die Scans hochladen.</div>`;

    document.getElementById(MODAL_ID + '-body').innerHTML = `
      <div class="row g-3">
        ${yearSelectHtml(r, dis)}
        <div class="col-md-4">
          <label for="bh-tax-status" class="form-label small fw-bold mb-1">Status der Veranlagung</label>
          <select id="bh-tax-status" class="form-select form-select-sm" ${dis ? 'disabled' : ''}>
            <option value="definitiv" ${!r || r.status === 'definitiv' ? 'selected' : ''}>Definitiv</option>
            <option value="provisorisch" ${r && r.status === 'provisorisch' ? 'selected' : ''}>Provisorisch</option>
          </select>
        </div>
        ${field('bh-tax-vdatum', 'Veranlagungsdatum', r && r.veranlagungsdatum ? r.veranlagungsdatum : '', { type: 'date', disabled: dis })}
        ${field('bh-tax-gewinn-bund', 'Steuerbarer Gewinn Bund (nach Verlustverrechnung, CHF)', r ? r.steuerbarer_gewinn_bund : 0, { disabled: dis, attrs: 'oninput="bhTaxUpdatePreview()"', help: 'Bemessungsgrundlage für die direkte Bundessteuer. Kann vom Kanton abweichen.' })}
        ${field('bh-tax-gewinn', 'Steuerbarer Gewinn Kanton/Gemeinde (nach Verlustverrechnung, CHF)', r ? r.steuerbarer_gewinn : 0, { disabled: dis, attrs: 'oninput="bhTaxUpdatePreview()"', help: 'Bemessungsgrundlage für Staats- und Gemeindesteuer. Massgebend für den Verlustvortrag.' })}
        ${field('bh-tax-kapital', 'Steuerbares Kapital (CHF)', r ? r.steuerbares_kapital : 0, { disabled: dis })}
        <div class="col-12"><div id="bh-tax-preview" class="alert alert-info small py-2 mb-0" role="status"></div></div>
        <div class="col-12"><div id="bh-tax-compare" class="small" role="status"></div></div>
        ${field('bh-tax-v-entst', 'Verlust entstanden in diesem Jahr', r ? r.verlust_entstanden : 0, { disabled: dis, attrs: 'oninput="bhTaxUpdatePreview()"', help: 'Positiver Betrag. Nur ausfüllen, wenn das Jahr mit Verlust abschliesst.' })}
        ${field('bh-tax-v-verr', 'Verlust verrechnet in diesem Jahr', r ? r.verlust_verrechnet : 0, { disabled: dis, attrs: 'oninput="bhTaxUpdatePreview()"', help: 'Betrag, den die Steuerverwaltung aus Vorjahren abgezogen hat.' })}
        <div class="col-md-4"></div>
        ${field('bh-tax-bund', 'Steuerbetrag Bund (laut Veranlagung, CHF)', r ? r.steuer_bund : 0, { disabled: dis, help: TAX_HELP })}
        ${field('bh-tax-kanton', 'Steuerbetrag Kanton (laut Veranlagung, CHF)', r ? r.steuer_kanton : 0, { disabled: dis, help: TAX_HELP })}
        ${field('bh-tax-gemeinde', 'Steuerbetrag Gemeinde (laut Veranlagung, CHF)', r ? r.steuer_gemeinde : 0, { disabled: dis, help: TAX_HELP })}
        <div class="col-12">
          <label for="bh-tax-bem" class="form-label small fw-bold mb-1">Bemerkung</label>
          <textarea id="bh-tax-bem" class="form-control form-control-sm" rows="2" ${dis ? 'disabled' : ''}>${esc(r ? r.bemerkung || '' : '')}</textarea>
        </div>
      </div>
      ${write ? `<div class="text-end mt-3"><button type="button" id="bh-tax-save-btn" class="btn btn-primary btn-sm fw-bold" onclick="bhSaveTaxAssessment('${r ? esc(r.id) : ''}')"><i class="fas fa-save me-1" aria-hidden="true"></i> Speichern</button></div>` : ''}
      ${docSection}`;

    bhTaxUpdatePreview();
    bootstrap.Modal.getOrCreateInstance(el).show();
  };

  const TAX_HELP = 'Betrag laut Steuerrechnung. 0, wenn unter der Freigrenze.';
  const COMPARE_TOLERANCE = 1.00; // Steuerverwaltung rundet auf ganze Franken

  // Dokumentliste einer Veranlagung (wird einzeln neu gezeichnet, ohne das Formular zu berühren)
  function docListHtml(assessmentId, write) {
    const docs = _docs.filter(d => d.assessment_id === assessmentId);
    const rows = docs.map(d => `
      <tr data-doc-id="${esc(d.id)}">
        <td>${esc(DOC_TYPES[d.doc_type] || d.doc_type)}</td>
        <td>${esc(d.file_name)}</td>
        <td class="text-end">${esc(d.file_size_kb)} KB</td>
        <td class="text-end text-nowrap">
          <button type="button" class="btn btn-sm btn-outline-primary" onclick="bhOpenTaxDocument('${esc(d.id)}')" aria-label="Dokument öffnen"><i class="fas fa-external-link-alt" aria-hidden="true"></i></button>
          ${write ? `<button type="button" class="btn btn-sm btn-outline-danger" onclick="bhDeleteTaxDocument('${esc(d.id)}')" aria-label="Dokument löschen"><i class="fas fa-trash" aria-hidden="true"></i></button>` : ''}
        </td>
      </tr>`).join('');
    return `<div class="table-responsive rounded-3 border mb-3" tabindex="0" role="region" aria-label="Dokumente">
        <table class="table table-sm align-middle mb-0 exclude-responsive">
          <thead class="table-light"><tr><th>Art</th><th>Datei</th><th class="text-end">Grösse</th><th class="text-end">Aktionen</th></tr></thead>
          <tbody>${rows || '<tr><td colspan="4" class="text-center text-muted py-3">Noch keine Dokumente hochgeladen.</td></tr>'}</tbody>
        </table>
      </div>`;
  }

  function repaintDocList(assessmentId) {
    const box = document.getElementById('bh-tax-doc-list');
    if (box) box.innerHTML = docListHtml(assessmentId, canWrite());
  }

  function setDocStatus(kind, html) {
    const el = document.getElementById('bh-tax-doc-status');
    if (!el) return;
    const cls = { info: 'text-primary', success: 'text-success fw-semibold', danger: 'text-danger fw-semibold' }[kind] || '';
    el.className = 'small mt-2 ' + cls;
    el.innerHTML = html;
  }

  // Abgleich Steuerjahr <-> Buchhaltung (nur Anzeige)
  function compareRow(label, value, strong) {
    return `<div class="d-flex justify-content-between gap-3"><span>${label}</span><span class="font-monospace${strong ? ' fw-bold' : ''}">${value}</span></div>`;
  }
  function compareBox(kind, title, rowsHtml, note) {
    return `<div class="alert alert-${kind} py-2 mb-0">
      <div class="fw-bold mb-1"><i class="fas fa-balance-scale me-1" aria-hidden="true"></i>${title}</div>
      ${rowsHtml}
      ${note ? `<div class="mt-1 text-muted">${note}</div>` : ''}
    </div>`;
  }

  // Abgleich als HTML-String (für Übersicht); v = { entst, verr, gewinnKt, hasAssessment }
  function buildCompare(year, v) {
    const box = { innerHTML: '' };
    fillCompare(box, year, v);
    return box.innerHTML;
  }

  // Abgleich live im Erfassungs-/Bearbeitungsmodal (Werte aus dem Formular)
  function renderCompare(year) {
    const box = document.getElementById('bh-tax-compare');
    if (!box) return;
    const val = id => num((document.getElementById(id) || {}).value);
    fillCompare(box, year, { entst: val('bh-tax-v-entst'), verr: val('bh-tax-v-verr'), gewinnKt: val('bh-tax-gewinn'), hasAssessment: true });
  }

  function fillCompare(box, year, v) {
    if (typeof window.bhGetNetIncomeForYear !== 'function' || typeof window.bhIsYearClosed !== 'function') {
      box.innerHTML = compareBox('warning', 'Abgleich mit der Buchhaltung nicht verfügbar', '', 'Die Buchhaltungsdaten sind nicht geladen. Öffne zuerst die Buchhaltung neu.');
      return;
    }
    const hasEntries = (window._bhJournal || []).some(e => Number(e.jahr) === year);
    if (!hasEntries) {
      box.innerHTML = compareBox('secondary', `Abgleich mit der Buchhaltung ${esc(year)}`, '', `Für ${esc(year)} liegen keine Buchungen vor. Ein Abgleich ist nicht möglich.`);
      return;
    }
    const net = window.bhGetNetIncomeForYear(year).netIncome;
    const closed = window.bhIsYearClosed(year);
    const { entst, verr, gewinnKt } = v;
    const tol = COMPARE_TOLERANCE;
    const r2 = v => Math.round(v * 100) / 100;
    const fmtDiff = d => (d > 0 ? '+' : '') + chf(d);

    if (!closed) {
      // Vorschau: Jahr noch offen
      const pools = window.bhComputeTaxLossPools(_rows.filter(x => x.steuerjahr < year), year);
      const usable = pools.usableTotal;
      const head = `Vorschau Steuerjahr ${esc(year)}: Buchhaltung noch offen`;
      if (net > 0) {
        const used = Math.min(net, usable);
        const taxable = r2(net - used);
        const restVortrag = r2(usable - used);
        const limB = limitFor('bund', year);
        const limK = limitFor('kanton', year);
        const verdict = (lim, label) => {
          if (lim === null) return `${label}: keine Freigrenze hinterlegt`;
          return taxable <= lim ? `${label}: unter der Freigrenze von ${esc(chf(lim))}, keine Steuer zu erwarten` : `${label}: über der Freigrenze von ${esc(chf(lim))}, Steuer fällt an`;
        };
        box.innerHTML = compareBox(taxable <= Math.min(limB ?? Infinity, limK ?? Infinity) ? 'success' : 'info', head,
          compareRow('Jahresergebnis Stand heute (Gewinn)', esc(chf(net))) +
          compareRow('Verrechenbarer Verlustvortrag', esc(chf(usable))) +
          compareRow('Davon voraussichtlich verrechnet', esc(chf(used))) +
          compareRow('Voraussichtlich steuerbarer Gewinn', esc(chf(taxable)), true) +
          compareRow('Verbleibender Verlustvortrag', esc(chf(restVortrag))) +
          `<div class="mt-1">${verdict(limB, 'Bund')}<br>${verdict(limK, 'Kanton')}</div>`,
          'Schätzung auf Basis der heutigen Buchungen. Das Jahr ist noch nicht abgeschlossen, Aufrechnungen der Steuerverwaltung sind nicht berücksichtigt.');
      } else {
        box.innerHTML = compareBox('info', head,
          compareRow('Jahresergebnis Stand heute (Verlust)', esc(chf(-net))) +
          compareRow('Verrechenbarer Verlustvortrag aus Vorjahren', esc(chf(usable))),
          net < 0 ? `Schliesst das Jahr mit diesem Verlust ab, ist er bis Steuerjahr ${esc(year + LOSS_YEARS)} verrechenbar. Es fällt keine Steuer an.` : 'Bisher kein Ergebnis gebucht.');
      }
      return;
    }

    // Buchhaltung abgeschlossen: Vergleich mit der Veranlagung
    const head = `Abgleich mit der Buchhaltung ${esc(year)} (abgeschlossen)`;
    if (v.hasAssessment === false) {
      box.innerHTML = compareBox('warning', head,
        compareRow(net < 0 ? 'Verlust laut Buchhaltung' : 'Gewinn laut Buchhaltung', esc(chf(Math.abs(net)))),
        `Für das abgeschlossene Steuerjahr ${esc(year)} ist noch keine Veranlagung erfasst. Erfasse sie mit «Steuerjahr erfassen», sobald sie vorliegt.`);
      return;
    }
    if (net < 0) {
      const loss = r2(-net);
      const diff = r2(entst - loss);
      const ok = Math.abs(diff) <= tol;
      box.innerHTML = compareBox(ok ? 'success' : 'warning', head,
        compareRow('Verlust laut Buchhaltung', esc(chf(loss))) +
        compareRow('Verlust laut Veranlagung (erfasst)', esc(chf(entst))) +
        compareRow('Differenz', esc(fmtDiff(diff)), true),
        ok ? (Math.abs(diff) >= 0.005 ? 'Stimmt überein (Rundungsdifferenz, die Steuerverwaltung rundet auf ganze Franken).' : 'Stimmt überein.')
           : `Die Differenz liegt über der Toleranz von ${esc(chf(tol))}. Prüfe den erfassten Verlust oder die Veranlagung.`);
      return;
    }
    const expected = r2(Math.max(0, net - verr));
    const diff = r2(gewinnKt - expected);
    const ok = Math.abs(diff) <= tol;
    box.innerHTML = compareBox(ok ? 'success' : 'info', head,
      compareRow('Gewinn laut Buchhaltung', esc(chf(net))) +
      compareRow('Verrechneter Verlust (erfasst)', esc(chf(verr))) +
      compareRow('Erwarteter steuerbarer Gewinn', esc(chf(expected))) +
      compareRow('Steuerbarer Gewinn Kanton (erfasst)', esc(chf(gewinnKt))) +
      compareRow('Differenz', esc(fmtDiff(diff)), true),
      ok ? 'Stimmt überein.' : 'Hinweis: Abweichungen können durch Aufrechnungen oder Korrekturen der Steuerverwaltung entstehen. Prüfe sie anhand der Veranlagungsverfügung.');
  }

  // Steuerjahr-Dropdown: aktuelles Jahr + 1 bis FIRST_TAX_YEAR, aktuelles Jahr vorausgewählt
  function yearSelectHtml(r, dis) {
    const cur = new Date().getFullYear();
    const taken = new Set(_rows.map(x => x.steuerjahr));
    const years = [];
    for (let y = cur + 1; y >= FIRST_TAX_YEAR; y--) years.push(y);
    if (r && !years.includes(r.steuerjahr)) years.push(r.steuerjahr);
    const preset = r ? r.steuerjahr : (!taken.has(cur) ? cur : (years.find(y => !taken.has(y)) || cur));
    const opts = years.map(y => `<option value="${y}" ${y === preset ? 'selected' : ''} ${!r && taken.has(y) ? 'disabled' : ''}>${y}${!r && taken.has(y) ? ' (bereits erfasst)' : ''}</option>`).join('');
    return `<div class="col-md-4">
      <label for="bh-tax-jahr" class="form-label small fw-bold mb-1">Steuerjahr</label>
      <select id="bh-tax-jahr" class="form-select form-select-sm" ${dis || r ? 'disabled' : ''} onchange="bhTaxUpdatePreview()">${opts}</select>
      <div class="form-text small">${r ? 'Das Steuerjahr kann nicht geändert werden.' : 'Vorausgewählt ist das laufende Jahr.'}</div>
    </div>`;
  }

  // Live-Vorschau: bis zu welchem Gewinn fällt keine Steuer an?
  window.bhTaxUpdatePreview = function () {
    const box = document.getElementById('bh-tax-preview');
    const sel = document.getElementById('bh-tax-jahr');
    if (!box || !sel) return;
    const year = parseInt(sel.value, 10);
    const part = (ebene, inputId) => {
      const lim = limitFor(ebene, year);
      const label = LIMIT_LEVELS[ebene];
      if (lim === null) return `<li><strong>${label}:</strong> Keine Freigrenze für ${esc(year)} hinterlegt.</li>`;
      const raw = document.getElementById(inputId).value;
      let verdict = '';
      if (raw !== '') {
        const g = num(raw);
        verdict = g <= lim
          ? ` <span class="badge bg-success">Gewinn ${esc(chf(g))} liegt unter der Freigrenze, keine Steuer zu erwarten</span>`
          : ` <span class="badge bg-warning text-dark">Gewinn ${esc(chf(g))} liegt über der Freigrenze, Steuer fällt an</span>`;
      }
      return `<li><strong>${label}:</strong> steuerfrei bis ${esc(chf(lim))} Gewinn.${verdict}</li>`;
    };
    box.innerHTML = `<div class="fw-bold mb-1"><i class="fas fa-info-circle me-1" aria-hidden="true"></i>Freigrenzen Steuerjahr ${esc(year)}</div>
      <ul class="mb-1 ps-3">${part('bund', 'bh-tax-gewinn-bund')}${part('kanton', 'bh-tax-gewinn')}</ul>
      <div class="text-muted">Angaben ohne Gewähr, massgebend ist die Veranlagung. Freigrenzen pflegst du im Tab «Steuern» unten.</div>`;
    renderCompare(year);
  };

  window.bhSaveTaxAssessment = async function (id) {
    const jahr = parseInt(document.getElementById('bh-tax-jahr').value, 10);
    if (!jahr || jahr < 1990 || jahr > 2100) {
      await UIConfirmKit.alert({ title: 'Steuerjahr ungültig', message: 'Gib ein Steuerjahr zwischen 1990 und 2100 ein.', type: 'warning' });
      return;
    }
    const entst = num(document.getElementById('bh-tax-v-entst').value);
    const verr = num(document.getElementById('bh-tax-v-verr').value);
    const bund = num(document.getElementById('bh-tax-bund').value);
    const kanton = num(document.getElementById('bh-tax-kanton').value);
    const gemeinde = num(document.getElementById('bh-tax-gemeinde').value);
    if ([entst, verr, bund, kanton, gemeinde].some(v => v < 0)) {
      await UIConfirmKit.alert({ title: 'Negative Beträge', message: 'Verluste und Steuerbeträge werden als positive Beträge erfasst.', type: 'warning' });
      return;
    }
    if (entst > 0 && verr > 0) {
      const ok = await UIConfirmKit.confirm({
        title: 'Verlust entstanden und verrechnet?',
        message: 'In einem Steuerjahr entsteht üblicherweise entweder ein Verlust oder es wird ein Verlust verrechnet. Stimmen deine Angaben so?',
        type: 'warning', confirmText: 'Ja, speichern', cancelText: 'Prüfen'
      });
      if (!ok) return;
    }
    const payload = {
      status: document.getElementById('bh-tax-status').value,
      veranlagungsdatum: document.getElementById('bh-tax-vdatum').value || null,
      steuerbarer_gewinn_bund: num(document.getElementById('bh-tax-gewinn-bund').value),
      steuerbarer_gewinn: num(document.getElementById('bh-tax-gewinn').value),
      steuerbares_kapital: num(document.getElementById('bh-tax-kapital').value),
      verlust_entstanden: entst,
      verlust_verrechnet: verr,
      steuer_bund: bund,
      steuer_kanton: kanton,
      steuer_gemeinde: gemeinde,
      bemerkung: document.getElementById('bh-tax-bem').value.trim() || null
    };

    await UIButtonKit.withLoading('#bh-tax-save-btn', async () => {
      try {
        const sb = getSb();
        if (!sb) throw new Error('Keine Datenbankverbindung verfügbar.');
        const { data: u } = await sb.auth.getUser();
        const uid = u && u.user ? u.user.id : null;
        let res;
        if (id) {
          res = await sb.from('tax_assessments').update({ ...payload, updated_by: uid }).eq('id', id).select().single();
        } else {
          res = await sb.from('tax_assessments').insert({ ...payload, steuerjahr: jahr, created_by: uid, updated_by: uid }).select().single();
        }
        if (res.error) {
          if (res.error.code === '23505') throw new Error(`Für das Steuerjahr ${jahr} existiert bereits eine Veranlagung. Bearbeite den bestehenden Eintrag.`);
          throw new Error(res.error.message || 'Speichern fehlgeschlagen.');
        }
        await loadTaxData();
        const c = document.getElementById('bh-tab-content-container');
        if (c && window._bhActiveTab === 'steuern') paintTab(c);
        if (id) {
          bhOpenTaxModal(id);
        } else {
          bhOpenTaxModal(res.data.id); // direkt in den Bearbeitungsmodus für den Scan-Upload
        }
      } catch (e) {
        await UIConfirmKit.alert({ title: 'Speichern fehlgeschlagen', message: e.message, type: 'danger' });
      }
    });
  };

  window.bhDeleteTaxAssessment = async function (id) {
    const r = _rows.find(x => x.id === id);
    if (!r) return;
    const docs = _docs.filter(d => d.assessment_id === id);
    const ok = await UIConfirmKit.confirm({
      title: `Steuerjahr ${r.steuerjahr} löschen?`,
      message: `Die Veranlagung${docs.length ? ` und ${docs.length} hochgeladene(s) Dokument(e)` : ''} werden unwiderruflich gelöscht. Bewahre die Originalbelege auf, bevor du das tust.`,
      type: 'danger', confirmText: 'Endgültig löschen', cancelText: 'Abbrechen'
    });
    if (!ok) return;
    try {
      const sb = getSb();
      if (docs.length) {
        const { error: rmErr } = await sb.storage.from(BUCKET).remove(docs.map(d => d.storage_path));
        if (rmErr) throw new Error(rmErr.message || 'Dokumente konnten nicht aus dem Speicher entfernt werden.');
      }
      const { error } = await sb.from('tax_assessments').delete().eq('id', id);
      if (error) throw new Error(error.message || 'Löschen fehlgeschlagen.');
      await refresh();
    } catch (e) {
      await UIConfirmKit.alert({ title: 'Löschen fehlgeschlagen', message: e.message, type: 'danger' });
    }
  };

  // ----------------------------------------------------------------------------
  // Dokumente: Upload, Öffnen (signierte URL), Löschen
  // ----------------------------------------------------------------------------
  let _uploadBusy = false;

  window.bhUploadTaxDocument = async function (assessmentId) {
    if (_uploadBusy) return; // Schutz vor Mehrfachklick während Umwandlung/Upload
    const r = _rows.find(x => x.id === assessmentId);
    const input = document.getElementById('bh-tax-doc-file');
    const typeSel = document.getElementById('bh-tax-doc-type');
    let file = input && input.files && input.files[0];
    if (!r || !file) {
      await UIConfirmKit.alert({ title: 'Keine Datei', message: 'Wähle zuerst eine Datei aus.', type: 'warning' });
      return;
    }
    if (!ALLOWED_MIME.includes(file.type) && !isHeicFile(file)) {
      await UIConfirmKit.alert({ title: 'Dateityp nicht erlaubt', message: 'Erlaubt sind PDF, JPG, PNG und HEIC.', type: 'warning' });
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      await UIConfirmKit.alert({ title: 'Datei zu gross', message: 'Die Datei darf maximal 25 MB gross sein.', type: 'warning' });
      return;
    }
    const docType = typeSel.value;
    const spinner = '<span class="spinner-border spinner-border-sm me-1" aria-hidden="true"></span>';

    _uploadBusy = true;
    // Der Button wird sofort gesperrt (auch während der HEIC-Umwandlung)
    await UIButtonKit.withLoading('#bh-tax-doc-upload-btn', async () => {
      let uploaded = false;
      let path = '';
      const sb = getSb();
      input.disabled = true;
      typeSel.disabled = true;
      try {
        if (isHeicFile(file)) {
          setDocStatus('info', `${spinner}iPhone-Foto (HEIC) wird umgewandelt. Das kann bis zu 30 Sekunden dauern, bitte nicht nochmals klicken.`);
          if (!window.ImageKit || typeof ImageKit.normalizeFile !== 'function') throw new Error('Bildkonvertierung nicht verfügbar.');
          try {
            file = await ImageKit.normalizeFile(file);
          } catch (convErr) {
            throw new Error('HEIC-Foto konnte nicht umgewandelt werden: ' + convErr.message);
          }
          if (!ALLOWED_MIME.includes(file.type)) throw new Error('Das Foto konnte nicht in JPEG umgewandelt werden.');
          if (file.size > MAX_FILE_BYTES) throw new Error('Die umgewandelte Datei ist grösser als 25 MB.');
        }
        setDocStatus('info', `${spinner}«${esc(file.name)}» wird hochgeladen …`);
        const safeName = file.name.replace(/[^A-Za-z0-9._-]+/g, '_');
        path = `steuern/${r.steuerjahr}/${Date.now()}_${safeName}`;
        const up = await sb.storage.from(BUCKET).upload(path, file, { contentType: file.type, upsert: false });
        if (up.error) throw new Error(up.error.message || 'Upload fehlgeschlagen.');
        uploaded = true;
        const { data: u } = await sb.auth.getUser();
        const ins = await sb.from('tax_assessment_documents').insert({
          assessment_id: assessmentId,
          doc_type: docType,
          file_name: file.name,
          storage_path: path,
          file_size_kb: Math.max(1, Math.round(file.size / 1024)),
          uploaded_by: u && u.user ? u.user.id : null
        }).select('id').single();
        if (ins.error) throw new Error(ins.error.message || 'Dokument konnte nicht registriert werden.');
        await loadTaxData();
        const c = document.getElementById('bh-tab-content-container');
        if (c && window._bhActiveTab === 'steuern') paintTab(c);
        // Nur die Dokumentliste neu zeichnen: das Formular bleibt unverändert
        repaintDocList(assessmentId);
        if (input) input.value = '';
        setDocStatus('success', `<i class="fas fa-check-circle me-1" aria-hidden="true"></i>Dokument hochgeladen: ${esc(file.name)}`);
        const row = document.querySelector(`#bh-tax-doc-list tr[data-doc-id="${ins.data.id}"]`);
        if (row) {
          row.classList.add('table-success');
          setTimeout(() => row.classList.remove('table-success'), 4000);
          row.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
      } catch (e) {
        if (uploaded) { try { await sb.storage.from(BUCKET).remove([path]); } catch (_) { /* Aufräumen best effort */ } }
        setDocStatus('danger', `<i class="fas fa-exclamation-circle me-1" aria-hidden="true"></i>Upload fehlgeschlagen: ${esc(e.message)}`);
      } finally {
        _uploadBusy = false;
        const i2 = document.getElementById('bh-tax-doc-file');
        const t2 = document.getElementById('bh-tax-doc-type');
        if (i2) i2.disabled = false;
        if (t2) t2.disabled = false;
      }
    });
  };

  window.bhOpenTaxDocument = async function (docId) {
    const d = _docs.find(x => x.id === docId);
    if (!d) return;
    try {
      const { data, error } = await getSb().storage.from(BUCKET).createSignedUrl(d.storage_path, 300);
      if (error || !data) throw new Error((error && error.message) || 'Link konnte nicht erstellt werden.');
      window.open(data.signedUrl, '_blank', 'noopener');
    } catch (e) {
      await UIConfirmKit.alert({ title: 'Dokument nicht verfügbar', message: e.message, type: 'danger' });
    }
  };

  window.bhDeleteTaxDocument = async function (docId) {
    const d = _docs.find(x => x.id === docId);
    if (!d) return;
    const ok = await UIConfirmKit.confirm({
      title: 'Dokument löschen?',
      message: `«${d.file_name}» wird unwiderruflich gelöscht.`,
      type: 'danger', confirmText: 'Löschen', cancelText: 'Abbrechen'
    });
    if (!ok) return;
    try {
      const sb = getSb();
      const rm = await sb.storage.from(BUCKET).remove([d.storage_path]);
      if (rm.error) throw new Error(rm.error.message || 'Datei konnte nicht entfernt werden.');
      const { error } = await sb.from('tax_assessment_documents').delete().eq('id', docId);
      if (error) throw new Error(error.message || 'Löschen fehlgeschlagen.');
      await loadTaxData();
      const c = document.getElementById('bh-tab-content-container');
      if (c && window._bhActiveTab === 'steuern') paintTab(c);
      repaintDocList(d.assessment_id);
      setDocStatus('success', '<i class="fas fa-check-circle me-1" aria-hidden="true"></i>Dokument gelöscht.');
    } catch (e) {
      await UIConfirmKit.alert({ title: 'Löschen fehlgeschlagen', message: e.message, type: 'danger' });
    }
  };

  // ----------------------------------------------------------------------------
  // Excel-Export
  // ----------------------------------------------------------------------------
  window.bhExportTaxAssessments = function () {
    const data = _rows.map(r => ({
      steuerjahr: r.steuerjahr,
      status: r.status,
      veranlagung: r.veranlagungsdatum ? UIFormatKit.formatDate(r.veranlagungsdatum) : '',
      gewinnBund: num(r.steuerbarer_gewinn_bund),
      gewinn: num(r.steuerbarer_gewinn),
      kapital: num(r.steuerbares_kapital),
      entstanden: num(r.verlust_entstanden),
      verrechnet: num(r.verlust_verrechnet),
      bund: num(r.steuer_bund),
      kanton: num(r.steuer_kanton),
      gemeinde: num(r.steuer_gemeinde),
      total: num(r.steuer_total),
      bemerkung: r.bemerkung || ''
    }));
    UIExportKit.dataToExcel(data, {
      headers: { steuerjahr: 'Steuerjahr', status: 'Status', veranlagung: 'Veranlagung', gewinnBund: 'Steuerbarer Gewinn Bund', gewinn: 'Steuerbarer Gewinn Kanton/Gemeinde', kapital: 'Steuerbares Kapital', entstanden: 'Verlust entstanden', verrechnet: 'Verlust verrechnet', bund: 'Steuer Bund', kanton: 'Steuer Kanton', gemeinde: 'Steuer Gemeinde', total: 'Steuer total', bemerkung: 'Bemerkung' },
      columnWidths: [11, 13, 13, 18, 22, 18, 16, 16, 13, 13, 15, 13, 30],
      sheetName: 'Steuern',
      filename: 'Steuerveranlagungen'
    });
  };
})();