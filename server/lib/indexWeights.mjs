// NSE Indices' own month-end file with the weight of every company in every index (a ZIP of small tables). Read once a month, kept in tas_index_weight.
import { isXls, readXls } from "../../engine/xls.js";
import { weightTable, lastMonths } from "../../engine/indexWeights.js";
const BASE = "https://www.niftyindices.com/Indices_-_Market_Capitalisation_and_Weightage/";
export async function sheetsOf(name, buf) {
  if (/\.csv$/i.test(name)) return [{ name, rows: buf.toString("utf8").split(/\r?\n/).map((l) => [...l.matchAll(/("(?:[^"]|"")*"|[^,]*)(?:,|$)/g)].map((m) => m[1].replace(/^"|"$/g, "").replace(/""/g, '"').trim())) }];
  if (isXls(buf)) return readXls(buf);
  if (buf.subarray(0, 2).toString() !== "PK") return [];
  const { default: X } = await import("exceljs"), wb = new X.Workbook(); await wb.xlsx.load(buf);
  return wb.worksheets.map((ws) => { const rows = []; ws.eachRow({ includeEmpty: true }, (r) => rows.push((r.values || []).slice(1).map((c) => (c && typeof c === "object" ? (c.result ?? c.text ?? (c.richText ? c.richText.map((t) => t.text).join("") : c instanceof Date ? c.toISOString().slice(0, 10) : null)) : c ?? null)))); return { name: ws.name, rows }; });
}
export async function download(url, { fetchImpl = fetch, maxBytes = 60e6 } = {}) {
  const r = await fetchImpl(url, { signal: AbortSignal.timeout(90_000), headers: { "user-agent": "Mozilla/5.0 (compatible; GQ-XRayDar)", accept: "*/*" } });
  if (!r.ok) throw new Error(`HTTP ${r.status}`); const b = Buffer.from(await r.arrayBuffer()); if (b.length > maxBytes) throw new Error("the file is too large"); return b;
}
export async function filesIn(name, buf) {
  if (!/\.zip$/i.test(name) || buf.subarray(0, 2).toString() !== "PK") return [{ name, buf }];
  const { default: JSZip } = await import("jszip"), z = await JSZip.loadAsync(buf), out = [];
  for (const f of Object.values(z.files)) if (!f.dir && /\.(csv|xlsx?|zip)$/i.test(f.name)) { const b = await f.async("nodebuffer"); if (b.length < 40e6) out.push(...(/\.zip$/i.test(f.name) ? await filesIn(f.name, b) : [{ name: f.name, buf: b }])); }
  return out;
}
/** What a ZIP holds, for the log when nothing in it could be read */
async function namesIn(buf) { if (buf.subarray(0, 2).toString() !== "PK") return []; const { default: JSZip } = await import("jszip"); return Object.values((await JSZip.loadAsync(buf)).files).filter((f) => !f.dir).map((f) => f.name); }
export function createIndexWeights({ pool, log = console.log, fetchImpl = fetch, now = () => new Date() }) {
  const ready = async () => (await pool.query("select to_regclass('public.tas_index_weight') t")).rows[0].t != null;
  async function tick() {
    if (!(await ready())) return { skipped: "no table yet" };
    const { rows: [h] } = await pool.query("select max(d)::text d from tas_index_weight"); let last = "";
    for (const m of lastMonths(now(), 2)) {
      if (h.d && h.d >= m.end) return { done: h.d };
      let buf; try { buf = await download(`${BASE}indices_data${m.tag}.zip`, { fetchImpl }); } catch (e) { last = `${m.tag}: ${e.message}`; continue; }
      let n = 0, idx = 0; const odd = [];
      for (const f of await filesIn("x.zip", buf)) for (const s of await sheetsOf(f.name, f.buf)) {
        const t = weightTable(s.rows, { file: f.name, sheet: s.name }); if (!t) { odd.push(`${f.name}/${s.name}: ${JSON.stringify(s.rows.slice(0, 5)).slice(0, 220)}`); continue; }
        await pool.query(`insert into tas_index_weight (index_name, d, symbol, name, industry, weight) select $1, $2, x.symbol, x.name, x.industry, x.weight from json_populate_recordset(null::tas_index_weight, $3::json) x on conflict (index_name, d, symbol) do update set weight = excluded.weight, name = excluded.name, industry = excluded.industry`, [t.index, m.end, JSON.stringify(t.rows)]); n += t.rows.length; idx++;
      }
      log(`[index-weights] ${m.tag}: ${idx} indices, ${n} weights${odd.length ? `; ${odd.length} tables not read, e.g. ${odd.slice(0, 2).join(" | ")}` : ""}`);
      if (!idx) log(`[index-weights] ${m.tag}: ${buf.length} bytes, starts ${JSON.stringify(buf.subarray(0, 60).toString("latin1"))}; holds ${(await namesIn(buf)).slice(0, 25).join(" | ") || "no list"}`);
      if (idx) return { month: m.end, indices: idx };
    }
    log(`[index-weights] nothing read: ${last}`); return { error: last };
  }
  return {
    tick,
    async list() { return (await ready()) ? (await pool.query("select index_name, d::text d, count(*)::int n from tas_index_weight where d = (select max(d) from tas_index_weight) group by 1, 2 order by 1")).rows : []; },
    async get(name) { return (await ready()) ? (await pool.query("select symbol, name, industry, weight, d::text d from tas_index_weight where index_name = $1 and d = (select max(d) from tas_index_weight where index_name = $1) order by weight desc", [String(name)])).rows : []; },
  };
}
