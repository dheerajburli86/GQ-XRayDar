-- Hourly news editions for the home page news widget. One row per clock hour (UTC hour start): the headlines that were
-- shown in that hour, newest first, headlines first seen that hour flagged new. Kept indefinitely (about 30 KB a row),
-- so a person can page back through what the widget showed on earlier hours and days. Server-only (RLS, no policies).
create table if not exists public.tas_news_edition (
  hour timestamptz primary key,
  items jsonb not null,
  fresh int not null default 0,
  sources text[] not null default '{}',
  created_at timestamptz not null default now()
);
alter table public.tas_news_edition enable row level security;
