-- ==============================================================================
-- MIGRATION 169: Leserecht auf accounting_accounts für Rechnungswesen-Rollen
-- Ermöglicht Kontovorschläge (Haben-Konto) im Artikelstamm und Rechnungsmodul
-- auch für Benutzer mit rechnungen.view/rechnungen.manage ohne buchhaltung.view.
-- ==============================================================================

DROP POLICY IF EXISTS accounting_accounts_rbac_select ON public.accounting_accounts;
CREATE POLICY accounting_accounts_rbac_select ON public.accounting_accounts
  FOR SELECT TO authenticated
  USING ((SELECT public.rbac_allows(ARRAY[
    'buchhaltung.view'::text,
    'buchhaltung.manage'::text,
    'rechnungen.view'::text,
    'rechnungen.manage'::text
  ])));
