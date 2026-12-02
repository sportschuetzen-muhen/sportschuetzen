-- ==============================================================================
-- MIGRATION 155: ARCHIV ATOMARE CHUNKS & METADATEN-SPALTEN (PHASE 1)
-- 1. Ergänzt public.documents um content_length (STORED) für Lazy-Loading
--    und content_sha256 + Index für Duplikat-Erkennung
-- 2. Erstellt atomare RPC public.replace_document_chunks (SECURITY INVOKER)
--    für transaktionalen Chunk-Neuaufbau ohne Suchindex-Verlust
-- ==============================================================================

-- 1. Zusätzliche Metadaten-Spalten auf public.documents
ALTER TABLE public.documents
    ADD COLUMN IF NOT EXISTS content_length INTEGER GENERATED ALWAYS AS (coalesce(char_length(content_text), 0)) STORED,
    ADD COLUMN IF NOT EXISTS content_sha256 VARCHAR(64);

CREATE INDEX IF NOT EXISTS idx_documents_content_sha256
    ON public.documents(content_sha256)
    WHERE content_sha256 IS NOT NULL;

-- 2. Atomare Chunk-Ersetzung (SECURITY INVOKER -> respektiert bestehende RLS-Policies)
CREATE OR REPLACE FUNCTION public.replace_document_chunks(
    p_document_id UUID,
    p_title VARCHAR,
    p_category VARCHAR,
    p_protocol_date DATE,
    p_chunks TEXT[]
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_inserted INTEGER := 0;
BEGIN
    IF p_document_id IS NULL THEN
        RAISE EXCEPTION 'document_id erforderlich' USING ERRCODE = '22023';
    END IF;

    DELETE FROM public.document_chunks
    WHERE document_id = p_document_id;

    IF p_chunks IS NOT NULL AND coalesce(array_length(p_chunks, 1), 0) > 0 THEN
        WITH clean_chunks AS (
            SELECT
                btrim(elem) AS chunk_text,
                (ord - 1)::INTEGER AS idx
            FROM unnest(p_chunks) WITH ORDINALITY AS t(elem, ord)
            WHERE elem IS NOT NULL AND btrim(elem) <> ''
            ORDER BY ord
            LIMIT 80
        ),
        inserted AS (
            INSERT INTO public.document_chunks (
                document_id,
                document_name,
                category,
                protocol_date,
                chunk_index,
                page_number,
                content
            )
            SELECT
                p_document_id,
                left(coalesce(nullif(btrim(p_title), ''), 'Dokument'), 250),
                coalesce(nullif(btrim(p_category), ''), 'gv'),
                p_protocol_date,
                idx,
                1,
                chunk_text
            FROM clean_chunks
            RETURNING 1
        )
        SELECT count(*)::INTEGER INTO v_inserted FROM inserted;
    END IF;

    RETURN v_inserted;
END;
$$;

REVOKE ALL ON FUNCTION public.replace_document_chunks(UUID, VARCHAR, VARCHAR, DATE, TEXT[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.replace_document_chunks(UUID, VARCHAR, VARCHAR, DATE, TEXT[]) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
