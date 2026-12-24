-- NOT APPLIED YET (25 Dec 2026): waits for the owner's yes.
-- NSE moved insider-trade filings to XBRL on 5 May 2026 (circular NSE/CML/2026/12): the old per-company list ends on 28 April 2026. The new list
-- (corporates-pit-gg) covers the whole market; every filing is one small XML with one block per trade. People's names are not kept, only their role.
alter table public.tas_insider add column if not exists filing text;
create index if not exists tas_insider_filing on public.tas_insider (filing) where filing is not null;

create or replace function public.tas_pit_xbrl(p_arg jsonb, c text) returns int language plpgsql security definer set search_path = public as $$
declare n int; sym text := p_arg->>'sym'; iid uuid;
begin
  if c not like '%<in-bse-co:DisclosureUnderRegulation%' then raise exception 'not an insider filing'; end if;
  -- a later revision of this filing is already loaded: it is the one that counts
  if exists (select 1 from tas_free_job where kind = 'pitx' and arg::jsonb->>'prev' = p_arg->>'id' and ok_at is not null) then return 0; end if;
  if p_arg->>'prev' is not null then delete from tas_insider where filing = p_arg->>'prev'; end if;
  iid := coalesce((select instrument_id from tas_result r where r.symbol = sym and r.instrument_id is not null limit 1), (select instrument_id from tas_filing f where f.symbol = sym and f.instrument_id is not null limit 1));
  insert into tas_insider (id, symbol, instrument_id, name, at, from_d, to_d, cat, side, mode, sec, qty, value, before_pct, after_pct, url, filing)
    select distinct on (k) k, sym, iid, p_arg->>'name', (p_arg->>'at')::timestamptz, tas_iso(o->>'DateOfAllotmentAdviceOrAcquisitionOfSharesOrSaleOfSharesSpecifyFromDate'), tas_iso(o->>'DateOfAllotmentAdviceOrAcquisitionOfSharesOrSaleOfSharesSpecifyToDate'),
      o->>'CategoryOfPerson', o->>'SecuritiesAcquiredOrDisposedTransactionType', o->>'ModeOfAcquisitionOrDisposal', o->>'TypeOfInstrument', tas_feed_num(o->>'SecuritiesAcquiredOrDisposedNumberOfSecurity'), tas_feed_num(o->>'SecuritiesAcquiredOrDisposedValueOfSecurity'),
      round((tas_feed_num(o->>'SecuritiesHeldPriorToAcquisitionOrDisposalPercentageOfShareholding') * 100)::numeric, 4)::float8, round((tas_feed_num(o->>'SecuritiesHeldPostAcquistionOrDisposalPercentageOfShareholding') * 100)::numeric, 4)::float8, p_arg->>'url', p_arg->>'id'
    from (select o, 'x:' || md5(concat_ws('|', sym, o->>'NameOfThePerson', o->>'DateOfAllotmentAdviceOrAcquisitionOfSharesOrSaleOfSharesSpecifyFromDate', o->>'SecuritiesAcquiredOrDisposedTransactionType', o->>'ModeOfAcquisitionOrDisposal', o->>'SecuritiesAcquiredOrDisposedNumberOfSecurity', o->>'SecuritiesHeldPriorToAcquisitionOrDisposalNumberOfSecurity')) k
      from (select m[2] ctx, jsonb_object_agg(m[1], replace(m[3], '&amp;', '&')) o from regexp_matches(c, '<in-bse-co:(\w+) contextRef="(Disclosure\d+)"[^>]*>([^<]*)<', 'g') m group by 1) x) y
    where o ? 'SecuritiesAcquiredOrDisposedNumberOfSecurity' on conflict (id) do nothing;
  get diagnostics n = row_count; return n;
end $$;
create or replace function public.tas_iso(t text) returns date language sql immutable as $$ select case when t ~ '^\d{4}-\d\d-\d\d' then left(t, 10)::date end $$;

-- the list only plans the reading of each document, newest first
create or replace function public.tas_pit_list(c text) returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  insert into tas_free_job (k, kind, arg, url, every_min, next_at)
    select distinct on (e->>'appId') 'px:' || (e->>'appId'), 'pitx', jsonb_build_object('id', e->>'appId', 'sym', e->>'symbol', 'name', e->>'companyName', 'at', t, 'url', coalesce(e->>'ixbrl', e->>'xmlFileName'), 'prev', nullif(e->>'prevAppId', ''))::text, e->>'xmlFileName', 5256000, timestamptz '2026-01-01' - (t - timestamptz '2026-05-01')
    from (select e, to_timestamp(e->>'broadcastDateTime', 'DD-Mon-YYYY HH24:MI:SS') - interval '5 hours 30 minutes' t from jsonb_array_elements(c::jsonb->'data') e where e->>'broadcastDateTime' ~ '^\d\d-[A-Za-z]{3}-\d{4}') z
    where e->>'appId' <> '' and e->>'xmlFileName' ~ '^https://nsearchives\.nseindia\.(in|com)/' on conflict (k) do nothing;
  get diagnostics n = row_count; return n;
end $$;

do $$ begin if to_regprocedure('public.tas_free_load_base(text,text,text)') is null then alter function public.tas_free_load(text, text, text) rename to tas_free_load_base; end if; end $$;
create or replace function public.tas_free_load(p_kind text, p_arg text, c text) returns int language sql security definer set search_path = public as $$
  select case p_kind when 'pitlist' then tas_pit_list(c) when 'pitx' then tas_pit_xbrl(p_arg::jsonb, c) else tas_free_load_base(p_kind, p_arg, c) end $$;

create or replace function public.tas_free_tick() returns text language plpgsql security definer set search_path = public as $$
declare r record; n int; out text := ''; ist date := (now() at time zone 'Asia/Kolkata')::date; h jsonb := '{"User-Agent":"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36","Accept":"application/json,*/*"}';
begin
  for r in select j.k, j.kind, j.arg, j.req, x.status_code, x.content, x.error_msg from tas_free_job j join net._http_response x on x.id = j.req loop
    begin
      if r.status_code = 200 then n := tas_free_load(r.kind, r.arg, r.content); update tas_free_job set req = null, ok_at = now(), note = n || ' new' where k = r.k; out := out || r.k || ' ' || n || '; ';
      else update tas_free_job set req = null, next_at = now() + interval '30 minutes', note = left(coalesce(r.error_msg, 'HTTP ' || r.status_code), 200) where k = r.k; end if;
    exception when others then update tas_free_job set req = null, next_at = now() + interval '3 hours', note = left(sqlerrm, 200) where k = r.k; end;
    delete from net._http_response where id = r.req;
  end loop;
  update tas_free_job set req = null where req is not null and req_at < now() - interval '15 minutes';
  for r in (select k, url from tas_free_job where req is null and next_at <= now() and kind not in ('pit', 'pitx') limit 4)
    union all (select k, url from (select k, url from tas_free_job where req is null and next_at <= now() and kind = 'pitx' order by next_at limit 20) x)
    union all (select k, url from (select k, url from tas_free_job where req is null and next_at <= now() and kind = 'pit' order by next_at, k limit 6) x) loop
    update tas_free_job set req_at = now(), next_at = now() + make_interval(mins => every_min), req = net.http_get(replace(replace(replace(r.url, '{from}', to_char(ist - 30, 'DD-MM-YYYY')), '{from3}', to_char(ist - 3, 'DD-MM-YYYY')), '{to}', to_char(ist, 'DD-MM-YYYY')), headers := h, timeout_milliseconds := 60000) where k = r.k;
  end loop;
  return out;
end $$;
revoke all on function public.tas_free_tick(), public.tas_free_load(text, text, text), public.tas_free_load_base(text, text, text), public.tas_pit_xbrl(jsonb, text), public.tas_pit_list(text) from public, anon, authenticated;
insert into public.tas_free_job (k, kind, arg, url, every_min) values
  ('pitlist_eq', 'pitlist', null, 'https://www.nseindia.com/api/corporates-pit-gg?index=equities&from_date={from3}&to_date={to}', 15),
  ('pitlist_sme', 'pitlist', null, 'https://www.nseindia.com/api/corporates-pit-gg?index=sme&from_date={from3}&to_date={to}', 15),
  ('pitlist_eq_all', 'pitlist', null, 'https://www.nseindia.com/api/corporates-pit-gg?index=equities', 10080),
  ('pitlist_sme_all', 'pitlist', null, 'https://www.nseindia.com/api/corporates-pit-gg?index=sme', 10080) on conflict (k) do nothing;
-- the old list never changes again: one reading per company is enough
update public.tas_free_job set every_min = 5256000 where kind = 'pit' and every_min = 2880;
update public.tas_free_job set next_at = now() + interval '10 years' where kind = 'pit' and ok_at is not null and next_at < now() + interval '30 days';
