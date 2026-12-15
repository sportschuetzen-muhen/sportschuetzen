-- ==============================================================================
-- Migration 165: Backfill historische Max-%-Werte & Junioren-Wertung (U21)
-- ==============================================================================
-- Synchronisiert public.jm_shooters.details aus public.jm_seasons für alle
-- bestehenden Saisons (inkl. 2023, 2025, 2026, current):
--   1. Bereinigt details.schiessen strikt auf die aktiven Liga-Wettkämpfe
--   2. Setzt details.max_total_prz dynamisch: (aktive_liga - 1) * 100 (falls > 1)
--   3. Übernimmt details.junior_exclusions aus jm_seasons.junior_exclusions
--   4. Berechnet details.junior_max_total_prz, details.junior_total und
--      details.junior_streichresultat_prz nach der einheitlichen Regel:
--      immer 1 Streichresultat (auch bei reduziertem Junioren-Programm),
--      sobald ein Junior alle für Junioren aktiven Wettkämpfe geschossen hat.
-- ==============================================================================

WITH season_active AS (
    SELECT
        s.jahr,
        COALESCE(s.junior_exclusions, '[]'::jsonb) AS junior_exclusions,
        COALESCE(
            jsonb_agg(trim(s.raw_grid->2->>idx) ORDER BY idx)
            FILTER (WHERE idx IS NOT NULL),
            '[]'::jsonb
        ) AS active_comps
    FROM public.jm_seasons s
    LEFT JOIN LATERAL (
        SELECT idx
        FROM generate_series(0, COALESCE(jsonb_array_length(s.raw_grid->2), 0) - 1) AS idx
        WHERE idx >= (
                CASE
                    WHEN EXISTS (
                        SELECT 1
                        FROM jsonb_array_elements_text(COALESCE(s.raw_grid->4, '[]'::jsonb)) h
                        WHERE lower(trim(h)) = 'status'
                    )
                    THEN 7
                    ELSE 6
                END
              )
          AND idx < COALESCE(
                (
                    SELECT min(i)
                    FROM generate_series(0, COALESCE(jsonb_array_length(s.raw_grid->2), 0) - 1) i
                    WHERE lower(COALESCE(s.raw_grid->2->>i, '')) LIKE '%total%'
                ),
                0
              )
          AND trim(COALESCE(s.raw_grid->2->>idx, '')) <> ''
          AND lower(trim(COALESCE(s.raw_grid->2->>idx, ''))) <> 'leer'
          AND lower(trim(COALESCE(s.raw_grid->0->>idx, ''))) IN ('ja', 'j', 'x', '1', 'true', 'yes', '✓', '✔', '☑')
    ) active_idx ON true
    WHERE jsonb_typeof(s.raw_grid) = 'array'
      AND jsonb_array_length(s.raw_grid) > 5
    GROUP BY s.jahr, s.junior_exclusions
),
season_meta AS (
    SELECT
        jahr,
        junior_exclusions,
        active_comps,
        jsonb_array_length(active_comps) AS liga_active_cnt,
        CASE
            WHEN jsonb_array_length(active_comps) > 1 THEN (jsonb_array_length(active_comps) - 1) * 100
            ELSE jsonb_array_length(active_comps) * 100
        END AS liga_max_prz
    FROM season_active
),
computed AS (
    SELECT
        sh.id,
        sm.liga_max_prz,
        sm.junior_exclusions,
        cleaned.schiessen AS cleaned_schiessen,
        jc.jr_max_prz,
        jc.jr_streich,
        jc.jr_total
    FROM public.jm_shooters sh
    JOIN season_meta sm ON sm.jahr = sh.jahr
    CROSS JOIN LATERAL (
        SELECT COALESCE(
            jsonb_agg(
                jsonb_build_object(
                    'name', ac.comp_name,
                    'punkte', COALESCE(matched.punkte, '0'::jsonb),
                    'prozent', COALESCE(matched.prozent, '0'::jsonb)
                )
                ORDER BY ac.ord
            ),
            '[]'::jsonb
        ) AS schiessen
        FROM jsonb_array_elements_text(sm.active_comps) WITH ORDINALITY AS ac(comp_name, ord)
        LEFT JOIN LATERAL (
            SELECT
                (el->'punkte') AS punkte,
                (el->'prozent') AS prozent
            FROM jsonb_array_elements(COALESCE(sh.details->'schiessen', '[]'::jsonb)) AS el
            WHERE lower(trim(COALESCE(el->>'name', ''))) = lower(trim(ac.comp_name))
            LIMIT 1
        ) matched ON true
    ) cleaned
    CROSS JOIN LATERAL (
        WITH jr_items AS (
            SELECT
                el->>'name' AS cname,
                ROUND(COALESCE((el->>'prozent')::numeric, 0), 2) AS pct
            FROM jsonb_array_elements(cleaned.schiessen) AS el
            WHERE NOT EXISTS (
                SELECT 1
                FROM jsonb_array_elements_text(sm.junior_exclusions) AS ex
                WHERE lower(trim(ex)) = lower(trim(COALESCE(el->>'name', '')))
                   OR (
                        lower(trim(COALESCE(el->>'name', ''))) LIKE 'mannschaft%'
                        AND lower(trim(ex)) IN ('mannschaft', 'mannschaftsschießen', 'mannschaftsschiessen')
                   )
            )
        ),
        agg AS (
            SELECT
                COUNT(*)::int AS active_cnt,
                COUNT(*) FILTER (WHERE pct > 0)::int AS shot_cnt,
                COALESCE(SUM(pct) FILTER (WHERE pct > 0), 0) AS sum_pct,
                COALESCE(MIN(pct) FILTER (WHERE pct > 0), 0) AS min_pct
            FROM jr_items
        ),
        calc AS (
            SELECT
                CASE
                    WHEN active_cnt > 1 THEN (active_cnt - 1) * 100
                    ELSE active_cnt * 100
                END AS jr_max_prz,
                CASE
                    WHEN active_cnt > 1 AND shot_cnt >= active_cnt THEN ROUND(min_pct, 2)
                    ELSE 0
                END AS jr_streich,
                sum_pct
            FROM agg
        )
        SELECT
            jr_max_prz,
            jr_streich,
            GREATEST(0, ROUND((sum_pct - jr_streich)::numeric, 2)) AS jr_total
        FROM calc
    ) jc
)
UPDATE public.jm_shooters sh
SET
    details = COALESCE(sh.details, '{}'::jsonb) || jsonb_build_object(
        'schiessen', c.cleaned_schiessen,
        'max_total_prz', c.liga_max_prz,
        'junior_exclusions', c.junior_exclusions,
        'junior_max_total_prz', c.jr_max_prz,
        'junior_total', c.jr_total,
        'junior_streichresultat_prz', c.jr_streich
    ),
    updated_at = now()
FROM computed c
WHERE sh.id = c.id;
