-- ==============================================================================
-- Migration 147: GoBD-konforme Reihenfolge & UTF-8 in ensure_rental_proforma_invoice
-- ==============================================================================
-- Hintergrund (Migration 145 / SP-2026-003):
--   trg_invoice_positions_gobd_guard blockiert INSERTs in public.invoice_positions,
--   sobald public.invoices.mail_status bereits auf 'versendet' steht.
--   ensure_rental_proforma_invoice legte die Rechnung bisher direkt mit
--   mail_status = 'versendet' an und fügte erst danach die Position ein.
--
-- Behebung:
--   1. Rechnung zunächst als Entwurf ('offen', mail_status = 'entwurf') anlegen.
--   2. Rechnungsposition in public.invoice_positions einfügen.
--   3. Rechnung innerhalb derselben Transaktion final auf 'versendet' (bzw.
--      'bezahlt' falls bereits bezahlt) sperren -> GoBD-Schutz bleibt vollständig aktiv.
--   4. Korrekte UTF-8-Umlaute für Schützenstube / Sportschützen wiederherstellen.
-- ==============================================================================

CREATE OR REPLACE FUNCTION public.ensure_rental_proforma_invoice(p_booking_number text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
    v_rental RECORD;
    v_inv_id VARCHAR(50);
    v_existing_inv RECORD;
    v_recipient JSONB;
    v_amount NUMERIC(10,2);
    v_date_str TEXT;
BEGIN
    IF NOT (
        COALESCE(auth.role(), '') = 'service_role'
        OR session_user IN ('postgres', 'supabase_admin')
        OR public.rbac_invoicing_write()
        OR auth.has_role('admin')
    ) THEN
        RAISE EXCEPTION 'Keine Berechtigung zum Erstellen von Proforma-Rechnungen.' USING ERRCODE = '42501';
    END IF;

    SELECT * INTO v_rental FROM public.rental_requests
    WHERE booking_number = p_booking_number OR id::text = p_booking_number
    LIMIT 1;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('success', false, 'error', 'Buchung nicht gefunden: ' || COALESCE(p_booking_number, 'NULL'));
    END IF;

    v_amount := COALESCE(v_rental.total_amount_chf, 300.00);
    v_date_str := to_char(COALESCE(v_rental.start_date, CURRENT_DATE), 'DD.MM.YYYY');

    v_recipient := jsonb_build_object(
        'name', trim(COALESCE(v_rental.salutation, '') || ' ' || v_rental.first_name || ' ' || v_rental.last_name),
        'salutation', COALESCE(v_rental.salutation, ''),
        'vorname', v_rental.first_name,
        'nachname', v_rental.last_name,
        'strasse', COALESCE(v_rental.street, ''),
        'plz', COALESCE(v_rental.post_code, ''),
        'ort', COALESCE(v_rental.city, ''),
        'email', COALESCE(v_rental.email, ''),
        'telefon', COALESCE(v_rental.phone, '')
    );

    IF v_rental.invoice_id IS NOT NULL THEN
        SELECT * INTO v_existing_inv FROM public.invoices WHERE id = v_rental.invoice_id;
        IF FOUND THEN
            RETURN jsonb_build_object('success', true, 'invoice_id', v_existing_inv.id, 'is_new', false);
        END IF;
    END IF;

    SELECT * INTO v_existing_inv FROM public.invoices
    WHERE source_module = 'vermietung' AND (source_id = v_rental.booking_number OR source_id = v_rental.id::text)
    LIMIT 1;

    IF FOUND THEN
        UPDATE public.rental_requests SET invoice_id = v_existing_inv.id WHERE id = v_rental.id;
        RETURN jsonb_build_object('success', true, 'invoice_id', v_existing_inv.id, 'is_new', false);
    END IF;

    BEGIN
        SELECT public.next_invoice_number('VM', EXTRACT(year FROM COALESCE(v_rental.start_date, CURRENT_DATE))::int) INTO v_inv_id;
    EXCEPTION WHEN OTHERS THEN
        v_inv_id := NULL;
    END;

    IF v_inv_id IS NULL OR v_inv_id = '' THEN
        v_inv_id := 'VM-' || to_char(CURRENT_DATE, 'YY') || '-' || upper(substr(md5(random()::text), 1, 4));
    END IF;

    -- 1. Rechnung zunächst als Entwurf anlegen, damit trg_invoice_positions_gobd_guard die Position zulässt
    INSERT INTO public.invoices (
        id, year, type, status, total_amount, open_amount, currency,
        source_module, source_id, recipient_name, recipient_address, sender_address,
        notes, due_date, mail_status, pdf_url, pdf_storage_path
    ) VALUES (
        v_inv_id,
        EXTRACT(year FROM COALESCE(v_rental.start_date, CURRENT_DATE))::int,
        'Vermietung',
        'offen',
        v_amount,
        v_amount,
        'CHF',
        'vermietung',
        v_rental.booking_number,
        trim(v_rental.first_name || ' ' || v_rental.last_name),
        v_recipient,
        jsonb_build_object('bereich', 'Vermietung Schützenstube', 'funktion', 'Vermieter', 'verein', 'Sportschützen Muhen'),
        'Mietvertrag ' || v_rental.booking_number,
        (CURRENT_DATE + INTERVAL '14 days')::date,
        'entwurf',
        v_rental.contract_file_url,
        v_rental.contract_storage_path
    );

    -- 2. Rechnungsposition einfügen (solange Entwurf)
    INSERT INTO public.invoice_positions (
        invoice_id, position_nr, description, quantity, unit_price, amount, konto, type
    ) VALUES (
        v_inv_id, 1,
        'Miete Schützenstube Muhen (' || v_date_str || ')',
        1.00, v_amount, v_amount, '3400', 'vermietung'
    );

    -- 3. Rechnung in derselben Transaktion finalisieren & GoBD-sperren
    UPDATE public.invoices
    SET
        status      = CASE WHEN v_rental.status = 'paid' OR v_rental.is_paid = true THEN 'bezahlt' ELSE 'offen' END,
        open_amount = CASE WHEN v_rental.status = 'paid' OR v_rental.is_paid = true THEN 0.00 ELSE v_amount END,
        mail_status = 'versendet'
    WHERE id = v_inv_id;

    UPDATE public.rental_requests SET invoice_id = v_inv_id WHERE id = v_rental.id;

    RETURN jsonb_build_object('success', true, 'invoice_id', v_inv_id, 'is_new', true);
END;
$function$;

REVOKE ALL ON FUNCTION public.ensure_rental_proforma_invoice(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.ensure_rental_proforma_invoice(text) TO authenticated, service_role;
