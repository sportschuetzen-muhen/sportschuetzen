# Fachdokumentation: Mail-Verteiler & Empfänger-Management

> **Status:** PRODUKTIV (Supabase Single Source of Truth)  
> **Stand:** November 2026  
> **Komponenten:** `public.members`, `member_licenses`, `member_functions`, `mail_logs`  
> **Frontend:** [`vorstand/js/mail.js`](file:///c:/Users/danhu/.gemini/antigravity/scratch/migration%20supabase/vorstand/js/mail.js), [`vorstand/js/ui-table-kit.js`](file:///c:/Users/danhu/.gemini/antigravity/scratch/migration%20supabase/vorstand/js/ui-table-kit.js)  
> **Relevanz für KI:** Definiert die fachlichen Invarianten, das Berechtigungs- und Datenschutz-Konzept sowie die saubere Adressauflösung für Vereins-Rundmails.

---

## 1. Übersicht & Systemgrenzen

Das Modul **Mail-Verteiler** dient dem Vorstand und den Funktionären der Sportschützen Muhen zur zielgerichteten, datenschutzkonformen Zusammenstellung von Empfängerlisten für die interne und externe Vereinskommunikation.

* **Zweck:** Ad-hoc-Zusammenstellung von E-Mail-Adressen nach dynamischen Kriterien (Vorstand, Gesamtverein, Aktive Schützen inkl. lizenzierter aktiver Ehrenmitglieder, G50m/G10m, Ehrenmitglieder, Passivmitglieder) sowie optionalem Einschliessen von Zweitadressen.
* **Ausgabeformate:**
  1. **BCC-Zwischenablage:** Semikolon-separierte Adresszeile für Mail-Programme (Outlook, Apple Mail, Thunderbird).
  2. **Mailto-Direktaufruf:** Öffnen des System-Mailprogramms mit vorbefülltem BCC-Feld (RFC-6068-kompatibel kommagetrennt, limitiert auf max. 30 Empfänger bzw. < 1950 Zeichen URL-Länge zum Schutz vor Provider-/Client-Limits).
  3. **CSV- & Excel-Export:** Strukturierter Export für Serienbriefe oder Archivierung (`UIExportKit.dataToExcel` mit `headers`-Objekt, `columnWidths` und `filename`).
* **Abgrenzung:** Das Modul versendet **keine** automatisierten Transaktionsmails und generiert keine Rechnungs-PDFs. Diese Aufgaben liegen ausschliesslich bei der zentralen [Document & Mail Engine](file:///c:/Users/danhu/.gemini/antigravity/scratch/migration%20supabase/docs/DOCUMENT_AND_MAIL_ENGINE_SPEC.md).

---

## 2. Kern-Architektur & Das «Warum» hinter den Designentscheidungen

### 2.1 Warum ein nativer Mail-Verteiler statt externer Tools (z.B. Mailchimp / Google Groups)?
* **Problem:** Externe Mailinglisten und Newsletter-Tools führen unweigerlich zu Datensilos. Mutiert ein Mitglied im SSV-Portal oder ändert sich eine Vorstandsposition, sind externe Listen sofort veraltet. Zudem verlangen DSG und Schweizer Datenschutzrecht strikte Datensparsamkeit.
* **Lösung & Warum:** Der Mail-Verteiler operiert direkt auf den Live-Mitgliederdaten von Supabase (`public.members`, `member_licenses`, `member_functions`). Es existieren keine statischen Empfängerlisten – jede Verteilergruppe wird zur Laufzeit dynamisch berechnet. Scheidet ein Funktionär aus oder tritt ein Schütze aus dem Verein aus, ist er im selben Moment aus allen Verteilern entfernt.

### 2.2 Warum striktes BCC-Prinzip und Mailto-Limit (>30 Empfänger)?
* **Datenschutz (DSG):** Gemäss Datenschutzgesetz dürfen persönliche E-Mail-Adressen von Vereinsmitgliedern bei allgemeinen Rundschreiben niemals im sichtbaren `TO`- oder `CC`-Feld stehen.
* **Warum das Modul warnt & BCC erzwingt:** Der Verteiler platziert Adressen beim `mailto:`-Befehl zwingend im `BCC:`-Feld und blendet beim Kopieren einen gut sichtbaren Datenschutzhinweis ein.
* **Warum Mailto bei >30 Adressen gesperrt wird:** Betriebssysteme und Browser limitieren URL-Längen (`mailto:` URLs scheitern bei ca. 2000 Zeichen). Ausserdem blockieren viele SMTP-Provider Mails mit zu vielen Empfängern im Mailto-Header als Spam. Bei grossen Gruppen (>30) führt das Modul den Benutzer gezielt über die Zwischenablage («Adressen kopieren»).

### 2.3 Warum Trennung zwischen `primary_email` und `additional_email`?
* **Realität in Schützenvereinen:** Viele Mitglieder haben eine geschäftliche E-Mail (z. B. für Rechnungen oder tagsüber) und eine private E-Mail für Wettkampf-Aufgebote. Junioren/Nachwuchsschützen haben oft die E-Mail-Adresse der Eltern als Zweitadresse hinterlegt.
* **Warum sauberes Matching Pflicht ist:** 
  1. Wenn `primary_email` fehlt, muss automatisch auf `additional_email` zurückgegriffen werden, statt die Person fälschlicherweise als «ohne Mail» zu deklarieren.
  2. Im globalen Modell muss sichtbar sein, welche Adresse genutzt wird, und dem Anwender die Option gegeben werden, Zweitadressen mitzunehmen.

### 2.4 Warum Entkopplung von Transaktionsmails (`mail_logs`)?
* **Mensch vs. Maschine:** 
  - **Transaktionsmails** (Rechnungen, GV-Einladungen, Mietverträge) laufen vollautomatisch über Supabase Edge Functions (`send-email`), besitzen einen PDF-Anhang und werden im `mail_logs`-Audit-Trail unveränderlich protokolliert.
  - **Mail-Verteiler** ist ein operatives Arbeitswerkzeug für den Vorstand zur persönlichen Kontaktaufnahme. Der Versand erfolgt über das persönliche Postfach des Vorstandsmitglieds (z. B. `praesident@...`), damit Rückantworten direkt im Posteingang des Absenders ankommen.

---

## 3. Datenmodell & Adressauflösung

### 3.1 Relevante Tabellen

| Tabelle | Relevante Felder | Fachliche Invariante im Mail-Verteiler |
| :--- | :--- | :--- |
| `public.members` | `person_number`, `first_name`, `last_name`, `primary_email`, `additional_email`, `is_active`, `is_passive`, `is_honorary`, `deceased`, `club_exit_date` | **Hygienefilter:** `deceased = false` UND `club_exit_date IS NULL`. Mindestens eines der Flags `is_active`, `is_passive` oder `is_honorary` muss `true` sein. |
| `public.member_licenses` | `person_number`, `membership_category`, `is_active`, `exit_date` | Lizenzen steuern die Schützenkategorien (`G50m`, `G10m`). Nur aktive Lizenzen ohne Austrittsdatum (`is_active = true` AND `exit_date IS NULL`) qualifizieren für Schützen-Verteiler. |
| `public.member_functions` | `person_number`, `official_function_category`, `official_function_exit_date` | Steuert den Hauptverteiler **«Vorstand»**. Ausschliesslich **echte Vorstandsmitglieder** gemäss `mglIsBoardFunction` / `v_member_segments.is_real_board` (ohne Revisoren, Fähnrich, Trainer C, Anlagewart/Hausmeister) bilden diese Gruppe. |

> **Einheitliche Gruppenlogik (`20261228`):** Der Mail-Verteiler nutzt dieselben Segmente wie `public.v_member_segments` und `mglClassifyMember(m)`: **Alle Mitglieder** (`_isClubMember`), **Aktive Schützen / G50m / G10m** (ausschliesslich `aktiv_lizenz`), **Passivmitglieder** (`passiv`, inkl. SSV `Aktiv ohne Liz.`, ohne nicht-schiessende Ehrenmitglieder) sowie **Ehrenmitglieder** (`_istEhren`, alle mit und ohne Lizenz).

### 3.2 Adress-Kaskade (Resolution Contract)

```text
┌─────────────────────────────────────────────────────────────┐
│ 1. Prüfe primary_email                                      │
│    - Bereinige Whitespace & ungültige Trennzeichen          │
│    - Validiere Format (regex: user@domain.tld)              │
└──────────────────────────────┬──────────────────────────────┘
                               │
                Ist gültig?    ├──► JA  ──► Hauptadresse gesetzt
                               │
                               ▼ NEIN / LEER
┌─────────────────────────────────────────────────────────────┐
│ 2. Fallback auf additional_email                            │
│    - Bereinige Whitespace                                   │
│    - Validiere Format                                       │
└──────────────────────────────┬──────────────────────────────┘
                               │
                Ist gültig?    ├──► JA  ──► Ersatzadresse gesetzt (optisch markiert)
                               │
                               ▼ NEIN / LEER
┌─────────────────────────────────────────────────────────────┐
│ 3. Status "Keine E-Mail"                                    │
│    - Person verbleibt in der Tabelle mit Warn-Badge         │
│    - Automatisch von Export/Kopieren ausgeschlossen         │
└─────────────────────────────────────────────────────────────┘
```

---

## 4. Systematischer Dokumenten-Vergleich

Um Verwechslungen bei Weiterentwicklungen durch KIs auszuschliessen, stellt folgende Matrix die Abgrenzung zwischen den verwandten Dokumenten dar:

| Kriterium | Dieses Dokument: [`docs/MAIL_VERTEILER.md`](MAIL_VERTEILER.md) | Transaktions-Spezifikation: [`docs/DOCUMENT_AND_MAIL_ENGINE_SPEC.md`](DOCUMENT_AND_MAIL_ENGINE_SPEC.md) | Stammdaten-Spezifikation: [`docs/MITGLIEDER_UND_SSV.md`](MITGLIEDER_UND_SSV.md) |
| :--- | :--- | :--- | :--- |
| **Hauptfokus** | Interaktiver Empfänger-Filter & Adress-Export für den Vorstand | Vollautomatische Server-Engine für PDF & SMTP-Versand | Single Source of Truth für Mitglieder, Lizenzen & SSV |
| **Ausführungskontext** | Frontend Client ([`vorstand/js/mail.js`](file:///c:/Users/danhu/.gemini/antigravity/scratch/migration%20supabase/vorstand/js/mail.js)) | Deno Edge Functions (`generate-pdf`, `send-email`) | Supabase PostgreSQL Schema & SheetJS Diff-Engine |
| **Versandweg** | Lokaler Mail-Client des Vorstandsmitglieds (BCC / Mailto) | Server-Side SMTP via Gmail/Infomaniak API | Kein Versand (reine Datenverwaltung) |
| **Revisionssicherheit** | Keine Belegarchivierung (Ad-hoc Kommunikation) | WORM-Archivierung in `operatives-storage`, Swiss QR Norm | Audit-Trail in `member_history` |
| **Empfängerauswahl** | Dynamisch per Gruppen-Checkboxen & Einzelausschluss | Fest verdrahtet per `InvoiceOrder` oder GV-Teilnehmer | Gesamte Vereins- und Lizenzstruktur |
| **Anhang** | Keine Anhänge (reine Adressliste) | Binäre Vektor-PDFs (`pdf-lib`, SIX-Standard) | Keine |

---

## 5. Globales Tabellenmodell (`TableKit` Standard)

Im Rahmen der Systemharmonisierung muss die Empfängervorschau zwingend auf das **globale Modell** des Portals umgestellt werden:

1. **Standardisierte Tabellenstruktur:**
   - Einbettung in `table-responsive border rounded-3`.
   - CSS-Klassen: `table table-hover table-sm mb-0 align-middle`.
   - Keine proprietären Inline-Styles oder unkoordinierte Sortierfunktionen mehr.
2. **Interaktive Selektionslogik:**
   - Checkbox-Spalte mit `Master-Checkbox` im `thead` (Select All / Deselect All).
   - Jede Zeile besitzt eine Checkbox, damit Vorstandsmitglieder einzelne Personen temporär aus dem Verteiler entfernen können, ohne die Gruppe verlassen zu müssen.
3. **TableKit Integration:**
   - `TableKit.makeSortable`: Native Sortierung nach Name, E-Mail, Kategorie, Status.
   - `TableKit.setupColumnToggle`: Optionale Spalten (z.B. SSV-Nummer, Zweitadresse) ein-/ausblenden.
   - `TableKit.makeResizable`: Anpassbare Spaltenbreiten mit `localStorage`-Speicherung.
4. **Live-Filterung & Suchfeld:**
   - Integriertes Suchfeld über Name, Vorname und Mailadresse direkt über der Tabelle.
   - Schnellfilter-Pills: `Alle`, `Nur mit E-Mail`, `Ohne E-Mail`.

> **UI-, Responsive- & Barrierefreiheits-Standard (`#view-mail`):** Das Modul kapselt seine Layout-, Touch- und A11y-Styles einmalig via `ensureMailStylesOnce()` auf `#view-mail` und `#mail-log-detail-modal` (einzeilig wischbare ARIA-Tabs mit Safari-17.4+-sicherem `scrollTo`, `tabular-nums`, `:focus-visible`, getrennten Zielgrössen von `28×28 px` AA vs. `44×44 px` Touch und `16 px` Auto-Zoom-Schutz unter `pointer: coarse`). Alle Tabellen (`#mail-recipients-table`, `#mail-log-table`, Detail-Tabelle) tragen `.exclude-responsive`, `role="region"`-Scroll-Wrapper und tastaturbedienbare Sortierköpfe (`aria-sort`, `Enter`/`Space`). Sämtliche Einzel-Kopier-, Log-Detail- und Dropdown-Aktionen nutzen semantische `<button>`-Elemente; Zeitstempel laufen über `UIFormatKit.formatDateTime`.

---

## 6. Sicherheits- & Berechtigungs-Kontrakt (RBAC & RLS)

* **Rollen & Sichtbarkeit:** Das Modul wird über `mail.view` (Verteiler & Versandprotokoll einsehen) und `mail.manage` (SMTP-Test, Kampagnen & Log-Verwaltung) gesteuert. Für den Empfänger-Abruf aus `public.members` ist zusätzlich `members.view` erforderlich (u. a. bei `kassier`, `aktuar`, `schuetzenmeister`, `vorstand` hinterlegt).
* **Datenbank-RLS (`133_harden_mail_rls_and_rbac.sql`, `134_harden_campaign_assets_storage_rls.sql`):** `public.mail_logs`, `communication_campaigns`, `campaign_attachments` und `campaign_recipients` sind strikt über `rbac_allows(ARRAY['mail.view', 'mail.manage'])` bzw. `mail.manage` abgesichert (`anon`-Zugriffe und offene `INSERT`-Policies sind entfernt). Unauthentifizierte Auth-Logs (Passwort-Reset / Magic Link) werden ausschliesslich über die validierte `SECURITY DEFINER`-RPC `public.log_auth_mail_event` protokolliert. Der Storage-Bucket `campaign-assets` erlaubt Schreibzugriffe (`INSERT`/`UPDATE`/`DELETE`) ausschliesslich autorisierten Benutzern mit `mail.manage` oder `gv.manage`. Das Versandprotokoll (`mail_logs`) unterstützt in Filter und Labels sämtliche produktiven `module_ref`-Quellen inkl. `jahresmeisterschaft`, `umfragen`, `kontakt`, `ai_system` und `vermietung_test`.
* **Edge Function `send-email`:** Authentifizierte Aufrufe erfordern eine Vorstands-`.manage`-Berechtigung in `user_roles` / `role_permissions` (bzw. `mail.manage` für `system_test`); Downloads privater Storage-Anhänge über den Service-Role-Client sind ausschliesslich für Service-Role und autorisierte Manager freigegeben.
* **Resultate-Mail-Inbox (`process-result-mails`, Migration B):** Verwendet die bestehenden Verteiler `Info_Mail_Mannschaft`, `Info_Mail_Gruppe`, `Info_Mail_Vereinswettschiessen`, `Info_Mail_Verbandswettschiessen`, `Info_Mail_Kantonalstich` sowie neu `Info_Mail_Grenzland` und den Fallback `Info_Mail_Resultate_Inbox`. Pro Nachricht und Empfängergruppe wird maximal **1 zusammengefasste Benachrichtigung ohne eingehende Anhänge** gesendet (Header-Sanitisierung gegen CR/LF-Injection); fehlgeschlagener Mailversand ist per `record_result_mail_notification_result()` vollständig vom Inbox-Commit isoliert.
