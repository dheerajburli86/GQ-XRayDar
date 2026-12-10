-- An outside member whose phone already has a GQ FinXray account waits here until an admin confirms it is theirs.
alter table public.tas_finxray_user add column if not exists pending_finxray_id text;
