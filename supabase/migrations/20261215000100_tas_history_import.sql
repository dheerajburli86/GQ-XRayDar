-- Older daily bars imported from CSV files (stocks, indices, ETFs) to reach back beyond what the data providers give
-- (~5,000 sessions). XRayDar never writes price_history: the bar loaders splice these rows in BEFORE the first stored
-- bar only (engine/historyImport.js), so a stored bar always wins.
create table if not exists tas_history_import (
  instrument_id uuid not null,
  date date not null,
  open double precision, high double precision, low double precision,
  close double precision not null check (close > 0),
  volume double precision,
  source text,
  imported_by uuid,
  imported_at timestamptz not null default now(),
  primary key (instrument_id, date)
);
alter table tas_history_import enable row level security;
drop policy if exists tas_history_import_read on tas_history_import;
create policy tas_history_import_read on tas_history_import for select to anon, authenticated using (true);
