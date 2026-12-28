-- NSDL's fortnightly sector-wise figures of foreign portfolio investors (equity), from a file a person downloads and adds on the page. Read through the server.
create table if not exists tas_fpi_sector (d date not null, sector text not null, auc_cr float8, net_cr float8, source text, at timestamptz not null default now(), primary key (d, sector));
alter table tas_fpi_sector enable row level security;
revoke all on tas_fpi_sector from anon, authenticated;
