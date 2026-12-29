/**
 * ai-health.js
 * Zentrale KI-Modell-Governance & Healthcheck-Cockpit (2-Ebenen-Architektur)
 * Sportschützen Muhen Vorstandsportal
 *
 * Datenquellen (Single Source of Truth in Supabase PostgreSQL):
 * - public.ai_production_config (einzige verbindliche Produktivkonfiguration)
 * - public.ai_model_catalog (dynamisch synchronisierter Modellkatalog)
 * - public.ai_model_test_runs (Testhistorie mit sync_run_id)
 * - public.system_app_configs (ai_text_provider & workers_ai_models aus ai_model_health)
 */

(function () {
    const WORKER_API_URL = "https://v1-vorstand-api.dan-hunziker73.workers.dev";
    const SUPABASE_REST_URL = "https://supabase-muhen.danfamily.uk/rest/v1";
    const SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJyb2xlIjoiYW5vbiIsImlzcyI6InN1cGFiYXNlIiwiaWF0IjoxNzg5ODI0MTM4LCJleHAiOjE5NDc1MDQxMzh9.N6UO60NvNYVRcYc4gcDzwNGp676PNM5SkqGcbayzY3M";

    const AI_USE_CASES = ['general_text', 'structured_json', 'ocr_vision', 'audio_transcription'];
    const USE_CASE_LABELS = {
        general_text: 'Allgemeiner Text',
        structured_json: 'Strukturiertes JSON',
        ocr_vision: 'OCR & Standblätter',
        audio_transcription: 'Audio-Transkription'
    };
    const USE_CASE_DESC = {
        general_text: 'Protokolle & freie Textaufgaben. Nachweis: Texttest OK.',
        structured_json: 'News, Social Media & GV-Texte. Nachweis: Text- & JSON-Test OK.',
        ocr_vision: 'Standblatt- & Ranglisten-Erkennung. Nachweis: Text-, JSON-Test & manuelle OCR-Abnahme.',
        audio_transcription: 'Meeting-Transkription (striktes Opt-in, kein globales Erbe). Nachweis: Audio-API & Audio-Abnahme (kein Texttest-Zwang).'
    };
    const CATEGORIES = ['unclassified', 'flagship', 'balanced', 'fast', 'experimental'];
    const CATEGORY_LABELS = {
        unclassified: 'Nicht klassifiziert',
        flagship: 'Flagship',
        balanced: 'Ausgewogen',
        fast: 'Schnell',
        experimental: 'Experimentell'
    };
    const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    const SAFE_MODEL_ID_RE = /^[a-z0-9][a-z0-9._-]{1,127}$/i;

    const state = {
        loaded: false,
        loading: false,
        loadError: null,
        productionConfig: null,
        catalog: [],
        catalogMap: {},
        testRuns: [],
        legacyHealthReport: null,
        textProvider: 'workers_ai',
        lastCheckSummary: null,
        activeTab: 'overview',
        catalogFilter: 'all',
        catalogSearch: '',
        historySourceFilter: 'all',
        historySearch: '',
        openCatalogPanel: null, // { modelId, type: 'gov' | 'ocr' | 'single' }
        ocrTestResults: {}, // modelId -> last result object
        singleTestResults: {}, // modelId -> last result object
        fetchedAt: null
    };

    // === 1. Hilfsfunktionen: Escaping, Formatierung, RBAC ===

    function escapeAiHtml(str) {
        if (str === null || str === undefined) return '';
        return String(str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function formatDateTime(iso) {
        if (!iso) return '–';
        if (window.UIFormatKit && typeof window.UIFormatKit.formatDateTime === 'function') {
            return window.UIFormatKit.formatDateTime(iso);
        }
        const d = new Date(iso);
        if (isNaN(d.getTime())) return String(iso);
        return d.toLocaleString('de-CH');
    }

    function formatDate(iso) {
        if (!iso) return '–';
        if (window.UIFormatKit && typeof window.UIFormatKit.formatDate === 'function') {
            return window.UIFormatKit.formatDate(iso);
        }
        const d = new Date(iso);
        if (isNaN(d.getTime())) return String(iso);
        return d.toLocaleDateString('de-CH');
    }

    function canManageAiGovernance() {
        if (window.Perms && typeof window.Perms.hasAny === 'function') {
            return window.Perms.hasAny(['logins.manage', '*']);
        }
        const roles = Array.isArray(window.currentRoles) ? window.currentRoles : [];
        return roles.map(r => String(r).toLowerCase()).includes('admin');
    }

    async function getAccessToken() {
        if (typeof window.getPortalAccessToken === 'function') {
            return (await window.getPortalAccessToken()) || '';
        }
        return '';
    }

    async function getSupabaseHeaders(extra = {}) {
        const token = await getAccessToken();
        return {
            'apikey': SUPABASE_ANON_KEY,
            'Authorization': `Bearer ${token || SUPABASE_ANON_KEY}`,
            ...extra
        };
    }

    async function getWorkerHeaders(extra = {}) {
        const token = await getAccessToken();
        return {
            ...(token ? { 'Authorization': `Bearer ${token}` } : {}),
            ...extra
        };
    }

    async function showPortalAlert(title, message, type = 'info') {
        if (window.UIConfirmKit && typeof window.UIConfirmKit.alert === 'function') {
            await window.UIConfirmKit.alert({ title, message, type });
        } else if (typeof showToast === 'function') {
            showToast(`${title}: ${message}`, type === 'danger' ? 'danger' : (type === 'warning' ? 'warning' : 'info'));
        }
    }

    async function showPortalConfirm({ title, message, type = 'primary', confirmText = 'Bestätigen', cancelText = 'Abbrechen' }) {
        if (window.UIConfirmKit && typeof window.UIConfirmKit.confirm === 'function') {
            return await window.UIConfirmKit.confirm({ title, message, type, confirmText, cancelText });
        }
        return false;
    }

    function invalidateDynamicModelCache() {
        if (typeof window.invalidateAiDynamicModelsCache === 'function') {
            window.invalidateAiDynamicModelsCache();
        }
    }

    function extractRpcErrorCode(rawTextOrObj) {
        const str = typeof rawTextOrObj === 'string'
            ? rawTextOrObj
            : String(rawTextOrObj?.message || rawTextOrObj?.error || rawTextOrObj?.details || '');
        const codes = [
            'CONFLICT_VERSION_MISMATCH',
            'FORBIDDEN',
            'CONFIG_NOT_INITIALIZED',
            'INVALID_PRIMARY_MODEL',
            'INVALID_FALLBACK_CHAIN',
            'INVALID_USE_CASE_OVERRIDES',
            'INVALID_SWITCH_STRICT_LIST',
            'MODEL_NOT_ELIGIBLE_FOR_OVERRIDE_FALLBACK',
            'MODEL_NOT_ELIGIBLE_FOR_OVERRIDE',
            'MODEL_NOT_ELIGIBLE_STRICT',
            'MODEL_NOT_ALLOWED_IN_TRANSITION',
            'FALLBACK_NOT_ELIGIBLE_STRICT',
            'FALLBACK_NOT_ALLOWED_IN_TRANSITION',
            'MODEL_NOT_FOUND',
            'INVALID_RECOMMENDED_SUCCESSOR',
            'INVALID_CATEGORY',
            'INVALID_APPROVAL_STATUS',
            'INVALID_USE_CASES',
            'CANNOT_REJECT_ACTIVE_PRIMARY',
            'REJECTED_MODEL_CANNOT_HAVE_USE_CASES',
            'APPROVED_MODEL_REQUIRES_USE_CASE',
            'MODEL_NOT_VERIFIED_ACCESSIBLE',
            'TEXT_AND_JSON_TEST_REQUIRED',
            'TEXT_TEST_REQUIRED',
            'OCR_VERIFICATION_REQUIRED',
            'AUDIO_VERIFICATION_REQUIRED',
            'TRANSITION_EXTENSION_NOT_ALLOWED_FOR_USE_CASE',
            'REASON_TOO_SHORT',
            'INVALID_EXPIRY_WINDOW',
            'USE_CASE_ALREADY_STRICT'
        ];
        for (const code of codes) {
            if (str.includes(code)) return code;
        }
        return null;
    }

    function translateRpcError(code, fallbackMessage) {
        const map = {
            FORBIDDEN: 'Du hast keine Berechtigung für diese Governance-Änderung (logins.manage erforderlich).',
            CONFLICT_VERSION_MISMATCH: 'Die Konfiguration wurde zwischenzeitlich von einer anderen Sitzung geändert. Bitte lade den aktuellen Stand neu, bevor du erneut speicherst.',
            CONFIG_NOT_INITIALIZED: 'Die produktive KI-Konfiguration ist in der Datenbank nicht initialisiert.',
            INVALID_PRIMARY_MODEL: 'Das gewählte Primärmodell hat eine ungültige Modell-ID.',
            INVALID_FALLBACK_CHAIN: 'Die Fallback-Kette enthält ungültige Einträge, Duplikate oder das Primärmodell selbst.',
            INVALID_USE_CASE_OVERRIDES: 'Die Use-Case-Überschreibungen sind ungültig formatiert.',
            INVALID_SWITCH_STRICT_LIST: 'Die Liste der auf strict umzustellenden Einsatzbereiche ist ungültig.',
            MODEL_NOT_ELIGIBLE_FOR_OVERRIDE: 'Das gewählte Override-Modell erfüllt die strikten Anforderungen für diesen Einsatzbereich noch nicht.',
            MODEL_NOT_ELIGIBLE_FOR_OVERRIDE_FALLBACK: 'Mindestens ein Override-Fallback-Modell erfüllt die strikten Anforderungen für diesen Einsatzbereich noch nicht.',
            MODEL_NOT_ELIGIBLE_STRICT: 'Das Primärmodell ist für diesen Einsatzbereich im Strict-Modus nicht vollständig freigegeben und getestet.',
            MODEL_NOT_ALLOWED_IN_TRANSITION: 'Das Primärmodell ist im aktuellen Übergangsfenster für diesen Einsatzbereich nicht erlaubt.',
            FALLBACK_NOT_ELIGIBLE_STRICT: 'Mindestens ein Fallback-Modell ist für diesen Einsatzbereich im Strict-Modus nicht zulässig.',
            FALLBACK_NOT_ALLOWED_IN_TRANSITION: 'Mindestens ein Fallback-Modell ist im aktuellen Übergangsfenster nicht erlaubt.',
            MODEL_NOT_FOUND: 'Das ausgewählte Modell wurde im Katalog nicht gefunden.',
            INVALID_RECOMMENDED_SUCCESSOR: 'Die angegebene Nachfolger-Modell-ID ist ungültig.',
            INVALID_CATEGORY: 'Ungültige Modellkategorie.',
            INVALID_APPROVAL_STATUS: 'Ungültiger Freigabestatus.',
            INVALID_USE_CASES: 'Mindestens ein angegebener Einsatzbereich ist ungültig.',
            CANNOT_REJECT_ACTIVE_PRIMARY: 'Du kannst ein aktuell aktives Primärmodell nicht ablehnen. Wähle zuerst ein anderes Primärmodell.',
            REJECTED_MODEL_CANNOT_HAVE_USE_CASES: 'Ein abgelehntes Modell darf keine freigegebenen Einsatzbereiche besitzen.',
            APPROVED_MODEL_REQUIRES_USE_CASE: 'Für den Status «approved» musst du mindestens einen Einsatzbereich auswählen.',
            MODEL_NOT_VERIFIED_ACCESSIBLE: 'Das Modell ist nicht als verfügbar und API-erreichbar nachgewiesen.',
            TEXT_TEST_REQUIRED: 'Für diesen Einsatzbereich muss zuerst ein erfolgreicher Texttest vorliegen.',
            TEXT_AND_JSON_TEST_REQUIRED: 'Für diesen Einsatzbereich müssen zuerst ein erfolgreicher Texttest und ein erfolgreicher JSON-Test vorliegen.',
            OCR_VERIFICATION_REQUIRED: 'Für «ocr_vision» sind Texttest, JSON-Test und deine explizite fachliche OCR-Abnahme erforderlich.',
            AUDIO_VERIFICATION_REQUIRED: 'Für «audio_transcription» sind eine erreichbare Audio-API und deine explizite Audio-Abnahme erforderlich.',
            TRANSITION_EXTENSION_NOT_ALLOWED_FOR_USE_CASE: 'Für diesen Einsatzbereich ist keine Übergangsverlängerung zulässig.',
            REASON_TOO_SHORT: 'Bitte gib eine Begründung mit mindestens 15 Zeichen an.',
            INVALID_EXPIRY_WINDOW: 'Das neue Ablaufdatum muss in der Zukunft und höchstens 14 Tage ab jetzt liegen.',
            USE_CASE_ALREADY_STRICT: 'Dieser Einsatzbereich läuft bereits im Strict-Modus.'
        };
        if (code && map[code]) return `${map[code]} (${code})`;
        return fallbackMessage || 'Unbekannter Datenbankfehler.';
    }

    // === 2. Reine Governance-Logik (gespiegelt zur DB/Worker-Spezifikation) ===

    function isModelStrictEligible(model, useCase) {
        if (!model || typeof model !== 'object') return false;
        const ucs = Array.isArray(model.approved_use_cases) ? model.approved_use_cases : [];
        if (
            model.availability_status !== 'available' ||
            model.api_accessible !== true ||
            model.approval_status !== 'approved' ||
            !ucs.includes(useCase)
        ) {
            return false;
        }
        switch (useCase) {
            case 'general_text':
                return model.text_test_ok === true;
            case 'structured_json':
                return model.text_test_ok === true && model.json_test_ok === true;
            case 'ocr_vision':
                return model.text_test_ok === true && model.json_test_ok === true && model.ocr_verified === true;
            case 'audio_transcription':
                // K3: KEIN zusätzlicher text_test_ok-Zwang für Audio
                return model.audio_api_accessible === true && model.audio_test_ok === true;
            default:
                return false;
        }
    }

    function resolveEffectiveMode(config, useCase, nowMs = Date.now()) {
        if (useCase === 'audio_transcription') return 'strict';
        const tc = config && config.transition_config ? config.transition_config[useCase] : null;
        if (
            tc &&
            tc.mode === 'transition' &&
            typeof tc.expires_at === 'string' &&
            Array.isArray(tc.allowed_models) &&
            tc.allowed_models.length > 0
        ) {
            const expMs = Date.parse(tc.expires_at);
            if (Number.isFinite(expMs) && expMs > nowMs) {
                return 'transition';
            }
        }
        return 'strict';
    }

    function isModelEligibleForUseCase(config, catalogMap, modelId, useCase, modeOverride = null, nowMs = Date.now()) {
        if (!modelId || !SAFE_MODEL_ID_RE.test(modelId) || !AI_USE_CASES.includes(useCase)) return false;
        const m = catalogMap ? catalogMap[modelId] : null;
        if (!m || m.availability_status !== 'available') return false;

        const effMode = modeOverride || resolveEffectiveMode(config, useCase, nowMs);
        if (effMode === 'strict' || useCase === 'audio_transcription') {
            return isModelStrictEligible(m, useCase);
        }

        const tc = config?.transition_config?.[useCase];
        const allowed = Array.isArray(tc?.allowed_models) ? tc.allowed_models : [];
        if (allowed.includes(modelId) && m.api_accessible !== false) {
            return true;
        }
        return isModelStrictEligible(m, useCase);
    }

    function resolveChainForUseCase(config, catalogMap, useCase, nowMs = Date.now()) {
        if (!config || !AI_USE_CASES.includes(useCase)) return [];
        const ov = config.use_case_overrides?.[useCase] || {};
        const resolved = [];
        const pushUnique = (id) => {
            if (id && SAFE_MODEL_ID_RE.test(id) && !resolved.includes(id)) {
                resolved.push(id);
            }
        };

        if (useCase === 'audio_transcription') {
            if (typeof ov.primary_model === 'string' && isModelEligibleForUseCase(config, catalogMap, ov.primary_model, 'audio_transcription', 'strict', nowMs)) {
                pushUnique(ov.primary_model);
            }
            if (Array.isArray(ov.fallback_chain)) {
                ov.fallback_chain.forEach(fb => {
                    if (isModelEligibleForUseCase(config, catalogMap, fb, 'audio_transcription', 'strict', nowMs)) {
                        pushUnique(fb);
                    }
                });
            }
            return resolved;
        }

        const effMode = resolveEffectiveMode(config, useCase, nowMs);
        if (typeof ov.primary_model === 'string') {
            if (isModelEligibleForUseCase(config, catalogMap, ov.primary_model, useCase, 'strict', nowMs)) {
                pushUnique(ov.primary_model);
            }
        } else if (isModelEligibleForUseCase(config, catalogMap, config.primary_model, useCase, effMode, nowMs)) {
            pushUnique(config.primary_model);
        }

        if (Array.isArray(ov.fallback_chain)) {
            ov.fallback_chain.forEach(fb => {
                if (isModelEligibleForUseCase(config, catalogMap, fb, useCase, 'strict', nowMs)) {
                    pushUnique(fb);
                }
            });
        } else if (Array.isArray(config.fallback_chain)) {
            config.fallback_chain.forEach(fb => {
                if (isModelEligibleForUseCase(config, catalogMap, fb, useCase, effMode, nowMs)) {
                    pushUnique(fb);
                }
            });
        }
        return resolved;
    }

    function isTransitionOnlyModel(config, catalogMap, modelId, useCase, nowMs = Date.now()) {
        if (!config || useCase === 'audio_transcription') return false;
        const m = catalogMap ? catalogMap[modelId] : null;
        if (isModelStrictEligible(m, useCase)) return false;
        if (resolveEffectiveMode(config, useCase, nowMs) !== 'transition') return false;
        const allowed = Array.isArray(config.transition_config?.[useCase]?.allowed_models)
            ? config.transition_config[useCase].allowed_models
            : [];
        return allowed.includes(modelId);
    }

    /**
     * Präzisierung R1 (Punkt C): Strenger Receipt-Korrelations-Nachweis.
     * trigger_source === 'cron' allein genügt nicht; die Existenz des geschützten
     * Receipts (ai_cron_sync_receipts, FORCE RLS) wird im Frontend NIE als direkt
     * bewiesen behauptet.
     */
    function evaluateSyncAndReceiptStatus(testRuns, catalog) {
        const runs = Array.isArray(testRuns) ? testRuns : [];
        const catMap = {};
        (Array.isArray(catalog) ? catalog : []).forEach(m => {
            if (m && m.model_id) catMap[m.model_id] = m;
        });

        const cronRuns = runs.filter(r => r && r.trigger_source === 'cron');
        const manualRuns = runs.filter(r => r && r.trigger_source && r.trigger_source !== 'cron');

        let cronStatus = {
            status: 'unverified',
            label: 'Kein korrelierter Cron-Sync im Client nachweisbar',
            detail: 'Es liegt kein korrelierter Cron-Testlauf mit gültiger sync_run_id vor. Prüfe serverseitig auf CT 117, falls ein Lauf mit 0 Modelltests stattfand.',
            receiptNotice: 'Die Existenz des geschützten Receipts (ai_cron_sync_receipts, FORCE RLS) kann im Frontend nicht direkt verifiziert werden.',
            sync_run_id: null,
            tested_at: null,
            run_count: 0,
            timestamp_consistent: false
        };

        if (cronRuns.length > 0) {
            const latestCron = cronRuns[0];
            const runId = typeof latestCron.sync_run_id === 'string' ? latestCron.sync_run_id.trim() : '';
            const validUuid = UUID_RE.test(runId);

            if (validUuid) {
                const correlated = cronRuns.filter(r => String(r.sync_run_id || '').trim().toLowerCase() === runId.toLowerCase());
                const cronTimeMs = Date.parse(latestCron.tested_at);
                // Zeitstempel-Konsistenz gegen persistierte Katalog-Testzeitpunkte (Toleranz <= 120s oder neuerer manueller Folgelauf)
                const matchingCatalogTimes = correlated.filter(r => {
                    const m = catMap[r.model_id];
                    if (!m || !m.last_tested_at) return false;
                    const catMs = Date.parse(m.last_tested_at);
                    const runMs = Date.parse(r.tested_at);
                    if (!Number.isFinite(catMs) || !Number.isFinite(runMs)) return false;
                    return Math.abs(catMs - runMs) <= 120000 || catMs >= runMs;
                }).length;

                const isConsistent = correlated.length >= 1 && Number.isFinite(cronTimeMs) && matchingCatalogTimes >= 1;
                if (isConsistent) {
                    cronStatus = {
                        status: 'correlated',
                        label: 'Cron-Sync erfolgreich korreliert – transaktionaler Receipt serverseitig geschützt',
                        detail: `${correlated.length} Testlauf/-läufe über sync_run_id korreliert (${matchingCatalogTimes} im Katalog zeitlich konsistent).`,
                        receiptNotice: 'Die Existenz des geschützten Receipts (ai_cron_sync_receipts, FORCE RLS) kann im Frontend nicht direkt verifiziert werden; die Korrelation basiert auf den atomar persistierten Cron-Testläufen (sync_run_id).',
                        sync_run_id: runId,
                        tested_at: latestCron.tested_at,
                        run_count: correlated.length,
                        timestamp_consistent: true
                    };
                } else {
                    cronStatus = {
                        status: 'unverified',
                        label: 'Kein korrelierter Cron-Sync im Client nachweisbar',
                        detail: `Cron-Eintrag gefunden (${runId}), aber die Zeitstempel sind nicht konsistent zum aktuellen Katalogstand.`,
                        receiptNotice: 'Die Existenz des geschützten Receipts (ai_cron_sync_receipts, FORCE RLS) kann im Frontend nicht direkt verifiziert werden.',
                        sync_run_id: runId,
                        tested_at: latestCron.tested_at || null,
                        run_count: correlated.length,
                        timestamp_consistent: false
                    };
                }
            }
        }

        let manualStatus = null;
        if (manualRuns.length > 0) {
            const latestManual = manualRuns[0];
            const mRunId = typeof latestManual.sync_run_id === 'string' ? latestManual.sync_run_id.trim() : '';
            const mCount = mRunId
                ? manualRuns.filter(r => String(r.sync_run_id || '').trim().toLowerCase() === mRunId.toLowerCase()).length
                : 1;
            manualStatus = {
                status: 'manual',
                label: 'Manueller Prüflauf (kein Cron-Receipt)',
                trigger_source: latestManual.trigger_source,
                sync_run_id: mRunId || null,
                tested_at: latestManual.tested_at || null,
                run_count: mCount
            };
        }

        return { cron: cronStatus, manual: manualStatus };
    }

    /**
     * Präzisierung R2 (Punkt E): Exakter 6-Zustands-Audio-Status.
     * - Gemini-Audio ausschliesslich aus use_case_overrides.audio_transcription + K3
     * - Niemals globales primary_model / Textmodelle als Audio-Nachweis!
     * - Whisper degraded wird ausdrücklich als Warnstatus (nicht gesund) ausgewiesen.
     */
    function evaluateAudioPathStatus(config, catalogOrMap, legacyHealthReport) {
        const catMap = Array.isArray(catalogOrMap)
            ? catalogOrMap.reduce((acc, m) => { if (m && m.model_id) acc[m.model_id] = m; return acc; }, {})
            : (catalogOrMap || {});

        const ov = config?.use_case_overrides?.audio_transcription || {};
        const audioCandidates = [];
        if (typeof ov.primary_model === 'string' && ov.primary_model.trim()) {
            audioCandidates.push(ov.primary_model.trim());
        }
        if (Array.isArray(ov.fallback_chain)) {
            ov.fallback_chain.forEach(id => {
                if (typeof id === 'string' && id.trim() && !audioCandidates.includes(id.trim())) {
                    audioCandidates.push(id.trim());
                }
            });
        }

        const eligibleGemini = audioCandidates
            .map(id => catMap[id])
            .filter(m => m && isModelStrictEligible(m, 'audio_transcription'));

        const healthyGemini = eligibleGemini.filter(m => m.health_status === 'healthy');
        const degradedGemini = eligibleGemini.filter(m => m.health_status === 'degraded');

        const workersModels = Array.isArray(legacyHealthReport?.workers_ai_models)
            ? legacyHealthReport.workers_ai_models
            : [];
        const whisperEntries = workersModels.filter(w => {
            if (!w) return false;
            const n = String(w.name || '').toLowerCase();
            const c = String(w.category || '').toLowerCase();
            return n.startsWith('@cf/openai/whisper') || c.includes('audio') || c.includes('whisper');
        });
        const hasWhisperReport = whisperEntries.length > 0;
        const whisperHealthy = whisperEntries.filter(w => String(w.status || '').toLowerCase() === 'healthy');
        const whisperDegraded = whisperEntries.filter(w => String(w.status || '').toLowerCase() === 'degraded');
        const whisperFailed = whisperEntries.filter(w => {
            const s = String(w.status || '').toLowerCase();
            return s !== 'healthy' && s !== 'degraded';
        });

        const whisperSummary = hasWhisperReport
            ? (whisperHealthy.length > 0
                ? 'healthy'
                : (whisperDegraded.length > 0 ? 'degraded' : 'failed'))
            : 'untested';

        if (healthyGemini.length > 0) {
            return {
                state: 'gemini_ok',
                badgeClass: 'bg-success-subtle text-success border border-success-subtle',
                icon: 'fa-check-circle',
                label: `Gemini Audio bereit (${healthyGemini[0].model_id})`,
                detail: `${healthyGemini.length} K3-geprüfte(s) Gemini-Audio-Modell(e) gesund. Whisper-Status: ${whisperSummary}.`,
                geminiModel: healthyGemini[0].model_id,
                whisperStatus: whisperSummary,
                whisperCounts: { healthy: whisperHealthy.length, degraded: whisperDegraded.length, failed: whisperFailed.length, total: whisperEntries.length }
            };
        }

        if (degradedGemini.length > 0) {
            return {
                state: 'gemini_degraded',
                badgeClass: 'bg-warning-subtle text-warning-emphasis border border-warning-subtle',
                icon: 'fa-triangle-exclamation',
                label: `Gemini Audio eingeschränkt (${degradedGemini[0].model_id})`,
                detail: `Gemini-Audio ist aktuell degraded. Whisper-Fallback: ${whisperSummary === 'healthy' ? 'verfügbar' : (whisperSummary === 'degraded' ? 'eingeschränkt (Warnung)' : (whisperSummary === 'untested' ? 'noch nicht geprüft' : 'nicht verfügbar'))}.`,
                geminiModel: degradedGemini[0].model_id,
                whisperStatus: whisperSummary,
                whisperCounts: { healthy: whisperHealthy.length, degraded: whisperDegraded.length, failed: whisperFailed.length, total: whisperEntries.length }
            };
        }

        if (whisperHealthy.length > 0) {
            return {
                state: 'whisper_ok',
                badgeClass: 'bg-info-subtle text-info-emphasis border border-info-subtle',
                icon: 'fa-microphone',
                label: 'Cloudflare Whisper aktiv (kein Gemini-Audio konfiguriert)',
                detail: `${whisperHealthy.length} Whisper-Modell(e) als gesund geprüft. Kein K3-freigegebenes Gemini-Audio-Modell aktiv.`,
                geminiModel: null,
                whisperStatus: 'healthy',
                whisperCounts: { healthy: whisperHealthy.length, degraded: whisperDegraded.length, failed: whisperFailed.length, total: whisperEntries.length }
            };
        }

        if (whisperDegraded.length > 0) {
            return {
                state: 'whisper_degraded',
                badgeClass: 'bg-warning-subtle text-warning-emphasis border border-warning-subtle',
                icon: 'fa-triangle-exclamation',
                label: 'Cloudflare Whisper eingeschränkt (Warnung) – kein Gemini-Audio konfiguriert',
                detail: `${whisperDegraded.length} Whisper-Modell(e) im Status «degraded» (nicht vollständig gesund). Kein K3-freigegebenes Gemini-Audio-Modell aktiv.`,
                geminiModel: null,
                whisperStatus: 'degraded',
                whisperCounts: { healthy: 0, degraded: whisperDegraded.length, failed: whisperFailed.length, total: whisperEntries.length }
            };
        }

        if (!hasWhisperReport) {
            return {
                state: 'whisper_untested',
                badgeClass: 'bg-secondary-subtle text-secondary border border-secondary-subtle',
                icon: 'fa-circle-question',
                label: 'Cloudflare Whisper Standard (noch nicht geprüft)',
                detail: 'Kein Gemini-Audio konfiguriert und noch kein Whisper-Prüfbericht vorhanden.',
                geminiModel: null,
                whisperStatus: 'untested',
                whisperCounts: { healthy: 0, degraded: 0, failed: 0, total: 0 }
            };
        }

        return {
            state: 'none',
            badgeClass: 'bg-danger-subtle text-danger border border-danger-subtle',
            icon: 'fa-circle-xmark',
            label: 'Kein Audio-Transkriptionspfad verfügbar',
            detail: `Weder K3-freigegebenes Gemini-Audio noch ein gesundes Whisper-Modell verfügbar (${whisperFailed.length} fehlgeschlagen).`,
            geminiModel: null,
            whisperStatus: 'failed',
            whisperCounts: { healthy: 0, degraded: 0, failed: whisperFailed.length, total: whisperEntries.length }
        };
    }

    // === 3. Read-Only Datenabruf (0 Worker-Aufrufe, 0 Writes) ===

    window.loadAiGovernanceState = async function ({ force = false } = {}) {
        if (state.loaded && !force && !state.loadError) {
            return state;
        }
        state.loading = true;
        state.loadError = null;

        try {
            const headers = await getSupabaseHeaders();
            const [cfgRes, catRes, runsRes, appCfgRes] = await Promise.all([
                fetch(`${SUPABASE_REST_URL}/ai_production_config?id=eq.1&select=*`, { headers }),
                fetch(`${SUPABASE_REST_URL}/ai_model_catalog?select=*&order=usage_role.asc,approval_status.asc,model_id.asc`, { headers }),
                fetch(`${SUPABASE_REST_URL}/ai_model_test_runs?select=*&order=tested_at.desc&limit=120`, { headers }),
                fetch(`${SUPABASE_REST_URL}/system_app_configs?key=in.(ai_model_health,ai_text_provider)&select=key,value,updated_at`, { headers })
            ]);

            if (!cfgRes.ok) throw new Error(`Produktionskonfiguration nicht ladbar (HTTP ${cfgRes.status}).`);
            if (!catRes.ok) throw new Error(`Modellkatalog nicht ladbar (HTTP ${catRes.status}).`);
            if (!runsRes.ok) throw new Error(`Testhistorie nicht ladbar (HTTP ${runsRes.status}).`);
            if (!appCfgRes.ok) throw new Error(`Systemkonfiguration nicht ladbar (HTTP ${appCfgRes.status}).`);

            const [cfgRows, catRows, runRows, appCfgRows] = await Promise.all([
                cfgRes.json(),
                catRes.json(),
                runsRes.json(),
                appCfgRes.json()
            ]);

            state.productionConfig = Array.isArray(cfgRows) && cfgRows[0] ? cfgRows[0] : null;
            state.catalog = Array.isArray(catRows) ? catRows : [];
            state.catalogMap = {};
            state.catalog.forEach(m => {
                if (m && m.model_id) state.catalogMap[m.model_id] = m;
            });
            state.testRuns = Array.isArray(runRows) ? runRows : [];

            state.legacyHealthReport = null;
            if (Array.isArray(appCfgRows)) {
                const providerRow = appCfgRows.find(r => r.key === 'ai_text_provider');
                if (providerRow && providerRow.value !== undefined && providerRow.value !== null) {
                    const normalized = String(providerRow.value).trim().toLowerCase();
                    state.textProvider = normalized === 'workers_ai' ? 'workers_ai' : 'gemini';
                }
                const healthRow = appCfgRows.find(r => r.key === 'ai_model_health');
                if (healthRow && healthRow.value) {
                    try {
                        const parsed = typeof healthRow.value === 'string' ? JSON.parse(healthRow.value) : healthRow.value;
                        state.legacyHealthReport = parsed && typeof parsed === 'object' ? { ...parsed, updated_at: healthRow.updated_at } : null;
                    } catch (_) {
                        state.legacyHealthReport = null;
                    }
                }
            }

            state.loaded = true;
            state.fetchedAt = new Date().toISOString();
            return state;
        } catch (err) {
            console.warn('Konnte KI-Governance-Stand nicht laden:', err);
            state.loaded = false;
            state.productionConfig = null;
            state.catalog = [];
            state.catalogMap = {};
            state.testRuns = [];
            state.loadError = String(err?.message || err || 'Unbekannter Fehler beim Laden.');
            return state;
        } finally {
            state.loading = false;
        }
    };

    // Abwärtskompatibilitäts-Alias
    window.loadAiHealthStatus = async function () {
        await window.loadAiGovernanceState({ force: false });
        return state.loadError ? null : (state.legacyHealthReport || {
            primary_model: state.productionConfig?.primary_model || null,
            recommended_chain: state.productionConfig
                ? [state.productionConfig.primary_model, ...(state.productionConfig.fallback_chain || [])].filter(Boolean)
                : [],
            tested_count: state.catalog.filter(m => m.last_tested_at).length,
            healthy_count: state.catalog.filter(m => m.health_status === 'healthy').length,
            updated_at: state.productionConfig?.updated_at || null
        });
    };

    // Reiner Read-Only Refresh (0 Worker-Aufrufe, 0 DB-Writes)
    window.refreshAiCockpitReadOnly = async function () {
        const exec = async () => {
            await window.loadAiGovernanceState({ force: true });
            window.renderAiCockpit();
            window.updateAiStatusBadges();
            if (state.loadError) {
                if (typeof showToast === 'function') {
                    showToast(`Ansicht konnte nicht aktualisiert werden: ${state.loadError}`, 'danger');
                }
            } else if (typeof showToast === 'function') {
                showToast('Gespeicherter Governance-Stand aktualisiert (Read-Only).', 'info');
            }
        };
        if (window.UIButtonKit && typeof window.UIButtonKit.withLoading === 'function') {
            await window.UIButtonKit.withLoading('#btn-refresh-ai-cockpit', exec, { loadingText: 'Lade...' });
        } else {
            await exec();
        }
    };

    // === 4. Abwärtskompatible Modell-Helper für Fachmodule (Punkt A + R3) ===

    window.getAiPrimaryModel = async function (useCase = null) {
        // Ohne expliziten useCase immer "" zurückgeben → v21c löst aufgabenkompatibel serverseitig auf
        if (!useCase || !AI_USE_CASES.includes(useCase)) {
            return '';
        }
        if (!state.loaded) {
            await window.loadAiGovernanceState({ force: false });
        }
        if (state.loadError || !state.productionConfig) {
            return '';
        }
        const chain = resolveChainForUseCase(state.productionConfig, state.catalogMap, useCase);
        return chain[0] || '';
    };

    window.getAiFallbackChain = async function (useCase = null) {
        if (!state.loaded) {
            await window.loadAiGovernanceState({ force: false });
        }
        if (state.loadError || !state.productionConfig) {
            return [];
        }
        if (useCase && AI_USE_CASES.includes(useCase)) {
            return resolveChainForUseCase(state.productionConfig, state.catalogMap, useCase);
        }
        // Globaler Überblick ohne hardcodierte Fallback-Seeds
        const combined = [];
        if (state.productionConfig.primary_model && state.catalogMap[state.productionConfig.primary_model]) {
            combined.push(state.productionConfig.primary_model);
        }
        (Array.isArray(state.productionConfig.fallback_chain) ? state.productionConfig.fallback_chain : []).forEach(id => {
            if (id && !combined.includes(id)) combined.push(id);
        });
        return combined;
    };

    // === 5. Badges & Chips im Portal synchronisieren ===

    window.updateAiStatusBadges = function () {
        const cfg = state.productionConfig;
        const catalog = state.catalog;
        const healthyCatalogCount = catalog.filter(m => m.health_status === 'healthy' && m.availability_status === 'available').length;
        const primaryId = cfg?.primary_model || '';
        const primaryModel = primaryId ? state.catalogMap[primaryId] : null;
        const hasLoadErr = Boolean(state.loadError);
        const primaryTransition = primaryId && cfg
            ? isTransitionOnlyModel(cfg, state.catalogMap, primaryId, 'structured_json') || isTransitionOnlyModel(cfg, state.catalogMap, primaryId, 'general_text')
            : false;

        // Sidebar-Indikator
        const sidebarBadge = document.getElementById('sidebar-ai-indicator');
        if (sidebarBadge) {
            if (hasLoadErr) {
                sidebarBadge.className = 'badge rounded-pill bg-danger-subtle text-danger border border-danger-subtle';
                sidebarBadge.innerHTML = '<i class="fas fa-exclamation-triangle fa-2xs me-1" aria-hidden="true"></i>Fehler';
            } else if (!state.loaded) {
                sidebarBadge.className = 'badge rounded-pill bg-secondary-subtle text-secondary border border-secondary-subtle';
                sidebarBadge.innerHTML = '<i class="fas fa-circle fa-2xs me-1" aria-hidden="true"></i>Prüfe...';
            } else if (primaryModel && primaryModel.health_status === 'healthy' && primaryModel.availability_status === 'available') {
                sidebarBadge.className = 'badge rounded-pill bg-success-subtle text-success border border-success-subtle';
                sidebarBadge.innerHTML = `<i class="fas fa-circle fa-2xs me-1" aria-hidden="true"></i>Online (${healthyCatalogCount})`;
            } else if (healthyCatalogCount > 0) {
                sidebarBadge.className = 'badge rounded-pill bg-warning-subtle text-warning-emphasis border border-warning-subtle';
                sidebarBadge.innerHTML = `<i class="fas fa-triangle-exclamation fa-2xs me-1" aria-hidden="true"></i>Prüfen (${healthyCatalogCount})`;
            } else {
                sidebarBadge.className = 'badge rounded-pill bg-danger-subtle text-danger border border-danger-subtle';
                sidebarBadge.innerHTML = '<i class="fas fa-exclamation-triangle fa-2xs me-1" aria-hidden="true"></i>Eingeschränkt';
            }
        }

        // News Header Chip
        const headerChip = document.getElementById('news-header-ai-chip');
        if (headerChip) {
            if (hasLoadErr) {
                headerChip.className = 'badge rounded-pill bg-danger-subtle text-danger border border-danger-subtle px-3 py-2';
                headerChip.innerHTML = '<i class="fas fa-exclamation-triangle me-1" aria-hidden="true"></i>KI-Status nicht ladbar';
            } else if (healthyCatalogCount === 0 && state.loaded) {
                headerChip.className = 'badge rounded-pill bg-warning-subtle text-warning-emphasis border border-warning-subtle px-3 py-2';
                headerChip.innerHTML = '<i class="fas fa-triangle-exclamation me-1" aria-hidden="true"></i>KI eingeschränkt';
            } else if (primaryTransition) {
                headerChip.className = 'badge rounded-pill bg-warning-subtle text-warning-emphasis border border-warning-subtle px-3 py-2';
                headerChip.innerHTML = '<i class="fas fa-hourglass-half me-1" aria-hidden="true"></i>KI im Übergangsmodus';
            } else {
                headerChip.className = 'badge rounded-pill bg-success-subtle text-success border border-success-subtle px-3 py-2';
                headerChip.innerHTML = '<i class="fas fa-circle fa-2xs me-1" aria-hidden="true"></i>KI betriebsbereit';
            }
        }

        // News aktives Modell Label
        const activeModelSub = document.getElementById('news-active-model-sub');
        if (activeModelSub) {
            if (hasLoadErr) {
                activeModelSub.textContent = 'Governance-Status konnte nicht geladen werden – bitte im Cockpit prüfen.';
            } else if (primaryId) {
                const suffix = primaryTransition ? ' · Übergangsmodell – nicht vollständig verifiziert' : '';
                activeModelSub.textContent = `Aktiv: ${primaryId} (${healthyCatalogCount} gesunde Modelle im Katalog)${suffix}`;
            } else {
                activeModelSub.textContent = 'Wählt automatisch das für den Einsatzbereich freigegebene Modell.';
            }
        }

        // Meeting-Recorder Header Status-Chip (Präzisierung R2: strikt K3 + Whisper inkl. degraded)
        const mrStatusChip = document.getElementById('mr-ai-status-chip');
        if (mrStatusChip) {
            if (hasLoadErr) {
                mrStatusChip.className = 'badge rounded-pill bg-danger-subtle text-danger border border-danger-subtle px-3 py-2';
                mrStatusChip.innerHTML = '<i class="fas fa-exclamation-triangle me-1" aria-hidden="true"></i>Audio-Status nicht ladbar';
            } else if (!state.loaded) {
                mrStatusChip.className = 'badge rounded-pill bg-secondary-subtle text-secondary border border-secondary-subtle px-3 py-2';
                mrStatusChip.innerHTML = '<i class="fas fa-circle fa-2xs me-1" aria-hidden="true"></i>Prüfe Audio-Status...';
            } else {
                const audioStatus = evaluateAudioPathStatus(cfg, state.catalogMap, state.legacyHealthReport);
                mrStatusChip.className = `badge rounded-pill ${audioStatus.badgeClass} px-3 py-2`;
                mrStatusChip.innerHTML = `<i class="fas ${escapeAiHtml(audioStatus.icon)} me-1" aria-hidden="true"></i>${escapeAiHtml(audioStatus.label)}`;
            }
        }
    };

    // === 6. Badge-Renderer für die 4 getrennten Dimensionen ===

    function renderAvailabilityBadge(m) {
        if (!m) return '<span class="badge bg-secondary-subtle text-secondary">Unbekannt</span>';
        const avail = m.availability_status === 'available'
            ? '<span class="badge bg-success-subtle text-success border border-success-subtle">available</span>'
            : '<span class="badge bg-danger-subtle text-danger border border-danger-subtle">unavailable</span>';
        let api = '';
        if (m.api_accessible === true) {
            api = '<span class="badge bg-success-subtle text-success border border-success-subtle">API: OK</span>';
        } else if (m.api_accessible === false) {
            api = '<span class="badge bg-danger-subtle text-danger border border-danger-subtle">API: Nein</span>';
        } else {
            api = '<span class="badge bg-light text-muted border">API: Ungetestet</span>';
        }
        return `<div class="ai-gov-badge-stack">${avail}${api}</div>`;
    }

    function renderHealthBadge(status) {
        const s = String(status || 'untested');
        if (s === 'healthy') return '<span class="badge bg-success"><i class="fas fa-check-circle me-1" aria-hidden="true"></i>healthy</span>';
        if (s === 'degraded') return '<span class="badge bg-warning text-dark"><i class="fas fa-exclamation-circle me-1" aria-hidden="true"></i>degraded</span>';
        if (s === 'timeout') return '<span class="badge bg-danger"><i class="fas fa-clock me-1" aria-hidden="true"></i>timeout</span>';
        if (s === 'error') return '<span class="badge bg-danger"><i class="fas fa-times-circle me-1" aria-hidden="true"></i>error</span>';
        return '<span class="badge bg-secondary-subtle text-secondary border">untested</span>';
    }

    function renderApprovalBadge(status) {
        const s = String(status || 'candidate');
        if (s === 'approved') return '<span class="badge bg-primary"><i class="fas fa-shield-check me-1" aria-hidden="true"></i>approved</span>';
        if (s === 'rejected') return '<span class="badge bg-dark"><i class="fas fa-ban me-1" aria-hidden="true"></i>rejected</span>';
        return '<span class="badge bg-info-subtle text-info-emphasis border border-info-subtle">candidate</span>';
    }

    function renderUsageRoleBadge(role) {
        const r = String(role || 'unused');
        if (r === 'primary') return '<span class="badge bg-primary-subtle text-primary border border-primary-subtle"><i class="fas fa-star me-1" aria-hidden="true"></i>primary</span>';
        if (r === 'fallback') return '<span class="badge bg-warning-subtle text-warning-emphasis border border-warning-subtle">fallback</span>';
        return '<span class="badge bg-light text-muted border">unused</span>';
    }

    function renderBoolTestBadge(label, val) {
        if (val === true) return `<span class="badge bg-success-subtle text-success border border-success-subtle">${escapeAiHtml(label)}: OK</span>`;
        if (val === false) return `<span class="badge bg-danger-subtle text-danger border border-danger-subtle">${escapeAiHtml(label)}: Fehler</span>`;
        return `<span class="badge bg-light text-muted border">${escapeAiHtml(label)}: Nicht getestet</span>`;
    }

    function isRetirementSoon(retirementDate) {
        if (!retirementDate) return false;
        const ms = Date.parse(retirementDate);
        if (!Number.isFinite(ms)) return false;
        const diffDays = (ms - Date.now()) / 86400000;
        return diffDays <= 30;
    }

    // === 7. Admin-Aktionen: Vollcheck, Text-Anbieter, Einzeltest, OCR-Test, Governance, Config ===

    window.setAiTextProvider = async function (provider) {
        if (!canManageAiGovernance()) {
            await showPortalAlert('Keine Berechtigung', 'Du hast keine Berechtigung, den KI-Text-Anbieter zu ändern (logins.manage erforderlich).', 'warning');
            window.renderAiCockpit();
            return;
        }
        if (provider !== 'workers_ai' && provider !== 'gemini') return;

        const radios = document.querySelectorAll('input[name="ai-text-provider-radio"]');
        radios.forEach(r => { r.disabled = true; });

        try {
            const token = await getAccessToken();
            if (!token) throw new Error('Deine Sitzung ist abgelaufen. Bitte melde dich neu an.');

            const res = await fetch(`${SUPABASE_REST_URL}/system_app_configs?key=eq.ai_text_provider`, {
                method: 'PATCH',
                headers: {
                    'apikey': SUPABASE_ANON_KEY,
                    'Authorization': `Bearer ${token}`,
                    'Content-Type': 'application/json',
                    'Prefer': 'return=representation'
                },
                body: JSON.stringify({
                    value: provider,
                    updated_at: new Date().toISOString()
                })
            });
            if (!res.ok) {
                const errText = await res.text();
                throw new Error(`Speichern fehlgeschlagen (HTTP ${res.status}): ${errText}`);
            }
            const updatedRows = await res.json();
            if (!Array.isArray(updatedRows) || updatedRows.length === 0) {
                throw new Error('Eintrag ai_text_provider konnte nicht aktualisiert werden (fehlende Schreibrechte oder Eintrag fehlt).');
            }
            state.textProvider = provider;
            if (typeof showToast === 'function') {
                const label = provider === 'workers_ai' ? 'Cloudflare Workers AI' : 'Google Gemini';
                showToast(`Text-Anbieter auf ${label} umgestellt (wirkt innerhalb von ca. 1 Min.).`, 'success');
            }
        } catch (err) {
            console.error('Fehler bei setAiTextProvider:', err);
            await showPortalAlert('Fehler beim Speichern', `Der Text-Anbieter konnte nicht umgestellt werden: ${err.message}`, 'danger');
        } finally {
            window.renderAiCockpit();
        }
    };

    window.runAiModelCheck = async function () {
        if (!canManageAiGovernance()) {
            await showPortalAlert('Keine Berechtigung', 'Du hast keine Berechtigung für die Modellprüfung (logins.manage erforderlich).', 'warning');
            return;
        }

        const confirmed = await showPortalConfirm({
            title: 'Katalog & Modelle jetzt prüfen?',
            message: 'Dieser Prüflauf fragt Googles Modellkatalog ab, führt Modelltests durch und speichert die Ergebnisse in Katalog & Testhistorie (Rate-Limit beachten). Deine produktive Modellkonfiguration und Freigaben bleiben unverändert.',
            type: 'primary',
            confirmText: 'Prüflauf starten',
            cancelText: 'Abbrechen'
        });
        if (!confirmed) return;

        const executeCheck = async () => {
            try {
                const res = await fetch(`${WORKER_API_URL}/?action=check_ai_models`, {
                    method: 'GET',
                    headers: await getWorkerHeaders({ 'Accept': 'application/json' })
                });
                const body = await res.json().catch(() => null);
                if (!res.ok || !body || !body.success) {
                    throw new Error(body?.error || `Worker-Fehler (HTTP ${res.status})`);
                }

                state.lastCheckSummary = body.report || null;
                invalidateDynamicModelCache();
                await window.loadAiGovernanceState({ force: true });
                window.renderAiCockpit();
                window.updateAiStatusBadges();

                const r = body.report || {};
                if (r.sync_complete === false || r.sync_error) {
                    await showPortalAlert(
                        'Prüflauf mit Einschränkung abgeschlossen',
                        `Discovery vollständig: ${r.sync_complete ? 'Ja' : 'Nein'}. ${r.discovery_error ? 'Discovery-Hinweis: ' + r.discovery_error + '. ' : ''}${r.sync_error ? 'Sync-Fehler: ' + r.sync_error : ''}`,
                        'warning'
                    );
                } else if (typeof showToast === 'function') {
                    showToast(`Prüflauf abgeschlossen: ${r.catalog_count || 0} Katalogmodelle, ${r.tested_count || 0} getestet.`, 'success');
                }
            } catch (err) {
                console.error('Fehler bei runAiModelCheck:', err);
                await showPortalAlert('Prüflauf fehlgeschlagen', err.message || 'Unbekannter Fehler bei der Modellprüfung.', 'danger');
            }
        };

        if (window.UIButtonKit && typeof window.UIButtonKit.withLoading === 'function') {
            await window.UIButtonKit.withLoading('#btn-run-ai-check', executeCheck, { loadingText: 'Prüfe Modelle...' });
        } else {
            await executeCheck();
        }
    };

    async function callSingleModelTest(modelId, includeAudio, btnEl) {
        if (!canManageAiGovernance()) {
            await showPortalAlert('Keine Berechtigung', 'Du hast keine Berechtigung für den Einzelmodell-Test (logins.manage erforderlich).', 'warning');
            return;
        }
        const exec = async () => {
            try {
                const res = await fetch(`${WORKER_API_URL}/?action=test_single_ai_model`, {
                    method: 'POST',
                    headers: await getWorkerHeaders({ 'Content-Type': 'application/json' }),
                    body: JSON.stringify({ model_id: modelId, include_audio: Boolean(includeAudio) })
                });
                const body = await res.json().catch(() => null);
                if (!res.ok || !body || !body.success) {
                    throw new Error(body?.error || `HTTP ${res.status}`);
                }
                state.singleTestResults[modelId] = body.result || null;
                invalidateDynamicModelCache();
                await window.loadAiGovernanceState({ force: true });
                state.activeTab = 'catalog';
                state.openCatalogPanel = { modelId, type: 'single' };
                window.renderAiCockpit();
                window.updateAiStatusBadges();
                if (typeof showToast === 'function') {
                    showToast(`Modelltest für ${modelId} gespeichert (Freigaben unverändert).`, 'success');
                }
            } catch (err) {
                await showPortalAlert('Einzeltest fehlgeschlagen', err.message || 'Unbekannter Fehler.', 'danger');
            }
        };
        if (btnEl && window.UIButtonKit && typeof window.UIButtonKit.withLoading === 'function') {
            await window.UIButtonKit.withLoading(btnEl, exec, { loadingText: 'Teste...' });
        } else {
            await exec();
        }
    }

    async function callOcrCandidateTest(modelId, file, mode, btnEl) {
        if (!canManageAiGovernance()) {
            await showPortalAlert('Keine Berechtigung', 'Du hast keine Berechtigung für den OCR-Kandidatentest (logins.manage erforderlich).', 'warning');
            return;
        }
        if (!file) {
            await showPortalAlert('Testbild fehlt', 'Bitte wähle zuerst ein Bild (JPG, PNG oder WebP) für den OCR-Test aus.', 'warning');
            return;
        }
        const exec = async () => {
            try {
                const base64Data = await new Promise((resolve, reject) => {
                    const reader = new FileReader();
                    reader.onload = () => resolve(reader.result);
                    reader.onerror = () => reject(new Error('Bilddatei konnte nicht gelesen werden.'));
                    reader.readAsDataURL(file);
                });

                const res = await fetch(`${WORKER_API_URL}/?action=test_ocr_candidate`, {
                    method: 'POST',
                    headers: await getWorkerHeaders({ 'Content-Type': 'application/json' }),
                    body: JSON.stringify({ model_id: modelId, image: base64Data, mode: mode === 'text' ? 'text' : 'standblatt' })
                });
                const body = await res.json().catch(() => null);
                if (!res.ok || !body || !body.success) {
                    throw new Error(body?.error || `HTTP ${res.status}`);
                }
                state.ocrTestResults[modelId] = body;
                invalidateDynamicModelCache();
                await window.loadAiGovernanceState({ force: true });
                state.activeTab = 'catalog';
                state.openCatalogPanel = { modelId, type: 'ocr' };
                window.renderAiCockpit();
                window.updateAiStatusBadges();
                if (typeof showToast === 'function') {
                    showToast(`OCR-Test für ${modelId} protokolliert. ocr_verified blieb unverändert.`, 'info');
                }
            } catch (err) {
                await showPortalAlert('OCR-Test fehlgeschlagen', err.message || 'Unbekannter Fehler.', 'danger');
            }
        };
        if (btnEl && window.UIButtonKit && typeof window.UIButtonKit.withLoading === 'function') {
            await window.UIButtonKit.withLoading(btnEl, exec, { loadingText: 'Teste OCR...' });
        } else {
            await exec();
        }
    }

    async function callUpdateModelGovernance(payload, btnEl) {
        if (!canManageAiGovernance()) {
            await showPortalAlert('Keine Berechtigung', 'Du hast keine Berechtigung für Modell-Freigaben (logins.manage erforderlich).', 'warning');
            return;
        }
        const model = state.catalogMap[payload.p_model_id];
        if (payload.p_approval_status === 'rejected') {
            const ok = await showPortalConfirm({
                title: 'Modell wirklich ablehnen?',
                message: `Du lehnst «${payload.p_model_id}» ab. Dadurch werden alle freigegebenen Einsatzbereiche entfernt.`,
                type: 'danger',
                confirmText: 'Ablehnen'
            });
            if (!ok) return;
        } else if (
            (payload.p_ocr_verified === true && model?.ocr_verified !== true) ||
            (payload.p_audio_test_ok === true && model?.audio_test_ok !== true)
        ) {
            const what = [];
            if (payload.p_ocr_verified === true && model?.ocr_verified !== true) what.push('fachliche OCR-Abnahme');
            if (payload.p_audio_test_ok === true && model?.audio_test_ok !== true) what.push('fachliche Audio-Abnahme');
            const ok = await showPortalConfirm({
                title: 'Fachliche Abnahme bestätigen',
                message: `Möchtest du für «${payload.p_model_id}» die ${what.join(' und ')} wirklich freigeben?`,
                type: 'warning',
                confirmText: 'Freigeben'
            });
            if (!ok) return;
        }

        const exec = async () => {
            try {
                const res = await fetch(`${SUPABASE_REST_URL}/rpc/update_ai_model_governance_admin`, {
                    method: 'POST',
                    headers: await getSupabaseHeaders({ 'Content-Type': 'application/json' }),
                    body: JSON.stringify(payload)
                });
                const text = await res.text();
                let parsed = null;
                try { parsed = text ? JSON.parse(text) : null; } catch (_) {}
                if (!res.ok) {
                    const code = extractRpcErrorCode(parsed || text);
                    await showPortalAlert('Speichern abgelehnt', translateRpcError(code, parsed?.message || text || `HTTP ${res.status}`), 'danger');
                    return;
                }
                invalidateDynamicModelCache();
                state.openCatalogPanel = null;
                await window.loadAiGovernanceState({ force: true });
                window.renderAiCockpit();
                window.updateAiStatusBadges();
                if (typeof showToast === 'function') {
                    showToast(`Governance-Daten für ${payload.p_model_id} gespeichert.`, 'success');
                }
            } catch (err) {
                await showPortalAlert('Fehler beim Speichern', err.message || 'Unbekannter Fehler.', 'danger');
            }
        };
        if (btnEl && window.UIButtonKit && typeof window.UIButtonKit.withLoading === 'function') {
            await window.UIButtonKit.withLoading(btnEl, exec, { loadingText: 'Speichere...' });
        } else {
            await exec();
        }
    }

    async function callSaveProductionConfig(payload, btnEl) {
        if (!canManageAiGovernance()) {
            await showPortalAlert('Keine Berechtigung', 'Du hast keine Berechtigung, die Produktionskonfiguration zu ändern (logins.manage erforderlich).', 'warning');
            return;
        }
        const switchStrict = Array.isArray(payload.p_switch_strict_use_cases) ? payload.p_switch_strict_use_cases : [];
        const isCritical = switchStrict.length > 0 || (state.productionConfig && payload.p_primary_model !== state.productionConfig.primary_model);
        const ok = await showPortalConfirm({
            title: isCritical ? 'Produktive Konfiguration ändern?' : 'Konfiguration speichern?',
            message: `Primärmodell: «${payload.p_primary_model}» (Version ${payload.p_expected_version}).${switchStrict.length > 0 ? ' Folgende Bereiche wechseln dauerhaft auf strict: ' + switchStrict.join(', ') + '.' : ''}`,
            type: switchStrict.length > 0 ? 'warning' : 'primary',
            confirmText: 'Speichern'
        });
        if (!ok) return;

        const exec = async () => {
            try {
                const res = await fetch(`${SUPABASE_REST_URL}/rpc/set_ai_production_config_admin`, {
                    method: 'POST',
                    headers: await getSupabaseHeaders({ 'Content-Type': 'application/json' }),
                    body: JSON.stringify(payload)
                });
                const text = await res.text();
                let parsed = null;
                try { parsed = text ? JSON.parse(text) : null; } catch (_) {}
                if (!res.ok) {
                    const code = extractRpcErrorCode(parsed || text);
                    if (code === 'CONFLICT_VERSION_MISMATCH') {
                        const reload = await showPortalConfirm({
                            title: 'Versionskonflikt erkannt',
                            message: translateRpcError(code),
                            type: 'warning',
                            confirmText: 'Aktuellen Stand neu laden',
                            cancelText: 'Schliessen'
                        });
                        if (reload) {
                            await window.loadAiGovernanceState({ force: true });
                            window.renderAiCockpit();
                            window.updateAiStatusBadges();
                        }
                        return;
                    }
                    await showPortalAlert('Speichern abgelehnt', translateRpcError(code, parsed?.message || text || `HTTP ${res.status}`), 'danger');
                    return;
                }
                invalidateDynamicModelCache();
                await window.loadAiGovernanceState({ force: true });
                window.renderAiCockpit();
                window.updateAiStatusBadges();
                if (typeof showToast === 'function') {
                    showToast(`Produktionskonfiguration gespeichert (Version ${parsed?.config_version ?? '?'}).`, 'success');
                }
            } catch (err) {
                await showPortalAlert('Fehler beim Speichern', err.message || 'Unbekannter Fehler.', 'danger');
            }
        };
        if (btnEl && window.UIButtonKit && typeof window.UIButtonKit.withLoading === 'function') {
            await window.UIButtonKit.withLoading(btnEl, exec, { loadingText: 'Speichere...' });
        } else {
            await exec();
        }
    }

    async function callExtendTransition(payload, btnEl) {
        if (!canManageAiGovernance()) {
            await showPortalAlert('Keine Berechtigung', 'Du hast keine Berechtigung für Fristverlängerungen (logins.manage erforderlich).', 'warning');
            return;
        }
        const ok = await showPortalConfirm({
            title: 'Übergangsfrist verlängern?',
            message: `Möchtest du die Übergangsfrist für «${payload.p_use_case}» protokolliert verlängern?`,
            type: 'warning',
            confirmText: 'Verlängern'
        });
        if (!ok) return;

        const exec = async () => {
            try {
                const res = await fetch(`${SUPABASE_REST_URL}/rpc/extend_ai_transition_admin`, {
                    method: 'POST',
                    headers: await getSupabaseHeaders({ 'Content-Type': 'application/json' }),
                    body: JSON.stringify(payload)
                });
                const text = await res.text();
                let parsed = null;
                try { parsed = text ? JSON.parse(text) : null; } catch (_) {}
                if (!res.ok) {
                    const code = extractRpcErrorCode(parsed || text);
                    if (code === 'CONFLICT_VERSION_MISMATCH') {
                        const reload = await showPortalConfirm({
                            title: 'Versionskonflikt erkannt',
                            message: translateRpcError(code),
                            type: 'warning',
                            confirmText: 'Aktuellen Stand neu laden',
                            cancelText: 'Schliessen'
                        });
                        if (reload) {
                            await window.loadAiGovernanceState({ force: true });
                            window.renderAiCockpit();
                        }
                        return;
                    }
                    await showPortalAlert('Verlängerung abgelehnt', translateRpcError(code, parsed?.message || text || `HTTP ${res.status}`), 'danger');
                    return;
                }
                invalidateDynamicModelCache();
                await window.loadAiGovernanceState({ force: true });
                window.renderAiCockpit();
                window.updateAiStatusBadges();
                if (typeof showToast === 'function') {
                    showToast(`Übergangsfrist für ${payload.p_use_case} verlängert (Version ${parsed?.config_version ?? '?'}).`, 'success');
                }
            } catch (err) {
                await showPortalAlert('Fehler bei Verlängerung', err.message || 'Unbekannter Fehler.', 'danger');
            }
        };
        if (btnEl && window.UIButtonKit && typeof window.UIButtonKit.withLoading === 'function') {
            await window.UIButtonKit.withLoading(btnEl, exec, { loadingText: 'Speichere...' });
        } else {
            await exec();
        }
    }

    // === 8. Rendering der 4 Cockpit-Tabs ===

    function renderTextProviderCard() {
        const canToggle = canManageAiGovernance();
        const isWorkersPrimary = state.textProvider === 'workers_ai';
        const disabledAttr = canToggle ? '' : 'disabled';
        return `
            <div class="p-3 border rounded bg-light mb-3">
                <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-2">
                    <label class="form-label fw-bold small text-muted text-uppercase mb-0">
                        <i class="fas fa-exchange-alt me-1 text-primary" aria-hidden="true"></i>Primärer KI-Anbieter für Text-Aufgaben
                    </label>
                    <div class="btn-group btn-group-sm" role="group" aria-label="Primärer Text-Anbieter">
                        <input type="radio" class="btn-check" name="ai-text-provider-radio" id="ai-provider-workers" value="workers_ai" ${isWorkersPrimary ? 'checked' : ''} ${disabledAttr}>
                        <label class="btn btn-outline-primary fw-semibold" for="ai-provider-workers">
                            <i class="fas fa-cloud me-1" aria-hidden="true"></i>Cloudflare Workers AI (Primär)
                        </label>
                        <input type="radio" class="btn-check" name="ai-text-provider-radio" id="ai-provider-gemini" value="gemini" ${!isWorkersPrimary ? 'checked' : ''} ${disabledAttr}>
                        <label class="btn btn-outline-primary fw-semibold" for="ai-provider-gemini">
                            <i class="fas fa-sparkles me-1" aria-hidden="true"></i>Google Gemini (Primär)
                        </label>
                    </div>
                </div>
                <small class="text-muted d-block">Gilt für reine Text-Aufgaben (News, Protokolle). Bilder, Standblatt-OCR und PDFs nutzen weiterhin Google Gemini. Bei Ausfall greift jeweils der andere Anbieter als Fallback.</small>
            </div>
        `;
    }

    function renderOverviewTab() {
        const cfg = state.productionConfig;
        const catalog = state.catalog;
        const catMap = state.catalogMap;
        const syncStatus = evaluateSyncAndReceiptStatus(state.testRuns, catalog);
        const audioStatus = evaluateAudioPathStatus(cfg, catMap, state.legacyHealthReport);
        const testedModels = catalog.filter(m => m.last_tested_at);
        const healthyModels = catalog.filter(m => m.health_status === 'healthy' && m.availability_status === 'available');
        const approvedModels = catalog.filter(m => m.approval_status === 'approved');
        const primaryId = cfg?.primary_model || '';
        const primaryObj = primaryId ? catMap[primaryId] : null;
        const fallbackChain = Array.isArray(cfg?.fallback_chain) ? cfg.fallback_chain : [];

        // Warnungen sammeln
        const warnings = [];
        if (state.lastCheckSummary && state.lastCheckSummary.sync_complete === false) {
            warnings.push(`Der letzte manuelle Prüflauf hatte eine unvollständige Discovery${state.lastCheckSummary.discovery_error ? ' (' + escapeAiHtml(state.lastCheckSummary.discovery_error) + ')' : ''}. Bestehende Katalogeinträge wurden nicht deaktiviert.`);
        }
        if (catalog.length === 0) {
            warnings.push('Der Modellkatalog ist noch leer. Ein Admin muss zuerst einen Prüflauf starten.');
        } else if (testedModels.length === 0) {
            warnings.push('Es liegen noch keine gespeicherten Modell-Testergebnisse vor.');
        }
        if (primaryId && (!primaryObj || !primaryObj.last_tested_at)) {
            warnings.push(`Das aktive Primärmodell «${escapeAiHtml(primaryId)}» wurde noch nicht getestet.`);
        }
        AI_USE_CASES.forEach(uc => {
            if (resolveEffectiveMode(cfg, uc) === 'transition') {
                const exp = cfg?.transition_config?.[uc]?.expires_at;
                const diffDays = exp ? (Date.parse(exp) - Date.now()) / 86400000 : NaN;
                if (Number.isFinite(diffDays) && diffDays <= 3) {
                    warnings.push(`Übergangsfrist für «${escapeAiHtml(USE_CASE_LABELS[uc])}» läuft bald ab (${escapeAiHtml(formatDateTime(exp))}).`);
                }
            }
        });
        catalog.forEach(m => {
            if ((m.usage_role === 'primary' || m.usage_role === 'fallback' || m.approval_status === 'approved') && isRetirementSoon(m.retirement_date)) {
                warnings.push(`Abkündigungshinweis für «${escapeAiHtml(m.model_id)}»: ${escapeAiHtml(formatDate(m.retirement_date))}${m.recommended_successor ? ' (Nachfolger: ' + escapeAiHtml(m.recommended_successor) + ')' : ''}.`);
            }
        });

        const warningHtml = warnings.length > 0
            ? `<div class="alert alert-warning py-2 px-3 small mb-3">
                    <div class="fw-bold mb-1"><i class="fas fa-triangle-exclamation me-1" aria-hidden="true"></i>Hinweise &amp; offene Prüfpunkte</div>
                    <ul class="mb-0 ps-3">${warnings.map(w => `<li>${w}</li>`).join('')}</ul>
               </div>`
            : '';

        // Use-Case-Karten
        const useCaseCards = AI_USE_CASES.map(uc => {
            const effMode = resolveEffectiveMode(cfg, uc);
            const tc = cfg?.transition_config?.[uc] || {};
            const chain = resolveChainForUseCase(cfg, catMap, uc);
            const hasTransitionModel = chain.some(id => isTransitionOnlyModel(cfg, catMap, id, uc));
            const modeBadge = effMode === 'transition'
                ? '<span class="badge bg-warning text-dark">transition</span>'
                : '<span class="badge bg-success-subtle text-success border border-success-subtle">strict</span>';

            let bodyHtml = '';
            if (uc === 'audio_transcription') {
                bodyHtml = `
                    <div class="mb-2">
                        <span class="badge ${escapeAiHtml(audioStatus.badgeClass)} text-wrap text-start">
                            <i class="fas ${escapeAiHtml(audioStatus.icon)} me-1" aria-hidden="true"></i>${escapeAiHtml(audioStatus.label)}
                        </span>
                    </div>
                    <div class="small text-muted">${escapeAiHtml(audioStatus.detail)}</div>
                `;
            } else {
                const chainHtml = chain.length > 0
                    ? chain.map((id, idx) => {
                        const tOnly = isTransitionOnlyModel(cfg, catMap, id, uc);
                        return `<span class="badge bg-light text-dark border me-1 mb-1">
                            <span class="text-primary fw-bold me-1">${idx + 1}.</span><code>${escapeAiHtml(id)}</code>
                            ${tOnly ? '<span class="badge bg-warning text-dark ms-1">Übergang</span>' : ''}
                        </span>`;
                    }).join('')
                    : '<span class="badge bg-danger-subtle text-danger border border-danger-subtle">Kein zulässiges Modell aktiv</span>';

                const transNotice = (effMode === 'transition' || hasTransitionModel)
                    ? `<div class="alert alert-warning py-1 px-2 small mb-2 mt-2">
                            <strong><i class="fas fa-hourglass-half me-1" aria-hidden="true"></i>Übergangsmodell – nicht vollständig verifiziert</strong><br>
                            Erlaubt: ${(Array.isArray(tc.allowed_models) && tc.allowed_models.length ? tc.allowed_models.map(x => `<code>${escapeAiHtml(x)}</code>`).join(', ') : '–')}<br>
                            Ablauf: <strong>${escapeAiHtml(formatDateTime(tc.expires_at))}</strong>
                       </div>`
                    : '';
                bodyHtml = `<div class="d-flex flex-wrap">${chainHtml}</div>${transNotice}`;
            }

            return `
                <div class="col-md-6">
                    <div class="card h-100 border shadow-xs">
                        <div class="card-body p-3">
                            <div class="d-flex justify-content-between align-items-start gap-2 mb-1">
                                <div>
                                    <div class="fw-bold small">${escapeAiHtml(USE_CASE_LABELS[uc])}</div>
                                    <div class="text-muted ai-gov-mono" style="font-size:0.72rem;">${escapeAiHtml(uc)}</div>
                                </div>
                                ${modeBadge}
                            </div>
                            <p class="small text-muted mb-2">${escapeAiHtml(USE_CASE_DESC[uc])}</p>
                            ${bodyHtml}
                        </div>
                    </div>
                </div>
            `;
        }).join('');

        // Sync & Receipt Karte (Präzisierung R1)
        const cron = syncStatus.cron;
        const manual = syncStatus.manual;
        const cronBadge = cron.status === 'correlated'
            ? `<span class="badge bg-success-subtle text-success border border-success-subtle text-wrap text-start"><i class="fas fa-check-circle me-1" aria-hidden="true"></i>${escapeAiHtml(cron.label)}</span>`
            : `<span class="badge bg-warning-subtle text-warning-emphasis border border-warning-subtle text-wrap text-start"><i class="fas fa-triangle-exclamation me-1" aria-hidden="true"></i>${escapeAiHtml(cron.label)}</span>`;

        const syncCard = `
            <div class="card border mb-3">
                <div class="card-body p-3">
                    <div class="fw-bold small text-uppercase text-muted mb-2">
                        <i class="fas fa-rotate me-1 text-primary" aria-hidden="true"></i>Letzte Synchronisierung &amp; Receipt-Status
                    </div>
                    <div class="row g-3">
                        <div class="col-lg-7">
                            <div class="mb-1">${cronBadge}</div>
                            <div class="small text-dark mb-1">${escapeAiHtml(cron.detail)}</div>
                            ${cron.sync_run_id ? `<div class="small text-muted"><code>sync_run_id</code>: <span class="ai-gov-mono">${escapeAiHtml(cron.sync_run_id)}</span> · Zeitpunkt: ${escapeAiHtml(formatDateTime(cron.tested_at))}</div>` : ''}
                            <div class="small text-muted mt-1"><i class="fas fa-lock me-1" aria-hidden="true"></i>${escapeAiHtml(cron.receiptNotice)}</div>
                        </div>
                        <div class="col-lg-5 border-start-lg">
                            ${manual
                                ? `<div class="mb-1"><span class="badge bg-light text-dark border"><i class="fas fa-user-check me-1" aria-hidden="true"></i>${escapeAiHtml(manual.label)}</span></div>
                                   <div class="small text-dark">Quelle: <code>${escapeAiHtml(manual.trigger_source)}</code> · ${manual.run_count} Test(s)</div>
                                   <div class="small text-muted">Zeitpunkt: ${escapeAiHtml(formatDateTime(manual.tested_at))}</div>
                                   ${manual.sync_run_id ? `<div class="small text-muted ai-gov-mono">sync_run_id: ${escapeAiHtml(manual.sync_run_id)}</div>` : ''}`
                                : '<div class="small text-muted">Noch kein manueller Prüflauf in den letzten 120 Testläufen.</div>'}
                        </div>
                    </div>
                </div>
            </div>
        `;

        // Workers AI Tabelle
        const workersModels = Array.isArray(state.legacyHealthReport?.workers_ai_models) ? state.legacyHealthReport.workers_ai_models : [];
        const workersRows = workersModels.length > 0
            ? workersModels.map(w => {
                const s = String(w.status || '').toLowerCase();
                const badge = s === 'healthy'
                    ? '<span class="badge bg-success">healthy</span>'
                    : (s === 'degraded'
                        ? '<span class="badge bg-warning text-dark">degraded</span>'
                        : '<span class="badge bg-danger">' + escapeAiHtml(s || 'error') + '</span>');
                return `
                    <tr>
                        <td><code>${escapeAiHtml(w.name)}</code>${w.error ? `<div class="small text-danger mt-1">${escapeAiHtml(w.error)}</div>` : ''}</td>
                        <td><span class="badge bg-light text-dark border">${escapeAiHtml(w.category || 'Workers AI')}</span></td>
                        <td>${badge}</td>
                        <td class="text-end text-muted font-monospace">${w.latencyMs > 0 ? `${Number(w.latencyMs) || 0} ms` : '–'}</td>
                    </tr>
                `;
            }).join('')
            : '<tr><td colspan="4" class="text-muted small py-3 text-center">Noch keine Cloudflare-Workers-AI-Prüfdaten gespeichert.</td></tr>';

        const fbHtml = fallbackChain.length > 0
            ? fallbackChain.map((id, i) => `<span class="badge bg-light text-dark border me-1 mb-1"><span class="text-primary fw-bold me-1">${i + 1}.</span><code>${escapeAiHtml(id)}</code></span>`).join('')
            : '<span class="text-muted small">Keine globale Fallback-Kette konfiguriert (leer).</span>';

        return `
            ${warningHtml}
            <div class="row g-3 mb-3">
                <div class="col-md-5">
                    <div class="card h-100 border-0 bg-light">
                        <div class="card-body p-3">
                            <div class="small text-muted fw-bold text-uppercase mb-1">Globales Primärmodell</div>
                            <h5 class="mb-1 text-primary fw-bold"><code>${escapeAiHtml(primaryId || '–')}</code></h5>
                            <div class="ai-gov-badge-stack mb-2">
                                ${primaryObj ? renderAvailabilityBadge(primaryObj) + renderHealthBadge(primaryObj.health_status) + renderApprovalBadge(primaryObj.approval_status) : '<span class="badge bg-secondary-subtle text-secondary">Nicht im Katalog</span>'}
                            </div>
                            <div class="small text-muted">Fallback-Kette:</div>
                            <div class="mt-1 d-flex flex-wrap">${fbHtml}</div>
                        </div>
                    </div>
                </div>
                <div class="col-md-7">
                    <div class="row g-2 h-100">
                        <div class="col-6 col-lg-3"><div class="p-3 bg-light rounded h-100 text-center"><div class="small text-muted text-uppercase fw-bold">Katalog</div><div class="fs-4 fw-bold">${catalog.length}</div></div></div>
                        <div class="col-6 col-lg-3"><div class="p-3 bg-light rounded h-100 text-center"><div class="small text-muted text-uppercase fw-bold">Getestet</div><div class="fs-4 fw-bold">${testedModels.length}</div></div></div>
                        <div class="col-6 col-lg-3"><div class="p-3 bg-light rounded h-100 text-center"><div class="small text-muted text-uppercase fw-bold">Healthy</div><div class="fs-4 fw-bold text-success">${healthyModels.length}</div></div></div>
                        <div class="col-6 col-lg-3"><div class="p-3 bg-light rounded h-100 text-center"><div class="small text-muted text-uppercase fw-bold">Approved</div><div class="fs-4 fw-bold text-primary">${approvedModels.length}</div></div></div>
                    </div>
                </div>
            </div>

            ${syncCard}

            <div class="mb-3">
                <div class="fw-bold small text-uppercase text-muted mb-2"><i class="fas fa-layer-group me-1 text-primary" aria-hidden="true"></i>Einsatzbereiche &amp; effektiver Modus</div>
                <div class="row g-3">${useCaseCards}</div>
            </div>

            ${renderTextProviderCard()}

            <div class="mb-3">
                <div class="fw-bold small text-uppercase text-muted mb-2"><i class="fas fa-cloud me-1 text-primary" aria-hidden="true"></i>Cloudflare Workers AI (Text- &amp; Audio-Fallback)</div>
                <div class="ai-gov-table-wrap">
                    <table class="table table-hover align-middle ai-gov-table">
                        <thead><tr><th>Modell</th><th>Bereich</th><th>Status</th><th class="text-end">Latenz</th></tr></thead>
                        <tbody>${workersRows}</tbody>
                    </table>
                </div>
            </div>

            <div class="p-3 border rounded bg-white small">
                <div class="fw-bold text-uppercase text-muted mb-2" style="font-size:0.72rem;">Erklärung der getrennten Zustandsdimensionen</div>
                <div class="row g-2">
                    <div class="col-md-6">
                        <strong>Anbieterstatus:</strong> <code>available</code> = in Googles API gelistet · <code>unavailable</code> = nicht mehr gelistet · <code>API: OK</code> = Endpoint antwortet.<br>
                        <strong>Health-Status:</strong> <code>healthy</code> = Test erfolgreich · <code>degraded</code> = temporär eingeschränkt (429/503) · <code>error</code> / <code>timeout</code> = fehlgeschlagen · <code>untested</code> = noch nicht geprüft.
                    </div>
                    <div class="col-md-6">
                        <strong>Freigabestatus:</strong> <code>candidate</code> = entdeckt, nicht produktiv freigegeben · <code>approved</code> = von dir explizit freigegeben · <code>rejected</code> = gesperrt.<br>
                        <strong>Nutzungsrolle:</strong> <code>primary</code> = Hauptmodell · <code>fallback</code> = Ersatzkette · <code>unused</code> = nicht produktiv zugewiesen.
                    </div>
                </div>
            </div>
        `;
    }

    function filterCatalog() {
        const q = String(state.catalogSearch || '').trim().toLowerCase();
        return state.catalog.filter(m => {
            if (q) {
                const hay = `${m.model_id || ''} ${m.display_name || ''} ${m.category || ''} ${m.recommended_successor || ''}`.toLowerCase();
                if (!hay.includes(q)) return false;
            }
            switch (state.catalogFilter) {
                case 'active':
                    return m.approval_status === 'approved' || m.usage_role === 'primary' || m.usage_role === 'fallback';
                case 'tested':
                    return Boolean(m.last_tested_at);
                case 'available':
                    return m.availability_status === 'available';
                case 'issues':
                    return m.availability_status !== 'available' || m.api_accessible === false || ['degraded', 'error', 'timeout'].includes(m.health_status);
                case 'lifecycle':
                    return Boolean(m.is_alias) || Boolean(m.retirement_date) || Boolean(m.recommended_successor);
                default:
                    return true;
            }
        });
    }

    function renderCatalogInlinePanel(m) {
        const panel = state.openCatalogPanel;
        if (!panel || panel.modelId !== m.model_id || !canManageAiGovernance()) return '';

        if (panel.type === 'single') {
            const r = state.singleTestResults[m.model_id];
            return `
                <tr><td colspan="6" class="p-2">
                    <div class="ai-gov-action-panel">
                        <div class="d-flex justify-content-between align-items-center mb-2">
                            <strong class="small"><i class="fas fa-vial me-1 text-primary" aria-hidden="true"></i>Einzelmodell-Test: <code>${escapeAiHtml(m.model_id)}</code></strong>
                            <button type="button" class="btn-close btn-sm" data-ai-action="close-panel" aria-label="Panel schliessen"></button>
                        </div>
                        <div class="d-flex flex-wrap align-items-center gap-3 mb-2">
                            <div class="form-check form-check-inline mb-0">
                                <input class="form-check-input" type="checkbox" id="ai-single-include-audio">
                                <label class="form-check-label small" for="ai-single-include-audio">Inkl. Audio-API-Ping (0.1 s WAV)</label>
                            </div>
                            <button type="button" class="btn btn-primary btn-sm" data-ai-action="run-single-test" data-model-id="${escapeAiHtml(m.model_id)}">
                                <i class="fas fa-play me-1" aria-hidden="true"></i>Jetzt testen &amp; speichern
                            </button>
                        </div>
                        <div class="small text-muted">Speichert nur das Testergebnis in der Historie – deine Freigaben und die Produktionskonfiguration bleiben unverändert.</div>
                        ${r ? `<div class="mt-2 p-2 bg-white border rounded small">
                            HTTP: <strong>${escapeAiHtml(r.http_status ?? '–')}</strong> · Health: ${renderHealthBadge(r.health_status)} · Latenz: <strong>${escapeAiHtml(r.latency_ms ?? '–')} ms</strong><br>
                            <div class="ai-gov-badge-stack mt-1">
                                ${renderBoolTestBadge('Text', r.text_test_ok)}
                                ${renderBoolTestBadge('JSON', r.json_test_ok)}
                                ${renderBoolTestBadge('Audio-API', r.audio_api_accessible)}
                            </div>
                            ${r.error_message ? `<div class="text-danger mt-1">${escapeAiHtml(r.error_message)}</div>` : ''}
                        </div>` : ''}
                    </div>
                </td></tr>
            `;
        }

        if (panel.type === 'ocr') {
            const r = state.ocrTestResults[m.model_id];
            return `
                <tr><td colspan="6" class="p-2">
                    <div class="ai-gov-action-panel">
                        <div class="d-flex justify-content-between align-items-center mb-2">
                            <strong class="small"><i class="fas fa-file-image me-1 text-primary" aria-hidden="true"></i>OCR-Kandidatentest: <code>${escapeAiHtml(m.model_id)}</code></strong>
                            <button type="button" class="btn-close btn-sm" data-ai-action="close-panel" aria-label="Panel schliessen"></button>
                        </div>
                        <div class="row g-2 align-items-end mb-2">
                            <div class="col-md-5">
                                <label class="form-label small fw-semibold mb-1" for="ai-ocr-test-file">Testbild (JPG/PNG/WebP)</label>
                                <input type="file" class="form-control form-control-sm" id="ai-ocr-test-file" accept="image/jpeg,image/png,image/webp">
                            </div>
                            <div class="col-md-3">
                                <label class="form-label small fw-semibold mb-1" for="ai-ocr-test-mode">Testmodus</label>
                                <select class="form-select form-select-sm" id="ai-ocr-test-mode">
                                    <option value="standblatt">Standblatt (JSON)</option>
                                    <option value="text">Freitext (Zeilen)</option>
                                </select>
                            </div>
                            <div class="col-md-4">
                                <button type="button" class="btn btn-primary btn-sm w-100" data-ai-action="run-ocr-test" data-model-id="${escapeAiHtml(m.model_id)}">
                                    <i class="fas fa-magnifying-glass me-1" aria-hidden="true"></i>OCR testen
                                </button>
                            </div>
                        </div>
                        <div class="alert alert-info py-1 px-2 small mb-2">
                            <i class="fas fa-info-circle me-1" aria-hidden="true"></i><code>ocr_verified</code> wird durch diesen Test <strong>nicht</strong> aktiviert – die fachliche Abnahme erfolgt separat unter «Governance bearbeiten».
                        </div>
                        ${r ? `<div class="p-2 bg-white border rounded small">
                            HTTP: <strong>${escapeAiHtml(r.http_status ?? '–')}</strong> · Latenz: <strong>${escapeAiHtml(r.latency_ms ?? '–')} ms</strong> · JSON gültig: <strong>${r.json_valid === true ? 'Ja' : (r.json_valid === false ? 'Nein' : '–')}</strong> · <code>ocr_verified_changed</code>: <strong>${escapeAiHtml(String(Boolean(r.ocr_verified_changed)))}</strong>
                            ${r.error ? `<div class="text-danger mt-1">${escapeAiHtml(r.error)}</div>` : ''}
                            ${r.raw_text ? `<pre class="ai-gov-pre mt-2 mb-0">${escapeAiHtml(r.raw_text)}</pre>` : ''}
                        </div>` : ''}
                    </div>
                </td></tr>
            `;
        }

        if (panel.type === 'gov') {
            const ucs = Array.isArray(m.approved_use_cases) ? m.approved_use_cases : [];
            const catOptions = CATEGORIES.map(c => `<option value="${c}" ${m.category === c ? 'selected' : ''}>${escapeAiHtml(CATEGORY_LABELS[c])}</option>`).join('');
            const ucChecks = AI_USE_CASES.map(uc => `
                <div class="form-check form-check-inline">
                    <input class="form-check-input ai-gov-edit-uc" type="checkbox" id="ai-gov-uc-${uc}" value="${uc}" ${ucs.includes(uc) ? 'checked' : ''}>
                    <label class="form-check-label small" for="ai-gov-uc-${uc}">${escapeAiHtml(USE_CASE_LABELS[uc])}</label>
                </div>
            `).join('');

            return `
                <tr><td colspan="6" class="p-2">
                    <div class="ai-gov-action-panel">
                        <div class="d-flex justify-content-between align-items-center mb-2">
                            <strong class="small"><i class="fas fa-pen-to-square me-1 text-primary" aria-hidden="true"></i>Governance bearbeiten: <code>${escapeAiHtml(m.model_id)}</code></strong>
                            <button type="button" class="btn-close btn-sm" data-ai-action="close-panel" aria-label="Panel schliessen"></button>
                        </div>
                        <div class="row g-2 small">
                            <div class="col-md-4">
                                <label class="form-label fw-semibold mb-1" for="ai-gov-edit-category">Kategorie</label>
                                <select class="form-select form-select-sm" id="ai-gov-edit-category">${catOptions}</select>
                            </div>
                            <div class="col-md-4">
                                <label class="form-label fw-semibold mb-1" for="ai-gov-edit-approval">Freigabestatus</label>
                                <select class="form-select form-select-sm" id="ai-gov-edit-approval">
                                    <option value="candidate" ${m.approval_status === 'candidate' ? 'selected' : ''}>candidate</option>
                                    <option value="approved" ${m.approval_status === 'approved' ? 'selected' : ''}>approved</option>
                                    <option value="rejected" ${m.approval_status === 'rejected' ? 'selected' : ''}>rejected</option>
                                </select>
                            </div>
                            <div class="col-md-4">
                                <label class="form-label fw-semibold mb-1" for="ai-gov-edit-successor">Empfohlener Nachfolger</label>
                                <input type="text" class="form-control form-control-sm" id="ai-gov-edit-successor" value="${escapeAiHtml(m.recommended_successor || '')}" placeholder="z. B. neues-modell">
                            </div>
                            <div class="col-12">
                                <div class="fw-semibold mb-1">Freigegebene Einsatzbereiche</div>
                                ${ucChecks}
                            </div>
                            <div class="col-md-4">
                                <div class="form-check mt-1">
                                    <input class="form-check-input" type="checkbox" id="ai-gov-edit-alias" ${m.is_alias ? 'checked' : ''}>
                                    <label class="form-check-label" for="ai-gov-edit-alias">Alias-Modell (z. B. <code>-latest</code>)</label>
                                </div>
                            </div>
                            <div class="col-md-4">
                                <label class="form-label fw-semibold mb-1" for="ai-gov-edit-retirement">Abkündigungsdatum</label>
                                <input type="date" class="form-control form-control-sm" id="ai-gov-edit-retirement" value="${escapeAiHtml(m.retirement_date || '')}">
                            </div>
                            <div class="col-md-4 d-flex align-items-end">
                                <div class="form-check mb-1">
                                    <input class="form-check-input" type="checkbox" id="ai-gov-edit-clear-ret">
                                    <label class="form-check-label" for="ai-gov-edit-clear-ret">Abkündigungsdatum löschen</label>
                                </div>
                            </div>
                            <div class="col-md-6">
                                <div class="form-check">
                                    <input class="form-check-input" type="checkbox" id="ai-gov-edit-ocr" ${m.ocr_verified ? 'checked' : ''}>
                                    <label class="form-check-label fw-semibold" for="ai-gov-edit-ocr">Fachliche OCR-Abnahme (<code>ocr_verified</code>)</label>
                                </div>
                                <input type="text" class="form-control form-control-sm mt-1" id="ai-gov-edit-ocr-note" value="${escapeAiHtml(m.ocr_verification_note || '')}" maxlength="500" placeholder="OCR-Abnahme-Notiz (optional)">
                            </div>
                            <div class="col-md-6">
                                <div class="form-check">
                                    <input class="form-check-input" type="checkbox" id="ai-gov-edit-audio" ${m.audio_test_ok ? 'checked' : ''}>
                                    <label class="form-check-label fw-semibold" for="ai-gov-edit-audio">Fachliche Audio-Abnahme (<code>audio_test_ok</code>)</label>
                                </div>
                                <input type="text" class="form-control form-control-sm mt-1" id="ai-gov-edit-audio-note" value="${escapeAiHtml(m.audio_verification_note || '')}" maxlength="500" placeholder="Audio-Abnahme-Notiz (optional)">
                            </div>
                            <div class="col-12">
                                <label class="form-label fw-semibold mb-1" for="ai-gov-edit-note">Freigabe-Notiz</label>
                                <input type="text" class="form-control form-control-sm" id="ai-gov-edit-note" value="${escapeAiHtml(m.approval_note || '')}" maxlength="500" placeholder="Optionale Begründung">
                            </div>
                            <div class="col-12 d-flex justify-content-end gap-2 mt-2">
                                <button type="button" class="btn btn-outline-secondary btn-sm" data-ai-action="close-panel">Abbrechen</button>
                                <button type="button" class="btn btn-primary btn-sm" data-ai-action="save-gov" data-model-id="${escapeAiHtml(m.model_id)}">
                                    <i class="fas fa-save me-1" aria-hidden="true"></i>Governance speichern
                                </button>
                            </div>
                        </div>
                    </div>
                </td></tr>
            `;
        }
        return '';
    }

    function renderCatalogTab() {
        const canManage = canManageAiGovernance();
        const filtered = filterCatalog();
        const filterDefs = [
            { id: 'all', label: `Alle (${state.catalog.length})` },
            { id: 'active', label: 'Aktiv / Freigegeben' },
            { id: 'tested', label: 'Getestet' },
            { id: 'available', label: 'Verfügbar' },
            { id: 'issues', label: 'Probleme' },
            { id: 'lifecycle', label: 'Alias / Abkündigung' }
        ];

        const filterButtons = filterDefs.map(f => `
            <button type="button" class="btn btn-sm ${state.catalogFilter === f.id ? 'btn-primary' : 'btn-outline-secondary'}" data-ai-action="catalog-filter" data-filter="${f.id}">
                ${escapeAiHtml(f.label)}
            </button>
        `).join('');

        const rows = filtered.length > 0
            ? filtered.map(m => {
                const isPrimary = m.usage_role === 'primary';
                const ucs = Array.isArray(m.approved_use_cases) ? m.approved_use_cases : [];
                const lifecycleBadges = [];
                if (m.is_alias) lifecycleBadges.push('<span class="badge bg-info-subtle text-info-emphasis border border-info-subtle">Alias</span>');
                if (m.retirement_date) {
                    const cls = isRetirementSoon(m.retirement_date) ? 'bg-danger-subtle text-danger border border-danger-subtle' : 'bg-warning-subtle text-warning-emphasis border border-warning-subtle';
                    lifecycleBadges.push(`<span class="badge ${cls}">Abkündigung: ${escapeAiHtml(formatDate(m.retirement_date))}</span>`);
                }
                if (m.recommended_successor) {
                    lifecycleBadges.push(`<span class="badge bg-light text-dark border">→ ${escapeAiHtml(m.recommended_successor)}</span>`);
                }
                const actionButtons = canManage
                    ? `<div class="d-flex flex-wrap gap-1 ai-gov-row-actions">
                            <button type="button" class="btn btn-outline-primary btn-sm py-1 px-2" data-ai-action="open-panel" data-panel-type="single" data-model-id="${escapeAiHtml(m.model_id)}" title="Einzeln testen">
                                <i class="fas fa-vial" aria-hidden="true"></i>
                            </button>
                            <button type="button" class="btn btn-outline-secondary btn-sm py-1 px-2" data-ai-action="open-panel" data-panel-type="ocr" data-model-id="${escapeAiHtml(m.model_id)}" title="OCR testen">
                                <i class="fas fa-file-image" aria-hidden="true"></i>
                            </button>
                            <button type="button" class="btn btn-outline-dark btn-sm py-1 px-2" data-ai-action="open-panel" data-panel-type="gov" data-model-id="${escapeAiHtml(m.model_id)}" title="Governance bearbeiten">
                                <i class="fas fa-pen-to-square" aria-hidden="true"></i>
                            </button>
                       </div>`
                    : '<span class="small text-muted">Read-Only</span>';

                return `
                    <tr class="${isPrimary ? 'table-primary' : ''}">
                        <td class="ai-gov-sticky-col" style="min-width:210px;">
                            <div class="fw-semibold ai-gov-mono">${escapeAiHtml(m.model_id)}</div>
                            ${m.display_name && m.display_name !== m.model_id ? `<div class="small text-muted">${escapeAiHtml(m.display_name)}</div>` : ''}
                            <div class="ai-gov-badge-stack mt-1">
                                <span class="badge bg-light text-dark border">${escapeAiHtml(CATEGORY_LABELS[m.category] || m.category || 'unclassified')}</span>
                                ${lifecycleBadges.join('')}
                            </div>
                        </td>
                        <td>${renderAvailabilityBadge(m)}</td>
                        <td style="min-width:155px;">
                            ${renderHealthBadge(m.health_status)}
                            <div class="small text-muted mt-1">HTTP: <strong>${escapeAiHtml(m.last_http_status ?? '–')}</strong> · Latenz: <strong>${m.last_latency_ms !== null && m.last_latency_ms !== undefined ? `${Number(m.last_latency_ms) || 0} ms` : '–'}</strong></div>
                            <div class="small text-muted">${escapeAiHtml(formatDateTime(m.last_tested_at))}</div>
                            ${m.last_error ? `<div class="small text-danger mt-1" style="max-width:220px;word-break:break-word;">${escapeAiHtml(m.last_error)}</div>` : ''}
                        </td>
                        <td style="min-width:165px;">
                            <div class="ai-gov-badge-stack">
                                ${renderBoolTestBadge('Text', m.text_test_ok)}
                                ${renderBoolTestBadge('JSON', m.json_test_ok)}
                                ${renderBoolTestBadge('OCR', m.ocr_verified === true ? true : null)}
                                ${renderBoolTestBadge('Audio-API', m.audio_api_accessible)}
                                ${renderBoolTestBadge('Audio-Abn.', m.audio_test_ok === true ? true : null)}
                            </div>
                        </td>
                        <td style="min-width:150px;">
                            <div class="ai-gov-badge-stack">
                                ${renderApprovalBadge(m.approval_status)}
                                ${renderUsageRoleBadge(m.usage_role)}
                            </div>
                            ${ucs.length > 0 ? `<div class="small text-muted mt-1">${ucs.map(u => `<code>${escapeAiHtml(u)}</code>`).join(', ')}</div>` : ''}
                        </td>
                        <td>${actionButtons}</td>
                    </tr>
                    ${renderCatalogInlinePanel(m)}
                `;
            }).join('')
            : '<tr><td colspan="6" class="text-center text-muted py-4">Keine Modelle entsprechen deiner aktuellen Filterauswahl.</td></tr>';

        return `
            <div class="row g-2 align-items-center mb-3">
                <div class="col-md-5">
                    <div class="input-group input-group-sm">
                        <span class="input-group-text bg-white"><i class="fas fa-search text-muted" aria-hidden="true"></i></span>
                        <input type="search" class="form-control" id="ai-catalog-search" value="${escapeAiHtml(state.catalogSearch)}" placeholder="Modell-ID, Name oder Kategorie suchen...">
                    </div>
                </div>
                <div class="col-md-7 d-flex flex-wrap gap-1 ai-gov-filter-bar">${filterButtons}</div>
            </div>
            <div class="ai-gov-table-wrap">
                <table class="table table-hover align-middle ai-gov-table">
                    <thead>
                        <tr>
                            <th class="ai-gov-sticky-col">Modell &amp; Metadaten</th>
                            <th>Anbieterstatus</th>
                            <th>Health &amp; Latenz</th>
                            <th>Tests (getrennt)</th>
                            <th>Freigabe &amp; Rolle</th>
                            <th>Aktionen</th>
                        </tr>
                    </thead>
                    <tbody>${rows}</tbody>
                </table>
            </div>
            <div class="small text-muted mt-2">Angezeigt: <strong>${filtered.length}</strong> von <strong>${state.catalog.length}</strong> Modellen.</div>
        `;
    }

    function renderConfigTab() {
        const cfg = state.productionConfig;
        if (!cfg) {
            return '<div class="alert alert-warning mb-0"><i class="fas fa-triangle-exclamation me-2" aria-hidden="true"></i>Es liegt keine produktive Konfiguration (<code>ai_production_config</code>) vor.</div>';
        }
        const canManage = canManageAiGovernance();
        const dis = canManage ? '' : 'disabled';
        const modelIds = state.catalog.map(m => m.model_id);
        const primaryOptions = modelIds.map(id => `<option value="${escapeAiHtml(id)}" ${id === cfg.primary_model ? 'selected' : ''}>${escapeAiHtml(id)}</option>`).join('');
        const fallbackStr = Array.isArray(cfg.fallback_chain) ? cfg.fallback_chain.join(', ') : '';

        const overrideFields = AI_USE_CASES.map(uc => {
            const ov = cfg.use_case_overrides?.[uc] || {};
            const effMode = resolveEffectiveMode(cfg, uc);
            const ovPrim = typeof ov.primary_model === 'string' ? ov.primary_model : '';
            const ovFb = Array.isArray(ov.fallback_chain) ? ov.fallback_chain.join(', ') : '';
            const opts = ['<option value="">— Kein Override (Standard) —</option>']
                .concat(modelIds.map(id => `<option value="${escapeAiHtml(id)}" ${id === ovPrim ? 'selected' : ''}>${escapeAiHtml(id)}</option>`))
                .join('');
            return `
                <div class="col-md-6">
                    <div class="border rounded p-2 bg-white h-100">
                        <div class="d-flex justify-content-between align-items-center mb-1">
                            <span class="fw-bold small">${escapeAiHtml(USE_CASE_LABELS[uc])}</span>
                            <span class="badge ${effMode === 'transition' ? 'bg-warning text-dark' : 'bg-success-subtle text-success border border-success-subtle'}">${effMode}</span>
                        </div>
                        ${uc === 'audio_transcription' ? '<div class="small text-muted mb-2"><i class="fas fa-shield-halved me-1" aria-hidden="true"></i>Striktes Opt-in: ohne Override greift ausschliesslich Cloudflare Whisper (kein globales Erbe).</div>' : ''}
                        <label class="form-label small mb-1" for="ai-cfg-ov-prim-${uc}">Override Primärmodell</label>
                        <select class="form-select form-select-sm mb-2" id="ai-cfg-ov-prim-${uc}" ${dis}>${opts}</select>
                        <label class="form-label small mb-1" for="ai-cfg-ov-fb-${uc}">Override Fallback-Kette (kommagetrennt, leer = Standard)</label>
                        <input type="text" class="form-control form-control-sm" id="ai-cfg-ov-fb-${uc}" value="${escapeAiHtml(ovFb)}" placeholder="z. B. modell-a, modell-b" ${dis}>
                    </div>
                </div>
            `;
        }).join('');

        const activeTransitionUcs = ['general_text', 'structured_json', 'ocr_vision'].filter(uc => cfg.transition_config?.[uc]?.mode === 'transition');
        const switchStrictHtml = activeTransitionUcs.length > 0
            ? activeTransitionUcs.map(uc => `
                <div class="form-check form-check-inline">
                    <input class="form-check-input ai-cfg-switch-strict" type="checkbox" id="ai-cfg-strict-${uc}" value="${uc}" ${dis}>
                    <label class="form-check-label small" for="ai-cfg-strict-${uc}">${escapeAiHtml(USE_CASE_LABELS[uc])} auf <code>strict</code> umstellen</label>
                </div>
            `).join('')
            : '<span class="small text-muted">Alle Einsatzbereiche laufen bereits im Strict-Modus.</span>';

        const defaultExtendDate = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 16);
        const extendSection = activeTransitionUcs.length > 0
            ? `
                <div class="card border mt-3">
                    <div class="card-body p-3">
                        <div class="fw-bold small text-uppercase text-muted mb-2"><i class="fas fa-clock-rotate-left me-1 text-warning" aria-hidden="true"></i>Übergangsfrist protokolliert verlängern (max. +14 Tage)</div>
                        <div class="row g-2 small">
                            <div class="col-md-4">
                                <label class="form-label fw-semibold mb-1" for="ai-ext-uc">Einsatzbereich</label>
                                <select class="form-select form-select-sm" id="ai-ext-uc" ${dis}>
                                    ${activeTransitionUcs.map(uc => `<option value="${uc}">${escapeAiHtml(USE_CASE_LABELS[uc])}</option>`).join('')}
                                </select>
                            </div>
                            <div class="col-md-4">
                                <label class="form-label fw-semibold mb-1" for="ai-ext-date">Neues Ablaufdatum</label>
                                <input type="datetime-local" class="form-control form-control-sm" id="ai-ext-date" value="${escapeAiHtml(defaultExtendDate)}" ${dis}>
                            </div>
                            <div class="col-md-4 d-flex align-items-end">
                                ${canManage
                                    ? '<button type="button" class="btn btn-warning btn-sm w-100" data-ai-action="extend-transition"><i class="fas fa-clock me-1" aria-hidden="true"></i>Frist verlängern</button>'
                                    : '<span class="text-muted">Read-Only</span>'}
                            </div>
                            <div class="col-12">
                                <label class="form-label fw-semibold mb-1" for="ai-ext-reason">Pflichtbegründung (mindestens 15 Zeichen)</label>
                                <input type="text" class="form-control form-control-sm" id="ai-ext-reason" maxlength="500" placeholder="Warum wird die Übergangsfrist benötigt?" ${dis}>
                            </div>
                        </div>
                    </div>
                </div>
            `
            : '';

        const auditLog = Array.isArray(cfg.transition_audit_log) ? cfg.transition_audit_log : [];
        const auditRows = auditLog.length > 0
            ? auditLog.slice().reverse().map(entry => `
                <tr>
                    <td><code>${escapeAiHtml(entry.use_case || '–')}</code></td>
                    <td>${escapeAiHtml(formatDateTime(entry.old_expires_at))}</td>
                    <td>${escapeAiHtml(formatDateTime(entry.new_expires_at))}</td>
                    <td>${escapeAiHtml(entry.reason || '–')}</td>
                    <td>${escapeAiHtml(formatDateTime(entry.extended_at))}</td>
                </tr>
            `).join('')
            : '<tr><td colspan="5" class="text-center text-muted small py-3">Noch keine protokollierten Übergangsverlängerungen vorhanden.</td></tr>';

        return `
            <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
                <div class="small text-muted">Konfigurationsversion: <strong class="text-dark">v${escapeAiHtml(cfg.config_version)}</strong> · Zuletzt geändert: ${escapeAiHtml(formatDateTime(cfg.updated_at))}</div>
                ${!canManage ? '<span class="badge bg-light text-muted border">Nur Leserechte (logins.manage erforderlich)</span>' : ''}
            </div>
            <div class="card border mb-3">
                <div class="card-body p-3">
                    <div class="row g-3">
                        <div class="col-md-5">
                            <label class="form-label fw-bold small" for="ai-cfg-primary">Globales Primärmodell</label>
                            <select class="form-select form-select-sm" id="ai-cfg-primary" ${dis}>${primaryOptions}</select>
                        </div>
                        <div class="col-md-7">
                            <label class="form-label fw-bold small" for="ai-cfg-fallback">Globale Fallback-Kette (kommagetrennt, ohne Primärmodell)</label>
                            <input type="text" class="form-control form-control-sm" id="ai-cfg-fallback" value="${escapeAiHtml(fallbackStr)}" placeholder="Leer = keine globale Fallback-Kette" ${dis}>
                        </div>
                        <div class="col-12">
                            <div class="fw-bold small mb-2">Use-Case-Overrides (unterliegen immer Strict!)</div>
                            <div class="row g-2">${overrideFields}</div>
                        </div>
                        <div class="col-12">
                            <div class="fw-bold small mb-1">Dauerhafter Wechsel auf Strict-Modus</div>
                            ${switchStrictHtml}
                        </div>
                        ${canManage ? `
                        <div class="col-12 d-flex justify-content-end">
                            <button type="button" class="btn btn-primary btn-sm" data-ai-action="save-prod-config">
                                <i class="fas fa-save me-1" aria-hidden="true"></i>Produktionskonfiguration speichern (v${escapeAiHtml(cfg.config_version)})
                            </button>
                        </div>` : ''}
                    </div>
                </div>
            </div>
            ${extendSection}
            <div class="mt-3">
                <div class="fw-bold small text-uppercase text-muted mb-2"><i class="fas fa-clipboard-list me-1 text-primary" aria-hidden="true"></i>Transition-Audit-Log</div>
                <div class="ai-gov-table-wrap">
                    <table class="table table-sm ai-gov-table">
                        <thead><tr><th>Einsatzbereich</th><th>Alt</th><th>Neu</th><th>Begründung</th><th>Erfasst</th></tr></thead>
                        <tbody>${auditRows}</tbody>
                    </table>
                </div>
            </div>
        `;
    }

    function renderHistoryTab() {
        const srcFilter = state.historySourceFilter || 'all';
        const q = String(state.historySearch || '').trim().toLowerCase();
        const filtered = state.testRuns.filter(r => {
            if (srcFilter !== 'all' && r.trigger_source !== srcFilter) return false;
            if (q) {
                const hay = `${r.model_id || ''} ${r.sync_run_id || ''} ${r.error_message || ''}`.toLowerCase();
                if (!hay.includes(q)) return false;
            }
            return true;
        });

        const rows = filtered.length > 0
            ? filtered.map(r => `
                <tr>
                    <td class="text-nowrap">${escapeAiHtml(formatDateTime(r.tested_at))}</td>
                    <td><span class="badge ${r.trigger_source === 'cron' ? 'bg-primary-subtle text-primary border border-primary-subtle' : 'bg-light text-dark border'}">${escapeAiHtml(r.trigger_source)}</span></td>
                    <td class="ai-gov-mono" style="min-width:150px;">${escapeAiHtml(r.sync_run_id || '–')}</td>
                    <td class="ai-gov-mono">${escapeAiHtml(r.model_id)}</td>
                    <td>${renderHealthBadge(r.health_status)}</td>
                    <td class="text-nowrap">${escapeAiHtml(r.http_status ?? '–')}${r.audio_http_status !== null && r.audio_http_status !== undefined ? ` / Audio: ${escapeAiHtml(r.audio_http_status)}` : ''}</td>
                    <td>
                        <div class="ai-gov-badge-stack">
                            ${renderBoolTestBadge('Text', r.text_test_ok)}
                            ${renderBoolTestBadge('JSON', r.json_test_ok)}
                            ${renderBoolTestBadge('Audio', r.audio_api_accessible)}
                        </div>
                    </td>
                    <td class="text-end font-monospace text-nowrap">${r.latency_ms !== null && r.latency_ms !== undefined ? `${Number(r.latency_ms) || 0} ms` : '–'}</td>
                    <td class="small text-danger" style="max-width:220px;word-break:break-word;">${escapeAiHtml(r.error_message || '')}</td>
                </tr>
            `).join('')
            : '<tr><td colspan="9" class="text-center text-muted py-4">Keine Testläufe für deine Filterauswahl gefunden.</td></tr>';

        return `
            <div class="row g-2 align-items-center mb-3">
                <div class="col-md-4">
                    <select class="form-select form-select-sm" id="ai-history-source">
                        <option value="all" ${srcFilter === 'all' ? 'selected' : ''}>Alle Quellen</option>
                        <option value="cron" ${srcFilter === 'cron' ? 'selected' : ''}>cron</option>
                        <option value="admin_manual" ${srcFilter === 'admin_manual' ? 'selected' : ''}>admin_manual</option>
                        <option value="single_model" ${srcFilter === 'single_model' ? 'selected' : ''}>single_model</option>
                        <option value="ocr_verification" ${srcFilter === 'ocr_verification' ? 'selected' : ''}>ocr_verification</option>
                        <option value="audio_verification" ${srcFilter === 'audio_verification' ? 'selected' : ''}>audio_verification</option>
                    </select>
                </div>
                <div class="col-md-8">
                    <input type="search" class="form-control form-control-sm" id="ai-history-search" value="${escapeAiHtml(state.historySearch)}" placeholder="Nach Modell-ID, sync_run_id oder Fehlertext filtern...">
                </div>
            </div>
            <div class="ai-gov-table-wrap">
                <table class="table table-hover align-middle ai-gov-table">
                    <thead>
                        <tr>
                            <th>Zeitpunkt</th>
                            <th>Quelle</th>
                            <th>sync_run_id</th>
                            <th>Modell</th>
                            <th>Health</th>
                            <th>HTTP</th>
                            <th>Tests</th>
                            <th class="text-end">Latenz</th>
                            <th>Fehler</th>
                        </tr>
                    </thead>
                    <tbody>${rows}</tbody>
                </table>
            </div>
            <div class="small text-muted mt-2">Angezeigt: <strong>${filtered.length}</strong> von <strong>${state.testRuns.length}</strong> zuletzt geladenen Testläufen (max. 120).</div>
        `;
    }

    window.renderAiCockpit = function () {
        const container = document.getElementById('ai-health-status-body');
        if (!container) return;

        const headerMeta = document.getElementById('ai-gov-header-meta');
        if (headerMeta) {
            if (state.loadError) {
                headerMeta.className = 'badge bg-danger text-white fw-semibold';
                headerMeta.textContent = 'Ladefehler';
            } else if (state.productionConfig) {
                headerMeta.className = 'badge bg-light text-dark fw-semibold';
                headerMeta.textContent = `v${state.productionConfig.config_version} · ${state.catalog.length} Modelle`;
            } else {
                headerMeta.className = 'badge bg-secondary-subtle text-dark fw-semibold';
                headerMeta.textContent = 'Nicht geladen';
            }
        }

        const footerInfo = document.getElementById('ai-health-footer-info');
        if (footerInfo) {
            const roText = canManageAiGovernance() ? 'Admin-Modus' : 'Nur Leserechte (Read-Only)';
            const verText = state.productionConfig ? ` · Konfig v${state.productionConfig.config_version}` : '';
            const updText = state.fetchedAt ? ` · Stand ${formatDateTime(state.fetchedAt)}` : '';
            footerInfo.innerHTML = `<i class="fas fa-info-circle me-1" aria-hidden="true"></i>Cron täglich 04:00 Uhr · ${escapeAiHtml(roText + verText + updText)}`;
        }

        if (state.loadError) {
            container.innerHTML = `
                <div class="alert alert-danger mb-0">
                    <div class="fw-bold mb-1"><i class="fas fa-exclamation-triangle me-2" aria-hidden="true"></i>KI-Governance-Daten konnten nicht geladen werden</div>
                    <div>${escapeAiHtml(state.loadError)}</div>
                    <div class="small mt-2">Es werden bewusst keine veralteten Daten oder Standard-Modelle als Ersatz angezeigt. Klicke unten auf <strong>«Ansicht aktualisieren»</strong>, um es erneut zu versuchen.</div>
                </div>
            `;
            return;
        }

        const tabs = [
            { id: 'overview', icon: 'fa-gauge-high', label: 'Übersicht & Status' },
            { id: 'catalog', icon: 'fa-table-list', label: `Modellkatalog (${state.catalog.length})` },
            { id: 'config', icon: 'fa-sliders', label: 'Einsatzbereiche & Konfiguration' },
            { id: 'history', icon: 'fa-clock-rotate-left', label: `Testhistorie & Sync (${state.testRuns.length})` }
        ];

        const navHtml = `
            <ul class="nav nav-tabs ai-gov-tabs mb-3" role="tablist">
                ${tabs.map(t => `
                    <li class="nav-item" role="presentation">
                        <button type="button" class="nav-link ${state.activeTab === t.id ? 'active' : ''}" role="tab" aria-selected="${state.activeTab === t.id ? 'true' : 'false'}" data-ai-action="switch-tab" data-tab="${t.id}">
                            <i class="fas ${t.icon}" aria-hidden="true"></i>${escapeAiHtml(t.label)}
                        </button>
                    </li>
                `).join('')}
            </ul>
        `;

        let tabContent = '';
        if (state.activeTab === 'catalog') tabContent = renderCatalogTab();
        else if (state.activeTab === 'config') tabContent = renderConfigTab();
        else if (state.activeTab === 'history') tabContent = renderHistoryTab();
        else tabContent = renderOverviewTab();

        container.innerHTML = `${navHtml}<div class="ai-gov-tab-pane" role="tabpanel">${tabContent}</div>`;
        bindCockpitEvents(container);
    };

    // Abwärtskompatibilitäts-Alias
    window.renderAiHealthReport = function () {
        window.renderAiCockpit();
    };

    function bindCockpitEvents(container) {
        if (!container || container.dataset.aiDelegated === '1') return;
        container.dataset.aiDelegated = '1';

        container.addEventListener('click', async (e) => {
            const btn = e.target.closest('[data-ai-action]');
            if (!btn) return;
            const action = btn.getAttribute('data-ai-action');

            if (action === 'switch-tab') {
                state.activeTab = btn.getAttribute('data-tab') || 'overview';
                window.renderAiCockpit();
                return;
            }
            if (action === 'catalog-filter') {
                state.catalogFilter = btn.getAttribute('data-filter') || 'all';
                window.renderAiCockpit();
                return;
            }
            if (action === 'open-panel') {
                const modelId = btn.getAttribute('data-model-id');
                const type = btn.getAttribute('data-panel-type');
                if (state.openCatalogPanel && state.openCatalogPanel.modelId === modelId && state.openCatalogPanel.type === type) {
                    state.openCatalogPanel = null;
                } else {
                    state.openCatalogPanel = { modelId, type };
                }
                window.renderAiCockpit();
                return;
            }
            if (action === 'close-panel') {
                state.openCatalogPanel = null;
                window.renderAiCockpit();
                return;
            }
            if (action === 'run-single-test') {
                const modelId = btn.getAttribute('data-model-id');
                const includeAudio = Boolean(document.getElementById('ai-single-include-audio')?.checked);
                await callSingleModelTest(modelId, includeAudio, btn);
                return;
            }
            if (action === 'run-ocr-test') {
                const modelId = btn.getAttribute('data-model-id');
                const fileInput = document.getElementById('ai-ocr-test-file');
                const mode = document.getElementById('ai-ocr-test-mode')?.value || 'standblatt';
                await callOcrCandidateTest(modelId, fileInput?.files?.[0] || null, mode, btn);
                return;
            }
            if (action === 'save-gov') {
                const modelId = btn.getAttribute('data-model-id');
                const selectedUcs = Array.from(container.querySelectorAll('.ai-gov-edit-uc:checked')).map(el => el.value);
                const successor = String(document.getElementById('ai-gov-edit-successor')?.value || '').trim();
                const retDate = String(document.getElementById('ai-gov-edit-retirement')?.value || '').trim();
                const clearRet = Boolean(document.getElementById('ai-gov-edit-clear-ret')?.checked);
                const payload = {
                    p_model_id: modelId,
                    p_category: document.getElementById('ai-gov-edit-category')?.value || null,
                    p_approval_status: document.getElementById('ai-gov-edit-approval')?.value || null,
                    p_approved_use_cases: selectedUcs,
                    p_approval_note: String(document.getElementById('ai-gov-edit-note')?.value || '').trim() || null,
                    p_ocr_verified: Boolean(document.getElementById('ai-gov-edit-ocr')?.checked),
                    p_ocr_verification_note: String(document.getElementById('ai-gov-edit-ocr-note')?.value || '').trim() || null,
                    p_audio_test_ok: Boolean(document.getElementById('ai-gov-edit-audio')?.checked),
                    p_audio_verification_note: String(document.getElementById('ai-gov-edit-audio-note')?.value || '').trim() || null,
                    p_is_alias: Boolean(document.getElementById('ai-gov-edit-alias')?.checked),
                    p_retirement_date: (!clearRet && retDate) ? retDate : null,
                    p_clear_retirement_date: clearRet,
                    p_recommended_successor: successor || null
                };
                await callUpdateModelGovernance(payload, btn);
                return;
            }
            if (action === 'save-prod-config') {
                if (!state.productionConfig) return;
                const parseList = (str) => String(str || '').split(',').map(s => s.trim()).filter(Boolean);
                const primaryModel = String(document.getElementById('ai-cfg-primary')?.value || '').trim();
                const fallbackChain = parseList(document.getElementById('ai-cfg-fallback')?.value);
                const overrides = {};
                AI_USE_CASES.forEach(uc => {
                    const ovPrim = String(document.getElementById(`ai-cfg-ov-prim-${uc}`)?.value || '').trim();
                    const ovFbRaw = String(document.getElementById(`ai-cfg-ov-fb-${uc}`)?.value || '').trim();
                    overrides[uc] = {
                        primary_model: ovPrim || null,
                        fallback_chain: ovFbRaw ? parseList(ovFbRaw) : null
                    };
                });
                const switchStrict = Array.from(container.querySelectorAll('.ai-cfg-switch-strict:checked')).map(el => el.value);
                await callSaveProductionConfig({
                    p_primary_model: primaryModel,
                    p_fallback_chain: fallbackChain,
                    p_use_case_overrides: overrides,
                    p_expected_version: state.productionConfig.config_version,
                    p_switch_strict_use_cases: switchStrict
                }, btn);
                return;
            }
            if (action === 'extend-transition') {
                if (!state.productionConfig) return;
                const uc = document.getElementById('ai-ext-uc')?.value || '';
                const dateVal = document.getElementById('ai-ext-date')?.value || '';
                const reason = String(document.getElementById('ai-ext-reason')?.value || '').trim();
                if (reason.length < 15) {
                    await showPortalAlert('Begründung zu kurz', 'Bitte gib eine Begründung mit mindestens 15 Zeichen an.', 'warning');
                    return;
                }
                const parsedDate = new Date(dateVal);
                if (!dateVal || isNaN(parsedDate.getTime())) {
                    await showPortalAlert('Ungültiges Datum', 'Bitte wähle ein gültiges Ablaufdatum aus.', 'warning');
                    return;
                }
                await callExtendTransition({
                    p_use_case: uc,
                    p_new_expires_at: parsedDate.toISOString(),
                    p_reason: reason,
                    p_expected_version: state.productionConfig.config_version
                }, btn);
            }
        });

        container.addEventListener('change', (e) => {
            if (e.target && e.target.name === 'ai-text-provider-radio') {
                window.setAiTextProvider(e.target.value);
                return;
            }
            if (e.target && e.target.id === 'ai-history-source') {
                state.historySourceFilter = e.target.value || 'all';
                window.renderAiCockpit();
            }
        });

        container.addEventListener('input', (e) => {
            if (e.target && e.target.id === 'ai-catalog-search') {
                state.catalogSearch = e.target.value;
                const pos = e.target.selectionStart;
                window.renderAiCockpit();
                const next = document.getElementById('ai-catalog-search');
                if (next) {
                    next.focus();
                    try { next.setSelectionRange(pos, pos); } catch (_) {}
                }
                return;
            }
            if (e.target && e.target.id === 'ai-history-search') {
                state.historySearch = e.target.value;
                const pos = e.target.selectionStart;
                window.renderAiCockpit();
                const next = document.getElementById('ai-history-search');
                if (next) {
                    next.focus();
                    try { next.setSelectionRange(pos, pos); } catch (_) {}
                }
            }
        });
    }

    // === 9. Modal öffnen (Read-Only, löst niemals check_ai_models aus) ===

    window.openAiHealthModal = async function () {
        const modalEl = document.getElementById('modal-ai-health');
        if (!modalEl) return;

        const btnCheck = document.getElementById('btn-run-ai-check');
        const canRun = canManageAiGovernance();
        if (btnCheck) {
            btnCheck.classList.toggle('d-none', !canRun);
            btnCheck.disabled = !canRun;
        }

        const modal = bootstrap.Modal.getOrCreateInstance(modalEl);
        modal.show();

        const container = document.getElementById('ai-health-status-body');
        if (!state.loaded && container) {
            container.innerHTML = `
                <div class="text-center py-5">
                    <div class="spinner-border text-primary mb-3" role="status"></div>
                    <h6 class="text-muted">Lade aktuelle Governance-Konfiguration &amp; Modellkatalog...</h6>
                </div>
            `;
        }
        await window.loadAiGovernanceState({ force: !state.loaded });
        window.renderAiCockpit();
        window.updateAiStatusBadges();
    };

    // Reine Logik-Helfer für automatisierte Tests & Diagnosen
    window.__aiGovernanceHelpers = {
        escapeAiHtml,
        isModelStrictEligible,
        resolveEffectiveMode,
        isModelEligibleForUseCase,
        resolveChainForUseCase,
        isTransitionOnlyModel,
        evaluateSyncAndReceiptStatus,
        evaluateAudioPathStatus,
        extractRpcErrorCode,
        translateRpcError,
        getState: () => state
    };

    // Initiales Read-Only-Laden der Status-Badges nach Seitenstart
    document.addEventListener('DOMContentLoaded', () => {
        setTimeout(async () => {
            await window.loadAiGovernanceState({ force: false });
            window.updateAiStatusBadges();
        }, 1500);
    });
})();
