-- People tagged in a chat message: [{id, name}], id "all" = everyone in the chat.
alter table public.tas_message add column if not exists mentions jsonb not null default '[]'::jsonb;
