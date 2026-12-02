-- ==============================================================================
-- MIGRATION 156: SERVERSEITIGE ARCHIV-SUCHE MIT HIGHLIGHT-SNIPPETS (PHASE 2)
-- 1. Ermöglicht Lazy-Loading im Frontend (ohne initialen Transfer von content_text)
-- 2. Kombiniert gewichteten deutschen tsvector-Index mit Teilstring-Suche für
--    zusammengesetzte deutsche Wörter (z. B. "Pacht" -> "Pachtvertrag")
-- 3. SECURITY INVOKER: Erzwingt PostgreSQL-RLS (Mitglieder sehen nie 'vorstand')
-- ==============================================================================

CREATE OR REPLACE FUNCTION public.search_archive_documents(
    p_query TEXT,
    p_category VARCHAR DEFAULT NULL,
    p_subcategory VARCHAR DEFAULT NULL,
    p_decade INT DEFAULT NULL,
    p_status VARCHAR DEFAULT NULL,
    p_include_vorstand BOOLEAN DEFAULT true,
    p_limit INT DEFAULT 200
)
RETURNS TABLE (
    id UUID,
    rank FLOAT,
    snippet TEXT
)
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_clean_query TEXT;
    v_and_query tsquery;
    v_or_query tsquery;
    v_plain_text TEXT;
    v_hl_query tsquery;
    v_eff_limit INT;
BEGIN
    v_clean_query := btrim(coalesce(p_query, ''));
    IF v_clean_query = '' THEN
        RETURN;
    END IF;

    v_eff_limit := LEAST(GREATEST(coalesce(p_limit, 200), 1), 500);

    BEGIN
        v_and_query := plainto_tsquery('german', v_clean_query);
        v_plain_text := v_and_query::TEXT;
        IF v_plain_text <> '' THEN
            v_or_query := replace(v_plain_text, ' & ', ' | ')::tsquery;
        END IF;
    EXCEPTION WHEN OTHERS THEN
        v_and_query := NULL;
        v_or_query := NULL;
    END;

    v_hl_query := coalesce(NULLIF(v_and_query, ''::tsquery), v_or_query);

    RETURN QUERY
    WITH matched AS (
        SELECT
            d.id,
            d.year,
            d.document_date,
            d.title,
            d.content_text,
            (
                CASE WHEN v_and_query IS NOT NULL AND v_and_query::TEXT <> '' AND d.tsv_content @@ v_and_query
                     THEN ts_rank_cd(d.tsv_content, v_and_query) * 3.0 + 0.5
                     ELSE 0.0
                END +
                CASE WHEN v_or_query IS NOT NULL AND v_or_query::TEXT <> '' AND d.tsv_content @@ v_or_query
                     THEN ts_rank(d.tsv_content, v_or_query) * 1.5
                     ELSE 0.0
                END +
                CASE WHEN d.title ILIKE '%' || v_clean_query || '%'
                     THEN 1.5
                     ELSE 0.0
                END +
                CASE WHEN coalesce(d.description, '') ILIKE '%' || v_clean_query || '%'
                     THEN 0.6
                     ELSE 0.0
                END +
                CASE WHEN coalesce(d.original_filename, '') ILIKE '%' || v_clean_query || '%'
                     THEN 0.8
                     ELSE 0.0
                END +
                CASE WHEN coalesce(d.content_text, '') ILIKE '%' || v_clean_query || '%'
                     THEN 0.5
                     ELSE 0.0
                END +
                CASE WHEN coalesce(d.year::TEXT, '') = v_clean_query
                     THEN 1.0
                     ELSE 0.0
                END
            )::FLOAT AS calc_rank,
            CASE
                WHEN coalesce(d.content_text, '') = '' THEN ''
                WHEN v_hl_query IS NOT NULL AND v_hl_query::TEXT <> '' AND d.tsv_content @@ v_hl_query THEN
                    ts_headline(
                        'german',
                        d.content_text,
                        v_hl_query,
                        'StartSel=[[H]], StopSel=[[/H]], MaxWords=28, MinWords=12, ShortWord=2, MaxFragments=1'
                    )
                ELSE ''
            END AS ts_snip,
            strpos(lower(coalesce(d.content_text, '')), lower(v_clean_query)) AS substr_pos
        FROM public.documents d
        WHERE
            (p_category IS NULL OR p_category = '' OR p_category = 'all' OR d.category = p_category)
            AND (p_subcategory IS NULL OR p_subcategory = '' OR p_subcategory = 'all' OR d.subcategory = p_subcategory)
            AND (p_include_vorstand = true OR coalesce(d.visibility, 'members') IN ('public', 'members'))
            AND (
                p_decade IS NULL
                OR (p_decade = 2020 AND coalesce(d.year, 0) >= 2020)
                OR (p_decade = 2010 AND d.year BETWEEN 2010 AND 2019)
                OR (p_decade = 2000 AND d.year BETWEEN 2000 AND 2009)
                OR (p_decade = 1990 AND d.year BETWEEN 1990 AND 1999)
                OR (p_decade = 1980 AND d.year BETWEEN 1980 AND 1989)
                OR (p_decade = 1950 AND d.year BETWEEN 1950 AND 1979)
                OR (p_decade = 1919 AND d.year BETWEEN 1919 AND 1949)
            )
            AND (
                p_status IS NULL OR p_status = '' OR p_status = 'all'
                OR (p_status = 'completed' AND (d.transcription_status = 'completed' OR coalesce(d.content_length, 0) > 20))
                OR (p_status = 'pending' AND NOT (d.transcription_status = 'completed' OR coalesce(d.content_length, 0) > 20))
            )
            AND (
                (v_or_query IS NOT NULL AND v_or_query::TEXT <> '' AND d.tsv_content @@ v_or_query)
                OR d.title ILIKE '%' || v_clean_query || '%'
                OR coalesce(d.description, '') ILIKE '%' || v_clean_query || '%'
                OR coalesce(d.original_filename, '') ILIKE '%' || v_clean_query || '%'
                OR coalesce(d.content_text, '') ILIKE '%' || v_clean_query || '%'
                OR coalesce(d.year::TEXT, '') = v_clean_query
            )
    )
    SELECT
        m.id,
        m.calc_rank AS rank,
        CASE
            WHEN m.ts_snip LIKE '%[[H]]%' THEN
                regexp_replace(m.ts_snip, E'[\r\n\t]+', ' ', 'g')
            WHEN m.substr_pos > 0 THEN
                regexp_replace(
                    substr(m.content_text, GREATEST(1, m.substr_pos - 55), m.substr_pos - GREATEST(1, m.substr_pos - 55))
                    || '[[H]]'
                    || substr(m.content_text, m.substr_pos, char_length(v_clean_query))
                    || '[[/H]]'
                    || substr(m.content_text, m.substr_pos + char_length(v_clean_query), 95),
                    E'[\r\n\t]+', ' ', 'g'
                )
            ELSE ''
        END AS snippet
    FROM matched m
    WHERE m.calc_rank > 0
    ORDER BY m.calc_rank DESC, m.year DESC NULLS LAST, m.document_date DESC NULLS LAST
    LIMIT v_eff_limit;
END;
$$;

REVOKE ALL ON FUNCTION public.search_archive_documents(TEXT, VARCHAR, VARCHAR, INT, VARCHAR, BOOLEAN, INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.search_archive_documents(TEXT, VARCHAR, VARCHAR, INT, VARCHAR, BOOLEAN, INT) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
