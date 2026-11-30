-- Events pushed to us by the GQ FinXray / GQuants API feed. Server-only (RLS on, no policies).
create table if not exists tas_finxray_event (
  id          bigserial primary key,
  received_at timestamptz not null default now(),
  event_id    text,
  event_type  text,
  payload     jsonb not null
);
create unique index if not exists tas_finxray_event_dedup on tas_finxray_event (event_id) where event_id is not null;
create index if not exists tas_finxray_event_time on tas_finxray_event (received_at desc);
alter table tas_finxray_event enable row level security;
