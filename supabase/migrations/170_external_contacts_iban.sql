-- =====================================================================
-- Migration 170: IBAN-Spalte für public.external_contacts
-- Ermöglicht gemeinsame Nutzung externer Kontakte für Rechnungen & Auszahlungen (pain.001)
-- =====================================================================
ALTER TABLE public.external_contacts
    ADD COLUMN IF NOT EXISTS iban VARCHAR(50);

COMMENT ON COLUMN public.external_contacts.iban IS
    'Optionale IBAN (z.B. CH-IBAN) für Bankauszahlungen / ISO 20022 pain.001 an Lieferanten, Partner oder Mieter.';
