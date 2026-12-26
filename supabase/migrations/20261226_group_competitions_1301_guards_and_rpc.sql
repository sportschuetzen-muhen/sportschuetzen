-- ==============================================================================
-- Migration: 20261226_group_competitions_1301_guards_and_rpc.sql
-- Inhalt (ohne produktive Datenbereinigung – diese erfolgt separat nach Test):
--   1. Zentrale Abschlussprüfung public._is_accounting_year_closed(p_year)
--      (streng auf KMU-Ergebnisabschluss 9200 <-> 2810/2970/2979)
--   2. public.check_accounting_year_closed(p_year) auf zentrale Funktion umstellen
--      & Read-Only RBAC (jahresmeisterschaft.view, jahresbeitrag.view|manage) ergänzen
--   3. Fail-Closed DB-Trigger auf public.group_competitions und
--      public.group_competition_members (INSERT/UPDATE/DELETE, altes & neues Jahr,
--      fehlender Elternsatz, kein Bypass für service_role oder season_unlock_windows)
--   4. Atomare Status-Synchronisation public.sync_group_competition_status(p_comp_id)
--      inkl. AFTER-Triggern auf beiden Tabellen
--   5. Atomarer, idempotenter, nebenläufigkeitssicherer RPC
--      public.transfer_group_competition_to_jahresbeitrag(p_competition_id)
--   6. Guard in public.calculate_member_contributions vor dem 1301-Member-Update
-- ==============================================================================

BEGIN;

-- 1. Einheitliche interne Abschlussprüfung (einzige Single Source of Truth)
CREATE OR REPLACE FUNCTION public._is_accounting_year_closed(p_year integer)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'auth', 'pg_temp'
AS $function$
DECLARE
  v_closing_entries integer := 0;
  v_net_closing numeric := 0;
  v_has_zero_closing boolean := false;
BEGIN
  IF p_year IS NULL OR p_year < 2000 OR p_year > 2100 THEN
    RETURN false;
  END IF;

  SELECT
    COUNT(*) FILTER (
      WHERE (konto_soll = '9200' AND konto_haben IN ('2810', '2970', '2979'))
         OR (konto_haben = '9200' AND konto_soll IN ('2810', '2970', '2979'))
    )::integer,
    COALESCE(SUM(
      CASE
        WHEN konto_soll = '9200' AND konto_haben IN ('2810', '2970', '2979') THEN betrag
        WHEN konto_haben = '9200' AND konto_soll IN ('2810', '2970', '2979') THEN -betrag
        ELSE 0
      END
    ), 0),
    BOOL_OR(
      ((konto_soll = '9200' AND konto_haben IN ('2810', '2970', '2979'))
        OR (konto_haben = '9200' AND konto_soll IN ('2810', '2970', '2979')))
      AND betrag = 0
      AND beleg_nr ILIKE 'Abschluss%'
    )
  INTO v_closing_entries, v_net_closing, v_has_zero_closing
  FROM public.accounting_journal
  WHERE jahr = p_year;

  RETURN (v_closing_entries > 0 AND (ABS(v_net_closing) >= 0.01 OR COALESCE(v_has_zero_closing, false)));
END;
$function$;

REVOKE ALL ON FUNCTION public._is_accounting_year_closed(integer) FROM PUBLIC;

-- 2. check_accounting_year_closed: zentrale Logik + Read-Only RBAC für Tab-Banner
CREATE OR REPLACE FUNCTION public.check_accounting_year_closed(p_year integer)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'auth', 'pg_temp'
AS $function$
DECLARE
  v_total_entries integer := 0;
  v_is_closed boolean := false;
  v_saldo_1301 numeric := 0;
BEGIN
  IF NOT (
    public.rbac_allows(ARRAY[
      'jahresmeisterschaft.view',
      'jahresmeisterschaft.manage',
      'resultate.manage',
      'endschiessen.manage',
      'jahresbeitrag.view',
      'jahresbeitrag.manage',
      'buchhaltung.view',
      'buchhaltung.manage'
    ])
    OR auth.has_role('admin'::public.app_role)
  ) THEN
    RAISE EXCEPTION 'Keine Berechtigung zum Pruefen des Buchhaltungs-Abschlussstatus.'
      USING ERRCODE = '42501';
  END IF;

  IF p_year IS NULL OR p_year < 2000 OR p_year > 2100 THEN
    RAISE EXCEPTION 'INVALID_YEAR: Ungueltiges Jahr "%".', p_year
      USING ERRCODE = '22023';
  END IF;

  v_is_closed := public._is_accounting_year_closed(p_year);

  SELECT
    COUNT(*)::integer,
    COALESCE(
      SUM(CASE WHEN konto_soll = '1301' THEN betrag ELSE 0 END)
      - SUM(CASE WHEN konto_haben = '1301' THEN betrag ELSE 0 END),
      0
    )
  INTO v_total_entries, v_saldo_1301
  FROM public.accounting_journal
  WHERE jahr = p_year;

  RETURN jsonb_build_object(
    'year', p_year,
    'is_closed', v_is_closed,
    'has_journal_entries', (v_total_entries > 0),
    'has_closing_entry', v_is_closed,
    'has_open_1301', (ABS(v_saldo_1301) >= 0.01)
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.check_accounting_year_closed(integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.check_accounting_year_closed(integer) TO authenticated;

-- 3. Fail-Closed DB-Schreibschutz-Trigger (KEIN Bypass für service_role / season_unlock_windows)
CREATE OR REPLACE FUNCTION public._trg_guard_group_competitions_accounting_closed()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth', 'pg_temp'
AS $function$
DECLARE
  v_old_jahr integer;
  v_new_jahr integer;
  v_deleting_ids text;
BEGIN
  IF TG_TABLE_NAME = 'group_competitions' THEN
    IF TG_OP = 'INSERT' THEN
      IF NEW.jahr IS NULL OR NEW.jahr < 2000 OR NEW.jahr > 2100 THEN
        RAISE EXCEPTION 'INVALID_YEAR: Ungueltiges Jahr "%" fuer Schuetzengewinn.', NEW.jahr
          USING ERRCODE = '22023';
      END IF;
      IF public._is_accounting_year_closed(NEW.jahr) THEN
        RAISE EXCEPTION 'ACCOUNTING_YEAR_CLOSED: Das Buchhaltungsjahr % ist abgeschlossen. Schuetzengewinne (Konto 1301) sind schreibgeschuetzt.', NEW.jahr
          USING ERRCODE = '42501';
      END IF;
      RETURN NEW;
    ELSIF TG_OP = 'UPDATE' THEN
      IF NEW.jahr IS NULL OR NEW.jahr < 2000 OR NEW.jahr > 2100 THEN
        RAISE EXCEPTION 'INVALID_YEAR: Ungueltiges Jahr "%" fuer Schuetzengewinn.', NEW.jahr
          USING ERRCODE = '22023';
      END IF;
      IF public._is_accounting_year_closed(OLD.jahr) THEN
        RAISE EXCEPTION 'ACCOUNTING_YEAR_CLOSED: Das Buchhaltungsjahr % ist abgeschlossen. Schuetzengewinne (Konto 1301) sind schreibgeschuetzt.', OLD.jahr
          USING ERRCODE = '42501';
      END IF;
      IF NEW.jahr IS DISTINCT FROM OLD.jahr AND public._is_accounting_year_closed(NEW.jahr) THEN
        RAISE EXCEPTION 'ACCOUNTING_YEAR_CLOSED: Das Ziel-Buchhaltungsjahr % ist abgeschlossen. Schuetzengewinne (Konto 1301) duerfen nicht dorthin verschoben werden.', NEW.jahr
          USING ERRCODE = '42501';
      END IF;
      RETURN NEW;
    ELSIF TG_OP = 'DELETE' THEN
      IF public._is_accounting_year_closed(OLD.jahr) THEN
        RAISE EXCEPTION 'ACCOUNTING_YEAR_CLOSED: Das Buchhaltungsjahr % ist abgeschlossen. Schuetzengewinne (Konto 1301) koennen nicht geloescht werden.', OLD.jahr
          USING ERRCODE = '42501';
      END IF;
      -- Erlaubt legitimes ON DELETE CASCADE für diesen bereits als offen geprüften Elternsatz
      v_deleting_ids := COALESCE(current_setting('app.deleting_group_comp_ids', true), '');
      IF v_deleting_ids = '' THEN
        PERFORM set_config('app.deleting_group_comp_ids', OLD.id::text, true);
      ELSE
        PERFORM set_config('app.deleting_group_comp_ids', v_deleting_ids || ',' || OLD.id::text, true);
      END IF;
      RETURN OLD;
    END IF;
  END IF;

  -- Kind-Tabelle: group_competition_members
  IF TG_OP = 'INSERT' THEN
    IF NEW.competition_id IS NULL THEN
      RAISE EXCEPTION 'PARENT_NOT_FOUND: Zugehoeriger Schuetzengewinn fehlt (NULL).'
        USING ERRCODE = 'P0002';
    END IF;
    SELECT gc.jahr INTO v_new_jahr
    FROM public.group_competitions gc
    WHERE gc.id = NEW.competition_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'PARENT_NOT_FOUND: Zugehoeriger Schuetzengewinn (%) existiert nicht.', NEW.competition_id
        USING ERRCODE = 'P0002';
    END IF;
    IF public._is_accounting_year_closed(v_new_jahr) THEN
      RAISE EXCEPTION 'ACCOUNTING_YEAR_CLOSED: Das Buchhaltungsjahr % ist abgeschlossen. Mitgliedspositionen zu Schuetzengewinnen (Konto 1301) sind schreibgeschuetzt.', v_new_jahr
        USING ERRCODE = '42501';
    END IF;
    RETURN NEW;

  ELSIF TG_OP = 'UPDATE' THEN
    IF OLD.competition_id IS NULL THEN
      RAISE EXCEPTION 'PARENT_NOT_FOUND: Bisheriger Schuetzengewinn fehlt (NULL).'
        USING ERRCODE = 'P0002';
    END IF;
    SELECT gc.jahr INTO v_old_jahr
    FROM public.group_competitions gc
    WHERE gc.id = OLD.competition_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'PARENT_NOT_FOUND: Bisheriger Schuetzengewinn (%) existiert nicht.', OLD.competition_id
        USING ERRCODE = 'P0002';
    END IF;
    IF public._is_accounting_year_closed(v_old_jahr) THEN
      RAISE EXCEPTION 'ACCOUNTING_YEAR_CLOSED: Das Buchhaltungsjahr % ist abgeschlossen. Mitgliedspositionen zu Schuetzengewinnen (Konto 1301) sind schreibgeschuetzt.', v_old_jahr
        USING ERRCODE = '42501';
    END IF;

    IF NEW.competition_id IS DISTINCT FROM OLD.competition_id THEN
      IF NEW.competition_id IS NULL THEN
        RAISE EXCEPTION 'PARENT_NOT_FOUND: Ziel-Schuetzengewinn fehlt (NULL).'
          USING ERRCODE = 'P0002';
      END IF;
      SELECT gc.jahr INTO v_new_jahr
      FROM public.group_competitions gc
      WHERE gc.id = NEW.competition_id;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'PARENT_NOT_FOUND: Ziel-Schuetzengewinn (%) existiert nicht.', NEW.competition_id
          USING ERRCODE = 'P0002';
      END IF;
      IF public._is_accounting_year_closed(v_new_jahr) THEN
        RAISE EXCEPTION 'ACCOUNTING_YEAR_CLOSED: Das Ziel-Buchhaltungsjahr % ist abgeschlossen. Mitgliedspositionen duerfen nicht dorthin verschoben werden.', v_new_jahr
          USING ERRCODE = '42501';
      END IF;
    END IF;
    RETURN NEW;

  ELSIF TG_OP = 'DELETE' THEN
    IF OLD.competition_id IS NULL THEN
      RAISE EXCEPTION 'PARENT_NOT_FOUND: Zugehoeriger Schuetzengewinn fehlt (NULL).'
        USING ERRCODE = 'P0002';
    END IF;
    SELECT gc.jahr INTO v_old_jahr
    FROM public.group_competitions gc
    WHERE gc.id = OLD.competition_id;
    IF NOT FOUND THEN
      v_deleting_ids := COALESCE(current_setting('app.deleting_group_comp_ids', true), '');
      IF OLD.competition_id::text = ANY(string_to_array(v_deleting_ids, ',')) THEN
        -- Legitimes ON DELETE CASCADE eines bereits als offen geprüften Parents
        RETURN OLD;
      END IF;
      RAISE EXCEPTION 'PARENT_NOT_FOUND: Zugehoeriger Schuetzengewinn (%) existiert nicht.', OLD.competition_id
        USING ERRCODE = 'P0002';
    END IF;
    IF public._is_accounting_year_closed(v_old_jahr) THEN
      RAISE EXCEPTION 'ACCOUNTING_YEAR_CLOSED: Das Buchhaltungsjahr % ist abgeschlossen. Mitgliedspositionen zu Schuetzengewinnen (Konto 1301) koennen nicht geloescht werden.', v_old_jahr
        USING ERRCODE = '42501';
    END IF;
    RETURN OLD;
  END IF;

  RETURN NULL;
END;
$function$;

DROP TRIGGER IF EXISTS trg_01_guard_group_competitions_closed ON public.group_competitions;
CREATE TRIGGER trg_01_guard_group_competitions_closed
  BEFORE INSERT OR UPDATE OR DELETE ON public.group_competitions
  FOR EACH ROW EXECUTE FUNCTION public._trg_guard_group_competitions_accounting_closed();

DROP TRIGGER IF EXISTS trg_01_guard_group_comp_members_closed ON public.group_competition_members;
CREATE TRIGGER trg_01_guard_group_comp_members_closed
  BEFORE INSERT OR UPDATE OR DELETE ON public.group_competition_members
  FOR EACH ROW EXECUTE FUNCTION public._trg_guard_group_competitions_accounting_closed();

-- 4. Atomare Status-Synchronisation (offen / bereit / abgeschlossen)
CREATE OR REPLACE FUNCTION public.sync_group_competition_status(p_comp_id uuid)
RETURNS character varying
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth', 'pg_temp'
AS $function$
DECLARE
  v_comp public.group_competitions;
  v_ueberschuss numeric := 0;
  v_relevant_count integer := 0;
  v_done_count integer := 0;
  v_partial_count integer := 0;
  v_new_status character varying(30);
BEGIN
  IF p_comp_id IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT * INTO v_comp
  FROM public.group_competitions
  WHERE id = p_comp_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  IF COALESCE(v_comp.anlass_typ, 'gruppe') = 'einzel' THEN
    v_ueberschuss := COALESCE(v_comp.einzel_total, 0);
  ELSE
    v_ueberschuss := GREATEST(0, COALESCE(v_comp.gruppengewinn, 0) - COALESCE(v_comp.gruppendoppel, 30))
                     + COALESCE(v_comp.einzel_total, 0);
  END IF;

  IF v_ueberschuss <= 0 THEN
    v_new_status := 'abgeschlossen';
  ELSE
    SELECT
      COUNT(*)::integer,
      COUNT(*) FILTER (WHERE status IN ('verrechnet', 'ausgefuehrt'))::integer,
      COUNT(*) FILTER (
        WHERE status = 'in_zahlung'
           OR (status = 'offen' AND contribution_position_id IS NOT NULL AND COALESCE(anteil_gruppe, 0) > 0)
      )::integer
    INTO v_relevant_count, v_done_count, v_partial_count
    FROM public.group_competition_members
    WHERE competition_id = p_comp_id
      AND COALESCE(NULLIF(betrag, 0), COALESCE(anteil_gruppe, 0) + COALESCE(anteil_einzel, 0)) > 0;

    IF v_relevant_count = 0 THEN
      v_new_status := 'offen';
    ELSIF v_done_count = v_relevant_count THEN
      v_new_status := 'abgeschlossen';
    ELSIF v_done_count > 0 OR v_partial_count > 0 THEN
      v_new_status := 'bereit';
    ELSE
      v_new_status := 'offen';
    END IF;
  END IF;

  UPDATE public.group_competitions
  SET status = v_new_status,
      updated_at = now()
  WHERE id = p_comp_id
    AND status IS DISTINCT FROM v_new_status;

  RETURN v_new_status;
END;
$function$;

REVOKE ALL ON FUNCTION public.sync_group_competition_status(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.sync_group_competition_status(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public._trg_sync_group_competition_status()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth', 'pg_temp'
AS $function$
BEGIN
  IF TG_TABLE_NAME = 'group_competitions' THEN
    IF pg_trigger_depth() <= 1 THEN
      PERFORM public.sync_group_competition_status(NEW.id);
    END IF;
    RETURN NEW;
  END IF;

  -- group_competition_members
  IF TG_OP = 'INSERT' THEN
    PERFORM public.sync_group_competition_status(NEW.competition_id);
    RETURN NEW;
  ELSIF TG_OP = 'UPDATE' THEN
    IF OLD.competition_id IS DISTINCT FROM NEW.competition_id THEN
      PERFORM public.sync_group_competition_status(OLD.competition_id);
    END IF;
    PERFORM public.sync_group_competition_status(NEW.competition_id);
    RETURN NEW;
  ELSIF TG_OP = 'DELETE' THEN
    PERFORM public.sync_group_competition_status(OLD.competition_id);
    RETURN OLD;
  END IF;

  RETURN NULL;
END;
$function$;

DROP TRIGGER IF EXISTS trg_02_sync_group_comp_status_parent ON public.group_competitions;
CREATE TRIGGER trg_02_sync_group_comp_status_parent
  AFTER INSERT OR UPDATE OF gruppengewinn, gruppendoppel, einzel_total, anlass_typ ON public.group_competitions
  FOR EACH ROW EXECUTE FUNCTION public._trg_sync_group_competition_status();

DROP TRIGGER IF EXISTS trg_02_sync_group_comp_status_members ON public.group_competition_members;
CREATE TRIGGER trg_02_sync_group_comp_status_members
  AFTER INSERT OR UPDATE OR DELETE ON public.group_competition_members
  FOR EACH ROW EXECUTE FUNCTION public._trg_sync_group_competition_status();

-- 5. Atomarer, idempotenter, nebenläufigkeitssicherer Übertrags-RPC in den Jahresbeitrag
CREATE OR REPLACE FUNCTION public.transfer_group_competition_to_jahresbeitrag(p_competition_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth', 'pg_temp'
AS $function$
DECLARE
  v_comp public.group_competitions;
  v_member public.group_competition_members;
  v_head public.contributions_header;
  v_inv record;
  v_typ text;
  v_doppel numeric;
  v_gewinn numeric;
  v_ueberschuss numeric;
  v_member_count integer;
  v_default_share numeric;
  v_grp_amt_raw numeric;
  v_einzel_amt_raw numeric;
  v_share_amt numeric;
  v_grp_amt numeric;
  v_einzel_amt numeric;
  v_stich_suffix text;
  v_head_id text;
  v_draft_inv_id text;
  v_is_locked boolean;
  v_positions jsonb;
  v_pos jsonb;
  v_desc text;
  v_amt numeric;
  v_existing_pos_id text;
  v_existing_pos_nr integer;
  v_existing_pos_amt numeric;
  v_next_pos_nr integer;
  v_last_pos_id text;
  v_all_present boolean;
  v_new_gesamt numeric;
  v_allow_negative boolean;
  v_success_count integer := 0;
  v_failed_shooters jsonb := '[]'::jsonb;
  v_locked_invoice_shooters jsonb := '[]'::jsonb;
  v_draft_invoice_ids jsonb := '[]'::jsonb;
  v_comp_status character varying(30);
BEGIN
  -- RBAC / Authentifizierungs-Check
  IF auth.uid() IS NULL THEN
    IF COALESCE(current_setting('role', true), '') <> 'service_role'
       AND session_user NOT IN ('postgres', 'supabase_admin') THEN
      RAISE EXCEPTION 'Nicht authentifiziert: Uebertrag erfordert eine gueltige Anmeldung.'
        USING ERRCODE = '42501';
    END IF;
  ELSIF NOT (
    public.rbac_allows(ARRAY[
      'jahresmeisterschaft.manage',
      'jahresbeitrag.manage',
      'buchhaltung.manage',
      'rechnungen.manage'
    ])
    OR auth.has_role('admin'::public.app_role)
  ) THEN
    RAISE EXCEPTION 'Keine Berechtigung zum Uebertragen von Schuetzengewinnen.'
      USING ERRCODE = '42501';
  END IF;

  IF p_competition_id IS NULL THEN
    RAISE EXCEPTION 'PARENT_NOT_FOUND: competition_id fehlt (NULL).'
      USING ERRCODE = 'P0002';
  END IF;

  -- Elternsatz sperren (Nebenläufigkeitsschutz)
  SELECT * INTO v_comp
  FROM public.group_competitions
  WHERE id = p_competition_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'PARENT_NOT_FOUND: Schuetzengewinn (%) existiert nicht.', p_competition_id
      USING ERRCODE = 'P0002';
  END IF;

  -- Expliziter Abschluss-Guard (fail-closed, zusätzlich zum Trigger)
  IF public._is_accounting_year_closed(v_comp.jahr) THEN
    RAISE EXCEPTION 'ACCOUNTING_YEAR_CLOSED: Das Buchhaltungsjahr % ist abgeschlossen. Schuetzengewinne (Konto 1301) koennen nicht mehr uebertragen werden.', v_comp.jahr
      USING ERRCODE = '42501';
  END IF;

  -- Alle zugehörigen Mitgliederzeilen sperren
  PERFORM 1
  FROM public.group_competition_members
  WHERE competition_id = p_competition_id
  ORDER BY id
  FOR UPDATE;

  v_typ := COALESCE(v_comp.anlass_typ, 'gruppe');
  v_doppel := COALESCE(v_comp.gruppendoppel, 30.00);
  v_gewinn := COALESCE(v_comp.gruppengewinn, 0.00);
  v_ueberschuss := CASE WHEN v_typ = 'einzel' THEN 0 ELSE GREATEST(0, v_gewinn - v_doppel) END;

  SELECT COUNT(*)::integer INTO v_member_count
  FROM public.group_competition_members
  WHERE competition_id = p_competition_id;

  IF v_member_count = 0 THEN
    v_member_count := GREATEST(1, COALESCE(v_comp.anzahl_schuetzen, 5));
  END IF;

  v_default_share := CASE
    WHEN v_member_count > 0 AND v_ueberschuss > 0 THEN ROUND((v_ueberschuss / v_member_count) * 20) / 20
    ELSE 0
  END;

  FOR v_member IN
    SELECT *
    FROM public.group_competition_members
    WHERE competition_id = p_competition_id
    ORDER BY id
  LOOP
    IF COALESCE(v_member.payout_method, 'jahresbeitrag') <> 'jahresbeitrag' THEN
      CONTINUE;
    END IF;

    IF v_member.status IN ('in_zahlung', 'ausgefuehrt') THEN
      CONTINUE;
    END IF;

    v_grp_amt_raw := COALESCE(
      v_member.anteil_gruppe,
      CASE WHEN v_typ <> 'einzel' THEN COALESCE(v_member.betrag, v_default_share) ELSE 0 END
    );
    v_einzel_amt_raw := COALESCE(
      v_member.anteil_einzel,
      CASE WHEN v_typ = 'einzel' THEN COALESCE(v_member.betrag, 0) ELSE 0 END
    );
    v_share_amt := COALESCE(
      v_member.betrag,
      COALESCE(NULLIF(v_grp_amt_raw + v_einzel_amt_raw, 0), v_default_share),
      0
    );

    IF v_share_amt <= 0 THEN
      CONTINUE;
    END IF;

    IF v_member.person_number IS NULL THEN
      v_failed_shooters := v_failed_shooters || to_jsonb(COALESCE(v_member.schuetze_name, 'Unbekannt'));
      CONTINUE;
    END IF;

    v_grp_amt := CASE
      WHEN v_typ = 'einzel' THEN 0
      WHEN v_member.anteil_gruppe IS NOT NULL THEN COALESCE(v_member.anteil_gruppe, 0)
      ELSE v_share_amt
    END;
    v_einzel_amt := CASE
      WHEN v_typ = 'gruppe' THEN 0
      ELSE COALESCE(v_member.anteil_einzel, CASE WHEN v_typ = 'einzel' THEN v_share_amt ELSE 0 END)
    END;

    v_stich_suffix := CASE
      WHEN v_member.stich_name IS NOT NULL AND btrim(v_member.stich_name) <> '' THEN ' (' || btrim(v_member.stich_name) || ')'
      ELSE ''
    END;

    v_positions := '[]'::jsonb;
    IF v_typ = 'kombiniert' THEN
      IF v_grp_amt > 0 THEN
        v_positions := v_positions || jsonb_build_object(
          'desc', 'Gutschrift Gruppengewinn: ' || COALESCE(v_comp.gruppe_name, 'Gruppe') || ' (' || v_comp.anlass_name || ')',
          'amt', -ABS(v_grp_amt)
        );
      END IF;
      IF v_einzel_amt > 0 THEN
        v_positions := v_positions || jsonb_build_object(
          'desc', 'Gutschrift Einzelgewinn' || v_stich_suffix || ': ' || v_comp.anlass_name,
          'amt', -ABS(v_einzel_amt)
        );
      END IF;
    ELSIF v_typ = 'einzel' THEN
      IF ABS(COALESCE(NULLIF(v_einzel_amt, 0), v_share_amt)) > 0 THEN
        v_positions := v_positions || jsonb_build_object(
          'desc', 'Gutschrift Einzelgewinn' || v_stich_suffix || ': ' || v_comp.anlass_name,
          'amt', -ABS(COALESCE(NULLIF(v_einzel_amt, 0), v_share_amt))
        );
      END IF;
    ELSE
      IF ABS(COALESCE(NULLIF(v_grp_amt, 0), v_share_amt)) > 0 THEN
        v_positions := v_positions || jsonb_build_object(
          'desc', 'Gutschrift Gruppengewinn: ' || COALESCE(v_comp.gruppe_name, 'Gruppe') || ' (' || v_comp.anlass_name || ')',
          'amt', -ABS(COALESCE(NULLIF(v_grp_amt, 0), v_share_amt))
        );
      END IF;
    END IF;

    IF jsonb_array_length(v_positions) = 0 THEN
      CONTINUE;
    END IF;

    v_head_id := 'CH-' || v_comp.jahr::text || '-' || v_member.person_number::text;

    -- Idempotenz-Check: falls bereits verrechnet & alle 1301-Teilpositionen betragsgenau vorhanden -> skip
    IF v_member.status = 'verrechnet' AND v_member.contribution_position_id IS NOT NULL THEN
      v_all_present := true;
      FOR v_pos IN SELECT * FROM jsonb_array_elements(v_positions) LOOP
        IF NOT EXISTS (
          SELECT 1
          FROM public.contributions_positions cp
          WHERE cp.header_id = v_head_id
            AND cp.konto = '1301'
            AND cp.beschreibung = v_pos->>'desc'
            AND ABS(cp.betrag - (v_pos->>'amt')::numeric) < 0.005
        ) THEN
          v_all_present := false;
          EXIT;
        END IF;
      END LOOP;

      IF v_all_present THEN
        CONTINUE;
      END IF;
    END IF;

    -- Beitrags-Header atomar anlegen & sperren
    INSERT INTO public.contributions_header (id, person_number, year, status, gesamt)
    VALUES (v_head_id, v_member.person_number::text, v_comp.jahr, 'offen', 0.00)
    ON CONFLICT (id) DO NOTHING;

    SELECT * INTO v_head
    FROM public.contributions_header
    WHERE id = v_head_id
    FOR UPDATE;

    -- GoBD-Lebenszyklus-Sperre auf verknüpfter Rechnung prüfen
    v_draft_inv_id := NULL;
    v_is_locked := false;
    IF v_head.invoice_id IS NOT NULL THEN
      SELECT
        i.id,
        i.mail_status,
        i.send_date,
        i.status,
        i.total_amount,
        i.open_amount,
        EXISTS (SELECT 1 FROM public.invoice_payments ip WHERE ip.invoice_id = i.id) AS has_payments
      INTO v_inv
      FROM public.invoices i
      WHERE i.id = v_head.invoice_id
      FOR UPDATE;

      IF FOUND THEN
        IF v_inv.mail_status IN ('versendet', 'gesendet')
           OR v_inv.send_date IS NOT NULL
           OR v_inv.status IN ('bezahlt', 'teilbezahlt')
           OR COALESCE(v_inv.has_payments, false) THEN
          v_is_locked := true;
          v_locked_invoice_shooters := v_locked_invoice_shooters || to_jsonb(
            COALESCE(v_member.schuetze_name, v_member.person_number::text) ||
            ' (Rechnung ' || v_inv.id || ' bereits ' ||
            CASE WHEN v_inv.status IN ('bezahlt', 'teilbezahlt') OR COALESCE(v_inv.has_payments, false) THEN 'bezahlt' ELSE 'versendet' END ||
            ')'
          );
        ELSIF v_inv.status <> 'storniert' THEN
          v_draft_inv_id := v_inv.id;
        END IF;
      END IF;
    END IF;

    IF v_is_locked THEN
      CONTINUE;
    END IF;

    v_last_pos_id := NULL;
    FOR v_pos IN SELECT * FROM jsonb_array_elements(v_positions) LOOP
      v_desc := v_pos->>'desc';
      v_amt := (v_pos->>'amt')::numeric;

      SELECT cp.id, cp.position_nr, cp.betrag
      INTO v_existing_pos_id, v_existing_pos_nr, v_existing_pos_amt
      FROM public.contributions_positions cp
      WHERE cp.header_id = v_head_id
        AND cp.konto = '1301'
        AND cp.beschreibung = v_desc
      ORDER BY cp.position_nr ASC
      LIMIT 1;

      IF NOT FOUND THEN
        SELECT COALESCE(MAX(position_nr), 0) + 1
        INTO v_next_pos_nr
        FROM public.contributions_positions
        WHERE header_id = v_head_id;

        v_existing_pos_id := v_head_id || '-' || v_next_pos_nr::text;

        INSERT INTO public.contributions_positions (
          id, header_id, person_number, year, position_nr, beschreibung, betrag, typ, source_field, konto, last_upd
        ) VALUES (
          v_existing_pos_id, v_head_id, v_member.person_number::text, v_comp.jahr,
          v_next_pos_nr, v_desc, v_amt, 'Credit', '1301', '1301', now()
        );

        IF v_draft_inv_id IS NOT NULL THEN
          INSERT INTO public.invoice_positions (
            invoice_id, position_nr, description, quantity, unit_price, amount, konto, type, source_field
          ) VALUES (
            v_draft_inv_id, v_next_pos_nr, v_desc, 1, v_amt, v_amt, '1301', 'standard', '1301'
          );
        END IF;
      ELSIF ABS(v_existing_pos_amt - v_amt) >= 0.005 THEN
        UPDATE public.contributions_positions
        SET betrag = v_amt,
            last_upd = now()
        WHERE id = v_existing_pos_id;

        IF v_draft_inv_id IS NOT NULL THEN
          UPDATE public.invoice_positions
          SET unit_price = v_amt,
              amount = v_amt
          WHERE invoice_id = v_draft_inv_id
            AND description = v_desc
            AND konto = '1301';
        END IF;
      END IF;

      v_last_pos_id := v_existing_pos_id;
    END LOOP;

    -- Gesamtbetrag neu berechnen – negative Salden bei RA002 oder 1301 STRIKT erhalten!
    SELECT
      COALESCE(SUM(betrag), 0.00),
      COALESCE(BOOL_OR(source_field IN ('RA002', '1301') OR konto = '1301'), false)
    INTO v_new_gesamt, v_allow_negative
    FROM public.contributions_positions
    WHERE header_id = v_head_id;

    IF NOT v_allow_negative AND v_new_gesamt < 0 THEN
      v_new_gesamt := 0.00;
    END IF;

    UPDATE public.contributions_header
    SET gesamt = v_new_gesamt,
        updated_at = now()
    WHERE id = v_head_id;

    IF v_draft_inv_id IS NOT NULL THEN
      UPDATE public.invoices
      SET total_amount = v_new_gesamt,
          open_amount = v_new_gesamt,
          pdf_url = NULL,
          pdf_storage_path = NULL,
          updated_at = now()
      WHERE id = v_draft_inv_id;

      IF NOT (v_draft_invoice_ids ? v_draft_inv_id) THEN
        v_draft_invoice_ids := v_draft_invoice_ids || to_jsonb(v_draft_inv_id);
      END IF;
    END IF;

    UPDATE public.group_competition_members
    SET betrag = v_share_amt,
        status = 'verrechnet',
        contribution_position_id = v_last_pos_id,
        updated_at = now()
    WHERE id = v_member.id;

    v_success_count := v_success_count + 1;
  END LOOP;

  -- Gruppenstatus atomar im selben Commit synchronisieren
  v_comp_status := public.sync_group_competition_status(p_competition_id);

  RETURN jsonb_build_object(
    'success', true,
    'competition_id', p_competition_id,
    'year', v_comp.jahr,
    'success_count', v_success_count,
    'comp_status', v_comp_status,
    'draft_invoice_ids', v_draft_invoice_ids,
    'failed_shooters', v_failed_shooters,
    'locked_invoice_shooters', v_locked_invoice_shooters
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.transfer_group_competition_to_jahresbeitrag(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.transfer_group_competition_to_jahresbeitrag(uuid) TO authenticated;

-- 6. public.calculate_member_contributions (mit Abschluss-Guard vor 1301-Member-Update)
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
    v_has_1301 BOOLEAN;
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
        v_has_1301 := false;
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
        ELSIF v_is_junior AND v_age < 17 THEN
            v_jb_key := 'JB008'; -- Junior (unter 17, CHF 0.00)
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

        SELECT EXISTS (
            SELECT 1 FROM temp_contrib_pos
            WHERE source_field = '1301' OR konto = '1301'
        ) INTO v_has_1301;

        IF NOT v_has_ra002 AND NOT v_has_1301 AND v_total < 0 THEN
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

        IF NOT public._is_accounting_year_closed(p_year) THEN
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
        END IF;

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

COMMIT;
