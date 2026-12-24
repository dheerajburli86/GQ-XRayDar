-- Comments under stocks and shared items, one row of scores a day, and holder changes read from quarter-end filings only. Already applied (24 Dec 2026).
create table if not exists public.tas_comment (id bigint generated always as identity primary key, topic text not null, user_id uuid not null, text text not null, hidden boolean not null default false, created_at timestamptz not null default now());
create index if not exists tas_comment_topic on public.tas_comment (topic, id desc);
alter table public.tas_comment enable row level security;
revoke all on public.tas_comment from anon, authenticated;
create table if not exists public.tas_score_day (d date not null, id text not null, s smallint, p jsonb, primary key (id, d));
alter table public.tas_score_day enable row level security;
revoke all on public.tas_score_day from anon, authenticated;
create or replace function public.tas_holder_changes(p_min double precision default 0.25)
 returns json language sql stable security definer set search_path to 'public' as $function$
  -- quarter-end filings only: a filing made in between (after a share issue) names just a few holders, so everyone else looked new
  with f as (select symbol, d, instrument_id, name cname, status, row_number() over (partition by symbol order by d desc) rn from tas_shp_file where to_char(d, 'MM-DD') in ('03-31','06-30','09-30','12-31')),
  a as (select n.symbol, n.d, p.d pd, n.instrument_id, n.cname from f n join f p on p.symbol = n.symbol and p.rn = 2 and p.status = 'ok' where n.rn = 1 and n.status = 'ok' and exists (select 1 from tas_holder h where h.symbol = n.symbol and h.d = p.d and not h.promoter)),
  j as (select a.symbol, a.cname, a.instrument_id, a.d, a.pd, coalesce(x.name, y.name) h, coalesce(x.kind, y.kind) kind, x.pct, y.pct prev
    from a join lateral (select nk from tas_holder where symbol = a.symbol and d in (a.d, a.pd) and not promoter group by nk) k on true
    left join tas_holder x on x.symbol = a.symbol and x.d = a.d and x.nk = k.nk and not x.promoter left join tas_holder y on y.symbol = a.symbol and y.d = a.pd and y.nk = k.nk and not y.promoter)
  select json_build_object('rows', coalesce((select json_agg(j) from j where abs(coalesce(pct, 0) - coalesce(prev, 0)) >= p_min), '[]'::json), 'companies', (select count(*) from a), 'waiting', (select count(*) from tas_shp_file where status in ('due', 'asked'))) $function$;
