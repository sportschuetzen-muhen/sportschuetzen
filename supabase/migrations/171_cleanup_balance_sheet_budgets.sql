-- Migration 171: Bereinigung fehlerhafter Budget-Eintraege auf Bilanz-/Abschlusskonten
-- Ursache: Das Einzelkonto-Modal (bhOpenKontoModal / bhSaveKonto) schrieb bisher auch
-- fuer Bilanzkonten (z. B. 1021 Wirtschaftskonto) automatisch einen Budgetwert.
-- Budgets gelten ausschliesslich fuer Erfolgsrechnungskonten (Ertrag / Aufwand).

DELETE FROM public.accounting_budgets b
USING public.accounting_accounts a
WHERE b.konto = a.konto
  AND (
    a.klasse IN ('Aktiven', 'Passiven', 'Abschluss', 'Neutral')
    OR LEFT(TRIM(a.konto), 1) IN ('1', '2', '9')
  );
