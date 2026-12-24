-- Bot numbers are made up (owner, 24 Dec 2026): "+999" and 8 digits the owner picks. No country uses +999, so a number can never belong
-- to a real person. Two live bots can never share one: the unique index decides, whatever the app does. Only tas_* objects.
update tas_ext_bot set phone = null, discoverable = false where phone is not null and phone !~ '^\+999[0-9]{8}$';
alter table tas_ext_bot drop constraint if exists tas_ext_bot_phone_made_up;
alter table tas_ext_bot add constraint tas_ext_bot_phone_made_up check (phone is null or phone ~ '^\+999[0-9]{8}$');
create unique index if not exists tas_ext_bot_phone_uq on tas_ext_bot (phone) where phone is not null and revoked_at is null;
