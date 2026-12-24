-- every post in the feature group has one structure (owner, 24 Dec 2026): totals in six groups, then a list. Applied to the database 24 Dec.
create or replace function tas_feature_report(p_lines text, p_heading text default 'Added today') returns void language plpgsql as $$
declare c record;
begin
  select count(*) total,
    count(*) filter (where status in ('Live','Done','In review')) live,
    count(*) filter (where status='In progress' and not coalesce(needs_paid,false)) part,
    count(*) filter (where status='In progress' and needs_paid) partpaid,
    count(*) filter (where status='Work in progress') wip,
    count(*) filter (where status='Blocked' or (status='Not started' and needs_paid)) paid,
    count(*) filter (where status='Not started' and not coalesce(needs_paid,false)) pub
  into c from tas_feature;
  perform tas_feature_post(format(E'Feature list update, %s\n\nTotal features: %s\n1. Done and live: %s\n2. Partly done: %s\n3. Partly done, paid data source missing: %s\n4. Work in progress: %s\n5. Not done, paid data source missing: %s\n6. Not done, public data not added yet: %s\n\n%s:\n%s',
    to_char(now() at time zone 'Asia/Kolkata', 'FMDD Mon'), c.total, c.live, c.part, c.partpaid, c.wip, c.paid, c.pub, p_heading, p_lines));
end $$;
revoke all on function tas_feature_report(text, text) from public, anon, authenticated;

create or replace function tas_feature_added() returns trigger language plpgsql as $$
declare n int; b text;
begin
  if coalesce(current_setting('tas.feature_quiet', true), '') = '1' then return null; end if;
  select count(*), string_agg('• ' || title, E'\n' order by id) into n, b from fresh;
  if n > 0 then perform tas_feature_report(b, 'New on the list today'); end if;
  return null;
end $$;
create or replace function tas_feature_changed() returns trigger language plpgsql as $$
declare n int; b text;
begin
  if coalesce(current_setting('tas.feature_quiet', true), '') = '1' then return null; end if;
  select count(*), string_agg('• ' || f.title || ': ' || o.status || ' → ' || f.status, E'\n' order by f.id) into n, b
    from fresh f join old_rows o on o.id = f.id where f.status <> o.status;
  if n > 0 then perform tas_feature_report(b, 'Updated today'); end if;
  return null;
end $$;
