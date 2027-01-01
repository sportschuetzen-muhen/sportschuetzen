-- ==============================================================================
-- Migration: 20270101_bank_statements_and_ledger_view.sql
-- Zweck:     Additive CAMT.053-Auszugsmetadaten, M:N-Transaktionsherkunft,
--            strikte 1:1-Abgleichzuordnung mit nachvollziehbarer Änderungshistorie
--            sowie RBAC-konforme Views für das gruppierte Bank-Kontoblatt (1020–1022).
-- Hinweise:
--   - Rein additiv: public.accounting_journal und bestehende Buchungslogik
--     bleiben vollständig unverändert.
--   - CLBD (Closing Booked) und CLAV (Closing Available) werden strikt getrennt;
--     nur CLBD in CHF fliesst in den Buchsaldo-Abgleich ein.
--   - Batch-Ntry mit mehreren TxDtls bleiben 1 kanonische Ntry-Transaktion;
--     einzelne TxDtls werden in tx_details (JSONB) informativ mitgeführt.
--   - Strikte 1:1-Kardinalität auf aktiven Abgleichen: sowohl bank_transaction_id
--     als auch (jahr, konto, base_beleg_nr) sind eindeutig geschützt.
--   - Normale Benutzer können weder Auszüge, Banktransaktionen, Herkunftszuordnungen
--     noch Abgleichsdatensätze direkt oder per Cascade löschen (kein DELETE-Grant,
--     keine DELETE-/FOR-ALL-Policy, ON DELETE RESTRICT); Aufhebungen erfolgen
--     über status = 'aufgehoben' unter Erhalt der Historie.
--   - RLS & Views folgen dem «View & Manage»-Modell (buchhaltung.view/manage).
-- ==============================================================================

BEGIN;

-- ------------------------------------------------------------------------------
-- 1. TABELLE: public.accounting_bank_statements (CAMT.053-Auszugsköpfe & Salden)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.accounting_bank_statements (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    konto VARCHAR(50) NOT NULL REFERENCES public.accounting_accounts(konto) ON UPDATE CASCADE ON DELETE RESTRICT CHECK (konto ~ '^102[0-2]$'),
    statement_year INTEGER NOT NULL CHECK (statement_year BETWEEN 1990 AND 2100),
    statement_key VARCHAR(128) NOT NULL,
    raw_statement_id VARCHAR(120),
    sequence_number VARCHAR(60),
    msg_id VARCHAR(120),
    account_iban VARCHAR(50) NOT NULL DEFAULT '',
    currency VARCHAR(10) NOT NULL DEFAULT 'CHF',
    date_from DATE,
    date_to DATE,
    min_entry_date DATE,
    max_entry_date DATE,

    -- Gebuchte Salden (buchhaltungsrelevant: OPBD/PRCD sowie ausschliesslich CLBD)
    opening_booked_balance NUMERIC(14,3),
    opening_booked_cd_ind VARCHAR(4) CHECK (opening_booked_cd_ind IS NULL OR opening_booked_cd_ind IN ('CRDT', 'DBIT')),
    opening_balance_code VARCHAR(10) CHECK (opening_balance_code IS NULL OR opening_balance_code IN ('OPBD', 'PRCD')),
    opening_booked_date DATE,
    closing_booked_balance NUMERIC(14,3),
    closing_booked_cd_ind VARCHAR(4) CHECK (closing_booked_cd_ind IS NULL OR closing_booked_cd_ind IN ('CRDT', 'DBIT')),
    closing_balance_code VARCHAR(10) CHECK (closing_balance_code IS NULL OR closing_balance_code IN ('CLBD')),
    closing_booked_date DATE,

    -- Verfügbarer Saldo (CLAV – rein informativ, niemals mit Buchsaldo abgeglichen)
    closing_available_balance NUMERIC(14,3),
    closing_available_cd_ind VARCHAR(4) CHECK (closing_available_cd_ind IS NULL OR closing_available_cd_ind IN ('CRDT', 'DBIT')),
    closing_available_date DATE,

    entry_count INTEGER NOT NULL DEFAULT 0 CHECK (entry_count >= 0),
    imported_by UUID DEFAULT auth.uid(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT uq_acc_bank_stmt_konto_key UNIQUE (konto, statement_key),
    CONSTRAINT uq_acc_bank_stmt_id_konto UNIQUE (id, konto)
);

CREATE INDEX IF NOT EXISTS idx_acc_bank_stmt_konto_dates
    ON public.accounting_bank_statements (konto, closing_booked_date, date_to);
CREATE INDEX IF NOT EXISTS idx_acc_bank_stmt_year
    ON public.accounting_bank_statements (statement_year);

COMMENT ON TABLE public.accounting_bank_statements IS
    'Importierte CAMT.053-Auszugsköpfe und Salden (CLBD und CLAV strikt getrennt).';

-- ------------------------------------------------------------------------------
-- 2. TABELLE: public.accounting_bank_transactions (1 kanonisches Ntry je Bankbewegung)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.accounting_bank_transactions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    konto VARCHAR(50) NOT NULL REFERENCES public.accounting_accounts(konto) ON UPDATE CASCADE ON DELETE RESTRICT CHECK (konto ~ '^102[0-2]$'),
    bank_tx_key VARCHAR(200) NOT NULL,
    booking_date DATE,
    valuta_date DATE,
    cdt_dbt_ind VARCHAR(4) NOT NULL CHECK (cdt_dbt_ind IN ('CRDT', 'DBIT')),
    currency VARCHAR(10) NOT NULL DEFAULT 'CHF',
    signed_amount NUMERIC(14,3) NOT NULL,
    ntry_amount NUMERIC(14,3) NOT NULL,
    ntry_acct_svcr_ref VARCHAR(120),
    tx_acct_svcr_ref VARCHAR(120),
    ntry_ref VARCHAR(120),
    end_to_end_id VARCHAR(120),
    party_name TEXT NOT NULL DEFAULT '',
    party_iban VARCHAR(50) NOT NULL DEFAULT '',
    remittance_info TEXT NOT NULL DEFAULT '',
    tx_details_count INTEGER NOT NULL DEFAULT 0 CHECK (tx_details_count >= 0),
    tx_details JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT uq_acc_bank_tx_konto_key UNIQUE (konto, bank_tx_key),
    CONSTRAINT uq_acc_bank_tx_id_konto UNIQUE (id, konto)
);

CREATE INDEX IF NOT EXISTS idx_acc_bank_tx_konto_date
    ON public.accounting_bank_transactions (konto, booking_date, valuta_date);
CREATE INDEX IF NOT EXISTS idx_acc_bank_tx_acct_svcr_ref
    ON public.accounting_bank_transactions (konto, ntry_acct_svcr_ref)
    WHERE ntry_acct_svcr_ref IS NOT NULL;

COMMENT ON TABLE public.accounting_bank_transactions IS
    'Kanonische CAMT.053-Banktransaktionen auf Ntry-Ebene; Batch-TxDtls werden rein informativ in tx_details gespeichert.';

-- ------------------------------------------------------------------------------
-- 3. TABELLE: public.accounting_bank_statement_transactions (M:N Herkunftszuordnung)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.accounting_bank_statement_transactions (
    statement_id UUID NOT NULL,
    bank_transaction_id UUID NOT NULL,
    konto VARCHAR(50) NOT NULL CHECK (konto ~ '^102[0-2]$'),
    ntry_index INTEGER NOT NULL CHECK (ntry_index >= 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    PRIMARY KEY (statement_id, bank_transaction_id),
    CONSTRAINT uq_acc_bank_stmt_ntry UNIQUE (statement_id, ntry_index),
    CONSTRAINT fk_acc_bank_stmt_tx_stmt_konto
        FOREIGN KEY (statement_id, konto)
        REFERENCES public.accounting_bank_statements(id, konto)
        ON UPDATE CASCADE
        ON DELETE RESTRICT,
    CONSTRAINT fk_acc_bank_stmt_tx_tx_konto
        FOREIGN KEY (bank_transaction_id, konto)
        REFERENCES public.accounting_bank_transactions(id, konto)
        ON UPDATE CASCADE
        ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_acc_bank_stmt_tx_tx
    ON public.accounting_bank_statement_transactions (bank_transaction_id);
CREATE INDEX IF NOT EXISTS idx_acc_bank_stmt_tx_konto
    ON public.accounting_bank_statement_transactions (konto, bank_transaction_id);

COMMENT ON TABLE public.accounting_bank_statement_transactions IS
    'M:N-Herkunftszuordnung zwischen CAMT-Transaktionen und allen importierten Auszügen inkl. zusammengesetzter FK-Konto-Integrität.';

-- ------------------------------------------------------------------------------
-- 4. TABELLE: public.accounting_bank_reconciliations (1:1 Abgleich + Historie)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.accounting_bank_reconciliations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    jahr INTEGER NOT NULL,
    konto VARCHAR(50) NOT NULL REFERENCES public.accounting_accounts(konto) ON UPDATE CASCADE ON DELETE RESTRICT CHECK (konto ~ '^102[0-2]$'),
    base_beleg_nr VARCHAR(100) NOT NULL,
    bank_transaction_id UUID NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'abgeglichen' CHECK (status IN ('abgeglichen', 'abweichung', 'aufgehoben')),
    book_net_amount_snapshot NUMERIC(12,2) NOT NULL,
    matched_via VARCHAR(50) NOT NULL,
    match_reason TEXT NOT NULL DEFAULT '',
    unlinked_at TIMESTAMPTZ,
    unlinked_by UUID,
    unlink_reason TEXT NOT NULL DEFAULT '',
    audit_history JSONB NOT NULL DEFAULT '[]'::jsonb,
    updated_by UUID DEFAULT auth.uid(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    -- Erzwingt auf DB-Ebene, dass Abgleich und referenzierte Banktransaktion zum selben Konto gehören
    CONSTRAINT fk_acc_bank_rec_tx_konto
        FOREIGN KEY (bank_transaction_id, konto)
        REFERENCES public.accounting_bank_transactions(id, konto)
        ON UPDATE CASCADE
        ON DELETE RESTRICT
);

-- Strikte 1:1-Kardinalität für aktive Abgleichsdatensätze (je CAMT-Transaktion UND je Journal-Beleggruppe):
-- Aufgehobene Zuordnungen (status = 'aufgehoben') bleiben ohne DELETE in der Tabelle erhalten,
-- blockieren aber eine spätere korrekte Neuzuordnung beider Seiten nicht.
CREATE UNIQUE INDEX IF NOT EXISTS uq_acc_bank_rec_active_tx
    ON public.accounting_bank_reconciliations (bank_transaction_id)
    WHERE status <> 'aufgehoben';

CREATE UNIQUE INDEX IF NOT EXISTS uq_acc_bank_rec_active_grp
    ON public.accounting_bank_reconciliations (jahr, konto, base_beleg_nr)
    WHERE status <> 'aufgehoben';

CREATE INDEX IF NOT EXISTS idx_acc_bank_rec_jahr_konto_beleg
    ON public.accounting_bank_reconciliations (jahr, konto, base_beleg_nr);

COMMENT ON TABLE public.accounting_bank_reconciliations IS
    'Strikte 1:1-Abgleichzuordnung zwischen CAMT-Transaktion und Journal-Beleggruppe inkl. nachvollziehbarer INSERT/UPDATE/UNLINK-Historie (kein DELETE für Benutzer).';

-- ------------------------------------------------------------------------------
-- 5. TRIGGER: updated_at & Nachvollziehbare Änderungshistorie (INSERT/UPDATE/UNLINK)
-- ------------------------------------------------------------------------------
DROP TRIGGER IF EXISTS trg_acc_bank_stmt_updated_at ON public.accounting_bank_statements;
CREATE TRIGGER trg_acc_bank_stmt_updated_at
    BEFORE UPDATE ON public.accounting_bank_statements
    FOR EACH ROW EXECUTE FUNCTION public.update_accounting_timestamp();

DROP TRIGGER IF EXISTS trg_acc_bank_tx_updated_at ON public.accounting_bank_transactions;
CREATE TRIGGER trg_acc_bank_tx_updated_at
    BEFORE UPDATE ON public.accounting_bank_transactions
    FOR EACH ROW EXECUTE FUNCTION public.update_accounting_timestamp();

DROP TRIGGER IF EXISTS trg_acc_bank_rec_updated_at ON public.accounting_bank_reconciliations;
CREATE TRIGGER trg_acc_bank_rec_updated_at
    BEFORE UPDATE ON public.accounting_bank_reconciliations
    FOR EACH ROW EXECUTE FUNCTION public.update_accounting_timestamp();

CREATE OR REPLACE FUNCTION public.fn_audit_bank_reconciliation_insert()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, auth, pg_temp
AS $$
BEGIN
    NEW.updated_by := COALESCE(auth.uid(), NEW.updated_by);
    IF NEW.status = 'aufgehoben' THEN
        NEW.unlinked_at := now();
        NEW.unlinked_by := auth.uid();
    ELSE
        NEW.unlinked_at := NULL;
        NEW.unlinked_by := NULL;
    END IF;
    -- Serverseitige Initialisierung der Historie (Client-Werte für audit_history werden ignoriert)
    NEW.audit_history := jsonb_build_array(
        jsonb_build_object(
            'action', 'INSERT',
            'changed_at', now(),
            'changed_by', auth.uid(),
            'jahr', NEW.jahr,
            'konto', NEW.konto,
            'base_beleg_nr', NEW.base_beleg_nr,
            'bank_transaction_id', NEW.bank_transaction_id,
            'status', NEW.status,
            'book_net_amount_snapshot', NEW.book_net_amount_snapshot,
            'matched_via', NEW.matched_via,
            'match_reason', NEW.match_reason
        )
    );
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_bank_reconciliation_insert ON public.accounting_bank_reconciliations;
CREATE TRIGGER trg_audit_bank_reconciliation_insert
    BEFORE INSERT ON public.accounting_bank_reconciliations
    FOR EACH ROW EXECUTE FUNCTION public.fn_audit_bank_reconciliation_insert();

CREATE OR REPLACE FUNCTION public.fn_audit_bank_reconciliation_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, auth, pg_temp
AS $$
DECLARE
    v_action TEXT;
BEGIN
    -- Erstellungszeitpunkt unveränderlich halten
    NEW.created_at := OLD.created_at;

    -- unlinked_at & unlinked_by ausschliesslich serverseitig und konsistent mit status verwalten:
    -- Direkte Client-Manipulationen an diesen Feldern werden in jedem Zweig überschrieben.
    IF OLD.status IS DISTINCT FROM 'aufgehoben' AND NEW.status = 'aufgehoben' THEN
        v_action := 'UNLINK';
        NEW.unlinked_at := now();
        NEW.unlinked_by := auth.uid();
    ELSIF OLD.status = 'aufgehoben' AND NEW.status <> 'aufgehoben' THEN
        v_action := 'RELINK';
        NEW.unlinked_at := NULL;
        NEW.unlinked_by := NULL;
    ELSIF NEW.status = 'aufgehoben' THEN
        -- Unveränderter Status 'aufgehoben': ursprüngliche Aufhebungsdaten unverändert beibehalten
        v_action := 'UPDATE';
        NEW.unlinked_at := OLD.unlinked_at;
        NEW.unlinked_by := OLD.unlinked_by;
    ELSE
        -- Aktiver Status ('abgeglichen' / 'abweichung'): unlinked_* zwingend NULL
        v_action := 'UPDATE';
        NEW.unlinked_at := NULL;
        NEW.unlinked_by := NULL;
    END IF;

    IF (
        OLD.jahr IS DISTINCT FROM NEW.jahr
        OR OLD.konto IS DISTINCT FROM NEW.konto
        OR OLD.base_beleg_nr IS DISTINCT FROM NEW.base_beleg_nr
        OR OLD.bank_transaction_id IS DISTINCT FROM NEW.bank_transaction_id
        OR OLD.status IS DISTINCT FROM NEW.status
        OR OLD.book_net_amount_snapshot IS DISTINCT FROM NEW.book_net_amount_snapshot
        OR OLD.matched_via IS DISTINCT FROM NEW.matched_via
        OR OLD.match_reason IS DISTINCT FROM NEW.match_reason
        OR OLD.unlink_reason IS DISTINCT FROM NEW.unlink_reason
    ) THEN
        NEW.audit_history := COALESCE(OLD.audit_history, '[]'::jsonb) || jsonb_build_array(
            jsonb_build_object(
                'action', v_action,
                'changed_at', now(),
                'changed_by', auth.uid(),
                'prev_jahr', OLD.jahr,
                'prev_konto', OLD.konto,
                'prev_base_beleg_nr', OLD.base_beleg_nr,
                'prev_bank_transaction_id', OLD.bank_transaction_id,
                'prev_status', OLD.status,
                'new_status', NEW.status,
                'prev_book_net_amount_snapshot', OLD.book_net_amount_snapshot,
                'prev_matched_via', OLD.matched_via,
                'prev_match_reason', OLD.match_reason,
                'prev_unlink_reason', OLD.unlink_reason,
                'unlink_reason', CASE WHEN NEW.status = 'aufgehoben' THEN NEW.unlink_reason ELSE NULL END,
                'unlinked_at', NEW.unlinked_at,
                'unlinked_by', NEW.unlinked_by
            )
        );
    ELSE
        -- Historie vor manipulierenden Client-Updates ohne fachliche Änderung schützen
        NEW.audit_history := COALESCE(OLD.audit_history, '[]'::jsonb);
    END IF;
    NEW.updated_by := COALESCE(auth.uid(), NEW.updated_by);
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_bank_reconciliation_update ON public.accounting_bank_reconciliations;
CREATE TRIGGER trg_audit_bank_reconciliation_update
    BEFORE UPDATE ON public.accounting_bank_reconciliations
    FOR EACH ROW EXECUTE FUNCTION public.fn_audit_bank_reconciliation_update();

-- ------------------------------------------------------------------------------
-- 6. RLS & RBAC («View & Manage»: buchhaltung.view / buchhaltung.manage)
-- ------------------------------------------------------------------------------
ALTER TABLE public.accounting_bank_statements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.accounting_bank_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.accounting_bank_statement_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.accounting_bank_reconciliations ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.accounting_bank_statements FROM PUBLIC, anon;
REVOKE ALL ON TABLE public.accounting_bank_transactions FROM PUBLIC, anon;
REVOKE ALL ON TABLE public.accounting_bank_statement_transactions FROM PUBLIC, anon;
REVOKE ALL ON TABLE public.accounting_bank_reconciliations FROM PUBLIC, anon;

-- Kein DELETE-Recht für normale Benutzer auf allen vier CAMT-/Abgleichstabellen
-- (Auszugshistorie bleibt dauerhaft nachvollziehbar; Aufhebung von Abgleichen über status = 'aufgehoben')
GRANT SELECT, INSERT, UPDATE ON TABLE public.accounting_bank_statements TO authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.accounting_bank_transactions TO authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.accounting_bank_statement_transactions TO authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.accounting_bank_reconciliations TO authenticated;

-- accounting_bank_statements (bewusst KEINE FOR DELETE- oder FOR ALL-Policy!)
DROP POLICY IF EXISTS acc_bank_statements_rbac_select ON public.accounting_bank_statements;
CREATE POLICY acc_bank_statements_rbac_select
    ON public.accounting_bank_statements
    FOR SELECT
    TO authenticated
    USING ((SELECT public.rbac_allows(ARRAY['buchhaltung.view', 'buchhaltung.manage'])));

DROP POLICY IF EXISTS acc_bank_statements_rbac_write ON public.accounting_bank_statements;
DROP POLICY IF EXISTS acc_bank_statements_rbac_insert ON public.accounting_bank_statements;
CREATE POLICY acc_bank_statements_rbac_insert
    ON public.accounting_bank_statements
    FOR INSERT
    TO authenticated
    WITH CHECK ((SELECT public.rbac_allows(ARRAY['buchhaltung.manage'])));

DROP POLICY IF EXISTS acc_bank_statements_rbac_update ON public.accounting_bank_statements;
CREATE POLICY acc_bank_statements_rbac_update
    ON public.accounting_bank_statements
    FOR UPDATE
    TO authenticated
    USING ((SELECT public.rbac_allows(ARRAY['buchhaltung.manage'])))
    WITH CHECK ((SELECT public.rbac_allows(ARRAY['buchhaltung.manage'])));

-- accounting_bank_transactions (bewusst KEINE FOR DELETE- oder FOR ALL-Policy!)
DROP POLICY IF EXISTS acc_bank_transactions_rbac_select ON public.accounting_bank_transactions;
CREATE POLICY acc_bank_transactions_rbac_select
    ON public.accounting_bank_transactions
    FOR SELECT
    TO authenticated
    USING ((SELECT public.rbac_allows(ARRAY['buchhaltung.view', 'buchhaltung.manage'])));

DROP POLICY IF EXISTS acc_bank_transactions_rbac_write ON public.accounting_bank_transactions;
DROP POLICY IF EXISTS acc_bank_transactions_rbac_insert ON public.accounting_bank_transactions;
CREATE POLICY acc_bank_transactions_rbac_insert
    ON public.accounting_bank_transactions
    FOR INSERT
    TO authenticated
    WITH CHECK ((SELECT public.rbac_allows(ARRAY['buchhaltung.manage'])));

DROP POLICY IF EXISTS acc_bank_transactions_rbac_update ON public.accounting_bank_transactions;
CREATE POLICY acc_bank_transactions_rbac_update
    ON public.accounting_bank_transactions
    FOR UPDATE
    TO authenticated
    USING ((SELECT public.rbac_allows(ARRAY['buchhaltung.manage'])))
    WITH CHECK ((SELECT public.rbac_allows(ARRAY['buchhaltung.manage'])));

-- accounting_bank_statement_transactions (bewusst KEINE FOR DELETE- oder FOR ALL-Policy!)
DROP POLICY IF EXISTS acc_bank_stmt_tx_rbac_select ON public.accounting_bank_statement_transactions;
CREATE POLICY acc_bank_stmt_tx_rbac_select
    ON public.accounting_bank_statement_transactions
    FOR SELECT
    TO authenticated
    USING ((SELECT public.rbac_allows(ARRAY['buchhaltung.view', 'buchhaltung.manage'])));

DROP POLICY IF EXISTS acc_bank_stmt_tx_rbac_write ON public.accounting_bank_statement_transactions;
DROP POLICY IF EXISTS acc_bank_stmt_tx_rbac_insert ON public.accounting_bank_statement_transactions;
CREATE POLICY acc_bank_stmt_tx_rbac_insert
    ON public.accounting_bank_statement_transactions
    FOR INSERT
    TO authenticated
    WITH CHECK ((SELECT public.rbac_allows(ARRAY['buchhaltung.manage'])));

DROP POLICY IF EXISTS acc_bank_stmt_tx_rbac_update ON public.accounting_bank_statement_transactions;
CREATE POLICY acc_bank_stmt_tx_rbac_update
    ON public.accounting_bank_statement_transactions
    FOR UPDATE
    TO authenticated
    USING ((SELECT public.rbac_allows(ARRAY['buchhaltung.manage'])))
    WITH CHECK ((SELECT public.rbac_allows(ARRAY['buchhaltung.manage'])));

-- accounting_bank_reconciliations (bewusst KEINE FOR DELETE-Policy!)
DROP POLICY IF EXISTS acc_bank_reconciliations_rbac_select ON public.accounting_bank_reconciliations;
CREATE POLICY acc_bank_reconciliations_rbac_select
    ON public.accounting_bank_reconciliations
    FOR SELECT
    TO authenticated
    USING ((SELECT public.rbac_allows(ARRAY['buchhaltung.view', 'buchhaltung.manage'])));

DROP POLICY IF EXISTS acc_bank_reconciliations_rbac_write ON public.accounting_bank_reconciliations;
DROP POLICY IF EXISTS acc_bank_reconciliations_rbac_insert ON public.accounting_bank_reconciliations;
CREATE POLICY acc_bank_reconciliations_rbac_insert
    ON public.accounting_bank_reconciliations
    FOR INSERT
    TO authenticated
    WITH CHECK ((SELECT public.rbac_allows(ARRAY['buchhaltung.manage'])));

DROP POLICY IF EXISTS acc_bank_reconciliations_rbac_update ON public.accounting_bank_reconciliations;
CREATE POLICY acc_bank_reconciliations_rbac_update
    ON public.accounting_bank_reconciliations
    FOR UPDATE
    TO authenticated
    USING ((SELECT public.rbac_allows(ARRAY['buchhaltung.manage'])))
    WITH CHECK ((SELECT public.rbac_allows(ARRAY['buchhaltung.manage'])));

-- ------------------------------------------------------------------------------
-- 7. SQL-VIEW: public.v_accounting_bank_statements (dynamische Überlappung)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE VIEW public.v_accounting_bank_statements
WITH (security_invoker = true) AS
WITH stmt_bounds AS (
    SELECT
        s.*,
        COALESCE(s.date_from, s.opening_booked_date, s.min_entry_date, s.closing_booked_date, s.date_to) AS eff_date_from,
        COALESCE(s.date_to, s.closing_booked_date, s.max_entry_date, s.opening_booked_date, s.date_from) AS eff_date_to
    FROM public.accounting_bank_statements s
)
SELECT
    sb.id,
    sb.konto,
    sb.statement_year,
    sb.statement_key,
    sb.raw_statement_id,
    sb.sequence_number,
    sb.msg_id,
    sb.account_iban,
    sb.currency,
    sb.date_from,
    sb.date_to,
    sb.min_entry_date,
    sb.max_entry_date,
    sb.eff_date_from,
    sb.eff_date_to,
    sb.opening_booked_balance,
    sb.opening_booked_cd_ind,
    sb.opening_balance_code,
    sb.opening_booked_date,
    sb.closing_booked_balance,
    sb.closing_booked_cd_ind,
    sb.closing_balance_code,
    sb.closing_booked_date,
    sb.closing_available_balance,
    sb.closing_available_cd_ind,
    sb.closing_available_date,
    sb.entry_count,
    sb.created_at,
    sb.updated_at,
    (
        sb.eff_date_from IS NOT NULL
        AND sb.eff_date_to IS NOT NULL
        AND EXTRACT(YEAR FROM sb.eff_date_from) IS DISTINCT FROM EXTRACT(YEAR FROM sb.eff_date_to)
    ) AS is_year_spanning,
    EXISTS (
        SELECT 1
        FROM stmt_bounds o
        WHERE o.konto = sb.konto
          AND o.id <> sb.id
          AND sb.eff_date_from IS NOT NULL
          AND sb.eff_date_to IS NOT NULL
          AND o.eff_date_from IS NOT NULL
          AND o.eff_date_to IS NOT NULL
          AND o.eff_date_from <= sb.eff_date_to
          AND o.eff_date_to >= sb.eff_date_from
    ) AS is_overlapping,
    EXISTS (
        SELECT 1
        FROM stmt_bounds m
        WHERE m.konto = sb.konto
          AND m.id <> sb.id
          AND sb.eff_date_from IS NOT NULL
          AND sb.eff_date_to IS NOT NULL
          AND m.eff_date_from IS NOT NULL
          AND m.eff_date_to IS NOT NULL
          AND m.eff_date_from <= sb.eff_date_from
          AND m.eff_date_to >= sb.eff_date_to
          AND (
              (m.eff_date_to - m.eff_date_from) > (sb.eff_date_to - sb.eff_date_from)
              OR (
                  (m.eff_date_to - m.eff_date_from) = (sb.eff_date_to - sb.eff_date_from)
                  AND (
                      COALESCE(m.closing_booked_date, m.eff_date_to) > COALESCE(sb.closing_booked_date, sb.eff_date_to)
                      OR (
                          COALESCE(m.closing_booked_date, m.eff_date_to) = COALESCE(sb.closing_booked_date, sb.eff_date_to)
                          AND m.created_at > sb.created_at
                      )
                  )
              )
          )
    ) AS is_subsumed,
    (
        SELECT COALESCE(NULLIF(btrim(m.sequence_number), ''), NULLIF(btrim(m.raw_statement_id), ''), to_char(m.eff_date_from, 'DD.MM.YYYY') || '–' || to_char(m.eff_date_to, 'DD.MM.YYYY'))
        FROM stmt_bounds m
        WHERE m.konto = sb.konto
          AND m.id <> sb.id
          AND sb.eff_date_from IS NOT NULL
          AND sb.eff_date_to IS NOT NULL
          AND m.eff_date_from IS NOT NULL
          AND m.eff_date_to IS NOT NULL
          AND m.eff_date_from <= sb.eff_date_from
          AND m.eff_date_to >= sb.eff_date_to
          AND (
              (m.eff_date_to - m.eff_date_from) > (sb.eff_date_to - sb.eff_date_from)
              OR (
                  (m.eff_date_to - m.eff_date_from) = (sb.eff_date_to - sb.eff_date_from)
                  AND (
                      COALESCE(m.closing_booked_date, m.eff_date_to) > COALESCE(sb.closing_booked_date, sb.eff_date_to)
                      OR (
                          COALESCE(m.closing_booked_date, m.eff_date_to) = COALESCE(sb.closing_booked_date, sb.eff_date_to)
                          AND m.created_at > sb.created_at
                      )
                  )
              )
          )
        ORDER BY (m.eff_date_to - m.eff_date_from) DESC, COALESCE(m.closing_booked_date, m.eff_date_to) DESC, m.created_at DESC
        LIMIT 1
    ) AS subsumed_by_label,
    (
        SELECT COUNT(*)::integer
        FROM public.accounting_bank_statement_transactions st
        WHERE st.statement_id = sb.id
    ) AS linked_tx_count
FROM stmt_bounds sb;

REVOKE ALL ON public.v_accounting_bank_statements FROM PUBLIC, anon;
GRANT SELECT ON public.v_accounting_bank_statements TO authenticated, service_role;

COMMENT ON VIEW public.v_accounting_bank_statements IS
    'CAMT.053-Auszüge mit dynamisch berechneter Überlappung (is_overlapping, is_subsumed) und security_invoker = true.';

-- ------------------------------------------------------------------------------
-- 8. SQL-VIEW: public.v_accounting_bank_ledger (gruppiertes Bank-Kontoblatt)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE VIEW public.v_accounting_bank_ledger
WITH (security_invoker = true) AS
WITH bank_lines AS (
    SELECT
        j.id,
        j.jahr,
        j.datum,
        btrim(COALESCE(j.beleg_nr, '')) AS beleg_nr,
        CASE
            WHEN btrim(COALESCE(j.beleg_nr, '')) = '' THEN 'ROW_' || j.id::text
            WHEN btrim(j.beleg_nr) ~* '^.*-[0-9]+[a-z]{1,2}$'
                THEN regexp_replace(btrim(j.beleg_nr), '[a-z]{1,2}$', '', 'i')
            ELSE btrim(j.beleg_nr)
        END AS base_beleg_nr,
        j.beschreibung,
        btrim(COALESCE(j.konto_soll, '')) AS konto,
        btrim(COALESCE(j.konto_haben, '')) AS gegenkonto,
        j.betrag AS soll_amt,
        0.00::numeric(12,2) AS haben_amt,
        COALESCE(j.typ, '') AS typ,
        COALESCE(j.buchungstyp, '') AS buchungstyp
    FROM public.accounting_journal j
    WHERE btrim(COALESCE(j.konto_soll, '')) ~ '^102[0-2]$'

    UNION ALL

    SELECT
        j.id,
        j.jahr,
        j.datum,
        btrim(COALESCE(j.beleg_nr, '')) AS beleg_nr,
        CASE
            WHEN btrim(COALESCE(j.beleg_nr, '')) = '' THEN 'ROW_' || j.id::text
            WHEN btrim(j.beleg_nr) ~* '^.*-[0-9]+[a-z]{1,2}$'
                THEN regexp_replace(btrim(j.beleg_nr), '[a-z]{1,2}$', '', 'i')
            ELSE btrim(j.beleg_nr)
        END AS base_beleg_nr,
        j.beschreibung,
        btrim(COALESCE(j.konto_haben, '')) AS konto,
        btrim(COALESCE(j.konto_soll, '')) AS gegenkonto,
        0.00::numeric(12,2) AS soll_amt,
        j.betrag AS haben_amt,
        COALESCE(j.typ, '') AS typ,
        COALESCE(j.buchungstyp, '') AS buchungstyp
    FROM public.accounting_journal j
    WHERE btrim(COALESCE(j.konto_haben, '')) ~ '^102[0-2]$'
),
grouped AS (
    SELECT
        bl.jahr,
        bl.konto,
        bl.base_beleg_nr,
        MIN(bl.datum) AS datum,
        MIN(bl.id) AS min_journal_id,
        COUNT(*)::integer AS positions_count,
        ROUND(SUM(bl.soll_amt), 2) AS soll_summe,
        ROUND(SUM(bl.haben_amt), 2) AS haben_summe,
        ROUND(SUM(bl.soll_amt) - SUM(bl.haben_amt), 2) AS netto_bankfluss,
        ARRAY_AGG(DISTINCT bl.gegenkonto ORDER BY bl.gegenkonto) AS distinct_gegenkonten,
        CASE
            WHEN COUNT(DISTINCT bl.gegenkonto) > 1 THEN 'diverse'
            ELSE COALESCE(MIN(bl.gegenkonto), '')
        END AS gegenkonto_display,
        BOOL_OR(
            bl.gegenkonto LIKE '9%'
            OR lower(btrim(bl.typ)) = 'abschluss'
            OR bl.base_beleg_nr ~* '^abschluss'
        ) AS is_closing_entry,
        BOOL_AND(
            lower(btrim(bl.typ)) IN ('umbuchung', 'verrechnung', 'korrektur')
        ) AS all_non_bank_type
    FROM bank_lines bl
    GROUP BY bl.jahr, bl.konto, bl.base_beleg_nr
),
rec_tx_agg AS (
    -- Strikte 1:1-Aggregation ohne M:N-Join auf statement_transactions (verhindert Betragsvervielfachung bei überlappenden Auszügen!)
    SELECT
        r.jahr,
        r.konto,
        r.base_beleg_nr,
        COUNT(r.id)::integer AS reconciled_tx_count,
        ROUND(COALESCE(SUM(t.signed_amount), 0), 3) AS bank_tx_sum,
        MIN(t.valuta_date) AS valuta_date,
        ARRAY_AGG(DISTINCT t.currency ORDER BY t.currency) AS currencies,
        BOOL_OR(r.status = 'abweichung') AS has_explicit_deviation,
        ARRAY_AGG(DISTINCT t.bank_tx_key ORDER BY t.bank_tx_key) AS bank_tx_keys,
        ARRAY_AGG(DISTINCT COALESCE(t.tx_acct_svcr_ref, t.ntry_acct_svcr_ref) ORDER BY COALESCE(t.tx_acct_svcr_ref, t.ntry_acct_svcr_ref))
            FILTER (WHERE COALESCE(t.tx_acct_svcr_ref, t.ntry_acct_svcr_ref) IS NOT NULL) AS acct_svcr_refs,
        STRING_AGG(DISTINCT r.match_reason, ' | ') FILTER (WHERE btrim(COALESCE(r.match_reason, '')) <> '') AS match_reasons
    FROM public.accounting_bank_reconciliations r
    JOIN public.accounting_bank_transactions t ON t.id = r.bank_transaction_id
    WHERE r.status <> 'aufgehoben'
    GROUP BY r.jahr, r.konto, r.base_beleg_nr
),
rec_stmt_agg AS (
    -- Separate Aggregation aller Herkunftsauszüge (M:N) ohne Auswirkung auf bank_tx_sum
    SELECT
        r.jahr,
        r.konto,
        r.base_beleg_nr,
        ARRAY_AGG(DISTINCT COALESCE(NULLIF(btrim(s.sequence_number), ''), NULLIF(btrim(s.raw_statement_id), ''), to_char(COALESCE(s.closing_booked_date, s.date_to), 'DD.MM.YYYY'))
            ORDER BY COALESCE(NULLIF(btrim(s.sequence_number), ''), NULLIF(btrim(s.raw_statement_id), ''), to_char(COALESCE(s.closing_booked_date, s.date_to), 'DD.MM.YYYY'))
        ) AS statement_seq_nrs,
        ARRAY_AGG(DISTINCT s.id::text ORDER BY s.id::text) AS statement_ids
    FROM public.accounting_bank_reconciliations r
    JOIN public.accounting_bank_statement_transactions st ON st.bank_transaction_id = r.bank_transaction_id
    JOIN public.accounting_bank_statements s ON s.id = st.statement_id
    WHERE r.status <> 'aufgehoben'
    GROUP BY r.jahr, r.konto, r.base_beleg_nr
),
rec_agg AS (
    SELECT
        tx.jahr,
        tx.konto,
        tx.base_beleg_nr,
        tx.reconciled_tx_count,
        tx.bank_tx_sum,
        tx.valuta_date,
        tx.currencies,
        tx.has_explicit_deviation,
        sa.statement_seq_nrs,
        sa.statement_ids,
        tx.bank_tx_keys,
        tx.acct_svcr_refs,
        tx.match_reasons
    FROM rec_tx_agg tx
    LEFT JOIN rec_stmt_agg sa
        ON sa.jahr = tx.jahr
       AND sa.konto = tx.konto
       AND sa.base_beleg_nr = tx.base_beleg_nr
)
SELECT
    g.jahr,
    g.konto,
    g.base_beleg_nr,
    g.datum,
    g.min_journal_id,
    g.positions_count,
    g.soll_summe,
    g.haben_summe,
    g.netto_bankfluss,
    g.distinct_gegenkonten,
    g.gegenkonto_display,
    (
        COALESCE(ra.reconciled_tx_count, 0) > 0
        OR (
            ABS(g.netto_bankfluss) >= 0.01
            AND NOT g.is_closing_entry
            AND NOT g.all_non_bank_type
        )
    ) AS is_bank_movement,
    COALESCE(ra.reconciled_tx_count, 0) AS reconciled_tx_count,
    ra.bank_tx_sum,
    ra.valuta_date,
    ra.currencies,
    ra.statement_seq_nrs,
    ra.statement_ids,
    ra.bank_tx_keys,
    ra.acct_svcr_refs,
    ra.match_reasons,
    CASE
        WHEN COALESCE(ra.reconciled_tx_count, 0) = 0 THEN 'offen'
        WHEN COALESCE(ra.has_explicit_deviation, false) THEN 'abweichung'
        WHEN EXISTS (SELECT 1 FROM unnest(COALESCE(ra.currencies, ARRAY[]::text[])) c WHERE c <> 'CHF') THEN 'abweichung'
        WHEN ABS(COALESCE(ra.bank_tx_sum, 0) - g.netto_bankfluss) >= 0.01 THEN 'abweichung'
        ELSE 'abgeglichen'
    END AS reconciliation_status,
    CASE
        WHEN COALESCE(ra.reconciled_tx_count, 0) > 0 THEN ROUND(COALESCE(ra.bank_tx_sum, 0) - g.netto_bankfluss, 3)
        ELSE NULL
    END AS reconciliation_diff
FROM grouped g
LEFT JOIN rec_agg ra
    ON ra.jahr = g.jahr
   AND ra.konto = g.konto
   AND ra.base_beleg_nr = g.base_beleg_nr;

REVOKE ALL ON public.v_accounting_bank_ledger FROM PUBLIC, anon;
GRANT SELECT ON public.v_accounting_bank_ledger TO authenticated, service_role;

COMMENT ON VIEW public.v_accounting_bank_ledger IS
    'Gruppierte Sicht je Bankbeleg auf public.accounting_journal mit Netto-Bankfluss und CAMT-Abgleichstatus (security_invoker = true).';

-- ------------------------------------------------------------------------------
-- 9. KONTROLL-VIEW: public.v_accounting_bank_reconciliation_orphans
--    Sichtbare und nachvollziehbare Meldung verwaister Abgleichsdatensätze
--    (keine automatische Löschung oder Korrektur!)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE VIEW public.v_accounting_bank_reconciliation_orphans
WITH (security_invoker = true) AS
WITH journal_groups AS (
    SELECT DISTINCT
        j.jahr,
        btrim(COALESCE(j.konto_soll, '')) AS konto,
        CASE
            WHEN btrim(COALESCE(j.beleg_nr, '')) = '' THEN 'ROW_' || j.id::text
            WHEN btrim(j.beleg_nr) ~* '^.*-[0-9]+[a-z]{1,2}$'
                THEN regexp_replace(btrim(j.beleg_nr), '[a-z]{1,2}$', '', 'i')
            ELSE btrim(j.beleg_nr)
        END AS base_beleg_nr
    FROM public.accounting_journal j
    WHERE btrim(COALESCE(j.konto_soll, '')) ~ '^102[0-2]$'

    UNION

    SELECT DISTINCT
        j.jahr,
        btrim(COALESCE(j.konto_haben, '')) AS konto,
        CASE
            WHEN btrim(COALESCE(j.beleg_nr, '')) = '' THEN 'ROW_' || j.id::text
            WHEN btrim(j.beleg_nr) ~* '^.*-[0-9]+[a-z]{1,2}$'
                THEN regexp_replace(btrim(j.beleg_nr), '[a-z]{1,2}$', '', 'i')
            ELSE btrim(j.beleg_nr)
        END AS base_beleg_nr
    FROM public.accounting_journal j
    WHERE btrim(COALESCE(j.konto_haben, '')) ~ '^102[0-2]$'
),
stmt_agg AS (
    SELECT
        st.bank_transaction_id,
        ARRAY_AGG(DISTINCT COALESCE(NULLIF(btrim(s.sequence_number), ''), NULLIF(btrim(s.raw_statement_id), ''), to_char(COALESCE(s.closing_booked_date, s.date_to), 'DD.MM.YYYY'))
            ORDER BY COALESCE(NULLIF(btrim(s.sequence_number), ''), NULLIF(btrim(s.raw_statement_id), ''), to_char(COALESCE(s.closing_booked_date, s.date_to), 'DD.MM.YYYY'))
        ) AS statement_seq_nrs,
        ARRAY_AGG(DISTINCT s.id::text ORDER BY s.id::text) AS statement_ids
    FROM public.accounting_bank_statement_transactions st
    JOIN public.accounting_bank_statements s ON s.id = st.statement_id
    GROUP BY st.bank_transaction_id
)
SELECT
    r.id AS reconciliation_id,
    r.jahr,
    r.konto,
    r.base_beleg_nr,
    r.status,
    r.book_net_amount_snapshot,
    r.matched_via,
    r.match_reason,
    r.bank_transaction_id,
    t.bank_tx_key,
    t.booking_date,
    t.valuta_date,
    t.currency,
    t.signed_amount,
    t.party_name,
    t.remittance_info,
    COALESCE(t.tx_acct_svcr_ref, t.ntry_acct_svcr_ref) AS acct_svcr_ref,
    sa.statement_seq_nrs,
    sa.statement_ids,
    jsonb_array_length(COALESCE(r.audit_history, '[]'::jsonb))::integer AS audit_history_count,
    r.created_at,
    r.updated_at,
    r.updated_by
FROM public.accounting_bank_reconciliations r
JOIN public.accounting_bank_transactions t ON t.id = r.bank_transaction_id
LEFT JOIN stmt_agg sa ON sa.bank_transaction_id = r.bank_transaction_id
LEFT JOIN journal_groups jg
    ON jg.jahr = r.jahr
   AND jg.konto = r.konto
   AND jg.base_beleg_nr = r.base_beleg_nr
WHERE r.status <> 'aufgehoben'
  AND jg.base_beleg_nr IS NULL;

REVOKE ALL ON public.v_accounting_bank_reconciliation_orphans FROM PUBLIC, anon;
GRANT SELECT ON public.v_accounting_bank_reconciliation_orphans TO authenticated, service_role;

COMMENT ON VIEW public.v_accounting_bank_reconciliation_orphans IS
    'Kontroll-View für aktive Bankabgleichsdatensätze ohne passende Journal-Beleggruppe (keine automatische Löschung/Korrektur, security_invoker = true).';

COMMIT;
