-- Companies that left an exchange and old trading symbols, from the exchanges' own public lists. Read through ta-server only.
create table if not exists public.tas_delisted (market text not null, symbol text not null, d date not null, name text, kind text, source text not null, primary key (market, symbol, d));
create table if not exists public.tas_symbol_change (old text not null, new text not null, d date not null, name text, primary key (old, new, d));
alter table public.tas_delisted enable row level security; alter table public.tas_symbol_change enable row level security;
