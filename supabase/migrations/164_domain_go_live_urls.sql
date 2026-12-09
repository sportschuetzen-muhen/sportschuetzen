-- =============================================================================
-- 164: Domain-Go-Live Variante A (3-Domain-Architektur) – rental_settings URLs
-- =============================================================================
-- WICHTIG / SPERRVERMERK:
-- Diese Migration ist im Repository vorbereitet, darf aber ERST auf CT 117
-- ausgeführt werden, nachdem alle drei Domains via DNS + HTTPS erreichbar
-- und alle Abnahmetests (inkl. Cloudflare Pages & Login/Redirect) bestanden
-- sind sowie eine ausdrückliche Freigabe vorliegt!
-- =============================================================================

UPDATE public.rental_settings
   SET setting_value = 'https://sportschuetzen-muhen.ch/storno_feedback',
       updated_at    = now()
 WHERE setting_key = 'feedback_base_url';

INSERT INTO public.rental_settings (setting_key, setting_value, description)
VALUES (
  'feedback_base_url',
  'https://sportschuetzen-muhen.ch/storno_feedback',
  'Basis-URL für Storno-Rückmeldung'
)
ON CONFLICT (setting_key) DO NOTHING;

UPDATE public.rental_settings
   SET setting_value = 'https://app.sportschuetzen-muhen.ch/icons/icon-512.png',
       updated_at    = now()
 WHERE setting_key = 'logo_url';

INSERT INTO public.rental_settings (setting_key, setting_value, description)
VALUES (
  'logo_url',
  'https://app.sportschuetzen-muhen.ch/icons/icon-512.png',
  'Logo URL für Mail-Header'
)
ON CONFLICT (setting_key) DO NOTHING;
