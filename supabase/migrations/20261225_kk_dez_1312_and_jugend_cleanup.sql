-- Migration: 20261225_kk_dez_1312_and_jugend_cleanup.sql
-- Konsolidierung 50m AG DEZ (KK002–KK005) auf Transitkonto 1312,
-- Split-Korrektur Ria Boss (B_Zahl_2026-111e–g),
-- Entfernung Test-Gebühr LG011 sowie Korrektur ungültiger Jugend-Konten (4426/3420 → 4210/3410).

BEGIN;

-- 1. Kontenrahmen (public.accounting_accounts) aktualisieren
UPDATE public.accounting_accounts
SET bezeichnung = 'Transit KK002–005: 50m AG DEZ (alle Stellungen)',
    updated_at  = now()
WHERE konto = '1312';

UPDATE public.accounting_accounts
SET bezeichnung = 'Transit 50m Meisterschaft (Reserve, ehem. KK003)',
    updated_at  = now()
WHERE konto = '1313';

UPDATE public.accounting_accounts
SET bezeichnung = 'Transit 50m Meisterschaft (Reserve, ehem. KK004)',
    updated_at  = now()
WHERE konto = '1314';

UPDATE public.accounting_accounts
SET bezeichnung = 'Transit 50m Meisterschaft (Reserve, ehem. KK005)',
    updated_at  = now()
WHERE konto = '1315';

-- 2. Gebühren-Konfiguration (public.gebuehren_config) bereinigen & konsolidieren
UPDATE public.gebuehren_config
SET konto_haben = '1312',
    updated_at  = now()
WHERE key IN ('KK002', 'KK003', 'KK004', 'KK005');

DELETE FROM public.gebuehren_config gc
WHERE gc.key = 'LG011'
  AND NOT EXISTS (SELECT 1 FROM public.member_participations mp WHERE mp.event_key = 'LG011')
  AND NOT EXISTS (SELECT 1 FROM public.contributions_positions cp WHERE cp.source_field = 'LG011')
  AND NOT EXISTS (SELECT 1 FROM public.invoice_positions ip WHERE ip.source_field = 'LG011');

UPDATE public.gebuehren_config
SET konto_haben = '4210',
    updated_at  = now()
WHERE key IN ('LG009', 'LG010', 'KOSTENUEBERNAHME_JUGEND');

UPDATE public.gebuehren_config
SET konto_haben = '3410',
    updated_at  = now()
WHERE key = 'JB006';

-- 3. Offene, unbezahlte Positionen 2026 bereinigen (invoice_positions & contributions_positions)
-- Temporäre Trigger-Deaktivierung ausschliesslich innerhalb dieser Transaktion (analog Migration 167/168; Beträge/Total/PDF/QR bleiben unverändert)
ALTER TABLE public.invoice_positions DISABLE TRIGGER trg_invoice_positions_gobd_guard;

-- 3a) JB-26-0507 (Walter Eichenberger, KK005): 1315 -> 1312
UPDATE public.invoice_positions ip
SET konto = '1312'
FROM public.invoices i
WHERE i.id = ip.invoice_id
  AND i.id = 'JB-26-0507'
  AND i.status <> 'bezahlt'
  AND ip.source_field = 'KK005'
  AND ip.konto = '1315';

UPDATE public.contributions_positions cp
SET konto = '1312'
FROM public.contributions_header ch
WHERE ch.id = cp.header_id
  AND ch.invoice_id = 'JB-26-0507'
  AND ch.status <> 'bezahlt'
  AND cp.year = 2026
  AND cp.source_field = 'KK005'
  AND cp.konto = '1315';

-- 3b) Offene Junioren-Rechnungen (JB-26-0522, 0538, 0539, 0549): 4426 -> 4210
UPDATE public.invoice_positions ip
SET konto = '4210'
FROM public.invoices i
WHERE i.id = ip.invoice_id
  AND i.id IN ('JB-26-0522', 'JB-26-0538', 'JB-26-0539', 'JB-26-0549')
  AND i.status = 'offen'
  AND ip.konto = '4426';

UPDATE public.contributions_positions cp
SET konto = '4210'
FROM public.contributions_header ch
WHERE ch.id = cp.header_id
  AND ch.invoice_id IN ('JB-26-0522', 'JB-26-0538', 'JB-26-0539', 'JB-26-0549')
  AND ch.status <> 'bezahlt'
  AND cp.year = 2026
  AND cp.konto = '4426';

-- 3c) Offene Junioren-Rechnungen: falschen Text '10m Kniendmeisterschaft' auf KOSTENUEBERNAHME_JUGEND korrigieren
UPDATE public.invoice_positions ip
SET description = 'Kostenübernahme Verein (Nachwuchsförderung)'
FROM public.invoices i
WHERE i.id = ip.invoice_id
  AND i.id IN ('JB-26-0522', 'JB-26-0538', 'JB-26-0539', 'JB-26-0549')
  AND i.status = 'offen'
  AND ip.source_field = 'KOSTENUEBERNAHME_JUGEND'
  AND ip.description = '10m Kniendmeisterschaft';

UPDATE public.contributions_positions cp
SET beschreibung = 'Kostenübernahme Verein (Nachwuchsförderung)'
FROM public.contributions_header ch
WHERE ch.id = cp.header_id
  AND ch.invoice_id IN ('JB-26-0522', 'JB-26-0538', 'JB-26-0539', 'JB-26-0549')
  AND ch.status <> 'bezahlt'
  AND cp.year = 2026
  AND cp.source_field = 'KOSTENUEBERNAHME_JUGEND'
  AND cp.beschreibung = '10m Kniendmeisterschaft';

-- GoBD-Trigger sofort wieder aktivieren
ALTER TABLE public.invoice_positions ENABLE TRIGGER trg_invoice_positions_gobd_guard;

-- 4. Journal 2026 umkontieren & Ria Boss (B_Zahl_2026-111e) aufteilen
-- 4a) Direkte Umkontierung 1313 / 1314 -> 1312 im Geschäftsjahr 2026
UPDATE public.accounting_journal
SET konto_haben = '1312',
    updated_at  = now()
WHERE jahr = 2026
  AND konto_haben IN ('1313', '1314');

UPDATE public.accounting_journal
SET konto_soll = '1312',
    updated_at = now()
WHERE jahr = 2026
  AND konto_soll IN ('1313', '1314');

-- 4b) Ria Boss (JB-26-0513 / B_Zahl_2026-111e): CHF 54.00 auf 1312 (24.–), 1316 (15.–), 1317 (15.–) splitten
UPDATE public.accounting_journal
SET konto_soll   = '1312',
    betrag       = 24.00,
    beschreibung = 'Zahlungseingang JB-26-0513 (Ria Boss): Kostenübernahme Verein – 50m AG Dez liegend',
    updated_at   = now()
WHERE jahr = 2026
  AND beleg_nr = 'B_Zahl_2026-111e'
  AND konto_soll = '1317'
  AND betrag = 54.00;

INSERT INTO public.accounting_journal (jahr, datum, beleg_nr, beschreibung, konto_soll, konto_haben, betrag, typ, buchungstyp)
SELECT 2026,
       '2026-12-21',
       'B_Zahl_2026-111f',
       'Zahlungseingang JB-26-0513 (Ria Boss): Kostenübernahme Verein – 50m Verbandsschiessen',
       '1316',
       '1020',
       15.00,
       'Bank-Split',
       'TRANSIT'
WHERE NOT EXISTS (
  SELECT 1
  FROM public.accounting_journal
  WHERE jahr = 2026
    AND UPPER(BTRIM(beleg_nr)) = 'B_ZAHL_2026-111F'
);

INSERT INTO public.accounting_journal (jahr, datum, beleg_nr, beschreibung, konto_soll, konto_haben, betrag, typ, buchungstyp)
SELECT 2026,
       '2026-12-21',
       'B_Zahl_2026-111g',
       'Zahlungseingang JB-26-0513 (Ria Boss): Kostenübernahme Verein – 50m Vereinsschiessen',
       '1317',
       '1020',
       15.00,
       'Bank-Split',
       'TRANSIT'
WHERE NOT EXISTS (
  SELECT 1
  FROM public.accounting_journal
  WHERE jahr = 2026
    AND UPPER(BTRIM(beleg_nr)) = 'B_ZAHL_2026-111G'
);

COMMIT;
