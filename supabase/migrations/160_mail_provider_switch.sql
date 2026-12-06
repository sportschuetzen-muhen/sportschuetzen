-- ==============================================================================
-- 160_mail_provider_switch.sql
-- Migration: Dynamischer Schalter für ausgehenden Mail-Provider (Infomaniak <-> Gmail)
-- Projekt: Vereinsportal Sportschützen Muhen
--
-- Inhalte:
-- 1. Tabelle public.mail_engine_settings (Single Source of Truth für send-email)
-- 2. Seed: 'mail_provider' = 'infomaniak'
-- 3. RLS-Policies (SELECT für mail.view / mail.manage; Mutationen nur über RPC)
-- 4. RPC public.get_mail_provider_config() (mail.view / mail.manage)
-- 5. RPC public.set_mail_provider_config(p_provider TEXT) (mail.manage)
-- ==============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.mail_engine_settings (
    setting_key   VARCHAR(100) PRIMARY KEY,
    setting_value TEXT NOT NULL,
    description   TEXT,
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_by    UUID REFERENCES auth.users(id)
);

INSERT INTO public.mail_engine_settings (setting_key, setting_value, description)
VALUES (
    'mail_provider',
    'infomaniak',
    'Aktiver Versand-Provider für ausgehende E-Mails (infomaniak | gmail)'
)
ON CONFLICT (setting_key) DO NOTHING;

ALTER TABLE public.mail_engine_settings ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.mail_engine_settings FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.mail_engine_settings TO authenticated;
GRANT ALL ON public.mail_engine_settings TO service_role;

DROP POLICY IF EXISTS mail_engine_settings_rbac_select ON public.mail_engine_settings;
CREATE POLICY mail_engine_settings_rbac_select ON public.mail_engine_settings
    FOR SELECT TO authenticated
    USING ((SELECT public.rbac_allows(ARRAY['mail.view', 'mail.manage'])));

CREATE OR REPLACE FUNCTION public.get_mail_provider_config()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
    v_provider   TEXT;
    v_updated_at TIMESTAMPTZ;
    v_updated_by UUID;
BEGIN
    IF NOT (
        COALESCE(auth.role(), '') = 'service_role'
        OR session_user IN ('postgres', 'supabase_admin')
        OR public.rbac_allows(ARRAY['mail.view', 'mail.manage'])
    ) THEN
        RAISE EXCEPTION 'Keine Berechtigung (mail.view erforderlich).' USING ERRCODE = '42501';
    END IF;

    SELECT setting_value, updated_at, updated_by
    INTO v_provider, v_updated_at, v_updated_by
    FROM public.mail_engine_settings
    WHERE setting_key = 'mail_provider';

    v_provider := CASE
        WHEN LOWER(TRIM(COALESCE(v_provider, 'infomaniak'))) = 'gmail' THEN 'gmail'
        ELSE 'infomaniak'
    END;

    RETURN jsonb_build_object(
        'provider', v_provider,
        'sender_email', CASE
            WHEN v_provider = 'gmail' THEN 'sportschuetzen.muhen@gmail.com'
            ELSE 'info@sportschuetzen-muhen.ch'
        END,
        'updated_at', v_updated_at,
        'updated_by', v_updated_by
    );
END;
$$;

REVOKE ALL ON FUNCTION public.get_mail_provider_config() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_mail_provider_config() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.set_mail_provider_config(p_provider TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
    v_provider   TEXT;
    v_updated_at TIMESTAMPTZ;
BEGIN
    IF NOT (
        COALESCE(auth.role(), '') = 'service_role'
        OR session_user IN ('postgres', 'supabase_admin')
        OR public.rbac_allows(ARRAY['mail.manage'])
    ) THEN
        RAISE EXCEPTION 'Keine Berechtigung (mail.manage erforderlich).' USING ERRCODE = '42501';
    END IF;

    v_provider := LOWER(TRIM(COALESCE(p_provider, '')));
    IF v_provider NOT IN ('infomaniak', 'gmail') THEN
        RAISE EXCEPTION 'Ungültiger Mail-Provider (erlaubt: infomaniak, gmail).' USING ERRCODE = '22023';
    END IF;

    INSERT INTO public.mail_engine_settings (
        setting_key,
        setting_value,
        description,
        updated_at,
        updated_by
    )
    VALUES (
        'mail_provider',
        v_provider,
        'Aktiver Versand-Provider für ausgehende E-Mails (infomaniak | gmail)',
        now(),
        auth.uid()
    )
    ON CONFLICT (setting_key) DO UPDATE
    SET setting_value = EXCLUDED.setting_value,
        updated_at    = now(),
        updated_by    = auth.uid()
    RETURNING updated_at INTO v_updated_at;

    RETURN jsonb_build_object(
        'success', true,
        'provider', v_provider,
        'sender_email', CASE
            WHEN v_provider = 'gmail' THEN 'sportschuetzen.muhen@gmail.com'
            ELSE 'info@sportschuetzen-muhen.ch'
        END,
        'updated_at', v_updated_at,
        'updated_by', auth.uid()
    );
END;
$$;

REVOKE ALL ON FUNCTION public.set_mail_provider_config(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_mail_provider_config(TEXT) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';

COMMIT;
