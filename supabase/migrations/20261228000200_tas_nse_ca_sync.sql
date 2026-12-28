-- The share factors behind India's market caps (tas_nse_ca) came from slices fetched by hand and stopped at 10 Dec 2026. The exchange calendar the app reads every
-- day (tas_event) carries the same bonus / split / consolidation notices, so new ones are copied over each day before the market caps are worked out.
create or replace function public.tas_nse_ca_sync() returns integer language sql set search_path = public, pg_temp as $$
  with n as (insert into tas_nse_ca (yr, half, sym, isin, series, subj, ex)
    select extract(year from e.d)::int, case when extract(month from e.d) <= 6 then 1 else 2 end, e.symbol, e.isin, 'EQ', e.text, e.d from tas_event e
     where e.kind = 'action' and e.cat in ('Bonus', 'Split', 'Consolidation') and e.isin is not null and e.d <= current_date + 15 and e.d > current_date - 400
       and not exists (select 1 from tas_nse_ca c where c.isin = e.isin and abs(c.ex - e.d) <= 3)
    on conflict (sym, ex, subj) do nothing returning 1) select count(*)::int from n
$$;
revoke all on function public.tas_nse_ca_sync() from public, anon, authenticated;
select cron.schedule('tas-nse-ca-sync', '10 13 * * *', 'select public.tas_nse_ca_sync()');
