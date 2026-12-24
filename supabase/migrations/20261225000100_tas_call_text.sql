-- The words of the investor-call transcripts companies file with NSE, kept so they can be searched and read inside the app. Server-only.
create table if not exists public.tas_call_text (id text primary key references public.tas_interview(id) on delete cascade, symbol text, instrument_id uuid, name text, at timestamptz, url text, txt text, note text, tries int not null default 0, read_at timestamptz,
  tsv tsvector generated always as (to_tsvector('english', left(coalesce(txt, ''), 400000))) stored);
create index if not exists tas_call_text_tsv on public.tas_call_text using gin (tsv);
create index if not exists tas_call_text_iid on public.tas_call_text (instrument_id, at desc);
alter table public.tas_call_text enable row level security;
revoke all on public.tas_call_text from anon, authenticated;
