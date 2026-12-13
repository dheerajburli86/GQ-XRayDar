-- Market Macro Analytics: index level vs breadth (share of stocks above their 50- and 200-day simple averages),
-- on the last trading day of every month since Jan 2016, for India, the US and Global. Only tas_* objects are
-- written; instruments / price_history are read. Rebuilt by pg_cron (tas_mm_tick, every minute, chunked: the
-- 2-minute statement timeout forbids one long call).
--
-- Market cap on a past date = today's share count (market_cap_local / close on market_cap_as_of) x that day's close:
-- a constant-share ESTIMATE, the same convention the XRayDar engine uses. Global caps use today's local->USD ratio.
-- Universe = today's active, capped stocks (survivors), so delisted companies are missing from past months.

create table if not exists tas_mm_stock (
  market text not null, month date not null, instrument_id uuid not null,
  bar_date date not null, cap_local double precision, cap_usd double precision,
  a50 boolean, a200 boolean,
  primary key (market, month, instrument_id)
);
alter table tas_mm_stock enable row level security;

create table if not exists tas_macro_breadth (
  market text not null, month date not null, as_of date not null,
  threshold double precision not null, cap_ccy text not null,
  n200 int not null, a200 int not null, n50 int not null, a50 int not null,
  primary key (market, month, threshold)
);
alter table tas_macro_breadth enable row level security;

create table if not exists tas_macro_index (
  market text not null, symbol text not null, name text, month date not null, as_of date not null, close double precision not null,
  primary key (market, symbol, month)
);
alter table tas_macro_index enable row level security;

create table if not exists tas_mm_state (
  market text primary key, cursor uuid, full_run boolean not null default true,
  cycle_started timestamptz, cycle_done timestamptz, last_full timestamptz
);
alter table tas_mm_state enable row level security;

do $$ begin
  if not exists (select 1 from pg_policies where tablename = 'tas_macro_breadth' and policyname = 'tas_macro_breadth_read') then
    create policy tas_macro_breadth_read on tas_macro_breadth for select to anon, authenticated using (true);
  end if;
  if not exists (select 1 from pg_policies where tablename = 'tas_macro_index' and policyname = 'tas_macro_index_read') then
    create policy tas_macro_index_read on tas_macro_index for select to anon, authenticated using (true);
  end if;
end $$;

-- which instruments count as stocks of a market
create or replace function tas_mm_universe(p_market text) returns table (id uuid) language sql stable as $$
  select i.id from instruments i
  where i.is_active and i.market_cap_local > 0 and i.market_cap_usd > 0
    and case p_market
      when 'India' then i.universe = 'india_stocks'
        and coalesce(i.sector, '') not in ('ETF','INDEX','SOVEREIGN_BOND','GSEC_SDL','DEBT_INSTRUMENT','INVIT','PRE_MERGER_SPAC','NO_RECENT_TRADES')
      when 'US' then i.universe = 'us_stocks'
      when 'Global' then i.universe = 'global'
      else false end
$$;

-- one batch of instruments: last bar of each month, its 50/200-day SMA test and the estimated cap
create or replace function tas_mm_batch(p_market text, p_ids uuid[], p_from date) returns int language plpgsql as $$
declare n int;
begin
  with sh as (
    select i.id, i.market_cap_local / nullif(c.close, 0) as shares, i.market_cap_usd / i.market_cap_local as fx
    from instruments i
    cross join lateral (select p.close from price_history p where p.instrument_id = i.id
                        and p.date <= coalesce(i.market_cap_as_of, current_date) and p.close > 0
                        order by p.date desc limit 1) c
    where i.id = any(p_ids)
  ), b as (
    select p.instrument_id id, p.date, p.close::float8 c,
      avg(p.close::float8) over w200 s200, count(*) over w200 k200,
      avg(p.close::float8) over w50 s50, count(*) over w50 k50
    from price_history p
    where p.instrument_id = any(p_ids) and p.date >= p_from - 320 and p.close > 0
    window w200 as (partition by p.instrument_id order by p.date rows between 199 preceding and current row),
           w50 as (partition by p.instrument_id order by p.date rows between 49 preceding and current row)
  ), m as (
    select distinct on (id, date_trunc('month', date)) id, date_trunc('month', date)::date mon, date, c, s200, k200, s50, k50
    from b where date >= p_from order by id, date_trunc('month', date), date desc
  )
  insert into tas_mm_stock (market, month, instrument_id, bar_date, cap_local, cap_usd, a50, a200)
  select p_market, m.mon, m.id, m.date, m.c * sh.shares, m.c * sh.shares * sh.fx,
    case when m.k50 = 50 then m.c > m.s50 end, case when m.k200 = 200 then m.c > m.s200 end
  from m join sh on sh.id = m.id where sh.shares > 0
  on conflict (market, month, instrument_id) do update set bar_date = excluded.bar_date, cap_local = excluded.cap_local,
    cap_usd = excluded.cap_usd, a50 = excluded.a50, a200 = excluded.a200;
  get diagnostics n = row_count;
  return n;
end $$;

-- counts per month and cap threshold (India in rupees, US / Global in dollars)
create or replace function tas_mm_aggregate(p_market text) returns void language plpgsql as $$
declare th double precision[]; ccy text;
begin
  if p_market = 'India' then th := array[0, 500e7, 1000e7, 5000e7, 20000e7, 100000e7]; ccy := 'INR';
  else th := array[0, 300e6, 1e9, 2e9, 10e9, 50e9]; ccy := 'USD'; end if;
  -- upserts only (every month is recomputed from tas_mm_stock); instruments that left the universe never count
  insert into tas_macro_breadth (market, month, as_of, threshold, cap_ccy, n200, a200, n50, a50)
  with l as (select month, max(bar_date) asof from tas_mm_stock where market = p_market group by month),
  s as (
    select s.month, l.asof, case when p_market = 'India' then s.cap_local else s.cap_usd end cap, s.a50, s.a200
    from tas_mm_stock s join l using (month) join tas_mm_universe(p_market) u on u.id = s.instrument_id
    where s.market = p_market and s.bar_date >= l.asof - 10
  )
  select p_market, s.month, s.asof, t, ccy,
    count(*) filter (where s.a200 is not null and s.cap >= t), count(*) filter (where s.a200 and s.cap >= t),
    count(*) filter (where s.a50 is not null and s.cap >= t), count(*) filter (where s.a50 and s.cap >= t)
  from s cross join unnest(th) t group by s.month, s.asof, t
  on conflict (market, month, threshold) do update set as_of = excluded.as_of, cap_ccy = excluded.cap_ccy,
    n200 = excluded.n200, a200 = excluded.a200, n50 = excluded.n50, a50 = excluded.a50;

  -- the market's index lines, last bar of each month
  insert into tas_macro_index (market, symbol, name, month, as_of, close)
  select distinct on (i.symbol, date_trunc('month', p.date)) p_market, i.symbol, i.name, date_trunc('month', p.date)::date, p.date, p.close
  from instruments i join price_history p on p.instrument_id = i.id and p.date >= '2016-01-01' and p.close > 0
  where (p_market = 'India' and i.universe = 'india_indices' and i.symbol in ('NIFTY 50', 'NIFTY 500'))
     or (p_market = 'US' and i.universe = 'us_indices' and i.symbol = '^GSPC')
     or (p_market = 'Global' and i.universe = 'us_etfs' and i.symbol in ('ACWI', 'URTH'))
  order by i.symbol, date_trunc('month', p.date), p.date desc
  on conflict (market, symbol, month) do update set name = excluded.name, as_of = excluded.as_of, close = excluded.close;
end $$;

-- pg_cron: every minute, work ~45 s. A cycle runs every ~8 h; a FULL cycle (from Jan 2016) once a week,
-- otherwise only the last two months are recomputed.
create or replace function tas_mm_tick() returns text language plpgsql as $$
declare
  t0 timestamptz := clock_timestamp(); st tas_mm_state; mk text; ids uuid[]; done int := 0; frm date;
begin
  foreach mk in array array['India', 'US', 'Global'] loop
    insert into tas_mm_state (market) values (mk) on conflict do nothing;
  end loop;
  foreach mk in array array['India', 'US', 'Global'] loop
    select * into st from tas_mm_state where market = mk for update;
    if st.cycle_started is null or (st.cycle_done is not null and st.cycle_done >= st.cycle_started and now() - st.cycle_started > interval '8 hours') then
      update tas_mm_state set cycle_started = now(), cursor = null,
        full_run = (last_full is null or now() - last_full > interval '7 days') where market = mk returning * into st;
    end if;
    if st.cycle_done is not null and st.cycle_done >= st.cycle_started then continue; end if;
    frm := case when st.full_run then date '2016-01-01' else (date_trunc('month', current_date) - interval '1 month')::date end;
    loop
      exit when clock_timestamp() - t0 > interval '45 seconds';
      select array_agg(id order by id) into ids from (
        select u.id from tas_mm_universe(mk) u where st.cursor is null or u.id > st.cursor order by u.id limit 150) x;
      if ids is null then
        perform tas_mm_aggregate(mk);
        update tas_mm_state set cycle_done = now(), last_full = case when full_run then now() else last_full end where market = mk;
        exit;
      end if;
      done := done + tas_mm_batch(mk, ids, frm);
      st.cursor := ids[array_length(ids, 1)];
      update tas_mm_state set cursor = st.cursor where market = mk;
    end loop;
    exit when clock_timestamp() - t0 > interval '45 seconds';
  end loop;
  return done || ' rows';
end $$;

do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') and not exists (select 1 from cron.job where jobname = 'tas-macro-breadth') then
    perform cron.schedule('tas-macro-breadth', '* * * * *', 'select tas_mm_tick()');
  end if;
end $$;
