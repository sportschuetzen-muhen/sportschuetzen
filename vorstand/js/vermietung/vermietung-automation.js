// === SUB-MODUL: VERMIETUNG - AUTOMATION (INFOMANIAK IMAP & CRON) ===
// Steuerung des automatischen Bank-Mail-Eingangs, pg_cron Zeitplan & Ingest-Audit

window._bankAutomationStatus = null;
window._bankIngestLogs = [];
window._bankIngestLoadError = null;

/**
 * Lädt Status, Cron-Job und Ingest-Logs aus Supabase
 */
async function loadBankAutomationData() {
  const supa = (typeof window.getSupabaseClient === 'function') ? window.getSupabaseClient() : window.supabaseClient;
  if (!supa) {
    window._bankIngestLoadError = 'Supabase Client ist nicht verfügbar.';
    return;
  }

  window._bankIngestLoadError = null;

  try {
    // 1. Status via RPC abrufen
    const { data: statusData, error: statusErr } = await supa.rpc('get_bank_automation_status');
    if (!statusErr && statusData) {
      window._bankAutomationStatus = statusData;
    }

    // 2. Ingest-Logs abrufen
    const { data: logsData, error: logsErr } = await supa
      .from('bank_mail_ingest_logs')
      .select('*')
      .order('processed_at', { ascending: false })
      .limit(30);

    if (logsErr) {
      window._bankIngestLogs = [];
      window._bankIngestLoadError = logsErr.message || 'Verlauf konnte nicht geladen werden.';
    } else if (logsData) {
      window._bankIngestLogs = logsData;
    }
  } catch (err) {
    console.error("Fehler beim Laden der Bank-Automation-Daten:", err);
    window._bankIngestLoadError = err.message || 'Verlauf konnte nicht geladen werden.';
  }
}

/**
 * Gemeinsames View-Model für Desktop-Tabelle und Mobile-Cards
 */
function formatBankLogEntry(l) {
  let badge = '';
  let isError = false;
  if (l.result === 'success') {
    badge = '<span class="badge bg-success">✅ Verbucht</span>';
  } else if (l.result === 'already_paid') {
    badge = '<span class="badge bg-info text-dark">ℹ️ Bereits bezahlt</span>';
  } else if (l.result === 'underpaid') {
    badge = '<span class="badge bg-warning text-dark">⚠️ Zu wenig</span>';
    isError = true;
  } else if (l.result === 'unknown_contract') {
    badge = '<span class="badge bg-danger">❓ Vertrag fehlt</span>';
    isError = true;
  } else if (l.result === 'cancelled') {
    badge = '<span class="badge bg-secondary">Storniert</span>';
  } else {
    badge = `<span class="badge bg-danger">❌ ${escapeHtml(l.result || 'Fehler')}</span>`;
    isError = true;
  }

  const pDate = l.processed_at
    ? new Date(l.processed_at).toLocaleString('de-CH', { dateStyle: 'short', timeStyle: 'short' })
    : '–';

  const hasAmount = l.amount_chf !== null && l.amount_chf !== undefined && l.amount_chf !== '';
  const amt = hasAmount
    ? (window.UIFormatKit && typeof window.UIFormatKit.formatCurrency === 'function'
      ? window.UIFormatKit.formatCurrency(l.amount_chf)
      : `CHF ${Number(l.amount_chf).toFixed(2)}`)
    : '–';

  return {
    pDate,
    contractNr: l.contract_nr || '–',
    amt,
    badge,
    isError,
    subject: String(l.mail_subject || ''),
    message: String(l.error_message || l.raw_excerpt || '')
  };
}

/**
 * Rendert Betreff und Hinweise vollständig lesbar ohne Hover-Tooltip-Abhängigkeit
 */
function renderBankLogLongTextHtml(text, isError = false, maxLen = 160) {
  const clean = String(text || '').trim();
  if (!clean) return '<span class="text-muted">–</span>';
  const escText = escapeHtml(clean);
  if (clean.length <= maxLen) {
    return `<div class="vm-bank-log-text">${escText}</div>`;
  }
  const preview = escapeHtml(clean.slice(0, maxLen).trim()) + '…';
  return `
    <details class="vm-log-details"${isError ? ' open' : ''}>
      <summary class="small">${preview}</summary>
      <div class="mt-1 vm-bank-log-text small">${escText}</div>
    </details>
  `;
}

/**
 * Rendert Desktop-Tabelle (>= 992px) und Mobile-Cards (<= 991px) synchron aus derselben Datenbasis
 */
function renderBankIngestLogsViews(logs, loadError = null) {
  const tbody = document.getElementById('bank-ingest-tbody');
  const mobileContainer = document.getElementById('bank-ingest-mobile-cards');

  if (loadError) {
    const errMsg = escapeHtml(loadError);
    if (tbody) {
      tbody.innerHTML = `
        <tr>
          <td colspan="6" class="text-center py-4 text-danger">
            <i class="fas fa-exclamation-triangle fa-2x mb-2 d-block" aria-hidden="true"></i>
            <div class="fw-bold mb-1">Verlauf konnte nicht geladen werden</div>
            <div class="small vm-bank-log-text">${errMsg}</div>
          </td>
        </tr>
      `;
    }
    if (mobileContainer) {
      mobileContainer.innerHTML = `
        <div class="alert alert-danger mb-0 py-3" role="alert">
          <div class="fw-bold mb-1"><i class="fas fa-exclamation-triangle me-2" aria-hidden="true"></i>Verlauf konnte nicht geladen werden</div>
          <div class="small vm-bank-log-text">${errMsg}</div>
        </div>
      `;
    }
    return;
  }

  if (!logs || logs.length === 0) {
    if (tbody) {
      tbody.innerHTML = `
        <tr>
          <td colspan="6" class="text-center py-4 text-muted">
            <i class="fas fa-inbox fa-2x mb-2 d-block opacity-25" aria-hidden="true"></i>
            Bisher sind noch keine Bank-Mails im Postfach eingetroffen oder verarbeitet worden.
          </td>
        </tr>
      `;
    }
    if (mobileContainer) {
      mobileContainer.innerHTML = `
        <div class="text-center py-4 text-muted border rounded bg-white">
          <i class="fas fa-inbox fa-2x mb-2 d-block opacity-25" aria-hidden="true"></i>
          Bisher sind noch keine Bank-Mails im Postfach eingetroffen oder verarbeitet worden.
        </div>
      `;
    }
    return;
  }

  const entries = logs.map(formatBankLogEntry);

  if (tbody) {
    tbody.innerHTML = entries.map(e => `
      <tr>
        <td class="small text-muted text-nowrap">${escapeHtml(e.pDate)}</td>
        <td class="text-nowrap"><span class="fw-bold text-dark">${escapeHtml(e.contractNr)}</span></td>
        <td class="fw-bold text-nowrap">${escapeHtml(e.amt)}</td>
        <td class="text-nowrap">${e.badge}</td>
        <td class="small" style="min-width: 180px;">${renderBankLogLongTextHtml(e.subject, e.isError, 160)}</td>
        <td class="small text-muted" style="min-width: 200px;">${renderBankLogLongTextHtml(e.message, e.isError, 160)}</td>
      </tr>
    `).join('');
  }

  if (mobileContainer) {
    mobileContainer.innerHTML = entries.map(e => `
      <article class="card vm-bank-log-card shadow-sm p-3" role="listitem"${e.isError ? ' style="border-left: 4px solid #dc3545 !important;"' : ''}>
        <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-2">
          <span class="small text-muted fw-semibold">${escapeHtml(e.pDate)}</span>
          <div>${e.badge}</div>
        </div>
        <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-2">
          <span class="fw-bold text-dark">${escapeHtml(e.contractNr)}</span>
          <span class="fw-bold text-dark text-nowrap">${escapeHtml(e.amt)}</span>
        </div>
        <div class="small mb-2">
          <div class="text-muted fw-semibold mb-1">E-Mail Betreff</div>
          ${renderBankLogLongTextHtml(e.subject, e.isError, 160)}
        </div>
        <div class="small pt-2 border-top">
          <div class="text-muted fw-semibold mb-1">Rückmeldung / Hinweis</div>
          <div class="${e.isError ? 'text-danger' : 'text-muted'}">${renderBankLogLongTextHtml(e.message, e.isError, 160)}</div>
        </div>
      </article>
    `).join('');
  }
}

/**
 * Rendert das Tab-Panel für die Bank-Automation
 */
async function renderBankAutomationTab() {
  const container = document.getElementById('tab-bank-automation');
  if (!container) return;

  container.innerHTML = `
    <div class="text-center py-5">
      <div class="spinner-border text-primary mb-2" role="status"></div>
      <div class="text-muted small">Lade Bank-Automation &amp; Postfach-Status...</div>
    </div>
  `;

  await loadBankAutomationData();

  const status = window._bankAutomationStatus || {
    active: true,
    schedule: '0 2,3,4,13 * * *',
    job_exists: true,
    last_status_code: 200,
    total_processed: 0,
    success_count: 0,
    error_count: 0
  };

  const canWrite = typeof hasWriteAccess === 'function' ? hasWriteAccess('vermietung') : true;
  const isActive = status.active === true;
  const currentSchedule = status.schedule || '0 2,3,4,13 * * *';

  const scheduleLabels = {
    '0 2,3,4,13 * * *': 'Nacht & Mittag (03:00, 04:00, 05:00 & 14:00 MEZ – Standard)',
    '*/15 * * * *': 'Alle 15 Minuten (Häufig)',
    '*/30 * * * *': 'Alle 30 Minuten',
    '0 * * * *': 'Jede Stunde',
    '5 */2 * * *': 'Alle 2 Stunden',
    '0 */4 * * *': 'Alle 4 Stunden',
    '0 8 * * *': 'Einmal täglich (09:00 MEZ)'
  };

  const scheduleOptionsHtml = Object.entries(scheduleLabels).map(([cronVal, label]) => `
    <option value="${cronVal}" ${currentSchedule === cronVal ? 'selected' : ''}>${label}</option>
  `).join('');

  const lastRunText = status.last_run_at 
    ? new Date(status.last_run_at).toLocaleString('de-CH', { dateStyle: 'medium', timeStyle: 'short' })
    : 'Noch nicht ausgeführt';

  const statusBadge = isActive 
    ? `<span class="badge bg-success-subtle text-success border border-success-subtle px-2 py-1"><i class="fas fa-circle text-success me-1" style="font-size:0.6rem;"></i>Aktiv (Hintergrund-Scan)</span>`
    : `<span class="badge bg-secondary-subtle text-secondary border px-2 py-1"><i class="fas fa-pause text-secondary me-1" style="font-size:0.6rem;"></i>Pausiert</span>`;

  container.innerHTML = `
    <div class="row g-3 mb-4">
      <!-- KARTE 1: STEUERUNG CRONJOB -->
      <div class="col-12 col-xl-6">
        <div class="card border-0 shadow-sm h-100 p-3" style="border-left: 4px solid #0f3a5d !important;">
          <div class="d-flex flex-wrap justify-content-between align-items-start align-items-sm-center gap-2 mb-3">
            <div class="min-w-0">
              <h6 class="fw-bold text-dark mb-0">
                <i class="fas fa-robot text-primary me-2" aria-hidden="true"></i>Raiffeisen E-Banking Automation
              </h6>
              <small class="text-muted">Liest E-Mails von <code>noreply@ebanking.raiffeisen.ch</code></small>
            </div>
            <div>${statusBadge}</div>
          </div>

          <p class="small text-muted mb-3">
            Scannt das Vereins-Postfach vollautomatisch, parst Gutschriften anhand der Buchungsnummer (z.&nbsp;B. <code>V-2026-0050</code>),
            verbucht den Zahlungseingang (Stufe 1) und informiert den Mieter sowie das Wirtschaftsteam.
          </p>

          <div class="bg-light p-3 rounded-3 border mb-3">
            <div class="d-flex justify-content-between align-items-center gap-2 mb-2">
              <span class="small fw-bold text-dark">Automatischer Scan-Status:</span>
              <div class="form-check form-switch m-0">
                <input class="form-check-input" type="checkbox" role="switch" id="bank-cron-switch"
                  aria-label="Automatischen Hintergrund-Scan aktivieren oder pausieren"
                  ${isActive ? 'checked' : ''} 
                  ${!canWrite ? 'disabled' : ''} 
                  onchange="toggleBankCronActive(this.checked)" 
                  style="cursor:pointer; width: 2.4em; height: 1.2em;">
              </div>
            </div>

            <div class="mb-3">
              <label class="form-label small fw-bold text-muted mb-1" for="bank-cron-schedule-select">Scan-Intervall / Häufigkeit</label>
              <select class="form-select form-select-sm fw-bold" id="bank-cron-schedule-select" 
                ${!canWrite ? 'disabled' : ''} 
                onchange="saveBankCronSchedule(this.value)">
                ${scheduleOptionsHtml}
              </select>
            </div>

            <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 small text-muted pt-2 border-top">
              <span><i class="fas fa-history me-1" aria-hidden="true"></i>Letzte Prüfung: <b>${lastRunText}</b></span>
              <span>HTTP Status: <span class="badge ${status.last_status_code === 200 ? 'bg-success' : 'bg-warning text-dark'}">${status.last_status_code || 200}</span></span>
            </div>
          </div>

          <div class="d-flex flex-column flex-sm-row gap-2">
            ${canWrite ? `
              <button type="button" class="btn btn-sm btn-primary fw-bold flex-grow-1 py-2 write-protected" id="btn-bank-scan-now" onclick="triggerBankMailScanNow()">
                <i class="fas fa-sync-alt me-2" aria-hidden="true"></i>Jetzt Postfach scannen
              </button>
            ` : `
              <button type="button" class="btn btn-sm btn-secondary fw-bold flex-grow-1 py-2" disabled title="Nur mit Schreibrecht (vermietung.manage) verfügbar">
                <i class="fas fa-lock me-2" aria-hidden="true"></i>Jetzt scannen (Schreibgeschützt)
              </button>
            `}
            <a href="https://mail.infomaniak.com" target="_blank" rel="noopener noreferrer" class="btn btn-sm btn-outline-secondary py-2" title="Infomaniak Webmail im Browser öffnen">
              <i class="fas fa-external-link-alt me-1" aria-hidden="true"></i>Webmail öffnen
            </a>
          </div>
        </div>
      </div>

      <!-- KARTE 2: INFOMANIAK IMAP STATUS & VERBINDUNG -->
      <div class="col-12 col-xl-6">
        <div class="card border-0 shadow-sm h-100 p-3" style="border-left: 4px solid #0098ff !important;">
          <div class="d-flex flex-wrap justify-content-between align-items-start align-items-sm-center gap-2 mb-3">
            <div class="min-w-0">
              <h6 class="fw-bold text-dark mb-0">
                <i class="fas fa-envelope-open-text text-primary me-2" aria-hidden="true"></i>Infomaniak Postfach-Verbindung (IMAP)
              </h6>
              <small class="text-muted">info@sportschuetzen-muhen.ch (mail.infomaniak.com)</small>
            </div>
            <span class="badge bg-success-subtle text-success border border-success-subtle px-2 py-1">
              <i class="fas fa-check-circle me-1" aria-hidden="true"></i>IMAP TLS Aktiv
            </span>
          </div>

          <div class="row g-2 mb-3">
            <div class="col-4">
              <div class="border rounded-3 p-2 text-center bg-light">
                <div class="fw-bold text-dark fs-5">${status.total_processed || 0}</div>
                <div class="text-muted" style="font-size:0.75rem;">Verarbeitet</div>
              </div>
            </div>
            <div class="col-4">
              <div class="border rounded-3 p-2 text-center bg-light">
                <div class="fw-bold text-success fs-5">${status.success_count || 0}</div>
                <div class="text-muted" style="font-size:0.75rem;">Verbucht</div>
              </div>
            </div>
            <div class="col-4">
              <div class="border rounded-3 p-2 text-center bg-light">
                <div class="fw-bold text-danger fs-5">${status.error_count || 0}</div>
                <div class="text-muted" style="font-size:0.75rem;">Fehler/Prüfen</div>
              </div>
            </div>
          </div>

          <div class="alert alert-light border small mb-0 py-2">
            <div class="fw-bold text-dark mb-1"><i class="fas fa-folder-open text-warning me-1" aria-hidden="true"></i>Infomaniak-Ordner Workflow:</div>
            <ol class="ps-3 mb-0 text-muted" style="font-size:0.8rem;">
              <li>Scannt alle Mails in <code>Vermietungen/Raiffeisen</code> (sowie <code>INBOX</code>-Gutschriften von <code>noreply@ebanking.raiffeisen.ch</code>).</li>
              <li>Verbucht erkannte Zahlungen automatisch und verschiebt das Bank-Mail nach <code>Vermietungen/Raiffeisen/Verarbeitet</code> (bei Abweichungen nach <code>Vermietungen/Raiffeisen/Fehler</code> mit Admin-Rapport).</li>
              <li>Räumt erledigte Vermietungs-Info-Mails im Posteingang nach <strong>7 Tagen</strong> automatisch in die passenden Unterordner unter <code>Vermietungen/</code> auf (<code>Anfragen</code>, <code>Mietverträge</code>, <code>Zahlung erhalten</code>, <code>Stornierungen</code>, <code>Info Wirtschaftsteam</code>, <code>Mahnungen</code>); Warn- &amp; Alarm-Mails bleiben im Posteingang.</li>
            </ol>
          </div>
        </div>
      </div>
    </div>

    <!-- LOG-TABELLE & MOBILE-CARDS: VERARBEITETE BANK-MAILS -->
    <div class="card border-0 shadow-sm p-3">
      <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <h6 class="fw-bold text-dark mb-0">
          <i class="fas fa-receipt text-primary me-2" aria-hidden="true"></i>Verlauf der Bank-Mail Verbuchungen
        </h6>
        <button type="button" class="btn btn-sm btn-outline-secondary py-1" onclick="renderBankAutomationTab()">
          <i class="fas fa-redo me-1" aria-hidden="true"></i>Aktualisieren
        </button>
      </div>

      <!-- DESKTOP-TABELLE (ab 992px) -->
      <div class="table-responsive d-none d-lg-block" tabindex="0" role="region" aria-label="Verlauf der Bank-Mail Verbuchungen">
        <table class="table table-sm table-hover align-middle mb-0 exclude-responsive" id="bank-ingest-logs-table">
          <thead class="table-light">
            <tr>
              <th style="width: 125px;">Zeitpunkt</th>
              <th style="width: 130px;">Vertrag</th>
              <th style="width: 115px;">Betrag</th>
              <th style="width: 145px;">Ergebnis</th>
              <th>E-Mail Betreff</th>
              <th>Rückmeldung / Hinweis</th>
            </tr>
          </thead>
          <tbody id="bank-ingest-tbody"></tbody>
        </table>
      </div>

      <!-- MOBILE- & IPAD-HOCHFORMAT-CARDS (bis 991px) -->
      <div id="bank-ingest-mobile-cards" class="d-flex flex-column gap-2 d-lg-none" role="list" aria-label="Verlauf der Bank-Mail Verbuchungen"></div>
    </div>
  `;

  // Beide Ansichten synchron aus derselben Datenbasis (window._bankIngestLogs) befüllen
  renderBankIngestLogsViews(window._bankIngestLogs, window._bankIngestLoadError);
}

/**
 * Aktiviert / Deaktiviert den Hintergrund-Cron
 */
async function toggleBankCronActive(newActiveState) {
  const supa = (typeof window.getSupabaseClient === 'function') ? window.getSupabaseClient() : window.supabaseClient;
  if (!supa) return;

  const currentSchedule = window._bankAutomationStatus?.schedule || '5 */2 * * *';

  try {
    const { data, error } = await supa.rpc('set_bank_cron_config', {
      p_schedule: currentSchedule,
      p_active: Boolean(newActiveState)
    });

    if (error) throw error;

    if (window._bankAutomationStatus) {
      window._bankAutomationStatus.active = Boolean(newActiveState);
    }

    if (typeof showToast === 'function') {
      showToast(newActiveState ? 'Hintergrund-Scan aktiviert.' : 'Hintergrund-Scan pausiert.', 'success');
    }
    renderBankAutomationTab();
  } catch (err) {
    console.error("Fehler beim Umschalten des Cronjobs:", err);
    if (window.UIConfirmKit) {
      await UIConfirmKit.alert({ title: "Fehler beim Umschalten", message: "Fehler beim Speichern: " + (err.message || err), type: "danger" });
    } else {
      alert("Fehler beim Speichern: " + (err.message || err));
    }
    renderBankAutomationTab();
  }
}

/**
 * Speichert ein neues Scan-Intervall
 */
async function saveBankCronSchedule(newSchedule) {
  const supa = (typeof window.getSupabaseClient === 'function') ? window.getSupabaseClient() : window.supabaseClient;
  if (!supa) return;

  const isActive = window._bankAutomationStatus?.active !== false;

  try {
    const { data, error } = await supa.rpc('set_bank_cron_config', {
      p_schedule: newSchedule,
      p_active: isActive
    });

    if (error) throw error;

    if (window._bankAutomationStatus) {
      window._bankAutomationStatus.schedule = newSchedule;
    }

    if (typeof showToast === 'function') {
      showToast('Scan-Intervall erfolgreich aktualisiert.', 'success');
    }
  } catch (err) {
    console.error("Fehler beim Anpassen des Scan-Intervalls:", err);
    if (window.UIConfirmKit) {
      await UIConfirmKit.alert({ title: "Fehler beim Anpassen", message: "Fehler beim Speichern: " + (err.message || err), type: "danger" });
    } else {
      alert("Fehler beim Speichern: " + (err.message || err));
    }
    renderBankAutomationTab();
  }
}

/**
 * Löst sofort einen manuellen Postfach-Scan aus
 */
async function triggerBankMailScanNow() {
  const executeScan = async () => {
    const supa = (typeof window.getSupabaseClient === 'function') ? window.getSupabaseClient() : window.supabaseClient;
    if (!supa) {
      throw new Error('Supabase Client ist nicht verfügbar.');
    }

    const { error } = await supa.rpc('trigger_bank_mail_scan_now');
    if (error) throw error;

    if (typeof showToast === 'function') {
      showToast('Scan angestossen. Aktualisiere in 3 Sekunden...', 'info');
    }

    await new Promise(resolve => setTimeout(resolve, 3500));
    await renderBankAutomationTab();
    if (typeof showToast === 'function') {
      showToast('Scan abgeschlossen & Daten aktualisiert.', 'success');
    }
  };

  try {
    if (window.UIButtonKit && typeof window.UIButtonKit.withLoading === 'function') {
      await window.UIButtonKit.withLoading('#btn-bank-scan-now', executeScan, { loadingText: 'Scanne Postfach...' });
    } else {
      await executeScan();
    }
  } catch (err) {
    console.error("Fehler beim Starten des Sofort-Scans:", err);
    if (window.UIConfirmKit) {
      await UIConfirmKit.alert({ title: "Scan-Fehler", message: "Fehler beim Starten des Scans: " + (err.message || err), type: "danger" });
    } else {
      alert("Fehler beim Starten des Scans: " + (err.message || err));
    }
    renderBankIngestLogsViews(window._bankIngestLogs, window._bankIngestLoadError);
  }
}

// Global verfügbar machen
window.renderBankAutomationTab = renderBankAutomationTab;
window.renderBankIngestLogsViews = renderBankIngestLogsViews;
window.toggleBankCronActive = toggleBankCronActive;
window.saveBankCronSchedule = saveBankCronSchedule;
window.triggerBankMailScanNow = triggerBankMailScanNow;
