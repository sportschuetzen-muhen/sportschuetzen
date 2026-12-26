-- ==============================================================================
-- 20261226_phase1c_result_mail_inbox.sql
-- Migration B: Resultate-Mail-Inbox (Revision 2 — B-01 bis B-10 gehaertet)
--
-- Basis: Migration A (20261226_phase1b_hardened_version_guards_and_contest_rpc.sql)
--        bleibt vollstaendig unveraendert.
--
-- Kerngarantien:
--   B-01: Keinerlei direkte Schreibrechte (INSERT/UPDATE/DELETE/TRUNCATE) auf
--         result_mail_* fuer PUBLIC, anon, authenticated ODER service_role.
--         Mutationen laufen ausschliesslich ueber eng geschnittene RPCs.
--   B-02: Expliziter REVOKE ALL ... FROM PUBLIC, anon, authenticated, service_role
--         auf JEDER Funktion, gefolgt vom minimalen Ziel-GRANT EXECUTE.
--   B-03: Eigener Zwischenstatus 'uploading' + CHECK-Constraints + Server-Verify
--         gegen storage.objects; Freigabe erst nach bestaetigtem Upload.
--   B-04: Deterministischer Pfad v1/<year>/<inbox_id>/<sha16>.<ext>, Stale-Recovery,
--         Wiederanlauf pro (message_id, attachment_index) & Orphan-Cleanup.
--   B-05: Pflicht-Versionsparameter je Wettkampftyp (22023 MISSING_EXPECTED_VERSION).
--   B-06: Scan-Lease mit lease_token, Heartbeat & Eigentuemer-gebundenem Finish.
--   B-07: reject_result_mail_inbox() strikt auf ('pending', 'needs_review') begrenzt.
--   B-08: Pre-Check vor Bucket-Anlage + relationale SELECT-only Storage-Policy.
-- ==============================================================================

BEGIN;

-- ==============================================================================
-- 1. TABELLEN & INDIZES
-- ==============================================================================

-- 1.1 public.result_mail_scan_runs (Lease mit Eigentuemerschaft & Heartbeat — B-06)
CREATE TABLE IF NOT EXISTS public.result_mail_scan_runs (
  id                         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lease_token                UUID NOT NULL DEFAULT gen_random_uuid(),
  trigger_source             TEXT NOT NULL CHECK (trigger_source IN ('cron', 'manual_ui')),
  triggered_by_uid           UUID,
  triggered_by_email         TEXT,
  status                     TEXT NOT NULL DEFAULT 'running'
                             CHECK (status IN ('running', 'success', 'partial_error', 'error')),
  lookback_since             DATE,
  scanned_messages           INTEGER NOT NULL DEFAULT 0,
  matched_messages           INTEGER NOT NULL DEFAULT 0,
  recovered_uploads          INTEGER NOT NULL DEFAULT 0,
  cleaned_orphans            INTEGER NOT NULL DEFAULT 0,
  new_inbox_items            INTEGER NOT NULL DEFAULT 0,
  duplicate_items            INTEGER NOT NULL DEFAULT 0,
  rejected_attachments       INTEGER NOT NULL DEFAULT 0,
  notifications_sent         INTEGER NOT NULL DEFAULT 0,
  notifications_failed       INTEGER NOT NULL DEFAULT 0,
  error_message              TEXT,
  started_at                 TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_heartbeat_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  lease_expires_at           TIMESTAMPTZ NOT NULL,
  finished_at                TIMESTAMPTZ
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_result_mail_scan_runs_single_running
  ON public.result_mail_scan_runs ((1))
  WHERE status = 'running';

CREATE INDEX IF NOT EXISTS idx_result_mail_scan_runs_started
  ON public.result_mail_scan_runs (started_at DESC);

CREATE INDEX IF NOT EXISTS idx_result_mail_scan_runs_last_success
  ON public.result_mail_scan_runs (finished_at DESC)
  WHERE status IN ('success', 'partial_error');

-- 1.2 public.result_mail_messages (Technische IMAP-Identitaet — T26)
CREATE TABLE IF NOT EXISTS public.result_mail_messages (
  id                         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  scan_run_id                UUID REFERENCES public.result_mail_scan_runs(id) ON DELETE SET NULL,
  imap_folder                TEXT NOT NULL,
  imap_uid_validity          TEXT NOT NULL,
  imap_uid                   TEXT NOT NULL,
  rfc_message_id             TEXT, -- bewusst NICHT UNIQUE (T26)
  mail_from                  TEXT NOT NULL DEFAULT '',
  mail_from_address          TEXT NOT NULL DEFAULT '',
  mail_subject               TEXT NOT NULL DEFAULT '',
  mail_date                  TIMESTAMPTZ,
  body_excerpt               TEXT,
  auth_verification          JSONB NOT NULL DEFAULT '{}'::jsonb,
  attachment_count           INTEGER NOT NULL DEFAULT 0,
  ingest_status              TEXT NOT NULL DEFAULT 'ingested'
                             CHECK (ingest_status IN ('ingested', 'ignored_no_attachments', 'ignored_oversize', 'parse_error')),
  notification_status        TEXT NOT NULL DEFAULT 'pending'
                             CHECK (notification_status IN ('pending', 'sent', 'partial_failed', 'failed', 'skipped_no_recipients', 'not_applicable')),
  notification_sent_at       TIMESTAMPTZ,
  notification_error         TEXT,
  notification_meta          JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at                 TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at                 TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_result_mail_messages_imap_identity
    UNIQUE (imap_folder, imap_uid_validity, imap_uid)
);

CREATE INDEX IF NOT EXISTS idx_result_mail_messages_rfc_id
  ON public.result_mail_messages (rfc_message_id)
  WHERE rfc_message_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_result_mail_messages_created
  ON public.result_mail_messages (created_at DESC);

-- 1.3 public.result_mail_inbox (Upload-State-Machine, Idempotenz & Statuswahrheit)
CREATE TABLE IF NOT EXISTS public.result_mail_inbox (
  id                         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id                 UUID NOT NULL REFERENCES public.result_mail_messages(id) ON DELETE CASCADE,
  attachment_index           INTEGER NOT NULL DEFAULT 0 CHECK (attachment_index >= 0),
  original_filename          TEXT NOT NULL,
  sanitized_filename         TEXT NOT NULL,
  file_extension             TEXT NOT NULL DEFAULT '',
  mime_type                  TEXT NOT NULL DEFAULT '',
  file_size_bytes            INTEGER NOT NULL CHECK (file_size_bytes >= 0),
  attachment_sha256          TEXT CHECK (attachment_sha256 IS NULL OR attachment_sha256 ~ '^[0-9a-f]{64}$'),

  -- B-03 & B-04: Deterministischer Storage-Lifecycle
  expected_storage_path      TEXT,
  storage_bucket             TEXT CHECK (storage_bucket IS NULL OR storage_bucket = 'result-mail-inbox'),
  storage_path               TEXT,
  upload_started_at          TIMESTAMPTZ,
  upload_confirmed_at        TIMESTAMPTZ,
  target_status_after_upload TEXT CHECK (target_status_after_upload IS NULL OR target_status_after_upload IN ('pending', 'needs_review')),

  -- Fachliche Erkennung & Aufloesung
  detected_competition_type  TEXT NOT NULL DEFAULT 'unknown'
                             CHECK (detected_competition_type IN ('smm', 'sgm', 'grenzland', 'jm_verein', 'jm_verband', 'jm_kantonal', 'unknown')),
  resolved_competition_type  TEXT
                             CHECK (resolved_competition_type IS NULL OR resolved_competition_type IN ('smm', 'sgm', 'grenzland', 'jm_verein', 'jm_verband', 'jm_kantonal', 'unknown')),
  detected_season_year       INTEGER CHECK (detected_season_year IS NULL OR detected_season_year BETWEEN 2000 AND 2100),
  resolved_season_year       INTEGER CHECK (resolved_season_year IS NULL OR resolved_season_year BETWEEN 2000 AND 2100),
  detected_round             INTEGER CHECK (detected_round IS NULL OR detected_round BETWEEN 1 AND 7),
  resolved_round             INTEGER CHECK (resolved_round IS NULL OR resolved_round BETWEEN 1 AND 7),
  detected_team              TEXT,
  parse_confidence           TEXT NOT NULL DEFAULT 'none'
                             CHECK (parse_confidence IN ('high', 'medium', 'low', 'none')),
  parse_status               TEXT NOT NULL DEFAULT 'pending'
                             CHECK (parse_status IN ('parsed', 'needs_manual_parse', 'failed', 'rejected_security', 'duplicate')),
  parsed_payload             JSONB,
  validation_errors          JSONB NOT NULL DEFAULT '[]'::jsonb,
  security_flags             JSONB NOT NULL DEFAULT '{}'::jsonb,

  -- Workflow-Status (alleinige Wahrheit — B1, B-03, B-04, B-07)
  status                     TEXT NOT NULL DEFAULT 'uploading'
                             CHECK (status IN (
                               'uploading', 'pending', 'needs_review', 'approved_imported',
                               'rejected', 'duplicate', 'invalid_attachment', 'storage_error'
                             )),
  duplicate_of_inbox_id      UUID REFERENCES public.result_mail_inbox(id) ON DELETE SET NULL,

  -- Idempotente Freigabe (B1, T28)
  idempotency_token          UUID,
  imported_result_meta       JSONB,
  approved_entries_snapshot  JSONB,

  -- Pruef-Metadaten
  reviewed_by_uid            UUID,
  reviewed_by_email          TEXT,
  reviewed_at                TIMESTAMPTZ,
  review_note                TEXT,

  created_at                 TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at                 TIMESTAMPTZ NOT NULL DEFAULT now(),

  CONSTRAINT uq_result_mail_inbox_msg_att UNIQUE (message_id, attachment_index),

  CONSTRAINT chk_result_mail_ready_requires_confirmed_storage
    CHECK (
      status NOT IN ('pending', 'needs_review', 'approved_imported')
      OR (
        storage_bucket = 'result-mail-inbox'
        AND storage_path IS NOT NULL
        AND expected_storage_path IS NOT NULL
        AND storage_path = expected_storage_path
        AND upload_confirmed_at IS NOT NULL
      )
    ),

  CONSTRAINT chk_result_mail_non_stored_has_null_storage
    CHECK (
      status NOT IN ('uploading', 'invalid_attachment', 'duplicate', 'storage_error')
      OR (storage_bucket IS NULL AND storage_path IS NULL AND upload_confirmed_at IS NULL)
    ),

  CONSTRAINT chk_result_mail_uploading_contract
    CHECK (
      status <> 'uploading'
      OR (
        expected_storage_path IS NOT NULL
        AND target_status_after_upload IN ('pending', 'needs_review')
        AND upload_started_at IS NOT NULL
        AND attachment_sha256 IS NOT NULL
      )
    ),

  CONSTRAINT chk_result_mail_approved_requires_token
    CHECK (
      status <> 'approved_imported'
      OR (idempotency_token IS NOT NULL AND imported_result_meta IS NOT NULL)
    )
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_result_mail_inbox_active_sha256
  ON public.result_mail_inbox (attachment_sha256)
  WHERE attachment_sha256 IS NOT NULL
    AND status IN ('uploading', 'pending', 'needs_review', 'approved_imported');

CREATE UNIQUE INDEX IF NOT EXISTS uq_result_mail_inbox_idempotency_token
  ON public.result_mail_inbox (idempotency_token)
  WHERE idempotency_token IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_result_mail_inbox_status_created
  ON public.result_mail_inbox (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_result_mail_inbox_uploading_stale
  ON public.result_mail_inbox (upload_started_at ASC)
  WHERE status = 'uploading';

CREATE INDEX IF NOT EXISTS idx_result_mail_inbox_message
  ON public.result_mail_inbox (message_id);

CREATE INDEX IF NOT EXISTS idx_result_mail_inbox_storage_path
  ON public.result_mail_inbox (storage_path)
  WHERE storage_path IS NOT NULL;

-- 1.4 public.result_mail_audit_logs (Unveraenderliches Append-Only Audit — T31)
CREATE TABLE IF NOT EXISTS public.result_mail_audit_logs (
  id                         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  inbox_id                   UUID REFERENCES public.result_mail_inbox(id) ON DELETE RESTRICT,
  message_id                 UUID REFERENCES public.result_mail_messages(id) ON DELETE RESTRICT,
  action                     TEXT NOT NULL CHECK (action IN (
                               'INGEST_UPLOAD_STARTED', 'UPLOAD_RETRY_STARTED', 'STORAGE_CONFIRMED',
                               'STORAGE_FAILED', 'UPLOAD_STALE_TIMEOUT', 'ORPHAN_STORAGE_CLEANED',
                               'DUPLICATE_DETECTED', 'ATTACHMENT_REJECTED',
                               'NOTIFICATION_SENT', 'NOTIFICATION_FAILED', 'NOTIFICATION_SKIPPED',
                               'RECLASSIFIED', 'APPROVED_IMPORTED', 'REJECTED'
                             )),
  old_status                 TEXT,
  new_status                 TEXT,
  details                    JSONB NOT NULL DEFAULT '{}'::jsonb,
  actor_uid                  UUID,
  actor_email                TEXT,
  created_at                 TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_result_mail_audit_logs_inbox
  ON public.result_mail_audit_logs (inbox_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_result_mail_audit_logs_created
  ON public.result_mail_audit_logs (created_at DESC);

DROP TRIGGER IF EXISTS trg_result_mail_audit_logs_immutable_row ON public.result_mail_audit_logs;
CREATE TRIGGER trg_result_mail_audit_logs_immutable_row
  BEFORE UPDATE OR DELETE ON public.result_mail_audit_logs
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_audit_log_immutable();

DROP TRIGGER IF EXISTS trg_result_mail_audit_logs_immutable_truncate ON public.result_mail_audit_logs;
CREATE TRIGGER trg_result_mail_audit_logs_immutable_truncate
  BEFORE TRUNCATE ON public.result_mail_audit_logs
  FOR EACH STATEMENT
  EXECUTE FUNCTION public.trg_fn_audit_log_immutable();


-- ==============================================================================
-- 2. TABELLENRECHTE (B-01), RBAC-HELPER (B-02) & RELATIONALE RLS
-- ==============================================================================

-- B-01: KEINERLEI direkte Schreibrechte fuer PUBLIC, anon, authenticated ODER service_role!
REVOKE ALL ON public.result_mail_scan_runs  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON public.result_mail_messages   FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON public.result_mail_inbox      FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON public.result_mail_audit_logs FROM PUBLIC, anon, authenticated, service_role;

GRANT SELECT ON public.result_mail_scan_runs  TO authenticated, service_role;
GRANT SELECT ON public.result_mail_messages   TO authenticated, service_role;
GRANT SELECT ON public.result_mail_inbox      TO authenticated, service_role;
GRANT SELECT ON public.result_mail_audit_logs TO authenticated, service_role;

-- RBAC-Helper (rbac_allows(text[]) besitzt OR-Semantik -> SMM explizit mit AND)
CREATE OR REPLACE FUNCTION public._result_mail_can_view(p_comp TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'auth', 'pg_temp'
AS $$
DECLARE
  v_uid UUID := auth.uid();
BEGIN
  IF v_uid IS NULL OR public.is_deactivated_admin(v_uid) THEN
    RETURN false;
  END IF;
  IF auth.has_role('admin'::public.app_role) THEN
    RETURN true;
  END IF;

  CASE COALESCE(p_comp, 'unknown')
    WHEN 'sgm', 'grenzland' THEN
      RETURN public.rbac_allows(ARRAY['resultate.view', 'resultate.manage']);
    WHEN 'jm_verein', 'jm_verband', 'jm_kantonal' THEN
      RETURN public.rbac_allows(ARRAY['jahresmeisterschaft.view', 'jahresmeisterschaft.manage']);
    WHEN 'smm', 'unknown' THEN
      RETURN public.rbac_allows(ARRAY[
        'resultate.view', 'resultate.manage',
        'jahresmeisterschaft.view', 'jahresmeisterschaft.manage'
      ]);
    ELSE
      RETURN false;
  END CASE;
END;
$$;

CREATE OR REPLACE FUNCTION public._result_mail_can_manage(p_comp TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'auth', 'pg_temp'
AS $$
DECLARE
  v_uid UUID := auth.uid();
BEGIN
  IF v_uid IS NULL OR public.is_deactivated_admin(v_uid) THEN
    RETURN false;
  END IF;
  IF auth.has_role('admin'::public.app_role) THEN
    RETURN true;
  END IF;

  CASE COALESCE(p_comp, 'unknown')
    WHEN 'smm' THEN
      RETURN public.rbac_allows(ARRAY['resultate.manage'])
         AND public.rbac_allows(ARRAY['jahresmeisterschaft.manage']);
    WHEN 'sgm', 'grenzland' THEN
      RETURN public.rbac_allows(ARRAY['resultate.manage']);
    WHEN 'jm_verein', 'jm_verband', 'jm_kantonal' THEN
      RETURN public.rbac_allows(ARRAY['jahresmeisterschaft.manage']);
    WHEN 'unknown' THEN
      RETURN public.rbac_allows(ARRAY['resultate.manage', 'jahresmeisterschaft.manage']);
    ELSE
      RETURN false;
  END CASE;
END;
$$;

ALTER FUNCTION public._result_mail_can_view(TEXT) OWNER TO postgres;
ALTER FUNCTION public._result_mail_can_manage(TEXT) OWNER TO postgres;
REVOKE ALL ON FUNCTION public._result_mail_can_view(TEXT) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public._result_mail_can_manage(TEXT) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public._result_mail_can_view(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public._result_mail_can_manage(TEXT) TO authenticated;

ALTER TABLE public.result_mail_scan_runs  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.result_mail_messages   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.result_mail_inbox      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.result_mail_audit_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS result_mail_scan_runs_select_rbac ON public.result_mail_scan_runs;
CREATE POLICY result_mail_scan_runs_select_rbac
  ON public.result_mail_scan_runs FOR SELECT TO authenticated
  USING (public._result_mail_can_view('unknown'));

DROP POLICY IF EXISTS result_mail_inbox_select_rbac ON public.result_mail_inbox;
CREATE POLICY result_mail_inbox_select_rbac
  ON public.result_mail_inbox FOR SELECT TO authenticated
  USING (
    status <> 'uploading'
    AND public._result_mail_can_view(COALESCE(resolved_competition_type, detected_competition_type))
  );

DROP POLICY IF EXISTS result_mail_messages_select_via_inbox ON public.result_mail_messages;
CREATE POLICY result_mail_messages_select_via_inbox
  ON public.result_mail_messages FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.result_mail_inbox i
      WHERE i.message_id = result_mail_messages.id
        AND i.status <> 'uploading'
        AND public._result_mail_can_view(COALESCE(i.resolved_competition_type, i.detected_competition_type))
    )
    OR (
      auth.uid() IS NOT NULL
      AND NOT public.is_deactivated_admin(auth.uid())
      AND auth.has_role('admin'::public.app_role)
    )
  );

DROP POLICY IF EXISTS result_mail_audit_logs_select_via_inbox ON public.result_mail_audit_logs;
CREATE POLICY result_mail_audit_logs_select_via_inbox
  ON public.result_mail_audit_logs FOR SELECT TO authenticated
  USING (
    (
      inbox_id IS NOT NULL
      AND EXISTS (
        SELECT 1 FROM public.result_mail_inbox i
        WHERE i.id = result_mail_audit_logs.inbox_id
          AND i.status <> 'uploading'
          AND public._result_mail_can_view(COALESCE(i.resolved_competition_type, i.detected_competition_type))
      )
    )
    OR (
      inbox_id IS NULL
      AND message_id IS NOT NULL
      AND EXISTS (
        SELECT 1 FROM public.result_mail_inbox i
        WHERE i.message_id = result_mail_audit_logs.message_id
          AND i.status <> 'uploading'
          AND public._result_mail_can_view(COALESCE(i.resolved_competition_type, i.detected_competition_type))
      )
    )
    OR (
      auth.uid() IS NOT NULL
      AND NOT public.is_deactivated_admin(auth.uid())
      AND auth.has_role('admin'::public.app_role)
    )
  );


-- ==============================================================================
-- 3. PRIVATER STORAGE-BUCKET 'result-mail-inbox' & STORAGE-RLS (B-08)
-- ==============================================================================

DO $$
DECLARE
  v_existing RECORD;
BEGIN
  SELECT id, public, file_size_limit
  INTO v_existing
  FROM storage.buckets
  WHERE id = 'result-mail-inbox';

  IF FOUND AND (v_existing.public IS TRUE OR COALESCE(v_existing.file_size_limit, 0) > 10485760) THEN
    RAISE EXCEPTION 'UNEXPECTED_BUCKET_CONFIG: Bucket "result-mail-inbox" existiert bereits mit unerwarteter Konfiguration (public=%, limit=%).',
      v_existing.public, v_existing.file_size_limit
      USING ERRCODE = '42501';
  END IF;
END $$;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'result-mail-inbox',
  'result-mail-inbox',
  false,
  10485760,
  ARRAY[
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.ms-excel.sheet.macroEnabled.12',
    'text/csv',
    'text/plain'
  ]::text[]
)
ON CONFLICT (id) DO UPDATE SET
  public = false,
  file_size_limit = 10485760,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "result_mail_inbox_storage_select" ON storage.objects;
CREATE POLICY "result_mail_inbox_storage_select"
  ON storage.objects
  FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'result-mail-inbox'
    AND EXISTS (
      SELECT 1
      FROM public.result_mail_inbox i
      WHERE i.storage_bucket = 'result-mail-inbox'
        AND i.storage_path = storage.objects.name
        AND i.storage_path IS NOT NULL
        AND i.upload_confirmed_at IS NOT NULL
        AND i.status <> 'uploading'
        AND public._result_mail_can_view(COALESCE(i.resolved_competition_type, i.detected_competition_type))
    )
  );


-- ==============================================================================
-- 4. SYSTEM-MAIL-VERTEILER, VORLAGE & VAULT-PRUEFUNG
-- ==============================================================================

INSERT INTO public.system_mail_configs
  (schluessel, bezeichnung, modul, beschreibung, sort_order, mailadresse)
VALUES
  (
    'Info_Mail_Grenzland',
    'Info-Mail: Grenzland-Cup (Resultate-Inbox)',
    'jahresmeisterschaft',
    'Empfänger bei neuem Grenzland-Cup Resultate-Eingang in der Prüf-Inbox',
    55,
    ''
  ),
  (
    'Info_Mail_Resultate_Inbox',
    'Info-Mail: Resultate-Inbox (Fallback / Unklassifiziert)',
    'jahresmeisterschaft',
    'Fallback-Empfänger für die Resultate-Mail-Inbox, falls kein wettkampfspezifischer Verteiler gesetzt oder der Wettkampf unklar ist',
    60,
    ''
  )
ON CONFLICT (schluessel) DO NOTHING;

INSERT INTO public.document_templates (
  id, category, code, title, description, intro, outro, notice,
  mail_subject, mail_body, due_days, is_system, is_active, version, updated_at
) VALUES (
  'rm_inbox_notification',
  'sonstige',
  'rm_inbox_notification',
  'Mail: Resultate-Mail-Inbox Benachrichtigung (Intern)',
  'Interne Benachrichtigung an die zuständigen Verteiler, sobald neue Resultate-Vorschläge oder abgelehnte Anhänge in der Prüf-Inbox eingetroffen sind.',
  '', '', '',
  '[Resultate-Inbox] {summary_title} – {mail_subject}',
  '<p>Hallo zusammen</p>'
  || '<p>Im Vereinspostfach <b>info@sportschuetzen-muhen.ch</b> sind neue Resultate-Dateien eingetroffen und stehen in der <b>Prüf-Inbox</b> zur manuellen Kontrolle bereit (es wurden noch keine Resultate automatisch verbucht):</p>'
  || '{items_summary_html}'
  || '<p><b>Absender:</b> {mail_from}<br>'
  || '<b>Betreff:</b> {mail_subject}<br>'
  || '<b>Eingang:</b> {mail_date}</p>'
  || '<p>Bitte prüfe die Vorschläge direkt im Vorstandsportal: <a href="{portal_url}">{portal_url}</a></p>'
  || '<p>Automatisches System – Sportschützen Muhen</p>',
  NULL, true, true, 1, now()
) ON CONFLICT (id) DO NOTHING;

CREATE OR REPLACE FUNCTION public.verify_result_mail_ingest_secret(p_secret TEXT)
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
  WHERE name = 'result_mail_ingest_cron_secret'
  LIMIT 1;

  IF v_secret IS NULL OR p_secret IS NULL OR length(p_secret) < 32 THEN
    RETURN false;
  END IF;

  RETURN encode(extensions.digest(v_secret, 'sha256'), 'hex')
       = encode(extensions.digest(p_secret, 'sha256'), 'hex');
END;
$$;

ALTER FUNCTION public.verify_result_mail_ingest_secret(TEXT) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.verify_result_mail_ingest_secret(TEXT) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.verify_result_mail_ingest_secret(TEXT) TO service_role;


-- ==============================================================================
-- 5. SERVICE-ROLE INGEST- & RECOVERY-RPCs (B-01, B-02, B-04, B-06)
--    Keine dieser Funktionen darf Freigabespalten beschreiben.
-- ==============================================================================

-- 5.1 acquire_result_mail_scan_lock (B-06)
CREATE OR REPLACE FUNCTION public.acquire_result_mail_scan_lock(
  p_trigger TEXT,
  p_actor_uid UUID DEFAULT NULL,
  p_actor_email TEXT DEFAULT NULL,
  p_lookback_since DATE DEFAULT NULL,
  p_ttl_seconds INTEGER DEFAULT 180
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_ttl INT := GREATEST(3, LEAST(COALESCE(p_ttl_seconds, 180), 600));
  v_active RECORD;
  v_run public.result_mail_scan_runs;
  v_last_success TIMESTAMPTZ;
BEGIN
  IF p_trigger NOT IN ('cron', 'manual_ui') THEN
    RAISE EXCEPTION 'INVALID_TRIGGER: "%" ist nicht erlaubt (cron, manual_ui).', COALESCE(p_trigger, '<NULL>')
      USING ERRCODE = '22023';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('result_mail_scan_runs_lease_lock'));

  SELECT id, lease_expires_at INTO v_active
  FROM public.result_mail_scan_runs
  WHERE status = 'running'
  LIMIT 1;

  IF FOUND THEN
    IF v_active.lease_expires_at > now() THEN
      RETURN jsonb_build_object(
        'acquired', false,
        'code', 'SCAN_ALREADY_RUNNING',
        'active_run_id', v_active.id,
        'lease_expires_at', v_active.lease_expires_at
      );
    ELSE
      UPDATE public.result_mail_scan_runs
      SET status = 'error',
          error_message = 'LEASE_EXPIRED_NO_HEARTBEAT',
          finished_at = now()
      WHERE id = v_active.id
        AND status = 'running';
    END IF;
  END IF;

  SELECT MAX(finished_at) INTO v_last_success
  FROM public.result_mail_scan_runs
  WHERE status IN ('success', 'partial_error');

  INSERT INTO public.result_mail_scan_runs (
    trigger_source, triggered_by_uid, triggered_by_email,
    status, lookback_since, last_heartbeat_at, lease_expires_at
  ) VALUES (
    p_trigger, p_actor_uid, p_actor_email,
    'running', p_lookback_since, now(), now() + make_interval(secs => v_ttl)
  )
  RETURNING * INTO v_run;

  RETURN jsonb_build_object(
    'acquired', true,
    'run_id', v_run.id,
    'lease_token', v_run.lease_token,
    'lease_expires_at', v_run.lease_expires_at,
    'last_success_at', v_last_success
  );
END;
$$;

ALTER FUNCTION public.acquire_result_mail_scan_lock(TEXT, UUID, TEXT, DATE, INTEGER) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.acquire_result_mail_scan_lock(TEXT, UUID, TEXT, DATE, INTEGER) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.acquire_result_mail_scan_lock(TEXT, UUID, TEXT, DATE, INTEGER) TO service_role;

-- 5.2 heartbeat_result_mail_scan_lock (B-06)
CREATE OR REPLACE FUNCTION public.heartbeat_result_mail_scan_lock(
  p_run_id UUID,
  p_lease_token UUID,
  p_extend_seconds INTEGER DEFAULT 180
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_ext INT := GREATEST(3, LEAST(COALESCE(p_extend_seconds, 180), 600));
  v_new_exp TIMESTAMPTZ;
BEGIN
  UPDATE public.result_mail_scan_runs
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

ALTER FUNCTION public.heartbeat_result_mail_scan_lock(UUID, UUID, INTEGER) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.heartbeat_result_mail_scan_lock(UUID, UUID, INTEGER) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.heartbeat_result_mail_scan_lock(UUID, UUID, INTEGER) TO service_role;

-- 5.3 finish_result_mail_scan_lock (B-06)
CREATE OR REPLACE FUNCTION public.finish_result_mail_scan_lock(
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
    RAISE EXCEPTION 'INVALID_SCAN_STATUS: "%" ist nicht erlaubt.', COALESCE(p_status, '<NULL>')
      USING ERRCODE = '22023';
  END IF;

  UPDATE public.result_mail_scan_runs
  SET status = p_status,
      scanned_messages = COALESCE((p_counters->>'scanned_messages')::INT, scanned_messages),
      matched_messages = COALESCE((p_counters->>'matched_messages')::INT, matched_messages),
      recovered_uploads = COALESCE((p_counters->>'recovered_uploads')::INT, recovered_uploads),
      cleaned_orphans = COALESCE((p_counters->>'cleaned_orphans')::INT, cleaned_orphans),
      new_inbox_items = COALESCE((p_counters->>'new_inbox_items')::INT, new_inbox_items),
      duplicate_items = COALESCE((p_counters->>'duplicate_items')::INT, duplicate_items),
      rejected_attachments = COALESCE((p_counters->>'rejected_attachments')::INT, rejected_attachments),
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

ALTER FUNCTION public.finish_result_mail_scan_lock(UUID, UUID, TEXT, JSONB, TEXT) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.finish_result_mail_scan_lock(UUID, UUID, TEXT, JSONB, TEXT) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.finish_result_mail_scan_lock(UUID, UUID, TEXT, JSONB, TEXT) TO service_role;

-- 5.4 recover_stale_result_mail_uploads (B-04)
CREATE OR REPLACE FUNCTION public.recover_stale_result_mail_uploads(
  p_stale_after_seconds INTEGER DEFAULT 300
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'storage', 'pg_temp'
AS $$
DECLARE
  v_stale_secs INT := GREATEST(1, COALESCE(p_stale_after_seconds, 300));
  v_row RECORD;
  v_obj_size BIGINT;
  v_ready JSONB := '[]'::jsonb;
  v_retry JSONB := '[]'::jsonb;
BEGIN
  FOR v_row IN
    SELECT i.id, i.message_id, i.attachment_index, i.expected_storage_path,
           i.attachment_sha256, i.file_size_bytes,
           m.imap_folder, m.imap_uid_validity, m.imap_uid
    FROM public.result_mail_inbox i
    JOIN public.result_mail_messages m ON m.id = i.message_id
    WHERE i.status = 'uploading'
      AND i.upload_started_at < now() - make_interval(secs => v_stale_secs)
    ORDER BY i.id ASC
    FOR UPDATE OF i SKIP LOCKED
  LOOP
    v_obj_size := NULL;
    SELECT (o.metadata->>'size')::BIGINT INTO v_obj_size
    FROM storage.objects o
    WHERE o.bucket_id = 'result-mail-inbox'
      AND o.name = v_row.expected_storage_path
    LIMIT 1;

    IF FOUND AND v_obj_size = v_row.file_size_bytes THEN
      v_ready := v_ready || jsonb_build_array(jsonb_build_object(
        'inbox_id', v_row.id,
        'expected_storage_path', v_row.expected_storage_path,
        'attachment_sha256', v_row.attachment_sha256,
        'file_size_bytes', v_row.file_size_bytes
      ));
    ELSE
      UPDATE public.result_mail_inbox
      SET status = 'storage_error',
          upload_started_at = NULL,
          storage_bucket = NULL,
          storage_path = NULL,
          upload_confirmed_at = NULL,
          validation_errors = COALESCE(validation_errors, '[]'::jsonb) || jsonb_build_array(
            jsonb_build_object('code', 'UPLOAD_STALE_TIMEOUT', 'at', now())
          ),
          updated_at = now()
      WHERE id = v_row.id;

      INSERT INTO public.result_mail_audit_logs (
        inbox_id, message_id, action, old_status, new_status, details, actor_email
      ) VALUES (
        v_row.id, v_row.message_id, 'UPLOAD_STALE_TIMEOUT', 'uploading', 'storage_error',
        jsonb_build_object(
          'expected_storage_path', v_row.expected_storage_path,
          'found_size', v_obj_size,
          'expected_size', v_row.file_size_bytes
        ),
        'system:process-result-mails'
      );

      v_retry := v_retry || jsonb_build_array(jsonb_build_object(
        'inbox_id', v_row.id,
        'message_id', v_row.message_id,
        'attachment_index', v_row.attachment_index,
        'imap_folder', v_row.imap_folder,
        'imap_uid_validity', v_row.imap_uid_validity,
        'imap_uid', v_row.imap_uid
      ));
    END IF;
  END LOOP;

  RETURN jsonb_build_object(
    'ready_to_verify_and_confirm', v_ready,
    'retry_from_imap', v_retry
  );
END;
$$;

ALTER FUNCTION public.recover_stale_result_mail_uploads(INTEGER) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.recover_stale_result_mail_uploads(INTEGER) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.recover_stale_result_mail_uploads(INTEGER) TO service_role;

-- 5.5 list_orphan_result_mail_storage_objects (B-04)
CREATE OR REPLACE FUNCTION public.list_orphan_result_mail_storage_objects(
  p_older_than_minutes INTEGER DEFAULT 15
)
RETURNS TEXT[]
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'storage', 'pg_temp'
AS $$
DECLARE
  v_mins INT := GREATEST(0, COALESCE(p_older_than_minutes, 15));
  v_paths TEXT[];
BEGIN
  SELECT COALESCE(array_agg(o.name ORDER BY o.created_at ASC), ARRAY[]::TEXT[])
  INTO v_paths
  FROM storage.objects o
  WHERE o.bucket_id = 'result-mail-inbox'
    AND o.created_at <= now() - make_interval(mins => v_mins)
    AND NOT EXISTS (
      SELECT 1
      FROM public.result_mail_inbox i
      WHERE (i.storage_bucket = 'result-mail-inbox' AND i.storage_path = o.name)
         OR (i.status = 'uploading' AND i.expected_storage_path = o.name)
    );

  RETURN v_paths;
END;
$$;

ALTER FUNCTION public.list_orphan_result_mail_storage_objects(INTEGER) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.list_orphan_result_mail_storage_objects(INTEGER) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.list_orphan_result_mail_storage_objects(INTEGER) TO service_role;

-- 5.6 log_result_mail_orphan_cleanup (B-01 & B-04)
CREATE OR REPLACE FUNCTION public.log_result_mail_orphan_cleanup(
  p_paths TEXT[]
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
BEGIN
  IF p_paths IS NULL OR COALESCE(array_length(p_paths, 1), 0) = 0 THEN
    RETURN;
  END IF;

  INSERT INTO public.result_mail_audit_logs (
    inbox_id, message_id, action, details, actor_email
  ) VALUES (
    NULL, NULL, 'ORPHAN_STORAGE_CLEANED',
    jsonb_build_object('removed_count', array_length(p_paths, 1), 'paths', to_jsonb(p_paths)),
    'system:process-result-mails'
  );
END;
$$;

ALTER FUNCTION public.log_result_mail_orphan_cleanup(TEXT[]) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.log_result_mail_orphan_cleanup(TEXT[]) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.log_result_mail_orphan_cleanup(TEXT[]) TO service_role;

-- 5.7 register_result_mail_message (T26)
CREATE OR REPLACE FUNCTION public.register_result_mail_message(
  p_scan_run_id UUID,
  p_imap_folder TEXT,
  p_imap_uid_validity TEXT,
  p_imap_uid TEXT,
  p_rfc_message_id TEXT,
  p_mail_from TEXT,
  p_mail_from_address TEXT,
  p_mail_subject TEXT,
  p_mail_date TIMESTAMPTZ,
  p_body_excerpt TEXT,
  p_auth_verification JSONB,
  p_attachment_count INTEGER,
  p_ingest_status TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_id UUID;
  v_created BOOLEAN := false;
BEGIN
  IF p_ingest_status NOT IN ('ingested', 'ignored_no_attachments', 'ignored_oversize', 'parse_error') THEN
    RAISE EXCEPTION 'INVALID_INGEST_STATUS: "%".', COALESCE(p_ingest_status, '<NULL>')
      USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.result_mail_messages (
    scan_run_id, imap_folder, imap_uid_validity, imap_uid, rfc_message_id,
    mail_from, mail_from_address, mail_subject, mail_date, body_excerpt,
    auth_verification, attachment_count, ingest_status,
    notification_status
  ) VALUES (
    p_scan_run_id,
    left(btrim(COALESCE(p_imap_folder, 'INBOX')), 200),
    btrim(COALESCE(p_imap_uid_validity, '0')),
    btrim(COALESCE(p_imap_uid, '0')),
    NULLIF(btrim(COALESCE(p_rfc_message_id, '')), ''),
    left(COALESCE(p_mail_from, ''), 500),
    left(lower(COALESCE(p_mail_from_address, '')), 320),
    left(COALESCE(p_mail_subject, ''), 500),
    p_mail_date,
    left(COALESCE(p_body_excerpt, ''), 500),
    COALESCE(p_auth_verification, '{}'::jsonb),
    GREATEST(COALESCE(p_attachment_count, 0), 0),
    p_ingest_status,
    CASE WHEN p_ingest_status = 'ingested' THEN 'pending' ELSE 'not_applicable' END
  )
  ON CONFLICT (imap_folder, imap_uid_validity, imap_uid) DO NOTHING
  RETURNING id INTO v_id;

  IF v_id IS NOT NULL THEN
    v_created := true;
  ELSE
    SELECT id INTO v_id
    FROM public.result_mail_messages
    WHERE imap_folder = left(btrim(COALESCE(p_imap_folder, 'INBOX')), 200)
      AND imap_uid_validity = btrim(COALESCE(p_imap_uid_validity, '0'))
      AND imap_uid = btrim(COALESCE(p_imap_uid, '0'));
  END IF;

  RETURN jsonb_build_object('created', v_created, 'message_id', v_id);
END;
$$;

ALTER FUNCTION public.register_result_mail_message(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TIMESTAMPTZ, TEXT, JSONB, INTEGER, TEXT) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.register_result_mail_message(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TIMESTAMPTZ, TEXT, JSONB, INTEGER, TEXT) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.register_result_mail_message(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TIMESTAMPTZ, TEXT, JSONB, INTEGER, TEXT) TO service_role;

-- 5.8 register_result_mail_attachment (B-03, B-04, T27, T38, T45)
CREATE OR REPLACE FUNCTION public.register_result_mail_attachment(
  p_message_id UUID,
  p_attachment_index INTEGER,
  p_original_filename TEXT,
  p_sanitized_filename TEXT,
  p_file_extension TEXT,
  p_mime_type TEXT,
  p_file_size_bytes INTEGER,
  p_attachment_sha256 TEXT,
  p_detected_competition_type TEXT,
  p_detected_season_year INTEGER,
  p_detected_round INTEGER,
  p_detected_team TEXT,
  p_parse_confidence TEXT,
  p_parse_status TEXT,
  p_parsed_payload JSONB,
  p_validation_errors JSONB,
  p_security_flags JSONB,
  p_is_invalid BOOLEAN DEFAULT false
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_sha TEXT := NULLIF(lower(btrim(COALESCE(p_attachment_sha256, ''))), '');
  v_ext TEXT := ltrim(lower(btrim(COALESCE(p_file_extension, ''))), '.');
  v_existing_att public.result_mail_inbox;
  v_other public.result_mail_inbox;
  v_inbox_id UUID;
  v_expected_path TEXT;
  v_target_status TEXT;
  v_payload JSONB := p_parsed_payload;
  v_has_prev_rejected BOOLEAN := false;
  v_has_warnings BOOLEAN := false;
BEGIN
  IF p_message_id IS NULL OR p_attachment_index IS NULL OR p_attachment_index < 0 THEN
    RAISE EXCEPTION 'INVALID_ATTACHMENT_REF: message_id oder attachment_index fehlt.'
      USING ERRCODE = '22023';
  END IF;

  IF NOT COALESCE(p_is_invalid, false) THEN
    IF v_sha IS NULL OR v_sha !~ '^[0-9a-f]{64}$' THEN
      RAISE EXCEPTION 'INVALID_SHA256: Gueltiger 64-Hex SHA-256 ist Pflicht fuer gueltige Anhaenge.'
        USING ERRCODE = '22023';
    END IF;
    -- Transaktionssicherer Advisory-Lock je SHA-256 (T27)
    PERFORM pg_advisory_xact_lock(('x' || substr(v_sha, 1, 16))::bit(64)::bigint);
  END IF;

  -- Schritt 1: Wiederanlauf / Idempotenz fuer dieselbe (message_id, attachment_index)
  SELECT * INTO v_existing_att
  FROM public.result_mail_inbox
  WHERE message_id = p_message_id
    AND attachment_index = p_attachment_index
  FOR UPDATE;

  IF FOUND THEN
    IF v_existing_att.status IN ('pending', 'needs_review', 'approved_imported', 'rejected', 'invalid_attachment', 'duplicate') THEN
      RETURN jsonb_build_object(
        'action', 'already_registered',
        'inbox_id', v_existing_att.id,
        'status', v_existing_att.status,
        'upload_required', false
      );
    END IF;

    IF v_existing_att.status = 'uploading' THEN
      UPDATE public.result_mail_inbox
      SET upload_started_at = now(),
          updated_at = now()
      WHERE id = v_existing_att.id;

      RETURN jsonb_build_object(
        'action', 'resume_upload',
        'inbox_id', v_existing_att.id,
        'expected_storage_path', v_existing_att.expected_storage_path,
        'upload_required', true
      );
    END IF;

    IF v_existing_att.status = 'storage_error' THEN
      IF COALESCE(p_is_invalid, false) THEN
        UPDATE public.result_mail_inbox
        SET status = 'invalid_attachment',
            parse_status = 'rejected_security',
            expected_storage_path = NULL,
            storage_bucket = NULL,
            storage_path = NULL,
            upload_started_at = NULL,
            upload_confirmed_at = NULL,
            validation_errors = COALESCE(p_validation_errors, '[]'::jsonb),
            security_flags = COALESCE(p_security_flags, '{}'::jsonb),
            updated_at = now()
        WHERE id = v_existing_att.id;

        INSERT INTO public.result_mail_audit_logs (inbox_id, message_id, action, old_status, new_status, details, actor_email)
        VALUES (v_existing_att.id, p_message_id, 'ATTACHMENT_REJECTED', 'storage_error', 'invalid_attachment',
                COALESCE(p_validation_errors, '[]'::jsonb), 'system:process-result-mails');

        RETURN jsonb_build_object('action', 'invalid_rejected', 'inbox_id', v_existing_att.id, 'upload_required', false);
      END IF;

      -- Pruefen ob inzwischen eine andere aktive Zeile denselben SHA-256 haelt
      SELECT * INTO v_other
      FROM public.result_mail_inbox
      WHERE attachment_sha256 = v_sha
        AND id <> v_existing_att.id
        AND status IN ('uploading', 'pending', 'needs_review', 'approved_imported')
      LIMIT 1;

      IF FOUND THEN
        UPDATE public.result_mail_inbox
        SET status = 'duplicate',
            parse_status = 'duplicate',
            duplicate_of_inbox_id = v_other.id,
            expected_storage_path = NULL,
            storage_bucket = NULL,
            storage_path = NULL,
            upload_started_at = NULL,
            upload_confirmed_at = NULL,
            updated_at = now()
        WHERE id = v_existing_att.id;

        INSERT INTO public.result_mail_audit_logs (inbox_id, message_id, action, old_status, new_status, details, actor_email)
        VALUES (v_existing_att.id, p_message_id, 'DUPLICATE_DETECTED', 'storage_error', 'duplicate',
                jsonb_build_object('duplicate_of_inbox_id', v_other.id, 'sha256', v_sha),
                'system:process-result-mails');

        RETURN jsonb_build_object(
          'action', 'duplicate',
          'inbox_id', v_existing_att.id,
          'duplicate_of_inbox_id', v_other.id,
          'upload_required', false
        );
      END IF;

      v_expected_path := format(
        'v1/%s/%s/%s.%s',
        COALESCE(p_detected_season_year::TEXT, 'unknown'),
        v_existing_att.id::TEXT,
        substr(v_sha, 1, 16),
        v_ext
      );
      v_has_warnings := COALESCE(jsonb_array_length(COALESCE(p_validation_errors, '[]'::jsonb)), 0) > 0
        OR (p_parsed_payload ? 'warnings' AND jsonb_typeof(p_parsed_payload->'warnings') = 'array' AND jsonb_array_length(p_parsed_payload->'warnings') > 0);
      v_target_status := CASE
        WHEN p_parse_confidence = 'high'
         AND p_detected_competition_type <> 'unknown'
         AND p_parse_status = 'parsed'
         AND NOT v_has_warnings
        THEN 'pending'
        ELSE 'needs_review'
      END;

      UPDATE public.result_mail_inbox
      SET status = 'uploading',
          attachment_sha256 = v_sha,
          expected_storage_path = v_expected_path,
          storage_bucket = NULL,
          storage_path = NULL,
          upload_started_at = now(),
          upload_confirmed_at = NULL,
          target_status_after_upload = v_target_status,
          updated_at = now()
      WHERE id = v_existing_att.id;

      INSERT INTO public.result_mail_audit_logs (inbox_id, message_id, action, old_status, new_status, details, actor_email)
      VALUES (v_existing_att.id, p_message_id, 'UPLOAD_RETRY_STARTED', 'storage_error', 'uploading',
              jsonb_build_object('expected_storage_path', v_expected_path, 'sha256', v_sha),
              'system:process-result-mails');

      RETURN jsonb_build_object(
        'action', 'resume_upload',
        'inbox_id', v_existing_att.id,
        'expected_storage_path', v_expected_path,
        'upload_required', true
      );
    END IF;
  END IF;

  -- Schritt 2: Ungueltiger Anhang (B2, T32) -> niemals Storage-Upload
  IF COALESCE(p_is_invalid, false) THEN
    INSERT INTO public.result_mail_inbox (
      message_id, attachment_index, original_filename, sanitized_filename,
      file_extension, mime_type, file_size_bytes, attachment_sha256,
      expected_storage_path, storage_bucket, storage_path, upload_started_at, upload_confirmed_at,
      target_status_after_upload,
      detected_competition_type, detected_season_year, detected_round, detected_team,
      parse_confidence, parse_status, parsed_payload, validation_errors, security_flags,
      status
    ) VALUES (
      p_message_id, p_attachment_index,
      left(COALESCE(p_original_filename, 'attachment'), 300),
      left(COALESCE(p_sanitized_filename, 'attachment'), 300),
      left(v_ext, 20),
      left(COALESCE(p_mime_type, ''), 120),
      GREATEST(COALESCE(p_file_size_bytes, 0), 0),
      v_sha,
      NULL, NULL, NULL, NULL, NULL, NULL,
      COALESCE(NULLIF(p_detected_competition_type, ''), 'unknown'),
      p_detected_season_year, p_detected_round, p_detected_team,
      'none', 'rejected_security', NULL,
      COALESCE(p_validation_errors, '[]'::jsonb),
      COALESCE(p_security_flags, '{}'::jsonb),
      'invalid_attachment'
    )
    RETURNING id INTO v_inbox_id;

    INSERT INTO public.result_mail_audit_logs (inbox_id, message_id, action, old_status, new_status, details, actor_email)
    VALUES (v_inbox_id, p_message_id, 'ATTACHMENT_REJECTED', NULL, 'invalid_attachment',
            jsonb_build_object('filename', p_sanitized_filename, 'errors', COALESCE(p_validation_errors, '[]'::jsonb)),
            'system:process-result-mails');

    RETURN jsonb_build_object('action', 'invalid_rejected', 'inbox_id', v_inbox_id, 'upload_required', false);
  END IF;

  -- Schritt 3: Transaktionssichere SHA-256-Duplikatpruefung ueber alle Mails (T27)
  SELECT * INTO v_other
  FROM public.result_mail_inbox
  WHERE attachment_sha256 = v_sha
    AND status IN ('uploading', 'pending', 'needs_review', 'approved_imported')
  FOR UPDATE
  LIMIT 1;

  IF FOUND THEN
    IF v_other.status = 'uploading' AND v_other.upload_started_at < now() - interval '5 minutes' THEN
      UPDATE public.result_mail_inbox
      SET status = 'storage_error',
          upload_started_at = NULL,
          storage_bucket = NULL,
          storage_path = NULL,
          upload_confirmed_at = NULL,
          validation_errors = COALESCE(validation_errors, '[]'::jsonb) || jsonb_build_array(
            jsonb_build_object('code', 'UPLOAD_STALE_TIMEOUT', 'at', now())
          ),
          updated_at = now()
      WHERE id = v_other.id;

      INSERT INTO public.result_mail_audit_logs (inbox_id, message_id, action, old_status, new_status, details, actor_email)
      VALUES (v_other.id, v_other.message_id, 'UPLOAD_STALE_TIMEOUT', 'uploading', 'storage_error',
              jsonb_build_object('sha256', v_sha, 'cleared_for_inbox_msg', p_message_id),
              'system:process-result-mails');
    ELSE
      INSERT INTO public.result_mail_inbox (
        message_id, attachment_index, original_filename, sanitized_filename,
        file_extension, mime_type, file_size_bytes, attachment_sha256,
        expected_storage_path, storage_bucket, storage_path, upload_started_at, upload_confirmed_at,
        target_status_after_upload,
        detected_competition_type, detected_season_year, detected_round, detected_team,
        parse_confidence, parse_status, parsed_payload, validation_errors, security_flags,
        status, duplicate_of_inbox_id
      ) VALUES (
        p_message_id, p_attachment_index,
        left(COALESCE(p_original_filename, 'attachment'), 300),
        left(COALESCE(p_sanitized_filename, 'attachment'), 300),
        left(v_ext, 20),
        left(COALESCE(p_mime_type, ''), 120),
        GREATEST(COALESCE(p_file_size_bytes, 0), 0),
        v_sha,
        NULL, NULL, NULL, NULL, NULL, NULL,
        COALESCE(NULLIF(p_detected_competition_type, ''), 'unknown'),
        p_detected_season_year, p_detected_round, p_detected_team,
        COALESCE(NULLIF(p_parse_confidence, ''), 'none'),
        'duplicate', NULL,
        COALESCE(p_validation_errors, '[]'::jsonb),
        COALESCE(p_security_flags, '{}'::jsonb),
        'duplicate', v_other.id
      )
      RETURNING id INTO v_inbox_id;

      INSERT INTO public.result_mail_audit_logs (inbox_id, message_id, action, old_status, new_status, details, actor_email)
      VALUES (v_inbox_id, p_message_id, 'DUPLICATE_DETECTED', NULL, 'duplicate',
              jsonb_build_object('duplicate_of_inbox_id', v_other.id, 'sha256', v_sha),
              'system:process-result-mails');

      RETURN jsonb_build_object(
        'action', 'duplicate',
        'inbox_id', v_inbox_id,
        'duplicate_of_inbox_id', v_other.id,
        'upload_required', false
      );
    END IF;
  END IF;

  -- Schritt 4: Neuanlage im Zwischenstatus 'uploading' (B-03, B-04)
  v_has_prev_rejected := EXISTS (
    SELECT 1 FROM public.result_mail_inbox
    WHERE attachment_sha256 = v_sha
      AND status = 'rejected'
  );

  IF v_has_prev_rejected THEN
    IF v_payload IS NULL OR jsonb_typeof(v_payload) <> 'object' THEN
      v_payload := jsonb_build_object('warnings', jsonb_build_array('PREVIOUSLY_REJECTED_SHA256'));
    ELSE
      v_payload := jsonb_set(
        v_payload,
        '{warnings}',
        COALESCE(CASE WHEN jsonb_typeof(v_payload->'warnings') = 'array' THEN v_payload->'warnings' END, '[]'::jsonb)
          || jsonb_build_array('PREVIOUSLY_REJECTED_SHA256'),
        true
      );
    END IF;
  END IF;

  v_has_warnings := v_has_prev_rejected
    OR COALESCE(jsonb_array_length(COALESCE(p_validation_errors, '[]'::jsonb)), 0) > 0
    OR (v_payload IS NOT NULL AND jsonb_typeof(v_payload) = 'object' AND v_payload ? 'warnings' AND jsonb_typeof(v_payload->'warnings') = 'array' AND jsonb_array_length(v_payload->'warnings') > 0);

  v_target_status := CASE
    WHEN p_parse_confidence = 'high'
     AND p_detected_competition_type <> 'unknown'
     AND p_parse_status = 'parsed'
     AND NOT v_has_warnings
    THEN 'pending'
    ELSE 'needs_review'
  END;

  v_inbox_id := gen_random_uuid();
  v_expected_path := format(
    'v1/%s/%s/%s.%s',
    COALESCE(p_detected_season_year::TEXT, 'unknown'),
    v_inbox_id::TEXT,
    substr(v_sha, 1, 16),
    v_ext
  );

  INSERT INTO public.result_mail_inbox (
    id, message_id, attachment_index, original_filename, sanitized_filename,
    file_extension, mime_type, file_size_bytes, attachment_sha256,
    expected_storage_path, storage_bucket, storage_path, upload_started_at, upload_confirmed_at,
    target_status_after_upload,
    detected_competition_type, detected_season_year, detected_round, detected_team,
    parse_confidence, parse_status, parsed_payload, validation_errors, security_flags,
    status
  ) VALUES (
    v_inbox_id, p_message_id, p_attachment_index,
    left(COALESCE(p_original_filename, 'attachment'), 300),
    left(COALESCE(p_sanitized_filename, 'attachment'), 300),
    left(v_ext, 20),
    left(COALESCE(p_mime_type, ''), 120),
    GREATEST(COALESCE(p_file_size_bytes, 0), 0),
    v_sha,
    v_expected_path, NULL, NULL, now(), NULL,
    v_target_status,
    COALESCE(NULLIF(p_detected_competition_type, ''), 'unknown'),
    p_detected_season_year, p_detected_round, p_detected_team,
    COALESCE(NULLIF(p_parse_confidence, ''), 'none'),
    COALESCE(NULLIF(p_parse_status, ''), 'needs_manual_parse'),
    v_payload,
    COALESCE(p_validation_errors, '[]'::jsonb),
    COALESCE(p_security_flags, '{}'::jsonb),
    'uploading'
  );

  INSERT INTO public.result_mail_audit_logs (inbox_id, message_id, action, old_status, new_status, details, actor_email)
  VALUES (v_inbox_id, p_message_id, 'INGEST_UPLOAD_STARTED', NULL, 'uploading',
          jsonb_build_object(
            'expected_storage_path', v_expected_path,
            'target_status', v_target_status,
            'sha256', v_sha,
            'competition_type', p_detected_competition_type
          ),
          'system:process-result-mails');

  RETURN jsonb_build_object(
    'action', 'created',
    'inbox_id', v_inbox_id,
    'expected_storage_path', v_expected_path,
    'target_status', v_target_status,
    'upload_required', true
  );
END;
$$;

ALTER FUNCTION public.register_result_mail_attachment(UUID, INTEGER, TEXT, TEXT, TEXT, TEXT, INTEGER, TEXT, TEXT, INTEGER, INTEGER, TEXT, TEXT, TEXT, JSONB, JSONB, JSONB, BOOLEAN) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.register_result_mail_attachment(UUID, INTEGER, TEXT, TEXT, TEXT, TEXT, INTEGER, TEXT, TEXT, INTEGER, INTEGER, TEXT, TEXT, TEXT, JSONB, JSONB, JSONB, BOOLEAN) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.register_result_mail_attachment(UUID, INTEGER, TEXT, TEXT, TEXT, TEXT, INTEGER, TEXT, TEXT, INTEGER, INTEGER, TEXT, TEXT, TEXT, JSONB, JSONB, JSONB, BOOLEAN) TO service_role;

-- 5.9 confirm_result_mail_storage_upload (B-03, B-04, T45)
CREATE OR REPLACE FUNCTION public.confirm_result_mail_storage_upload(
  p_inbox_id UUID,
  p_storage_path TEXT,
  p_sha256 TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'storage', 'pg_temp'
AS $$
DECLARE
  v_row public.result_mail_inbox;
  v_sha TEXT := lower(btrim(COALESCE(p_sha256, '')));
  v_path TEXT := btrim(COALESCE(p_storage_path, ''));
  v_obj_size BIGINT;
BEGIN
  SELECT * INTO v_row
  FROM public.result_mail_inbox
  WHERE id = p_inbox_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'INBOX_ITEM_NOT_FOUND: Eintrag "%" nicht gefunden.', p_inbox_id
      USING ERRCODE = 'P0002';
  END IF;

  -- Idempotenz (T45)
  IF v_row.status IN ('pending', 'needs_review', 'approved_imported')
     AND v_row.storage_bucket = 'result-mail-inbox'
     AND v_row.storage_path = v_row.expected_storage_path
     AND v_path = v_row.expected_storage_path
     AND v_sha = v_row.attachment_sha256 THEN
    RETURN jsonb_build_object(
      'success', true,
      'already_confirmed', true,
      'inbox_id', v_row.id,
      'status', v_row.status,
      'storage_path', v_row.storage_path
    );
  END IF;

  IF v_row.status <> 'uploading' THEN
    RAISE EXCEPTION 'INVALID_UPLOAD_STATE: Upload-Bestaetigung im Status "%" nicht erlaubt.', v_row.status
      USING ERRCODE = '22023';
  END IF;

  IF v_path = '' OR v_path IS DISTINCT FROM v_row.expected_storage_path THEN
    RAISE EXCEPTION 'STORAGE_PATH_MISMATCH: Erwarteter Pfad "%", erhalten "%".',
      v_row.expected_storage_path, v_path
      USING ERRCODE = '22023';
  END IF;

  IF v_sha = '' OR v_sha IS DISTINCT FROM v_row.attachment_sha256 THEN
    RAISE EXCEPTION 'SHA256_MISMATCH: SHA-256 stimmt nicht mit dem registrierten Anhang ueberein.'
      USING ERRCODE = '22023';
  END IF;

  SELECT (o.metadata->>'size')::BIGINT INTO v_obj_size
  FROM storage.objects o
  WHERE o.bucket_id = 'result-mail-inbox'
    AND o.name = v_path
  LIMIT 1;

  IF NOT FOUND OR v_obj_size IS DISTINCT FROM v_row.file_size_bytes::BIGINT THEN
    RAISE EXCEPTION 'STORAGE_OBJECT_MISSING_OR_SIZE_MISMATCH: Objekt "%" fehlt oder Groesse weicht ab (gefunden: %, erwartet: %).',
      v_path, v_obj_size, v_row.file_size_bytes
      USING ERRCODE = '22023';
  END IF;

  UPDATE public.result_mail_inbox
  SET status = v_row.target_status_after_upload,
      storage_bucket = 'result-mail-inbox',
      storage_path = v_path,
      upload_confirmed_at = now(),
      updated_at = now()
  WHERE id = v_row.id;

  INSERT INTO public.result_mail_audit_logs (inbox_id, message_id, action, old_status, new_status, details, actor_email)
  VALUES (v_row.id, v_row.message_id, 'STORAGE_CONFIRMED', 'uploading', v_row.target_status_after_upload,
          jsonb_build_object('storage_path', v_path, 'size_bytes', v_obj_size, 'sha256', v_sha),
          'system:process-result-mails');

  RETURN jsonb_build_object(
    'success', true,
    'already_confirmed', false,
    'inbox_id', v_row.id,
    'status', v_row.target_status_after_upload,
    'storage_path', v_path
  );
END;
$$;

ALTER FUNCTION public.confirm_result_mail_storage_upload(UUID, TEXT, TEXT) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.confirm_result_mail_storage_upload(UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.confirm_result_mail_storage_upload(UUID, TEXT, TEXT) TO service_role;

-- 5.10 mark_result_mail_storage_failed (B-04)
CREATE OR REPLACE FUNCTION public.mark_result_mail_storage_failed(
  p_inbox_id UUID,
  p_error TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_row public.result_mail_inbox;
BEGIN
  SELECT * INTO v_row
  FROM public.result_mail_inbox
  WHERE id = p_inbox_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'INBOX_ITEM_NOT_FOUND: Eintrag "%" nicht gefunden.', p_inbox_id
      USING ERRCODE = 'P0002';
  END IF;

  IF v_row.status <> 'uploading' THEN
    RAISE EXCEPTION 'INVALID_UPLOAD_STATE: mark_result_mail_storage_failed nur im Status "uploading" erlaubt (aktuell: "%").',
      v_row.status
      USING ERRCODE = '22023';
  END IF;

  UPDATE public.result_mail_inbox
  SET status = 'storage_error',
      upload_started_at = NULL,
      storage_bucket = NULL,
      storage_path = NULL,
      upload_confirmed_at = NULL,
      validation_errors = COALESCE(validation_errors, '[]'::jsonb) || jsonb_build_array(
        jsonb_build_object('code', 'STORAGE_UPLOAD_FAILED', 'message', left(COALESCE(p_error, 'unbekannt'), 400), 'at', now())
      ),
      updated_at = now()
  WHERE id = v_row.id;

  INSERT INTO public.result_mail_audit_logs (inbox_id, message_id, action, old_status, new_status, details, actor_email)
  VALUES (v_row.id, v_row.message_id, 'STORAGE_FAILED', 'uploading', 'storage_error',
          jsonb_build_object('error', left(COALESCE(p_error, 'unbekannt'), 500)),
          'system:process-result-mails');
END;
$$;

ALTER FUNCTION public.mark_result_mail_storage_failed(UUID, TEXT) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.mark_result_mail_storage_failed(UUID, TEXT) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.mark_result_mail_storage_failed(UUID, TEXT) TO service_role;

-- 5.11 record_result_mail_notification_result (T34)
CREATE OR REPLACE FUNCTION public.record_result_mail_notification_result(
  p_message_id UUID,
  p_status TEXT,
  p_meta JSONB DEFAULT '{}'::jsonb,
  p_error TEXT DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_action TEXT;
BEGIN
  IF p_status NOT IN ('sent', 'partial_failed', 'failed', 'skipped_no_recipients', 'not_applicable') THEN
    RAISE EXCEPTION 'INVALID_NOTIFICATION_STATUS: "%".', COALESCE(p_status, '<NULL>')
      USING ERRCODE = '22023';
  END IF;

  UPDATE public.result_mail_messages
  SET notification_status = p_status,
      notification_sent_at = CASE WHEN p_status IN ('sent', 'partial_failed') THEN now() ELSE notification_sent_at END,
      notification_error = NULLIF(left(COALESCE(p_error, ''), 1000), ''),
      notification_meta = COALESCE(p_meta, '{}'::jsonb),
      updated_at = now()
  WHERE id = p_message_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'MESSAGE_NOT_FOUND: Nachricht "%" nicht gefunden.', p_message_id
      USING ERRCODE = 'P0002';
  END IF;

  v_action := CASE p_status
    WHEN 'sent' THEN 'NOTIFICATION_SENT'
    WHEN 'partial_failed' THEN 'NOTIFICATION_FAILED'
    WHEN 'failed' THEN 'NOTIFICATION_FAILED'
    ELSE 'NOTIFICATION_SKIPPED'
  END;

  INSERT INTO public.result_mail_audit_logs (inbox_id, message_id, action, details, actor_email)
  VALUES (NULL, p_message_id, v_action,
          jsonb_build_object('status', p_status, 'meta', COALESCE(p_meta, '{}'::jsonb), 'error', left(COALESCE(p_error, ''), 500)),
          'system:process-result-mails');
END;
$$;

ALTER FUNCTION public.record_result_mail_notification_result(UUID, TEXT, JSONB, TEXT) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.record_result_mail_notification_result(UUID, TEXT, JSONB, TEXT) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.record_result_mail_notification_result(UUID, TEXT, JSONB, TEXT) TO service_role;


-- ==============================================================================
-- 6. BENUTZER-RPCs (B-02, B-03, B-05, B-07, B1, T28, T29, T30, T36, T37, T39, T41)
-- ==============================================================================

-- 6.1 approve_result_mail_inbox
CREATE OR REPLACE FUNCTION public.approve_result_mail_inbox(
  p_inbox_id                 UUID,
  p_idempotency_token        UUID,
  p_competition_type         TEXT,
  p_season_year              INTEGER,
  p_entries                  JSONB,
  p_rounds                   INTEGER[] DEFAULT NULL,
  p_expected_results_version BIGINT    DEFAULT NULL,
  p_expected_jm_version      BIGINT    DEFAULT NULL,
  p_sync_setups              BOOLEAN   DEFAULT false,
  p_expected_setup_version   BIGINT    DEFAULT NULL,
  p_allow_archived_window    BOOLEAN   DEFAULT false,
  p_confirm_year_override    BOOLEAN   DEFAULT false,
  p_review_note              TEXT      DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth', 'storage', 'pg_temp'
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_email TEXT;
  v_inbox public.result_mail_inbox;
  v_prev_type TEXT;
  v_season_info JSONB;
  v_active_year INTEGER;
  v_year_override BOOLEAN := false;
  v_rounds INTEGER[];
  v_rpc_res JSONB;
BEGIN
  -- 1. Authentizitaet & Basis-Parameter
  IF v_uid IS NULL OR public.is_deactivated_admin(v_uid) THEN
    RAISE EXCEPTION 'Authentifizierung erforderlich (aktiver Benutzer-JWT).'
      USING ERRCODE = '42501';
  END IF;

  IF p_inbox_id IS NULL OR p_idempotency_token IS NULL THEN
    RAISE EXCEPTION 'INVALID_PARAM: p_inbox_id und p_idempotency_token sind Pflicht.'
      USING ERRCODE = '22023';
  END IF;

  IF p_competition_type NOT IN ('smm', 'sgm', 'grenzland', 'jm_verein', 'jm_verband', 'jm_kantonal') THEN
    RAISE EXCEPTION 'INVALID_COMPETITION: "%" ist nicht erlaubt.', COALESCE(p_competition_type, '<NULL>')
      USING ERRCODE = '22023';
  END IF;

  IF p_season_year IS NULL OR p_season_year < 2000 OR p_season_year > 2100 THEN
    RAISE EXCEPTION 'INVALID_SEASON_YEAR: Ungueltiges Saisonjahr "%".', p_season_year
      USING ERRCODE = '22023';
  END IF;

  IF p_entries IS NULL OR jsonb_typeof(p_entries) <> 'array' OR jsonb_array_length(p_entries) < 1 THEN
    RAISE EXCEPTION 'EMPTY_ENTRIES_NOT_ALLOWED: p_entries muss ein nicht-leeres JSON-Array sein.'
      USING ERRCODE = '22023';
  END IF;

  IF COALESCE(p_sync_setups, false) AND p_competition_type <> 'grenzland' THEN
    RAISE EXCEPTION 'SETUP_SYNC_NOT_ALLOWED: p_sync_setups ist ausschliesslich fuer "grenzland" erlaubt.'
      USING ERRCODE = '22023';
  END IF;

  -- 2. Verbindliche Pflicht-Versionsparameter (B-05, T39)
  IF p_competition_type = 'smm' AND (p_expected_results_version IS NULL OR p_expected_jm_version IS NULL) THEN
    RAISE EXCEPTION 'MISSING_EXPECTED_VERSION: Fuer SMM sind p_expected_results_version und p_expected_jm_version Pflicht.'
      USING ERRCODE = '22023';
  ELSIF p_competition_type = 'sgm' AND p_expected_results_version IS NULL THEN
    RAISE EXCEPTION 'MISSING_EXPECTED_VERSION: Fuer SGM ist p_expected_results_version Pflicht.'
      USING ERRCODE = '22023';
  ELSIF p_competition_type = 'grenzland' AND NOT COALESCE(p_sync_setups, false) AND p_expected_results_version IS NULL THEN
    RAISE EXCEPTION 'MISSING_EXPECTED_VERSION: Fuer Grenzland ist p_expected_results_version Pflicht.'
      USING ERRCODE = '22023';
  ELSIF p_competition_type = 'grenzland' AND COALESCE(p_sync_setups, false) AND (p_expected_results_version IS NULL OR p_expected_setup_version IS NULL) THEN
    RAISE EXCEPTION 'MISSING_EXPECTED_VERSION: Fuer Grenzland mit Setup-Sync sind p_expected_results_version und p_expected_setup_version Pflicht.'
      USING ERRCODE = '22023';
  ELSIF p_competition_type IN ('jm_verein', 'jm_verband', 'jm_kantonal') AND p_expected_jm_version IS NULL THEN
    RAISE EXCEPTION 'MISSING_EXPECTED_VERSION: Fuer JM-Wettkaempfe ist p_expected_jm_version Pflicht.'
      USING ERRCODE = '22023';
  END IF;

  -- 3. Globale Lock-Reihenfolge Schritt 1: result_mail_inbox FOR UPDATE
  SELECT * INTO v_inbox
  FROM public.result_mail_inbox
  WHERE id = p_inbox_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'INBOX_ITEM_NOT_FOUND: Eintrag "%" nicht gefunden.', p_inbox_id
      USING ERRCODE = 'P0002';
  END IF;

  -- 4. RBAC inkl. strikter SMM-UND-RBAC (T30)
  v_prev_type := COALESCE(v_inbox.resolved_competition_type, v_inbox.detected_competition_type);

  IF v_prev_type = 'smm' OR p_competition_type = 'smm' THEN
    IF NOT (
      auth.has_role('admin'::public.app_role)
      OR (
        public.rbac_allows(ARRAY['resultate.manage'])
        AND public.rbac_allows(ARRAY['jahresmeisterschaft.manage'])
      )
    ) THEN
      RAISE EXCEPTION 'FORBIDDEN_SMM_DUAL_PERMISSION: Fuer SMM sind sowohl resultate.manage als auch jahresmeisterschaft.manage erforderlich.'
        USING ERRCODE = '42501';
    END IF;
  ELSE
    IF NOT public._result_mail_can_manage(p_competition_type) THEN
      RAISE EXCEPTION 'FORBIDDEN: Keine Schreibberechtigung fuer Wettkampftyp "%".', p_competition_type
        USING ERRCODE = '42501';
    END IF;
    IF v_prev_type <> 'unknown' AND NOT public._result_mail_can_manage(v_prev_type) THEN
      RAISE EXCEPTION 'FORBIDDEN: Keine Schreibberechtigung fuer bisherigen Wettkampftyp "%".', v_prev_type
        USING ERRCODE = '42501';
    END IF;
  END IF;

  IF p_competition_type = 'grenzland' AND COALESCE(p_sync_setups, false) THEN
    IF NOT (auth.has_role('admin'::public.app_role) OR public.rbac_allows(ARRAY['manager.manage'])) THEN
      RAISE EXCEPTION 'FORBIDDEN: Fuer Setup-Sync ist manager.manage erforderlich.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  -- 5. Token-Bindung & Statuswahrheit (B1, T28)
  IF EXISTS (
    SELECT 1 FROM public.result_mail_inbox
    WHERE idempotency_token = p_idempotency_token
      AND id <> p_inbox_id
  ) THEN
    RAISE EXCEPTION 'IDEMPOTENCY_TOKEN_BOUND_TO_OTHER_ITEM: Token ist bereits an einen anderen Inbox-Eintrag gebunden.'
      USING ERRCODE = '23505';
  END IF;

  IF v_inbox.status = 'approved_imported' THEN
    IF v_inbox.idempotency_token = p_idempotency_token THEN
      RETURN jsonb_build_object(
        'success', true,
        'already_imported', true,
        'idempotent_replay', true,
        'inbox_id', v_inbox.id,
        'status', 'approved_imported',
        'idempotency_token', v_inbox.idempotency_token,
        'imported_result_meta', v_inbox.imported_result_meta
      );
    END IF;
    RAISE EXCEPTION 'INBOX_ALREADY_IMPORTED: Dieser Inbox-Eintrag wurde bereits mit einem anderen Token verbucht.'
      USING ERRCODE = '23505';
  END IF;

  -- 6. Upload- & Storage-Bestaetigungs-Gate (B-03, T37)
  IF v_inbox.status = 'uploading' THEN
    RAISE EXCEPTION 'UPLOAD_NOT_CONFIRMED: Der Anhang wird noch hochgeladen und darf noch nicht freigegeben werden.'
      USING ERRCODE = '22023';
  END IF;

  IF v_inbox.status NOT IN ('pending', 'needs_review') THEN
    RAISE EXCEPTION 'INVALID_INBOX_STATUS: Freigabe im Status "%" nicht erlaubt.', v_inbox.status
      USING ERRCODE = '22023';
  END IF;

  IF v_inbox.storage_bucket IS DISTINCT FROM 'result-mail-inbox'
     OR v_inbox.storage_path IS NULL
     OR v_inbox.expected_storage_path IS NULL
     OR v_inbox.storage_path IS DISTINCT FROM v_inbox.expected_storage_path
     OR v_inbox.upload_confirmed_at IS NULL THEN
    RAISE EXCEPTION 'UPLOAD_NOT_CONFIRMED: Kein bestaetigter kanonischer Storage-Pfad vorhanden.'
      USING ERRCODE = '22023';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM storage.objects o
    WHERE o.bucket_id = 'result-mail-inbox'
      AND o.name = v_inbox.storage_path
  ) THEN
    RAISE EXCEPTION 'STORAGE_OBJECT_MISSING: Originaldatei "%" fehlt im privaten Storage-Bucket.', v_inbox.storage_path
      USING ERRCODE = '22023';
  END IF;

  -- 7. Saisonjahr-Abweichungspruefung
  v_season_info := public.get_active_season_info();
  v_active_year := CASE p_competition_type
    WHEN 'smm' THEN COALESCE(
      NULLIF(v_season_info->'contests'->'mannschaft'->>'active_year', '')::INTEGER,
      NULLIF(v_season_info->>'jm_active_year', '')::INTEGER
    )
    WHEN 'sgm' THEN NULLIF(v_season_info->'contests'->'gruppe'->>'active_year', '')::INTEGER
    WHEN 'grenzland' THEN NULLIF(v_season_info->'contests'->'grenzland'->>'active_year', '')::INTEGER
    ELSE NULLIF(v_season_info->>'jm_active_year', '')::INTEGER
  END;

  IF (v_inbox.detected_season_year IS NOT NULL AND p_season_year IS DISTINCT FROM v_inbox.detected_season_year)
     OR (v_active_year IS NOT NULL AND p_season_year IS DISTINCT FROM v_active_year) THEN
    v_year_override := true;
    IF NOT COALESCE(p_confirm_year_override, false) THEN
      RAISE EXCEPTION 'SEASON_YEAR_OVERRIDE_CONFIRMATION_REQUIRED: Jahr % weicht vom erkannten (%) oder aktiven Jahr (%) ab.',
        p_season_year,
        COALESCE(v_inbox.detected_season_year::TEXT, '-'),
        COALESCE(v_active_year::TEXT, '-')
        USING ERRCODE = '22023';
    END IF;
  END IF;

  -- 8. Atomare Delegation an Migration A (Lock-Reihenfolge: result_mail_inbox -> jm_seasons -> contest_seasons -> ...)
  IF p_competition_type = 'smm' THEN
    v_rounds := COALESCE(p_rounds, CASE WHEN v_inbox.detected_round IS NOT NULL THEN ARRAY[v_inbox.detected_round] ELSE NULL END);
    v_rpc_res := public.save_smm_results_atomic(
      p_season_year,
      'resultate_import',
      v_rounds,
      p_expected_results_version,
      p_expected_jm_version,
      p_entries
    );
  ELSIF p_competition_type = 'sgm' THEN
    v_rounds := COALESCE(p_rounds, ARRAY[1, 2, 3]);
    v_rpc_res := public.save_contest_results_atomic(
      'gruppe',
      p_season_year,
      p_expected_results_version,
      p_entries,
      v_rounds,
      false,
      NULL
    );
  ELSIF p_competition_type = 'grenzland' THEN
    v_rounds := COALESCE(p_rounds, ARRAY[1, 2, 3]);
    v_rpc_res := public.save_contest_results_atomic(
      'grenzland',
      p_season_year,
      p_expected_results_version,
      p_entries,
      v_rounds,
      COALESCE(p_sync_setups, false),
      p_expected_setup_version
    );
  ELSE
    v_rpc_res := public.save_jm_competition_results_atomic(
      p_season_year,
      p_competition_type,
      p_expected_jm_version,
      p_entries,
      COALESCE(p_allow_archived_window, false)
    );
  END IF;

  -- 9. Atomarer Abschluss & Audit
  v_email := COALESCE(
    NULLIF(current_setting('request.jwt.claims', true), '')::jsonb->>'email',
    (SELECT u.email FROM auth.users u WHERE u.id = v_uid),
    session_user
  );

  UPDATE public.result_mail_inbox
  SET status = 'approved_imported',
      idempotency_token = p_idempotency_token,
      imported_result_meta = v_rpc_res,
      approved_entries_snapshot = p_entries,
      resolved_competition_type = p_competition_type,
      resolved_season_year = p_season_year,
      resolved_round = CASE
        WHEN p_rounds IS NOT NULL AND array_length(p_rounds, 1) = 1 THEN p_rounds[1]
        ELSE resolved_round
      END,
      reviewed_by_uid = v_uid,
      reviewed_by_email = v_email,
      reviewed_at = now(),
      review_note = NULLIF(btrim(COALESCE(p_review_note, '')), ''),
      updated_at = now()
  WHERE id = v_inbox.id;

  INSERT INTO public.result_mail_audit_logs (
    inbox_id, message_id, action, old_status, new_status, details, actor_uid, actor_email
  ) VALUES (
    v_inbox.id, v_inbox.message_id, 'APPROVED_IMPORTED', v_inbox.status, 'approved_imported',
    jsonb_build_object(
      'competition_type', p_competition_type,
      'season_year', p_season_year,
      'detected_season_year', v_inbox.detected_season_year,
      'active_season_year', v_active_year,
      'season_year_override', v_year_override,
      'idempotency_token', p_idempotency_token,
      'sync_setups', COALESCE(p_sync_setups, false),
      'imported_result_meta', v_rpc_res,
      'review_note', NULLIF(btrim(COALESCE(p_review_note, '')), '')
    ),
    v_uid, v_email
  );

  RETURN jsonb_build_object(
    'success', true,
    'already_imported', false,
    'idempotent_replay', false,
    'inbox_id', v_inbox.id,
    'status', 'approved_imported',
    'idempotency_token', p_idempotency_token,
    'imported_result_meta', v_rpc_res
  );
END;
$$;

ALTER FUNCTION public.approve_result_mail_inbox(UUID, UUID, TEXT, INTEGER, JSONB, INTEGER[], BIGINT, BIGINT, BOOLEAN, BIGINT, BOOLEAN, BOOLEAN, TEXT) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.approve_result_mail_inbox(UUID, UUID, TEXT, INTEGER, JSONB, INTEGER[], BIGINT, BIGINT, BOOLEAN, BIGINT, BOOLEAN, BOOLEAN, TEXT) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.approve_result_mail_inbox(UUID, UUID, TEXT, INTEGER, JSONB, INTEGER[], BIGINT, BIGINT, BOOLEAN, BIGINT, BOOLEAN, BOOLEAN, TEXT) TO authenticated;

-- 6.2 reject_result_mail_inbox (B-07, T41)
CREATE OR REPLACE FUNCTION public.reject_result_mail_inbox(
  p_inbox_id UUID,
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
  v_inbox public.result_mail_inbox;
  v_comp TEXT;
  v_reason TEXT := btrim(COALESCE(p_reason, ''));
BEGIN
  IF v_uid IS NULL OR public.is_deactivated_admin(v_uid) THEN
    RAISE EXCEPTION 'Authentifizierung erforderlich.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_inbox
  FROM public.result_mail_inbox
  WHERE id = p_inbox_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'INBOX_ITEM_NOT_FOUND: Eintrag "%" nicht gefunden.', p_inbox_id
      USING ERRCODE = 'P0002';
  END IF;

  v_comp := COALESCE(v_inbox.resolved_competition_type, v_inbox.detected_competition_type);
  IF v_comp = 'smm' THEN
    IF NOT (
      auth.has_role('admin'::public.app_role)
      OR (
        public.rbac_allows(ARRAY['resultate.manage'])
        AND public.rbac_allows(ARRAY['jahresmeisterschaft.manage'])
      )
    ) THEN
      RAISE EXCEPTION 'FORBIDDEN_SMM_DUAL_PERMISSION: Fuer SMM sind sowohl resultate.manage als auch jahresmeisterschaft.manage erforderlich.'
        USING ERRCODE = '42501';
    END IF;
  ELSIF NOT public._result_mail_can_manage(v_comp) THEN
    RAISE EXCEPTION 'FORBIDDEN: Keine Berechtigung zum Ablehnen dieses Eintrags.'
      USING ERRCODE = '42501';
  END IF;

  -- B-07: Strikt nur 'pending' und 'needs_review' duerfen abgelehnt werden
  IF v_inbox.status NOT IN ('pending', 'needs_review') THEN
    RAISE EXCEPTION 'INVALID_INBOX_STATUS_FOR_REJECT: Ablehnen im Status "%" ist nicht erlaubt (erlaubt: pending, needs_review).',
      v_inbox.status
      USING ERRCODE = '22023';
  END IF;

  IF length(v_reason) < 3 THEN
    RAISE EXCEPTION 'INVALID_REASON: Bitte gib eine Begruendung mit mindestens 3 Zeichen an.'
      USING ERRCODE = '22023';
  END IF;

  v_email := COALESCE(
    NULLIF(current_setting('request.jwt.claims', true), '')::jsonb->>'email',
    (SELECT u.email FROM auth.users u WHERE u.id = v_uid),
    session_user
  );

  UPDATE public.result_mail_inbox
  SET status = 'rejected',
      reviewed_by_uid = v_uid,
      reviewed_by_email = v_email,
      reviewed_at = now(),
      review_note = v_reason,
      updated_at = now()
  WHERE id = v_inbox.id;

  INSERT INTO public.result_mail_audit_logs (
    inbox_id, message_id, action, old_status, new_status, details, actor_uid, actor_email
  ) VALUES (
    v_inbox.id, v_inbox.message_id, 'REJECTED', v_inbox.status, 'rejected',
    jsonb_build_object('reason', v_reason),
    v_uid, v_email
  );

  RETURN jsonb_build_object('success', true, 'inbox_id', v_inbox.id, 'status', 'rejected');
END;
$$;

ALTER FUNCTION public.reject_result_mail_inbox(UUID, TEXT) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.reject_result_mail_inbox(UUID, TEXT) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.reject_result_mail_inbox(UUID, TEXT) TO authenticated;

-- 6.3 reclassify_result_mail_inbox
CREATE OR REPLACE FUNCTION public.reclassify_result_mail_inbox(
  p_inbox_id UUID,
  p_competition_type TEXT,
  p_season_year INTEGER,
  p_note TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth', 'pg_temp'
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_email TEXT;
  v_inbox public.result_mail_inbox;
  v_prev_type TEXT;
BEGIN
  IF v_uid IS NULL OR public.is_deactivated_admin(v_uid) THEN
    RAISE EXCEPTION 'Authentifizierung erforderlich.' USING ERRCODE = '42501';
  END IF;

  IF p_competition_type NOT IN ('smm', 'sgm', 'grenzland', 'jm_verein', 'jm_verband', 'jm_kantonal', 'unknown') THEN
    RAISE EXCEPTION 'INVALID_COMPETITION: "%" ist nicht erlaubt.', COALESCE(p_competition_type, '<NULL>')
      USING ERRCODE = '22023';
  END IF;

  IF p_season_year IS NULL OR p_season_year < 2000 OR p_season_year > 2100 THEN
    RAISE EXCEPTION 'INVALID_SEASON_YEAR: Ungueltiges Jahr "%".', p_season_year
      USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_inbox
  FROM public.result_mail_inbox
  WHERE id = p_inbox_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'INBOX_ITEM_NOT_FOUND: Eintrag "%" nicht gefunden.', p_inbox_id
      USING ERRCODE = 'P0002';
  END IF;

  v_prev_type := COALESCE(v_inbox.resolved_competition_type, v_inbox.detected_competition_type);

  IF v_prev_type = 'smm' OR p_competition_type = 'smm' THEN
    IF NOT (
      auth.has_role('admin'::public.app_role)
      OR (
        public.rbac_allows(ARRAY['resultate.manage'])
        AND public.rbac_allows(ARRAY['jahresmeisterschaft.manage'])
      )
    ) THEN
      RAISE EXCEPTION 'FORBIDDEN_SMM_DUAL_PERMISSION: Fuer SMM sind sowohl resultate.manage als auch jahresmeisterschaft.manage erforderlich.'
        USING ERRCODE = '42501';
    END IF;
  ELSE
    IF v_prev_type <> 'unknown' AND NOT public._result_mail_can_manage(v_prev_type) THEN
      RAISE EXCEPTION 'FORBIDDEN: Keine Schreibberechtigung fuer bisherigen Typ "%".', v_prev_type
        USING ERRCODE = '42501';
    END IF;
    IF NOT public._result_mail_can_manage(p_competition_type) THEN
      RAISE EXCEPTION 'FORBIDDEN: Keine Schreibberechtigung fuer Zieltyp "%".', p_competition_type
        USING ERRCODE = '42501';
    END IF;
  END IF;

  IF v_inbox.status NOT IN ('pending', 'needs_review') THEN
    RAISE EXCEPTION 'INVALID_INBOX_STATUS: Reklassifikation im Status "%" nicht erlaubt.', v_inbox.status
      USING ERRCODE = '22023';
  END IF;

  v_email := COALESCE(
    NULLIF(current_setting('request.jwt.claims', true), '')::jsonb->>'email',
    (SELECT u.email FROM auth.users u WHERE u.id = v_uid),
    session_user
  );

  UPDATE public.result_mail_inbox
  SET resolved_competition_type = p_competition_type,
      resolved_season_year = p_season_year,
      review_note = COALESCE(NULLIF(btrim(COALESCE(p_note, '')), ''), review_note),
      updated_at = now()
  WHERE id = v_inbox.id;

  INSERT INTO public.result_mail_audit_logs (
    inbox_id, message_id, action, old_status, new_status, details, actor_uid, actor_email
  ) VALUES (
    v_inbox.id, v_inbox.message_id, 'RECLASSIFIED', v_inbox.status, v_inbox.status,
    jsonb_build_object(
      'old_competition_type', v_prev_type,
      'new_competition_type', p_competition_type,
      'old_season_year', COALESCE(v_inbox.resolved_season_year, v_inbox.detected_season_year),
      'new_season_year', p_season_year,
      'note', NULLIF(btrim(COALESCE(p_note, '')), '')
    ),
    v_uid, v_email
  );

  RETURN jsonb_build_object(
    'success', true,
    'inbox_id', v_inbox.id,
    'resolved_competition_type', p_competition_type,
    'resolved_season_year', p_season_year
  );
END;
$$;

ALTER FUNCTION public.reclassify_result_mail_inbox(UUID, TEXT, INTEGER, TEXT) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.reclassify_result_mail_inbox(UUID, TEXT, INTEGER, TEXT) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.reclassify_result_mail_inbox(UUID, TEXT, INTEGER, TEXT) TO authenticated;

-- 6.4 get_result_mail_inbox_status
CREATE OR REPLACE FUNCTION public.get_result_mail_inbox_status()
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
BEGIN
  IF NOT public._result_mail_can_view('unknown') THEN
    RAISE EXCEPTION 'Keine Berechtigung (resultate.view oder jahresmeisterschaft.view erforderlich).'
      USING ERRCODE = '42501';
  END IF;

  SELECT jobid, schedule, active INTO v_job
  FROM cron.job
  WHERE jobname = 'result-mail-ingest'
  LIMIT 1;

  SELECT started_at, finished_at, status, new_inbox_items, duplicate_items, rejected_attachments, error_message
  INTO v_last_run
  FROM public.result_mail_scan_runs
  ORDER BY started_at DESC
  LIMIT 1;

  SELECT COUNT(*)::INT INTO v_open_count
  FROM public.result_mail_inbox i
  WHERE i.status IN ('pending', 'needs_review')
    AND public._result_mail_can_view(COALESCE(i.resolved_competition_type, i.detected_competition_type));

  RETURN jsonb_build_object(
    'job_exists', v_job.jobid IS NOT NULL,
    'cron_active', COALESCE(v_job.active, false),
    'cron_schedule', COALESCE(v_job.schedule, '15 * * * *'),
    'open_count', v_open_count,
    'last_run', CASE WHEN v_last_run.started_at IS NOT NULL THEN jsonb_build_object(
      'started_at', v_last_run.started_at,
      'finished_at', v_last_run.finished_at,
      'status', v_last_run.status,
      'new_inbox_items', v_last_run.new_inbox_items,
      'duplicate_items', v_last_run.duplicate_items,
      'rejected_attachments', v_last_run.rejected_attachments,
      'error_message', v_last_run.error_message
    ) ELSE NULL END
  );
END;
$$;

ALTER FUNCTION public.get_result_mail_inbox_status() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.get_result_mail_inbox_status() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_result_mail_inbox_status() TO authenticated;

COMMIT;

-- ==============================================================================
-- 7. pg_cron: stuendlich zur Minute :15 (entzerrt von bank-mail-ingest um :05 */2)
-- ==============================================================================
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'result-mail-ingest') THEN
    PERFORM cron.unschedule('result-mail-ingest');
  END IF;

  PERFORM cron.schedule(
    'result-mail-ingest',
    '15 * * * *',
    $cmd$
      SELECT net.http_post(
        url := 'http://kong:8000/functions/v1/process-result-mails',
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'x-cron-secret', (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'result_mail_ingest_cron_secret' LIMIT 1)
        ),
        body := '{"trigger":"cron"}'::jsonb,
        timeout_milliseconds := 120000
      );
    $cmd$
  );
END $$;

NOTIFY pgrst, 'reload schema';
