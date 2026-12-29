-- Phase 5 / SEC-036 Abschluss: Entfernt anonyme EXECUTE-Rechte auf der abgelösten Legacy-Cron-RPC
BEGIN;
REVOKE EXECUTE ON FUNCTION public.record_ai_model_health_cron(text, jsonb, text, boolean, text, text) FROM PUBLIC, anon;
COMMIT;
