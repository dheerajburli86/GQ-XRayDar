-- RSGloLoc V1, stock strategies: dividend-adjusted daily prices (Shankar Sir, 23 Dec 2026: adjusted close, 2008 onwards) and the weekly result.
-- Read and written by the server role only. pg_cron fetches a slice per call through pg_net and is a no-op when nothing is due.
create table if not exists public.tas_rsgl_px (
  ticker text primary key, name text, currency text, dates date[], adj float8[], close float8[], vol float8[], bars int,
  source text, status text not null default 'due', note text, tries int not null default 0, req bigint, req_at timestamptz, fetched_at timestamptz);
create table if not exists public.tas_rsgl_result (key text primary key, as_of date, version text, report jsonb not null, book jsonb, updated_at timestamptz not null default now());
alter table public.tas_rsgl_px enable row level security;
alter table public.tas_rsgl_result enable row level security;
revoke all on public.tas_rsgl_px, public.tas_rsgl_result from anon, authenticated;

create or replace function public.tas_rsgl_px_tick(p_batch int default 40) returns text language plpgsql security definer set search_path = public as $$
declare r record; j jsonb; k jsonb; off int; loaded int := 0; bad int := 0; asked int := 0;
begin
  for r in select p.ticker, p.req, p.tries, h.status_code, h.content, h.error_msg from tas_rsgl_px p join net._http_response h on h.id = p.req where p.status = 'asked' limit p_batch loop
    begin
      j := r.content::jsonb->'chart'; k := j->'result'->0;
      if r.status_code = 200 and jsonb_typeof(k->'timestamp') = 'array' then
        off := coalesce((k->'meta'->>'gmtoffset')::int, 0);
        update tas_rsgl_px p set name = coalesce(k->'meta'->>'longName', k->'meta'->>'shortName'), currency = k->'meta'->>'currency',
          dates = a.d, adj = a.a, close = a.c, vol = a.v, bars = cardinality(a.d), source = 'Yahoo Finance adjusted close', status = 'ok', note = null, tries = 0, req = null, fetched_at = now()
        from (select array_agg(d order by d) d, array_agg(a order by d) a, array_agg(c order by d) c, array_agg(v order by d) v from (
          select distinct on (d) d, a, c, v from (
            select (to_timestamp(t.x::float8 + off) at time zone 'UTC')::date d, t.n, nullif(ac.x, 'null')::float8 a, nullif(cl.x, 'null')::float8 c, nullif(vo.x, 'null')::float8 v
            from jsonb_array_elements_text(k->'timestamp') with ordinality t(x, n)
            left join jsonb_array_elements_text(coalesce(k->'indicators'->'adjclose'->0->'adjclose', k->'indicators'->'quote'->0->'close')) with ordinality ac(x, n) using (n)
            left join jsonb_array_elements_text(k->'indicators'->'quote'->0->'close') with ordinality cl(x, n) using (n)
            left join jsonb_array_elements_text(k->'indicators'->'quote'->0->'volume') with ordinality vo(x, n) using (n)) z
          order by d, n desc) y) a where p.ticker = r.ticker;
        loaded := loaded + 1;
      elsif r.status_code = 404 or (r.status_code = 200 and j is not null) then
        update tas_rsgl_px set status = 'none', note = left(coalesce(j->'error'->>'description', 'no prices returned'), 200), req = null, fetched_at = now() where ticker = r.ticker; bad := bad + 1;
      else
        update tas_rsgl_px set status = case when tries >= 5 then 'error' else 'due' end, tries = tries + 1, note = left(coalesce(r.error_msg, 'HTTP ' || r.status_code), 200), req = null where ticker = r.ticker; bad := bad + 1;
      end if;
    exception when others then
      update tas_rsgl_px set status = 'error', note = left(sqlerrm, 200), req = null where ticker = r.ticker; bad := bad + 1;
    end;
    delete from net._http_response where id = r.req;
  end loop;
  update tas_rsgl_px set status = 'due', tries = tries + 1, req = null where status = 'asked' and req_at < now() - interval '5 minutes' and tries < 5;
  if not exists (select 1 from tas_rsgl_px where status = 'asked') then
    for r in select ticker from tas_rsgl_px where status = 'due' order by ticker limit p_batch loop
      update tas_rsgl_px set status = 'asked', req_at = now(), req = net.http_get('https://query1.finance.yahoo.com/v8/finance/chart/' || replace(replace(r.ticker, '^', '%5E'), '&', '%26')
        || '?period1=1199145600&period2=' || (extract(epoch from now())::bigint + 86400) || '&interval=1d', headers := '{"User-Agent":"Mozilla/5.0"}'::jsonb, timeout_milliseconds := 45000) where ticker = r.ticker;
      asked := asked + 1;
    end loop;
  end if;
  return format('loaded %s, not loaded %s, asked %s', loaded, bad, asked);
end $$;
revoke all on function public.tas_rsgl_px_tick(int) from public, anon, authenticated;

-- every minute while prices are due; the whole list is asked again each Saturday 03:00 UTC, because adjusted closes are restated after every dividend
select cron.schedule('tas-rsgl-px', '* * * * *', $$select case when exists (select 1 from public.tas_rsgl_px where status in ('due', 'asked')) then public.tas_rsgl_px_tick(40) end$$);
select cron.schedule('tas-rsgl-px-weekly', '0 3 * * 6', $$update public.tas_rsgl_px set status = 'due', tries = 0$$);
