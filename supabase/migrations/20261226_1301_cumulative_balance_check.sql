-- ==============================================================================
-- Migration: 20261226_1301_cumulative_balance_check.sql
-- Korrektur für Jahresübergänge (2026 -> 2027+):
--   - public.check_accounting_year_closed(p_year) berechnet den 1301-Saldo
--     analog zur Bilanz (bhCalculateBalancesForYear) kumuliert über
--     eroeffnungssaldo + alle Buchungen mit jahr <= p_year.
--   - v_total_entries bleibt jahresbezogen (WHERE jahr = p_year).
--   - v_is_closed nutzt weiterhin public._is_accounting_year_closed(p_year).
-- ==============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION public.check_accounting_year_closed(p_year integer)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'auth', 'pg_temp'
AS $function$
DECLARE
  v_total_entries integer := 0;
  v_is_closed boolean := false;
  v_opening_1301 numeric := 0;
  v_saldo_1301 numeric := 0;
BEGIN
  IF NOT (
    public.rbac_allows(ARRAY[
      'jahresmeisterschaft.view',
      'jahresmeisterschaft.manage',
      'resultate.manage',
      'endschiessen.manage',
      'jahresbeitrag.view',
      'jahresbeitrag.manage',
      'buchhaltung.view',
      'buchhaltung.manage'
    ])
    OR auth.has_role('admin'::public.app_role)
  ) THEN
    RAISE EXCEPTION 'Keine Berechtigung zum Pruefen des Buchhaltungs-Abschlussstatus.'
      USING ERRCODE = '42501';
  END IF;

  IF p_year IS NULL OR p_year < 2000 OR p_year > 2100 THEN
    RAISE EXCEPTION 'INVALID_YEAR: Ungueltiges Jahr "%".', p_year
      USING ERRCODE = '22023';
  END IF;

  v_is_closed := public._is_accounting_year_closed(p_year);

  SELECT COUNT(*)::integer
  INTO v_total_entries
  FROM public.accounting_journal
  WHERE jahr = p_year;

  SELECT COALESCE(eroeffnungssaldo, 0)
  INTO v_opening_1301
  FROM public.accounting_accounts
  WHERE konto = '1301';

  v_opening_1301 := COALESCE(v_opening_1301, 0);

  SELECT v_opening_1301 + COALESCE(
    SUM(CASE WHEN konto_soll = '1301' THEN betrag ELSE 0 END)
    - SUM(CASE WHEN konto_haben = '1301' THEN betrag ELSE 0 END),
    0
  )
  INTO v_saldo_1301
  FROM public.accounting_journal
  WHERE jahr <= p_year
    AND (konto_soll = '1301' OR konto_haben = '1301');

  RETURN jsonb_build_object(
    'year', p_year,
    'is_closed', v_is_closed,
    'has_journal_entries', (v_total_entries > 0),
    'has_closing_entry', v_is_closed,
    'has_open_1301', (ABS(v_saldo_1301) >= 0.01)
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.check_accounting_year_closed(integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.check_accounting_year_closed(integer) TO authenticated;

COMMIT;
