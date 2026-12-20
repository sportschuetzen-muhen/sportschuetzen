-- =====================================================================
-- Migration 168: Rechnungen Pendenzen-RPC & Datenbereinigung
-- - Löscht Testdatensatz VM-26-0459 (kk kk, ohne FiBu/rental_requests)
-- - Bereinigt open_amount auf 7 bezahlten Inventar-/Depot-Altrechnungen
-- - Korrigiert open_amount & due_date auf offener Rechnung RE-26-0460
-- - Korrigiert get_member_pendenzen_count() (keine stornierten Entwürfe,
--   korrekte Überfälligkeits-Zählung inkl. Fallback 30 Tage & teilbezahlt)
-- =====================================================================

BEGIN;

-- 1. Temporäre Trigger-Deaktivierung ausschliesslich innerhalb dieser Transaktion
ALTER TABLE public.invoices DISABLE TRIGGER trg_invoices_gobd_guard;
ALTER TABLE public.invoice_positions DISABLE TRIGGER trg_invoice_positions_gobd_guard;
ALTER TABLE public.invoice_payments DISABLE TRIGGER trg_invoice_payments_integrity;
ALTER TABLE public.invoice_payments DISABLE TRIGGER trg_invoice_payments_sync;

-- 1a. Testdatensatz VM-26-0459 gezielt entfernen
DELETE FROM public.invoice_payments WHERE invoice_id = 'VM-26-0459';
DELETE FROM public.invoice_positions WHERE invoice_id = 'VM-26-0459';
DELETE FROM public.invoices WHERE id = 'VM-26-0459';

-- 1b. 7 bezahlte Alt-Rechnungen (mit Zahlungsdatum & Journalbuchung, aber open_amount <> 0) bereinigen
UPDATE public.invoices
SET open_amount = 0.00,
    updated_at = NOW()
WHERE id IN (
    'DP-26-0392', 'DP-26-0455',
    'MV-26-0390', 'MV-26-0394', 'MV-26-0395', 'MV-26-0396', 'MV-26-0409'
)
  AND LOWER(status) = 'bezahlt'
  AND COALESCE(open_amount, 0.00) <> 0.00;

-- 1c. Offene Rechnung RE-26-0460 (Gemeinde Muhen, CHF 1'423.75, keine Zahlungen) korrigieren
UPDATE public.invoices
SET open_amount = total_amount,
    due_date = COALESCE(due_date, DATE '2026-12-08'),
    updated_at = NOW()
WHERE id = 'RE-26-0460'
  AND LOWER(status) = 'offen'
  AND COALESCE(open_amount, 0.00) = 0.00
  AND NOT EXISTS (SELECT 1 FROM public.invoice_payments WHERE invoice_id = 'RE-26-0460');

-- 1d. Alle GoBD- und Payment-Trigger sofort wieder aktivieren
ALTER TABLE public.invoices ENABLE TRIGGER trg_invoices_gobd_guard;
ALTER TABLE public.invoice_positions ENABLE TRIGGER trg_invoice_positions_gobd_guard;
ALTER TABLE public.invoice_payments ENABLE TRIGGER trg_invoice_payments_integrity;
ALTER TABLE public.invoice_payments ENABLE TRIGGER trg_invoice_payments_sync;

-- 2. Pendenzen-RPC korrigieren (stornierte & bezahlte aus Entwürfen ausschliessen, Überfälligkeit konsistent)
CREATE OR REPLACE FUNCTION public.get_member_pendenzen_count(p_lizenz text DEFAULT NULL::text, p_is_board boolean DEFAULT false)
 RETURNS jsonb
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

        v_board_total := v_board_rentals_count
                       + v_board_ocr_count
                       + v_board_invoices_total
                       + v_board_polls_past_count
                       + v_board_mails_failed_count;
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
        'board_total', v_board_total
    );
END;
$function$;

COMMIT;
