-- ==============================================================================
-- Migration: Vereinheitlichung Mitglieder-Segmente, Gruppen & echter Vorstand
-- Datum: 2026-12-28
-- Zielbild:
--   Exklusive Hauptsegmente (61 lebende Vereinsmitglieder):
--     - aktiv_lizenz       (47): mind. 1 aktive SSV-Lizenz (inkl. schiessender Ehrenmitglieder)
--     - passiv             (9):  keine aktive Lizenz & kein Ehrenmitglied (inkl. "Aktiv ohne Liz.")
--     - ehren_ohne_lizenz  (5):  keine aktive Lizenz & is_honorary = true
--   Orthogonale Zusatzgruppen:
--     - is_honorary = true (11): alle lebenden Ehrenmitglieder (6 mit + 5 ohne Lizenz)
--     - is_real_board      (7):  echter Vorstand gemäss mglIsBoardFunction
--                                (ohne Revisor, Fähnrich, Trainer C, Anlagewart/Hausmeister)
-- ==============================================================================

BEGIN;

-- ------------------------------------------------------------------------------
-- 1. Einmalige Datenbereinigung
-- ------------------------------------------------------------------------------

-- 1a. Alois Zihler (1073761) & Therese Wigger (2365705):
--     Altes doppeltes is_passive-Flag entfernen (sind Ehrenmitglieder ohne Lizenz).
INSERT INTO public.member_history (
    person_number, name, datum, ereignistyp, alterwert, neuerwert, source, importid, erfasstvon
)
SELECT
    m.person_number,
    TRIM(COALESCE(m.first_name, '') || ' ' || COALESCE(m.last_name, '')),
    CURRENT_DATE,
    'SEGMENT-BEREINIGUNG',
    'is_passive = true (Doppelstatus neben Ehrenmitglied)',
    'is_passive = false (ehren_ohne_lizenz)',
    'Datenbereinigung',
    'CLEANUP-20261228-SEGMENTS',
    'System'
FROM public.members m
WHERE m.person_number IN (1073761, 2365705)
  AND m.is_honorary IS TRUE
  AND m.is_passive IS TRUE
  AND NOT EXISTS (
      SELECT 1 FROM public.member_history mh
      WHERE mh.person_number = m.person_number
        AND mh.importid = 'CLEANUP-20261228-SEGMENTS'
  );

UPDATE public.members
SET
    is_passive = false,
    is_passive_source = 'manual',
    updated_at = now()
WHERE person_number IN (1073761, 2365705)
  AND is_honorary IS TRUE
  AND is_passive IS TRUE;

-- 1b. Andreas Suter (9000074):
--     Explizit als lebendes manuelles Ehrenmitglied absichern (nicht verstorben).
INSERT INTO public.member_history (
    person_number, name, datum, ereignistyp, alterwert, neuerwert, source, importid, erfasstvon
)
SELECT
    m.person_number,
    TRIM(COALESCE(m.first_name, '') || ' ' || COALESCE(m.last_name, '')),
    CURRENT_DATE,
    'SEGMENT-BEREINIGUNG',
    'is_honorary=' || m.is_honorary::text || ', deceased=' || m.deceased::text,
    'is_honorary=true (manual), deceased=false, club_exit_date=NULL',
    'Datenbereinigung',
    'CLEANUP-20261228-SEGMENTS',
    'System'
FROM public.members m
WHERE m.person_number = 9000074
  AND (
      m.is_honorary IS NOT TRUE
      OR COALESCE(m.is_honorary_source, '') <> 'manual'
      OR m.deceased IS TRUE
      OR m.club_exit_date IS NOT NULL
  )
  AND NOT EXISTS (
      SELECT 1 FROM public.member_history mh
      WHERE mh.person_number = m.person_number
        AND mh.importid = 'CLEANUP-20261228-SEGMENTS'
  );

UPDATE public.members
SET
    is_honorary = true,
    is_honorary_source = 'manual',
    deceased = false,
    club_exit_date = NULL,
    updated_at = now()
WHERE person_number = 9000074
  AND (
      is_honorary IS NOT TRUE
      OR COALESCE(is_honorary_source, '') <> 'manual'
      OR deceased IS TRUE
      OR club_exit_date IS NOT NULL
  );

-- ------------------------------------------------------------------------------
-- 2. Zentrale View public.v_member_segments (Single Source of Truth)
--    Wichtig: security_invoker = true respektiert die RLS der Basistabellen.
-- ------------------------------------------------------------------------------

CREATE OR REPLACE VIEW public.v_member_segments
WITH (security_invoker = true) AS
WITH flags AS (
    SELECT
        m.person_number,
        m.address_number,
        m.first_name,
        m.last_name,
        m.street,
        m.post_code,
        m.city,
        m.birth_date,
        m.primary_email,
        m.additional_email,
        m.is_active,
        m.is_passive,
        m.is_honorary,
        m.deceased,
        m.club_exit_date,
        m.raw_data,
        (
            m.deceased IS NOT TRUE
            AND m.club_exit_date IS NULL
            AND (m.is_active IS TRUE OR m.is_passive IS TRUE OR m.is_honorary IS TRUE)
        ) AS is_club_member,
        EXISTS (
            SELECT 1
            FROM public.member_licenses ml
            WHERE ml.person_number = m.person_number
              AND ml.is_active IS TRUE
              AND (ml.exit_date IS NULL OR ml.exit_date > CURRENT_DATE)
        ) AS has_active_license,
        EXISTS (
            SELECT 1
            FROM public.member_licenses ml
            WHERE ml.person_number = m.person_number
              AND ml.is_active IS TRUE
              AND (ml.exit_date IS NULL OR ml.exit_date > CURRENT_DATE)
              AND (
                  ml.membership_category ILIKE '%50m%'
                  OR ml.license_type ILIKE '%50m%'
              )
        ) AS has_50m_license,
        EXISTS (
            SELECT 1
            FROM public.member_licenses ml
            WHERE ml.person_number = m.person_number
              AND ml.is_active IS TRUE
              AND (ml.exit_date IS NULL OR ml.exit_date > CURRENT_DATE)
              AND (
                  ml.membership_category ILIKE '%10m%'
                  OR ml.license_type ILIKE '%10m%'
              )
        ) AS has_10m_license,
        EXISTS (
            SELECT 1
            FROM public.member_functions mf
            WHERE mf.person_number = m.person_number
              AND (mf.official_function_exit_date IS NULL OR mf.official_function_exit_date > CURRENT_DATE)
              AND COALESCE(mf.official_function_category, '') !~* '(revisor|anlagewart|hausmeister|hauswart)'
              AND UPPER(TRIM(COALESCE(mf.rabattkategorie, ''))) <> 'RA002'
              AND (
                  UPPER(TRIM(COALESCE(mf.rabattkategorie, ''))) = 'RA001'
                  OR mf.use_on_board_and_functionary_report = true
                  OR COALESCE(mf.official_function_category, '') ~* 'vorstand'
              )
        ) AS has_real_board_function
    FROM public.members m
),
segmented AS (
    SELECT
        f.*,
        (f.is_club_member AND f.has_real_board_function) AS is_real_board,
        CASE
            WHEN f.deceased IS TRUE THEN 'verstorben'
            WHEN NOT f.is_club_member THEN 'ausgetreten'
            WHEN f.has_active_license THEN 'aktiv_lizenz'
            WHEN f.is_honorary IS TRUE THEN 'ehren_ohne_lizenz'
            ELSE 'passiv'
        END AS member_segment
    FROM flags f
)
SELECT
    s.person_number,
    s.address_number,
    s.first_name,
    s.last_name,
    s.street,
    s.post_code,
    s.city,
    s.birth_date,
    s.primary_email,
    s.additional_email,
    s.is_active,
    s.is_passive,
    s.is_honorary,
    s.deceased,
    s.club_exit_date,
    s.raw_data,
    s.has_active_license,
    s.has_50m_license,
    s.has_10m_license,
    s.is_club_member,
    s.is_real_board,
    s.member_segment,
    CASE s.member_segment
        WHEN 'aktiv_lizenz' THEN 'aktiv'
        WHEN 'ehren_ohne_lizenz' THEN 'ehren'
        WHEN 'passiv' THEN 'passiv'
        ELSE 'inaktiv'
    END AS personenkreis,
    (s.member_segment = 'passiv' AND s.is_active IS TRUE AND s.is_passive IS NOT TRUE) AS is_aktiv_ohne_lizenz
FROM segmented s;

REVOKE ALL ON public.v_member_segments FROM anon, public;
GRANT SELECT ON public.v_member_segments TO authenticated, service_role;

COMMENT ON VIEW public.v_member_segments IS
    'Zentrale Single-Source-of-Truth-View für Mitglieder-Segmente (aktiv_lizenz, passiv, ehren_ohne_lizenz, ausgetreten, verstorben), Ehrenmitglieder und echten Vorstand (security_invoker = true).';

-- ------------------------------------------------------------------------------
-- 3. public.get_push_audience_stats() aktualisieren
-- ------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.get_push_audience_stats()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
    v_total_members INTEGER := 0;
    v_active_members INTEGER := 0;
    v_passive_members INTEGER := 0;
    v_honorary_members INTEGER := 0;
    v_honorary_without_license INTEGER := 0;
    v_board_members INTEGER := 0;
    v_active_with_push INTEGER := 0;
    v_passive_with_push INTEGER := 0;
    v_honorary_with_push INTEGER := 0;
    v_honorary_without_license_with_push INTEGER := 0;
    v_board_with_push INTEGER := 0;
    v_total_with_push INTEGER := 0;
BEGIN
    IF NOT (
        COALESCE(auth.role(), '') = 'service_role'
        OR session_user IN ('postgres', 'supabase_admin')
        OR public.rbac_allows(ARRAY['push.view', 'push.manage', 'vorstand.view'])
        OR auth.has_role('admin')
    ) THEN
        RAISE EXCEPTION 'Keine Berechtigung zum Abrufen der Push-Statistiken.' USING ERRCODE = '42501';
    END IF;

    SELECT
        COUNT(*) FILTER (WHERE is_club_member),
        COUNT(*) FILTER (WHERE member_segment = 'aktiv_lizenz'),
        COUNT(*) FILTER (WHERE member_segment = 'passiv'),
        COUNT(*) FILTER (WHERE is_club_member AND is_honorary IS TRUE),
        COUNT(*) FILTER (WHERE member_segment = 'ehren_ohne_lizenz'),
        COUNT(*) FILTER (WHERE is_real_board)
    INTO
        v_total_members,
        v_active_members,
        v_passive_members,
        v_honorary_members,
        v_honorary_without_license,
        v_board_members
    FROM public.v_member_segments;

    SELECT
        COUNT(DISTINCT ps.person_number) FILTER (WHERE ms.is_club_member),
        COUNT(DISTINCT ps.person_number) FILTER (WHERE ms.member_segment = 'aktiv_lizenz'),
        COUNT(DISTINCT ps.person_number) FILTER (WHERE ms.member_segment = 'passiv'),
        COUNT(DISTINCT ps.person_number) FILTER (WHERE ms.is_club_member AND ms.is_honorary IS TRUE),
        COUNT(DISTINCT ps.person_number) FILTER (WHERE ms.member_segment = 'ehren_ohne_lizenz'),
        COUNT(DISTINCT ps.person_number) FILTER (WHERE ms.is_real_board)
    INTO
        v_total_with_push,
        v_active_with_push,
        v_passive_with_push,
        v_honorary_with_push,
        v_honorary_without_license_with_push,
        v_board_with_push
    FROM public.push_subscriptions ps
    JOIN public.v_member_segments ms ON ms.person_number = ps.person_number
    WHERE ps.permission_status = 'granted';

    RETURN jsonb_build_object(
        'total_members', v_total_members,
        'active_members', v_active_members,
        'passive_members', v_passive_members,
        'honorary_members', v_honorary_members,
        'honorary_without_license', v_honorary_without_license,
        'board_members', v_board_members,
        'total_with_push', v_total_with_push,
        'active_with_push', v_active_with_push,
        'passive_with_push', v_passive_with_push,
        'honorary_with_push', v_honorary_with_push,
        'honorary_without_license_with_push', v_honorary_without_license_with_push,
        'board_with_push', v_board_with_push
    );
END;
$function$;

-- ------------------------------------------------------------------------------
-- 4. public.sync_member_auth_session() aktualisieren
--    WICHTIG: v_is_board (Portal-Auth-Rollen) bleibt unverändert!
--    Nur personenkreis / is_passive / is_honorary / is_real_board kommen aus v_member_segments.
-- ------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.sync_member_auth_session()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth', 'pg_temp'
AS $function$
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
    v_is_honorary BOOLEAN := false;
    v_is_real_board BOOLEAN := false;
    v_personenkreis TEXT := 'aktiv';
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
        SELECT
            (ms.member_segment = 'passiv'),
            COALESCE(ms.is_honorary, false),
            COALESCE(ms.is_real_board, false),
            COALESCE(ms.personenkreis, 'inaktiv')
        INTO
            v_is_passive,
            v_is_honorary,
            v_is_real_board,
            v_personenkreis
        FROM public.v_member_segments ms
        WHERE ms.person_number = v_member.person_number;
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
        'is_real_board', v_is_real_board,
        'is_passive', v_is_passive,
        'is_honorary', v_is_honorary,
        'personenkreis', v_personenkreis,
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
$function$;

COMMIT;
