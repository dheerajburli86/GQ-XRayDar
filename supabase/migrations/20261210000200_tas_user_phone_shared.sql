-- a person's work and personal accounts may share one number: sign-in tries each account's password
drop index if exists public.tas_user_phone_uniq;
