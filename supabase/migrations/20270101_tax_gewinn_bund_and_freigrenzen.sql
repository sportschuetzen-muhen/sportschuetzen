-- ==============================================================================
-- MIGRATION 20270101: Steuern – Gewinn Bund/Kanton getrennt & pflegbare Freigrenzen
-- 1. tax_assessments.steuerbarer_gewinn_bund (neu); steuerbarer_gewinn = Gewinn Kanton/Gemeinde
-- 2. public.tax_exemption_limits: Freigrenzen je Ebene (bund|kanton), gültig ab Steuerjahr
-- ==============================================================================

-- 1. Gewinn Bund (Backfill: bisheriger Wert)
ALTER TABLE public.tax_assessments
  ADD COLUMN IF NOT EXISTS steuerbarer_gewinn_bund NUMERIC(12,2);

UPDATE public.tax_assessments
   SET steuerbarer_gewinn_bund = steuerbarer_gewinn
 WHERE steuerbarer_gewinn_bund IS NULL;

ALTER TABLE public.tax_assessments
  ALTER COLUMN steuerbarer_gewinn_bund SET DEFAULT 0.00,
  ALTER COLUMN steuerbarer_gewinn_bund SET NOT NULL;

COMMENT ON COLUMN public.tax_assessments.steuerbarer_gewinn IS 'Steuerbarer Gewinn Kanton/Gemeinde (nach Verlustverrechnung); Basis für den Verlustvortrag.';
COMMENT ON COLUMN public.tax_assessments.steuerbarer_gewinn_bund IS 'Steuerbarer Gewinn Bund (nach Verlustverrechnung); kann von der kantonalen Bemessungsgrundlage abweichen.';

-- 2. Freigrenzen (pflegbar). Gültig ab Steuerjahr: Es gilt der Eintrag mit dem grössten gueltig_ab <= Steuerjahr.
CREATE TABLE IF NOT EXISTS public.tax_exemption_limits (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ebene VARCHAR(10) NOT NULL CHECK (ebene IN ('bund', 'kanton')),
  gueltig_ab INTEGER NOT NULL CHECK (gueltig_ab BETWEEN 1990 AND 2100),
  freigrenze NUMERIC(12,2) NOT NULL CHECK (freigrenze >= 0),
  bemerkung TEXT,
  updated_by UUID,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (ebene, gueltig_ab)
);

COMMENT ON TABLE public.tax_exemption_limits IS 'Freigrenzen (steuerfreier Gewinn) für Bund und Kanton, gültig ab Steuerjahr.';

INSERT INTO public.tax_exemption_limits (ebene, gueltig_ab, freigrenze, bemerkung) VALUES
  ('bund', 2025, 5000.00, 'Initialwert: gilt für 2027 und die Vorjahre ab 2025'),
  ('kanton', 2025, 20000.00, 'Initialwert: gilt für 2027 und die Vorjahre ab 2025')
ON CONFLICT (ebene, gueltig_ab) DO NOTHING;

ALTER TABLE public.tax_exemption_limits ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tax_exemption_limits_select ON public.tax_exemption_limits;
CREATE POLICY tax_exemption_limits_select ON public.tax_exemption_limits
  FOR SELECT TO authenticated
  USING (
    (SELECT public.rbac_allows(ARRAY['buchhaltung.view', 'buchhaltung.manage']))
    OR auth.has_role('admin'::public.app_role)
  );

DROP POLICY IF EXISTS tax_exemption_limits_write ON public.tax_exemption_limits;
CREATE POLICY tax_exemption_limits_write ON public.tax_exemption_limits
  FOR ALL TO authenticated
  USING (
    (SELECT public.rbac_allows(ARRAY['buchhaltung.manage']))
    OR auth.has_role('admin'::public.app_role)
  )
  WITH CHECK (
    (SELECT public.rbac_allows(ARRAY['buchhaltung.manage']))
    OR auth.has_role('admin'::public.app_role)
  );

REVOKE ALL ON public.tax_exemption_limits FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.tax_exemption_limits TO authenticated;
