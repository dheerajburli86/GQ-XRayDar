-- Shareholders above 1% as companies file them every quarter with NSE (the public shareholding pattern, regulation 31), so a new or raised stake of
-- a name the user follows can be seen. Source files are listed by the existing 'shp' job; read here a few a minute. Only tas_* objects.
create table if not exists public.tas_shp_file (symbol text not null, d date not null, url text not null, name text, instrument_id uuid, at timestamp, status text not null default 'due', tries int not null default 0, req bigint, req_at timestamptz, n int, note text, primary key (symbol, d));
create index if not exists tas_shp_file_work on public.tas_shp_file (d desc, at desc) where status in ('due', 'asked');
create table if not exists public.tas_holder (symbol text not null, d date not null, nk text not null, name text not null, kind text, promoter boolean not null default false, pct float8 not null, shares float8, instrument_id uuid, primary key (symbol, d, nk, promoter));
create index if not exists tas_holder_inst on public.tas_holder (instrument_id, d desc);
create index if not exists tas_holder_d on public.tas_holder (d desc) where not promoter;
alter table public.tas_shp_file enable row level security; alter table public.tas_holder enable row level security;
drop policy if exists tas_holder_read on public.tas_holder; create policy tas_holder_read on public.tas_holder for select using (true);

-- "KACHOLIA ASHISH" and "Ashish  Kacholia" are one name: words in upper case, sorted, without punctuation and titles
create or replace function public.tas_name_key(t text) returns text language sql immutable as $$
  select coalesce(string_agg(w, ' ' order by w), '') from unnest(regexp_split_to_array(trim(regexp_replace(upper(coalesce(t, '')), '[^A-Z0-9]+', ' ', 'g')), ' ')) w where w not in ('', 'MR', 'MRS', 'MS', 'DR', 'SHRI', 'SMT') $$;

create or replace function public.tas_shp_files(c text) returns void language sql security definer set search_path = public as $$
  insert into tas_shp_file (symbol, d, url, name, instrument_id, at)
  select distinct on (sy, d) sy, d, x, nm, tas_in_inst(sy, isin), at from (select e->>'symbol' sy, to_date(e->>'date', 'DD-MON-YYYY') d, e->>'xbrl' x, e->>'name' nm, e->>'isin' isin, to_timestamp(e->>'broadcastDate', 'DD-MON-YYYY HH24:MI:SS')::timestamp at
    from jsonb_array_elements(c::jsonb) e where e->>'date' ~ '^\d' and e->>'xbrl' like 'https://nsearchives.nseindia%.xml') q where d >= date '2026-03-01' order by sy, d, at desc
  on conflict (symbol, d) do update set url = excluded.url, at = excluded.at, status = 'due', tries = 0 where excluded.url <> tas_shp_file.url and excluded.at > tas_shp_file.at $$;

create or replace function public.tas_shp_parse(c text) returns table (nk text, name text, kind text, promoter boolean, pct float8, shares float8) language sql immutable set search_path = public as $$
  with nm as (select x[1] k, trim(regexp_replace(replace(x[2], '&amp;', '&'), '\s+', ' ', 'g')) n from regexp_matches(c, 'NameOfTheShareholder contextRef="D_([^"]+)"[^>]*>([^<]*)<', 'g') x),
  pc as (select x[1] k, x[2]::float8 * 100 p from regexp_matches(c, 'ShareholdingAsAPercentageOfTotalNumberOfShares contextRef="([^"]+)"[^>]*>([0-9.]+(?:[eE]-?[0-9]+)?)<', 'g') x),
  sh as (select x[1] k, x[2]::float8 s from regexp_matches(c, ':NumberOfShares contextRef="([^"]+)"[^>]*>([0-9.]+)<', 'g') x),
  j as (select tas_name_key(nm.n) nk, nm.n, regexp_replace(nm.k, '_Context.*$', '') kind, pc.p, sh.s from nm join pc using (k) left join sh using (k) where nm.n <> '')
  select j.nk, max(j.n), max(j.kind), j.kind ~ '^(IndividualsOrHUF|NonResidentIndividualsOrForeignIndividuals|CentralGovernmentOrStateGovernments|OthersIndianShareholders|OtherForeignShareholders|IndividualsOrHinduUndividedFamily|FinancialInstitutionsOrBanks|IndividualsNonResidentIndividualsOrForeignIndividuals|Government|Institutions|ForeignPortfolioInvestor|IndividualsNonResident.*)$' pr,
    round(sum(j.p)::numeric, 4)::float8, sum(j.s) from j where j.nk <> '' group by j.nk, 4 having sum(j.p) >= 0.5 $$;

create or replace function public.tas_shp_tick(p_files int default 10) returns text language plpgsql security definer set search_path = public as $$
declare r record; k int; got int := 0; asked int := 0; h jsonb := '{"User-Agent":"Mozilla/5.0","Accept":"*/*"}';
begin
  for r in select f.symbol, f.d, f.instrument_id, f.req, x.status_code, x.content, x.error_msg from tas_shp_file f join net._http_response x on x.id = f.req where f.status = 'asked' limit p_files * 2 loop
    begin
      if r.status_code = 200 and r.content like '%NameOfTheCompany%' then
        delete from tas_holder where symbol = r.symbol and d = r.d;
        insert into tas_holder (symbol, d, nk, name, kind, promoter, pct, shares, instrument_id) select r.symbol, r.d, p.nk, p.name, p.kind, p.promoter, p.pct, p.shares, r.instrument_id from tas_shp_parse(r.content) p;
        get diagnostics k = row_count;
        update tas_shp_file set status = 'ok', req = null, note = null, n = k where symbol = r.symbol and d = r.d; got := got + 1;
      else update tas_shp_file set status = case when tries >= 3 then 'error' else 'due' end, tries = tries + 1, req = null, note = left(coalesce(r.error_msg, 'HTTP ' || r.status_code), 200) where symbol = r.symbol and d = r.d; end if;
    exception when others then update tas_shp_file set status = 'error', req = null, note = left(sqlerrm, 200) where symbol = r.symbol and d = r.d;
    end;
    delete from net._http_response where id = r.req;
  end loop;
  update tas_shp_file set status = case when tries >= 3 then 'error' else 'due' end, tries = tries + 1, req = null, note = 'no answer' where status = 'asked' and req_at < now() - interval '4 minutes';
  for r in select symbol, d, url from tas_shp_file where status = 'due' order by d desc, at desc limit greatest(0, p_files - (select count(*) from tas_shp_file where status = 'asked')::int) loop
    update tas_shp_file set status = 'asked', req_at = now(), req = net.http_get(r.url, headers := h, timeout_milliseconds := 45000) where symbol = r.symbol and d = r.d; asked := asked + 1;
  end loop;
  return format('read %s, asked %s', got, asked);
end $$;

-- the newest filing of each company against the one before it: new above 1%, raised, cut, gone (below 1% or sold)
create or replace function public.tas_holder_changes(p_min float8 default 0.25) returns json language sql stable security definer set search_path = public as $$
  with f as (select symbol, d, instrument_id, name cname, status, row_number() over (partition by symbol order by d desc) rn from tas_shp_file),
  a as (select n.symbol, n.d, p.d pd, n.instrument_id, n.cname from f n join f p on p.symbol = n.symbol and p.rn = 2 and p.status = 'ok' where n.rn = 1 and n.status = 'ok'),
  j as (select a.symbol, a.cname, a.instrument_id, a.d, a.pd, coalesce(x.name, y.name) h, coalesce(x.kind, y.kind) kind, x.pct, y.pct prev
    from a join lateral (select nk from tas_holder where symbol = a.symbol and d in (a.d, a.pd) and not promoter group by nk) k on true
    left join tas_holder x on x.symbol = a.symbol and x.d = a.d and x.nk = k.nk and not x.promoter left join tas_holder y on y.symbol = a.symbol and y.d = a.pd and y.nk = k.nk and not y.promoter)
  select json_build_object('rows', coalesce((select json_agg(j) from j where abs(coalesce(pct, 0) - coalesce(prev, 0)) >= p_min), '[]'::json), 'companies', (select count(*) from a), 'waiting', (select count(*) from tas_shp_file where status in ('due', 'asked'))) $$;
-- every stored filing line of one company, or of names (all words must be in the holder's name)
create or replace function public.tas_holders(p_instrument uuid default null, p_names text[] default null) returns json language sql stable security definer set search_path = public as $$
  select coalesce(json_agg(q), '[]'::json) from (select h.symbol, h.d, h.name h, h.kind, h.promoter, h.pct, h.shares, h.instrument_id, f.name cname, f.d = (select max(d) from tas_shp_file z where z.symbol = h.symbol and z.status = 'ok') latest
    from tas_holder h join tas_shp_file f on f.symbol = h.symbol and f.d = h.d
    where (p_instrument is not null and h.instrument_id = p_instrument) or (p_names is not null and exists (select 1 from unnest(p_names[1:30]) n where length(tas_name_key(n)) >= 4 and string_to_array(h.nk, ' ') @> string_to_array(tas_name_key(n), ' ')))
    order by h.symbol, h.d desc, h.pct desc limit 5000) q $$;
revoke execute on function public.tas_shp_files(text), public.tas_shp_tick(int), public.tas_shp_parse(text) from public, anon, authenticated;
grant execute on function public.tas_holder_changes(float8), public.tas_holders(uuid, text[]) to anon, authenticated, service_role;

-- the list job already reads this answer three times a day: let it note the files too
do $$ declare s text := pg_get_functiondef('public.tas_exch_load(text,text,int,text)'::regprocedure);
begin if s not like '%tas_shp_files%' then execute replace(s, 'elsif p_kind = ''shp'' then', 'elsif p_kind = ''shp'' then perform tas_shp_files(c);'); end if; end $$;
update public.tas_exch_job set status = 'due', tries = 0 where kind = 'shp' and k in ('shp:2026-04-01', 'shp:2026-07-01', 'shp:2026-10-01', 'shp:now') and status in ('ok', 'error');
select cron.schedule('tas-holders', '* * * * *', 'select public.tas_shp_tick(20)');
