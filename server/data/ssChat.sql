-- SS Chat: its own database (nothing of XRayDar is in it). Run at every start; every statement is safe to repeat.
-- The chat tables have the same names and columns as in GQ Chat, so both use the same code (community.mjs, extBots.mjs, userdata.mjs).
create table if not exists ss_key (name text primary key, value text not null);
create table if not exists ss_login (id uuid primary key default gen_random_uuid(), email text not null unique, pass text not null, name text, created_at timestamptz not null default now());
create table if not exists ss_session (token_hash text primary key, user_id uuid not null references ss_login(id) on delete cascade, created_at timestamptz not null default now(), expires_at timestamptz not null);
create index if not exists ss_session_user on ss_session (user_id);
create table if not exists ss_reset (user_id uuid primary key references ss_login(id) on delete cascade, token_hash text not null, code_hash text not null, tries int not null default 0, expires_at timestamptz not null);

create table if not exists tas_user (
  id uuid primary key, email text not null, name text, display_name text, username text, phone text, avatar text, avatar_at timestamptz,
  role text not null default 'analyst', audience text not null default 'outside', agent_access jsonb not null default '{"enabled": false, "sources": []}'::jsonb,
  settings jsonb not null default '{}'::jsonb, created_via text, telegram_user_id text unique, telegram_chat_id text, telegram_name text, share_chat_id text, share_name text,
  created_at timestamptz not null default now(), last_seen_at timestamptz);
create unique index if not exists tas_user_username_key on tas_user (lower(username)) where username is not null;
alter table tas_user add column if not exists seen_at timestamptz; -- when the app was last open in front of them
create unique index if not exists tas_user_phone_uniq on tas_user (phone) where phone is not null;
create table if not exists tas_user_doc (user_id uuid not null references tas_user(id) on delete cascade, key text not null, value jsonb not null, updated_at timestamptz not null default now(), primary key (user_id, key));
create table if not exists tas_audit (id bigserial primary key, at timestamptz not null default now(), user_id uuid, actor text not null, category text not null, action text not null, detail jsonb not null default '{}'::jsonb);
create table if not exists tas_share (
  id uuid primary key default gen_random_uuid(), owner_id uuid not null references tas_user(id) on delete cascade, kind text not null, source_key text not null, source_item text not null, title text not null, payload jsonb not null,
  visibility text not null, created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create table if not exists tas_share_member (share_id uuid not null references tas_share(id) on delete cascade, user_id uuid not null references tas_user(id) on delete cascade, primary key (share_id, user_id));

create table if not exists tas_room (
  id uuid primary key default gen_random_uuid(), kind text not null check (kind in ('room', 'board', 'group', 'dm')), name text, description text,
  visibility text not null default 'private' check (visibility in ('public', 'private')), dm_key text unique, created_by uuid references tas_user(id) on delete set null,
  created_at timestamptz not null default now(), last_msg_at timestamptz not null default now(),
  bot_on boolean not null default false, bot_mode text not null default 'mention', bot_by uuid references tas_user(id) on delete set null, bot_since timestamptz);
create index if not exists tas_room_public on tas_room (visibility, kind, last_msg_at desc);
create table if not exists tas_room_member (
  room_id uuid not null references tas_room(id) on delete cascade, user_id uuid not null references tas_user(id) on delete cascade,
  role text not null default 'member' check (role in ('owner', 'admin', 'member')), joined_at timestamptz not null default now(), last_read_id bigint not null default 0, primary key (room_id, user_id));
create index if not exists tas_room_member_user on tas_room_member (user_id);

create table if not exists tas_ext_bot (
  id uuid primary key default gen_random_uuid(), owner_id uuid not null references tas_user(id) on delete cascade, name text not null, description text, token_hash text not null unique, token_hint text not null,
  webhook_url text, webhook_secret text not null, phone text check (phone is null or phone ~ '^\+999[0-9]{8}$'), discoverable boolean not null default false,
  created_at timestamptz not null default now(), revoked_at timestamptz, last_seen_at timestamptz, last_webhook_error text);
create index if not exists tas_ext_bot_owner on tas_ext_bot (owner_id);
create unique index if not exists tas_ext_bot_phone_uq on tas_ext_bot (phone) where phone is not null and revoked_at is null;
create table if not exists tas_room_ext_bot (
  room_id uuid not null references tas_room(id) on delete cascade, bot_id uuid not null references tas_ext_bot(id) on delete cascade, added_by uuid references tas_user(id) on delete set null,
  added_at timestamptz not null default now(), primary key (room_id, bot_id));
create index if not exists tas_room_ext_bot_bot on tas_room_ext_bot (bot_id);

create table if not exists tas_message (
  id bigserial primary key, room_id uuid not null references tas_room(id) on delete cascade, user_id uuid references tas_user(id) on delete set null, parent_id bigint references tas_message(id) on delete cascade,
  title text, body text not null default '', attachments jsonb not null default '[]'::jsonb, created_at timestamptz not null default now(), edited_at timestamptz, deleted_at timestamptz,
  deleted_by uuid references tas_user(id) on delete set null, bot boolean not null default false, reply_to bigint references tas_message(id) on delete set null, reactions jsonb not null default '{}'::jsonb,
  ext_bot_id uuid references tas_ext_bot(id) on delete set null);
alter table tas_message add column if not exists mentions jsonb not null default '[]'::jsonb; -- people tagged with @: [{id, name}], id "all" = everyone
create index if not exists tas_message_room on tas_message (room_id, id);
create index if not exists tas_message_parent on tas_message (parent_id) where parent_id is not null;
create index if not exists tas_message_user on tas_message (user_id, created_at);
create table if not exists tas_message_hidden (message_id bigint not null references tas_message(id) on delete cascade, user_id uuid not null references tas_user(id) on delete cascade, hidden_at timestamptz not null default now(), primary key (message_id, user_id));
create index if not exists tas_message_hidden_user on tas_message_hidden (user_id);
create table if not exists tas_file (
  id uuid primary key default gen_random_uuid(), owner_id uuid references tas_user(id) on delete set null, room_id uuid references tas_room(id) on delete cascade, name text not null, mime text not null,
  size integer not null check (size > 0 and size <= 10485760), data bytea not null, created_at timestamptz not null default now());
create index if not exists tas_file_room on tas_file (room_id);
create table if not exists ss_push (endpoint text primary key, user_id uuid not null references tas_user(id) on delete cascade, keys jsonb not null, created_at timestamptz not null default now());
create index if not exists ss_push_user on ss_push (user_id);
-- how often this phone handed a notification over much too late (its battery saver), and when that was last counted
alter table ss_push add column if not exists late integer not null default 0, add column if not exists late_at timestamptz;
-- the feature list group: a copy of XRayDar's list, how far its feed has come, and what was added or changed here and is not there yet (server/lib/featureFeed.mjs)
alter table tas_room add column if not exists features_on boolean not null default false;
create sequence if not exists ss_feature_id start 1000000000;
create table if not exists tas_feature (id bigint primary key default nextval('ss_feature_id'), no text unique, section text not null default 'New', sub_section text, title text not null, detail text, today text, status text not null default 'Not started',
  progress real not null default 0, priority text, source text, asked_by text, target date, note text, updated_at timestamptz not null default now(), needs_paid boolean);
create table if not exists ss_feature_feed (id int primary key check (id = 1), post bigint not null default 0, hash text);
insert into ss_feature_feed (id) values (1) on conflict do nothing;
create table if not exists ss_feature_change (id bigserial primary key, kind text not null, detail jsonb not null, at timestamptz not null default now());
