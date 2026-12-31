// ==============================================================================
// vorstand/js/resultate/resultate-official-rankings.js
// Offizielle Swiss-Shooting-Ranglisten (SMM-G50 & SGM-G50, inkl. Elite & U21)
//
// Funktionen:
//   - Zeigt Cron-Status, letzten Abruf und alle offiziellen SSV-Ranglisten-
//     Dokumente je Wettbewerb & Saison (inkl. historisch 2026 und aktiv 2027).
//   - Manueller Sync ("SSV jetzt prüfen") mit Jahres- & Wettbewerbswahl.
//   - Manueller PDF-Upload (SHA-256-Vorabcheck, Magic Bytes & Parser serverseitig
//     via Edge Function sync-ssv-rankings).
//   - Prüf- & Freigabe-Modal mit editierbaren Muhen-Resultaten, automatischem
//     Cross-Check gegen public.contest_results, 8er-Ligatabelle (SMM) bzw.
//     Einzelrunden (SGM), Revisions-Historie & doc-share Kurzlink.
//
// Richtlinien: Du-Form, UIConfirmKit, UIButtonKit, UIFormatKit, UIModalKit,
//             konsequentes escapeHtml(), Event-Delegation (data-ssv-action),
//             kein new Date().getFullYear() als Saison-Default.
// ==============================================================================

(function () {
  'use strict';

  const COMP_MAP = {
    mannschaft: 'smm',
    gruppe: 'sgm',
    smm: 'smm',
    sgm: 'sgm'
  };

  const STATUS_META = {
    draft: { label: 'Entwurf', cls: 'bg-primary-subtle text-primary border border-primary-subtle' },
    needs_review: { label: 'Prüfung nötig', cls: 'bg-warning-subtle text-warning-emphasis border border-warning-subtle' },
    approved: { label: 'Freigegeben', cls: 'bg-success-subtle text-success border border-success-subtle' },
    superseded: { label: 'Ersetzt', cls: 'bg-secondary-subtle text-secondary border border-secondary-subtle' },
    rejected: { label: 'Abgelehnt', cls: 'bg-danger-subtle text-danger border border-danger-subtle' }
  };

  const KAT_LABELS = {
    elite: 'Elite',
    u21: 'U21 (Junioren)',
    auflage: 'Auflage',
    alle: 'Alle'
  };

  let _state = {
    filterStatus: 'all', // 'open' | 'approved' | 'all' | 'rejected'
    filterStatusUserSet: false,
    filterKat: 'all',    // 'all' | 'elite' | 'u21'
    lastComp: null,
    docs: [],
    openDocsAllYears: [],
    statusInfo: null,
    currentDoc: null,
    currentEntries: [],
    delegationBound: false
  };

  function getSupa() {
    if (typeof window.getSupabaseClient === 'function') return window.getSupabaseClient();
    return window.supabaseClient || null;
  }

  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function fmtDateTime(iso) {
    if (!iso) return '–';
    if (typeof UIFormatKit !== 'undefined' && UIFormatKit.formatDate && UIFormatKit.formatTime) {
      return `${UIFormatKit.formatDate(iso)} ${UIFormatKit.formatTime(iso)}`;
    }
    const d = new Date(iso);
    return isNaN(d.getTime()) ? esc(iso) : d.toLocaleString('de-CH', { dateStyle: 'short', timeStyle: 'short' });
  }

  function fmtPoints(val) {
    if (val === null || val === undefined || val === '') return '–';
    const n = Number(val);
    if (!isFinite(n)) return esc(val);
    const rounded = Math.round(n);
    const sign = rounded < 0 ? '-' : '';
    return sign + String(Math.abs(rounded)).replace(/\B(?=(\d{3})+(?!\d))/g, "'");
  }

  function isAdmin() {
    if (typeof window.hasRole === 'function' && window.hasRole('admin')) return true;
    if (window.Perms && typeof window.Perms.has === 'function' && window.Perms.has('*')) return true;
    if (window.currentUserRole === 'admin') return true;
    if (Array.isArray(window.userRoles) && window.userRoles.includes('admin')) return true;
    return false;
  }

  function canManage() {
    if (isAdmin()) return true;
    if (window.Perms && typeof window.Perms.has === 'function') return window.Perms.has('resultate.manage');
    return typeof hasWriteAccess === 'function' ? hasWriteAccess('resultate') : false;
  }

  function getCurrentComp() {
    return COMP_MAP[window._resultateContestType || 'mannschaft'] || 'smm';
  }

  function getCurrentYear() {
    return Number(window._resultateYear) || null;
  }

  function safeExternalUrl(rawUrl) {
    if (!rawUrl) return '';
    try {
      const u = new URL(String(rawUrl));
      return u.protocol === 'https:' ? u.toString() : '';
    } catch (_) {
      return '';
    }
  }

  async function sha256HexFile(file) {
    const ab = await file.arrayBuffer();
    const digest = await crypto.subtle.digest('SHA-256', ab);
    return {
      arrayBuffer: ab,
      sha256: Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('')
    };
  }

  function arrayBufferToBase64(buffer) {
    const bytes = new Uint8Array(buffer);
    let binary = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(binary);
  }

  function ensureModals() {
    if (!document.getElementById('ssv-ranking-review-modal')) {
      const wrapper = document.createElement('div');
      wrapper.innerHTML = `
        <!-- Prüf- & Freigabe-Modal -->
        <div class="modal fade" id="ssv-ranking-review-modal" tabindex="-1" aria-labelledby="ssvReviewModalLabel" aria-hidden="true">
          <div class="modal-dialog modal-xl modal-dialog-scrollable">
            <div class="modal-content border-0 rounded-4 shadow">
              <div class="modal-header bg-dark text-white border-0 py-3 rounded-top-4">
                <h5 class="modal-title fw-bold" id="ssvReviewModalLabel">
                  <i class="fas fa-trophy text-warning me-2"></i>Offizielle SSV-Rangliste prüfen &amp; freigeben
                </h5>
                <button type="button" class="btn-close btn-close-white" data-bs-dismiss="modal" aria-label="Schliessen"></button>
              </div>
              <div class="modal-body p-3 p-md-4" id="ssv-review-modal-body"></div>
              <div class="modal-footer border-0 bg-light rounded-bottom-4 d-flex justify-content-between flex-wrap gap-2" id="ssv-review-modal-footer"></div>
            </div>
          </div>
        </div>

        <!-- Manueller Sync-Modal -->
        <div class="modal fade" id="ssv-sync-options-modal" tabindex="-1" aria-labelledby="ssvSyncOptionsLabel" aria-hidden="true">
          <div class="modal-dialog modal-dialog-centered">
            <div class="modal-content border-0 rounded-4 shadow">
              <div class="modal-header bg-primary text-white border-0 py-3 rounded-top-4">
                <h5 class="modal-title fw-bold" id="ssvSyncOptionsLabel">
                  <i class="fas fa-sync-alt me-2"></i>SSV-Ranglisten von swissshooting.ch abrufen
                </h5>
                <button type="button" class="btn-close btn-close-white" data-bs-dismiss="modal" aria-label="Schliessen"></button>
              </div>
              <div class="modal-body p-4">
                <p class="small text-muted mb-3">
                  Der Abruf liest die öffentlichen Resultate-Seiten von <strong>swissshooting.ch</strong> (SMM-G50 / SGM-G50).
                  Es werden ausschliesslich Dokumente mit <strong>Stand ab 01.01.2027</strong> berücksichtigt; neue PDFs landen zuerst als <strong>Entwurf</strong> – es wird nichts automatisch veröffentlicht.
                </p>
                <div class="mb-3">
                  <label for="ssv-sync-year" class="form-label small fw-bold">Ziel-Saisonjahr</label>
                  <input type="number" id="ssv-sync-year" class="form-control form-control-sm" min="2002" max="2100">
                </div>
                <div class="mb-3">
                  <label class="form-label small fw-bold d-block">Wettbewerbe</label>
                  <div class="form-check form-check-inline">
                    <input class="form-check-input" type="checkbox" id="ssv-sync-comp-smm" value="smm" checked>
                    <label class="form-check-label small" for="ssv-sync-comp-smm">SMM-G50 (Mannschaft)</label>
                  </div>
                  <div class="form-check form-check-inline">
                    <input class="form-check-input" type="checkbox" id="ssv-sync-comp-sgm" value="sgm" checked>
                    <label class="form-check-label small" for="ssv-sync-comp-sgm">SGM-G50 (Gruppe Elite &amp; U21)</label>
                  </div>
                </div>
                <div class="form-check">
                  <input class="form-check-input" type="checkbox" id="ssv-sync-notify">
                  <label class="form-check-label small" for="ssv-sync-notify">
                    E-Mail-Info an zuständige Verteiler senden (für historische Nachimporte besser deaktiviert lassen)
                  </label>
                </div>
              </div>
              <div class="modal-footer border-0 bg-light rounded-bottom-4">
                <button type="button" class="btn btn-outline-secondary btn-sm" data-bs-dismiss="modal">Abbrechen</button>
                <button type="button" id="ssv-btn-run-sync" class="btn btn-primary btn-sm fw-bold" data-ssv-action="run-sync">
                  <i class="fas fa-cloud-download-alt me-1"></i>Jetzt abrufen
                </button>
              </div>
            </div>
          </div>
        </div>

        <!-- Manueller PDF-Upload-Modal -->
        <div class="modal fade" id="ssv-upload-modal" tabindex="-1" aria-labelledby="ssvUploadLabel" aria-hidden="true">
          <div class="modal-dialog modal-dialog-centered">
            <div class="modal-content border-0 rounded-4 shadow">
              <div class="modal-header bg-success text-white border-0 py-3 rounded-top-4">
                <h5 class="modal-title fw-bold" id="ssvUploadLabel">
                  <i class="fas fa-file-pdf me-2"></i>Offizielle SSV-Rangliste hochladen
                </h5>
                <button type="button" class="btn-close btn-close-white" data-bs-dismiss="modal" aria-label="Schliessen"></button>
              </div>
              <div class="modal-body p-4">
                <div class="row g-2 mb-3">
                  <div class="col-6">
                    <label for="ssv-up-comp" class="form-label small fw-bold">Wettbewerb</label>
                    <select id="ssv-up-comp" class="form-select form-select-sm">
                      <option value="smm">SMM-G50 (Mannschaft)</option>
                      <option value="sgm">SGM-G50 (Gruppe)</option>
                    </select>
                  </div>
                  <div class="col-6">
                    <label for="ssv-up-year" class="form-label small fw-bold">Saisonjahr</label>
                    <input type="number" id="ssv-up-year" class="form-control form-control-sm" min="2000" max="2100">
                  </div>
                </div>
                <div class="row g-2 mb-3">
                  <div class="col-6">
                    <label for="ssv-up-kat" class="form-label small fw-bold">Kategorie (optional)</label>
                    <select id="ssv-up-kat" class="form-select form-select-sm">
                      <option value="">Automatisch erkennen</option>
                      <option value="elite">Elite</option>
                      <option value="u21">U21 (Junioren)</option>
                    </select>
                  </div>
                  <div class="col-6">
                    <label for="ssv-up-title" class="form-label small fw-bold">Titel (optional)</label>
                    <input type="text" id="ssv-up-title" class="form-control form-control-sm" placeholder="z. B. SMM-G50 7. Runde">
                  </div>
                </div>
                <div class="mb-3">
                  <label for="ssv-up-url" class="form-label small fw-bold">Offizielle Übersichts-URL</label>
                  <input type="url" id="ssv-up-url" class="form-control form-control-sm" value="https://www.swissshooting.ch/de/resultate/">
                </div>
                <div class="mb-2">
                  <label for="ssv-up-file" class="form-label small fw-bold">Ranglisten-PDF (max. 15 MB) *</label>
                  <input type="file" id="ssv-up-file" class="form-control form-control-sm" accept=".pdf,application/pdf">
                  <div id="ssv-up-hash-hint" class="form-text small mt-1"></div>
                </div>
              </div>
              <div class="modal-footer border-0 bg-light rounded-bottom-4">
                <button type="button" class="btn btn-outline-secondary btn-sm" data-bs-dismiss="modal">Abbrechen</button>
                <button type="button" id="ssv-btn-do-upload" class="btn btn-success btn-sm fw-bold" data-ssv-action="do-upload">
                  <i class="fas fa-upload me-1"></i>Hochladen &amp; auswerten
                </button>
              </div>
            </div>
          </div>
        </div>
      `;
      document.body.appendChild(wrapper);

      const fileInput = document.getElementById('ssv-up-file');
      if (fileInput) {
        fileInput.addEventListener('change', async () => {
          const hint = document.getElementById('ssv-up-hash-hint');
          const file = fileInput.files && fileInput.files[0];
          if (!hint) return;
          if (!file) { hint.textContent = ''; return; }
          try {
            const { sha256 } = await sha256HexFile(file);
            const supa = getSupa();
            const { data: dup } = supa
              ? await supa
                  .from('official_ranking_documents')
                  .select('id, dokument_titel, revision_no, status')
                  .eq('source_sha256', sha256)
                  .in('status', ['draft', 'needs_review', 'approved', 'superseded'])
                  .maybeSingle()
              : { data: null };
            if (dup) {
              hint.innerHTML = `<span class="text-warning-emphasis fw-semibold"><i class="fas fa-exclamation-triangle me-1"></i>Duplikat erkannt: "${esc(dup.dokument_titel)}" (v${dup.revision_no}, ${esc(dup.status)}). SHA-256: <code>${sha256.slice(0, 12)}…</code></span>`;
            } else {
              hint.innerHTML = `<span class="text-success"><i class="fas fa-check-circle me-1"></i>Neue Datei (SHA-256: <code>${sha256.slice(0, 12)}…</code>)</span>`;
            }
          } catch (_) {
            hint.textContent = '';
          }
        });
      }
    }

    if (!_state.delegationBound) {
      _state.delegationBound = true;
      document.addEventListener('click', (e) => {
        const el = e.target.closest('[data-ssv-action]');
        if (!el) return;
        const action = el.dataset.ssvAction;
        if (action === 'filter-status') {
          _state.filterStatus = el.dataset.ssvFilter || 'all';
          _state.filterStatusUserSet = true;
          renderPanelDocs();
        } else if (action === 'filter-kat') {
          _state.filterKat = el.dataset.ssvKat || 'all';
          renderPanelDocs();
        } else if (action === 'open-sync') {
          openSyncModal();
        } else if (action === 'run-sync') {
          executeSync();
        } else if (action === 'open-upload') {
          openUploadModal();
        } else if (action === 'do-upload') {
          executeManualUpload();
        } else if (action === 'open-review') {
          openReviewModal(el.dataset.docId || '');
        } else if (action === 'download-pdf') {
          downloadPdf(el.dataset.storagePath || '', el.dataset.filename || 'rangliste.pdf');
        } else if (action === 'copy-share') {
          copyShareUrl(el.dataset.shareUrl || '');
        } else if (action === 'add-entry-row') {
          addEmptyEntryRow();
        } else if (action === 'remove-entry-row') {
          removeEntryRow(Number(el.dataset.idx));
        } else if (action === 'save-draft') {
          saveDraftChanges();
        } else if (action === 'approve-doc') {
          approveCurrentDoc();
        } else if (action === 'reject-doc') {
          rejectCurrentDoc();
        }
      });
    }
  }

  function applyBadgeEl(el, count, tip) {
    if (!el) return;
    if (count > 0) {
      el.textContent = String(count);
      if (tip) el.title = tip;
      el.classList.remove('d-none');
    } else {
      el.classList.add('d-none');
      el.removeAttribute('title');
    }
  }

  async function refreshBadge() {
    const supa = getSupa();
    if (!supa) return 0;
    try {
      const { data, error } = await supa.rpc('get_official_ranking_sync_status');
      if (error) return 0;
      _state.statusInfo = data || null;
      const openSmm = Number(data?.open_smm) || 0;
      const openSgm = Number(data?.open_sgm) || 0;
      const comp = getCurrentComp();
      const count = comp === 'sgm' ? openSgm : openSmm;
      applyBadgeEl(
        document.getElementById('resultate-ssv-open-badge'),
        count,
        count === 1 ? '1 offene SSV-Rangliste zur Prüfung' : `${count} offene SSV-Ranglisten zur Prüfung`
      );
      applyBadgeEl(
        document.getElementById('resultate-tab-badge-mannschaft'),
        openSmm,
        openSmm === 1 ? '1 offene SMM-Rangliste zur Prüfung' : `${openSmm} offene SMM-Ranglisten zur Prüfung`
      );
      applyBadgeEl(
        document.getElementById('resultate-tab-badge-gruppe'),
        openSgm,
        openSgm === 1 ? '1 offene SGM-Rangliste zur Prüfung' : `${openSgm} offene SGM-Ranglisten zur Prüfung`
      );
      return count;
    } catch (_) {
      return 0;
    }
  }

  async function renderPanel(wrapEl) {
    ensureModals();
    if (!wrapEl) return;
    const supa = getSupa();
    if (!supa) {
      wrapEl.innerHTML = `<div class="alert alert-danger">Supabase-Client ist nicht verfügbar.</div>`;
      return;
    }

    const comp = getCurrentComp();
    const year = getCurrentYear();
    if (_state.lastComp !== comp) {
      _state.lastComp = comp;
      _state.filterStatusUserSet = false;
    }
    wrapEl.innerHTML = `<div class="text-center py-4 text-muted"><div class="spinner-border spinner-border-sm text-primary me-2"></div>Lade offizielle SSV-Ranglisten (${esc(comp.toUpperCase())}-G50, ${esc(year || 'Alle')})…</div>`;

    try {
      let query = supa
        .from('official_ranking_documents')
        .select('*, entries:official_ranking_entries(*)')
        .eq('wettbewerb', comp)
        .order('saison_jahr', { ascending: false })
        .order('runde', { ascending: true, nullsFirst: false })
        .order('datum', { ascending: false, nullsFirst: false })
        .order('revision_no', { ascending: false })
        .limit(120);
      if (year) query = query.eq('saison_jahr', year);

      const openQuery = supa
        .from('official_ranking_documents')
        .select('*, entries:official_ranking_entries(*)')
        .eq('wettbewerb', comp)
        .in('status', ['draft', 'needs_review'])
        .order('saison_jahr', { ascending: false })
        .order('runde', { ascending: true, nullsFirst: false })
        .order('datum', { ascending: false, nullsFirst: false })
        .order('revision_no', { ascending: false })
        .limit(200);

      const [statusRes, docsRes, openRes] = await Promise.all([
        supa.rpc('get_official_ranking_sync_status'),
        query,
        openQuery
      ]);
      if (docsRes.error) throw docsRes.error;
      if (openRes.error) throw openRes.error;
      _state.statusInfo = statusRes.error ? null : statusRes.data;
      _state.docs = Array.isArray(docsRes.data) ? docsRes.data : [];
      _state.openDocsAllYears = Array.isArray(openRes.data) ? openRes.data : [];

      if (!_state.filterStatusUserSet) {
        _state.filterStatus = _state.openDocsAllYears.length > 0 ? 'open' : 'all';
      }

      const st = _state.statusInfo;
      const cronTxt = st?.cron_active
        ? `<span class="badge bg-success-subtle text-success border border-success-subtle"><i class="fas fa-clock me-1"></i>Auto-Abruf aktiv (${esc(st.cron_schedule)})</span>`
        : `<span class="badge bg-secondary-subtle text-secondary border">Auto-Abruf pausiert</span>`;
      const lastTxt = st?.last_run?.started_at
        ? `Letzter Lauf: <strong>${esc(fmtDateTime(st.last_run.started_at))}</strong> (${esc(st.last_run.status)}, ${st.last_run.new_documents || 0} neu, ${st.last_run.skipped_unchanged || 0} unverändert)`
        : 'Noch kein automatischer Abruf protokolliert';

      wrapEl.innerHTML = `
        <div class="d-flex justify-content-between align-items-center flex-wrap gap-2 mb-3 p-3 rounded-3 bg-light border">
          <div>
            <div class="d-flex align-items-center gap-2 flex-wrap">
              <span class="fw-bold text-dark"><i class="fas fa-award text-warning me-1"></i>Offizielle Swiss-Shooting-Ranglisten (${esc(comp.toUpperCase())}-G50${year ? ` · ${esc(year)}` : ''})</span>
              ${cronTxt}
            </div>
            <div class="small text-muted mt-1">${lastTxt}</div>
          </div>
          ${canManage() ? `
            <div class="d-flex gap-2 flex-wrap">
              <button type="button" class="btn btn-sm btn-outline-success fw-semibold" data-ssv-action="open-upload">
                <i class="fas fa-file-pdf me-1"></i>PDF hochladen
              </button>
              <button type="button" class="btn btn-sm btn-primary fw-semibold" data-ssv-action="open-sync">
                <i class="fas fa-sync-alt me-1"></i>SSV jetzt prüfen
              </button>
            </div>
          ` : ''}
        </div>
        <div class="alert alert-info py-2 px-3 small rounded-3 mb-3">
          <i class="fas fa-shield-alt me-1"></i>
          Neue PDFs von <strong>swissshooting.ch</strong> werden hier zuerst als <strong>Entwurf</strong> abgelegt und automatisch mit unseren internen Resultaten (<code>contest_results</code>) abgeglichen. Erst nach deiner Freigabe gelten sie als offiziell veröffentlicht.
        </div>
        <div id="ssv-rankings-filters" class="d-flex justify-content-between align-items-center flex-wrap gap-2 mb-3"></div>
        <div id="ssv-rankings-list"></div>
      `;

      renderPanelDocs();
      refreshBadge();
    } catch (err) {
      wrapEl.innerHTML = `<div class="alert alert-danger mb-0"><i class="fas fa-exclamation-triangle me-2"></i>Konnte SSV-Ranglisten nicht laden: ${esc(err.message || String(err))}</div>`;
    }
  }

  function sortRankingDocs(list) {
    return list.slice().sort((a, b) => {
      const yrDiff = (Number(b.saison_jahr) || 0) - (Number(a.saison_jahr) || 0);
      if (yrDiff !== 0) return yrDiff;
      const ra = a.runde !== null && a.runde !== undefined && a.runde !== '' ? Number(a.runde) : 999;
      const rb = b.runde !== null && b.runde !== undefined && b.runde !== '' ? Number(b.runde) : 999;
      if (ra !== rb) return ra - rb;
      const da = a.datum ? String(a.datum) : '';
      const db = b.datum ? String(b.datum) : '';
      if (da !== db) return db.localeCompare(da);
      return (Number(b.revision_no) || 0) - (Number(a.revision_no) || 0);
    });
  }

  function renderPanelDocs() {
    const filtersEl = document.getElementById('ssv-rankings-filters');
    const listEl = document.getElementById('ssv-rankings-list');
    if (!filtersEl || !listEl) return;

    const comp = getCurrentComp();
    const currentYear = getCurrentYear();
    const openCountAll = _state.openDocsAllYears.length;
    const sBtns = [
      { k: 'all', label: 'Alle / Historie' },
      { k: 'open', label: openCountAll > 0 ? `Offen zur Prüfung <span class="badge rounded-pill bg-danger ms-1">${openCountAll}</span>` : 'Offen zur Prüfung' },
      { k: 'approved', label: 'Freigegeben' },
      { k: 'rejected', label: 'Abgelehnt' }
    ].map((b) => `<button type="button" class="btn btn-sm ${_state.filterStatus === b.k ? 'btn-primary fw-bold' : 'btn-outline-secondary'}" data-ssv-action="filter-status" data-ssv-filter="${b.k}">${b.label}</button>`).join('');

    const katBtns = comp === 'sgm'
      ? `<div class="btn-group btn-group-sm" role="group" aria-label="Kategorie">` +
        [
          { k: 'all', label: 'Alle' },
          { k: 'elite', label: 'Elite' },
          { k: 'u21', label: 'U21' }
        ].map((b) => `<button type="button" class="btn btn-sm ${_state.filterKat === b.k ? 'btn-dark fw-bold' : 'btn-outline-dark'}" data-ssv-action="filter-kat" data-ssv-kat="${b.k}">${b.label}</button>`).join('') +
        `</div>`
      : '';

    filtersEl.innerHTML = `<div class="btn-group btn-group-sm resultate-ssv-filter-pills" role="group" aria-label="Status-Filter">${sBtns}</div>${katBtns}`;

    let filtered = _state.filterStatus === 'open' ? _state.openDocsAllYears.slice() : _state.docs.slice();
    if (_state.filterStatus === 'approved') {
      filtered = filtered.filter((d) => d.status === 'approved');
    } else if (_state.filterStatus === 'rejected') {
      filtered = filtered.filter((d) => d.status === 'rejected');
    }
    if (comp === 'sgm' && _state.filterKat !== 'all') {
      filtered = filtered.filter((d) => d.kategorie === _state.filterKat);
    }
    filtered = sortRankingDocs(filtered);

    const otherYears = _state.filterStatus === 'open' && currentYear
      ? [...new Set(filtered.map((d) => Number(d.saison_jahr)).filter((y) => y && y !== currentYear))].sort((a, b) => b - a)
      : [];
    const crossYearHintHtml = otherYears.length > 0
      ? `<div class="alert alert-warning py-2 px-3 small rounded-3 mb-2">
           <i class="fas fa-info-circle me-1"></i>
           Hier werden alle offenen Prüfungen für <strong>${esc(comp.toUpperCase())}-G50</strong> über alle Saisonjahre angezeigt (inkl. Saison ${otherYears.map(esc).join(', ')}).
         </div>`
      : '';

    if (filtered.length === 0) {
      listEl.innerHTML = `
        <div class="text-center text-muted py-5 border rounded-3 bg-white">
          <i class="fas fa-folder-open fa-2x mb-2 opacity-50"></i>
          <div class="fw-semibold">Für diesen Filter sind noch keine SSV-Ranglisten gespeichert.</div>
          ${canManage() ? `<div class="small mt-1">Klicke oben auf <strong>«SSV jetzt prüfen»</strong>, um die offiziellen PDFs von swissshooting.ch einzulesen.</div>` : ''}
        </div>`;
      return;
    }

    const rowsHtml = filtered.map((d) => {
      const st = STATUS_META[d.status] || { label: d.status, cls: 'bg-light text-dark border' };
      const entries = Array.isArray(d.entries) ? d.entries : [];
      entries.sort((a, b) => String(a.mannschaft || '').localeCompare(String(b.mannschaft || ''), 'de', { numeric: true }));

      const teamsHtml = entries.length > 0
        ? entries.map((e) => {
            const cc = e.internal_crosscheck || {};
            const ccBadge = cc.status === 'matched'
              ? `<span class="badge bg-success-subtle text-success ms-1" title="Stimmt exakt mit internen Resultaten überein">✓ intern</span>`
              : cc.status === 'mismatch'
                ? `<span class="badge bg-danger-subtle text-danger ms-1" title="Abweichung: offiziell ${esc(cc.official_round_points)} vs. intern ${esc(cc.internal_sum)}">⚠ Diff ${esc(cc.diff)}</span>`
                : '';
            const mpTxt = e.match_punkte !== null && e.match_punkte !== undefined ? ` · ${fmtPoints(e.match_punkte)} MP` : '';
            const qTxt = e.qualifikation_flag ? ` <span class="badge bg-info-subtle text-info-emphasis">${esc(e.qualifikation_flag)}</span>` : '';
            return `<div class="small mb-0.5"><strong>${esc(e.mannschaft)}</strong>: ${e.rang ? `${esc(e.rang)}.` : '–'}${e.ist_geteilter_rang ? ' (get.)' : ''} · ${fmtPoints(e.punkte)} Pkt${mpTxt}${qTxt}${ccBadge}</div>`;
          }).join('')
        : `<span class="small text-muted fst-italic">Keine Muhen-Teams automatisch zugeordnet (${esc(d.parse_status)})</span>`;

      const yearBadge = d.saison_jahr
        ? `<span class="badge bg-secondary-subtle text-dark border ms-1">${esc(d.saison_jahr)}</span>`
        : '';
      const katBadge = comp === 'sgm'
        ? `<span class="badge ${d.kategorie === 'u21' ? 'bg-info-subtle text-info-emphasis' : 'bg-light text-dark'} border ms-1">${esc(KAT_LABELS[d.kategorie] || d.kategorie)}</span>`
        : '';
      const revBadge = `<span class="badge bg-light text-muted border ms-1">v${esc(d.revision_no)}</span>`;
      const actionLabel = (d.status === 'draft' || d.status === 'needs_review') && canManage() ? 'Prüfen' : 'Details';

      return `
        <tr>
          <td>
            <div class="fw-semibold text-dark">${esc(d.dokument_titel)}${yearBadge}${katBadge}${revBadge}</div>
            <div class="small text-muted">
              ${d.stand ? `Stand: ${esc(d.stand)}` : (d.source_version_label ? `Datum: ${esc(d.source_version_label)}` : '')}
              · Hash: <code>${esc(String(d.source_sha256 || '').slice(0, 10))}</code>
              · ${d.ingest_source === 'manual_upload' ? 'Manuell' : 'SSV-Sync'}
            </div>
          </td>
          <td>${teamsHtml}</td>
          <td><span class="badge ${st.cls}">${esc(st.label)}</span></td>
          <td class="text-end text-nowrap">
            <button type="button" class="btn btn-sm btn-outline-secondary" data-ssv-action="download-pdf" data-storage-path="${esc(d.storage_path)}" data-filename="${esc(d.sanitized_filename)}" title="Archiviertes Original-PDF herunterladen">
              <i class="fas fa-file-pdf"></i>
            </button>
            <button type="button" class="btn btn-sm btn-primary ms-1" data-ssv-action="open-review" data-doc-id="${esc(d.id)}">${actionLabel}</button>
          </td>
        </tr>
      `;
    }).join('');

    listEl.innerHTML = `
      ${crossYearHintHtml}
      <div class="table-responsive rounded-3 border bg-white">
        <table class="table table-sm table-hover align-middle mb-0 exclude-responsive">
          <thead class="table-light small text-muted">
            <tr>
              <th>Dokument / Stand</th>
              <th>Muhen-Resultate &amp; Abgleich</th>
              <th>Status</th>
              <th class="text-end">Aktionen</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </div>
    `;
  }

  function openSyncModal() {
    ensureModals();
    const yr = getCurrentYear();
    const yrInp = document.getElementById('ssv-sync-year');
    if (yrInp && yr) yrInp.value = String(yr);
    const notifyCb = document.getElementById('ssv-sync-notify');
    if (notifyCb) notifyCb.checked = false;
    bootstrap.Modal.getOrCreateInstance(document.getElementById('ssv-sync-options-modal')).show();
  }

  async function executeSync() {
    const supa = getSupa();
    if (!supa) return;
    const year = parseInt(document.getElementById('ssv-sync-year')?.value || '', 10);
    const comps = [];
    if (document.getElementById('ssv-sync-comp-smm')?.checked) comps.push('smm');
    if (document.getElementById('ssv-sync-comp-sgm')?.checked) comps.push('sgm');
    const sendNotifications = Boolean(document.getElementById('ssv-sync-notify')?.checked);

    if (!year || year < 2002 || year > 2100) {
      await UIConfirmKit.alert({ title: 'Ungültiges Jahr', message: 'Bitte gib ein gültiges Saisonjahr (2002–2100) ein.', type: 'warning' });
      return;
    }
    if (comps.length === 0) {
      await UIConfirmKit.alert({ title: 'Kein Wettbewerb gewählt', message: 'Bitte wähle mindestens SMM-G50 oder SGM-G50 aus.', type: 'warning' });
      return;
    }

    await UIButtonKit.withLoading('#ssv-btn-run-sync', async () => {
      try {
        const { data: sess } = await supa.auth.getSession();
        const token = sess?.session?.access_token;
        if (!token) throw new Error('Keine aktive Sitzung gefunden. Bitte melde dich neu an.');

        const baseUrl = (supa.supabaseUrl || window.SUPABASE_URL || '').replace(/\/+$/, '');
        const res = await fetch(`${baseUrl}/functions/v1/sync-ssv-rankings`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${token}`,
            'apikey': supa.supabaseKey || window.SUPABASE_ANON_KEY || ''
          },
          body: JSON.stringify({
            trigger: 'manual_ui',
            year,
            competitions: comps,
            send_notifications: sendNotifications
          })
        });
        const json = await res.json().catch(() => ({}));
        if (res.status === 409) {
          await UIConfirmKit.alert({ title: 'Abruf läuft bereits', message: 'Es läuft gerade bereits ein SSV-Ranglisten-Abruf. Bitte warte kurz.', type: 'warning' });
          return;
        }
        if (!res.ok || json.success === false) {
          throw new Error(json.error || (Array.isArray(json.errors) ? json.errors.join('\n') : `HTTP ${res.status}`));
        }

        const c = json.counters || {};
        bootstrap.Modal.getInstance(document.getElementById('ssv-sync-options-modal'))?.hide();
        await UIConfirmKit.alert({
          title: 'SSV-Abruf abgeschlossen',
          message:
            `Saison <strong>${esc(year)}</strong> geprüft:<br>` +
            `• Gefundene PDF-Links: <strong>${c.discovered_links || 0}</strong><br>` +
            `• Neu als Entwurf eingelesen: <strong>${c.new_documents || 0}</strong><br>` +
            `• Unverändert / Duplikate: <strong>${(c.skipped_unchanged || 0) + (c.duplicate_documents || 0)}</strong><br>` +
            `• Fehler: <strong>${c.failed_documents || 0}</strong>` +
            (Array.isArray(json.errors) && json.errors.length > 0 ? `<hr><div class="small text-danger">${json.errors.map(esc).join('<br>')}</div>` : ''),
          type: (c.failed_documents || 0) > 0 ? 'warning' : 'info'
        });

        const wrap = document.getElementById('resultate-wrap');
        if (window._resultateViewMode === 'ssv' && wrap) await renderPanel(wrap);
        else await refreshBadge();
        if (typeof window.refreshAllPortalPendenzenBadges === 'function') window.refreshAllPortalPendenzenBadges();
      } catch (err) {
        await UIConfirmKit.alert({ title: 'Fehler beim SSV-Abruf', message: esc(err.message || String(err)), type: 'danger' });
      }
    });
  }

  function openUploadModal() {
    ensureModals();
    const compSel = document.getElementById('ssv-up-comp');
    if (compSel) compSel.value = getCurrentComp();
    const yrInp = document.getElementById('ssv-up-year');
    const yr = getCurrentYear();
    if (yrInp && yr) yrInp.value = String(yr);
    const fileInp = document.getElementById('ssv-up-file');
    if (fileInp) fileInp.value = '';
    const hint = document.getElementById('ssv-up-hash-hint');
    if (hint) hint.textContent = '';
    bootstrap.Modal.getOrCreateInstance(document.getElementById('ssv-upload-modal')).show();
  }

  async function executeManualUpload() {
    const supa = getSupa();
    if (!supa) return;
    const fileInp = document.getElementById('ssv-up-file');
    const file = fileInp?.files && fileInp.files[0];
    if (!file) {
      await UIConfirmKit.alert({ title: 'Keine Datei gewählt', message: 'Bitte wähle zuerst eine PDF-Rangliste aus.', type: 'warning' });
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      await UIConfirmKit.alert({ title: 'Datei zu gross', message: 'Das PDF darf maximal 15 MB gross sein.', type: 'warning' });
      return;
    }
    const year = parseInt(document.getElementById('ssv-up-year')?.value || '', 10);
    if (!year || year < 2000 || year > 2100) {
      await UIConfirmKit.alert({ title: 'Ungültiges Jahr', message: 'Bitte gib ein gültiges Saisonjahr ein.', type: 'warning' });
      return;
    }

    await UIButtonKit.withLoading('#ssv-btn-do-upload', async () => {
      try {
        const ab = await file.arrayBuffer();
        const b64 = arrayBufferToBase64(ab);
        const { data: sess } = await supa.auth.getSession();
        const token = sess?.session?.access_token;
        if (!token) throw new Error('Keine aktive Sitzung gefunden.');

        const baseUrl = (supa.supabaseUrl || window.SUPABASE_URL || '').replace(/\/+$/, '');
        const res = await fetch(`${baseUrl}/functions/v1/sync-ssv-rankings`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${token}`,
            'apikey': supa.supabaseKey || window.SUPABASE_ANON_KEY || ''
          },
          body: JSON.stringify({
            manual_upload: {
              pdf_base64: b64,
              filename: file.name,
              wettbewerb: document.getElementById('ssv-up-comp')?.value || 'smm',
              kategorie: document.getElementById('ssv-up-kat')?.value || null,
              saison_jahr: year,
              dokument_titel: document.getElementById('ssv-up-title')?.value || '',
              quelle_uebersichts_url: document.getElementById('ssv-up-url')?.value || ''
            }
          })
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok || json.success === false) {
          throw new Error(json.error || `HTTP ${res.status}`);
        }

        bootstrap.Modal.getInstance(document.getElementById('ssv-upload-modal'))?.hide();
        if (json.duplicate) {
          await UIConfirmKit.alert({
            title: 'Bereits vorhanden (Duplikat)',
            message: `Dieses identische PDF (gleicher SHA-256) ist bereits als <strong>${esc(json.dokument_titel)} (v${esc(json.revision_no)})</strong> gespeichert.`,
            type: 'info'
          });
        } else if (typeof showToast === 'function') {
          showToast('SSV-Rangliste hochgeladen und ausgewertet – bitte jetzt prüfen.', 'success');
        }

        const wrap = document.getElementById('resultate-wrap');
        if (window._resultateViewMode === 'ssv' && wrap) await renderPanel(wrap);
        else await refreshBadge();
        if (typeof window.refreshAllPortalPendenzenBadges === 'function') window.refreshAllPortalPendenzenBadges();
        if (json.document_id) await openReviewModal(json.document_id);
      } catch (err) {
        await UIConfirmKit.alert({ title: 'Upload fehlgeschlagen', message: esc(err.message || String(err)), type: 'danger' });
      }
    });
  }

  async function downloadPdf(storagePath, filename) {
    if (!storagePath) return;
    const supa = getSupa();
    if (!supa) return;
    try {
      const { data, error } = await supa.storage.from('jm-ranglisten').download(storagePath);
      if (error || !data) throw error || new Error('PDF konnte nicht geladen werden.');
      const url = URL.createObjectURL(data);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename || 'rangliste.pdf';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      await UIConfirmKit.alert({ title: 'Download fehlgeschlagen', message: esc(err.message || String(err)), type: 'danger' });
    }
  }

  async function copyShareUrl(url) {
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      if (typeof showToast === 'function') showToast('Kurzlink in Zwischenablage kopiert.', 'success');
    } catch (_) {
      await UIConfirmKit.alert({ title: 'Öffentlicher PDF-Kurzlink', message: `<code>${esc(url)}</code>`, type: 'info' });
    }
  }

  async function openReviewModal(docId) {
    ensureModals();
    const supa = getSupa();
    if (!supa || !docId) return;

    const bodyEl = document.getElementById('ssv-review-modal-body');
    const footerEl = document.getElementById('ssv-review-modal-footer');
    bodyEl.innerHTML = `<div class="text-center py-4 text-muted"><div class="spinner-border spinner-border-sm text-primary me-2"></div>Lade Dokument &amp; Einträge…</div>`;
    footerEl.innerHTML = `<button type="button" class="btn btn-outline-secondary btn-sm" data-bs-dismiss="modal">Schliessen</button>`;
    bootstrap.Modal.getOrCreateInstance(document.getElementById('ssv-ranking-review-modal')).show();

    try {
      const { data: doc, error } = await supa
        .from('official_ranking_documents')
        .select('*, entries:official_ranking_entries(*)')
        .eq('id', docId)
        .single();
      if (error || !doc) throw error || new Error('Dokument nicht gefunden.');

      _state.currentDoc = doc;
      _state.currentEntries = Array.isArray(doc.entries) ? JSON.parse(JSON.stringify(doc.entries)) : [];
      _state.currentEntries.sort((a, b) => String(a.mannschaft || '').localeCompare(String(b.mannschaft || ''), 'de', { numeric: true }));
      renderReviewContent();
    } catch (err) {
      bodyEl.innerHTML = `<div class="alert alert-danger mb-0">${esc(err.message || String(err))}</div>`;
    }
  }

  function renderReviewContent() {
    const doc = _state.currentDoc;
    if (!doc) return;
    const bodyEl = document.getElementById('ssv-review-modal-body');
    const footerEl = document.getElementById('ssv-review-modal-footer');
    const isEditable = canManage() && (doc.status === 'draft' || doc.status === 'needs_review');
    const st = STATUS_META[doc.status] || { label: doc.status, cls: 'bg-light text-dark border' };
    const overviewUrl = safeExternalUrl(doc.quelle_uebersichts_url);
    const shareUrl = doc.share_code ? `https://rangliste.sportschuetzen-muhen.ch/d/${doc.share_code}` : '';
    const checks = Array.isArray(doc.plausibility_checks) ? doc.plausibility_checks : [];

    const checksHtml = checks.length > 0
      ? `<div class="alert alert-warning-subtle border border-warning-subtle small rounded-3 mb-3">
           <strong><i class="fas fa-clipboard-check me-1"></i>Plausibilitäts- &amp; Abgleichs-Hinweise:</strong>
           <ul class="mb-0 mt-1">${checks.map((c) => `<li><span class="badge ${c.severity === 'error' ? 'bg-danger' : c.severity === 'warning' ? 'bg-warning text-dark' : 'bg-info text-dark'} me-1">${esc(c.severity)}</span>${esc(c.message)}</li>`).join('')}</ul>
         </div>`
      : '';

    const entriesRowsHtml = _state.currentEntries.length > 0
      ? _state.currentEntries.map((e, idx) => {
          const cc = e.internal_crosscheck || {};
          const ccHtml = cc.status === 'matched'
            ? `<span class="badge bg-success-subtle text-success border border-success-subtle">✓ ${fmtPoints(cc.internal_sum)}</span>`
            : cc.status === 'mismatch'
              ? `<span class="badge bg-danger-subtle text-danger border border-danger-subtle">⚠ ${fmtPoints(cc.official_round_points)} vs. ${fmtPoints(cc.internal_sum)}</span>`
              : `<span class="text-muted small">–</span>`;

          const dis = isEditable ? '' : 'disabled';
          return `
            <tr data-ssv-entry-idx="${idx}">
              <td><input type="text" class="form-control form-control-sm" data-field="mannschaft" value="${esc(e.mannschaft || '')}" ${dis} style="min-width:95px;"></td>
              <td><input type="text" class="form-control form-control-sm" data-field="liga_gruppe" value="${esc(e.liga_gruppe || '')}" ${dis} style="min-width:140px;"></td>
              <td style="width:72px;"><input type="number" class="form-control form-control-sm text-end" data-field="rang" value="${esc(e.rang ?? '')}" ${dis}></td>
              <td class="text-center" style="width:52px;"><input type="checkbox" class="form-check-input" data-field="ist_geteilter_rang" ${e.ist_geteilter_rang ? 'checked' : ''} ${dis} title="Geteilter Rang (ex aequo)"></td>
              <td style="width:88px;"><input type="number" class="form-control form-control-sm text-end" data-field="runden_punkte" value="${esc(e.runden_punkte ?? '')}" ${dis}></td>
              <td style="width:92px;"><input type="number" class="form-control form-control-sm text-end" data-field="punkte" value="${esc(e.punkte ?? '')}" ${dis}></td>
              <td style="width:68px;"><input type="number" class="form-control form-control-sm text-end" data-field="match_punkte" value="${esc(e.match_punkte ?? '')}" ${dis}></td>
              <td style="width:68px;"><input type="number" class="form-control form-control-sm text-end" data-field="innenzehen" value="${esc(e.innenzehen ?? '')}" ${dis} placeholder="–"></td>
              <td style="width:56px;"><input type="text" class="form-control form-control-sm text-center" data-field="qualifikation_flag" value="${esc(e.qualifikation_flag || '')}" ${dis} placeholder="F/R"></td>
              <td class="text-nowrap">${ccHtml}</td>
              ${isEditable ? `<td class="text-end"><button type="button" class="btn btn-sm btn-outline-danger py-0 px-1" data-ssv-action="remove-entry-row" data-idx="${idx}" title="Zeile entfernen"><i class="fas fa-trash"></i></button></td>` : ''}
            </tr>
            ${(e.rohtext_zeile || e.gegner || (Array.isArray(e.extra_meta?.group_table) && e.extra_meta.group_table.length > 0)) ? `
              <tr class="table-light">
                <td colspan="${isEditable ? 11 : 10}" class="py-1 px-2 small text-muted">
                  ${e.seiten_referenz ? `<span class="badge bg-white text-muted border me-1">S. ${esc(e.seiten_referenz)}</span>` : ''}
                  ${e.gegner ? `<span class="me-2">Gegner: <strong>${esc(e.gegner)}</strong> (${esc(e.runden_punkte ?? '–')} : ${esc(e.gegner_punkte ?? '–')})</span>` : ''}
                  ${e.rohtext_zeile ? `<code>${esc(e.rohtext_zeile)}</code>` : ''}
                </td>
              </tr>
            ` : ''}
          `;
        }).join('')
      : `<tr><td colspan="${isEditable ? 11 : 10}" class="text-center text-muted py-3">Keine Muhen-Zeilen extrahiert. Bei Bedarf kannst du unten manuell eine Teamzeile hinzufügen.</td></tr>`;

    // Aufklappbare SMM-Gruppentabellen
    const groupTablesHtml = _state.currentEntries
      .filter((e) => Array.isArray(e.extra_meta?.group_table) && e.extra_meta.group_table.length > 0)
      .map((e) => `
        <details class="mt-2 border rounded-3 bg-white">
          <summary class="px-3 py-2 small fw-semibold" style="cursor:pointer;">
            8er-Tabelle ${esc(e.liga_gruppe || e.mannschaft)} anzeigen
          </summary>
          <div class="table-responsive px-2 pb-2">
            <table class="table table-sm mb-0 small">
              <thead class="table-light"><tr><th>Rang</th><th>Mannschaft</th><th class="text-end">MP</th><th class="text-end">Gesamt</th></tr></thead>
              <tbody>
                ${e.extra_meta.group_table.map((g) => `
                  <tr class="${g.is_muhen ? 'table-warning fw-bold' : ''}">
                    <td>${esc(g.rang)}.</td>
                    <td>${esc(g.team)}</td>
                    <td class="text-end">${esc(g.match_punkte)}</td>
                    <td class="text-end">${fmtPoints(g.gesamt_punkte)}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </details>
      `).join('');

    const topInd = Array.isArray(doc.extra_meta?.top_individuals) ? doc.extra_meta.top_individuals : [];
    const topIndHtml = topInd.length > 0
      ? `<details class="mt-2 border rounded-3 bg-white">
           <summary class="px-3 py-2 small fw-semibold" style="cursor:pointer;">Muhen in den besten Einzelresultaten (${topInd.length})</summary>
           <ul class="small mb-0 py-2 pe-3">${topInd.map((t) => `<li>S. ${esc(t.page)}: <code>${esc(t.line)}</code></li>`).join('')}</ul>
         </details>`
      : '';

    const mentions = Array.isArray(doc.extra_meta?.muhen_mentions) ? doc.extra_meta.muhen_mentions : [];
    const mentionsHtml = mentions.length > 0
      ? `<details class="mt-2 border rounded-3 bg-white" open>
           <summary class="px-3 py-2 small fw-semibold" style="cursor:pointer;">Gefundene Muhen-Erwähnungen im Sonder-PDF (${mentions.length})</summary>
           <ul class="small mb-0 py-2 pe-3">${mentions.map((m) => `<li>S. ${esc(m.page)}: <code>${esc(m.line)}</code></li>`).join('')}</ul>
         </details>`
      : '';

    bodyEl.innerHTML = `
      <div class="d-flex justify-content-between align-items-start flex-wrap gap-2 mb-3">
        <div>
          <h6 class="fw-bold mb-1">${esc(doc.dokument_titel)} <span class="badge ${st.cls} ms-1">${esc(st.label)}</span> <span class="badge bg-light text-muted border ms-1">v${esc(doc.revision_no)}</span></h6>
          <div class="small text-muted">
            ${esc(doc.wettbewerb.toUpperCase())}-G50 · ${esc(KAT_LABELS[doc.kategorie] || doc.kategorie)} · Saison ${esc(doc.saison_jahr)}
            ${doc.stand ? ` · Stand: ${esc(doc.stand)}` : ''}
            · SHA-256: <code>${esc(String(doc.source_sha256 || '').slice(0, 16))}…</code>
          </div>
          ${shareUrl ? `<div class="small mt-1">Archiv-Kurzlink: <a href="${esc(shareUrl)}" target="_blank" rel="noopener noreferrer">${esc(shareUrl)}</a> <button type="button" class="btn btn-link btn-sm py-0 px-1" data-ssv-action="copy-share" data-share-url="${esc(shareUrl)}"><i class="fas fa-copy"></i></button></div>` : ''}
          ${overviewUrl ? `<div class="small mt-0.5">Offizielle Quelle: <a href="${esc(overviewUrl)}" target="_blank" rel="noopener noreferrer">${esc(overviewUrl)}</a></div>` : ''}
        </div>
        <button type="button" class="btn btn-sm btn-outline-primary" data-ssv-action="download-pdf" data-storage-path="${esc(doc.storage_path)}" data-filename="${esc(doc.sanitized_filename)}">
          <i class="fas fa-file-pdf me-1"></i>Original-PDF öffnen
        </button>
      </div>
      ${checksHtml}
      <div class="table-responsive rounded-3 border">
        <table class="table table-sm align-middle mb-0">
          <thead class="table-light small text-muted">
            <tr>
              <th>Mannschaft</th><th>Liga / Gruppe</th><th class="text-end">Rang</th><th class="text-center">Get.</th>
              <th class="text-end">Runde Pkt</th><th class="text-end">Gesamt</th><th class="text-end">MP</th><th class="text-end">IZ</th>
              <th class="text-center">Flag</th><th>Intern</th>${isEditable ? '<th></th>' : ''}
            </tr>
          </thead>
          <tbody>${entriesRowsHtml}</tbody>
        </table>
      </div>
      ${isEditable ? `
        <div class="mt-2 d-flex justify-content-between align-items-center flex-wrap gap-2">
          <button type="button" class="btn btn-sm btn-outline-secondary" data-ssv-action="add-entry-row">
            <i class="fas fa-plus me-1"></i>Teamzeile hinzufügen
          </button>
          <input type="text" id="ssv-review-note" class="form-control form-control-sm" style="max-width:340px;" placeholder="Prüfnotiz (optional)" value="${esc(doc.review_note || '')}">
        </div>
      ` : (doc.review_note ? `<div class="small text-muted mt-2"><strong>Notiz:</strong> ${esc(doc.review_note)}</div>` : '')}
      ${groupTablesHtml}
      ${topIndHtml}
      ${mentionsHtml}
    `;

    footerEl.innerHTML = `
      <div>
        ${isEditable ? `<button type="button" id="ssv-btn-reject" class="btn btn-sm btn-outline-danger" data-ssv-action="reject-doc"><i class="fas fa-times me-1"></i>Ablehnen</button>` : ''}
      </div>
      <div class="d-flex gap-2">
        <button type="button" class="btn btn-outline-secondary btn-sm" data-bs-dismiss="modal">Schliessen</button>
        ${isEditable ? `
          <button type="button" id="ssv-btn-save-draft" class="btn btn-sm btn-outline-primary" data-ssv-action="save-draft"><i class="fas fa-save me-1"></i>Entwurf speichern</button>
          <button type="button" id="ssv-btn-approve" class="btn btn-sm btn-success fw-bold" data-ssv-action="approve-doc"><i class="fas fa-check me-1"></i>Freigeben &amp; veröffentlichen</button>
        ` : ''}
      </div>
    `;
  }

  function readEntriesFromDom() {
    const out = [];
    document.querySelectorAll('#ssv-review-modal-body tr[data-ssv-entry-idx]').forEach((tr) => {
      const idx = Number(tr.dataset.ssvEntryIdx);
      const base = _state.currentEntries[idx] || {};
      const getVal = (f) => tr.querySelector(`[data-field="${f}"]`)?.value ?? '';
      const getChk = (f) => Boolean(tr.querySelector(`[data-field="${f}"]`)?.checked);
      const numOrNull = (v) => (v === '' || v === null || v === undefined ? null : Number(v));

      out.push({
        verein: base.verein || (_state.currentDoc?.wettbewerb === 'sgm' ? 'Muhen Sportschützen' : 'Sportschützen Muhen'),
        mannschaft: String(getVal('mannschaft') || '').trim(),
        verband: base.verband || (_state.currentDoc?.wettbewerb === 'sgm' ? 'AGSV' : null),
        liga_gruppe: String(getVal('liga_gruppe') || '').trim() || null,
        rang: numOrNull(getVal('rang')),
        ist_geteilter_rang: getChk('ist_geteilter_rang'),
        wertungstyp: base.wertungstyp || 'kumuliert_gesamt',
        runden_punkte: numOrNull(getVal('runden_punkte')),
        punkte: numOrNull(getVal('punkte')),
        match_punkte: numOrNull(getVal('match_punkte')),
        innenzehen: numOrNull(getVal('innenzehen')),
        qualifikation_flag: String(getVal('qualifikation_flag') || '').trim() || null,
        auszeichnung_flag: base.auszeichnung_flag || null,
        gegner: base.gegner || null,
        gegner_punkte: base.gegner_punkte ?? null,
        seiten_referenz: base.seiten_referenz ?? null,
        rohtext_zeile: base.rohtext_zeile || null,
        extra_meta: base.extra_meta || {}
      });
    });
    return out;
  }

  function addEmptyEntryRow() {
    _state.currentEntries = readEntriesFromDom();
    _state.currentEntries.push({
      verein: _state.currentDoc?.wettbewerb === 'sgm' ? 'Muhen Sportschützen' : 'Sportschützen Muhen',
      mannschaft: 'Muhen 1',
      verband: _state.currentDoc?.wettbewerb === 'sgm' ? 'AGSV' : null,
      liga_gruppe: '',
      rang: null,
      ist_geteilter_rang: false,
      wertungstyp: 'kumuliert_gesamt',
      runden_punkte: null,
      punkte: null,
      match_punkte: null,
      innenzehen: null,
      qualifikation_flag: '',
      extra_meta: {}
    });
    renderReviewContent();
  }

  function removeEntryRow(idx) {
    _state.currentEntries = readEntriesFromDom().filter((_, i) => i !== idx);
    renderReviewContent();
  }

  async function saveDraftChanges() {
    const doc = _state.currentDoc;
    if (!doc) return;
    const entries = readEntriesFromDom();
    const note = document.getElementById('ssv-review-note')?.value || null;
    await UIButtonKit.withLoading('#ssv-btn-save-draft', async () => {
      const supa = getSupa();
      const { error } = await supa.rpc('update_official_ranking_draft', {
        p_document_id: doc.id,
        p_entries: entries,
        p_meta_patch: {},
        p_review_note: note
      });
      if (error) {
        await UIConfirmKit.alert({ title: 'Speichern fehlgeschlagen', message: esc(error.message || String(error)), type: 'danger' });
        return;
      }
      if (typeof showToast === 'function') showToast('Entwurf gespeichert und Cross-Check aktualisiert.', 'success');
      await openReviewModal(doc.id);
      const wrap = document.getElementById('resultate-wrap');
      if (window._resultateViewMode === 'ssv' && wrap) await renderPanel(wrap);
    });
  }

  async function approveCurrentDoc() {
    const doc = _state.currentDoc;
    if (!doc) return;
    const entries = readEntriesFromDom();
    const note = document.getElementById('ssv-review-note')?.value || null;

    const ok = await UIConfirmKit.confirm({
      title: 'Offizielle SSV-Rangliste freigeben',
      message: `Möchtest du <strong>${esc(doc.dokument_titel)} (v${esc(doc.revision_no)})</strong> jetzt freigeben? Eine eventuell früher veröffentlichte Version dieser Runde wird automatisch archiviert (ersetzt), und es wird ein permanenter Kurzlink erzeugt.`,
      type: 'primary',
      confirmText: 'Freigeben & veröffentlichen'
    });
    if (!ok) return;

    await UIButtonKit.withLoading('#ssv-btn-approve', async () => {
      const supa = getSupa();
      const { data, error } = await supa.rpc('approve_official_ranking_document', {
        p_document_id: doc.id,
        p_entries_override: entries,
        p_review_note: note
      });
      if (error) {
        await UIConfirmKit.alert({ title: 'Freigabe fehlgeschlagen', message: esc(error.message || String(error)), type: 'danger' });
        return;
      }
      if (typeof showToast === 'function') showToast('Offizielle Rangliste freigegeben!', 'success');
      if (data?.share_url) {
        await openReviewModal(doc.id);
      } else {
        bootstrap.Modal.getInstance(document.getElementById('ssv-ranking-review-modal'))?.hide();
      }
      const wrap = document.getElementById('resultate-wrap');
      if (window._resultateViewMode === 'ssv' && wrap) await renderPanel(wrap);
      else await refreshBadge();
      if (typeof window.refreshAllPortalPendenzenBadges === 'function') window.refreshAllPortalPendenzenBadges();
    });
  }

  async function rejectCurrentDoc() {
    const doc = _state.currentDoc;
    if (!doc) return;
    const ok = await UIConfirmKit.confirm({
      title: 'SSV-Rangliste ablehnen',
      message: `Möchtest du <strong>${esc(doc.dokument_titel)} (v${esc(doc.revision_no)})</strong> ablehnen? Das PDF bleibt für das Audit gespeichert.`,
      type: 'danger',
      confirmText: 'Ablehnen',
      cancelText: 'Abbrechen'
    });
    if (!ok) return;

    await UIButtonKit.withLoading('#ssv-btn-reject', async () => {
      const supa = getSupa();
      const { error } = await supa.rpc('reject_official_ranking_document', {
        p_document_id: doc.id,
        p_reason: null
      });
      if (error) {
        await UIConfirmKit.alert({ title: 'Ablehnen fehlgeschlagen', message: esc(error.message || String(error)), type: 'danger' });
        return;
      }
      if (typeof showToast === 'function') showToast('Dokument abgelehnt.', 'info');
      bootstrap.Modal.getInstance(document.getElementById('ssv-ranking-review-modal'))?.hide();
      const wrap = document.getElementById('resultate-wrap');
      if (window._resultateViewMode === 'ssv' && wrap) await renderPanel(wrap);
      else await refreshBadge();
      if (typeof window.refreshAllPortalPendenzenBadges === 'function') window.refreshAllPortalPendenzenBadges();
    });
  }

  window.OfficialRankingsUI = {
    renderPanel,
    refreshBadge,
    openSyncModal,
    openUploadModal,
    openReviewModal
  };
})();
