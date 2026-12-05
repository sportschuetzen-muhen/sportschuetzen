# Backup- & Restore-Runbook (Supabase CT 117 & Proxmox/PBS)

> **Geltungsbereich:** Proxmox LXC Container `192.168.68.117` (`supabase-verein`) sowie gehärtete Proxmox-/PBS-Sicherung (`asus` / `VM 200 bps`)  
> **Massnahmen:** `SP-2026-003` / `SEC-040` (Stand: `2026-11-28`), erweitert um **P0 Backup-Härtung** (Stand: `2026-12-05`)  
> **Ergänzung:** Konsistente Datenbank-, Config- und Storage-Sicherung mit eindeutiger `BACKUP_ID` und SHA-256-Manifest vor der clientseitig verschlüsselten PBS-Sicherung.

---

## 1. Backup-Übersicht & Zeitplan (CT 117)

* **Backup-Script:** `/opt/supabase/backup-supabase.sh` (`chmod 0700`, `umask 077`, `set -euo pipefail`, `flock`-Sperre `/run/backup-supabase.lock`)
* **Cronjob (`root`, Container-Zeitzone UTC):** Täglich um **00:15 UTC** (`01:15 CET` / `02:15 CEST`, somit ganzjährig ≥ 75 min vor dem Proxmox-PBS-Lauf um `03:30` Uhr):  
  `15 0 * * * /opt/supabase/backup-supabase.sh >> /var/log/supabase-backup.log 2>&1`
* **Logrotation:** `/etc/logrotate.d/supabase-backup` (`weekly`, `rotate 8`, `compress`, `delaycompress`, `missingok`, `notifempty`, `copytruncate`) für `/var/log/supabase-backup.log`.
* **Zielverzeichnis (`chmod 0700`):** `/opt/backups/supabase/`
  * `db/postgres_<BACKUP_ID>.dump` — Konsistenter PostgreSQL-Dump im Custom-Format (`pg_dump -Fc --no-owner`), unmittelbar nach Erstellung via `pg_restore --list` auf Integrität geprüft (Mindestanzahl Einträge `>= 50`).
  * `db/globals_<BACKUP_ID>.sql.gz` — PostgreSQL-Rollen, Grants und Cluster-Globals (`pg_dumpall --globals-only`), geprüft mit `gzip -t`.
  * `config/supabase_config_<BACKUP_ID>.tar.gz` — `.env`, `docker-compose.yml`, `volumes/functions`, `volumes/api`, `volumes/pooler`, geprüft mit `tar -tzf`.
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
  * **Datastore:** `Synology-Ext4` (`/mnt/pbs-ext4`, natives `ext4` auf 2-TB-Sparse-`qcow2` auf `Synology_proxmox_backup` mit `backup=0` und harter `systemd`-Mount-Abhängigkeit + `chattr +i` auf dem ungemounteten Mountpoint).
  * **Namespace & Minimalrechte:** Namespace `pve-encrypted`; Proxmox-Storage `Asus_PBS_Enc` nutzt ausschliesslich das API-Token `pve-backup@pbs!asus` mit Rolle `DatastoreBackup` (`propagate=0`) auf `/datastore/Synology-Ext4/pve-encrypted` (kein Prune-/Delete-Recht, `prune-backups keep-all=1` auf Client-Seite).
  * **Clientseitige Verschlüsselung:** Aktiv (Key-Fingerprint `e6:3b:68:6c:c1:57:aa:09`); Key-Export und Paperkey sind extern/offline hinterlegt.
  * **Proxmox-Backup-Jobs:** `pve-daily-enc` (täglich `03:30` auf `Asus_PBS_Enc` für alle aktiven CT/VM), `pve-weekly-enc` (sonntags `04:00` auf `Asus_PBS_Enc` für gestoppte CTs `102–105, 109, 111`), `pbs-vm-weekly` (sonntags `04:45` auf `Synology_proxmox_backup`, `zstd`, `keep-last=3` für `VM 200` OS-Disk ohne Datastore-Disk `scsi1`).
  * **Autarke PBS-Wartung:** `prune-pve-encrypted` täglich `05:15` (`7d / 4w / 3m`), `verify-pve-encrypted` Mo–Sa `05:30` (`outdated-after 30`), Garbage Collection sonntags `05:30`, Benachrichtigung über `notification-system`.
  * *Hinweis zu externen Synology-Bind-Mounts (`mp*`):* Externe NFS-Mounts (z. B. Vereins- und Privatfotos auf der Synology) werden von Proxmox-`vzdump`/PBS nicht mitgesichert und werden in Phase P1 separat über `restic` + USB-Rotation abgedeckt.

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
