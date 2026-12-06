-- ==============================================================================
-- 161_mahnung_extern_templates.sql
-- Migration: Getrennte Mahnvorlagen für Externe / Firmen (Sie-Form)
-- Projekt: Vereinsportal Sportschützen Muhen
-- ==============================================================================

BEGIN;

INSERT INTO public.document_templates (
    id,
    category,
    code,
    title,
    description,
    intro,
    outro,
    notice,
    mail_subject,
    mail_body,
    due_days,
    is_system,
    is_active,
    version,
    updated_at
) VALUES
    (
        'mahnung_ext_1',
        'mahnung',
        'mahnung_ext_1',
        '1. Mahnung / Zahlungserinnerung (Externe · Sie)',
        'Freundliche Zahlungserinnerung in Sie-Form für externe Kundinnen/Kunden, Firmen, Sponsoren und Gemeinden.',
        '',
        '',
        '',
        'Zahlungserinnerung: Rechnung {rechnungsnummer} | Sportschützen Muhen',
        '<p>{anrede_zeile},</p><p>bei der Überprüfung unserer Buchhaltung haben wir festgestellt, dass für folgende Rechnung bislang noch kein Zahlungseingang verzeichnet werden konnte:</p><p><strong>Rechnungsnummer:</strong> {rechnungsnummer}<br><strong>Offener Betrag:</strong> CHF {offener_betrag}<br><strong>Ursprüngliches Fälligkeitsdatum:</strong> {faelligkeitsdatum}</p><p>Sicherlich ist diese Rechnung lediglich übersehen worden. Wir bitten Sie höflich, den ausstehenden Betrag innert <strong>{mahnfrist_tage} Tagen</strong> zu überweisen. Die ursprüngliche Rechnung inkl. Schweizer QR-Zahlteil finden Sie im PDF-Anhang dieser E-Mail.</p><p>Sollte sich Ihre Zahlung mit dieser Erinnerung gekreuzt haben, betrachten Sie dieses Schreiben bitte als gegenstandslos.</p><p>Freundliche Grüsse<br>Sportschützen Muhen<br>{absender_vorname} {absender_nachname}<br>{absender_funktion}</p>',
        14,
        true,
        true,
        1,
        now()
    ),
    (
        'mahnung_ext_2',
        'mahnung',
        'mahnung_ext_2',
        '2. Mahnung (Externe · Sie)',
        'Bestimmte 2. Mahnung in Sie-Form für externe Kundinnen/Kunden, Firmen, Sponsoren und Gemeinden.',
        '',
        '',
        '',
        '2. Mahnung: Rechnung {rechnungsnummer} | Sportschützen Muhen',
        '<p>{anrede_zeile},</p><p>trotz unserer bisherigen Zahlungserinnerung konnten wir für untenstehende Rechnung leider noch keinen Zahlungseingang feststellen:</p><p><strong>Rechnungsnummer:</strong> {rechnungsnummer}<br><strong>Offener Betrag:</strong> CHF {offener_betrag}<br><strong>Ursprüngliches Fälligkeitsdatum:</strong> {faelligkeitsdatum}</p><p>Wir bitten Sie ausdrücklich, den ausstehenden Betrag nun umgehend und innert <strong>{mahnfrist_tage} Tagen</strong> auszugleichen. Die Rechnung inkl. Schweizer QR-Zahlteil finden Sie erneut im PDF-Anhang.</p><p>Bei allfälligen Fragen oder Unklarheiten stehen wir Ihnen gerne zur Verfügung.</p><p>Freundliche Grüsse<br>Sportschützen Muhen<br>{absender_vorname} {absender_nachname}<br>{absender_funktion}</p>',
        10,
        true,
        true,
        1,
        now()
    ),
    (
        'mahnung_ext_3',
        'mahnung',
        'mahnung_ext_3',
        '3. und letzte Mahnung vor Betreibung (Externe · Sie)',
        'Förmliche letzte Mahnung in Sie-Form mit rein kaufmännischer SchKG-Betreibungsandrohung für Externe / Firmen.',
        '',
        '',
        '',
        '3. und letzte Mahnung vor Betreibung: Rechnung {rechnungsnummer} | Sportschützen Muhen',
        '<p>{anrede_zeile},</p><p>trotz mehrfacher Zahlungsaufforderung ist für die nachfolgende Rechnung bislang kein Zahlungseingang auf unserem Konto eingetroffen:</p><p><strong>Rechnungsnummer:</strong> {rechnungsnummer}<br><strong>Fälliger Betrag:</strong> CHF {offener_betrag}<br><strong>Ursprüngliches Fälligkeitsdatum:</strong> {faelligkeitsdatum}</p><p>Wir fordern Sie hiermit letztmals auf, den ausstehenden Betrag innert einer letzten Zahlungsfrist von <strong>{mahnfrist_tage} Tagen</strong> vollständig zu begleichen. Die Original-Rechnung mit Schweizer QR-Zahlteil liegt dieser E-Mail erneut bei.</p><p>Sollte innert dieser Frist kein Zahlungseingang erfolgen, sehen wir uns gezwungen, ohne weitere Vorankündigung das rechtliche Betreibungsverfahren (SchKG) einzuleiten. Allfällige Mahn- und Betreibungskosten gehen zu Ihren Lasten.</p><p>Mit freundlichen Grüssen<br>Vorstand Sportschützen Muhen<br>{absender_vorname} {absender_nachname}<br>{absender_funktion}</p>',
        7,
        true,
        true,
        1,
        now()
    )
ON CONFLICT (code) DO NOTHING;

COMMIT;
