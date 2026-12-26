-- ==============================================================================
-- Migration: 20261226_phase3_endschiessen_and_accounting_check.sql
-- Phase 3 (Pre-Switch):
--   1. public.check_accounting_year_closed(p_year integer)
--   2. Erweiterung season_unlock_windows & open_season_correction_window um 'endschiessen'
--   3. Fail-Closed Archivschutz-Trigger auf den 4 Endschiessen-Tabellen
--   4. RPCs: public.archive_endschiessen_season & public.init_endschiessen_season
-- ==============================================================================

BEGIN;

-- 1. Buchhaltungs-Abschluss-Check (liefert bewusst nur Status-Flags, keine Betraege)
CREATE OR REPLACE FUNCTION public.check_accounting_year_closed(p_year integer)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'auth', 'pg_temp'
AS $function$
DECLARE
  v_total_entries integer := 0;
  v_closing_entries integer := 0;
  v_saldo_1301 numeric := 0;
BEGIN
  IF NOT (
    public.rbac_allows(ARRAY[
      'jahresmeisterschaft.manage',
      'resultate.manage',
      'endschiessen.manage',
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

  SELECT
    COUNT(*)::integer,
    COUNT(*) FILTER (
      WHERE (konto_soll ~ '^9' AND konto_haben ~ '^(28|29)')
         OR (konto_haben ~ '^9' AND konto_soll ~ '^(28|29)')
    )::integer,
    COALESCE(
      SUM(CASE WHEN konto_soll = '1301' THEN betrag ELSE 0 END)
      - SUM(CASE WHEN konto_haben = '1301' THEN betrag ELSE 0 END),
      0
    )
  INTO v_total_entries, v_closing_entries, v_saldo_1301
  FROM public.accounting_journal
  WHERE jahr = p_year;

  RETURN jsonb_build_object(
    'year', p_year,
    'is_closed', (v_closing_entries > 0),
    'has_journal_entries', (v_total_entries > 0),
    'has_closing_entry', (v_closing_entries > 0),
    'has_open_1301', (ABS(v_saldo_1301) >= 0.01)
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.check_accounting_year_closed(integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.check_accounting_year_closed(integer) TO authenticated;

-- 2. season_unlock_windows & open_season_correction_window um 'endschiessen' erweitern
ALTER TABLE public.season_unlock_windows
  DROP CONSTRAINT IF EXISTS season_unlock_windows_module_check;

ALTER TABLE public.season_unlock_windows
  ADD CONSTRAINT season_unlock_windows_module_check
  CHECK (module = ANY (ARRAY['resultate'::text, 'manager'::text, 'jahresmeisterschaft'::text, 'endschiessen'::text]));

ALTER TABLE public.season_unlock_windows
  DROP CONSTRAINT IF EXISTS season_unlock_windows_check1;

ALTER TABLE public.season_unlock_windows
  ADD CONSTRAINT season_unlock_windows_check1
  CHECK (
    ((module = ANY (ARRAY['jahresmeisterschaft'::text, 'endschiessen'::text])) AND (contest_type = ''::text))
    OR ((module = ANY (ARRAY['resultate'::text, 'manager'::text])) AND (contest_type = ANY (ARRAY['mannschaft'::text, 'gruppe'::text, 'grenzland'::text])))
  );

CREATE OR REPLACE FUNCTION public.open_season_correction_window(
  p_module text,
  p_contest_type text,
  p_year integer,
  p_reason text,
  p_duration_minutes integer DEFAULT 30
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth', 'pg_temp'
AS $function$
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

  IF p_module NOT IN ('resultate', 'manager', 'jahresmeisterschaft', 'endschiessen') THEN
    RAISE EXCEPTION 'INVALID_MODULE: Ungueltiges Modul "%".', p_module
      USING ERRCODE = '22023';
  END IF;

  IF p_module IN ('jahresmeisterschaft', 'endschiessen') THEN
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
$function$;

-- 3. Fail-Closed Archivschutz-Trigger fuer die 4 Endschiessen-Tabellen
CREATE OR REPLACE FUNCTION public._trg_guard_endschiessen_archive()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth', 'pg_temp'
AS $function$
DECLARE
  v_jahr text;
  v_old_jahr text;
  v_is_archived boolean;
  v_old_is_archived boolean;
  v_win_id uuid;
  v_record_id text;
BEGIN
  IF TG_TABLE_NAME = 'endschiessen_seasons' THEN
    IF TG_OP = 'INSERT' THEN
      IF COALESCE(NEW.is_archived, false) = true THEN
        IF NEW.jahr !~ '^\d{4}$' THEN
          RAISE EXCEPTION 'INVALID_YEAR: Ungueltiges Endschiessen-Jahr "%".', NEW.jahr
            USING ERRCODE = '22023';
        END IF;
        v_win_id := public.get_active_correction_window_id('endschiessen', '', NEW.jahr::integer);
        IF v_win_id IS NULL THEN
          RAISE EXCEPTION 'ARCHIVED_SEASON_READONLY: Endschiessen % kann nicht direkt als archiviert angelegt werden.', NEW.jahr
            USING ERRCODE = '42501';
        END IF;
        PERFORM public._log_season_audit(
          'endschiessen', '', NEW.jahr::integer, TG_TABLE_NAME, NEW.jahr, TG_OP,
          v_win_id, 'Aenderung im Admin-Korrekturfenster', NULL, to_jsonb(NEW)
        );
      END IF;
      RETURN NEW;
    END IF;

    -- UPDATE oder DELETE auf endschiessen_seasons
    IF COALESCE(OLD.is_archived, false) = false THEN
      -- Nicht-archivierte Saison darf bearbeitet oder regulaer archiviert werden (false -> true)
      IF TG_OP = 'DELETE' THEN
        RETURN OLD;
      END IF;
      RETURN NEW;
    END IF;

    IF OLD.jahr !~ '^\d{4}$' THEN
      RAISE EXCEPTION 'ARCHIVED_SEASON_READONLY: Endschiessen % ist archiviert und schreibgeschuetzt.', OLD.jahr
        USING ERRCODE = '42501';
    END IF;

    v_win_id := public.get_active_correction_window_id('endschiessen', '', OLD.jahr::integer);
    IF v_win_id IS NULL THEN
      RAISE EXCEPTION 'ARCHIVED_SEASON_READONLY: Endschiessen % ist archiviert und schreibgeschuetzt.', OLD.jahr
        USING ERRCODE = '42501';
    END IF;

    PERFORM public._log_season_audit(
      'endschiessen', '', OLD.jahr::integer, TG_TABLE_NAME, OLD.jahr, TG_OP,
      v_win_id, 'Aenderung im Admin-Korrekturfenster',
      to_jsonb(OLD),
      CASE WHEN TG_OP = 'DELETE' THEN NULL ELSE to_jsonb(NEW) END
    );

    IF TG_OP = 'DELETE' THEN
      RETURN OLD;
    END IF;
    RETURN NEW;
  END IF;

  -- Kind-Tabellen: endschiessen_stiche, endschiessen_scores, endschiessen_final_series
  v_jahr := CASE WHEN TG_OP = 'DELETE' THEN OLD.jahr ELSE NEW.jahr END;
  v_record_id := CASE WHEN TG_OP = 'DELETE' THEN COALESCE(OLD.id::text, '') ELSE COALESCE(NEW.id::text, '') END;

  -- Bei UPDATE mit Jahr-Wechsel zuerst altes Jahr pruefen
  IF TG_OP = 'UPDATE' AND OLD.jahr IS DISTINCT FROM NEW.jahr THEN
    v_old_jahr := OLD.jahr;
    SELECT s.is_archived INTO v_old_is_archived
    FROM public.endschiessen_seasons s
    WHERE s.jahr = v_old_jahr;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'SEASON_METADATA_MISSING: Endschiessen-Saison "%" nicht gefunden.', v_old_jahr
        USING ERRCODE = 'P0002';
    END IF;

    IF COALESCE(v_old_is_archived, false) = true THEN
      v_win_id := CASE WHEN v_old_jahr ~ '^\d{4}$' THEN public.get_active_correction_window_id('endschiessen', '', v_old_jahr::integer) ELSE NULL END;
      IF v_win_id IS NULL THEN
        RAISE EXCEPTION 'ARCHIVED_SEASON_READONLY: Endschiessen % ist archiviert und schreibgeschuetzt.', v_old_jahr
          USING ERRCODE = '42501';
      END IF;
      PERFORM public._log_season_audit(
        'endschiessen', '', v_old_jahr::integer, TG_TABLE_NAME, v_record_id, TG_OP,
        v_win_id, 'Aenderung im Admin-Korrekturfenster (Jahr-Verschiebung)',
        to_jsonb(OLD), to_jsonb(NEW)
      );
    END IF;
  END IF;

  SELECT s.is_archived INTO v_is_archived
  FROM public.endschiessen_seasons s
  WHERE s.jahr = v_jahr;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'SEASON_METADATA_MISSING: Endschiessen-Saison "%" nicht gefunden.', v_jahr
      USING ERRCODE = 'P0002';
  END IF;

  IF COALESCE(v_is_archived, false) = true THEN
    v_win_id := CASE WHEN v_jahr ~ '^\d{4}$' THEN public.get_active_correction_window_id('endschiessen', '', v_jahr::integer) ELSE NULL END;
    IF v_win_id IS NULL THEN
      RAISE EXCEPTION 'ARCHIVED_SEASON_READONLY: Endschiessen % ist archiviert und schreibgeschuetzt.', v_jahr
        USING ERRCODE = '42501';
    END IF;
    PERFORM public._log_season_audit(
      'endschiessen', '', v_jahr::integer, TG_TABLE_NAME, v_record_id, TG_OP,
      v_win_id, 'Aenderung im Admin-Korrekturfenster',
      CASE WHEN TG_OP = 'INSERT' THEN NULL ELSE to_jsonb(OLD) END,
      CASE WHEN TG_OP = 'DELETE' THEN NULL ELSE to_jsonb(NEW) END
    );
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_guard_endschiessen_seasons_archive ON public.endschiessen_seasons;
CREATE TRIGGER trg_guard_endschiessen_seasons_archive
  BEFORE INSERT OR UPDATE OR DELETE ON public.endschiessen_seasons
  FOR EACH ROW EXECUTE FUNCTION public._trg_guard_endschiessen_archive();

DROP TRIGGER IF EXISTS trg_guard_endschiessen_stiche_archive ON public.endschiessen_stiche;
CREATE TRIGGER trg_guard_endschiessen_stiche_archive
  BEFORE INSERT OR UPDATE OR DELETE ON public.endschiessen_stiche
  FOR EACH ROW EXECUTE FUNCTION public._trg_guard_endschiessen_archive();

DROP TRIGGER IF EXISTS trg_guard_endschiessen_scores_archive ON public.endschiessen_scores;
CREATE TRIGGER trg_guard_endschiessen_scores_archive
  BEFORE INSERT OR UPDATE OR DELETE ON public.endschiessen_scores
  FOR EACH ROW EXECUTE FUNCTION public._trg_guard_endschiessen_archive();

DROP TRIGGER IF EXISTS trg_guard_endschiessen_final_series_archive ON public.endschiessen_final_series;
CREATE TRIGGER trg_guard_endschiessen_final_series_archive
  BEFORE INSERT OR UPDATE OR DELETE ON public.endschiessen_final_series
  FOR EACH ROW EXECUTE FUNCTION public._trg_guard_endschiessen_archive();

-- 4. Endschiessen Saison-Lifecycle RPCs
CREATE OR REPLACE FUNCTION public.archive_endschiessen_season(
  p_year text,
  p_reason text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth', 'pg_temp'
AS $function$
DECLARE
  v_year text := btrim(COALESCE(p_year, ''));
  v_row public.endschiessen_seasons;
BEGIN
  IF NOT (public.rbac_allows(ARRAY['endschiessen.manage']) OR auth.has_role('admin'::public.app_role)) THEN
    RAISE EXCEPTION 'Keine Berechtigung zum Archivieren einer Endschiessen-Saison.'
      USING ERRCODE = '42501';
  END IF;

  IF v_year !~ '^\d{4}$' OR v_year::integer < 2000 OR v_year::integer > 2100 THEN
    RAISE EXCEPTION 'INVALID_YEAR: Ungueltiges Endschiessen-Jahr "%".', v_year
      USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_row
  FROM public.endschiessen_seasons
  WHERE jahr = v_year
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'SEASON_METADATA_MISSING: Endschiessen-Saison "%" nicht gefunden.', v_year
      USING ERRCODE = 'P0002';
  END IF;

  IF COALESCE(v_row.is_archived, false) = true THEN
    RETURN jsonb_build_object(
      'success', true,
      'already_archived', true,
      'jahr', v_row.jahr,
      'is_archived', true
    );
  END IF;

  UPDATE public.endschiessen_seasons
  SET is_archived = true,
      updated_at = now()
  WHERE jahr = v_year
  RETURNING * INTO v_row;

  PERFORM public._log_season_audit(
    'endschiessen', '', v_row.jahr::integer, 'endschiessen_seasons', v_row.jahr,
    'ARCHIVE_SEASON', NULL,
    COALESCE(NULLIF(btrim(p_reason), ''), 'Regulaere Endschiessen-Archivierung'),
    NULL, to_jsonb(v_row)
  );

  RETURN jsonb_build_object(
    'success', true,
    'jahr', v_row.jahr,
    'is_archived', true
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.archive_endschiessen_season(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.archive_endschiessen_season(text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.init_endschiessen_season(
  p_target_year text,
  p_copy_stiche_from_year text DEFAULT NULL::text,
  p_reason text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth', 'pg_temp'
AS $function$
DECLARE
  v_target text := btrim(COALESCE(p_target_year, ''));
  v_src_year text;
  v_copied integer := 0;
  v_row public.endschiessen_seasons;
BEGIN
  IF NOT (public.rbac_allows(ARRAY['endschiessen.manage']) OR auth.has_role('admin'::public.app_role)) THEN
    RAISE EXCEPTION 'Keine Berechtigung zum Anlegen einer Endschiessen-Saison.'
      USING ERRCODE = '42501';
  END IF;

  IF v_target !~ '^\d{4}$' OR v_target::integer < 2000 OR v_target::integer > 2100 THEN
    RAISE EXCEPTION 'INVALID_YEAR: Ungueltiges Endschiessen-Zieljahr "%".', v_target
      USING ERRCODE = '22023';
  END IF;

  IF EXISTS (SELECT 1 FROM public.endschiessen_seasons WHERE jahr = v_target) THEN
    RAISE EXCEPTION 'SEASON_ALREADY_EXISTS: Endschiessen-Saison "%" existiert bereits.', v_target
      USING ERRCODE = '23505';
  END IF;

  INSERT INTO public.endschiessen_seasons (
    jahr, title, is_archived, is_published, live_display_active, config
  )
  VALUES (
    v_target, 'Endschiessen ' || v_target, false, false, false, '{}'::jsonb
  )
  RETURNING * INTO v_row;

  v_src_year := COALESCE(
    NULLIF(btrim(p_copy_stiche_from_year), ''),
    (SELECT s.jahr FROM public.endschiessen_seasons s WHERE s.jahr <> v_target ORDER BY s.jahr DESC LIMIT 1)
  );

  IF v_src_year IS NOT NULL THEN
    INSERT INTO public.endschiessen_stiche (
      jahr, code, title, description, scheibe, schusszahl, modus, sort_order, is_active
    )
    SELECT
      v_target, st.code, st.title, st.description, st.scheibe, st.schusszahl, st.modus, st.sort_order, st.is_active
    FROM public.endschiessen_stiche st
    WHERE st.jahr = v_src_year
    ORDER BY st.sort_order ASC;

    GET DIAGNOSTICS v_copied = ROW_COUNT;
  END IF;

  PERFORM public._log_season_audit(
    'endschiessen', '', v_target::integer, 'endschiessen_seasons', v_target,
    'INIT_SEASON', NULL,
    COALESCE(NULLIF(btrim(p_reason), ''), 'Neue Endschiessen-Saison angelegt'),
    NULL,
    jsonb_build_object(
      'season', to_jsonb(v_row),
      'source_year', v_src_year,
      'copied_stiche_count', v_copied
    )
  );

  RETURN jsonb_build_object(
    'success', true,
    'jahr', v_target,
    'source_year', v_src_year,
    'copied_stiche_count', v_copied
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.init_endschiessen_season(text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.init_endschiessen_season(text, text, text) TO authenticated;

COMMIT;
