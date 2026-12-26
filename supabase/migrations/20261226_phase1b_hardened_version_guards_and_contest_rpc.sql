-- ==============================================================================
-- 20261226_phase1b_hardened_version_guards_and_contest_rpc.sql
-- Migration A (Schritt 1): Eigenstaendige Sicherheitskorrektur fuer
--   1. Manipulationssicheren Versionsschutz (xid8 + private Claim-Schema)
--   2. Audit-Unveraenderbarkeit (ROW + TRUNCATE Trigger + REVOKE)
--   3. Verteidigung in der Tiefe auf Lifecycle- & Audit-Tabellenrechten
--   4. Haertung bestehender RPCs (Lock-Reihenfolge & SMM-UND-RBAC)
--   5. Neue atomare Schreib-RPC save_contest_results_atomic() (SGM & Grenzland)
--   6. Neue spaltenisolierte RPC save_jm_competition_results_atomic()
--
-- Hinweis: Migration B (Resultate-Mail-Inbox) ist NICHT Teil dieser Migration.
-- ==============================================================================

BEGIN;

-- ==============================================================================
-- 1. PRIVATES CLAIM-SCHEMA & NATIVE xid8-SPALTEN
-- ==============================================================================

CREATE SCHEMA IF NOT EXISTS private AUTHORIZATION postgres;
REVOKE ALL PRIVILEGES ON SCHEMA private FROM PUBLIC, anon, authenticated, service_role, authenticator;

CREATE TABLE IF NOT EXISTS private.internal_version_bump_claims (
  xid xid8 NOT NULL,
  scope TEXT NOT NULL CHECK (scope IN ('jm', 'contest_results', 'contest_setup')),
  season_key TEXT NOT NULL,
  PRIMARY KEY (xid, scope, season_key)
);

ALTER TABLE private.internal_version_bump_claims OWNER TO postgres;
REVOKE ALL PRIVILEGES ON TABLE private.internal_version_bump_claims FROM PUBLIC, anon, authenticated, service_role, authenticator;

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA private
  REVOKE ALL ON TABLES FROM PUBLIC, anon, authenticated, service_role, authenticator;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA private
  REVOKE ALL ON FUNCTIONS FROM PUBLIC, anon, authenticated, service_role, authenticator;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA private
  REVOKE ALL ON SEQUENCES FROM PUBLIC, anon, authenticated, service_role, authenticator;

ALTER TABLE public.jm_seasons
  ADD COLUMN IF NOT EXISTS last_jm_bump_xid xid8;

ALTER TABLE public.contest_seasons
  ADD COLUMN IF NOT EXISTS last_results_bump_xid xid8,
  ADD COLUMN IF NOT EXISTS last_setup_bump_xid xid8;


-- ==============================================================================
-- 2. VERTEIDIGUNG IN DER TIEFE: TABELLENRECHTE LIFECYCLE & AUDIT
-- ==============================================================================

REVOKE ALL ON public.contest_seasons FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.contest_seasons TO anon, authenticated;

REVOKE ALL ON public.season_audit_logs FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.season_audit_logs TO authenticated;
REVOKE UPDATE, DELETE, TRUNCATE ON public.season_audit_logs FROM service_role;

REVOKE ALL ON public.season_unlock_windows FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.season_unlock_windows TO authenticated;


-- ==============================================================================
-- 3. AUDIT-UNVERAENDERBARKEIT (public.season_audit_logs)
--    Schuetzt gegen UPDATE, DELETE und TRUNCATE durch Anwendungsrollen
--    einschliesslich service_role (Superuser ist separate Vertrauensgrenze).
-- ==============================================================================

CREATE OR REPLACE FUNCTION public.trg_fn_audit_log_immutable()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path TO 'public', 'pg_temp'
AS $$
BEGIN
  RAISE EXCEPTION 'AUDIT_LOG_IMMUTABLE: Tabelle "%" ist unveraenderlich (% abgelehnt).',
    TG_TABLE_NAME, TG_OP
    USING ERRCODE = '42501';
END;
$$;

ALTER FUNCTION public.trg_fn_audit_log_immutable() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.trg_fn_audit_log_immutable() FROM PUBLIC, anon, authenticated, service_role, authenticator;

DROP TRIGGER IF EXISTS trg_season_audit_logs_immutable_row ON public.season_audit_logs;
CREATE TRIGGER trg_season_audit_logs_immutable_row
  BEFORE UPDATE OR DELETE ON public.season_audit_logs
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_audit_log_immutable();

DROP TRIGGER IF EXISTS trg_season_audit_logs_immutable_truncate ON public.season_audit_logs;
CREATE TRIGGER trg_season_audit_logs_immutable_truncate
  BEFORE TRUNCATE ON public.season_audit_logs
  FOR EACH STATEMENT
  EXECUTE FUNCTION public.trg_fn_audit_log_immutable();


-- ==============================================================================
-- 4. MANIPULATIONSSICHERE TRIGGER: jm_seasons & jm_shooters
--    Vollstaendige Abloesung saemtlicher app.*-GUCs durch xid8 + private Claims.
-- ==============================================================================

-- 4.1 Archivschutz jm_seasons (kein GUC-Bypass, strikte TG_OP-Trennung)
CREATE OR REPLACE FUNCTION public.trg_fn_jm_seasons_archive_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'private', 'auth', 'pg_temp'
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

  -- TG_OP = 'INSERT': Neuanlage einer noch nicht existierenden Saison/Archivzeile erlaubt
  RETURN NEW;
END;
$$;

ALTER FUNCTION public.trg_fn_jm_seasons_archive_guard() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.trg_fn_jm_seasons_archive_guard() FROM PUBLIC, anon, authenticated, service_role, authenticator;

DROP TRIGGER IF EXISTS trg_jm_seasons_archive_guard ON public.jm_seasons;
CREATE TRIGGER trg_jm_seasons_archive_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.jm_seasons
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_jm_seasons_archive_guard();

-- 4.2 Versions-Guard jm_seasons (BEFORE INSERT OR UPDATE, xid8 + private Claim)
CREATE OR REPLACE FUNCTION public.trg_fn_jm_seasons_version_bump()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'private', 'auth', 'pg_temp'
AS $$
DECLARE
  v_xid xid8 := pg_current_xact_id();
  v_has_claim BOOLEAN := false;
  v_has_content_change BOOLEAN := false;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.jm_version IS DISTINCT FROM 1 OR NEW.last_jm_bump_xid IS NOT NULL THEN
      RAISE EXCEPTION 'VERSION_COLUMN_IMMUTABLE: Startwerte fuer jm_version (1) und last_jm_bump_xid (NULL) duerfen bei INSERT nicht manipuliert werden.'
        USING ERRCODE = '42501';
    END IF;
    NEW.jm_version := 1;
    NEW.last_jm_bump_xid := NULL;
    RETURN NEW;
  END IF;

  -- TG_OP = 'UPDATE'
  v_has_claim := EXISTS (
    SELECT 1
    FROM private.internal_version_bump_claims c
    WHERE c.xid = v_xid
      AND c.scope = 'jm'
      AND c.season_key = NEW.jahr::TEXT
  );

  IF NOT v_has_claim AND (
    NEW.jm_version IS DISTINCT FROM OLD.jm_version
    OR NEW.last_jm_bump_xid IS DISTINCT FROM OLD.last_jm_bump_xid
  ) THEN
    RAISE EXCEPTION 'VERSION_COLUMN_IMMUTABLE: Direkte Manipulation von jm_version/last_jm_bump_xid ist unzulaessig.'
      USING ERRCODE = '42501';
  END IF;

  v_has_content_change := (
    NEW.raw_grid IS DISTINCT FROM OLD.raw_grid
    OR NEW.junior_exclusions IS DISTINCT FROM OLD.junior_exclusions
    OR NEW.season_year IS DISTINCT FROM OLD.season_year
    OR NEW.is_archived IS DISTINCT FROM OLD.is_archived
    OR NEW.title IS DISTINCT FROM OLD.title
  );

  IF v_has_content_change OR v_has_claim THEN
    IF OLD.last_jm_bump_xid IS DISTINCT FROM v_xid THEN
      NEW.jm_version := OLD.jm_version + 1;
      NEW.last_jm_bump_xid := v_xid;
    ELSE
      NEW.jm_version := OLD.jm_version;
      NEW.last_jm_bump_xid := OLD.last_jm_bump_xid;
    END IF;
  ELSE
    NEW.jm_version := OLD.jm_version;
    NEW.last_jm_bump_xid := OLD.last_jm_bump_xid;
  END IF;

  RETURN NEW;
END;
$$;

ALTER FUNCTION public.trg_fn_jm_seasons_version_bump() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.trg_fn_jm_seasons_version_bump() FROM PUBLIC, anon, authenticated, service_role, authenticator;

DROP TRIGGER IF EXISTS trg_jm_seasons_version_bump ON public.jm_seasons;
CREATE TRIGGER trg_jm_seasons_version_bump
  BEFORE INSERT OR UPDATE ON public.jm_seasons
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_jm_seasons_version_bump();

-- 4.3 Audit-Trigger jm_seasons (strikte TG_OP-Trennung, kein app.jm_internal_bump)
CREATE OR REPLACE FUNCTION public.trg_fn_jm_seasons_audit_correction()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'private', 'auth', 'pg_temp'
AS $$
DECLARE
  v_eff_year INTEGER;
  v_win_id UUID;
  v_reason TEXT;
  v_has_content_change BOOLEAN;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.is_archived THEN
      v_eff_year := public.resolve_jm_effective_year(NEW.jahr, NEW.season_year);
      v_win_id := public.get_active_correction_window_id('jahresmeisterschaft', '', v_eff_year);
      IF v_win_id IS NOT NULL THEN
        SELECT reason INTO v_reason FROM public.season_unlock_windows WHERE id = v_win_id;
      ELSE
        v_reason := 'Archiv-Neuanlage';
      END IF;
      PERFORM public._log_season_audit(
        'jahresmeisterschaft', '', v_eff_year, 'jm_seasons', NEW.jahr, 'INSERT', v_win_id, v_reason,
        NULL,
        jsonb_build_object(
          'jahr', NEW.jahr,
          'season_year', NEW.season_year,
          'title', NEW.title,
          'is_archived', NEW.is_archived,
          'jm_version', NEW.jm_version,
          'raw_grid_hash', md5(NEW.raw_grid::text)
        )
      );
    END IF;
    RETURN NEW;

  ELSIF TG_OP = 'UPDATE' THEN
    v_has_content_change := (
      NEW.raw_grid IS DISTINCT FROM OLD.raw_grid
      OR NEW.junior_exclusions IS DISTINCT FROM OLD.junior_exclusions
      OR NEW.season_year IS DISTINCT FROM OLD.season_year
      OR NEW.is_archived IS DISTINCT FROM OLD.is_archived
      OR NEW.title IS DISTINCT FROM OLD.title
    );

    IF v_has_content_change AND (OLD.is_archived OR NEW.is_archived) THEN
      v_eff_year := public.resolve_jm_effective_year(NEW.jahr, NEW.season_year);
      v_win_id := public.get_active_correction_window_id('jahresmeisterschaft', '', v_eff_year);
      SELECT reason INTO v_reason FROM public.season_unlock_windows WHERE id = v_win_id;
      PERFORM public._log_season_audit(
        'jahresmeisterschaft', '', v_eff_year, 'jm_seasons', NEW.jahr, 'UPDATE', v_win_id, v_reason,
        jsonb_build_object(
          'jahr', OLD.jahr,
          'season_year', OLD.season_year,
          'title', OLD.title,
          'is_archived', OLD.is_archived,
          'jm_version', OLD.jm_version,
          'raw_grid_hash', md5(OLD.raw_grid::text)
        ),
        jsonb_build_object(
          'jahr', NEW.jahr,
          'season_year', NEW.season_year,
          'title', NEW.title,
          'is_archived', NEW.is_archived,
          'jm_version', NEW.jm_version,
          'raw_grid_hash', md5(NEW.raw_grid::text)
        )
      );
    END IF;
    RETURN NEW;

  ELSIF TG_OP = 'DELETE' THEN
    IF OLD.is_archived THEN
      v_eff_year := public.resolve_jm_effective_year(OLD.jahr, OLD.season_year);
      v_win_id := public.get_active_correction_window_id('jahresmeisterschaft', '', v_eff_year);
      SELECT reason INTO v_reason FROM public.season_unlock_windows WHERE id = v_win_id;
      PERFORM public._log_season_audit(
        'jahresmeisterschaft', '', v_eff_year, 'jm_seasons', OLD.jahr, 'DELETE', v_win_id, v_reason,
        jsonb_build_object(
          'jahr', OLD.jahr,
          'season_year', OLD.season_year,
          'is_archived', OLD.is_archived,
          'jm_version', OLD.jm_version
        ),
        NULL
      );
    END IF;
    RETURN OLD;
  END IF;

  RETURN NULL;
END;
$$;

ALTER FUNCTION public.trg_fn_jm_seasons_audit_correction() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.trg_fn_jm_seasons_audit_correction() FROM PUBLIC, anon, authenticated, service_role, authenticator;

DROP TRIGGER IF EXISTS trg_jm_seasons_audit_correction ON public.jm_seasons;
CREATE TRIGGER trg_jm_seasons_audit_correction
  AFTER INSERT OR UPDATE OR DELETE ON public.jm_seasons
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_jm_seasons_audit_correction();

-- 4.4 Child-Trigger jm_shooters -> jm_seasons (xid8 + private Claim, ohne FINALLY/Subtransaction)
CREATE OR REPLACE FUNCTION public.trg_fn_jm_shooters_version_bump()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'private', 'auth', 'pg_temp'
AS $$
DECLARE
  v_xid xid8 := pg_current_xact_id();
  v_years TEXT[];
  v_y TEXT;
BEGIN
  IF TG_OP = 'INSERT' THEN
    v_years := ARRAY[NEW.jahr::TEXT];
  ELSIF TG_OP = 'DELETE' THEN
    v_years := ARRAY[OLD.jahr::TEXT];
  ELSE
    SELECT ARRAY(
      SELECT DISTINCT y
      FROM unnest(ARRAY[OLD.jahr::TEXT, NEW.jahr::TEXT]) AS y
      ORDER BY y ASC
    ) INTO v_years;
  END IF;

  FOREACH v_y IN ARRAY v_years LOOP
    IF EXISTS (
      SELECT 1
      FROM public.jm_seasons s
      WHERE s.jahr = v_y
        AND s.last_jm_bump_xid IS DISTINCT FROM v_xid
    ) THEN
      INSERT INTO private.internal_version_bump_claims (xid, scope, season_key)
      VALUES (v_xid, 'jm', v_y)
      ON CONFLICT DO NOTHING;

      UPDATE public.jm_seasons
      SET jm_version = jm_version + 1,
          last_jm_bump_xid = v_xid,
          updated_at = now()
      WHERE jahr = v_y
        AND last_jm_bump_xid IS DISTINCT FROM v_xid;

      DELETE FROM private.internal_version_bump_claims
      WHERE xid = v_xid
        AND scope = 'jm'
        AND season_key = v_y;
    END IF;
  END LOOP;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

ALTER FUNCTION public.trg_fn_jm_shooters_version_bump() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.trg_fn_jm_shooters_version_bump() FROM PUBLIC, anon, authenticated, service_role, authenticator;

DROP TRIGGER IF EXISTS trg_jm_shooters_version_bump ON public.jm_shooters;
CREATE TRIGGER trg_jm_shooters_version_bump
  AFTER INSERT OR UPDATE OR DELETE ON public.jm_shooters
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_jm_shooters_version_bump();


-- ==============================================================================
-- 5. MANIPULATIONSSICHERE TRIGGER: contest_seasons, contest_results,
--    contest_setups & contest_teams (xid8 + private Claims)
-- ==============================================================================

-- 5.1 Versions- & Lifecycle-Guard contest_seasons (BEFORE INSERT OR UPDATE)
CREATE OR REPLACE FUNCTION public.trg_fn_contest_seasons_version_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'private', 'auth', 'pg_temp'
AS $$
DECLARE
  v_xid xid8 := pg_current_xact_id();
  v_key TEXT;
  v_res_claim BOOLEAN := false;
  v_setup_claim BOOLEAN := false;
  v_has_lifecycle_change BOOLEAN := false;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.results_version IS DISTINCT FROM 1
       OR NEW.setup_version IS DISTINCT FROM 1
       OR NEW.last_results_bump_xid IS NOT NULL
       OR NEW.last_setup_bump_xid IS NOT NULL THEN
      RAISE EXCEPTION 'VERSION_COLUMN_IMMUTABLE: Startwerte fuer results_version/setup_version (1) und last_*_bump_xid (NULL) duerfen bei INSERT nicht manipuliert werden.'
        USING ERRCODE = '42501';
    END IF;
    NEW.results_version := 1;
    NEW.setup_version := 1;
    NEW.last_results_bump_xid := NULL;
    NEW.last_setup_bump_xid := NULL;
    RETURN NEW;
  END IF;

  -- TG_OP = 'UPDATE'
  IF OLD.contest_type IS DISTINCT FROM NEW.contest_type
     OR OLD.year IS DISTINCT FROM NEW.year
     OR OLD.created_at IS DISTINCT FROM NEW.created_at THEN
    RAISE EXCEPTION 'IMMUTABLE_SEASON_KEY: contest_type, year und created_at sind unveraenderlich.'
      USING ERRCODE = '42501';
  END IF;

  v_key := NEW.contest_type || ':' || NEW.year::TEXT;

  v_res_claim := EXISTS (
    SELECT 1 FROM private.internal_version_bump_claims c
    WHERE c.xid = v_xid AND c.scope = 'contest_results' AND c.season_key = v_key
  );
  v_setup_claim := EXISTS (
    SELECT 1 FROM private.internal_version_bump_claims c
    WHERE c.xid = v_xid AND c.scope = 'contest_setup' AND c.season_key = v_key
  );

  -- Direkte Manipulation durch Aufrufer (ohne Claim) ausnahmslos verbieten —
  -- auch bei gleichzeitigem Status- oder Archivwechsel!
  IF NOT v_res_claim AND (
    NEW.results_version IS DISTINCT FROM OLD.results_version
    OR NEW.last_results_bump_xid IS DISTINCT FROM OLD.last_results_bump_xid
  ) THEN
    RAISE EXCEPTION 'VERSION_COLUMN_IMMUTABLE: Direkte Manipulation von results_version/last_results_bump_xid ist unzulaessig.'
      USING ERRCODE = '42501';
  END IF;

  IF NOT v_setup_claim AND (
    NEW.setup_version IS DISTINCT FROM OLD.setup_version
    OR NEW.last_setup_bump_xid IS DISTINCT FROM OLD.last_setup_bump_xid
  ) THEN
    RAISE EXCEPTION 'VERSION_COLUMN_IMMUTABLE: Direkte Manipulation von setup_version/last_setup_bump_xid ist unzulaessig.'
      USING ERRCODE = '42501';
  END IF;

  -- Fachliche Status- oder Archivierungsaenderung direkt erkennen (ohne Claim, ohne GUC)
  v_has_lifecycle_change := (
    NEW.status IS DISTINCT FROM OLD.status
    OR NEW.archived_at IS DISTINCT FROM OLD.archived_at
    OR NEW.archived_by IS DISTINCT FROM OLD.archived_by
  );

  -- Kontrolliertes +1 fuer results_version (max. 1x pro TX)
  IF v_has_lifecycle_change OR v_res_claim THEN
    IF OLD.last_results_bump_xid IS DISTINCT FROM v_xid THEN
      NEW.results_version := OLD.results_version + 1;
      NEW.last_results_bump_xid := v_xid;
      NEW.results_updated_at := now();
    ELSE
      NEW.results_version := OLD.results_version;
      NEW.last_results_bump_xid := OLD.last_results_bump_xid;
    END IF;
  ELSE
    NEW.results_version := OLD.results_version;
    NEW.last_results_bump_xid := OLD.last_results_bump_xid;
  END IF;

  -- Kontrolliertes +1 fuer setup_version (max. 1x pro TX)
  IF v_has_lifecycle_change OR v_setup_claim THEN
    IF OLD.last_setup_bump_xid IS DISTINCT FROM v_xid THEN
      NEW.setup_version := OLD.setup_version + 1;
      NEW.last_setup_bump_xid := v_xid;
      NEW.setup_updated_at := now();
    ELSE
      NEW.setup_version := OLD.setup_version;
      NEW.last_setup_bump_xid := OLD.last_setup_bump_xid;
    END IF;
  ELSE
    NEW.setup_version := OLD.setup_version;
    NEW.last_setup_bump_xid := OLD.last_setup_bump_xid;
  END IF;

  RETURN NEW;
END;
$$;

ALTER FUNCTION public.trg_fn_contest_seasons_version_guard() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.trg_fn_contest_seasons_version_guard() FROM PUBLIC, anon, authenticated, service_role, authenticator;

DROP TRIGGER IF EXISTS trg_contest_seasons_version_guard ON public.contest_seasons;
CREATE TRIGGER trg_contest_seasons_version_guard
  BEFORE INSERT OR UPDATE ON public.contest_seasons
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_contest_seasons_version_guard();

-- 5.2 Child-Trigger contest_results -> contest_seasons.results_version
CREATE OR REPLACE FUNCTION public.trg_fn_bump_contest_results_version()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'private', 'auth', 'pg_temp'
AS $$
DECLARE
  v_xid xid8 := pg_current_xact_id();
  v_type TEXT;
  v_year INTEGER;
  v_key TEXT;
BEGIN
  IF TG_OP = 'DELETE' THEN
    v_type := OLD.contest_type::TEXT;
    v_year := OLD.year;
  ELSE
    v_type := NEW.contest_type::TEXT;
    v_year := NEW.year;
  END IF;
  v_key := v_type || ':' || v_year::TEXT;

  IF EXISTS (
    SELECT 1
    FROM public.contest_seasons s
    WHERE s.contest_type = v_type
      AND s.year = v_year
      AND s.last_results_bump_xid IS DISTINCT FROM v_xid
  ) THEN
    INSERT INTO private.internal_version_bump_claims (xid, scope, season_key)
    VALUES (v_xid, 'contest_results', v_key)
    ON CONFLICT DO NOTHING;

    UPDATE public.contest_seasons
    SET results_version = results_version + 1,
        last_results_bump_xid = v_xid,
        results_updated_at = now(),
        updated_at = now()
    WHERE contest_type = v_type
      AND year = v_year
      AND last_results_bump_xid IS DISTINCT FROM v_xid;

    DELETE FROM private.internal_version_bump_claims
    WHERE xid = v_xid
      AND scope = 'contest_results'
      AND season_key = v_key;
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

ALTER FUNCTION public.trg_fn_bump_contest_results_version() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.trg_fn_bump_contest_results_version() FROM PUBLIC, anon, authenticated, service_role, authenticator;

DROP TRIGGER IF EXISTS trg_contest_results_version_bump ON public.contest_results;
CREATE TRIGGER trg_contest_results_version_bump
  AFTER INSERT OR UPDATE OR DELETE ON public.contest_results
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_bump_contest_results_version();

-- 5.3 Child-Trigger contest_setups & contest_teams -> contest_seasons.setup_version
CREATE OR REPLACE FUNCTION public.trg_fn_bump_contest_setup_version()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'private', 'auth', 'pg_temp'
AS $$
DECLARE
  v_xid xid8 := pg_current_xact_id();
  v_type TEXT;
  v_year INTEGER;
  v_key TEXT;
BEGIN
  IF TG_OP = 'DELETE' THEN
    v_type := OLD.contest_type::TEXT;
    v_year := OLD.year;
  ELSE
    v_type := NEW.contest_type::TEXT;
    v_year := NEW.year;
  END IF;
  v_key := v_type || ':' || v_year::TEXT;

  IF EXISTS (
    SELECT 1
    FROM public.contest_seasons s
    WHERE s.contest_type = v_type
      AND s.year = v_year
      AND s.last_setup_bump_xid IS DISTINCT FROM v_xid
  ) THEN
    INSERT INTO private.internal_version_bump_claims (xid, scope, season_key)
    VALUES (v_xid, 'contest_setup', v_key)
    ON CONFLICT DO NOTHING;

    UPDATE public.contest_seasons
    SET setup_version = setup_version + 1,
        last_setup_bump_xid = v_xid,
        setup_updated_at = now(),
        updated_at = now()
    WHERE contest_type = v_type
      AND year = v_year
      AND last_setup_bump_xid IS DISTINCT FROM v_xid;

    DELETE FROM private.internal_version_bump_claims
    WHERE xid = v_xid
      AND scope = 'contest_setup'
      AND season_key = v_key;
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

ALTER FUNCTION public.trg_fn_bump_contest_setup_version() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.trg_fn_bump_contest_setup_version() FROM PUBLIC, anon, authenticated, service_role, authenticator;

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


-- ==============================================================================
-- 6. HAERTUNG BESTEHENDER RPCs (Lock-Reihenfolge & SMM-UND-RBAC)
-- ==============================================================================

-- 6.1 archive_contest_season: deterministische Lock-Sortierung ORDER BY year ASC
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

  PERFORM 1 FROM public.contest_seasons
  WHERE contest_type = p_contest_type
  ORDER BY year ASC
  FOR UPDATE;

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

ALTER FUNCTION public.archive_contest_season(TEXT, INTEGER, TEXT) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.archive_contest_season(TEXT, INTEGER, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.archive_contest_season(TEXT, INTEGER, TEXT) TO authenticated;

-- 6.2 activate_contest_season: deterministische Lock-Sortierung ORDER BY year ASC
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

  PERFORM 1 FROM public.contest_seasons
  WHERE contest_type = p_contest_type
  ORDER BY year ASC
  FOR UPDATE;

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

ALTER FUNCTION public.activate_contest_season(TEXT, INTEGER, TEXT) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.activate_contest_season(TEXT, INTEGER, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.activate_contest_season(TEXT, INTEGER, TEXT) TO authenticated;

-- 6.3 save_contest_setup_atomic: kanonische Child-Locks (teams -> setups) vor setup_version-Pruefung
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

  -- Kanonische Lock-Reihenfolge: 1. contest_seasons -> 2. contest_teams -> 3. contest_setups
  SELECT * INTO v_season
  FROM public.contest_seasons
  WHERE contest_type = p_contest_type AND year = p_year
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'SEASON_METADATA_MISSING: Kein Eintrag in contest_seasons fuer (%, %).', p_contest_type, p_year
      USING ERRCODE = '42501';
  END IF;

  PERFORM 1 FROM public.contest_teams
  WHERE contest_type = p_contest_type AND year = p_year
  ORDER BY id ASC
  FOR UPDATE;

  PERFORM 1 FROM public.contest_setups
  WHERE contest_type = p_contest_type AND year = p_year
  ORDER BY id ASC
  FOR UPDATE;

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

ALTER FUNCTION public.save_contest_setup_atomic(TEXT, INTEGER, BIGINT, JSONB, JSONB) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.save_contest_setup_atomic(TEXT, INTEGER, BIGINT, JSONB, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_contest_setup_atomic(TEXT, INTEGER, BIGINT, JSONB, JSONB) TO authenticated;

-- 6.4 sync_jm_to_contest_mannschaft: jm_seasons FOR SHARE vor contest_seasons FOR UPDATE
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
BEGIN
  IF NOT (COALESCE(auth.role(), '') = 'service_role'
          OR session_user IN ('postgres', 'supabase_admin')
          OR public.rbac_allows(ARRAY['jahresmeisterschaft.manage', 'resultate.manage', 'manager.manage'])
          OR auth.has_role('admin'::public.app_role)) THEN
    RAISE EXCEPTION 'Keine Berechtigung fuer Mannschafts-Synchronisation.' USING ERRCODE = '42501';
  END IF;

  -- Kanonische Lock-Reihenfolge: 1. jm_seasons ('current') FOR SHARE -> 2. contest_seasons FOR UPDATE
  SELECT * INTO v_jm FROM public.jm_seasons WHERE jahr = 'current' FOR SHARE;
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

  IF v_jm.season_year IS DISTINCT FROM v_target_year THEN
    RAISE EXCEPTION 'SEASON_MISMATCH: Aktive JM steht auf %, angefordert wurde %.', v_jm.season_year, v_target_year
      USING ERRCODE = '22023';
  END IF;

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

ALTER FUNCTION public.sync_jm_to_contest_mannschaft(INTEGER, BOOLEAN) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.sync_jm_to_contest_mannschaft(INTEGER, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sync_jm_to_contest_mannschaft(INTEGER, BOOLEAN) TO authenticated;

-- 6.5 save_smm_results_atomic: explizite UND-RBAC-Pruefung (A4, T42) + null-sicherer season_year-Vergleich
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
  v_shooter_rec public.jm_shooters%ROWTYPE;
  v_rank_rec RECORD;
  v_new_rank INT;
  v_new_results_version BIGINT;
  v_new_jm_version BIGINT;
  v_new_updated_at TIMESTAMPTZ;
  v_touched_jm_rows INT[] := ARRAY[]::INT[];
BEGIN
  -- 1. Quelle & explizite UND-RBAC-Pruefung (beide Module werden atomar veraendert!)
  IF p_source IN ('jm_import', 'jm_save') THEN
    v_is_jm_source := true;
  ELSIF p_source IN ('resultate_import', 'resultate_save') THEN
    v_is_jm_source := false;
  ELSE
    RAISE EXCEPTION 'INVALID_SOURCE: Unbekannte Quelle "%".', p_source USING ERRCODE = '22023';
  END IF;

  IF NOT (
    auth.has_role('admin'::public.app_role)
    OR (
      public.rbac_allows(ARRAY['resultate.manage'])
      AND public.rbac_allows(ARRAY['jahresmeisterschaft.manage'])
    )
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN_SMM_DUAL_PERMISSION: Fuer SMM-Speicherung sind sowohl resultate.manage als auch jahresmeisterschaft.manage erforderlich.'
      USING ERRCODE = '42501';
  END IF;

  -- 2. Runden-Parameter validieren (nicht leer, eindeutig, 1..7)
  IF p_rounds IS NULL OR COALESCE(array_length(p_rounds, 1), 0) = 0 THEN
    RAISE EXCEPTION 'INVALID_ROUND: p_rounds darf nicht leer sein.' USING ERRCODE = '22023';
  END IF;

  SELECT ARRAY(SELECT DISTINCT x FROM unnest(p_rounds) AS x ORDER BY x) INTO v_allowed_rounds;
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

  -- 4. Deterministische Lock-Reihenfolge (unveraendert): 1. jm_seasons ('current'), 2. contest_seasons ('mannschaft', p_year)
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

  -- 5. Saison-Konsistenz (null-sicher!) & Statuspruefung
  IF v_jm.season_year IS DISTINCT FROM p_year THEN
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

  -- 7. Payload-Validierung
  IF p_entries IS NULL OR jsonb_typeof(p_entries) <> 'array' THEN
    RAISE EXCEPTION 'INVALID_PAYLOAD: p_entries muss ein JSON-Array sein.' USING ERRCODE = '22023';
  END IF;

  FOR v_entry IN SELECT * FROM jsonb_array_elements(p_entries) LOOP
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

    IF v_is_jm_source THEN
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

  -- 10. Serverseitige Team-Limit-Pruefung auf dem Endzustand (max 8 pro Team/Runde)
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

  -- 11. JM-Neuberechnung ausschliesslich SMM-abhaengiger Felder
  IF COALESCE(array_length(v_touched_jm_rows, 1), 0) > 0 THEN
    v_jr_excl := COALESCE(v_jm.junior_exclusions, '[]'::jsonb);
    IF jsonb_typeof(v_jr_excl) = 'array' THEN
      SELECT COALESCE(array_agg(DISTINCT lower(btrim(x))), ARRAY[]::TEXT[])
      INTO v_jr_excl_norm
      FROM jsonb_array_elements_text(v_jr_excl) AS x
      WHERE btrim(x) <> '';
    END IF;

    FOREACH v_row_idx IN ARRAY v_touched_jm_rows LOOP
      v_g_row := v_grid->v_row_idx;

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

      v_g_liz := ltrim(regexp_replace(COALESCE(v_g_row->>4, ''), '[^0-9]', '', 'g'), '0');
      v_shooter_rec := NULL;
      IF v_g_liz <> '' THEN
        SELECT * INTO v_shooter_rec
        FROM public.jm_shooters js
        WHERE js.jahr = 'current'
          AND ltrim(regexp_replace(COALESCE(js.person_number, ''), '[^0-9]', '', 'g'), '0') = v_g_liz
        LIMIT 1;
      END IF;

      IF v_shooter_rec.id IS NULL THEN
        SELECT * INTO v_shooter_rec
        FROM public.jm_shooters js
        WHERE js.jahr = 'current'
          AND js.id ~ ('^current_L[12]_' || v_row_idx::TEXT || '_')
        LIMIT 1;
      END IF;

      IF v_shooter_rec.id IS NOT NULL THEN
        v_new_smm := jsonb_build_array();
        FOR v_r IN 1 .. 7 LOOP
          v_new_smm := v_new_smm || jsonb_build_array(jsonb_build_object(
            'name', 'Mannschaft #' || v_r,
            'punkte', COALESCE(NULLIF(btrim(COALESCE(v_g_row->>(v_col_raw_start + v_r - 1), '')), '')::NUMERIC, 0)
          ));
        END LOOP;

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

ALTER FUNCTION public.save_smm_results_atomic(INTEGER, TEXT, INTEGER[], BIGINT, BIGINT, JSONB) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.save_smm_results_atomic(INTEGER, TEXT, INTEGER[], BIGINT, BIGINT, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_smm_results_atomic(INTEGER, TEXT, INTEGER[], BIGINT, BIGINT, JSONB) TO authenticated;


-- ==============================================================================
-- 7. NEUE ATOMARE RPC: save_contest_results_atomic (SGM & Grenzland)
-- ==============================================================================

CREATE OR REPLACE FUNCTION public.save_contest_results_atomic(
  p_contest_type TEXT,
  p_year INTEGER,
  p_expected_results_version BIGINT,
  p_entries JSONB,
  p_rounds INTEGER[] DEFAULT ARRAY[1,2,3],
  p_sync_setups BOOLEAN DEFAULT false,
  p_expected_setup_version BIGINT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth', 'pg_temp'
AS $$
DECLARE
  v_cs public.contest_seasons;
  v_win_res UUID;
  v_win_mgr UUID;
  v_allowed_rounds INTEGER[];
  v_r INTEGER;
  v_max_per_team INTEGER;
  v_entry JSONB;
  v_key TEXT;
  v_pn TEXT;
  v_seen_pns TEXT[] := ARRAY[]::TEXT[];
  v_name TEXT;
  v_stellung TEXT;
  v_member RECORD;
  v_rnd_key TEXT;
  v_rnd_int INTEGER;
  v_rnd_obj JSONB;
  v_val_raw JSONB;
  v_p1_int INTEGER;
  v_p2_int INTEGER;
  v_team TEXT;
  v_updated_count INTEGER := 0;
  v_over_limit RECORD;
  v_last_round INTEGER := NULL;
  v_sync_teams TEXT[] := ARRAY[]::TEXT[];
  v_sync_team_name TEXT;
  v_sync_idx INTEGER := 0;
  v_setup_row RECORD;
  v_new_results_version BIGINT;
  v_new_setup_version BIGINT;
  v_new_updated_at TIMESTAMPTZ;
BEGIN
  -- 1. RBAC vor Parameter-Checks
  IF NOT (auth.has_role('admin'::public.app_role) OR public.rbac_allows(ARRAY['resultate.manage'])) THEN
    RAISE EXCEPTION 'Keine Berechtigung fuer Resultate-Speicherung (resultate.manage erforderlich).'
      USING ERRCODE = '42501';
  END IF;

  IF p_sync_setups AND NOT (auth.has_role('admin'::public.app_role) OR public.rbac_allows(ARRAY['manager.manage'])) THEN
    RAISE EXCEPTION 'Keine Berechtigung fuer Setup-Sync (manager.manage erforderlich).'
      USING ERRCODE = '42501';
  END IF;

  -- 2. Parameter-Checks
  IF p_contest_type NOT IN ('gruppe', 'grenzland') THEN
    RAISE EXCEPTION 'INVALID_CONTEST_TYPE: save_contest_results_atomic unterstuetzt nur "gruppe" und "grenzland" (erhalten: "%").',
      COALESCE(p_contest_type, '<NULL>')
      USING ERRCODE = '22023';
  END IF;

  IF p_sync_setups AND p_contest_type <> 'grenzland' THEN
    RAISE EXCEPTION 'SETUP_SYNC_NOT_ALLOWED: p_sync_setups ist ausschliesslich fuer "grenzland" erlaubt.'
      USING ERRCODE = '22023';
  END IF;

  IF p_year IS NULL OR p_year < 2000 OR p_year > 2100 THEN
    RAISE EXCEPTION 'INVALID_YEAR: Ungueltiges Jahr "%".', p_year USING ERRCODE = '22023';
  END IF;

  IF p_rounds IS NULL OR COALESCE(array_length(p_rounds, 1), 0) = 0 THEN
    RAISE EXCEPTION 'INVALID_ROUND: p_rounds darf nicht leer sein.' USING ERRCODE = '22023';
  END IF;

  SELECT ARRAY(SELECT DISTINCT x FROM unnest(p_rounds) AS x ORDER BY x) INTO v_allowed_rounds;
  IF array_length(v_allowed_rounds, 1) <> array_length(p_rounds, 1) THEN
    RAISE EXCEPTION 'INVALID_ROUND: Doppelte Runden in p_rounds sind nicht erlaubt.' USING ERRCODE = '22023';
  END IF;

  FOREACH v_r IN ARRAY v_allowed_rounds LOOP
    IF v_r IS NULL OR v_r < 1 OR v_r > 3 THEN
      RAISE EXCEPTION 'INVALID_ROUND: Runde "%" liegt ausserhalb 1..3.', v_r USING ERRCODE = '22023';
    END IF;
  END LOOP;

  IF p_expected_results_version IS NULL THEN
    RAISE EXCEPTION 'CONFLICT_STALE_DATA: p_expected_results_version darf nicht NULL sein.'
      USING ERRCODE = '40001';
  END IF;

  IF p_sync_setups AND p_expected_setup_version IS NULL THEN
    RAISE EXCEPTION 'CONFLICT_STALE_DATA: p_expected_setup_version darf bei p_sync_setups = true nicht NULL sein.'
      USING ERRCODE = '40001';
  END IF;

  -- 3. Kanonische Sperrreihenfolge VOR Status-/Versionspruefung:
  --    1. contest_seasons -> (bei sync: 2. contest_teams -> 3. contest_setups) -> contest_results
  SELECT * INTO v_cs
  FROM public.contest_seasons
  WHERE contest_type = p_contest_type AND year = p_year
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'SEASON_METADATA_MISSING: Kein Eintrag in contest_seasons fuer (%, %).', p_contest_type, p_year
      USING ERRCODE = '42501';
  END IF;

  IF p_sync_setups THEN
    PERFORM 1 FROM public.contest_teams
    WHERE contest_type = p_contest_type AND year = p_year
    ORDER BY id ASC
    FOR UPDATE;

    PERFORM 1 FROM public.contest_setups
    WHERE contest_type = p_contest_type AND year = p_year
    ORDER BY id ASC
    FOR UPDATE;
  END IF;

  PERFORM 1 FROM public.contest_results
  WHERE contest_type = p_contest_type AND year = p_year
  ORDER BY id ASC
  FOR UPDATE;

  -- 4. Status- & Archivschutz
  IF v_cs.status = 'preparation' THEN
    RAISE EXCEPTION 'SEASON_NOT_ACTIVE: Saison (%, %) befindet sich noch in Vorbereitung.', p_contest_type, p_year
      USING ERRCODE = '42501';
  END IF;

  IF v_cs.status = 'archived' THEN
    v_win_res := public.get_active_correction_window_id('resultate', p_contest_type, p_year);
    IF v_win_res IS NULL THEN
      RAISE EXCEPTION 'ARCHIVED_SEASON_READONLY: Saison (%, %) ist archiviert.', p_contest_type, p_year
        USING ERRCODE = '42501';
    END IF;
    IF p_sync_setups THEN
      v_win_mgr := public.get_active_correction_window_id('manager', p_contest_type, p_year);
      IF v_win_mgr IS NULL THEN
        RAISE EXCEPTION 'ARCHIVED_SEASON_READONLY: Team-Setup (%, %) ist archiviert (kein Manager-Korrekturfenster aktiv).',
          p_contest_type, p_year
          USING ERRCODE = '42501';
      END IF;
    END IF;
  END IF;

  -- 5. Optimistic-Lock-Pruefungen NACH allen Locks
  IF v_cs.results_version <> p_expected_results_version THEN
    RAISE EXCEPTION 'CONFLICT_STALE_DATA: Resultate (%, %) wurden zwischenzeitlich geaendert (erwartet Version %, aktuell %).',
      p_contest_type, p_year, p_expected_results_version, v_cs.results_version
      USING ERRCODE = '40001';
  END IF;

  IF p_sync_setups AND v_cs.setup_version <> p_expected_setup_version THEN
    RAISE EXCEPTION 'CONFLICT_STALE_DATA: Team-Setup (%, %) wurde zwischenzeitlich geaendert (erwartet Version %, aktuell %).',
      p_contest_type, p_year, p_expected_setup_version, v_cs.setup_version
      USING ERRCODE = '40001';
  END IF;

  -- 6. Payload-Validierung
  IF p_entries IS NULL OR jsonb_typeof(p_entries) <> 'array' THEN
    RAISE EXCEPTION 'INVALID_PAYLOAD: p_entries muss ein JSON-Array sein.' USING ERRCODE = '22023';
  END IF;

  FOR v_entry IN SELECT * FROM jsonb_array_elements(p_entries) LOOP
    FOR v_key IN SELECT jsonb_object_keys(v_entry) LOOP
      IF v_key NOT IN ('person_number', 'name', 'stellung', 'is_auto_r2', 'is_auto_r3', 'rounds') THEN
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

    IF v_entry ? 'stellung' AND NULLIF(btrim(COALESCE(v_entry->>'stellung', '')), '') IS NOT NULL THEN
      IF p_contest_type = 'gruppe' AND lower(btrim(v_entry->>'stellung')) NOT IN ('liegend', 'kniend') THEN
        RAISE EXCEPTION 'INVALID_STELLUNG: Ungueltige Stellung "%" fuer Gruppe (erlaubt: liegend, kniend).',
          v_entry->>'stellung'
          USING ERRCODE = '22023';
      END IF;
    END IF;

    IF jsonb_typeof(COALESCE(v_entry->'rounds', '{}'::jsonb)) <> 'object' THEN
      RAISE EXCEPTION 'INVALID_PAYLOAD: rounds fuer "%" muss ein Objekt sein.', v_pn
        USING ERRCODE = '22023';
    END IF;

    FOR v_rnd_key, v_rnd_obj IN SELECT * FROM jsonb_each(COALESCE(v_entry->'rounds', '{}'::jsonb)) LOOP
      IF v_rnd_key !~ '^[1-3]$' THEN
        RAISE EXCEPTION 'INVALID_ROUND: Ungueltiger Rundenschluessel "%".', v_rnd_key USING ERRCODE = '22023';
      END IF;
      v_rnd_int := v_rnd_key::INTEGER;
      IF NOT (v_rnd_int = ANY(v_allowed_rounds)) THEN
        RAISE EXCEPTION 'ROUND_NOT_ALLOWED: Runde % ist nicht in p_rounds freigegeben.', v_rnd_int
          USING ERRCODE = '22023';
      END IF;

      IF jsonb_typeof(v_rnd_obj) <> 'object' THEN
        RAISE EXCEPTION 'INVALID_PAYLOAD: rounds.% fuer "%" muss ein Objekt sein.', v_rnd_key, v_pn
          USING ERRCODE = '22023';
      END IF;

      FOR v_key IN SELECT jsonb_object_keys(v_rnd_obj) LOOP
        IF p_contest_type = 'grenzland' AND v_key NOT IN ('team', 'p1') THEN
          RAISE EXCEPTION 'INVALID_PAYLOAD_KEY: Unerlaubtes Feld "%" fuer Grenzland in rounds.% .', v_key, v_rnd_key
            USING ERRCODE = '22023';
        ELSIF p_contest_type = 'gruppe' AND v_key NOT IN ('team', 'p1', 'p2') THEN
          RAISE EXCEPTION 'INVALID_PAYLOAD_KEY: Unerlaubtes Feld "%" fuer Gruppe in rounds.% .', v_key, v_rnd_key
            USING ERRCODE = '22023';
        END IF;
      END LOOP;

      IF v_rnd_obj ? 'p1' THEN
        v_val_raw := v_rnd_obj->'p1';
        IF v_val_raw IS NOT NULL AND jsonb_typeof(v_val_raw) <> 'null' THEN
          IF jsonb_typeof(v_val_raw) = 'number' THEN
            IF (v_val_raw)::NUMERIC <> trunc((v_val_raw)::NUMERIC) THEN
              RAISE EXCEPTION 'INVALID_POINTS_RANGE: p1 muss ganzzahlig sein (Schuetze %, Runde %).', v_pn, v_rnd_int USING ERRCODE = '22023';
            END IF;
            v_p1_int := ((v_val_raw)::NUMERIC)::INTEGER;
          ELSIF jsonb_typeof(v_val_raw) = 'string' THEN
            IF btrim(v_val_raw #>> '{}') = '' THEN
              v_p1_int := NULL;
            ELSIF btrim(v_val_raw #>> '{}') ~ '^-?[0-9]+$' THEN
              v_p1_int := (btrim(v_val_raw #>> '{}'))::INTEGER;
            ELSE
              RAISE EXCEPTION 'INVALID_POINTS_RANGE: Ungueltiger Wert "%" fuer p1 (Schuetze %, Runde %).', v_val_raw #>> '{}', v_pn, v_rnd_int USING ERRCODE = '22023';
            END IF;
          ELSE
            RAISE EXCEPTION 'INVALID_POINTS_RANGE: Ungueltiger Typ fuer p1 (Schuetze %, Runde %).', v_pn, v_rnd_int USING ERRCODE = '22023';
          END IF;
          IF v_p1_int IS NOT NULL AND (v_p1_int < 0 OR v_p1_int > 100) THEN
            RAISE EXCEPTION 'INVALID_POINTS_RANGE: p1 = % ausserhalb 0..100 (Schuetze %, Runde %).', v_p1_int, v_pn, v_rnd_int USING ERRCODE = '22023';
          END IF;
        END IF;
      END IF;

      IF p_contest_type = 'gruppe' AND v_rnd_obj ? 'p2' THEN
        v_val_raw := v_rnd_obj->'p2';
        IF v_val_raw IS NOT NULL AND jsonb_typeof(v_val_raw) <> 'null' THEN
          IF jsonb_typeof(v_val_raw) = 'number' THEN
            IF (v_val_raw)::NUMERIC <> trunc((v_val_raw)::NUMERIC) THEN
              RAISE EXCEPTION 'INVALID_POINTS_RANGE: p2 muss ganzzahlig sein (Schuetze %, Runde %).', v_pn, v_rnd_int USING ERRCODE = '22023';
            END IF;
            v_p2_int := ((v_val_raw)::NUMERIC)::INTEGER;
          ELSIF jsonb_typeof(v_val_raw) = 'string' THEN
            IF btrim(v_val_raw #>> '{}') = '' THEN
              v_p2_int := NULL;
            ELSIF btrim(v_val_raw #>> '{}') ~ '^-?[0-9]+$' THEN
              v_p2_int := (btrim(v_val_raw #>> '{}'))::INTEGER;
            ELSE
              RAISE EXCEPTION 'INVALID_POINTS_RANGE: Ungueltiger Wert "%" fuer p2 (Schuetze %, Runde %).', v_val_raw #>> '{}', v_pn, v_rnd_int USING ERRCODE = '22023';
            END IF;
          ELSE
            RAISE EXCEPTION 'INVALID_POINTS_RANGE: Ungueltiger Typ fuer p2 (Schuetze %, Runde %).', v_pn, v_rnd_int USING ERRCODE = '22023';
          END IF;
          IF v_p2_int IS NOT NULL AND (v_p2_int < 0 OR v_p2_int > 100) THEN
            RAISE EXCEPTION 'INVALID_POINTS_RANGE: p2 = % ausserhalb 0..100 (Schuetze %, Runde %).', v_p2_int, v_pn, v_rnd_int USING ERRCODE = '22023';
          END IF;
        END IF;
      END IF;
    END LOOP;
  END LOOP;

  -- 7. Merge-Schreiben in contest_results (nicht uebermittelte Schuetzen & fehlende Runden bleiben unveraendert!)
  FOR v_entry IN SELECT * FROM jsonb_array_elements(p_entries) LOOP
    v_pn := btrim(v_entry->>'person_number');
    SELECT person_number::TEXT AS pn, last_name, first_name
    INTO v_member
    FROM public.members WHERE person_number::TEXT = v_pn;

    v_name := COALESCE(NULLIF(btrim(v_entry->>'name'), ''), btrim(COALESCE(v_member.last_name, '') || ' ' || COALESCE(v_member.first_name, '')));
    v_stellung := CASE
      WHEN p_contest_type = 'gruppe' THEN COALESCE(NULLIF(lower(btrim(v_entry->>'stellung')), ''), 'liegend')
      ELSE 'liegend'
    END;

    INSERT INTO public.contest_results (id, contest_type, year, person_number, name, stellung, is_auto_r2, is_auto_r3)
    VALUES (p_contest_type || '_' || p_year || '_' || v_pn, p_contest_type, p_year, v_pn, v_name, v_stellung,
            COALESCE((v_entry->>'is_auto_r2')::BOOLEAN, true),
            COALESCE((v_entry->>'is_auto_r3')::BOOLEAN, true))
    ON CONFLICT (contest_type, year, person_number) DO UPDATE
    SET name = EXCLUDED.name,
        stellung = CASE
          WHEN v_entry ? 'stellung' AND NULLIF(btrim(COALESCE(v_entry->>'stellung', '')), '') IS NOT NULL THEN EXCLUDED.stellung
          ELSE public.contest_results.stellung
        END,
        is_auto_r2 = COALESCE((v_entry->>'is_auto_r2')::BOOLEAN, public.contest_results.is_auto_r2),
        is_auto_r3 = COALESCE((v_entry->>'is_auto_r3')::BOOLEAN, public.contest_results.is_auto_r3),
        updated_at = now();

    FOR v_rnd_key, v_rnd_obj IN SELECT * FROM jsonb_each(COALESCE(v_entry->'rounds', '{}'::jsonb)) LOOP
      v_rnd_int := v_rnd_key::INTEGER;

      IF v_rnd_obj ? 'team' THEN
        v_team := btrim(COALESCE(v_rnd_obj->>'team', ''));
        IF v_team = 'Pool' THEN v_team := ''; END IF;
        EXECUTE format(
          'UPDATE public.contest_results SET r%s_team = $1, updated_at = now() WHERE contest_type = $2 AND year = $3 AND person_number = $4',
          v_rnd_int
        ) USING v_team, p_contest_type, p_year, v_pn;
      END IF;

      IF v_rnd_obj ? 'p1' THEN
        v_p1_int := CASE
          WHEN v_rnd_obj->'p1' IS NULL OR jsonb_typeof(v_rnd_obj->'p1') = 'null' THEN NULL
          WHEN jsonb_typeof(v_rnd_obj->'p1') = 'string' AND btrim(v_rnd_obj->>'p1') = '' THEN NULL
          ELSE ((v_rnd_obj->>'p1')::NUMERIC)::INTEGER
        END;
        EXECUTE format(
          'UPDATE public.contest_results SET r%s_p1 = $1, updated_at = now() WHERE contest_type = $2 AND year = $3 AND person_number = $4',
          v_rnd_int
        ) USING v_p1_int, p_contest_type, p_year, v_pn;
      END IF;

      IF p_contest_type = 'gruppe' AND v_rnd_obj ? 'p2' THEN
        v_p2_int := CASE
          WHEN v_rnd_obj->'p2' IS NULL OR jsonb_typeof(v_rnd_obj->'p2') = 'null' THEN NULL
          WHEN jsonb_typeof(v_rnd_obj->'p2') = 'string' AND btrim(v_rnd_obj->>'p2') = '' THEN NULL
          ELSE ((v_rnd_obj->>'p2')::NUMERIC)::INTEGER
        END;
        EXECUTE format(
          'UPDATE public.contest_results SET r%s_p2 = $1, updated_at = now() WHERE contest_type = $2 AND year = $3 AND person_number = $4',
          v_rnd_int
        ) USING v_p2_int, p_contest_type, p_year, v_pn;
      END IF;
    END LOOP;

    v_updated_count := v_updated_count + 1;
  END LOOP;

  -- 8. Endzustand-Team-Limit-Pruefung ueber ALLE Zeilen in contest_results (inkl. Bestandsschuetzen!)
  v_max_per_team := CASE WHEN p_contest_type = 'gruppe' THEN 5 ELSE 4 END;
  FOREACH v_r IN ARRAY v_allowed_rounds LOOP
    EXECUTE format(
      'SELECT r%s_team AS team_name, count(*)::INT AS cnt
       FROM public.contest_results
       WHERE contest_type = $1 AND year = $2
         AND r%s_team IS NOT NULL AND btrim(r%s_team) <> '''' AND btrim(r%s_team) <> ''Pool''
       GROUP BY r%s_team
       HAVING count(*) > $3
       LIMIT 1',
      v_r, v_r, v_r, v_r, v_r
    ) INTO v_over_limit USING p_contest_type, p_year, v_max_per_team;

    IF v_over_limit.team_name IS NOT NULL THEN
      RAISE EXCEPTION 'TEAM_LIMIT_EXCEEDED: Runde % - Team "%" hat % Schuetzen (max. % erlaubt).',
        v_r, v_over_limit.team_name, v_over_limit.cnt, v_max_per_team
        USING ERRCODE = '22023';
    END IF;
  END LOOP;

  -- 9. Optionaler atomarer Setup-Sync (nur grenzland, innerhalb bestehender Locks)
  IF p_sync_setups THEN
    FOR v_r IN REVERSE 3 .. 1 LOOP
      IF EXISTS (
        SELECT 1 FROM public.contest_results cr
        WHERE cr.contest_type = 'grenzland' AND cr.year = p_year
          AND btrim(COALESCE(
            CASE v_r WHEN 1 THEN cr.r1_team WHEN 2 THEN cr.r2_team ELSE cr.r3_team END,
            ''
          )) NOT IN ('', 'Pool')
      ) THEN
        v_last_round := v_r;
        EXIT;
      END IF;
    END LOOP;

    IF v_last_round IS NOT NULL THEN
      FOR v_sync_team_name IN
        SELECT DISTINCT btrim(
          CASE v_last_round WHEN 1 THEN cr.r1_team WHEN 2 THEN cr.r2_team ELSE cr.r3_team END
        ) AS tname
        FROM public.contest_results cr
        WHERE cr.contest_type = 'grenzland' AND cr.year = p_year
          AND btrim(COALESCE(
            CASE v_last_round WHEN 1 THEN cr.r1_team WHEN 2 THEN cr.r2_team ELSE cr.r3_team END,
            ''
          )) NOT IN ('', 'Pool')
        ORDER BY tname ASC
      LOOP
        v_sync_idx := v_sync_idx + 1;
        v_sync_teams := array_append(v_sync_teams, v_sync_team_name);
        INSERT INTO public.contest_teams (id, contest_type, year, team_name, max_shooters, sort_order)
        VALUES (
          'grenzland_' || p_year || '_' || lower(regexp_replace(v_sync_team_name, '[^a-zA-Z0-9]', '_', 'g')),
          'grenzland',
          p_year,
          v_sync_team_name,
          4,
          v_sync_idx * 10
        )
        ON CONFLICT (contest_type, year, team_name) DO UPDATE
        SET max_shooters = EXCLUDED.max_shooters,
            sort_order = EXCLUDED.sort_order,
            updated_at = now();
      END LOOP;

      DELETE FROM public.contest_teams
      WHERE contest_type = 'grenzland' AND year = p_year
        AND NOT (team_name = ANY(v_sync_teams));

      DELETE FROM public.contest_setups
      WHERE contest_type = 'grenzland' AND year = p_year;

      v_sync_idx := 0;
      FOR v_setup_row IN
        SELECT cr.person_number,
               cr.name,
               btrim(CASE v_last_round WHEN 1 THEN cr.r1_team WHEN 2 THEN cr.r2_team ELSE cr.r3_team END) AS team_name
        FROM public.contest_results cr
        WHERE cr.contest_type = 'grenzland' AND cr.year = p_year
          AND btrim(COALESCE(
            CASE v_last_round WHEN 1 THEN cr.r1_team WHEN 2 THEN cr.r2_team ELSE cr.r3_team END,
            ''
          )) NOT IN ('', 'Pool')
        ORDER BY team_name ASC, cr.name ASC
      LOOP
        v_sync_idx := v_sync_idx + 1;
        INSERT INTO public.contest_setups (id, contest_type, year, person_number, name, team, stellung, sort_order)
        VALUES (
          'setup_grenzland_' || p_year || '_' || v_setup_row.person_number,
          'grenzland',
          p_year,
          v_setup_row.person_number,
          v_setup_row.name,
          v_setup_row.team_name,
          'main',
          v_sync_idx
        );
      END LOOP;
    END IF;
  END IF;

  SELECT results_version, setup_version, updated_at
  INTO v_new_results_version, v_new_setup_version, v_new_updated_at
  FROM public.contest_seasons
  WHERE contest_type = p_contest_type AND year = p_year;

  RETURN jsonb_build_object(
    'success', true,
    'contest_type', p_contest_type,
    'year', p_year,
    'results_version', v_new_results_version,
    'setup_version', v_new_setup_version,
    'updated_count', v_updated_count,
    'synced_setups', p_sync_setups AND (v_last_round IS NOT NULL),
    'synced_from_round', v_last_round,
    'updated_at', v_new_updated_at
  );
END;
$$;

ALTER FUNCTION public.save_contest_results_atomic(TEXT, INTEGER, BIGINT, JSONB, INTEGER[], BOOLEAN, BIGINT) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.save_contest_results_atomic(TEXT, INTEGER, BIGINT, JSONB, INTEGER[], BOOLEAN, BIGINT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_contest_results_atomic(TEXT, INTEGER, BIGINT, JSONB, INTEGER[], BOOLEAN, BIGINT) TO authenticated;


-- ==============================================================================
-- 8. NEUE SPALTENISOLIERTE RPC: save_jm_competition_results_atomic
--    (jm_verein, jm_verband, jm_kantonal)
-- ==============================================================================

CREATE OR REPLACE FUNCTION public.save_jm_competition_results_atomic(
  p_season_year INTEGER,
  p_competition TEXT,
  p_expected_jm_version BIGINT,
  p_entries JSONB,
  p_allow_archived_window BOOLEAN DEFAULT false
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth', 'pg_temp'
AS $$
DECLARE
  v_jm public.jm_seasons;
  v_win_id UUID;
  v_target_title_norm TEXT;
  v_target_pct_norm TEXT;
  v_grid JSONB;
  v_row0 JSONB;
  v_row2 JSONB;
  v_row3 JSONB;
  v_row4 JSONB;
  v_has_status BOOLEAN := false;
  v_off INT := 0;
  v_col_rang INT := 0;
  v_col_first_comp INT;
  v_col_total INT;
  v_col_streich INT;
  v_target_col INT := -1;
  v_target_col_hits INT := 0;
  v_target_pct_col INT := -1;
  v_target_pct_hits INT := 0;
  v_target_title_exact TEXT;
  v_max_pts_raw TEXT;
  v_max_pts NUMERIC;
  v_grid_len INT;
  v_active_cols INT[] := ARRAY[]::INT[];
  v_active_count INT := 0;
  v_c INT;
  v_comp_title TEXT;
  v_entry JSONB;
  v_key TEXT;
  v_pn TEXT;
  v_seen_pns TEXT[] := ARRAY[]::TEXT[];
  v_member RECORD;
  v_mem_lic TEXT;
  v_mem_norm1 TEXT;
  v_mem_norm2 TEXT;
  v_pts_raw JSONB;
  v_pts_num NUMERIC;
  v_row_idx INT;
  v_g_row JSONB;
  v_g_nach TEXT;
  v_g_vor TEXT;
  v_g_liz TEXT;
  v_match_count INT;
  v_matched_row_idx INT;
  v_touched_jm_rows INT[] := ARRAY[]::INT[];
  v_jm_updated INT := 0;
  v_skipped_outside_jm INT := 0;
  v_jr_excl JSONB;
  v_jr_excl_norm TEXT[] := ARRAY[]::TEXT[];
  v_pct_val NUMERIC;
  v_valid_pcts NUMERIC[];
  v_total_pct NUMERIC;
  v_streich NUMERIC;
  v_final_total NUMERIC;
  v_pct_col INT;
  v_s_idx INT;
  v_shooter_rec public.jm_shooters%ROWTYPE;
  v_new_schiessen JSONB;
  v_s_item JSONB;
  v_s_name TEXT;
  v_s_pct NUMERIC;
  v_jr_pcts NUMERIC[];
  v_jr_active INT;
  v_jr_max NUMERIC;
  v_jr_streich NUMERIC;
  v_jr_total NUMERIC;
  v_rank_rec RECORD;
  v_new_rank INT;
  v_new_jm_version BIGINT;
  v_new_updated_at TIMESTAMPTZ;
BEGIN
  -- 1. RBAC
  IF NOT (auth.has_role('admin'::public.app_role) OR public.rbac_allows(ARRAY['jahresmeisterschaft.manage'])) THEN
    RAISE EXCEPTION 'Keine Berechtigung fuer Jahresmeisterschaft-Import (jahresmeisterschaft.manage erforderlich).'
      USING ERRCODE = '42501';
  END IF;

  -- 2. Pflichtparameter
  IF p_season_year IS NULL THEN
    RAISE EXCEPTION 'INVALID_SEASON_YEAR: p_season_year darf nicht NULL sein.'
      USING ERRCODE = '22023';
  END IF;

  v_target_title_norm := CASE p_competition
    WHEN 'jm_verein' THEN 'vereinswettschiessen'
    WHEN 'jm_verband' THEN 'verbandsschiessen'
    WHEN 'jm_kantonal' THEN 'kantonalstich'
    ELSE NULL
  END;
  IF v_target_title_norm IS NULL THEN
    RAISE EXCEPTION 'INVALID_COMPETITION: "%" ist nicht erlaubt (erlaubt: jm_verein, jm_verband, jm_kantonal).',
      COALESCE(p_competition, '<NULL>')
      USING ERRCODE = '22023';
  END IF;
  v_target_pct_norm := v_target_title_norm || ' %';

  IF p_expected_jm_version IS NULL THEN
    RAISE EXCEPTION 'CONFLICT_STALE_DATA: p_expected_jm_version darf nicht NULL sein.'
      USING ERRCODE = '40001';
  END IF;

  IF p_entries IS NULL OR jsonb_typeof(p_entries) <> 'array' THEN
    RAISE EXCEPTION 'INVALID_PAYLOAD: p_entries muss ein JSON-Array sein.'
      USING ERRCODE = '22023';
  END IF;

  -- 3. Lock VOR Saison-/Archiv-/Versionspruefung
  SELECT * INTO v_jm
  FROM public.jm_seasons
  WHERE jahr = 'current'
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'SEASON_METADATA_MISSING: Aktive JM-Saison ("current") fehlt.'
      USING ERRCODE = '42501';
  END IF;

  -- 4. Null-sichere Saisonpruefung & Archivschutz
  IF v_jm.season_year IS DISTINCT FROM p_season_year THEN
    RAISE EXCEPTION 'SEASON_MISMATCH: Aktive JM steht auf %, Anfrage gilt fuer %.',
      COALESCE(v_jm.season_year::TEXT, '<NULL>'), p_season_year
      USING ERRCODE = '22023';
  END IF;

  IF v_jm.is_archived THEN
    IF NOT COALESCE(p_allow_archived_window, false) THEN
      RAISE EXCEPTION 'ARCHIVED_SEASON_READONLY: Jahresmeisterschaft % ist archiviert.', v_jm.season_year
        USING ERRCODE = '42501';
    END IF;
    v_win_id := public.get_active_correction_window_id('jahresmeisterschaft', '', v_jm.season_year);
    IF v_win_id IS NULL THEN
      RAISE EXCEPTION 'ARCHIVED_SEASON_READONLY: Jahresmeisterschaft % ist archiviert (kein aktives Korrekturfenster).',
        v_jm.season_year
        USING ERRCODE = '42501';
    END IF;
  END IF;

  -- 5. Optimistic-Lock-Pruefung NACH Lock
  IF v_jm.jm_version <> p_expected_jm_version THEN
    RAISE EXCEPTION 'CONFLICT_STALE_DATA: Jahresmeisterschaft % wurde zwischenzeitlich geaendert (erwartet Version %, aktuell %).',
      v_jm.season_year, p_expected_jm_version, v_jm.jm_version
      USING ERRCODE = '40001';
  END IF;

  -- 6. Zielspalte, Prozentspalte & max_pts strikt validieren (Fail-Closed, keine Defaults!)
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
  v_col_total := 18 + v_off;
  v_col_streich := 31 + v_off;

  FOR v_c IN v_col_first_comp .. (v_col_total - 1) LOOP
    IF lower(btrim(COALESCE(v_row2->>v_c, ''))) = v_target_title_norm THEN
      v_target_col := v_c;
      v_target_title_exact := btrim(v_row2->>v_c);
      v_target_col_hits := v_target_col_hits + 1;
    END IF;
  END LOOP;

  IF v_target_col_hits = 0 THEN
    RAISE EXCEPTION 'JM_COMPETITION_COLUMN_MISSING: Zielspalte "%" fehlt in jm_seasons.raw_grid[2].', v_target_title_norm
      USING ERRCODE = '22023';
  END IF;
  IF v_target_col_hits > 1 THEN
    RAISE EXCEPTION 'JM_COMPETITION_COLUMN_AMBIGUOUS: Zielspalte "%" kommt %x in jm_seasons.raw_grid[2] vor.',
      v_target_title_norm, v_target_col_hits
      USING ERRCODE = '22023';
  END IF;

  FOR v_c IN (v_col_total + 1) .. GREATEST(jsonb_array_length(v_row2) - 1, v_col_total + 1) LOOP
    IF lower(btrim(COALESCE(v_row2->>v_c, ''))) = v_target_pct_norm THEN
      v_target_pct_col := v_c;
      v_target_pct_hits := v_target_pct_hits + 1;
    END IF;
  END LOOP;

  IF v_target_pct_hits <> 1 THEN
    RAISE EXCEPTION 'JM_PERCENT_COLUMN_INVALID: Prozentspalte "%" hat % Treffer (erwartet exakt 1).',
      v_target_pct_norm, v_target_pct_hits
      USING ERRCODE = '22023';
  END IF;

  v_max_pts_raw := btrim(COALESCE(v_row3->>v_target_col, ''));
  IF v_max_pts_raw = '' OR v_max_pts_raw !~ '^[0-9]+([.,][0-9]+)?$' THEN
    RAISE EXCEPTION 'JM_MAX_POINTS_INVALID: max_pts in raw_grid[3][%] fehlt oder ist ungueltig ("%").',
      v_target_col, v_max_pts_raw
      USING ERRCODE = '22023';
  END IF;
  v_max_pts := replace(v_max_pts_raw, ',', '.')::NUMERIC;
  IF v_max_pts <= 0 THEN
    RAISE EXCEPTION 'JM_MAX_POINTS_INVALID: max_pts muss > 0 sein (erhalten: %).', v_max_pts
      USING ERRCODE = '22023';
  END IF;

  FOR v_c IN v_col_first_comp .. (v_col_total - 1) LOOP
    v_comp_title := btrim(COALESCE(v_row2->>v_c, ''));
    IF v_comp_title <> '' AND lower(v_comp_title) <> 'leer' AND public._jm_is_checked(v_row0->v_c) THEN
      v_active_cols := array_append(v_active_cols, v_c);
    END IF;
  END LOOP;
  v_active_count := COALESCE(array_length(v_active_cols, 1), 0);

  -- 7. Eintraege validieren & ausschliesslich in Zielspalte + Prozentspalte schreiben
  FOR v_entry IN SELECT * FROM jsonb_array_elements(p_entries) LOOP
    FOR v_key IN SELECT jsonb_object_keys(v_entry) LOOP
      IF v_key NOT IN ('person_number', 'points') THEN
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

    SELECT person_number::TEXT AS pn, last_name, first_name, address_number
    INTO v_member
    FROM public.members WHERE person_number::TEXT = v_pn;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'INVALID_PERSON_NUMBER: Mitglied "%" existiert nicht in public.members.', v_pn
        USING ERRCODE = '22023';
    END IF;

    -- Punkte validieren (NULL oder "" erlaubt -> leert Zelle)
    v_pts_raw := v_entry->'points';
    v_pts_num := NULL;
    IF v_pts_raw IS NOT NULL AND jsonb_typeof(v_pts_raw) <> 'null' THEN
      IF jsonb_typeof(v_pts_raw) = 'number' THEN
        v_pts_num := (v_pts_raw)::NUMERIC;
      ELSIF jsonb_typeof(v_pts_raw) = 'string' THEN
        IF btrim(v_pts_raw #>> '{}') = '' THEN
          v_pts_num := NULL;
        ELSIF btrim(v_pts_raw #>> '{}') ~ '^[0-9]+([.,][0-9]+)?$' THEN
          v_pts_num := replace(btrim(v_pts_raw #>> '{}'), ',', '.')::NUMERIC;
        ELSE
          RAISE EXCEPTION 'INVALID_POINTS_RANGE: Ungueltiger Punktwert "%" fuer Mitglied "%".',
            v_pts_raw #>> '{}', v_pn
            USING ERRCODE = '22023';
        END IF;
      ELSE
        RAISE EXCEPTION 'INVALID_POINTS_RANGE: Ungueltiger Typ fuer points bei Mitglied "%".', v_pn
          USING ERRCODE = '22023';
      END IF;
      IF v_pts_num IS NOT NULL AND (v_pts_num < 0 OR v_pts_num > v_max_pts) THEN
        RAISE EXCEPTION 'INVALID_POINTS_RANGE: Punkte % ausserhalb 0..% fuer Mitglied "%".',
          v_pts_num, v_max_pts, v_pn
          USING ERRCODE = '22023';
      END IF;
    END IF;

    -- Strenge Schuetzenzuordnung (Praezisierung T43):
    -- Fall 1: Verwendbare Lizenznummer -> NUR Lizenzabgleich, KEIN stiller Namens-Fallback!
    -- Fall 2: Keine Lizenznummer -> exakter Namensabgleich NUR gegen Zeilen ohne Lizenz!
    v_mem_lic := ltrim(regexp_replace(COALESCE(v_member.address_number::TEXT, ''), '[^0-9]', '', 'g'), '0');
    v_mem_norm1 := public._norm_shooter_name(COALESCE(v_member.last_name, '') || ' ' || COALESCE(v_member.first_name, ''));
    v_mem_norm2 := public._norm_shooter_name(COALESCE(v_member.first_name, '') || ' ' || COALESCE(v_member.last_name, ''));
    v_match_count := 0;
    v_matched_row_idx := NULL;

    IF v_mem_lic <> '' THEN
      FOR v_row_idx IN 5 .. (v_grid_len - 1) LOOP
        IF v_row_idx IN (13, 14) THEN CONTINUE; END IF;
        v_g_row := v_grid->v_row_idx;
        IF v_g_row IS NULL OR jsonb_typeof(v_g_row) <> 'array' THEN CONTINUE; END IF;
        v_g_nach := btrim(COALESCE(v_g_row->>1, ''));
        v_g_vor := btrim(COALESCE(v_g_row->>2, ''));
        IF v_g_nach = '' AND v_g_vor = '' THEN CONTINUE; END IF;

        v_g_liz := ltrim(regexp_replace(COALESCE(v_g_row->>4, ''), '[^0-9]', '', 'g'), '0');
        IF v_g_liz = v_mem_lic THEN
          v_match_count := v_match_count + 1;
          v_matched_row_idx := v_row_idx;
        END IF;
      END LOOP;

      IF v_match_count > 1 THEN
        RAISE EXCEPTION 'JM_SHOOTER_AMBIGUOUS: Lizenz "%" (Mitglied %) ist %x im JM-Grid vorhanden.',
          v_mem_lic, v_pn, v_match_count
          USING ERRCODE = '22023';
      END IF;
    ELSE
      FOR v_row_idx IN 5 .. (v_grid_len - 1) LOOP
        IF v_row_idx IN (13, 14) THEN CONTINUE; END IF;
        v_g_row := v_grid->v_row_idx;
        IF v_g_row IS NULL OR jsonb_typeof(v_g_row) <> 'array' THEN CONTINUE; END IF;
        v_g_nach := btrim(COALESCE(v_g_row->>1, ''));
        v_g_vor := btrim(COALESCE(v_g_row->>2, ''));
        IF v_g_nach = '' AND v_g_vor = '' THEN CONTINUE; END IF;

        v_g_liz := ltrim(regexp_replace(COALESCE(v_g_row->>4, ''), '[^0-9]', '', 'g'), '0');
        IF v_g_liz <> '' THEN CONTINUE; END IF;

        IF public._norm_shooter_name(v_g_nach || ' ' || v_g_vor) IN (v_mem_norm1, v_mem_norm2)
           OR public._norm_shooter_name(v_g_vor || ' ' || v_g_nach) IN (v_mem_norm1, v_mem_norm2) THEN
          v_match_count := v_match_count + 1;
          v_matched_row_idx := v_row_idx;
        END IF;
      END LOOP;

      IF v_match_count > 1 THEN
        RAISE EXCEPTION 'JM_SHOOTER_AMBIGUOUS: Name "% %" (Mitglied %, ohne Lizenz) ist %x im JM-Grid vorhanden.',
          v_member.last_name, v_member.first_name, v_pn, v_match_count
          USING ERRCODE = '22023';
      END IF;
    END IF;

    IF v_matched_row_idx IS NULL THEN
      v_skipped_outside_jm := v_skipped_outside_jm + 1;
      CONTINUE;
    END IF;

    -- Ausschliesslich Zielspalte und zugehoerige Prozentspalte beschreiben
    IF v_pts_num IS NULL THEN
      v_grid := jsonb_set(v_grid, ARRAY[v_matched_row_idx::TEXT, v_target_col::TEXT], '""'::jsonb, true);
      v_grid := jsonb_set(v_grid, ARRAY[v_matched_row_idx::TEXT, v_target_pct_col::TEXT], '""'::jsonb, true);
    ELSE
      v_grid := jsonb_set(v_grid, ARRAY[v_matched_row_idx::TEXT, v_target_col::TEXT], to_jsonb(trim_scale(v_pts_num)), true);
      IF v_pts_num > 0 THEN
        v_pct_val := trim_scale(round(((v_pts_num / v_max_pts) * 100)::NUMERIC, 2));
        v_grid := jsonb_set(v_grid, ARRAY[v_matched_row_idx::TEXT, v_target_pct_col::TEXT], to_jsonb(v_pct_val), true);
      ELSE
        v_grid := jsonb_set(v_grid, ARRAY[v_matched_row_idx::TEXT, v_target_pct_col::TEXT], to_jsonb(0), true);
      END IF;
    END IF;

    IF NOT (v_matched_row_idx = ANY(v_touched_jm_rows)) THEN
      v_touched_jm_rows := array_append(v_touched_jm_rows, v_matched_row_idx);
    END IF;
    v_jm_updated := v_jm_updated + 1;
  END LOOP;

  -- 8. Abhaengige Totals, Streichresultate, Junioren-Wertung & Raenge neu berechnen
  IF COALESCE(array_length(v_touched_jm_rows, 1), 0) > 0 THEN
    v_jr_excl := COALESCE(v_jm.junior_exclusions, '[]'::jsonb);
    IF jsonb_typeof(v_jr_excl) = 'array' THEN
      SELECT COALESCE(array_agg(DISTINCT lower(btrim(x))), ARRAY[]::TEXT[])
      INTO v_jr_excl_norm
      FROM jsonb_array_elements_text(v_jr_excl) AS x
      WHERE btrim(x) <> '';
    END IF;

    FOREACH v_row_idx IN ARRAY v_touched_jm_rows LOOP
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

      -- Zugehoerige jm_shooters-Zeile gezielt aktualisieren (nur dieser eine Wettkampf!)
      v_g_liz := ltrim(regexp_replace(COALESCE(v_g_row->>4, ''), '[^0-9]', '', 'g'), '0');
      v_shooter_rec := NULL;
      IF v_g_liz <> '' THEN
        SELECT * INTO v_shooter_rec
        FROM public.jm_shooters js
        WHERE js.jahr = 'current'
          AND ltrim(regexp_replace(COALESCE(js.person_number, ''), '[^0-9]', '', 'g'), '0') = v_g_liz
        LIMIT 1;
      END IF;

      IF v_shooter_rec.id IS NULL THEN
        SELECT * INTO v_shooter_rec
        FROM public.jm_shooters js
        WHERE js.jahr = 'current'
          AND js.id ~ ('^current_L[12]_' || v_row_idx::TEXT || '_')
        LIMIT 1;
      END IF;

      IF v_shooter_rec.id IS NOT NULL THEN
        v_new_schiessen := '[]'::jsonb;
        v_jr_pcts := ARRAY[]::NUMERIC[];
        v_jr_active := 0;

        FOR v_s_item IN SELECT * FROM jsonb_array_elements(COALESCE(v_shooter_rec.details->'schiessen', '[]'::jsonb)) LOOP
          v_s_name := COALESCE(v_s_item->>'name', '');
          IF lower(btrim(v_s_name)) = v_target_title_norm THEN
            IF NULLIF(btrim(COALESCE(v_g_row->>v_target_col, '')), '') IS NULL THEN
              v_s_pct := 0;
              v_s_item := jsonb_build_object(
                'name', v_s_name,
                'punkte', 0,
                'prozent', 0
              );
            ELSE
              v_s_pct := COALESCE(NULLIF(btrim(COALESCE(v_g_row->>v_target_pct_col, '')), '')::NUMERIC, 0);
              v_s_item := jsonb_build_object(
                'name', v_s_name,
                'punkte', trim_scale((btrim(v_g_row->>v_target_col))::NUMERIC),
                'prozent', trim_scale(v_s_pct)
              );
            END IF;
          ELSE
            v_s_pct := COALESCE((v_s_item->>'prozent')::NUMERIC, 0);
          END IF;

          v_new_schiessen := v_new_schiessen || jsonb_build_array(v_s_item);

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
                  jsonb_set(details, '{schiessen}', v_new_schiessen, true),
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

    -- Rangierung Liga 1 (5..12) und Liga 2 (15..Ende)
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

    UPDATE public.jm_seasons
    SET raw_grid = v_grid,
        updated_at = now()
    WHERE jahr = 'current';
  END IF;

  SELECT jm_version, updated_at INTO v_new_jm_version, v_new_updated_at
  FROM public.jm_seasons WHERE jahr = 'current';

  RETURN jsonb_build_object(
    'success', true,
    'season_year', v_jm.season_year,
    'competition', p_competition,
    'column_title', v_target_title_exact,
    'max_points', v_max_pts,
    'jm_version', v_new_jm_version,
    'jm_updated', v_jm_updated,
    'skipped_outside_jm', v_skipped_outside_jm,
    'updated_at', v_new_updated_at
  );
END;
$$;

ALTER FUNCTION public.save_jm_competition_results_atomic(INTEGER, TEXT, BIGINT, JSONB, BOOLEAN) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.save_jm_competition_results_atomic(INTEGER, TEXT, BIGINT, JSONB, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_jm_competition_results_atomic(INTEGER, TEXT, BIGINT, JSONB, BOOLEAN) TO authenticated;


NOTIFY pgrst, 'reload schema';

COMMIT;
