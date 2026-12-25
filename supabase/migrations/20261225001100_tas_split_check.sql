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
