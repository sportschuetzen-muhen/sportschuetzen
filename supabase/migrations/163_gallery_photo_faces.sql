-- ============================================================================
-- Migration 163: Read-only Gesichts-Bounding-Boxes für intern.html
-- ============================================================================
-- Ergänzt public.gallery_photos um normierte Gesichts-Koordinaten (detected_faces)
-- aus Immich für die rein lesende Anzeige in der internen Lightbox.
-- Zero-Leakage: public.v_gallery_photos_public wird bewusst nicht verändert und
-- exponiert weder Namen noch Gesichts-Boxen für anonyme Besucher.
-- ============================================================================

ALTER TABLE public.gallery_photos
    ADD COLUMN IF NOT EXISTS detected_faces JSONB NOT NULL DEFAULT '[]'::jsonb;

COMMENT ON COLUMN public.gallery_photos.detected_faces IS
    'Read-only Gesichts-Bounding-Boxes aus Immich (normiert in % 0..100: id, person_id, name, x, y, w, h). Nur für authenticated sichtbar; v_gallery_photos_public exponiert diese Spalte bewusst nicht.';

NOTIFY pgrst, 'reload schema';
