# Meeting-Recorder & Protokoll-Assistent

## 1. Übersicht & Zweck
Das Modul **Meeting-Recorder & Protokoll-Assistent** (`vorstand/js/meeting-recorder.js`) unterstützt den Vorstand der Sportschützen Muhen bei der effizienten Audioaufzeichnung und automatisierten Protokollierung von Vorstandsitzungen.

Es verbindet:
* **Browserseitige Audioaufzeichnung:** Kontinuierliche Mikrofon-Aufnahme mit automatischer Segmentierung alle 5 Minuten (Standard, Smart Pause) sowie Codec-Kaskade (`audio/webm;codecs=opus` mit Fallback auf `audio/mp4` / `audio/ogg`).
* **Google Gemini Audio (Free Tier) & Cloudflare Whisper (via `v1-vorstand-api`):** Asynchrone Spracherkennung der Audio-Segmente primär über Google Gemini Audio (`action=transcribe_gemini`, Schweizerdeutsch → Schweizer Hochdeutsch ohne «ß» mit automatischer Sprechertrennung `[MM:SS] Sprecher: Text`, über die bestehende `executeGeminiWithFallback`-Kette). Optionaler transparenter Fallback auf Cloudflare Whisper (`action=transcribe`, `@cf/openai/whisper-large-v3-turbo`, Fallback `@cf/openai/whisper`).
* **LLM-basierte Protokollgenerierung (Gemini Advanced):** Strukturierte Protokollerstellung nach dem offiziellen Musterprotokoll der Sportschützen Muhen (Schweizer Hochdeutsch ohne «ß»).

---

## 2. Sitzungs-Lebenszyklus & Schutz vor Vermischung

1. **Session-Metadaten (`mr_session_meta`):**
   * Speichert Startzeitpunkt (`startedAt`), Zeitpunkt der letzten Segmentübertragung (`lastRecordedAt`), Gesamtdauer in Sekunden (`totalElapsedSeconds`) und die Anzahl Segmente.
2. **Intelligente Alt-Sitzungsprüfung:**
   * Beim Klick auf «Aufnahme starten» prüft das System, ob noch Transkripte einer früheren Sitzung vorhanden sind.
   * Liegt die letzte Aufzeichnung mehr als 3 Stunden zurück oder stammt sie von einem früheren Kalendertag, öffnet sich ein Dialog via `UIConfirmKit.confirm`.
   * Der Benutzer kann wählen zwischen:
     * **Neue Sitzung starten:** Vorherige Transkripte und Logs werden verworfen; die Aufnahme beginnt sauber bei Segment 1 mit zurückgesetztem Timer.
     * **Sitzung fortsetzen:** Bestehende Segmente bleiben erhalten; neue Segmente werden angehängt und der Timer zählt die bisherige Gesamtdauer nahtlos weiter.
3. **Verlustschutz (`beforeunload`):**
   * Solange eine Aufnahme aktiv läuft (`mrIsRecordingActive === true`), fängt ein `beforeunload`-Listener versehentliches Schliessen des Fensters oder Neuladen (`F5`) ab.

---

## 3. Dynamische Teilnehmer- & Sprecher-Matrix (Speaker Attribution)

Da serverlose Spracherkennungsmodelle (Cloudflare Whisper) auf Mono-Tischmikrofonen keine native Sprecherdiarisierung bieten, erfolgt die Zuordnung von Voten, Beschlüssen und Aufgaben über eine **kontextuelle Prompt-Matrix**:

1. **Dynamischer Abgleich mit Mitgliederstamm (`public.members` & `public.v_board_members_public`):**
   * Die aktiven Vorstandsmitglieder werden beim Modulaufruf automatisch und direkt aus der Supabase-Datenbank geladen (Filter: `is_active = true`, nicht ausgetreten, offizielle Vorstandsfunktion).
   * Typische Fachressorts werden anhand der offiziellen Rolle (`role_title`) automatisch zugeordnet (z. B. Simon Hediger / Präsident, Daniel Hunziker / Vizepräsident & Kassier, Andrea Rossi / Juniorenleiter, Marco Fischer & Olivia Rossi / Schützenmeister, Beat Augsburger / Mitgliederverwalter, Nicole Zurbriggen / Vorstand).
   * Ein manueller Sync-Button (**«DB-Sync»**) in der UI erlaubt es dem Aktuar, bei personellen Mutationen die Vorstandsliste jederzeit per 1-Klick neu aus Supabase zu synchronisieren.
   * Externe Sitzungsteilnehmer oder Referenten können über den Button «+ Gast» (via `UIConfirmKit.prompt`) dynamisch erfasst werden.
2. **Anwesenheitssteuerung:**
   * Vor oder während der Sitzung können Teilnehmer per Checkbox als anwesend/abwesend markiert werden. Die Anwesenheitsauswahl bleibt im `localStorage` gesichert.
3. **Gemini Advanced Prompt-Injizierung:**
   * Der generierte Prompt enthält die Liste aller anwesenden Personen mit ihren Aufgabenbereichen sowie die Liste der Abwesenden.
   * Gemini wird instruiert, Voten anhand von Fachressorts und Schweizerdeutschen Anreden («Dani», «Andrea», «Simon», «Beat») zuzuordnen und in der abschliessenden Aufgabenliste jede Pflicht einer konkreten Person zuzuweisen.

---

## 4. Aufnahme-Robustheit, Crash-Recovery & Backup (Stufe 1)

* **Mikrofon-Auswahl & Codec-Kaskade:** Das gewünschte Eingabegerät lässt sich vor der Aufnahme auswählen (`mr_mic_device_id`). Die Codec-Auswahl erfolgt per Feature-Detection (`audio/webm;codecs=opus` → `audio/mp4;codecs=mp4a.40.2` → `audio/mp4` → `audio/ogg;codecs=opus`) mit Mono-Aufnahme (`channelCount: 1`), `echoCancellation: false` und `audioBitsPerSecond: 32000`.
* **Live-VU-Meter, Stille-Warnung & Smart Pause-Schnitt:** Ein `AudioContext` + `AnalyserNode` treibt die 7 Pegelbalken GPU-freundlich via `transform: scaleY(...)` an, warnt nach 30 Sekunden Stille vor einem stummgeschalteten/falschen Mikrofon und schneidet abgelaufene Segmente (Standard: 5 Minuten) möglichst in einer kurzen Sprechpause (≥ 400 ms Stille, max. 15 s Wartezeit).
* **Screen Wake Lock:** Während aktiver Aufnahme hält die Screen Wake Lock API den Bildschirm wach (inkl. automatischer Re-Aktivierung bei `visibilitychange`).
* **IndexedDB-Spooling & Crash-Recovery:** Laufende 5-Sekunden-Chunks (`start(5000)`) werden fortlaufend in IndexedDB (`spm_meeting_recorder_v1` / `live_chunks`) gesichert; fertige Segmente verbleiben in `pending_segments`, bis die Transkription erfolgreich war. Nach einem Absturz/Reload oder fehlgeschlagenem Retry können Segmente erneut gesendet (mit frischem JWT pro Versuch) oder lokal als Audiodatei heruntergeladen werden.
* **Audio-Datei-Upload & sortierte Segmente:** Bestehende Aufnahmen (max. 24 MB) lassen sich nachträglich als Segment hochladen. Transkript-Segmente werden strukturiert (`{ segmentNumber, timeStr, text }`) und aufsteigend sortiert gespeichert.
* **Worker-Schutz & Vereins-Vokabular:** `handleWhisperRoutes` (`WORKER/v1-vorstand.js`) akzeptiert optionales `initial_prompt` (max. 500 Zeichen, automatischer Retry ohne Prompt bei Inkompatibilität) und sperrt den speicherintensiven `@cf/openai/whisper`-Array-Fallback oberhalb von 4 MB Audio zum Schutz vor Worker-OOM.
* **Dynamischer Prompt & Read-Only-Guard:** Die Ressort-Hinweise, Vornamen-Anreden und die Aktuar-Signatur in `generatePromptText()` werden vollständig dynamisch aus den anwesenden Teilnehmern abgeleitet (kein Kopieren historischer Namen aus dem Musterprotokoll). Benutzer mit nur `meeting.view` erhalten eine schreibgeschützte Ansicht.

---

## 5. Google Gemini Audio (Free Tier), Live-Erreichbarkeitstest & Human-in-the-Loop Sprecher-Zuweisung (Stufe 2)

* **Transkriptions-Engine (umschaltbar):** Standardmässig läuft die Transkription über **Google Gemini Audio (Free Tier)** (`action=transcribe_gemini`, strikt Board-JWT + `meeting.manage` + Rate-Limit) mit direkter Übersetzung von Schweizerdeutsch in Schweizer Hochdeutsch (ohne «ß») und Sprechertrennung. Über die Konfiguration lässt sich jederzeit auf **Cloudflare Whisper** umschalten (z. B. für besonders vertrauliche Punkte, da Google im Free Tier Inhalte zur Produktverbesserung verwenden kann).
* **Live-Erreichbarkeits-Check (`action=health_audio`) & KI-Status-Chip:** Der Header zeigt `#mr-ai-status-chip` (synchronisiert mit `ai-health.js` und klickbar zur Öffnung von `#modal-ai-health`). Über **«Audio-Modell testen»** sendet der Worker einen minimalen 0.1s stillen WAV-Ping gegen die bestehende `recommended_chain` (`executeGeminiWithFallback`) und meldet aktives Modell, Latenz und Whisper-Fallback-Status.
* **Transparenter Whisper-Fallback:** Ist der automatische Fallback aktiviert, weicht der Worker bei Gemini-Limit (`429`), Überlastung (`503`), Ausfall oder Audiodateien > 12 MB transparent auf Cloudflare Whisper aus und kennzeichnet das Segment mit einer deutlichen Warnmeldung im Log und UI (kein stiller Fallback).
* **Human-in-the-Loop Sprecher-Zuweisung (bewusst ohne biometrische Stimmproben):** Im Tab **«Roh-Transkript»** erkennt `#mr-speaker-assign-box` alle vorkommenden Sprecher-Labels inkl. Anzahl Wortmeldungen und Beispielzitat. Der Aktuar weist anonyme oder vertauschte Labels (`Sprecher A`, `Sprecher B`, …) per 1-Klick auf Vorstandsmitglieder, Gäste oder einen eigenen Namen zu (inkl. 1-Schritt-**Rückgängig**).

---

## 6. UI/UX-Richtlinien & Toolkits

* **Dialoge (`UIConfirmKit`):** Alle Bestätigungen, Hinweise und Eingaben (Sitzungs-Reset, Fortsetzungsabfrage, Gast-Erfassung, Segment-Löschung, Dateigrössen- & Mikrofon-Warnungen) erfolgen asynchron über `UIConfirmKit.confirm`, `UIConfirmKit.alert` und `UIConfirmKit.prompt` ohne native `confirm()`/`alert()`-Fallbacks.
* **Ladezustände (`UIButtonKit`):** Die KI-Protokollgenerierung, der DB-Sync, der Audio-Datei-Upload und manuelle Segment-Retries sind mit `UIButtonKit.withLoading(...)` gegen Mehrfachklicks geschützt.
* **Tonalität & Barrierefreiheit:** Konsequente Du-Kultur in allen Eingabehinweisen, Tooltips und Dialogen sowie Berücksichtigung von `prefers-reduced-motion` beim Aufnahme-Indikator.
* **Responsive-, Touch-, Kontrast- & A11y-Standard (`#view-meeting-recorder`):** Sämtliche Modul-Styles werden einmalig und strikt gekapselt über `ensureMeetingRecorderStylesOnce()` injiziert (benannter `@container mr-workspace` mit einzeilig wischbaren Tabs unter `840px` und Safari-17.4+-sicherem `tablist.scrollTo`, `tabular-nums` im Timer, kontraststarker Dark-Console `>= 4.5:1`, `:focus-visible`, `28×28 px` WCAG 2.2 AA `SC 2.5.8` auf kompakten Buttons sowie `44×44 px` Touch und `max(16px, 1rem)` unter `@media (pointer: coarse)` ohne Inline-`font-size < 16px` auf Eingabefeldern). Der Status-Chip (`#mr-ai-status-chip`) nutzt ein natives `<button>`-Element mit ID-gekoppeltem Styling (kompatibel mit `ai-health.js`-Updates), `#mr-status` und der Fallback-Toast arbeiten als `role="status" aria-live="polite"`-Regionen, `#mr-log-console` ist per Tastatur erreichbar (`tabindex="0" role="region"`) und sämtliche Textareas/Aktionsbuttons tragen eindeutige zugängliche Namen (`SC 2.5.3`/`SC 4.1.2`).

