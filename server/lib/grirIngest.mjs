// GRIR document receiver, server side: reads the uploaded files (Excel with every sheet, CSV, PDF with its column layout,
// JSON, plain text) into rows / text and hands them to engine/grirIngest.js, which does the rule-based reading. No external
// LLM is used anywhere on this path (owner, 17 Dec 2026).
import { fromRows, fromText, mergeStocks, reportFor, parseCsv } from "../../engine/grirIngest.js";
import { kindOf } from "./importer.mjs";

const MAX_FILE = 15 * 1024 * 1024, MAX_FILES = 10;
class Bad extends Error { constructor(m, status = 400) { super(m); this.status = status; } }

/** Every sheet of an .xlsx as rows of cell values (dates as ISO text). */
export async function xlsxSheets(buf) {
  const { default: ExcelJS } = await import("exceljs");
  const wb = new ExcelJS.Workbook(); await wb.xlsx.load(buf);
  const val = (v) => {
    if (v == null) return "";
    if (v instanceof Date) return v.toISOString().slice(0, 10);
    if (typeof v === "object") return v.result ?? v.text ?? (Array.isArray(v.richText) ? v.richText.map((x) => x.text).join("") : "");
    return v;
  };
  return wb.worksheets.map((ws) => { const rows = []; ws.eachRow({ includeEmpty: false }, (row) => { const c = []; for (let i = 1; i <= row.cellCount; i++) c.push(val(row.getCell(i).value)); rows.push(c); }); return { name: ws.name, rows }; });
}

/** A PDF's text with its lines and column gaps kept: items on one line are joined by two spaces when there is a visible gap, so a table reads as a table. */
export async function pdfLayoutText(buf) {
  const { getDocumentProxy } = await import("unpdf");
  const pdf = await getDocumentProxy(new Uint8Array(buf));
  const out = [];
  for (let p = 1; p <= pdf.numPages; p++) {
    const page = await pdf.getPage(p);
    const tc = await page.getTextContent();
    const items = tc.items.filter((it) => typeof it.str === "string" && it.str.trim() !== "").map((it) => ({ s: it.str, x: it.transform[4], y: it.transform[5], w: it.width || it.str.length * 4 }));
    items.sort((a, b) => b.y - a.y || a.x - b.x);
    let line = [], y0 = null;
    const flush = () => {
      if (!line.length) return;
      line.sort((a, b) => a.x - b.x);
      let t = "", end = null;
      for (const it of line) { t += end == null ? it.s : it.x - end > 6 ? `  ${it.s}` : it.x - end > 0.5 ? ` ${it.s}` : it.s; end = it.x + it.w; }
      out.push(t); line = [];
    };
    for (const it of items) { if (y0 == null || Math.abs(it.y - y0) > 3) { flush(); y0 = it.y; } line.push(it); }
    flush(); out.push("");
  }
  return out.join("\n");
}

/** body: { files: [{ name, type, data (base64) }], text?: string }  ->  { stocks, report, files, unknown } */
export async function ingestDocuments(body) {
  const files = Array.isArray(body?.files) ? body.files : [];
  if (!files.length && !String(body?.text || "").trim() && !Array.isArray(body?.stocks)) throw new Bad("send files: [{ name, type, data }] (base64), or text");
  if (files.length > MAX_FILES) throw new Bad(`at most ${MAX_FILES} files per request`);
  const stocks = [], info = [], unknown = new Set();
  const take = (r, label, how) => { if (r?.stocks?.length) { stocks.push(...r.stocks); (r.unknown || []).forEach((u) => unknown.add(u)); info.push({ name: label, read: how, companies: r.stocks.length }); return true; } return false; };
  for (const f of files) {
    const name = f?.name || "file";
    if (!f?.data) { info.push({ name, error: "no data" }); continue; }
    const buf = Buffer.from(String(f.data).replace(/^data:[^,]*,/, ""), "base64");
    if (buf.length > MAX_FILE) throw new Bad(`${name} is over 15 MB`, 413);
    const kind = kindOf(name, f.type);
    try {
      if (/\.json$/i.test(name) || (kind === "text" && /^\s*[{[]/.test(buf.toString("utf8", 0, 200)))) {
        const j = JSON.parse(buf.toString("utf8")); const list = Array.isArray(j) ? j : Array.isArray(j.stocks) ? j.stocks : j.the_ipt ? [j] : [];
        if (!take({ stocks: list }, name, "JSON payload")) info.push({ name, error: "no stocks in that JSON" });
      } else if (kind === "xlsx") {
        let any = false;
        for (const sh of await xlsxSheets(buf)) { const r = fromRows(sh.rows) || fromText(sh.rows.map((x) => x.join("  ")).join("\n")); if (take(r, `${name} / ${sh.name}`, "spreadsheet")) any = true; }
        if (!any) info.push({ name, error: "no company rows found: the sheet needs a heading row with ISIN or symbol plus THE IPT columns (download the template)" });
      } else if (kind === "xls") {
        info.push({ name, error: "old .xls files are not supported: save as .xlsx or .csv" });
      } else if (kind === "pdf") {
        let text = "";
        try { text = await pdfLayoutText(buf); } catch (e) { info.push({ name, error: `could not read the PDF (${e.message})` }); continue; }
        if (!text.trim()) { info.push({ name, error: "the PDF has no text layer (it is a scan): send the spreadsheet instead" }); continue; }
        const r = fromText(text);
        if (!take(r, name, r.format === "table" ? "PDF table" : "PDF text")) info.push({ name, error: "no company with a THE IPT block was found in that PDF" });
      } else if (kind === "image") {
        info.push({ name, error: "pictures cannot be read here: send the spreadsheet or the PDF" });
      } else {
        const text = buf.toString("utf8");
        const r = (/[,;\t]/.test(text.split("\n", 1)[0] || "") ? fromRows(parseCsv(text)) : null) || fromText(text);
        if (!take(r, name, "text / CSV")) info.push({ name, error: "no company rows found in that file" });
      }
    } catch (e) { info.push({ name, error: e.message }); }
  }
  if (Array.isArray(body?.stocks)) take({ stocks: body.stocks }, "payload", "JSON payload");
  if (String(body?.text || "").trim()) { const r = fromText(String(body.text)); if (!take(r, "pasted text", "pasted text")) info.push({ name: "pasted text", error: "no company with a THE IPT block was found" }); }
  const merged = mergeStocks(stocks);
  return { stocks: merged, report: reportFor(merged), files: info, unknown: [...unknown].slice(0, 30) };
}
