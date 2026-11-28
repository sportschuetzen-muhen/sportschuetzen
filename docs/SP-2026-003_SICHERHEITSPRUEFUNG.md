# SP-2026-003 – Erweiterte System-, Infrastruktur- und Anwendungssicherheitsprüfung

**Organisation:** Sportschützen Muhen  
**Prüfdatum & Uhrzeit:** `2026-11-24`, `10:38–10:50 CET`  
**Prüfart:** Ausschliesslich nicht-destruktive Read-Only-Analyse (Quellcode-, Konfigurations-, DB-Metadaten-, Header-, Worker- und Container-Prüfung sowie `ROLLBACK`-gesicherte SQL-Isolationstests)  
**Referenzgrundlage:** [`docs/SICHERHEITSPRUEFUNG_UND_FREIGABE.md`](SICHERHEITSPRUEFUNG_UND_FREIGABE.md) (`SP-2026-001` vom `2026-11-19` & `SP-2026-002` vom `2026-11-19`/`2026-11-20`, unverändert belassen)  
**Status des Berichts:** Prüfbericht zur Vorlage an den Vorstand – **noch keine Sicherheitskorrekturen oder produktiven Änderungen durchgeführt**

---

## 1. Zusammenfassung für den Vorstand

Die bisherigen Prüfungen **`SP-2026-001`** und **`SP-2026-002`** haben das Fundament der neuen Supabase-Architektur auf Proxmox CT 117 entscheidend gehärtet. Unsere Nachprüfung im Rahmen von **`SP-2026-003`** bestätigt, dass diese Kernmassnahmen weiterhin greifen: Sämtliche 84 Tabellen im Schema `public` sind durch Row Level Security (RLS) geschützt, alle 6 Storage-Buckets sind privat (`public = false`), anonyme Zugriffe auf Mitglieder-, Rechnungs-, Buchhaltungs- und vertrauliche Vorstandsdaten sind sauber blockiert, deaktivierte Admins erhalten über die zentrale Berechtigungsprüfung `my_permissions()` keine Rechte mehr, und alle 11 Dateien der Supabase Edge Functions auf CT 117 stimmen bytegenau (SHA256) mit dem Entwicklungsstand überein.

Gleichzeitig hat die erweiterte Prüfung von bislang nicht vollständig untersuchten Schichten (**Frontend/PWA, gemeinsam genutzte iPads & Festkasse, Notfall-Google-Apps-Script, KI-Worker-Routen, Cloudflare Pages Deployment, Softwarebibliotheken, Geschäftslogik und Betriebssystem-/Backup-Ebene**) **19 neue Sicherheitsbefunde (`SEC-025` bis `SEC-043`)** aufgedeckt, darunter **3 kritische (`P0`)** und **6 hohe (`P1`)** Risiken. Zusätzlich bleibt der aus `SP-2026-002` bekannte Befund **`SEC-023`** (fehlende serverseitige GoBD-Sperrtrigger und fehlerhafte RBAC-RPC in `process-bank-mails`) weiterhin offen, und auf dem produktiven Branch `origin/main` ist der alte Entwicklungsstand (`a66ee88` inkl. unbereinigter Historie) noch aktiv.

### Wichtigste Erkenntnisse auf einen Blick
1. **Notfall-Vermietung über GAS manipulierbar (`SEC-025`, P0):** Über den öffentlichen Proxy-Endpunkt `?action=notfallVermietung` lassen sich über versteckte `action`-Felder (`updateSettings`, `markSynced`) im Notfall-Google-Script die gespeicherte IBAN, der Mietpreis und Mail-Verteiler ohne Anmeldung überschreiben sowie ungesyncte Buchungen als erledigt markieren; zudem können über clientgesteuerte Felder gefälschte QR-Rechnungen und E-Mails über das Vereins-Gmail-Konto versendet werden.
2. **Kontoübernahme von Vorstand/Admin über Standblatt-Inbox (`SEC-026`, P0):** Ein reguläres Vereinsmitglied kann beim Standblatt-Upload beliebige Texte in `contest_ocr_logs` eintragen. Öffnet ein Vorstandsmitglied die Inbox, führt ungesicherter HTML-Code zu **Stored XSS** (`SEC-026`), und ein Klick auf das Standblatt-Foto sendet das Vorstands-JWT ungeprüft an die vom Mitglied hinterlegte URL.
3. **DOM-XSS auf der öffentlichen Website (`SEC-027`, P0):** Der URL-Parameter `?auth_session=` wird ohne Signatur- oder Inhaltsprüfung in `localStorage` gespeichert und im Header jeder Website-Seite sowie in der Upload-App unescaped in das DOM geschrieben.
4. **Unsichere Abmeldung auf gemeinsam genutzten iPads (`SEC-028`, P1):** Nach dem Abmelden im Vorstandsportal bleibt die Mitglieder-Sitzung inkl. 6-stelligem PIN (`user.lizenz`) in `localStorage`. Beim nächsten Öffnen der PWA meldet sich die App automatisch wieder als der vorherige Benutzer an. Auch Caches, Sitzungstranskripte und ein KI-Token bleiben nach dem Logout erhalten.
5. **KI-Worker- & Deployment-Lücken (`SEC-029`–`SEC-033`, P1):** Im Vorstands-Worker fehlen Modul-Berechtigungsprüfungen für `archiv` (inkl. D1-Zugriff auf Vorstandsprotokolle für fachfremde Vorstände) und eine exakte URL-Sperre beim `homeassistant-api`-Proxy. Cloudflare Pages (`sps-b55.pages.dev`) liefert das gesamte Repository inklusive Dokumentation und Backend-Quelltext aus. Veraltete CDN-Bibliotheken (`pdf.js 3.11.174` mit bekannter Code-Ausführungslücke CVE-2024-4367, `xlsx 0.18.5`) und ungepinnte Skripte laufen ohne SRI und ohne `Content-Security-Policy`, und vier veraltete Worker sind weiterhin online.

**Ehrliche Gesamteinschätzung:** Da der Proxmox-Hypervisor, der Internet-Router, das Cloudflare-Dashboard und externe Backups im Read-Only-Auftrag nicht direkt einsehbar waren, wird keine pauschale Sicherheitsnote vergeben. **Für einen produktiven Go-Live auf `sportschuetzen-muhen.ch` sollten zuerst die 3 `P0`- und 6 `P1`-Befunde sowie der `origin/main`-Switch behoben und durch Nachtests bestätigt werden.**

---

## 2. Prüfziel und Umfang

Ziel von **`SP-2026-003`** ist die systematische Untersuchung des Gesamtsystems **Sportschützen Muhen** auf externe und interne Angriffsvektoren in den zehn definierten Prüfbereichen (`SP3-01` bis `SP3-10`) sowie aus drei Rollenperspektiven (Externer Angreifer, reguläres Vereinsmitglied, kompromittiertes Endgerät/Container), aufbauend auf `SP-2026-001` und `SP-2026-002`.

**Eingehaltene Sicherheitsregeln:**
* Strikter Verzicht auf jegliche Änderungen an Dateien, Datenbanken, Policies, RPCs, Edge Functions, Cloudflare-Konfigurationen, Proxmox, Containern oder Benutzerkonten.
* Keine Weitergabe von Passwörtern, API-Keys, Tokens, Secrets oder geheimen GAS-URLs in diesem Bericht.
* Keine aggressiven Scans, keine Lasttests und ausdrücklicher Ausschluss von Prompt-Injection-, Modell- oder Dokumentenmanipulations-Tests im KI-Bereich (`SP3-08`).

---

## 3. Geprüfte Systemversionen & Versionsvergleich

| Komponente | Geprüfter Repository-Stand (`8252dab`) | Produktiver Live-Stand (`2026-11-24`) | Abweichung / Bewertung |
| :--- | :--- | :--- | :--- |
| **Git Branch `migration-supabase`** | `8252daba27fdd109d38c6c7656af34a3975233ad` (`2026-11-20 21:04 +0100`, 5 Commits ab `fb44681`) | Identisch mit `origin/migration-supabase` (`8252dab`) | Synchron; keine uncommitteten Änderungen vor Berichterstellung |
| **Git Branch `origin/main`** | Lokales `main` bei `90d682f` | `origin/main` bei `a66ee88d4fb07c8ef24d238002cfd3fe9b32147e` (`210` Commits) | **Abweichung:** `origin/main` enthält noch den alten GAS-Stand & Alt-Historie (`SEC-008`, `SEC-019`) |
| **GitHub Pages (`sportschuetzen-muhen.github.io/sportschuetzen/`)** | `.github/workflows/pages.yml` (`migration-supabase`) | Liefert alten `origin/main`-Stand (`a66ee88`: `app.js` nutzt noch `termine` & `github-dropdown-refresh`) | **Abweichung:** Alter Produktionsstand noch live bis zum Go-Live-Switch |
| **Cloudflare Pages (`sps-b55.pages.dev`)** | `.github/workflows/pages.yml` schliesst `docs/`, `supabase/`, `server.js` aus | Liefert `migration-supabase`-Stand **ab Repo-Root** inkl. `docs/`, `AGENTS.md`, `supabase/`, `server.js` (`HTTP 200`) | **Abweichung (P1):** Root-Exposition sensibler Projekt- & Doku-Dateien (`SEC-030`) |
| **Infomaniak Hosting (`www.sportschuetzen-muhen.ch` / Apex)** | – | `www` (`5.148.169.160`, Apache `200`, ohne Security-Header); Apex (`84.16.66.164`) mit `SEC_E_UNTRUSTED_ROOT` | **Abweichung (P3):** Alte Website vor DNS-Cut-Over, Apex-TLS fehlerhaft (`SEC-024`) |
| **Supabase Edge Functions (CT 117)** | 9 produktive Funktionen + 2 `_shared` (`supabase/functions/`) | **11 / 11 Dateien byte-identisch** (SHA256-verifiziert auf `/opt/supabase/docker/volumes/functions/`) + Standard-`main`/`hello` | **Synchron (100 %)** |
| **Cloudflare Workers (aktiv)** | `WORKER/v1-vorstand.js` & `WORKER/sportschuetzen-website-worker.js` (per `.gitignore` lokal) | `v1-vorstand-api` (`2026-11-20-v12-consolidated-r2-rental-whisper-ai`), `sportschuetzen-website-worker` (`2026-11-20-v2-public-edge-proxy`) | Live-Header bestätigen die konsolidierte v12/v2-Generation |
| **Cloudflare Workers (Legacy)** | `WORKER/worker_github-dropdown-refresh.js` (zur Abschaltung vorgesehen) | `github-dropdown-refresh` (`400`), `sportschuetzen-whisper` (`405`), `termine` (`200`), `jahresmeisterschaft-muhen` (`200`, 37'556 B) aktiv; `gruppe` (`404`) | **Abweichung (P1):** 4 Alt-Worker produktiv erreichbar (`SEC-032`, `SEC-024`) |
| **Proxmox CT 117 (`supabase-verein`)** | Migrationen `01`–`144` (lokal bereinigt um sensitive Seeds) | Debian GNU/Linux 13 (`trixie`), Kernel `7.0.14-25-pve`, 11 Docker-Container (`Up 4 days (healthy)`) | Docker-Images: Postgres `17.6.1.136`, GoTrue `v2.196.0`, PostgREST `v14.17`, Storage `v1.74.0`, Edge-Runtime `v1.76.2`, Envoy `v1.39.1`, Studio `2026.09.07`, Supavisor `2.9.12`, Realtime `v2.134.10`, Meta `v0.99.0`, Imgproxy `v3.31.4` |

---

## 4. System- und Komponentenübersicht (Inventar)

| Komponente | Zweck | Technologie & Version | Betrieb | Bekannte Schnittstellen | Authentifizierung | Relevante Berechtigungen | Abhängigkeiten |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Vereins-Website** | Öffentliche Infos, Resultate, Galerie, Vermietungsformular, Mitgliederbereich (`intern.html`) | HTML5, Vanilla JS, CSS, Service Worker (`sw.js` v15) | Test (`sps-b55.pages.dev`) / Legacy (`www`, GH Pages) | Supabase REST/Storage/Edge, `sportschuetzen-website-worker` | `SUPABASE_ANON_KEY`; für `intern.html` Supabase-JWT + `sm_member_session` | `anon` (Minimal-Grants/RPCs) bzw. `authenticated` (`member`) | Supabase CT 117, Website-Worker, OneSignal |
| **Mitglieder-PWA** | Schiess-App (`index.html`, `app.js`, `app/*`), RSVP, Standblatt-Upload, eigene Rechnungen | Vanilla JS PWA, `manifest.json`, OneSignal SDK v16 | Test / Produktiv-Vorbereitung | Supabase REST/Auth/Edge, `v1-vorstand-api` (`standblatt`, `resultate`), `sportschuetzen-website-worker` | Supabase-JWT via E-Mail/Passwort, Magic-Link oder 6-stelligen PIN (`verify_member_pin`) | `authenticated` (`member`), `rbac_allows` für Board-Hinweise | CT 117, `v1-vorstand-api` (R2, Gemini), OneSignal |
| **Vorstandsportal** | Vereinsverwaltung (`vorstand/index.html`, `vorstand/js/*`) | SPA, Bootstrap `5.3.0`, CDN-Libs (`pdf.js`, `xlsx`, `jspdf`, `chart.js`, `sortablejs`, `mammoth`, `html2canvas`) | Test / Produktiv-Vorbereitung | Supabase REST/Storage/Edge, `v1-vorstand-api` (`news`, `archiv`, `whisper`, `vermietung`, `resultate`, `standblatt`) | Supabase-JWT (`portal_*` + `sb-supabase-muhen-auth-token`) | Granulare RBAC (`7` Rollen, `149` `role_permissions`, `admin` `*`) | CT 117, Cloudflare Workers, Immich, Infomaniak |
| **Festkasse** | POS-Kasse für Schützenstube/Feste (`kasse/index.html`, `kasse/sw.js` v20) | Offline-First PWA, IndexedDB (`FestkasseDB`), RaiseNow TWINT Widget, Epson ePOS | Test / Lokal-iPad | `pos-print` Edge Function, `system_app_configs` (`festkasse_printer_cert`), RaiseNow | **Keine App-Login-Sperre**; optionales `localStorage`-JWT für `pos-print` | `anlaesse.view`/`.manage` oder `member_festkasse_enabled` | CT 117 (`pos-print`), LAN-Drucker `192.168.68.200–209`, RaiseNow |
| **Supabase (CT 117)** | Single Source of Truth (DB, Auth, Storage, Edge Functions, Studio) | Docker-Stack auf Debian 13 LXC (`192.168.68.117`), Postgres `17.6`, GoTrue `v2.196.0`, Envoy `v1.39.1` | Produktiv / Pilot | HTTPS via Cloudflare Tunnel (`supabase-muhen.danfamily.uk`), LAN `:8000`, `:5432`, `:6543` | GoTrue JWT (HS256/JWKS), Basic Auth + Cloudflare Access für Studio | `anon`, `authenticated`, `service_role`, `postgres` | Proxmox Host «Medion», CT 112 (`cloudflared`), Infomaniak SMTP |
| **Datenbank & Storage** | 84 `public`-Tabellen, 5 Views, 72 Custom-Funktionen, 6 private Storage-Buckets | PostgreSQL `17.6` + `pgvector` + `pg_cron` + `pg_net` | Produktiv / Pilot | PostgREST `/rest/v1/*`, Storage API `/storage/v1/*` | RLS + Spalten-/Funktions-Grants | Strikt `rbac_allows()` / `auth.has_role()` / `current_member_person_number()` | GoTrue `auth.users`, Edge Functions |
| **Edge Functions** | 9 produktive Server-Funktionen (`send-email`, `generate-pdf`, `process-bank-mails`, `immich-sync`, `immich-upload`, `pos-print`, `sync-calendar`, `export-results-excel`, `send-push-notification`) | Deno `supabase/edge-runtime:v1.76.2` | Produktiv (`11/11` synchron) | `/functions/v1/*`, Infomaniak SMTP/IMAP, Gmail/Calendar OAuth, Immich, OneSignal, LAN-Drucker | `service_role` oder User-JWT + DB-RBAC / `is_active` | Modulgenaue `.manage`/`.view`-Prüfungen (`process-bank-mails` defekt: `SEC-023`) | CT 117 Postgres/Storage, Infomaniak, Google, Immich, OneSignal |
| **Cloudflare Edge** | Tunnel (`proxmox` auf CT 112), Zero Trust Access (`dashboard_2FA`), Workers, R2 (`MY_BUCKET`), D1, Pages (`sps-b55.pages.dev`) | Cloudflare Workers / Pages / Access / Tunnel | Produktiv + Test + Legacy | `supabase-muhen.danfamily.uk`, `immich-muhen.danfamily.uk`, `*.workers.dev`, `sps-b55.pages.dev` | Access 2FA auf Studio `/`; Bearer-JWT auf `v1-vorstand-api` | Worker-Secrets (`GEMINI_API_KEY`, `GROQ_PROXY_TOKEN`, `GITHUB_TOKEN`, `META_ACCESS_TOKEN`, R2) | CT 112, CT 117, CT 116, GAS, GitHub, Meta |
| **Google Apps Script (GAS)** | `notfall_vermietung_GAS`, `Haus-Kalender`; plus 12 lokale Legacy-Ordner in `GAS/` | Google Apps Script Web Apps | Produktiv (Notfall/Kalender) + Legacy | Aufruf durch `sportschuetzen-website-worker`, `v1-vorstand-api` (Sync), Legacy-Worker | **Keine Auth** auf `notfall_vermietung_GAS` (`doGet`/`doPost`) | Zugriff auf Notfall-Sheet, Google Calendar, Gmail-Versand | Google Workspace/Gmail `sportschuetzen.muhen@gmail.com`, `api.qrserver.com` |
| **Immich Server** | Fotoarchiv, Alben & Synchronisation (`immich-muhen.danfamily.uk`) | Immich Server (separater Container/CT 116, `192.168.68.120`) | Produktiv | Öffentlich HTTPS ohne Cloudflare Access; Proxy über Website-Worker & `immich-sync`/`immich-upload` | Immich Login / Share-Keys / API-Key (`system_app_configs` + Edge Env) | `galerie.view`/`.manage`, `admin` für `immich_api_key` | Cloudflare Tunnel, Website-Worker, Edge Functions |
| **OneSignal** | Web-Push-Mitteilungen an Mitglieder/Vorstand | OneSignal Web SDK v16 (`OneSignalSDKWorker.js`) | Produktiv | Browser Service Worker + Edge Function `send-push-notification` | App-ID öffentlich; REST Key in `system_app_configs` | `push.manage` / `mail.manage` / `admin` | OneSignal Cloud, CT 117 |
| **Paperless-NGX** | Langzeitarchiv (im Konzept vorgesehen) | Self-Hosted auf Proxmox | Konzipiert / optional | Statusfelder `paperless_status`/`paperless_id` in DB/Edge | Nicht im aktiven Worker/Edge-Flow direkt angebunden | – | Proxmox Host |
| **Proxmox & Backup** | Virtualisierungshost «Medion» (`192.168.68.61`), CT 117, CT 112, CT 116 | Proxmox VE (Host nicht direkt geprüft), LXC unprivilegiert | Produktiv | SSH auf CT 117; Host-Ebene & PBS nicht direkt zugänglich | SSH Key + PasswordAuth auf CT 117 | Siehe Kapitel 10 (nicht prüfbare Bereiche) | Physischer Host / Netzwerk / Router |

---

## 5. Verwendete Prüfmethoden

* **Statische Quellcodeanalyse:** Vollständige Auswertung von HTML/JS-Frontends (`index.html`, `app.js`, `app/*`, `sportschuetzen-website/frontend/*`, `vorstand/*`, `kasse/*`), Cloudflare Workers (`WORKER/*`), Supabase Edge Functions (`supabase/functions/*`), GAS-Skripten (`GAS/*`) und `.github/workflows/pages.yml`.
* **PostgreSQL-Metadaten- & Policy-Prüfung:** Read-Only-Abfragen gegen `pg_tables`, `pg_policies`, `pg_proc`, `pg_trigger`, `pg_constraint`, `pg_settings`, `information_schema`, `storage.buckets`, `storage.objects`, `auth.users`, `auth.sessions`, `auth.mfa_factors` und `cron.job`.
* **Kontrollierte Isolationstests (`ROLLBACK`):** Simulation von Rollen (`authenticated` als reines Mitglied, Teil-Vorstandsrolle `jungschuetzenleiter` und deaktivierter Admin `d.hunziker`) innerhalb von `BEGIN ... ROLLBACK`-Transaktionen auf CT 117 ohne dauerhafte Schreibvorgänge.
* **Passive HTTP-, TLS-, DNS- & Hash-Prüfung:** `curl -I`/Body-Preview auf öffentliche Endpunkte, `Resolve-DnsName` für DNS/SPF/DMARC, SHA256-Hashvergleich aller 11 Edge-Function-Dateien zwischen Repo und CT 117.
* **System- & Container-Inspektion (CT 117):** Auslesen von `sshd -T`, `ss -tulpn`, `ufw status`, `iptables -S`, `docker inspect`, `/proc/1/uid_map`, `apt list --upgradable`, `df -h`, Crontabs und Dateiberechtigungen.

---

## 6. Ergebnisse je Prüfbereich (`SP3-01` bis `SP3-10`)

### 6.1 SP3-01 – Website, Frontend, PWA & gemeinsam genutzte Geräte

* **XSS / DOM-XSS / HTML-Injection:**
  * **Kritische Durchbrüche:** `?auth_session=` DOM-XSS in `auth-session.js` + `components.js` + `app/upload.js` (**`SEC-027`**, P0) und Stored XSS vom Mitglied ins Vorstandsportal über `contest_ocr_logs` in `jahresmeisterschaft-inbox.js` (**`SEC-026`**, P0).
  * **Breite Frontend-Fläche (`SEC-033`, P1):** In `app.js`, `app/app_gruppe.html`, `app/app_jm.html`, `app/app_mannschaft.html` und `kasse/kasse.js` werden dynamische DB-/API-Werte (`t.titel`, `t.details`, `t.dokument_url`, Teilnehmer-/Wählernamen, `err.message`) ohne `escapeHtml` in `innerHTML`/`insertAdjacentHTML` gerendert; in 9+ Vorstands- und Website-Dateien wird `escapeHtml(...)` fälschlich in JS-Strings innerhalb von `onclick="..."` verwendet; der Eigenbau-Sanitizer in `main.js`/`galerie.js` deckt `svg`/`math`/`foreignObject`/`formaction` nicht ab; `news.js:437,750` parst HTML vor Sanitisierung.
  * *Positiv:* Vermietung (`vermietung-list.js`, `rental-mail-layout.js`), Kontaktformular und Umfragen-Auswertung (`umfragen-eval.js`) nutzen konsequent `escapeHtml`; `eval`/`new Function` fehlen vollständig.
* **URL-Verarbeitung, Open Redirects & Header:**
  * *Positiv:* `app.js:31-63` (`isTrustedRedirectUrl`) prüft `redirect`/`returnUrl` sauber gegen vertrauenswürdige Origins (kein klassischer Open Redirect).
  * *Negativ:* `raw_response.fileUrl` erhält ungeprüft das Admin-JWT (`SEC-026`); `?auth_session=` überträgt die PIN (`lizenz`) im Query-String (`SEC-037`); `galerie.js` reicht `?immichHost=` an den Worker weiter (`SEC-043`); `Content-Security-Policy`, `X-Frame-Options` und HSTS fehlen auf `sps-b55.pages.dev` und Infomaniak (`SEC-031`); `sps-b55.pages.dev` exponiert Repo-Root-Dateien (`SEC-030`).
* **PWA, Service Worker & gemeinsam genutzte Geräte (iPad / Schützenstube / Festkasse):**
  * **Kritisches Logout-Versagen (`SEC-028`, P1):** `vorstand/js/auth.js:801-831` löscht `sportschuetzen_user` (inkl. Klartext-PIN `user.lizenz`) nicht -> `app.js:1425-1452` meldet den vorherigen Benutzer beim nächsten Öffnen von `index.html` automatisch wieder an! Zudem verbleiben `archiv_ai_token`, `portal_cache_v2_*` (ganze Mitgliederliste), `mr_active_transcripts` (Sitzungsprotokolle), `sportschuetzen_members_cache`, `sportschuetzen_termine_cache` und `bh_*` in `localStorage`; `OneSignal.logout()` läuft in eine Race Condition vor `location.reload()`.
  * **Service Worker:** `sportschuetzen-website/frontend/sw.js:59` schliesst fremde Origins (Supabase/Workers) sauber aus, cached jedoch Same-Origin-HTML/JSON (`intern.html`, `berichte.json`) dauerhaft ohne Logout-Wipe. `kasse/sw.js:69-145` besitzt keinen frühen Origin-Check (`SEC-041`).
  * **Festkasse (`SEC-041`, P2):** `/kasse/index.html` besitzt keine PIN-/Login-Sperre (jeder Nutzer am iPad kann TWINT-PayLink ändern, Z-Berichte fahren und über `epos-print.js` ein verbliebenes Vorstands-JWT mitnutzen; `FestkasseDB` speichert Daten dauerhaft unverschlüsselt und seeded Demo-Telefonnummern/Namen in `kasse/db.js`).

#### Konkrete Testfälle für Login, Logout & Benutzerwechsel auf Shared Devices (iPads)

| Test-ID | Szenario | Prüfschritte (gefahrlos auf Test-iPad) | Soll-Ergebnis | Ist-Befund (Code-Analyse) |
| :--- | :--- | :--- | :--- | :--- |
| **`TF-PWA-01`** | Vorstands-Logout → PWA-Wechsel | 1. Über `index.html` anmelden.<br>2. Ins Vorstandsportal wechseln.<br>3. Im Vorstandsportal `Abmelden` (`doLogout`) klicken.<br>4. `index.html` erneut aufrufen. | Benutzer bleibt vollständig abgemeldet; Anmeldeseite erscheint ohne aktive Session. | **FEHLGESCHLAGEN (`SEC-028`):** `sportschuetzen_user` inkl. `user.lizenz` bleibt in `localStorage`; `app.js` führt stilles Auto-Re-Login durch. |
| **`TF-PWA-02`** | App-Logout → `localStorage`-Inspektion | 1. Als Vorstand `archiv.js`, `meeting-recorder.js` und `mitglieder` öffnen.<br>2. In `app.js` oder `vorstand/` abmelden.<br>3. DevTools → Application → `localStorage` prüfen. | `0` personenbezogene Daten, `0` Transkripte, `0` API-Tokens im `localStorage`. | **FEHLGESCHLAGEN (`SEC-028`):** `archiv_ai_token`, `portal_cache_v2_*`, `mr_active_transcripts`, `sportschuetzen_members_cache`, `portal_*` bleiben erhalten. |
| **`TF-PWA-03`** | Benutzerwechsel A → B (OneSignal) | 1. Benutzer A meldet sich an (OneSignal Login), danach Logout.<br>2. Benutzer B meldet sich im selben Browser an. | `OneSignal.logout()` vor Reload abgeschlossen; Push-Tags gehören exklusiv zu B. | **FEHLGESCHLAGEN (`SEC-028`):** `app.js` lädt Seite vor Abschluss von `OneSignal.logout()` neu; `auth.js`/`auth-session.js` rufen `OneSignal.logout()` gar nicht auf. |
| **`TF-PWA-04`** | Festkasse nach Vorstands-Nutzung | 1. Vorstandsmitglied nutzt Portal auf Kassen-iPad.<br>2. Öffnet `/kasse/index.html` ohne separates Kassen-Login. | Kasse fordert eigene Authentifizierung/PIN; Einstellungen (TWINT) geschützt. | **FEHLGESCHLAGEN (`SEC-041`):** Keine Kassen-PIN; `epos-print.js` nutzt Vorstands-JWT mit; TWINT-PayLink frei editierbar. |
| **`TF-PWA-05`** | Service-Worker-Cache nach Logout | 1. `intern.html` und `vorstand/` besuchen, abmelden, DevTools CacheStorage prüfen. | Keine API-Responses von Supabase im Cache; Same-Origin-Cache beim Logout bereinigt. | **TEILBESTANDEN:** Keine Supabase-API-Daten im SW-Cache, aber `frontend/sw.js` leert Same-Origin-Dateien nicht beim Logout und `kasse/sw.js` prüft Origin nicht vorab. |

---

### 6.2 SP3-02 – Authentifizierung und Session-Sicherheit

**Vollständige Authentifizierungs-Lebenszyklusprüfung (ohne Eingriffe in Produktivkonten):**

| Lebenszyklus-Phase | Geprüfte Implementierung (CT 117 / Code) | Festgestelltes Sicherheitsniveau & Befunde |
| :--- | :--- | :--- |
| **1. Login (E-Mail/Passwort)** | GoTrue `v2.196.0`, `password_encryption = scram-sha-256`, `vorstand/js/auth.js` + `resolve_login_identifier()` | Starke Passwort-Hashing- und Lookup-Härtung (`SEC-011` behoben). |
| **2. Login (6-stelliger PIN)** | `verify_member_pin(identifier, address_number)` -> serverseitige `pin_<pn>@pin.sportschuetzen-muhen.local` Erstellung/Passwort-Sync | Funktioniert ohne `person_number`-Fallback; IP-Rate-Limit aktiv (`RT-09`, `RT-16`). Restrisiko: schwacher 6-stelliger Faktor (`SEC-021`), PIN im `?auth_session=`-Query-String (`SEC-037`). |
| **3. Logout** | `supabase.auth.signOut()` in `app.js`, `vorstand/js/auth.js`, `auth-session.js` | Serverseitiger Refresh-Token-Widerruf via GoTrue vorhanden, aber clientseitiges `localStorage`-Clearing defekt (`SEC-028`) und `auth-session.js` ohne `await`. |
| **4. Passwort-Reset** | `supabase.auth.resetPasswordForEmail()`, `GOTRUE_MAILER_AUTOCONFIRM=false`, `GOTRUE_URI_ALLOW_LIST` | Solide, jedoch enthält `GOTRUE_URI_ALLOW_LIST` weiterhin `http://localhost:8085/*` und `http://localhost:3000/*` (`SEC-021`/`SEC-037`). |
| **5. E-Mail-Wechsel** | GoTrue `MAILER_URLPATHS_EMAIL_CHANGE`, `handle_auth_user_sync` | Codeseitig geschützt (`SEC-012`); Live-Test mit dediziertem Testkonto im Read-Only-Mandat offen. |
| **6. Registrierung & Aktivierung** | `GOTRUE_DISABLE_SIGNUP=false`, Trigger `trg_enforce_known_member_or_admin_signup` | **Verifiziert (`RT-20`):** Trigger erzwingt nicht-leere E-Mail (`v_clean_email = ''` -> `42501`), blockiert `pin_*`-E-Mails und unbekannte Adressen. Jedoch `GOTRUE_EXTERNAL_PHONE_ENABLED=true` & `GOTRUE_SMS_AUTOCONFIRM=true` unnötig aktiv (`SEC-037`). |
| **7. Einladung neuer Benutzer** | `save_admin_profile` (`logins.manage`), `admin`-Schutz (`user_has_admin_role`) | Sauber abgesichert (`RT-11`). |
| **8. Session-Laufzeiten** | `GOTRUE_JWT_EXP = 3600` (1 Stunde); `auth.sessions`: 5 aktive Sessions (`2026-11-14` bis `2026-11-21`) | Access-Token-Laufzeit 1 h solide; **keine** absolute Session-Timebox oder Inaktivitätssperre konfiguriert (`SEC-037`, Sessions > 10 Tage gültig). |
| **9. Refresh Tokens & parallele Sitzungen** | Standard GoTrue Token-Rotation | Aktive Live-Tests zur parallelen Sitzungs-Invalidierung mangels Testkonten nicht durchgeführt (Kapitel 10). |
| **10. Deaktivierung & Rechteentzug während aktiver Sitzung** | `public.rbac_allows()`, `auth.has_role()`, `public.is_deactivated_admin()` | **Kern-RBAC wirksam:** `d.hunziker` (`is_active=false`) erhält trotz vorhandenem `{vorstand}`-Eintrag in `user_roles` (`granted_at 2026-11-20`) `my_permissions() = {}` und `0` Rechnungen. **Lücke (`SEC-035`):** `public.get_member_pendenzen_count()` umgeht `is_deactivated_admin()` & Modul-RBAC und liefert `d.hunziker` sowie Fachfremden `board_total: 21` (inkl. überfälliger Rechnungen & Vermietungsanfragen). |
| **11. Verhalten nach Passwortänderung** | GoTrue Standardverhalten | Nicht live getestet (erfordert Testkonto-Mutation; Kapitel 10). |
| **12. Brute Force, Enumeration & MFA** | `auth_rate_limits` (10 Zeilen, inkl. globalem IP-Limit), `auth.mfa_factors = 0` | DB-Rate-Limit aktiv; E-Mail-Orakel in `resolve_login_identifier` mitigiert (`RT-09`, `RT-16`). **Keine MFA** bei allen 11 Benutzerkonten aktiv (`SEC-037`); GoTrue-eigene Rate-Limits & Cloudflare WAF nicht im Dashboard prüfbar. |

---

### 6.3 SP3-03 – Cloudflare, Netzwerk und externe Erreichbarkeit

* **DNS & TLS:**
  * `supabase-muhen.danfamily.uk` und `immich-muhen.danfamily.uk` lösen ausschliesslich auf Cloudflare-Anycast-IPs (`188.114.96.12`, `188.114.97.12` bzw. IPv6 `2a06:98c1:3120::c` / `3121::c`) auf. Kein direkter Ursprungs-Leak im DNS.
  * `sportschuetzen-muhen.ch` (`84.16.66.164`) liefert weiterhin ein nicht vertrauenswürdiges TLS-Zertifikat (`SEC_E_UNTRUSTED_ROOT`); `www.sportschuetzen-muhen.ch` (`5.148.169.160`, Apache) liefert `HTTP 200` ohne HSTS, CSP oder `X-Frame-Options` (`SEC-024`). SPF (`-all`) und DMARC (`p=reject`) sind stark konfiguriert.
* **Cloudflare Access, Tunnel & Workers:**
  * `https://supabase-muhen.danfamily.uk/` leitet sauber per `HTTP 302` auf Cloudflare Zero Trust Access (`dashboard_2FA`) um; die API-Endpunkte (`/auth/v1/*`, `/rest/v1/*`, `/functions/v1/*`, `/storage/v1/*`) passieren ohne Redirect (`SEC-020` wirksam).
  * `https://immich-muhen.danfamily.uk/` ist extern ohne vorgeschaltetes Cloudflare Access (`HTTP 200`) erreichbar (`SEC-039`).
  * **Cloudflare Pages (`sps-b55.pages.dev`):** Liefert `HTTP 200` ab Repo-Root inkl. `docs/SICHERHEITSPRUEFUNG_UND_FREIGABE.md`, `AGENTS.md`, `server.js`, `supabase/migrations/*.sql`, `supabase/functions/*/index.ts` (`SEC-030`) sowie ohne CSP/HSTS/`X-Frame-Options` (`SEC-031`).
  * **Alt-Worker (`SEC-032`):** Neben `v1-vorstand-api` (`v12`) und `sportschuetzen-website-worker` (`v2`) sind **4 Alt-Worker weiter live**: `sportschuetzen-whisper` (`HTTP 405`, offener POST-Whisper-Endpunkt), `jahresmeisterschaft-muhen` (`HTTP 200`, 37'556 B JSON), `termine` (`HTTP 200`) und `github-dropdown-refresh` (`HTTP 400`).
* **CT 117 LAN-Exposition:** Ports `22`, `5432`, `6543` und `8000` lauschen auf `0.0.0.0` / `[::]` bei inaktiver Host-Firewall (`SEC-039`).
* **Benötigte Informationen für eine abschliessende Prüfung:**
  1. Export/Screenshots der Cloudflare-Dashboard-Konfiguration: WAF-Regelsätze, Rate-Limiting-Regeln, Bot-Fight-Mode, Access-Policies (genaue E-Mail-/Bypass-Regeln), aktive Worker-Routen & R2-Bucket-Einstellungen.
  2. Konfiguration von CT 112 (`cloudflared` Ingress-Regeln `/etc/cloudflared/config.yml`).
  3. Router-/NAT-/UPnP- und IPv6-Firewall-Status auf dem Internet-Router des Standorts (Bestätigung, dass keine Portweiterleitungen auf `192.168.68.117`, `.120` oder `.61` bestehen).

---

### 6.4 SP3-04 – Supabase und Datenbank (inkl. expliziter Prüfung `SEC-023`)

* **Bestätigte Wirksamkeit aus `SP-2026-001`/`SP-2026-002`:**
  * `TABLES_NO_RLS = 0` (`84 / 84` Tabellen geschützt), `PUBLIC_BUCKETS = 0` (`6 / 6` Buckets privat), `SECDEF_DYNAMIC_SQL = 0`.
  * `anon`-Spalten-Grants auf `jm_seasons`, `jm_shooters`, `contest_results` schliessen `raw_grid`, `person_number`, `jahrgang` und `notes` sauber aus (`0` PII-/PIN-Leaks für `anon`).
  * `gallery_photos.detected_persons` für `visibility = 'public'` liefert `0` Treffer.
* **Ausdrückliche Prüfung des offenen Befunds `SEC-023`:**
  * **Status: Weiterhin 100 % OFFEN.**
    1. **Fehlende GoBD-Sperrtrigger:** `pg_trigger` auf CT 117 bestätigt, dass auf `public.invoices` und `public.invoice_positions` **kein** `BEFORE UPDATE`/`BEFORE DELETE`-Schutztrigger existiert (einzig `trg_invoice_payments_sync` auf `invoice_payments` ist aktiv).
    2. **Fehlerhafte RBAC-RPC in `process-bank-mails`:** `pg_proc` bestätigt `USER_HAS_PERMISSION_EXISTS = 0`; `supabase/functions/process-bank-mails/index.ts:555` ruft weiterhin das nicht existierende `user_has_permission` auf (`fail-closed` für Portal-Benutzer-JWTs).
    3. **Unsicherer Token-Vergleich:** `process-bank-mails/index.ts:564` prüft weiterhin `authHeader.includes(supabaseServiceKey)` statt striktem `===`. Bei leerem `SUPABASE_SERVICE_ROLE_KEY` ergäbe `.includes("")` immer `true` (Auth-Bypass).
* **Neue DB-Befunde:**
  * `sync_invoice_payments_status()` (an `anon`+`authenticated` als `EXECUTE` erteilt, Trigger-Funktion) und `log_mail_sent(...)` (nur `service_role`) sind `SECURITY DEFINER` **ohne** `SET search_path` (`SEC-035`).
  * View `public.v_board_members_public` besitzt im Gegensatz zu den übrigen 4 Views kein `security_invoker = on` (`SEC-035`; zwar nur `7` öffentliche Vorstands-Namen/Avatare, aber Inkonsistenz).
  * `public.get_member_pendenzen_count()` und `public.get_system_mail()` (`SEC-035`), `poll_responses_log`/`contest_ocr_logs` (`SEC-034`, `SEC-026`), `members_backup_pre_access_20261107` (84 Zeilen ohne `anon`/`authenticated`-Grants, Altlast im `public`-Schema, `SEC-042`), Bucket `club-documents` ohne `allowed_mime_types` (`SEC-042`), `vereins-dokumente` `SELECT`-Policy für `member` (`0` Objekte, `SEC-042`).

---

### 6.5 SP3-05 – Geschäftslogik und Datenintegrität

| Fachbereich | Serverseitige Kontrollen (Positiv) | Festgestellte Lücken / Manipulationspfade |
| :--- | :--- | :--- |
| **Rechnungen & Zahlungen** | `record_invoice_payment()` prüft `rbac_invoicing_write()`, Betrag `> 0`, sperrt `storniert` und verbucht automatisch im Journal (`accounting_journal`). | `SEC-023` (keine GoBD-Sperrtrigger auf `invoices`/`invoice_positions`); `SEC-034c` (kein `FOR UPDATE`-Lock auf `invoices`, keine Prüfung auf Überzahlung über `open_amount`, keine `CHECK`-Constraints auf Beträge/Mengen in `invoices` & `invoice_positions`). |
| **Jahresbeitrag** | `calculate_member_contributions` serverseitig geschützt; `UNIQUE(person_number, year)` verhindert doppelte Jahresköpfe. | Verarbeitung über `RechnungsCore` erbt fehlende DB-GoBD-Trigger (`SEC-023`). |
| **Mitgliederverwaltung** | `apply_ssv_import_batch` und `members`-Writes strikt über `members.manage` geschützt. | `d.hunziker` besitzt weiterhin `{vorstand}`-Eintrag in `user_roles` (trotz `is_active=false`, `SEC-035`). |
| **Festkasse** | `pos-print` Edge Function prüft RBAC (`anlaesse.*` / `member_festkasse_enabled`) und Drucker-IPs `.200–.209`. | **`SEC-041`:** Fehlende Bediener-/Admin-PIN-Sperre auf dem Kassen-iPad (TWINT-PayLink und Z-Berichte ungeschützt), Cross-App-JWT-Mitnutzung in `epos-print.js`. |
| **Vermietungen** | `submit_public_rental_request()` berechnet Tarif `standard_tag` serverseitig (`300.00` CHF nicht manipulierbar) und prüft Datum `>= today`. | **`SEC-025` (P0):** Notfall-GAS erlaubt anonyme IBAN-/Preis-/Settings-Manipulation & `markSynced`. **`SEC-034b`:** TOCTOU-Doppelbuchung (kein Lock / kein `UNIQUE`-Index auf `start_date`) & kein Rate-Limit. **`SEC-038`:** `process-bank-mails` prüft weder SPF/DKIM/DMARC noch Ordner-Echtheit vor automatischer Schlüssel-Freigabe. |
| **Abstimmungen / Umfragen** | `poll_responses_member_write` bindet `lizenz` an `current_member_person_number()`; `UNIQUE(event_id, lizenz)` verhindert Doppelstimmen. | **`SEC-034d`:** RLS prüft weder `poll_events.aktiv = true` noch Fristende (Stimmänderung nach Schluss möglich); `poll_responses_log_member_insert` (`with_check = true`) erlaubt beliebiges Audit-Log-Spoofing (`RT-25` bestätigt!). |
| **Jahresmeisterschaft & Resultate** | `contest_results` und `jm_shooters` Schreibrechte strikt auf `.manage` beschränkt; `UNIQUE`-Constraints aktiv. | **`SEC-026` (P0):** Reguläre Mitglieder können über `contest_ocr_logs` Stored XSS und JWT-Diebstahl gegen Schützenmeister/Admins auslösen (`RT-25`). |
| **Schichtplanung** | `register_member_for_shift()` und `cancel_member_shift_assignment()` prüfen `auth.uid()` und Belegung. | **`SEC-034a`:** Kein `FOR UPDATE`-Lock auf `event_shifts` (Überbuchung bei Parallelausführung); `event_shift_assign_self_confirm` erlaubt per REST-`UPDATE` direkte Änderung von `shift_id` auf eine bereits volle Schicht. |
| **Interne Verwaltung & Audit** | `mail_logs` (152), `member_history` (420), `rental_status_logs` (33), `inventory_audit_log` (81), `document_generation_logs` (195) aktiv. | `send-push-notification` übernimmt `sent_by_user` vom Client (`SEC-043`); fehlendes KI-Audit-Logging im Worker (`SEC-036`). |

---

### 6.6 SP3-06 – Proxmox, Betriebssystem und Container (CT 117)

* **Positive Befunde auf CT 117 (`supabase-verein`):**
  * Unprivilegierter LXC-Container (`uid_map`: `0 -> 100000`, Bereich `65536`), `Seccomp=2`.
  * Alle 11 Docker-Container laufen ohne `--privileged` (`Priv=false`), mit `CapAdd=[]` und **ohne** gemountetes `/var/run/docker.sock`.
  * `/opt/supabase/docker/.env` sowie sämtliche Schlüssel in `/opt/muhen-ca/*.key` und `*.pfx` haben strikte Rechte `0600` (`root:root`).
  * Systempakete sind aktuell (`0` ausstehende `apt`-Upgrades am `2026-11-24`).
* **Festgestellte Härtungslücken auf CT 117 (`SEC-039`, P2):**
  * Host-Firewall `ufw` ist inaktiv (`INPUT ACCEPT`), obwohl `supabase-pooler` (`5432`, `6543`) und `supabase-envoy` (`8000`) auf `0.0.0.0` und `[::]` lauschen und PostgreSQL mit `ssl = off` läuft.
  * `sshd`: `PermitRootLogin without-password` ist gut, aber `PasswordAuthentication yes`, `X11Forwarding yes` und `AllowTcpForwarding yes` sind aktiv; `fail2ban` und `unattended-upgrades` sind nicht installiert.
  * `supabase-edge-functions` bindet `/opt/supabase/docker/volumes/functions` mit `:rw` (Schreibrecht auf alle Edge Functions statt `:ro`), und CT 117 sitzt ohne Egress-Filter im flachen LAN `192.168.68.0/24`.
* **Theoretische Angriffssimulation: «Was erreicht ein Angreifer nach Kompromittierung eines einzelnen Webcontainers?»**
  1. **Szenario A – Kompromittierung von `supabase-edge-functions` (Deno Runtime):**
     * *Sofort erreichbar:* Alle Umgebungsvariablen des Containers (`SUPABASE_SERVICE_ROLE_KEY`, `JWT_SECRET`, `SUPABASE_DB_URL`, `SMTP_PASS`, `GMAIL_REFRESH_TOKEN`, `GMAIL_CLIENT_SECRET`), wodurch vollständiger Lese-/Schreibzugriff auf **alle** Supabase-Datenbanken, `auth.users` und Storage-Buckets sowie auf das Vereins-Gmail- und Infomaniak-SMTP-Postfach besteht.
     * *Persistenz:* Durch den `:rw`-Mount von `/home/deno/functions` könnte Schadcode in andere Edge Functions (`send-email`, `generate-pdf`, `process-bank-mails`) geschrieben werden.
     * *Laterale LAN-Reichweite:* Direkter Zugriff auf interne Docker-Services (`supabase-db:5432`, `supabase-auth`, `supabase-storage`) sowie ins gesamte LAN `192.168.68.0/24` (Drucker `.200–.209`, Immich `.120`, Proxmox-Host `.61:8006`, weitere LAN-Geräte).
     * *Wirksame Grenze:* Kein Zugriff auf `/var/run/docker.sock` (nicht gemountet) und kein direkter Kernel-/Host-Root-Zugriff wegen unprivilegiertem LXC (`100000+`).
  2. **Szenario B – Kompromittierung eines Frontends (z. B. über XSS `SEC-026`/`SEC-027`):**
     * *Sofort erreichbar:* Browser-`localStorage` (`sb-supabase-muhen-auth-token` Admin-JWT, `archiv_ai_token`, `sportschuetzen_user`-PIN, `mr_active_transcripts`), damit Übernahme der jeweiligen Benutzer-/Admin-Rolle gegen Supabase & `v1-vorstand-api`.
     * *Wirksame Grenze:* Kein direkter Zugriff auf Betriebssystem CT 117, `SERVICE_ROLE_KEY`, andere Container, Proxmox oder Backups.

---

### 6.7 SP3-07 – Externe Schnittstellen und Drittanbieter

* **Produktives Frontend:** Enthält **keine** direkten `script.google.com`-Referenzen und keine aktiven Aufrufe auf Legacy-Worker mehr (`meeting-recorder.js` migriert nur alte `localStorage`-URLs).
* **Google Apps Script:** `notfall_vermietung_GAS/Code.js` ist kritisch verwundbar (`SEC-025`, P0) und übermittelt vollständige Mieter-PII inkl. QR-Payload an `api.qrserver.com`. Zudem liegen im lokalen, nicht getrackten `GAS/`-Ordner noch 4 Skripte mit alten OneSignal-Key-Präfixen (`os_v2_app_*`) — sofern der produktive Key in `system_app_configs` seit der GAS-Migration nicht rotiert wurde, besteht Rotationsbedarf (`SEC-038`).
* **Infomaniak SMTP/IMAP & `process-bank-mails`:** `process-bank-mails` wertet Mails im Ordner `Raiffeisen` (`ALL`) ohne DKIM/DMARC-Prüfung aus (`SEC-038`).
* **Immich:** `immich-sync`/`immich-upload` interpolieren `albumId`/`targetAlbumId` ohne UUID-Validierung in interne Immich-API-Pfade (`SEC-038`); Website-Worker erlaubt `..`-Pfadsegmente (`SEC-043`); Immich selbst steht ohne Cloudflare Access im Internet (`SEC-039`).
* **Cloudflare R2 & Meta Graph API & GitHub:** `get_standblatt` fehlt Ownership-/RBAC-Prüfung (`SEC-036`); `test_social` in `news` ist ohne `news.manage` abrufbar (`SEC-036`); GitHub Actions (`pages.yml`) nutzt saubere minimale OIDC-Rechte (`contents: read`, `pages: write`, `id-token: write`), allerdings ist `origin/main` noch alt (`SEC-008`).
* **OneSignal & RaiseNow:** OneSignal App-ID ist bestimmungsgemäss öffentlich, REST Key liegt geschützt in `system_app_configs`; RaiseNow TWINT-PayLink in `kasse` ist lokal manipulierbar (`SEC-041`).

---

### 6.8 SP3-08 – KI- und Dokumentenfunktionen (klassische Zugriffssicherheit)

*(Gemäss Auftrag ausschliesslich Prüfung von Authentifizierung, RBAC, Datentrennung, Key-Schutz, Logging und Kosten-/Missbrauchsschutz — keine Prompt-Injection- oder Modell-Tests.)*

* **Datentrennung Mitglied vs. Vorstand:**
  * *In PostgreSQL & Storage (Positiv, `RT-19` bestanden):* `documents`, `document_chunks`, `club-documents` und `search_archive_fulltext` (`SECURITY INVOKER`) trennen `members`- und `vorstand`-Dokumente zuverlässig (`0` Vorstands-Dokumente für ein reguläres Mitglied bei 818 gespeicherten Vorstands-Dokumenten).
  * *Im Worker `v1-vorstand.js` (Negativ, `SEC-029`, P1):* `module=archiv` prüft nur `requireBoard: true` (jedes beliebige Vorstands-`.view`-Recht genügt) statt `archiv.view`/`archiv.manage` und fällt in `action=ask` auf die ungeschützte Cloudflare-D1-Tabelle `protocol_chunks` zurück — damit können fachfremde Vorstände ohne Archivrecht vertrauliche Protokolle lesen, löschen (`deleteDocument`) und einlesen (`ingest`).
* **API-Key-Schutz:** `GEMINI_API_KEY` und `GROQ_PROXY_TOKEN` liegen serverseitig als Worker-Secrets. Jedoch erlaubt `archiv/ask` (`v1-vorstand.js:696-706`) clientseitig beliebige Pfade auf `homeassistant-api` / `api.groq.com` unter Mitsendung von `GROQ_PROXY_TOKEN` (`SEC-029`), und `vorstand/js/archiv.js` speichert unnötig ein `archiv_ai_token` im Browser-`localStorage` (`SEC-036`).
* **Weitere KI-Zugriffs-, Missbrauchs- & Audit-Lücken (`SEC-036`, P2):**
  * `module=resultate` steht jedem Mitglied offen und interpoliert `model` unvalidiert in die Gemini-API-URL (Kosten-Eskalation & URL-Manipulation); `news/generate_protocol` wirkt ohne `news.manage` als offener Freitext-Gemini-Proxy für alle Vorstandsrollen.
  * Fehlende Rate-Limits, fehlende Payload-Grössenlimits bei `vision_ocr`/`news/extract_pdf`/`resultate/ocr*`, kein serverseitiges KI-Audit-Log im Worker (`contest_ocr_logs` wird nur clientseitig befüllt), kaputter Healthcheck-Write mit `ANON_KEY` in `checkAndTestAiModels`, und frei konfigurierbare `mr-worker-url` in `meeting-recorder.js` (sendet Audio + JWT an beliebige Ziel-URL).

---

### 6.9 SP3-09 – Backups und Wiederherstellung

* **Feststellung auf CT 117 (`SEC-040`, P2):**
  * PostgreSQL läuft mit `archive_mode = off` und `archive_command = (disabled)` (kein WAL-Archiving / Point-in-Time-Recovery).
  * Auf CT 117 existiert **kein** lokaler `pg_dump`-Job und **kein** Storage-Backup-Script (weder in `/root` Crontab noch in `/etc/cron.d`, `/etc/cron.daily` oder `/etc/cron.weekly`).
  * Im Repository (`docs/`) existiert **kein** dokumentierter Wiederherstellungsprozess (Runbook) und kein Nachweis über einen erfolgreich getesteten Restore.
* **Nicht prüfbar:** Proxmox Backup Server (PBS) / Proxmox-Host-Snapshots, Backup-Verschlüsselung, Offsite-Kopien und Löschschutz (Immutability) auf Host-Ebene.
* **Dokumentierter Test-Restore-Plan für eine spätere, isolierte Testumgebung:**
  1. Neuen isolierten Test-LXC (ohne Internet-/Tunnel-Anbindung und mit deaktivierten E-Mail-/Push-/Cron-Jobs) aus dem jüngsten Proxmox-Backup von CT 117 wiederherstellen oder frischen PostgreSQL-17-Container starten.
  2. Falls separates DB-/Storage-Backup vorhanden: `.env`, `/opt/supabase/docker/volumes/storage/` und SQL-Dump (`pg_restore` / `psql`) in den Test-Container einspielen.
  3. Prüfen, ob alle `84` Tabellen, `auth.users` (`11`), `storage.objects` (`144`+`1149`+...) und Trigger (`enforce_known_member_or_admin_signup`, `sync_invoice_payments_status`) konsistent starten.
  4. Stichproben-Login über lokales Test-Interface sowie PDF-Abruf aus `operatives-storage` und `club-documents` verifizieren.
  5. Testzeit (`RTO`) und Datenaktualität (`RPO`) dokumentieren und Test-LXC anschliessend wieder löschen.

---

### 6.10 SP3-10 – Softwareabhängigkeiten und Build-Prozess

* **npm / Lockfiles / Source Maps:** Keine `package.json`/npm-Abhängigkeiten im Frontend-Build; im gesamten Repository wurden **keine `.map` Source Maps** gefunden (positiv).
* **Tatsächlich ausnutzbare CDN-Schwachstellen vs. Hinweise (`SEC-031`, P1):**
  * *Tatsächlich ausnutzbar:* `pdf.js 3.11.174` (`vorstand/index.html`, `app/upload.js`, `jahresmeisterschaft-import.js`, `resultate-import.js`) ist direkt von **CVE-2024-4367** betroffen (Arbitrary JS Execution beim Verarbeiten präparierter PDFs im Browser, z. B. bei Standblatt- oder Verbands-PDF-Importen). `xlsx 0.18.5` (`vorstand/index.html`) enthält bekannte Schwachstellen (**CVE-2023-30533** Prototype Pollution, **CVE-2024-22363** ReDoS) beim Import fremder Excel-Dateien. `sortablejs@latest` und `chart.js` (ohne Version) laden ungepinnt vom CDN ohne SRI.
  * *Härtungsbedarf (P2):* Alle übrigen 9+ CDN-Skripte (`@supabase/supabase-js@2`, `jspdf 2.5.1`, `bootstrap 5.3.0`, `signature_pad`, `html2canvas`, `mammoth`, `qrcode-generator`, `piexifjs`, `heic2any` teilweise) laden ohne `integrity` (SRI) und `crossorigin`.
* **Build- & Deployment-Prozess:**
  * `.github/workflows/pages.yml` filtert sauber nach `_site/` (entfernt `docs/`, `supabase/`, `server.js`, `*.bak*`), lässt aber noch `sportschuetzen-website/frontend/docs/BILDER_OPTIMIERUNG.md` und 12 ungenutzte JS-Stubs durch (`SEC-043`).
  * Im aktuellen `HEAD` (`8252dab`) von `migration-supabase` wurden keine neuen Secrets oder `.env`-Dateien gefunden; jedoch liegt die Alt-Historie (`a66ee88`) noch auf `origin/main` (`SEC-008`), und Cloudflare Pages (`sps-b55.pages.dev`) nutzt nicht den `_site/`-Build (`SEC-030`).

---

### 6.11 Rollenbasierte Angriffsperspektive (A, B, C)

#### A. Externer Angreifer (ohne Anmeldung)
* **Erfolgreich blockiert:** Direkter Zugriff auf `members`, `invoices`, `accounting_journal`, `admin_profiles`, `vorstand`-Dokumente, Storage-Buckets (`public=false`), Selbstregistrierung fremder E-Mails (`42501`), Supabase Studio (Cloudflare Access + Basic Auth).
* **Real erreichbare Angriffsvektoren:**
  1. Über `sportschuetzen-website-worker` (`?action=notfallVermietung`): IBAN/Mietpreis im Notfall-GAS überschreiben, gefälschte QR-Rechnungen per Gmail-Relay versenden, `markSynced` auslösen (`SEC-025`).
  2. Über präparierten Link mit `?auth_session=`: Beliebiges JavaScript auf Website-Seiten & Upload-App ausführen (`SEC-027`).
  3. Über `sps-b55.pages.dev`: Sämtliche `docs/*.md`, `AGENTS.md`, `supabase/migrations/*.sql` und Edge-Function-Quelltexte lesen (`SEC-030`).
  4. Über ungeschützte Alt-Worker (`termine`, `jahresmeisterschaft-muhen`, `sportschuetzen-whisper`) Daten abfragen oder Whisper-Compute ohne Auth ansprechen (`SEC-032`), sowie öffentliche Vermietungstage ohne Rate-Limit blockieren (`SEC-034b`).

#### B. Angemeldetes Vereinsmitglied (Standard-Konto)
* **Erfolgreich blockiert:** Direkter `SELECT`/`WRITE` auf `members`, `invoices`, `rental_requests`, `accounting_journal`, `documents` (`vorstand`), `search_archive_fulltext` (`vorstand`), `club-documents` (Vorstand), sowie direkte Admin-RPCs.
* **Real erreichbare Angriffsvektoren:**
  1. **Vollständige Rechteausweitung auf Vorstand/Admin (`SEC-026`):** Über manipulierten Eintrag in `contest_ocr_logs` (erlaubt für alle Mitglieder) wird beim Öffnen der Standblatt-Inbox im Vorstandsportal JavaScript ausgeführt und beim Klick auf das Bild das Admin-JWT abgegriffen.
  2. **Missbrauch von KI- & R2-Ressourcen (`SEC-036`):** Über `v1-vorstand-api` (`module=resultate`) beliebige teure Gemini-Modelle ohne Rate-Limit/Audit aufrufen und fremde Standblätter via `get_standblatt` abrufen.
  3. **Geschäftslogik- & Mail-Manipulation:** Schichten überbuchen oder via `UPDATE` in volle Schichten wechseln (`SEC-034a`), Abstimmungen nach Schluss ändern und `poll_responses_log` fälschen (`SEC-034d`), interne Verteileradresse (`Info_Mail_Bank_Eingang`) via `get_system_mail` auslesen (`SEC-035`) und über `send-email` Mails im Vereinsnamen an andere Mitglieder senden (`SEC-038`).

#### C. Kompromittiertes Endgerät (Vereins-iPad / Kassen-iPad) oder kompromittierter Container
* **Endgerät / iPad:** Durch `SEC-028` und `SEC-041` ist die Trennung zwischen aufeinanderfolgenden Benutzern auf gemeinsam genutzten iPads unzureichend. Ein nachfolgender Nutzer erhält automatisch Zugriff auf die vorherige Mitglieder-Session (stilles Auto-Re-Login via verbliebenem PIN in `localStorage`), auf vertrauliche Sitzungs-Transkripte (`mr_active_transcripts`), gecachte Mitgliederlisten (`portal_cache_v2_*`), das `archiv_ai_token`, den ungeprüften Festkasse-TWINT-PayLink und ein evtl. noch vorhandenes Vorstands-JWT für `pos-print`.
* **Kompromittierter Webcontainer (`supabase-edge-functions`):** Hätte Zugriff auf den `SUPABASE_SERVICE_ROLE_KEY`, alle SMTP-/Gmail-/DB-Zugangsdaten, `:rw`-Schreibrecht auf andere Edge Functions sowie direkten Netzwerkzugriff ins Docker-Netz und ins LAN `192.168.68.0/24` (einschliesslich Immich, Drucker und Proxmox-Management-Port). Ein direkter Docker-Socket-Ausbruch ist mangels `docker.sock`-Mount nicht möglich, und CT 117 läuft als unprivilegierter LXC (`SEC-039`).

---

## 7. Neue Sicherheitsbefunde (`SEC-025` bis `SEC-043`)

### Übersicht aller neuen Befunde

| ID | Prio | Kategorie | Betroffene Komponente | Kurztitel | Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **`SEC-025`** | **P0** | Kritische Lücke | `sportschuetzen-website-worker.js`, `worker_github-dropdown-refresh.js`, `GAS/notfall_vermietung_GAS/Code.js` | Unauthentifiziertes Action-Smuggling (`updateSettings`/`markSynced`), IBAN-Manipulation & Open Mail Relay | Neu festgestellt – Offen |
| **`SEC-026`** | **P0** | Kritische Lücke | `vorstand/js/jahresmeisterschaft/jahresmeisterschaft-inbox.js`, `public.contest_ocr_logs` | Stored XSS & 1-Klick Admin-JWT-Exfiltration über Standblatt-Inbox | Neu festgestellt – Offen |
| **`SEC-027`** | **P0** | Kritische Lücke | `sportschuetzen-website/frontend/js/auth-session.js`, `components.js`, `app/upload.js` | DOM-XSS & persistente Origin-XSS über URL-Parameter `?auth_session=` | Neu festgestellt – Offen |
| **`SEC-028`** | **P1** | Hoher Mangel | `vorstand/js/auth.js`, `app.js`, `auth-session.js`, `archiv.js`, `meeting-recorder.js`, `main.js` | Stilles Auto-Re-Login nach Vorstands-Logout & verbliebene `localStorage`-Daten / OneSignal-Race | Neu festgestellt – Offen |
| **`SEC-029`** | **P1** | Hoher Mangel | `WORKER/v1-vorstand.js` (`handleArchivRoutes`) | Fehlende Modul-RBAC in `module=archiv` (D1-RLS-Bypass) & Path-SSRF an `homeassistant-api`/`groq` | Neu festgestellt – Offen |
| **`SEC-030`** | **P1** | Hoher Mangel | Cloudflare Pages (`sps-b55.pages.dev`) | Ungefilterte Repo-Root-Auslieferung inkl. `docs/`, `AGENTS.md`, `supabase/`, `server.js` | Neu festgestellt – Offen |
| **`SEC-031`** | **P1** | Hoher Mangel | `vorstand/index.html`, `index.html`, `app/upload.js`, Hosting-Header | Verwundbare CDN-Bibliotheken (`pdf.js 3.11.174` CVE-2024-4367, `xlsx 0.18.5`), fehlendes SRI & CSP | Neu festgestellt – Offen |
| **`SEC-032`** | **P1** | Hoher Mangel | Cloudflare Alt-Worker (`sportschuetzen-whisper`, `jahresmeisterschaft-muhen`, `termine`, `github-dropdown-refresh`) | Ungeschützte Legacy-Worker weiterhin produktiv online | Neu festgestellt – Offen |
| **`SEC-033`** | **P1** | Hoher Mangel | `app.js`, `app/app_*.html`, `vorstand/js/*`, `sportschuetzen-website/frontend/js/*`, `kasse/kasse.js` | Breite Frontend-XSS-Fläche (`innerHTML`, `onclick`-`escapeHtml`, schwacher Custom-Sanitizer) | Neu festgestellt – Offen |
| **`SEC-034`** | **P2** | Mittleres Risiko | PostgreSQL RPCs & Policies (`event_shifts`, `rental_requests`, `invoices`, `poll_responses*`) | Geschäftslogik-Lücken: TOCTOU-Überbuchung/Doppelbuchung, `shift_id`-Bypass, Poll-Frist & Log-Spoofing | Neu festgestellt – Offen |
| **`SEC-035`** | **P2** | Mittleres Risiko | `get_member_pendenzen_count`, `get_system_mail`, `user_roles`, `sync_invoice_payments_status`, `log_mail_sent`, `v_board_members_public` | RBAC-Bypass für deaktivierte/fachfremde Admins in Pendenzen, System-Mail-Leak & DB-Hygiene | Neu festgestellt – Offen |
| **`SEC-036`** | **P2** | Mittleres Risiko | `WORKER/v1-vorstand.js`, `vorstand/js/archiv.js`, `vorstand/js/meeting-recorder.js` | Fehlende KI-Governance (unvalidiertes `model`, fehlende Modul-RBAC/Limits/Audit, `get_standblatt`, `mr-worker-url`) | Neu festgestellt – Offen |
| **`SEC-037`** | **P2** | Mittleres Risiko | GoTrue Config (CT 117), `app.js`, `auth-session.js` | Fehlende MFA (`0/11`), keine Session-Timebox, Phone-Signup aktiv, PIN im Query-String, `localhost` in Allowlist | Neu festgestellt – Offen |
| **`SEC-038`** | **P2** | Mittleres Risiko | `process-bank-mails`, `generate-pdf`, `send-email`, `immich-sync`, `immich-upload`, `GAS/` | Fehlende Bank-Mail-DKIM/DMARC-Prüfung, Pfad-/UUID-Validierung, Member-Mail-Missbrauch, alte OneSignal-Keys in `GAS/` | Neu festgestellt – Offen |
| **`SEC-039`** | **P2** | Mittleres Risiko | Proxmox CT 117 (`supabase-verein`) & Immich Edge | Inaktive Firewall (`ufw`), Pooler auf `0.0.0.0` ohne SSL, SSH-Passwortauth, fehlende Updates/Fail2ban, `:rw`-Functions-Mount, Immich ohne Access *(Immich-CF-Access nachträglich bewusst als akzeptiertes Restrisiko eingestuft)* | CT 117 behoben; Immich akzeptiert |
| **`SEC-040`** | **P2** | Mittleres Risiko | CT 117 PostgreSQL / Storage / Dokumentation | Keine lokalen DB-/Storage-Backups (`archive_mode=off`, keine Cron-Dumps) & fehlender Restore-Test | Neu festgestellt – Offen |
| **`SEC-041`** | **P2** | Mittleres Risiko | `kasse/index.html`, `kasse/kasse.js`, `kasse/epos-print.js`, `kasse/db.js`, `kasse/sw.js` | Festkasse ohne PIN-Sperre (TWINT-PayLink/Z-Abschlag), JWT-Mitnutzung, Demo-Daten & SW-Origin-Prüfung | Neu festgestellt – Offen |
| **`SEC-042`** | **P3** | Niedriges Risiko | `index.html`, `app.js`, `vorstand/js/*`, `public.members_backup_pre_access_20261107`, Storage, `pdf-engine.js` | PID (= PIN) & E-Mails in `console.log`, Alt-Backup-Tabelle, `vereins-dokumente`/`club-documents`-Hygiene, `document.write()`/`noopener` | Neu festgestellt – Offen |
| **`SEC-043`** | **P3** | Niedriges Risiko | `sportschuetzen-website-worker.js`, `rental-mail.ts`, Edge Functions, `pages.yml`, `app/*.html` | Dot-Segment `..` im Immich-Proxy, unescaped Mail-HTML, `sent_by_user`/`target_url`, Excel-Formeln, `_site/`-Reste, `postMessage('*')` | Neu festgestellt – Offen |

---

### Detaillierte Befund-Steckbriefe (12 Pflichtangaben je Befund)

#### `SEC-025` – Unauthentifiziertes Action-Smuggling (`updateSettings`/`markSynced`), IBAN-Manipulation & Open Mail Relay über `notfallVermietung`
1. **Befund-ID:** `SEC-025`
2. **Titel:** Unauthentifiziertes Action-Smuggling (`updateSettings`, `markSynced`), clientgesteuerte IBAN-/Preis-Manipulation & Open HTML-Mail-Relay über `notfallVermietung`
3. **Priorität:** `P0 (Kritisch)`
4. **Betroffene Komponente:** `WORKER/sportschuetzen-website-worker.js` (Z. 191–240), `WORKER/worker_github-dropdown-refresh.js` (Z. 136–165), `GAS/notfall_vermietung_GAS/Code.js` (Z. 63–107, 152–277, 360, 419–520)
5. **Beschreibung:** Der öffentliche Proxy `?action=notfallVermietung` prüft nur das Vorhandensein der Felder `name`, `email` (`@`) und `mietdatum` und leitet anschliessend den kompletten JSON-Body unverändert an das unauthentifizierte Google Apps Script weiter. Dort entscheidet `payload.action` ohne Token-Prüfung über administrative Aktionen (`updateSettings`, `markSynced`). Zudem priorisiert `resolveDynamicConfig(payload)` vom Client übergebene Werte (`iban`, `mietbetrag`, `cc_emails`, Vermieterdaten) vor den Sheet-Einstellungen.
6. **Technischer Nachweis:**
   * `sportschuetzen-website-worker.js:213-231` leitet `serializedBody` unverändert an `GOOGLE_NOTFALL_VERMIETUNG_URL` weiter.
   * `GAS/notfall_vermietung_GAS/Code.js:98-107`: `if (action === "markSynced") ...` und `if (action === "updateSettings") return saveSettingsToSheet(payload.settings);`.
   * `GAS/notfall_vermietung_GAS/Code.js:152-193`: `resolveDynamicConfig` nimmt `payload.iban`, `payload.mietbetrag`, `payload.cc_emails` als Priorität 1; `Z. 360` sendet QR-Daten (inkl. Mietername/Adresse) an `api.qrserver.com`; `Z. 448-519` verschickt HTML-Mails via `MailApp.sendEmail` ohne Escaping von `vorname`/`nachname`. `doGet(?action=getUnsynced)` (`Z. 63-70`) prüft keine Auth.
7. **Reproduzierbare Schritte (gefahrlos):** Read-Only-Code-Analyse belegt: Ein `POST` an `https://sportschuetzen-website-worker.dan-hunziker73.workers.dev/?action=notfallVermietung` mit den Pflichtfeldern `name`, `email`, `mietdatum` plus einem JSON-Feld `"action": "updateSettings"` passiert den Worker-Check (`Z. 220`) und triggert im GAS-Script direkt den Zweig `Z. 104` (nicht produktiv ausgelöst, da Schreibverbot!).
8. **Mögliche Auswirkungen:** Permanente Umleitung künftiger Notfall-Mietzahlungen auf eine fremde IBAN, Preismanipulation auf CHF 1.–, Verhindern der Synchronisation nach Supabase (`markSynced`), unauthentifizierter Massenversand beliebiger HTML-Phishing-Mails über das Vereins-Gmail-Konto (`sportschuetzen.muhen@gmail.com`) und Kalender-DoS.
9. **Einschätzung der tatsächlichen Ausnutzbarkeit:** **Sehr hoch (extern, ohne Konto ausnutzbar)** — der Website-Worker-Endpunkt ist im öffentlichen HTML (`schuetzenhaus_vermietung.html`) direkt sichtbar.
10. **Konkrete Lösungsempfehlung:** (a) Im `sportschuetzen-website-worker.js` beim Proxy `notfallVermietung` eine strikte Field-Allowlist neu serialisieren (`action` hart auf `"booking"`/`"inquiry"` setzen, keine `settings`/`iban`/`mietbetrag`/`cc_emails` durchreichen) und `turnstile`/Rate-Limit vorschalten; (b) in `GAS/notfall_vermietung_GAS/Code.js` `resolveDynamicConfig` clientseitige Finanz-/Mail-Overrides entfernen, einen obligatorischen Shared-Secret-Header/Token zwischen Cloudflare Worker und GAS erzwingen, HTML-Eingaben escapen und Notfall-GAS nach stabilem Supabase-Betrieb idealerweise deaktivieren.
11. **Erforderlicher Regressionstest:** `RT-28` (Worker-/GAS-Proxy-Test nach Härtung: `updateSettings`, `markSynced` und fremde `iban`-Felder werden vom Worker strikt verworfen).
12. **Aktueller Status:** **Neu festgestellt – Offen**

---

#### `SEC-026` – Stored XSS & 1-Klick Admin-JWT-Exfiltration über Standblatt-Inbox
1. **Befund-ID:** `SEC-026`
2. **Titel:** Stored XSS & 1-Klick Admin-JWT-Exfiltration vom regulären Mitglied ins Vorstandsportal über Standblatt-Inbox
3. **Priorität:** `P0 (Kritisch)`
4. **Betroffene Komponente:** `vorstand/js/jahresmeisterschaft/jahresmeisterschaft-inbox.js` (Z. 225, 239, 253–279, 341–354, 385–387, 537–544, 671, 736–738), `public.contest_ocr_logs` (Migration 141 `Z. 364–370`), `app/upload.js` (Z. 1338–1368)
5. **Beschreibung:** Jedes authentifizierte Mitglied darf über `contest_ocr_logs_member_insert` Einträge mit `contest_type = 'standblatt'` und frei wählbarem `id` sowie `raw_response` JSONB einfügen. Die Vorstands-Inbox rendert `item.id` sowie `ocr_analysis`-Felder (`nameStatus`, `lizenzStatus`, `anlass.status`, `ergebnis.punkte`, `ergebnis.maximal`) unescaped in `innerHTML` und nutzt `escapeHtml()` innerhalb von `onclick="..."`-JS-Strings. Zusätzlich senden `jmRunOnDemandOcr` und `jmViewStandblattPhoto` das aktive Vorstands-/Admin-JWT per `fetch(fileUrl, { headers: { Authorization: Bearer ... } })` ohne Origin-Prüfung an die frei wählbare `raw_response.fileUrl`.
6. **Technischer Nachweis:**
   * `ROLLBACK`-Test `RT-25` auf CT 117 bestätigt: Ein reguläres Mitglied kann beliebige `contest_ocr_logs`-Zeilen mit `contest_type = 'standblatt'` per `INSERT` anlegen.
   * `jahresmeisterschaft-inbox.js:253-279`: `${s.nameStatus}`, `${s.lizenzStatus}`, `${a.status}`, `${pVal}`, `${maxVal}` unescaped im Template-String.
   * `jahresmeisterschaft-inbox.js:341, 346, 537, 671`: `${item.id}` unescaped und `escapeHtml(fileUrl)`/`escapeHtml(... + anlass)` innerhalb `onclick="jmViewStandblattPhoto('...', '...')"`.
   * `jahresmeisterschaft-inbox.js:385-387` & `736-738`: `fetch(fileUrl, { headers: authHdr })` ohne Allowlist auf `https://v1-vorstand-api.dan-hunziker73.workers.dev/`.
7. **Reproduzierbare Schritte (gefahrlos):** 1. Als reines Mitglied im `ROLLBACK`-Test `INSERT INTO public.contest_ocr_logs (contest_type, round, raw_response) VALUES ('standblatt', 1, '{"test_rollback":true}')` ausführen (`INSERT 0 1` bestätigt). 2. Code-Inspektion der Inbox-Render-Funktion zeigt direkte unescaped Ausgabe von `raw_response`-Werten in `innerHTML` und unvalidierten `fetch(fileUrl)` mit Bearer-Header.
8. **Mögliche Auswirkungen:** Vollständige Kontoübernahme von Schützenmeistern oder Superuser-Admins beim Öffnen der Standblatt-Inbox (Auslesen von `localStorage['sb-supabase-muhen-auth-token']`) bzw. Exfiltration des Admin-JWTs beim Klick auf das Belegfoto.
9. **Einschätzung der tatsächlichen Ausnutzbarkeit:** **Hoch (durch jedes angemeldete Mitglied direkt ausnutzbar)**, sobald ein Vorstandsmitglied die reguläre Standblatt-Inbox öffnet.
10. **Konkrete Lösungsempfehlung:** (a) Konsequentes `escapeHtml()` auf alle aus `contest_ocr_logs` stammenden Felder; (b) `onclick`-Attribute durch `data-log-id` + `addEventListener` ersetzen (`item.id` auf UUID/Integer validieren); (c) `fileUrl` strikt gegen `https://v1-vorstand-api.dan-hunziker73.workers.dev/?action=get_standblatt&file=` (bzw. `fileName`-Parameter direkt konstruieren) validieren, bevor jemals ein `Authorization`-Header gesendet wird; (d) `contest_ocr_logs` serverseitig im Worker bei `upload_standblatt` befüllen oder per RLS/Trigger auf `created_by` & Struktur einschränken.
11. **Erforderlicher Regressionstest:** `RT-25`, `RT-26` (Sonderzeichen/HTML-Markup in `raw_response` werden als harmloser Text dargestellt; fremde `fileUrl`-Origins lösen keinen `fetch` mit `Authorization`-Header aus).
12. **Aktueller Status:** **Neu festgestellt – Offen**

---

#### `SEC-027` – DOM-XSS & persistente Origin-XSS über URL-Parameter `?auth_session=`
1. **Befund-ID:** `SEC-027`
2. **Titel:** DOM-XSS & persistente Origin-XSS über unvalidierten URL-Parameter `?auth_session=` auf allen Website-Seiten und `app/upload.html`
3. **Priorität:** `P0 (Kritisch)`
4. **Betroffene Komponente:** `sportschuetzen-website/frontend/js/auth-session.js` (Z. 127–154), `sportschuetzen-website/frontend/js/components.js` (Z. 189–213), `app/upload.js` (Z. 256, 269, 284)
5. **Beschreibung:** `_checkUrlForAuthTicket()` liest den Base64-JSON-Parameter `?auth_session=` aus der URL ohne Signaturprüfung und speichert `vorname`/`name` ungeprüft in `localStorage` (`sm_member_session` & `sportschuetzen_user`). `components.js` (Header-Komponente aller Website-Seiten) und `app/upload.js` fügen diese Felder ohne HTML-Escaping per `innerHTML` in das DOM ein.
6. **Technischer Nachweis:**
   * `auth-session.js:143-153`: `vorname: String(sessionData.vorname || ...)` -> `localStorage.setItem('sportschuetzen_user', JSON.stringify(safeTicket))`.
   * `components.js:206, 212`: `<span>👤 ${displayName}</span>` und `Angemeldet als <b ...>${user.name || displayName}</b>` in `badge.innerHTML`.
   * `app/upload.js:284`: `badge.innerHTML = "...<strong>${user.vorname} ${user.nachname || ''}</strong>..."`.
7. **Reproduzierbare Schritte (gefahrlos):** Read-Only-Code-Analyse: Ein Base64-kodiertes JSON-Objekt im Query-Parameter `?auth_session=...` auf beliebigen Website-HTML-Seiten wird von `auth-session.js` geparst, in `localStorage` abgelegt und beim sofortigen Rendern von `<site-header>` in `components.js` unescaped in `badge.innerHTML` eingefügt.
8. **Mögliche Auswirkungen:** Sofortige und über `localStorage` persistente JavaScript-Ausführung im Browserkontext der gesamten Website-/Portal-Origin (Auslesen gespeicherter Supabase-JWTs, Session-Übernahme bei Portalnutzern).
9. **Einschätzung der tatsächlichen Ausnutzbarkeit:** **Sehr hoch (extern via präpariertem Link auf beliebige Website-Seite ausnutzbar).**
10. **Konkrete Lösungsempfehlung:** (a) `?auth_session=`-Ticket-Übergabe abschaffen (Supabase-Session auf derselben Origin teilen oder ausschliesslich serverseitig verifizierten GoTrue-Token nutzen) — zumindest darf kein unauthenticated URL-Ticket mehr in `sportschuetzen_user` geschrieben werden; (b) in `components.js` und `app/upload.js` konsequent `textContent` bzw. `escapeHtml()` verwenden.
11. **Erforderlicher Regressionstest:** `RT-26` (Aufruf von Website-Seiten mit manipuliertem `?auth_session=` verändert weder `localStorage` noch führt es HTML/JS im Header aus).
12. **Aktueller Status:** **Neu festgestellt – Offen**

---

#### `SEC-028` – Stilles Auto-Re-Login nach Vorstands-Logout & unvollständiges Shared-Device-Clearing
1. **Befund-ID:** `SEC-028`
2. **Titel:** Stilles Auto-Re-Login nach Vorstands-Logout (verbleibende PIN in `localStorage`) sowie Verbleib sensibler Caches, Transkripte & Push-Zuordnung auf gemeinsam genutzten Geräten
3. **Priorität:** `P1 (Hoch)`
4. **Betroffene Komponente:** `vorstand/js/auth.js` (Z. 801–831), `app.js` (Z. 768, 1425–1453, 1528, 2046, 2348–2370), `sportschuetzen-website/frontend/js/auth-session.js` (Z. 297–309), `vorstand/js/archiv.js` (Z. 1961, 2081), `vorstand/js/meeting-recorder.js` (Z. 183, 274, 1245), `vorstand/js/main.js` (Z. 203–213)
5. **Beschreibung:** Beim Logout im Vorstandsportal (`doLogout`) werden `sportschuetzen_user` (enthält `user.lizenz` = 6-stelliger Login-PIN!) und `sm_member_session` nicht gelöscht. Öffnet die nächste Person am selben Gerät `index.html`, meldet `app.js` den Vorbenutzer mit der verbliebenen PIN automatisch wieder an. Umgekehrt löscht der PWA-/Website-Logout keine `portal_*`-Keys. In keinem Logout-Pfad werden `archiv_ai_token`, `portal_cache_v2_*` (Mitgliederliste), `mr_active_transcripts` (Sitzungsprotokolle), `sportschuetzen_members_cache`, `sportschuetzen_termine_cache` und `bh_*` entfernt; zudem lädt `app.js` die Seite vor Abschluss von `OneSignal.logout()` neu.
6. **Technischer Nachweis:**
   * `vorstand/js/auth.js:810-823` entfernt nur `portal_*`-Keys und `sb-supabase-muhen-auth-token`.
   * `app.js:1425-1452` liest `sportschuetzen_user` und ruft bei fehlender Supabase-Session automatisch `verify_member_pin` + `signInWithPassword` mit `user.lizenz` auf.
   * `app.js:2363-2368`: `syncOneSignal(null); ... location.reload();` ohne `await` auf `OneSignal.logout()`.
7. **Reproduzierbare Schritte (gefahrlos):** Siehe Testfälle `TF-PWA-01`, `TF-PWA-02`, `TF-PWA-03` in Kapitel 6.1.
8. **Mögliche Auswirkungen:** Kontoübernahme und Dateneinsicht (Mitgliederdaten, Rechnungen, vertrauliche Vorstands-Transkripte, Push-Nachrichten) durch den nächsten Benutzer auf einem Vereins-iPad oder geteilten PC.
9. **Einschätzung der tatsächlichen Ausnutzbarkeit:** **Hoch** im realen Vereinsbetrieb (iPad in Schützenstube / Schützenhaus).
10. **Konkrete Lösungsempfehlung:** (a) Zentrales `portalClearAllLocalSessionData()` in allen drei Portalen (`app.js`, `vorstand/js/auth.js`, `auth-session.js`) beim Logout aufrufen, das `sportschuetzen_user`, `sm_member_session`, `sportschuetzen_pid`, alle `portal_*`, `archiv_ai_*`, `mr_*`, `bh_*` und `sportschuetzen_*_cache` vollständig löscht; (b) `user.lizenz` nicht mehr für stilles Auto-Re-Login nach explizitem Logout verwenden (`explicit_logout`-Flag oder vollständige Entfernung); (c) `await` auf `OneSignal.logout()` vor `location.reload()`.
11. **Erforderlicher Regressionstest:** `RT-27` (`TF-PWA-01` bis `TF-PWA-03`).
12. **Aktueller Status:** **Neu festgestellt – Offen**

---

#### `SEC-029` – Fehlende Modul-RBAC in `module=archiv` (D1-RLS-Bypass) & Path-SSRF an `homeassistant-api`/`groq`
1. **Befund-ID:** `SEC-029`
2. **Titel:** Fehlende Modul-RBAC in `module=archiv` (Umgehung der Supabase-RLS über Cloudflare D1) & beliebige Pfad-SSRF mit `GROQ_PROXY_TOKEN`
3. **Priorität:** `P1 (Hoch)`
4. **Betroffene Komponente:** `WORKER/v1-vorstand.js` (Z. 182–186, 252–361, 400–453, 598–710)
5. **Beschreibung:** (1) `normalizedModule === "archiv"` prüft ausschliesslich `verifySupabaseJwt(..., { requireBoard: true })`, also ob der Nutzer irgendeine Berechtigung besitzt. Dadurch kann jede Teil-Vorstandsrolle ohne `archiv.view`/`archiv.manage` (z. B. `termine.view`) Dokumente in Cloudflare D1 löschen (`deleteDocument`), neu indizieren (`ingest`, `reindexBatch`) und über den D1-Fallback (`ask`, `getDocuments`) vertrauliche Vorstandsprotokolle abrufen (Umgehung der Supabase-RLS). (2) In `action=ask` (`Z. 696-706`) darf der Client einen beliebigen Pfad unter `https://homeassistant-api.dan-hunziker73.workers.dev/` oder `https://api.groq.com/` angeben, an den der Worker das Server-Secret `env.GROQ_PROXY_TOKEN` als Bearer-Token mitsendet.
6. **Technischer Nachweis:**
   * `WORKER/v1-vorstand.js:182-186`: kein `auth.perms.includes("archiv.view")` / `"archiv.manage"`-Check.
   * `Z. 598-667`: Fallback auf `env.DB` (`protocol_chunks`) ohne `visibility`-Prüfung.
   * `Z. 697-706`: `const allowedBase = ... startsWith("https://homeassistant-api.dan-hunziker73.workers.dev/") || ...` + `Authorization: Bearer ${env.GROQ_PROXY_TOKEN}`.
7. **Reproduzierbare Schritte (gefahrlos):** Code-Inspektion belegt: Ein JWT eines Vorstandsbenutzers ohne Archivrecht (z. B. reiner `vermieter` oder `galerie.view`) passiert `Z. 183` und erreicht `deleteDocument` (`Z. 269`) bzw. `ask` (`Z. 697`).
8. **Mögliche Auswirkungen:** Vertraulichkeitsbruch (Lesen geschützter Vorstandsprotokolle durch fachfremde Benutzer), Datenverlust/Manipulation im D1-Archivindex sowie Missbrauch oder Abfluss des `GROQ_PROXY_TOKEN` an beliebige Pfade auf `homeassistant-api` oder `api.groq.com`.
9. **Einschätzung der tatsächlichen Ausnutzbarkeit:** **Mittel–Hoch** (erfordert ein kompromittiertes oder fachfremdes Vorstands-Konto, ggf. in Kette mit `SEC-026`).
10. **Konkrete Lösungsempfehlung:** (a) In `handleArchivRoutes` für `getDocuments`/`ask` strikt `archiv.view` oder `archiv.manage` (bzw. `admin`/`*`), für `ingest`, `reindexBatch`, `deleteDocument`, `vision_ocr` strikt `archiv.manage` erzwingen; (b) D1-Fallback für Nutzer ohne `vorstand`/`archiv.view` sperren bzw. `visibility` in D1 abbilden; (c) `endpoint` im Worker hart auf exakt `https://homeassistant-api.dan-hunziker73.workers.dev/groq/chat/completions` (oder aus `env`) festnageln und Client-Override entfernen.
11. **Erforderlicher Regressionstest:** `RT-28` (Vorstands-JWT ohne `archiv.*` erhält auf `module=archiv` `HTTP 403`; fremder `endpoint`-Pfad wird mit `HTTP 400/403` abgewiesen).
12. **Aktueller Status:** **Neu festgestellt – Offen**

---

#### `SEC-030` – Ungefilterte Repo-Root-Auslieferung über Cloudflare Pages (`sps-b55.pages.dev`)
1. **Befund-ID:** `SEC-030`
2. **Titel:** Ungefilterte Veröffentlichung von interner Dokumentation, Migrations-SQL, Edge-Function-Code und Server-Skripten über `sps-b55.pages.dev`
3. **Priorität:** `P1 (Hoch)`
4. **Betroffene Komponente:** Cloudflare Pages Projekt `sps-b55.pages.dev` (Deployment-Konfiguration)
5. **Beschreibung:** Während `.github/workflows/pages.yml` für GitHub Pages sauber ein isoliertes `_site/`-Artefakt erstellt, liefert Cloudflare Pages (`https://sps-b55.pages.dev/`) direkt das Wurzelverzeichnis des Branches `migration-supabase` aus. Dadurch sind sämtliche internen Sicherheitsberichte, Architekturdokumente, SQL-Migrationen und Edge-Function-Quelltexte öffentlich abrufbar.
6. **Technischer Nachweis:** Live-HTTP-Abfrage am `2026-11-24` ab CT 117 (`RT-22`):
   * `https://sps-b55.pages.dev/docs/SICHERHEITSPRUEFUNG_UND_FREIGABE.md` → `HTTP 200` (`65'507` Bytes)
   * `https://sps-b55.pages.dev/docs/LOGINS_UND_BENUTZERVERWALTUNG.md` → `HTTP 200` (`39'746` Bytes)
   * `https://sps-b55.pages.dev/AGENTS.md` → `HTTP 200` (`11'720` Bytes)
   * `https://sps-b55.pages.dev/server.js` → `HTTP 200` (`3'355` Bytes)
   * `https://sps-b55.pages.dev/supabase/migrations/143_harden_sp_2026_002_blockers.sql` → `HTTP 200` (`59'301` Bytes)
   * `https://sps-b55.pages.dev/supabase/functions/send-email/index.ts` → `HTTP 200` (`36'447` Bytes)
   * `https://sps-b55.pages.dev/supabase/functions/process-bank-mails/index.ts` → `HTTP 200` (`35'713` Bytes)
7. **Reproduzierbare Schritte (gefahrlos):** Aufruf der genannten URLs per `curl -I` / `GET` liefert `HTTP 200 OK` mit den exakten Dateigrössen.
8. **Mögliche Auswirkungen:** Erhebliche Informationsoffenlegung (vollständiger Überblick über interne Sicherheitslücken inkl. `SEC-023`, Server-IPs, Kontenstrukturen, DB-Schema und Edge-Function-Implementierungen für externe Angreifer).
9. **Einschätzung der tatsächlichen Ausnutzbarkeit:** **Sehr hoch** (öffentlich ohne Anmeldung abrufbar).
10. **Konkrete Lösungsempfehlung:** In den Cloudflare-Pages-Build-Einstellungen entweder denselben `_site/`-Build-Filter wie in `.github/workflows/pages.yml` als Build-Command & Output-Directory `_site` konfigurieren oder das Test-Projekt `sps-b55.pages.dev` deaktivieren / per Cloudflare Access schützen.
11. **Erforderlicher Regressionstest:** `RT-22` (Abruf von `/docs/SICHERHEITSPRUEFUNG_UND_FREIGABE.md`, `/AGENTS.md`, `/supabase/...`, `/server.js` auf `sps-b55.pages.dev` liefert `404` oder nur die SPA-Fallback-Seite ohne Dateiinhalt).
12. **Aktueller Status:** **Neu festgestellt – Offen**

---

#### `SEC-031` – Verwundbare/Ungepinnte CDN-Bibliotheken ohne SRI & fehlende `Content-Security-Policy`
1. **Befund-ID:** `SEC-031`
2. **Titel:** Einsatz verwundbarer (`pdf.js 3.11.174` CVE-2024-4367, `xlsx 0.18.5`) und ungepinnter (`sortablejs@latest`, `chart.js`) CDN-Bibliotheken ohne SRI sowie komplett fehlende CSP & Hosting-Security-Header
3. **Priorität:** `P1 (Hoch)`
4. **Betroffene Komponente:** `vorstand/index.html` (Z. 7–9, 28–38, 2940, 3012), `app/upload.js` (Z. 26, 31, 34), `vorstand/js/jahresmeisterschaft/jahresmeisterschaft-import.js` (Z. 485), `vorstand/js/resultate/resultate-import.js` (Z. 565), `index.html` (Z. 16), Website-HTMLs, Cloudflare Pages `_headers` (fehlt)
5. **Beschreibung:** Das Vorstandsportal und die Upload-App laden `pdf.js 3.11.174` (verwundbar gegenüber CVE-2024-4367: beliebige JS-Ausführung im Browser beim Parsen präparierter PDFs, z. B. eingereichter PDF-Resultatlisten/Standblätter), `xlsx 0.18.5` (CVE-2023-30533, CVE-2024-22363 beim Import von Excel-Dateien) sowie `sortablejs@latest` und `chart.js` ohne Versions-Pinning und ohne Subresource Integrity (`integrity`). Zudem existieren weder eine `Content-Security-Policy` noch `X-Frame-Options` oder `Strict-Transport-Security` auf Pages/Infomaniak.
6. **Technischer Nachweis:**
   * `vorstand/index.html:33`: `sortablejs@latest`; `Z. 3012`: `npm/chart.js`; `Z. 34`: `xlsx@0.18.5`; `Z. 37`: `pdf.js/3.11.174/pdf.min.js`.
   * `app/upload.js:31,34`: `pdfjs-dist@3.11.174`.
   * `RT-22`: `curl -I https://sps-b55.pages.dev/vorstand/` zeigt weder `Content-Security-Policy` noch `X-Frame-Options` noch `Strict-Transport-Security`.
7. **Reproduzierbare Schritte (gefahrlos):** Inspektion von `vorstand/index.html`, `app/upload.js` und HTTP-Header-Prüfung auf `sps-b55.pages.dev` & `www.sportschuetzen-muhen.ch`.
8. **Mögliche Auswirkungen:** Browser-Code-Ausführung im Admin-Kontext beim Öffnen präparierter PDF-/Excel-Dateien (CVE-2024-4367), Supply-Chain-Kompromittierung bei CDN-Manipulation von `@latest`/ungepinnten Paketen und fehlende XSS-/Clickjacking-Abwehr (Defense-in-Depth).
9. **Einschätzung der tatsächlichen Ausnutzbarkeit:** **Mittel–Hoch** (PDF-Uploads/Importe von aussen sind regulärer Teil des Vereinsbetriebs).
10. **Konkrete Lösungsempfehlung:** (a) `pdf.js` auf `>= 4.2.67` (oder aktuellste 4.x) aktualisieren; (b) `xlsx@0.18.5` gegen gepatchte Alternative (z. B. `exceljs`) tauschen oder strikt isolieren; (c) alle CDN-Bibliotheken auf exakte Patch-Versionen pinnen und mit `integrity="sha384-..." crossorigin="anonymous"` versehen (bzw. lokal self-hosten); (d) `Content-Security-Policy`, `X-Frame-Options: DENY`/`SAMEORIGIN` und `Strict-Transport-Security` via `_headers` / Meta-Policy nachziehen (nach Migration der inline `onclick`-Handler).
11. **Erforderlicher Regressionstest:** `RT-30`, `RT-22`.
12. **Aktueller Status:** **Neu festgestellt – Offen**

---

#### `SEC-032` – Produktiv aktive ungeschützte Legacy-Worker
1. **Befund-ID:** `SEC-032`
2. **Titel:** Vier veraltete Cloudflare Worker (`sportschuetzen-whisper`, `jahresmeisterschaft-muhen`, `termine`, `github-dropdown-refresh`) sind weiterhin produktiv erreichbar
3. **Priorität:** `P1 (Hoch)`
4. **Betroffene Komponente:** Cloudflare Account Worker `sportschuetzen-whisper.dan-hunziker73.workers.dev`, `jahresmeisterschaft-muhen.dan-hunziker73.workers.dev`, `termine.dan-hunziker73.workers.dev`, `github-dropdown-refresh.dan-hunziker73.workers.dev`
5. **Beschreibung:** Trotz Konsolidierung auf die 2-Worker-Architektur (Commit `8252dab`) sind weiterhin 4 Alt-Worker produktiv online. Besonders kritisch ist `sportschuetzen-whisper` (`HTTP 405` auf GET, `Allow: POST, OPTIONS`), der ohne JWT-Prüfung AI-Transkriptionskosten verursachen kann (im Gegensatz zum JWT-gesicherten `v1-vorstand-api/?module=whisper`), sowie `jahresmeisterschaft-muhen` (`HTTP 200`, `37'556` B Schützendaten inkl. Jahrgang) und `termine` (`HTTP 200`), die auf alte Google Sheets / GAS zugreifen.
6. **Technischer Nachweis:** Live-HTTP-Prüfung am `2026-11-24` (`RT-23`):
   * `sportschuetzen-whisper`: `HTTP/2 405`, `Access-Control-Allow-Methods: POST, OPTIONS`
   * `jahresmeisterschaft-muhen`: `HTTP/2 200`, `37'556` Bytes JSON
   * `termine`: `HTTP/2 200`, `{"error":"Keine gültige Action"}`
   * `github-dropdown-refresh`: `HTTP/2 400`
7. **Reproduzierbare Schritte (gefahrlos):** `curl -I` bzw. `GET` auf die 4 genannten `workers.dev`-Subdomains.
8. **Mögliche Auswirkungen:** Umgehung des in `v1-vorstand-api` eingeführten JWT-Schutzes bei Whisper-Audio-Transkriptionen (Kosten-/Missbrauchsschutz), Abruf veralteter Daten aus Alt-Systemen sowie ungeschützte R2-/GAS-Brücken (bei `github-dropdown-refresh` solange `origin/main` bzw. Übergang noch läuft).
9. **Einschätzung der tatsächlichen Ausnutzbarkeit:** **Hoch** (alle Endpunkte sind öffentlich per DNS und HTTP erreichbar).
10. **Konkrete Lösungsempfehlung:** Sofortige Löschung von `sportschuetzen-whisper`, `jahresmeisterschaft-muhen` und `termine` im Cloudflare-Dashboard (von aktuellem Code nicht mehr aufgerufen); Löschung von `github-dropdown-refresh` unmittelbar nach dem Go-Live-Switch von `origin/main` auf GitHub Pages.
11. **Erforderlicher Regressionstest:** `RT-23` (alle 4 Legacy-Worker liefern DNS NXDOMAIN / `404` / `410`).
12. **Aktueller Status:** **Neu festgestellt – Offen**

---

#### `SEC-033` – Breite Frontend-XSS-Fläche (`app.js`, `onclick`-`escapeHtml`, schwacher Custom-Sanitizer)
1. **Befund-ID:** `SEC-033`
2. **Titel:** Unescaped `innerHTML`-/`insertAdjacentHTML`-Ausgaben in der Mitglieder-PWA, `escapeHtml` in `onclick`-JS-Strings und lückenhafter Eigenbau-HTML-Sanitizer
3. **Priorität:** `P1 (Hoch)`
4. **Betroffene Komponente:** `app.js` (Z. 1033–1211, 3035–3139, 3334), `app/app_gruppe.html` (Z. 175–218), `app/app_jm.html` (Z. 244–266), `app/app_mannschaft.html` (Z. 219–261), `kasse/kasse.js` (Z. 327, 1608–1626, 1747), `vorstand/js/galerie.js`, `logins-ui.js`, `anlaesse.js`, `archiv.js`, `jahresmeisterschaft-catalog.js`, `jahresmeisterschaft-gruppengewinne.js`, `sportschuetzen-website/frontend/js/main.js` (Z. 62–83, 572), `galerie.js` (Z. 39–59, 432–753), `member-shifts.js` (Z. 313), `vorstand/js/news.js` (Z. 437, 750)
5. **Beschreibung:** Neben den beiden kritischen P0-Vektoren (`SEC-026`, `SEC-027`) weist das Frontend drei systematische XSS-Schwächen auf: (a) die Mitglieder-PWA (`app.js`, `app_*.html`) escapet DB-Werte (`t.titel`, `t.details`, `t.dokument_url`, Wähler-/Teilnehmernamen) in `innerHTML`/`insertAdjacentHTML` nicht und prüft `href`-URLs nicht auf `https?://`; (b) über 9 Dateien verwenden `escapeHtml(...)` innerhalb von `onclick="fn('${...}')"`, obwohl der HTML-Parser `&#039;` vor JS-Ausführung zurückwandelt (in `kasse.js` fehlt zusätzlich `'` in `escapeHtml`; `escapeGalleryJsStr` escapet `"` nicht); (c) `setSanitizedHtml`/`setSanitizedGalleryHtml` filtern SVG/MathML/Formaction-Vektoren nicht, und `news.js`/`main.js` weisen rohes HTML erst einem `div.innerHTML` zu, bevor sie bereinigen.
6. **Technischer Nachweis:** Siehe exakte Datei- und Zeilenangaben im Abschnitt 6.1 und Punkt 4 dieses Steckbriefs.
7. **Reproduzierbare Schritte (gefahrlos):** Statische Quellcode-Inspektion aller genannten Dateien/Zeilen bestätigt fehlendes Escaping bzw. fehlerhaften Kontextwechsel HTML -> JS-String -> HTML-Attribut.
8. **Mögliche Auswirkungen:** Stored/Reflected XSS in Mitglieder-PWA und Vorstandsportal bei kompromittierten oder fehlerhaft formatierten DB-Einträgen (Termine, News, Shift-Namen, Albumtitel, Fehlermeldungen).
9. **Einschätzung der tatsächlichen Ausnutzbarkeit:** **Mittel** (erfordert überwiegend manipulierte DB-/API-Werte oder Vorstands-/Mitglieds-Eingaben in geteilten Feldern wie Schichtrollen oder Albumtiteln).
10. **Konkrete Lösungsempfehlung:** (a) Einheitliche globale Escape-/URL-Helper in allen Apps (`app.js`, `app/*.html`, `kasse.js` inkl. `'`), Schema-Whitelist `https?://` für alle DB-`href`s; (b) alle inline `onclick="..."`-Handler schrittweise durch `data-*`-Attribute + `addEventListener` (oder korrektes `escapeHtml(escapeJs(...))`) ersetzen; (c) Eigenbau-HTML-Sanitizer durch `DOMPurify` (mit SRI) ersetzen und niemals vor der Bereinigung `innerHTML` zuweisen.
11. **Erforderlicher Regressionstest:** `RT-26`.
12. **Aktueller Status:** **Neu festgestellt – Offen**

---

#### `SEC-034` – Geschäftslogik- & DB-Integritätslücken (Schichtplan, Vermietung, Zahlungen, Umfragen)
1. **Befund-ID:** `SEC-034`
2. **Titel:** Race Conditions (TOCTOU) bei Schicht- & Vermietungsbuchung, `shift_id`-Update-Bypass, fehlende Poll-Fristprüfung, `poll_responses_log`-Spoofing & fehlende Zahlungs-Locks
3. **Priorität:** `P2 (Mittel)`
4. **Betroffene Komponente:** PostgreSQL RPCs & Policies (`register_member_for_shift`, `event_shift_assign_self_confirm`, `submit_public_rental_request`, `record_invoice_payment`, `confirm_rental_payment`, `invoices`, `invoice_positions`, `poll_responses`, `poll_responses_log`)
5. **Beschreibung:**
   * **Schichtplanung (`a`):** `register_member_for_shift` prüft `COUNT(*)` ohne `FOR UPDATE` auf `event_shifts` (Überbuchung bei parallelen Klicks). Zudem erlaubt `event_shift_assign_self_confirm` (`UPDATE` mit `user_id = auth.uid()`) das Überschreiben von `shift_id` auf eine bereits volle Schicht.
   * **Vermietung (`b`):** `submit_public_rental_request` prüft Doppelbuchung ohne Lock / ohne partiellen `UNIQUE`-Index auf `start_date` und ohne Rate-Limit/CAPTCHA.
   * **Rechnungen (`c`):** `record_invoice_payment` und `confirm_rental_payment` sperren die Zielzeile nicht mit `FOR UPDATE` und begrenzen `p_amount` nicht gegen Doppelbuchungen/Überzahlungen; `invoices`/`invoice_positions` fehlen `CHECK`-Constraints (`>= 0`).
   * **Umfragen (`d`):** `poll_responses_member_write` prüft nicht `poll_events.aktiv = true` / Anmeldefrist; `poll_responses_log_member_insert` (`with_check = true`) erlaubt Mitgliedern das Einfügen gefälschter Audit-Einträge für beliebige `lizenz`-Nummern.
6. **Technischer Nachweis:** SQL-Funktionsdefinitionen & Policy-Dump auf CT 117 (`RT-25`: `INSERT INTO public.poll_responses_log (event_id, lizenz, action) VALUES (..., '999999', 'TEST_ROLLBACK_SPOOF')` erfolgreich als reines Mitglied!).
7. **Reproduzierbare Schritte (gefahrlos):** `ROLLBACK`-Test `RT-25` auf CT 117 für `poll_responses_log`; `pg_get_functiondef` / `pg_policies` / `pg_constraint` Auswertung für die übrigen Punkte.
8. **Mögliche Auswirkungen:** Überbuchte Schichten, doppelte Schützenhaus-Buchungen an einem Datum, veränderte Abstimmungs-/RSVP-Stimmen nach Fristende, verfälschte Audit-Logs in `poll_responses_log` und versehentliche doppelte Zahlungsverbuchungen bei parallelen Requests.
9. **Einschätzung der tatsächlichen Ausnutzbarkeit:** **Mittel** (teils durch parallele Nutzung/Fehlbedienung, teils durch direkte PostgREST-Aufrufe von Mitgliedern/Anonymen ausnutzbar).
10. **Konkrete Lösungsempfehlung:** `SELECT ... FOR UPDATE` in `register_member_for_shift`, `record_invoice_payment`, `confirm_rental_payment`; partieller `UNIQUE`-Index auf `rental_requests(start_date) WHERE status <> 'cancelled' AND COALESCE(is_inquiry,false)=false` + Rate-Limit; `event_shift_assign_self_confirm` auf Bestätigungsspalten beschränken (oder durch `confirm_my_shift()` RPC ersetzen); `poll_responses_member_write` um `EXISTS (SELECT 1 FROM poll_events e WHERE e.id=event_id AND e.aktiv=true)` ergänzen; `poll_responses_log` per Trigger aus `poll_responses` befüllen statt direktem `INSERT`-Grant für `authenticated`.
11. **Erforderlicher Regressionstest:** `RT-25` + erweiterte Konkurrenz-/RLS-Tests.
12. **Aktueller Status:** **Neu festgestellt – Offen**

---

#### `SEC-035` – RBAC-Bypass in `get_member_pendenzen_count()`, `get_system_mail()`-Leak & DB-Funktions-/View-Hygiene
1. **Befund-ID:** `SEC-035`
2. **Titel:** Deaktivierte Admins & fachfremde Vorstände erhalten Board-Pendenzen über `get_member_pendenzen_count()`, `get_system_mail()` leakt interne Verteileradressen an Mitglieder, und 2 `SECURITY DEFINER`-Funktionen / 1 View weisen Config-Mängel auf
3. **Priorität:** `P2 (Mittel)`
4. **Betroffene Komponente:** `public.get_member_pendenzen_count()`, `public.get_system_mail()`, `public.user_roles` (`d.hunziker`), `public.sync_invoice_payments_status()`, `public.log_mail_sent()`, `public.v_board_members_public`
5. **Beschreibung:** (1) `get_member_pendenzen_count(p_lizenz, true)` ermittelt `v_caller_is_board` über direkte Abfrage auf `user_roles` und `admin_profiles` ohne `is_deactivated_admin()` und ohne Modul-RBAC. Dadurch erhalten sowohl der deaktivierte Admin `d.hunziker` (`is_active = false`, besitzt weiterhin `{vorstand}` in `user_roles` mit `granted_at 2026-11-20`) als auch fachfremde Teilrollen (`jungschuetzenleiter`) sämtliche Vorstands-Kennzahlen (`board_invoices_overdue: 9`, `board_invoices_draft: 7`, `board_rentals: 1`, `board_polls_past: 4`). (2) `get_system_mail(p_schluessel)` prüft nur `auth.uid() IS NOT NULL` und liefert damit jedem regulären Mitglied interne Empfängeradressen wie `Info_Mail_Bank_Eingang`. (3) `sync_invoice_payments_status()` und `log_mail_sent()` sind `SECURITY DEFINER` ohne `SET search_path`; `v_board_members_public` fehlt `security_invoker = on`.
6. **Technischer Nachweis:** `ROLLBACK`-Test `RT-24` auf CT 117:
   * Als `d.hunziker` (`is_active=false`): `get_member_pendenzen_count(NULL, true)` -> `{"total": 21, "board_total": 21, "board_invoices_overdue": 9, ...}` (während `my_permissions()` sauber `{}` liefert).
   * Als `jungschuetzenleiter`: identische `21` Vorstands-Pendenzen inkl. Finanzen & Vermietung.
   * Als reines `member`: `length(get_system_mail('Info_Mail_Bank_Eingang'))` -> `28` Zeichen.
7. **Reproduzierbare Schritte (gefahrlos):** Siehe `RT-24` (`BEGIN ... SET LOCAL ROLE authenticated ... ROLLBACK` auf CT 117).
8. **Mögliche Auswirkungen:** Informationsabfluss interner Finanz-/Verwaltungszahlen und interner Bank-/Verteiler-E-Mail-Adressen an deaktivierte oder unberechtigte Konten; theoretisches `search_path`-Härtungsdefizit bei `sync_invoice_payments_status()`.
9. **Einschätzung der tatsächlichen Ausnutzbarkeit:** **Mittel** (direkt über PostgREST `/rest/v1/rpc/...` durch jedes angemeldete Mitglied bzw. deaktivierte Konto abrufbar).
10. **Konkrete Lösungsempfehlung:** (a) In `get_member_pendenzen_count()` `NOT public.is_deactivated_admin(auth.uid())` und modulgenaue `rbac_allows()`-Checks pro Zähler ergänzen; (b) `user_roles`-Eintrag `{vorstand}` für `d.hunziker` bereinigen; (c) `get_system_mail()` / `get_system_mail_array()` auf `rbac_allows` (oder ausschliesslich `service_role`/Edge-Functions) einschränken; (d) `SET search_path TO 'public', 'pg_temp'` bei `sync_invoice_payments_status()` und `log_mail_sent()` sowie `security_invoker = on` bei `v_board_members_public` setzen.
11. **Erforderlicher Regressionstest:** `RT-24`.
12. **Aktueller Status:** **Neu festgestellt – Offen**

---

#### `SEC-036` – KI-Governance-, Worker-RBAC- & Client-Token-Lücken
1. **Befund-ID:** `SEC-036`
2. **Titel:** Unvalidierter `model`-Parameter in `resultate/*`, fehlende Modul-RBAC (`news`, `whisper`, `check_ai_models`), fehlende Ownership (`get_standblatt`), fehlende Limits/Audit-Logs, `archiv_ai_token` im `localStorage` & freie `mr-worker-url`
3. **Priorität:** `P2 (Mittel)`
4. **Betroffene Komponente:** `WORKER/v1-vorstand.js` (Z. 130–200, 1107–1323, 1838–1902, 1921–2264, 2397–2456), `vorstand/js/archiv.js` (Z. 81, 1797, 1941–2099), `vorstand/js/meeting-recorder.js` (Z. 14–21, 851–860, 1181–1204)
5. **Beschreibung:**
   * `v1-vorstand.js` interpoliert in `handleResultateKiRoutes` (`Z. 1921, 2014, 2097, 2181`) den Parameter `model` ungeprüft in die Google-Gemini-API-URL (offen für jedes Mitglied!).
   * `module=news` (`generate_protocol` als unbegrenzter Freitext-Gemini-Proxy, `test_social` inkl. Meta-Scopes/Token-Ablauf), `module=resultate` (`ocr`, `ocr_text`), `module=whisper` und `action=check_ai_models` prüfen keine modulgenauen `.manage`-/`.view`-Rechte.
   * `get_standblatt` (`Z. 2241-2264`) prüft weder `customMetadata.uploaded_by === authUser.id` noch Schützenmeister-/Vorstandsrechte.
   * Alle KI-Endpunkte im Worker haben weder Rate-Limits, noch konsistente Payload-Grössenlimits (ausser `upload_standblatt`/`whisper`), noch ein serverseitiges KI-Audit-Log.
   * `checkAndTestAiModels` (`Z. 1838-1902`) schreibt `ai_model_health`/`mail_logs` mit `ANON_KEY` (schlägt seit RLS-Härtung still fehl).
   * `vorstand/js/archiv.js` speichert `archiv_ai_token` im Klartext in `localStorage` und zeigt das Einstellungs-Modal ohne `canManageArchiv()`; `vorstand/js/meeting-recorder.js` erlaubt eine beliebige `mr-worker-url` und sendet Sitzungs-Audio + Supabase-JWT dorthin.
6. **Technischer Nachweis:** Siehe exakte Zeilenreferenzen in `WORKER/v1-vorstand.js`, `vorstand/js/archiv.js` und `vorstand/js/meeting-recorder.js`.
7. **Reproduzierbare Schritte (gefahrlos):** Statische Code-Inspektion der Worker-Routen und Client-Dateien.
8. **Mögliche Auswirkungen:** Unkontrollierbarer Verbrauch von Gemini-/Workers-AI-Kontingenten durch Mitglieder oder kompromittierte Accounts, Abruf fremder Standblatt-Fotos aus R2, unbemerkter Ausfall des KI-Healthchecks, potenzieller Audio-/JWT-Abfluss bei manipulierter `mr-worker-url` (z. B. in Verbindung mit `localStorage`-Manipulation).
9. **Einschätzung der tatsächlichen Ausnutzbarkeit:** **Mittel** (erfordert reguläres Mitglieds- oder Board-Konto).
10. **Konkrete Lösungsempfehlung:** (a) Strikte Gemini-Modell-Allowlist/Regex (`/^gemini-[a-zA-Z0-9.\-_]+$/`) und Payload-Grössenlimits auf allen KI-Routen; (b) modulgenaue RBAC (`news.manage`, `meeting.manage`, `resultate.manage`, `admin` für `check_ai_models`); (c) `get_standblatt` strikt auf `uploaded_by === authUser.id` oder `jahresmeisterschaft.view`/`resultate.view` beschränken; (d) Rate-Limit & serverseitiges KI-Nutzungslog ergänzen und Healthcheck-Write mit `SERVICE_ROLE_KEY` (inkl. `res.ok`-Prüfung) ausführen; (e) `archiv_ai_token`-Eingabe/Speicherung aus `archiv.js` entfernen und `mr-worker-url` auf vertrauenswürdige `v1-vorstand-api`-Origin festnageln.
11. **Erforderlicher Regressionstest:** `RT-28`.
12. **Aktueller Status:** **Neu festgestellt – Offen**

---

#### `SEC-037` – Authentifizierungs- & Session-Härtung (MFA, Timebox, Phone-Signup, Query-PIN, `localhost`)
1. **Befund-ID:** `SEC-037`
2. **Titel:** Fehlende MFA auf allen Konten (`0/11`), keine Session-Timebox, aktives `EXTERNAL_PHONE_ENABLED`, `localhost` in `URI_ALLOW_LIST` & PIN im `?auth_session=`-Query-String
3. **Priorität:** `P2 (Mittel)`
4. **Betroffene Komponente:** CT 117 GoTrue-Konfiguration (`/opt/supabase/docker/.env`), `app.js` (Z. 1475, 1545, 1881)
5. **Beschreibung:** Keines der 11 `auth.users`-Konten (inkl. Superuser `admin` und Vorstand) hat MFA (`auth.mfa_factors = 0`) eingerichtet. GoTrue-Sessions laufen ohne absolute Maximaldauer (`auth.sessions` zeigt > 10 Tage aktive Sessions). `GOTRUE_EXTERNAL_PHONE_ENABLED=true` und `GOTRUE_SMS_AUTOCONFIRM=true` sind trotz `0` Phone-Usern aktiviert. `GOTRUE_URI_ALLOW_LIST` enthält `http://localhost:8085/*` und `http://localhost:3000/*`. Zudem übergibt `app.js` bei Website-SSO die 6-stellige `lizenz` (= Login-PIN) im URL-Query-String `?auth_session=`.
6. **Technischer Nachweis:** SQL- & Env-Abfrage auf CT 117 (`RT-20`): `mfa_factors = 0`, `phone_users = 0`, `min(created_at) = 2026-11-14`, `max(created_at) = 2026-11-21`, GoTrue Env `GOTRUE_EXTERNAL_PHONE_ENABLED=true`, `GOTRUE_URI_ALLOW_LIST=...localhost...`.
7. **Reproduzierbare Schritte (gefahrlos):** Read-Only-Inspektion der GoTrue-Umgebungsvariablen und `auth.mfa_factors`/`auth.sessions` auf CT 117 sowie `app.js`.
8. **Mögliche Auswirkungen:** Erhöhtes Übernahmerisiko bei kompromittierten Vorstands-Passwörtern (kein zweiter Faktor), unnötig lange gültige Sessions auf gestohlenen Geräten und Exposition der PIN in Browser-Verlauf / Referrer-Logs.
9. **Einschätzung der tatsächlichen Ausnutzbarkeit:** **Mittel** (als verstärkender Faktor bei Phishing, Passwort-Wiederverwendung oder Shared Devices).
10. **Konkrete Lösungsempfehlung:** (a) TOTP-MFA für `admin` und Vorstandskonten im Portal einführen; (b) `GOTRUE_SESSIONS_TIMEBOX` / `GOTRUE_SESSIONS_INACTIVITY_TIMEOUT` und GoTrue-Rate-Limit-Variablen explizit setzen; (c) `GOTRUE_EXTERNAL_PHONE_ENABLED=false` setzen und `localhost`-URLs produktiv aus `GOTRUE_URI_ALLOW_LIST` entfernen; (d) `?auth_session=`-Query-Weitergabe durch Same-Origin-Session ersetzen.
11. **Erforderlicher Regressionstest:** `RT-20` + Prüfung `auth.mfa_factors` / GoTrue `/settings`.
12. **Aktueller Status:** **Neu festgestellt – Offen**

---

#### `SEC-038` – Edge-Function- & Mail-Härtung (Bank-Mails, Storage-/Immich-Pfade, Member-Mails, OneSignal-Keys in `GAS/`)
1. **Befund-ID:** `SEC-038`
2. **Titel:** Fehlende SPF/DKIM/DMARC-Prüfung in `process-bank-mails`, unvalidierte Pfad-/UUID-Segmente in Edge Functions, horizontales Member-Mail-Relay & alte OneSignal-Keys in lokalem `GAS/`
3. **Priorität:** `P2 (Mittel)`
4. **Betroffene Komponente:** `supabase/functions/process-bank-mails/index.ts` (Z. 609–622, 728–736), `generate-pdf/index.ts` (Z. 4562, 4700, 4935), `immich-sync/index.ts` (Z. 364, 395, 609), `immich-upload/index.ts` (Z. 223), `send-email/index.ts` (Z. 437–462), lokale `GAS/`-Dateien (4 Alt-Skripte)
5. **Beschreibung:**
   * `process-bank-mails` verarbeitet alle Mails im IMAP-Ordner `Raiffeisen` (`ALL`) bzw. `FROM "noreply@ebanking.raiffeisen.ch"` in `INBOX`, ohne `Authentication-Results` (DKIM/DMARC-Pass) zu prüfen. Eine gefälschte oder fehlgeleitete Mail könnte eine Zahlungsbestätigung inkl. Schlüssel-Mail auslösen.
   * `generate-pdf` interpoliert `payload.year` und `recordId` ohne `/^\d{4}$/` bzw. strikte ID-Regex in Storage-/Archivpfade; `immich-sync` und `immich-upload` interpolieren `albumId`/`targetAlbumId` ohne UUID-Regex in interne Immich-API-Pfade.
   * `send-email` (`isMemberStandblattFlow`) erlaubt jedem Mitglied ohne Rate-Limit das Versenden beliebiger Betreffs/HTML-Inhalte über `info@sportschuetzen-muhen.ch` an jedes andere Mitglied (mit CC an Standblatt-Verteiler).
   * Im lokalen, ungetrackten `GAS/`-Verzeichnis stehen in 4 Dateien alte OneSignal-REST-API-Key-Strings (`os_v2_app_*`).
6. **Technischer Nachweis:** Code-Inspektion der genannten Edge Functions (hash-identisch mit CT 117) und Suche im lokalen `GAS/`-Ordner (keine Keys im Bericht ausgegeben).
7. **Reproduzierbare Schritte (gefahrlos):** Statische Analyse der Edge Functions und des lokalen `GAS/`-Archivs.
8. **Mögliche Auswirkungen:** Potenzielle Falschverbuchung von Mietzahlungen bei manipulierten Mails, Pfad-Manipulation durch berechtigte Manager, internes Mail-Spoofing zwischen Vereinsmitgliedern sowie Risiko eines veralteten OneSignal-Keys bei fehlender Rotation nach Migration.
9. **Einschätzung der tatsächlichen Ausnutzbarkeit:** **Niedrig–Mittel** (DMARC `p=reject` bei `ebanking.raiffeisen.ch` erschwert Spoofing extern, sofern Infomaniak dies prüft; Standblatt-Mail-Missbrauch ist intern durch jedes Mitglied möglich).
10. **Konkrete Lösungsempfehlung:** (a) In `process-bank-mails` Header-Prüfung (`Authentication-Results` / `dkim=pass` & `dmarc=pass` + exakte `From`-Prüfung auch im Ordner `Raiffeisen`) ergänzen; (b) strikte Regex-Prüfung für `year` (`/^\d{4}$/`), `recordId` und Immich-`albumId` (UUID); (c) `isMemberStandblattFlow` strikt auf die eigene E-Mail des angemeldeten `callerUser` (oder ausschließlich an `Info_Mail_Standblatt_Upload`) und mit Rate-Limit beschränken; (d) OneSignal REST API Key in `system_app_configs` & OneSignal Dashboard prüfen/rotieren und `GAS/`-Alt-Deployments deaktivieren.
11. **Erforderlicher Regressionstest:** `RT-12` (erweitert um Pfad-/UUID- und `isMemberStandblattFlow`-Tests).
12. **Aktueller Status:** **Neu festgestellt – Offen**

---

#### `SEC-039` – Infrastruktur-, OS- & Container-Härtung auf CT 117 & Immich-Access
1. **Befund-ID:** `SEC-039`
2. **Titel:** Inaktive Host-Firewall (`ufw`), Supavisor-Pooler auf `0.0.0.0` ohne SSL, SSH-Passwortauthentifizierung, fehlendes `unattended-upgrades`/`fail2ban`, `:rw`-Functions-Mount & fehlender Cloudflare-Access vor Immich
3. **Priorität:** `P2 (Mittel)`
4. **Betroffene Komponente:** CT 117 (`supabase-verein` OS, `/etc/ssh/sshd_config`, `docker-compose.yml`, Netzwerk `192.168.68.0/24`), Cloudflare Access (`immich-muhen.danfamily.uk`)
5. **Beschreibung:** Auf CT 117 ist keine lokale Firewall (`ufw` inaktiv, `INPUT ACCEPT`) aktiv; Supavisor lauscht auf `0.0.0.0:5432` und `:6543` (`ssl=off`), Envoy auf `0.0.0.0:8000`. `sshd` erlaubt `PasswordAuthentication yes`, `X11Forwarding yes` und `AllowTcpForwarding yes`. `unattended-upgrades` und `fail2ban` fehlen. `supabase-edge-functions` mountet das Functions-Verzeichnis als `:rw`. Zudem liegt `immich-muhen.danfamily.uk` öffentlich ohne Cloudflare Access im Internet.
6. **Technischer Nachweis:** Read-Only-Systeminspektion auf CT 117 am `2026-11-24`: `ufw status` = `inactive`; `ss -tulpn` zeigt `*:22`, `0.0.0.0:5432`, `0.0.0.0:6543`, `0.0.0.0:8000`; `sshd -T` bestätigt `passwordauthentication yes`, `x11forwarding yes`, `allowtcpforwarding yes`; `docker inspect` zeigt `.../functions:/home/deno/functions:rw,z`; `curl -I https://immich-muhen.danfamily.uk/` liefert `HTTP 200` ohne Cloudflare-Access-Redirect.
7. **Reproduzierbare Schritte (gefahrlos):** Read-Only-Ausführung von `ufw status`, `ss -tulpn`, `sshd -T`, `docker inspect` auf CT 117.
8. **Mögliche Auswirkungen:** Erhöhte laterale Angriffsfläche im Vereins-LAN (`192.168.68.0/24`) inkl. unverschlüsseltem DB-Pooler-Traffic im LAN, Persistenzmöglichkeit bei Kompromittierung der Edge-Runtime durch `:rw`-Mount und ungeschützte Angriffsfläche auf die Immich-Login-Oberfläche im Internet.
9. **Einschätzung der tatsächlichen Ausnutzbarkeit:** **Niedrig–Mittel** (erfordert LAN-Zugang für `:5432`/`:6543`/`:22` bzw. eine Lücke in Immich oder Edge-Runtime).
10. **Konkrete Lösungsempfehlung:** (a) `ufw` auf CT 117 aktivieren (nur benötigte LAN-/Admin-IPs für SSH `:22` und `cloudflared` `:8000` freigeben; `:5432`/`:6543` auf `127.0.0.1` binden oder sperren, da intern nur Docker-Netz genutzt wird); (b) `PasswordAuthentication no`, `X11Forwarding no`, `AllowTcpForwarding no` in `sshd_config`; (c) `unattended-upgrades` (Security-Updates) und `fail2ban` installieren; (d) Functions-Mount in `supabase-edge-functions` auf `:ro` ändern; (e) `immich-muhen.danfamily.uk` mit Cloudflare Access schützen (Ausnahme nur für geteilte API-Pfade/Website-Worker-Header).
11. **Erforderlicher Regressionstest:** `RT-29`.
12. **Aktueller Status:** **Neu festgestellt – Offen**

---

#### `SEC-040` – Fehlende automatisierte DB-/Storage-Backups innerhalb von CT 117 & fehlender Restore-Test
1. **Befund-ID:** `SEC-040`
2. **Titel:** Kein PostgreSQL-WAL-Archiving (`archive_mode=off`), keine lokalen DB-/Storage-Backup-Jobs auf CT 117 und kein dokumentierter/getesteter Wiederherstellungsprozess
3. **Priorität:** `P2 (Mittel)`
4. **Betroffene Komponente:** CT 117 PostgreSQL, `/opt/supabase/docker/volumes/storage/`, Backup- & Restore-Konzept (`docs/`)
5. **Beschreibung:** Auf CT 117 ist `archive_mode = off`, und weder in `/root` Crontab noch in `/etc/cron.*` existiert ein `pg_dump`-, `pg_basebackup`- oder Storage-Sync-Job. Ob und wie häufig Proxmox-Snapshots / PBS auf Host-Ebene laufen und ob diese inkonsistente laufende PostgreSQL-Container-Zustände sauber einfangen, konnte ohne Proxmox-Host-Zugriff nicht verifiziert werden. Zudem existiert kein dokumentierter und getesteter Wiederherstellungsprozess.
6. **Technischer Nachweis:** PostgreSQL-Query auf CT 117 (`archive_mode = off`, `archive_command = (disabled)`) und Inspektion von `crontab -l` und `/etc/cron.*` (nur `/opt/muhen-ca/check-printer-cert.sh` und Systemjobs).
7. **Reproduzierbare Schritte (gefahrlos):** Read-Only-Prüfung von `pg_settings` und Cron-Verzeichnissen auf CT 117.
8. **Mögliche Auswirkungen:** Risiko inkonsistenter Container-Backups bei laufenden DB-Schreibvorgängen (fehlende konsistente SQL-Dumps / PITR), Datenverlust zwischen Proxmox-Backup-Läufen und Verzögerung oder Scheitern im Ernstfall ohne getestetes Restore-Runbook.
9. **Einschätzung der tatsächlichen Ausnutzbarkeit:** **Betriebs-/Verfügbarkeitsrisiko (Relevant für Datenintegrität & Ransomware-/Ausfall-Resilienz).**
10. **Konkrete Lösungsempfehlung:** (a) Täglichen automatisierten `pg_dumpall` / `pg_dump -Fc` + Sync von `/opt/supabase/docker/volumes/storage/` und `.env` (verschlüsselt auf externem Ziel / PBS mit Append-Only/Immutable-Schutz) einrichten; (b) Proxmox-Host-/PBS-Backup-Plan (Aufbewahrung, Verschlüsselung, Offsite-Kopie) dokumentieren; (c) einmaligen isolierten Test-Restore gemäss Plan in Kapitel 6.9 durchführen und protokollieren.
11. **Erforderlicher Regressionstest:** `RT-29` + protokollierter Test-Restore-Nachweis.
12. **Aktueller Status:** **Neu festgestellt – Offen**

---

#### `SEC-041` – Festkasse ohne PIN-Sperre, Cross-App-JWT-Mitnutzung & Service-Worker-Hygiene
1. **Befund-ID:** `SEC-041`
2. **Titel:** Fehlende Bediener-/Admin-PIN-Sperre in der Festkasse (`kasse/**`), unkontrollierte Mitnutzung von Vorstands-JWTs, Demo-Daten in `FestkasseDB` & fehlender Origin-Check in `kasse/sw.js`
3. **Priorität:** `P2 (Mittel)`
4. **Betroffene Komponente:** `kasse/index.html`, `kasse/kasse.js` (Z. 1537–1584, 1660–1689), `kasse/epos-print.js` (Z. 395–408), `kasse/db.js` (Z. 235–338), `kasse/sw.js` (Z. 69–145)
5. **Beschreibung:** Die Festkassen-PWA verfügt über keinerlei Authentifizierung oder Admin-PIN für sensible Funktionen. Jeder mit physischem Zugriff auf das Kassen-iPad (oder per Direktaufruf von `/kasse/index.html`) kann die hinterlegte **TWINT PayLink-URL** (`setting-twint-paylink`) ändern, Z-Berichte auslösen oder Bestellnummern zurücksetzen. Zudem liest `kasse/epos-print.js` automatisch ein beliebiges auf dem Gerät verbliebenes `sb-supabase-muhen-auth-token` aus `localStorage` aus. `kasse/db.js` seeded beim Initialstart Beispiel-Helfernamen/-Telefonnummern, und `kasse/sw.js` fängt auch Cross-Origin-GETs ohne frühen Origin-Filter ab.
6. **Technischer Nachweis:** Code-Inspektion der Dateien `kasse/kasse.js`, `kasse/epos-print.js`, `kasse/db.js` und `kasse/sw.js`.
7. **Reproduzierbare Schritte (gefahrlos):** Öffnen von `/kasse/index.html` ohne Anmeldung erlaubt direkten Zugriff auf `⚙️ Drucker` (`setting-twint-paylink`) und `Kassensturz & Z-Bericht`.
8. **Mögliche Auswirkungen:** Betrugsrisiko (Umleitung von TWINT-Zahlungen auf fremde RaiseNow-Links am Fest-iPad), Manipulation von Kassenabschlüssen und versehentliche Mitnutzung von Vorstands-JWTs für Druckaufträge.
9. **Einschätzung der tatsächlichen Ausnutzbarkeit:** **Mittel** (erfordert Zugriff auf das Kassen-iPad im Festbetrieb oder ungesichertes Kassen-Gerät).
10. **Konkrete Lösungsempfehlung:** (a) Admin-Einstellungen (TWINT-PayLink, Drucker-IP, Z-Abschluss/Reset) mit einer eigenen Kassen-Admin-PIN oder dedizierter Kassen-Session schützen; (b) `kasse/sw.js` zu Beginn von `fetch` um `if (url.origin !== self.location.origin) return;` ergänzen; (c) Demo-Seed-Daten aus `kasse/db.js` entfernen; (d) bei Nutzung eines Vorstands-Geräts als Kasse vorher explizit ausloggen (`SEC-028`).
11. **Erforderlicher Regressionstest:** `RT-27` (`TF-PWA-04`, `TF-PWA-05`).
12. **Aktueller Status:** **Neu festgestellt – Offen**

---

#### `SEC-042` – Informationspreisgabe & Logging-/DB-Hygiene (`console.log` PID/E-Mails, Alt-Backup-Tabelle, Storage-Hygiene, `document.write`/`noopener`)
1. **Befund-ID:** `SEC-042`
2. **Titel:** 6-stellige PID (= Login-PIN) & E-Mail-Adressen in `console.log`, Alt-Backup-Tabelle im `public`-Schema, `vereins-dokumente`-/`club-documents`-Policies sowie `document.write()` & fehlendes `noopener`
3. **Priorität:** `P3 (Niedrig)`
4. **Betroffene Komponente:** `index.html` (Z. 81), `app.js` (Z. 1491, 2392), `vorstand/js/auth.js` (Z. 12, 130, 250, 731–865), `manager-mail.js`, `mail-engine.js`, `gv-dossier.js`, `public.members_backup_pre_access_20261107`, Storage Buckets `vereins-dokumente`/`club-documents`, `pdf-engine.js` (Z. 291) & weitere Druckfenster (`window.open` ohne `noopener`)
5. **Beschreibung:** (a) `index.html:81` und `app.js:2392` geben die 6-stellige `PID` (= Login-PIN!) im Klartext per `console.log` aus; `auth.js` und Mail-Skripte loggen E-Mail-Adressen und Empfängerlisten. (b) Im Schema `public` liegt noch die temporäre Tabelle `members_backup_pre_access_20261107` (`84` Zeilen; zwar ohne Grants für `anon`/`authenticated`, aber unnötige Altlast). (c) Der leere Bucket `vereins-dokumente` erlaubt `member`-`SELECT` via Alt-Rollenprüfung; `club-documents` hat kein `allowed_mime_types`-Limit. (d) `pdf-engine.js:291` schreibt `result.pdfBase64` ungeprüft via `document.write`, und mehrere `window.open(..., '_blank')`-Aufrufe setzen kein `noopener,noreferrer`.
6. **Technischer Nachweis:** Code-Inspektion und PostgreSQL-Abfrage auf CT 117 (`members_backup_pre_access_20261107`: 84 Zeilen, `0` Grants für `anon`/`authenticated`; `vereins-dokumente`: `0` Objekte).
7. **Reproduzierbare Schritte (gefahrlos):** Öffnen der Browser-DevTools bei Anmeldung in `index.html`/`vorstand/`; SQL-Abfrage auf `pg_tables`/`storage.buckets`.
8. **Mögliche Auswirkungen:** Ablesen der 6-stelligen PIN oder E-Mails in Browser-Logs auf geteilten Geräten; unnötige Altlasten in Datenbank/Storage; geringes Tabnabbing-/Base64-Risiko bei manipulierten PDF-Responses.
9. **Einschätzung der tatsächlichen Ausnutzbarkeit:** **Niedrig.**
10. **Konkrete Lösungsempfehlung:** Debug-Logs mit PIDs/E-Mails entfernen, `members_backup_pre_access_20261107` nach Verifikation droppen (oder aus `public` verschieben), `vereins-dokumente`-Alt-Policy bereinigen, `allowed_mime_types` für `club-documents` setzen, `pdfBase64` auf `data:application/pdf;base64,` prüfen (oder Blob-URL nutzen) und `noopener,noreferrer` ergänzen.
11. **Erforderlicher Regressionstest:** Code-Review + DB-Check.
12. **Aktueller Status:** **Neu festgestellt – Offen**

---

#### `SEC-043` – Build-, Proxy- & Edge-Function-Hygiene (Immich-Proxy `..`, Mail-HTML, Push-Spoofing, Excel-Formeln, `_site/`-Reste, `postMessage`)
1. **Befund-ID:** `SEC-043`
2. **Titel:** Dot-Segment-Verhalten (`..`) im Immich-Proxy, unescaped HTML in internen Mails, Client-`sent_by_user`/`target_url` in Push-Logs, fehlendes Excel-Formula-Prefixing, unnötige `_site/`-Dateien & `postMessage('*')`
3. **Priorität:** `P3 (Niedrig)`
4. **Betroffene Komponente:** `WORKER/sportschuetzen-website-worker.js` (Z. 107–161), `supabase/functions/_shared/rental-mail.ts` (Z. 144–151, 329–336), `process-bank-mails/index.ts` (Z. 755, 790), `send-push-notification/index.ts` (Z. 120, 149, 196), `sync-calendar/index.ts` (Z. 288), `export-results-excel/index.ts` (Z. 81), `vorstand/js/ai-health.js` (Z. 98–175), `.github/workflows/pages.yml`, `index.html`/`app.js`/`app/*.html`
5. **Beschreibung:** (a) Im Website-Worker lässt `encodeURIComponent` `..`-Segmente unverändert und `size` ungeprüft; beim Video-Proxy fehlen Range-Header. (b) `rental-mail.ts` und `process-bank-mails` setzen externe Mieter-/Bank-Texte unescaped in HTML-E-Mails ein. (c) `send-push-notification` speichert `sent_by_user` aus dem Client-Body und prüft `target_url` nicht auf `https://`; `sync-calendar` übernimmt im öffentlichen Block-Fall `initials` vom Client; `export-results-excel` maskiert führende `=`/`+`/`-`/`@` nicht gegen CSV/Excel-Formula-Injection; `ai-health.js` rendert Fehlermeldungen unescaped. (d) `pages.yml` kopiert noch `sportschuetzen-website/frontend/docs/BILDER_OPTIMIERUNG.md`, doppelte PDFs ausserhalb `frontend/` sowie 13 unreferenzierte Legacy-JS-Stubs nach `_site/`; `index.html`/`app.js`/`app/*.html` nutzen `postMessage(..., '*')` ohne `event.origin`-Prüfung.
6. **Technischer Nachweis:** Code-Inspektion aller genannten Dateien und Zeilen.
7. **Reproduzierbare Schritte (gefahrlos):** Statische Code-Analyse.
8. **Mögliche Auswirkungen:** Geringe Pfad-/Darstellungsfehler, kosmetische HTML-Manipulation in internen Benachrichtigungs-Mails, verfälschtes `sent_by_user`-Feld im Push-Log durch ohnehin berechtigte Sender, potenzielle Excel-Warnungen bei sonderzeichenhaltigen Namen.
9. **Einschätzung der tatsächlichen Ausnutzbarkeit:** **Niedrig.**
10. **Konkrete Lösungsempfehlung:** UUID-/Allowlist-Check + `..`-Sperre im Website-Worker; HTML-Escaping in `rental-mail.ts`/`process-bank-mails`/`ai-health.js`; `sent_by_user` serverseitig aus `user.email` setzen und `target_url` auf `https://` prüfen; Formula-Prefixing in `export-results-excel`; `_site/`-Ausschluss um `frontend/docs/` & Legacy-Stubs erweitern; `postMessage` auf `window.location.origin` einschränken.
11. **Erforderlicher Regressionstest:** Code-Review + Build-Artefakt-Prüfung (`_site/`).
12. **Aktueller Status:** **Neu festgestellt – Offen**

---

## 8. Bereits bekannte und weiterhin offene bzw. bestätigte Befunde (`SP-2026-001` & `SP-2026-002`)

*(Hinweis: Historische Befunde, die bereits behoben wurden, werden hier klar als behoben ausgewiesen und nicht erneut als offen gezählt.)*

| Befund-ID | Ursprüngliche Prüfung | Aktueller Status am `2026-11-24` | Ergebnis der Nachprüfung in `SP-2026-003` |
| :--- | :--- | :--- | :--- |
| **`SEC-023`** (P2) | `SP-2026-002` | **Offen (unverändert bestätigt)** | Live auf CT 117 bestätigt (`RT-21`): `0` GoBD-Sperrtrigger auf `invoices`/`invoice_positions`; `user_has_permission` existiert nicht (`process-bank-mails/index.ts:555`); `Authorization.includes(supabaseServiceKey)` (`Z. 564`) weiterhin vorhanden. |
| **`SEC-008` & `SEC-019` (`origin/main`)** | `SP-2026-001` / `SP-2026-002` | **Teilbehoben (auf `origin/main` offen)** | `migration-supabase` (`8252dab`) und Live-Immich sind sauber; `origin/main` (`a66ee88`, 210 Commits) ist noch unbereinigt und live auf GitHub Pages (ersetzt sich beim geplanten Go-Live-Switch). |
| **`SEC-021`** (P2) | `SP-2026-002` | **Teilbehoben (DB/Edge aktiv, WAF/Turnstile & `localhost` offen)** | DB-Rate-Limit und `send-email`-Sperren sind aktiv; Cloudflare WAF/Turnstile und Entfernung von `localhost` aus `GOTRUE_URI_ALLOW_LIST` weiterhin offen (ergänzt durch `SEC-037`). |
| **`SEC-022`** (P2) | `SP-2026-002` | **Teilbehoben (`login_sessions` aktiv, `raw_grid`/`poll_responses` Restrisiko)** | `login_sessions` bleibt gehärtet; `jm_seasons.raw_grid` und `poll_responses` für `authenticated` bleiben unverändert (für `anon` über Spalten-Grants geschützt). |
| **`SEC-024`** (P3) | `SP-2026-002` | **Offen (erweitert durch `SEC-032`)** | `sportschuetzen-muhen.ch` liefert weiterhin `SEC_E_UNTRUSTED_ROOT`, `CORS: *` aktiv; Alt-Worker sind hochgestuft als `SEC-032` (P1) ausgewiesen. |
| **`SEC-009` & `SEC-010`** | `SP-2026-001` | **Offen (Akzeptierte Restrisiken)** | `anon`-only-Sichtbarkeit auf `termine*` / `email-templates` privat (`SEC-009`) und Helfer-Kontaktdaten für eingeloggte Mitglieder (`SEC-010`) unverändert akzeptiert. |
| **`SEC-001`–`SEC-007`, `SEC-011`–`SEC-018`, `SEC-020`** | `SP-2026-001` / `SP-2026-002` | **Behoben & weiterhin wirksam** | Kernhärtungen (RLS, Private Buckets, Signup-Trigger, `custom_access_token_hook`, Envoy Basic Auth, Studio Access 2FA, 11/11 Edge Functions, `v1-vorstand-api` JWT) in `RT-17` bis `RT-20` bestätigt. *(Einziger separater Randbefund: `get_member_pendenzen_count()` als `SEC-035` erfasst.)* |

---

## 9. Bestandene und nicht bestandene Tests (`RT-17` bis `RT-30`)

*(Alle Tests wurden am `2026-11-24`, `10:38–10:50 CET` auf Commit `8252dab` / CT 117 / Live-Endpunkten rein lesend bzw. per `ROLLBACK` durchgeführt.)*

| Test-ID | Geprüfte Komponente & Umgebung | Was wurde geprüft? | Erwartetes Ergebnis | Tatsächliches Ergebnis & Beweismittel | Status | Einschränkungen |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **`RT-17`** | Edge Functions Repo (`8252dab`) vs. CT 117 | SHA256-Abgleich aller 9 Edge Functions + 2 `_shared`-Dateien | 100 % Übereinstimmung zwischen Git-Stand und CT 117 | Alle `11 / 11` SHA256-Hashes byte-identisch (`generate-pdf`, `send-email`, `process-bank-mails`, `immich-sync`, `immich-upload`, `pos-print`, `export-results-excel`, `send-push-notification`, `sync-calendar`, `_shared/cors.ts`, `_shared/rental-mail.ts`). | **BESTANDEN** | Standard-`hello`/`main` zusätzlich auf CT 117 (`hello` liefert `401` ohne Key). |
| **`RT-18`** | CT 117 PostgreSQL & Storage | RLS-Abdeckung, Public Buckets, `SECDEF` Dynamic SQL, `anon`-Spalten-Grants (`jm_*`, `contest_results`), `gallery_photos.detected_persons` | `0` Tabellen ohne RLS, `0` Public Buckets, `0` Dynamic SQL, keine PII/PIN für `anon` | `TABLES_NO_RLS = 0` (84 Tabellen), `PUBLIC_BUCKETS = 0` (6 Buckets), `SECDEF_DYNAMIC_SQL = 0`, `anon`-Grants auf `jm_seasons`/`jm_shooters`/`contest_results` ohne `raw_grid`/`person_number`/`jahrgang`; `0` public `detected_persons`. | **BESTANDEN** | `2` `SECDEF`-Funktionen ohne `search_path` & `1` View ohne `security_invoker` (`SEC-035`). |
| **`RT-19`** | CT 117 Archiv & KI-Dokumente (`ROLLBACK`) | Lesezugriff eines regulären Mitglieds auf `documents` (`vorstand`), `document_chunks`, `search_archive_fulltext('Protokoll', ..., true)` & `club-documents` | `0` sichtbare Vorstands-Dokumente/Chunks/Dateien bei 818 gespeicherten Vorstands-Dokumenten | `archive_vorstand_docs_visible = 0`, `archive_vorstand_chunks_visible = 0`, `archive_search_vorstand_hits = 0`, `club_docs_vorstand_storage_visible = 0`. | **BESTANDEN** | D1-Archiv-Bypass liegt ausserhalb von PostgreSQL im Worker (`RT-28`, `SEC-029`). |
| **`RT-20`** | CT 117 GoTrue & `auth.users`-Trigger | Prüfung von `enforce_known_member_or_admin_signup()` (Phone-/Empty-Email-Bypass) & `/auth/v1/settings` | Leere E-Mail-Adresse bei Signup wird durch Trigger mit `42501` blockiert | `IF v_clean_email = '' THEN RAISE EXCEPTION ... ERRCODE = '42501'` aktiv; `0` Phone-User in `auth.users`. | **BESTANDEN** | Aktive Passwort-/E-Mail-Wechsel-Tests ohne Testkonto offen; Phone-Provider noch aktiviert (`SEC-037`). |
| **`RT-21`** | CT 117 `invoices`, `pg_trigger`, `pg_proc`, `process-bank-mails` (`SEC-023`) | Existenz von GoBD-Sperrtriggern auf `invoices`/`invoice_positions` & Existenz der RPC `user_has_permission` | GoBD-Sperrtrigger vorhanden; `process-bank-mails` nutzt `rbac_allows` & striktes `===` | `0` Sperrtrigger auf `invoices`/`invoice_positions`; `USER_HAS_PERMISSION_EXISTS = 0`; `.includes(supabaseServiceKey)` weiter im Code (`Z. 564`). | **NICHT BESTANDEN** | Bestätigt `SEC-023` als offen. |
| **`RT-22`** | `https://sps-b55.pages.dev/` (Live HTTP) | Abruf von `docs/*.md`, `AGENTS.md`, `server.js`, `supabase/...` sowie Security-Header | `404`/gesperrt für interne Repo-Dateien; CSP, HSTS, XFO gesetzt | `docs/SICHERHEITSPRUEFUNG_UND_FREIGABE.md` (`200`, `65'507` B), `AGENTS.md` (`200`), `server.js` (`200`), `143_...sql` (`200`), `send-email/index.ts` (`200`); keine CSP/HSTS/XFO. | **NICHT BESTANDEN** | Verursacht `SEC-030` & Teil von `SEC-031`. |
| **`RT-23`** | Live Workers & DNS/TLS | Erreichbarkeit der 4 Legacy-Worker & TLS auf `sportschuetzen-muhen.ch` | Legacy-Worker stillgelegt (`404`/`410`/NXDOMAIN); gültiges TLS auf Apex | `sportschuetzen-whisper` (`405`), `jahresmeisterschaft-muhen` (`200`, `37'556` B), `termine` (`200`), `github-dropdown-refresh` (`400`) aktiv; Apex liefert `SEC_E_UNTRUSTED_ROOT`. | **NICHT BESTANDEN** | Bestätigt `SEC-032` & `SEC-024`. |
| **`RT-24`** | CT 117 RBAC-Randfunktionen (`ROLLBACK`) | Aufruf `get_member_pendenzen_count()` als deaktivierter Admin (`d.hunziker`) & als `jungschuetzenleiter`; `get_system_mail()` als reines `member` | `0` Vorstands-Pendenzen für `d.hunziker` & Fachfremde; `0` interne Verteiler für `member` | `d.hunziker` & `jungschuetzenleiter` erhalten `board_total = 21` (inkl. `board_invoices_overdue = 9`); `member` erhält `28`-Zeichen-Mail für `Info_Mail_Bank_Eingang`. | **NICHT BESTANDEN** | Bestätigt `SEC-035` (`d.hunziker` hat `my_permissions() = {}`, aber `{vorstand}` in `user_roles`). |
| **`RT-25`** | CT 117 Member-Insert-Isolation (`ROLLBACK`) | `INSERT` als reines `member` in `poll_responses_log` (fremde `lizenz`) & `contest_ocr_logs` (`standblatt`) | Unberechtigtes/fremdes `INSERT` wird blockiert | Beide `INSERT`s erfolgreich (`INSERT 0 1`) innerhalb der `ROLLBACK`-Transaktion. | **NICHT BESTANDEN** | Bestätigt `SEC-034` & Voraussetzung für `SEC-026`. |
| **`RT-26`** | Frontend-Quellcode (`index.html`, `app.js`, `vorstand/`, `website/`) | Statische Analyse von `?auth_session=`, Standblatt-Inbox, `app.js`, `onclick`, Custom-Sanitizer | Alle dynamischen/User-/URL-Daten korrekt escaped & URLs validiert | `?auth_session=` DOM-XSS (`SEC-027`), Standblatt-Inbox Stored XSS + `fileUrl`-JWT-Leak (`SEC-026`), breite PWA-/`onclick`-Lücken (`SEC-033`). | **NICHT BESTANDEN** | Statische Analyse (kein aktiver XSS-Test in Live-UI). |
| **`RT-27`** | PWA & Shared Devices (`auth.js`, `app.js`, `kasse/`) | Statische Prüfung Logout-Flow (`TF-PWA-01`–`05`), `localStorage`, OneSignal, `kasse/` | Vollständiges Clearing nach Logout, keine PIN-Speicherung, Kassen-Sperre | Stilles Auto-Re-Login via verbliebener PIN (`SEC-028`), verbleibende Transkripte/Caches/`archiv_ai_token`, keine Kassen-PIN (`SEC-041`). | **NICHT BESTANDEN** | Statische Code-Analyse. |
| **`RT-28`** | Worker & GAS (`v1-vorstand.js`, `website-worker.js`, `GAS/notfall_*`) | Prüfung RBAC, SSRF, Action-Smuggling, KI-Limits & Audit-Logging | Modulgenaue RBAC, exakte URL-Allowlists, keine unauthentifizierten GAS-Actions | `notfallVermietung` Action-Smuggling/IBAN-Override (`SEC-025`), `archiv`-D1-Bypass & `homeassistant-api`-SSRF (`SEC-029`), fehlende KI-Limits/Audit (`SEC-036`). | **NICHT BESTANDEN** | Live-GAS-Ausführung gemäss Sicherheitsregel nicht getestet. |
| **`RT-29`** | CT 117 OS, SSH, Docker & Backup | Prüfung `ufw`, `sshd -T`, `ss -tulpn`, `docker inspect`, `pg_settings` & Crontabs | Firewall aktiv, SSL/Localhost-Binding, Key-Only-SSH, `:ro` Mounts, DB-Backups | `ufw` inaktiv, Pooler auf `0.0.0.0` (`ssl=off`), SSH `PasswordAuthentication yes`, `:rw` Functions, `archive_mode=off` & keine DB-Crondumps. | **NICHT BESTANDEN** | Bestätigt `SEC-039` & `SEC-040`; Proxmox-Host nicht geprüft. |
| **`RT-30`** | CDN-Imports & HTTP-Header | Prüfung Versionen, bekannte CVEs, SRI-Attribute & CSP | Gepatchte, gepinnte Libs mit SRI & aktiver CSP | `pdf.js 3.11.174` (CVE-2024-4367), `xlsx 0.18.5`, `sortablejs@latest`, `chart.js` ohne Version/SRI; keine CSP. | **NICHT BESTANDEN** | Bestätigt `SEC-031`. |

---

## 10. Nicht prüfbare Bereiche

Aufgrund des strikten Read-Only-Prüfauftrags und fehlender direkter Zugänge konnten folgende Bereiche **nicht abschliessend geprüft** werden:

1. **Proxmox VE Host «Medion» (`192.168.68.61`) & weitere Container:** Benutzer, Rollen, API-Tokens, Proxmox-Web-UI (`:8006`), Host-Firewall, Kernel-/Storage-Konfiguration sowie Betriebssystem/SSH von CT 112 (`cloudflared`) und CT 116 (Immich).
2. **Cloudflare-Account-Dashboard:** Konkrete WAF-Regelsätze, Rate-Limiting-Regeln, Bot-Schutz-Einstellungen, Access-Policy-Details (wer sich an `dashboard_2FA` anmelden darf), R2-Bucket-Einstellungen und exakte Secret-Bindungen im Account.
3. **Internet-Router & Netzwerk-Perimeter:** NAT-/Portweiterleitungs-Tabellen, UPnP-Status, IPv6-Eingangsfilter auf dem Vereins-/Heimrouter.
4. **Proxmox Backup Server (PBS) & externe Backups:** Backup-Frequenz, Aufbewahrungsfristen, Verschlüsselung, Offsite-Redundanz, Schutz vor unberechtigter Löschung (Immutability) sowie ein tatsächlicher Test-Restore in isolierter Umgebung.
5. **Externe SaaS-/Google-Konten:** Live-Berechtigungen und Ausführungs-Logs im Google Workspace / Google Apps Script Dashboard (inkl. Prüfung aller evtl. noch aktiven Alt-GAS-Deployments), Meta-App-Einstellungen, GitHub-Org-Einstellungen / Branch-Protection-Rules und OneSignal-Dashboard.
6. **Live-Auth-Lifecycle-Mutationstests:** Aktive Passwortänderung, E-Mail-Wechsel und Session-Verhalten bei laufender Sitzung mittels dedizierter Testkonten (da Produktivdaten/Konten nicht verändert werden durften).

---

## 11. Restrisiken

* **Bewusst akzeptierbare Restrisiken (nach Behebung der P0/P1-Blocker):**
  * Sichtbarkeit von Helfer-Kontaktdaten (`helper_phone`, `helper_email`) unter eingeloggten Vereinsmitgliedern für den Schichtbetrieb (`SEC-010`).
  * Restriktivere `anon`-only-Policies auf öffentlichen Website-Tabellen & privater `email-templates`-Bucket (`SEC-009`).
  * `Access-Control-Allow-Origin: *` auf rein öffentlichen Read-Only-Endpunkten (`getHausKalender`, Immich-Public-Proxy; `SEC-024`), wobei schreibende/authentifizierte APIs eingeschränkt werden sollten.
  * Externe Vendor-rolling Scripts (OneSignal SDK v16, RaiseNow Widget), sofern über eine strikte `Content-Security-Policy` eingegrenzt.
  * 6-stellige `address_number` als Mitglieder-PIN (`SEC-021`) unter der Voraussetzung, dass PINs weder in URLs (`SEC-037`), noch in `console.log` (`SEC-042`), noch in `localStorage` nach Logout (`SEC-028`) verbleiben und das globale IP-Rate-Limit aktiv bleibt.
  * **Immich ohne Cloudflare Access (`SEC-039`):** `https://immich-muhen.danfamily.uk/` bleibt gemäss ausdrücklicher Betreiberentscheidung vom `2026-11-28` bewusst ohne vorgeschaltetes Cloudflare Access (private Nutzung über die native Immich-App). Das Restrisiko eines direkt exponierten Immich-Logins wird akzeptiert; die technische Kompatibilität in `sportschuetzen-website-worker` (`v4`/`v5`) bleibt optional erhalten, und der öffentliche Website-Proxy bleibt strikt auf UUID-/Share-Key-Validierung beschränkt.
* **Nicht akzeptierbare Risiken (vor produktiver Umschaltung zwingend zu beheben):** Alle `P0`- (`SEC-025`, `SEC-026`, `SEC-027`) und `P1`-Befunde (`SEC-028` bis `SEC-033`, inkl. Cloudflare Cache Purge auf `sps-b55.pages.dev` & Löschung Legacy-Worker `termine`) sowie der saubere Ersatz von `origin/main` (`SEC-008`/`SEC-019`).

---

## 12. Konkrete Handlungsempfehlungen (Priorisierte Umsetzungs-Roadmap)

1. **Welle 1 – Sofortmassnahmen (`P0`, höchste Dringlichkeit):**
   * **`SEC-025`:** `sportschuetzen-website-worker.js` beim Proxy `notfallVermietung` auf eine strikte Whitelist zulässiger Eingabefelder umbauen (`action` fest vorgeben); `GAS/notfall_vermietung_GAS/Code.js` clientseitige Config-/IBAN-/Preis-/CC-Overrides entfernen, Shared-Secret-Auth erzwingen, HTML escapen (oder Notfall-GAS nach stabilem Betrieb abschalten).
   * **`SEC-026`:** `jahresmeisterschaft-inbox.js` vollständig auf `escapeHtml()` + `data-*`-Event-Listener umstellen und `fileUrl` strikt auf `https://v1-vorstand-api.dan-hunziker73.workers.dev/` validieren, bevor ein `Authorization`-Header gesendet wird.
   * **`SEC-027`:** `?auth_session=`-URL-Ticket-Mechanismus entfernen (stattdessen Same-Origin-Supabase-Session nutzen) und `components.js` + `app/upload.js` konsequent escapen.
2. **Welle 2 – Zwingend vor dem produktiven Go-Live-Switch auf `sportschuetzen-muhen.ch` (`P1`):**
   * **`SEC-028`:** Einheitliche `localStorage`-Bereinigung beim Logout in allen drei Portalen (insb. `sportschuetzen_user`, `archiv_ai_token`, `portal_cache_v2_*`, `mr_*`, `sportschuetzen_*_cache`), stilles Auto-Re-Login nach Logout unterbinden und `await OneSignal.logout()` vor Reload ausführen.
   * **`SEC-029`:** In `WORKER/v1-vorstand.js` `module=archiv` strikt an `archiv.view`/`archiv.manage` binden, D1-Zugriff vor fachfremden Rollen schützen und `endpoint` exakt auf `https://homeassistant-api.dan-hunziker73.workers.dev/groq/chat/completions` festnageln.
   * **`SEC-030`:** Cloudflare Pages (`sps-b55.pages.dev`) auf `_site/`-Build umstellen oder abschalten.
   * **`SEC-031`:** `pdf.js` auf `>= 4.2.67` updaten, `xlsx 0.18.5` ersetzen/absichern, `sortablejs` & `chart.js` pinnen, SRI (`integrity`) für alle CDN-Libs ergänzen und `_headers` mit `Content-Security-Policy`, `HSTS` & `X-Frame-Options` einführen.
   * **`SEC-032`:** Alle 4 Legacy-Worker (`sportschuetzen-whisper`, `jahresmeisterschaft-muhen`, `termine`, sowie nach `main`-Switch `github-dropdown-refresh`) im Cloudflare-Dashboard löschen.
   * **`SEC-033`:** `app.js`, `app/*.html` und `kasse.js` konsequent escapen, alle `onclick`-`escapeHtml`-Stellen auf `data-*`-Listener/korrektes `escapeJs` umbauen und Eigenbau-Sanitizer durch `DOMPurify` ersetzen.
   * **`SEC-008`/`SEC-019`:** Beim Go-Live-Switch `origin/main` sauber aus dem bereinigten `migration-supabase`-Stand ersetzen.
3. **Welle 3 – Kurzfristige System- & Betriebshärtung (`P2`):**
   * **`SEC-023`:** GoBD-Sperrtrigger auf `invoices`/`invoice_positions` anlegen und `process-bank-mails` auf `rbac_allows` + striktes `===` korrigieren.
   * **`SEC-034`:** `FOR UPDATE`-Locks, `rental_requests`-Unique-Index, Poll-Fristprüfung, Trigger-Audit für `poll_responses_log` und restriktives `event_shift_assign_self_confirm`.
   * **`SEC-035`:** `get_member_pendenzen_count()` & `get_system_mail()` härten, `d.hunziker`-Rolle bereinigen, `search_path` / `security_invoker` ergänzen.
   * **`SEC-036`:** Worker-`model`-Regex, RBAC auf `news`/`resultate`/`whisper`/`check_ai_models`, `get_standblatt`-Ownership, Rate-/Grössenlimits, Worker-KI-Audit, `SERVICE_ROLE_KEY` im Healthcheck, `archiv_ai_token`-/`mr-worker-url`-Härtung.
   * **`SEC-037`:** MFA für Admins/Vorstand, GoTrue-Session-Timebox, Phone-Signup deaktivieren, `localhost` aus `URI_ALLOW_LIST` entfernen.
   * **`SEC-038`:** DKIM/DMARC-Check in `process-bank-mails`, Pfad-/UUID-Regex in `generate-pdf`/`immich-*`, `isMemberStandblattFlow`-Empfängerbeschränkung, OneSignal-Key-Rotation prüfen & Alt-GAS abschalten.
   * **`SEC-039`:** `ufw` auf CT 117, Pooler auf `127.0.0.1`/SSL, SSH Key-Only, `unattended-upgrades`, `fail2ban`, `:ro`-Functions-Mount, Cloudflare Access vor Immich.
   * **`SEC-040`:** Automatisierten DB-/Storage-Backup-Job + dokumentierten Test-Restore durchführen.
   * **`SEC-041`:** Festkasse Admin-PIN für TWINT/Z-Bericht & `kasse/sw.js` Origin-Filter.
4. **Welle 4 – Hygiene (`P3`):** `SEC-042`, `SEC-043` bereinigen.

---

## 13. Abschliessende Sicherheitseinschätzung

1. **Welche Bereiche sind gut abgesichert?**  
   Die Datenbank-Grundstruktur auf CT 117 (100 % RLS auf 84 Tabellen, 6 private Storage-Buckets, spaltengenaue `anon`-Grants ohne PII-/PIN-Leaks, `SECURITY INVOKER`-Trennung von Mitglieds- vs. Vorstands-Dokumenten im Archiv, Schutz gegen anonyme Fremdregistrierung im `auth.users`-Trigger, `custom_access_token_hook`-Sperre), die 11 byte-identischen Edge Functions im Kern-RBAC (`send-email` SSRF-Schutz, `pos-print` Drucker-Allowlist, `export-results-excel`), das globale DB-IP-Rate-Limit sowie die Absicherung von Supabase Studio (Cloudflare Zero Trust 2FA + Envoy Basic Auth) bilden eine sehr solide Basis.
2. **Wo bestehen noch relevante Risiken?**  
   Vor allem an den Übergängen und in den neu tiefengeprüften Schichten: unauthentifiziertes Action-Smuggling/Mail-Relay im Notfall-GAS-Proxy (`SEC-025`), XSS-Ketten im Frontend und vom Mitglied zum Admin (`SEC-026`, `SEC-027`, `SEC-033`), unsauberer Shared-Device-/iPad-Logout (`SEC-028`, `SEC-041`), fehlende Modul-RBAC/SSRF im KI-Worker (`SEC-029`, `SEC-036`), offene Repo-Root-Auslieferung auf `sps-b55.pages.dev` (`SEC-030`), veraltete/ungepinnte CDN-Skripte ohne SRI/CSP (`SEC-031`), aktive Alt-Worker (`SEC-032`), fehlende GoBD-Trigger (`SEC-023`), Geschäftslogik-Race-Conditions (`SEC-034`, `SEC-035`) sowie CT-117-Host-Härtung & Backups (`SEC-039`, `SEC-040`).
3. **Welche Risiken sind technisch nicht abschliessend überprüfbar?**  
   Proxmox-Host «Medion», CT 112/CT 116, Cloudflare-Account-Dashboard (WAF, Rate-Limits, Access-Listen, R2), Router/NAT/UPnP, Offsite-/PBS-Backups inkl. Restore-Fähigkeit sowie aktive Live-Auth-Lifecycle-Mutationstests mit dedizierten Testkonten.
4. **Welche Massnahmen sollten zuerst umgesetzt werden?**  
   Zuerst die **Welle 1 (`P0`: `SEC-025`, `SEC-026`, `SEC-027`)**, gefolgt von **Welle 2 (`P1`: `SEC-028`–`SEC-033` + `origin/main`-Switch)** vor der finalen Produktivschaltung auf `sportschuetzen-muhen.ch`.
5. **Welche Punkte können bewusst als Restrisiko akzeptiert werden?**  
   `SEC-009` (`anon`-Policies / privater `email-templates`-Bucket), `SEC-010` (Helfer-Kontaktdaten für eingeloggte Vereinsmitglieder), `SEC-022` (Restanteil `jm_seasons.raw_grid` / `poll_responses` unter Mitgliedern sofern fachlich benötigt) sowie `CORS: *` auf rein öffentlichen Lese-Endpunkten (`SEC-024`).
6. **Welche Prüfungen wären für eine spätere Sicherheitsfreigabe noch notwendig?**  
   (a) Verifikation und Nachtests (`RT-21` bis `RT-30`) aller behobenen `P0`-/ `P1`-Befunde (und `SEC-023`); (b) Prüfung des DNS-/TLS-Switches auf `sportschuetzen-muhen.ch` & `origin/main`; (c) Einsicht in Cloudflare-Dashboard-Regeln (WAF/Access/Tunnel), Proxmox-Host/PBS-Backup-Konfiguration und Router-Portweiterleitungen; (d) protokollierter Test-Restore in isolierter Testumgebung; (e) Live-Auth-Lifecycle-Test (Passwort-/E-Mail-Wechsel, Session-Invalidierung) mit zwei dedizierten Testkonten.

> **Gültigkeitsvermerk:** Da wesentliche Infrastruktur-Teilbereiche (Proxmox-Host, Router, Cloudflare-Dashboard, Backups) nicht direkt prüfbar waren und noch offene `P0`/`P1`-Befunde bestehen, wird **keine pauschale Sicherheitsnote** vergeben. Diese Einschätzung gilt ausschliesslich für den untersuchten Repository-Stand `8252dab` (`migration-supabase`) / `a66ee88` (`origin/main`) sowie den Serverzustand auf CT 117 am **`2026-11-24`**. Vor jeglicher Änderung am Produktivsystem wird auf die ausdrückliche Freigabe des Vorstands gewartet.

---

## 14. Umsetzungsprotokoll Welle 1 (`P0`) & Welle 2 (`P1`) (`2026-11-24`)

Nach Vorlage des Berichts wurden die Code- und Build-Korrekturen für **Welle 1 (`SEC-025`–`SEC-027`)** und **Welle 2 (`SEC-028`–`SEC-031`, `SEC-033`)** im Branch `migration-supabase` umgesetzt, syntaktisch geprüft (`24/24` `.js`-Dateien `node --check` bestanden) und grossenteils live verifiziert:

| Befund | Aktueller Status (`2026-11-24`) | Umgesetzte Massnahmen im Repo / lokal | Live-Verifikation & verbleibende Restschritte |
| :--- | :--- | :--- | :--- |
| **`SEC-025`** (P0) | **Behoben & Live verifiziert** | `WORKER/sportschuetzen-website-worker.js` (`v3`) & `WORKER/worker_github-dropdown-refresh.js` serialisieren `notfallVermietung` über strenge Feld-Allowlist + `env.NOTFALL_GAS_SECRET`; beide aktiven Worker (`v3` & `v13`) lesen die Notfall-GAS-URL dynamisch aus `env.GOOGLE_NOTFALL_VERMIETUNG_URL \|\| env.GOOGLE_NOTFALL_VERMIETUNG` (keine Hardcoded-URL); `GAS/notfall_vermietung_GAS/Code.js` deaktiviert `updateSettings` per HTTP, verlangt `NOTFALL_API_SECRET` für `getUnsynced`/`markSynced`, entfernt alle clientseitigen IBAN-/Preis-/CC-Overrides und escapet HTML in Mails. | Live-verifiziert (`2026-11-24`, `13:42–15:19 CET`): `website-worker` (`v3`) blockt `updateSettings` (`HTTP 400`); Notfall-Sync im Vorstandsportal fehlerfrei; alte GAS-Bereitstellungs-URL archiviert (`HTTP 404`). *(Optionaler Selbstcheck `?action=getUnsynced` ohne Secret auf der neuen GAS-URL durch Betreiber)* |
| **`SEC-026`** (P0) | **Im Repo behoben (`migration-supabase`)** | `vorstand/js/jahresmeisterschaft/jahresmeisterschaft-inbox.js` (`?v=20261124_1`): alle Felder aus `contest_ocr_logs` konsequent mit `escapeHtml()`, alle `onclick`-Handler durch `data-jm-action` + Delegation ersetzt, `isTrustedStandblattUrl()` Allowlist (`v1-vorstand-api` / `supabase-muhen`) vor jedem `fetch` mit Bearer-JWT. | Go-Live-Switch auf `origin/main` (und ggf. CT 117 DB-Ergänzung in Welle 3). |
| **`SEC-027`** (P0) | **Im Repo behoben (`migration-supabase`)** | `?auth_session=`-Parsing & -Generierung aus `auth-session.js` und `app.js` (`?v=29`) entfernt; `components.js` (`escapeHeaderHtml`) und `app/upload.js` (`escapeUploadHtml`) vollständig gehärtet. | Go-Live-Switch auf `origin/main` / Pages-Build (`sps` bereits aktiv). |
| **`SEC-028`** (P1) | **Im Repo behoben (`migration-supabase`)** | Zentrales `clearAllClubLocalSessionStorage()` + `await logoutOneSignalWithTimeout()` in `vorstand/js/auth.js` (`?v=20261124_1`), `app.js` (`?v=29`) und `auth-session.js`. Verhindert stilles Auto-Re-Login via PIN nach Logout. | Live-Nachtest `TF-PWA-01`–`03` auf iPad / Pages-Deployment (`sps`) abschliessen. |
| **`SEC-029`** (P1) | **Behoben & Live deployed** | `WORKER/v1-vorstand.js` (`v13`): `handleArchivRoutes` prüft strikt `archiv.view`/`archiv.manage` (bzw. `dokumente.*`), und `action=ask` nagelt `groqProxyUrl` exakt auf `.../groq/chat/completions` fest. | Live deployed (`2026-11-24-v13-sp-2026-003-hardened`); `getUnsyncedRentals` ohne Token liefert `HTTP 401`. |
| **`SEC-030`** (P1) | **Behoben & Live deployed (Cloudflare Pages `sps`)** | `_headers` und `scripts/build-site.sh` erstellt; `.github/workflows/pages.yml` nutzt `scripts/build-site.sh` (schliesst `docs/`, `supabase/`, `AGENTS.md`, `server.js`, `frontend/docs/`, `test-twint.html` & Root-PDFs aus). | Cloudflare Pages (`sps`) baut aktiv mit `bash scripts/build-site.sh` → `_site` (`229/229` Assets deployed). |
| **`SEC-031`** (P1) | **Behoben & Live deployed (Cloudflare Pages `sps`)** | `pdf.js 3.11.174` auf `pdfjs-dist@4.10.38` (`isEvalSupported: false`, behebt CVE-2024-4367), `xlsx 0.18.5` auf `0.20.3`, `bootstrap@5.3.3`, `sortablejs@1.15.6`, `chart.js@4.4.7`, `@supabase/supabase-js@2.49.4`, `dompurify@3.2.4` gepinnt und in allen 10 HTML-Dateien sowie `upload.js` mit SHA-384 SRI hinterlegt; `_headers` mit CSP/HSTS/XFO/`no-store` erstellt. | Cloudflare Pages Build-Log bestätigt `Parsed 3 valid header rules.` aus `_headers`; gepinnte CDN-Libs mit SHA-384 SRI live im `_site`-Build. |
| **`SEC-032`** (P1) | **Teilweise behoben (3/4 Alt-Worker offline)** | Keine Alt-Worker-Aufrufe mehr im aktiven Frontend-Code. | `sportschuetzen-whisper`, `jahresmeisterschaft-muhen` und `github-dropdown-refresh` sind nicht mehr erreichbar; **nur `termine.dan-hunziker73.workers.dev` antwortet noch (`HTTP 200`)** → Löschung im Cloudflare-Dashboard noch offen (`RT-23`). |
| **`SEC-033`** (P1) | **Im Repo behoben (`migration-supabase`)** | `app.js`, `app/*.html`, `kasse/kasse.js`, `news.js`, `vorstand/js/galerie.js`, `logins-ui.js`, `archiv.js`, `anlaesse.js`, `jahresmeisterschaft-catalog.js`, `jahresmeisterschaft-gruppengewinne.js`, `member-shifts.js`, `website/frontend/js/main.js` & `galerie.js` gegen XSS gehärtet (`escapeHtml`, `escapeJs`, `sanitizeSafeUrl`, `DOMParser`, `DOMPurify`). | Verifikation via Browser-Smoke-Tests im deployed Frontend. |

### 14.1 Live-Verifikationsprotokoll (`2026-11-24`, `13:42–15:19 CET`)

Im Anschluss an die Code- und Konfigurations-Synchronisation wurden folgende nicht-destruktive Live-Prüfungen für **Welle 1 (`P0`)** und **Welle 2 (`P1`)** durchgeführt:

1. **Cloudflare Worker `sportschuetzen-website-worker` (`2026-11-24-v3-sp-2026-003-hardened`):**
   - `GET /?action=getHausKalender` → `HTTP 200` (Kalenderdaten werden sauber ausgeliefert).
   - `POST /?action=notfallVermietung` mit manipuliertem `{"action":"updateSettings","iban":"CH00FAKE"}` → `HTTP 400` (strikte Feld-/Action-Allowlist greift vor Weitergabe).
2. **Cloudflare Worker `v1-vorstand-api` (`2026-11-24-v13-sp-2026-003-hardened`):**
   - `GET /?action=getUnsyncedRentals` ohne Bearer-JWT → `HTTP 401` (Auth-/RBAC-Schutz aktiv).
   - End-to-End-Funktionstest **Vermietung Notfall-Sync** im Vorstandsportal durch Betreiber → **fehlerfrei durchgelaufen** (Cloudflare-Secrets `GOOGLE_NOTFALL_VERMIETUNG_URL` / `NOTFALL_GAS_SECRET` und neues GAS-Deployment sind durchgängig verdrahtet).
3. **Google Apps Script Notfall-Vermietung (`SEC-025`):**
   - Die bisherige ungeschützte Web-App-URL wurde archiviert/deaktiviert und liefert bei `GET ?action=ping` sowie `GET ?action=getUnsynced` (ohne bzw. mit falschem Secret) durchgängig **`HTTP 404`**.
4. **Cloudflare Pages Projekt `sps` (`SEC-030` / `SEC-031`):**
   - Build-Command `bash scripts/build-site.sh` und Output-Directory `_site` sind aktiv; Build-Log bestätigt `229/229` hochgeladene Assets sowie **`Parsed 3 valid header rules.`** aus `_headers` (ohne `docs/`, `supabase/`, `AGENTS.md`, `server.js`, `kasse/test-twint.html`).
5. **Legacy-Worker (`SEC-032`):**
   - `sportschuetzen-whisper`, `jahresmeisterschaft-muhen` und `github-dropdown-refresh` sind nicht mehr erreichbar (DNS/Worker offline).
   - **Offener Restposten:** `termine.dan-hunziker73.workers.dev` antwortet aktuell noch mit `HTTP 200` und muss im Cloudflare-Dashboard noch gelöscht werden.

**Verbleibender Umfang für die nächste Phase:**
- **Restposten Welle 2:** Legacy-Worker `termine` im Cloudflare-Dashboard entfernen (`SEC-032`) sowie nach Abschluss aller Anpassungen `origin/main`-Switch (`SEC-008` / `SEC-019`).
- **Welle 3 (`P2`):** `SEC-023` (GoBD-Sperrtrigger + `process-bank-mails`) sowie `SEC-034` bis `SEC-041` (inkl. CT-117-Härtung & Backup-Job).
- **Welle 4 (`P3`):** `SEC-042` und `SEC-043` (Hygiene).

---

### 14.2 Umsetzungs- & Verifikationsprotokoll Paket 3A (`P2`, `2026-11-24`)

Im Rahmen von **Paket 3A** wurden die Datenbank-, GoBD-, Geschäftslogik- und Edge-Function-Massnahmen (`SEC-023`, `SEC-034`, `SEC-035`, `SEC-038`) über [`supabase/migrations/145_harden_sp_2026_003_paket_3a.sql`](../supabase/migrations/145_harden_sp_2026_003_paket_3a.sql), 5 Edge Functions und 4 Frontend-Dateien umgesetzt, auf CT 117 ausgerollt und live verifiziert *(Pakete 3B und 3C bleiben weiterhin gesperrt)*:

| Befund | Aktueller Status (`2026-11-24`) | Umgesetzte Massnahmen (Migration 145 / Edge / UI) | Live-Verifikation auf CT 117 (`RT-12`, `RT-21`, `RT-24`, `RT-25`) |
| :--- | :--- | :--- | :--- |
| **`SEC-023`** (P2) | **Behoben & Live verifiziert** | Serverseitige GoBD-Trigger `trg_invoices_gobd_guard`, `trg_invoice_positions_gobd_guard` & `trg_invoice_payments_integrity` (ohne pauschalen `service_role`-Bypass und ohne GUC-Alleinvertrauen: Zahlungs-Sync prüft `pg_trigger_depth() >= 2` plus direkte `SUM(applied_amount)`-Abstimmung gegen `invoice_payments`); striktes Löschverbot ab `mail_status = 'versendet'` (DB + `rechnungen-actions.js`); `process-bank-mails` auf `rbac_allows(["vermietung.manage"])` und strikten `===`-Bearer-Check umgestellt. | **`RT-21` PASS (`ROLLBACK`):** Entwurf editier-/löschbar; versendete Rechnungen sperren `total_amount`, Positionen, `DELETE` und direktes `open_amount=0` (auch mit gesetzter GUC `42501`), während Mahnung, PDF-Sync, Zahlung & Storno funktionieren. **`RT-12` PASS:** `process-bank-mails` ohne Auth/mit `anon` → `HTTP 403`. |
| **`SEC-034`** (P2) | **Behoben & Live verifiziert** | `register_member_for_shift()` mit `FOR UPDATE` + `trg_event_shift_assign_guard` gegen `shift_id`-Wechsel; partieller Unique-Index `idx_rental_requests_unique_active_date` + `pg_advisory_xact_lock` + Rate-Limit in `submit_public_rental_request()`; `record_invoice_payment()` mit `FOR UPDATE`, `ALREADY_PAID`-Schutz, konfigurierbarer Toleranz (`CHF 50.00`) & separater Guthaben-Buchung auf Passivkonto `2040` (`buchhaltung-bank.js` Warnung); `poll_responses_member_write` via `is_own_member_lizenz()` + `aktiv = true` & `datum >= today`; `poll_responses_log_member_insert` entfernt und durch Trigger `trg_poll_responses_audit_log` ersetzt (`umfragen-controlling.js` bereinigt). | **`RT-21` & `RT-25` PASS (`ROLLBACK`):** Doppelzahlungen (inkl. Altdaten `DP-26-0392`) und Überzahlungen `> 50 CHF` blockiert; `+15 CHF` korrekt gesplittet auf Ertrag + Konto `2040`; `poll_responses_log`-Spoofing, abgelaufene Umfragen, `shift_id`-Hijack & doppelte Vermietung abgewiesen; aktive Mitglieds-Antwort erzeugt exakt `1` Audit-Log. |
| **`SEC-035`** (P2) | **Behoben & Live verifiziert** | `get_member_pendenzen_count()` mit `is_deactivated_admin()` und modulgenauen `rbac_allows()`-Gates pro Zähler; `{vorstand}`-Eintrag des deaktivierten Accounts `dan.hunziker@hotmail.ch` aus `user_roles` entfernt; `get_system_mail*()` auf `service_role`/`postgres` eingeschränkt; `SET search_path TO 'public', 'pg_temp'` für `sync_invoice_payments_status()` & `log_mail_sent()`. *(Bewusste Architekturentscheidung: `v_board_members_public` bleibt ohne `security_invoker`, damit `meeting-recorder.js` für alle Vorstände ohne `members.view` weiter funktioniert.)* | **`RT-24` PASS (`ROLLBACK`):** `d.hunziker` hat `0` Board-Rollen & `board_total = 0`; `jungschuetzenleiter` hat `board_rentals = 0`; `member` hat `board_total = 0` & `get_system_mail()` → `42501`; `aktuar` liest weiterhin `v_board_members_public`. |
| **`SEC-038`** (P2) | **Stufe 1 / Pfad- & Mail-Härtung live** | `generate-pdf` validiert `year` (`/^(19\|20)\d{2}$/`) & `recordId`; `immich-sync` & `immich-upload` validieren Album-/Asset-UUIDs; `send-email` (`isMemberStandblattFlow`) prüft Empfänger strikt gegen die eigene `primary_email` des Callers (inkl. `pin_<pn>`-Konten) + Rate-Limit (`10/60m`); OneSignal-REST-Key per SHA-256-Präfixvergleich als bereits rotiert bestätigt (`GAS/` `c2491aff353d` vs. CT 117 `e9cb5c1fee94`); `process-bank-mails` speichert Infomaniak-`Authentication-Results` (`parseAllHeaders`, alle 3 Zeilen von `mx.infomaniak.com`: `dmarc`, `dkim`, `spf`) vorerst rein beobachtend in `bank_mail_ingest_logs.auth_verification` (Stufe 1 ohne Sperre). | **`RT-12` PASS (`5/5` SHA256 identisch, `supabase-edge-functions` healthy):** `generate-pdf` mit `year: "../evil"` → `HTTP 400`; `immich-sync` & `immich-upload` ohne gültiges Token → `HTTP 401`; `send-email` unautorisiert → `HTTP 403`. |

---

### 14.3 Umsetzungs- & Verifikationsprotokoll Paket 3B (`P2`, `2026-11-24`)

Im Rahmen von **Paket 3B** wurden die Worker-/KI-Härtung (`SEC-036`), die GoTrue-/MFA-/Session-Härtung (`SEC-037`) sowie die Festkassen-Absicherung (`SEC-041`) über [`supabase/migrations/146_harden_sp_2026_003_paket_3b.sql`](../supabase/migrations/146_harden_sp_2026_003_paket_3b.sql), die CT-117-Auth-Konfiguration, das Vorstandsportal, die Festkasse und den lokal aktualisierten Worker `WORKER/v1-vorstand.js` (`v14`) umgesetzt *(Paket 3C bleibt weiterhin gesperrt)*:

| Befund | Aktueller Status (`2026-11-24`) | Umgesetzte Massnahmen | Verifikation & noch ausstehender Deploy-Schritt |
| :--- | :--- | :--- | :--- |
| **`SEC-036`** (P2) | **DB + Clients live; Worker `v14` lokal bereit für Cloudflare-Deploy** | **Migration 146:** Zwei vollständig getrennte Healthcheck-RPCs (`record_ai_model_health_admin` für `admin`/`logins.manage` und `record_ai_model_health_cron` mit Vault-Secret `ai_health_cron_secret` + Rate-Limit, **kein `SERVICE_ROLE_KEY` im Worker**), interne Schreibfunktion `_write_ai_model_health_internal` sowie PostgreSQL-gestütztes `check_worker_rate_limit(p_endpoint)` pro `auth.uid()` & Endpunkt. **`WORKER/v1-vorstand.js` (`v14`):** Modul-RBAC-Matrix (inkl. `umfragen.manage`, `meeting.manage`, `resultate.manage`/`jahresmeisterschaft.manage`), R2-Standblatt-Ownership (`uploaded_by` ausschliesslich serverseitig aus `authUser.id` + Lazy-RBAC), explizite 8er-Gemini-Allowlist (ohne `..`, Pfadzeichen oder TTS-/Pro-Modelle; greift auch auf alle Fallback-Modelle), fail-closed DB-Rate-Limiting und Payload-Grössenlimits. **Clients:** `ai-health.js` (XSS-Escaping + Read-Only-Sperre), `archiv.js` (`archiv_ai_token` & Klartext-HTTP-Ollama entfernt, `canManageArchiv()`-Gate), `meeting-recorder.js` (`mr_worker_url` fest gesperrt). | **`RT-3B-01..03` PASS (`ROLLBACK` auf CT 117):** Admin vs. Cron vollständig getrennt, `gemini-3..flash` & TTS abgewiesen, Per-User/Endpunkt-Rate-Limit wirksam. Alle JS-Dateien per `node --check` validiert. **Offen (manuell durch Betreiber):** `v14` ins Cloudflare-Dashboard einspielen & Secret `AI_HEALTH_CRON_SECRET` setzen, danach `RT-20a..b` live verifizieren. |
| **`SEC-037`** (P2) | **Live auf CT 117 & im Code** | **CT 117 GoTrue (`v2.196.0`):** `GOTRUE_EXTERNAL_PHONE_ENABLED=false`, `GOTRUE_SMS_AUTOCONFIRM=false`, `localhost:8085/*` & `localhost:3000/*` aus `GOTRUE_URI_ALLOW_LIST` entfernt, `GOTRUE_SESSIONS_TIMEBOX=336h`, `GOTRUE_SESSIONS_INACTIVITY_TIMEOUT=168h`, TOTP-2FA aktiviert (`GOTRUE_MFA_TOTP_ENROLL_ENABLED=true`, `GOTRUE_MFA_TOTP_VERIFY_ENABLED=true`, `GOTRUE_MFA_MAX_ENROLLED_FACTORS=5`). **Vorstandsportal (`auth.js`, `index.html`):** AAL2-Gatekeeper + `#mfa-verify-modal`, Opt-in-2FA-Verwaltung in `#my-profile-modal`, `90 Min.` Idle-Auto-Logout mit `2 Min.` Warn-Banner, gezieltes 3-Schritt-MFA-Recovery-Runbook in `docs/LOGINS_UND_BENUTZERVERWALTUNG.md`. | **`RT-28a` PASS auf CT 117:** `supabase-auth` `healthy`, `/auth/v1/settings` meldet `"phone":false`, `"phone_autoconfirm":false`; `Config.Env` bestätigt alle 7 Variablen ohne `localhost`. **`RT-28b/c`:** UI-Code syntaxgeprüft (`node --check`), E2E-TOTP-Test mit Authenticator-App steht nach Pages-Deploy durch Betreiber an. |
| **`SEC-041`** (P2) | **Im Code umgesetzt** | **`kasse/sw.js`:** Same-Origin-Filter (`reqUrl.origin === self.location.origin`), Cache-Bump auf `festkasse-v21`. **`kasse/db.js`:** Demo-Helfernamen/-Telefonnummern entfernt (`defaultShifts = []`, `cashierName = 'Kasse 1'`). **`kasse/epos-print.js`:** `exp`-Prüfung vor Verwendung eines gespeicherten JWT. **`kasse/kasse.js`, `abschluss.js`, `index.html`:** Lokale Kassen-Admin-PIN (`PBKDF2-SHA256`, `310'000` Iterationen, 16-Byte-Salt, 5-Versuche-/5-Min.-Lockout) für Einstellungen, Kassenbewegungen & Z-Abschluss (Kassieren bleibt ohne PIN), strikte TWINT-PayLink-Regex (`https://pay.raisenow.io/...`) und Board-JWT-Abmelde-Banner. **Explizite Schutzgrenze:** Da PIN-Prüfung und Lockout lokal im Browser/IndexedDB laufen, schützen sie vor versehentlicher oder spontaner Manipulation an der aktiven Kassen-Oberfläche, **nicht** vor physischem Gerätezugriff mit Browser-DevTools oder Website-Daten-Reset, und ersetzen weder iPadOS-Gerätesperre noch geführten Zugriff. | **`RT-27` Code- & Hygieneprüfung PASS:** Keine Demo-PII (`Beat Müller`, `079 ...`) mehr in `kasse/`; alle 5 `kasse/*.js`-Dateien `node --check` exit 0. |

---

### 14.4 Umsetzungs- & Verifikationsprotokoll Paket 3C (`P2`, `2026-11-28`)

Vor der Umsetzung von Paket 3C wurden die offenen Restpunkte aus Welle 2 / Paket 3B am `2026-11-28` erneut gegen die Live-Umgebung geprüft: `v1-vorstand-api` läuft produktiv auf `2026-11-24-v14-sp-2026-003-paket-3b` (unauthentifizierte Anfragen auf `archiv` und `getUnsyncedRentals` → `HTTP 401`; allerdings noch `0` Cron-Einträge für `ai_health_cron`), während der Legacy-Worker `termine.dan-hunziker73.workers.dev` weiterhin mit `HTTP 200` antwortet (`SEC-032`).

Anschliessend wurden im Rahmen von **Paket 3C** die CT-117-Systemhärtung (`SEC-039`) sowie die automatisierte Backup-Einrichtung & Dokumentation (`SEC-040`) umgesetzt und live verifiziert:

| Befund | Aktueller Status (`2026-11-28`) | Umgesetzte Massnahmen | Live-Verifikation & verbleibender Betreiber-Schritt |
| :--- | :--- | :--- | :--- |
| **`SEC-039`** (P2) | **CT 117 live gehärtet; Immich bewusst ohne Access (akzeptiertes Restrisiko)** | **CT 117 Docker-Compose:** `supavisor` (`5432`, `6543`) strikt auf `127.0.0.1` gebunden; `supabase-edge-functions` Mount `/home/deno/functions` auf `:ro,z` umgestellt. **SSH & OS:** `/etc/ssh/sshd_config.d/99-hardening.conf` (`PasswordAuthentication no`, `KbdInteractiveAuthentication no`, `X11Forwarding no`, `AllowTcpForwarding no`), `unattended-upgrades` (ohne Auto-Reboot) & `fail2ban` (`sshd`-Jail aktiv). **Firewall (`ufw` + `DOCKER-USER`):** Default `deny incoming`, `:22` nur aus `192.168.68.0/24`, `:8000` (inkl. `DOCKER-USER` in `/etc/ufw/after.rules`) strikt auf CT 112 (`192.168.68.112`). **Immich:** `WORKER/sportschuetzen-website-worker.js` (`v4`) live deployed; gemäss Betreiberentscheidung bleibt `immich-muhen.danfamily.uk` bewusst **ohne Cloudflare Access** (private App-Nutzung) und ist als **akzeptiertes Restrisiko** dokumentiert. | **Live verifiziert:** `ss -tulpn` bestätigt `127.0.0.1:5432/6543`; `docker inspect` bestätigt `/home/deno/functions:false`; direkter LAN-Check von `.56` blockiert Ports `5432`, `6543` & `8000`; `https://supabase-muhen.danfamily.uk/auth/v1/settings` → `HTTP 200` und `/functions/v1/generate-pdf` erreichbar (`HTTP 401` ohne Auth). Keine weitere Access-Massnahme für Immich erforderlich. |
| **`SEC-040`** (P2) | **Backup-Automation live auf CT 117; isolierter Test-Restore offen** | **Backup-Skript `/opt/supabase/backup-supabase.sh` (`0700`):** Täglicher Cronjob um `02:30` Uhr nach `/opt/backups/supabase/` (`0700`): `pg_dump -Fc` inkl. automatischer `pg_restore --list`-Integritätsprüfung (`>= 50` Einträge), `pg_dumpall --globals-only`, Konfig-/Functions-Archiv (14 Tage Retention) sowie inkrementeller `rsync --link-dest`-Hardlink-Snapshot von `volumes/storage` (7 Tage Retention). **Runbook:** [`docs/BACKUP_UND_RESTORE_CT117.md`](BACKUP_UND_RESTORE_CT117.md) erstellt. | **Live-Testlauf bestanden (Exit 0):** Konsistenter Dump + Globals + Konfig-Archiv + Storage-Snapshot erfolgreich auf CT 117 erstellt und via `pg_restore --list` verifiziert; Crontab bestätigt. **Offen (Betreiber):** Einmaliger isolierter Test-Restore auf einem temporären Test-LXC sowie Prüfung der Proxmox-PBS-/Offsite-Kopien. |

---

### 14.5 Umsetzungs- & Verifikationsprotokoll Welle 4 (`P3`: `SEC-042` & `SEC-043`, `2026-11-28`) & Ehrlicher Projektstand-Abgleich

Vor der Umsetzung von Welle 4 wurden auf CT 117 vollständige Rollback-Sicherungen angelegt (`/opt/backups/supabase/pre_welle4_storage_20261128_103954.sql` und `/opt/backups/supabase/functions_pre_welle4_20261128_103954.tar.gz` inkl. `.sha256`). Anschliessend wurden **Welle 4 (`SEC-042` & `SEC-043`)** umgesetzt und technisch verifiziert:

| Befund | Aktueller Status (`2026-11-28`) | Umgesetzte Massnahmen (Migration `148` / Edge / Worker / Frontend) | Verifikation & noch offene Punkte |
| :--- | :--- | :--- | :--- |
| **`SEC-042`** (P3) | **Im Code & auf CT 117 umgesetzt *(Backup-Tabelle bewusst erhalten)*** | **Logging-Hygiene:** `paddedPid`/PID & E-Mail-Ausgaben aus `console.log`/`console.warn` in `index.html`, `app.js`, `vorstand/js/{auth,mail-engine,gv-dossier}.js` und `manager-mail.js` entfernt. **Storage-RBAC (`Migration 148` + `send-email`):** Alt-Policies (`auth.has_role`) auf `vereins-dokumente` durch `vereins_dokumente_rbac_select`/`_write` (`rbac_allows`) ersetzt; `send-email` beschränkt `vereins-dokumente` auf `archiv.*`/`dokumente.*`; Voll-Inventar aller `14` `storage.objects`-Policies bestätigt `0` bucket-übergreifende Bypässe. `club-documents` erhält `allowed_mime_types` (`22` Typen, ohne `text/html`/`image/svg+xml`/`application/javascript`) ausdrücklich **nur als zusätzliche Defense-in-Depth-Schicht** (ersetzt keine Inhalts-/Magic-Byte-Prüfung). **Fenster/PDF:** `document.write('<iframe ...>')` in `pdf-engine.js` durch Blob-PDF + `noopener,noreferrer` ersetzt; alle PDF-`window.open` gehärtet; `5` `about:blank`-Druckfenster setzen `printWin.opener = null`. **`members_backup_pre_access_20261107`:** Gemäss ausdrücklicher Vorgabe **nicht gelöscht** (`84` Zeilen, `RLS=on`, `0` Policies, in CT-117-Dump enthalten mit `14`-Tage-Retention). | **`Migration 148` & `ROLLBACK`-Test PASS auf CT 117:** `BACKUP_INTACT = t` (`84` Zeilen); `CLUB_DOCS_MIMES = 22` (`has_html=f`, `has_svg=f`, `has_pdf=t`); `RBAC_MEMBER_VEREINS_READ/WRITE = f`, `ADMIN = t`. **Offen:** Separate Entscheidung & explizite Freigabe zur Langzeitaufbewahrung oder Löschung von `members_backup_pre_access_20261107`; Browser-Sichtprüfung auf `sps-b55.pages.dev`. |
| **`SEC-043`** (P3) | **Im Code, auf CT 117 & im Worker `v5` live verifiziert** *(Browser-Check offen)* | **`postMessage`-Origin-Matrix:** Sender (`index.html`, `app.js`) prüfen geladenes `src`-Attribut, `targetOrigin === window.location.origin` und `isTrustedAppOrigin()`; alle `3` Empfänger (`app_jm.html`, `app_gruppe.html`, `app_mannschaft.html`) prüfen `e.origin`, `isTrustedAppOrigin()`, `e.source === window.parent` und Payload-Typ. **Push-URLs & Audit (`send-push-notification`, `push-ui.js`):** `sent_by_user` serverseitig aus `user.email` (bei User-JWT); `target_url` strikt auf `https://` + eigene Domains/Pfade (`sportschuetzen-muhen.ch`, `www`, `sps-b55.pages.dev`, `sportschuetzen-muhen.github.io/sportschuetzen/`) beschränkt, externe Domains ohne dokumentierten Fall blockiert; History-Tabelle in `push-ui.js` escaped + `/app/app_jm.html` korrigiert. **Mail-Escaping (`rental-mail.ts`, `process-bank-mails`, Frontend-Spiegel):** **Keine** Raw-HTML-Ausnahme für `bank_hinweis` – `process-bank-mails` liefert reinen Klartext mit `\n`; `rental-mail.ts` & Frontend-Spiegel bestimmen `isHtmlTemplate` vor Platzhalter-Ersetzung, lassen `subject` unescaped (nur CRLF-Filter) und escapen im HTML-Kontext exakt einmal (`\n` → `<br>` bei `bemerkung`/`bank_hinweis`). **Excel/CSV:** `neutralizeSpreadsheetFormula` in `export-results-excel`, `UIExportKit` (`tableToExcel`, `dataToExcel`, `dataToCsv`) und `buchhaltung-modals.js` verhindert `=`, `+`, `-`, `@`, `\t`, `\r`-Formeln bei Erhalt von `-`, `-1250.50`, `+41...`-Telefonnummern & `SUMIFS`. **Immich-Proxy `v5` & `sync-calendar` & `_site`:** UUID-/Share-Key-/Size-Validierung in `sportschuetzen-website-worker.js` (`v5`), `immichHost`-Check in `galerie.js`, serverseitige Initialen für anonyme `sync-calendar`-Blocks, Ausschluss von `10` unreferenzierten Legacy-JS-Stubs & doppelten `assets/` in `scripts/build-site.sh`. | **`edge-runtime bundle` (Deno 2.1.4) PASS (`5/5`)** auf CT 117; **`11/11` SHA256** synchron; **`22/22` JS** `node --check` PASS; **Real-Bibliothekstests PASS:** `rental-mail.ts`, `xlsx@0.20.3` (`.xlsx` & `.csv`), `ExcelJS@4.4.0` (`+ SUMIFS`); **`scripts/build-site.sh`** (`219` Dateien, `0` Leaks); **Live-Check Worker `v5` PASS:** `version` (`200`), `id=..`/`key=..`/`size=..` (`400`), `getHausKalender` (`200`); Live-Smoke-Tests CT 117 (`401`/`403`/`400`). **Offen:** Browser-Live-Abnahme `postMessage`/PDF/Druckfenster. |

**Ehrlicher Gesamtabgleich weiterer offener Punkte (Stand `2026-11-28`):**
* **`SEC-032` (`P1`) nun vollständig geschlossen (`4/4` Legacy-Worker offline):** `termine.dan-hunziker73.workers.dev` liefert am `2026-11-28` NXDOMAIN (DNS nicht mehr auflösbar; `RT-23` **BESTANDEN**).
* **`SEC-030` (`sps-b55.pages.dev` Cache-Restlaufzeit):** Origin liefert `_site` + Security-Header (`?cb=20261128`), aber `CF-Cache-Status: HIT` (`Age=349'676 s` / `s-maxage=604'800 s`) liefert noch bis zum automatischen Ablauf am **`01.12.2026`** die 3 am `24.11.` gecachten Alt-URLs (`/AGENTS.md`, `/docs/SICHERHEITSPRUEFUNG_UND_FREIGABE.md`, `/server.js`) aus → Nachtest am `01.12.2026` (oder Access-Policy auf `sps-b55.pages.dev`).
* **Paket 3B Restverifikationen:** `SEC-036` (`ai_health_cron` weiterhin `0` Hits seit `2026-11-24`), `SEC-037` (`auth.mfa_factors = 0`, E2E-TOTP-Test offen) und `SEC-041` (Live-iPad-/Browser-Abnahme Festkasse offen).
* **Go-Live-Switch:** `origin/main` (`SEC-008`/`SEC-019`), `sportschuetzen-muhen.ch` DNS/TLS (`SEC-024`) sowie isolierter Test-Restore (`SEC-040`).
