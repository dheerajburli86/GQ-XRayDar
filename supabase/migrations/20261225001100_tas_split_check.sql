-- One-day jumps in the stored prices, checked against an outside split record before anything is restated. tas_split_backup keeps every bar as it was.
create table if not exists public.tas_split_check (instrument_id uuid, symbol text, universe text, country text, yahoo text, d date, prev_d date, prev_close numeric, close numeric, ratio numeric, req bigint, split_date date, split_factor numeric, note text, primary key (instrument_id, d));
create table if not exists public.tas_split_backup (instrument_id uuid, date date, row jsonb, factor numeric, at timestamptz default now(), primary key (instrument_id, date));
alter table public.tas_split_check enable row level security; alter table public.tas_split_backup enable row level security;
revoke all on public.tas_split_check, public.tas_split_backup from anon, authenticated;
create or replace function public.tas_split_scan(p_uni text, p_from date, p_mod int, p_rem int) returns int language plpgsql set search_path = public set statement_timeout = '115s' as $f$
declare r record; n int := 0; m int;
begin
  for r in select id, symbol, universe, country from instruments where universe = p_uni and is_active and abs(hashtext(id::text)) % p_mod = p_rem loop
    insert into tas_split_check (instrument_id, symbol, universe, country, yahoo, d, prev_d, prev_close, close, ratio)
    select r.id, r.symbol, r.universe, r.country, case when p_uni like 'us%' then replace(r.symbol, '.', '-') end, date, pd, p, close, close / p
    from (select date, close, lag(close) over (order by date) p, lag(date) over (order by date) pd from price_history where instrument_id = r.id and date >= p_from) z
    where p > 0 and close > 0 and (close / p < 0.72 or close / p > 1.45) on conflict do nothing;
    get diagnostics m = row_count; n := n + m;
  end loop; return n;
end $f$;
revoke all on function public.tas_split_scan(text, date, int, int) from public, anon, authenticated;
-- Restates the bars before every confirmed split (price / factor, volume x factor), keeping the old bar first. A stock is done once: a bar already in the backup is not touched again.
create or replace function public.tas_split_apply(p_uni text) returns table (stocks int, bars int) language plpgsql set search_path = public set statement_timeout = '170s' as $f$
begin
  return query
  with s as (select instrument_id, d, split_factor f from tas_split_check where universe = p_uni and split_factor > 0 and note is distinct from 'done'),
  h as (select p.*, (select exp(sum(ln(s.f))) from s where s.instrument_id = p.instrument_id and s.d > p.date) k from price_history p where p.instrument_id in (select instrument_id from s)),
  b as (insert into tas_split_backup (instrument_id, date, row, factor) select instrument_id, date, jsonb_build_object('open', open, 'high', high, 'low', low, 'close', close, 'volume', volume, 'last_price', last_price), k from h where k is not null on conflict do nothing returning instrument_id, date, factor),
  u as (update price_history p set open = round(p.open / b.factor, 6), high = round(p.high / b.factor, 6), low = round(p.low / b.factor, 6), close = round(p.close / b.factor, 6), last_price = round(p.last_price / b.factor, 6), volume = round(p.volume * b.factor)::bigint
    from b where p.instrument_id = b.instrument_id and p.date = b.date returning p.instrument_id)
  select count(distinct instrument_id)::int, count(*)::int from u;
  update tas_split_check set note = 'done' where universe = p_uni and split_factor > 0;
end $f$;
revoke all on function public.tas_split_apply(text) from public, anon, authenticated;
