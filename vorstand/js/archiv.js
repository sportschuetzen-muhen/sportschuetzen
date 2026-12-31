/**
 * VEREINS-ARCHIV, DOKUMENTEN-MANAGEMENT & KI-ARCHIVAR (V2)
 * Sportschützen Muhen – Vorstandsportal
 *
 * Single Source of Truth:
 *   - Supabase PostgreSQL: public.documents (1'148+ Dokumente) & public.document_chunks (6'700+ Chunks)
 *   - Supabase Storage: Bucket 'club-documents' (archiv/<subcategory>/...)
 *   - Live-RAG & Volltextsuche: RPC public.search_archive_fulltext + Groq Proxy (qwen/qwen3.8-27b)
 *
 * Richtlinien-Konformität (AGENTS.md):
 *   - Kein GAS-Fallback (getPdfLink entfernt), kein Google-Drive-Iframe
 *   - Einheitliche Du-Form
 *   - UIConfirmKit, UIFormatKit, UIButtonKit, UIExportKit
 */

const ARCHIV_SUPABASE_URL = 'https://supabase-muhen.danfamily.uk';
const ARCHIV_SUPABASE_REST = `${ARCHIV_SUPABASE_URL}/rest/v1`;
const ARCHIV_SUPABASE_STORAGE = `${ARCHIV_SUPABASE_URL}/storage/v1`;
const ARCHIV_SUPABASE_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJyb2xlIjoiYW5vbiIsImlzcyI6InN1cGFiYXNlIiwiaWF0IjoxNzg5ODI0MTM4LCJleHAiOjE5NDc1MDQxMzh9.N6UO60NvNYVRcYc4gcDzwNGp676PNM5SkqGcbayzY3M';

// Erlaubte MIME-Typen gemäss Migration 148 (Bucket 'club-documents')
const ARCHIV_EXT_MIME_MAP = {
    pdf: 'application/pdf',
    doc: 'application/msword',
    dot: 'application/msword',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    docm: 'application/vnd.ms-word.document.macroEnabled.12',
    dotx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.template',
    dotm: 'application/vnd.ms-word.template.macroEnabled.12',
    rtf: 'application/rtf',
    xls: 'application/vnd.ms-excel',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    xlsm: 'application/vnd.ms-excel.sheet.macroEnabled.12',
    xltm: 'application/vnd.ms-excel.template.macroEnabled.12',
    ppt: 'application/vnd.ms-powerpoint',
    pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    odt: 'application/vnd.oasis.opendocument.text',
    ods: 'application/vnd.oasis.opendocument.spreadsheet',
    msg: 'application/vnd.ms-outlook',
    txt: 'text/plain',
    csv: 'text/csv',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    png: 'image/png',
    webp: 'image/webp',
    gif: 'image/gif'
};
const ARCHIV_ALLOWED_MIMES = new Set(Object.values(ARCHIV_EXT_MIME_MAP));

function resolveArchivUploadMimeType(file) {
    const ext = (file?.name?.split('.').pop() || '').toLowerCase();
    const mapped = ARCHIV_EXT_MIME_MAP[ext] || null;
    const browserType = (file?.type || '').split(';')[0].trim();
    if (browserType && browserType !== 'application/octet-stream' && ARCHIV_ALLOWED_MIMES.has(browserType)) {
        return browserType;
    }
    return mapped;
}

// Kanonische Taxonomie (Kategorien & Unterordner)
const ARCHIV_CATEGORIES = {
    all: { label: 'Alle Dokumente', icon: 'fa-layer-group', color: 'primary', group: 'all' },
    // Vorstands-Akten (Vertraulich)
    vorstand: { label: 'Vorstandsprotokolle', icon: 'fa-user-shield', color: 'danger', group: 'vorstand', defaultVis: 'vorstand', defaultSub: 'vorstand_protokolle' },
    gebaeude: { label: 'Gebäude, Umbau & Anlagen', icon: 'fa-building', color: 'warning', group: 'vorstand', defaultVis: 'vorstand', defaultSub: 'schuetzenhaus' },
    versicherungen: { label: 'Versicherungen & Policen', icon: 'fa-shield-halved', color: 'info', group: 'vorstand', defaultVis: 'vorstand', defaultSub: 'policen_schatzungen' },
    anlaesse: { label: 'Festanlässe (ohne Schiessen)', icon: 'fa-champagne-glasses', color: 'success', group: 'vorstand', defaultVis: 'vorstand', defaultSub: 'festanlaesse' },
    schiessbetrieb: { label: 'Schiessbetrieb, KK/LG & Listen', icon: 'fa-bullseye', color: 'secondary', group: 'vorstand', defaultVis: 'vorstand', defaultSub: 'abteilung_kk' },
    // Vereins- & Mitgliederarchiv
    gv: { label: 'GV-Protokolle', icon: 'fa-landmark', color: 'primary', group: 'members', defaultVis: 'members', defaultSub: '01_protokolle' },
    berichte: { label: 'Jahresberichte', icon: 'fa-chart-line', color: 'info', group: 'members', defaultVis: 'members', defaultSub: '05_berichte' },
    einladungen: { label: 'GV-Einladungen', icon: 'fa-envelope-open-text', color: 'success', group: 'members', defaultVis: 'members', defaultSub: '02_einladungen' },
    chronik: { label: 'Chronik & Presse', icon: 'fa-book-open', color: 'warning', group: 'members', defaultVis: 'members', defaultSub: '30_chroniken' },
    statuten: { label: 'Statuten & Reglemente', icon: 'fa-scale-balanced', color: 'dark', group: 'members', defaultVis: 'members', defaultSub: 'statuten_reglemente' }
};

const ARCHIV_SUBCATEGORIES = {
    '01_protokolle': 'GV-Protokolle & Anträge',
    '02_einladungen': 'GV-Einladungen & Traktanden',
    '05_berichte': 'Jahresberichte Präsident & JS',
    '30_chroniken': 'Vereinschroniken & Jubiläen',
    'presse': 'Presseartikel & Zeitungsberichte',
    'statuten_reglemente': 'Statuten, Reglemente & Vereinbarungen',
    'vorstand_protokolle': 'Vorstandsprotokolle (1973–heute)',
    'gv_vorlagen': 'GV-Vorlagen & Entwürfe',
    'schuetzenhaus': 'Schützenhaus & Verträge (Pacht/Baurecht)',
    'umbau_neubau': 'Umbau 1973/74 & Neubau Rüteli',
    'scheiben_2016': 'Elektronische Scheiben 2016',
    'anlagen_50m_10m': '50m & 10m Schiessanlagen (SIUS)',
    'vermietung_historisch': 'Vermietung Schützenstube (Historisch)',
    'policen_schatzungen': 'Policen (AGV/USS) & Schatzungen',
    'festanlaesse': 'Dorffest, Jugendfest, Schülerfest & Anlässe',
    'abteilung_kk': 'Abteilung Kleinkaliber 50m',
    'abteilung_lg': 'Abteilung Luftgewehr 10m',
    'mitglieder_listen': 'Mitglieder-, Gewehr- & Schlüssellisten',
    'kleider_ausbildung': 'Kleider, Jungschützen & Ausbildung'
};

// Modul-Zustand
let archivState = {
    documents: [],
    loaded: false,
    loading: false,
    activeTab: 'explorer',     // 'explorer' | 'ki' | 'werkstatt'
    activeCategory: 'all',
    activeSubcategory: 'all',
    activeDecade: 'all',
    activeStatusFilter: 'all', // 'all' | 'completed' | 'pending'
    activeVisFilter: 'all',    // 'all' | 'vorstand' | 'members'
    searchQuery: '',
    serverSearchMap: null,
    serverSearchQuery: '',
    searchSeq: 0,
    searchTimer: null,
    page: 1,
    pageSize: 40,
    sortKey: 'year',
    sortDir: 'desc',
    userSorted: false,
    aiScopeCategory: 'all',
    currentModalDocId: null
};

let archivBatchState = {
    running: false,
    stopRequested: false,
    total: 0,
    done: 0,
    success: 0,
    skipped: 0,
    errors: 0,
    currentTitle: '',
    currentDetail: '',
    logs: []
};

try { localStorage.removeItem('archiv_ai_token'); } catch (_) {}

let archivAiConfig = {
    model: localStorage.getItem('archiv_ai_model') || 'qwen/qwen3.8-27b',
    endpoint: localStorage.getItem('archiv_ai_endpoint') || 'https://homeassistant-api.dan-hunziker73.workers.dev/groq/chat/completions'
};

// Injiziert modulbezogene Responsive-, Touch-, Modal- und A11y-Styles genau einmal
window.ensureArchivStylesOnce = function () {
    if (document.getElementById('archiv-responsive-styles')) return;
    const style = document.createElement('style');
    style.id = 'archiv-responsive-styles';

    style.textContent = `
        #view-archiv .archiv-v2-wrapper {
            container: archiv-workspace / inline-size;
        }

        /* Tabular numerals fuer KPIs, Badges, Jahreszahlen & Zaehler */
        #view-archiv table td,
        #view-archiv .badge,
        #view-archiv .fs-4,
        #archiv-doc-split-modal .badge,
        #archiv-share-modal .small {
            font-variant-numeric: tabular-nums;
        }

        /* Explorer-Tabelle, Chat & Pending-Zeilen */
        #view-archiv .archiv-table-wrap {
            overscroll-behavior-x: contain;
        }
        #view-archiv #archiv-documents-table {
            min-width: 780px;
        }
        #view-archiv .archiv-doc-open-btn {
            display: block;
            width: 100%;
            padding: 0;
            border: 0;
            background: transparent;
            color: inherit;
            text-align: left;
            font: inherit;
            font-weight: 700;
            cursor: pointer;
        }
        #view-archiv #chat-messages-container {
            height: 470px;
            background: rgba(248, 250, 252, 0.65);
            overscroll-behavior-y: contain;
        }
        #view-archiv #archiv-pending-list {
            max-height: 440px;
            overscroll-behavior-y: contain;
        }
        #view-archiv .archiv-pending-row {
            flex-wrap: wrap;
            gap: 0.5rem;
        }
        #view-archiv .archiv-pending-meta {
            min-width: 0;
            flex: 1 1 200px;
        }

        /* Textareas & Split-Modal (dvh statt vh, kein Inline font-size < 16px) */
        #archiv-doc-split-modal .archiv-mono-textarea,
        #archiv-upload-modal .archiv-mono-textarea {
            font-size: 0.78rem;
            line-height: 1.5;
        }
        #archiv-doc-split-modal .archiv-mono-textarea {
            min-height: 280px;
        }
        #archiv-doc-split-modal .archiv-split-dialog {
            max-width: 94vw;
        }
        #archiv-doc-split-modal .archiv-split-content {
            border-radius: 18px;
            min-height: 84dvh;
        }
        #archiv-doc-split-modal .archiv-split-row,
        #archiv-doc-split-modal .archiv-split-preview-col {
            min-height: 74dvh;
        }
        #archiv-doc-split-modal .archiv-split-iframe {
            width: 100%;
            height: 75dvh;
            border: 0;
            flex-grow: 1;
        }
        #archiv-doc-split-modal .archiv-split-img-wrap {
            max-height: 75dvh;
        }
        #archiv-doc-split-modal .archiv-split-img {
            max-height: 70dvh;
            object-fit: contain;
        }

        /* Aktiver Tab nicht nur ueber Farbe erkennbar (SC 1.4.1 / Forced Colors) */
        #view-archiv #archiv-main-tabs .nav-link {
            border: 1px solid transparent;
        }
        #view-archiv #archiv-main-tabs .nav-link[aria-selected="true"] {
            border-color: currentColor;
        }

        /* Tastaturfokus (WCAG 2.2 AA SC 2.4.7) */
        #view-archiv button:focus-visible,
        #view-archiv a:focus-visible,
        #view-archiv th[data-sort-key]:focus-visible,
        #view-archiv .table-responsive[tabindex="0"]:focus-visible,
        #archiv-doc-split-modal button:focus-visible,
        #archiv-doc-split-modal a:focus-visible,
        #archiv-upload-modal button:focus-visible,
        #archiv-share-modal button:focus-visible,
        #archiv-ai-settings-modal button:focus-visible {
            outline: 2px solid var(--primary, #0f3a5d);
            outline-offset: 2px;
        }

        /* WCAG 2.2 AA (SC 2.5.8) Mindestgroesse fuer kompakte Icon-Buttons */
        #view-archiv .archiv-icon-btn,
        #archiv-share-modal .archiv-icon-btn {
            min-width: 28px;
            min-height: 28px;
            display: inline-flex;
            align-items: center;
            justify-content: center;
        }

        /* Einzeilige, horizontal wischbare Tab-Leiste unterhalb 1200 px Desktop */
        @container archiv-workspace (inline-size < 840px) {
            #view-archiv #archiv-main-tabs {
                display: flex !important;
                flex-wrap: nowrap !important;
                overflow-x: auto;
                max-width: 100%;
                scroll-snap-type: inline proximity;
                scroll-padding-inline: 12px;
                scrollbar-width: thin;
                border-radius: 14px !important;
            }
            #view-archiv #archiv-main-tabs .nav-item,
            #view-archiv #archiv-main-tabs .nav-link {
                flex: 0 0 auto;
                white-space: nowrap;
                scroll-snap-align: start;
            }
        }

        @media (max-width: 767.98px) {
            #view-archiv #chat-messages-container {
                height: min(470px, 55dvh);
                padding: 1rem !important;
            }
            #archiv-doc-split-modal .modal-dialog,
            #archiv-upload-modal .modal-dialog,
            #archiv-share-modal .modal-dialog,
            #archiv-ai-settings-modal .modal-dialog {
                margin: 0.5rem;
                max-width: calc(100vw - 1rem);
                max-height: calc(100dvh - 1rem);
            }
            #archiv-doc-split-modal .archiv-split-content,
            #archiv-doc-split-modal .archiv-split-row,
            #archiv-doc-split-modal .archiv-split-preview-col {
                min-height: 0;
            }
            #archiv-doc-split-modal .archiv-split-iframe {
                height: 42dvh;
            }
            #archiv-doc-split-modal .archiv-split-img-wrap {
                max-height: 42dvh;
            }
            #archiv-doc-split-modal .archiv-split-img {
                max-height: 38dvh;
            }
            #archiv-doc-split-modal .modal-header {
                flex-wrap: wrap;
                gap: 0.5rem;
                padding-inline: 1rem !important;
            }
            #archiv-doc-split-modal .modal-header > div:first-child {
                min-width: 0;
                flex: 1 1 180px;
            }
            #archiv-doc-split-modal #archiv-modal-title {
                overflow-wrap: anywhere;
            }
            #archiv-doc-split-modal .modal-body,
            #archiv-upload-modal .modal-body,
            #archiv-share-modal .modal-body,
            #archiv-ai-settings-modal .modal-body {
                scroll-padding-bottom: max(24px, env(safe-area-inset-bottom));
                overscroll-behavior-y: contain;
            }
            #archiv-upload-modal .modal-footer,
            #archiv-ai-settings-modal .modal-footer {
                flex-wrap: wrap;
                gap: 0.5rem;
                padding-bottom: max(0.75rem, env(safe-area-inset-bottom));
            }
        }

        @media (max-width: 575.98px) {
            #archiv-upload-modal .modal-body,
            #archiv-share-modal .modal-body,
            #archiv-ai-settings-modal .modal-body {
                padding: 1rem !important;
            }
        }

        /* Projekt-Touch-Standard (44x44 px & 16 px Auto-Zoom-Schutz) strikt unter pointer: coarse */
        @media (pointer: coarse) {
            #view-archiv #archiv-main-tabs .nav-link,
            #view-archiv .archiv-doc-open-btn,
            #view-archiv .btn,
            #archiv-doc-split-modal .btn,
            #archiv-upload-modal .btn,
            #archiv-share-modal .btn,
            #archiv-ai-settings-modal .btn {
                min-height: 44px;
            }
            #view-archiv .archiv-icon-btn,
            #archiv-share-modal .archiv-icon-btn,
            #archiv-doc-split-modal .btn-close,
            #archiv-upload-modal .btn-close,
            #archiv-share-modal .btn-close,
            #archiv-ai-settings-modal .btn-close {
                min-width: 44px;
                min-height: 44px;
            }
            #view-archiv input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"]),
            #view-archiv select,
            #view-archiv textarea,
            #archiv-doc-split-modal input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"]),
            #archiv-doc-split-modal select,
            #archiv-doc-split-modal textarea,
            #archiv-upload-modal input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"]),
            #archiv-upload-modal select,
            #archiv-upload-modal textarea,
            #archiv-share-modal input,
            #archiv-share-modal select,
            #archiv-ai-settings-modal input {
                font-size: max(16px, 1rem) !important;
                min-height: 44px;
            }
            #archiv-doc-split-modal textarea,
            #archiv-upload-modal textarea {
                min-height: 160px;
            }
        }

        @media (hover: hover) and (pointer: fine) {
            #view-archiv .archiv-doc-open-btn:hover {
                color: var(--primary, #0f3a5d);
                text-decoration: underline;
            }
        }

        @media (prefers-reduced-motion: reduce) {
            #view-archiv,
            #view-archiv *,
            #archiv-doc-split-modal,
            #archiv-doc-split-modal *,
            #archiv-upload-modal,
            #archiv-upload-modal *,
            #archiv-share-modal,
            #archiv-share-modal *,
            #archiv-ai-settings-modal,
            #archiv-ai-settings-modal * {
                transition-duration: 0.01ms !important;
                animation-duration: 0.01ms !important;
                scroll-behavior: auto !important;
            }
        }
    `;

    document.head.appendChild(style);
};

function _archivScrollActiveTabIntoView(btn) {
    const tablist = document.getElementById('archiv-main-tabs');
    if (!tablist || !btn || tablist.scrollWidth <= tablist.clientWidth + 1) return;
    const listRect = tablist.getBoundingClientRect();
    const btnRect = btn.getBoundingClientRect();
    let targetLeft = tablist.scrollLeft;
    if (btnRect.left < listRect.left) {
        targetLeft += btnRect.left - listRect.left - 12;
    } else if (btnRect.right > listRect.right) {
        targetLeft += btnRect.right - listRect.right + 12;
    } else {
        return;
    }
    const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    tablist.scrollTo({
        left: Math.max(0, targetLeft),
        behavior: reduced ? 'auto' : 'smooth'
    });
}

function _archivBindTabsKeyboard() {
    const tablist = document.getElementById('archiv-main-tabs');
    if (!tablist || tablist.dataset.archivTabsBound === '1') return;
    tablist.dataset.archivTabsBound = '1';

    tablist.addEventListener('keydown', (event) => {
        const tabs = Array.from(tablist.querySelectorAll('[role="tab"]'));
        if (!tabs.length) return;
        const idx = tabs.indexOf(document.activeElement);
        if (idx === -1) return;

        let nextIdx = -1;
        if (event.key === 'ArrowRight') nextIdx = (idx + 1) % tabs.length;
        else if (event.key === 'ArrowLeft') nextIdx = (idx - 1 + tabs.length) % tabs.length;
        else if (event.key === 'Home') nextIdx = 0;
        else if (event.key === 'End') nextIdx = tabs.length - 1;
        if (nextIdx === -1) return;

        event.preventDefault();
        const nextBtn = tabs[nextIdx];
        const nextTab = nextBtn.getAttribute('data-archiv-tab');
        if (nextTab) {
            switchArchivTab(nextTab);
            nextBtn.focus();
            _archivScrollActiveTabIntoView(nextBtn);
        }
    });
}

function _archivBindSortableHeaders() {
    const table = document.getElementById('archiv-documents-table');
    if (!table || !table.tHead) return;
    table.tHead.querySelectorAll('th[data-sort-key]').forEach(th => {
        if (!th.hasAttribute('tabindex')) th.setAttribute('tabindex', '0');
    });
    if (table.dataset.archivSortA11yBound === '1') return;
    table.dataset.archivSortA11yBound = '1';

    table.tHead.addEventListener('keydown', (event) => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        if (event.target.closest('input, button, a, .tk-resizer')) return;
        const th = event.target.closest('th[data-sort-key]');
        if (!th) return;
        event.preventDefault();
        th.click();
    });
}

// ============================================================================
// 1. INITIALISIERUNG & NAVIGATION HOOK
// ============================================================================
document.addEventListener('DOMContentLoaded', () => {
    // Falls das Archiv bereits als aktive View geladen ist, initialisieren
    const activeView = document.querySelector('.module-view.active');
    if (activeView && activeView.id === 'view-archiv') {
        initArchiv();
    }
});

function canManageArchiv() {
    if (window.Perms && typeof window.Perms.hasAny === 'function') {
        return window.Perms.hasAny(['archiv.manage', 'dokumente.manage', '*']);
    }
    const r = (typeof userRole !== 'undefined' && userRole) ? userRole : (localStorage.getItem('portal_role') || '');
    return ['admin', 'vorstand', 'aktuar'].includes(r.toLowerCase());
}

async function getArchivAuthHeaders(extra = {}) {
    let token = ARCHIV_SUPABASE_KEY;
    try {
        const supa = typeof window.getSupabaseClient === 'function' ? window.getSupabaseClient() : window.supabaseClient;
        if (supa && supa.auth) {
            const { data } = await supa.auth.getSession();
            if (data?.session?.access_token) {
                token = data.session.access_token;
            }
        }
    } catch (e) {}
    return {
        'apikey': ARCHIV_SUPABASE_KEY,
        'Authorization': `Bearer ${token}`,
        'Content-Type': 'application/json',
        ...extra
    };
}

/**
 * Erzeugt für private Dateien im Bucket 'club-documents' eine kurzlebige
 * signierte URL über den aktuellen Supabase-JWT des Benutzers.
 */
async function resolveArchivDocSignedUrl(doc) {
    const rawUrl = doc?.file_url || '';
    if (!rawUrl && !doc?.storage_path) return '#';

    let storagePath = doc?.storage_path || '';
    if (!storagePath && rawUrl.includes('/club-documents/')) {
        storagePath = decodeURIComponent(rawUrl.split('/club-documents/')[1].split('?')[0]);
    }

    if (!storagePath) {
        return rawUrl ? `${rawUrl}${rawUrl.includes('?') ? '&' : '?'}t=${Date.now()}` : '#';
    }

    try {
        const supa = typeof window.getSupabaseClient === 'function' ? window.getSupabaseClient() : window.supabaseClient;
        if (supa && supa.storage) {
            const { data, error } = await supa.storage.from('club-documents').createSignedUrl(storagePath, 300);
            if (!error && data?.signedUrl) {
                const sep = data.signedUrl.includes('?') ? '&' : '?';
                return `${data.signedUrl}${sep}t=${Date.now()}`;
            }
        }
    } catch (err) {
        console.warn('⚠️ Signed URL für Archiv-Dokument konnte nicht erstellt werden:', err);
    }

    return rawUrl ? `${rawUrl}${rawUrl.includes('?') ? '&' : '?'}t=${Date.now()}` : '#';
}

async function openArchivDocOriginal(docOrUrl) {
    const docObj = typeof docOrUrl === 'string'
        ? (archivState.documents.find(d => d.id === docOrUrl) || { file_url: docOrUrl })
        : docOrUrl;
    const win = window.open('', '_blank');
    if (win) win.opener = null;
    try {
        const signedUrl = await resolveArchivDocSignedUrl(docObj);
        if (win) {
            win.location.href = signedUrl;
        } else {
            window.open(signedUrl, '_blank', 'noopener');
        }
    } catch (e) {
        if (win) win.close();
        console.error('Fehler beim Öffnen der Archiv-Datei:', e);
    }
}
window.openArchivDocOriginal = openArchivDocOriginal;

async function initArchiv() {
    window.ensureArchivStylesOnce();
    const container = document.getElementById('view-archiv');
    if (!container) return;

    if (!container.querySelector('.archiv-v2-wrapper')) {
        renderArchivShell(container);
    }

    loadArchivAiConfig();
    if (archivState.loading) {
        return; // Ladevorgang läuft bereits, Doppelaufruf ignorieren
    }
    if (!archivState.loaded) {
        await loadAllArchivDocuments();
    } else {
        updateArchivKpisAndBadges();
        renderArchivExplorer();
    }
}

function renderArchivShell(container) {
    window.ensureArchivStylesOnce();
    const canManage = canManageArchiv();

    container.innerHTML = `
        <div class="archiv-v2-wrapper">
            <!-- HEADER & KPI LEISTE -->
            <div class="d-flex justify-content-between align-items-start flex-wrap gap-3 mb-4">
                <div>
                    <div class="d-flex align-items-center flex-wrap gap-2 mb-1">
                        <h2 class="fw-bold text-primary mb-0" style="letter-spacing: -0.5px;">
                            <i class="fas fa-box-archive me-2 text-primary" aria-hidden="true"></i>Vereins-Archiv &amp; Dokumenten-Management
                        </h2>
                        <span class="badge bg-success-subtle text-success border border-success-subtle rounded-pill px-2.5 py-1 small fw-semibold">
                            <i class="fas fa-database me-1" aria-hidden="true"></i>Supabase Storage &amp; RAG
                        </span>
                    </div>
                    <p class="text-muted small mb-0">
                        Zentrales Dokumentenarchiv ab 1919 inklusive vertraulicher Vorstandsprotokolle, Gebäudedossiers, Policen und KI-Volltextsuche.
                    </p>
                </div>
                <div class="d-flex align-items-center flex-wrap gap-2">
                    <button type="button" class="btn btn-sm btn-outline-secondary rounded-pill px-3 fw-semibold" onclick="refreshArchivDocuments(this)" title="Dokumentenbestand neu laden">
                        <i class="fas fa-sync-alt me-1" aria-hidden="true"></i> Aktualisieren
                    </button>
                    <button type="button" class="btn btn-sm btn-outline-primary rounded-pill px-3 fw-semibold" onclick="exportArchivToExcel()" title="Aktuelle Dokumentenliste nach Excel exportieren">
                        <i class="fas fa-file-excel me-1 text-success" aria-hidden="true"></i> Excel-Export
                    </button>
                    ${canManage ? `
                    <button type="button" class="btn btn-sm btn-outline-dark rounded-pill px-3 fw-semibold" onclick="openArchivAiSettingsModal()" title="KI-Sprachmodell &amp; Proxy konfigurieren">
                        <i class="fas fa-sliders-h me-1 text-primary" aria-hidden="true"></i> <span id="archiv-top-model-label">KI-Modell</span>
                    </button>
                    <button type="button" class="btn btn-sm btn-primary rounded-pill px-3.5 fw-bold shadow-xs" onclick="openArchivUploadModal()">
                        <i class="fas fa-cloud-upload-alt me-1" aria-hidden="true"></i> Neues Dokument hochladen
                    </button>
                    ` : ''}
                </div>
            </div>

            <!-- KPI KACHELN -->
            <div class="row g-3 mb-4">
                <div class="col-6 col-md-3">
                    <div class="card border-0 shadow-xs p-3 h-100" style="border-radius: 14px; border-left: 4px solid var(--primary) !important;">
                        <div class="d-flex justify-content-between align-items-center">
                            <div>
                                <div class="text-muted small fw-semibold">Gesamtbestand</div>
                                <div class="fs-4 fw-bold text-primary" id="archiv-kpi-total">–</div>
                            </div>
                            <div class="rounded-circle bg-primary bg-opacity-10 text-primary d-flex align-items-center justify-content-center" style="width: 42px; height: 42px;">
                                <i class="fas fa-folder-tree"></i>
                            </div>
                        </div>
                        <div class="small text-muted mt-1" id="archiv-kpi-years">Zeitraum 1919–heute</div>
                    </div>
                </div>
                <div class="col-6 col-md-3">
                    <div class="card border-0 shadow-xs p-3 h-100" style="border-radius: 14px; border-left: 4px solid #dc2626 !important;">
                        <div class="d-flex justify-content-between align-items-center">
                            <div>
                                <div class="text-muted small fw-semibold">Vorstands-Akten</div>
                                <div class="fs-4 fw-bold text-danger" id="archiv-kpi-vorstand">–</div>
                            </div>
                            <div class="rounded-circle bg-danger bg-opacity-10 text-danger d-flex align-items-center justify-content-center" style="width: 42px; height: 42px;">
                                <i class="fas fa-user-shield"></i>
                            </div>
                        </div>
                        <div class="small text-muted mt-1">Vertraulich (Protokolle, Gebäude, Policen)</div>
                    </div>
                </div>
                <div class="col-6 col-md-3">
                    <div class="card border-0 shadow-xs p-3 h-100" style="border-radius: 14px; border-left: 4px solid #2563eb !important;">
                        <div class="d-flex justify-content-between align-items-center">
                            <div>
                                <div class="text-muted small fw-semibold">Vereins- &amp; GV-Archiv</div>
                                <div class="fs-4 fw-bold text-primary" id="archiv-kpi-members">–</div>
                            </div>
                            <div class="rounded-circle bg-info bg-opacity-10 text-info d-flex align-items-center justify-content-center" style="width: 42px; height: 42px;">
                                <i class="fas fa-users"></i>
                            </div>
                        </div>
                        <div class="small text-muted mt-1">Für Mitglieder auf intern.html sichtbar</div>
                    </div>
                </div>
                <div class="col-6 col-md-3">
                    <div class="card border-0 shadow-xs p-3 h-100" style="border-radius: 14px; border-left: 4px solid #10b981 !important;">
                        <div class="d-flex justify-content-between align-items-center">
                            <div>
                                <div class="text-muted small fw-semibold">Volltext &amp; KI-Index</div>
                                <div class="fs-4 fw-bold text-success" id="archiv-kpi-fulltext">–</div>
                            </div>
                            <div class="rounded-circle bg-success bg-opacity-10 text-success d-flex align-items-center justify-content-center" style="width: 42px; height: 42px;">
                                <i class="fas fa-magnifying-glass-chart"></i>
                            </div>
                        </div>
                        <div class="small text-muted mt-1" id="archiv-kpi-fulltext-sub">Sofort im Text durchsuchbar</div>
                    </div>
                </div>
            </div>

            <!-- HAUPT-TABS -->
            <ul id="archiv-main-tabs" class="nav nav-pills custom-tabs mb-4 p-1.5 rounded-pill bg-white shadow-xs border d-inline-flex flex-wrap gap-1" role="tablist" aria-label="Bereiche im Vereins-Archiv">
                <li class="nav-item" role="presentation">
                    <button type="button" role="tab" data-archiv-tab="explorer" aria-selected="true" tabindex="0" class="nav-link active fw-bold px-4 py-2 rounded-pill bg-primary text-white" id="tab-btn-explorer" onclick="switchArchivTab('explorer')">
                        <i class="fas fa-folder-open me-2" aria-hidden="true"></i>1. Dokumenten-Explorer <span class="badge bg-white text-primary ms-1 rounded-pill" id="tab-badge-explorer">0</span>
                    </button>
                </li>
                <li class="nav-item" role="presentation">
                    <button type="button" role="tab" data-archiv-tab="ki" aria-selected="false" tabindex="-1" class="nav-link fw-bold px-4 py-2 rounded-pill text-secondary" id="tab-btn-ki" onclick="switchArchivTab('ki')">
                        <i class="fas fa-robot me-2" aria-hidden="true"></i>2. KI-Archivar &amp; RAG-Suche
                    </button>
                </li>
                <li class="nav-item" role="presentation">
                    <button type="button" role="tab" data-archiv-tab="werkstatt" aria-selected="false" tabindex="-1" class="nav-link fw-bold px-4 py-2 rounded-pill text-secondary" id="tab-btn-werkstatt" onclick="switchArchivTab('werkstatt')">
                        <i class="fas fa-wand-magic-sparkles me-2" aria-hidden="true"></i>3. Transkriptions-Werkstatt <span class="badge bg-warning-subtle text-warning-emphasis border border-warning-subtle ms-1 rounded-pill" id="tab-badge-pending">0</span>
                    </button>
                </li>
            </ul>

            <!-- ============================================================ -->
            <!-- TAB 1: SUPABASE DOKUMENTEN-EXPLORER                          -->
            <!-- ============================================================ -->
            <div id="archiv-tab-explorer" class="tab-pane-content" role="tabpanel" aria-labelledby="tab-btn-explorer">
                <!-- ORDNER-BEREICHE (VORSTAND vs. MITGLIEDER) -->
                <div class="card border-0 shadow-xs p-3 mb-3" style="border-radius: 16px;">
                    <div class="row g-3">
                        <!-- Spalte A: Vertrauliche Vorstands-Akten -->
                        <div class="col-lg-7">
                            <div class="d-flex align-items-center justify-content-between mb-2">
                                <span class="small fw-bold text-danger text-uppercase" style="letter-spacing: 0.04em;">
                                    <i class="fas fa-lock me-1" aria-hidden="true"></i> Vorstands-Akten (Vertraulich)
                                </span>
                                <button type="button" class="btn btn-xs btn-link text-decoration-none p-0 small" onclick="selectArchivCategory('all')">Alle anzeigen</button>
                            </div>
                            <div class="d-flex flex-wrap gap-1.5" id="archiv-cat-pills-vorstand"></div>
                        </div>
                        <!-- Spalte B: Vereins- & Mitglieder-Archiv -->
                        <div class="col-lg-5 border-start-lg ps-lg-3">
                            <div class="d-flex align-items-center justify-content-between mb-2">
                                <span class="small fw-bold text-primary text-uppercase" style="letter-spacing: 0.04em;">
                                    <i class="fas fa-users me-1" aria-hidden="true"></i> Vereins- &amp; GV-Archiv (Mitglieder)
                                </span>
                            </div>
                            <div class="d-flex flex-wrap gap-1.5" id="archiv-cat-pills-members"></div>
                        </div>
                    </div>

                    <!-- FEINFILTER: SUCHFELD, UNTERORDNER, JAHRZEHNT, VOLLTEXT-STATUS -->
                    <hr class="my-3 opacity-25">
                    <div class="row g-2 align-items-center">
                        <div class="col-12 col-md-5">
                            <div class="input-group input-group-sm">
                                <span class="input-group-text bg-white border-end-0 text-muted"><i class="fas fa-search" aria-hidden="true"></i></span>
                                <input type="search" id="archiv-explorer-search" class="form-control border-start-0" aria-label="Archiv durchsuchen" enterkeyhint="search" placeholder="Suche in Titel, Dateiname, Jahr oder Volltext (z.B. Pachtvertrag, Wasserschaden, 1919)..." oninput="handleArchivSearchInput(this.value)">
                                <button class="btn btn-outline-secondary d-none archiv-icon-btn" id="archiv-search-clear-btn" type="button" onclick="clearArchivExplorerSearch()" title="Suche leeren" aria-label="Suche leeren">
                                    <i class="fas fa-times" aria-hidden="true"></i>
                                </button>
                            </div>
                        </div>
                        <div class="col-6 col-md-3">
                            <select id="archiv-filter-subcat" class="form-select form-select-sm" aria-label="Nach Unterordner filtern" onchange="handleArchivSubcatChange(this.value)">
                                <option value="all">📁 Alle Unterordner</option>
                            </select>
                        </div>
                        <div class="col-6 col-md-2">
                            <select id="archiv-filter-decade" class="form-select form-select-sm" aria-label="Nach Jahrzehnt filtern" onchange="handleArchivDecadeChange(this.value)">
                                <option value="all">📅 Alle Jahrzehnte</option>
                                <option value="2020">2020–heute</option>
                                <option value="2010">2010–2019</option>
                                <option value="2000">2000–2009</option>
                                <option value="1990">1990–1999</option>
                                <option value="1980">1980–1989</option>
                                <option value="1950">1950–1979</option>
                                <option value="1919">1919–1949 (Gründerzeit)</option>
                            </select>
                        </div>
                        <div class="col-12 col-md-2">
                            <select id="archiv-filter-status" class="form-select form-select-sm" aria-label="Nach Volltext-Status filtern" onchange="handleArchivStatusChange(this.value)">
                                <option value="all">🔍 Alle Status</option>
                                <option value="completed">✅ Mit Volltext</option>
                                <option value="pending">⏳ Nur Bild-Scans (ohne Text)</option>
                            </select>
                        </div>
                    </div>
                </div>

                <!-- ERGEBNIS-TABELLE -->
                <div class="card border-0 shadow-xs overflow-hidden" style="border-radius: 16px;">
                    <div class="px-3 py-2.5 bg-light border-bottom d-flex justify-content-between align-items-center flex-wrap gap-2">
                        <div class="small fw-semibold text-muted" id="archiv-results-summary" role="status" aria-live="polite">Lade Dokumente aus Supabase...</div>
                        <div class="d-flex align-items-center flex-wrap gap-2">
                            <div id="archiv-column-toggle"></div>
                            <div class="d-flex align-items-center gap-2" id="archiv-pagination-controls"></div>
                        </div>
                    </div>
                    <div class="table-responsive archiv-table-wrap" tabindex="0" role="region" aria-label="Dokumentenliste Vereins-Archiv">
                        <table class="table table-hover align-middle mb-0 exclude-responsive" id="archiv-documents-table">
                            <thead class="table-light sticky-top small text-uppercase text-muted" style="font-size: 11px; z-index: 10;">
                                <tr>
                                    <th scope="col" data-col-id="year" data-col-name="Jahr / Datum" data-sort-key="year" class="tk-col-year py-2" style="width: 115px;">Jahr / Datum</th>
                                    <th scope="col" data-col-id="document" data-col-name="Dokument &amp; Volltext-Treffer" data-sort-key="title" class="tk-col-document py-2">Dokument &amp; Volltext-Treffer</th>
                                    <th scope="col" data-col-id="category" data-col-name="Bereich &amp; Unterordner" data-sort-key="category" class="tk-col-category py-2" style="width: 220px;">Bereich &amp; Unterordner</th>
                                    <th scope="col" data-col-id="visibility" data-col-name="Sichtbarkeit" data-sort-key="visibility" class="tk-col-visibility py-2" style="width: 120px;">Sichtbarkeit</th>
                                    <th scope="col" data-col-id="format" data-col-name="Format &amp; Index" data-sort-key="file_type" class="tk-col-format py-2" style="width: 130px;">Format &amp; Index</th>
                                    <th scope="col" data-col-id="actions" data-col-name="Aktion" class="tk-col-actions text-end py-2" style="width: 130px;">Aktion</th>
                                </tr>
                            </thead>
                            <tbody id="archiv-documents-tbody">
                                <tr>
                                    <td colspan="6" class="text-center py-5 text-muted">
                                        <div class="spinner-border spinner-border-sm text-primary me-2" aria-hidden="true"></div>
                                        Lade Vereins- und Vorstandsarchiv aus Supabase...
                                    </td>
                                </tr>
                            </tbody>
                        </table>
                    </div>
                </div>
            </div>

            <!-- ============================================================ -->
            <!-- TAB 2: KI-ARCHIVAR & RAG-SUCHE                               -->
            <!-- ============================================================ -->
            <div id="archiv-tab-ki" class="tab-pane-content d-none" role="tabpanel" aria-labelledby="tab-btn-ki">
                <div class="card border-0 shadow-lg p-0 overflow-hidden" style="border-radius: 20px;">
                    <!-- Chat Header -->
                    <div class="p-3 border-bottom d-flex align-items-center justify-content-between flex-wrap gap-2" style="background: linear-gradient(135deg, var(--primary), var(--primary-hover)); color: white;">
                        <div class="d-flex align-items-center">
                            <div class="position-relative me-3">
                                <div class="bg-white text-primary rounded-circle d-flex align-items-center justify-content-center" style="width: 44px; height: 44px; box-shadow: 0 4px 10px rgba(0,0,0,0.15);">
                                    <i class="fas fa-robot fa-lg text-primary" aria-hidden="true"></i>
                                </div>
                                <span class="position-absolute bottom-0 end-0 bg-success border border-white border-2 rounded-circle" aria-hidden="true" style="width: 12px; height: 12px;"></span>
                            </div>
                            <div>
                                <h6 class="mb-0 fw-bold" id="archiv-ai-header-title">Vereins-Archivar (Groq &amp; Supabase Hybrid-RAG)</h6>
                                <small class="opacity-75" id="archiv-ai-header-subtitle">Durchsucht <span id="archiv-ai-subtitle-count">alle indexierten</span> Dokumente aus GV-, Vorstands-, Gebäude- &amp; Vereinsakten</small>
                            </div>
                        </div>
                        <div class="d-flex align-items-center gap-2 flex-wrap">
                            ${canManage ? `
                            <button type="button" class="btn btn-sm btn-outline-light rounded-pill px-3 py-1 fs-8 text-white border-white-50" onclick="openArchivAiSettingsModal()">
                                <i class="fas fa-cog me-1" aria-hidden="true"></i> <span id="archiv-model-badge">qwen3.8-27b</span>
                            </button>
                            ` : `<span class="badge bg-light text-dark rounded-pill px-2.5 py-1 fs-8" id="archiv-model-badge">qwen3.8-27b</span>`}
                            <button type="button" class="btn btn-sm btn-link text-white opacity-75 hover-opacity-100 text-decoration-none" onclick="clearChat()">
                                <i class="fas fa-trash-alt me-1" aria-hidden="true"></i> Verlauf leeren
                            </button>
                        </div>
                    </div>

                    <!-- SUCHBEREICH-FILTER FÜR KI -->
                    <div class="px-4 py-2 bg-light border-bottom d-flex align-items-center flex-wrap gap-1.5">
                        <span class="small fw-bold text-muted me-1"><i class="fas fa-filter me-1 text-primary" aria-hidden="true"></i>Suchbereich:</span>
                        <button type="button" aria-pressed="true" class="btn btn-xs btn-primary rounded-pill px-2.5 py-1 archiv-ai-scope-btn" data-scope="all" onclick="setArchivAiScope('all', this)">Alle Bereiche</button>
                        <button type="button" aria-pressed="false" class="btn btn-xs btn-outline-secondary rounded-pill px-2.5 py-1 archiv-ai-scope-btn" data-scope="vorstand" onclick="setArchivAiScope('vorstand', this)">📝 Nur Vorstandsprotokolle</button>
                        <button type="button" aria-pressed="false" class="btn btn-xs btn-outline-secondary rounded-pill px-2.5 py-1 archiv-ai-scope-btn" data-scope="gv" onclick="setArchivAiScope('gv', this)">🗳️ Nur GV-Protokolle</button>
                        <button type="button" aria-pressed="false" class="btn btn-xs btn-outline-secondary rounded-pill px-2.5 py-1 archiv-ai-scope-btn" data-scope="gebaeude" onclick="setArchivAiScope('gebaeude', this)">🏠 Nur Gebäude &amp; Anlagen</button>
                        <button type="button" aria-pressed="false" class="btn btn-xs btn-outline-secondary rounded-pill px-2.5 py-1 archiv-ai-scope-btn" data-scope="versicherungen" onclick="setArchivAiScope('versicherungen', this)">🛡️ Nur Versicherungen</button>
                        <button type="button" aria-pressed="false" class="btn btn-xs btn-outline-secondary rounded-pill px-2.5 py-1 archiv-ai-scope-btn" data-scope="chronik" onclick="setArchivAiScope('chronik', this)">📖 Nur Chronik &amp; Presse</button>
                    </div>

                    <!-- Chat Messages Area -->
                    <div id="chat-messages-container" class="p-4 overflow-y-auto">
                        <div class="chat-message bot-msg d-flex mb-3">
                            <div class="avatar-small me-2 bg-primary text-white rounded-circle d-flex align-items-center justify-content-center" style="width: 32px; height: 32px; flex-shrink: 0;">
                                <i class="fas fa-robot fa-xs" aria-hidden="true"></i>
                            </div>
                            <div class="msg-bubble p-3 rounded-4 shadow-xs" style="background: white; border: 1px solid var(--border); max-width: 85%; border-top-left-radius: 4px;">
                                <p class="mb-1 small fw-medium">Grüezi! Ich bin dein KI-Archivar für die Sportschützen Muhen. Ich durchsuche in Echtzeit <strong id="archiv-ai-welcome-count">alle Dokumente und Textabschnitte</strong> in Supabase (GV-Protokolle seit 1919, Vorstandsprotokolle seit 1973, Gebäudedossiers, Pachtverträge, Versicherungen und Reglemente).</p>
                                <p class="mb-0 small text-muted">Klicke unten auf eine Beispielfrage oder stelle deine eigene Frage:</p>
                            </div>
                        </div>
                    </div>

                    <!-- Schnellwahltasten / Echte Beispiele aus dem Archiv -->
                    <div class="px-4 py-2 border-top bg-light d-flex flex-wrap gap-1.5 align-items-center">
                        <span class="small text-muted fw-bold me-1"><i class="fas fa-lightbulb text-warning-emphasis me-1" aria-hidden="true"></i>Beispiele:</span>
                        <button type="button" class="btn btn-xs btn-outline-secondary rounded-pill py-1 px-2.5 fs-8" onclick="askPreset('Wer war bei der Gründung am 4. Dezember 1919 dabei?')">Gründung 1919</button>
                        <button type="button" class="btn btn-xs btn-outline-secondary rounded-pill py-1 px-2.5 fs-8" onclick="askPreset('Was wurde 2012 bezüglich des Wasserschadens in der Schützenstube protokolliert?')">Wasserschaden 2012</button>
                        <button type="button" class="btn btn-xs btn-outline-secondary rounded-pill py-1 px-2.5 fs-8" onclick="askPreset('Was wurde 2016 zum Einbau der elektronischen Scheiben beschlossen?')">Elektronische Scheiben 2016</button>
                        <button type="button" class="btn btn-xs btn-outline-secondary rounded-pill py-1 px-2.5 fs-8" onclick="askPreset('Welche Versicherungspolicen und Gebäudeschatzungen liegen im Archiv vor?')">Versicherungen &amp; Schatzung</button>
                        <button type="button" class="btn btn-xs btn-outline-secondary rounded-pill py-1 px-2.5 fs-8" onclick="askPreset('Was ist über den Neubau oder Pachtvertrag Schützenhaus Rüteli dokumentiert?')">Schützenhaus Rüteli &amp; Pachtvertrag</button>
                    </div>

                    <!-- Chat Input Area -->
                    <div class="p-3 border-top bg-white">
                        <div class="input-group">
                            <input type="text" id="archiv-chat-input" class="form-control border-end-0 py-2.5 px-3 rounded-start-pill" aria-label="Frage an das Vereins- und Vorstandsarchiv" enterkeyhint="send" placeholder="Stelle eine Frage an das Vereins- und Vorstandsarchiv..." style="border: 1px solid var(--border);" onkeydown="handleChatKey(event)">
                            <button type="button" class="btn btn-primary px-4 rounded-end-pill d-flex align-items-center fw-bold" onclick="sendUserMessage()" id="archiv-send-btn">
                                <span>Fragen</span> <i class="fas fa-paper-plane ms-2" aria-hidden="true"></i>
                            </button>
                        </div>
                    </div>
                </div>
            </div>

            <!-- ============================================================ -->
            <!-- TAB 3: TRANSKRIPTIONS-WERKSTATT & INDEX-STATUS               -->
            <!-- ============================================================ -->
            <div id="archiv-tab-werkstatt" class="tab-pane-content d-none" role="tabpanel" aria-labelledby="tab-btn-werkstatt">
                <div class="row g-4">
                    <div class="col-lg-5">
                        <div class="card border-0 shadow-xs p-4 h-100" style="border-radius: 16px;">
                            <h5 class="fw-bold text-primary mb-2">
                                <i class="fas fa-chart-pie me-2" aria-hidden="true"></i>Volltext-Abdeckung nach Bereich
                            </h5>
                            <p class="small text-muted mb-3">
                                Digitale PDFs, Word- (<code>.doc</code>/<code>.docx</code>), Excel- (<code>.xls</code>/<code>.xlsx</code>) und Mail-Dateien (<code>.msg</code>) sind bereits automatisch indexiert. Reine Bild-Scans (z. B. alte Handschriften 1920–1960) können rechts bei Bedarf transkribiert werden.
                            </p>
                            <div id="archiv-coverage-bars" class="d-flex flex-column gap-2.5"></div>
                        </div>
                    </div>
                    <div class="col-lg-7">
                        <div class="card border-0 shadow-xs p-4 h-100" style="border-radius: 16px;">
                            <div class="d-flex justify-content-between align-items-center flex-wrap gap-2 mb-3">
                                <div>
                                    <h5 class="fw-bold text-primary mb-0">
                                        <i class="fas fa-file-signature me-2 text-warning-emphasis" aria-hidden="true"></i>Bild-Scans ohne Volltext (<span id="werkstatt-pending-count">0</span>)
                                    </h5>
                                    <small class="text-muted">Klicke auf «Öffnen &amp; Transkribieren», um einen Scan im Split-View anzusehen und Text zu hinterlegen.</small>
                                </div>
                            </div>

                            <!-- Batch-Transkription (nur archiv.manage) -->
                            <div id="archiv-batch-ocr-card" class="border rounded-3 p-3 mb-3 bg-warning bg-opacity-10 d-none" style="border-color: rgba(245, 158, 11, 0.35) !important;">
                                <div class="d-flex justify-content-between align-items-start flex-wrap gap-2 mb-2">
                                    <div>
                                        <div class="fw-bold small text-dark">
                                            <i class="fas fa-wand-magic-sparkles text-warning-emphasis me-1.5" aria-hidden="true"></i>Batch-Transkription (KI Vision-OCR)
                                        </div>
                                        <div class="text-muted" style="font-size: 0.76rem;">
                                            Jedes Dokument wird sofort nach der Erkennung in Supabase gespeichert. Du kannst jederzeit stoppen und später nahtlos fortsetzen.
                                        </div>
                                    </div>
                                </div>
                                <div class="row g-2 align-items-center">
                                    <div class="col-md-7">
                                        <select id="archiv-batch-scope" class="form-select form-select-sm" aria-label="Zielbereich für Batch-Transkription">
                                            <option value="gv_1919_1949" selected>GV-Protokolle 1919–1949</option>
                                            <option value="gv_all">Alle offenen GV-Protokolle (1919–heute)</option>
                                            <option value="members_all">Alle offenen Mitglieder-Scans (PDF &amp; Bild)</option>
                                            <option value="all">Alle offenen Scans inkl. Vorstand (PDF &amp; Bild)</option>
                                        </select>
                                    </div>
                                    <div class="col-md-5 d-flex gap-2 justify-content-md-end flex-wrap">
                                        <button type="button" id="archiv-batch-start-btn" class="btn btn-sm btn-warning text-dark fw-bold rounded-pill px-3" onclick="startArchivBatchOcr()">
                                            <i class="fas fa-play me-1" aria-hidden="true"></i> Batch starten
                                        </button>
                                        <button type="button" id="archiv-batch-stop-btn" class="btn btn-sm btn-outline-danger fw-semibold rounded-pill px-3 d-none" onclick="stopArchivBatchOcr()">
                                            <i class="fas fa-stop me-1" aria-hidden="true"></i> Stoppen
                                        </button>
                                    </div>
                                </div>
                                <div class="form-check mt-2">
                                    <input class="form-check-input" type="checkbox" id="archiv-batch-embed">
                                    <label class="form-check-label text-muted" for="archiv-batch-embed" style="font-size: 0.76rem;">
                                        KI-Vektor-Embeddings direkt miterstellen (+1 Anfrage pro Dokument; für sofortiges «📖 Lesen» &amp; Volltextsuche nicht nötig)
                                    </label>
                                </div>
                                <div id="archiv-batch-progress-wrap" class="mt-3 pt-2 border-top d-none">
                                    <div class="d-flex justify-content-between align-items-center small mb-1 gap-2">
                                        <span id="archiv-batch-status-text" class="fw-semibold text-dark text-truncate" role="status" aria-live="polite">Bereit…</span>
                                        <span id="archiv-batch-counter" class="badge bg-primary rounded-pill flex-shrink-0">0 / 0</span>
                                    </div>
                                    <div class="progress mb-2" style="height: 8px; border-radius: 4px;">
                                        <div id="archiv-batch-progress-bar" class="progress-bar progress-bar-striped progress-bar-animated bg-warning" role="progressbar" aria-label="Fortschritt Batch-Transkription" aria-valuenow="0" aria-valuemin="0" aria-valuemax="100" style="width: 0%;"></div>
                                    </div>
                                    <div id="archiv-batch-stats" class="d-flex flex-wrap gap-2 mb-2" style="font-size: 0.74rem;"></div>
                                    <div id="archiv-batch-log" class="bg-white border rounded-2 p-2 font-monospace" style="max-height: 140px; overflow-y: auto; font-size: 0.74rem; line-height: 1.4;"></div>
                                </div>
                            </div>

                            <div id="archiv-pending-list" class="overflow-y-auto pe-1"></div>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    `;

    _archivBindTabsKeyboard();
    initArchivDocumentsTable();
}

function updateArchivSortHeaderIndicator(sortKey, sortDir) {
    const table = document.getElementById('archiv-documents-table');
    if (!table) return;
    const headers = table.querySelectorAll('thead th[data-sort-key]');
    headers.forEach(h => {
        h.classList.remove('tk-sort-asc', 'tk-sort-desc');
        h.setAttribute('aria-sort', 'none');
        const ic = h.querySelector('.tk-sort-icon');
        if (ic) ic.innerHTML = '↕';
    });
    if (sortKey) {
        const activeTh = table.querySelector(`thead th[data-sort-key="${sortKey}"]`);
        if (activeTh) {
            activeTh.classList.add(sortDir === 'asc' ? 'tk-sort-asc' : 'tk-sort-desc');
            activeTh.setAttribute('aria-sort', sortDir === 'asc' ? 'ascending' : 'descending');
            const activeIcon = activeTh.querySelector('.tk-sort-icon');
            if (activeIcon) activeIcon.innerHTML = sortDir === 'asc' ? '▲' : '▼';
        }
    }
}

function initArchivDocumentsTable() {
    if (!window.TableKit || typeof window.TableKit.initTable !== 'function') return;
    window._archivTableController = window.TableKit.initTable('#archiv-documents-table', {
        id: 'archiv_documents',
        storageKeyWidths: 'tk_archiv_docs_widths',
        storageKeyOrder: 'tk_archiv_docs_order',
        storageKeyCols: 'tk_archiv_docs_cols',
        resizable: {
            minWidth: 55,
            columns: {
                year: { minWidth: 85, defaultWidth: 115 },
                category: { minWidth: 130, defaultWidth: 220 },
                visibility: { minWidth: 95, defaultWidth: 120 },
                format: { minWidth: 100, defaultWidth: 130 },
                actions: { resizable: false, minWidth: 120, defaultWidth: 130 }
            }
        },
        reorderable: {
            lockedColumns: ['actions']
        },
        columnToggle: '#archiv-column-toggle',
        sortable: {
            initialKey: archivState.sortKey,
            initialDir: archivState.sortDir,
            onSort: (key, dir) => {
                archivState.sortKey = key;
                archivState.sortDir = dir;
                archivState.userSorted = true;
                archivState.page = 1;
                renderArchivExplorer();
            }
        },
        onReset: () => {
            archivState.sortKey = 'year';
            archivState.sortDir = 'desc';
            archivState.userSorted = false;
            archivState.page = 1;
            updateArchivSortHeaderIndicator('year', 'desc');
            renderArchivExplorer();
        }
    });
    updateArchivSortHeaderIndicator(archivState.sortKey, archivState.sortDir);
    _archivBindSortableHeaders();
}

// ============================================================================
// 2. DATEN LADEN AUS SUPABASE (public.documents – Lazy-Loading ohne content_text)
// ============================================================================
function hasArchivFulltext(doc) {
    return Boolean(
        doc?.transcription_status === 'completed' ||
        (doc?.content_length || 0) > 20 ||
        (doc?.content_text && doc.content_text.length > 20)
    );
}

async function loadAllArchivDocuments() {
    archivState.loading = true;
    try {
        const headers = await getArchivAuthHeaders();
        // Lazy-Loading: Lade Metadaten + content_length ohne den vollen content_text (spart 85-95% Payload)
        // Batch-Pagination à 1'000 Zeilen, um das PostgREST max_rows-Limit (1'000) sauber zu umgehen
        const batchSize = 1000;
        let offset = 0;
        const allDocs = [];
        while (offset < 20000) {
            const res = await fetch(
                `${ARCHIV_SUPABASE_REST}/documents?select=id,title,description,category,subcategory,visibility,file_url,storage_path,original_filename,file_size_kb,file_type,year,document_date,transcription_status,ocr_method,page_count,content_length,content_sha256&order=year.desc.nullslast,document_date.desc.nullslast,title.asc,id.asc&limit=${batchSize}&offset=${offset}`,
                { headers }
            );
            if (!res.ok) {
                throw new Error(`Supabase HTTP ${res.status}`);
            }
            const batch = await res.json();
            if (!Array.isArray(batch) || batch.length === 0) break;
            allDocs.push(...batch);
            if (batch.length < batchSize) break;
            offset += batchSize;
        }
        archivState.documents = allDocs;
        archivState.loaded = true;
        archivState.serverSearchMap = null;
        archivState.serverSearchQuery = '';
    } catch (err) {
        console.error('❌ Fehler beim Laden des Archivs aus Supabase:', err);
        const tbody = document.getElementById('archiv-documents-tbody');
        if (tbody) {
            tbody.innerHTML = `
                <tr>
                    <td colspan="6" class="text-center py-4 text-danger">
                        <i class="fas fa-exclamation-triangle me-2"></i>Fehler beim Laden aus Supabase: ${escapeHtml(err.message)}
                    </td>
                </tr>
            `;
        }
    } finally {
        archivState.loading = false;
    }

    updateArchivKpisAndBadges();
    renderCategoryPills();
    populateSubcategoryDropdown();
    renderArchivExplorer();
    renderArchivWerkstatt();
}

async function refreshArchivDocuments(btn) {
    await UIButtonKit.withLoading(btn, async () => {
        await loadAllArchivDocuments();
        if (typeof showSuccess === 'function') {
            showSuccess(`Archiv aktualisiert (${archivState.documents.length} Dokumente).`);
        }
    });
}

function updateArchivKpisAndBadges() {
    const docs = archivState.documents || [];
    const total = docs.length;
    const vorstandDocs = docs.filter(d => d.visibility === 'vorstand').length;
    const memberDocs = docs.filter(d => d.visibility !== 'vorstand').length;
    const fulltextDocs = docs.filter(hasArchivFulltext).length;
    const pendingDocs = total - fulltextDocs;
    const pct = total > 0 ? Math.round((fulltextDocs / total) * 100) : 0;

    const years = docs.map(d => d.year).filter(y => y && y >= 1900 && y <= 2100);
    const minYear = years.length ? Math.min(...years) : 1919;
    const maxYear = years.length ? Math.max(...years) : 2026;

    const setEl = (id, txt) => {
        const el = document.getElementById(id);
        if (el) el.textContent = txt;
    };

    setEl('archiv-kpi-total', total.toLocaleString('de-CH'));
    setEl('archiv-kpi-years', `Zeitraum ${minYear}–${maxYear}`);
    setEl('archiv-kpi-vorstand', vorstandDocs.toLocaleString('de-CH'));
    setEl('archiv-kpi-members', memberDocs.toLocaleString('de-CH'));
    setEl('archiv-kpi-fulltext', `${fulltextDocs.toLocaleString('de-CH')} (${pct}%)`);
    setEl('archiv-kpi-fulltext-sub', `${fulltextDocs} mit Volltext • ${pendingDocs} Bild-Scans`);
    setEl('tab-badge-explorer', total.toLocaleString('de-CH'));
    setEl('tab-badge-pending', pendingDocs.toLocaleString('de-CH'));
    setEl('werkstatt-pending-count', pendingDocs.toLocaleString('de-CH'));
    setEl('archiv-ai-subtitle-count', `${total.toLocaleString('de-CH')} (${fulltextDocs.toLocaleString('de-CH')} mit Volltext)`);
    setEl('archiv-ai-welcome-count', `alle ${total.toLocaleString('de-CH')} Dokumente (${fulltextDocs.toLocaleString('de-CH')} mit Volltext)`);
}

// ============================================================================
// 3. KATEGORIE-PILLS, FILTER & EXPLORER-RENDERING
// ============================================================================
function renderCategoryPills() {
    const vorstandContainer = document.getElementById('archiv-cat-pills-vorstand');
    const membersContainer = document.getElementById('archiv-cat-pills-members');
    if (!vorstandContainer || !membersContainer) return;

    const counts = {};
    archivState.documents.forEach(d => {
        counts[d.category] = (counts[d.category] || 0) + 1;
    });

    const buildPill = (catKey) => {
        const cfg = ARCHIV_CATEGORIES[catKey];
        if (!cfg) return '';
        const cnt = catKey === 'all' ? archivState.documents.length : (counts[catKey] || 0);
        const isActive = archivState.activeCategory === catKey;
        const activeCls = isActive
            ? `btn-${cfg.color} text-white fw-bold shadow-xs`
            : `btn-outline-${cfg.color} bg-white text-dark fw-semibold`;
        return `
            <button type="button" aria-pressed="${isActive ? 'true' : 'false'}" class="btn btn-xs rounded-pill px-2.5 py-1.5 d-inline-flex align-items-center gap-1.5 ${activeCls}"
                    onclick="selectArchivCategory('${catKey}')">
                <i class="fas ${cfg.icon} ${isActive ? 'text-white' : `text-${cfg.color}`}" aria-hidden="true"></i>
                <span>${escapeHtml(cfg.label)}</span>
                <span class="badge rounded-pill ${isActive ? 'bg-white text-dark' : 'bg-light text-muted border'}" style="font-size: 0.68rem;">${cnt}</span>
            </button>
        `;
    };

    vorstandContainer.innerHTML = ['vorstand', 'gebaeude', 'versicherungen', 'anlaesse', 'schiessbetrieb'].map(buildPill).join('');
    membersContainer.innerHTML = ['gv', 'berichte', 'einladungen', 'chronik', 'statuten'].map(buildPill).join('');
}

function populateSubcategoryDropdown() {
    const sel = document.getElementById('archiv-filter-subcat');
    if (!sel) return;

    const relevantDocs = archivState.activeCategory === 'all'
        ? archivState.documents
        : archivState.documents.filter(d => d.category === archivState.activeCategory);

    const subCounts = {};
    relevantDocs.forEach(d => {
        if (d.subcategory) {
            subCounts[d.subcategory] = (subCounts[d.subcategory] || 0) + 1;
        }
    });

    const subKeys = Object.keys(subCounts).sort((a, b) => (ARCHIV_SUBCATEGORIES[a] || a).localeCompare(ARCHIV_SUBCATEGORIES[b] || b));
    let html = `<option value="all">📁 Alle Unterordner (${relevantDocs.length})</option>`;
    subKeys.forEach(sk => {
        const label = ARCHIV_SUBCATEGORIES[sk] || sk;
        const selected = archivState.activeSubcategory === sk ? 'selected' : '';
        html += `<option value="${escapeHtml(sk)}" ${selected}>${escapeHtml(label)} (${subCounts[sk]})</option>`;
    });
    sel.innerHTML = html;
}

function selectArchivCategory(catKey) {
    archivState.activeCategory = catKey;
    archivState.activeSubcategory = 'all';
    archivState.page = 1;
    renderCategoryPills();
    populateSubcategoryDropdown();
    renderArchivExplorer();
    triggerArchivSearchIfNeeded();
}

function handleArchivSubcatChange(val) {
    archivState.activeSubcategory = val || 'all';
    archivState.page = 1;
    renderArchivExplorer();
    triggerArchivSearchIfNeeded();
}

function handleArchivDecadeChange(val) {
    archivState.activeDecade = val || 'all';
    archivState.page = 1;
    renderArchivExplorer();
    triggerArchivSearchIfNeeded();
}

function handleArchivStatusChange(val) {
    archivState.activeStatusFilter = val || 'all';
    archivState.page = 1;
    renderArchivExplorer();
    triggerArchivSearchIfNeeded();
}

function triggerArchivSearchIfNeeded() {
    if (archivState.searchTimer) {
        clearTimeout(archivState.searchTimer);
        archivState.searchTimer = null;
    }
    const q = archivState.searchQuery;
    if (!q || q.length < 2) {
        archivState.serverSearchMap = null;
        archivState.serverSearchQuery = '';
        return;
    }
    archivState.searchTimer = setTimeout(() => {
        runArchivServerSearch(q);
    }, 250);
}

async function runArchivServerSearch(query) {
    const cleanQ = (query || '').trim();
    if (cleanQ.length < 2) return;
    const seq = ++archivState.searchSeq;
    try {
        const headers = await getArchivAuthHeaders();
        const decadeNum = archivState.activeDecade !== 'all' ? parseInt(archivState.activeDecade, 10) : null;
        const res = await fetch(`${ARCHIV_SUPABASE_REST}/rpc/search_archive_documents`, {
            method: 'POST',
            headers,
            body: JSON.stringify({
                p_query: cleanQ,
                p_category: archivState.activeCategory !== 'all' ? archivState.activeCategory : null,
                p_subcategory: archivState.activeSubcategory !== 'all' ? archivState.activeSubcategory : null,
                p_decade: !isNaN(decadeNum) ? decadeNum : null,
                p_status: archivState.activeStatusFilter !== 'all' ? archivState.activeStatusFilter : null,
                p_include_vorstand: true,
                p_limit: 250
            })
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const rows = await res.json();
        if (seq !== archivState.searchSeq || archivState.searchQuery !== cleanQ) return;
        const map = new Map();
        if (Array.isArray(rows)) {
            rows.forEach(r => {
                if (r && r.id) {
                    map.set(r.id, { rank: Number(r.rank) || 0, snippet: r.snippet || '' });
                }
            });
        }
        archivState.serverSearchMap = map;
        archivState.serverSearchQuery = cleanQ;
        renderArchivExplorer();
    } catch (err) {
        console.warn('⚠️ Server-Volltextsuche fehlgeschlagen, nutze Metadaten-Suche:', err);
    }
}

function handleArchivSearchInput(val) {
    archivState.searchQuery = (val || '').trim();
    archivState.page = 1;
    archivState.userSorted = false;
    const clearBtn = document.getElementById('archiv-search-clear-btn');
    if (clearBtn) {
        clearBtn.classList.toggle('d-none', !archivState.searchQuery);
    }
    if (archivState.searchQuery !== archivState.serverSearchQuery) {
        archivState.serverSearchMap = null;
    }
    renderArchivExplorer();
    triggerArchivSearchIfNeeded();
}

function clearArchivExplorerSearch() {
    const input = document.getElementById('archiv-explorer-search');
    if (input) input.value = '';
    handleArchivSearchInput('');
}

function getFilteredArchivDocuments() {
    const q = archivState.searchQuery.toLowerCase();
    const terms = q ? q.split(/\s+/).filter(Boolean) : [];
    const srvMap = (archivState.searchQuery && archivState.serverSearchQuery === archivState.searchQuery)
        ? archivState.serverSearchMap
        : null;

    const list = archivState.documents.filter(doc => {
        if (archivState.activeCategory !== 'all' && doc.category !== archivState.activeCategory) {
            return false;
        }
        if (archivState.activeSubcategory !== 'all' && doc.subcategory !== archivState.activeSubcategory) {
            return false;
        }
        if (archivState.activeStatusFilter === 'completed') {
            if (!hasArchivFulltext(doc)) return false;
        } else if (archivState.activeStatusFilter === 'pending') {
            if (hasArchivFulltext(doc)) return false;
        }

        if (archivState.activeDecade !== 'all') {
            const dec = parseInt(archivState.activeDecade, 10);
            const yr = doc.year || 0;
            if (dec === 2020 && yr < 2020) return false;
            if (dec === 2010 && (yr < 2010 || yr > 2019)) return false;
            if (dec === 2000 && (yr < 2000 || yr > 2009)) return false;
            if (dec === 1990 && (yr < 1990 || yr > 1999)) return false;
            if (dec === 1980 && (yr < 1980 || yr > 1989)) return false;
            if (dec === 1950 && (yr < 1950 || yr > 1979)) return false;
            if (dec === 1919 && (yr < 1919 || yr > 1949)) return false;
        }

        if (terms.length > 0) {
            if (srvMap && srvMap.has(doc.id)) return true;
            const metaHaystack = `${doc.title || ''} ${doc.description || ''} ${doc.original_filename || ''} ${doc.year || ''} ${doc.document_date || ''} ${doc._contentLoaded && doc.content_text ? doc.content_text : ''}`.toLowerCase();
            for (const t of terms) {
                if (!metaHaystack.includes(t)) return false;
            }
        }
        return true;
    });

    if (srvMap && srvMap.size > 0 && !archivState.userSorted) {
        list.sort((a, b) => {
            const ra = srvMap.get(a.id)?.rank || 0;
            const rb = srvMap.get(b.id)?.rank || 0;
            return rb - ra;
        });
        return list;
    }

    const mult = archivState.sortDir === 'asc' ? 1 : -1;
    const sortKey = archivState.sortKey || 'year';

    list.sort((a, b) => {
        if (sortKey === 'year') {
            const ya = Number(a.year) || 0;
            const yb = Number(b.year) || 0;
            if (ya !== yb) return (ya - yb) * mult;
            const da = String(a.document_date || '');
            const db = String(b.document_date || '');
            if (da !== db) return da.localeCompare(db) * mult;
            return String(a.title || '').localeCompare(String(b.title || ''), 'de-CH', { sensitivity: 'base' });
        }
        if (sortKey === 'title') {
            return String(a.title || '').localeCompare(String(b.title || ''), 'de-CH', { sensitivity: 'base' }) * mult;
        }
        if (sortKey === 'category') {
            const ca = `${ARCHIV_CATEGORIES[a.category]?.label || a.category || ''} ${ARCHIV_SUBCATEGORIES[a.subcategory] || a.subcategory || ''}`;
            const cb = `${ARCHIV_CATEGORIES[b.category]?.label || b.category || ''} ${ARCHIV_SUBCATEGORIES[b.subcategory] || b.subcategory || ''}`;
            return ca.localeCompare(cb, 'de-CH', { sensitivity: 'base' }) * mult;
        }
        if (sortKey === 'visibility') {
            return String(a.visibility || '').localeCompare(String(b.visibility || ''), 'de-CH', { sensitivity: 'base' }) * mult;
        }
        if (sortKey === 'file_type') {
            const fa = String(a.file_type || '').localeCompare(String(b.file_type || ''), 'de-CH', { sensitivity: 'base' });
            if (fa !== 0) return fa * mult;
            const ha = hasArchivFulltext(a) ? 1 : 0;
            const hb = hasArchivFulltext(b) ? 1 : 0;
            if (ha !== hb) return (ha - hb) * mult;
            return ((Number(a.file_size_kb) || 0) - (Number(b.file_size_kb) || 0)) * mult;
        }
        return 0;
    });
    return list;
}

function buildSearchSnippet(docOrText, query) {
    if (!query) return '';
    const doc = (docOrText && typeof docOrText === 'object') ? docOrText : null;
    const srvHit = doc && archivState.serverSearchQuery === archivState.searchQuery && archivState.serverSearchMap
        ? archivState.serverSearchMap.get(doc.id)
        : null;

    if (srvHit && srvHit.snippet) {
        let safeServer = escapeHtml(srvHit.snippet)
            .replace(/\[\[H\]\]([\s\S]*?)\[\[\/H\]\]/g, '<mark class="px-1 rounded bg-warning-subtle text-dark fw-bold">$1</mark>');
        return `
            <div class="mt-1.5 p-1.5 rounded-2 bg-primary bg-opacity-10 border-start border-primary border-3 small text-dark" style="font-size: 0.76rem; line-height: 1.35;">
                <i class="fas fa-highlighter text-primary me-1"></i><em>«...${safeServer}...»</em>
            </div>
        `;
    }

    const contentText = doc ? doc.content_text : docOrText;
    if (!contentText) return '';
    const terms = query.toLowerCase().split(/\s+/).filter(t => t.length >= 2);
    if (terms.length === 0) return '';

    const lower = contentText.toLowerCase();
    let matchIdx = -1;
    let matchedTerm = '';
    for (const t of terms) {
        const idx = lower.indexOf(t);
        if (idx !== -1) {
            matchIdx = idx;
            matchedTerm = t;
            break;
        }
    }
    if (matchIdx === -1) return '';

    const start = Math.max(0, matchIdx - 55);
    const end = Math.min(contentText.length, matchIdx + matchedTerm.length + 95);
    let rawSnippet = contentText.substring(start, end).replace(/[\r\n\t]+/g, ' ').trim();
    let safeSnippet = escapeHtml(rawSnippet);

    // Suchbegriffe im Snippet optisch hervorheben
    terms.forEach(t => {
        const re = new RegExp(`(${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'gi');
        safeSnippet = safeSnippet.replace(re, '<mark class="px-1 rounded bg-warning-subtle text-dark fw-bold">$1</mark>');
    });

    return `
        <div class="mt-1.5 p-1.5 rounded-2 bg-primary bg-opacity-10 border-start border-primary border-3 small text-dark" style="font-size: 0.76rem; line-height: 1.35;">
            <i class="fas fa-highlighter text-primary me-1"></i><em>«...${safeSnippet}...»</em>
        </div>
    `;
}

function getFileTypeBadge(ft) {
    const ext = (ft || 'pdf').toLowerCase();
    const map = {
        pdf: { icon: 'fa-file-pdf', cls: 'bg-danger-subtle text-danger border-danger-subtle', label: 'PDF' },
        doc: { icon: 'fa-file-word', cls: 'bg-primary-subtle text-primary border-primary-subtle', label: 'DOC' },
        docx: { icon: 'fa-file-word', cls: 'bg-primary-subtle text-primary border-primary-subtle', label: 'DOCX' },
        dot: { icon: 'fa-file-word', cls: 'bg-primary-subtle text-primary border-primary-subtle', label: 'DOT' },
        dotx: { icon: 'fa-file-word', cls: 'bg-primary-subtle text-primary border-primary-subtle', label: 'DOTX' },
        xls: { icon: 'fa-file-excel', cls: 'bg-success-subtle text-success border-success-subtle', label: 'XLS' },
        xlsx: { icon: 'fa-file-excel', cls: 'bg-success-subtle text-success border-success-subtle', label: 'XLSX' },
        xlsm: { icon: 'fa-file-excel', cls: 'bg-success-subtle text-success border-success-subtle', label: 'XLSM' },
        csv: { icon: 'fa-file-csv', cls: 'bg-success-subtle text-success border-success-subtle', label: 'CSV' },
        pptx: { icon: 'fa-file-powerpoint', cls: 'bg-warning-subtle text-warning-emphasis border-warning-subtle', label: 'PPTX' },
        msg: { icon: 'fa-envelope', cls: 'bg-info-subtle text-info-emphasis border-info-subtle', label: 'MAIL' },
        jpg: { icon: 'fa-file-image', cls: 'bg-secondary-subtle text-secondary border-secondary-subtle', label: 'SCAN' },
        jpeg: { icon: 'fa-file-image', cls: 'bg-secondary-subtle text-secondary border-secondary-subtle', label: 'SCAN' },
        png: { icon: 'fa-file-image', cls: 'bg-secondary-subtle text-secondary border-secondary-subtle', label: 'PNG' }
    };
    const info = map[ext] || { icon: 'fa-file-lines', cls: 'bg-secondary-subtle text-secondary border-secondary-subtle', label: ext.toUpperCase() };
    return `<span class="badge border ${info.cls} fw-semibold" style="font-size: 0.68rem;"><i class="fas ${info.icon} me-1"></i>${info.label}</span>`;
}

function renderArchivExplorer() {
    const tbody = document.getElementById('archiv-documents-tbody');
    const summaryEl = document.getElementById('archiv-results-summary');
    const pagEl = document.getElementById('archiv-pagination-controls');
    if (!tbody) return;

    const filtered = getFilteredArchivDocuments();
    const total = filtered.length;
    const totalPages = Math.max(1, Math.ceil(total / archivState.pageSize));
    if (archivState.page > totalPages) archivState.page = totalPages;

    const startIdx = (archivState.page - 1) * archivState.pageSize;
    const pageItems = filtered.slice(startIdx, startIdx + archivState.pageSize);
    const canManage = canManageArchiv();

    const catLabel = ARCHIV_CATEGORIES[archivState.activeCategory]?.label || 'Alle Dokumente';
    if (summaryEl) {
        summaryEl.innerHTML = `
            Zeige <strong>${pageItems.length ? startIdx + 1 : 0}–${startIdx + pageItems.length}</strong> von <strong>${total}</strong> Dokumenten
            in <span class="text-primary fw-bold">${escapeHtml(catLabel)}</span>
            ${archivState.searchQuery ? ` • Suchfilter: <span class="badge bg-warning-subtle text-dark border">«${escapeHtml(archivState.searchQuery)}»</span>` : ''}
        `;
    }

    if (pagEl) {
        if (totalPages <= 1) {
            pagEl.innerHTML = '';
        } else {
            pagEl.innerHTML = `
                <button type="button" class="btn btn-xs btn-outline-secondary archiv-icon-btn" aria-label="Vorherige Seite" ${archivState.page <= 1 ? 'disabled' : ''} onclick="changeArchivPage(${archivState.page - 1})">
                    <i class="fas fa-chevron-left" aria-hidden="true"></i>
                </button>
                <span class="small fw-semibold text-muted px-1">Seite ${archivState.page} / ${totalPages}</span>
                <button type="button" class="btn btn-xs btn-outline-secondary archiv-icon-btn" aria-label="Nächste Seite" ${archivState.page >= totalPages ? 'disabled' : ''} onclick="changeArchivPage(${archivState.page + 1})">
                    <i class="fas fa-chevron-right" aria-hidden="true"></i>
                </button>
            `;
        }
    }

    if (pageItems.length === 0) {
        tbody.innerHTML = `
            <tr>
                <td colspan="6" class="text-center py-5 text-muted">
                    <i class="fas fa-search fa-2x mb-2 opacity-50 d-block"></i>
                    <strong>Keine Dokumente für diese Filterkombination gefunden.</strong>
                    <div class="mt-2">
                        <button class="btn btn-xs btn-outline-primary rounded-pill px-3" onclick="resetArchivFilters()">Alle Filter zurücksetzen</button>
                    </div>
                </td>
            </tr>
        `;
        return;
    }

    try {
        tbody.innerHTML = pageItems.map(doc => {
            const catCfg = ARCHIV_CATEGORIES[doc.category] || { label: doc.category, icon: 'fa-folder', color: 'secondary' };
            const subLabel = ARCHIV_SUBCATEGORIES[doc.subcategory] || doc.subcategory || '';
            const hasFulltext = hasArchivFulltext(doc);
            const dateStr = doc.document_date ? String(doc.document_date) : '';
            const dateFormatted = dateStr && !dateStr.endsWith('-01-01')
                ? (window.UIFormatKit?.formatDate ? window.UIFormatKit.formatDate(dateStr) : (window.UIFormatKit?.date ? window.UIFormatKit.date(dateStr) : dateStr))
                : '';
            const sizeLabel = doc.file_size_kb ? `${Number(doc.file_size_kb).toLocaleString('de-CH')} KB` : '';
            const snippetHtml = archivState.searchQuery ? buildSearchSnippet(doc, archivState.searchQuery) : '';
            const cacheBustedUrl = doc.file_url ? `${doc.file_url}${doc.file_url.includes('?') ? '&' : '?'}t=${Date.now()}` : '#';

            const visBadge = doc.visibility === 'vorstand'
                ? `<span class="badge bg-danger-subtle text-danger border border-danger-subtle rounded-pill" style="font-size: 0.7rem;"><i class="fas fa-lock me-1"></i>Vorstand</span>`
                : doc.visibility === 'public'
                    ? `<span class="badge bg-success-subtle text-success border border-success-subtle rounded-pill" style="font-size: 0.7rem;"><i class="fas fa-globe me-1"></i>Öffentlich</span>`
                    : `<span class="badge bg-primary-subtle text-primary border border-primary-subtle rounded-pill" style="font-size: 0.7rem;"><i class="fas fa-users me-1"></i>Mitglieder</span>`;

            const indexBadge = hasFulltext
                ? `<span class="badge bg-success-subtle text-success border border-success-subtle" style="font-size: 0.65rem;" title="Volltext indexiert und durchsuchbar"><i class="fas fa-check me-1" aria-hidden="true"></i>Volltext</span>`
                : `<span class="badge bg-warning-subtle text-warning-emphasis border border-warning-subtle" style="font-size: 0.65rem;" title="Bild-Scan ohne extrahierten Text"><i class="fas fa-eye me-1" aria-hidden="true"></i>Scan</span>`;

            const safeDocTitle = escapeHtml(doc.title || 'Dokument');

            return `
                <tr style="cursor: pointer;" onclick="openArchivDocModal('${doc.id}')">
                    <td data-col-id="year" class="tk-col-year">
                        <div class="fw-bold text-primary">${doc.year || '–'}</div>
                        ${dateFormatted ? `<div class="small text-muted" style="font-size: 0.72rem;">${escapeHtml(dateFormatted)}</div>` : ''}
                    </td>
                    <td data-col-id="document" class="tk-col-document">
                        <button type="button" class="archiv-doc-open-btn text-dark" onclick="event.stopPropagation(); openArchivDocModal('${doc.id}')">${safeDocTitle}</button>
                        ${doc.description && doc.description !== doc.title ? `<div class="small text-muted text-truncate" style="font-size: 0.76rem;">${escapeHtml(doc.description)}</div>` : ''}
                        ${snippetHtml}
                    </td>
                    <td data-col-id="category" class="tk-col-category">
                        <span class="badge bg-${catCfg.color}-subtle text-${catCfg.color} border border-${catCfg.color}-subtle mb-1" style="font-size: 0.7rem;">
                            <i class="fas ${catCfg.icon} me-1" aria-hidden="true"></i>${escapeHtml(catCfg.label)}
                        </span>
                        ${subLabel ? `<div class="small text-muted text-truncate" style="font-size: 0.72rem;">${escapeHtml(subLabel)}</div>` : ''}
                    </td>
                    <td data-col-id="visibility" class="tk-col-visibility">${visBadge}</td>
                    <td data-col-id="format" class="tk-col-format">
                        <div class="d-flex flex-wrap gap-1 align-items-center">
                            ${getFileTypeBadge(doc.file_type)}
                            ${indexBadge}
                        </div>
                        ${sizeLabel ? `<div class="small text-muted mt-0.5" style="font-size: 0.68rem;">${sizeLabel}</div>` : ''}
                    </td>
                    <td data-col-id="actions" class="tk-col-actions text-end" onclick="event.stopPropagation();">
                        <div class="btn-group btn-group-sm">
                            <button type="button" class="btn btn-outline-primary archiv-icon-btn" onclick="openArchivDocModal('${doc.id}')" title="Im Split-View öffnen (Vorschau &amp; Volltext)" aria-label="Dokument ${safeDocTitle} im Split-View öffnen">
                                <i class="fas fa-book-open-reader" aria-hidden="true"></i>
                            </button>
                            <button type="button" onclick="openArchivDocOriginal('${doc.id}')" class="btn btn-outline-secondary archiv-icon-btn" title="Originaldatei in neuem Tab öffnen / herunterladen" aria-label="Originaldatei ${safeDocTitle} öffnen">
                                <i class="fas fa-up-right-from-square" aria-hidden="true"></i>
                            </button>
                            ${canManage ? `
                            <button type="button" class="btn btn-outline-danger archiv-icon-btn" onclick="deleteArchivDocument('${doc.id}')" title="Dokument löschen" aria-label="Dokument ${safeDocTitle} löschen">
                                <i class="fas fa-trash-alt" aria-hidden="true"></i>
                            </button>
                            ` : ''}
                        </div>
                    </td>
                </tr>
            `;
        }).join('');
        window.TableKit?.syncTable?.('#archiv-documents-table');
    } catch (err) {
        console.error('❌ Fehler beim Rendern der Archiv-Dokumente:', err);
        tbody.innerHTML = `
            <tr>
                <td colspan="6" class="text-center py-4 text-danger">
                    <i class="fas fa-exclamation-triangle me-2"></i>Fehler bei der Tabellendarstellung: ${escapeHtml(err.message)}
                </td>
            </tr>
        `;
    }
}

function changeArchivPage(newPage) {
    archivState.page = newPage;
    renderArchivExplorer();
}

function resetArchivFilters() {
    archivState.activeCategory = 'all';
    archivState.activeSubcategory = 'all';
    archivState.activeDecade = 'all';
    archivState.activeStatusFilter = 'all';
    archivState.searchQuery = '';
    archivState.serverSearchMap = null;
    archivState.serverSearchQuery = '';
    archivState.userSorted = false;
    archivState.page = 1;

    const searchEl = document.getElementById('archiv-explorer-search');
    if (searchEl) searchEl.value = '';
    const decEl = document.getElementById('archiv-filter-decade');
    if (decEl) decEl.value = 'all';
    const statEl = document.getElementById('archiv-filter-status');
    if (statEl) statEl.value = 'all';
    const clearBtn = document.getElementById('archiv-search-clear-btn');
    if (clearBtn) clearBtn.classList.add('d-none');

    renderCategoryPills();
    populateSubcategoryDropdown();
    renderArchivExplorer();
}

// ============================================================================
// 4. SPLIT-SCREEN LESE- & BEARBEITUNGS-MODAL (PDF/SCAN LINKS + VOLLTEXT RECHTS)
// ============================================================================
async function fetchArchivDocContent(docId) {
    const doc = archivState.documents.find(d => d.id === docId);
    if (!doc) return '';
    if (doc._contentLoaded) return doc.content_text || '';
    const headers = await getArchivAuthHeaders();
    const res = await fetch(
        `${ARCHIV_SUPABASE_REST}/documents?id=eq.${encodeURIComponent(docId)}&select=content_text,content_length,ocr_method`,
        { headers }
    );
    if (!res.ok) {
        throw new Error(`Volltext konnte nicht geladen werden (HTTP ${res.status})`);
    }
    const rows = await res.json();
    const row = Array.isArray(rows) ? rows[0] : rows;
    if (row) {
        doc.content_text = row.content_text || '';
        doc.content_length = row.content_length ?? (doc.content_text ? doc.content_text.length : 0);
        if (row.ocr_method) doc.ocr_method = row.ocr_method;
        doc._contentLoaded = true;
    }
    return doc.content_text || '';
}

async function openArchivDocModal(docId) {
    window.ensureArchivStylesOnce();
    const doc = archivState.documents.find(d => d.id === docId);
    if (!doc) return;
    archivState.currentModalDocId = docId;

    let modalEl = document.getElementById('archiv-doc-split-modal');
    if (!modalEl) {
        const modalHtml = `
            <div class="modal fade" id="archiv-doc-split-modal" tabindex="-1" aria-labelledby="archiv-modal-title" aria-hidden="true">
                <div class="modal-dialog modal-xl modal-dialog-centered modal-dialog-scrollable archiv-split-dialog">
                    <div class="modal-content border-0 shadow-lg archiv-split-content">
                        <div class="modal-header bg-light border-bottom py-2.5 px-4">
                            <div class="d-flex align-items-center gap-2 flex-wrap">
                                <span id="archiv-modal-cat-badge"></span>
                                <h5 class="modal-title fw-bold text-primary mb-0" id="archiv-modal-title">Dokument</h5>
                            </div>
                            <div class="d-flex align-items-center gap-2 ms-auto me-2 flex-wrap">
                                <button type="button" id="archiv-modal-share-btn" class="btn btn-sm btn-outline-secondary rounded-pill px-3 fw-semibold d-none" onclick="openArchivShareModal(archivState.currentModalDocId)" title="Befristeten Freigabelink erstellen oder widerrufen">
                                    <i class="fas fa-share-nodes me-1" aria-hidden="true"></i> Teilen
                                </button>
                                <a id="archiv-modal-external-btn" href="#" target="_blank" rel="noopener" class="btn btn-sm btn-outline-primary rounded-pill px-3 fw-semibold">
                                    <i class="fas fa-external-link-alt me-1" aria-hidden="true"></i> Original öffnen
                                </a>
                            </div>
                            <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Schliessen"></button>
                        </div>
                        <div class="modal-body p-0">
                            <div class="row g-0 archiv-split-row">
                                <!-- LINKE SPALTE: VORSCHAU (PDF / SCAN / OFFICE-INFO) -->
                                <div class="col-lg-7 border-end bg-dark bg-opacity-10 d-flex flex-column archiv-split-preview-col" id="archiv-modal-preview-col"></div>
                                <!-- RECHTE SPALTE: METADATEN & DURCHSUCHBARER VOLLTEXT -->
                                <div class="col-lg-5 p-3 d-flex flex-column bg-white" id="archiv-modal-meta-col"></div>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        `;
        document.body.insertAdjacentHTML('beforeend', modalHtml);
        modalEl = document.getElementById('archiv-doc-split-modal');
    }

    const canManage = canManageArchiv();
    const catCfg = ARCHIV_CATEGORIES[doc.category] || { label: doc.category, color: 'primary', icon: 'fa-folder' };
    const needsContentFetch = !doc._contentLoaded;
    const [cacheBustedUrl] = await Promise.all([
        resolveArchivDocSignedUrl(doc),
        needsContentFetch ? fetchArchivDocContent(docId).catch(err => {
            console.warn('⚠️ Volltext-Lazy-Load fehlgeschlagen:', err);
            return '';
        }) : Promise.resolve(doc.content_text || '')
    ]);

    document.getElementById('archiv-modal-title').textContent = doc.title || 'Dokument';
    document.getElementById('archiv-modal-cat-badge').innerHTML = `
        <span class="badge bg-${catCfg.color} text-white rounded-pill px-2.5 py-1">
            <i class="fas ${catCfg.icon} me-1"></i>${escapeHtml(catCfg.label)}
        </span>
    `;
    const extBtn = document.getElementById('archiv-modal-external-btn');
    if (extBtn) extBtn.href = cacheBustedUrl;
    const shareBtn = document.getElementById('archiv-modal-share-btn');
    if (shareBtn) {
        shareBtn.classList.toggle('d-none', !(canManage && Boolean(extractArchivStoragePath(doc))));
    }

    // 1. Linke Vorschau rendern
    const previewCol = document.getElementById('archiv-modal-preview-col');
    const ft = (doc.file_type || 'pdf').toLowerCase();
    if (ft === 'pdf') {
        previewCol.innerHTML = `
            <iframe src="${escapeHtml(cacheBustedUrl)}" title="Dokumentvorschau ${escapeHtml(doc.title || '')}" class="archiv-split-iframe"></iframe>
        `;
    } else if (['jpg', 'jpeg', 'png', 'bmp', 'webp', 'gif'].includes(ft)) {
        previewCol.innerHTML = `
            <div class="p-3 d-flex align-items-center justify-content-center flex-grow-1 overflow-auto archiv-split-img-wrap">
                <img src="${escapeHtml(cacheBustedUrl)}" alt="${escapeHtml(doc.title)}" class="img-fluid rounded shadow-sm archiv-split-img">
            </div>
        `;
    } else {
        previewCol.innerHTML = `
            <div class="p-5 text-center m-auto" style="max-width: 460px;">
                <div class="mb-3">${getFileTypeBadge(ft)}</div>
                <h5 class="fw-bold text-primary mb-2">${escapeHtml(doc.original_filename || doc.title)}</h5>
                <p class="small text-muted mb-4">
                    Dieses Dokument liegt im Original als <strong>.${escapeHtml(ft.toUpperCase())}</strong>-Datei in Supabase Storage vor.
                    Rechts siehst du den <strong>vollständig extrahierten Textinhalt</strong> direkt im Browser, ohne dass du ein Zusatzprogramm benötigst!
                </p>
                <a href="${escapeHtml(cacheBustedUrl)}" target="_blank" rel="noopener" class="btn btn-primary rounded-pill px-4 fw-bold">
                    <i class="fas fa-download me-2"></i>Original-Datei (.${escapeHtml(ft)}) herunterladen
                </a>
            </div>
        `;
    }

    // 2. Rechte Spalte (Metadaten & Volltext) rendern
    const metaCol = document.getElementById('archiv-modal-meta-col');
    const catOptionsHtml = Object.entries(ARCHIV_CATEGORIES)
        .filter(([k]) => k !== 'all')
        .map(([k, v]) => `<option value="${k}" ${doc.category === k ? 'selected' : ''}>${escapeHtml(v.label)}</option>`)
        .join('');

    const subOptionsHtml = Object.entries(ARCHIV_SUBCATEGORIES)
        .map(([k, label]) => `<option value="${k}" ${doc.subcategory === k ? 'selected' : ''}>${escapeHtml(label)}</option>`)
        .join('');

    metaCol.innerHTML = `
        <div class="border-bottom pb-3 mb-3">
            <div class="d-flex justify-content-between align-items-center mb-2">
                <span class="small fw-bold text-uppercase text-muted"><i class="fas fa-tags me-1 text-primary"></i>Stammdaten &amp; Einordnung</span>
                <span class="small text-muted">${doc.file_size_kb ? `${doc.file_size_kb} KB` : ''} ${doc.page_count ? `• ${doc.page_count} S.` : ''}</span>
            </div>
            <div class="row g-2">
                <div class="col-12">
                    <label for="archiv-edit-title" class="form-label small fw-semibold mb-0.5">Dokument-Titel</label>
                    <input type="text" id="archiv-edit-title" class="form-control form-control-sm fw-bold" value="${escapeHtml(doc.title || '')}" ${canManage ? '' : 'readonly'}>
                </div>
                <div class="col-6">
                    <label for="archiv-edit-category" class="form-label small fw-semibold mb-0.5">Hauptbereich</label>
                    <select id="archiv-edit-category" class="form-select form-select-sm" ${canManage ? '' : 'disabled'}>
                        ${catOptionsHtml}
                    </select>
                </div>
                <div class="col-6">
                    <label for="archiv-edit-subcategory" class="form-label small fw-semibold mb-0.5">Unterordner</label>
                    <select id="archiv-edit-subcategory" class="form-select form-select-sm" ${canManage ? '' : 'disabled'}>
                        <option value="">– Standard –</option>
                        ${subOptionsHtml}
                    </select>
                </div>
                <div class="col-4">
                    <label for="archiv-edit-year" class="form-label small fw-semibold mb-0.5">Jahr</label>
                    <input type="number" inputmode="numeric" id="archiv-edit-year" class="form-control form-control-sm" value="${doc.year || ''}" ${canManage ? '' : 'readonly'}>
                </div>
                <div class="col-4">
                    <label for="archiv-edit-date" class="form-label small fw-semibold mb-0.5">Datum</label>
                    <input type="date" id="archiv-edit-date" class="form-control form-control-sm" value="${doc.document_date || ''}" ${canManage ? '' : 'readonly'}>
                </div>
                <div class="col-4">
                    <label for="archiv-edit-visibility" class="form-label small fw-semibold mb-0.5">Sichtbarkeit</label>
                    <select id="archiv-edit-visibility" class="form-select form-select-sm" ${canManage ? '' : 'disabled'}>
                        <option value="vorstand" ${doc.visibility === 'vorstand' ? 'selected' : ''}>🔒 Nur Vorstand</option>
                        <option value="members" ${doc.visibility === 'members' ? 'selected' : ''}>👥 Mitglieder</option>
                        <option value="public" ${doc.visibility === 'public' ? 'selected' : ''}>🌍 Öffentlich</option>
                    </select>
                </div>
            </div>
        </div>

        <!-- VOLLTEXT & TRANSKRIPTION -->
        <div class="d-flex justify-content-between align-items-center flex-wrap gap-1.5 mb-1.5">
            <label for="archiv-edit-content" class="form-label small fw-bold text-uppercase text-muted mb-0">
                <i class="fas fa-align-left me-1 text-primary" aria-hidden="true"></i>Extrahierter Volltext / Transkription
            </label>
            <div class="d-flex align-items-center gap-1.5 flex-wrap">
                ${(canManage && ['pdf', 'jpg', 'jpeg', 'png', 'webp'].includes(ft)) ? `
                <button type="button" class="btn btn-xs btn-outline-warning text-dark rounded-pill px-2.5 py-0.5 fw-semibold" id="archiv-vision-ocr-btn" onclick="runArchivVisionOcr('${doc.id}', this)" title="Scan oder Handschrift per KI automatisch transkribieren">
                    <i class="fas fa-wand-magic-sparkles me-1 text-warning-emphasis" aria-hidden="true"></i> Per KI transkribieren
                </button>
                ` : ''}
                <span id="archiv-edit-charcount" role="status" aria-live="polite" class="badge ${doc.content_text ? 'bg-success-subtle text-success' : 'bg-warning-subtle text-warning-emphasis'} border" style="font-size: 0.68rem;">
                    ${doc.content_text ? `${doc.content_text.length.toLocaleString('de-CH')} Zeichen indexiert` : 'Noch kein Volltext'}
                </span>
            </div>
        </div>
        <textarea id="archiv-edit-content" data-ocr-method="" class="form-control font-monospace flex-grow-1 mb-3 archiv-mono-textarea"
                  placeholder="Hier steht der durchsuchbare Volltext des Dokuments. Du kannst bei historischen Handschriften oder Scans jederzeit Text ergänzen oder korrigieren..."
                  ${canManage ? '' : 'readonly'}>${escapeHtml(doc.content_text || '')}</textarea>

        ${canManage ? `
        <div class="d-flex justify-content-between align-items-center pt-2 border-top mt-auto">
            <small class="text-muted" style="font-size: 0.72rem;">Änderungen aktualisieren sofort den KI-Suchindex.</small>
            <button type="button" class="btn btn-sm btn-primary rounded-pill px-4 fw-bold" id="archiv-save-doc-btn" onclick="saveArchivDocChanges('${doc.id}', this)">
                <i class="fas fa-save me-1"></i> Speichern &amp; Indexieren
            </button>
        </div>
        ` : ''}
    `;

    if (window.bootstrap && window.bootstrap.Modal) {
        bootstrap.Modal.getOrCreateInstance(modalEl).show();
    }
}

function splitTextIntoChunksClient(text, maxChars = 900) {
    if (!text || !text.trim()) return [];
    const cleaned = text.replace(/\r\n/g, '\n').trim();
    const paragraphs = cleaned.split(/\n\s*\n/);
    const chunks = [];
    let current = '';
    for (let p of paragraphs) {
        p = p.trim();
        if (!p) continue;
        if (current.length + p.length + 2 <= maxChars) {
            current = current ? `${current}\n\n${p}` : p;
        } else {
            if (current) chunks.push(current);
            if (p.length <= maxChars) {
                current = p;
            } else {
                for (let i = 0; i < p.length; i += maxChars) {
                    chunks.push(p.substring(i, i + maxChars));
                }
                current = '';
            }
        }
    }
    if (current) chunks.push(current);
    return chunks.slice(0, 80);
}

async function rebuildDocumentChunksInSupabase(docId, title, category, docDate, contentText) {
    const headers = await getArchivAuthHeaders();
    const chunks = splitTextIntoChunksClient(contentText, 900);
    const res = await fetch(`${ARCHIV_SUPABASE_REST}/rpc/replace_document_chunks`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
            p_document_id: docId,
            p_title: (title || 'Dokument').substring(0, 250),
            p_category: category || 'gv',
            p_protocol_date: docDate || null,
            p_chunks: chunks
        })
    });
    if (!res.ok) {
        const errTxt = await res.text().catch(() => '');
        throw new Error(`Chunk-Aktualisierung fehlgeschlagen (HTTP ${res.status})${errTxt ? `: ${errTxt.slice(0, 140)}` : ''}`);
    }
    const insertedCount = await res.json().catch(() => chunks.length);
    return Number(insertedCount) || 0;
}

async function saveArchivDocChanges(docId, btnEl) {
    await UIButtonKit.withLoading(btnEl, async () => {
        const existingDoc = archivState.documents.find(d => d.id === docId) || {};
        const title = document.getElementById('archiv-edit-title')?.value.trim();
        const category = document.getElementById('archiv-edit-category')?.value;
        const subcategory = document.getElementById('archiv-edit-subcategory')?.value || null;
        const yearVal = parseInt(document.getElementById('archiv-edit-year')?.value, 10);
        const year = !isNaN(yearVal) ? yearVal : null;
        const docDate = document.getElementById('archiv-edit-date')?.value || (year ? `${year}-01-01` : null);
        const visibility = document.getElementById('archiv-edit-visibility')?.value || 'members';
        const contentEl = document.getElementById('archiv-edit-content');
        const contentText = contentEl?.value.trim() || null;
        const ocrFlag = contentEl?.dataset?.ocrMethod || '';

        if (!title) {
            await UIConfirmKit.alert({ title: 'Pflichtfeld fehlt', message: 'Bitte gib einen Dokument-Titel ein.', type: 'warning' });
            return;
        }

        const hasText = !!(contentText && contentText.length >= 15);
        const prevText = (existingDoc.content_text || '').trim() || null;
        const textChanged = contentText !== prevText;
        const nextOcrMethod = textChanged
            ? (hasText ? (ocrFlag === 'vision_ocr' ? 'vision_ocr' : 'manual') : 'none')
            : (existingDoc.ocr_method || (hasText ? 'digital_pdf' : 'none'));

        const payload = {
            title,
            category,
            subcategory,
            year,
            document_date: docDate,
            visibility,
            content_text: contentText,
            transcription_status: hasText ? 'completed' : 'pending',
            ocr_method: nextOcrMethod,
            updated_at: new Date().toISOString()
        };

        const headers = await getArchivAuthHeaders({ 'Prefer': 'return=representation' });
        const res = await fetch(`${ARCHIV_SUPABASE_REST}/documents?id=eq.${encodeURIComponent(docId)}`, {
            method: 'PATCH',
            headers,
            body: JSON.stringify(payload)
        });
        if (!res.ok) {
            throw new Error(`Speichern fehlgeschlagen (HTTP ${res.status})`);
        }

        // Chunks für Volltext-/RAG-Suche atomar aktualisieren
        await rebuildDocumentChunksInSupabase(docId, title, category, docDate, contentText || '');
        if (hasText) {
            triggerArchivChunkEmbeddings(docId);
        }

        // Lokalen State aktualisieren
        const idx = archivState.documents.findIndex(d => d.id === docId);
        if (idx !== -1) {
            archivState.documents[idx] = {
                ...archivState.documents[idx],
                ...payload,
                content_length: contentText ? contentText.length : 0,
                _contentLoaded: true
            };
        }

        updateArchivKpisAndBadges();
        renderCategoryPills();
        renderArchivExplorer();
        renderArchivWerkstatt();

        if (typeof showSuccess === 'function') {
            showSuccess('Dokument und Volltext-Index erfolgreich in Supabase aktualisiert!');
        }
    });
}

function extractArchivStoragePath(doc) {
    if (!doc) return '';
    if (doc.storage_path) return doc.storage_path;
    const rawUrl = String(doc.file_url || '');
    const marker = '/club-documents/';
    const idx = rawUrl.indexOf(marker);
    if (idx !== -1) {
        return decodeURIComponent(rawUrl.slice(idx + marker.length).split('?')[0]);
    }
    return '';
}

async function deleteArchivDocument(docId) {
    const doc = archivState.documents.find(d => d.id === docId);
    if (!doc) return;

    const confirmed = await UIConfirmKit.confirm({
        title: 'Dokument aus Archiv löschen?',
        message: `Möchtest du das Dokument «${doc.title}» (${doc.year || 'ohne Jahr'}) inklusive Datei und aller zugehörigen Volltext-Abschnitte wirklich unwiderruflich aus Supabase löschen?`,
        type: 'danger',
        confirmText: 'Endgültig löschen',
        cancelText: 'Abbrechen'
    });
    if (!confirmed) return;

    try {
        const headers = await getArchivAuthHeaders();
        const res = await fetch(`${ARCHIV_SUPABASE_REST}/documents?id=eq.${encodeURIComponent(docId)}`, {
            method: 'DELETE',
            headers
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);

        // Zugehöriges Objekt aus Bucket 'club-documents' entfernen (keine Storage-Leichen)
        const storagePath = extractArchivStoragePath(doc);
        if (storagePath) {
            try {
                const supa = typeof window.getSupabaseClient === 'function' ? window.getSupabaseClient() : window.supabaseClient;
                if (supa && supa.storage) {
                    const { error: rmErr } = await supa.storage.from('club-documents').remove([storagePath]);
                    if (rmErr && !String(rmErr.message || '').toLowerCase().includes('not found')) {
                        console.warn('⚠️ Storage-Objekt konnte nicht gelöscht werden:', rmErr);
                    }
                } else {
                    const encodedPath = storagePath.split('/').map(encodeURIComponent).join('/');
                    const rmRes = await fetch(`${ARCHIV_SUPABASE_STORAGE}/object/club-documents/${encodedPath}`, {
                        method: 'DELETE',
                        headers
                    });
                    if (!rmRes.ok && rmRes.status !== 404) {
                        console.warn(`⚠️ Storage-Löschung HTTP ${rmRes.status} für ${storagePath}`);
                    }
                }
            } catch (storageErr) {
                console.warn('⚠️ Storage-Cleanup fehlgeschlagen:', storageErr);
            }
        }

        archivState.documents = archivState.documents.filter(d => d.id !== docId);
        updateArchivKpisAndBadges();
        renderCategoryPills();
        populateSubcategoryDropdown();
        renderArchivExplorer();
        renderArchivWerkstatt();

        if (typeof showSuccess === 'function') {
            showSuccess(`Dokument «${doc.title}» wurde vollständig gelöscht.`);
        }
    } catch (err) {
        console.error('❌ Fehler beim Löschen:', err);
        await UIConfirmKit.alert({ title: 'Löschfehler', message: `Das Dokument konnte nicht gelöscht werden: ${err.message}`, type: 'danger' });
    }
}

// ============================================================================
// 5. DIREKT-UPLOAD MODAL (SUPABASE STORAGE + SOFORT-INDEXIERUNG)
// ============================================================================
function openArchivUploadModal() {
    window.ensureArchivStylesOnce();
    let modalEl = document.getElementById('archiv-upload-modal');
    if (!modalEl) {
        const catOptionsHtml = Object.entries(ARCHIV_CATEGORIES)
            .filter(([k]) => k !== 'all')
            .map(([k, v]) => `<option value="${k}">${escapeHtml(v.label)} (${v.group === 'vorstand' ? 'Vorstand' : 'Mitglieder'})</option>`)
            .join('');

        const subOptionsHtml = Object.entries(ARCHIV_SUBCATEGORIES)
            .map(([k, label]) => `<option value="${k}">${escapeHtml(label)}</option>`)
            .join('');

        const modalHtml = `
            <div class="modal fade" id="archiv-upload-modal" tabindex="-1" aria-labelledby="archiv-upload-modal-title" aria-hidden="true">
                <div class="modal-dialog modal-lg modal-dialog-centered modal-dialog-scrollable">
                    <div class="modal-content border-0 shadow-lg" style="border-radius: 18px;">
                        <div class="modal-header bg-primary text-white">
                            <h5 class="modal-title fw-bold" id="archiv-upload-modal-title">
                                <i class="fas fa-cloud-upload-alt me-2" aria-hidden="true"></i>Neues Dokument ins Supabase-Archiv hochladen
                            </h5>
                            <button type="button" class="btn-close btn-close-white" data-bs-dismiss="modal" aria-label="Schliessen"></button>
                        </div>
                        <div class="modal-body p-4">
                            <div class="mb-3">
                                <label for="archiv-upload-file" class="form-label fw-bold small">1. Datei auswählen (PDF, Word .docx, Excel .xlsx, Bild-Scan, Text)</label>
                                <input type="file" id="archiv-upload-file" class="form-control" accept=".pdf,.doc,.dot,.docx,.docm,.dotx,.dotm,.rtf,.xls,.xlsx,.xlsm,.xltm,.ppt,.pptx,.msg,.odt,.ods,.txt,.csv,.jpg,.jpeg,.png,.webp,.gif" onchange="handleArchivUploadFileSelect(this)">
                                <div class="form-text small" id="archiv-upload-extract-status" role="status" aria-live="polite">
                                    Beim Auswählen einer Datei werden Titel, Datum und (bei PDF/DOCX/TXT/CSV) der Volltext direkt im Browser erkannt.
                                </div>
                            </div>
                            <div class="row g-3 mb-3">
                                <div class="col-md-8">
                                    <label for="archiv-upload-title" class="form-label fw-semibold small">Dokument-Titel *</label>
                                    <input type="text" id="archiv-upload-title" class="form-control" placeholder="z. B. Protokoll Vorstandssitzung vom 29.10.2026">
                                </div>
                                <div class="col-md-4">
                                    <label for="archiv-upload-visibility" class="form-label fw-semibold small">Sichtbarkeit *</label>
                                    <select id="archiv-upload-visibility" class="form-select">
                                        <option value="vorstand">🔒 Nur Vorstand (Vertraulich)</option>
                                        <option value="members">👥 Vereinsmitglieder</option>
                                        <option value="public">🌍 Öffentlich (Website)</option>
                                    </select>
                                </div>
                                <div class="col-md-5">
                                    <label for="archiv-upload-category" class="form-label fw-semibold small">Hauptbereich *</label>
                                    <select id="archiv-upload-category" class="form-select" onchange="syncUploadCategoryDefaults(this.value)">
                                        ${catOptionsHtml}
                                    </select>
                                </div>
                                <div class="col-md-4">
                                    <label for="archiv-upload-subcategory" class="form-label fw-semibold small">Unterordner</label>
                                    <select id="archiv-upload-subcategory" class="form-select">
                                        ${subOptionsHtml}
                                    </select>
                                </div>
                                <div class="col-md-3">
                                    <label for="archiv-upload-date" class="form-label fw-semibold small">Dokument-Datum</label>
                                    <input type="date" id="archiv-upload-date" class="form-control">
                                </div>
                            </div>
                            <div class="mb-2">
                                <label for="archiv-upload-text" class="form-label fw-semibold small">Volltext für die Suche (wird automatisch befüllt oder kann ergänzt werden)</label>
                                <textarea id="archiv-upload-text" class="form-control font-monospace archiv-mono-textarea" rows="6" placeholder="Der ausgelesene Text erscheint hier automatisch..."></textarea>
                            </div>
                        </div>
                        <div class="modal-footer bg-light">
                            <button type="button" class="btn btn-outline-secondary rounded-pill px-3" data-bs-dismiss="modal">Abbrechen</button>
                            <button type="button" class="btn btn-primary rounded-pill px-4 fw-bold" id="archiv-upload-submit-btn" onclick="submitArchivUpload(this)">
                                <i class="fas fa-check me-1" aria-hidden="true"></i> Hochladen &amp; Indexieren
                            </button>
                        </div>
                    </div>
                </div>
            </div>
        `;
        document.body.insertAdjacentHTML('beforeend', modalHtml);
        modalEl = document.getElementById('archiv-upload-modal');
    }

    // Vorbelegen anhand des aktuell gewählten Explorer-Ordners
    const initCat = archivState.activeCategory !== 'all' ? archivState.activeCategory : 'vorstand';
    document.getElementById('archiv-upload-file').value = '';
    document.getElementById('archiv-upload-title').value = '';
    document.getElementById('archiv-upload-text').value = '';
    document.getElementById('archiv-upload-date').value = new Date().toISOString().slice(0, 10);
    document.getElementById('archiv-upload-category').value = initCat;
    syncUploadCategoryDefaults(initCat);

    if (window.bootstrap && window.bootstrap.Modal) {
        bootstrap.Modal.getOrCreateInstance(modalEl).show();
    }
}

function syncUploadCategoryDefaults(catKey) {
    const cfg = ARCHIV_CATEGORIES[catKey];
    if (!cfg) return;
    const visEl = document.getElementById('archiv-upload-visibility');
    const subEl = document.getElementById('archiv-upload-subcategory');
    if (visEl && cfg.defaultVis) visEl.value = cfg.defaultVis;
    if (subEl && cfg.defaultSub) subEl.value = cfg.defaultSub;
}

async function handleArchivUploadFileSelect(inputEl) {
    const file = inputEl.files && inputEl.files[0];
    if (!file) return;

    const titleEl = document.getElementById('archiv-upload-title');
    const dateEl = document.getElementById('archiv-upload-date');
    const textEl = document.getElementById('archiv-upload-text');
    const statusEl = document.getElementById('archiv-upload-extract-status');

    const cleanTitle = file.name.replace(/\.[^.]+$/, '').replace(/_/g, ' ').trim();
    if (titleEl && !titleEl.value) titleEl.value = cleanTitle;

    const detectedDate = extractDateFromFilename(file.name);
    if (detectedDate && dateEl) dateEl.value = detectedDate;

    const lower = file.name.toLowerCase();
    try {
        if (lower.endsWith('.docx')) {
            if (typeof mammoth === 'undefined' && window.VendorLoader && typeof window.VendorLoader.ensureMammoth === 'function') {
                await window.VendorLoader.ensureMammoth().catch(() => {});
            }
            if (typeof mammoth !== 'undefined') {
                statusEl.innerHTML = `<i class="fas fa-spinner fa-spin text-primary me-1"></i>Lese Word-Dokument (.docx) direkt im Browser aus...`;
                const txt = await extractTextFromDocx(file);
                textEl.value = txt;
                statusEl.innerHTML = `<i class="fas fa-check-circle text-success me-1"></i>Word-Text (${txt.length} Zeichen) erfolgreich ausgelesen.`;
            }
        } else if (lower.endsWith('.txt') || lower.endsWith('.csv')) {
            const txt = await file.text();
            textEl.value = txt;
            statusEl.innerHTML = `<i class="fas fa-check-circle text-success me-1"></i>Textdatei (${txt.length} Zeichen) erfolgreich geladen.`;
        } else if (lower.endsWith('.pdf')) {
            if (!window.pdfjsLib && window.VendorLoader && typeof window.VendorLoader.ensurePdfJs === 'function') {
                await window.VendorLoader.ensurePdfJs().catch(() => {});
            }
            if (window.pdfjsLib && typeof window.pdfjsLib.getDocument === 'function') {
                statusEl.innerHTML = `<i class="fas fa-spinner fa-spin text-primary me-1"></i>Lese PDF-Volltext direkt im Browser aus...`;
                const txt = await extractTextFromPdfClient(file);
                if (txt.length >= 25) {
                    textEl.value = txt;
                    statusEl.innerHTML = `<i class="fas fa-check-circle text-success me-1"></i>PDF-Volltext (${txt.length.toLocaleString('de-CH')} Zeichen) direkt ausgelesen.`;
                    return;
                }
                statusEl.innerHTML = `<i class="fas fa-eye text-warning me-1"></i>Kein eingebetteter Text erkannt (vermutlich Bild-Scan). Nach dem Upload kannst du das Dokument im Split-Screen per KI transkribieren.`;
                return;
            }
            statusEl.innerHTML = `<i class="fas fa-info-circle text-muted me-1"></i>PDF bereit zum Upload. Du kannst optional unten noch Suchtext ergänzen.`;
        }
    } catch (e) {
        statusEl.innerHTML = `<i class="fas fa-info-circle text-muted me-1"></i>Datei ausgewählt (${Math.round(file.size / 1024)} KB).`;
    }
}

function sanitizeClientStorageFilename(name) {
    const map = { 'ä': 'ae', 'ö': 'oe', 'ü': 'ue', 'Ä': 'Ae', 'Ö': 'Oe', 'Ü': 'Ue', 'ß': 'ss' };
    let s = name.replace(/[äöüÄÖÜß]/g, m => map[m] || m);
    s = s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const dotIdx = s.lastIndexOf('.');
    const ext = dotIdx !== -1 ? s.substring(dotIdx).toLowerCase() : '';
    const base = (dotIdx !== -1 ? s.substring(0, dotIdx) : s).replace(/[^a-zA-Z0-9._-]+/g, '_').replace(/^_+|_+$/g, '');
    return `${(base || 'dokument').substring(0, 120)}${ext}`;
}

async function submitArchivUpload(btnEl) {
    await UIButtonKit.withLoading(btnEl, async () => {
        const fileInput = document.getElementById('archiv-upload-file');
        const file = fileInput?.files?.[0];
        const title = document.getElementById('archiv-upload-title')?.value.trim();
        const category = document.getElementById('archiv-upload-category')?.value || 'vorstand';
        const subcategory = document.getElementById('archiv-upload-subcategory')?.value || 'vorstand_protokolle';
        const visibility = document.getElementById('archiv-upload-visibility')?.value || 'vorstand';
        const docDate = document.getElementById('archiv-upload-date')?.value || new Date().toISOString().slice(0, 10);
        const contentText = document.getElementById('archiv-upload-text')?.value.trim() || null;

        if (!file || !title) {
            await UIConfirmKit.alert({
                title: 'Angaben unvollständig',
                message: 'Bitte wähle eine Datei aus und vergib einen Dokument-Titel.',
                type: 'warning'
            });
            return;
        }

        const mimeType = resolveArchivUploadMimeType(file);
        if (!mimeType) {
            await UIConfirmKit.alert({
                title: 'Dateiformat nicht erlaubt',
                message: `Das Dateiformat «${file.name.split('.').pop() || 'unbekannt'}» ist im Archiv-Bucket aus Sicherheitsgründen nicht zugelassen.`,
                type: 'warning'
            });
            return;
        }

        const authHeaders = await getArchivAuthHeaders();
        const fileSha256 = await computeFileSha256(file);
        if (fileSha256) {
            let dupDoc = archivState.documents.find(d => d.content_sha256 && d.content_sha256 === fileSha256) || null;
            if (!dupDoc) {
                try {
                    const dupRes = await fetch(
                        `${ARCHIV_SUPABASE_REST}/documents?content_sha256=eq.${encodeURIComponent(fileSha256)}&select=id,title,year&limit=1`,
                        { headers: authHeaders }
                    );
                    if (dupRes.ok) {
                        const dupRows = await dupRes.json();
                        if (Array.isArray(dupRows) && dupRows.length > 0) dupDoc = dupRows[0];
                    }
                } catch (_) {}
            }
            if (dupDoc) {
                const proceed = await UIConfirmKit.confirm({
                    title: 'Mögliches Duplikat erkannt',
                    message: `Eine identische Datei existiert bereits im Archiv: «${dupDoc.title}» (${dupDoc.year || 'ohne Jahr'}). Möchtest du sie trotzdem erneut hochladen?`,
                    type: 'warning',
                    confirmText: 'Trotzdem hochladen',
                    cancelText: 'Abbrechen'
                });
                if (!proceed) return;
            }
        }

        const year = docDate ? parseInt(docDate.slice(0, 4), 10) : new Date().getFullYear();
        const safeName = sanitizeClientStorageFilename(file.name);
        const prefix = String(Date.now()).slice(-5);
        const storagePath = `archiv/${subcategory}/${prefix}_${safeName}`;
        const encodedPath = storagePath.split('/').map(encodeURIComponent).join('/');

        // 1. Datei in Supabase Storage Bucket 'club-documents' hochladen
        const uploadRes = await fetch(`${ARCHIV_SUPABASE_STORAGE}/object/club-documents/${encodedPath}`, {
            method: 'POST',
            headers: {
                'apikey': ARCHIV_SUPABASE_KEY,
                'Authorization': authHeaders['Authorization'],
                'Content-Type': mimeType,
                'x-upsert': 'true'
            },
            body: file
        });
        if (!uploadRes.ok) {
            throw new Error(`Storage-Upload fehlgeschlagen (HTTP ${uploadRes.status})`);
        }

        const fileUrl = `${ARCHIV_SUPABASE_STORAGE}/object/public/club-documents/${encodedPath}`;
        const ext = (file.name.split('.').pop() || 'pdf').toLowerCase();
        const hasText = !!(contentText && contentText.length >= 15);

        // 2. Datensatz in public.documents anlegen
        const rowPayload = {
            title,
            description: `${ARCHIV_CATEGORIES[category]?.label || category}: ${title}`,
            category,
            subcategory,
            visibility,
            file_url: fileUrl,
            storage_path: storagePath,
            source_path: `PortalUpload/${Date.now()}_${file.name}`,
            original_filename: file.name,
            file_size_kb: Math.max(1, Math.round(file.size / 1024)),
            file_type: ext,
            year,
            document_date: docDate,
            content_text: contentText,
            content_sha256: fileSha256 || null,
            transcription_status: hasText ? 'completed' : 'pending',
            ocr_method: hasText ? 'digital_pdf' : 'none',
            page_count: 1,
            sort_order: 100
        };

        const insertRes = await fetch(`${ARCHIV_SUPABASE_REST}/documents`, {
            method: 'POST',
            headers: { ...authHeaders, 'Prefer': 'return=representation' },
            body: JSON.stringify(rowPayload)
        });
        if (!insertRes.ok) {
            throw new Error(`Datenbank-Eintrag fehlgeschlagen (HTTP ${insertRes.status})`);
        }
        const insertedRows = await insertRes.json();
        const newDoc = Array.isArray(insertedRows) ? insertedRows[0] : insertedRows;

        if (hasText && newDoc?.id) {
            await rebuildDocumentChunksInSupabase(newDoc.id, title, category, docDate, contentText);
            triggerArchivChunkEmbeddings(newDoc.id);
        }

        const modalEl = document.getElementById('archiv-upload-modal');
        if (modalEl && window.bootstrap?.Modal) {
            bootstrap.Modal.getInstance(modalEl)?.hide();
        }

        await loadAllArchivDocuments();
        if (typeof showSuccess === 'function') {
            showSuccess(`Dokument «${title}» erfolgreich hochgeladen und indexiert!`);
        }
    });
}

// ============================================================================
// 6. TAB 3: TRANSKRIPTIONS-WERKSTATT & VOLLTEXT-ABDECKUNG
// ============================================================================
function renderArchivWerkstatt() {
    const barsEl = document.getElementById('archiv-coverage-bars');
    const pendingListEl = document.getElementById('archiv-pending-list');
    if (!barsEl || !pendingListEl) return;

    updateArchivBatchScopeOptions();

    const catOrder = ['vorstand', 'gebaeude', 'versicherungen', 'anlaesse', 'schiessbetrieb', 'gv', 'berichte', 'einladungen', 'chronik', 'statuten'];
    barsEl.innerHTML = catOrder.map(catKey => {
        const cfg = ARCHIV_CATEGORIES[catKey];
        const catDocs = archivState.documents.filter(d => d.category === catKey);
        if (catDocs.length === 0) return '';
        const withText = catDocs.filter(hasArchivFulltext).length;
        const pct = Math.round((withText / catDocs.length) * 100);
        return `
            <div>
                <div class="d-flex justify-content-between small mb-1">
                    <span class="fw-semibold"><i class="fas ${cfg.icon} text-${cfg.color} me-1.5"></i>${escapeHtml(cfg.label)}</span>
                    <span class="text-muted">${withText} / ${catDocs.length} (${pct}%)</span>
                </div>
                <div class="progress" style="height: 7px; border-radius: 4px;">
                    <div class="progress-bar bg-${cfg.color}" role="progressbar" aria-label="Volltext-Abdeckung ${escapeHtml(cfg.label)}" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100" style="width: ${pct}%;"></div>
                </div>
            </div>
        `;
    }).join('');

    const pendingDocs = archivState.documents.filter(d => !hasArchivFulltext(d));
    if (pendingDocs.length === 0) {
        pendingListEl.innerHTML = `
            <div class="text-center py-5 text-success">
                <i class="fas fa-check-circle fa-2x mb-2 d-block"></i>
                <strong>Alle Dokumente verfügen über einen durchsuchbaren Volltext!</strong>
            </div>
        `;
        return;
    }

    pendingListEl.innerHTML = pendingDocs.slice(0, 80).map(doc => {
        const catCfg = ARCHIV_CATEGORIES[doc.category] || { label: doc.category, color: 'secondary' };
        return `
            <div class="d-flex justify-content-between align-items-center p-2.5 mb-1.5 rounded-3 border bg-light bg-opacity-50 archiv-pending-row">
                <div class="text-truncate me-2 archiv-pending-meta">
                    <div class="fw-bold small text-dark text-truncate">${escapeHtml(doc.title)}</div>
                    <div class="text-muted" style="font-size: 0.72rem;">
                        <span class="badge bg-${catCfg.color}-subtle text-${catCfg.color} border me-1">${escapeHtml(catCfg.label)}</span>
                        Jahr: <strong>${doc.year || '–'}</strong> • Format: ${(doc.file_type || 'PDF').toUpperCase()}
                    </div>
                </div>
                <button type="button" class="btn btn-xs btn-outline-primary rounded-pill px-3 fw-semibold flex-shrink-0" onclick="openArchivDocModal('${doc.id}')">
                    <i class="fas fa-book-open me-1" aria-hidden="true"></i> Öffnen &amp; Text erfassen
                </button>
            </div>
        `;
    }).join('');
}

// ============================================================================
// 7. EXCEL-EXPORT (UIExportKit)
// ============================================================================
function exportArchivToExcel() {
    const filtered = getFilteredArchivDocuments();
    if (!filtered.length) return;

    const cols = [
        { key: 'year', header: 'Jahr' },
        { key: 'document_date', header: 'Datum' },
        { key: 'title', header: 'Dokument-Titel' },
        { key: 'category_label', header: 'Hauptbereich' },
        { key: 'subcategory_label', header: 'Unterordner' },
        { key: 'visibility', header: 'Sichtbarkeit' },
        { key: 'file_type', header: 'Format' },
        { key: 'file_size_kb', header: 'Grösse (KB)' },
        { key: 'has_fulltext', header: 'Volltext indexiert' },
        { key: 'storage_path', header: 'Speicherpfad (club-documents)' }
    ];

    const rows = filtered.map(d => ({
        year: d.year || '',
        document_date: d.document_date || '',
        title: d.title || '',
        category_label: ARCHIV_CATEGORIES[d.category]?.label || d.category,
        subcategory_label: ARCHIV_SUBCATEGORIES[d.subcategory] || d.subcategory || '',
        visibility: d.visibility === 'vorstand' ? 'Nur Vorstand' : (d.visibility === 'public' ? 'Öffentlich' : 'Mitglieder'),
        file_type: (d.file_type || 'pdf').toUpperCase(),
        file_size_kb: d.file_size_kb || 0,
        has_fulltext: hasArchivFulltext(d) ? 'Ja' : 'Nein (Scan)',
        storage_path: extractArchivStoragePath(d)
    }));

    if (window.UIExportKit && typeof window.UIExportKit.dataToExcel === 'function') {
        window.UIExportKit.dataToExcel(rows, cols, `Vereinsarchiv_Sportschuetzen_Muhen_${new Date().toISOString().slice(0, 10)}.xlsx`);
    }
}

// ============================================================================
// 8. TAB SWITCHER & KI-ARCHIVAR (HYBRID-RAG DIREKT GEGEN SUPABASE + GROQ)
// ============================================================================
function switchArchivTab(tabName) {
    archivState.activeTab = tabName;
    const tabs = ['explorer', 'ki', 'werkstatt'];
    tabs.forEach(t => {
        const pane = document.getElementById(`archiv-tab-${t}`);
        const btn = document.getElementById(`tab-btn-${t}`);
        if (pane) pane.classList.toggle('d-none', t !== tabName);
        if (btn) {
            const isActive = t === tabName;
            btn.setAttribute('aria-selected', isActive ? 'true' : 'false');
            btn.setAttribute('tabindex', isActive ? '0' : '-1');
            if (isActive) {
                btn.classList.add('active', 'bg-primary', 'text-white');
                btn.classList.remove('text-secondary');
                _archivScrollActiveTabIntoView(btn);
            } else {
                btn.classList.remove('active', 'bg-primary', 'text-white');
                btn.classList.add('text-secondary');
            }
        }
    });
    if (tabName === 'werkstatt') {
        renderArchivWerkstatt();
    }
}

function setArchivAiScope(scope, btnEl) {
    archivState.aiScopeCategory = scope || 'all';
    document.querySelectorAll('.archiv-ai-scope-btn').forEach(b => {
        b.classList.remove('btn-primary');
        b.classList.add('btn-outline-secondary');
        b.setAttribute('aria-pressed', 'false');
    });
    if (btnEl) {
        btnEl.classList.remove('btn-outline-secondary');
        btnEl.classList.add('btn-primary');
        btnEl.setAttribute('aria-pressed', 'true');
    }
}

function askPreset(question) {
    const input = document.getElementById('archiv-chat-input');
    if (input) {
        input.value = question;
        sendUserMessage();
    }
}

function clearChat() {
    const chatContainer = document.getElementById('chat-messages-container');
    if (chatContainer) {
        chatContainer.innerHTML = `
            <div class="chat-message bot-msg d-flex mb-3">
                <div class="avatar-small me-2 bg-primary text-white rounded-circle d-flex align-items-center justify-content-center" style="width: 32px; height: 32px; flex-shrink: 0;">
                    <i class="fas fa-robot fa-xs"></i>
                </div>
                <div class="msg-bubble p-3 rounded-4 shadow-xs" style="background: white; border: 1px solid var(--border); max-width: 80%; border-top-left-radius: 4px;">
                    <p class="mb-0 small fw-medium">Der Chatverlauf wurde geleert. Welche Frage zum Vereins- oder Vorstandsarchiv darf ich für dich recherchieren?</p>
                </div>
            </div>
        `;
    }
}

function handleChatKey(event) {
    if (event.key === 'Enter' && !event.isComposing) {
        event.preventDefault();
        sendUserMessage();
    }
}

async function sendUserMessage() {
    const input = document.getElementById('archiv-chat-input');
    const chatContainer = document.getElementById('chat-messages-container');
    const sendBtn = document.getElementById('archiv-send-btn');

    if (!input || !input.value.trim()) return;
    const question = input.value.trim();
    input.value = '';

    const userMsgHtml = `
        <div class="chat-message user-msg d-flex mb-3 justify-content-end">
            <div class="msg-bubble p-3 rounded-4 shadow-xs text-white" style="background: linear-gradient(135deg, var(--primary), var(--primary-hover)); max-width: 80%; border-top-right-radius: 4px;">
                <p class="mb-0 small fw-medium">${escapeHtml(question)}</p>
            </div>
            <div class="avatar-small ms-2 bg-secondary text-white rounded-circle d-flex align-items-center justify-content-center" style="width: 32px; height: 32px; flex-shrink: 0; font-size: 0.75rem; font-weight: bold;">
                Du
            </div>
        </div>
    `;
    chatContainer.insertAdjacentHTML('beforeend', userMsgHtml);
    chatContainer.scrollTop = chatContainer.scrollHeight;

    const botTypingId = `typing-${Date.now()}`;
    chatContainer.insertAdjacentHTML('beforeend', `
        <div class="chat-message bot-msg d-flex mb-3" id="${botTypingId}">
            <div class="avatar-small me-2 bg-primary text-white rounded-circle d-flex align-items-center justify-content-center" style="width: 32px; height: 32px; flex-shrink: 0;">
                <i class="fas fa-robot fa-xs"></i>
            </div>
            <div class="msg-bubble p-3 rounded-4 shadow-xs" style="background: white; border: 1px solid var(--border); max-width: 80%; border-top-left-radius: 4px;">
                <div class="d-flex align-items-center gap-2 small text-muted">
                    <span class="spinner-border spinner-border-sm text-primary"></span>
                    <span>Durchsuche Supabase-Archiv &amp; generiere Antwort...</span>
                </div>
            </div>
        </div>
    `);
    chatContainer.scrollTop = chatContainer.scrollHeight;

    input.disabled = true;
    sendBtn.disabled = true;

    try {
        // Hybrid-RAG & Antwort über Worker / Groq Proxy ausführen (pgvector + tsvector RRF)
        const catParam = archivState.aiScopeCategory === 'all' ? null : archivState.aiScopeCategory;
        const res = await apiFetch('archiv', { action: 'ask' }, {
            method: 'POST',
            body: JSON.stringify({
                question,
                category: catParam,
                model: archivAiConfig.model
            })
        });
        const data = await res.json();
        let answer = '';
        let sources = [];
        if (data && data.success && data.answer) {
            answer = data.answer;
            sources = Array.isArray(data.sources) ? data.sources : [];
        } else {
            throw new Error(data?.error || 'Keine Antwort vom KI-Endpunkt erhalten.');
        }

        document.getElementById(botTypingId)?.remove();

        // 3. Quellen-Akkordeon mit direktem Supabase Split-View & Original-PDF Link rendern
        let sourcesHtml = '';
        if (sources.length > 0) {
            const uniqueId = `sources-${Date.now()}`;
            sourcesHtml = `
                <div class="mt-3 pt-2.5 border-top">
                    <span class="d-block small text-muted fw-bold mb-2">
                        <i class="fas fa-book-bookmark me-1 text-primary"></i> Gefundene Original-Quellen in Supabase (${sources.length}):
                    </span>
                    <div class="accordion accordion-flush" id="${uniqueId}">
                        ${sources.map((src, index) => {
                            const collapseId = `${uniqueId}-collapse-${index}`;
                            const catCfg = ARCHIV_CATEGORIES[src.category] || { label: src.category || 'Archiv', color: 'primary' };
                            const cacheUrl = src.file_url ? `${src.file_url}${src.file_url.includes('?') ? '&' : '?'}t=${Date.now()}` : '';
                            return `
                                <div class="accordion-item border-0 bg-transparent mb-1.5">
                                    <h2 class="accordion-header">
                                        <button class="accordion-button collapsed py-1.5 px-2.5 bg-light rounded text-dark fs-8 border d-flex justify-content-between align-items-center w-100" type="button" data-bs-toggle="collapse" data-bs-target="#${collapseId}" aria-expanded="false" style="box-shadow: none; font-size: 0.78rem;">
                                            <span class="text-truncate" style="max-width: 72%;">
                                                <i class="fas fa-file-lines me-1.5 text-primary"></i>
                                                <strong>${escapeHtml(src.document_name)}</strong>
                                                <span class="text-muted ms-1">(${escapeHtml(String(src.year || src.protocol_date || ''))})</span>
                                            </span>
                                            <span class="badge bg-${catCfg.color}-subtle text-${catCfg.color} border ms-auto me-2">${escapeHtml(catCfg.label)}</span>
                                        </button>
                                    </h2>
                                    <div id="${collapseId}" class="accordion-collapse collapse" data-bs-parent="#${uniqueId}">
                                        <div class="accordion-body p-2.5 bg-white border border-top-0 rounded-bottom fs-8 text-muted" style="white-space: pre-wrap; line-height: 1.45; font-size: 0.76rem; max-height: 200px; overflow-y: auto;">
                                            <div class="font-monospace">${escapeHtml(src.content)}</div>
                                            <div class="mt-2 pt-2 border-top d-flex justify-content-end gap-2">
                                                ${src.document_id ? `
                                                <button type="button" class="btn btn-xs btn-outline-primary py-1 px-2.5 fw-semibold rounded-pill" onclick="openArchivDocModal('${escapeHtml(escapeJs(src.document_id))}')" style="font-size: 0.72rem;">
                                                    <i class="fas fa-book-open-reader me-1"></i> Im Split-View öffnen
                                                </button>
                                                ` : ''}
                                                ${cacheUrl ? `
                                                <button type="button" onclick="openArchivDocOriginal('${escapeHtml(escapeJs(src.document_id || src.file_url))}')" class="btn btn-xs btn-primary py-1 px-2.5 fw-semibold rounded-pill text-white" style="font-size: 0.72rem;">
                                                    <i class="fas fa-up-right-from-square me-1"></i> Original-Datei öffnen
                                                </button>
                                                ` : ''}
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            `;
                        }).join('')}
                    </div>
                </div>
            `;
        }

        const botResponseHtml = `
            <div class="chat-message bot-msg d-flex mb-3">
                <div class="avatar-small me-2 bg-primary text-white rounded-circle d-flex align-items-center justify-content-center" style="width: 32px; height: 32px; flex-shrink: 0;">
                    <i class="fas fa-robot fa-xs"></i>
                </div>
                <div class="msg-bubble p-3 rounded-4 shadow-xs" style="background: white; border: 1px solid var(--border); max-width: 85%; border-top-left-radius: 4px;">
                    <div class="markdown-body small fw-medium" style="line-height: 1.55; white-space: pre-wrap;">${escapeHtml(answer)}</div>
                    ${sourcesHtml}
                </div>
            </div>
        `;
        chatContainer.insertAdjacentHTML('beforeend', botResponseHtml);
    } catch (err) {
        console.error('❌ Archiv Chat Fehler:', err);
        document.getElementById(botTypingId)?.remove();
        chatContainer.insertAdjacentHTML('beforeend', `
            <div class="chat-message bot-msg d-flex mb-3">
                <div class="avatar-small me-2 bg-danger text-white rounded-circle d-flex align-items-center justify-content-center" style="width: 32px; height: 32px; flex-shrink: 0;">
                    <i class="fas fa-exclamation-triangle fa-xs"></i>
                </div>
                <div class="msg-bubble p-3 rounded-4 shadow-xs border border-danger-subtle bg-danger-subtle text-danger" style="max-width: 80%; border-top-left-radius: 4px;">
                    <p class="mb-0 small fw-bold">Fehler bei der Archiv-Abfrage</p>
                    <p class="mb-0 small">${escapeHtml(err.message)}</p>
                </div>
            </div>
        `);
    } finally {
        chatContainer.scrollTop = chatContainer.scrollHeight;
        input.disabled = false;
        sendBtn.disabled = false;
        input.focus();
    }
}

// ============================================================================
// 9. HILFSFUNKTIONEN, VISION-OCR, EMBEDDINGS, SHARE-LINKS & KI-KONFIGURATION
// ============================================================================
async function computeFileSha256(file) {
    try {
        if (!file || !window.crypto?.subtle) return null;
        const buf = await file.arrayBuffer();
        const hashBuf = await window.crypto.subtle.digest('SHA-256', buf);
        return Array.from(new Uint8Array(hashBuf)).map(b => b.toString(16).padStart(2, '0')).join('');
    } catch (err) {
        console.warn('⚠️ SHA-256 konnte nicht berechnet werden:', err);
        return null;
    }
}

async function triggerArchivChunkEmbeddings(docId) {
    if (!docId || typeof apiFetch !== 'function') return;
    try {
        const res = await apiFetch('archiv', { action: 'embed_chunks' }, {
            method: 'POST',
            body: JSON.stringify({ documentId: docId })
        });
        if (!res.ok) {
            console.warn(`⚠️ Chunk-Embedding im Hintergrund HTTP ${res.status}`);
        }
    } catch (err) {
        console.warn('⚠️ Chunk-Embedding im Hintergrund übersprungen:', err);
    }
}

function blobToBase64NoPrefix(blob) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
            const raw = String(reader.result || '');
            const idx = raw.indexOf(',');
            resolve(idx !== -1 ? raw.slice(idx + 1) : raw);
        };
        reader.onerror = () => reject(new Error('Datei konnte nicht gelesen werden.'));
        reader.readAsDataURL(blob);
    });
}

const ARCHIV_BATCH_SUPPORTED_TYPES = new Set(['pdf', 'jpg', 'jpeg', 'png', 'webp']);

function getArchivBatchCandidates(scope) {
    return (archivState.documents || [])
        .filter(d => {
            if (hasArchivFulltext(d)) return false;
            const ft = String(d.file_type || 'pdf').toLowerCase();
            if (!ARCHIV_BATCH_SUPPORTED_TYPES.has(ft)) return false;
            if (scope === 'gv_1919_1949') {
                const y = Number(d.year) || 0;
                return d.visibility !== 'vorstand' && d.category === 'gv' && y >= 1919 && y <= 1949;
            }
            if (scope === 'gv_all') {
                return d.visibility !== 'vorstand' && d.category === 'gv';
            }
            if (scope === 'members_all') {
                return d.visibility !== 'vorstand';
            }
            return true;
        })
        .sort((a, b) => {
            const ya = Number(a.year) || 9999;
            const yb = Number(b.year) || 9999;
            if (ya !== yb) return ya - yb;
            return String(a.title || '').localeCompare(String(b.title || ''), 'de');
        });
}

function updateArchivBatchScopeOptions() {
    const cardEl = document.getElementById('archiv-batch-ocr-card');
    if (!cardEl) return;
    if (!canManageArchiv()) {
        cardEl.classList.add('d-none');
        return;
    }
    cardEl.classList.remove('d-none');

    const scopeEl = document.getElementById('archiv-batch-scope');
    const embedEl = document.getElementById('archiv-batch-embed');
    if (!scopeEl) return;

    const prevVal = scopeEl.value || 'gv_1919_1949';
    const scopes = [
        { val: 'gv_1919_1949', label: 'GV-Protokolle 1919–1949' },
        { val: 'gv_all', label: 'Alle offenen GV-Protokolle (1919–heute)' },
        { val: 'members_all', label: 'Alle offenen Mitglieder-Scans (PDF & Bild)' },
        { val: 'all', label: 'Alle offenen Scans inkl. Vorstand (PDF & Bild)' }
    ];

    scopeEl.innerHTML = scopes.map(s => {
        const docs = getArchivBatchCandidates(s.val);
        const pages = docs.reduce((sum, d) => sum + (Number(d.page_count) || 1), 0);
        const selected = s.val === prevVal ? 'selected' : '';
        return `<option value="${s.val}" ${selected}>${escapeHtml(s.label)} (${docs.length} Dok. • ~${pages} Seiten)</option>`;
    }).join('');
    scopeEl.disabled = archivBatchState.running;
    if (embedEl) embedEl.disabled = archivBatchState.running;
}

async function sleepArchivBatch(seconds, onTick) {
    const total = Math.max(1, Math.ceil(seconds));
    for (let rem = total; rem > 0; rem--) {
        if (archivBatchState.stopRequested) return false;
        if (typeof onTick === 'function') onTick(rem);
        await new Promise(resolve => setTimeout(resolve, 1000));
    }
    return !archivBatchState.stopRequested;
}

async function callArchivVisionOcrWithRetry(imageBase64, mimeType, options = {}) {
    const { retryOn429 = false, onStatus = null, shouldAbort = () => false } = options;
    let attempt429 = 0;
    let attempt5xx = 0;

    while (true) {
        if (shouldAbort()) {
            return { aborted: true, text: '' };
        }
        const ocrRes = await apiFetch('archiv', { action: 'vision_ocr' }, {
            method: 'POST',
            body: JSON.stringify({ imageBase64, mimeType })
        });
        const ocrData = await ocrRes.json().catch(() => null);

        if (ocrRes.ok && ocrData?.success) {
            return { aborted: false, text: String(ocrData.text || '').trim() };
        }

        if (ocrRes.status === 429 && retryOn429 && attempt429 < 12) {
            attempt429++;
            const okToContinue = await sleepArchivBatch(65, rem => {
                if (typeof onStatus === 'function') {
                    onStatus(`Rate-Limit erreicht – fahre automatisch fort in ${rem} s (Versuch ${attempt429}/12)…`);
                }
            });
            if (!okToContinue || shouldAbort()) {
                return { aborted: true, text: '' };
            }
            continue;
        }

        if (ocrRes.status >= 500 && ocrRes.status <= 504 && attempt5xx < 1) {
            attempt5xx++;
            if (typeof onStatus === 'function') {
                onStatus(`Temporärer Serverfehler (HTTP ${ocrRes.status}) – neuer Versuch in 4 s…`);
            }
            const okToContinue = await sleepArchivBatch(4);
            if (!okToContinue || shouldAbort()) {
                return { aborted: true, text: '' };
            }
            continue;
        }

        throw new Error(ocrData?.error || `Vision-OCR fehlgeschlagen (HTTP ${ocrRes.status})`);
    }
}

async function extractArchivDocVisionText(doc, options = {}) {
    const { retryOn429 = false, onStatus = null, shouldAbort = () => false } = options;
    const ft = (doc.file_type || 'pdf').toLowerCase();
    const signedUrl = await resolveArchivDocSignedUrl(doc);
    if (!signedUrl || signedUrl === '#') {
        throw new Error('Dokument-URL konnte nicht signiert werden.');
    }
    const fileRes = await fetch(signedUrl);
    if (!fileRes.ok) {
        throw new Error(`Datei konnte nicht geladen werden (HTTP ${fileRes.status})`);
    }

    const pageTexts = [];
    let totalPages = 1;
    let maxPages = 1;

    if (['jpg', 'jpeg', 'png', 'webp'].includes(ft)) {
        if (typeof onStatus === 'function') onStatus('Bild wird per KI transkribiert…');
        const blob = await fileRes.blob();
        const mimeType = ARCHIV_EXT_MIME_MAP[ft] || blob.type || 'image/jpeg';
        const imageBase64 = await blobToBase64NoPrefix(blob);
        const ocr = await callArchivVisionOcrWithRetry(imageBase64, mimeType, { retryOn429, onStatus, shouldAbort });
        if (ocr.aborted) return { text: '', totalPages: 1, maxPages: 1, aborted: true };
        if (ocr.text) pageTexts.push(ocr.text);
    } else if (ft === 'pdf') {
        if (!window.pdfjsLib && window.VendorLoader && typeof window.VendorLoader.ensurePdfJs === 'function') {
            await window.VendorLoader.ensurePdfJs();
        }
        if (!window.pdfjsLib || typeof window.pdfjsLib.getDocument !== 'function') {
            throw new Error('PDF.js ist im Browser nicht geladen.');
        }
        const buf = await fileRes.arrayBuffer();
        const pdf = await window.pdfjsLib.getDocument({ data: buf }).promise;
        totalPages = pdf.numPages || 1;
        maxPages = Math.min(totalPages, 6);
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');

        for (let p = 1; p <= maxPages; p++) {
            if (shouldAbort()) {
                return { text: '', totalPages, maxPages, aborted: true };
            }
            if (typeof onStatus === 'function') {
                onStatus(`Seite ${p}/${maxPages}`, p, maxPages);
            }
            const page = await pdf.getPage(p);
            const viewport = page.getViewport({ scale: 1.7 });
            canvas.width = Math.round(viewport.width);
            canvas.height = Math.round(viewport.height);
            await page.render({ canvasContext: ctx, viewport }).promise;

            const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
            const imageBase64 = dataUrl.split(',')[1] || '';
            const ocr = await callArchivVisionOcrWithRetry(imageBase64, 'image/jpeg', {
                retryOn429,
                onStatus: msg => {
                    if (typeof onStatus === 'function') {
                        onStatus(`Seite ${p}/${maxPages}: ${msg}`, p, maxPages);
                    }
                },
                shouldAbort
            });
            if (ocr.aborted) {
                return { text: '', totalPages, maxPages, aborted: true };
            }
            if (ocr.text) {
                pageTexts.push(maxPages > 1 ? `--- Seite ${p} ---\n${ocr.text}` : ocr.text);
            }
        }
    } else {
        throw new Error('Vision-OCR wird nur für PDF- und Bild-Scans unterstützt.');
    }

    return {
        text: pageTexts.join('\n\n').trim(),
        totalPages,
        maxPages,
        aborted: false
    };
}

function appendArchivBatchLog(type, message) {
    const now = new Date();
    let timeStr = '';
    if (window.UIFormatKit && typeof window.UIFormatKit.formatTime === 'function') {
        timeStr = window.UIFormatKit.formatTime(now, { seconds: true }) || '';
    }
    if (!timeStr) {
        timeStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}`;
    }
    archivBatchState.logs.unshift({ time: timeStr, type, message });
    if (archivBatchState.logs.length > 40) {
        archivBatchState.logs.length = 40;
    }
    renderArchivBatchProgress();
}

function renderArchivBatchProgress() {
    const wrapEl = document.getElementById('archiv-batch-progress-wrap');
    const statusEl = document.getElementById('archiv-batch-status-text');
    const counterEl = document.getElementById('archiv-batch-counter');
    const barEl = document.getElementById('archiv-batch-progress-bar');
    const statsEl = document.getElementById('archiv-batch-stats');
    const logEl = document.getElementById('archiv-batch-log');
    const startBtn = document.getElementById('archiv-batch-start-btn');
    const stopBtn = document.getElementById('archiv-batch-stop-btn');
    const scopeEl = document.getElementById('archiv-batch-scope');
    const embedEl = document.getElementById('archiv-batch-embed');

    if (startBtn) startBtn.classList.toggle('d-none', archivBatchState.running);
    if (stopBtn) stopBtn.classList.toggle('d-none', !archivBatchState.running);
    if (scopeEl) scopeEl.disabled = archivBatchState.running;
    if (embedEl) embedEl.disabled = archivBatchState.running;

    if (!wrapEl) return;
    if (archivBatchState.total === 0 && !archivBatchState.running && archivBatchState.logs.length === 0) {
        wrapEl.classList.add('d-none');
        return;
    }
    wrapEl.classList.remove('d-none');

    const pct = archivBatchState.total > 0
        ? Math.min(100, Math.round((archivBatchState.done / archivBatchState.total) * 100))
        : 0;

    if (counterEl) counterEl.textContent = `${archivBatchState.done} / ${archivBatchState.total} (${pct}%)`;
    if (barEl) {
        barEl.style.width = `${pct}%`;
        barEl.setAttribute('aria-valuenow', String(pct));
        barEl.classList.toggle('progress-bar-animated', archivBatchState.running);
        barEl.classList.toggle('bg-success', !archivBatchState.running && archivBatchState.errors === 0 && archivBatchState.done > 0);
        barEl.classList.toggle('bg-warning', archivBatchState.running || archivBatchState.errors > 0 || archivBatchState.done === 0);
    }
    if (statusEl) {
        if (archivBatchState.running) {
            const prefix = archivBatchState.stopRequested ? '⏹ Stopp angefordert – ' : '';
            statusEl.textContent = `${prefix}${archivBatchState.currentTitle}${archivBatchState.currentDetail ? ` (${archivBatchState.currentDetail})` : ''}`;
        } else {
            statusEl.textContent = archivBatchState.stopRequested ? 'Batch gestoppt' : 'Batch abgeschlossen';
        }
    }
    if (statsEl) {
        statsEl.innerHTML = `
            <span class="badge bg-success-subtle text-success border">✔ ${archivBatchState.success} gespeichert</span>
            <span class="badge bg-secondary-subtle text-dark border">⏭ ${archivBatchState.skipped} übersprungen</span>
            <span class="badge ${archivBatchState.errors > 0 ? 'bg-danger-subtle text-danger' : 'bg-light text-muted'} border">⚠ ${archivBatchState.errors} Fehler</span>
        `;
    }
    if (logEl) {
        logEl.innerHTML = archivBatchState.logs.map(entry => {
            const cls = entry.type === 'error'
                ? 'text-danger'
                : (entry.type === 'warn' ? 'text-warning-emphasis' : 'text-success');
            return `<div class="${cls}">[${escapeHtml(entry.time)}] ${escapeHtml(entry.message)}</div>`;
        }).join('');
    }
}

function stopArchivBatchOcr() {
    if (!archivBatchState.running) return;
    archivBatchState.stopRequested = true;
    renderArchivBatchProgress();
}

async function startArchivBatchOcr() {
    if (!canManageArchiv() || archivBatchState.running) return;

    const scopeEl = document.getElementById('archiv-batch-scope');
    const embedEl = document.getElementById('archiv-batch-embed');
    const scope = scopeEl?.value || 'gv_1919_1949';
    const withEmbeddings = Boolean(embedEl?.checked);
    const candidates = getArchivBatchCandidates(scope);

    if (candidates.length === 0) {
        await UIConfirmKit.alert({
            title: 'Keine offenen Scans',
            message: 'In der gewählten Auswahl sind alle unterstützten PDF- und Bild-Scans bereits transkribiert.',
            type: 'info'
        });
        return;
    }

    const totalPages = candidates.reduce((sum, d) => sum + (Number(d.page_count) || 1), 0);
    const confirmed = await UIConfirmKit.confirm({
        title: 'Batch-Transkription starten?',
        message: `Es werden ${candidates.length} offene Dokumente (ca. ${totalPages} Seiten) chronologisch per KI Vision-OCR transkribiert und sofort in Supabase gespeichert. Du kannst den Vorgang jederzeit stoppen und später fortsetzen.`,
        type: 'primary',
        confirmText: 'Jetzt starten',
        cancelText: 'Abbrechen'
    });
    if (!confirmed) return;

    archivBatchState = {
        running: true,
        stopRequested: false,
        total: candidates.length,
        done: 0,
        success: 0,
        skipped: 0,
        errors: 0,
        currentTitle: 'Starte Batch-Transkription…',
        currentDetail: '',
        logs: []
    };
    renderArchivBatchProgress();

    try {
        for (const doc of candidates) {
            if (archivBatchState.stopRequested) break;

            archivBatchState.currentTitle = `${doc.year || '–'} · ${doc.title || 'Dokument'}`;
            archivBatchState.currentDetail = 'Wird geladen…';
            renderArchivBatchProgress();

            try {
                const res = await extractArchivDocVisionText(doc, {
                    retryOn429: true,
                    shouldAbort: () => archivBatchState.stopRequested,
                    onStatus: detail => {
                        archivBatchState.currentDetail = detail;
                        renderArchivBatchProgress();
                    }
                });

                if (res.aborted || archivBatchState.stopRequested) {
                    appendArchivBatchLog('warn', `Gestoppt vor Abschluss von «${doc.title}».`);
                    break;
                }

                const text = (res.text || '').trim();
                if (text.length < 15) {
                    archivBatchState.skipped++;
                    archivBatchState.done++;
                    appendArchivBatchLog('warn', `Übersprungen (${doc.year || '–'} ${doc.title}): zu wenig Text erkannt.`);
                    continue;
                }

                archivBatchState.currentDetail = 'Speichere in Supabase…';
                renderArchivBatchProgress();

                const docDate = doc.document_date || (doc.year ? `${doc.year}-01-01` : null);
                const nowIso = new Date().toISOString();
                const headers = await getArchivAuthHeaders({ 'Prefer': 'return=representation' });
                const patchRes = await fetch(`${ARCHIV_SUPABASE_REST}/documents?id=eq.${encodeURIComponent(doc.id)}`, {
                    method: 'PATCH',
                    headers,
                    body: JSON.stringify({
                        content_text: text,
                        transcription_status: 'completed',
                        ocr_method: 'vision_ocr',
                        updated_at: nowIso
                    })
                });
                if (!patchRes.ok) {
                    throw new Error(`Speichern fehlgeschlagen (HTTP ${patchRes.status})`);
                }

                await rebuildDocumentChunksInSupabase(doc.id, doc.title, doc.category, docDate, text);
                if (withEmbeddings) {
                    await triggerArchivChunkEmbeddings(doc.id);
                }

                const idx = archivState.documents.findIndex(d => d.id === doc.id);
                if (idx !== -1) {
                    archivState.documents[idx] = {
                        ...archivState.documents[idx],
                        content_text: text,
                        content_length: text.length,
                        transcription_status: 'completed',
                        ocr_method: 'vision_ocr',
                        updated_at: nowIso,
                        _contentLoaded: true
                    };
                }

                archivBatchState.success++;
                archivBatchState.done++;
                updateArchivKpisAndBadges();
                renderArchivWerkstatt();
                appendArchivBatchLog('success', `✔ ${doc.year || '–'} ${doc.title} (${text.length.toLocaleString('de-CH')} Zeichen)`);
            } catch (docErr) {
                archivBatchState.errors++;
                archivBatchState.done++;
                console.warn('Batch-OCR Fehler bei', doc.id, doc.title, docErr);
                appendArchivBatchLog('error', `✖ ${doc.year || '–'} ${doc.title}: ${docErr.message || 'Fehler'}`);
            }

            if (!archivBatchState.stopRequested) {
                await new Promise(resolve => setTimeout(resolve, 400));
            }
        }
    } finally {
        archivBatchState.running = false;
        archivBatchState.currentDetail = '';
        renderCategoryPills();
        renderArchivExplorer();
        renderArchivWerkstatt();
        renderArchivBatchProgress();

        const msg = archivBatchState.stopRequested
            ? `Batch gestoppt: ${archivBatchState.success} Dokumente gespeichert, ${archivBatchState.errors} Fehler.`
            : `Batch abgeschlossen: ${archivBatchState.success} Dokumente transkribiert, ${archivBatchState.skipped} übersprungen, ${archivBatchState.errors} Fehler.`;
        if (archivBatchState.stopRequested && typeof showInfo === 'function') {
            showInfo(msg);
        } else if (typeof showSuccess === 'function') {
            showSuccess(msg);
        }
    }
}

async function runArchivVisionOcr(docId, btnEl) {
    if (!canManageArchiv()) return;
    const doc = archivState.documents.find(d => d.id === docId);
    if (!doc) return;

    await UIButtonKit.withLoading(btnEl, async () => {
        const res = await extractArchivDocVisionText(doc, {
            retryOn429: false,
            onStatus: (detail, p, maxPages) => {
                if (btnEl && p && maxPages) {
                    btnEl.innerHTML = `<span class="spinner-border spinner-border-sm me-1"></span> Seite ${p}/${maxPages}...`;
                }
            }
        });

        if (res.totalPages > 6 && typeof showInfo === 'function') {
            showInfo(`Hinweis: Es wurden die ersten 6 von ${res.totalPages} Seiten transkribiert.`);
        }

        const combined = (res.text || '').trim();
        if (!combined) {
            await UIConfirmKit.alert({
                title: 'Kein Text erkannt',
                message: 'Die KI konnte auf diesem Scan keinen lesbaren Text erkennen.',
                type: 'warning'
            });
            return;
        }

        const textEl = document.getElementById('archiv-edit-content');
        if (textEl) {
            const existing = textEl.value.trim();
            if (existing.length >= 15) {
                const overwrite = await UIConfirmKit.confirm({
                    title: 'Vorhandenen Text ersetzen?',
                    message: 'Im Textfeld steht bereits ein Volltext. Möchtest du ihn durch die KI-Transkription ersetzen?',
                    type: 'warning',
                    confirmText: 'Ersetzen',
                    cancelText: 'Abbrechen'
                });
                if (!overwrite) return;
            }
            textEl.value = combined;
            textEl.dataset.ocrMethod = 'vision_ocr';
            const badge = document.getElementById('archiv-edit-charcount');
            if (badge) {
                badge.className = 'badge bg-success-subtle text-success border';
                badge.textContent = `${combined.length.toLocaleString('de-CH')} Zeichen (KI-Entwurf)`;
            }
        }

        if (typeof showSuccess === 'function') {
            showSuccess('KI-Transkription fertig! Bitte prüfe den Text und klicke auf «Speichern & Indexieren».');
        }
    });
}

// --- Befristete Dokument-Freigabelinks (Migration 158 / doc-share) ---
const ARCHIV_SHARE_BASE_URL = 'https://rangliste.sportschuetzen-muhen.ch/d';
let archivShareCurrentDocId = null;

async function openArchivShareModal(docId) {
    window.ensureArchivStylesOnce();
    if (!canManageArchiv()) return;
    const doc = archivState.documents.find(d => d.id === docId);
    if (!doc) return;
    const storagePath = extractArchivStoragePath(doc);
    if (!storagePath) {
        await UIConfirmKit.alert({
            title: 'Freigabe nicht möglich',
            message: 'Für dieses Dokument ist kein gültiger Storage-Pfad hinterlegt.',
            type: 'warning'
        });
        return;
    }
    archivShareCurrentDocId = docId;

    let modalEl = document.getElementById('archiv-share-modal');
    if (!modalEl) {
        const modalHtml = `
            <div class="modal fade" id="archiv-share-modal" tabindex="-1" aria-labelledby="archiv-share-modal-title" aria-hidden="true">
                <div class="modal-dialog modal-dialog-centered modal-dialog-scrollable">
                    <div class="modal-content border-0 shadow-lg" style="border-radius: 16px;">
                        <div class="modal-header bg-light border-bottom">
                            <h5 class="modal-title fw-bold" id="archiv-share-modal-title">
                                <i class="fas fa-share-nodes text-primary me-2" aria-hidden="true"></i>Dokument befristet teilen
                            </h5>
                            <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Schliessen"></button>
                        </div>
                        <div class="modal-body p-4">
                            <p class="small text-muted mb-3">
                                Erstelle einen widerrufbaren Kurzlink für <strong id="archiv-share-doc-title"></strong>. Externe Empfänger sehen nur diese eine Datei ohne Einsicht ins restliche Archiv.
                            </p>
                            <div class="row g-2 align-items-end mb-3">
                                <div class="col-6">
                                    <label for="archiv-share-days" class="form-label small fw-bold mb-1">Gültigkeitsdauer</label>
                                    <select id="archiv-share-days" class="form-select form-select-sm">
                                        <option value="7">7 Tage</option>
                                        <option value="14" selected>14 Tage (Standard)</option>
                                        <option value="30">30 Tage</option>
                                    </select>
                                </div>
                                <div class="col-6">
                                    <button type="button" id="archiv-share-create-btn" class="btn btn-sm btn-primary w-100 rounded-pill fw-bold" onclick="createArchivShareLink(this)">
                                        <i class="fas fa-link me-1" aria-hidden="true"></i> Kurzlink erstellen
                                    </button>
                                </div>
                            </div>
                            <div id="archiv-share-result-box" class="d-none p-2.5 rounded-3 bg-success-subtle border border-success-subtle mb-3">
                                <label for="archiv-share-result-url" class="form-label small fw-bold text-success mb-1">Aktiver Freigabelink:</label>
                                <div class="input-group input-group-sm">
                                    <input type="text" id="archiv-share-result-url" class="form-control font-monospace bg-white" readonly>
                                    <button type="button" class="btn btn-success fw-semibold" onclick="copyArchivShareUrl()">
                                        <i class="fas fa-copy me-1" aria-hidden="true"></i> Kopieren
                                    </button>
                                </div>
                                <div class="small text-success mt-1" id="archiv-share-result-expiry"></div>
                            </div>
                            <div class="border-top pt-3">
                                <div class="small fw-bold text-uppercase text-muted mb-2">Aktive Freigaben für dieses Dokument</div>
                                <div id="archiv-share-links-list" class="small text-muted" role="status" aria-live="polite">Lade...</div>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        `;
        document.body.insertAdjacentHTML('beforeend', modalHtml);
        modalEl = document.getElementById('archiv-share-modal');
    }

    const titleEl = document.getElementById('archiv-share-doc-title');
    if (titleEl) titleEl.textContent = doc.title || 'Dokument';
    document.getElementById('archiv-share-result-box')?.classList.add('d-none');

    if (window.bootstrap && window.bootstrap.Modal) {
        bootstrap.Modal.getOrCreateInstance(modalEl).show();
    }
    await loadArchivShareLinks(storagePath);
}

async function loadArchivShareLinks(storagePath) {
    const listEl = document.getElementById('archiv-share-links-list');
    if (!listEl) return;
    listEl.innerHTML = `<span class="spinner-border spinner-border-sm text-primary me-1"></span> Lade aktive Links...`;
    try {
        const headers = await getArchivAuthHeaders();
        const res = await fetch(
            `${ARCHIV_SUPABASE_REST}/document_share_links?bucket=eq.club-documents&storage_path=eq.${encodeURIComponent(storagePath)}&revoked_at=is.null&order=created_at.desc&limit=10`,
            { headers }
        );
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const rows = await res.json();
        const now = Date.now();
        const activeRows = (Array.isArray(rows) ? rows : []).filter(r => !r.expires_at || new Date(r.expires_at).getTime() > now);
        if (activeRows.length === 0) {
            listEl.innerHTML = `<span class="text-muted">Aktuell keine aktiven Freigabelinks vorhanden.</span>`;
            return;
        }
        listEl.innerHTML = activeRows.map(r => {
            const shareUrl = `${ARCHIV_SHARE_BASE_URL}/${r.code}`;
            const expStr = r.expires_at ? (window.UIFormatKit?.formatDate ? window.UIFormatKit.formatDate(r.expires_at) : String(r.expires_at).slice(0, 10)) : '–';
            const hits = Number(r.access_count || 0);
            return `
                <div class="d-flex justify-content-between align-items-center p-2 mb-1.5 rounded-2 border bg-light">
                    <div class="text-truncate me-2">
                        <div class="font-monospace fw-semibold text-primary text-truncate">${escapeHtml(r.code)}</div>
                        <div class="text-muted" style="font-size: 0.72rem;">Gültig bis ${escapeHtml(expStr)} • ${hits} Abruf${hits === 1 ? '' : 'e'}</div>
                    </div>
                    <div class="btn-group btn-group-sm flex-shrink-0">
                        <button type="button" class="btn btn-outline-primary archiv-icon-btn" onclick="copyArchivShareUrl('${escapeHtml(escapeJs(shareUrl))}')" title="Link kopieren" aria-label="Freigabelink ${escapeHtml(r.code)} kopieren">
                            <i class="fas fa-copy" aria-hidden="true"></i>
                        </button>
                        <button type="button" class="btn btn-outline-danger archiv-icon-btn" onclick="revokeArchivShareLink('${escapeHtml(escapeJs(r.code))}')" title="Link sofort widerrufen" aria-label="Freigabelink ${escapeHtml(r.code)} widerrufen">
                            <i class="fas fa-ban" aria-hidden="true"></i>
                        </button>
                    </div>
                </div>
            `;
        }).join('');
    } catch (err) {
        listEl.innerHTML = `<span class="text-danger">Freigaben konnten nicht geladen werden: ${escapeHtml(err.message)}</span>`;
    }
}

async function createArchivShareLink(btnEl) {
    const doc = archivState.documents.find(d => d.id === archivShareCurrentDocId);
    if (!doc) return;
    const storagePath = extractArchivStoragePath(doc);
    if (!storagePath) return;

    await UIButtonKit.withLoading(btnEl, async () => {
        const days = parseInt(document.getElementById('archiv-share-days')?.value || '14', 10);
        const headers = await getArchivAuthHeaders();
        const res = await fetch(`${ARCHIV_SUPABASE_REST}/rpc/create_or_get_document_share_link`, {
            method: 'POST',
            headers,
            body: JSON.stringify({
                p_bucket: 'club-documents',
                p_storage_path: storagePath,
                p_filename: doc.original_filename || doc.title || 'Dokument.pdf',
                p_expires_days: isNaN(days) ? 14 : days
            })
        });
        if (!res.ok) {
            const errTxt = await res.text().catch(() => '');
            throw new Error(`Link konnte nicht erstellt werden (HTTP ${res.status})${errTxt ? `: ${errTxt.slice(0, 120)}` : ''}`);
        }
        const data = await res.json();
        const code = data?.code;
        if (!code) throw new Error('Kein Kurzlink-Code erhalten.');

        const shareUrl = `${ARCHIV_SHARE_BASE_URL}/${code}`;
        const urlInput = document.getElementById('archiv-share-result-url');
        const expEl = document.getElementById('archiv-share-result-expiry');
        const boxEl = document.getElementById('archiv-share-result-box');
        if (urlInput) urlInput.value = shareUrl;
        if (expEl && data.expires_at) {
            const expStr = window.UIFormatKit?.formatDate ? window.UIFormatKit.formatDate(data.expires_at) : String(data.expires_at).slice(0, 10);
            expEl.textContent = `Gültig bis ${expStr}.`;
        }
        if (boxEl) boxEl.classList.remove('d-none');

        await loadArchivShareLinks(storagePath);
    });
}

async function copyArchivShareUrl(explicitUrl) {
    const targetUrl = explicitUrl || document.getElementById('archiv-share-result-url')?.value || '';
    if (!targetUrl) return;
    try {
        await navigator.clipboard.writeText(targetUrl);
        if (typeof showSuccess === 'function') showSuccess('Freigabelink in die Zwischenablage kopiert!');
    } catch (_) {
        const input = document.getElementById('archiv-share-result-url');
        if (input) {
            input.select();
            document.execCommand('copy');
        }
    }
}

async function revokeArchivShareLink(code) {
    if (!code) return;
    const confirmed = await UIConfirmKit.confirm({
        title: 'Freigabelink widerrufen?',
        message: `Möchtest du den Kurzlink «${code}» sofort deaktivieren? Danach ist kein externer Zugriff mehr darüber möglich.`,
        type: 'danger',
        confirmText: 'Sofort widerrufen',
        cancelText: 'Abbrechen'
    });
    if (!confirmed) return;

    const headers = await getArchivAuthHeaders();
    const res = await fetch(`${ARCHIV_SUPABASE_REST}/rpc/revoke_document_share_link`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ p_code: code })
    });
    if (!res.ok) {
        await UIConfirmKit.alert({ title: 'Fehler', message: `Widerruf fehlgeschlagen (HTTP ${res.status}).`, type: 'danger' });
        return;
    }
    const doc = archivState.documents.find(d => d.id === archivShareCurrentDocId);
    const storagePath = extractArchivStoragePath(doc);
    if (storagePath) await loadArchivShareLinks(storagePath);
    if (typeof showSuccess === 'function') showSuccess('Freigabelink wurde widerrufen.');
}

function extractDateFromFilename(filename) {
    const dmyMatch = filename.match(/(\d{1,2})[\.\-\_](\d{1,2})[\.\-\_](\d{4})/);
    if (dmyMatch) {
        return `${dmyMatch[3]}-${dmyMatch[2].padStart(2, '0')}-${dmyMatch[1].padStart(2, '0')}`;
    }
    const ymdMatch = filename.match(/(\d{4})[\.\-\_](\d{1,2})[\.\-\_](\d{1,2})/);
    if (ymdMatch) {
        return `${ymdMatch[1]}-${ymdMatch[2].padStart(2, '0')}-${ymdMatch[3].padStart(2, '0')}`;
    }
    const ymdCompact = filename.match(/(19|20)(\d{2})(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])/);
    if (ymdCompact) {
        return `${ymdCompact[1]}${ymdCompact[2]}-${ymdCompact[3]}-${ymdCompact[4]}`;
    }
    const yearMatch = filename.match(/(?:^|[^0-9])(19\d{2}|20\d{2})(?:[^0-9]|$)/);
    if (yearMatch) {
        return `${yearMatch[1]}-01-01`;
    }
    return null;
}

function extractTextFromDocx(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = function (e) {
            if (typeof mammoth === 'undefined') {
                reject(new Error('Mammoth.js ist nicht geladen.'));
                return;
            }
            mammoth.extractRawText({ arrayBuffer: e.target.result })
                .then(result => resolve((result.value || '').trim()))
                .catch(err => reject(err));
        };
        reader.onerror = () => reject(new Error('Dateilesefehler'));
        reader.readAsArrayBuffer(file);
    });
}

async function extractTextFromPdfClient(file, maxPages = 40) {
    if (!window.pdfjsLib && window.VendorLoader && typeof window.VendorLoader.ensurePdfJs === 'function') {
        await window.VendorLoader.ensurePdfJs().catch(() => {});
    }
    if (!window.pdfjsLib || typeof window.pdfjsLib.getDocument !== 'function') {
        return '';
    }
    const buffer = await file.arrayBuffer();
    const pdf = await window.pdfjsLib.getDocument({ data: buffer }).promise;
    const pageLimit = Math.min(pdf.numPages || 0, maxPages);
    const parts = [];
    for (let i = 1; i <= pageLimit; i++) {
        const page = await pdf.getPage(i);
        const textContent = await page.getTextContent();
        const pageStr = (textContent.items || [])
            .map(item => (item && item.str ? item.str : ''))
            .join(' ')
            .replace(/\s+/g, ' ')
            .trim();
        if (pageStr) {
            parts.push(pageStr);
        }
    }
    return parts.join('\n\n').trim();
}

async function loadArchivAiConfig() {
    try {
        const headers = await getArchivAuthHeaders();
        const res = await fetch(`${ARCHIV_SUPABASE_REST}/system_app_configs?category=eq.archiv&select=key,value`, {
            headers
        });
        if (res.ok) {
            const configs = await res.json();
            if (Array.isArray(configs)) {
                configs.forEach(c => {
                    if (c.key === 'archiv_ai_model' && c.value) {
                        archivAiConfig.model = c.value;
                        localStorage.setItem('archiv_ai_model', c.value);
                    }
                    if (c.key === 'archiv_ai_endpoint' && c.value && String(c.value).startsWith('https://')) {
                        archivAiConfig.endpoint = c.value;
                        localStorage.setItem('archiv_ai_endpoint', c.value);
                    }
                });
            }
        }
    } catch (err) {
        console.warn('Archiv AI Config aus lokalem Cache verwendet:', err);
    }
    updateArchivAiHeaderBadge();
}

function updateArchivAiHeaderBadge() {
    const shortName = (archivAiConfig.model || 'qwen3.8-27b').split('/').pop();
    const badge = document.getElementById('archiv-model-badge');
    const topLabel = document.getElementById('archiv-top-model-label');
    const headerTitle = document.getElementById('archiv-ai-header-title');
    if (badge) badge.textContent = shortName;
    if (topLabel) topLabel.textContent = shortName;
    if (headerTitle) headerTitle.textContent = `Vereins-Archivar (${shortName} & Supabase Hybrid-RAG)`;
}

function openArchivAiSettingsModal() {
    window.ensureArchivStylesOnce();
    if (!canManageArchiv()) {
        if (typeof showError === 'function') showError('Du hast keine Berechtigung zum Ändern der KI-Einstellungen (archiv.manage erforderlich).');
        return;
    }
    let modalEl = document.getElementById('archiv-ai-settings-modal');
    if (!modalEl) {
        const modalHtml = `
            <div class="modal fade" id="archiv-ai-settings-modal" tabindex="-1" aria-labelledby="archiv-ai-settings-title" aria-hidden="true">
                <div class="modal-dialog modal-dialog-centered modal-dialog-scrollable">
                    <div class="modal-content border-0 shadow-lg" style="border-radius: 16px;">
                        <div class="modal-header bg-light border-bottom">
                            <h5 class="modal-title fw-bold" id="archiv-ai-settings-title">
                                <i class="fas fa-sliders-h text-primary me-2" aria-hidden="true"></i>KI-Archiv-Konfiguration
                            </h5>
                            <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Schliessen"></button>
                        </div>
                        <div class="modal-body p-4">
                            <p class="small text-muted mb-3">
                                Hier kannst du das aktive Sprachmodell und den HTTPS-Proxy anpassen. Die Authentifizierung läuft automatisch sicher über deine Supabase-Sitzung im Vereins-Worker.
                            </p>
                            <div class="mb-3">
                                <label class="form-label small fw-bold text-muted mb-1">Empfohlene Modelle (1-Klick-Schnellwahl):</label>
                                <div class="d-flex flex-wrap gap-1">
                                    <button type="button" class="btn btn-xs btn-outline-primary rounded-pill py-1 px-2.5 fs-8" onclick="applyArchivModelPreset('qwen/qwen3.8-27b')">
                                        ⚡ Qwen 3.8 27B (Groq)
                                    </button>
                                    <button type="button" class="btn btn-xs btn-outline-primary rounded-pill py-1 px-2.5 fs-8" onclick="applyArchivModelPreset('openai/gpt-oss-120b')">
                                        🧠 GPT-OSS 120B (Groq)
                                    </button>
                                </div>
                            </div>
                            <div class="mb-3">
                                <label for="archiv-cfg-model" class="form-label small fw-bold">Modell-Name (ID):</label>
                                <input type="text" class="form-control font-monospace fs-8" id="archiv-cfg-model" placeholder="z. B. qwen/qwen3.8-27b">
                            </div>
                            <div class="mb-3">
                                <label for="archiv-cfg-endpoint" class="form-label small fw-bold">API-Endpunkt (nur HTTPS, fest gepinnt):</label>
                                <input type="text" class="form-control font-monospace fs-8 bg-light text-muted" id="archiv-cfg-endpoint" readonly>
                                <div class="form-text small">
                                    Der Proxy-Endpunkt ist aus Sicherheitsgründen (SSRF-Schutz) fest im Cloudflare-Worker hinterlegt.
                                </div>
                            </div>
                        </div>
                        <div class="modal-footer bg-light border-top">
                            <button type="button" class="btn btn-sm btn-outline-secondary px-3" data-bs-dismiss="modal">Abbrechen</button>
                            <button type="button" class="btn btn-sm btn-primary px-4 fw-bold" onclick="saveArchivAiSettingsFromModal()">
                                <i class="fas fa-check me-1"></i> Speichern &amp; Aktivieren
                            </button>
                        </div>
                    </div>
                </div>
            </div>
        `;
        document.body.insertAdjacentHTML('beforeend', modalHtml);
        modalEl = document.getElementById('archiv-ai-settings-modal');
    }

    document.getElementById('archiv-cfg-model').value = archivAiConfig.model;
    document.getElementById('archiv-cfg-endpoint').value = archivAiConfig.endpoint;

    if (window.bootstrap && window.bootstrap.Modal) {
        bootstrap.Modal.getOrCreateInstance(modalEl).show();
    }
}

function applyArchivModelPreset(modelName) {
    const input = document.getElementById('archiv-cfg-model');
    if (input) input.value = modelName;
    const ep = document.getElementById('archiv-cfg-endpoint');
    if (ep && (!ep.value || !ep.value.startsWith('https://'))) {
        ep.value = 'https://homeassistant-api.dan-hunziker73.workers.dev/groq/chat/completions';
    }
}

async function saveArchivAiSettingsFromModal() {
    if (!canManageArchiv()) {
        if (typeof showError === 'function') showError('Du hast keine Berechtigung zum Speichern der KI-Einstellungen (archiv.manage erforderlich).');
        return;
    }
    const newModel = document.getElementById('archiv-cfg-model').value.trim();

    if (!newModel) {
        if (typeof showError === 'function') showError('Der Modell-Name darf nicht leer sein.');
        return;
    }

    archivAiConfig.model = newModel;
    localStorage.setItem('archiv_ai_model', newModel);
    try { localStorage.removeItem('archiv_ai_token'); } catch (_) {}

    try {
        const headers = await getArchivAuthHeaders();
        const res = await fetch(`${ARCHIV_SUPABASE_REST}/system_app_configs?key=eq.archiv_ai_model`, {
            method: 'PATCH',
            headers,
            body: JSON.stringify({ value: newModel, updated_at: new Date().toISOString() })
        });
        if (!res.ok) {
            throw new Error(`HTTP ${res.status}`);
        }
    } catch (e) {
        console.warn('Sync zu Supabase fehlgeschlagen (lokal gespeichert):', e);
    }

    updateArchivAiHeaderBadge();
    const modalEl = document.getElementById('archiv-ai-settings-modal');
    if (modalEl && window.bootstrap?.Modal) {
        bootstrap.Modal.getInstance(modalEl)?.hide();
    }
    if (typeof showSuccess === 'function') {
        showSuccess(`KI-Modell erfolgreich auf «${newModel.split('/').pop()}» aktualisiert!`);
    }
}

// Globale Exporte für HTML onclick-Handler
window.initArchiv = initArchiv;
window.switchArchivTab = switchArchivTab;
window.selectArchivCategory = selectArchivCategory;
window.handleArchivSubcatChange = handleArchivSubcatChange;
window.handleArchivDecadeChange = handleArchivDecadeChange;
window.handleArchivStatusChange = handleArchivStatusChange;
window.handleArchivSearchInput = handleArchivSearchInput;
window.clearArchivExplorerSearch = clearArchivExplorerSearch;
window.changeArchivPage = changeArchivPage;
window.resetArchivFilters = resetArchivFilters;
window.openArchivDocModal = openArchivDocModal;
window.saveArchivDocChanges = saveArchivDocChanges;
window.deleteArchivDocument = deleteArchivDocument;
window.openArchivUploadModal = openArchivUploadModal;
window.syncUploadCategoryDefaults = syncUploadCategoryDefaults;
window.handleArchivUploadFileSelect = handleArchivUploadFileSelect;
window.submitArchivUpload = submitArchivUpload;
window.refreshArchivDocuments = refreshArchivDocuments;
window.exportArchivToExcel = exportArchivToExcel;
window.setArchivAiScope = setArchivAiScope;
window.askPreset = askPreset;
window.clearChat = clearChat;
window.handleChatKey = handleChatKey;
window.sendUserMessage = sendUserMessage;
window.openArchivAiSettingsModal = openArchivAiSettingsModal;
window.applyArchivModelPreset = applyArchivModelPreset;
window.saveArchivAiSettingsFromModal = saveArchivAiSettingsFromModal;
window.runArchivVisionOcr = runArchivVisionOcr;
window.startArchivBatchOcr = startArchivBatchOcr;
window.stopArchivBatchOcr = stopArchivBatchOcr;
window.openArchivShareModal = openArchivShareModal;
window.createArchivShareLink = createArchivShareLink;
window.copyArchivShareUrl = copyArchivShareUrl;
window.revokeArchivShareLink = revokeArchivShareLink;
