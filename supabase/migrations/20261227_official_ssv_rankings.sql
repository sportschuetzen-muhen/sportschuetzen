-- ==============================================================================
-- 20261227_official_ssv_rankings.sql
-- Migration: Offizielle Swiss-Shooting-Ranglisten (SMM-G50 & SGM-G50)
--
-- Sicherheits- & Architekturgarantien (analog Migration B / B-01, B-02, B-06):
--   - Eigenstaendige Verbands-Referenzschicht (trennt offizielle SSV-Tabellen
--     sauber von internen Einzelschuetzen-Punkten in public.contest_results).
--   - Direkte Schreibrechte auf official_ranking_* fuer PUBLIC, anon,
--     authenticated UND service_role strikt entzogen (REVOKE ALL).
--   - Mutationen ausschliesslich ueber eng geschnittene SECURITY-DEFINER-RPCs.
--   - Append-Only Audit-Log mit trg_fn_audit_log_immutable().
--   - Atomare Versionierung: Revision v1 -> v2 setzt v1 auf 'superseded'.
--   - Cross-Check gegen public.contest_results fuer SMM (R1-R7) & SGM (R1-R3).
--   - Historische Jahre (z. B. 2026) koennen unabhaengig von contest_seasons
--     eingelesen, geprueft und freigegeben werden.
--   - Migration 158 (document_share_links fuer club-documents) bleibt voll
--     erhalten und wird fuer jm-ranglisten um resultate.view/.manage ergaenzt.
-- ==============================================================================

BEGIN;

-- ==============================================================================
-- 1. TABELLEN & INDIZES
-- ==============================================================================

-- 1.1 public.official_ranking_sync_runs (Lease-Lock mit Eigentuemerschaft)
CREATE TABLE IF NOT EXISTS public.official_ranking_sync_runs (
  id                         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lease_token                UUID NOT NULL DEFAULT gen_random_uuid(),
  trigger_source             TEXT NOT NULL CHECK (trigger_source IN ('cron', 'manual_ui', 'manual_upload')),
  triggered_by_uid           UUID,
  triggered_by_email         TEXT,
  target_year                INTEGER CHECK (target_year IS NULL OR target_year BETWEEN 2000 AND 2100),
  competitions               TEXT[] NOT NULL DEFAULT ARRAY['smm', 'sgm']::TEXT[],
  status                     TEXT NOT NULL DEFAULT 'running'
                             CHECK (status IN ('running', 'success', 'partial_error', 'error')),
  discovered_links           INTEGER NOT NULL DEFAULT 0,
  skipped_unchanged          INTEGER NOT NULL DEFAULT 0,
  new_documents              INTEGER NOT NULL DEFAULT 0,
  duplicate_documents        INTEGER NOT NULL DEFAULT 0,
  failed_documents           INTEGER NOT NULL DEFAULT 0,
  notifications_sent         INTEGER NOT NULL DEFAULT 0,
  notifications_failed       INTEGER NOT NULL DEFAULT 0,
  error_message              TEXT,
  started_at                 TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_heartbeat_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  lease_expires_at           TIMESTAMPTZ NOT NULL,
  finished_at                TIMESTAMPTZ
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_official_ranking_sync_runs_single_running
  ON public.official_ranking_sync_runs ((1))
  WHERE status = 'running';

CREATE INDEX IF NOT EXISTS idx_official_ranking_sync_runs_started
  ON public.official_ranking_sync_runs (started_at DESC);

-- 1.2 public.official_ranking_documents (Versionierung & SHA-256-Deduplizierung)
CREATE TABLE IF NOT EXISTS public.official_ranking_documents (
  id                         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sync_run_id                UUID REFERENCES public.official_ranking_sync_runs(id) ON DELETE SET NULL,
  ingest_source              TEXT NOT NULL CHECK (ingest_source IN ('ssv_sync', 'manual_upload')),
  wettbewerb                 TEXT NOT NULL CHECK (wettbewerb IN ('smm', 'sgm', 'grenzland', 'andere')),
  disziplin                  TEXT NOT NULL DEFAULT 'G50'
                             CHECK (disziplin IN ('G50', 'G10', 'G300', 'P50', 'P25', 'P10')),
  kategorie                  TEXT NOT NULL DEFAULT 'elite'
                             CHECK (kategorie IN ('elite', 'u21', 'auflage', 'alle')),
  saison_jahr                INTEGER NOT NULL CHECK (saison_jahr BETWEEN 2000 AND 2100),
  round_code                 TEXT NOT NULL CHECK (length(btrim(round_code)) BETWEEN 1 AND 40),
  runde                      INTEGER CHECK (runde IS NULL OR runde BETWEEN 1 AND 7),
  revision_no                INTEGER NOT NULL DEFAULT 1 CHECK (revision_no >= 1),
  supersedes_document_id     UUID REFERENCES public.official_ranking_documents(id) ON DELETE SET NULL,

  dokument_titel             TEXT NOT NULL,
  original_filename          TEXT NOT NULL,
  sanitized_filename         TEXT NOT NULL,
  file_size_bytes            INTEGER NOT NULL CHECK (file_size_bytes > 0 AND file_size_bytes <= 15728640),
  source_sha256              TEXT NOT NULL CHECK (source_sha256 ~ '^[0-9a-f]{64}$'),

  -- Interne Discovery-Metadaten (source_url wird niemals oeffentlich exponiert)
  source_url                 TEXT,
  source_etag                TEXT,
  source_last_modified       TEXT,
  source_version_label       TEXT,
  quelle_uebersichts_url     TEXT,

  datum                      DATE,
  stand                      TEXT,

  storage_bucket             TEXT NOT NULL DEFAULT 'jm-ranglisten'
                             CHECK (storage_bucket = 'jm-ranglisten'),
  storage_path               TEXT NOT NULL,
  share_code                 TEXT REFERENCES public.document_share_links(code) ON DELETE SET NULL,

  extraction_mode            TEXT NOT NULL DEFAULT 'deterministic_pdfjs'
                             CHECK (extraction_mode IN ('deterministic_pdfjs', 'gemini_fallback', 'manual')),
  parse_status               TEXT NOT NULL DEFAULT 'parsed'
                             CHECK (parse_status IN ('parsed', 'needs_review', 'no_muhen_found', 'failed')),
  plausibility_checks        JSONB NOT NULL DEFAULT '[]'::jsonb,
  extra_meta                 JSONB NOT NULL DEFAULT '{}'::jsonb,

  status                     TEXT NOT NULL DEFAULT 'draft'
                             CHECK (status IN ('draft', 'needs_review', 'approved', 'rejected', 'superseded')),
  is_current_published       BOOLEAN NOT NULL DEFAULT false,

  reviewed_by_uid            UUID,
  reviewed_by_email          TEXT,
  reviewed_at                TIMESTAMPTZ,
  review_note                TEXT,

  created_at                 TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at                 TIMESTAMPTZ NOT NULL DEFAULT now(),

  CONSTRAINT chk_official_ranking_published_must_be_approved
    CHECK (NOT is_current_published OR status = 'approved'),
  CONSTRAINT uq_official_ranking_docs_revision
    UNIQUE (wettbewerb, disziplin, kategorie, saison_jahr, round_code, revision_no)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_official_ranking_docs_active_sha256
  ON public.official_ranking_documents (source_sha256)
  WHERE status IN ('draft', 'needs_review', 'approved', 'superseded');

CREATE UNIQUE INDEX IF NOT EXISTS uq_official_ranking_docs_single_published
  ON public.official_ranking_documents (wettbewerb, disziplin, kategorie, saison_jahr, round_code)
  WHERE is_current_published = true;

CREATE INDEX IF NOT EXISTS idx_official_ranking_docs_lookup
  ON public.official_ranking_documents (saison_jahr, wettbewerb, kategorie, status);

CREATE INDEX IF NOT EXISTS idx_official_ranking_docs_source_url
  ON public.official_ranking_documents (source_url)
  WHERE source_url IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_official_ranking_docs_created
  ON public.official_ranking_documents (created_at DESC);

-- 1.3 public.official_ranking_entries (Normalisierte Muhen-Mannschaftsresultate)
CREATE TABLE IF NOT EXISTS public.official_ranking_entries (
  id                         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id                UUID NOT NULL REFERENCES public.official_ranking_documents(id) ON DELETE CASCADE,
  verein                     TEXT NOT NULL,
  mannschaft                 TEXT NOT NULL,
  verband                    TEXT,
  liga_gruppe                TEXT,
  disziplin                  TEXT NOT NULL DEFAULT 'G50'
                             CHECK (disziplin IN ('G50', 'G10', 'G300', 'P50', 'P25', 'P10')),
  kategorie                  TEXT NOT NULL DEFAULT 'elite'
                             CHECK (kategorie IN ('elite', 'u21', 'auflage', 'alle')),
  saison_jahr                INTEGER NOT NULL CHECK (saison_jahr BETWEEN 2000 AND 2100),
  runde                      INTEGER CHECK (runde IS NULL OR runde BETWEEN 1 AND 7),
  round_code                 TEXT NOT NULL,
  datum                      DATE,
  stand                      TEXT,
  rang                       INTEGER CHECK (rang IS NULL OR rang BETWEEN 1 AND 999),
  ist_geteilter_rang         BOOLEAN NOT NULL DEFAULT false,
  wertungstyp                TEXT NOT NULL DEFAULT 'kumuliert_gesamt'
                             CHECK (wertungstyp IN ('runde', 'kumuliert_gesamt', 'matchpunkte')),
  punkte                     NUMERIC(10,2),
  runden_punkte              NUMERIC(10,2),
  gegner                     TEXT,
  gegner_punkte              NUMERIC(10,2),
  match_punkte               NUMERIC(6,2),
  innenzehen                 INTEGER CHECK (innenzehen IS NULL OR innenzehen >= 0),
  qualifikation_flag         TEXT,
  auszeichnung_flag          TEXT,
  seiten_referenz            INTEGER CHECK (seiten_referenz IS NULL OR seiten_referenz >= 1),
  rohtext_zeile              TEXT,
  internal_crosscheck        JSONB NOT NULL DEFAULT '{}'::jsonb,
  extra_meta                 JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at                 TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_official_ranking_entry_doc_team_type
    UNIQUE (document_id, mannschaft, wertungstyp)
);

CREATE INDEX IF NOT EXISTS idx_official_ranking_entries_doc
  ON public.official_ranking_entries (document_id);

CREATE INDEX IF NOT EXISTS idx_official_ranking_entries_lookup
  ON public.official_ranking_entries (saison_jahr, kategorie, mannschaft, runde);

-- 1.4 public.official_ranking_audit_logs (Append-Only Audit)
CREATE TABLE IF NOT EXISTS public.official_ranking_audit_logs (
  id                         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id                UUID REFERENCES public.official_ranking_documents(id) ON DELETE RESTRICT,
  action                     TEXT NOT NULL CHECK (action IN (
                               'SYNC_INGESTED', 'MANUAL_UPLOADED', 'DRAFT_EDITED',
                               'APPROVED_PUBLISHED', 'SUPERSEDED', 'REJECTED',
                               'NOTIFICATION_SENT', 'NOTIFICATION_FAILED'
                             )),
  old_status                 TEXT,
  new_status                 TEXT,
  details                    JSONB NOT NULL DEFAULT '{}'::jsonb,
  actor_uid                  UUID,
  actor_email                TEXT,
  created_at                 TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_official_ranking_audit_doc
  ON public.official_ranking_audit_logs (document_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_official_ranking_audit_created
  ON public.official_ranking_audit_logs (created_at DESC);

DROP TRIGGER IF EXISTS trg_official_ranking_audit_immutable_row ON public.official_ranking_audit_logs;
CREATE TRIGGER trg_official_ranking_audit_immutable_row
  BEFORE UPDATE OR DELETE ON public.official_ranking_audit_logs
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_audit_log_immutable();

DROP TRIGGER IF EXISTS trg_official_ranking_audit_immutable_truncate ON public.official_ranking_audit_logs;
CREATE TRIGGER trg_official_ranking_audit_immutable_truncate
  BEFORE TRUNCATE ON public.official_ranking_audit_logs
  FOR EACH STATEMENT
  EXECUTE FUNCTION public.trg_fn_audit_log_immutable();

-- ==============================================================================
-- 2. TABELLENRECHTE, RLS & PUBLIC VIEW
-- ==============================================================================

REVOKE ALL ON public.official_ranking_sync_runs  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON public.official_ranking_documents  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON public.official_ranking_entries    FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON public.official_ranking_audit_logs FROM PUBLIC, anon, authenticated, service_role;

GRANT SELECT ON public.official_ranking_sync_runs  TO authenticated, service_role;
GRANT SELECT ON public.official_ranking_documents  TO authenticated, service_role;
GRANT SELECT ON public.official_ranking_entries    TO authenticated, service_role;
GRANT SELECT ON public.official_ranking_audit_logs TO authenticated, service_role;

ALTER TABLE public.official_ranking_sync_runs  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.official_ranking_documents  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.official_ranking_entries    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.official_ranking_audit_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS official_ranking_sync_runs_select_rbac ON public.official_ranking_sync_runs;
CREATE POLICY official_ranking_sync_runs_select_rbac
  ON public.official_ranking_sync_runs FOR SELECT TO authenticated
  USING (
    auth.has_role('admin'::public.app_role)
    OR public.rbac_allows(ARRAY[
      'resultate.view', 'resultate.manage',
      'jahresmeisterschaft.view', 'jahresmeisterschaft.manage'
    ])
  );

DROP POLICY IF EXISTS official_ranking_documents_select_rbac ON public.official_ranking_documents;
CREATE POLICY official_ranking_documents_select_rbac
  ON public.official_ranking_documents FOR SELECT TO authenticated
  USING (
    auth.has_role('admin'::public.app_role)
    OR public.rbac_allows(ARRAY[
      'resultate.view', 'resultate.manage',
      'jahresmeisterschaft.view', 'jahresmeisterschaft.manage'
    ])
  );

DROP POLICY IF EXISTS official_ranking_entries_select_rbac ON public.official_ranking_entries;
CREATE POLICY official_ranking_entries_select_rbac
  ON public.official_ranking_entries FOR SELECT TO authenticated
  USING (
    auth.has_role('admin'::public.app_role)
    OR public.rbac_allows(ARRAY[
      'resultate.view', 'resultate.manage',
      'jahresmeisterschaft.view', 'jahresmeisterschaft.manage'
    ])
  );

DROP POLICY IF EXISTS official_ranking_audit_logs_select_rbac ON public.official_ranking_audit_logs;
CREATE POLICY official_ranking_audit_logs_select_rbac
  ON public.official_ranking_audit_logs FOR SELECT TO authenticated
  USING (
    auth.has_role('admin'::public.app_role)
    OR public.rbac_allows(ARRAY[
      'resultate.view', 'resultate.manage',
      'jahresmeisterschaft.view', 'jahresmeisterschaft.manage'
    ])
  );

-- Oeffentliche, datensparsame View (nur freigegebene aktuelle Revisionen; ohne source_url/actor_email/review_note)
CREATE OR REPLACE VIEW public.v_public_official_rankings AS
SELECT
  e.id AS entry_id,
  d.id AS document_id,
  d.wettbewerb,
  d.disziplin,
  d.kategorie,
  d.saison_jahr,
  d.round_code,
  d.runde,
  d.revision_no,
  d.dokument_titel,
  d.datum,
  d.stand,
  d.share_code,
  d.quelle_uebersichts_url,
  e.verein,
  e.mannschaft,
  e.verband,
  e.liga_gruppe,
  e.rang,
  e.ist_geteilter_rang,
  e.wertungstyp,
  e.punkte,
  e.runden_punkte,
  e.gegner,
  e.gegner_punkte,
  e.match_punkte,
  e.innenzehen,
  e.qualifikation_flag,
  e.auszeichnung_flag,
  e.extra_meta
FROM public.official_ranking_documents d
JOIN public.official_ranking_entries e ON e.document_id = d.id
WHERE d.status = 'approved'
  AND d.is_current_published = true;

REVOKE ALL ON public.v_public_official_rankings FROM PUBLIC;
GRANT SELECT ON public.v_public_official_rankings TO anon, authenticated, service_role;

-- ==============================================================================
-- 3. MIGRATION 158 KOMPATIBEL ERWEITERN (document_share_links + resultate.*)
-- ==============================================================================

DROP POLICY IF EXISTS "document_share_links_select" ON public.document_share_links;
CREATE POLICY "document_share_links_select"
  ON public.document_share_links
  FOR SELECT
  TO authenticated
  USING (
    public.rbac_allows(ARRAY[
      'jahresmeisterschaft.view',
      'jahresmeisterschaft.manage',
      'jahresbeitrag.view',
      'jahresbeitrag.manage',
      'rechnungen.view',
      'rechnungen.manage',
      'resultate.view',
      'resultate.manage',
      'archiv.view',
      'archiv.manage',
      'dokumente.view',
      'dokumente.manage'
    ])
    OR auth.has_role('admin'::public.app_role)
  );

DROP POLICY IF EXISTS "document_share_links_write" ON public.document_share_links;
CREATE POLICY "document_share_links_write"
  ON public.document_share_links
  FOR ALL
  TO authenticated
  USING (
    public.rbac_allows(ARRAY[
      'jahresmeisterschaft.manage',
      'jahresbeitrag.manage',
      'rechnungen.manage',
      'resultate.manage',
      'archiv.manage',
      'dokumente.manage'
    ])
    OR auth.has_role('admin'::public.app_role)
  )
  WITH CHECK (
    public.rbac_allows(ARRAY[
      'jahresmeisterschaft.manage',
      'jahresbeitrag.manage',
      'rechnungen.manage',
      'resultate.manage',
      'archiv.manage',
      'dokumente.manage'
    ])
    OR auth.has_role('admin'::public.app_role)
  );

CREATE OR REPLACE FUNCTION public.create_or_get_document_share_link(
  p_bucket TEXT,
  p_storage_path TEXT,
  p_filename TEXT DEFAULT NULL,
  p_expires_days INTEGER DEFAULT 180
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, extensions, pg_temp
AS $$
DECLARE
  v_bucket TEXT := LOWER(TRIM(COALESCE(p_bucket, '')));
  v_path TEXT := TRIM(COALESCE(p_storage_path, ''));
  v_filename TEXT := NULLIF(TRIM(COALESCE(p_filename, '')), '');
  v_days INTEGER;
  v_reuse_after TIMESTAMPTZ;
  v_code TEXT;
  v_expires_at TIMESTAMPTZ;
  v_existing RECORD;
  v_attempts INTEGER := 0;
  v_is_privileged BOOLEAN;
BEGIN
  IF v_bucket NOT IN ('jm-ranglisten', 'club-documents') THEN
    RAISE EXCEPTION 'Ungültiger Storage-Bucket: %', v_bucket USING ERRCODE = '22023';
  END IF;

  v_is_privileged := (
    COALESCE(auth.role(), '') = 'service_role'
    OR session_user IN ('postgres', 'supabase_admin')
    OR auth.has_role('admin'::public.app_role)
  );

  IF v_bucket = 'club-documents' THEN
    IF NOT (
      v_is_privileged
      OR public.rbac_allows(ARRAY['archiv.manage', 'dokumente.manage'])
    ) THEN
      RAISE EXCEPTION 'Keine Berechtigung zum Teilen von Archiv-Dokumenten (archiv.manage erforderlich).' USING ERRCODE = '42501';
    END IF;
    v_days := GREATEST(1, LEAST(90, COALESCE(p_expires_days, 14)));
    v_reuse_after := NOW() + make_interval(days => GREATEST(1, v_days - 2));
  ELSE
    IF NOT (
      v_is_privileged
      OR public.rbac_allows(ARRAY[
        'jahresmeisterschaft.view',
        'jahresmeisterschaft.manage',
        'jahresbeitrag.view',
        'jahresbeitrag.manage',
        'rechnungen.view',
        'rechnungen.manage',
        'resultate.view',
        'resultate.manage'
      ])
    ) THEN
      RAISE EXCEPTION 'Keine Berechtigung zum Erstellen von Dokument-Kurzlinks.' USING ERRCODE = '42501';
    END IF;
    v_days := GREATEST(1, LEAST(365, COALESCE(p_expires_days, 180)));
    v_reuse_after := NOW() + INTERVAL '150 days';
  END IF;

  IF v_path = '' OR POSITION('..' IN v_path) > 0 OR LEFT(v_path, 1) = '/' THEN
    RAISE EXCEPTION 'Ungültiger Storage-Pfad.' USING ERRCODE = '22023';
  END IF;

  SELECT code, expires_at, filename
    INTO v_existing
    FROM public.document_share_links
   WHERE bucket = v_bucket
     AND storage_path = v_path
     AND revoked_at IS NULL
     AND expires_at >= v_reuse_after
   ORDER BY expires_at DESC
   LIMIT 1;

  IF FOUND THEN
    IF v_existing.filename IS NULL AND v_filename IS NOT NULL THEN
      UPDATE public.document_share_links
         SET filename = v_filename
       WHERE code = v_existing.code;
    END IF;

    RETURN jsonb_build_object(
      'code', v_existing.code,
      'expires_at', v_existing.expires_at
    );
  END IF;

  v_expires_at := NOW() + make_interval(days => v_days);

  LOOP
    v_attempts := v_attempts + 1;
    v_code := regexp_replace(
      replace(replace(encode(extensions.gen_random_bytes(12), 'base64'), '+', '-'), '/', '_'),
      '=',
      '',
      'g'
    );

    BEGIN
      INSERT INTO public.document_share_links (
        code, bucket, storage_path, filename, expires_at, created_by
      ) VALUES (
        v_code, v_bucket, v_path, v_filename, v_expires_at, auth.uid()
      );
      EXIT;
    EXCEPTION WHEN unique_violation THEN
      IF v_attempts >= 5 THEN
        RAISE;
      END IF;
    END;
  END LOOP;

  RETURN jsonb_build_object(
    'code', v_code,
    'expires_at', v_expires_at
  );
END;
$$;

REVOKE ALL ON FUNCTION public.create_or_get_document_share_link(TEXT, TEXT, TEXT, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_or_get_document_share_link(TEXT, TEXT, TEXT, INTEGER) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.revoke_document_share_link(
  p_code TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_code TEXT := TRIM(COALESCE(p_code, ''));
  v_updated INTEGER := 0;
BEGIN
  IF NOT (
    COALESCE(auth.role(), '') = 'service_role'
    OR session_user IN ('postgres', 'supabase_admin')
    OR auth.has_role('admin'::public.app_role)
    OR public.rbac_allows(ARRAY[
      'archiv.manage',
      'dokumente.manage',
      'jahresmeisterschaft.manage',
      'jahresbeitrag.manage',
      'rechnungen.manage',
      'resultate.manage'
    ])
  ) THEN
    RAISE EXCEPTION 'Keine Berechtigung zum Widerrufen von Dokument-Kurzlinks.' USING ERRCODE = '42501';
  END IF;

  IF v_code = '' THEN
    RAISE EXCEPTION 'Ungültiger Kurzlink-Code.' USING ERRCODE = '22023';
  END IF;

  UPDATE public.document_share_links
     SET revoked_at = NOW()
   WHERE code = v_code
     AND revoked_at IS NULL;

  GET DIAGNOSTICS v_updated = ROW_COUNT;

  RETURN jsonb_build_object(
    'revoked', v_updated > 0,
    'code', v_code
  );
END;
$$;

REVOKE ALL ON FUNCTION public.revoke_document_share_link(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.revoke_document_share_link(TEXT) TO authenticated, service_role;

-- ==============================================================================
-- 4. VAULT-SECRET & E-MAIL-VORLAGE (Du-Form)
-- ==============================================================================

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM vault.secrets WHERE name = 'ssv_ranking_sync_cron_secret') THEN
    PERFORM vault.create_secret(
      encode(extensions.gen_random_bytes(32), 'hex'),
      'ssv_ranking_sync_cron_secret',
      'Cron-Secret für automatischen SSV-Ranglisten-Abruf (sync-ssv-rankings)'
    );
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.verify_ssv_ranking_sync_secret(p_secret TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'vault', 'extensions', 'pg_temp'
AS $$
DECLARE
  v_secret TEXT;
BEGIN
  SELECT decrypted_secret INTO v_secret
  FROM vault.decrypted_secrets
  WHERE name = 'ssv_ranking_sync_cron_secret'
  LIMIT 1;

  IF v_secret IS NULL OR p_secret IS NULL OR length(p_secret) < 32 THEN
    RETURN false;
  END IF;

  RETURN encode(extensions.digest(v_secret, 'sha256'), 'hex')
       = encode(extensions.digest(p_secret, 'sha256'), 'hex');
END;
$$;

ALTER FUNCTION public.verify_ssv_ranking_sync_secret(TEXT) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.verify_ssv_ranking_sync_secret(TEXT) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.verify_ssv_ranking_sync_secret(TEXT) TO service_role;

INSERT INTO public.document_templates (
  id, category, code, title, description, intro, outro, notice,
  mail_subject, mail_body, due_days, is_system, is_active, version, updated_at
) VALUES (
  'ssv_ranking_notification',
  'sonstige',
  'ssv_ranking_notification',
  'Mail: Neue offizielle SSV-Ranglisten (Intern)',
  'Interne Benachrichtigung an die zuständigen Verteiler, sobald auf swissshooting.ch neue offizielle SMM-/SGM-G50-Ranglisten als Entwurf eingelesen wurden.',
  '', '', '',
  '[SSV-Ranglisten] {summary_title}',
  '<p>Hallo zusammen</p>'
  || '<p>Auf <b>swissshooting.ch</b> wurden neue offizielle Ranglisten entdeckt und als <b>Entwurf zur Prüfung</b> im Vorstandsportal abgelegt (es wird nichts automatisch veröffentlicht):</p>'
  || '{items_summary_html}'
  || '<p>Bitte prüfe die erkannten Resultate und den automatischen Abgleich mit unseren internen Zahlen direkt im Vorstandsportal: <a href="{portal_url}">{portal_url}</a></p>'
  || '<p>Automatisches System – Sportschützen Muhen</p>',
  NULL, true, true, 1, now()
) ON CONFLICT (id) DO NOTHING;

-- ==============================================================================
-- 5. INTERNER HELPER: CROSS-CHECK GEGEN public.contest_results
-- ==============================================================================

CREATE OR REPLACE FUNCTION public._compute_official_ranking_crosscheck(
  p_wettbewerb TEXT,
  p_kategorie TEXT,
  p_saison_jahr INTEGER,
  p_runde INTEGER,
  p_mannschaft TEXT,
  p_official_round_points NUMERIC
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_internal_sum NUMERIC := NULL;
  v_shooter_count INT := 0;
  v_diff NUMERIC;
BEGIN
  IF p_saison_jahr IS NULL OR p_runde IS NULL OR p_mannschaft IS NULL OR btrim(p_mannschaft) = '' THEN
    RETURN jsonb_build_object('status', 'not_applicable');
  END IF;

  IF p_wettbewerb = 'smm' AND p_runde BETWEEN 1 AND 7 THEN
    EXECUTE format(
      'SELECT COUNT(*)::INT, SUM(r%1$s_p1)::NUMERIC
         FROM public.contest_results
        WHERE contest_type = ''mannschaft''
          AND year = $1
          AND LOWER(btrim(COALESCE(r%1$s_team, ''''))) = LOWER(btrim($2))
          AND r%1$s_p1 IS NOT NULL',
      p_runde
    )
    INTO v_shooter_count, v_internal_sum
    USING p_saison_jahr, p_mannschaft;

  ELSIF p_wettbewerb = 'sgm' AND COALESCE(p_kategorie, 'elite') = 'elite' AND p_runde BETWEEN 1 AND 3 THEN
    EXECUTE format(
      'SELECT COUNT(*)::INT, SUM(COALESCE(r%1$s_p1, 0) + COALESCE(r%1$s_p2, 0))::NUMERIC
         FROM public.contest_results
        WHERE contest_type = ''gruppe''
          AND year = $1
          AND LOWER(btrim(COALESCE(r%1$s_team, ''''))) = LOWER(btrim($2))
          AND (r%1$s_p1 IS NOT NULL OR r%1$s_p2 IS NOT NULL)',
      p_runde
    )
    INTO v_shooter_count, v_internal_sum
    USING p_saison_jahr, p_mannschaft;
  ELSE
    RETURN jsonb_build_object('status', 'not_applicable', 'reason', 'category_or_round_not_tracked_internally');
  END IF;

  IF v_shooter_count = 0 OR v_internal_sum IS NULL THEN
    RETURN jsonb_build_object(
      'status', 'no_internal_data',
      'official_round_points', p_official_round_points,
      'shooter_count', 0
    );
  END IF;

  IF p_official_round_points IS NULL THEN
    RETURN jsonb_build_object(
      'status', 'missing_official_round_points',
      'internal_sum', v_internal_sum,
      'shooter_count', v_shooter_count
    );
  END IF;

  v_diff := p_official_round_points - v_internal_sum;
  RETURN jsonb_build_object(
    'status', CASE WHEN v_diff = 0 THEN 'matched' ELSE 'mismatch' END,
    'internal_sum', v_internal_sum,
    'official_round_points', p_official_round_points,
    'diff', v_diff,
    'shooter_count', v_shooter_count
  );
END;
$$;

ALTER FUNCTION public._compute_official_ranking_crosscheck(TEXT, TEXT, INTEGER, INTEGER, TEXT, NUMERIC) OWNER TO postgres;
REVOKE ALL ON FUNCTION public._compute_official_ranking_crosscheck(TEXT, TEXT, INTEGER, INTEGER, TEXT, NUMERIC) FROM PUBLIC, anon, authenticated, service_role;

-- Helper fuer atomares Einfuegen eines Dokuments (nur intern aus Service-/Admin-RPCs)
CREATE OR REPLACE FUNCTION public._insert_official_ranking_document_internal(
  p_payload JSONB,
  p_actor_uid UUID,
  p_actor_email TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'storage', 'pg_temp'
AS $$
DECLARE
  v_sha TEXT := lower(btrim(COALESCE(p_payload->>'source_sha256', '')));
  v_wettbewerb TEXT := lower(btrim(COALESCE(p_payload->>'wettbewerb', '')));
  v_disziplin TEXT := upper(btrim(COALESCE(p_payload->>'disziplin', 'G50')));
  v_kategorie TEXT := lower(btrim(COALESCE(p_payload->>'kategorie', 'elite')));
  v_year INT := NULLIF(btrim(COALESCE(p_payload->>'saison_jahr', '')), '')::INT;
  v_round_code TEXT := lower(btrim(COALESCE(p_payload->>'round_code', 'sonstige')));
  v_runde INT := NULLIF(btrim(COALESCE(p_payload->>'runde', '')), '')::INT;
  v_storage_path TEXT := btrim(COALESCE(p_payload->>'storage_path', ''));
  v_ingest_source TEXT := COALESCE(NULLIF(btrim(p_payload->>'ingest_source'), ''), 'ssv_sync');
  v_file_size INT := NULLIF(btrim(COALESCE(p_payload->>'file_size_bytes', '')), '')::INT;
  v_existing RECORD;
  v_next_rev INT;
  v_supersedes_id UUID;
  v_doc_id UUID;
  v_entries JSONB := COALESCE(p_payload->'entries', '[]'::jsonb);
  v_checks JSONB := COALESCE(p_payload->'plausibility_checks', '[]'::jsonb);
  v_parse_status TEXT := COALESCE(NULLIF(btrim(p_payload->>'parse_status'), ''), 'parsed');
  v_doc_status TEXT;
  v_entry JSONB;
  v_cc JSONB;
  v_has_mismatch BOOLEAN := false;
  v_inserted_entries INT := 0;
  v_datum DATE := NULL;
BEGIN
  IF v_sha !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'INVALID_SHA256: Ungueltiger SHA-256-Hash.' USING ERRCODE = '22023';
  END IF;
  IF v_wettbewerb NOT IN ('smm', 'sgm', 'grenzland', 'andere') THEN
    RAISE EXCEPTION 'INVALID_COMPETITION: "%" ist nicht erlaubt.', v_wettbewerb USING ERRCODE = '22023';
  END IF;
  IF v_kategorie NOT IN ('elite', 'u21', 'auflage', 'alle') THEN
    v_kategorie := 'elite';
  END IF;
  IF v_year IS NULL OR v_year < 2000 OR v_year > 2100 THEN
    RAISE EXCEPTION 'INVALID_SEASON_YEAR: Ungueltiges Saisonjahr.' USING ERRCODE = '22023';
  END IF;
  IF v_storage_path = '' OR POSITION('..' IN v_storage_path) > 0 OR LEFT(v_storage_path, 1) = '/' THEN
    RAISE EXCEPTION 'INVALID_STORAGE_PATH: Ungueltiger Storage-Pfad.' USING ERRCODE = '22023';
  END IF;
  IF v_file_size IS NULL OR v_file_size <= 0 OR v_file_size > 15728640 THEN
    RAISE EXCEPTION 'INVALID_FILE_SIZE: Dateigroesse ausserhalb 1..15 MiB.' USING ERRCODE = '22023';
  END IF;

  -- Pruefen ob Objekt wirklich im Bucket jm-ranglisten existiert
  IF NOT EXISTS (
    SELECT 1 FROM storage.objects o
    WHERE o.bucket_id = 'jm-ranglisten'
      AND o.name = v_storage_path
  ) THEN
    RAISE EXCEPTION 'STORAGE_OBJECT_MISSING: Datei "%" wurde im Bucket jm-ranglisten nicht gefunden.', v_storage_path
      USING ERRCODE = 'P0002';
  END IF;

  IF NULLIF(btrim(COALESCE(p_payload->>'datum', '')), '') IS NOT NULL THEN
    BEGIN
      v_datum := (p_payload->>'datum')::DATE;
    EXCEPTION WHEN OTHERS THEN
      v_datum := NULL;
    END;
  END IF;

  -- Advisory Lock gegen Race Conditions bei identischem PDF
  PERFORM pg_advisory_xact_lock(hashtext('official_ranking_sha256_' || v_sha));

  SELECT id, status, revision_no, dokument_titel
    INTO v_existing
    FROM public.official_ranking_documents
   WHERE source_sha256 = v_sha
     AND status IN ('draft', 'needs_review', 'approved', 'superseded')
   LIMIT 1;

  IF FOUND THEN
    RETURN jsonb_build_object(
      'success', true,
      'duplicate', true,
      'document_id', v_existing.id,
      'status', v_existing.status,
      'revision_no', v_existing.revision_no,
      'dokument_titel', v_existing.dokument_titel
    );
  END IF;

  -- Revisionsnummer atomar vergeben
  PERFORM pg_advisory_xact_lock(
    hashtext(format('official_ranking_rev_%s_%s_%s_%s_%s', v_wettbewerb, v_disziplin, v_kategorie, v_year, v_round_code))
  );

  SELECT COALESCE(MAX(revision_no), 0) + 1
    INTO v_next_rev
    FROM public.official_ranking_documents
   WHERE wettbewerb = v_wettbewerb
     AND disziplin = v_disziplin
     AND kategorie = v_kategorie
     AND saison_jahr = v_year
     AND round_code = v_round_code;

  SELECT id INTO v_supersedes_id
    FROM public.official_ranking_documents
   WHERE wettbewerb = v_wettbewerb
     AND disziplin = v_disziplin
     AND kategorie = v_kategorie
     AND saison_jahr = v_year
     AND round_code = v_round_code
     AND status IN ('approved', 'draft', 'needs_review', 'superseded')
   ORDER BY is_current_published DESC, revision_no DESC
   LIMIT 1;

  v_doc_status := CASE
    WHEN v_parse_status IN ('needs_review', 'no_muhen_found', 'failed') THEN 'needs_review'
    WHEN jsonb_typeof(v_checks) = 'array' AND EXISTS (
      SELECT 1 FROM jsonb_array_elements(v_checks) c
      WHERE c->>'severity' IN ('warning', 'error')
    ) THEN 'needs_review'
    ELSE 'draft'
  END;

  INSERT INTO public.official_ranking_documents (
    sync_run_id, ingest_source, wettbewerb, disziplin, kategorie, saison_jahr,
    round_code, runde, revision_no, supersedes_document_id,
    dokument_titel, original_filename, sanitized_filename, file_size_bytes, source_sha256,
    source_url, source_etag, source_last_modified, source_version_label, quelle_uebersichts_url,
    datum, stand, storage_bucket, storage_path,
    extraction_mode, parse_status, plausibility_checks, extra_meta, status
  ) VALUES (
    NULLIF(btrim(COALESCE(p_payload->>'sync_run_id', '')), '')::UUID,
    v_ingest_source,
    v_wettbewerb,
    v_disziplin,
    v_kategorie,
    v_year,
    v_round_code,
    v_runde,
    v_next_rev,
    v_supersedes_id,
    COALESCE(NULLIF(btrim(p_payload->>'dokument_titel'), ''), p_payload->>'sanitized_filename', 'SSV-Rangliste'),
    COALESCE(NULLIF(btrim(p_payload->>'original_filename'), ''), 'rangliste.pdf'),
    COALESCE(NULLIF(btrim(p_payload->>'sanitized_filename'), ''), 'rangliste.pdf'),
    v_file_size,
    v_sha,
    NULLIF(btrim(COALESCE(p_payload->>'source_url', '')), ''),
    NULLIF(btrim(COALESCE(p_payload->>'source_etag', '')), ''),
    NULLIF(btrim(COALESCE(p_payload->>'source_last_modified', '')), ''),
    NULLIF(btrim(COALESCE(p_payload->>'source_version_label', '')), ''),
    NULLIF(btrim(COALESCE(p_payload->>'quelle_uebersichts_url', '')), ''),
    v_datum,
    NULLIF(btrim(COALESCE(p_payload->>'stand', '')), ''),
    'jm-ranglisten',
    v_storage_path,
    COALESCE(NULLIF(btrim(p_payload->>'extraction_mode'), ''), 'deterministic_pdfjs'),
    v_parse_status,
    v_checks,
    COALESCE(p_payload->'extra_meta', '{}'::jsonb),
    v_doc_status
  )
  RETURNING id INTO v_doc_id;

  -- Eintraege einfuegen & Cross-Check gegen public.contest_results berechnen
  IF jsonb_typeof(v_entries) = 'array' THEN
    FOR v_entry IN SELECT value FROM jsonb_array_elements(v_entries) LOOP
      v_cc := public._compute_official_ranking_crosscheck(
        v_wettbewerb,
        v_kategorie,
        v_year,
        v_runde,
        NULLIF(btrim(COALESCE(v_entry->>'mannschaft', '')), ''),
        NULLIF(btrim(COALESCE(v_entry->>'runden_punkte', '')), '')::NUMERIC
      );

      IF v_cc->>'status' = 'mismatch' THEN
        v_has_mismatch := true;
        v_checks := v_checks || jsonb_build_array(jsonb_build_object(
          'code', 'INTERNAL_CROSSCHECK_MISMATCH',
          'severity', 'warning',
          'mannschaft', v_entry->>'mannschaft',
          'message', format(
            'Abweichung zu internen Resultaten für %s (Runde %s): offiziell %s vs. intern %s (Diff %s).',
            v_entry->>'mannschaft',
            v_runde,
            v_cc->>'official_round_points',
            v_cc->>'internal_sum',
            v_cc->>'diff'
          )
        ));
      END IF;

      INSERT INTO public.official_ranking_entries (
        document_id, verein, mannschaft, verband, liga_gruppe,
        disziplin, kategorie, saison_jahr, runde, round_code,
        datum, stand, rang, ist_geteilter_rang, wertungstyp,
        punkte, runden_punkte, gegner, gegner_punkte, match_punkte,
        innenzehen, qualifikation_flag, auszeichnung_flag,
        seiten_referenz, rohtext_zeile, internal_crosscheck, extra_meta
      ) VALUES (
        v_doc_id,
        COALESCE(NULLIF(btrim(v_entry->>'verein'), ''), 'Sportschützen Muhen'),
        COALESCE(NULLIF(btrim(v_entry->>'mannschaft'), ''), 'Muhen'),
        NULLIF(btrim(COALESCE(v_entry->>'verband', '')), ''),
        NULLIF(btrim(COALESCE(v_entry->>'liga_gruppe', '')), ''),
        v_disziplin,
        v_kategorie,
        v_year,
        v_runde,
        v_round_code,
        v_datum,
        NULLIF(btrim(COALESCE(p_payload->>'stand', '')), ''),
        NULLIF(btrim(COALESCE(v_entry->>'rang', '')), '')::INT,
        COALESCE((v_entry->>'ist_geteilter_rang')::BOOLEAN, false),
        COALESCE(NULLIF(btrim(v_entry->>'wertungstyp'), ''), 'kumuliert_gesamt'),
        NULLIF(btrim(COALESCE(v_entry->>'punkte', '')), '')::NUMERIC,
        NULLIF(btrim(COALESCE(v_entry->>'runden_punkte', '')), '')::NUMERIC,
        NULLIF(btrim(COALESCE(v_entry->>'gegner', '')), ''),
        NULLIF(btrim(COALESCE(v_entry->>'gegner_punkte', '')), '')::NUMERIC,
        NULLIF(btrim(COALESCE(v_entry->>'match_punkte', '')), '')::NUMERIC,
        NULLIF(btrim(COALESCE(v_entry->>'innenzehen', '')), '')::INT,
        NULLIF(btrim(COALESCE(v_entry->>'qualifikation_flag', '')), ''),
        NULLIF(btrim(COALESCE(v_entry->>'auszeichnung_flag', '')), ''),
        NULLIF(btrim(COALESCE(v_entry->>'seiten_referenz', '')), '')::INT,
        NULLIF(left(COALESCE(v_entry->>'rohtext_zeile', ''), 400), ''),
        v_cc,
        COALESCE(v_entry->'extra_meta', '{}'::jsonb)
      )
      ON CONFLICT (document_id, mannschaft, wertungstyp) DO NOTHING;

      v_inserted_entries := v_inserted_entries + 1;
    END LOOP;
  END IF;

  IF v_has_mismatch THEN
    v_doc_status := 'needs_review';
    UPDATE public.official_ranking_documents
       SET status = 'needs_review',
           plausibility_checks = v_checks,
           updated_at = now()
     WHERE id = v_doc_id;
  END IF;

  INSERT INTO public.official_ranking_audit_logs (
    document_id, action, old_status, new_status, details, actor_uid, actor_email
  ) VALUES (
    v_doc_id,
    CASE WHEN v_ingest_source = 'manual_upload' THEN 'MANUAL_UPLOADED' ELSE 'SYNC_INGESTED' END,
    NULL,
    v_doc_status,
    jsonb_build_object(
      'wettbewerb', v_wettbewerb,
      'kategorie', v_kategorie,
      'saison_jahr', v_year,
      'round_code', v_round_code,
      'revision_no', v_next_rev,
      'source_sha256', v_sha,
      'entries_count', v_inserted_entries,
      'has_crosscheck_mismatch', v_has_mismatch
    ),
    p_actor_uid,
    p_actor_email
  );

  RETURN jsonb_build_object(
    'success', true,
    'duplicate', false,
    'document_id', v_doc_id,
    'status', v_doc_status,
    'revision_no', v_next_rev,
    'entries_count', v_inserted_entries,
    'has_crosscheck_mismatch', v_has_mismatch
  );
END;
$$;

ALTER FUNCTION public._insert_official_ranking_document_internal(JSONB, UUID, TEXT) OWNER TO postgres;
REVOKE ALL ON FUNCTION public._insert_official_ranking_document_internal(JSONB, UUID, TEXT) FROM PUBLIC, anon, authenticated, service_role;

-- ==============================================================================
-- 6. SERVICE-ROLE SYNC-RPCs
-- ==============================================================================

CREATE OR REPLACE FUNCTION public.acquire_ssv_sync_lock(
  p_trigger TEXT,
  p_actor_uid UUID DEFAULT NULL,
  p_actor_email TEXT DEFAULT NULL,
  p_target_year INTEGER DEFAULT NULL,
  p_competitions TEXT[] DEFAULT ARRAY['smm', 'sgm']::TEXT[],
  p_ttl_seconds INTEGER DEFAULT 240
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_ttl INT := GREATEST(30, LEAST(COALESCE(p_ttl_seconds, 240), 600));
  v_active RECORD;
  v_run public.official_ranking_sync_runs;
BEGIN
  IF p_trigger NOT IN ('cron', 'manual_ui', 'manual_upload') THEN
    RAISE EXCEPTION 'INVALID_TRIGGER: "%" ist nicht erlaubt.', COALESCE(p_trigger, '<NULL>')
      USING ERRCODE = '22023';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('official_ranking_sync_runs_lease_lock'));

  SELECT id, lease_expires_at INTO v_active
    FROM public.official_ranking_sync_runs
   WHERE status = 'running'
   LIMIT 1;

  IF FOUND THEN
    IF v_active.lease_expires_at > now() THEN
      RETURN jsonb_build_object(
        'acquired', false,
        'code', 'SYNC_ALREADY_RUNNING',
        'active_run_id', v_active.id,
        'lease_expires_at', v_active.lease_expires_at
      );
    ELSE
      UPDATE public.official_ranking_sync_runs
         SET status = 'error',
             error_message = 'LEASE_EXPIRED_NO_HEARTBEAT',
             finished_at = now()
       WHERE id = v_active.id
         AND status = 'running';
    END IF;
  END IF;

  INSERT INTO public.official_ranking_sync_runs (
    trigger_source, triggered_by_uid, triggered_by_email,
    target_year, competitions, status, last_heartbeat_at, lease_expires_at
  ) VALUES (
    p_trigger, p_actor_uid, p_actor_email,
    p_target_year, COALESCE(p_competitions, ARRAY['smm', 'sgm']::TEXT[]),
    'running', now(), now() + make_interval(secs => v_ttl)
  )
  RETURNING * INTO v_run;

  RETURN jsonb_build_object(
    'acquired', true,
    'run_id', v_run.id,
    'lease_token', v_run.lease_token,
    'lease_expires_at', v_run.lease_expires_at
  );
END;
$$;

ALTER FUNCTION public.acquire_ssv_sync_lock(TEXT, UUID, TEXT, INTEGER, TEXT[], INTEGER) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.acquire_ssv_sync_lock(TEXT, UUID, TEXT, INTEGER, TEXT[], INTEGER) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.acquire_ssv_sync_lock(TEXT, UUID, TEXT, INTEGER, TEXT[], INTEGER) TO service_role;

CREATE OR REPLACE FUNCTION public.heartbeat_ssv_sync_lock(
  p_run_id UUID,
  p_lease_token UUID,
  p_extend_seconds INTEGER DEFAULT 240
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_ext INT := GREATEST(30, LEAST(COALESCE(p_extend_seconds, 240), 600));
  v_new_exp TIMESTAMPTZ;
BEGIN
  UPDATE public.official_ranking_sync_runs
     SET last_heartbeat_at = now(),
         lease_expires_at = now() + make_interval(secs => v_ext)
   WHERE id = p_run_id
     AND lease_token = p_lease_token
     AND status = 'running'
  RETURNING lease_expires_at INTO v_new_exp;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('renewed', false, 'code', 'LEASE_LOST');
  END IF;
  RETURN jsonb_build_object('renewed', true, 'lease_expires_at', v_new_exp);
END;
$$;

ALTER FUNCTION public.heartbeat_ssv_sync_lock(UUID, UUID, INTEGER) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.heartbeat_ssv_sync_lock(UUID, UUID, INTEGER) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.heartbeat_ssv_sync_lock(UUID, UUID, INTEGER) TO service_role;

CREATE OR REPLACE FUNCTION public.finish_ssv_sync_lock(
  p_run_id UUID,
  p_lease_token UUID,
  p_status TEXT,
  p_counters JSONB DEFAULT '{}'::jsonb,
  p_error TEXT DEFAULT NULL
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_rows INT;
BEGIN
  IF p_status NOT IN ('success', 'partial_error', 'error') THEN
    RAISE EXCEPTION 'INVALID_SYNC_STATUS: "%" ist nicht erlaubt.', COALESCE(p_status, '<NULL>')
      USING ERRCODE = '22023';
  END IF;

  UPDATE public.official_ranking_sync_runs
     SET status = p_status,
         discovered_links = COALESCE((p_counters->>'discovered_links')::INT, discovered_links),
         skipped_unchanged = COALESCE((p_counters->>'skipped_unchanged')::INT, skipped_unchanged),
         new_documents = COALESCE((p_counters->>'new_documents')::INT, new_documents),
         duplicate_documents = COALESCE((p_counters->>'duplicate_documents')::INT, duplicate_documents),
         failed_documents = COALESCE((p_counters->>'failed_documents')::INT, failed_documents),
         notifications_sent = COALESCE((p_counters->>'notifications_sent')::INT, notifications_sent),
         notifications_failed = COALESCE((p_counters->>'notifications_failed')::INT, notifications_failed),
         error_message = NULLIF(left(COALESCE(p_error, ''), 1000), ''),
         finished_at = now()
   WHERE id = p_run_id
     AND lease_token = p_lease_token
     AND status = 'running';

  GET DIAGNOSTICS v_rows = ROW_COUNT;
  RETURN v_rows = 1;
END;
$$;

ALTER FUNCTION public.finish_ssv_sync_lock(UUID, UUID, TEXT, JSONB, TEXT) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.finish_ssv_sync_lock(UUID, UUID, TEXT, JSONB, TEXT) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.finish_ssv_sync_lock(UUID, UUID, TEXT, JSONB, TEXT) TO service_role;

CREATE OR REPLACE FUNCTION public.ingest_official_ranking_document(
  p_payload JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'storage', 'pg_temp'
AS $$
BEGIN
  RETURN public._insert_official_ranking_document_internal(
    p_payload,
    NULLIF(btrim(COALESCE(p_payload->>'actor_uid', '')), '')::UUID,
    COALESCE(NULLIF(btrim(p_payload->>'actor_email'), ''), 'system:sync-ssv-rankings')
  );
END;
$$;

ALTER FUNCTION public.ingest_official_ranking_document(JSONB) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.ingest_official_ranking_document(JSONB) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.ingest_official_ranking_document(JSONB) TO service_role;

-- ==============================================================================
-- 7. AUTHENTICATED VORSTANDS-/ADMIN-RPCs
-- ==============================================================================

CREATE OR REPLACE FUNCTION public.create_manual_official_ranking_draft(
  p_payload JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth', 'storage', 'pg_temp'
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_email TEXT;
BEGIN
  IF v_uid IS NULL OR public.is_deactivated_admin(v_uid) THEN
    RAISE EXCEPTION 'Authentifizierung erforderlich.' USING ERRCODE = '42501';
  END IF;
  IF NOT (auth.has_role('admin'::public.app_role) OR public.rbac_allows(ARRAY['resultate.manage'])) THEN
    RAISE EXCEPTION 'Keine Berechtigung (resultate.manage erforderlich).' USING ERRCODE = '42501';
  END IF;

  v_email := COALESCE(
    NULLIF(current_setting('request.jwt.claims', true), '')::jsonb->>'email',
    (SELECT u.email FROM auth.users u WHERE u.id = v_uid),
    session_user
  );

  RETURN public._insert_official_ranking_document_internal(
    jsonb_set(p_payload, '{ingest_source}', '"manual_upload"'::jsonb, true),
    v_uid,
    v_email
  );
END;
$$;

ALTER FUNCTION public.create_manual_official_ranking_draft(JSONB) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.create_manual_official_ranking_draft(JSONB) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.create_manual_official_ranking_draft(JSONB) TO authenticated;

CREATE OR REPLACE FUNCTION public.update_official_ranking_draft(
  p_document_id UUID,
  p_entries JSONB,
  p_meta_patch JSONB DEFAULT '{}'::jsonb,
  p_review_note TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth', 'pg_temp'
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_email TEXT;
  v_doc public.official_ranking_documents;
  v_entry JSONB;
  v_cc JSONB;
  v_new_title TEXT;
  v_new_stand TEXT;
  v_new_kategorie TEXT;
  v_new_round_code TEXT;
  v_new_runde INT;
  v_new_datum DATE;
  v_new_url TEXT;
BEGIN
  IF v_uid IS NULL OR public.is_deactivated_admin(v_uid) THEN
    RAISE EXCEPTION 'Authentifizierung erforderlich.' USING ERRCODE = '42501';
  END IF;
  IF NOT (auth.has_role('admin'::public.app_role) OR public.rbac_allows(ARRAY['resultate.manage'])) THEN
    RAISE EXCEPTION 'Keine Berechtigung (resultate.manage erforderlich).' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_doc
    FROM public.official_ranking_documents
   WHERE id = p_document_id
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'DOCUMENT_NOT_FOUND: Dokument "%" nicht gefunden.', p_document_id USING ERRCODE = 'P0002';
  END IF;
  IF v_doc.status NOT IN ('draft', 'needs_review') THEN
    RAISE EXCEPTION 'INVALID_DOCUMENT_STATUS: Bearbeitung im Status "%" ist nicht erlaubt.', v_doc.status USING ERRCODE = '22023';
  END IF;

  v_new_title := COALESCE(NULLIF(btrim(COALESCE(p_meta_patch->>'dokument_titel', '')), ''), v_doc.dokument_titel);
  v_new_stand := COALESCE(NULLIF(btrim(COALESCE(p_meta_patch->>'stand', '')), ''), v_doc.stand);
  v_new_kategorie := COALESCE(NULLIF(lower(btrim(COALESCE(p_meta_patch->>'kategorie', ''))), ''), v_doc.kategorie);
  IF v_new_kategorie NOT IN ('elite', 'u21', 'auflage', 'alle') THEN
    v_new_kategorie := v_doc.kategorie;
  END IF;
  v_new_round_code := COALESCE(NULLIF(lower(btrim(COALESCE(p_meta_patch->>'round_code', ''))), ''), v_doc.round_code);
  v_new_runde := CASE
    WHEN p_meta_patch ? 'runde' AND NULLIF(btrim(COALESCE(p_meta_patch->>'runde', '')), '') IS NOT NULL
      THEN (p_meta_patch->>'runde')::INT
    WHEN p_meta_patch ? 'runde'
      THEN NULL
    ELSE v_doc.runde
  END;
  v_new_datum := CASE
    WHEN p_meta_patch ? 'datum' AND NULLIF(btrim(COALESCE(p_meta_patch->>'datum', '')), '') IS NOT NULL
      THEN (p_meta_patch->>'datum')::DATE
    ELSE v_doc.datum
  END;
  v_new_url := CASE
    WHEN p_meta_patch ? 'quelle_uebersichts_url'
      THEN NULLIF(btrim(COALESCE(p_meta_patch->>'quelle_uebersichts_url', '')), '')
    ELSE v_doc.quelle_uebersichts_url
  END;

  UPDATE public.official_ranking_documents
     SET dokument_titel = v_new_title,
         stand = v_new_stand,
         kategorie = v_new_kategorie,
         round_code = v_new_round_code,
         runde = v_new_runde,
         datum = v_new_datum,
         quelle_uebersichts_url = v_new_url,
         review_note = COALESCE(NULLIF(btrim(COALESCE(p_review_note, '')), ''), review_note),
         updated_at = now()
   WHERE id = v_doc.id
   RETURNING * INTO v_doc;

  IF p_entries IS NOT NULL AND jsonb_typeof(p_entries) = 'array' THEN
    DELETE FROM public.official_ranking_entries WHERE document_id = v_doc.id;
    FOR v_entry IN SELECT value FROM jsonb_array_elements(p_entries) LOOP
      v_cc := public._compute_official_ranking_crosscheck(
        v_doc.wettbewerb,
        v_doc.kategorie,
        v_doc.saison_jahr,
        v_doc.runde,
        NULLIF(btrim(COALESCE(v_entry->>'mannschaft', '')), ''),
        NULLIF(btrim(COALESCE(v_entry->>'runden_punkte', '')), '')::NUMERIC
      );
      INSERT INTO public.official_ranking_entries (
        document_id, verein, mannschaft, verband, liga_gruppe,
        disziplin, kategorie, saison_jahr, runde, round_code,
        datum, stand, rang, ist_geteilter_rang, wertungstyp,
        punkte, runden_punkte, gegner, gegner_punkte, match_punkte,
        innenzehen, qualifikation_flag, auszeichnung_flag,
        seiten_referenz, rohtext_zeile, internal_crosscheck, extra_meta
      ) VALUES (
        v_doc.id,
        COALESCE(NULLIF(btrim(v_entry->>'verein'), ''), 'Sportschützen Muhen'),
        COALESCE(NULLIF(btrim(v_entry->>'mannschaft'), ''), 'Muhen'),
        NULLIF(btrim(COALESCE(v_entry->>'verband', '')), ''),
        NULLIF(btrim(COALESCE(v_entry->>'liga_gruppe', '')), ''),
        v_doc.disziplin,
        v_doc.kategorie,
        v_doc.saison_jahr,
        v_doc.runde,
        v_doc.round_code,
        v_doc.datum,
        v_doc.stand,
        NULLIF(btrim(COALESCE(v_entry->>'rang', '')), '')::INT,
        COALESCE((v_entry->>'ist_geteilter_rang')::BOOLEAN, false),
        COALESCE(NULLIF(btrim(v_entry->>'wertungstyp'), ''), 'kumuliert_gesamt'),
        NULLIF(btrim(COALESCE(v_entry->>'punkte', '')), '')::NUMERIC,
        NULLIF(btrim(COALESCE(v_entry->>'runden_punkte', '')), '')::NUMERIC,
        NULLIF(btrim(COALESCE(v_entry->>'gegner', '')), ''),
        NULLIF(btrim(COALESCE(v_entry->>'gegner_punkte', '')), '')::NUMERIC,
        NULLIF(btrim(COALESCE(v_entry->>'match_punkte', '')), '')::NUMERIC,
        NULLIF(btrim(COALESCE(v_entry->>'innenzehen', '')), '')::INT,
        NULLIF(btrim(COALESCE(v_entry->>'qualifikation_flag', '')), ''),
        NULLIF(btrim(COALESCE(v_entry->>'auszeichnung_flag', '')), ''),
        NULLIF(btrim(COALESCE(v_entry->>'seiten_referenz', '')), '')::INT,
        NULLIF(left(COALESCE(v_entry->>'rohtext_zeile', ''), 400), ''),
        v_cc,
        COALESCE(v_entry->'extra_meta', '{}'::jsonb)
      )
      ON CONFLICT (document_id, mannschaft, wertungstyp) DO UPDATE SET
        verein = EXCLUDED.verein,
        verband = EXCLUDED.verband,
        liga_gruppe = EXCLUDED.liga_gruppe,
        rang = EXCLUDED.rang,
        ist_geteilter_rang = EXCLUDED.ist_geteilter_rang,
        punkte = EXCLUDED.punkte,
        runden_punkte = EXCLUDED.runden_punkte,
        gegner = EXCLUDED.gegner,
        gegner_punkte = EXCLUDED.gegner_punkte,
        match_punkte = EXCLUDED.match_punkte,
        innenzehen = EXCLUDED.innenzehen,
        qualifikation_flag = EXCLUDED.qualifikation_flag,
        auszeichnung_flag = EXCLUDED.auszeichnung_flag,
        internal_crosscheck = EXCLUDED.internal_crosscheck,
        extra_meta = EXCLUDED.extra_meta;
    END LOOP;
  END IF;

  v_email := COALESCE(
    NULLIF(current_setting('request.jwt.claims', true), '')::jsonb->>'email',
    (SELECT u.email FROM auth.users u WHERE u.id = v_uid),
    session_user
  );

  INSERT INTO public.official_ranking_audit_logs (
    document_id, action, old_status, new_status, details, actor_uid, actor_email
  ) VALUES (
    v_doc.id, 'DRAFT_EDITED', v_doc.status, v_doc.status,
    jsonb_build_object('note', NULLIF(btrim(COALESCE(p_review_note, '')), '')),
    v_uid, v_email
  );

  RETURN jsonb_build_object('success', true, 'document_id', v_doc.id);
END;
$$;

ALTER FUNCTION public.update_official_ranking_draft(UUID, JSONB, JSONB, TEXT) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.update_official_ranking_draft(UUID, JSONB, JSONB, TEXT) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.update_official_ranking_draft(UUID, JSONB, JSONB, TEXT) TO authenticated;

CREATE OR REPLACE FUNCTION public.approve_official_ranking_document(
  p_document_id UUID,
  p_entries_override JSONB DEFAULT NULL,
  p_review_note TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth', 'extensions', 'pg_temp'
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_email TEXT;
  v_doc public.official_ranking_documents;
  v_prev_status TEXT;
  v_share_res JSONB;
  v_share_code TEXT;
  v_superseded_ids UUID[];
BEGIN
  IF v_uid IS NULL OR public.is_deactivated_admin(v_uid) THEN
    RAISE EXCEPTION 'Authentifizierung erforderlich.' USING ERRCODE = '42501';
  END IF;
  IF NOT (auth.has_role('admin'::public.app_role) OR public.rbac_allows(ARRAY['resultate.manage'])) THEN
    RAISE EXCEPTION 'Keine Berechtigung (resultate.manage erforderlich).' USING ERRCODE = '42501';
  END IF;

  IF p_entries_override IS NOT NULL AND jsonb_typeof(p_entries_override) = 'array' THEN
    PERFORM public.update_official_ranking_draft(p_document_id, p_entries_override, '{}'::jsonb, p_review_note);
  END IF;

  SELECT * INTO v_doc
    FROM public.official_ranking_documents
   WHERE id = p_document_id
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'DOCUMENT_NOT_FOUND: Dokument "%" nicht gefunden.', p_document_id USING ERRCODE = 'P0002';
  END IF;
  IF v_doc.status NOT IN ('draft', 'needs_review') THEN
    RAISE EXCEPTION 'INVALID_DOCUMENT_STATUS: Freigabe im Status "%" nicht erlaubt.', v_doc.status USING ERRCODE = '22023';
  END IF;

  v_prev_status := v_doc.status;
  v_email := COALESCE(
    NULLIF(current_setting('request.jwt.claims', true), '')::jsonb->>'email',
    (SELECT u.email FROM auth.users u WHERE u.id = v_uid),
    session_user
  );

  -- Vorherige veroeffentlichte Revision derselben Runde atomar ersetzen
  SELECT array_agg(id) INTO v_superseded_ids
    FROM public.official_ranking_documents
   WHERE wettbewerb = v_doc.wettbewerb
     AND disziplin = v_doc.disziplin
     AND kategorie = v_doc.kategorie
     AND saison_jahr = v_doc.saison_jahr
     AND round_code = v_doc.round_code
     AND is_current_published = true
     AND id <> v_doc.id;

  IF v_superseded_ids IS NOT NULL AND array_length(v_superseded_ids, 1) > 0 THEN
    UPDATE public.official_ranking_documents
       SET status = 'superseded',
           is_current_published = false,
           updated_at = now()
     WHERE id = ANY(v_superseded_ids);

    INSERT INTO public.official_ranking_audit_logs (
      document_id, action, old_status, new_status, details, actor_uid, actor_email
    )
    SELECT s_id, 'SUPERSEDED', 'approved', 'superseded',
           jsonb_build_object('superseded_by', v_doc.id, 'new_revision_no', v_doc.revision_no),
           v_uid, v_email
      FROM unnest(v_superseded_ids) AS s_id;
  END IF;

  -- 365-Tage doc-share Kurzlink erstellen/wiederverwenden
  v_share_res := public.create_or_get_document_share_link(
    v_doc.storage_bucket,
    v_doc.storage_path,
    v_doc.sanitized_filename,
    365
  );
  v_share_code := v_share_res->>'code';

  UPDATE public.official_ranking_documents
     SET status = 'approved',
         is_current_published = true,
         share_code = v_share_code,
         reviewed_by_uid = v_uid,
         reviewed_by_email = v_email,
         reviewed_at = now(),
         review_note = COALESCE(NULLIF(btrim(COALESCE(p_review_note, '')), ''), review_note),
         updated_at = now()
   WHERE id = v_doc.id;

  INSERT INTO public.official_ranking_audit_logs (
    document_id, action, old_status, new_status, details, actor_uid, actor_email
  ) VALUES (
    v_doc.id, 'APPROVED_PUBLISHED', v_prev_status, 'approved',
    jsonb_build_object(
      'share_code', v_share_code,
      'revision_no', v_doc.revision_no,
      'superseded_ids', COALESCE(v_superseded_ids, ARRAY[]::UUID[]),
      'note', NULLIF(btrim(COALESCE(p_review_note, '')), '')
    ),
    v_uid, v_email
  );

  RETURN jsonb_build_object(
    'success', true,
    'document_id', v_doc.id,
    'status', 'approved',
    'share_code', v_share_code,
    'share_url', CASE WHEN v_share_code IS NOT NULL THEN 'https://rangliste.sportschuetzen-muhen.ch/d/' || v_share_code ELSE NULL END
  );
END;
$$;

ALTER FUNCTION public.approve_official_ranking_document(UUID, JSONB, TEXT) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.approve_official_ranking_document(UUID, JSONB, TEXT) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.approve_official_ranking_document(UUID, JSONB, TEXT) TO authenticated;

CREATE OR REPLACE FUNCTION public.reject_official_ranking_document(
  p_document_id UUID,
  p_reason TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth', 'pg_temp'
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_email TEXT;
  v_doc public.official_ranking_documents;
  v_reason TEXT := btrim(COALESCE(p_reason, ''));
BEGIN
  IF v_uid IS NULL OR public.is_deactivated_admin(v_uid) THEN
    RAISE EXCEPTION 'Authentifizierung erforderlich.' USING ERRCODE = '42501';
  END IF;
  IF NOT (auth.has_role('admin'::public.app_role) OR public.rbac_allows(ARRAY['resultate.manage'])) THEN
    RAISE EXCEPTION 'Keine Berechtigung (resultate.manage erforderlich).' USING ERRCODE = '42501';
  END IF;
  IF length(v_reason) < 3 THEN
    RAISE EXCEPTION 'INVALID_REASON: Bitte gib eine Begründung (mind. 3 Zeichen) an.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_doc
    FROM public.official_ranking_documents
   WHERE id = p_document_id
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'DOCUMENT_NOT_FOUND: Dokument "%" nicht gefunden.', p_document_id USING ERRCODE = 'P0002';
  END IF;
  IF v_doc.status NOT IN ('draft', 'needs_review') THEN
    RAISE EXCEPTION 'INVALID_DOCUMENT_STATUS: Ablehnung im Status "%" nicht erlaubt.', v_doc.status USING ERRCODE = '22023';
  END IF;

  v_email := COALESCE(
    NULLIF(current_setting('request.jwt.claims', true), '')::jsonb->>'email',
    (SELECT u.email FROM auth.users u WHERE u.id = v_uid),
    session_user
  );

  UPDATE public.official_ranking_documents
     SET status = 'rejected',
         is_current_published = false,
         reviewed_by_uid = v_uid,
         reviewed_by_email = v_email,
         reviewed_at = now(),
         review_note = v_reason,
         updated_at = now()
   WHERE id = v_doc.id;

  INSERT INTO public.official_ranking_audit_logs (
    document_id, action, old_status, new_status, details, actor_uid, actor_email
  ) VALUES (
    v_doc.id, 'REJECTED', v_doc.status, 'rejected',
    jsonb_build_object('reason', v_reason),
    v_uid, v_email
  );

  RETURN jsonb_build_object('success', true, 'document_id', v_doc.id, 'status', 'rejected');
END;
$$;

ALTER FUNCTION public.reject_official_ranking_document(UUID, TEXT) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.reject_official_ranking_document(UUID, TEXT) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.reject_official_ranking_document(UUID, TEXT) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_official_ranking_sync_status()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'auth', 'cron', 'pg_temp'
AS $$
DECLARE
  v_job RECORD;
  v_last_run RECORD;
  v_open_count INT := 0;
  v_open_smm INT := 0;
  v_open_sgm INT := 0;
BEGIN
  IF NOT (
    auth.has_role('admin'::public.app_role)
    OR public.rbac_allows(ARRAY['resultate.view', 'resultate.manage', 'jahresmeisterschaft.view', 'jahresmeisterschaft.manage'])
  ) THEN
    RAISE EXCEPTION 'Keine Berechtigung.' USING ERRCODE = '42501';
  END IF;

  SELECT jobid, schedule, active INTO v_job
    FROM cron.job
   WHERE jobname = 'ssv-ranking-sync'
   LIMIT 1;

  SELECT started_at, finished_at, status, target_year, discovered_links, skipped_unchanged,
         new_documents, duplicate_documents, failed_documents, error_message
    INTO v_last_run
    FROM public.official_ranking_sync_runs
   ORDER BY started_at DESC
   LIMIT 1;

  SELECT
    COUNT(*)::INT,
    COUNT(*) FILTER (WHERE wettbewerb = 'smm')::INT,
    COUNT(*) FILTER (WHERE wettbewerb = 'sgm')::INT
  INTO v_open_count, v_open_smm, v_open_sgm
  FROM public.official_ranking_documents
  WHERE status IN ('draft', 'needs_review');

  RETURN jsonb_build_object(
    'job_exists', v_job.jobid IS NOT NULL,
    'cron_active', COALESCE(v_job.active, false),
    'cron_schedule', COALESCE(v_job.schedule, '35 7,13,19 * * *'),
    'open_count', v_open_count,
    'open_smm', v_open_smm,
    'open_sgm', v_open_sgm,
    'last_run', CASE WHEN v_last_run.started_at IS NOT NULL THEN jsonb_build_object(
      'started_at', v_last_run.started_at,
      'finished_at', v_last_run.finished_at,
      'status', v_last_run.status,
      'target_year', v_last_run.target_year,
      'discovered_links', v_last_run.discovered_links,
      'skipped_unchanged', v_last_run.skipped_unchanged,
      'new_documents', v_last_run.new_documents,
      'duplicate_documents', v_last_run.duplicate_documents,
      'failed_documents', v_last_run.failed_documents,
      'error_message', v_last_run.error_message
    ) ELSE NULL END
  );
END;
$$;

ALTER FUNCTION public.get_official_ranking_sync_status() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.get_official_ranking_sync_status() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_official_ranking_sync_status() TO authenticated;

COMMIT;

-- ==============================================================================
-- 8. pg_cron: 3x taeglich um 07:35, 13:35, 19:35 (entzerrt von :05 & :15)
-- ==============================================================================
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'ssv-ranking-sync') THEN
    PERFORM cron.unschedule('ssv-ranking-sync');
  END IF;

  PERFORM cron.schedule(
    'ssv-ranking-sync',
    '35 7,13,19 * * *',
    $cmd$
      SELECT net.http_post(
        url := 'http://kong:8000/functions/v1/sync-ssv-rankings',
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'x-cron-secret', (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'ssv_ranking_sync_cron_secret' LIMIT 1)
        ),
        body := '{"trigger":"cron"}'::jsonb,
        timeout_milliseconds := 150000
      );
    $cmd$
  );
END $$;

NOTIFY pgrst, 'reload schema';
