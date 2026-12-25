// What India's mutual funds hold: each fund house's own month-end file, read once a month into tas_mf_holding. One file at a time, a pause between them.
import { FUND_SOURCES, monthEnd, portfolioLinks, pickedLinks } from "../../engine/fundSources.js";
import { readPortfolioSheet, splitSchemes, schemeKey, FUND_PORTFOLIO_VERSION as V } from "../../engine/fundPortfolio.js";
import { download, filesIn, sheetsOf } from "./indexWeights.mjs";
export function createFundHoldings({ env = process.env, pool, log = console.log, fetchImpl = fetch, now = () => new Date(), wait = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  let busy = false; const ready = async () => (await pool.query("select to_regclass('public.tas_mf_holding') t")).rows[0].t != null;
  const mark = (url, amc, d, status, note, schemes = null, rows = null) => pool.query("insert into tas_mf_file (url, amc, d, status, note, schemes, rows, at) values ($1,$2,$3,$4,$5,$6,$7,now()) on conflict (url) do update set status=excluded.status, note=excluded.note, schemes=excluded.schemes, rows=excluded.rows, at=now()", [url, amc, d, status, note ? String(note).slice(0, 400) : null, schemes, rows]);
  async function readFile(url, amc, end, buf = null) {
    const name = url.split("?")[0].split("/").pop(), files = await filesIn(name, buf || await download(url, { fetchImpl })); let ns = 0, nr = 0; const odd = [];
    for (const f of files) for (const s of await sheetsOf(f.name, f.buf).catch((e) => { odd.push(`${f.name}: ${e.message}`); return []; })) for (const rows of splitSchemes(s.rows)) {
      const p = readPortfolioSheet(rows, { sheet: s.name }); if (!p?.scheme) { odd.push(`${s.name}: ${JSON.stringify(s.rows.slice(0, 6)).slice(0, 160)}`); continue; }
      if (p.date && p.date.slice(0, 7) !== end.iso.slice(0, 7)) { odd.push(`${s.name}: dated ${p.date}`); continue; } // another month's sheet is never filed under this one
      if (p.total > 130) { odd.unshift(`${s.name}: adds up to ${p.total}%, several schemes together: ${JSON.stringify(rows.filter((r) => r.some((c) => /isin|scheme/i.test(String(c ?? "")))).slice(0, 4)).slice(0, 350)} | ${JSON.stringify(rows.slice(0, 12)).slice(0, 700)}`); continue; }
      const d = p.date || end.iso;
      await pool.query("delete from tas_mf_holding where amc = $1 and scheme = $2 and d = $3", [amc, p.scheme, d]); // a scheme's month is replaced as a whole
      await pool.query(`insert into tas_mf_holding (amc, scheme, d, isin, name, industry, weight, value_cr, instrument_id) select $1, $2, $3, x.isin, x.name, x.industry, x.weight, x."valueCr", i.id from json_to_recordset($4::json) x(isin text, name text, industry text, weight float8, "valueCr" float8) left join lateral (select id from instruments where isin = x.isin and universe = 'india_stocks' and is_active limit 1) i on true on conflict (amc, scheme, d, isin) do update set weight=excluded.weight, value_cr=excluded.value_cr, name=excluded.name, industry=excluded.industry, instrument_id=excluded.instrument_id`, [amc, p.scheme, d, JSON.stringify(p.rows)]); ns++; nr += p.rows.length;
    }
    await mark(url, amc, end.iso, ns ? "ok" : "unread", `v${V} ${odd.slice(0, 3).join(" | ")}`, ns, nr); log(`[fund-holdings] ${amc}: ${ns} schemes, ${nr} holdings${ns ? "" : ` (${String(odd[0] || "no table").slice(0, 900)})`}`); return ns;
  }
  async function tick() {
    if (busy || !(await ready())) return { skipped: true }; busy = true;
    try {
      const end = monthEnd(now()); let files = 0;
      for (const s of FUND_SOURCES) {
        const { rows: had } = await pool.query("select url, status, note, at, schemes, rows from tas_mf_file where amc = $1 and d = $2", [s.amc, end.iso]), again = (x) => !String(x.note || "").startsWith(`v${V} `) && (x.status === "unread" || x.status === "ok"), // the reader has learnt something since
          ok = new Set(had.filter((x) => !again(x)).filter((x) => x.status === "ok" || Date.now() - new Date(x.at) < (x.status === "error" ? 600e3 : 20 * 3600e3)).map((x) => x.url));
        if (had.some((x) => x.url.startsWith("page:") && ok.has(x.url) && x.note !== "0 files" && !had.some((y) => y.status === "error" || (!y.url.startsWith("page:") && again(y))))) continue;
        if (s.edge) {
          const u = `edge:${s.edge}:${end.iso}.xlsx`, base = String(env.SUPABASE_URL || "").replace(/\/$/, ""), key = env.SUPABASE_ANON_KEY; if (ok.has(u) || !base || !key) continue;
          try { files += await readFile(u, s.amc, end, await download(`${base}/functions/v1/${s.edge}`, { fetchImpl, body: { year: end.y, month: end.month }, headers: { authorization: `Bearer ${key}`, apikey: key, "x-region": "us-east-1" } })); } catch (e) { await mark(u, s.amc, end.iso, "error", e.message); log(`[fund-holdings] ${s.amc}: ${e.message}`); }
          continue;
        }
        let urls = [];
        try {
if (s.names) { for (const u of s.names(end)) { try { files += await readFile(u, s.amc, end, await download(u, { fetchImpl })); await mark(`page:${s.amc}:${end.iso}`, s.amc, end.iso, "page", "1 files"); urls = null; break; } catch (e) { if (!/HTTP 40[34]/.test(e.message)) throw e; } } if (urls) throw new Error("no file under the usual names"); continue; }
          if (s.list) { for (const q of [s.list(end)].flat()) urls.push(...pickedLinks(s, JSON.parse((await download(q.url, { fetchImpl, body: q.body || null })).toString("utf8")), end)); urls = [...new Set(urls)]; if (!urls.length) log(`[fund-holdings] ${s.amc}: no file for the month in its list`); }
          else {
            const html = (await download(s.page, { fetchImpl })).toString("utf8"); urls = s.links ? s.links(html, s.page, end) : portfolioLinks(html, s.page, s.match, end.iso, s.undated);
            if (!urls.length) { const all = [...html.matchAll(/[^\s"'()<>\\]+\.(?:xlsx?|xlsb|zip|csv)/gi)].map((x) => x[0]); log(`[fund-holdings] ${s.amc}: no file for the month; page ${html.length} bytes, ${all.length} file links: ${[...all.slice(0, 4), ...all.slice(-2)].map((x) => x.slice(-140)).join(" | ")}`); }
          }
        } catch (e) { await mark(`page:${s.amc}:${end.iso}`, s.amc, end.iso, "page", e.message); log(`[fund-holdings] ${s.amc}: page ${e.message}`); continue; }
        await mark(`page:${s.amc}:${end.iso}`, s.amc, end.iso, "page", `${urls.length} files`);
        for (const u of urls.slice(0, 220)) { if (ok.has(u)) continue; try { files += await readFile(u, s.amc, end); } catch (e) { await mark(u, s.amc, end.iso, "error", e.message); log(`[fund-holdings] ${s.amc}: ${e.message}`); } await wait(1500); }
      }
      cache = null; return { schemes: files };
    } finally { busy = false; }
  }
  let cache = null;
  /** The schemes on file: [{ amc, scheme, key, d, n }] with the newest month of each */
  async function schemes() { if (!(await ready())) return []; if (cache && Date.now() - cache.at < 600e3) return cache.v; const { rows } = await pool.query("select distinct on (amc, scheme) amc, scheme, d::text d, count(*)::int n from tas_mf_holding group by amc, scheme, d order by amc, scheme, d desc"); cache = { at: Date.now(), v: rows.map((r) => ({ ...r, key: schemeKey(r.scheme) })) }; return cache.v; }
  async function holdings(amc, name) {
    const k = schemeKey(name), s = (await schemes()).find((x) => x.amc.toLowerCase() === String(amc).toLowerCase() && x.key === k); if (!s) return null;
    const { rows } = await pool.query("select isin, name, industry, weight, value_cr, instrument_id from tas_mf_holding where amc = $1 and scheme = $2 and d = $3 order by weight desc", [s.amc, s.scheme, s.d]); return { amc: s.amc, scheme: s.scheme, d: s.d, rows };
  }
  async function holders(id) { if (!(await ready())) return []; return (await pool.query("select h.amc, h.scheme, h.d::text d, h.weight, h.value_cr from tas_mf_holding h join (select amc, scheme, max(d) d from tas_mf_holding group by 1, 2) m using (amc, scheme, d) where h.instrument_id = $1 order by h.value_cr desc nulls last limit 300", [id])).rows; }
  return { tick, schemes, holdings, holders };
}
