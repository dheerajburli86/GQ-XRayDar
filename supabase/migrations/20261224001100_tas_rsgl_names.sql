-- Names of RSGL-DB-V1.2-24DEC2026 (Shankar Sir): SS is SWWS (Stocks Within Winning Sectors); the exact name stands beside each stored result.
alter table public.tas_rsgl_result add column if not exists name text;
update public.tas_rsgl_result r set key = m.k, name = m.n, report = r.report || jsonb_build_object('key', m.k, 'name', m.n)
from (values ('us_ss', 'rs_glo_us_swws', 'RS Glo US SWWS (V1)'), ('global_ss', 'rs_glo_global_swws', 'RS Glo Global SWWS (V1)'), ('india_ss', 'rs_loc_swws', 'RS Loc SWWS (V1)')) m(old, k, n)
where r.key = m.old;
comment on table public.tas_rsgl_result is 'RS GloLoc Umbrella Strategy: weekly results of RS Glo US SWWS (V1), RS Glo Global SWWS (V1) and RS Loc SWWS (V1)';
