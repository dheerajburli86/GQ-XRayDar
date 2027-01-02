-- Every GQ FinXray alert of a linked person, kept for good (FinXray itself answers only for the last days). Keyed by the FinXray
-- account, and read only through that person's own link in tas_finxray_user. Server only.
create table if not exists tas_finxray_alert (finxray_user_id text not null, alert_id text not null, html text not null default '', images jsonb not null default '[]', sent_at timestamptz not null default now(), at timestamptz not null default now(), primary key (finxray_user_id, alert_id));
create index if not exists tas_finxray_alert_time on tas_finxray_alert (finxray_user_id, sent_at desc);
alter table tas_finxray_alert enable row level security;
revoke all on tas_finxray_alert from anon, authenticated;
alter table tas_finxray_user add column if not exists sync_at timestamptz, add column if not exists sync_error text, add column if not exists seen_at timestamptz;
