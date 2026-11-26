-- =============================================================================
-- Promised follow-up dates: the day a lead said they'd pay, join or get back in
-- touch ("Friday when I get paid", "wait til oct 30"). Detected by the conversation
-- classifier, shown on Admin > Follow-ups and on each client's Follow-ups page,
-- dismissed with "Done". (lib/promised-followups.ts)
--
-- Separate from start_on/start_note, which belong to the starting_later tag and are
-- cleared whenever that tag changes. These columns change only when the lead names a
-- new date, a person edits or dismisses it, or the conversation is reset.
--
-- Access needs no new policy: conversations already lets an owner update their own
-- rows and the superadmin overlay covers every row.
--
-- DEPLOY ORDER: either way round. Before this runs the webhook logs a failed write
-- and carries on, and the Follow-ups lists show a "not switched on yet" note.
-- LOCKING: nullable columns with no default are metadata-only, but ALTER still takes
-- a brief lock on conversations, which every DM touches. lock_timeout makes it fail
-- fast instead of queueing; if it times out, nothing changed - run it again.
--
-- HOW TO RUN: paste the whole file into the Supabase SQL editor and run it once.
-- Safe to run again.
-- ROLLBACK:
--   drop index if exists public.conversations_follow_up_open_idx;
--   alter table public.conversations drop column if exists follow_up_on,
--     drop column if exists follow_up_note, drop column if exists follow_up_done_at;
-- =============================================================================

begin;
set local lock_timeout = '5s';

alter table public.conversations
  add column if not exists follow_up_on date,
  add column if not exists follow_up_note text,
  add column if not exists follow_up_done_at timestamptz;

-- The lists read only open promises, ordered by date.
create index if not exists conversations_follow_up_open_idx
  on public.conversations (follow_up_on)
  where follow_up_on is not null and follow_up_done_at is null;

commit;

-- VERIFY (should return 3 rows):
-- select column_name, data_type from information_schema.columns
--  where table_schema = 'public' and table_name = 'conversations'
--    and column_name like 'follow_up_%';
