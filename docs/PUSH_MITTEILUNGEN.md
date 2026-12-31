# Push-Mitteilungen (OneSignal & Supabase)

> **Stand:** 27.12.2026 · **Aktive OneSignal-App:** `Sportschuetzen_Muhen` (`fe30b2b7-1dcb-43e9-8e39-b1870d1a6815`) · **Produktions-Origin:** `https://app.sportschuetzen-muhen.ch`

Dieses Dokument beschreibt die Architektur, Sollkonfiguration und den Betrieb des Push-Moduls im Vereinsportal **Sportschützen Muhen**.

---

## 1. Architektur-Überblick

| Komponente | Ort / Tabelle | Aufgabe |
| --- | --- | --- |
| **Schützen-App (PWA)** | `index.html`, `app.js` | Lädt OneSignal Web SDK v16, synchronisiert `External ID` + 6 Tags (`syncOneSignal`) und fragt per Benutzer-Klick die Push-Berechtigung an (`requestPushNotificationPermission`). |
| **Vorstandsportal** | `vorstand/index.html`, `vorstand/js/galerie.js`, `vorstand/js/push/push-core.js`, `vorstand/js/push/push-ui.js` | Cockpit zum Verfassen, Abonnenten-Tracking, Versand-Historie & API-Konfiguration; synchronisiert Vorstandsmitglieder via `syncPortalOneSignal()`. |
| **Service Worker** | `/OneSignalSDKWorker.js`, `/OneSignalSDKUpdaterWorker.js` | Liegen im Root (`/`) von `https://app.sportschuetzen-muhen.ch` (via `scripts/build-site.sh`) und werden in `_headers` mit `Cache-Control: no-cache` ausgeliefert. |
| **Edge Function** | `supabase/functions/send-push-notification/index.ts` (CT 117) | Authentifiziert JWT + RBAC (`push.manage` / `admin` / `service_role`), prüft die Ziel-URL gegen eine strenge Allowlist, ruft `https://api.onesignal.com/notifications` mit `Authorization: Key <REST_API_KEY>` auf und protokolliert jeden Versand. |
| **Datenbank** | `public.push_notifications`, `public.push_subscriptions`, `public.system_app_configs` | Versand-Historie, Geräte-/Berechtigungsstatus pro Mitglied sowie OneSignal App ID & REST API Key (kein Secret im Frontend). |
| **Statistik-RPC** | `public.get_push_audience_stats()` | Aggregiert Mitgliederzahlen und Push-Abdeckungsgrad nach Personenkreis in Echtzeit. |

> **Cockpit-UI & Barrierefreiheit (`push-ui.js`):** Das Push-Cockpit kapselt seine Responsive-, Touch- und A11y-Styles einmalig über `ensurePushStylesOnce()` auf `#view-push` (einzeilig wischbare ARIA-Tab-Leiste unter `@container push-workspace (inline-size < 840px)` mit Safari-17.4+-sicherem `scrollTo`, `44×44 px` Touch-Zielen und `16 px` Auto-Zoom-Schutz unter `pointer: coarse`, `tabular-nums`, `:focus-visible`). Beide Tabellen tragen `.exclude-responsive` sowie tastatur-scrollbare `role="region"`-Wrapper; die Abonnenten-Filterung aktualisiert `tbody` und `role="status"`-Zähler fokuserhaltend ohne vollen Tab-Re-Render. Native Browser-Popups sind vollständig entfernt — Meldungen, Bestätigungen, Datumsformate und Refresh laufen strikt über `UIConfirmKit`, `UIFormatKit` und `UIButtonKit` inklusive Inline-Validierung und Escape-Schutz.

---

## 2. Verbindliche OneSignal-Sollkonfiguration

Im OneSignal Dashboard (**App `Sportschuetzen_Muhen` → Settings → Push & in-app setup → Web configuration**):

- **App ID:** `fe30b2b7-1dcb-43e9-8e39-b1870d1a6815` *(UUID oben auf **Settings → API keys & IDs** – nicht die Key ID aus der Tabelle!)*
- **Site name:** `Sportschützen Muhen` *(wird als Standard-Titel genutzt)*
- **Site URL:** `https://app.sportschuetzen-muhen.ch`
- **Default icon URL:** Vereinslogo (HTTPS, quadratisch)
- **3. Permission prompt setup:** Den OneSignal **Push slide prompt** löschen (`⋮` → *Delete*), damit er nicht mit dem eigenen Aktivierungs-Banner der App kollidiert oder am iPad einfriert.
- **6. Advanced push settings:**
  - **Auto resubscribe:** aktiviert ✅
  - **Webhooks:** deaktiviert
  - **Service workers:** **deaktiviert** (OneSignal verwendet dann automatisch `/OneSignalSDKWorker.js` im Root `/`; der frühere GitHub-Pages-Pfad `/sportschuetzen/` darf **nicht** mehr eingetragen sein!)
  - **Notification persistence:** aktiviert ✅ *(Desktop)*
  - **Safari certificate:** deaktiviert *(für moderne Safari/iOS-Versionen nicht mehr nötig)*
- **API-Authentifizierung:** Der **App API Key (REST API Key)** wird unter **Settings → API keys & IDs → API Keys → «+ Add key»** erstellt (beginnt mit `os_v2_app_...`; **nicht** der *Identity Verification* Private Key!) und **ausschliesslich** im Vorstandsportal (*Push-Mitteilungen → OneSignal API*) in `public.system_app_configs` hinterlegt. Im Header wird **immer** `Authorization: Key <REST_API_KEY>` verwendet (auch für Keys mit Präfix `os_v2_app_`; **nicht** `Bearer`).
- **CSP-Header (`_headers`):** Für OneSignal v16 müssen `https://cdn.onesignal.com` und `https://onesignal.com` in `script-src`, `style-src`, `img-src` und `frame-src` freigegeben sein.

> **Hinweis zum Service Worker (v16-Regel):** Die Root-Datei `OneSignalSDKWorker.js` enthält exakt `importScripts("https://cdn.onesignal.com/sdks/web/v16/OneSignalSDK.sw.js");`. Auf der Hauptdomain (`https://app.sportschuetzen-muhen.ch`) werden `serviceWorkerPath` und `serviceWorkerParam` in `OneSignal.init()` bewusst **weggelassen** (bei `serviceWorkerPath` in v16 **niemals** ein führender Slash!). In `_headers` ist für `/OneSignalSDKWorker.js` und `/OneSignalSDKUpdaterWorker.js` zwingend `Cache-Control: no-cache` gesetzt.

---

## 3. Identität, Trennung `address_number` vs. `person_number` & Zielgruppen-Routing

**Verbindliche ID-Trennung (Single Source of Truth):**
- **An OneSignal (`External ID` & Tag `lizenz`):** Immer die **6-stellige `members.address_number`** (z. B. `125638`, gepadded via `padStart(6, '0')`). Niemals die 7-stellige `person_number` an OneSignal übergeben!
- **In Supabase (`push_subscriptions.person_number`, `push_notifications.target_person_number`):** Immer die **7-stellige `members.person_number`** (z. B. `1073722`, Foreign Key auf `public.members(person_number)`).

Pro Benutzer erlaubt der OneSignal Free Plan maximal **6 Data Tags**: `vorname`, `nachname`, `name`, `lizenz` (6-stellig), `personenkreis` (`aktiv` | `passiv` | `ehren`), `is_board` (`true` | `false`, auf Basis von `v_member_segments.is_real_board`).

### Versand-Logik in `send-push-notification`

Alle gezielten Gruppen werden serverseitig direkt aus Supabase (`public.v_member_segments`, `public.member_licenses`) auf die eindeutigen 6-stelligen `address_number`-Werte aufgelöst und via `include_aliases: { external_id: [...] }` + `target_channel: "push"` zugestellt:

| Zielgruppe im Cockpit | Auflösung / OneSignal-Payload |
| --- | --- |
| `alle` | `included_segments: ["Total Subscriptions"]` *(Vorschau: alle `is_club_member = true`, Versand an alle mit 6-stelliger `address_number`)* |
| `aktiv` *(optional Filter: Distanz `10m`/`50m` & Kategorie `Aktiv-A`/`Aktiv-B`)* | `member_segment = 'aktiv_lizenz'` (inkl. schiessender Ehrenmitglieder; bei Unterfilter muss eine aktive Lizenz in `member_licenses` mit `is_active = true AND exit_date IS NULL` beide Kriterien gleichzeitig erfüllen) → `include_aliases.external_id` |
| `passiv` | `member_segment = 'passiv'` (alle Passivmitglieder inkl. SSV `Aktiv ohne Liz.`, ohne Ehrenmitglieder) → `include_aliases.external_id` |
| `ehren` | `is_club_member = true AND is_honorary = true` (alle Ehrenmitglieder mit und ohne Lizenz, soweit 6-stellige `address_number` vorhanden) → `include_aliases.external_id` |
| `vorstand` | `is_real_board = true` (ausschliesslich echter Vorstand gemäss `mglIsBoardFunction`) → `include_aliases.external_id` |
| `individual` (Name im Dropdown) | `members.address_number` via `target_person_number` → `include_aliases.external_id` *(darf **nicht** mit `filters` oder `included_segments` kombiniert werden)* |

Im Cockpit (*Mitteilung verfassen*) zeigt die Live-Empfängerliste rechts unter der Vorschau alle zutreffenden Mitglieder mit **Vorname Nachname**, 6-stelliger Lizenznummer und Distanz-/Kategorie-Badges (`50m A`, `10m A`, `50m B`, `10m B`).

Alle optionalen Ziel-URLs (`target_url`) werden serverseitig gegen `ALLOWED_PUSH_MAIN_HOSTS` (`sportschuetzen-muhen.ch`, `www.sportschuetzen-muhen.ch`, `app.sportschuetzen-muhen.ch`, `sps-b55.pages.dev`) sowie freigegebene Pfade validiert; nur HTTPS ohne Zugangsdaten/Port ist erlaubt.

---

## 4. RBAC, Logout & iOS-Homescreen-Badge

- **Berechtigungen (Richtlinie 7):**
  - `push.view`: Cockpit öffnen, Abonnenten-Reichweite und Versand-Historie einsehen.
  - `push.manage`: Push-Mitteilungen verfassen/versenden und OneSignal-Einstellungen speichern.
- **Shared-Device-Logout (`SEC-028`):** Beim Abmelden in `app.js` und `vorstand/js/auth.js` wird `OneSignal.logout()` (mit Offline-Timeout) abgewartet und der lokale Speicher vollständig geleert, damit kein nachfolgender Nutzer auf demselben iPad fremde Push-Mitteilungen erhält.
- **OneSignal Web SDK v16 & iOS-/iPadOS-PWA:** In v16 ist `OneSignal.Notifications.permission` ein **Boolean** (der String-Status liegt unter `OneSignal.Notifications.permissionNative` bzw. `Notification.permission`). Auf iPhone und iPad funktionieren Push-Mitteilungen und der rote App-Badge **nur** als installierte Homescreen-PWA (*Safari → Teilen → Zum Home-Bildschirm*); `requestPushNotificationPermission()` weist im normalen Browser-Tab oder bei blockierten Mitteilungen klar darauf hin.

---

## 5. Domain-Wechsel, Verbindungstest & Troubleshooting

- **Verbindung testen im Vorstandsportal:** Unter **Push-Mitteilungen → OneSignal API** prüft der Button **«Verbindung testen»** (`action: "test_connection"` an `send-push-notification`) per Read-Only-Request `GET https://api.onesignal.com/notifications?app_id=...&limit=1`, ob App ID (UUID) und REST API Key (`os_v2_app_...`) gültig sind, ohne eine Push-Mitteilung zu versenden.

- **Einmalige Neuzustimmung nach Domain-Wechsel:** Web-Push-Abos sind browserseitig fest an die Origin gebunden. Nach dem Wechsel von `sps-b55.pages.dev` bzw. GitHub Pages auf `https://app.sportschuetzen-muhen.ch` müssen Mitglieder die App einmalig öffnen und Benachrichtigungen neu erlauben. Danach werden `External ID` und die 6 Tags automatisch auf das neue Abo synchronisiert.
- **Simulationsmodus:** Solange `onesignal_rest_api_key` in `public.system_app_configs` leer ist, speichert die Edge Function jede Mitteilung automatisch mit Status `simulated` in `public.push_notifications`, ohne etwas an OneSignal zu senden.
- **Fehler `Access denied. Please include an 'Authorization: ...' header`:** Prüfe, ob der gespeicherte REST API Key tatsächlich zur App **`fe30b2b7-1dcb-43e9-8e39-b1870d1a6815`** gehört und in `send-push-notification/index.ts` `Authorization: Key ${restApiKey}` verwendet wird.
- **Schnell-Check auf CT 117:**
  ```powershell
  ssh root@192.168.68.117 "docker exec supabase-db psql -U postgres -d postgres -c \"SELECT key, CASE WHEN key LIKE '%key%' THEN '(len=' || length(value) || ')' ELSE value END, updated_at FROM public.system_app_configs WHERE category = 'onesignal';\""
  ```
