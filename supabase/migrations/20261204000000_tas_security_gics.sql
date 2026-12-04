-- Sectors now follow the heatmap (FinXray-style for India / US, GICS for Global). The GICS pair is kept beside them
-- for the cross-market scopes (Global / region / classification indices, GLOCOM, Weight Watcher).
alter table public.tas_security add column if not exists gics_sector text;
alter table public.tas_security add column if not exists gics_industry_group text;
