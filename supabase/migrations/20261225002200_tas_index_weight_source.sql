-- Index weights from more than one kind of source: 'official' (the index company's file), 'fund' (holdings of a fund that copies the index),
-- 'derived' (worked out from a wider index's weights), 'estimate' (the same, for an index whose own caps are not applied).
alter table public.tas_index_weight add column if not exists kind text not null default 'official';
alter table public.tas_index_weight add column if not exists source text;
