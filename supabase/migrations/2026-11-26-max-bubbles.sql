-- =============================================================================
-- Per-chatbot cap on how many separate DMs one AI reply is split into
-- (chatbots.max_bubbles). null = the platform default (MAX_BUBBLES env, 6).
-- 1 = every reply goes out as ONE message. Set from the admin "Messages per reply"
-- control on the chatbot Overview tab. (lib/message-split.ts resolveMaxBubbles.)
--
-- DEPLOY ORDER: either way round. The webhook and the chatbot page read chatbots
-- with select("*"), so a missing column reads as the default and the control stays
-- hidden until this has run.
--
-- HOW TO RUN: paste the whole file into the Supabase SQL editor and run it. Safe to
-- run again.
-- ROLLBACK: alter table public.chatbots drop column if exists max_bubbles;
-- =============================================================================

begin;
set local lock_timeout = '5s';

alter table public.chatbots
  add column if not exists max_bubbles integer;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'chatbots_max_bubbles_range'
  ) then
    alter table public.chatbots
      add constraint chatbots_max_bubbles_range
      check (max_bubbles is null or (max_bubbles between 1 and 10));
  end if;
end $$;

commit;

-- VERIFY (should return one row, data_type integer, no default):
-- select column_name, data_type, column_default
-- from information_schema.columns
-- where table_schema = 'public' and table_name = 'chatbots' and column_name = 'max_bubbles';
