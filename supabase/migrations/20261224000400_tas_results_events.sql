-- India quarterly results (NSE integrated filings, XBRL), board meetings and corporate actions, promoter holding and pledges. Public exchange files,
-- fetched by pg_cron one after another; every figure is as filed, in Rs crore. Results older than about eight quarters are not loaded.
create table if not exists public.tas_result (seq bigint primary key, symbol text not null, name text, instrument_id uuid, qe date not null, cons boolean not null, audited boolean, revised boolean, at timestamp not null,
  kind text, doc text, xbrl text not null, prio int not null default 0, status text not null default 'due', tries int not null default 0, req bigint, req_at timestamptz, months int, d jsonb, note text);
create index if not exists tas_result_sym on public.tas_result (symbol, qe desc); create index if not exists tas_result_at on public.tas_result (at desc); create index if not exists tas_result_inst on public.tas_result (instrument_id, qe desc);
create index if not exists tas_result_work on public.tas_result (prio, at desc) where status in ('due', 'asked');
create table if not exists public.tas_event (id text primary key, kind text not null, d date not null, symbol text not null, name text, isin text, instrument_id uuid, cat text not null, text text, url text, at timestamp, updated_at timestamptz default now());
create index if not exists tas_event_d on public.tas_event (d desc); create index if not exists tas_event_inst on public.tas_event (instrument_id, d desc);
create table if not exists public.tas_promoter (symbol text not null, d date not null, name text, isin text, instrument_id uuid, promoter float8, public_pct float8, at timestamp, primary key (symbol, d));
create index if not exists tas_promoter_inst on public.tas_promoter (instrument_id, d desc);
create table if not exists public.tas_pledge (symbol text not null, seen date not null, d date, name text, instrument_id uuid, pct_promoter float8, pct_total float8, promoter_pct float8, shares float8, primary key (symbol, seen));
create index if not exists tas_pledge_inst on public.tas_pledge (instrument_id, seen desc);
create table if not exists public.tas_exch_job (k text primary key, kind text not null, url text not null, prio int not null default 0, status text not null default 'due', tries int not null default 0, req bigint, req_at timestamptz, n int, note text, done_at timestamptz);
alter table public.tas_result enable row level security; alter table public.tas_event enable row level security; alter table public.tas_promoter enable row level security; alter table public.tas_pledge enable row level security; alter table public.tas_exch_job enable row level security;
create policy tas_result_read on public.tas_result for select using (true); create policy tas_event_read on public.tas_event for select using (true);
create policy tas_promoter_read on public.tas_promoter for select using (true); create policy tas_pledge_read on public.tas_pledge for select using (true);
grant select on public.tas_result, public.tas_event, public.tas_promoter, public.tas_pledge to anon, authenticated; revoke all on public.tas_exch_job from anon, authenticated;

create or replace function public.tas_in_inst(p_symbol text, p_isin text) returns uuid language sql stable set search_path = public as $$
  select i.id from instruments i where i.universe = 'india_stocks' and (i.isin = nullif(p_isin, '') or i.symbol in (p_symbol, p_symbol || '-SM', p_symbol || '-ST', p_symbol || '-BE', p_symbol || '-BZ')) order by i.is_active desc, (i.isin is not distinct from p_isin) desc, length(i.symbol) limit 1 $$;

-- the first of these tags that the file carries, in that reporting context (OneD = the quarter, FourD = year to date, OneI = balance-sheet date)
create or replace function public.tas_xb(v jsonb, ctx text, variadic t text[]) returns float8 language sql immutable as $$
  select (v->>(ctx || '.' || x))::float8 from unnest(t) with ordinality u(x, o) where v ? (ctx || '.' || x) order by o limit 1 $$;
create or replace function public.tas_xb_cr(v jsonb, ctx text, variadic t text[]) returns numeric language sql immutable as $$ select round((public.tas_xb(v, ctx, variadic t) / 1e7)::numeric, 2) $$;

create or replace function public.tas_result_parse(c text) returns jsonb language plpgsql immutable set search_path = public as $$
declare v jsonb; s date; e date; pat numeric; own numeric; q jsonb; y jsonb; b jsonb;
begin
  select jsonb_object_agg(m[2] || '.' || m[1], m[3]) into v from regexp_matches(c, '<[A-Za-z0-9-]+:([A-Za-z]+)[^<>]*? contextRef="(OneD|FourD|OneI)"[^<>]*>(-?[0-9][0-9.-]*)</', 'g') m where m[3] ~ '^-?\d+(\.\d+)?$' or m[1] ~ '^DateOf(Start|End)OfReportingPeriod$';
  if v is null then return null; end if;
  s := (v->>'OneD.DateOfStartOfReportingPeriod')::date; e := (v->>'OneD.DateOfEndOfReportingPeriod')::date;
  v := v - array['OneD.DateOfStartOfReportingPeriod', 'OneD.DateOfEndOfReportingPeriod', 'FourD.DateOfStartOfReportingPeriod', 'FourD.DateOfEndOfReportingPeriod'];
  pat := tas_xb_cr(v, 'OneD', 'ProfitLossForPeriod', 'ProfitLossForThePeriod', 'ProfitLossAfterTax', 'ProfitLossAfterTaxAndExtraordinaryItems');
  own := tas_xb_cr(v, 'OneD', 'ProfitOrLossAttributableToOwnersOfParent', 'ProfitLossAfterTaxesMinorityInterestAndShareOfProfitLossOfAssociates');
  q := jsonb_build_object('rev', tas_xb_cr(v, 'OneD', 'RevenueFromOperations', 'GrossPremiumIncome', 'GrossPremiumsWritten', 'InsuranceRevenue', 'InterestEarned'), 'oi', tas_xb_cr(v, 'OneD', 'OtherIncome'), 'inc', tas_xb_cr(v, 'OneD', 'Income'),
    'exp', tas_xb_cr(v, 'OneD', 'Expenses', 'ExpenditureExcludingProvisionsAndContingencies'), 'int', tas_xb_cr(v, 'OneD', 'FinanceCosts', 'InterestExpended'), 'dep', tas_xb_cr(v, 'OneD', 'DepreciationDepletionAndAmortisationExpense', 'DepreciationAndAmortisationExpense'),
    'pbe', tas_xb_cr(v, 'OneD', 'ProfitBeforeExceptionalItemsAndTax', 'ProfitBeforeExceptionalAndExtraordinaryItemsAndTax', 'ProfitLossBeforeExceptionalItemsAndTax'), 'exc', tas_xb_cr(v, 'OneD', 'ExceptionalItemsBeforeTax', 'ExceptionalItems'),
    'pbt', tas_xb_cr(v, 'OneD', 'ProfitBeforeTax', 'ProfitLossFromOrdinaryActivitiesBeforeTax', 'ProfitLossBeforeTax', 'ProfitOrLossBeforeTax'), 'tax', tas_xb_cr(v, 'OneD', 'TaxExpense', 'ProvisionForTax'), 'pat', pat, 'own', case when own is null or own = 0 then pat else own end,
    'eps', round(tas_xb(v, 'OneD', 'BasicEarningsLossPerShareFromContinuingAndDiscontinuedOperations', 'BasicEarningsPerShareAfterExtraordinaryItems', 'BasicAndDilutedEPSAfterExtraordinaryItemsNetOfTaxExpenseForThePeriodNotToBeAnnualized', 'BasicEarningsLossPerShareFromContinuingOperations')::numeric, 2),
    'opb', tas_xb_cr(v, 'OneD', 'OperatingProfitBeforeProvisionAndContingencies'), 'prov', tas_xb_cr(v, 'OneD', 'ProvisionsOtherThanTaxAndContingencies', 'ImpairmentOnFinancialInstruments'), 'gnpa', nullif(tas_xb(v, 'OneD', 'PercentageOfGrossNpa'), 0), 'nnpa', nullif(tas_xb(v, 'OneD', 'PercentageOfNpa'), 0));
  y := jsonb_build_object('rev', tas_xb_cr(v, 'FourD', 'RevenueFromOperations', 'GrossPremiumIncome', 'GrossPremiumsWritten', 'InsuranceRevenue', 'InterestEarned'), 'pat', tas_xb_cr(v, 'FourD', 'ProfitLossForPeriod', 'ProfitLossForThePeriod', 'ProfitLossAfterTax', 'ProfitLossAfterTaxAndExtraordinaryItems'), 'cfo', tas_xb_cr(v, 'FourD', 'CashFlowsFromUsedInOperatingActivities'));
  b := jsonb_build_object('assets', tas_xb_cr(v, 'OneI', 'Assets'), 'equity', tas_xb_cr(v, 'OneI', 'EquityAttributableToOwnersOfParent', 'Equity'), 'ltd', tas_xb_cr(v, 'OneI', 'BorrowingsNoncurrent'), 'std', tas_xb_cr(v, 'OneI', 'BorrowingsCurrent'), 'cash', tas_xb_cr(v, 'OneI', 'CashAndCashEquivalents'));
  return jsonb_strip_nulls(jsonb_build_object('s', s, 'e', e, 'q', jsonb_strip_nulls(q), 'y', jsonb_strip_nulls(y), 'b', jsonb_strip_nulls(b)));
end $$;

create or replace function public.tas_event_cat(kind text, t text) returns text language sql immutable as $$
  select case when kind = 'board' then case when t ~* 'result' then 'Results' when t ~* 'dividend' then 'Dividend' when t ~* 'bonus|split|sub-?division' then 'Bonus / split' when t ~* 'buy.?back' then 'Buyback' when t ~* 'fund|raising|rights|preferential|issue of' then 'Fund raising' else 'Other board meeting' end
    else case when t ~* 'bonus' and t !~* 'debenture|preference|ncrps' then 'Bonus' when t ~* 'consolidation' then 'Consolidation' when t ~* 'split|sub-?division' then 'Split' when t ~* 'rights' then 'Rights' when t ~* 'buy.?back' then 'Buyback'
      when t ~* 'demerger|spin|scheme|amalgam|arrangement' then 'Demerger / merger' when t ~* 'capital reduction' then 'Capital reduction' when t ~* 'dividend|\mdiv\M' then 'Dividend' when t ~* 'interest|redemption' then 'Interest / redemption' when t ~* 'annual general|\magm\M|\megm\M' then 'Shareholder meeting' else 'Other action' end end $$;

create or replace function public.tas_exch_load(p_kind text, p_k text, p_prio int, c text) returns int language plpgsql security definer set search_path = public as $$
declare n int := 0;
begin
  if p_kind = 'res' then
    insert into tas_result (seq, symbol, name, instrument_id, qe, cons, audited, revised, at, kind, doc, xbrl, prio)
    select distinct on (sq) sq, q.sy, q.nm, tas_in_inst(q.sy, null), q.qe, q.cons, q.aud, q.rv, q.at, q.kd, q.doc, q.x, p_prio from (
      select (e->>'seq_Id')::bigint sq, e->>'symbol' sy, e->>'cmName' nm, to_date(e->>'qe_Date', 'DD-MON-YYYY') qe, e->>'consolidated' = 'Consolidated' cons, e->>'audited' = 'Audited' aud, e->>'type_Sub' = 'Revision' rv,
        to_timestamp(coalesce(e->>'broadcast_Date', e->>'creation_Date'), 'DD-Mon-YYYY HH24:MI:SS')::timestamp at, regexp_replace(e->>'xbrl', '.*/xbrl/(?:INTEGRATED_FILING_)?([A-Z_]+?)_\d+_.*', '\1') kd, coalesce(e->>'ixbrl', e->>'pdf_attach') doc, e->>'xbrl' x
      from jsonb_array_elements(c::jsonb->'data') e where e->>'seq_Id' ~ '^\d+$' and e->>'xbrl' like '%.xml' and e->>'symbol' <> '') q where q.at is not null and q.qe is not null order by sq on conflict (seq) do nothing;
  elsif p_kind = 'board' then
    insert into tas_event (id, kind, d, symbol, name, isin, instrument_id, cat, text, url, at)
    select distinct on (h) h, 'board', d, sy, nm, isin, tas_in_inst(sy, isin), cat, tx, u, at from (
      select md5('b|' || (e->>'bm_symbol') || '|' || (e->>'bm_date') || '|' || tas_event_cat('board', (e->>'bm_purpose') || ' ' || (e->>'bm_desc'))) h, to_date(e->>'bm_date', 'DD-Mon-YYYY') d, e->>'bm_symbol' sy, e->>'sm_name' nm, e->>'sm_isin' isin,
        tas_event_cat('board', (e->>'bm_purpose') || ' ' || (e->>'bm_desc')) cat, e->>'bm_desc' tx, coalesce(e->>'ixbrl', e->>'attachment') u, to_timestamp(e->>'bm_timestamp', 'DD-Mon-YYYY HH24:MI:SS')::timestamp at from jsonb_array_elements(c::jsonb) e where e->>'bm_date' ~ '^\d') q order by h, at desc
    on conflict (id) do update set text = excluded.text, url = excluded.url, at = excluded.at, updated_at = now();
  elsif p_kind = 'action' then
    insert into tas_event (id, kind, d, symbol, name, isin, instrument_id, cat, text)
    select distinct on (h) h, 'action', d, sy, nm, isin, tas_in_inst(sy, isin), tas_event_cat('action', tx), tx from (
      select md5('a|' || (e->>'symbol') || '|' || (e->>'exDate') || '|' || (e->>'subject')) h, to_date(e->>'exDate', 'DD-Mon-YYYY') d, e->>'symbol' sy, e->>'comp' nm, e->>'isin' isin, trim(e->>'subject') tx, e->>'series' sr from jsonb_array_elements(c::jsonb) e where e->>'exDate' ~ '^\d') q
      where tas_event_cat('action', tx) not in ('Interest / redemption', 'Shareholder meeting') order by h on conflict (id) do nothing;
  elsif p_kind = 'shp' then
    insert into tas_promoter (symbol, d, name, isin, instrument_id, promoter, public_pct, at)
    select distinct on (sy, d) sy, d, nm, isin, tas_in_inst(sy, isin), pr, pu, at from (select e->>'symbol' sy, to_date(e->>'date', 'DD-MON-YYYY') d, e->>'name' nm, e->>'isin' isin, nullif(trim(e->>'pr_and_prgrp'), '')::float8 pr, nullif(trim(e->>'public_val'), '')::float8 pu,
      to_timestamp(e->>'broadcastDate', 'DD-MON-YYYY HH24:MI:SS')::timestamp at from jsonb_array_elements(c::jsonb) e where e->>'date' ~ '^\d' and coalesce(trim(e->>'pr_and_prgrp'), '') ~ '^[0-9.]*$' and coalesce(trim(e->>'public_val'), '') ~ '^[0-9.]*$') q order by sy, d, at desc
    on conflict (symbol, d) do update set promoter = excluded.promoter, public_pct = excluded.public_pct, at = excluded.at where excluded.at >= coalesce(tas_promoter.at, '1900-01-01');
  elsif p_kind = 'pledge' then
    insert into tas_pledge (symbol, seen, d, name, instrument_id, pct_promoter, pct_total, promoter_pct, shares)
    select z.symbol, (now() at time zone 'Asia/Kolkata')::date, z.shp, z.nm, z.iid, z.pp, z.pt, z.hold, z.sh from (
      select distinct on (p.symbol) p.symbol, p.instrument_id iid, to_date(e->>'shp', 'DD-Mon-YYYY') shp, e->>'comName' nm, nullif(trim(e->>'percPromoterShares'), '')::float8 pp, nullif(trim(e->>'percTotShares'), '')::float8 pt, nullif(trim(e->>'percPromoterHolding'), '')::float8 hold, nullif(trim(e->>'totPromoterShares'), '')::float8 sh
      from jsonb_array_elements(c::jsonb->'data') e join lateral (select symbol, instrument_id from tas_promoter t where lower(t.name) = lower(e->>'comName') order by d desc limit 1) p on true where trim(coalesce(e->>'percPromoterShares', '')) ~ '^[0-9.]+$') z
      left join lateral (select pct_promoter, d from tas_pledge o where o.symbol = z.symbol order by seen desc limit 1) o on true where o.d is null or o.pct_promoter is distinct from z.pp or o.d is distinct from z.shp
    on conflict (symbol, seen) do update set pct_promoter = excluded.pct_promoter, pct_total = excluded.pct_total, d = excluded.d, shares = excluded.shares, promoter_pct = excluded.promoter_pct;
  end if;
  get diagnostics n = row_count; return n;
end $$;

create or replace function public.tas_exch_tick(p_files int default 20) returns text language plpgsql security definer set search_path = public as $$
declare r record; kn int; got int := 0; lists int := 0; asked int := 0; j jsonb; t timestamp := now() at time zone 'Asia/Kolkata'; h jsonb := '{"User-Agent":"Mozilla/5.0","Accept":"*/*"}'; f text := 'DD-MM-YYYY'; nse text := 'https://www.nseindia.com/api/';
begin
  if extract(minute from t)::int % 15 = 5 and extract(hour from t) >= 7 then -- today's results every 15 minutes
    insert into tas_exch_job (k, kind, url) select 'res:' || x || ':today', 'res', nse || 'integrated-filing-results?index=' || x || '&from_date=' || to_char(t::date - 1, f) || '&to_date=' || to_char(t, f) || '&type=Integrated%20Filing-%20Financials&page=1&size=6000' from unnest(array['equities', 'sme']) x
      on conflict on constraint tas_exch_job_pkey do update set url = excluded.url, tries = 0, status = case when tas_exch_job.status = 'asked' then 'asked' else 'due' end;
  end if;
  if extract(minute from t)::int = 10 and extract(hour from t)::int in (7, 13, 19) then -- the calendars, holdings and pledges three times a day
    insert into tas_exch_job (k, kind, url) select v.k, v.kd, v.u from (values
      ('board:next', 'board', nse || 'corporate-board-meetings?index=equities&from_date=' || to_char(t::date - 7, f) || '&to_date=' || to_char(t::date + 120, f)), ('board:sme', 'board', nse || 'corporate-board-meetings?index=sme&from_date=' || to_char(t::date - 7, f) || '&to_date=' || to_char(t::date + 120, f)),
      ('action:next', 'action', nse || 'corporates-corporateActions?index=equities&from_date=' || to_char(t::date - 7, f) || '&to_date=' || to_char(t::date + 120, f)), ('action:sme', 'action', nse || 'corporates-corporateActions?index=sme&from_date=' || to_char(t::date - 7, f) || '&to_date=' || to_char(t::date + 120, f)),
      ('shp:now', 'shp', nse || 'corporate-share-holdings-master?index=equities&from_date=' || to_char(t::date - 10, f) || '&to_date=' || to_char(t, f)), ('pledge:now', 'pledge', nse || 'corporate-pledgedata?index=equities')) v(k, kd, u)
      on conflict on constraint tas_exch_job_pkey do update set url = excluded.url, tries = 0, status = case when tas_exch_job.status = 'asked' then 'asked' else 'due' end;
  end if;
  for r in select q.k, q.kind, q.prio, q.req, x.status_code, x.content, x.error_msg from tas_exch_job q join net._http_response x on x.id = q.req where q.status = 'asked' limit 2 loop
    begin
      if r.status_code = 200 and r.content is not null then kn := tas_exch_load(r.kind, r.k, r.prio, r.content); update tas_exch_job set status = 'ok', n = kn, req = null, note = null, done_at = now() where tas_exch_job.k = r.k; lists := lists + 1;
      else update tas_exch_job set status = case when tries >= 4 then 'error' else 'due' end, tries = tries + 1, req = null, note = left(coalesce(r.error_msg, 'HTTP ' || r.status_code), 200) where tas_exch_job.k = r.k; end if;
    exception when others then update tas_exch_job set status = 'error', req = null, note = left(sqlerrm, 200) where tas_exch_job.k = r.k;
    end;
    delete from net._http_response where id = r.req;
  end loop;
  update tas_exch_job set status = case when tries >= 4 then 'error' else 'due' end, tries = tries + 1, req = null, note = 'no answer' where status = 'asked' and req_at < now() - interval '4 minutes';
  for r in select q.k, q.url from tas_exch_job q where q.status = 'due' order by q.prio, q.k limit greatest(0, 2 - (select count(*) from tas_exch_job where status = 'asked')::int) loop
    update tas_exch_job set status = 'asked', req_at = now(), req = net.http_get(r.url, headers := h, timeout_milliseconds := 60000) where tas_exch_job.k = r.k;
  end loop;
  -- the result files themselves
  for r in select q.seq, q.req, x.status_code, x.content, x.error_msg from tas_result q join net._http_response x on x.id = q.req where q.status = 'asked' limit p_files * 2 loop
    begin
      j := case when r.status_code = 200 then tas_result_parse(r.content) end;
      if j is not null and j->'q' <> '{}'::jsonb then
        update tas_result set status = 'ok', req = null, note = null, d = j, months = round(((j->>'e')::date - (j->>'s')::date) / 30.4) where seq = r.seq; got := got + 1;
      else update tas_result set status = case when tries >= 3 then 'error' else 'due' end, tries = tries + 1, req = null, note = left(coalesce(r.error_msg, 'HTTP ' || r.status_code), 200) where seq = r.seq; end if;
    exception when others then update tas_result set status = 'error', req = null, note = left(sqlerrm, 200) where seq = r.seq;
    end;
    delete from net._http_response where id = r.req;
  end loop;
  update tas_result set status = case when tries >= 3 then 'error' else 'due' end, tries = tries + 1, req = null, note = 'no answer' where status = 'asked' and req_at < now() - interval '4 minutes';
  -- one basis a company and quarter: a standalone file is skipped in the back-fill when the consolidated one exists
  update tas_result a set status = 'skip' where a.status = 'due' and a.prio > 0 and not a.cons and exists (select 1 from tas_result b where b.symbol = a.symbol and b.qe = a.qe and b.cons);
  for r in select seq, xbrl from tas_result where status = 'due' order by prio, at desc limit greatest(0, p_files - (select count(*) from tas_result where status = 'asked')::int) loop
    update tas_result set status = 'asked', req_at = now(), req = net.http_get(r.xbrl, headers := h, timeout_milliseconds := 45000) where seq = r.seq; asked := asked + 1;
  end loop;
  return format('lists %s, results %s, asked %s', lists, got, asked);
end $$;

-- one row a company and quarter (consolidated when filed, latest revision), with the quarter before and the same quarter a year ago on the same basis
create or replace function public.tas_results_since(p_since date, p_instrument uuid default null) returns json language sql stable security definer set search_path = public as $$
  with pick as (select distinct on (symbol, qe) * from tas_result where status = 'ok' and (case when p_instrument is null then at >= p_since else instrument_id = p_instrument end) order by symbol, qe, cons desc, at desc),
  prev as (select p.seq, o.off, z.d from pick p cross join (values ('y', 12), ('p', 3)) o(off, m) cross join lateral (select r.d from tas_result r where r.symbol = p.symbol and r.cons = p.cons and r.status = 'ok' and r.months is not distinct from p.months and r.qe = (date_trunc('month', p.qe) - make_interval(months => o.m - 1) - interval '1 day')::date order by r.at desc limit 1) z)
  select coalesce(json_agg(json_build_object('id', p.instrument_id, 'symbol', p.symbol, 'name', p.name, 'qe', p.qe, 'cons', p.cons, 'aud', p.audited, 'rev', p.revised, 'at', p.at, 'kind', p.kind, 'doc', p.doc, 'm', p.months, 'q', p.d->'q', 'ytd', p.d->'y', 'b', p.d->'b',
    'y', (select v.d->'q' from prev v where v.seq = p.seq and v.off = 'y'), 'p', (select v.d->'q' from prev v where v.seq = p.seq and v.off = 'p')) order by p.at desc), '[]'::json) from pick p $$;
-- when the company filed the same quarter's results a year ago: the expected date of the next ones (an estimate, shown as such)
create or replace function public.tas_results_expected() returns json language sql stable security definer set search_path = public as $$
  with last as (select distinct on (symbol) symbol, name, instrument_id, qe from tas_result order by symbol, qe desc), nx as (select l.*, (date_trunc('month', l.qe) + interval '4 months' - interval '1 day')::date nq from last l where l.qe > current_date - 200)
  select coalesce(json_agg(json_build_object('id', n.instrument_id, 'symbol', n.symbol, 'name', n.name, 'qe', n.nq, 'd', (o.at + interval '1 year')::date) order by o.at), '[]'::json) from nx n
    cross join lateral (select min(r.at) at from tas_result r where r.symbol = n.symbol and r.qe = (date_trunc('month', n.nq) - interval '11 months' - interval '1 day')::date) o where o.at is not null and (o.at + interval '1 year')::date >= current_date $$;
revoke all on function public.tas_exch_load(text, text, int, text), public.tas_exch_tick(int) from public, anon, authenticated;
grant execute on function public.tas_results_since(date, uuid), public.tas_results_expected() to anon, authenticated;

insert into tas_exch_job (k, kind, url, prio) select 'res:' || x || ':' || a, 'res', 'https://www.nseindia.com/api/integrated-filing-results?index=' || x || '&from_date=' || to_char(a, 'DD-MM-YYYY') || '&to_date=' || to_char(least(a + interval '3 months' - interval '1 day', current_date), 'DD-MM-YYYY') || '&type=Integrated%20Filing-%20Financials&page=1&size=6000', p
  from unnest(array['equities', 'sme']) x, (values (date '2026-10-01', 1), (date '2025-10-01', 2), (date '2026-07-01', 3), (date '2026-04-01', 4), (date '2026-01-01', 5), (date '2025-07-01', 6), (date '2025-04-01', 7), (date '2025-01-01', 8)) v(a, p) on conflict do nothing;
insert into tas_exch_job (k, kind, url, prio) select 'action:' || a::date, 'action', 'https://www.nseindia.com/api/corporates-corporateActions?index=equities&from_date=' || to_char(a, 'DD-MM-YYYY') || '&to_date=' || to_char(a + interval '6 months' - interval '1 day', 'DD-MM-YYYY'), 2
  from generate_series(date '2005-01-01', date '2026-07-01', interval '6 months') a on conflict do nothing;
insert into tas_exch_job (k, kind, url, prio) select 'shp:' || a::date, 'shp', 'https://www.nseindia.com/api/corporate-share-holdings-master?index=equities&from_date=' || to_char(a, 'DD-MM-YYYY') || '&to_date=' || to_char(a + interval '3 months' - interval '1 day', 'DD-MM-YYYY'), 1
  from generate_series(date '2022-01-01', date '2026-10-01', interval '3 months') a on conflict do nothing;
insert into tas_exch_job (k, kind, url, prio) values ('board:next', 'board', 'https://www.nseindia.com/api/corporate-board-meetings?index=equities&from_date=' || to_char(current_date - 30, 'DD-MM-YYYY') || '&to_date=' || to_char(current_date + 120, 'DD-MM-YYYY'), 0),
  ('board:sme', 'board', 'https://www.nseindia.com/api/corporate-board-meetings?index=sme&from_date=' || to_char(current_date - 30, 'DD-MM-YYYY') || '&to_date=' || to_char(current_date + 120, 'DD-MM-YYYY'), 0),
  ('action:next', 'action', 'https://www.nseindia.com/api/corporates-corporateActions?index=equities&from_date=' || to_char(current_date - 7, 'DD-MM-YYYY') || '&to_date=' || to_char(current_date + 120, 'DD-MM-YYYY'), 0),
  ('action:sme', 'action', 'https://www.nseindia.com/api/corporates-corporateActions?index=sme&from_date=' || to_char(current_date - 400, 'DD-MM-YYYY') || '&to_date=' || to_char(current_date + 120, 'DD-MM-YYYY'), 0),
  ('pledge:now', 'pledge', 'https://www.nseindia.com/api/corporate-pledgedata?index=equities', 9) on conflict do nothing;
select cron.schedule('tas-exchange', '* * * * *', $$select public.tas_exch_tick(20)$$);
