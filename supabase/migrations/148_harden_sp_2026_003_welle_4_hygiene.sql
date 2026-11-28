-- ==============================================================================
-- Migration 148: SP-2026-003 Welle 4 Hygiene (SEC-042)
-- Projekt: Sportschützen Muhen
--
-- Inhalt:
--   1. Storage Bucket 'vereins-dokumente' von Alt-Policies (auth.has_role) auf
--      strikte Modul-RBAC (public.rbac_allows) umstellen.
--   2. Storage Bucket 'club-documents' um allowed_mime_types ergänzen.
--      WICHTIG: allowed_mime_types dient ausschliesslich als zusätzliche
--      Defense-in-Depth-Schutzschicht gegen Web-Dateitypen (z. B. HTML/SVG/JS)
--      und ersetzt ausdrücklich keine Inhalts-, Magic-Byte- oder Malwareprüfung.
--   3. Hinweis: public.members_backup_pre_access_20261107 bleibt gemäss
--      Benutzervorgabe ausdrücklich unangetastet und wird NICHT gelöscht.
-- ==============================================================================

-- 1. Bucket 'vereins-dokumente': Alt-Policies entfernen & RBAC-Policies anlegen
DROP POLICY IF EXISTS "Authenticated Read vereins-dokumente" ON storage.objects;
DROP POLICY IF EXISTS "Vorstand Insert vereins-dokumente" ON storage.objects;
DROP POLICY IF EXISTS "vereins_dokumente_rbac_select" ON storage.objects;
DROP POLICY IF EXISTS "vereins_dokumente_rbac_write" ON storage.objects;

CREATE POLICY "vereins_dokumente_rbac_select"
  ON storage.objects
  FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'vereins-dokumente'
    AND (
      SELECT public.rbac_allows(
        ARRAY['dokumente.view', 'dokumente.manage', 'archiv.view', 'archiv.manage', 'admin']
      )
    )
  );

CREATE POLICY "vereins_dokumente_rbac_write"
  ON storage.objects
  FOR ALL
  TO authenticated
  USING (
    bucket_id = 'vereins-dokumente'
    AND (
      SELECT public.rbac_allows(
        ARRAY['dokumente.manage', 'archiv.manage', 'admin']
      )
    )
  )
  WITH CHECK (
    bucket_id = 'vereins-dokumente'
    AND (
      SELECT public.rbac_allows(
        ARRAY['dokumente.manage', 'archiv.manage', 'admin']
      )
    )
  );

-- 2. Bucket 'club-documents': MIME-Allowlist als zusätzliche Defense-in-Depth-Schicht
-- (Alle 18 im Bestand vorhandenen Dokument-/Bild-/Text-Typen + gängige Office-/Bildtypen;
--  kein text/html, image/svg+xml, application/javascript oder application/octet-stream)
UPDATE storage.buckets
SET allowed_mime_types = ARRAY[
  'application/pdf',
  'application/msword',
  'application/rtf',
  'application/vnd.ms-excel',
  'application/vnd.ms-excel.sheet.macroEnabled.12',
  'application/vnd.ms-excel.template.macroEnabled.12',
  'application/vnd.ms-outlook',
  'application/vnd.ms-powerpoint',
  'application/vnd.ms-word.document.macroEnabled.12',
  'application/vnd.ms-word.template.macroEnabled.12',
  'application/vnd.oasis.opendocument.spreadsheet',
  'application/vnd.oasis.opendocument.text',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.template',
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'text/csv',
  'text/plain'
]::text[]
WHERE id = 'club-documents';
