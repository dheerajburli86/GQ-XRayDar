-- One AI reading for everybody: concall based reports, IPO breakdowns, result notes, market notes. Written and read by ta-server only.
create table if not exists tas_ai_read (kind text not null, key text not null, instrument_id uuid, status text not null default 'due', prio int not null default 5, params jsonb,
  data jsonb, note text, tries int not null default 0, model text, asked_at timestamptz not null default now(), started_at timestamptz, done_at timestamptz, primary key (kind, key));
create index if not exists tas_ai_read_due on tas_ai_read (prio, asked_at) where status = 'due';
create index if not exists tas_ai_read_done on tas_ai_read (kind, done_at desc) where status = 'ok';
create table if not exists tas_ai_use (d date not null, kind text not null, calls int not null default 0, tin bigint not null default 0, tout bigint not null default 0, primary key (d, kind));
-- documents a company filed with NSE before our own filing store begins (transcripts, presentations), fetched when a report needs them
create table if not exists tas_company_doc (instrument_id uuid not null, url text not null, at timestamptz not null, kind text not null, title text, primary key (instrument_id, url));
create table if not exists tas_company_doc_run (instrument_id uuid primary key, from_d date, upto date, done_at timestamptz not null default now());
alter table tas_ai_read enable row level security; alter table tas_ai_use enable row level security; alter table tas_company_doc enable row level security; alter table tas_company_doc_run enable row level security;
revoke all on tas_ai_read, tas_ai_use, tas_company_doc, tas_company_doc_run from anon, authenticated;
alter table tas_filing add column if not exists ai_at timestamptz;
create index if not exists tas_filing_ai_due on tas_filing (at desc) where ai_line is null and ai_at is null;
