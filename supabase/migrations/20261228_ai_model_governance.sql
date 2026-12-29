-- ==============================================================================
-- 20261228_ai_model_governance.sql
-- Migration: KI-Modell-Governance v3.1.6 (Vollentwurf zur Prüfung)
-- Projekt: Vereinsportal Sportschützen Muhen
-- Zielsystem: PostgreSQL 17.6 (CT 117)
--
-- STATUS: ENTWURF ZUR EXPLIZITEN VOLLPRÜFUNG (NOCH NICHT AUF CT 117 EINGESPIELT)
--
-- Korrekturen v3.1.6 gegenüber v3.1.5:
--   - pg_temp._ai_ensure_table: Auch neu angelegte Tabellen (created-Zweig) werden
--     unmittelbar nach CREATE TABLE exakt auf Spaltennamen, Datentypen, NULL-Eigenschaften
--     und exakte Spaltenanzahl gegen p_expected_cols geprüft (vollständige Symmetrie zu adopted).
--
-- Korrekturen v3.1.5 gegenüber v3.1.4:
--   - set_ai_production_config_admin: audio_transcription erbt bei
--     use_case_overrides.audio_transcription = null nicht implizit globales
--     primary_model / fallback_chain (Opt-in für Gemini-Audio neben Cloudflare Whisper).
--   - update_ai_model_governance_admin: Bei approval_status = 'rejected' (oder
--     Rückstufung auf 'candidate' ohne neue approved_use_cases) werden bestehende
--     approved_use_cases geleert ('rejected' mit nicht-leeren approved_use_cases wirft
--     REJECTED_MODEL_CANNOT_HAVE_USE_CASES), und reine Metadaten-Updates (z. B.
--     retirement_date, recommended_successor, category) auf bereits freigegebenen,
--     später unavailable/404 gewordenen Modellen werden nicht mehr blockiert.
--   - _sync_ai_model_catalog_internal (K4): Übergangs-Fallback-Suche schliesst
--     zusätzlich 'degraded' aus (NOT IN ('degraded','error','timeout')), sodass nur
--     'healthy' und 'untested' Übergangsmodelle als aktives Ersatzmodell gemeldet werden.
--
-- Korrekturen gegenüber v3.1.3:
--   K1 (Nachkorrektur + Entscheid):
--       - Keine automatische Übernahme aus system_app_configs.ai_model_health.recommended_chain
--       - Keine dauerhaft festgeschriebenen Modell-IDs im Validator
--       - Lifecycle-/Alias-Spalten in ai_model_catalog (is_alias, retirement_date, recommended_successor)
--       - transition_config enthält Pflichtfeld 'reason' (>= 15 Zeichen bei mode='transition')
--       - Trigger trg_ai_production_config_enforce_transition erzwingt 14-Tage-Grenze,
--         Katalog-Existenz und Verbot von Transition-Erweiterungen bei UPDATE
--       - Expliziter Initial-Seed: ausschliesslich gemini-3.5-flash-lite, fallback_chain='{}',
--         audio_transcription sofort auf 'strict' mit leerer Liste
--   K2: audio_api_accessible streng an audio_http_status / HTTP-Fehlermatrix gebunden
--       (403/429/500/503/Timeout verändern bestehenden Nachweis nicht)
--   K3: Exakte Audio-Strict-Regel ohne zusätzlichen Texttest-Zwang
--       (availability_status='available' & api_accessible & approved & audio_api_accessible & audio_test_ok)
--   K4: Alarmierung erkennt Strict-Ersatzmodelle UND zulässige Übergangs-Fallbacks getrennt
--       (ohne health_status='untested' zu verändern)
--   Zusätzliche Befunde:
--       - Tabellen-Erstübernahme prüft exakte Spaltenmenge (keine fehlenden/zusätzlichen Spalten)
--         sowie alle PK- und FK-Definitionen (pg_constraint contype IN ('p','f'))
--       - Registry-Selbstschutz prüft auch service_role (0 Nicht-Owner-Grants) und unterscheidet
--         beim ersten Eintrag sauber zwischen 'created' und 'adopted' (ai_mig.reg_existed)
--       - Funktionsübernahme nutzt deterministisches $fn$-Delimiter-Splitting statt fragilem Regex
--
-- Hinweis: Migration 146 (record_ai_model_health_cron / _write_ai_model_health_internal)
--          bleibt in dieser Migration bewusst unangetastet (Absicherung erst Phase 5).
-- ==============================================================================

BEGIN;

-- ==============================================================================
-- 1. INTERNE MIGRATIONS-REGISTRY (SELBSTSCHUTZ & ATOMARE PROTOKOLLIERUNG)
-- ==============================================================================
DO $reg_init$
DECLARE
    v_existed      boolean;
    v_missing_cols text;
    v_col_count    integer;
    v_pk_fk_count  integer;
    v_has_pk       boolean;
    v_rls          boolean;
    v_force_rls    boolean;
BEGIN
    v_existed := to_regclass('public.ai_governance_migration_registry') IS NOT NULL;
    PERFORM set_config('ai_mig.reg_existed', CASE WHEN v_existed THEN 'true' ELSE 'false' END, true);

    IF NOT v_existed THEN
        CREATE TABLE public.ai_governance_migration_registry (
            migration_id              text        NOT NULL,
            object_type               text        NOT NULL,
            object_key                text        NOT NULL,
            ownership_mode            text        NOT NULL,
            initial_definition_sha256 text        NOT NULL,
            initial_acl               text[]      NOT NULL DEFAULT '{}'::text[],
            last_verified_at          timestamptz NOT NULL DEFAULT now(),
            last_verified_state       text        NOT NULL DEFAULT 'matches_initial',
            registered_at             timestamptz NOT NULL DEFAULT now(),
            CONSTRAINT pk_ai_gov_migration_registry PRIMARY KEY (migration_id, object_type, object_key),
            CONSTRAINT chk_ai_gov_reg_object_type CHECK (
                object_type = ANY (ARRAY['table','constraint','index','policy','trigger','function','view'])
            ),
            CONSTRAINT chk_ai_gov_reg_ownership CHECK (
                ownership_mode = ANY (ARRAY['created','adopted'])
            ),
            CONSTRAINT chk_ai_gov_reg_sha256 CHECK (
                initial_definition_sha256 ~ '^[0-9a-f]{64}$'
            ),
            CONSTRAINT chk_ai_gov_reg_verified_state CHECK (
                last_verified_state = ANY (ARRAY['matches_initial','manually_modified'])
            )
        );

        ALTER TABLE public.ai_governance_migration_registry ENABLE ROW LEVEL SECURITY;
        ALTER TABLE public.ai_governance_migration_registry FORCE ROW LEVEL SECURITY;
        REVOKE ALL ON TABLE public.ai_governance_migration_registry FROM PUBLIC, anon, authenticated, service_role;
    ELSE
        -- Exakte Strukturprüfung einer bereits existierenden Registry (keine fehlenden ODER zusätzlichen Spalten)
        SELECT string_agg(req.col_name, ', ' ORDER BY req.col_name)
        INTO v_missing_cols
        FROM (
            VALUES
                ('migration_id', 'text', 'NO'),
                ('object_type', 'text', 'NO'),
                ('object_key', 'text', 'NO'),
                ('ownership_mode', 'text', 'NO'),
                ('initial_definition_sha256', 'text', 'NO'),
                ('initial_acl', 'ARRAY', 'NO'),
                ('last_verified_at', 'timestamp with time zone', 'NO'),
                ('last_verified_state', 'text', 'NO'),
                ('registered_at', 'timestamp with time zone', 'NO')
        ) AS req(col_name, req_type, req_nullable)
        LEFT JOIN information_schema.columns c
          ON c.table_schema = 'public'
         AND c.table_name   = 'ai_governance_migration_registry'
         AND c.column_name  = req.col_name
         AND c.data_type    = req.req_type
         AND c.is_nullable  = req.req_nullable
        WHERE c.column_name IS NULL;

        IF v_missing_cols IS NOT NULL THEN
            RAISE EXCEPTION 'SCHEMA_DRIFT_DETECTED: table public.ai_governance_migration_registry missing/mismatched columns: %', v_missing_cols;
        END IF;

        SELECT count(*)::integer INTO v_col_count
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name   = 'ai_governance_migration_registry';

        IF v_col_count <> 9 THEN
            RAISE EXCEPTION 'SCHEMA_DRIFT_DETECTED: table public.ai_governance_migration_registry unexpected column count % (expected 9)', v_col_count;
        END IF;

        SELECT count(*)::integer INTO v_pk_fk_count
        FROM pg_constraint con
        WHERE con.conrelid = 'public.ai_governance_migration_registry'::regclass
          AND con.contype IN ('p', 'f');

        SELECT EXISTS (
            SELECT 1
            FROM pg_constraint con
            WHERE con.conrelid = 'public.ai_governance_migration_registry'::regclass
              AND con.contype = 'p'
              AND pg_get_constraintdef(con.oid) = 'PRIMARY KEY (migration_id, object_type, object_key)'
        ) INTO v_has_pk;

        IF v_pk_fk_count <> 1 OR NOT v_has_pk THEN
            RAISE EXCEPTION 'SCHEMA_DRIFT_DETECTED: table public.ai_governance_migration_registry PK/FK mismatch';
        END IF;

        -- Falls Registry vor dem ersten Lauf dieser Migration ungeschützt angelegt wurde -> abbrechen
        -- (prüft explizit ALLE Nicht-Owner-Rollen inkl. PUBLIC, anon, authenticated UND service_role!)
        SELECT c.relrowsecurity, c.relforcerowsecurity
        INTO v_rls, v_force_rls
        FROM pg_class c
        WHERE c.oid = 'public.ai_governance_migration_registry'::regclass;

        IF NOT EXISTS (
            SELECT 1 FROM public.ai_governance_migration_registry
            WHERE migration_id = '20261228_ai_model_governance'
              AND object_type  = 'table'
              AND object_key   = 'public.ai_governance_migration_registry'
        ) THEN
            IF NOT (v_rls AND v_force_rls) THEN
                RAISE EXCEPTION 'SCHEMA_DRIFT_DETECTED: pre-existing public.ai_governance_migration_registry lacks ENABLE/FORCE ROW LEVEL SECURITY';
            END IF;
            IF EXISTS (
                SELECT 1
                FROM pg_class c
                CROSS JOIN LATERAL aclexplode(COALESCE(c.relacl, acldefault('r', c.relowner))) AS a
                WHERE c.oid = 'public.ai_governance_migration_registry'::regclass
                  AND a.grantee <> c.relowner
            ) THEN
                RAISE EXCEPTION 'SCHEMA_DRIFT_DETECTED: pre-existing public.ai_governance_migration_registry grants non-owner access (PUBLIC/anon/authenticated/service_role/other)';
            END IF;
        END IF;
    END IF;
END;
$reg_init$;

-- ==============================================================================
-- 2. SESSION-LOKALE HELFERFUNKTIONEN (pg_temp – WERDEN NACH SITZUNG VERWORFEN)
-- ==============================================================================
CREATE OR REPLACE FUNCTION pg_temp._ai_norm(p_text text)
RETURNS text
LANGUAGE sql
IMMUTABLE
AS $tmp$
    SELECT regexp_replace(btrim(COALESCE(p_text, '')), '\s+', ' ', 'g');
$tmp$;

CREATE OR REPLACE FUNCTION pg_temp._ai_sha256(p_text text)
RETURNS text
LANGUAGE sql
IMMUTABLE
AS $tmp$
    SELECT encode(
        extensions.digest(convert_to(pg_temp._ai_norm(p_text), 'UTF8'), 'sha256'),
        'hex'
    );
$tmp$;

CREATE OR REPLACE FUNCTION pg_temp._ai_get_func_acl(p_oid oid)
RETURNS text[]
LANGUAGE sql
STABLE
AS $tmp$
    SELECT COALESCE(
        array_agg(
            format(
                '%s:%s',
                CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END,
                a.privilege_type
            )
            ORDER BY
                CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END,
                a.privilege_type
        ),
        '{}'::text[]
    )
    FROM pg_proc p
    CROSS JOIN LATERAL aclexplode(COALESCE(p.proacl, acldefault('f', p.proowner))) AS a
    WHERE p.oid = p_oid
      AND a.grantee <> p.proowner;
$tmp$;

CREATE OR REPLACE FUNCTION pg_temp._ai_get_table_acl(p_relid oid)
RETURNS text[]
LANGUAGE sql
STABLE
AS $tmp$
    SELECT COALESCE(
        array_agg(
            format(
                '%s:%s',
                CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END,
                a.privilege_type
            )
            ORDER BY
                CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END,
                a.privilege_type
        ),
        '{}'::text[]
    )
    FROM pg_class c
    CROSS JOIN LATERAL aclexplode(COALESCE(c.relacl, acldefault('r', c.relowner))) AS a
    WHERE c.oid = p_relid
      AND a.grantee <> c.relowner;
$tmp$;

CREATE OR REPLACE FUNCTION pg_temp._ai_get_table_pk_fk(p_relid oid)
RETURNS text[]
LANGUAGE sql
STABLE
AS $tmp$
    SELECT COALESCE(
        array_agg(
            pg_temp._ai_norm(pg_get_constraintdef(con.oid))
            ORDER BY pg_temp._ai_norm(pg_get_constraintdef(con.oid))
        ),
        '{}'::text[]
    )
    FROM pg_constraint con
    WHERE con.conrelid = p_relid
      AND con.contype IN ('p', 'f');
$tmp$;

CREATE OR REPLACE FUNCTION pg_temp._ai_get_table_schema_sig(p_schema text, p_table text)
RETURNS text
LANGUAGE sql
STABLE
AS $tmp$
    SELECT COALESCE(
        string_agg(
            format('%s|%s|%s', c.column_name, c.data_type, c.is_nullable),
            ';' ORDER BY c.column_name
        ),
        ''
    )
    FROM information_schema.columns c
    WHERE c.table_schema = p_schema
      AND c.table_name   = p_table;
$tmp$;

-- Registry-Eintrag für die Registry-Tabelle selbst erfassen (created vs. adopted!) bzw. bei Folgelauf live prüfen
DO $reg_self$
DECLARE
    v_mig_id     CONSTANT text := '20261228_ai_model_governance';
    v_key        CONSTANT text := 'public.ai_governance_migration_registry';
    v_relid      oid := 'public.ai_governance_migration_registry'::regclass;
    v_rls        boolean;
    v_force_rls  boolean;
    v_acl        text[];
    v_pk_fk      text[];
    v_def_hash   text;
    v_mode       text;
    v_reg        record;
BEGIN
    SELECT c.relrowsecurity, c.relforcerowsecurity
    INTO v_rls, v_force_rls
    FROM pg_class c WHERE c.oid = v_relid;

    v_acl := pg_temp._ai_get_table_acl(v_relid);
    v_pk_fk := pg_temp._ai_get_table_pk_fk(v_relid);
    v_def_hash := pg_temp._ai_sha256(format(
        'rls=%s|force_rls=%s|cols=%s|pkfk=%s',
        v_rls, v_force_rls,
        pg_temp._ai_get_table_schema_sig('public', 'ai_governance_migration_registry'),
        array_to_string(v_pk_fk, ';')
    ));

    SELECT * INTO v_reg
    FROM public.ai_governance_migration_registry
    WHERE migration_id = v_mig_id
      AND object_type  = 'table'
      AND object_key   = v_key;

    IF NOT FOUND THEN
        v_mode := CASE WHEN current_setting('ai_mig.reg_existed', true) = 'true' THEN 'adopted' ELSE 'created' END;
        INSERT INTO public.ai_governance_migration_registry (
            migration_id, object_type, object_key, ownership_mode,
            initial_definition_sha256, initial_acl, last_verified_at, last_verified_state
        ) VALUES (
            v_mig_id, 'table', v_key, v_mode,
            v_def_hash, v_acl, now(), 'matches_initial'
        );
    ELSE
        IF v_def_hash = v_reg.initial_definition_sha256 AND v_acl = v_reg.initial_acl THEN
            UPDATE public.ai_governance_migration_registry
               SET last_verified_at = now(), last_verified_state = 'matches_initial'
             WHERE migration_id = v_mig_id AND object_type = 'table' AND object_key = v_key;
        ELSE
            UPDATE public.ai_governance_migration_registry
               SET last_verified_at = now(), last_verified_state = 'manually_modified'
             WHERE migration_id = v_mig_id AND object_type = 'table' AND object_key = v_key;
            RAISE NOTICE 'MANUAL_OVERRIDE_PRESERVED: table %', v_key;
        END IF;
    END IF;
END;
$reg_self$;

-- Helfer 1: Tabelle (exakte Spaltenmenge, PK-/FK-Definitionen, RLS, FORCE RLS & ACL)
CREATE OR REPLACE FUNCTION pg_temp._ai_ensure_table(
    p_mig_id             text,
    p_schema             text,
    p_table              text,
    p_expected_cols      jsonb,   -- [{"name":"..","type":"..","nullable":"YES|NO"}]
    p_expected_pk_fk     text[],  -- exakte kanonische pg_get_constraintdef()-Einträge für PK & FK
    p_expected_rls       boolean,
    p_expected_force_rls boolean,
    p_expected_acl       text[],
    p_create_ddl         text,
    p_security_ddl       text
)
RETURNS void
LANGUAGE plpgsql
AS $tmp$
DECLARE
    v_key          text := format('%I.%I', p_schema, p_table);
    v_relid        oid;
    v_reg          record;
    v_missing_cols text;
    v_actual_cnt   integer;
    v_exp_cnt      integer := jsonb_array_length(COALESCE(p_expected_cols, '[]'::jsonb));
    v_actual_pkfk  text[];
    v_exp_pkfk     text[];
    v_rls          boolean;
    v_force_rls    boolean;
    v_actual_acl   text[];
    v_def_hash     text;
    v_exp_acl      text[];
BEGIN
    SELECT COALESCE(array_agg(x ORDER BY x), '{}'::text[])
    INTO v_exp_acl
    FROM unnest(COALESCE(p_expected_acl, '{}'::text[])) AS x;

    SELECT COALESCE(array_agg(pg_temp._ai_norm(x) ORDER BY pg_temp._ai_norm(x)), '{}'::text[])
    INTO v_exp_pkfk
    FROM unnest(COALESCE(p_expected_pk_fk, '{}'::text[])) AS x;

    v_relid := to_regclass(v_key);

    SELECT * INTO v_reg
    FROM public.ai_governance_migration_registry
    WHERE migration_id = p_mig_id
      AND object_type  = 'table'
      AND object_key   = v_key;

    IF FOUND THEN
        IF v_relid IS NULL THEN
            RAISE EXCEPTION 'SCHEMA_DRIFT_DETECTED: managed table % is missing', v_key;
        END IF;

        SELECT c.relrowsecurity, c.relforcerowsecurity
        INTO v_rls, v_force_rls
        FROM pg_class c WHERE c.oid = v_relid;

        v_actual_acl := pg_temp._ai_get_table_acl(v_relid);
        v_actual_pkfk := pg_temp._ai_get_table_pk_fk(v_relid);
        v_def_hash := pg_temp._ai_sha256(format(
            'rls=%s|force_rls=%s|cols=%s|pkfk=%s',
            v_rls, v_force_rls,
            pg_temp._ai_get_table_schema_sig(p_schema, p_table),
            array_to_string(v_actual_pkfk, ';')
        ));

        IF v_def_hash = v_reg.initial_definition_sha256 AND v_actual_acl = v_reg.initial_acl THEN
            UPDATE public.ai_governance_migration_registry
               SET last_verified_at = now(), last_verified_state = 'matches_initial'
             WHERE migration_id = p_mig_id AND object_type = 'table' AND object_key = v_key;
        ELSE
            UPDATE public.ai_governance_migration_registry
               SET last_verified_at = now(), last_verified_state = 'manually_modified'
             WHERE migration_id = p_mig_id AND object_type = 'table' AND object_key = v_key;
            RAISE NOTICE 'MANUAL_OVERRIDE_PRESERVED: table %', v_key;
        END IF;
        RETURN;
    END IF;

    -- Erstlauf
    IF v_relid IS NULL THEN
        EXECUTE p_create_ddl;
        IF p_security_ddl IS NOT NULL AND btrim(p_security_ddl) <> '' THEN
            EXECUTE p_security_ddl;
        END IF;

        v_relid := to_regclass(v_key);
        IF v_relid IS NULL THEN
            RAISE EXCEPTION 'SCHEMA_DRIFT_DETECTED: newly created table % could not be verified after creation', v_key;
        END IF;

        SELECT string_agg(req.name, ', ' ORDER BY req.name)
        INTO v_missing_cols
        FROM jsonb_to_recordset(p_expected_cols) AS req(name text, type text, nullable text)
        LEFT JOIN information_schema.columns c
          ON c.table_schema = p_schema
         AND c.table_name   = p_table
         AND c.column_name  = req.name
         AND c.data_type    = req.type
         AND c.is_nullable  = req.nullable
        WHERE c.column_name IS NULL;

        IF v_missing_cols IS NOT NULL THEN
            RAISE EXCEPTION 'SCHEMA_DRIFT_DETECTED: newly created table % column mismatch: %', v_key, v_missing_cols;
        END IF;

        SELECT count(*)::integer INTO v_actual_cnt
        FROM information_schema.columns
        WHERE table_schema = p_schema
          AND table_name   = p_table;

        IF v_actual_cnt <> v_exp_cnt THEN
            RAISE EXCEPTION 'SCHEMA_DRIFT_DETECTED: newly created table % has % columns (expected exact %)',
                v_key, v_actual_cnt, v_exp_cnt;
        END IF;

        SELECT c.relrowsecurity, c.relforcerowsecurity
        INTO v_rls, v_force_rls
        FROM pg_class c WHERE c.oid = v_relid;

        v_actual_acl := pg_temp._ai_get_table_acl(v_relid);
        v_actual_pkfk := pg_temp._ai_get_table_pk_fk(v_relid);

        IF v_rls IS DISTINCT FROM p_expected_rls
           OR v_force_rls IS DISTINCT FROM p_expected_force_rls
           OR v_actual_acl IS DISTINCT FROM v_exp_acl
           OR v_actual_pkfk IS DISTINCT FROM v_exp_pkfk THEN
            RAISE EXCEPTION 'SCHEMA_DRIFT_DETECTED: newly created table % security/ACL/PK-FK mismatch (rls=%, force=%, acl=%, pkfk=%, expected_pkfk=%)',
                v_key, v_rls, v_force_rls, v_actual_acl, v_actual_pkfk, v_exp_pkfk;
        END IF;

        v_def_hash := pg_temp._ai_sha256(format(
            'rls=%s|force_rls=%s|cols=%s|pkfk=%s',
            v_rls, v_force_rls,
            pg_temp._ai_get_table_schema_sig(p_schema, p_table),
            array_to_string(v_actual_pkfk, ';')
        ));

        INSERT INTO public.ai_governance_migration_registry (
            migration_id, object_type, object_key, ownership_mode,
            initial_definition_sha256, initial_acl, last_verified_at, last_verified_state
        ) VALUES (
            p_mig_id, 'table', v_key, 'created',
            v_def_hash, v_actual_acl, now(), 'matches_initial'
        );
    ELSE
        -- Pre-existierende Tabelle: fehlende Spalten, zusätzliche Spalten, PK/FK, RLS, FORCE RLS & ACL exakt prüfen
        SELECT string_agg(req.name, ', ' ORDER BY req.name)
        INTO v_missing_cols
        FROM jsonb_to_recordset(p_expected_cols) AS req(name text, type text, nullable text)
        LEFT JOIN information_schema.columns c
          ON c.table_schema = p_schema
         AND c.table_name   = p_table
         AND c.column_name  = req.name
         AND c.data_type    = req.type
         AND c.is_nullable  = req.nullable
        WHERE c.column_name IS NULL;

        IF v_missing_cols IS NOT NULL THEN
            RAISE EXCEPTION 'SCHEMA_DRIFT_DETECTED: pre-existing table % column mismatch: %', v_key, v_missing_cols;
        END IF;

        SELECT count(*)::integer INTO v_actual_cnt
        FROM information_schema.columns
        WHERE table_schema = p_schema
          AND table_name   = p_table;

        IF v_actual_cnt <> v_exp_cnt THEN
            RAISE EXCEPTION 'SCHEMA_DRIFT_DETECTED: pre-existing table % has % columns (expected exact %)',
                v_key, v_actual_cnt, v_exp_cnt;
        END IF;

        v_actual_pkfk := pg_temp._ai_get_table_pk_fk(v_relid);
        IF v_actual_pkfk IS DISTINCT FROM v_exp_pkfk THEN
            RAISE EXCEPTION 'SCHEMA_DRIFT_DETECTED: pre-existing table % PK/FK mismatch (actual=%, expected=%)',
                v_key, v_actual_pkfk, v_exp_pkfk;
        END IF;

        SELECT c.relrowsecurity, c.relforcerowsecurity
        INTO v_rls, v_force_rls
        FROM pg_class c WHERE c.oid = v_relid;

        v_actual_acl := pg_temp._ai_get_table_acl(v_relid);

        IF v_rls IS DISTINCT FROM p_expected_rls
           OR v_force_rls IS DISTINCT FROM p_expected_force_rls
           OR v_actual_acl IS DISTINCT FROM v_exp_acl THEN
            RAISE EXCEPTION 'SCHEMA_DRIFT_DETECTED: pre-existing table % security/ACL mismatch (rls=%, force=%, acl=%, expected_acl=%)',
                v_key, v_rls, v_force_rls, v_actual_acl, v_exp_acl;
        END IF;

        v_def_hash := pg_temp._ai_sha256(format(
            'rls=%s|force_rls=%s|cols=%s|pkfk=%s',
            v_rls, v_force_rls,
            pg_temp._ai_get_table_schema_sig(p_schema, p_table),
            array_to_string(v_actual_pkfk, ';')
        ));

        INSERT INTO public.ai_governance_migration_registry (
            migration_id, object_type, object_key, ownership_mode,
            initial_definition_sha256, initial_acl, last_verified_at, last_verified_state
        ) VALUES (
            p_mig_id, 'table', v_key, 'adopted',
            v_def_hash, v_actual_acl, now(), 'matches_initial'
        );
    END IF;
END;
$tmp$;

-- Helfer 2: Constraint (Definitionsprüfung statt reiner Namensprüfung)
CREATE OR REPLACE FUNCTION pg_temp._ai_ensure_constraint(
    p_mig_id       text,
    p_table_reg    regclass,
    p_conname      text,
    p_expected_def text,
    p_add_ddl      text
)
RETURNS void
LANGUAGE plpgsql
AS $tmp$
DECLARE
    v_key        text := format('%s::%s', p_table_reg::text, p_conname);
    v_actual_def text;
    v_actual_h   text;
    v_reg        record;
BEGIN
    SELECT pg_get_constraintdef(c.oid)
    INTO v_actual_def
    FROM pg_constraint c
    WHERE c.conrelid = p_table_reg
      AND c.conname  = p_conname;

    SELECT * INTO v_reg
    FROM public.ai_governance_migration_registry
    WHERE migration_id = p_mig_id
      AND object_type  = 'constraint'
      AND object_key   = v_key;

    IF FOUND THEN
        IF v_actual_def IS NULL THEN
            RAISE EXCEPTION 'SCHEMA_DRIFT_DETECTED: managed constraint % is missing', v_key;
        END IF;
        v_actual_h := pg_temp._ai_sha256(v_actual_def);
        IF v_actual_h = v_reg.initial_definition_sha256 THEN
            UPDATE public.ai_governance_migration_registry
               SET last_verified_at = now(), last_verified_state = 'matches_initial'
             WHERE migration_id = p_mig_id AND object_type = 'constraint' AND object_key = v_key;
        ELSE
            UPDATE public.ai_governance_migration_registry
               SET last_verified_at = now(), last_verified_state = 'manually_modified'
             WHERE migration_id = p_mig_id AND object_type = 'constraint' AND object_key = v_key;
            RAISE NOTICE 'MANUAL_OVERRIDE_PRESERVED: constraint %', v_key;
        END IF;
        RETURN;
    END IF;

    IF v_actual_def IS NULL THEN
        EXECUTE p_add_ddl;
        SELECT pg_get_constraintdef(c.oid)
        INTO v_actual_def
        FROM pg_constraint c
        WHERE c.conrelid = p_table_reg
          AND c.conname  = p_conname;
        IF v_actual_def IS NULL THEN
            RAISE EXCEPTION 'SCHEMA_DRIFT_DETECTED: constraint % could not be verified after creation', v_key;
        END IF;
        INSERT INTO public.ai_governance_migration_registry (
            migration_id, object_type, object_key, ownership_mode,
            initial_definition_sha256, initial_acl, last_verified_at, last_verified_state
        ) VALUES (
            p_mig_id, 'constraint', v_key, 'created',
            pg_temp._ai_sha256(v_actual_def), '{}'::text[], now(), 'matches_initial'
        );
    ELSE
        IF pg_temp._ai_norm(v_actual_def) <> pg_temp._ai_norm(p_expected_def) THEN
            RAISE EXCEPTION 'SCHEMA_DRIFT_DETECTED: pre-existing constraint % differs (actual: %, expected: %)',
                v_key, v_actual_def, p_expected_def;
        END IF;
        INSERT INTO public.ai_governance_migration_registry (
            migration_id, object_type, object_key, ownership_mode,
            initial_definition_sha256, initial_acl, last_verified_at, last_verified_state
        ) VALUES (
            p_mig_id, 'constraint', v_key, 'adopted',
            pg_temp._ai_sha256(v_actual_def), '{}'::text[], now(), 'matches_initial'
        );
    END IF;
END;
$tmp$;

-- Helfer 3: Index (Definitionsprüfung statt reiner Namensprüfung)
CREATE OR REPLACE FUNCTION pg_temp._ai_ensure_index(
    p_mig_id       text,
    p_schema       text,
    p_index_name   text,
    p_expected_def text,
    p_create_ddl   text
)
RETURNS void
LANGUAGE plpgsql
AS $tmp$
DECLARE
    v_key        text := format('%I.%I', p_schema, p_index_name);
    v_actual_def text;
    v_actual_h   text;
    v_reg        record;
BEGIN
    SELECT pg_get_indexdef(i.indexrelid)
    INTO v_actual_def
    FROM pg_index i
    JOIN pg_class c     ON c.oid = i.indexrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = p_schema
      AND c.relname = p_index_name;

    SELECT * INTO v_reg
    FROM public.ai_governance_migration_registry
    WHERE migration_id = p_mig_id
      AND object_type  = 'index'
      AND object_key   = v_key;

    IF FOUND THEN
        IF v_actual_def IS NULL THEN
            RAISE EXCEPTION 'SCHEMA_DRIFT_DETECTED: managed index % is missing', v_key;
        END IF;
        v_actual_h := pg_temp._ai_sha256(v_actual_def);
        IF v_actual_h = v_reg.initial_definition_sha256 THEN
            UPDATE public.ai_governance_migration_registry
               SET last_verified_at = now(), last_verified_state = 'matches_initial'
             WHERE migration_id = p_mig_id AND object_type = 'index' AND object_key = v_key;
        ELSE
            UPDATE public.ai_governance_migration_registry
               SET last_verified_at = now(), last_verified_state = 'manually_modified'
             WHERE migration_id = p_mig_id AND object_type = 'index' AND object_key = v_key;
            RAISE NOTICE 'MANUAL_OVERRIDE_PRESERVED: index %', v_key;
        END IF;
        RETURN;
    END IF;

    IF v_actual_def IS NULL THEN
        EXECUTE p_create_ddl;
        SELECT pg_get_indexdef(i.indexrelid)
        INTO v_actual_def
        FROM pg_index i
        JOIN pg_class c     ON c.oid = i.indexrelid
        JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = p_schema
          AND c.relname = p_index_name;
        IF v_actual_def IS NULL THEN
            RAISE EXCEPTION 'SCHEMA_DRIFT_DETECTED: index % could not be verified after creation', v_key;
        END IF;
        INSERT INTO public.ai_governance_migration_registry (
            migration_id, object_type, object_key, ownership_mode,
            initial_definition_sha256, initial_acl, last_verified_at, last_verified_state
        ) VALUES (
            p_mig_id, 'index', v_key, 'created',
            pg_temp._ai_sha256(v_actual_def), '{}'::text[], now(), 'matches_initial'
        );
    ELSE
        IF pg_temp._ai_norm(v_actual_def) <> pg_temp._ai_norm(p_expected_def) THEN
            RAISE EXCEPTION 'SCHEMA_DRIFT_DETECTED: pre-existing index % differs (actual: %, expected: %)',
                v_key, v_actual_def, p_expected_def;
        END IF;
        INSERT INTO public.ai_governance_migration_registry (
            migration_id, object_type, object_key, ownership_mode,
            initial_definition_sha256, initial_acl, last_verified_at, last_verified_state
        ) VALUES (
            p_mig_id, 'index', v_key, 'adopted',
            pg_temp._ai_sha256(v_actual_def), '{}'::text[], now(), 'matches_initial'
        );
    END IF;
END;
$tmp$;

-- Helfer 4: RLS-Policy (kein DROP POLICY IF EXISTS; vollständiger 5-Felder-Vergleich)
CREATE OR REPLACE FUNCTION pg_temp._ai_ensure_policy(
    p_mig_id              text,
    p_schema              text,
    p_table_name          text,
    p_policy_name         text,
    p_expected_permissive text,
    p_expected_cmd        text,
    p_expected_roles      text[],
    p_expected_qual       text,
    p_expected_with_check text,
    p_create_ddl          text
)
RETURNS void
LANGUAGE plpgsql
AS $tmp$
DECLARE
    v_key      text := format('%I.%I::%s', p_schema, p_table_name, p_policy_name);
    v_pol      record;
    v_reg      record;
    v_roles    text[];
    v_exp_r    text[];
    v_sig      text;
    v_hash     text;
BEGIN
    SELECT COALESCE(array_agg(r ORDER BY r), '{}'::text[])
    INTO v_exp_r
    FROM unnest(COALESCE(p_expected_roles, '{}'::text[])) AS r;

    SELECT p.permissive, p.cmd, p.roles, p.qual, p.with_check
    INTO v_pol
    FROM pg_policies p
    WHERE p.schemaname = p_schema
      AND p.tablename  = p_table_name
      AND p.policyname = p_policy_name;

    IF FOUND THEN
        SELECT COALESCE(array_agg(r::text ORDER BY r::text), '{}'::text[])
        INTO v_roles
        FROM unnest(COALESCE(v_pol.roles, '{}'::name[])) AS r;

        v_sig := format(
            'permissive=%s|cmd=%s|roles=%s|qual=%s|with_check=%s',
            upper(COALESCE(v_pol.permissive, '')),
            upper(COALESCE(v_pol.cmd, '')),
            array_to_string(v_roles, ','),
            pg_temp._ai_norm(v_pol.qual),
            pg_temp._ai_norm(v_pol.with_check)
        );
        v_hash := pg_temp._ai_sha256(v_sig);
    END IF;

    SELECT * INTO v_reg
    FROM public.ai_governance_migration_registry
    WHERE migration_id = p_mig_id
      AND object_type  = 'policy'
      AND object_key   = v_key;

    IF FOUND THEN
        IF v_hash IS NULL THEN
            RAISE EXCEPTION 'SCHEMA_DRIFT_DETECTED: managed policy % is missing', v_key;
        END IF;
        IF v_hash = v_reg.initial_definition_sha256 THEN
            UPDATE public.ai_governance_migration_registry
               SET last_verified_at = now(), last_verified_state = 'matches_initial'
             WHERE migration_id = p_mig_id AND object_type = 'policy' AND object_key = v_key;
        ELSE
            UPDATE public.ai_governance_migration_registry
               SET last_verified_at = now(), last_verified_state = 'manually_modified'
             WHERE migration_id = p_mig_id AND object_type = 'policy' AND object_key = v_key;
            RAISE NOTICE 'MANUAL_OVERRIDE_PRESERVED: policy %', v_key;
        END IF;
        RETURN;
    END IF;

    IF v_hash IS NULL THEN
        EXECUTE p_create_ddl;
        SELECT p.permissive, p.cmd, p.roles, p.qual, p.with_check
        INTO v_pol
        FROM pg_policies p
        WHERE p.schemaname = p_schema
          AND p.tablename  = p_table_name
          AND p.policyname = p_policy_name;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'SCHEMA_DRIFT_DETECTED: policy % could not be verified after creation', v_key;
        END IF;

        SELECT COALESCE(array_agg(r::text ORDER BY r::text), '{}'::text[])
        INTO v_roles
        FROM unnest(COALESCE(v_pol.roles, '{}'::name[])) AS r;

        v_sig := format(
            'permissive=%s|cmd=%s|roles=%s|qual=%s|with_check=%s',
            upper(COALESCE(v_pol.permissive, '')),
            upper(COALESCE(v_pol.cmd, '')),
            array_to_string(v_roles, ','),
            pg_temp._ai_norm(v_pol.qual),
            pg_temp._ai_norm(v_pol.with_check)
        );

        INSERT INTO public.ai_governance_migration_registry (
            migration_id, object_type, object_key, ownership_mode,
            initial_definition_sha256, initial_acl, last_verified_at, last_verified_state
        ) VALUES (
            p_mig_id, 'policy', v_key, 'created',
            pg_temp._ai_sha256(v_sig), '{}'::text[], now(), 'matches_initial'
        );
    ELSE
        IF upper(COALESCE(v_pol.permissive, '')) <> upper(COALESCE(p_expected_permissive, ''))
           OR upper(COALESCE(v_pol.cmd, ''))     <> upper(COALESCE(p_expected_cmd, ''))
           OR v_roles                            IS DISTINCT FROM v_exp_r
           OR pg_temp._ai_norm(v_pol.qual)       <> pg_temp._ai_norm(p_expected_qual)
           OR pg_temp._ai_norm(v_pol.with_check) <> pg_temp._ai_norm(p_expected_with_check) THEN
            RAISE EXCEPTION 'SCHEMA_DRIFT_DETECTED: pre-existing policy % differs (actual: %)', v_key, v_sig;
        END IF;

        INSERT INTO public.ai_governance_migration_registry (
            migration_id, object_type, object_key, ownership_mode,
            initial_definition_sha256, initial_acl, last_verified_at, last_verified_state
        ) VALUES (
            p_mig_id, 'policy', v_key, 'adopted',
            v_hash, '{}'::text[], now(), 'matches_initial'
        );
    END IF;
END;
$tmp$;

-- Helfer 5: Trigger (kein DROP TRIGGER IF EXISTS; vollständige pg_get_triggerdef- & tgenabled-Prüfung)
CREATE OR REPLACE FUNCTION pg_temp._ai_ensure_trigger(
    p_mig_id       text,
    p_table_reg    regclass,
    p_trigger_name text,
    p_expected_def text,
    p_create_ddl   text
)
RETURNS void
LANGUAGE plpgsql
AS $tmp$
DECLARE
    v_key        text := format('%s::%s', p_table_reg::text, p_trigger_name);
    v_actual_def text;
    v_enabled    "char";
    v_sig        text;
    v_hash       text;
    v_reg        record;
BEGIN
    SELECT pg_get_triggerdef(t.oid), t.tgenabled
    INTO v_actual_def, v_enabled
    FROM pg_trigger t
    WHERE t.tgrelid = p_table_reg
      AND t.tgname  = p_trigger_name
      AND NOT t.tgisinternal;

    IF FOUND THEN
        v_sig := format('enabled=%s|def=%s', v_enabled, pg_temp._ai_norm(v_actual_def));
        v_hash := pg_temp._ai_sha256(v_sig);
    END IF;

    SELECT * INTO v_reg
    FROM public.ai_governance_migration_registry
    WHERE migration_id = p_mig_id
      AND object_type  = 'trigger'
      AND object_key   = v_key;

    IF FOUND THEN
        IF v_hash IS NULL THEN
            RAISE EXCEPTION 'SCHEMA_DRIFT_DETECTED: managed trigger % is missing', v_key;
        END IF;
        IF v_hash = v_reg.initial_definition_sha256 THEN
            UPDATE public.ai_governance_migration_registry
               SET last_verified_at = now(), last_verified_state = 'matches_initial'
             WHERE migration_id = p_mig_id AND object_type = 'trigger' AND object_key = v_key;
        ELSE
            UPDATE public.ai_governance_migration_registry
               SET last_verified_at = now(), last_verified_state = 'manually_modified'
             WHERE migration_id = p_mig_id AND object_type = 'trigger' AND object_key = v_key;
            RAISE NOTICE 'MANUAL_OVERRIDE_PRESERVED: trigger %', v_key;
        END IF;
        RETURN;
    END IF;

    IF v_hash IS NULL THEN
        EXECUTE p_create_ddl;
        SELECT pg_get_triggerdef(t.oid), t.tgenabled
        INTO v_actual_def, v_enabled
        FROM pg_trigger t
        WHERE t.tgrelid = p_table_reg
          AND t.tgname  = p_trigger_name
          AND NOT t.tgisinternal;
        IF v_actual_def IS NULL THEN
            RAISE EXCEPTION 'SCHEMA_DRIFT_DETECTED: trigger % could not be verified after creation', v_key;
        END IF;
        v_sig := format('enabled=%s|def=%s', v_enabled, pg_temp._ai_norm(v_actual_def));
        INSERT INTO public.ai_governance_migration_registry (
            migration_id, object_type, object_key, ownership_mode,
            initial_definition_sha256, initial_acl, last_verified_at, last_verified_state
        ) VALUES (
            p_mig_id, 'trigger', v_key, 'created',
            pg_temp._ai_sha256(v_sig), '{}'::text[], now(), 'matches_initial'
        );
    ELSE
        IF v_enabled <> 'O' OR pg_temp._ai_norm(v_actual_def) <> pg_temp._ai_norm(p_expected_def) THEN
            RAISE EXCEPTION 'SCHEMA_DRIFT_DETECTED: pre-existing trigger % differs (enabled=%, actual=%, expected=%)',
                v_key, v_enabled, v_actual_def, p_expected_def;
        END IF;
        INSERT INTO public.ai_governance_migration_registry (
            migration_id, object_type, object_key, ownership_mode,
            initial_definition_sha256, initial_acl, last_verified_at, last_verified_state
        ) VALUES (
            p_mig_id, 'trigger', v_key, 'adopted',
            v_hash, '{}'::text[], now(), 'matches_initial'
        );
    END IF;
END;
$tmp$;

-- Helfer 6: Funktion & ACL (deterministisches $fn$-Splitting statt fragilem Regex;
--           kein CREATE OR REPLACE / REVOKE / GRANT auf bereits registrierten Funktionen)
CREATE OR REPLACE FUNCTION pg_temp._ai_ensure_function(
    p_mig_id          text,
    p_schema          text,
    p_name            text,
    p_identity_args   text,    -- OHNE DEFAULT-Werte (exaktes pg_get_function_identity_arguments!)
    p_expected_return text,
    p_expected_secdef boolean,
    p_expected_vol    text,    -- 'i' | 's' | 'v'
    p_expected_config text[],
    p_expected_acl    text[],
    p_create_ddl      text,    -- MUSS 'CREATE FUNCTION' + exakt zwei '$fn$'-Delimiter nutzen
    p_acl_ddl         text
)
RETURNS void
LANGUAGE plpgsql
AS $tmp$
DECLARE
    v_key          text := format('%I.%I(%s)', p_schema, p_name, pg_temp._ai_norm(p_identity_args));
    v_oid          oid;
    v_ret          text;
    v_secdef       boolean;
    v_vol          text;
    v_config       text[];
    v_exp_cfg      text[];
    v_prosrc       text;
    v_exp_src      text;
    v_delim_cnt    integer;
    v_acl          text[];
    v_exp_acl      text[];
    v_sig          text;
    v_hash         text;
    v_reg          record;
BEGIN
    SELECT COALESCE(array_agg(x ORDER BY x), '{}'::text[])
    INTO v_exp_cfg
    FROM unnest(COALESCE(p_expected_config, '{}'::text[])) AS x;

    SELECT COALESCE(array_agg(x ORDER BY x), '{}'::text[])
    INTO v_exp_acl
    FROM unnest(COALESCE(p_expected_acl, '{}'::text[])) AS x;

    SELECT
        p.oid,
        pg_get_function_result(p.oid),
        p.prosecdef,
        p.provolatile::text,
        COALESCE((SELECT array_agg(c ORDER BY c) FROM unnest(COALESCE(p.proconfig, '{}'::text[])) AS c), '{}'::text[]),
        p.prosrc
    INTO v_oid, v_ret, v_secdef, v_vol, v_config, v_prosrc
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = p_schema
      AND p.proname = p_name
      AND pg_temp._ai_norm(pg_get_function_identity_arguments(p.oid)) = pg_temp._ai_norm(p_identity_args);

    IF v_oid IS NOT NULL THEN
        v_acl := pg_temp._ai_get_func_acl(v_oid);
        v_sig := format(
            'ret=%s|secdef=%s|vol=%s|cfg=%s|src=%s',
            pg_temp._ai_norm(v_ret),
            v_secdef,
            v_vol,
            array_to_string(v_config, ','),
            pg_temp._ai_norm(v_prosrc)
        );
        v_hash := pg_temp._ai_sha256(v_sig);
    END IF;

    SELECT * INTO v_reg
    FROM public.ai_governance_migration_registry
    WHERE migration_id = p_mig_id
      AND object_type  = 'function'
      AND object_key   = v_key;

    IF FOUND THEN
        IF v_oid IS NULL THEN
            RAISE EXCEPTION 'SCHEMA_DRIFT_DETECTED: managed function % is missing', v_key;
        END IF;
        IF v_hash = v_reg.initial_definition_sha256 AND v_acl = v_reg.initial_acl THEN
            UPDATE public.ai_governance_migration_registry
               SET last_verified_at = now(), last_verified_state = 'matches_initial'
             WHERE migration_id = p_mig_id AND object_type = 'function' AND object_key = v_key;
        ELSE
            UPDATE public.ai_governance_migration_registry
               SET last_verified_at = now(), last_verified_state = 'manually_modified'
             WHERE migration_id = p_mig_id AND object_type = 'function' AND object_key = v_key;
            RAISE NOTICE 'MANUAL_OVERRIDE_PRESERVED: function %', v_key;
        END IF;
        RETURN;
    END IF;

    -- Erstlauf
    IF v_oid IS NULL THEN
        EXECUTE p_create_ddl;
        IF p_acl_ddl IS NOT NULL AND btrim(p_acl_ddl) <> '' THEN
            EXECUTE p_acl_ddl;
        END IF;

        SELECT
            p.oid,
            pg_get_function_result(p.oid),
            p.prosecdef,
            p.provolatile::text,
            COALESCE((SELECT array_agg(c ORDER BY c) FROM unnest(COALESCE(p.proconfig, '{}'::text[])) AS c), '{}'::text[]),
            p.prosrc
        INTO v_oid, v_ret, v_secdef, v_vol, v_config, v_prosrc
        FROM pg_proc p
        JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = p_schema
          AND p.proname = p_name
          AND pg_temp._ai_norm(pg_get_function_identity_arguments(p.oid)) = pg_temp._ai_norm(p_identity_args);

        IF v_oid IS NULL THEN
            RAISE EXCEPTION 'SCHEMA_DRIFT_DETECTED: function % could not be verified after creation', v_key;
        END IF;

        v_acl := pg_temp._ai_get_func_acl(v_oid);
        IF v_acl IS DISTINCT FROM v_exp_acl THEN
            RAISE EXCEPTION 'SCHEMA_DRIFT_DETECTED: newly created function % ACL mismatch (actual=%, expected=%)',
                v_key, v_acl, v_exp_acl;
        END IF;

        v_sig := format(
            'ret=%s|secdef=%s|vol=%s|cfg=%s|src=%s',
            pg_temp._ai_norm(v_ret),
            v_secdef,
            v_vol,
            array_to_string(v_config, ','),
            pg_temp._ai_norm(v_prosrc)
        );

        INSERT INTO public.ai_governance_migration_registry (
            migration_id, object_type, object_key, ownership_mode,
            initial_definition_sha256, initial_acl, last_verified_at, last_verified_state
        ) VALUES (
            p_mig_id, 'function', v_key, 'created',
            pg_temp._ai_sha256(v_sig), v_acl, now(), 'matches_initial'
        );
    ELSE
        -- Deterministisches Delimiter-Splitting (exakt zwei '$fn$'-Delimiter, kein fragiler Regex!)
        v_delim_cnt := (length(p_create_ddl) - length(replace(p_create_ddl, '$fn$', ''))) / 4;
        IF v_delim_cnt <> 2 THEN
            RAISE EXCEPTION 'INTERNAL_MIGRATION_ERROR: expected exactly 2 $fn$ delimiters for % (found %)', v_key, v_delim_cnt;
        END IF;
        v_exp_src := split_part(p_create_ddl, '$fn$', 2);

        IF pg_temp._ai_norm(v_ret)       <> pg_temp._ai_norm(p_expected_return)
           OR v_secdef                   IS DISTINCT FROM p_expected_secdef
           OR v_vol                      IS DISTINCT FROM p_expected_vol
           OR v_config                   IS DISTINCT FROM v_exp_cfg
           OR pg_temp._ai_norm(v_prosrc) <> pg_temp._ai_norm(v_exp_src)
           OR v_acl                      IS DISTINCT FROM v_exp_acl THEN
            RAISE EXCEPTION 'SCHEMA_DRIFT_DETECTED: pre-existing function % differs (ret=%, secdef=%, vol=%, cfg=%, acl=%, expected_acl=%)',
                v_key, v_ret, v_secdef, v_vol, v_config, v_acl, v_exp_acl;
        END IF;

        INSERT INTO public.ai_governance_migration_registry (
            migration_id, object_type, object_key, ownership_mode,
            initial_definition_sha256, initial_acl, last_verified_at, last_verified_state
        ) VALUES (
            p_mig_id, 'function', v_key, 'adopted',
            v_hash, v_acl, now(), 'matches_initial'
        );
    END IF;
END;
$tmp$;

-- ==============================================================================
-- 3. BASIS-VALIDATORFUNKTIONEN (VOR DEN TABELLEN-CONSTRAINTS)
-- ==============================================================================
DO $funcs_base$
DECLARE
    v_mig CONSTANT text := '20261228_ai_model_governance';
BEGIN
    -- 3.1 Trigger-Hilfsfunktion: updated_at setzen
    PERFORM pg_temp._ai_ensure_function(
        v_mig, 'public', 'ai_set_updated_at', '', 'trigger', false, 'v',
        ARRAY['search_path=public, pg_temp'],
        '{}'::text[],
        $ddl$
CREATE FUNCTION public.ai_set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public', 'pg_temp'
AS $fn$
BEGIN
    NEW.updated_at := now();
    RETURN NEW;
END;
$fn$;
        $ddl$,
        'REVOKE ALL ON FUNCTION public.ai_set_updated_at() FROM PUBLIC, anon, authenticated, service_role;'
    );

    -- 3.2 Array-Duplikatfreiheit & keine Leer-/NULL-Einträge
    PERFORM pg_temp._ai_ensure_function(
        v_mig, 'public', 'ai_array_is_unique', 'p_arr text[]', 'boolean', false, 'i',
        ARRAY['search_path=public, pg_temp'],
        ARRAY['authenticated:EXECUTE','service_role:EXECUTE'],
        $ddl$
CREATE FUNCTION public.ai_array_is_unique(p_arr text[])
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path TO 'public', 'pg_temp'
AS $fn$
    SELECT p_arr IS NOT NULL
       AND NOT EXISTS (
           SELECT 1
           FROM unnest(p_arr) AS elem
           WHERE elem IS NULL OR btrim(elem) = ''
       )
       AND (
           SELECT count(*) = count(DISTINCT elem)
           FROM unnest(p_arr) AS elem
       );
$fn$;
        $ddl$,
        'REVOKE ALL ON FUNCTION public.ai_array_is_unique(text[]) FROM PUBLIC, anon; GRANT EXECUTE ON FUNCTION public.ai_array_is_unique(text[]) TO authenticated, service_role;'
    );

    -- 3.3 Zulässige Einsatzbereiche prüfen (inkl. audio_transcription)
    PERFORM pg_temp._ai_ensure_function(
        v_mig, 'public', 'ai_use_cases_are_valid', 'p_arr text[]', 'boolean', false, 'i',
        ARRAY['search_path=public, pg_temp'],
        ARRAY['authenticated:EXECUTE','service_role:EXECUTE'],
        $ddl$
CREATE FUNCTION public.ai_use_cases_are_valid(p_arr text[])
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path TO 'public', 'pg_temp'
AS $fn$
    SELECT p_arr IS NOT NULL
       AND public.ai_array_is_unique(p_arr)
       AND p_arr <@ ARRAY['general_text','structured_json','ocr_vision','audio_transcription']::text[];
$fn$;
        $ddl$,
        'REVOKE ALL ON FUNCTION public.ai_use_cases_are_valid(text[]) FROM PUBLIC, anon; GRANT EXECUTE ON FUNCTION public.ai_use_cases_are_valid(text[]) TO authenticated, service_role;'
    );

    -- 3.4 Syntaxprüfung einer Modell-ID (Transport-/Pfadsicherheit, ohne Namensbindung)
    PERFORM pg_temp._ai_ensure_function(
        v_mig, 'public', 'ai_is_safe_model_id', 'p_model_id text', 'boolean', false, 'i',
        ARRAY['search_path=public, pg_temp'],
        ARRAY['authenticated:EXECUTE','service_role:EXECUTE'],
        $ddl$
CREATE FUNCTION public.ai_is_safe_model_id(p_model_id text)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path TO 'public', 'pg_temp'
AS $fn$
    SELECT p_model_id IS NOT NULL
       AND char_length(p_model_id) BETWEEN 1 AND 64
       AND position('..' in p_model_id) = 0
       AND p_model_id ~ '^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$';
$fn$;
        $ddl$,
        'REVOKE ALL ON FUNCTION public.ai_is_safe_model_id(text) FROM PUBLIC, anon; GRANT EXECUTE ON FUNCTION public.ai_is_safe_model_id(text) TO authenticated, service_role;'
    );

    -- 3.5 JSONB-Validierung für use_case_overrides
    PERFORM pg_temp._ai_ensure_function(
        v_mig, 'public', 'ai_validate_use_case_overrides', 'p_val jsonb', 'boolean', false, 'i',
        ARRAY['search_path=public, pg_temp'],
        ARRAY['authenticated:EXECUTE','service_role:EXECUTE'],
        $ddl$
CREATE FUNCTION public.ai_validate_use_case_overrides(p_val jsonb)
RETURNS boolean
LANGUAGE plpgsql
IMMUTABLE
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
    v_allowed CONSTANT text[] := ARRAY['general_text','structured_json','ocr_vision','audio_transcription'];
    v_uc      text;
    v_entry   jsonb;
    v_prim    text;
    v_fb_arr  text[];
    v_key     text;
BEGIN
    IF p_val IS NULL OR jsonb_typeof(p_val) <> 'object' THEN
        RETURN false;
    END IF;

    FOR v_key IN SELECT jsonb_object_keys(p_val) LOOP
        IF NOT (v_key = ANY (v_allowed)) THEN
            RETURN false;
        END IF;
    END LOOP;

    FOREACH v_uc IN ARRAY v_allowed LOOP
        IF NOT (p_val ? v_uc) THEN
            RETURN false;
        END IF;

        v_entry := p_val -> v_uc;
        IF jsonb_typeof(v_entry) <> 'object' THEN
            RETURN false;
        END IF;

        FOR v_key IN SELECT jsonb_object_keys(v_entry) LOOP
            IF v_key NOT IN ('primary_model', 'fallback_chain') THEN
                RETURN false;
            END IF;
        END LOOP;

        IF NOT (v_entry ? 'primary_model') OR NOT (v_entry ? 'fallback_chain') THEN
            RETURN false;
        END IF;

        v_prim := NULL;
        IF jsonb_typeof(v_entry -> 'primary_model') = 'string' THEN
            v_prim := v_entry ->> 'primary_model';
            IF NOT public.ai_is_safe_model_id(v_prim) THEN
                RETURN false;
            END IF;
        ELSIF jsonb_typeof(v_entry -> 'primary_model') <> 'null' THEN
            RETURN false;
        END IF;

        v_fb_arr := NULL;
        IF jsonb_typeof(v_entry -> 'fallback_chain') = 'array' THEN
            SELECT COALESCE(array_agg(elem), '{}'::text[])
            INTO v_fb_arr
            FROM (
                SELECT value AS elem
                FROM jsonb_array_elements_text(v_entry -> 'fallback_chain')
            ) sub;

            IF EXISTS (
                SELECT 1
                FROM jsonb_array_elements(v_entry -> 'fallback_chain') AS j(e)
                WHERE jsonb_typeof(j.e) <> 'string'
                   OR NOT public.ai_is_safe_model_id(j.e #>> '{}')
            ) THEN
                RETURN false;
            END IF;

            IF NOT public.ai_array_is_unique(v_fb_arr) THEN
                RETURN false;
            END IF;

            IF v_prim IS NOT NULL AND v_prim = ANY (v_fb_arr) THEN
                RETURN false;
            END IF;
        ELSIF jsonb_typeof(v_entry -> 'fallback_chain') <> 'null' THEN
            RETURN false;
        END IF;
    END LOOP;

    RETURN true;
END;
$fn$;
        $ddl$,
        'REVOKE ALL ON FUNCTION public.ai_validate_use_case_overrides(jsonb) FROM PUBLIC, anon; GRANT EXECUTE ON FUNCTION public.ai_validate_use_case_overrides(jsonb) TO authenticated, service_role;'
    );

    -- 3.6 JSONB-Validierung für transition_config (K1: dynamisch, ohne hartcodierte Modellnamen,
    --     mit Pflichtfeld 'reason'; audio_transcription MUSS strict sein!)
    PERFORM pg_temp._ai_ensure_function(
        v_mig, 'public', 'ai_validate_transition_config', 'p_val jsonb', 'boolean', false, 'i',
        ARRAY['search_path=public, pg_temp'],
        ARRAY['authenticated:EXECUTE','service_role:EXECUTE'],
        $ddl$
CREATE FUNCTION public.ai_validate_transition_config(p_val jsonb)
RETURNS boolean
LANGUAGE plpgsql
IMMUTABLE
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
    v_allowed CONSTANT text[] := ARRAY['general_text','structured_json','ocr_vision','audio_transcription'];
    v_uc      text;
    v_entry   jsonb;
    v_mode    text;
    v_models  text[];
    v_exp_str text;
    v_reason  text;
    v_key     text;
BEGIN
    IF p_val IS NULL OR jsonb_typeof(p_val) <> 'object' THEN
        RETURN false;
    END IF;

    FOR v_key IN SELECT jsonb_object_keys(p_val) LOOP
        IF NOT (v_key = ANY (v_allowed)) THEN
            RETURN false;
        END IF;
    END LOOP;

    FOREACH v_uc IN ARRAY v_allowed LOOP
        IF NOT (p_val ? v_uc) THEN
            RETURN false;
        END IF;

        v_entry := p_val -> v_uc;
        IF jsonb_typeof(v_entry) <> 'object' THEN
            RETURN false;
        END IF;

        FOR v_key IN SELECT jsonb_object_keys(v_entry) LOOP
            IF v_key NOT IN ('mode', 'allowed_models', 'expires_at', 'reason') THEN
                RETURN false;
            END IF;
        END LOOP;

        IF NOT (v_entry ? 'mode')
           OR NOT (v_entry ? 'allowed_models')
           OR NOT (v_entry ? 'expires_at')
           OR NOT (v_entry ? 'reason') THEN
            RETURN false;
        END IF;

        IF jsonb_typeof(v_entry -> 'mode') <> 'string' THEN
            RETURN false;
        END IF;
        v_mode := v_entry ->> 'mode';
        IF v_mode NOT IN ('strict', 'transition') THEN
            RETURN false;
        END IF;

        IF jsonb_typeof(v_entry -> 'allowed_models') <> 'array' THEN
            RETURN false;
        END IF;

        IF EXISTS (
            SELECT 1
            FROM jsonb_array_elements(v_entry -> 'allowed_models') AS j(e)
            WHERE jsonb_typeof(j.e) <> 'string'
               OR NOT public.ai_is_safe_model_id(j.e #>> '{}')
        ) THEN
            RETURN false;
        END IF;

        SELECT COALESCE(array_agg(value), '{}'::text[])
        INTO v_models
        FROM jsonb_array_elements_text(v_entry -> 'allowed_models');

        IF NOT public.ai_array_is_unique(v_models) THEN
            RETURN false;
        END IF;

        IF jsonb_typeof(v_entry -> 'expires_at') = 'string' THEN
            v_exp_str := v_entry ->> 'expires_at';
            IF v_exp_str !~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$' THEN
                RETURN false;
            END IF;
        ELSIF jsonb_typeof(v_entry -> 'expires_at') <> 'null' THEN
            RETURN false;
        END IF;

        v_reason := NULL;
        IF jsonb_typeof(v_entry -> 'reason') = 'string' THEN
            v_reason := v_entry ->> 'reason';
            IF char_length(v_reason) > 500 THEN
                RETURN false;
            END IF;
        ELSIF jsonb_typeof(v_entry -> 'reason') <> 'null' THEN
            RETURN false;
        END IF;

        -- Verbindliche Sicherheitsregeln pro Einsatzbereich
        IF v_uc = 'audio_transcription' THEN
            IF v_mode <> 'strict'
               OR array_length(v_models, 1) IS NOT NULL
               OR jsonb_typeof(v_entry -> 'expires_at') <> 'null' THEN
                RETURN false;
            END IF;
        END IF;

        IF v_mode = 'transition' THEN
            IF array_length(v_models, 1) IS NULL
               OR jsonb_typeof(v_entry -> 'expires_at') <> 'string'
               OR v_reason IS NULL
               OR char_length(btrim(v_reason)) < 15 THEN
                RETURN false;
            END IF;
        END IF;
    END LOOP;

    RETURN true;
END;
$fn$;
        $ddl$,
        'REVOKE ALL ON FUNCTION public.ai_validate_transition_config(jsonb) FROM PUBLIC, anon; GRANT EXECUTE ON FUNCTION public.ai_validate_transition_config(jsonb) TO authenticated, service_role;'
    );
END;
$funcs_base$;

-- ==============================================================================
-- 4. TABELLEN, CONSTRAINTS, INDIZES, RLS-POLICIES & TRIGGER
-- ==============================================================================
DO $tables$
DECLARE
    v_mig CONSTANT text := '20261228_ai_model_governance';
BEGIN
    -- 4.1 public.ai_model_catalog (Modellkatalog mit 4 Dimensionen + Lifecycle-/Alias-Feldern)
    PERFORM pg_temp._ai_ensure_table(
        v_mig, 'public', 'ai_model_catalog',
        '[
            {"name":"model_id","type":"text","nullable":"NO"},
            {"name":"provider","type":"text","nullable":"NO"},
            {"name":"display_name","type":"text","nullable":"YES"},
            {"name":"description","type":"text","nullable":"YES"},
            {"name":"supported_methods","type":"ARRAY","nullable":"NO"},
            {"name":"supports_generate_content","type":"boolean","nullable":"NO"},
            {"name":"non_text_hint","type":"boolean","nullable":"NO"},
            {"name":"is_alias","type":"boolean","nullable":"NO"},
            {"name":"retirement_date","type":"date","nullable":"YES"},
            {"name":"recommended_successor","type":"text","nullable":"YES"},
            {"name":"input_token_limit","type":"integer","nullable":"YES"},
            {"name":"output_token_limit","type":"integer","nullable":"YES"},
            {"name":"raw_metadata","type":"jsonb","nullable":"NO"},
            {"name":"availability_status","type":"text","nullable":"NO"},
            {"name":"health_status","type":"text","nullable":"NO"},
            {"name":"approval_status","type":"text","nullable":"NO"},
            {"name":"usage_role","type":"text","nullable":"NO"},
            {"name":"category","type":"text","nullable":"NO"},
            {"name":"category_source","type":"text","nullable":"NO"},
            {"name":"api_accessible","type":"boolean","nullable":"YES"},
            {"name":"text_test_ok","type":"boolean","nullable":"YES"},
            {"name":"json_test_ok","type":"boolean","nullable":"YES"},
            {"name":"ocr_verified","type":"boolean","nullable":"NO"},
            {"name":"ocr_verified_by","type":"uuid","nullable":"YES"},
            {"name":"ocr_verified_at","type":"timestamp with time zone","nullable":"YES"},
            {"name":"ocr_verification_note","type":"text","nullable":"YES"},
            {"name":"audio_api_accessible","type":"boolean","nullable":"YES"},
            {"name":"audio_test_ok","type":"boolean","nullable":"NO"},
            {"name":"audio_verified_by","type":"uuid","nullable":"YES"},
            {"name":"audio_verified_at","type":"timestamp with time zone","nullable":"YES"},
            {"name":"audio_verification_note","type":"text","nullable":"YES"},
            {"name":"approved_use_cases","type":"ARRAY","nullable":"NO"},
            {"name":"approval_note","type":"text","nullable":"YES"},
            {"name":"approved_by","type":"uuid","nullable":"YES"},
            {"name":"approved_at","type":"timestamp with time zone","nullable":"YES"},
            {"name":"last_http_status","type":"integer","nullable":"YES"},
            {"name":"last_latency_ms","type":"integer","nullable":"YES"},
            {"name":"last_error","type":"text","nullable":"YES"},
            {"name":"first_seen_at","type":"timestamp with time zone","nullable":"NO"},
            {"name":"last_seen_at","type":"timestamp with time zone","nullable":"NO"},
            {"name":"last_tested_at","type":"timestamp with time zone","nullable":"YES"},
            {"name":"updated_at","type":"timestamp with time zone","nullable":"NO"}
        ]'::jsonb,
        ARRAY['PRIMARY KEY (model_id)'],
        true, false,
        ARRAY[
            'authenticated:SELECT',
            'service_role:DELETE','service_role:INSERT','service_role:SELECT','service_role:UPDATE'
        ],
        $ddl$
CREATE TABLE public.ai_model_catalog (
    model_id                  text        PRIMARY KEY,
    provider                  text        NOT NULL DEFAULT 'gemini',
    display_name              text,
    description               text,
    supported_methods         text[]      NOT NULL DEFAULT '{}'::text[],
    supports_generate_content boolean     NOT NULL DEFAULT false,
    non_text_hint             boolean     NOT NULL DEFAULT false,
    is_alias                  boolean     NOT NULL DEFAULT false,
    retirement_date           date,
    recommended_successor     text,
    input_token_limit         integer,
    output_token_limit        integer,
    raw_metadata              jsonb       NOT NULL DEFAULT '{}'::jsonb,
    availability_status       text        NOT NULL DEFAULT 'available',
    health_status             text        NOT NULL DEFAULT 'untested',
    approval_status           text        NOT NULL DEFAULT 'candidate',
    usage_role                text        NOT NULL DEFAULT 'unused',
    category                  text        NOT NULL DEFAULT 'unclassified',
    category_source           text        NOT NULL DEFAULT 'unassigned',
    api_accessible            boolean,
    text_test_ok              boolean,
    json_test_ok              boolean,
    ocr_verified              boolean     NOT NULL DEFAULT false,
    ocr_verified_by           uuid,
    ocr_verified_at           timestamptz,
    ocr_verification_note     text,
    audio_api_accessible      boolean,
    audio_test_ok             boolean     NOT NULL DEFAULT false,
    audio_verified_by         uuid,
    audio_verified_at         timestamptz,
    audio_verification_note   text,
    approved_use_cases        text[]      NOT NULL DEFAULT '{}'::text[],
    approval_note             text,
    approved_by               uuid,
    approved_at               timestamptz,
    last_http_status          integer,
    last_latency_ms           integer,
    last_error                text,
    first_seen_at             timestamptz NOT NULL DEFAULT now(),
    last_seen_at              timestamptz NOT NULL DEFAULT now(),
    last_tested_at            timestamptz,
    updated_at                timestamptz NOT NULL DEFAULT now()
);
        $ddl$,
        'ALTER TABLE public.ai_model_catalog ENABLE ROW LEVEL SECURITY; REVOKE ALL ON TABLE public.ai_model_catalog FROM PUBLIC, anon, authenticated, service_role; GRANT SELECT ON TABLE public.ai_model_catalog TO authenticated; GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.ai_model_catalog TO service_role;'
    );

    -- Constraints für public.ai_model_catalog
    PERFORM pg_temp._ai_ensure_constraint(
        v_mig, 'public.ai_model_catalog'::regclass, 'chk_ai_cat_model_id_safe',
        'CHECK (ai_is_safe_model_id(model_id))',
        'ALTER TABLE public.ai_model_catalog ADD CONSTRAINT chk_ai_cat_model_id_safe CHECK (public.ai_is_safe_model_id(model_id));'
    );
    PERFORM pg_temp._ai_ensure_constraint(
        v_mig, 'public.ai_model_catalog'::regclass, 'chk_ai_cat_successor_safe',
        'CHECK (((recommended_successor IS NULL) OR ai_is_safe_model_id(recommended_successor)))',
        'ALTER TABLE public.ai_model_catalog ADD CONSTRAINT chk_ai_cat_successor_safe CHECK ((recommended_successor IS NULL) OR public.ai_is_safe_model_id(recommended_successor));'
    );
    PERFORM pg_temp._ai_ensure_constraint(
        v_mig, 'public.ai_model_catalog'::regclass, 'chk_ai_cat_provider',
        $c$CHECK ((provider = 'gemini'::text))$c$,
        $d$ALTER TABLE public.ai_model_catalog ADD CONSTRAINT chk_ai_cat_provider CHECK (provider = 'gemini');$d$
    );
    PERFORM pg_temp._ai_ensure_constraint(
        v_mig, 'public.ai_model_catalog'::regclass, 'chk_ai_cat_metadata_bounds',
        'CHECK ((((display_name IS NULL) OR (char_length(display_name) <= 120)) AND ((description IS NULL) OR (char_length(description) <= 1000)) AND (COALESCE(array_length(supported_methods, 1), 0) <= 20) AND ((input_token_limit IS NULL) OR (input_token_limit >= 0)) AND ((output_token_limit IS NULL) OR (output_token_limit >= 0)) AND (jsonb_typeof(raw_metadata) = ''object''::text) AND (octet_length((raw_metadata)::text) <= 2048)))',
        $d$ALTER TABLE public.ai_model_catalog ADD CONSTRAINT chk_ai_cat_metadata_bounds CHECK (
            (display_name IS NULL OR char_length(display_name) <= 120)
            AND (description IS NULL OR char_length(description) <= 1000)
            AND COALESCE(array_length(supported_methods, 1), 0) <= 20
            AND (input_token_limit IS NULL OR input_token_limit >= 0)
            AND (output_token_limit IS NULL OR output_token_limit >= 0)
            AND jsonb_typeof(raw_metadata) = 'object'
            AND octet_length(raw_metadata::text) <= 2048
        );$d$
    );
    PERFORM pg_temp._ai_ensure_constraint(
        v_mig, 'public.ai_model_catalog'::regclass, 'chk_ai_cat_availability',
        $c$CHECK ((availability_status = ANY (ARRAY['available'::text, 'unavailable'::text])))$c$,
        $d$ALTER TABLE public.ai_model_catalog ADD CONSTRAINT chk_ai_cat_availability CHECK (availability_status = ANY (ARRAY['available','unavailable']));$d$
    );
    PERFORM pg_temp._ai_ensure_constraint(
        v_mig, 'public.ai_model_catalog'::regclass, 'chk_ai_cat_health',
        $c$CHECK ((health_status = ANY (ARRAY['untested'::text, 'healthy'::text, 'degraded'::text, 'error'::text, 'timeout'::text])))$c$,
        $d$ALTER TABLE public.ai_model_catalog ADD CONSTRAINT chk_ai_cat_health CHECK (health_status = ANY (ARRAY['untested','healthy','degraded','error','timeout']));$d$
    );
    PERFORM pg_temp._ai_ensure_constraint(
        v_mig, 'public.ai_model_catalog'::regclass, 'chk_ai_cat_approval',
        $c$CHECK ((approval_status = ANY (ARRAY['candidate'::text, 'approved'::text, 'rejected'::text])))$c$,
        $d$ALTER TABLE public.ai_model_catalog ADD CONSTRAINT chk_ai_cat_approval CHECK (approval_status = ANY (ARRAY['candidate','approved','rejected']));$d$
    );
    PERFORM pg_temp._ai_ensure_constraint(
        v_mig, 'public.ai_model_catalog'::regclass, 'chk_ai_cat_usage_role',
        $c$CHECK ((usage_role = ANY (ARRAY['primary'::text, 'fallback'::text, 'unused'::text])))$c$,
        $d$ALTER TABLE public.ai_model_catalog ADD CONSTRAINT chk_ai_cat_usage_role CHECK (usage_role = ANY (ARRAY['primary','fallback','unused']));$d$
    );
    PERFORM pg_temp._ai_ensure_constraint(
        v_mig, 'public.ai_model_catalog'::regclass, 'chk_ai_cat_category',
        $c$CHECK ((category = ANY (ARRAY['unclassified'::text, 'flagship'::text, 'balanced'::text, 'fast'::text, 'experimental'::text])))$c$,
        $d$ALTER TABLE public.ai_model_catalog ADD CONSTRAINT chk_ai_cat_category CHECK (category = ANY (ARRAY['unclassified','flagship','balanced','fast','experimental']));$d$
    );
    PERFORM pg_temp._ai_ensure_constraint(
        v_mig, 'public.ai_model_catalog'::regclass, 'chk_ai_cat_category_source',
        $c$CHECK ((category_source = ANY (ARRAY['unassigned'::text, 'manual'::text])))$c$,
        $d$ALTER TABLE public.ai_model_catalog ADD CONSTRAINT chk_ai_cat_category_source CHECK (category_source = ANY (ARRAY['unassigned','manual']));$d$
    );
    PERFORM pg_temp._ai_ensure_constraint(
        v_mig, 'public.ai_model_catalog'::regclass, 'chk_ai_cat_approved_use_cases',
        'CHECK (ai_use_cases_are_valid(approved_use_cases))',
        'ALTER TABLE public.ai_model_catalog ADD CONSTRAINT chk_ai_cat_approved_use_cases CHECK (public.ai_use_cases_are_valid(approved_use_cases));'
    );
    PERFORM pg_temp._ai_ensure_constraint(
        v_mig, 'public.ai_model_catalog'::regclass, 'chk_ai_cat_note_bounds',
        'CHECK ((((ocr_verification_note IS NULL) OR (char_length(ocr_verification_note) <= 500)) AND ((audio_verification_note IS NULL) OR (char_length(audio_verification_note) <= 500)) AND ((approval_note IS NULL) OR (char_length(approval_note) <= 500)) AND ((last_error IS NULL) OR (char_length(last_error) <= 500)) AND ((last_latency_ms IS NULL) OR (last_latency_ms >= 0))))',
        $d$ALTER TABLE public.ai_model_catalog ADD CONSTRAINT chk_ai_cat_note_bounds CHECK (
            (ocr_verification_note IS NULL OR char_length(ocr_verification_note) <= 500)
            AND (audio_verification_note IS NULL OR char_length(audio_verification_note) <= 500)
            AND (approval_note IS NULL OR char_length(approval_note) <= 500)
            AND (last_error IS NULL OR char_length(last_error) <= 500)
            AND (last_latency_ms IS NULL OR last_latency_ms >= 0)
        );$d$
    );

    PERFORM pg_temp._ai_ensure_index(
        v_mig, 'public', 'idx_ai_model_catalog_queue',
        'CREATE INDEX idx_ai_model_catalog_queue ON public.ai_model_catalog USING btree (availability_status, approval_status, last_tested_at NULLS FIRST)',
        'CREATE INDEX idx_ai_model_catalog_queue ON public.ai_model_catalog (availability_status, approval_status, last_tested_at NULLS FIRST);'
    );
    PERFORM pg_temp._ai_ensure_policy(
        v_mig, 'public', 'ai_model_catalog', 'ai_model_catalog_auth_select',
        'PERMISSIVE', 'SELECT', ARRAY['authenticated'], 'true', NULL,
        'CREATE POLICY ai_model_catalog_auth_select ON public.ai_model_catalog FOR SELECT TO authenticated USING (true);'
    );
    PERFORM pg_temp._ai_ensure_trigger(
        v_mig, 'public.ai_model_catalog'::regclass, 'trg_ai_model_catalog_updated_at',
        'CREATE TRIGGER trg_ai_model_catalog_updated_at BEFORE UPDATE ON public.ai_model_catalog FOR EACH ROW EXECUTE FUNCTION public.ai_set_updated_at()',
        'CREATE TRIGGER trg_ai_model_catalog_updated_at BEFORE UPDATE ON public.ai_model_catalog FOR EACH ROW EXECUTE FUNCTION public.ai_set_updated_at();'
    );

    -- 4.2 public.ai_model_test_runs (Testhistorie inkl. audio_http_status)
    PERFORM pg_temp._ai_ensure_table(
        v_mig, 'public', 'ai_model_test_runs',
        '[
            {"name":"id","type":"uuid","nullable":"NO"},
            {"name":"sync_run_id","type":"uuid","nullable":"NO"},
            {"name":"trigger_source","type":"text","nullable":"NO"},
            {"name":"model_id","type":"text","nullable":"NO"},
            {"name":"tested_at","type":"timestamp with time zone","nullable":"NO"},
            {"name":"api_accessible","type":"boolean","nullable":"YES"},
            {"name":"health_status","type":"text","nullable":"NO"},
            {"name":"http_status","type":"integer","nullable":"YES"},
            {"name":"text_test_ok","type":"boolean","nullable":"YES"},
            {"name":"json_test_ok","type":"boolean","nullable":"YES"},
            {"name":"audio_http_status","type":"integer","nullable":"YES"},
            {"name":"audio_api_accessible","type":"boolean","nullable":"YES"},
            {"name":"latency_ms","type":"integer","nullable":"YES"},
            {"name":"error_message","type":"text","nullable":"YES"}
        ]'::jsonb,
        ARRAY[
            'FOREIGN KEY (model_id) REFERENCES ai_model_catalog(model_id) ON DELETE CASCADE',
            'PRIMARY KEY (id)'
        ],
        true, false,
        ARRAY[
            'authenticated:SELECT',
            'service_role:DELETE','service_role:INSERT','service_role:SELECT','service_role:UPDATE'
        ],
        $ddl$
CREATE TABLE public.ai_model_test_runs (
    id                   uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    sync_run_id          uuid        NOT NULL,
    trigger_source       text        NOT NULL,
    model_id             text        NOT NULL REFERENCES public.ai_model_catalog(model_id) ON DELETE CASCADE,
    tested_at            timestamptz NOT NULL DEFAULT now(),
    api_accessible       boolean,
    health_status        text        NOT NULL,
    http_status          integer,
    text_test_ok         boolean,
    json_test_ok         boolean,
    audio_http_status    integer,
    audio_api_accessible boolean,
    latency_ms           integer,
    error_message        text
);
        $ddl$,
        'ALTER TABLE public.ai_model_test_runs ENABLE ROW LEVEL SECURITY; REVOKE ALL ON TABLE public.ai_model_test_runs FROM PUBLIC, anon, authenticated, service_role; GRANT SELECT ON TABLE public.ai_model_test_runs TO authenticated; GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.ai_model_test_runs TO service_role;'
    );

    PERFORM pg_temp._ai_ensure_constraint(
        v_mig, 'public.ai_model_test_runs'::regclass, 'chk_ai_test_runs_trigger_source',
        $c$CHECK ((trigger_source = ANY (ARRAY['cron'::text, 'admin_manual'::text, 'single_model'::text, 'ocr_verification'::text, 'audio_verification'::text])))$c$,
        $d$ALTER TABLE public.ai_model_test_runs ADD CONSTRAINT chk_ai_test_runs_trigger_source CHECK (trigger_source = ANY (ARRAY['cron','admin_manual','single_model','ocr_verification','audio_verification']));$d$
    );
    PERFORM pg_temp._ai_ensure_constraint(
        v_mig, 'public.ai_model_test_runs'::regclass, 'chk_ai_test_runs_health',
        $c$CHECK ((health_status = ANY (ARRAY['untested'::text, 'healthy'::text, 'degraded'::text, 'error'::text, 'timeout'::text])))$c$,
        $d$ALTER TABLE public.ai_model_test_runs ADD CONSTRAINT chk_ai_test_runs_health CHECK (health_status = ANY (ARRAY['untested','healthy','degraded','error','timeout']));$d$
    );
    PERFORM pg_temp._ai_ensure_constraint(
        v_mig, 'public.ai_model_test_runs'::regclass, 'chk_ai_test_runs_bounds',
        'CHECK ((((latency_ms IS NULL) OR (latency_ms >= 0)) AND ((error_message IS NULL) OR (char_length(error_message) <= 500))))',
        $d$ALTER TABLE public.ai_model_test_runs ADD CONSTRAINT chk_ai_test_runs_bounds CHECK ((latency_ms IS NULL OR latency_ms >= 0) AND (error_message IS NULL OR char_length(error_message) <= 500));$d$
    );

    PERFORM pg_temp._ai_ensure_index(
        v_mig, 'public', 'idx_ai_model_test_runs_model_time',
        'CREATE INDEX idx_ai_model_test_runs_model_time ON public.ai_model_test_runs USING btree (model_id, tested_at DESC)',
        'CREATE INDEX idx_ai_model_test_runs_model_time ON public.ai_model_test_runs (model_id, tested_at DESC);'
    );
    PERFORM pg_temp._ai_ensure_index(
        v_mig, 'public', 'idx_ai_model_test_runs_tested_at',
        'CREATE INDEX idx_ai_model_test_runs_tested_at ON public.ai_model_test_runs USING btree (tested_at DESC)',
        'CREATE INDEX idx_ai_model_test_runs_tested_at ON public.ai_model_test_runs (tested_at DESC);'
    );
    PERFORM pg_temp._ai_ensure_policy(
        v_mig, 'public', 'ai_model_test_runs', 'ai_model_test_runs_auth_select',
        'PERMISSIVE', 'SELECT', ARRAY['authenticated'], 'true', NULL,
        'CREATE POLICY ai_model_test_runs_auth_select ON public.ai_model_test_runs FOR SELECT TO authenticated USING (true);'
    );

    -- 4.3 public.ai_production_config (einzige verbindliche produktive Konfiguration)
    PERFORM pg_temp._ai_ensure_table(
        v_mig, 'public', 'ai_production_config',
        '[
            {"name":"id","type":"smallint","nullable":"NO"},
            {"name":"primary_model","type":"text","nullable":"NO"},
            {"name":"fallback_chain","type":"ARRAY","nullable":"NO"},
            {"name":"use_case_overrides","type":"jsonb","nullable":"NO"},
            {"name":"transition_config","type":"jsonb","nullable":"NO"},
            {"name":"transition_audit_log","type":"jsonb","nullable":"NO"},
            {"name":"config_version","type":"integer","nullable":"NO"},
            {"name":"updated_by","type":"uuid","nullable":"YES"},
            {"name":"updated_by_name","type":"text","nullable":"YES"},
            {"name":"updated_at","type":"timestamp with time zone","nullable":"NO"}
        ]'::jsonb,
        ARRAY[
            'FOREIGN KEY (primary_model) REFERENCES ai_model_catalog(model_id)',
            'PRIMARY KEY (id)'
        ],
        true, false,
        ARRAY[
            'authenticated:SELECT',
            'service_role:DELETE','service_role:INSERT','service_role:SELECT','service_role:UPDATE'
        ],
        $ddl$
CREATE TABLE public.ai_production_config (
    id                   smallint    PRIMARY KEY DEFAULT 1,
    primary_model        text        NOT NULL REFERENCES public.ai_model_catalog(model_id),
    fallback_chain       text[]      NOT NULL DEFAULT '{}'::text[],
    use_case_overrides   jsonb       NOT NULL DEFAULT '{"general_text":{"primary_model":null,"fallback_chain":null},"structured_json":{"primary_model":null,"fallback_chain":null},"ocr_vision":{"primary_model":null,"fallback_chain":null},"audio_transcription":{"primary_model":null,"fallback_chain":null}}'::jsonb,
    transition_config    jsonb       NOT NULL,
    transition_audit_log jsonb       NOT NULL DEFAULT '[]'::jsonb,
    config_version       integer     NOT NULL DEFAULT 1,
    updated_by           uuid,
    updated_by_name      text,
    updated_at           timestamptz NOT NULL DEFAULT now()
);
        $ddl$,
        'ALTER TABLE public.ai_production_config ENABLE ROW LEVEL SECURITY; REVOKE ALL ON TABLE public.ai_production_config FROM PUBLIC, anon, authenticated, service_role; GRANT SELECT ON TABLE public.ai_production_config TO authenticated; GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.ai_production_config TO service_role;'
    );

    PERFORM pg_temp._ai_ensure_constraint(
        v_mig, 'public.ai_production_config'::regclass, 'chk_ai_prod_singleton',
        'CHECK ((id = 1))',
        'ALTER TABLE public.ai_production_config ADD CONSTRAINT chk_ai_prod_singleton CHECK (id = 1);'
    );
    PERFORM pg_temp._ai_ensure_constraint(
        v_mig, 'public.ai_production_config'::regclass, 'chk_ai_prod_version_pos',
        'CHECK ((config_version >= 1))',
        'ALTER TABLE public.ai_production_config ADD CONSTRAINT chk_ai_prod_version_pos CHECK (config_version >= 1);'
    );
    PERFORM pg_temp._ai_ensure_constraint(
        v_mig, 'public.ai_production_config'::regclass, 'chk_ai_prod_primary_not_in_fallback',
        'CHECK ((NOT (primary_model = ANY (fallback_chain))))',
        'ALTER TABLE public.ai_production_config ADD CONSTRAINT chk_ai_prod_primary_not_in_fallback CHECK (NOT (primary_model = ANY (fallback_chain)));'
    );
    PERFORM pg_temp._ai_ensure_constraint(
        v_mig, 'public.ai_production_config'::regclass, 'chk_ai_prod_fallback_unique',
        'CHECK (ai_array_is_unique(fallback_chain))',
        'ALTER TABLE public.ai_production_config ADD CONSTRAINT chk_ai_prod_fallback_unique CHECK (public.ai_array_is_unique(fallback_chain));'
    );
    PERFORM pg_temp._ai_ensure_constraint(
        v_mig, 'public.ai_production_config'::regclass, 'chk_ai_prod_overrides_valid',
        'CHECK (ai_validate_use_case_overrides(use_case_overrides))',
        'ALTER TABLE public.ai_production_config ADD CONSTRAINT chk_ai_prod_overrides_valid CHECK (public.ai_validate_use_case_overrides(use_case_overrides));'
    );
    PERFORM pg_temp._ai_ensure_constraint(
        v_mig, 'public.ai_production_config'::regclass, 'chk_ai_prod_transition_valid',
        'CHECK (ai_validate_transition_config(transition_config))',
        'ALTER TABLE public.ai_production_config ADD CONSTRAINT chk_ai_prod_transition_valid CHECK (public.ai_validate_transition_config(transition_config));'
    );
    PERFORM pg_temp._ai_ensure_constraint(
        v_mig, 'public.ai_production_config'::regclass, 'chk_ai_prod_transition_audit_array',
        $c$CHECK ((jsonb_typeof(transition_audit_log) = 'array'::text))$c$,
        $d$ALTER TABLE public.ai_production_config ADD CONSTRAINT chk_ai_prod_transition_audit_array CHECK (jsonb_typeof(transition_audit_log) = 'array');$d$
    );

    PERFORM pg_temp._ai_ensure_policy(
        v_mig, 'public', 'ai_production_config', 'ai_production_config_auth_select',
        'PERMISSIVE', 'SELECT', ARRAY['authenticated'], 'true', NULL,
        'CREATE POLICY ai_production_config_auth_select ON public.ai_production_config FOR SELECT TO authenticated USING (true);'
    );
    PERFORM pg_temp._ai_ensure_trigger(
        v_mig, 'public.ai_production_config'::regclass, 'trg_ai_production_config_updated_at',
        'CREATE TRIGGER trg_ai_production_config_updated_at BEFORE UPDATE ON public.ai_production_config FOR EACH ROW EXECUTE FUNCTION public.ai_set_updated_at()',
        'CREATE TRIGGER trg_ai_production_config_updated_at BEFORE UPDATE ON public.ai_production_config FOR EACH ROW EXECUTE FUNCTION public.ai_set_updated_at();'
    );

    -- 4.4 public.ai_cron_sync_receipts (HMAC-Replay-Schutz, nur service_role)
    PERFORM pg_temp._ai_ensure_table(
        v_mig, 'public', 'ai_cron_sync_receipts',
        '[
            {"name":"request_id","type":"uuid","nullable":"NO"},
            {"name":"received_at","type":"timestamp with time zone","nullable":"NO"},
            {"name":"sync_run_id","type":"uuid","nullable":"NO"},
            {"name":"payload_sha256","type":"text","nullable":"NO"},
            {"name":"status","type":"text","nullable":"NO"}
        ]'::jsonb,
        ARRAY['PRIMARY KEY (request_id)'],
        true, true,
        ARRAY[
            'service_role:DELETE','service_role:INSERT','service_role:SELECT','service_role:UPDATE'
        ],
        $ddl$
CREATE TABLE public.ai_cron_sync_receipts (
    request_id     uuid        PRIMARY KEY,
    received_at    timestamptz NOT NULL DEFAULT now(),
    sync_run_id    uuid        NOT NULL,
    payload_sha256 text        NOT NULL,
    status         text        NOT NULL DEFAULT 'processed'
);
        $ddl$,
        'ALTER TABLE public.ai_cron_sync_receipts ENABLE ROW LEVEL SECURITY; ALTER TABLE public.ai_cron_sync_receipts FORCE ROW LEVEL SECURITY; REVOKE ALL ON TABLE public.ai_cron_sync_receipts FROM PUBLIC, anon, authenticated, service_role; GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.ai_cron_sync_receipts TO service_role;'
    );

    PERFORM pg_temp._ai_ensure_constraint(
        v_mig, 'public.ai_cron_sync_receipts'::regclass, 'chk_ai_cron_receipts_sha256',
        $c$CHECK ((payload_sha256 ~ '^[0-9a-f]{64}$'::text))$c$,
        $d$ALTER TABLE public.ai_cron_sync_receipts ADD CONSTRAINT chk_ai_cron_receipts_sha256 CHECK (payload_sha256 ~ '^[0-9a-f]{64}$');$d$
    );
    PERFORM pg_temp._ai_ensure_constraint(
        v_mig, 'public.ai_cron_sync_receipts'::regclass, 'chk_ai_cron_receipts_status',
        $c$CHECK ((status = 'processed'::text))$c$,
        $d$ALTER TABLE public.ai_cron_sync_receipts ADD CONSTRAINT chk_ai_cron_receipts_status CHECK (status = 'processed');$d$
    );
    PERFORM pg_temp._ai_ensure_index(
        v_mig, 'public', 'idx_ai_cron_sync_receipts_received_at',
        'CREATE INDEX idx_ai_cron_sync_receipts_received_at ON public.ai_cron_sync_receipts USING btree (received_at)',
        'CREATE INDEX idx_ai_cron_sync_receipts_received_at ON public.ai_cron_sync_receipts (received_at);'
    );
END;
$tables$;

-- ==============================================================================
-- 5. TRANSITION-TRIGGER, INTERNE, SERVICE-, ADMIN- & RUNTIME-FUNKTIONEN
-- ==============================================================================
DO $funcs_gov$
DECLARE
    v_mig CONSTANT text := '20261228_ai_model_governance';
BEGIN
    -- 5.0 Trigger-Funktion: Erzwingt allgemeine 14-Tage-Grenze, Katalog-Existenz
    --     und Verbot einer nachträglichen Transition-Erweiterung (K1 + Befund #4)
    PERFORM pg_temp._ai_ensure_function(
        v_mig, 'public', 'ai_enforce_production_transition_rules', '', 'trigger', true, 'v',
        ARRAY['search_path=public, pg_temp'],
        '{}'::text[],
        $ddl$
CREATE FUNCTION public.ai_enforce_production_transition_rules()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
    v_uc       text;
    v_new_tc   jsonb;
    v_old_tc   jsonb;
    v_new_mode text;
    v_old_mode text;
    v_new_arr  text[];
    v_old_arr  text[];
    v_ov_entry jsonb;
    v_ov_prim  text;
    v_ov_fb    text[];
    v_m        text;
BEGIN
    -- 1. Globale fallback_chain muss im Katalog existieren
    FOREACH v_m IN ARRAY COALESCE(NEW.fallback_chain, '{}'::text[]) LOOP
        IF NOT EXISTS (SELECT 1 FROM public.ai_model_catalog WHERE model_id = v_m) THEN
            RAISE EXCEPTION 'UNKNOWN_MODEL_IN_PRODUCTION_CONFIG: %', v_m;
        END IF;
    END LOOP;

    -- 2. Pro Einsatzbereich Transition- & Override-Regeln prüfen
    FOREACH v_uc IN ARRAY ARRAY['general_text','structured_json','ocr_vision','audio_transcription'] LOOP
        v_new_tc   := NEW.transition_config -> v_uc;
        v_new_mode := v_new_tc ->> 'mode';

        SELECT COALESCE(array_agg(value), '{}'::text[])
        INTO v_new_arr
        FROM jsonb_array_elements_text(v_new_tc -> 'allowed_models');

        IF v_new_mode = 'transition' THEN
            IF (v_new_tc ->> 'expires_at')::timestamptz > (now() + interval '14 days') THEN
                RAISE EXCEPTION 'TRANSITION_WINDOW_EXCEEDS_14_DAYS: %', v_uc;
            END IF;
        END IF;

        FOREACH v_m IN ARRAY v_new_arr LOOP
            IF NOT EXISTS (SELECT 1 FROM public.ai_model_catalog WHERE model_id = v_m) THEN
                RAISE EXCEPTION 'UNKNOWN_TRANSITION_MODEL: %', v_m;
            END IF;
        END LOOP;

        IF TG_OP = 'UPDATE' THEN
            v_old_tc   := OLD.transition_config -> v_uc;
            v_old_mode := v_old_tc ->> 'mode';
            SELECT COALESCE(array_agg(value), '{}'::text[])
            INTO v_old_arr
            FROM jsonb_array_elements_text(v_old_tc -> 'allowed_models');

            IF v_old_mode = 'strict' AND v_new_mode = 'transition' THEN
                RAISE EXCEPTION 'TRANSITION_EXPANSION_FORBIDDEN: %', v_uc;
            END IF;

            IF v_new_mode = 'transition' AND NOT (v_new_arr <@ v_old_arr) THEN
                RAISE EXCEPTION 'TRANSITION_EXPANSION_FORBIDDEN: %', v_uc;
            END IF;
        END IF;

        v_ov_entry := NEW.use_case_overrides -> v_uc;
        IF jsonb_typeof(v_ov_entry -> 'primary_model') = 'string' THEN
            v_ov_prim := v_ov_entry ->> 'primary_model';
            IF NOT EXISTS (SELECT 1 FROM public.ai_model_catalog WHERE model_id = v_ov_prim) THEN
                RAISE EXCEPTION 'UNKNOWN_MODEL_IN_PRODUCTION_CONFIG: %', v_ov_prim;
            END IF;
        END IF;

        IF jsonb_typeof(v_ov_entry -> 'fallback_chain') = 'array' THEN
            SELECT COALESCE(array_agg(value), '{}'::text[])
            INTO v_ov_fb
            FROM jsonb_array_elements_text(v_ov_entry -> 'fallback_chain');
            FOREACH v_m IN ARRAY v_ov_fb LOOP
                IF NOT EXISTS (SELECT 1 FROM public.ai_model_catalog WHERE model_id = v_m) THEN
                    RAISE EXCEPTION 'UNKNOWN_MODEL_IN_PRODUCTION_CONFIG: %', v_m;
                END IF;
            END LOOP;
        END IF;
    END LOOP;

    RETURN NEW;
END;
$fn$;
        $ddl$,
        'REVOKE ALL ON FUNCTION public.ai_enforce_production_transition_rules() FROM PUBLIC, anon, authenticated, service_role;'
    );

    PERFORM pg_temp._ai_ensure_trigger(
        v_mig, 'public.ai_production_config'::regclass, 'trg_ai_production_config_enforce_transition',
        'CREATE TRIGGER trg_ai_production_config_enforce_transition BEFORE INSERT OR UPDATE ON public.ai_production_config FOR EACH ROW EXECUTE FUNCTION public.ai_enforce_production_transition_rules()',
        'CREATE TRIGGER trg_ai_production_config_enforce_transition BEFORE INSERT OR UPDATE ON public.ai_production_config FOR EACH ROW EXECUTE FUNCTION public.ai_enforce_production_transition_rules();'
    );

    -- 5.1 Strikte Eignungsprüfung (NULL konsequent als NICHT nachgewiesen – T25;
    --     K3: audio_transcription OHNE zusätzlichen text_test_ok-Zwang!)
    PERFORM pg_temp._ai_ensure_function(
        v_mig, 'public', '_check_model_strict_eligibility', 'p_model_id text, p_use_case text', 'boolean', true, 's',
        ARRAY['search_path=public, pg_temp'],
        '{}'::text[],
        $ddl$
CREATE FUNCTION public._check_model_strict_eligibility(p_model_id text, p_use_case text)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
    v_m public.ai_model_catalog%ROWTYPE;
BEGIN
    IF p_model_id IS NULL OR p_use_case NOT IN ('general_text','structured_json','ocr_vision','audio_transcription') THEN
        RETURN false;
    END IF;

    SELECT * INTO v_m FROM public.ai_model_catalog WHERE model_id = p_model_id;
    IF NOT FOUND THEN
        RETURN false;
    END IF;

    IF v_m.availability_status <> 'available'
       OR v_m.api_accessible IS NOT TRUE
       OR v_m.approval_status <> 'approved'
       OR NOT (p_use_case = ANY (v_m.approved_use_cases)) THEN
        RETURN false;
    END IF;

    CASE p_use_case
        WHEN 'general_text' THEN
            RETURN v_m.text_test_ok IS TRUE;
        WHEN 'structured_json' THEN
            RETURN v_m.text_test_ok IS TRUE AND v_m.json_test_ok IS TRUE;
        WHEN 'ocr_vision' THEN
            RETURN v_m.text_test_ok IS TRUE AND v_m.json_test_ok IS TRUE AND v_m.ocr_verified IS TRUE;
        WHEN 'audio_transcription' THEN
            RETURN v_m.audio_api_accessible IS TRUE AND v_m.audio_test_ok IS TRUE;
        ELSE
            RETURN false;
    END CASE;
END;
$fn$;
        $ddl$,
        'REVOKE ALL ON FUNCTION public._check_model_strict_eligibility(text, text) FROM PUBLIC, anon, authenticated, service_role;'
    );

    -- 5.2 Atomare Berechnung von usage_role aus ai_production_config
    PERFORM pg_temp._ai_ensure_function(
        v_mig, 'public', '_sync_usage_roles_internal', '', 'void', true, 'v',
        ARRAY['search_path=public, pg_temp'],
        '{}'::text[],
        $ddl$
CREATE FUNCTION public._sync_usage_roles_internal()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
    v_cfg       public.ai_production_config%ROWTYPE;
    v_primaries text[] := '{}'::text[];
    v_fallbacks text[] := '{}'::text[];
    v_uc        text;
    v_entry     jsonb;
    v_arr       text[];
BEGIN
    SELECT * INTO v_cfg FROM public.ai_production_config WHERE id = 1;
    IF NOT FOUND THEN
        RETURN;
    END IF;

    v_primaries := array_append(v_primaries, v_cfg.primary_model);
    v_fallbacks := v_fallbacks || COALESCE(v_cfg.fallback_chain, '{}'::text[]);

    FOREACH v_uc IN ARRAY ARRAY['general_text','structured_json','ocr_vision','audio_transcription'] LOOP
        v_entry := v_cfg.use_case_overrides -> v_uc;
        IF jsonb_typeof(v_entry -> 'primary_model') = 'string' THEN
            v_primaries := array_append(v_primaries, v_entry ->> 'primary_model');
        END IF;
        IF jsonb_typeof(v_entry -> 'fallback_chain') = 'array' THEN
            SELECT COALESCE(array_agg(value), '{}'::text[])
            INTO v_arr
            FROM jsonb_array_elements_text(v_entry -> 'fallback_chain');
            v_fallbacks := v_fallbacks || v_arr;
        END IF;
    END LOOP;

    UPDATE public.ai_model_catalog m
       SET usage_role = CASE
           WHEN m.model_id = ANY (v_primaries) THEN 'primary'
           WHEN m.model_id = ANY (v_fallbacks) THEN 'fallback'
           ELSE 'unused'
       END
     WHERE m.usage_role IS DISTINCT FROM CASE
           WHEN m.model_id = ANY (v_primaries) THEN 'primary'
           WHEN m.model_id = ANY (v_fallbacks) THEN 'fallback'
           ELSE 'unused'
       END;
END;
$fn$;
        $ddl$,
        'REVOKE ALL ON FUNCTION public._sync_usage_roles_internal() FROM PUBLIC, anon, authenticated, service_role;'
    );

    -- 5.3 Transaktionssichere Kompatibilitätsprojektion nach system_app_configs (T17)
    PERFORM pg_temp._ai_ensure_function(
        v_mig, 'public', '_refresh_ai_compat_projections', 'p_workers_ai_report jsonb', 'void', true, 'v',
        ARRAY['search_path=public, pg_temp'],
        '{}'::text[],
        $ddl$
CREATE FUNCTION public._refresh_ai_compat_projections(p_workers_ai_report jsonb DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
    v_cfg           public.ai_production_config%ROWTYPE;
    v_now           timestamptz := now();
    v_chain         text[];
    v_models_json   jsonb;
    v_existing_raw  text;
    v_existing_json jsonb := '{}'::jsonb;
    v_workers_json  jsonb := '[]'::jsonb;
    v_w_tested      integer := 0;
    v_w_healthy     integer := 0;
    v_healthy_cnt   integer := 0;
    v_tested_cnt    integer := 0;
    v_projection    jsonb;
BEGIN
    SELECT * INTO v_cfg FROM public.ai_production_config WHERE id = 1;
    IF NOT FOUND THEN
        RETURN;
    END IF;

    v_chain := ARRAY[v_cfg.primary_model] || COALESCE(v_cfg.fallback_chain, '{}'::text[]);

    SELECT
        COALESCE(
            jsonb_agg(
                jsonb_build_object(
                    'name',                m.model_id,
                    'status',              m.health_status,
                    'availability_status', m.availability_status,
                    'approval_status',     m.approval_status,
                    'usage_role',          m.usage_role,
                    'is_alias',            m.is_alias,
                    'retirement_date',     m.retirement_date,
                    'latencyMs',           COALESCE(m.last_latency_ms, 0),
                    'error',               m.last_error
                )
                ORDER BY
                    CASE m.usage_role WHEN 'primary' THEN 0 WHEN 'fallback' THEN 1 ELSE 2 END,
                    m.model_id
            ),
            '[]'::jsonb
        ),
        count(*) FILTER (WHERE m.health_status = 'healthy')::integer,
        count(*) FILTER (WHERE m.last_tested_at IS NOT NULL)::integer
    INTO v_models_json, v_healthy_cnt, v_tested_cnt
    FROM public.ai_model_catalog m
    WHERE m.availability_status = 'available' OR m.usage_role <> 'unused';

    IF p_workers_ai_report IS NOT NULL AND jsonb_typeof(p_workers_ai_report) = 'array' THEN
        v_workers_json := p_workers_ai_report;
        v_w_tested := jsonb_array_length(v_workers_json);
        SELECT count(*)::integer INTO v_w_healthy
        FROM jsonb_array_elements(v_workers_json) AS w(e)
        WHERE w.e ->> 'status' = 'healthy';
    ELSE
        SELECT value INTO v_existing_raw
        FROM public.system_app_configs
        WHERE key = 'ai_model_health';
        IF v_existing_raw IS NOT NULL THEN
            BEGIN
                v_existing_json := v_existing_raw::jsonb;
            EXCEPTION WHEN OTHERS THEN
                v_existing_json := '{}'::jsonb;
            END;
            IF jsonb_typeof(v_existing_json -> 'workers_ai_models') = 'array' THEN
                v_workers_json := v_existing_json -> 'workers_ai_models';
                v_w_tested := COALESCE((v_existing_json ->> 'workers_ai_tested_count')::integer, jsonb_array_length(v_workers_json));
                v_w_healthy := COALESCE((v_existing_json ->> 'workers_ai_healthy_count')::integer, 0);
            END IF;
        END IF;
    END IF;

    v_projection := jsonb_build_object(
        'schema_version',           'governance_v3.1.6_compat',
        'tested_at',                v_now,
        'config_version',           v_cfg.config_version,
        'primary_model',            v_cfg.primary_model,
        'recommended_chain',        to_jsonb(v_chain),
        'tested_count',             v_tested_cnt,
        'healthy_count',            v_healthy_cnt,
        'models',                   v_models_json,
        'workers_ai_models',        v_workers_json,
        'workers_ai_tested_count',  v_w_tested,
        'workers_ai_healthy_count', v_w_healthy
    );

    INSERT INTO public.system_app_configs (key, value, category, description, updated_at)
    VALUES (
        'ai_primary_model',
        v_cfg.primary_model,
        'ai_system',
        'Read-Only Kompatibilitätsprojektion aus ai_production_config',
        v_now
    )
    ON CONFLICT (key) DO UPDATE SET
        value       = EXCLUDED.value,
        category    = EXCLUDED.category,
        description = EXCLUDED.description,
        updated_at  = EXCLUDED.updated_at;

    INSERT INTO public.system_app_configs (key, value, category, description, updated_at)
    VALUES (
        'ai_model_health',
        v_projection::text,
        'ai_system',
        'Read-Only Kompatibilitätsprojektion aus ai_production_config & ai_model_catalog',
        v_now
    )
    ON CONFLICT (key) DO UPDATE SET
        value       = EXCLUDED.value,
        category    = EXCLUDED.category,
        description = EXCLUDED.description,
        updated_at  = EXCLUDED.updated_at;
END;
$fn$;
        $ddl$,
        'REVOKE ALL ON FUNCTION public._refresh_ai_compat_projections(jsonb) FROM PUBLIC, anon, authenticated, service_role;'
    );

    -- 5.4 Interner Katalog-Sync (K2 HTTP-Matrix inkl. audio_http_status,
    --     K4 getrennte Alarmierung für Strict- & zulässige Übergangs-Fallbacks)
    PERFORM pg_temp._ai_ensure_function(
        v_mig, 'public', '_sync_ai_model_catalog_internal',
        'p_sync_run_id uuid, p_trigger_source text, p_catalog_models jsonb, p_test_results jsonb, p_sync_complete boolean, p_workers_ai_report jsonb, p_sent_via text',
        'jsonb', true, 'v',
        ARRAY['search_path=public, pg_temp'],
        '{}'::text[],
        $ddl$
CREATE FUNCTION public._sync_ai_model_catalog_internal(
    p_sync_run_id       uuid,
    p_trigger_source    text,
    p_catalog_models    jsonb,
    p_test_results      jsonb,
    p_sync_complete     boolean,
    p_workers_ai_report jsonb DEFAULT NULL,
    p_sent_via          text  DEFAULT 'ai_governance_system'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
    v_now                timestamptz := now();
    v_seen_ids           text[] := '{}'::text[];
    v_upserted_cnt       integer := 0;
    v_unavailable_cnt    integer := 0;
    v_tests_cnt          integer := 0;
    v_item               jsonb;
    v_model_id           text;
    v_disp               text;
    v_desc               text;
    v_methods            text[];
    v_gen_ok             boolean;
    v_non_text           boolean;
    v_is_alias           boolean;
    v_in_lim             integer;
    v_out_lim            integer;
    v_raw_meta           jsonb;
    v_http_status        integer;
    v_health             text;
    v_text_ok            boolean;
    v_json_ok            boolean;
    v_audio_http_status  integer;
    v_audio_acc          boolean;
    v_new_audio_acc      boolean;
    v_latency            integer;
    v_err                text;
    v_new_api_acc        boolean;
    v_cfg                public.ai_production_config%ROWTYPE;
    v_prim_health        text;
    v_prim_avail         text;
    v_prim_err           text;
    v_prim_http          integer;
    v_replacement        text;
    v_replacement_mode   text;
    v_active_trans_ids   text[] := '{}'::text[];
    v_uc                 text;
    v_tc                 jsonb;
    v_tc_arr             text[];
    v_alert_logged       boolean := false;
    v_recent_primary     boolean := false;
    v_recent_chain       boolean := false;
BEGIN
    IF p_sync_run_id IS NULL THEN
        RAISE EXCEPTION 'INVALID_SYNC_RUN_ID';
    END IF;
    IF p_trigger_source NOT IN ('cron','admin_manual','single_model','ocr_verification','audio_verification') THEN
        RAISE EXCEPTION 'INVALID_TRIGGER_SOURCE';
    END IF;
    IF p_catalog_models IS NULL OR jsonb_typeof(p_catalog_models) <> 'array' OR octet_length(p_catalog_models::text) > 262144 THEN
        RAISE EXCEPTION 'INVALID_CATALOG_PAYLOAD';
    END IF;
    IF p_test_results IS NULL OR jsonb_typeof(p_test_results) <> 'array' OR octet_length(p_test_results::text) > 262144 THEN
        RAISE EXCEPTION 'INVALID_TEST_RESULTS_PAYLOAD';
    END IF;

    -- 1. Katalog-UPSERT (überschreibt NIEMALS manuelle Kategorie, is_alias, retirement_date,
    --    recommended_successor, Freigaben, OCR-/Audio-Abnahmen oder usage_role)
    FOR v_item IN SELECT value FROM jsonb_array_elements(p_catalog_models) LOOP
        IF jsonb_typeof(v_item) <> 'object' THEN
            CONTINUE;
        END IF;
        v_model_id := btrim(COALESCE(v_item ->> 'model_id', ''));
        IF NOT public.ai_is_safe_model_id(v_model_id) THEN
            CONTINUE;
        END IF;

        v_disp := NULLIF(left(regexp_replace(COALESCE(v_item ->> 'display_name', ''), E'[\\x00-\\x1F\\x7F]', '', 'g'), 120), '');
        v_desc := NULLIF(left(regexp_replace(COALESCE(v_item ->> 'description',  ''), E'[\\x00-\\x1F\\x7F]', '', 'g'), 1000), '');

        v_methods := '{}'::text[];
        IF jsonb_typeof(v_item -> 'supported_methods') = 'array' THEN
            SELECT COALESCE(array_agg(DISTINCT left(regexp_replace(m, E'[\\x00-\\x1F\\x7F]', '', 'g'), 64)), '{}'::text[])
            INTO v_methods
            FROM (
                SELECT value AS m
                FROM jsonb_array_elements_text(v_item -> 'supported_methods')
                LIMIT 20
            ) s
            WHERE btrim(m) <> '';
        END IF;

        v_gen_ok   := COALESCE(('generateContent' = ANY (v_methods)), false);
        v_non_text := CASE WHEN jsonb_typeof(v_item -> 'non_text_hint') = 'boolean' THEN (v_item ->> 'non_text_hint')::boolean ELSE false END;
        v_is_alias := CASE WHEN jsonb_typeof(v_item -> 'is_alias') = 'boolean' THEN (v_item ->> 'is_alias')::boolean ELSE false END;

        v_in_lim := CASE
            WHEN (v_item ->> 'input_token_limit') ~ '^\d+$' THEN LEAST((v_item ->> 'input_token_limit')::bigint, 2147483647)::integer
            ELSE NULL
        END;
        v_out_lim := CASE
            WHEN (v_item ->> 'output_token_limit') ~ '^\d+$' THEN LEAST((v_item ->> 'output_token_limit')::bigint, 2147483647)::integer
            ELSE NULL
        END;

        v_raw_meta := '{}'::jsonb;
        IF jsonb_typeof(v_item -> 'raw_metadata') = 'object' THEN
            SELECT COALESCE(jsonb_object_agg(k, v), '{}'::jsonb)
            INTO v_raw_meta
            FROM jsonb_each(v_item -> 'raw_metadata') AS t(k, v)
            WHERE k = ANY (ARRAY['version','temperature','topP','topK','thinking','maxTemperature'])
              AND jsonb_typeof(v) IN ('string','number','boolean','null');
            IF octet_length(v_raw_meta::text) > 2048 THEN
                v_raw_meta := '{}'::jsonb;
            END IF;
        END IF;

        INSERT INTO public.ai_model_catalog (
            model_id, provider, display_name, description,
            supported_methods, supports_generate_content, non_text_hint,
            is_alias,
            input_token_limit, output_token_limit, raw_metadata,
            availability_status, health_status, approval_status, usage_role,
            category, category_source,
            first_seen_at, last_seen_at, updated_at
        ) VALUES (
            v_model_id, 'gemini', v_disp, v_desc,
            v_methods, v_gen_ok, v_non_text,
            v_is_alias,
            v_in_lim, v_out_lim, v_raw_meta,
            'available', 'untested', 'candidate', 'unused',
            'unclassified', 'unassigned',
            v_now, v_now, v_now
        )
        ON CONFLICT (model_id) DO UPDATE SET
            display_name              = EXCLUDED.display_name,
            description               = EXCLUDED.description,
            supported_methods         = EXCLUDED.supported_methods,
            supports_generate_content = EXCLUDED.supports_generate_content,
            non_text_hint             = EXCLUDED.non_text_hint,
            input_token_limit         = EXCLUDED.input_token_limit,
            output_token_limit        = EXCLUDED.output_token_limit,
            raw_metadata              = EXCLUDED.raw_metadata,
            availability_status       = 'available',
            last_seen_at              = v_now,
            updated_at                = v_now;

        v_seen_ids := array_append(v_seen_ids, v_model_id);
        v_upserted_cnt := v_upserted_cnt + 1;
    END LOOP;

    -- 2. Fehlende Modelle NUR bei vollständigem Sync & nicht-leerem Katalog auf 'unavailable' setzen (T5)
    IF p_sync_complete IS TRUE AND array_length(v_seen_ids, 1) IS NOT NULL THEN
        UPDATE public.ai_model_catalog
           SET availability_status = 'unavailable',
               updated_at          = v_now
         WHERE provider = 'gemini'
           AND availability_status = 'available'
           AND NOT (model_id = ANY (v_seen_ids));
        GET DIAGNOSTICS v_unavailable_cnt = ROW_COUNT;
    END IF;

    -- 3. Testergebnisse gemäss HTTP-Fehlermatrix anwenden & in Historie speichern (T6, T28, K2)
    FOR v_item IN SELECT value FROM jsonb_array_elements(p_test_results) LOOP
        IF jsonb_typeof(v_item) <> 'object' THEN
            CONTINUE;
        END IF;
        v_model_id := btrim(COALESCE(v_item ->> 'model_id', ''));
        IF NOT public.ai_is_safe_model_id(v_model_id) THEN
            CONTINUE;
        END IF;
        IF NOT EXISTS (SELECT 1 FROM public.ai_model_catalog WHERE model_id = v_model_id) THEN
            CONTINUE;
        END IF;

        v_http_status := CASE
            WHEN (v_item ->> 'http_status') ~ '^\d+$' THEN (v_item ->> 'http_status')::integer
            ELSE NULL
        END;
        v_health := COALESCE(NULLIF(btrim(v_item ->> 'health_status'), ''), 'error');
        IF v_health NOT IN ('untested','healthy','degraded','error','timeout') THEN
            v_health := 'error';
        END IF;

        v_text_ok := CASE
            WHEN jsonb_typeof(v_item -> 'text_test_ok') = 'boolean' THEN (v_item ->> 'text_test_ok')::boolean
            ELSE NULL
        END;
        v_json_ok := CASE
            WHEN jsonb_typeof(v_item -> 'json_test_ok') = 'boolean' THEN (v_item ->> 'json_test_ok')::boolean
            ELSE NULL
        END;
        v_audio_http_status := CASE
            WHEN (v_item ->> 'audio_http_status') ~ '^\d+$' THEN (v_item ->> 'audio_http_status')::integer
            ELSE NULL
        END;
        v_audio_acc := CASE
            WHEN jsonb_typeof(v_item -> 'audio_api_accessible') = 'boolean' THEN (v_item ->> 'audio_api_accessible')::boolean
            ELSE NULL
        END;
        v_latency := CASE
            WHEN (v_item ->> 'latency_ms') ~ '^\d+$' THEN GREATEST((v_item ->> 'latency_ms')::integer, 0)
            ELSE NULL
        END;
        v_err := NULLIF(left(regexp_replace(COALESCE(v_item ->> 'error_message', ''), E'[\\x00-\\x1F\\x7F]', '', 'g'), 500), '');

        -- HTTP-Fehlermatrix (T28): nur 200 & 404 verändern api_accessible / bestehende Text-/JSON-Ergebnisse
        v_new_api_acc := CASE
            WHEN v_http_status = 200 THEN true
            WHEN v_http_status = 404 THEN false
            ELSE NULL
        END;

        -- K2: audio_api_accessible NUR über dedizierten audio_http_status aktualisieren!
        -- Bei 403/429/500/503/Timeout oder fehlendem audio_http_status bleibt der Nachweis unverändert.
        v_new_audio_acc := CASE
            WHEN v_audio_http_status = 200 AND v_audio_acc IS NOT NULL THEN v_audio_acc
            WHEN v_audio_http_status IN (400, 404) THEN false
            ELSE NULL
        END;

        UPDATE public.ai_model_catalog m
           SET api_accessible = CASE
                   WHEN v_http_status = 200 THEN true
                   WHEN v_http_status = 404 THEN false
                   ELSE m.api_accessible
               END,
               text_test_ok = CASE
                   WHEN v_http_status = 200 AND v_text_ok IS NOT NULL THEN v_text_ok
                   WHEN v_http_status = 404 THEN false
                   ELSE m.text_test_ok
               END,
               json_test_ok = CASE
                   WHEN v_http_status = 200 AND v_json_ok IS NOT NULL THEN v_json_ok
                   WHEN v_http_status = 404 THEN false
                   ELSE m.json_test_ok
               END,
               audio_api_accessible = CASE
                   WHEN v_new_audio_acc IS NOT NULL THEN v_new_audio_acc
                   ELSE m.audio_api_accessible
               END,
               health_status    = v_health,
               last_http_status = v_http_status,
               last_latency_ms  = v_latency,
               last_error       = v_err,
               last_tested_at   = v_now,
               updated_at       = v_now
         WHERE m.model_id = v_model_id;

        INSERT INTO public.ai_model_test_runs (
            sync_run_id, trigger_source, model_id, tested_at,
            api_accessible, health_status, http_status,
            text_test_ok, json_test_ok,
            audio_http_status, audio_api_accessible,
            latency_ms, error_message
        ) VALUES (
            p_sync_run_id, p_trigger_source, v_model_id, v_now,
            v_new_api_acc, v_health, v_http_status,
            v_text_ok, v_json_ok,
            v_audio_http_status, v_new_audio_acc,
            v_latency, v_err
        );

        v_tests_cnt := v_tests_cnt + 1;
    END LOOP;

    -- 4. Retention (90 Tage) NUR bei vollständig abgeschlossenem Sync (T13)
    IF p_sync_complete IS TRUE THEN
        DELETE FROM public.ai_model_test_runs
         WHERE tested_at < (v_now - interval '90 days');
    END IF;

    -- 5. Transaktionssichere Kompatibilitätsprojektion (T17)
    PERFORM public._refresh_ai_compat_projections(p_workers_ai_report);

    -- 6. K4: Getrennte Alarmierung erkennt Strict-Ersatzmodelle UND zulässige Übergangs-Fallbacks getrennt
    SELECT * INTO v_cfg FROM public.ai_production_config WHERE id = 1;
    IF FOUND THEN
        SELECT m.health_status, m.availability_status, m.last_error, m.last_http_status
        INTO v_prim_health, v_prim_avail, v_prim_err, v_prim_http
        FROM public.ai_model_catalog m
        WHERE m.model_id = v_cfg.primary_model;

        IF v_prim_avail = 'unavailable' OR v_prim_health IN ('degraded','error','timeout') THEN
            v_replacement := NULL;
            v_replacement_mode := NULL;

            -- 6a. Zuerst Strict-berechtigtes, gesundes Ersatzmodell in fallback_chain suchen
            SELECT m.model_id
            INTO v_replacement
            FROM unnest(COALESCE(v_cfg.fallback_chain, '{}'::text[])) WITH ORDINALITY AS fb(model_id, ord)
            JOIN public.ai_model_catalog m ON m.model_id = fb.model_id
            WHERE m.availability_status = 'available'
              AND m.api_accessible IS TRUE
              AND m.approval_status = 'approved'
              AND m.health_status = 'healthy'
            ORDER BY fb.ord
            LIMIT 1;

            IF v_replacement IS NOT NULL THEN
                v_replacement_mode := 'strict';
            ELSE
                -- 6b. Falls kein Strict-Ersatzmodell vorhanden: zulässige Übergangs-Fallbacks prüfen
                --     (health_status='untested' bleibt dabei unverändert!)
                FOREACH v_uc IN ARRAY ARRAY['general_text','structured_json','ocr_vision'] LOOP
                    v_tc := v_cfg.transition_config -> v_uc;
                    IF (v_tc ->> 'mode') = 'transition'
                       AND jsonb_typeof(v_tc -> 'expires_at') = 'string'
                       AND (v_tc ->> 'expires_at')::timestamptz > v_now THEN
                        SELECT COALESCE(array_agg(value), '{}'::text[])
                        INTO v_tc_arr
                        FROM jsonb_array_elements_text(v_tc -> 'allowed_models');
                        v_active_trans_ids := v_active_trans_ids || v_tc_arr;
                    END IF;
                END LOOP;

                IF array_length(v_active_trans_ids, 1) IS NOT NULL THEN
                    SELECT m.model_id
                    INTO v_replacement
                    FROM unnest(COALESCE(v_cfg.fallback_chain, '{}'::text[])) WITH ORDINALITY AS fb(model_id, ord)
                    JOIN public.ai_model_catalog m ON m.model_id = fb.model_id
                    WHERE m.model_id = ANY (v_active_trans_ids)
                      AND m.availability_status = 'available'
                      AND m.api_accessible IS NOT FALSE
                      AND m.health_status NOT IN ('degraded','error','timeout')
                    ORDER BY fb.ord
                    LIMIT 1;

                    IF v_replacement IS NOT NULL THEN
                        v_replacement_mode := 'transition';
                    END IF;
                END IF;
            END IF;

            IF v_replacement IS NOT NULL THEN
                SELECT EXISTS (
                    SELECT 1 FROM public.mail_logs
                    WHERE module_ref = 'ai_system'
                      AND record_id  = 'ai_health_primary_degraded'
                      AND status     = 'system_alert'
                      AND created_at >= (v_now - interval '6 hours')
                ) INTO v_recent_primary;

                IF NOT v_recent_primary THEN
                    INSERT INTO public.mail_logs (
                        module_ref, record_id, recipient_email, recipient_name,
                        subject, body_snippet, status, sent_via, created_at, metadata
                    ) VALUES (
                        'ai_system', 'ai_health_primary_degraded',
                        'sportschuetzen.muhen@gmail.com', 'Administrator',
                        left(format(
                            'KI-Warnung: Primärmodell %s (%s) – %s %s aktiv',
                            v_cfg.primary_model,
                            COALESCE(v_prim_health, v_prim_avail),
                            CASE WHEN v_replacement_mode = 'strict' THEN 'Strict-Fallback' ELSE 'Übergangs-Fallback' END,
                            v_replacement
                        ), 200),
                        left(format(
                            'Ausgefallenes Modell: %s (HTTP %s, %s). Aktives Ersatzmodell (%s): %s.',
                            v_cfg.primary_model,
                            COALESCE(v_prim_http::text, '-'),
                            COALESCE(v_prim_err, v_prim_health),
                            v_replacement_mode,
                            v_replacement
                        ), 500),
                        'system_alert', left(COALESCE(NULLIF(btrim(p_sent_via), ''), 'ai_governance_system'), 80), v_now,
                        jsonb_build_object(
                            'failed_model',         v_cfg.primary_model,
                            'failed_http_status',   v_prim_http,
                            'failed_health_status', v_prim_health,
                            'selected_replacement', v_replacement,
                            'replacement_mode',     v_replacement_mode,
                            'fallback_status',      'fallback_active',
                            'sync_run_id',          p_sync_run_id
                        )
                    );
                    v_alert_logged := true;
                END IF;
            ELSE
                SELECT EXISTS (
                    SELECT 1 FROM public.mail_logs
                    WHERE module_ref = 'ai_system'
                      AND record_id  = 'ai_health_chain_down'
                      AND status     = 'system_alert'
                      AND created_at >= (v_now - interval '6 hours')
                ) INTO v_recent_chain;

                IF NOT v_recent_chain THEN
                    INSERT INTO public.mail_logs (
                        module_ref, record_id, recipient_email, recipient_name,
                        subject, body_snippet, status, sent_via, created_at, metadata
                    ) VALUES (
                        'ai_system', 'ai_health_chain_down',
                        'sportschuetzen.muhen@gmail.com', 'Administrator',
                        left(format('KRITISCH: KI-Modellkette ausgefallen (Primärmodell %s)', v_cfg.primary_model), 200),
                        left(format(
                            'Ausgefallenes Modell: %s (HTTP %s, %s). Weder ein Strict- noch ein zulässiges Übergangs-Ersatzmodell in der produktiven Kette verfügbar.',
                            v_cfg.primary_model,
                            COALESCE(v_prim_http::text, '-'),
                            COALESCE(v_prim_err, v_prim_health)
                        ), 500),
                        'system_alert', left(COALESCE(NULLIF(btrim(p_sent_via), ''), 'ai_governance_system'), 80), v_now,
                        jsonb_build_object(
                            'failed_model',         v_cfg.primary_model,
                            'failed_http_status',   v_prim_http,
                            'failed_health_status', v_prim_health,
                            'selected_replacement', NULL,
                            'replacement_mode',     NULL,
                            'fallback_status',      'chain_exhausted',
                            'sync_run_id',          p_sync_run_id
                        )
                    );
                    v_alert_logged := true;
                END IF;
            END IF;
        END IF;
    END IF;

    RETURN jsonb_build_object(
        'success',            true,
        'sync_run_id',        p_sync_run_id,
        'sync_complete',      COALESCE(p_sync_complete, false),
        'models_upserted',    v_upserted_cnt,
        'models_unavailable', v_unavailable_cnt,
        'tests_recorded',     v_tests_cnt,
        'alert_logged',       v_alert_logged,
        'updated_at',         v_now
    );
END;
$fn$;
        $ddl$,
        'REVOKE ALL ON FUNCTION public._sync_ai_model_catalog_internal(uuid, text, jsonb, jsonb, boolean, jsonb, text) FROM PUBLIC, anon, authenticated, service_role;'
    );

    -- 5.5 Service-RPC für HMAC-Edge-Function (NUR service_role! Transaktionaler Replay-Schutz – T8, T18)
    PERFORM pg_temp._ai_ensure_function(
        v_mig, 'public', 'sync_ai_model_catalog_service',
        'p_request_id uuid, p_payload_sha256 text, p_sync_run_id uuid, p_catalog_models jsonb, p_test_results jsonb, p_sync_complete boolean, p_workers_ai_report jsonb',
        'jsonb', true, 'v',
        ARRAY['search_path=public, pg_temp'],
        ARRAY['service_role:EXECUTE'],
        $ddl$
CREATE FUNCTION public.sync_ai_model_catalog_service(
    p_request_id        uuid,
    p_payload_sha256    text,
    p_sync_run_id       uuid,
    p_catalog_models    jsonb,
    p_test_results      jsonb,
    p_sync_complete     boolean,
    p_workers_ai_report jsonb DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
    v_inserted_id uuid;
    v_res         jsonb;
BEGIN
    IF NOT public.check_auth_rate_limit('ai_model_sync_service', 'edge_function', 20, 60) THEN
        RAISE EXCEPTION 'RATE_LIMITED';
    END IF;

    IF p_request_id IS NULL OR p_payload_sha256 IS NULL OR p_payload_sha256 !~ '^[0-9a-f]{64}$' THEN
        RAISE EXCEPTION 'INVALID_REQUEST_RECEIPT';
    END IF;

    INSERT INTO public.ai_cron_sync_receipts (request_id, received_at, sync_run_id, payload_sha256, status)
    VALUES (p_request_id, now(), p_sync_run_id, p_payload_sha256, 'processed')
    ON CONFLICT (request_id) DO NOTHING
    RETURNING request_id INTO v_inserted_id;

    IF v_inserted_id IS NULL THEN
        RAISE EXCEPTION 'REPLAY_DETECTED';
    END IF;

    v_res := public._sync_ai_model_catalog_internal(
        p_sync_run_id,
        'cron',
        p_catalog_models,
        p_test_results,
        p_sync_complete,
        p_workers_ai_report,
        'ai_model_sync_edge'
    );

    DELETE FROM public.ai_cron_sync_receipts
     WHERE received_at < (now() - interval '7 days');

    RETURN v_res;
END;
$fn$;
        $ddl$,
        'REVOKE ALL ON FUNCTION public.sync_ai_model_catalog_service(uuid, text, uuid, jsonb, jsonb, boolean, jsonb) FROM PUBLIC, anon, authenticated; GRANT EXECUTE ON FUNCTION public.sync_ai_model_catalog_service(uuid, text, uuid, jsonb, jsonb, boolean, jsonb) TO service_role;'
    );

    -- 5.6 Admin-RPC: Katalog & Testergebnisse synchronisieren (T9)
    PERFORM pg_temp._ai_ensure_function(
        v_mig, 'public', 'sync_ai_model_catalog_admin',
        'p_sync_run_id uuid, p_trigger_source text, p_catalog_models jsonb, p_test_results jsonb, p_sync_complete boolean, p_workers_ai_report jsonb',
        'jsonb', true, 'v',
        ARRAY['search_path=public, pg_temp'],
        ARRAY['authenticated:EXECUTE','service_role:EXECUTE'],
        $ddl$
CREATE FUNCTION public.sync_ai_model_catalog_admin(
    p_sync_run_id       uuid,
    p_trigger_source    text,
    p_catalog_models    jsonb,
    p_test_results      jsonb,
    p_sync_complete     boolean,
    p_workers_ai_report jsonb DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
    v_uid uuid := auth.uid();
BEGIN
    IF v_uid IS NULL
       OR public.is_deactivated_admin(v_uid)
       OR NOT (auth.has_role('admin'::public.app_role) OR public.rbac_allows(ARRAY['logins.manage'])) THEN
        RAISE EXCEPTION 'FORBIDDEN';
    END IF;

    IF p_trigger_source NOT IN ('admin_manual','single_model','ocr_verification','audio_verification') THEN
        RAISE EXCEPTION 'INVALID_TRIGGER_SOURCE';
    END IF;

    RETURN public._sync_ai_model_catalog_internal(
        p_sync_run_id,
        p_trigger_source,
        p_catalog_models,
        p_test_results,
        p_sync_complete,
        p_workers_ai_report,
        'vorstand_manual_check'
    );
END;
$fn$;
        $ddl$,
        'REVOKE ALL ON FUNCTION public.sync_ai_model_catalog_admin(uuid, text, jsonb, jsonb, boolean, jsonb) FROM PUBLIC, anon; GRANT EXECUTE ON FUNCTION public.sync_ai_model_catalog_admin(uuid, text, jsonb, jsonb, boolean, jsonb) TO authenticated, service_role;'
    );

    -- 5.7 Admin-RPC: Produktive Konfiguration atomar speichern (Optimistic Locking + Strict/Transition-Schutz)
    PERFORM pg_temp._ai_ensure_function(
        v_mig, 'public', 'set_ai_production_config_admin',
        'p_primary_model text, p_fallback_chain text[], p_use_case_overrides jsonb, p_expected_version integer, p_switch_strict_use_cases text[]',
        'jsonb', true, 'v',
        ARRAY['search_path=public, pg_temp'],
        ARRAY['authenticated:EXECUTE','service_role:EXECUTE'],
        $ddl$
CREATE FUNCTION public.set_ai_production_config_admin(
    p_primary_model           text,
    p_fallback_chain          text[],
    p_use_case_overrides      jsonb,
    p_expected_version        integer,
    p_switch_strict_use_cases text[] DEFAULT '{}'::text[]
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
    v_uid          uuid := auth.uid();
    v_cfg          public.ai_production_config%ROWTYPE;
    v_new_trans    jsonb;
    v_uc           text;
    v_tc_entry     jsonb;
    v_eff_mode     text;
    v_allowed      text[];
    v_ov_entry     jsonb;
    v_ov_prim      text;
    v_ov_fb        text[];
    v_eff_fb       text[];
    v_m            text;
    v_now          timestamptz := now();
BEGIN
    IF v_uid IS NULL
       OR public.is_deactivated_admin(v_uid)
       OR NOT (auth.has_role('admin'::public.app_role) OR public.rbac_allows(ARRAY['logins.manage'])) THEN
        RAISE EXCEPTION 'FORBIDDEN';
    END IF;

    SELECT * INTO v_cfg
    FROM public.ai_production_config
    WHERE id = 1
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'CONFIG_NOT_INITIALIZED';
    END IF;

    IF p_expected_version IS NULL OR v_cfg.config_version <> p_expected_version THEN
        RAISE EXCEPTION 'CONFLICT_VERSION_MISMATCH';
    END IF;

    IF NOT public.ai_is_safe_model_id(p_primary_model) THEN
        RAISE EXCEPTION 'INVALID_PRIMARY_MODEL';
    END IF;
    IF p_fallback_chain IS NULL OR NOT public.ai_array_is_unique(p_fallback_chain) OR p_primary_model = ANY (p_fallback_chain) THEN
        RAISE EXCEPTION 'INVALID_FALLBACK_CHAIN';
    END IF;
    IF NOT public.ai_validate_use_case_overrides(p_use_case_overrides) THEN
        RAISE EXCEPTION 'INVALID_USE_CASE_OVERRIDES';
    END IF;
    IF p_switch_strict_use_cases IS NULL OR NOT public.ai_use_cases_are_valid(p_switch_strict_use_cases) THEN
        RAISE EXCEPTION 'INVALID_SWITCH_STRICT_LIST';
    END IF;

    v_new_trans := v_cfg.transition_config;
    FOREACH v_uc IN ARRAY p_switch_strict_use_cases LOOP
        v_new_trans := jsonb_set(
            v_new_trans,
            ARRAY[v_uc],
            '{"mode":"strict","allowed_models":[],"expires_at":null,"reason":null}'::jsonb,
            true
        );
    END LOOP;

    FOREACH v_uc IN ARRAY ARRAY['general_text','structured_json','ocr_vision','audio_transcription'] LOOP
        v_tc_entry := v_new_trans -> v_uc;
        v_eff_mode := v_tc_entry ->> 'mode';
        SELECT COALESCE(array_agg(value), '{}'::text[])
        INTO v_allowed
        FROM jsonb_array_elements_text(v_tc_entry -> 'allowed_models');

        IF v_eff_mode = 'transition'
           AND (jsonb_typeof(v_tc_entry -> 'expires_at') <> 'string'
                OR (v_tc_entry ->> 'expires_at')::timestamptz <= v_now) THEN
            v_eff_mode := 'strict';
        END IF;

        v_ov_entry := p_use_case_overrides -> v_uc;
        v_ov_prim := NULL;
        v_ov_fb := NULL;

        -- Neue Overrides unterliegen IMMER Strict – unabhängig vom Übergangsmodus (T26)
        IF jsonb_typeof(v_ov_entry -> 'primary_model') = 'string' THEN
            v_ov_prim := v_ov_entry ->> 'primary_model';
            IF NOT public._check_model_strict_eligibility(v_ov_prim, v_uc) THEN
                RAISE EXCEPTION 'MODEL_NOT_ELIGIBLE_FOR_OVERRIDE: % for %', v_ov_prim, v_uc;
            END IF;
        END IF;

        IF jsonb_typeof(v_ov_entry -> 'fallback_chain') = 'array' THEN
            SELECT COALESCE(array_agg(value), '{}'::text[])
            INTO v_ov_fb
            FROM jsonb_array_elements_text(v_ov_entry -> 'fallback_chain');
            FOREACH v_m IN ARRAY v_ov_fb LOOP
                IF NOT public._check_model_strict_eligibility(v_m, v_uc) THEN
                    RAISE EXCEPTION 'MODEL_NOT_ELIGIBLE_FOR_OVERRIDE_FALLBACK: % for %', v_m, v_uc;
                END IF;
            END LOOP;
        END IF;

        -- audio_transcription ist striktes Opt-in via use_case_overrides
        -- (ohne expliziten Eintrag dient Cloudflare Whisper als separater Fallback).
        IF v_ov_prim IS NULL AND v_uc <> 'audio_transcription' THEN
            IF v_eff_mode = 'strict' THEN
                IF NOT public._check_model_strict_eligibility(p_primary_model, v_uc) THEN
                    RAISE EXCEPTION 'MODEL_NOT_ELIGIBLE_STRICT: % for %', p_primary_model, v_uc;
                END IF;
            ELSIF NOT (p_primary_model = ANY (v_allowed)) THEN
                IF NOT public._check_model_strict_eligibility(p_primary_model, v_uc) THEN
                    RAISE EXCEPTION 'MODEL_NOT_ALLOWED_IN_TRANSITION: % for %', p_primary_model, v_uc;
                END IF;
            END IF;
        END IF;

        IF v_ov_fb IS NULL AND v_uc <> 'audio_transcription' THEN
            v_eff_fb := p_fallback_chain;
            FOREACH v_m IN ARRAY v_eff_fb LOOP
                IF v_eff_mode = 'strict' THEN
                    IF NOT public._check_model_strict_eligibility(v_m, v_uc) THEN
                        RAISE EXCEPTION 'FALLBACK_NOT_ELIGIBLE_STRICT: % for %', v_m, v_uc;
                    END IF;
                ELSIF NOT (v_m = ANY (v_allowed)) THEN
                    IF NOT public._check_model_strict_eligibility(v_m, v_uc) THEN
                        RAISE EXCEPTION 'FALLBACK_NOT_ALLOWED_IN_TRANSITION: % for %', v_m, v_uc;
                    END IF;
                END IF;
            END LOOP;
        END IF;
    END LOOP;

    UPDATE public.ai_production_config
       SET primary_model      = p_primary_model,
           fallback_chain     = p_fallback_chain,
           use_case_overrides = p_use_case_overrides,
           transition_config  = v_new_trans,
           config_version     = v_cfg.config_version + 1,
           updated_by         = v_uid,
           updated_at         = v_now
     WHERE id = 1;

    PERFORM public._sync_usage_roles_internal();
    PERFORM public._refresh_ai_compat_projections(NULL);

    RETURN jsonb_build_object(
        'success',        true,
        'primary_model',  p_primary_model,
        'fallback_chain', to_jsonb(p_fallback_chain),
        'config_version', v_cfg.config_version + 1,
        'updated_at',     v_now
    );
END;
$fn$;
        $ddl$,
        'REVOKE ALL ON FUNCTION public.set_ai_production_config_admin(text, text[], jsonb, integer, text[]) FROM PUBLIC, anon; GRANT EXECUTE ON FUNCTION public.set_ai_production_config_admin(text, text[], jsonb, integer, text[]) TO authenticated, service_role;'
    );

    -- 5.8 Admin-RPC: Kategorie, Lifecycle-/Alias-Metadaten, OCR-/Audio-Abnahme & Freigabematrix
    --     (K3: audio_transcription OHNE zusätzlichen text_test_ok-Zwang!)
    PERFORM pg_temp._ai_ensure_function(
        v_mig, 'public', 'update_ai_model_governance_admin',
        'p_model_id text, p_category text, p_approval_status text, p_approved_use_cases text[], p_approval_note text, p_ocr_verified boolean, p_ocr_verification_note text, p_audio_test_ok boolean, p_audio_verification_note text, p_is_alias boolean, p_retirement_date date, p_clear_retirement_date boolean, p_recommended_successor text',
        'jsonb', true, 'v',
        ARRAY['search_path=public, pg_temp'],
        ARRAY['authenticated:EXECUTE','service_role:EXECUTE'],
        $ddl$
CREATE FUNCTION public.update_ai_model_governance_admin(
    p_model_id                text,
    p_category                text    DEFAULT NULL,
    p_approval_status         text    DEFAULT NULL,
    p_approved_use_cases      text[]  DEFAULT NULL,
    p_approval_note           text    DEFAULT NULL,
    p_ocr_verified            boolean DEFAULT NULL,
    p_ocr_verification_note   text    DEFAULT NULL,
    p_audio_test_ok           boolean DEFAULT NULL,
    p_audio_verification_note text    DEFAULT NULL,
    p_is_alias                boolean DEFAULT NULL,
    p_retirement_date         date    DEFAULT NULL,
    p_clear_retirement_date   boolean DEFAULT false,
    p_recommended_successor   text    DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
    v_uid         uuid := auth.uid();
    v_m           public.ai_model_catalog%ROWTYPE;
    v_cfg         public.ai_production_config%ROWTYPE;
    v_new_cat     text;
    v_new_cat_src text;
    v_new_app     text;
    v_new_ucs     text[];
    v_new_ocr     boolean;
    v_new_audio   boolean;
    v_new_alias   boolean;
    v_new_ret     date;
    v_new_succ    text;
    v_uc          text;
    v_now         timestamptz := now();
BEGIN
    IF v_uid IS NULL
       OR public.is_deactivated_admin(v_uid)
       OR NOT (auth.has_role('admin'::public.app_role) OR public.rbac_allows(ARRAY['logins.manage'])) THEN
        RAISE EXCEPTION 'FORBIDDEN';
    END IF;

    SELECT * INTO v_m FROM public.ai_model_catalog WHERE model_id = p_model_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'MODEL_NOT_FOUND';
    END IF;

    IF p_recommended_successor IS NOT NULL AND NOT public.ai_is_safe_model_id(p_recommended_successor) THEN
        RAISE EXCEPTION 'INVALID_RECOMMENDED_SUCCESSOR';
    END IF;

    v_new_cat     := COALESCE(p_category, v_m.category);
    v_new_cat_src := CASE WHEN p_category IS NOT NULL THEN 'manual' ELSE v_m.category_source END;
    v_new_app     := COALESCE(p_approval_status, v_m.approval_status);
    v_new_ucs     := COALESCE(p_approved_use_cases, v_m.approved_use_cases);
    v_new_ocr     := COALESCE(p_ocr_verified, v_m.ocr_verified);
    v_new_audio   := COALESCE(p_audio_test_ok, v_m.audio_test_ok);
    v_new_alias   := COALESCE(p_is_alias, v_m.is_alias);
    v_new_ret     := CASE
        WHEN COALESCE(p_clear_retirement_date, false) THEN NULL
        WHEN p_retirement_date IS NOT NULL THEN p_retirement_date
        ELSE v_m.retirement_date
    END;
    v_new_succ    := COALESCE(p_recommended_successor, v_m.recommended_successor);

    IF v_new_cat NOT IN ('unclassified','flagship','balanced','fast','experimental') THEN
        RAISE EXCEPTION 'INVALID_CATEGORY';
    END IF;
    IF v_new_app NOT IN ('candidate','approved','rejected') THEN
        RAISE EXCEPTION 'INVALID_APPROVAL_STATUS';
    END IF;
    IF NOT public.ai_use_cases_are_valid(v_new_ucs) THEN
        RAISE EXCEPTION 'INVALID_USE_CASES';
    END IF;

    IF v_new_app = 'rejected' THEN
        SELECT * INTO v_cfg FROM public.ai_production_config WHERE id = 1;
        IF FOUND AND (
            v_cfg.primary_model = p_model_id
            OR (v_cfg.use_case_overrides -> 'general_text' ->> 'primary_model') = p_model_id
            OR (v_cfg.use_case_overrides -> 'structured_json' ->> 'primary_model') = p_model_id
            OR (v_cfg.use_case_overrides -> 'ocr_vision' ->> 'primary_model') = p_model_id
            OR (v_cfg.use_case_overrides -> 'audio_transcription' ->> 'primary_model') = p_model_id
        ) THEN
            RAISE EXCEPTION 'CANNOT_REJECT_ACTIVE_PRIMARY';
        END IF;
        IF p_approved_use_cases IS NOT NULL AND array_length(p_approved_use_cases, 1) IS NOT NULL THEN
            RAISE EXCEPTION 'REJECTED_MODEL_CANNOT_HAVE_USE_CASES';
        END IF;
        v_new_ucs := '{}'::text[];
    END IF;

    IF p_approval_status = 'candidate' AND p_approved_use_cases IS NULL THEN
        v_new_ucs := '{}'::text[];
    END IF;

    -- Strikte Freigabematrix (T10 + K3 exakte Audio-Strict-Regel ohne text_test_ok-Zwang)
    -- Reine Metadaten-Updates auf bereits freigegebenen, später unavailable/404 Modellen bleiben zulässig.
    IF (p_approval_status IS NOT NULL
        OR p_approved_use_cases IS NOT NULL
        OR p_ocr_verified IS NOT NULL
        OR p_audio_test_ok IS NOT NULL)
       AND (v_new_app = 'approved' OR array_length(v_new_ucs, 1) IS NOT NULL) THEN
        IF v_new_app = 'approved' AND array_length(v_new_ucs, 1) IS NULL THEN
            RAISE EXCEPTION 'APPROVED_MODEL_REQUIRES_USE_CASE';
        END IF;

        FOREACH v_uc IN ARRAY v_new_ucs LOOP
            IF v_m.availability_status <> 'available' OR v_m.api_accessible IS NOT TRUE THEN
                RAISE EXCEPTION 'MODEL_NOT_VERIFIED_ACCESSIBLE: %', p_model_id;
            END IF;
            IF v_uc = 'general_text' AND v_m.text_test_ok IS NOT TRUE THEN
                RAISE EXCEPTION 'TEXT_TEST_REQUIRED: %', p_model_id;
            ELSIF v_uc = 'structured_json' AND (v_m.text_test_ok IS NOT TRUE OR v_m.json_test_ok IS NOT TRUE) THEN
                RAISE EXCEPTION 'TEXT_AND_JSON_TEST_REQUIRED: %', p_model_id;
            ELSIF v_uc = 'ocr_vision' AND (v_m.text_test_ok IS NOT TRUE OR v_m.json_test_ok IS NOT TRUE OR v_new_ocr IS NOT TRUE) THEN
                RAISE EXCEPTION 'OCR_VERIFICATION_REQUIRED: %', p_model_id;
            ELSIF v_uc = 'audio_transcription' AND (v_m.audio_api_accessible IS NOT TRUE OR v_new_audio IS NOT TRUE) THEN
                RAISE EXCEPTION 'AUDIO_VERIFICATION_REQUIRED: %', p_model_id;
            END IF;
        END LOOP;
    END IF;

    UPDATE public.ai_model_catalog
       SET category                = v_new_cat,
           category_source         = v_new_cat_src,
           approval_status         = v_new_app,
           approved_use_cases      = v_new_ucs,
           approval_note           = CASE WHEN p_approval_note IS NOT NULL THEN left(p_approval_note, 500) ELSE approval_note END,
           approved_by             = CASE WHEN p_approval_status IS NOT NULL OR p_approved_use_cases IS NOT NULL THEN v_uid ELSE approved_by END,
           approved_at             = CASE WHEN p_approval_status IS NOT NULL OR p_approved_use_cases IS NOT NULL THEN v_now ELSE approved_at END,
           ocr_verified            = v_new_ocr,
           ocr_verified_by         = CASE WHEN p_ocr_verified IS NOT NULL THEN v_uid ELSE ocr_verified_by END,
           ocr_verified_at         = CASE WHEN p_ocr_verified IS NOT NULL THEN v_now ELSE ocr_verified_at END,
           ocr_verification_note   = CASE WHEN p_ocr_verification_note IS NOT NULL THEN left(p_ocr_verification_note, 500) ELSE ocr_verification_note END,
           audio_test_ok           = v_new_audio,
           audio_verified_by       = CASE WHEN p_audio_test_ok IS NOT NULL THEN v_uid ELSE audio_verified_by END,
           audio_verified_at       = CASE WHEN p_audio_test_ok IS NOT NULL THEN v_now ELSE audio_verified_at END,
           audio_verification_note = CASE WHEN p_audio_verification_note IS NOT NULL THEN left(p_audio_verification_note, 500) ELSE audio_verification_note END,
           is_alias                = v_new_alias,
           retirement_date         = v_new_ret,
           recommended_successor   = v_new_succ,
           updated_at              = v_now
     WHERE model_id = p_model_id;

    PERFORM public._refresh_ai_compat_projections(NULL);

    RETURN jsonb_build_object(
        'success',               true,
        'model_id',              p_model_id,
        'category',              v_new_cat,
        'category_source',       v_new_cat_src,
        'approval_status',       v_new_app,
        'approved_use_cases',    to_jsonb(v_new_ucs),
        'ocr_verified',          v_new_ocr,
        'audio_test_ok',         v_new_audio,
        'is_alias',              v_new_alias,
        'retirement_date',       v_new_ret,
        'recommended_successor', v_new_succ,
        'updated_at',            v_now
    );
END;
$fn$;
        $ddl$,
        'REVOKE ALL ON FUNCTION public.update_ai_model_governance_admin(text, text, text, text[], text, boolean, text, boolean, text, boolean, date, boolean, text) FROM PUBLIC, anon; GRANT EXECUTE ON FUNCTION public.update_ai_model_governance_admin(text, text, text, text[], text, boolean, text, boolean, text, boolean, date, boolean, text) TO authenticated, service_role;'
    );

    -- 5.9 Admin-RPC: Übergangsfrist protokolliert verlängern (max. +14 Tage, Pflichtbegründung >= 15 Zeichen)
    PERFORM pg_temp._ai_ensure_function(
        v_mig, 'public', 'extend_ai_transition_admin',
        'p_use_case text, p_new_expires_at timestamp with time zone, p_reason text, p_expected_version integer',
        'jsonb', true, 'v',
        ARRAY['search_path=public, pg_temp'],
        ARRAY['authenticated:EXECUTE','service_role:EXECUTE'],
        $ddl$
CREATE FUNCTION public.extend_ai_transition_admin(
    p_use_case         text,
    p_new_expires_at   timestamptz,
    p_reason           text,
    p_expected_version integer
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
    v_uid       uuid := auth.uid();
    v_cfg       public.ai_production_config%ROWTYPE;
    v_entry     jsonb;
    v_old_exp   text;
    v_new_exp_s text;
    v_audit     jsonb;
    v_now       timestamptz := now();
BEGIN
    IF v_uid IS NULL
       OR public.is_deactivated_admin(v_uid)
       OR NOT (auth.has_role('admin'::public.app_role) OR public.rbac_allows(ARRAY['logins.manage'])) THEN
        RAISE EXCEPTION 'FORBIDDEN';
    END IF;

    IF p_use_case NOT IN ('general_text','structured_json','ocr_vision') THEN
        RAISE EXCEPTION 'TRANSITION_EXTENSION_NOT_ALLOWED_FOR_USE_CASE';
    END IF;
    IF p_reason IS NULL OR char_length(btrim(p_reason)) < 15 THEN
        RAISE EXCEPTION 'REASON_TOO_SHORT';
    END IF;
    IF p_new_expires_at IS NULL OR p_new_expires_at <= v_now OR p_new_expires_at > (v_now + interval '14 days') THEN
        RAISE EXCEPTION 'INVALID_EXPIRY_WINDOW';
    END IF;

    SELECT * INTO v_cfg FROM public.ai_production_config WHERE id = 1 FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'CONFIG_NOT_INITIALIZED';
    END IF;
    IF p_expected_version IS NULL OR v_cfg.config_version <> p_expected_version THEN
        RAISE EXCEPTION 'CONFLICT_VERSION_MISMATCH';
    END IF;

    v_entry := v_cfg.transition_config -> p_use_case;
    IF (v_entry ->> 'mode') <> 'transition' THEN
        RAISE EXCEPTION 'USE_CASE_ALREADY_STRICT';
    END IF;

    v_old_exp := v_entry ->> 'expires_at';
    v_new_exp_s := to_char(p_new_expires_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"');

    v_audit := jsonb_build_object(
        'use_case',       p_use_case,
        'old_expires_at', v_old_exp,
        'new_expires_at', v_new_exp_s,
        'reason',         left(btrim(p_reason), 500),
        'extended_by',    v_uid,
        'extended_at',    to_char(v_now AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
    );

    UPDATE public.ai_production_config
       SET transition_config    = jsonb_set(v_cfg.transition_config, ARRAY[p_use_case, 'expires_at'], to_jsonb(v_new_exp_s), true),
           transition_audit_log = COALESCE(v_cfg.transition_audit_log, '[]'::jsonb) || jsonb_build_array(v_audit),
           config_version       = v_cfg.config_version + 1,
           updated_by           = v_uid,
           updated_at           = v_now
     WHERE id = 1;

    RETURN jsonb_build_object(
        'success',        true,
        'use_case',       p_use_case,
        'new_expires_at', v_new_exp_s,
        'config_version', v_cfg.config_version + 1
    );
END;
$fn$;
        $ddl$,
        'REVOKE ALL ON FUNCTION public.extend_ai_transition_admin(text, timestamptz, text, integer) FROM PUBLIC, anon; GRANT EXECUTE ON FUNCTION public.extend_ai_transition_admin(text, timestamptz, text, integer) TO authenticated, service_role;'
    );

    -- 5.10 Minimaler Read-Only Runtime-Snapshot für Worker Cold-Start
    --      (inkl. Lifecycle-/Alias-Felder; keine Fehlertexte, keine Admin-Notizen, kein PII!)
    PERFORM pg_temp._ai_ensure_function(
        v_mig, 'public', 'get_ai_runtime_governance_snapshot', '', 'jsonb', true, 's',
        ARRAY['search_path=public, pg_temp'],
        ARRAY['anon:EXECUTE','authenticated:EXECUTE','service_role:EXECUTE'],
        $ddl$
CREATE FUNCTION public.get_ai_runtime_governance_snapshot()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
    v_cfg       public.ai_production_config%ROWTYPE;
    v_now       timestamptz := now();
    v_ref_ids   text[] := '{}'::text[];
    v_eff_modes jsonb := '{}'::jsonb;
    v_uc        text;
    v_tc        jsonb;
    v_ov        jsonb;
    v_arr       text[];
    v_models    jsonb := '{}'::jsonb;
BEGIN
    SELECT * INTO v_cfg FROM public.ai_production_config WHERE id = 1;
    IF NOT FOUND THEN
        RETURN NULL;
    END IF;

    v_ref_ids := array_append(v_ref_ids, v_cfg.primary_model);
    v_ref_ids := v_ref_ids || COALESCE(v_cfg.fallback_chain, '{}'::text[]);

    FOREACH v_uc IN ARRAY ARRAY['general_text','structured_json','ocr_vision','audio_transcription'] LOOP
        v_tc := v_cfg.transition_config -> v_uc;
        IF (v_tc ->> 'mode') = 'transition'
           AND jsonb_typeof(v_tc -> 'expires_at') = 'string'
           AND (v_tc ->> 'expires_at')::timestamptz > v_now THEN
            v_eff_modes := jsonb_set(v_eff_modes, ARRAY[v_uc], '"transition"'::jsonb, true);
        ELSE
            v_eff_modes := jsonb_set(v_eff_modes, ARRAY[v_uc], '"strict"'::jsonb, true);
        END IF;

        IF jsonb_typeof(v_tc -> 'allowed_models') = 'array' THEN
            SELECT COALESCE(array_agg(value), '{}'::text[])
            INTO v_arr
            FROM jsonb_array_elements_text(v_tc -> 'allowed_models');
            v_ref_ids := v_ref_ids || v_arr;
        END IF;

        v_ov := v_cfg.use_case_overrides -> v_uc;
        IF jsonb_typeof(v_ov -> 'primary_model') = 'string' THEN
            v_ref_ids := array_append(v_ref_ids, v_ov ->> 'primary_model');
        END IF;
        IF jsonb_typeof(v_ov -> 'fallback_chain') = 'array' THEN
            SELECT COALESCE(array_agg(value), '{}'::text[])
            INTO v_arr
            FROM jsonb_array_elements_text(v_ov -> 'fallback_chain');
            v_ref_ids := v_ref_ids || v_arr;
        END IF;
    END LOOP;

    SELECT COALESCE(
        jsonb_object_agg(
            m.model_id,
            jsonb_build_object(
                'availability_status',   m.availability_status,
                'health_status',         m.health_status,
                'approval_status',       m.approval_status,
                'usage_role',            m.usage_role,
                'is_alias',              m.is_alias,
                'retirement_date',       m.retirement_date,
                'recommended_successor', m.recommended_successor,
                'api_accessible',        m.api_accessible,
                'text_test_ok',          m.text_test_ok,
                'json_test_ok',          m.json_test_ok,
                'ocr_verified',          m.ocr_verified,
                'audio_api_accessible',  m.audio_api_accessible,
                'audio_test_ok',         m.audio_test_ok,
                'approved_use_cases',    to_jsonb(m.approved_use_cases)
            )
        ),
        '{}'::jsonb
    )
    INTO v_models
    FROM public.ai_model_catalog m
    WHERE m.model_id = ANY (v_ref_ids);

    RETURN jsonb_build_object(
        'server_time', to_char(v_now AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'production_config', jsonb_build_object(
            'primary_model',      v_cfg.primary_model,
            'fallback_chain',     to_jsonb(v_cfg.fallback_chain),
            'use_case_overrides', v_cfg.use_case_overrides,
            'transition_config',  v_cfg.transition_config,
            'effective_modes',    v_eff_modes,
            'config_version',     v_cfg.config_version,
            'updated_at',         v_cfg.updated_at
        ),
        'models', v_models
    );
END;
$fn$;
        $ddl$,
        'REVOKE ALL ON FUNCTION public.get_ai_runtime_governance_snapshot() FROM PUBLIC; GRANT EXECUTE ON FUNCTION public.get_ai_runtime_governance_snapshot() TO anon, authenticated, service_role;'
    );
END;
$funcs_gov$;

-- ==============================================================================
-- 6. EXPLIZITER OPTION-B-INITIAL-SEED (GEMÄSS ENTSCHEID VOM 28.12.2026)
--    - Keine Blindübernahme aus system_app_configs
--    - Ausschliesslich gemini-3.5-flash-lite, fallback_chain = '{}'
--    - Keine fingierten Testergebnisse (NULL / false) oder Freigaben ('candidate')
--    - audio_transcription sofort auf 'strict' mit leerer Modellliste
--    - Bei Folgeläufen (ai_production_config id=1 existiert bereits): NO-OP!
-- ==============================================================================
DO $seed$
DECLARE
    v_start_model CONSTANT text := 'gemini-3.5-flash-lite';
    v_reason      CONSTANT text := 'Initialer Übergangsbestand mit stabilem GA-Modell vor Ersttestung (max. 14 Tage)';
    v_expires_str text;
    v_trans_cfg   jsonb;
BEGIN
    IF EXISTS (SELECT 1 FROM public.ai_production_config WHERE id = 1) THEN
        RETURN;
    END IF;

    v_expires_str := to_char((now() + interval '14 days') AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"');

    INSERT INTO public.ai_model_catalog (
        model_id, provider,
        is_alias, retirement_date, recommended_successor,
        availability_status, health_status, approval_status, usage_role,
        category, category_source,
        api_accessible, text_test_ok, json_test_ok,
        ocr_verified, audio_api_accessible, audio_test_ok,
        approved_use_cases,
        first_seen_at, last_seen_at, updated_at
    ) VALUES (
        v_start_model, 'gemini',
        false, NULL, NULL,
        'available', 'untested', 'candidate', 'primary',
        'unclassified', 'unassigned',
        NULL, NULL, NULL,
        false, NULL, false,
        '{}'::text[],
        now(), now(), now()
    )
    ON CONFLICT (model_id) DO NOTHING;

    v_trans_cfg := jsonb_build_object(
        'general_text', jsonb_build_object(
            'mode',           'transition',
            'allowed_models', jsonb_build_array(v_start_model),
            'expires_at',     v_expires_str,
            'reason',         v_reason
        ),
        'structured_json', jsonb_build_object(
            'mode',           'transition',
            'allowed_models', jsonb_build_array(v_start_model),
            'expires_at',     v_expires_str,
            'reason',         v_reason
        ),
        'ocr_vision', jsonb_build_object(
            'mode',           'transition',
            'allowed_models', jsonb_build_array(v_start_model),
            'expires_at',     v_expires_str,
            'reason',         v_reason
        ),
        'audio_transcription', jsonb_build_object(
            'mode',           'strict',
            'allowed_models', '[]'::jsonb,
            'expires_at',     NULL,
            'reason',         NULL
        )
    );

    INSERT INTO public.ai_production_config (
        id, primary_model, fallback_chain, use_case_overrides,
        transition_config, transition_audit_log, config_version, updated_at
    ) VALUES (
        1,
        v_start_model,
        '{}'::text[],
        '{"general_text":{"primary_model":null,"fallback_chain":null},"structured_json":{"primary_model":null,"fallback_chain":null},"ocr_vision":{"primary_model":null,"fallback_chain":null},"audio_transcription":{"primary_model":null,"fallback_chain":null}}'::jsonb,
        v_trans_cfg,
        '[]'::jsonb,
        1,
        now()
    )
    ON CONFLICT (id) DO NOTHING;

    PERFORM public._sync_usage_roles_internal();
END;
$seed$;

COMMIT;
