-- =============================================================================
-- Migration: Paket 1 – Zahlungsaufträge, Stornoschutz & atomare Belegnummern
-- Datum:     2026-12-25
-- Hinweis:   Rein additiv & 100 % rückwärtskompatibel.
--            Bestehende Buchungen in accounting_journal (inkl. ZA-2026-006 /
--            B_Zahl_2026-110) und bestehende accounting_payment_orders bleiben
--            vollständig unangetastet.
-- =============================================================================

-- 1. Additive Referenz- & Stornierungs-Spalten auf accounting_payment_orders
ALTER TABLE public.accounting_payment_orders
  ADD COLUMN IF NOT EXISTS source_module VARCHAR(30),
  ADD COLUMN IF NOT EXISTS source_invoice_id VARCHAR(50),
  ADD COLUMN IF NOT EXISTS source_contribution_id VARCHAR(50),
  ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS cancel_reason TEXT,
  ADD COLUMN IF NOT EXISTS reversal_journal_id BIGINT REFERENCES public.accounting_journal(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_acc_pay_orders_source_invoice
  ON public.accounting_payment_orders (source_invoice_id)
  WHERE source_invoice_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_acc_pay_orders_source_contrib
  ON public.accounting_payment_orders (source_contribution_id)
  WHERE source_contribution_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_acc_pay_orders_reversal_journal
  ON public.accounting_payment_orders (reversal_journal_id)
  WHERE reversal_journal_id IS NOT NULL;

-- 2. DB-Löschschutz für bereits ausgeführte Zahlungsaufträge (Ergänzung #1)
CREATE OR REPLACE FUNCTION public.fn_prevent_delete_executed_payment_order()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.status = 'ausgefuehrt' THEN
    RAISE EXCEPTION 'Ausgeführte Zahlungsaufträge (%) dürfen nicht gelöscht werden. Bitte Stornierungsprozess mit Gegenbuchung verwenden.', OLD.order_nr
      USING ERRCODE = 'P0001';
  END IF;
  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_delete_executed_payment_order ON public.accounting_payment_orders;
CREATE TRIGGER trg_prevent_delete_executed_payment_order
  BEFORE DELETE ON public.accounting_payment_orders
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_prevent_delete_executed_payment_order();

-- 3. Atomare Belegnummern-Sequenztabelle (Ergänzung #3)
CREATE TABLE IF NOT EXISTS public.accounting_beleg_sequences (
  jahr INTEGER NOT NULL,
  prefix VARCHAR(30) NOT NULL,
  last_seq INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (jahr, prefix)
);

ALTER TABLE public.accounting_beleg_sequences ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.accounting_beleg_sequences FROM PUBLIC;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.accounting_beleg_sequences TO authenticated;

DROP POLICY IF EXISTS accounting_beleg_sequences_rbac_select ON public.accounting_beleg_sequences;
CREATE POLICY accounting_beleg_sequences_rbac_select
  ON public.accounting_beleg_sequences
  FOR SELECT
  TO authenticated
  USING ((SELECT public.rbac_allows(ARRAY[
    'buchhaltung.view'::text, 'buchhaltung.manage'::text,
    'jahresbeitrag.view'::text, 'jahresbeitrag.manage'::text,
    'rechnungen.view'::text, 'rechnungen.manage'::text
  ])));

DROP POLICY IF EXISTS accounting_beleg_sequences_rbac_write ON public.accounting_beleg_sequences;
CREATE POLICY accounting_beleg_sequences_rbac_write
  ON public.accounting_beleg_sequences
  FOR ALL
  TO authenticated
  USING ((SELECT public.rbac_allows(ARRAY[
    'buchhaltung.manage'::text,
    'jahresbeitrag.manage'::text,
    'rechnungen.manage'::text
  ])))
  WITH CHECK ((SELECT public.rbac_allows(ARRAY[
    'buchhaltung.manage'::text,
    'jahresbeitrag.manage'::text,
    'rechnungen.manage'::text
  ])));

-- 4. UNIQUE-Constraints / Indizes zur Absicherung bei parallelen Buchungen
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'accounting_payment_orders_order_nr_key'
      AND conrelid = 'public.accounting_payment_orders'::regclass
  ) THEN
    ALTER TABLE public.accounting_payment_orders
      ADD CONSTRAINT accounting_payment_orders_order_nr_key UNIQUE (order_nr);
  END IF;
END;
$$;

-- Partieller UNIQUE-Index auf accounting_journal:
-- Schützt alle kanonischen Belegreihen (B_Zahl_, B_Wirt_, B_Spar_, Kasse_, BEL-, GUT-, STO-),
-- ohne historische Paket-2-Einträge (ZA-2026-006) anzutasten.
CREATE UNIQUE INDEX IF NOT EXISTS uq_accounting_journal_jahr_beleg_nr
  ON public.accounting_journal (jahr, upper(btrim(beleg_nr)))
  WHERE btrim(beleg_nr) <> '' AND beleg_nr NOT ILIKE 'ZA-%';

-- 5. Interne Normalisierungs- & Live-Max-Ermittlungsfunktion
CREATE OR REPLACE FUNCTION public.fn_resolve_beleg_prefix_meta(
  p_jahr INTEGER,
  p_prefix TEXT,
  OUT out_prefix TEXT,
  OUT out_delimiter TEXT,
  OUT out_live_max INTEGER
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_raw TEXT := btrim(COALESCE(p_prefix, ''));
  v_clean TEXT := regexp_replace(v_raw, '[-_]+$', '');
  v_upper TEXT := upper(v_clean);
  v_regex TEXT;
BEGIN
  IF v_upper = '' THEN
    v_upper := 'BEL';
  END IF;

  IF v_upper = 'ZA' THEN
    out_prefix := 'ZA-';
    out_delimiter := '-';
    SELECT COALESCE(MAX((substring(upper(btrim(order_nr)) FROM '^ZA-' || p_jahr::text || '-([0-9]+)$'))::integer), 0)
      INTO out_live_max
      FROM public.accounting_payment_orders
      WHERE upper(btrim(order_nr)) ~ ('^ZA-' || p_jahr::text || '-[0-9]+$');
    RETURN;
  ELSIF v_upper = 'B_ZAHL' THEN
    out_prefix := 'B_Zahl_';
    out_delimiter := '_';
    v_regex := '^B_ZAHL_' || p_jahr::text || '-([0-9]+)';
  ELSIF v_upper = 'B_WIRT' THEN
    out_prefix := 'B_Wirt_';
    out_delimiter := '_';
    v_regex := '^B_WIRT_' || p_jahr::text || '-([0-9]+)';
  ELSIF v_upper IN ('B_SPAR', 'B_GENO') THEN
    out_prefix := 'B_Spar_';
    out_delimiter := '_';
    v_regex := '^B_(?:SPAR|GENO)_' || p_jahr::text || '-([0-9]+)';
  ELSIF v_upper = 'KASSE' THEN
    out_prefix := 'Kasse_';
    out_delimiter := '_';
    v_regex := '^KASSE_' || p_jahr::text || '-([0-9]+)';
  ELSIF v_upper = 'STO' THEN
    out_prefix := 'STO-';
    out_delimiter := '-';
    v_regex := '^STO-' || p_jahr::text || '-([0-9]+)';
  ELSIF v_upper = 'GUT' THEN
    out_prefix := 'GUT-';
    out_delimiter := '-';
    v_regex := '^GUT-' || p_jahr::text || '-([0-9]+)';
  ELSIF v_upper = 'BEL' THEN
    out_prefix := 'BEL-';
    out_delimiter := '-';
    v_regex := '^BEL-' || p_jahr::text || '-([0-9]+)';
  ELSE
    out_prefix := v_clean || '-';
    out_delimiter := '-';
    v_regex := '^' || regexp_replace(v_upper, '([.^$*+?()\[\]{}|\\])', '\\\1', 'g') || '-' || p_jahr::text || '-([0-9]+)';
  END IF;

  SELECT COALESCE(MAX((substring(upper(btrim(beleg_nr)) FROM v_regex))::integer), 0)
    INTO out_live_max
    FROM public.accounting_journal
    WHERE jahr = p_jahr
      AND upper(btrim(beleg_nr)) ~ v_regex;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_resolve_beleg_prefix_meta(INTEGER, TEXT) FROM PUBLIC;

-- 6. Atomare RPC für einzelne Belegnummer
CREATE OR REPLACE FUNCTION public.fn_next_accounting_beleg_nr(
  p_jahr INTEGER,
  p_prefix TEXT
)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_jahr INTEGER := COALESCE(p_jahr, EXTRACT(YEAR FROM CURRENT_DATE)::integer);
  v_prefix TEXT;
  v_delimiter TEXT;
  v_live_max INTEGER;
  v_seq INTEGER;
BEGIN
  IF NOT public.rbac_allows(ARRAY[
    'buchhaltung.manage'::text,
    'jahresbeitrag.manage'::text,
    'rechnungen.manage'::text
  ]) THEN
    RAISE EXCEPTION 'Keine Berechtigung für Belegnummernvergabe';
  END IF;

  SELECT out_prefix, out_delimiter, out_live_max
    INTO v_prefix, v_delimiter, v_live_max
    FROM public.fn_resolve_beleg_prefix_meta(v_jahr, p_prefix);

  INSERT INTO public.accounting_beleg_sequences (jahr, prefix, last_seq, updated_at)
  VALUES (v_jahr, v_prefix, v_live_max + 1, now())
  ON CONFLICT (jahr, prefix) DO UPDATE
    SET last_seq = GREATEST(public.accounting_beleg_sequences.last_seq, v_live_max) + 1,
        updated_at = now()
  RETURNING last_seq INTO v_seq;

  RETURN regexp_replace(v_prefix, '[-_]+$', '') || v_delimiter || v_jahr::text || '-' || lpad(v_seq::text, 3, '0');
END;
$$;

-- 7. Atomare Batch-RPC für mehrere aufeinanderfolgende Belegnummern (z. B. bhBankBookAll)
CREATE OR REPLACE FUNCTION public.fn_reserve_accounting_beleg_nrs(
  p_jahr INTEGER,
  p_prefix TEXT,
  p_count INTEGER
)
RETURNS TEXT[]
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_jahr INTEGER := COALESCE(p_jahr, EXTRACT(YEAR FROM CURRENT_DATE)::integer);
  v_count INTEGER := GREATEST(COALESCE(p_count, 0), 0);
  v_prefix TEXT;
  v_delimiter TEXT;
  v_live_max INTEGER;
  v_end_seq INTEGER;
  v_start_seq INTEGER;
  v_base_prefix TEXT;
  v_result TEXT[] := ARRAY[]::TEXT[];
  i INTEGER;
BEGIN
  IF NOT public.rbac_allows(ARRAY[
    'buchhaltung.manage'::text,
    'jahresbeitrag.manage'::text,
    'rechnungen.manage'::text
  ]) THEN
    RAISE EXCEPTION 'Keine Berechtigung für Belegnummernvergabe';
  END IF;

  IF v_count = 0 THEN
    RETURN v_result;
  END IF;

  IF v_count > 5000 THEN
    RAISE EXCEPTION 'Zu viele Belegnummern auf einmal angefordert (% > 5000)', v_count;
  END IF;

  SELECT out_prefix, out_delimiter, out_live_max
    INTO v_prefix, v_delimiter, v_live_max
    FROM public.fn_resolve_beleg_prefix_meta(v_jahr, p_prefix);

  INSERT INTO public.accounting_beleg_sequences (jahr, prefix, last_seq, updated_at)
  VALUES (v_jahr, v_prefix, v_live_max + v_count, now())
  ON CONFLICT (jahr, prefix) DO UPDATE
    SET last_seq = GREATEST(public.accounting_beleg_sequences.last_seq, v_live_max) + v_count,
        updated_at = now()
  RETURNING last_seq INTO v_end_seq;

  v_start_seq := v_end_seq - v_count + 1;
  v_base_prefix := regexp_replace(v_prefix, '[-_]+$', '');

  FOR i IN v_start_seq..v_end_seq LOOP
    v_result := array_append(v_result, v_base_prefix || v_delimiter || v_jahr::text || '-' || lpad(i::text, 3, '0'));
  END LOOP;

  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_next_accounting_beleg_nr(INTEGER, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.fn_reserve_accounting_beleg_nrs(INTEGER, TEXT, INTEGER) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_next_accounting_beleg_nr(INTEGER, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fn_reserve_accounting_beleg_nrs(INTEGER, TEXT, INTEGER) TO authenticated;
