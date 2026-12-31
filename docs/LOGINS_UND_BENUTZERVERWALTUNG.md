# Fachdokumentation: Logins, Authentifizierung & Berechtigungsverwaltung

> **Status:** PRODUKTIV (Supabase Single Source of Truth)  
> **Stand:** November 2026 (Migration 150)  
> **Tabellen:** `public.admin_profiles`, `public.login_sessions`, `public.user_roles`, `public.role_permissions`, `auth.users`, `public.members`  
> **Frontend:** [`vorstand/js/logins/`](file:///c:/Users/danhu/.gemini/antigravity/scratch/migration%20supabase/vorstand/js/logins/) (`logins-core.js`, `logins-ui.js`, `logins-actions.js`, `logins-events.js`, `logins.js`), [`vorstand/js/auth.js`](file:///c:/Users/danhu/.gemini/antigravity/scratch/migration%20supabase/vorstand/js/auth.js), [`app.js`](file:///c:/Users/danhu/.gemini/antigravity/scratch/migration%20supabase/app.js)  
> **Relevanz für KI:** Definiert die Authentifizierungs- und Autorisierungsarchitektur für alle drei Frontends (Vorstand-Portal, Mitglieder-App PWA und Vereins-Website), das entkoppelte RBAC-Berechtigungsmodell, die Session-Überwachung und die Ablösung alter Google-Sheet-Mechanismen.

---

## 1. Übersicht & Systemgrenzen

Das Modul **Logins & Benutzerverwaltung** regelt den gesamten Lebenszyklus von Benutzerkonten, Vorstandsrollen, Rechten und Live-Sitzungen im Vereinsportal der Sportschützen Muhen. Es bedient zwei klar getrennte Benutzergruppen:

```text
┌─────────────────────────────────────────────────────────────────────────────────────────────────┐
│                                 BENUTZER-AUTHENTIFIZIERUNG                                      │
├────────────────────────────────────────────────┬────────────────────────────────────────────────┤
│ 1. Vorstand & System-Administratoren           │ 2. Vereinsmitglieder (PWA & Website)           │
│    - Voller Zugriff auf Vorstandsportal        │    - Zugriff auf Schiessdaten, Standblatt, RSVP│
│    - Login: E-Mail + Passwort (mind. 12 Z.)    │    - Login: E-Mail + Passwort (mind. 8 Z.)     │
│    - Passwörter: GoTrue bcrypt + HIBP + TOTP   │    - Erstzugang/Reset: 6-stelliger Mail-Code   │
│    - Berechtigungen: Entkoppeltes RBAC Matrix  │    - Stammdatenquelle: public.members          │
└────────────────────────────────────────────────┴────────────────────────────────────────────────┘
```

* **Führendes System:** Supabase PostgreSQL & Supabase Auth (GoTrue) bilden die unumstössliche **Single Source of Truth** (Projekt-Richtlinie 2).  
* **Entkopplung:** Sämtliche Alt-Schnittstellen (Google Sheets `login_daten`, `app_login`, `login_sessions` sowie Apps-Script-Timer und Hashing-Skripte `API_Passwort_Hashing.js`) wurden vollständig stillgelegt. Stille Fallbacks sind strikt verboten (Projekt-Richtlinie 1).

---

## 2. Kern-Architektur & Das «Warum» hinter den Designentscheidungen

### 2.1 Warum GoTrue / bcrypt statt Google-Sheet SHA-256 Hashing?
* **Problem im Altsystem:** Im alten Google Sheet `login_daten` wurden Passwörter im Klartext erfasst. Ein Google Apps Script Job (`processSheetHashing`) berechnete daraus periodisch oder per Knopfdruck einen unsalted SHA-256-Hash in Spalte E. Dieser Ansatz war kryptografisch unsicher (Rainbow-Table-Angriffe) und fehleranfällig bei verzögerter Ausführung des Scripts.
* **Lösung & Warum:** Supabase Auth (GoTrue) setzt auf den Industriestandard **bcrypt** mit individuellem Salt und adaptiver Rundenanzahl. Passwörter werden bei der Registrierung / beim Ändern direkt über die GoTrue-Engine verschlüsselt und in der isolierten Systemtabelle `auth.users` persistiert. Das Portal und die Datenbank speichern **niemals** Klartextpasswörter.
* **Passwort-Reset & Magic Links:** GoTrue ermöglicht zudem sichere Passwort-Rücksetz-Links (`resetPasswordForEmail`) und Einmal-Anmelde-Links (Magic Links via `signInWithOtp`), die über den vereinsinternen SMTP-Server versendet und revisionssicher in `public.mail_logs` protokolliert werden.

### 2.2 Warum entkoppeltes RBAC (Rollen & Berechtigungen)?
* **Problem im Altsystem:** Berechtigungen waren im Code hart auf Rollennamen (`kassier`, `admin`, `vorstand`) verdrahtet. Wollte man dem Schützenmeister Zugriff auf Rechnungen oder dem Aktuar Zugriff auf das Inventar geben, musste Quellcode geändert werden.
* **Lösung & Warum:** Ein dreistufiges entkoppeltes Berechtigungsmodell:
  1. `public.user_roles`: Ordnet Benutzerkonten (`auth_user_id`) einer oder mehreren Rollen zu (`app_role` Enum: `admin`, `vorstand`, `kassier`, `aktuar`, `schuetzenmeister`, `vermieter`, `materialwart`, `member`).
  2. `public.role_permissions`: Ordnet jeder Rolle granulare Berechtigungs-Schlüssel zu (z.B. `vermietung.approve`, `finanzen.rechnungen`, `members.edit`).
  3. `public.has_permission(permission_key)`: Datenbankfunktion zur Durchsetzung in Row-Level-Security-Policies (RLS) und im Frontend zur Steuerung der Schreibzugriffe (`hasWriteAccess`).
* **Vorteil:** Organisationsänderungen (z.B. neue Aufgabenverteilung im Vorstand) erfordern null Code-Änderungen, sondern lediglich einen Klick in der interaktiven Matrix von Tab 4.

### 2.3 Warum Live-Sitzungen & Audit (`public.login_sessions`)?
* **Transparenz statt Blindflug:** Das Vorstandsteam arbeitet dezentral. Um inhaltliche Doppelarbeit (z.B. gleichzeitiges Bearbeiten derselben Rechnung oder Mietbuchung) zu vermeiden, sendet jedes geöffnete Vorstandsportal alle 60 Sekunden einen Heartbeat an die RPC-Funktion `public.ping_login_session()`.
* **Automatische Timeout-Bereinigung:** Sitzungen ohne Heartbeat innerhalb von 5 Minuten werden von PostgreSQL automatisch auf `is_online = false` gesetzt.
* **Audit-Sicherheit:** Dauer, IP-Adresse, Gerät/Browser und Anmeldezeitpunkt werden lückenlos protokolliert.

### 2.4 Warum Echtzeit-Bindung an `public.members` und optionale PersonNumber?
* **Admins mit und ohne Vereinsmitgliedschaft:** Ein Vorstandsmitglied (z.B. Aktuar, Kassier) ist in der Regel auch Vereinsmitglied in `public.members`. Seine PersonNumber verknüpft das Admin-Profil direkt mit den SSV-Stammdaten.
* **Externe Administratoren:** Ein externer Webmaster, IT-Beauftragter oder Treuhänder besitzt keine SSV-Lizenz und existiert nicht in `public.members`. Daher ist die Spalte `person_number` in `admin_profiles` zwingend **optional (`NULL`)**.
* **Mitglieder (PIN):** Vereinsmitglieder in Tab 2 werden direkt per Live-REST-Query aus `public.members` dargestellt. Ein manueller Datensync ist überflüssig.

---

## 3. Datenmodell (Kern-Tabellen & Relationen)

```mermaid
erDiagram
    auth_users ||--o| admin_profiles : "auth_user_id"
    auth_users ||--o{ user_roles : "user_id"
    members ||--o| admin_profiles : "person_number (optional FK)"
    members ||--o| auth_users : "auth_user_id (optional)"
    role_permissions }|--|| user_roles : "role (app_role)"
    auth_users ||--o{ login_sessions : "user_id (optional)"
    
    admin_profiles {
        uuid id PK
        uuid auth_user_id UK "FK -> auth.users.id"
        integer person_number FK "FK -> members.person_number (NULL erlaubt)"
        varchar username UK "z.B. danhu, b.augsburger"
        varchar display_name "z.B. Daniel Hunziker"
        varchar email "Login- und Kontaktadresse"
        varchar role_external "Vorstandsfunktion (z.B. Kassier)"
        boolean is_active "Aktiv-Flag"
        timestamptz last_login_at
        timestamptz created_at
        timestamptz updated_at
    }

    user_roles {
        uuid id PK
        uuid user_id FK "FK -> auth.users.id"
        app_role role "admin, vorstand, kassier, aktuar, etc."
    }

    role_permissions {
        app_role role PK
        varchar permission PK "z.B. vermietung.approve"
        text description
    }

    login_sessions {
        uuid id PK
        varchar session_id
        uuid user_id FK "FK -> auth.users.id"
        varchar username
        varchar role
        timestamptz login_time
        timestamptz last_seen
        integer duration_sec
        varchar ip_address
        text user_agent
        boolean is_online
    }

    members {
        integer person_number PK "SSV-Personennummer"
        varchar address_number "6-stelliger PIN für PWA"
        varchar first_name
        varchar last_name
        varchar primary_email
        boolean is_active
        uuid auth_user_id
    }
```

---

## 4. Die 4 Tabs der Benutzeroberfläche

| Tab | Bezeichnung | Datenquelle | Hauptfunktionen |
| :--- | :--- | :--- | :--- |
| **Tab 1** | **Vorstand & Admins** | `public.admin_profiles` & `public.user_roles` | Verwaltung von Vorstandskonten, Rollen, Vorstandsfunktionen, Verknüpfung mit Mitgliedern, Passwortvergabe, Versenden von GoTrue-Einladungsmails. |
| **Tab 2** | **Vereinsmitglieder (App-Zugang)** | `public.members` | Übersicht aller aktiven und berechtigten Passivmitglieder, E-Mail-Login-Status (`Konto aktiv` / `Noch nicht aktiviert` / `Keine E-Mail`) sowie Versand von Zugangs-Mails zur Passwort-Vergabe. |
| **Tab 3** | **Aktive Sitzungen & Audit** | `public.login_sessions` | Live-Präsenzanzeige (wer ist aktuell online?), KPI-Karten (Sitzungen gesamt, Aktive Vorstände online, Durchschnittsdauer), Sitzungs-Auditlog. |
| **Tab 4** | **Rollen & Berechtigungen** | `public.role_permissions` | Interaktives RBAC-Berechtigungsgrid mit Schaltern pro Rolle und Aktion, Live-Persistierung in PostgreSQL, Wildcard-Schutz für Admins. |

---

## 5. Authentifizierungs- & Autorisierungsabläufe

### 5.1 Vorstand-Login (`vorstand/js/auth.js`)
1. Der Benutzer gibt ausschliesslich seine registrierte **E-Mail-Adresse** und sein **Passwort (mind. 12 Zeichen)** ein. `admin_profiles.username` dient nur noch als internes Kürzel für Audit/Protokolle.
2. Client sendet die Anmeldung direkt via `supabase.auth.signInWithPassword({ email, password })` (ohne vorgelagerte Identifier-Auflösung). Bestehende Vorstandspasswörter unter 12 Zeichen erzwingen per Soft-Migration das sofortige Setzen eines neuen Passworts (`#recovery-password-modal`).
3. Bei Erfolg ermittelt `applyAuthenticatedUser()` die Rollen aus `public.user_roles`, prüft den TOTP-AAL2-Gatekeeper und initialisiert den Session-State (`portal_user`, `portal_role`, `portal_roles`).
4. `public.ping_login_session()` registriert die Sitzung in `public.login_sessions`.

### 5.2 Einheitliches E-Mail- & Passwort-Login (PWA & Website, Migration 150)
1. **Ausschliesslich E-Mail + Passwort:** In der PWA (`index.html` / `app.js`) und auf der Website (`intern.html` -> eigene Anmeldung; seit der 3-Domain-Architektur ist `localStorage` je Origin getrennt, ein automatischer Session-Übergang zu `app.sportschuetzen-muhen.ch` findet bewusst nicht statt, Anmeldung auf `app.` erfolgt separat) ist ausschliesslich die im Verein hinterlegte E-Mail-Adresse als Benutzername zulässig. Namens-, Lizenznummern- und 6-stellige PIN-Anmeldungen wurden vollständig entfernt (`verify_member_pin` und `resolve_login_identifier` sind gedroppt).
2. **Passwort-Richtlinie:** Mitglieder benötigen mindestens **8 Zeichen**, Vorstands- und Admin-Konten mindestens **12 Zeichen**. GoTrue prüft Passwörter zusätzlich serverseitig gegen geleakte Passwörter (`GOTRUE_PASSWORD_HIBP_ENABLED=true`).
3. **Erstzugang & Passwort vergessen (E-Mail-Code):** Der 6-stellige E-Mail-Code (`signInWithOtp` / `verifyOtp`) dient ausschliesslich zum Festlegen oder Zurücksetzen des Passworts (kein passwortloser Dauer-Login). Nach Verifikation des Codes erzwingt Schritt 4 (`#sso-step-set-password`) zwingend das Speichern eines neuen Passworts via `updateUser()`. Unbekannte E-Mail-Adressen erhalten generische Antworten ohne Account-Enumeration; der Trigger `enforce_known_member_or_admin_signup` blockiert Fremd-Registrierungen weiterhin serverseitig.
4. **Interne Hintergrund-Identifikatoren:** `public.members.address_number` (SSV-Lizenz-/Adressnummer) und `person_number` bleiben im Hintergrund für Mitglieder-Stammdaten, Resultate, RSVP, Push und GV-Dossier erhalten, werden aber im Login nicht mehr sichtbar oder als Geheimnis genutzt.

### 5.3 Passwort-Reset & Aktivierungs-Workflow
* **Ausstehendes Konto:** Wurde ein Admin neu angelegt, aber noch kein Passwort gesetzt, steht der Status auf *«Ausstehend»*.
* **Einladen-Button:** Ein Klick auf *«Einladen»* stösst `loginsSendInvite()` an. Dies ruft `supabase.auth.resetPasswordForEmail()` auf.
* **E-Mail-Zustellung:** Der Benutzer erhält eine E-Mail mit sicherem Einmal-Token. Beim Klick auf den Link öffnet sich das Vorstandsportal mit dem Passwort-Erstellungs-Modal (`#recovery-password-modal`).
* **Audit-Pflicht:** Jeder Linkversand wird mit Empfänger, Timestamp und Status automatisch in `public.mail_logs` protokolliert (Projekt-Richtlinie 2).

---

## 6. Fehleranalyse: Foreign Key Constraint Violation (`admin_profiles_person_number_fkey`)

### Ursache des Fehlers
Beim Erstellen eines neuen Admins trat der folgende Fehler auf:
```text
Fehler beim Speichern: insert or update on table "admin_profiles" violates foreign key constraint "admin_profiles_person_number_fkey"
```

* **Fachlicher Grund:** Die Tabelle `public.admin_profiles` besitzt eine Fremdschlüssel-Bedingung:  
  `FOREIGN KEY (person_number) REFERENCES members(person_number) ON DELETE SET NULL`.
* **Fehlerauslöser im Formular:**
  1. Das Eingabefeld `lf-personnumber` besass den irreführenden Platzhalter `placeholder="z.B. 123456"`.
  2. Tippte ein Anwender dort eine fiktive Nummer, eine PIN oder eine ungültige Mitgliedsnummer ein, die **nicht** in `public.members` existiert, verhinderte PostgreSQL das Speichern mit der genannten Fehlermeldung.
  3. Bei externen Admins (z.B. Webmaster, Treuhänder), die keine SSV-Mitglieder sind, muss das Feld zwingend `NULL` bleiben.
* **Architektonische Lösung:**
  1. **UI-Absicherung:** Klare Trennung im Modal zwischen *"Vereinsmitglied verknüpfen"* (übernimmt die echte `person_number` als feste Referenz) und *"Externer Admin (ohne Mitgliedschaft)"* (setzt `person_number` strikt auf `null`).
  2. **DB-Absicherung (`save_admin_profile` RPC):** Die SQL-Funktion prüft, ob `p_person_number` in `public.members` existiert. Falls nicht, wird der Wert automatisch auf `NULL` gesetzt, anstatt die Transaktion mit einer Constraint-Violation abstürzen zu lassen.

---

## 7. Passwort-Provisioning, Redirect-Routing & Modal-UX (Migration 26)

### 7.1 Direktes Passwort-Provisioning via PostgreSQL
* **Problem mit GoTrue `signUp`:** Supabase GoTrue verweigert bei bereits existierenden Konten das Ändern des Passworts über die clientseitige `signUp()`-Methode. Ein im Admin-Modal neu gesetztes oder korrigiertes Passwort wurde daher stillschweigend von GoTrue ignoriert.
* **Architektonische Lösung:** `public.save_admin_profile()` nimmt das optionale Passwort `p_password` direkt entgegen. PostgreSQL erzeugt bei Neu- und Bestandskonten mit `crypt(p_password, gen_salt('bf', 10))` sofort den validen bcrypt-Hash in `auth.users` und setzt `email_confirmed_at = now()`. Der Admin-Zugang ist damit unmittelbar einsatzbereit.

### 7.2 Dynamische Redirect-URLs & Root-App Forwarder
* **Problem:** Einladungs- und Aktivierungslinks führten standardmässig zur Root-URL (`https://sportschuetzen-muhen.ch` bzw. `https://sps-b55.pages.dev/`), wo kein Passwort-Recovery-Dialog existiert.
* **Lösung:**
  1. `loginsSendInvite()` und `signInWithOtp()` übergeben dynamisch `window.location.origin + window.location.pathname` (Vorstandsportal-URL).
  2. Die Root-[`index.html`](file:///c:/Users/danhu/.gemini/antigravity/scratch/migration%20supabase/index.html) leitet eingehende Auth-Tokens (`#access_token=...`, `type=recovery`, `type=signup`, `type=invite`) automatisch nahtlos an `/vorstand/index.html` weiter.
  3. `vorstand/js/auth.js` öffnet bei allen drei Tokentypen sofort das Modal `#recovery-password-modal`.

### 7.3 Modal-UX bei Magic-Links
* Nach erfolgreichem Absenden des Anmelde-Links wechselt der Schliessen-Button von *«Abbrechen»* auf einen prominenten blauen **«OK»**-Button (`btn-primary`), um Fehlinterpretationen bezüglich des Abbruchs des Versands auszuschliessen.

---

## 8. Härtung: pgcrypto Search-Path & Rollen-Button Hover UX (Migration 27)

### 8.1 Behebung von `gen_salt(unknown, integer) does not exist`
* **Problem:** In PostgreSQL liegt die Erweiterung `pgcrypto` standardmässig im Schema `extensions`. War die RPC-Funktion `public.save_admin_profile` mit `SET search_path = public, auth, pg_temp` deklariert, schlug der Aufruf von `gen_salt()` und `crypt()` mit der Meldung `function gen_salt(unknown, integer) does not exist` fehl, sobald ein Passwort übergeben wurde.
* **Lösung (Migration 27):** 
  1. `SET search_path = public, auth, extensions, pg_temp;`
  2. Funktionsaufrufe schema-qualifiziert absichern: `extensions.crypt(trim(p_password), extensions.gen_salt('bf', 10))`.

### 8.2 Rollen-Button Hover UX im Admin-Modal
* **Problem:** Inaktive Rollen-Chips besassen die Klasse `.bg-white`. Da Bootstrap 5 für `.bg-white` die Deklaration `background-color: #fff !important` setzt und beim Hovern auf `.btn-outline-*` die Textfarbe auf Weiss wechselt (`color: #fff`), wurde der Buttontext weiss auf weissem Grund und verschwand optisch.
* **Lösung:** Entfernen von `bg-white` zugunsten nativer Bootstrap-Outline-Hover-Effekte und dynamischer Kontrastanpassung (`text-dark` bei `warning`/`info`, `text-white` bei dunklen Rollenfarben).

### 8.3 Deaktivierung von Browser-Passwort-Autofill im Admin-Modal
* Das Passwortfeld `#lf-passwort` wurde mit `autocomplete="new-password"` versehen und wird beim Öffnen eines bestehenden Profils explizit auf `''` zurückgesetzt, damit Browser-Passwortmanager nicht versehentlich das Admin-Passwort des aktuell eingeloggten Benutzers eintragen.

---

## 9. Universelles Mitglieder-SSO & Vorstand-Gatekeeper (Migration 46)

### 9.1 Passwortloses Universal-SSO (Magic Link & 6-stelliger OTP-Code)
* **Ablauf:** Vereinsmitglieder können sich in der Web-App und auf der Website passwortlos via E-Mail anmelden. Die RPC `resolve_login_identifier` löst Name, SSV-Nummer oder E-Mail serverseitig auf. Supabase versendet eine E-Mail mit 1-Klick-Link und 6-stelligem Zahlencode.
* **Passivmitglieder-Zulassung (Migration 100):** `resolve_login_identifier` lässt neben `is_active = true` auch lebende Passivmitglieder (`is_passive = true`, `deceased = false`) ohne verstrichenes Austrittsdatum (`club_exit_date IS NULL` oder in der Zukunft) zu. Damit bleiben Passivmitglieder auch dann anmeldefähig, wenn ein SSV-Export `is_active = false` liefert, während Verstorbene und Ausgetretene gesperrt bleiben.
* **Inline-Code-Verifikation:** Der 6-stellige Code kann direkt im Modal via `supabase.auth.verifyOtp()` eingegeben werden, ohne dass das mobile Gerät die aktuelle Seite verlassen muss.
* **Session-Dauer & Persistenz:** Die Sitzung wird für 60 Tage im Browser persistiert und synchronisiert automatisch zwischen Web-App (`sportschuetzen_user`) und Website (`sm_member_session`).

### 9.2 Strikter Vorstand-Gatekeeper (`vorstand/js/auth.js`)
* **Schutz vor unbefugtem Zugang:** Meldet sich ein reguläres Vereinsmitglied mit der Rolle `member` (ohne Eintrag in `admin_profiles` oder ohne Vorstandsränge) an oder ruft `/vorstand/` auf, verweigert der Gatekeeper in `applyAuthenticatedUser()` den Zutritt sofort, löscht lokale Vorstands-Tokens und leitet zur Mitglieder-App weiter.
* **Server-Schutz:** Sämtliche Vorstands-Tabellen (`invoices`, `accounting_journal`, `rental_requests` etc.) bleiben durch PostgreSQL Row-Level-Security (RLS) serverseitig für reine `member`-Rollen blockiert.

### 9.3 Deutsche E-Mail-Templates (HTML) & GoTrue Mailer-Konfiguration (CT 117)
* **Vereins-Branding & Sprachstandard:** Alle durch Supabase Auth (GoTrue) ausgelösten System-E-Mails (Magic Link / OTP-Token, E-Mail-Bestätigung, Passwort-Reset, Benutzereinladung) nutzen deutsche HTML-Vorlagen mit offiziellem Vereins-Header und -Footer.
* **Storage-Integration:** Die Vorlagen (`magic-link.html`, `confirmation.html`, `recovery.html`, `invite.html`) sind im öffentlichen Storage-Bucket `email-templates` hinterlegt und werden intern direkt über `http://storage:5000/object/public/email-templates/` vom Auth-Container geladen.
* **Konfiguration:** Absendername `SMTP_SENDER_NAME="Sportschützen Muhen"`, Produktiv-SMTP über Infomaniak (`mail.infomaniak.com`, Absender `info@sportschuetzen-muhen.ch`, GoTrue Port `587` STARTTLS, Edge Functions Port `465` SSL/TLS), deutsche Betreffzeilen (`GOTRUE_MAILER_SUBJECTS_*`) und Host-Whitelist (`GOTRUE_MAILER_EXTERNAL_HOSTS`) sind in `.env` und `docker-compose.yml` verbindlich deklariert. Das Audit-Log `log_auth_mail_event()` protokolliert auth-bezogene Mails unter `info@sportschuetzen-muhen.ch`.

### 9.4 Resilienz des Logins-Moduls & Stammdaten-Laden der Web-App
* **Logins-Modul im Portal:** Die Einbindung von `vorstand/js/logins/logins-events.js` in `vorstand/index.html` stellt sicher, dass `loadLoginsData()` und sämtliche Modal- und Tab-Handler für Vorstandsmitglieder mit Rolle `admin` fehlerfrei geladen und gerendert werden.
* **Stammdaten in Web-App (`app.js`):** `loadMembersFromSupabase()` fragt gezielt die tatsächlichen Spalten von `public.members` (`person_number, address_number, first_name, last_name, is_active`) mit Filter `is_active=eq.true` ab, sodass das Login-Dropdown sofort mit allen aktiven Vereinsmitgliedern befüllt wird.
* **Dropdown- & PIN-Härtung (`app.js`):** Das Login-Dropdown hinterlegt als Options-Wert primär die numerische `person_number`. Die PIN-Prüfung validiert zuerst direkt im speicherresidenten Cache `allUsers` und trennt bei Live-REST-Abfragen strikt zwischen rein numerischen Identifikatoren (`person_number`/`address_number`) und Text-Namen (`first_name`/`last_name`), um PostgreSQL-Syntaxfehler (`invalid input syntax for type integer`) zu verhindern. Zudem gleicht die SSO-Verifikation die Sitzung vorrangig mit dem selektierten Mitglied ab, falls mehrere Testkonten dieselbe E-Mail teilen.
* **PWA & Hosting Harmonisierung:** Veraltete statische GitHub-Pages-Pfade (`/sportschuetzen/manifest.json`, ServiceWorker Scope) wurden für Cloudflare Pages (`sps-b55.pages.dev`) dynamisiert und Querverweise in der Vereins-Website auf die aktive PWA-URL aktualisiert.

### 9.5 Test-Personas & Bereinigungs-Abschluss (Migrationen 47 & 99)
* **Historische Test-Personen für End-to-End Testing (Migration 47):**
  * `1073722` (Daniel Hunziker): Reales Vereinsmitglied (`member`).
  * `9999999` (Dan Admin), `8888888` (Dan Vorstand), `7777777` (Dan Kassier): Dienten als dedizierte Rollen-Testkonten während der SSO- und RBAC-Härtung.
* **Bereinigung & Produktiv-Standard (Migration 99):**
  * Die Test-Personen `7777777` (Dan Kassier) und `8888888` (Dan Vorstand) sowie deren Auth-Konten (`dan.hunziker@outlook.com`, `dan.hunziker@bluewin.ch`) wurden restlos aus der Datenbank entfernt.
  * Das Schein-Mitglied `9999999` (Dan Admin) wurde aus `public.members` und allen Fachmodulen gelöscht.
  * Das Konto `admin` (`dan.hunziker@me.com`) in `public.admin_profiles` wird als reiner technischer System-Administrator ohne Vereinsmitglieder-Referenz geführt (`person_number = NULL`). Es verfügt über uneingeschränkte Superuser-Rechte (`admin`, `vorstand`) und bleibt für Vorstands-Logins verbindlich aktiv.
* **Passwort-Rotation vor Go-Live:** Sämtliche historischen Test-Passwörter aus der Entwicklungsphase wurden vor dem Go-Live in `auth.users` auf CT 117 rotiert und die zugehörigen Seed-Migrationen aus dem öffentlichen Git-Tracking entfernt.
* **Rollen-Merge & Admin-Priorisierung (`vorstand/js/auth.js`):** `applyAuthenticatedUser()` führt Rollen aus `user_roles`, JWT und `admin_profiles.role_external` zusammen. Besitzt ein Benutzer die Rolle `admin`, wird diese zwingend an Position 1 gesetzt, sodass administrative Schutzprüfungen (`data-roles="admin"`) stets positiv ausfallen.
* **Erweiterte Identifikator-Auflösung (`resolve_login_identifier`):** Prüft in `admin_profiles` neben `username` und `email` auch `display_name` und `person_number`. Ist `person_number IS NULL`, wird der System-Admin direkt ohne Mitgliederverknüpfung authentifiziert.

### 9.6 Vorstands-Routing bei E-Mail-Bestätigung (Magic Link & Passwort-Reset)
* **Zielgerichteter Redirect-Kontrakt:** Bei Anforderung eines Magic Links (`signInWithOtp`) oder Passwort-Resets (`resetPasswordForEmail`) aus dem Vorstandsportal wird `redirectTo` explizit auf `.../vorstand/index.html?portal=vorstand` gesetzt, um unkontrollierte Redirects auf das Web-App-Stammverzeichnis zu verhindern.
* **Gatekeeper in `index.html` & `app.js`:** Trifft ein Vorstands-Token oder der Parameter `portal=vorstand` im Stammverzeichnis ein, leiten der `<head>`-Gatekeeper sowie `initLogin()` in `app.js` die Sitzung unter Beibehaltung von Search- und Hash-Parametern unmittelbar an `vorstand/index.html` weiter. Zudem erhalten eingeloggte Vorstandsmitglieder in der Web-App einen Schnellzugriffs-Button «👑 Vorstand».
* **E-Mail-Branding:** Der Subtitle der GoTrue HTML-Templates (`magic-link.html`, `recovery.html`) lautet einheitlich «Vereins- & Vorstandsportal».

---

## 10. RBAC-Durchsetzung (Pilot & Evolution)

Die Durchsetzung der Berechtigungsmatrix (`public.role_permissions`) startete mit der Pilot-Phase (Migration 48) für Navigation/Kacheln und Rechnungswesen und wurde mit Migration 49 auf das vollständige, einheitliche Modell erweitert.

---

## 11. Einheitliches «View & Manage»-Berechtigungsmodell (Migration 49)

### 11.1 Symmetrisches 2-Stufen-Prinzip
Jedes der 21 Fachmodule im Vereinsportal verfügt in der Berechtigungsmatrix über exakt zwei Schalter:
1. **`<modul>.view` (👁️ Einsehen):** Schaltet Dashboard-Kachel und Sidebar-Navigation frei (Read-Only). Daten werden geladen und angezeigt. Mutationsbuttons sind ausgeblendet oder deaktiviert (`.write-protected`).
2. **`<modul>.manage` (✏️ Verwalten):** Schaltet Schreib- und Aktionsfunktionen frei (Speichern, Löschen, Mutieren, Exportieren, Rechnungsstellung etc.) und autorisiert Schreibvorgänge in der PostgreSQL-Datenbank.
*(Wer `manage` besitzt, hat automatisch auch Einsicht in die Kachel und die Tabellen).*

**Integration `Logins & Rollen` (Migration 60):** Wurde für Ausfallsicherheit (Stellvertretung des Administrators) in das Matrix-Modell aufgenommen:
* `logins.view`: Ermöglicht Read-Only Einsicht in Benutzerlisten, PINs und Sessions.
* `logins.manage`: Berechtigt zur Erstellung von Benutzern, Passwort-Provisioning und zur Steuerung der Berechtigungsmatrix (`toggle_role_permission`).
* Die System-Rolle `admin` behält weiterhin globalen Vollzugriff (`*`).

### 11.2 Die 21 Module & Berechtigungsschlüssel
1. `inventar`: `inventar.view` / `inventar.manage`
2. `termine`: `termine.view` / `termine.manage`
3. `system-mails`: `system-mails.view` / `system-mails.manage`
4. `anlaesse`: `anlaesse.view` / `anlaesse.manage`
5. `umfragen`: `umfragen.view` / `umfragen.manage`
6. `manager`: `manager.view` / `manager.manage`
7. `resultate`: `resultate.view` / `resultate.manage`
8. `vermietung`: `vermietung.view` / `vermietung.manage`
9. `jahresmeisterschaft`: `jahresmeisterschaft.view` / `jahresmeisterschaft.manage`
10. `mail`: `mail.view` / `mail.manage`
11. `jahresbeitrag`: `jahresbeitrag.view` / `jahresbeitrag.manage`
12. `rechnungen`: `rechnungen.view` / `rechnungen.manage`
13. `dokumente`: `dokumente.view` / `dokumente.manage`
14. `buchhaltung`: `buchhaltung.view` / `buchhaltung.manage`
15. `members`: `members.view` / `members.manage`
16. `gv`: `gv.view` / `gv.manage`
17. `archiv`: `archiv.view` / `archiv.manage`
18. `meeting`: `meeting.view` / `meeting.manage`
19. `news`: `news.view` / `news.manage`
20. `galerie`: `galerie.view` / `galerie.manage`
21. `logins`: `logins.view` / `logins.manage` (Logins & Rollenverwaltung)

### 11.3 Datenbank-Absicherung (RLS)
* **SELECT Policy:** `(SELECT public.rbac_allows(ARRAY['<modul>.view', '<modul>.manage']))`
* **WRITE Policy (ALL):** `(SELECT public.rbac_allows(ARRAY['<modul>.manage']))`
* **Öffentliche Anon-Zugriffe:** Bleiben unberührt für Website-Funktionen (öffentlicher Kalender auf `termine`, Buchungsanfragen auf `rental_requests`, öffentliche Umfragen auf `poll_events` / `poll_responses`).
* **Rechnungswesen-RLS:** Auslösende Fachmodule (`vermietung.manage`, `inventar.manage`, `jahresbeitrag.manage`, `buchhaltung.manage`, `rechnungen.manage`) besitzen verifizierte Schreibberechtigung auf `invoices`, `invoice_positions`, `invoice_payments`, `external_contacts`.

### 11.4 Frontend-Absicherung
* `window.Perms.VIEW_ACCESS` steuert Kacheln und Sidebar-Links über `['<modul>.view', '<modul>.manage']`.
* `hasWriteAccess(modul)` prüft dynamisch `Perms.has('<modul>.manage')`.
* Manuelle Rollenabfragen (`['admin', 'kassier', ...].includes(r)`) in allen Modulen (`mitglieder`, `jahresbeitrag`, `buchhaltung` etc.) wurden vollständig auf `hasWriteAccess(...)` harmonisiert.

### 11.5 Standard-Regel für zukünftige Module
Wird ein neues Fachmodul zum Vereinsportal hinzugefügt, wird dieses **automatisch ohne gesonderte Aufforderung** mit den beiden Schlüsseln `<modul>.view` und `<modul>.manage` in `RBAC_MODULES` (`logins-core.js`), `VIEW_ACCESS` (`permissions.js`), `MODULE_MANAGE_PERMS` (`main.js`) und den entsprechenden RLS-Policies in PostgreSQL integriert.

### 11.6 Harmonisierung des Speicherns & Frontend-Schreibschutz
* **Harmonisiertes Speichern:** Veraltete statische Google Sheets Speichern-Buttons oben rechts im View-Header (index.html) wurden entfernt. Speichern erfolgt fachbereichsbezogen:
  - **Transaktionale Module** (rechnungen, mitglieder, vermietung, buchhaltung): Speichern direkt im Erfassungs-/Mutations-Modal mit Validierung.
  - **Tabellarische Gitter/Contests** (termine, resultate, manager, jahresmeisterschaft): Modul-interner Speichern-Button in der Tabellen-Toolbar mit Dirty-Tracking.
* **Dualer Frontend-Schreibschutz:**
  1. applyModuleWriteProtection(targetView, canWrite) blendet automatisch alle .write-protected Aktionsbuttons aus bzw. sperrt Formularfelder - sowohl beim View-Wechsel (navTo) als auch nach Abschluss asynchroner Laderoutinen (loadPromise).
  2. Modul-interne Renderer (z.B. resultate-ui.js, manager-ui.js, buchhaltung-ui.js, anlaesse.js, mitglieder-list.js) evaluieren hasWriteAccess(modul) und unterbinden Mutations-Buttons, Drag-and-Drop-Zuweisungen und Inline-Edits bereits auf Komponentenebene.

---

## 12. Eigenes Profil & Absenderverwaltung (Migration 59)

* **Persönliche Profilpflege für alle Benutzer:** Jedes Vorstandsmitglied und der Administrator können über das Profil-Modal (`#my-profile-modal`, erreichbar über den Klick auf den Benutzernamen oben links oder die Schaltfläche «Mein Profil & Absender» in der Sidebar) die eigenen Kontaktdaten (Anzeigename, Vorstandsfunktion, Anschrift mit Strasse/PLZ/Ort, Mobiltelefon, E-Mail und Verknüpfung zur SSV-Mitgliedsnummer) einsehen und bearbeiten.
* **Sichere Persistierung via PostgreSQL RPC:** Das Speichern erfolgt direkt in `public.admin_profiles` über die RPC-Funktion `public.update_my_profile()`, serverseitig strikt abgesichert durch `auth.uid() = auth_user_id` (kein unbefugter Schreibzugriff auf fremde Profile).
* **Zentrale Absenderquelle für Rechnungen & Dokumente:** Die gepflegten Profilwerte werden beim Login und nach Profilaktualisierungen im Frontend in `localStorage` hinterlegt (`portal_strasse`, `portal_plz`, `portal_ort`, `portal_telefon`) und fungieren als lückenlose Datenbasis für `rnGetLoggedInSender()`, das Rechnungs-Absender-Dropdown (`#rnm-sender-select`) und die PDF-Generierung (`generate-pdf`).

---

## 13. PWA-Login: Historische Hinweise (Migration 70 — abgelöst durch Migration 150)

* **Hinweis (Stand November 2026):** Die damalige `anon`-Lese-Policy auf `public.members` sowie das Namens-/PIN-Login wurden im Zuge der Sicherheits-Härtung (Migrationen 141–143) und der Umstellung auf E-Mail + Passwort (Migration 150) vollständig abgelöst. `anon` besitzt keinen direkten Lesezugriff auf `public.members`.

---

## 14. Härtung: Admin-Provisioning & `auth.identities` (Migration 85)

* **`provider_id` Not-Null-Constraint in `auth.identities`:** Beim Anlegen neuer Benutzer über `public.save_admin_profile()` verlangt die aktuelle GoTrue-Schema-Definition der Tabelle `auth.identities` zwingend den Primärschlüssel des Identitäts-Providers (`provider_id text NOT NULL`). Migration 85 übergibt `provider_id = v_auth_uid::text` und fängt bestehende Datensätze über `ON CONFLICT (provider_id, provider) DO UPDATE` transparent ab.
* **Bereinigung von Funktions-Überladungen:** Die veraltete 6-Parameter-Funktion ohne Passwort-Provisioning wurde bereinigt (`DROP FUNCTION`), sodass Aufrufe im PostgreSQL-Katalog eindeutig signiert sind.

---

## 15. Harmonisierung der Vorstandsrollen: Jungschützenleiter (Migration 86)

* **Rollenwechsel Materialwart -> Jungschützenleiter:** Die Rolle `materialwart` wurde im RBAC-System und der Benutzeroberfläche zur offiziellen Vorstandsfunktion `jungschuetzenleiter` harmonisiert.
* **Reihenfolge & UX-Standard:** In der Berechtigungsmatrix sowie im Rollen-Container des Admin-Modals folgt `jungschuetzenleiter` direkt auf `schuetzenmeister`. Die Vermietungs-Rolle `vermieter` schliesst die Liste ganz rechts ab.
* **DB-Schema & Migration:** Der PostgreSQL-Enum `public.app_role` wurde um `jungschuetzenleiter` erweitert. Sämtliche Berechtigungen (`public.role_permissions`) und bestehenden Benutzerzuordnungen (`public.user_roles`) wurden nahtlos migriert.

---

## 16. Harmonisierung der RLS-Policies auf `user_roles` (Migration 87)

* **Entkopplung vom starren `auth.has_role('vorstand')`:** Zuvor konnten Vorstandsmitglieder mit Fachrollen (z.B. `aktuar` ohne zusätzliche Zuweisung von `vorstand`) die Rollen anderer Portal-Benutzer nicht abfragen, da die alte Policy `user_roles_read_own` nur `admin` und `vorstand` berechtigte.
* **RBAC «View & Manage»-Standard (Projekt-Richtlinie 7):** Die Lese-Policy `user_roles_read_policy` autorisiert nun transparent alle Benutzer mit `logins.view` oder `logins.manage` via `public.rbac_allows(...)`. Dadurch sehen alle zur Logins-Einsicht berechtigten Vorstandsmitglieder konsistent die tatsächlichen Rollen aller Benutzer.

---

## 17. Härtung: Umbenennung von Benutzernamen & Unique-Constraint-Schutz (Migration 88)

* **Problem (`admin_profiles_auth_user_id_key`):** Wurde ein bestehendes Admin-Profil umbenannt (z.B. Benutzername von `danhu` auf `d.hunziker`), griff die alte `ON CONFLICT (username)`-Klausel der RPC `public.save_admin_profile` nicht, da der neue Benutzername noch nicht existierte. PostgreSQL versuchte einen `INSERT` mit der bestehenden `auth_user_id`, was eine `duplicate key value violates unique constraint "admin_profiles_auth_user_id_key"` auslöste.
* **Architektonische Lösung:** 
  1. `public.save_admin_profile` nimmt neu den optionalen Parameter `p_admin_id UUID DEFAULT NULL` entgegen und unterscheidet strikt zwischen UPDATE (bestehendes Profil mutieren / umbenennen) und INSERT (Neuanlage).
---

## 18. Modul Push-Mitteilungen & RBAC-Integration (Migration 95)

* **Eigenständiges Cockpit & «View & Manage» Kontrakt (Richtlinie 7):**
  * `push.view`: Kachel auf dem Dashboard und Menüpunkt in der Seitenleiste freischalten, Abonnenten-Statistik, Reichweite und Versand-Historie einsehen.
  * `push.manage`: Push-Mitteilungen verfassen, sofort versenden und OneSignal REST API-Einstellungen mutieren.
  * Rollenberechtigungen sind in `public.role_permissions`, `RBAC_MODULES` (`logins-core.js`), `Perms.VIEW_ACCESS` (`permissions.js`) und `MODULE_MANAGE_PERMS` (`main.js`) registriert.
* **OneSignal Edge Function (`send-push-notification`):**
  * Der Versand erfolgt serverseitig über die Edge Function auf Proxmox CT 117 gegen die aktive App `Sportschuetzen_Muhen` (`fe30b2b7-1dcb-43e9-8e39-b1870d1a6815`, Details in `docs/PUSH_MITTEILUNGEN.md`). Der OneSignal REST API Key wird sicher aus `public.system_app_configs` bezogen (kein Secret im Client) und mit `Authorization: Key ...` gesendet.
  * Gruppenfilter nutzen die 6 kostenlosen OneSignal-Tags (`personenkreis` = `aktiv` | `passiv`, `is_board` = `true`, oder `Total Subscriptions` für alle); der Einzelversand adressiert direkt die 6-stellige `External ID` via `include_aliases.external_id` + `target_channel: "push"`.
  * Ist noch kein API Key hinterlegt, greift automatisch ein sicherer Simulationsmodus mit Audit-Eintrag in `public.push_notifications`.
* **Geräte- & Abonnenten-Tracking (`public.push_subscriptions`):**
  * Bei Aktivierung oder Start der App synchronisieren Mitglieder und Vorstandsmitglieder ihren Berechtigungsstatus und Gerätetyp (iOS, Android, Desktop) atomar in die Datenbank.
  * Die RPC `public.get_push_audience_stats()` aggregiert die Reichweite in Echtzeit nach Personenkreis für das Vorstandscockpit.

---

## 19. Sicherheits-Härtung vor Go-Live: Auth-Signup-Gatekeeper & Privilege-Escalation-Schutz (Migrationen 140–142)

* **Datenbank-Gatekeeper gegen Fremd-Registrierungen (`enforce_known_member_or_admin_signup`):** Ein `BEFORE INSERT`-Trigger auf `auth.users` blockiert Selbst-Registrierungen (`/auth/v1/signup` und `/auth/v1/otp`) für E-Mail-Adressen, die weder in `public.members` (aktive oder berechtigte Passivmitglieder) noch in `public.admin_profiles` (`is_active = true`) hinterlegt sind.
* **Schutz vor vertikaler Rechteausweitung (Privilege Escalation):** `handle_auth_user_sync()` und `sync_member_auth_session()` überschreiben oder ergänzen bestehende Vorstandsrollen in `public.user_roles` nicht mehr pauschal um `'vorstand'` oder `role_external` und vergeben niemals automatisch die Rolle `'admin'`. Direkte Tabellen-Mutationen auf `public.admin_profiles` sind auf `logins.manage` / `admin` beschränkt, während eigene Absenderdaten kontrolliert über die gehärtete RPC `public.update_my_profile()` gepflegt werden.
* **Auth-Hook-Isolierung & Rate-Limiting:** `public.custom_access_token_hook(jsonb)` ist ausschliesslich für `supabase_auth_admin`, `postgres` und `service_role` ausführbar (`REVOKE EXECUTE FROM PUBLIC, anon, authenticated`). Die Login-RPCs `verify_member_pin` und `resolve_login_identifier` sind über `public.auth_rate_limits` gegen Brute-Force- und Enumerations-Angriffe geschützt.

### 19.1 Ergänzende Härtung nach Sicherheitsprüfung `SP-2026-002` (Migration 143)

* **Reine DB-RBAC & sofortiger Rechteentzug:** `auth.has_role()`, `auth.has_any_permission()`, `public.rbac_allows()` und `public.my_permissions()` prüfen ausschliesslich live gegen `public.user_roles`, `public.role_permissions` und `public.is_deactivated_admin()` (kein veralteter JWT-`app_metadata`-OR-Cache mehr); `sync_member_auth_session()` vergibt keine entzogenen Vorstandsrollen mehr neu.
* **Identitäts- & PIN-Absicherung:** `current_member_person_number()` und `sync_member_auth_session()` ignorieren das benutzerbeschreibbare `raw_user_meta_data` vollständig; `resolve_login_identifier()` liefert keine `person_number` mehr zurück und weist 1–7-stellige Zahlen ab, und `verify_member_pin()` akzeptiert ausschliesslich die 6-stellige `address_number` (kein `person_number`-Fallback).
* **Schutz der Superuser-Grenze & globales IP-Rate-Limit:** `logins.manage` kann weder die Rolle `admin` noch den Wildcard `'*'` vergeben oder bestehende Superuser-Konten verändern (`save_admin_profile`, `delete_admin_profile`, `toggle_role_permission`, `user_roles_write_policy`); `check_auth_rate_limit()` ergänzt ein globales IP-Limit mit 24h-Cleanup, und `enforce_known_member_or_admin_signup()` sperrt anonyme `pin_*`-Signups.

### 19.2 Ergänzende Frontend- & Shared-Device-Härtung nach `SP-2026-003` (`2026-11-24`)

* **Vollständiges Shared-Device-Logout-Clearing (`SEC-028`):** Beim Abmelden in `vorstand/js/auth.js`, `app.js` und `sportschuetzen-website/frontend/js/auth-session.js` werden nun sämtliche `localStorage`-Einträge aller drei Portale (`sportschuetzen_user`, `sm_member_session`, `portal_*`, `sb-*`, `archiv_ai_*`, `mr_*`, `bh_*`) sowie `sessionStorage` vollständig geleert und `await OneSignal.logout()` (mit Offline-Timeout) vor dem Neuladen abgewartet. Dadurch wird das stille Auto-Re-Login via verbliebener PIN auf gemeinsam genutzten iPads zuverlässig unterbunden.
* **Ablösung des `?auth_session=`-URL-Tickets (`SEC-027`):** `app.js` hängt bei Weiterleitungen kein Base64-Ticket (und keine PIN) mehr an die URL an, und `auth-session.js` verwirft allfällige alte `?auth_session=`-Parameter ohne Parsing oder Speicherung; die Anmeldung über alle Portale hinweg stützt sich ausschliesslich auf die verifizierte Same-Origin Supabase-GoTrue-Session.

### 19.3 TOTP-2FA, Session-Timeouts & gezieltes MFA-Recovery (Paket 3B / `SEC-037`, `2026-11-24`)

* **GoTrue-Härtung auf CT 117 (`supabase/gotrue:v2.196.0`):** `GOTRUE_EXTERNAL_PHONE_ENABLED=false`, `GOTRUE_SMS_AUTOCONFIRM=false`, Bereinigung von `GOTRUE_URI_ALLOW_LIST` (beide `http://localhost:*`-Einträge entfernt), globale Session-Timeouts (`GOTRUE_SESSIONS_TIMEBOX=336h`, `GOTRUE_SESSIONS_INACTIVITY_TIMEOUT=168h`) sowie Aktivierung von TOTP-2FA (`GOTRUE_MFA_TOTP_ENROLL_ENABLED=true`, `GOTRUE_MFA_TOTP_VERIFY_ENABLED=true`, `GOTRUE_MFA_MAX_ENROLLED_FACTORS=5`).
* **Vorstandsportal AAL2-Gatekeeper & Idle-Auto-Logout (`vorstand/js/auth.js`):** Konten mit eingerichtetem TOTP-Faktor können jederzeit im Profil-Modal (`#my-profile-modal`, Opt-in) 2FA aktivieren oder deaktivieren. Sobald ein Faktor aktiv ist, verlangt `applyAuthenticatedUser()` zwingend die Code-Verifikation (`#mfa-verify-modal`, `aal2`) vor `showApp()`. Zusätzlich läuft ausschliesslich im Vorstandsportal ein Inaktivitäts-Timeout von `90 Minuten` (mit deutlichem Warn-Banner `2 Minuten` vor Ablauf).
* **Auth-Lock-Entkopplung & Logout-Resilienz (`vorstand/js/auth.js`, `sportschuetzen-website/frontend/js/auth-session.js`):** Da `@supabase/supabase-js@2.49.4` bei `onAuthStateChange` den exklusiven Web-Lock bis zum Abschluss der Subscriber-Callbacks hält, werden alle `onAuthStateChange`-Folgeabfragen per `setTimeout(..., 0)` aus dem Listener entkoppelt und in `applyAuthenticatedUser()` über ein In-Flight-Guard dedupliziert. Zusätzlich ist `supa.auth.signOut()` beim Abmelden und bei MFA-Abbruch mit einem `2500 ms`-Timeout abgesichert, sodass das lokale Session-Clearing und Neuladen auch bei blockiertem Netzwerk oder Lock stets zuverlässig greifen.
* **Verbindliches 3-Schritt-Runbook für gezieltes MFA-Recovery auf CT 117 (kein pauschales Löschen aller Faktoren):**
  1. **Kontrolle vor Eingriff (Read-only):** Zuerst betroffenen Benutzer und Faktor eindeutig prüfen:
     ```sql
     SELECT u.id AS user_id, u.email, f.id AS factor_id, f.factor_type, f.status, f.friendly_name, f.created_at, f.last_challenged_at
     FROM auth.users u
     JOIN auth.mfa_factors f ON f.user_id = u.id
     WHERE u.email = '<betroffene_email>';
     ```
  2. **Gezieltes Löschen genau eines verifizierten TOTP-Faktors (in Transaktion mit Kontrolle):**
     ```sql
     BEGIN;
     DELETE FROM auth.mfa_factors
     WHERE id = '<gepruefte_factor_uuid>'
       AND user_id = '<gepruefte_user_uuid>'
       AND factor_type = 'totp'
     RETURNING id, user_id, factor_type, friendly_name;
     -- Nur COMMIT ausführen, wenn exakt 1 erwartete Zeile angezeigt wird!
     COMMIT;
     ```
  3. **Nachkontrolle & Neu-Einrichtung:** Verbleibende Faktoren prüfen, Vorgang dokumentieren und bei der nächsten Anmeldung direkt wieder einen TOTP-Faktor im Profil-Modal einrichten.

---

## 20. Ablösung von PIN- & Namens-Login auf E-Mail + Passwort (Migration 150, `2026-11-29`)

* **Einheitliche Authentifizierung über alle Plattformen:** PWA (`index.html`, `app.js`), Website (`sportschuetzen-website/frontend/intern.html` -> SSO-Weiterleitung) und Vorstandsportal (`vorstand/index.html`, `vorstand/js/auth.js`) akzeptieren als Benutzername ausschliesslich die **E-Mail-Adresse** und als Geheimnis ein reguläres **Passwort** (Mitglieder mind. **8 Zeichen**, Vorstand/Admin mind. **12 Zeichen**).
* **Entfernung von PIN & Identifier-Auflösung:** Die RPCs `public.verify_member_pin(text, text)` und `public.resolve_login_identifier(text)` sowie alle synthetischen `pin_<pn>@pin.sportschuetzen-muhen.local`-Konten inkl. Sessions wurden entfernt (`Migration 150`). `public.members.address_number` bleibt ausschliesslich als internes SSV-Stammdatum (Mitglieder, Resultate, GV) erhalten; `public.admin_profiles.username` bleibt als internes Audit-Kürzel bestehen.
* **GoTrue-Härtung & Konto-Rate-Limit auf CT 117:** Aktiviert sind `GOTRUE_PASSWORD_MIN_LENGTH=8`, `GOTRUE_PASSWORD_HIBP_ENABLED=true` (Prüfung gegen geleakte Passwörter) sowie der Postgres-Hook `public.password_verification_attempt(jsonb)` (`GOTRUE_HOOK_PASSWORD_VERIFICATION_ATTEMPT_ENABLED=true`), der nach 10 fehlgeschlagenen Passwort-Versuchen pro Konto für 15 Minuten sperrt (`public.auth_rate_limits`).
* **E-Mail-Code nur zum Setzen/Zurücksetzen & Soft-Migration:** Einmalcodes per E-Mail (`signInWithOtp` / `verifyOtp`) dienen in der PWA ausschliesslich dem Festlegen oder Zurücksetzen des Passworts (anschliessend Pflichtschritt `#sso-step-set-password`); im Vorstandsportal wurde der passwortlose Magic-Link-Login entfernt. Bestehende Konten mit zu kurzem Passwort werden beim nächsten Login automatisch per Soft-Migration zum Passwort-Upgrade aufgefordert.
* **Verwaltung & Datenhygiene:** Tab 2 im Logins-Modul (`Vereinsmitglieder (App-Zugang)`) zeigt statt PINs den Aktivierungsstatus und ermöglicht den Versand von Zugangs-Mails (`loginsSendMemberAccessMail`). Pro Person gilt eine eigene E-Mail-Adresse (bei Bedarf Gmail-Alias wie `name+partner@gmail.com`); ein dedizierter E-Mail-Wechsel-Prozess folgt in Phase 2.
* **GoTrue-Vorlagen-Bucket (Migration 151):** Der Storage-Bucket `email-templates` muss zwingend `public = true` bleiben (reine statische HTML-Vorlagen ohne PII; Schreibrechte bleiben auf `service_role`/Admin beschränkt), da GoTrue die deutschen Vorlagen (inkl. 6-stelligem `{{ .Token }}` in `magic-link.html`) ohne Auth-Header über `/object/public/email-templates/` abruft.
* **TOTP-AAL2-Erhöhung vor Passwortänderung (PWA & Vorstandsportal):** Da Supabase GoTrue `updateUser({ password })` bei Konten mit aktiviertem TOTP-2FA strikt nur mit einer `aal2`-Session zulässt, prüfen sowohl die PWA (`index.html` / `app.js` mit Schritt `#sso-step-mfa`) als auch das Vorstandsportal (`vorstand/js/auth.js` in `openRecoveryPasswordModal`) vor jeder Passwort-Soft-Migration und jedem Passwort-Reset den Authenticator Assurance Level. Ist `nextLevel === 'aal2'` und `currentLevel !== 'aal2'`, wird zwingend zuerst der 6-stellige Authenticator-Code verifiziert und erst danach die Passwort-Maske geöffnet.

---

## 21. Responsive-, Tabellen-, Modal- & Accessibility-Standard (`#view-logins`)

* **Gekapseltes CSS & Container Queries:** `ensureLoginsStylesOnce()` kapselt sämtliche Modul- und Modal-Styles auf `#view-logins` bzw. `#logins-modal` (benannter `@container logins-workspace (inline-size < 840px)` mit einzeilig wischbarer ARIA-Tab-Leiste, Safari-17.4+-sicherem `tablist.scrollTo`, `tabular-nums`, `:focus-visible`, `dvh`/Safe-Areas, `28×28 px` WCAG 2.2 AA `SC 2.5.8` auf kompakten Aktionsbuttons sowie `44×44 px` Touch und `max(16px, 1rem)` unter `@media (pointer: coarse)`). Alle vier Tabellen (`#logins-table-admin`, `#logins-table-members`, `#logins-table-sessions`, `#logins-table-rbac`) tragen `.exclude-responsive` in einem `tabindex="0" role="region"`-Scroll-Wrapper ohne Doppel-Scroller; die RBAC-Matrix fixiert Spalte 1 unter `< 840px` als kompakte Sticky-Leitspalte.
* **Tastatur-Sortierung, Modal-A11y & Kontrast:** Sortierbare `<th>`-Köpfe unterstützen `Enter`/`Space` und `aria-sort` (kompatibel mit `TableKit`-Reorder/Resize), das Tab-Menü unterstützt `ArrowLeft`/`ArrowRight`/`Home`/`End`, und `#logins-modal` nutzt `modal-dialog-scrollable`, `aria-labelledby`, `for="..."`-Labels, `aria-pressed` auf Passwort-Toggle & Rollen-Chips sowie `UIButtonKit.withLoading(...)` in `loginsSave()` und `loginsConfirmDelete()`. Kontrastschwache `text-warning`/`text-info`/`text-white-50`-Kombinationen sind auf `text-warning-emphasis`/`text-info-emphasis`/`text-white` umgestellt, und alle dynamischen Namens-/ID-Interpolationen sind via `escapeHtml()` abgesichert.










