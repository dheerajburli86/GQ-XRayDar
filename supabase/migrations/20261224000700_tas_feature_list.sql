-- The team's feature list, kept inside a GQ Chat group (owner, 24 Dec 2026). A group with features_on shows it under
-- "Feature list". Every new feature, and every change of status, is posted in that group by itself: the trigger does it, so
-- it does not matter whether a row came from the app, from a session with Claude or from SQL.
-- A bulk load says nothing: set local tas.feature_quiet = '1'.
create table if not exists tas_feature (
  id          bigserial primary key,
  no          text unique,
  section     text not null default 'New',
  sub_section text,
  title       text not null,
  detail      text,
  today       text,
  status      text not null default 'Not started' check (status in ('Not started', 'In progress', 'In review', 'Done', 'Live', 'Blocked')),
  progress    real not null default 0,
  priority    text,
  source      text,
  asked_by    text,
  target      date,
  note        text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists tas_feature_section on tas_feature (section, id);
alter table tas_feature enable row level security;
revoke all on tas_feature from anon, authenticated;
alter table tas_room add column if not exists features_on boolean not null default false;

create or replace function tas_feature_post(p_body text) returns void language plpgsql as $$
begin
  insert into tas_message (room_id, user_id, bot, body) select id, null, true, left(p_body, 3900) from tas_room where features_on;
  update tas_room set last_msg_at = now() where features_on;
end $$;
revoke all on function tas_feature_post(text) from public, anon, authenticated;

create or replace function tas_feature_added() returns trigger language plpgsql as $$
declare n int; b text;
begin
  if coalesce(current_setting('tas.feature_quiet', true), '') = '1' then return null; end if;
  select count(*), string_agg('• ' || title || coalesce(' (' || no || ')', '') || case when coalesce(detail, '') <> '' then ': ' || detail else '' end, E'\n' order by id) into n, b from fresh;
  if n > 0 then perform tas_feature_post(case when n = 1 then 'New on the feature list' else n || ' new on the feature list' end || E'\n' || b); end if;
  return null;
end $$;
create or replace function tas_feature_changed() returns trigger language plpgsql as $$
declare n int; b text;
begin
  if coalesce(current_setting('tas.feature_quiet', true), '') = '1' then return null; end if;
  select count(*), string_agg('• ' || f.title || ': ' || o.status || ' → ' || f.status || case when coalesce(f.note, '') <> coalesce(o.note, '') and f.note <> '' then '. ' || f.note else '' end, E'\n' order by f.id)
    into n, b from fresh f join old_rows o on o.id = f.id where f.status <> o.status;
  if n > 0 then perform tas_feature_post(E'Feature list updated\n' || b); end if;
  return null;
end $$;
drop trigger if exists tas_feature_added on tas_feature;
create trigger tas_feature_added after insert on tas_feature referencing new table as fresh for each statement execute function tas_feature_added();
drop trigger if exists tas_feature_changed on tas_feature;
create trigger tas_feature_changed after update on tas_feature referencing new table as fresh old table as old_rows for each statement execute function tas_feature_changed();
