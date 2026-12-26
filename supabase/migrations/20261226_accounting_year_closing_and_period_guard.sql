-- ==============================================================================
-- Migration: 20261226_accounting_year_closing_and_period_guard.sql
-- Inhalt:
--   1. Protokoll- & Statustabelle public.accounting_year_closings (inkl. RLS,
--      Read-Only für authenticated, Mutationen ausschliesslich via RPC)
--   2. Serverseitige KMU-Hilfsfunktionen:
--      - public._calc_accounting_year_net_income(p_year)
--      - public._calc_account_balance_as_of_year(p_konto, p_year)
--        (stichtagsgenau per 31.12.p_year: WHERE j.jahr <= p_year!)
--      - public._is_accounting_year_closed(p_year)
--        (accounting_year_closings als primäre Quelle + Legacy-Fallback 2025)
--   3. Geführte Abschluss- & Wiederöffnungs-RPCs (SECURITY DEFINER):
--      - public.preview_accounting_year_close(p_year)
--      - public.close_accounting_year(p_year, p_expected_net_income, p_acknowledge_warnings, p_note)
--      - public.reopen_accounting_year(p_year, p_reason) (nur admin, Storno STO-YYYY-xxx)
--   4. Fail-Closed Periodenschutz-Trigger (kein Bypass für service_role / season_unlock_windows):
--      - public.accounting_journal (vollständig gesperrt, ausser closing-RPC-Token)
--      - public.accounting_payment_orders (differenziert: Folgejahr-Abwicklung erlaubt)
--      - public.accounting_budgets (vollständig gesperrt für abgeschlossenes Jahr)
-- ==============================================================================

BEGIN;

-- ------------------------------------------------------------------------------
-- 1. Tabelle public.accounting_year_closings
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.accounting_year_closings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  jahr integer NOT NULL CHECK (jahr BETWEEN 2000 AND 2100),
  status character varying(20) NOT NULL CHECK (status IN ('closed', 'reopened')),
  total_rev numeric(12,2) NOT NULL DEFAULT 0.00,
  total_exp numeric(12,2) NOT NULL DEFAULT 0.00,
  net_income numeric(12,2) NOT NULL DEFAULT 0.00,
  closing_journal_id bigint REFERENCES public.accounting_journal(id) ON DELETE RESTRICT,
  reversal_journal_id bigint REFERENCES public.accounting_journal(id) ON DELETE RESTRICT,
  closed_by uuid,
  closed_email text,
  closed_at timestamptz NOT NULL DEFAULT now(),
  closing_note text,
  checklist_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  reopened_by uuid,
  reopened_email text,
  reopened_at timestamptz,
  reopen_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_accounting_year_closings_active
  ON public.accounting_year_closings (jahr)
  WHERE status = 'closed';

CREATE INDEX IF NOT EXISTS idx_accounting_year_closings_jahr_created
  ON public.accounting_year_closings (jahr, closed_at DESC);

DROP TRIGGER IF EXISTS trg_acc_year_closings_updated_at ON public.accounting_year_closings;
CREATE TRIGGER trg_acc_year_closings_updated_at
  BEFORE UPDATE ON public.accounting_year_closings
  FOR EACH ROW
  EXECUTE FUNCTION public.update_accounting_timestamp();

ALTER TABLE public.accounting_year_closings ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.accounting_year_closings FROM PUBLIC;
GRANT SELECT ON TABLE public.accounting_year_closings TO authenticated;

DROP POLICY IF EXISTS accounting_year_closings_rbac_select ON public.accounting_year_closings;
CREATE POLICY accounting_year_closings_rbac_select
  ON public.accounting_year_closings
  FOR SELECT
  TO authenticated
  USING (
    (SELECT public.rbac_allows(ARRAY['buchhaltung.view'::text, 'buchhaltung.manage'::text]))
    OR auth.has_role('admin'::public.app_role)
  );

-- ------------------------------------------------------------------------------
-- 2a. Serverseitige KMU-Erfolgsberechnung (exakte Parität zu bhGetNetIncomeForYear)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._calc_accounting_year_net_income(p_year integer)
RETURNS TABLE(
  total_rev numeric,
  total_exp numeric,
  net_income numeric,
  entry_count integer
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'auth', 'pg_temp'
AS $function$
BEGIN
  IF p_year IS NULL OR p_year < 2000 OR p_year > 2100 THEN
    RAISE EXCEPTION 'INVALID_YEAR: Ungueltiges Jahr "%".', p_year
      USING ERRCODE = '22023';
  END IF;

  RETURN QUERY
  WITH acc_classified AS (
    SELECT
      a.konto,
      CASE
        WHEN lower(btrim(COALESCE(a.klasse, ''))) LIKE 'akt%' OR btrim(COALESCE(a.klasse, '')) = '1' THEN 'Aktiven'
        WHEN lower(btrim(COALESCE(a.klasse, ''))) LIKE 'pas%' OR btrim(COALESCE(a.klasse, '')) = '2' THEN 'Passiven'
        WHEN lower(btrim(COALESCE(a.klasse, ''))) LIKE 'ert%' OR btrim(COALESCE(a.klasse, '')) = '3' THEN 'Ertrag'
        WHEN lower(btrim(COALESCE(a.klasse, ''))) LIKE 'auf%' OR btrim(COALESCE(a.klasse, '')) IN ('4', '5', '6', '7') THEN 'Aufwand'
        WHEN lower(btrim(COALESCE(a.klasse, ''))) LIKE 'abs%' OR btrim(COALESCE(a.klasse, '')) = '9' THEN 'Abschluss'
        WHEN btrim(COALESCE(a.klasse, '')) = '8' OR a.konto LIKE '8%' THEN
          CASE
            WHEN lower(COALESCE(a.bezeichnung, '')) LIKE '%ertrag%'
              OR a.konto LIKE '81%'
              OR a.konto LIKE '857%'
            THEN 'Ertrag'
            ELSE 'Aufwand'
          END
        WHEN left(a.konto, 1) = '1' THEN 'Aktiven'
        WHEN left(a.konto, 1) = '2' THEN 'Passiven'
        WHEN left(a.konto, 1) = '3' THEN 'Ertrag'
        WHEN left(a.konto, 1) IN ('4', '5', '6', '7', '8') THEN 'Aufwand'
        WHEN left(a.konto, 1) = '9' THEN 'Abschluss'
        ELSE 'Unbekannt'
      END AS main_cat
    FROM public.accounting_accounts a
  ),
  agg AS (
    SELECT
      COUNT(j.id)::integer AS cnt,
      ROUND(COALESCE(SUM(
        (CASE WHEN ah.main_cat = 'Ertrag' THEN j.betrag ELSE 0 END)
        - (CASE WHEN asoll.main_cat = 'Ertrag' THEN j.betrag ELSE 0 END)
      ), 0), 2) AS rev,
      ROUND(COALESCE(SUM(
        (CASE WHEN asoll.main_cat = 'Aufwand' THEN j.betrag ELSE 0 END)
        - (CASE WHEN ah.main_cat = 'Aufwand' THEN j.betrag ELSE 0 END)
      ), 0), 2) AS exp
    FROM public.accounting_journal j
    LEFT JOIN acc_classified asoll ON asoll.konto = btrim(COALESCE(j.konto_soll, ''))
    LEFT JOIN acc_classified ah ON ah.konto = btrim(COALESCE(j.konto_haben, ''))
    WHERE j.jahr = p_year
  )
  SELECT
    agg.rev,
    agg.exp,
    ROUND(agg.rev - agg.exp, 2),
    agg.cnt
  FROM agg;
END;
$function$;

REVOKE ALL ON FUNCTION public._calc_accounting_year_net_income(integer) FROM PUBLIC;

-- ------------------------------------------------------------------------------
-- 2b. Stichtagsgenauer Kontosaldo per 31.12.p_year (WHERE j.jahr <= p_year!)
--     Buchungen aus Folgejahren (j.jahr > p_year) werden strikt ausgeschlossen.
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._calc_account_balance_as_of_year(
  p_konto text,
  p_year integer
)
RETURNS numeric
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'auth', 'pg_temp'
AS $function$
DECLARE
  v_konto text := btrim(COALESCE(p_konto, ''));
  v_opening numeric := 0;
  v_klasse text := '';
  v_bez text := '';
  v_main_cat text;
  v_delta numeric := 0;
BEGIN
  IF p_year IS NULL OR p_year < 2000 OR p_year > 2100 THEN
    RAISE EXCEPTION 'INVALID_YEAR: Ungueltiges Jahr "%".', p_year
      USING ERRCODE = '22023';
  END IF;

  IF v_konto = '' THEN
    RETURN 0.00;
  END IF;

  SELECT COALESCE(a.eroeffnungssaldo, 0), COALESCE(a.klasse, ''), COALESCE(a.bezeichnung, '')
    INTO v_opening, v_klasse, v_bez
    FROM public.accounting_accounts a
    WHERE btrim(a.konto) = v_konto;

  IF NOT FOUND THEN
    RETURN 0.00;
  END IF;

  v_main_cat := CASE
    WHEN lower(btrim(v_klasse)) LIKE 'akt%' OR btrim(v_klasse) = '1' THEN 'Aktiven'
    WHEN lower(btrim(v_klasse)) LIKE 'pas%' OR btrim(v_klasse) = '2' THEN 'Passiven'
    WHEN lower(btrim(v_klasse)) LIKE 'ert%' OR btrim(v_klasse) = '3' THEN 'Ertrag'
    WHEN lower(btrim(v_klasse)) LIKE 'auf%' OR btrim(v_klasse) IN ('4', '5', '6', '7') THEN 'Aufwand'
    WHEN lower(btrim(v_klasse)) LIKE 'abs%' OR btrim(v_klasse) = '9' THEN 'Abschluss'
    WHEN btrim(v_klasse) = '8' OR v_konto LIKE '8%' THEN
      CASE WHEN lower(v_bez) LIKE '%ertrag%' OR v_konto LIKE '81%' OR v_konto LIKE '857%' THEN 'Ertrag' ELSE 'Aufwand' END
    WHEN left(v_konto, 1) = '1' THEN 'Aktiven'
    WHEN left(v_konto, 1) = '2' THEN 'Passiven'
    WHEN left(v_konto, 1) = '3' THEN 'Ertrag'
    WHEN left(v_konto, 1) IN ('4', '5', '6', '7', '8') THEN 'Aufwand'
    ELSE 'Unbekannt'
  END;

  IF v_main_cat IN ('Aktiven', 'Aufwand') THEN
    SELECT COALESCE(SUM(
      (CASE WHEN btrim(COALESCE(j.konto_soll, '')) = v_konto THEN j.betrag ELSE 0 END)
      - (CASE WHEN btrim(COALESCE(j.konto_haben, '')) = v_konto THEN j.betrag ELSE 0 END)
    ), 0)
      INTO v_delta
      FROM public.accounting_journal j
      WHERE j.jahr <= p_year
        AND (btrim(COALESCE(j.konto_soll, '')) = v_konto OR btrim(COALESCE(j.konto_haben, '')) = v_konto);
  ELSE
    SELECT COALESCE(SUM(
      (CASE WHEN btrim(COALESCE(j.konto_haben, '')) = v_konto THEN j.betrag ELSE 0 END)
      - (CASE WHEN btrim(COALESCE(j.konto_soll, '')) = v_konto THEN j.betrag ELSE 0 END)
    ), 0)
      INTO v_delta
      FROM public.accounting_journal j
      WHERE j.jahr <= p_year
        AND (btrim(COALESCE(j.konto_soll, '')) = v_konto OR btrim(COALESCE(j.konto_haben, '')) = v_konto);
  END IF;

  RETURN ROUND(COALESCE(v_opening, 0) + COALESCE(v_delta, 0), 2);
END;
$function$;

REVOKE ALL ON FUNCTION public._calc_account_balance_as_of_year(text, integer) FROM PUBLIC;

-- ------------------------------------------------------------------------------
-- 2c. Zentrale Abschlussprüfung (primär accounting_year_closings + Legacy-Fallback)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._is_accounting_year_closed(p_year integer)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'auth', 'pg_temp'
AS $function$
DECLARE
  v_latest_status text;
  v_closing_entries integer := 0;
  v_net_closing numeric := 0;
  v_has_zero_closing boolean := false;
BEGIN
  IF p_year IS NULL OR p_year < 2000 OR p_year > 2100 THEN
    RETURN false;
  END IF;

  -- Primärquelle: Protokolltabelle accounting_year_closings (deckt auch 0.00 & Wiederöffnung ab)
  SELECT c.status
    INTO v_latest_status
    FROM public.accounting_year_closings c
    WHERE c.jahr = p_year
    ORDER BY c.closed_at DESC, c.created_at DESC, c.id DESC
    LIMIT 1;

  IF FOUND THEN
    RETURN (v_latest_status = 'closed');
  END IF;

  -- Legacy-Fallback für historische Jahre ohne Protokolleintrag (z. B. 2025 id = 215)
  SELECT
    COUNT(*) FILTER (
      WHERE (konto_soll = '9200' AND konto_haben IN ('2810', '2970', '2979'))
         OR (konto_haben = '9200' AND konto_soll IN ('2810', '2970', '2979'))
    )::integer,
    COALESCE(SUM(
      CASE
        WHEN konto_soll = '9200' AND konto_haben IN ('2810', '2970', '2979') THEN betrag
        WHEN konto_haben = '9200' AND konto_soll IN ('2810', '2970', '2979') THEN -betrag
        ELSE 0
      END
    ), 0),
    BOOL_OR(
      ((konto_soll = '9200' AND konto_haben IN ('2810', '2970', '2979'))
        OR (konto_haben = '9200' AND konto_soll IN ('2810', '2970', '2979')))
      AND betrag = 0
      AND beleg_nr ILIKE 'Abschluss%'
    )
    INTO v_closing_entries, v_net_closing, v_has_zero_closing
    FROM public.accounting_journal
    WHERE jahr = p_year;

  RETURN (v_closing_entries > 0 AND (ABS(v_net_closing) >= 0.01 OR COALESCE(v_has_zero_closing, false)));
END;
$function$;

REVOKE ALL ON FUNCTION public._is_accounting_year_closed(integer) FROM PUBLIC;

-- ------------------------------------------------------------------------------
-- 3a. RPC: preview_accounting_year_close(p_year)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.preview_accounting_year_close(p_year integer)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'auth', 'pg_temp'
AS $function$
DECLARE
  v_is_closed boolean := false;
  v_has_protocol boolean := false;
  v_can_reopen boolean := false;
  v_total_rev numeric := 0.00;
  v_total_exp numeric := 0.00;
  v_net_income numeric := 0.00;
  v_entry_count integer := 0;
  v_incomplete_count integer := 0;
  v_saldo_1090 numeric := 0.00;
  v_saldo_1099 numeric := 0.00;
  v_saldo_1301 numeric := 0.00;
  v_saldo_2040 numeric := 0.00;
  v_open_po_count integer := 0;
  v_open_po_sum numeric := 0.00;
  v_open_po_list jsonb := '[]'::jsonb;
  v_open_gc_count integer := 0;
  v_prior_yr integer;
  v_prior_rev numeric;
  v_prior_exp numeric;
  v_prior_net numeric;
  v_prior_cnt integer;
  v_prior_booked numeric;
  v_prior_diff numeric;
  v_unclosed_priors jsonb := '[]'::jsonb;
  v_prior_diffs jsonb := '[]'::jsonb;
  v_blockers jsonb := '[]'::jsonb;
  v_warnings jsonb := '[]'::jsonb;
  v_infos jsonb := '[]'::jsonb;
  v_ok_items jsonb := '[]'::jsonb;
  v_beleg_nr text;
  v_suffix integer := 2;
  v_booking_preview jsonb;
  v_history jsonb := '[]'::jsonb;
  v_legacy_closing jsonb := NULL;
BEGIN
  IF auth.uid() IS NULL THEN
    IF session_user NOT IN ('postgres', 'supabase_admin') THEN
      RAISE EXCEPTION 'Nicht authentifiziert: Abschlussvorschau erfordert eine gueltige Anmeldung.'
        USING ERRCODE = '42501';
    END IF;
  ELSIF NOT (
    public.rbac_allows(ARRAY['buchhaltung.view', 'buchhaltung.manage'])
    OR auth.has_role('admin'::public.app_role)
  ) THEN
    RAISE EXCEPTION 'Keine Berechtigung zum Einsehen des Jahresabschlusses.'
      USING ERRCODE = '42501';
  END IF;

  IF p_year IS NULL OR p_year < 2000 OR p_year > 2100 THEN
    RAISE EXCEPTION 'INVALID_YEAR: Ungueltiges Jahr "%".', p_year
      USING ERRCODE = '22023';
  END IF;

  v_is_closed := public._is_accounting_year_closed(p_year);
  v_has_protocol := EXISTS (
    SELECT 1 FROM public.accounting_year_closings WHERE jahr = p_year
  );
  v_can_reopen := v_is_closed AND EXISTS (
    SELECT 1 FROM public.accounting_year_closings WHERE jahr = p_year AND status = 'closed'
  );

  SELECT r.total_rev, r.total_exp, r.net_income, r.entry_count
    INTO v_total_rev, v_total_exp, v_net_income, v_entry_count
    FROM public._calc_accounting_year_net_income(p_year) r;

  SELECT COUNT(*)::integer
    INTO v_incomplete_count
    FROM public.accounting_journal
    WHERE jahr = p_year
      AND (btrim(COALESCE(konto_soll, '')) = '' OR btrim(COALESCE(konto_haben, '')) = '');

  -- Stichtagsgenaue Kontensalden per 31.12.p_year (Folgejahre bleiben unberücksichtigt!)
  v_saldo_1090 := public._calc_account_balance_as_of_year('1090', p_year);
  v_saldo_1099 := public._calc_account_balance_as_of_year('1099', p_year);
  v_saldo_1301 := public._calc_account_balance_as_of_year('1301', p_year);
  v_saldo_2040 := public._calc_account_balance_as_of_year('2040', p_year);

  -- Vorjahre prüfen (offen vs. abgeschlossen mit historischer Restdifferenz wie 2025 +8.00)
  FOR v_prior_yr IN
    SELECT DISTINCT j.jahr
    FROM public.accounting_journal j
    WHERE j.jahr < p_year
    ORDER BY j.jahr ASC
  LOOP
    IF NOT public._is_accounting_year_closed(v_prior_yr) THEN
      v_unclosed_priors := v_unclosed_priors || to_jsonb(v_prior_yr);
    ELSE
      SELECT r.total_rev, r.total_exp, r.net_income, r.entry_count
        INTO v_prior_rev, v_prior_exp, v_prior_net, v_prior_cnt
        FROM public._calc_accounting_year_net_income(v_prior_yr) r;

      SELECT COALESCE(SUM(
        CASE
          WHEN konto_soll LIKE '9%' AND (konto_haben LIKE '28%' OR konto_haben LIKE '29%') THEN betrag
          WHEN (konto_soll LIKE '28%' OR konto_soll LIKE '29%') AND konto_haben LIKE '9%' THEN -betrag
          ELSE 0
        END
      ), 0)
        INTO v_prior_booked
        FROM public.accounting_journal
        WHERE jahr = v_prior_yr;

      v_prior_diff := ROUND(v_prior_net - v_prior_booked, 2);
      IF ABS(v_prior_diff) >= 0.01 THEN
        v_prior_diffs := v_prior_diffs || jsonb_build_object(
          'year', v_prior_yr,
          'net_income', v_prior_net,
          'booked_result', ROUND(v_prior_booked, 2),
          'diff', v_prior_diff
        );
      END IF;
    END IF;
  END LOOP;

  -- Offene/exportierte Zahlungsaufträge im Zieljahr
  SELECT
    COUNT(*)::integer,
    COALESCE(SUM(po.betrag), 0)::numeric(12,2),
    COALESCE(jsonb_agg(
      jsonb_build_object(
        'order_nr', po.order_nr,
        'datum', po.datum,
        'status', po.status,
        'betrag', po.betrag,
        'recipient_name', po.recipient_name
      ) ORDER BY po.order_nr
    ), '[]'::jsonb)
    INTO v_open_po_count, v_open_po_sum, v_open_po_list
    FROM public.accounting_payment_orders po
    WHERE po.jahr = p_year
      AND po.status IN ('pendent', 'exportiert');

  -- Nicht abgewickelte Schützengewinne (group_competitions) im Zieljahr
  SELECT COUNT(*)::integer
    INTO v_open_gc_count
    FROM public.group_competitions gc
    WHERE gc.jahr = p_year
      AND gc.status <> 'abgeschlossen';

  -- --- BLOCKER ---
  IF v_is_closed THEN
    v_blockers := v_blockers || jsonb_build_object(
      'code', 'ALREADY_CLOSED',
      'title', 'Geschäftsjahr bereits abgeschlossen',
      'detail', format('Das Buchhaltungsjahr %s ist bereits abgeschlossen und schreibgeschützt.', p_year),
      'amount', NULL,
      'action_hint', NULL
    );
  END IF;

  IF v_entry_count = 0 THEN
    v_blockers := v_blockers || jsonb_build_object(
      'code', 'NO_ENTRIES',
      'title', 'Keine Buchungen vorhanden',
      'detail', format('Im Jahr %s existieren noch keine Journalbuchungen. Ein leerer Abschluss wird verhindert.', p_year),
      'amount', NULL,
      'action_hint', NULL
    );
  ELSE
    v_ok_items := v_ok_items || jsonb_build_object(
      'code', 'HAS_ENTRIES',
      'title', 'Journalbuchungen vorhanden',
      'detail', format('%s Buchungssätze im Geschäftsjahr %s erfasst.', v_entry_count, p_year),
      'amount', NULL,
      'action_hint', NULL
    );
  END IF;

  IF v_incomplete_count > 0 THEN
    v_blockers := v_blockers || jsonb_build_object(
      'code', 'INCOMPLETE_ENTRIES',
      'title', 'Unvollständige Buchungssätze',
      'detail', format('%s Buchung(en) in %s haben kein Soll- oder Haben-Konto.', v_incomplete_count, p_year),
      'amount', NULL,
      'action_hint', 'journal_incomplete'
    );
  ELSE
    v_ok_items := v_ok_items || jsonb_build_object(
      'code', 'NO_INCOMPLETE_ENTRIES',
      'title', 'Alle Buchungen vollständig kontiert',
      'detail', 'Kein Eintrag mit leerem Soll- oder Haben-Konto.',
      'amount', NULL,
      'action_hint', NULL
    );
  END IF;

  IF ABS(v_saldo_1090) >= 0.01 THEN
    v_blockers := v_blockers || jsonb_build_object(
      'code', 'OPEN_1090',
      'title', format('Klärungskonto 1090 nicht saldiert (per 31.12.%s)', p_year),
      'detail', format('Auf Konto 1090 (noch abzuklärende Bankzahlungen) besteht per 31.12.%s ein offener Saldo. Bitte kläre alle Posten vor dem Abschluss.', p_year),
      'amount', v_saldo_1090,
      'action_hint', 'journal_1090'
    );
  ELSE
    v_ok_items := v_ok_items || jsonb_build_object(
      'code', 'CLEAN_1090',
      'title', format('Klärungskonto 1090 saldiert (per 31.12.%s)', p_year),
      'detail', 'Saldo per Stichtag beträgt exakt CHF 0.00.',
      'amount', 0.00,
      'action_hint', NULL
    );
  END IF;

  -- --- WARNUNGEN (quittierungspflichtig) ---
  IF jsonb_array_length(v_unclosed_priors) > 0 THEN
    v_warnings := v_warnings || jsonb_build_object(
      'code', 'UNCLOSED_PRIOR_YEAR',
      'title', 'Offenes Vorjahr ohne Abschlussbuchung',
      'detail', format('Folgende Vorjahre sind noch nicht abgeschlossen: %s. Idealerweise schliesst du zuerst das Vorjahr ab.',
        (SELECT string_agg(val, ', ') FROM jsonb_array_elements_text(v_unclosed_priors) AS val)),
      'amount', NULL,
      'action_hint', NULL
    );
  END IF;

  IF ABS(v_saldo_1099) >= 0.01 THEN
    v_warnings := v_warnings || jsonb_build_object(
      'code', 'OPEN_1099',
      'title', format('Geldtransit 1099 offen (per 31.12.%s)', p_year),
      'detail', format('Auf Konto 1099 besteht per 31.12.%s ein Saldo. Das ist bei Überträgen über Silvester (Valuta im Januar) zulässig – bitte prüfe, ob es sich um einen echten Jahreswechsel-Transit handelt.', p_year),
      'amount', v_saldo_1099,
      'action_hint', 'konto_1099'
    );
  ELSE
    v_ok_items := v_ok_items || jsonb_build_object(
      'code', 'CLEAN_1099',
      'title', format('Geldtransit 1099 saldiert (per 31.12.%s)', p_year),
      'detail', 'Saldo per Stichtag beträgt exakt CHF 0.00.',
      'amount', 0.00,
      'action_hint', NULL
    );
  END IF;

  IF v_open_po_count > 0 THEN
    v_warnings := v_warnings || jsonb_build_object(
      'code', 'OPEN_PAYMENT_ORDERS',
      'title', format('%s offene(r) Zahlungsauftrag/-aufträge', v_open_po_count),
      'detail', format('Im Jahr %s sind noch %s Zahlungsauftrag/-aufträge im Status pendent/exportiert. Falls die Bankausführung erst im Folgejahr erfolgt, bleibt der spätere CAMT-Abgleich möglich.', p_year, v_open_po_count),
      'amount', v_open_po_sum,
      'action_hint', 'payment_orders'
    );
  ELSE
    v_ok_items := v_ok_items || jsonb_build_object(
      'code', 'NO_OPEN_PAYMENT_ORDERS',
      'title', 'Keine offenen Zahlungsaufträge',
      'detail', format('Alle Zahlungsaufträge in %s sind abgeschlossen oder storniert.', p_year),
      'amount', 0.00,
      'action_hint', NULL
    );
  END IF;

  IF v_open_gc_count > 0 THEN
    v_warnings := v_warnings || jsonb_build_object(
      'code', 'OPEN_GROUP_COMPETITIONS',
      'title', format('%s nicht abgeschlossene(r) Schützengewinn(e)', v_open_gc_count),
      'detail', format('In %s sind noch %s Anlass-/Gruppengewinn-Datensätze nicht abgeschlossen. Nach dem Jahresabschluss greift automatisch der DB-Schreibschutz.', p_year, v_open_gc_count),
      'amount', NULL,
      'action_hint', 'group_competitions'
    );
  ELSE
    v_ok_items := v_ok_items || jsonb_build_object(
      'code', 'ALL_GROUP_COMPETITIONS_DONE',
      'title', 'Alle Schützengewinne abgeschlossen',
      'detail', format('Keine offenen Gruppengewinn-Anlässe in %s.', p_year),
      'amount', NULL,
      'action_hint', NULL
    );
  END IF;

  IF NOT v_is_closed AND CURRENT_DATE < make_date(p_year, 12, 31) THEN
    v_warnings := v_warnings || jsonb_build_object(
      'code', 'YEAR_NOT_ENDED',
      'title', 'Geschäftsjahr kalendarisch noch nicht beendet',
      'detail', format('Heute ist vor dem 31.12.%s. Bitte schliesse erst ab, wenn alle letzten Bankauszüge, Zinsen und Spesen verbucht sind.', p_year),
      'amount', NULL,
      'action_hint', NULL
    );
  END IF;

  -- --- INFOS / HINWEISE (nie blockierend) ---
  IF ABS(v_saldo_1301) >= 0.01 THEN
    v_infos := v_infos || jsonb_build_object(
      'code', 'CARRYOVER_1301',
      'title', format('Bilanzvortrag Konto 1301 (per 31.12.%s)', p_year),
      'detail', format('Schützengewinne (Transit) werden regulär in die Bilanz des Folgejahres vorgetragen.', p_year),
      'amount', v_saldo_1301,
      'action_hint', 'konto_1301'
    );
  ELSE
    v_ok_items := v_ok_items || jsonb_build_object(
      'code', 'CLEAN_1301',
      'title', format('Konto 1301 saldiert (per 31.12.%s)', p_year),
      'detail', 'Saldo per Stichtag beträgt exakt CHF 0.00.',
      'amount', 0.00,
      'action_hint', NULL
    );
  END IF;

  IF ABS(v_saldo_2040) >= 0.01 THEN
    v_infos := v_infos || jsonb_build_object(
      'code', 'CARRYOVER_2040',
      'title', format('Bilanzvortrag Konto 2040 (per 31.12.%s)', p_year),
      'detail', 'Mitgliederguthaben / Überzahlungen werden regulär in die Bilanz des Folgejahres vorgetragen.',
      'amount', v_saldo_2040,
      'action_hint', 'konto_2040'
    );
  ELSE
    v_ok_items := v_ok_items || jsonb_build_object(
      'code', 'CLEAN_2040',
      'title', format('Konto 2040 saldiert (per 31.12.%s)', p_year),
      'detail', 'Saldo per Stichtag beträgt exakt CHF 0.00.',
      'amount', 0.00,
      'action_hint', NULL
    );
  END IF;

  IF jsonb_array_length(v_prior_diffs) > 0 THEN
    v_infos := v_infos || jsonb_build_object(
      'code', 'PRIOR_YEAR_HISTORICAL_DIFF',
      'title', 'Historische Restdifferenz in abgeschlossenem Vorjahr',
      'detail', format('Ein bereits abgeschlossenes Vorjahr weist eine historische Migrationsdifferenz auf (%s). Diese wird unverändert beibehalten und blockiert den Abschluss %s nicht.',
        (SELECT string_agg(format('%s: %s CHF', (el->>'year'), to_char((el->>'diff')::numeric, 'FM999990.00')), ', ')
         FROM jsonb_array_elements(v_prior_diffs) el),
        p_year),
      'amount', NULL,
      'action_hint', NULL
    );
  END IF;

  -- Nächste eindeutige Belegnummer ('Abschluss', danach 'Abschluss-2', 'Abschluss-3', ...)
  IF NOT EXISTS (
    SELECT 1
    FROM public.accounting_journal
    WHERE jahr = p_year
      AND upper(btrim(beleg_nr)) = 'ABSCHLUSS'
  ) THEN
    v_beleg_nr := 'Abschluss';
  ELSE
    v_suffix := 2;
    WHILE EXISTS (
      SELECT 1
      FROM public.accounting_journal
      WHERE jahr = p_year
        AND upper(btrim(beleg_nr)) = 'ABSCHLUSS-' || v_suffix::text
    ) LOOP
      v_suffix := v_suffix + 1;
    END LOOP;
    v_beleg_nr := 'Abschluss-' || v_suffix::text;
  END IF;

  IF ABS(v_net_income) < 0.01 THEN
    v_booking_preview := jsonb_build_object(
      'datum', make_date(p_year, 12, 31),
      'beleg_nr', NULL,
      'konto_soll', NULL,
      'konto_haben', NULL,
      'betrag', 0.00,
      'beschreibung', format('Ausgeglichenes Jahresergebnis %s (keine 0-CHF-Journalbuchung)', p_year),
      'is_zero_result', true,
      'result_type', 'ausgeglichen'
    );
  ELSIF v_net_income > 0 THEN
    v_booking_preview := jsonb_build_object(
      'datum', make_date(p_year, 12, 31),
      'beleg_nr', v_beleg_nr,
      'konto_soll', '9200',
      'konto_haben', '2810',
      'betrag', ABS(v_net_income),
      'beschreibung', format('Jahresgewinn %s', p_year),
      'is_zero_result', false,
      'result_type', 'gewinn'
    );
  ELSE
    v_booking_preview := jsonb_build_object(
      'datum', make_date(p_year, 12, 31),
      'beleg_nr', v_beleg_nr,
      'konto_soll', '2810',
      'konto_haben', '9200',
      'betrag', ABS(v_net_income),
      'beschreibung', format('Jahresverlust %s', p_year),
      'is_zero_result', false,
      'result_type', 'verlust'
    );
  END IF;

  -- Abschluss-Historie (Protokolltabelle)
  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'id', c.id,
      'jahr', c.jahr,
      'status', c.status,
      'total_rev', c.total_rev,
      'total_exp', c.total_exp,
      'net_income', c.net_income,
      'closing_journal_id', c.closing_journal_id,
      'reversal_journal_id', c.reversal_journal_id,
      'closed_email', c.closed_email,
      'closed_at', c.closed_at,
      'closing_note', c.closing_note,
      'reopened_email', c.reopened_email,
      'reopened_at', c.reopened_at,
      'reopen_reason', c.reopen_reason
    ) ORDER BY c.closed_at DESC, c.created_at DESC, c.id DESC
  ), '[]'::jsonb)
    INTO v_history
    FROM public.accounting_year_closings c
    WHERE c.jahr = p_year;

  -- Legacy-Abschlussinfo (z. B. 2025 id = 215) für transparente Anzeige
  IF v_is_closed AND NOT v_has_protocol THEN
    SELECT jsonb_build_object(
      'id', j.id,
      'datum', j.datum,
      'beleg_nr', j.beleg_nr,
      'beschreibung', j.beschreibung,
      'konto_soll', j.konto_soll,
      'konto_haben', j.konto_haben,
      'betrag', j.betrag
    )
      INTO v_legacy_closing
      FROM public.accounting_journal j
      WHERE j.jahr = p_year
        AND (
          (j.konto_soll = '9200' AND j.konto_haben IN ('2810', '2970', '2979'))
          OR (j.konto_haben = '9200' AND j.konto_soll IN ('2810', '2970', '2979'))
        )
      ORDER BY j.id DESC
      LIMIT 1;
  END IF;

  RETURN jsonb_build_object(
    'year', p_year,
    'cutoff_date', make_date(p_year, 12, 31),
    'is_closed', v_is_closed,
    'has_protocol_record', v_has_protocol,
    'can_reopen', v_can_reopen,
    'total_rev', v_total_rev,
    'total_exp', v_total_exp,
    'net_income', v_net_income,
    'entry_count', v_entry_count,
    'incomplete_count', v_incomplete_count,
    'balances_as_of_cutoff', jsonb_build_object(
      '1090', v_saldo_1090,
      '1099', v_saldo_1099,
      '1301', v_saldo_1301,
      '2040', v_saldo_2040
    ),
    'open_payment_orders', v_open_po_list,
    'open_group_competitions_count', v_open_gc_count,
    'unclosed_prior_years', v_unclosed_priors,
    'prior_year_diffs', v_prior_diffs,
    'blockers', v_blockers,
    'warnings', v_warnings,
    'infos', v_infos,
    'ok_items', v_ok_items,
    'booking_preview', v_booking_preview,
    'legacy_closing', v_legacy_closing,
    'history', v_history
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.preview_accounting_year_close(integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.preview_accounting_year_close(integer) TO authenticated;

-- ------------------------------------------------------------------------------
-- 3b. RPC: close_accounting_year(...) (atomar, idempotent, advisory lock)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.close_accounting_year(
  p_year integer,
  p_expected_net_income numeric,
  p_acknowledge_warnings boolean DEFAULT false,
  p_note text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth', 'pg_temp'
AS $function$
DECLARE
  v_preview jsonb;
  v_net_income numeric;
  v_total_rev numeric;
  v_total_exp numeric;
  v_is_zero boolean;
  v_beleg_nr text;
  v_journal_id bigint := NULL;
  v_closing_id uuid;
  v_actor_uid uuid;
  v_actor_email text;
  v_snapshot jsonb;
BEGIN
  IF auth.uid() IS NULL THEN
    IF session_user NOT IN ('postgres', 'supabase_admin') THEN
      RAISE EXCEPTION 'Nicht authentifiziert: Jahresabschluss erfordert eine gueltige Anmeldung.'
        USING ERRCODE = '42501';
    END IF;
    v_actor_uid := NULL;
    v_actor_email := session_user;
  ELSE
    IF NOT (
      public.rbac_allows(ARRAY['buchhaltung.manage'])
      OR auth.has_role('admin'::public.app_role)
    ) THEN
      RAISE EXCEPTION 'Keine Berechtigung: Fuer den Jahresabschluss ist buchhaltung.manage oder admin erforderlich.'
        USING ERRCODE = '42501';
    END IF;
    v_actor_uid := auth.uid();
    SELECT u.email INTO v_actor_email FROM auth.users u WHERE u.id = v_actor_uid;
  END IF;

  IF p_year IS NULL OR p_year < 2000 OR p_year > 2100 THEN
    RAISE EXCEPTION 'INVALID_YEAR: Ungueltiges Jahr "%".', p_year
      USING ERRCODE = '22023';
  END IF;

  IF p_expected_net_income IS NULL THEN
    RAISE EXCEPTION 'INVALID_EXPECTED_RESULT: Erwartetes Jahresergebnis darf nicht leer sein.'
      USING ERRCODE = '22023';
  END IF;

  -- Serialisierung pro Buchhaltungsjahr gegen Race Conditions / Doppelklicks
  PERFORM pg_advisory_xact_lock(hashtext('accounting_year_close'), p_year);

  IF public._is_accounting_year_closed(p_year) THEN
    RAISE EXCEPTION 'ACCOUNTING_YEAR_ALREADY_CLOSED: Das Buchhaltungsjahr % ist bereits abgeschlossen.', p_year
      USING ERRCODE = 'P0001';
  END IF;

  -- Identische stichtagsgenaue Prüfung (j.jahr <= p_year)
  v_preview := public.preview_accounting_year_close(p_year);
  v_total_rev := (v_preview->>'total_rev')::numeric;
  v_total_exp := (v_preview->>'total_exp')::numeric;
  v_net_income := (v_preview->>'net_income')::numeric;

  -- Stale-UI-Schutz: Frontend-Erwartungswert muss centgenau übereinstimmen
  IF ABS(v_net_income - ROUND(p_expected_net_income, 2)) >= 0.01 THEN
    RAISE EXCEPTION 'STALE_NET_INCOME: Das berechnete Jahresergebnis (CHF %) weicht vom angezeigten Wert (CHF %) ab. Bitte lade die Vorschau neu.',
      to_char(v_net_income, 'FM999990.00'),
      to_char(ROUND(p_expected_net_income, 2), 'FM999990.00')
      USING ERRCODE = '40001';
  END IF;

  -- Harte Blocker serverseitig erzwingen
  IF jsonb_array_length(v_preview->'blockers') > 0 THEN
    RAISE EXCEPTION 'CLOSING_BLOCKED: Der Jahresabschluss % ist blockiert (%).',
      p_year,
      (SELECT string_agg(el->>'title', '; ') FROM jsonb_array_elements(v_preview->'blockers') el)
      USING ERRCODE = 'P0001';
  END IF;

  -- Warnungen erfordern explizite Bestätigung
  IF jsonb_array_length(v_preview->'warnings') > 0 AND COALESCE(p_acknowledge_warnings, false) IS NOT TRUE THEN
    RAISE EXCEPTION 'WARNINGS_NOT_ACKNOWLEDGED: Es bestehen offene Warnungen, die vor dem Abschluss bestaetigt werden muessen.'
      USING ERRCODE = 'P0001';
  END IF;

  v_is_zero := COALESCE((v_preview->'booking_preview'->>'is_zero_result')::boolean, false);
  v_beleg_nr := NULLIF(btrim(COALESCE(v_preview->'booking_preview'->>'beleg_nr', '')), '');

  IF NOT v_is_zero THEN
    PERFORM set_config('app.accounting_closing_rpc', '1', true);
    INSERT INTO public.accounting_journal (
      jahr, datum, beleg_nr, beschreibung,
      konto_soll, konto_haben, betrag, typ, buchungstyp
    ) VALUES (
      p_year,
      make_date(p_year, 12, 31),
      v_beleg_nr,
      CASE WHEN v_net_income > 0 THEN 'Jahresgewinn ' || p_year::text ELSE 'Jahresverlust ' || p_year::text END,
      CASE WHEN v_net_income > 0 THEN '9200' ELSE '2810' END,
      CASE WHEN v_net_income > 0 THEN '2810' ELSE '9200' END,
      ABS(v_net_income),
      'Umbuchung',
      'TRANSIT'
    )
    RETURNING id INTO v_journal_id;
    PERFORM set_config('app.accounting_closing_rpc', '', true);
  END IF;

  v_snapshot := v_preview - 'history';

  INSERT INTO public.accounting_year_closings (
    jahr, status, total_rev, total_exp, net_income,
    closing_journal_id, closed_by, closed_email, closed_at,
    closing_note, checklist_snapshot
  ) VALUES (
    p_year, 'closed', v_total_rev, v_total_exp, v_net_income,
    v_journal_id, v_actor_uid, v_actor_email, now(),
    NULLIF(btrim(COALESCE(p_note, '')), ''), v_snapshot
  )
  RETURNING id INTO v_closing_id;

  RETURN jsonb_build_object(
    'success', true,
    'closing_id', v_closing_id,
    'year', p_year,
    'total_rev', v_total_rev,
    'total_exp', v_total_exp,
    'net_income', v_net_income,
    'journal_id', v_journal_id,
    'beleg_nr', v_beleg_nr,
    'is_zero_result', v_is_zero
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.close_accounting_year(integer, numeric, boolean, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.close_accounting_year(integer, numeric, boolean, text) TO authenticated;

-- ------------------------------------------------------------------------------
-- 3c. RPC: reopen_accounting_year(p_year, p_reason) (strikt nur admin + Storno)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.reopen_accounting_year(
  p_year integer,
  p_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth', 'pg_temp'
AS $function$
DECLARE
  v_actor_uid uuid;
  v_actor_email text;
  v_reason text := btrim(COALESCE(p_reason, ''));
  v_closing public.accounting_year_closings;
  v_orig public.accounting_journal;
  v_prefix text;
  v_delimiter text;
  v_live_max integer;
  v_seq integer;
  v_sto_beleg text;
  v_rev_journal_id bigint := NULL;
BEGIN
  IF auth.uid() IS NULL THEN
    IF session_user NOT IN ('postgres', 'supabase_admin') THEN
      RAISE EXCEPTION 'Nicht authentifiziert: Wiedereroeffnung erfordert eine gueltige Anmeldung.'
        USING ERRCODE = '42501';
    END IF;
    v_actor_uid := NULL;
    v_actor_email := session_user;
  ELSE
    IF NOT auth.has_role('admin'::public.app_role) THEN
      RAISE EXCEPTION 'Keine Berechtigung: Nur Administratoren duerfen ein abgeschlossenes Buchhaltungsjahr wiederoeffnen.'
        USING ERRCODE = '42501';
    END IF;
    v_actor_uid := auth.uid();
    SELECT u.email INTO v_actor_email FROM auth.users u WHERE u.id = v_actor_uid;
  END IF;

  IF p_year IS NULL OR p_year < 2000 OR p_year > 2100 THEN
    RAISE EXCEPTION 'INVALID_YEAR: Ungueltiges Jahr "%".', p_year
      USING ERRCODE = '22023';
  END IF;

  IF length(v_reason) < 10 THEN
    RAISE EXCEPTION 'INVALID_REASON: Bitte gib eine Begruendung mit mindestens 10 Zeichen ein.'
      USING ERRCODE = '22023';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('accounting_year_close'), p_year);

  IF NOT public._is_accounting_year_closed(p_year) THEN
    RAISE EXCEPTION 'ACCOUNTING_YEAR_NOT_CLOSED: Das Buchhaltungsjahr % ist nicht abgeschlossen.', p_year
      USING ERRCODE = 'P0001';
  END IF;

  SELECT *
    INTO v_closing
    FROM public.accounting_year_closings
    WHERE jahr = p_year
      AND status = 'closed'
    FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'LEGACY_CLOSING_PROTECTED: Historische Abschlussbuchungen ohne Abschlussprotokoll (z. B. 2025) sind dauerhaft geschuetzt.'
      USING ERRCODE = '42501';
  END IF;

  IF v_closing.closing_journal_id IS NOT NULL THEN
    SELECT *
      INTO v_orig
      FROM public.accounting_journal
      WHERE id = v_closing.closing_journal_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'CLOSING_JOURNAL_MISSING: Die Abschlussbuchung (ID %) wurde nicht gefunden.', v_closing.closing_journal_id
        USING ERRCODE = 'P0002';
    END IF;

    -- Atomare Storno-Belegnummer STO-YYYY-xxx (umgeht auth-RBAC-Prüfung in fn_next_accounting_beleg_nr für postgres-Tests)
    SELECT out_prefix, out_delimiter, out_live_max
      INTO v_prefix, v_delimiter, v_live_max
      FROM public.fn_resolve_beleg_prefix_meta(p_year, 'STO-');

    INSERT INTO public.accounting_beleg_sequences (jahr, prefix, last_seq, updated_at)
    VALUES (p_year, v_prefix, v_live_max + 1, now())
    ON CONFLICT (jahr, prefix) DO UPDATE
      SET last_seq = GREATEST(public.accounting_beleg_sequences.last_seq, v_live_max) + 1,
          updated_at = now()
    RETURNING last_seq INTO v_seq;

    v_sto_beleg := regexp_replace(v_prefix, '[-_]+$', '') || v_delimiter || p_year::text || '-' || lpad(v_seq::text, 3, '0');

    PERFORM set_config('app.accounting_closing_rpc', '1', true);
    INSERT INTO public.accounting_journal (
      jahr, datum, beleg_nr, beschreibung,
      konto_soll, konto_haben, betrag, typ, buchungstyp
    ) VALUES (
      p_year,
      make_date(p_year, 12, 31),
      v_sto_beleg,
      left('Storno Jahresabschluss ' || p_year::text || ': ' || v_reason, 500),
      v_orig.konto_haben,
      v_orig.konto_soll,
      v_orig.betrag,
      'Umbuchung',
      'TRANSIT'
    )
    RETURNING id INTO v_rev_journal_id;
    PERFORM set_config('app.accounting_closing_rpc', '', true);
  END IF;

  UPDATE public.accounting_year_closings
    SET status = 'reopened',
        reversal_journal_id = v_rev_journal_id,
        reopened_by = v_actor_uid,
        reopened_email = v_actor_email,
        reopened_at = now(),
        reopen_reason = v_reason,
        updated_at = now()
    WHERE id = v_closing.id;

  RETURN jsonb_build_object(
    'success', true,
    'closing_id', v_closing.id,
    'year', p_year,
    'reversal_journal_id', v_rev_journal_id,
    'reversal_beleg_nr', v_sto_beleg,
    'reason', v_reason
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.reopen_accounting_year(integer, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.reopen_accounting_year(integer, text) TO authenticated;

-- ------------------------------------------------------------------------------
-- 4a. Fail-Closed Trigger auf public.accounting_journal
--     (KEIN Bypass für service_role oder season_unlock_windows!)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._trg_guard_accounting_journal_closed()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth', 'pg_temp'
AS $function$
BEGIN
  -- Einzige Ausnahme: kontrollierte Abschluss-/Storno-Buchung aus den RPCs
  IF COALESCE(current_setting('app.accounting_closing_rpc', true), '') = '1' THEN
    IF TG_OP = 'DELETE' THEN
      RETURN OLD;
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF public._is_accounting_year_closed(NEW.jahr) THEN
      RAISE EXCEPTION 'ACCOUNTING_YEAR_CLOSED: Das Buchhaltungsjahr % ist abgeschlossen. Neue Journalbuchungen sind gesperrt.', NEW.jahr
        USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  ELSIF TG_OP = 'UPDATE' THEN
    IF public._is_accounting_year_closed(OLD.jahr) THEN
      RAISE EXCEPTION 'ACCOUNTING_YEAR_CLOSED: Das Buchhaltungsjahr % ist abgeschlossen. Journalbuchungen sind schreibgeschuetzt.', OLD.jahr
        USING ERRCODE = '42501';
    END IF;
    IF NEW.jahr IS DISTINCT FROM OLD.jahr AND public._is_accounting_year_closed(NEW.jahr) THEN
      RAISE EXCEPTION 'ACCOUNTING_YEAR_CLOSED: Das Ziel-Buchhaltungsjahr % ist abgeschlossen. Buchungen duerfen nicht dorthin verschoben werden.', NEW.jahr
        USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  ELSIF TG_OP = 'DELETE' THEN
    IF public._is_accounting_year_closed(OLD.jahr) THEN
      RAISE EXCEPTION 'ACCOUNTING_YEAR_CLOSED: Das Buchhaltungsjahr % ist abgeschlossen. Journalbuchungen koennen nicht geloescht werden.', OLD.jahr
        USING ERRCODE = '42501';
    END IF;
    RETURN OLD;
  END IF;

  RETURN NULL;
END;
$function$;

DROP TRIGGER IF EXISTS trg_01_guard_accounting_journal_closed ON public.accounting_journal;
CREATE TRIGGER trg_01_guard_accounting_journal_closed
  BEFORE INSERT OR UPDATE OR DELETE ON public.accounting_journal
  FOR EACH ROW
  EXECUTE FUNCTION public._trg_guard_accounting_journal_closed();

-- ------------------------------------------------------------------------------
-- 4b. Differenzierter Fail-Closed Trigger auf public.accounting_payment_orders
--     (Folgejahr-CAMT-Abwicklung alter Aufträge bleibt gezielt möglich!)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._trg_guard_payment_orders_closed()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth', 'pg_temp'
AS $function$
DECLARE
  v_immutable_unchanged boolean;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF public._is_accounting_year_closed(NEW.jahr) THEN
      RAISE EXCEPTION 'ACCOUNTING_YEAR_CLOSED: Das Buchhaltungsjahr % ist abgeschlossen. Neue Zahlungsauftraege sind gesperrt.', NEW.jahr
        USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  ELSIF TG_OP = 'DELETE' THEN
    IF public._is_accounting_year_closed(OLD.jahr) THEN
      RAISE EXCEPTION 'ACCOUNTING_YEAR_CLOSED: Das Buchhaltungsjahr % ist abgeschlossen. Zahlungsauftraege koennen nicht geloescht werden.', OLD.jahr
        USING ERRCODE = '42501';
    END IF;
    RETURN OLD;
  ELSIF TG_OP = 'UPDATE' THEN
    IF NOT public._is_accounting_year_closed(OLD.jahr)
       AND NOT public._is_accounting_year_closed(NEW.jahr) THEN
      RETURN NEW;
    END IF;

    IF NEW.jahr IS DISTINCT FROM OLD.jahr THEN
      RAISE EXCEPTION 'ACCOUNTING_YEAR_CLOSED: Zahlungsauftraege aus dem abgeschlossenen Jahr % duerfen nicht in ein anderes Jahr verschoben werden.', OLD.jahr
        USING ERRCODE = '42501';
    END IF;

    v_immutable_unchanged :=
      NEW.order_nr IS NOT DISTINCT FROM OLD.order_nr
      AND NEW.datum IS NOT DISTINCT FROM OLD.datum
      AND NEW.execution_date IS NOT DISTINCT FROM OLD.execution_date
      AND NEW.member_pn IS NOT DISTINCT FROM OLD.member_pn
      AND NEW.recipient_name IS NOT DISTINCT FROM OLD.recipient_name
      AND NEW.recipient_street IS NOT DISTINCT FROM OLD.recipient_street
      AND NEW.recipient_zip IS NOT DISTINCT FROM OLD.recipient_zip
      AND NEW.recipient_city IS NOT DISTINCT FROM OLD.recipient_city
      AND NEW.recipient_iban IS NOT DISTINCT FROM OLD.recipient_iban
      AND NEW.betrag IS NOT DISTINCT FROM OLD.betrag
      AND NEW.konto_soll IS NOT DISTINCT FROM OLD.konto_soll
      AND NEW.konto_haben IS NOT DISTINCT FROM OLD.konto_haben
      AND NEW.beschreibung IS NOT DISTINCT FROM OLD.beschreibung
      AND NEW.positions IS NOT DISTINCT FROM OLD.positions
      AND NEW.source_module IS NOT DISTINCT FROM OLD.source_module
      AND NEW.source_invoice_id IS NOT DISTINCT FROM OLD.source_invoice_id
      AND NEW.source_contribution_id IS NOT DISTINCT FROM OLD.source_contribution_id;

    IF v_immutable_unchanged AND (
      (OLD.status IN ('pendent', 'exportiert') AND NEW.status IN ('pendent', 'exportiert', 'ausgefuehrt', 'storniert'))
      OR (OLD.status = 'ausgefuehrt' AND NEW.status = 'storniert' AND NEW.reversal_journal_id IS NOT NULL)
    ) THEN
      RETURN NEW;
    END IF;

    RAISE EXCEPTION 'ACCOUNTING_YEAR_CLOSED: Das Buchhaltungsjahr % ist abgeschlossen. Inhaltliche Aenderungen an Zahlungsauftraegen sind gesperrt (nur Folgejahr-Abwicklung erlaubt).', OLD.jahr
      USING ERRCODE = '42501';
  END IF;

  RETURN NULL;
END;
$function$;

DROP TRIGGER IF EXISTS trg_01_guard_payment_orders_closed ON public.accounting_payment_orders;
CREATE TRIGGER trg_01_guard_payment_orders_closed
  BEFORE INSERT OR UPDATE OR DELETE ON public.accounting_payment_orders
  FOR EACH ROW
  EXECUTE FUNCTION public._trg_guard_payment_orders_closed();

-- ------------------------------------------------------------------------------
-- 4c. Fail-Closed Trigger auf public.accounting_budgets
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._trg_guard_budgets_closed()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth', 'pg_temp'
AS $function$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF public._is_accounting_year_closed(NEW.jahr) THEN
      RAISE EXCEPTION 'ACCOUNTING_YEAR_CLOSED: Das Buchhaltungsjahr % ist abgeschlossen. Budgets koennen nicht mehr neu angelegt werden.', NEW.jahr
        USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  ELSIF TG_OP = 'UPDATE' THEN
    IF public._is_accounting_year_closed(OLD.jahr) THEN
      RAISE EXCEPTION 'ACCOUNTING_YEAR_CLOSED: Das Buchhaltungsjahr % ist abgeschlossen. Budgets sind schreibgeschuetzt.', OLD.jahr
        USING ERRCODE = '42501';
    END IF;
    IF NEW.jahr IS DISTINCT FROM OLD.jahr AND public._is_accounting_year_closed(NEW.jahr) THEN
      RAISE EXCEPTION 'ACCOUNTING_YEAR_CLOSED: Das Ziel-Buchhaltungsjahr % ist abgeschlossen. Budgets duerfen nicht dorthin verschoben werden.', NEW.jahr
        USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  ELSIF TG_OP = 'DELETE' THEN
    IF public._is_accounting_year_closed(OLD.jahr) THEN
      RAISE EXCEPTION 'ACCOUNTING_YEAR_CLOSED: Das Buchhaltungsjahr % ist abgeschlossen. Budgets koennen nicht geloescht werden.', OLD.jahr
        USING ERRCODE = '42501';
    END IF;
    RETURN OLD;
  END IF;

  RETURN NULL;
END;
$function$;

DROP TRIGGER IF EXISTS trg_01_guard_budgets_closed ON public.accounting_budgets;
CREATE TRIGGER trg_01_guard_budgets_closed
  BEFORE INSERT OR UPDATE OR DELETE ON public.accounting_budgets
  FOR EACH ROW
  EXECUTE FUNCTION public._trg_guard_budgets_closed();

COMMIT;
