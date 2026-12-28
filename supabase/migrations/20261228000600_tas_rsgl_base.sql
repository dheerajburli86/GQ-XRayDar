-- Shankar Sir's weekly history files for RS GloLoc (server/lib/rsglBase.mjs). Carries GLOCOM bands: server only.
create table if not exists tas_rsgl_base (scope_key text primary key, data jsonb not null, to_date date not null, loaded_by uuid, loaded_at timestamptz not null default now());
alter table tas_rsgl_base enable row level security;
revoke all on tas_rsgl_base from anon, authenticated;
