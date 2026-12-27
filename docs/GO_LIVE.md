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

## 5. Endgültige 3-Domain-Architektur (Variante A)

> **Status (Stand 13.12.2026):** Code, zentraler URL-Resolver (`app-urls.js`), Build-Skripte und alle drei Cloudflare-Pages-Projekte (`sportschuetzen-website`, `sps`, `sportschuetzen-kasse`) sind auf Production Branch `main` (`761fc56`) grün deployed. Die Cloudflare-DNS-Zone `sportschuetzen-muhen.ch` (Free Plan) ist inklusive 1:1-Abgleich aller 17 Infomaniak-Records (`MX`, `SPF`, `DKIM` `20261115._domainkey`, `_dmarc`, `5× SRV`, `rangliste`) vollständig vorbereitet.
> **Offene To-Dos bis zum Domain-Go-Live:** Schritte 1–4 in **Abschnitt 5.5** – als nächster Schritt steht der **Nameserver-Wechsel bei Infomaniak** aus, danach Custom Domains in Cloudflare Pages, OneSignal/Worker sowie abschliessender Live-Test & Migration 164. Die Datenbank-Migration `supabase/migrations/164_domain_go_live_urls.sql` ist im Repository vorbereitet, darf aber **erst auf CT 117 eingespielt werden**, nachdem alle drei Domains per DNS + HTTPS erreichbar sind und die vollständige Abnahme bestanden wurde.

### 5.1 Verbindliche Ziel-Architektur (exakt 3 Domains – kein separates Vorstands-Subdomain-Projekt)

| Domain | Funktion | Cloudflare Pages Projekt | Build Command & Output Directory |
|---|---|---|---|
| `https://sportschuetzen-muhen.ch` *(+ `www` → 301 Redirect)* | Öffentliche Vereinswebsite (Startseite, Resultate, Termine, Verein, Vermietung, `/intern.html`) | Neues Projekt **Website** | `bash scripts/build-website.sh` → `_site_website` |
| `https://app.sportschuetzen-muhen.ch` | Zentrale Vereinsplattform (Schützen-App `/`, Vorstandsportal `/vorstand/`, alle internen Module) | Bestehendes Projekt (`sps-b55.pages.dev`) | `bash scripts/build-site.sh` → `_site` |
| `https://kasse.sportschuetzen-muhen.ch` | Eigenständige Festkassen-PWA (Offline-POS, Z-Abschluss, direkter ePOS-Druck, optional `pos-print`) | Neues Projekt **Festkasse** | `bash scripts/build-kasse.sh` → `_site_kasse` |

* **Keine 4. Domain:** `vorstand.sportschuetzen-muhen.ch` wird **nicht** eingeführt; das Vorstandsportal bleibt unter `https://app.sportschuetzen-muhen.ch/vorstand/`.
* **Gemeinsames Backend (CT 117):** PostgreSQL, GoTrue Auth, Row Level Security, Storage und Edge Functions unter `https://supabase-muhen.danfamily.uk`.
* **Übergangs-Fallback:** `sps-b55.pages.dev` bleibt während der Umstellungsphase als Übergangsmöglichkeit erhalten.
* **Zentraler URL-Resolver (`sportschuetzen-website/frontend/js/app-urls.js`):** Alle Frontends (Website, `/intern.html`, Schützen-App, Vorstandsportal und Festkasse – für die Kasse über `build-kasse.sh`/`build-site.sh` als `app-urls.js` kopiert) beziehen Ziel-URLs und Origin-/Redirect-Prüfungen aus dieser einen Quelle. Auf Produktionsdomains, den drei Cloudflare-Pages-Projekten (Apex, explizit erlaubter Branch-Alias `migration-supabase`, 8-stelliger Hex-Deployment-Hash) und `localhost` bleiben alle Seitenwechsel konsistent; beliebige Fremd-Subdomains und opake `"null"`-Origins werden strikt abgelehnt. Im Vorstandsportal öffnen Hash-Deep-Links (`#vermietung`, `#archiv` etc.) ausschliesslich explizit freigegebene Modul-IDs nach geladener RBAC-Berechtigungsmatrix (`ALLOWED_DEEP_LINK_VIEWS`), und bei Cross-Origin-Festkassenbetrieb ersetzt eine Direktstart-Karte das durch `X-Frame-Options: SAMEORIGIN`/`CSP` blockierte iFrame (mit PIN-geschütztem Rückkehr-Link in den Kassen-Einstellungen).

---

### 5.2 Git-, Branch- & Cloudflare-Deployment-Strategie

* **Entwicklung & Commits:** Ausschliesslich auf `migration-supabase`.
* **Tests:** Über Cloudflare Preview Deployments für den Branch `migration-supabase`.
* **Produktiver Branch:** `main` bleibt auf allen drei Cloudflare-Pages-Projekten unverändert der Production Branch.
* **Freigabe-Workflow nach Abnahme:** Übernahme von `migration-supabase` → `main` erfolgt erst nach separater Freigabe per lokalem Ein-Klick-Skript `live-update-main.bat` (sicherer Fast-Forward ohne Branch-Wechsel, lokal via `.gitignore` ausgeschlossen).

| Cloudflare-Pages-Projekt | Repo & Root Directory | Production Branch | Preview-Branch | Build Command | Output Directory | Produktive Custom Domains *(nach Freigabe)* |
|---|---|---|---|---|---|---|
| **1. Website** *(neu)* | `sportschuetzen-muhen/sportschuetzen`, `/` | `main` *(unverändert)* | `migration-supabase` | `bash scripts/build-website.sh` | `_site_website` | `sportschuetzen-muhen.ch`, `www.sportschuetzen-muhen.ch` |
| **2. App & Vorstand** *(bestehend `sps-b55.pages.dev`)* | `sportschuetzen-muhen/sportschuetzen`, `/` | `main` *(unverändert)* | `migration-supabase` | `bash scripts/build-site.sh` | `_site` | `app.sportschuetzen-muhen.ch` *(+ bestehendes `rangliste.sportschuetzen-muhen.ch`)* |
| **3. Festkasse** *(neu)* | `sportschuetzen-muhen/sportschuetzen`, `/` | `main` *(unverändert)* | `migration-supabase` | `bash scripts/build-kasse.sh` | `_site_kasse` | `kasse.sportschuetzen-muhen.ch` |

#### Cloudflare Pages Functions im gemeinsamen Root (`/`)
Da alle drei Projekte dasselbe Repository mit Root Directory `/` nutzen, liegen die Pages Functions im Repo-Root `/functions/`:
* **`functions/_middleware.js`:** Host-exakter 301-Redirect ausschliesslich für `www.sportschuetzen-muhen.ch` → `https://sportschuetzen-muhen.ch` (inkl. Pfad & Query-String). Alle anderen Hosts (`sportschuetzen-muhen.ch`, `app.*`, `kasse.*`, `*.pages.dev`) passieren unverändert über `context.next()`; `_headers` bleibt für statische Assets wirksam. Zusätzlich wird bei Cloudflare-DNS-Zone eine explizite Redirect Rule `(http.host eq "www.sportschuetzen-muhen.ch")` eingerichtet.
* **`functions/d/[code].js`:** Strikt auf die Produktiv-Host-Allowlist (`rangliste.sportschuetzen-muhen.ch`, `sps-b55.pages.dev`, `*.sps-b55.pages.dev`) begrenzt (**ohne** `localhost` / `127.0.0.1`!). Auf `sportschuetzen-muhen.ch`, `app.sportschuetzen-muhen.ch` und `kasse.sportschuetzen-muhen.ch` antwortet `/d/<code>` mit HTTP `404`.

---

### 5.3 Authentifizierungs-, Berechtigungs- & Sicherheitsmatrix

| Bereich | Domain / Pfad | Authentifizierung | Serverseitige Durchsetzung | Browser-Isolation / Hinweise |
|---|---|---|---|---|
| **Öffentliche Website** | `sportschuetzen-muhen.ch/` | Kein Login erforderlich | Spaltengenaue `anon`-RLS-Policies | Keine Auth-Tokens |
| **Interner Mitgliederbereich** | `sportschuetzen-muhen.ch/intern.html` | Eigenständiger nativer Supabase-Login (E-Mail + Passwort, 2FA-TOTP, 6-stelliger Code-Reset) | GoTrue-JWT + `sync_member_auth_session` + RLS + Signed Storage URLs | Isolierter `localStorage`; `Cache-Control: no-store`; kein URL-Token (`SEC-027`) |
| **Schützen-App (PWA)** | `app.sportschuetzen-muhen.ch/` | Bestehende Supabase-Authentifizierung | GoTrue-JWT + RLS + `TRUSTED_REDIRECT_ORIGINS` | Isolierter `localStorage`; OneSignal Scope `/` |
| **Vorstandsportal** | `app.sportschuetzen-muhen.ch/vorstand/` | Bestehende Supabase-Authentifizierung + Rollenprüfung + 2FA (`aal2`) | RBAC (`<modul>.view` / `<modul>.manage`), `admin_profiles.is_active`, RLS & Edge Functions | `Cache-Control: no-store`; URL gewährt niemals Rechte |
| **Festkasse (Offline-POS & ePOS)** | `kasse.sportschuetzen-muhen.ch/` | Offline-Betrieb ohne Supabase-Login; lokal PBKDF2-SHA256 Kassen-Admin-PIN | Read-Only `anon`-Sortiment-Sync (`events`, `event_items`), keine DB-Schreibrechte | Isolierte Origin (`FestkasseDB` IndexedDB + eigener SW `festkasse-v22`) |
| **Kassen-LAN-Druck-Gateway** | `kasse.sportschuetzen-muhen.ch/` → `pos-print` | Optionaler nativer GoTrue-Login (`fetch` in Kassen-Einstellungen) | `pos-print` prüft GoTrue-JWT, `admin_profiles.is_active` & RBAC (`anlaesse.view`/`manage` bzw. `member_festkasse_enabled`) | **SSRF-Schutz:** `LAN_PRINTER_IP_REGEX` (`192.168.68.200–209`, Ports `9100/443/8008`) prüft ausschliesslich Drucker-Zieladresse auf CT 117 (keine Client-IP-Prüfung!) |

**Verbindliche Sicherheitsregeln:**
* Keine Access- oder Refresh-Tokens in URL-Parametern; kein `localStorage`-Transfer zwischen Origins; keine `service_role`-Keys im Frontend; Kassen-Admin-PIN unabhängig von Supabase-Auth; URL dient niemals als Berechtigungsnachweis.
* **`kasse/_headers` CSP:** Minimal-CSP für die Kasse mit einzeln aufgeführten Bondrucker-IPs (`https://192.168.68.200` bis `https://192.168.68.209` in `connect-src`, ohne IP-Bereichsnotation) sowie `/sw.js` mit `Cache-Control: no-cache`.

---

### 5.4 Festkasse: Offline-Architektur, GoTrue-Refresh & bekannte Restrisiken

* **Erhalt der Offline-Architektur:** `kasse/db.js` (`FestkasseDB` v1), `kasse/abschluss.js` und `kasse/kellner.js` bleiben unverändert. Offline-Verkauf, Barzahlung, Kassenbewegungen, Z-Abschlüsse und direkter ePOS-Druck funktionieren ohne Internet und ohne Supabase-Login. Nach Wiederherstellung der Verbindung entstehen keine doppelten Buchungen (kein automatischer Server-Order-Sync aktiv; ein allfälliger Server-Order-Sync mit Idempotency-Keys und serverseitiger Preisprüfung ist ein separates Folgepaket).
* **GoTrue-Refresh (`kasse/epos-print.js`):**
  * Parallele Aufrufe innerhalb eines Tabs werden über `_activeRefreshPromise`, tabübergreifende Aufrufe über die Web Locks API (`navigator.locks.request('sm_kasse_gotrue_refresh', ...)`) mit Double-Check aus `localStorage` synchronisiert (atomare Speicherung des rotierten `refresh_token`).
  * Bei `navigator.onLine === false`, Netzwerkfehlern oder HTTP `5xx` bleibt das gespeicherte `refresh_token` erhalten; nur bei GoTrue `400`/`401` (`invalid_grant`) wird die abgelaufene Sitzung verworfen.
  * **Einschränkung ohne Web Locks:** Wenn `navigator.locks` im Browser nicht verfügbar ist, wird im Einstellungs-Modal eine klare Warnung angezeigt und der Betrieb ist verbindlich auf **ein einziges Kassenfenster** beschränkt (kein unsicherer `localStorage`-Lease-Fallback; parallele Refresh-Token-Rotation über mehrere Tabs kann in solchen Browsern nicht zuverlässig verhindert werden).
* **Bekanntes Restrisiko – TWINT-Reserve-Button & Z-Abschluss:**
  * Online-TWINT (`launchTamaroTwint`) erfordert Internet (`navigator.onLine`) und verbucht erst nach RaiseNow-EPMS-Bestätigung (`succeeded`/`paid`).
  * Der manuelle Reserve-Button (`confirmTwintPayment()` in `kasse.js`/`kellner.js` für gedruckte QR-Schilder) kann technisch auch **offline** betätigt werden und speichert – genau wie RaiseNow-bestätigte Zahlungen – als `paymentMethod: 'twint'`.
  * **Der Z-Abschluss kann diese beiden Fälle im aktuellen Datenmodell nicht automatisch unterscheiden.** Bis zur technischen Trennung (`twint_verified` vs. `twint_manual`) in einem separaten Folgepaket müssen alle TWINT-Einnahmen im Z-Bericht (`Umsatz TWINT`) zwingend **manuell gegen das RaiseNow-/TWINT-Portal abgeglichen** werden. Eine offline erfasste, nicht bestätigte TWINT-Zahlung darf organisatorisch niemals als bezahlt abgeschlossen werden.

---

### 5.5 Offene To-Dos bis zum Domain-Go-Live (Schritte 1–4)

#### Bereits erledigt (Stand 13.12.2026)
- [x] **Cloudflare Pages Projekte & Branch-Steuerung:** Alle drei Projekte (`sportschuetzen-website` → `_site_website`, `sps` → `_site`, `sportschuetzen-kasse` → `_site_kasse`) stehen auf Production Branch **`main`** (Previews auf `migration-supabase`) und sind auf Stand `761fc56` grün deployed.
- [x] **Zentrales Cross-Domain-Routing & Ein-Klick-Release:** `sportschuetzen-website/frontend/js/app-urls.js`, restriktive Origin-/Redirect- und Deep-Link-Allowlists, Festkasse-Direktstart + PIN-geschützte Rückkehr-Links, Cache-Buster & SW-Updates (`v21`/`v23`, `/sw.js` `no-cache`) sind umgesetzt und per `live-update-main.bat` auf `main` übernommen.
- [x] **Cloudflare-DNS-Zone `sportschuetzen-muhen.ch` vorbereitet (Free Plan):** Alle **17 produktiven DNS-Einträge** 1:1 mit der Infomaniak-DNS-Zone abgeglichen und gespeichert:
  * E-Mail-Schutz (`DNS only`): `MX` (`mta-gw.infomaniak.ch`), `TXT` SPF (`v=spf1 include:spf.infomaniak.ch -all`), `TXT` DKIM (`20261115._domainkey`), `TXT` DMARC (`_dmarc`), `5× SRV` (`_imap`, `_imaps`, `_pop3`, `_pop3s`, `_submission`), `autoconfig` & `autodiscover`.
  * Bestehendes `rangliste` (`CNAME` → `sps-b55.pages.dev`, `Proxied`) sowie Übergangs-Records `A`, `AAAA` und `www` (`DNS only`, damit ClubDesk bis zur Umschaltung ohne SSL-Konflikt weiterläuft).

#### Noch offen – Schritt 1: Nameserver-Wechsel bei Infomaniak *(erledigt 13.12.2026: Cloudflare Active, DNSSEC-DS 2371 aktiv)*
- [ ] **Bei Infomaniak (`manager.infomaniak.com` → Domains → `sportschuetzen-muhen.ch` → *DNS-Server*):** Die beiden bisherigen Infomaniak-Nameserver (`ns11.infomaniak.ch`, `ns12.infomaniak.ch`) durch die zwei von Cloudflare zugewiesenen Nameserver (`*.ns.cloudflare.com`) ersetzen und speichern. *(Domain-Registrierung, Abrechnung und E-Mail-Postfächer bleiben zu 100 % bei Infomaniak.)*
- [ ] **Aktivierung abwarten:** Prüfen, bis Cloudflare den Status von `sportschuetzen-muhen.ch` auf **Active** setzt (i. d. R. 5–30 Min., Bestätigung per Mail).
- [ ] **Kurzcheck E-Mail nach Aktivierung:** Prüfen, dass Ein- und Ausgang über `info@sportschuetzen-muhen.ch` weiterhin fehlerfrei funktionieren (`MX`/`SPF`/`DKIM`/`DMARC` aktiv über Cloudflare DNS).

#### Noch offen – Schritt 2: Custom Domains in Cloudflare Pages & `www`-301-Redirect *(erst NACH Schritt 1 = Zone Active!)*
- [ ] **Alte Übergangs-Records bereinigen:** In Cloudflare *DNS → Records* die bisherigen ClubDesk-/Infomaniak-Weiterleitungs-Records (`A` `84.16.66.164`, `AAAA` `2001:1600:...`, `CNAME` `www` → `clubdesk.com`, optional die zwei Infomaniak-Weiterleitungs-TXTs `t|www...` / `p|https`) entfernen, sobald die Pages Custom Domains sie ersetzen. **KRITISCH: `MX`, `SPF`, `DKIM` (`20261115._domainkey`), `_dmarc`, `SRV`, `autoconfig`, `autodiscover` und `rangliste` niemals verändern oder löschen!**
- [ ] **`sportschuetzen-website`** → *Custom domains*: `sportschuetzen-muhen.ch` und `www.sportschuetzen-muhen.ch` hinzufügen (Cloudflare legt CNAME/CNAME-Flattening automatisch an).
- [ ] **`sps`** → *Custom domains*: `app.sportschuetzen-muhen.ch` hinzufügen (`rangliste.sportschuetzen-muhen.ch` bleibt unverändert bestehen).
- [ ] **`sportschuetzen-kasse`** → *Custom domains*: `kasse.sportschuetzen-muhen.ch` hinzufügen.
- [ ] **Cloudflare `www`-301-Redirect einrichten:** *Rules → Redirect Rules → Create rule* → Custom filter `(http.host eq "www.sportschuetzen-muhen.ch")` → Dynamic `concat("https://sportschuetzen-muhen.ch", http.request.uri.path)`, Status `301`, *Preserve query string = AN*. (Zusätzlich greift `functions/_middleware.js` als Pages-Fallback.)

#### Noch offen – Schritt 3: OneSignal & Cloudflare Worker (`v1-vorstand-api`)
- [x] **OneSignal Dashboard & Code-Umstellung (27.12.2026):** App, Vorstandsportal und Edge Function `send-push-notification` wurden auf die aktive OneSignal-App `Sportschuetzen_Muhen` (`fe30b2b7-1dcb-43e9-8e39-b1870d1a6815`, Site URL `https://app.sportschuetzen-muhen.ch`, Service Worker im Root `/`, `Authorization: Key ...`, Einzelversand via `include_aliases.external_id`) umgestellt. Details siehe `docs/PUSH_MITTEILUNGEN.md`. **Noch offen:** Neuen REST API Key der App `Sportschuetzen_Muhen` im Vorstandsportal (*Push-Mitteilungen → OneSignal API*) hinterlegen (bis dahin aktiver Simulationsmodus) und danach einmalig Test-Push prüfen.
- [x] **Cloudflare Worker (`v1-vorstand-api`):** Aktualisierte `WORKER/v1-vorstand.js` (inkl. `https://app.sportschuetzen-muhen.ch` in `ALLOWED_ARCHIVE_FILE_ORIGINS`) am 13.12.2026 über das Cloudflare Dashboard deployt.

#### Noch offen – Schritt 4: Live-Abnahme & Migration 164 auf CT 117 (erst ganz am Schluss!)
- [ ] **Live-Test gemäss Abschnitt 5.6:** Alle drei Domains, HTTPS-Zertifikate, `www`-301-Redirect, `/d/<code>`-Host-Isolation (`404` auf `app`/`kasse`/Website), Security-Header, Login/2FA und Kassen-iPad-Druck prüfen.
- [x] **Migration 164 am 15.12.2026 auf CT 117 eingespielt (`feedback_base_url` und `logo_url` auf die neuen Domains, beide URLs liefern `200`).** Urspr\u00fcnglicher Hinweis: **Erst nach bestandenem Live-Test & ausdrücklicher Freigabe:** Migration `164_domain_go_live_urls.sql` auf CT 117 einspielen (sowie bei Bedarf die historische ClubDesk-Ranglisten-URL `/resultate/aktuelles_Jahr/jahresmeisterschaft` in `public.document_templates` im Modul «Dokumenten-Vorlagen» auf `https://sportschuetzen-muhen.ch/resultate.html` aktualisieren):
  ```powershell
  Get-Content -Raw 'supabase/migrations/164_domain_go_live_urls.sql' | ssh root@192.168.68.117 'docker exec -i supabase-db psql -U postgres -d postgres'
  ```

---

### 5.6 Vollständige Abnahme- & Testcheckliste (vor Go-Live zwingend)

#### A. Deployment, DNS & `www`-Redirect (echter Live-Test)
- [ ] Alle drei Domains (`sportschuetzen-muhen.ch`, `app.sportschuetzen-muhen.ch`, `kasse.sportschuetzen-muhen.ch`) über DNS + gültiges HTTPS-Zertifikat erreichbar.
- [ ] **Echter Deployment-Test `www`-Redirect:** `https://www.sportschuetzen-muhen.ch/resultate.html?test=1` liefert HTTP `301` auf `https://sportschuetzen-muhen.ch/resultate.html?test=1`; `https://sportschuetzen-muhen.ch/` liefert direkt HTTP `200` (kein Loop).
- [ ] Host-Trennung `/d/<code>`: `https://rangliste.sportschuetzen-muhen.ch/d/<test>` funktioniert; auf `app.*`, `kasse.*` und `sportschuetzen-muhen.ch` liefert `/d/<test>` HTTP `404`.
- [ ] Security-Header (`CSP`, `HSTS`, `no-store` auf `/vorstand/*` und `/intern(.html)`, `no-cache` auf `kasse/sw.js`) aktiv; `test-twint.html` liefert `404`. **Vorgemerkt (Stand 13.12.2026, bewusst nicht umgesetzt):** Die Datei wird in keinem Build-Artefakt veröffentlicht (Antwort `200` = Startseite). Cloudflare Pages liefert mangels `404.html` für unbekannte Pfade auf Website, `app.` und `kasse.` die `index.html` mit Status `200` (Soft-404). Mögliche spätere Lösung: schlichte `404.html` (`noindex`) in `_site_website`, `_site` und `_site_kasse` ausliefern (Service-Worker-Fallback vorher prüfen).
- [ ] E-Mail-Infrastruktur (`info@sportschuetzen-muhen.ch` Ein-/Ausgang, MX/SPF/DKIM/DMARC unverändert) intakt.

#### B. Website (`sportschuetzen-muhen.ch`) & App/Vorstand (`app.sportschuetzen-muhen.ch`)
- [ ] Öffentliche Seiten (Startseite inkl. Hero & Berichte, Termine, Galerie, Resultate, Vermietung, Merkblatt, Datenschutz, `sitemap.xml`, `robots.txt`) ohne 404 und ohne Konsolen-/CSP-Fehler.
- [ ] `/intern.html`: Login (E-Mail + Passwort), Passwort-Reset / Erst-Anmeldung per 6-stelligem Code, 2FA-TOTP (Vorstandskonto), Abmelden, Links zu `app.sportschuetzen-muhen.ch` und `kasse.sportschuetzen-muhen.ch`.
- [ ] `app.sportschuetzen-muhen.ch`: Mitglieder- & Vorstands-Login (inkl. 2FA), RBAC-Rollenprüfung, iFrames (`app_jm`, `app_gruppe`, `app_mannschaft`), alle Vorstandsmodule, E-Mail- und Push-Links ohne ungewollte Alt-Domain-Weiterleitungen.
- [ ] **OneSignal (Code & Origin umgestellt 27.12.2026):** App `Sportschuetzen_Muhen` (`fe30b2b7-1dcb-43e9-8e39-b1870d1a6815`) auf `https://app.sportschuetzen-muhen.ch` inkl. Root-Service-Worker (`/OneSignalSDKWorker.js`) aktiv; REST API Key im Vorstandsportal hinterlegen, Push-Neuzustimmung & Test-Push per Namen verifizieren (siehe `docs/PUSH_MITTEILUNGEN.md`).

#### C. Festkasse (`kasse.sportschuetzen-muhen.ch`) – Offline, LAN-Druck, TWINT & Multi-Tab-Auth
- [ ] **Origin-Wechsel (IndexedDB & Bestandsschutz):** Auf bestehenden iPads offenen Z-Abschluss unter `sps-b55.pages.dev/kasse/` zuerst abschliessen & sichern; danach `https://kasse.sportschuetzen-muhen.ch/` als PWA installieren, Sortiment syncen, Kassen-Admin-PIN setzen; bei Folge-Updates innerhalb `kasse.sportschuetzen-muhen.ch` bleiben alle IndexedDB-Daten erhalten.
- [ ] **Offline-Start & -Verkauf:** Im Flugmodus starten (ohne Login), Artikel/Warenkorb/Barverkauf/Kassenbewegung/Z-Abschluss durchführen; nach Reconnect keine doppelten Buchungen.
- [ ] **TWINT (Online + separater Offline-Reserve-Test):** Online-TWINT über RaiseNow erfolgreich; im Flugmodus erscheint Hinweis statt QR-Code; Verhalten des manuellen Reserve-Buttons im Offline-Modus separat getestet und organisatorische Abgleichsregel mit RaiseNow-/TWINT-Portal abgenommen.
- [ ] **LAN-Direktdruck auf echtem Kassen-iPad:** Browserberechtigung «Lokales Netzwerk» (Local Network Access) einmal **verweigert** (klare Fehlermeldung) und einmal **erteilt** getestet; Drucker-HTTPS-Zertifikat (Vereins-Root-CA), CORS-Verhalten und `connect-src` ohne Fehler; echter Bon-Druck **nach frischer PWA-Installation UND nach vollständigem iPad-Neustart** erfolgreich.
- [ ] **GoTrue-Refresh & Multi-Tab (7 Pflichtfälle):**
  1. Zwei parallele Druckaufträge innerhalb eines Tabs bei ablaufendem Token → genau 1 Refresh.
  2. Zwei gleichzeitig aktive Tabs mit abgelaufenem Access-Token → `navigator.locks` verhindert Doppel-Rotation, beide Drucke erfolgreich.
  3. Abgelaufener Access-Token → automatischer Refresh & `pos-print` erfolgreich.
  4. Rotation des Refresh-Tokens → neues `refresh_token` atomar gespeichert & bei Folge-Refresh genutzt.
  5. Kurzer WLAN-Ausfall → Session/`refresh_token` bleibt gespeichert, Offline-Barverkauf läuft weiter.
  6. Wiederaufnahme nach Netzwerkunterbruch → `pos-print` refresht & druckt ohne Neuanmeldung.
  7. Abmelden (`🚪 Abmelden`) → Session serverseitig & lokal gelöscht, **IndexedDB-Kassenbestände & Z-Abschlüsse bleiben vollständig erhalten**.
- [ ] **Service Worker (3 getrennte Scopes):** `sportschuetzen-muhen.ch` (`sw.js` v21, `/sw.js` mit `Cache-Control: no-cache`), `app.sportschuetzen-muhen.ch` (`OneSignalSDKWorker.js`) und `kasse.sportschuetzen-muhen.ch` (`sw.js` v23, `/sw.js` mit `Cache-Control: no-cache`) sauber registriert und aktualisierbar.

#### D. Sicherheit
- [ ] Keine Access-/Refresh-Tokens in URLs (`?auth_session=` verworfen), keine Cross-Origin-Session-Leaks (`localStorage` isoliert).
- [ ] Direkte Aufrufe geschützter URLs (`/vorstand/`, `/intern.html`, Edge Functions) gewähren ohne gültigen JWT/Rolle keinen Zugriff.
- [ ] Keine Secrets im Frontend oder Repository; `ADDITIONAL_REDIRECT_URLS`, `ALLOWED_ARCHIVE_FILE_ORIGINS`, `ALLOWED_PUSH_MAIN_HOSTS` und `ALLOWED_DOC_SHARE_HOSTS` (ohne `localhost`) verifiziert.


