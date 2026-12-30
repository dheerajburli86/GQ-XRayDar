-- The database can send only about 60 KB in one message (pg_net), and the feature list is 443 KB: only the rows that changed go, and
-- never more than about 50 KB with the posts (30 Dec 2026). tas_feature_sent = what GQ Chat has confirmed, by row.
create table if not exists tas_feature_sent (id bigint primary key, h text not null);
alter table tas_feature_sent enable row level security; revoke all on tas_feature_sent from anon, authenticated;
alter table tas_feature_feed add column if not exists pend jsonb;

create or replace function tas_feature_sync() returns text language plpgsql as $$
declare s tas_feature_feed; r record; c jsonb; ch jsonb; d jsonb; k text; body jsonb; posts jsonb; list jsonb; gone jsonb; more boolean; room int;
begin
  select * into s from tas_feature_feed where id = 1 for update skip locked; if not found then return 'busy'; end if;
  if s.req is not null then
    select status_code, content, error_msg into r from net._http_response where id = s.req;
    if not found then if s.req_at > now() - interval '3 minutes' then return 'waiting'; end if; s.error := 'no answer';
    elsif r.status_code = 200 then
      c := r.content::jsonb; s.reply := c - 'changes'; s.error := null; s.ok_at := now(); s.extra := null;
      if c ? 'post' then s.post := greatest(s.post, (c->>'post')::bigint); end if;
      if (c->>'rows')::boolean and s.pend is not null then
        insert into tas_feature_sent (id, h) select (x->>0)::bigint, x->>1 from jsonb_array_elements(s.pend->'rows') x on conflict (id) do update set h = excluded.h;
        delete from tas_feature_sent where id in (select x::bigint from jsonb_array_elements_text(s.pend->'gone') x);
      end if;
      for ch in select * from jsonb_array_elements(coalesce(c->'changes', '[]')) loop
        continue when (ch->>'id')::numeric <= s.done; d := ch->'detail';
        begin
          if ch->>'kind' = 'add' and not exists (select 1 from tas_feature where lower(title) = lower(d->>'title')) then
            insert into tas_feature (section, title, detail, priority, source, asked_by, no) values ('New ideas', d->>'title', nullif(d->>'detail', ''), d->>'priority', nullif(d->>'source', ''), d->>'askedBy', 'N-' || (select count(*) + 1 from tas_feature where no like 'N-%'));
          elsif ch->>'kind' = 'status' then
            update tas_feature set status = d->>'status', progress = case when d->>'status' in ('Live', 'Done') then 1 when d->>'status' = 'Not started' then 0 else progress end, updated_at = now() where title = d->>'title' and status <> d->>'status';
          end if;
        exception when others then s.error := 'change ' || (ch->>'id') || ': ' || sqlerrm; end;
        s.done := (ch->>'id')::numeric;
      end loop;
    else s.error := coalesce(r.error_msg, r.status_code || ' ' || left(r.content, 200)); end if;
    delete from net._http_response where id = s.req; s.req := null;
  end if;
  select coalesce(jsonb_agg(p order by id), '[]') into posts from (
    select id, p, sum(octet_length(p::text)) over (order by id) - octet_length(p::text) before from (select o.id, jsonb_build_object('id', o.id, 'at', o.at, 'by', o.by_name, 'body', o.body, 'quiet', o.quiet, 'files', coalesce(o.files, '[]')) p from tas_feature_out o where o.id > s.post order by o.id limit 100) x) y where before < 20000;
  room := 46000 - octet_length(posts::text);
  with want as (select t.id, to_jsonb(t) j, md5(t::text) h from tas_feature t left join tas_feature_sent n on n.id = t.id where n.h is distinct from md5(t::text)),
    run as (select id, j, h, sum(octet_length(j::text)) over (order by id) upto from want)
  select coalesce(jsonb_agg(j order by id) filter (where upto < room), '[]'), coalesce(jsonb_agg(jsonb_build_array(id, h)) filter (where upto < room), '[]'), coalesce(bool_or(upto >= room), false) into list, s.pend, more from run;
  select coalesce(jsonb_agg(n.id), '[]') into gone from tas_feature_sent n where not exists (select 1 from tas_feature t where t.id = n.id);
  s.pend := jsonb_build_object('rows', s.pend, 'gone', gone);
  body := coalesce(s.extra, '{}') || jsonb_build_object('done', s.done, 'posts', posts, 'rows', list, 'gone', gone, 'more', more);
  select decrypted_secret into k from vault.decrypted_secrets where name = 'feature_feed_key';
  s.req := net.http_post(url := s.url, body := body, headers := jsonb_build_object('content-type', 'application/json', 'authorization', 'Feed ' || k), timeout_milliseconds := 30000); s.req_at := now();
  update tas_feature_feed set post = s.post, done = s.done, extra = s.extra, pend = s.pend, req = s.req, req_at = s.req_at, ok_at = s.ok_at, error = s.error, reply = s.reply where id = 1;
  return coalesce(s.error, 'sent') || case when more then ', more to send' else '' end;
end $$;
revoke all on function tas_feature_sync() from public, anon, authenticated;
