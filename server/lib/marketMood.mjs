// The mood of a market, day by day for six months (engine/moodTrend.js). India, US and Global come from the nightly breadth; the Nifty 500 is worked
// out here from the stored closes of today's members, once for each new session, and shared by everybody.
import { HttpError } from "./http.mjs";
import { moodFromBreadth, moodFromCloses } from "../../engine/moodTrend.js";

const KEYS = { india: "C:India", us: "C:United States", global: "G" };
export const MOOD_SCOPES = ["nifty500", ...Object.keys(KEYS)];
export function createMarketMood({ pool }) {
  const kept = new Map(), busy = new Map();
  async function make(scope) {
    if (KEYS[scope]) {
      const { rows } = await pool.query(`select data from tas_breadth where scope_key = $1`, [KEYS[scope]]);
      const series = moodFromBreadth(rows[0]?.data); if (!series) throw new HttpError(404, "no breadth is stored for this market yet");
      return { scope, basis: "every listed stock we follow", series };
    }
    const { rows } = await pool.query(`with m as (select distinct on (n.isin) n.isin, i.id from niftyindices_constituents n join instruments i on i.isin = n.isin and i.universe = 'india_stocks' and i.is_active where n.file = 'ind_nifty500list.csv' order by n.isin, i.id)
      select m.id::text id, array_agg(h.date::text order by h.date) t, array_agg(h.close::float8 order by h.date) c from m join price_history h on h.instrument_id = m.id and h.date > current_date - 1100 and h.close > 0 group by m.id`);
    const series = moodFromCloses(rows.map((r) => ({ time: r.t, close: r.c }))); if (!series) throw new HttpError(404, "the Nifty 500 list could not be read");
    return { scope, basis: `${rows.length} of the Nifty 500, today's members`, series, members: rows.map((r) => r.id) };
  }
  return {
    async get(scope) {
      const s = String(scope || "nifty500").toLowerCase(); if (!MOOD_SCOPES.includes(s)) throw new HttpError(400, `scope must be one of ${MOOD_SCOPES.join(", ")}`);
      const had = kept.get(s); if (had && Date.now() - had.t < (s === "nifty500" ? 6 : 1) * 3600e3) return had.v;
      if (!busy.has(s)) busy.set(s, make(s).then((v) => { kept.set(s, { t: Date.now(), v }); return v; }).finally(() => busy.delete(s)));
      return busy.get(s);
    },
  };
}
