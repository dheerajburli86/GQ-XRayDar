-- GQ Chat profiles (Shankar Sir, Dec 2026): a unique @username (Telegram-style, so people can be found without
-- giving out an email), an optional phone number (only ever matched exactly, never shown to anyone else) and a
-- profile photo (a small JPEG data URL, about 10 KB, served by /api/avatar/:id).
alter table public.tas_user add column if not exists username text;
alter table public.tas_user add column if not exists phone text;
alter table public.tas_user add column if not exists avatar text;
alter table public.tas_user add column if not exists avatar_at timestamptz;
create unique index if not exists tas_user_username_key on public.tas_user (lower(username)) where username is not null;
create index if not exists tas_user_phone_idx on public.tas_user (phone) where phone is not null;
