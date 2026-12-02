-- ==============================================================================
-- MIGRATION 158: BEFRISTETE DOKUMENT-FREIGABELINKS FÜR VEREINSARCHIV (PHASE 3)
-- 1. Erweitert document_share_links um Bucket 'club-documents'
-- 2. Härtet Berechtigungen: 'club-documents'-Share-Links nur mit archiv.manage /
--    dokumente.manage / admin; Gültigkeit 1..90 Tage (Default 14 Tage)
-- 3. Ergänzt RPC public.revoke_document_share_link zum sofortigen Widerrufen
-- ==============================================================================

-- 1. Bucket-Constraint auf ('jm-ranglisten', 'club-documents') erweitern
DO $$
DECLARE
    v_con_name TEXT;
BEGIN
    SELECT c.conname INTO v_con_name
    FROM pg_constraint c
    WHERE c.conrelid = 'public.document_share_links'::regclass
      AND c.contype = 'c'
      AND pg_get_constraintdef(c.oid) ILIKE '%bucket%';

    IF v_con_name IS NOT NULL THEN
        EXECUTE format('ALTER TABLE public.document_share_links DROP CONSTRAINT %I', v_con_name);
    END IF;
END $$;

ALTER TABLE public.document_share_links
    ADD CONSTRAINT document_share_links_bucket_check
    CHECK (bucket IN ('jm-ranglisten', 'club-documents'));

-- 2. RLS-Policies um Archiv-Berechtigungen ergänzen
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
            'rechnungen.manage',
            'archiv.view',
            'archiv.manage',
            'dokumente.view',
            'dokumente.manage'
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
            'rechnungen.manage',
            'archiv.manage',
            'dokumente.manage'
        ])
        OR auth.has_role('admin')
    )
    WITH CHECK (
        public.rbac_allows(ARRAY[
            'jahresmeisterschaft.manage',
            'jahresbeitrag.manage',
            'rechnungen.manage',
            'archiv.manage',
            'dokumente.manage'
        ])
        OR auth.has_role('admin')
    );

-- 3. Kurzlink-Erstellung um 'club-documents' erweitern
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
    v_days INTEGER;
    v_reuse_after TIMESTAMPTZ;
    v_code TEXT;
    v_expires_at TIMESTAMPTZ;
    v_existing RECORD;
    v_attempts INTEGER := 0;
    v_is_privileged BOOLEAN;
BEGIN
    IF v_bucket NOT IN ('jm-ranglisten', 'club-documents') THEN
        RAISE EXCEPTION 'Ungültiger Storage-Bucket: %', v_bucket USING ERRCODE = '22023';
    END IF;

    v_is_privileged := (
        COALESCE(auth.role(), '') = 'service_role'
        OR session_user IN ('postgres', 'supabase_admin')
        OR auth.has_role('admin')
    );

    IF v_bucket = 'club-documents' THEN
        IF NOT (
            v_is_privileged
            OR public.rbac_allows(ARRAY['archiv.manage', 'dokumente.manage'])
        ) THEN
            RAISE EXCEPTION 'Keine Berechtigung zum Teilen von Archiv-Dokumenten (archiv.manage erforderlich).' USING ERRCODE = '42501';
        END IF;
        v_days := GREATEST(1, LEAST(90, COALESCE(p_expires_days, 14)));
        v_reuse_after := NOW() + make_interval(days => GREATEST(1, v_days - 2));
    ELSE
        IF NOT (
            v_is_privileged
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
        v_days := GREATEST(1, LEAST(365, COALESCE(p_expires_days, 180)));
        v_reuse_after := NOW() + INTERVAL '150 days';
    END IF;

    IF v_path = '' OR POSITION('..' IN v_path) > 0 OR LEFT(v_path, 1) = '/' THEN
        RAISE EXCEPTION 'Ungültiger Storage-Pfad.' USING ERRCODE = '22023';
    END IF;

    -- Bestehenden aktiven Kurzlink wiederverwenden, sofern Gültigkeit noch ausreicht
    SELECT code, expires_at, filename
      INTO v_existing
      FROM public.document_share_links
     WHERE bucket = v_bucket
       AND storage_path = v_path
       AND revoked_at IS NULL
       AND expires_at >= v_reuse_after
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

-- 4. RPC zum sofortigen Widerrufen eines Kurzlinks
CREATE OR REPLACE FUNCTION public.revoke_document_share_link(
    p_code TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
    v_code TEXT := TRIM(COALESCE(p_code, ''));
    v_updated INTEGER := 0;
BEGIN
    IF NOT (
        COALESCE(auth.role(), '') = 'service_role'
        OR session_user IN ('postgres', 'supabase_admin')
        OR auth.has_role('admin')
        OR public.rbac_allows(ARRAY[
            'archiv.manage',
            'dokumente.manage',
            'jahresmeisterschaft.manage',
            'jahresbeitrag.manage',
            'rechnungen.manage'
        ])
    ) THEN
        RAISE EXCEPTION 'Keine Berechtigung zum Widerrufen von Dokument-Kurzlinks.' USING ERRCODE = '42501';
    END IF;

    IF v_code = '' THEN
        RAISE EXCEPTION 'Ungültiger Kurzlink-Code.' USING ERRCODE = '22023';
    END IF;

    UPDATE public.document_share_links
       SET revoked_at = NOW()
     WHERE code = v_code
       AND revoked_at IS NULL;

    GET DIAGNOSTICS v_updated = ROW_COUNT;

    RETURN jsonb_build_object(
        'revoked', v_updated > 0,
        'code', v_code
    );
END;
$$;

REVOKE ALL ON FUNCTION public.revoke_document_share_link(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.revoke_document_share_link(TEXT) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
