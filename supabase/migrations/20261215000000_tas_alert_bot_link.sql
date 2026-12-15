-- Watchlist / portfolio alert bots: which Telegram chat (a person's DM with the bot, or their own channel) gets
-- each bot's alerts (server/lib/alertBots.mjs). Server-only.
create table if not exists tas_alert_bot_link (
  user_id uuid not null references tas_user(id) on delete cascade,
  bot text not null check (bot in ('watch', 'portfolio')),
  chat_id text not null,
  name text,
  updated_at timestamptz not null default now(),
  primary key (user_id, bot)
);
alter table tas_alert_bot_link enable row level security;
