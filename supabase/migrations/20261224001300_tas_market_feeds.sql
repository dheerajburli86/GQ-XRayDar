-- Two free NSE feeds and the "Report a problem" box. FII / DII cash-market totals (NSE publishes the latest day only, so history starts the day this
-- was switched on) and share issues (open, coming, past). pg_cron calls tas_feeds_tick() every 5 minutes; it reads answers, then asks what is due.
create table if not exists public.tas_fii_dii (d date not null, who text not null, buy float8, sell float8, net float8, at timestamptz not null default now(), primary key (d, who));
create table if not exists public.tas_ipo (symbol text not null, start_d date not null, end_d date, name text not null, board text, issue_type text, price text, size float8, status text, listing_d date, issue_price text, times float8, updated_at timestamptz not null default now(), primary key (symbol, start_d));
create index if not exists tas_ipo_start on public.tas_ipo (start_d desc);
create table if not exists public.tas_feed_job (k text primary key, url text not null, every_min int not null, next_at timestamptz not null default now(), req bigint, req_at timestamptz, note text, ok_at timestamptz);
create table if not exists public.tas_problem (id bigint generated always as identity primary key, user_id uuid, page text, text text not null, status text not null default 'open', reply text, created_at timestamptz not null default now(), updated_at timestamptz not null default now());
alter table public.tas_fii_dii enable row level security; alter table public.tas_ipo enable row level security; alter table public.tas_feed_job enable row level security; alter table public.tas_problem enable row level security;
drop policy if exists tas_fii_dii_read on public.tas_fii_dii; create policy tas_fii_dii_read on public.tas_fii_dii for select using (true);
drop policy if exists tas_ipo_read on public.tas_ipo; create policy tas_ipo_read on public.tas_ipo for select using (true);
grant select on public.tas_fii_dii, public.tas_ipo to anon, authenticated; revoke all on public.tas_feed_job, public.tas_problem from anon, authenticated;
insert into public.tas_feed_job (k, url, every_min) values
  ('fii', 'https://www.nseindia.com/api/fiidiiTradeReact', 60), ('ipo_now', 'https://www.nseindia.com/api/ipo-current-issue', 20),
  ('ipo_next', 'https://www.nseindia.com/api/all-upcoming-issues?category=ipo', 120), ('ipo_past', 'https://www.nseindia.com/api/public-past-issues', 720) on conflict (k) do nothing;

create or replace function public.tas_feed_date(t text) returns date language sql immutable as $$ select case when t ~* '^\d{1,2}-[a-z]{3}-\d{4}' then to_date(t, 'DD-Mon-YYYY') end $$;
create or replace function public.tas_feed_num(t text) returns float8 language sql immutable as $$ select case when replace(trim(t), ',', '') ~* '^-?\d+(\.\d+)?(e[+-]?\d+)?$' then replace(trim(t), ',', '')::float8 end $$;

create or replace function public.tas_feed_load(p_k text, c text) returns int language plpgsql security definer set search_path = public as $$
declare n int := 0;
begin
  if jsonb_typeof(c::jsonb) <> 'array' then raise exception 'not a list'; end if;
  if p_k = 'fii' then
    insert into tas_fii_dii (d, who, buy, sell, net) select tas_feed_date(e->>'date'), case when e->>'category' ~* 'DII' then 'DII' else 'FII' end, tas_feed_num(e->>'buyValue'), tas_feed_num(e->>'sellValue'), tas_feed_num(e->>'netValue')
      from jsonb_array_elements(c::jsonb) e where tas_feed_date(e->>'date') is not null and tas_feed_num(e->>'netValue') is not null
      on conflict (d, who) do update set buy = excluded.buy, sell = excluded.sell, net = excluded.net, at = now();
  elsif p_k = 'ipo_past' then
    insert into tas_ipo (symbol, start_d, end_d, name, board, issue_type, price, listing_d, issue_price, status)
      select distinct on (sy, s) sy, s, tas_feed_date(x->>'ipoEndDate'), trim(coalesce(x->>'companyName', x->>'company')), case when x->>'securityType' ~* 'SME' then 'SME' else 'Main board' end, x->>'issueType', nullif(x->>'priceRange', '-'), tas_feed_date(x->>'listingDate'), nullif(x->>'issuePrice', '-'), 'Closed'
      from (select e x, trim(e->>'symbol') sy, tas_feed_date(e->>'ipoStartDate') s from jsonb_array_elements(c::jsonb) e) q where sy <> '' and s is not null and coalesce(x->>'companyName', x->>'company') is not null order by sy, s
      on conflict (symbol, start_d) do update set end_d = excluded.end_d, price = coalesce(excluded.price, tas_ipo.price), listing_d = coalesce(excluded.listing_d, tas_ipo.listing_d), issue_price = coalesce(excluded.issue_price, tas_ipo.issue_price),
        issue_type = coalesce(excluded.issue_type, tas_ipo.issue_type), status = case when excluded.end_d < (now() at time zone 'Asia/Kolkata')::date then 'Closed' else tas_ipo.status end, updated_at = now()
      where (tas_ipo.end_d, tas_ipo.listing_d, tas_ipo.issue_price, tas_ipo.status) is distinct from (excluded.end_d, excluded.listing_d, excluded.issue_price, 'Closed');
  else
    insert into tas_ipo (symbol, start_d, end_d, name, board, issue_type, price, size, status, times)
      select distinct on (sy, s) sy, s, tas_feed_date(x->>'issueEndDate'), trim(x->>'companyName'), case when x->>'series' ~* 'SME' then 'SME' else 'Main board' end, x->>'issueType', x->>'issuePrice', tas_feed_num(x->>'issueSize'), case when p_k = 'ipo_now' then 'Open' else 'Coming' end,
        coalesce(tas_feed_num(x->>'noOfTotalMeantcons'), tas_feed_num(x->>'noOfTime'))
      from (select e x, trim(e->>'symbol') sy, tas_feed_date(e->>'issueStartDate') s from jsonb_array_elements(c::jsonb) e) q where sy <> '' and s is not null and x->>'companyName' is not null order by sy, s, (x->>'category' = 'Total') desc nulls last
      on conflict (symbol, start_d) do update set end_d = excluded.end_d, name = excluded.name, board = excluded.board, issue_type = excluded.issue_type, price = excluded.price, size = coalesce(excluded.size, tas_ipo.size), times = coalesce(excluded.times, tas_ipo.times),
        status = case when tas_ipo.status = 'Open' and excluded.status = 'Coming' then 'Open' else excluded.status end, updated_at = now();
  end if;
  get diagnostics n = row_count; return n;
end $$;

create or replace function public.tas_feeds_tick() returns text language plpgsql security definer set search_path = public as $$
declare r record; n int; out text := ''; h jsonb := '{"User-Agent":"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36","Accept":"application/json,*/*"}';
begin
  for r in select j.k, j.req, x.status_code, x.content, x.error_msg from tas_feed_job j join net._http_response x on x.id = j.req loop
    begin
      if r.status_code = 200 then n := tas_feed_load(r.k, r.content); update tas_feed_job set req = null, ok_at = now(), note = n || ' rows' where k = r.k; out := out || r.k || ' ' || n || '; ';
      else update tas_feed_job set req = null, next_at = now() + interval '10 minutes', note = left(coalesce(r.error_msg, 'HTTP ' || r.status_code), 200) where k = r.k; end if;
    exception when others then update tas_feed_job set req = null, next_at = now() + interval '30 minutes', note = left(sqlerrm, 200) where k = r.k;
    end;
    delete from net._http_response where id = r.req;
  end loop;
  update tas_feed_job set req = null where req is not null and req_at < now() - interval '15 minutes';
  update tas_ipo set status = 'Closed', updated_at = now() where status in ('Open', 'Coming') and end_d < (now() at time zone 'Asia/Kolkata')::date;
  for r in select k, url from tas_feed_job where req is null and next_at <= now() loop
    update tas_feed_job set req_at = now(), next_at = now() + make_interval(mins => every_min), req = net.http_get(r.url, headers := h, timeout_milliseconds := 45000) where k = r.k;
  end loop;
  return out;
end $$;
revoke all on function public.tas_feeds_tick(), public.tas_feed_load(text, text) from public, anon, authenticated;
select cron.schedule('tas-feeds', '*/5 * * * *', 'select public.tas_feeds_tick()');
