// Company descriptions held in memory for the business search: our own notes first, else the data provider's profile text. Refreshed twice a day.
import { searchBusiness } from "../../engine/businessSearch.js";
export function createBusinessText({ pool, log = () => {} }) {
  let docs = null, at = 0, busy = null;
  async function load() {
    const { rows } = await pool.query(`select i.id::text id, i.universe u, coalesce(nullif(case when length(i.company_about) > 80 then i.company_about end, ''), nullif(f.description, ''), f.profile->>'description') t from instruments i left join fundamentals f on f.instrument_id = i.id where i.is_active and i.universe in ('india_stocks', 'us_stocks')`);
    docs = rows.filter((r) => r.t && r.t.length > 40).map((r) => ({ id: r.id, u: r.u, text: r.t, low: r.t.toLowerCase() })); at = Date.now(); log(`[business] ${docs.length} descriptions`);
  }
  async function ready() { if (docs && Date.now() - at < 12 * 3600_000) return; busy = busy || load().finally(() => { busy = null; }); if (!docs) await busy; else busy.catch((e) => log(`[business] ${e.message}`)); }
  return {
    async search(words, { market = "", limit = 60 } = {}) {
      await ready(); const pool2 = market ? docs.filter((d) => d.u === (market === "India" ? "india_stocks" : "us_stocks")) : docs, best = new Map();
      for (const w of [].concat(words).slice(0, 8)) for (const r of searchBusiness(pool2, w, 400)) { const x = best.get(r.id); if (!x || r.score > x.score) best.set(r.id, r); }
      return { rows: [...best.values()].sort((a, b) => b.score - a.score).slice(0, limit), searched: pool2.length };
    },
  };
}
