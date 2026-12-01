-- People connect their own bots (e.g. Grok bots) to GQ Chat. A bot is added to a conversation by a member; it then
-- receives every message there (by polling /api/bot/v1/updates or by webhook) and can post. Everyone in the chat sees
-- that it joined. Server-only: RLS on, no policies. Tokens are stored as sha256 hashes.
create table if not exists tas_ext_bot (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references tas_user(id) on delete cascade,
  name text not null,
  description text,
  token_hash text not null unique,
  token_hint text not null,
  webhook_url text,
  webhook_secret text not null,
  created_at timestamptz not null default now(),
  revoked_at timestamptz,
  last_seen_at timestamptz,
  last_webhook_error text
);
create index if not exists tas_ext_bot_owner on tas_ext_bot (owner_id);
create table if not exists tas_room_ext_bot (
  room_id uuid not null references tas_room(id) on delete cascade,
  bot_id uuid not null references tas_ext_bot(id) on delete cascade,
  added_by uuid references tas_user(id) on delete set null,
  added_at timestamptz not null default now(),
  primary key (room_id, bot_id)
);
create index if not exists tas_room_ext_bot_bot on tas_room_ext_bot (bot_id);
alter table tas_message add column if not exists ext_bot_id uuid references tas_ext_bot(id) on delete set null;
create index if not exists tas_message_room_id on tas_message (room_id, id);
alter table tas_ext_bot enable row level security;
alter table tas_room_ext_bot enable row level security;
