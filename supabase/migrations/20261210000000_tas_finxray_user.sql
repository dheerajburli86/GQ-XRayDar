-- GQ FinXray partner link: one row per XRayDar user who registered with FinXray. Server-only (RLS on, no policies).
create table if not exists tas_finxray_user (
  user_id          uuid primary key references tas_user(id) on delete cascade,
  finxray_user_id  text unique,
  status           text not null default 'pending',   -- pending | active | error
  email            text,
  phone            text,
  first_name       text,
  last_name        text,
  error            text,
  plan             jsonb,                              -- latest subscription / payment event data
  registered_at    timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
alter table tas_finxray_user enable row level security;
