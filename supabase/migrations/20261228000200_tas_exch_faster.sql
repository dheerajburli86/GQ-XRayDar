-- Result lists are read every 4 minutes from 08:00 to 23:59 India time (was every 15), so a result card goes out within minutes of the filing.
do $$ declare s text := pg_get_functiondef('public.tas_exch_tick'::regproc); begin
  s := replace(s, 'extract(minute from t)::int % 15 = 5 and extract(hour from t) >= 7', 'extract(minute from t)::int % 4 = 1 and extract(hour from t) >= 8');
  if position('% 4 = 1' in s) = 0 then raise exception 'the line to change was not found'; end if; execute s; end $$;
