-- ==============================================================================
-- 20261227_onesignal_switch_sportschuetzen_muhen.sql
-- Umstellung auf die OneSignal-App "Sportschuetzen_Muhen"
-- App ID: fe30b2b7-1dcb-43e9-8e39-b1870d1a6815
-- Hinweis: Alter REST API Key (zur bisherigen App 1a084ef4-...) wird geleert,
-- damit bis zum Eintragen des neuen Keys im Vorstandsportal der sichere
-- Simulationsmodus greift und keine Fehlversuche mit dem falschen Key auftreten.
-- ==============================================================================

INSERT INTO public.system_app_configs (key, value, description, category, updated_at)
VALUES
    (
        'onesignal_app_id',
        'fe30b2b7-1dcb-43e9-8e39-b1870d1a6815',
        'OneSignal App ID für Sportschützen Muhen Web-App & Portal (Sportschuetzen_Muhen)',
        'onesignal',
        now()
    ),
    (
        'onesignal_rest_api_key',
        '',
        'OneSignal REST API Key für serverseitigen Push-Versand (App Sportschuetzen_Muhen)',
        'onesignal',
        now()
    )
ON CONFLICT (key) DO UPDATE
SET
    value = EXCLUDED.value,
    description = EXCLUDED.description,
    category = EXCLUDED.category,
    updated_at = now();
