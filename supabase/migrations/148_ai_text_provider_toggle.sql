-- Migration 148: Umschaltbarer KI-Text-Anbieter (workers_ai vs. gemini)
-- 1. Unkritischen Key ai_text_provider fuer anon-Read-Through im Worker freigeben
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
      'ai_workers_models',
      'ai_text_provider'
    )
  );

-- 2. Initial-Seed: Cloudflare Workers AI als primaerer Text-Anbieter zum Testen
INSERT INTO public.system_app_configs (key, value, description, category, updated_at)
VALUES (
  'ai_text_provider',
  'workers_ai',
  'Primärer KI-Anbieter für reine Text-Aufgaben (workers_ai oder gemini); Bilder/OCR/PDF nutzen immer Gemini',
  'ai_system',
  NOW()
)
ON CONFLICT (key) DO NOTHING;
