// One row a day of each stock's score and its parts (tas_score_day), so a score can be followed over time. History begins the day this first ran.
import { splitScores, scoreFromFlat } from "../../engine/scoring.js";
const KEYS = ["technical", "relative", "participation", "fundamentals", "timeframe"];
export function scoreRows(rows) {
  const out = [];
  for (const r of rows) {
    if (r.sec?.assetClass !== "Stock" || !["India", "United States"].includes(r.sec.country) || r.sec.dormant) continue;
    const s = scoreFromFlat(r.flat); if (!s || s.total == null) continue;
    const sp = splitScores(s);
    out.push({ id: String(r.sec.id), s: Math.round(s.total), p: { ...Object.fromEntries(KEYS.map((k) => [k, s.components[k]?.score ?? null])), tech: sp.technical, fund: sp.fundamental } });
  }
  return out;
}
export function createScoreHistory({ pool, data, log = console.log }) {
  let done = null;
  async function tick() {
    const st = await data.get(), d = st.info?.asOf;
    if (!d || d === done) return 0;
    const rows = scoreRows(st.rows);
    for (let i = 0; i < rows.length; i += 1000) await pool.query(`insert into tas_score_day (d, id, s, p) select $1::date, x.id, x.s, x.p from jsonb_to_recordset($2::jsonb) x(id text, s smallint, p jsonb) on conflict (id, d) do nothing`, [d, JSON.stringify(rows.slice(i, i + 1000))]);
    done = d; if (rows.length) log(`[score-history] ${rows.length} scores kept for ${d}`);
    return rows.length;
  }
  const get = async (id) => (await pool.query(`select d::text d, s, p from tas_score_day where id = $1 order by d desc limit 260`, [String(id)])).rows.reverse();
  return { tick, get };
}
