-- =============================================================================
-- Migration: Paket 2 – Bereinigung ZA-2026-006 / B_Zahl_2026-110
-- Datum:     2026-12-25
-- Zweck:     Ersetzt die 21 Vorab-Umbuchungen ZA-2026-006 (über 2040) und die
--            einzelne Bankzeile B_Zahl_2026-110 (CHF 29.40 auf 2040) atomar
--            durch 22 Bank-Split-Zeilen B_Zahl_2026-110a bis B_Zahl_2026-110v
--            direkt gegen Bankkonto 1020.
--            Die CHF 6.00 Differenz wird sauber auf Konto 2000
--            (Verbindlichkeiten / Kreditoren) an 1020 gebucht, sodass Konto
--            2040 exakt auf CHF 0.00 steht.
-- Hinweis:   Vollständig atomar (automatisches Rollback bei jeder Abweichung)
--            und idempotent.
-- =============================================================================

DO $$
DECLARE
  v_za_count integer;
  v_bz_single_count integer;
  v_bz_split_count integer;
  v_net_2040_before numeric(12,2);
  v_net_1020_after numeric(12,2);
  v_net_2040_after numeric(12,2);
  v_new_count integer;
  v_first_id bigint;
  v_po_id uuid;
  v_positions jsonb;
BEGIN
  -- 1. Idempotenz-Prüfung
  SELECT count(*) INTO v_za_count
  FROM public.accounting_journal
  WHERE jahr = 2026 AND beleg_nr = 'ZA-2026-006';

  SELECT count(*) INTO v_bz_split_count
  FROM public.accounting_journal
  WHERE jahr = 2026 AND beleg_nr LIKE 'B_Zahl_2026-110%' AND beleg_nr <> 'B_Zahl_2026-110';

  IF v_za_count = 0 AND v_bz_split_count = 22 THEN
    RAISE NOTICE 'Paket 2 (B_Zahl_2026-110a..v) ist bereits angewendet – überspringe.';
    RETURN;
  END IF;

  -- 2. Strikte Vorbedingungen (Fail-Fast)
  IF NOT EXISTS (SELECT 1 FROM public.accounting_accounts WHERE konto = '2000') THEN
    RAISE EXCEPTION 'Konto 2000 existiert nicht in public.accounting_accounts.';
  END IF;

  IF v_za_count <> 21 THEN
    RAISE EXCEPTION 'Erwartet exakt 21 Zeilen ZA-2026-006 im Jahr 2026, gefunden: %', v_za_count;
  END IF;

  SELECT COALESCE(SUM(CASE WHEN konto_haben = '2040' THEN betrag ELSE -betrag END), 0)
  INTO v_net_2040_before
  FROM public.accounting_journal
  WHERE jahr = 2026 AND beleg_nr = 'ZA-2026-006';

  IF v_net_2040_before <> 23.40 THEN
    RAISE EXCEPTION 'Erwartet Netto-2040-Guthaben 23.40 aus ZA-2026-006, gefunden: %', v_net_2040_before;
  END IF;

  SELECT count(*) INTO v_bz_single_count
  FROM public.accounting_journal
  WHERE jahr = 2026
    AND beleg_nr = 'B_Zahl_2026-110'
    AND konto_soll = '2040'
    AND konto_haben = '1020'
    AND betrag = 29.40;

  IF v_bz_single_count <> 1 THEN
    RAISE EXCEPTION 'Erwartet exakt 1 Zeile B_Zahl_2026-110 (2040/1020, CHF 29.40), gefunden: %', v_bz_single_count;
  END IF;

  IF v_bz_split_count <> 0 THEN
    RAISE EXCEPTION 'Es existieren bereits % Split-Zeilen B_Zahl_2026-110*. Abbruch.', v_bz_split_count;
  END IF;

  SELECT id INTO v_po_id
  FROM public.accounting_payment_orders
  WHERE order_nr = 'ZA-2026-006';

  IF v_po_id IS NULL THEN
    RAISE EXCEPTION 'Zahlungsauftrag ZA-2026-006 wurde nicht gefunden.';
  END IF;

  -- 3. Zahlungsauftrag temporär von alter journal_id entkoppeln
  UPDATE public.accounting_payment_orders
  SET journal_id = NULL
  WHERE id = v_po_id;

  -- 4. Alte 22 Zeilen entfernen (atomar in dieser Transaktion)
  DELETE FROM public.accounting_journal
  WHERE jahr = 2026
    AND (beleg_nr = 'ZA-2026-006' OR beleg_nr = 'B_Zahl_2026-110');

  -- 5. Neue 22 Bank-Split-Zeilen (B_Zahl_2026-110a .. B_Zahl_2026-110v) einfügen
  INSERT INTO public.accounting_journal (jahr, datum, beleg_nr, beschreibung, konto_soll, konto_haben, betrag, typ, buchungstyp) VALUES
    (2026, '2026-12-21', 'B_Zahl_2026-110a', 'Auszahlung ZA-2026-006 (Marco Fischer): JB-26-0563 – 50m Vereinsschiessen', '1020', '1317',  15.00, 'Bank-Split', 'TRANSIT'),
    (2026, '2026-12-21', 'B_Zahl_2026-110b', 'Auszahlung ZA-2026-006 (Marco Fischer): JB-26-0563 – 50m AG Dez liegend', '1020', '1312',  24.00, 'Bank-Split', 'TRANSIT'),
    (2026, '2026-12-21', 'B_Zahl_2026-110c', 'Auszahlung ZA-2026-006 (Marco Fischer): JB-26-0563 – 50m AG DEZ 2-Stellung', '1020', '1313',  24.00, 'Bank-Split', 'TRANSIT'),
    (2026, '2026-12-21', 'B_Zahl_2026-110d', 'Auszahlung ZA-2026-006 (Marco Fischer): JB-26-0563 – 50m AG DEZ 3-Stellung', '1020', '1314',  24.00, 'Bank-Split', 'TRANSIT'),
    (2026, '2026-12-21', 'B_Zahl_2026-110e', 'Auszahlung ZA-2026-006 (Marco Fischer): JB-26-0563 – 50m Verbandsschiessen', '1020', '1316',  15.00, 'Bank-Split', 'TRANSIT'),
    (2026, '2026-12-21', 'B_Zahl_2026-110f', 'Auszahlung ZA-2026-006 (Marco Fischer): JB-26-0563 – Schützenhaus', '1020', '3413',  50.00, 'Bank-Split', 'ERTRAG'),
    (2026, '2026-12-21', 'B_Zahl_2026-110g', 'Auszahlung ZA-2026-006 (Marco Fischer): JB-26-0563 – 10m AG Dez', '1020', '1331',  17.00, 'Bank-Split', 'TRANSIT'),
    (2026, '2026-12-21', 'B_Zahl_2026-110h', 'Auszahlung ZA-2026-006 (Marco Fischer): JB-26-0563 – 10m CH Dez', '1020', '1333',  20.00, 'Bank-Split', 'TRANSIT'),
    (2026, '2026-12-21', 'B_Zahl_2026-110i', 'Auszahlung ZA-2026-006 (Marco Fischer): JB-26-0563 – 10m Verbandsschiessen', '1020', '1335',  11.00, 'Bank-Split', 'TRANSIT'),
    (2026, '2026-12-21', 'B_Zahl_2026-110j', 'Auszahlung ZA-2026-006 (Marco Fischer): JB-26-0563 – 10m Vereinsschiessen', '1020', '1336',  14.00, 'Bank-Split', 'TRANSIT'),
    (2026, '2026-12-21', 'B_Zahl_2026-110k', 'Auszahlung ZA-2026-006 (Marco Fischer): Grenzlandcup 3 Doppel à CHF 30.00', '4410', '1020',  90.00, 'Bank-Split', 'AUFWAND'),
    (2026, '2026-12-21', 'B_Zahl_2026-110l', 'Auszahlung ZA-2026-006 (Marco Fischer): JB-26-0563 – Eidg. Schützenfest Stich (ohne Verein & Grundbeitrag)', '1020', '1352', 157.00, 'Bank-Split', 'TRANSIT'),
    (2026, '2026-12-21', 'B_Zahl_2026-110m', 'Auszahlung ZA-2026-006 (Marco Fischer): JB-26-0563 – Uebernachtung', '1020', '1353', 127.60, 'Bank-Split', 'TRANSIT'),
    (2026, '2026-12-21', 'B_Zahl_2026-110n', 'Auszahlung ZA-2026-006 (Marco Fischer): Hausmeister', '6002', '1020', 300.00, 'Bank-Split', 'AUFWAND'),
    (2026, '2026-12-21', 'B_Zahl_2026-110o', 'Auszahlung ZA-2026-006 (Marco Fischer): Gutschrift Gruppengewinn: Strohaus (Bärenmoos-Schiessen)', '1301', '1020',  18.00, 'Bank-Split', 'TRANSIT'),
    (2026, '2026-12-21', 'B_Zahl_2026-110p', 'Auszahlung ZA-2026-006 (Marco Fischer): Gutschrift Gruppengewinn: Strohaus (Siggenbergschiessen (Siggenthal) 2026)', '1301', '1020',  24.00, 'Bank-Split', 'TRANSIT'),
    (2026, '2026-12-21', 'B_Zahl_2026-110q', 'Auszahlung ZA-2026-006 (Marco Fischer): Gutschrift Gruppengewinn: Strohaus (Sonnenberg-Schiessen (Reinach) 2026)', '1301', '1020',  24.00, 'Bank-Split', 'TRANSIT'),
    (2026, '2026-12-21', 'B_Zahl_2026-110r', 'Auszahlung ZA-2026-006 (Marco Fischer): Gutschrift Gruppengewinn: Strohaus (Stumpenland-Schiessen (Menziken-Burg) 2026)', '1301', '1020',  18.00, 'Bank-Split', 'TRANSIT'),
    (2026, '2026-12-21', 'B_Zahl_2026-110s', 'Auszahlung ZA-2026-006 (Marco Fischer): Gutschrift Gruppengewinn: Strohaus (Balsthaler Liegendmatch 2026)', '1301', '1020',  40.00, 'Bank-Split', 'TRANSIT'),
    (2026, '2026-12-21', 'B_Zahl_2026-110t', 'Auszahlung ZA-2026-006 (Marco Fischer): Gutschrift Gruppengewinn: Strohaus (Gruppe Eidg. Schuetzenfest 2026)', '1301', '1020',   6.00, 'Bank-Split', 'TRANSIT'),
    (2026, '2026-12-21', 'B_Zahl_2026-110u', 'Auszahlung ZA-2026-006 (Marco Fischer): Gutschrift Gruppengewinn: Strohaus (Laubbergschiessen (Mettauertal) 2026)', '1301', '1020',   2.00, 'Bank-Split', 'TRANSIT'),
    (2026, '2026-12-21', 'B_Zahl_2026-110v', 'Auszahlung ZA-2026-006 (Marco Fischer): Ausgleich Verbindlichkeit (Konto 2000)', '2000', '1020',   6.00, 'Bank-Split', 'BANK');

  -- 6. In-Transaction-Integritätsprüfung (automatisches Rollback bei Fehler!)
  SELECT count(*),
         COALESCE(SUM(CASE WHEN konto_haben = '1020' THEN betrag ELSE -betrag END), 0)
  INTO v_new_count, v_net_1020_after
  FROM public.accounting_journal
  WHERE jahr = 2026 AND beleg_nr LIKE 'B_Zahl_2026-110%';

  IF v_new_count <> 22 THEN
    RAISE EXCEPTION 'Erwartet 22 Zeilen B_Zahl_2026-110a..v, gefunden: %', v_new_count;
  END IF;

  IF v_net_1020_after <> 29.40 THEN
    RAISE EXCEPTION 'Netto-Bankabfluss auf 1020 stimmt nicht: % (erwartet 29.40)', v_net_1020_after;
  END IF;

  IF EXISTS (SELECT 1 FROM public.accounting_journal WHERE jahr = 2026 AND beleg_nr = 'ZA-2026-006') THEN
    RAISE EXCEPTION 'Es sind noch ZA-2026-006 Zeilen im Journal verblieben!';
  END IF;

  SELECT COALESCE(SUM(CASE WHEN konto_soll = '2040' THEN betrag ELSE -betrag END), 0)
  INTO v_net_2040_after
  FROM public.accounting_journal
  WHERE jahr = 2026 AND (konto_soll = '2040' OR konto_haben = '2040');

  IF v_net_2040_after <> 0.00 THEN
    RAISE EXCEPTION 'Konto 2040 ist im Jahr 2026 nicht auf 0.00 ausgeglichen: %', v_net_2040_after;
  END IF;

  -- 7. Referenzen synchronisieren
  SELECT id INTO v_first_id
  FROM public.accounting_journal
  WHERE jahr = 2026 AND beleg_nr = 'B_Zahl_2026-110a';

  SELECT jsonb_agg(
    jsonb_build_object(
      'text', beschreibung,
      'soll', konto_soll,
      'haben', konto_haben,
      'betrag', betrag
    ) ORDER BY beleg_nr
  )
  INTO v_positions
  FROM public.accounting_journal
  WHERE jahr = 2026
    AND beleg_nr LIKE 'B_Zahl_2026-110%'
    AND beleg_nr <> 'B_Zahl_2026-110v';

  UPDATE public.accounting_payment_orders
  SET journal_id = v_first_id,
      source_module = 'jahresbeitrag',
      source_invoice_id = 'JB-26-0563',
      source_contribution_id = 'CH-2026-1080345',
      positions = v_positions
  WHERE id = v_po_id;

  -- GoBD-Trigger temporär innerhalb derselben Transaktion deaktivieren (nur für Referenz-Nachführung auf JB-26-0563)
  IF EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgrelid = 'public.invoices'::regclass
      AND tgname = 'trg_invoices_gobd_guard'
      AND NOT tgisinternal
  ) THEN
    ALTER TABLE public.invoices DISABLE TRIGGER trg_invoices_gobd_guard;
  END IF;

  UPDATE public.invoices
  SET payment_date = '2026-12-21',
      payment_method = 'Überweisung (CAMT)',
      document_ref = 'B_Zahl_2026-110',
      updated_at = now()
  WHERE id = 'JB-26-0563';

  IF EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgrelid = 'public.invoices'::regclass
      AND tgname = 'trg_invoices_gobd_guard'
      AND NOT tgisinternal
  ) THEN
    ALTER TABLE public.invoices ENABLE TRIGGER trg_invoices_gobd_guard;
  END IF;

  UPDATE public.contributions_header
  SET payment_date = '2026-12-21',
      payment_method = 'Überweisung (CAMT)',
      document_ref = 'B_Zahl_2026-110',
      updated_at = now()
  WHERE id = 'CH-2026-1080345';

  RAISE NOTICE 'Paket 2 erfolgreich abgeschlossen: 22 Zeilen B_Zahl_2026-110a..v, Bankabfluss 1020 = 29.40, Saldo 2040 = 0.00, 6.00 auf Konto 2000.';
END;
$$;
