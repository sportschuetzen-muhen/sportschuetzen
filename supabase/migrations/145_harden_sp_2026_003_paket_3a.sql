-- ==============================================================================
-- 145_harden_sp_2026_003_paket_3a.sql
-- Migration: SP-2026-003 Welle 3 – Paket 3A (Datenbank, GoBD, Geschäftslogik & RBAC)
-- Projekt: Vereinsportal Sportschützen Muhen
--
-- Behobene Befunde:
--   - SEC-023: Serverseitige GoBD-Mutations-/Löschsperren auf invoices,
--              invoice_positions & invoice_payments (ohne pauschalen
--              service_role- oder GUC-Alleinvertrauens-Bypass)
--   - SEC-034: Race-Conditions (FOR UPDATE / Advisory Lock / Partial Unique Index),
--              kontrollierte Überzahlungstoleranz (CHF 50.00 -> Konto 2040),
--              Schichtwechsel-Sperre, Poll-Aktiv-/Fristprüfung & Trigger-Audit
--   - SEC-035: Modulgenaue RBAC & Deaktivierungsschutz in get_member_pendenzen_count(),
--              Bereinigung inaktiver user_roles, Härtung get_system_mail*(),
--              search_path für sync_invoice_payments_status() & log_mail_sent()
--   - SEC-038 (Stufe 1): Spalte bank_mail_ingest_logs.auth_verification für
--              Infomaniak-Authentication-Results-Telemetrie (ohne harte Sperre)
-- ==============================================================================

BEGIN;

-- ==============================================================================
-- 1. Kontenplan, Toleranz-Konfiguration & Tabellen-Constraints (SEC-034c)
-- ==============================================================================

INSERT INTO public.accounting_accounts (konto, bezeichnung, klasse, eroeffnungssaldo, sort_order)
VALUES ('2040', 'Guthaben Mitglieder / Überzahlungen', 'Passiven', 0.00, 405)
ON CONFLICT (konto) DO NOTHING;

INSERT INTO public.system_app_configs (key, value, category, description)
VALUES (
    'invoice_overpayment_tolerance_chf',
    '50.00',
    'invoicing',
    'Maximal zulässige Klein-Überzahlung pro Rechnung in CHF (Überschuss wird auf Passivkonto 2040 gebucht)'
)
ON CONFLICT (key) DO NOTHING;

ALTER TABLE public.invoice_payments
    ADD COLUMN IF NOT EXISTS applied_amount NUMERIC(10,2),
    ADD COLUMN IF NOT EXISTS overpayment_amount NUMERIC(10,2) NOT NULL DEFAULT 0.00,
    ADD COLUMN IF NOT EXISTS overpayment_journal_entry_id BIGINT REFERENCES public.accounting_journal(id) ON DELETE SET NULL;

-- Bestehende Zahlungen sauber backfillen
UPDATE public.invoice_payments ip
SET applied_amount = LEAST(ip.amount, COALESCE(i.total_amount, ip.amount)),
    overpayment_amount = GREATEST(0.00, ROUND(ip.amount - LEAST(ip.amount, COALESCE(i.total_amount, ip.amount)), 2))
FROM public.invoices i
WHERE i.id = ip.invoice_id
  AND ip.applied_amount IS NULL;

UPDATE public.invoice_payments
SET applied_amount = amount,
    overpayment_amount = 0.00
WHERE applied_amount IS NULL;

ALTER TABLE public.invoice_payments
    ALTER COLUMN applied_amount SET NOT NULL;

ALTER TABLE public.invoice_payments DROP CONSTRAINT IF EXISTS chk_invoice_payments_positive;
ALTER TABLE public.invoice_payments
    ADD CONSTRAINT chk_invoice_payments_positive
    CHECK (
        amount > 0
        AND applied_amount >= 0
        AND overpayment_amount >= 0
        AND ROUND(applied_amount + overpayment_amount, 2) = ROUND(amount, 2)
    );

ALTER TABLE public.invoices DROP CONSTRAINT IF EXISTS chk_invoices_non_negative_amounts;
ALTER TABLE public.invoices
    ADD CONSTRAINT chk_invoices_non_negative_amounts
    CHECK (total_amount >= 0 AND (open_amount IS NULL OR open_amount >= 0));

ALTER TABLE public.invoice_positions DROP CONSTRAINT IF EXISTS chk_invoice_positions_positive_qty;
ALTER TABLE public.invoice_positions
    ADD CONSTRAINT chk_invoice_positions_positive_qty
    CHECK (quantity > 0);

-- Hinweis: unit_price und amount auf invoice_positions bleiben bewusst ohne >= 0 Check,
-- da legitime Rabatte/Sponsoring-Gutschriften mit negativen Beträgen existieren.

ALTER TABLE public.bank_mail_ingest_logs
    ADD COLUMN IF NOT EXISTS auth_verification JSONB;


-- ==============================================================================
-- 2. GoBD-Integritätstrigger auf invoice_payments, invoices & invoice_positions
--    (SEC-023 & SEC-034c – kein pauschaler service_role-Bypass, kein GUC-Vertrauen)
-- ==============================================================================

CREATE OR REPLACE FUNCTION public.enforce_invoice_payments_integrity()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
    v_inv         RECORD;
    v_open_before NUMERIC(10,2);
    v_tolerance   NUMERIC(10,2) := 50.00;
    v_calc_applied NUMERIC(10,2);
    v_calc_excess  NUMERIC(10,2);
    v_cfg_raw     TEXT;
BEGIN
    IF TG_OP = 'UPDATE' THEN
        RAISE EXCEPTION 'GOBD_LOCK: Bestehende Zahlungseinträge in invoice_payments sind unveränderlich (append-only).'
            USING ERRCODE = '42501';
    END IF;

    IF NEW.amount IS NULL OR NEW.amount <= 0 THEN
        RAISE EXCEPTION 'VALIDATION_ERROR: Zahlungsbetrag muss grösser als 0 sein.'
            USING ERRCODE = 'P0001';
    END IF;

    SELECT * INTO v_inv
    FROM public.invoices
    WHERE id = NEW.invoice_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'VALIDATION_ERROR: Rechnung % existiert nicht.', NEW.invoice_id
            USING ERRCODE = 'P0001';
    END IF;

    IF LOWER(COALESCE(v_inv.status, '')) = 'storniert' THEN
        RAISE EXCEPTION 'GOBD_LOCK: Rechnung % ist storniert und kann keine Zahlungen annehmen.', NEW.invoice_id
            USING ERRCODE = 'P0001';
    END IF;

    v_open_before := COALESCE(v_inv.open_amount, v_inv.total_amount, 0.00);
    IF LOWER(COALESCE(v_inv.status, '')) = 'bezahlt' OR v_open_before <= 0.00 THEN
        RAISE EXCEPTION 'ALREADY_PAID: Rechnung % ist bereits vollständig bezahlt.', NEW.invoice_id
            USING ERRCODE = 'P0001';
    END IF;

    BEGIN
        SELECT value INTO v_cfg_raw
        FROM public.system_app_configs
        WHERE key = 'invoice_overpayment_tolerance_chf'
        LIMIT 1;
        IF v_cfg_raw IS NOT NULL AND btrim(v_cfg_raw) <> '' THEN
            v_tolerance := GREATEST(0.00, COALESCE(v_cfg_raw::NUMERIC(10,2), 50.00));
        END IF;
    EXCEPTION WHEN OTHERS THEN
        v_tolerance := 50.00;
    END;

    v_calc_applied := ROUND(LEAST(NEW.amount, v_open_before), 2);
    v_calc_excess  := ROUND(GREATEST(0.00, NEW.amount - v_open_before), 2);

    IF v_calc_excess > v_tolerance THEN
        RAISE EXCEPTION 'OVERPAYMENT_EXCEEDS_TOLERANCE: Überzahlung CHF % überschreitet die zulässige Toleranz von CHF %.',
            to_char(v_calc_excess, 'FM999990.00'), to_char(v_tolerance, 'FM999990.00')
            USING ERRCODE = 'P0001';
    END IF;

    IF NEW.applied_amount IS NULL THEN
        NEW.applied_amount := v_calc_applied;
        NEW.overpayment_amount := v_calc_excess;
    ELSE
        NEW.applied_amount := ROUND(NEW.applied_amount, 2);
        NEW.overpayment_amount := ROUND(COALESCE(NEW.overpayment_amount, 0.00), 2);
        IF NEW.applied_amount > v_open_before
           OR NEW.overpayment_amount > v_tolerance
           OR ROUND(NEW.applied_amount + NEW.overpayment_amount, 2) <> ROUND(NEW.amount, 2) THEN
            RAISE EXCEPTION 'VALIDATION_ERROR: Ungültige Aufteilung zwischen Tilgung (%) und Überzahlung (%).',
                NEW.applied_amount, NEW.overpayment_amount
                USING ERRCODE = 'P0001';
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_invoice_payments_integrity ON public.invoice_payments;
CREATE TRIGGER trg_invoice_payments_integrity
    BEFORE INSERT OR UPDATE ON public.invoice_payments
    FOR EACH ROW
    EXECUTE FUNCTION public.enforce_invoice_payments_integrity();


CREATE OR REPLACE FUNCTION public.sync_invoice_payments_status()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
    v_invoice_id      VARCHAR(50);
    v_total_amount    NUMERIC(10,2);
    v_applied_paid    NUMERIC(10,2);
    v_open_balance    NUMERIC(10,2);
    v_current_status  VARCHAR(30);
    v_last_pay_date   DATE;
    v_last_pay_method VARCHAR(50);
    v_last_doc_ref    VARCHAR(100);
BEGIN
    IF TG_OP = 'DELETE' THEN
        v_invoice_id := OLD.invoice_id;
    ELSE
        v_invoice_id := NEW.invoice_id;
    END IF;

    SELECT total_amount, status
    INTO v_total_amount, v_current_status
    FROM public.invoices
    WHERE id = v_invoice_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RETURN NULL;
    END IF;

    SELECT
        COALESCE(SUM(applied_amount), 0.00),
        MAX(payment_date),
        (SELECT payment_method FROM public.invoice_payments WHERE invoice_id = v_invoice_id ORDER BY payment_date DESC, created_at DESC LIMIT 1),
        (SELECT document_ref FROM public.invoice_payments WHERE invoice_id = v_invoice_id ORDER BY payment_date DESC, created_at DESC LIMIT 1)
    INTO
        v_applied_paid,
        v_last_pay_date,
        v_last_pay_method,
        v_last_doc_ref
    FROM public.invoice_payments
    WHERE invoice_id = v_invoice_id;

    v_open_balance := GREATEST(0.00, COALESCE(v_total_amount, 0.00) - v_applied_paid);

    IF LOWER(COALESCE(v_current_status, '')) NOT IN ('storniert', 'entwurf') THEN
        IF v_open_balance <= 0.00 AND COALESCE(v_total_amount, 0.00) > 0 THEN
            v_current_status := 'bezahlt';
        ELSIF v_applied_paid > 0.00 THEN
            v_current_status := 'teilbezahlt';
        ELSE
            IF LOWER(COALESCE(v_current_status, '')) IN ('bezahlt', 'teilbezahlt') THEN
                v_current_status := 'offen';
            END IF;
        END IF;
    END IF;

    UPDATE public.invoices
    SET
        open_amount    = v_open_balance,
        status         = v_current_status,
        payment_date   = v_last_pay_date,
        payment_method = COALESCE(v_last_pay_method, invoices.payment_method),
        document_ref   = COALESCE(v_last_doc_ref, invoices.document_ref),
        updated_at     = now()
    WHERE id = v_invoice_id;

    RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.sync_invoice_payments_status() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sync_invoice_payments_status() TO postgres, service_role;


CREATE OR REPLACE FUNCTION public.enforce_invoice_gobd_immutability()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
    v_is_sent         BOOLEAN;
    v_has_payments    BOOLEAN;
    v_is_paid         BOOLEAN;
    v_is_cancelled    BOOLEAN;
    v_changed_dunning BOOLEAN;
    v_changed_cancel  BOOLEAN;
    v_changed_pay     BOOLEAN;
    v_changed_status  BOOLEAN;
    v_actual_paid     NUMERIC(10,2);
    v_expected_open   NUMERIC(10,2);
    v_expected_status TEXT;
BEGIN
    v_is_sent := COALESCE(LOWER(OLD.mail_status), 'entwurf') IN ('versendet', 'gesendet')
                 OR OLD.send_date IS NOT NULL;
    v_has_payments := EXISTS (SELECT 1 FROM public.invoice_payments WHERE invoice_id = OLD.id);
    v_is_paid := LOWER(COALESCE(OLD.status, '')) IN ('bezahlt', 'teilbezahlt') OR v_has_payments;
    v_is_cancelled := LOWER(COALESCE(OLD.status, '')) = 'storniert';

    IF TG_OP = 'DELETE' THEN
        IF v_is_sent OR v_is_paid OR v_is_cancelled THEN
            RAISE EXCEPTION 'GOBD_LOCK: Rechnung % darf nach Versand, Zahlung oder Stornierung nicht mehr physisch gelöscht werden. Bitte storniere den Beleg.', OLD.id
                USING ERRCODE = '42501';
        END IF;
        RETURN OLD;
    END IF;

    -- Reiner Entwurf (unversendet, unbezahlt, nicht storniert) darf frei bearbeitet werden
    IF NOT v_is_sent AND NOT v_is_paid AND NOT v_is_cancelled THEN
        RETURN NEW;
    END IF;

    -- Ab hier: versendet, bezahlt/teilbezahlt oder storniert -> Kopfdaten für ALLE Rollen unveränderlich
    IF NEW.id IS DISTINCT FROM OLD.id
       OR NEW.person_number IS DISTINCT FROM OLD.person_number
       OR NEW.recipient_name IS DISTINCT FROM OLD.recipient_name
       OR NEW.recipient_address IS DISTINCT FROM OLD.recipient_address
       OR NEW.sender_address IS DISTINCT FROM OLD.sender_address
       OR NEW.year IS DISTINCT FROM OLD.year
       OR NEW.type IS DISTINCT FROM OLD.type
       OR NEW.currency IS DISTINCT FROM OLD.currency
       OR NEW.total_amount IS DISTINCT FROM OLD.total_amount
       OR NEW.due_date IS DISTINCT FROM OLD.due_date
       OR NEW.source_module IS DISTINCT FROM OLD.source_module
       OR NEW.source_id IS DISTINCT FROM OLD.source_id
       OR NEW.notes IS DISTINCT FROM OLD.notes
       OR NEW.created_at IS DISTINCT FROM OLD.created_at
       OR (v_is_sent AND LOWER(COALESCE(NEW.mail_status, '')) NOT IN ('versendet', 'gesendet'))
       OR (OLD.send_date IS NOT NULL AND NEW.send_date IS DISTINCT FROM OLD.send_date) THEN
        RAISE EXCEPTION 'GOBD_LOCK: Unveränderliche Rechnungsdaten (%) können nach Versand, Zahlung oder Stornierung nicht mehr geändert werden.', OLD.id
            USING ERRCODE = '42501';
    END IF;

    v_changed_dunning := (NEW.mahnstufe IS DISTINCT FROM OLD.mahnstufe)
                      OR (NEW.mahn_datum IS DISTINCT FROM OLD.mahn_datum)
                      OR (NEW.mahn_historie IS DISTINCT FROM OLD.mahn_historie);

    v_changed_cancel := (NEW.cancel_reason IS DISTINCT FROM OLD.cancel_reason)
                     OR (NEW.cancelled_at IS DISTINCT FROM OLD.cancelled_at);

    v_changed_pay := (NEW.open_amount IS DISTINCT FROM OLD.open_amount)
                  OR (NEW.payment_date IS DISTINCT FROM OLD.payment_date)
                  OR (NEW.payment_method IS DISTINCT FROM OLD.payment_method)
                  OR (NEW.document_ref IS DISTINCT FROM OLD.document_ref);

    v_changed_status := (NEW.status IS DISTINCT FROM OLD.status);

    -- Erlaubter Übergang 1: Reines PDF-/Paperless-Metadaten-Update (inkl. updated_at)
    IF NOT v_changed_dunning AND NOT v_changed_cancel AND NOT v_changed_pay AND NOT v_changed_status THEN
        RETURN NEW;
    END IF;

    -- Erlaubter Übergang 2: Mahnwesen (nur auf nicht-stornierter, nicht bezahlter Rechnung)
    IF NOT v_is_cancelled
       AND LOWER(COALESCE(OLD.status, '')) <> 'bezahlt'
       AND NOT v_changed_cancel
       AND NOT v_changed_pay
       AND (NOT v_changed_status OR LOWER(COALESCE(NEW.status, '')) = 'gemahnt')
       AND COALESCE(NEW.mahnstufe, 0) >= COALESCE(OLD.mahnstufe, 0) THEN
        RETURN NEW;
    END IF;

    -- Erlaubter Übergang 3: Revisionssichere Stornierung (nur ohne Zahlungen und nicht bereits storniert)
    IF NOT v_is_paid
       AND NOT v_is_cancelled
       AND LOWER(COALESCE(NEW.status, '')) = 'storniert'
       AND COALESCE(NEW.open_amount, 0.00) = 0.00
       AND NOT v_changed_dunning
       AND NEW.payment_date IS NOT DISTINCT FROM OLD.payment_date
       AND NEW.payment_method IS NOT DISTINCT FROM OLD.payment_method
       AND NEW.document_ref IS NOT DISTINCT FROM OLD.document_ref THEN
        RETURN NEW;
    END IF;

    -- Erlaubter Übergang 4: Zahlungs-Synchronisation ausschliesslich über Trigger-Tiefe >= 2
    -- UND mathematische Verifikation direkt gegen public.invoice_payments (ohne GUC-Vertrauen)
    IF pg_trigger_depth() >= 2
       AND NOT v_changed_dunning
       AND NOT v_changed_cancel THEN
        SELECT COALESCE(SUM(applied_amount), 0.00)
        INTO v_actual_paid
        FROM public.invoice_payments
        WHERE invoice_id = OLD.id;

        v_expected_open := GREATEST(0.00, COALESCE(OLD.total_amount, 0.00) - v_actual_paid);

        IF LOWER(COALESCE(OLD.status, '')) = 'storniert' THEN
            v_expected_status := 'storniert';
        ELSIF v_expected_open <= 0.00 AND COALESCE(OLD.total_amount, 0.00) > 0 THEN
            v_expected_status := 'bezahlt';
        ELSIF v_actual_paid > 0.00 THEN
            v_expected_status := 'teilbezahlt';
        ELSIF LOWER(COALESCE(OLD.status, '')) = 'gemahnt' THEN
            v_expected_status := 'gemahnt';
        ELSE
            v_expected_status := 'offen';
        END IF;

        IF ROUND(COALESCE(NEW.open_amount, -1), 2) = ROUND(v_expected_open, 2)
           AND LOWER(COALESCE(NEW.status, '')) = v_expected_status THEN
            RETURN NEW;
        END IF;
    END IF;

    RAISE EXCEPTION 'GOBD_LOCK: Unzulässige Änderung an Rechnung % (Status: %, Mail-Status: %).',
        OLD.id, OLD.status, OLD.mail_status
        USING ERRCODE = '42501';
END;
$$;

DROP TRIGGER IF EXISTS trg_invoices_gobd_guard ON public.invoices;
CREATE TRIGGER trg_invoices_gobd_guard
    BEFORE UPDATE OR DELETE ON public.invoices
    FOR EACH ROW
    EXECUTE FUNCTION public.enforce_invoice_gobd_immutability();


CREATE OR REPLACE FUNCTION public.enforce_invoice_positions_gobd_immutability()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
    v_inv_id TEXT;
    v_inv    RECORD;
    v_locked BOOLEAN := false;
BEGIN
    v_inv_id := CASE WHEN TG_OP = 'DELETE' THEN OLD.invoice_id ELSE NEW.invoice_id END;

    SELECT status, mail_status, send_date
    INTO v_inv
    FROM public.invoices
    WHERE id = v_inv_id;

    IF FOUND THEN
        v_locked := COALESCE(LOWER(v_inv.mail_status), 'entwurf') IN ('versendet', 'gesendet')
                    OR v_inv.send_date IS NOT NULL
                    OR LOWER(COALESCE(v_inv.status, '')) IN ('bezahlt', 'teilbezahlt', 'storniert')
                    OR EXISTS (SELECT 1 FROM public.invoice_payments WHERE invoice_id = v_inv_id);
        IF v_locked THEN
            RAISE EXCEPTION 'GOBD_LOCK: Rechnungspositionen für % sind nach Versand, Zahlung oder Stornierung unveränderlich.', v_inv_id
                USING ERRCODE = '42501';
        END IF;
    END IF;

    IF TG_OP = 'UPDATE' AND NEW.invoice_id IS DISTINCT FROM OLD.invoice_id THEN
        SELECT status, mail_status, send_date
        INTO v_inv
        FROM public.invoices
        WHERE id = OLD.invoice_id;
        IF FOUND THEN
            v_locked := COALESCE(LOWER(v_inv.mail_status), 'entwurf') IN ('versendet', 'gesendet')
                        OR v_inv.send_date IS NOT NULL
                        OR LOWER(COALESCE(v_inv.status, '')) IN ('bezahlt', 'teilbezahlt', 'storniert')
                        OR EXISTS (SELECT 1 FROM public.invoice_payments WHERE invoice_id = OLD.invoice_id);
            IF v_locked THEN
                RAISE EXCEPTION 'GOBD_LOCK: Rechnungspositionen für % sind nach Versand, Zahlung oder Stornierung unveränderlich.', OLD.invoice_id
                    USING ERRCODE = '42501';
            END IF;
        END IF;
    END IF;

    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;

DROP TRIGGER IF EXISTS trg_invoice_positions_gobd_guard ON public.invoice_positions;
CREATE TRIGGER trg_invoice_positions_gobd_guard
    BEFORE INSERT OR UPDATE OR DELETE ON public.invoice_positions
    FOR EACH ROW
    EXECUTE FUNCTION public.enforce_invoice_positions_gobd_immutability();


-- ==============================================================================
-- 3. record_invoice_payment() mit FOR UPDATE, Toleranzprüfung & Konto 2040
-- ==============================================================================

CREATE OR REPLACE FUNCTION public.record_invoice_payment(
    p_invoice_id character varying,
    p_amount numeric,
    p_payment_date date DEFAULT CURRENT_DATE,
    p_payment_method character varying DEFAULT 'Bank'::character varying,
    p_document_ref character varying DEFAULT NULL::character varying,
    p_notes text DEFAULT NULL::text,
    p_sync_fibu boolean DEFAULT true,
    p_soll_konto character varying DEFAULT NULL::character varying,
    p_haben_konto character varying DEFAULT NULL::character varying
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
    v_inv                   RECORD;
    v_payment_id            UUID;
    v_journal_id            BIGINT := NULL;
    v_overpay_journal_id    BIGINT := NULL;
    v_soll                  VARCHAR(50);
    v_haben                 VARCHAR(50);
    v_doc_ref               VARCHAR(100);
    v_open_before           NUMERIC(10,2);
    v_tolerance             NUMERIC(10,2) := 50.00;
    v_cfg_raw               TEXT;
    v_applied               NUMERIC(10,2);
    v_excess                NUMERIC(10,2);
    v_res                   jsonb;
BEGIN
    IF NOT (
        COALESCE(auth.role(), '') = 'service_role'
        OR session_user IN ('postgres', 'supabase_admin')
        OR public.rbac_invoicing_write()
        OR auth.has_role('admin')
    ) THEN
        RAISE EXCEPTION 'Keine Berechtigung zum Verbuchen von Zahlungen.' USING ERRCODE = '42501';
    END IF;

    SELECT * INTO v_inv
    FROM public.invoices
    WHERE id = p_invoice_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Rechnung % existiert nicht.', p_invoice_id USING ERRCODE = 'P0001';
    END IF;

    IF LOWER(COALESCE(v_inv.status, '')) = 'storniert' THEN
        RAISE EXCEPTION 'Rechnung % ist storniert und kann keine Zahlungen annehmen.', p_invoice_id USING ERRCODE = 'P0001';
    END IF;

    v_open_before := COALESCE(v_inv.open_amount, v_inv.total_amount, 0.00);
    IF LOWER(COALESCE(v_inv.status, '')) = 'bezahlt' OR v_open_before <= 0.00 THEN
        RAISE EXCEPTION 'ALREADY_PAID: Rechnung % ist bereits vollständig bezahlt.', p_invoice_id USING ERRCODE = 'P0001';
    END IF;

    IF p_amount IS NULL OR p_amount <= 0 THEN
        RAISE EXCEPTION 'Zahlungsbetrag muss grösser als 0 sein (erhalten: %)', p_amount USING ERRCODE = 'P0001';
    END IF;

    BEGIN
        SELECT value INTO v_cfg_raw
        FROM public.system_app_configs
        WHERE key = 'invoice_overpayment_tolerance_chf'
        LIMIT 1;
        IF v_cfg_raw IS NOT NULL AND btrim(v_cfg_raw) <> '' THEN
            v_tolerance := GREATEST(0.00, COALESCE(v_cfg_raw::NUMERIC(10,2), 50.00));
        END IF;
    EXCEPTION WHEN OTHERS THEN
        v_tolerance := 50.00;
    END;

    v_applied := ROUND(LEAST(p_amount, v_open_before), 2);
    v_excess  := ROUND(GREATEST(0.00, p_amount - v_open_before), 2);

    IF v_excess > v_tolerance THEN
        RAISE EXCEPTION 'OVERPAYMENT_EXCEEDS_TOLERANCE: Überzahlung CHF % überschreitet die zulässige Toleranz von CHF %.',
            to_char(v_excess, 'FM999990.00'), to_char(v_tolerance, 'FM999990.00')
            USING ERRCODE = 'P0001';
    END IF;

    v_doc_ref := COALESCE(NULLIF(btrim(p_document_ref), ''), 'ZAL-' || p_invoice_id);

    IF p_sync_fibu IS TRUE THEN
        IF p_soll_konto IS NOT NULL AND p_soll_konto <> '' THEN
            v_soll := p_soll_konto;
        ELSIF LOWER(COALESCE(p_payment_method, '')) IN ('bar', 'kassa', 'kassabuch') THEN
            v_soll := '1000';
        ELSE
            v_soll := '1020';
        END IF;

        IF p_haben_konto IS NOT NULL AND p_haben_konto <> '' THEN
            v_haben := p_haben_konto;
        ELSE
            SELECT konto INTO v_haben
            FROM public.invoice_positions
            WHERE invoice_id = p_invoice_id
            LIMIT 1;

            IF v_haben IS NULL OR v_haben = '' THEN
                v_haben := '3400';
            END IF;
        END IF;

        IF v_applied > 0.00 THEN
            INSERT INTO public.accounting_journal (
                jahr, datum, beleg_nr, beschreibung,
                konto_soll, konto_haben, betrag, typ, buchungstyp
            ) VALUES (
                EXTRACT(YEAR FROM p_payment_date)::INTEGER,
                p_payment_date,
                v_doc_ref,
                'Zahlungseingang ' || p_invoice_id || ' (' || v_inv.recipient_name || ')',
                v_soll,
                v_haben,
                v_applied,
                'Rechnung',
                'DEBITOR'
            )
            RETURNING id INTO v_journal_id;
        END IF;

        IF v_excess > 0.00 THEN
            INSERT INTO public.accounting_journal (
                jahr, datum, beleg_nr, beschreibung,
                konto_soll, konto_haben, betrag, typ, buchungstyp
            ) VALUES (
                EXTRACT(YEAR FROM p_payment_date)::INTEGER,
                p_payment_date,
                LEFT('GUT-' || v_doc_ref, 100),
                'Überzahlung / Guthaben ' || p_invoice_id || ' (' || v_inv.recipient_name || ')',
                v_soll,
                '2040',
                v_excess,
                'Guthaben',
                'KREDITOR'
            )
            RETURNING id INTO v_overpay_journal_id;
        END IF;
    END IF;

    INSERT INTO public.invoice_payments (
        invoice_id, payment_date, amount, applied_amount, overpayment_amount,
        payment_method, document_ref, journal_entry_id, overpayment_journal_entry_id, notes
    ) VALUES (
        p_invoice_id, p_payment_date, p_amount, v_applied, v_excess,
        p_payment_method, v_doc_ref, v_journal_id, v_overpay_journal_id,
        CASE
            WHEN v_excess > 0 THEN
                COALESCE(NULLIF(btrim(p_notes), '') || ' | ', '') ||
                format('Überzahlung CHF %s auf Konto 2040 ausgewiesen', to_char(v_excess, 'FM999990.00'))
            ELSE p_notes
        END
    )
    RETURNING id INTO v_payment_id;

    SELECT jsonb_build_object(
        'success', true,
        'payment_id', v_payment_id,
        'invoice_id', p_invoice_id,
        'amount', p_amount,
        'applied_amount', v_applied,
        'overpayment_amount', v_excess,
        'overpayment_account', CASE WHEN v_excess > 0 THEN '2040' ELSE NULL END,
        'overpayment_journal_entry_id', v_overpay_journal_id,
        'status', status,
        'open_amount', open_amount,
        'journal_entry_id', v_journal_id
    ) INTO v_res
    FROM public.invoices
    WHERE id = p_invoice_id;

    RETURN v_res;
END;
$$;


-- ==============================================================================
-- 4. Schichtplanung, Vermietungs-Doppelbuchung & Umfragen (SEC-034a, b, d)
-- ==============================================================================

CREATE OR REPLACE FUNCTION public.register_member_for_shift(
    p_shift_id uuid,
    p_name text,
    p_phone text DEFAULT NULL::text,
    p_email text DEFAULT NULL::text,
    p_notes text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth', 'pg_temp'
AS $$
DECLARE
    v_shift          RECORD;
    v_assigned_count INT;
    v_new_id         UUID;
    v_user_id        UUID;
BEGIN
    v_user_id := auth.uid();
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'Bitte melde dich zuerst an, um dich für eine Schicht einzutragen.' USING ERRCODE = '42501';
    END IF;

    -- Atomarer Row-Lock verhindert parallele Überbuchungen (SEC-034a)
    SELECT * INTO v_shift
    FROM public.event_shifts
    WHERE id = p_shift_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('success', false, 'error', 'Schicht nicht gefunden.');
    END IF;

    IF p_name IS NULL OR TRIM(p_name) = '' THEN
        RETURN jsonb_build_object('success', false, 'error', 'Bitte gib deinen Namen an.');
    END IF;

    SELECT COUNT(*) INTO v_assigned_count
    FROM public.event_shift_assignments
    WHERE shift_id = p_shift_id;

    IF v_assigned_count >= v_shift.required_helpers THEN
        RETURN jsonb_build_object('success', false, 'error', 'Diese Schicht ist bereits vollständig besetzt.');
    END IF;

    IF EXISTS (SELECT 1 FROM public.event_shift_assignments WHERE shift_id = p_shift_id AND user_id = v_user_id) THEN
        RETURN jsonb_build_object('success', false, 'error', 'Du bist für diese Schicht bereits eingetragen.');
    END IF;

    INSERT INTO public.event_shift_assignments (
        shift_id,
        user_id,
        helper_name,
        helper_phone,
        helper_email,
        confirmed_by_helper,
        confirmation_date,
        notes
    ) VALUES (
        p_shift_id,
        v_user_id,
        TRIM(p_name),
        NULLIF(TRIM(p_phone), ''),
        NULLIF(TRIM(p_email), ''),
        true,
        now(),
        NULLIF(TRIM(p_notes), '')
    )
    RETURNING id INTO v_new_id;

    IF (v_assigned_count + 1) >= v_shift.required_helpers THEN
        UPDATE public.event_shifts SET status = 'filled' WHERE id = p_shift_id;
    ELSE
        UPDATE public.event_shifts SET status = 'partially_filled' WHERE id = p_shift_id;
    END IF;

    RETURN jsonb_build_object(
        'success', true,
        'assignment_id', v_new_id,
        'message', 'Du hast dich erfolgreich für die Schicht eingetragen! Vielen Dank für deine Unterstützung.'
    );
END;
$$;


CREATE OR REPLACE FUNCTION public.enforce_shift_assignment_self_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
BEGIN
    IF COALESCE(auth.role(), '') = 'service_role'
       OR session_user IN ('postgres', 'supabase_admin')
       OR public.rbac_allows(ARRAY['anlaesse.manage']) THEN
        RETURN NEW;
    END IF;

    IF NEW.shift_id IS DISTINCT FROM OLD.shift_id
       OR NEW.user_id IS DISTINCT FROM OLD.user_id
       OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
        RAISE EXCEPTION 'Du darfst die Schicht-Zuordnung (shift_id / user_id) nicht direkt ändern.'
            USING ERRCODE = '42501';
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_event_shift_assign_guard ON public.event_shift_assignments;
CREATE TRIGGER trg_event_shift_assign_guard
    BEFORE UPDATE ON public.event_shift_assignments
    FOR EACH ROW
    EXECUTE FUNCTION public.enforce_shift_assignment_self_update();


CREATE UNIQUE INDEX IF NOT EXISTS idx_rental_requests_unique_active_date
    ON public.rental_requests (start_date)
    WHERE status <> 'cancelled' AND COALESCE(is_inquiry, false) = false;


CREATE OR REPLACE FUNCTION public.submit_public_rental_request(p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
    v_first_name   TEXT := btrim(COALESCE(p_payload->>'first_name', ''));
    v_last_name    TEXT := btrim(COALESCE(p_payload->>'last_name', ''));
    v_email        TEXT := btrim(COALESCE(p_payload->>'email', ''));
    v_phone        TEXT := btrim(COALESCE(p_payload->>'phone', ''));
    v_salutation   TEXT := NULLIF(btrim(COALESCE(p_payload->>'salutation', '')), '');
    v_street       TEXT := btrim(COALESCE(p_payload->>'street', ''));
    v_post_code    TEXT := btrim(COALESCE(p_payload->>'post_code', ''));
    v_city         TEXT := btrim(COALESCE(p_payload->>'city', ''));
    v_festbeginn   TEXT := NULLIF(btrim(COALESCE(p_payload->>'festbeginn', '')), '');
    v_start_date   DATE;
    v_is_inquiry   BOOLEAN := COALESCE((p_payload->>'is_inquiry')::BOOLEAN, false);
    v_inquiry_type TEXT := NULLIF(btrim(COALESCE(p_payload->>'inquiry_type', '')), '');
    v_inquiry_note TEXT := NULLIF(btrim(COALESCE(p_payload->>'inquiry_note', '')), '');
    v_pricing_id   UUID;
    v_amount       NUMERIC(10,2) := 300.00;
    v_today_ch     DATE := (now() AT TIME ZONE 'Europe/Zurich')::date;
    v_inserted     public.rental_requests%ROWTYPE;
BEGIN
    IF v_first_name = '' OR v_last_name = '' OR v_email = '' THEN
        RAISE EXCEPTION 'VALIDATION_ERROR: Vorname, Nachname und E-Mail sind Pflichtfelder.' USING ERRCODE = 'P0001';
    END IF;

    IF NOT public.check_auth_rate_limit('public_rental', lower(v_email), 10, 60) THEN
        RAISE EXCEPTION 'RATE_LIMIT: Zu viele Buchungsanfragen in kurzer Zeit. Bitte warte kurz.' USING ERRCODE = 'P0001';
    END IF;

    BEGIN
        v_start_date := (p_payload->>'start_date')::DATE;
    EXCEPTION WHEN OTHERS THEN
        v_start_date := NULL;
    END;

    IF v_start_date IS NULL THEN
        RAISE EXCEPTION 'VALIDATION_ERROR: Ungültiges Mietdatum.' USING ERRCODE = 'P0001';
    END IF;

    IF v_start_date < v_today_ch THEN
        RAISE EXCEPTION 'VALIDATION_ERROR: Das Mietdatum darf nicht in der Vergangenheit liegen.' USING ERRCODE = 'P0001';
    END IF;

    IF NOT v_is_inquiry THEN
        PERFORM pg_advisory_xact_lock(hashtext('rental_date:' || v_start_date::text));
        PERFORM 1 FROM public.rental_requests
        WHERE start_date = v_start_date
          AND status <> 'cancelled'
          AND COALESCE(is_inquiry, false) = false;
        IF FOUND THEN
            RAISE EXCEPTION 'DOUBLE_BOOKING: Dieser Termin ist bereits reserviert.' USING ERRCODE = 'P0001';
        END IF;
    END IF;

    SELECT id, COALESCE(base_price_chf, 300.00)
    INTO v_pricing_id, v_amount
    FROM public.rental_pricing
    WHERE tariff_code = 'standard_tag' AND is_active IS TRUE
    LIMIT 1;

    BEGIN
        INSERT INTO public.rental_requests (
            is_inquiry,
            inquiry_type,
            inquiry_note,
            salutation,
            first_name,
            last_name,
            email,
            phone,
            street,
            post_code,
            city,
            start_date,
            end_date,
            festbeginn,
            pricing_id,
            total_amount_chf,
            deposit_amount_chf,
            status,
            datum_vertrag,
            source
        ) VALUES (
            v_is_inquiry,
            v_inquiry_type,
            v_inquiry_note,
            v_salutation,
            v_first_name,
            v_last_name,
            v_email,
            v_phone,
            v_street,
            v_post_code,
            v_city,
            v_start_date,
            v_start_date,
            v_festbeginn,
            v_pricing_id,
            COALESCE(v_amount, 300.00),
            0.00,
            CASE WHEN v_is_inquiry THEN 'inquiry'::public.rental_status ELSE 'contract_sent'::public.rental_status END,
            CASE WHEN v_is_inquiry THEN NULL ELSE v_today_ch END,
            'supabase'
        )
        RETURNING * INTO v_inserted;
    EXCEPTION WHEN unique_violation THEN
        RAISE EXCEPTION 'DOUBLE_BOOKING: Dieser Termin ist bereits reserviert.' USING ERRCODE = 'P0001';
    END;

    RETURN jsonb_build_object(
        'success', true,
        'id', v_inserted.id,
        'booking_number', v_inserted.booking_number,
        'status', v_inserted.status,
        'is_inquiry', v_inserted.is_inquiry,
        'total_amount_chf', v_inserted.total_amount_chf
    );
END;
$$;


-- Umfragen: Aktiv- und Fristprüfung für normale Mitglieder + automatisches Audit-Log
CREATE OR REPLACE FUNCTION public.is_own_member_lizenz(p_lizenz text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.members m
        WHERE m.person_number = public.current_member_person_number()
          AND (
              p_lizenz = m.person_number::text
              OR p_lizenz = LPAD(m.person_number::text, 6, '0')
              OR (
                  m.address_number IS NOT NULL
                  AND (
                      p_lizenz = m.address_number::text
                      OR p_lizenz = LPAD(m.address_number::text, 6, '0')
                  )
              )
          )
    );
$$;

REVOKE ALL ON FUNCTION public.is_own_member_lizenz(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_own_member_lizenz(text) TO authenticated, service_role, postgres;

DROP POLICY IF EXISTS poll_responses_member_write ON public.poll_responses;
CREATE POLICY poll_responses_member_write
    ON public.poll_responses
    FOR ALL
    TO authenticated
    USING (
        (SELECT public.rbac_allows(ARRAY['umfragen.manage'::text]))
        OR (
            EXISTS (
                SELECT 1
                FROM public.poll_events pe
                WHERE pe.id = poll_responses.event_id
                  AND pe.aktiv = true
                  AND (pe.datum IS NULL OR pe.datum >= (now() AT TIME ZONE 'Europe/Zurich')::date)
            )
            AND public.is_own_member_lizenz(poll_responses.lizenz::text)
        )
    )
    WITH CHECK (
        (SELECT public.rbac_allows(ARRAY['umfragen.manage'::text]))
        OR (
            EXISTS (
                SELECT 1
                FROM public.poll_events pe
                WHERE pe.id = poll_responses.event_id
                  AND pe.aktiv = true
                  AND (pe.datum IS NULL OR pe.datum >= (now() AT TIME ZONE 'Europe/Zurich')::date)
            )
            AND public.is_own_member_lizenz(poll_responses.lizenz::text)
        )
    );

DROP POLICY IF EXISTS poll_responses_log_member_insert ON public.poll_responses_log;

CREATE OR REPLACE FUNCTION public.log_poll_response_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        INSERT INTO public.poll_responses_log (event_id, lizenz, action, count, essen, vegi, grund, zeitstempel)
        VALUES (OLD.event_id, OLD.lizenz, 'reset_to_open', OLD.count, OLD.essen, OLD.vegi, OLD.grund, now());
        RETURN OLD;
    END IF;

    INSERT INTO public.poll_responses_log (event_id, lizenz, action, count, essen, vegi, grund, zeitstempel)
    VALUES (
        NEW.event_id,
        NEW.lizenz,
        CASE WHEN NEW.attending IS TRUE THEN 'attending' ELSE 'declined' END,
        NEW.count,
        NEW.essen,
        NEW.vegi,
        NEW.grund,
        now()
    );
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_poll_responses_audit_log ON public.poll_responses;
CREATE TRIGGER trg_poll_responses_audit_log
    AFTER INSERT OR UPDATE OR DELETE ON public.poll_responses
    FOR EACH ROW
    EXECUTE FUNCTION public.log_poll_response_change();


-- ==============================================================================
-- 5. RBAC-Randfunktionen, Alt-Rolle & DB-Hygiene (SEC-035)
-- ==============================================================================

-- Deaktivierte Admins aus board-spezifischen user_roles bereinigen (member bleibt unberührt)
DELETE FROM public.user_roles ur
USING public.admin_profiles ap
WHERE ur.user_id = ap.auth_user_id
  AND ap.is_active = false
  AND ur.role <> 'member';

CREATE OR REPLACE FUNCTION public.get_member_pendenzen_count(
    p_lizenz text DEFAULT NULL::text,
    p_is_board boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
    v_clean_lizenz                TEXT;
    v_padded_lizenz               TEXT;
    v_unpadded_lizenz             TEXT;
    v_caller_pn                   INTEGER;
    v_is_privileged               BOOLEAN := false;
    v_is_deactivated              BOOLEAN := false;
    v_can_read_other_member       BOOLEAN := false;
    v_rsvps_count                 INTEGER := 0;
    v_invoices_count              INTEGER := 0;
    v_board_ocr_count             INTEGER := 0;
    v_board_rentals_count         INTEGER := 0;
    v_board_invoices_draft_count  INTEGER := 0;
    v_board_invoices_overdue_count INTEGER := 0;
    v_board_invoices_total        INTEGER := 0;
    v_board_polls_past_count      INTEGER := 0;
    v_board_mails_failed_count    INTEGER := 0;
    v_board_total                 INTEGER := 0;
    v_total                       INTEGER := 0;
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
            FROM public.invoices inv WHERE inv.mail_status = 'entwurf' OR inv.status = 'entwurf';

            SELECT COUNT(*)::INTEGER INTO v_board_invoices_overdue_count
            FROM public.invoices inv
            WHERE inv.status = 'offen' AND inv.due_date IS NOT NULL AND inv.due_date < CURRENT_DATE;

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
$$;


CREATE OR REPLACE FUNCTION public.get_system_mail(p_schluessel character varying)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
    v_mailadresse TEXT;
BEGIN
    IF NOT (
        COALESCE(auth.role(), '') = 'service_role'
        OR session_user IN ('postgres', 'supabase_admin')
        OR (
            auth.uid() IS NOT NULL
            AND NOT public.is_deactivated_admin(auth.uid())
            AND public.rbac_allows(ARRAY['system-mails.view', 'system-mails.manage', 'mail.manage'])
        )
    ) THEN
        RAISE EXCEPTION 'Keine Berechtigung zum Abrufen interner System-Mail-Verteiler.' USING ERRCODE = '42501';
    END IF;

    SELECT mailadresse INTO v_mailadresse
    FROM public.system_mail_configs
    WHERE schluessel = p_schluessel;

    RETURN COALESCE(v_mailadresse, '');
END;
$$;


CREATE OR REPLACE FUNCTION public.get_system_mail_array(p_schluessel character varying)
RETURNS text[]
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
    v_raw   TEXT;
    v_parts TEXT[];
    v_clean TEXT[];
    v_item  TEXT;
BEGIN
    IF NOT (
        COALESCE(auth.role(), '') = 'service_role'
        OR session_user IN ('postgres', 'supabase_admin')
        OR (
            auth.uid() IS NOT NULL
            AND NOT public.is_deactivated_admin(auth.uid())
            AND public.rbac_allows(ARRAY['system-mails.view', 'system-mails.manage', 'mail.manage'])
        )
    ) THEN
        RAISE EXCEPTION 'Keine Berechtigung zum Abrufen interner System-Mail-Verteiler.' USING ERRCODE = '42501';
    END IF;

    SELECT mailadresse INTO v_raw
    FROM public.system_mail_configs
    WHERE schluessel = p_schluessel
    LIMIT 1;

    IF v_raw IS NULL OR TRIM(v_raw) = '' THEN
        RETURN ARRAY[]::TEXT[];
    END IF;

    v_parts := regexp_split_to_array(v_raw, '[,;]+');
    v_clean := ARRAY[]::TEXT[];
    FOREACH v_item IN ARRAY v_parts LOOP
        v_item := TRIM(v_item);
        IF v_item <> '' AND position('@' IN v_item) > 1 THEN
            v_clean := array_append(v_clean, v_item);
        END IF;
    END LOOP;

    RETURN v_clean;
END;
$$;

REVOKE ALL ON FUNCTION public.get_system_mail(character varying) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.get_system_mail_array(character varying) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_system_mail(character varying) TO postgres, service_role;
GRANT EXECUTE ON FUNCTION public.get_system_mail_array(character varying) TO postgres, service_role;

ALTER FUNCTION public.log_mail_sent(
    character varying, character varying, character varying, character varying, character varying,
    character varying, text, character varying, text, character varying, character varying,
    character varying, boolean, character varying, character varying
) SET search_path TO 'public', 'pg_temp';

-- Hinweis: public.v_board_members_public bleibt bewusst ohne security_invoker = on,
-- damit meeting-recorder.js (Vorstände ohne members.view) und verein.html weiterhin
-- die öffentlichen Vorstands-Stammdaten abrufen können.

COMMIT;
