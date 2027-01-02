-- ==============================================================================
-- Migration: 20270102_revoke_authenticated_ddl_delete_bank_tables.sql
-- Zweck:     Entzieht der Rolle authenticated (sowie PUBLIC und anon) alle durch
--            Supabase ALTER DEFAULT PRIVILEGES automatisch vergebenen
--            überschüssigen Tabellen-/View-Rechte (insb. DELETE & TRUNCATE) auf
--            den CAMT.053-/Abgleichstabellen und -Views.
-- Hintergrund:
--   - RLS blockiert zwar DELETE ohne FOR DELETE-Policy, TRUNCATE umgeht RLS
--     jedoch vollständig, sofern TRUNCATE-Privilege auf der Tabelle besteht.
--   - Durch explizites REVOKE ALL ... FROM PUBLIC, anon, authenticated vor den
--     minimal notwendigen GRANTs (SELECT/INSERT/UPDATE auf Tabellen, SELECT auf
--     Views) werden DELETE und TRUNCATE bereits auf SQL-Privilege-Ebene (42501)
--     hart unterbunden.
-- ==============================================================================

BEGIN;

REVOKE ALL ON TABLE public.accounting_bank_statements FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.accounting_bank_transactions FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.accounting_bank_statement_transactions FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.accounting_bank_reconciliations FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT, UPDATE ON TABLE public.accounting_bank_statements TO authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.accounting_bank_transactions TO authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.accounting_bank_statement_transactions TO authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.accounting_bank_reconciliations TO authenticated;

REVOKE ALL ON public.v_accounting_bank_statements FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.v_accounting_bank_ledger FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.v_accounting_bank_reconciliation_orphans FROM PUBLIC, anon, authenticated;

GRANT SELECT ON public.v_accounting_bank_statements TO authenticated, service_role;
GRANT SELECT ON public.v_accounting_bank_ledger TO authenticated, service_role;
GRANT SELECT ON public.v_accounting_bank_reconciliation_orphans TO authenticated, service_role;

COMMIT;
