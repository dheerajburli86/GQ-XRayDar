-- WhatsApp-style chat and GQ Bot in conversations (Shankar Sir, 2026-11-29).
--   tas_room.bot_*      GQ Bot added to a conversation: who connected it (their GQ Agent access, limited to market
--                       data and the web in chats), and whether it answers only when @mentioned or reads every message.
--   tas_message.bot     a message written by GQ Bot (user_id is null for those).
--   tas_message.reply_to  the message this one quotes (WhatsApp "reply").
--   tas_message.reactions {emoji: [user ids]}.
-- Server-only like the rest of the community tables (RLS on, no policies).
alter table tas_room add column if not exists bot_on boolean not null default false;
alter table tas_room add column if not exists bot_mode text not null default 'mention';
alter table tas_room add column if not exists bot_by uuid references tas_user(id) on delete set null;
alter table tas_room add column if not exists bot_since timestamptz;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'tas_room_bot_mode_check') then
    alter table tas_room add constraint tas_room_bot_mode_check check (bot_mode in ('mention', 'all'));
  end if;
end $$;

alter table tas_message add column if not exists bot boolean not null default false;
alter table tas_message add column if not exists reply_to bigint references tas_message(id) on delete set null;
alter table tas_message add column if not exists reactions jsonb not null default '{}'::jsonb;
create index if not exists tas_message_bot_room on tas_message (room_id, created_at) where bot;
