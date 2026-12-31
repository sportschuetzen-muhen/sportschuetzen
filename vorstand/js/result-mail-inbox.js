// ==============================================================================
// vorstand/js/result-mail-inbox.js
// Resultate-Mail-Inbox (Migration B — Option A: strikte Pruef-Inbox)
//
// Funktionen:
//   - Listet automatisch eingelesene Resultate-Mails aus public.result_mail_inbox
//     (inkl. relationaler Mail-Metadaten, Sicherheitsflags & Status-Filter).
//   - Manueller Trigger "Mails jetzt pruefen" (Edge Function process-result-mails).
//   - Originaldatei-Download ausschliesslich als Blob aus privatem Storage-Bucket
//     'result-mail-inbox' (keine oeffentlichen URLs).
//   - Pruef- & Freigabe-Modal mit frischen Versionsnummern (B-05), SMM-UND-RBAC-
//     Pruefung, Saisonjahr-Override-Bestaetigung und idempotency_token in
//     sessionStorage fuer sicheres Replay nach HTTP-Abbruch (B1, T28).
//
// Richtlinien: Du-Form, UIConfirmKit, UIButtonKit, UIFormatKit, UIModalKit,
//             data-rm-action Event-Delegation, konsequentes escapeHtml(),
//             kein new Date().getFullYear().
// ==============================================================================

(function () {
  'use strict';

  const COMP_LABELS = {
    smm: 'Mannschaft (SMM)',
    sgm: 'Gruppe (SGM)',
    grenzland: 'Grenzland-Cup',
    jm_verein: 'JM Vereinswettschiessen',
    jm_verband: 'JM Verbandsschiessen',
    jm_kantonal: 'JM Kantonalstich',
    unknown: 'Unklassifiziert'
  };

  const STATUS_META = {
    pending: { label: 'Zur Prüfung', cls: 'bg-primary-subtle text-primary border border-primary-subtle' },
    needs_review: { label: 'Prüfung nötig', cls: 'bg-warning-subtle text-warning-emphasis border border-warning-subtle' },
    approved_imported: { label: 'Verbucht', cls: 'bg-success-subtle text-success border border-success-subtle' },
    rejected: { label: 'Abgelehnt', cls: 'bg-secondary-subtle text-secondary border border-secondary-subtle' },
    duplicate: { label: 'Duplikat', cls: 'bg-info-subtle text-info-emphasis border border-info-subtle' },
    invalid_attachment: { label: 'Blockiert (Sicherheit)', cls: 'bg-danger-subtle text-danger border border-danger-subtle' },
    storage_error: { label: 'Upload-Fehler', cls: 'bg-danger-subtle text-danger border border-danger-subtle' }
  };

  let _state = {
    context: 'all', // 'all' | 'resultate' | 'jahresmeisterschaft'
    filter: 'open', // 'open' | 'archive' | 'security'
    items: [],
    statusInfo: null,
    activeSeasonInfo: null,
    currentReviewItem: null,
    currentReviewMeta: null,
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
    if (isNaN(d.getTime())) return esc(iso);
    return d.toLocaleString('de-CH', { dateStyle: 'short', timeStyle: 'short' });
  }

  function isAdmin() {
    if (typeof window.hasRole === 'function' && window.hasRole('admin')) return true;
    if (window.Perms && typeof window.Perms.has === 'function' && window.Perms.has('*')) return true;
    if (window.currentUserRole === 'admin') return true;
    if (Array.isArray(window.userRoles) && window.userRoles.includes('admin')) return true;
    return false;
  }

  function hasPerm(perm) {
    if (isAdmin()) return true;
    if (window.Perms && typeof window.Perms.has === 'function') return window.Perms.has(perm);
    return false;
  }

  function canManageType(compType) {
    if (isAdmin()) return true;
    if (compType === 'smm') {
      return hasPerm('resultate.manage') && hasPerm('jahresmeisterschaft.manage');
    }
    if (compType === 'sgm' || compType === 'grenzland') {
      return hasPerm('resultate.manage');
    }
    if (compType === 'jm_verein' || compType === 'jm_verband' || compType === 'jm_kantonal') {
      return hasPerm('jahresmeisterschaft.manage');
    }
    return hasPerm('resultate.manage') || hasPerm('jahresmeisterschaft.manage');
  }

  function canTriggerScan() {
    return isAdmin() || hasPerm('resultate.manage') || hasPerm('jahresmeisterschaft.manage');
  }

  function getActiveYearForType(compType, info) {
    const s = info || _state.activeSeasonInfo || {};
    if (compType === 'smm') {
      return s?.contests?.mannschaft?.active_year ?? s?.jm_active_year ?? null;
    }
    if (compType === 'sgm') {
      return s?.contests?.gruppe?.active_year ?? null;
    }
    if (compType === 'grenzland') {
      return s?.contests?.grenzland?.active_year ?? null;
    }
    if (compType === 'jm_verein' || compType === 'jm_verband' || compType === 'jm_kantonal') {
      return s?.jm_active_year ?? null;
    }
    if (typeof window.jmResolveActiveSeasonYear === 'function') {
      return window.jmResolveActiveSeasonYear();
    }
    return s?.default_active_year ?? null;
  }

  function tokenKey(inboxId) {
    return `rm_approve_token_${inboxId}`;
  }

  function getOrCreateIdempotencyToken(inboxId) {
    try {
      const k = tokenKey(inboxId);
      let tok = sessionStorage.getItem(k);
      if (!tok) {
        tok = (window.crypto && crypto.randomUUID)
          ? crypto.randomUUID()
          : `${Date.now()}-${Math.random().toString(16).slice(2)}-${Math.random().toString(16).slice(2)}`;
        sessionStorage.setItem(k, tok);
      }
      return tok;
    } catch (_) {
      return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
    }
  }

  function clearIdempotencyToken(inboxId) {
    try {
      sessionStorage.removeItem(tokenKey(inboxId));
    } catch (_) { /* ignore */ }
  }

  function ensureModals() {
    if (!document.getElementById('rm-inbox-modal')) {
      const div = document.createElement('div');
      div.innerHTML = `
        <div class="modal fade" id="rm-inbox-modal" tabindex="-1" aria-labelledby="rmInboxModalLabel" aria-hidden="true">
          <div class="modal-dialog modal-xl modal-dialog-scrollable">
            <div class="modal-content border-0 rounded-4 shadow">
              <div class="modal-header bg-primary text-white border-0 py-3 rounded-top-4">
                <h5 class="modal-title fw-bold" id="rmInboxModalLabel">
                  <i class="fas fa-envelope-open-text me-2"></i>Resultate-Mail-Inbox (Prüf-Inbox)
                </h5>
                <button type="button" class="btn-close btn-close-white" data-bs-dismiss="modal" aria-label="Schliessen"></button>
              </div>
              <div class="modal-body p-3 p-md-4">
                <div class="d-flex justify-content-between align-items-center flex-wrap gap-2 mb-3">
                  <div class="btn-group btn-group-sm" role="group" aria-label="Filter">
                    <button type="button" class="btn btn-outline-primary active" data-rm-action="filter" data-rm-filter="open">
                      Offen zur Prüfung
                    </button>
                    <button type="button" class="btn btn-outline-primary" data-rm-action="filter" data-rm-filter="archive">
                      Verbucht / Abgelehnt
                    </button>
                    <button type="button" class="btn btn-outline-primary" data-rm-action="filter" data-rm-filter="security">
                      Blockiert / Duplikate
                    </button>
                  </div>
                  <div class="d-flex align-items-center gap-2 flex-wrap">
                    <span id="rm-inbox-status-text" class="small text-muted"></span>
                    <button type="button" id="rm-btn-scan-now" class="btn btn-sm btn-primary fw-semibold" data-rm-action="scan-now">
                      <i class="fas fa-sync-alt me-1"></i>Mails jetzt prüfen
                    </button>
                  </div>
                </div>
                <div class="alert alert-info py-2 px-3 small rounded-3 mb-3">
                  <i class="fas fa-shield-alt me-1"></i>
                  Automatisch empfangene Resultate werden <strong>niemals automatisch verbucht</strong>.
                  Du prüfst jeden Anhang zuerst und gibst ihn bewusst frei.
                  <div class="mt-1">
                    <strong>Tipp für den Mail-Betreff:</strong> Damit Resultate-Mails an <code>info@sportschuetzen-muhen.ch</code> automatisch erkannt werden, sollte der Betreff ein passendes Stichwort enthalten (z. B. <em>Mannschaft / SMM</em>, <em>Gruppe / SGM</em>, <em>Grenzland</em>, <em>Vereinswettschiessen</em>, <em>Verbandsschiessen</em>, <em>Kantonalstich</em> oder bei Anhängen <em>Standblatt / Rangliste / Resultate</em>). Erlaubte Formate: <code>.xlsx</code>, <code>.xlsm</code>, <code>.csv</code>, <code>.pdf</code> (max. 10 MB, kein <code>.xls</code>).
                  </div>
                </div>
                <div id="rm-inbox-list-container"></div>
              </div>
              <div class="modal-footer border-0 bg-light rounded-bottom-4">
                <button type="button" class="btn btn-outline-secondary btn-sm" data-bs-dismiss="modal">Schliessen</button>
              </div>
            </div>
          </div>
        </div>

        <div class="modal fade" id="rm-review-modal" tabindex="-1" aria-labelledby="rmReviewModalLabel" aria-hidden="true">
          <div class="modal-dialog modal-xl modal-dialog-scrollable">
            <div class="modal-content border-0 rounded-4 shadow">
              <div class="modal-header bg-dark text-white border-0 py-3 rounded-top-4">
                <h5 class="modal-title fw-bold" id="rmReviewModalLabel">
                  <i class="fas fa-clipboard-check me-2"></i>Resultate-Anhang prüfen &amp; freigeben
                </h5>
                <button type="button" class="btn-close btn-close-white" data-bs-dismiss="modal" aria-label="Schliessen"></button>
              </div>
              <div class="modal-body p-3 p-md-4" id="rm-review-modal-body"></div>
              <div class="modal-footer border-0 bg-light rounded-bottom-4 d-flex justify-content-between flex-wrap gap-2" id="rm-review-modal-footer"></div>
            </div>
          </div>
        </div>
      `;
      document.body.appendChild(div);
    }

    if (!_state.delegationBound) {
      _state.delegationBound = true;
      document.addEventListener('click', (e) => {
        const el = e.target.closest('[data-rm-action]');
        if (!el) return;
        const action = el.dataset.rmAction;
        if (action === 'filter') {
          _state.filter = el.dataset.rmFilter || 'open';
          document.querySelectorAll('#rm-inbox-modal [data-rm-action="filter"]').forEach((btn) => {
            btn.classList.toggle('active', btn.dataset.rmFilter === _state.filter);
          });
          renderInboxList();
        } else if (action === 'scan-now') {
          triggerManualScan();
        } else if (action === 'open-review') {
          openReviewModal(el.dataset.inboxId || '');
        } else if (action === 'download') {
          downloadAttachment(el.dataset.storagePath || '', el.dataset.filename || 'download');
        } else if (action === 'reject') {
          rejectActiveItem();
        } else if (action === 'reclassify') {
          reclassifyActiveItem();
        } else if (action === 'approve') {
          approveActiveItem();
        }
      });
    }
  }

  async function refreshBadge() {
    const supa = getSupa();
    if (!supa) return 0;
    try {
      const { data, error } = await supa.rpc('get_result_mail_inbox_status');
      if (error) return 0;
      _state.statusInfo = data || null;
      const count = parseInt(data?.open_count, 10) || 0;
      ['resultate-mail-inbox-badge', 'jm-mail-inbox-badge'].forEach((id) => {
        const el = document.getElementById(id);
        if (!el) return;
        if (count > 0) {
          el.textContent = String(count);
          el.title = count === 1 ? '1 offene Resultate-Mail' : `${count} offene Resultate-Mails`;
          el.classList.remove('d-none');
        } else {
          el.classList.add('d-none');
          el.removeAttribute('title');
        }
      });
      return count;
    } catch (_) {
      return 0;
    }
  }

  function updateStatusBanner() {
    const statusEl = document.getElementById('rm-inbox-status-text');
    const scanBtn = document.getElementById('rm-btn-scan-now');
    if (scanBtn) {
      scanBtn.classList.toggle('d-none', !canTriggerScan());
    }
    if (!statusEl) return;
    const st = _state.statusInfo;
    if (!st) {
      statusEl.textContent = '';
      return;
    }
    const lastRun = st.last_run;
    const lastTxt = lastRun?.started_at ? `Letzter Lauf: ${fmtDateTime(lastRun.started_at)} (${lastRun.status})` : 'Noch kein Scan-Lauf';
    const cronTxt = st.cron_active ? `Auto-Scan aktiv (${st.cron_schedule})` : 'Auto-Scan pausiert';
    statusEl.textContent = `${cronTxt} • ${lastTxt}`;
  }

  async function loadInboxItems() {
    const supa = getSupa();
    const container = document.getElementById('rm-inbox-list-container');
    if (!supa || !container) return;

    container.innerHTML = `<div class="text-center py-4 text-muted"><div class="spinner-border spinner-border-sm text-primary me-2"></div>Lade Resultate-Mail-Inbox…</div>`;

    try {
      const [statusRes, seasonRes, itemsRes] = await Promise.all([
        supa.rpc('get_result_mail_inbox_status'),
        supa.rpc('get_active_season_info'),
        supa
          .from('result_mail_inbox')
          .select('*, message:result_mail_messages(id, mail_from, mail_from_address, mail_subject, mail_date, body_excerpt, auth_verification, notification_status)')
          .order('created_at', { ascending: false })
          .limit(200)
      ]);

      if (itemsRes.error) throw itemsRes.error;
      _state.statusInfo = statusRes.error ? null : statusRes.data;
      _state.activeSeasonInfo = seasonRes.error ? null : seasonRes.data;
      _state.items = Array.isArray(itemsRes.data) ? itemsRes.data : [];
      updateStatusBanner();
      renderInboxList();
      refreshBadge();
    } catch (err) {
      container.innerHTML = `<div class="alert alert-danger mb-0"><i class="fas fa-exclamation-triangle me-2"></i>Du konntest die Resultate-Mail-Inbox nicht laden: ${esc(err.message || String(err))}</div>`;
    }
  }

  function renderInboxList() {
    const container = document.getElementById('rm-inbox-list-container');
    if (!container) return;

    let filtered = _state.items;
    if (_state.filter === 'open') {
      filtered = filtered.filter((it) => it.status === 'pending' || it.status === 'needs_review');
    } else if (_state.filter === 'archive') {
      filtered = filtered.filter((it) => it.status === 'approved_imported' || it.status === 'rejected');
    } else {
      filtered = filtered.filter((it) => it.status === 'invalid_attachment' || it.status === 'duplicate' || it.status === 'storage_error');
    }

    if (filtered.length === 0) {
      container.innerHTML = `<div class="text-center text-muted py-5"><i class="fas fa-inbox fa-2x mb-2 opacity-50"></i><div>In dieser Ansicht sind aktuell keine Einträge vorhanden.</div></div>`;
      return;
    }

    const rowsHtml = filtered.map((it) => {
      const comp = it.resolved_competition_type || it.detected_competition_type || 'unknown';
      const yr = it.resolved_season_year || it.detected_season_year || '–';
      const stMeta = STATUS_META[it.status] || { label: it.status, cls: 'bg-light text-dark border' };
      const msg = it.message || {};
      const entryCount = Array.isArray(it.parsed_payload?.entries) ? it.parsed_payload.entries.length : 0;
      const vbaBadge = it.security_flags?.has_vba_project
        ? '<span class="badge bg-warning-subtle text-warning-emphasis border ms-1" title="Enthält VBA-Projekt (Makros wurden nicht ausgeführt)">Makro</span>'
        : '';
      const dlBtn = it.storage_path
        ? `<button type="button" class="btn btn-sm btn-outline-secondary" data-rm-action="download" data-storage-path="${esc(it.storage_path)}" data-filename="${esc(it.sanitized_filename)}" title="Originaldatei herunterladen"><i class="fas fa-download"></i></button>`
        : '';
      const openBtnLabel = (it.status === 'pending' || it.status === 'needs_review') ? 'Prüfen' : 'Details';

      return `
        <tr>
          <td>
            <div class="fw-semibold text-dark">${esc(it.sanitized_filename)}${vbaBadge}</div>
            <div class="small text-muted">${esc(msg.mail_subject || '–')}</div>
            <div class="small text-muted">${esc(msg.mail_from || '–')} • ${esc(fmtDateTime(msg.mail_date || it.created_at))}</div>
          </td>
          <td>
            <span class="badge bg-light text-dark border">${esc(COMP_LABELS[comp] || comp)}</span>
            <div class="small text-muted mt-1">Saison ${esc(yr)}${it.detected_round ? ` • Runde ${esc(it.detected_round)}` : ''}</div>
          </td>
          <td class="text-center">${entryCount > 0 ? `<span class="fw-semibold">${entryCount}</span>` : '<span class="text-muted">–</span>'}</td>
          <td><span class="badge ${stMeta.cls}">${esc(stMeta.label)}</span></td>
          <td class="text-end text-nowrap">
            ${dlBtn}
            <button type="button" class="btn btn-sm btn-primary ms-1" data-rm-action="open-review" data-inbox-id="${esc(it.id)}">${openBtnLabel}</button>
          </td>
        </tr>
      `;
    }).join('');

    container.innerHTML = `
      <div class="table-responsive rounded-3 border">
        <table class="table table-sm table-hover align-middle mb-0 exclude-responsive">
          <thead class="table-light small text-muted">
            <tr>
              <th>Anhang / E-Mail</th>
              <th>Wettbewerb</th>
              <th class="text-center">Schützen</th>
              <th>Status</th>
              <th class="text-end">Aktionen</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </div>
    `;
  }

  async function openModal(context = 'all') {
    ensureModals();
    _state.context = context || 'all';
    const modalEl = document.getElementById('rm-inbox-modal');
    bootstrap.Modal.getOrCreateInstance(modalEl).show();
    await loadInboxItems();
  }

  async function triggerManualScan() {
    if (!canTriggerScan()) {
      await UIConfirmKit.alert({
        title: 'Keine Berechtigung',
        message: 'Du benötigst mindestens resultate.manage oder jahresmeisterschaft.manage, um das Postfach zu prüfen.',
        type: 'danger'
      });
      return;
    }

    const supa = getSupa();
    if (!supa) return;

    await UIButtonKit.withLoading('#rm-btn-scan-now', async () => {
      try {
        const { data: sessionRes } = await supa.auth.getSession();
        const token = sessionRes?.session?.access_token;
        if (!token) throw new Error('Keine aktive Sitzung gefunden. Bitte melde dich neu an.');

        const baseUrl = (supa.supabaseUrl || window.SUPABASE_URL || '').replace(/\/+$/, '');
        const res = await fetch(`${baseUrl}/functions/v1/process-result-mails`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${token}`,
            'apikey': supa.supabaseKey || window.SUPABASE_ANON_KEY || ''
          },
          body: JSON.stringify({ trigger: 'manual_ui' })
        });
        const json = await res.json().catch(() => ({}));

        if (res.status === 409) {
          await UIConfirmKit.alert({
            title: 'Scan läuft bereits',
            message: 'Es läuft gerade schon eine Prüfung des Postfachs. Bitte warte einen Moment und versuche es erneut.',
            type: 'warning'
          });
          return;
        }
        if (!res.ok || json.success === false) {
          throw new Error(json.error || `HTTP ${res.status}`);
        }

        const c = json.counters || {};
        if (typeof showToast === 'function') {
          showToast(
            `Postfach geprüft: ${c.new_inbox_items || 0} neu, ${c.duplicate_items || 0} Duplikat(e), ${c.rejected_attachments || 0} blockiert.`,
            'success'
          );
        }
        await loadInboxItems();
        if (typeof window.refreshAllPortalPendenzenBadges === 'function') window.refreshAllPortalPendenzenBadges();
      } catch (err) {
        await UIConfirmKit.alert({
          title: 'Fehler beim Mail-Scan',
          message: esc(err.message || String(err)),
          type: 'danger'
        });
      }
    });
  }

  async function downloadAttachment(storagePath, filename) {
    if (!storagePath) return;
    const supa = getSupa();
    if (!supa) return;
    try {
      const { data, error } = await supa.storage.from('result-mail-inbox').download(storagePath);
      if (error || !data) throw error || new Error('Datei konnte nicht geladen werden.');
      const url = URL.createObjectURL(data);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename || 'resultate-anhang';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      await UIConfirmKit.alert({
        title: 'Download fehlgeschlagen',
        message: esc(err.message || String(err)),
        type: 'danger'
      });
    }
  }

  async function loadFreshVersions(compType, seasonYear) {
    const supa = getSupa();
    const res = {
      results_version: null,
      setup_version: null,
      jm_version: null,
      contest_status: null,
      jm_season_year: null,
      jm_is_archived: false
    };
    const yr = Number(seasonYear);
    if (!supa || !yr) return res;

    const mapContest = compType === 'smm' ? 'mannschaft' : compType === 'sgm' ? 'gruppe' : compType === 'grenzland' ? 'grenzland' : null;
    const reqs = [];
    if (mapContest) {
      reqs.push(
        supa.from('contest_seasons').select('status, results_version, setup_version').eq('contest_type', mapContest).eq('year', yr).maybeSingle()
          .then((r) => {
            if (r.data) {
              res.contest_status = r.data.status;
              res.results_version = r.data.results_version;
              res.setup_version = r.data.setup_version;
            }
          })
      );
    }
    if (compType === 'smm' || compType.startsWith('jm_')) {
      reqs.push(
        supa.from('jm_seasons').select('season_year, jm_version, is_archived').eq('jahr', 'current').maybeSingle()
          .then((r) => {
            if (r.data) {
              res.jm_version = r.data.jm_version;
              res.jm_season_year = r.data.season_year;
              res.jm_is_archived = Boolean(r.data.is_archived);
            }
          })
      );
    }
    await Promise.all(reqs);
    return res;
  }

  async function openReviewModal(inboxId) {
    ensureModals();
    const supa = getSupa();
    if (!supa || !inboxId) return;

    const bodyEl = document.getElementById('rm-review-modal-body');
    const footerEl = document.getElementById('rm-review-modal-footer');
    bodyEl.innerHTML = `<div class="text-center py-4 text-muted"><div class="spinner-border spinner-border-sm text-primary me-2"></div>Lade Details &amp; aktuelle Versionen…</div>`;
    footerEl.innerHTML = `<button type="button" class="btn btn-outline-secondary btn-sm" data-bs-dismiss="modal">Schliessen</button>`;
    bootstrap.Modal.getOrCreateInstance(document.getElementById('rm-review-modal')).show();

    try {
      const [itemRes, seasonRes] = await Promise.all([
        supa
          .from('result_mail_inbox')
          .select('*, message:result_mail_messages(id, mail_from, mail_from_address, mail_subject, mail_date, body_excerpt, auth_verification, notification_status)')
          .eq('id', inboxId)
          .single(),
        supa.rpc('get_active_season_info')
      ]);
      if (itemRes.error || !itemRes.data) throw itemRes.error || new Error('Eintrag nicht gefunden.');

      const item = itemRes.data;
      _state.activeSeasonInfo = seasonRes.data || _state.activeSeasonInfo;
      const comp = item.resolved_competition_type || item.detected_competition_type || 'unknown';
      const activeYr = getActiveYearForType(comp, _state.activeSeasonInfo);
      const yr = item.resolved_season_year || item.detected_season_year || activeYr;
      const versions = await loadFreshVersions(comp, yr);

      _state.currentReviewItem = item;
      _state.currentReviewMeta = { comp, yr, activeYr, versions };
      renderReviewModalContent(item, comp, yr, activeYr, versions);
    } catch (err) {
      bodyEl.innerHTML = `<div class="alert alert-danger mb-0">${esc(err.message || String(err))}</div>`;
    }
  }

  function renderReviewModalContent(item, comp, yr, activeYr, versions) {
    const bodyEl = document.getElementById('rm-review-modal-body');
    const footerEl = document.getElementById('rm-review-modal-footer');
    const msg = item.message || {};
    const auth = msg.auth_verification || {};
    const entries = Array.isArray(item.parsed_payload?.entries) ? item.parsed_payload.entries : [];
    const warnings = Array.isArray(item.parsed_payload?.warnings) ? item.parsed_payload.warnings : [];
    const valErrors = Array.isArray(item.validation_errors) ? item.validation_errors : [];
    const isEditable = item.status === 'pending' || item.status === 'needs_review';
    const userCanManage = canManageType(comp);
    const stMeta = STATUS_META[item.status] || { label: item.status, cls: 'bg-light text-dark border' };

    const authHint = (auth.spf || auth.dkim || auth.dmarc)
      ? `<span class="small text-muted ms-2">SPF: <strong>${esc(auth.spf || '–')}</strong> • DKIM: <strong>${esc(auth.dkim || '–')}</strong> • DMARC: <strong>${esc(auth.dmarc || '–')}</strong></span>`
      : '';

    const smmWarning = (comp === 'smm' && !userCanManage && isEditable)
      ? `<div class="alert alert-warning small rounded-3"><i class="fas fa-lock me-1"></i>Für <strong>Mannschaft (SMM)</strong> benötigst du <strong>sowohl</strong> <code>resultate.manage</code> <strong>als auch</strong> <code>jahresmeisterschaft.manage</code> (oder Admin-Rechte).</div>`
      : '';

    const warnHtml = [...warnings.map((w) => String(w)), ...valErrors.map((e) => e?.message || e?.code || JSON.stringify(e))]
      .map((w) => `<li>${esc(w)}</li>`)
      .join('');

    const yearMismatchBanner = (yr && activeYr && Number(yr) !== Number(activeYr))
      ? `<div class="alert alert-warning small rounded-3"><i class="fas fa-calendar-times me-1"></i>Achtung: Das Jahr <strong>${esc(yr)}</strong> weicht von der aktiven Saison <strong>${esc(activeYr)}</strong> ab. Bei der Freigabe wirst du ausdrücklich um Bestätigung gebeten.</div>`
      : '';

    const compOptions = Object.entries(COMP_LABELS)
      .map(([k, lbl]) => `<option value="${k}" ${k === comp ? 'selected' : ''}>${esc(lbl)}</option>`)
      .join('');

    const entriesRows = entries.length > 0
      ? entries.map((e) => {
          const ptsText = e.points !== undefined
            ? String(e.points)
            : Object.entries(e.rounds || {}).map(([r, v]) => {
                if (v.points !== undefined) return `R${r}: ${v.points}${v.team ? ` (${v.team})` : ''}`;
                return `R${r}: ${v.p1 ?? '–'}${v.p2 !== undefined ? `+${v.p2 ?? '–'}` : ''}${v.team ? ` (${v.team})` : ''}`;
              }).join(', ');
          const mCls = e.person_number ? 'text-success' : 'text-danger';
          return `
            <tr>
              <td><span class="fw-semibold">${esc(e.name || e.raw_name || '–')}</span></td>
              <td class="small ${mCls}">${e.person_number ? `ID ${esc(e.person_number)} (${esc(e.match_status || 'ok')})` : `Nicht zugeordnet (${esc(e.match_status || 'unmatched')})`}</td>
              <td class="small">${esc(ptsText || '–')}</td>
            </tr>
          `;
        }).join('')
      : `<tr><td colspan="3" class="text-muted text-center py-3">Keine automatisch geparsten Zeilen vorhanden. Bitte Originaldatei prüfen oder im Fachmodul manuell importieren.</td></tr>`;

    bodyEl.innerHTML = `
      <div class="d-flex justify-content-between align-items-start flex-wrap gap-2 mb-3">
        <div>
          <h6 class="fw-bold mb-1">${esc(item.sanitized_filename)} <span class="badge ${stMeta.cls} ms-1">${esc(stMeta.label)}</span></h6>
          <div class="small text-muted">Absender: ${esc(msg.mail_from || '–')}${authHint}</div>
          <div class="small text-muted">Betreff: ${esc(msg.mail_subject || '–')} • Eingang: ${esc(fmtDateTime(msg.mail_date || item.created_at))}</div>
        </div>
        ${item.storage_path ? `<button type="button" class="btn btn-sm btn-outline-primary" data-rm-action="download" data-storage-path="${esc(item.storage_path)}" data-filename="${esc(item.sanitized_filename)}"><i class="fas fa-download me-1"></i>Originaldatei herunterladen</button>` : ''}
      </div>
      ${smmWarning}
      ${yearMismatchBanner}
      ${warnHtml ? `<div class="alert alert-danger-subtle border border-danger-subtle small rounded-3"><strong>Hinweise / Prüfprotokoll:</strong><ul class="mb-0 mt-1">${warnHtml}</ul></div>` : ''}
      <div class="row g-3 mb-3">
        <div class="col-md-5">
          <label class="form-label small fw-semibold mb-1">Wettbewerb</label>
          <select id="rm-review-comp" class="form-select form-select-sm" ${isEditable && userCanManage ? '' : 'disabled'}>${compOptions}</select>
        </div>
        <div class="col-md-3">
          <label class="form-label small fw-semibold mb-1">Saisonjahr</label>
          <input type="number" id="rm-review-year" class="form-control form-control-sm" min="2000" max="2100" value="${esc(yr || '')}" ${isEditable && userCanManage ? '' : 'disabled'}>
        </div>
        <div class="col-md-4">
          <label class="form-label small fw-semibold mb-1">Notiz (optional)</label>
          <input type="text" id="rm-review-note" class="form-control form-control-sm" value="${esc(item.review_note || '')}" placeholder="z. B. Nachgeprüft" ${isEditable && userCanManage ? '' : 'disabled'}>
        </div>
      </div>
      ${isEditable && userCanManage ? `
        <div class="mb-3 d-flex justify-content-end gap-2">
          <button type="button" id="rm-btn-reclassify" class="btn btn-sm btn-outline-secondary" data-rm-action="reclassify">
            <i class="fas fa-tags me-1"></i>Zuordnung aktualisieren
          </button>
        </div>
      ` : ''}
      <div class="small text-muted mb-2">
        Aktuelle DB-Versionen:
        Resultate: <strong>${esc(versions.results_version ?? '–')}</strong> •
        Setup: <strong>${esc(versions.setup_version ?? '–')}</strong> •
        JM: <strong>${esc(versions.jm_version ?? '–')}</strong>
      </div>
      <div class="table-responsive rounded-3 border">
        <table class="table table-sm table-hover align-middle mb-0 exclude-responsive">
          <thead class="table-light small text-muted">
            <tr><th>Schütze</th><th>Abgleich</th><th>Resultate</th></tr>
          </thead>
          <tbody>${entriesRows}</tbody>
        </table>
      </div>
      ${item.imported_result_meta ? `<div class="alert alert-success small mt-3 mb-0"><strong>Bereits verbucht:</strong> ${esc(JSON.stringify(item.imported_result_meta))}</div>` : ''}
    `;

    const canApproveNow = isEditable && userCanManage && comp !== 'unknown' && entries.some((e) => Boolean(e.person_number));
    footerEl.innerHTML = `
      <div>
        ${isEditable && userCanManage ? `<button type="button" id="rm-btn-reject" class="btn btn-sm btn-outline-danger" data-rm-action="reject"><i class="fas fa-times me-1"></i>Ablehnen</button>` : ''}
      </div>
      <div class="d-flex gap-2">
        <button type="button" class="btn btn-outline-secondary btn-sm" data-bs-dismiss="modal">Schliessen</button>
        ${canApproveNow ? `<button type="button" id="rm-btn-approve" class="btn btn-sm btn-success fw-bold" data-rm-action="approve"><i class="fas fa-check me-1"></i>Freigeben &amp; atomar verbuchen</button>` : ''}
      </div>
    `;
  }

  async function reclassifyActiveItem() {
    const item = _state.currentReviewItem;
    if (!item) return;
    const comp = document.getElementById('rm-review-comp')?.value || 'unknown';
    const year = parseInt(document.getElementById('rm-review-year')?.value || '', 10);
    const note = document.getElementById('rm-review-note')?.value || '';
    if (!year || year < 2000 || year > 2100) {
      await UIConfirmKit.alert({ title: 'Ungültiges Jahr', message: 'Bitte gib ein gültiges Saisonjahr (2000–2100) ein.', type: 'warning' });
      return;
    }

    await UIButtonKit.withLoading('#rm-btn-reclassify', async () => {
      const supa = getSupa();
      const { error } = await supa.rpc('reclassify_result_mail_inbox', {
        p_inbox_id: item.id,
        p_competition_type: comp,
        p_season_year: year,
        p_note: note || null
      });
      if (error) {
        await UIConfirmKit.alert({ title: 'Fehler', message: esc(error.message || String(error)), type: 'danger' });
        return;
      }
      if (typeof showToast === 'function') showToast('Zuordnung gespeichert.', 'success');
      await openReviewModal(item.id);
      await loadInboxItems();
      if (typeof window.refreshAllPortalPendenzenBadges === 'function') window.refreshAllPortalPendenzenBadges();
    });
  }

  async function rejectActiveItem() {
    const item = _state.currentReviewItem;
    if (!item) return;
    const res = await UIConfirmKit.prompt({
      title: 'Anhang ablehnen',
      message: `Möchtest du <strong>${esc(item.sanitized_filename)}</strong> wirklich ablehnen? Es werden keine Resultate verändert.`,
      confirmText: 'Ablehnen',
      cancelText: 'Abbrechen',
      fields: [{ name: 'reason', label: 'Begründung (mindestens 3 Zeichen) *', required: true }],
      validate: (vals) => (String(vals.reason || '').trim().length < 3 ? 'Bitte gib mindestens 3 Zeichen als Begründung an.' : null)
    });
    if (!res) return;

    await UIButtonKit.withLoading('#rm-btn-reject', async () => {
      const supa = getSupa();
      const { error } = await supa.rpc('reject_result_mail_inbox', {
        p_inbox_id: item.id,
        p_reason: String(res.reason).trim()
      });
      if (error) {
        await UIConfirmKit.alert({ title: 'Ablehnen fehlgeschlagen', message: esc(error.message || String(error)), type: 'danger' });
        return;
      }
      if (typeof showToast === 'function') showToast('Anhang wurde abgelehnt.', 'info');
      bootstrap.Modal.getInstance(document.getElementById('rm-review-modal'))?.hide();
      await loadInboxItems();
      if (typeof window.refreshAllPortalPendenzenBadges === 'function') window.refreshAllPortalPendenzenBadges();
    });
  }

  async function approveActiveItem() {
    const item = _state.currentReviewItem;
    if (!item) return;
    const comp = document.getElementById('rm-review-comp')?.value || '';
    const year = parseInt(document.getElementById('rm-review-year')?.value || '', 10);
    const note = document.getElementById('rm-review-note')?.value || '';
    const supa = getSupa();

    if (!comp || comp === 'unknown' || !year) {
      await UIConfirmKit.alert({ title: 'Angaben unvollständig', message: 'Bitte wähle einen konkreten Wettbewerb und ein gültiges Saisonjahr aus.', type: 'warning' });
      return;
    }

    const rawEntries = Array.isArray(item.parsed_payload?.entries) ? item.parsed_payload.entries : [];
    const validEntries = rawEntries.filter((e) => Boolean(e.person_number));
    if (validEntries.length === 0) {
      await UIConfirmKit.alert({ title: 'Keine zugeordneten Schützen', message: 'Kein Schütze konnte eindeutig zugeordnet werden.', type: 'warning' });
      return;
    }

    // Saisonjahr-Override bewusst bestaetigen lassen
    const activeYr = getActiveYearForType(comp, _state.activeSeasonInfo);
    const needsOverride =
      (item.detected_season_year !== null && Number(year) !== Number(item.detected_season_year)) ||
      (activeYr !== null && Number(year) !== Number(activeYr));
    if (needsOverride) {
      const okYr = await UIConfirmKit.confirm({
        title: 'Abweichendes Saisonjahr bestätigen',
        message: `Du buchst auf Saison <strong>${esc(year)}</strong> (erkannt: ${esc(item.detected_season_year ?? '–')}, aktiv: ${esc(activeYr ?? '–')}). Möchtest du wirklich fortfahren?`,
        type: 'warning',
        confirmText: 'Ja, Jahr bestätigen'
      });
      if (!okYr) return;
    } else {
      const ok = await UIConfirmKit.confirm({
        title: 'Resultate atomar verbuchen',
        message: `Möchtest du <strong>${validEntries.length}</strong> Schützen für <strong>${esc(COMP_LABELS[comp] || comp)} (${esc(year)})</strong> jetzt atomar verbuchen?`,
        type: 'primary',
        confirmText: 'Jetzt verbuchen'
      });
      if (!ok) return;
    }

    await UIButtonKit.withLoading('#rm-btn-approve', async () => {
      // Frische Versionsnummern unmittelbar vor der Freigabe laden (B-05)
      const fresh = await loadFreshVersions(comp, year);
      const token = getOrCreateIdempotencyToken(item.id);

      let rpcEntries;
      let rounds = null;
      if (comp === 'jm_verein' || comp === 'jm_verband' || comp === 'jm_kantonal') {
        rpcEntries = validEntries.map((e) => ({ person_number: String(e.person_number), points: e.points }));
      } else if (comp === 'smm') {
        const rndSet = new Set();
        rpcEntries = validEntries.map((e) => {
          Object.keys(e.rounds || {}).forEach((k) => rndSet.add(parseInt(k, 10)));
          return {
            person_number: String(e.person_number),
            name: e.name || '',
            rounds: e.rounds || {}
          };
        });
        rounds = Array.from(rndSet).filter((n) => n >= 1 && n <= 7).sort((a, b) => a - b);
      } else {
        rpcEntries = validEntries.map((e) => ({
          person_number: String(e.person_number),
          name: e.name || '',
          ...(comp === 'gruppe' || comp === 'sgm' ? { stellung: e.stellung || 'liegend' } : {}),
          rounds: e.rounds || {}
        }));
        rounds = [1, 2, 3];
      }

      try {
        const { data: res, error } = await supa.rpc('approve_result_mail_inbox', {
          p_inbox_id: item.id,
          p_idempotency_token: token,
          p_competition_type: comp,
          p_season_year: year,
          p_entries: rpcEntries,
          p_rounds: rounds,
          p_expected_results_version: (comp === 'smm' || comp === 'sgm' || comp === 'grenzland') ? fresh.results_version : null,
          p_expected_jm_version: (comp === 'smm' || comp.startsWith('jm_')) ? fresh.jm_version : null,
          p_sync_setups: false,
          p_expected_setup_version: null,
          p_allow_archived_window: false,
          p_confirm_year_override: needsOverride,
          p_review_note: note || null
        });

        if (error) {
          const msg = error.message || String(error);
          if (msg.includes('CONFLICT_STALE_DATA') || error.code === '40001') {
            await UIConfirmKit.alert({
              title: 'Daten zwischenzeitlich geändert',
              message: `Die Zieltabellen wurden in der Zwischenzeit aktualisiert. Bitte öffne den Eintrag erneut, damit die aktuellen Versionen geladen werden.<br><br><small class="text-muted">${esc(msg)}</small>`,
              type: 'warning'
            });
            return;
          }
          throw error;
        }

        clearIdempotencyToken(item.id);
        if (typeof showToast === 'function') {
          showToast(
            res?.idempotent_replay
              ? 'Diese Freigabe war bereits verbucht (kein Doppel-Import).'
              : 'Resultate wurden atomar verbucht.',
            'success'
          );
        }

        // Caches invalidieren und aktive Ansicht neu laden
        const jmSel = document.getElementById('jm-history-select');
        if (jmSel) delete jmSel.dataset.loadedYear;
        if (typeof window.loadResultateData === 'function' && document.getElementById('resultate-app')) {
          window.loadResultateData(true);
        }
        if (typeof window.loadJahresmeisterschaftData === 'function' && document.getElementById('view-jahresmeisterschaft')?.classList.contains('active')) {
          window.loadJahresmeisterschaftData(true, true);
        }

        bootstrap.Modal.getInstance(document.getElementById('rm-review-modal'))?.hide();
        await loadInboxItems();
        if (typeof window.refreshAllPortalPendenzenBadges === 'function') window.refreshAllPortalPendenzenBadges();
      } catch (err) {
        // Bei Netzwerkabbruch zuerst den tatsaechlichen DB-Status pruefen (B1, T28)
        const { data: checkRow } = await supa
          .from('result_mail_inbox')
          .select('status, imported_result_meta')
          .eq('id', item.id)
          .maybeSingle();
        if (checkRow && checkRow.status === 'approved_imported') {
          clearIdempotencyToken(item.id);
          await UIConfirmKit.alert({
            title: 'Bereits erfolgreich verbucht',
            message: 'Die Verbindung wurde unterbrochen, aber deine Freigabe wurde in der Datenbank bereits vollständig verbucht (kein Doppel-Import).',
            type: 'info'
          });
          bootstrap.Modal.getInstance(document.getElementById('rm-review-modal'))?.hide();
          await loadInboxItems();
          if (typeof window.refreshAllPortalPendenzenBadges === 'function') window.refreshAllPortalPendenzenBadges();
          return;
        }
        await UIConfirmKit.alert({
          title: 'Freigabe fehlgeschlagen',
          message: `${esc(err.message || String(err))}<br><br><small class="text-muted">Dein Idempotenz-Token bleibt für einen sicheren erneuten Versuch erhalten.</small>`,
          type: 'danger'
        });
      }
    });
  }

  window.ResultMailInbox = {
    openModal,
    refreshBadge,
    triggerManualScan,
    openReviewModal
  };
})();
