-- ==============================================================================
-- Migration: 20261228_ssv_reject_no_reason_and_pendenzen.sql
-- Ziel:
--   1. public.reject_official_ranking_document: Begründung optional machen
--      (DEFAULT NULL, keine Mindestlänge mehr erforderlich).
--   2. public.get_member_pendenzen_count: offene SSV-Ranglisten
--      (official_ranking_documents: draft/needs_review) und offene
--      Resultate-Mails (result_mail_inbox: pending/needs_review) in die
--      zentrale Vorstands-Pendenzenzählung (Sidebar, Dashboard, Mobil &
--      Schützen-Web-App) aufnehmen.
-- ==============================================================================

BEGIN;

-- 1. Ablehnen einer SSV-Rangliste ohne Pflicht-Begründung
CREATE OR REPLACE FUNCTION public.reject_official_ranking_document(
  p_document_id UUID,
  p_reason TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth', 'pg_temp'
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_email TEXT;
  v_doc public.official_ranking_documents;
  v_reason TEXT := NULLIF(btrim(COALESCE(p_reason, '')), '');
BEGIN
  IF v_uid IS NULL OR public.is_deactivated_admin(v_uid) THEN
    RAISE EXCEPTION 'Authentifizierung erforderlich.' USING ERRCODE = '42501';
  END IF;
  IF NOT (auth.has_role('admin'::public.app_role) OR public.rbac_allows(ARRAY['resultate.manage'])) THEN
    RAISE EXCEPTION 'Keine Berechtigung (resultate.manage erforderlich).' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_doc
    FROM public.official_ranking_documents
   WHERE id = p_document_id
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'DOCUMENT_NOT_FOUND: Dokument "%" nicht gefunden.', p_document_id USING ERRCODE = 'P0002';
  END IF;
  IF v_doc.status NOT IN ('draft', 'needs_review') THEN
    RAISE EXCEPTION 'INVALID_DOCUMENT_STATUS: Ablehnung im Status "%" nicht erlaubt.', v_doc.status USING ERRCODE = '22023';
  END IF;

  v_email := COALESCE(
    NULLIF(current_setting('request.jwt.claims', true), '')::jsonb->>'email',
    (SELECT u.email FROM auth.users u WHERE u.id = v_uid),
    session_user
  );

  UPDATE public.official_ranking_documents
     SET status = 'rejected',
         is_current_published = false,
         reviewed_by_uid = v_uid,
         reviewed_by_email = v_email,
         reviewed_at = now(),
         review_note = COALESCE(v_reason, review_note),
         updated_at = now()
   WHERE id = v_doc.id;

  INSERT INTO public.official_ranking_audit_logs (
    document_id, action, old_status, new_status, details, actor_uid, actor_email
  ) VALUES (
    v_doc.id, 'REJECTED', v_doc.status, 'rejected',
    jsonb_build_object('reason', v_reason),
    v_uid, v_email
  );

  RETURN jsonb_build_object('success', true, 'document_id', v_doc.id, 'status', 'rejected');
END;
$$;

ALTER FUNCTION public.reject_official_ranking_document(UUID, TEXT) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.reject_official_ranking_document(UUID, TEXT) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.reject_official_ranking_document(UUID, TEXT) TO authenticated;

-- 2. Zentrale Pendenzen-Zählung um SSV-Ranglisten & Resultate-Mail-Inbox erweitern
CREATE OR REPLACE FUNCTION public.get_member_pendenzen_count(
  p_lizenz TEXT DEFAULT NULL::TEXT,
  p_is_board BOOLEAN DEFAULT false
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
    v_clean_lizenz                 TEXT;
    v_padded_lizenz                TEXT;
    v_unpadded_lizenz              TEXT;
    v_caller_pn                    INTEGER;
    v_is_privileged                BOOLEAN := false;
    v_is_deactivated               BOOLEAN := false;
    v_can_read_other_member        BOOLEAN := false;
    v_rsvps_count                  INTEGER := 0;
    v_invoices_count               INTEGER := 0;
    v_board_ocr_count              INTEGER := 0;
    v_board_rentals_count          INTEGER := 0;
    v_board_invoices_draft_count   INTEGER := 0;
    v_board_invoices_overdue_count INTEGER := 0;
    v_board_invoices_total         INTEGER := 0;
    v_board_polls_past_count       INTEGER := 0;
    v_board_mails_failed_count     INTEGER := 0;
    v_board_ssv_rankings_count     INTEGER := 0;
    v_board_result_mails_count     INTEGER := 0;
    v_board_resultate_total        INTEGER := 0;
    v_board_total                  INTEGER := 0;
    v_total                        INTEGER := 0;
BEGIN
    IF auth.uid() IS NULL
       AND COALESCE(auth.role(), '') <> 'service_role'
       AND session_user NOT IN ('postgres', 'supabase_admin') THEN
        RETURN jsonb_build_object('total', 0, 'member_rsvps', 0, 'member_invoices', 0, 'board_total', 0);
    END IF;

    v_is_privileged := (
        COALESCE(auth.role(), '') = 'service_role'
        OR session_user IN ('postgres', 'supabase_admin')
    );

    IF NOT v_is_privileged AND auth.uid() IS NOT NULL THEN
        v_is_deactivated := public.is_deactivated_admin(auth.uid());
    END IF;

    v_can_read_other_member := v_is_privileged OR (
        NOT v_is_deactivated
        AND public.rbac_allows(ARRAY[
            'members.view', 'members.manage',
            'rechnungen.view', 'rechnungen.manage',
            'umfragen.view', 'umfragen.manage'
        ])
    );

    v_clean_lizenz := NULLIF(TRIM(p_lizenz), '');
    IF v_clean_lizenz IS NOT NULL THEN
        v_padded_lizenz := LPAD(v_clean_lizenz, 6, '0');
        v_unpadded_lizenz := LTRIM(v_clean_lizenz, '0');
        IF v_unpadded_lizenz = '' THEN
            v_unpadded_lizenz := '0';
        END IF;

        v_caller_pn := public.current_member_person_number();
        IF v_can_read_other_member OR (v_caller_pn IS NOT NULL AND EXISTS (
            SELECT 1 FROM public.members m
            WHERE m.person_number = v_caller_pn
              AND (
                  m.person_number::text IN (v_clean_lizenz, v_padded_lizenz, v_unpadded_lizenz)
                  OR (
                      m.address_number IS NOT NULL
                      AND (
                          m.address_number IN (v_clean_lizenz, v_padded_lizenz, v_unpadded_lizenz)
                          OR LPAD(m.address_number, 6, '0') = v_padded_lizenz
                      )
                  )
              )
        )) THEN
            SELECT COUNT(*)::INTEGER
            INTO v_rsvps_count
            FROM public.poll_events pe
            WHERE pe.aktiv = true
              AND (pe.datum >= CURRENT_DATE OR pe.datum IS NULL)
              AND NOT EXISTS (
                  SELECT 1 FROM public.poll_responses pr
                  WHERE pr.event_id = pe.id
                    AND (
                        pr.lizenz = v_clean_lizenz
                        OR pr.lizenz = v_padded_lizenz
                        OR pr.lizenz = v_unpadded_lizenz
                    )
              );

            SELECT COUNT(*)::INTEGER
            INTO v_invoices_count
            FROM public.invoices inv
            WHERE (
                inv.person_number = v_clean_lizenz
                OR inv.person_number = v_padded_lizenz
                OR inv.person_number = v_unpadded_lizenz
            )
            AND inv.status = 'offen'
            AND inv.mail_status IN ('gesendet', 'versendet')
            AND COALESCE(inv.send_date, inv.created_at) <= (NOW() - INTERVAL '45 days');
        END IF;
    END IF;

    IF p_is_board IS TRUE AND NOT v_is_deactivated THEN
        IF v_is_privileged OR public.rbac_allows(ARRAY['vermietung.view', 'vermietung.manage']) THEN
            SELECT COUNT(*)::INTEGER INTO v_board_rentals_count
            FROM public.rental_requests rr WHERE rr.status = 'inquiry';
        END IF;

        IF v_is_privileged OR public.rbac_allows(ARRAY['jahresmeisterschaft.view', 'jahresmeisterschaft.manage']) THEN
            SELECT COUNT(*)::INTEGER INTO v_board_ocr_count
            FROM public.contest_ocr_logs ocr
            WHERE ocr.contest_type = 'standblatt'
              AND COALESCE(ocr.raw_response->>'status', '') NOT IN ('imported', 'rejected');
        END IF;

        IF v_is_privileged OR public.rbac_allows(ARRAY['rechnungen.view', 'rechnungen.manage']) THEN
            SELECT COUNT(*)::INTEGER INTO v_board_invoices_draft_count
            FROM public.invoices inv
            WHERE LOWER(COALESCE(inv.status, '')) NOT IN ('storniert', 'bezahlt')
              AND (
                LOWER(COALESCE(inv.status, '')) = 'entwurf'
                OR LOWER(COALESCE(inv.mail_status, 'entwurf')) = 'entwurf'
              );

            SELECT COUNT(*)::INTEGER INTO v_board_invoices_overdue_count
            FROM public.invoices inv
            WHERE LOWER(COALESCE(inv.status, '')) IN ('offen', 'teilbezahlt', 'gemahnt')
              AND LOWER(COALESCE(inv.mail_status, '')) IN ('versendet', 'gesendet')
              AND COALESCE(inv.total_amount, 0) > 0
              AND COALESCE(inv.open_amount, inv.total_amount) > 0
              AND LOWER(COALESCE(inv.source_module, '')) <> 'vermietung'
              AND (
                (inv.due_date IS NOT NULL AND inv.due_date < CURRENT_DATE)
                OR (inv.due_date IS NULL AND inv.created_at::date < (CURRENT_DATE - INTERVAL '30 days')::date)
              );

            v_board_invoices_total := v_board_invoices_draft_count + v_board_invoices_overdue_count;
        END IF;

        IF v_is_privileged OR public.rbac_allows(ARRAY['umfragen.view', 'umfragen.manage']) THEN
            SELECT COUNT(*)::INTEGER INTO v_board_polls_past_count
            FROM public.poll_events pe
            WHERE pe.aktiv = true AND pe.datum IS NOT NULL AND pe.datum < CURRENT_DATE;
        END IF;

        IF v_is_privileged OR public.rbac_allows(ARRAY['mail.view', 'mail.manage']) THEN
            SELECT COUNT(*)::INTEGER INTO v_board_mails_failed_count
            FROM public.mail_logs ml WHERE ml.status IN ('fehler', 'failed');
        END IF;

        IF v_is_privileged OR public.rbac_allows(ARRAY['resultate.view', 'resultate.manage']) THEN
            SELECT COUNT(*)::INTEGER INTO v_board_ssv_rankings_count
            FROM public.official_ranking_documents ord
            WHERE ord.status IN ('draft', 'needs_review');

            SELECT COUNT(*)::INTEGER INTO v_board_result_mails_count
            FROM public.result_mail_inbox rmi
            WHERE rmi.status IN ('pending', 'needs_review');

            v_board_resultate_total := v_board_ssv_rankings_count + v_board_result_mails_count;
        END IF;

        v_board_total := v_board_rentals_count
                       + v_board_ocr_count
                       + v_board_invoices_total
                       + v_board_polls_past_count
                       + v_board_mails_failed_count
                       + v_board_resultate_total;
    END IF;

    v_total := v_rsvps_count + v_invoices_count + v_board_total;

    RETURN jsonb_build_object(
        'total', v_total,
        'member_rsvps', v_rsvps_count,
        'member_invoices', v_invoices_count,
        'board_rentals', v_board_rentals_count,
        'board_ocr', v_board_ocr_count,
        'board_invoices_draft', v_board_invoices_draft_count,
        'board_invoices_overdue', v_board_invoices_overdue_count,
        'board_invoices_total', v_board_invoices_total,
        'board_polls_past', v_board_polls_past_count,
        'board_mails_failed', v_board_mails_failed_count,
        'board_ssv_rankings', v_board_ssv_rankings_count,
        'board_result_mails', v_board_result_mails_count,
        'board_resultate_total', v_board_resultate_total,
        'board_total', v_board_total
    );
END;
$function$;

ALTER FUNCTION public.get_member_pendenzen_count(TEXT, BOOLEAN) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.get_member_pendenzen_count(TEXT, BOOLEAN) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_member_pendenzen_count(TEXT, BOOLEAN) TO authenticated, service_role;

COMMIT;

NOTIFY pgrst, 'reload schema';
