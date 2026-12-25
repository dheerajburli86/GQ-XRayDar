-- 25 Dec 2026: NSE's own daily index file (close, P/E, P/B, dividend yield), official month-end index weights, and what India's mutual funds hold.
create table if not exists public.tas_nse_index_day (name text not null, d date not null, close double precision, pe double precision, pb double precision, dy double precision, primary key (name, d));
create table if not exists public.tas_nse_index_file (d date primary key, req bigint, req_at timestamptz, tries int not null default 0, status text not null default 'due');
create table if not exists public.tas_index_weight (index_name text not null, d date not null, symbol text not null, name text, industry text, weight double precision not null, primary key (index_name, d, symbol));
create table if not exists public.tas_mf_holding (amc text not null, scheme text not null, d date not null, isin text not null, name text, industry text, weight double precision not null, value_cr double precision, instrument_id uuid, primary key (amc, scheme, d, isin));
create index if not exists tas_mf_holding_isin on public.tas_mf_holding (isin);
create table if not exists public.tas_mf_file (url text primary key, amc text not null, d date, status text not null, note text, schemes int, rows int, at timestamptz not null default now());
do $$ declare t text; begin foreach t in array array['tas_nse_index_day','tas_nse_index_file','tas_index_weight','tas_mf_holding','tas_mf_file'] loop execute format('alter table public.%I enable row level security', t); end loop; end $$;
-- the daily file, a few at a time, newest first; a day without a file (holiday) is asked three times and then left
create or replace function public.tas_nse_index_tick(p_n int default 6) returns text language plpgsql security definer set search_path = public as $f$
declare r record; n int := 0; today date := (now() at time zone 'Asia/Kolkata')::date; h jsonb := '{"User-Agent":"Mozilla/5.0","Accept":"text/csv,*/*"}';
begin
  insert into tas_nse_index_file(d) select g::date from generate_series(today - 10, today - (case when (now() at time zone 'Asia/Kolkata')::time < '18:30' then 1 else 0 end), '1 day') g where extract(isodow from g) < 6 on conflict do nothing;
  for r in select f.d, x.status_code s, x.content c, f.req from tas_nse_index_file f join net._http_response x on x.id = f.req where f.status = 'asked' loop
    if r.s = 200 and r.c like 'Index Name%' then
      insert into tas_nse_index_day select distinct on (nm) nm, r.d, nullif(regexp_replace(a[6], '[^0-9.]', '', 'g'), '')::float8, nullif(regexp_replace(a[11], '[^0-9.]', '', 'g'), '')::float8, nullif(regexp_replace(a[12], '[^0-9.]', '', 'g'), '')::float8, nullif(regexp_replace(a[13], '[^0-9.]', '', 'g'), '')::float8
        from (select btrim(split_part(l, ',', 1)) nm, string_to_array(l, ',') a from regexp_split_to_table(r.c, E'\r?\n') l where l not like 'Index Name%' and l like '%,%') z where nm <> '' and regexp_replace(a[6], '[^0-9.]', '', 'g') ~ '^\d*\.?\d+$'
        on conflict (name, d) do update set close = excluded.close, pe = excluded.pe, pb = excluded.pb, dy = excluded.dy;
      update tas_nse_index_file set status = 'ok', req = null where d = r.d;
    else update tas_nse_index_file set status = case when tries >= 3 then 'none' else 'due' end, req = null where d = r.d; end if;
    delete from net._http_response where id = r.req; n := n + 1;
  end loop;
  update tas_nse_index_file set status = case when tries >= 3 then 'none' else 'due' end, req = null where status = 'asked' and req_at < now() - interval '10 minutes';
  update tas_nse_index_file set status = 'asked', req_at = now(), tries = tries + 1, req = net.http_get('https://nsearchives.nseindia.com/content/indices/ind_close_all_' || to_char(d, 'DDMMYYYY') || '.csv', headers := h, timeout_milliseconds := 30000)
    where d in (select d from tas_nse_index_file where status = 'due' and (req_at is null or req_at < now() - interval '20 minutes') order by d desc limit p_n);
  return n || ' read';
end $f$;
revoke all on function public.tas_nse_index_tick(int) from public, anon, authenticated;
insert into public.tas_nse_index_file(d) select g::date from generate_series('2012-01-02'::date, (now() at time zone 'Asia/Kolkata')::date - 1, '1 day') g where extract(isodow from g) < 6 on conflict do nothing;
select cron.schedule('tas-nse-index', '* * * * *', 'select public.tas_nse_index_tick(8)');
