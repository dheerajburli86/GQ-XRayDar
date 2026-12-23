-- The engine re-derives GLOCOM / LOCOM history every night, so a past week can change. This table keeps the newest reading of every good run as it was
-- that day and never rewrites it: point-in-time from 22 Dec 2026 on. Server only.
create table if not exists public.tas_glocom_frozen (scope_key text not null, grp text not null, d date not null, run_id text not null, w float8, p6m float8, p1y float8, label text, rank float8, score float8, n float8, stored_at timestamptz not null default now(), primary key (scope_key, grp, d));
alter table public.tas_glocom_frozen enable row level security;
revoke all on public.tas_glocom_frozen from anon, authenticated;
create or replace function public.tas_glocom_freeze() returns int language plpgsql security definer set search_path = public as $$
declare n int := 0; v_run text;
begin
  select run_id into v_run from tas_calc_run where status = 'ok' order by run_id desc limit 1;
  if v_run is null or exists (select 1 from tas_glocom_frozen where run_id = v_run) then return 0; end if;
  insert into tas_glocom_frozen (scope_key, grp, d, run_id, w, p6m, p1y, label, rank, score, n)
  select t.scope_key, g.key, (t.data::jsonb->'dates'->>-1)::date, t.run_id, (g.value->'w'->>-1)::float8, (g.value->'p6m'->>-1)::float8, (g.value->'p1y'->>-1)::float8, g.value->'label'->>-1, (g.value->'rank'->>-1)::float8, (g.value->'score'->>-1)::float8, (g.value->'n'->>-1)::float8
  from tas_glocom_weekly t, jsonb_each(t.data::jsonb->'groups') g where t.run_id = v_run and coalesce((g.value->'n'->>-1)::float8, 0) > 0
  on conflict do nothing;
  get diagnostics n = row_count; return n;
end $$;
revoke all on function public.tas_glocom_freeze() from public, anon, authenticated;
select cron.schedule('tas-glocom-freeze', '20 * * * *', $$select public.tas_glocom_freeze()$$);
