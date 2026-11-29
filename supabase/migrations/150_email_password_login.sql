-- ==============================================================================
-- Migration 150: Ablösung PIN/Name-Login -> E-Mail + Passwort (PWA, Website, Portal)
-- ==============================================================================
-- Änderungen:
--   1. Entfernung der PIN- und Identifier-Auflösungs-RPCs:
--      - DROP FUNCTION public.verify_member_pin(text, text)
--      - DROP FUNCTION public.resolve_login_identifier(text)
--   2. Bereinigung synthetischer PIN-Konten (pin_<pn>@pin.sportschuetzen-muhen.local)
--      inkl. zugehöriger Sessions, Refresh-Tokens, Identities und Rollen.
--   3. Entfernung aller PIN-Sonderpfade in:
--      - public.enforce_known_member_or_admin_signup()
--      - public.handle_auth_user_sync()
--      - public.current_member_person_number()
--      - public.sync_member_auth_session()
--   4. Serverseitige Passwort-Mindestlänge von 12 Zeichen in public.save_admin_profile()
--      für Vorstands- und Admin-Konten (Mitglieder: 8 Zeichen über GoTrue).
--   5. Neuer GoTrue Password-Verification-Attempt-Hook
--      public.password_verification_attempt(jsonb) als Brute-Force-Schutz pro Konto
--      (max. 10 Fehlversuche / 15 Minuten via public.auth_rate_limits).
--   6. Klarstellender Kommentar auf public.members.address_number (bleibt als
--      SSV-Lizenz-/Adressnummer im Hintergrund erhalten, kein Login-Geheimnis mehr).
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. Veraltete PIN- & Namens-Auflösungs-RPCs entfernen
-- ------------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.verify_member_pin(TEXT, TEXT);
DROP FUNCTION IF EXISTS public.resolve_login_identifier(TEXT);

-- ------------------------------------------------------------------------------
-- 2. Bestehende synthetische PIN-Konten & Sessions bereinigen
-- ------------------------------------------------------------------------------
DELETE FROM public.user_roles
WHERE user_id IN (
    SELECT id FROM auth.users WHERE email LIKE 'pin\_%@pin.sportschuetzen-muhen.local'
);

DELETE FROM auth.sessions
WHERE user_id IN (
    SELECT id FROM auth.users WHERE email LIKE 'pin\_%@pin.sportschuetzen-muhen.local'
);

DELETE FROM auth.refresh_tokens
WHERE user_id IN (
    SELECT id::text FROM auth.users WHERE email LIKE 'pin\_%@pin.sportschuetzen-muhen.local'
);

DELETE FROM auth.identities
WHERE user_id IN (
    SELECT id FROM auth.users WHERE email LIKE 'pin\_%@pin.sportschuetzen-muhen.local'
);

DELETE FROM auth.users
WHERE email LIKE 'pin\_%@pin.sportschuetzen-muhen.local';

-- ------------------------------------------------------------------------------
-- 3. Signup-Gatekeeper ohne PIN-Ausnahme (blockiert pin_* generell)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.enforce_known_member_or_admin_signup()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
    v_clean_email TEXT := LOWER(TRIM(COALESCE(NEW.email, '')));
BEGIN
    IF v_clean_email = '' THEN
        RAISE EXCEPTION 'Registrierung abgelehnt: E-Mail-Adresse fehlt.' USING ERRCODE = '42501';
    END IF;

    -- Synthetische PIN-Konten sind dauerhaft gesperrt (Migration 150)
    IF v_clean_email ~ '^pin_[0-9]+@pin\.sportschuetzen-muhen\.local$' THEN
        RAISE EXCEPTION 'Registrierung abgelehnt: PIN-Konten werden nicht mehr unterstützt.' USING ERRCODE = '42501';
    END IF;

    IF COALESCE(auth.role(), '') = 'service_role'
       OR current_setting('app.allow_auth_user_insert', true) = 'true'
       OR public.rbac_allows(ARRAY['logins.manage'])
       OR auth.has_role('admin'::public.app_role) THEN
        RETURN NEW;
    END IF;

    -- 1. Aktive Vorstands-/Admin-Profile zulassen
    IF EXISTS (
        SELECT 1
        FROM public.admin_profiles ap
        WHERE LOWER(TRIM(ap.email)) = v_clean_email
          AND ap.is_active = true
    ) THEN
        RETURN NEW;
    END IF;

    -- 2. Aktive oder berechtigte Passiv-Mitglieder aus public.members zulassen
    IF EXISTS (
        SELECT 1
        FROM public.members m
        WHERE LOWER(TRIM(COALESCE(m.primary_email, ''))) = v_clean_email
          AND (
              m.is_active = true
              OR (
                  COALESCE(m.is_passive, false) = true
                  AND COALESCE(m.deceased, false) = false
                  AND (m.club_exit_date IS NULL OR m.club_exit_date > CURRENT_DATE)
              )
          )
    ) THEN
        RETURN NEW;
    END IF;

    RAISE EXCEPTION 'Registrierung abgelehnt: Diese E-Mail-Adresse ist keinem aktiven Vereinsmitglied zugeordnet.' USING ERRCODE = '42501';
END;
$$;

REVOKE ALL ON FUNCTION public.enforce_known_member_or_admin_signup() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.enforce_known_member_or_admin_signup() TO postgres, supabase_auth_admin, service_role;

-- ------------------------------------------------------------------------------
-- 4. handle_auth_user_sync ohne PIN-Sonderpfad
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.handle_auth_user_sync()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
    v_pn INTEGER;
    v_admin RECORD;
    v_clean_email TEXT;
    v_role TEXT;
BEGIN
    v_clean_email := LOWER(TRIM(COALESCE(NEW.email, '')));
    IF v_clean_email = '' THEN
        RETURN NEW;
    END IF;

    -- 1. Prüfen, ob aktives Admin-Profil in admin_profiles existiert
    SELECT * INTO v_admin
    FROM public.admin_profiles
    WHERE LOWER(TRIM(email)) = v_clean_email
      AND is_active = true
    LIMIT 1;

    IF FOUND THEN
        UPDATE public.admin_profiles
        SET auth_user_id = NEW.id, updated_at = now()
        WHERE id = v_admin.id
          AND (auth_user_id IS NULL OR auth_user_id <> NEW.id);

        -- Nur falls noch KEINE Vorstandsrolle in user_roles hinterlegt ist, sichere Basisrolle setzen (niemals automatisch 'admin')
        IF NOT EXISTS (
            SELECT 1 FROM public.user_roles
            WHERE user_id = NEW.id
              AND role <> 'member'::public.app_role
        ) THEN
            v_role := LOWER(TRIM(COALESCE(v_admin.role_external, '')));
            IF v_role NOT IN ('vorstand', 'kassier', 'aktuar', 'schuetzenmeister', 'vermieter', 'jungschuetzenleiter') THEN
                v_role := 'vorstand';
            END IF;

            INSERT INTO public.user_roles (user_id, role)
            VALUES (NEW.id, v_role::public.app_role)
            ON CONFLICT DO NOTHING;
        END IF;
    END IF;

    -- 2. Prüfen, ob Mitglied in members existiert
    SELECT person_number INTO v_pn
    FROM public.members
    WHERE LOWER(TRIM(primary_email)) = v_clean_email
    LIMIT 1;

    IF FOUND THEN
        UPDATE public.members
        SET auth_user_id = NEW.id, updated_at = now()
        WHERE person_number = v_pn
          AND (auth_user_id IS NULL OR auth_user_id <> NEW.id);

        IF NOT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = NEW.id) THEN
            INSERT INTO public.user_roles (user_id, role)
            VALUES (NEW.id, 'member'::public.app_role)
            ON CONFLICT DO NOTHING;
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.handle_auth_user_sync() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.handle_auth_user_sync() TO postgres, supabase_auth_admin, service_role;

-- ------------------------------------------------------------------------------
-- 5. current_member_person_number ohne PIN-Sonderpfad
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.current_member_person_number()
RETURNS INTEGER
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_email TEXT;
    v_pn INTEGER;
BEGIN
    IF v_uid IS NULL THEN
        RETURN NULL;
    END IF;

    -- Ausschliesslich unveränderliche serverseitige E-Mail / DB-Zuordnung nutzen (niemals raw_user_meta_data)
    SELECT email INTO v_email
    FROM auth.users
    WHERE id = v_uid;

    SELECT m.person_number INTO v_pn
    FROM public.members m
    WHERE m.auth_user_id = v_uid
       OR (v_email IS NOT NULL AND LOWER(TRIM(m.primary_email)) = LOWER(TRIM(v_email)))
    ORDER BY (m.auth_user_id = v_uid) DESC, m.person_number ASC
    LIMIT 1;

    IF v_pn IS NOT NULL THEN
        RETURN v_pn;
    END IF;

    SELECT ap.person_number INTO v_pn
    FROM public.admin_profiles ap
    WHERE ap.is_active = true
      AND (
          ap.auth_user_id = v_uid
          OR (v_email IS NOT NULL AND LOWER(TRIM(ap.email)) = LOWER(TRIM(v_email)))
      )
    LIMIT 1;

    RETURN v_pn;
END;
$$;

REVOKE ALL ON FUNCTION public.current_member_person_number() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.current_member_person_number() TO authenticated, service_role;

-- ------------------------------------------------------------------------------
-- 6. sync_member_auth_session ohne PIN-Sonderpfad
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.sync_member_auth_session()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
    v_user_id UUID;
    v_email TEXT;
    v_member public.members%ROWTYPE;
    v_has_member BOOLEAN := false;
    v_admin public.admin_profiles%ROWTYPE;
    v_has_admin BOOLEAN := false;
    v_roles TEXT[];
    v_is_board BOOLEAN := false;
    v_is_passive BOOLEAN := false;
BEGIN
    v_user_id := auth.uid();
    IF v_user_id IS NULL THEN
        RETURN jsonb_build_object('success', false, 'error', 'Nicht authentifiziert.');
    END IF;

    -- Ausschliesslich auth.users.email auswerten (niemals raw_user_meta_data)
    SELECT email INTO v_email
    FROM auth.users
    WHERE id = v_user_id;

    -- 1. Aktives Admin-Profil prüfen
    SELECT * INTO v_admin
    FROM public.admin_profiles
    WHERE (auth_user_id = v_user_id OR (v_email IS NOT NULL AND LOWER(TRIM(email)) = LOWER(TRIM(v_email))))
      AND is_active = true
    LIMIT 1;

    IF FOUND THEN
        v_has_admin := true;
        IF v_admin.auth_user_id IS NULL OR v_admin.auth_user_id <> v_user_id THEN
            UPDATE public.admin_profiles SET auth_user_id = v_user_id WHERE id = v_admin.id;
        END IF;
    END IF;

    -- 2. Mitglied-Profil prüfen
    SELECT * INTO v_member
    FROM public.members
    WHERE auth_user_id = v_user_id
       OR (v_email IS NOT NULL AND LOWER(TRIM(primary_email)) = LOWER(TRIM(v_email)))
    ORDER BY (auth_user_id = v_user_id) DESC, person_number ASC
    LIMIT 1;

    IF FOUND THEN
        v_has_member := true;
        IF v_member.auth_user_id IS NULL THEN
            UPDATE public.members SET auth_user_id = v_user_id WHERE person_number = v_member.person_number;
        END IF;
    END IF;

    IF NOT v_has_admin AND NOT v_has_member THEN
        RETURN jsonb_build_object(
            'success', false,
            'error', 'Kein aktives Vereins- oder Vorstandsprofil für dieses Konto gefunden.'
        );
    END IF;

    IF v_has_member THEN
        v_is_passive := COALESCE(v_member.is_passive, false);
    END IF;

    -- 3. Bestehende Rollen aus public.user_roles laden (Single Source of Truth, SEC-013)
    SELECT ARRAY_AGG(DISTINCT role::text)
    INTO v_roles
    FROM public.user_roles
    WHERE user_id = v_user_id
      AND NOT (role <> 'member'::public.app_role AND public.is_deactivated_admin(v_user_id));

    IF (v_roles IS NULL OR ARRAY_LENGTH(v_roles, 1) IS NULL) AND v_has_member THEN
        INSERT INTO public.user_roles (user_id, role)
        VALUES (v_user_id, 'member'::public.app_role)
        ON CONFLICT DO NOTHING;
        v_roles := ARRAY['member'];
    END IF;

    v_roles := COALESCE(v_roles, ARRAY[]::text[]);

    IF (
        NOT public.is_deactivated_admin(v_user_id)
        AND (
            'admin' = ANY(v_roles) OR 'vorstand' = ANY(v_roles) OR 'kassier' = ANY(v_roles)
            OR 'aktuar' = ANY(v_roles) OR 'schuetzenmeister' = ANY(v_roles)
            OR 'vermieter' = ANY(v_roles) OR 'jungschuetzenleiter' = ANY(v_roles)
        )
    ) THEN
        v_is_board := true;
    END IF;

    RETURN jsonb_build_object(
        'success', true,
        'auth_user_id', v_user_id,
        'email', COALESCE(v_email, ''),
        'is_board', v_is_board,
        'is_passive', v_is_passive,
        'personenkreis', CASE WHEN v_is_passive THEN 'passiv' ELSE 'aktiv' END,
        'roles', v_roles,
        'primary_role', CASE
            WHEN 'admin' = ANY(v_roles) THEN 'admin'
            WHEN 'kassier' = ANY(v_roles) THEN 'kassier'
            WHEN 'aktuar' = ANY(v_roles) THEN 'aktuar'
            WHEN 'schuetzenmeister' = ANY(v_roles) THEN 'schuetzenmeister'
            WHEN 'vermieter' = ANY(v_roles) THEN 'vermieter'
            WHEN 'jungschuetzenleiter' = ANY(v_roles) THEN 'jungschuetzenleiter'
            WHEN 'vorstand' = ANY(v_roles) THEN 'vorstand'
            WHEN 'member' = ANY(v_roles) THEN 'member'
            ELSE 'none'
        END,
        'display_name', COALESCE(
            CASE WHEN v_has_admin THEN v_admin.display_name ELSE NULL END,
            CASE WHEN v_has_member THEN TRIM(COALESCE(v_member.first_name, '') || ' ' || COALESCE(v_member.last_name, '')) ELSE NULL END,
            v_email
        ),
        'firstname', COALESCE(
            CASE WHEN v_has_member THEN v_member.first_name ELSE NULL END,
            CASE WHEN v_has_admin THEN split_part(COALESCE(v_admin.display_name, ''), ' ', 1) ELSE '' END
        ),
        'lastname', COALESCE(
            CASE WHEN v_has_member THEN v_member.last_name ELSE NULL END,
            CASE WHEN v_has_admin THEN split_part(COALESCE(v_admin.display_name, ''), ' ', 2) ELSE '' END
        ),
        'person_number', COALESCE(
            CASE WHEN v_has_member THEN v_member.person_number ELSE NULL END,
            CASE WHEN v_has_admin THEN v_admin.person_number ELSE NULL END
        ),
        'address_number', CASE WHEN v_has_member THEN v_member.address_number ELSE NULL END
    );
END;
$$;

REVOKE ALL ON FUNCTION public.sync_member_auth_session() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sync_member_auth_session() TO authenticated, service_role;

-- ------------------------------------------------------------------------------
-- 7. save_admin_profile: 12-Zeichen-Passwortpflicht serverseitig erzwingen
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.save_admin_profile(
    p_username text,
    p_display_name text,
    p_email text,
    p_role_external text DEFAULT NULL::text,
    p_person_number integer DEFAULT NULL::integer,
    p_roles text[] DEFAULT ARRAY['vorstand'::text],
    p_password text DEFAULT NULL::text,
    p_admin_id uuid DEFAULT NULL::uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth', 'extensions', 'pg_temp'
AS $function$
DECLARE
    v_admin_id UUID := p_admin_id;
    v_auth_uid UUID := NULL;
    v_existing_uid UUID := NULL;
    v_valid_pn INTEGER := NULL;
    v_is_superadmin BOOLEAN := false;
    r_role TEXT;
    clean_email TEXT;
    clean_username TEXT;
    clean_password TEXT;
BEGIN
    v_is_superadmin := (
        COALESCE(auth.role(), '') = 'service_role'
        OR session_user IN ('postgres', 'supabase_admin')
        OR auth.has_role('admin'::public.app_role)
    );

    IF NOT (v_is_superadmin OR public.rbac_allows(ARRAY['logins.manage'])) THEN
        RAISE EXCEPTION 'Keine Berechtigung zum Verwalten von Admin-Profilen (logins.manage erforderlich).' USING ERRCODE = '42501';
    END IF;

    clean_email := LOWER(TRIM(COALESCE(p_email, '')));
    clean_username := TRIM(COALESCE(p_username, ''));
    clean_password := TRIM(COALESCE(p_password, ''));

    IF clean_email = '' OR clean_email !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
        RAISE EXCEPTION 'Bitte gib eine gültige E-Mail-Adresse ein.';
    END IF;

    IF clean_username = '' THEN
        clean_username := split_part(clean_email, '@', 1);
    END IF;

    -- Serverseitige Mindestlänge für Vorstands-/Admin-Passwörter (12 Zeichen)
    IF clean_password <> '' AND length(clean_password) < 12 THEN
        RAISE EXCEPTION 'Das Passwort für Vorstands- und Admin-Konten muss mindestens 12 Zeichen lang sein.';
    END IF;

    SELECT id INTO v_auth_uid FROM auth.users WHERE LOWER(email) = clean_email LIMIT 1;
    IF v_admin_id IS NOT NULL THEN
        SELECT auth_user_id INTO v_existing_uid FROM public.admin_profiles WHERE id = v_admin_id;
    END IF;

    -- SEC-018: Nicht-Superadmins dürfen weder die Rolle 'admin' vergeben noch bestehende 'admin'-Konten mutieren/Passwörter setzen
    IF NOT v_is_superadmin THEN
        IF p_roles IS NOT NULL AND EXISTS (
            SELECT 1 FROM unnest(p_roles) AS r WHERE LOWER(TRIM(r)) = 'admin'
        ) THEN
            RAISE EXCEPTION 'Nur System-Administratoren (admin) dürfen die Superuser-Rolle admin zuweisen.' USING ERRCODE = '42501';
        END IF;

        IF (v_auth_uid IS NOT NULL AND EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = v_auth_uid AND role = 'admin'::public.app_role))
           OR (v_existing_uid IS NOT NULL AND EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = v_existing_uid AND role = 'admin'::public.app_role)) THEN
            RAISE EXCEPTION 'Nur System-Administratoren (admin) dürfen Superuser-Konten bearbeiten.' USING ERRCODE = '42501';
        END IF;
    END IF;

    IF p_person_number IS NOT NULL AND p_person_number > 0 THEN
        IF EXISTS (SELECT 1 FROM public.members WHERE person_number = p_person_number) THEN
            v_valid_pn := p_person_number;
        ELSE
            v_valid_pn := NULL;
        END IF;
    END IF;

    IF clean_password <> '' THEN
        IF v_auth_uid IS NULL THEN
            v_auth_uid := gen_random_uuid();
            PERFORM set_config('app.allow_auth_user_insert', 'true', true);
            INSERT INTO auth.users (
                instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
                raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                confirmation_token, recovery_token, email_change_token_new, email_change
            ) VALUES (
                '00000000-0000-0000-0000-000000000000', v_auth_uid, 'authenticated', 'authenticated',
                clean_email, extensions.crypt(clean_password, extensions.gen_salt('bf', 10)), now(),
                '{"provider":"email","providers":["email"]}'::jsonb,
                jsonb_build_object('name', TRIM(p_display_name)),
                now(), now(), '', '', '', ''
            );

            INSERT INTO auth.identities (
                provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at
            ) VALUES (
                v_auth_uid::text, v_auth_uid,
                jsonb_build_object('sub', v_auth_uid::text, 'email', clean_email),
                'email', now(), now(), now()
            )
            ON CONFLICT (provider_id, provider) DO UPDATE SET
                identity_data = EXCLUDED.identity_data,
                updated_at = now();
        ELSE
            UPDATE auth.users
            SET encrypted_password = extensions.crypt(clean_password, extensions.gen_salt('bf', 10)),
                email_confirmed_at = COALESCE(email_confirmed_at, now()),
                raw_user_meta_data = jsonb_build_object('name', TRIM(p_display_name)),
                updated_at = now()
            WHERE id = v_auth_uid;

            INSERT INTO auth.identities (
                provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at
            ) VALUES (
                v_auth_uid::text, v_auth_uid,
                jsonb_build_object('sub', v_auth_uid::text, 'email', clean_email),
                'email', now(), now(), now()
            )
            ON CONFLICT (provider_id, provider) DO UPDATE SET
                identity_data = EXCLUDED.identity_data,
                updated_at = now();
        END IF;
    END IF;

    IF v_admin_id IS NOT NULL THEN
        IF NOT EXISTS (SELECT 1 FROM public.admin_profiles WHERE id = v_admin_id) THEN
            RAISE EXCEPTION 'Admin-Profil mit ID % wurde nicht gefunden.', v_admin_id;
        END IF;

        IF EXISTS (SELECT 1 FROM public.admin_profiles WHERE LOWER(username) = LOWER(clean_username) AND id <> v_admin_id) THEN
            RAISE EXCEPTION 'Das interne Kürzel "%" ist bereits vergeben.', clean_username;
        END IF;

        IF v_auth_uid IS NOT NULL AND EXISTS (SELECT 1 FROM public.admin_profiles WHERE auth_user_id = v_auth_uid AND id <> v_admin_id) THEN
            RAISE EXCEPTION 'Die E-Mail-Adresse bzw. Auth-ID "%" ist bereits mit einem anderen Profil verknüpft.', clean_email;
        END IF;

        UPDATE public.admin_profiles
        SET username = clean_username,
            display_name = TRIM(p_display_name),
            email = clean_email,
            role_external = TRIM(p_role_external),
            person_number = v_valid_pn,
            auth_user_id = COALESCE(v_auth_uid, admin_profiles.auth_user_id),
            updated_at = now()
        WHERE id = v_admin_id
        RETURNING auth_user_id INTO v_auth_uid;
    ELSE
        IF EXISTS (SELECT 1 FROM public.admin_profiles WHERE LOWER(username) = LOWER(clean_username)) THEN
            RAISE EXCEPTION 'Das interne Kürzel "%" ist bereits vergeben.', clean_username;
        END IF;

        IF v_auth_uid IS NOT NULL AND EXISTS (SELECT 1 FROM public.admin_profiles WHERE auth_user_id = v_auth_uid) THEN
            RAISE EXCEPTION 'Die E-Mail-Adresse "%" ist bereits mit einem Admin-Profil verknüpft.', clean_email;
        END IF;

        INSERT INTO public.admin_profiles (
            username, display_name, email, role_external, person_number, auth_user_id, updated_at
        ) VALUES (
            clean_username, TRIM(p_display_name), clean_email, TRIM(p_role_external), v_valid_pn, v_auth_uid, now()
        )
        RETURNING id, auth_user_id INTO v_admin_id, v_auth_uid;
    END IF;

    IF v_auth_uid IS NOT NULL AND p_roles IS NOT NULL THEN
        DELETE FROM public.user_roles WHERE user_id = v_auth_uid;
        FOREACH r_role IN ARRAY p_roles LOOP
            BEGIN
                IF NOT v_is_superadmin AND LOWER(TRIM(r_role)) = 'admin' THEN
                    CONTINUE;
                END IF;
                INSERT INTO public.user_roles (user_id, role)
                VALUES (v_auth_uid, TRIM(r_role)::public.app_role)
                ON CONFLICT (user_id, role) DO NOTHING;
            EXCEPTION WHEN OTHERS THEN
                NULL;
            END;
        END LOOP;

        UPDATE auth.users
        SET raw_app_meta_data = raw_app_meta_data - 'roles' - 'permissions'
        WHERE id = v_auth_uid
          AND (raw_app_meta_data ? 'roles' OR raw_app_meta_data ? 'permissions');
    END IF;

    RETURN jsonb_build_object(
        'success', true,
        'admin_id', v_admin_id,
        'auth_user_id', v_auth_uid,
        'person_number', v_valid_pn,
        'message', 'Admin-Profil erfolgreich gespeichert'
    );
END;
$function$;

REVOKE ALL ON FUNCTION public.save_admin_profile(text, text, text, text, integer, text[], text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_admin_profile(text, text, text, text, integer, text[], text, uuid) TO authenticated, service_role;

-- ------------------------------------------------------------------------------
-- 8. GoTrue Password Verification Attempt Hook (Brute-Force-Schutz pro Konto)
-- ------------------------------------------------------------------------------
-- GoTrue Payload: { "user_id": "<uuid>", "valid": true|false }
-- Rückgabe: { "decision": "continue" } oder { "decision": "reject", "message": "..." }
CREATE OR REPLACE FUNCTION public.password_verification_attempt(event jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
    v_user_id TEXT := COALESCE(TRIM(event ->> 'user_id'), '');
    v_valid BOOLEAN := COALESCE((event ->> 'valid')::boolean, false);
    v_key TEXT;
    v_action CONSTANT TEXT := 'password_login';
    v_max_attempts CONSTANT INTEGER := 10;
    v_window_minutes CONSTANT INTEGER := 15;
    v_now TIMESTAMPTZ := now();
    v_rec RECORD;
BEGIN
    IF v_user_id = '' THEN
        RETURN jsonb_build_object('decision', 'continue');
    END IF;

    v_key := 'uid:' || LOWER(v_user_id);

    -- Opportunistisches Cleanup (> 24h)
    DELETE FROM public.auth_rate_limits
    WHERE action = v_action
      AND updated_at < (v_now - INTERVAL '24 hours');

    SELECT * INTO v_rec
    FROM public.auth_rate_limits
    WHERE client_key = v_key AND action = v_action
    FOR UPDATE;

    -- Aktive Sperre prüfen (blockiert auch bei korrektem Passwort bis Sperrfrist abläuft)
    IF FOUND AND v_rec.blocked_until IS NOT NULL AND v_rec.blocked_until > v_now THEN
        RETURN jsonb_build_object(
            'decision', 'reject',
            'message', 'Zu viele fehlgeschlagene Anmeldeversuche. Bitte warte 15 Minuten oder setze dein Passwort zurück.'
        );
    END IF;

    -- Erfolgreicher Login: Fehlversuchszähler zurücksetzen
    IF v_valid THEN
        IF FOUND THEN
            DELETE FROM public.auth_rate_limits WHERE id = v_rec.id;
        END IF;
        RETURN jsonb_build_object('decision', 'continue');
    END IF;

    -- Fehlgeschlagener Login: Zähler erhöhen
    IF NOT FOUND THEN
        INSERT INTO public.auth_rate_limits (client_key, action, attempt_count, window_start, updated_at)
        VALUES (v_key, v_action, 1, v_now, v_now);
        RETURN jsonb_build_object('decision', 'continue');
    END IF;

    IF v_rec.window_start + make_interval(mins => v_window_minutes) < v_now THEN
        UPDATE public.auth_rate_limits
        SET attempt_count = 1,
            window_start = v_now,
            blocked_until = NULL,
            updated_at = v_now
        WHERE id = v_rec.id;
        RETURN jsonb_build_object('decision', 'continue');
    END IF;

    IF v_rec.attempt_count + 1 >= v_max_attempts THEN
        UPDATE public.auth_rate_limits
        SET attempt_count = v_rec.attempt_count + 1,
            blocked_until = v_now + make_interval(mins => v_window_minutes),
            updated_at = v_now
        WHERE id = v_rec.id;
        RETURN jsonb_build_object(
            'decision', 'reject',
            'message', 'Zu viele fehlgeschlagene Anmeldeversuche. Bitte warte 15 Minuten oder setze dein Passwort zurück.'
        );
    END IF;

    UPDATE public.auth_rate_limits
    SET attempt_count = v_rec.attempt_count + 1,
        updated_at = v_now
    WHERE id = v_rec.id;

    RETURN jsonb_build_object('decision', 'continue');
END;
$$;

REVOKE ALL ON FUNCTION public.password_verification_attempt(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.password_verification_attempt(jsonb) TO supabase_auth_admin, postgres, service_role;

-- ------------------------------------------------------------------------------
-- 9. Klarstellender Kommentar auf members.address_number
-- ------------------------------------------------------------------------------
COMMENT ON COLUMN public.members.address_number IS
    'SSV-Adress-/Lizenznummer (internes Stammdatum für Mitglieder, Resultate und GV; kein Login-Geheimnis mehr seit Migration 150).';
