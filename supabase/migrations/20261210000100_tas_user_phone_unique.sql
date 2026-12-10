-- superseded by 20261210000200 (a number may be shared); no numbers existed when applied
create unique index if not exists tas_user_phone_uniq on public.tas_user (phone) where phone is not null;
