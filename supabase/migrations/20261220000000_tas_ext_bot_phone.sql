-- A connected bot can have its own phone number (the number its owner gives it, e.g. the texting number of a Grok bot) and can
-- be made discoverable: anyone in GQ Chat can then find it by typing that exact number and add it to a chat they manage.
-- Server-only like the rest of tas_ext_bot (RLS on, no policies). Only tas_* objects.
alter table tas_ext_bot add column if not exists phone text;
alter table tas_ext_bot add column if not exists discoverable boolean not null default false;
create unique index if not exists tas_ext_bot_phone_uq on tas_ext_bot (phone) where phone is not null and revoked_at is null;
