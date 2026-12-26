-- ==============================================================================
-- 20261226_phase2_data_cleanup_2026_2027.sql
-- Phase 2: Datenbereinigung 2026/2027
--   A) Vorbereitungssaison 2027: punktlose Altlasten in contest_results entfernen
--   B) Archiv-Struktur 2026: fehlende Teams/Setups fuer mannschaft & gruppe
--      aus contest_results 2026 vervollstaendigen (grenzland 2026 UNBERUEHRT!)
--   C) Veraltetes JM-Archiv 2026 (jm_seasons/jm_shooters) ueber ein regulaeres,
--      protokolliertes Admin-Korrekturfenster aus dem finalen Stand 'current'
--      inkl. Archiv-Statusspalte neu aufbauen ('current', '2023', '2025' UNBERUEHRT!)
-- ==============================================================================

BEGIN;

-- ------------------------------------------------------------------------------
-- TEIL A: Vorbereitungssaison 2027 in contest_results sauber leeren
-- ------------------------------------------------------------------------------
DO $$
DECLARE
  v_scored_cnt INTEGER;
  v_del_cnt INTEGER;
BEGIN
  SELECT count(*) INTO v_scored_cnt
  FROM public.contest_results cr
  WHERE cr.year = 2027
    AND public.contest_result_has_any_score(cr);

  IF v_scored_cnt > 0 THEN
    RAISE EXCEPTION 'ABORT_PHASE2_PART_A: In contest_results (2027) existieren % bepunktete Zeilen!', v_scored_cnt;
  END IF;

  DELETE FROM public.contest_results WHERE year = 2027;
  GET DIAGNOSTICS v_del_cnt = ROW_COUNT;
  RAISE NOTICE 'Teil A abgeschlossen: % punktlose Altlast-Zeilen aus contest_results (2027) entfernt.', v_del_cnt;
END $$;


-- ------------------------------------------------------------------------------
-- TEIL B: Archiv-Struktur 2026 fuer mannschaft & gruppe vervollstaendigen
--         (grenzland 2026 & alle contest_results 2026 bleiben 100 % unangetastet!)
-- ------------------------------------------------------------------------------

-- B.1 mannschaft 2026: fehlende Teams Muhen 1 & Muhen 3 ergaenzen
INSERT INTO public.contest_teams (id, contest_type, year, team_name, max_shooters, sort_order)
VALUES
  ('mannschaft_2026_muhen_1', 'mannschaft', 2026, 'Muhen 1', 8, 10),
  ('mannschaft_2026_muhen_2', 'mannschaft', 2026, 'Muhen 2', 8, 20),
  ('mannschaft_2026_muhen_3', 'mannschaft', 2026, 'Muhen 3', 8, 30)
ON CONFLICT (contest_type, year, team_name) DO UPDATE
SET max_shooters = EXCLUDED.max_shooters,
    sort_order   = EXCLUDED.sort_order,
    updated_at   = now();

-- B.2 mannschaft 2026: fehlende 16 Setups (Muhen 1 & Muhen 3) aus Runde 7 ergaenzen
INSERT INTO public.contest_setups (id, contest_type, year, person_number, name, team, stellung, sort_order)
SELECT
  'setup_mannschaft_2026_' || cr.person_number,
  'mannschaft',
  2026,
  cr.person_number,
  cr.name,
  btrim(cr.r7_team),
  'main',
  row_number() OVER (PARTITION BY btrim(cr.r7_team) ORDER BY cr.name)
FROM public.contest_results cr
WHERE cr.contest_type = 'mannschaft'
  AND cr.year = 2026
  AND btrim(COALESCE(cr.r7_team, '')) IN ('Muhen 1', 'Muhen 3')
ON CONFLICT (contest_type, year, person_number) DO NOTHING;

-- B.3 gruppe 2026: fehlendes Team Muhen 2 ergaenzen
INSERT INTO public.contest_teams (id, contest_type, year, team_name, max_shooters, sort_order)
VALUES
  ('gruppe_2026_muhen_1', 'gruppe', 2026, 'Muhen 1', 5, 10),
  ('gruppe_2026_muhen_2', 'gruppe', 2026, 'Muhen 2', 5, 20)
ON CONFLICT (contest_type, year, team_name) DO UPDATE
SET max_shooters = EXCLUDED.max_shooters,
    sort_order   = EXCLUDED.sort_order,
    updated_at   = now();

-- B.4 gruppe 2026: Setups aus Runde 3 (je 5 Schuetzen, ohne Ueberbelegung)
INSERT INTO public.contest_setups (id, contest_type, year, person_number, name, team, stellung, sort_order)
SELECT
  'setup_gruppe_2026_' || cr.person_number,
  'gruppe',
  2026,
  cr.person_number,
  cr.name,
  btrim(cr.r3_team),
  CASE WHEN lower(COALESCE(cr.stellung, '')) LIKE '%kniend%' THEN 'kniend' ELSE 'liegend' END,
  row_number() OVER (
    PARTITION BY btrim(cr.r3_team)
    ORDER BY CASE WHEN lower(COALESCE(cr.stellung, '')) LIKE '%kniend%' THEN 2 ELSE 1 END, cr.name
  )
FROM public.contest_results cr
WHERE cr.contest_type = 'gruppe'
  AND cr.year = 2026
  AND btrim(COALESCE(cr.r3_team, '')) <> ''
ON CONFLICT (contest_type, year, person_number) DO NOTHING;


-- ------------------------------------------------------------------------------
-- TEIL C: Veraltetes JM-Archiv 2026 aus 'current' sauber neu aufbauen (Variante 4C)
--         Laeuft regulaer ueber ein zeitbegrenztes Admin-Korrekturfenster inkl. Audit.
--         'current', '2023' und '2025' bleiben 100 % read-only und bit-identisch!
-- ------------------------------------------------------------------------------
DO $$
DECLARE
  v_admin_uid UUID := '5eed5c12-4262-4d35-a1de-88d3af1ba708';
  v_admin_email TEXT := 'dan.hunziker@me.com';
  v_win JSONB;
  v_win_id UUID;
  v_cur RECORD;
  v_has_status BOOLEAN := false;
  v_l1_absteiger INTEGER[];
  v_l2_aufsteiger INTEGER[];
  v_absteiger_names TEXT[];
  v_aufsteiger_names TEXT[];
  v_archived_grid JSONB := '[]'::jsonb;
  v_row JSONB;
  v_new_row JSONB;
  v_row_len INTEGER;
  v_insert_val JSONB;
  v_r INTEGER;
  v_inserted_shooters INTEGER;
BEGIN
  -- 1. Transaktionslokaler Admin-JWT-Kontext (ohne Trigger zu deaktivieren!)
  PERFORM set_config(
    'request.jwt.claims',
    json_build_object('sub', v_admin_uid::text, 'email', v_admin_email, 'role', 'authenticated')::text,
    true
  );
  PERFORM set_config('request.jwt.claim.sub', v_admin_uid::text, true);

  IF auth.uid() IS NULL OR NOT auth.has_role('admin'::public.app_role) THEN
    RAISE EXCEPTION 'ABORT_PHASE2_PART_C: Admin-Authentifizierungskontext (auth.uid/has_role) konnte nicht aufgebaut werden.';
  END IF;

  -- 2. Aktuellen Stand READ-ONLY laden ('current' wird NIEMALS geaendert)
  SELECT jahr, season_year, raw_grid, junior_exclusions
  INTO v_cur
  FROM public.jm_seasons
  WHERE jahr = 'current';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'ABORT_PHASE2_PART_C: jm_seasons (current) nicht gefunden.';
  END IF;

  -- Pruefen, dass 'current' noch keine Statusspalte besitzt
  SELECT EXISTS (
    SELECT 1
    FROM jsonb_array_elements_text(COALESCE(v_cur.raw_grid->4, '[]'::jsonb)) AS h(val)
    WHERE lower(btrim(val)) = 'status'
  ) INTO v_has_status;

  IF v_has_status THEN
    RAISE EXCEPTION 'ABORT_PHASE2_PART_C: current.raw_grid enthaelt unerwartet bereits eine Statusspalte.';
  END IF;

  -- 3. Absteiger (letzte 2 aus Liga 1: Zeilen 5..12, Col 18 = Total %)
  SELECT array_agg(row_idx ORDER BY row_idx),
         array_agg(full_name ORDER BY total_val ASC, row_idx ASC)
  INTO v_l1_absteiger, v_absteiger_names
  FROM (
    SELECT
      r AS row_idx,
      btrim(COALESCE(v_cur.raw_grid->r->>2, '') || ' ' || COALESCE(v_cur.raw_grid->r->>1, '')) AS full_name,
      COALESCE(NULLIF(regexp_replace(COALESCE(v_cur.raw_grid->r->>18, ''), '[^0-9.\-]', '', 'g'), '')::numeric, 0) AS total_val
    FROM generate_series(5, 12) AS r
    WHERE btrim(COALESCE(v_cur.raw_grid->r->>1, '')) <> ''
       OR btrim(COALESCE(v_cur.raw_grid->r->>2, '')) <> ''
    ORDER BY total_val ASC, r DESC
    LIMIT 2
  ) sub;

  -- 4. Aufsteiger (beste 2 aus Liga 2: Zeilen 15..Ende, Col 18 = Total %)
  SELECT array_agg(row_idx ORDER BY row_idx),
         array_agg(full_name ORDER BY total_val DESC, row_idx ASC)
  INTO v_l2_aufsteiger, v_aufsteiger_names
  FROM (
    SELECT
      r AS row_idx,
      btrim(COALESCE(v_cur.raw_grid->r->>2, '') || ' ' || COALESCE(v_cur.raw_grid->r->>1, '')) AS full_name,
      COALESCE(NULLIF(regexp_replace(COALESCE(v_cur.raw_grid->r->>18, ''), '[^0-9.\-]', '', 'g'), '')::numeric, 0) AS total_val
    FROM generate_series(15, jsonb_array_length(v_cur.raw_grid) - 1) AS r
    WHERE btrim(COALESCE(v_cur.raw_grid->r->>1, '')) <> ''
       OR btrim(COALESCE(v_cur.raw_grid->r->>2, '')) <> ''
    ORDER BY total_val DESC, r ASC
    LIMIT 2
  ) sub;

  -- Sicherheits-Assertions gegen die verifizierten Live-Ergebnisse
  IF NOT (v_l1_absteiger @> ARRAY[8, 12] AND array_length(v_l1_absteiger, 1) = 2) THEN
    RAISE EXCEPTION 'ABORT_PHASE2_PART_C: Unerwartete Absteiger-Zeilen: % (%)', v_l1_absteiger, v_absteiger_names;
  END IF;

  IF NOT (v_l2_aufsteiger @> ARRAY[32, 36] AND array_length(v_l2_aufsteiger, 1) = 2) THEN
    RAISE EXCEPTION 'ABORT_PHASE2_PART_C: Unerwartete Aufsteiger-Zeilen: % (%)', v_l2_aufsteiger, v_aufsteiger_names;
  END IF;

  -- 5. Archiv-Grid aufbauen (Statusspalte an Index 6 + Titelzelle A1 nur im Archiv '2026' korrigieren)
  FOR v_r IN 0 .. (jsonb_array_length(v_cur.raw_grid) - 1) LOOP
    v_row := COALESCE(v_cur.raw_grid->v_r, '[]'::jsonb);

    IF v_r = 0 THEN
      IF jsonb_array_length(v_row) = 0 THEN
        v_row := '["Jahresmeisterschaft 2026"]'::jsonb;
      ELSE
        v_row := jsonb_set(v_row, '{0}', '"Jahresmeisterschaft 2026"'::jsonb, false);
      END IF;
    END IF;

    v_insert_val := CASE
      WHEN v_r = 4 THEN '"Status"'::jsonb
      WHEN v_r = ANY(v_l1_absteiger) THEN '"▼ Abstieg"'::jsonb
      WHEN v_r = ANY(v_l2_aufsteiger) THEN '"▲ Aufstieg"'::jsonb
      ELSE '""'::jsonb
    END;

    v_row_len := jsonb_array_length(v_row);

    IF v_row_len < 6 THEN
      -- Kurze Zeile sicher bis Index 5 mit "" auffuellen, dann Status-Wert an Index 6 anhaengen
      SELECT jsonb_agg(elem ORDER BY ord)
      INTO v_new_row
      FROM (
        SELECT ord, elem FROM jsonb_array_elements(v_row) WITH ORDINALITY AS t(elem, ord)
        UNION ALL
        SELECT g, '""'::jsonb FROM generate_series(v_row_len + 1, 6) AS g
        UNION ALL
        SELECT 7, v_insert_val
      ) s;
    ELSE
      -- Elemente 1..6 (0-basiert 0..5), neues Element an 6.5 (0-basiert 6), Rest danach
      SELECT jsonb_agg(elem ORDER BY sort_ord)
      INTO v_new_row
      FROM (
        SELECT ord::numeric AS sort_ord, elem
        FROM jsonb_array_elements(v_row) WITH ORDINALITY AS t(elem, ord)
        UNION ALL
        SELECT 6.5::numeric AS sort_ord, v_insert_val AS elem
      ) s;
    END IF;

    v_archived_grid := v_archived_grid || jsonb_build_array(COALESCE(v_new_row, '[]'::jsonb));
  END LOOP;

  -- 6. Offizielles Admin-Korrekturfenster oeffnen
  v_win := public.open_season_correction_window(
    'jahresmeisterschaft',
    '',
    2026,
    'Phase 2: Veralteten Archiv-Snapshot 2026 (13.10.2026) mit finalem Stand 2026 inkl. Statusspalte ersetzen',
    15
  );
  v_win_id := (v_win->>'id')::UUID;

  -- 7. Archiv-Zeile '2026' in jm_seasons aktualisieren
  UPDATE public.jm_seasons
  SET title             = 'Jahresmeisterschaft 2026',
      raw_grid          = v_archived_grid,
      junior_exclusions = v_cur.junior_exclusions,
      is_archived       = true,
      season_year       = 2026,
      updated_at        = now()
  WHERE jahr = '2026';

  -- 8. Veraltete jm_shooters ('2026') durch finalen Stand aus 'current' ersetzen
  DELETE FROM public.jm_shooters WHERE jahr = '2026';

  INSERT INTO public.jm_shooters (
    id, jahr, person_number, name, jahrgang, liga, rang, total,
    streichresultat_prz, status, is_junior, details, created_at, updated_at
  )
  SELECT
    regexp_replace(s.id, '^current_', '2026_'),
    '2026',
    s.person_number,
    s.name,
    s.jahrgang,
    s.liga,
    s.rang,
    s.total,
    s.streichresultat_prz,
    s.status,
    s.is_junior,
    s.details,
    now(),
    now()
  FROM public.jm_shooters s
  WHERE s.jahr = 'current';
  GET DIAGNOSTICS v_inserted_shooters = ROW_COUNT;

  IF v_inserted_shooters <> 39 THEN
    RAISE EXCEPTION 'ABORT_PHASE2_PART_C: Erwartet 39 jm_shooters fuer 2026, erhalten %.', v_inserted_shooters;
  END IF;

  -- 9. Admin-Korrekturfenster sofort wieder schliessen
  PERFORM public.close_season_correction_window(v_win_id);

  -- 10. JWT-Settings bereinigen
  PERFORM set_config('request.jwt.claims', '', true);
  PERFORM set_config('request.jwt.claim.sub', '', true);

  RAISE NOTICE 'Teil C abgeschlossen: JM-Archiv 2026 aktualisiert (Abstieg: %, Aufstieg: %, % Schuetzen, Fenster % geschlossen).',
    v_absteiger_names, v_aufsteiger_names, v_inserted_shooters, v_win_id;
END $$;

COMMIT;
