-- one account per phone number (needed for sign-in by phone); no numbers existed when applied
create unique index if not exists tas_user_phone_uniq on public.tas_user (phone) where phone is not null;
