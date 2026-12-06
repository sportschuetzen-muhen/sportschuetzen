-- ==============================================================================
-- 162_member_functions_show_on_website.sql
-- Migration: Sichtbarkeit einzelner Vorstandsfunktionen auf der Homepage steuern
-- Projekt: Vereinsportal Sportschützen Muhen
-- ==============================================================================

-- 1. SPALTE: show_on_website in public.member_functions ergänzen
ALTER TABLE public.member_functions
    ADD COLUMN IF NOT EXISTS show_on_website BOOLEAN NOT NULL DEFAULT true;

COMMENT ON COLUMN public.member_functions.show_on_website IS
    'Steuert, ob diese aktive Funktion auf der öffentlichen Vereins-Homepage (v_board_members_public) angezeigt wird. Bleibt bei SSV-Importen erhalten.';

-- 2. VIEW: public.v_board_members_public aktualisieren (ohne security_invoker gemäss Migration 145)
CREATE OR REPLACE VIEW public.v_board_members_public AS
SELECT
    m.person_number,
    m.first_name,
    m.last_name,
    string_agg(mf.official_function_category::text, ' & '::text ORDER BY (
        CASE
            WHEN mf.official_function_category::text ~~* '%pr%sident%'::text AND mf.official_function_category::text !~~* '%vize%'::text THEN 1
            WHEN mf.official_function_category::text ~~* '%vize%'::text THEN 2
            WHEN mf.official_function_category::text ~~* '%kassier%'::text THEN 3
            WHEN mf.official_function_category::text ~~* '%juniorenleiter%'::text OR mf.official_function_category::text ~~* '%junioren%'::text THEN 4
            WHEN mf.official_function_category::text ~~* '%sch%tzenmeister%'::text THEN 5
            WHEN mf.official_function_category::text ~~* '%mitgliederverwalter%'::text THEN 6
            ELSE 10
        END)) AS role_title,
    m.avatar_url,
    min(
        CASE
            WHEN mf.official_function_category::text ~~* '%pr%sident%'::text AND mf.official_function_category::text !~~* '%vize%'::text THEN 1
            WHEN mf.official_function_category::text ~~* '%vize%'::text OR mf.official_function_category::text ~~* '%kassier%'::text THEN 2
            WHEN mf.official_function_category::text ~~* '%juniorenleiter%'::text OR mf.official_function_category::text ~~* '%junioren%'::text THEN 3
            WHEN mf.official_function_category::text ~~* '%sch%tzenmeister%'::text THEN 4
            WHEN mf.official_function_category::text ~~* '%mitgliederverwalter%'::text THEN 5
            ELSE 10
        END) AS sort_order
FROM public.members m
JOIN public.member_functions mf ON m.person_number = mf.person_number
WHERE mf.official_function_exit_date IS NULL
  AND mf.show_on_website IS TRUE
  AND m.is_active IS TRUE
  AND (mf.rabattkategorie::text = 'RA001'::text OR mf.official_function_category::text ~~* '%vorstand%'::text)
GROUP BY m.person_number, m.first_name, m.last_name, m.avatar_url
ORDER BY (min(
    CASE
        WHEN mf.official_function_category::text ~~* '%pr%sident%'::text AND mf.official_function_category::text !~~* '%vize%'::text THEN 1
        WHEN mf.official_function_category::text ~~* '%vize%'::text OR mf.official_function_category::text ~~* '%kassier%'::text THEN 2
        WHEN mf.official_function_category::text ~~* '%juniorenleiter%'::text OR mf.official_function_category::text ~~* '%junioren%'::text THEN 3
        WHEN mf.official_function_category::text ~~* '%sch%tzenmeister%'::text THEN 4
        WHEN mf.official_function_category::text ~~* '%mitgliederverwalter%'::text THEN 5
        ELSE 10
    END)), m.last_name;

-- 3. BERECHTIGUNGEN gemäss Migration 141 wiederherstellen
REVOKE ALL ON public.v_board_members_public FROM PUBLIC, anon, authenticated;
GRANT SELECT (first_name, last_name, role_title, avatar_url, sort_order) ON public.v_board_members_public TO anon;
GRANT SELECT ON public.v_board_members_public TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
