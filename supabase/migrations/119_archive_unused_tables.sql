-- Put away tables nothing uses: 18 one-off backup copies and 13 empty tables.
--
-- They move to a schema called "archive", which the apps and the public API can't
-- see. Nothing is deleted. Each was checked on 28 Dec 2026: no app, script,
-- scheduled job, view or other table uses it, and the empty ones hold 0 rows.
-- (music_daily_compliance() reads music_heartbeats and is moved with it.)
--
-- Three more empty tables stay where they are because a till on an old app version
-- may still ask for them: pos_promotions, pos_register_layouts, terminal_diagnostics.
--
-- APPLIED to production (kqdcdhpnyuwrxqhbuyfl) 29 Dec 2026, 01:18 MYT, on Ammar's go.
-- Read back after: 31 tables moved, none deleted.
-- Copy kept at supabase/migrations/119_archive_unused_tables.sql.
--
-- Independent of the code.
--
-- Undo: for each table below, ALTER TABLE archive.<name> SET SCHEMA public; and
--   ALTER FUNCTION archive.music_daily_compliance(integer) SET SCHEMA public;

BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE SCHEMA IF NOT EXISTS archive;
REVOKE ALL ON SCHEMA archive FROM PUBLIC;

-- Stops if one of the "empty" tables has been used since.
DO $$
DECLARE
  t text; used boolean;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'CompetitorSnapshot',
    'GeoRankSnapshot',
    'advisor_messages',
    'fin_user_roles',
    'hr_employee_child_relief',
    'hr_employee_family',
    'music_alerts',
    'music_devices',
    'music_heartbeats',
    'music_playlist_tracks',
    'music_playlists',
    'music_schedules',
    'music_tracks'
  ] LOOP
    EXECUTE format('SELECT EXISTS (SELECT 1 FROM public.%I)', t) INTO used;
    IF used THEN RAISE EXCEPTION '% is no longer empty. Nothing moved.', t; END IF;
  END LOOP;
END $$;

-- Backup copies
ALTER TABLE public._outlet_settings_backup SET SCHEMA archive;
ALTER TABLE public._outlets_backup SET SCHEMA archive;
ALTER TABLE public.celebration_overlap_removed_20260831 SET SCHEMA archive;
ALTER TABLE public.loop_assignments_quarantine_20260624 SET SCHEMA archive;
ALTER TABLE public.member_brands_adj_20260606 SET SCHEMA archive;
ALTER TABLE public.member_brands_adj_20260615 SET SCHEMA archive;
ALTER TABLE public.member_brands_ghost_archive_20260803 SET SCHEMA archive;
ALTER TABLE public.member_brands_tier_restore_20261111 SET SCHEMA archive;
ALTER TABLE public.members_ghost_archive_20260803 SET SCHEMA archive;
ALTER TABLE public.point_txn_deleted_20260606 SET SCHEMA archive;
ALTER TABLE public.point_txn_deleted_20260615 SET SCHEMA archive;
ALTER TABLE public.pos_order_items_backup_20260606 SET SCHEMA archive;
ALTER TABLE public.pos_order_payments_backup_20260606 SET SCHEMA archive;
ALTER TABLE public.pos_orders_backup_20260606 SET SCHEMA archive;
ALTER TABLE public.pos_pair_events_backup_20260606 SET SCHEMA archive;
ALTER TABLE public.pos_shifts_backup_20260606 SET SCHEMA archive;
ALTER TABLE public.poster_state_before_merdeka_20260831 SET SCHEMA archive;
ALTER TABLE public.splash_posters_merdeka_restore_20260830 SET SCHEMA archive;

-- Empty
ALTER TABLE public."CompetitorSnapshot" SET SCHEMA archive;
ALTER TABLE public."GeoRankSnapshot" SET SCHEMA archive;
ALTER TABLE public.advisor_messages SET SCHEMA archive;
ALTER TABLE public.fin_user_roles SET SCHEMA archive;
ALTER TABLE public.hr_employee_child_relief SET SCHEMA archive;
ALTER TABLE public.hr_employee_family SET SCHEMA archive;
ALTER TABLE public.music_alerts SET SCHEMA archive;
ALTER TABLE public.music_devices SET SCHEMA archive;
ALTER TABLE public.music_heartbeats SET SCHEMA archive;
ALTER TABLE public.music_playlist_tracks SET SCHEMA archive;
ALTER TABLE public.music_playlists SET SCHEMA archive;
ALTER TABLE public.music_schedules SET SCHEMA archive;
ALTER TABLE public.music_tracks SET SCHEMA archive;
ALTER FUNCTION public.music_daily_compliance(integer) SET SCHEMA archive;

COMMIT;
