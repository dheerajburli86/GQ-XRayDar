-- Intraday bars built by the TA server from the heatmap's live feeds (india-live: Zerodha Kite; us-live: Massive).
-- One row per instrument, session and 15-minute chunk; bars = float32 [slot, open, high, low, close, volume] x n,
-- slot = minutes since the market's open. Written only by server/lib/live.mjs; kept 5 calendar days.
create table if not exists tas_intraday (
  instrument_id uuid not null,
  session       date not null,
  market        text not null check (market in ('IN', 'US')),
  chunk         smallint not null,
  bars          bytea not null,
  updated_at    timestamptz not null default now(),
  primary key (instrument_id, session, chunk)
);
create index if not exists tas_intraday_market_session on tas_intraday (market, session);
alter table tas_intraday enable row level security;   -- server only: no policies
