-- ==============================================================================
-- 160_rental_inquiry_to_contract_and_template.sql
-- Migration: Umwandlung Vorab-Terminanfrage (A-) -> Mietvertrag (V-) & Vorlage
-- Projekt: Vereinsportal Sportschützen Muhen
--
-- Inhalte:
-- 1. Neue Systemvorlage 'vm_anfrage_freigabe' in public.document_templates
--    (Bezug auf erfolgte Terminprüfung, neue V-Vertragsnummer, optionaler
--    {freigabe_hinweis}-Block, Outlook-/MSO-kompatibles Layout).
-- 2. SECURITY DEFINER-RPC public.approve_rental_inquiry(p_rental_id, p_note, p_actor):
--    Wandelt A-YYYY-NNNN / A-YYYY-N### atomar & kollisionssicher in V-... um,
--    setzt is_inquiry = false, status = 'contract_sent', datum_vertrag = CURRENT_DATE,
--    leert evtl. veraltete Vertrags-PDF-Links und protokolliert die Umwandlung
--    inkl. alter Anfragenummer im Audit-Log (rental_status_logs).
-- ==============================================================================

BEGIN;

-- 1. Neue Systemvorlage: vm_anfrage_freigabe
INSERT INTO public.document_templates (
    id, category, code, title, description, intro, outro, notice,
    mail_subject, mail_body, due_days, is_system, is_active, version, updated_at
) VALUES (
    'vm_anfrage_freigabe',
    'vermietung_mail',
    'vm_anfrage_freigabe',
    'Mail: Terminanfrage bestätigt & Mietvertrag',
    'Mietvertrag & QR-Rechnung nach erfolgreicher interner Prüfung einer Vorab-Terminanfrage (Umwandlung A- in V-Nummer, inkl. optionalem Hinweis).',
    '', '', '',
    'Mietvertrag Schützenstube am {mietdatum} – {vertragsnr} (Terminanfrage bestätigt)',
    '<p>Guten Tag {mieter_vorname} {mieter_nachname},</p>' || E'\n\n' ||
    '<p>gute Neuigkeiten: Wir haben deine Terminanfrage (<strong>{anfragenr}</strong>) für die Schützenstube Muhen am {mietdatum} intern geprüft und freuen uns, dir mitteilen zu können, dass die Vermietung möglich ist!</p>' || E'\n\n' ||
    '<p>Deine Anfrage wurde nun in eine verbindliche Reservation unter der neuen Vertragsnummer <strong>{vertragsnr}</strong> umgewandelt. Anbei erhältst du den offiziellen Mietvertrag inklusive Schweizer QR-Rechnung.</p>' || E'\n\n' ||
    '<p>{freigabe_hinweis}</p>' || E'\n\n' ||
    '<table class="vm-info-table" cellpadding="0" cellspacing="0" border="0" width="100%" style="width:100%; border-collapse:collapse; margin:14px 0; border:1px solid #e2e8f0;">' || E'\n' ||
    '  <tr><td style="padding:8px 12px; background-color:#f8fafc; border-bottom:1px solid #e2e8f0; width:165px; color:#475569; font-size:13.5px;"><strong>Vertragsnummer</strong></td><td style="padding:8px 12px; border-bottom:1px solid #e2e8f0; color:#0f172a; font-size:13.5px;"><strong>{vertragsnr}</strong></td></tr>' || E'\n' ||
    '  <tr><td style="padding:8px 12px; background-color:#f8fafc; border-bottom:1px solid #e2e8f0; color:#475569; font-size:13.5px;"><strong>Ursprüngliche Anfrage</strong></td><td style="padding:8px 12px; border-bottom:1px solid #e2e8f0; color:#0f172a; font-size:13.5px;">{anfragenr}</td></tr>' || E'\n' ||
    '  <tr><td style="padding:8px 12px; background-color:#f8fafc; border-bottom:1px solid #e2e8f0; color:#475569; font-size:13.5px;"><strong>Mietdatum</strong></td><td style="padding:8px 12px; border-bottom:1px solid #e2e8f0; color:#0f172a; font-size:13.5px;">{mietdatum} (Festbeginn: {festbeginn})</td></tr>' || E'\n' ||
    '  <tr><td style="padding:8px 12px; background-color:#f8fafc; border-bottom:1px solid #e2e8f0; color:#475569; font-size:13.5px;"><strong>Mietbetrag</strong></td><td style="padding:8px 12px; border-bottom:1px solid #e2e8f0; color:#0f172a; font-size:13.5px;"><strong>CHF {mietbetrag}</strong></td></tr>' || E'\n' ||
    '  <tr><td style="padding:8px 12px; background-color:#f8fafc; color:#475569; font-size:13.5px;"><strong>Zahlungsfrist</strong></td><td style="padding:8px 12px; color:#0f172a; font-size:13.5px;">{zahlungsfrist_tage} Tage</td></tr>' || E'\n' ||
    '</table>' || E'\n\n' ||
    '<div class="club-banner-callout" style="background-color: #fffbeb; border-left: 4px solid #f59e0b; border-radius: 6px; padding: 12px 16px; margin: 16px 0; font-size: 13.5px; line-height: 1.55; color: #78350f;">' || E'\n' ||
    '  <strong>Wichtige Hinweise zum Abschluss:</strong><br>' || E'\n' ||
    '  <strong>Vertragsabschluss:</strong> Wirksam mit der Zahlung von CHF {mietbetrag} innert {zahlungsfrist_tage} Tagen.<br>' || E'\n' ||
    '  <strong>Zahlung:</strong> Bitte CHF {mietbetrag} via <strong>QR-Einzahlungsschein auf der letzten Seite</strong> des PDF-Anhanges überweisen.' || E'\n' ||
    '</div>' || E'\n\n' ||
    '<p>Wir freuen uns, dich bald bei uns in der Schützenstube begrüssen zu dürfen.</p>' || E'\n\n' ||
    '<p>Freundliche Grüsse<br><strong>Sportschützen Muhen</strong></p>' || E'\n' ||
    '<p>{vermieter_name}<br>Telefon: {vermieter_telefon}<br>E-Mail: {vermieter_email}</p>',
    NULL, true, true, 1, now()
) ON CONFLICT (id) DO UPDATE SET
    title = EXCLUDED.title,
    description = EXCLUDED.description,
    mail_subject = EXCLUDED.mail_subject,
    mail_body = EXCLUDED.mail_body,
    category = 'vermietung_mail',
    is_system = true,
    is_active = true,
    version = public.document_templates.version + 1,
    updated_at = now();

-- 2. Atomare RPC zur Freigabe einer Vorab-Terminanfrage (A- -> V-)
CREATE OR REPLACE FUNCTION public.approve_rental_inquiry(
    p_rental_id UUID,
    p_note      TEXT DEFAULT NULL,
    p_actor     TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_rental     RECORD;
    v_old_vnr    TEXT;
    v_candidate  TEXT;
    v_new_vnr    TEXT;
    v_clean_note TEXT;
    v_comment    TEXT;
    v_actor      TEXT;
BEGIN
    IF NOT (
        COALESCE(auth.role(), '') = 'service_role'
        OR session_user IN ('postgres', 'supabase_admin')
        OR public.rbac_allows(ARRAY['vermietung.manage'])
    ) THEN
        RAISE EXCEPTION 'Keine Berechtigung (vermietung.manage erforderlich).' USING ERRCODE = '42501';
    END IF;

    IF p_rental_id IS NULL THEN
        RAISE EXCEPTION 'Ungültige Buchungs-ID (NULL).';
    END IF;

    SELECT * INTO v_rental
    FROM public.rental_requests
    WHERE id = p_rental_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Reservation mit ID % nicht gefunden.', p_rental_id;
    END IF;

    IF v_rental.status = 'cancelled' THEN
        RAISE EXCEPTION 'Stornierte Reservation (%) kann nicht mehr angenommen werden.', v_rental.booking_number;
    END IF;

    v_old_vnr := v_rental.booking_number;

    IF v_old_vnr ~* '^A-' THEN
        v_candidate := 'V-' || substr(v_old_vnr, 3);
        IF EXISTS (
            SELECT 1
            FROM public.rental_requests
            WHERE booking_number = v_candidate
              AND id <> v_rental.id
        ) THEN
            v_candidate := 'V-' || TO_CHAR(COALESCE(v_rental.start_date, CURRENT_DATE), 'YYYY')
                        || '-' || LPAD(nextval('public.rental_booking_seq')::TEXT, 4, '0');
        END IF;
        v_new_vnr := v_candidate;
    ELSE
        v_new_vnr := v_old_vnr;
    END IF;

    v_clean_note := NULLIF(btrim(COALESCE(p_note, '')), '');
    v_actor := COALESCE(NULLIF(btrim(COALESCE(p_actor, '')), ''), 'Vorstand');

    v_comment := format('Vorab-Anfrage %s angenommen und in Vertrag %s umgewandelt', v_old_vnr, v_new_vnr);
    IF v_clean_note IS NOT NULL THEN
        v_comment := v_comment || ' – Hinweis: ' || v_clean_note;
    END IF;

    PERFORM set_config('app.rental_log_comment', v_comment, true);
    PERFORM set_config('app.rental_log_actor', v_actor, true);

    UPDATE public.rental_requests
    SET booking_number = v_new_vnr,
        is_inquiry = false,
        status = 'contract_sent',
        datum_vertrag = CURRENT_DATE,
        contract_file_url = NULL,
        contract_storage_path = NULL,
        admin_comment = CASE
            WHEN v_clean_note IS NOT NULL THEN
                COALESCE(NULLIF(btrim(admin_comment), '') || E'\n', '') || 'Freigabe-Hinweis: ' || v_clean_note
            ELSE admin_comment
        END,
        updated_at = now()
    WHERE id = v_rental.id;

    PERFORM set_config('app.rental_log_comment', '', true);
    PERFORM set_config('app.rental_log_actor', '', true);

    RETURN jsonb_build_object(
        'success', true,
        'rental_id', v_rental.id,
        'previous_booking_number', v_old_vnr,
        'booking_number', v_new_vnr,
        'datum_vertrag', CURRENT_DATE
    );
END;
$$;

REVOKE ALL ON FUNCTION public.approve_rental_inquiry(UUID, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.approve_rental_inquiry(UUID, TEXT, TEXT) TO authenticated, service_role;

COMMIT;
