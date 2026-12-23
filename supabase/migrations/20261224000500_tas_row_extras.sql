-- Day-by-day facts that the nightly engine does not carry, joined to the screen rows in the browser and on the server (India): delivery, promoter
-- holding and pledge, and the latest quarterly result. One JSON object {instrument id: {...}}.
create or replace function public.tas_row_extras() returns json language sql stable security definer set search_path = public as $$
  with last as (select max(date) d from india_delivery_daily), dl as (
    select x.instrument_id iid, x.date, coalesce(x.traded_qty, 0) + coalesce(x.bse_traded_qty, 0) t, coalesce(x.delivery_qty, 0) + coalesce(x.bse_delivery_qty, 0) dq, row_number() over (partition by x.instrument_id order by x.date desc) k
    from india_delivery_daily x, last where x.date > last.d - 45),
  del as (select iid, max(date) d, max(case when k = 1 and t > 0 then round(100.0 * dq / t, 1) end) dp, round(avg(case when k between 2 and 21 and t > 0 then 100.0 * dq / t end), 1) da, count(*) filter (where k between 2 and 21) n,
      round((max(case when k = 1 then dq end) / nullif(avg(case when k between 2 and 21 then dq end), 0))::numeric, 2) dx from dl where k <= 21 group by iid having max(date) >= (select d - 7 from last)),
  pr as (select instrument_id iid, (array_agg(promoter order by d desc))[1] p0, (array_agg(promoter order by d desc))[2] p1, (array_agg(promoter order by d desc))[5] p4, max(d) d from tas_promoter where instrument_id is not null and extract(day from d) >= 28 and extract(month from d)::int % 3 = 0 group by 1),
  pl as (select instrument_id iid, (array_agg(pct_promoter order by seen desc))[1] g0, (array_agg(pct_promoter order by seen desc))[2] g1 from tas_pledge where instrument_id is not null group by 1),
  rs as (select distinct on (instrument_id) instrument_id iid, symbol, qe, cons, months, at, d from tas_result where status = 'ok' and instrument_id is not null order by instrument_id, qe desc, cons desc, at desc),
  rj as (select rs.iid, rs.qe, rs.at, rs.d->'q' q, (select r.d->'q' from tas_result r where r.symbol = rs.symbol and r.cons = rs.cons and r.status = 'ok' and r.months is not distinct from rs.months and r.qe = (date_trunc('month', rs.qe) - interval '11 months' - interval '1 day')::date order by r.at desc limit 1) y from rs),
  ids as (select iid from del where iid is not null union select iid from pr union select iid from pl union select iid from rs)
  select coalesce(json_object_agg(ids.iid, json_strip_nulls(json_build_object('dd', del.d, 'dp', del.dp, 'da', case when del.n >= 10 then del.da end, 'dx', case when del.n >= 10 then del.dx end, 'p', pr.p0, 'pq', pr.p1, 'py', pr.p4, 'g', pl.g0, 'gp', pl.g1,
    'qe', rj.qe, 'ra', rj.at::date, 'r', rj.q->'rev', 'ry', rj.y->'rev', 'n', coalesce(rj.q->'own', rj.q->'pat'), 'ny', coalesce(rj.y->'own', rj.y->'pat')))), '{}'::json)
  from ids left join del using (iid) left join pr using (iid) left join pl using (iid) left join rj using (iid) $$;
grant execute on function public.tas_row_extras() to anon, authenticated;
-- the names a saved screen matched at its last check, so an alert can say which are new
create table if not exists public.tas_screen_state (user_id uuid not null, rule_id text not null, as_of text not null, ids text[] not null default '{}', updated_at timestamptz not null default now(), primary key (user_id, rule_id));
alter table public.tas_screen_state enable row level security; revoke all on public.tas_screen_state from anon, authenticated;
