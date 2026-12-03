-- Live derivatives feed (2026-12-03). Written by the heatmap's india-live service over its EXISTING Kite session
-- (a third ticker socket, no second login); XRayDar only reads. Market data, readable like tas_fo_chain.
create table if not exists tas_fo_live (
  token        bigint primary key,
  exchange     text not null,            -- NFO | MCX
  symbol       text not null,            -- Kite tradingsymbol
  underlying   text not null,            -- NIFTY, BANKNIFTY, GOLD, SILVER
  kind         text not null,            -- FUT | CE | PE
  expiry       date,
  strike       numeric,
  lot_size     integer,
  ltp          numeric,
  last_qty     integer,
  avg_price    numeric,
  volume       bigint,
  oi           bigint,
  oi_day_high  bigint,
  oi_day_low   bigint,
  buy_qty      bigint,
  sell_qty     bigint,
  open numeric, high numeric, low numeric, prev_close numeric,
  depth        jsonb,                    -- {buy:[{price,quantity,orders}x5], sell:[...]}
  last_trade_at timestamptz,
  updated_at   timestamptz not null default now()
);
create index if not exists tas_fo_live_und on tas_fo_live (underlying, expiry, strike);
alter table tas_fo_live enable row level security;
drop policy if exists tas_fo_live_read on tas_fo_live;
create policy tas_fo_live_read on tas_fo_live for select to anon, authenticated using (true);

-- Trade prints for the futures (one row per change of last trade time), kept 2 days.
create table if not exists tas_fo_tape (
  id        bigserial primary key,
  token     bigint not null,
  symbol    text not null,
  traded_at timestamptz not null,
  price     numeric not null,
  qty       integer,
  volume    bigint
);
create index if not exists tas_fo_tape_tok on tas_fo_tape (token, traded_at desc);
alter table tas_fo_tape enable row level security;
drop policy if exists tas_fo_tape_read on tas_fo_tape;
create policy tas_fo_tape_read on tas_fo_tape for select to anon, authenticated using (true);
