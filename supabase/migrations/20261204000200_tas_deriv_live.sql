-- Live derivatives from Kite (server/lib/kiteDeriv.mjs): each underlying's session on NSE F&O, BSE F&O, MCX and
-- currency (every 15 minutes and at the close) and the minute series of PCR / OI / ATM IV.
create table if not exists tas_deriv_snapshot (
  und text not null,            -- NIFTY (NSE F&O keeps the bare name), BFO:SENSEX, MCX:CRUDEOIL, CDS:USDINR ...
  exch text not null,
  date date not null,
  kind text,
  spot double precision,
  lot double precision,
  data jsonb not null,          -- engine/deriv/codec.js encodeDay
  updated_at timestamptz not null default now(),
  primary key (und, date)
);
create index if not exists tas_deriv_snapshot_date on tas_deriv_snapshot (date);
create table if not exists tas_deriv_series (
  und text not null,
  date date not null,
  pts jsonb not null,           -- [{t, spot, fut, ceOi, peOi, pcrOi, pcrVol, atmIv, ceVol, peVol}]
  updated_at timestamptz not null default now(),
  primary key (und, date)
);
alter table tas_deriv_snapshot enable row level security;
alter table tas_deriv_series enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where tablename = 'tas_deriv_snapshot' and policyname = 'tas_deriv_snapshot_read') then
    create policy tas_deriv_snapshot_read on tas_deriv_snapshot for select to anon, authenticated using (true);
  end if;
  if not exists (select 1 from pg_policies where tablename = 'tas_deriv_series' and policyname = 'tas_deriv_series_read') then
    create policy tas_deriv_series_read on tas_deriv_series for select to anon, authenticated using (true);
  end if;
end $$;
