-- Task 21 (Alok Sir): index sets start as far back as any member has data; say how many members each period rests on.
-- coverage = {steps:[{n,date}], fullFrom, peak, start}; limitations = plain-language list. tas_* only.
alter table tas_index_set add column if not exists coverage jsonb;
alter table tas_index_set add column if not exists limitations text[];
alter table tas_index_set add column if not exists full_from date;
