-- Guidance and topic tags of a call reading; the rupee amount read inside an order filing, and a one-line AI summary of a filing.
alter table tas_interview add column if not exists guidance jsonb, add column if not exists tags jsonb;
alter table tas_filing add column if not exists doc_amount numeric, add column if not exists doc_quote text, add column if not exists doc_read_at timestamptz, add column if not exists ai_line text;
