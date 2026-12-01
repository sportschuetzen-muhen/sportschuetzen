# Fachdokumentation: KI-Modell-Harmonisierung & Automatischer Healthcheck

> **Status:** PRODUKTIV IMPLEMENTIERT  
> **Stand:** 1. Dezember 2026  
> **Komponenten:** Cloudflare Worker (`v1-vorstand.js`), Supabase PostgreSQL (`system_app_configs`, `mail_logs`, `pg_cron`, `pg_net`), Vorstand-Cockpit (`ai-health.js`, `#modal-ai-health`)  

---

## 1. Ausgangslage & Problemstellung

Google deprecatiert ältere Gemini-Modelle (wie z.B. `gemini-2.5-flash` mit HTTP 404 *«no longer available»*) und verzeichnet bei einzelnen Flagship-Modellen (z.B. `gemini-3.8-flash` mit HTTP 503 *«UNAVAILABLE: high demand»*) temporäre Kapazitätsengpässe.

Da mehrere Fachmodule des Vereinsportals KI-Dienste nutzen:
1. **KI-News & Social Media** (Berichtserstellung, Bildinhaltsanalyse, Instagram/Facebook-Snippets)
2. **Protokoll-Archiv & Vision OCR** (Transkription alter Handschriften, Sütterlin & Fraktur)
3. **Standblatt-Erkennung** (PWA-Upload, SSV-Lizenz-, Barcode- und Anlass-Matching)
4. **Resultate OCR** (Auswärtige Schiessen, Rundenresultate)
5. **Umfragen / Generalversammlung** (Generierung von Einladungstexten)

durfte kein Modul mehr hardcodiert von einem einzelnen Sprachmodell abhängen. Bei einem Modell-Ausfall muss das System selbstheilend und transparent reagieren.

---

## 2. Architektur: 3-Säulen-Modell der KI-Harmonisierung

```mermaid
flowchart TD
    subgraph Trigger ["1. Trigger"]
        Cron["Supabase pg_cron (täglich 04:00 Uhr)<br/>& Cloudflare Worker scheduled()"]
        Manual["1-Klick Button im Cockpit<br/>(News & Resultate)"]
    end

    subgraph Worker ["2. Cloudflare Worker: checkAndTestAiModels()"]
        Catalog["Google API: GET /models"]
        Ping["Mini-Ping Test aller Kandidaten<br/>(Latenz, Status 200/503/404)"]
        Decide["Primärmodell & Fallback-Kette ermitteln"]
    end

    subgraph Supabase ["3. Single Source of Truth: Supabase CT 117"]
        Config["system_app_configs<br/>(ai_model_health, ai_primary_model)"]
        Alert["mail_logs<br/>(system_alert bei Ausfall)"]
    end

    Trigger --> Worker
    Catalog --> Ping --> Decide
    Decide --> Config
    Decide -- "Fehler / Ausfall" --> Alert
```

---

## 3. Die Komponenten im Detail

### 3.1 Einheitliche Ausführungskette (`executeGeminiWithFallback`) & Read-Through-Cache
Alle KI-Anfragen laufen zentral über `executeGeminiWithFallback` im Cloudflare Worker. Feste Versionsnummern sind weder im Worker noch in den Frontend-Modulen hinterlegt – im Code existiert nur noch ein minimales 2-Einträge-Notfall-Seed:
```javascript
const GEMINI_EMERGENCY_SEED = [
  "gemini-flash-latest",
  "gemini-flash-lite-latest"
];
```
- **Cold-Start-sicherer Read-Through-Cache:** Ist der Worker-Isolate-Cache (`_cachedModelReport`) nach einem Cold-Start leer oder älter als 5 Minuten, lädt `getCachedRecommendedChain()` die aktuellste `recommended_chain` direkt aus Supabase (`system_app_configs` → `ai_model_health`) nach.
- **Umschaltbarer Text-Anbieter (`ai_text_provider`):** Für reine Text-Aufgaben (News, Social Media, GV-Texte, Protokolle) kann über den Key `ai_text_provider` (`workers_ai` oder `gemini`, 60s Worker-Cache) im Cockpit-Modal zwischen Cloudflare Workers AI (`runWorkersAiTextFallback`) und Google Gemini als Primäranbieter umgeschaltet werden; der jeweils andere Anbieter dient automatisch als Fallback. Multimodale Requests (Bilder, Standblatt-OCR, PDFs) bleiben immer auf Google Gemini (mit bestehendem Vision-Fallback).
- **Sauberes Failover:** Bei `404`, `429`, `503` oder Timeouts wechselt der Worker automatisch zum nächsten Modell in der Kette; bei `400`/`403` (ungültiger Payload bzw. fehlende Berechtigung) bricht er sofort ab.

### 3.2 Automatischer Selbsttest & Parallele Modellentdeckung (`checkAndTestAiModels`)
Der Worker fragt Googles Model-Endpoint ab, entdeckt neue Modelle, filtert veraltete sowie kosten-/quota-gesperrte Spezialvarianten (inkl. `omni`-Modellen) heraus und führt **parallel** (`Promise.allSettled`) einen Mini-Ping gegen alle Kandidaten durch (`AbortSignal.timeout(8000)`, `generationConfig: { maxOutputTokens: 32, thinkingConfig: { thinkingBudget: 0 } }` mit generischem 1x Retry ohne `thinkingConfig` bei jedem HTTP `400`, damit weder Thinking-Modelle in Timeouts laufen noch Lite-Modelle an `thinkingConfig` scheitern):
- **`healthy` (200 OK):** Modell ist online und einsatzbereit; Latenz wird gemessen.
- **`degraded` (503):** Modell ist temporär überlastet (z.B. *high demand*).
- **`deprecated` (404/410):** Modell wurde von Google eingestellt.
- **`quota_exceeded` (429):** API-Limit erreicht.
- **Cloudflare Workers AI Live-Healthcheck (`pingAllWorkersAiModels`):** Parallel zu den Gemini-Pings testet der Worker ebenfalls alle in `ai_workers_models` konfigurierten Cloudflare-Modelle (Text/Chat, Embeddings `@cf/baai/bge-m3`, Vision und Whisper via 1×1-PNG bzw. kurzem stillem WAV) und speichert die Resultate unter `workers_ai_models` im Report.

### 3.3 Persistierung & Konfiguration in Supabase (`system_app_configs`)
Die Prüfergebnisse und Modell-Konfigurationen werden atomar in `public.system_app_configs` abgelegt (per Migration `147` auch für `anon`-Read-Through im Worker freigegeben):
- `key = 'ai_model_health'`: Vollständiger JSON-Prüfbericht inklusive Latenzen, `recommended_chain` und Timestamp.
- `key = 'ai_primary_model'`: Das aktuell empfohlene Standardmodell (z.B. `gemini-flash-latest`).
- `key = 'ai_workers_models'`: Zentrale JSON-Konfiguration für Cloudflare Workers AI (`archiv_fallback`, `vision`, `whisper`) mit 5-Min.-Worker-Cache – Modellwechsel sind dadurch ohne Worker-Redeploy möglich.
- `key = 'ai_text_provider'`: Umschalter für den primären Text-Anbieter (`workers_ai` oder `gemini`, per Migration `148` für `anon`-Read-Through freigegeben; im Cockpit-Modal `#modal-ai-health` durch `admin` / `logins.manage` umschaltbar).

### 3.4 Automatischer Cron-Job & Admin-Alarmierung
1. **Cloudflare Worker Cron Trigger (`scheduled()`):**
   Der zentrale Portal-Worker `v1-vorstand-api` exportiert einen nativen `scheduled()`-Handler für den täglichen automatischen Healthcheck. *(Hinweis: Der frühere doppelte und unauthentifizierte Supabase-`pg_cron`-Job #1 `ai-model-healthcheck` wurde nach Einführung der verpflichtenden JWT-Auth per Migration `144` entfernt.)*
2. **Workers-AI-Fallback im Archiv-RAG & Whisper (`getWorkersAiModels`):**
   Fällt der externe Groq-Proxy aus oder wird Vision/Whisper genutzt, bezieht der Worker die Modelle dynamisch aus `ai_workers_models` (Standard: `@cf/google/gemma-4-26b-a4b-it` → `@cf/qwen/qwen3.8-27b` für Archiv-RAG, `@cf/meta/llama-3.2-11b-vision-instruct` für Vision, `@cf/openai/whisper-large-v3-turbo` → `@cf/openai/whisper` für Transkription).
3. **Alarmierung bei Ausfall:**
   Sollte das Standardmodell ausfallen oder kein gesundes Modell mehr verfügbar sein, wird automatisch ein Eintrag in `public.mail_logs` mit Status `system_alert` angelegt und der Administrator benachrichtigt.

### 3.5 Cockpit-UI & Platzierung (`ai-health.js` & `#modal-ai-health`)
Im Vorstand-Cockpit ist der Healthcheck optimal im Blickfeld platziert:
- **Sidebar-Footer (Systemweit):** Klickbarer Status-Indikator (`[ ⚡ KI-Status: Online (7) ]`) direkt über dem Benutzerprofil für sofortigen Zugriff aus jedem Modul.
- **Modul-Header:** Eleganter Status-Chip (`[ 🟢 KI betriebsbereit ]`) im Header von News KI und Resultate OCR.
- **Diagnose-Modal:** Detaillierte Übersicht aller Google Gemini Modelle sowie aller Cloudflare Workers AI Modelle (`workers_ai_models` inkl. Einsatzbereich, Status und Latenz) mit 1-Klick On-Demand Test (UI-Toolkit-konform über `UIButtonKit.withLoading` und `UIFormatKit.formatDateTime`) sowie Umschalter für `ai_text_provider`.

### 3.6 Autonome Modellwahl & «Zero Cognitive Load» (UX/UI)
- **Keine technischen Modellnamen für Endnutzer:** Vereinsfunktionäre und Redaktoren müssen keine komplexen API-Namen (`gemini-3.5-flash`, `gemini-3.1-flash-lite`) kennen oder vergleichen. Die Modellauswahl erfolgt standardmässig vollautonom (`value="auto"`), basierend auf dem aktuellen Healthcheck.
- **Admin-Override (Experten-Modus):** Autorisierte Administratoren können über ein dezentes Slider-Icon (`.role-protected` mit Rolle `admin`) ein Collapse-Menü öffnen, um bei Bedarf gezielt ein einzelnes Testmodell manuell zu erzwingen.

### 3.7 Live-Ausweich-Feedback (`#news-ai-status-box`)
- **Automatisches Failover ohne Unterbrechung:** Meldet ein Modell während der Text- oder Resultate-Erkennung temporäre Überlastung (`503 UNAVAILABLE / High Demand`), Quota-Limits (`429`) oder Timeouts, schaltet das Frontend selbstheilend auf das nächste gesunde Modell in der `recommended_chain` um.
- **Animierte Info-Box:** Anstelle einer kryptischen Fehlermeldung sieht der Benutzer im Lade-Overlay eine beruhigende Statusanzeige (*«Hohe Google-Auslastung: Weiche automatisch auf Ersatzmodell aus...»*). Der Benutzer muss keine Aktion ausführen.

### 3.8 Vision- & Multimodal-Filterung für Standblätter & OCR
- **Ausschluss von Audio- & Robotikmodellen:** Reine TTS- (Text-to-Speech), Audio-, Transkriptions- (`-transcribe`) und Robotik-Modelle (`gemini-robotics-er-2-preview`) werden in `initDynamicModels` und `ai-health.js` strikt herausgefiltert. Sie unterstützen keine Bildanalyse und dürfen nicht für OCR gewählt werden.
- **Standblatt- & Resultate-Payload (`action=ocr`):** Das Bild wird im JSON-Payload als `image` (Base64) übergeben. Der Worker liefert die erkannten Positionen im Array `ergebnisse` zurück und matcht sie auf die Schützenliste.

