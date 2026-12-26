-- ==============================================================================
-- Migration: 20261226_reconcile_2025_opening_and_closing_balance.sql
-- Zweck: Abstimmung der Eröffnungs- & Abschlussdaten 2025 auf die offiziellen
--        PDF-Abschlüsse per 31.12.2024 und 31.12.2025:
--   1. Konto 2000 (Kreditoren): Eröffnungssaldo 01.01.2025 von 12.00 auf 251.65
--      (gemäss Bilanz 31.12.2024, Konto 241 Kreditoren 2 -> 63'326.85 = 63'326.85).
--   2. Journal 2025 (BEL-2025-001): Verrechnung der abgebauten 2024er-Guthaben
--      Soll 2000 an Haben 3410 über CHF 239.65 (251.65 - 12.00).
--   3. Abschlussbuchung id = 215 (2810 an 9200): Betrag von 12'795.22 auf den
--      offiziellen Jahresverlust 2025 von CHF 12'547.57 korrigieren.
-- Ergebnis:
--   - Eröffnungsbilanz 01.01.2025: 63'326.85 = 63'326.85 (0.00 Diff)
--   - Bilanz 31.12.2025:           50'539.63 = 50'539.63 (0.00 Diff)
--   - 2810 per 31.12.2025:         50'527.63 (exakt 63'075.20 - 12'547.57)
--   - Bilanz 2026 (aktuell):       55'091.91 = 55'091.91 (0.00 Diff)
-- ==============================================================================

BEGIN;

DO $$
DECLARE
  v_acc_updated integer := 0;
  v_jnl_inserted integer := 0;
  v_close_updated integer := 0;
BEGIN
  -- 1. Eröffnungssaldo Konto 2000 auf Stand Bilanz 31.12.2024 korrigieren
  UPDATE public.accounting_accounts
    SET eroeffnungssaldo = 251.65,
        updated_at = now()
    WHERE konto = '2000'
      AND eroeffnungssaldo = 12.00;
  GET DIAGNOSTICS v_acc_updated = ROW_COUNT;

  -- Transaktionslokales Token nur für diese freigegebene historische 2025-Abstimmung
  PERFORM set_config('app.accounting_closing_rpc', '1', true);

  -- 2. Fehlende Verrechnung der 2024er-Mitgliederguthaben nachbuchen (2000 -> 3410)
  IF NOT EXISTS (
    SELECT 1
    FROM public.accounting_journal
    WHERE jahr = 2025
      AND upper(btrim(beleg_nr)) = 'BEL-2025-001'
  ) THEN
    INSERT INTO public.accounting_journal (
      jahr, datum, beleg_nr, beschreibung,
      konto_soll, konto_haben, betrag, typ, buchungstyp
    ) VALUES (
      2025,
      DATE '2025-12-31',
      'BEL-2025-001',
      'Verrechnung Kreditoren 2024 (Guthaben Mitglieder auswärtige Schiessen) gemäss Abschluss 2025',
      '2000',
      '3410',
      239.65,
      'Umbuchung',
      'ERTRAG'
    );
    v_jnl_inserted := 1;
  END IF;

  -- 3. Abschlussbuchung id = 215 auf offiziellen Jahresverlust 2025 (CHF 12'547.57) abstimmen
  UPDATE public.accounting_journal
    SET betrag = 12547.57,
        updated_at = now()
    WHERE id = 215
      AND jahr = 2025
      AND beleg_nr = 'Abschluss'
      AND konto_soll = '2810'
      AND konto_haben = '9200'
      AND betrag = 12795.22;
  GET DIAGNOSTICS v_close_updated = ROW_COUNT;

  PERFORM set_config('app.accounting_closing_rpc', '', true);

  RAISE NOTICE '2025 reconciliation done: acc_2000_updated=%, bel_2025_001_inserted=%, id_215_updated=%',
    v_acc_updated, v_jnl_inserted, v_close_updated;
END $$;

COMMIT;
