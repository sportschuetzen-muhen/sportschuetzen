-- ==============================================================================
-- MIGRATION 20261231: Depot-Härtung (Pfand-Kasse / Konto 2030) & Stichtagslisten
-- 1. inventory_deposits.member_id: ON DELETE CASCADE -> RESTRICT (Historie bleibt erhalten)
-- 2. Tabelle inventory_deposit_snapshots: revisionssichere Stichtagslisten mit Namens-Snapshot
-- 3. RPC create_deposit_snapshot(date, text): erzeugt/ersetzt Stichtagsliste inkl. Abgleich Konto 2030
-- 4. pg_cron: automatische Stichtagsliste jeweils am 31.12. um 23:55
-- ==============================================================================

-- 1. FK auf RESTRICT umstellen
DO $$
DECLARE
  v_con text;
BEGIN
  FOR v_con IN
    SELECT c.conname
    FROM pg_constraint c
    JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)
    WHERE c.conrelid = 'public.inventory_deposits'::regclass
      AND c.contype = 'f'
      AND c.confrelid = 'public.members'::regclass
      AND a.attname = 'member_id'
  LOOP
    EXECUTE format('ALTER TABLE public.inventory_deposits DROP CONSTRAINT %I', v_con);
  END LOOP;

  ALTER TABLE public.inventory_deposits
    ADD CONSTRAINT inventory_deposits_member_id_fkey
    FOREIGN KEY (member_id) REFERENCES public.members(person_number) ON DELETE RESTRICT;
END $$;

-- 2. Tabelle für Stichtagslisten
CREATE TABLE IF NOT EXISTS public.inventory_deposit_snapshots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  stichtag DATE NOT NULL UNIQUE,
  source VARCHAR(20) NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'auto')),
  entry_count INTEGER NOT NULL DEFAULT 0,
  total_open NUMERIC(12,2) NOT NULL DEFAULT 0.00,          -- Summe aller offenen Depots
  total_unpaid NUMERIC(12,2) NOT NULL DEFAULT 0.00,        -- davon noch nicht bezahlt (offene Pfandrechnungen)
  total_received NUMERIC(12,2) NOT NULL DEFAULT 0.00,      -- davon tatsächlich erhalten
  balance_2030 NUMERIC(12,2) NOT NULL DEFAULT 0.00,        -- Saldo Konto 2030 per Stichtag (Passiven)
  diff_2030 NUMERIC(12,2) NOT NULL DEFAULT 0.00,           -- balance_2030 - total_received (Erwartung: 0.00)
  entries JSONB NOT NULL DEFAULT '[]'::jsonb,              -- Namens-Snapshot pro Depot
  created_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.inventory_deposit_snapshots IS
  'Revisionssichere Stichtagslisten der offenen Depots (Pfand-Kasse) inkl. Namens-Snapshot und Abgleich mit Konto 2030.';

ALTER TABLE public.inventory_deposit_snapshots ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS inventory_deposit_snapshots_select ON public.inventory_deposit_snapshots;
CREATE POLICY inventory_deposit_snapshots_select
  ON public.inventory_deposit_snapshots
  FOR SELECT
  TO authenticated
  USING (
    (SELECT public.rbac_allows(ARRAY['inventar.view', 'inventar.manage', 'buchhaltung.view', 'buchhaltung.manage']))
    OR auth.has_role('admin'::public.app_role)
  );
-- Schreibzugriff ausschliesslich über die SECURITY-DEFINER-RPC (keine INSERT/UPDATE/DELETE-Policies).

-- 3. RPC: Stichtagsliste erzeugen / ersetzen
CREATE OR REPLACE FUNCTION public.create_deposit_snapshot(
  p_stichtag date DEFAULT CURRENT_DATE,
  p_source text DEFAULT 'manual'
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth', 'pg_temp'
AS $function$
DECLARE
  v_id uuid;
  v_entries jsonb;
  v_count integer;
  v_total numeric(12,2);
  v_unpaid numeric(12,2);
  v_received numeric(12,2);
  v_balance numeric(12,2);
  v_opening numeric(12,2);
  v_haben numeric(12,2);
  v_soll numeric(12,2);
  v_source text := CASE WHEN p_source = 'auto' THEN 'auto' ELSE 'manual' END;
BEGIN
  IF p_stichtag IS NULL THEN
    RAISE EXCEPTION 'INVALID_STICHTAG: Stichtag fehlt.' USING ERRCODE = '22023';
  END IF;
  IF p_stichtag > CURRENT_DATE THEN
    RAISE EXCEPTION 'INVALID_STICHTAG: Stichtag darf nicht in der Zukunft liegen.' USING ERRCODE = '22023';
  END IF;

  IF auth.uid() IS NULL THEN
    IF session_user NOT IN ('postgres', 'supabase_admin') THEN
      RAISE EXCEPTION 'Nicht authentifiziert.' USING ERRCODE = '42501';
    END IF;
  ELSIF NOT (
    (SELECT public.rbac_allows(ARRAY['inventar.manage', 'buchhaltung.manage']))
    OR auth.has_role('admin'::public.app_role)
  ) THEN
    RAISE EXCEPTION 'Keine Berechtigung für Depot-Stichtagslisten.' USING ERRCODE = '42501';
  END IF;

  WITH open_dep AS (
    SELECT
      d.id,
      d.member_id,
      d.item_id,
      d.category,
      d.amount,
      d.date_out,
      d.invoice_id,
      d.payment_method,
      m.first_name,
      m.last_name,
      inv.status AS invoice_status,
      (
        inv.status = 'bezahlt'
        OR (d.invoice_id IS NULL AND (
              lower(COALESCE(d.payment_method, '')) LIKE '%bar%'
           OR lower(COALESCE(d.payment_method, '')) LIKE '%twint%'))
      ) AS is_paid
    FROM public.inventory_deposits d
    LEFT JOIN public.members m ON m.person_number = d.member_id
    LEFT JOIN public.invoices inv ON inv.id = d.invoice_id
    WHERE d.date_out::date <= p_stichtag
      AND (
        (p_stichtag >= CURRENT_DATE AND d.status = 'Offen')
        OR (p_stichtag < CURRENT_DATE AND (
              (d.date_returned IS NULL AND d.status = 'Offen')
           OR d.date_returned::date > p_stichtag))
      )
  )
  SELECT
    COALESCE(jsonb_agg(jsonb_build_object(
      'deposit_id', id,
      'member_id', member_id,
      'name', COALESCE(NULLIF(btrim(COALESCE(first_name, '') || ' ' || COALESCE(last_name, '')), ''), 'Unbekannt'),
      'category', category,
      'item_id', item_id,
      'amount', amount,
      'date_out', date_out,
      'invoice_id', invoice_id,
      'invoice_status', invoice_status,
      'payment_method', payment_method,
      'paid', COALESCE(is_paid, false)
    ) ORDER BY last_name, first_name, date_out), '[]'::jsonb),
    COUNT(*)::integer,
    COALESCE(SUM(amount), 0)::numeric(12,2),
    COALESCE(SUM(amount) FILTER (WHERE NOT COALESCE(is_paid, false)), 0)::numeric(12,2),
    COALESCE(SUM(amount) FILTER (WHERE COALESCE(is_paid, false)), 0)::numeric(12,2)
  INTO v_entries, v_count, v_total, v_unpaid, v_received
  FROM open_dep;

  -- Saldo Konto 2030 (Passiven: Eröffnungssaldo + Haben - Soll) per Stichtag
  SELECT COALESCE(eroeffnungssaldo, 0) INTO v_opening
    FROM public.accounting_accounts WHERE btrim(konto) = '2030';
  SELECT COALESCE(SUM(betrag) FILTER (WHERE btrim(konto_haben) = '2030'), 0),
         COALESCE(SUM(betrag) FILTER (WHERE btrim(konto_soll) = '2030'), 0)
    INTO v_haben, v_soll
    FROM public.accounting_journal
    WHERE datum <= p_stichtag;
  v_balance := ROUND(COALESCE(v_opening, 0) + v_haben - v_soll, 2);

  INSERT INTO public.inventory_deposit_snapshots AS s (
    stichtag, source, entry_count, total_open, total_unpaid, total_received,
    balance_2030, diff_2030, entries, created_by, created_at
  ) VALUES (
    p_stichtag, v_source, v_count, v_total, v_unpaid, v_received,
    v_balance, ROUND(v_balance - v_received, 2), v_entries, auth.uid(), now()
  )
  ON CONFLICT (stichtag) DO UPDATE SET
    source = EXCLUDED.source,
    entry_count = EXCLUDED.entry_count,
    total_open = EXCLUDED.total_open,
    total_unpaid = EXCLUDED.total_unpaid,
    total_received = EXCLUDED.total_received,
    balance_2030 = EXCLUDED.balance_2030,
    diff_2030 = EXCLUDED.diff_2030,
    entries = EXCLUDED.entries,
    created_by = EXCLUDED.created_by,
    created_at = EXCLUDED.created_at
  RETURNING s.id INTO v_id;

  RETURN v_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.create_deposit_snapshot(date, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.create_deposit_snapshot(date, text) FROM anon;
GRANT EXECUTE ON FUNCTION public.create_deposit_snapshot(date, text) TO authenticated;

-- 4. Automatische Jahresend-Stichtagsliste (31.12. 23:55)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'deposit-year-end-snapshot';
    PERFORM cron.schedule(
      'deposit-year-end-snapshot',
      '55 23 31 12 *',
      $cron$SELECT public.create_deposit_snapshot(CURRENT_DATE, 'auto');$cron$
    );
  END IF;
END $$;

-- Initiale Stichtagsliste per heutigem Datum (31.12.2026) als Ausgangsbasis
SELECT public.create_deposit_snapshot(CURRENT_DATE, 'auto');
