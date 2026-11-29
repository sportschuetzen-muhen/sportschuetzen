-- ==============================================================================
-- Migration 151: Bucket 'email-templates' für GoTrue-Vorlagen wieder öffentlich
-- ==============================================================================
-- Hintergrund:
--   Migration 141 hatte u.a. 'email-templates' auf public = false gesetzt.
--   GoTrue lädt seine deutschen HTML-Vorlagen (inkl. 6-stelligem OTP {{ .Token }})
--   ohne Auth-Header über http://storage:5000/object/public/email-templates/*.html.
--   Bei public = false erhielt GoTrue 404 und fiel auf das englische Standard-Template
--   ohne Code zurück.
--   Der Bucket enthält ausschliesslich statische, öffentliche HTML-Mail-Vorlagen
--   ohne PII/Geheimnisse; Schreib-/Löschrechte bleiben strikt auf service_role/admin.
-- ==============================================================================

UPDATE storage.buckets
SET public = true
WHERE id = 'email-templates';
