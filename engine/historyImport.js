// Older daily bars from imported CSV files (tas_history_import) go IN FRONT of the stored series and nowhere else:
// a date the price source already has always keeps the stored bar. Used by every bar loader (browser, server).
export function prependHistory(b, rows) {
  if (!b || !rows?.length) return b;
  const first = b.time.length ? b.time[0] : "9999-12-31";
  const older = rows.filter((r) => r.date < first && +r.close > 0).sort((a, c) => (a.date < c.date ? -1 : 1));
  if (!older.length) return b;
  const n = (v, c) => (v != null && Number.isFinite(+v) && +v > 0 ? +v : c);
  return {
    ...b,
    time: [...older.map((r) => r.date), ...b.time],
    open: [...older.map((r) => n(r.open, +r.close)), ...b.open],
    high: [...older.map((r) => n(r.high, +r.close)), ...b.high],
    low: [...older.map((r) => n(r.low, +r.close)), ...b.low],
    close: [...older.map((r) => +r.close), ...b.close],
    volume: [...older.map((r) => (r.volume != null ? +r.volume : 0)), ...b.volume],
    importedBefore: first, importedRows: older.length,
  };
}

const SYN = { date: ["date", "time", "day", "timestamp"], open: ["open", "o"], high: ["high", "h"], low: ["low", "l"], close: ["close", "c", "price", "last", "close price", "closing price", "adj close", "adj. close", "adjusted close", "value", "index value"], volume: ["volume", "vol", "v", "shares traded"] };
const MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
function toIso(s, dayFirst) {
  s = String(s || "").trim().replace(/^"|"$/g, "");
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (m) return `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
  m = s.match(/^(\d{1,2})[-/. ]([A-Za-z]{3})[a-z]*[-/. ,]+(\d{2,4})/);
  if (m && MON[m[2].toLowerCase()]) { const y = m[3].length === 2 ? (+m[3] > 50 ? 19 : 20) + m[3] : m[3]; return `${y}-${String(MON[m[2].toLowerCase()]).padStart(2, "0")}-${m[1].padStart(2, "0")}`; }
  m = s.match(/^([A-Za-z]{3})[a-z]* (\d{1,2}),? (\d{4})/);
  if (m && MON[m[1].toLowerCase()]) return `${m[3]}-${String(MON[m[1].toLowerCase()]).padStart(2, "0")}-${m[2].padStart(2, "0")}`;
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/);
  if (m) { const y = m[3].length === 2 ? (+m[3] > 50 ? 19 : 20) + m[3] : m[3]; const [d, mo] = dayFirst ? [m[1], m[2]] : [m[2], m[1]]; if (+mo > 12 || +d > 31) return null; return `${y}-${mo.padStart(2, "0")}-${d.padStart(2, "0")}`; }
  if (/^\d{8}$/.test(s)) return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;
  return null;
}
const split = (line, sep) => { const out = []; let cur = "", q = false; for (const ch of line) { if (ch === '"') q = !q; else if (ch === sep && !q) { out.push(cur); cur = ""; } else cur += ch; } out.push(cur); return out.map((x) => x.trim()); };

/** A daily-price CSV (Date + Close at least; Open / High / Low / Volume optional) to [{date, open, high, low, close, volume}]. */
export function parseHistoryCsv(text, { dayFirst = true } = {}) {
  const lines = String(text || "").replace(/^\uFEFF/, "").split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) return { rows: [], errors: ["the file has no data rows"] };
  const sep = [",", ";", "\t", "|"].sort((a, b) => lines[0].split(b).length - lines[0].split(a).length)[0];
  const head = split(lines[0], sep).map((h) => h.toLowerCase().replace(/\s+/g, " ").trim());
  const col = {};
  for (const [k, names] of Object.entries(SYN)) col[k] = head.findIndex((h) => names.includes(h));
  // "Adj Close" is used only when there is no plain Close column
  if (col.close >= 0 && /adj/.test(head[col.close])) { const plain = head.findIndex((h) => h === "close"); if (plain >= 0) col.close = plain; }
  if (col.date < 0 || col.close < 0) return { rows: [], errors: [`need a Date and a Close column; the header was: ${head.join(", ")}`] };
  const num = (v) => { const x = String(v ?? "").replace(/[,\s₹$]/g, ""); return x === "" || x === "-" || x === "null" ? null : +x; };
  const rows = [], errors = [], seen = new Set();
  for (let i = 1; i < lines.length; i++) {
    const c = split(lines[i], sep);
    const date = toIso(c[col.date], dayFirst), close = num(c[col.close]);
    if (!date || !(close > 0)) { if (errors.length < 5) errors.push(`row ${i + 1}: could not read ${!date ? "the date" : "the close"}`); continue; }
    if (seen.has(date)) continue;
    seen.add(date);
    const g = (k) => (col[k] >= 0 ? num(c[col[k]]) : null);
    rows.push({ date, open: g("open"), high: g("high"), low: g("low"), close, volume: g("volume") });
  }
  rows.sort((a, b) => (a.date < b.date ? -1 : 1));
  return { rows, errors };
}

/**
 * How well the file joins the stored series: on the dates both have, the median ratio file close / stored close.
 * A ratio far from 1 means the file is in another unit or not split-adjusted the same way; such a file is refused
 * unless the caller asks to rescale it onto the stored series.
 */
export function overlapCheck(rows, stored) {
  const m = new Map(stored.time.map((t, i) => [t, stored.close[i]]));
  const ratios = rows.filter((r) => m.has(r.date)).map((r) => r.close / m.get(r.date)).sort((a, b) => a - b);
  if (!ratios.length) return { overlap: 0, ratio: null };
  return { overlap: ratios.length, ratio: ratios[ratios.length >> 1] };
}
