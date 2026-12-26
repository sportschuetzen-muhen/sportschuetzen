-- ==============================================================================
-- Migration: 20261226_phase3_website_seasons_and_cleanup_2023.sql
-- Phase 3 (Website & Web-App Saison-Auswahl + Bereinigung Archiv 2023):
--   1. Fehlenden anon SELECT-Grant auf public.jm_seasons(season_year) ergaenzen
--   2. public.get_active_season_info() um jm_archived_years &
--      endschiessen_published_years erweitern
--   3. Legacy-Archiv '2023' (jm_shooters & jm_seasons) ueber ein regulaeres,
--      protokolliertes Admin-Korrekturfenster entfernen
-- ==============================================================================

BEGIN;

-- 1. Fehlender Spalten-Grant fuer Website/Web-App (anon)
GRANT SELECT (season_year) ON public.jm_seasons TO anon;

-- 2. get_active_season_info() um Archiv- und Endschiessen-Jahre erweitern
CREATE OR REPLACE FUNCTION public.get_active_season_info()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_jm RECORD;
  v_contests JSONB := '{}'::jsonb;
  v_type TEXT;
  v_active_year INTEGER;
  v_latest_archived INTEGER;
  v_archived_years JSONB;
  v_prep_years JSONB;
  v_jm_archived_years JSONB;
  v_endschiessen_published_years JSONB;
BEGIN
  SELECT jahr, season_year, is_archived, jm_version, updated_at
  INTO v_jm
  FROM public.jm_seasons
  WHERE jahr = 'current';

  SELECT COALESCE(
    jsonb_agg(COALESCE(s.season_year, s.jahr::integer) ORDER BY COALESCE(s.season_year, s.jahr::integer) DESC),
    '[]'::jsonb
  )
  INTO v_jm_archived_years
  FROM public.jm_seasons s
  WHERE s.jahr <> 'current'
    AND s.is_archived = true
    AND s.jahr ~ '^\d{4}$';

  SELECT COALESCE(
    jsonb_agg(e.jahr::integer ORDER BY e.jahr::integer DESC),
    '[]'::jsonb
  )
  INTO v_endschiessen_published_years
  FROM public.endschiessen_seasons e
  WHERE e.is_published = true
    AND e.jahr ~ '^\d{4}$';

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
    'jm_archived_years', v_jm_archived_years,
    'endschiessen_published_years', v_endschiessen_published_years,
    'contests', v_contests,
    'default_active_year', COALESCE(
      v_jm.season_year,
      (v_contests->'mannschaft'->>'active_year')::INTEGER,
      (v_contests->'mannschaft'->>'latest_archived_year')::INTEGER
    )
  );
END;
$function$;

-- 3. Legacy-Archiv '2023' idempotent & revisionssicher ueber Admin-Korrekturfenster entfernen
DO $$
DECLARE
  v_admin_uid UUID := '5eed5c12-4262-4d35-a1de-88d3af1ba708';
  v_admin_email TEXT := 'dan.hunziker@me.com';
  v_win JSONB;
  v_win_id UUID;
  v_del_shooters INTEGER := 0;
  v_del_seasons INTEGER := 0;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.jm_seasons WHERE jahr = '2023') THEN
    RAISE NOTICE 'Legacy-Archiv 2023 nicht vorhanden – nichts zu loeschen.';
    RETURN;
  END IF;

  PERFORM set_config(
    'request.jwt.claims',
    json_build_object('sub', v_admin_uid::text, 'email', v_admin_email, 'role', 'authenticated')::text,
    true
  );
  PERFORM set_config('request.jwt.claim.sub', v_admin_uid::text, true);

  IF auth.uid() IS NULL OR NOT auth.has_role('admin'::public.app_role) THEN
    RAISE EXCEPTION 'ABORT_CLEANUP_2023: Admin-Authentifizierungskontext konnte nicht aufgebaut werden.';
  END IF;

  v_win := public.open_season_correction_window(
    'jahresmeisterschaft',
    '',
    2023,
    'Phase 3: Legacy-Archiv 2023 auf Benutzerwunsch entfernen',
    15
  );
  v_win_id := (v_win->>'id')::UUID;

  DELETE FROM public.jm_shooters WHERE jahr = '2023';
  GET DIAGNOSTICS v_del_shooters = ROW_COUNT;

  DELETE FROM public.jm_seasons WHERE jahr = '2023';
  GET DIAGNOSTICS v_del_seasons = ROW_COUNT;

  PERFORM public.close_season_correction_window(v_win_id);

  PERFORM set_config('request.jwt.claims', '', true);
  PERFORM set_config('request.jwt.claim.sub', '', true);

  RAISE NOTICE 'Legacy-Archiv 2023 entfernt: % jm_shooters, % jm_seasons (Fenster % geschlossen).',
    v_del_shooters, v_del_seasons, v_win_id;
END $$;

COMMIT;
