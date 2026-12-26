-- ==============================================================================
-- 20261226_phase2_last_round_copy.sql
-- Phase 2: init_contest_season auf Standard "leer anlegen" (p_copy_teams = false)
--          und bei Uebernahme konsequent auf "Stand letzte Runde" umstellen.
-- ==============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION public.init_contest_season(
  p_contest_type TEXT,
  p_source_year INTEGER,
  p_target_year INTEGER,
  p_copy_teams BOOLEAN DEFAULT false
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
  v_last_round INT := NULL;
  v_max_rounds INT;
  v_default_limit INT;
  v_r INT;
  v_has_team BOOLEAN;
  v_team_col TEXT;
  v_source_mode TEXT := 'empty';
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

  v_max_rounds := CASE WHEN p_contest_type = 'mannschaft' THEN 7 ELSE 3 END;
  v_default_limit := CASE
    WHEN p_contest_type = 'mannschaft' THEN 8
    WHEN p_contest_type = 'gruppe' THEN 5
    ELSE 4
  END;

  INSERT INTO public.contest_seasons (contest_type, year, status)
  VALUES (p_contest_type, p_target_year, 'preparation');

  IF p_copy_teams AND p_source_year IS NOT NULL THEN
    -- 1. Teams aus dem Quelljahr kopieren
    INSERT INTO public.contest_teams (id, contest_type, year, team_name, max_shooters, sort_order)
    SELECT
      p_contest_type || '_' || p_target_year || '_' || lower(regexp_replace(t.team_name, '[^a-zA-Z0-9]', '_', 'g')),
      p_contest_type, p_target_year, t.team_name, t.max_shooters, t.sort_order
    FROM public.contest_teams t
    WHERE t.contest_type = p_contest_type AND t.year = p_source_year
    ON CONFLICT (contest_type, year, team_name) DO NOTHING;
    GET DIAGNOSTICS v_copied_teams = ROW_COUNT;

    -- 2. Letzte belegte Runde in contest_results (p_source_year) ermitteln
    FOR v_r IN REVERSE v_max_rounds .. 1 LOOP
      v_team_col := format('r%s_team', v_r);
      EXECUTE format(
        'SELECT EXISTS (
           SELECT 1 FROM public.contest_results
           WHERE contest_type = $1 AND year = $2
             AND btrim(COALESCE(%I, '''')) <> ''''
             AND btrim(COALESCE(%I, '''')) <> ''Pool''
         )',
        v_team_col, v_team_col
      )
      INTO v_has_team
      USING p_contest_type, p_source_year;

      IF v_has_team THEN
        v_last_round := v_r;
        EXIT;
      END IF;
    END LOOP;

    IF v_last_round IS NOT NULL THEN
      v_source_mode := 'results_last_round';
      v_team_col := format('r%s_team', v_last_round);

      -- 3a. Falls in contest_teams Teams der letzten Runde fehlten, automatisch ergaenzen
      EXECUTE format(
        'INSERT INTO public.contest_teams (id, contest_type, year, team_name, max_shooters, sort_order)
         SELECT
           $1 || ''_'' || $2 || ''_'' || lower(regexp_replace(d.team_name, ''[^a-zA-Z0-9]'', ''_'', ''g'')),
           $1, $2, d.team_name, $3, 100 + (row_number() OVER (ORDER BY d.team_name) * 10)
         FROM (
           SELECT DISTINCT btrim(%I) AS team_name
           FROM public.contest_results
           WHERE contest_type = $1 AND year = $4
             AND btrim(COALESCE(%I, '''')) <> ''''
             AND btrim(COALESCE(%I, '''')) <> ''Pool''
         ) d
         ON CONFLICT (contest_type, year, team_name) DO NOTHING',
        v_team_col, v_team_col, v_team_col
      )
      USING p_contest_type, p_target_year, v_default_limit, p_source_year;

      -- 3b. contest_setups aus der letzten Runde befuellen (keine Ueberbelegung durch Ersatzschuetzen)
      EXECUTE format(
        'INSERT INTO public.contest_setups (id, contest_type, year, person_number, name, team, stellung, sort_order)
         SELECT
           ''setup_'' || $1 || ''_'' || $2 || ''_'' || cr.person_number,
           $1,
           $2,
           cr.person_number,
           cr.name,
           btrim(cr.%I),
           CASE
             WHEN $1 = ''gruppe'' THEN
               CASE WHEN lower(COALESCE(cr.stellung, '''')) LIKE ''%%kniend%%'' THEN ''kniend'' ELSE ''liegend'' END
             ELSE ''main''
           END,
           row_number() OVER (
             PARTITION BY btrim(cr.%I)
             ORDER BY
               CASE WHEN $1 = ''gruppe'' AND lower(COALESCE(cr.stellung, '''')) LIKE ''%%kniend%%'' THEN 2 ELSE 1 END,
               cr.name
           )
         FROM public.contest_results cr
         WHERE cr.contest_type = $1 AND cr.year = $3
           AND btrim(COALESCE(cr.%I, '''')) <> ''''
           AND btrim(COALESCE(cr.%I, '''')) <> ''Pool''
         ON CONFLICT (contest_type, year, person_number) DO NOTHING',
        v_team_col, v_team_col, v_team_col, v_team_col
      )
      USING p_contest_type, p_target_year, p_source_year;
      GET DIAGNOSTICS v_copied_setups = ROW_COUNT;

      -- 3c. Punktloses Geruest in contest_results mit EINHEITLICHEM Team aus der letzten Runde
      EXECUTE format(
        'INSERT INTO public.contest_results (
           id, contest_type, year, person_number, name, stellung,
           r1_team, r2_team, r3_team, r4_team, r5_team, r6_team, r7_team,
           is_auto_r2, is_auto_r3
         )
         SELECT
           $1 || ''_'' || $2 || ''_'' || cr.person_number,
           $1,
           $2,
           cr.person_number,
           cr.name,
           CASE
             WHEN $1 = ''gruppe'' THEN
               CASE WHEN lower(COALESCE(cr.stellung, '''')) LIKE ''%%kniend%%'' THEN ''kniend'' ELSE ''liegend'' END
             ELSE COALESCE(NULLIF(btrim(cr.stellung), ''''), ''liegend'')
           END,
           btrim(cr.%I), btrim(cr.%I), btrim(cr.%I), btrim(cr.%I), btrim(cr.%I), btrim(cr.%I), btrim(cr.%I),
           true, true
         FROM public.contest_results cr
         WHERE cr.contest_type = $1 AND cr.year = $3
           AND btrim(COALESCE(cr.%I, '''')) <> ''''
           AND btrim(COALESCE(cr.%I, '''')) <> ''Pool''
         ON CONFLICT (contest_type, year, person_number) DO NOTHING',
        v_team_col, v_team_col, v_team_col, v_team_col, v_team_col, v_team_col, v_team_col,
        v_team_col, v_team_col
      )
      USING p_contest_type, p_target_year, p_source_year;
      GET DIAGNOSTICS v_copied_results = ROW_COUNT;

    ELSE
      -- 4. Fallback: falls im Quelljahr noch keine Resultate vorliegen, aus contest_setups uebernehmen
      v_source_mode := 'setups_fallback';

      INSERT INTO public.contest_setups (id, contest_type, year, person_number, name, team, stellung, sort_order)
      SELECT
        'setup_' || p_contest_type || '_' || p_target_year || '_' || s.person_number,
        p_contest_type, p_target_year, s.person_number, s.name, s.team, s.stellung, s.sort_order
      FROM public.contest_setups s
      WHERE s.contest_type = p_contest_type AND s.year = p_source_year
      ON CONFLICT (contest_type, year, person_number) DO NOTHING;
      GET DIAGNOSTICS v_copied_setups = ROW_COUNT;

      INSERT INTO public.contest_results (
        id, contest_type, year, person_number, name, stellung,
        r1_team, r2_team, r3_team, r4_team, r5_team, r6_team, r7_team,
        is_auto_r2, is_auto_r3
      )
      SELECT
        p_contest_type || '_' || p_target_year || '_' || s.person_number,
        p_contest_type, p_target_year, s.person_number, s.name,
        CASE
          WHEN p_contest_type = 'gruppe' THEN
            CASE WHEN lower(COALESCE(s.stellung, '')) LIKE '%kniend%' THEN 'kniend' ELSE 'liegend' END
          ELSE 'liegend'
        END,
        s.team, s.team, s.team, s.team, s.team, s.team, s.team,
        true, true
      FROM public.contest_setups s
      WHERE s.contest_type = p_contest_type AND s.year = p_source_year
        AND btrim(COALESCE(s.team, '')) <> ''
        AND btrim(COALESCE(s.team, '')) <> 'Pool'
      ON CONFLICT (contest_type, year, person_number) DO NOTHING;
      GET DIAGNOSTICS v_copied_results = ROW_COUNT;
    END IF;
  END IF;

  -- Aktuelle Team-Anzahl nach eventueller Ergaenzung ermitteln
  IF p_copy_teams AND p_source_year IS NOT NULL THEN
    SELECT count(*) INTO v_copied_teams
    FROM public.contest_teams
    WHERE contest_type = p_contest_type AND year = p_target_year;
  END IF;

  PERFORM public._log_season_audit(
    'resultate', p_contest_type, p_target_year, 'contest_seasons',
    p_contest_type || '_' || p_target_year, 'INIT_PREPARATION', NULL,
    CASE
      WHEN p_copy_teams AND v_last_round IS NOT NULL THEN
        'Initialisiert aus Vorjahr ' || p_source_year::TEXT || ' (Stand Runde ' || v_last_round::TEXT || ')'
      WHEN p_copy_teams THEN
        'Initialisiert aus Team-Setup ' || COALESCE(p_source_year::TEXT, '-')
      ELSE
        'Leer initialisiert (Vorbereitung)'
    END,
    NULL,
    jsonb_build_object(
      'status', 'preparation',
      'source_year', p_source_year,
      'source_mode', v_source_mode,
      'copied_from_round', v_last_round,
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
    'source_mode', v_source_mode,
    'source_round', v_last_round,
    'copied_teams', v_copied_teams,
    'copied_setups', v_copied_setups,
    'copied_results', v_copied_results
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.init_contest_season(TEXT, INTEGER, INTEGER, BOOLEAN) TO authenticated;

COMMIT;
