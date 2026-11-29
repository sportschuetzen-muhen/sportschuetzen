-- ==============================================================================
-- Migration 149: Kurze, widerrufbare Dokument-Kurzlinks (document_share_links)
-- Zweck: Verbirgt lange Supabase-Storage-Signed-URLs in E-Mails und PDF-Beiblättern
--        hinter kurzen, sicheren Links unter https://rangliste.sportschuetzen-muhen.ch/d/<code>
-- ==============================================================================

CREATE TABLE IF NOT EXISTS public.document_share_links (
    code TEXT PRIMARY KEY,
    bucket TEXT NOT NULL CHECK (bucket IN ('jm-ranglisten')),
    storage_path TEXT NOT NULL,
    filename TEXT,
    expires_at TIMESTAMPTZ NOT NULL,
    revoked_at TIMESTAMPTZ,
    created_by UUID,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_accessed_at TIMESTAMPTZ,
    access_count INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_document_share_links_lookup
    ON public.document_share_links (bucket, storage_path, expires_at DESC)
    WHERE revoked_at IS NULL;

ALTER TABLE public.document_share_links ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.document_share_links FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.document_share_links TO authenticated, service_role;

DROP POLICY IF EXISTS "document_share_links_select" ON public.document_share_links;
CREATE POLICY "document_share_links_select"
    ON public.document_share_links
    FOR SELECT
    TO authenticated
    USING (
        public.rbac_allows(ARRAY[
            'jahresmeisterschaft.view',
            'jahresmeisterschaft.manage',
            'jahresbeitrag.view',
            'jahresbeitrag.manage',
            'rechnungen.view',
            'rechnungen.manage'
        ])
        OR auth.has_role('admin')
    );

DROP POLICY IF EXISTS "document_share_links_write" ON public.document_share_links;
CREATE POLICY "document_share_links_write"
    ON public.document_share_links
    FOR ALL
    TO authenticated
    USING (
        public.rbac_allows(ARRAY[
            'jahresmeisterschaft.manage',
            'jahresbeitrag.manage',
            'rechnungen.manage'
        ])
        OR auth.has_role('admin')
    )
    WITH CHECK (
        public.rbac_allows(ARRAY[
            'jahresmeisterschaft.manage',
            'jahresbeitrag.manage',
            'rechnungen.manage'
        ])
        OR auth.has_role('admin')
    );

CREATE OR REPLACE FUNCTION public.create_or_get_document_share_link(
    p_bucket TEXT,
    p_storage_path TEXT,
    p_filename TEXT DEFAULT NULL,
    p_expires_days INTEGER DEFAULT 180
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, extensions, pg_temp
AS $$
DECLARE
    v_bucket TEXT := LOWER(TRIM(COALESCE(p_bucket, '')));
    v_path TEXT := TRIM(COALESCE(p_storage_path, ''));
    v_filename TEXT := NULLIF(TRIM(COALESCE(p_filename, '')), '');
    v_days INTEGER := GREATEST(1, LEAST(365, COALESCE(p_expires_days, 180)));
    v_code TEXT;
    v_expires_at TIMESTAMPTZ;
    v_existing RECORD;
    v_attempts INTEGER := 0;
BEGIN
    IF NOT (
        COALESCE(auth.role(), '') = 'service_role'
        OR session_user IN ('postgres', 'supabase_admin')
        OR auth.has_role('admin')
        OR public.rbac_allows(ARRAY[
            'jahresmeisterschaft.view',
            'jahresmeisterschaft.manage',
            'jahresbeitrag.view',
            'jahresbeitrag.manage',
            'rechnungen.view',
            'rechnungen.manage'
        ])
    ) THEN
        RAISE EXCEPTION 'Keine Berechtigung zum Erstellen von Dokument-Kurzlinks.' USING ERRCODE = '42501';
    END IF;

    IF v_bucket NOT IN ('jm-ranglisten') THEN
        RAISE EXCEPTION 'Ungültiger Storage-Bucket: %', v_bucket USING ERRCODE = '22023';
    END IF;

    IF v_path = '' OR POSITION('..' IN v_path) > 0 OR LEFT(v_path, 1) = '/' THEN
        RAISE EXCEPTION 'Ungültiger Storage-Pfad.' USING ERRCODE = '22023';
    END IF;

    -- Bestehenden aktiven Kurzlink wiederverwenden, sofern noch mindestens 150 Tage gültig
    SELECT code, expires_at, filename
      INTO v_existing
      FROM public.document_share_links
     WHERE bucket = v_bucket
       AND storage_path = v_path
       AND revoked_at IS NULL
       AND expires_at >= NOW() + INTERVAL '150 days'
     ORDER BY expires_at DESC
     LIMIT 1;

    IF FOUND THEN
        IF v_existing.filename IS NULL AND v_filename IS NOT NULL THEN
            UPDATE public.document_share_links
               SET filename = v_filename
             WHERE code = v_existing.code;
        END IF;

        RETURN jsonb_build_object(
            'code', v_existing.code,
            'expires_at', v_existing.expires_at
        );
    END IF;

    v_expires_at := NOW() + make_interval(days => v_days);

    LOOP
        v_attempts := v_attempts + 1;
        -- 12 Zufallsbytes = 96 Bit Entropie -> 16-stelliger URL-sicherer Code
        v_code := regexp_replace(
            replace(replace(encode(extensions.gen_random_bytes(12), 'base64'), '+', '-'), '/', '_'),
            '=',
            '',
            'g'
        );

        BEGIN
            INSERT INTO public.document_share_links (
                code,
                bucket,
                storage_path,
                filename,
                expires_at,
                created_by
            ) VALUES (
                v_code,
                v_bucket,
                v_path,
                v_filename,
                v_expires_at,
                auth.uid()
            );
            EXIT;
        EXCEPTION WHEN unique_violation THEN
            IF v_attempts >= 5 THEN
                RAISE;
            END IF;
        END;
    END LOOP;

    RETURN jsonb_build_object(
        'code', v_code,
        'expires_at', v_expires_at
    );
END;
$$;

REVOKE ALL ON FUNCTION public.create_or_get_document_share_link(TEXT, TEXT, TEXT, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_or_get_document_share_link(TEXT, TEXT, TEXT, INTEGER) TO authenticated, service_role;
