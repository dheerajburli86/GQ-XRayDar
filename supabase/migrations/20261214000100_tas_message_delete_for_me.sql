-- GQ Chat: "Delete for me" (hide one message for one person only) beside "Delete for everyone" (deleted_at).
-- tas_* objects only. The server is the only reader / writer (RLS on, no policies).
begin;
alter table tas_message add column if not exists deleted_by uuid references tas_user(id) on delete set null;

create table if not exists tas_message_hidden (
  message_id bigint not null references tas_message(id) on delete cascade,
  user_id    uuid   not null references tas_user(id) on delete cascade,
  hidden_at  timestamptz not null default now(),
  primary key (message_id, user_id)
);
create index if not exists tas_message_hidden_user on tas_message_hidden (user_id);
alter table tas_message_hidden enable row level security;
commit;
