-- ============================================================================
-- Migration 153: Stufe 2 – Gesichts-Avatare für den geschützten Mitgliederbereich
-- ============================================================================
-- 1. Tabelle public.gallery_persons für benannte Immich-Personen & Storage-Pfade
-- 2. Privater Storage-Bucket gallery-person-avatars (public = false)
-- 3. Strikte RLS-Policies: SELECT nur für authenticated (Zero-Leakage für anon),
--    Schreibzugriff nur für galerie.manage / Service Role.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.gallery_persons (
    immich_person_id UUID PRIMARY KEY,
    name TEXT NOT NULL,
    avatar_path TEXT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_gallery_persons_name_lower
    ON public.gallery_persons (lower(name));

ALTER TABLE public.gallery_persons ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "auth_select_gallery_persons" ON public.gallery_persons;
CREATE POLICY "auth_select_gallery_persons"
    ON public.gallery_persons
    FOR SELECT
    TO authenticated
    USING (true);

DROP POLICY IF EXISTS "manage_gallery_persons" ON public.gallery_persons;
CREATE POLICY "manage_gallery_persons"
    ON public.gallery_persons
    FOR ALL
    TO authenticated
    USING (rbac_allows(ARRAY['galerie.manage'::text]))
    WITH CHECK (rbac_allows(ARRAY['galerie.manage'::text]));

REVOKE ALL ON public.gallery_persons FROM anon;
GRANT SELECT ON public.gallery_persons TO authenticated;

-- Privater Storage-Bucket für Gesichts-Thumbnails (nur per Signed URL für authenticated)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
    'gallery-person-avatars',
    'gallery-person-avatars',
    false,
    524288, -- 512 KB Limit pro Gesichts-Thumbnail
    ARRAY['image/jpeg', 'image/webp', 'image/png']
)
ON CONFLICT (id) DO UPDATE SET
    public = false,
    file_size_limit = 524288,
    allowed_mime_types = ARRAY['image/jpeg', 'image/webp', 'image/png'];

DROP POLICY IF EXISTS "auth_read_gallery_person_avatars" ON storage.objects;
CREATE POLICY "auth_read_gallery_person_avatars"
    ON storage.objects
    FOR SELECT
    TO authenticated
    USING (bucket_id = 'gallery-person-avatars');

DROP POLICY IF EXISTS "manage_write_gallery_person_avatars" ON storage.objects;
CREATE POLICY "manage_write_gallery_person_avatars"
    ON storage.objects
    FOR ALL
    TO authenticated
    USING (bucket_id = 'gallery-person-avatars' AND rbac_allows(ARRAY['galerie.manage'::text]))
    WITH CHECK (bucket_id = 'gallery-person-avatars' AND rbac_allows(ARRAY['galerie.manage'::text]));

NOTIFY pgrst, 'reload schema';
