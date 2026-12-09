-- Who sees what (owner, 9 Dec 2026): every account is either an in-house member (sees everything) or an outside member
-- (sees the public product only; the in-house pages are hidden). Accounts that existed on 9 Dec 2026 are in-house,
-- except the ones listed as outside. New accounts are outside unless their email is pre-registered as in-house.
create or replace function tas_norm_email(e text) returns text language sql immutable as $$
  -- Gmail ignores dots and anything after "+" in the local part, so alok.4677@gmail.com = alok4677@gmail.com
  select case when lower(split_part(e, '@', 2)) in ('gmail.com', 'googlemail.com')
    then replace(split_part(split_part(lower(e), '@', 1), '+', 1), '.', '') || '@gmail.com'
    else lower(trim(e)) end
$$;

create table if not exists tas_audience_email (
  email text primary key,           -- normalised with tas_norm_email
  audience text not null check (audience in ('inhouse', 'outside')),
  note text,
  created_at timestamptz not null default now()
);
alter table tas_audience_email enable row level security; -- server-only, no policies

alter table tas_user add column if not exists audience text check (audience in ('inhouse', 'outside'));

insert into tas_audience_email (email, audience, note) values
  (tas_norm_email('alok.4677@gmail.com'), 'outside', 'owner, 9 Dec 2026: sees outside members'' view only'),
  (tas_norm_email('dheerajburli86@gmail.com'), 'outside', 'owner, 9 Dec 2026: outside test member')
on conflict (email) do update set audience = excluded.audience, note = excluded.note;

-- existing accounts: in-house, unless listed above
update tas_user u set audience = coalesce((select a.audience from tas_audience_email a where a.email = tas_norm_email(u.email)), 'inhouse')
 where u.audience is null;

-- new accounts: the pre-registered audience, else outside
create or replace function tas_user_audience_default() returns trigger language plpgsql as $$
begin
  if new.audience is null then
    new.audience := coalesce((select a.audience from tas_audience_email a where a.email = tas_norm_email(new.email)), 'outside');
  end if;
  return new;
end $$;
drop trigger if exists tas_user_audience_default on tas_user;
create trigger tas_user_audience_default before insert on tas_user for each row execute function tas_user_audience_default();
