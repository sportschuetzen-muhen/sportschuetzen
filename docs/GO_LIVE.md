# Go-Live-Checkliste: GitHub Pages & Branch-Strategie

Dieses Dokument fasst den Stand, die Sicherheitsprüfung und den Ablauf für die Veröffentlichung von Website, PWA, Kasse und Vorstandsportal über GitHub Pages (`sportschuetzen-muhen/sportschuetzen`) zusammen.

---

## 1. Branch- & Entwicklungsstrategie

* **Repository:** `https://github.com/sportschuetzen-muhen/sportschuetzen` (aktuell **Public**)
* **`main` (Produktion / Live):** Wird über GitHub Pages ausgeliefert.
* **`migration-supabase` (Entwicklung):** Hier wird weiterentwickelt und getestet, ohne dass die Live-Version auf `main` beeinflusst wird. Sobald ein Stand stabil ist, wird er per Merge/Pull Request auf `main` übernommen.
* **Nach Abschluss der Migration:** Kleine laufende Verbesserungen können direkt auf `main` gepusht werden (GitHub Pages aktualisiert in ca. 1–2 Minuten) oder weiterhin über einen Entwicklungs-Branch geprüft werden.

### Besonderheit: Gemeinsames Supabase-Backend (CT 117)
Da `main` und `migration-supabase` aktuell auf dieselbe Supabase-Instanz (`https://supabase-muhen.danfamily.uk`) zugreifen:
* Reine UI-, Layout- und Bugfix-Änderungen auf `migration-supabase` stören `main` nicht.
* **Breaking Changes** an Datenbank-Tabellen/-Spalten oder Edge Functions auf CT 117 wirken sich jedoch sofort auf beide Branches aus und sollten bei Bedarf zeitnah nach `main` gemerged werden.

---

## 2. Sicherheits- & Datenschutz-Check (Stand der Prüfung)

### Bereits sauber gelöst
* Über `.gitignore` sind sensible Ordner und Exporte bereits vom Git-Tracking ausgeschlossen (`SSV Daten/`, `CAMT/`, `Ranglisten/`, `/Jahresmeisterschaft/`, `Goolge Kalender API Zugriff/`, `GAS/`, `WORKER/`, `scratch/`, `downloads_drive_test/`, `.env*`, `*.pem`, `*.key`, `*.xlsx`, `*.csv`).
* Alle JWT-Tokens im Frontend-Code sind ausschliesslich der öffentliche `SUPABASE_ANON_KEY` (kein `service_role`-Key im Repository).
* **Sensible Daten-Seeds & Test-Migrationen aus Git entfernt (`git rm --cached` + `.gitignore`):**
  * `supabase/migrations/118_enrich_members_from_access.sql` & `119_apply_gv_minutes_member_history.sql`
  * `supabase/migrations/47_setup_test_personas_and_fix_auth.sql` & `26_admin_save_password_and_fix_dan.sql`
  * `supabase/migrations/52_fix_jm_shooters_data.sql` & `78_seed_endschiessen_2026_data.sql`
  * `kasse/test-twint.html`
* **Passwort-Rotation auf CT 117 abgeschlossen:** Alle Vorstands- und Admin-Konten in `auth.users`, die noch das historische Test-Passwort aus Migration 26/47 nutzten, wurden auf CT 117 rotiert.
* **Datenbank- & Auth-Härtung (Migrationen 140–142 auf CT 117 aktiv):**
  * 100 % RLS auf allen Tabellen im `public`-Schema, spaltengenaue `anon`-Grants, privatisierte Storage-Buckets.
  * `BEFORE INSERT`-Trigger `enforce_known_member_or_admin_signup` auf `auth.users` blockiert Fremd-Registrierungen (`/auth/v1/signup` & `/auth/v1/otp`).
  * Vertikale Privilege-Escalation-Pfade über `admin_profiles`, `update_my_profile`, `handle_auth_user_sync` und `sync_member_auth_session` geschlossen.
  * `custom_access_token_hook` für `anon` und `authenticated` gesperrt.
* **GitHub Pages Workflow (`.github/workflows/pages.yml`) angelegt:** Veröffentlicht ausschliesslich die Web-Dateien ohne Backend-/Migrations-/Doku-Ordner.

---

## 3. GitHub Pages gezielt ausliefern (GitHub Actions)

Wenn GitHub Pages direkt aus dem Branch-Root ausliefert, ist **jede** Datei im Repository über eine URL abrufbar (auch `supabase/`, `docs/`, `scripts/`, `tools/`, `AGENTS.md`, `server.js`).

**Empfohlene Lösung:**
Einen Workflow `.github/workflows/pages.yml` anlegen, der bei jedem Push auf `main` **ausschliesslich** die Web-Dateien in das Deployment-Artefakt kopiert:
* `index.html`, `app.js`, `style.css`, `manifest.json`
* `OneSignalSDKWorker.js`, `OneSignalSDKUpdaterWorker.js`
* `apple-touch-icon.png`, `apple-touch-icon-precomposed.png`, `sportschuetzen-muhen-intro.webm`
* `icons/`, `app/`, `sportschuetzen-website/`, `vorstand/`, `kasse/` (ohne `test-twint.html`)

Nicht veröffentlicht werden dadurch: `supabase/`, `docs/`, `scripts/`, `tools/`, `AGENTS.md`, `server.js`.

*(Hinweis: In den GitHub-Repository-Einstellungen unter **Settings → Pages** muss die Quelle dafür von „Deploy from a branch“ auf **„GitHub Actions“** umgestellt werden.)*

---

## 4. Ablauf für den Go-Live & Rollback

### Go-Live-Schritte (sobald du bereit bist)
1. **Backup von altem `main` anlegen:** Auf dem aktuellen Stand von `main` (Commit `85f7cca`) einen Backup-Tag/Branch anlegen (z. B. `backup-main-gas`).
2. **Sensible Migrationen bereinigen & Passwort rotieren:** Siehe Abschnitt 2.
3. **`.github/workflows/pages.yml` hinzufügen.**
4. **`main` auf den bereinigten Stand aktualisieren und nach `origin/main` pushen.**
5. **In GitHub (Settings → Pages):** Source auf **„GitHub Actions“** stellen.
6. **Live-Test:** Website, PWA, Vorstandsportal (Login + RLS) und Kasse unter der GitHub-Pages-URL prüfen.

### Rollback (jederzeit in Sekunden möglich)
* **Zurück auf den alten GAS-Stand:** `main` per `git reset --hard backup-main-gas` und `git push --force origin main` zurücksetzen und in GitHub Settings → Pages wieder auf *„Deploy from a branch“* umstellen.
* **Workflow deaktivieren:** `.github/workflows/pages.yml` löschen oder deaktivieren.

---

## 5. KI-Umsetzungsanweisung: Domain-Go-Live auf `sportschuetzen-muhen.ch` (Variante A — noch NICHT ausgeführt)

> **Status:** Zur späteren Ausführung vorgemerkt (**noch NICHT umsetzen**).
> Eine KI darf diesen Abschnitt erst ausführen, wenn der Benutzer ausdrücklich die Domain-Umstellung auf `sportschuetzen-muhen.ch` beauftragt und den konkreten Änderungsplan gemäss `AGENTS.md` Regel 3 freigegeben hat.

### 5.1 Ziel-Architektur (Variante A: Getrennte Domains auf Cloudflare Pages)

* **`https://sportschuetzen-muhen.ch` & `https://www.sportschuetzen-muhen.ch` → Öffentliche Vereins-Website**
  * Eigenes Cloudflare-Pages-Projekt aus demselben GitHub-Repository `sportschuetzen-muhen/sportschuetzen` (Production-Branch `main`).
  * Build-Skript `scripts/build-website.sh` kopiert `sportschuetzen-website/frontend/*` sowie `_headers` in das Ausgabe-Verzeichnis `_site_website` und entfernt interne Doku-Reste (`docs/`). Dadurch liegen `index.html`, `sitemap.xml`, `robots.txt`, `resultate.html`, `schuetzenhaus_vermietung.html`, `storno_feedback.html`, `verein.html`, `intern.html`, `merkblatt_mieter.html`, `datenschutz.html` und `assets/hero-schiessstand.jpg` direkt im Root `/` mit aktiven Security-Headern (`_headers`).
* **`https://app.sportschuetzen-muhen.ch` → Web-App, Vorstandsportal & Festkasse**
  * Bestehendes Cloudflare-Pages-Projekt (`sps-b55.pages.dev`, Build via `scripts/build-site.sh` → `_site`) bleibt für Schützen-Web-App (`/`), Vorstandsportal (`/vorstand/`) und Festkasse (`/kasse/`).

*(Hinweis: Cloudflare Pages ist zwingend gegenüber GitHub Pages zu bevorzugen, da GitHub Pages keine `_headers`-Datei ausliefert und somit CSP, HSTS und `no-store` auf `/vorstand/*` fehlen würden.)*

---

### 5.2 Präzise Aufgabenliste für die KI bei Umsetzung

1. **Neues Website-Build-Skript anlegen (`scripts/build-website.sh`):**
   * Kopiert `sportschuetzen-website/frontend/.` und `_headers` nach `_site_website/`, entfernt `_site_website/docs` sowie eventuelle `*.bak*`-Dateien.
   * Prüfen, ob in `_headers` Pfade wie `/sportschuetzen-website/frontend/intern.html` zusätzlich als `/intern.html` (`Cache-Control: no-store, max-age=0`) aufgenommen werden sollen.

2. **Routing & `getAppUrls()` auf die getrennten Domains umstellen:**
   In den folgenden 3 Dateien `getAppUrls()` für `sportschuetzen-muhen.ch`, `www.sportschuetzen-muhen.ch` und `app.sportschuetzen-muhen.ch` anpassen, sodass:
   * `root` & `webApp` → `https://app.sportschuetzen-muhen.ch/` bzw. `https://app.sportschuetzen-muhen.ch/index.html`
   * `portal` → `https://app.sportschuetzen-muhen.ch/vorstand/index.html`
   * `website` → `https://sportschuetzen-muhen.ch/index.html` (bzw. `/`)
   * `intern` → `https://sportschuetzen-muhen.ch/intern.html`
   Betroffene Dateien:
   * `sportschuetzen-website/frontend/js/auth-session.js`
   * `vorstand/js/main.js`
   * `app.js`

3. **Origin-, CORS- und Redirect-Allowlists um `https://app.sportschuetzen-muhen.ch` erweitern:**
   * `app.js` (`TRUSTED_REDIRECT_ORIGINS`)
   * `app/app_gruppe.html`, `app/app_jm.html`, `app/app_mannschaft.html` (PostMessage / Origin-Listen)
   * `WORKER/v1-vorstand.js` (`ALLOWED_ARCHIVE_FILE_ORIGINS`)
   * `supabase/functions/send-push-notification/index.ts` (`ALLOWED_PUSH_MAIN_HOSTS` um `"app.sportschuetzen-muhen.ch"` erweitern und `isAllowedPushPath()` auch für die Website-Root-Seiten `/resultate.html`, `/verein.html`, `/intern.html`, `/schuetzenhaus_vermietung.html` freigeben; danach `send-push-notification` auf CT 117 deployen und `supabase-edge-functions` neustarten).

4. **Cross-Origin-SSO zwischen `sportschuetzen-muhen.ch` und `app.sportschuetzen-muhen.ch` prüfen:**
   * `localStorage` wird nicht zwischen `sportschuetzen-muhen.ch` und `app.sportschuetzen-muhen.ch` geteilt.
   * Sicherstellen, dass der Login/Logout auf `https://sportschuetzen-muhen.ch/intern.html` nativ gegen Supabase Auth (`supabase-muhen.danfamily.uk`) bzw. den Ticket-/Rücksprung-Flow über `auth-session.js` sauber funktioniert und keine `localStorage`-Annahme über Origins hinweg bricht.

5. **Alt-URLs im Code, in den Edge Functions & auf CT 117 bereinigen:**
   * `sportschuetzen-website/frontend/intern.html` (Link zur Schützen-App): `https://sps-b55.pages.dev/` → `https://app.sportschuetzen-muhen.ch/`
   * `app/upload.js`: alte ClubDesk-URL `https://www.sportschuetzen-muhen.ch/resultate/aktuelles_Jahr/jahresmeisterschaft` → `https://sportschuetzen-muhen.ch/resultate.html`
   * `supabase/functions/_shared/rental-mail.ts` & `sportschuetzen-website/frontend/js/rental-mail-layout.js`: `cockpit_url` → `https://app.sportschuetzen-muhen.ch/vorstand/#vermietung`, `logo_url`-Fallback → `https://app.sportschuetzen-muhen.ch/icons/icon-512.png` (danach betroffene Edge Functions auf CT 117 synchronisieren & `supabase-edge-functions` neustarten).
   * Mail-Icons in `vorstand/js/mail-engine.js`, `vorstand/js/rechnungen/rechnungen-actions.js` und `vorstand/js/umfragen/umfragen-controlling.js` von `https://sportschuetzen-muhen.github.io/sportschuetzen/icons/...` auf `https://app.sportschuetzen-muhen.ch/icons/...` umstellen.
   * **CT 117 Datenbank (`public.rental_settings`):** `feedback_base_url` → `https://sportschuetzen-muhen.ch/storno_feedback.html` (per `psql` prüfen, ob `.html` oder Extensionless via Pages-Routing nötig ist) und `logo_url` → `https://app.sportschuetzen-muhen.ch/icons/icon-512.png` per Migration aktualisieren.
   * **CT 117 Auth (`/opt/supabase/docker/.env`):** `ADDITIONAL_REDIRECT_URLS` um `https://app.sportschuetzen-muhen.ch/*` ergänzen (`SITE_URL=https://sportschuetzen-muhen.ch`, `https://www.sportschuetzen-muhen.ch/*` und `https://sportschuetzen-muhen.ch/*` sind bereits vorhanden) und `supabase-auth` neustarten.

6. **Synchronisation (`AGENTS.md` Regel 5):**
   * Code-Änderungen & Migration prüfen, Doku nachführen, auf `migration-supabase` committen/pushen und `main` per Fast-Forward nachziehen.

---

### 5.3 Pflicht-Hinweis an die KI: Schrittweise Benutzer-Anleitung für Cloudflare, Infomaniak & OneSignal mitliefern

Sobald der Benutzer die Umsetzung dieser Domain-Umstellung beauftragt, **muss** die KI ihm am Ende eine verständliche, klickbare Schritt-für-Schritt-Anleitung für alle manuellen Schritte in den externen Dashboards ausgeben:

1. **Cloudflare Pages (zuerst einrichten, vor der DNS-Umstellung!):**
   * Neues Pages-Projekt für die öffentliche Website anlegen (Repo `sportschuetzen-muhen/sportschuetzen`, Production Branch `main`, Build Command `bash scripts/build-website.sh`, Build Output Directory `_site_website`).
   * Custom Domains beim neuen Website-Projekt hinterlegen: `sportschuetzen-muhen.ch` und `www.sportschuetzen-muhen.ch` (mit Weiterleitung `www` ↔ Apex konfigurieren).
   * Beim bestehenden Pages-Projekt (`sps-b55.pages.dev`) Custom Domain `app.sportschuetzen-muhen.ch` hinzufügen.
2. **Infomaniak DNS-Verwaltung (mit E-Mail-Schutz-Warnung!):**
   * **KRITISCHE WARNUNG:** Die bestehenden `MX`-Einträge (`mta-gw.infomaniak.ch`, Prio 5) sowie alle `TXT`-Einträge (**SPF, DKIM, DMARC**) **dürfen keinesfalls verändert oder gelöscht werden**, da sonst der gesamte Vereins-E-Mail-Verkehr (`info@sportschuetzen-muhen.ch`), `send-email` und der Bank-Mail-Ingest ausfallen!
   * Exakte Anleitung für die DNS-Records angeben:
     * `www` (`CNAME`): bisher `sportschutzenmuhen.clubdesk.com` ersetzen durch das von Cloudflare Pages angezeigte `*.pages.dev`-Ziel des Website-Projekts.
     * `app` (`CNAME`): neu anlegen auf `sps-b55.pages.dev`.
     * Apex `sportschuetzen-muhen.ch` (bisher `A 84.16.66.164`): je nach gewünschtem DNS-Setup bei Infomaniak (Web-Weiterleitung auf `https://www.sportschuetzen-muhen.ch` oder `ALIAS`/Cloudflare-DNS-Targets gemäss Cloudflare-Pages-Assistent) sauber Schritt für Schritt erklären.
3. **OneSignal Dashboard:**
   * Site-URL / Origin auf `https://app.sportschuetzen-muhen.ch` anpassen (inkl. Hinweis, dass bestehende Push-Abonnements von `sps-b55.pages.dev` ggf. neu bestätigt werden müssen).
4. **Cloudflare Worker (`v1-vorstand-api`):**
   * Die aktualisierte `WORKER/v1-vorstand.js` über das Cloudflare Dashboard deployen.

---

### 5.4 Verifikations-Checkliste nach der DNS-Umschaltung

- [ ] **HTTPS / TLS:** `https://sportschuetzen-muhen.ch`, `https://www.sportschuetzen-muhen.ch` und `https://app.sportschuetzen-muhen.ch` laden mit gültigem Zertifikat ohne Browser-Warnung.
- [ ] **Security-Header:** HTTP-Response-Header auf `sportschuetzen-muhen.ch` und `app.sportschuetzen-muhen.ch/vorstand/` enthalten `Content-Security-Policy`, `Strict-Transport-Security` und `Cache-Control: no-store` auf `/vorstand/*`.
- [ ] **Website-Inhalte:** Startseite inkl. Hero-Bild (`assets/hero-schiessstand.jpg`), Berichte (5 Berichte aus Supabase), Termine, Galerie, Resultate (`resultate.html`), Vermietung (`schuetzenhaus_vermietung.html`) und `sitemap.xml` laden ohne 404 und ohne Konsolen-/CSP-Fehler.
- [ ] **App, Portal, Kasse & Auth/SSO:** `https://app.sportschuetzen-muhen.ch/`, `/vorstand/`, `/kasse/` sowie Login/Logout & Absprung über `https://sportschuetzen-muhen.ch/intern.html` funktionieren inklusive Passwort-Reset-/Magic-Link-Redirect.
- [ ] **E-Mail-Infrastruktur:** Eingehende Mails an `info@sportschuetzen-muhen.ch` und ausgehende System-Mails (`send-email`, Vermietungs-Links inkl. `storno_feedback.html` & `logo_url`) funktionieren unverändert fehlerfrei.

