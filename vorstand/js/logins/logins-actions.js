// =========================================================
//  LOGINS - Actions / Server Requests (Supabase Migration)
// =========================================================

async function fetchLoginsData() {
  const wrapper = document.getElementById('logins-table-wrapper');
  if (wrapper) {
    wrapper.innerHTML = `<div class="text-center text-muted py-5" role="status" aria-live="polite">
      <div class="spinner-border spinner-border-sm me-2" aria-hidden="true"></div> Lade Daten aus Supabase...
    </div>`;
  }
  try {
    const supa = typeof window.getSupabaseClient === 'function' ? window.getSupabaseClient() : null;
    if (!supa) throw new Error("Supabase Client ist nicht initialisiert.");

    // 1. Admins aus public.admin_profiles
    const { data: admins, error: aErr } = await supa
      .from('admin_profiles')
      .select('*')
      .order('username');
    if (aErr) throw aErr;

    // Rollen für verknüpfte Auth-Benutzer abfragen
    const authIds = (admins || []).map(a => a.auth_user_id).filter(Boolean);
    const rolesMap = {};
    if (authIds.length > 0) {
      try {
        const { data: rData } = await supa
          .from('user_roles')
          .select('user_id, role')
          .in('user_id', authIds);
        if (rData) {
          rData.forEach(r => {
            if (!rolesMap[r.user_id]) rolesMap[r.user_id] = [];
            rolesMap[r.user_id].push(r.role);
          });
        }
      } catch (err) {
        console.warn("Konnte user_roles nicht laden:", err);
      }
    }

    const authEmails = new Set((admins || []).filter(x => x.auth_user_id && x.email).map(x => x.email.toLowerCase()));

    LoginsState.login_daten = (admins || []).map(a => {
      let rStr = 'vorstand';
      const effectiveAuthId = a.auth_user_id || (admins.find(x => x.auth_user_id && x.email && x.email.toLowerCase() === (a.email || '').toLowerCase())?.auth_user_id);
      if (effectiveAuthId && rolesMap[effectiveAuthId] && rolesMap[effectiveAuthId].length > 0) {
        rStr = rolesMap[effectiveAuthId].join(',');
      }
      return {
        id: a.id,
        auth_user_id: a.auth_user_id,
        username: a.username,
        anzeigename: a.display_name,
        mailadresse: a.email,
        mailanzeige: a.email,
        personnumber: a.person_number,
        rolle: rStr,
        rolle_extern: a.role_external || '',
        passwort_hash: Boolean(a.auth_user_id || (a.email && authEmails.has(a.email.toLowerCase())))
      };
    });

    // 2. App-Mitglieder aus public.members (aktive & berechtigte Passivmitglieder)
    const { data: members, error: mErr } = await supa
      .from('members')
      .select('person_number, first_name, last_name, primary_email, is_active, is_passive, deceased, club_exit_date, auth_user_id')
      .or('is_active.eq.true,is_passive.eq.true')
      .order('last_name');
    if (mErr) throw mErr;

    const todayIso = new Date().toISOString().slice(0, 10);
    LoginsState.app_login = (members || [])
      .filter(m => {
        if (m.is_active) return true;
        if (!m.is_passive || m.deceased) return false;
        if (m.club_exit_date && String(m.club_exit_date).slice(0, 10) <= todayIso) return false;
        return true;
      })
      .map(m => ({
        personnumber: m.person_number,
        firstname: m.first_name,
        lastname: m.last_name,
        email: m.primary_email,
        passwort_hash: Boolean(m.auth_user_id || (m.primary_email && authEmails.has(m.primary_email.toLowerCase())))
      }));

    // 3. Login-Sessions aus public.login_sessions
    const { data: sessions, error: sErr } = await supa
      .from('login_sessions')
      .select('*')
      .order('login_time', { ascending: false })
      .limit(100);
    if (sErr) throw sErr;

    LoginsState.login_sessions = (sessions || []).map(s => {
      const lt = s.login_time ? new Date(s.login_time).toLocaleString('de-CH') : '';
      const ls = s.last_seen ? new Date(s.last_seen).toLocaleString('de-CH') : '';
      return {
        id: s.id,
        username: s.username,
        loginTime: lt,
        lastActive: ls,
        durationSec: s.duration_sec || 0,
        ip: s.ip_address || '—',
        userAgent: s.user_agent || 'Browser',
        isOnline: s.is_online
      };
    });

    // 4. Rollen-Berechtigungen aus public.role_permissions
    try {
      const { data: perms, error: pErr } = await supa
        .from('role_permissions')
        .select('*');
      if (!pErr && perms) {
        LoginsState.role_permissions = perms;
      }
    } catch (permErr) {
      console.warn("Konnte role_permissions nicht laden:", permErr);
    }

    LoginsState.loaded = true;
    loginsUpdateBadges();
    loginsRenderTable();
    if (typeof initTableKitForLogins === 'function') {
      initTableKitForLogins(LoginsState.activeTab);
    }
  } catch (e) {
    if (wrapper) {
      wrapper.innerHTML = `<div class="alert alert-danger" role="alert"><i class="fas fa-exclamation-triangle me-2" aria-hidden="true"></i>Fehler beim Laden der Logins: ${escapeHtml(e.message)}</div>`;
    }
  }
}

async function toggleRolePermission(role, permission, isChecked, description) {
  const supa = typeof window.getSupabaseClient === 'function' ? window.getSupabaseClient() : null;
  if (!supa) {
    if (typeof showError === 'function') showError("Supabase Client nicht verfügbar.");
    return;
  }

  // Optimistisches Update im State
  const idx = LoginsState.role_permissions.findIndex(p => p.role === role && p.permission === permission);
  if (isChecked && idx === -1) {
    LoginsState.role_permissions.push({ role, permission, description: description || '' });
  } else if (!isChecked && idx !== -1) {
    LoginsState.role_permissions.splice(idx, 1);
  }
  loginsUpdateBadges();

  try {
    // 1. Primär: RPC toggle_role_permission
    const { data: res, error: rpcErr } = await supa.rpc('toggle_role_permission', {
      p_role: role,
      p_permission: permission,
      p_enable: isChecked,
      p_description: description || null
    });

    if (rpcErr) {
      // 2. Fallback: direkter REST Aufruf
      if (isChecked) {
        const { error: insErr } = await supa.from('role_permissions').upsert({
          role: role,
          permission: permission,
          description: description || null
        }, { onConflict: 'role,permission' });
        if (insErr) throw insErr;
      } else {
        const { error: delErr } = await supa.from('role_permissions').delete().eq('role', role).eq('permission', permission);
        if (delErr) throw delErr;
      }
    }

    if (typeof showSuccess === 'function') {
      showSuccess(`Berechtigung «${permission}» für Rolle «${role}» ${isChecked ? 'erteilt' : 'entzogen'}.`);
    }

    if (window.Perms) {
      window.Perms.refresh().then(() => window.Perms.applyToDom());
    }
  } catch (err) {
    console.error("Fehler bei toggleRolePermission:", err);
    // Rollback im State
    if (isChecked) {
      const rollbackIdx = LoginsState.role_permissions.findIndex(p => p.role === role && p.permission === permission);
      if (rollbackIdx !== -1) LoginsState.role_permissions.splice(rollbackIdx, 1);
    } else {
      LoginsState.role_permissions.push({ role, permission, description: description || '' });
    }
    loginsUpdateBadges();
    loginsRenderTable();
    if (typeof showError === 'function') {
      showError(`Fehler beim Ändern der Berechtigung: ${err.message}`);
    }
  }
}

function loginsTogglePw(inputId, triggerBtn) {
  const inp = document.getElementById(inputId);
  if (!inp) return;
  const isShowing = inp.type === 'password';
  inp.type = isShowing ? 'text' : 'password';

  const btn = triggerBtn || inp.parentElement?.querySelector('button[onclick*="loginsTogglePw"]');
  if (btn) {
    btn.setAttribute('aria-pressed', isShowing ? 'true' : 'false');
    btn.setAttribute('aria-label', isShowing ? 'Passwort verbergen' : 'Passwort anzeigen');
    const icon = btn.querySelector('i');
    if (icon) {
      icon.classList.toggle('fa-eye', !isShowing);
      icon.classList.toggle('fa-eye-slash', isShowing);
    }
  }
}

async function loginsSave() {
  const tab    = LoginsState.activeTab;
  const mode   = window._loginsEditMode;
  const record = window._loginsEditRow;
  const btn    = document.getElementById('logins-btn-save');

  const executeSave = async () => {
    const supa = typeof window.getSupabaseClient === 'function' ? window.getSupabaseClient() : null;
    if (!supa) throw new Error("Supabase Client nicht verfügbar.");

    if (tab === 'login_daten') {
      const username = document.getElementById('lf-username')?.value?.trim() || '';
      const anzeigename = document.getElementById('lf-anzeigename')?.value?.trim() || '';
      const rawPn = parseInt(document.getElementById('lf-personnumber')?.value?.trim());
      let personnumber = null;
      if (!isNaN(rawPn) && rawPn > 0) {
        personnumber = rawPn;
      }

      const email = document.getElementById('lf-mailadresse')?.value?.trim() || '';
      const rolleRaw = document.getElementById('lf-rolle-val')?.value?.trim() 
                    || document.getElementById('lf-rolle-custom')?.value?.trim() 
                    || document.getElementById('lf-rolle')?.value 
                    || 'vorstand';
      const passwort = document.getElementById('lf-passwort')?.value?.trim() || '';

      if (!username) throw new Error("Internes Kürzel ist ein Pflichtfeld.");
      if (!email) throw new Error("E-Mail-Adresse ist ein Pflichtfeld für den Login.");

      const rolesArr = rolleRaw.split(',').map(r => r.trim().toLowerCase()).filter(Boolean);

      // 1. Profil in public.admin_profiles & public.user_roles speichern (inklusive direktem Passwort-Provisioning)
      if (passwort && passwort.length < 12) {
        throw new Error("Das Passwort für Vorstands- und Admin-Konten muss mindestens 12 Zeichen lang sein.");
      }

      const editAdminId = (mode === 'edit' && record?.id) ? record.id : null;

      const { data, error } = await supa.rpc('save_admin_profile', {
        p_username: username,
        p_display_name: anzeigename || username,
        p_email: email,
        p_role_external: null,
        p_person_number: personnumber,
        p_roles: rolesArr,
        p_password: passwort || null,
        p_admin_id: editAdminId
      });
      if (error) throw error;

      // 3. Modal sicher schliessen und Backdrops rückstandslos entfernen
      const modalEl = document.getElementById('logins-modal');
      if (modalEl) {
        const modalInstance = bootstrap.Modal.getInstance(modalEl) || bootstrap.Modal.getOrCreateInstance(modalEl);
        modalInstance.hide();
      }
      setTimeout(() => {
        document.querySelectorAll('.modal-backdrop').forEach(el => el.remove());
        document.body.classList.remove('modal-open');
        document.body.style.removeProperty('overflow');
        document.body.style.removeProperty('padding-right');
      }, 300);

      // Suchfilter leeren, damit der neu gespeicherte Admin sofort in der Tabelle sichtbar ist
      const searchInp = document.getElementById('logins-search');
      if (searchInp && searchInp.value) {
        searchInp.value = '';
      }

      showSuccess('Admin-Profil erfolgreich in Supabase gespeichert!');
      await fetchLoginsData();
    }
  };

  try {
    if (typeof UIButtonKit !== 'undefined' && typeof UIButtonKit.withLoading === 'function') {
      await UIButtonKit.withLoading('#logins-btn-save', executeSave, { loadingText: 'Speichern...' });
    } else {
      if (btn) {
        btn.disabled = true;
        btn.innerHTML = '<span class="spinner-border spinner-border-sm me-1" role="status" aria-hidden="true"></span> Speichern...';
      }
      try {
        await executeSave();
      } finally {
        if (btn) {
          btn.disabled = false;
          btn.innerHTML = '<i class="fas fa-save me-1.5" aria-hidden="true"></i> Speichern';
        }
      }
    }
  } catch (e) {
    showError("Fehler beim Speichern: " + e.message);
  }
}

async function loginsConfirmDelete() {
  const tab    = LoginsState.activeTab;
  const record = window._loginsEditRow;
  if (!record || tab !== 'login_daten') return;

  const label = `Admin «${record.username}» (${record.mailadresse || ''})`;
  const ok = await UIConfirmKit.confirm({
    title: 'Admin-Profil wirklich löschen?',
    message: `Möchtest du ${label} wirklich dauerhaft entfernen? Dieser Vorgang kann nicht rückgängig gemacht werden.`,
    type: 'danger',
    confirmText: 'Ja, löschen',
    cancelText: 'Abbrechen'
  });
  if (!ok) return;

  const executeDelete = async () => {
    const supa = typeof window.getSupabaseClient === 'function' ? window.getSupabaseClient() : null;
    if (!supa) throw new Error("Supabase Client nicht verfügbar.");

    const { error } = await supa.rpc('delete_admin_profile', { p_username: record.username });
    if (error) throw error;

    bootstrap.Modal.getInstance(document.getElementById('logins-modal'))?.hide();
    showSuccess('Eintrag gelöscht.');
    await fetchLoginsData();
  };

  const btn = document.getElementById('logins-btn-delete');
  try {
    if (typeof UIButtonKit !== 'undefined' && typeof UIButtonKit.withLoading === 'function') {
      await UIButtonKit.withLoading('#logins-btn-delete', executeDelete);
    } else {
      if (btn) btn.disabled = true;
      try {
        await executeDelete();
      } finally {
        if (btn) btn.disabled = false;
      }
    }
  } catch (e) {
    showError("Fehler beim Löschen: " + e.message);
  }
}

async function loginsSync() {
  const ok = await UIConfirmKit.confirm({
    title: 'Stammdaten synchronisieren',
    message: 'Mitglieder-Stammdaten mit den Vorstands-Logins synchronisieren? Fehlende E-Mails und PersonNumbers werden aus den Mitgliederdaten übernommen.',
    type: 'primary',
    confirmText: 'Synchronisieren',
    cancelText: 'Abbrechen'
  });
  if (!ok) return;

  const btn = document.getElementById('btn-logins-sync');
  try {
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner-border spinner-border-sm me-1"></span> Synchronisiere...';

    const supa = typeof window.getSupabaseClient === 'function' ? window.getSupabaseClient() : null;
    if (!supa) throw new Error("Supabase Client nicht verfügbar.");

    const { data, error } = await supa.rpc('sync_logins_from_members');
    if (error) throw error;

    showSuccess('✅ ' + (data.message || 'Sync erfolgreich abgeschlossen!'));
    await fetchLoginsData();
  } catch (e) {
    showError('Sync-Fehler: ' + e.message);
  } finally {
    btn.disabled = false;
    btn.innerHTML = '<i class="fas fa-sync-alt me-1"></i> App-Users Synchronisieren';
  }
}

// =========================================================
//  Event-Handler für Mitglieder-Zuordnung aus Members100
// =========================================================

window.loginsOnMemberSelect = function(personNumber) {
  const pn = String(personNumber || '').trim();
  const pnInput = document.getElementById('lf-personnumber');
  const anzeigeInput = document.getElementById('lf-anzeigename');
  const mailInput = document.getElementById('lf-mailadresse');
  const userInput = document.getElementById('lf-username');
  const pnDisplay = document.getElementById('lf-pn-display');
  const pnDisplayWrap = document.getElementById('lf-pn-display-wrap');
  const unlinkBtn = document.getElementById('btn-lf-unlink');
  const badgeWrap = document.getElementById('lf-link-status-badge');
  const nameDisplay = document.getElementById('lf-member-name-display');

  if (!pn) {
    if (typeof window.loginsUnlinkMember === 'function') {
      window.loginsUnlinkMember();
    }
    return;
  }

  if (pnInput) pnInput.value = pn;
  if (pnDisplay) pnDisplay.textContent = pn;
  if (pnDisplayWrap) pnDisplayWrap.classList.remove('d-none');
  if (unlinkBtn) unlinkBtn.classList.remove('d-none');
  if (badgeWrap) {
    badgeWrap.innerHTML = '<span class="badge bg-success-subtle text-success border border-success-subtle rounded-pill px-2.5 py-1"><i class="fas fa-link me-1" aria-hidden="true"></i>Mitglied verknüpft</span>';
  }

  const m = (window._mglData || []).find(x => String(x.PersonNumber || '').trim() === pn);
  if (!m) return;

  const fn = String(m.FirstName || '').trim();
  const ln = String(m.LastName || '').trim();
  const fullName = [fn, ln].filter(Boolean).join(' ');
  if (nameDisplay) nameDisplay.textContent = fullName ? `(${fullName})` : '';

  // Im Neuanlage-Modus oder wenn Felder noch leer sind: vorbefüllen
  if (window._loginsEditMode === 'add' || !(anzeigeInput && anzeigeInput.value.trim())) {
    if (anzeigeInput) anzeigeInput.value = fullName;
  }

  const email = String(m.PrimaryEmail || m.Email || '').trim();
  if (email && (window._loginsEditMode === 'add' || !(mailInput && mailInput.value.trim()))) {
    if (mailInput) mailInput.value = email;
  }

  // Falls Benutzername noch leer ist: Vorschlag generieren
  if (userInput && !userInput.value.trim()) {
    const cleanFn = fn.toLowerCase().replace(/[^a-z0-9]/g, '');
    const cleanLn = ln.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (cleanFn && cleanLn) {
      userInput.value = `${cleanFn[0]}.${cleanLn}`;
    } else if (cleanLn) {
      userInput.value = cleanLn;
    }
  }
};

window.loginsOnPersonNumberInput = function(val) {
  const pn = String(val || '').trim();
  const sel = document.getElementById('lf-member-select');
  if (sel) {
    sel.value = pn;
  }
};

window.loginsSendInvite = async function(email, username) {
  if (!email) {
    showError("Keine E-Mail-Adresse hinterlegt.");
    return;
  }
  const ok = await UIConfirmKit.confirm({
    title: 'Aktivierungs-Mail senden',
    message: `Möchtest du eine Aktivierungs- / Passwort-Reset-Mail an ${email} (${username || 'Admin'}) senden?`,
    type: 'primary',
    confirmText: 'Mail senden',
    cancelText: 'Abbrechen'
  });
  if (!ok) return;
  try {
    const supa = typeof window.getSupabaseClient === 'function' ? window.getSupabaseClient() : null;
    if (!supa) throw new Error("Supabase Client nicht verfügbar.");

    const redirectUrl = window.location.origin + window.location.pathname + '?portal=vorstand';
    const { error } = await supa.auth.resetPasswordForEmail(email, {
      redirectTo: redirectUrl
    });
    if (error) throw error;

    // Protokollieren in public.mail_logs via SECURITY DEFINER RPC (Projekt-Richtlinie 2)
    try {
      await supa.rpc('log_auth_mail_event', {
        p_event_type: 'invite',
        p_recipient_email: email,
        p_recipient_name: username || 'Admin',
        p_record_id: 'invite_' + Date.now()
      });
    } catch (logErr) {
      console.warn("Mail-Log Protokollierung fehlgeschlagen:", logErr);
    }

    showSuccess(`✅ Aktivierungs-Mail erfolgreich an ${email} gesendet!`);
  } catch (err) {
    showError(`Fehler beim Senden der Aktivierungs-Mail: ${err.message}`);
  }
};

window.loginsSendMemberAccessMail = async function(email, displayName) {
  if (!email) {
    showError("Keine E-Mail-Adresse hinterlegt.");
    return;
  }
  const ok = await UIConfirmKit.confirm({
    title: 'Zugangs-Mail an Mitglied senden',
    message: `Möchtest du einen Bestätigungscode zum Festlegen/Zurücksetzen des Passworts an ${email} (${displayName || 'Mitglied'}) senden?`,
    type: 'primary',
    confirmText: 'Zugangs-Mail senden',
    cancelText: 'Abbrechen'
  });
  if (!ok) return;
  try {
    const supa = typeof window.getSupabaseClient === 'function' ? window.getSupabaseClient() : null;
    if (!supa) throw new Error("Supabase Client nicht verfügbar.");

    const basePath = window.location.pathname.includes('/vorstand/')
      ? window.location.pathname.replace(/\/vorstand\/?.*$/, '/index.html')
      : '/index.html';
    const redirectUrl = window.location.origin + basePath + '?action=set_password';

    const { error } = await supa.auth.signInWithOtp({
      email: email.trim().toLowerCase(),
      options: {
        shouldCreateUser: true,
        emailRedirectTo: redirectUrl
      }
    });
    if (error) throw error;

    try {
      await supa.rpc('log_auth_mail_event', {
        p_event_type: 'invite',
        p_recipient_email: email.trim().toLowerCase(),
        p_recipient_name: displayName || 'Mitglied',
        p_record_id: 'member_access_' + Date.now()
      });
    } catch (logErr) {
      console.warn("Mail-Log Protokollierung fehlgeschlagen:", logErr);
    }

    showSuccess(`✅ Zugangs-Mail erfolgreich an ${email} gesendet!`);
  } catch (err) {
    showError(`Fehler beim Senden der Zugangs-Mail: ${err.message}`);
  }
};

