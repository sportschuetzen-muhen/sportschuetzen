-- ==============================================================================
-- 159_archiv_ai_batch_rate_limit.sql
-- Migration: RBAC-abgestuftes Rate-Limit für archiv_ai (Batch-Transkription)
-- Projekt: Vereinsportal Sportschützen Muhen
--
-- Hintergrund:
--   In der Transkriptions-Werkstatt (vorstand/js/archiv.js) können historische
--   GV-Protokolle und Bild-Scans im Batch via Gemini Vision-OCR transkribiert
--   werden. Benutzer mit Schreibrecht (archiv.manage / dokumente.manage / admin)
--   erhalten dafür 150 statt 40 Anfragen pro 10 Minuten; alle übrigen Endpunkte
--   und Nur-Lesen-Rollen bleiben unverändert.
-- ==============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION public.check_worker_rate_limit(p_endpoint text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
    v_uid      uuid := auth.uid();
    v_endpoint text := trim(lower(COALESCE(p_endpoint, '')));
    v_limit    integer;
    v_allowed  boolean;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'UNAUTHENTICATED';
    END IF;

    v_limit := CASE v_endpoint
        WHEN 'ocr_standblatt'    THEN 15
        WHEN 'ocr_board'         THEN 25
        WHEN 'news_ai'           THEN 25
        WHEN 'archiv_ai'         THEN CASE
            WHEN public.rbac_allows(ARRAY['archiv.manage', 'dokumente.manage', 'admin']) THEN 150
            ELSE 40
        END
        WHEN 'whisper'           THEN 30
        WHEN 'upload_standblatt' THEN 20
        WHEN 'check_ai_models'   THEN 3
        ELSE NULL
    END;

    IF v_limit IS NULL THEN
        RAISE EXCEPTION 'INVALID_ENDPOINT';
    END IF;

    v_allowed := public.check_auth_rate_limit('worker:' || v_endpoint, v_uid::text, v_limit, 10);

    RETURN jsonb_build_object(
        'allowed', v_allowed,
        'endpoint', v_endpoint,
        'limit', v_limit,
        'window_minutes', 10
    );
END;
$$;

REVOKE ALL ON FUNCTION public.check_worker_rate_limit(text)
    FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.check_worker_rate_limit(text)
    TO authenticated, service_role;

COMMIT;
