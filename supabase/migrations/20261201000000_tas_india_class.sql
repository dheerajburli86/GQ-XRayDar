-- Owner's India classification workbook (engine/reference/indiaClass.js): sector / industry per stock, other placements, and where it came from.
alter table tas_security add column if not exists wb_sector text;
alter table tas_security add column if not exists wb_industry text;
alter table tas_security add column if not exists wb_also text;
alter table tas_security add column if not exists wb_source text;
