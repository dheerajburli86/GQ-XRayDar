-- The feature list group lives in GQ Chat now (Shankar Sir, 30 Dec 2026). tas_feature stays the list: every post goes to tas_feature_out, and
-- tas_feature_sync() (pg_cron, each minute) hands posts and the list to GQ Chat and takes back what was added or changed there.
-- The key is the vault secret feature_feed_key; GQ Chat holds only its SHA-256 (FEATURE_FEED_KEY_SHA256).
create table if not exists tas_feature_out (id bigserial primary key, body text not null, at timestamptz not null default now(), by_name text, quiet boolean not null default false, files jsonb);
create table if not exists tas_feature_feed (id int primary key check (id = 1), url text not null, post bigint not null default 0, hash text, done bigint not null default 0, extra jsonb, req bigint, req_at timestamptz, ok_at timestamptz, error text, reply jsonb);
insert into tas_feature_feed (id, url) values (1, 'https://ss-chat-server-production.up.railway.app/api/feed/features') on conflict do nothing;
alter table tas_feature_out enable row level security; alter table tas_feature_feed enable row level security;
revoke all on tas_feature_out, tas_feature_feed from anon, authenticated;

create or replace function tas_feature_post(p_body text) returns void language sql as $$ insert into tas_feature_out (body) values (left(p_body, 3900)) $$;
revoke all on function tas_feature_post(text) from public, anon, authenticated;

create or replace function tas_feature_sync() returns text language plpgsql as $$
declare s tas_feature_feed; r record; c jsonb; ch jsonb; d jsonb; h text; k text; body jsonb;
begin
  select * into s from tas_feature_feed where id = 1 for update skip locked; if not found then return 'busy'; end if;
  if s.req is not null then
    select status_code, content, error_msg into r from net._http_response where id = s.req;
    if not found then if s.req_at > now() - interval '3 minutes' then return 'waiting'; end if; s.error := 'no answer';
    elsif r.status_code = 200 then
      c := r.content::jsonb; s.reply := c - 'changes'; s.error := null; s.ok_at := now(); s.extra := null;
      if c ? 'post' then s.post := greatest(s.post, (c->>'post')::bigint); s.hash := c->>'hash'; end if;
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
  select md5(string_agg(t::text, '|' order by t.id)) into h from tas_feature t;
  body := coalesce(s.extra, '{}') || jsonb_build_object('done', s.done, 'posts', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'at', at, 'by', by_name, 'body', o.body, 'quiet', quiet, 'files', coalesce(files, '[]'))) from (select * from tas_feature_out where id > s.post order by id limit 100) o), '[]'));
  if h is distinct from s.hash then body := body || jsonb_build_object('hash', h, 'features', (select jsonb_agg(to_jsonb(t) order by id) from tas_feature t)); end if;
  select decrypted_secret into k from vault.decrypted_secrets where name = 'feature_feed_key';
  s.req := net.http_post(url := s.url, body := body, headers := jsonb_build_object('content-type', 'application/json', 'authorization', 'Feed ' || k), timeout_milliseconds := 30000); s.req_at := now();
  update tas_feature_feed set post = s.post, hash = s.hash, done = s.done, extra = s.extra, req = s.req, req_at = s.req_at, ok_at = s.ok_at, error = s.error, reply = s.reply where id = 1;
  return coalesce(s.error, 'sent');
end $$;
revoke all on function tas_feature_sync() from public, anon, authenticated;
