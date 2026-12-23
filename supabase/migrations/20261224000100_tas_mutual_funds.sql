-- India mutual funds and India ETF assets, from AMFI's own public files (portal.amfiindia.com, amfiindia.com). Growth options and ETFs carry
-- NAV history (daily for the last 13 months, month ends since April 2006, days around the 2 / 3 / 5 / 7 / 10 year marks); payout options are listed without returns.
create table if not exists public.tas_mf_scheme (
  code int primary key, amc text, typ text, cat text, name text, fund text, plan text, opt text, is_etf boolean not null default false, isin text, isin2 text,
  nav float8, nav_date date, launch date, min_amt text, aum_cr float8, fund_aum_cr float8, aum_period text, ter float8, ter_date date,
  r1d float8, r1w float8, r1m float8, r3m float8, r6m float8, r1y float8, r2y float8, r3y float8, r5y float8, r7y float8, r10y float8,
  vol1y float8, dd1y float8, first_date date, r_all float8, seen date, updated_at timestamptz not null default now());
create table if not exists public.tas_mf_nav (code int not null, d date not null, nav float8 not null, primary key (code, d));
create table if not exists public.tas_mf_split (code int not null, d date not null, factor float8 not null, primary key (code, d));
create table if not exists public.tas_mf_job (kind text not null, key text not null, url text not null, prio int not null default 5, status text not null default 'due', tries int not null default 0,
  req bigint, req_at timestamptz, n int, note text, done_at timestamptz, primary key (kind, key));
create table if not exists public.tas_etf_aum (symbol text primary key, amfi_code int, aum_cr float8 not null, aum_usd float8, period text, nav float8, nav_date date, source text not null default 'AMFI average AUM', updated_at timestamptz not null default now());
alter table public.tas_mf_scheme enable row level security; alter table public.tas_mf_nav enable row level security; alter table public.tas_mf_split enable row level security;
alter table public.tas_mf_job enable row level security; alter table public.tas_etf_aum enable row level security;
do $$ declare t text; begin foreach t in array array['tas_mf_scheme','tas_mf_nav','tas_mf_split','tas_etf_aum'] loop
  execute format('drop policy if exists %I on public.%I', t || '_read', t); execute format('create policy %I on public.%I for select using (true)', t || '_read', t);
  execute format('grant select on public.%I to anon, authenticated', t); end loop; end $$;
revoke all on public.tas_mf_job from anon, authenticated;

create or replace function public.tas_mf_load(p_kind text, p_key text, c text) returns int language plpgsql security definer set search_path = public as $$
declare n int := 0; v_date date;
begin
  if p_kind = 'navall' then
    with l as (select row_number() over () i, trim(x) x from regexp_split_to_table(c, E'\r?\n') x),
    h as (select i, x, x ~ '^(Open|Close|Interval)[^;]*\(.*\)$' is_cat, x !~ ';' and x <> '' and x !~ '^(Open|Close|Interval)[^;]*\(.*\)$' is_amc from l),
    g as (select i, x, count(*) filter (where is_cat) over (order by i) gc, count(*) filter (where is_amc) over (order by i) ga, is_cat, is_amc from h),
    m as (select g.x, max(case when is_cat then x end) over (partition by gc) cat, max(case when is_amc then x end) over (partition by ga) amc from g),
    p as (select string_to_array(x, ';') f, cat, amc from m where x ~ '^\d+;.*;[0-9.,]+;\d\d-[A-Za-z]{3}-\d{4}$'),
    r as (select f[1]::int code, amc, split_part(cat, '(', 1) typ, regexp_replace(cat, '^[^(]*\((.*)\)$', '\1') cat, f[4] nm, f[5] pl, f[6] op, nullif(f[2], '-') isin, nullif(f[3], '-') isin2,
      replace(f[cardinality(f) - 1], ',', '')::float8 nav, to_date(f[cardinality(f)], 'DD-Mon-YYYY') d from p),
    z as (select *, cat ~* 'ETF' and cat !~* 'fund of fund|fof' and nm !~* 'fund of fund|\mfof\M' etf,
      case when (coalesce(pl, '') || ' ' || nm) ~* '\mdirect\M' then 'Direct' when (coalesce(pl, '') || ' ' || nm) ~* '\mregular\M' then 'Regular' else null end plan2, coalesce(op, '') || ' ' || nm t from r where nav > 0)
    insert into tas_mf_scheme as s (code, amc, typ, cat, name, plan, opt, is_etf, isin, isin2, nav, nav_date, seen, updated_at)
    select code, amc, trim(typ), cat, nm, plan2, case when etf then 'ETF' when t ~* 'idcw|dividend|income distribution|payout|reinvest|bonus' then 'Payout' when t ~* 'growth|cumulative|accumul' then 'Growth' else 'Other' end,
      etf, isin, isin2, nav, d, current_date, now() from z
    on conflict (code) do update set amc = excluded.amc, typ = excluded.typ, cat = excluded.cat, name = excluded.name, plan = excluded.plan, opt = excluded.opt, is_etf = excluded.is_etf,
      isin = excluded.isin, isin2 = excluded.isin2, nav = excluded.nav, nav_date = excluded.nav_date, seen = excluded.seen, updated_at = now();
    get diagnostics n = row_count;
    insert into tas_mf_nav (code, d, nav) select code, nav_date, nav from tas_mf_scheme where seen = current_date and opt in ('Growth', 'ETF') and nav_date > current_date - 30
      on conflict (code, d) do update set nav = excluded.nav where tas_mf_nav.nav is distinct from excluded.nav;
  elsif p_kind = 'hist' then
    insert into tas_mf_nav (code, d, nav)
    select distinct on (q.code, q.d) q.code, q.d, q.nav from (
      select m[1]::int code, to_date(m[3], 'DD-Mon-YYYY') d, replace(m[2], ',', '')::float8 nav
      from regexp_split_to_table(c, E'\r?\n') x, lateral regexp_match(trim(x), '^(\d+);.*;([0-9.,]+);(\d\d-[A-Za-z]{3}-\d{4})$') m where m is not null) q
    join tas_mf_scheme s on s.code = q.code and s.opt in ('Growth', 'ETF') where q.nav > 0 order by q.code, q.d
    on conflict (code, d) do nothing;
    get diagnostics n = row_count;
  elsif p_kind = 'aum' then
    update tas_mf_scheme set aum_cr = null, fund_aum_cr = null, aum_period = null where aum_cr is not null;
    update tas_mf_scheme s set aum_cr = a.v / 100, aum_period = p_key from (
      select (x->>'AMFI_Code')::int code, sum(coalesce((x->'AverageAumForTheMonth'->>'ExcludingFundOfFundsDomesticButIncludingFundOfFundsOverseas')::float8, 0) + coalesce((x->'AverageAumForTheMonth'->>'FundOfFundsDomestic')::float8, 0)) v
      from jsonb_array_elements(c::jsonb->'data') e, jsonb_array_elements(e->'schemes') x where x->>'AMFI_Code' ~ '^\d+$' group by 1) a where a.code = s.code;
    get diagnostics n = row_count;
  elsif p_kind = 'master' then
    update tas_mf_scheme s set fund = q.fund, launch = q.launch, min_amt = q.amt from (
      select distinct on (m[2]) m[2]::int code, trim(both '" ' from m[3]) fund, to_date(substring(x from '(\d\d-[A-Za-z]{3}-\d{4})'), 'DD-Mon-YYYY') launch, nullif(trim(substring(x from ',([^,]*),\s*\d\d-[A-Za-z]{3}-\d{4}')), '') amt
      from regexp_split_to_table(c, E'\r?\n') x, lateral regexp_match(x, '^(.*?),(\d{5,6}),(.*?),(Open Ended|Close Ended|Interval)') m where m is not null order by m[2]) q where q.code = s.code;
    get diagnostics n = row_count;
  elsif p_kind = 'ter' then
    with t as (select distinct on (lower(e->>'Scheme_Name')) lower(e->>'Scheme_Name') nm, nullif(e->>'R_TER', '')::float8 r, nullif(e->>'D_TER', '')::float8 d, (e->>'TER_Date')::timestamptz::date dt
      from jsonb_array_elements(c::jsonb->'data') e order by lower(e->>'Scheme_Name'), e->>'TER_Date' desc)
    update tas_mf_scheme s set ter = nullif(case when s.plan = 'Direct' then t.d else t.r end, 0), ter_date = t.dt from t where t.nm = lower(coalesce(s.fund, s.name)) and (s.ter_date is null or s.ter_date <= t.dt);
    get diagnostics n = row_count;
  end if;
  return n;
end $$;

-- unit splits: a step of x1.7 or more (or /1.7) between two stored NAVs at most 100 days apart (outside ETFs only x5 and more: a credit fund can really halve) that is close to a whole-number ratio. The history before it is divided by that ratio.
CREATE OR REPLACE FUNCTION public.tas_mf_plan()
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare t date := (now() at time zone 'Asia/Kolkata')::date; n int; y int; m text := to_char(t, 'MM-YYYY');
begin
  insert into tas_mf_job (kind, key, url, prio) values ('navall', t::text, 'https://portal.amfiindia.com/spages/NAVAll.txt', 1) on conflict (kind, key) do update set status = 'due', tries = 0;
  insert into tas_mf_job (kind, key, url, prio)
  select distinct on (d) 'hist', d::text, 'https://portal.amfiindia.com/DownloadNAVHistoryReport_Po.aspx?frmdt=' || to_char(d, 'DD-Mon-YYYY') || '&todt=' || to_char(d, 'DD-Mon-YYYY'), p from (
    select g::date d, 3 p from generate_series(t - 400, t - 1, interval '1 day') g
    union all select (t - make_interval(years => yy) - make_interval(days => o))::date, 2 from unnest(array[2, 3, 5, 7, 10]) yy, generate_series(0, 6) o
    union all select (g + interval '1 month' - interval '1 day')::date - case extract(isodow from g + interval '1 month' - interval '1 day') when 6 then 1 when 7 then 2 else 0 end, 4 from generate_series(date '2006-04-01', date_trunc('month', t) - interval '1 month', interval '1 month') g) q
  where extract(isodow from d) < 6 and d < t order by d, p on conflict do nothing;
  -- the newest seven days are asked again: funds publish late, and overseas funds a day behind
  update tas_mf_job set status = 'due', tries = 0 where kind = 'hist' and key::date >= t - 5 and key::date < t;
  if extract(isodow from t) = 6 or not exists (select 1 from tas_mf_job where kind = 'master') then
    insert into tas_mf_job (kind, key, url, prio) values ('master', t::text, 'https://portal.amfiindia.com/DownloadSchemeData_Po.aspx?mf=0', 2) on conflict do nothing;
    insert into tas_mf_job (kind, key, url, prio) values ('aumlist', t::text, 'https://www.amfiindia.com/api/average-aum-schemewise?strType=Categorywise&fyId=1', 2) on conflict do nothing;
  end if;
  if extract(day from t) between 2 and 4 then
    insert into tas_mf_job (kind, key, url, prio) select 'ter', m || '|' || lpad(g::text, 3, '0'), 'https://www.amfiindia.com/api/populate-te-rdata-revised?MF_ID=&Month=' || m || '&strCat=&strType=&page=' || g || '&pageSize=100', 6 from generate_series(1, 90) g on conflict do nothing;
  end if;
  update tas_mf_job set status = 'due', tries = 0 where status = 'error' and done_at is null; -- refused earlier (rate limit): once more tonight
  select count(*) into n from tas_mf_job where status = 'due';
  return format('%s files due', n);
end $function$
;

CREATE OR REPLACE FUNCTION public.tas_mf_returns()
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare n int;
begin
  delete from tas_mf_split;
  insert into tas_mf_split (code, d, factor)
  select x.code, x.d, k.f from (select n.code, n.d, c.is_etf, n.nav / lag(n.nav) over (partition by n.code order by n.d) q, n.d - lag(n.d) over (partition by n.code order by n.d) gap from tas_mf_nav n join tas_mf_scheme c using (code)) x,
    lateral (select f from unnest(array[2, 3, 4, 5, 10, 20, 50, 100, 1000, 1/2.0, 1/3.0, 1/4.0, 1/5.0, 0.1, 0.05, 0.02, 0.01, 0.001]::float8[]) f order by abs(ln(x.q / f)) limit 1) k
  where x.gap <= 100 and (x.q > 1.7 or x.q < 1 / 1.7) and (x.is_etf or k.f >= 5 or k.f <= 0.2) and abs(ln(x.q / k.f)) < 0.25;
  with s as (select code, nav, nav_date d from tas_mf_scheme where opt in ('Growth', 'ETF') and nav > 0),
  f as (select s.code, s.nav, s.d, b.k, b.yrs, p.nav * coalesce((select exp(sum(ln(z.factor))) from tas_mf_split z where z.code = s.code and z.d > p.d), 1) base from s
    cross join (values ('1w', interval '7 days', 0), ('1m', interval '1 month', 0), ('3m', interval '3 months', 0), ('6m', interval '6 months', 0), ('1y', interval '1 year', 1), ('2y', interval '2 years', 2),
      ('3y', interval '3 years', 3), ('5y', interval '5 years', 5), ('7y', interval '7 years', 7), ('10y', interval '10 years', 10)) b(k, iv, yrs)
    cross join lateral (select v.nav, v.d from tas_mf_nav v where v.code = s.code and v.d <= (s.d - b.iv)::date and v.d >= (s.d - b.iv)::date - 7 order by v.d desc limit 1) p),
  w as (select code, max(r) filter (where k = '1w') a, max(r) filter (where k = '1m') b, max(r) filter (where k = '3m') c, max(r) filter (where k = '6m') d, max(r) filter (where k = '1y') e, max(r) filter (where k = '2y') f,
      max(r) filter (where k = '3y') g, max(r) filter (where k = '5y') h, max(r) filter (where k = '7y') i, max(r) filter (where k = '10y') j
    from (select code, k, 100 * (power(nav / base, 1.0 / greatest(yrs, 1)) - 1) r from f) y group by code),
  h as (select v.code, v.d, v.nav * coalesce((select exp(sum(ln(z.factor))) from tas_mf_split z where z.code = v.code and z.d > v.d), 1) nav from tas_mf_nav v join s using (code) where v.d >= s.d - 366),
  q as (select code, d, nav, nav / lag(nav) over (partition by code order by d) - 1 r, max(nav) over (partition by code order by d) pk, row_number() over (partition by code order by d desc) rn from h),
  v as (select code, 100 * max(r) filter (where rn = 1) r1d, case when count(r) >= 200 then 100 * stddev_samp(r) * sqrt(250) end vol, case when count(r) >= 200 then 100 * min(nav / pk - 1) end dd from q group by code),
  o as (select distinct on (n.code) n.code, n.d d0, n.nav * coalesce((select exp(sum(ln(z.factor))) from tas_mf_split z where z.code = n.code and z.d > n.d), 1) n0 from tas_mf_nav n join s using (code) order by n.code, n.d)
  update tas_mf_scheme t set r1d = u.r1d, r1w = u.a, r1m = u.b, r3m = u.c, r6m = u.d1, r1y = u.e, r2y = u.f, r3y = u.g, r5y = u.h, r7y = u.i, r10y = u.j, vol1y = u.vol, dd1y = u.dd, first_date = u.d0,
    r_all = case when u.d - u.d0 > 366 then 100 * (power(u.nav / u.n0, 365.25 / (u.d - u.d0)) - 1) when u.d > u.d0 then 100 * (u.nav / u.n0 - 1) end, updated_at = now()
  from (select s.code, s.nav, s.d, v.r1d, w.a, w.b, w.c, w.d d1, w.e, w.f, w.g, w.h, w.i, w.j, v.vol, v.dd, o.d0, o.n0 from s left join w using (code) left join v using (code) left join o using (code)) u where t.code = u.code;
  get diagnostics n = row_count;
  update tas_mf_scheme t set fund_aum_cr = a.v from (select amc, coalesce(fund, name) f, sum(aum_cr) v from tas_mf_scheme group by 1, 2) a where a.amc = t.amc and a.f = coalesce(t.fund, t.name);
  delete from tas_etf_aum;
  insert into tas_etf_aum (symbol, amfi_code, aum_cr, aum_usd, period, nav, nav_date)
  select distinct on (i.symbol) i.symbol, s.code, s.aum_cr, s.aum_cr * 1e7 * (select latest from tas_fx where currency = 'INR'), s.aum_period, s.nav, s.nav_date
  from instruments i left join (values ('AXISILVER', 150610), ('AXISGOLD', 113434), ('AXISCETF', 149156), ('AXISNIFTY', 141545), ('AXISBNKETF', 148559), ('SILVERADD', 150523), ('GOLDADD', 151737), ('IVZINNIFTY', 115284)) m(symbol, code) on m.symbol = i.symbol
  join tas_mf_scheme s on s.code = m.code or (m.code is null and i.isin is not null and i.isin in (s.isin, s.isin2))
  where i.universe = 'india_etfs' and i.is_active and s.aum_cr > 0 order by i.symbol, s.aum_cr desc;
  return format('%s schemes', n);
end $function$
;

CREATE OR REPLACE FUNCTION public.tas_mf_tick(p_batch integer DEFAULT 4)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r record; k int; done int := 0; asked int := 0; j jsonb;
begin
  if not exists (select 1 from tas_mf_job where status in ('due', 'asked')) then return 'idle'; end if;
  for r in select q.kind, q.key, q.req, q.tries, h.status_code, h.content, h.error_msg from tas_mf_job q join net._http_response h on h.id = q.req where q.status = 'asked' order by q.prio limit p_batch loop
    begin
      if r.status_code = 200 and length(coalesce(r.content, '')) > 20 then
        if r.kind = 'aumlist' then
          j := r.content::jsonb->'data'->'periods'->0; k := 0;
          insert into tas_mf_job (kind, key, url, prio) values ('aum', j->>'period', 'https://www.amfiindia.com/api/average-aum-schemewise?strType=Categorywise&fyId=1&periodId=' || (j->>'id') || '&MF_ID=0', 2) on conflict do nothing;
        else k := tas_mf_load(r.kind, r.key, r.content); end if;
        update tas_mf_job set status = 'ok', n = k, req = null, note = null, done_at = now() where kind = r.kind and key = r.key; done := done + 1;
      else
        update tas_mf_job set status = case when tries >= 4 then 'error' else 'due' end, tries = tries + 1, req = null, note = left(coalesce(r.error_msg, 'HTTP ' || r.status_code || ' ' || length(coalesce(r.content, ''))), 200) where kind = r.kind and key = r.key;
      end if;
    exception when others then
      update tas_mf_job set status = 'error', req = null, note = left(sqlerrm, 200) where kind = r.kind and key = r.key;
    end;
    delete from net._http_response where id = r.req;
  end loop;
  update tas_mf_job set status = case when tries >= 4 then 'error' else 'due' end, tries = tries + 1, req = null, note = 'no answer' where status = 'asked' and req_at < now() - interval '4 minutes';
  for r in select kind, key, url from tas_mf_job where status = 'due' order by prio, key desc limit greatest(0, p_batch - (select count(*) from tas_mf_job where status = 'asked')::int) loop
    update tas_mf_job set status = 'asked', req_at = now(), req = net.http_get(r.url, timeout_milliseconds := 60000) where kind = r.kind and key = r.key; asked := asked + 1;
  end loop;
  if not exists (select 1 from tas_mf_job where status in ('due', 'asked')) then return 'finished: ' || tas_mf_returns(); end if;
  return format('loaded %s, asked %s', done, asked);
end $function$
;

revoke all on function public.tas_mf_load(text, text, text), public.tas_mf_returns(), public.tas_mf_plan(), public.tas_mf_tick(int) from public, anon, authenticated;
select cron.schedule('tas-mf-plan', '45 17 * * *', $$select public.tas_mf_plan()$$);
select cron.schedule('tas-mf-tick', '* * * * *', $$select public.tas_mf_tick(6)$$);
