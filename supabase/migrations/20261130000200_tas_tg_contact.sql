-- People who pressed Start on the XRayDar Telegram bot, so they can be reached by @username.
-- Server-only (RLS on, no policies). Telegram bots cannot message a username that never started the bot.
create table if not exists tas_tg_contact (
  tg_user_id text primary key,
  chat_id    text not null,
  username   text not null,
  name       text,
  updated_at timestamptz not null default now()
);
create index if not exists tas_tg_contact_username on tas_tg_contact (username);
alter table tas_tg_contact enable row level security;
