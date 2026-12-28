-- One chart in one read: the stored candles, older candles added from files, price repairs and share splits of one instrument, as compact lists.
-- Before this a chart needed four reads one after another, with the candles in pages of 1,000.
create or replace function public.tas_bars(p_id uuid) returns json language sql stable set search_path = public, pg_temp as $$
  select json_build_object(
    'bars', (select json_build_object('d', json_agg(b.date order by b.date), 'o', json_agg(b.open::float8 order by b.date), 'h', json_agg(b.high::float8 order by b.date), 'l', json_agg(b.low::float8 order by b.date), 'c', json_agg(b.close::float8 order by b.date), 'v', json_agg(b.volume::float8 order by b.date))
               from price_history b where b.instrument_id = p_id and b.close > 0),
    'older', (select json_agg(json_build_object('date', x.date, 'open', x.open, 'high', x.high, 'low', x.low, 'close', x.close, 'volume', x.volume) order by x.date) from tas_history_import x where x.instrument_id = p_id),
    'repairs', (select json_agg(json_build_object('date', r.date, 'action', r.action, 'open', r.open, 'high', r.high, 'low', r.low, 'close', r.close, 'volume', r.volume) order by r.date) from tas_price_repair r where r.instrument_id = p_id::text and r.action in ('replace', 'drop')),
    'actions', (select json_agg(json_build_object('ex_date', a.ex_date, 'factor', a.factor, 'type', a.type, 'source', a.source) order by a.ex_date) from tas_corporate_action a where a.instrument_id = p_id::text))
$$;
revoke all on function public.tas_bars(uuid) from public;
grant execute on function public.tas_bars(uuid) to anon, authenticated, service_role;
