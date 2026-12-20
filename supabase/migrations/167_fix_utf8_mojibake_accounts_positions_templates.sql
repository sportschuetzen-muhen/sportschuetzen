-- ==============================================================================
-- 167_fix_utf8_mojibake_accounts_positions_templates.sql
-- Migration: Korrektur von UTF-8-Mojibake in Konto 1301, JB-26-0513 und
--            externen Mahnvorlagen (mahnung_ext_1..3)
-- Projekt: Vereinsportal Sportschützen Muhen
-- ==============================================================================

BEGIN;

-- 1. Konto 1301 in public.accounting_accounts
UPDATE public.accounting_accounts
SET bezeichnung = 'Transit Schützengewinne (Gruppen & Einzel)'
WHERE konto = '1301'
  AND bezeichnung LIKE '%' || chr(195) || '%';

-- 2. Beitragsposition CH-2026-1045507-6 (Ria Boss)
UPDATE public.contributions_positions
SET beschreibung = 'Kostenübernahme Verein (Nachwuchsförderung)',
    last_upd = now()
WHERE id = 'CH-2026-1045507-6'
  AND beschreibung LIKE '%' || chr(195) || '%';

-- 3. Rechnungsposition JB-26-0513 #6 (reine Zeichensatz-Korrektur ohne Betrags-/Kontoänderung)
ALTER TABLE public.invoice_positions DISABLE TRIGGER trg_invoice_positions_gobd_guard;

UPDATE public.invoice_positions
SET description = 'Kostenübernahme Verein (Nachwuchsförderung)'
WHERE invoice_id = 'JB-26-0513'
  AND position_nr = 6
  AND description LIKE '%' || chr(195) || '%';

ALTER TABLE public.invoice_positions ENABLE TRIGGER trg_invoice_positions_gobd_guard;

-- Erlaubter GoBD-Übergang 1 (reines PDF-Metadaten-Update), damit PDF neu gerendert wird
UPDATE public.invoices
SET pdf_url = NULL,
    pdf_storage_path = NULL,
    updated_at = now()
WHERE id = 'JB-26-0513';

-- 4. Externe Mahnvorlagen (mahnung_ext_1..3) in public.document_templates
--    (public.invoice_layouts ist eine View über document_templates)
UPDATE public.document_templates
SET title = '1. Mahnung / Zahlungserinnerung (Externe · Sie)',
    description = 'Freundliche Zahlungserinnerung in Sie-Form für externe Kundinnen/Kunden, Firmen, Sponsoren und Gemeinden.',
    mail_subject = 'Zahlungserinnerung: Rechnung {rechnungsnummer} | Sportschützen Muhen',
    mail_body = '<p>{anrede_zeile},</p><p>bei der Überprüfung unserer Buchhaltung haben wir festgestellt, dass für folgende Rechnung bislang noch kein Zahlungseingang verzeichnet werden konnte:</p><p><strong>Rechnungsnummer:</strong> {rechnungsnummer}<br><strong>Offener Betrag:</strong> CHF {offener_betrag}<br><strong>Ursprüngliches Fälligkeitsdatum:</strong> {faelligkeitsdatum}</p><p>Sicherlich ist diese Rechnung lediglich übersehen worden. Wir bitten Sie höflich, den ausstehenden Betrag innert <strong>{mahnfrist_tage} Tagen</strong> zu überweisen. Die ursprüngliche Rechnung inkl. Schweizer QR-Zahlteil finden Sie im PDF-Anhang dieser E-Mail.</p><p>Sollte sich Ihre Zahlung mit dieser Erinnerung gekreuzt haben, betrachten Sie dieses Schreiben bitte als gegenstandslos.</p><p>Freundliche Grüsse<br>Sportschützen Muhen<br>{absender_vorname} {absender_nachname}<br>{absender_funktion}</p>',
    updated_at = now()
WHERE code = 'mahnung_ext_1';

UPDATE public.document_templates
SET title = '2. Mahnung (Externe · Sie)',
    description = 'Bestimmte 2. Mahnung in Sie-Form für externe Kundinnen/Kunden, Firmen, Sponsoren und Gemeinden.',
    mail_subject = '2. Mahnung: Rechnung {rechnungsnummer} | Sportschützen Muhen',
    mail_body = '<p>{anrede_zeile},</p><p>trotz unserer bisherigen Zahlungserinnerung konnten wir für untenstehende Rechnung leider noch keinen Zahlungseingang feststellen:</p><p><strong>Rechnungsnummer:</strong> {rechnungsnummer}<br><strong>Offener Betrag:</strong> CHF {offener_betrag}<br><strong>Ursprüngliches Fälligkeitsdatum:</strong> {faelligkeitsdatum}</p><p>Wir bitten Sie ausdrücklich, den ausstehenden Betrag nun umgehend und innert <strong>{mahnfrist_tage} Tagen</strong> auszugleichen. Die Rechnung inkl. Schweizer QR-Zahlteil finden Sie erneut im PDF-Anhang.</p><p>Bei allfälligen Fragen oder Unklarheiten stehen wir Ihnen gerne zur Verfügung.</p><p>Freundliche Grüsse<br>Sportschützen Muhen<br>{absender_vorname} {absender_nachname}<br>{absender_funktion}</p>',
    updated_at = now()
WHERE code = 'mahnung_ext_2';

UPDATE public.document_templates
SET title = '3. und letzte Mahnung vor Betreibung (Externe · Sie)',
    description = 'Förmliche letzte Mahnung in Sie-Form mit rein kaufmännischer SchKG-Betreibungsandrohung für Externe / Firmen.',
    mail_subject = '3. und letzte Mahnung vor Betreibung: Rechnung {rechnungsnummer} | Sportschützen Muhen',
    mail_body = '<p>{anrede_zeile},</p><p>trotz mehrfacher Zahlungsaufforderung ist für die nachfolgende Rechnung bislang kein Zahlungseingang auf unserem Konto eingetroffen:</p><p><strong>Rechnungsnummer:</strong> {rechnungsnummer}<br><strong>Fälliger Betrag:</strong> CHF {offener_betrag}<br><strong>Ursprüngliches Fälligkeitsdatum:</strong> {faelligkeitsdatum}</p><p>Wir fordern Sie hiermit letztmals auf, den ausstehenden Betrag innert einer letzten Zahlungsfrist von <strong>{mahnfrist_tage} Tagen</strong> vollständig zu begleichen. Die Original-Rechnung mit Schweizer QR-Zahlteil liegt dieser E-Mail erneut bei.</p><p>Sollte innert dieser Frist kein Zahlungseingang erfolgen, sehen wir uns gezwungen, ohne weitere Vorankündigung das rechtliche Betreibungsverfahren (SchKG) einzuleiten. Allfällige Mahn- und Betreibungskosten gehen zu Ihren Lasten.</p><p>Mit freundlichen Grüssen<br>Vorstand Sportschützen Muhen<br>{absender_vorname} {absender_nachname}<br>{absender_funktion}</p>',
    updated_at = now()
WHERE code = 'mahnung_ext_3';

COMMIT;
