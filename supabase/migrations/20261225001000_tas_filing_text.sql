-- The words inside the PDFs companies file with NSE, so every filing can be searched, not only investor calls. Server-only.
create table if not exists public.tas_filing_text (id bigint primary key, instrument_id uuid, at timestamp, pages int, txt text, note text, tries int not null default 0, read_at timestamptz,
  tsv tsvector generated always as (to_tsvector('english', left(coalesce(txt, ''), 200000))) stored);
create index if not exists tas_filing_text_tsv on public.tas_filing_text using gin (tsv);
create index if not exists tas_filing_text_iid on public.tas_filing_text (instrument_id, at desc);
create index if not exists tas_filing_line_tsv on public.tas_filing using gin (to_tsvector('english', coalesce(text, '')));
alter table public.tas_filing_text enable row level security;
revoke all on public.tas_filing_text from anon, authenticated;
