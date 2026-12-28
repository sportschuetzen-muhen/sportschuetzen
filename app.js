// ==============================================================================
// SPORTSCHÜTZEN MUHEN - MITGLIEDER APP (PWA)
// Supabase-First Architektur (Phase 18) - Reiner Supabase REST Datenzugriff
// ==============================================================================

const SUPABASE_REST_URL = "https://supabase-muhen.danfamily.uk/rest/v1";
const SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJyb2xlIjoiYW5vbiIsImlzcyI6InN1cGFiYXNlIiwiaWF0IjoxNzg5ODI0MTM4LCJleHAiOjE5NDc1MDQxMzh9.N6UO60NvNYVRcYc4gcDzwNGp676PNM5SkqGcbayzY3M";

function getSupabaseHeaders() {
    let bearerToken = window._supabaseAccessToken || null;
    if (!bearerToken) {
        try {
            const raw = localStorage.getItem('sb-supabase-muhen-auth-token');
            if (raw) {
                const parsed = JSON.parse(raw);
                const tok = parsed?.access_token || parsed?.currentSession?.access_token;
                const exp = parsed?.expires_at || parsed?.currentSession?.expires_at;
                if (tok && (!exp || (exp * 1000) > Date.now())) {
                    bearerToken = tok;
                    window._supabaseAccessToken = tok;
                }
            }
        } catch (_) {}
    }
    return {
        'apikey': SUPABASE_ANON_KEY,
        'Authorization': `Bearer ${bearerToken || SUPABASE_ANON_KEY}`
    };
}

function isTrustedRedirectUrl(candidateUrl) {
    if (window.AppUrls && typeof window.AppUrls.isTrustedRedirectUrl === 'function') {
        return window.AppUrls.isTrustedRedirectUrl(candidateUrl);
    }
    if (!candidateUrl || typeof candidateUrl !== 'string') return false;
    try {
        const resolved = new URL(candidateUrl, window.location.origin);
        if (resolved.origin === 'null' || resolved.protocol !== 'https:' || resolved.port !== '') return false;
        const fallbackOrigins = [
            'https://sportschuetzen-muhen.ch',
            'https://www.sportschuetzen-muhen.ch',
            'https://app.sportschuetzen-muhen.ch',
            'https://kasse.sportschuetzen-muhen.ch',
            'https://sps-b55.pages.dev',
            'https://sportschuetzen-website.pages.dev',
            'https://sportschuetzen-kasse.pages.dev'
        ];
        return fallbackOrigins.includes(resolved.origin);
    } catch (_) {
        return false;
    }
}

function getValidatedRedirectTarget(urlParams) {
    const raw = urlParams.get('redirect') || urlParams.get('returnUrl');
    if (!raw || !isTrustedRedirectUrl(raw)) return null;
    return new URL(raw, window.location.origin).href;
}

function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function escapeJsAttr(str) {
    return escapeHtml(
        String(str ?? '')
            .replace(/\\/g, '\\\\')
            .replace(/'/g, "\\'")
            .replace(/\r|\n/g, '')
    );
}

function sanitizeSafeUrl(url) {
    if (!url || typeof url !== 'string') return '';
    const trimmed = url.trim();
    if (trimmed.startsWith('/')) return trimmed;
    try {
        const parsed = new URL(trimmed, window.location.origin);
        if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
            return parsed.href;
        }
    } catch (_) {}
    return '';
}

function parseQuestionsSchema(raw) {
    if (!raw) return [];
    if (Array.isArray(raw)) return raw;
    if (typeof raw === 'string') {
        try {
            const parsed = JSON.parse(raw);
            if (Array.isArray(parsed)) return parsed;
        } catch(e) {}
    }
    return [];
}

/**
 * 1. Termine direkt aus Supabase (public.termine)
 */
async function fetchTermineFromSupabase() {
    try {
        const res = await fetch(`${SUPABASE_REST_URL}/termine?select=*&status=neq.abgesagt&order=datum.asc,sort_order.asc`, {
            headers: getSupabaseHeaders()
        });
        if (!res.ok) return [];
        const data = await res.json();
        if (!Array.isArray(data)) return [];

        return data.map(r => ({
            id: r.id,
            datum: r.datum || '',
            datum_iso: r.datum || '',
            start: r.startzeit || '',
            startzeit: r.startzeit || '',
            endzeit: r.endzeit || '',
            titel: r.anlasstitel || '',
            anlasstitel: r.anlasstitel || '',
            ort: r.ort || 'Muhen',
            map: r.austragungsorte_map || '',
            status: r.status || 'fix',
            kategorie: r.kategorie || 'Jahresprogramm',
            typ: r.typ || 'verein'
        }));
    } catch (e) {
        console.error('Fehler beim Laden der Termine aus Supabase:', e);
        return [];
    }
}

/**
 * 2. Hausbelegung / Vermietungen direkt aus Supabase (public.rental_requests)
 */
async function fetchHausbelegungFromSupabase() {
    const list = [];
    // 1. Google Kalender Belegungen
    try {
        const gRes = await fetch("https://sportschuetzen-website-worker.dan-hunziker73.workers.dev/?action=getHausKalender");
        if (gRes.ok) {
            const gData = await gRes.json();
            if (Array.isArray(gData)) {
                gData.forEach(r => {
                    const rawTitel = String(r.titel || 'Schützenhaus Belegung').trim();
                    const lowerTitel = rawTitel.toLowerCase();
                    const isCleaning = lowerTitel.includes('reinigung') || lowerTitel.includes('gesperrt');
                    list.push({
                        id: 'cal_' + (r.datum_iso || r.datum || '') + '_' + Math.random().toString(36).slice(2, 8),
                        datum: r.datum_iso || r.datum || '',
                        datum_iso: r.datum_iso || r.datum || '',
                        start: r.start || '',
                        ende: r.ende || '',
                        titel: rawTitel,
                        is_cleaning: isCleaning,
                        ort: r.ort || 'Schützenhaus',
                        status: r.status || 'fix',
                        typ: 'extern'
                    });
                });
            }
        }
    } catch(e) {
        console.warn('Google Hauskalender konnte nicht geladen werden:', e);
    }

    // 2. Supabase rental_requests (anonymisierter RPC ohne PII)
    try {
        const res = await fetch(`${SUPABASE_REST_URL}/rpc/get_public_rental_calendar`, {
            method: 'POST',
            headers: {
                ...getSupabaseHeaders(),
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({})
        });
        if (res.ok) {
            const data = await res.json();
            if (Array.isArray(data)) {
                data.forEach(r => {
                    const exists = list.some(x => x.datum === r.start_date);
                    if (!exists) {
                        list.push({
                            id: r.booking_number,
                            datum: r.start_date || '',
                            datum_iso: r.start_date || '',
                            start: r.festbeginn || '',
                            titel: r.is_inquiry ? 'Schützenhaus (Anfrage)' : 'Schützenhaus Vermietung',
                            is_cleaning: false,
                            ort: 'Schützenhaus',
                            status: 'fix',
                            typ: 'extern'
                        });
                    }
                });
            }
        }
    } catch (e) {
        console.error('Fehler beim Laden der Hausbelegung aus Supabase:', e);
    }

    return list;
}

/**
 * 3. RSVP-Anlässe direkt aus Supabase (public.poll_events & public.poll_responses)
 */
async function fetchRSVPEventsFromSupabase(lizenz) {
    if (!lizenz) return [];
    const cleanLizenz = String(lizenz).trim();
    const headers = getSupabaseHeaders();

    try {
        const [resEvents, resResponses] = await Promise.all([
            fetch(`${SUPABASE_REST_URL}/poll_events?select=*&aktiv=eq.true&order=datum.asc`, { headers }),
            fetch(`${SUPABASE_REST_URL}/poll_responses?select=*&lizenz=eq.${encodeURIComponent(cleanLizenz)}`, { headers })
        ]);

        if (!resEvents.ok) return [];
        const events = await resEvents.json();
        if (!Array.isArray(events) || events.length === 0) return [];
        const responses = resResponses.ok ? await resResponses.json() : [];

        const userRespMap = {};
        (responses || []).forEach(r => {
            userRespMap[String(r.event_id)] = r;
        });

        return events.map(e => {
            const uResp = userRespMap[String(e.id)];
            return {
                id: String(e.id),
                title: e.title || '',
                titel: e.title || '',
                datum_iso: e.datum || '',
                gruppe: e.gruppe || 'aktiv',
                schiessanlass: Boolean(e.schiessanlass),
                showParticipants: Boolean(e.showparticipants),
                frage_begleitung: Boolean(e.frage_begleitung),
                frage_essen: Boolean(e.frage_essen),
                frage_grund: Boolean(e.frage_grund),
                dokument_url: e.dokument_url || '',
                details: e.details || '',
                options: Array.isArray(e.options) ? e.options : [],
                questions_schema: parseQuestionsSchema(e.questions_schema),
                answers: (uResp && uResp.answers && typeof uResp.answers === 'object') ? uResp.answers : {},
                event_type: e.event_type || 'standard',
                attending: uResp ? uResp.attending : null,
                optionids: uResp ? (uResp.optionids || '') : '',
                count: uResp ? (parseInt(uResp.count) || 1) : 1,
                essen: uResp ? (parseInt(uResp.essen) || 0) : 0,
                vegi: uResp ? (parseInt(uResp.vegi) || 0) : 0,
                grund: uResp ? (uResp.grund || '') : ''
            };
        });
    } catch (err) {
        console.error('Fehler beim Laden von RSVPs aus Supabase:', err);
        return [];
    }
}

/**
 * 4. RSVP Antwort speichern (public.poll_responses)
 */
async function saveRSVPToSupabase(eventId, cleanLizenz, attending, count, essen, vegi, grund, optionids, answers = {}) {
    const headers = {
        ...getSupabaseHeaders(),
        'Content-Type': 'application/json',
        'Prefer': 'resolution=merge-duplicates'
    };
    const body = {
        event_id: String(eventId),
        lizenz: String(cleanLizenz),
        attending: Boolean(attending),
        count: parseInt(count) || 1,
        essen: parseInt(essen) || 0,
        vegi: parseInt(vegi) || 0,
        grund: String(grund || '').trim(),
        optionids: String(optionids || '').trim(),
        answers: (answers && typeof answers === 'object') ? answers : {}
    };
    try {
        const res = await fetch(`${SUPABASE_REST_URL}/poll_responses?on_conflict=event_id,lizenz`, {
            method: 'POST',
            headers,
            body: JSON.stringify(body)
        });
        if (!res.ok) {
            const errText = await res.text();
            console.error('Supabase saveRSVP Error:', res.status, errText);
        }
        return res.ok;
    } catch(e) {
        console.error('saveRSVPToSupabase Exception:', e);
        return false;
    }
}

/**
 * 5. Umfrage-Ergebnisse direkt aus Supabase aggregieren (public.poll_responses)
 */
async function fetchPollResultsFromSupabase(eventId) {
    const headers = getSupabaseHeaders();
    try {
        const res = await fetch(`${SUPABASE_REST_URL}/poll_responses?event_id=eq.${encodeURIComponent(eventId)}&select=lizenz,attending,optionids`, { headers });
        if (!res.ok) return null;
        const responses = await res.json();
        if (!Array.isArray(responses)) return null;

        const counts = {};
        const names = {};
        let totalVoted = 0;

        responses.forEach(r => {
            if (r.attending && r.optionids) {
                totalVoted++;
                const optIds = String(r.optionids).split(',').map(s => s.trim()).filter(Boolean);
                optIds.forEach(oid => {
                    counts[oid] = (counts[oid] || 0) + 1;
                    if (!names[oid]) names[oid] = [];
                    names[oid].push(r.lizenz);
                });
            } else if (r.attending === false) {
                totalVoted++;
            }
        });

        return { counts, names, totalVoted };
    } catch (e) {
        return null;
    }
}

/**
 * 6. Teilnehmerliste direkt aus Supabase laden (public.poll_responses)
 */
async function fetchParticipantsFromSupabase(eventId) {
    const headers = getSupabaseHeaders();
    try {
        const res = await fetch(`${SUPABASE_REST_URL}/poll_responses?event_id=eq.${encodeURIComponent(eventId)}&attending=eq.true&select=lizenz,count,essen,vegi,grund`, { headers });
        if (!res.ok) return [];
        const responses = await res.json();
        if (!Array.isArray(responses)) return [];

        return responses.map(r => {
            const rawLiz = String(r.lizenz || '').trim();
            const paddedLiz = rawLiz.padStart(6, '0');
            const member = (allUsers || []).find(u => String(u.lizenz || u.id || '').padStart(6, '0') === paddedLiz);
            const name = member ? `${member.lastname || ''} ${member.firstname || ''}`.trim() : `Lizenz ${paddedLiz}`;
            return {
                lizenz: paddedLiz,
                name: name || `Lizenz ${paddedLiz}`,
                count: r.count || 1,
                essen: r.essen || 0,
                vegi: r.vegi || 0,
                grund: r.grund || ''
            };
        });
    } catch (e) {
        return [];
    }
}

/**
 * 7. Mitglieder-Verzeichnis über geschützten RPC laden (get_active_members_directory)
 */
async function loadMembersFromSupabase() {
    const headers = {
        ...getSupabaseHeaders(),
        'Content-Type': 'application/json'
    };
    try {
        const res = await fetch(`${SUPABASE_REST_URL}/rpc/get_active_members_directory`, {
            method: 'POST',
            headers,
            body: JSON.stringify({})
        });
        if (!res.ok) {
            return [];
        }
        const data = await res.json();
        if (!Array.isArray(data)) return [];
        return data.map(m => {
            const rawNum = m.address_number || m.person_number || '';
            const padId = rawNum ? String(rawNum).padStart(6, '0') : '';
            const fName = m.first_name || '';
            const lName = m.last_name || '';
            return {
                id: padId,
                person_number: m.person_number,
                personnumber: String(m.person_number || ''),
                address_number: m.address_number,
                addressnumber: padId,
                lizenz: padId,
                first_name: fName,
                firstname: fName,
                last_name: lName,
                lastname: lName,
                name: `${fName} ${lName}`.trim(),
                type: 'member'
            };
        });
    } catch (e) {
        console.error("Exception in loadMembersFromSupabase:", e);
        return [];
    }
}

let allTermine = [];
let currentTermineFilter = 'all';

function isCleaningTermin(t) {
    if (!t || t.typ !== 'extern') return false;
    if (t.is_cleaning) return true;
    const lower = String(t.titel || '').toLowerCase();
    return lower.includes('reinigung') || lower.includes('gesperrt');
}

function renderFilteredTermine(activeLizenz) {
    if (currentTermineFilter === 'extern') {
        renderTermine(allTermine.filter(t => t.typ === 'extern'), activeLizenz, { showCleaning: true });
    } else if (currentTermineFilter === 'verein') {
        renderTermine(allTermine.filter(t => t.typ === 'verein'), activeLizenz, { showCleaning: false });
    } else {
        renderTermine(allTermine, activeLizenz, { showCleaning: false });
    }
}
const pollResultsCache = {};
const participantsCache = {};
const openPolls = new Set();
let touchStart = 0;
const spinner = document.getElementById('pull-spinner');

function prefetchParticipants(eventId) {
    if (!eventId || participantsCache[eventId]) return;
    fetchParticipantsFromSupabase(eventId)
        .then(data => {
            if (Array.isArray(data) && data.length > 0) {
                participantsCache[eventId] = data;
            }
        })
        .catch(() => {});
}

// --- EVENT LISTENER ---

// Auto-Update wenn die App wieder geöffnet wird
let lastResume = 0;

document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible") return;

    const now = Date.now();
    if (now - lastResume < 1500) return;

    lastResume = now;
    document.dispatchEvent(new CustomEvent("app:resume"));
});


// Pull-to-Refresh Logik
document.addEventListener('touchstart', e => { touchStart = e.touches[0].pageY; }, {passive: true});
document.addEventListener('touchmove', e => {
    const distance = e.touches[0].pageY - touchStart;
    if (window.scrollY <= 0 && distance > 0) {
        spinner.style.top = `${Math.min(distance / 2, 100) - 40}px`;
        spinner.style.transform = `translateX(-50%) scale(${distance > 90 ? 1.2 : 1})`;
    }
}, {passive: true});
document.addEventListener('touchend', e => {
    if (window.scrollY <= 0 && (e.changedTouches[0].pageY - touchStart) > 90) location.reload();
    else spinner.style.top = '-50px';
}, {passive: true});

// --- NAVIGATION ---

function nav(id, title, btn) {
    // 1. Alle Seiten ausblenden
    document.querySelectorAll('.page').forEach(p => p.classList.remove('active-page'));
    
    // 2. Zielseite einblenden
    const targetPage = document.getElementById(id);
    if (targetPage) {
        targetPage.classList.add('active-page');
    }
    
    // 3. Header-Titel anpassen
    const titleEl = document.getElementById('main-title');
    if (titleEl) titleEl.textContent = title;
    
    document.querySelectorAll('.nav-item').forEach(b => {
        b.classList.remove('active');
        b.removeAttribute('aria-current');
    });
    if (btn) {
        btn.classList.add('active');
        btn.setAttribute('aria-current', 'page');
    }

    if (id === 'page-upload') {
        const uploadIFrame = document.querySelector('#page-upload iframe');
        if (uploadIFrame) {
            if (!uploadIFrame.getAttribute('src') && uploadIFrame.dataset.src) {
                uploadIFrame.src = uploadIFrame.dataset.src;
            } else if (uploadIFrame.contentWindow) {
                uploadIFrame.contentWindow.location.reload();
            }
        }
    } else {
        const targetIframe = targetPage ? targetPage.querySelector('iframe') : null;
        if (targetIframe) {
            const rawSrc = targetIframe.getAttribute('src');
            if (!rawSrc && targetIframe.dataset.src) {
                targetIframe.src = targetIframe.dataset.src;
            } else if (rawSrc && targetIframe.contentWindow) {
                try {
                    const targetOrigin = new URL(rawSrc, window.location.href).origin;
                    const originTrusted = typeof window.isTrustedAppOrigin === 'function'
                        ? window.isTrustedAppOrigin(targetOrigin)
                        : (targetOrigin === window.location.origin && targetOrigin !== 'null');
                    if (targetOrigin === window.location.origin && originTrusted) {
                        targetIframe.contentWindow.postMessage({ type: 'app:resume', source: 'nav' }, targetOrigin);
                    }
                } catch (_) {}
            }
        }
    }

    // --- NEU: User Badge & Vorstands-Badge nur auf Home ---
    const badge = document.getElementById('user-badge');
    const vorstandBadge = document.getElementById('vorstand-badge-link');
    const userDropdown = document.getElementById('app-user-dropdown');
    if (userDropdown) userDropdown.style.display = 'none';
    if (badge) badge.setAttribute('aria-expanded', 'false');
    if (badge && localStorage.getItem('sportschuetzen_user')) {
        badge.style.display = (id === 'page-home') ? 'flex' : 'none';
        if (vorstandBadge) {
            try {
                const u = JSON.parse(localStorage.getItem('sportschuetzen_user') || '{}');
                vorstandBadge.style.display = (id === 'page-home' && u.is_board) ? 'block' : 'none';
            } catch (_) {}
        }
    }

    // --- NEU: URL AKTUALISIEREN FÜR PULL-TO-REFRESH ---
    // Wir ziehen das Kürzel aus der ID (z.B. "page-jm" -> "jm")
    const pageKey = id.replace('page-', '');
    
    // Aktuellen Pfad holen (n_index.html)
    const newPath = window.location.pathname;

    if (pageKey === 'home') {
        // Auf der Startseite entfernen wir den ?page= Parameter
        window.history.replaceState({}, '', newPath);
    } else {
        // Auf Unterseiten setzen wir den passenden Parameter
        window.history.replaceState({}, '', `${newPath}?page=${pageKey}`);
    }
    
    // Nach oben springen
    window.scrollTo(0, 0);
}
window.nav = nav;

// Deep Linking Logik (Springe zu Seite via URL ?page=...)
function handleDeepLink() {
    const params = new URLSearchParams(window.location.search);
    const target = params.get('page');

    if (target) {
        const pages = {
            'jm': { id: 'page-jm', title: 'Jahresmeisterschaft', selector: '.nav-item[data-page="page-jm"]' },
            'gruppe': { id: 'page-gruppe', title: 'Gruppe & Grenzland', selector: '.nav-item[data-page="page-gruppe"]' },
            'mannschaft': { id: 'page-mannschaft', title: 'Mannschaft', selector: '.nav-item[data-page="page-mannschaft"]' },
            'upload': { id: 'page-upload', title: 'Upload', selector: '.nav-item[data-page="page-upload"]' }
        };

        const config = pages[target];
        if (config) {
            const btn = document.querySelector(config.selector);
            nav(config.id, config.title, btn);
        }
    }
}

// --- DATEN LADEN & RENDERN ---
async function loadTermine() {
    const wrap = document.getElementById("termine");
    const safeFetch = async (url) => {
        try {
            const r = await fetch(url);
            if(!r.ok) return [];
            const d = await r.json();
            return Array.isArray(d) ? d : [];
        } catch(e) { return []; }
    };

    try {
        const userObj = JSON.parse(localStorage.getItem('sportschuetzen_user') || '{}');
        const activeLizenz = userObj.lizenz ? String(userObj.lizenz).padStart(6, '0') : '';

        // --- STALE-WHILE-REVALIDATE: Sofort aus Cache anzeigen (<100ms) ---
        if ((!allTermine || allTermine.length === 0)) {
            try {
                const cachedStr = localStorage.getItem('sportschuetzen_termine_cache');
                if (cachedStr) {
                    const cachedData = JSON.parse(cachedStr);
                    if (Array.isArray(cachedData) && cachedData.length > 0) {
                        allTermine = cachedData;
                        renderFilteredTermine(activeLizenz);
                    }
                }
            } catch(e) {}
        }

        const [resTermine, resHaus, supaRSVP] = await Promise.all([
            fetchTermineFromSupabase(),
            fetchHausbelegungFromSupabase(),
            fetchRSVPEventsFromSupabase(activeLizenz)
        ]);

        const resRSVP = supaRSVP || [];

        // Titel-Normalisierung sofort sicherstellen (verhindert 'undefined')
        resRSVP.forEach(t => {
            if (!t.titel && t.title) t.titel = t.title;
        });

        // Poll-Ergebnisse direkt aus Supabase im Hintergrund vorladen
        const pollEvents = resRSVP.filter(t => t.options && t.options.length > 0);
        if (pollEvents.length > 0) {
            pollEvents.forEach(pe => {
                fetchPollResultsFromSupabase(pe.id).then(data => {
                    if (data) {
                        pollResultsCache[pe.id] = data;
                        // Falls bereits eine Poll-Karte im DOM gerendert ist, Resultate sofort auffrischen
                        const fullEvent = allTermine.find(x => String(x.id) === String(pe.id)) || pe;
                        if (!fullEvent.titel && fullEvent.title) fullEvent.titel = fullEvent.title;
                        const cardEl = document.getElementById(`rsvp-${pe.id}`) || document.getElementById(`poll-card-${pe.id}`);
                        if (cardEl && fullEvent.attending !== null && fullEvent.attending !== undefined) {
                            const wasOpen = openPolls.has(String(pe.id)) || document.getElementById(`poll-body-${pe.id}`)?.style.display === 'block';
                            if (wasOpen) openPolls.add(String(pe.id));
                            const tempWrap = document.createElement('div');
                            renderPollCard(fullEvent, tempWrap);
                            if (tempWrap.firstElementChild) {
                                cardEl.replaceWith(tempWrap.firstElementChild);
                            }
                        }
                    }
                }).catch(() => {});
            });
        }

        // --- 1. DUBLETTEN-PRÜFUNG: VEREIN VS. HAUSKALENDER ---
        // Vereinsdaten haben Vorrang vor Belegungen aus dem Hauskalender.
        const normalizeDateStr = (obj) => {
            if (!obj) return '';
            const str = (obj.datum_iso || obj.datum || '').toString().trim();
            if (!str) return '';
            if (str.includes('.')) {
                const p = str.split('.');
                if (p.length >= 3) {
                    return `${p[2].trim()}-${p[1].trim().padStart(2, '0')}-${p[0].trim().padStart(2, '0')}`;
                }
            }
            return str.split('T')[0].trim();
        };

        const normalizeTitle = (str) => {
            return (str || '').toLowerCase().replace(/[^a-z0-9äöü]/g, '');
        };

        const merged = [];

        // Zuerst alle Vereinstermine aus dem Jahresprogramm übernehmen
        (resTermine || []).forEach(t => {
            merged.push({ ...t, typ: 'verein' });
        });

        // Hauskalender hinzufügen, ausser derselbe Termin existiert bereits im Vereinsprogramm
        (resHaus || []).forEach(ext => {
            const extDate = normalizeDateStr(ext);
            const extTitle = normalizeTitle(ext.titel);

            const isDuplicate = merged.some(v => {
                const vDate = normalizeDateStr(v);
                const vTitle = normalizeTitle(v.titel);
                return vDate && vDate === extDate && (
                    vTitle.includes(extTitle.substring(0, 10)) || 
                    extTitle.includes(vTitle.substring(0, 10))
                );
            });

            if (!isDuplicate) {
                merged.push({ ...ext, typ: 'extern' });
            }
        });

        // --- 2. RSVP-VERKNÜPFUNG (EVENTPLANER) ---
        // Verknüpft RSVP-Infos (Zu-/Absagen, Essen) mit bestehenden Terminen, ohne Details (Uhrzeit, Ort) zu verlieren
        (resRSVP || []).forEach(r => {
            const rDate = normalizeDateStr(r);
            const rTitle = normalizeTitle(r.title || r.titel);

            // Prüfen, ob ein passender Termin im Vereinsprogramm existiert
            const existing = merged.find(m => {
                if (m.typ !== 'verein') return false;
                const mDate = normalizeDateStr(m);
                const mTitle = normalizeTitle(m.titel);
                return mDate && mDate === rDate && (
                    mTitle.includes(rTitle.substring(0, 10)) || 
                    rTitle.includes(mTitle.substring(0, 10))
                );
            });

            if (existing) {
                // Bestehenden Termin mit RSVP-Daten anreichern
                existing.isRSVP = true;
                existing.id = r.id; // RSVP-ID für Formular-Aktionen beibehalten
                existing.frage_begleitung = r.frage_begleitung;
                existing.frage_essen = r.frage_essen;
                existing.frage_grund = r.frage_grund;
                existing.options = r.options || [];
                existing.optionids = r.optionids || '';
                existing.questions_schema = parseQuestionsSchema(r.questions_schema);
                existing.answers = (r.answers && typeof r.answers === 'object') ? r.answers : {};
                existing.event_type = r.event_type || 'standard';
                existing.attending = r.attending;
                existing.count = r.count;
                existing.essen = r.essen;
                existing.vegi = r.vegi;
                existing.grund = r.grund;
                existing.showParticipants = r.showParticipants;
                if (r.details) existing.details = r.details;
                if (r.dokument_url) existing.dokument_url = r.dokument_url;
            } else {
                // Falls der RSVP-Termin nur im Eventplaner existiert (z.B. Auswärtsschiessen-Umfrage)
                merged.push({
                    ...r,
                    typ: 'verein',
                    isRSVP: true,
                    titel: r.title || r.titel,
                    frage_begleitung: r.frage_begleitung,
                    frage_essen: r.frage_essen,
                    frage_grund: r.frage_grund,
                    questions_schema: parseQuestionsSchema(r.questions_schema),
                    answers: (r.answers && typeof r.answers === 'object') ? r.answers : {},
                    event_type: r.event_type || 'standard',
                    options: r.options || [],
                    optionids: r.optionids || ''
                });
            }
        });

        // --- ROBUSTE DATUMS-PARSING HILFSFUNKTION ---
        const parseEventDate = (obj) => {
            if (!obj) return null;
            let str = (obj.datum_iso || obj.datum || '').toString().trim();
            if (!str) return null;

            // Deutsches Format: DD.MM.YYYY
            if (str.includes('.')) {
                const parts = str.split('.');
                if (parts.length >= 3) {
                    const d = parseInt(parts[0], 10);
                    const m = parseInt(parts[1], 10) - 1;
                    const y = parseInt(parts[2], 10);
                    if (!isNaN(y) && !isNaN(m) && !isNaN(d)) return new Date(y, m, d);
                }
            }

            // ISO Format: YYYY-MM-DD (z.B. Google Kalender)
            if (str.includes('-')) {
                const datePart = str.split('T')[0];
                const parts = datePart.split('-');
                if (parts.length === 3) {
                    const y = parseInt(parts[0], 10);
                    const m = parseInt(parts[1], 10) - 1;
                    const d = parseInt(parts[2], 10);
                    if (!isNaN(y) && !isNaN(m) && !isNaN(d)) return new Date(y, m, d);
                }
            }

            const fallback = new Date(str);
            return isNaN(fallback.getTime()) ? null : fallback;
        };

        // --- SORTIERUNG ---
        allTermine = merged.sort((a, b) => {
            const dA = parseEventDate(a);
            const dB = parseEventDate(b);
            const tA = dA ? dA.getTime() : 8640000000000000;
            const tB = dB ? dB.getTime() : 8640000000000000;
            return tA - tB;
        });
        // Präfixe hinzufügen BEVOR vergangene Termine gefiltert werden!
        allTermine = applyRundenPrefix(allTermine);

        // Vergangene Termine entfernen (heute wird noch angezeigt)
        const today = new Date();
        today.setHours(0,0,0,0);

        allTermine = allTermine.filter(t => {
            const dateObj = parseEventDate(t);
            if (!dateObj) return false;

            dateObj.setHours(0,0,0,0);
            return dateObj >= today;
        });

        // Frische Daten im Cache für den nächsten Sofortstart ablegen
        try {
            localStorage.setItem('sportschuetzen_termine_cache', JSON.stringify(allTermine));
        } catch(e) {}

        renderFilteredTermine(activeLizenz);
        checkUserPendenzenBadge();

    } catch (e) { 
        if (!allTermine || allTermine.length === 0) {
            wrap.innerHTML = "Fehler beim Laden."; 
        }
    }
}


// --- DOKUMENT-URL HILFSFUNKTIONEN (AUCH FÜR DRIVE-IDs) ---
function resolveDocUrl(raw) {
    if (!raw) return '';
    let str = String(raw).trim();
    if (!str) return '';
    // Falls bereits vollständige URL
    if (str.startsWith('http://') || str.startsWith('https://')) {
        return str;
    }
    // Falls reine Google Drive File-ID (z.B. 17XXN4QbHa1Dv2RLnjbs9awhoO0yGcSru)
    return `https://drive.google.com/file/d/${str}/view?usp=sharing`;
}

function buildDocButtonsHtml(t) {
    if (!t.dokument_url) return '';
    const urls = String(t.dokument_url).split(',').map(u => u.trim()).filter(Boolean);
    if (urls.length === 0) return '';

    const isPoll = t.options && t.options.length > 0;
    let html = `<div style="margin-top: 8px; margin-bottom: 12px; display: flex; flex-direction: column; gap: 8px; align-items: center; width: 100%;">`;
    urls.forEach((u, idx) => {
        const fullUrl = resolveDocUrl(u);
        let label = isPoll ? '📄 Schiessplan / Dokument öffnen' : '📄 Dokument / Beilage';
        if (urls.length > 1) {
            if (!isPoll && idx === 0) label = '📄 1. Einladung zur GV';
            else if (!isPoll && idx === 1) label = '📄 2. Protokoll GV';
            else if (!isPoll && idx === 2) label = '📄 3. Jahresbericht';
            else if (isPoll && idx === 0) label = '📄 1. Schiessplan / Beilage';
            else label = `📄 Beilage ${idx + 1}`;
        }
        html += `
            <a href="${fullUrl}" target="_blank" rel="noopener" class="hero-doc-btn" style="margin: 0; width: 85%; max-width: 280px; box-sizing: border-box;">
                ${label}
            </a>
        `;
    });
    html += `</div>`;
    return html;
}

function buildDetailsHtml(t) {
    if (!t.details) return '';
    return `
        <div style="margin-top: 10px; margin-bottom: 10px; width: 100%;">
            <button class="hero-details-toggle" type="button" aria-expanded="false" aria-controls="details-content-${t.id}" data-label-closed="📝 Details &amp; Infos anzeigen" data-label-open="✕ Details ausblenden">
                📝 Details &amp; Infos anzeigen
            </button>
            <div id="details-content-${t.id}" class="hero-details-content" style="display: none;">
                ${t.details}
            </div>
        </div>
    `;
}

function buildPollQuestionsHtml(t) {
    const questions = Array.isArray(t.questions_schema) ? t.questions_schema : [];
    if (questions.length === 0) return '';
    const prevAnswers = (t.answers && typeof t.answers === 'object') ? t.answers : {};
    let html = `
        <div class="poll-extra-questions" style="margin-top: 15px; padding-top: 15px; border-top: 1px dashed #cbd5e1; text-align: left; display: flex; flex-direction: column; gap: 12px;">
            <div style="font-weight: 700; font-size: 0.92rem; color: #334155;">📝 Zusatzfragen:</div>
    `;
    questions.forEach(q => {
        const rawVal = prevAnswers[q.id];
        const qReq = q.required ? '<span style="color:#e11d48;" aria-hidden="true">*</span>' : '';
        const inputId = `poll-q-input-${t.id}-${q.id}`;
        if (q.type === 'text') {
            const val = rawVal !== undefined ? String(rawVal) : '';
            html += `
                <div>
                    <label for="${inputId}" style="font-size:0.88rem; font-weight:600; color:#475569;">${escapeHtml(q.title || 'Frage')} ${qReq}</label>
                    <input type="text" id="${inputId}" value="${escapeHtml(val)}" placeholder="Deine Antwort..." ${q.required ? 'required' : ''} style="width:100%; padding:9px 12px; border-radius:8px; border:1px solid #cbd5e1; margin-top:4px; font-size:max(1rem, 1em); box-sizing:border-box;">
                </div>
            `;
        } else if (q.type === 'textarea') {
            const val = rawVal !== undefined ? String(rawVal) : '';
            html += `
                <div>
                    <label for="${inputId}" style="font-size:0.88rem; font-weight:600; color:#475569;">${escapeHtml(q.title || 'Frage')} ${qReq}</label>
                    <textarea id="${inputId}" rows="2" placeholder="Deine Antwort..." ${q.required ? 'required' : ''} style="width:100%; padding:9px 12px; border-radius:8px; border:1px solid #cbd5e1; margin-top:4px; font-size:max(1rem, 1em); font-family:inherit; box-sizing:border-box; resize:vertical;">${escapeHtml(val)}</textarea>
                </div>
            `;
        } else if (q.type === 'number') {
            const val = (rawVal !== undefined && rawVal !== null && rawVal !== '') ? String(rawVal) : '';
            html += `
                <div>
                    <label for="${inputId}" style="font-size:0.88rem; font-weight:600; color:#475569;">${escapeHtml(q.title || 'Frage')} ${qReq}</label>
                    <input type="number" id="${inputId}" inputmode="numeric" value="${escapeHtml(val)}" min="0" max="999" ${q.required ? 'required' : ''} style="width:100%; padding:9px 12px; border-radius:8px; border:1px solid #cbd5e1; margin-top:4px; font-size:max(1rem, 1em); box-sizing:border-box;">
                </div>
            `;
        } else if (q.type === 'boolean') {
            const isJa = String(rawVal).toLowerCase() === 'ja' || rawVal === true;
            const isNein = String(rawVal).toLowerCase() === 'nein' || rawVal === false;
            html += `
                <div>
                    <label for="${inputId}" style="font-size:0.88rem; font-weight:600; color:#475569;">${escapeHtml(q.title || 'Frage')} ${qReq}</label>
                    <select id="${inputId}" ${q.required ? 'required' : ''} style="width:100%; padding:9px 12px; border-radius:8px; border:1px solid #cbd5e1; margin-top:4px; font-size:max(1rem, 1em); box-sizing:border-box; background:white;">
                        <option value="">-- Bitte wählen --</option>
                        <option value="ja" ${isJa ? 'selected' : ''}>Ja</option>
                        <option value="nein" ${isNein ? 'selected' : ''}>Nein</option>
                    </select>
                </div>
            `;
        } else if (q.type === 'select') {
            const opts = Array.isArray(q.options) ? q.options : (String(q.options || '').split(',').map(s => s.trim()).filter(Boolean));
            html += `
                <div>
                    <label for="${inputId}" style="font-size:0.88rem; font-weight:600; color:#475569;">${escapeHtml(q.title || 'Frage')} ${qReq}</label>
                    <select id="${inputId}" ${q.required ? 'required' : ''} style="width:100%; padding:9px 12px; border-radius:8px; border:1px solid #cbd5e1; margin-top:4px; font-size:max(1rem, 1em); box-sizing:border-box; background:white;">
                        <option value="">-- Bitte wählen --</option>
                        ${opts.map(o => `<option value="${escapeHtml(o)}" ${String(rawVal) === o ? 'selected' : ''}>${escapeHtml(o)}</option>`).join('')}
                    </select>
                </div>
            `;
        } else if (q.type === 'multiselect') {
            const opts = Array.isArray(q.options) ? q.options : (String(q.options || '').split(',').map(s => s.trim()).filter(Boolean));
            const checkedArr = Array.isArray(rawVal) ? rawVal : (rawVal ? [rawVal] : []);
            html += `
                <fieldset class="poll-fieldset">
                    <legend style="font-size:0.88rem; font-weight:600; color:#475569; margin-bottom:6px; padding:0;">${escapeHtml(q.title || 'Frage')} ${qReq}</legend>
                    <div style="display:flex; flex-direction:column; gap:6px;">
                        ${opts.map((o, oIdx) => `
                            <label for="poll-q-cb-${t.id}-${q.id}-${oIdx}" style="display:flex; align-items:center; gap:8px; font-size:0.9rem; color:#334155; cursor:pointer; margin-bottom:0;">
                                <input type="checkbox" id="poll-q-cb-${t.id}-${q.id}-${oIdx}" name="poll-q-cb-${t.id}-${q.id}" value="${escapeHtml(o)}" ${checkedArr.includes(o) ? 'checked' : ''} style="width:18px; height:18px; accent-color:var(--primary);">
                                <span>${escapeHtml(o)}</span>
                            </label>
                        `).join('')}
                    </div>
                </fieldset>
            `;
        } else if (q.type === 'date') {
            const val = rawVal !== undefined ? String(rawVal) : '';
            html += `
                <div>
                    <label for="${inputId}" style="font-size:0.88rem; font-weight:600; color:#475569;">${escapeHtml(q.title || 'Datum')} ${qReq}</label>
                    <input type="date" id="${inputId}" value="${escapeHtml(val)}" ${q.required ? 'required' : ''} style="width:100%; padding:9px 12px; border-radius:8px; border:1px solid #cbd5e1; margin-top:4px; font-size:max(1rem, 1em); box-sizing:border-box;">
                </div>
            `;
        } else if (q.type === 'time') {
            const val = rawVal !== undefined ? String(rawVal) : '';
            html += `
                <div>
                    <label for="${inputId}" style="font-size:0.88rem; font-weight:600; color:#475569;">${escapeHtml(q.title || 'Uhrzeit')} ${qReq}</label>
                    <input type="time" id="${inputId}" value="${escapeHtml(val)}" ${q.required ? 'required' : ''} style="width:100%; padding:9px 12px; border-radius:8px; border:1px solid #cbd5e1; margin-top:4px; font-size:max(1rem, 1em); box-sizing:border-box;">
                </div>
            `;
        }
    });
    html += `</div>`;
    return html;
}

function buildPollAnswersSummaryHtml(t) {
    const questions = Array.isArray(t.questions_schema) ? t.questions_schema : [];
    if (questions.length === 0 || !t.answers || typeof t.answers !== 'object') return '';
    const parts = [];
    questions.forEach(q => {
        const ans = t.answers[q.id];
        if (ans !== undefined && ans !== null && ans !== '') {
            let ansTxt = '';
            if (Array.isArray(ans)) ansTxt = ans.join(', ');
            else if (typeof ans === 'boolean') ansTxt = ans ? 'Ja' : 'Nein';
            else ansTxt = String(ans);
            if (ansTxt.trim()) {
                parts.push(`${escapeHtml(q.title || 'Frage')}: <strong>${escapeHtml(ansTxt)}</strong>`);
            }
        }
    });
    if (parts.length === 0) return '';
    return `
        <div style="margin: 10px 0; padding: 10px 14px; background: rgba(14, 165, 233, 0.08); border: 1px solid rgba(14, 165, 233, 0.25); border-radius: 8px; font-size: 0.88rem; color: #0369a1; display: flex; flex-direction: column; gap: 4px; text-align: left;">
            <span style="font-weight: 700; font-size: 0.8rem; text-transform: uppercase; letter-spacing: 0.5px; opacity: 0.85;">Deine Zusatzangaben:</span>
            ${parts.map(p => `<div>• ${p}</div>`).join('')}
        </div>
    `;
}

function renderTermine(data, activeLizenz, options = {}) {
    const showCleaning = Boolean(options && options.showCleaning);
    const wrap = document.getElementById("termine");
    const heroWrap = document.getElementById("hero-rsvps");
    const currentYear = new Date().getFullYear();
    const months = ["Jan.", "Feb.", "März", "April", "Mai", "Juni", "Juli", "Aug.", "Sept.", "Okt.", "Nov.", "Dez."];
    const days = ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"];

    const parseEventDate = (obj) => {
        if (!obj) return null;
        let str = (obj.datum_iso || obj.datum || '').toString().trim();
        if (!str) return null;
        if (str.includes('.')) {
            const parts = str.split('.');
            if (parts.length >= 3) {
                const d = parseInt(parts[0], 10);
                const m = parseInt(parts[1], 10) - 1;
                const y = parseInt(parts[2], 10);
                if (!isNaN(y) && !isNaN(m) && !isNaN(d)) return new Date(y, m, d);
            }
        }
        if (str.includes('-')) {
            const datePart = str.split('T')[0];
            const parts = datePart.split('-');
            if (parts.length === 3) {
                const y = parseInt(parts[0], 10);
                const m = parseInt(parts[1], 10) - 1;
                const d = parseInt(parts[2], 10);
                if (!isNaN(y) && !isNaN(m) && !isNaN(d)) return new Date(y, m, d);
            }
        }
        const fallback = new Date(str);
        return isNaN(fallback.getTime()) ? null : fallback;
    };

    wrap.innerHTML = "";
    if (heroWrap) heroWrap.innerHTML = "";
    
    let normalCount = 0;
    let listHtml = "";

    data.forEach(t => {
        // "Abgesagt" ignorieren; Google-Reinigungs-Termine nur anzeigen, wenn explizit gewünscht (Filter "Haus")
        if (t.status === "abgesagt") return;
        const isExtern = t.typ === "extern";
        const isCleaning = isCleaningTermin(t);
        if (isCleaning && !showCleaning) return;

        // Vorbereitung des Google Maps Links
        const mapQuery = encodeURIComponent(t.map || (t.ort + " Muhen"));
        const mapLink = `https://www.google.com/maps/search/?api=1&query=${mapQuery}`;
        
        // Datum konvertieren
        const dObj = parseEventDate(t);
        if (!dObj) return; // Ohne Datum kein Eintrag

        const weekday = days[dObj.getDay()];
        const dateDisplay = `${dObj.getDate()}. ${months[dObj.getMonth()]}`;
        const yearVal = dObj.getFullYear();
        const subLine = (yearVal !== currentYear) ? `${weekday} '${yearVal.toString().substring(2)}` : weekday;

        // POLL-KARTE (Auswaertsschiessen mit Optionen)
        if (t.isRSVP && t.options && t.options.length > 0 && heroWrap) {
            renderPollCard(t, heroWrap);
            return;
        }

        // HERO CARD RENDERING
        if (t.isRSVP && heroWrap) {
            const hasAnswered = t.attending === true || t.attending === "true" || t.attending === false || t.attending === "false";
            
            // Tracking: Dem Backend sagen, dass diese Karte gesehen wurde (nur wenn noch nicht geantwortet)
            if (activeLizenz && !hasAnswered) trackRSVPView(t.id, activeLizenz);

            const isAttending = t.attending === true || t.attending === "true";
            
            const safeIdJs = escapeJsAttr(t.id);
            const safeIdAttr = escapeHtml(t.id);
            let onYesClick = `submitRSVP('${safeIdJs}', true)`;
            const hasDynamicQuestions = Array.isArray(t.questions_schema) && t.questions_schema.length > 0;
            if (t.frage_begleitung || t.frage_essen || hasDynamicQuestions) {
                const cCount = (t.count !== undefined && t.count !== null && t.count !== "") ? Number(t.count) : 1;
                const cEssen = (t.essen !== undefined && t.essen !== null && t.essen !== "") ? Number(t.essen) : ((t.food !== undefined && t.food !== null && t.food !== "") ? Number(t.food) : 1);
                const cVegi = (t.vegi !== undefined && t.vegi !== null && t.vegi !== "") ? Number(t.vegi) : 0;
                onYesClick = `openRSVPForm('${safeIdJs}', ${!!t.frage_begleitung}, ${!!t.frage_essen}, ${cCount}, ${cEssen}, ${cVegi})`;
            }

            let onNoClick = `openAbmeldeForm('${safeIdJs}')`;
            if (t.frage_grund === false || t.frage_grund === "false") {
                onNoClick = `submitRSVP('${safeIdJs}', false)`;
            }

            let docButton = '';
            if (t.dokument_url) {
                const urls = t.dokument_url.split(',').map(u => sanitizeSafeUrl(u)).filter(Boolean);
                docButton = `<div style="margin-top: 5px; margin-bottom: 12px; display: flex; flex-direction: column; gap: 8px; align-items: center; width: 100%;">`;
                urls.forEach((url, idx) => {
                    let label = `📄 Dokument / Beilage`;
                    if (urls.length > 1) {
                        if (idx === 0) label = `📄 1. Einladung zur GV`;
                        else if (idx === 1) label = `📄 2. Protokoll GV`;
                        else if (idx === 2) label = `📄 3. Jahresbericht`;
                        else label = `📄 Beilage ${idx + 1}`;
                    } else {
                        label = `📄 Einladung / Dokument öffnen`;
                    }
                    docButton += `
                        <a href="${escapeHtml(url)}" target="_blank" rel="noopener" class="hero-doc-btn" style="margin: 0; width: 85%; max-width: 280px; box-sizing: border-box;">
                             ${escapeHtml(label)}
                        </a>
                    `;
                });
                docButton += `</div>`;
            }

            let detailsBlock = '';
            if (t.details) {
                detailsBlock = `
                    <div style="margin-top: 10px; margin-bottom: 10px; width: 100%;">
                        <button class="hero-details-toggle" type="button" aria-expanded="false" aria-controls="details-content-${safeIdAttr}" data-label-closed="📝 Details &amp; Traktanden anzeigen" data-label-open="✕ Details ausblenden">
                            📝 Details &amp; Traktanden anzeigen
                        </button>
                        <div id="details-content-${safeIdAttr}" class="hero-details-content" style="display: none;">
                            ${escapeHtml(t.details).replace(/\n/g, '<br>')}
                        </div>
                    </div>
                `;
            }

            let bodyContent = '';
            
            if (isAttending) {
                let summaryBox = '';
                const parts = [];
                if (t.frage_begleitung && t.count && Number(t.count) > 1) {
                    parts.push(`👥 <strong>${t.count}</strong> Personen angemeldet`);
                }
                if (t.frage_essen) {
                    const eCount = Number(t.essen) || 0;
                    const vCount = Number(t.vegi) || 0;
                    if (eCount > 0 || vCount > 0) {
                        const foodArr = [];
                        if (eCount > 0) foodArr.push(`${eCount}x Standard`);
                        if (vCount > 0) foodArr.push(`${vCount}x Vegi`);
                        parts.push(`🍽️ Menü: <strong>${foodArr.join(', ')}</strong>`);
                    }
                }
                if (hasDynamicQuestions && t.answers && typeof t.answers === 'object') {
                    t.questions_schema.forEach(q => {
                        const ans = t.answers[q.id];
                        if (ans !== undefined && ans !== null && ans !== '') {
                            let ansTxt = '';
                            if (Array.isArray(ans)) ansTxt = ans.join(', ');
                            else if (typeof ans === 'boolean') ansTxt = ans ? 'Ja' : 'Nein';
                            else ansTxt = String(ans);
                            if (ansTxt.trim()) {
                                parts.push(`${escapeHtml(q.title || 'Frage')}: <strong>${escapeHtml(ansTxt)}</strong>`);
                            }
                        }
                    });
                }
                if (parts.length > 0) {
                    summaryBox = `
                        <div style="margin: 8px 0 12px 0; padding: 10px 14px; background: rgba(16, 185, 129, 0.08); border: 1px solid rgba(16, 185, 129, 0.25); border-radius: 8px; font-size: 0.88rem; color: #065f46; display: flex; flex-direction: column; gap: 4px; text-align: left; width: 100%; box-sizing: border-box;">
                            <span style="font-weight: 700; font-size: 0.8rem; text-transform: uppercase; letter-spacing: 0.5px; opacity: 0.85; margin-bottom: 2px;">Deine Rückmeldung:</span>
                            ${parts.map(p => `<div>• ${p}</div>`).join('')}
                        </div>
                    `;
                }

                bodyContent = `<div class="hero-chip success" style="margin-bottom:0; align-self:center;">✅ Angemeldet</div>`;
                bodyContent += summaryBox;
                if (t.dokument_url) bodyContent += docButton;
                if (t.details) bodyContent += detailsBlock;
                if (t.frage_begleitung || t.frage_essen || hasDynamicQuestions) {
                    bodyContent += `<button type="button" class="hero-link" style="color:var(--primary); font-weight:bold; margin-top:5px;" onclick="${onYesClick}">Details ändern</button>`;
                }
                bodyContent += `<button type="button" class="hero-link" style="margin-top:5px;" onclick="${onNoClick}">Absagen</button>`;

            } else if (hasAnswered && !isAttending) {
                bodyContent = `<div class="hero-chip error" style="align-self:center;">❌ Abgemeldet</div>`;
                if (t.dokument_url) bodyContent += docButton;
                if (t.details) bodyContent += detailsBlock;
                bodyContent += `<button type="button" class="hero-link" onclick="${onYesClick}">Doch Anmelden</button>`;
            } else {
                bodyContent = `
                    <h3 style="margin-top:0; color:#1e293b; font-size:1.2rem;">${escapeHtml(t.titel)}</h3>
                    <p style="color:#64748b; font-size:0.9rem; font-weight:600; margin-bottom:15px;">📅 ${escapeHtml(dateDisplay)} ${yearVal !== currentYear ? escapeHtml(yearVal) : ''}</p>
                    ${docButton}
                    ${detailsBlock}
                    <p class="hero-subtitle">Bist du dabei?</p>
                    <div class="hero-actions">
                        <button type="button" class="hero-btn success" onclick="${onYesClick}">Ja, sicher</button>
                        <button type="button" class="hero-btn error" onclick="${onNoClick}">Nein</button>
                    </div>`;
            }

            if (t.showParticipants) {
                prefetchParticipants(t.id);
                bodyContent += `<button type="button" class="hero-link participants" onclick="showParticipants('${safeIdJs}')">👥 Teilnehmer anzeigen</button>`;
            }

            if (hasAnswered) {
                // COMPACT ACCORDION MODE
                heroWrap.insertAdjacentHTML('beforeend', `
                <div class="hero-card compact" id="rsvp-${safeIdAttr}">
                    <button type="button" class="compact-header" data-compact-target="hero-body-${safeIdAttr}" aria-expanded="false" aria-controls="hero-body-${safeIdAttr}">
                        <span class="compact-info">
                            <strong>${escapeHtml(t.titel)}</strong>
                            <span>📅 ${escapeHtml(dateDisplay)}</span>
                        </span>
                        <span class="hero-chip ${isAttending ? 'success' : 'error'}" style="margin:0; padding:6px 12px; font-size:1.2rem;">
                            ${isAttending ? '✅' : '❌'}
                        </span>
                    </button>
                    <div class="compact-body" id="hero-body-${safeIdAttr}" style="display:none; flex-direction:column; text-align:center;">
                        ${bodyContent}
                    </div>
                </div>`);
            } else {
                // NORMAL MODE (Unanswered)
                heroWrap.insertAdjacentHTML('beforeend', `
                <div class="hero-card" id="rsvp-${safeIdAttr}">
                    <div class="hero-card-inner" style="display:flex; flex-direction:column; text-align:center;">
                        ${bodyContent}
                    </div>
                </div>`);
            }
        }

        normalCount++;
        const safeMapLink = sanitizeSafeUrl(mapLink) || '#';
        const safeDocUrls = t.dokument_url ? t.dokument_url.split(',').map(u => sanitizeSafeUrl(u)).filter(Boolean) : [];
        // Render HTML
        listHtml += `
        <div class="termin-row ${isExtern ? 'extern' : ''}">
            <div class="termin-date">
                <span class="date-main">${escapeHtml(dateDisplay)}</span>
                <span class="date-sub">${escapeHtml(subLine)}</span>
            </div>
            <div class="termin-content">
                <span class="termin-title">${isCleaning ? '🧹 ' : (isExtern ? '🏠 ' : '')}${escapeHtml(t.titel)}</span>
                <div class="termin-meta">
                    <a href="${escapeHtml(safeMapLink)}" target="_blank" rel="noopener" class="map-link">
                        <span>${isExtern ? 'Schützenhaus' : '📍 ' + escapeHtml(t.ort || 'Muhen')}</span>
                    </a>
                    ${t.start ? `<span>🕒 ${escapeHtml(t.start)}</span>` : ""}
                </div>
                ${t.status === 'provisorisch' ? '<span class="badge-prov">Provisorisch</span>' : ''}
                ${isExtern ? `<span class="badge-extern">${isCleaning ? 'Reinigung' : 'Haus belegt'}</span>` : ''}
                ${t.isRSVP ? `
                    <button type="button" class="badge-prov badge-rsvp-jump" data-jump-rsvp="${safeIdAttr}" style="background:${t.attending === true || t.attending === 'true' ? '#dcfce7; color:#15803d; border-color:#bbf7d0;' : (t.attending === false || t.attending === 'false' ? '#fee2e2; color:#b91c1c; border-color:#fecaca;' : '#e0f2fe; color:#0369a1; border-color:#bae6fd;')} font-size:0.75rem; font-weight:600; padding:2px 8px; border-radius:10px;">
                        ${t.attending === true || t.attending === 'true' ? '✅ Angemeldet' : (t.attending === false || t.attending === 'false' ? '❌ Abgemeldet' : '📩 Anmeldung')}
                    </button>
                ` : ''}
                ${safeDocUrls.length > 0 ? `
                    <div style="display:flex; flex-wrap:wrap; gap:5px; margin-top:5px;">
                        ${safeDocUrls.map((url, idx, arr) => `
                            <a href="${escapeHtml(url)}" target="_blank" rel="noopener" class="badge-doc">
                                📄 ${arr.length > 1 ? `Dokument ${idx + 1}` : 'Dokument / Einladung'}
                            </a>
                        `).join('')}
                    </div>` : ''}
            </div>
        </div>`;
    });

    wrap.innerHTML = (normalCount === 0) ? "Keine Termine gefunden." : listHtml;
}

function filterTermine(type, btn) {
    currentTermineFilter = type || 'all';
    document.querySelectorAll('.filter-btn').forEach(b => b.classList.remove('active'));
    if (btn) btn.classList.add('active');
    
    const userObj = JSON.parse(localStorage.getItem('sportschuetzen_user') || '{}');
    const activeLizenz = userObj.lizenz ? String(userObj.lizenz).padStart(6, '0') : '';

    renderFilteredTermine(activeLizenz);
}

function applyRundenPrefix(termine) {
    const rules = {
        "Gruppenmeisterschaft SSV": 3,
        "Gruppenmeisterschaft AGSV": 3,
        "Grenzland-Cup": 3,
        "Mannschaftsmeisterschaft": 7
    };

    const counters = {};

    return termine.map(t => {
        const title = t.titel.trim();

        // Finals oder Sonderformen NICHT anfassen
        if (title.toLowerCase().startsWith("final")) return t;

        for (const baseTitle in rules) {
            if (title === baseTitle) {
                counters[baseTitle] = (counters[baseTitle] || 0) + 1;

                // Sicherheit: nicht über max. Runden hinaus
                if (counters[baseTitle] <= rules[baseTitle]) {
                    return {
                        ...t,
                        titel: `${counters[baseTitle]}. Runde ${title}`
                    };
                }
            }
        }
        return t;
    });
}


// ==============================================================================
//  LOGIN & SSO AUTHENTIFIZIERUNG (Supabase Single Source of Truth)
// ==============================================================================
let allUsers = [];
let supaClientApp = null;
window._ssoPendingEmail = null;
window._ssoResolvedData = null;

const SUPABASE_APP_URL = "https://supabase-muhen.danfamily.uk";

function getAppSupabase() {
    if (!supaClientApp && typeof window.supabase !== 'undefined' && typeof window.supabase.createClient === 'function') {
        try {
            supaClientApp = window.supabase.createClient(SUPABASE_APP_URL, SUPABASE_ANON_KEY, {
                auth: {
                    persistSession: true,
                    autoRefreshToken: true,
                    storageKey: 'sb-supabase-muhen-auth-token'
                }
            });
            supaClientApp.auth.onAuthStateChange((_event, session) => {
                window._supabaseAccessToken = session?.access_token || null;
            });
        } catch (err) {
            console.error("Fehler beim Erstellen des App-Supabase-Clients:", err);
        }
    }
    return supaClientApp;
}

// ==============================================================================
//  LOGIN UI HELPER & STATE
// ==============================================================================

const APP_EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
window._pendingAuthUser = null;
window._requiredPasswordMinLength = 8;

function isValidAppEmail(val) {
    return APP_EMAIL_REGEX.test(String(val || '').trim());
}

function formatAppAuthError(err, minLen) {
    const raw = String(err?.message || err || '');
    const lower = raw.toLowerCase();
    if (lower.includes('zu viele fehlgeschlagene')) return raw;
    if (lower.includes('over_email_send_rate_limit') || lower.includes('rate limit')) {
        return 'Aus Sicherheitsgründen kann nur eine Anfrage pro Minute gesendet werden. Bitte warte kurz.';
    }
    if (lower.includes('pwned') || lower.includes('known to be weak') || lower.includes('easy to guess') || lower.includes('breach') || lower.includes('compromised')) {
        return 'Dieses Passwort ist in bekannten Datenlecks aufgetaucht und darf nicht verwendet werden. Bitte wähle ein anderes Passwort.';
    }
    if (lower.includes('weak_password') || lower.includes('password should be at least')) {
        return `Das Passwort muss mindestens ${minLen || 8} Zeichen lang sein und darf nicht in bekannten Datenlecks vorkommen.`;
    }
    if (lower.includes('same_password') || lower.includes('different from the old password')) {
        return 'Bitte wähle ein neues Passwort, das sich vom bisherigen unterscheidet.';
    }
    if (lower.includes('aal2') || (lower.includes('mfa') && lower.includes('required'))) {
        return 'Für die Passwortänderung ist zuerst eine 2FA-Bestätigung (6-stelliger Authenticator-Code) erforderlich.';
    }
    if (lower.includes('invalid login credentials')) {
        return 'E-Mail-Adresse oder Passwort ungültig. Falls du noch kein Passwort festgelegt hast, nutze «Passwort festlegen / vergessen».';
    }
    if (lower.includes('email not confirmed')) {
        return 'Deine E-Mail-Adresse wurde noch nicht bestätigt. Bitte nutze «Passwort festlegen / vergessen».';
    }
    return raw || 'Anmeldung fehlgeschlagen. Bitte überprüfe deine Eingaben.';
}

async function buildSyncedAppUser(supa, authUser) {
    const { data: syncRes, error: syncErr } = await supa.rpc('sync_member_auth_session');
    if (syncErr || !syncRes || !syncRes.success) {
        return null;
    }
    const rawId = syncRes.person_number || syncRes.address_number || authUser.id;
    const rawLiz = syncRes.person_number || syncRes.address_number || '';
    return {
        id: String(rawId),
        lizenz: rawLiz ? String(rawLiz).padStart(6, '0') : '',
        person_number: syncRes.person_number || null,
        address_number: syncRes.address_number || null,
        vorname: syncRes.firstname || syncRes.display_name,
        nachname: syncRes.lastname || '',
        name: syncRes.display_name,
        email: syncRes.email || authUser.email,
        role: syncRes.primary_role || 'member',
        roles: syncRes.roles || ['member'],
        is_board: Boolean(syncRes.is_board),
        is_passive: Boolean(syncRes.is_passive),
        personenkreis: syncRes.personenkreis || (syncRes.is_passive ? 'passiv' : 'aktiv')
    };
}

window.togglePasswordVisibility = function(inputId, iconId, btnId) {
    const inp = document.getElementById(inputId);
    const icon = document.getElementById(iconId);
    const btn = document.getElementById(btnId || 'login-pw-toggle-btn');
    if (!inp) return;
    if (inp.type === 'password') {
        inp.type = 'text';
        if (icon) icon.textContent = '🙈';
        if (btn) {
            btn.setAttribute('aria-pressed', 'true');
            btn.setAttribute('aria-label', 'Passwort ausblenden');
        }
    } else {
        inp.type = 'password';
        if (icon) icon.textContent = '👁️';
        if (btn) {
            btn.setAttribute('aria-pressed', 'false');
            btn.setAttribute('aria-label', 'Passwort anzeigen');
        }
    }
};

window.showMainLogin = function() {
    clearSsoResendCooldown();
    const mainStep = document.getElementById('login-step-main');
    const ssoStep = document.getElementById('sso-step-input');
    const verifyStep = document.getElementById('sso-step-verify');
    const mfaStep = document.getElementById('sso-step-mfa');
    const setPwStep = document.getElementById('sso-step-set-password');
    const errDiv = document.getElementById('login-error');
    const infoDiv = document.getElementById('login-info');
    if (mainStep) mainStep.style.display = 'block';
    if (ssoStep) ssoStep.style.display = 'none';
    if (verifyStep) verifyStep.style.display = 'none';
    if (mfaStep) mfaStep.style.display = 'none';
    if (setPwStep) setPwStep.style.display = 'none';
    if (errDiv) errDiv.style.display = 'none';
    if (infoDiv) infoDiv.style.display = 'none';
};

window._pendingMfaAfterAction = null;
window._pendingMfaFactorId = null;

async function needsAppMfaElevation(supa) {
    if (!supa || !supa.auth || !supa.auth.mfa || typeof supa.auth.mfa.getAuthenticatorAssuranceLevel !== 'function') {
        return false;
    }
    try {
        const { data, error } = await supa.auth.mfa.getAuthenticatorAssuranceLevel();
        return Boolean(!error && data && data.nextLevel === 'aal2' && data.currentLevel !== 'aal2');
    } catch (_) {
        return false;
    }
}

window.showMfaStep = async function(afterAction) {
    window._pendingMfaAfterAction = afterAction || null;
    window._pendingMfaFactorId = null;

    const mainStep = document.getElementById('login-step-main');
    const ssoStep = document.getElementById('sso-step-input');
    const verifyStep = document.getElementById('sso-step-verify');
    const mfaStep = document.getElementById('sso-step-mfa');
    const setPwStep = document.getElementById('sso-step-set-password');
    const errDiv = document.getElementById('sso-mfa-error');
    const codeInput = document.getElementById('sso-mfa-code');

    if (mainStep) mainStep.style.display = 'none';
    if (ssoStep) ssoStep.style.display = 'none';
    if (verifyStep) verifyStep.style.display = 'none';
    if (setPwStep) setPwStep.style.display = 'none';
    if (mfaStep) mfaStep.style.display = 'block';
    if (errDiv) errDiv.style.display = 'none';

    const supa = getAppSupabase();
    if (supa && supa.auth && supa.auth.mfa) {
        try {
            const { data: factorsData } = await supa.auth.mfa.listFactors();
            const verifiedTotp = (factorsData?.totp || []).find(f => f.status === 'verified');
            window._pendingMfaFactorId = verifiedTotp?.id || null;
        } catch (_) {
            window._pendingMfaFactorId = null;
        }
    }

    if (codeInput) {
        codeInput.value = '';
        codeInput.focus();
    }
};

window.verifyAppMfaCode = async function() {
    const codeInput = document.getElementById('sso-mfa-code');
    const errorDiv = document.getElementById('sso-mfa-error');
    const btn = document.getElementById('sso-mfa-btn');
    const code = (codeInput?.value || '').replace(/\s+/g, '');

    if (!/^[0-9]{6}$/.test(code)) {
        if (errorDiv) {
            errorDiv.textContent = 'Bitte gib den 6-stelligen Zifferncode aus deiner Authenticator-App ein.';
            errorDiv.style.display = 'block';
        }
        return;
    }

    if (errorDiv) errorDiv.style.display = 'none';
    if (btn) {
        btn.disabled = true;
        btn.textContent = 'Prüfe Code...';
    }

    try {
        const supa = getAppSupabase();
        if (!supa || !supa.auth || !supa.auth.mfa) {
            throw new Error('2FA-Dienst momentan nicht verfügbar.');
        }

        let factorId = window._pendingMfaFactorId;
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

        try {
            const { data: sessionData } = await supa.auth.getSession();
            if (sessionData?.session?.access_token) {
                window._supabaseAccessToken = sessionData.session.access_token;
            }
        } catch (_) {}

        const after = window._pendingMfaAfterAction;
        window._pendingMfaAfterAction = null;
        window._pendingMfaFactorId = null;

        if (after && after.type === 'set_password') {
            showSetPasswordStep(after.minLen, after.customHint);
        } else if (window._pendingAuthUser) {
            const authed = window._pendingAuthUser;
            window._pendingAuthUser = null;
            finishSuccessfulLogin(authed, 'mfa');
        } else {
            showMainLogin();
        }
    } catch (err) {
        console.error('2FA Verifikationsfehler:', err);
        if (errorDiv) {
            errorDiv.textContent = 'Ungültiger Code oder abgelaufene Prüfung. Bitte prüfe deine Authenticator-App und versuche es erneut.';
            errorDiv.style.display = 'block';
        }
        if (codeInput) {
            codeInput.value = '';
            codeInput.focus();
        }
    } finally {
        if (btn) {
            btn.disabled = false;
            btn.textContent = '🔐 Code bestätigen & weiter';
        }
    }
};

window.cancelAppMfaStep = async function() {
    window._pendingMfaAfterAction = null;
    window._pendingMfaFactorId = null;
    window._pendingAuthUser = null;
    try {
        const supa = getAppSupabase();
        if (supa && supa.auth) await supa.auth.signOut();
    } catch (_) {}
    window._supabaseAccessToken = null;
    showMainLogin();
};

async function proceedToSetPasswordOrMfa(supa, minLen, customHint) {
    if (await needsAppMfaElevation(supa)) {
        await window.showMfaStep({ type: 'set_password', minLen, customHint });
        return;
    }
    showSetPasswordStep(minLen, customHint);
}

window.showSetPasswordStep = function(minLen, customHint) {
    const reqLen = minLen || 8;
    window._requiredPasswordMinLength = reqLen;

    const mainStep = document.getElementById('login-step-main');
    const ssoStep = document.getElementById('sso-step-input');
    const verifyStep = document.getElementById('sso-step-verify');
    const mfaStep = document.getElementById('sso-step-mfa');
    const setPwStep = document.getElementById('sso-step-set-password');
    const hintDiv = document.getElementById('sso-pw-policy-hint');
    const errDiv = document.getElementById('sso-set-pw-error');
    const emailInp = document.getElementById('sso-set-pw-email');
    const pw1 = document.getElementById('sso-new-password');
    const pw2 = document.getElementById('sso-confirm-password');

    if (mainStep) mainStep.style.display = 'none';
    if (ssoStep) ssoStep.style.display = 'none';
    if (verifyStep) verifyStep.style.display = 'none';
    if (mfaStep) mfaStep.style.display = 'none';
    if (setPwStep) setPwStep.style.display = 'block';
    if (errDiv) errDiv.style.display = 'none';

    if (emailInp) {
        emailInp.value = (window._pendingAuthUser && window._pendingAuthUser.email) || window._ssoPendingEmail || '';
    }
    if (hintDiv) {
        hintDiv.textContent = customHint || (reqLen >= 12
            ? 'Da du Vorstandsrechte besitzt, muss dein neues Passwort mindestens 12 Zeichen lang sein.'
            : 'Bitte wähle ein sicheres Passwort mit mindestens 8 Zeichen.');
    }
    if (pw1) {
        pw1.value = '';
        pw1.minLength = reqLen;
        pw1.setAttribute('passwordrules', `minlength: ${reqLen};`);
        pw1.placeholder = `Mindestens ${reqLen} Zeichen`;
        pw1.focus();
    }
    if (pw2) {
        pw2.value = '';
        pw2.minLength = reqLen;
    }
};

window.openForgotPinOrOtp = function() {
    const mainStep = document.getElementById('login-step-main');
    const ssoStep = document.getElementById('sso-step-input');
    const verifyStep = document.getElementById('sso-step-verify');
    const mfaStep = document.getElementById('sso-step-mfa');
    const setPwStep = document.getElementById('sso-step-set-password');
    const directInput = document.getElementById('login-direct-identifier');
    const mailInput = document.getElementById('sso-mail-identifier');
    const errDiv = document.getElementById('sso-mail-error');

    if (mainStep) mainStep.style.display = 'none';
    if (verifyStep) verifyStep.style.display = 'none';
    if (mfaStep) mfaStep.style.display = 'none';
    if (setPwStep) setPwStep.style.display = 'none';
    if (ssoStep) ssoStep.style.display = 'block';
    if (errDiv) errDiv.style.display = 'none';

    const currentVal = (directInput?.value || '').trim();
    if (mailInput) {
        mailInput.value = isValidAppEmail(currentVal) ? currentVal : '';
        mailInput.focus();
    }
};

function maskEmail(email) {
    if (!email || !email.includes('@')) return email || '';
    const parts = email.split('@');
    const user = parts[0];
    const domain = parts[1];
    const visibleUser = user.length > 2 ? user.substring(0, 2) + '***' : user.substring(0, 1) + '***';
    const domParts = domain.split('.');
    const maskedDom = domParts[0].length > 2 ? domParts[0].substring(0, 2) + '***' : domParts[0].substring(0, 1) + '***';
    const tld = domParts.slice(1).join('.');
    return `${visibleUser}@${maskedDom}.${tld}`;
}

window.resetSsoForm = function() {
    showMainLogin();
    window._ssoPendingEmail = null;
    window._ssoResolvedData = null;
    window._pendingAuthUser = null;
};

// --- HASHING FUNKTION (SHA-256) ---
async function sha256(message) {
    const msgBuffer = new TextEncoder().encode(message);
    const hashBuffer = await crypto.subtle.digest('SHA-256', msgBuffer);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
}

async function initLogin() {
    const wrapper = document.getElementById('app-wrapper');
    const loginOverlay = document.getElementById('login-overlay');

    // SSO-Check: Weiterleitungsparameter von Vereins-Homepage prüfen (strikte Origin-Validierung)
    const urlParams = new URLSearchParams(window.location.search);
    const redirectTarget = getValidatedRedirectTarget(urlParams);
    const hashStr = window.location.hash || '';
    const isSetPasswordAction = urlParams.get('action') === 'set_password'
        || hashStr.includes('type=recovery')
        || hashStr.includes('type=invite');

    const supa = getAppSupabase();
    let activeSession = null;
    if (supa && supa.auth) {
        try {
            const { data: sessionData } = await supa.auth.getSession();
            if (sessionData?.session?.access_token) {
                const sessionEmail = String(sessionData.session.user?.email || '').trim().toLowerCase();
                // Veraltete synthetische PIN-Session sofort bereinigen (Migration 150)
                if (/^pin_\d+@pin\.sportschuetzen-muhen\.local$/.test(sessionEmail)) {
                    try { await supa.auth.signOut(); } catch (_) {}
                    localStorage.removeItem('sportschuetzen_user');
                    localStorage.removeItem('sm_member_session');
                    window._supabaseAccessToken = null;
                } else {
                    activeSession = sessionData.session;
                    window._supabaseAccessToken = activeSession.access_token;
                }
            }
        } catch (_) {}
    }

    // Falls kein gültiges GoTrue-JWT vorliegt: veraltete lokale PIN-Reste bereinigen -> Login-Maske
    if (!activeSession) {
        localStorage.removeItem('sportschuetzen_user');
        localStorage.removeItem('sm_member_session');
        if (wrapper) wrapper.style.display = 'none';
        if (loginOverlay) loginOverlay.style.display = 'flex';
        showMainLogin();
        return;
    }

    // Falls Link aus Passwort-Setzen / Reset-Mail geöffnet wurde: zwingend neues Passwort verlangen
    if (isSetPasswordAction && activeSession.user) {
        const synced = await buildSyncedAppUser(supa, activeSession.user);
        window._pendingAuthUser = synced;
        if (wrapper) wrapper.style.display = 'none';
        if (loginOverlay) loginOverlay.style.display = 'flex';
        const minLen = synced && synced.is_board ? 12 : 8;
        await proceedToSetPasswordOrMfa(supa, minLen);
        return;
    }

    // 1. Bestehende lokale Session nur mit verifizierter GoTrue-Session verwenden
    const userStr = localStorage.getItem('sportschuetzen_user');
    if (userStr) {
        let user = JSON.parse(userStr);
        if (user.lizenz && user.lizenz.length < 6 && !isNaN(user.lizenz)) {
            user.lizenz = user.lizenz.padStart(6, '0');
            localStorage.setItem('sportschuetzen_user', JSON.stringify(user));
        }

        syncOneSignal(user);

        if (user && user.is_board && (window.location.search.includes('portal=vorstand') || urlParams.get('portal') === 'vorstand')) {
            const basePath = window.location.pathname.endsWith('/') ? window.location.pathname : window.location.pathname.substring(0, window.location.pathname.lastIndexOf('/') + 1);
            window.location.replace(window.location.origin + basePath + 'vorstand/index.html' + window.location.search + window.location.hash);
            return;
        }

        if (redirectTarget) {
            window.location.href = redirectTarget;
            return;
        }

        showApp(user);
        return;
    }

    // 2. Aktive GoTrue-Session ohne lokalen Cache -> Profil aus Supabase synchronisieren
    if (activeSession && activeSession.user) {
        let authedUser = null;
        try {
            authedUser = await buildSyncedAppUser(supa, activeSession.user);
        } catch (sErr) {
            console.warn("Konnte member_auth_session nicht synchronisieren:", sErr);
        }

        if (!authedUser) {
            try { await supa.auth.signOut(); } catch (_) {}
            if (wrapper) wrapper.style.display = 'none';
            if (loginOverlay) loginOverlay.style.display = 'flex';
            showMainLogin();
            return;
        }

        localStorage.setItem('sportschuetzen_user', JSON.stringify(authedUser));
        localStorage.setItem('sm_member_session', JSON.stringify(authedUser));
        syncOneSignal(authedUser);

        if (window.location.hash) {
            window.history.replaceState({}, document.title, window.location.pathname + window.location.search);
        }

        if (authedUser && authedUser.is_board && (window.location.search.includes('portal=vorstand') || urlParams.get('portal') === 'vorstand')) {
            const basePath = window.location.pathname.endsWith('/') ? window.location.pathname : window.location.pathname.substring(0, window.location.pathname.lastIndexOf('/') + 1);
            window.location.replace(window.location.origin + basePath + 'vorstand/index.html' + window.location.search + window.location.hash);
            return;
        }

        if (redirectTarget) {
            window.location.href = redirectTarget;
            return;
        }

        showApp(authedUser);
        return;
    }

    // 3. Fallback: Login-Maske anzeigen
    if (wrapper) wrapper.style.display = 'none';
    if (loginOverlay) loginOverlay.style.display = 'flex';
    showMainLogin();
}

// --- DIREKT-ANMELDUNG (E-Mail + Passwort via Supabase GoTrue) ---
window.doMemberLogin = async function() {
    const directInput = document.getElementById('login-direct-identifier');
    const pwdInput = document.getElementById('login-password');
    const errorDiv = document.getElementById('login-error');
    const btn = document.getElementById('login-btn');

    const email = (directInput?.value || '').trim().toLowerCase();
    const password = (pwdInput?.value || '');

    if (!isValidAppEmail(email) || !password) {
        if (errorDiv) {
            errorDiv.textContent = "Bitte gib eine gültige E-Mail-Adresse und dein Passwort ein.";
            errorDiv.style.display = 'block';
        }
        return;
    }

    if (errorDiv) errorDiv.style.display = 'none';
    if (btn) {
        btn.disabled = true;
        btn.textContent = "Prüfe Anmeldung...";
    }

    try {
        const supa = getAppSupabase();
        if (!supa || !supa.auth) {
            throw new Error("Anmeldedienst momentan nicht erreichbar. Bitte versuche es erneut.");
        }

        const { data: authData, error: authErr } = await supa.auth.signInWithPassword({
            email: email,
            password: password
        });

        if (authErr || !authData?.user) {
            throw new Error(formatAppAuthError(authErr));
        }

        if (authData.session?.access_token) {
            window._supabaseAccessToken = authData.session.access_token;
        }

        const authenticatedUser = await buildSyncedAppUser(supa, authData.user);
        if (!authenticatedUser) {
            try { await supa.auth.signOut(); } catch (_) {}
            throw new Error("Für diese E-Mail-Adresse ist kein aktives Vereinsprofil hinterlegt. Bitte wende dich an den Vorstand.");
        }

        // Soft-Migration: bestehendes Passwort entspricht noch nicht der neuen Mindestlänge
        const requiredLen = authenticatedUser.is_board ? 12 : 8;
        if (password.length < requiredLen) {
            window._pendingAuthUser = authenticatedUser;
            const hint = authenticatedUser.is_board
                ? 'Aus Sicherheitsgründen benötigen Vorstands- und Admin-Konten neu ein Passwort mit mindestens 12 Zeichen. Bitte lege jetzt ein neues Passwort fest.'
                : 'Aus Sicherheitsgründen benötigen Mitglieder-Konten neu ein Passwort mit mindestens 8 Zeichen. Bitte lege jetzt ein neues Passwort fest.';
            await proceedToSetPasswordOrMfa(supa, requiredLen, hint);
            return;
        }

        finishSuccessfulLogin(authenticatedUser, 'password');

    } catch (e) {
        console.error("Login Fehler:", e);
        if (errorDiv) {
            errorDiv.textContent = e.message || "Anmeldung fehlgeschlagen. Bitte überprüfe deine Zugangsdaten.";
            errorDiv.style.display = 'block';
        }
    } finally {
        if (btn) {
            btn.disabled = false;
            btn.textContent = "🔐 Anmelden";
        }
    }
};

// --- SCHRITT 2: Bestätigungscode per Mail anfordern (nur zum Passwort festlegen / zurücksetzen) ---
let _ssoResendTimer = null;
let _ssoResendRemaining = 0;

function clearSsoResendCooldown() {
    if (_ssoResendTimer) {
        clearInterval(_ssoResendTimer);
        _ssoResendTimer = null;
    }
    _ssoResendRemaining = 0;
    const resendBtn = document.getElementById('sso-resend-btn');
    if (resendBtn) {
        resendBtn.disabled = false;
        resendBtn.textContent = "🔄 Code nochmals senden";
    }
    const statusDiv = document.getElementById('sso-resend-status');
    if (statusDiv) {
        statusDiv.style.display = 'none';
        statusDiv.textContent = '';
    }
}

function startSsoResendCooldown(seconds = 60) {
    if (_ssoResendTimer) {
        clearInterval(_ssoResendTimer);
        _ssoResendTimer = null;
    }
    _ssoResendRemaining = Math.max(0, Number(seconds) || 60);
    const resendBtn = document.getElementById('sso-resend-btn');
    const syncBtn = () => {
        if (!resendBtn) return;
        if (_ssoResendRemaining > 0) {
            resendBtn.disabled = true;
            resendBtn.textContent = `🔄 Code nochmals senden (${_ssoResendRemaining}s)`;
        } else {
            resendBtn.disabled = false;
            resendBtn.textContent = "🔄 Code nochmals senden";
        }
    };
    syncBtn();
    if (_ssoResendRemaining > 0) {
        _ssoResendTimer = setInterval(() => {
            _ssoResendRemaining -= 1;
            syncBtn();
            if (_ssoResendRemaining <= 0) {
                clearInterval(_ssoResendTimer);
                _ssoResendTimer = null;
            }
        }, 1000);
    }
}

window.sendSsoOtpCode = async function() {
    const mailInput = document.getElementById('sso-mail-identifier');
    const errDiv = document.getElementById('sso-mail-error');
    const sendBtn = document.getElementById('sso-send-btn');
    const email = (mailInput?.value || '').trim().toLowerCase();

    if (!isValidAppEmail(email)) {
        if (errDiv) {
            errDiv.textContent = "Bitte gib eine gültige E-Mail-Adresse ein.";
            errDiv.style.display = 'block';
        }
        return;
    }

    if (errDiv) errDiv.style.display = 'none';
    if (sendBtn) {
        sendBtn.disabled = true;
        sendBtn.textContent = "Sende Code...";
    }

    try {
        const supa = getAppSupabase();
        if (!supa || !supa.auth) throw new Error("Supabase-Verbindung steht momentan nicht zur Verfügung.");

        window._ssoPendingEmail = email;

        const returnUrlObj = new URL(window.location.href.split('#')[0]);
        returnUrlObj.searchParams.set('action', 'set_password');
        const { error: otpErr } = await supa.auth.signInWithOtp({
            email: email,
            options: {
                emailRedirectTo: returnUrlObj.toString(),
                shouldCreateUser: true
            }
        });

        // Rate-Limit anzeigen, aber bei unbekannter E-Mail generisch fortfahren (kein Account-Enumeration-Leak)
        if (otpErr) {
            const msg = String(otpErr.message || '').toLowerCase();
            if (msg.includes('over_email_send_rate_limit') || msg.includes('rate limit')) {
                throw new Error(formatAppAuthError(otpErr));
            }
            console.info("OTP-Anfrage generisch behandelt.");
        }

        document.getElementById('sso-step-input').style.display = 'none';
        document.getElementById('sso-step-verify').style.display = 'block';
        document.getElementById('sso-sent-email').textContent = maskEmail(email);
        const resendStatus = document.getElementById('sso-resend-status');
        if (resendStatus) {
            resendStatus.style.display = 'none';
            resendStatus.textContent = '';
        }
        startSsoResendCooldown(60);
        const otpInput = document.getElementById('sso-otp-code');
        if (otpInput) {
            otpInput.value = '';
            otpInput.focus();
        }

    } catch (err) {
        console.error("OTP Sende-Fehler:", err);
        if (errDiv) {
            errDiv.textContent = err.message || "Fehler beim Versenden des Bestätigungscodes.";
            errDiv.style.display = 'block';
        }
    } finally {
        if (sendBtn) {
            sendBtn.disabled = false;
            sendBtn.textContent = "✉️ Bestätigungscode senden";
        }
    }
};

window.resendSsoOtpCode = async function() {
    const email = String(window._ssoPendingEmail || '').trim().toLowerCase();
    const errDiv = document.getElementById('sso-verify-error');
    const statusDiv = document.getElementById('sso-resend-status');
    const resendBtn = document.getElementById('sso-resend-btn');

    if (_ssoResendRemaining > 0) return;
    if (!isValidAppEmail(email)) {
        if (errDiv) {
            errDiv.textContent = "Bitte gib deine E-Mail-Adresse zuerst erneut ein.";
            errDiv.style.display = 'block';
        }
        return;
    }

    if (errDiv) errDiv.style.display = 'none';
    if (statusDiv) statusDiv.style.display = 'none';
    if (resendBtn) {
        resendBtn.disabled = true;
        resendBtn.textContent = "Sende neuen Code...";
    }

    let sentOk = false;
    try {
        const supa = getAppSupabase();
        if (!supa || !supa.auth) throw new Error("Supabase-Verbindung steht momentan nicht zur Verfügung.");

        const returnUrlObj = new URL(window.location.href.split('#')[0]);
        returnUrlObj.searchParams.set('action', 'set_password');
        const { error: otpErr } = await supa.auth.signInWithOtp({
            email: email,
            options: {
                emailRedirectTo: returnUrlObj.toString(),
                shouldCreateUser: true
            }
        });

        if (otpErr) {
            const msg = String(otpErr.message || '').toLowerCase();
            if (msg.includes('over_email_send_rate_limit') || msg.includes('rate limit')) {
                throw new Error(formatAppAuthError(otpErr));
            }
            console.info("OTP-Erneut-Anfrage generisch behandelt.");
        }

        sentOk = true;
        if (statusDiv) {
            statusDiv.textContent = "Neuer Code wurde angefordert (Absender: info@sportschuetzen-muhen.ch – bitte auch Spam-Ordner prüfen).";
            statusDiv.style.display = 'block';
        }
        startSsoResendCooldown(60);
    } catch (err) {
        console.error("OTP Resend-Fehler:", err);
        if (errDiv) {
            errDiv.textContent = err.message || "Fehler beim erneuten Versenden des Bestätigungscodes.";
            errDiv.style.display = 'block';
        }
    } finally {
        if (!sentOk && resendBtn && _ssoResendRemaining <= 0) {
            resendBtn.disabled = false;
            resendBtn.textContent = "🔄 Code nochmals senden";
        }
    }
};

// --- SCHRITT 3: 6-stelligen Code verifizieren -> weiter zu Schritt 4 (Passwort festlegen) ---
window.verifySsoOtpCode = async function() {
    const codeInput = document.getElementById('sso-otp-code');
    const errorDiv = document.getElementById('sso-verify-error');
    const verifyBtn = document.getElementById('sso-verify-btn');
    const code = (codeInput?.value || '').trim();

    if (!code || code.length < 6) {
        if (errorDiv) {
            errorDiv.textContent = "Bitte gib den 6-stelligen Bestätigungscode aus der E-Mail ein.";
            errorDiv.style.display = 'block';
        }
        return;
    }

    if (errorDiv) errorDiv.style.display = 'none';
    if (verifyBtn) {
        verifyBtn.disabled = true;
        verifyBtn.textContent = "Prüfe Code...";
    }

    try {
        const supa = getAppSupabase();
        if (!supa || !supa.auth) throw new Error("Supabase Auth nicht verfügbar.");

        const { data: authData, error: authErr } = await supa.auth.verifyOtp({
            email: window._ssoPendingEmail,
            token: code,
            type: 'email'
        });

        if (authErr || !authData?.user) throw authErr || new Error("Code ungültig.");

        if (authData.session?.access_token) {
            window._supabaseAccessToken = authData.session.access_token;
        }

        const syncedUser = await buildSyncedAppUser(supa, authData.user);
        if (!syncedUser) {
            try { await supa.auth.signOut(); } catch (_) {}
            throw new Error("Kein aktives Vereinsprofil für diese E-Mail-Adresse gefunden.");
        }

        window._pendingAuthUser = syncedUser;
        const minLen = syncedUser.is_board ? 12 : 8;
        await proceedToSetPasswordOrMfa(supa, minLen);

    } catch (err) {
        console.error("OTP Verifikationsfehler:", err);
        if (errorDiv) {
            errorDiv.textContent = (err.message && err.message.includes('Token has expired'))
                ? "Der Code ist abgelaufen. Bitte fordere einen neuen an."
                : "Ungültiger Bestätigungscode. Bitte überprüfe den 6-stelligen Code aus der E-Mail.";
            errorDiv.style.display = 'block';
        }
    } finally {
        if (verifyBtn) {
            verifyBtn.disabled = false;
            verifyBtn.textContent = "➡️ Code prüfen & Passwort festlegen";
        }
    }
};

// --- SCHRITT 4: Neues Passwort speichern & anmelden ---
window.submitSetNewPassword = async function() {
    const pw1Input = document.getElementById('sso-new-password');
    const pw2Input = document.getElementById('sso-confirm-password');
    const errorDiv = document.getElementById('sso-set-pw-error');
    const btn = document.getElementById('sso-set-pw-btn');

    const newPw = pw1Input?.value || '';
    const confirmPw = pw2Input?.value || '';
    const minLen = window._requiredPasswordMinLength || 8;

    if (newPw.length < minLen) {
        if (errorDiv) {
            errorDiv.textContent = `Das Passwort muss mindestens ${minLen} Zeichen lang sein.`;
            errorDiv.style.display = 'block';
        }
        return;
    }

    if (newPw !== confirmPw) {
        if (errorDiv) {
            errorDiv.textContent = "Die beiden Passwörter stimmen nicht überein.";
            errorDiv.style.display = 'block';
        }
        return;
    }

    if (errorDiv) errorDiv.style.display = 'none';
    if (btn) {
        btn.disabled = true;
        btn.textContent = "Speichere Passwort...";
    }

    try {
        const supa = getAppSupabase();
        if (!supa || !supa.auth) throw new Error("Supabase Auth nicht verfügbar.");

        const { data: updateData, error: updateErr } = await supa.auth.updateUser({
            password: newPw
        });

        if (updateErr) {
            throw new Error(formatAppAuthError(updateErr, minLen));
        }

        let authedUser = window._pendingAuthUser;
        if (!authedUser && updateData?.user) {
            authedUser = await buildSyncedAppUser(supa, updateData.user);
        }
        if (!authedUser) {
            throw new Error("Passwort gespeichert, aber Vereinsprofil konnte nicht geladen werden. Bitte melde dich neu an.");
        }

        window._pendingAuthUser = null;

        // ?action=set_password aus der URL entfernen
        const cleanUrl = new URL(window.location.href);
        cleanUrl.searchParams.delete('action');
        window.history.replaceState({}, document.title, cleanUrl.pathname + cleanUrl.search);

        finishSuccessfulLogin(authedUser, 'password_set');

    } catch (err) {
        console.error("Passwort-Speicherfehler:", err);
        if (errorDiv) {
            errorDiv.textContent = err.message || "Das Passwort konnte nicht gespeichert werden.";
            errorDiv.style.display = 'block';
        }
    } finally {
        if (btn) {
            btn.disabled = false;
            btn.textContent = "✅ Passwort speichern & anmelden";
        }
    }
};

function finishSuccessfulLogin(user, mode) {
    localStorage.setItem('sportschuetzen_user', JSON.stringify(user));
    localStorage.setItem('sm_member_session', JSON.stringify(user));
    syncOneSignal(user);

    // Sitzung in public.login_sessions auditieren
    try {
        fetch(`${SUPABASE_REST_URL}/login_sessions`, {
            method: 'POST',
            headers: { ...getSupabaseHeaders(), 'Content-Type': 'application/json', 'Prefer': 'return=minimal' },
            body: JSON.stringify({
                session_id: (mode || 'app') + '_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8),
                username: user.name,
                role: user.role,
                user_agent: navigator.userAgent || 'PWA'
            })
        }).catch(() => {});
    } catch (_) {}

    // SSO-Check: Wenn von Website weitergeleitet, direkt zurückleiten (Same-Origin Supabase-Session, ohne Query-Ticket, SEC-027)
    const urlParams = new URLSearchParams(window.location.search);
    const redirectTarget = getValidatedRedirectTarget(urlParams);
    if (redirectTarget) {
        window.location.href = redirectTarget;
        return;
    }

    // Falls Vorstandsportal angefordert wurde und Benutzer Vorstandsmitglied ist:
    if (user && user.is_board && (window.location.search.includes('portal=vorstand') || urlParams.get('portal') === 'vorstand')) {
        const basePath = window.location.pathname.endsWith('/') ? window.location.pathname : window.location.pathname.substring(0, window.location.pathname.lastIndexOf('/') + 1);
        window.location.replace(window.location.origin + basePath + 'vorstand/index.html' + window.location.search + window.location.hash);
        return;
    }

    const overlay = document.getElementById('login-overlay');
    if (overlay) overlay.style.display = 'none';
    showApp(user);
}

// --- LOGIN HILFE MODAL HANDLER ---
window.openLoginHelp = function() {
    const helpModal = document.getElementById('login-help-modal');
    if (!helpModal) return;
    if (typeof helpModal.showModal === 'function') {
        if (!helpModal.open) helpModal.showModal();
    } else {
        helpModal.setAttribute('open', '');
    }
};

window.closeLoginHelp = function() {
    const helpModal = document.getElementById('login-help-modal');
    if (!helpModal) return;
    if (typeof helpModal.close === 'function') {
        if (helpModal.open) helpModal.close();
    } else {
        helpModal.removeAttribute('open');
    }
};

function getAppUrls() {
    if (window.AppUrls && typeof window.AppUrls.getAppUrls === 'function') {
        return window.AppUrls.getAppUrls();
    }
    return {
        root: 'https://app.sportschuetzen-muhen.ch/',
        webApp: 'https://app.sportschuetzen-muhen.ch/index.html',
        portal: 'https://app.sportschuetzen-muhen.ch/vorstand/index.html',
        kasse: 'https://kasse.sportschuetzen-muhen.ch/',
        websiteBase: 'https://sportschuetzen-muhen.ch/',
        website: 'https://sportschuetzen-muhen.ch/index.html',
        intern: 'https://sportschuetzen-muhen.ch/intern.html',
        vereinGalerie: 'https://sportschuetzen-muhen.ch/verein.html#galerie',
        resultate: 'https://sportschuetzen-muhen.ch/resultate.html'
    };
}
window.getAppUrls = getAppUrls;

function showApp(user) {
    const wrapper = document.getElementById('app-wrapper');
    if (wrapper) wrapper.style.display = 'block';
    
    const badge = document.getElementById('user-badge');
    const nameSpan = document.getElementById('display-firstname');
    const vorstandBadge = document.getElementById('vorstand-badge-link');
    const userDropdown = document.getElementById('app-user-dropdown');
    const dropdownFullName = document.getElementById('dropdown-user-fullname');
    const dropdownVorstandLink = document.getElementById('dropdown-link-vorstand');
    const dropdownWebsiteLink = document.getElementById('dropdown-link-website');
    const dropdownInternLink = document.getElementById('dropdown-link-intern');
    const homeWebsiteLink = document.getElementById('home-link-website');
    const homeInternLink = document.getElementById('home-link-intern');
    const dropdownLogoutBtn = document.getElementById('dropdown-logout-btn');

    const urls = getAppUrls();

    // Dynamische URLs zuweisen
    if (vorstandBadge) vorstandBadge.href = urls.portal;
    if (dropdownVorstandLink) dropdownVorstandLink.href = urls.portal;
    if (dropdownWebsiteLink) dropdownWebsiteLink.href = urls.website;
    if (dropdownInternLink) dropdownInternLink.href = urls.intern;
    if (homeWebsiteLink) homeWebsiteLink.href = urls.website;
    if (homeInternLink) homeInternLink.href = urls.intern;

    if (badge && nameSpan && user) {
        nameSpan.textContent = user.vorname;
        if (dropdownFullName) {
            dropdownFullName.textContent = user.name || (user.vorname + ' ' + (user.nachname || '')) || 'Mitglied';
        }
        if (dropdownVorstandLink) {
            dropdownVorstandLink.style.display = user.is_board ? 'flex' : 'none';
        }
        
        const homePage = document.getElementById('page-home');
        const isHome = homePage && homePage.classList.contains('active-page');
        badge.style.display = isHome ? 'flex' : 'none';
        if (vorstandBadge) {
            vorstandBadge.style.display = (isHome && user.is_board) ? 'block' : 'none';
        }

        // Dropdown Toggle
        if (userDropdown) {
            badge.onclick = (e) => {
                e.stopPropagation();
                const isClosed = (userDropdown.style.display === 'none' || !userDropdown.style.display);
                userDropdown.style.display = isClosed ? 'block' : 'none';
                badge.setAttribute('aria-expanded', isClosed ? 'true' : 'false');
            };

            if (!window._appDropdownListenerAdded) {
                window._appDropdownListenerAdded = true;
                document.addEventListener('click', (e) => {
                    if (userDropdown && !badge.contains(e.target) && !userDropdown.contains(e.target)) {
                        userDropdown.style.display = 'none';
                        badge.setAttribute('aria-expanded', 'false');
                    }
                });
                document.addEventListener('keydown', (e) => {
                    if (e.key === 'Escape' && userDropdown && userDropdown.style.display === 'block') {
                        userDropdown.style.display = 'none';
                        badge.setAttribute('aria-expanded', 'false');
                        badge.focus();
                    }
                });
            }
        }
    }

    if (dropdownLogoutBtn) {
        dropdownLogoutBtn.onclick = (e) => {
            e.preventDefault();
            e.stopPropagation();
            if (userDropdown) userDropdown.style.display = 'none';
            if (badge) badge.setAttribute('aria-expanded', 'false');
            window.logout();
        };
    }
    
    loadTermine();
    handleDeepLink();
    syncOneSignal(user);
    if (user) {
        checkUserPendenzenBadge();
        updateBadgePermissionUi();
        loadMembersFromSupabase().then(members => {
            if (Array.isArray(members) && members.length > 0) {
                allUsers = members;
                try { localStorage.setItem('sportschuetzen_members_cache', JSON.stringify(allUsers)); } catch(_) {}
            }
        }).catch(() => {});
    }

    // Event Listener für optionalen Header-Logout Button
    const logoutBtn = document.getElementById('logout-btn');
    if (logoutBtn) {
        logoutBtn.onclick = null;
        logoutBtn.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            window.logout();
        });
    }
}

// ==============================================================================
//  PENDENZEN-BADGE & NATIVE APP-BADGING (iOS 16.4+ / ANDROID / WEB-APP)
// ==============================================================================

function updateAppIconBadge(count) {
    if ('setAppBadge' in navigator) {
        if (count > 0) {
            navigator.setAppBadge(count).catch(() => {});
        } else {
            navigator.clearAppBadge().catch(() => {});
        }
    }
}
window.updateAppIconBadge = updateAppIconBadge;

async function checkUserPendenzenBadge() {
    let user = null;
    try {
        user = JSON.parse(localStorage.getItem('sportschuetzen_user') || 'null');
    } catch (_) {}

    if (!user) {
        updateAppIconBadge(0);
        return;
    }

    const lizenz = user.lizenz ? String(user.lizenz).trim() : (user.person_number ? String(user.person_number).trim() : '');
    const isBoard = Boolean(user.is_board);

    const vorstandBadge = document.getElementById('vorstand-pendenzen-badge');
    const dropdownBadge = document.getElementById('dropdown-vorstand-badge');

    let galCount = 0;
    let rpcData = { total: 0, member_rsvps: 0, member_invoices: 0, board_ocr: 0, board_rentals: 0, board_total: 0 };

    try {
        // Parallel: 1. Supabase RPC für Pendenzen & 2. (falls Vorstand) Immich Album-Uploads
        const promises = [
            fetch(`${SUPABASE_REST_URL}/rpc/get_member_pendenzen_count`, {
                method: 'POST',
                headers: {
                    ...getSupabaseHeaders(),
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({
                    p_lizenz: lizenz,
                    p_is_board: isBoard
                })
            }).then(r => r.ok ? r.json() : null)
        ];

        if (isBoard) {
            promises.push(
                fetch('https://supabase-muhen.danfamily.uk/functions/v1/immich-upload', {
                    headers: getSupabaseHeaders()
                })
                    .then(r => r.ok ? r.json() : null)
                    .then(d => d?.album?.count || 0)
                    .catch(() => 0)
            );
        }

        const results = await Promise.allSettled(promises);
        if (results[0].status === 'fulfilled' && results[0].value) {
            rpcData = results[0].value;
        }
        if (isBoard && results[1] && results[1].status === 'fulfilled') {
            galCount = parseInt(results[1].value) || 0;
        }
    } catch (e) {
        // Stille Unterdrückung bei Netzwerkproblemen
    }

    // Für Vorstandsmitglieder: UI-Badges im Portal aktualisieren (Galerie + OCR + Mietanfragen + Rechnungen + Umfragen + Mail)
    if (isBoard) {
        const boardTotal = (rpcData.board_total || 0) + galCount;
        const badgeText = boardTotal > 99 ? '99+' : String(boardTotal);
        [vorstandBadge, dropdownBadge].forEach(el => {
            if (!el) return;
            if (boardTotal > 0) {
                el.textContent = badgeText;
                el.style.display = 'inline-block';
            } else {
                el.style.display = 'none';
            }
        });
    } else {
        [vorstandBadge, dropdownBadge].forEach(el => {
            if (el) el.style.display = 'none';
        });
    }

    // Für reguläre Mitglieder: Persönliche Pendenzen (RSVPs + offene Rechnungen)
    const memberBadge = document.getElementById('member-pendenzen-badge');
    const memberInvoicesCount = rpcData.member_invoices || 0;
    const memberTotal = (rpcData.member_rsvps || 0) + memberInvoicesCount;
    if (memberBadge) {
        if (!isBoard && memberTotal > 0) {
            memberBadge.textContent = memberTotal > 99 ? '99+' : String(memberTotal);
            memberBadge.style.display = 'inline-block';
        } else {
            memberBadge.style.display = 'none';
        }
    }

    // Offene persönliche Rechnungen (>= 45 Tage ab Versand) auf der Startseite anzeigen
    if (memberInvoicesCount > 0 && lizenz) {
        loadAndRenderOpenInvoicesHero(lizenz);
    } else {
        const heroInv = document.getElementById('hero-open-invoices');
        if (heroInv) heroInv.innerHTML = '';
    }

    // Gesamter App-Badge auf dem iOS/Android Homescreen
    // Setzt sich aus allen persönlichen Pendenzen (RSVPs + Rechnungen) plus allfälligen Vorstands-Pendenzen zusammen
    const totalAppBadge = (rpcData.total || 0) + (isBoard ? galCount : 0);
    updateAppIconBadge(totalAppBadge);
}

window.openMemberInvoicePdf = async function(rawUrl) {
    if (!rawUrl) return;
    let finalUrl = rawUrl;
    const match = rawUrl.match(/\/storage\/v1\/object\/(?:public|sign)\/(operatives-storage)\/([^?#]+)/);
    if (match) {
        try {
            const bucket = match[1];
            const objectPath = decodeURIComponent(match[2]);
            const supa = getAppSupabase();
            if (supa && supa.storage) {
                const { data, error } = await supa.storage.from(bucket).createSignedUrl(objectPath, 3600);
                if (!error && data && data.signedUrl) {
                    finalUrl = data.signedUrl;
                }
            }
        } catch (_) {}
    }
    const sep = finalUrl.includes('?') ? '&' : '?';
    window.open(`${finalUrl}${sep}t=${Date.now()}`, '_blank', 'noopener,noreferrer');
};

async function loadAndRenderOpenInvoicesHero(lizenz) {
    const container = document.getElementById('hero-open-invoices');
    if (!container) return;

    try {
        const res = await fetch(`${SUPABASE_REST_URL}/rpc/get_member_open_invoices`, {
            method: 'POST',
            headers: {
                ...getSupabaseHeaders(),
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                p_lizenz: lizenz,
                p_min_age_days: 45
            })
        });
        if (!res.ok) return;
        const invoices = await res.json();
        if (!Array.isArray(invoices) || invoices.length === 0) {
            container.innerHTML = '';
            return;
        }

        const formatChDate = (val) => {
            if (!val) return '';
            const d = new Date(val);
            if (isNaN(d.getTime())) return '';
            const dd = String(d.getDate()).padStart(2, '0');
            const mm = String(d.getMonth() + 1).padStart(2, '0');
            const yyyy = d.getFullYear();
            return `${dd}.${mm}.${yyyy}`;
        };

        const cardsHtml = invoices.map((inv) => {
            const amountNum = Number(inv.open_amount ?? inv.total_amount ?? 0);
            const amountStr = `CHF ${amountNum.toLocaleString('de-CH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
            const sentStr = formatChDate(inv.send_date);
            const dueStr = formatChDate(inv.due_date);
            const titleLabel = [inv.type, inv.year].filter(Boolean).join(' ');
            let pdfBtnHtml = '';
            if (inv.pdf_url) {
                const safeJsUrl = escapeHtml(String(inv.pdf_url).replace(/\\/g, '\\\\').replace(/'/g, "\\'"));
                pdfBtnHtml = `
                    <button type="button" onclick="window.openMemberInvoicePdf('${safeJsUrl}')"
                       style="display:inline-flex; align-items:center; justify-content:center; gap:6px; margin-top:10px; padding:8px 14px; background:#dc2626; color:#ffffff; border:none; border-radius:8px; font-size:0.84rem; font-weight:600; cursor:pointer;">
                        <span>📄</span> <span>Rechnung öffnen (PDF)</span>
                    </button>`;
            }

            return `
                <div style="margin:0 auto 14px auto; max-width:420px; padding:14px 16px; background:#fef2f2; border:1px solid #fecaca; border-left:4px solid #dc2626; border-radius:12px; text-align:left; box-shadow:0 2px 6px rgba(220,38,38,0.08);">
                    <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:4px;">
                        <span style="font-weight:700; color:#991b1b; font-size:0.9rem;">💳 Offene Rechnung</span>
                        <span style="font-weight:700; color:#991b1b; font-size:0.95rem;">${escapeHtml(amountStr)}</span>
                    </div>
                    <div style="font-size:0.85rem; color:#7f1d1d; font-weight:600;">
                        ${escapeHtml(titleLabel)} (${escapeHtml(inv.id)})
                    </div>
                    <div style="font-size:0.78rem; color:#991b1b; margin-top:3px; opacity:0.9;">
                        ${sentStr ? `Versendet am ${escapeHtml(sentStr)}` : ''}${sentStr && dueStr ? ' · ' : ''}${dueStr ? `Fällig am ${escapeHtml(dueStr)}` : ''}
                    </div>
                    <div style="font-size:0.8rem; color:#7f1d1d; margin-top:6px; line-height:1.35;">
                        Diese Rechnung ist noch offen. Falls du sie bereits bezahlt hast, kann es ein paar Tage dauern, bis der Zahlungseingang verbucht ist.
                    </div>
                    ${pdfBtnHtml}
                </div>`;
        }).join('');

        container.innerHTML = cardsHtml;
    } catch (_) {
        // Stille Unterdrückung bei Netzwerkproblemen
    }
}
window.checkUserPendenzenBadge = checkUserPendenzenBadge;
window.checkBoardPendenzenBadge = checkUserPendenzenBadge; // Rückwärtskompatibilität

function updateBadgePermissionUi() {
    const banner = document.getElementById('badge-permission-banner');
    const dropdownBtn = document.getElementById('dropdown-push-btn');
    const isGranted = ('Notification' in window) && Notification.permission === 'granted';

    if (banner) {
        banner.style.display = isGranted ? 'none' : 'block';
    }
    if (dropdownBtn) {
        dropdownBtn.style.display = isGranted ? 'none' : 'flex';
    }
}
window.updateBadgePermissionUi = updateBadgePermissionUi;

async function requestPushNotificationPermission() {
    const isIos = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
        (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const isStandalone = (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) ||
        window.navigator.standalone === true;

    if ((isIos && !isStandalone) || !('Notification' in window)) {
        await showAppDialog({
            title: 'Zum Home-Bildschirm hinzufügen',
            message: 'Auf dem iPhone und iPad funktionieren Push-Mitteilungen und App-Badges nur, wenn du die App über Safari (Teilen → «Zum Home-Bildschirm») installierst und direkt über das App-Symbol öffnest.'
        });
        return;
    }

    if (Notification.permission === 'denied') {
        await showAppDialog({
            title: 'Mitteilungen blockiert',
            message: 'Mitteilungen sind für diese App in deinen Geräte- bzw. Browser-Einstellungen aktuell blockiert. Bitte erlaube sie dort unter «Mitteilungen» für die Sportschützen Muhen App.'
        });
        return;
    }

    let perm = null;
    try {
        // 1. ZUERST NATIVE BROWSER-API AUFRUFEN (funktioniert sofort & nativ auf iOS / Safari)
        if ('Notification' in window && typeof Notification.requestPermission === 'function') {
            perm = await Notification.requestPermission();
            console.log("Native Notification permission result:", perm);
        }
    } catch (e) {
        console.warn("Native Notification request error:", e);
    }

    // 2. OneSignal v16 sauber über OneSignalDeferred synchronisieren (mit Timeout, damit UI niemals hängt)
    if (window.location.hostname !== 'localhost' && window.location.hostname !== '127.0.0.1') {
        try {
            window.OneSignalDeferred = window.OneSignalDeferred || [];
            await Promise.race([
                new Promise((resolve) => {
                    window.OneSignalDeferred.push(async function(OneSignal) {
                        try {
                            const nativePerm = OneSignal?.Notifications?.permissionNative || (typeof Notification !== 'undefined' ? Notification.permission : null);
                            if (nativePerm === 'default' && perm !== 'granted' && typeof OneSignal?.Notifications?.requestPermission === 'function') {
                                await OneSignal.Notifications.requestPermission();
                            }
                            const currentPerm = (typeof Notification !== 'undefined' ? Notification.permission : null) || OneSignal?.Notifications?.permissionNative;
                            if ((perm === 'granted' || currentPerm === 'granted') && typeof OneSignal?.User?.PushSubscription?.optIn === 'function') {
                                await OneSignal.User.PushSubscription.optIn();
                            }
                        } catch (osErr) {
                            console.warn("OneSignal Opt-in Hinweis:", osErr?.message || osErr);
                        }
                        resolve();
                    });
                }),
                new Promise((resolve) => setTimeout(resolve, 3000))
            ]);
        } catch (_) {
            // Stille Unterdrückung von OneSignal-Fehlern
        }
    }

    updateBadgePermissionUi();
    const curUser = JSON.parse(localStorage.getItem('sportschuetzen_user') || 'null');
    recordPushSubscription(curUser);
    syncOneSignal(curUser);
    if (window.checkUserPendenzenBadge) {
        window.checkUserPendenzenBadge();
    }
}
window.requestPushNotificationPermission = requestPushNotificationPermission;

function recordPushSubscription(user) {
    if (!user) return;
    // Supabase FK push_subscriptions.person_number erwartet die 7-stellige person_number
    const rawPn = user.person_number || user.personnumber || (user.lizenz && String(user.lizenz).trim().length > 6 ? user.lizenz : '');
    const pn = parseInt(rawPn, 10);
    if (isNaN(pn) || pn <= 0) return;
    const isGranted = ('Notification' in window) && Notification.permission === 'granted';
    const devType = /iPad|iPhone|iPod/.test(navigator.userAgent) ? 'ios' : (/Android/.test(navigator.userAgent) ? 'android' : 'desktop');
    try {
        const supa = getAppSupabase();
        if (supa) {
            supa.from('push_subscriptions').upsert({
                person_number: pn,
                device_type: devType,
                permission_status: isGranted ? 'granted' : 'default',
                last_active_at: new Date().toISOString()
            }, { onConflict: 'person_number,device_type' }).then(() => {});
        }
    } catch (_) {}
}
window.recordPushSubscription = recordPushSubscription;

document.addEventListener('app:resume', () => {
    updateBadgePermissionUi();
    checkUserPendenzenBadge();
});

function clearAllAppLocalSessionStorage() {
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

window.logout = async function() {
    console.log("Logout Button geklickt");
    const confirmLogout = await showAppDialog({
        title: "Abmelden",
        message: "Möchtest du dich wirklich abmelden?",
        isConfirm: true,
        confirmText: "Abmelden",
        cancelText: "Bleiben"
    });
    if (confirmLogout) {
        console.log("Logout bestätigt");
        const supa = getAppSupabase();
        if (supa && supa.auth) {
            try { await supa.auth.signOut(); } catch (_) {}
        }
        await logoutOneSignalWithTimeout();
        updateAppIconBadge(0);
        clearAllAppLocalSessionStorage();
        location.reload();
    }
};

/**
 * Synchronisiert den aktuellen Benutzer mit OneSignal
 * @param {Object|null} user - Das Benutzerobjekt oder null für Logout
 */
function syncOneSignal(user) {
    window.OneSignalDeferred = window.OneSignalDeferred || [];
    OneSignalDeferred.push(async function(OneSignal) {
        // Auf localhost überspringen
        if (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') return;

        try {
            // Sicherstellen dass OneSignal erfolgreich initialisiert wurde
            if (!OneSignal || !OneSignal.User || typeof OneSignal.login !== 'function') return;

            // OneSignal External ID & Tag "lizenz" verwenden immer die 6-stellige address_number
            const rawLic = user ? (user.address_number || user.addressnumber || user.lizenz || '') : '';
            const cleanLic = String(rawLic).replace(/\s+/g, '').trim();
            const pid = cleanLic ? (/^\d+$/.test(cleanLic) ? cleanLic.padStart(6, '0') : cleanLic) : '';

            if (user && pid) {
                // Nur einloggen wenn nicht bereits diese ID gesetzt ist
                if (OneSignal.User.externalId !== pid) {
                    await OneSignal.login(pid);
                    console.log("OneSignal: Identität synchronisiert.");
                }

                // Die 6 kostenlosen Tags (Vorname, Nachname, Name, Lizenz, Personenkreis, Vorstand)
                const tagsToSet = {
                    vorname: user.vorname || '',
                    nachname: user.nachname || '',
                    name: user.name || '',
                    lizenz: pid,
                    personenkreis: user.personenkreis || (user.is_passive ? 'passiv' : 'aktiv'),
                    is_board: user.is_board ? 'true' : 'false'
                };
                if (typeof OneSignal.User.addTags === 'function') {
                    await OneSignal.User.addTags(tagsToSet);
                } else if (typeof OneSignal.User.addTag === 'function') {
                    for (const [k, v] of Object.entries(tagsToSet)) {
                        await OneSignal.User.addTag(k, v);
                    }
                }

                // In OneSignal v16 sicherstellen, dass ein bereits erteiltes Abo aktiv (optedIn) ist
                if (typeof Notification !== 'undefined' && Notification.permission === 'granted' && OneSignal.User?.PushSubscription?.optedIn === false && typeof OneSignal.User.PushSubscription.optIn === 'function') {
                    await OneSignal.User.PushSubscription.optIn();
                }

                // In public.push_subscriptions für die Vorstands-Reichweite protokollieren
                recordPushSubscription(user);
            } else {
                if (OneSignal.User.externalId) {
                    await OneSignal.logout();
                    console.log("OneSignal: Identität entfernt (Logout)");
                }
            }
        } catch (err) {
            console.warn("OneSignal Sync Hinweis:", err.message || err);
        }
    });
}

// --- DIALOG & VALIDIERUNGS-HELFER ---

function showAppDialog({ title = 'Hinweis', message = '', isConfirm = false, confirmText = 'OK', cancelText = 'Abbrechen' } = {}) {
    const dlg = document.getElementById('app-message-dialog');
    if (!dlg || typeof dlg.showModal !== 'function') {
        if (isConfirm) return Promise.resolve(window.confirm(message));
        window.alert(message);
        return Promise.resolve(true);
    }

    const titleEl = document.getElementById('app-msg-title');
    const bodyEl = document.getElementById('app-msg-body');
    const okBtn = document.getElementById('app-msg-ok');
    const cancelBtn = document.getElementById('app-msg-cancel');
    const closeX = document.getElementById('app-msg-close-x');

    if (titleEl) titleEl.textContent = title;
    if (bodyEl) bodyEl.textContent = message;
    if (okBtn) okBtn.textContent = confirmText;
    if (cancelBtn) {
        cancelBtn.textContent = cancelText;
        cancelBtn.style.display = isConfirm ? 'inline-block' : 'none';
    }

    return new Promise((resolve) => {
        let settled = false;
        const finish = (result) => {
            if (settled) return;
            settled = true;
            dlg.removeEventListener('cancel', onCancel);
            if (okBtn) okBtn.removeEventListener('click', onOk);
            if (cancelBtn) cancelBtn.removeEventListener('click', onCancelClick);
            if (closeX) closeX.removeEventListener('click', onCancelClick);
            if (dlg.open) dlg.close();
            resolve(result);
        };
        const onOk = () => finish(true);
        const onCancelClick = () => finish(false);
        const onCancel = (e) => {
            e.preventDefault();
            finish(false);
        };

        if (okBtn) okBtn.addEventListener('click', onOk);
        if (cancelBtn) cancelBtn.addEventListener('click', onCancelClick);
        if (closeX) closeX.addEventListener('click', onCancelClick);
        dlg.addEventListener('cancel', onCancel);

        if (!dlg.open) dlg.showModal();
    });
}
window.showAppDialog = showAppDialog;

function setupDialogBackdropClose() {
    if ('closedBy' in HTMLDialogElement.prototype) return;
    document.querySelectorAll('dialog.app-dialog').forEach((dlg) => {
        if (dlg.dataset.backdropBound === '1') return;
        dlg.dataset.backdropBound = '1';
        dlg.addEventListener('click', (e) => {
            if (e.target === dlg && dlg.open) dlg.close();
        });
    });
}

function syncFieldValidity(field) {
    if (!field || !field.willValidate) return true;
    const isInvalid = !field.checkValidity();
    const touched = field.dataset.touched === '1' || field.matches(':user-invalid');
    const showInvalid = isInvalid && touched;

    field.classList.toggle('user-invalid-fallback', showInvalid);
    field.setAttribute('aria-invalid', showInvalid ? 'true' : 'false');

    const errorId = field.dataset.error;
    const errorEl = errorId ? document.getElementById(errorId) : null;
    if (errorEl) {
        errorEl.classList.toggle('visible', showInvalid);
        const baseTokens = (field.dataset.baseDescribedby || '').split(/\s+/).filter(Boolean);
        const tokens = showInvalid ? Array.from(new Set([...baseTokens, errorId])) : baseTokens;
        if (tokens.length > 0) field.setAttribute('aria-describedby', tokens.join(' '));
        else field.removeAttribute('aria-describedby');
    }
    return !isInvalid;
}

function initAccessibleValidation(root = document) {
    if (!root) return;
    const controls = root.querySelectorAll('input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]), select, textarea');
    controls.forEach((field) => {
        if (field.dataset.acValidationBound === '1') return;
        field.dataset.acValidationBound = '1';
        if (field.hasAttribute('aria-describedby') && !field.dataset.baseDescribedby) {
            field.dataset.baseDescribedby = field.getAttribute('aria-describedby');
        }
        if (!field.hasAttribute('aria-invalid')) {
            field.setAttribute('aria-invalid', 'false');
        }
        field.addEventListener('blur', () => {
            if (field.value !== '' || field.dataset.touched === '1') {
                field.dataset.touched = '1';
                syncFieldValidity(field);
            }
        });
        field.addEventListener('input', () => {
            if (field.dataset.touched === '1' || field.classList.contains('user-invalid-fallback')) {
                syncFieldValidity(field);
            }
        });
    });
}

function markFormTouched(form) {
    if (!form) return true;
    let firstInvalid = null;
    form.querySelectorAll('input:not([type="hidden"]), select, textarea').forEach((field) => {
        if (!field.willValidate) return;
        field.dataset.touched = '1';
        const valid = syncFieldValidity(field);
        if (!valid && !firstInvalid) firstInvalid = field;
    });
    if (firstInvalid) firstInvalid.focus();
    return !firstInvalid;
}

function wireStaticEventHandlers() {
    window.filterTermine = filterTermine;

    const loginMainForm = document.getElementById('login-main-form');
    if (loginMainForm && !loginMainForm.dataset.wired) {
        loginMainForm.dataset.wired = '1';
        loginMainForm.addEventListener('submit', (e) => {
            e.preventDefault();
            markFormTouched(loginMainForm);
            window.doMemberLogin();
        });
    }

    const ssoMailForm = document.getElementById('sso-mail-form');
    if (ssoMailForm && !ssoMailForm.dataset.wired) {
        ssoMailForm.dataset.wired = '1';
        ssoMailForm.addEventListener('submit', (e) => {
            e.preventDefault();
            markFormTouched(ssoMailForm);
            window.sendSsoOtpCode();
        });
    }

    const ssoVerifyForm = document.getElementById('sso-verify-form');
    if (ssoVerifyForm && !ssoVerifyForm.dataset.wired) {
        ssoVerifyForm.dataset.wired = '1';
        ssoVerifyForm.addEventListener('submit', (e) => {
            e.preventDefault();
            markFormTouched(ssoVerifyForm);
            window.verifySsoOtpCode();
        });
    }

    const ssoMfaForm = document.getElementById('sso-mfa-form');
    if (ssoMfaForm && !ssoMfaForm.dataset.wired) {
        ssoMfaForm.dataset.wired = '1';
        ssoMfaForm.addEventListener('submit', (e) => {
            e.preventDefault();
            markFormTouched(ssoMfaForm);
            window.verifyAppMfaCode();
        });
    }

    const ssoMfaBack = document.getElementById('sso-mfa-back-btn');
    if (ssoMfaBack) ssoMfaBack.addEventListener('click', () => window.cancelAppMfaStep());

    const ssoSetPwForm = document.getElementById('sso-set-pw-form');
    if (ssoSetPwForm && !ssoSetPwForm.dataset.wired) {
        ssoSetPwForm.dataset.wired = '1';
        ssoSetPwForm.addEventListener('submit', (e) => {
            e.preventDefault();
            markFormTouched(ssoSetPwForm);
            window.submitSetNewPassword();
        });
    }

    const pwToggleBtn = document.getElementById('login-pw-toggle-btn');
    if (pwToggleBtn) pwToggleBtn.addEventListener('click', () => window.togglePasswordVisibility('login-password', 'login-pw-icon', 'login-pw-toggle-btn'));

    const newPwToggleBtn = document.getElementById('sso-new-pw-toggle-btn');
    if (newPwToggleBtn) newPwToggleBtn.addEventListener('click', () => window.togglePasswordVisibility('sso-new-password', 'sso-new-pw-icon', 'sso-new-pw-toggle-btn'));

    const confirmPwToggleBtn = document.getElementById('sso-confirm-pw-toggle-btn');
    if (confirmPwToggleBtn) confirmPwToggleBtn.addEventListener('click', () => window.togglePasswordVisibility('sso-confirm-password', 'sso-confirm-pw-icon', 'sso-confirm-pw-toggle-btn'));

    const btnToMailOtp = document.getElementById('btn-to-mail-otp');
    if (btnToMailOtp) btnToMailOtp.addEventListener('click', () => window.openForgotPinOrOtp());

    const btnOpenHelp = document.getElementById('btn-open-login-help');
    if (btnOpenHelp) btnOpenHelp.addEventListener('click', () => window.openLoginHelp());

    const ssoSendBack = document.getElementById('sso-send-back-btn');
    if (ssoSendBack) ssoSendBack.addEventListener('click', () => window.showMainLogin());

    const ssoBack = document.getElementById('sso-back-btn');
    if (ssoBack) ssoBack.addEventListener('click', () => window.showMainLogin());

    const ssoResend = document.getElementById('sso-resend-btn');
    if (ssoResend) ssoResend.addEventListener('click', () => window.resendSsoOtpCode());

    const closeHelp = document.getElementById('close-login-help');
    if (closeHelp) closeHelp.addEventListener('click', () => window.closeLoginHelp());

    const confirmHelp = document.getElementById('confirm-login-help');
    if (confirmHelp) confirmHelp.addEventListener('click', () => window.closeLoginHelp());

    const closeParticipant = document.getElementById('close-participant-modal');
    if (closeParticipant) closeParticipant.addEventListener('click', () => window.closeParticipantsModal());

    const dropdownPushBtn = document.getElementById('dropdown-push-btn');
    if (dropdownPushBtn) dropdownPushBtn.addEventListener('click', () => window.requestPushNotificationPermission());

    const badgePermBtn = document.getElementById('badge-permission-btn');
    if (badgePermBtn) badgePermBtn.addEventListener('click', () => window.requestPushNotificationPermission());

    document.querySelectorAll('.filter-btn[data-filter]').forEach((btn) => {
        btn.addEventListener('click', () => filterTermine(btn.dataset.filter, btn));
    });

    document.querySelectorAll('.nav-item[data-page]').forEach((btn) => {
        btn.addEventListener('click', () => nav(btn.dataset.page, btn.dataset.title || '', btn));
    });

    if (!window._appDelegatedClicksBound) {
        window._appDelegatedClicksBound = true;
        document.addEventListener('click', (e) => {
            const detailsBtn = e.target.closest('.hero-details-toggle');
            if (detailsBtn) {
                const targetId = detailsBtn.getAttribute('aria-controls');
                const content = targetId ? document.getElementById(targetId) : null;
                if (content) {
                    const willOpen = content.style.display === 'none' || !content.style.display;
                    content.style.display = willOpen ? 'block' : 'none';
                    detailsBtn.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
                    detailsBtn.textContent = willOpen
                        ? (detailsBtn.dataset.labelOpen || '✕ Details ausblenden')
                        : (detailsBtn.dataset.labelClosed || '📝 Details & Infos anzeigen');
                }
                return;
            }

            const compactBtn = e.target.closest('.compact-header[data-compact-target]');
            if (compactBtn) {
                const body = document.getElementById(compactBtn.dataset.compactTarget);
                if (body) {
                    const willOpen = body.style.display === 'none' || !body.style.display;
                    body.style.display = willOpen ? 'flex' : 'none';
                    compactBtn.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
                }
                return;
            }

            const pollToggleBtn = e.target.closest('.compact-header[data-poll-toggle]');
            if (pollToggleBtn) {
                window.togglePollDetails(pollToggleBtn.dataset.pollToggle);
                return;
            }

            const jumpBtn = e.target.closest('.badge-rsvp-jump[data-jump-rsvp]');
            if (jumpBtn) {
                const target = document.getElementById(`rsvp-${jumpBtn.dataset.jumpRsvp}`);
                if (target) target.scrollIntoView({ behavior: 'smooth' });
            }
        });
    }
}

// --- INITIALISIERUNG ---

function bootstrapMemberApp() {
    setupDialogBackdropClose();
    wireStaticEventHandlers();
    initAccessibleValidation(document);
    initLogin();
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootstrapMemberApp);
} else {
    bootstrapMemberApp();
}

// --- RSVP API ---
window.openRSVPForm = function(eventId, asksBegleitung, asksEssen, currentCount = 1, currentEssen = 1, currentVegi = 0) {
    const heroCard = document.getElementById(`rsvp-${eventId}`);
    if (!heroCard) return;

    const curEvent = (allTermine || []).find(x => String(x.id) === String(eventId));
    const dynamicQuestions = (curEvent && Array.isArray(curEvent.questions_schema)) ? curEvent.questions_schema : [];
    const prevAnswers = (curEvent && curEvent.answers && typeof curEvent.answers === 'object') ? curEvent.answers : {};

    let html = `
        <div class="hero-card-inner">
            <h2 style="font-size:1.1rem; color: #1e293b; margin-bottom:15px;">Zusatzinfos</h2>
            <div style="display:flex; flex-direction:column; gap:12px; text-align:left;">
    `;

    if (asksBegleitung) {
        html += `
            <div>
                <label for="input-count-${eventId}" style="font-size:0.9rem; font-weight:bold; color:#475569;">Anzahl Personen (inkl. dir):</label>
                <input type="number" id="input-count-${eventId}" inputmode="numeric" value="${currentCount}" min="1" max="10" style="width:100%; padding:10px; border-radius:8px; border:1px solid #cbd5e1; margin-top:5px; font-size:max(1rem, 1em); box-sizing:border-box;">
            </div>
        `;
    }

    if (asksEssen) {
        html += `
            <div>
                <label for="input-essen-${eventId}" style="font-size:0.9rem; font-weight:bold; color:#475569;">Anzahl Menüs (Standard):</label>
                <input type="number" id="input-essen-${eventId}" inputmode="numeric" value="${currentEssen}" min="0" max="10" style="width:100%; padding:10px; border-radius:8px; border:1px solid #cbd5e1; margin-top:5px; font-size:max(1rem, 1em); box-sizing:border-box;">
            </div>
            <div style="margin-top:12px;">
                <label for="input-vegi-${eventId}" style="font-size:0.9rem; font-weight:bold; color:#475569;">Anzahl Menüs (Vegetarisch):</label>
                <input type="number" id="input-vegi-${eventId}" inputmode="numeric" value="${currentVegi}" min="0" max="10" style="width:100%; padding:10px; border-radius:8px; border:1px solid #cbd5e1; margin-top:5px; font-size:max(1rem, 1em); box-sizing:border-box;">
            </div>
        `;
    }

    // DYNAMISCHE FRAGEN RENDERN
    if (dynamicQuestions.length > 0) {
        dynamicQuestions.forEach(q => {
            const rawVal = prevAnswers[q.id];
            const qReq = q.required ? '<span style="color:#e11d48;" aria-hidden="true">*</span>' : '';
            const qInputId = `q-input-${eventId}-${q.id}`;

            if (q.type === 'text') {
                const val = rawVal !== undefined ? String(rawVal) : '';
                html += `
                    <div style="margin-top:4px;">
                        <label for="${qInputId}" style="font-size:0.9rem; font-weight:bold; color:#475569;">${escapeHtml(q.title || 'Frage')} ${qReq}</label>
                        <input type="text" id="${qInputId}" value="${escapeHtml(val)}" placeholder="Deine Antwort..." ${q.required ? 'required' : ''} style="width:100%; padding:10px; border-radius:8px; border:1px solid #cbd5e1; margin-top:5px; font-size:max(1rem, 1em); box-sizing:border-box;">
                    </div>
                `;
            } else if (q.type === 'textarea') {
                const val = rawVal !== undefined ? String(rawVal) : '';
                html += `
                    <div style="margin-top:4px;">
                        <label for="${qInputId}" style="font-size:0.9rem; font-weight:bold; color:#475569;">${escapeHtml(q.title || 'Frage')} ${qReq}</label>
                        <textarea id="${qInputId}" rows="2" placeholder="Deine Antwort..." ${q.required ? 'required' : ''} style="width:100%; padding:10px; border-radius:8px; border:1px solid #cbd5e1; margin-top:5px; font-size:max(1rem, 1em); font-family:inherit; box-sizing:border-box; resize:vertical;">${escapeHtml(val)}</textarea>
                    </div>
                `;
            } else if (q.type === 'number') {
                const val = (rawVal !== undefined && rawVal !== null && rawVal !== '') ? String(rawVal) : '';
                html += `
                    <div style="margin-top:4px;">
                        <label for="${qInputId}" style="font-size:0.9rem; font-weight:bold; color:#475569;">${escapeHtml(q.title || 'Frage')} ${qReq}</label>
                        <input type="number" id="${qInputId}" inputmode="numeric" value="${escapeHtml(val)}" min="0" max="999" ${q.required ? 'required' : ''} style="width:100%; padding:10px; border-radius:8px; border:1px solid #cbd5e1; margin-top:5px; font-size:max(1rem, 1em); box-sizing:border-box;">
                    </div>
                `;
            } else if (q.type === 'boolean') {
                const isJa = String(rawVal).toLowerCase() === 'ja' || rawVal === true;
                const isNein = String(rawVal).toLowerCase() === 'nein' || rawVal === false;
                html += `
                    <div style="margin-top:4px;">
                        <label for="${qInputId}" style="font-size:0.9rem; font-weight:bold; color:#475569;">${escapeHtml(q.title || 'Frage')} ${qReq}</label>
                        <select id="${qInputId}" ${q.required ? 'required' : ''} style="width:100%; padding:10px; border-radius:8px; border:1px solid #cbd5e1; margin-top:5px; font-size:max(1rem, 1em); box-sizing:border-box; background:white;">
                            <option value="">-- Bitte wählen --</option>
                            <option value="ja" ${isJa ? 'selected' : ''}>Ja</option>
                            <option value="nein" ${isNein ? 'selected' : ''}>Nein</option>
                        </select>
                    </div>
                `;
            } else if (q.type === 'select') {
                const opts = Array.isArray(q.options) ? q.options : (String(q.options || '').split(',').map(s => s.trim()).filter(Boolean));
                html += `
                    <div style="margin-top:4px;">
                        <label for="${qInputId}" style="font-size:0.9rem; font-weight:bold; color:#475569;">${escapeHtml(q.title || 'Frage')} ${qReq}</label>
                        <select id="${qInputId}" ${q.required ? 'required' : ''} style="width:100%; padding:10px; border-radius:8px; border:1px solid #cbd5e1; margin-top:5px; font-size:max(1rem, 1em); box-sizing:border-box; background:white;">
                            <option value="">-- Bitte wählen --</option>
                            ${opts.map(o => `<option value="${escapeHtml(o)}" ${String(rawVal) === o ? 'selected' : ''}>${escapeHtml(o)}</option>`).join('')}
                        </select>
                    </div>
                `;
            } else if (q.type === 'multiselect') {
                const opts = Array.isArray(q.options) ? q.options : (String(q.options || '').split(',').map(s => s.trim()).filter(Boolean));
                const checkedArr = Array.isArray(rawVal) ? rawVal : (rawVal ? [rawVal] : []);
                html += `
                    <fieldset class="poll-fieldset" style="margin-top:4px;">
                        <legend style="font-size:0.9rem; font-weight:bold; color:#475569; margin-bottom:6px; padding:0;">${escapeHtml(q.title || 'Frage')} ${qReq}</legend>
                        <div style="display:flex; flex-direction:column; gap:8px;">
                            ${opts.map((o, oIdx) => `
                                <label for="q-cb-${eventId}-${q.id}-${oIdx}" style="display:flex; align-items:center; gap:8px; font-size:0.92rem; color:#334155; cursor:pointer; margin-bottom:0;">
                                    <input type="checkbox" id="q-cb-${eventId}-${q.id}-${oIdx}" name="q-cb-${eventId}-${q.id}" value="${escapeHtml(o)}" ${checkedArr.includes(o) ? 'checked' : ''} style="width:18px; height:18px; accent-color:var(--primary);">
                                    <span>${escapeHtml(o)}</span>
                                </label>
                            `).join('')}
                        </div>
                    </fieldset>
                `;
            } else if (q.type === 'date') {
                const val = rawVal !== undefined ? String(rawVal) : '';
                html += `
                    <div style="margin-top:4px;">
                        <label for="${qInputId}" style="font-size:0.9rem; font-weight:bold; color:#475569;">${escapeHtml(q.title || 'Datum')} ${qReq}</label>
                        <input type="date" id="${qInputId}" value="${escapeHtml(val)}" ${q.required ? 'required' : ''} style="width:100%; padding:10px; border-radius:8px; border:1px solid #cbd5e1; margin-top:5px; font-size:max(1rem, 1em); box-sizing:border-box;">
                    </div>
                `;
            } else if (q.type === 'time') {
                const val = rawVal !== undefined ? String(rawVal) : '';
                html += `
                    <div style="margin-top:4px;">
                        <label for="${qInputId}" style="font-size:0.9rem; font-weight:bold; color:#475569;">${escapeHtml(q.title || 'Uhrzeit')} ${qReq}</label>
                        <input type="time" id="${qInputId}" value="${escapeHtml(val)}" ${q.required ? 'required' : ''} style="width:100%; padding:10px; border-radius:8px; border:1px solid #cbd5e1; margin-top:5px; font-size:max(1rem, 1em); box-sizing:border-box;">
                    </div>
                `;
            }
        });
    }

    html += `
            </div>
            <div class="hero-actions" style="margin-top: 20px;">
                <button type="button" class="hero-btn success" onclick="submitRSVP('${eventId}', true)">Speichern</button>
                <button type="button" class="hero-btn error" style="background:#94a3b8;" onclick="loadTermine()">Abbruch</button>
            </div>
        </div>
    `;

    heroCard.innerHTML = html;
    initAccessibleValidation(heroCard);
};

// --- ABMELDE-FORMULAR (ABMELDEGRUND FAKULTATIV MIT NUDGE-DESIGN) ---
window.openAbmeldeForm = function(eventId) {
    const heroCard = document.getElementById(`rsvp-${eventId}`);
    if (!heroCard) return;

    let html = `
        <div class="hero-card-inner">
            <h2 style="font-size:1.1rem; color: #1e293b; margin-bottom:6px;">❌ Abmeldung</h2>
            <p style="font-size:0.85rem; color:#64748b; margin-bottom:12px; margin-top:0;">
                Möchtest du uns kurz den Grund mitteilen? (Optional)
            </p>

            <!-- Quick-Chips für schnelle 1-Klick Auswahl -->
            <div style="display:flex; flex-wrap:wrap; gap:6px; margin-bottom:12px; justify-content:center;">
                <button type="button" class="reason-chip" onclick="setAbmeldeGrund('${eventId}', 'Ferien / Urlaub')">🏖️ Ferien</button>
                <button type="button" class="reason-chip" onclick="setAbmeldeGrund('${eventId}', 'Beruflich verhindert')">💼 Beruflich</button>
                <button type="button" class="reason-chip" onclick="setAbmeldeGrund('${eventId}', 'Familienanlass')">👨‍👩‍👧 Familie</button>
                <button type="button" class="reason-chip" onclick="setAbmeldeGrund('${eventId}', 'Gesundheitlich')">🤒 Gesundheitlich</button>
                <button type="button" class="reason-chip" onclick="setAbmeldeGrund('${eventId}', 'Terminüberschneidung')">📅 Überschneidung</button>
            </div>

            <div style="text-align:left; margin-bottom:12px;">
                <label for="input-grund-${eventId}" style="font-size:0.85rem; font-weight:bold; color:#475569;">Abmeldegrund (fakultativ):</label>
                <textarea id="input-grund-${eventId}" rows="2" placeholder="z.B. Ferien, geschäftlich unterwegs..." style="width:100%; padding:10px; border-radius:8px; border:1px solid #cbd5e1; margin-top:4px; font-size:max(1rem, 1em); font-family:inherit; resize:vertical;"></textarea>
            </div>

            <div class="hero-actions" style="margin-top: 10px;">
                <button type="button" class="hero-btn error" style="flex:1;" onclick="submitRSVP('${eventId}', false)">
                    Abmeldung absenden
                </button>
                <button type="button" class="hero-btn" style="background:#94a3b8; color:white;" onclick="loadTermine()">
                    Zurück
                </button>
            </div>
        </div>
    `;

    heroCard.innerHTML = html;

    // Automatischer Fokus auf das Textfeld
    setTimeout(() => {
        const input = document.getElementById(`input-grund-${eventId}`);
        if (input) input.focus();
    }, 100);
};

window.setAbmeldeGrund = function(eventId, text) {
    const input = document.getElementById(`input-grund-${eventId}`);
    if (input) {
        input.value = text;
        input.focus();
    }
};

window.submitRSVP = async function(eventId, attending) {
    const user = JSON.parse(localStorage.getItem('sportschuetzen_user'));
    if (!user) return;
    
    let count = 1;
    let essen = 0;
    let vegi = 0;
    let grund = '';
    const answers = {};
    
    const curEvent = (allTermine || []).find(x => String(x.id) === String(eventId));

    if (attending) {
        const countInput = document.getElementById(`input-count-${eventId}`);
        if (countInput) count = parseInt(countInput.value) || 1;
        
        const essenInput = document.getElementById(`input-essen-${eventId}`);
        if (essenInput) essen = parseInt(essenInput.value) || 0;

        const vegiInput = document.getElementById(`input-vegi-${eventId}`);
        if (vegiInput) vegi = parseInt(vegiInput.value) || 0;

        // Dynamische Zusatzfragen validieren und sammeln
        if (curEvent && Array.isArray(curEvent.questions_schema) && curEvent.questions_schema.length > 0) {
            for (const q of curEvent.questions_schema) {
                if (q.type === 'multiselect') {
                    const checkedNodes = document.querySelectorAll(`input[name="q-cb-${eventId}-${q.id}"]:checked`);
                    const checkedVals = Array.from(checkedNodes).map(cb => cb.value);
                    if (q.required && checkedVals.length === 0) {
                        await showAppDialog({ title: 'Eingabe erforderlich', message: `Bitte wähle mindestens eine Option für: ${q.title || 'Zusatzfrage'}` });
                        return;
                    }
                    answers[q.id] = checkedVals;
                } else {
                    const inp = document.getElementById(`q-input-${eventId}-${q.id}`);
                    const val = inp ? inp.value.trim() : '';
                    if (q.required && !val) {
                        if (inp) {
                            inp.dataset.touched = '1';
                            syncFieldValidity(inp);
                        }
                        await showAppDialog({ title: 'Pflichtfeld fehlt', message: `Bitte fülle das Pflichtfeld aus: ${q.title || 'Zusatzfrage'}` });
                        if (inp) inp.focus();
                        return;
                    }
                    answers[q.id] = (q.type === 'number') ? (val ? Number(val) : 0) : val;
                }
            }
        }
    } else {
        const grundInput = document.getElementById(`input-grund-${eventId}`);
        if (grundInput) grund = grundInput.value.trim();
    }
    
    document.getElementById(`rsvp-${eventId}`).innerHTML = `<span style="font-size:0.8rem; color:white; font-weight:bold;">Verarbeite...</span>`;

    try {
        const cleanLizenz = String(user.lizenz).padStart(6, '0');
        const ok = await saveRSVPToSupabase(eventId, cleanLizenz, attending, count, essen, vegi, grund, '', answers);
        if (!ok) throw new Error("Fehler beim Speichern in Supabase");
        
        if (curEvent) {
            curEvent.attending = attending;
            curEvent.count = count;
            curEvent.essen = essen;
            curEvent.vegi = vegi;
            curEvent.grund = grund;
            curEvent.answers = answers;
        }

        loadTermine();
    } catch(e) { 
        console.error(e);
        await showAppDialog({ title: 'Speicherfehler', message: "Fehler: Deine Antwort konnte nicht gespeichert werden. Bitte versuche es erneut." });
        loadTermine();
    }
};


// ============================================================
// POLL-KARTE: Auswärtsschiessen mit Mehrfach-Checkboxen & Telegram-Style Bars
// ============================================================

function renderPollCard(t, heroWrap) {
    const months = ["Jan.", "Feb.", "März", "April", "Mai", "Juni", "Juli", "Aug.", "Sept.", "Okt.", "Nov.", "Dez."];
    const days   = ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"];

    function fmtOption(opt) {
        if (!opt.datum) return opt.label || '?';
        const d = new Date(opt.datum + 'T12:00:00');
        const weekday = days[d.getDay()];
        const dateStr = `${d.getDate()}. ${months[d.getMonth()]}`;
        const timeStr = (opt.start && opt.ende) ? ` ${opt.start} - ${opt.ende} Uhr` : (opt.start ? ` ${opt.start} Uhr` : '');
        return `${weekday} ${dateStr}${timeStr}`;
    }

    const votedIds = t.optionids ? String(t.optionids).split(',').map(s => s.trim()).filter(Boolean) : [];
    const hasVoted = votedIds.length > 0;
    const isAbsent = (t.attending === false || t.attending === 'false') && !hasVoted;
    const isEditing = !!t.isEditing;

    // Results-Modus anzeigen wenn bereits abgestimmt oder abgemeldet, und nicht im Editiermodus
    const showResults = (hasVoted || isAbsent) && !isEditing;

    const dateRange = (() => {
        if (!t.options || t.options.length === 0) return '';
        const dates = t.options.filter(o => o.datum).map(o => new Date(o.datum + 'T12:00:00'));
        if (dates.length === 0) return '';
        const minD = new Date(Math.min(...dates.map(d => d.getTime())));
        const maxD = new Date(Math.max(...dates.map(d => d.getTime())));
        if (minD.toDateString() === maxD.toDateString()) return `${minD.getDate()}. ${months[minD.getMonth()]}`;
        return `${minD.getDate()}. ${months[minD.getMonth()]} – ${maxD.getDate()}. ${months[maxD.getMonth()]}`;
    })();

    const cardId = `rsvp-${t.id}`;
    const results = pollResultsCache[t.id] || null;
    const eventTitle = t.titel || t.title || 'Terminumfrage';
    const isOpen = openPolls.has(String(t.id));

    let cardHtml = '';

    if (showResults) {
        // --- RESULTS VIEW (Telegram & Doodle Style) ---
        const statusClass = isAbsent ? 'absent' : 'success';
        const statusText = isAbsent 
            ? '❌ Du hast für diese Termine abgesagt' 
            : `✅ Deine Auswahl ist erfasst (${votedIds.length} Termin${votedIds.length !== 1 ? 'e' : ''} ausgewählt)`;

        const counts = (results && results.counts) || {};
        const names  = (results && results.names) || {};
        const total  = (results && results.totalVoted) || 0;

        const resultsListHtml = (t.options || []).map((opt, i) => {
            const optId = String(opt.id || i);
            const label = fmtOption(opt);
            const isMyChoice = votedIds.includes(optId);
            const voteCount = counts[optId] || 0;
            const pct = total > 0 ? Math.round((voteCount / total) * 100) : 0;
            const voterList = (names[optId] || []).map(n => {
                const s = String(n).trim();
                if (/^\d+$/.test(s)) {
                    const curUser = JSON.parse(localStorage.getItem('sportschuetzen_user') || '{}');
                    if (curUser && curUser.lizenz && String(curUser.lizenz).padStart(6, '0') === s.padStart(6, '0')) {
                        return curUser.firstname || curUser.vorname || curUser.name || n;
                    }
                    const u = (allUsers || []).find(x => String(x.lizenz || x.id || '').padStart(6, '0') === s.padStart(6, '0'));
                    if (u) return u.firstname || u.vorname || u.name || n;
                }
                return n;
            }).join(', ');

            return `
            <div class="poll-result-item ${isMyChoice ? 'my-choice' : ''}">
                <div class="poll-result-header">
                    <div class="poll-result-title">
                        <span>${escapeHtml(label)}</span>
                        ${isMyChoice ? '<span class="poll-my-badge">Deine Wahl</span>' : ''}
                    </div>
                    <div class="poll-result-percent">
                        ${pct}% <small>(${voteCount} ${voteCount === 1 ? 'Stimme' : 'Stimmen'})</small>
                    </div>
                </div>
                <div class="poll-bar-track">
                    <div class="poll-bar-fill ${isMyChoice ? 'own-vote' : ''}" style="width: ${pct}%;"></div>
                </div>
                ${voterList ? `<div class="poll-voter-names">👥 ${escapeHtml(voterList)}</div>` : ''}
            </div>`;
        }).join('');

        const safePollIdAttr = escapeHtml(t.id);
        const safePollIdJs = escapeJsAttr(t.id);
        const safeCardIdAttr = escapeHtml(cardId);

        cardHtml = `
        <div class="poll-card compact" id="${safeCardIdAttr}">
            <button type="button" class="compact-header" data-poll-toggle="${safePollIdAttr}" aria-expanded="${isOpen ? 'true' : 'false'}" aria-controls="poll-body-${safePollIdAttr}">
                <span class="compact-info">
                    <strong>${escapeHtml(eventTitle)}</strong>
                    <span>🗳️ Umfrage • 📅 ${escapeHtml(dateRange)} ${total > 0 ? `• ${total} Teilnehmer` : ''}</span>
                </span>
                <span class="hero-chip ${isAbsent ? 'error' : 'success'}" style="margin:0; padding:6px 12px; font-size:1.2rem;">
                    ${isAbsent ? '❌' : '✅'}
                </span>
            </button>
            <div class="compact-body" id="poll-body-${safePollIdAttr}" style="display:${isOpen ? 'block' : 'none'}; padding:16px;">
                <div class="poll-status-banner ${statusClass}">
                    ${statusText}
                </div>
                ${buildPollAnswersSummaryHtml(t)}
                ${buildDocButtonsHtml(t)}
                ${buildDetailsHtml(t)}

                <div class="poll-results-list" id="poll-results-list-${safePollIdAttr}">
                    ${resultsListHtml}
                </div>

                <div class="poll-results-actions">
                    <button type="button" class="poll-btn-edit" onclick="window.reopenPollVote('${safePollIdJs}')">
                        ✏️ Auswahl ändern
                    </button>
                    ${!isAbsent 
                        ? `<button type="button" class="poll-btn-absagen" onclick="submitPollAbsent('${safePollIdJs}')">Absagen</button>` 
                        : `<button type="button" class="poll-btn-edit" onclick="window.reopenPollVote('${safePollIdJs}')">Doch teilnehmen</button>`
                    }
                </div>
            </div>
        </div>`;

    } else {
        // --- VOTING MODE (Neue Abstimmung oder Bearbeitungsmodus) ---
        const safePollIdAttr = escapeHtml(t.id);
        const safePollIdJs = escapeJsAttr(t.id);
        const safeCardIdAttr = escapeHtml(cardId);
        const optionsHtml = (t.options || []).map((opt, i) => {
            const optId = String(opt.id || i);
            const label = fmtOption(opt);
            const isChecked = votedIds.includes(optId);

            return `
            <label class="poll-select-card ${isChecked ? 'selected' : ''}" for="poll-opt-${safePollIdAttr}-${i}">
                <span class="poll-select-header">
                    <input type="checkbox" id="poll-opt-${safePollIdAttr}-${i}" name="poll-${safePollIdAttr}" value="${escapeHtml(optId)}"
                        ${isChecked ? 'checked' : ''}
                        onchange="this.closest('.poll-select-card').classList.toggle('selected', this.checked)">
                    <span class="poll-select-label">${escapeHtml(label)}</span>
                </span>
            </label>`;
        }).join('');

        cardHtml = `
        <div class="poll-card" id="${safeCardIdAttr}">
            <div class="poll-top-badge">🗳️ Terminumfrage</div>
            <h3 class="poll-title">${escapeHtml(eventTitle)}</h3>
            <div class="poll-meta">📅 ${escapeHtml(dateRange)}</div>
            
            <div class="poll-prompt-box">
                Welche Termine passen dir? (Mehrfachauswahl möglich)
            </div>
            ${buildDocButtonsHtml(t)}
            ${buildDetailsHtml(t)}

            <fieldset class="poll-fieldset">
                <legend class="visually-hidden">Verfügbare Termine für ${escapeHtml(eventTitle)}</legend>
                <div class="poll-voting-list" id="poll-options-${safePollIdAttr}">
                    ${optionsHtml}
                </div>
            </fieldset>

            ${buildPollQuestionsHtml(t)}

            <div class="poll-voting-actions">
                <button type="button" class="poll-btn-submit" onclick="submitPollVote('${safePollIdJs}')">
                    ${isEditing ? 'Auswahl aktualisieren' : 'Antwort senden'}
                </button>
                ${isEditing ? `
                    <button type="button" class="poll-btn-cancel" onclick="window.cancelPollEdit('${safePollIdJs}')">
                        Abbrechen
                    </button>
                ` : ''}
                <button type="button" class="poll-btn-cant" onclick="submitPollAbsent('${safePollIdJs}')">
                    Keiner dieser Termine passt mir (Absagen)
                </button>
            </div>
        </div>`;
    }

    heroWrap.insertAdjacentHTML('beforeend', cardHtml);
    const renderedCard = document.getElementById(cardId);
    if (renderedCard) initAccessibleValidation(renderedCard);

    // Falls Ergebnisse noch nicht im Cache waren und wir im Results-Mode sind, asynchron nachladen
    if (showResults && !results) {
        fetchPollResultsAsync(t.id, (freshResults) => {
            pollResultsCache[t.id] = freshResults;
            const cardEl = document.getElementById(cardId);
            if (cardEl) {
                const wasOpen = document.getElementById(`poll-body-${t.id}`)?.style.display === 'block';
                const tempWrap = document.createElement('div');
                renderPollCard(t, tempWrap);
                if (tempWrap.firstElementChild) {
                    cardEl.replaceWith(tempWrap.firstElementChild);
                    if (wasOpen) {
                        const newBody = document.getElementById(`poll-body-${t.id}`);
                        if (newBody) newBody.style.display = 'block';
                        const newToggle = document.querySelector(`.compact-header[data-poll-toggle="${t.id}"]`);
                        if (newToggle) newToggle.setAttribute('aria-expanded', 'true');
                    }
                }
            }
        });
    }
}

// Hilfsfunktion: Poll-Ergebnisse asynchron laden
async function fetchPollResultsAsync(eventId, callback) {
    try {
        const data = await fetchPollResultsFromSupabase(eventId);
        if (data) callback(data);
    } catch(e) {
        console.warn('Poll-Ergebnisse konnten nicht geladen werden:', e);
    }
}

window.togglePollDetails = function(eventId) {
    const body = document.getElementById(`poll-body-${eventId}`);
    if (!body) return;
    const willOpen = (body.style.display === 'none' || !body.style.display);
    body.style.display = willOpen ? 'block' : 'none';
    const toggleBtn = document.querySelector(`.compact-header[data-poll-toggle="${eventId}"]`);
    if (toggleBtn) toggleBtn.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
    if (willOpen) openPolls.add(String(eventId));
    else openPolls.delete(String(eventId));
};

window.reopenPollVote = function(eventId) {
    openPolls.add(String(eventId));
    const t = allTermine.find(x => String(x.id) === String(eventId));
    if (!t) return;
    const card = document.getElementById(`rsvp-${eventId}`);
    if (!card) return;

    const tempWrap = document.createElement('div');
    renderPollCard({ ...t, isEditing: true }, tempWrap);
    if (tempWrap.firstElementChild) {
        card.replaceWith(tempWrap.firstElementChild);
        initAccessibleValidation(document.getElementById(`rsvp-${eventId}`));
    }
};

window.cancelPollEdit = function(eventId) {
    const t = allTermine.find(x => String(x.id) === String(eventId));
    if (!t) return;
    const card = document.getElementById(`rsvp-${eventId}`);
    if (!card) return;

    const tempWrap = document.createElement('div');
    renderPollCard({ ...t, isEditing: false }, tempWrap);
    if (tempWrap.firstElementChild) {
        card.replaceWith(tempWrap.firstElementChild);
    }
};

window.submitPollVote = async function(eventId) {
    openPolls.add(String(eventId));
    const user = JSON.parse(localStorage.getItem('sportschuetzen_user'));
    if (!user) return;

    const checkboxes = document.querySelectorAll(`#rsvp-${eventId} input[name="poll-${eventId}"]:checked`);
    const selectedIds = Array.from(checkboxes).map(cb => cb.value).filter(Boolean);

    if (selectedIds.length === 0) {
        await showAppDialog({ title: 'Auswahl fehlt', message: 'Bitte wähle mindestens einen Termin aus, oder klicke auf "Keiner dieser Termine passt mir".' });
        return;
    }

    const curEvent = (allTermine || []).find(x => String(x.id) === String(eventId));
    const answers = {};
    if (curEvent && Array.isArray(curEvent.questions_schema) && curEvent.questions_schema.length > 0) {
        for (const q of curEvent.questions_schema) {
            if (q.type === 'multiselect') {
                const checkedNodes = document.querySelectorAll(`input[name="poll-q-cb-${eventId}-${q.id}"]:checked`);
                const checkedVals = Array.from(checkedNodes).map(cb => cb.value);
                if (q.required && checkedVals.length === 0) {
                    await showAppDialog({ title: 'Eingabe erforderlich', message: `Bitte wähle mindestens eine Option für: ${q.title || 'Zusatzfrage'}` });
                    return;
                }
                answers[q.id] = checkedVals;
            } else {
                const inp = document.getElementById(`poll-q-input-${eventId}-${q.id}`);
                const val = inp ? inp.value.trim() : '';
                if (q.required && !val) {
                    if (inp) {
                        inp.dataset.touched = '1';
                        syncFieldValidity(inp);
                    }
                    await showAppDialog({ title: 'Pflichtfeld fehlt', message: `Bitte fülle das Pflichtfeld aus: ${q.title || 'Zusatzfrage'}` });
                    if (inp) inp.focus();
                    return;
                }
                answers[q.id] = (q.type === 'number') ? (val ? Number(val) : 0) : val;
            }
        }
    }

    const btn = document.querySelector(`#rsvp-${eventId} .poll-btn-submit`) || document.querySelector(`#rsvp-${eventId} .poll-submit-btn`);
    if (btn) { btn.textContent = 'Speichere...'; btn.disabled = true; }

    try {
        const cleanLizenz = String(user.lizenz).padStart(6, '0');
        const rawOptIds = selectedIds.join(',');

        // 1. Supabase Master (direkt speichern)
        const ok = await saveRSVPToSupabase(eventId, cleanLizenz, true, 1, 0, 0, '', rawOptIds, answers);
        if (!ok) throw new Error('Fehler beim Speichern in Supabase');
        
        if (curEvent) {
            curEvent.attending = true;
            curEvent.optionids = rawOptIds;
            curEvent.answers = answers;
        }

        // Cache leeren für Event, damit frische Daten geladen werden
        delete pollResultsCache[eventId];
        loadTermine();
    } catch(e) {
        console.error(e);
        await showAppDialog({ title: 'Speicherfehler', message: 'Fehler beim Speichern. Bitte erneut versuchen.' });
        if (btn) { btn.textContent = 'Antwort senden'; btn.disabled = false; }
    }
};

window.submitPollAbsent = async function(eventId) {
    openPolls.add(String(eventId));
    const user = JSON.parse(localStorage.getItem('sportschuetzen_user'));
    if (!user) return;

    const card = document.getElementById(`rsvp-${eventId}`);
    if (card) card.innerHTML = '<span style="font-size:0.85rem; color:#64748b; padding:10px; display:block; text-align:center;">Speichere...</span>';

    try {
        const cleanLizenz = String(user.lizenz).padStart(6, '0');

        // 1. Supabase Master (direkt speichern)
        const ok = await saveRSVPToSupabase(eventId, cleanLizenz, false, 1, 0, 0, 'Kein Termin passt', '', {});
        if (!ok) throw new Error('Fehler beim Speichern in Supabase');

        const curEvent = (allTermine || []).find(x => String(x.id) === String(eventId));
        if (curEvent) {
            curEvent.attending = false;
            curEvent.optionids = '';
            curEvent.grund = 'Kein Termin passt';
            curEvent.answers = {};
        }

        delete pollResultsCache[eventId];
        loadTermine();
    } catch(e) {
        console.error(e);
        await showAppDialog({ title: 'Speicherfehler', message: 'Fehler beim Speichern.' });
    }
};

window.showParticipants = async function(eventId) {
    const modal = document.getElementById('participant-modal');
    const list = document.getElementById('participant-list');
    if (!modal || !list) return;

    const openDialog = () => {
        if (typeof modal.showModal === 'function') {
            if (!modal.open) modal.showModal();
        } else {
            modal.setAttribute('open', '');
        }
    };
    
    const renderList = (data) => {
        list.innerHTML = (Array.isArray(data) && data.length > 0)
            ? data.map(n => {
                const name = (n.vorname || n.nachname)
                    ? `${n.nachname || ''} ${n.vorname || ''}`.trim()
                    : (n.name || `Lizenz ${n.lizenz || '?'}`);
                return `<li><span>${escapeHtml(name)}</span> <span class="status-yes">✅</span></li>`;
              }).join('') 
            : '<li>Noch keine Anmeldungen.</li>';
    };

    // 1. SOFORT AUS CACHE ANZEIGEN (0 ms)
    if (participantsCache[eventId]) {
        renderList(participantsCache[eventId]);
        openDialog();
        // Revalidate im Hintergrund aus Supabase
        fetchParticipantsFromSupabase(eventId)
            .then(fresh => {
                if (Array.isArray(fresh) && fresh.length > 0) {
                    participantsCache[eventId] = fresh;
                    renderList(fresh);
                }
            })
            .catch(() => {});
        return;
    }

    list.innerHTML = '<li>Lade Teilnehmer...</li>';
    openDialog();
    
    try {
        const data = await fetchParticipantsFromSupabase(eventId);
        participantsCache[eventId] = data;
        renderList(data);
    } catch(e) { list.innerHTML = '<li style="color:red;">Fehler beim Laden.</li>'; }
};

window.closeParticipantsModal = function() {
    const modal = document.getElementById('participant-modal');
    if (!modal) return;
    if (typeof modal.close === 'function') {
        if (modal.open) modal.close();
    } else {
        modal.removeAttribute('open');
    }
};

// --- TRACKING ---

/**
 * Protokolliert im Backend, dass ein User eine bestimmte RSVP-Karte gesehen hat.
 */
async function trackRSVPView(eventId, lizenz) {
    if (!eventId || !lizenz) return;

    const trackKey = `viewed_${eventId}_${lizenz}`;
    if (localStorage.getItem(trackKey)) return;

    try {
        // 1. Supabase Track (asynchron)
        await fetch(`${SUPABASE_REST_URL}/poll_views`, {
            method: 'POST',
            headers: {
                'apikey': SUPABASE_ANON_KEY,
                'Authorization': `Bearer ${SUPABASE_ANON_KEY}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                event_id: String(eventId),
                lizenz: String(lizenz),
                info: 'Gesehen (App)'
            })
        });
        localStorage.setItem(trackKey, "true");
        console.log("View tracked for event in Supabase:", eventId);
    } catch (e) {
        // Silent fail, damit die App bei Tracking-Fehlern nicht abstürzt
    }
}
