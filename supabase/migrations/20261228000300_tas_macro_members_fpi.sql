-- Official economic series of many countries, who owned Indian companies quarter by quarter, and who was in an index on a past date. Read through ta-server only.
create table if not exists public.tas_macro_series (k text primary key, dates date[] not null, vals float8[] not null, source text not null, at timestamptz not null default now());
create table if not exists public.tas_index_change (index_name text not null, d date not null, n int not null, added text, added_name text, removed text, removed_name text, reason text, source text not null, primary key (index_name, d, n));
create table if not exists public.tas_index_snapshot (index_name text not null, d date not null, members jsonb not null, source text not null, primary key (index_name, d));
create table if not exists public.tas_shp_mix (symbol text not null, d date not null, instrument_id uuid, promoter float8, fpi float8, mf float8, ins float8, dom float8, at timestamptz not null default now(), primary key (symbol, d));
create index if not exists tas_shp_mix_d on public.tas_shp_mix (d, instrument_id);
alter table public.tas_macro_series enable row level security; alter table public.tas_index_change enable row level security; alter table public.tas_index_snapshot enable row level security; alter table public.tas_shp_mix enable row level security;
/** The share (in %) a class of holders has, as filed: the number under one named context. */
create or replace function public.tas_shp_share(c text, ctx text) returns float8 language sql immutable set search_path to 'public' as $f$
  select (regexp_match(c, 'ShareholdingAsAPercentageOfTotalNumberOfShares contextRef="' || ctx || '_ContextI"[^>]*>([0-9.]+(?:[eE]-?[0-9]+)?)<'))[1]::float8 * 100 $f$;
create or replace function public.tas_shp_mix_save(p_symbol text, p_d date, p_id uuid, c text) returns void language sql security definer set search_path to 'public' as $f$
  insert into tas_shp_mix (symbol, d, instrument_id, promoter, fpi, mf, ins, dom) select p_symbol, p_d, p_id, tas_shp_share(c, 'ShareholdingOfPromoterAndPromoterGroup'),
    coalesce(tas_shp_share(c, 'InstitutionsForeignPortfolioInvestorCategoryOne'), 0) + coalesce(tas_shp_share(c, 'InstitutionsForeignPortfolioInvestorCategoryTwo'), 0), coalesce(tas_shp_share(c, 'MutualFundsOrUTI'), 0), coalesce(tas_shp_share(c, 'InsuranceCompanies'), 0), coalesce(tas_shp_share(c, 'InstitutionsDomestic'), 0)
  on conflict (symbol, d) do update set instrument_id = excluded.instrument_id, promoter = excluded.promoter, fpi = excluded.fpi, mf = excluded.mf, ins = excluded.ins, dom = excluded.dom, at = now() $f$;
revoke all on function public.tas_shp_mix_save(text, date, uuid, text) from public, anon, authenticated;
do $$ declare s text := pg_get_functiondef('public.tas_shp_tick'::regproc); begin
  if position('tas_shp_mix_save' in s) = 0 then
    s := replace(s, 'get diagnostics k = row_count;', 'get diagnostics k = row_count; perform tas_shp_mix_save(r.symbol, r.d, r.instrument_id, r.content);');
    if position('tas_shp_mix_save' in s) = 0 then raise exception 'the line to change was not found'; end if; execute s;
  end if; end $$;
-- the files already read are read once more for this
update public.tas_shp_file set status = 'due', tries = 0 where status = 'ok' and d in ('2026-03-31', '2026-06-30', '2026-09-30');
