// The Excel file behind "Export" in XRDinvesting (Shankar Sir, 31 Dec 2026): every entry of a portfolio as it was typed or imported, to tick off against the broker's
// statement, and what is held now with the figures the app shows. Nothing is worked out here except the sums under the list. An entry that is not counted is marked.
import { TX_LABEL, cleanTxs } from "../../engine/portfolio.js";

const font = { name: "Arial", size: 10 }, INK = "FF0F2A4A", day = (iso) => (/^\d{4}-\d{2}-\d{2}/.test(iso || "") ? new Date(`${iso.slice(0, 10)}T00:00:00Z`) : iso || null), n = (v) => (v == null || v === "" || !Number.isFinite(+v) ? null : +v);
const QTY = "#,##0.######", MONEY = "#,##0.00", DATE = "dd-mmm-yyyy";
export const fileName = (name, on) => `${String(name || "Portfolio").normalize("NFKD").replace(/[^\w .-]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 60) || "Portfolio"} ${on}.xlsx`;

/** p: the portfolio as stored; v: the same one as the app shows it; look(ref) -> {symbol, name, exchange, isin, ccy}; on: today. */
export async function portfolioExcel({ p, v, look, on }) {
  const { default: ExcelJS } = await import("exceljs"), wb = new ExcelJS.Workbook(); wb.creator = "XRDinvesting";
  const head = (ws, title, sub, cols) => {
    ws.getCell("A1").value = title; ws.getCell("A1").font = { ...font, bold: true, size: 14 }; ws.getCell("A2").value = sub; ws.getCell("A2").font = { ...font, color: { argb: "FF666666" } };
    cols.forEach(([l, w], i) => { const c = ws.getCell(4, i + 1); c.value = l; c.font = { ...font, bold: true, color: { argb: "FFFFFFFF" } }; c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: INK } }; c.alignment = { wrapText: true, vertical: "middle" }; ws.getColumn(i + 1).width = w; });
  };
  const put = (ws, r, cols, vals, bold = false) => vals.forEach((x, i) => { const c = ws.getCell(r, i + 1); c.value = x ?? null; c.font = bold ? { ...font, bold: true } : font; if (cols[i][2]) c.numFmt = cols[i][2]; });

  // ---- every entry, oldest first
  const all = p.txs || [], why = new Map(cleanTxs(all).errors.map((e) => [e.index, e.why])), base = p.base || "INR";
  const rows = all.map((t, i) => {
    const type = String(t.type || "").toLowerCase(), trade = type === "buy" || type === "sell", s = t.ref ? look(t.ref) : null, qty = trade ? n(t.qty) : null, price = trade ? n(t.price) : null;
    const note = [why.has(i) && `NOT COUNTED: ${why.get(i)}`, type === "split" && t.ratio && `1 share became ${t.ratio}`, t.feesEst && "Charges are an estimate", t.ccy && t.orig != null && t.ccy !== base && `Entered as ${t.ccy} ${t.orig}${t.rate ? ` at ${t.rate}` : ""}`, t.note].filter(Boolean).join(". ");
    return { i, bad: why.has(i), date: String(t.date || ""), type, vals: [day(t.date), TX_LABEL[type] || t.type || "?", s?.symbol || "", s?.name || "", s?.isin || "", s?.exchange || "", qty, price, trade ? (qty != null && price != null ? qty * price : null) : n(t.amount), trade ? n(t.fees) || 0 : null, s?.ccy || base, note] };
  }).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.i - b.i));
  const count = ["buy", "sell", "div", "split", "cash_in", "cash_out", "fee"].map((k) => [k, rows.filter((r) => r.type === k).length]).filter(([, c]) => c).map(([k, c]) => `${c} ${TX_LABEL[k]}`).join(", ");
  const T = [["No.", 6], ["Date", 13, DATE], ["Type", 13], ["Symbol", 16], ["Name", 34], ["ISIN", 15], ["Exchange", 11], ["Quantity", 13, QTY], ["Price", 13, "#,##0.00##"], ["Amount", 17, MONEY], ["Charges", 12, MONEY], ["Currency", 10], ["Note", 46]];
  const ws = wb.addWorksheet("Trades", { views: [{ state: "frozen", ySplit: 4 }] }); head(ws, `${p.name || "Portfolio"}: all trades`, `${rows.length} ${rows.length === 1 ? "entry" : "entries"} up to ${on}, oldest first${count ? `: ${count}` : ""}`, T);
  rows.forEach((r, j) => { put(ws, 5 + j, T, [j + 1, ...r.vals]); if (r.bad) for (let i = 1; i <= T.length; i++) ws.getCell(5 + j, i).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF8CBAD" } }; });
  if (rows.length) {
    const end = 4 + rows.length; ws.autoFilter = { from: { row: 4, column: 1 }, to: { row: end, column: T.length } }; let at = end + 2; ws.getCell(at, 3).value = "Totals"; ws.getCell(at, 3).font = { ...font, bold: true };
    for (const ccy of [...new Set(rows.filter((r) => /buy|sell/.test(r.type)).map((r) => r.vals[10]))].sort()) for (const k of ["buy", "sell"]) {
      const l = rows.filter((r) => r.type === k && r.vals[10] === ccy); if (!l.length) continue; at++; const sum = (c) => l.reduce((a, r) => a + (r.vals[c] || 0), 0), f = (c, res) => ({ formula: `SUMIFS(${c}5:${c}${end},C5:C${end},"${TX_LABEL[k]}",L5:L${end},"${ccy}")`, result: res });
      put(ws, at, T, [null, null, TX_LABEL[k], null, null, null, null, null, null, f("J", sum(8)), f("K", sum(9)), ccy], true);
    }
  }
  // ---- what is held now, exactly as the app shows it
  const H = [["No.", 6], ["Symbol", 22], ["Name", 34], ["ISIN", 15], ["Exchange", 11], ["Quantity", 13, QTY], ["Average buy price", 13, "#,##0.00##"], ["Price now", 13, "#,##0.00##"], ["Price date", 13, DATE], ["Currency", 10], [`Value (${v.ccy})`, 18, MONEY], ["Share of portfolio", 11, "0.0%"], [`Open Profit / Loss (${v.ccy})`, 18, MONEY], ["Open Profit / Loss %", 12, "0.0%"]];
  const hs = wb.addWorksheet("Holdings", { views: [{ state: "frozen", ySplit: 4 }] }); head(hs, `${p.name || "Portfolio"}: holdings`, `Held on ${on}. Prices as shown in XRDinvesting at the time of the export.${v.unpriced ? ` ${v.unpriced} without a price, not in the total.` : ""}`, H);
  v.rows.forEach((r, j) => { const s = r.cash ? null : look(/^o:/.test(r.id) ? r.id : r.ref || `s:${r.id}`); put(hs, 5 + j, H, r.cash ? [j + 1, "Cash", "Cash balance", null, null, null, null, null, null, v.ccy, n(r.mv), n(r.weight)] : [j + 1, r.symbol, r.name, s?.isin || null, r.exchange || null, n(r.qty), n(r.avg), n(r.price), day(r.date), r.ccy, n(r.mv), n(r.weight), n(r.open), n(r.openPct)]); });
  if (v.rows.length) { const end = 4 + v.rows.length, sum = (k) => v.rows.reduce((a, r) => a + (r[k] || 0), 0); hs.autoFilter = { from: { row: 4, column: 1 }, to: { row: end, column: H.length } }; put(hs, end + 2, H, [null, "Total", null, null, null, null, null, null, null, v.ccy, { formula: `SUM(K5:K${end})`, result: sum("mv") }, null, { formula: `SUM(M5:M${end})`, result: sum("open") }], true); }
  for (const w of [ws, hs]) { w.pageSetup = { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: "4:4" }; }
  return { name: fileName(p.name, on), body: Buffer.from(await wb.xlsx.writeBuffer()), trades: rows.length };
}

/** A watchlist with the prices the app shows. */
export async function watchlistExcel({ w, on }) {
  const { default: ExcelJS } = await import("exceljs"), wb = new ExcelJS.Workbook(); wb.creator = "XRDinvesting";
  const C = [["No.", 6], ["Symbol", 18], ["Name", 36], ["Exchange", 14], ["Currency", 10], ["Price", 14, "#,##0.00##"], ["Change", 13, "+#,##0.00##;-#,##0.00##;0"], ["Change %", 11, "+0.00%;-0.00%;0.00%"], ["Price date", 13, DATE]];
  const ws = wb.addWorksheet("Watchlist", { views: [{ state: "frozen", ySplit: 4 }] });
  ws.getCell("A1").value = `${w.name}: watchlist`; ws.getCell("A1").font = { ...font, bold: true, size: 14 }; ws.getCell("A2").value = `${w.items.length} tickers on ${on}. Prices as shown in XRDinvesting when this file was made.`; ws.getCell("A2").font = { ...font, color: { argb: "FF666666" } };
  C.forEach(([l, width], i) => { const c = ws.getCell(4, i + 1); c.value = l; c.font = { ...font, bold: true, color: { argb: "FFFFFFFF" } }; c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: INK } }; ws.getColumn(i + 1).width = width; });
  w.items.forEach((r, j) => [j + 1, r.symbol, r.name, r.exchange || null, r.ccy, n(r.price), n(r.chg), n(r.pct), day(r.date)].forEach((x, i) => { const c = ws.getCell(5 + j, i + 1); c.value = x ?? null; c.font = font; if (C[i][2]) c.numFmt = C[i][2]; }));
  ws.pageSetup = { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: "4:4" };
  return { name: fileName(w.name, on), body: Buffer.from(await wb.xlsx.writeBuffer()) };
}
