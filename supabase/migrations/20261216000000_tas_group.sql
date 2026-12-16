-- Team Group: the GQ XRayDar Telegram group (instructions, conversation, files, reminders). Server-only tables (RLS on, no policies).
create table if not exists tas_group_chat (
  chat_id text primary key, title text, bound_at timestamptz not null default now(), active boolean not null default true
);
create table if not exists tas_group_msg (
  id bigserial primary key, chat_id text not null, tg_msg_id bigint, from_id text, from_name text, from_username text,
  kind text not null default 'text', text text, file_id text, file_name text, mime text, size bigint,
  source text not null default 'telegram', created_at timestamptz not null default now()
);
create unique index if not exists tas_group_msg_tg on tas_group_msg (chat_id, tg_msg_id) where tg_msg_id is not null;
create index if not exists tas_group_msg_time on tas_group_msg (chat_id, id desc);
create table if not exists tas_group_file (
  id bigserial primary key, msg_id bigint references tas_group_msg(id) on delete cascade, chat_id text not null,
  name text, mime text, size bigint, status text not null default 'stored', text_extract text, created_at timestamptz not null default now()
);
create table if not exists tas_group_instruction (
  id bigserial primary key, chat_id text not null, text text not null, by_name text, active boolean not null default true,
  created_at timestamptz not null default now(), retired_at timestamptz
);
create table if not exists tas_group_reminder (
  id bigserial primary key, chat_id text not null, text text not null, due_at timestamptz not null, recur text,
  by_name text, created_at timestamptz not null default now(), sent_at timestamptz, cancelled boolean not null default false
);
create index if not exists tas_group_reminder_due on tas_group_reminder (due_at) where sent_at is null and not cancelled;
alter table tas_group_chat enable row level security;
alter table tas_group_msg enable row level security;
alter table tas_group_file enable row level security;
alter table tas_group_instruction enable row level security;
alter table tas_group_reminder enable row level security;
-- Personal read/post keys for the Sirs' Groks (only the sha256 is stored; shown once to the person).
create table if not exists tas_group_key (
  id bigserial primary key, key_hash text not null unique, name text not null, tg_user_id text,
  created_at timestamptz not null default now(), last_used_at timestamptz, revoked boolean not null default false
);
alter table tas_group_key enable row level security;
