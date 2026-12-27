-- Large US mutual funds: daily prices with distributions added back (Yahoo Finance) and the holdings each fund files with the SEC. Read through ta-server only.
create table if not exists public.tas_us_fund (symbol text primary key, cat text not null, name text, dates date[], px float8[], nav float8, note text, px_at timestamptz, hold jsonb, hold_note text, hold_at timestamptz);
alter table public.tas_us_fund enable row level security;
