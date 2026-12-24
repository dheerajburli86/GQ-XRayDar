// Order wins (tracker 19.EQ-17): reads the amount out of the filed document when the filing's own text does not name one, a few documents at a time.
import { filedText } from "./filedDoc.mjs";
import { rupeesIn, kindOfFiling } from "../../engine/filingRank.js";
import { orderAmount } from "../../engine/orderAmount.js";
export function createOrders({ pool, log = console.log, fetchImpl = fetch, docText = filedText, batch = 12 }) {
  return {
    async tick() {
      const { rows } = await pool.query(`select id, cat, text, url from tas_filing where cat = 'Order won' and doc_read_at is null and url ilike '%.pdf' and at > now() - interval '400 days' order by at desc limit $1`, [batch]); let n = 0;
      for (const r of rows) {
        let x = null, tried = true; const named = rupeesIn(r.text);
        if (named != null) x = { amount: named, quote: null }; else if (kindOfFiling(r) === "Order won") { try { x = orderAmount(await docText(r.url, { fetchImpl })); } catch (e) { tried = !/HTTP 5|timeout|aborted|fetch failed/i.test(e.message); } }
        if (tried) await pool.query(`update tas_filing set doc_amount = $2, doc_quote = $3, doc_read_at = now() where id = $1`, [r.id, x?.amount ?? null, x?.quote ?? null]);
        if (x) n++;
      }
      if (rows.length) log(`[orders] ${rows.length} filings read, ${n} with an amount`);
    },
    /** Orders of the last `days` with the amount and the company's sales over its last four filed quarters. */
    async list(days = 90) {
      const { rows } = await pool.query(`with o as (select id, at::text at, symbol, name, instrument_id, cat, text, url, doc_amount::float8 amount, doc_quote quote, doc_read_at is not null as read from tas_filing where cat = 'Order won' and at > now() - make_interval(days => $1)),
        q as (select instrument_id, cons, qe, (d->'q'->>'rev')::float8 rev, row_number() over (partition by instrument_id, cons order by qe desc) k from tas_result where status = 'ok' and months = 3 and instrument_id in (select instrument_id from o)),
        s as (select instrument_id, cons, sum(rev) sales, max(qe)::text upto from q where k <= 4 group by 1, 2 having count(rev) = 4)
        select o.*, s.sales, s.upto from o left join lateral (select sales, upto from s where s.instrument_id = o.instrument_id order by cons desc limit 1) s on true order by o.at desc limit 3000`, [Math.min(365, Math.max(1, +days || 90))]);
      return rows.filter((r) => kindOfFiling(r) === "Order won").map(({ cat: _c, ...r }) => ({ ...r, share: r.amount != null && r.sales > 0 ? r.amount / r.sales : null }));
    },
  };
}
