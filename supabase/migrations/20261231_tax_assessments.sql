-- ==============================================================================
-- MIGRATION 20261231: Steuern & Verlustvorträge (Buchhaltung, Tab «Steuern»)
-- 1. public.tax_assessments        : Veranlagung pro Steuerjahr inkl. Verlust-Kennzahlen
-- 2. public.tax_assessment_documents: Scans (Veranlagungsverfügung, Schlussrechnung, ...)
-- 3. Privater Storage-Bucket «accounting-documents» (nur buchhaltung.view/manage)
-- Verlustverrechnung (juristische Personen): 7 Vorjahre, FIFO – Berechnung im Frontend.
-- ==============================================================================

-- 1. Veranlagungen
CREATE TABLE IF NOT EXISTS public.tax_assessments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  steuerjahr INTEGER NOT NULL UNIQUE CHECK (steuerjahr BETWEEN 1990 AND 2100),
  status VARCHAR(20) NOT NULL DEFAULT 'definitiv' CHECK (status IN ('provisorisch', 'definitiv')),
  veranlagungsdatum DATE,
  steuerbarer_gewinn NUMERIC(12,2) NOT NULL DEFAULT 0.00,       -- nach Verlustverrechnung
  steuerbares_kapital NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  verlust_entstanden NUMERIC(12,2) NOT NULL DEFAULT 0.00 CHECK (verlust_entstanden >= 0),
  verlust_verrechnet NUMERIC(12,2) NOT NULL DEFAULT 0.00 CHECK (verlust_verrechnet >= 0),
  steuer_bund NUMERIC(12,2) NOT NULL DEFAULT 0.00 CHECK (steuer_bund >= 0),
  steuer_kanton NUMERIC(12,2) NOT NULL DEFAULT 0.00 CHECK (steuer_kanton >= 0),
  steuer_gemeinde NUMERIC(12,2) NOT NULL DEFAULT 0.00 CHECK (steuer_gemeinde >= 0),
  steuer_total NUMERIC(12,2) GENERATED ALWAYS AS (steuer_bund + steuer_kanton + steuer_gemeinde) STORED,
  bemerkung TEXT,
  created_by UUID,
  updated_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.tax_assessments IS
  'Steuerveranlagungen pro Steuerjahr inkl. entstandener/verrechneter Verluste (7-Jahres-Verlustvortrag, FIFO).';

-- 2. Dokumente (Scans) zu einer Veranlagung
CREATE TABLE IF NOT EXISTS public.tax_assessment_documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  assessment_id UUID NOT NULL REFERENCES public.tax_assessments(id) ON DELETE CASCADE,
  doc_type VARCHAR(30) NOT NULL DEFAULT 'veranlagung' CHECK (doc_type IN ('veranlagung', 'rechnung', 'steuererklaerung', 'sonstiges')),
  file_name TEXT NOT NULL,
  storage_path TEXT NOT NULL UNIQUE,
  file_size_kb INTEGER NOT NULL DEFAULT 0,
  uploaded_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_tax_docs_assessment ON public.tax_assessment_documents(assessment_id);

-- 3. updated_at-Trigger
CREATE OR REPLACE FUNCTION public.tax_assessments_touch()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_tax_assessments_touch ON public.tax_assessments;
CREATE TRIGGER trg_tax_assessments_touch
  BEFORE UPDATE ON public.tax_assessments
  FOR EACH ROW EXECUTE FUNCTION public.tax_assessments_touch();

-- 4. RLS: SELECT -> buchhaltung.view|manage, WRITE -> buchhaltung.manage (admin = Superuser)
ALTER TABLE public.tax_assessments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tax_assessment_documents ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tax_assessments_select ON public.tax_assessments;
CREATE POLICY tax_assessments_select ON public.tax_assessments
  FOR SELECT TO authenticated
  USING (
    (SELECT public.rbac_allows(ARRAY['buchhaltung.view', 'buchhaltung.manage']))
    OR auth.has_role('admin'::public.app_role)
  );

DROP POLICY IF EXISTS tax_assessments_write ON public.tax_assessments;
CREATE POLICY tax_assessments_write ON public.tax_assessments
  FOR ALL TO authenticated
  USING (
    (SELECT public.rbac_allows(ARRAY['buchhaltung.manage']))
    OR auth.has_role('admin'::public.app_role)
  )
  WITH CHECK (
    (SELECT public.rbac_allows(ARRAY['buchhaltung.manage']))
    OR auth.has_role('admin'::public.app_role)
  );

DROP POLICY IF EXISTS tax_assessment_documents_select ON public.tax_assessment_documents;
CREATE POLICY tax_assessment_documents_select ON public.tax_assessment_documents
  FOR SELECT TO authenticated
  USING (
    (SELECT public.rbac_allows(ARRAY['buchhaltung.view', 'buchhaltung.manage']))
    OR auth.has_role('admin'::public.app_role)
  );

DROP POLICY IF EXISTS tax_assessment_documents_write ON public.tax_assessment_documents;
CREATE POLICY tax_assessment_documents_write ON public.tax_assessment_documents
  FOR ALL TO authenticated
  USING (
    (SELECT public.rbac_allows(ARRAY['buchhaltung.manage']))
    OR auth.has_role('admin'::public.app_role)
  )
  WITH CHECK (
    (SELECT public.rbac_allows(ARRAY['buchhaltung.manage']))
    OR auth.has_role('admin'::public.app_role)
  );

REVOKE ALL ON public.tax_assessments FROM anon;
REVOKE ALL ON public.tax_assessment_documents FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.tax_assessments TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.tax_assessment_documents TO authenticated;

-- 5. Privater Storage-Bucket für Buchhaltungs-Belege
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'accounting-documents',
  'accounting-documents',
  false,
  26214400, -- 25 MB
  ARRAY['application/pdf', 'image/png', 'image/jpeg']
)
ON CONFLICT (id) DO UPDATE SET
  public = false,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS accounting_documents_select ON storage.objects;
CREATE POLICY accounting_documents_select ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'accounting-documents'
    AND (
      (SELECT public.rbac_allows(ARRAY['buchhaltung.view', 'buchhaltung.manage']))
      OR auth.has_role('admin'::public.app_role)
    )
  );

DROP POLICY IF EXISTS accounting_documents_write ON storage.objects;
CREATE POLICY accounting_documents_write ON storage.objects
  FOR ALL TO authenticated
  USING (
    bucket_id = 'accounting-documents'
    AND (
      (SELECT public.rbac_allows(ARRAY['buchhaltung.manage']))
      OR auth.has_role('admin'::public.app_role)
    )
  )
  WITH CHECK (
    bucket_id = 'accounting-documents'
    AND (
      (SELECT public.rbac_allows(ARRAY['buchhaltung.manage']))
      OR auth.has_role('admin'::public.app_role)
    )
  );
