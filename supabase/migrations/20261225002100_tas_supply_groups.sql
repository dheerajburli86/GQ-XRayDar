-- Supply chain map: each link gets a group ("Defence buyers"), and a third kind, "unnamed": the filing describes a supplier or customer without naming it.
alter table public.tas_supply_link add column if not exists grp text;
alter table public.tas_supply_link drop constraint if exists tas_supply_link_status_check;
alter table public.tas_supply_link add constraint tas_supply_link_status_check check (status in ('confirmed', 'possible', 'unnamed'));
