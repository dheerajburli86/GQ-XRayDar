-- GRIR (spec 7.3): one crisp paragraph per company, stored once and cached. Audited rows have verified_by set (Shankar's
-- office); an auto-draft on a cache miss has verified_by null and is flagged unverified on the GRIR page.
-- Server-only: RLS on, no policies (the app reaches it through /api/company-descriptions).
create table if not exists tas_company_description (
  isin char(12) primary key,
  nse_symbol varchar(40),
  bse_code varchar(6),
  description_text text not null,
  source varchar(200),
  verified_by varchar(120),
  updated_at timestamptz not null default now()
);
create index if not exists tas_company_description_nse on tas_company_description (nse_symbol);
create index if not exists tas_company_description_bse on tas_company_description (bse_code);
alter table tas_company_description enable row level security;
