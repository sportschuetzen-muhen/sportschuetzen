// === MODUL: SYSTEM-MAILS ===
// Supabase-Architektur (Single Source of Truth)
// Liest/schreibt aus public.system_mail_configs.

let sysMailState = {
  configs: [],   // Zeilen aus public.system_mail_configs
  members: []    // Mitglieder für Dropdown (nicht verstorben, nicht ausgetreten, mit E-Mail)
};
let sysMailOriginal = null; // Deep-Copy für Change-Detection beim Speichern
let _sysMailSaving = false;

// Injiziert modulbezogene Responsive-, Touch- und A11y-Styles genau einmal
window.ensureSystemMailsStylesOnce = function () {
  if (document.getElementById('system-mails-responsive-styles')) return;
  const style = document.createElement('style');
  style.id = 'system-mails-responsive-styles';

  style.textContent = `
    #view-system-mails .sys-mail-workspace {
      container: sys-mail-workspace / inline-size;
    }

    /* Tabular numerals fuer Badges & Zaehler */
    #view-system-mails .badge,
    #view-system-mails #btn-save-system-mails {
      font-variant-numeric: tabular-nums;
    }

    /* Tag-Box & Chips (Desktop-Optik erhalten, Kontrast >= 4.5:1) */
    #view-system-mails .sys-mail-tag-box {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      padding: 6px;
      border: 1px solid #ccc;
      border-radius: 8px;
      min-height: 38px;
      align-items: center;
      background-color: #fff;
    }
    #view-system-mails .sys-mail-chip {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      background: #e9f2ff;
      color: #0a58ca;
      padding: 2px 6px 2px 10px;
      border-radius: 12px;
      font-size: 0.82rem;
      max-width: 100%;
      overflow-wrap: anywhere;
    }
    #view-system-mails .sys-mail-chip-text {
      overflow-wrap: anywhere;
    }

    /* WCAG 2.2 AA (SC 2.5.8) Mindestgroesse fuer kompakten Entfernen-Button */
    #view-system-mails .sys-mail-chip-remove {
      min-width: 28px;
      min-height: 28px;
      padding: 0;
      border: 0;
      border-radius: 50%;
      background: transparent;
      color: #b02a37;
      font-size: 1rem;
      line-height: 1;
      font-weight: 700;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      flex: 0 0 auto;
    }

    /* Desktop-Breiten der Eingabefelder (Desktop unveraendert) */
    #view-system-mails .sys-mail-select {
      max-width: 320px;
    }
    #view-system-mails .sys-mail-custom-wrap {
      max-width: 280px;
    }

    /* Tastaturfokus (WCAG 2.2 AA SC 2.4.7) */
    #view-system-mails button:focus-visible,
    #view-system-mails select:focus-visible,
    #view-system-mails input:focus-visible {
      outline: 2px solid var(--primary, #0f3a5d);
      outline-offset: 2px;
    }

    @container sys-mail-workspace (inline-size < 640px) {
      #view-system-mails .sys-mail-item {
        padding-left: 0 !important;
      }
      #view-system-mails .sys-mail-select,
      #view-system-mails .sys-mail-custom-wrap {
        width: 100%;
        max-width: 100%;
      }
    }

    @media (max-width: 575.98px) {
      #view-system-mails .sys-mail-item {
        padding-left: 0 !important;
      }
      #view-system-mails .sys-mail-select,
      #view-system-mails .sys-mail-custom-wrap {
        width: 100%;
        max-width: 100%;
      }
    }

    /* Projekt-Touch-Standard (44x44 px & 16 px Auto-Zoom-Schutz) strikt unter pointer: coarse */
    @media (pointer: coarse) {
      #view-system-mails .btn {
        min-height: 44px;
      }
      #view-system-mails select,
      #view-system-mails input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"]) {
        min-height: 44px;
        font-size: max(16px, 1rem) !important;
      }
      #view-system-mails .sys-mail-chip-remove {
        min-width: 44px;
        min-height: 44px;
      }
    }

    @media (hover: hover) and (pointer: fine) {
      #view-system-mails .sys-mail-chip-remove:hover {
        background-color: rgba(176, 42, 55, 0.12);
      }
    }

    @media (prefers-reduced-motion: reduce) {
      #view-system-mails,
      #view-system-mails * {
        transition-duration: 0.01ms !important;
        animation-duration: 0.01ms !important;
      }
    }
  `;

  document.head.appendChild(style);
};

// =========================================================
//  HELPER (SUPABASE, TOOLKITS, VALIDIERUNG, A11Y)
// =========================================================
function getSysMailSupabaseClient() {
  if (typeof window.getSupabaseClient === 'function') return window.getSupabaseClient();
  return window.supabaseClient || null;
}

function _sysMailIsValidEmail(str) {
  return /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]{2,}$/.test(String(str || '').trim());
}

async function _sysMailAlert(opts) {
  if (window.UIConfirmKit && typeof window.UIConfirmKit.alert === 'function') {
    await window.UIConfirmKit.alert(opts);
    return;
  }
  console.warn('[SystemMails] UIConfirmKit.alert nicht verfügbar:', opts?.title, opts?.message);
}

async function _sysMailConfirm(opts) {
  if (window.UIConfirmKit && typeof window.UIConfirmKit.confirm === 'function') {
    return await window.UIConfirmKit.confirm(opts);
  }
  console.warn('[SystemMails] UIConfirmKit.confirm nicht verfügbar:', opts?.title, opts?.message);
  return false;
}

function _sysMailAnnounce(msg) {
  const live = document.getElementById('sys-mail-live-status');
  if (live) live.textContent = String(msg || '');
}

function _sysMailSetCustomError(idx, message) {
  const input = document.getElementById(`custom-email-${idx}`);
  const errEl = document.getElementById(`custom-email-error-${idx}`);
  if (!input) return;
  input.classList.add('is-invalid');
  input.setAttribute('aria-invalid', 'true');
  if (errEl) {
    if (typeof message === 'string') errEl.textContent = message;
    errEl.classList.add('d-block');
    const errId = errEl.id;
    const ids = (input.getAttribute('aria-describedby') || '').split(/\s+/).filter(id => id && id !== errId);
    ids.push(errId);
    input.setAttribute('aria-describedby', ids.join(' '));
  }
}

function _sysMailClearCustomError(idx) {
  const input = document.getElementById(`custom-email-${idx}`);
  const errEl = document.getElementById(`custom-email-error-${idx}`);
  if (!input) return;
  input.classList.remove('is-invalid');
  input.setAttribute('aria-invalid', 'false');
  if (errEl) {
    errEl.classList.remove('d-block');
    const errId = errEl.id;
    const ids = (input.getAttribute('aria-describedby') || '').split(/\s+/).filter(id => id && id !== errId);
    if (ids.length) input.setAttribute('aria-describedby', ids.join(' '));
    else input.removeAttribute('aria-describedby');
  }
}

// =========================================================
//  DATEN LADEN (Supabase-First)
// =========================================================
async function loadSystemMailsData(force = false) {
  window.ensureSystemMailsStylesOnce();
  const container = document.getElementById('system-mails-container');
  if (!container) return;

  // RAM-Cache
  if (!force && sysMailState.configs.length > 0 && document.getElementById('sys-mail-list')) {
    console.log('⚡ loadSystemMailsData: Lade aus RAM-Cache...');
    return;
  }

  container.innerHTML = `
    <div class="text-center p-4 text-muted" role="status" aria-live="polite">
      <div class="spinner-border spinner-border-sm text-primary mb-2" aria-hidden="true"></div>
      <div>Lade System-Mail-Verteiler...</div>
    </div>
  `;

  const supa = getSysMailSupabaseClient();
  if (!supa) {
    container.innerHTML = `<div class="alert alert-danger" role="alert"><i class="fas fa-exclamation-circle me-2" aria-hidden="true"></i>Supabase Client nicht verfügbar.</div>`;
    return;
  }

  // --- SUPABASE-FIRST (Single Source of Truth) ---
  try {
    const [configRes, memberRes] = await Promise.all([
      supa
        .from('system_mail_configs')
        .select('*')
        .order('modul', { ascending: true })
        .order('sort_order', { ascending: true }),
      supa
        .from('members')
        .select('person_number, first_name, last_name, primary_email')
        .eq('deceased', false)
        .is('club_exit_date', null)
        .not('primary_email', 'is', null)
        .neq('primary_email', '')
        .order('last_name', { ascending: true })
        .order('first_name', { ascending: true })
    ]);

    if (configRes.error) throw configRes.error;

    sysMailState.configs = (configRes.data || []).filter(cfg => cfg.schluessel !== 'Info_Mail_Kassier');
    sysMailState.members = (memberRes.data || []).map(m => ({
      name: `${m.last_name} ${m.first_name}`.trim(),
      email: m.primary_email
    }));
    sysMailOriginal = JSON.parse(JSON.stringify(sysMailState.configs));

    console.log(`✅ ${sysMailState.configs.length} System-Mail-Configs aus Supabase geladen.`);
    renderSystemMailsUI(container);
  } catch (supaErr) {
    console.error('❌ Fehler beim Laden der System-Mails aus Supabase:', supaErr);
    container.innerHTML = `
      <div class="alert alert-danger" role="alert">
        <i class="fas fa-exclamation-triangle me-2" aria-hidden="true"></i>
        <strong>Fehler beim Laden aus Supabase:</strong> ${escapeHtml(supaErr.message || 'Verbindung fehlgeschlagen')}
        <div class="mt-2">
          <button type="button" class="btn btn-sm btn-outline-danger" onclick="loadSystemMailsData(true)">
            <i class="fas fa-sync-alt me-1" aria-hidden="true"></i> Erneut versuchen
          </button>
        </div>
      </div>
    `;
  }
}

// =========================================================
//  RENDER
// =========================================================
function renderSystemMailsUI(container) {
  window.ensureSystemMailsStylesOnce();
  if (!container) return;
  const canWrite = typeof hasWriteAccess === 'function' ? hasWriteAccess('system-mails') : true;

  // Module gruppieren
  const groups = {};
  for (const cfg of sysMailState.configs) {
    const modul = cfg.modul || 'allgemein';
    if (!groups[modul]) groups[modul] = [];
    groups[modul].push(cfg);
  }

  const modulLabels = {
    jahresmeisterschaft: '🏆 Jahresmeisterschaft',
    vermietung:          '🏠 Vermietung',
    website:             '🌐 Website & Kontakt',
    gv:                  '📋 Generalversammlung',
    termine:             '📅 Termine / Jahresprogramm',
    allgemein:           '⚙️ Allgemein'
  };

  const groupOrder = ['jahresmeisterschaft', 'vermietung', 'website', 'gv', 'termine', 'allgemein'];
  const allModuls  = [...new Set([...groupOrder, ...Object.keys(groups)])];

  let html = `
    <div class="sys-mail-workspace">
      <div id="sys-mail-live-status" class="visually-hidden" role="status" aria-live="polite"></div>
      <div class="d-flex justify-content-between align-items-center mb-3 flex-wrap gap-2">
        <h5 class="mb-0">📬 System-Mail-Verteiler</h5>
        ${canWrite ? `
        <button type="button" id="btn-save-system-mails" class="btn btn-sm btn-outline-secondary write-protected" disabled onclick="saveSystemMailsData()">
          💾 Gespeichert
        </button>` : ''}
      </div>
      <p class="text-muted small mb-3">
        Verwalte die Empfänger-Listen für automatische System-Benachrichtigungen.
        Gespeichert wird direkt in <strong>Supabase PostgreSQL</strong> (Single Source of Truth).
      </p>
      <div id="sys-mail-list">
  `;

  for (const modul of allModuls) {
    if (!groups[modul]) continue;
    html += `
      <div class="mb-4">
        <h6 class="fw-bold border-bottom pb-1 mb-3">${escapeHtml(modulLabels[modul] || modul)}</h6>
    `;
    for (const cfg of groups[modul]) {
      const idx   = sysMailState.configs.indexOf(cfg);
      const cfgLabel = cfg.bezeichnung || cfg.schluessel;
      const mails = (cfg.mailadresse || '').split(';').map(x => x.trim()).filter(Boolean);
      html += `
        <div class="mb-3 ps-2 sys-mail-item" data-sys-mail-idx="${idx}">
          <label for="sys-mail-select-${idx}" class="form-label small fw-semibold mb-1">
            ${escapeHtml(cfgLabel)}
            ${cfg.beschreibung ? `<span class="text-muted fw-normal">– ${escapeHtml(cfg.beschreibung)}</span>` : ''}
          </label>
          <div class="tag-box sys-mail-tag-box mb-1">
            ${mails.length
              ? mails.map(m => `
                  <span class="sys-mail-chip">
                    <span class="sys-mail-chip-text">${escapeHtml(m)}</span>
                    ${canWrite ? `<button type="button" class="sys-mail-chip-remove write-protected"
                          data-idx="${idx}"
                          data-email="${escapeHtml(m)}"
                          aria-label="${escapeHtml(m)} aus ${escapeHtml(cfgLabel)} entfernen"
                          onclick="sysMailRemove(Number(this.dataset.idx), this.dataset.email)"><span aria-hidden="true">×</span></button>` : ''}
                  </span>`).join('')
              : '<span class="text-muted small">Keine Empfänger</span>'}
          </div>
          ${canWrite ? `
          <div class="d-flex flex-wrap gap-2 align-items-start mt-1">
            <select id="sys-mail-select-${idx}"
                    class="form-select form-select-sm write-protected sys-mail-select"
                    aria-label="Empfänger aus Mitgliederliste zu ${escapeHtml(cfgLabel)} hinzufügen"
                    onchange="sysMailAdd(${idx}, this.value, 'sys-mail-select-${idx}'); this.value=''">
              <option value="">+ Empfänger aus Mitgliederliste...</option>
              ${sysMailState.members.map(mm =>
                  `<option value="${escapeHtml(mm.email)}">${escapeHtml(mm.name)} (${escapeHtml(mm.email)})</option>`
                ).join('')}
            </select>
            <div class="sys-mail-custom-wrap write-protected">
              <div class="input-group input-group-sm has-validation">
                <input type="email" inputmode="email" autocomplete="email" enterkeyhint="done"
                       class="form-control form-control-sm"
                       id="custom-email-${idx}"
                       aria-label="Manuelle E-Mail-Adresse zu ${escapeHtml(cfgLabel)} hinzufügen"
                       aria-invalid="false"
                       placeholder="oder manuelle E-Mail"
                       oninput="_sysMailClearCustomError(${idx})"
                       onkeydown="if(event.key==='Enter' && !event.isComposing){event.preventDefault();sysMailAddCustom(${idx});}">
                <button class="btn btn-outline-secondary" type="button"
                        onclick="sysMailAddCustom(${idx})" title="E-Mail hinzufügen">
                  + Hinzufügen
                </button>
              </div>
              <div id="custom-email-error-${idx}" class="invalid-feedback">Bitte gib eine gültige E-Mail-Adresse ein (z. B. name@beispiel.ch).</div>
            </div>
          </div>` : ''}
        </div>
      `;
    }
    html += `</div>`;
  }

  html += `</div></div>`;
  container.innerHTML = html;
  if (typeof updateSysMailSaveButtonState === 'function') updateSysMailSaveButtonState();
}

// =========================================================
//  INTERAKTION
// =========================================================
function sysMailAdd(idx, email, focusTargetId = null) {
  if (!email) return;
  const cleanEmail = email.trim();
  if (!cleanEmail) return;
  const cfg = sysMailState.configs[idx];
  if (!cfg) return;
  if (typeof window.markUnsaved === 'function') window.markUnsaved();
  const current = (cfg.mailadresse || '')
    .split(';').map(x => x.trim()).filter(Boolean);
  const alreadyPresent = current.includes(cleanEmail);
  if (!alreadyPresent) current.push(cleanEmail);
  cfg.mailadresse = current.join('; ');
  renderSystemMailsUI(document.getElementById('system-mails-container'));
  document.getElementById(focusTargetId || `sys-mail-select-${idx}`)?.focus();
  _sysMailAnnounce(alreadyPresent
    ? `${cleanEmail} ist bereits in ${cfg.bezeichnung || cfg.schluessel} enthalten.`
    : `${cleanEmail} wurde zu ${cfg.bezeichnung || cfg.schluessel} hinzugefügt.`);
}

function sysMailAddCustom(idx) {
  const input = document.getElementById(`custom-email-${idx}`);
  if (!input) return;
  const val = (input.value || '').trim();
  if (!_sysMailIsValidEmail(val)) {
    _sysMailSetCustomError(idx, 'Bitte gib eine gültige E-Mail-Adresse ein (z. B. name@beispiel.ch).');
    input.focus();
    _sysMailAnnounce('Bitte gib eine gültige E-Mail-Adresse ein.');
    return;
  }
  _sysMailClearCustomError(idx);
  sysMailAdd(idx, val, `custom-email-${idx}`);
}

function sysMailRemove(idx, email) {
  const cfg = sysMailState.configs[idx];
  if (!cfg) return;
  if (typeof window.markUnsaved === 'function') window.markUnsaved();
  const current = (cfg.mailadresse || '')
    .split(';').map(x => x.trim()).filter(Boolean);
  cfg.mailadresse = current.filter(x => x !== email).join('; ');
  renderSystemMailsUI(document.getElementById('system-mails-container'));
  const item = document.querySelector(`#view-system-mails .sys-mail-item[data-sys-mail-idx="${idx}"]`);
  const nextFocus = item?.querySelector('.sys-mail-chip-remove') || document.getElementById(`sys-mail-select-${idx}`);
  nextFocus?.focus();
  _sysMailAnnounce(`${email} wurde aus ${cfg.bezeichnung || cfg.schluessel} entfernt.`);
}

// =========================================================
//  SPEICHERN (Supabase PostgreSQL - Single Source of Truth)
// =========================================================
async function saveSystemMailsData() {
  if (_sysMailSaving) return;

  const confirmed = await _sysMailConfirm({
    title: 'System-Mail-Verteiler speichern',
    message: 'Möchtest du die geänderten System-Mail-Verteiler jetzt in Supabase speichern?',
    type: 'primary',
    confirmText: 'Speichern',
    cancelText: 'Abbrechen'
  });
  if (!confirmed) return;

  _sysMailSaving = true;
  if (typeof updateSysMailSaveButtonState === 'function') updateSysMailSaveButtonState(true);

  const supa = getSysMailSupabaseClient();
  if (!supa) {
    _sysMailSaving = false;
    if (typeof updateSysMailSaveButtonState === 'function') updateSysMailSaveButtonState(false);
    await _sysMailAlert({
      title: 'Verbindungsfehler',
      message: 'Supabase Client ist nicht initialisiert.',
      type: 'danger'
    });
    return;
  }

  try {
    const payload = sysMailState.configs.map(cfg => ({
      id:          cfg.id || undefined,
      schluessel:  cfg.schluessel,
      bezeichnung: cfg.bezeichnung,
      mailadresse: cfg.mailadresse || '',
      modul:       cfg.modul || 'allgemein',
      beschreibung: cfg.beschreibung || '',
      sort_order:  cfg.sort_order ?? 0,
      updated_at:  new Date().toISOString()
    }));

    const { error } = await supa
      .from('system_mail_configs')
      .upsert(payload, { onConflict: 'schluessel' });

    if (error) throw error;

    // Sicherstellen, dass veralteter Schlüssel Info_Mail_Kassier aus Supabase entfernt ist
    await supa
      .from('system_mail_configs')
      .delete()
      .eq('schluessel', 'Info_Mail_Kassier');

    console.log('✅ system_mail_configs erfolgreich in Supabase gespeichert.');

    if (typeof window.clearUnsaved === 'function') window.clearUnsaved();
    sysMailOriginal = JSON.parse(JSON.stringify(sysMailState.configs));

    await _sysMailAlert({
      title: 'Gespeichert',
      message: 'System-Mail-Verteiler wurden erfolgreich in Supabase gespeichert.',
      type: 'info'
    });
    await loadSystemMailsData(true);

  } catch (supaErr) {
    console.error('❌ Fehler beim Speichern in Supabase:', supaErr);
    await _sysMailAlert({
      title: 'Fehler beim Speichern',
      message: `Die System-Mail-Verteiler konnten nicht gespeichert werden: ${supaErr.message || supaErr}`,
      type: 'danger'
    });
  } finally {
    _sysMailSaving = false;
    if (typeof updateSysMailSaveButtonState === 'function') updateSysMailSaveButtonState(false);
  }
}

function getSysMailChangeCount() {
  if (!sysMailOriginal || !sysMailState?.configs) return 0;
  let count = 0;
  const origMap = new Map(sysMailOriginal.map(c => [c.schluessel, c]));
  sysMailState.configs.forEach(cfg => {
    const orig = origMap.get(cfg.schluessel);
    if (!orig || (cfg.mailadresse || '') !== (orig.mailadresse || '')) {
      count++;
    }
  });
  return count;
}
window.getSysMailChangeCount = getSysMailChangeCount;

function updateSysMailSaveButtonState(isSaving = false) {
  const canWrite = typeof hasWriteAccess === 'function' ? (hasWriteAccess('system_mails') || hasWriteAccess('system-mails')) : true;
  const count = getSysMailChangeCount();
  if (window.SaveButtonKit) {
    SaveButtonKit.update('btn-save-system-mails', {
      count,
      canWrite,
      isSaving
    });
  }
}
window.updateSysMailSaveButtonState = updateSysMailSaveButtonState;
