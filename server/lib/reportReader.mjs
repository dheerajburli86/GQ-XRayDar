// Annual reports (NSE's own list for a company) and any PDF a person uploads, such as a DRHP, read page by page so words can be found with their page.
// Nothing is written to disk or to the database: a document stays in memory for a while and is then forgotten. No AI.
import { randomUUID } from "node:crypto";
import { HttpError } from "./http.mjs";
import { filedBytes, isFiledUrl } from "./filedDoc.mjs";
import { pdfPages } from "./docAsk.mjs";
const MONTHS = { JAN: "01", FEB: "02", MAR: "03", APR: "04", MAY: "05", JUN: "06", JUL: "07", AUG: "08", SEP: "09", OCT: "10", NOV: "11", DEC: "12" };
export function reportRows(json) {
  return (json?.data || []).filter((x) => isFiledUrl(x.fileName) && /\.(pdf|zip)$/i.test(x.fileName)).map((x) => { const m = /^(\d\d)-([A-Z]{3})-(\d{4})/i.exec(x.broadcast_dttm || ""); return { year: `${x.fromYr}-${String(x.toYr).slice(-2)}`, url: x.fileName, size: x.attFileSize && x.attFileSize !== "-" ? x.attFileSize : null, filed: m ? `${m[3]}-${MONTHS[m[2].toUpperCase()]}-${m[1]}` : null, revised: /revis/i.test(x.submission_type || "") }; });
}
/** Older reports are filed as a ZIP: the largest PDF inside is the report. */
export async function pdfFromZip(buf, max = 80e6) {
  const { default: JSZip } = await import("jszip"), z = await JSZip.loadAsync(buf), size = (f) => f._data?.uncompressedSize || 0;
  const f = Object.values(z.files).filter((x) => !x.dir && /\.pdf$/i.test(x.name)).sort((a, b) => size(b) - size(a))[0];
  if (!f) throw new Error("there is no PDF inside the file"); if (size(f) > max) throw new Error("the report is too large to read");
  return f.async("nodebuffer");
}
export function createReportReader({ pool, fetchImpl = fetch, bytes = filedBytes, pages = pdfPages, wait = (ms) => new Promise((r) => setTimeout(r, ms)), maxDocs = 6 }) {
  const lists = new Map(), docs = new Map();
  let line = Promise.resolve();
  const queued = (fn) => { const p = line.then(fn, fn); line = p.catch(() => {}); return p; }; // one large PDF at a time: they need a lot of memory
  const keep = (k, v) => { docs.delete(k); docs.set(k, v); while (docs.size > maxDocs) docs.delete(docs.keys().next().value); return v; };
  /** NSE refuses our own server, but answers the database's outgoing requests. */
  async function viaDb(url) {
    const { rows: [{ id }] } = await pool.query(`select net.http_get($1, headers := '{"User-Agent":"Mozilla/5.0","Accept":"application/json"}'::jsonb, timeout_milliseconds := 15000) id`, [url]);
    for (let i = 0; i < 16; i++) { await wait(1000); const { rows: [r] } = await pool.query(`select status_code s, content c, error_msg e from net._http_response where id = $1`, [id]); if (r) { if (r.s !== 200) throw new HttpError(502, "The exchange did not answer just now. Please try again in a minute."); return JSON.parse(r.c); } }
    throw new HttpError(504, "The exchange is slow to answer. Please try again in a minute.");
  }
  return {
    viaDb,
    async list(id) {
      const { rows: [s] } = await pool.query(`select symbol, name, universe from instruments where id = $1`, [id]); if (!s) throw new HttpError(404, "no such company");
      if (s.universe !== "india_stocks") throw new HttpError(400, "Annual reports are listed for Indian companies. For any other company, upload the PDF.");
      const sym = s.symbol.replace(/-(BE|BZ|ST|SM|IL|BT|DR)$/, ""), had = lists.get(sym); if (had && Date.now() - had.t < 12 * 3600_000) return { name: s.name, reports: had.v };
      const v = reportRows(await viaDb(`https://www.nseindia.com/api/annual-reports?index=equities&symbol=${encodeURIComponent(sym)}`)); lists.set(sym, { t: Date.now(), v }); if (lists.size > 500) lists.delete(lists.keys().next().value);
      return { name: s.name, reports: v };
    },
    async open(url) {
      if (!isFiledUrl(url)) throw new HttpError(400, "Only documents filed with NSE can be opened by link. Upload the PDF instead.");
      if (docs.has(url)) return keep(url, docs.get(url));
      return queued(async () => { if (docs.has(url)) return docs.get(url); let p; try { const zip = /\.zip$/i.test(url), raw = await bytes(url, { fetchImpl, maxBytes: 45e6, kind: zip ? "zip" : "pdf" }); p = await pages(zip ? await pdfFromZip(raw) : raw); } catch (e) { throw new HttpError(502, `This report could not be read: ${e.message}.`); } return keep(url, { pages: p, readable: p.join("").length > 500 }); });
    },
    async upload(buf) {
      if (buf.subarray(0, 1024).indexOf("%PDF") < 0) throw new HttpError(400, "This is not a PDF.");
      return queued(async () => { let p; try { p = await pages(buf); } catch { throw new HttpError(400, "This PDF could not be read. It may be locked with a password."); } return { id: randomUUID(), pages: p, readable: p.join("").length > 500 }; });
    },
  };
}
