# Fachdokumentation: KI-Modell-Governance & Automatischer Healthcheck

> **Status:** PRODUKTIV IMPLEMENTIERT (Phase 1–5 abgeschlossen)  
> **Stand:** 29. Dezember 2026  
> **Version:** 2-Ebenen-Governance `v3.1.6` / Cloudflare Worker `2026-12-29-v21c-ai-model-governance` / Edge Function `ai-model-sync`  
> **Komponenten:** Cloudflare Worker (`WORKER/v1-vorstand.js`), Supabase Edge Function (`supabase/functions/ai-model-sync/index.ts`), Supabase PostgreSQL (`ai_model_catalog`, `ai_production_config`, `ai_model_test_runs`, `ai_cron_sync_receipts`, `ai_governance_migration_registry`, `system_app_configs`, `mail_logs`), Vorstand-Cockpit (`vorstand/index.html`, `vorstand/js/ai-health.js`, `vorstand/js/news.js`, `vorstand/js/resultate/resultate-ui.js`)  

---

## 1. Ausgangslage & Zielsetzung

Google deprecatiert ältere Gemini-Modelle (HTTP `404` *«no longer available»*) und verzeichnet bei einzelnen Modellen temporäre Kapazitätsengpässe (HTTP `503` *«high demand»* / HTTP `429`). Mehrere Fachmodule des Vereinsportals nutzen KI-Dienste:

1. **KI-News & Social Media** (`structured_json`: `news.js`, `umfragen-controlling.js`)
2. **Protokolle & freie Textaufgaben** (`general_text`: `news.js`)
3. **Standblatt- & Resultate-OCR** (`ocr_vision`: `resultate-events.js`, `jahresmeisterschaft-import.js`, `jahresmeisterschaft-inbox.js`)
4. **Meeting-Audio-Transkription** (`audio_transcription`: `meeting-recorder.js` – striktes Opt-in, Cloudflare Whisper als separater Fallback)

Die bisherige Modellauswahl mit Legacy-Hardcodes (`GEMINI_EMERGENCY_SEED`, `gemini-flash-latest`) wurde durch eine **namensunabhängige 2-Ebenen-Governance** abgelöst. Der Cron-Job darf niemals eigenmächtig produktive Modelle wechseln oder Kandidaten freigeben.

---

## 2. Architektur: 2-Ebenen-Governance & HMAC-Sync

```mermaid
flowchart TD
    subgraph Trigger ["1. Trigger & Admin"]
        Cron["Cloudflare Worker scheduled()<br/>(täglich, sync_run_id)"]
        Manual["Admin-Prüflauf / Einzel- / OCR-Test<br/>(Cockpit mit UIConfirmKit)"]
        AdminCfg["Admin-Konfiguration<br/>(logins.manage / admin)"]
    end

    subgraph Worker ["2. Cloudflare Worker (v21c)"]
        Disc["Paginierte Discovery (/v1beta/models)<br/>Budget: 8 Discovery / 28 Testing / 2 Finalize"]
        Test["Inhalts-/Schema-Tests<br/>(Text, JSON, optional Audio-Ping)"]
        Sign["Raw-Body HMAC-SHA256<br/>(Timestamp + Request-ID)"]
        Runtime["executeGeminiWithFallback()<br/>5-Min. Fail-Closed-Cache (HTTP 503)"]
    end

    subgraph Edge ["3. Edge Function (CT 117)"]
        SyncFn["ai-model-sync<br/>(HMAC, ±300s, Replay-Schutz)"]
    end

    subgraph Supabase ["4. Single Source of Truth: PostgreSQL CT 117"]
        Cat["public.ai_model_catalog<br/>(4 getrennte Dimensionen)"]
        Runs["public.ai_model_test_runs<br/>(Historie inkl. audio_http_status)"]
        Receipts["public.ai_cron_sync_receipts<br/>(FORCE RLS, service_role only)"]
        Prod["public.ai_production_config<br/>(Optimistic Locking config_version)"]
        Reg["public.ai_governance_migration_registry<br/>(56 Objekte, FORCE RLS)"]
        Compat["system_app_configs<br/>(Projektion + ai_text_provider)"]
    end

    Cron --> Disc --> Test --> Sign --> SyncFn
    SyncFn --> Receipts
    SyncFn --> Cat
    SyncFn --> Runs
    SyncFn --> Compat
    Manual --> Disc
    AdminCfg --> Prod
    AdminCfg --> Cat
    Runtime --> Prod
    Runtime --> Cat
```

---

## 3. Die Komponenten im Detail

### 3.1 Datenmodell & Governance-Regeln (`supabase/migrations/20261228_ai_model_governance.sql`, `v3.1.6`)
- **2-Ebenen-Trennung:**
  - `public.ai_model_catalog`: dynamisch synchronisierter Modellkatalog (aktuell `75` `available` Modelle, alle neu entdeckten Modelle starten als `candidate`).
  - `public.ai_production_config` (`id = 1`, `config_version` für Optimistic Locking): einzige verbindliche Quelle für den Produktivbetrieb, ausschliesslich durch `admin` / `logins.manage` über RPCs gepflegt.
  - `public.ai_model_test_runs`: unveränderliche Testhistorie mit `sync_run_id`, `trigger_source` (`cron`, `admin_manual`, `single_model`, `ocr_verification`, `audio_verification`) und separatem `audio_http_status`.
  - `public.ai_cron_sync_receipts`: atomarer Replay-Schutz (`FORCE RLS`, `service_role`-only).
  - `public.ai_governance_migration_registry`: interner Idempotenz- & Integritätsschutz (`56` registrierte Objekte, `FORCE RLS`, `0` Nicht-Owner-Grants).
- **4 getrennte Zustandsdimensionen:**
  - `availability_status` (`available` | `unavailable`) + `api_accessible` (`true` | `false` | `null`)
  - `health_status` (`untested` | `healthy` | `degraded` | `error` | `timeout`)
  - `approval_status` (`candidate` | `approved` | `rejected`) + `approved_use_cases`
  - `usage_role` (`primary` | `fallback` | `unused`)
  - Ergänzt um Lifecycle-/Alias-Felder (`is_alias`, `retirement_date`, `recommended_successor`) und manuelle Klassifizierung (`category`, `category_source`).
- **Strikte `NULL`-Regel & Audio-Isolation (`K3`):**
  - `general_text`: `available` & `api_accessible` & `approved` & `text_test_ok`
  - `structured_json`: zusätzlich `json_test_ok`
  - `ocr_vision`: zusätzlich `json_test_ok` & manuelle fachliche Abnahme `ocr_verified`
  - `audio_transcription`: `available` & `api_accessible` & `approved` & `audio_api_accessible` & `audio_test_ok` (**ohne** zusätzlichen `text_test_ok`-Zwang; striktes Opt-in via `use_case_overrides`, kein globales Erbe).
- **Expliziter Option-B-Initial-Seed:**
  - `primary_model = 'gemini-3.5-flash-lite'`, `fallback_chain = '{}'`
  - `general_text`, `structured_json`, `ocr_vision`: `transition` nur mit `['gemini-3.5-flash-lite']`, max. 14 Tage (serverseitig per Trigger erzwungen, Verlängerung via `extend_ai_transition_admin` mit Pflichtbegründung ≥ 15 Zeichen)
  - `audio_transcription`: sofort `strict` mit leerer Liste (Cloudflare Whisper bleibt separater Fallback).
- **HTTP-Fehlermatrix (`K2`):** `403`, `429`, `500`, `503` und Timeout überschreiben bestehende `api_accessible`, `text_test_ok`, `json_test_ok` und `audio_api_accessible` nicht; HTTP `404` bei `:generateContent` setzt `api_accessible = false`, belässt aber `availability_status = 'available'`.
- **Admin-RPCs (`config_version` Optimistic Locking):**
  - `set_ai_production_config_admin(p_primary_model, p_fallback_chain, p_use_case_overrides, p_expected_version, p_switch_strict_use_cases)`
  - `update_ai_model_governance_admin(...)` (13 Parameter; Ablehnung entfernt `approved_use_cases`; reine Metadaten-Updates bleiben auch auf später `unavailable`/404-Modellen möglich)
  - `extend_ai_transition_admin(p_use_case, p_new_expires_at, p_reason, p_expected_version)`
  - `get_ai_runtime_governance_snapshot()` (minimaler Read-Only-Snapshot für den Worker)
- **Ablösung der Legacy-Cron-RPC (`20261229_revoke_ai_health_cron_anon.sql`):**
  - Auf CT 117 wurde `EXECUTE` für `PUBLIC` und `anon` auf `public.record_ai_model_health_cron(text, jsonb, text, boolean, text, text)` entzogen (`HTTP 401` / `SQLSTATE 42501`).

### 3.2 Edge Function `ai-model-sync` (`supabase/functions/ai-model-sync/index.ts`)
- Nimmt ausschliesslich HMAC-SHA256-signierte `POST`-Requests des Cron-Workers entgegen (Signatur über unveränderte Raw-Body-Bytes inkl. `X-Cron-Timestamp` ±300 s und `X-Cron-Request-Id`).
- Unterstützt ein optionales Rotationssecret (`AI_MODEL_SYNC_HMAC_SECRET_PREVIOUS` mit Ablaufzeit, max. 24 h).
- Atomarer Replay-Schutz: `sync_ai_model_catalog_service` (`service_role`-only) schreibt Receipt (`status = 'processed'`) und Katalog-/Testdaten in **derselben** Datenbanktransaktion; parallele Replays werden strikt mit `[200, 409]` abgewiesen.

### 3.3 Cloudflare Worker `v1-vorstand-api` (`2026-12-29-v21c-ai-model-governance`)
- **Entfernt:** `GEMINI_DEFAULT_MODEL`, `GEMINI_EMERGENCY_SEED`, `isAllowedGeminiModel`.
- **Fail-Closed-Snapshot-Cache:** `getGovernanceSnapshot` cached max. 5 Minuten; bei Ausfall erfolgt **kein** Rückfall auf Stale-Cache, `system_app_configs.ai_model_health` oder Modellheuristiken, sondern `HTTP 503`.
- **Paginierte Discovery & `BudgetedFetcher`:** Vollständige `/v1beta/models`-Pagination (`syncComplete`), synchron reservierte Subrequest-Kontingente (`8` Discovery / `28` Testing / `2` Finalize fest reserviert), parallele 5er-Batches für Modelltests + parallele Workers-AI-Pings.
- **Inhalts- & Schema-Validierung:** Ein HTTP `200` allein zählt nicht als bestandener Test – Text- und JSON-Tests (`{"status":"ok","code":200}`) prüfen Antwortinhalt und Schema-Konformität.
- **Use-Case-Routing & Fixes:** Alle 10 Gemini-Aufrufstellen nutzen `useCase` (`general_text`, `structured_json`, `ocr_vision`, `audio_transcription`), inkl. `extract_pdf`-Fix und `responseMimeType: "application/json"` für JSON-Routen.
- **Geschützte Admin-Testendpunkte:** `POST /?action=test_single_ai_model` und `POST /?action=test_ocr_candidate` (Rate-Limit über `ocr_board`; `test_ocr_candidate` aktiviert **niemals** `ocr_verified`).
- **Umschaltbarer Text-Anbieter (`ai_text_provider`):** Für reine Text-Aufgaben weiterhin zwischen `workers_ai` und `gemini` umschaltbar; Bilder, Standblatt-OCR, PDFs und Audio bleiben sauber isoliert.
- **Bereinigtes Cron-Logging:** `scheduled()` protokolliert `sync_run_id` und einen begrenzten Fehlercode-Enum (`discovery_error_code`), niemals Secrets oder rohe Fehlermeldungen.
- **Erster produktiver Cron-Nachweis (`2026-12-29T17:09:44Z`):** `sync_run_id = 299ea53f-f49f-4e4e-9ab9-cc90d8d3da93`, `sync_complete = true`, `catalog_count = 75`, `tested_count = 14`, `healthy_count = 2`, `budget_used = { discovery: 2, testing: 21, finalize: 1 }`, Edge Function `POST /ai-model-sync 200` (76 ms), `ai_production_config` unverändert (`config_version = 1`).

### 3.4 Vorstandsportal-Cockpit (`vorstand/index.html`, `vorstand/js/ai-health.js`, `vorstand/js/news.js`, `vorstand/js/resultate/resultate-ui.js`)
- **4-Tab-Cockpit (`#modal-ai-health`, `UIModalKit`-konform, responsive):** `Übersicht & Status`, `Modellkatalog`, `Einsatzbereiche & Konfiguration`, `Testhistorie & Sync`.
- **Strikte 3-Stufen-Aktionstrennung:**
  1. **«Ansicht aktualisieren» (Read-Only, alle):** ausschliesslich REST `GET`, `0` Worker-Aufrufe, `0` DB-Writes.
  2. **«Katalog & Modelle jetzt prüfen» / «Einzeln testen» / «OCR testen» (Admin):** explizit bestätigt (`UIConfirmKit`), schreibt nur Katalog-/Testdaten.
  3. **Governance- & Konfigurationsmutationen (Admin):** `config_version`-Konfliktdialog (`CONFLICT_VERSION_MISMATCH`), `UIConfirmKit`, `UIButtonKit.withLoading`, Du-Form, striktes HTML-Escaping & Event-Delegation.
- **Präzisierung R1 (Receipt-Nachweis):** Korrelierte Cron-Läufe erscheinen als *«Cron-Sync erfolgreich korreliert – transaktionaler Receipt serverseitig geschützt»* mit dem ausdrücklichen Hinweis, dass die Existenz von `ai_cron_sync_receipts` (`FORCE RLS`) im Frontend nicht direkt verifiziert werden kann.
- **Präzisierung R2 (Audio-Status, 6 Zustände):** Ausschliesslich aus `use_case_overrides.audio_transcription` (K3) und Whisper-Einträgen aus `workers_ai_models`: `gemini_ok`, `gemini_degraded`, `whisper_ok`, `whisper_degraded` (Warnstatus – niemals als vollständig gesund dargestellt), `whisper_untested`, `none`.
- **Präzisierung R3 & Abwärtskompatibilität:**
  - `window.getAiPrimaryModel()` ohne `useCase` liefert `""`, sodass die 4 weiteren Fachmodule (`resultate-events.js`, `jahresmeisterschaft-import.js`, `jahresmeisterschaft-inbox.js`, `umfragen-controlling.js`) ohne Codeänderung serverseitig in `v21c` aufgelöst werden.
  - `initDynamicModels` nutzt einen getrennten Cache `${module}:${useCase}`, verwirft alte Optionen sofort (lässt `auto` immer verfügbar), invalidiert nach jeder Mutation (`invalidateAiDynamicModelsCache`) und zeigt Ladefehler sichtbar in Rot.
  - `news.js` sendet genau **1** Request (`model: 'auto'` oder Admin-Override), ohne Client-Fallback-Schleife oder Legacy-Hardcodes; `resultate-ui.js` und `#news-model` enthalten keine statischen Legacy-`<option>`-Einträge mehr.

---

## 4. Offizielle Referenzen

- Google Gemini API – Verfügbare Modelle: https://ai.google.dev/gemini-api/docs/models
- Google Gemini API – Abkündigungen & Nachfolger (Deprecations): https://ai.google.dev/gemini-api/docs/deprecations
