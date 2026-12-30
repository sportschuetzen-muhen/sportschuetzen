# Fachdokumentation: Resultate & Wettkämpfe (SGM, SMM, Grenzland)

> **Status:** PRODUKTIV & ARCHITEKTUR-SPEZIFIKATION  
> **Stand:** 13. Oktober 2026  
> **Zielarchitektur:** Supabase PostgreSQL (`contest_results`, `contest_teams`, `contest_setups`), SheetJS Excel-Parser, Cache-Busting, Cloudflare Pages  

---

## 1. Das «Warum» – Architektur-Hintergrund & Entkopplung

### 1.1 Warum waren Resultate historisch in Google Sheets getrennt?
In der historischen Google-Infrastruktur gab es ein separates Spreadsheet namens `Mannschaft_Homepage` (`1VuOv6b8r5m1g_9ZidPR3OPZ7YIwLUm6dYLC9nKmC2mE`). Dieses enthielt drei «Live-Tabellenblätter»:
- `aktuell_Gruppe` (Gruppenmeisterschaft SGM, 3 Runden à 2 Passen)
- `aktuell_Mannschaft` (Mannschaftsmeisterschaft SMM, 7 Runden à 1 Passe / 200 Pkt)
- `aktuell_Grenzland` (Grenzlandcup, 3 Runden à 1 Passe / 100 Pkt)

Ende Jahr musste der Administrator manuell oder über ein Google Apps Script (GAS) Kopien dieser Blätter unter dem Namen `2024_Gruppe`, `2025_Gruppe` etc. anlegen, damit sie auf der Website als Archiv aufrufbar waren.

**Schwachstellen dieser alten Architektur:**
1. **Keine Datenintegrität:** Keine Validierung gegen die SSV-Mitgliederdatenbank (`members`). Tippfehler führten zu falschen Zuweisungen.
2. **Fragile Automatisierung:** Ein GAS-Hintergrundskript (`import_gruppe.gs`) scannte Gmail-Postfächer nach Excel-Anhängen, lud sie in Google Drive hoch, konvertierte sie in Google Sheets und schrieb Zeilen per Zell-Range-Schleife. Trat dabei ein Timeout oder Berechtigungsfehler auf, blieb der Import stillschweigend stehen.
3. **Hohe Latenz & Redundanz:** Schützen, die in der Mannschaft schossen, mussten in der Jahresmeisterschaft und im Mannschafts-Sheet doppelt gepflegt werden.

### 1.2 Warum Supabase PostgreSQL als Single Source of Truth?
Mit der Migration auf Supabase wurden die losen Google-Sheets in ein relationales Datenmodell überführt:
- **`public.contest_results`**: Hält alle Schiessresultate atomar über die eindeutige Primärschlüssel-Kombination `(contest_type, year, person_number)`.
- **Echte Verknüpfung:** Jeder Datensatz ist direkt an die `person_number` des Mitglieds gekoppelt.
- **Transaktionssicherheit:** Speichern via Supabase REST API erfolgt atomar in unter 30 Millisekunden.
- **Schnittstelle zur Jahresmeisterschaft (`sync_jm_to_contest_mannschaft`):** Die 7 Runden der Mannschaftsmeisterschaft, die der Schützenmeister im Modul Jahresmeisterschaft erfasst hat, können per Knopfdruck atomar synchronisiert werden – keine redundante Doppelerfassung mehr.

---

## 2. SGM Gruppenmeisterschaft: Client-seitiger Excel-Konverter

### 2.1 Analyse der Beispieldatei (`20260204_d_f_standblatt_sgm_gewehr_50m_ssv_elite_gruppe 2.xlsx`)
Die Analyse des offiziellen SSV-Standblatts für die Gruppenmeisterschaft 50m zeigt eine feste, standardisierte Struktur:
- **Gruppen-Nummer:** Steht auf dem Blatt `Start` in Zelle `E21` (z. B. `2` für «Muhen 2»).
- **Kombinierte Übersicht aller 3 Runden auf Blatt `Start`:**
  - Zeilen 13–15: **Liegend** (3 Schützen)
  - Zeilen 16–17: **Kniend** (2 Schützen)
  - **Runde 1:** Name in Spalte `C`, Lizenz in Spalte `D`, Passe 1 in `E`, Passe 2 in `F`.
  - **Runde 2:** Name in Spalte `H`, Lizenz in Spalte `I`, Passe 1 in `K`, Passe 2 in `L`.
  - **Runde 3:** Name in Spalte `N`, Lizenz in Spalte `O`, Passe 1 in `Q`, Passe 2 in `R`.
- **Ersatzschützen-Erkennung:** Wechselschützen (wie `Keller Christiane`, die in Runde 2 und 3 für `Burkhalter Lukas` antritt) werden direkt in den jeweiligen Rundenspalten geführt und automatisch erkannt.

### 2.2 Geplanter Konverter-Ablauf (analog zur Jahresmeisterschaft)
Der Konverter wird vollständig im Browser via **SheetJS** (`XLSX`) realisiert (kein Backend-Upload nötig):
1. **Datei wählen / Drag & Drop:** Nutzer zieht die Excel-Datei in den Import-Bereich.
2. **Autonomes Parsing:**
   - Liest Gruppe aus `E21` aus (`Muhen 2`).
   - Extrahiert für alle 3 Runden Schützenname, Lizenznummer, Stellung (`liegend`/`kniend`), Passe 1 und Passe 2.
   - Gleicht die Schützen mit `public.members` ab (über Name oder SSV-Lizenznummer aus `member_licenses`), um die eindeutige `person_number` zu ermitteln.
3. **Vorschau-Modal mit Checkboxen:**
   - Visualisiert die erkannten Schützen und Rundenwerte vor der Übernahme.
   - Nutzer kann einzelne Schützen selektieren oder bei Bedarf Werte anpassen.
4. **Übernahme & Speichern:**
   - Aktualisiert `resultateState.rows` im Cockpit.
   - Aktiviert den Speichern-Button für atomaren Supabase-Upsert in `public.contest_results`.

### 2.3 Grenzland-Cup: Client-seitiger PDF-Ranglisten-Parser (IKSV)
Zur schnellen und fehlerfreien Erfassung der offiziellen IKSV-Ranglisten (Internationale Kleinkaliber-Schützenvereinigung Bodensee-Rhein) liest das System die PDF-Ranglisten direkt im Browser via **PDF.js** (`pdfjsLib`) aus (kein Server-Upload, keine API-Kosten):
1. **Datei wählen / Drag & Drop:** Nutzer wählt die mehrseitige PDF-Rangliste über das Aktionen-Menü oder zieht sie in das OCR-Modal.
2. **Autonome Seitenanalyse & Textextraktion:**
   - Extrahiert Textzeilen koordinatengenau (`y`-Gruppierung und `x`-Sortierung über `extractLinesFromPdfTextContent`).
   - Erkennt automatisch Wettbewerb («Grenzland-Cup»), Saisonjahr (`2026`) und Rundennummer (`Runde 1`, `Runde 2` oder `Runde 3`).
   - Scannt alle Seiten gezielt nach `Sportschützen Muhen` und isoliert alle teilnehmenden Gruppen (`Gruppe 1`, `Gruppe 2`, `Gruppe 3` etc.).
3. **Schützen-Extraktion & Summenvalidierung:**
   - Liest je Gruppe die 4 Schützen und deren Punktzahl (0–100 Ringe) aus.
   - Prüft die Summenintegrität gegen das im PDF deklarierte Gruppentotal (z. B. `394 = 99+99+99+97 ✓`).
   - Führt einen automatischen Abgleich gegen die Mitgliederdatenbank `public.members` via `matchShooterWithMembers` durch (über SSV-Personennummer, Lizenz oder Vor-/Nachname).
4. **Vorschau-Modal (`renderGrenzlandImportModal`):**
   - Zeigt die erkannten Gruppen auf übersichtlichen Karten mit Ziel-Rundenauswahl, Einzelpunkten, Team-Zuweisung und Status (`Update` / `Neu`).
   - Ermöglicht Korrekturen oder selektives Abwählen per Checkbox vor der Übernahme.
5. **Übernahme & Speichern:**
   - Überträgt die Rundenpunkte (`r1_p1` etc.) und Teams atomar in `resultateState.rows`.
   - Setzt `isDirty = true` und aktiviert den Save-Button für den finalen Supabase-Upsert in `public.contest_results`.
   - **Automatische Team-Manager-Synchronisation (`contest_setups`):** Beim Speichern werden alle Schützen und ihre Team-Zuweisungen atomar auch in `public.contest_setups` geschrieben. Dadurch ist der Team Manager nach dem PDF-Import sofort synchron und einsatzbereit.

### 2.4 Team-Setup-Synchronisation & Dialog bei leeren Teams (Grenzland, Gruppe, Mannschaft)
Da beim Grenzland-Cup die Teameinteilung häufig erst mit dem Erscheinen der ersten offiziellen IKSV-Rangliste feststeht (oder aus der Vorsaison übernommen wird), bietet die Aktion **«👥 Aus Team-Setup übernehmen»** bei noch leerem Team Manager (`public.contest_setups`) einen intelligenten modalen Auswahldialog (`openEmptySetupModal`):
1. **Aus Vorjahr übernehmen (Stand letzte Runde):** Liest konsequent die Schützen und Team-Zuteilungen der **letzten belegten Runde** der Vorsaison (`year - 1`, Runde 7 bei Mannschaft bzw. Runde 3 bei Gruppe/Grenzland) aus `contest_results` aus (Fallback auf `contest_setups`, falls keine Resultate vorliegen) und übernimmt sie einheitlich ohne Punkte für die neue Saison – damit entstehen keine Überbelegungen durch unterjährige Ersatzschützen. Dieselbe Funktion steht im **Team Manager** über den Button **«Aus Vorjahr»** bereit (`copyTeamsFromPreviousYear`, Übernahme erst nach Prüfung via «Speichern»).
2. **Teams leer lassen (Empfohlen bei Grenzland):** Belässt die Teams vorerst unbesetzt und bereinigt vorhandene Vorab- oder Testdaten in `contest_results` und `contest_setups`. Sobald die erste PDF-Rangliste eingelesen und gespeichert wird, werden die Teams und Schützen vollautomatisch gebildet und synchron in `contest_results` sowie `contest_setups` (Team Manager) abgelegt.
3. **Aus bestehenden Resultaten synchronisieren:** Falls bereits Resultate im aktuellen Jahr vorliegen, können diese mit einem Klick direkt in den Team Manager übertragen werden.

### 2.5 Team-Ersetzungs- & Pool-Logik («Keine Überfüllung der Teams»)
Beim Aufruf von **«👥 Aus Team-Setup übernehmen»** (`syncSetupToResultate`) gilt für alle Wettbewerbe (Grenzland, SGM Gruppe, SMM Mannschaft) das Single-Source-of-Truth-Prinzip des Team Managers:
- **Verbindliche Team-Zuweisung:** Alle im Team Manager hinterlegten Schützen werden ihren Teams und Stellungen (`liegend`/`kniend`) zugewiesen. Bisherige Punkte bleiben erhalten, neue Schützen starten mit `null`.
- **Schutz geschossener Punkte:** Schützen, die bisher in einem Team standen, aber im neuen Setup nicht mehr im Team sind, werden automatisch in den **Pool** (`team = ""`) verschoben. Ihre erzielten Resultate bleiben vollständig erhalten und das Team bleibt exakt auf der Soll-Stärke (z. B. 4/4 oder 5/5).
- **Bereinigung ohne Punkte:** Schützen ohne geschossene Punkte, die nicht im Team-Setup enthalten sind, werden aus `contest_results` entfernt. Dadurch werden Teams niemals überfüllt.

### 2.6 Schnittstelle Jahresmeisterschaft (`sync_jm_to_contest_mannschaft`) mit Team-Manager-Abgleich
Beim Auslösen von **«🔄 Aus Jahresmeisterschaft synchronisieren»** gleicht die Stored Procedure `public.sync_jm_to_contest_mannschaft(p_year)` die Daten verbindlich mit `public.contest_setups` (Team Manager) ab:
- **Verbindliche Team-Zuweisung:** Alle im Team Manager für die Saison hinterlegten Schützen werden ihren Teams (`Muhen 1`, `Muhen 2`, `Muhen 3`) zugeordnet und in `contest_results` sichergestellt.
- **Automatischer Überfüllungsschutz:** Schützen in `contest_results`, die im aktuellen Team Manager nicht mehr in einem Team eingeteilt sind («solche die nicht mehr drin sind»), werden automatisch in den **Pool** (`team = ""`) verschoben, sofern sie geschossene Punkte besitzen. Haben sie keine Punkte, werden sie bereinigt.
- **Punkte-Übertrag:** Anschliessend werden die 7 SMM-Runden aus `jm_shooters.details->'mannschaft'` atomar übertragen. Dadurch bleibt jedes Team exakt bei den Soll-Stärken (max. 8 Schützen) und Altbestände können Teams niemals überfüllen.


---

## 3. Saison-Lifecycle (`preparation` / `active` / `archived`), Archivschutz & Einheitlicher SMM-Import

### 3.1 Expliziter Saisonstatus (`public.contest_seasons`) & kein automatischer Jahreswechsel
Anstelle von Datums-Heuristiken (`new Date().getFullYear()`) führt `public.contest_seasons` für jeden Wettbewerb (`mannschaft`, `gruppe`, `grenzland`) und jedes Jahr den expliziten Status:
- **`preparation` (Vorbereitung):** Teams und Schützen können ohne Punkte vorbereitet werden (`init_contest_season`). Punkte-Eingaben, SMM-Imports und `sync_jm_to_contest_mannschaft` sind auf DB-Ebene hart gesperrt (`PREPARATION_NO_SCORES_ALLOWED`).
- **`active` (Aktiv):** Genau **eine** Saison pro Wettbewerb darf `active` sein (partieller Unique-Index `uq_contest_seasons_single_active`). Website (`resultate.js`) und PWA (`app_mannschaft.html`, `app_gruppe.html`) lesen die aktive Saison sowie verfügbare Archive (`archived_years`, `jm_archived_years`, `endschiessen_published_years`) exklusiv über `public.get_active_season_info()` und bieten jeweils eine direkte Jahres-/Archivauswahl; am 1. Januar findet kein automatischer Sprung statt. *(Das JM-Legacy-Archiv `2023` wurde in Phase 3 protokolliert entfernt.)*
- **`archived` (Archiv):** Schreibgeschützt durch `BEFORE INSERT/UPDATE/DELETE`-Trigger auf `contest_results`, `contest_setups` und `contest_teams` (auch bei `service_role` / fehlendem Benutzerkontext **Fail-Closed**). Fehlende Einträge in `contest_seasons` werden ebenfalls strikt abgelehnt (`SEASON_METADATA_MISSING`).

### 3.2 Getrennter, kontrollierter Jahreswechsel (3 RPCs)
1. **«Neue Saison vorbereiten…» (`init_contest_season`):** Legt das Zieljahr im Status `preparation` standardmässig **leer** an (`p_copy_teams = false`). Optional können Teams und Schützen aus der **letzten belegten Runde** des Quelljahres (`p_copy_teams = true`, R7 bei Mannschaft bzw. R3 bei Gruppe/Grenzland; Fallback `contest_setups`) als punktloses Startgerüst übernommen werden. Die Quellsaison bleibt unverändert.
2. **«Saison archivieren (schreibschützen)…» (`archive_contest_season`):** Setzt die abgeschlossene Saison atomar auf `archived`. Vor der Bestätigung prüft `SeasonGuardUI.checkAccountingBeforeSeasonClose` nicht-blockierend über `public.check_accounting_year_closed(p_year)`, ob die Buchhaltung des Jahres abgeschlossen ist (Abschlussbuchung `9200 ↔ 2810` und offener Saldo auf Konto `1301`), und empfiehlt bei offener Buchhaltung eine kurze Rücksprache mit dem Kassier.
3. **«Vorbereitete Saison aktivieren…» (`activate_contest_season`):** Schaltet die `preparation`-Saison atomar auf `active` – jedoch erst, wenn die bisherige Saison bewusst archiviert wurde (`ACTIVE_SEASON_STILL_EXISTS`).

Für begründete Korrekturen an bereits archivierten Jahren existiert ein strikt auf `(module, contest_type, year)` und den jeweiligen Admin (`auth.uid()`) begrenztes **Korrekturfenster** (`open_season_correction_window` / `close_season_correction_window`, Dauer 5–120 Min., Begründung ≥ 10 Zeichen). Alle Änderungen im Fenster werden automatisch in `public.season_audit_logs` protokolliert. Das Modul **Endschiessen** nutzt seit Phase 3 denselben Mechanismus (`archive_endschiessen_season`, `init_endschiessen_season`, Fail-Closed-Archivschutz-Trigger auf allen 4 `endschiessen_*`-Tabellen sowie Modul `'endschiessen'` in `season_unlock_windows`); der Live-Beamer (`live-endschiessen.html`) und das Portal-Startjahr wählen ohne expliziten Jahresparameter automatisch die neueste nicht-archivierte Saison.

Die **«Aktionen»**-Dropdowns in Resultate und Endschiessen blenden kontextsensitiv nur tatsächlich ausführbare Schritte ein (kein *«Neue Saison vorbereiten»*, solange bereits eine Vorbereitungssaison existiert; kein *«Archivieren»* für Vorbereitungs- oder Archivjahre; *«Aktivieren»* ausgegraut mit Hinweis, solange das Vorjahr noch aktiv ist) und ergänzen erklärende Hover-Tooltips in Du-Form. Der kontrollierte Phase-3-Jahreswechsel `2026 → 2027` wurde am 26.12.2026 für alle drei Wettbewerbe (`mannschaft`, `gruppe`, `grenzland`) sowie Endschiessen inkl. MD5-Archivverifikation erfolgreich abgeschlossen.

### 3.3 Einheitlicher SMM-Import (`vorstand/js/smm-import-shared.js`) & Optimistic Locking
- Beide Module (**Resultate → Mannschaft** und **Jahresmeisterschaft KK**) nutzen exakt dieselbe `SMMImportEngine` (PDF via `pdf.js`, Excel/CSV via `SheetJS`, einheitliches Vorschau-Modal mit Konflikt-Badges) und speichern atomar über **`public.save_smm_results_atomic`**.
- **Optimistic Locking (`xid8` & `private`-Claims) & atomare Schreibpfade:** Seit Migration `20261226_phase1b_hardened_version_guards_and_contest_rpc.sql` laufen sämtliche Resultate-Speicherungen über atomare RPCs: `save_smm_results_atomic` (SMM, explizite UND-RBAC `resultate.manage` **UND** `jahresmeisterschaft.manage`) und `save_contest_results_atomic` (Gruppe & Grenzland inkl. Endzustand-Team-Limit-Prüfung und optionalem Grenzland-Setup-Sync in der kanonischen Lock-Reihenfolge `contest_seasons → contest_teams → contest_setups → contest_results`). Alle früheren `app.*`-Custom-GUC-Guards wurden vollständig durch native `xid8`-Spalten (`last_results_bump_xid`, `last_setup_bump_xid`) und `private.internal_version_bump_claims` ersetzt; Status- und Archivierungswechsel auf `contest_seasons` erhöhen direkt im `BEFORE UPDATE`-Guard beide Versionszähler kontrolliert um `+1`, und direkte Schreibrechte auf `contest_seasons`, `season_audit_logs` sowie `season_unlock_windows` wurden für Anwendungsrollen entzogen.
- **Datenhoheit:** Team-Manager-Zuteilungen (`contest_setups`, `contest_teams`) und `r1_team..r7_team` werden ausschliesslich über Team Manager / Resultate gepflegt; SMM-Writes aus der Jahresmeisterschaft ändern nur Punkte bestehender Mannschafts-Schützen.
- **Website-Tab Endschiessen:** Die Homepage fragt `get_endschiessen_public_results(p_year)` strikt pro Jahr ab – in einer noch nicht abgeschlossenen Saison (z. B. `2027`) erscheint kein Fallback auf Vorjahresresultate.

### 3.4 Benutzer-Anleitung zum Saisonwechsel (Resultate & Team Manager)
1. **Saison vorbereiten (November/Dezember):** Öffne *Resultate* → wähle Wettbewerb → **«Aktionen → Neue Saison vorbereiten…»** → Zieljahr (`2027`) angeben und Teams/Schützen optional übernehmen. Die aktive Saison (`2026`) läuft ungestört weiter. *(Bei Grenzland-Cup empfohlen: leer lassen bis zur 1. PDF-Rangliste.)*
2. **Teams prüfen:** Im **Team Manager** über das Saison-Dropdown die `Vorbereitung`-Saison wählen und allfällige Team-Anpassungen atomar speichern.
3. **Alte Saison archivieren:** Sobald alle Resultate und Nachträge von `2026` final sind, im Modul *Resultate* (Saison `2026`) über **«Aktionen → Saison 2026 archivieren (schreibschützen)…»** die Saison einfrieren.
4. **Neue Saison aktivieren:** Wechsle im Dropdown auf `2027 (Vorbereitung)` und wähle **«Aktionen → Vorbereitete Saison 2027 aktivieren…»**. Ab diesem Moment zeigen Portal, Homepage und PWA die neue Saison `2027`; `2026` bleibt vollständig im Archiv-Dropdown abrufbar.

### 3.5 Team Manager – Responsive UI, Touch & Barrierefreiheit (Stand 30.12.2026)
- **Erhalt der Handy-Optimierung & Scope-Bereinigung (`modern-web-guidance` v2.0.1):** Die bestehenden mobilen Bedienelemente (FAB Speed Dial `#fab-container`, Tap-to-Assign Bottom Sheet `#tap-sheet` und 2-Spalten-Mobile-Split `.manager-split`) bleiben vollständig erhalten. Sämtliche CSS-Regeln inklusive des früheren globalen `:root`-Farbblocks wurden in `injectManagerStylesOnce()` (`manager-core.js`) strikt auf `#view-manager`, `#tap-overlay`, `#tap-sheet` und `#mailWizardModal` gekapselt (das übrige Portal behält damit sein Marineblau `#0f3a5d`); der mobile Pool-Header stapelt vertikal (`flex-direction: column`), FAB-Labels werden bei `.open` auch auf Touch sichtbar (Hover nur hinter `@media (hover: hover) and (pointer: fine)`), und Safe-Area-Insets sowie `padding-bottom` verhindern verdeckte Schützenkarten.
- **Barrierefreiheit, `UIConfirmKit` & Mail-Fix:** Alle 8 nativen `alert()`/`confirm()`-Aufrufe in den aktiven Manager-Dateien wurden durch `UIConfirmKit` ersetzt, anklickbare `<small>`/`<i>`-Elemente durch native `<button type="button">`, und `.draggable-player` öffnet das Bottom Sheet zusätzlich per `Enter`/`Space` (`SC 2.1.1`/`2.5.7`; `#tap-sheet` mit `role="dialog"`, Schliessen-Button und `Escape`). Das `#mailWizardModal` nutzt `modal-dialog-scrollable`, `aria-labelledby`, `flex-wrap`-Footer und `45dvh`; in `manager-mail.js` (`executeMailSend`) wurde zudem die fehlende Klartext-Variable `bodyText` aus `bodyContent` abgeleitet.

---

## 4. Bereinigung & UX-Optimierung: Entrümpelung des Cockpits

### 4.1 Warum wirkt das Resultate-Modul aktuell überfrachtet?
1. **Karten-Explosion (28 Karten bei Mannschaft):**
   - Bei 7 Runden à 4 Teams (Muhen 1, Muhen 2, Muhen 3, Pool) wurden historisch **28 grosse Karten** untereinander gerendert. Der Nutzer verlor die Übersicht und musste endlos scrollen.
2. **Button-Dschungel in der Kopfzeile:**
   - Ein redundanter «🔄 Laden»-Button sowie verschiedene Spezialfunktionen standen unstrukturiert nebeneinander.
3. **Ständiges «Schütze hinzufügen» Formular:**
   - Ein grosses graues Formular am unteren Seitenrand mit 4 Dropdowns nahm dauerhaft Platz weg, obwohl neue Schützen selten unter dem Jahr hinzugefügt werden.

### 4.2 Der 4-Punkte-Bereinigungsplan
1. **Runden-Sub-Navigation (Tabs / Pills):**
   - Statt alle 7 Runden gleichzeitig anzuzeigen, führt eine schlanke Runden-Leiste (`Runde 1` bis `Runde 7` sowie `Kompakt-Matrix`) durch den Wettbewerb.
   - Auf einen Blick sieht der Schützenmeister genau die 3–4 Teams der aktuellen Runde.
2. **Bündelung im «⚡ Aktionen»-Dropdown & Bereinigung:**
   - Der redundante «🔄 Laden»-Button wurde entfernt, da Daten automatisch bei Navigation und Modulstart geladen werden.
   - Alle Sonderfunktionen wandern in ein aufgeräumtes Dropdown-Menü:
     - 📥 *SGM Excel-Standblatt importieren* (bei Gruppe)
     - 🔄 *Aus Jahresmeisterschaft synchronisieren* (bei Mannschaft)
     - 📄 *Grenzland Rangliste importieren (PDF)* (bei Grenzland)
     - 👥 *Aus Team-Setup laden*
     - 📸 *KI-Standblattfoto / Rangliste einlesen (OCR / PDF)*
     - 🗄️ *Saison archivieren / Neues Jahr starten...* (mit manuellem Zieljahr-Modal)
3. **Standardisierter Speichern-Button (`SaveButtonKit`):**
   - Konsistent wie in Jahresmeisterschaft und Termine: Dezent grau wenn gespeichert, auffällig orange-gelb mit Änderungszähler (`💾 Speichern (3)`), sobald Änderungen vorliegen.
4. **Schützen-Verwaltung als kompaktes Modal:**
   - Ein eleganter Button `+ Schütze` öffnet bei Bedarf ein kleines Modal, statt permanent die Seite zu überfrachten.

### 4.3 SGM Gruppenmeisterschaft Layout & Stellungs-Sortierung
- **Grosszügiges 2-Spalten-Layout:** Da in der SGM 6 Spalten (Name, Stellung, Team, P1, P2, Total) erfasst werden, nutzen die Gruppen-Karten `col-12 col-lg-6` und `overflow-x: auto`. Dies verhindert das Abschneiden von Passe 2 (P2) und Namenskürzungen.
- **Kopfzeile & Team-Rundentotal:** Jede Karte besitzt eine dezente Tabellenkopfzeile (`Schütze | Stellung | Team | P1 | P2 | Total`) sowie eine dynamische Live-Anzeige der Rundensumme im Header (z. B. `968 Pkt`).
- **Verbindliche Sortierung nach Stellung:** Sowohl im Vorstandscockpit (`resultate-ui.js`, `renderRoundSection`, `renderMatrixView`) als auch in den Runden-Details der Vereins-Homepage (`resultate.js`, `toggleGroupDetail`) werden Schützen strikt nach Stellung sortiert: zuerst alle liegenden Schützen (1–3), danach die knienden Schützen (4–5), jeweils alphabetisch nach Name.

### 4.4 Kompakt-Matrix Excel-Export (Grenzland, Gruppe, Mannschaft)
- Ein nativer Excel-Export (`exportResultateMatrixToExcel`) via SheetJS (`XLSX`) steht direkt in der Navigationsleiste sowie in der Matrix-Ansicht bereit.
- Exportiert alle Runden, Schützen, Stellungen, Lizenzen, Runden-Punkte/Passen, Gesamttotale und Durchschnitte sowie eine automatisierte Summen- und Schnittzeile in eine sauber formatierte `.xlsx`-Arbeitsmappe (`Sportschuetzen_Muhen_<contest>_Matrix_<jahr>_<datum>.xlsx`).

### 4.5 Konsolidierter 6-Reiter Excel-Export mit dynamischen Formeln (ExcelJS & Supabase Edge Function)
- **Architektur:** Supabase Edge Function `export-results-excel` generiert ein konsolidiertes 6-Reiter `.xlsx`-Arbeitsbuch direkt aus `public.contest_results` und `public.members`.
- **Reiter-Aufbau (3 Auswertungen zuerst, danach 3 Rohdaten-Blätter):**
  1. `Auswertung_Mannschaft`: SMM Runden 1–7 mit dynamischen Formeln (`SUMIFS`, `SUM`, `AVERAGE`), absteigend sortiert nach `Schnitt (Ø)` (Spalte L).
  2. `Auswertung_Gruppe`: SGM Runden 1–3 mit dynamischen Formeln, absteigend sortiert nach `Schnitt (Ø)` (Spalte H).
  3. `Auswertung_Grenzland`: Grenzland-Cup Runden 1–3 mit dynamischen Formeln, absteigend sortiert nach `Schnitt (Ø)` (Spalte H).
  4. `Rohdaten_Mannschaft`: Flache normalisierte Datenbasis (`Schütze`, `Lizenz`, `Stellung`, `Runde`, `Mannschaft`, `Punkte`).
  5. `Rohdaten_Gruppe`: Flache normalisierte Datenbasis inkl. `Passe 1` und `Passe 2`.
  6. `Rohdaten_Grenzland`: Flache normalisierte Datenbasis für Grenzland.
- **Design & Formeln:** Dunkelblauer Header (`#1F4E79`) auf allen Rohdaten, Akzent-Header (`#D9E1F2`) auf Auswertungen, Ganzzahlen `#,##0`, Schnitte `0.0`, Doppelrahmen (`double border`) an Summen- und Schnittzeilen sowie aktivierte Gitterlinien auf allen 6 Blättern.
- **Frontend-Integration:** Über den Button `📊 Excel (3-in-1 Mappe)` im Resultate-Cockpit wird die Gesamtauswertung mit einem Klick generiert und heruntergeladen.

### 4.6 Resultate-Mail-Inbox (Migration B — Option A: Strikte Prüf-Inbox)
- **Automatischer Read-Only-Ingest (`process-result-mails`, stündlich `:15 * * * *` via `pg_cron` + Button «Mails jetzt prüfen»):** Liest `info@sportschuetzen-muhen.ch` ausschliesslich schreibgeschützt (`EXAMINE` + `BODY.PEEK[]` über den gemeinsamen Client `_shared/imap-client.ts`), validiert Anhänge (`.xlsx`/`.xlsm`/`.csv`/`.pdf`, **kein `.xls`**, max. 10 MiB, Magic Bytes, ZIP64/Overlapping/XXE-Schutz) und legt gültige Originale im privaten Bucket `result-mail-inbox` ab. Ungültige oder doppelte Anhänge (`SHA-256`-Deduplizierung via Advisory-Lock + partiellem Unique-Index) werden **niemals** hochgeladen (`storage_path IS NULL`).
- **Sichere manuelle Freigabe (`vorstand/js/result-mail-inbox.js` → `public.approve_result_mail_inbox`):** Keine automatische Verbuchung in Resultate-/JM-Tabellen; `service_role` besitzt keinerlei direkte Schreibrechte auf `result_mail_*` (`B-01`). Die Freigabe erzwingt bestätigten Storage-Upload (`B-03`), Pflicht-Versionsparameter (`B-05`), SMM-UND-RBAC (`resultate.manage` **UND** `jahresmeisterschaft.manage` bzw. `admin`), eindeutiges `idempotency_token` (HTTP-Abbruch-Replay ohne Zweitbuchung) und delegiert transaktional an die atomaren RPCs aus Migration A (`save_smm_results_atomic`, `save_contest_results_atomic`, `save_jm_competition_results_atomic`).
- **Benachrichtigungs-E-Mail (`rm_inbox_notification`):** Die gebündelte Info-Mail bettet pro gültiger Datei eine Outlook-kompatible Resultate-Vorschautabelle (datensparsam **ohne** Lizenznummern oder interne IDs, **mit** Team-/Gruppentotalen, Abgleichsstatus und verständlichen Warnhinweisen; max. 50 Zeilen in der Tabelle, Totale über alle Einträge) ein. Am Ende der Nachricht wird die eingegangene Original-Mail im gewohnten Antworten-/Weiterleiten-Stil als strikt HTML-escapeter Klartext-Zitatblock (`{original_mail_html}`, max. 4'000 Zeichen, ohne Fremd-HTML und weiterhin ohne eingehende Anhänge) angefügt.

### 4.7 Offizielle Swiss-Shooting-Ranglisten (SMM-G50 & SGM-G50)
- **Direkter SSR-Abruf auf CT 117 (`sync-ssv-rankings` + `pg_cron` `35 7,13,19 * * *`):** Ruft ausschliesslich die `robots.txt`-konformen SSR-Resultateseiten von `swissshooting.ch` ab (`SMM-G50`: `competitionKey=ecb14420-6bfd-49f4-90cb-833fbea57cc1`, `SGM-G50`: `competitionKey=ca56b8c1-a9af-4720-927a-7ebf40aeb11d`, kein `/umbraco/`-Zugriff, kein Headless Browser nötig) und dedupliziert über `source_url`, `ETag`/`If-None-Match` und `SHA-256` des PDF-Inhalts. Seit 28.12.2026 werden PDF-Links nicht mehr von der allgemeinen Kalenderseite extrahiert (diese dient nur noch zur `competitionKey`-Ermittlung), sodass Reglemente, Merkblätter und Meisterlisten nicht mehr als Ranglisten importiert werden. Ein zweistufiger Fail-Closed-Stichtagsfilter beschränkt den Abruf auf Dokumente mit Stand ab `01.01.2027` (bzw. dynamisch ab Saisonbeginn `max(2027, targetYear)-01-01`; `parseSwissDateToIso` akzeptiert nur kalendarisch gültige Daten im Bereich `2000–2100`), und der automatische Sync bezieht `status = 'rejected'` in die URL-/SHA-256-Deduplizierung ein, damit einmal abgelehnte PDFs nicht wiederholt neu hochgeladen werden.
- **Deterministisches Parsing & `contest_results`-Cross-Check (`_shared/ssv-ranking-parser.ts`):** Extrahiert ohne KI-Kosten alle Muhen-Teams aus SMM-G50 (inkl. Liga/Gruppe, Paarung, Gegner, Match- & Gesamtpunkte mit Apostroph `’` sowie 8er-Gruppentabelle) und SGM-G50 (Elite & U21, 4 verankerte Zahlenspalten `R1/R2/R3/Total`, `F`/`R`/`*`-Flags, strikter Stopp vor `Die besten Einzelresultate`). Jeder Import wird serverseitig gegen `public.contest_results` plausibilisiert (`matched` / `mismatch`), versioniert (`v1 → superseded`, `v2 → approved`) und mit append-only Audit in `official_ranking_audit_logs` protokolliert.
- **Prüf- & Freigabe-Prinzip (`vorstand/js/resultate/resultate-official-rankings.js`):** Neue PDFs (sowohl aus dem automatischen Abruf als auch aus dem manuellen Upload) landen im privaten Bucket `jm-ranglisten` (`swissshooting/<jahr>/...`) ausschliesslich als `draft` / `needs_review` – unabhängig vom Archivstatus in `contest_seasons`, sodass historische Saisons wie `2026` ebenso nachgepflegt werden können wie `2027`. Im Filter **«Offen zur Prüfung»** werden sämtliche offenen Dokumente eines Wettbewerbs jahresübergreifend (mit Saison-Badge und Runden-Sortierung) angezeigt; das Ablehnen (`reject_official_ranking_document`) funktioniert ohne Pflicht-Begründung. Erst die bewusste Freigabe (`approve_official_ranking_document` durch `resultate.manage` / `admin`) veröffentlicht den Eintrag in `public.v_public_official_rankings` samt permanentem `doc-share`-Kurzlink (`https://rangliste.sportschuetzen-muhen.ch/d/<code>`) und stabilem Link auf die offizielle Übersichtsseite. Offene SSV-Ranglisten und offene Resultate-Mails (`result_mail_inbox`) werden gemeinsam über `public.get_member_pendenzen_count()` als rote Pendenzen-Badges in Portal-Sidebar, Dashboard-Kachel, Pendenzen-Widget, Mobil-Badge und Schützen-Web-App gezählt.
- **Darstellung auf Website & Schützen-Web-App (Layout 1 + Runden-Historie + Rang-Kurve):** Sowohl die Vereins-Website (`sportschuetzen-website/frontend/resultate.html` + `resultate.js` + `style.css`) als auch die PWA-Ansichten (`app/app_mannschaft.html`, `app/app_gruppe.html`) lesen `public.v_public_official_rankings` für alle Runden des gewählten Jahres (kompakte Status-Karten mit aufklappbarer 8er-Tabelle und «Rundenverlauf»-Accordion auf der Website, vollbreite antippbare Team-Zeilen mit Rang-Trend und Detail-Panel in der PWA). Ab ≥ 2 Runden erscheint auf der Homepage direkt in jeder Team-Karte und in der Web-App platzsparend im aufgeklappten Team-Detail-Panel eine klickbare Inline-SVG-Rangverlaufskurve (SMM mit fester 1.–8.-Liga-Skala und Sieg/Niederlage-Farbpunkten, SGM mit dynamischer Skala). Eine einzeilige Runden-Tablist (`R1..Rn`, standardmässig letzte Runde) schaltet alle Teams samt Duell, 8er-Tabelle und Runden-PDF um; ein optionaler Container für `grenzland` ist bereits vorbereitet und bleibt unsichtbar, solange keine Einträge freigegeben sind. In der Schützen-Detailansicht beim Tippen auf eine Rundenzelle erscheint oben ein kompakter offizieller Runden-Banner samt PDF-Link; die mobile Mannschaftstabelle nutzt `border-collapse: separate` mit fixierter `Team`-Spalte, damit 4-stellige Punktzahlen auf Smartphones ohne Überlappung dargestellt werden.

