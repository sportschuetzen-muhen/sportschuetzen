-- ==============================================================================
-- 20261226_phase1_season_lifecycle_and_atomic_smm.sql
-- Phase 1: Saison-Lifecycle (preparation/active/archived), Fail-Closed
--          Archivschutz (inkl. zeitbegrenzter Admin-Korrekturfenster & Audit),
--          Optimistic Locking (jm_version / results_version / setup_version)
--          und atomare SMM-/JM-/Setup-RPCs.
--
-- WICHTIG (Phase-2-Schutz):
--   Diese Migration veraendert KEINE bestehenden Fachdaten in contest_results,
--   contest_setups, contest_teams, jm_seasons (raw_grid/title/is_archived/
--   junior_exclusions) oder jm_shooters.
-- ==============================================================================

BEGIN;

-- ==============================================================================
-- 1. SCHEMA-ERWEITERUNGEN & NEUE METADATEN-TABELLEN
-- ==============================================================================

-- 1.1 public.jm_seasons: season_year (cast-sicher) + jm_version
ALTER TABLE public.jm_seasons
  ADD COLUMN IF NOT EXISTS season_year INTEGER,
  ADD COLUMN IF NOT EXISTS jm_version BIGINT NOT NULL DEFAULT 1;

-- Backfill nur wo season_year noch NULL ist (unveraenderliche Fachdaten bleiben unberuehrt)
UPDATE public.jm_seasons
SET season_year = CASE
  WHEN jahr = 'current' THEN 2026
  WHEN jahr ~ '^[0-9]{4}$' THEN jahr::INTEGER
  ELSE NULL
END
WHERE season_year IS NULL;

ALTER TABLE public.jm_seasons
  ALTER COLUMN season_year SET NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_jm_seasons_jahr_format' AND conrelid = 'public.jm_seasons'::regclass
  ) THEN
    ALTER TABLE public.jm_seasons
      ADD CONSTRAINT chk_jm_seasons_jahr_format
      CHECK (jahr = 'current' OR jahr ~ '^[0-9]{4}$');
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_jm_seasons_season_year_range' AND conrelid = 'public.jm_seasons'::regclass
  ) THEN
    ALTER TABLE public.jm_seasons
      ADD CONSTRAINT chk_jm_seasons_season_year_range
      CHECK (season_year BETWEEN 2000 AND 2100);
  END IF;

  -- Cast-sicher: ausschliesslich INTEGER -> TEXT (niemals jahr::INTEGER im CHECK!)
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_jm_seasons_jahr_matches_season_year' AND conrelid = 'public.jm_seasons'::regclass
  ) THEN
    ALTER TABLE public.jm_seasons
      ADD CONSTRAINT chk_jm_seasons_jahr_matches_season_year
      CHECK (jahr = 'current' OR jahr = season_year::TEXT);
  END IF;
END $$;

-- 1.2 public.contest_teams: updated_at ergaenzen
ALTER TABLE public.contest_teams
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

CREATE OR REPLACE FUNCTION public.set_contest_teams_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path TO 'public', 'pg_temp'
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_contest_teams_updated ON public.contest_teams;
CREATE TRIGGER trg_contest_teams_updated
  BEFORE UPDATE ON public.contest_teams
  FOR EACH ROW
  EXECUTE FUNCTION public.set_contest_teams_updated_at();

-- 1.3 public.contest_seasons: expliziter Saisonstatus & zentrale Versionsfuehrung
CREATE TABLE IF NOT EXISTS public.contest_seasons (
  contest_type TEXT NOT NULL CHECK (contest_type IN ('mannschaft', 'gruppe', 'grenzland')),
  year INTEGER NOT NULL CHECK (year BETWEEN 2000 AND 2100),
  status TEXT NOT NULL CHECK (status IN ('preparation', 'active', 'archived')),
  is_archived BOOLEAN GENERATED ALWAYS AS (status = 'archived') STORED,
  archived_at TIMESTAMPTZ,
  archived_by TEXT,
  results_version BIGINT NOT NULL DEFAULT 1,
  results_updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  setup_version BIGINT NOT NULL DEFAULT 1,
  setup_updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (contest_type, year)
);

-- Hoechstens eine aktive Saison je Wettbewerb
CREATE UNIQUE INDEX IF NOT EXISTS uq_contest_seasons_single_active
  ON public.contest_seasons (contest_type)
  WHERE status = 'active';

-- Initial-Seed (idempotent): 2026 = active, 2027 = preparation
INSERT INTO public.contest_seasons (contest_type, year, status)
VALUES
  ('mannschaft', 2026, 'active'),
  ('gruppe',     2026, 'active'),
  ('grenzland',  2026, 'active'),
  ('mannschaft', 2027, 'preparation'),
  ('gruppe',     2027, 'preparation'),
  ('grenzland',  2027, 'preparation')
ON CONFLICT (contest_type, year) DO NOTHING;

ALTER TABLE public.contest_seasons ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS contest_seasons_select_public ON public.contest_seasons;
CREATE POLICY contest_seasons_select_public
  ON public.contest_seasons
  FOR SELECT
  TO anon, authenticated
  USING (true);

GRANT SELECT ON public.contest_seasons TO anon, authenticated;

-- 1.4 public.season_unlock_windows: zeitbegrenzte Admin-Korrekturfenster
CREATE TABLE IF NOT EXISTS public.season_unlock_windows (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  module TEXT NOT NULL CHECK (module IN ('resultate', 'manager', 'jahresmeisterschaft')),
  contest_type TEXT NOT NULL DEFAULT '' CHECK (contest_type IN ('', 'mannschaft', 'gruppe', 'grenzland')),
  year INTEGER NOT NULL CHECK (year BETWEEN 2000 AND 2100),
  reason TEXT NOT NULL CHECK (length(btrim(reason)) >= 10),
  unlocked_by_uid UUID NOT NULL,
  unlocked_by_email TEXT NOT NULL,
  unlocked_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL CHECK (expires_at > unlocked_at),
  revoked_at TIMESTAMPTZ,
  CHECK (
    (module = 'jahresmeisterschaft' AND contest_type = '')
    OR (module IN ('resultate', 'manager') AND contest_type IN ('mannschaft', 'gruppe', 'grenzland'))
  )
);

CREATE INDEX IF NOT EXISTS idx_season_unlock_windows_lookup
  ON public.season_unlock_windows (module, contest_type, year, unlocked_by_uid)
  WHERE revoked_at IS NULL;

ALTER TABLE public.season_unlock_windows ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS season_unlock_windows_select_rbac ON public.season_unlock_windows;
CREATE POLICY season_unlock_windows_select_rbac
  ON public.season_unlock_windows
  FOR SELECT
  TO authenticated
  USING (
    auth.has_role('admin'::public.app_role)
    OR public.rbac_allows(ARRAY[
      'resultate.view', 'resultate.manage',
      'manager.view', 'manager.manage',
      'jahresmeisterschaft.view', 'jahresmeisterschaft.manage'
    ])
  );

GRANT SELECT ON public.season_unlock_windows TO authenticated;

-- 1.5 public.season_audit_logs: revisionssicheres Append-Only Protokoll
CREATE TABLE IF NOT EXISTS public.season_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  module TEXT NOT NULL,
  contest_type TEXT NOT NULL DEFAULT '',
  year INTEGER NOT NULL,
  table_name TEXT NOT NULL,
  record_id TEXT,
  action TEXT NOT NULL,
  window_id UUID REFERENCES public.season_unlock_windows(id),
  reason TEXT,
  old_data JSONB,
  new_data JSONB,
  actor_uid UUID,
  actor_email TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_season_audit_logs_created
  ON public.season_audit_logs (created_at DESC);

ALTER TABLE public.season_audit_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS season_audit_logs_select_admin ON public.season_audit_logs;
CREATE POLICY season_audit_logs_select_admin
  ON public.season_audit_logs
  FOR SELECT
  TO authenticated
  USING (auth.has_role('admin'::public.app_role));

GRANT SELECT ON public.season_audit_logs TO authenticated;


-- ==============================================================================
-- 2. HELPER-FUNKTIONEN (FAIL-CLOSED & CAST-SICHER)
-- ==============================================================================

CREATE OR REPLACE FUNCTION public.resolve_jm_effective_year(
  p_jahr TEXT,
  p_season_year INTEGER DEFAULT NULL
)
RETURNS INTEGER
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_year INTEGER;
BEGIN
  IF p_jahr IS NULL THEN
    RAISE EXCEPTION 'INVALID_SEASON_YEAR: jahr darf nicht NULL sein.'
      USING ERRCODE = '22023';
  END IF;

  CASE
    WHEN p_jahr ~ '^[0-9]{4}$' THEN
      v_year := p_jahr::INTEGER;
    WHEN p_jahr = 'current' THEN
      v_year := COALESCE(
        p_season_year,
        (SELECT s.season_year FROM public.jm_seasons s WHERE s.jahr = 'current')
      );
    ELSE
      RAISE EXCEPTION 'INVALID_SEASON_YEAR: Ungueltiger Saison-Schluessel "%".', p_jahr
        USING ERRCODE = '22023';
  END CASE;

  IF v_year IS NULL OR v_year < 2000 OR v_year > 2100 THEN
    RAISE EXCEPTION 'INVALID_SEASON_YEAR: Konnte gueltiges Jahr fuer "%" nicht aufloesen.', p_jahr
      USING ERRCODE = '22023';
  END IF;

  RETURN v_year;
END;
$$;

GRANT EXECUTE ON FUNCTION public.resolve_jm_effective_year(TEXT, INTEGER) TO anon, authenticated;

-- Strenge Identitaetspruefung (Fail-Closed: auth.uid() IS NULL => NIEMALS Bypass!)
CREATE OR REPLACE FUNCTION public.get_active_correction_window_id(
  p_module TEXT,
  p_contest_type TEXT,
  p_year INTEGER
)
RETURNS UUID
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'auth', 'pg_temp'
AS $$
DECLARE
  v_uid UUID;
  v_window_id UUID;
BEGIN
  v_uid := auth.uid();
  IF v_uid IS NULL THEN
    -- Strikt Fail-Closed: auch service_role / postgres ohne Benutzer-JWT erhalten keinen Bypass
    RETURN NULL;
  END IF;

  IF NOT auth.has_role('admin'::public.app_role) THEN
    RETURN NULL;
  END IF;

  SELECT w.id INTO v_window_id
  FROM public.season_unlock_windows w
  WHERE w.module = p_module
    AND w.contest_type = COALESCE(p_contest_type, '')
    AND w.year = p_year
    AND w.unlocked_by_uid = v_uid
    AND w.revoked_at IS NULL
    AND w.expires_at > now()
  ORDER BY w.expires_at DESC
  LIMIT 1;

  RETURN v_window_id;
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_active_correction_window_id(TEXT, TEXT, INTEGER) TO authenticated;

CREATE OR REPLACE FUNCTION public.has_active_correction_window(
  p_module TEXT,
  p_contest_type TEXT,
  p_year INTEGER
)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'auth', 'pg_temp'
AS $$
  SELECT public.get_active_correction_window_id(p_module, p_contest_type, p_year) IS NOT NULL;
$$;

GRANT EXECUTE ON FUNCTION public.has_active_correction_window(TEXT, TEXT, INTEGER) TO authenticated;

CREATE OR REPLACE FUNCTION public.contest_result_has_any_score(p_row public.contest_results)
RETURNS BOOLEAN
LANGUAGE sql
IMMUTABLE
SET search_path TO 'public', 'pg_temp'
AS $$
  SELECT (
    p_row.r1_p1 IS NOT NULL OR p_row.r1_p2 IS NOT NULL OR
    p_row.r2_p1 IS NOT NULL OR p_row.r2_p2 IS NOT NULL OR
    p_row.r3_p1 IS NOT NULL OR p_row.r3_p2 IS NOT NULL OR
    p_row.r4_p1 IS NOT NULL OR p_row.r5_p1 IS NOT NULL OR
    p_row.r6_p1 IS NOT NULL OR p_row.r7_p1 IS NOT NULL
  );
$$;

-- Interne Audit-Hilfsfunktion
CREATE OR REPLACE FUNCTION public._log_season_audit(
  p_module TEXT,
  p_contest_type TEXT,
  p_year INTEGER,
  p_table_name TEXT,
  p_record_id TEXT,
  p_action TEXT,
  p_window_id UUID,
  p_reason TEXT,
  p_old_data JSONB,
  p_new_data JSONB
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth', 'pg_temp'
AS $$
DECLARE
  v_uid UUID;
  v_email TEXT;
BEGIN
  v_uid := auth.uid();
  v_email := COALESCE(
    NULLIF(current_setting('request.jwt.claims', true), '')::jsonb->>'email',
    (SELECT u.email FROM auth.users u WHERE u.id = v_uid),
    session_user
  );

  INSERT INTO public.season_audit_logs (
    module, contest_type, year, table_name, record_id, action,
    window_id, reason, old_data, new_data, actor_uid, actor_email
  )
  VALUES (
    p_module, COALESCE(p_contest_type, ''), p_year, p_table_name, p_record_id, p_action,
    p_window_id, p_reason, p_old_data, p_new_data, v_uid, v_email
  );
END;
$$;


-- ==============================================================================
-- 3. TRIGGER (ARCHIVSCHUTZ, VERSIONIERUNG & AUDIT UEBER ALLE 5 TABELLEN = 16)
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 3.1 jm_seasons (3 Trigger: archive_guard, version_bump, audit_correction)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.trg_fn_jm_seasons_archive_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth', 'pg_temp'
AS $$
DECLARE
  v_eff_year INTEGER;
  v_win_id UUID;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.jahr = 'current' THEN
      RAISE EXCEPTION 'CANNOT_DELETE_CURRENT_SEASON: Die Zeile "current" in jm_seasons darf nicht geloescht werden.'
        USING ERRCODE = '42501';
    END IF;
    IF OLD.is_archived THEN
      v_eff_year := public.resolve_jm_effective_year(OLD.jahr, OLD.season_year);
      v_win_id := public.get_active_correction_window_id('jahresmeisterschaft', '', v_eff_year);
      IF v_win_id IS NULL THEN
        RAISE EXCEPTION 'ARCHIVED_SEASON_READONLY: Jahresmeisterschaft % ist archiviert (DELETE abgelehnt).', v_eff_year
          USING ERRCODE = '42501';
      END IF;
    END IF;
    RETURN OLD;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF OLD.jahr IS DISTINCT FROM NEW.jahr THEN
      RAISE EXCEPTION 'IMMUTABLE_SEASON_KEY: jm_seasons.jahr darf nicht geaendert werden (% -> %).', OLD.jahr, NEW.jahr
        USING ERRCODE = '42501';
    END IF;

    -- Reines internes Versions-Update durch Trigger B (jm_shooters) prueft Archivstatus bereits dort
    IF current_setting('app.jm_internal_bump', true) = pg_current_xact_id()::TEXT THEN
      RETURN NEW;
    END IF;

    IF OLD.is_archived THEN
      v_eff_year := public.resolve_jm_effective_year(OLD.jahr, OLD.season_year);
      v_win_id := public.get_active_correction_window_id('jahresmeisterschaft', '', v_eff_year);
      IF v_win_id IS NULL THEN
        RAISE EXCEPTION 'ARCHIVED_SEASON_READONLY: Jahresmeisterschaft % ist archiviert (UPDATE abgelehnt).', v_eff_year
          USING ERRCODE = '42501';
      END IF;
    END IF;
    RETURN NEW;
  END IF;

  -- INSERT: Neues Archiv oder neue Saison ist erlaubt (Ueberschreiben bestehender Archive laeuft ueber UPDATE!)
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_jm_seasons_archive_guard ON public.jm_seasons;
CREATE TRIGGER trg_jm_seasons_archive_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.jm_seasons
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_jm_seasons_archive_guard();

-- Reihenfolgeunabhaengiger jm_version-Guard (Trigger A)
CREATE OR REPLACE FUNCTION public.trg_fn_jm_seasons_version_bump()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_xid TEXT := pg_current_xact_id()::TEXT;
  v_guard_key TEXT := 'app.jm_ver_bumped.s_' || NEW.jahr;
  v_has_content_change BOOLEAN;
BEGIN
  -- 1. Internes Inkrement aus Trigger B (jm_shooters) unveraendert durchlassen
  IF current_setting('app.jm_internal_bump', true) = v_xid THEN
    RETURN NEW;
  END IF;

  -- 2. Pruefen ob fachliche Spalten geaendert wurden
  v_has_content_change := (
    NEW.raw_grid IS DISTINCT FROM OLD.raw_grid OR
    NEW.junior_exclusions IS DISTINCT FROM OLD.junior_exclusions OR
    NEW.season_year IS DISTINCT FROM OLD.season_year OR
    NEW.is_archived IS DISTINCT FROM OLD.is_archived OR
    NEW.title IS DISTINCT FROM OLD.title
  );

  IF v_has_content_change THEN
    IF current_setting(v_guard_key, true) IS DISTINCT FROM v_xid THEN
      NEW.jm_version := OLD.jm_version + 1;
      PERFORM set_config(v_guard_key, v_xid, true);
    ELSE
      -- Bereits in derselben Transaktion erhoeht (z.B. zuerst jm_shooters): keine Doppelerhoehung, kein Reset!
      NEW.jm_version := OLD.jm_version;
    END IF;
  ELSE
    -- Keine fachliche Aenderung: Client darf jm_version nicht manipulieren
    NEW.jm_version := OLD.jm_version;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_jm_seasons_version_bump ON public.jm_seasons;
CREATE TRIGGER trg_jm_seasons_version_bump
  BEFORE UPDATE ON public.jm_seasons
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_jm_seasons_version_bump();

CREATE OR REPLACE FUNCTION public.trg_fn_jm_seasons_audit_correction()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth', 'pg_temp'
AS $$
DECLARE
  v_eff_year INTEGER;
  v_win_id UUID;
  v_reason TEXT;
BEGIN
  IF TG_OP = 'UPDATE' AND current_setting('app.jm_internal_bump', true) = pg_current_xact_id()::TEXT THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'DELETE' AND OLD.is_archived THEN
    v_eff_year := public.resolve_jm_effective_year(OLD.jahr, OLD.season_year);
    v_win_id := public.get_active_correction_window_id('jahresmeisterschaft', '', v_eff_year);
    SELECT reason INTO v_reason FROM public.season_unlock_windows WHERE id = v_win_id;
    PERFORM public._log_season_audit(
      'jahresmeisterschaft', '', v_eff_year, 'jm_seasons', OLD.jahr, 'DELETE', v_win_id, v_reason,
      jsonb_build_object('jahr', OLD.jahr, 'season_year', OLD.season_year, 'is_archived', OLD.is_archived, 'jm_version', OLD.jm_version),
      NULL
    );
  ELSIF TG_OP = 'UPDATE' AND OLD.is_archived THEN
    v_eff_year := public.resolve_jm_effective_year(OLD.jahr, OLD.season_year);
    v_win_id := public.get_active_correction_window_id('jahresmeisterschaft', '', v_eff_year);
    SELECT reason INTO v_reason FROM public.season_unlock_windows WHERE id = v_win_id;
    PERFORM public._log_season_audit(
      'jahresmeisterschaft', '', v_eff_year, 'jm_seasons', NEW.jahr, 'UPDATE', v_win_id, v_reason,
      jsonb_build_object('jahr', OLD.jahr, 'season_year', OLD.season_year, 'title', OLD.title, 'is_archived', OLD.is_archived, 'jm_version', OLD.jm_version, 'raw_grid_hash', md5(OLD.raw_grid::text)),
      jsonb_build_object('jahr', NEW.jahr, 'season_year', NEW.season_year, 'title', NEW.title, 'is_archived', NEW.is_archived, 'jm_version', NEW.jm_version, 'raw_grid_hash', md5(NEW.raw_grid::text))
    );
  END IF;

  RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS trg_jm_seasons_audit_correction ON public.jm_seasons;
CREATE TRIGGER trg_jm_seasons_audit_correction
  AFTER INSERT OR UPDATE OR DELETE ON public.jm_seasons
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_jm_seasons_audit_correction();


-- ------------------------------------------------------------------------------
-- 3.2 jm_shooters (3 Trigger: archive_guard, version_bump, audit_correction)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.trg_fn_jm_shooters_archive_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth', 'pg_temp'
AS $$
DECLARE
  v_parent RECORD;
  v_eff_year INTEGER;
  v_win_id UUID;
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.jahr IS DISTINCT FROM NEW.jahr THEN
    RAISE EXCEPTION 'IMMUTABLE_SEASON_KEY: jm_shooters.jahr darf nicht geaendert werden (% -> %).', OLD.jahr, NEW.jahr
      USING ERRCODE = '42501';
  END IF;

  -- Parent fuer NEW (INSERT/UPDATE) bzw. OLD (DELETE) aufloesen (Fail-Closed bei fehlendem Parent!)
  IF TG_OP IN ('INSERT', 'UPDATE') THEN
    SELECT jahr, season_year, is_archived INTO v_parent
    FROM public.jm_seasons WHERE jahr = NEW.jahr;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'SEASON_METADATA_MISSING: Keine jm_seasons-Zeile fuer "%".', NEW.jahr
        USING ERRCODE = '42501';
    END IF;

    IF v_parent.is_archived THEN
      v_eff_year := public.resolve_jm_effective_year(v_parent.jahr, v_parent.season_year);
      v_win_id := public.get_active_correction_window_id('jahresmeisterschaft', '', v_eff_year);
      IF v_win_id IS NULL THEN
        RAISE EXCEPTION 'ARCHIVED_SEASON_READONLY: Jahresmeisterschaft % ist archiviert (% auf jm_shooters abgelehnt).', v_eff_year, TG_OP
          USING ERRCODE = '42501';
      END IF;
    END IF;
  END IF;

  IF TG_OP IN ('UPDATE', 'DELETE') THEN
    SELECT jahr, season_year, is_archived INTO v_parent
    FROM public.jm_seasons WHERE jahr = OLD.jahr;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'SEASON_METADATA_MISSING: Keine jm_seasons-Zeile fuer "%".', OLD.jahr
        USING ERRCODE = '42501';
    END IF;

    IF v_parent.is_archived THEN
      v_eff_year := public.resolve_jm_effective_year(v_parent.jahr, v_parent.season_year);
      v_win_id := public.get_active_correction_window_id('jahresmeisterschaft', '', v_eff_year);
      IF v_win_id IS NULL THEN
        RAISE EXCEPTION 'ARCHIVED_SEASON_READONLY: Jahresmeisterschaft % ist archiviert (% auf jm_shooters abgelehnt).', v_eff_year, TG_OP
          USING ERRCODE = '42501';
      END IF;
    END IF;
  END IF;

  RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS trg_jm_shooters_archive_guard ON public.jm_shooters;
CREATE TRIGGER trg_jm_shooters_archive_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.jm_shooters
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_jm_shooters_archive_guard();

-- Reihenfolgeunabhaengiger jm_version-Guard (Trigger B)
CREATE OR REPLACE FUNCTION public.trg_fn_jm_shooters_version_bump()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_xid TEXT := pg_current_xact_id()::TEXT;
  v_years TEXT[];
  v_y TEXT;
  v_guard_key TEXT;
BEGIN
  IF TG_OP = 'INSERT' THEN
    v_years := ARRAY[NEW.jahr];
  ELSIF TG_OP = 'DELETE' THEN
    v_years := ARRAY[OLD.jahr];
  ELSE
    IF OLD.jahr = NEW.jahr THEN
      v_years := ARRAY[NEW.jahr];
    ELSE
      v_years := ARRAY[OLD.jahr, NEW.jahr];
    END IF;
  END IF;

  FOREACH v_y IN ARRAY v_years LOOP
    v_guard_key := 'app.jm_ver_bumped.s_' || v_y;
    IF current_setting(v_guard_key, true) IS DISTINCT FROM v_xid THEN
      PERFORM set_config(v_guard_key, v_xid, true);
      PERFORM set_config('app.jm_internal_bump', v_xid, true);
      BEGIN
        UPDATE public.jm_seasons
        SET jm_version = jm_version + 1,
            updated_at = now()
        WHERE jahr = v_y;
        PERFORM set_config('app.jm_internal_bump', '', true);
      EXCEPTION WHEN OTHERS THEN
        PERFORM set_config('app.jm_internal_bump', '', true);
        RAISE;
      END;
    END IF;
  END LOOP;

  RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS trg_jm_shooters_version_bump ON public.jm_shooters;
CREATE TRIGGER trg_jm_shooters_version_bump
  AFTER INSERT OR UPDATE OR DELETE ON public.jm_shooters
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_jm_shooters_version_bump();

CREATE OR REPLACE FUNCTION public.trg_fn_jm_shooters_audit_correction()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth', 'pg_temp'
AS $$
DECLARE
  v_jahr TEXT := COALESCE(NEW.jahr, OLD.jahr);
  v_parent RECORD;
  v_eff_year INTEGER;
  v_win_id UUID;
  v_reason TEXT;
BEGIN
  SELECT jahr, season_year, is_archived INTO v_parent FROM public.jm_seasons WHERE jahr = v_jahr;
  IF FOUND AND v_parent.is_archived THEN
    v_eff_year := public.resolve_jm_effective_year(v_parent.jahr, v_parent.season_year);
    v_win_id := public.get_active_correction_window_id('jahresmeisterschaft', '', v_eff_year);
    SELECT reason INTO v_reason FROM public.season_unlock_windows WHERE id = v_win_id;
    PERFORM public._log_season_audit(
      'jahresmeisterschaft', '', v_eff_year, 'jm_shooters', COALESCE(NEW.id, OLD.id), TG_OP,
      v_win_id, v_reason,
      CASE WHEN TG_OP IN ('UPDATE', 'DELETE') THEN to_jsonb(OLD) ELSE NULL END,
      CASE WHEN TG_OP IN ('INSERT', 'UPDATE') THEN to_jsonb(NEW) ELSE NULL END
    );
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS trg_jm_shooters_audit_correction ON public.jm_shooters;
CREATE TRIGGER trg_jm_shooters_audit_correction
  AFTER INSERT OR UPDATE OR DELETE ON public.jm_shooters
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_jm_shooters_audit_correction();


-- ------------------------------------------------------------------------------
-- 3.3 contest_results (3 Trigger: archive_guard, version_bump, audit_correction)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.trg_fn_contest_results_archive_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth', 'pg_temp'
AS $$
DECLARE
  v_old_status TEXT;
  v_new_status TEXT;
  v_win_id UUID;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF OLD.contest_type IS DISTINCT FROM NEW.contest_type OR OLD.year IS DISTINCT FROM NEW.year THEN
      RAISE EXCEPTION 'IMMUTABLE_SEASON_KEY: contest_type/year duerfen nicht geaendert werden (%, % -> %, %).',
        OLD.contest_type, OLD.year, NEW.contest_type, NEW.year
        USING ERRCODE = '42501';
    END IF;
  END IF;

  -- Fail-Closed auf OLD (UPDATE/DELETE)
  IF TG_OP IN ('UPDATE', 'DELETE') THEN
    SELECT status INTO v_old_status
    FROM public.contest_seasons
    WHERE contest_type = OLD.contest_type AND year = OLD.year;

    IF NOT FOUND OR v_old_status IS NULL THEN
      RAISE EXCEPTION 'SEASON_METADATA_MISSING: Kein Eintrag in contest_seasons fuer (%, %). Mutation abgelehnt (Fail-Closed).',
        OLD.contest_type, OLD.year
        USING ERRCODE = '42501';
    END IF;
  END IF;

  -- Fail-Closed auf NEW (INSERT/UPDATE)
  IF TG_OP IN ('INSERT', 'UPDATE') THEN
    SELECT status INTO v_new_status
    FROM public.contest_seasons
    WHERE contest_type = NEW.contest_type AND year = NEW.year;

    IF NOT FOUND OR v_new_status IS NULL THEN
      RAISE EXCEPTION 'SEASON_METADATA_MISSING: Kein Eintrag in contest_seasons fuer (%, %). Mutation abgelehnt (Fail-Closed).',
        NEW.contest_type, NEW.year
        USING ERRCODE = '42501';
    END IF;
  END IF;

  -- Archivschutz (mit zeitbegrenztem Admin-Korrekturfenster)
  IF (TG_OP IN ('UPDATE', 'DELETE') AND v_old_status = 'archived')
     OR (TG_OP IN ('INSERT', 'UPDATE') AND v_new_status = 'archived') THEN
    v_win_id := public.get_active_correction_window_id(
      'resultate',
      COALESCE(NEW.contest_type, OLD.contest_type),
      COALESCE(NEW.year, OLD.year)
    );
    IF v_win_id IS NULL THEN
      RAISE EXCEPTION 'ARCHIVED_SEASON_READONLY: Saison (%, %) ist archiviert (% abgelehnt).',
        COALESCE(NEW.contest_type, OLD.contest_type),
        COALESCE(NEW.year, OLD.year),
        TG_OP
        USING ERRCODE = '42501';
    END IF;
    RETURN COALESCE(NEW, OLD);
  END IF;

  -- Vorbereitungssaison-Matrix (strikt gegen Punkte-Writes & Schutz bestehender Punkte)
  IF TG_OP = 'INSERT' AND v_new_status = 'preparation' THEN
    IF public.contest_result_has_any_score(NEW) THEN
      RAISE EXCEPTION 'PREPARATION_NO_SCORES_ALLOWED: In der Vorbereitungssaison (%, %) duerfen keine Punkte eingetragen werden.',
        NEW.contest_type, NEW.year
        USING ERRCODE = '42501';
    END IF;
  ELSIF TG_OP = 'UPDATE' AND (v_old_status = 'preparation' OR v_new_status = 'preparation') THEN
    IF public.contest_result_has_any_score(OLD) OR public.contest_result_has_any_score(NEW) THEN
      RAISE EXCEPTION 'PREPARATION_NO_SCORES_ALLOWED: In der Vorbereitungssaison (%, %) sind Punkte-Aenderungen unzulaessig.',
        NEW.contest_type, NEW.year
        USING ERRCODE = '42501';
    END IF;
  ELSIF TG_OP = 'DELETE' AND v_old_status = 'preparation' THEN
    IF public.contest_result_has_any_score(OLD) THEN
      RAISE EXCEPTION 'PREPARATION_HAS_SCORES_PROTECTED: Zeile in Vorbereitungssaison (%, %) enthaelt Punkte (DELETE abgelehnt).',
        OLD.contest_type, OLD.year
        USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS trg_contest_results_archive_guard ON public.contest_results;
CREATE TRIGGER trg_contest_results_archive_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.contest_results
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_contest_results_archive_guard();

CREATE OR REPLACE FUNCTION public.trg_fn_bump_contest_results_version()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_xid TEXT := pg_current_xact_id()::TEXT;
  v_type TEXT := COALESCE(NEW.contest_type, OLD.contest_type);
  v_year INTEGER := COALESCE(NEW.year, OLD.year);
  v_guard_key TEXT := 'app.results_ver_bumped.' || v_type || '.y_' || v_year::TEXT;
BEGIN
  IF current_setting(v_guard_key, true) IS DISTINCT FROM v_xid THEN
    PERFORM set_config(v_guard_key, v_xid, true);
    UPDATE public.contest_seasons
    SET results_version = results_version + 1,
        results_updated_at = now(),
        updated_at = now()
    WHERE contest_type = v_type AND year = v_year;
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS trg_contest_results_version_bump ON public.contest_results;
CREATE TRIGGER trg_contest_results_version_bump
  AFTER INSERT OR UPDATE OR DELETE ON public.contest_results
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_bump_contest_results_version();

CREATE OR REPLACE FUNCTION public.trg_fn_contest_results_audit_correction()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth', 'pg_temp'
AS $$
DECLARE
  v_type TEXT := COALESCE(NEW.contest_type, OLD.contest_type);
  v_year INTEGER := COALESCE(NEW.year, OLD.year);
  v_status TEXT;
  v_win_id UUID;
  v_reason TEXT;
BEGIN
  SELECT status INTO v_status FROM public.contest_seasons WHERE contest_type = v_type AND year = v_year;
  IF v_status = 'archived' THEN
    v_win_id := public.get_active_correction_window_id('resultate', v_type, v_year);
    SELECT reason INTO v_reason FROM public.season_unlock_windows WHERE id = v_win_id;
    PERFORM public._log_season_audit(
      'resultate', v_type, v_year, 'contest_results', COALESCE(NEW.id, OLD.id), TG_OP,
      v_win_id, v_reason,
      CASE WHEN TG_OP IN ('UPDATE', 'DELETE') THEN to_jsonb(OLD) ELSE NULL END,
      CASE WHEN TG_OP IN ('INSERT', 'UPDATE') THEN to_jsonb(NEW) ELSE NULL END
    );
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS trg_contest_results_audit_correction ON public.contest_results;
CREATE TRIGGER trg_contest_results_audit_correction
  AFTER INSERT OR UPDATE OR DELETE ON public.contest_results
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_contest_results_audit_correction();


-- ------------------------------------------------------------------------------
-- 3.4 contest_setups & contest_teams (6 Trigger + trg_contest_teams_updated = 7)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.trg_fn_contest_manager_archive_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth', 'pg_temp'
AS $$
DECLARE
  v_old_status TEXT;
  v_new_status TEXT;
  v_type TEXT;
  v_year INTEGER;
  v_win_id UUID;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF OLD.contest_type IS DISTINCT FROM NEW.contest_type OR OLD.year IS DISTINCT FROM NEW.year THEN
      RAISE EXCEPTION 'IMMUTABLE_SEASON_KEY: %.contest_type/year duerfen nicht geaendert werden.', TG_TABLE_NAME
        USING ERRCODE = '42501';
    END IF;
  END IF;

  IF TG_OP IN ('UPDATE', 'DELETE') THEN
    SELECT status INTO v_old_status FROM public.contest_seasons
    WHERE contest_type = OLD.contest_type AND year = OLD.year;
    IF NOT FOUND OR v_old_status IS NULL THEN
      RAISE EXCEPTION 'SEASON_METADATA_MISSING: Kein Eintrag in contest_seasons fuer (%, %). Mutation auf % abgelehnt (Fail-Closed).',
        OLD.contest_type, OLD.year, TG_TABLE_NAME
        USING ERRCODE = '42501';
    END IF;
  END IF;

  IF TG_OP IN ('INSERT', 'UPDATE') THEN
    SELECT status INTO v_new_status FROM public.contest_seasons
    WHERE contest_type = NEW.contest_type AND year = NEW.year;
    IF NOT FOUND OR v_new_status IS NULL THEN
      RAISE EXCEPTION 'SEASON_METADATA_MISSING: Kein Eintrag in contest_seasons fuer (%, %). Mutation auf % abgelehnt (Fail-Closed).',
        NEW.contest_type, NEW.year, TG_TABLE_NAME
        USING ERRCODE = '42501';
    END IF;
  END IF;

  v_type := COALESCE(NEW.contest_type, OLD.contest_type);
  v_year := COALESCE(NEW.year, OLD.year);

  IF (TG_OP IN ('UPDATE', 'DELETE') AND v_old_status = 'archived')
     OR (TG_OP IN ('INSERT', 'UPDATE') AND v_new_status = 'archived') THEN
    v_win_id := public.get_active_correction_window_id('manager', v_type, v_year);
    IF v_win_id IS NULL THEN
      RAISE EXCEPTION 'ARCHIVED_SEASON_READONLY: Team-Setup (%, %) ist archiviert (% auf % abgelehnt).',
        v_type, v_year, TG_OP, TG_TABLE_NAME
        USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS trg_contest_setups_archive_guard ON public.contest_setups;
CREATE TRIGGER trg_contest_setups_archive_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.contest_setups
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_contest_manager_archive_guard();

DROP TRIGGER IF EXISTS trg_contest_teams_archive_guard ON public.contest_teams;
CREATE TRIGGER trg_contest_teams_archive_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.contest_teams
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_contest_manager_archive_guard();

-- Gemeinsame Setup-Versionierung fuer contest_setups UND contest_teams
CREATE OR REPLACE FUNCTION public.trg_fn_bump_contest_setup_version()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_xid TEXT := pg_current_xact_id()::TEXT;
  v_type TEXT := COALESCE(NEW.contest_type, OLD.contest_type);
  v_year INTEGER := COALESCE(NEW.year, OLD.year);
  v_guard_key TEXT := 'app.setup_ver_bumped.' || v_type || '.y_' || v_year::TEXT;
BEGIN
  IF current_setting(v_guard_key, true) IS DISTINCT FROM v_xid THEN
    PERFORM set_config(v_guard_key, v_xid, true);
    UPDATE public.contest_seasons
    SET setup_version = setup_version + 1,
        setup_updated_at = now(),
        updated_at = now()
    WHERE contest_type = v_type AND year = v_year;
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS trg_contest_setups_version_bump ON public.contest_setups;
CREATE TRIGGER trg_contest_setups_version_bump
  AFTER INSERT OR UPDATE OR DELETE ON public.contest_setups
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_bump_contest_setup_version();

DROP TRIGGER IF EXISTS trg_contest_teams_version_bump ON public.contest_teams;
CREATE TRIGGER trg_contest_teams_version_bump
  AFTER INSERT OR UPDATE OR DELETE ON public.contest_teams
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_bump_contest_setup_version();

CREATE OR REPLACE FUNCTION public.trg_fn_contest_manager_audit_correction()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth', 'pg_temp'
AS $$
DECLARE
  v_type TEXT := COALESCE(NEW.contest_type, OLD.contest_type);
  v_year INTEGER := COALESCE(NEW.year, OLD.year);
  v_status TEXT;
  v_win_id UUID;
  v_reason TEXT;
BEGIN
  SELECT status INTO v_status FROM public.contest_seasons WHERE contest_type = v_type AND year = v_year;
  IF v_status = 'archived' THEN
    v_win_id := public.get_active_correction_window_id('manager', v_type, v_year);
    SELECT reason INTO v_reason FROM public.season_unlock_windows WHERE id = v_win_id;
    PERFORM public._log_season_audit(
      'manager', v_type, v_year, TG_TABLE_NAME, COALESCE(NEW.id, OLD.id), TG_OP,
      v_win_id, v_reason,
      CASE WHEN TG_OP IN ('UPDATE', 'DELETE') THEN to_jsonb(OLD) ELSE NULL END,
      CASE WHEN TG_OP IN ('INSERT', 'UPDATE') THEN to_jsonb(NEW) ELSE NULL END
    );
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS trg_contest_setups_audit_correction ON public.contest_setups;
CREATE TRIGGER trg_contest_setups_audit_correction
  AFTER INSERT OR UPDATE OR DELETE ON public.contest_setups
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_contest_manager_audit_correction();

DROP TRIGGER IF EXISTS trg_contest_teams_audit_correction ON public.contest_teams;
CREATE TRIGGER trg_contest_teams_audit_correction
  AFTER INSERT OR UPDATE OR DELETE ON public.contest_teams
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_contest_manager_audit_correction();


-- ==============================================================================
-- 4. ZENTRALE RPCs (SECURITY DEFINER, STRENGE VALIDIERUNG & ATOMARITAET)
-- ==============================================================================

-- 4.1 Admin-Korrekturfenster oeffnen
CREATE OR REPLACE FUNCTION public.open_season_correction_window(
  p_module TEXT,
  p_contest_type TEXT,
  p_year INTEGER,
  p_reason TEXT,
  p_duration_minutes INTEGER DEFAULT 30
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth', 'pg_temp'
AS $$
DECLARE
  v_uid UUID;
  v_email TEXT;
  v_type TEXT := COALESCE(p_contest_type, '');
  v_window public.season_unlock_windows;
BEGIN
  v_uid := auth.uid();
  IF v_uid IS NULL OR NOT auth.has_role('admin'::public.app_role) THEN
    RAISE EXCEPTION 'Nur aktive Administratoren duerfen ein Archiv-Korrekturfenster oeffnen.'
      USING ERRCODE = '42501';
  END IF;

  IF p_module NOT IN ('resultate', 'manager', 'jahresmeisterschaft') THEN
    RAISE EXCEPTION 'INVALID_MODULE: Ungueltiges Modul "%".', p_module
      USING ERRCODE = '22023';
  END IF;

  IF p_module = 'jahresmeisterschaft' THEN
    v_type := '';
  ELSIF v_type NOT IN ('mannschaft', 'gruppe', 'grenzland') THEN
    RAISE EXCEPTION 'INVALID_CONTEST_TYPE: Ungueltiger Wettbewerb "%".', v_type
      USING ERRCODE = '22023';
  END IF;

  IF p_year IS NULL OR p_year < 2000 OR p_year > 2100 THEN
    RAISE EXCEPTION 'INVALID_YEAR: Ungueltiges Jahr "%".', p_year
      USING ERRCODE = '22023';
  END IF;

  IF p_reason IS NULL OR length(btrim(p_reason)) < 10 THEN
    RAISE EXCEPTION 'INVALID_REASON: Bitte gib eine Begruendung mit mindestens 10 Zeichen an.'
      USING ERRCODE = '22023';
  END IF;

  IF p_duration_minutes IS NULL OR p_duration_minutes < 5 OR p_duration_minutes > 120 THEN
    RAISE EXCEPTION 'INVALID_DURATION: Die Dauer muss zwischen 5 und 120 Minuten liegen.'
      USING ERRCODE = '22023';
  END IF;

  v_email := COALESCE(
    NULLIF(current_setting('request.jwt.claims', true), '')::jsonb->>'email',
    (SELECT u.email FROM auth.users u WHERE u.id = v_uid),
    'admin'
  );

  INSERT INTO public.season_unlock_windows (
    module, contest_type, year, reason, unlocked_by_uid, unlocked_by_email, unlocked_at, expires_at
  )
  VALUES (
    p_module, v_type, p_year, btrim(p_reason), v_uid, v_email,
    now(), now() + make_interval(mins => p_duration_minutes)
  )
  RETURNING * INTO v_window;

  PERFORM public._log_season_audit(
    p_module, v_type, p_year, 'season_unlock_windows', v_window.id::TEXT, 'OPEN_WINDOW',
    v_window.id, v_window.reason, NULL, to_jsonb(v_window)
  );

  RETURN to_jsonb(v_window);
END;
$$;

GRANT EXECUTE ON FUNCTION public.open_season_correction_window(TEXT, TEXT, INTEGER, TEXT, INTEGER) TO authenticated;

-- 4.2 Admin-Korrekturfenster vorzeitig schliessen
CREATE OR REPLACE FUNCTION public.close_season_correction_window(p_window_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth', 'pg_temp'
AS $$
DECLARE
  v_uid UUID;
  v_window public.season_unlock_windows;
BEGIN
  v_uid := auth.uid();
  IF v_uid IS NULL OR NOT auth.has_role('admin'::public.app_role) THEN
    RAISE EXCEPTION 'Nur aktive Administratoren duerfen ein Archiv-Korrekturfenster schliessen.'
      USING ERRCODE = '42501';
  END IF;

  UPDATE public.season_unlock_windows
  SET revoked_at = now()
  WHERE id = p_window_id AND revoked_at IS NULL
  RETURNING * INTO v_window;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'WINDOW_NOT_FOUND: Korrekturfenster existiert nicht oder wurde bereits geschlossen.'
      USING ERRCODE = 'P0002';
  END IF;

  PERFORM public._log_season_audit(
    v_window.module, v_window.contest_type, v_window.year,
    'season_unlock_windows', v_window.id::TEXT, 'CLOSE_WINDOW',
    v_window.id, v_window.reason, NULL, to_jsonb(v_window)
  );

  RETURN to_jsonb(v_window);
END;
$$;

GRANT EXECUTE ON FUNCTION public.close_season_correction_window(UUID) TO authenticated;

-- 4.3 Aktive Saison-Informationen fuer Website, PWA & Portal (ohne Datums-Automatik!)
CREATE OR REPLACE FUNCTION public.get_active_season_info()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_jm RECORD;
  v_contests JSONB := '{}'::jsonb;
  v_type TEXT;
  v_active_year INTEGER;
  v_latest_archived INTEGER;
  v_archived_years JSONB;
  v_prep_years JSONB;
BEGIN
  SELECT jahr, season_year, is_archived, jm_version, updated_at
  INTO v_jm
  FROM public.jm_seasons
  WHERE jahr = 'current';

  FOREACH v_type IN ARRAY ARRAY['mannschaft', 'gruppe', 'grenzland'] LOOP
    SELECT cs.year INTO v_active_year
    FROM public.contest_seasons cs
    WHERE cs.contest_type = v_type AND cs.status = 'active'
    LIMIT 1;

    SELECT MAX(cs.year) INTO v_latest_archived
    FROM public.contest_seasons cs
    WHERE cs.contest_type = v_type AND cs.status = 'archived';

    SELECT COALESCE(jsonb_agg(cs.year ORDER BY cs.year DESC), '[]'::jsonb)
    INTO v_archived_years
    FROM public.contest_seasons cs
    WHERE cs.contest_type = v_type AND cs.status = 'archived';

    SELECT COALESCE(jsonb_agg(cs.year ORDER BY cs.year DESC), '[]'::jsonb)
    INTO v_prep_years
    FROM public.contest_seasons cs
    WHERE cs.contest_type = v_type AND cs.status = 'preparation';

    v_contests := jsonb_set(
      v_contests,
      ARRAY[v_type],
      jsonb_build_object(
        'active_year', v_active_year,
        'latest_archived_year', v_latest_archived,
        'archived_years', v_archived_years,
        'preparation_years', v_prep_years
      ),
      true
    );
  END LOOP;

  RETURN jsonb_build_object(
    'jm_active_year', v_jm.season_year,
    'jm_is_archived', COALESCE(v_jm.is_archived, false),
    'jm_version', v_jm.jm_version,
    'jm_updated_at', v_jm.updated_at,
    'contests', v_contests,
    'default_active_year', COALESCE(
      v_jm.season_year,
      (v_contests->'mannschaft'->>'active_year')::INTEGER,
      (v_contests->'mannschaft'->>'latest_archived_year')::INTEGER
    )
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_active_season_info() TO anon, authenticated;

-- 4.4 Neue Vorbereitungssaison anlegen (ohne Quellsaison zu veraendern)
CREATE OR REPLACE FUNCTION public.init_contest_season(
  p_contest_type TEXT,
  p_source_year INTEGER,
  p_target_year INTEGER,
  p_copy_teams BOOLEAN DEFAULT true
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth', 'pg_temp'
AS $$
DECLARE
  v_copied_teams INT := 0;
  v_copied_setups INT := 0;
  v_copied_results INT := 0;
BEGIN
  IF NOT (public.rbac_allows(ARRAY['resultate.manage', 'manager.manage']) OR auth.has_role('admin'::public.app_role)) THEN
    RAISE EXCEPTION 'Keine Berechtigung zum Initialisieren einer neuen Saison.'
      USING ERRCODE = '42501';
  END IF;

  IF p_contest_type NOT IN ('mannschaft', 'gruppe', 'grenzland') THEN
    RAISE EXCEPTION 'INVALID_CONTEST_TYPE: "%".', p_contest_type USING ERRCODE = '22023';
  END IF;

  IF p_target_year IS NULL OR p_target_year < 2000 OR p_target_year > 2100 THEN
    RAISE EXCEPTION 'INVALID_YEAR: "%".', p_target_year USING ERRCODE = '22023';
  END IF;

  IF EXISTS (SELECT 1 FROM public.contest_seasons WHERE contest_type = p_contest_type AND year = p_target_year) THEN
    RAISE EXCEPTION 'SEASON_ALREADY_EXISTS: Saison (%, %) existiert bereits.', p_contest_type, p_target_year
      USING ERRCODE = '23505';
  END IF;

  INSERT INTO public.contest_seasons (contest_type, year, status)
  VALUES (p_contest_type, p_target_year, 'preparation');

  IF p_copy_teams AND p_source_year IS NOT NULL THEN
    INSERT INTO public.contest_teams (id, contest_type, year, team_name, max_shooters, sort_order)
    SELECT
      p_contest_type || '_' || p_target_year || '_' || lower(regexp_replace(t.team_name, '[^a-zA-Z0-9]', '_', 'g')),
      p_contest_type, p_target_year, t.team_name, t.max_shooters, t.sort_order
    FROM public.contest_teams t
    WHERE t.contest_type = p_contest_type AND t.year = p_source_year
    ON CONFLICT (contest_type, year, team_name) DO NOTHING;
    GET DIAGNOSTICS v_copied_teams = ROW_COUNT;

    INSERT INTO public.contest_setups (id, contest_type, year, person_number, name, team, stellung, sort_order)
    SELECT
      'setup_' || p_contest_type || '_' || p_target_year || '_' || s.person_number,
      p_contest_type, p_target_year, s.person_number, s.name, s.team, s.stellung, s.sort_order
    FROM public.contest_setups s
    WHERE s.contest_type = p_contest_type AND s.year = p_source_year
    ON CONFLICT (contest_type, year, person_number) DO NOTHING;
    GET DIAGNOSTICS v_copied_setups = ROW_COUNT;

    -- Punktloses Geruest in contest_results (alle p1/p2 NULL)
    INSERT INTO public.contest_results (
      id, contest_type, year, person_number, name, stellung,
      r1_team, r2_team, r3_team, r4_team, r5_team, r6_team, r7_team,
      is_auto_r2, is_auto_r3
    )
    SELECT
      p_contest_type || '_' || p_target_year || '_' || r.person_number,
      p_contest_type, p_target_year, r.person_number, r.name, COALESCE(r.stellung, 'liegend'),
      r.r1_team, r.r2_team, r.r3_team, r.r4_team, r.r5_team, r.r6_team, r.r7_team,
      true, true
    FROM public.contest_results r
    WHERE r.contest_type = p_contest_type AND r.year = p_source_year
    ON CONFLICT (contest_type, year, person_number) DO NOTHING;
    GET DIAGNOSTICS v_copied_results = ROW_COUNT;
  END IF;

  PERFORM public._log_season_audit(
    'resultate', p_contest_type, p_target_year, 'contest_seasons',
    p_contest_type || '_' || p_target_year, 'INIT_PREPARATION', NULL,
    'Initialisiert aus Vorjahr ' || COALESCE(p_source_year::TEXT, '-'),
    NULL,
    jsonb_build_object(
      'status', 'preparation',
      'source_year', p_source_year,
      'copied_teams', v_copied_teams,
      'copied_setups', v_copied_setups,
      'copied_results', v_copied_results
    )
  );

  RETURN jsonb_build_object(
    'success', true,
    'contest_type', p_contest_type,
    'year', p_target_year,
    'status', 'preparation',
    'copied_teams', v_copied_teams,
    'copied_setups', v_copied_setups,
    'copied_results', v_copied_results
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.init_contest_season(TEXT, INTEGER, INTEGER, BOOLEAN) TO authenticated;

-- 4.5 Saison explizit archivieren (Vorgang 1)
CREATE OR REPLACE FUNCTION public.archive_contest_season(
  p_contest_type TEXT,
  p_year INTEGER,
  p_reason TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth', 'pg_temp'
AS $$
DECLARE
  v_row public.contest_seasons;
  v_email TEXT;
BEGIN
  IF NOT (public.rbac_allows(ARRAY['resultate.manage', 'manager.manage']) OR auth.has_role('admin'::public.app_role)) THEN
    RAISE EXCEPTION 'Keine Berechtigung zum Archivieren einer Saison.'
      USING ERRCODE = '42501';
  END IF;

  PERFORM 1 FROM public.contest_seasons WHERE contest_type = p_contest_type FOR UPDATE;

  SELECT * INTO v_row FROM public.contest_seasons
  WHERE contest_type = p_contest_type AND year = p_year;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'SEASON_METADATA_MISSING: Saison (%, %) nicht gefunden.', p_contest_type, p_year
      USING ERRCODE = 'P0002';
  END IF;

  IF v_row.status = 'archived' THEN
    RETURN jsonb_build_object('success', true, 'already_archived', true, 'contest_type', p_contest_type, 'year', p_year, 'status', 'archived');
  END IF;

  v_email := COALESCE(
    NULLIF(current_setting('request.jwt.claims', true), '')::jsonb->>'email',
    (SELECT u.email FROM auth.users u WHERE u.id = auth.uid()),
    session_user
  );

  UPDATE public.contest_seasons
  SET status = 'archived',
      archived_at = now(),
      archived_by = v_email,
      updated_at = now()
  WHERE contest_type = p_contest_type AND year = p_year
  RETURNING * INTO v_row;

  PERFORM public._log_season_audit(
    'resultate', p_contest_type, p_year, 'contest_seasons',
    p_contest_type || '_' || p_year, 'ARCHIVE_SEASON', NULL,
    COALESCE(NULLIF(btrim(p_reason), ''), 'Regulaere Saison-Archivierung'),
    NULL, to_jsonb(v_row)
  );

  RETURN jsonb_build_object('success', true, 'contest_type', p_contest_type, 'year', p_year, 'status', 'archived', 'archived_at', v_row.archived_at);
END;
$$;

GRANT EXECUTE ON FUNCTION public.archive_contest_season(TEXT, INTEGER, TEXT) TO authenticated;

-- 4.6 Vorbereitete Saison explizit aktivieren (Vorgang 2 - lehnt ab wenn noch eine aktiv ist!)
CREATE OR REPLACE FUNCTION public.activate_contest_season(
  p_contest_type TEXT,
  p_target_year INTEGER,
  p_reason TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth', 'pg_temp'
AS $$
DECLARE
  v_target public.contest_seasons;
  v_active_year INTEGER;
BEGIN
  IF NOT (public.rbac_allows(ARRAY['resultate.manage', 'manager.manage']) OR auth.has_role('admin'::public.app_role)) THEN
    RAISE EXCEPTION 'Keine Berechtigung zum Aktivieren einer Saison.'
      USING ERRCODE = '42501';
  END IF;

  PERFORM 1 FROM public.contest_seasons WHERE contest_type = p_contest_type FOR UPDATE;

  SELECT * INTO v_target FROM public.contest_seasons
  WHERE contest_type = p_contest_type AND year = p_target_year;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'SEASON_METADATA_MISSING: Saison (%, %) nicht gefunden.', p_contest_type, p_target_year
      USING ERRCODE = 'P0002';
  END IF;

  IF v_target.status <> 'preparation' THEN
    RAISE EXCEPTION 'INVALID_STATUS_TRANSITION: Nur eine Vorbereitungssaison kann aktiviert werden (aktuell: %).', v_target.status
      USING ERRCODE = '22023';
  END IF;

  SELECT year INTO v_active_year FROM public.contest_seasons
  WHERE contest_type = p_contest_type AND status = 'active' AND year <> p_target_year
  LIMIT 1;

  IF v_active_year IS NOT NULL THEN
    RAISE EXCEPTION 'ACTIVE_SEASON_STILL_EXISTS: Saison (%, %) ist noch aktiv. Bitte archiviere sie zuerst bewusst.',
      p_contest_type, v_active_year
      USING ERRCODE = '23505';
  END IF;

  UPDATE public.contest_seasons
  SET status = 'active',
      updated_at = now()
  WHERE contest_type = p_contest_type AND year = p_target_year
  RETURNING * INTO v_target;

  PERFORM public._log_season_audit(
    'resultate', p_contest_type, p_target_year, 'contest_seasons',
    p_contest_type || '_' || p_target_year, 'ACTIVATE_SEASON', NULL,
    COALESCE(NULLIF(btrim(p_reason), ''), 'Bewusste Saison-Aktivierung'),
    jsonb_build_object('status', 'preparation'),
    to_jsonb(v_target)
  );

  RETURN jsonb_build_object('success', true, 'contest_type', p_contest_type, 'year', p_target_year, 'status', 'active');
END;
$$;

GRANT EXECUTE ON FUNCTION public.activate_contest_season(TEXT, INTEGER, TEXT) TO authenticated;

-- 4.7 Atomares Team-Manager-Speichern (contest_teams + contest_setups + setup_version)
CREATE OR REPLACE FUNCTION public.save_contest_setup_atomic(
  p_contest_type TEXT,
  p_year INTEGER,
  p_expected_setup_version BIGINT,
  p_teams JSONB,
  p_setups JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth', 'pg_temp'
AS $$
DECLARE
  v_season public.contest_seasons;
  v_win_id UUID;
  v_team JSONB;
  v_setup JSONB;
  v_team_names TEXT[] := ARRAY[]::TEXT[];
  v_new_version BIGINT;
BEGIN
  IF NOT (public.rbac_allows(ARRAY['manager.manage']) OR auth.has_role('admin'::public.app_role)) THEN
    RAISE EXCEPTION 'Keine Berechtigung fuer Team-Manager-Speicherung.'
      USING ERRCODE = '42501';
  END IF;

  IF p_expected_setup_version IS NULL THEN
    RAISE EXCEPTION 'CONFLICT_STALE_DATA: p_expected_setup_version darf nicht NULL sein.'
      USING ERRCODE = '40001';
  END IF;

  SELECT * INTO v_season
  FROM public.contest_seasons
  WHERE contest_type = p_contest_type AND year = p_year
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'SEASON_METADATA_MISSING: Kein Eintrag in contest_seasons fuer (%, %).', p_contest_type, p_year
      USING ERRCODE = '42501';
  END IF;

  IF v_season.status = 'archived' THEN
    v_win_id := public.get_active_correction_window_id('manager', p_contest_type, p_year);
    IF v_win_id IS NULL THEN
      RAISE EXCEPTION 'ARCHIVED_SEASON_READONLY: Team-Setup (%, %) ist archiviert.', p_contest_type, p_year
        USING ERRCODE = '42501';
    END IF;
  END IF;

  IF v_season.setup_version <> p_expected_setup_version THEN
    RAISE EXCEPTION 'CONFLICT_STALE_DATA: Team-Setup (%, %) wurde zwischenzeitlich geaendert (erwartet Version %, aktuell %).',
      p_contest_type, p_year, p_expected_setup_version, v_season.setup_version
      USING ERRCODE = '40001';
  END IF;

  -- Teams synchronisieren
  FOR v_team IN SELECT * FROM jsonb_array_elements(COALESCE(p_teams, '[]'::jsonb)) LOOP
    v_team_names := array_append(v_team_names, btrim(v_team->>'team_name'));
    INSERT INTO public.contest_teams (id, contest_type, year, team_name, max_shooters, sort_order)
    VALUES (
      p_contest_type || '_' || p_year || '_' || lower(regexp_replace(btrim(v_team->>'team_name'), '[^a-zA-Z0-9]', '_', 'g')),
      p_contest_type,
      p_year,
      btrim(v_team->>'team_name'),
      COALESCE((v_team->>'max_shooters')::INTEGER, 4),
      COALESCE((v_team->>'sort_order')::INTEGER, 0)
    )
    ON CONFLICT (contest_type, year, team_name) DO UPDATE
    SET max_shooters = EXCLUDED.max_shooters,
        sort_order = EXCLUDED.sort_order,
        updated_at = now();
  END LOOP;

  IF array_length(v_team_names, 1) IS NULL THEN
    DELETE FROM public.contest_teams WHERE contest_type = p_contest_type AND year = p_year;
  ELSE
    DELETE FROM public.contest_teams
    WHERE contest_type = p_contest_type AND year = p_year
      AND NOT (team_name = ANY(v_team_names));
  END IF;

  -- Setups atomar ersetzen
  DELETE FROM public.contest_setups WHERE contest_type = p_contest_type AND year = p_year;

  FOR v_setup IN SELECT * FROM jsonb_array_elements(COALESCE(p_setups, '[]'::jsonb)) LOOP
    IF NOT EXISTS (SELECT 1 FROM public.members m WHERE m.person_number::TEXT = btrim(v_setup->>'person_number')) THEN
      RAISE EXCEPTION 'INVALID_PERSON_NUMBER: Mitglied "%" existiert nicht.', v_setup->>'person_number'
        USING ERRCODE = '22023';
    END IF;

    INSERT INTO public.contest_setups (id, contest_type, year, person_number, name, team, stellung, sort_order)
    VALUES (
      'setup_' || p_contest_type || '_' || p_year || '_' || btrim(v_setup->>'person_number'),
      p_contest_type,
      p_year,
      btrim(v_setup->>'person_number'),
      btrim(COALESCE(v_setup->>'name', '')),
      btrim(COALESCE(v_setup->>'team', '')),
      COALESCE(NULLIF(btrim(v_setup->>'stellung'), ''), 'liegend'),
      COALESCE((v_setup->>'sort_order')::INTEGER, 0)
    );
  END LOOP;

  SELECT setup_version INTO v_new_version
  FROM public.contest_seasons
  WHERE contest_type = p_contest_type AND year = p_year;

  RETURN jsonb_build_object(
    'success', true,
    'contest_type', p_contest_type,
    'year', p_year,
    'setup_version', v_new_version,
    'teams_count', COALESCE(jsonb_array_length(COALESCE(p_teams, '[]'::jsonb)), 0),
    'setups_count', COALESCE(jsonb_array_length(COALESCE(p_setups, '[]'::jsonb)), 0)
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.save_contest_setup_atomic(TEXT, INTEGER, BIGINT, JSONB, JSONB) TO authenticated;

-- 4.8 Atomares Speichern allgemeiner JM-Aenderungen (inkl. jm_version & jm_shooters)
CREATE OR REPLACE FUNCTION public.save_jm_season_atomic(
  p_jahr TEXT,
  p_expected_jm_version BIGINT,
  p_raw_grid JSONB,
  p_junior_exclusions JSONB,
  p_shooters JSONB,
  p_new_season_year INTEGER DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth', 'pg_temp'
AS $$
DECLARE
  v_season public.jm_seasons;
  v_eff_year INTEGER;
  v_win_id UUID;
  v_new_version BIGINT;
  v_updated_at TIMESTAMPTZ;
  v_target_season_year INTEGER;
  v_s JSONB;
BEGIN
  IF NOT (public.rbac_allows(ARRAY['jahresmeisterschaft.manage']) OR auth.has_role('admin'::public.app_role)) THEN
    RAISE EXCEPTION 'Keine Berechtigung fuer Jahresmeisterschaft-Speicherung.'
      USING ERRCODE = '42501';
  END IF;

  IF p_expected_jm_version IS NULL THEN
    RAISE EXCEPTION 'CONFLICT_STALE_DATA: p_expected_jm_version darf nicht NULL sein.'
      USING ERRCODE = '40001';
  END IF;

  SELECT * INTO v_season
  FROM public.jm_seasons
  WHERE jahr = p_jahr
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'SEASON_METADATA_MISSING: Jahresmeisterschaft "%" nicht gefunden.', p_jahr
      USING ERRCODE = 'P0002';
  END IF;

  IF v_season.is_archived THEN
    v_eff_year := public.resolve_jm_effective_year(v_season.jahr, v_season.season_year);
    v_win_id := public.get_active_correction_window_id('jahresmeisterschaft', '', v_eff_year);
    IF v_win_id IS NULL THEN
      RAISE EXCEPTION 'ARCHIVED_SEASON_READONLY: Jahresmeisterschaft % ist archiviert.', v_eff_year
        USING ERRCODE = '42501';
    END IF;
  END IF;

  IF v_season.jm_version <> p_expected_jm_version THEN
    RAISE EXCEPTION 'CONFLICT_STALE_DATA: Jahresmeisterschaft "%" wurde zwischenzeitlich geaendert (erwartet Version %, aktuell %).',
      p_jahr, p_expected_jm_version, v_season.jm_version
      USING ERRCODE = '40001';
  END IF;

  v_target_season_year := CASE
    WHEN p_jahr = 'current' AND p_new_season_year IS NOT NULL THEN p_new_season_year
    ELSE v_season.season_year
  END;

  UPDATE public.jm_seasons
  SET raw_grid = COALESCE(p_raw_grid, raw_grid),
      junior_exclusions = COALESCE(p_junior_exclusions, junior_exclusions),
      season_year = v_target_season_year,
      updated_at = now()
  WHERE jahr = p_jahr;

  IF p_shooters IS NOT NULL THEN
    DELETE FROM public.jm_shooters WHERE jahr = p_jahr;
    FOR v_s IN SELECT * FROM jsonb_array_elements(p_shooters) LOOP
      INSERT INTO public.jm_shooters (
        id, jahr, person_number, name, jahrgang, liga, rang,
        total, streichresultat_prz, status, is_junior, details, updated_at
      )
      VALUES (
        v_s->>'id',
        p_jahr,
        COALESCE(v_s->>'person_number', ''),
        v_s->>'name',
        NULLIF(v_s->>'jahrgang', '')::INTEGER,
        (v_s->>'liga')::INTEGER,
        COALESCE((v_s->>'rang')::INTEGER, 0),
        COALESCE((v_s->>'total')::NUMERIC, 0),
        COALESCE((v_s->>'streichresultat_prz')::NUMERIC, 0),
        COALESCE(v_s->>'status', 'neutral'),
        COALESCE((v_s->>'is_junior')::BOOLEAN, false),
        COALESCE(v_s->'details', '{}'::jsonb),
        now()
      );
    END LOOP;
  END IF;

  SELECT jm_version, updated_at INTO v_new_version, v_updated_at
  FROM public.jm_seasons WHERE jahr = p_jahr;

  RETURN jsonb_build_object(
    'success', true,
    'jahr', p_jahr,
    'season_year', v_target_season_year,
    'jm_version', v_new_version,
    'updated_at', v_updated_at
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.save_jm_season_atomic(TEXT, BIGINT, JSONB, JSONB, JSONB, INTEGER) TO authenticated;

-- Interne Hilfsfunktion fuer Namensnormalisierung (Match-Fallback JM <-> Members)
CREATE OR REPLACE FUNCTION public._norm_shooter_name(p_name TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
SET search_path TO 'public', 'pg_temp'
AS $$
  SELECT regexp_replace(
    translate(lower(btrim(COALESCE(p_name, ''))), 'äöüéèà', 'aoueea'),
    '[^a-z0-9]', '', 'g'
  );
$$;

-- Interne Hilfsfunktion: Checkbox-Auswertung in raw_grid[0] (boolean true ODER string "TRUE"/"ja"/"x"/etc.)
CREATE OR REPLACE FUNCTION public._jm_is_checked(p_val JSONB)
RETURNS BOOLEAN
LANGUAGE sql
IMMUTABLE
SET search_path TO 'public', 'pg_temp'
AS $$
  SELECT CASE
    WHEN p_val IS NULL OR jsonb_typeof(p_val) = 'null' THEN false
    WHEN jsonb_typeof(p_val) = 'boolean' THEN (p_val)::BOOLEAN
    ELSE lower(btrim(p_val #>> '{}')) IN ('ja', 'j', 'x', '1', 'true', 'yes', '✓', '✔', '☑')
  END;
$$;

-- 4.9 Zentrale atomare SMM-RPC: Single-Write-Path fuer JM & Resultate
CREATE OR REPLACE FUNCTION public.save_smm_results_atomic(
  p_year INTEGER,
  p_source TEXT,
  p_rounds INTEGER[],
  p_expected_results_version BIGINT,
  p_expected_jm_version BIGINT,
  p_entries JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth', 'pg_temp'
AS $$
DECLARE
  v_jm public.jm_seasons;
  v_cs public.contest_seasons;
  v_win_res UUID;
  v_win_jm UUID;
  v_is_jm_source BOOLEAN;
  v_allowed_rounds INTEGER[];
  v_r INTEGER;
  v_entry JSONB;
  v_pn TEXT;
  v_seen_pns TEXT[] := ARRAY[]::TEXT[];
  v_key TEXT;
  v_rnd_key TEXT;
  v_rnd_int INTEGER;
  v_rnd_obj JSONB;
  v_pts_raw JSONB;
  v_pts_int INTEGER;
  v_team TEXT;
  v_name TEXT;
  v_stellung TEXT;
  v_member RECORD;
  v_contest_updated INT := 0;
  v_jm_updated INT := 0;
  v_skipped_outside_jm INT := 0;
  v_over_limit RECORD;

  -- JM Grid Recalculation
  v_grid JSONB;
  v_row0 JSONB;
  v_row2 JSONB;
  v_row3 JSONB;
  v_row4 JSONB;
  v_has_status BOOLEAN := false;
  v_off INT := 0;
  v_col_rang INT := 0;
  v_col_raw_start INT;
  v_col_top_start INT;
  v_col_top_pct_start INT;
  v_col_total INT;
  v_col_streich INT;
  v_col_first_comp INT;
  v_col_ausw1 INT;
  v_col_ausw2 INT;
  v_max_pts NUMERIC := 200;
  v_grid_len INT;
  v_row_idx INT;
  v_matched_row_idx INT;
  v_g_row JSONB;
  v_g_nach TEXT;
  v_g_vor TEXT;
  v_g_liz TEXT;
  v_mem_lic TEXT;
  v_scores NUMERIC[];
  v_top_scores NUMERIC[];
  v_top_pcts NUMERIC[];
  v_active_cols INT[] := ARRAY[]::INT[];
  v_active_count INT := 0;
  v_c INT;
  v_comp_title TEXT;
  v_pct_col INT;
  v_pct_val NUMERIC;
  v_valid_pcts NUMERIC[];
  v_total_pct NUMERIC;
  v_streich NUMERIC;
  v_final_total NUMERIC;
  v_jr_excl JSONB;
  v_jr_excl_norm TEXT[] := ARRAY[]::TEXT[];
  v_jr_pcts NUMERIC[];
  v_jr_active INT;
  v_jr_streich NUMERIC;
  v_jr_total NUMERIC;
  v_jr_max NUMERIC;
  v_new_schiessen JSONB;
  v_new_smm JSONB;
  v_s_item JSONB;
  v_s_name TEXT;
  v_s_idx INT;
  v_s_pct NUMERIC;
  v_shooter_rec RECORD;
  v_rank_rec RECORD;
  v_new_rank INT;
  v_new_results_version BIGINT;
  v_new_jm_version BIGINT;
  v_new_updated_at TIMESTAMPTZ;
  v_touched_jm_rows INT[] := ARRAY[]::INT[];
BEGIN
  -- 1. Quelle & RBAC
  IF p_source IN ('jm_import', 'jm_save') THEN
    v_is_jm_source := true;
    IF NOT (public.rbac_allows(ARRAY['jahresmeisterschaft.manage']) OR auth.has_role('admin'::public.app_role)) THEN
      RAISE EXCEPTION 'Keine Berechtigung fuer Jahresmeisterschaft SMM-Speicherung.'
        USING ERRCODE = '42501';
    END IF;
  ELSIF p_source IN ('resultate_import', 'resultate_save') THEN
    v_is_jm_source := false;
    IF NOT (public.rbac_allows(ARRAY['resultate.manage']) OR auth.has_role('admin'::public.app_role)) THEN
      RAISE EXCEPTION 'Keine Berechtigung fuer Resultate Mannschaft-Speicherung.'
        USING ERRCODE = '42501';
    END IF;
  ELSE
    RAISE EXCEPTION 'INVALID_SOURCE: Unbekannte Quelle "%".', p_source USING ERRCODE = '22023';
  END IF;

  -- 2. Runden-Parameter validieren (nicht leer, eindeutig, 1..7)
  IF p_rounds IS NULL OR COALESCE(array_length(p_rounds, 1), 0) = 0 THEN
    RAISE EXCEPTION 'INVALID_ROUND: p_rounds darf nicht leer sein.' USING ERRCODE = '22023';
  END IF;

  SELECT ARRAY(SELECT DISTINCT x ORDER BY x) INTO v_allowed_rounds FROM unnest(p_rounds) AS x;
  IF array_length(v_allowed_rounds, 1) <> array_length(p_rounds, 1) THEN
    RAISE EXCEPTION 'INVALID_ROUND: Doppelte Runden in p_rounds sind nicht erlaubt.' USING ERRCODE = '22023';
  END IF;

  FOREACH v_r IN ARRAY v_allowed_rounds LOOP
    IF v_r IS NULL OR v_r < 1 OR v_r > 7 THEN
      RAISE EXCEPTION 'INVALID_ROUND: Runde "%" liegt ausserhalb 1..7.', v_r USING ERRCODE = '22023';
    END IF;
  END LOOP;

  -- 3. Pflicht-Versionsparameter pruefen
  IF p_expected_results_version IS NULL OR p_expected_jm_version IS NULL THEN
    RAISE EXCEPTION 'CONFLICT_STALE_DATA: Erwartete Versionsnummern (results_version, jm_version) duerfen nicht NULL sein.'
      USING ERRCODE = '40001';
  END IF;

  -- 4. Deterministische Lock-Reihenfolge (Deadlock-Schutz): 1. jm_seasons, 2. contest_seasons
  SELECT * INTO v_jm
  FROM public.jm_seasons
  WHERE jahr = 'current'
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'SEASON_METADATA_MISSING: Aktive JM-Saison ("current") fehlt.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_cs
  FROM public.contest_seasons
  WHERE contest_type = 'mannschaft' AND year = p_year
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'SEASON_METADATA_MISSING: Kein Eintrag in contest_seasons fuer (mannschaft, %).', p_year
      USING ERRCODE = '42501';
  END IF;

  -- 5. Saison-Konsistenz & Statuspruefung
  IF v_jm.season_year <> p_year THEN
    RAISE EXCEPTION 'SEASON_MISMATCH: Aktive JM steht auf %, Anfrage gilt fuer %.', v_jm.season_year, p_year
      USING ERRCODE = '22023';
  END IF;

  IF v_cs.status = 'preparation' THEN
    RAISE EXCEPTION 'SEASON_NOT_ACTIVE: Mannschaftssaison % befindet sich noch in Vorbereitung.', p_year
      USING ERRCODE = '42501';
  END IF;

  IF v_cs.status = 'archived' THEN
    v_win_res := public.get_active_correction_window_id('resultate', 'mannschaft', p_year);
    IF v_win_res IS NULL THEN
      RAISE EXCEPTION 'ARCHIVED_SEASON_READONLY: Mannschaftssaison % ist archiviert.', p_year
        USING ERRCODE = '42501';
    END IF;
  END IF;

  IF v_jm.is_archived THEN
    v_win_jm := public.get_active_correction_window_id('jahresmeisterschaft', '', v_jm.season_year);
    IF v_win_jm IS NULL THEN
      RAISE EXCEPTION 'ARCHIVED_SEASON_READONLY: Jahresmeisterschaft % ist archiviert.', v_jm.season_year
        USING ERRCODE = '42501';
    END IF;
  END IF;

  -- 6. Optimistic-Lock-Pruefung auf BEIDEN Bereichen
  IF v_cs.results_version <> p_expected_results_version THEN
    RAISE EXCEPTION 'CONFLICT_STALE_DATA: Mannschaftsresultate % wurden zwischenzeitlich geaendert (erwartet Version %, aktuell %).',
      p_year, p_expected_results_version, v_cs.results_version
      USING ERRCODE = '40001';
  END IF;

  IF v_jm.jm_version <> p_expected_jm_version THEN
    RAISE EXCEPTION 'CONFLICT_STALE_DATA: Jahresmeisterschaft % wurde zwischenzeitlich geaendert (erwartet Version %, aktuell %).',
      v_jm.season_year, p_expected_jm_version, v_jm.jm_version
      USING ERRCODE = '40001';
  END IF;

  -- 7. Payload-Validierung (Schema, Duplikate, Members, Runden, Punktebereich 0..200)
  IF p_entries IS NULL OR jsonb_typeof(p_entries) <> 'array' THEN
    RAISE EXCEPTION 'INVALID_PAYLOAD: p_entries muss ein JSON-Array sein.' USING ERRCODE = '22023';
  END IF;

  FOR v_entry IN SELECT * FROM jsonb_array_elements(p_entries) LOOP
    -- Nur erlaubte Entry-Keys
    FOR v_key IN SELECT jsonb_object_keys(v_entry) LOOP
      IF v_key NOT IN ('person_number', 'name', 'stellung', 'rounds', 'is_auto_r2', 'is_auto_r3') THEN
        RAISE EXCEPTION 'INVALID_PAYLOAD_KEY: Unerlaubtes Feld "%" in p_entries.', v_key
          USING ERRCODE = '22023';
      END IF;
    END LOOP;

    v_pn := btrim(COALESCE(v_entry->>'person_number', ''));
    IF v_pn = '' THEN
      RAISE EXCEPTION 'INVALID_PERSON_NUMBER: person_number fehlt.' USING ERRCODE = '22023';
    END IF;

    IF v_pn = ANY(v_seen_pns) THEN
      RAISE EXCEPTION 'DUPLICATE_SHOOTER_IN_PAYLOAD: Schuetze "%" ist doppelt im Payload.', v_pn
        USING ERRCODE = '23505';
    END IF;
    v_seen_pns := array_append(v_seen_pns, v_pn);

    IF NOT EXISTS (SELECT 1 FROM public.members m WHERE m.person_number::TEXT = v_pn) THEN
      RAISE EXCEPTION 'INVALID_PERSON_NUMBER: Mitglied "%" existiert nicht in public.members.', v_pn
        USING ERRCODE = '22023';
    END IF;

    IF jsonb_typeof(COALESCE(v_entry->'rounds', '{}'::jsonb)) <> 'object' THEN
      RAISE EXCEPTION 'INVALID_PAYLOAD: rounds fuer "%" muss ein Objekt sein.', v_pn
        USING ERRCODE = '22023';
    END IF;

    FOR v_rnd_key, v_rnd_obj IN SELECT * FROM jsonb_each(v_entry->'rounds') LOOP
      IF v_rnd_key !~ '^[1-7]$' THEN
        RAISE EXCEPTION 'INVALID_ROUND: Ungueltiger Rundenschluessel "%".', v_rnd_key USING ERRCODE = '22023';
      END IF;
      v_rnd_int := v_rnd_key::INTEGER;
      IF NOT (v_rnd_int = ANY(v_allowed_rounds)) THEN
        RAISE EXCEPTION 'ROUND_NOT_ALLOWED: Runde % ist nicht in p_rounds freigegeben.', v_rnd_int
          USING ERRCODE = '22023';
      END IF;

      -- Nur erlaubte Runden-Keys
      FOR v_key IN SELECT jsonb_object_keys(v_rnd_obj) LOOP
        IF v_key NOT IN ('points', 'team') THEN
          RAISE EXCEPTION 'INVALID_PAYLOAD_KEY: Unerlaubtes Feld "%" in rounds.% .', v_key, v_rnd_key
            USING ERRCODE = '22023';
        END IF;
      END LOOP;

      v_pts_raw := v_rnd_obj->'points';
      IF v_pts_raw IS NOT NULL AND jsonb_typeof(v_pts_raw) <> 'null' THEN
        IF jsonb_typeof(v_pts_raw) = 'number' THEN
          IF (v_pts_raw)::NUMERIC <> trunc((v_pts_raw)::NUMERIC) THEN
            RAISE EXCEPTION 'INVALID_POINTS_RANGE: Punkte muessen ganzzahlig sein (Schuetze %, Runde %).', v_pn, v_rnd_int
              USING ERRCODE = '22023';
          END IF;
          v_pts_int := ((v_pts_raw)::NUMERIC)::INTEGER;
        ELSIF jsonb_typeof(v_pts_raw) = 'string' THEN
          IF btrim(v_pts_raw #>> '{}') = '' THEN
            v_pts_int := NULL;
          ELSIF btrim(v_pts_raw #>> '{}') ~ '^-?[0-9]+$' THEN
            v_pts_int := (btrim(v_pts_raw #>> '{}'))::INTEGER;
          ELSE
            RAISE EXCEPTION 'INVALID_POINTS_RANGE: Ungueltiger Punktwert "%" (Schuetze %, Runde %).',
              v_pts_raw #>> '{}', v_pn, v_rnd_int
              USING ERRCODE = '22023';
          END IF;
        ELSE
          RAISE EXCEPTION 'INVALID_POINTS_RANGE: Ungueltiger Typ fuer Punkte (Schuetze %, Runde %).', v_pn, v_rnd_int
            USING ERRCODE = '22023';
        END IF;

        IF v_pts_int IS NOT NULL AND (v_pts_int < 0 OR v_pts_int > 200) THEN
          RAISE EXCEPTION 'INVALID_POINTS_RANGE: Punkte % ausserhalb 0..200 (Schuetze %, Runde %).',
            v_pts_int, v_pn, v_rnd_int
            USING ERRCODE = '22023';
        END IF;
      END IF;
    END LOOP;
  END LOOP;

  -- 8. JM-Grid Metadaten laden
  v_grid := v_jm.raw_grid;
  v_row0 := COALESCE(v_grid->0, '[]'::jsonb);
  v_row2 := COALESCE(v_grid->2, '[]'::jsonb);
  v_row3 := COALESCE(v_grid->3, '[]'::jsonb);
  v_row4 := COALESCE(v_grid->4, '[]'::jsonb);
  v_grid_len := jsonb_array_length(v_grid);

  FOR v_c IN 0 .. GREATEST(jsonb_array_length(v_row4) - 1, 0) LOOP
    IF lower(btrim(COALESCE(v_row4->>v_c, ''))) = 'status' THEN
      v_has_status := true;
    END IF;
    IF lower(btrim(COALESCE(v_row4->>v_c, ''))) = 'rang' THEN
      v_col_rang := v_c;
    END IF;
  END LOOP;

  v_off := CASE WHEN v_has_status THEN 1 ELSE 0 END;
  v_col_first_comp := 6 + v_off;
  v_col_top_start := 9 + v_off;
  v_col_ausw1 := 14 + v_off;
  v_col_ausw2 := 15 + v_off;
  v_col_total := 18 + v_off;
  v_col_top_pct_start := 22 + v_off;
  v_col_streich := 31 + v_off;
  v_col_raw_start := 33 + v_off;

  v_max_pts := COALESCE(NULLIF(btrim(v_row3->>v_col_top_start), '')::NUMERIC, 200);
  IF v_max_pts <= 0 THEN v_max_pts := 200; END IF;

  -- Aktive Meisterschaftsspalten ermitteln (exakt wie JS recalculateJMRawGrid)
  FOR v_c IN v_col_first_comp .. (v_col_total - 1) LOOP
    v_comp_title := btrim(COALESCE(v_row2->>v_c, ''));
    IF v_comp_title <> '' AND lower(v_comp_title) <> 'leer' AND public._jm_is_checked(v_row0->v_c) THEN
      v_active_cols := array_append(v_active_cols, v_c);
    END IF;
  END LOOP;
  v_active_count := COALESCE(array_length(v_active_cols, 1), 0);

  -- 9. Eintraege in contest_results & jm_seasons.raw_grid schreiben
  FOR v_entry IN SELECT * FROM jsonb_array_elements(p_entries) LOOP
    v_pn := btrim(v_entry->>'person_number');
    SELECT person_number::TEXT AS pn, last_name, first_name, address_number
    INTO v_member
    FROM public.members WHERE person_number::TEXT = v_pn;

    v_name := COALESCE(NULLIF(btrim(v_entry->>'name'), ''), btrim(COALESCE(v_member.last_name, '') || ' ' || COALESCE(v_member.first_name, '')));
    v_stellung := COALESCE(NULLIF(btrim(v_entry->>'stellung'), ''), 'liegend');
    v_mem_lic := ltrim(regexp_replace(COALESCE(v_member.address_number::TEXT, ''), '[^0-9]', '', 'g'), '0');

    -- 9A. contest_results aktualisieren
    IF v_is_jm_source THEN
      -- FACHLICHE DATENHOHEIT: JM veraendert NIEMALS r1_team..r7_team, stellung, contest_setups, contest_teams!
      -- Keine Neuanlage (INSERT) und kein DELETE aus JM!
      IF EXISTS (
        SELECT 1 FROM public.contest_results cr
        WHERE cr.contest_type = 'mannschaft' AND cr.year = p_year AND cr.person_number = v_pn
      ) THEN
        FOR v_rnd_key, v_rnd_obj IN SELECT * FROM jsonb_each(v_entry->'rounds') LOOP
          IF NOT (v_rnd_obj ? 'points') THEN CONTINUE; END IF;
          v_rnd_int := v_rnd_key::INTEGER;
          v_pts_int := CASE
            WHEN v_rnd_obj->'points' IS NULL OR jsonb_typeof(v_rnd_obj->'points') = 'null' THEN NULL
            WHEN jsonb_typeof(v_rnd_obj->'points') = 'string' AND btrim(v_rnd_obj->>'points') = '' THEN NULL
            ELSE ((v_rnd_obj->>'points')::NUMERIC)::INTEGER
          END;
          EXECUTE format(
            'UPDATE public.contest_results SET r%s_p1 = $1, updated_at = now() WHERE contest_type = ''mannschaft'' AND year = $2 AND person_number = $3',
            v_rnd_int
          ) USING v_pts_int, p_year, v_pn;
        END LOOP;
        v_contest_updated := v_contest_updated + 1;
      END IF;
    ELSE
      -- Resultate-Quelle: Upsert Zeile + Update freigegebener Runden (Punkte + optional Team)
      INSERT INTO public.contest_results (id, contest_type, year, person_number, name, stellung, is_auto_r2, is_auto_r3)
      VALUES ('mannschaft_' || p_year || '_' || v_pn, 'mannschaft', p_year, v_pn, v_name, v_stellung,
              COALESCE((v_entry->>'is_auto_r2')::BOOLEAN, true),
              COALESCE((v_entry->>'is_auto_r3')::BOOLEAN, true))
      ON CONFLICT (contest_type, year, person_number) DO UPDATE
      SET name = EXCLUDED.name,
          stellung = EXCLUDED.stellung,
          is_auto_r2 = COALESCE((v_entry->>'is_auto_r2')::BOOLEAN, public.contest_results.is_auto_r2),
          is_auto_r3 = COALESCE((v_entry->>'is_auto_r3')::BOOLEAN, public.contest_results.is_auto_r3),
          updated_at = now();

      FOR v_rnd_key, v_rnd_obj IN SELECT * FROM jsonb_each(v_entry->'rounds') LOOP
        v_rnd_int := v_rnd_key::INTEGER;
        IF v_rnd_obj ? 'points' THEN
          v_pts_int := CASE
            WHEN v_rnd_obj->'points' IS NULL OR jsonb_typeof(v_rnd_obj->'points') = 'null' THEN NULL
            WHEN jsonb_typeof(v_rnd_obj->'points') = 'string' AND btrim(v_rnd_obj->>'points') = '' THEN NULL
            ELSE ((v_rnd_obj->>'points')::NUMERIC)::INTEGER
          END;
          EXECUTE format(
            'UPDATE public.contest_results SET r%s_p1 = $1, updated_at = now() WHERE contest_type = ''mannschaft'' AND year = $2 AND person_number = $3',
            v_rnd_int
          ) USING v_pts_int, p_year, v_pn;
        END IF;

        IF v_rnd_obj ? 'team' THEN
          v_team := btrim(COALESCE(v_rnd_obj->>'team', ''));
          IF v_team = 'Pool' THEN v_team := ''; END IF;
          EXECUTE format(
            'UPDATE public.contest_results SET r%s_team = $1, updated_at = now() WHERE contest_type = ''mannschaft'' AND year = $2 AND person_number = $3',
            v_rnd_int
          ) USING v_team, p_year, v_pn;
        END IF;
      END LOOP;
      v_contest_updated := v_contest_updated + 1;
    END IF;

    -- 9B. Matching JM-Zeile suchen (ausschliesslich SMM-Rohrunden in v_allowed_rounds mutieren!)
    v_matched_row_idx := NULL;
    FOR v_row_idx IN 5 .. (v_grid_len - 1) LOOP
      IF v_row_idx IN (13, 14) THEN CONTINUE; END IF;
      v_g_row := v_grid->v_row_idx;
      IF v_g_row IS NULL OR jsonb_typeof(v_g_row) <> 'array' THEN CONTINUE; END IF;
      v_g_nach := btrim(COALESCE(v_g_row->>1, ''));
      v_g_vor := btrim(COALESCE(v_g_row->>2, ''));
      IF v_g_nach = '' AND v_g_vor = '' THEN CONTINUE; END IF;

      v_g_liz := ltrim(regexp_replace(COALESCE(v_g_row->>4, ''), '[^0-9]', '', 'g'), '0');
      IF v_mem_lic <> '' AND v_g_liz <> '' AND v_mem_lic = v_g_liz THEN
        v_matched_row_idx := v_row_idx;
        EXIT;
      END IF;
    END LOOP;

    IF v_matched_row_idx IS NULL THEN
      FOR v_row_idx IN 5 .. (v_grid_len - 1) LOOP
        IF v_row_idx IN (13, 14) THEN CONTINUE; END IF;
        v_g_row := v_grid->v_row_idx;
        IF v_g_row IS NULL OR jsonb_typeof(v_g_row) <> 'array' THEN CONTINUE; END IF;
        v_g_nach := btrim(COALESCE(v_g_row->>1, ''));
        v_g_vor := btrim(COALESCE(v_g_row->>2, ''));
        IF v_g_nach = '' AND v_g_vor = '' THEN CONTINUE; END IF;

        IF public._norm_shooter_name(v_g_nach || ' ' || v_g_vor) IN (
             public._norm_shooter_name(v_member.last_name || ' ' || v_member.first_name),
             public._norm_shooter_name(v_member.first_name || ' ' || v_member.last_name),
             public._norm_shooter_name(v_name)
           )
           OR public._norm_shooter_name(v_g_vor || ' ' || v_g_nach) IN (
             public._norm_shooter_name(v_member.last_name || ' ' || v_member.first_name),
             public._norm_shooter_name(v_member.first_name || ' ' || v_member.last_name),
             public._norm_shooter_name(v_name)
           )
        THEN
          v_matched_row_idx := v_row_idx;
          EXIT;
        END IF;
      END LOOP;
    END IF;

    IF v_matched_row_idx IS NULL THEN
      v_skipped_outside_jm := v_skipped_outside_jm + 1;
      CONTINUE;
    END IF;

    -- Nur SMM-Rohrunden in v_allowed_rounds schreiben
    FOR v_rnd_key, v_rnd_obj IN SELECT * FROM jsonb_each(v_entry->'rounds') LOOP
      IF NOT (v_rnd_obj ? 'points') THEN CONTINUE; END IF;
      v_rnd_int := v_rnd_key::INTEGER;
      v_pts_int := CASE
        WHEN v_rnd_obj->'points' IS NULL OR jsonb_typeof(v_rnd_obj->'points') = 'null' THEN NULL
        WHEN jsonb_typeof(v_rnd_obj->'points') = 'string' AND btrim(v_rnd_obj->>'points') = '' THEN NULL
        ELSE ((v_rnd_obj->>'points')::NUMERIC)::INTEGER
      END;

      v_grid := jsonb_set(
        v_grid,
        ARRAY[v_matched_row_idx::TEXT, (v_col_raw_start + v_rnd_int - 1)::TEXT],
        CASE WHEN v_pts_int IS NULL THEN '""'::jsonb ELSE to_jsonb(v_pts_int) END,
        true
      );
    END LOOP;

    IF NOT (v_matched_row_idx = ANY(v_touched_jm_rows)) THEN
      v_touched_jm_rows := array_append(v_touched_jm_rows, v_matched_row_idx);
    END IF;
    v_jm_updated := v_jm_updated + 1;
  END LOOP;

  -- 10. Serverseitige Team-Limit-Pruefung fuer Resultate-Writes (max 8 pro Team/Runde, Pool frei)
  IF NOT v_is_jm_source THEN
    FOREACH v_r IN ARRAY v_allowed_rounds LOOP
      EXECUTE format(
        'SELECT r%s_team AS team_name, count(*)::INT AS cnt FROM public.contest_results
         WHERE contest_type = ''mannschaft'' AND year = $1
           AND r%s_team IS NOT NULL AND btrim(r%s_team) <> '''' AND btrim(r%s_team) <> ''Pool''
         GROUP BY r%s_team HAVING count(*) > 8 LIMIT 1',
        v_r, v_r, v_r, v_r, v_r
      ) INTO v_over_limit USING p_year;

      IF v_over_limit.team_name IS NOT NULL THEN
        RAISE EXCEPTION 'TEAM_LIMIT_EXCEEDED: Runde % - Team "%" hat % Schuetzen (max. 8 erlaubt).',
          v_r, v_over_limit.team_name, v_over_limit.cnt
          USING ERRCODE = '22023';
      END IF;
    END LOOP;
  END IF;

  -- 11. JM-Neuberechnung ausschliesslich SMM-abhaengiger Felder (nur wenn mindestens 1 JM-Zeile beruehrt)
  IF COALESCE(array_length(v_touched_jm_rows, 1), 0) > 0 THEN
    -- Junior Exclusions normalisieren
    v_jr_excl := COALESCE(v_jm.junior_exclusions, '[]'::jsonb);
    IF jsonb_typeof(v_jr_excl) = 'array' THEN
      SELECT COALESCE(array_agg(DISTINCT lower(btrim(x))), ARRAY[]::TEXT[])
      INTO v_jr_excl_norm
      FROM jsonb_array_elements_text(v_jr_excl) AS x
      WHERE btrim(x) <> '';
    END IF;

    FOREACH v_row_idx IN ARRAY v_touched_jm_rows LOOP
      v_g_row := v_grid->v_row_idx;

      -- 11A. Top-4 aus den 7 SMM-Rohrunden
      v_scores := ARRAY[]::NUMERIC[];
      FOR v_r IN 1 .. 7 LOOP
        IF NULLIF(btrim(COALESCE(v_g_row->>(v_col_raw_start + v_r - 1), '')), '') IS NOT NULL THEN
          BEGIN
            IF (btrim(v_g_row->>(v_col_raw_start + v_r - 1)))::NUMERIC > 0 THEN
              v_scores := array_append(v_scores, (btrim(v_g_row->>(v_col_raw_start + v_r - 1)))::NUMERIC);
            END IF;
          EXCEPTION WHEN OTHERS THEN NULL;
          END;
        END IF;
      END LOOP;

      SELECT COALESCE(array_agg(x ORDER BY x DESC), ARRAY[]::NUMERIC[])
      INTO v_top_scores
      FROM (SELECT unnest(v_scores) AS x ORDER BY x DESC LIMIT 4) t;

      v_top_pcts := ARRAY[]::NUMERIC[];
      FOR v_r IN 1 .. 4 LOOP
        IF v_top_scores[v_r] IS NOT NULL AND v_top_scores[v_r] > 0 THEN
          v_pct_val := trim_scale(round(((v_top_scores[v_r] / v_max_pts) * 100)::NUMERIC, 2));
          v_top_pcts := array_append(v_top_pcts, v_pct_val);
          v_grid := jsonb_set(v_grid, ARRAY[v_row_idx::TEXT, (v_col_top_start + v_r - 1)::TEXT], to_jsonb(trim_scale(v_top_scores[v_r])), true);
          v_grid := jsonb_set(v_grid, ARRAY[v_row_idx::TEXT, (v_col_top_pct_start + v_r - 1)::TEXT], to_jsonb(v_pct_val), true);
        ELSE
          v_top_pcts := array_append(v_top_pcts, NULL::NUMERIC);
          v_grid := jsonb_set(v_grid, ARRAY[v_row_idx::TEXT, (v_col_top_start + v_r - 1)::TEXT], '""'::jsonb, true);
          v_grid := jsonb_set(v_grid, ARRAY[v_row_idx::TEXT, (v_col_top_pct_start + v_r - 1)::TEXT], '""'::jsonb, true);
        END IF;
      END LOOP;

      -- 11B. Total & Streichresultat berechnen (NICHT-SMM Prozentwerte unveraendert aus bestehender Grid-Prozentspalte lesen!)
      v_g_row := v_grid->v_row_idx;
      v_valid_pcts := ARRAY[]::NUMERIC[];
      v_total_pct := 0;

      FOREACH v_c IN ARRAY v_active_cols LOOP
        v_comp_title := lower(btrim(COALESCE(v_row2->>v_c, '')));
        v_pct_col := -1;
        FOR v_s_idx IN (v_col_total + 1) .. (jsonb_array_length(v_row2) - 1) LOOP
          IF lower(btrim(COALESCE(v_row2->>v_s_idx, ''))) = (v_comp_title || ' %') THEN
            v_pct_col := v_s_idx;
            EXIT;
          END IF;
        END LOOP;

        v_pct_val := 0;
        IF v_pct_col <> -1 AND NULLIF(btrim(COALESCE(v_g_row->>v_pct_col, '')), '') IS NOT NULL THEN
          BEGIN
            v_pct_val := (replace(btrim(v_g_row->>v_pct_col), ',', '.'))::NUMERIC;
          EXCEPTION WHEN OTHERS THEN
            v_pct_val := 0;
          END;
        END IF;

        IF v_pct_val > 0 THEN
          v_valid_pcts := array_append(v_valid_pcts, v_pct_val);
        END IF;
        v_total_pct := v_total_pct + v_pct_val;
      END LOOP;

      v_streich := 0;
      IF v_active_count > 1 AND COALESCE(array_length(v_valid_pcts, 1), 0) >= v_active_count THEN
        SELECT MIN(x) INTO v_streich FROM unnest(v_valid_pcts) AS x;
      END IF;
      v_streich := COALESCE(v_streich, 0);
      v_final_total := GREATEST(0, round((v_total_pct - v_streich)::NUMERIC, 2));

      v_grid := jsonb_set(v_grid, ARRAY[v_row_idx::TEXT, v_col_streich::TEXT], to_jsonb(trim_scale(round(v_streich::NUMERIC, 2))), true);
      v_grid := jsonb_set(v_grid, ARRAY[v_row_idx::TEXT, v_col_total::TEXT], to_jsonb(trim_scale(v_final_total)), true);

      -- 11C. Zugehoerige jm_shooters-Zeile gezielt aktualisieren (auswaerts & Nicht-SMM-Eintraege bleiben 100% erhalten!)
      v_g_liz := ltrim(regexp_replace(COALESCE(v_g_row->>4, ''), '[^0-9]', '', 'g'), '0');
      v_shooter_rec := NULL;
      IF v_g_liz <> '' THEN
        SELECT * INTO v_shooter_rec
        FROM public.jm_shooters js
        WHERE js.jahr = 'current'
          AND ltrim(regexp_replace(COALESCE(js.person_number, ''), '[^0-9]', '', 'g'), '0') = v_g_liz
        LIMIT 1;
      END IF;

      IF v_shooter_rec IS NULL OR v_shooter_rec.id IS NULL THEN
        SELECT * INTO v_shooter_rec
        FROM public.jm_shooters js
        WHERE js.jahr = 'current'
          AND js.id ~ ('^current_L[12]_' || v_row_idx::TEXT || '_')
        LIMIT 1;
      END IF;

      IF v_shooter_rec.id IS NOT NULL THEN
        -- details.mannschaft (7 Rohrunden)
        v_new_smm := jsonb_build_array();
        FOR v_r IN 1 .. 7 LOOP
          v_new_smm := v_new_smm || jsonb_build_array(jsonb_build_object(
            'name', 'Mannschaft #' || v_r,
            'punkte', COALESCE(NULLIF(btrim(COALESCE(v_g_row->>(v_col_raw_start + v_r - 1), '')), '')::NUMERIC, 0)
          ));
        END LOOP;

        -- details.schiessen: NUR Eintraege Mannschaft #1..#4 aktualisieren, alles andere unveraendert belassen!
        v_new_schiessen := '[]'::jsonb;
        v_jr_pcts := ARRAY[]::NUMERIC[];
        v_jr_active := 0;

        FOR v_s_item IN SELECT * FROM jsonb_array_elements(COALESCE(v_shooter_rec.details->'schiessen', '[]'::jsonb)) LOOP
          v_s_name := COALESCE(v_s_item->>'name', '');
          IF lower(btrim(v_s_name)) ~ '^mannschaft #[1-4]$' THEN
            v_r := substring(v_s_name from '[1-4]')::INTEGER;
            v_s_pct := COALESCE(v_top_pcts[v_r], 0);
            v_s_item := jsonb_build_object(
              'name', v_s_name,
              'punkte', COALESCE(trim_scale(v_top_scores[v_r]), 0),
              'prozent', trim_scale(v_s_pct)
            );
          ELSE
            v_s_pct := COALESCE((v_s_item->>'prozent')::NUMERIC, 0);
          END IF;

          v_new_schiessen := v_new_schiessen || jsonb_build_array(v_s_item);

          -- Junioren-Neuberechnung exakt wie jmComputeJuniorFromSchiessen
          IF btrim(v_s_name) <> ''
             AND lower(btrim(v_s_name)) <> 'leer'
             AND NOT (lower(btrim(v_s_name)) = ANY(v_jr_excl_norm))
             AND NOT (lower(btrim(v_s_name)) LIKE 'mannschaft%' AND (
                 'mannschaft' = ANY(v_jr_excl_norm) OR
                 'mannschaftsschießen' = ANY(v_jr_excl_norm) OR
                 'mannschaftsschiessen' = ANY(v_jr_excl_norm)
             ))
          THEN
            v_jr_active := v_jr_active + 1;
            IF round(v_s_pct, 2) > 0 THEN
              v_jr_pcts := array_append(v_jr_pcts, round(v_s_pct, 2));
            END IF;
          END IF;
        END LOOP;

        v_jr_max := CASE WHEN v_jr_active > 1 THEN (v_jr_active - 1) * 100 ELSE v_jr_active * 100 END;
        v_jr_streich := 0;
        IF v_jr_active > 1 AND COALESCE(array_length(v_jr_pcts, 1), 0) >= v_jr_active THEN
          SELECT MIN(x) INTO v_jr_streich FROM unnest(v_jr_pcts) AS x;
        END IF;
        v_jr_total := GREATEST(0, round((COALESCE((SELECT SUM(x) FROM unnest(v_jr_pcts) AS x), 0) - COALESCE(v_jr_streich, 0))::NUMERIC, 2));

        UPDATE public.jm_shooters
        SET total = round(v_final_total, 2),
            streichresultat_prz = round(v_streich, 2),
            details = jsonb_set(
              jsonb_set(
                jsonb_set(
                  jsonb_set(
                    jsonb_set(details, '{mannschaft}', v_new_smm, true),
                    '{schiessen}', v_new_schiessen, true
                  ),
                  '{junior_max_total_prz}', to_jsonb(trim_scale(v_jr_max)), true
                ),
                '{junior_streichresultat_prz}', to_jsonb(trim_scale(round(COALESCE(v_jr_streich, 0), 2))), true
              ),
              '{junior_total}', to_jsonb(trim_scale(v_jr_total)), true
            ),
            updated_at = now()
        WHERE id = v_shooter_rec.id;
      END IF;
    END LOOP;

    -- 11D. Dynamische Rangierung in raw_grid[r][v_col_rang] (Liga 1: 5..12, Liga 2: 15..Ende)
    v_new_rank := 0;
    FOR v_rank_rec IN
      SELECT r_idx
      FROM generate_series(5, LEAST(12, v_grid_len - 1)) AS r_idx
      WHERE jsonb_typeof(v_grid->r_idx) = 'array'
        AND (btrim(COALESCE(v_grid->r_idx->>1, '')) <> '' OR btrim(COALESCE(v_grid->r_idx->>2, '')) <> '')
      ORDER BY COALESCE(NULLIF(btrim(COALESCE(v_grid->r_idx->>v_col_total, '')), '')::NUMERIC, 0) DESC, r_idx ASC
    LOOP
      v_new_rank := v_new_rank + 1;
      v_grid := jsonb_set(v_grid, ARRAY[v_rank_rec.r_idx::TEXT, v_col_rang::TEXT], to_jsonb(v_new_rank::TEXT), true);
    END LOOP;

    v_new_rank := 0;
    FOR v_rank_rec IN
      SELECT r_idx
      FROM generate_series(15, v_grid_len - 1) AS r_idx
      WHERE jsonb_typeof(v_grid->r_idx) = 'array'
        AND (btrim(COALESCE(v_grid->r_idx->>1, '')) <> '' OR btrim(COALESCE(v_grid->r_idx->>2, '')) <> '')
      ORDER BY COALESCE(NULLIF(btrim(COALESCE(v_grid->r_idx->>v_col_total, '')), '')::NUMERIC, 0) DESC, r_idx ASC
    LOOP
      v_new_rank := v_new_rank + 1;
      v_grid := jsonb_set(v_grid, ARRAY[v_rank_rec.r_idx::TEXT, v_col_rang::TEXT], to_jsonb(v_new_rank::TEXT), true);
    END LOOP;

    -- 11E. Dynamische Rangierung & Auf-/Abstiegsstatus in jm_shooters ('current')
    WITH ranked AS (
      SELECT id,
             liga,
             row_number() OVER (PARTITION BY liga ORDER BY total DESC, id ASC)::INT AS new_rang
      FROM public.jm_shooters
      WHERE jahr = 'current'
    )
    UPDATE public.jm_shooters js
    SET rang = r.new_rang,
        status = CASE
          WHEN r.liga = 1 AND r.new_rang >= 7 THEN 'abstieg'
          WHEN r.liga = 2 AND r.new_rang <= 2 THEN 'aufstieg'
          ELSE 'neutral'
        END
    FROM ranked r
    WHERE js.id = r.id
      AND (js.rang IS DISTINCT FROM r.new_rang OR js.status IS DISTINCT FROM CASE
          WHEN r.liga = 1 AND r.new_rang >= 7 THEN 'abstieg'
          WHEN r.liga = 2 AND r.new_rang <= 2 THEN 'aufstieg'
          ELSE 'neutral'
        END);

    -- 11F. jm_seasons ('current') speichern (erhoeht jm_version genau +1 via Trigger A!)
    UPDATE public.jm_seasons
    SET raw_grid = v_grid,
        updated_at = now()
    WHERE jahr = 'current';
  END IF;

  SELECT results_version INTO v_new_results_version
  FROM public.contest_seasons WHERE contest_type = 'mannschaft' AND year = p_year;

  SELECT jm_version, updated_at INTO v_new_jm_version, v_new_updated_at
  FROM public.jm_seasons WHERE jahr = 'current';

  RETURN jsonb_build_object(
    'success', true,
    'year', p_year,
    'source', p_source,
    'results_version', v_new_results_version,
    'jm_version', v_new_jm_version,
    'contest_updated', v_contest_updated,
    'jm_updated', v_jm_updated,
    'skipped_outside_jm', v_skipped_outside_jm,
    'updated_at', v_new_updated_at
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.save_smm_results_atomic(INTEGER, TEXT, INTEGER[], BIGINT, BIGINT, JSONB) TO authenticated;

-- 4.10 Bestehende RPC sync_jm_to_contest_mannschaft haerten (nur active / Admin-Fenster, kein CURRENT_DATE, p_sync_teams default false)
DROP FUNCTION IF EXISTS public.sync_jm_to_contest_mannschaft(INTEGER);
CREATE OR REPLACE FUNCTION public.sync_jm_to_contest_mannschaft(
  p_year INTEGER DEFAULT NULL,
  p_sync_teams BOOLEAN DEFAULT false
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth', 'pg_temp'
AS $$
DECLARE
  v_target_year INTEGER;
  v_cs public.contest_seasons;
  v_jm public.jm_seasons;
  v_win_res UUID;
  v_updated_count INT := 0;
  v_moved_to_pool INT := 0;
  v_deleted_count INT := 0;
  v_setup_count INT := 0;
  r RECORD;
  v_p1 INT; v_p2 INT; v_p3 INT; v_p4 INT; v_p5 INT; v_p6 INT; v_p7 INT;
  v_has_points BOOLEAN;
BEGIN
  IF NOT (COALESCE(auth.role(), '') = 'service_role'
          OR session_user IN ('postgres', 'supabase_admin')
          OR public.rbac_allows(ARRAY['jahresmeisterschaft.manage', 'resultate.manage', 'manager.manage'])
          OR auth.has_role('admin'::public.app_role)) THEN
    RAISE EXCEPTION 'Keine Berechtigung fuer Mannschafts-Synchronisation.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_jm FROM public.jm_seasons WHERE jahr = 'current';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'SEASON_METADATA_MISSING: Aktive JM-Saison ("current") fehlt.' USING ERRCODE = '42501';
  END IF;

  v_target_year := COALESCE(p_year, v_jm.season_year);

  SELECT * INTO v_cs FROM public.contest_seasons
  WHERE contest_type = 'mannschaft' AND year = v_target_year
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'SEASON_METADATA_MISSING: Kein Eintrag in contest_seasons fuer (mannschaft, %).', v_target_year
      USING ERRCODE = '42501';
  END IF;

  IF v_cs.status = 'preparation' THEN
    RAISE EXCEPTION 'SEASON_NOT_ACTIVE: Vorbereitungssaison % darf nicht aus JM synchronisiert werden.', v_target_year
      USING ERRCODE = '42501';
  END IF;

  IF v_cs.status = 'archived' THEN
    v_win_res := public.get_active_correction_window_id('resultate', 'mannschaft', v_target_year);
    IF v_win_res IS NULL THEN
      RAISE EXCEPTION 'ARCHIVED_SEASON_READONLY: Mannschaftssaison % ist archiviert (Sync abgelehnt).', v_target_year
        USING ERRCODE = '42501';
    END IF;
  END IF;

  IF v_jm.season_year <> v_target_year THEN
    RAISE EXCEPTION 'SEASON_MISMATCH: Aktive JM steht auf %, angefordert wurde %.', v_jm.season_year, v_target_year
      USING ERRCODE = '22023';
  END IF;

  -- Optionaler Team-Manager-Abgleich NUR wenn explizit p_sync_teams = true
  IF p_sync_teams THEN
    SELECT COUNT(*) INTO v_setup_count
    FROM public.contest_setups
    WHERE contest_type = 'mannschaft' AND year = v_target_year AND team IS NOT NULL AND TRIM(team) != '';

    IF v_setup_count > 0 THEN
      INSERT INTO public.contest_results (
        id, contest_type, year, person_number, name, stellung,
        r1_team, r2_team, r3_team, r4_team, r5_team, r6_team, r7_team,
        is_auto_r2, is_auto_r3
      )
      SELECT
        'mannschaft_' || v_target_year || '_' || s.person_number,
        'mannschaft', v_target_year, s.person_number, s.name, COALESCE(s.stellung, 'liegend'),
        s.team, s.team, s.team, s.team, s.team, s.team, s.team, true, true
      FROM public.contest_setups s
      WHERE s.contest_type = 'mannschaft' AND s.year = v_target_year AND s.team IS NOT NULL AND TRIM(s.team) != ''
      ON CONFLICT (contest_type, year, person_number) DO UPDATE
      SET name = EXCLUDED.name,
          r1_team = EXCLUDED.r1_team, r2_team = EXCLUDED.r2_team, r3_team = EXCLUDED.r3_team,
          r4_team = EXCLUDED.r4_team, r5_team = EXCLUDED.r5_team, r6_team = EXCLUDED.r6_team,
          r7_team = EXCLUDED.r7_team, updated_at = now();

      FOR r IN
        SELECT cr.id,
               ((cr.r1_p1 IS NOT NULL AND cr.r1_p1 > 0) OR (cr.r2_p1 IS NOT NULL AND cr.r2_p1 > 0) OR
                (cr.r3_p1 IS NOT NULL AND cr.r3_p1 > 0) OR (cr.r4_p1 IS NOT NULL AND cr.r4_p1 > 0) OR
                (cr.r5_p1 IS NOT NULL AND cr.r5_p1 > 0) OR (cr.r6_p1 IS NOT NULL AND cr.r6_p1 > 0) OR
                (cr.r7_p1 IS NOT NULL AND cr.r7_p1 > 0)) AS has_contest_pts
        FROM public.contest_results cr
        WHERE cr.contest_type = 'mannschaft' AND cr.year = v_target_year
          AND cr.person_number NOT IN (
            SELECT s.person_number FROM public.contest_setups s
            WHERE s.contest_type = 'mannschaft' AND s.year = v_target_year AND s.team IS NOT NULL AND TRIM(s.team) != ''
          )
      LOOP
        IF r.has_contest_pts THEN
          UPDATE public.contest_results
          SET r1_team = '', r2_team = '', r3_team = '', r4_team = '', r5_team = '', r6_team = '', r7_team = '', updated_at = now()
          WHERE id = r.id;
          v_moved_to_pool := v_moved_to_pool + 1;
        ELSE
          DELETE FROM public.contest_results WHERE id = r.id;
          v_deleted_count := v_deleted_count + 1;
        END IF;
      END LOOP;
    END IF;
  END IF;

  -- Punkte-Abgleich ueber members (Lizenz) oder Name
  FOR r IN
    SELECT cr.id, j.details->'mannschaft' AS smm
    FROM public.contest_results cr
    LEFT JOIN public.members m ON m.person_number::TEXT = cr.person_number
    JOIN public.jm_shooters j
      ON j.jahr = 'current'
     AND (
       (m.address_number IS NOT NULL AND ltrim(regexp_replace(m.address_number::TEXT, '[^0-9]', '', 'g'), '0') = ltrim(regexp_replace(COALESCE(j.person_number, ''), '[^0-9]', '', 'g'), '0') AND ltrim(regexp_replace(m.address_number::TEXT, '[^0-9]', '', 'g'), '0') <> '')
       OR TRIM(LOWER(j.name)) = TRIM(LOWER(cr.name))
     )
    WHERE cr.contest_type = 'mannschaft' AND cr.year = v_target_year
      AND (j.details->'mannschaft') IS NOT NULL
      AND jsonb_array_length(j.details->'mannschaft') > 0
  LOOP
    v_p1 := NULLIF((r.smm->0->>'punkte')::INT, 0);
    v_p2 := NULLIF((r.smm->1->>'punkte')::INT, 0);
    v_p3 := NULLIF((r.smm->2->>'punkte')::INT, 0);
    v_p4 := NULLIF((r.smm->3->>'punkte')::INT, 0);
    v_p5 := NULLIF((r.smm->4->>'punkte')::INT, 0);
    v_p6 := NULLIF((r.smm->5->>'punkte')::INT, 0);
    v_p7 := NULLIF((r.smm->6->>'punkte')::INT, 0);

    UPDATE public.contest_results
    SET r1_p1 = COALESCE(v_p1, r1_p1), r2_p1 = COALESCE(v_p2, r2_p1), r3_p1 = COALESCE(v_p3, r3_p1),
        r4_p1 = COALESCE(v_p4, r4_p1), r5_p1 = COALESCE(v_p5, r5_p1), r6_p1 = COALESCE(v_p6, r6_p1),
        r7_p1 = COALESCE(v_p7, r7_p1), updated_at = now()
    WHERE id = r.id;

    v_updated_count := v_updated_count + 1;
  END LOOP;

  RETURN jsonb_build_object(
    'success', true,
    'year', v_target_year,
    'sync_teams', p_sync_teams,
    'setups_checked', v_setup_count,
    'updated_count', v_updated_count,
    'moved_to_pool_count', v_moved_to_pool,
    'deleted_count', v_deleted_count,
    'timestamp', now()
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.sync_jm_to_contest_mannschaft(INTEGER, BOOLEAN) TO authenticated;

COMMIT;
