# Backup- & Restore-Runbook (Supabase CT 117 & Proxmox/PBS)

> **Geltungsbereich:** Proxmox LXC Container `192.168.68.117` (`supabase-verein`), gehärtete Proxmox-/PBS-Sicherung (`asus` / `VM 200 bps`) sowie verschlüsseltes OneDrive-Offsite-Backup (`restic` + `rclone`)  
> **Massnahmen:** `SP-2026-003` / `SEC-040` (Stand: `2026-11-28`), erweitert um **P0 Backup-Härtung** (`2026-12-05`) sowie **P1 OneDrive-Offsite-Backup & ASUS/Proxmox/PBS SMTP-Alerting** (Stand: `2026-12-06`)  
> **Ergänzung:** Konsistente Datenbank-, Config- und Storage-Sicherung mit eindeutiger `BACKUP_ID` und SHA-256-Manifest vor der clientseitig verschlüsselten PBS-Sicherung sowie täglicher clientseitig verschlüsselter Auslagerung (`restic` + `rclone`) nach OneDrive Personal.

---

## 1. Backup-Übersicht & Zeitplan (CT 117)

* **Backup-Script:** `/opt/supabase/backup-supabase.sh` (`chmod 0700`, `umask 077`, `set -euo pipefail`, `flock`-Sperre `/run/backup-supabase.lock`)
* **Cronjob (`root`, Container-Zeitzone UTC):** Täglich um **00:15 UTC** (`01:15 CET` / `02:15 CEST`, somit ganzjährig ≥ 75 min vor dem Proxmox-PBS-Lauf um `03:30` Uhr):  
  `15 0 * * * /opt/supabase/backup-supabase.sh >> /var/log/supabase-backup.log 2>&1`
* **Logrotation:** `/etc/logrotate.d/supabase-backup` (`weekly`, `rotate 8`, `compress`, `delaycompress`, `missingok`, `notifempty`, `copytruncate`) für `/var/log/supabase-backup.log`.
* **Zielverzeichnis (`chmod 0700`):** `/opt/backups/supabase/`
  * `db/postgres_<BACKUP_ID>.dump` — Konsistenter PostgreSQL-Dump im Custom-Format (`pg_dump -Fc --no-owner`), unmittelbar nach Erstellung via `pg_restore --list` auf Integrität geprüft (Mindestanzahl Einträge `>= 50`).
  * `db/globals_<BACKUP_ID>.sql.gz` — PostgreSQL-Rollen, Grants und Cluster-Globals (`pg_dumpall --globals-only`), geprüft mit `gzip -t`.
  * `config/supabase_config_<BACKUP_ID>.tar.gz` — `.env`, `docker-compose.yml`, `docker-compose.override.yml`, `.supabase-version`, `volumes/functions`, `volumes/api`, `volumes/pooler`, geprüft mit `tar -tzf`.
  * `storage/YYYYMMDD/` — Platzsparender inkrementeller Hardlink-Snapshot von `/opt/supabase/docker/volumes/storage/` (`rsync -a --delete --link-dest=...`).
  * `manifests/manifest_<BACKUP_ID>.json` — Atomar geschriebenes (`*.tmp` → `mv`) JSON-Manifest mit `status: "ok"`, `backup_id`, `timestamp_utc`, `pg_restore_entries`, Dateigrössen, Dateianzahl und SHA-256-Prüfsummen aller Artefakte (erst nach allen Bestandenen Checks erstellt).
* **Aufbewahrung (Retention):**
  * `db/`, `config/` & `manifests/`: **14 Tage**
  * `storage/`: die neuesten **7 Tages-Snapshots**

### 1.1 Weitere interne Container-Backups & Proxmox/PBS-Architektur (P0)

* **Container-interne DB-/Export-Jobs (alle mit `BACKUP_ID`, JSON-Manifest, SHA-256, `flock`-Sperre & `logrotate` auf `CT 117/222/119`):**
  * `CT 108` (`immich`) & `CT 116` (`immich-verein`): täglich `02:00 CET/CEST` (Immich-DB-Dumps; `/opt/immich/.env` auf `0600` gehärtet).
  * `CT 117` (`supabase-verein`): täglich `00:15 UTC` (`01:15 CET` / `02:15 CEST`; `/opt/supabase/docker/.env.bak_` auf `0600` gehärtet).
  * `CT 222` (`supabase-privat`): täglich `00:20 UTC` (`01:20 CET` / `02:20 CEST`; `/opt/supabase/docker/.env.bak_` auf `0600` gehärtet).
  * `CT 119` (`paperless-ngx`): täglich `02:50 CET/CEST` (`pg_dump -Fc paperlessdb` + `manage.py document_exporter --delete --compare-checksums`; `/opt/paperless/paperless.conf` auf `0600` gehärtet, `/etc/logrotate.d/paperless-backup` aktiv).
* **Proxmox → PBS (`VM 200` / `192.168.68.100`):**
  * **Datastore:** `Synology-Ext4` (`/mnt/pbs-ext4`, natives `ext4` auf 2-TB-Sparse-`qcow2` auf `Synology_proxmox_backup` mit `backup=0` und harter `systemd`-Mount-Abhängigkeit + `chattr +i` auf dem ungemounteten Mountpoint). *(Stand `2026-12-23`: `systemd`-Mount-Unit `/etc/systemd/system/mnt-pbs\x2dext4.mount` reboot-fest korrigiert — `After=local-fs.target` entfernt, `WantedBy=local-fs.target` gesetzt, damit kein Ordering-Cycle `proxmox-backup-proxy` beim Boot blockiert.)*
  * **Namespace & Minimalrechte:** Namespace `pve-encrypted`; Proxmox-Storage `Asus_PBS_Enc` nutzt ausschliesslich das API-Token `pve-backup@pbs!asus` mit Rolle `DatastoreBackup` (`propagate=0`) auf `/datastore/Synology-Ext4/pve-encrypted` (kein Prune-/Delete-Recht, `prune-backups keep-all=1` auf Client-Seite).
  * **Clientseitige Verschlüsselung:** Aktiv (Key-Fingerprint `e6:3b:68:6c:c1:57:aa:09`); Key-Export und Paperkey sind extern/offline hinterlegt.
  * **Proxmox-Backup-Jobs:** `pve-daily-enc` (täglich `03:30` auf `Asus_PBS_Enc` für alle aktiven CT/VM), `pve-weekly-enc` (sonntags `04:00` auf `Asus_PBS_Enc` für gestoppte CTs `102–105, 109, 111`), `pbs-vm-weekly` (sonntags `04:45` auf `Synology_proxmox_backup`, `zstd`, `keep-last=3` für `VM 200` OS-Disk ohne Datastore-Disk `scsi1`).
  * **Autarke PBS-Wartung & Benachrichtigung (PBS `4.2.0`):** `prune-pve-encrypted` täglich `05:15` (`7d / 4w / 3m`), `verify-pve-encrypted` Mo–Sa `05:30` (`outdated-after 30`), Garbage Collection sonntags `05:30`; Datastore `Synology-Ext4` auf `Use global settings` (Notification System) mit PBS-Target `infomaniak-smtp` (`mail.infomaniak.com:587` STARTTLS, Absender `info@sportschuetzen-muhen.ch`, Empfänger `info@sportschuetzen-muhen.ch` & `dan.hunziker@me.com`) und Matcher `infomaniak-matcher`.
  * *Hinweis zu externen Synology-Bind-Mounts (`mp*`):* Externe NFS-Mounts werden von Proxmox-`vzdump`/PBS nicht mitgesichert. Die **Vereinsfotos** (`/mnt/pve/Synology_Photos/Verein`) werden seit `2026-12-06` über das P1-OneDrive-Offsite-Backup (`restic`) täglich extern mitgesichert; die grossen privaten Fotoarchive (`/mnt/pve/Synology_Photos`) bleiben für die physische 2-Platten-USB-Rotation / Btrfs-Snapshots vorgesehen.

### 1.2 P1 Offsite-Cloud-Backup (`restic` + `rclone` → OneDrive) & SMTP-Alerting (`asus`)

* **Zentrale Architektur auf `asus` (`192.168.68.58`, Debian 13):**
  * **Tools:** `restic 0.18.0` (Standard-Packgrösse `16 MiB`, Client-seitige AES-256/Poly1305-Verschlüsselung & Deduplizierung) + `rclone v1.76.0` (offizielles Debian-Paket) mit `-o rclone.args="serve restic --stdio --tpslimit 4 --tpslimit-burst 4 --low-level-retries 10 --retries 5"`.
  * **Ziel-Repository:** `rclone:onedrive-backup:Proxmox-Offsite-Restic` auf OneDrive Personal (`drive_type = personal`, Repo-ID `002aa42c2a`, Key-ID `6f4dcf30`).
  * **Strikte Secret-Isolation (`0600 root:root`, nur auf `asus`, niemals in Git, Containern oder Backup-Staging):** `/root/.config/offsite-backup/restic.pass` (zusätzlich offline im Passwortmanager & auf Papier gesichert), `/root/.config/rclone/rclone.conf`, `/root/.config/offsite-backup/smtp.env` sowie `/etc/pve/priv/notifications.cfg` (explizit beim `/etc/pve`-Backup ausgeschlossen). Ein Guardrail im Staging bricht sofort mit Fehleralarm ab, falls eine Secret-Datei im Staging auftaucht.
  * **Schutz gegen versehentliches/böswilliges Löschen:** Der Ordner `Proxmox-Offsite-Restic` wird im Windows-OneDrive-Client vom lokalen Desktop-Sync ausgeschlossen; bei OneDrive-/Netzwerkfehlern werden niemals lokale Container- oder PBS-Backups gelöscht.
* **Zeitplan & Retention (`/etc/cron.d/offsite-onedrive`):**
  * **Täglich `06:00 CET/CEST`:** `/opt/offsite-backup/backup-onedrive.sh` (`flock`-Sperre `/run/offsite-onedrive.lock`, Logrotation via `/etc/logrotate.d/offsite-onedrive`).
  * **Sonntags automatisch:** `restic forget --keep-daily 7 --keep-weekly 4 --keep-monthly 6 --prune` (`ENABLE_PRUNE=1`, erst nach bestandenem 3-Container-Restore-Test aktiviert) + `restic check --read-data-subset=5%` + wöchentliche Status-Mail (`INFO`).
* **Gesicherter Umfang (Kern-Paket — `~5.18 GiB` Quelldaten / `~4.1 GB` Staging / `~3.39 GiB` verschlüsselt auf OneDrive):**
  * **`CT 117` (`supabase-verein`):** Neuester verifizierter Stand gemäss Manifest (`db_dump`, `db_globals`, `config`, zugehöriger `storage_snapshot`) + `/opt/muhen-ca`.
  * **`CT 222` (`supabase-privat`):** Neuester verifizierter Stand gemäss Manifest (`db_dump`, `db_globals`, `config`, zugehöriger `storage_snapshot`).
  * **`CT 119` (`paperless-ngx`):** Neuester verifizierter Stand gemäss Manifest (`db_dump`, `config`, `document_export`). *(Stand `2026-12-23`: `CT 119` ist auf `3.6.3` aktualisiert und bewusst gestoppt / `onboot=0`; `stage-and-verify.py` überspringt ihn solange sauber mit `skipped_stopped` und nimmt ihn automatisch wieder auf, sobald der Container läuft.)*
  * **`CT 116` (`immich-verein`):** Neuester `immich-db-backup-*.sql.gz`, `/opt/immich/.env`, `/opt/immich/upload/{library,upload,profile}` (ohne regenerierbare `thumbs`/`encoded-video`) sowie direkt ab Host-Mount `/mnt/pve/Synology_Photos/Verein`.
  * **`CT 108` (`immich` privat):** Neuester `immich-db-backup-*.sql.gz`, `/opt/immich/.env` und `README_PARTIAL_BACKUP.txt`.
  * **`CT 112` (`cloudflared`):** `/etc/cloudflared` (`/etc/cloudflared/token` bei remotely managed Tunnel bzw. `config.yml` bei lokalem Tunnel), `/root/.cloudflared` sowie die Systemd-Units `/etc/systemd/system/cloudflared*.{service,timer}`.
  * **Proxmox `asus` Host-Konfiguration:** `/etc/pve` (ohne `priv/notifications.cfg`, `priv/lock` & flüchtige PVE-Laufzeitdateien), `/etc/fstab`, `/etc/network/interfaces`, `/etc/hosts`, `/etc/hostname`, `/etc/ssh/sshd_config*`, `/root/.ssh/authorized_keys`, benutzerdefinierte `/etc/systemd/system/*.service`/`.timer`, `/etc/cron.d`, `/var/spool/cron/crontabs` sowie `/opt/offsite-backup/{backup-onedrive.sh,stage-and-verify.py,send-alert.py}` (ohne `.env`/`.pass`).

> [!WARNING]
> **Teilbackup `CT 108` (`immich` privat):** Im OneDrive-Offsite-Backup sind für `CT 108` ausschliesslich der **PostgreSQL-Dump (`immich-db-backup-*.sql.gz`) und `/opt/immich/.env`** enthalten — **nicht** die privaten Originalfotos (`/mnt/pve/Synology_Photos` / `/mnt/photos`). Ein Datenbank- und Konfigurations-Restore ist direkt aus OneDrive möglich; **die Originalfotos müssen separat aus der 2-Platten-USB-Rotation bzw. von der Synology wiederhergestellt werden.** Ohne diese Originaldateien ist eine vollständige Immich-Wiederherstellung von `CT 108` nicht möglich.

* **Integritätsprüfung & Infomaniak SMTP-Alerting:**
  * **Pre-Checks pro Lauf (`/opt/offsite-backup/stage-and-verify.py`):** Live-OAuth-/Repo-Test (`rclone about`, `restic cat config`), Manifest-`status=ok`, Alter `<= 30h`, SHA-256-Abgleich aller Dumps/Configs/`export/manifest.json`, `gzip -t`, `tar -tzf`, exakter Dateianzahl-Abgleich sowie Secret-Leak-Scan.
  * **Strukturierte Protokolle:** `/var/log/offsite-onedrive.log`, `/var/log/offsite-onedrive-last.json`, `/var/log/offsite-onedrive-history.jsonl` (Snapshot-ID, Dauer, Dateien, Bytes, Prune-/Check-Status, Warnungen).
  * **E-Mail-Alerting:** `/opt/offsite-backup/send-alert.py` (Infomaniak `mail.infomaniak.com:587` STARTTLS), Proxmox VE Endpoint `infomaniak-smtp` + Matcher `infomaniak-matcher` (`asus`) sowie Proxmox Backup Server (`VM 200 bps`, PBS `4.2.0`) mit `infomaniak-smtp` + `infomaniak-matcher` (inkl. Verify-, Prune- und GC-Meldungen) senden Fehler- und Auth-Warnungen (`[AUTH-FEHLER]` bei abgelaufenem/ungültigem OneDrive-Token) sowie Statusberichte an **`info@sportschuetzen-muhen.ch`** und **`dan.hunziker@me.com`**.

---

## 2. Kontrolle im laufenden Betrieb

```bash
# Letzte Backup-Läufe prüfen
tail -n 20 /var/log/supabase-backup.log

# Vorhandene Dumps & Snapshots anzeigen
ls -lh /opt/backups/supabase/db/ /opt/backups/supabase/config/
ls -ld /opt/backups/supabase/storage/*/
```

---

## 3. Wiederherstellung (Restore)

> **Wichtiger Hinweis:** Einen vollständigen Restore **immer zuerst auf einem isolierten Test-Container** (ohne aktiven Cloudflare-Tunnel und mit deaktivierten E-Mail-/Push-/Cron-Jobs) verifizieren, bevor Produktivdaten überschrieben werden.

### 3.1 Vorbereitung auf dem Ziel-Container

```bash
cd /opt/supabase/docker

# 1. Anwendungs-Container stoppen, damit keine Schreibzugriffe während des DB-/Storage-Restores erfolgen
docker compose stop auth rest storage realtime functions meta imgproxy studio
```

### 3.2 Konfiguration & Edge Functions wiederherstellen (falls Container neu aufgesetzt)

```bash
tar -xzf /opt/backups/supabase/config/supabase_config_<TIMESTAMP>.tar.gz -C /opt/supabase/docker
chmod 600 /opt/supabase/docker/.env
```

### 3.3 Storage-Objekte wiederherstellen

```bash
rsync -a --delete /opt/backups/supabase/storage/<YYYYMMDD>/ /opt/supabase/docker/volumes/storage/
```

### 3.4 PostgreSQL-Datenbank wiederherstellen

```bash
# 1. Dump-Integrität vorab prüfen
docker exec -i supabase-db pg_restore --list < /opt/backups/supabase/db/postgres_<TIMESTAMP>.dump | head -n 30

# 2. Globals/Rollen einspielen (falls frischer PostgreSQL-Cluster)
gunzip -c /opt/backups/supabase/db/globals_<TIMESTAMP>.sql.gz | docker exec -i supabase-db psql -U postgres -d postgres

# 3. Bestehende DB sauber ersetzen und Custom-Dump einspielen
docker exec supabase-db psql -U postgres -d postgres -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = 'postgres' AND pid <> pg_backend_pid();"
docker exec -i supabase-db pg_restore -U postgres -d postgres --clean --if-exists --no-owner < /opt/backups/supabase/db/postgres_<TIMESTAMP>.dump
```

### 3.5 Stack starten & Funktionsprüfung

```bash
cd /opt/supabase/docker
docker compose up -d
docker ps --format 'table {{.Names}}\t{{.Status}}'

# Schema-, Auth- & Storage-Stichprobe
docker exec supabase-db psql -U postgres -d postgres -c "SELECT count(*) AS public_tables FROM pg_tables WHERE schemaname='public';" -c "SELECT count(*) AS auth_users FROM auth.users;" -c "SELECT count(*) AS storage_objects FROM storage.objects;"
```

### 3.6 Unabhängige Notfall-Wiederherstellung ab OneDrive (ohne `asus` / Bare-Metal)

Bei einem Totalausfall von `asus` können sämtliche gesicherten Daten auf jedem beliebigen frischen Linux-System allein mit `restic`, `rclone`, dem Microsoft-OneDrive-Login und dem offline gesicherten Restic-Passwort wiederhergestellt werden:

```bash
# 1. Tools installieren
apt-get update && apt-get install -y restic curl
curl -fsSL -o /tmp/rclone.deb https://downloads.rclone.org/rclone-current-linux-amd64.deb
dpkg -i /tmp/rclone.deb && rm -f /tmp/rclone.deb

# 2. OneDrive-Remote einrichten (Name: onedrive-backup, Typ: onedrive, Personal)
rclone config

# 3. Offline gesichertes Restic-Passwort hinterlegen (0600)
umask 077
printf '%s\n' '<OFFLINE_RESTIC_PASSWORT>' > /tmp/restic.pass
chmod 600 /tmp/restic.pass

export RESTIC_REPOSITORY="rclone:onedrive-backup:Proxmox-Offsite-Restic"
export RESTIC_PASSWORD_FILE="/tmp/restic.pass"
RCLONE_ARGS="serve restic --stdio --tpslimit 4 --tpslimit-burst 4 --low-level-retries 10 --retries 5"

# 4. Snapshots prüfen & wiederherstellen
restic -o rclone.args="$RCLONE_ARGS" snapshots
mkdir -p /tmp/offsite-restore && chmod 700 /tmp/offsite-restore
restic -o rclone.args="$RCLONE_ARGS" restore latest --target /tmp/offsite-restore
```

Anschliessend aus `/tmp/offsite-restore/var/cache/offsite-backup-stage/` bzw. `/tmp/offsite-restore/mnt/pve/Synology_Photos/Verein/` gezielt wiederherstellen:
* **`CT 117` / `CT 222` (`supabase-*`):** SHA-256 gegen `manifests/manifest_*.json` prüfen, danach gemäss Abschnitt 3.1–3.5 (`config/`, `storage/`, `globals_*.sql.gz`, `postgres_*.dump`) einspielen; für `CT 117` zusätzlich `muhen-ca/` nach `/opt/muhen-ca`.
* **`CT 119` (`paperless-ngx`):** `paperless_config_*.tar.gz` & `paperlessdb_*.dump` via `pg_restore --clean --if-exists` einspielen und `export/` via `manage.py document_importer` importieren.
* **`CT 116` (`immich-verein`):** `gunzip -c db/immich-db-backup-*.sql.gz` in PostgreSQL einspielen, `config/.env` sowie `upload/{library,upload,profile}` zurückspielen und `Synology_Photos/Verein/` auf den Ziel-Mount kopieren.
* **`CT 108` (`immich` privat):** DB-Dump & `.env` einspielen, **und zwingend die privaten Originalfotos separat aus der USB-Rotation / Synology wiederherstellen**.
* **`CT 112` & Proxmox:** `etc-cloudflared/` (`token` bzw. `config.yml`), `root-cloudflared/` und `systemd/` (`cloudflared.service`, `cloudflared-update.{service,timer}`) sowie `proxmox-asus-config/` als Referenz/Basis beim Neuaufbau nutzen (`/etc/pve/priv/notifications.cfg` bzw. SMTP-Passwort anschliessend neu hinterlegen).

---

## 4. Isolierter Test-Restore-Nachweis

Für den formalen Nachweis von `RTO` (Wiederherstellungszeit) und `RPO` (Datenstand):
1. Neuen Test-LXC aus Proxmox-Backup oder frischem Debian-13-Container ohne Tunnel-/Internet-Zugang starten.
2. `.env`, `docker-compose.yml` und ein aktuelles DB-/Storage-Backup gemäss Abschnitt 3 einspielen.
3. Tabellenanzahl (`public`), `auth.users`, `storage.objects`, GoTrue-Health und einen PDF-Download aus `operatives-storage` / `club-documents` prüfen.
4. Dauer und Ergebnis in [`docs/SP-2026-003_SICHERHEITSPRUEFUNG.md`](SP-2026-003_SICHERHEITSPRUEFUNG.md) protokollieren und Test-LXC danach löschen.

### 4.1 Durchgeführter Nachweis (`2026-12-05` – P0-Abnahme)

* **Gesicherter Snapshot:** `Asus_PBS_Enc:backup/ct/117/2026-12-05T15:08:00Z` (clientseitig verschlüsselt mit Key-Fingerprint `e6:3b:68:6c:c1:57:aa:09`, Backup-Dauer `102s`, `6.932 GiB` komprimiert aus `13.041 GiB`).
* **Isolierter Test-Restore (`CT 999`):** Wiederhergestellt auf `local-lvm` (`--unprivileged 1 --onboot 0`, `net0` entfernt, Dauer `130s`, `105.002 MiB/s`), danach strictly read-only (`mount -t ext4 -o ro,noload`) verifiziert:
  * Manifest `manifest_20261205_145703.json` (`status: "ok"`) vorhanden.
  * Alle SHA-256-Prüfsummen (`db_dump`, `db_globals`, `config`), `gzip -t` und `tar -tzf` bestanden ohne Abweichung.
  * `pg_restore --list` lieferte exakt **`2184` Einträge** (übereinstimmend mit dem Manifest).
  * Storage-Snapshot und Live-Storage-Verzeichnis enthielten jeweils exakt **`1633` Dateien**.
* **Rechte-Negativtest (`CT 112`):** `pvesm free` und `pvesm prune-backups` über `Asus_PBS_Enc` (`pve-backup@pbs!asus`) wurden jeweils mit `permission check failed - missing Datastore.Modify|Datastore.Prune` abgewiesen.
* **Abschluss:** Test-Container `CT 999` vollständig gelöscht (`pct destroy 999 --purge`) und anschliessend der alte `root@pam`-Storage-Eintrag `Asus_PBS` auf Proxmox via `pvesm remove Asus_PBS` entfernt (alte Snapshots in PBS `Synology-Backup` bleiben für die Übergangsfrist unangetastet).

---

## 5. Zentrales Update-Monitoring & kontrolliertes Supabase-Update (Paket 1, Stand `2026-12-23`)

### 5.1 Zentraler read-only Update-Monitor auf `asus` (ersetzt `DIUN` auf `CT 117`)

* **Skript:** `/opt/update-monitor/check-updates.py` (`chmod 0700`, `flock`-Sperre `/run/update-monitor.lock`, Python-3.13-Stdlib)
* **Zeitplan & Logrotation:** `/etc/cron.d/update-monitor` (wöchentlich **Mo `07:00`**) → `/var/log/update-monitor.log` (rotiert via `/etc/logrotate.d/update-monitor`); strukturierter Status unter `/var/log/update-monitor-last.json` (`0600`).
* **Rein lesend (keine automatischen Updates):** Kein `docker pull`, kein `apt upgrade`, keine Dienst- oder Container-Neustarts.
* **Überwachter Umfang:**
  * **Proxmox Host `asus`:** offene APT-Pakete sowie Kernel-Reboot-Hinweis (`uname -r` vs. `/boot/vmlinuz-*` & `/var/run/reboot-required`).
  * **`CT 117` (`supabase-verein`):** alle 11 Supabase-Images vs. neuestes `self-hosted/v*`-Tag (`Alt → Neu`) inkl. `upgrades.json`-Hinweisen sowie offene APT-Pakete.
  * **`CT 112` (`cloudfared`), `CT 116` (`immich-verein`) & `CT 119` (`paperless-ngx`):** installierte App-Versionen vs. GitHub-Releases, rein lesender Docker-Hub-Digest-Check (`gotenberg/gotenberg:8`, `apache/tika:latest`) sowie offene APT-Pakete *(gestoppte CTs wie aktuell `CT 119` mit `onboot=0` werden sauber als `gestoppt (bewusst pausiert)` übersprungen)*.
* **Benachrichtigung:** Ein einziger gebündelter Wochenbericht via `/opt/offsite-backup/send-alert.py` (Infomaniak SMTP; `--dry-run` für Konsolenausgabe, `--force` für erzwungenen Versand). Der Legacy-Container `diun` auf `CT 117` inkl. `/var/run/docker.sock:ro`-Mount und dupliziertem SMTP-Secret (`/opt/diun`) wurde nach erfolgreichem `--force`-Nachweis vollständig entfernt.

### 5.2 Saubere Trennung & 1-Befehl-Updater auf `CT 117`

* **Override & Basis-Version:** Alle lokalen CT-117-Anpassungen (`auth`-MFA/HIBP/Timebox/SMTP/Hooks, `functions` `:ro,z` + SMTP/Gmail-Envs, `supavisor` `127.0.0.1`) liegen getrennt in `/opt/supabase/docker/docker-compose.override.yml` (aktiviert über `COMPOSE_FILE=docker-compose.yml:docker-compose.override.yml` in `.env`); `/opt/supabase/docker/docker-compose.yml` entspricht unverändert dem Upstream-Stand, der Basis-Commit ist in `/opt/supabase/docker/.supabase-version` hinterlegt (**Stand `2026-12-23` nach Paket 2: `ref=self-hosted/v0.8.7`**). Beide Dateien werden seit `2026-12-23` automatisch in `supabase_config_<BACKUP_ID>.tar.gz` mitgesichert.
* **Kontrollierter Updater:** `/opt/supabase/update-stack.sh` (`chmod 0700`, `jq-1.7` für offizielles `update.sh`, führt `update.sh` unter `umask 022` aus):
  * `--dry-run` *(Standard, seiteneffektfrei)*: prüft das letzte Backup vollständig (`status=ok`, Alter `<= 30h`, Grösse, SHA-256, `pg_restore --list`, `gzip -t`, `tar -tzf` inkl. `override`/`.supabase-version`/`lds.template.yaml`, `storage_snapshot`-Dateianzahl), zeigt den Image-Diff, simuliert den offiziellen 3-Way-Merge (`update.sh --dry-run`) und führt explizite Sicherheits-Regressionstests aus (**`SEC-015`**, **`SEC-037`**, **`SEC-039`**, **`SEC-046`** + Healthchecks).
  * `--apply [--yes] [--to <ref>]` *(nur nach separater Freigabe)*: erstellt vorab Config-Snapshot + frisches Backup (`<= 15 min`), führt `update.sh` unter `umask 022` aus (bricht bei Konflikten sofort ab), prüft statische Guardrails vor `docker compose pull && up -d` und verifiziert nach dem Start alle Sicherheits-Regressionstests (`SEC-015`/`037`/`039`/`046`) sowie `11/11 healthy`.

### 4.2 Durchgeführter P1-Offsite-Restore-Nachweis (`2026-12-06` – OneDrive 3-Container-Restore-Test)

* **Erster vollständiger Offsite-Lauf (`asus` → OneDrive):** Snapshot `821d1c4e32f1edd9569baf03125e67c8a74a1f6545a6182e6e3e40f193077308` (`821d1c4e`), Dauer `539 s`, `7'857` Dateien (`5.176 GiB` Quelldaten → `3.393 GiB` / `213` Objekte dedupliziert & verschlüsselt auf OneDrive), `0` Warnungen, alle Manifest-/SHA-256-/`gzip -t`/`tar -tzf`/Dateianzahl-Pre-Checks bestanden.
* **Secret-Leak- & Config-Prüfung (`12'385` Snapshot-Pfade):** `0` Secrets im Snapshot (`restic.pass`, `rclone.conf`, `smtp.env`, `priv/notifications.cfg` nicht enthalten); `proxmox-asus-config` & `ct112-cloudflared` vorhanden.
* **Isolierter 3-Container-Restore direkt aus OneDrive (`/tmp/restic-restore-verify`, `75` Dateien / `97.508 MiB` in `19 s`):**
  * **`CT 117` (`supabase-verein`):** SHA-256 von `db_dump`, `db_globals` & `config` gegen wiederhergestelltes Manifest identisch, `gzip -t` & `tar -tzf` OK, `pg_restore --list` lieferte `2'169` TOC-Einträge, `2` Storage-Stichproben OK.
  * **`CT 119` (`paperless-ngx`):** SHA-256 von `db_dump`, `config` & `export/manifest.json` identisch, `tar -tzf` OK, `pg_restore --list` lieferte `743` TOC-Einträge, `2` PDF-Stichproben OK.
  * **`CT 116` (`immich-verein`):** `gzip -t` & PostgreSQL-Dump-Header OK, `.env` OK, `2` `upload/library`-Stichproben & `4` `Synology_Photos/Verein`-Stichproben (SHA-256 gegen Original identisch) OK.
* **Integritätsprüfung & Freischaltung:** `restic check --read-data-subset=10%` (`20 / 20` Packs) ergab `no errors were found`. Temp-Verzeichnis bereinigt, danach `ENABLE_PRUNE=1` und täglicher Cronjob `/etc/cron.d/offsite-onedrive` (`06:00`) aktiviert. Infomaniak-SMTP-Alerting (`send-alert.py`, Proxmox-Target `infomaniak-smtp` sowie PBS-`VM 200`-Target `infomaniak-smtp` + Matcher `infomaniak-matcher`) an `info@sportschuetzen-muhen.ch` & `dan.hunziker@me.com` live verifiziert (`SMTP_OK` / `PVE_TEST_OK` / `PBS_TEST_OK`: `This is a test of the notification target 'infomaniak-smtp'.`).
