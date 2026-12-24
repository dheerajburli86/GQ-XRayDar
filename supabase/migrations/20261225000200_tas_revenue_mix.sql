-- Where each US company says its sales come from (annual report, by place and by product; FMP), and those shares on the screen rows.
create table if not exists public.tas_revenue_mix (instrument_id text primary key, symbol text not null, geo_date date, geo jsonb, product_date date, product jsonb, us_pct float8, china_pct float8, europe_pct float8, top_product_pct float8, updated_at timestamptz not null default now());
alter table public.tas_revenue_mix enable row level security;
do $$ begin if not exists (select 1 from pg_policies where tablename = 'tas_revenue_mix') then create policy tas_revenue_mix_read on public.tas_revenue_mix for select using (true); end if; end $$;
grant select on public.tas_revenue_mix to anon, authenticated;
do $$ begin if not exists (select 1 from pg_proc where proname = 'tas_row_extras_in') then alter function public.tas_row_extras() rename to tas_row_extras_in; end if; end $$;
create or replace function public.tas_row_extras() returns json language sql stable security definer set search_path = public as $$
  select (tas_row_extras_in()::jsonb || coalesce((select jsonb_object_agg(instrument_id, jsonb_strip_nulls(jsonb_build_object('us', us_pct, 'cn', china_pct, 'eu', europe_pct, 'tp', top_product_pct))) from tas_revenue_mix where coalesce(us_pct, china_pct, europe_pct, top_product_pct) is not null), '{}'::jsonb))::json $$;
grant execute on function public.tas_row_extras() to anon, authenticated;
