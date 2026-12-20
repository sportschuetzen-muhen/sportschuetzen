-- ==============================================================================
-- 166_invoices_allow_credit_notes_and_gobd_settlement.sql
-- Migration: Vorzeichentreue Betrags-Prüfung & GoBD-Übergang 5 für Gutschriften
-- Projekt: Vereinsportal Sportschützen Muhen
--
-- Hintergrund:
--   Migration 145 (chk_invoices_non_negative_amounts) verbot negative Beträge
--   auf public.invoices pauschal. Negative Jahresbeiträge (z. B. Hausmeister
--   RA002 + Gruppengewinne 1301) müssen jedoch als Gutschrift ohne QR-Zahlteil
--   über RechnungsCore fakturiert und nach Versand revisionssicher genau einmal
--   ausgeglichen (status = 'bezahlt', open_amount = 0.00) werden können.
-- ==============================================================================

BEGIN;

-- 1. CHECK-Constraint vorzeichentreu erweitern
ALTER TABLE public.invoices DROP CONSTRAINT IF EXISTS chk_invoices_non_negative_amounts;
ALTER TABLE public.invoices DROP CONSTRAINT IF EXISTS chk_invoices_amount_sign_consistency;

ALTER TABLE public.invoices
    ADD CONSTRAINT chk_invoices_amount_sign_consistency
    CHECK (
        (total_amount >= 0 AND (open_amount IS NULL OR (open_amount >= 0 AND open_amount <= total_amount)))
        OR
        (total_amount < 0 AND (open_amount IS NULL OR (open_amount <= 0 AND open_amount >= total_amount)))
    );

-- 2. GoBD-Immutability-Trigger um erlaubten Übergang 5 (Gutschrifts-Ausgleich) ergänzen
CREATE OR REPLACE FUNCTION public.enforce_invoice_gobd_immutability()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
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

    -- Erlaubter Übergang 5: Einmaliger Gutschrifts-Ausgleich (ausschliesslich für total_amount < 0)
    IF COALESCE(OLD.total_amount, 0.00) < 0.00
       AND NOT v_is_paid
       AND NOT v_is_cancelled
       AND NOT v_changed_dunning
       AND NOT v_changed_cancel
       AND LOWER(COALESCE(NEW.status, '')) = 'bezahlt'
       AND COALESCE(NEW.open_amount, -1.00) = 0.00
       AND NEW.payment_date IS NOT NULL
       AND NULLIF(BTRIM(COALESCE(NEW.payment_method, '')), '') IS NOT NULL
       AND NULLIF(BTRIM(COALESCE(NEW.document_ref, '')), '') IS NOT NULL THEN
        RETURN NEW;
    END IF;

    RAISE EXCEPTION 'GOBD_LOCK: Unzulässige Änderung an Rechnung % (Status: %, Mail-Status: %).',
        OLD.id, OLD.status, OLD.mail_status
        USING ERRCODE = '42501';
END;
$function$;

COMMIT;
