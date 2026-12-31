/**
 * MEETING-RECORDER & PROTOKOLL-ASSISTENT MODULE
 * Sportschützen Muhen Portal
 *
 * Ermöglicht die robuste Audioaufnahme von Vorstandsitzungen im Browser:
 * - Mikrofon-Auswahl, Codec-Kaskade (Opus 32 kbps / Safari-MP4-Fallback)
 * - Echter Live-VU-Meter (AudioContext + AnalyserNode), Stille-Warnung & Smart Pause-Schnitt
 * - Screen Wake Lock gegen Standby während langer Sitzungen
 * - IndexedDB-Spooling (5s-Chunks), Crash-Recovery, Retry & Audio-Download-Backup
 * - Audio-Datei-Upload als Backup (bis 24 MB)
 * - Dynamische Teilnehmer- & Ressort-Matrix aus Supabase (v_board_members_public)
 * - Cloudflare Whisper AI Transkription (mit optionalem Vereins-Vokabular)
 * - Optimierter Prompt & automatische Protokollgenerierung (Gemini)
 */

const WORKER_AUDIO_BASE_URL = 'https://v1-vorstand-api.dan-hunziker73.workers.dev/?module=whisper';
const DEFAULT_WHISPER_WORKER_URL = `${WORKER_AUDIO_BASE_URL}&action=transcribe`;
const MR_IDB_NAME = 'spm_meeting_recorder_v1';
const MR_IDB_VERSION = 1;
const MR_IDB_LIVE_STORE = 'live_chunks';
const MR_IDB_PENDING_STORE = 'pending_segments';

const MR_ALLOWED_INTERVALS = [180000, 300000, 600000, 900000];
const MR_DEFAULT_INTERVAL = 300000; // 5 Minuten (Standard / Empfohlen)
const MR_TIMESLICE_MS = 5000; // 5 Sekunden Chunk-Spooling nach IndexedDB
const MR_SILENCE_RMS_THRESHOLD = 0.008;
const MR_SILENCE_WARNING_MS = 30000; // 30 Sekunden Stille -> Warnung
const MR_SMART_PAUSE_DURATION_MS = 400; // 0.4s Sprechpause für sauberen Schnitt
const MR_ROTATION_GRACE_MS = 15000; // Spätestens 15s nach Intervallende hart schneiden
const MR_MAX_AUDIO_UPLOAD_BYTES = 24 * 1024 * 1024; // 24 MB (Worker-Limit: 25 MB)
const MR_CLUB_VOCABULARY = [
    'Sportschützen Muhen',
    'Rüteli',
    'AGSV',
    'SSV',
    'ENIWA',
    'AGV',
    'Schützenstube',
    'Generalversammlung',
    'Vorstandsitzung',
    'Jahresmeisterschaft',
    'Endschiessen',
    'Traktanden'
];

function getWorkerAudioEndpoint(action = 'transcribe_gemini') {
    return `${WORKER_AUDIO_BASE_URL}&action=${encodeURIComponent(action)}`;
}

function getWhisperWorkerUrl() {
    try { localStorage.removeItem('mr_worker_url'); } catch (_) {}
    try { localStorage.setItem('portal_whisper_worker_url', DEFAULT_WHISPER_WORKER_URL); } catch (_) {}
    return DEFAULT_WHISPER_WORKER_URL;
}

function loadTranscribeEngine() {
    try {
        const val = localStorage.getItem('mr_transcribe_engine');
        if (val === 'whisper' || val === 'gemini') return val;
    } catch (_) {}
    return 'gemini';
}

function loadAllowWhisperFallback() {
    try {
        const val = localStorage.getItem('mr_whisper_fallback');
        if (val === 'false' || val === '0') return false;
    } catch (_) {}
    return true;
}

// Musterprotokoll aus Januar 2026 ausschliesslich als Stil- und Strukturvorlage
const PROTOKOLL_MUSTER = `48. Vorstandsitzung Sportschützen Muhen
Ort:\tMetzgerei Berchtold, Partyraum
Datum:\tDonnerstag, 15. Januar 2026
Uhrzeit:\t18.45 Uhr
Teilnehmer:\tDaniel Berchtold, Präsident
\tStefanie Berchtold
\tSimon Hediger
\tDaniel Hunziker
\tAndrea Rossi
\tBeat Augsburger

Traktanden
1. Begrüssung
Daniel Berchtold begrüsst die Vorstandsmitglieder zur letzten gemeinsamen Vorstandsitzung in dieser Zusammensetzung.

2. Protokoll der letzten Vorstandsitzung
Das Protokoll der letzten Sitzung vom 21.08.2025 wird unter Verdankung an den Verfasser genehmigt.

3. Wasserschaden / AGV / Schützenstube
Nach erfolgter Trocknung konnte der neue Boden in der Schützenstube und im Büro verlegt werden. Die Besichtigung von Herrn Ly von der Aarg. Gebäudeversicherung hat ergeben, dass sie nur Kosten für effektive Prävention finanziell unterstützen werden. Die bei Burgherr Garten AG eingeholte Offerte für das Erstellen von Ablaufrinnen bringe demzufolge keine Prävention. Bei einer Erstellung dieser Rillen würden deshalb keine Kosten übernommen.
Das Problem bestehe im Bereich vom Parkplatz. Dessen Neigung zur Eingangstüre hin führe zu diesen Wasserschäden. Einen effektiv wirksamen Hochwasserschutz würde eine wasserdichte Türe bringen. Die Kosten sind jedoch enorm hoch und es ist nicht erwiesen, ob sich das Wasser nicht neben der Eingangstüre einen Weg ins Innere suchen und finden würde. Als Alternative schlägt Herr Ly vor, rund um die Eingangstüre einen rund 20 cm hohen Aufbau zu erstellen. Die darin eingebaute Klappe würde bei Starkregen schliessen und somit einen Wassereintritt im Türbereich verhindern. Es besteht jedoch dasselbe Problem wie bei der wasserdichten Türe. Es gibt keine Garantie, dass das Wasser nicht neben der Türe eindringen.
Der Vorstand ist sich einig, dass beide Vorschläge für uns nicht in Frage kommen. Sei es wegen der hohen Kosten der Türe oder wegen der nicht rollstuhlgängigen Erhöhung im Türbereich. Es ist wichtig, dass der Abfluss unter dem Gitterrost vor der Eingangstüre immer frei ist und nicht von Blättern verstopft wird. Das Problem mit dem sehr hohen Gewicht des aktuellen Rostes liesse sich mit einem neuen, viel leichteren Kunststoff-Rost lösen. Simon Hediger wird sich um eine Offerte/Anfrage kümmern.
Daniel Hunziker wird beim AGV, Herrn Ly, nachfragen, bei welcher max. Höhe des Wasserstandes die Situation kritisch würde. Vorderhand werden wir versuchen, künftige Wasserschäden mit dieser Methode zu verhindern.
Daniel Berchtold informiert, dass das Departement Bau, Verkehr und Umwelt, Abteilung Energie, Aarau, während den Bauarbeiten an der Gasleitung (Januar und Februar 2026) einen Baucontainer sowie ein Toi-Toi auf unserem Parkplatz aufstellen würde. Als Entschädigung werden einmalig CHF 1'000 vergütet. Der Vorstand kann diesem Gesuch zustimmen. Daniel Berchtold wird unsere Zustimmung entsprechend zurückmelden. und ausserdem noch fragen, ob der Ersatz des gefällten Baumes finanziell entschädigt wird.

4. Entwässerung ENIWA
Mit der ENIWA wurde seinerzeit ein Vertrag für die Kostenbeteiligung am Unterhalt und Reinigung der Entwässerungsleitung ausgehandelt. Dieser Vertrag muss nun neu ausgehandelt werden. Es ist wiederum eine Einmalentschädigung für die nächsten 25 Jahre vorgesehen. Aufgrund der bisher angefallenen Kosten wird eine einmalige Entschädigung in der Höhe von CHF 11’250-CHF 15'000 vorgeschlagen. Daniel Berchtold wird die ENIWA entsprechend informieren und unseren Vorschlag weiterleiten.

5. Empfang Eidg. Schützenfest Chur 2026
Das ESF 2026 in Chur wird lediglich von 7 Sportschützen besucht. Der Empfang der Sportschützen durch die anderen Dorfvereine würde am Sonntag, 23.08.2026 stattfinden. An diesem Sonntag findet im Rüteli ebenso der kantonale Jugendtag statt. Nach kurzer Diskussion ist man sich im Vorstand einig, auf den Empfang durch die Dorfvereine zu verzichten. Einerseits wegen der geringen Beteiligung am ESF und andererseits wegen des gleichzeitig stattfindenden Jugendtages. Daniel Berchtold wird den Vorstandsentscheid dem zuständigen Verein der Dorfvereine mitteilen.

6. Aargauer Meisterschaft 50m
So wie es aktuell aussieht, wird die Schiessanlage Rüteli in Muhen nicht mehr für die Durchführung der AG-Meisterschaft in Betracht gezogen. Während des Umbaus der Schiessanlage in der RSA Lostorf, Buchs, wurde noch davon ausgegangen, dass die AG-Meisterschaften abwechslungsweise in Buchs und in Muhen durchgeführt werden. Dem ist scheinbar nicht mehr so. Die Meisterschaft wird jedes Jahr nach Buchs vergeben. Der Vorstand nimmt dies zur Kenntnis.
Andrea Rossi teilt mit, dass die Entschädigungsvereinbarung zwischen AGSV und Sportschützen Muhen für die Benützung der Schiessanlage G-50m angepasst wird. Der Präsident und der Kassier unterschreiben den neu aufgesetzten Vertrag. Andrea Rossi wird diesen an die richtige Stelle weiterleiten.

7. Generalversammlung
Der Vorstand bespricht die einzelnen Traktanden der Generalversammlung. Die Reihenfolge ist gegenüber den Vorjahren unverändert.
1. Begrüssung
2. Wahl Stimmenzähler
3. Wahl Tagespräsident
4. Protokoll der letzten GV
5. Mutationen
6. Jahresbericht des Präsidenten
7. Jahresbericht des Jungschützenleiters
8. Jahresrechnung
9. Revisorenbericht
10. Budget
11. Jahresbeitrag
12. Wahlen (12.1 Vorstand, 12.2 Präsident, 12.3 Revisoren, 12.4 Fähnrich)
13. Tätigkeitsprogramm und Beschlussfassung Jahresmeisterschaft
14. Ehrungen
15. Anträge
16. Mitteilungen/Diverses

8. Diverses und Umfrage
Simon Hediger teilt mit, dass er diverse Vereinsbekleidung an die GV mitnehmen wird, welche vor Ort probiert und bestellt werden kann.
Andrea Rossi informiert, dass die Firma CMA Trading GmbH (Christian Matter) für den Schulsport in der Saison 2025 sämtliche Munition für Luftgewehr und Kleinkaliber gesponsert hat. Der Vorstand beschliesst, Christian Matter als Dank eine Speckseite zu schenken. Daniel Berchtold wird diese besorgen.
Beat Augsburger teilt mit, dass der AGSV eine Halle in der Grösse von 500-600 m2 kaufen möchte. Die Halle würde für das kantonale Leistungszentrum zur Indoor-Anlage 10m umgebaut. Die Halle müsste eine Breite von rund 35m aufweisen. Infos und Angebote können an Andrea Rossi weitergeleitet werden.
Daniel Berchtold möchte die Ordner der «alten»-Vorstandsprotokolle sowie Ordner mit alten Zeitungsberichten irgendwo unterbringen können. Der Vorstand ist sich einig, dass die Ordner VS-Protokoll im Archivschrank der Gemeinde deponiert werden. Die alten Zeitungsberichte können gelegentlich eingescannt und auf unserer Webseite hochgeladen werden.
Der Vorstand beschliesst das Menü für die Generalversammlung. Es gibt Ungarisch-Gulasch, Spätzli und Salat. Andrea Rossi wird Marco Fischer fragen, ob er wiederum Crèmeschnitten mitbringen könnte. Daniel Hunziker wird Uschi und Hans-Ruedi einladen und ein Geschenk besorgen.
Die nächste Vorstandsitzung findet am 12.03.2026, 19.00 Uhr, im Vorfeld der Generalversammlung statt.

Aufgaben:
Offerte für Kunststoff-Bodenrost einholen - Simon Hediger
Donatiello Stefano fragen Datum Freundschaftsschiessen - Simon Hediger
Vereinskleidung an GV mitnehmen - Simon Hediger
Anfrage max. Höhe Wasserstand bei AGV - Daniel Hunziker
Uschi und Hans-Ruedi einladen und Geschenk besorgen - Daniel Hunziker
Rückmeldung Einverständnis Entschädigung BVU (1'000) - Daniel Berchtold
Entschädigung für den Ersatz des gefällten Baumes - Daniel Berchtold
Vorschlag Kostenbeteiligung ENIWA - Daniel Berchtold
Verzicht Empfang ESF Chur - Daniel Berchtold
Willi Huwyler fragen für Amt als Tagespräsident - Daniel Berchtold
Speckseite für Christian Matter - Daniel Berchtold
Weiterleitung Entschädigungsvereinbarung AGSV/Muhen - Andrea Rossi
Marco Fischer für Crèmeschnitten fragen - Andrea Rossi

Sportschützen Muhen
Der Aktuar:
Beat Augsburger`;

// Globale Variablen für Audio-Aufnahme & Status
let mrMediaRecorder = null;
let mrActiveStream = null;
let mrActiveMimeType = 'audio/webm;codecs=opus';
let mrRecordingTimer = null;
let mrStartTime = 0;
let mrElapsedTime = 0; // in Sekunden
let mrTranscripts = []; // Array von { segmentNumber, timeStr, text }
let mrSelectedInterval = MR_DEFAULT_INTERVAL;
let mrSelectedEngine = loadTranscribeEngine();
let mrAllowWhisperFallback = loadAllowWhisperFallback();
let mrLastSpeakerSnapshot = null; // 1-Schritt-Undo für Human-in-the-Loop Sprecher-Zuweisung
let mrIntervalTimer = null;

let mrAudioChunks = []; // In-Memory Backup des aktuellen Segments (parallel zu IndexedDB)
let mrIsRecordingActive = false;
let mrIsRotating = false; // Verhindert doppeltes Auslösen von stop() während Segmentwechsel
let mrPendingRotationSince = null; // Zeitstempel ab wann Smart Pause-Schnitt gewünscht ist
let mrSegmentCounter = 0;
let mrLogs = [];

// Audio-Metering (Live-VU-Meter & Stille-Erkennung)
let mrAudioContext = null;
let mrAnalyserNode = null;
let mrMeterRafId = null;
let mrLastSoundAt = 0;
let mrSilenceSince = null;
let mrSilenceWarningLogged = false;
let mrDeviceChangeBound = false;

// Screen Wake Lock
let mrWakeLock = null;
let mrVisibilityHandlerAttached = false;

// IndexedDB-Pending-State im RAM gespiegelt für UI
let mrPendingSegments = [];

// FIXE VORSTANDS- & SPRECHER-STRUKTUR (Initiales Fallback ohne statische SSV-Personennummern; Abgleich erfolgt live aus v_board_members_public)
const DEFAULT_SPEAKERS = [
    { id: 'speaker_1', person_number: null, name: 'Simon Hediger', role: 'Präsident', department: 'Vereinsleitung, Sitzungsführung, Behörden, Schützenstube', present: true, isGuest: false },
    { id: 'speaker_2', person_number: null, name: 'Daniel Hunziker', role: 'Vizepräsident & Kassier', department: 'Finanzen, Buchhaltung, IT & Digitales, AGV-Versicherung', present: true, isGuest: false },
    { id: 'speaker_3', person_number: null, name: 'Andrea Rossi', role: 'Juniorenleiter Gewehr 50 m', department: 'Nachwuchsförderung, Schulsport, AGSV-Vereinbarungen', present: true, isGuest: false },
    { id: 'speaker_4', person_number: null, name: 'Marco Fischer', role: 'Schützenmeister Gewehr 50m', department: 'Schiessbetrieb 50m, Wettkämpfe, Stand', present: true, isGuest: false },
    { id: 'speaker_5', person_number: null, name: 'Olivia Rossi', role: 'Schützenmeister Gewehr 50m', department: 'Schiessbetrieb 50m, Wettkämpfe, Gruppen', present: true, isGuest: false },
    { id: 'speaker_6', person_number: null, name: 'Beat Augsburger', role: 'Mitgliederverwalter', department: 'Mitgliederadministration, Protokoll, SSV-Meldungen', present: true, isGuest: false },
    { id: 'speaker_7', person_number: null, name: 'Nicole Zurbriggen', role: 'Vorstandsmitglied', department: 'Allgemeine Vorstandsthemen, Vereinsanlässe', present: true, isGuest: false }
];

// =========================================================================
// INDEXEDDB HELPER (Chunk-Spooling & Retry-Queue)
// =========================================================================
const MRIndexedDB = {
    _dbPromise: null,

    isSupported() {
        return typeof indexedDB !== 'undefined' && indexedDB !== null;
    },

    open() {
        if (!this.isSupported()) {
            return Promise.reject(new Error('IndexedDB wird in diesem Browser nicht unterstützt.'));
        }
        if (this._dbPromise) return this._dbPromise;

        this._dbPromise = new Promise((resolve, reject) => {
            const req = indexedDB.open(MR_IDB_NAME, MR_IDB_VERSION);
            req.onupgradeneeded = (event) => {
                const db = event.target.result;
                if (!db.objectStoreNames.contains(MR_IDB_LIVE_STORE)) {
                    const liveStore = db.createObjectStore(MR_IDB_LIVE_STORE, { keyPath: 'id', autoIncrement: true });
                    liveStore.createIndex('by_segment', 'segmentNumber', { unique: false });
                }
                if (!db.objectStoreNames.contains(MR_IDB_PENDING_STORE)) {
                    db.createObjectStore(MR_IDB_PENDING_STORE, { keyPath: 'segmentNumber' });
                }
            };
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => {
                this._dbPromise = null;
                reject(req.error || new Error('IndexedDB konnte nicht geöffnet werden.'));
            };
            req.onblocked = () => {
                console.warn('[MeetingRecorder] IndexedDB Upgrade blockiert.');
            };
        });
        return this._dbPromise;
    },

    async appendLiveChunk(segmentNumber, blob, mimeType) {
        if (!this.isSupported() || !blob || blob.size === 0) return;
        const db = await this.open();
        return new Promise((resolve, reject) => {
            const tx = db.transaction(MR_IDB_LIVE_STORE, 'readwrite');
            tx.objectStore(MR_IDB_LIVE_STORE).add({
                segmentNumber,
                blob,
                mimeType: mimeType || blob.type || 'audio/webm',
                createdAt: new Date().toISOString()
            });
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error);
        });
    },

    async getAllLiveChunks() {
        if (!this.isSupported()) return [];
        const db = await this.open();
        return new Promise((resolve, reject) => {
            const tx = db.transaction(MR_IDB_LIVE_STORE, 'readonly');
            const req = tx.objectStore(MR_IDB_LIVE_STORE).getAll();
            req.onsuccess = () => resolve(req.result || []);
            req.onerror = () => reject(req.error);
        });
    },

    async clearLiveChunksForSegment(segmentNumber) {
        if (!this.isSupported()) return;
        const db = await this.open();
        return new Promise((resolve, reject) => {
            const tx = db.transaction(MR_IDB_LIVE_STORE, 'readwrite');
            const store = tx.objectStore(MR_IDB_LIVE_STORE);
            const idx = store.index('by_segment');
            const req = idx.openKeyCursor(IDBKeyRange.only(segmentNumber));
            req.onsuccess = (event) => {
                const cursor = event.target.result;
                if (cursor) {
                    store.delete(cursor.primaryKey);
                    cursor.continue();
                }
            };
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error);
        });
    },

    async clearAllLiveChunks() {
        if (!this.isSupported()) return;
        const db = await this.open();
        return new Promise((resolve, reject) => {
            const tx = db.transaction(MR_IDB_LIVE_STORE, 'readwrite');
            tx.objectStore(MR_IDB_LIVE_STORE).clear();
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error);
        });
    },

    async savePendingSegment(entry) {
        if (!this.isSupported()) return;
        const db = await this.open();
        return new Promise((resolve, reject) => {
            const tx = db.transaction(MR_IDB_PENDING_STORE, 'readwrite');
            tx.objectStore(MR_IDB_PENDING_STORE).put(entry);
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error);
        });
    },

    async getAllPendingSegments() {
        if (!this.isSupported()) return [];
        const db = await this.open();
        return new Promise((resolve, reject) => {
            const tx = db.transaction(MR_IDB_PENDING_STORE, 'readonly');
            const req = tx.objectStore(MR_IDB_PENDING_STORE).getAll();
            req.onsuccess = () => {
                const list = req.result || [];
                list.sort((a, b) => (a.segmentNumber || 0) - (b.segmentNumber || 0));
                resolve(list);
            };
            req.onerror = () => reject(req.error);
        });
    },

    async getPendingSegment(segmentNumber) {
        if (!this.isSupported()) return null;
        const db = await this.open();
        return new Promise((resolve, reject) => {
            const tx = db.transaction(MR_IDB_PENDING_STORE, 'readonly');
            const req = tx.objectStore(MR_IDB_PENDING_STORE).get(segmentNumber);
            req.onsuccess = () => resolve(req.result || null);
            req.onerror = () => reject(req.error);
        });
    },

    async deletePendingSegment(segmentNumber) {
        if (!this.isSupported()) return;
        const db = await this.open();
        return new Promise((resolve, reject) => {
            const tx = db.transaction(MR_IDB_PENDING_STORE, 'readwrite');
            tx.objectStore(MR_IDB_PENDING_STORE).delete(segmentNumber);
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error);
        });
    },

    async clearAllPendingSegments() {
        if (!this.isSupported()) return;
        const db = await this.open();
        return new Promise((resolve, reject) => {
            const tx = db.transaction(MR_IDB_PENDING_STORE, 'readwrite');
            tx.objectStore(MR_IDB_PENDING_STORE).clear();
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error);
        });
    }
};

// =========================================================================
// CODEC-, PERMISSION- & FORMAT-HELPER
// =========================================================================
function getSupportedAudioMimeType() {
    if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
        return '';
    }
    const candidates = [
        'audio/webm;codecs=opus',
        'audio/mp4;codecs=mp4a.40.2',
        'audio/mp4',
        'audio/ogg;codecs=opus'
    ];
    for (const mimeType of candidates) {
        try {
            if (MediaRecorder.isTypeSupported(mimeType)) {
                return mimeType;
            }
        } catch (_) {}
    }
    return '';
}

function getAudioFileExtension(mimeType) {
    const t = String(mimeType || '').toLowerCase();
    if (t.includes('mp4') || t.includes('m4a') || t.includes('aac')) return 'm4a';
    if (t.includes('ogg')) return 'ogg';
    if (t.includes('mpeg') || t.includes('mp3')) return 'mp3';
    if (t.includes('wav')) return 'wav';
    if (t.includes('flac')) return 'flac';
    return 'webm';
}

function formatBytes(bytes) {
    const b = Number(bytes) || 0;
    if (b >= 1024 * 1024) return `${(b / (1024 * 1024)).toFixed(2)} MB`;
    if (b >= 1024) return `${Math.round(b / 1024)} KB`;
    return `${b} B`;
}

function canManageMeetings() {
    if (typeof window.Perms !== 'undefined' && typeof window.Perms.isLoaded === 'function' && window.Perms.isLoaded()) {
        return window.Perms.has('meeting.manage');
    }
    return true;
}

function applyReadOnlyUiState() {
    const isReadOnly = !canManageMeetings();
    const banner = document.getElementById('mr-readonly-banner');
    if (banner) {
        banner.classList.toggle('d-none', !isReadOnly);
    }

    const disableIds = [
        'mr-start-btn',
        'mr-reset-btn',
        'mr-upload-audio-btn',
        'mr-audio-upload-input',
        'mr-generate-protocol-btn',
        'mr-add-guest-btn',
        'mr-reset-speakers-btn',
        'mr-mic-select',
        'mr-refresh-mics-btn',
        'mr-test-audio-model-btn',
        'mr-engine-select',
        'mr-whisper-fallback-check'
    ];
    disableIds.forEach(id => {
        const el = document.getElementById(id);
        if (!el) return;
        if (id === 'mr-start-btn' && mrIsRecordingActive) return;
        el.disabled = isReadOnly;
    });
}

// =========================================================================
// TRANSKRIPT-NORMALISIERUNG & SORTIERUNG (abwärtskompatibel)
// =========================================================================
function normalizeTranscriptEntry(entry, fallbackIndex) {
    if (entry && typeof entry === 'object' && typeof entry.text === 'string') {
        const segNum = parseInt(entry.segmentNumber, 10);
        return {
            segmentNumber: Number.isFinite(segNum) && segNum > 0 ? segNum : (fallbackIndex + 1),
            timeStr: entry.timeStr || '',
            text: entry.text.trim()
        };
    }
    if (typeof entry === 'string') {
        const trimmed = entry.trim();
        const headerMatch = /^---\s*Segment\s+(\d+)\s*(?:\(([^)]*?)\s*(?:Uhr)?\))?\s*---\s*\n?([\s\S]*)$/i.exec(trimmed);
        if (headerMatch) {
            return {
                segmentNumber: parseInt(headerMatch[1], 10) || (fallbackIndex + 1),
                timeStr: (headerMatch[2] || '').replace(/\s*Uhr$/i, '').trim(),
                text: (headerMatch[3] || '').trim()
            };
        }
        return {
            segmentNumber: fallbackIndex + 1,
            timeStr: '',
            text: trimmed
        };
    }
    return null;
}

function loadTranscriptsFromStorage() {
    const saved = localStorage.getItem('mr_active_transcripts');
    if (!saved) return [];
    try {
        const parsed = JSON.parse(saved);
        if (!Array.isArray(parsed)) return [];
        const map = new Map();
        parsed.forEach((item, idx) => {
            const norm = normalizeTranscriptEntry(item, idx);
            if (norm && norm.text) {
                map.set(norm.segmentNumber, norm);
            }
        });
        return Array.from(map.values()).sort((a, b) => a.segmentNumber - b.segmentNumber);
    } catch (e) {
        console.error('Fehler beim Laden von mr_active_transcripts:', e);
        return [];
    }
}

function saveTranscriptsToStorage() {
    mrTranscripts.sort((a, b) => a.segmentNumber - b.segmentNumber);
    localStorage.setItem('mr_active_transcripts', JSON.stringify(mrTranscripts));
}

function upsertTranscriptSegment(segmentNumber, text, timeStr) {
    const cleanText = String(text || '').trim();
    if (!cleanText) return;
    const entry = {
        segmentNumber: parseInt(segmentNumber, 10) || 1,
        timeStr: timeStr || new Date().toLocaleTimeString('de-CH', { hour: '2-digit', minute: '2-digit' }),
        text: cleanText
    };
    const existingIdx = mrTranscripts.findIndex(item => item.segmentNumber === entry.segmentNumber);
    if (existingIdx >= 0) {
        mrTranscripts[existingIdx] = entry;
    } else {
        mrTranscripts.push(entry);
    }
    saveTranscriptsToStorage();
}

function getFormattedTranscriptText() {
    if (!mrTranscripts.length) return '';
    const sorted = [...mrTranscripts].sort((a, b) => a.segmentNumber - b.segmentNumber);
    return sorted.map(seg => {
        const timePart = seg.timeStr ? ` (${seg.timeStr} Uhr)` : '';
        return `--- Segment ${seg.segmentNumber}${timePart} ---\n${seg.text}`;
    }).join('\n\n');
}

function getNextSegmentNumber() {
    let maxNum = 0;
    mrTranscripts.forEach(t => {
        if ((t.segmentNumber || 0) > maxNum) maxNum = t.segmentNumber;
    });
    mrPendingSegments.forEach(p => {
        if ((p.segmentNumber || 0) > maxNum) maxNum = p.segmentNumber;
    });
    if (mrSegmentCounter > maxNum) maxNum = mrSegmentCounter;
    return maxNum + 1;
}

// =========================================================================
// TEILNEHMER & VORSTANDSMITGLIEDER
// =========================================================================
function getDefaultDepartmentForRole(roleTitle) {
    const title = (roleTitle || '').toLowerCase();
    if (title.includes('präsident') && !title.includes('vize')) {
        return 'Vereinsleitung, Sitzungsführung, Behörden, Schützenstube';
    }
    if (title.includes('kassier') || title.includes('finanz')) {
        return 'Finanzen, Buchhaltung, Kasse, Rechnungen, AGV-Versicherung';
    }
    if (title.includes('junioren') || title.includes('nachwuchs')) {
        return 'Nachwuchsförderung, Schulsport, AGSV-Vereinbarungen';
    }
    if (title.includes('schützenmeister') || title.includes('schuetzenmeister')) {
        return 'Schiessbetrieb 50m, Wettkämpfe, Gruppenmeisterschaft, Stand';
    }
    if (title.includes('mitgliederverwalter') || title.includes('aktuar')) {
        return 'Mitgliederadministration, Protokoll, SSV-Meldungen';
    }
    if (title.includes('vize')) {
        return 'Stellvertretung Präsidium, IT & Digitales, Buchhaltung';
    }
    return 'Allgemeine Vorstandsthemen, Vereinsanlässe';
}

function loadSpeakers() {
    const saved = localStorage.getItem('mr_speakers');
    if (saved) {
        try {
            const parsed = JSON.parse(saved);
            if (Array.isArray(parsed) && parsed.length > 0) return parsed;
        } catch (e) {
            console.error('Fehler beim Laden von mr_speakers:', e);
        }
    }
    return JSON.parse(JSON.stringify(DEFAULT_SPEAKERS));
}

function saveSpeakers(speakers) {
    localStorage.setItem('mr_speakers', JSON.stringify(speakers));
}

function resolveSecretaryName(presentSpeakers) {
    const match = (presentSpeakers || []).find(s => {
        const r = String(s.role || '').toLowerCase();
        const d = String(s.department || '').toLowerCase();
        return r.includes('aktuar') || r.includes('protokoll') || r.includes('mitgliederverwalter') || d.includes('protokoll');
    });
    return match ? match.name : '[Name Aktuar]';
}

function buildWhisperInitialPrompt() {
    const presentNames = loadSpeakers()
        .filter(s => s.present && s.name)
        .map(s => s.name.trim());
    const terms = [...new Set([...MR_CLUB_VOCABULARY, ...presentNames])];
    return terms.join(', ').slice(0, 500);
}

// Aktive Vorstandsmitglieder direkt aus der Supabase-Datenbank (v_board_members_public) synchronisieren
async function syncBoardMembersFromDb(forceNotify = false) {
    const supa = typeof window.getSupabaseClient === 'function' ? window.getSupabaseClient() : null;
    if (!supa) {
        if (forceNotify) showToast('Supabase-Client nicht verfügbar.', 'warning');
        return;
    }

    try {
        const { data, error } = await supa
            .from('v_board_members_public')
            .select('person_number, first_name, last_name, role_title, avatar_url, sort_order')
            .order('sort_order', { ascending: true })
            .order('last_name', { ascending: true });

        if (error) {
            console.warn('⚠️ Fehler beim Laden von v_board_members_public:', error);
            if (forceNotify) showToast('Fehler beim Laden der Vorstandsmitglieder aus der Datenbank.', 'danger');
            return;
        }

        if (!data || data.length === 0) {
            console.warn('⚠️ Keine aktiven Vorstandsmitglieder in v_board_members_public gefunden.');
            return;
        }

        const currentSpeakers = loadSpeakers();
        const existingMap = new Map();
        const guests = [];

        currentSpeakers.forEach(s => {
            if (s.isGuest) {
                guests.push(s);
            } else {
                const key = s.person_number ? String(s.person_number) : String(s.name || '').toLowerCase().trim();
                existingMap.set(key, s);
            }
        });

        const updatedBoardMembers = data.map(row => {
            const pnKey = String(row.person_number);
            const nameKey = `${row.first_name} ${row.last_name}`.toLowerCase().trim();
            const existing = existingMap.get(pnKey) || existingMap.get(nameKey);

            return {
                id: 'm_' + row.person_number,
                person_number: row.person_number,
                name: `${row.first_name} ${row.last_name}`,
                role: row.role_title || 'Vorstandsmitglied',
                department: existing ? existing.department : getDefaultDepartmentForRole(row.role_title),
                present: existing ? existing.present : true,
                avatar_url: row.avatar_url || null,
                isGuest: false,
                fromDb: true
            };
        });

        const mergedList = [...updatedBoardMembers, ...guests];
        saveSpeakers(mergedList);
        renderSpeakersList();
        updateTranscriptDisplay();

        if (forceNotify) {
            showToast(`${updatedBoardMembers.length} aktive Vorstandsmitglieder aus der Datenbank synchronisiert.`, 'success');
        }
    } catch (err) {
        console.error('Fehler bei syncBoardMembersFromDb:', err);
        if (forceNotify) showToast('Verbindungsfehler beim Laden der Vorstandsmitglieder.', 'danger');
    }
}

// =========================================================================
// SESSION-METADATEN & VERLUSTSCHUTZ
// =========================================================================
function getSessionMeta() {
    const saved = localStorage.getItem('mr_session_meta');
    if (saved) {
        try {
            return JSON.parse(saved);
        } catch (_) {}
    }
    return {
        startedAt: null,
        lastRecordedAt: null,
        totalElapsedSeconds: 0,
        segmentCount: 0
    };
}

function saveSessionMeta(meta) {
    localStorage.setItem('mr_session_meta', JSON.stringify(meta));
}

function clearSessionMeta() {
    localStorage.removeItem('mr_session_meta');
}

function handleBeforeUnload(e) {
    if (mrIsRecordingActive) {
        e.preventDefault();
        e.returnValue = 'Eine Sprachaufnahme läuft aktuell. Wenn du die Seite verlässt, wird die Aufnahme unterbrochen.';
        return e.returnValue;
    }
}

// =========================================================================
// SCREEN WAKE LOCK API
// =========================================================================
function updateWakeLockBadge(active) {
    const badge = document.getElementById('mr-wakelock-badge');
    if (!badge) return;
    if (active) {
        badge.classList.remove('d-none');
    } else {
        badge.classList.add('d-none');
    }
}

async function handleVisibilityChange() {
    if (mrIsRecordingActive && document.visibilityState === 'visible') {
        await requestWakeLock();
    }
}

async function requestWakeLock() {
    if (!('wakeLock' in navigator) || !navigator.wakeLock || typeof navigator.wakeLock.request !== 'function') {
        return;
    }
    try {
        if (mrWakeLock && !mrWakeLock.released) {
            updateWakeLockBadge(true);
            return;
        }
        mrWakeLock = await navigator.wakeLock.request('screen');
        updateWakeLockBadge(true);
        mrWakeLock.addEventListener('release', () => {
            if (!mrIsRecordingActive) {
                updateWakeLockBadge(false);
            }
        });
        if (!mrVisibilityHandlerAttached) {
            document.addEventListener('visibilitychange', handleVisibilityChange);
            mrVisibilityHandlerAttached = true;
        }
    } catch (err) {
        updateWakeLockBadge(false);
        logToConsole(`Bildschirm-Wachhaltung nicht verfügbar: ${err.message}`, 'warning');
    }
}

async function releaseWakeLock() {
    if (mrVisibilityHandlerAttached) {
        document.removeEventListener('visibilitychange', handleVisibilityChange);
        mrVisibilityHandlerAttached = false;
    }
    if (mrWakeLock) {
        try {
            await mrWakeLock.release();
        } catch (_) {}
        mrWakeLock = null;
    }
    updateWakeLockBadge(false);
}

// =========================================================================
// MIKROFON-GERÄTELISTE
// =========================================================================
async function populateMicrophoneList(selectedIdOverride) {
    const selectEl = document.getElementById('mr-mic-select');
    if (!selectEl) return;

    if (!navigator.mediaDevices || typeof navigator.mediaDevices.enumerateDevices !== 'function') {
        selectEl.innerHTML = '<option value="">Standard-Mikrofon (Geräteauswahl nicht unterstützt)</option>';
        return;
    }

    try {
        const devices = await navigator.mediaDevices.enumerateDevices();
        const audioInputs = devices.filter(d => d.kind === 'audioinput');
        const savedId = selectedIdOverride !== undefined ? selectedIdOverride : (localStorage.getItem('mr_mic_device_id') || '');

        let html = '<option value="">Standard-Mikrofon</option>';
        let savedStillExists = savedId === '';

        audioInputs.forEach((device, idx) => {
            const label = device.label || `Mikrofon ${idx + 1} (Name nach Freigabe sichtbar)`;
            const isSelected = savedId && device.deviceId === savedId;
            if (isSelected) savedStillExists = true;
            html += `<option value="${escapeHtml(device.deviceId)}" ${isSelected ? 'selected' : ''}>${escapeHtml(label)}</option>`;
        });

        selectEl.innerHTML = html;
        if (!savedStillExists) {
            selectEl.value = '';
        }
    } catch (err) {
        console.warn('[MeetingRecorder] enumerateDevices fehlgeschlagen:', err);
    }
}

function bindDeviceChangeListener() {
    if (mrDeviceChangeBound || !navigator.mediaDevices || typeof navigator.mediaDevices.addEventListener !== 'function') {
        return;
    }
    navigator.mediaDevices.addEventListener('devicechange', () => {
        populateMicrophoneList();
    });
    mrDeviceChangeBound = true;
}

// =========================================================================
// LIVE-VU-METER (AudioContext + AnalyserNode), STILLE-WARNUNG & SMART PAUSE
// =========================================================================
function updateAudioLevelBadge(state, text) {
    const badge = document.getElementById('mr-audio-level-badge');
    if (!badge) return;
    badge.className = 'badge rounded-pill mt-2 px-3 py-1 fw-semibold ';
    if (state === 'ok') {
        badge.className += 'bg-success-subtle text-success border border-success-subtle';
    } else if (state === 'warn') {
        badge.className += 'bg-warning-subtle text-warning-emphasis border border-warning-subtle';
    } else if (state === 'danger') {
        badge.className += 'bg-danger-subtle text-danger border border-danger-subtle';
    } else {
        badge.className += 'bg-light text-muted border';
    }
    badge.textContent = text;
}

function setWaveBarsScale(levels) {
    const bars = document.querySelectorAll('#mr-status-graphic .mr-wave-bar');
    if (!bars || bars.length === 0) return;
    bars.forEach((bar, i) => {
        const val = Array.isArray(levels) ? (levels[i] ?? 0.2) : 0.2;
        const clamped = Math.max(0.18, Math.min(1.0, val));
        bar.style.transform = `scaleY(${clamped.toFixed(3)})`;
    });
}

function startAudioMeter(stream) {
    stopAudioMeter();
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) {
        updateAudioLevelBadge('idle', 'Pegelanzeige nicht unterstützt');
        return;
    }

    try {
        mrAudioContext = new AudioCtx();
        if (mrAudioContext.state === 'suspended') {
            mrAudioContext.resume().catch(() => {});
        }
        const source = mrAudioContext.createMediaStreamSource(stream);
        mrAnalyserNode = mrAudioContext.createAnalyser();
        mrAnalyserNode.fftSize = 256;
        mrAnalyserNode.smoothingTimeConstant = 0.65;
        source.connect(mrAnalyserNode);

        const timeData = new Uint8Array(mrAnalyserNode.fftSize);
        const freqData = new Uint8Array(mrAnalyserNode.frequencyBinCount);
        const now = Date.now();
        mrLastSoundAt = now;
        mrSilenceSince = null;
        mrSilenceWarningLogged = false;
        let lastBadgeUpdate = 0;

        const tick = () => {
            if (!mrIsRecordingActive || !mrAnalyserNode) {
                return;
            }
            mrAnalyserNode.getByteTimeDomainData(timeData);
            mrAnalyserNode.getByteFrequencyData(freqData);

            // RMS berechnen (0..1)
            let sumSquares = 0;
            for (let i = 0; i < timeData.length; i++) {
                const centered = (timeData[i] - 128) / 128;
                sumSquares += centered * centered;
            }
            const rms = Math.sqrt(sumSquares / timeData.length);
            const currentMs = Date.now();

            // 7 Balken per GPU-freundlichem scaleY antreiben
            const barScales = [];
            const binStep = Math.max(1, Math.floor((freqData.length * 0.55) / 7));
            for (let b = 0; b < 7; b++) {
                let sum = 0;
                for (let k = 0; k < binStep; k++) {
                    sum += freqData[b * binStep + k] || 0;
                }
                const norm = (sum / binStep) / 255;
                barScales.push(0.18 + Math.min(0.82, norm * 1.4 + rms * 1.8));
            }
            setWaveBarsScale(barScales);

            // Stille-Tracking
            if (rms >= MR_SILENCE_RMS_THRESHOLD) {
                mrLastSoundAt = currentMs;
                mrSilenceSince = null;
                if (mrSilenceWarningLogged) {
                    mrSilenceWarningLogged = false;
                    logToConsole('Mikrofonsignal wieder erkannt.', 'success');
                }
            } else if (mrSilenceSince === null) {
                mrSilenceSince = currentMs;
            }

            const silentForMs = currentMs - mrLastSoundAt;
            if (currentMs - lastBadgeUpdate > 350) {
                lastBadgeUpdate = currentMs;
                if (silentForMs >= MR_SILENCE_WARNING_MS) {
                    const secs = Math.floor(silentForMs / 1000);
                    updateAudioLevelBadge('danger', `⚠️ Seit ${secs}s kein Signal – Mikrofon prüfen?`);
                    if (!mrSilenceWarningLogged) {
                        mrSilenceWarningLogged = true;
                        logToConsole(`Warnung: Seit ${secs} Sekunden kein Mikrofonsignal erkannt. Bitte prüfe, ob das richtige Mikrofon gewählt oder stummgeschaltet ist.`, 'warning');
                    }
                } else if (rms < MR_SILENCE_RMS_THRESHOLD) {
                    updateAudioLevelBadge('warn', 'Sehr leise / Sprechpause');
                } else {
                    updateAudioLevelBadge('ok', 'Signal OK');
                }
            }

            // Smart Pause-Schnitt wenn Intervall abgelaufen ist
            if (mrPendingRotationSince !== null && !mrIsRotating && mrMediaRecorder && mrMediaRecorder.state === 'recording') {
                const pauseMs = mrSilenceSince !== null ? (currentMs - mrSilenceSince) : 0;
                const waitingMs = currentMs - mrPendingRotationSince;
                if (pauseMs >= MR_SMART_PAUSE_DURATION_MS || waitingMs >= MR_ROTATION_GRACE_MS) {
                    const reason = pauseMs >= MR_SMART_PAUSE_DURATION_MS
                        ? `Sprechpause erkannt (${pauseMs} ms)`
                        : `Max. Wartezeit erreicht (${Math.round(waitingMs / 1000)} s)`;
                    logToConsole(`Segmentwechsel ausgelöst (${reason}). Beende Segment ${mrSegmentCounter}...`, 'info');
                    mrPendingRotationSince = null;
                    mrIsRotating = true;
                    mrMediaRecorder.stop();
                }
            }

            mrMeterRafId = requestAnimationFrame(tick);
        };

        mrMeterRafId = requestAnimationFrame(tick);
    } catch (err) {
        logToConsole(`Live-Pegelanzeige konnte nicht gestartet werden: ${err.message}`, 'warning');
        updateAudioLevelBadge('idle', 'Pegelanzeige nicht aktiv');
    }
}

function stopAudioMeter() {
    if (mrMeterRafId !== null) {
        cancelAnimationFrame(mrMeterRafId);
        mrMeterRafId = null;
    }
    if (mrAudioContext) {
        try {
            mrAudioContext.close();
        } catch (_) {}
        mrAudioContext = null;
    }
    mrAnalyserNode = null;
    mrSilenceSince = null;
    mrSilenceWarningLogged = false;
    setWaveBarsScale([0.22, 0.3, 0.25, 0.35, 0.25, 0.3, 0.22]);
    updateAudioLevelBadge('idle', 'Kein aktives Signal');
}

// =========================================================================
// STYLES (gekapselt auf #view-meeting-recorder, Compositor-only transform)
// =========================================================================
function ensureMeetingRecorderStylesOnce() {
    if (document.getElementById('meeting-recorder-styles')) return;
    const style = document.createElement('style');
    style.id = 'meeting-recorder-styles';
    style.textContent = `
        /* Named Container Query root & Safe-Area scroll padding */
        #view-meeting-recorder .meeting-recorder-wrapper {
            container: mr-workspace / inline-size;
            scroll-padding-bottom: max(1rem, env(safe-area-inset-bottom));
        }

        /* Live Audio Wave Bars (Compositor-only transform: scaleY) */
        #view-meeting-recorder .mr-wave-container {
            display: flex;
            align-items: center;
            justify-content: center;
            gap: 6px;
            height: 60px;
            margin: 14px 0 6px;
        }
        #view-meeting-recorder .mr-wave-bar {
            width: 6px;
            height: 50px;
            background-color: var(--primary);
            border-radius: 3px;
            transform: scaleY(0.24);
            transform-origin: center;
            transition: transform 0.1s linear, background-color 0.2s ease;
            will-change: transform;
        }
        #view-meeting-recorder .mr-wave-container.recording .mr-wave-bar {
            background-color: var(--danger);
        }

        /* Pulsing Recording Dot (Respects prefers-reduced-motion) */
        #view-meeting-recorder .mr-pulse-dot {
            width: 14px;
            height: 14px;
            background-color: var(--danger);
            border-radius: 50%;
            display: inline-block;
            box-shadow: 0 0 0 0 rgba(239, 68, 68, 0.7);
            vertical-align: middle;
        }
        @media (prefers-reduced-motion: no-preference) {
            #view-meeting-recorder .recording-active .mr-pulse-dot {
                animation: mr-pulse-red 1.5s infinite;
            }
        }
        @keyframes mr-pulse-red {
            0% { transform: scale(0.95); box-shadow: 0 0 0 0 rgba(239, 68, 68, 0.7); }
            70% { transform: scale(1); box-shadow: 0 0 0 10px rgba(239, 68, 68, 0); }
            100% { transform: scale(0.95); box-shadow: 0 0 0 0 rgba(239, 68, 68, 0); }
        }

        /* Glassmorphic boxes */
        #view-meeting-recorder .mr-panel-card {
            background: rgba(255, 255, 255, 0.9);
            backdrop-filter: blur(12px);
            border: 1px solid rgba(255, 255, 255, 0.5);
            border-radius: 20px;
        }

        /* Semantischer Status-Chip als nativer Button (überlebt ai-health.js className-Updates) */
        #view-meeting-recorder #mr-ai-status-chip {
            appearance: none;
            -webkit-appearance: none;
            cursor: pointer;
            display: inline-flex;
            align-items: center;
            gap: 0.25rem;
            line-height: 1.2;
        }

        /* Timer mit stabiler Ziffernbreite (tabular-nums) */
        #view-meeting-recorder .mr-timer-display {
            font-family: monospace;
            font-size: 3rem;
            line-height: 1.2;
            font-variant-numeric: tabular-nums;
        }

        /* Prompt-Textfeld & Sprecher-Auswahl (statt inline font-size/max-width) */
        #view-meeting-recorder #mr-prompt-field {
            font-size: 0.82rem;
        }
        #view-meeting-recorder .mr-assign-select {
            max-width: 190px;
        }

        /* Aktiver Tab nicht allein durch Farbe (SC 1.4.1) */
        #view-meeting-recorder #mr-tabs .nav-link {
            position: relative;
        }
        #view-meeting-recorder #mr-tabs .nav-link[aria-selected="true"]::after {
            content: "";
            position: absolute;
            inset: auto 0 0;
            border-bottom: 3px solid currentColor;
            pointer-events: none;
        }

        /* Custom scrollbar & High-Contrast-Farben für Dark Console (SC 1.4.3 >= 4.5:1 auf #212529) */
        #view-meeting-recorder #mr-log-console {
            overscroll-behavior-y: contain;
        }
        #view-meeting-recorder #mr-log-console .text-muted { color: #adb5bd !important; }
        #view-meeting-recorder #mr-log-console .text-success { color: #75b798 !important; }
        #view-meeting-recorder #mr-log-console .text-warning { color: #ffda6a !important; }
        #view-meeting-recorder #mr-log-console .text-danger { color: #ea868f !important; }
        #view-meeting-recorder #mr-log-console .text-info { color: #6edff6 !important; }
        #view-meeting-recorder #mr-log-console::-webkit-scrollbar { width: 6px; }
        #view-meeting-recorder #mr-log-console::-webkit-scrollbar-track { background: rgba(0, 0, 0, 0.2); border-radius: 4px; }
        #view-meeting-recorder #mr-log-console::-webkit-scrollbar-thumb { background: rgba(255, 255, 255, 0.15); border-radius: 4px; }
        #view-meeting-recorder #mr-log-console::-webkit-scrollbar-thumb:hover { background: rgba(255, 255, 255, 0.3); }

        /* Overscroll-Isolierung auf inneren Scroll-Listen */
        #view-meeting-recorder #mr-speakers-list,
        #view-meeting-recorder #mr-speaker-assign-list {
            overscroll-behavior-y: contain;
        }

        /* Speaker Items */
        #view-meeting-recorder .mr-speaker-item {
            transition: background-color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease;
            background: rgba(248, 249, 250, 0.85);
            border: 1px solid rgba(0, 0, 0, 0.06);
            border-radius: 10px;
        }
        @media (hover: hover) and (pointer: fine) {
            #view-meeting-recorder .mr-speaker-item:hover {
                background: #ffffff;
                box-shadow: 0 2px 6px rgba(0, 0, 0, 0.05);
            }
        }
        #view-meeting-recorder .mr-speaker-item.absent {
            opacity: 0.78;
            background: rgba(240, 242, 245, 0.5);
        }

        /* Desktop WCAG 2.2 AA SC 2.5.8 Mindestgrösse (28×28 px) für kompakte Buttons */
        #view-meeting-recorder #mr-sync-speakers-btn,
        #view-meeting-recorder #mr-add-guest-btn,
        #view-meeting-recorder #mr-reset-speakers-btn,
        #view-meeting-recorder #mr-clear-log-btn,
        #view-meeting-recorder #mr-speaker-undo-btn,
        #view-meeting-recorder .mr-remove-guest-btn,
        #view-meeting-recorder .mr-pending-retry-btn,
        #view-meeting-recorder .mr-pending-download-btn,
        #view-meeting-recorder .mr-pending-delete-btn {
            min-height: 28px;
            display: inline-flex;
            align-items: center;
            justify-content: center;
        }
        #view-meeting-recorder #mr-reset-speakers-btn,
        #view-meeting-recorder .mr-remove-guest-btn {
            min-width: 28px;
        }

        /* Deutlicher Tastatur-Fokusindikator (SC 2.4.7) */
        #view-meeting-recorder :is(button, a, input, select, textarea, [tabindex]):focus-visible {
            outline: 2px solid var(--bs-primary, #0d6efd);
            outline-offset: 2px;
        }

        /* Reduzierte Bewegung respektieren */
        @media (prefers-reduced-motion: reduce) {
            #view-meeting-recorder .mr-wave-bar,
            #view-meeting-recorder .mr-pulse-dot,
            #view-meeting-recorder .mr-speaker-item {
                transition: none !important;
                animation: none !important;
            }
        }

        /* Container Query: iPad / schmale Container (Desktop >= 1200 px bleibt unberührt) */
        @container mr-workspace (inline-size < 840px) {
            #view-meeting-recorder .mr-header-bar > :not(button, input, select, a, label) {
                min-width: 0;
            }
            #view-meeting-recorder #mr-tabs {
                flex-wrap: nowrap;
                overflow-x: auto;
                scroll-snap-type: inline proximity;
                scrollbar-width: none;
                gap: 0.25rem;
                padding-inline-end: 1.25rem;
                -webkit-mask-image: linear-gradient(to right, #000 0%, #000 calc(100% - 16px), transparent 100%);
                mask-image: linear-gradient(to right, #000 0%, #000 calc(100% - 16px), transparent 100%);
            }
            #view-meeting-recorder #mr-tabs::-webkit-scrollbar {
                display: none;
            }
            #view-meeting-recorder #mr-tabs .nav-item {
                flex: 0 0 auto;
                scroll-snap-align: start;
            }
            #view-meeting-recorder #mr-tabs .nav-link {
                white-space: nowrap;
            }
            #view-meeting-recorder .mr-right-panel-card {
                min-height: min(500px, 70dvh) !important;
            }
        }

        /* Container Query: iPhone / schmaler Modus */
        @container mr-workspace (inline-size < 575.98px) {
            #view-meeting-recorder .mr-panel-card {
                padding: 1rem !important;
            }
            #view-meeting-recorder .mr-timer-display {
                font-size: clamp(2rem, 9cqi, 3rem);
            }
            #view-meeting-recorder .mr-rec-controls {
                flex-direction: column;
                gap: 0.75rem !important;
            }
            #view-meeting-recorder .mr-rec-controls > button {
                width: 100%;
            }
            #view-meeting-recorder .mr-upload-row {
                flex-direction: column;
            }
            #view-meeting-recorder .mr-upload-row input[type="file"] {
                min-width: 0;
                width: 100%;
            }
            #view-meeting-recorder .mr-upload-row button {
                width: 100%;
            }
            #view-meeting-recorder #mr-ai-status-chip {
                max-width: 100%;
                white-space: normal;
                text-align: left;
            }
            #view-meeting-recorder .mr-assign-controls {
                width: 100%;
                flex-wrap: wrap;
            }
            #view-meeting-recorder .mr-assign-select {
                max-width: none;
                flex: 1 1 160px;
                min-width: 0;
            }
            #view-meeting-recorder #mr-prompt-field,
            #view-meeting-recorder #mr-protocol-field,
            #view-meeting-recorder #mr-transcript-field {
                min-height: 240px !important;
            }
        }

        /* Touch-Standard (44×44 px) & iOS-Auto-Zoom-Schutz (max(16px, 1rem)) */
        @media (pointer: coarse) {
            #view-meeting-recorder input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"]),
            #view-meeting-recorder select,
            #view-meeting-recorder textarea,
            #view-meeting-recorder .form-control,
            #view-meeting-recorder .form-select {
                font-size: max(16px, 1rem) !important;
            }
            #view-meeting-recorder button,
            #view-meeting-recorder #mr-tabs .nav-link,
            #view-meeting-recorder select,
            #view-meeting-recorder input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"]) {
                min-height: 44px;
            }
            #view-meeting-recorder #mr-refresh-mics-btn,
            #view-meeting-recorder #mr-reset-speakers-btn,
            #view-meeting-recorder #mr-clear-log-btn,
            #view-meeting-recorder .mr-remove-guest-btn {
                min-width: 44px;
                min-height: 44px;
            }
            #view-meeting-recorder .mr-speaker-item {
                min-height: 44px;
            }
            #view-meeting-recorder .mr-speaker-item .form-check-label,
            #view-meeting-recorder #mr-fallback-toggle-wrap .form-check-label {
                min-height: 44px;
                display: inline-flex;
                align-items: center;
            }
        }
    `;
    document.head.appendChild(style);
}

// =========================================================================
// INITIALISIERUNG & UI
// =========================================================================
async function initMeetingRecorder() {
    const container = document.getElementById('view-meeting-recorder');
    if (!container) return;

    // Falls bereits gerendert, Status & Rechte kurz aktualisieren
    if (container.querySelector('.meeting-recorder-wrapper')) {
        applyReadOnlyUiState();
        await refreshPendingSegmentsUi();
        return;
    }

    ensureMeetingRecorderStylesOnce();

    // Geladene Transkripte wiederherstellen & normalisieren
    mrTranscripts = loadTranscriptsFromStorage();
    if (mrTranscripts.length > 0) {
        console.log('📝 Gespeicherte Transkripte geladen:', mrTranscripts.length, 'Segmente');
    }

    // Bisherige Sitzungszeit wiederherstellen
    const sessionMeta = getSessionMeta();
    if (sessionMeta && sessionMeta.totalElapsedSeconds && mrTranscripts.length > 0) {
        mrElapsedTime = sessionMeta.totalElapsedSeconds;
    }

    // Worker-URL, Engine & Intervall laden (Option 0 automatisch auf Standard 5 Min migrieren)
    getWhisperWorkerUrl();
    mrSelectedEngine = loadTranscribeEngine();
    mrAllowWhisperFallback = loadAllowWhisperFallback();
    const rawInterval = parseInt(localStorage.getItem('portal_whisper_interval'), 10);
    mrSelectedInterval = MR_ALLOWED_INTERVALS.includes(rawInterval) ? rawInterval : MR_DEFAULT_INTERVAL;
    if (rawInterval === 0 || !MR_ALLOWED_INTERVALS.includes(rawInterval)) {
        try { localStorage.setItem('portal_whisper_interval', String(MR_DEFAULT_INTERVAL)); } catch (_) {}
    }

    container.innerHTML = `
        <div class="meeting-recorder-wrapper">
            <div class="mr-header-bar d-flex justify-content-between align-items-center mb-3 flex-wrap gap-2">
                <h2 class="fw-bold text-primary mb-0" style="letter-spacing: -0.5px;">
                    <i class="fas fa-microphone me-2 text-primary" aria-hidden="true"></i>Meeting-Recorder &amp; Protokoll-Assistent
                </h2>
                <div class="d-flex align-items-center gap-2 flex-wrap">
                    <button type="button" id="mr-ai-status-chip" class="badge rounded-pill bg-secondary-subtle text-secondary border border-secondary-subtle px-3 py-2" title="Klicke, um die KI-Modell-Diagnose zu öffnen" aria-haspopup="dialog">
                        <i class="fas fa-circle fa-2xs me-1" aria-hidden="true"></i>Prüfe KI-Status...
                    </button>
                    <button id="mr-test-audio-model-btn" type="button" class="btn btn-outline-primary btn-sm rounded-pill fw-semibold px-3">
                        <i class="fas fa-stethoscope me-1" aria-hidden="true"></i>Audio-Modell testen
                    </button>
                </div>
            </div>

            <div id="mr-readonly-banner" class="alert alert-info d-none mb-4 py-2 px-3 small" role="alert">
                <i class="fas fa-eye me-2" aria-hidden="true"></i>Du hast Leserechte für den Meeting-Recorder (<code>meeting.view</code>). Für Aufnahmen, Datei-Uploads und die KI-Protokollgenerierung benötigst du <code>meeting.manage</code>.
            </div>

            <div class="row g-4">
                <!-- LINKE SPALTE: RECORDER & STEUERUNG -->
                <div class="col-lg-5">
                    <div class="card border-0 shadow-lg p-4 mr-panel-card text-center mb-4">
                        <h3 class="h5 fw-bold text-primary mb-3">🎙️ Sprachaufnahme</h3>

                        <!-- Mikrofon-Auswahl -->
                        <div class="text-start mb-2">
                            <label for="mr-mic-select" class="form-label fw-bold small text-muted mb-1">Mikrofon</label>
                            <div class="input-group input-group-sm">
                                <select id="mr-mic-select" class="form-select">
                                    <option value="">Standard-Mikrofon</option>
                                </select>
                                <button id="mr-refresh-mics-btn" class="btn btn-outline-secondary" type="button" title="Mikrofonliste aktualisieren" aria-label="Mikrofonliste aktualisieren">
                                    <i class="fas fa-sync-alt" aria-hidden="true"></i>
                                </button>
                            </div>
                        </div>

                        <!-- Live-VU-Meter -->
                        <div id="mr-status-graphic" class="mr-wave-container" aria-hidden="true">
                            <div class="mr-wave-bar"></div>
                            <div class="mr-wave-bar"></div>
                            <div class="mr-wave-bar"></div>
                            <div class="mr-wave-bar"></div>
                            <div class="mr-wave-bar"></div>
                            <div class="mr-wave-bar"></div>
                            <div class="mr-wave-bar"></div>
                        </div>
                        <div class="d-flex justify-content-center align-items-center gap-2 flex-wrap">
                            <span id="mr-audio-level-badge" class="badge rounded-pill mt-2 px-3 py-1 fw-semibold bg-light text-muted border">Kein aktives Signal</span>
                            <span id="mr-wakelock-badge" class="badge rounded-pill mt-2 px-3 py-1 fw-semibold bg-info-subtle text-info-emphasis border border-info-subtle d-none">🔒 Bildschirm bleibt aktiv</span>
                        </div>

                        <!-- Timer & Status -->
                        <div class="my-3">
                            <div id="mr-timer" class="mr-timer-display fw-bold text-dark mb-1" role="timer" aria-live="off" aria-label="Aufnahmedauer">00:00:00</div>
                            <div id="mr-status" class="text-muted fw-semibold" role="status" aria-live="polite" aria-atomic="true">
                                <span class="mr-pulse-dot me-1 bg-secondary" aria-hidden="true"></span> Status: Bereit
                            </div>
                        </div>

                        <!-- Controls -->
                        <div class="d-flex flex-column align-items-center gap-3 my-3">
                            <div class="mr-rec-controls d-flex justify-content-center gap-3 w-100">
                                <button type="button" id="mr-start-btn" class="btn btn-success btn-lg px-4 py-3 fw-bold rounded-pill shadow flex-grow-1">
                                    <i class="fas fa-play me-2" aria-hidden="true"></i>Aufnahme starten
                                </button>
                                <button type="button" id="mr-stop-btn" class="btn btn-danger btn-lg px-4 py-3 fw-bold rounded-pill shadow flex-grow-1" disabled>
                                    <i class="fas fa-stop me-2" aria-hidden="true"></i>Beenden
                                </button>
                            </div>
                            <button type="button" id="mr-reset-btn" class="btn btn-outline-danger btn-sm px-3 py-2 fw-semibold rounded-pill w-100">
                                <i class="fas fa-trash-alt me-1" aria-hidden="true"></i>Sitzung &amp; Transkript zurücksetzen
                            </button>
                        </div>

                        <!-- Audio-Datei-Upload als Backup -->
                        <div class="border-top pt-3 mt-2 text-start">
                            <label for="mr-audio-upload-input" class="form-label fw-bold small text-muted mb-1">
                                <i class="fas fa-file-audio me-1" aria-hidden="true"></i>Audio-Datei hochladen (Backup, max. 24 MB)
                            </label>
                            <div class="mr-upload-row d-flex gap-2">
                                <input type="file" id="mr-audio-upload-input" class="form-control form-control-sm" accept="audio/*,.m4a,.mp3,.wav,.webm,.ogg">
                                <button id="mr-upload-audio-btn" type="button" class="btn btn-outline-primary btn-sm fw-bold flex-shrink-0">
                                    <i class="fas fa-upload me-1" aria-hidden="true"></i>Transkribieren
                                </button>
                            </div>
                            <div class="form-text small text-muted">
                                Du kannst auch eine bestehende Aufnahme (z. B. iPhone-Sprachmemo) nachträglich transkribieren.
                            </div>
                        </div>
                    </div>

                    <!-- AUSSTEHENDE / FEHLGESCHLAGENE SEGMENTE (INDEXEDDB BACKUP) -->
                    <div id="mr-pending-segments-box" class="card border-warning shadow-sm p-3 mb-4 d-none" style="border-radius: 16px; background: #fffbeb;">
                        <div class="d-flex justify-content-between align-items-center flex-wrap gap-2 mb-2">
                            <h4 class="h6 fw-bold text-warning-emphasis mb-0">
                                <i class="fas fa-shield-alt me-1" aria-hidden="true"></i>Gesicherte Audio-Segmente
                            </h4>
                            <span id="mr-pending-count-badge" class="badge bg-warning text-dark">0</span>
                        </div>
                        <p class="small text-muted mb-2" style="font-size: 0.78rem;">
                            Diese Segmente liegen sicher in deinem Browser (IndexedDB). Du kannst sie erneut übertragen oder lokal als Audiodatei sichern.
                        </p>
                        <div id="mr-pending-segments-list" class="d-flex flex-column gap-2"></div>
                    </div>

                    <!-- TEILNEHMER & SPRECHER CARD -->
                    <div class="card border-0 shadow-lg p-4 mr-panel-card mb-4" id="mr-speakers-card">
                        <div class="d-flex justify-content-between align-items-center flex-wrap gap-2 mb-2">
                            <h3 class="h5 fw-bold text-primary mb-0">
                                <i class="fas fa-users me-2" aria-hidden="true"></i>Teilnehmer &amp; Sprecher
                            </h3>
                            <div class="d-flex gap-1 flex-wrap">
                                <button type="button" id="mr-sync-speakers-btn" class="btn btn-outline-success btn-sm fw-bold py-1 px-2" style="font-size: 0.75rem;" title="Aktive Vorstandsmitglieder aus der Datenbank synchronisieren">
                                    <i class="fas fa-sync-alt me-1" aria-hidden="true"></i>DB-Sync
                                </button>
                                <button type="button" id="mr-add-guest-btn" class="btn btn-outline-primary btn-sm fw-bold py-1 px-2" style="font-size: 0.75rem;" title="Gast oder Referent hinzufügen">
                                    <i class="fas fa-user-plus me-1" aria-hidden="true"></i>Gast
                                </button>
                                <button type="button" id="mr-reset-speakers-btn" class="btn btn-outline-secondary btn-sm fw-bold py-1 px-2" style="font-size: 0.75rem;" title="Auf Standard zurücksetzen" aria-label="Teilnehmerliste auf Standard zurücksetzen">
                                    <i class="fas fa-undo" aria-hidden="true"></i>
                                </button>
                            </div>
                        </div>
                        <p class="text-muted small mb-3" style="font-size: 0.78rem;">
                            Aktive Vorstandsmitglieder (aus <code class="text-primary">members</code>) für die dynamische Sprecher- und Aufgabenzuordnung im Protokoll-Prompt.
                        </p>
                        <div id="mr-speakers-list" class="d-flex flex-column gap-2" style="max-height: 260px; overflow-y: auto;"></div>
                    </div>

                    <!-- ACTIVITY LOG CARD -->
                    <div class="card border-0 shadow-lg p-4 mr-panel-card mb-4">
                        <div class="d-flex justify-content-between align-items-center flex-wrap gap-2 mb-3">
                            <h3 class="h5 fw-bold text-primary mb-0"><i class="fas fa-terminal me-2" aria-hidden="true"></i>Aktivitäts-Log</h3>
                            <button type="button" id="mr-clear-log-btn" class="btn btn-outline-secondary btn-sm fw-bold py-1 px-2" style="font-size: 0.75rem;">
                                <i class="fas fa-trash me-1" aria-hidden="true"></i>Löschen
                            </button>
                        </div>
                        <div id="mr-log-console" tabindex="0" role="region" aria-label="Aktivitäts-Log" class="font-monospace p-3 bg-dark text-light rounded small" style="height: 180px; overflow-y: auto; font-size: 0.78rem; line-height: 1.45; border: 1px solid rgba(255,255,255,0.1); text-align: left;">
                            <div class="text-muted">[Bereit für Sprachaufnahme]</div>
                        </div>
                    </div>

                    <!-- SETTINGS CARD -->
                    <div class="card border-0 shadow-lg p-4 mr-panel-card">
                        <h3 class="h5 fw-bold text-primary mb-3"><i class="fas fa-cog me-2" aria-hidden="true"></i>Konfiguration</h3>

                        <div class="mb-3">
                            <label for="mr-engine-select" class="form-label fw-bold small text-muted">Transkriptions-Engine</label>
                            <select id="mr-engine-select" class="form-select">
                                <option value="gemini" ${mrSelectedEngine === 'gemini' ? 'selected' : ''}>Google Gemini Audio + Sprechertrennung (Standard, Free Tier)</option>
                                <option value="whisper" ${mrSelectedEngine === 'whisper' ? 'selected' : ''}>Cloudflare Whisper (ohne Sprechertrennung)</option>
                            </select>
                            <div id="mr-fallback-toggle-wrap" class="form-check mt-2 ${mrSelectedEngine === 'gemini' ? '' : 'd-none'}">
                                <input class="form-check-input" type="checkbox" id="mr-whisper-fallback-check" ${mrAllowWhisperFallback ? 'checked' : ''}>
                                <label class="form-check-label small text-muted" for="mr-whisper-fallback-check">
                                    Bei Google-Ausfall oder Free-Tier-Limit automatisch auf Cloudflare Whisper ausweichen
                                </label>
                            </div>
                            <div id="mr-gemini-privacy-note" class="alert alert-light border small text-muted py-2 px-2 mt-2 mb-0 ${mrSelectedEngine === 'gemini' ? '' : 'd-none'}" style="font-size: 0.74rem;">
                                <i class="fas fa-info-circle text-primary me-1" aria-hidden="true"></i><strong>Datenschutz-Hinweis:</strong> Im Google Free Tier können Audiodaten durch Google zur Produktverbesserung verarbeitet werden. Bei besonders vertraulichen Punkten kannst du oben jederzeit auf <em>Cloudflare Whisper</em> umschalten.
                            </div>
                        </div>

                        <div class="mb-3">
                            <label for="mr-worker-url" class="form-label fw-bold small text-muted">Cloudflare Worker Basis-URL (Audio-API)</label>
                            <input type="text" id="mr-worker-url" class="form-control bg-light text-muted font-monospace"
                                   readonly
                                   value="${escapeHtml(WORKER_AUDIO_BASE_URL)}">
                            <div class="form-text text-muted small">
                                Dieser Endpunkt ist aus Sicherheitsgründen fest an den Vereins-Worker gebunden, damit Audioaufnahmen und Sitzungs-Tokens nicht umgeleitet werden können.
                            </div>
                        </div>

                        <div class="mb-3">
                            <label for="mr-interval-select" class="form-label fw-bold small text-muted">Segmentierungs-Intervall (mit Smart Pause)</label>
                            <select id="mr-interval-select" class="form-select">
                                <option value="180000" ${mrSelectedInterval === 180000 ? 'selected' : ''}>Alle 3 Minuten übertragen</option>
                                <option value="300000" ${mrSelectedInterval === 300000 ? 'selected' : ''}>Alle 5 Minuten übertragen (Standard, empfohlen)</option>
                                <option value="600000" ${mrSelectedInterval === 600000 ? 'selected' : ''}>Alle 10 Minuten übertragen</option>
                                <option value="900000" ${mrSelectedInterval === 900000 ? 'selected' : ''}>Alle 15 Minuten übertragen</option>
                            </select>
                            <div class="form-text text-muted small">
                                Der Wechsel wartet kurz auf eine Sprechpause (max. 15 Sek.), damit möglichst nicht mitten im Satz geschnitten wird.
                            </div>
                        </div>

                        <button type="button" id="mr-save-settings-btn" class="btn btn-outline-primary btn-sm w-100 fw-bold">
                            <i class="fas fa-save me-1" aria-hidden="true"></i>Einstellungen speichern
                        </button>
                    </div>
                </div>

                <!-- RECHTE SPALTE: TRANSKRIPT & PROMPT -->
                <div class="col-lg-7">
                    <div class="card border-0 shadow-lg p-4 mr-panel-card mr-right-panel-card h-100 d-flex flex-column" style="min-height: 500px;">

                        <!-- Tabs -->
                        <ul class="nav nav-tabs nav-fill mb-3" id="mr-tabs" role="tablist" aria-label="Protokoll- und Transkript-Ansichten">
                            <li class="nav-item" role="presentation">
                                <button class="nav-link active fw-bold border-0 text-primary" id="mr-prompt-tab" data-bs-toggle="tab" data-bs-target="#mr-prompt-panel" type="button" role="tab" aria-controls="mr-prompt-panel" aria-selected="true">
                                    <i class="fas fa-magic me-2" aria-hidden="true"></i>Gemini Advanced Prompt
                                </button>
                            </li>
                            <li class="nav-item" role="presentation">
                                <button class="nav-link fw-bold border-0 text-muted" id="mr-protocol-tab" data-bs-toggle="tab" data-bs-target="#mr-protocol-panel" type="button" role="tab" aria-controls="mr-protocol-panel" aria-selected="false">
                                    <i class="fas fa-robot me-2" aria-hidden="true"></i>Ergebnisprotokoll (KI)
                                </button>
                            </li>
                            <li class="nav-item" role="presentation">
                                <button class="nav-link fw-bold border-0 text-muted" id="mr-transcript-tab" data-bs-toggle="tab" data-bs-target="#mr-transcript-panel" type="button" role="tab" aria-controls="mr-transcript-panel" aria-selected="false">
                                    <i class="fas fa-file-alt me-2" aria-hidden="true"></i>Roh-Transkript
                                </button>
                            </li>
                        </ul>

                        <div class="tab-content flex-grow-1 d-flex flex-column">
                            <!-- TAB 1: GEMINI PROMPT -->
                            <div class="tab-pane fade show active flex-grow-1 d-flex flex-column" id="mr-prompt-panel" role="tabpanel" aria-labelledby="mr-prompt-tab">
                                <p id="mr-prompt-hint" class="text-muted small mb-2">
                                    Dieser Prompt enthält das <strong>Januar 2026 Musterprotokoll</strong> (nur als Stilvorlage) und dein Transkript. Kopiere den gesamten Prompt und füge ihn in Gemini ein.
                                </p>
                                <textarea id="mr-prompt-field" aria-label="Generierter Gemini Advanced Prompt" aria-describedby="mr-prompt-hint" class="form-control flex-grow-1 font-monospace p-3 text-muted small" style="min-height: 320px;" readonly>${escapeHtml(generatePromptText(''))}</textarea>

                                <div class="mt-3">
                                    <button type="button" id="mr-copy-prompt-btn" class="btn btn-primary w-100 fw-bold py-2.5">
                                        <i class="fas fa-copy me-1" aria-hidden="true"></i>Gemini Prompt kopieren
                                    </button>
                                </div>
                            </div>

                            <!-- TAB 2: ERGEBNISPROTOKOLL (KI) -->
                            <div class="tab-pane fade flex-grow-1 d-flex flex-column" id="mr-protocol-panel" role="tabpanel" aria-labelledby="mr-protocol-tab">
                                <p id="mr-protocol-hint" class="text-muted small mb-2">
                                    Generiere das fertige Ergebnisprotokoll (im Schweizer Hochdeutsch ohne 'ß' und nach dem Vereins-Muster) direkt im Portal.
                                </p>

                                <div class="mb-3 d-flex gap-2 align-items-center">
                                    <button type="button" id="mr-generate-protocol-btn" class="btn btn-primary fw-bold flex-grow-1">
                                        <i class="fas fa-cogs me-1" aria-hidden="true"></i>Protokoll automatisch generieren
                                    </button>
                                    <div id="mr-protocol-spinner" class="spinner-border text-primary d-none" role="status" style="width: 1.5rem; height: 1.5rem;">
                                        <span class="visually-hidden">Generiere...</span>
                                    </div>
                                </div>

                                <textarea id="mr-protocol-field" aria-label="Generiertes Ergebnisprotokoll" aria-describedby="mr-protocol-hint" class="form-control flex-grow-1 font-monospace p-3 small" style="min-height: 320px;" placeholder="Klicke auf den Button oben, um das Protokoll aus dem bisherigen Transkript zu generieren..."></textarea>

                                <div class="mt-3 d-flex gap-2 flex-wrap">
                                    <button type="button" id="mr-copy-protocol-btn" class="btn btn-outline-secondary flex-grow-1 fw-bold">
                                        <i class="fas fa-copy me-1" aria-hidden="true"></i>Kopieren
                                    </button>
                                    <button type="button" id="mr-download-protocol-btn" class="btn btn-outline-secondary flex-grow-1 fw-bold">
                                        <i class="fas fa-download me-1" aria-hidden="true"></i>Herunterladen
                                    </button>
                                </div>
                            </div>

                            <!-- TAB 3: ROH-TRANSKRIPT -->
                            <div class="tab-pane fade flex-grow-1 d-flex flex-column" id="mr-transcript-panel" role="tabpanel" aria-labelledby="mr-transcript-tab">
                                <p id="mr-transcript-hint" class="text-muted small mb-2">
                                    Hier erscheinen die fortlaufend transkribierten Sprachsegmente (nach Segmentnummer sortiert). Unbekannte Stimmen kannst du unten mit einem Klick zuweisen.
                                </p>

                                <!-- HUMAN-IN-THE-LOOP SPRECHER-ZUWEISUNG -->
                                <div id="mr-speaker-assign-box" class="border rounded-3 p-3 mb-3 d-none" style="background: #f8fafc;">
                                    <div class="d-flex justify-content-between align-items-center mb-2 flex-wrap gap-2">
                                        <h4 class="h6 fw-bold text-primary mb-0 small text-uppercase">
                                            <i class="fas fa-user-check me-1" aria-hidden="true"></i>Sprecher-Zuweisung (Human-in-the-Loop)
                                        </h4>
                                        <button id="mr-speaker-undo-btn" type="button" class="btn btn-outline-secondary btn-sm py-0 px-2 d-none" style="font-size: 0.74rem;">
                                            <i class="fas fa-undo me-1" aria-hidden="true"></i>Rückgängig
                                        </button>
                                    </div>
                                    <p class="text-muted mb-2" style="font-size: 0.76rem;">
                                        Prüfe die erkannten Sprecher anhand der Beispielzitate und weise anonyme oder vertauschte Labels dem richtigen Mitglied zu.
                                    </p>
                                    <div id="mr-speaker-assign-list" class="d-flex flex-column gap-2" style="max-height: 220px; overflow-y: auto;"></div>
                                </div>

                                <textarea id="mr-transcript-field" aria-label="Roh-Transkript der Sitzung" aria-describedby="mr-transcript-hint" class="form-control flex-grow-1 font-monospace p-3 small" style="min-height: 320px;" placeholder="Noch keine Audiodaten empfangen. Starte die Aufnahme oder lade eine Audiodatei hoch..." readonly></textarea>

                                <div class="mt-3 d-flex gap-2 flex-wrap">
                                    <button type="button" id="mr-copy-transcript-btn" class="btn btn-outline-secondary flex-grow-1 fw-bold">
                                        <i class="fas fa-copy me-1" aria-hidden="true"></i>Text kopieren
                                    </button>
                                    <button type="button" id="mr-download-transcript-btn" class="btn btn-outline-secondary flex-grow-1 fw-bold">
                                        <i class="fas fa-download me-1" aria-hidden="true"></i>Herunterladen
                                    </button>
                                </div>
                            </div>
                        </div>

                    </div>
                </div>
            </div>
        </div>
    `;

    // Event Listeners registrieren
    document.getElementById('mr-start-btn').addEventListener('click', startRecording);
    document.getElementById('mr-stop-btn').addEventListener('click', stopRecording);
    document.getElementById('mr-reset-btn').addEventListener('click', resetSession);
    document.getElementById('mr-upload-audio-btn').addEventListener('click', uploadAudioFile);
    document.getElementById('mr-save-settings-btn').addEventListener('click', saveSettings);
    document.getElementById('mr-copy-prompt-btn').addEventListener('click', copyPrompt);
    document.getElementById('mr-generate-protocol-btn').addEventListener('click', generateProtocolAutomatically);
    document.getElementById('mr-copy-protocol-btn').addEventListener('click', copyProtocol);
    document.getElementById('mr-download-protocol-btn').addEventListener('click', downloadProtocol);
    document.getElementById('mr-copy-transcript-btn').addEventListener('click', copyTranscript);
    document.getElementById('mr-download-transcript-btn').addEventListener('click', downloadTranscript);
    document.getElementById('mr-speaker-undo-btn')?.addEventListener('click', undoLastSpeakerAssignment);

    document.getElementById('mr-ai-status-chip')?.addEventListener('click', () => {
        if (typeof window.openAiHealthModal === 'function') {
            window.openAiHealthModal();
        }
    });
    document.getElementById('mr-test-audio-model-btn')?.addEventListener('click', testAudioModelReachability);

    document.getElementById('mr-engine-select')?.addEventListener('change', (e) => {
        mrSelectedEngine = e.target.value === 'whisper' ? 'whisper' : 'gemini';
        try { localStorage.setItem('mr_transcribe_engine', mrSelectedEngine); } catch (_) {}
        updateEngineConfigVisibility();
        logToConsole(`Transkriptions-Engine umgestellt auf: ${mrSelectedEngine === 'gemini' ? 'Google Gemini Audio (Sprechertrennung)' : 'Cloudflare Whisper'}.`, 'info');
    });
    document.getElementById('mr-whisper-fallback-check')?.addEventListener('change', (e) => {
        mrAllowWhisperFallback = Boolean(e.target.checked);
        try { localStorage.setItem('mr_whisper_fallback', mrAllowWhisperFallback ? 'true' : 'false'); } catch (_) {}
    });

    document.getElementById('mr-mic-select').addEventListener('change', (e) => {
        try { localStorage.setItem('mr_mic_device_id', e.target.value || ''); } catch (_) {}
    });
    document.getElementById('mr-refresh-mics-btn').addEventListener('click', () => {
        populateMicrophoneList();
        showToast('Mikrofonliste aktualisiert.', 'info');
    });

    document.getElementById('mr-clear-log-btn').addEventListener('click', () => {
        const consoleElem = document.getElementById('mr-log-console');
        if (consoleElem) {
            consoleElem.innerHTML = '<div class="text-muted">[Aktivitäts-Log geleert]</div>';
        }
        mrLogs = [];
    });

    // Teilnehmer-Events registrieren
    document.getElementById('mr-sync-speakers-btn')?.addEventListener('click', async () => {
        if (typeof UIButtonKit !== 'undefined' && typeof UIButtonKit.withLoading === 'function') {
            await UIButtonKit.withLoading('#mr-sync-speakers-btn', () => syncBoardMembersFromDb(true));
        } else {
            await syncBoardMembersFromDb(true);
        }
    });

    document.getElementById('mr-add-guest-btn')?.addEventListener('click', async () => {
        if (!canManageMeetings()) return;
        if (typeof UIConfirmKit !== 'undefined' && typeof UIConfirmKit.prompt === 'function') {
            const res = await UIConfirmKit.prompt({
                title: 'Gast oder Referent hinzufügen',
                message: 'Trage den Namen und die Funktion des Gasts ein:',
                fields: [
                    { name: 'name', label: 'Name des Gasts', placeholder: 'z.B. Herr Ly', required: true },
                    { name: 'role', label: 'Funktion / Organisation', placeholder: 'z.B. Aarg. Gebäudeversicherung AGV', required: false }
                ],
                confirmText: 'Hinzufügen',
                cancelText: 'Abbrechen'
            });

            if (res && res.name && res.name.trim()) {
                const speakers = loadSpeakers();
                speakers.push({
                    id: 'guest_' + Date.now(),
                    name: res.name.trim(),
                    role: (res.role && res.role.trim()) || 'Gast',
                    department: 'Gastreferent / Anhörung',
                    present: true,
                    isGuest: true
                });
                saveSpeakers(speakers);
                renderSpeakersList();
                updateTranscriptDisplay();
                showToast(`Gast "${res.name.trim()}" hinzugefügt.`, 'success');
            }
        }
    });

    document.getElementById('mr-reset-speakers-btn')?.addEventListener('click', async () => {
        if (!canManageMeetings()) return;
        const ok = await confirmAction({
            title: 'Teilnehmer zurücksetzen',
            message: 'Möchtest du die Teilnehmerliste auf die Standard-Vorstandsmitglieder zurücksetzen?',
            type: 'warning',
            confirmText: 'Zurücksetzen',
            cancelText: 'Abbrechen'
        });
        if (ok) {
            saveSpeakers(DEFAULT_SPEAKERS);
            renderSpeakersList();
            updateTranscriptDisplay();
            showToast('Teilnehmerliste zurückgesetzt.', 'info');
        }
    });

    // Natives Bootstrap-Tab-Event für sauberes Styling (vermeidet getInstance() === null)
    const tablistEl = document.getElementById('mr-tabs');
    const tabButtons = document.querySelectorAll('#mr-tabs button[data-bs-toggle="tab"]');
    tabButtons.forEach(btn => {
        btn.addEventListener('shown.bs.tab', () => {
            tabButtons.forEach(other => {
                other.classList.remove('text-primary');
                other.classList.add('text-muted');
            });
            btn.classList.remove('text-muted');
            btn.classList.add('text-primary');

            // Safari-17.4+-sicheres horizontales Nachführen (ohne scrollIntoView)
            if (tablistEl && tablistEl.scrollWidth > tablistEl.clientWidth) {
                const prefersReducedMotion = typeof window.matchMedia === 'function'
                    && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
                const listRect = tablistEl.getBoundingClientRect();
                const btnRect = btn.getBoundingClientRect();
                const targetLeft = Math.max(
                    0,
                    tablistEl.scrollLeft + (btnRect.left - listRect.left) - (tablistEl.clientWidth - btnRect.width) / 2
                );
                tablistEl.scrollTo({
                    left: targetLeft,
                    behavior: prefersReducedMotion ? 'auto' : 'smooth'
                });
            }
        });
    });

    // Teilnehmerliste & initiale UI rendern
    renderSpeakersList();
    if (mrElapsedTime > 0) {
        updateTimerDisplay();
    }
    updateTranscriptDisplay();
    applyReadOnlyUiState();

    // Mikrofone & Device-Listener initialisieren
    bindDeviceChangeListener();
    populateMicrophoneList();

    // Crash-Recovery: Verwaiste IndexedDB-Chunks wiederherstellen
    await recoverOrphanedLiveChunks();
    await refreshPendingSegmentsUi();

    // Bestehenden KI-Status aus ai-health.js synchronisieren
    if (typeof window.loadAiHealthStatus === 'function' && typeof window.updateAiStatusBadges === 'function') {
        window.loadAiHealthStatus().then(report => window.updateAiStatusBadges(report)).catch(() => {});
    }

    // Aktive Vorstandsmitglieder asynchron im Hintergrund aus Supabase aktualisieren
    syncBoardMembersFromDb(false);
}

// =========================================================================
// CRASH-RECOVERY & PENDING-SEGMENTE UI (INDEXEDDB)
// =========================================================================
async function recoverOrphanedLiveChunks() {
    if (!MRIndexedDB.isSupported() || mrIsRecordingActive) return;
    try {
        const chunks = await MRIndexedDB.getAllLiveChunks();
        if (!chunks || chunks.length === 0) return;

        const grouped = new Map();
        chunks.forEach(ch => {
            const segNum = parseInt(ch.segmentNumber, 10) || 1;
            if (!grouped.has(segNum)) {
                grouped.set(segNum, { mimeType: ch.mimeType || 'audio/webm', blobs: [] });
            }
            if (ch.blob) grouped.get(segNum).blobs.push(ch.blob);
        });

        let recoveredCount = 0;
        for (const [segNum, group] of grouped.entries()) {
            if (!group.blobs.length) continue;
            const blob = new Blob(group.blobs, { type: group.mimeType });
            if (blob.size === 0) continue;
            await MRIndexedDB.savePendingSegment({
                segmentNumber: segNum,
                blob,
                mimeType: group.mimeType,
                size: blob.size,
                createdAt: new Date().toISOString(),
                status: 'failed',
                lastError: 'Nach Absturz oder Neuladen wiederhergestellt'
            });
            recoveredCount++;
        }

        await MRIndexedDB.clearAllLiveChunks();

        if (recoveredCount > 0) {
            logToConsole(`${recoveredCount} verwaiste(s) Audio-Segment(e) aus dem Browser-Speicher wiederhergestellt.`, 'warning');
            showToast(`${recoveredCount} Audio-Segment(e) nach Neuladen gerettet!`, 'warning');
        }
    } catch (err) {
        console.warn('[MeetingRecorder] Crash-Recovery fehlgeschlagen:', err);
    }
}

async function refreshPendingSegmentsUi() {
    const box = document.getElementById('mr-pending-segments-box');
    const listEl = document.getElementById('mr-pending-segments-list');
    const badgeEl = document.getElementById('mr-pending-count-badge');
    if (!box || !listEl) return;

    if (!MRIndexedDB.isSupported()) {
        box.classList.add('d-none');
        return;
    }

    try {
        mrPendingSegments = await MRIndexedDB.getAllPendingSegments();
    } catch (err) {
        console.warn('[MeetingRecorder] Konnte pending_segments nicht lesen:', err);
        return;
    }

    if (!mrPendingSegments || mrPendingSegments.length === 0) {
        box.classList.add('d-none');
        listEl.innerHTML = '';
        if (badgeEl) badgeEl.textContent = '0';
        return;
    }

    box.classList.remove('d-none');
    if (badgeEl) badgeEl.textContent = String(mrPendingSegments.length);
    const readOnly = !canManageMeetings();

    listEl.innerHTML = mrPendingSegments.map(seg => {
        const isUploading = seg.status === 'uploading';
        const statusBadge = isUploading
            ? '<span class="badge bg-primary">Übertragung läuft…</span>'
            : '<span class="badge bg-danger">Ausstehend / Fehler</span>';
        const errText = seg.lastError ? `<div class="text-danger small mt-1" style="font-size: 0.72rem;">${escapeHtml(seg.lastError)}</div>` : '';
        return `
            <div class="p-2 bg-white rounded border" data-pending-seg="${seg.segmentNumber}">
                <div class="d-flex justify-content-between align-items-center gap-2 flex-wrap">
                    <div class="small">
                        <strong>Segment ${seg.segmentNumber}</strong>
                        <span class="text-muted ms-1">(${formatBytes(seg.size)})</span>
                    </div>
                    ${statusBadge}
                </div>
                ${errText}
                <div class="d-flex gap-1 mt-2 flex-wrap">
                    <button type="button" class="btn btn-primary btn-sm py-0 px-2 mr-pending-retry-btn" id="mr-retry-seg-${seg.segmentNumber}" data-seg="${seg.segmentNumber}" aria-label="Erneut senden – Segment ${seg.segmentNumber}" ${isUploading || readOnly ? 'disabled' : ''}>
                        <i class="fas fa-redo me-1" aria-hidden="true"></i>Erneut senden
                    </button>
                    <button type="button" class="btn btn-outline-secondary btn-sm py-0 px-2 mr-pending-download-btn" data-seg="${seg.segmentNumber}" aria-label="Audio sichern – Segment ${seg.segmentNumber}">
                        <i class="fas fa-download me-1" aria-hidden="true"></i>Audio sichern
                    </button>
                    <button type="button" class="btn btn-outline-danger btn-sm py-0 px-2 mr-pending-delete-btn" data-seg="${seg.segmentNumber}" aria-label="Verwerfen – Segment ${seg.segmentNumber}" ${readOnly ? 'disabled' : ''}>
                        <i class="fas fa-trash me-1" aria-hidden="true"></i>Verwerfen
                    </button>
                </div>
            </div>
        `;
    }).join('');

    listEl.querySelectorAll('.mr-pending-retry-btn').forEach(btn => {
        btn.addEventListener('click', async () => {
            const segNum = parseInt(btn.getAttribute('data-seg'), 10);
            const entry = await MRIndexedDB.getPendingSegment(segNum);
            if (!entry || !entry.blob) {
                showToast('Audio-Daten für dieses Segment nicht mehr gefunden.', 'danger');
                return;
            }
            const run = () => sendAudioChunkToCloudflare(entry.blob, segNum, entry.mimeType);
            if (typeof UIButtonKit !== 'undefined' && typeof UIButtonKit.withLoading === 'function') {
                await UIButtonKit.withLoading(`#mr-retry-seg-${segNum}`, run);
            } else {
                await run();
            }
        });
    });

    listEl.querySelectorAll('.mr-pending-download-btn').forEach(btn => {
        btn.addEventListener('click', async () => {
            const segNum = parseInt(btn.getAttribute('data-seg'), 10);
            const entry = await MRIndexedDB.getPendingSegment(segNum);
            if (!entry || !entry.blob) return;
            const ext = getAudioFileExtension(entry.mimeType || entry.blob.type);
            const dateStr = new Date().toISOString().substring(0, 10);
            const url = URL.createObjectURL(entry.blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `Sitzung_${dateStr}_Segment_${segNum}.${ext}`;
            document.body.appendChild(a);
            a.click();
            setTimeout(() => {
                document.body.removeChild(a);
                URL.revokeObjectURL(url);
            }, 100);
        });
    });

    listEl.querySelectorAll('.mr-pending-delete-btn').forEach(btn => {
        btn.addEventListener('click', async () => {
            const segNum = parseInt(btn.getAttribute('data-seg'), 10);
            const ok = await confirmAction({
                title: 'Audio-Segment verwerfen',
                message: `Möchtest du das gesicherte <b>Segment ${segNum}</b> unwiderruflich aus dem Browser löschen?`,
                type: 'danger',
                confirmText: 'Verwerfen',
                cancelText: 'Abbrechen'
            });
            if (!ok) return;
            await MRIndexedDB.deletePendingSegment(segNum);
            await refreshPendingSegmentsUi();
            showToast(`Segment ${segNum} entfernt.`, 'info');
        });
    });
}

// =========================================================================
// TEILNEHMERLISTE & PROMPT-GENERATOR
// =========================================================================
function renderSpeakersList() {
    const container = document.getElementById('mr-speakers-list');
    if (!container) return;

    const speakers = loadSpeakers();
    container.innerHTML = speakers.map(s => `
        <div class="mr-speaker-item p-2 d-flex align-items-center justify-content-between ${s.present ? '' : 'absent'}">
            <div class="form-check d-flex align-items-center gap-2 mb-0 flex-grow-1" style="min-width: 0;">
                <input class="form-check-input mr-speaker-check" type="checkbox" id="speaker-${escapeHtml(s.id)}" data-id="${escapeHtml(s.id)}" ${s.present ? 'checked' : ''} style="cursor: pointer;">
                ${s.avatar_url ? `
                    <img src="${escapeHtml(s.avatar_url)}" alt="${escapeHtml(s.name)}" width="28" height="28" loading="lazy" decoding="async" class="rounded-circle border flex-shrink-0" style="width: 28px; height: 28px; object-fit: cover;">
                ` : `
                    <div class="rounded-circle ${s.isGuest ? 'bg-info-subtle text-info-emphasis' : 'bg-primary-subtle text-primary'} d-flex align-items-center justify-content-center flex-shrink-0" style="width: 28px; height: 28px; font-size: 0.72rem;" aria-hidden="true">
                        <i class="fas ${s.isGuest ? 'fa-user-tag' : 'fa-user-tie'}" aria-hidden="true"></i>
                    </div>
                `}
                <label class="form-check-label d-flex flex-column" for="speaker-${escapeHtml(s.id)}" style="cursor: pointer; line-height: 1.25; min-width: 0;">
                    <div class="d-flex align-items-center gap-2 flex-wrap">
                        <span class="fw-bold ${s.present ? 'text-dark' : 'text-muted text-decoration-line-through'} small">${escapeHtml(s.name)}</span>
                        <span class="badge ${s.isGuest ? 'bg-info text-dark' : 'bg-primary-subtle text-primary border'} py-0 px-1" style="font-size: 0.68rem;">${escapeHtml(s.role)}</span>
                    </div>
                    <span class="text-muted text-truncate" style="font-size: 0.72rem;">${escapeHtml(s.department || '')}</span>
                </label>
            </div>
            ${s.isGuest ? `
                <button type="button" class="btn btn-outline-danger btn-sm py-0 px-1 border-0 mr-remove-guest-btn ms-2" data-id="${escapeHtml(s.id)}" title="Gast entfernen" aria-label="Gast ${escapeHtml(s.name)} entfernen">
                    <i class="fas fa-times" aria-hidden="true"></i>
                </button>
            ` : ''}
        </div>
    `).join('');

    container.querySelectorAll('.mr-speaker-check').forEach(chk => {
        chk.addEventListener('change', (e) => {
            const id = e.target.getAttribute('data-id');
            const speakersList = loadSpeakers();
            const sp = speakersList.find(item => item.id === id);
            if (sp) {
                sp.present = e.target.checked;
                saveSpeakers(speakersList);
                renderSpeakersList();
                updateTranscriptDisplay();
            }
        });
    });

    container.querySelectorAll('.mr-remove-guest-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            const id = btn.getAttribute('data-id');
            let speakersList = loadSpeakers();
            speakersList = speakersList.filter(item => item.id !== id);
            saveSpeakers(speakersList);
            renderSpeakersList();
            updateTranscriptDisplay();
            showToast('Gast entfernt.', 'info');
        });
    });
}

// Generiert den Prompt dynamisch aus der aktuellen Vorstands-/Teilnehmerliste
function generatePromptText(transcript) {
    const speakers = loadSpeakers();
    const presentSpeakers = speakers.filter(s => s.present);
    const absentSpeakers = speakers.filter(s => !s.present);

    const speakerMatrix = presentSpeakers.length > 0
        ? presentSpeakers.map(s => `- **${s.name}** (${s.role}): ${s.department || 'Allgemeine Vorstandsthemen'}`).join('\n')
        : '- Keine Teilnehmer explizit markiert';

    const absentList = absentSpeakers.length > 0
        ? absentSpeakers.map(s => `${s.name} (${s.role})`).join(', ')
        : 'Keine (vollzählig)';

    const departmentHints = presentSpeakers.length > 0
        ? presentSpeakers.map(s => `${s.department || 'Allgemeine Vorstandsthemen'} -> ${s.name} (${s.role})`).join('; ')
        : 'nur die im Transkript ausdrücklich genannten Personen';

    const firstNamesList = presentSpeakers.length > 0
        ? presentSpeakers.map(s => `"${String(s.name || '').trim().split(/\s+/)[0]}"`).filter(Boolean).join(', ')
        : '';

    const secretaryName = resolveSecretaryName(presentSpeakers);

    return `Hier ist das gesammelte Transkript unseres Meetings (automatisch aus dem Schweizerdeutschen übersetzt). Bitte generiere daraus ein präzises, professionelles Ergebnisprotokoll im Schweizer Hochdeutsch (ohne 'ß'). Stelle sicher, dass alle Namen korrekt geschrieben sind.

WICHTIG: Verwende das folgende Muster-Protokoll der Sportschützen Muhen AUSSCHLIESSLICH als Stil-, Format- und Layoutvorlage. Übernimm daraus KEINE Namen, Daten, Orte, Beschlüsse oder Traktanden in das neue Protokoll!

--- MUSTER-PROTOKOLL (NUR STILVORLAGE) ANFANG ---
${PROTOKOLL_MUSTER}
--- MUSTER-PROTOKOLL (NUR STILVORLAGE) ENDE ---

ANWESENDE TEILNEHMER (AKTUELLE ROLLEN- & SPRECHERZUWEISUNG):
${speakerMatrix}

Abwesend / Entschuldigt: ${absentList}

VERBINDLICHE REGELN FÜR DIE SPRECHER- & AUFGABEN-ZUORDNUNG:
1. Ordne Wortmeldungen, Beschlüsse und Aufträge im Protokoll gezielt den oben definierten anwesenden Teilnehmern zu. Verwende keine Namen aus dem Muster-Protokoll, sofern sie nicht in der obigen Teilnehmerliste oder ausdrücklich im Transkript vorkommen.
2. Berücksichtige die jeweiligen Ressorts der anwesenden Personen: ${departmentHints}.
3. Achte auf typische Schweizerdeutsche Namensanreden oder Kurzformen im Transkript${firstNamesList ? ` (z.B. bezogen auf ${firstNamesList})` : ''} und leite daraus die sprechende bzw. beauftragte Person ab. Bei Unsicherheit kennzeichne die Zuordnung transparent (z.B. "[zu prüfen]").
4. Aufgabenliste am Ende ("Aufgaben:"): Jede Aufgabe muss einer konkreten Person aus der obigen Teilnehmerliste zugewiesen werden im Format: "[Aufgabe] - [Verantwortliche Person]".

Richte dich bei der Formatierung und Gliederung streng nach dieser Struktur:
1. Header: Nummer der Vorstandsitzung (falls bekannt, sonst "[Nr.]"), Ort, Datum, Uhrzeit und Teilnehmer (ausschliesslich die oben genannten anwesenden Personen).
2. Traktandenliste: Nummerierte Liste der tatsächlich behandelten Themen.
3. Detailinhalt pro Traktandum: Sachliche Textabsätze mit Beschlüssen, Diskussionspunkten und den jeweils vereinbarten Aufgaben.
4. Aufgabenliste am Ende: Eine saubere, übersichtliche Liste ("Aufgaben:") mit allen Aufgaben und den jeweils verantwortlichen Personen.
5. Signatur am Ende:
Sportschützen Muhen
Der Aktuar:
${secretaryName}

Hier ist das neue Transkript, das du verarbeiten sollst:
${transcript || '[Noch kein Transkript vorhanden. Starte die Aufnahme oder lade eine Audiodatei hoch...]'}`;
}

// Einstellungen speichern
function updateEngineConfigVisibility() {
    const isGemini = mrSelectedEngine === 'gemini';
    const fbWrap = document.getElementById('mr-fallback-toggle-wrap');
    const privNote = document.getElementById('mr-gemini-privacy-note');
    if (fbWrap) fbWrap.classList.toggle('d-none', !isGemini);
    if (privNote) privNote.classList.toggle('d-none', !isGemini);
}

function saveSettings() {
    const intervalEl = document.getElementById('mr-interval-select');
    const rawInterval = parseInt(intervalEl ? intervalEl.value : '', 10);
    const interval = MR_ALLOWED_INTERVALS.includes(rawInterval) ? rawInterval : MR_DEFAULT_INTERVAL;

    const engineEl = document.getElementById('mr-engine-select');
    const engine = engineEl && engineEl.value === 'whisper' ? 'whisper' : 'gemini';

    const fbCheckEl = document.getElementById('mr-whisper-fallback-check');
    const allowFallback = fbCheckEl ? Boolean(fbCheckEl.checked) : true;

    try { localStorage.setItem('portal_whisper_worker_url', DEFAULT_WHISPER_WORKER_URL); } catch (_) {}
    try { localStorage.removeItem('mr_worker_url'); } catch (_) {}
    try { localStorage.setItem('portal_whisper_interval', String(interval)); } catch (_) {}
    try { localStorage.setItem('mr_transcribe_engine', engine); } catch (_) {}
    try { localStorage.setItem('mr_whisper_fallback', allowFallback ? 'true' : 'false'); } catch (_) {}

    mrSelectedInterval = interval;
    mrSelectedEngine = engine;
    mrAllowWhisperFallback = allowFallback;
    updateEngineConfigVisibility();

    showToast('Einstellungen erfolgreich gespeichert!', 'success');
}

// Live-Erreichbarkeits-Check für Google Gemini Audio (nutzt bestehende recommended_chain im Worker)
async function testAudioModelReachability() {
    if (!canManageMeetings()) {
        showToast('Für den Live-Test benötigst du die Berechtigung meeting.manage.', 'warning');
        return;
    }

    const executeTest = async () => {
        const chip = document.getElementById('mr-ai-status-chip');
        if (chip) {
            chip.className = 'badge rounded-pill bg-secondary-subtle text-secondary border border-secondary-subtle px-3 py-2';
            chip.innerHTML = '<span class="spinner-border spinner-border-sm me-1" role="status"></span>Teste Audio-Modell...';
        }

        const endpoint = getWorkerAudioEndpoint('health_audio');
        logToConsole('Starte Live-Erreichbarkeitstest für Google Gemini Audio (0.1s WAV-Ping)...', 'info');

        try {
            const accessToken = typeof window.getPortalAccessToken === 'function' ? await window.getPortalAccessToken() : '';
            const res = await fetch(endpoint, {
                method: 'GET',
                headers: accessToken ? { 'Authorization': `Bearer ${accessToken}` } : {}
            });

            if (res.status === 404 || res.status === 405) {
                throw new Error(`HTTP ${res.status}: Der Live-Worker kennt "action=health_audio" noch nicht – bitte WORKER/v1-vorstand.js in Cloudflare (v1-vorstand-api) deployen.`);
            }
            if (!res.ok) {
                let msg = `HTTP ${res.status} (${res.statusText})`;
                try {
                    const errJson = await res.json();
                    if (errJson && errJson.error) msg = errJson.error;
                } catch (_) {}
                throw new Error(msg);
            }

            const data = await res.json();
            if (data.ok) {
                const text = `Gemini Audio OK (${data.modelUsed} · ${data.latencyMs} ms)`;
                if (chip) {
                    chip.className = 'badge rounded-pill bg-success-subtle text-success border border-success-subtle px-3 py-2';
                    chip.innerHTML = `<i class="fas fa-check-circle me-1" aria-hidden="true"></i>${escapeHtml(text)}`;
                }
                logToConsole(`Audio-Test erfolgreich: ${text}. Fallback-Kette: ${(data.recommendedChain || []).join(' → ') || 'Standard'}. Whisper-Fallback: ${data.whisperFallbackAvailable ? 'bereit' : 'nicht verfügbar'}.`, 'success');
                showToast(`Gemini Audio erreichbar (${data.modelUsed}, ${data.latencyMs} ms)!`, 'success');
            } else {
                const fbHint = data.whisperFallbackAvailable ? 'Whisper-Fallback bereit' : 'kein Fallback';
                if (chip) {
                    chip.className = 'badge rounded-pill bg-warning-subtle text-warning-emphasis border border-warning-subtle px-3 py-2';
                    chip.innerHTML = `<i class="fas fa-triangle-exclamation me-1" aria-hidden="true"></i>Gemini nicht erreichbar (${escapeHtml(fbHint)})`;
                }
                logToConsole(`Gemini Audio Test fehlgeschlagen: ${data.error || 'Unbekannter Fehler'}. ${fbHint}.`, 'warning');
                showToast(`Gemini Audio aktuell nicht erreichbar – ${fbHint}.`, 'warning');
            }
        } catch (err) {
            if (chip) {
                chip.className = 'badge rounded-pill bg-danger-subtle text-danger border border-danger-subtle px-3 py-2';
                chip.innerHTML = '<i class="fas fa-exclamation-triangle me-1" aria-hidden="true"></i>Audio-Test fehlgeschlagen';
            }
            logToConsole(`Audio-Modell-Test fehlgeschlagen: ${err.message}`, 'error');
            showToast(err.message, 'danger');
        }
    };

    if (typeof UIButtonKit !== 'undefined' && typeof UIButtonKit.withLoading === 'function') {
        await UIButtonKit.withLoading('#mr-test-audio-model-btn', executeTest, { loadingText: 'Teste...' });
    } else {
        await executeTest();
    }
}

// =========================================================================
// LOGGING & DIALOG-HELPER (strikt UIConfirmKit, kein natives confirm/alert)
// =========================================================================
function logToConsole(message, type = 'info') {
    const timestamp = new Date().toLocaleTimeString('de-CH');
    mrLogs.push({ timestamp, message, type });

    const consoleMsg = `[MeetingRecorder][${timestamp}] ${message}`;
    if (type === 'error') console.error(consoleMsg);
    else if (type === 'warning') console.warn(consoleMsg);
    else console.log(consoleMsg);

    const consoleElem = document.getElementById('mr-log-console');
    if (consoleElem) {
        let colorClass = 'text-white';
        let prefix = 'ℹ️';
        if (type === 'success') { colorClass = 'text-success'; prefix = '✅'; }
        else if (type === 'warning') { colorClass = 'text-warning'; prefix = '⚠️'; }
        else if (type === 'error') { colorClass = 'text-danger'; prefix = '❌'; }
        else if (type === 'upload') { colorClass = 'text-info'; prefix = '📤'; }

        const logEntry = document.createElement('div');
        logEntry.className = `mb-1 ${colorClass}`;
        logEntry.innerHTML = `<span class="text-muted">[${timestamp}]</span> ${prefix} ${escapeHtml(message)}`;
        consoleElem.appendChild(logEntry);
        consoleElem.scrollTop = consoleElem.scrollHeight;
    }
}

async function confirmAction(options) {
    if (typeof UIConfirmKit !== 'undefined' && typeof UIConfirmKit.confirm === 'function') {
        return await UIConfirmKit.confirm(options);
    }
    logToConsole('Bestätigungsdialog (UIConfirmKit) ist nicht verfügbar – Aktion aus Sicherheitsgründen abgebrochen.', 'error');
    showToast('Dialog-Komponente nicht geladen. Bitte lade die Seite neu.', 'danger');
    return false;
}

async function alertUser(options) {
    if (typeof UIConfirmKit !== 'undefined' && typeof UIConfirmKit.alert === 'function') {
        await UIConfirmKit.alert(options);
        return;
    }
    const msg = typeof options === 'string' ? options : (options.message || options.title || '');
    const type = (typeof options === 'object' && options.type) ? options.type : 'warning';
    logToConsole(String(msg).replace(/<[^>]*>/g, ''), type === 'danger' ? 'error' : type);
    showToast(String(msg).replace(/<[^>]*>/g, ''), type);
}

// =========================================================================
// AUFNAHME STARTEN & STOPPEN
// =========================================================================
async function requestMicrophoneStream() {
    const micSelect = document.getElementById('mr-mic-select');
    const selectedDeviceId = micSelect ? micSelect.value : (localStorage.getItem('mr_mic_device_id') || '');

    const preferredAudio = {
        channelCount: 1,
        noiseSuppression: true,
        autoGainControl: true,
        echoCancellation: false
    };
    if (selectedDeviceId) {
        preferredAudio.deviceId = { exact: selectedDeviceId };
    }

    try {
        return await navigator.mediaDevices.getUserMedia({ audio: preferredAudio });
    } catch (err) {
        if (err && (err.name === 'OverconstrainedError' || err.name === 'NotFoundError')) {
            logToConsole(`Gewähltes Mikrofon oder Audio-Optionen nicht verfügbar (${err.name}). Weiche auf Standard-Einstellungen aus...`, 'warning');
            return await navigator.mediaDevices.getUserMedia({ audio: true });
        }
        throw err;
    }
}

function createMediaRecorderSafe(stream, mimeType) {
    const attempts = [];
    if (mimeType) {
        attempts.push({ mimeType, audioBitsPerSecond: 32000 });
        attempts.push({ mimeType });
    }
    attempts.push({ audioBitsPerSecond: 32000 });
    attempts.push({});

    for (const opts of attempts) {
        try {
            return Object.keys(opts).length > 0 ? new MediaRecorder(stream, opts) : new MediaRecorder(stream);
        } catch (err) {
            console.warn('[MeetingRecorder] MediaRecorder-Option abgelehnt:', opts, err.message);
        }
    }
    throw new Error('MediaRecorder konnte mit keinem unterstützten Audio-Format gestartet werden.');
}

async function startRecording() {
    if (!canManageMeetings()) {
        showToast('Du hast keine Berechtigung zum Starten einer Aufnahme (meeting.manage erforderlich).', 'warning');
        return;
    }

    const workerUrl = getWhisperWorkerUrl();
    if (!workerUrl) {
        showToast('Cloudflare Worker URL nicht konfiguriert.', 'warning');
        return;
    }

    // Prüfen, ob noch ein altes Transkript vorhanden ist
    if (mrTranscripts.length > 0) {
        const meta = getSessionMeta();
        const lastRecorded = meta.lastRecordedAt ? new Date(meta.lastRecordedAt) : null;
        const now = new Date();
        const isOld = lastRecorded && (
            (now - lastRecorded) > (3 * 3600 * 1000) ||
            now.toDateString() !== lastRecorded.toDateString()
        );

        if (isOld) {
            const dateStr = lastRecorded.toLocaleDateString('de-CH', { day: '2-digit', month: '2-digit', year: 'numeric' });
            const timeStr = lastRecorded.toLocaleTimeString('de-CH', { hour: '2-digit', minute: '2-digit' });

            const startFresh = await confirmAction({
                title: 'Bestehendes Transkript vorhanden',
                message: `Es ist noch ein Transkript vom <b>${dateStr} um ${timeStr} Uhr</b> (${mrTranscripts.length} Segmente) vorhanden.<br><br>Möchtest du eine <b>neue Sitzung starten</b> (altes Transkript verwerfen) oder die <b>vorherige Sitzung fortsetzen</b>?`,
                type: 'warning',
                confirmText: 'Neue Sitzung starten',
                cancelText: 'Sitzung fortsetzen',
                focusCancel: false
            });

            if (startFresh) {
                await resetSessionState(true);
            } else {
                mrElapsedTime = meta.totalElapsedSeconds || mrElapsedTime || 0;
            }
        } else if (meta.totalElapsedSeconds) {
            mrElapsedTime = meta.totalElapsedSeconds;
        }
    }

    if (mrTranscripts.length === 0 && mrPendingSegments.length === 0) {
        const consoleElem = document.getElementById('mr-log-console');
        if (consoleElem) consoleElem.innerHTML = '';
        mrLogs = [];
    }

    logToConsole('Starte Initialisierung der Sprachaufnahme...', 'info');
    logToConsole(`Worker-Schnittstelle: ${workerUrl}`, 'info');
    logToConsole(`Segmentierungs-Intervall: ${mrSelectedInterval / 60000} Minuten (Smart Pause aktiv)`, 'info');

    if (!window.isSecureContext) {
        logToConsole('Aufnahme blockiert: Kein sicherer Kontext (HTTPS oder localhost).', 'error');
        showToast('Aufnahme nicht möglich: Mikrofon-Zugriff erfordert HTTPS oder localhost.', 'danger');
        return;
    }

    try {
        logToConsole('Fordere Mikrofon-Berechtigungen an...', 'info');
        const stream = await requestMicrophoneStream();
        mrActiveStream = stream;
        logToConsole('Mikrofon-Berechtigung erteilt.', 'success');

        // Geräteliste nach erteilter Berechtigung aktualisieren (Gerätenamen jetzt sichtbar)
        populateMicrophoneList();

        const audioTracks = stream.getAudioTracks();
        if (audioTracks && audioTracks.length > 0) {
            const track = audioTracks[0];
            const settings = track.getSettings();
            logToConsole(`Audio-Quelle: "${track.label || 'Standard-Mikrofon'}"`, 'info');
            if (settings.sampleRate) logToConsole(`Sample-Rate: ${settings.sampleRate} Hz`, 'info');
            if (settings.channelCount) logToConsole(`Kanäle: ${settings.channelCount}`, 'info');
            if (settings.echoCancellation !== undefined) logToConsole(`Echo-Unterdrückung: ${settings.echoCancellation ? 'aktiv' : 'inaktiv'}`, 'info');

            track.onended = () => {
                if (mrIsRecordingActive) {
                    logToConsole('Mikrofon-Verbindung unerwartet getrennt. Aufnahme wird sicher beendet und gesichert...', 'error');
                    showToast('Mikrofon getrennt – laufendes Segment wird gesichert.', 'warning');
                    stopRecording();
                }
            };
        }

        const preferredMime = getSupportedAudioMimeType();
        mrMediaRecorder = createMediaRecorderSafe(stream, preferredMime);
        mrActiveMimeType = mrMediaRecorder.mimeType || preferredMime || 'audio/webm';
        logToConsole(`Verwende Codec-Format: ${mrActiveMimeType} (Ziel: ~32 kbps Mono)`, 'info');

        mrAudioChunks = [];
        mrSegmentCounter = getNextSegmentNumber();
        mrIsRecordingActive = true;
        mrIsRotating = false;
        mrPendingRotationSince = null;

        updateTranscriptDisplay();

        // Chunks alle 5s direkt in IndexedDB spoolen (Crash-Schutz)
        mrMediaRecorder.ondataavailable = (event) => {
            if (event.data && event.data.size > 0) {
                const segNumForChunk = mrSegmentCounter;
                mrAudioChunks.push(event.data);
                MRIndexedDB.appendLiveChunk(segNumForChunk, event.data, mrActiveMimeType).catch(err => {
                    console.warn('[MeetingRecorder] IndexedDB-Chunk konnte nicht gesichert werden:', err);
                });
            }
        };

        // OnStop-Callback
        mrMediaRecorder.onstop = async () => {
            const completedSegNum = mrSegmentCounter;
            const completedMime = mrActiveMimeType;
            const audioBlob = new Blob(mrAudioChunks, { type: completedMime });
            mrAudioChunks = [];
            mrIsRotating = false;

            logToConsole(`Segment ${completedSegNum} fertiggestellt: ${formatBytes(audioBlob.size)}, Format = ${audioBlob.type || completedMime}`, audioBlob.size > 0 ? 'success' : 'warning');

            if (audioBlob.size > 0) {
                // Sofort in pending_segments sichern, BEVOR live_chunks entfernt werden
                try {
                    await MRIndexedDB.savePendingSegment({
                        segmentNumber: completedSegNum,
                        blob: audioBlob,
                        mimeType: completedMime,
                        size: audioBlob.size,
                        createdAt: new Date().toISOString(),
                        status: 'uploading',
                        lastError: null
                    });
                    await MRIndexedDB.clearLiveChunksForSegment(completedSegNum);
                    await refreshPendingSegmentsUi();
                } catch (idbErr) {
                    logToConsole(`Warnung: Segment ${completedSegNum} konnte nicht in IndexedDB gesichert werden: ${idbErr.message}`, 'warning');
                }

                if (audioBlob.size > 20 * 1024 * 1024) {
                    logToConsole(`Warnung: Segment ${completedSegNum} ist sehr gross (${formatBytes(audioBlob.size)}). Übertragung könnte das 25-MB-Limit erreichen.`, 'warning');
                }

                // Nicht blockierend übertragen
                sendAudioChunkToCloudflare(audioBlob, completedSegNum, completedMime);
            } else {
                await MRIndexedDB.clearLiveChunksForSegment(completedSegNum).catch(() => {});
                logToConsole(`Warnung: Segment ${completedSegNum} war leer.`, 'warning');
            }

            if (mrIsRecordingActive) {
                try {
                    mrSegmentCounter = Math.max(mrSegmentCounter + 1, getNextSegmentNumber());
                    mrMediaRecorder.start(MR_TIMESLICE_MS);
                    logToConsole(`Aufnahme für Segment ${mrSegmentCounter} läuft...`, 'success');
                } catch (err) {
                    logToConsole(`Kritischer Fehler beim Neustart für Segment ${mrSegmentCounter}: ${err.message}`, 'error');
                    showToast('Fehler bei der Segment-Fortführung.', 'danger');
                    stopRecording();
                }
            } else {
                logToConsole('Aufnahme-Prozess vollständig beendet.', 'success');
            }
        };

        // Tab-Verlustschutz & Screen Wake Lock aktivieren
        window.addEventListener('beforeunload', handleBeforeUnload);
        requestWakeLock();

        // Aufnahmestart mit 5-Sekunden-Timeslice
        mrMediaRecorder.start(MR_TIMESLICE_MS);
        logToConsole(`Aufnahme für Segment ${mrSegmentCounter} erfolgreich gestartet (5s IndexedDB-Sicherung aktiv).`, 'success');

        // Live-VU-Meter & Stille-Erkennung starten
        startAudioMeter(stream);

        // Intervall-Timer setzt nur den Smart-Pause-Wunsch; falls kein Analyser läuft, wird direkt geschnitten
        if (mrIntervalTimer) clearInterval(mrIntervalTimer);
        mrIntervalTimer = setInterval(() => {
            if (!mrMediaRecorder || mrMediaRecorder.state !== 'recording' || mrIsRotating) return;
            if (mrAnalyserNode) {
                if (mrPendingRotationSince === null) {
                    mrPendingRotationSince = Date.now();
                    logToConsole(`Intervall erreicht – warte auf kurze Sprechpause für Segmentwechsel (max. ${MR_ROTATION_GRACE_MS / 1000}s)...`, 'info');
                }
            } else {
                logToConsole(`Rotations-Intervall erreicht. Beende Segment ${mrSegmentCounter}...`, 'info');
                mrIsRotating = true;
                mrMediaRecorder.stop();
            }
        }, mrSelectedInterval);

        // UI Updates
        document.getElementById('mr-start-btn').disabled = true;
        document.getElementById('mr-stop-btn').disabled = false;
        const micSel = document.getElementById('mr-mic-select');
        if (micSel) micSel.disabled = true;

        const statusField = document.getElementById('mr-status');
        statusField.innerHTML = '<span class="mr-pulse-dot me-1"></span> Status: Aufnahme läuft...';
        statusField.classList.add('recording-active');
        document.getElementById('mr-status-graphic').classList.add('recording');

        mrStartTime = Date.now() - (mrElapsedTime * 1000);
        if (mrRecordingTimer) clearInterval(mrRecordingTimer);
        mrRecordingTimer = setInterval(() => {
            mrElapsedTime = Math.floor((Date.now() - mrStartTime) / 1000);
            updateTimerDisplay();
        }, 1000);

        showToast('Sprachaufnahme gestartet.', 'success');
    } catch (err) {
        stopAudioMeter();
        releaseWakeLock();
        if (mrActiveStream) {
            mrActiveStream.getTracks().forEach(t => t.stop());
            mrActiveStream = null;
        }
        mrIsRecordingActive = false;
        logToConsole(`Fehler beim Zugriff auf Audio-Hardware: ${err.message}`, 'error');
        showToast('Fehler beim Starten der Aufnahme.', 'danger');
        console.error(err);
        await alertUser({
            title: 'Mikrofon-Zugriff fehlgeschlagen',
            message: 'Der Mikrofon-Zugriff wurde verweigert oder wird nicht unterstützt:<br><b>' + escapeHtml(err.message) + '</b>',
            type: 'danger'
        });
    }
}

function stopRecording() {
    if (!mrIsRecordingActive && (!mrMediaRecorder || mrMediaRecorder.state === 'inactive')) {
        return;
    }

    logToConsole('Stoppe Aufnahme...', 'info');
    mrIsRecordingActive = false;
    mrPendingRotationSince = null;
    mrIsRotating = false;

    window.removeEventListener('beforeunload', handleBeforeUnload);
    stopAudioMeter();
    releaseWakeLock();

    if (mrIntervalTimer) {
        clearInterval(mrIntervalTimer);
        mrIntervalTimer = null;
    }

    if (mrMediaRecorder && mrMediaRecorder.state !== 'inactive') {
        try {
            mrMediaRecorder.stop();
        } catch (err) {
            logToConsole(`Fehler beim Stoppen des MediaRecorders: ${err.message}`, 'warning');
        }
    }

    if (mrActiveStream) {
        mrActiveStream.getTracks().forEach(track => {
            track.onended = null;
            track.stop();
        });
        mrActiveStream = null;
    }

    if (mrRecordingTimer) {
        clearInterval(mrRecordingTimer);
        mrRecordingTimer = null;
    }

    const meta = getSessionMeta();
    meta.lastRecordedAt = new Date().toISOString();
    meta.totalElapsedSeconds = mrElapsedTime;
    meta.segmentCount = mrTranscripts.length;
    saveSessionMeta(meta);

    const startBtn = document.getElementById('mr-start-btn');
    const stopBtn = document.getElementById('mr-stop-btn');
    const micSel = document.getElementById('mr-mic-select');
    if (startBtn) startBtn.disabled = !canManageMeetings();
    if (stopBtn) stopBtn.disabled = true;
    if (micSel) micSel.disabled = !canManageMeetings();

    const statusField = document.getElementById('mr-status');
    if (statusField) {
        statusField.innerHTML = '<span class="mr-pulse-dot me-1 bg-secondary"></span> Status: Beendet. Letztes Segment wird transkribiert...';
        statusField.classList.remove('recording-active');
    }
    const graphic = document.getElementById('mr-status-graphic');
    if (graphic) graphic.classList.remove('recording');

    showToast('Aufnahme beendet. Letztes Segment wird verarbeitet...', 'info');
}

// =========================================================================
// AUDIO-DATEI-UPLOAD (BACKUP)
// =========================================================================
async function uploadAudioFile() {
    if (!canManageMeetings()) {
        showToast('Du hast keine Berechtigung zum Hochladen von Audiodateien (meeting.manage erforderlich).', 'warning');
        return;
    }

    const inputEl = document.getElementById('mr-audio-upload-input');
    const file = inputEl && inputEl.files ? inputEl.files[0] : null;
    if (!file) {
        showToast('Bitte wähle zuerst eine Audiodatei aus.', 'warning');
        return;
    }

    if (file.size > MR_MAX_AUDIO_UPLOAD_BYTES) {
        await alertUser({
            title: 'Datei zu gross',
            message: `Die ausgewählte Datei ist <b>${formatBytes(file.size)}</b> gross (maximal <b>24 MB</b> pro Segment).<br><br>Tipp: Teile die Aufnahme kurz in kleinere Abschnitte (z. B. je 10–15 Minuten) auf oder konvertiere sie in MP3/M4A mit niedrigerer Bitrate.`,
            type: 'warning'
        });
        return;
    }

    const nextSegNum = getNextSegmentNumber();
    mrSegmentCounter = Math.max(mrSegmentCounter, nextSegNum);
    const mimeType = file.type || 'audio/mp4';

    const run = async () => {
        logToConsole(`Starte Upload der Audiodatei "${file.name}" (${formatBytes(file.size)}) als Segment ${nextSegNum}...`, 'upload');
        try {
            await MRIndexedDB.savePendingSegment({
                segmentNumber: nextSegNum,
                blob: file,
                mimeType,
                size: file.size,
                createdAt: new Date().toISOString(),
                status: 'uploading',
                lastError: null
            });
            await refreshPendingSegmentsUi();
        } catch (idbErr) {
            logToConsole(`Warnung: Datei konnte nicht in IndexedDB zwischengespeichert werden: ${idbErr.message}`, 'warning');
        }

        const ok = await sendAudioChunkToCloudflare(file, nextSegNum, mimeType);
        if (ok && inputEl) {
            inputEl.value = '';
        }
    };

    if (typeof UIButtonKit !== 'undefined' && typeof UIButtonKit.withLoading === 'function') {
        await UIButtonKit.withLoading('#mr-upload-audio-btn', run);
    } else {
        await run();
    }
}

// =========================================================================
// AUDIO TRANSKRIPTION (GEMINI AUDIO FREE TIER & CLOUDFLARE WHISPER)
// =========================================================================
function buildSpeakersJsonPayload() {
    const present = loadSpeakers().filter(s => s.present && s.name);
    return JSON.stringify(present.map(s => ({
        name: s.name,
        role: s.role || '',
        department: s.department || ''
    })));
}

function getKnownSpeakerLabelsFromTranscript() {
    const detected = extractDetectedSpeakers();
    return detected.map(d => d.label).slice(0, 20).join(', ');
}

async function sendAudioChunkToCloudflare(blob, segmentNumber, mimeTypeOverride) {
    const statusField = document.getElementById('mr-status');
    const mimeType = mimeTypeOverride || blob.type || mrActiveMimeType || 'audio/webm';
    const fileExt = getAudioFileExtension(mimeType);
    const initialPrompt = buildWhisperInitialPrompt();

    let activeEngine = mrSelectedEngine === 'whisper' ? 'whisper' : 'gemini';
    let workerUrl = getWorkerAudioEndpoint(activeEngine === 'gemini' ? 'transcribe_gemini' : 'transcribe');
    let switchedToLegacyWhisper = false;

    const buildFormDataForEngine = (engine) => {
        const fd = new FormData();
        fd.append('file', blob, `segment_${segmentNumber}.${fileExt}`);
        if (initialPrompt) fd.append('initial_prompt', initialPrompt);
        if (engine === 'gemini') {
            fd.append('mime_type', mimeType);
            fd.append('speakers_json', buildSpeakersJsonPayload());
            const knownLabels = getKnownSpeakerLabelsFromTranscript();
            if (knownLabels) fd.append('known_labels', knownLabels);
            fd.append('allow_whisper_fallback', mrAllowWhisperFallback ? '1' : '0');
        }
        return fd;
    };

    const maxRetries = 3;
    let attempt = 0;
    let success = false;
    let resultText = '';
    let lastErrorMessage = '';
    let usedProvider = '';
    let usedModel = '';
    let fallbackUsed = false;
    let fallbackReason = '';

    while (attempt < maxRetries && !success) {
        attempt++;
        if (attempt > 1) {
            const delay = Math.pow(2, attempt) * 1000; // 4s, 8s
            logToConsole(`Verbindungsfehler bei Segment ${segmentNumber}. Starte Versuch ${attempt}/${maxRetries} in ${delay / 1000} Sekunden...`, 'warning');
            await new Promise(resolve => setTimeout(resolve, delay));
        }

        // Token bei jedem Versuch frisch ziehen (schützt vor abgelaufenen JWTs bei langen Sitzungen)
        const accessToken = typeof window.getPortalAccessToken === 'function' ? await window.getPortalAccessToken() : '';
        const authHeaders = accessToken ? { 'Authorization': `Bearer ${accessToken}` } : {};
        const engineLabel = activeEngine === 'gemini' ? 'Google Gemini Audio' : 'Cloudflare Whisper';

        logToConsole(`[Versuch ${attempt}/${maxRetries}] Sende Segment ${segmentNumber} (${formatBytes(blob.size)}, .${fileExt}) an ${engineLabel}...`, 'upload');
        if (statusField && mrIsRecordingActive) {
            statusField.innerHTML = `<span class="spinner-border spinner-border-sm text-primary me-1" role="status"></span> Status: Sende Segment ${segmentNumber} (${engineLabel})...`;
        }

        const startTime = Date.now();
        try {
            const response = await fetch(workerUrl, {
                method: 'POST',
                headers: authHeaders,
                body: buildFormDataForEngine(activeEngine)
            });

            const latency = ((Date.now() - startTime) / 1000).toFixed(2);

            if (!response.ok) {
                let errorText = `Server-Fehler: HTTP ${response.status} (${response.statusText})`;
                try {
                    const errJson = await response.json();
                    if (errJson && errJson.error) {
                        errorText = `Server-Fehler: ${errJson.error}`;
                    }
                } catch (_) {}

                // Abwärtskompatibler Schutz falls Live-Worker noch vor v20 läuft
                if (activeEngine === 'gemini' && mrAllowWhisperFallback && !switchedToLegacyWhisper && (response.status === 400 || response.status === 404 || response.status === 405)) {
                    switchedToLegacyWhisper = true;
                    activeEngine = 'whisper';
                    workerUrl = getWorkerAudioEndpoint('transcribe');
                    fallbackUsed = true;
                    fallbackReason = 'Gemini Audio Route im Live-Worker noch nicht verfügbar (bitte Worker v20 deployen).';
                    logToConsole(`⚠️ ${fallbackReason} Weiche für Segment ${segmentNumber} automatisch auf Cloudflare Whisper aus...`, 'warning');
                    attempt = 0; // Sauber mit Whisper versuchen
                    continue;
                }

                if (response.status === 401) {
                    errorText += ' (Sitzung evtl. abgelaufen – beim nächsten Versuch wird das Token erneuert.)';
                }
                throw new Error(errorText);
            }

            const result = await response.json();
            usedProvider = result.provider || (activeEngine === 'gemini' ? 'gemini' : 'workers_ai_whisper');
            usedModel = result.modelUsed || '';
            if (result.fallbackUsed) {
                fallbackUsed = true;
                fallbackReason = result.fallbackReason || 'Gemini nicht verfügbar';
            }

            if (result.text && result.text.trim()) {
                resultText = result.text.trim();
                success = true;
                logToConsole(`Segment ${segmentNumber} erfolgreich transkribiert in ${latency}s (${usedProvider}${usedModel ? `: ${usedModel}` : ''}).`, 'success');
                if (fallbackUsed) {
                    logToConsole(`⚠️ Hinweis: Gemini nicht verfügbar (${fallbackReason}) – Segment ${segmentNumber} wurde über Cloudflare Whisper transkribiert (ohne Sprechertrennung).`, 'warning');
                    showToast(`Gemini nicht verfügbar – Segment ${segmentNumber} via Whisper transkribiert.`, 'warning', 'top-end', 5000);
                }
                logToConsole(`Transkript Segment ${segmentNumber}: "${resultText.substring(0, 100)}${resultText.length > 100 ? '...' : ''}"`, 'info');
            } else {
                logToConsole(`Warnung: Segment ${segmentNumber} Antwort erhalten in ${latency}s, aber kein Text erkannt (Stille).`, 'warning');
                success = true;
            }
        } catch (error) {
            const latency = ((Date.now() - startTime) / 1000).toFixed(2);
            lastErrorMessage = error.message || 'Unbekannter Übertragungsfehler';
            logToConsole(`Fehler bei Übertragung von Segment ${segmentNumber} (Dauer: ${latency}s): ${lastErrorMessage}`, 'error');
        }
    }

    if (success) {
        if (resultText) {
            const timeStr = new Date().toLocaleTimeString('de-CH', { hour: '2-digit', minute: '2-digit' });
            upsertTranscriptSegment(segmentNumber, resultText, timeStr);

            const meta = getSessionMeta();
            meta.lastRecordedAt = new Date().toISOString();
            meta.totalElapsedSeconds = mrElapsedTime;
            meta.segmentCount = mrTranscripts.length;
            if (!meta.startedAt) meta.startedAt = new Date().toISOString();
            saveSessionMeta(meta);

            updateTranscriptDisplay();
            showToast(`Segment ${segmentNumber} erfolgreich transkribiert.`, 'success');
        }

        await MRIndexedDB.deletePendingSegment(segmentNumber).catch(() => {});
        await refreshPendingSegmentsUi();

        if (statusField) {
            statusField.innerHTML = `<span class="mr-pulse-dot me-1 bg-success"></span> Status: Segment ${segmentNumber} verarbeitet.`;
        }
    } else {
        // Audio bleibt in IndexedDB erhalten für späteren Retry oder Download!
        try {
            await MRIndexedDB.savePendingSegment({
                segmentNumber,
                blob,
                mimeType,
                size: blob.size,
                createdAt: new Date().toISOString(),
                status: 'failed',
                lastError: lastErrorMessage || `Nach ${maxRetries} Versuchen fehlgeschlagen`
            });
            await refreshPendingSegmentsUi();
        } catch (_) {}

        logToConsole(`Segment ${segmentNumber} konnte nach ${maxRetries} Versuchen nicht übertragen werden. Das Audio wurde sicher im Browser (IndexedDB) gespeichert – du kannst es erneut senden oder herunterladen.`, 'error');
        showToast(`Segment ${segmentNumber} fehlgeschlagen – Audio wurde lokal gesichert.`, 'danger');

        if (statusField) {
            statusField.innerHTML = `<span class="mr-pulse-dot me-1 bg-danger"></span> Status: Fehler bei Segment ${segmentNumber} (lokal gesichert).`;
        }
    }

    setTimeout(() => {
        if (!statusField) return;
        if (mrIsRecordingActive) {
            statusField.innerHTML = '<span class="mr-pulse-dot me-1"></span> Status: Aufnahme läuft...';
        } else {
            statusField.innerHTML = '<span class="mr-pulse-dot me-1 bg-secondary"></span> Status: Bereit';
        }
    }, 4000);

    return success;
}

// =========================================================================
// ANZEIGE, KOPIEREN, EXPORT & RESET
// =========================================================================
function updateTimerDisplay() {
    const hrs = Math.floor(mrElapsedTime / 3600).toString().padStart(2, '0');
    const mins = Math.floor((mrElapsedTime % 3600) / 60).toString().padStart(2, '0');
    const secs = (mrElapsedTime % 60).toString().padStart(2, '0');
    const timerElem = document.getElementById('mr-timer');
    if (timerElem) {
        timerElem.textContent = `${hrs}:${mins}:${secs}`;
    }
}

// =========================================================================
// HUMAN-IN-THE-LOOP SPRECHER-ZUWEISUNG
// =========================================================================
const MR_SPEAKER_LINE_RE = /^(?:\[(\d{1,2}:\d{2}(?::\d{2})?)\]\s*)?([^:\n]{2,45}):\s+(.+)$/;

function escapeRegExp(str) {
    return String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function extractDetectedSpeakers() {
    if (!Array.isArray(mrTranscripts) || mrTranscripts.length === 0) return [];
    const knownSpeakers = loadSpeakers();
    const knownNameSet = new Set(knownSpeakers.map(s => String(s.name || '').trim().toLowerCase()));
    const map = new Map();

    mrTranscripts.forEach(seg => {
        const lines = String(seg.text || '').split(/\r?\n/);
        lines.forEach(rawLine => {
            const line = rawLine.trim();
            if (!line || line.startsWith('---')) return;
            const match = MR_SPEAKER_LINE_RE.exec(line);
            if (!match) return;
            const label = match[2].trim();
            const content = match[3].trim();
            if (!label || !content || /^(https?|http|mailto|hinweis|achtung|traktandum|aufgaben|ort|datum|uhrzeit)$/i.test(label)) {
                return;
            }
            if (!map.has(label)) {
                const isKnown = knownNameSet.has(label.toLowerCase());
                const isAnon = /^(sprecher|speaker|unbekannt|person|stimme)\b/i.test(label);
                map.set(label, {
                    label,
                    count: 0,
                    sample: '',
                    isKnown: isKnown && !isAnon
                });
            }
            const entry = map.get(label);
            entry.count++;
            if (!entry.sample && content.length >= 6) {
                entry.sample = content.length > 110 ? `${content.slice(0, 107)}...` : content;
            }
        });
    });

    return Array.from(map.values()).sort((a, b) => {
        if (a.isKnown !== b.isKnown) return a.isKnown ? 1 : -1;
        return b.count - a.count;
    });
}

function renderSpeakerAssignmentBox() {
    const box = document.getElementById('mr-speaker-assign-box');
    const listEl = document.getElementById('mr-speaker-assign-list');
    const undoBtn = document.getElementById('mr-speaker-undo-btn');
    if (!box || !listEl) return;

    if (undoBtn) {
        undoBtn.classList.toggle('d-none', !mrLastSpeakerSnapshot);
    }

    const detected = extractDetectedSpeakers();
    if (detected.length === 0) {
        box.classList.add('d-none');
        listEl.innerHTML = '';
        return;
    }

    box.classList.remove('d-none');
    const allSpeakers = loadSpeakers();
    const sortedSpeakers = [
        ...allSpeakers.filter(s => s.present),
        ...allSpeakers.filter(s => !s.present)
    ];
    const readOnly = !canManageMeetings();

    listEl.innerHTML = detected.map((item, idx) => {
        const badgeClass = item.isKnown
            ? 'bg-success-subtle text-success border border-success-subtle'
            : 'bg-warning-subtle text-warning-emphasis border border-warning-subtle';
        const optionsHtml = sortedSpeakers.map(s => {
            const absentSuffix = s.present ? '' : ' (abwesend)';
            const selected = s.name.toLowerCase() === item.label.toLowerCase() ? 'selected' : '';
            return `<option value="${escapeHtml(s.name)}" ${selected}>${escapeHtml(s.name)}${escapeHtml(absentSuffix)}</option>`;
        }).join('');

        return `
            <div class="p-2 bg-white rounded border" data-assign-idx="${idx}">
                <div class="d-flex justify-content-between align-items-start gap-2 flex-wrap">
                    <div style="min-width: 0; flex: 1 1 200px;">
                        <div class="d-flex align-items-center gap-2 flex-wrap">
                            <span class="badge ${badgeClass} fw-bold">${escapeHtml(item.label)}</span>
                            <span class="small text-muted">${item.count} ${item.count === 1 ? 'Meldung' : 'Meldungen'}</span>
                        </div>
                        ${item.sample ? `<div class="small text-muted fst-italic mt-1 text-truncate" title="${escapeHtml(item.sample)}">«${escapeHtml(item.sample)}»</div>` : ''}
                    </div>
                    <div class="mr-assign-controls d-flex gap-1 align-items-center flex-shrink-0">
                        <select class="form-select form-select-sm mr-assign-select" data-old-label="${escapeHtml(item.label)}" aria-label="Mitglied für ${escapeHtml(item.label)} auswählen" ${readOnly ? 'disabled' : ''}>
                            <option value="">Mitglied wählen…</option>
                            ${optionsHtml}
                            <option value="__custom__">Anderer Name…</option>
                        </select>
                        <button type="button" class="btn btn-primary btn-sm mr-assign-apply-btn" data-old-label="${escapeHtml(item.label)}" aria-label="Zuweisen für ${escapeHtml(item.label)}" ${readOnly ? 'disabled' : ''}>
                            Zuweisen
                        </button>
                    </div>
                </div>
            </div>
        `;
    }).join('');

    listEl.querySelectorAll('.mr-assign-apply-btn').forEach(btn => {
        btn.addEventListener('click', async () => {
            if (!canManageMeetings()) return;
            const oldLabel = btn.getAttribute('data-old-label');
            const row = btn.closest('[data-assign-idx]');
            const selectEl = row ? row.querySelector('.mr-assign-select') : null;
            if (!oldLabel || !selectEl) return;

            let newName = selectEl.value;
            if (!newName) {
                showToast('Bitte wähle zuerst eine Person aus.', 'warning');
                return;
            }
            if (newName === '__custom__') {
                if (typeof UIConfirmKit !== 'undefined' && typeof UIConfirmKit.prompt === 'function') {
                    const entered = await UIConfirmKit.prompt({
                        title: 'Eigenen Sprechernamen eingeben',
                        message: `Wie soll <b>${escapeHtml(oldLabel)}</b> im Transkript benannt werden?`,
                        placeholder: 'z.B. Herr Ly (AGV)',
                        confirmText: 'Zuweisen',
                        cancelText: 'Abbrechen'
                    });
                    if (!entered || typeof entered !== 'string' || !entered.trim()) return;
                    newName = entered.trim();
                } else {
                    return;
                }
            }
            if (newName === oldLabel) {
                showToast('Das Label hat bereits diesen Namen.', 'info');
                return;
            }
            reassignSpeakerLabel(oldLabel, newName);
        });
    });
}

function reassignSpeakerLabel(oldLabel, newName) {
    const cleanOld = String(oldLabel || '').trim();
    const cleanNew = String(newName || '').trim();
    if (!cleanOld || !cleanNew) return;

    mrLastSpeakerSnapshot = JSON.parse(JSON.stringify(mrTranscripts));
    const re = new RegExp(`^(\\[\\d{1,2}:\\d{2}(?::\\d{2})?\\]\\s*)?${escapeRegExp(cleanOld)}:\\s+`, 'gm');
    let replacedCount = 0;

    mrTranscripts = mrTranscripts.map(seg => {
        const updatedText = String(seg.text || '').replace(re, (_match, ts) => {
            replacedCount++;
            return `${ts || ''}${cleanNew}: `;
        });
        return { ...seg, text: updatedText };
    });

    if (replacedCount === 0) {
        mrLastSpeakerSnapshot = null;
        showToast(`Keine Zeilen für "${cleanOld}" gefunden.`, 'warning');
        return;
    }

    saveTranscriptsToStorage();
    updateTranscriptDisplay();
    logToConsole(`Sprecher zugewiesen: "${cleanOld}" → "${cleanNew}" (${replacedCount} Wortmeldungen aktualisiert).`, 'success');
    showToast(`"${cleanOld}" → "${cleanNew}" (${replacedCount}×) aktualisiert.`, 'success');
}

function undoLastSpeakerAssignment() {
    if (!mrLastSpeakerSnapshot) return;
    mrTranscripts = mrLastSpeakerSnapshot;
    mrLastSpeakerSnapshot = null;
    saveTranscriptsToStorage();
    updateTranscriptDisplay();
    logToConsole('Letzte Sprecher-Zuweisung rückgängig gemacht.', 'info');
    showToast('Sprecher-Zuweisung rückgängig gemacht.', 'info');
}

function updateTranscriptDisplay() {
    const fullText = getFormattedTranscriptText();

    const transcriptField = document.getElementById('mr-transcript-field');
    if (transcriptField) {
        transcriptField.value = fullText || 'Noch kein Transkript vorhanden. Starte die Aufnahme oder lade eine Audiodatei hoch...';
    }

    const promptField = document.getElementById('mr-prompt-field');
    if (promptField) {
        promptField.value = generatePromptText(fullText);
    }

    renderSpeakerAssignmentBox();
}

async function copyTextToClipboard(text, successMsg) {
    if (!navigator.clipboard || typeof navigator.clipboard.writeText !== 'function') {
        showToast('Zwischenablage wird in diesem Browser nicht unterstützt. Bitte markiere und kopiere den Text manuell.', 'warning');
        return;
    }
    try {
        await navigator.clipboard.writeText(text);
        showToast(successMsg, 'success');
    } catch (err) {
        console.error('[MeetingRecorder] Clipboard-Fehler:', err);
        showToast('Kopieren fehlgeschlagen. Bitte markiere den Text und kopiere ihn mit Strg+C.', 'danger');
    }
}

async function copyPrompt() {
    const promptField = document.getElementById('mr-prompt-field');
    if (!promptField) return;
    await copyTextToClipboard(promptField.value, 'Gemini Prompt in die Zwischenablage kopiert!');
}

async function copyTranscript() {
    const transcriptField = document.getElementById('mr-transcript-field');
    if (!transcriptField || !mrTranscripts.length) {
        showToast('Kein Transkript zum Kopieren vorhanden.', 'warning');
        return;
    }
    await copyTextToClipboard(transcriptField.value, 'Transkript in die Zwischenablage kopiert!');
}

function downloadTranscript() {
    const fullText = getFormattedTranscriptText();
    if (!fullText) {
        showToast('Kein Transkript zum Herunterladen vorhanden.', 'warning');
        return;
    }

    const dateStr = new Date().toISOString().substring(0, 10);
    const blob = new Blob([fullText], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);

    const a = document.createElement('a');
    a.href = url;
    a.download = `Transkript_Sitzung_${dateStr}.txt`;
    document.body.appendChild(a);
    a.click();

    setTimeout(() => {
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    }, 100);
}

function showToast(message, type = 'success', position = 'top-end', duration = 3000) {
    if (typeof window.showToastImpl === 'function') {
        return window.showToastImpl(message, type, position, duration);
    }
    if (type === 'success' && typeof showSuccess === 'function') {
        return showSuccess(message, duration, position);
    } else if (type === 'danger' && typeof showError === 'function') {
        return showError(message, duration, position);
    }

    const toast = document.createElement('div');
    toast.className = `custom-toast bg-${type === 'success' ? 'success' : type === 'warning' ? 'warning' : (type === 'info' ? 'info' : 'danger')}`;
    toast.setAttribute('role', 'status');
    toast.setAttribute('aria-live', 'polite');
    toast.style.position = 'fixed';
    toast.style.bottom = '20px';
    toast.style.right = '20px';
    toast.style.zIndex = '9999';
    toast.style.color = (type === 'warning' || type === 'info') ? '#212529' : 'white';
    toast.style.padding = '12px 24px';
    toast.style.borderRadius = '8px';
    toast.innerHTML = `<i class="fas fa-${type === 'success' ? 'check-circle' : 'exclamation-circle'} me-2" aria-hidden="true"></i>${escapeHtml(message)}`;
    document.body.appendChild(toast);
    setTimeout(() => toast.remove(), duration || 3000);
    return toast;
}

async function resetSession() {
    if (!canManageMeetings()) {
        showToast('Du hast keine Berechtigung zum Zurücksetzen der Sitzung (meeting.manage erforderlich).', 'warning');
        return;
    }

    const pendingCount = mrPendingSegments.length;
    const pendingHint = pendingCount > 0
        ? `<br><br><span class="text-danger fw-semibold">Achtung: Es werden auch ${pendingCount} lokal gesicherte Audio-Segment(e) aus IndexedDB gelöscht!</span>`
        : '';

    const proceed = await confirmAction({
        title: 'Sitzung zurücksetzen',
        message: `Möchtest du das gesamte Transkript und das generierte Protokoll unwiderruflich löschen und eine frische Sitzung beginnen?${pendingHint}`,
        type: 'danger',
        confirmText: 'Löschen',
        cancelText: 'Abbrechen'
    });

    if (!proceed) return;
    await resetSessionState(false);
}

async function resetSessionState(silent = false) {
    mrTranscripts = [];
    mrAudioChunks = [];
    mrSegmentCounter = 0;
    mrElapsedTime = 0;
    mrPendingRotationSince = null;
    mrLastSpeakerSnapshot = null;
    updateTimerDisplay();
    localStorage.removeItem('mr_active_transcripts');
    clearSessionMeta();

    try {
        await MRIndexedDB.clearAllLiveChunks();
        await MRIndexedDB.clearAllPendingSegments();
    } catch (err) {
        console.warn('[MeetingRecorder] IndexedDB konnte beim Reset nicht geleert werden:', err);
    }
    await refreshPendingSegmentsUi();

    const consoleElem = document.getElementById('mr-log-console');
    if (consoleElem) {
        consoleElem.innerHTML = '<div class="text-muted">[Sitzung zurückgesetzt. Bereit für Sprachaufnahme]</div>';
    }
    mrLogs = [];

    updateTranscriptDisplay();

    const protocolField = document.getElementById('mr-protocol-field');
    if (protocolField) protocolField.value = '';

    if (!silent) {
        logToConsole('Sitzung zurückgesetzt.', 'info');
        showToast('Sitzung zurückgesetzt.', 'success');
    }
}

// =========================================================================
// AUTOMATISCHE PROTOKOLL-GENERIERUNG (GEMINI)
// =========================================================================
async function generateProtocolAutomatically() {
    if (!canManageMeetings()) {
        showToast('Du hast keine Berechtigung zur Protokoll-Generierung (meeting.manage erforderlich).', 'warning');
        return;
    }

    const fullText = getFormattedTranscriptText();
    if (!fullText) {
        showToast('Kein Transkript zum Generieren vorhanden.', 'warning');
        return;
    }

    const executeGeneration = async () => {
        const protocolField = document.getElementById('mr-protocol-field');
        logToConsole('Sende Transkript an Gemini zur Protokoll-Erstellung...', 'info');

        try {
            const promptText = generatePromptText(fullText);

            const response = await apiFetch('news', 'action=generate_protocol', {
                method: 'POST',
                body: JSON.stringify({ prompt: promptText })
            });

            if (!response.ok) {
                let errorText = `Fehler bei der Verbindung zur Gemini-API (HTTP ${response.status})`;
                try {
                    const resJson = await response.json();
                    if (resJson && resJson.error) {
                        errorText = `Gemini-API Fehler: ${resJson.error}`;
                    }
                } catch (_) {}
                throw new Error(errorText);
            }

            const data = await response.json();
            if (data.success && data.text) {
                if (protocolField) {
                    protocolField.value = data.text.trim();
                }
                logToConsole('Ergebnisprotokoll erfolgreich generiert!', 'success');
                showToast('Protokoll erfolgreich generiert!', 'success');

                const protocolTab = document.getElementById('mr-protocol-tab');
                if (protocolTab && typeof bootstrap !== 'undefined' && bootstrap.Tab) {
                    bootstrap.Tab.getOrCreateInstance(protocolTab).show();
                }
            } else {
                throw new Error('Ungültiges Antwortformat von der Gemini-API erhalten.');
            }
        } catch (error) {
            logToConsole(`Fehler bei der Protokoll-Generierung: ${error.message}`, 'error');
            showToast(error.message, 'danger');
        }
    };

    if (typeof UIButtonKit !== 'undefined' && typeof UIButtonKit.withLoading === 'function') {
        await UIButtonKit.withLoading('#mr-generate-protocol-btn', executeGeneration);
    } else {
        const generateBtn = document.getElementById('mr-generate-protocol-btn');
        const spinner = document.getElementById('mr-protocol-spinner');
        if (generateBtn) generateBtn.disabled = true;
        if (spinner) spinner.classList.remove('d-none');
        try {
            await executeGeneration();
        } finally {
            if (generateBtn) generateBtn.disabled = false;
            if (spinner) spinner.classList.add('d-none');
        }
    }
}

async function copyProtocol() {
    const protocolField = document.getElementById('mr-protocol-field');
    if (!protocolField || !protocolField.value.trim()) {
        showToast('Kein Protokoll zum Kopieren vorhanden.', 'warning');
        return;
    }
    await copyTextToClipboard(protocolField.value, 'Protokoll in die Zwischenablage kopiert!');
}

function downloadProtocol() {
    const protocolField = document.getElementById('mr-protocol-field');
    if (!protocolField || !protocolField.value.trim()) {
        showToast('Kein Protokoll zum Herunterladen vorhanden.', 'warning');
        return;
    }

    const dateStr = new Date().toISOString().substring(0, 10);
    const blob = new Blob([protocolField.value], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);

    const a = document.createElement('a');
    a.href = url;
    a.download = `Ergebnisprotokoll_Sitzung_${dateStr}.txt`;
    document.body.appendChild(a);
    a.click();

    setTimeout(() => {
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    }, 100);
}

// Global für main.js navTo verfügbar machen
window.initMeetingRecorder = initMeetingRecorder;
