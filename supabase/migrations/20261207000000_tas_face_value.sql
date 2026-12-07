-- Face value per share for the stock page's key figures. india_face_value is a heatmap table with RLS and no
-- policy; this tas_* view exposes only the public NSE / BSE list fields, read-only.
create or replace view public.tas_face_value as
  select isin, symbol, series, face_value from public.india_face_value;
grant select on public.tas_face_value to anon, authenticated;
