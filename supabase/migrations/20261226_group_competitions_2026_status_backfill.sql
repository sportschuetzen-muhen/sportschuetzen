-- ==============================================================================
-- Migration: 20261226_group_competitions_2026_status_backfill.sql
-- Produktive Datenbereinigung (ERST nach erfolgreicher Prüfung von
-- 20261226_group_competitions_1301_guards_and_rpc.sql ausführen!):
--   - Synchronisiert group_competitions.status für alle Einträge des Jahres 2026
--     über die atomare Funktion public.sync_group_competition_status(id).
--   - Abschlussbuchung 2025 (accounting_journal.id = 215) bleibt unangetastet.
--   - Jahresabschluss 2026 wird NICHT ausgelöst.
--   - Keine direkte SQL-Buchung für Raphael Läuppi (JB-26-0582).
-- ==============================================================================

BEGIN;

SELECT
  id,
  anlass_name,
  status AS old_status,
  public.sync_group_competition_status(id) AS new_status
FROM public.group_competitions
WHERE jahr = 2026
ORDER BY anlass_name;

COMMIT;
