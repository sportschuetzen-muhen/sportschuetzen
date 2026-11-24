// === KONFIGURATION ===
const WORKER_URL = "https://v1-vorstand-api.dan-hunziker73.workers.dev/"; 

// === STATE ===
// Wir verwenden window.* um sicherzustellen, dass diese Variablen global für alle Skripte verfügbar sind
window.currentUser = localStorage.getItem('portal_user') || null;
window.currentRoles = localStorage.getItem('portal_roles') ? localStorage.getItem('portal_roles').split(',') : [];
window.userRole = localStorage.getItem('portal_role') || (window.currentRoles[0] || 'gast');
window.currentRole = window.userRole; 
window.csrfToken = null;

console.log("🔐 Auth-State geladen:", { user: window.currentUser, roles: window.currentRoles });

// Worker-Version abfragen und zur Diagnose im Entwicklerfenster loggen
(async function checkWorkerVersion() {
    try {
        const res = await fetch(WORKER_URL + "?action=version");
        if (res.ok) {
            const data = await res.json();
            console.log(`📡 Aktive Worker-Version auf Cloudflare: %c${data.version}`, "color: #198754; font-weight: bold;");
        } else {
            console.warn("⚠️ Worker-Versionscheck fehlgeschlagen (HTTP Status " + res.status + ")");
        }
    } catch (e) {
        console.warn("⚠️ Fehler beim Abfragen der Worker-Version (Netzwerkfehler/CORS):", e.message);
    }
})();

// =========================================================
//  SECURITY: Passwort-Hashing (SHA-256)
// =========================================================
async function hashPassword(password) {
    const encoder = new TextEncoder();
    const data = encoder.encode(password);
    const hashBuffer = await crypto.subtle.digest('SHA-256', data);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
}

// =========================================================
//  SECURITY: CSRF-Token
// =========================================================
function generateCsrfToken() {
    const array = new Uint8Array(32);
    crypto.getRandomValues(array);
    return Array.from(array, byte => byte.toString(16).padStart(2, '0')).join('');
}

function getCsrfToken() {
    if (!csrfToken) {
        csrfToken = sessionStorage.getItem('csrf_token');
        if (!csrfToken) {
            csrfToken = generateCsrfToken();
            sessionStorage.setItem('csrf_token', csrfToken);
        }
    }
    return csrfToken;
}

async function getPortalAccessToken() {
    try {
        const supa = (typeof window.getSupabaseClient === 'function' ? window.getSupabaseClient() : null)
            || window.supabaseClient
            || window.sbClient;
        if (supa && supa.auth && typeof supa.auth.getSession === 'function') {
            const { data } = await supa.auth.getSession();
            if (data && data.session && data.session.access_token) {
                return data.session.access_token;
            }
        }
    } catch (_) {}
    try {
        const raw = localStorage.getItem('sb-supabase-muhen-auth-token');
        if (raw) {
            const parsed = JSON.parse(raw);
            return parsed?.access_token || parsed?.currentSession?.access_token || '';
        }
    } catch (_) {}
    return '';
}
window.getPortalAccessToken = getPortalAccessToken;

// =========================================================
//  API HELPER (mit Supabase JWT & CSRF-Schutz)
// =========================================================
async function apiFetch(module, paramsOrObj, options) {
    const csrf = getCsrfToken();
    const role = userRole || localStorage.getItem('portal_role') || '';
    const accessToken = await getPortalAccessToken();

    // Standard-Methode bestimmen
    let method = 'GET';
    if (typeof options === 'string') {
        method = options.toUpperCase();
    } else if (options && options.method) {
        method = options.method.toUpperCase();
    }

    const headers = {
        'X-CSRF-Token': csrf,
        'X-User-Role': role,
        'Content-Type': 'application/json'
    };
    if (accessToken) {
        headers['Authorization'] = `Bearer ${accessToken}`;
    }

    let url;
    let fetchOptions = { method: method, headers: headers, cache: 'no-store' };

    const qs = (typeof paramsOrObj === 'string') ? paramsOrObj : new URLSearchParams(paramsOrObj || {}).toString();

    if (method === 'POST') {
        let bodyContent = "";
        const actionParam = (paramsOrObj && typeof paramsOrObj === 'object' && paramsOrObj.action) ? `&action=${encodeURIComponent(paramsOrObj.action)}` : '';
        if (options && typeof options === 'object' && options.body) {
            // Wenn body explizit übergeben wird, hängen wir qs an die URL an
            url = WORKER_URL + "?module=" + module + actionParam + (qs ? "&" + qs : "");
            bodyContent = options.body;
        } else {
            // Ansonsten ist paramsOrObj der Body; action bleibt zur Sicherheit in der URL
            url = WORKER_URL + "?module=" + module + actionParam;
            bodyContent = (typeof paramsOrObj === 'object') ? JSON.stringify(paramsOrObj) : String(paramsOrObj || '');
        }
        fetchOptions.body = bodyContent;
    } else {
        url = WORKER_URL + "?module=" + module + (qs ? "&" + qs : "");
    }

    console.log('📡 apiFetch:', method, url);
    return fetch(url, fetchOptions);
}

// =========================================================
//  LOGIN UI HELPER
// =========================================================
function toggleLoginPasswordVisibility() {
    const pw = document.getElementById('login-pw');
    const icon = document.getElementById('login-pw-toggle-icon');
    if (!pw) return;
    if (pw.type === 'password') {
        pw.type = 'text';
        if (icon) {
            icon.classList.remove('fa-eye');
            icon.classList.add('fa-eye-slash');
        }
    } else {
        pw.type = 'password';
        if (icon) {
            icon.classList.remove('fa-eye-slash');
            icon.classList.add('fa-eye');
        }
    }
}

function setLoginError(msg) {
    const errDiv = document.getElementById('login-error');
    const errText = document.getElementById('login-error-text');
    if (errText) errText.textContent = msg;
    else if (errDiv) errDiv.textContent = msg;
    if (errDiv) errDiv.classList.remove('d-none');
}

function togglePasswordVisibility(inputId, iconId) {
    const inp = document.getElementById(inputId);
    const icon = document.getElementById(iconId);
    if (!inp) return;
    if (inp.type === 'password') {
        inp.type = 'text';
        if (icon) {
            icon.classList.remove('fa-eye');
            icon.classList.add('fa-eye-slash');
        }
    } else {
        inp.type = 'password';
        if (icon) {
            icon.classList.remove('fa-eye-slash');
            icon.classList.add('fa-eye');
        }
    }
}

// =========================================================
//  AUTHENTICATED STATE HELPER
// =========================================================
let _applyAuthInFlight = null;
let _lastUnlockedAuthUid = null;

async function applyAuthenticatedUser(authUser, loginIdentifier, profData, resolvedData) {
    if (_applyAuthInFlight) {
        return _applyAuthInFlight;
    }

    const runApply = async () => {
        const supa = typeof window.getSupabaseClient === 'function' ? window.getSupabaseClient() : null;
        const targetEmail = authUser.email;

        // Rollen ermitteln (JWT app_metadata oder user_roles Tabelle)
        let roles = (authUser.app_metadata && Array.isArray(authUser.app_metadata.roles)) ? authUser.app_metadata.roles : [];
        if (roles.length === 0 && supa) {
            try {
                const { data: rData } = await supa.from('user_roles').select('role').eq('user_id', authUser.id);
                if (rData && rData.length > 0) roles = rData.map(x => x.role);
            } catch (rErr) {
                console.warn("Konnte user_roles nicht abfragen:", rErr);
            }
        }

        let prof = profData;
        if (!prof && supa) {
            try {
                const { data: pList } = await supa.from('admin_profiles')
                    .select('*')
                    .or(`auth_user_id.eq.${authUser.id},email.eq.${targetEmail}`);
                if (pList && pList.length > 0) {
                    if (loginIdentifier) {
                        prof = pList.find(x => x.username && x.username.toLowerCase() === loginIdentifier.toLowerCase())
                            || pList.find(x => x.auth_user_id === authUser.id)
                            || pList[0];
                    } else {
                        prof = pList.find(x => x.auth_user_id === authUser.id) || pList[0];
                    }
                }
            } catch (profErr) {
                console.warn("admin_profiles Suche fehlgeschlagen:", profErr);
            }
        }

        // Falls auth_user_id im Profil noch fehlt: verknüpfen
        if (prof && prof.id && !prof.auth_user_id && authUser.id && supa) {
            supa.from('admin_profiles').update({ auth_user_id: authUser.id }).eq('id', prof.id).then();
        }

        // =========================================================
        //  STRIKTER VORSTAND-GATEKEEPER (SSO-Absicherung)
        // =========================================================
        const BOARD_ROLES = ['admin', 'vorstand', 'kassier', 'aktuar', 'schuetzenmeister', 'jungschuetzenleiter', 'vermieter', 'materialwart'];
        
        // Rollen zusammenführen aus JWT, user_roles UND admin_profiles.role_external
        const combinedRoles = [...roles];
        if (prof && prof.role_external) {
            const extList = prof.role_external.split(',').map(r => r.trim().toLowerCase());
            extList.forEach(r => {
                if (!combinedRoles.map(x => String(x).toLowerCase()).includes(r)) {
                    combinedRoles.push(r);
                }
            });
        }
        if (prof && prof.username === 'admin' && !combinedRoles.map(x => String(x).toLowerCase()).includes('admin')) {
            combinedRoles.push('admin');
        }

        const userRoleList = combinedRoles.map(r => String(r).trim().toLowerCase());
        const hasBoardRole = userRoleList.some(r => BOARD_ROLES.includes(r));
        const hasActiveAdminProfile = Boolean(prof && prof.id && prof.is_active !== false);

        if (!hasBoardRole && !hasActiveAdminProfile) {
            _lastUnlockedAuthUid = null;
            console.warn("⛔ ZUGRIFF VERWEIGERT: Benutzer ist reguläres Vereinsmitglied ohne Vorstandsfunktion.", { email: targetEmail, roles });
            
            // Vorstands-Storage bereinigen
            localStorage.removeItem('portal_user');
            localStorage.removeItem('portal_role');
            localStorage.removeItem('portal_roles');
            localStorage.removeItem('portal_login_id');
            localStorage.removeItem('portal_personnumber');
            localStorage.removeItem('portal_mailadresse');
            localStorage.removeItem('portal_mailanzeige');
            localStorage.removeItem('portal_rolle_extern');
            sessionStorage.removeItem('portal_session_id');

            const errDiv = document.getElementById('login-error');
            const alertMsg = "Zugriff verweigert: Dieses Konto besitzt keine Berechtigung für das Vorstandsportal. Bitte melde dich in der Schützen-App an.";
            if (errDiv) {
                errDiv.textContent = alertMsg;
                errDiv.classList.remove('d-none');
                errDiv.style.display = 'block';
            }
            if (typeof showError === 'function') showError(alertMsg);

            // Nach 2 Sekunden Weiterleitung zur Mitglieder-App
            setTimeout(() => {
                const basePath = window.location.pathname.includes('/vorstand/')
                    ? window.location.pathname.replace(/\/vorstand\/?.*$/, '/')
                    : '/';
                window.location.href = window.location.origin + basePath;
            }, 2200);
            return false;
        }

        window.currentUser = (prof && prof.display_name) || (resolvedData && resolvedData.name) || authUser.email.split('@')[0];
        
        // Gültige Vorstandsrollen filtern
        let validBoardRoles = userRoleList.filter(r => BOARD_ROLES.includes(r));
        if (validBoardRoles.length === 0) validBoardRoles = ['vorstand'];

        // Priorisierung: 'admin' immer an erster Stelle, gefolgt von Fachrollen ('kassier', 'aktuar', etc.), zuletzt 'vorstand'
        validBoardRoles.sort((a, b) => {
            if (a === 'admin') return -1;
            if (b === 'admin') return 1;
            if (a === 'vorstand') return 1;
            if (b === 'vorstand') return -1;
            return a.localeCompare(b);
        });

        window.currentRoles = validBoardRoles;
        window.userRole = window.currentRoles[0] || 'vorstand';
        window.currentRole = window.userRole;

        if (window.AppState) {
            AppState.set('currentUser', window.currentUser);
            AppState.set('currentRoles', window.currentRoles);
            AppState.set('userRole', window.userRole);
        }

        localStorage.setItem('portal_user', window.currentUser);
        localStorage.setItem('portal_role', window.userRole);
        localStorage.setItem('portal_roles', window.currentRoles.join(','));
        localStorage.setItem('portal_login_id', loginIdentifier || targetEmail);
        localStorage.setItem('portal_mailadresse', targetEmail);
        localStorage.setItem('portal_mailanzeige', targetEmail);
        localStorage.setItem('portal_personnumber', (prof && prof.person_number) || (resolvedData && resolvedData.person_number) || '');
        localStorage.setItem('portal_rolle_extern', (prof && prof.role_external) || '');
        localStorage.setItem('portal_strasse', (prof && prof.street) || '');
        localStorage.setItem('portal_plz', (prof && prof.zip) || '');
        localStorage.setItem('portal_ort', (prof && prof.city) || '');
        localStorage.setItem('portal_telefon', (prof && prof.phone) || '');

        // Letzten Login aktualisieren
        if (prof && prof.id && supa) {
            supa.from('admin_profiles').update({ last_login_at: new Date().toISOString() }).eq('id', prof.id).then();
        }

        // Strikter AAL2-Gatekeeper für Konten mit eingerichteter 2FA (SP-2026-003 / SEC-037)
        if (supa && supa.auth && supa.auth.mfa && typeof supa.auth.mfa.getAuthenticatorAssuranceLevel === 'function') {
            try {
                const { data: aalData, error: aalErr } = await supa.auth.mfa.getAuthenticatorAssuranceLevel();
                if (!aalErr && aalData && aalData.nextLevel === 'aal2' && aalData.currentLevel !== 'aal2') {
                    _lastUnlockedAuthUid = null;
                    openMfaVerifyModal({ authUser, loginIdentifier, profData: prof, resolvedData });
                    return false;
                }
            } catch (aalEx) {
                console.warn("AAL-Prüfung fehlgeschlagen:", aalEx);
            }
        }

        _lastUnlockedAuthUid = authUser?.id || null;
        if (typeof showApp === 'function') showApp();
        if (typeof pingPresence === 'function') pingPresence();
        startPortalIdleMonitor();
        return true;
    };

    _applyAuthInFlight = runApply().finally(() => {
        _applyAuthInFlight = null;
    });
    return _applyAuthInFlight;
}

// =========================================================
//  TOTP-2FA VERIFIKATION & VERWALTUNG (SEC-037)
// =========================================================
let _pendingMfaContext = null;
let _pendingMfaFactorId = null;
let _pendingEnrollFactorId = null;

async function openMfaVerifyModal(ctx) {
    _pendingMfaContext = ctx;
    const modalEl = document.getElementById('mfa-verify-modal');
    const codeInput = document.getElementById('mfa-verify-code');
    const alertDiv = document.getElementById('mfa-verify-alert');
    if (alertDiv) { alertDiv.className = 'alert d-none py-2 px-3 small mb-3'; alertDiv.textContent = ''; }
    if (codeInput) codeInput.value = '';

    const supa = typeof window.getSupabaseClient === 'function' ? window.getSupabaseClient() : null;
    if (supa && supa.auth && supa.auth.mfa) {
        try {
            const { data: factorsData } = await supa.auth.mfa.listFactors();
            const verifiedTotp = (factorsData?.totp || []).find(f => f.status === 'verified');
            _pendingMfaFactorId = verifiedTotp?.id || null;
        } catch (_) {
            _pendingMfaFactorId = null;
        }
    }

    if (modalEl && typeof bootstrap !== 'undefined' && bootstrap.Modal) {
        bootstrap.Modal.getOrCreateInstance(modalEl).show();
        setTimeout(() => codeInput?.focus(), 250);
    }
}

async function submitMfaVerify(e) {
    if (e && e.preventDefault) e.preventDefault();
    const code = (document.getElementById('mfa-verify-code')?.value || '').replace(/\s+/g, '');
    const alertDiv = document.getElementById('mfa-verify-alert');
    const supa = typeof window.getSupabaseClient === 'function' ? window.getSupabaseClient() : null;

    if (!/^[0-9]{6}$/.test(code)) {
        if (alertDiv) {
            alertDiv.className = 'alert alert-danger py-2 px-3 small mb-3';
            alertDiv.textContent = 'Bitte gib einen gültigen 6-stelligen Code ein.';
        }
        return;
    }
    if (!supa || !supa.auth || !supa.auth.mfa) {
        showError('Supabase MFA-Dienst nicht verfügbar.');
        return;
    }

    const runVerify = async () => {
        try {
            let factorId = _pendingMfaFactorId;
            if (!factorId) {
                const { data: factorsData, error: listErr } = await supa.auth.mfa.listFactors();
                if (listErr) throw listErr;
                const verifiedTotp = (factorsData?.totp || []).find(f => f.status === 'verified');
                factorId = verifiedTotp?.id || null;
            }
            if (!factorId) {
                throw new Error('Kein aktiver Authenticator-Faktor gefunden. Bitte melde dich erneut an.');
            }

            const { error: verifyErr } = await supa.auth.mfa.challengeAndVerify({ factorId, code });
            if (verifyErr) throw verifyErr;

            const modalEl = document.getElementById('mfa-verify-modal');
            if (modalEl && typeof bootstrap !== 'undefined' && bootstrap.Modal) {
                bootstrap.Modal.getInstance(modalEl)?.hide();
            }

            const ctx = _pendingMfaContext;
            _pendingMfaContext = null;
            _pendingMfaFactorId = null;

            const { data: userRes } = await supa.auth.getUser();
            const freshUser = userRes?.user || ctx?.authUser;
            if (freshUser) {
                const ok = await applyAuthenticatedUser(freshUser, ctx?.loginIdentifier, ctx?.profData, ctx?.resolvedData);
                if (ok && typeof showSuccess === 'function') {
                    showSuccess('Willkommen, ' + window.currentUser + '! (2FA bestätigt)');
                }
            }
        } catch (err) {
            if (alertDiv) {
                alertDiv.className = 'alert alert-danger py-2 px-3 small mb-3';
                alertDiv.textContent = 'Ungültiger Code oder abgelaufene Challenge. Bitte prüfe deine Authenticator-App und versuche es erneut.';
            }
            const codeInput = document.getElementById('mfa-verify-code');
            if (codeInput) { codeInput.value = ''; codeInput.focus(); }
        }
    };

    if (window.UIButtonKit && typeof window.UIButtonKit.withLoading === 'function') {
        await window.UIButtonKit.withLoading('#btn-mfa-verify-submit', runVerify);
    } else {
        await runVerify();
    }
}
window.submitMfaVerify = submitMfaVerify;

async function cancelMfaVerify() {
    _pendingMfaContext = null;
    _pendingMfaFactorId = null;
    _lastUnlockedAuthUid = null;
    const modalEl = document.getElementById('mfa-verify-modal');
    if (modalEl && typeof bootstrap !== 'undefined' && bootstrap.Modal) {
        bootstrap.Modal.getInstance(modalEl)?.hide();
    }
    const supa = typeof window.getSupabaseClient === 'function' ? window.getSupabaseClient() : null;
    await signOutSupabaseWithTimeout(supa, 2500);
    clearAllClubLocalSessionStorage();
}
window.cancelMfaVerify = cancelMfaVerify;

// =========================================================
//  VORSTANDSPORTAL IDLE-TIMEOUT (90 MIN. MIT 2 MIN. WARNUNG)
// =========================================================
const PORTAL_IDLE_TIMEOUT_MS = 90 * 60 * 1000;
const PORTAL_IDLE_WARN_BEFORE_MS = 2 * 60 * 1000;
let _portalIdleLastActivity = Date.now();
let _portalIdleCheckTimer = null;
let _portalIdleThrottleTs = 0;
let _portalIdleListenersBound = false;

function hidePortalIdleWarning() {
    const banner = document.getElementById('portal-idle-warning-banner');
    if (banner) banner.classList.add('d-none');
}

function resetPortalIdleActivity(force = false) {
    const now = Date.now();
    if (!force && now - _portalIdleThrottleTs < 30000) return;
    _portalIdleThrottleTs = now;
    _portalIdleLastActivity = now;
    hidePortalIdleWarning();
}

function extendPortalSessionFromIdleBanner() {
    resetPortalIdleActivity(true);
    if (typeof showSuccess === 'function') {
        showSuccess('Sitzung wurde verlängert.');
    }
}
window.extendPortalSessionFromIdleBanner = extendPortalSessionFromIdleBanner;

function stopPortalIdleMonitor() {
    if (_portalIdleCheckTimer) {
        clearInterval(_portalIdleCheckTimer);
        _portalIdleCheckTimer = null;
    }
    hidePortalIdleWarning();
}

function startPortalIdleMonitor() {
    _portalIdleLastActivity = Date.now();
    hidePortalIdleWarning();

    if (!_portalIdleListenersBound) {
        const onUserActivity = () => resetPortalIdleActivity(false);
        ['pointerdown', 'keydown', 'scroll', 'touchstart'].forEach((evt) => {
            window.addEventListener(evt, onUserActivity, { passive: true });
        });
        _portalIdleListenersBound = true;
    }

    if (_portalIdleCheckTimer) clearInterval(_portalIdleCheckTimer);
    _portalIdleCheckTimer = setInterval(() => {
        const appScreen = document.getElementById('app-screen');
        if (!appScreen || appScreen.classList.contains('d-none')) return;

        const elapsed = Date.now() - _portalIdleLastActivity;
        const remaining = PORTAL_IDLE_TIMEOUT_MS - elapsed;
        if (remaining <= 0) {
            stopPortalIdleMonitor();
            doLogout();
            return;
        }
        if (remaining <= PORTAL_IDLE_WARN_BEFORE_MS) {
            const banner = document.getElementById('portal-idle-warning-banner');
            const cd = document.getElementById('portal-idle-countdown');
            if (cd) {
                const totalSec = Math.ceil(remaining / 1000);
                const mins = String(Math.floor(totalSec / 60)).padStart(2, '0');
                const secs = String(totalSec % 60).padStart(2, '0');
                cd.textContent = `${mins}:${secs}`;
            }
            if (banner) banner.classList.remove('d-none');
        }
    }, 1000);
}

// =========================================================
//  MODALS & PASSWORT-RESET / MAGIC-LINK
// =========================================================
function openForgotPasswordModal() {
    const alertDiv = document.getElementById('forgot-pw-alert');
    if (alertDiv) alertDiv.classList.add('d-none');
    const existingVal = (document.getElementById('login-user')?.value || '').trim();
    const input = document.getElementById('forgot-pw-input');
    if (input && existingVal) input.value = existingVal;

    const modalEl = document.getElementById('forgot-password-modal');
    if (modalEl) {
        if (typeof bootstrap !== 'undefined' && bootstrap.Modal) {
            const modal = bootstrap.Modal.getOrCreateInstance(modalEl);
            modal.show();
        } else {
            modalEl.classList.add('show');
            modalEl.style.display = 'block';
        }
        setTimeout(() => input?.focus(), 300);
    }
}
window.openForgotPasswordModal = openForgotPasswordModal;

function openMagicLinkModal() {
    const alertDiv = document.getElementById('magic-link-alert');
    if (alertDiv) alertDiv.classList.add('d-none');
    const existingVal = (document.getElementById('login-user')?.value || '').trim();
    const input = document.getElementById('magic-link-input');
    if (input && existingVal) input.value = existingVal;

    const modalEl = document.getElementById('magic-link-modal');
    if (modalEl) {
        const cancelBtn = document.getElementById('btn-magic-link-cancel');
        if (cancelBtn) {
            cancelBtn.textContent = 'Abbrechen';
            cancelBtn.className = 'btn btn-light py-2 text-muted small';
        }
        const submitBtn = document.getElementById('btn-magic-link-submit');
        if (submitBtn) {
            submitBtn.classList.remove('d-none');
            submitBtn.disabled = false;
            submitBtn.innerHTML = '<i class="fas fa-magic me-1"></i> Anmelde-Link senden';
        }

        if (typeof bootstrap !== 'undefined' && bootstrap.Modal) {
            const modal = bootstrap.Modal.getOrCreateInstance(modalEl);
            modal.show();
        } else {
            modalEl.classList.add('show');
            modalEl.style.display = 'block';
        }
        setTimeout(() => input?.focus(), 300);
    }
}
window.openMagicLinkModal = openMagicLinkModal;

function openRecoveryPasswordModal() {
    const alertDiv = document.getElementById('recovery-alert');
    if (alertDiv) alertDiv.classList.add('d-none');
    const modalEl = document.getElementById('recovery-password-modal');
    if (modalEl) {
        if (typeof bootstrap !== 'undefined' && bootstrap.Modal) {
            const modal = bootstrap.Modal.getOrCreateInstance(modalEl);
            modal.show();
        } else {
            modalEl.classList.add('show');
            modalEl.style.display = 'block';
        }
    }
}
window.openRecoveryPasswordModal = openRecoveryPasswordModal;

async function submitForgotPassword(e) {
    if (e && e.preventDefault) e.preventDefault();
    const inputVal = (document.getElementById('forgot-pw-input')?.value || '').trim();
    const btn = document.getElementById('btn-forgot-pw-submit');
    const alertDiv = document.getElementById('forgot-pw-alert');

    if (!inputVal) {
        if (alertDiv) {
            alertDiv.className = 'alert alert-danger py-2 px-3 small mb-3';
            alertDiv.textContent = 'Bitte Benutzername oder E-Mail eingeben.';
            alertDiv.classList.remove('d-none');
        }
        return;
    }

    const supa = typeof window.getSupabaseClient === 'function' ? window.getSupabaseClient() : null;
    if (!supa || !supa.auth) {
        showError("Supabase Auth ist nicht verfügbar.");
        return;
    }

    if (btn) {
        btn.disabled = true;
        btn.innerHTML = '<span class="spinner-border spinner-border-sm me-2"></span>Prüfe & sende...';
    }

    try {
        let targetEmail = null;

        // 1. Zuerst via RPC auflösen (Username / SSV-Nummer / Mail)
        try {
            const { data: res } = await supa.rpc('resolve_login_identifier', { p_identifier: inputVal });
            if (res && res.success && res.type === 'admin' && res.email) {
                targetEmail = res.email;
            }
        } catch (rpcEx) {
            console.warn("Identifier resolution failed:", rpcEx);
        }

        // 2. Falls noch nicht gefunden und Eingabe eine E-Mail ist: strikt in admin_profiles prüfen
        if (!targetEmail && inputVal.includes('@')) {
            const { data: apList } = await supa.from('admin_profiles')
                .select('email')
                .ilike('email', inputVal.trim())
                .limit(1);
            if (apList && apList.length > 0) {
                targetEmail = apList[0].email;
            }
        }

        if (!targetEmail) {
            throw new Error(`Keine hinterlegte Vorstands-E-Mail-Adresse für «${inputVal}» gefunden. Bitte die für das Vorstandsportal registrierte Adresse eingeben.`);
        }

        const basePath = window.location.pathname.includes('/vorstand')
            ? window.location.pathname.replace(/\/vorstand\/?.*$/, '/vorstand/index.html')
            : '/vorstand/index.html';
        const redirectUrl = window.location.origin + basePath + '?portal=vorstand';
        const { error: resetErr } = await supa.auth.resetPasswordForEmail(targetEmail, {
            redirectTo: redirectUrl
        });

        if (resetErr) throw resetErr;

        // Audit-Log in public.mail_logs via SECURITY DEFINER RPC (Single Source of Truth / Postausgang)
        try {
            await supa.rpc('log_auth_mail_event', {
                p_event_type: 'pwd_reset',
                p_recipient_email: targetEmail,
                p_recipient_name: inputVal,
                p_record_id: 'pwd_reset_' + Date.now()
            });
        } catch (logErr) {
            console.warn("Konnte mail_logs nicht aktualisieren:", logErr);
        }

        if (alertDiv) {
            alertDiv.className = 'alert alert-success py-2.5 px-3 small mb-3';
            alertDiv.innerHTML = `<i class="fas fa-check-circle me-1"></i> Ein Reset-Link wurde erfolgreich an <strong>${escapeHtml(targetEmail)}</strong> gesendet!<br><span class="mt-1 d-block">Bitte prüfe deinen Posteingang sowie den <strong>Spam-/Junk-Ordner</strong>.</span><small class="text-muted d-block mt-1"><i class="fas fa-paper-plane me-1"></i>Vorgang im System-Postausgang (Mail-Log) erfasst.</small>`;
            alertDiv.classList.remove('d-none');
        }
        if (btn) btn.classList.add('d-none');
    } catch (err) {
        console.error("Fehler bei submitForgotPassword:", err);
        let msg = err.message || 'Fehler beim Versenden des Links.';
        if (msg.includes('Error sending confirmation email') || msg.includes('unexpected_failure')) {
            msg = 'Der E-Mail-Dienst (GoTrue SMTP) auf der Supabase-Instanz konnte die Nachricht nicht versenden. Bitte mit Benutzername und Passwort anmelden oder den Server-Admin bezüglich SMTP kontaktieren.';
        } else if (msg.includes('over_email_send_rate_limit')) {
            msg = 'Aus Sicherheitsgründen kann nur eine Anfrage pro Minute gesendet werden. Bitte warte kurz vor einem erneuten Versuch.';
        }
        if (alertDiv) {
            alertDiv.className = 'alert alert-danger py-2 px-3 small mb-3';
            alertDiv.textContent = msg;
            alertDiv.classList.remove('d-none');
        }
    } finally {
        if (btn && !alertDiv?.classList.contains('alert-success')) {
            btn.disabled = false;
            btn.innerHTML = '<i class="fas fa-paper-plane me-1"></i> Reset-Link anfordern';
        }
    }
}

async function submitMagicLink(e) {
    if (e && e.preventDefault) e.preventDefault();
    const inputVal = (document.getElementById('magic-link-input')?.value || '').trim();
    const btn = document.getElementById('btn-magic-link-submit');
    const alertDiv = document.getElementById('magic-link-alert');

    if (!inputVal) {
        if (alertDiv) {
            alertDiv.className = 'alert alert-danger py-2 px-3 small mb-3';
            alertDiv.textContent = 'Bitte Benutzername oder E-Mail eingeben.';
            alertDiv.classList.remove('d-none');
        }
        return;
    }

    const supa = typeof window.getSupabaseClient === 'function' ? window.getSupabaseClient() : null;
    if (!supa || !supa.auth) {
        showError("Supabase Auth ist nicht verfügbar.");
        return;
    }

    if (btn) {
        btn.disabled = true;
        btn.innerHTML = '<span class="spinner-border spinner-border-sm me-2"></span>Sende Anmelde-Link...';
    }

    try {
        let targetEmail = null;

        // 1. Zuerst via RPC auflösen (Username / SSV-Nummer / Mail)
        try {
            const { data: res } = await supa.rpc('resolve_login_identifier', { p_identifier: inputVal });
            if (res && res.success) {
                if (res.type === 'admin' && res.email) {
                    targetEmail = res.email;
                } else if (res.type === 'member') {
                    throw new Error(`«${res.name || inputVal}» ist als Vereinsmitglied registriert. Das Vorstandsportal ist ausschliesslich dem Vorstand vorbehalten. Bitte nutze die Schützen-App.`);
                }
            }
        } catch (rpcEx) {
            if (rpcEx.message && rpcEx.message.includes('Vereinsmitglied')) {
                throw rpcEx;
            }
            console.warn("Identifier resolution failed:", rpcEx);
        }

        // 2. Falls noch nicht gefunden und Eingabe eine E-Mail ist: strikt in admin_profiles prüfen
        if (!targetEmail && inputVal.includes('@')) {
            const { data: apList } = await supa.from('admin_profiles')
                .select('email')
                .ilike('email', inputVal.trim())
                .limit(1);
            if (apList && apList.length > 0) {
                targetEmail = apList[0].email;
            }
        }

        if (!targetEmail) {
            throw new Error(`Keine hinterlegte Vorstands-E-Mail-Adresse für «${inputVal}» gefunden. Bitte die für das Vorstandsportal registrierte Adresse eingeben.`);
        }

        const basePath = window.location.pathname.includes('/vorstand')
            ? window.location.pathname.replace(/\/vorstand\/?.*$/, '/vorstand/index.html')
            : '/vorstand/index.html';
        const redirectUrl = window.location.origin + basePath + '?portal=vorstand';
        const { error: otpErr } = await supa.auth.signInWithOtp({
            email: targetEmail,
            options: {
                emailRedirectTo: redirectUrl,
                shouldCreateUser: false
            }
        });

        if (otpErr) throw otpErr;

        // Audit-Log in public.mail_logs via SECURITY DEFINER RPC (Single Source of Truth / Postausgang)
        try {
            await supa.rpc('log_auth_mail_event', {
                p_event_type: 'magic_link',
                p_recipient_email: targetEmail,
                p_recipient_name: inputVal,
                p_record_id: 'magic_link_' + Date.now()
            });
        } catch (logErr) {
            console.warn("Konnte mail_logs nicht aktualisieren:", logErr);
        }

        if (alertDiv) {
            alertDiv.className = 'alert alert-success py-2.5 px-3 small mb-3';
            alertDiv.innerHTML = `<i class="fas fa-check-circle me-1"></i> Der Anmelde-Link wurde an <strong>${escapeHtml(targetEmail)}</strong> gesendet!<br><span class="mt-1 d-block">Klicke in der E-Mail auf den Link, um dich sofort anzumelden (bitte auch <strong>Spam-/Junk-Ordner</strong> prüfen).</span><small class="text-muted d-block mt-1"><i class="fas fa-paper-plane me-1"></i>Vorgang im System-Postausgang (Mail-Log) erfasst.</small>`;
            alertDiv.classList.remove('d-none');
        }
        if (btn) btn.classList.add('d-none');
        const cancelBtn = document.getElementById('btn-magic-link-cancel');
        if (cancelBtn) {
            cancelBtn.textContent = 'OK';
            cancelBtn.className = 'btn btn-primary py-2.5 fw-bold rounded-3 shadow-sm';
        }
    } catch (err) {
        console.error("Fehler bei submitMagicLink:", err);
        let msg = err.message || 'Fehler beim Versenden des Anmelde-Links.';
        if (msg.includes('Error sending confirmation email') || msg.includes('unexpected_failure')) {
            msg = 'Der E-Mail-Dienst (GoTrue SMTP) auf der Supabase-Instanz konnte die Nachricht nicht versenden. Bitte mit Benutzername und Passwort anmelden oder den Server-Admin bezüglich SMTP kontaktieren.';
        } else if (msg.includes('Signups not allowed for otp') || msg.includes('otp_disabled')) {
            msg = 'Für diese Vorstands-E-Mail existiert noch kein aktives Supabase-Auth-Konto. Bitte zuerst mit Benutzername und Passwort anmelden.';
        } else if (msg.includes('over_email_send_rate_limit')) {
            msg = 'Aus Sicherheitsgründen kann nur eine Anfrage pro Minute gesendet werden. Bitte warte kurz vor einem erneuten Versuch.';
        }
        if (alertDiv) {
            alertDiv.className = 'alert alert-danger py-2 px-3 small mb-3';
            alertDiv.textContent = msg;
            alertDiv.classList.remove('d-none');
        }
    } finally {
        if (btn && !alertDiv?.classList.contains('alert-success')) {
            btn.disabled = false;
            btn.innerHTML = '<i class="fas fa-magic me-1"></i> Anmelde-Link senden';
        }
    }
}

async function submitRecoveryPassword(e) {
    if (e && e.preventDefault) e.preventDefault();
    const newPw = (document.getElementById('recovery-new-pw')?.value || '').trim();
    const confirmPw = (document.getElementById('recovery-confirm-pw')?.value || '').trim();
    const btn = document.getElementById('btn-recovery-submit');
    const alertDiv = document.getElementById('recovery-alert');

    if (newPw.length < 6) {
        if (alertDiv) {
            alertDiv.className = 'alert alert-danger py-2 px-3 small mb-3';
            alertDiv.textContent = 'Das Passwort muss mindestens 6 Zeichen lang sein.';
            alertDiv.classList.remove('d-none');
        }
        return;
    }

    if (newPw !== confirmPw) {
        if (alertDiv) {
            alertDiv.className = 'alert alert-danger py-2 px-3 small mb-3';
            alertDiv.textContent = 'Die Passwörter stimmen nicht überein.';
            alertDiv.classList.remove('d-none');
        }
        return;
    }

    const supa = typeof window.getSupabaseClient === 'function' ? window.getSupabaseClient() : null;
    if (!supa || !supa.auth) {
        showError("Supabase Auth nicht verfügbar.");
        return;
    }

    if (btn) {
        btn.disabled = true;
        btn.innerHTML = '<span class="spinner-border spinner-border-sm me-2"></span>Speichere neues Passwort...';
    }

    try {
        const { data: updateData, error: updateErr } = await supa.auth.updateUser({
            password: newPw
        });

        if (updateErr) throw updateErr;

        if (alertDiv) {
            alertDiv.className = 'alert alert-success py-2 px-3 small mb-3';
            alertDiv.innerHTML = '<i class="fas fa-check-circle me-1"></i> Passwort erfolgreich geändert! Du wirst angemeldet...';
            alertDiv.classList.remove('d-none');
        }

        setTimeout(async () => {
            const modalEl = document.getElementById('recovery-password-modal');
            if (modalEl) {
                const modal = bootstrap.Modal.getInstance(modalEl);
                if (modal) modal.hide();
            }

            if (updateData && updateData.user) {
                await applyAuthenticatedUser(updateData.user, updateData.user.email);
                showSuccess("Willkommen zurück! Passwort wurde erfolgreich aktualisiert.");
            } else {
                location.reload();
            }
        }, 1200);

    } catch (err) {
        console.error("Fehler bei submitRecoveryPassword:", err);
        if (alertDiv) {
            alertDiv.className = 'alert alert-danger py-2 px-3 small mb-3';
            alertDiv.textContent = err.message || 'Passwort-Aktualisierung fehlgeschlagen.';
            alertDiv.classList.remove('d-none');
        }
        if (btn) {
            btn.disabled = false;
            btn.innerHTML = '<i class="fas fa-check-circle me-1"></i> Passwort speichern & anmelden';
        }
    }
}

// === LOGIN / LOGOUT (Supabase Native Auth Integration) ===
let isLoggingIn = false;
async function doLogin() {
    if (isLoggingIn) return;
    const u = (document.getElementById('login-user')?.value || '').trim();
    const p = (document.getElementById('login-pw')?.value || '').trim();
    const btn = document.getElementById('btn-login-submit') || document.querySelector('button[onclick="doLogin()"]');
    const errDiv = document.getElementById('login-error');
    
    if (!u || !p) {
        setLoginError("Bitte Benutzername/E-Mail und Passwort eingeben.");
        return;
    }
    
    isLoggingIn = true;
    if (btn) {
        btn.disabled = true;
        btn.innerHTML = '<span class="spinner-border spinner-border-sm me-2" role="status" aria-hidden="true"></span>Prüfe Anmeldung...';
    }
    if (errDiv) errDiv.classList.add('d-none');

    try {
        const supa = typeof window.getSupabaseClient === 'function' ? window.getSupabaseClient() : null;
        if (!supa || !supa.auth) {
            throw new Error("Supabase Auth-Dienst ist momentan nicht erreichbar.");
        }

        console.log("🔐 Starte Supabase Auth-Check für:", u);
        let targetEmail = u.includes('@') ? u : null;
        let resolvedData = null;

        // Identifikator auflösen (Username / SSV-PersonNumber / PIN -> E-Mail)
        try {
            const { data: res, error: rpcErr } = await supa.rpc('resolve_login_identifier', { p_identifier: u });
            if (!rpcErr && res && res.success && res.email) {
                targetEmail = res.email;
                resolvedData = res;
                console.log("✅ Identifikator aufgelöst zu Auth-E-Mail:", targetEmail);
            }
        } catch (rpcEx) {
            console.warn("⚠️ Identifier RPC fehlgeschlagen, versuche Direktanmeldung:", rpcEx.message);
        }

        if (!targetEmail) {
            setLoginError("Anmeldung fehlgeschlagen: Benutzername oder E-Mail nicht gefunden.");
            showError("Benutzername oder E-Mail nicht gefunden.");
            const userInput = document.getElementById('login-user');
            if (userInput) {
                userInput.focus();
                userInput.select();
            }
            return;
        }

        if (resolvedData && resolvedData.type === 'member') {
            const memberMsg = `«${resolvedData.name || u}» ist als Vereinsmitglied registriert. Das Vorstandsportal ist ausschliesslich dem Vorstand vorbehalten. Bitte nutze die Schützen-App.`;
            setLoginError(memberMsg);
            showError("Keine Berechtigung für das Vorstandsportal.");
            return;
        }

        const { data: authData, error: authErr } = await supa.auth.signInWithPassword({
            email: targetEmail,
            password: p
        });

        if (!authErr && authData && authData.user) {
            console.log("✅ Supabase Auth erfolgreich:", authData.user.email);
            const unlocked = await applyAuthenticatedUser(authData.user, u, null, resolvedData);
            if (unlocked) {
                showSuccess('Willkommen, ' + window.currentUser + '! (Supabase Auth)');
            }
        } else {
            console.warn("ℹ️ Supabase Auth Passwort-Check ergab:", authErr ? authErr.message : "Keine Session");
            let errorMsg = "Login fehlgeschlagen: Passwort oder Benutzername ungültig.";
            if (authErr && authErr.message && authErr.message.includes('Email not confirmed')) {
                errorMsg = "E-Mail-Adresse wurde noch nicht bestätigt. Bitte Posteingang prüfen.";
            }
            setLoginError(errorMsg);
            showError(errorMsg);
            const pwInput = document.getElementById('login-pw');
            if (pwInput) {
                pwInput.value = '';
                pwInput.focus();
            }
        }
    } catch (e) {
        console.error("❌ Login-Verbindungsfehler:", e);
        setLoginError("Verbindungsfehler: " + e.message);
        showError("Verbindungsfehler: " + e.message);
    } finally {
        isLoggingIn = false;
        if (btn) {
            btn.disabled = false;
            btn.innerHTML = '<i class="fas fa-sign-in-alt me-1"></i> Anmelden';
        }
    }
}

function clearAllClubLocalSessionStorage() {
    const exactKeys = [
        'sportschuetzen_user',
        'sm_member_session',
        'sportschuetzen_pid',
        'sb-supabase-muhen-auth-token',
        'archiv_ai_token',
        'archiv_ai_endpoint',
        'archiv_ai_model',
        'mr_active_transcripts',
        'mr_session_meta',
        'mr_speakers',
        'sportschuetzen_members_cache',
        'sportschuetzen_termine_cache',
        'bh_bank_rules',
        'bh_processed_camt_msgids',
        'bh_cost_allocations',
        'bh_kontenrahmen'
    ];
    exactKeys.forEach((k) => {
        try { localStorage.removeItem(k); } catch (_) {}
    });
    try {
        const prefixes = ['portal_', 'sb-', 'bh_', 'mr_', 'archiv_ai_', 'sportschuetzen_'];
        Object.keys(localStorage).forEach((k) => {
            if (prefixes.some((p) => k.startsWith(p))) {
                localStorage.removeItem(k);
            }
        });
    } catch (_) {}
    try { sessionStorage.clear(); } catch (_) {}
}

async function logoutOneSignalWithTimeout(timeoutMs = 1500) {
    if (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') return;
    window.OneSignalDeferred = window.OneSignalDeferred || [];
    await Promise.race([
        new Promise((resolve) => {
            window.OneSignalDeferred.push(async function(OneSignal) {
                try {
                    if (OneSignal && typeof OneSignal.logout === 'function') {
                        await OneSignal.logout();
                    }
                } catch (_) {}
                resolve();
            });
        }),
        new Promise((resolve) => setTimeout(resolve, timeoutMs))
    ]);
}

async function signOutSupabaseWithTimeout(supa, timeoutMs = 2500) {
    if (!supa || !supa.auth || typeof supa.auth.signOut !== 'function') return;
    await Promise.race([
        supa.auth.signOut().catch((err) => {
            console.warn("Fehler bei Supabase signOut:", err);
        }),
        new Promise((resolve) => setTimeout(resolve, timeoutMs))
    ]);
}

async function doLogout() {
    stopPortalIdleMonitor();
    _lastUnlockedAuthUid = null;
    const supa = typeof window.getSupabaseClient === 'function' ? window.getSupabaseClient() : null;
    await signOutSupabaseWithTimeout(supa, 2500);
    await logoutOneSignalWithTimeout();
    clearAllClubLocalSessionStorage();
    csrfToken = null;
    currentRoles = [];
    if (window.Perms) window.Perms.reset();
    if ('clearAppBadge' in navigator) {
        try { navigator.clearAppBadge().catch(() => {}); } catch(_) {}
    }
    location.reload();
}

// Supabase Session Auto-Restore & Auth Event Listener
(async function initSupabaseAuthListener() {
    try {
        const setupAuth = async () => {
            const supa = typeof window.getSupabaseClient === 'function' ? window.getSupabaseClient() : null;
            if (!supa || !supa.auth) return;

            // 1. URL Hash prüfen (z.B. type=recovery, type=signup oder type=invite von Supabase Auth)
            const hash = window.location.hash || '';
            if (hash.includes('type=recovery') || hash.includes('type=signup') || hash.includes('type=invite')) {
                console.log("🔑 Recovery/Signup/Invite-Token im URL-Hash erkannt!");
                setTimeout(() => openRecoveryPasswordModal(), 300);
            }

            // 2. Auth State Listener (synchron halten, um GoTrue Web-Lock-Deadlocks zu verhindern)
            supa.auth.onAuthStateChange((event, session) => {
                console.log("🔔 Supabase Auth Event:", event);
                if (event === 'PASSWORD_RECOVERY') {
                    console.log("🔑 PASSWORD_RECOVERY Event ausgelöst!");
                    setTimeout(() => openRecoveryPasswordModal(), 0);
                } else if (event === 'SIGNED_IN' && session && session.user) {
                    console.log("✨ Anmeldung via Auth Event:", session.user.email);
                    const signedInUser = session.user;
                    setTimeout(() => {
                        if (isLoggingIn) return;
                        const appScreen = document.getElementById('app-screen');
                        if (_lastUnlockedAuthUid === signedInUser.id && appScreen && !appScreen.classList.contains('d-none')) {
                            return;
                        }
                        applyAuthenticatedUser(
                            signedInUser,
                            localStorage.getItem('portal_login_id') || signedInUser.email
                        ).catch((err) => console.warn("Fehler bei Auth-Event-Verarbeitung:", err));
                    }, 0);
                } else if (event === 'SIGNED_OUT') {
                    _lastUnlockedAuthUid = null;
                    console.log("🚪 Abgemeldet via Supabase Auth");
                }
            });

            // 3. Bestehende Session beim Seitenstart prüfen
            const { data } = await supa.auth.getSession();
            if (data && data.session && data.session.user) {
                const user = data.session.user;
                const appScreen = document.getElementById('app-screen');
                if (!isLoggingIn && !(_lastUnlockedAuthUid === user.id && appScreen && !appScreen.classList.contains('d-none'))) {
                    console.log("🔄 Supabase Session wiederhergestellt für:", user.email);
                    await applyAuthenticatedUser(user, localStorage.getItem('portal_login_id') || user.email);
                }
            }
        };

        if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', setupAuth);
        } else {
            setTimeout(setupAuth, 400);
        }
    } catch (e) {
        console.warn("Auth Listener Check fehlgeschlagen:", e);
    }
})();

// =========================================================
//  MEIN PROFIL & ABSENDERDATEN
// =========================================================
window.openMyProfileModal = async function() {
    const modalEl = document.getElementById('my-profile-modal');
    if (!modalEl) return;

    const alertEl = document.getElementById('mp-alert');
    if (alertEl) { alertEl.className = 'alert d-none'; alertEl.textContent = ''; }

    const supa = typeof window.getSupabaseClient === 'function' ? window.getSupabaseClient() : null;
    let prof = null;

    if (supa) {
        try {
            const { data, error } = await supa.rpc('get_my_profile');
            if (!error && data && data.success && data.profile) {
                prof = data.profile;
            }
        } catch (err) {
            console.warn("Fehler beim Laden von get_my_profile:", err);
        }
    }

    // Fallback auf LocalStorage / bisherige Daten
    const displayName = prof?.display_name || localStorage.getItem('portal_user') || '';
    const username = prof?.username || localStorage.getItem('portal_login_id') || 'benutzer';
    const roleExternal = prof?.role_external || localStorage.getItem('portal_rolle_extern') || '';
    const personNumber = prof?.person_number || localStorage.getItem('portal_personnumber') || '';
    const street = prof?.street || localStorage.getItem('portal_strasse') || '';
    const zip = prof?.zip || localStorage.getItem('portal_plz') || '';
    const city = prof?.city || localStorage.getItem('portal_ort') || '';
    const phone = prof?.phone || localStorage.getItem('portal_telefon') || '';
    const email = prof?.email || localStorage.getItem('portal_mailadresse') || '';

    const badgeUser = document.getElementById('mp-username-badge');
    if (badgeUser) badgeUser.textContent = `@${username}`;

    const inputName = document.getElementById('mp-display-name');
    if (inputName) inputName.value = displayName;

    const inputRole = document.getElementById('mp-role-external');
    if (inputRole) inputRole.value = roleExternal;

    const inputPN = document.getElementById('mp-person-number');
    if (inputPN) inputPN.value = personNumber;

    const inputStreet = document.getElementById('mp-street');
    if (inputStreet) inputStreet.value = street;

    const inputZip = document.getElementById('mp-zip');
    if (inputZip) inputZip.value = zip;

    const inputCity = document.getElementById('mp-city');
    if (inputCity) inputCity.value = city;

    const inputPhone = document.getElementById('mp-phone');
    if (inputPhone) inputPhone.value = phone;

    const inputEmail = document.getElementById('mp-email');
    if (inputEmail) inputEmail.value = email;

    const statusBadge = document.getElementById('mp-member-status-badge');
    if (statusBadge) {
        if (personNumber) {
            statusBadge.className = 'badge bg-success-subtle text-success border border-success-subtle small';
            statusBadge.innerHTML = `<i class="fas fa-check-circle me-1"></i>Verknüpft (Nr. ${personNumber})`;
        } else {
            statusBadge.className = 'badge bg-light text-secondary border small';
            statusBadge.textContent = 'Nicht verknüpft';
        }
    }

    const modal = bootstrap.Modal.getOrCreateInstance(modalEl);
    modal.show();
    loadMyProfileMfaStatus();
};

async function loadMyProfileMfaStatus() {
    const badge = document.getElementById('mp-mfa-status-badge');
    const actionsEl = document.getElementById('mp-mfa-actions');
    const enrollBox = document.getElementById('mp-mfa-enroll-box');
    const alertEl = document.getElementById('mp-mfa-alert');
    if (alertEl) { alertEl.className = 'alert d-none py-2 px-3 small mb-2'; alertEl.textContent = ''; }
    if (enrollBox) enrollBox.classList.add('d-none');
    if (!badge || !actionsEl) return;

    const supa = typeof window.getSupabaseClient === 'function' ? window.getSupabaseClient() : null;
    if (!supa || !supa.auth || !supa.auth.mfa) {
        badge.className = 'badge bg-secondary-subtle text-secondary border small';
        badge.textContent = 'Nicht verfügbar';
        actionsEl.innerHTML = '';
        return;
    }

    try {
        const { data, error } = await supa.auth.mfa.listFactors();
        if (error) throw error;
        const verifiedFactors = (data?.totp || []).filter(f => f.status === 'verified');

        if (verifiedFactors.length > 0) {
            const factor = verifiedFactors[0];
            badge.className = 'badge bg-success-subtle text-success border border-success-subtle small';
            badge.innerHTML = '<i class="fas fa-shield-check me-1"></i>Aktiviert';
            actionsEl.innerHTML = `
                <button type="button" class="btn btn-sm btn-outline-danger" id="btn-mp-mfa-unenroll" onclick="removeMfaTotpFactor('${escapeHtml(factor.id)}')">
                    <i class="fas fa-trash-alt me-1"></i> 2FA deaktivieren
                </button>
            `;
        } else {
            badge.className = 'badge bg-warning-subtle text-warning-emphasis border border-warning-subtle small';
            badge.textContent = 'Noch nicht eingerichtet';
            actionsEl.innerHTML = `
                <button type="button" class="btn btn-sm btn-outline-primary fw-semibold" id="btn-mp-mfa-start" onclick="startMfaTotpEnroll()">
                    <i class="fas fa-qrcode me-1"></i> 2FA jetzt einrichten
                </button>
            `;
        }
    } catch (err) {
        badge.className = 'badge bg-danger-subtle text-danger border small';
        badge.textContent = 'Fehler';
        if (alertEl) {
            alertEl.className = 'alert alert-danger py-2 px-3 small mb-2';
            alertEl.textContent = '2FA-Status konnte nicht geladen werden: ' + (err.message || err);
        }
    }
}

window.startMfaTotpEnroll = async function() {
    const supa = typeof window.getSupabaseClient === 'function' ? window.getSupabaseClient() : null;
    const alertEl = document.getElementById('mp-mfa-alert');
    const enrollBox = document.getElementById('mp-mfa-enroll-box');
    const qrImg = document.getElementById('mp-mfa-qr');
    const secretEl = document.getElementById('mp-mfa-secret');
    const codeInput = document.getElementById('mp-mfa-enroll-code');
    if (alertEl) { alertEl.className = 'alert d-none py-2 px-3 small mb-2'; alertEl.textContent = ''; }
    if (!supa?.auth?.mfa) return;

    const doEnroll = async () => {
        try {
            // Unverifizierte Alt-Entwürfe aufräumen, falls vorhanden
            const { data: existing } = await supa.auth.mfa.listFactors();
            for (const f of (existing?.all || [])) {
                if (f.factor_type === 'totp' && f.status === 'unverified') {
                    await supa.auth.mfa.unenroll({ factorId: f.id }).catch(() => {});
                }
            }

            const { data, error } = await supa.auth.mfa.enroll({
                factorType: 'totp',
                friendlyName: `Vorstandsportal (${new Date().toISOString().slice(0, 10)})`
            });
            if (error) throw error;

            _pendingEnrollFactorId = data.id;
            if (qrImg && data.totp?.qr_code) qrImg.src = data.totp.qr_code;
            if (secretEl) secretEl.textContent = data.totp?.secret || '';
            if (codeInput) codeInput.value = '';
            if (enrollBox) enrollBox.classList.remove('d-none');
            setTimeout(() => codeInput?.focus(), 150);
        } catch (err) {
            if (alertEl) {
                alertEl.className = 'alert alert-danger py-2 px-3 small mb-2';
                alertEl.textContent = '2FA-Einrichtung fehlgeschlagen: ' + (err.message || err);
            }
        }
    };

    if (window.UIButtonKit && typeof window.UIButtonKit.withLoading === 'function') {
        await window.UIButtonKit.withLoading('#btn-mp-mfa-start', doEnroll);
    } else {
        await doEnroll();
    }
};

window.cancelMfaTotpEnroll = async function() {
    const enrollBox = document.getElementById('mp-mfa-enroll-box');
    if (enrollBox) enrollBox.classList.add('d-none');
    const supa = typeof window.getSupabaseClient === 'function' ? window.getSupabaseClient() : null;
    if (_pendingEnrollFactorId && supa?.auth?.mfa) {
        await supa.auth.mfa.unenroll({ factorId: _pendingEnrollFactorId }).catch(() => {});
    }
    _pendingEnrollFactorId = null;
};

window.confirmMfaTotpEnroll = async function() {
    const supa = typeof window.getSupabaseClient === 'function' ? window.getSupabaseClient() : null;
    const alertEl = document.getElementById('mp-mfa-alert');
    const code = (document.getElementById('mp-mfa-enroll-code')?.value || '').replace(/\s+/g, '');
    if (!_pendingEnrollFactorId || !supa?.auth?.mfa) return;
    if (!/^[0-9]{6}$/.test(code)) {
        if (alertEl) {
            alertEl.className = 'alert alert-danger py-2 px-3 small mb-2';
            alertEl.textContent = 'Bitte gib den 6-stelligen Code aus deiner Authenticator-App ein.';
        }
        return;
    }

    const doConfirm = async () => {
        try {
            const { error } = await supa.auth.mfa.challengeAndVerify({
                factorId: _pendingEnrollFactorId,
                code
            });
            if (error) throw error;
            _pendingEnrollFactorId = null;
            await loadMyProfileMfaStatus();
            if (alertEl) {
                alertEl.className = 'alert alert-success py-2 px-3 small mb-2';
                alertEl.innerHTML = '<i class="fas fa-check-circle me-1"></i>Zwei-Faktor-Authentifizierung wurde erfolgreich aktiviert!';
            }
        } catch (err) {
            if (alertEl) {
                alertEl.className = 'alert alert-danger py-2 px-3 small mb-2';
                alertEl.textContent = 'Code ungültig: Bitte prüfe die Uhrzeit deiner App und versuche es erneut.';
            }
        }
    };

    if (window.UIButtonKit && typeof window.UIButtonKit.withLoading === 'function') {
        await window.UIButtonKit.withLoading('#btn-mp-mfa-confirm', doConfirm);
    } else {
        await doConfirm();
    }
};

window.removeMfaTotpFactor = async function(factorId) {
    const supa = typeof window.getSupabaseClient === 'function' ? window.getSupabaseClient() : null;
    const alertEl = document.getElementById('mp-mfa-alert');
    if (!factorId || !supa?.auth?.mfa) return;

    const confirmed = window.UIConfirmKit
        ? await window.UIConfirmKit.confirm({
            title: '2FA wirklich deaktivieren?',
            message: 'Dein Vorstandskonto wird künftig nur noch mit Benutzername und Passwort geschützt. Möchtest du die Zwei-Faktor-Authentifizierung wirklich entfernen?',
            type: 'danger',
            confirmText: 'Ja, 2FA deaktivieren',
            cancelText: 'Abbrechen'
        })
        : false;
    if (!confirmed) return;

    const doRemove = async () => {
        try {
            const { error } = await supa.auth.mfa.unenroll({ factorId });
            if (error) throw error;
            await loadMyProfileMfaStatus();
            if (alertEl) {
                alertEl.className = 'alert alert-info py-2 px-3 small mb-2';
                alertEl.textContent = 'Zwei-Faktor-Authentifizierung wurde entfernt.';
            }
        } catch (err) {
            if (alertEl) {
                alertEl.className = 'alert alert-danger py-2 px-3 small mb-2';
                alertEl.textContent = '2FA konnte nicht entfernt werden: ' + (err.message || err);
            }
        }
    };

    if (window.UIButtonKit && typeof window.UIButtonKit.withLoading === 'function') {
        await window.UIButtonKit.withLoading('#btn-mp-mfa-unenroll', doRemove);
    } else {
        await doRemove();
    }
};

window.syncMyProfileFromMember = async function() {
    const pnInput = document.getElementById('mp-person-number');
    const pn = pnInput ? pnInput.value.trim() : '';
    const alertEl = document.getElementById('mp-alert');

    if (!pn) {
        if (alertEl) {
            alertEl.className = 'alert alert-warning py-2 px-3 small rounded-3';
            alertEl.innerHTML = '<i class="fas fa-exclamation-triangle me-1"></i>Bitte zuerst eine gültige SSV-Personennummer eingeben.';
        }
        return;
    }

    let member = null;
    let members = window._mglData || [];
    if (members.length === 0 && window.AppCache) {
        const cached = window.AppCache.get('mitglieder');
        if (cached && Array.isArray(cached.data)) members = cached.data;
    }

    member = members.find(m => String(m.PersonNumber || m.person_number || '').trim() === pn);

    if (!member) {
        const supa = typeof window.getSupabaseClient === 'function' ? window.getSupabaseClient() : null;
        if (supa) {
            try {
                const { data } = await supa.from('members').select('*').eq('person_number', parseInt(pn, 10)).maybeSingle();
                if (data) member = data;
            } catch (_) {}
        }
    }

    if (!member) {
        if (alertEl) {
            alertEl.className = 'alert alert-danger py-2 px-3 small rounded-3';
            alertEl.innerHTML = `<i class="fas fa-circle-xmark me-1"></i>Kein Mitglied mit der Personennummer <strong>${escapeHtml(pn)}</strong> in public.members gefunden.`;
        }
        return;
    }

    // Stammdaten übernehmen
    const fn = member.first_name || member.FirstName || '';
    const ln = member.last_name || member.LastName || '';
    const fullName = [fn, ln].filter(Boolean).join(' ');
    const street = member.street || member.Street || member.Strasse || '';
    const zip = String(member.post_code || member.PostCode || member.ZipCode || member.PLZ || '');
    const city = member.city || member.City || member.Ort || '';
    const phone = member.private_mobile_phone || member.PrivateMobilePhone || member.business_mobile_phone || member.BusinessMobilePhone || '';
    const email = member.primary_email || member.PrimaryEmail || member.Email || '';

    if (fullName) document.getElementById('mp-display-name').value = fullName;
    if (street) document.getElementById('mp-street').value = street;
    if (zip) document.getElementById('mp-zip').value = zip;
    if (city) document.getElementById('mp-city').value = city;
    if (phone) document.getElementById('mp-phone').value = phone;
    if (email && !document.getElementById('mp-email').value) document.getElementById('mp-email').value = email;

    // Funktion ermitteln falls leer
    const roleInput = document.getElementById('mp-role-external');
    if (roleInput && !roleInput.value.trim()) {
        let detFn = '';
        const fns = window._mglFunktionenCache?.[pn] || [];
        const activeFns = fns.filter(f => !f.OfficialFunctionExitDate);
        if (activeFns.length > 0) detFn = activeFns.map(f => f.OfficialFunctionCategory).filter(Boolean).join(', ');
        if (!detFn && member.OfficialFunctionCategory) detFn = member.OfficialFunctionCategory;
        if (!detFn && member.Funktion) detFn = member.Funktion;
        if (detFn) roleInput.value = detFn;
    }

    const statusBadge = document.getElementById('mp-member-status-badge');
    if (statusBadge) {
        statusBadge.className = 'badge bg-success-subtle text-success border border-success-subtle small';
        statusBadge.innerHTML = `<i class="fas fa-check-circle me-1"></i>Aus Mitgliedsstamm geladen: ${escapeHtml(fullName)}`;
    }

    if (alertEl) {
        alertEl.className = 'alert alert-success py-2 px-3 small rounded-3';
        alertEl.innerHTML = `<i class="fas fa-check-circle me-1"></i>Stammdaten von <strong>${escapeHtml(fullName)}</strong> erfolgreich übernommen. Bitte mit «Profil speichern» bestätigen.`;
    }
};

window.saveMyProfile = async function(event) {
    if (event) event.preventDefault();

    const submitBtn = document.getElementById('mp-submit-btn');
    const alertEl = document.getElementById('mp-alert');
    if (alertEl) { alertEl.className = 'alert d-none'; alertEl.textContent = ''; }

    const displayName = (document.getElementById('mp-display-name')?.value || '').trim();
    const roleExternal = (document.getElementById('mp-role-external')?.value || '').trim();
    const rawPn = (document.getElementById('mp-person-number')?.value || '').trim();
    const personNumber = rawPn ? parseInt(rawPn, 10) : null;
    const street = (document.getElementById('mp-street')?.value || '').trim();
    const zip = (document.getElementById('mp-zip')?.value || '').trim();
    const city = (document.getElementById('mp-city')?.value || '').trim();
    const phone = (document.getElementById('mp-phone')?.value || '').trim();
    const email = (document.getElementById('mp-email')?.value || '').trim();

    if (!displayName || !email) {
        if (alertEl) {
            alertEl.className = 'alert alert-danger py-2 px-3 small rounded-3';
            alertEl.textContent = 'Bitte mindestens Anzeigename und E-Mail ausfüllen.';
        }
        return;
    }

    if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.innerHTML = '<span class="spinner-border spinner-border-sm me-1.5" role="status"></span>Wird gespeichert...';
    }

    try {
        const supa = typeof window.getSupabaseClient === 'function' ? window.getSupabaseClient() : null;
        if (!supa) throw new Error("Supabase Client ist nicht verfügbar.");

        const { data, error } = await supa.rpc('update_my_profile', {
            p_display_name: displayName,
            p_role_external: roleExternal,
            p_street: street,
            p_zip: zip,
            p_city: city,
            p_phone: phone,
            p_email: email,
            p_person_number: personNumber
        });

        if (error) throw error;
        if (data && data.success === false) throw new Error(data.error || 'Fehler beim Speichern');

        // LocalStorage & Session synchronisieren
        localStorage.setItem('portal_user', displayName);
        window.currentUser = displayName;
        if (roleExternal) localStorage.setItem('portal_rolle_extern', roleExternal);
        if (personNumber) localStorage.setItem('portal_personnumber', String(personNumber));
        if (street) localStorage.setItem('portal_strasse', street); else localStorage.removeItem('portal_strasse');
        if (zip) localStorage.setItem('portal_plz', zip); else localStorage.removeItem('portal_plz');
        if (city) localStorage.setItem('portal_ort', city); else localStorage.removeItem('portal_ort');
        if (phone) localStorage.setItem('portal_telefon', phone); else localStorage.removeItem('portal_telefon');
        if (email) localStorage.setItem('portal_mailadresse', email);

        // UI-Aktualisierungen
        const userInfo = document.getElementById('user-info');
        if (userInfo) {
            const role = localStorage.getItem('portal_role') || 'vorstand';
            userInfo.innerHTML = `<span class="fw-semibold text-dark">${escapeHtml(displayName)}</span> <span class="badge bg-primary-subtle text-primary rounded-pill ms-1" style="font-size:0.7rem;">${escapeHtml(role)}</span>`;
        }
        const dbName = document.getElementById('dashboard-user-name');
        if (dbName) dbName.textContent = displayName;

        if (alertEl) {
            alertEl.className = 'alert alert-success py-2 px-3 small rounded-3';
            alertEl.innerHTML = '<i class="fas fa-check-circle me-1"></i>Profil &amp; Absenderdaten wurden erfolgreich in Supabase gespeichert!';
        }

        setTimeout(() => {
            const modalEl = document.getElementById('my-profile-modal');
            if (modalEl) {
                const modal = bootstrap.Modal.getInstance(modalEl);
                if (modal) modal.hide();
            }
        }, 1200);

    } catch (err) {
        console.error("❌ Fehler beim Speichern des Profils:", err);
        if (alertEl) {
            alertEl.className = 'alert alert-danger py-2 px-3 small rounded-3';
            alertEl.innerHTML = `<i class="fas fa-circle-xmark me-1"></i>Fehler beim Speichern: ${escapeHtml(err.message || 'Unbekannter Fehler')}`;
        }
    } finally {
        if (submitBtn) {
            submitBtn.disabled = false;
            submitBtn.innerHTML = '<i class="fas fa-save me-1.5"></i>Profil speichern';
        }
    }
};


