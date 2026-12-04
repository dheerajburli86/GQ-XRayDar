-- Weight Watcher for the GQ Index and US ETF Index sets: each member's share of the set at every quarter end (tas_* only).
alter table tas_index_set add column if not exists ww jsonb;
