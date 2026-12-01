-- Migration 147: KI-Modell-Konfiguration fuer Worker-Read-Through & Workers-AI-Seed freigeben
-- 1. Unkritische AI-Konfigurations-Keys in system_app_configs_public_read fuer anon (Worker-Cold-Start / Standblatt-OCR ohne User-JWT) freigeben
DROP POLICY IF EXISTS "system_app_configs_public_read" ON public.system_app_configs;

CREATE POLICY "system_app_configs_public_read"
  ON public.system_app_configs FOR SELECT
  TO anon
  USING (
    key IN (
      'active_festkasse_event_id',
      'festkasse_printer_cert',
      'member_schichtplan_enabled',
      'member_festkasse_enabled',
      'onesignal_app_id',
      'ai_model_health',
      'ai_primary_model',
      'ai_workers_models'
    )
  );

-- 2. Initial-Seed fuer Cloudflare Workers AI Modelle
INSERT INTO public.system_app_configs (key, value, description, category, updated_at)
VALUES (
  'ai_workers_models',
  '{"archiv_fallback":["@cf/google/gemma-4-26b-a4b-it","@cf/qwen/qwen3.8-27b"],"vision":"@cf/meta/llama-3.2-11b-vision-instruct","whisper":["@cf/openai/whisper-large-v3-turbo","@cf/openai/whisper"]}',
  'Cloudflare Workers AI Modell-Konfiguration (Archiv-Fallback, Vision, Whisper)',
  'ai_system',
  NOW()
)
ON CONFLICT (key) DO NOTHING;
