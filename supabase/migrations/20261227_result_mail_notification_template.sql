BEGIN;

UPDATE public.document_templates
SET
  mail_body =
    '<p>Hallo zusammen</p>'
    || '<p>Im Vereinspostfach <b>info@sportschuetzen-muhen.ch</b> sind neue Resultate-Dateien eingetroffen und stehen in der <b>Prüf-Inbox</b> zur manuellen Kontrolle bereit (es wurden noch keine Resultate automatisch verbucht):</p>'
    || '{items_summary_html}'
    || '<p>Bitte prüfe die Vorschläge direkt im Vorstandsportal: <a href="{portal_url}">{portal_url}</a></p>'
    || '<p>Automatisches System – Sportschützen Muhen</p>'
    || '{original_mail_html}',
  version = COALESCE(version, 1) + 1,
  updated_at = now()
WHERE code = 'rm_inbox_notification';

COMMIT;
