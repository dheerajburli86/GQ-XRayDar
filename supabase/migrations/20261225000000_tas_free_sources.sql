-- Free official sources: India macro series (MoSPI, OECD), insider trades (NSE, one company at a time) and large-shareholder disclosures (NSE SAST Reg 29).
create table if not exists public.tas_macro_point (k text not null, d date not null, v float8 not null, at timestamptz not null default now(), primary key (k, d));
create table if not exists public.tas_insider (id text primary key, symbol text not null, instrument_id uuid, name text, at timestamptz, from_d date, to_d date, cat text, side text, mode text, sec text, qty float8, value float8, before_pct float8, after_pct float8, url text);
create index if not exists tas_insider_at on public.tas_insider (at desc); create index if not exists tas_insider_iid on public.tas_insider (instrument_id, at desc);
create table if not exists public.tas_sast (id text primary key, symbol text not null, instrument_id uuid, name text, at timestamptz, acquirer text, promoter boolean, side text, mode text, moved_pct float8, after_pct float8, url text);
create index if not exists tas_sast_at on public.tas_sast (at desc);
create table if not exists public.tas_free_job (k text primary key, kind text not null, arg text, url text not null, every_min int not null, next_at timestamptz not null default now(), req bigint, req_at timestamptz, note text, ok_at timestamptz);
create index if not exists tas_free_job_next on public.tas_free_job (next_at) where req is null;
alter table public.tas_macro_point enable row level security; alter table public.tas_insider enable row level security; alter table public.tas_sast enable row level security; alter table public.tas_free_job enable row level security;
do $$ declare t text; begin foreach t in array array['tas_macro_point','tas_insider','tas_sast'] loop
  if not exists (select 1 from pg_policies where tablename = t) then execute format('create policy %I on public.%I for select using (true)', t || '_read', t); end if;
  execute format('grant select on public.%I to anon, authenticated', t); end loop; end $$;
revoke all on public.tas_free_job from anon, authenticated;

create or replace function public.tas_free_load(p_kind text, p_arg text, c text) returns int language plpgsql security definer set search_path = public as $$
declare n int := 0; j jsonb := c::jsonb;
begin
  if p_kind = 'month' then -- MoSPI monthly tables: arg = series key : value field
    insert into tas_macro_point (k, d, v) select split_part(p_arg, ':', 1), (to_date(e->>'month' || ' ' || (e->>'year'), 'Month YYYY') + interval '1 month - 1 day')::date, max(tas_feed_num(e->>split_part(p_arg, ':', 2)))
      from jsonb_array_elements(j->'data') e where tas_feed_num(e->>split_part(p_arg, ':', 2)) is not null group by 1, 2 on conflict (k, d) do update set v = excluded.v, at = now() where tas_macro_point.v is distinct from excluded.v;
  elsif p_kind = 'quarter' then -- financial year "2026-27" and Q1..Q4 -> quarter end
    insert into tas_macro_point (k, d, v) select p_arg, (make_date(left(e->>'year', 4)::int, 4, 1) + make_interval(months => 3 * right(e->>'quarter', 1)::int) - interval '1 day')::date, max(tas_feed_num(e->>'constant_price'))
      from jsonb_array_elements(j->'data') e where tas_feed_num(e->>'constant_price') is not null group by 1, 2 on conflict (k, d) do update set v = excluded.v, at = now() where tas_macro_point.v is distinct from excluded.v;
  elsif p_kind = 'dbn' then
    insert into tas_macro_point (k, d, v) select p_arg, (to_date(p.x #>> '{}', 'YYYY-MM') + interval '1 month - 1 day')::date, (q.x #>> '{}')::float8
      from jsonb_array_elements(j #> '{series,docs,0,period}') with ordinality p(x, i) join jsonb_array_elements(j #> '{series,docs,0,value}') with ordinality q(x, i) using (i) where jsonb_typeof(q.x) = 'number' on conflict (k, d) do update set v = excluded.v, at = now() where tas_macro_point.v is distinct from excluded.v;
  elsif p_kind = 'pit' then
    insert into tas_insider (id, symbol, instrument_id, name, at, from_d, to_d, cat, side, mode, sec, qty, value, before_pct, after_pct, url)
      select distinct on (e->>'did') e->>'did', e->>'symbol', (select instrument_id from tas_result r where r.symbol = e->>'symbol' and r.instrument_id is not null limit 1), e->>'company', to_timestamp(e->>'date', 'DD-Mon-YYYY HH24:MI') - interval '5 hours 30 minutes', tas_feed_date(e->>'acqfromDt'), tas_feed_date(e->>'acqtoDt'),
        e->>'personCategory', e->>'tdpTransactionType', e->>'acqMode', e->>'secType', tas_feed_num(e->>'secAcq'), tas_feed_num(e->>'secVal'), tas_feed_num(e->>'befAcqSharesPer'), tas_feed_num(e->>'afterAcqSharesPer'), e->>'xbrl'
      from jsonb_array_elements(j->'data') e where coalesce(e->>'did', '') <> '' and e->>'date' ~ '^\d\d-[A-Za-z]{3}-\d{4}' on conflict (id) do nothing;
  elsif p_kind = 'sast' then
    insert into tas_sast (id, symbol, instrument_id, name, at, acquirer, promoter, side, mode, moved_pct, after_pct, url)
      select distinct on (e->>'application_no') e->>'application_no', e->>'symbol', (select instrument_id from tas_result r where r.symbol = e->>'symbol' and r.instrument_id is not null limit 1), e->>'company', to_timestamp(e->>'timestamp', 'DD-Mon-YYYY HH24:MI') - interval '5 hours 30 minutes', e->>'acquirerName', e->>'promoterType' = 'Y',
        e->>'acqSaleType', e->>'acquisitionMode', coalesce(tas_feed_num(e->>'totAcqShare'), tas_feed_num(e->>'totSaleShare')), tas_feed_num(e->>'totAftShare'), e->>'attachement'
      from jsonb_array_elements(j->'data') e where coalesce(e->>'application_no', '') <> '' and e->>'timestamp' ~ '^\d\d-[A-Za-z]{3}-\d{4}' on conflict (id) do nothing;
  end if;
  get diagnostics n = row_count; return n;
end $$;

create or replace function public.tas_free_tick() returns text language plpgsql security definer set search_path = public as $$
declare r record; n int; out text := ''; ist date := (now() at time zone 'Asia/Kolkata')::date; h jsonb := '{"User-Agent":"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36","Accept":"application/json,*/*"}';
begin
  for r in select j.k, j.kind, j.arg, j.req, x.status_code, x.content, x.error_msg from tas_free_job j join net._http_response x on x.id = j.req loop
    begin
      if r.status_code = 200 then n := tas_free_load(r.kind, r.arg, r.content); update tas_free_job set req = null, ok_at = now(), note = n || ' new' where k = r.k; out := out || r.k || ' ' || n || '; ';
      else update tas_free_job set req = null, next_at = now() + interval '30 minutes', note = left(coalesce(r.error_msg, 'HTTP ' || r.status_code), 200) where k = r.k; end if;
    exception when others then update tas_free_job set req = null, next_at = now() + interval '3 hours', note = left(sqlerrm, 200) where k = r.k; end;
    delete from net._http_response where id = r.req;
  end loop;
  update tas_free_job set req = null where req is not null and req_at < now() - interval '15 minutes';
  for r in (select k, url from tas_free_job where req is null and next_at <= now() and kind <> 'pit' limit 4) union all (select k, url from (select k, url from tas_free_job where req is null and next_at <= now() and kind = 'pit' order by next_at, k limit 6) x) loop
    update tas_free_job set req_at = now(), next_at = now() + make_interval(mins => every_min), req = net.http_get(replace(replace(r.url, '{from}', to_char(ist - 30, 'DD-MM-YYYY')), '{to}', to_char(ist, 'DD-MM-YYYY')), headers := h, timeout_milliseconds := 45000) where k = r.k;
  end loop;
  return out;
end $$;
revoke all on function public.tas_free_tick(), public.tas_free_load(text, text, text) from public, anon, authenticated;

insert into public.tas_free_job (k, kind, arg, url, every_min) values
  ('cpi_now', 'month', 'cpi:inflation', 'https://api.mospi.gov.in/api/cpi/getCPIData?base_year=2024&series=Current&state_code=1&sector_code=3&division_code=0&limit=100&Format=JSON', 360),
  ('cpi_back', 'month', 'cpi:inflation', 'https://api.mospi.gov.in/api/cpi/getCPIData?base_year=2024&series=Back&state_code=1&sector_code=3&division_code=0&limit=100&Format=JSON', 20160),
  ('cpi_back2', 'month', 'cpi:inflation', 'https://api.mospi.gov.in/api/cpi/getCPIData?base_year=2024&series=Back&state_code=1&sector_code=3&division_code=0&limit=100&page=2&Format=JSON', 20160),
  ('iip_old', 'month', 'iip:growth_rate', 'https://api.mospi.gov.in/api/iip/getIIPMonthly?base_year=2011-12&type=General&limit=200&Format=JSON', 525600),
  ('iip_now', 'month', 'iip:growth_rate', 'https://api.mospi.gov.in/api/iip/getIIPMonthly?base_year=2022-23&type=General&limit=200&Format=JSON', 360),
  ('gdp_old', 'quarter', 'gdp', 'https://api.mospi.gov.in/api/nas/getNASData?base_year=2011-12&series=Current&frequency_code=Quarterly&indicator_code=22&limit=100&Format=JSON', 525600),
  ('gdp_now', 'quarter', 'gdp', 'https://api.mospi.gov.in/api/nas/getNASData?base_year=2022-23&series=Current&frequency_code=Quarterly&indicator_code=22&limit=100&Format=JSON', 360),
  ('in10y', 'dbn', 'in10y', 'https://api.db.nomics.world/v22/series/OECD/DSD_STES@DF_FINMARK/IND.M.IRLT.PA._Z._Z._Z._Z.N?observations=1', 1440),
  ('sast', 'sast', null, 'https://www.nseindia.com/api/corporate-sast-reg29?index=equities&from_date={from}&to_date={to}', 60)
  on conflict (k) do nothing;
insert into public.tas_free_job (k, kind, arg, url, every_min) select 'pit:' || s, 'pit', s, 'https://www.nseindia.com/api/corporates-pit?index=equities&symbol=' || replace(s, '&', '%26'), 2880 from (select distinct symbol s from public.tas_result) x on conflict (k) do nothing;
select cron.schedule('tas-free', '* * * * *', 'select public.tas_free_tick()');
