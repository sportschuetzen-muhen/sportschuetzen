-- Migration 172: SSV-Importschutz fuer manuelle Vereinsfunktionen (z. B. Revisor / Ersatzrevisor)
-- sowie drei atomare RPCs (Create / Close / Delete) mit verpflichtender Audit-Historie.
--
-- WICHTIG (Meilenstein 1):
-- Diese Migration wird erst nach expliziter Freigabe produktiv auf CT 117 eingespielt.
--
-- Garantierte Invarianten:
-- 1. Alle 3 Schreibpfade von apply_ssv_import_batch (_abgang_only, functions-Upsert,
--    functions_to_close) lassen Zeilen mit LOWER(TRIM(COALESCE(import_quelle, ''))) = 'manual'
--    vollstaendig unberuehrt.
-- 2. Keine doppelten aktiven Funktionen gleichen Namens fuer dasselbe Mitglied (RPC + Index).
-- 3. Manuelle Funktionen erhalten fix import_quelle = 'manual', rabattkategorie = NULL,
--    use_on_board_and_functionary_report = false, show_on_website = false.
-- 4. Jede manuelle Mutation (Create / Close / Delete) schreibt in derselben Transaktion
--    einen unveraenderlichen Audit-Eintrag in public.member_history.
-- 5. Alle Funktionen erzwingen serverseitig members.manage / admin RBAC (anon/public gesperrt).

-- ==============================================================================
-- 1. Partieller Unique-Index gegen doppelte aktive Funktionen gleichen Namens
-- ==============================================================================
CREATE UNIQUE INDEX IF NOT EXISTS idx_member_functions_unique_active_cat
    ON public.member_functions (person_number, LOWER(TRIM(official_function_category)))
    WHERE official_function_exit_date IS NULL;

-- ==============================================================================
-- 2. Gehaertete SSV-Import-RPC (alle 3 Schreibpfade auf member_functions geschuetzt)
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.apply_ssv_import_batch(p_payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = public, auth, pg_temp
AS $function$
DECLARE
    v_import_id VARCHAR(100);
    v_user VARCHAR(100);
    v_item JSONB;
    v_pn INTEGER;
    v_existing_member RECORD;
    v_created_members INTEGER := 0;
    v_updated_members INTEGER := 0;
    v_synced_licenses INTEGER := 0;
    v_deactivated_licenses INTEGER := 0;
    v_synced_functions INTEGER := 0;
    v_closed_functions INTEGER := 0;
    v_skipped_manual_functions INTEGER := 0;
    v_synced_training INTEGER := 0;
    v_logged_history INTEGER := 0;
    v_row_count INTEGER := 0;
BEGIN
    -- RBAC / Authentifizierungs-Check (Service-Role / SQL-Admin erlaubt, sonst members.manage / admin Pflicht)
    IF auth.uid() IS NULL THEN
        IF COALESCE(current_setting('role', true), '') != 'service_role'
           AND NOT (
               session_user IN ('postgres', 'supabase_admin')
               AND COALESCE(current_setting('role', true), '') IN ('', 'none', 'postgres', 'supabase_admin')
           ) THEN
            RAISE EXCEPTION 'Nicht authentifiziert: SSV-Import erfordert eine gültige Anmeldung.' USING ERRCODE = '42501';
        END IF;
    ELSIF NOT (public.rbac_allows(ARRAY['members.manage']) OR auth.has_role('admin')) THEN
        RAISE EXCEPTION 'Keine Berechtigung für den SSV-Import (members.manage erforderlich).' USING ERRCODE = '42501';
    END IF;

    v_import_id := COALESCE(p_payload->>'import_id', 'IMP-' || to_char(clock_timestamp(), 'YYYYMMDDHH24MISS'));
    v_user := COALESCE(p_payload->>'user', 'Vorstand Admin');

    -- --------------------------------------------------------------------------
    -- 1. STAMMDATEN (public.members)
    -- --------------------------------------------------------------------------
    FOR v_item IN SELECT * FROM jsonb_array_elements(COALESCE(p_payload->'members', '[]'::jsonb))
    LOOP
        v_pn := (v_item->>'person_number')::INTEGER;
        IF v_pn IS NULL OR v_pn = 0 THEN
            CONTINUE;
        END IF;

        SELECT * INTO v_existing_member FROM public.members WHERE person_number = v_pn;

        IF FOUND THEN
            IF COALESCE((v_item->>'_abgang_only')::BOOLEAN, false) IS TRUE THEN
                -- ABGANG: Nur Aktiv-Status schliessen, bestehende Stammdaten schützen,
                -- und alle offenen SSV-Lizenzen/Funktionen dieses Mitglieds sauber beenden.
                -- SCHREIBPFAD 1: Manuelle Vereinsfunktionen (import_quelle = 'manual') bleiben unberührt!
                UPDATE public.members SET
                    is_active = COALESCE((v_item->>'is_active')::BOOLEAN, false),
                    last_updated_by = 'SSV-Import (' || v_import_id || ')',
                    synced_at = now(),
                    updated_at = now()
                WHERE person_number = v_pn;

                UPDATE public.member_licenses SET
                    is_active = false,
                    exit_date = COALESCE(exit_date, CURRENT_DATE),
                    last_updated = now(),
                    updated_at = now()
                WHERE person_number = v_pn
                  AND (is_active IS TRUE OR exit_date IS NULL);
                GET DIAGNOSTICS v_row_count = ROW_COUNT;
                v_deactivated_licenses := v_deactivated_licenses + v_row_count;

                UPDATE public.member_functions SET
                    official_function_exit_date = COALESCE(official_function_exit_date, CURRENT_DATE),
                    last_updated = now(),
                    updated_at = now()
                WHERE person_number = v_pn
                  AND official_function_exit_date IS NULL
                  AND LOWER(TRIM(COALESCE(import_quelle, ''))) <> 'manual';
                GET DIAGNOSTICS v_row_count = ROW_COUNT;
                v_closed_functions := v_closed_functions + v_row_count;

                v_updated_members := v_updated_members + 1;
            ELSE
                -- UPDATE mit selektivem Feld-Check (nur mitgelieferte Felder anfassen) & Quellschutz
                UPDATE public.members SET
                    address_number = CASE WHEN v_item ? 'address_number' THEN COALESCE(NULLIF(v_item->>'address_number', ''), address_number) ELSE address_number END,
                    salutation = CASE WHEN v_item ? 'salutation' THEN COALESCE(NULLIF(v_item->>'salutation', ''), salutation) ELSE salutation END,
                    first_name = CASE WHEN v_item ? 'first_name' THEN COALESCE(NULLIF(v_item->>'first_name', ''), first_name) ELSE first_name END,
                    last_name = CASE WHEN v_item ? 'last_name' THEN COALESCE(NULLIF(v_item->>'last_name', ''), last_name) ELSE last_name END,
                    company = CASE WHEN v_item ? 'company' THEN v_item->>'company' ELSE company END,
                    addition = CASE WHEN v_item ? 'addition' THEN v_item->>'addition' ELSE addition END,
                    street = CASE WHEN v_item ? 'street' THEN v_item->>'street' ELSE street END,
                    post_code = CASE WHEN v_item ? 'post_code' THEN v_item->>'post_code' ELSE post_code END,
                    city = CASE WHEN v_item ? 'city' THEN v_item->>'city' ELSE city END,
                    country = CASE WHEN v_item ? 'country' THEN COALESCE(NULLIF(v_item->>'country', ''), country, 'CH') ELSE country END,
                    business_landline_phone = CASE WHEN v_item ? 'business_landline_phone' THEN v_item->>'business_landline_phone' ELSE business_landline_phone END,
                    business_mobile_phone = CASE WHEN v_item ? 'business_mobile_phone' THEN v_item->>'business_mobile_phone' ELSE business_mobile_phone END,
                    private_landline_phone = CASE WHEN v_item ? 'private_landline_phone' THEN v_item->>'private_landline_phone' ELSE private_landline_phone END,
                    private_mobile_phone = CASE WHEN v_item ? 'private_mobile_phone' THEN v_item->>'private_mobile_phone' ELSE private_mobile_phone END,
                    primary_email = CASE WHEN v_item ? 'primary_email' THEN v_item->>'primary_email' ELSE primary_email END,
                    additional_email = CASE WHEN v_item ? 'additional_email' THEN v_item->>'additional_email' ELSE additional_email END,
                    webpage = CASE WHEN v_item ? 'webpage' THEN v_item->>'webpage' ELSE webpage END,
                    gender = CASE WHEN v_item ? 'gender' THEN v_item->>'gender' ELSE gender END,
                    birth_date = CASE WHEN v_item ? 'birth_date' THEN NULLIF(v_item->>'birth_date', '')::DATE ELSE birth_date END,
                    insurance_number = CASE WHEN v_item ? 'insurance_number' THEN v_item->>'insurance_number' ELSE insurance_number END,
                    language = CASE WHEN v_item ? 'language' THEN COALESCE(NULLIF(v_item->>'language', ''), language, 'de') ELSE language END,
                    nationality = CASE WHEN v_item ? 'nationality' THEN COALESCE(NULLIF(v_item->>'nationality', ''), nationality, 'Schweiz') ELSE nationality END,
                    organization_number = CASE WHEN v_item ? 'organization_number' THEN COALESCE(NULLIF(v_item->>'organization_number', ''), organization_number) ELSE organization_number END,
                    organization_name = CASE WHEN v_item ? 'organization_name' THEN COALESCE(NULLIF(v_item->>'organization_name', ''), organization_name) ELSE organization_name END,
                    is_active = CASE
                        WHEN v_item ? 'is_active' AND v_item->>'is_active' IS NOT NULL THEN (v_item->>'is_active')::BOOLEAN
                        ELSE is_active
                    END,
                    -- Quellschutz: Wenn manuell gesetzt, nicht durch SSV überschreiben!
                    is_passive = CASE
                        WHEN v_existing_member.is_passive_source = 'manual' THEN v_existing_member.is_passive
                        WHEN v_item ? 'is_passive' AND v_item->>'is_passive' IS NOT NULL THEN (v_item->>'is_passive')::BOOLEAN
                        ELSE is_passive
                    END,
                    is_honorary = CASE
                        WHEN v_existing_member.is_honorary_source = 'manual' THEN v_existing_member.is_honorary
                        WHEN v_item ? 'is_honorary' AND v_item->>'is_honorary' IS NOT NULL THEN (v_item->>'is_honorary')::BOOLEAN
                        ELSE is_honorary
                    END,
                    honorary_member_since = CASE
                        WHEN v_existing_member.is_honorary_source = 'manual' THEN v_existing_member.honorary_member_since
                        WHEN v_item ? 'honorary_member_since' AND v_item->>'honorary_member_since' IS NOT NULL THEN NULLIF(v_item->>'honorary_member_since', '')::DATE
                        ELSE honorary_member_since
                    END,
                    first_club_entry_date_ssv = CASE
                        WHEN v_item ? 'first_club_entry_date_ssv' THEN COALESCE(NULLIF(v_item->>'first_club_entry_date_ssv', '')::DATE, first_club_entry_date_ssv)
                        ELSE first_club_entry_date_ssv
                    END,
                    deceased = CASE
                        WHEN v_item ? 'deceased' AND v_item->>'deceased' IS NOT NULL THEN (v_item->>'deceased')::BOOLEAN
                        ELSE deceased
                    END,
                    raw_data = CASE WHEN v_item ? 'raw_data' AND v_item->'raw_data' IS NOT NULL THEN v_item->'raw_data' ELSE raw_data END,
                    last_updated_by = 'SSV-Import (' || v_import_id || ')',
                    synced_at = now(),
                    updated_at = now()
                WHERE person_number = v_pn;

                v_updated_members := v_updated_members + 1;
            END IF;
        ELSE
            -- INSERT neues Mitglied
            INSERT INTO public.members (
                person_number, address_number, salutation, first_name, last_name,
                company, addition, street, post_code, city, country,
                business_landline_phone, business_mobile_phone, private_landline_phone, private_mobile_phone,
                primary_email, additional_email, webpage, gender, birth_date,
                insurance_number, language, nationality, organization_number, organization_name,
                is_active, is_passive, is_passive_source, is_honorary, is_honorary_source,
                honorary_member_since, first_club_entry_date_ssv, deceased,
                raw_data, last_updated_by, synced_at, created_at, updated_at
            ) VALUES (
                v_pn,
                v_item->>'address_number',
                v_item->>'salutation',
                COALESCE(v_item->>'first_name', ''),
                COALESCE(v_item->>'last_name', ''),
                v_item->>'company',
                v_item->>'addition',
                v_item->>'street',
                v_item->>'post_code',
                v_item->>'city',
                COALESCE(NULLIF(v_item->>'country', ''), 'CH'),
                v_item->>'business_landline_phone',
                v_item->>'business_mobile_phone',
                v_item->>'private_landline_phone',
                v_item->>'private_mobile_phone',
                v_item->>'primary_email',
                v_item->>'additional_email',
                v_item->>'webpage',
                v_item->>'gender',
                NULLIF(v_item->>'birth_date', '')::DATE,
                v_item->>'insurance_number',
                COALESCE(NULLIF(v_item->>'language', ''), 'de'),
                COALESCE(NULLIF(v_item->>'nationality', ''), 'Schweiz'),
                v_item->>'organization_number',
                v_item->>'organization_name',
                COALESCE((v_item->>'is_active')::BOOLEAN, true),
                COALESCE((v_item->>'is_passive')::BOOLEAN, false),
                'ssv',
                COALESCE((v_item->>'is_honorary')::BOOLEAN, false),
                'ssv',
                NULLIF(v_item->>'honorary_member_since', '')::DATE,
                NULLIF(v_item->>'first_club_entry_date_ssv', '')::DATE,
                COALESCE((v_item->>'deceased')::BOOLEAN, false),
                v_item->'raw_data',
                'SSV-Import (' || v_import_id || ')',
                now(), now(), now()
            );

            v_created_members := v_created_members + 1;
        END IF;
    END LOOP;

    -- --------------------------------------------------------------------------
    -- 2. LIZENZEN (public.member_licenses)
    -- --------------------------------------------------------------------------
    FOR v_item IN SELECT * FROM jsonb_array_elements(COALESCE(p_payload->'licenses', '[]'::jsonb))
    LOOP
        INSERT INTO public.member_licenses (
            person_number, membership_category, entry_date, exit_date,
            license_category, license_type, license_invoicing_club_number, license_invoicing_club_name,
            is_active, import_quelle, last_updated, updated_at
        ) VALUES (
            (v_item->>'person_number')::INTEGER,
            v_item->>'membership_category',
            NULLIF(v_item->>'entry_date', '')::DATE,
            NULLIF(v_item->>'exit_date', '')::DATE,
            v_item->>'license_category',
            v_item->>'license_type',
            v_item->>'license_invoicing_club_number',
            v_item->>'license_invoicing_club_name',
            COALESCE((v_item->>'is_active')::BOOLEAN, true),
            COALESCE(v_item->>'import_quelle', 'SSV-Import'),
            now(), now()
        )
        ON CONFLICT (person_number, membership_category, entry_date)
        DO UPDATE SET
            exit_date = CASE
                WHEN public.member_licenses.is_active IS TRUE
                     AND (EXCLUDED.is_active IS FALSE OR EXCLUDED.exit_date IS NOT NULL)
                     AND (public.member_licenses.license_invoicing_club_name ILIKE '%muhen%'
                          OR public.member_licenses.license_invoicing_club_number = '1.19.0.01.029')
                     AND (EXCLUDED.license_invoicing_club_name NOT ILIKE '%muhen%'
                          AND COALESCE(EXCLUDED.license_invoicing_club_number, '') != '1.19.0.01.029')
                THEN public.member_licenses.exit_date
                ELSE EXCLUDED.exit_date
            END,
            license_category = CASE
                WHEN public.member_licenses.is_active IS TRUE
                     AND (EXCLUDED.is_active IS FALSE OR EXCLUDED.exit_date IS NOT NULL)
                     AND (public.member_licenses.license_invoicing_club_name ILIKE '%muhen%'
                          OR public.member_licenses.license_invoicing_club_number = '1.19.0.01.029')
                     AND (EXCLUDED.license_invoicing_club_name NOT ILIKE '%muhen%'
                          AND COALESCE(EXCLUDED.license_invoicing_club_number, '') != '1.19.0.01.029')
                THEN public.member_licenses.license_category
                ELSE EXCLUDED.license_category
            END,
            license_type = CASE
                WHEN public.member_licenses.is_active IS TRUE
                     AND (EXCLUDED.is_active IS FALSE OR EXCLUDED.exit_date IS NOT NULL)
                     AND (public.member_licenses.license_invoicing_club_name ILIKE '%muhen%'
                          OR public.member_licenses.license_invoicing_club_number = '1.19.0.01.029')
                     AND (EXCLUDED.license_invoicing_club_name NOT ILIKE '%muhen%'
                          AND COALESCE(EXCLUDED.license_invoicing_club_number, '') != '1.19.0.01.029')
                THEN public.member_licenses.license_type
                ELSE EXCLUDED.license_type
            END,
            license_invoicing_club_number = CASE
                WHEN public.member_licenses.is_active IS TRUE
                     AND (EXCLUDED.is_active IS FALSE OR EXCLUDED.exit_date IS NOT NULL)
                     AND (public.member_licenses.license_invoicing_club_name ILIKE '%muhen%'
                          OR public.member_licenses.license_invoicing_club_number = '1.19.0.01.029')
                     AND (EXCLUDED.license_invoicing_club_name NOT ILIKE '%muhen%'
                          AND COALESCE(EXCLUDED.license_invoicing_club_number, '') != '1.19.0.01.029')
                THEN public.member_licenses.license_invoicing_club_number
                ELSE EXCLUDED.license_invoicing_club_number
            END,
            license_invoicing_club_name = CASE
                WHEN public.member_licenses.is_active IS TRUE
                     AND (EXCLUDED.is_active IS FALSE OR EXCLUDED.exit_date IS NOT NULL)
                     AND (public.member_licenses.license_invoicing_club_name ILIKE '%muhen%'
                          OR public.member_licenses.license_invoicing_club_number = '1.19.0.01.029')
                     AND (EXCLUDED.license_invoicing_club_name NOT ILIKE '%muhen%'
                          AND COALESCE(EXCLUDED.license_invoicing_club_number, '') != '1.19.0.01.029')
                THEN public.member_licenses.license_invoicing_club_name
                ELSE EXCLUDED.license_invoicing_club_name
            END,
            is_active = CASE
                WHEN public.member_licenses.is_active IS TRUE
                     AND (EXCLUDED.is_active IS FALSE OR EXCLUDED.exit_date IS NOT NULL)
                     AND (public.member_licenses.license_invoicing_club_name ILIKE '%muhen%'
                          OR public.member_licenses.license_invoicing_club_number = '1.19.0.01.029')
                     AND (EXCLUDED.license_invoicing_club_name NOT ILIKE '%muhen%'
                          AND COALESCE(EXCLUDED.license_invoicing_club_number, '') != '1.19.0.01.029')
                THEN TRUE
                ELSE EXCLUDED.is_active
            END,
            import_quelle = EXCLUDED.import_quelle,
            last_updated = now(),
            updated_at = now();

        v_synced_licenses := v_synced_licenses + 1;
    END LOOP;

    -- --------------------------------------------------------------------------
    -- 2b. WEGGEFALLENE / ERSETZTE LIZENZEN DEAKTIVIEREN ('Austritt (Export)' u. a.)
    -- --------------------------------------------------------------------------
    FOR v_item IN SELECT * FROM jsonb_array_elements(COALESCE(p_payload->'licenses_to_deactivate', '[]'::jsonb))
    LOOP
        DECLARE
            v_deact_pn INTEGER := (v_item->>'person_number')::INTEGER;
            v_deact_cat VARCHAR := NULLIF(v_item->>'membership_category', '');
            v_deact_entry DATE := NULLIF(v_item->>'entry_date', '')::DATE;
            v_deact_exit DATE := COALESCE(NULLIF(v_item->>'exit_date', '')::DATE, CURRENT_DATE);
        BEGIN
            IF v_deact_pn IS NULL OR v_deact_cat IS NULL THEN
                CONTINUE;
            END IF;

            UPDATE public.member_licenses SET
                is_active = false,
                exit_date = COALESCE(exit_date, v_deact_exit),
                last_updated = now(),
                updated_at = now()
            WHERE person_number = v_deact_pn
              AND membership_category = v_deact_cat
              AND (v_deact_entry IS NULL OR entry_date = v_deact_entry)
              AND (is_active IS TRUE OR exit_date IS NULL);

            GET DIAGNOSTICS v_row_count = ROW_COUNT;
            v_deactivated_licenses := v_deactivated_licenses + v_row_count;
        END;
    END LOOP;

    -- --------------------------------------------------------------------------
    -- 3. FUNKTIONEN (public.member_functions)
    -- SCHREIBPFAD 2: Manuelle Funktionen niemals überschreiben oder duplizieren!
    -- --------------------------------------------------------------------------
    FOR v_item IN SELECT * FROM jsonb_array_elements(COALESCE(p_payload->'functions', '[]'::jsonb))
    LOOP
        DECLARE
            v_fn_pn INTEGER := (v_item->>'person_number')::INTEGER;
            v_fn_cat VARCHAR := NULLIF(TRIM(v_item->>'official_function_category'), '');
            v_fn_entry DATE := NULLIF(v_item->>'official_function_entry_date', '')::DATE;
            v_fn_exit DATE := NULLIF(v_item->>'official_function_exit_date', '')::DATE;
            v_fn_rabatt VARCHAR;
            v_manual_conflict BOOLEAN := false;
        BEGIN
            IF v_fn_pn IS NULL OR v_fn_cat IS NULL THEN
                CONTINUE;
            END IF;

            -- Vorab-Quellschutz: Wenn bereits eine manuelle Funktion mit gleicher Kategorie
            -- (aktives Amt oder exakter Konfliktschlüssel) existiert, diesen SSV-Eintrag überspringen.
            SELECT EXISTS (
                SELECT 1
                FROM public.member_functions mf
                WHERE mf.person_number = v_fn_pn
                  AND LOWER(TRIM(COALESCE(mf.import_quelle, ''))) = 'manual'
                  AND LOWER(TRIM(mf.official_function_category)) = LOWER(v_fn_cat)
                  AND (
                      COALESCE(mf.official_function_entry_date, '1900-01-01'::DATE) = COALESCE(v_fn_entry, '1900-01-01'::DATE)
                      OR mf.official_function_exit_date IS NULL
                      OR mf.official_function_exit_date > CURRENT_DATE
                  )
            ) INTO v_manual_conflict;

            IF v_manual_conflict THEN
                v_skipped_manual_functions := v_skipped_manual_functions + 1;
                CONTINUE;
            END IF;

            IF v_fn_cat ILIKE '%hausmeister%' THEN
                v_fn_rabatt := 'RA002';
            ELSIF v_fn_cat ILIKE '%präsident%'
               OR v_fn_cat ILIKE '%kassier%'
               OR v_fn_cat ILIKE '%aktuar%'
               OR v_fn_cat ILIKE '%schützenmeister%'
               OR v_fn_cat ILIKE '%leiter%'
               OR v_fn_cat ILIKE '%vorstand%'
               OR v_fn_cat ILIKE '%beisitzer%'
               OR v_fn_cat ILIKE '%mitgliederverwalter%'
               OR ((v_item->>'use_on_board_and_functionary_report')::BOOLEAN IS TRUE) THEN
                v_fn_rabatt := 'RA001';
            ELSE
                v_fn_rabatt := v_item->>'rabattkategorie';
            END IF;

            INSERT INTO public.member_functions (
                person_number, official_function_category, official_function_remark,
                official_function_entry_date, official_function_exit_date,
                use_on_board_and_functionary_report, rabattkategorie,
                import_quelle, last_updated, updated_at
            ) VALUES (
                v_fn_pn,
                v_fn_cat,
                v_item->>'official_function_remark',
                v_fn_entry,
                v_fn_exit,
                COALESCE((v_item->>'use_on_board_and_functionary_report')::BOOLEAN, false),
                v_fn_rabatt,
                COALESCE(NULLIF(TRIM(v_item->>'import_quelle'), ''), 'SSV-Import'),
                now(), now()
            )
            ON CONFLICT (person_number, official_function_category, COALESCE(official_function_entry_date, '1900-01-01'::DATE))
            DO UPDATE SET
                official_function_remark = EXCLUDED.official_function_remark,
                official_function_exit_date = EXCLUDED.official_function_exit_date,
                use_on_board_and_functionary_report = EXCLUDED.use_on_board_and_functionary_report,
                rabattkategorie = COALESCE(v_fn_rabatt, public.member_functions.rabattkategorie),
                import_quelle = EXCLUDED.import_quelle,
                last_updated = now(),
                updated_at = now()
            WHERE LOWER(TRIM(COALESCE(public.member_functions.import_quelle, ''))) <> 'manual';

            GET DIAGNOSTICS v_row_count = ROW_COUNT;
            v_synced_functions := v_synced_functions + v_row_count;
        END;
    END LOOP;

    -- --------------------------------------------------------------------------
    -- 3b. WEGGEFALLENE FUNKTIONEN SCHLIESSEN ('Austritt (Export)' / ExitDate)
    -- SCHREIBPFAD 3: Manuelle Funktionen niemals schliessen!
    -- --------------------------------------------------------------------------
    FOR v_item IN SELECT * FROM jsonb_array_elements(COALESCE(p_payload->'functions_to_close', '[]'::jsonb))
    LOOP
        DECLARE
            v_close_pn INTEGER := (v_item->>'person_number')::INTEGER;
            v_close_cat VARCHAR := NULLIF(v_item->>'official_function_category', '');
            v_close_entry DATE := NULLIF(v_item->>'official_function_entry_date', '')::DATE;
            v_close_exit DATE := COALESCE(NULLIF(v_item->>'official_function_exit_date', '')::DATE, CURRENT_DATE);
        BEGIN
            IF v_close_pn IS NULL OR v_close_cat IS NULL THEN
                CONTINUE;
            END IF;

            UPDATE public.member_functions SET
                official_function_exit_date = COALESCE(official_function_exit_date, v_close_exit),
                last_updated = now(),
                updated_at = now()
            WHERE person_number = v_close_pn
              AND official_function_category = v_close_cat
              AND (v_close_entry IS NULL OR COALESCE(official_function_entry_date, '1900-01-01'::DATE) = v_close_entry)
              AND official_function_exit_date IS NULL
              AND LOWER(TRIM(COALESCE(import_quelle, ''))) <> 'manual';

            GET DIAGNOSTICS v_row_count = ROW_COUNT;
            v_closed_functions := v_closed_functions + v_row_count;
        END;
    END LOOP;

    -- --------------------------------------------------------------------------
    -- 4. TRAINING / AUSBILDUNG (public.member_training)
    -- --------------------------------------------------------------------------
    FOR v_item IN SELECT * FROM jsonb_array_elements(COALESCE(p_payload->'training', '[]'::jsonb))
    LOOP
        INSERT INTO public.member_training (
            person_number, course_category, module, completed_training_date,
            training_status, completed_training_expiration_date,
            last_updated
        ) VALUES (
            (v_item->>'person_number')::INTEGER,
            v_item->>'course_category',
            v_item->>'module',
            NULLIF(v_item->>'completed_training_date', '')::DATE,
            v_item->>'training_status',
            NULLIF(v_item->>'completed_training_expiration_date', '')::DATE,
            now()
        )
        ON CONFLICT (person_number, course_category, module, COALESCE(completed_training_date, '1900-01-01'::DATE))
        DO UPDATE SET
            training_status = EXCLUDED.training_status,
            completed_training_expiration_date = EXCLUDED.completed_training_expiration_date,
            last_updated = now();

        v_synced_training := v_synced_training + 1;
    END LOOP;

    -- --------------------------------------------------------------------------
    -- 5. REVISIONS-HISTORIE (public.member_history)
    -- --------------------------------------------------------------------------
    FOR v_item IN SELECT * FROM jsonb_array_elements(COALESCE(p_payload->'history', '[]'::jsonb))
    LOOP
        INSERT INTO public.member_history (
            person_number, name, datum, ereignistyp, alterwert, neuerwert,
            source, importid, erfasstvon
        ) VALUES (
            (v_item->>'person_number')::INTEGER,
            v_item->>'name',
            COALESCE(NULLIF(v_item->>'datum', '')::DATE, CURRENT_DATE),
            COALESCE(v_item->>'ereignistyp', 'AENDERUNG'),
            v_item->>'alterwert',
            v_item->>'neuerwert',
            COALESCE(v_item->>'source', 'SSV-Import'),
            v_import_id,
            COALESCE(v_item->>'erfasstvon', v_user)
        );

        v_logged_history := v_logged_history + 1;
    END LOOP;

    RETURN jsonb_build_object(
        'success', true,
        'import_id', v_import_id,
        'members_created', v_created_members,
        'members_updated', v_updated_members,
        'licenses_synced', v_synced_licenses,
        'licenses_deactivated', v_deactivated_licenses,
        'functions_synced', v_synced_functions,
        'functions_closed', v_closed_functions,
        'functions_skipped_manual', v_skipped_manual_functions,
        'training_synced', v_synced_training,
        'history_logged', v_logged_history,
        'message', 'SSV-Batch erfolgreich persistiert (' ||
                   v_created_members || ' neu, ' ||
                   v_updated_members || ' aktualisiert, ' ||
                   v_synced_licenses || ' Lizenzen, ' ||
                   v_deactivated_licenses || ' Lizenzen deaktiviert, ' ||
                   v_synced_functions || ' Funktionen, ' ||
                   v_closed_functions || ' Funktionen beendet, ' ||
                   v_skipped_manual_functions || ' manuelle Funktionen geschützt).'
    );
END;
$function$;

REVOKE ALL ON FUNCTION public.apply_ssv_import_batch(JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.apply_ssv_import_batch(JSONB) TO authenticated, service_role;

-- ==============================================================================
-- 3. Atomare RPC: Manuelle Vereinsfunktion erfassen (+ Audit-Eintrag)
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.manage_manual_member_function_create(
    p_person_number INTEGER,
    p_category VARCHAR,
    p_entry_date DATE,
    p_exit_date DATE DEFAULT NULL,
    p_remark TEXT DEFAULT NULL,
    p_actor VARCHAR DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $function$
DECLARE
    v_cat VARCHAR := NULLIF(TRIM(p_category), '');
    v_remark TEXT := NULLIF(TRIM(COALESCE(p_remark, '')), '');
    v_actor VARCHAR;
    v_member RECORD;
    v_member_name VARCHAR;
    v_new_row public.member_functions%ROWTYPE;
BEGIN
    -- RBAC / Authentifizierungs-Check
    IF auth.uid() IS NULL THEN
        IF COALESCE(current_setting('role', true), '') != 'service_role'
           AND NOT (
               session_user IN ('postgres', 'supabase_admin')
               AND COALESCE(current_setting('role', true), '') IN ('', 'none', 'postgres', 'supabase_admin')
           ) THEN
            RAISE EXCEPTION 'Nicht authentifiziert: Diese Aktion erfordert eine gültige Anmeldung.' USING ERRCODE = '42501';
        END IF;
    ELSIF NOT (public.rbac_allows(ARRAY['members.manage']) OR auth.has_role('admin')) THEN
        RAISE EXCEPTION 'Keine Berechtigung zum Erfassen manueller Vereinsfunktionen (members.manage erforderlich).' USING ERRCODE = '42501';
    END IF;

    IF p_person_number IS NULL OR p_person_number <= 0 THEN
        RAISE EXCEPTION 'Ungültige Personennummer.' USING ERRCODE = '22023';
    END IF;
    IF v_cat IS NULL THEN
        RAISE EXCEPTION 'Bitte gib eine Funktionsbezeichnung an.' USING ERRCODE = '22023';
    END IF;
    IF p_entry_date IS NULL THEN
        RAISE EXCEPTION 'Das Eintrittsdatum ist ein Pflichtfeld.' USING ERRCODE = '22023';
    END IF;
    IF p_exit_date IS NOT NULL AND p_exit_date < p_entry_date THEN
        RAISE EXCEPTION 'Das Austrittsdatum (%) darf nicht vor dem Eintrittsdatum (%) liegen.', p_exit_date, p_entry_date USING ERRCODE = '22007';
    END IF;

    SELECT person_number, first_name, last_name
      INTO v_member
      FROM public.members
     WHERE person_number = p_person_number;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Mitglied mit Personennummer % wurde nicht gefunden.', p_person_number USING ERRCODE = 'P0002';
    END IF;
    v_member_name := TRIM(COALESCE(v_member.first_name, '') || ' ' || COALESCE(v_member.last_name, ''));

    -- Schutz gegen doppelte aktive Funktion gleichen Namens (auch zukünftiges Exit-Datum)
    IF (p_exit_date IS NULL OR p_exit_date > CURRENT_DATE) THEN
        IF EXISTS (
            SELECT 1
            FROM public.member_functions mf
            WHERE mf.person_number = p_person_number
              AND LOWER(TRIM(mf.official_function_category)) = LOWER(v_cat)
              AND (mf.official_function_exit_date IS NULL OR mf.official_function_exit_date > CURRENT_DATE)
        ) THEN
            RAISE EXCEPTION 'Für % ist bereits eine aktive Funktion «%» vorhanden.', v_member_name, v_cat USING ERRCODE = '23505';
        END IF;
    END IF;

    -- Schutz gegen exakte Schlüssel-Kollision
    IF EXISTS (
        SELECT 1
        FROM public.member_functions mf
        WHERE mf.person_number = p_person_number
          AND LOWER(TRIM(mf.official_function_category)) = LOWER(v_cat)
          AND COALESCE(mf.official_function_entry_date, '1900-01-01'::DATE) = p_entry_date
    ) THEN
        RAISE EXCEPTION 'Für % existiert bereits ein Eintrag «%» mit Eintrittsdatum %.', v_member_name, v_cat, p_entry_date USING ERRCODE = '23505';
    END IF;

    v_actor := COALESCE(NULLIF(TRIM(COALESCE(p_actor, '')), ''), 'Vorstand');

    INSERT INTO public.member_functions (
        person_number,
        official_function_category,
        official_function_remark,
        official_function_entry_date,
        official_function_exit_date,
        use_on_board_and_functionary_report,
        rabattkategorie,
        import_quelle,
        show_on_website,
        last_updated,
        updated_at
    ) VALUES (
        p_person_number,
        v_cat,
        v_remark,
        p_entry_date,
        p_exit_date,
        false,
        NULL,
        'manual',
        false,
        now(),
        now()
    )
    RETURNING * INTO v_new_row;

    INSERT INTO public.member_history (
        person_number, name, datum, ereignistyp, alterwert, neuerwert,
        periodstart, periodend, source, erfasstvon
    ) VALUES (
        p_person_number,
        v_member_name,
        CURRENT_DATE,
        'FUNKTION_MANUELL_NEU',
        NULL,
        v_cat || ' (ab ' || to_char(p_entry_date, 'DD.MM.YYYY')
              || CASE WHEN p_exit_date IS NOT NULL THEN ' bis ' || to_char(p_exit_date, 'DD.MM.YYYY') ELSE '' END
              || ')'
              || CASE WHEN v_remark IS NOT NULL THEN ' – ' || v_remark ELSE '' END,
        p_entry_date::TEXT,
        CASE WHEN p_exit_date IS NOT NULL THEN p_exit_date::TEXT ELSE NULL END,
        'Manuell',
        v_actor
    );

    RETURN jsonb_build_object(
        'success', true,
        'function', to_jsonb(v_new_row)
    );
END;
$function$;

REVOKE ALL ON FUNCTION public.manage_manual_member_function_create(INTEGER, VARCHAR, DATE, DATE, TEXT, VARCHAR) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.manage_manual_member_function_create(INTEGER, VARCHAR, DATE, DATE, TEXT, VARCHAR) TO authenticated, service_role;

-- ==============================================================================
-- 4. Atomare RPC: Manuelle Vereinsfunktion beenden (+ Audit-Eintrag)
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.manage_manual_member_function_close(
    p_function_id UUID,
    p_exit_date DATE,
    p_remark TEXT DEFAULT NULL,
    p_actor VARCHAR DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $function$
DECLARE
    v_fn public.member_functions%ROWTYPE;
    v_updated_row public.member_functions%ROWTYPE;
    v_member_name VARCHAR;
    v_remark TEXT := NULLIF(TRIM(COALESCE(p_remark, '')), '');
    v_actor VARCHAR;
    v_new_remark TEXT;
BEGIN
    -- RBAC / Authentifizierungs-Check
    IF auth.uid() IS NULL THEN
        IF COALESCE(current_setting('role', true), '') != 'service_role'
           AND NOT (
               session_user IN ('postgres', 'supabase_admin')
               AND COALESCE(current_setting('role', true), '') IN ('', 'none', 'postgres', 'supabase_admin')
           ) THEN
            RAISE EXCEPTION 'Nicht authentifiziert: Diese Aktion erfordert eine gültige Anmeldung.' USING ERRCODE = '42501';
        END IF;
    ELSIF NOT (public.rbac_allows(ARRAY['members.manage']) OR auth.has_role('admin')) THEN
        RAISE EXCEPTION 'Keine Berechtigung zum Beenden manueller Vereinsfunktionen (members.manage erforderlich).' USING ERRCODE = '42501';
    END IF;

    IF p_function_id IS NULL THEN
        RAISE EXCEPTION 'Funktions-ID fehlt.' USING ERRCODE = '22023';
    END IF;
    IF p_exit_date IS NULL THEN
        RAISE EXCEPTION 'Bitte gib ein Austrittsdatum an.' USING ERRCODE = '22023';
    END IF;

    SELECT * INTO v_fn
      FROM public.member_functions
     WHERE id = p_function_id
     FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Vereinsfunktion wurde nicht gefunden.' USING ERRCODE = 'P0002';
    END IF;

    IF LOWER(TRIM(COALESCE(v_fn.import_quelle, ''))) <> 'manual' THEN
        RAISE EXCEPTION 'Nur manuell erfasste Vereinsfunktionen können hier beendet werden (SSV-Funktionen werden über den Verbandsimport gepflegt).' USING ERRCODE = '42501';
    END IF;

    IF v_fn.official_function_exit_date IS NOT NULL THEN
        RAISE EXCEPTION 'Diese Funktion wurde bereits am % beendet und darf nicht überschrieben werden.', to_char(v_fn.official_function_exit_date, 'DD.MM.YYYY') USING ERRCODE = '22023';
    END IF;

    IF v_fn.official_function_entry_date IS NOT NULL AND p_exit_date < v_fn.official_function_entry_date THEN
        RAISE EXCEPTION 'Das Austrittsdatum (%) darf nicht vor dem Eintrittsdatum (%) liegen.', p_exit_date, v_fn.official_function_entry_date USING ERRCODE = '22007';
    END IF;

    SELECT TRIM(COALESCE(first_name, '') || ' ' || COALESCE(last_name, ''))
      INTO v_member_name
      FROM public.members
     WHERE person_number = v_fn.person_number;

    v_actor := COALESCE(NULLIF(TRIM(COALESCE(p_actor, '')), ''), 'Vorstand');
    v_new_remark := CASE
        WHEN v_remark IS NULL THEN v_fn.official_function_remark
        WHEN NULLIF(TRIM(COALESCE(v_fn.official_function_remark, '')), '') IS NULL THEN v_remark
        ELSE v_fn.official_function_remark || ' | ' || v_remark
    END;

    UPDATE public.member_functions SET
        official_function_exit_date = p_exit_date,
        official_function_remark = v_new_remark,
        last_updated = now(),
        updated_at = now()
    WHERE id = p_function_id
    RETURNING * INTO v_updated_row;

    INSERT INTO public.member_history (
        person_number, name, datum, ereignistyp, alterwert, neuerwert,
        periodstart, periodend, source, erfasstvon
    ) VALUES (
        v_fn.person_number,
        COALESCE(v_member_name, ''),
        CURRENT_DATE,
        'FUNKTION_MANUELL_BEENDET',
        v_fn.official_function_category || ' (aktiv'
            || CASE WHEN v_fn.official_function_entry_date IS NOT NULL THEN ' seit ' || to_char(v_fn.official_function_entry_date, 'DD.MM.YYYY') ELSE '' END
            || ')',
        v_fn.official_function_category || ' (beendet am ' || to_char(p_exit_date, 'DD.MM.YYYY') || ')'
            || CASE WHEN v_remark IS NOT NULL THEN ' – ' || v_remark ELSE '' END,
        CASE WHEN v_fn.official_function_entry_date IS NOT NULL THEN v_fn.official_function_entry_date::TEXT ELSE NULL END,
        p_exit_date::TEXT,
        'Manuell',
        v_actor
    );

    RETURN jsonb_build_object(
        'success', true,
        'function', to_jsonb(v_updated_row)
    );
END;
$function$;

REVOKE ALL ON FUNCTION public.manage_manual_member_function_close(UUID, DATE, TEXT, VARCHAR) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.manage_manual_member_function_close(UUID, DATE, TEXT, VARCHAR) TO authenticated, service_role;

-- ==============================================================================
-- 5. Atomare RPC: Manuelle Vereinsfunktion löschen (+ unveränderlicher Audit-Eintrag)
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.manage_manual_member_function_delete(
    p_function_id UUID,
    p_reason TEXT DEFAULT NULL,
    p_actor VARCHAR DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $function$
DECLARE
    v_fn public.member_functions%ROWTYPE;
    v_member_name VARCHAR;
    v_reason TEXT := COALESCE(NULLIF(TRIM(COALESCE(p_reason, '')), ''), 'Gelöscht');
    v_actor VARCHAR;
BEGIN
    -- RBAC / Authentifizierungs-Check
    IF auth.uid() IS NULL THEN
        IF COALESCE(current_setting('role', true), '') != 'service_role'
           AND NOT (
               session_user IN ('postgres', 'supabase_admin')
               AND COALESCE(current_setting('role', true), '') IN ('', 'none', 'postgres', 'supabase_admin')
           ) THEN
            RAISE EXCEPTION 'Nicht authentifiziert: Diese Aktion erfordert eine gültige Anmeldung.' USING ERRCODE = '42501';
        END IF;
    ELSIF NOT (public.rbac_allows(ARRAY['members.manage']) OR auth.has_role('admin')) THEN
        RAISE EXCEPTION 'Keine Berechtigung zum Löschen manueller Vereinsfunktionen (members.manage erforderlich).' USING ERRCODE = '42501';
    END IF;

    IF p_function_id IS NULL THEN
        RAISE EXCEPTION 'Funktions-ID fehlt.' USING ERRCODE = '22023';
    END IF;

    SELECT * INTO v_fn
      FROM public.member_functions
     WHERE id = p_function_id
     FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Vereinsfunktion wurde nicht gefunden.' USING ERRCODE = 'P0002';
    END IF;

    IF LOWER(TRIM(COALESCE(v_fn.import_quelle, ''))) <> 'manual' THEN
        RAISE EXCEPTION 'Nur manuell erfasste Vereinsfunktionen können gelöscht werden (SSV-Funktionen werden über den Verbandsimport gepflegt).' USING ERRCODE = '42501';
    END IF;

    SELECT TRIM(COALESCE(first_name, '') || ' ' || COALESCE(last_name, ''))
      INTO v_member_name
      FROM public.members
     WHERE person_number = v_fn.person_number;

    v_actor := COALESCE(NULLIF(TRIM(COALESCE(p_actor, '')), ''), 'Vorstand');

    INSERT INTO public.member_history (
        person_number, name, datum, ereignistyp, alterwert, neuerwert,
        periodstart, periodend, source, erfasstvon
    ) VALUES (
        v_fn.person_number,
        COALESCE(v_member_name, ''),
        CURRENT_DATE,
        'FUNKTION_MANUELL_GELOESCHT',
        v_fn.official_function_category
            || CASE WHEN v_fn.official_function_entry_date IS NOT NULL THEN ' (ab ' || to_char(v_fn.official_function_entry_date, 'DD.MM.YYYY') ELSE '' END
            || CASE WHEN v_fn.official_function_exit_date IS NOT NULL THEN ' bis ' || to_char(v_fn.official_function_exit_date, 'DD.MM.YYYY') ELSE '' END
            || CASE WHEN v_fn.official_function_entry_date IS NOT NULL THEN ')' ELSE '' END
            || CASE WHEN NULLIF(TRIM(COALESCE(v_fn.official_function_remark, '')), '') IS NOT NULL THEN ' – ' || v_fn.official_function_remark ELSE '' END,
        'Gelöscht: ' || v_reason,
        CASE WHEN v_fn.official_function_entry_date IS NOT NULL THEN v_fn.official_function_entry_date::TEXT ELSE NULL END,
        CASE WHEN v_fn.official_function_exit_date IS NOT NULL THEN v_fn.official_function_exit_date::TEXT ELSE NULL END,
        'Manuell',
        v_actor
    );

    DELETE FROM public.member_functions WHERE id = p_function_id;

    RETURN jsonb_build_object(
        'success', true,
        'deleted_id', p_function_id
    );
END;
$function$;

REVOKE ALL ON FUNCTION public.manage_manual_member_function_delete(UUID, TEXT, VARCHAR) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.manage_manual_member_function_delete(UUID, TEXT, VARCHAR) TO authenticated, service_role;
