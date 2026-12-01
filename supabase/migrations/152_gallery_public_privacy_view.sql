-- ============================================================================
-- Migration 152: Datenschutz-Trennung Galerie (Extern vs. Intern)
-- ============================================================================
-- Trennt öffentliche Galerie-Metadaten strikt von internen Personennamen und
-- Immich-Gesichtserkennungen:
-- 1. Neue neutrale Spalten public_title, public_description, public_tags auf
--    public.gallery_photos.
-- 2. Neue View public.v_gallery_photos_public für anonyme Website-Besucher
--    (liefert ausschliesslich neutrale Titel/Beschreibungen/Tags und
--    detected_persons = '{}').
-- 3. Direkter anon-Zugriff auf public.gallery_photos wird entzogen (Zero-Leakage).
--    Angemeldete Mitglieder (authenticated) lesen weiterhin public.gallery_photos
--    inkl. detected_persons für die interne Personen-Filterung.
-- ============================================================================

ALTER TABLE public.gallery_photos
    ADD COLUMN IF NOT EXISTS public_title TEXT,
    ADD COLUMN IF NOT EXISTS public_description TEXT,
    ADD COLUMN IF NOT EXISTS public_tags TEXT[] DEFAULT '{}'::text[];

-- Initialer Backfill für bestehende Einträge (neutral ohne Personennamen)
UPDATE public.gallery_photos
SET
    public_title = COALESCE(NULLIF(public_title, ''), album || ' (' || GREATEST(sort_order, 1) || ')'),
    public_description = COALESCE(
        NULLIF(public_description, ''),
        CASE
            WHEN date IS NOT NULL AND date <> '' THEN 'Impressionen zum Anlass «' || album || '» (' || date || ').'
            ELSE 'Impressionen zum Anlass «' || album || '».'
        END
    ),
    public_tags = COALESCE(public_tags, '{}'::text[])
WHERE public_title IS NULL OR public_description IS NULL OR public_tags IS NULL;

-- Öffentliche View ohne Personennamen / Gesichtserkennung (Zero-Leakage für anon)
CREATE OR REPLACE VIEW public.v_gallery_photos_public AS
SELECT
    id,
    album_id,
    album,
    album_key,
    COALESCE(NULLIF(public_title, ''), album) AS title,
    category,
    visibility,
    date,
    COALESCE(
        NULLIF(public_description, ''),
        CASE
            WHEN date IS NOT NULL AND date <> '' THEN 'Impressionen zum Anlass «' || album || '» (' || date || ').'
            ELSE 'Impressionen zum Anlass «' || album || '».'
        END
    ) AS description,
    media_type,
    thumbnail_url,
    image_url,
    video_url,
    COALESCE(public_tags, '{}'::text[]) AS tags,
    '{}'::text[] AS detected_persons,
    sort_order,
    created_at
FROM public.gallery_photos
WHERE visibility = 'public';

-- Berechtigungen: anon darf ausschliesslich die bereinigte View lesen
DROP POLICY IF EXISTS "anon_select_public_gallery_photos" ON public.gallery_photos;
REVOKE SELECT ON public.gallery_photos FROM anon;

GRANT SELECT ON public.v_gallery_photos_public TO anon, authenticated;

-- PostgREST Schema-Cache neu laden
NOTIFY pgrst, 'reload schema';
