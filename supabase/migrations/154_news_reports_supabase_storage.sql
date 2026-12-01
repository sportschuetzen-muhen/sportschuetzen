-- ============================================================================
-- Migration 154: News- & Vereinsberichte auf Supabase SSOT (Option A)
-- ============================================================================
-- 1. Tabelle public.news_reports für Berichte (ersetzt GitHub data/berichte.json)
-- 2. Öffentlicher Storage-Bucket 'news-reports' für Berichtsfotos (max. 5 MB)
-- 3. Strikte RLS-Policies:
--    - SELECT öffentlich für publizierte Berichte (is_published = true) bzw.
--      für Vorstandsmitglieder mit news.view / news.manage
--    - INSERT/UPDATE/DELETE ausschliesslich für authenticated mit news.manage
-- ============================================================================

CREATE OR REPLACE FUNCTION public.set_news_reports_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
BEGIN
    NEW.updated_at := now();
    RETURN NEW;
END;
$$;

CREATE TABLE IF NOT EXISTS public.news_reports (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    author TEXT NOT NULL DEFAULT 'Vorstand',
    published_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    content_html TEXT NOT NULL,
    image_paths TEXT[] NOT NULL DEFAULT '{}'::text[],
    is_published BOOLEAN NOT NULL DEFAULT true,
    created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_news_reports_published_at_desc
    ON public.news_reports (published_at DESC)
    WHERE is_published = true;

DROP TRIGGER IF EXISTS trg_news_reports_updated_at ON public.news_reports;
CREATE TRIGGER trg_news_reports_updated_at
    BEFORE UPDATE ON public.news_reports
    FOR EACH ROW
    EXECUTE FUNCTION public.set_news_reports_updated_at();

ALTER TABLE public.news_reports ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "public_select_published_news_reports" ON public.news_reports;
CREATE POLICY "public_select_published_news_reports"
    ON public.news_reports
    FOR SELECT
    TO anon, authenticated
    USING (
        is_published = true
        OR public.rbac_allows(ARRAY['news.view'::text, 'news.manage'::text])
    );

DROP POLICY IF EXISTS "manage_insert_news_reports" ON public.news_reports;
CREATE POLICY "manage_insert_news_reports"
    ON public.news_reports
    FOR INSERT
    TO authenticated
    WITH CHECK (public.rbac_allows(ARRAY['news.manage'::text]));

DROP POLICY IF EXISTS "manage_update_news_reports" ON public.news_reports;
CREATE POLICY "manage_update_news_reports"
    ON public.news_reports
    FOR UPDATE
    TO authenticated
    USING (public.rbac_allows(ARRAY['news.manage'::text]))
    WITH CHECK (public.rbac_allows(ARRAY['news.manage'::text]));

DROP POLICY IF EXISTS "manage_delete_news_reports" ON public.news_reports;
CREATE POLICY "manage_delete_news_reports"
    ON public.news_reports
    FOR DELETE
    TO authenticated
    USING (public.rbac_allows(ARRAY['news.manage'::text]));

REVOKE ALL ON public.news_reports FROM anon, authenticated;
GRANT SELECT ON public.news_reports TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.news_reports TO authenticated;

-- Öffentlicher Storage-Bucket für Berichtsfotos (ersetzt GitHub img/reports/*)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
    'news-reports',
    'news-reports',
    true,
    5242880, -- 5 MB Limit pro Berichtsfoto
    ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE SET
    public = true,
    file_size_limit = 5242880,
    allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp'];

DROP POLICY IF EXISTS "public_read_news_reports_images" ON storage.objects;
CREATE POLICY "public_read_news_reports_images"
    ON storage.objects
    FOR SELECT
    TO anon, authenticated
    USING (bucket_id = 'news-reports');

DROP POLICY IF EXISTS "manage_insert_news_reports_images" ON storage.objects;
CREATE POLICY "manage_insert_news_reports_images"
    ON storage.objects
    FOR INSERT
    TO authenticated
    WITH CHECK (
        bucket_id = 'news-reports'
        AND public.rbac_allows(ARRAY['news.manage'::text])
    );

DROP POLICY IF EXISTS "manage_update_news_reports_images" ON storage.objects;
CREATE POLICY "manage_update_news_reports_images"
    ON storage.objects
    FOR UPDATE
    TO authenticated
    USING (
        bucket_id = 'news-reports'
        AND public.rbac_allows(ARRAY['news.manage'::text])
    )
    WITH CHECK (
        bucket_id = 'news-reports'
        AND public.rbac_allows(ARRAY['news.manage'::text])
    );

DROP POLICY IF EXISTS "manage_delete_news_reports_images" ON storage.objects;
CREATE POLICY "manage_delete_news_reports_images"
    ON storage.objects
    FOR DELETE
    TO authenticated
    USING (
        bucket_id = 'news-reports'
        AND public.rbac_allows(ARRAY['news.manage'::text])
    );

NOTIFY pgrst, 'reload schema';
