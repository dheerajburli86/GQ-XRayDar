-- Feature list: which partly built features can only be finished with a paid source or licence (shown as its own count).
alter table public.tas_feature add column if not exists needs_paid boolean not null default false;
