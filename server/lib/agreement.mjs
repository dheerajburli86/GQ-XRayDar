// The figure-agreement check: a sample of stocks, the screen row against the API / agent answer. The last result is kept in memory for the Admin page.
import { compareStock } from "../../engine/agreement.js";
export function createAgreement({ data, analysis, log = console.log }) {
  let last = null;
  async function run(n = 60) {
    const st = await data.get(), pool = st.rows.filter((r) => r.sec.assetClass === "Stock" && !r.sec.dormant);
    const step = Math.max(1, Math.floor(pool.length / n)), sample = pool.filter((_, i) => i % step === 0).slice(0, n), bad = [];
    let checked = 0;
    for (const r of sample) { const a = await analysis.stock(r.sec.id).catch(() => null); if (!a?.instrument) continue; checked++; const d = compareStock(r, a); if (d.length) bad.push({ symbol: r.sec.symbol, id: r.sec.id, differences: d }); }
    last = { at: new Date().toISOString(), asOf: st.info?.asOf, checked, agree: checked - bad.length, bad: bad.slice(0, 40) };
    log(`[agreement] ${last.agree} of ${checked} stocks read the same on screens and API${bad.length ? `; first difference ${bad[0].symbol} ${bad[0].differences[0].key}` : ""}`);
    return last;
  }
  return { run, last: () => last };
}
