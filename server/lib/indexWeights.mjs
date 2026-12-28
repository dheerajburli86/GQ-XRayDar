// Index weights, kept in tas_index_weight. Three sources, best first: NSE Indices' own month-end file (a ZIP of PDFs for its main indices), the holdings of
// funds that copy an index (for the other NSE indices and the BSE ones, whose weights the index companies do not publish), and what follows from the BSE 500.
import { isXls, readXls } from "../../engine/xls.js";
import { weightTable, weightPdf, lastMonths, indexKey, fundIndex, weightsFromFund, bseInside, weightGap } from "../../engine/indexWeights.js";
const BASE = "https://www.niftyindices.com/Indices_-_Market_Capitalisation_and_Weightage/";
/** The same workbook without pictures, links and table frames: some files carry a picture the Excel reader cannot open. The cells are untouched. */
async function plainXlsx(buf) {
  const { default: JSZip } = await import("jszip"), z = await JSZip.loadAsync(buf);
  for (const n of Object.keys(z.files)) {
    if (/^xl\/(drawings|media|tables|charts|comments)|^xl\/worksheets\/_rels\//i.test(n)) z.remove(n);
    else if (/^xl\/worksheets\/[^/]+\.xml$/i.test(n)) z.file(n, (await z.file(n).async("string")).replace(/<(drawing|legacyDrawing|legacyDrawingHF|picture)\b[^>]*\/>/g, "").replace(/<(hyperlinks|tableParts)\b[\s\S]*?<\/\1>/g, "").replace(/<(hyperlinks|tableParts)\b[^>]*\/>/g, ""));
  }
  return z.generateAsync({ type: "nodebuffer" });
}
export async function sheetsOf(name, buf) {
  if (/\.csv$/i.test(name)) return [{ name, rows: buf.toString("utf8").split(/\r?\n/).map((l) => [...l.matchAll(/("(?:[^"]|"")*"|[^,]*)(?:,|$)/g)].map((m) => m[1].replace(/^"|"$/g, "").replace(/""/g, '"').trim())) }];
  if (isXls(buf)) return readXls(buf);
  if (buf.subarray(0, 2).toString() !== "PK") return [];
  const { default: X } = await import("exceljs"); let wb = new X.Workbook();
  try { await wb.xlsx.load(buf); } catch { wb = new X.Workbook(); await wb.xlsx.load(await plainXlsx(buf)); }
  return wb.worksheets.map((ws) => { const rows = []; ws.eachRow({ includeEmpty: true }, (r) => rows.push((r.values || []).slice(1).map((c) => (c && typeof c === "object" ? (c.result ?? c.text ?? (c.richText ? c.richText.map((t) => t.text).join("") : c instanceof Date ? c.toISOString().slice(0, 10) : null)) : c ?? null)))); return { name: ws.name, rows }; });
}
export async function download(url, { fetchImpl = fetch, maxBytes = 60e6, body = null, headers = {} } = {}) {
  const r = await fetchImpl(url, { signal: AbortSignal.timeout(90_000), headers: { "user-agent": "Mozilla/5.0 (compatible; GQ-XRayDar)", accept: "*/*", ...headers, ...(body ? { "content-type": "application/json" } : {}) }, ...(body ? { method: "POST", body: JSON.stringify(body) } : {}) });
  if (!r.ok) throw new Error(`HTTP ${r.status}${body ? ` ${String(await r.text().catch(() => "")).replace(/\s+/g, " ").slice(0, 120)}` : ""}`); const b = Buffer.from(await r.arrayBuffer()); if (b.length > maxBytes) throw new Error("the file is too large"); return b;
}
export async function filesIn(name, buf) {
  if (!/\.zip$/i.test(name) || buf.subarray(0, 2).toString() !== "PK") return [{ name, buf }];
  const { default: JSZip } = await import("jszip"), z = await JSZip.loadAsync(buf), out = [];
  for (const f of Object.values(z.files)) if (!f.dir && /\.(csv|xlsx?|pdf|zip)$/i.test(f.name)) { const b = await f.async("nodebuffer"); if (b.length < 40e6) out.push(...(/\.zip$/i.test(f.name) ? await filesIn(f.name, b) : [{ name: f.name, buf: b }])); }
  return out;
}
export function createIndexWeights({ pool, log = console.log, fetchImpl = fetch, now = () => new Date(), pdfText = async (b) => (await import("./grirIngest.mjs")).pdfLayoutText(b) }) {
  const ready = async () => !!(await pool.query("select count(*) > 0 t from information_schema.columns where table_name = 'tas_index_weight' and column_name = 'kind'")).rows[0]?.t;
  /** One index at one date, replaced as a whole */
  async function save(index, d, rows, kind, source) {
    const c = await pool.connect();
    try {
      await c.query("begin"); await c.query("delete from tas_index_weight where index_name = $1 and d = $2", [index, d]);
      await c.query("insert into tas_index_weight (index_name, d, symbol, name, industry, weight, kind, source) select $1, $2, x.symbol, x.name, x.industry, x.weight, $4, $5 from json_to_recordset($3::json) x(symbol text, name text, industry text, weight float8) on conflict do nothing", [index, d, JSON.stringify(rows), kind, source]);
      await c.query("commit");
    } catch (e) { await c.query("rollback").catch(() => {}); throw e; } finally { c.release(); }
  }
  async function official() {
    const { rows: [h] } = await pool.query("select max(d)::text d from tas_index_weight where kind = 'official'"); let last = "";
    for (const m of lastMonths(now(), 2)) {
      if (h.d && h.d >= m.end) return { done: h.d };
      let buf; try { buf = await download(`${BASE}indices_data${m.tag}.zip`, { fetchImpl }); } catch (e) { last = `${m.tag}: ${e.message}`; continue; }
      let n = 0, idx = 0; const odd = [];
      for (const f of await filesIn("x.zip", buf)) {
        const found = [];
        if (/\.pdf$/i.test(f.name)) { const t = weightPdf(await pdfText(f.buf).catch((e) => `could not read: ${e.message}`)); if (t) found.push(t); else odd.push(f.name); }
        else for (const s of await sheetsOf(f.name, f.buf)) { const t = weightTable(s.rows, { file: f.name, sheet: s.name }); if (t) found.push(t); else odd.push(`${f.name}/${s.name}`); }
        for (const t of found) { await save(t.index, t.date || m.end, t.rows, "official", "NSE Indices, month-end file"); n += t.rows.length; idx++; }
      }
      log(`[index-weights] ${m.tag}: ${idx} official indices, ${n} weights${odd.length ? `; not read: ${odd.slice(0, 6).join(" | ")}` : ""}`);
      if (idx) return { month: m.end, indices: idx };
    }
    log(`[index-weights] no official file read: ${last}`); return { error: last };
  }
  /** The other indices, from the funds that copy them. Runs after the funds' month-end files have been read. */
  async function fromFunds() {
    // companies looked up once, by the first nine signs of the ISIN: a lookup a row took 90 s and, from 24 Dec 2026, more than the 120 s allowed
    const { rows } = await pool.query(`with m as materialized (select amc, scheme, max(d) d from tas_mf_holding where scheme ~* 'nifty|bse|sensex' group by 1, 2),
        co as materialized (select distinct on (left(isin, 9)) left(isin, 9) k, id from instruments where universe = 'india_stocks' and is_active and isin like 'INE%' order by left(isin, 9), id)
      select h.amc, h.scheme, h.d::text d, h.isin, h.name, h.industry, h.weight, i.symbol, case when (i.kite_token & 255) = 4 then i.kite_token >> 8 else i.kite_token_bse >> 8 end scrip
        from tas_mf_holding h join m using (amc, scheme, d) left join co on h.instrument_id is null and h.isin like 'INE%' and co.k = left(h.isin, 9) left join instruments i on i.id = coalesce(h.instrument_id, co.id)`);
    const funds = new Map(); for (const r of rows) { const k = `${r.amc}|${r.scheme}`; if (!funds.has(k)) funds.set(k, { amc: r.amc, scheme: r.scheme, d: r.d, h: [] }); funds.get(k).h.push(r); }
    const by = new Map();
    for (const f of funds.values()) { const index = fundIndex(f.scheme), w = index && weightsFromFund(f.h); if (!w) continue; const off = Math.abs(f.h.reduce((a, x) => a + x.weight, 0) - 100), k = indexKey(index); const had = by.get(k); if (!had || f.d > had.d || (f.d === had.d && off < had.off)) by.set(k, { index, d: f.d, w, off, scheme: f.scheme }); }
    const off = new Map((await pool.query("select distinct index_name, d::text d from tas_index_weight where kind = 'official'")).rows.map((r) => [indexKey(r.index_name), r.d])); let n = 0; const kept = [];
    for (const [k, x] of by) {
      if (off.has(k)) { const { rows: o } = await pool.query("select symbol, weight from tas_index_weight where kind = 'official' and d = $1 and index_name = (select index_name from tas_index_weight where kind = 'official' and lower(regexp_replace(index_name, '[^A-Za-z0-9]', '', 'g')) = $2 limit 1)", [x.d, k]); if (o.length) log(`[index-weights] check: ${x.scheme} against NSE's own ${x.index}: largest gap ${weightGap(o, x.w).toFixed(2)} points`); continue; }
      await save(x.index, x.d, x.w, "fund", `Holdings of ${x.scheme}`); kept.push(x.index); n++;
    }
    const base = by.get("bse500"); let inside = 0;
    if (base) for (const t of bseInside(base.w, base.d)) {
      if (t.kind === "check") { const s = by.get(indexKey(t.index)); if (s) log(`[index-weights] check: ${t.index} worked out from the BSE 500 against ${s.scheme}: largest gap ${weightGap(s.w, t.rows).toFixed(2)} points`); continue; }
      if (by.has(indexKey(t.index))) continue; // a fund that copies the index itself is better
      await save(t.index, base.d, t.rows, t.kind, `${t.kind === "derived" ? "Worked out" : "Estimated"} from ${base.scheme}`); kept.push(t.index); inside++;
    }
    // a name we no longer use for the same month (another spelling, or an index that now has a better source) goes
    if (kept.length) await pool.query("delete from tas_index_weight where kind <> 'official' and d >= $1 and not (index_name = any($2))", [[...by.values()].map((x) => x.d).sort().at(-1), kept]);
    log(`[index-weights] ${n} indices from funds, ${inside} worked out from the BSE 500`); return { funds: n, inside };
  }
  /** NSE Indices' month-end files of past years, a few months a run, kept as "who was in the index" (tas_index_snapshot) and never as today's weights. */
  let from = null, misses = 0;
  async function history(n = 3) {
    if (misses >= 14) return { done: true };
    const { rows: had } = await pool.query("select distinct d::text d from tas_index_snapshot where source = 'NSE Indices, month-end file'"), have = new Set(had.map((r) => r.d)); let read = 0;
    for (const m of lastMonths(now(), 240)) {
      if (read >= n) break; if (have.has(m.end) || (from && m.end >= from)) continue; from = m.end;
      let buf; try { buf = await download(`${BASE}indices_data${m.tag}.zip`, { fetchImpl }); misses = 0; } catch { misses++; read++; if (misses >= 14) break; continue; }
      read++; let k = 0;
      for (const f of await filesIn("x.zip", buf)) {
        const found = []; if (/\.pdf$/i.test(f.name)) { const t = weightPdf(await pdfText(f.buf).catch(() => "")); if (t) found.push(t); } else for (const s of await sheetsOf(f.name, f.buf).catch(() => [])) { const t = weightTable(s.rows, { file: f.name, sheet: s.name }); if (t) found.push(t); }
        for (const t of found) { await pool.query("insert into tas_index_snapshot (index_name, d, members, source) values ($1, $2, $3, 'NSE Indices, month-end file') on conflict (index_name, d) do nothing", [t.index, m.end, JSON.stringify(t.rows)]); k++; }
      }
      log(`[index-history] ${m.tag}: ${k} indices`);
    }
    return { read };
  }
  return {
    history,
    async tick() { if (!(await ready())) return { skipped: "no table yet" }; const o = await official().catch((e) => ({ error: e.message })); return { official: o, ...(await fromFunds()) }; },
    async list() { return (await ready()) ? (await pool.query("select w.index_name, w.d::text d, count(*)::int n, min(w.kind) kind, min(w.source) source from tas_index_weight w join (select index_name, max(d) d from tas_index_weight group by 1) m using (index_name, d) group by 1, 2 order by 1")).rows : []; },
    async get(name) { return (await ready()) ? (await pool.query("select symbol, name, industry, weight, d::text d, kind, source from tas_index_weight where index_name = $1 and d = (select max(d) from tas_index_weight where index_name = $1) order by weight desc", [String(name)])).rows : []; },
  };
}
