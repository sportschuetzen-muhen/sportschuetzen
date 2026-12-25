-- Migration 174: SSV-Integration von "Anlagewart / Verwalter" & "Hausmeister" auf RA002 (Option 1)
-- Option 1: Anlagewart / Verwalter und Hausmeister erhalten automatisch RA002 (-CHF 300.00),
--           keinen eigenen Vorstandsrabatt RA001 und erscheinen nicht separat als Vorstand auf der Homepage.
--           (Mitglieder mit zusaetzlichem Vorstandsamt wie Schuetzenmeister behalten RA001 + Homepage.)
--           Explizite Jahreseintraege in member_participations (RA002 = 1/0) haben Vorrang.

-- 0. Bestehende Eintraege (z. B. Anlagewart / Verwalter) auf RA002 umstellen
UPDATE public.member_functions
   SET rabattkategorie = 'RA002',
       show_on_website = false,
       updated_at = now()
 WHERE official_function_category ILIKE '%anlagewart%'
    OR official_function_category ILIKE '%hausmeister%';
-- 1. SSV-Import-RPC: Revisor explizit vor use_on_board_and_functionary_report ausschliessen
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

            IF v_fn_cat ILIKE '%revisor%' THEN
                v_fn_rabatt := NULL;
            ELSIF v_fn_cat ILIKE '%hausmeister%' OR v_fn_cat ILIKE '%anlagewart%' THEN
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
                import_quelle, show_on_website, last_updated, updated_at
            ) VALUES (
                v_fn_pn,
                v_fn_cat,
                v_item->>'official_function_remark',
                v_fn_entry,
                v_fn_exit,
                COALESCE((v_item->>'use_on_board_and_functionary_report')::BOOLEAN, false),
                v_fn_rabatt,
                COALESCE(NULLIF(TRIM(v_item->>'import_quelle'), ''), 'SSV-Import'),
                CASE WHEN v_fn_cat ILIKE '%revisor%' OR v_fn_cat ILIKE '%hausmeister%' OR v_fn_cat ILIKE '%anlagewart%' THEN false ELSE true END,
                now(), now()
            )
            ON CONFLICT (person_number, official_function_category, COALESCE(official_function_entry_date, '1900-01-01'::DATE))
            DO UPDATE SET
                official_function_remark = EXCLUDED.official_function_remark,
                official_function_exit_date = EXCLUDED.official_function_exit_date,
                use_on_board_and_functionary_report = EXCLUDED.use_on_board_and_functionary_report,
                rabattkategorie = CASE WHEN v_fn_cat ILIKE '%revisor%' THEN NULL WHEN v_fn_cat ILIKE '%hausmeister%' OR v_fn_cat ILIKE '%anlagewart%' THEN 'RA002' ELSE COALESCE(v_fn_rabatt, public.member_functions.rabattkategorie) END,
                show_on_website = CASE WHEN v_fn_cat ILIKE '%revisor%' OR v_fn_cat ILIKE '%hausmeister%' OR v_fn_cat ILIKE '%anlagewart%' THEN false ELSE public.member_functions.show_on_website END,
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
  AND mf.official_function_category::text NOT ILIKE '%revisor%'
  AND mf.official_function_category::text NOT ILIKE '%hausmeister%'
  AND mf.official_function_category::text NOT ILIKE '%anlagewart%'
  AND COALESCE(mf.rabattkategorie::text, '') <> 'RA002'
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

-- 4. Beitragsberechnung: Revisor vom Vorstandsrabatt RA001 ausschliessen
CREATE OR REPLACE FUNCTION public.calculate_member_contributions(p_year integer DEFAULT (EXTRACT(year FROM CURRENT_DATE))::integer, p_target_pns text[] DEFAULT NULL::text[])
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth', 'pg_temp'
AS $function$
DECLARE
    v_created_count INTEGER := 0;
    v_skipped_locked INTEGER := 0;
    v_member RECORD;
    v_header_id VARCHAR(50);
    v_age INTEGER;
    v_is_junior BOOLEAN;
    v_is_honorary BOOLEAN;
    v_is_passive BOOLEAN;
    v_is_intern BOOLEAN;
    v_jb_key VARCHAR(50);
    v_has_g50 BOOLEAN;
    v_has_g10 BOOLEAN;
    v_g50_is_b BOOLEAN;
    v_charge_ge BOOLEAN;
    v_ge_override RECORD;
    v_own_lic_charged BOOLEAN;
    v_foreign_lic_charged BOOLEAN;
    v_lic RECORD;
    v_part RECORD;
    v_geb RECORD;
    v_group_win RECORD;
    v_subsidy RECORD;
    v_has_ra001 BOOLEAN;
    v_has_ra002 BOOLEAN;
    v_ra002_override INTEGER;
    v_pos_nr INTEGER;
    v_total NUMERIC(10,2);
    v_existing_status VARCHAR(30);
    v_existing_inv_id VARCHAR(50);
    v_existing_pay_date DATE;
    v_existing_pay_method VARCHAR(50);
    v_existing_doc_ref VARCHAR(100);
    v_existing_created_at TIMESTAMPTZ;
    v_base_fee_amt NUMERIC(10,2);
    v_effective_discount NUMERIC(10,2);
BEGIN
    -- RBAC / Authentifizierungs-Check
    IF auth.uid() IS NULL THEN
        IF COALESCE(current_setting('role', true), '') <> 'service_role'
           AND session_user NOT IN ('postgres', 'supabase_admin') THEN
            RAISE EXCEPTION 'Nicht authentifiziert: Beitragsberechnung erfordert eine gültige Anmeldung.' USING ERRCODE = '42501';
        END IF;
    ELSIF NOT (public.rbac_allows(ARRAY['jahresbeitrag.manage']) OR auth.has_role('admin')) THEN
        RAISE EXCEPTION 'Keine Berechtigung für die Beitragsberechnung (jahresbeitrag.manage erforderlich).' USING ERRCODE = '42501';
    END IF;

    -- 1. Nicht mehr beitragspflichtige & ungesperrte Ziel-Einträge bereinigen (Voll- und Teillauf)
    DELETE FROM public.contributions_positions cp
    WHERE cp.year = p_year
      AND (
          p_target_pns IS NULL
          OR cardinality(p_target_pns) = 0
          OR cp.person_number = ANY(p_target_pns)
      )
      AND NOT EXISTS (
          SELECT 1 FROM public.members m
          WHERE m.person_number::text = cp.person_number
            AND m.deceased IS NOT TRUE
            AND (m.is_active IS TRUE OR m.is_passive IS TRUE OR m.is_honorary IS TRUE)
      )
      AND NOT EXISTS (
          SELECT 1 FROM public.contributions_header ch
          WHERE ch.year = p_year
            AND ch.person_number = cp.person_number
            AND (
                ch.status IN ('versendet', 'gesendet', 'bezahlt', 'teilbezahlt')
                OR EXISTS (
                    SELECT 1 FROM public.invoices i
                    WHERE (i.id = ch.invoice_id OR (i.source_module = 'jahresbeitrag' AND i.source_id = ch.id))
                      AND i.status <> 'storniert'
                      AND (
                          i.mail_status IN ('versendet', 'gesendet')
                          OR i.send_date IS NOT NULL
                          OR i.status IN ('bezahlt', 'teilbezahlt')
                          OR EXISTS (SELECT 1 FROM public.invoice_payments ip WHERE ip.invoice_id = i.id)
                      )
                )
            )
      );

    DELETE FROM public.contributions_header ch
    WHERE ch.year = p_year
      AND (
          p_target_pns IS NULL
          OR cardinality(p_target_pns) = 0
          OR ch.person_number = ANY(p_target_pns)
      )
      AND ch.status NOT IN ('versendet', 'gesendet', 'bezahlt', 'teilbezahlt')
      AND NOT EXISTS (
          SELECT 1 FROM public.invoices i
          WHERE (i.id = ch.invoice_id OR (i.source_module = 'jahresbeitrag' AND i.source_id = ch.id))
            AND i.status <> 'storniert'
            AND (
                i.mail_status IN ('versendet', 'gesendet')
                OR i.send_date IS NOT NULL
                OR i.status IN ('bezahlt', 'teilbezahlt')
                OR EXISTS (SELECT 1 FROM public.invoice_payments ip WHERE ip.invoice_id = i.id)
            )
      )
      AND NOT EXISTS (
          SELECT 1 FROM public.members m
          WHERE m.person_number::text = ch.person_number
            AND m.deceased IS NOT TRUE
            AND (m.is_active IS TRUE OR m.is_passive IS TRUE OR m.is_honorary IS TRUE)
      );

    -- Zählen, wie viele Mitglieder im Scope wegen Revisionssperre übersprungen werden müssen
    SELECT COUNT(*) INTO v_skipped_locked
    FROM public.contributions_header ch
    WHERE ch.year = p_year
      AND (
          p_target_pns IS NULL
          OR cardinality(p_target_pns) = 0
          OR ch.person_number = ANY(p_target_pns)
      )
      AND (
          ch.status IN ('versendet', 'gesendet', 'bezahlt', 'teilbezahlt')
          OR EXISTS (
              SELECT 1 FROM public.invoices i
              WHERE (i.id = ch.invoice_id OR (i.source_module = 'jahresbeitrag' AND i.source_id = ch.id))
                AND i.status <> 'storniert'
                AND (
                    i.mail_status IN ('versendet', 'gesendet')
                    OR i.send_date IS NOT NULL
                    OR i.status IN ('bezahlt', 'teilbezahlt')
                    OR EXISTS (SELECT 1 FROM public.invoice_payments ip WHERE ip.invoice_id = i.id)
                )
          )
      );

    -- 2. Temporäre Tabellen für Positionen & Jugendförderung vorbereiten
    CREATE TEMPORARY TABLE IF NOT EXISTS temp_contrib_pos (
        pos_nr INTEGER,
        beschreibung VARCHAR(255),
        betrag NUMERIC(10,2),
        typ VARCHAR(20),
        source_field VARCHAR(50),
        konto VARCHAR(20),
        kategorie VARCHAR(50)
    ) ON COMMIT DROP;

    CREATE TEMPORARY TABLE IF NOT EXISTS temp_youth_subsidies (
        konto VARCHAR(20) PRIMARY KEY,
        betrag NUMERIC(10,2)
    ) ON COMMIT DROP;

    -- 3. Schleife über alle beitragspflichtigen & nicht revisionsgesperrten Mitglieder
    FOR v_member IN
        SELECT m.*
        FROM public.members m
        WHERE m.deceased IS NOT TRUE
          AND (m.is_active IS TRUE OR m.is_passive IS TRUE OR m.is_honorary IS TRUE)
          AND (
              p_target_pns IS NULL
              OR cardinality(p_target_pns) = 0
              OR m.person_number::text = ANY(p_target_pns)
          )
          AND NOT EXISTS (
              SELECT 1 FROM public.contributions_header ch
              WHERE ch.person_number = m.person_number::text
                AND ch.year = p_year
                AND (
                    ch.status IN ('versendet', 'gesendet', 'bezahlt', 'teilbezahlt')
                    OR EXISTS (
                        SELECT 1 FROM public.invoices i
                        WHERE (i.id = ch.invoice_id OR (i.source_module = 'jahresbeitrag' AND i.source_id = ch.id))
                          AND i.status <> 'storniert'
                          AND (
                              i.mail_status IN ('versendet', 'gesendet')
                              OR i.send_date IS NOT NULL
                              OR i.status IN ('bezahlt', 'teilbezahlt')
                              OR EXISTS (SELECT 1 FROM public.invoice_payments ip WHERE ip.invoice_id = i.id)
                          )
                    )
                )
          )
        ORDER BY m.last_name, m.first_name
    LOOP
        TRUNCATE TABLE temp_contrib_pos;
        TRUNCATE TABLE temp_youth_subsidies;
        v_pos_nr := 1;
        v_has_ra001 := false;
        v_has_ra002 := false;
        v_base_fee_amt := 0.00;
        v_header_id := 'CH-' || p_year || '-' || v_member.person_number::text;

        -- Alter & Status bestimmen (Bezugsjahr p_year)
        v_age := CASE
            WHEN v_member.birth_date IS NOT NULL THEN
                p_year - EXTRACT(YEAR FROM v_member.birth_date)::INTEGER
            ELSE 30
        END;
        v_is_junior := (v_age > 0 AND v_age <= 20);
        v_is_honorary := (v_member.is_honorary IS TRUE);
        v_is_passive := (v_member.is_passive IS TRUE);
        v_is_intern := (v_member.organization_name ILIKE '%intern%' OR v_member.organization_number = 'INTERN' OR v_member.person_number::text LIKE 'INT-%');

        -- Lizenzen prüfen (G50 / G10 inkl. Liegend / Auflage)
        v_has_g50 := false;
        v_has_g10 := false;
        v_g50_is_b := false;

        SELECT
            COALESCE(bool_or(membership_category ILIKE '%g50%' OR membership_category ILIKE '%gewehr 50%' OR membership_category ILIKE '%50m%'), false),
            COALESCE(bool_or(membership_category ILIKE '%g10%' OR membership_category ILIKE '%luftgewehr%' OR membership_category ILIKE '%10m%'), false),
            COALESCE(bool_or(
                (membership_category ILIKE '%g50%' OR membership_category ILIKE '%gewehr 50%' OR membership_category ILIKE '%50m%') AND
                (membership_category ILIKE '%aktiv-b%' OR membership_category ILIKE '%aktiv b%' OR membership_category ILIKE '%status b%' OR UPPER(COALESCE(license_category, '')) = 'B')
            ), false)
        INTO v_has_g50, v_has_g10, v_g50_is_b
        FROM public.member_licenses
        WHERE person_number = v_member.person_number AND is_active IS TRUE AND exit_date IS NULL;

        -- --- SCHRITT 1: Jahresbeitrag Hauptposition ermitteln ---
        IF v_is_honorary THEN
            v_jb_key := 'JB004'; -- Ehrenmitglied (direkt CHF 0.00)
        ELSIF v_is_passive THEN
            v_jb_key := 'JB005'; -- Passivmitglied
        ELSIF v_is_intern AND v_is_junior THEN
            v_jb_key := 'JB006'; -- Schüler intern
        ELSIF v_is_junior THEN
            v_jb_key := 'JB007'; -- Junior (U20 bis U17)
        ELSE
            IF v_has_g50 IS TRUE THEN
                IF v_g50_is_b IS TRUE THEN
                    v_jb_key := 'JB002'; -- Aktiv B G50m (inkl. Liegend / Auflage)
                ELSE
                    v_jb_key := 'JB001'; -- Aktiv A G50m (inkl. Liegend / Auflage)
                END IF;
            ELSIF v_has_g10 IS TRUE THEN
                v_jb_key := 'JB003'; -- Aktiv nur 10m (A oder B, inkl. Liegend / Auflage)
            ELSE
                v_jb_key := 'JB005'; -- Fallback ohne aktive Schiesslizenz: Passivmitglied
            END IF;
        END IF;

        -- Jahresbeitrag Position einfügen
        SELECT * INTO v_geb FROM public.gebuehren_config WHERE key = v_jb_key;
        IF FOUND THEN
            v_base_fee_amt := v_geb.betrag;
            INSERT INTO temp_contrib_pos VALUES (
                v_pos_nr,
                COALESCE(v_geb.bezeichnung_frontend, v_geb.bezeichnung, v_jb_key),
                v_geb.betrag,
                'Debit',
                v_jb_key,
                COALESCE(v_geb.konto_haben, '3410'),
                v_geb.kategorie
            );
            v_pos_nr := v_pos_nr + 1;
        END IF;

        -- Fallback-Schutz: Falls JB004 manuell > 0 konfiguriert oder historisch ein anderer Grundbeitrag aktiv war
        IF v_is_honorary AND v_jb_key <> 'JB004' AND v_base_fee_amt > 0 THEN
            SELECT * INTO v_geb FROM public.gebuehren_config WHERE key = 'RA003';
            IF FOUND THEN
                v_effective_discount := LEAST(v_base_fee_amt, ABS(v_geb.betrag));
                IF v_effective_discount > 0 THEN
                    INSERT INTO temp_contrib_pos VALUES (
                        v_pos_nr,
                        COALESCE(v_geb.bezeichnung_frontend, v_geb.bezeichnung, 'Ehrenmitgliedschaft'),
                        -v_effective_discount,
                        'Credit',
                        'RA003',
                        COALESCE(v_geb.konto_haben, '3410'),
                        COALESCE(v_geb.kategorie, 'Rabatt')
                    );
                    v_pos_nr := v_pos_nr + 1;
                END IF;
            END IF;
        END IF;

        -- --- SCHRITT 2: Lizenzen abrechnen (Deduplizierung für eigene & fremde Lizenzen) ---
        -- Eigener Verein (Sportschützen Muhen): SSV-Vereinsnummer '1.19.0.01.029'
        v_own_lic_charged := false;
        v_foreign_lic_charged := false;

        FOR v_lic IN
            SELECT *
            FROM public.member_licenses
            WHERE person_number = v_member.person_number AND is_active IS TRUE AND exit_date IS NULL
            ORDER BY CASE
                WHEN TRIM(COALESCE(license_invoicing_club_number, '')) = '1.19.0.01.029'
                     OR license_invoicing_club_name ILIKE '%muhen%' THEN 0
                ELSE 1
            END
        LOOP
            IF TRIM(COALESCE(v_lic.license_invoicing_club_number, '')) = '1.19.0.01.029'
               OR v_lic.license_invoicing_club_name ILIKE '%muhen%' THEN
                IF NOT v_own_lic_charged THEN
                    IF v_is_junior THEN
                        v_jb_key := 'LI002'; -- Lizenz Junior
                    ELSE
                        v_jb_key := 'LI001'; -- Lizenz Normal
                    END IF;

                    SELECT * INTO v_geb FROM public.gebuehren_config WHERE key = v_jb_key;
                    IF FOUND THEN
                        INSERT INTO temp_contrib_pos VALUES (
                            v_pos_nr,
                            COALESCE(v_geb.bezeichnung_frontend, v_geb.bezeichnung, 'Lizenz eigener Verein'),
                            v_geb.betrag,
                            'Debit',
                            v_jb_key,
                            COALESCE(v_geb.konto_haben, '3411'),
                            v_geb.kategorie
                        );
                        v_pos_nr := v_pos_nr + 1;
                    END IF;
                    v_own_lic_charged := true;
                END IF;
            ELSE
                -- Fremdlizenz: Höchstens 1x abrechnen, sofern nicht bereits eigene Lizenz verrechnet
                IF NOT v_foreign_lic_charged AND NOT v_own_lic_charged THEN
                    SELECT * INTO v_geb FROM public.gebuehren_config WHERE key = 'LI003';
                    IF FOUND THEN
                        INSERT INTO temp_contrib_pos VALUES (
                            v_pos_nr,
                            COALESCE(v_geb.bezeichnung_frontend, v_geb.bezeichnung, 'Lizenz anderer Verein') || ' (' || COALESCE(v_lic.license_invoicing_club_name, 'Fremdverein') || ')',
                            COALESCE(v_geb.betrag, 0.00),
                            'Debit',
                            'LI003',
                            COALESCE(v_geb.konto_haben, '3411'),
                            v_geb.kategorie
                        );
                        v_pos_nr := v_pos_nr + 1;
                    END IF;
                    v_foreign_lic_charged := true;
                END IF;
            END IF;
        END LOOP;

        -- --- SCHRITT 3: Schützenhaus Infrastrukturbeitrag (GE001) ---
        SELECT teilgenommen INTO v_ge_override
        FROM public.member_participations
        WHERE person_number = v_member.person_number::text
          AND year = p_year
          AND event_key = 'GE001';

        IF FOUND THEN
            v_charge_ge := (v_ge_override.teilgenommen = 1);
        ELSE
            v_charge_ge := (NOT v_is_junior AND v_has_g50 AND NOT v_is_passive);
        END IF;

        IF v_charge_ge THEN
            SELECT * INTO v_geb FROM public.gebuehren_config WHERE key = 'GE001';
            IF FOUND THEN
                INSERT INTO temp_contrib_pos VALUES (
                    v_pos_nr,
                    COALESCE(v_geb.bezeichnung_frontend, v_geb.bezeichnung, 'Schützenhaus Infrastrukturbeitrag'),
                    v_geb.betrag,
                    'Debit',
                    'GE001',
                    COALESCE(v_geb.konto_haben, '3413'),
                    v_geb.kategorie
                );
                v_pos_nr := v_pos_nr + 1;
            END IF;
        END IF;

        -- --- SCHRITT 4: Wettkämpfe, Turniere & Variable Zusatzpositionen (member_participations) ---
        FOR v_part IN
            SELECT p.*, g.betrag AS geb_betrag, g.bezeichnung_frontend AS geb_bezeichnung,
                   g.bezeichnung AS geb_bezeichnung_full,
                   g.konto_haben, g.kategorie AS geb_kategorie, g.ui_typ
            FROM public.member_participations p
            JOIN public.gebuehren_config g ON g.key = p.event_key
            WHERE p.person_number = v_member.person_number::text
              AND p.year = p_year
              AND p.teilgenommen > 0
              AND p.event_key NOT IN ('GE001', 'RA001', 'RA002', 'RA003')
            ORDER BY g.sort_order, p.event_key
        LOOP
            DECLARE
                v_part_betrag NUMERIC(10,2);
                v_part_desc VARCHAR(255);
                v_part_konto VARCHAR(20);
                v_existing_var_betrag NUMERIC(10,2);
                v_existing_var_desc VARCHAR(255);
                v_existing_var_konto VARCHAR(20);
                v_is_variable BOOLEAN;
            BEGIN
                v_part_konto := COALESCE(v_part.konto_haben, '1300');
                v_is_variable := (v_part.ui_typ = 'amount' OR v_part.geb_kategorie ILIKE 'variabel' OR v_part.event_key LIKE 'Z%');

                IF v_part.ui_typ = 'counter' OR v_part.event_key = 'KK008' THEN
                    v_part_betrag := v_part.geb_betrag * v_part.teilgenommen;
                    v_part_desc := COALESCE(v_part.geb_bezeichnung, v_part.geb_bezeichnung_full, v_part.event_key) || ' (' || v_part.teilgenommen || ' Stich' || CASE WHEN v_part.teilgenommen > 1 THEN 'e' ELSE '' END || ')';
                ELSIF v_is_variable THEN
                    SELECT cp.betrag, cp.beschreibung, cp.konto
                    INTO v_existing_var_betrag, v_existing_var_desc, v_existing_var_konto
                    FROM public.contributions_positions cp
                    WHERE (cp.header_id = v_header_id OR (cp.year = p_year AND cp.person_number = v_member.person_number::text))
                      AND cp.source_field = v_part.event_key
                    ORDER BY (CASE WHEN cp.betrag <> v_part.geb_betrag THEN 0 ELSE 1 END), cp.position_nr DESC
                    LIMIT 1;

                    v_part_betrag := COALESCE(v_existing_var_betrag, v_part.geb_betrag);
                    v_part_desc := COALESCE(
                        NULLIF(TRIM(v_existing_var_desc), ''),
                        NULLIF(TRIM(v_part.geb_bezeichnung), ''),
                        NULLIF(TRIM(v_part.geb_bezeichnung_full), ''),
                        v_part.event_key
                    );
                    v_part_konto := COALESCE(NULLIF(TRIM(v_existing_var_konto), ''), v_part.konto_haben, '1300');
                ELSE
                    v_part_betrag := v_part.geb_betrag;
                    v_part_desc := COALESCE(v_part.geb_bezeichnung, v_part.geb_bezeichnung_full, v_part.event_key);
                END IF;

                IF NOT (v_is_variable AND COALESCE(v_part_betrag, 0) = 0) THEN
                    INSERT INTO temp_contrib_pos VALUES (
                        v_pos_nr,
                        v_part_desc,
                        v_part_betrag,
                        CASE WHEN v_part_betrag < 0 THEN 'Credit' ELSE 'Debit' END,
                        v_part.event_key,
                        v_part_konto,
                        v_part.geb_kategorie
                    );
                    v_pos_nr := v_pos_nr + 1;

                    -- Option A: Automatische Kostenübernahme für Junioren bei allen Wettkämpfen (KK & LG), gruppiert pro Konto
                    IF v_is_junior AND v_part_betrag > 0 AND (
                        v_part.geb_kategorie ILIKE '%kostenübernahme%'
                        OR v_part.geb_kategorie ILIKE '%kostenuebernahme%'
                        OR v_part.geb_kategorie ILIKE '%kleinkaliber%'
                        OR v_part.geb_kategorie ILIKE '%luftgewehr%'
                        OR v_part.geb_kategorie ILIKE '%wettkampf%'
                        OR v_part.geb_kategorie ILIKE '%schiessgeld%'
                        OR v_part.event_key LIKE 'KK%'
                        OR v_part.event_key LIKE 'LG%'
                    ) THEN
                        INSERT INTO temp_youth_subsidies (konto, betrag)
                        VALUES (COALESCE(NULLIF(TRIM(v_part.konto_haben), ''), '3420'), v_part_betrag)
                        ON CONFLICT (konto) DO UPDATE
                        SET betrag = temp_youth_subsidies.betrag + EXCLUDED.betrag;
                    END IF;
                END IF;
            END;
        END LOOP;

        -- --- SCHRITT 5: Rabatte (RA001 Vorstand, RA002 Hausmeister, Jugendförderung) ---
        IF NOT v_is_honorary THEN
            SELECT EXISTS (
                SELECT 1 FROM public.member_functions mf
                WHERE mf.person_number = v_member.person_number
                  AND (mf.official_function_exit_date IS NULL OR mf.official_function_exit_date >= (p_year::TEXT || '-01-01')::DATE)
                  AND mf.official_function_category NOT ILIKE '%revisor%'
                  AND mf.official_function_category NOT ILIKE '%hausmeister%'
                  AND mf.official_function_category NOT ILIKE '%anlagewart%'
                  AND COALESCE(mf.rabattkategorie, '') <> 'RA002'
                  AND (mf.rabattkategorie = 'RA001' OR mf.use_on_board_and_functionary_report IS TRUE OR mf.official_function_category ILIKE '%vorstand%')
            ) INTO v_has_ra001;

            IF v_has_ra001 THEN
                SELECT * INTO v_geb FROM public.gebuehren_config WHERE key = 'RA001';
                IF FOUND THEN
                    INSERT INTO temp_contrib_pos VALUES (
                        v_pos_nr,
                        COALESCE(v_geb.bezeichnung_frontend, v_geb.bezeichnung, 'Vorstandsrabatt'),
                        -ABS(v_geb.betrag),
                        'Credit',
                        'RA001',
                        COALESCE(v_geb.konto_haben, '3410'),
                        v_geb.kategorie
                    );
                    v_pos_nr := v_pos_nr + 1;
                END IF;
            END IF;
        END IF;

        -- B. Hausmeister / Anlagewart (RA002)
        -- Prioritaet 1: Expliziter Jahreseintrag in member_participations (1 = aktiv, 0 = bewusst deaktiviert)
        -- Prioritaet 2 (Standard neues Jahr): Automatisch aus public.member_functions (RA002 / Anlagewart / Hausmeister)
        SELECT mp.teilgenommen
          INTO v_ra002_override
          FROM public.member_participations mp
         WHERE mp.person_number = v_member.person_number::text
           AND mp.year = p_year
           AND mp.event_key = 'RA002'
         LIMIT 1;

        IF FOUND THEN
            v_has_ra002 := COALESCE(v_ra002_override, 0) > 0;
        ELSE
            SELECT EXISTS (
                SELECT 1 FROM public.member_functions mf
                 WHERE mf.person_number = v_member.person_number
                   AND (mf.official_function_entry_date IS NULL OR mf.official_function_entry_date <= (p_year::TEXT || '-12-31')::DATE)
                   AND (mf.official_function_exit_date IS NULL OR mf.official_function_exit_date >= (p_year::TEXT || '-01-01')::DATE)
                   AND (
                       mf.rabattkategorie = 'RA002'
                       OR mf.official_function_category ILIKE '%anlagewart%'
                       OR mf.official_function_category ILIKE '%hausmeister%'
                   )
            ) INTO v_has_ra002;
        END IF;

        IF v_has_ra002 THEN
            SELECT * INTO v_geb FROM public.gebuehren_config WHERE key = 'RA002';
            IF FOUND THEN
                INSERT INTO temp_contrib_pos VALUES (
                    v_pos_nr,
                    COALESCE(v_geb.bezeichnung_frontend, v_geb.bezeichnung, 'Gutschrift Unterhalt Anlage (Hausmeister)'),
                    -ABS(v_geb.betrag),
                    'Credit',
                    'RA002',
                    COALESCE(v_geb.konto_haben, '6002'),
                    v_geb.kategorie
                );
                v_pos_nr := v_pos_nr + 1;
            END IF;
        END IF;

        -- C. Kostenübernahme Jugend / Verein (Option A, gruppiert nach Ertragskonto)
        IF v_is_junior THEN
            FOR v_subsidy IN
                SELECT konto, betrag
                FROM temp_youth_subsidies
                WHERE betrag > 0
                ORDER BY konto
            LOOP
                INSERT INTO temp_contrib_pos VALUES (
                    v_pos_nr,
                    'Kostenübernahme Verein (Nachwuchsförderung)',
                    -v_subsidy.betrag,
                    'Credit',
                    'KOSTENUEBERNAHME_JUGEND',
                    v_subsidy.konto,
                    'Rabatt'
                );
                v_pos_nr := v_pos_nr + 1;
            END LOOP;
        END IF;

        -- --- SCHRITT 5d: Schützengewinne auswärtige Schiessen (Konto 1301) ---
        FOR v_group_win IN
            SELECT
                gcm.id AS gcm_id,
                gcm.betrag AS win_betrag,
                gcm.anteil_gruppe,
                gcm.anteil_einzel,
                gcm.stich_name,
                gc.gruppe_name,
                gc.anlass_name,
                COALESCE(gc.anlass_typ, 'gruppe') AS anlass_typ
            FROM public.group_competition_members gcm
            JOIN public.group_competitions gc ON gc.id = gcm.competition_id
            WHERE gcm.person_number = v_member.person_number
              AND gc.jahr = p_year
              AND gcm.payout_method = 'jahresbeitrag'
              AND gcm.betrag > 0
            ORDER BY gc.created_at, gcm.created_at
        LOOP
            IF v_group_win.anlass_typ = 'kombiniert' THEN
                IF COALESCE(v_group_win.anteil_gruppe, 0) > 0 THEN
                    INSERT INTO temp_contrib_pos VALUES (
                        v_pos_nr,
                        'Gutschrift Gruppengewinn: ' || COALESCE(v_group_win.gruppe_name, 'Gruppe') || ' (' || v_group_win.anlass_name || ')',
                        -ABS(v_group_win.anteil_gruppe),
                        'Credit',
                        '1301',
                        '1301',
                        'Gruppengewinn'
                    );
                    v_pos_nr := v_pos_nr + 1;
                END IF;
                IF COALESCE(v_group_win.anteil_einzel, 0) > 0 THEN
                    INSERT INTO temp_contrib_pos VALUES (
                        v_pos_nr,
                        'Gutschrift Einzelgewinn' || CASE WHEN v_group_win.stich_name IS NOT NULL AND v_group_win.stich_name <> '' THEN ' (' || v_group_win.stich_name || ')' ELSE '' END || ': ' || v_group_win.anlass_name,
                        -ABS(v_group_win.anteil_einzel),
                        'Credit',
                        '1301',
                        '1301',
                        'Einzelgewinn'
                    );
                    v_pos_nr := v_pos_nr + 1;
                END IF;
            ELSIF v_group_win.anlass_typ = 'einzel' THEN
                INSERT INTO temp_contrib_pos VALUES (
                    v_pos_nr,
                    'Gutschrift Einzelgewinn' || CASE WHEN v_group_win.stich_name IS NOT NULL AND v_group_win.stich_name <> '' THEN ' (' || v_group_win.stich_name || ')' ELSE '' END || ': ' || v_group_win.anlass_name,
                    -ABS(v_group_win.win_betrag),
                    'Credit',
                    '1301',
                    '1301',
                    'Einzelgewinn'
                );
                v_pos_nr := v_pos_nr + 1;
            ELSE
                INSERT INTO temp_contrib_pos VALUES (
                    v_pos_nr,
                    'Gutschrift Gruppengewinn: ' || COALESCE(v_group_win.gruppe_name, 'Gruppe') || ' (' || v_group_win.anlass_name || ')',
                    -ABS(v_group_win.win_betrag),
                    'Credit',
                    '1301',
                    '1301',
                    'Gruppengewinn'
                );
                v_pos_nr := v_pos_nr + 1;
            END IF;
        END LOOP;

        -- --- SCHRITT 6: Header speichern & Positionen persistieren ---
        SELECT COALESCE(SUM(betrag), 0.00) INTO v_total FROM temp_contrib_pos;

        IF NOT v_has_ra002 AND v_total < 0 THEN
            v_total := 0.00;
        END IF;

        SELECT status, invoice_id, payment_date, payment_method, document_ref, created_at
        INTO v_existing_status, v_existing_inv_id, v_existing_pay_date, v_existing_pay_method, v_existing_doc_ref, v_existing_created_at
        FROM public.contributions_header
        WHERE id = v_header_id;

        INSERT INTO public.contributions_header (
            id, person_number, year, status, gesamt, payment_date, payment_method, document_ref, invoice_id, created_at, updated_at
        ) VALUES (
            v_header_id,
            v_member.person_number::text,
            p_year,
            COALESCE(v_existing_status, 'offen'),
            v_total,
            v_existing_pay_date,
            v_existing_pay_method,
            v_existing_doc_ref,
            v_existing_inv_id,
            COALESCE(v_existing_created_at, now()),
            now()
        )
        ON CONFLICT (id) DO UPDATE SET
            gesamt = EXCLUDED.gesamt,
            updated_at = now();

        DELETE FROM public.contributions_positions
        WHERE header_id = v_header_id
           OR (year = p_year AND person_number = v_member.person_number::text);

        INSERT INTO public.contributions_positions (
            id, header_id, person_number, year, position_nr, beschreibung, betrag, typ, source_field, konto, last_upd
        )
        SELECT
            v_header_id || '-' || pos_nr,
            v_header_id,
            v_member.person_number::text,
            p_year,
            pos_nr,
            beschreibung,
            betrag,
            typ,
            source_field,
            konto,
            now()
        FROM temp_contrib_pos;

        UPDATE public.group_competition_members gcm
        SET status = 'verrechnet',
            contribution_position_id = cp.id,
            updated_at = now()
        FROM public.group_competitions gc, public.contributions_positions cp
        WHERE gcm.competition_id = gc.id
          AND gcm.person_number = v_member.person_number
          AND gc.jahr = p_year
          AND gcm.payout_method = 'jahresbeitrag'
          AND cp.header_id = v_header_id
          AND cp.source_field = '1301'
          AND (
              (cp.beschreibung LIKE ('%' || gc.anlass_name || '%'))
              OR (gc.gruppe_name IS NOT NULL AND cp.beschreibung LIKE ('%' || gc.gruppe_name || '%'))
          );

        v_created_count := v_created_count + 1;
    END LOOP;

    RETURN jsonb_build_object(
        'success', true,
        'year', p_year,
        'calculated_count', v_created_count,
        'skipped_locked_count', v_skipped_locked
    );
END;
$function$;

REVOKE ALL ON FUNCTION public.calculate_member_contributions(INTEGER, TEXT[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.calculate_member_contributions(INTEGER, TEXT[]) TO authenticated, service_role;
