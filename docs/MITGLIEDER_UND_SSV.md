# Fachdokumentation: Mitgliederverwaltung & SSV-Verbandsimport

> **Status:** PRODUKTIV (Supabase Single Source of Truth)  
> **Stand:** Oktober 2026  
> **Komponenten:** `public.members`, `member_licenses`, `member_functions`, `member_training`, `member_history`  
> **Frontend:** [`vorstand/js/mitglieder/`](file:///c:/Users/danhu/.gemini/antigravity/scratch/migration%20supabase/vorstand/js/mitglieder/) (`mitglieder-core.js`, `mitglieder-list.js`, `mitglieder-details.js`, `mitglieder-manager.js`, `mitglieder-import-engine.js`, `mitglieder-import-ui.js`, `mitglieder-export.js`)

---

## 1. Übersicht & Systemgrenzen

Die Mitgliederverwaltung ist das zentrale personelle Stammdaten-Rückgrat des gesamten Vereinsportals. Alle Module (Rechnungen, Jahresbeitrag, KK-Jahresmeisterschaft, Vermietung, Generalversammlung, Resultate) beziehen Personendaten und Adress-Snapshots aus dieser Domäne.

* **Führendes System:** Supabase PostgreSQL (`public.members`).
* **Verbandsdaten:** Offizieller Export des Schweizer Schiesssportverbands (SSV) als `.xlsx`.
* **Entkopplung:** Google Sheets und GAS-Dual-Writes sind vollständig stillgelegt.
* **Abschaltung historischer Outbound-Sync:** Das frühere Relikt `mitglieder-sync-ui.js` (Replikation von `Members100` in Einzeltabellen) wurde vollständig entfernt, da alle Fachmodule heute nativ und in Echtzeit auf Supabase zugreifen; App-Login-Syncs erfolgen direkt im Logins-Modul.

---

## 2. Kern-Architektur & Das «Warum» hinter den Designentscheidungen

### 2.1 Warum browser-native SSV-Diff-Engine & atomare PostgreSQL Batch-RPC (`apply_ssv_import_batch`)?
* **Problem:** Der Verband (SSV) bietet keine direkte REST-Webservice-Schnittstelle; Mutationen müssen periodisch als Excel-Arbeitsmappe exportiert werden. Frühere Google Apps Scripts liefen dabei in 60-Sekunden-Timeouts und führten langsame Einzeloperationen durch.
* **Lösung & Warum:** Die Import-Engine ([`mitglieder-import-engine.js`](file:///c:/Users/danhu/.gemini/antigravity/scratch/migration%20supabase/vorstand/js/mitglieder/mitglieder-import-engine.js)) parst die Verbands-XLSX direkt im Browser mittels SheetJS in `< 100 ms`.
* **Menschliche Kontrolle (Human-in-the-Loop):** Ein automatischer Server-Cronjob birgt das Risiko, fehlerhafte Verbandsdaten unbemerkt zu importieren. Die Browser-Engine zeigt dem Mitgliederverwalter eine transparente 3-Kategorie-Diff-Vorschau (im globalen TableKit-Standard mit hellem Sticky-Header):
  1. *Neu aufzunehmende Mitglieder* (Grün)
  2. *Geänderte Stammdaten / Lizenzen* (Gelb mit Vorher/Nachher-Gegenüberstellung)
  3. *Im SSV nicht mehr geführte Personen* (Rot)
* **Atomare Massenpersistierung:** Nach Prüfung und Klick auf «Änderungen anwenden» werden **ausschliesslich** die ausgewählten (`Update`) Mutationen selektiv in einem einzigen RPC-Aufruf an die Stored Procedure `public.apply_ssv_import_batch` übergeben (`NEU`, `ABGANG`, selektive Stammdaten-Felder, genehmigte Disziplinen, Funktionen, Ausbildungen). In PostgreSQL werden `members`, `member_licenses` (inklusive gezielter Deaktivierung weggefallener oder ersetzter Lizenzen via `licenses_to_deactivate`), `member_functions` (inklusive Beendigung weggefallener Funktionen via `functions_to_close`), `member_training` und das Revisions-Log `member_history` in einer einzigen ACID-Transaktion in `< 40 ms` synchronisiert.

### 2.1.1 Einheitlicher TableKit- & UI-Toolkit-Standard im gesamten Modul
* Die Tabellen des Mitgliederbereichs (Hauptliste `#mgl-table`, Jubiläen-Rangliste `#mgl-jubilaeen-table`, Import-Vorschau `#mglImportDiffTable` und Detail-Tabellen für Lizenzen und Funktionen) nutzen das globale `TableKit` (`ui-table-kit.js`, u. a. heller Sticky-Header, persistente Spaltenbreiten via `makeResizable`, Spaltenauswahl via `setupColumnToggle` und Spaltensortierung/`initTable` bei Hauptliste und Jubiläen). Dialoge, Ladezustände und Tabellen-Exporte laufen durchgängig über `UIConfirmKit`, `UIButtonKit` und `UIExportKit`.

### 2.2 Warum zwingender Quellschutz für Passiv- & Ehrenmitglieder?
* **Invariante & Realität im SSV-Export:** Der aktuelle SSV-Export enthält heute **sowohl** lizenzierte Aktivschützen **als auch** `Passiv`, `Ehrenmitglied` (mit und ohne Lizenz) sowie `Aktiv ohne Liz.` (`LicenseCategory = 'Keine'`). Rein manuell geführte Vereins-Ehrenmitglieder ohne SSV-Eintrag (z. B. Andreas Suter, `9000074`) tauchen im Export nicht auf.
* **Schutzmechanismus:** Das Feld `is_passive_source = 'manual'` bzw. Status `ehrenmitglied` / `passiv` ist gegen automatisches Löschen oder Deaktivieren durch den SSV-Import gesperrt. Zusätzlich prüft `extractMembershipStatus` in `mitglieder-import-engine.js` bei `Passiv`- und `Ehrenmitglied`-Zeilen zwingend das `ExitDate`, sodass beendete historische `Passiv`-Zeilen kein dauerhaftes `is_passive = true` bei Ehrenmitgliedern mehr auslösen.

### 2.2.1 Verbindliches 3+2-Gruppenmodell (`public.v_member_segments`, Migration `20261228`)
* **Single Source of Truth:** Die RLS-respektierende View `public.v_member_segments` (`WITH (security_invoker = true)`, `anon` gesperrt) und das Frontend-Pendant `mglClassifyMember(m)` (`MGL_CACHE_SCHEMA_VERSION = 4`) teilen alle lebenden Vereinsmitglieder (`is_club_member = true`, ohne `deceased`/`club_exit_date`) überschneidungsfrei in **3 Hauptsegmente** ein:
  1. `aktiv_lizenz` (*Aktiv mit Lizenz*): mind. 1 aktive SSV-Lizenz (inkl. schiessender Ehrenmitglieder).
  2. `passiv` (*Passiv*): keine aktive Lizenz und `is_honorary = false` – umfasst `Passiv` **und** `Aktiv ohne Liz.` (`is_aktiv_ohne_lizenz = true`).
  3. `ehren_ohne_lizenz` (*Ehrenmitglied ohne Lizenz*): keine aktive Lizenz und `is_honorary = true` (erscheint weder unter *Aktiv* noch unter *Passiv*).
* **Zwei orthogonale Zusatzgruppen:** `is_honorary = true` (alle Ehrenmitglieder mit und ohne Lizenz) sowie `is_real_board = true` (echter Vorstand analog `mglIsBoardFunction`, ohne Revisoren, Fähnrich, Trainer C und Anlagewart/Hausmeister). Alle Fachmodule (Mitglieder, Mail, Push, Umfragen, GV-Dossier ab 16 Jahren) greifen verbindlich auf diese gemeinsame Definition zu.

### 2.3 Warum lückenloser Audit-Trail in `public.member_history`?
* **Revisionssicherheit:** Jede Mutation an einem Mitglied (Adresse, Telefon, E-Mail, Statuswechsel) erzeugt einen unveränderbaren Eintrag in `public.member_history` (inkl. Zeitstempel, ausführendem Vorstandskonto und `diff`-JSONB).
* **Nutzen:** Kommt es zu Fehlern bei der Rechnungsstellung oder Postrückläufern, kann sekundengenau nachvollzogen werden, wer wann welche Adressänderung vorgenommen hat.

### 2.4 Warum die Sonderkategorie «Jugend (U21)»?
* **Stichtag:** Nach den Statuten des SSV und der Sportschützen Muhen gilt ein Schütze bis zum 20. Altersjahr als Nachwuchs (Stichtag: $\text{Geburtsjahr} \ge \text{Aktuelles Jahr} - 20$).
* **Auswirkungen:**
  - **Jahresbeitrag:** Erhält automatisch den reduzierten Nachwuchs-Tarif in der Gebührenordnung.
  - **KK-Jahresmeisterschaft:** Wird automatisch für die U21-Nachwuchswertung klassiert (mit reduzierten Streichresultaten).
  - **UI-Kennzeichnung:** Erhält im Vorstandscockpit ein blaues `U21`-Badge zur schnellen Identifikation.

---

## 3. Datenmodell (Kern-Tabellen & Indizes)

| Tabelle | Primärschlüssel | Eindeutige Indizes (Idempotenz) | Zweck & Invarianten |
| :--- | :--- | :--- | :--- |
| `public.members` | `person_number` (INT) | `members_pkey (person_number)` | Stammdaten (`person_number` = SSV-Nummer, `first_name`, `last_name`, `email`, `address`, `post_code`, `city`, `birth_date`). |
| `public.member_licenses` | `id` (UUID) | `idx_licenses_unique (person_number, membership_category, entry_date) NULLS NOT DISTINCT` | Schiesslizenzen (Gewehr 50m, 10m, Lizenzstatus aktiv/inaktiv). `NULLS NOT DISTINCT` stellt sicher, dass auch Lizenzen ohne explizites Eintrittsdatum konfliktfrei via `ON CONFLICT` aktualisiert werden. |
| `public.member_functions` | `id` (UUID) | `idx_member_functions_unique (person_number, official_function_category, COALESCE(official_function_entry_date, '1900-01-01'))` | Vereinsfunktionen (Vorstand, Präsident, Schützenmeister, Revisor). |
| `public.member_training` | `id` (UUID) | `idx_member_training_unique (person_number, course_category, module, COALESCE(completed_training_date, '1900-01-01'))` | J+S- und Schiessleiter-Ausbildungen. |
| `public.member_history` | `id` (UUID) | – | Unveränderliches Audit-Log jeder Stammdaten- und Lizenzmutation. |

---

## 4. Berechtigungen & RLS

* **Lesen (`members.view`):** Alle authentifizierten Vorstandsmitglieder und Revisoren mit Lese-Berechtigung (Tab «SSV-Import» und Schreibaktionen sind im Read-Only-Modus ausgeblendet).
* **Mutieren (`members.manage`):** Strikt beschränkt auf Rollen mit `members.manage`-Berechtigung (`admin`, `vorstand`, `aktuar`). Sowohl die Frontend-Aktionen als auch `public.apply_ssv_import_batch` (via `rbac_allows(ARRAY['members.manage'])`, `anon` gesperrt) erzwingen diese Prüfung server- und clientseitig.
* **Mitglieder-App:** Angemeldete Mitglieder sehen über ihre eigene Session ausschliesslich ihr eigenes Profil (`auth_user_id = auth.uid()`).

---

## 5. Erstimport vs. Periodische Monats-Synchronisation

### 5.1 Erstimport (Initialer Verbandsdatenbestand ab Januar)
* **Zweck:** Schaffung einer sauberen, revisionssicheren Ausgangsbasis (Baseline) zum Jahresbeginn (z. B. 01. Januar).
* **Resilientes Verhalten bei leerer Datenbank (Zero-State-Robustheit):**
  - Befindet sich das System im Ausgangszustand vor dem Erstimport (`count(*) = 0` in `public.members`), darf dies vom Frontend **niemals als Systemfehler** interpretiert werden.
  - Das Modul rendert die Navigationsleiste vollständig und zeigt eine benutzerfreundliche Empty-State-Card mit Direktlink auf den Tab *«SSV-Import»*. Sämtliche Altlasten und irreführende Google Apps Script Fehlermeldungen wurden restlos eliminiert (striktes GAS-Fallback-Verbot).
* **Ablauf:**
  1. Die betroffenen Tabellen (`member_history`, `member_training`, `member_licenses`, `member_functions`, `members`) sind initial leer.
  2. Der Verwalter wechselt direkt in den Tab *«SSV-Import»* und lädt die Januar-Arbeitsmappe (`.xlsx`) hoch.
  3. Die Diff-Engine erkennt alle Datensätze automatisch zu 100 % als **«NEU» (Grün)**.
  4. Mit Klick auf *«Änderungen anwenden»* persistiert `apply_ssv_import_batch` die Stammdaten, Lizenzen und Funktionen atomar in PostgreSQL. Es entstehen keine Vorher-Nachher-Diskrepanzen.

### 5.2 Periodische Folge-Synchronisation (Monatliche SSV-Updates)
* **Ablauf:**
  1. Hochladen des aktuellen SSV-Exportes (z. B. Februar, März oder Herbst).
  2. Die Diff-Engine gleicht den Verbandsdatenbestand mit der PostgreSQL-Datenbank ab und visualisiert exakt die Mutationen:
     - **Grün:** Neu aufgenommene Personen / neue Lizenzen.
     - **Gelb:** Adressänderungen, Namenskorrekturen, Lizenz-Kategorie-Wechsel.
     - **Rot:** Personen, die im SSV nicht mehr als aktiv geführt werden (Quellschutz beachten: manuelle Ehren- und Passivmitglieder werden nicht gelöscht).
  3. Beim Anwenden werden Mutationen selektiv in `members` (bei `ABGANG` ohne Überschreiben bestehender Stammdaten inkl. Beendigung offener Lizenzen/Funktionen) und via `ON CONFLICT` in `member_licenses` bzw. `member_functions` eingepflegt. Im Export komplett weggefallene oder durch eine neue Kategorie ersetzte Lizenzen/Funktionen (`Austritt (Export)` bzw. Kategorie-/Stichtagswechsel) werden über `licenses_to_deactivate` bzw. `functions_to_close` sauber inaktiviert (`is_active = false`, `exit_date` gesetzt) und sekundengenau in `member_history` archiviert. Interne Vereinsmitglieder (`>= 990000` / `INTERN`) sind vom SSV-`ABGANG` geschützt.

### 5.3 Bereinigung synthetischer Test-Personas (Migration 99)
* **Reiner Verbandsbestand:** Nach Abschluss der Entwicklungs- und RBAC-Testphase wurden sämtliche synthetischen Testkonten (`7777777` Dan Kassier, `8888888` Dan Vorstand, `9999999` Dan Admin) restlos aus `public.members` und allen Fachmodulen bereinigt.
* **Invariant:** Die Tabelle `public.members` enthält ausschliesslich reale Vereins- und Verbandsmitglieder (Stand: 84 Personen). Das Login-Konto `admin` wird als rein technischer Administrator in `public.admin_profiles` geführt (`person_number = NULL`) und erzeugt keinen Geister-Eintrag mehr im Mitgliederstamm.

---

## 6. Erkenntnisse aus dem SSV-Verbandsdatenbestand & Datenschutz

### 6.1 Datenschutz & Ausschluss von Git-Commits
* **Strikter Datenschutz:** Sämtliche Rohdatenexporte des SSV (Ordner `SSV Daten/`, `SSV/` sowie alle `.xlsx`/`.csv`-Dateien) enthalten schützenswerte Personendaten nach Schweizer DSG (Adressen, Geburtsdaten, Telefonnummern, E-Mails, Lizenzdaten).
* **Git-Schutz:** Diese Ordner und Dateitypen sind ausnahmslos in [`.gitignore`](file:///c:/Users/danhu/.gemini/antigravity/scratch/migration%20supabase/.gitignore) eingetragen und dürfen **niemals** in das GitHub-Repository committet oder gepusht werden.

### 6.2 SSV-Tabellenstruktur & Lizenz-Erkennung
Die offizielle SSV-Verbandsarbeitsmappe (z. B. `SSV Mitgliederverzeichnis_20092026 (1).xlsx`) liefert im Sheet `DataSource` sämtliche Mitgliedszeilen mit folgenden massgeblichen Spalten:
1. `MembershipCategory`: Spezifiziert die Disziplin und Stufe (z. B. `Aktiv-A G50m`, `Aktiv-B G50m`, `Aktiv-A G10m`, `Aktiv-A G10m Auflage`).
2. `LicenseCategory`: `A` (Voll-Lizenz / Meisterschaften) oder `B` (B-Lizenz / Zweitverein).
3. `LicenseType`: SSV-Typisierung (`LizenzG50m`, `LizenzG10m`).
4. `LicenseInvoicingClubNumber`: Rechnungsstellender Verein des SSV.
   - `1.19.0.01.029`: Muhen (Stammverein $\rightarrow$ beitragspflichtig für Vereinslizenz `LI001` / `LI002`).
   - Abweichende Vereinsnummer: Fremdlizenz ($\rightarrow$ Abrechnung über Drittverein, in Muhen `LI003` CHF 0.00).
5. `OfficialFunctionCategory`: Vereins- und Verbandsfunktionen (Präsident, Kassier, Aktuar, Schützenmeister, Juniorenleiter $\rightarrow$ rabattberechtigt für Vorstand `RA001`).

### 6.3 Disziplinen-basiertes Lizenz-Matching & Klare Mutationstypen (Variante A)
* **Problem isolierter String-Vergleiche:** Ein Schütze, der den Stammverein zu Muhen wechselt (z. B. von Frick als B-Mitglied zu Muhen als A-Mitglied), erhielt im SSV eine beendete B-Zeile und eine neue A-Zeile. Eine naive String-Vergleichslogik erzeugte daraus fälschlicherweise zwei unverbundene Operationen: *«Lizenz Neu»* (Grün) und *«Lizenz Ende»* (Rot/Entzug).
* **Priorität der A-Lizenz (Voll-Lizenz Muhen):** Wenn eine Person in Muhen eine aktive 10m- oder 50m-Lizenz der Kategorie `Aktiv-A` (oder `LicenseCategory = 'A'`) besitzt, ist Muhen in dieser Disziplin Stammverein mit Voll-Lizenz – selbst wenn `LicenseInvoicingClubNumber` eine fremde Vereinsnummer ausweist (z. B. ein 300m- oder Pistolenverein wie Kölliken Pistolenschützen bei Leonardo Iapello).
* **Darstellung in der Vorschau:** Bei A-Lizenzen wird der neue Wert ohne verwirrenden Klammerzusatz ausgegeben (`Aktiv-A G10m Auflage`). Bei B-Lizenzen (wie Patrick Fleischli) wird der tatsächliche Stammverein in Klammern mitgeführt (`Aktiv-B G10m [Buchs LU Schützengesellschaft]`).
* **Klassifizierung der Lizenzmutationen:**
  1. `LIZENZ-UEBERNAHME` (Gelb): Wechsel von `Aktiv-B` zu `Aktiv-A` bzw. Wechsel des Stammvereins zu Muhen. Erläuterung: *«Stammverein zu Muhen gewechselt (vorher {AlterVerein}).»*
  2. `B-LIZENZ (ZWEITVEREIN)` (Blau): Schütze schiesst als B-Mitglied in Muhen; der Verbandsbeitrag wird vom Erstclub getragen (`MembershipCategory` enthält `Aktiv-B`). Erläuterung: *«Zweitmitgliedschaft (Stammverein {ClubName}).»*
  3. `A-LIZENZ NEU (MUHEN)` (Grün): Echte Neulizenzierung direkt über Muhen als Stammverein. Erläuterung: *«Neue Voll-Lizenz bei Muhen als Stammverein.»*
  4. `LIZENZ-ABGABE` (Orange): Stammverein wechselt von Muhen weg zu einem Fremdverein (z. B. Kölliken). Erläuterung: *«Stammverein wechselt von Muhen zu {NeuerClub}.»*
  5. `LIZENZ BEENDET` (Rot): Lizenz in dieser Disziplin beendet (kein Folgeverein). Erläuterung: *«Lizenz in dieser Disziplin beendet (ExitDate {Datum}).»*
  6. `DATUMSKORREKTUR` (Gelb): Reines Eintrittsdatum im Verband angepasst. Erläuterung: *«Verbandsdatum synchronisiert.»*

### 6.4 Dedizierte Spalte «Erläuterung» in der Vorschau-Tabelle
* Die Vorschau-Tabelle (`#mglImportDiffTable`) besitzt direkt nach der Spalte *Mutationstyp* die Spalte **Erläuterung**.
* Sie liefert dem Vorstand auf einen Blick die verständliche Begründung (z.B. *«Stammverein zu Muhen gewechselt (vorher Frick Sportschützen)»*, *«Zweitmitgliedschaft (Stammverein Wettingen-Würenlos Sportschützen)»* oder *«Vereinsfunktion im Verein neu erfasst»*).

### 6.5 Relation zu Fachmodulen (Jahresbeitrag & Finanzen)
* Die Tabellen `public.member_licenses` und `public.member_functions` dienen als relationale Grundlage für die serverseitige Beitragsberechnung ([`calculate_member_contributions`](file:///c:/Users/danhu/.gemini/antigravity/scratch/migration%20supabase/supabase/migrations/30_calculate_contributions_rpc.sql)).
* Anhand von `license_invoicing_club_number` entscheidet die Stored Procedure, ob `LI001` (CHF 18.00 bei Stammverein Muhen) oder `LI003` (CHF 0.00 informativ bei Fremdlizenz) in Rechnung gestellt wird.
* Beim Import werden Lizenzen und Chargen dedupliziert und synchronisiert.

---

## 7. Frontend-Präsentation & Kennzahlen-Harmonisierung (Karten- & Tabellen-Standard)

### 7.1 Klare Unterscheidung: Lizenz-Nr. (AddressNumber) vs. Personen-Nr. (PersonNumber)
* **Lizenz-Nr. (`AddressNumber`, 6-stellig, z. B. `304720`):** Dies ist die vom SSV vergebene Lizenznummer des Schützen (auf dem physischen Schützenpass). Sie wird in der Kartenansicht und in der Tabelle prominent mit Schnellkopier-Icon (`clipboard.writeText`) zur Verfügung gestellt.
* **SSV Personen-Nr. (`PersonNumber`, 7-stellig, z. B. `1252792`):** Dies ist die eindeutige ID des Schützen im SSV-Zentralregister.
* **Historischer Fehler behoben:** Zuvor war die Beschriftung im Code invertiert (die 6-stellige Lizenznummer wurde als "Mitglied-Nr." und die 7-stellige Personen-ID als "Liz" tituliert). Dies wurde modulumfassend in Karten, Tabelle, Export und Modal korrigiert.

### 7.2 UI-Standard: Visuelle Disziplinen- & Funktions-Badges
* **Kartenansicht:**
  - **Header:** Initialen-Avatar, voller Name, Wohnort (`City`), Jahrgang (`Jg. YYYY`), Altersklasse (`U21`, `Elite`, `Senior`, `Veteran`, `Seniorveteran`).
  - **Status:** Status-Badge (`Aktiv`, `Passiv`, `Ehrenmitglied`, `Verstorben`).
  - **Funktionen:** Direkte farbige Badges für alle aktiven Vereinsfunktionen (`👑 Präsident`, `💼 Kassier`, `🎯 Schützenmeister 50m`, `Juniorenleiter`, etc.), dauerhaft sichtbar (nicht nur im Vorstand-Filter).
  - **Lizenzen / Disziplinen:** Konkrete Disziplinen-Badges (`G50m (A)`, `G10m (A)`, `G10m Aufl. (A)`, `G50m (B)` etc.) anstelle leerer Platzhalter.
  - **Footer:** Lizenz-Nr. (6-stellig, fett mit 1-Klick-Kopierer), SSV-Nr., Mail, Telefon und Detail-Absprung.
* **Tabellenansicht (TableKit):**
  - **Spalte `Lizenz / SSV-Nr.`:** Zweizeilig: Oben fette Lizenz-Nr. mit Kopier-Button, unten dezente SSV-Nummer.
  - **Spalte `Name`:** Name plus Wohnort in zweiter Zeile.
  - **Spalte `Geburtsdatum`:** Schweizer Datum plus Altersklassen-Badge (`Elite`, `Senior`, `Veteran`, etc.).
  - **Spalte `Lizenzen`:** Konkrete Disziplinen-Badges anstelle einer reinen Ziffer.
  - **Spalte `Funktionen`:** Konkrete Chargen-Badges (auch Doppelfunktionen) anstelle einer reinen Ziffer.
  - **Eliminierung der leeren Spalte `Kategorie`:** Die zuvor leere Spalte wurde zu Gunsten der aussagekräftigen Lizenzen- und Funktionen-Spalten bereinigt.

### 7.3 Vollständige Synchronisation von `_kategorien`
* In `ensureMitgliederLoaded` werden `members`, `member_licenses`, `member_functions`, `member_training` und `member_history` parallel per `Promise.all` synchron geladen.
* Jedes Mitglied erhält sofort berechnete Attribute: `_aktiveLizenzen`, `_aktiveFunktionen`, `_kategorien`, `_kategorie`, `_altersklasse` und `_alter` (sowie für `U21` autoritativ über `BirthDate` bzw. nur falls kein Geburtsdatum vorliegt über aktive Nachwuchslizenzen).
* Damit greifen auch die Filter in anderen Modulen (z. B. `mail.js` für 50m-/10m-Verteiler und `jahresbeitrag-overview.js`) nahtlos auf die aktiven Schiesskategorien zu.

### 7.4 SSV-Altersklassen & Jahrgangsberechnung
Die Altersklasse wird dynamisch nach den offiziellen SSV-Vorgaben anhand des Schützen-Jahrgangs (Differenz aktuelles Kalenderjahr minus Geburtsjahr) ermittelt:
* **U21 (Nachwuchs):** Alter $\le 20$ Jahre (`bg-info-subtle`)
* **Elite:** Alter $21 - 45$ Jahre (`bg-light`)
* **Senior:** Alter $46 - 59$ Jahre (`bg-secondary-subtle`)
* **Veteran:** Alter $60 - 69$ Jahre (`bg-warning-subtle`)
* **Seniorveteran:** Alter $\ge 70$ Jahre (`bg-dark-subtle`)

Dies erleichtert dem Vorstand und den Schützenmeistern die sofortige Einordnung bei Mannschaftsaufstellungen und Gruppenmeisterschaften direkt in den Karten- und Tabellenansichten.

### 7.5 Schnellkopierer & Wettkampf-Workflows
* Die 6-stellige **Lizenz-Nr.** (`AddressNumber`) ist der primäre Schlüssel für die Erfassung von Schützen in Schiesssport-Software (z. B. SIUS, SMV, SchiessenSchweiz).
* Durch Klick auf das Kopier-Icon ($\text{📋}$) neben der Lizenznummer wird der 6-stellige Wert sofort ohne Leerzeichen in die Zwischenablage kopiert und eine Bestätigung eingeblendet.

### 7.6 Vereinsfunktionen: Lebenszyklus, Austrittsdaten & Stichtagsprüfung
* **Austrittsdatum in `member_functions` (`official_function_exit_date`):** Im SSV-Verbandsexport ist das Austrittsdatum (`OfficialFunctionExitDate`) bei Amtsabgaben (z. B. Stabswechsel im Präsidium oder Schützenmeisteramt) verbindlich hinterlegt.
* **Synchronisation durch SSV-Import (`extractAllFunctions`):** Die Import-Engine überträgt sowohl aktive als auch beendete Funktionen in die Supabase-Tabelle `public.member_functions`, damit Austrittsdaten bei Mutationen unmittelbar in die Datenbank geschrieben werden (`ON CONFLICT ... DO UPDATE SET official_function_exit_date = EXCLUDED.official_function_exit_date`).
* **Zentrale Stichtagsprüfung (`mglIsFunctionActive`):** Eine Funktion gilt nur dann als aktiv, wenn entweder kein Austrittsdatum vorliegt (`exit_date IS NULL`) oder das Austrittsdatum in der Zukunft liegt (`exit_date > heute`). Ist das Austrittsdatum erreicht oder überschritten, wird die Charge nicht mehr als aktives Badge auf Karten/Tabelle geführt, sondern im Detail-Modal unter Stammdaten als grau hinterlegtes historisches Amt (`ehemalig`) ausgewiesen.
* **Historischer Bereinigungsfall (März 2026):**
  * Daniel Berchtold (Präsident bis 12.03.2026 $\rightarrow$ beendet)
  * Simon Hediger (Schützenmeister bis 12.03.2026 $\rightarrow$ beendet; seit 12.03.2026 neu Präsident $\rightarrow$ aktiv)
  * Stefanie Berchtold (Juniorenleiterin bis 12.03.2026 $\rightarrow$ beendet)

### 7.7 Porträtfoto-Pipeline & Zentraler `ImageKit`-Standard
* **Zweck:** Bereitstellung von hochwertigen Porträt- und Avatarfotos für Vorstandscockpit, Schützen-Web-App und Vereinswebsite (Bucket `operatives-storage/avatars/member_{person_number}.webp`).
* **Multi-Format & Apple HEIC-Support:** Clientseitige Normalisierung via globalem `window.ImageKit` (`vorstand/js/image-kit.js`). Apple iPhone Fotos (`.heic`/`.heif`) werden vor der Weiterverarbeitung automatisch via `heic2any` in JPEG gewandelt.
* **Resiliente Dekodierungs-Pipeline:** Dreistufiger Fallback (`createImageBitmap` $\rightarrow$ `HTMLImageElement` via `URL.createObjectURL` $\rightarrow$ `FileReader` DataURL) verhindert zuverlässig Browser-Dekodierungsfehler (`The source image could not be decoded`).
* **Zuschnitt & Optimierung:** Vollautomatischer zentrierter quadratischer Zuschnitt (Center-Crop) auf 600×600 px mit anschliessender WebP-Komprimierung (Qualität 85%, automatischer JPEG-Fallback bei älteren Browsern).
* **Persistenz & Cache-Busting:** Das optimierte Bild wird direkt in Supabase Storage (`operatives-storage`) hochgeladen und mit Cache-Busting-Timestamp (`?t=${Date.now()}`) in `members.avatar_url` gespeichert.
* **Storage-Bucket MIME-Whitelist:** Im Bucket `operatives-storage` (sowie `campaign-assets`) ist `image/webp` neben `pdf`, `png` und `jpeg` verbindlich in `allowed_mime_types` freigeschaltet (Migration 71). Zudem existiert ein clientseitiger automatischer JPEG-Retry-Fallback.

### 7.8 Schutz vor Lizenz-Konflikten bei Doppelmitgliedschaften (Migration 117)
* **Problem:** Besitzt ein Schütze Mitgliedschaften in mehreren Vereinen (z. B. Muhen und Balsthal-Klus oder Pratteln), enthält der SSV-Export mitunter zwei Zeilen für dieselbe Disziplin mit identischem Eintrittsdatum (z. B. Rolf Denzler: aktiv in Muhen, beendet in Balsthal-Klus per 15.02.2024). Da der Primärschlüssel in `member_licenses` auf `(person_number, membership_category, entry_date)` lautet, überschrieb die inaktive Zeile früher den aktiven Muhen-Status.
* **Lösung & Quellschutz:**
  1. `extractAllLicenses` in [`mitglieder-import-engine.js`](file:///c:/Users/danhu/.gemini/antigravity/scratch/migration%20supabase/vorstand/js/mitglieder/mitglieder-import-engine.js) gruppiert nach `(MembershipCategory, EntryDate)` und priorisiert aktiv (`IsActive = 1` ohne `ExitDate`) vor inaktiv sowie den Stammverein Muhen (`1.19.0.01.029`) vor Fremdvereinen.
  2. `apply_ssv_import_batch` sperrt in PostgreSQL bei `ON CONFLICT` das Überschreiben einer aktiven Muhen-Lizenz durch eine inaktive Fremdvereinszeile.
  3. Dadurch ist sichergestellt, dass im Jahresbeitragsmodul (`calculate_member_contributions`) die korrekte Beitragskategorie (z. B. `JB002 Aktiv-B G50m`) greift und kein falscher `JB001`-Fallback ausgelöst wird.

### 7.9 Historische Datenanreicherung & Vereinsarchiv aus MS Access (Migration 118)
* **Historischer Befund & Single Source of Truth:** Der Verbandsexport des SSV enthält primär aktive Schützen mit pauschalen oder unvollständigen Verbands-Eintrittsdaten (`first_club_entry_date_ssv`), während das reale Beitrittsdatum zum Verein (`club_entry_date`) und historische GV-Ehrungen (`honorary_member_since`) in der Vereins-Access-Datenbank (`2024 Mitgliederverwaltung Sportschützen Muhen Sicherung.accdb`) vorlagen.
* **Anreicherung & Quellschutz (Source-Protection):** 68 aktive/bestehende Mitglieder wurden mit ihren exakten Vereinseintritten und realen Ehrungsjahren angereichert. Durch Setzen von `club_entry_date_source = 'manual'` und `is_honorary_source = 'manual'` garantiert die Stored Procedure `apply_ssv_import_batch`, dass künftige SSV-Monatsimporte diese vereinsinternen Daten nicht überschreiben. Neuere Ehrungen der GV 2026 (Daniel & Stefanie Berchtold, Marco Fischer) blieben vollständig erhalten.
* **Historisches Vereinsarchiv & Verstorbene:** 130 historische Personen (105 reguläre Austritte mit Austrittsdaten, 25 Verstorbene inklusive Ehrenpräsidenten und Kurt Lüscher, Gerhard Künzli, Robert Künzli) wurden mit `is_active = false` im reservierten Nummernkreis `9000000 + Access_ID` in `public.members` eingepflegt. Sie belasten weder den SSV-Import (wird ignoriert, da inaktiv) noch den Jahresbeitrag (`calculate_member_contributions` schliesst Inaktive und Verstorbene aus).
* **Snapshot & Rollback:** Vor der Einspielung wurde ein atomarer Snapshot `public.members_backup_pre_access_20261107` erstellt. Das Skript `supabase/migrations/rollback_access_import.sql` erlaubt jederzeit eine 1-Klick-Rückabwicklung auf den Ausgangszustand in < 100 ms.

### 7.10 Historischer Abgleich aus 102 Generalversammlungs-Protokollen (1919–2024, Migration 119)
* **Zweck & Workflow:** Vollständiger Abgleich aller digitalisierten GV-Protokolle des Vereinsarchivs gegen den PostgreSQL-Mitgliederstamm (`public.members`) zur lückenlosen Rekonstruktion historischer Ein-, Aus- und Wiedereintritte, Totenehrungen und Ehrenmitgliedschaften.
* **Human-in-the-Loop & Datenbereinigung:** Durchführung via Round-Trip Excel-Arbeitsmappe (`GV_Protokoll_Abgleich_Sportschuetzen_Muhen.xlsx`). Manuelle Datumsangaben (exakt auf den Tag oder auf Jahresbasis `YYYY-12-31` bzw. `YYYY-01-01`) wurden geprüft und eingelesen. Fehlalarme aus vereinsinternen Jahresmeisterschafts-Auf-/Abstiegen (z. B. Daniel Berchtold, Olivia Rossi 2024) wurden identifiziert und geschützt, sodass amtierende Vorstandsmitglieder und aktive Schützen unberührt blieben.
* **Revisionssichere Historie (`public.member_history`):** Alle verifizierten Mutationen wurden in `public.members` eingepflegt (`club_entry_date_source = 'GV-Protokoll'`, `honorary_member_since_source = 'GV-Protokoll'`, `deceased = true`, `death_date`) und mit 59 Ereignissen in `public.member_history` (`source = 'GV-Protokoll-Abgleich'`) archiviert.
* **Mehrfach-Stationen & Aktiv-Schutz:** Bei Personen mit zeitweiligen Eintritten/Austritten (z. B. Thomas Hochuli: Eintritt 1989, Austritt 2003, Wiedereintritt) bleibt der aktuelle Status `is_active = true` mit Eintritt `1989` geschützt, während der historische Austritt von 2003 als Zwischenstation im Audit-Log archiviert ist.

### 7.11 Ernennungsjahr bei Ehrenmitgliedern & Cockpit «Jubiläen & Vereinsjahre»
* **Ernennungsjahr auf Status-Badges:** Bei allen Ehrenmitgliedern wird das Ernennungsjahr (`honorary_member_since`) dynamisch im Status-Badge (`Ehrenmitglied (YYYY)`), auf den Karten, in der Haupttabelle und in der Ehrentafel ausgewiesen. Im Mutationsformular (`mglTabEdit`) stehen dedizierte Pflegefelder für Ehrenmitgliedschaft, Ernennungsdatum sowie Vereins-Ein- und Austritt zur Verfügung.
* **Jubiläen & Vereinsjahre (`mglRenderJubilaeen`):** Eigener Navigations-Tab im Mitgliedermodul zur effizienten Vorbereitung von GV-Ehrungen:
  - **Zieljahr-Filterung:** Stichtagsbezogene Auswertung (z. B. aktuelles Jahr `2026`, Vorbereitung kommende GV `2027`) für runde Vereinsjubiläen (10, 20, 25 [Silber], 30, 40, 50 [Gold], 60 [Diamant] Jahre).
  - **Jubilare des Jahres:** Übersichtskarten mit Jubiläums-Badges (`🥈 25 Jahre`, `🥇 50 Jahre`) und Direktsprung in die Mitgliederdetails.
  - **Gesamtrangliste nach Vereinsjahren:** TableKit-konforme Rangliste aller Mitglieder nach Treuejahren mit Fortschrittsbalken und Anzeige des jeweils nächsten anstehenden Jubiläums.
  - **Excel-Export:** 1-Klick-Export aller Jubilare und Dienstjahre nach Excel via `UIExportKit`.
  - **Core-Berechnung (`mitglieder-core.js`):** Berechnung von `_mitgliedsjahre`, `_ernennungsjahr` und Jubiläums-Flags erfolgt zentral beim Laden in `mapMemberFromSupabase`.
  - **Umschalter `Vereinsjahre` | `Ämter & Funktionen`:** Der Tab umfasst zusätzlich eine eigene Ansicht für **Vorstand**, **Revisor**, **Fähnrich** und **Anlagenwart** (`Anlagewart / Verwalter` / `Hausmeister`); Ausbildungsfunktionen wie `Trainer C` werden bewusst ausgeschlossen. In der Ansicht `Vereinsjahre` erscheinen aktive Ämter zudem in einer eigenen Spalte (`#mgl-jubilaeen-table`, Storage-Key `portal_mgl_jubilaeen_v2`) sowie als Badges auf den Jubilaren-Karten.
  - **Überlappungsfreie Amtszeiten & 5er-Meilensteine (`mglClassifyOfficeFunction` / `mglBuildOfficeTenureRows`):** Parallele oder nahtlos aufeinanderfolgende Vorstandsämter derselben Person werden ohne Doppelzählung zu einer Vorstandsamtszeit zusammengefasst, während Revisor, Fähnrich und Anlagenwart jeweils als eigene Charge geführt werden. Amtsjubiläen zählen in 5er-Schritten (`5, 10, 15, 20, 25, ... Jahre`); ehemalige Amtsträger sind optional über `Nur amtierend` / `Inkl. Ehemalige` zuschaltbar und der Excel-Export (`UIExportKit`) exportiert jeweils die aktive Tabelle (`#mgl-aemter-table` bzw. `#mgl-jubilaeen-table`).

### 7.12 Homepage-Sichtbarkeit einzelner Vorstandsfunktionen (Migration 162)
* **Spalte `member_functions.show_on_website` (`BOOLEAN NOT NULL DEFAULT true`):** Steuert pro aktiver Vorstandsfunktion (`RA001` bzw. `%vorstand%`), ob der Titel in der öffentlichen View `public.v_board_members_public` (und damit auf `verein.html`) erscheint.
* **SSV-Import-Schutz & UI-Steuerung:** Im Mitglieder-Detailmodal (Tab *«Funktionen»*) können Benutzer mit `members.manage`-Berechtigung die Sichtbarkeit direkt per «Homepage»-Schalter (`mglToggleFunctionHomepage`) umschalten. Da `apply_ssv_import_batch` die Spalte `show_on_website` bei Updates unberührt lässt, bleibt diese Auswahl auch nach künftigen Verbandsimporten erhalten.
* **Cache-Konsistenz (`AppCache`):** Der lokale Mitglieder-Cache (`mitglieder`) prüft `schemaVersion: 3`, damit ältere Browser-Caches ohne `import_quelle` automatisch neu geladen werden, und wird beim Umschalten des Schalters sofort aktualisiert.

### 7.13 Manuelle Vereinsfunktionen (Revisoren), SSV-Import-Quellschutz & zentrale Vorstands-Erkennung (Migration 172)
* **Doppelter Quellschutz auf allen 3 SSV-Schreibpfaden:** In `public.apply_ssv_import_batch` (`_abgang_only`, `functions`-Upsert inkl. Vorab-Konfliktprüfung und `functions_to_close`) sowie in der browser-nativen Diff-Engine (`mitglieder-import-engine.js`) bleiben manuell gepflegte Vereinsfunktionen (`LOWER(TRIM(COALESCE(import_quelle, ''))) = 'manual'`) vollständig unberührt. Sie erscheinen weder als `FUNKTIONWEG` noch als kollidierendes `FUNKTIONNEU`.
* **Atomare Audit-RPCs (`members.manage` / `admin`):** Im Mitglieder-Detailmodal (Tab *«Funktionen»*) werden vereinsinterne Ämter (z. B. `Revisor`, `Ersatzrevisor`) ausschliesslich über `manage_manual_member_function_create`, `manage_manual_member_function_close` und `manage_manual_member_function_delete` verwaltet. Jede Mutation prüft Duplikat- und Datumsregeln (inkl. partiellem Unique-Index `idx_member_functions_unique_active_cat`), setzt fix `rabattkategorie = NULL` sowie `show_on_website = false` und schreibt in derselben Transaktion einen unveränderlichen Audit-Eintrag in `public.member_history`.
* **Zentrale Vorstands-Erkennung (`mglIsBoardFunction`):** Alle Ladepfade (`mglEnrichMembersWithFunctions`, `MGL_CACHE_SCHEMA_VERSION = 3`) und sämtliche Vorstandsfilter (`mitglieder-list.js`, `mitglieder-ui.js`, `jahresbeitrag-core.js`, `rechnungen-actions.js`, `umfragen-controlling.js`) verwenden exakt dieselbe DB-konforme Regel (`RA001`, Board-Report-Flag oder `vorstand` im Titel, **Revisor explizit ausgeschlossen**). Revisoren, Ersatzrevisoren, Trainer C und Fähnriche werden nicht als Vorstand eingestuft.
* **SSV-Import-Schutz für `Revisor` (Migration 173):** Da der SSV bei der Funktion `Revisor` standardmässig `UseOnBoardAndFunctionaryReport = 1` setzt, erzwingt `apply_ssv_import_batch` für `%revisor%` strikt `rabattkategorie = NULL` und `show_on_website = false`. Zusätzlich schliessen `calculate_member_contributions`, `v_board_members_public` und `mglIsBoardFunction` jede `Revisor`-Funktion dauerhaft von `RA001` und der öffentlichen Vorstandsliste aus.
* **SSV-Integration `Anlagewart / Verwalter` & `Hausmeister` → `RA002` (Migration 174, Option 1):** Beide Funktionen erhalten beim SSV-Import fix `rabattkategorie = 'RA002'` und `show_on_website = false` und lösen keinen eigenen Vorstandsrabatt `RA001` aus (`mglIsBoardFunction` / `v_board_members_public` schliessen `RA002`, `anlagewart` und `hausmeister` aus). Im Jahresbeitrag greift `RA002` automatisch aus `member_functions`, sofern kein expliziter Jahres-Override in `member_participations` vorliegt.

### 7.14 Aufklappbarer SSV-Datenpflege-Hinweis im Mitglieder-Modul
* Oberhalb der Tab-Inhalte in `mitglieder-ui.js` informiert ein standardmässig eingeklappter Hinweis (Du-Form), weshalb Verbands-Stammdaten, Lizenzen und offizielle Funktionen ausschliesslich im SSV (VVA-Portal) mutiert und per *SSV-Import* abgeglichen werden.
* Er listet sämtliche SSV-Funktionen auf, die im Verband erfasst bzw. beendet werden müssen (Vorstand, `Anlagewart / Verwalter`, `Revisor`, `Fähnrich`, `Trainer C`), und zeigt die direkten Auswirkungen auf den Jahresbeitrag (`RA001`, `RA002`, `JB004`) **dynamisch aus `public.gebuehren_config`** (`mglLoadGuideFeeHints`, kein Hardcoding; RLS-Select-Policy um `members.view`/`members.manage` erweitert).
* Im Mitglieds-Detail werden im Hinweis ausschliesslich die SSV-quellgeschützten Angaben `Porträtfoto`, `IBAN / Zahlungsdaten`, `Rechnungsversand`, `Nie mahnen` sowie die Homepage-Sichtbarkeit aktiver Vorstandsfunktionen hervorgehoben.

### 7.15 Responsive-, Touch-, Modal- & Accessibility-Optimierung (Dezember 2026)
* **Mobil-, Tablet- & Desktop-A11y-Standard (`modern-web-guidance` v2.0.1):** Die beiden inline `<style>`-Blöcke aus `mitglieder-ui.js` und `mitglieder-import-ui.js` wurden in ein einmalig injiziertes, strikt auf `#view-mitglieder` und die 4 Modale (`#mglModalDetail`, `#mglModalNeu`, `#mglCloseManualFnModal`, `#mglModalExport`) gekapseltes Stylesheet (`ensureMitgliederStylesOnce()`) überführt — mit Named Container Query (`@container mgl-workspace (inline-size < 840px)`), `.98px`-Breakpoints, `100dvh`, Safe Areas, `tabular-nums` sowie strikt getrenntem Projekt-Touch-Standard (`44×44 px` und `max(16px, 1rem)` unter `@media (pointer: coarse)`).
* **Tabellen, Modale & Tastaturbedienung:** Alle 6 DOM-Tabellen (`#mgl-table`, `#mgl-aemter-table`, `#mgl-jubilaeen-table`, `#mgl-detail-liz-table`, `#mgl-detail-fn-table`, `#mglImportDiffTable`) tragen `.exclude-responsive` und Scroll-Region-Attribute; aus `#mglModalDetail` wurden die Legacy-Steuerelemente (`.rn-modal-maximize-btn`, `.rn-modal-resizer`) zugunsten des zentralen `UIModalKit` entfernt und alle 4 Modale auf `modal-dialog-scrollable` und `aria-labelledby` umgestellt. Sämtliche Tabs, Status-/Jubiläums-Chips, `#mgl-table`-Sortierspalten, `#mglDropzone` und die Export-Preset-Karten sind per Tastatur bedienbar (`tablist.scrollTo()` Safari-17.4+-sicher; Desktop `>= 1200 px` unverändert).








