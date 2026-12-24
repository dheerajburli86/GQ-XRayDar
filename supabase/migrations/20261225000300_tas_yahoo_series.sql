-- Two futures no other feed here carries (US steel coil, cotton), read once a day from Yahoo's public chart file into the chart-only series.
create or replace function public.tas_free_load_series(p_k text, p_arg text, c text) returns int language plpgsql security definer set search_path = public as $$
declare r jsonb := c::jsonb #> '{chart,result,0}'; a text[] := string_to_array(p_arg, '|'); ds date[]; cs float8[];
begin
  select array_agg(d order by d), array_agg(v order by d) into ds, cs from (select distinct on (d) d, v from (select (to_timestamp((t.x #>> '{}')::float8) at time zone 'UTC')::date d, case when jsonb_typeof(q.x) = 'number' then (q.x #>> '{}')::float8 end v, i
    from jsonb_array_elements(r->'timestamp') with ordinality t(x, i) join jsonb_array_elements(r #> '{indicators,quote,0,close}') with ordinality q(x, i) using (i)) z where v > 0 order by d, i desc) y;
  if coalesce(array_length(ds, 1), 0) < 200 then raise exception 'only % prices', coalesce(array_length(ds, 1), 0); end if;
  insert into tas_extra_series (symbol, label, category, region, country, currency, source, dates, close, updated_at) values (a[1], a[2], 'Commodity', 'World', 'World', 'USD', 'Yahoo Finance end-of-day', ds, cs, now())
    on conflict (symbol) do update set dates = excluded.dates, close = excluded.close, updated_at = now();
  return array_length(ds, 1);
end $$;
revoke all on function public.tas_free_load_series(text, text, text) from public, anon, authenticated;
do $$ declare f text; begin
  f := pg_get_functiondef('public.tas_free_tick()'::regprocedure);
  if f not like '%tas_free_load_series%' then
    execute replace(f, 'n := tas_free_load(r.kind, r.arg, r.content);', 'n := case when r.kind = ''series'' then tas_free_load_series(r.k, r.arg, r.content) else tas_free_load(r.kind, r.arg, r.content) end;');
  end if; end $$;
insert into public.tas_free_job (k, kind, arg, url, every_min) values
  ('s:HRC', 'series', 'HRC=F|US steel coil (HRC futures)', 'https://query1.finance.yahoo.com/v8/finance/chart/HRC%3DF?period1=946684800&period2=9999999999&interval=1d', 1440),
  ('s:CT', 'series', 'CT=F|Cotton (futures)', 'https://query1.finance.yahoo.com/v8/finance/chart/CT%3DF?period1=946684800&period2=9999999999&interval=1d', 1440) on conflict (k) do nothing;
