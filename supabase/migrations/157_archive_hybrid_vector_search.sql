-- ==============================================================================
-- MIGRATION 157: ECHTE HYBRID-SUCHE (PGVECTOR + TSVECTOR) & BATCH-EMBEDDINGS
-- 1. Legt HNSW-Vektorindex auf public.document_chunks(embedding) an
-- 2. Erstellt RPC public.search_archive_hybrid (RRF aus tsvector & Cosine-Similarity)
--    als SECURITY INVOKER (respektiert strikt PostgreSQL-RLS)
-- 3. Erstellt Hilfs-RPC public.batch_update_chunk_embeddings (nur service_role)
--    für schnelles Batch-Embedding über den lokalen GPU-Worker
-- ==============================================================================

-- 1. HNSW-Index auf 1024-dim BGE-M3 Embeddings
CREATE INDEX IF NOT EXISTS idx_doc_chunks_embedding_hnsw
    ON public.document_chunks
    USING hnsw (embedding vector_cosine_ops)
    WITH (m = 16, ef_construction = 64);

-- 2. Hybrid-Suche (Reciprocal Rank Fusion aus Volltext & semantischer Vektor-Ähnlichkeit)
CREATE OR REPLACE FUNCTION public.search_archive_hybrid(
    p_query TEXT,
    p_query_embedding vector(1024),
    p_category VARCHAR DEFAULT NULL,
    p_limit INT DEFAULT 8,
    p_include_vorstand BOOLEAN DEFAULT true
)
RETURNS TABLE (
    id UUID,
    document_id UUID,
    document_name VARCHAR,
    protocol_date DATE,
    year INT,
    category VARCHAR,
    subcategory VARCHAR,
    visibility VARCHAR,
    file_url TEXT,
    file_type VARCHAR,
    content TEXT,
    rank FLOAT
)
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
    v_clean_query TEXT;
    v_and_query tsquery;
    v_or_query tsquery;
    v_plain_text TEXT;
    v_eff_limit INT;
BEGIN
    v_clean_query := btrim(coalesce(p_query, ''));
    IF v_clean_query = '' AND p_query_embedding IS NULL THEN
        RETURN;
    END IF;

    v_eff_limit := LEAST(GREATEST(coalesce(p_limit, 8), 1), 25);

    IF v_clean_query <> '' THEN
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
    END IF;

    RETURN QUERY
    WITH fts_candidates AS (
        SELECT
            c.id,
            c.document_id,
            coalesce(d.title, c.document_name)::VARCHAR AS document_name,
            coalesce(d.document_date, c.protocol_date) AS protocol_date,
            d.year,
            coalesce(d.category, c.category)::VARCHAR AS category,
            d.subcategory::VARCHAR AS subcategory,
            coalesce(d.visibility, 'members')::VARCHAR AS visibility,
            d.file_url,
            d.file_type::VARCHAR AS file_type,
            c.content,
            (
                CASE WHEN v_and_query IS NOT NULL AND v_and_query::TEXT <> '' AND c.tsv_content @@ v_and_query
                     THEN ts_rank_cd(c.tsv_content, v_and_query) * 3.0 + 0.5
                     ELSE 0.0
                END +
                CASE WHEN v_or_query IS NOT NULL AND v_or_query::TEXT <> '' AND c.tsv_content @@ v_or_query
                     THEN ts_rank(c.tsv_content, v_or_query) * 2.0
                     ELSE 0.0
                END +
                CASE WHEN v_or_query IS NOT NULL AND v_or_query::TEXT <> '' AND d.tsv_content @@ v_or_query
                     THEN ts_rank(d.tsv_content, v_or_query) * 1.5
                     ELSE 0.0
                END +
                CASE WHEN v_clean_query <> '' AND d.title ILIKE '%' || v_clean_query || '%'
                     THEN 1.2
                     ELSE 0.0
                END +
                CASE WHEN v_clean_query <> '' AND c.content ILIKE '%' || v_clean_query || '%'
                     THEN 0.8
                     ELSE 0.0
                END
            )::FLOAT AS fts_score
        FROM public.document_chunks c
        LEFT JOIN public.documents d ON d.id = c.document_id
        WHERE
            v_clean_query <> ''
            AND (p_category IS NULL OR p_category = '' OR p_category = 'all' OR d.category = p_category OR c.category = p_category)
            AND (p_include_vorstand = true OR coalesce(d.visibility, 'members') IN ('public', 'members'))
            AND (
                (v_or_query IS NOT NULL AND v_or_query::TEXT <> '' AND (c.tsv_content @@ v_or_query OR d.tsv_content @@ v_or_query))
                OR d.title ILIKE '%' || v_clean_query || '%'
                OR c.content ILIKE '%' || v_clean_query || '%'
            )
        ORDER BY fts_score DESC
        LIMIT 30
    ),
    fts_ranked AS (
        SELECT
            fc.*,
            ROW_NUMBER() OVER (ORDER BY fc.fts_score DESC, fc.year DESC NULLS LAST) AS fts_rn
        FROM fts_candidates fc
        WHERE fc.fts_score > 0
    ),
    vec_candidates AS (
        SELECT
            c.id,
            c.document_id,
            coalesce(d.title, c.document_name)::VARCHAR AS document_name,
            coalesce(d.document_date, c.protocol_date) AS protocol_date,
            d.year,
            coalesce(d.category, c.category)::VARCHAR AS category,
            d.subcategory::VARCHAR AS subcategory,
            coalesce(d.visibility, 'members')::VARCHAR AS visibility,
            d.file_url,
            d.file_type::VARCHAR AS file_type,
            c.content,
            (1.0 - (c.embedding <=> p_query_embedding))::FLOAT AS vec_sim
        FROM public.document_chunks c
        LEFT JOIN public.documents d ON d.id = c.document_id
        WHERE
            p_query_embedding IS NOT NULL
            AND c.embedding IS NOT NULL
            AND (p_category IS NULL OR p_category = '' OR p_category = 'all' OR d.category = p_category OR c.category = p_category)
            AND (p_include_vorstand = true OR coalesce(d.visibility, 'members') IN ('public', 'members'))
            AND (1.0 - (c.embedding <=> p_query_embedding)) >= 0.30
        ORDER BY c.embedding <=> p_query_embedding ASC
        LIMIT 30
    ),
    vec_ranked AS (
        SELECT
            vc.*,
            ROW_NUMBER() OVER (ORDER BY vc.vec_sim DESC, vc.year DESC NULLS LAST) AS vec_rn
        FROM vec_candidates vc
    ),
    fused AS (
        SELECT
            coalesce(f.id, v.id) AS id,
            coalesce(f.document_id, v.document_id) AS document_id,
            coalesce(f.document_name, v.document_name) AS document_name,
            coalesce(f.protocol_date, v.protocol_date) AS protocol_date,
            coalesce(f.year, v.year) AS year,
            coalesce(f.category, v.category) AS category,
            coalesce(f.subcategory, v.subcategory) AS subcategory,
            coalesce(f.visibility, v.visibility) AS visibility,
            coalesce(f.file_url, v.file_url) AS file_url,
            coalesce(f.file_type, v.file_type) AS file_type,
            coalesce(f.content, v.content) AS content,
            (
                coalesce(1.0 / (60.0 + f.fts_rn), 0.0) +
                coalesce(1.0 / (60.0 + v.vec_rn), 0.0) +
                coalesce(v.vec_sim * 0.02, 0.0)
            )::FLOAT AS rrf_score
        FROM fts_ranked f
        FULL OUTER JOIN vec_ranked v ON f.id = v.id
    ),
    diversified AS (
        SELECT
            fs.*,
            ROW_NUMBER() OVER (
                PARTITION BY coalesce(fs.document_id::TEXT, fs.document_name)
                ORDER BY fs.rrf_score DESC
            ) AS doc_chunk_rn
        FROM fused fs
    )
    SELECT
        dv.id,
        dv.document_id,
        dv.document_name,
        dv.protocol_date,
        dv.year,
        dv.category,
        dv.subcategory,
        dv.visibility,
        dv.file_url,
        dv.file_type,
        dv.content,
        dv.rrf_score AS rank
    FROM diversified dv
    WHERE dv.doc_chunk_rn <= 2
    ORDER BY dv.rrf_score DESC, dv.year DESC NULLS LAST, dv.protocol_date DESC NULLS LAST
    LIMIT v_eff_limit;
END;
$$;

REVOKE ALL ON FUNCTION public.search_archive_hybrid(TEXT, vector, VARCHAR, INT, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.search_archive_hybrid(TEXT, vector, VARCHAR, INT, BOOLEAN) TO authenticated, service_role;

-- 3. Schnelle Batch-Aktualisierung für Embeddings (strikt nur für service_role)
CREATE OR REPLACE FUNCTION public.batch_update_chunk_embeddings(
    p_items JSONB
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
    v_updated INTEGER := 0;
BEGIN
    IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' THEN
        RETURN 0;
    END IF;

    WITH payload AS (
        SELECT
            (elem->>'id')::UUID AS chunk_id,
            (elem->>'embedding')::vector(1024) AS vec
        FROM jsonb_array_elements(p_items) AS elem
        WHERE elem ? 'id' AND elem ? 'embedding'
    ),
    upd AS (
        UPDATE public.document_chunks c
        SET embedding = p.vec
        FROM payload p
        WHERE c.id = p.chunk_id
        RETURNING 1
    )
    SELECT count(*)::INTEGER INTO v_updated FROM upd;

    RETURN v_updated;
END;
$$;

REVOKE ALL ON FUNCTION public.batch_update_chunk_embeddings(JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.batch_update_chunk_embeddings(JSONB) TO service_role;

NOTIFY pgrst, 'reload schema';
