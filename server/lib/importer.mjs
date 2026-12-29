// Import receiver: trades into a portfolio and symbols into a watchlist, from whatever a person (or their bot) has.
//
//   CSV / TSV / text     read directly (any broker tradebook with date / symbol / type / quantity / price columns)
//   Excel (.xlsx)        first sheet as CSV
//   PDF (contract note)  text layer; when its layout is not a table, the AI reads it into rows
//   Screenshot (image)   the AI reads it into rows
//   Email (.eml)         every attachment above, else the message body
//   rows                 trades already structured by the caller (the GQ agent after reading a chat attachment)
//
// The AI (xAI Grok, XAI_API_KEY) only turns a picture or free text into CSV rows; every row then goes through the same
// parser and the same symbol / ISIN resolver as the Portfolio page, so nothing it reads is booked unchecked. Preview is
// the default: nothing is saved unless the call says apply: true. A trade already in the portfolio (same date, side,
// instrument, quantity and price) is skipped, so a retried upload cannot book twice.
import { readPdf } from "./pdf.mjs";
import { istDate } from "../../engine/deriv/kiteLive.js";
import { parseTradesCsv, cleanTxs, parseDate } from "../../engine/portfolio.js";
import { parseOff } from "../../engine/offRef.js";
import { normaliseList, addToList, setMeta } from "../../engine/watchlist.js";
import { tradeResolver, splitNew } from "./tradeResolve.mjs";
export { splitNew };
import { parseWatchlistImport } from "./watchlistImport.mjs";
import { findWatchlist } from "./userdata.mjs";

const MAX_FILE = 15 * 1024 * 1024;
const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
const today = () => istDate(); // India's date: UTC is still yesterday until 05:30
const TRADE_HEAD = "date,type,symbol,isin,exchange,qty,price,fees,note";
const LIST_HEAD = "symbol,isin,exchange,target,stop,note";

// ---------------------------------------------------------------- reading files
const csvCell = (v) => {
  if (v == null) return "";
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === "object") v = v.result ?? v.text ?? (Array.isArray(v.richText) ? v.richText.map((x) => x.text).join("") : "");
  const s = String(v ?? "");
  return /[",;\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export async function xlsxToCsv(buf) {
  const { default: ExcelJS } = await import("exceljs");
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf);
  const ws = wb.worksheets[0];
  if (!ws) throw new Error("that Excel file has no sheets");
  const lines = [];
  ws.eachRow({ includeEmpty: false }, (row) => { const c = []; for (let i = 1; i <= row.cellCount; i++) c.push(csvCell(row.getCell(i).value)); lines.push(c.join(",")); });
  return lines.join("\n");
}
export async function pdfToText(buf) {
  return (await readPdf(buf, "text")).trim();
}
export function kindOf(name = "", type = "") {
  const n = String(name).toLowerCase(), t = String(type).toLowerCase();
  if (/\.(xlsx|xlsm)$/.test(n) || /spreadsheetml/.test(t)) return "xlsx";
  if (/\.xls$/.test(n) || t === "application/vnd.ms-excel") return "xls";
  if (/\.pdf$/.test(n) || /pdf/.test(t)) return "pdf";
  if (/\.(png|jpe?g|webp|gif)$/.test(n) || /^image\//.test(t)) return "image";
  if (/\.eml$/.test(n) || t === "message/rfc822") return "eml";
  return "text";
}
const decodeQP = (s) => s.replace(/=\r?\n/g, "").replace(/=([0-9A-F]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));
const htmlToText = (h) => h.replace(/<(script|style)[\s\S]*?<\/\1>/gi, "").replace(/<\/(tr|p|div|br|li|h\d)>/gi, "\n").replace(/<br\s*\/?>/gi, "\n").replace(/<\/t[dh]>/gi, ",").replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">");

/** A raw email (.eml) to its attachments and body: [{name, type, buf}] plus {body}. Nothing in it is executed. */
export function parseEml(raw) {
  const src = String(raw);
  const parts = [];
  let body = "";
  const walk = (block) => {
    const sep = block.search(/\r?\n\r?\n/);
    const headers = sep < 0 ? block : block.slice(0, sep), content = sep < 0 ? "" : block.slice(sep).replace(/^\r?\n\r?\n/, "");
    const h = headers.replace(/\r?\n[ \t]+/g, " ");
    const ctype = (h.match(/^content-type:\s*([^;\r\n]+)/im)?.[1] || "text/plain").trim().toLowerCase();
    const enc = (h.match(/^content-transfer-encoding:\s*([^\s;]+)/im)?.[1] || "").toLowerCase();
    const boundary = h.match(/boundary="?([^";\r\n]+)"?/i)?.[1];
    if (/^multipart\//.test(ctype) && boundary) {
      for (const p of content.split(new RegExp(`--${boundary.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:--)?`))) if (p.trim()) walk(p.replace(/^\r?\n/, ""));
      return;
    }
    const name = h.match(/filename\*?="?([^";\r\n]+)"?/i)?.[1] || h.match(/name="?([^";\r\n]+)"?/i)?.[1] || null;
    const buf = enc === "base64" ? Buffer.from(content.replace(/\s+/g, ""), "base64") : Buffer.from(enc === "quoted-printable" ? decodeQP(content) : content, "utf8");
    if (name && !/^text\/(plain|html)$/.test(ctype)) parts.push({ name, type: ctype, buf });
    else if (ctype === "text/plain" && !body) body = buf.toString("utf8");
    else if (ctype === "text/html" && !body) body = htmlToText(buf.toString("utf8"));
    else if (name) parts.push({ name, type: ctype, buf });
  };
  walk(src);
  return { parts, body: body.trim() };
}

// ---------------------------------------------------------------- the AI step
const PROMPTS = {
  trades: `You read broker trade records (contract notes, tradebooks, order confirmations, portfolio screenshots, emails) and return ONLY CSV, no prose, no code fences, with this exact header:
${TRADE_HEAD}
One row per trade. date = YYYY-MM-DD (the trade date; if only one date appears for all trades, use it). type = buy or sell (dividend = div). symbol = the exchange trading symbol as written (e.g. RELIANCE, INFY, AAPL), without exchange prefixes. isin if shown. exchange = NSE, BSE, NYSE, NASDAQ ... if shown. qty = number of shares (positive). price = price per share (not the total value). fees = total charges for that trade if shown, else empty. Never invent a row or a number that is not in the source; leave a cell empty when it is not there. A holdings screenshot without trade dates: one buy row per holding with qty and average price and an empty date.`,
  symbols: `You read a list of stocks (a screenshot, PDF, email or text) and return ONLY CSV, no prose, no code fences, with this exact header:
${LIST_HEAD}
One row per stock: the exchange trading symbol as written (e.g. RELIANCE, AAPL), its isin and exchange if shown, and target / stop / note only if the source gives them. Never invent a stock.`,
};
const unfence = (s) => String(s || "").replace(/^```[a-z]*\s*/i, "").replace(/```\s*$/, "").trim();

export function createAi({ key, url = "https://api.x.ai/v1/chat/completions", model = "grok-4.3", fetchImpl = fetch } = {}) {
  if (!key) return null;
  return async function toCsv(what, { text, image }) {
    const content = image
      ? [{ type: "text", text: "Read this image." }, { type: "image_url", image_url: { url: image, detail: "high" } }]
      : `Source:\n${String(text).slice(0, 120_000)}`;
    const r = await fetchImpl(url, { method: "POST", headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
      body: JSON.stringify({ model, temperature: 0, messages: [{ role: "system", content: PROMPTS[what] }, { role: "user", content }] }),
      signal: AbortSignal.timeout(120_000) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j?.error?.message || j?.error || `the AI reader answered HTTP ${r.status}`);
    return unfence(j?.choices?.[0]?.message?.content);
  };
}

// ---------------------------------------------------------------- one source -> text(s) the parsers read
/** Turn the request's inputs into [{label, text?, image?, date?}] sources. */
export async function sourcesOf(body) {
  const out = [];
  const fileDate = (name) => { const m = String(name || "").match(/(20\d{2})[-_]?(\d{2})[-_]?(\d{2})/); return m ? `${m[1]}-${m[2]}-${m[3]}` : null; };
  if (Array.isArray(body.rows) && body.rows.length) {
    const esc = (v) => (v == null ? "" : /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
    const cols = TRADE_HEAD.split(",");
    out.push({ label: "rows", text: [TRADE_HEAD, ...body.rows.map((r) => cols.map((c) => esc(r?.[c] ?? (c === "qty" ? r?.quantity : c === "symbol" ? r?.ticker : null))).join(","))].join("\n") });
  }
  if (Array.isArray(body.symbols) && body.symbols.length) out.push({ label: "symbols", text: body.symbols.map(String).join("\n") });
  if (body.text && String(body.text).trim()) out.push({ label: "text", text: String(body.text) });
  const files = [...(Array.isArray(body.files) ? body.files : []), ...(body.file ? [body.file] : [])];
  for (const f of files) {
    if (!f?.data) continue;
    const buf = Buffer.from(String(f.data).replace(/^data:[^,]*,/, ""), "base64");
    if (buf.length > MAX_FILE) throw Object.assign(new Error(`${f.name || "file"} is over 15 MB`), { status: 413 });
    await addFile(out, { name: f.name || "file", type: f.type || "", buf }, fileDate);
  }
  return out;
}
async function addFile(out, { name, type, buf }, fileDate) {
  const kind = kindOf(name, type);
  const date = fileDate(name);
  if (kind === "xls") throw Object.assign(new Error(`${name}: old .xls files are not supported; save it as .xlsx or .csv`), { status: 400 });
  if (kind === "xlsx") return out.push({ label: name, text: await xlsxToCsv(buf), date });
  if (kind === "pdf") {
    let text = "";
    try { text = await pdfToText(buf); } catch (e) { throw Object.assign(new Error(`${name}: could not read the PDF (${e.message})`), { status: 400 }); }
    if (!text) throw Object.assign(new Error(`${name}: the PDF has no text layer (a scan). Send a screenshot of it instead.`), { status: 400 });
    return out.push({ label: name, text, date, prose: true });
  }
  if (kind === "image") return out.push({ label: name, image: `data:${/^image\//.test(type) ? type : "image/png"};base64,${buf.toString("base64")}`, date });
  if (kind === "eml") {
    const { parts, body } = parseEml(buf.toString("utf8"));
    const before = out.length;
    for (const p of parts) if (kindOf(p.name, p.type) !== "eml") await addFile(out, p, fileDate);
    if (out.length === before && body) out.push({ label: `${name} (body)`, text: body, date, prose: true });
    return;
  }
  out.push({ label: name, text: buf.toString("utf8").replace(/^\uFEFF/, ""), date });
}

// ---------------------------------------------------------------- portfolios

/** Parse every source into transactions; the AI reads a source the CSV parser cannot. */
export async function readTrades(sources, { resolve, ai, dayFirst = true, date = null, labelOf = () => null }) {
  const txs = [], missing = new Set(), errors = [], used = [];
  let skipped = 0, skippedOther = 0, conversions = 0; const unlisted = new Set(), openShorts = new Set();
  for (const s of sources) {
    const opts = { dayFirst, defaultDate: date || s.date || today() };
    let r = s.text != null && !s.prose ? parseTradesCsv(s.text, resolve, opts) : null;
    let via = "file";
    if (!r || (!r.txs.length && !r.missing.length)) {
      if (!ai) { errors.push(`${s.label}: ${s.image ? "reading screenshots" : "reading this layout"} needs the AI reader (XAI_API_KEY on the server)`); continue; }
      // a holdings screenshot has no trade dates: those rows take the given date (else today)
      const csv = unfence(await ai("trades", s.image ? { image: s.image } : { text: s.text })).split(/\r?\n/).map((l, i) => (i > 0 && /^\s*,/.test(l) ? opts.defaultDate + l.trimStart() : l)).join("\n");
      r = parseTradesCsv(csv, resolve, { ...opts, dayFirst: false });
      via = "ai";
    }
    txs.push(...r.txs.map((t) => ({ ...t, _s: used.length }))); r.missing.forEach((m) => missing.add(m)); skipped += r.skipped; skippedOther += r.skippedOther || 0; conversions += r.conversions || 0; (r.unlisted || []).forEach((u) => unlisted.add(u)); (r.openShorts || []).forEach((u) => openShorts.add(parseOff(u)?.symbol || labelOf(u) || u));
    for (const e of r.errors || []) errors.push(`${s.label}: ${e}`);
    used.push({ source: s.label, via, trades: r.txs.length });
  }
  return { txs, missing: [...missing], skipped, skippedOther, conversions, unlisted: [...unlisted], openShorts: [...openShorts], errors: errors.slice(0, 12), sources: used };
}

/** Preview or apply a trade import into one of the person's portfolios. */
export async function importPortfolio({ userId, body, userdata, secs, ai, labelOf = () => null, priceOf = null }) {
  const sources = await sourcesOf(body || {});
  if (!sources.length) throw Object.assign(new Error("send text, rows or a file (CSV, Excel, PDF, screenshot or .eml)"), { status: 400 });
  const resolve = tradeResolver(secs, { closeOf: priceOf });
  const read = await readTrades(sources, { resolve, ai, dayFirst: body.dayFirst !== false, date: body.date && parseDate(body.date), labelOf });
  const { txs: clean, errors: bad } = cleanTxs(read.txs);
  bad.forEach((b) => read.errors.push(`trade ${b.index + 1}: ${b.why}`));
  const name = String(body.portfolio || "").trim();
  const pfs0 = (await userdata.getDoc(userId, "portfolios", [])) || [];
  const findPf = (list) => (body.portfolioId && list.find((p) => p.id === body.portfolioId)) || (name && (list.find((p) => p.name?.toLowerCase() === name.toLowerCase()) || list.find((p) => p.name?.toLowerCase().includes(name.toLowerCase())))) || (!name && !body.portfolioId && list.length === 1 ? list[0] : null);
  const target = findPf(Array.isArray(pfs0) ? pfs0 : []);
  if (!target && !name) throw Object.assign(new Error(`say which portfolio: ${(pfs0 || []).map((p) => p.name).join(", ") || "you have none yet (give a name to create one)"}`), { status: 400 });
  const existing = target?.txs || [];
  const { fresh, dupes } = splitNew(clean, existing);
  const show = (t) => ({ date: t.date, type: t.type, ref: t.ref, symbol: parseOff(t.ref)?.symbol || labelOf(t.ref), qty: t.qty, price: t.price, fees: t.fees, amount: t.amount });
  const summary = {
    portfolio: target ? target.name : name, willCreate: !target, trades: fresh.map(show), duplicates: dupes.map(show), notFound: read.missing, skippedRows: read.skipped, skippedOptionsOrFx: read.skippedOther + read.conversions, currencyConversionsLeftOut: read.conversions, noMarketPrice: read.unlisted, soldShortStillOpenNotBooked: read.openShorts,
    errors: read.errors, sources: read.sources, applied: false,
  };
  if (body.apply !== true) return { ...summary, note: "Preview only: nothing was saved. Send the same request with apply: true to add these trades." };
  if (!fresh.length) return { ...summary, note: "Nothing new to add." };
  if (!target && body.create === false) throw Object.assign(new Error(`no portfolio named “${name}”`), { status: 404 });
  let pfName = summary.portfolio;
  await userdata.updateDoc(userId, "portfolios", (cur) => {
    const list = Array.isArray(cur) ? cur : [];
    const hit = findPf(list);
    const add = splitNew(clean, hit?.txs || []).fresh.map((t) => ({ ...t, id: uid(), note: t.note || `imported ${today()}` })); // counted again on the copy being written
    if (hit) { pfName = hit.name; return list.map((p) => (p === hit ? { ...p, txs: [...(p.txs || []), ...add] } : p)); }
    return [...list, { id: uid(), name, base: body.base || "INR", benchmark: null, targets: {}, txs: add, createdAt: new Date().toISOString() }];
  }, []);
  return { ...summary, portfolio: pfName, applied: true, note: `${fresh.length} trade${fresh.length === 1 ? "" : "s"} added to “${pfName}”.` };
}

// ---------------------------------------------------------------- watchlists
export async function importWatchlist({ userId, body, userdata, secs, ai, priceOf = () => null, labelOf = () => null }) {
  const sources = await sourcesOf(body || {});
  if (!sources.length) throw Object.assign(new Error("send symbols, text or a file (CSV, Excel, PDF, screenshot or .eml)"), { status: 400 });
  const res = tradeResolver(secs);
  const resolveSym = (s) => res({ symbol: s })?.slice(2) || null;
  const items = new Map(), missing = new Set(), errors = [], used = [];
  for (const s of sources) {
    let r = s.text != null && !s.prose ? parseWatchlistImport(s.text, resolveSym) : null, via = "file";
    if (!r || (!r.items.length && !r.missing.length)) {
      if (!ai) { errors.push(`${s.label}: needs the AI reader (XAI_API_KEY on the server)`); continue; }
      r = parseWatchlistImport(unfence(await ai("symbols", s.image ? { image: s.image } : { text: s.text })), resolveSym); via = "ai";
    }
    for (const it of r.items) if (!items.has(it.id)) items.set(it.id, it);
    r.missing.forEach((m) => missing.add(m));
    used.push({ source: s.label, via, stocks: r.items.length });
  }
  const name = String(body.watchlist || "").trim();
  const lists = (await userdata.getDoc(userId, "watchlists", {})) || {};
  const hit = name ? findWatchlist(lists, name) : Object.keys(lists).length === 1 ? { id: Object.keys(lists)[0], ...Object.values(lists)[0] } : null;
  if (!hit && !name) throw Object.assign(new Error(`say which watchlist: ${Object.values(lists).map((l) => l.name).join(", ") || "you have none yet (give a name to create one)"}`), { status: 400 });
  const have = new Set(hit?.ids || []);
  const summary = { watchlist: hit?.name || name, willCreate: !hit, add: [...items.values()].filter((x) => !have.has(x.id)).map((x) => ({ id: x.id, symbol: labelOf(`s:${x.id}`) || x.symbol })), alreadyOn: [...items.values()].filter((x) => have.has(x.id)).map((x) => labelOf(`s:${x.id}`) || x.symbol), notFound: [...missing], errors, sources: used, applied: false };
  if (body.apply !== true) return { ...summary, note: "Preview only: nothing was saved. Send the same request with apply: true to add these stocks." };
  if (!items.size) return { ...summary, note: "Nothing to add." };
  if (!hit && body.create === false) throw Object.assign(new Error(`no watchlist named “${name}”`), { status: 404 });
  let wlName = summary.watchlist, added = [];
  await userdata.updateDoc(userId, "watchlists", (cur) => {
    const all = cur && typeof cur === "object" && !Array.isArray(cur) ? { ...cur } : {};
    const h = name ? findWatchlist(all, name) : hit;
    const id = h?.id || uid();
    const r = addToList(h ? all[id] : { name, ids: [] }, [...items.keys()], { date: today(), priceOf });
    let l = { ...r.list, name: h?.name || name };
    for (const it of items.values()) { const p = {}; if (it.target != null) p.target = it.target; if (it.stop != null) p.stop = it.stop; if (it.note) p.note = it.note; if (Object.keys(p).length) l = setMeta(l, it.id, p); }
    added = r.added; wlName = l.name;
    return { ...all, [id]: { ...l } };
  }, {});
  return { ...summary, watchlist: wlName, applied: true, note: `${added.length} stock${added.length === 1 ? "" : "s"} added to “${wlName}”.` };
}
export { normaliseList };
