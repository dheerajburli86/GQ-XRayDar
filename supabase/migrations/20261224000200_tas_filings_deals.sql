-- Exchange filings (NSE corporate announcements, main board and SME) and bulk / block deals, from NSE's public files. pg_cron keeps today fresh
-- and fills the past; trading-window notices, newspaper copies and lost-certificate notices are not stored.
create table if not exists public.tas_filing (id bigint primary key, at timestamp not null, symbol text, isin text, name text, instrument_id uuid, board text, topic text, cat text not null, text text, url text);
create index if not exists tas_filing_at on public.tas_filing (at desc); create index if not exists tas_filing_cat on public.tas_filing (cat, at desc); create index if not exists tas_filing_inst on public.tas_filing (instrument_id, at desc);
create table if not exists public.tas_deal (id text primary key, d date not null, kind text not null, symbol text not null, name text, client text not null, side text not null, qty float8 not null, price float8 not null, value_cr float8, instrument_id uuid);
create index if not exists tas_deal_d on public.tas_deal (d desc);
create table if not exists public.tas_filing_job (kind text not null, d date not null, url text not null, status text not null default 'due', tries int not null default 0, req bigint, req_at timestamptz, n int, note text, done_at timestamptz, primary key (kind, d));
alter table public.tas_filing enable row level security; alter table public.tas_deal enable row level security; alter table public.tas_filing_job enable row level security;
create policy tas_filing_read on public.tas_filing for select using (true); create policy tas_deal_read on public.tas_deal for select using (true);
grant select on public.tas_filing, public.tas_deal to anon, authenticated; revoke all on public.tas_filing_job from anon, authenticated;

-- the company's own words decide: the exchange's topic first, then the text; the first match wins
create or replace function public.tas_filing_cat(topic text, body text) returns text language sql immutable as $$
  select case
    when t ~* 'buy.?back' then 'Buyback'
    when t ~* 'open offer|letter of offer.*(acqui|takeover)' then 'Open offer'
    when t ~* 'delist' then 'Delisting'
    when t ~* 'takeover|substantial acquisition|\mSAST\M' then 'Large holding change'
    when t ~* 'demerger|de-merger|amalgamation|\mmerger\M|scheme of arrangement|slump sale|spin.?off' then 'Merger / demerger'
    when t ~* 'insolvency|liquidation|\mNCLT\M.*(admi|resolution plan)' then 'Insolvency'
    when t ~* 'rights issue|rights entitlement|preferential (issue|allotment|basis)|qualified institution|\mQIP\M|issue of warrants|fund.?rais|raising of (funds|capital)' then 'New shares / fund raising'
    when t ~* 'bonus (issue|share|equity)|sub.?division|stock split|split of|consolidation of (equity )?shares|face value' then 'Bonus / split'
    when topic ~* 'acquisition' then 'Acquisition'
    when topic ~* 'sale or disposal|closure of operations' then 'Sale / closure'
    when topic ~* 'bagging|order' and topic !~* 'orders passed' or body ~* '(received|bagged|secured|awarded|won).{0,60}(order|contract|letter of (award|intent|acceptance))' then 'Order won'
    when topic ~* 'capacity|commencement of commercial|arrangements for strategic|agreements|joint venture|product launch|key licen' then 'Business update'
    when topic ~* 'financial result|outcome of board meeting' or body ~* 'financial results' then 'Results / board meeting'
    when topic ~* 'dividend|record date|book closure' then 'Dividend / record date'
    when topic ~* 'credit rating' then 'Credit rating'
    when topic ~* 'action\(s\)|litigation|penalt|fraud|default|disruption|cyber|auditor' or body ~* 'cyber|show cause|penalty|resignation of.*auditor' then 'Risk / legal'
    when topic ~* 'investor|analyst|con\. call|press release|presentation' then 'Investor meet / press'
    when topic ~* 'resign|cessation|appointment|change in (management|director)|retirement' then 'Management change'
    else 'Other' end
  from (select coalesce(topic, '') || ' ' || coalesce(body, '') t) q $$;

create or replace function public.tas_filing_load(p_kind text, p_d date, c text) returns int language plpgsql security definer set search_path = public as $$
declare n int := 0;
begin
  if p_kind in ('equities', 'sme') then
    insert into tas_filing (id, at, symbol, isin, name, instrument_id, board, topic, cat, text, url)
    select distinct on (q.fid) q.fid, q.at, q.symbol, q.isin, q.nm, (select i.id from instruments i where i.universe = 'india_stocks' and (i.isin = q.isin or i.symbol in (q.symbol, q.symbol || '-SM', q.symbol || '-ST', q.symbol || '-BE', q.symbol || '-BZ')) order by i.is_active desc, (i.isin = q.isin) desc nulls last limit 1), p_kind, q.topic, tas_filing_cat(q.topic, q.body), left(q.body, 1200), q.url from (
      select (e->>'seq_id')::bigint fid, to_timestamp(e->>'an_dt', 'DD-Mon-YYYY HH24:MI:SS')::timestamp at, e->>'symbol' symbol, e->>'sm_isin' isin, e->>'sm_name' nm, trim(e->>'desc') topic, e->>'attchmntText' body, nullif(e->>'attchmntFile', '-') url
      from jsonb_array_elements(c::jsonb) e where e->>'seq_id' ~ '^\d+$' and coalesce(e->>'desc', '') !~* 'trading window|newspaper|loss of share cert|duplicate share') q
    order by q.fid on conflict (id) do nothing;
  else
    insert into tas_deal (id, d, kind, symbol, name, client, side, qty, price, value_cr, instrument_id)
    select distinct on (h) h, d, p_kind, sy, nm, cl, sd, qty, px, qty * px / 1e7, (select i.id from instruments i where i.universe = 'india_stocks' and i.symbol in (sy, sy || '-SM', sy || '-ST', sy || '-BE') order by i.is_active desc, length(i.symbol) limit 1) from (
      select md5(p_kind || '|' || f[1] || '|' || f[2] || '|' || f[4] || '|' || f[5] || '|' || f[6] || '|' || f[7]) h, to_date(f[1], 'DD-MON-YYYY') d, f[2] sy, f[3] nm, f[4] cl, upper(f[5]) sd, replace(f[6], ',', '')::float8 qty, regexp_replace(f[7], '[^0-9.]', '', 'g')::float8 px
      from (select string_to_array(regexp_replace(trim(both E'"\r ' from x), '"\s*,\s*"', E'\x01', 'g'), E'\x01') f from regexp_split_to_table(c, E'\n') x where x ~ '^"?\d\d-[A-Z]{3}-\d{4}') z where cardinality(f) >= 7 and f[6] ~ '^[0-9,.]+$' and f[7] ~ '^[0-9]') y order by h
    on conflict (id) do nothing;
  end if;
  get diagnostics n = row_count; return n;
end $$;

create or replace function public.tas_filing_tick(p_batch int default 4) returns text language plpgsql security definer set search_path = public as $$
declare r record; k int; loaded int := 0; asked int := 0; t timestamp := now() at time zone 'Asia/Kolkata'; h jsonb := '{"User-Agent":"Mozilla/5.0","Accept":"*/*"}';
begin
  -- today again every 15 minutes from 07:00 to midnight IST, deals from 18:00; yesterday once more in the morning
  if extract(minute from t)::int % 15 = 0 then
    insert into tas_filing_job (kind, d, url) select b, dd, 'https://www.nseindia.com/api/corporate-announcements?index=' || b || '&from_date=' || to_char(dd, 'DD-MM-YYYY') || '&to_date=' || to_char(dd, 'DD-MM-YYYY')
      from unnest(array['equities', 'sme']) b, unnest(case when extract(hour from t) between 7 and 8 then array[t::date, t::date - 1] when extract(hour from t) >= 7 then array[t::date] else array[t::date - 1] end) dd
      on conflict (kind, d) do update set status = case when tas_filing_job.status = 'asked' then 'asked' else 'due' end, tries = 0;
    if extract(hour from t) >= 18 and extract(isodow from t) < 6 then
      insert into tas_filing_job (kind, d, url) select b, t::date, 'https://www.nseindia.com/api/historicalOR/bulk-block-short-deals?optionType=' || b || '_deals&from=' || to_char(t, 'DD-MM-YYYY') || '&to=' || to_char(t, 'DD-MM-YYYY') || '&csv=true' from unnest(array['bulk', 'block']) b
        on conflict (kind, d) do update set status = case when tas_filing_job.status = 'asked' then 'asked' else 'due' end, tries = 0;
    end if;
    delete from tas_filing where at < t - interval '400 days';
  end if;
  for r in select q.kind, q.d, q.req, x.status_code, x.content, x.error_msg from tas_filing_job q join net._http_response x on x.id = q.req where q.status = 'asked' limit p_batch loop
    begin
      if r.status_code = 200 and r.content is not null then
        k := tas_filing_load(r.kind, r.d, r.content);
        update tas_filing_job set status = 'ok', n = coalesce(n, 0) + k, req = null, note = null, done_at = now() where kind = r.kind and d = r.d; loaded := loaded + k;
      else update tas_filing_job set status = case when tries >= 4 then 'error' else 'due' end, tries = tries + 1, req = null, note = left(coalesce(r.error_msg, 'HTTP ' || r.status_code), 200) where kind = r.kind and d = r.d; end if;
    exception when others then update tas_filing_job set status = 'error', req = null, note = left(sqlerrm, 200) where kind = r.kind and d = r.d;
    end;
    delete from net._http_response where id = r.req;
  end loop;
  update tas_filing_job set status = case when tries >= 4 then 'error' else 'due' end, tries = tries + 1, req = null, note = 'no answer' where status = 'asked' and req_at < now() - interval '4 minutes';
  for r in select kind, d, url from tas_filing_job where status = 'due' order by d desc limit greatest(0, p_batch - (select count(*) from tas_filing_job where status = 'asked')::int) loop
    update tas_filing_job set status = 'asked', req_at = now(), req = net.http_get(r.url, headers := h, timeout_milliseconds := 45000) where kind = r.kind and d = r.d; asked := asked + 1;
  end loop;
  return format('new %s, asked %s', loaded, asked);
end $$;
revoke all on function public.tas_filing_load(text, date, text), public.tas_filing_tick(int) from public, anon, authenticated;
insert into tas_filing_job (kind, d, url) select b, dd::date, 'https://www.nseindia.com/api/corporate-announcements?index=' || b || '&from_date=' || to_char(dd, 'DD-MM-YYYY') || '&to_date=' || to_char(dd, 'DD-MM-YYYY')
  from unnest(array['equities', 'sme']) b, generate_series(current_date - 120, current_date, interval '1 day') dd on conflict do nothing;
insert into tas_filing_job (kind, d, url) select b, dd::date, 'https://www.nseindia.com/api/historicalOR/bulk-block-short-deals?optionType=' || b || '_deals&from=' || to_char(dd, 'DD-MM-YYYY') || '&to=' || to_char(dd, 'DD-MM-YYYY') || '&csv=true'
  from unnest(array['bulk', 'block']) b, generate_series(current_date - 365, current_date, interval '1 day') dd where extract(isodow from dd) < 6 on conflict do nothing;
select cron.schedule('tas-filings', '* * * * *', $$select public.tas_filing_tick(12)$$);
