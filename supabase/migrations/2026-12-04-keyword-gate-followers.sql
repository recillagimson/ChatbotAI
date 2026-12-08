-- Per-chatbot switch: on a keyword-only bot (keyword_gate_enabled), does a contact with a
-- recorded Instagram follow (instagram_follows, written by the "Say hi to new followers"
-- External Request) get answered without a keyword? Default TRUE = today's behavior for
-- every bot. Turn it off for an account that wants its followers kept behind the keyword
-- like everyone else. Safe to apply before or after the app deploy: the webhook reads a
-- missing column as true, and the settings form only writes it once it exists.
alter table public.chatbots
  add column if not exists keyword_gate_followers boolean not null default true;

-- Teardown:
-- alter table public.chatbots drop column if exists keyword_gate_followers;
