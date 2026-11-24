-- ==============================================================================
-- 146_harden_sp_2026_003_paket_3b.sql
-- Migration: SP-2026-003 Welle 3 – Paket 3B (SEC-036: DB-gestützte Worker-RBAC,
--            getrennte AI-Healthcheck-RPCs & serverseitiges Rate-Limiting)
-- Projekt: Vereinsportal Sportschützen Muhen
--
-- Enthält:
--   1. Idempotentes Vault-Secret 'ai_health_cron_secret' (kein SERVICE_ROLE_KEY im Worker)
--   2. Interne Schreibfunktion _write_ai_model_health_internal (REVOKE ALL)
--   3. Getrennter Admin-Pfad: record_ai_model_health_admin() (authenticated + admin/logins.manage)
--   4. Getrennter Cron-Pfad: record_ai_model_health_cron() (Rate-Limit + Vault-Secret)
--   5. Serverseitiges Rate-Limiting: check_worker_rate_limit(p_endpoint) via auth.uid()
-- ==============================================================================

BEGIN;

-- 1. Idempotentes Vault-Secret für den Cloudflare-Cron anlegen
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM vault.secrets WHERE name = 'ai_health_cron_secret') THEN
        PERFORM vault.create_secret(
            encode(extensions.gen_random_bytes(32), 'hex'),
            'ai_health_cron_secret',
            'Shared Secret für Cloudflare Worker AI-Healthcheck Cron (SP-2026-003)'
        );
    END IF;
END;
$$;

-- 2. Interne Schreibfunktion (nicht direkt über PostgREST aufrufbar)
CREATE OR REPLACE FUNCTION public._write_ai_model_health_internal(
    p_report jsonb,
    p_primary_model text,
    p_is_critical boolean DEFAULT false,
    p_alert_subject text DEFAULT NULL,
    p_alert_body text DEFAULT NULL,
    p_sent_via text DEFAULT 'ai_health_system'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
    v_allowed_models CONSTANT text[] := ARRAY[
        'gemini-3-flash-preview',
        'gemini-3.5-flash',
        'gemini-3.5-flash-lite',
        'gemini-3.1-flash-lite',
        'gemini-3.1-flash-lite-preview',
        'gemini-flash-latest',
        'gemini-flash-lite-latest',
        'gemini-3.8-flash'
    ];
    v_model         text := trim(COALESCE(p_primary_model, ''));
    v_now           timestamptz := now();
    v_alert_logged  boolean := false;
    v_recent_exists boolean := false;
BEGIN
    IF v_model = '' OR position('..' in v_model) > 0 OR NOT (v_model = ANY(v_allowed_models)) THEN
        RAISE EXCEPTION 'INVALID_MODEL';
    END IF;

    IF p_report IS NULL OR jsonb_typeof(p_report) <> 'object' OR octet_length(p_report::text) > 32768 THEN
        RAISE EXCEPTION 'INVALID_REPORT';
    END IF;

    INSERT INTO public.system_app_configs (key, value, category, description, updated_at)
    VALUES (
        'ai_model_health',
        p_report::text,
        'ai_system',
        'Automatischer KI-Modell Healthcheck & Verfügbarkeit',
        v_now
    )
    ON CONFLICT (key) DO UPDATE SET
        value       = EXCLUDED.value,
        category    = EXCLUDED.category,
        description = EXCLUDED.description,
        updated_at  = EXCLUDED.updated_at;

    INSERT INTO public.system_app_configs (key, value, category, description, updated_at)
    VALUES (
        'ai_primary_model',
        v_model,
        'ai_system',
        'Aktuell empfohlenes primäres Google Gemini KI-Modell',
        v_now
    )
    ON CONFLICT (key) DO UPDATE SET
        value       = EXCLUDED.value,
        category    = EXCLUDED.category,
        description = EXCLUDED.description,
        updated_at  = EXCLUDED.updated_at;

    IF COALESCE(p_is_critical, false) THEN
        SELECT EXISTS (
            SELECT 1
            FROM public.mail_logs
            WHERE module_ref = 'ai_system'
              AND record_id  = 'ai_health_alert'
              AND status     = 'system_alert'
              AND created_at >= (v_now - interval '6 hours')
        ) INTO v_recent_exists;

        IF NOT v_recent_exists THEN
            INSERT INTO public.mail_logs (
                module_ref,
                record_id,
                recipient_email,
                recipient_name,
                subject,
                body_snippet,
                status,
                sent_via,
                created_at
            ) VALUES (
                'ai_system',
                'ai_health_alert',
                'sportschuetzen.muhen@gmail.com',
                'Administrator',
                left(COALESCE(NULLIF(trim(p_alert_subject), ''), '⚠️ KI-Modell-Warnung'), 200),
                left(COALESCE(NULLIF(trim(p_alert_body), ''), 'KI-Healthcheck meldet Ausfall oder Einschränkung.'), 500),
                'system_alert',
                left(COALESCE(NULLIF(trim(p_sent_via), ''), 'ai_health_system'), 80),
                v_now
            );
            v_alert_logged := true;
        END IF;
    END IF;

    RETURN jsonb_build_object(
        'success', true,
        'primary_model', v_model,
        'alert_logged', v_alert_logged,
        'updated_at', v_now
    );
END;
$$;

REVOKE ALL ON FUNCTION public._write_ai_model_health_internal(jsonb, text, boolean, text, text, text)
    FROM PUBLIC, anon, authenticated, service_role;


-- 3. Pfad A: Manueller Admin-Aufruf (nur authentifizierte Admins / logins.manage)
CREATE OR REPLACE FUNCTION public.record_ai_model_health_admin(
    p_report jsonb,
    p_primary_model text,
    p_is_critical boolean DEFAULT false,
    p_alert_subject text DEFAULT NULL,
    p_alert_body text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
    v_uid uuid := auth.uid();
BEGIN
    IF v_uid IS NULL
       OR public.is_deactivated_admin(v_uid)
       OR NOT (auth.has_role('admin'::public.app_role) OR public.rbac_allows(ARRAY['logins.manage'])) THEN
        RAISE EXCEPTION 'FORBIDDEN';
    END IF;

    RETURN public._write_ai_model_health_internal(
        p_report,
        p_primary_model,
        p_is_critical,
        p_alert_subject,
        p_alert_body,
        'vorstand_manual_check'
    );
END;
$$;

REVOKE ALL ON FUNCTION public.record_ai_model_health_admin(jsonb, text, boolean, text, text)
    FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_ai_model_health_admin(jsonb, text, boolean, text, text)
    TO authenticated, service_role;


-- 4. Pfad B: Cloudflare-Cron (ignoriert JWT/Rollen, prüft Rate-Limit + Vault-Secret)
CREATE OR REPLACE FUNCTION public.record_ai_model_health_cron(
    p_cron_secret text,
    p_report jsonb,
    p_primary_model text,
    p_is_critical boolean DEFAULT false,
    p_alert_subject text DEFAULT NULL,
    p_alert_body text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'vault', 'extensions', 'pg_temp'
AS $$
DECLARE
    v_expected text;
BEGIN
    IF NOT public.check_auth_rate_limit('ai_health_cron', 'worker', 10, 60) THEN
        RAISE EXCEPTION 'RATE_LIMITED';
    END IF;

    SELECT decrypted_secret INTO v_expected
    FROM vault.decrypted_secrets
    WHERE name = 'ai_health_cron_secret'
    LIMIT 1;

    IF p_cron_secret IS NULL
       OR length(trim(p_cron_secret)) < 24
       OR v_expected IS NULL
       OR extensions.digest(convert_to(p_cron_secret, 'UTF8'), 'sha256')
          <> extensions.digest(convert_to(v_expected, 'UTF8'), 'sha256') THEN
        RAISE EXCEPTION 'FORBIDDEN';
    END IF;

    RETURN public._write_ai_model_health_internal(
        p_report,
        p_primary_model,
        p_is_critical,
        p_alert_subject,
        p_alert_body,
        'cloudflare_worker_cron'
    );
END;
$$;

REVOKE ALL ON FUNCTION public.record_ai_model_health_cron(text, jsonb, text, boolean, text, text)
    FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.record_ai_model_health_cron(text, jsonb, text, boolean, text, text)
    TO anon, authenticated, service_role;


-- 5. Serverseitiges Rate-Limiting für Cloudflare Worker (pro auth.uid() & Endpunkt)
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
        WHEN 'archiv_ai'         THEN 40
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
