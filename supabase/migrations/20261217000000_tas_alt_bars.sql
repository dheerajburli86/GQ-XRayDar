-- Daily history of the OTHER exchange for a dual-listed Indian stock (owner's list 44g, 17 Dec 2026).
-- price_history holds one exchange per stock (the one its Kite token is on). When a person picks the other exchange for a chart,
-- the server fetches that exchange's end-of-day history once (FMP, symbol.NS / symbol.BO) and keeps it here. XRayDar writes only tas_*.
create table if not exists tas_alt_bars (
  instrument_id uuid not null,
  exchange text not null check (exchange in ('NSE', 'BSE')),
  date date not null,
  open double precision, high double precision, low double precision,
  close double precision not null,
  volume double precision,
  primary key (instrument_id, exchange, date)
);
create table if not exists tas_alt_meta (
  instrument_id uuid not null,
  exchange text not null check (exchange in ('NSE', 'BSE')),
  fetched_at timestamptz not null default now(),
  symbol text, source text,
  rows integer not null default 0, first_date date, last_date date,
  error text,
  primary key (instrument_id, exchange)
);
alter table tas_alt_bars enable row level security;
alter table tas_alt_meta enable row level security;
