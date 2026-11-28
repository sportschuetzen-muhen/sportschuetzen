# Backup- & Restore-Runbook (Supabase CT 117)

> **Geltungsbereich:** Proxmox LXC Container `192.168.68.117` (`supabase-verein`)  
> **Massnahme:** `SP-2026-003` / `SEC-040` (Stand: `2026-11-28`)  
> **Ergänzung:** Dient der konsistenten lokalen Datenbank- und Storage-Sicherung zusätzlich zu Proxmox-Host-/PBS-Snapshots.

---

## 1. Backup-Übersicht & Zeitplan

* **Backup-Script:** `/opt/supabase/backup-supabase.sh` (`chmod 0700`, `umask 077`)
* **Cronjob (`root`):** Täglich um **02:30 Uhr** (`30 2 * * * /opt/supabase/backup-supabase.sh >> /var/log/supabase-backup.log 2>&1`)
* **Zielverzeichnis (`chmod 0700`):** `/opt/backups/supabase/`
  * `db/postgres_YYYYMMDD_HHMMSS.dump` — Konsistenter PostgreSQL-Dump im Custom-Format (`pg_dump -Fc --no-owner`), unmittelbar nach Erstellung via `pg_restore --list` auf Integrität geprüft (Mindestanzahl Einträge `>= 50`).
  * `db/globals_YYYYMMDD_HHMMSS.sql.gz` — PostgreSQL-Rollen, Grants und Cluster-Globals (`pg_dumpall --globals-only`).
  * `config/supabase_config_YYYYMMDD_HHMMSS.tar.gz` — `.env`, `docker-compose.yml`, `volumes/functions`, `volumes/api`, `volumes/pooler`.
  * `storage/YYYYMMDD/` — Platzsparender inkrementeller Hardlink-Snapshot von `/opt/supabase/docker/volumes/storage/` (`rsync -a --delete --link-dest=...`).
* **Aufbewahrung (Retention):**
  * `db/` & `config/`: **14 Tage**
  * `storage/`: die neuesten **7 Tages-Snapshots**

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
