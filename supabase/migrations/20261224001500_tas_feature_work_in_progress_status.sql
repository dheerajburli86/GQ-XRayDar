alter table public.tas_feature drop constraint if exists tas_feature_status_check;
alter table public.tas_feature add constraint tas_feature_status_check check (status in ('Not started', 'In progress', 'Work in progress', 'In review', 'Done', 'Live', 'Blocked'));
