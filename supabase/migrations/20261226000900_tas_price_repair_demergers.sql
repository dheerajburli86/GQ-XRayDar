-- Kite adjusted CG Power, Mastek and TCI for their 2015-16 demergers before 2015 only: the bars from 1 Jan 2015 to the day
-- before the demerger stayed unadjusted, a false jump and fall in every index holding them. factor = Kite's own pre-2015
-- factor, measured against the BSE history (price_history_alt). Applied by every bar loader; price_history is not changed.
with e(id, ev, f, why) as (values
  ('1767241a-f5ab-4971-9451-0403c8f84c83', '2016-03-15'::date, 2.930029::numeric, 'CG Power: consumer business demerger'),
  ('84c2ec5f-614e-46bc-9c6d-174338eb7779', '2015-06-12', 2.919413, 'Mastek: insurance business demerger'),
  ('3a8e1b51-ff6d-4870-8150-ef7d8db40c71', '2016-08-26', 1.839827, 'TCI: express business demerger'))
insert into tas_price_repair (instrument_id, date, action, stored_close, open, high, low, close, volume, provider, reason, checked_at)
select e.id, p.date, 'replace', p.close, round(p.open / e.f, 2), round(p.high / e.f, 2), round(p.low / e.f, 2), round(p.close / e.f, 2), p.volume,
       'Kite/BSE', e.why || ', bars from 1 Jan 2015 left unadjusted by Kite; divided by ' || e.f, now()
  from e join price_history p on p.instrument_id = e.id::uuid and p.date >= '2015-01-01' and p.date < e.ev
on conflict (instrument_id, date) do nothing;
