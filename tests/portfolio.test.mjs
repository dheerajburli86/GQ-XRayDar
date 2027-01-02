import test from "node:test";
import assert from "node:assert/strict";
import {
  cleanTxs, runLedger, holdings, valueHistory, xirr, flowsFromHistory, periodReturn, annualise, monthlyTable, riskStats,
  gridReturns, correlation, concentration, allocation, rebalance, realisedByPeriod, incomeTable, parseDate, parseTradesCsv, moreThanMonths, indianFy, xirrSinceInception,
} from "../engine/portfolio.js";

const near = (a, b, e = 1e-9) => Math.abs(a - b) < e;

test("transactions are checked and put in a sensible same-day order", () => {
  const { txs, errors } = cleanTxs([
    { date: "2026-01-02", type: "sell", ref: "A", qty: 1, price: 10 },
    { date: "2026-01-02", type: "buy", ref: "A", qty: 1, price: 9 },
    { date: "2026-01-02", type: "BUY", ref: "A", qty: 0, price: 9 },
    { date: "02/01/2026", type: "buy", ref: "A", qty: 1, price: 9 },
    { date: "2026-01-03", type: "swap", ref: "A" },
  ]);
  assert.deepEqual(txs.map((t) => t.type), ["buy", "sell"]);
  assert.equal(errors.length, 3);
});

test("holding period: more than 12 calendar months is long term (leap day too)", () => {
  assert.equal(moreThanMonths("2025-01-10", "2026-01-10"), false);
  assert.equal(moreThanMonths("2025-01-10", "2026-01-11"), true);
  assert.equal(moreThanMonths("2024-02-29", "2025-02-28"), false);
  assert.equal(moreThanMonths("2024-02-29", "2025-03-01"), true);
  assert.equal(indianFy("2026-03-31"), "FY2025-26");
  assert.equal(indianFy("2026-04-01"), "FY2026-27");
});

test("FIFO lots: realised gain on a partial sale, fees in the cost, short and long term, FX at the trade dates", () => {
  const txs = [
    { date: "2024-01-05", type: "buy", ref: "A", qty: 10, price: 100, fees: 10 }, // cost 1010
    { date: "2025-06-01", type: "buy", ref: "A", qty: 10, price: 150 },            // cost 1500
    { date: "2025-07-01", type: "sell", ref: "A", qty: 15, price: 200, fees: 15 }, // proceeds 2985
  ];
  const fxAt = (ccy, d) => (ccy === "USD" ? (d < "2025-01-01" ? 80 : 85) : 1);
  const L = runLedger(txs, { ccyOf: () => "USD", fxAt });
  const p = L.positions.get("A");
  assert.equal(p.qty, 5);
  assert.ok(near(p.costLocal, 750));
  assert.equal(L.realised.length, 2);
  const [first, second] = L.realised;
  assert.equal(first.qty, 10); assert.equal(first.longTerm, true);
  assert.ok(near(first.proceedsLocal, 2985 * 10 / 15)); assert.ok(near(first.gainLocal, 1990 - 1010));
  assert.ok(near(first.costBase, 1010 * 80)); assert.ok(near(first.proceedsBase, 1990 * 85));
  assert.equal(second.qty, 5); assert.equal(second.longTerm, false);
  assert.ok(near(second.gainLocal, 995 - 750));
  assert.ok(near(p.realisedLocal, 980 + 245));
});

test("a split multiplies the shares and keeps the cost; selling more than held is ignored with a warning", () => {
  const L = runLedger([
    { date: "2026-01-02", type: "buy", ref: "A", qty: 10, price: 100 },
    { date: "2026-02-02", type: "split", ref: "A", ratio: 2 },
    { date: "2026-03-02", type: "sell", ref: "A", qty: 25, price: 60 },
  ]);
  const p = L.positions.get("A");
  assert.equal(p.qty, 0);
  assert.equal(L.realised.reduce((a, r) => a + r.qty, 0), 20);
  assert.ok(near(p.realisedLocal, 20 * 60 - 1000));
  assert.ok(L.warnings.some((w) => /only 20 were held/.test(w)));
});

test("holdings: value, unrealised, day change, weights, totals and the cash balance", () => {
  const txs = [
    { date: "2026-01-02", type: "cash_in", amount: 5000 },
    { date: "2026-01-02", type: "buy", ref: "A", qty: 10, price: 100 },
    { date: "2026-01-02", type: "buy", ref: "B", qty: 5, price: 200 },
    { date: "2026-02-02", type: "div", ref: "A", amount: 20 },
    { date: "2026-02-03", type: "fee", amount: 5 },
  ];
  const L = runLedger(txs);
  const q = { A: { price: 120, prevClose: 110, currency: "INR" }, B: { price: 180, currency: "INR" } };
  const { rows, totals } = holdings(L, { quote: (r) => q[r] });
  const a = rows.find((r) => r.ref === "A"), b = rows.find((r) => r.ref === "B");
  assert.equal(a.mvBase, 1200); assert.equal(a.unrealBase, 200); assert.ok(near(a.unrealPct, 0.2)); assert.equal(a.dayBase, 100);
  assert.equal(b.unrealBase, -100);
  assert.ok(near(a.weight, 1200 / 2100));
  assert.equal(totals.marketValue, 2100);
  assert.equal(totals.cash, 5000 - 2000 + 20 - 5);
  assert.equal(totals.value, 2100 + 3015);
  assert.equal(totals.totalPnl, 100 + 20 - 5);
  assert.deepEqual(holdings(runLedger([{ date: "2026-01-02", type: "buy", ref: "Z", qty: 1, price: 5 }])).totals.missingPrice, ["Z"]);
});

test("time-weighted return ignores the size of money put in; XIRR weights it", () => {
  const series = new Map([["A", { currency: "INR", time: ["2026-01-02", "2026-01-05", "2026-01-06"], close: [100, 110, 121] }]]);
  const txs = [
    { date: "2026-01-02", type: "buy", ref: "A", qty: 10, price: 100 },
    { date: "2026-01-05", type: "buy", ref: "A", qty: 90, price: 110 }, // a big top-up after the first +10%
  ];
  const h = valueHistory(txs, series);
  assert.deepEqual(h.dates, ["2026-01-02", "2026-01-05", "2026-01-06"]);
  assert.ok(near(h.ret[0], 0)); assert.ok(near(h.ret[1], 0.1)); assert.ok(near(h.ret[2], 0.1));
  assert.ok(near(h.twr.at(-1), 1.21));
  assert.equal(h.value.at(-1), 100 * 121);
  assert.equal(h.netIn.at(-1), 1000 + 9900);
  const flows = flowsFromHistory(h);
  assert.deepEqual(flows.map((f) => f.amount), [-1000, -9900, 12100]);
  // a sale takes money out; the day's return is still the price move
  const h2 = valueHistory([...txs, { date: "2026-01-06", type: "sell", ref: "A", qty: 100, price: 121 }], series);
  assert.equal(h2.value.at(-1), 0); assert.ok(near(h2.ret.at(-1), 0.1)); assert.ok(near(h2.twr.at(-1), 1.21));
});

test("a dividend paid out counts as return; a fee as a cost (holdings-only mode)", () => {
  const series = new Map([["A", { currency: "INR", time: ["2026-01-02", "2026-01-05"], close: [100, 100] }]]);
  const h = valueHistory([{ date: "2026-01-02", type: "buy", ref: "A", qty: 10, price: 100 }, { date: "2026-01-05", type: "div", ref: "A", amount: 50 }], series);
  assert.ok(near(h.ret[1], 0.05));
  const h2 = valueHistory([{ date: "2026-01-02", type: "buy", ref: "A", qty: 10, price: 100 }, { date: "2026-01-05", type: "fee", amount: 10 }], series);
  assert.ok(near(h2.ret[1], -0.01));
});

test("XIRR", () => {
  assert.ok(near(xirr([{ date: "2025-01-01", amount: -1000 }, { date: "2026-01-01", amount: 1100 }]), 0.1, 1e-7));
  assert.equal(xirr([{ date: "2025-01-01", amount: -1000 }]), null);
  const r = xirr([{ date: "2025-01-01", amount: -1000 }, { date: "2025-07-02", amount: -1000 }, { date: "2026-01-01", amount: 2300 }]);
  assert.ok(r > 0.15 && r < 0.25, String(r));
});

test("period returns, annualising and the monthly table", () => {
  const dates = ["2025-12-31", "2026-01-15", "2026-01-30", "2026-02-27"], idx = [1, 1.05, 1.1, 1.21];
  assert.ok(near(periodReturn(dates, idx, "2026-01-30"), 0.1));
  assert.equal(periodReturn(dates, idx, "2025-01-01"), null);
  assert.equal(annualise(0.1, "2026-01-01", "2026-06-01"), null);
  assert.ok(near(annualise(0.21, "2024-01-01", "2026-01-01"), 1.21 ** (365.25 / 731) - 1));
  const t = monthlyTable(dates, idx);
  assert.equal(t[0].year, 2026); assert.ok(near(t[0].months[0], 0.1)); assert.ok(near(t[0].months[1], 0.1)); assert.ok(near(t[0].total, 0.21));
  assert.equal(t[1].year, 2025); assert.ok(near(t[1].months[11], 0));
});

test("risk: volatility, drawdown, beta and correlation against a benchmark", () => {
  const r = Array.from({ length: 100 }, (_, i) => (i % 2 ? 0.01 : -0.008));
  const s = riskStats(r, { bench: r.map((x) => x / 2) });
  assert.ok(near(s.beta, 2, 1e-9)); assert.ok(near(s.correlation, 1, 1e-9));
  assert.ok(s.vol > 0.1 && s.vol < 0.2);
  assert.ok(s.maxDrawdown < 0 && s.maxDrawdown > -0.01);
  assert.equal(riskStats([0.01, 0.02]), null);
  const g = gridReturns(["a", "b", "c"], { time: ["a", "c"], close: [100, 110] });
  assert.deepEqual(g, [null, 0, 0.10000000000000009]);
  assert.ok(near(correlation(r, r.map((x) => -x)), -1));
});

test("concentration, allocation and rebalancing (full and new money only)", () => {
  const c = concentration([0.5, 0.3, 0.2]);
  assert.ok(near(c.hhi, 0.38)); assert.ok(near(c.effective, 1 / 0.38)); assert.equal(c.top1, 0.5);
  const al = allocation([{ open: true, mvBase: 60, sector: "IT" }, { open: true, mvBase: 40, sector: "Banks" }, { open: false, mvBase: 0, sector: "X" }], (r) => r.sector);
  assert.deepEqual(al.map((x) => [x.key, x.weight]), [["IT", 0.6], ["Banks", 0.4]]);
  const rows = [{ ref: "A", mvBase: 7000, pxBase: 100 }, { ref: "B", mvBase: 3000, pxBase: 50 }];
  const full = rebalance(rows, { A: 50, B: 50 });
  assert.equal(full.lines.find((l) => l.ref === "A").shares, -20);
  assert.equal(full.lines.find((l) => l.ref === "B").shares, 40);
  const add = rebalance(rows, { A: 50, B: 50 }, { cash: 1000, mode: "buyOnly" });
  assert.equal(add.lines.find((l) => l.ref === "A").shares, 0);
  assert.equal(add.lines.find((l) => l.ref === "B").shares, 20);
  assert.equal(add.cashLeft, 0);
  assert.match(rebalance(rows, {}).note, /target/);
});

test("realised gains by India financial year and term; dividend income", () => {
  const rs = [{ sellDate: "2026-03-31", gainBase: 10, proceedsBase: 100, costBase: 90, longTerm: true }, { sellDate: "2026-04-01", gainBase: -5, proceedsBase: 50, costBase: 55, longTerm: false }];
  const t = realisedByPeriod(rs);
  assert.deepEqual(t.map((x) => [x.period, x.short, x.long]), [["FY2026-27", -5, 0], ["FY2025-26", 0, 10]]);
  const inc = incomeTable([{ date: "2026-02-10", type: "div", ref: "A", amount: 10 }, { date: "2025-01-10", type: "div", ref: "A", amount: 7 }], { today: "2026-06-01" });
  assert.equal(inc.ttm, 10); assert.equal(inc.years[0].year, 2026); assert.equal(inc.years[0].months[1], 10);
});

test("dates as brokers write them", () => {
  assert.equal(parseDate("2026-11-29"), "2026-11-29");
  assert.equal(parseDate("2026-11-29T09:15:00"), "2026-11-29");
  assert.equal(parseDate("03/04/2026"), "2026-04-03");
  assert.equal(parseDate("03/04/2026", { dayFirst: false }), "2026-03-04");
  assert.equal(parseDate("11/29/2026"), "2026-11-29");
  assert.equal(parseDate("29-Nov-2026"), "2026-11-29");
  assert.equal(parseDate("Nov 29, 2026"), "2026-11-29");
  assert.equal(parseDate("31/02/2026"), null);
  assert.equal(parseDate(""), null);
});

test("Zerodha tradebook import merges fills; unknown symbols are listed", () => {
  const csv = [
    "symbol,isin,trade_date,exchange,segment,series,trade_type,auction,quantity,price,trade_id,order_id,order_execution_time",
    "TCS,INE467B01029,2026-01-05,NSE,EQ,EQ,buy,false,5,3500,1,1,2026-01-05T10:00:00",
    "TCS,INE467B01029,2026-01-05,NSE,EQ,EQ,buy,false,5,3510,2,1,2026-01-05T10:00:05",
    "INFY,INE009A01021,2026-01-06,NSE,EQ,EQ,sell,false,2,1500,3,2,2026-01-06T11:00:00",
    "NIFTY26JANFUT,,2026-01-06,NFO,FO,,buy,false,75,24000,4,3,2026-01-06T11:00:00",
  ].join("\n");
  const known = { TCS: "s:tcs", INFY: "s:infy" };
  const r = parseTradesCsv(csv, ({ symbol }) => known[symbol]);
  assert.equal(r.format, "zerodha");
  assert.deepEqual(r.txs, [
    { date: "2026-01-05", type: "buy", ref: "s:tcs", qty: 10, price: 3505, fees: 0, note: "" },
    { date: "2026-01-06", type: "sell", ref: "s:infy", qty: 2, price: 1500, fees: 0, note: "" },
  ]);
  assert.deepEqual(r.missing, ["NIFTY26JANFUT"]);
});

test("generic broker CSV with Indian dates, charges, dividends and splits", () => {
  const csv = "Date;Symbol;Action;Qty;Rate;Brokerage;Amount;Ratio\n05/01/2026;RELIANCE;BUY;10;\"1,300\";20;;\n10/02/2026;RELIANCE;Dividend;;;;55;\n10/03/2026;RELIANCE;Bonus;;;;;2\n12/03/2026;RELIANCE;Sold;5;700;10;;";
  const r = parseTradesCsv(csv, () => "s:rel");
  assert.equal(r.format, "generic");
  assert.deepEqual(r.txs.map((t) => [t.date, t.type]), [["2026-01-05", "buy"], ["2026-02-10", "div"], ["2026-03-10", "split"], ["2026-03-12", "sell"]]);
  assert.equal(r.txs[0].price, 1300); assert.equal(r.txs[0].fees, 20);
  assert.equal(r.txs[1].amount, 55); assert.equal(r.txs[2].ratio, 2);
  assert.match(parseTradesCsv("x\n1", () => null).errors[0], /date and symbol/);
});

test("a desk trade file with no date column and Amount = shares takes its date from the caller", () => {
  const csv = "Symbol,ISIN,Buy/Sell,Amount,Rate\nAARTIPHARM,INE0LRU01027,Buy,940,1038.7927\nMETA       ,INE958L01034,Buy,27600,9.6897\n";
  const known = { AARTIPHARM: "s:a", META: "s:m" };
  const r = parseTradesCsv(csv, ({ symbol }) => known[symbol], { defaultDate: "2026-11-30" });
  assert.equal(r.txs.length, 2);
  assert.deepEqual(r.txs.map((t) => [t.date, t.type, t.ref, t.qty, t.price]), [["2026-11-30", "buy", "s:a", 940, 1038.7927], ["2026-11-30", "buy", "s:m", 27600, 9.6897]]);
  const none = parseTradesCsv(csv, ({ symbol }) => known[symbol]);
  assert.equal(none.txs.length, 0);
  assert.match(none.errors[0], /no date column/);
  const exec = parseTradesCsv("Symbol,ISIN,Buy/Sell,Executed Qty,Rate\nSSWL,INE802C01033,Buy,500,483.8370\n", () => "s:w", { defaultDate: "2026-11-27" });
  assert.equal(exec.txs[0].qty, 500);
});

test("the IMB v7 preset: two files, 24 buys each, dated from the file names", async () => {
  const { IMB_V7_FILES } = await import("../src/lib/imbV7.js");
  const rs = IMB_V7_FILES.map((f) => parseTradesCsv(f.csv, ({ isin }) => `s:${isin}`, { defaultDate: f.date }));
  assert.deepEqual(rs.map((r) => r.txs.length), [24, 24]);
  assert.deepEqual(rs.map((r) => r.txs[0].date), ["2026-11-27", "2026-11-30"]);
  assert.ok(rs.every((r) => r.txs.every((t) => t.type === "buy" && t.qty > 0 && t.price > 0)));
  assert.equal(rs.flatMap((r) => r.txs).reduce((a, t) => a + (t.ref === "s:INE958L01034" ? t.qty : 0), 0), 49100);
});

test("IB-style file: 'Buy Price' is the price, day-first dates; a file without a price column is refused", async () => {
  const { parseTradesCsv } = await import("../engine/portfolio.js");
  const csv = "Trade Date,Symbol,Name,Exchange,Type,Quantity,Buy Price\n25-11-2026,EWY,iShares MSCI South Korea Capped,NYSE,BUY,20.807,122.47\n24-11-2026,QQQ,Invesco QQQ Trust,NASDAQ,BUY,13.4991,640.7\n";
  const r = parseTradesCsv(csv, ({ symbol }) => `s:${symbol}`);
  assert.equal(r.txs.length, 2);
  assert.deepEqual(r.txs.map((t) => [t.date, t.ref, t.qty, t.price]), [["2026-11-24", "s:QQQ", 13.4991, 640.7], ["2026-11-25", "s:EWY", 20.807, 122.47]]);
  const bad = parseTradesCsv("Date,Symbol,Type,Quantity,Cost basis\n2026-11-25,EWY,BUY,20,1\n", ({ symbol }) => `s:${symbol}`);
  assert.equal(bad.txs.length, 0);
  assert.match(bad.errors[0], /price column/);
});

import { rollingReturns, historyNeeded } from "../engine/portfolio.js";
test("rolling returns: annualised over each n-year span, with summary and benchmark beat rate", () => {
  const dates = [], idx = [], bench = [];
  for (let y = 2014; y <= 2026; y++) { dates.push(`${y}-06-30`); idx.push(1.1 ** (y - 2014)); bench.push(1.05 ** (y - 2014)); }
  const r = rollingReturns(dates, idx, 3, { windowYears: 10, bench });
  assert.ok(r.points.length > 0);
  for (const p of r.points) assert.ok(Math.abs(p.value - 0.1) < 1e-9);
  assert.equal(r.summary.positive, 1);
  assert.equal(r.summary.beat, 1);
  assert.equal(r.points[0].date >= "2017-06-30", true);
  assert.deepEqual(historyNeeded(["a", "b", "c"]), { have: 2, need: 20, more: 18 });
});

test("Today: a lot bought on the price's session moves from its buy price, an old lot from the previous close, a lot sold that day is counted", () => {
  const txs = [
    { id: "1", type: "buy", date: "2026-12-01", ref: "s:a", qty: 10, price: 100, fees: 0 },
    { id: "2", type: "buy", date: "2026-12-15", ref: "s:a", qty: 10, price: 108, fees: 0 },   // bought today at 108
    { id: "3", type: "buy", date: "2026-12-01", ref: "s:b", qty: 5, price: 50, fees: 0 },
    { id: "4", type: "sell", date: "2026-12-15", ref: "s:b", qty: 5, price: 55, fees: 0 },    // sold today at 55, yesterday's close 50
    { id: "5", type: "buy", date: "2026-12-15", ref: "s:c", qty: 4, price: 20, fees: 0 },
    { id: "6", type: "sell", date: "2026-12-15", ref: "s:c", qty: 4, price: 21, fees: 0 },    // bought and sold today
  ];
  const ledger = runLedger(txs);
  const q = { "s:a": { price: 110, prevClose: 104, currency: "USD", date: "2026-12-15" }, "s:b": { price: 56, prevClose: 50, currency: "USD", date: "2026-12-15" }, "s:c": { price: 22, prevClose: 19, currency: "USD", date: "2026-12-15" } };
  const { rows, totals } = holdings(ledger, { quote: (r) => q[r] });
  const a = rows.find((r) => r.ref === "s:a");
  assert.equal(a.dayBase, 10 * (110 - 104) + 10 * (110 - 108));     // 60 + 20, not 20 x 6
  assert.equal(totals.day, 80);
  assert.equal(totals.dayExited, 5 * (55 - 50) + 4 * (21 - 20));    // 25 + 4
  assert.equal(totals.dayAll, 109);
  assert.equal(totals.priceDateNewest, "2026-12-15");
});

test("prices on different days are reported as stale", () => {
  const ledger = runLedger([{ id: "1", type: "buy", date: "2026-12-01", ref: "s:a", qty: 1, price: 10, fees: 0 }, { id: "2", type: "buy", date: "2026-12-01", ref: "s:b", qty: 1, price: 10, fees: 0 }]);
  const q = { "s:a": { price: 11, prevClose: 10, currency: "USD", date: "2026-12-15" }, "s:b": { price: 11, prevClose: 10, currency: "USD", date: "2026-12-14" } };
  const { totals } = holdings(ledger, { quote: (r) => q[r] });
  assert.deepEqual(totals.stale, ["s:b"]);
  assert.equal(totals.priceDateOldest, "2026-12-14");
});

test("IB Flex layout: negative commission is a cost, an option is a holding of its own, FX rows are left out", async () => {
  const { parseTradesCsv } = await import("../engine/portfolio.js");
  const csv = [
    "ClientAccountID,AssetClass,Symbol,ISIN,TradeDate,Buy/Sell,Quantity,Price,Commission",
    "U1,STK,BABA,US01609W1027,2024-09-30,BUY,5,111.35,-1.0003",
    "U1,STK,BABA,US01609W1027,2024-09-30,BUY,5,111.35,-1.0003",
    "U1,OPT,TSLA  250620C00280000,,2024-10-11,BUY,1,21.8,-1.043",
    "U1,CASH,HKD.USD,,2024-10-11,SELL,-1000,0.128,0",
  ].join("\n");
  const r = parseTradesCsv(csv, ({ symbol }) => "s:" + symbol, { dayFirst: false });
  assert.equal(r.txs.length, 2);
  assert.equal(r.txs[0].qty, 10);
  assert.equal(r.txs[0].fees, 2.0006);
  assert.deepEqual([r.txs[1].ref, r.txs[1].qty, r.txs[1].price], ["o:USD|OPT|TSLA|2025-06-20|C|280|100", 1, 2180]);
  assert.deepEqual([r.skippedOther, r.conversions], [0, 1]);
});

test("IB Trade Confirmation Flex: title line above the header, 20241001;093629 dates, order lines not double counted", async () => {
  const { parseTradesCsv } = await import("../engine/portfolio.js");
  const csv = [
    '"BOF","U0000001","Trade Confirmation Flex","1","20241001","20241001;120000"',
    '"ClientAccountID","AssetClass","Symbol","ISIN","DateTime","TradeDate","Buy/Sell","Quantity","Price","Commission","LevelOfDetail"',
    '"U0000001","STK","BABA","US01609W1027","20241001;093629","20240930","BUY","5","111.35","-1.0003","EXECUTION"',
    '"U0000001","STK","BABA","US01609W1027","20241001;093629","20240930","BUY","5","111.35","-1.0003","ORDER"',
    '"EOF","1"',
  ].join("\n");
  const r = parseTradesCsv(csv, ({ symbol }) => "s:" + symbol, { dayFirst: true });
  assert.equal(r.errors.length, 0);
  assert.equal(r.txs.length, 1);
  assert.equal(r.txs[0].date, "2024-09-30");
  assert.equal(r.txs[0].qty, 5);
  assert.equal(r.txs[0].fees, 1.0003);
});

// ---- Cash account (18 Dec 2026): buys take cash out, sales put it back, overdraft allowed, TWRR on equity ----
const S = (px) => new Map([["A", { time: px.map((x) => x[0]), close: px.map((x) => x[1]), currency: "INR" }]]);
test("cash account: deposit, buy and sell move cash; a buy beyond the cash is an overdraft", () => {
  const txs = [
    { date: "2026-01-01", type: "cash_in", amount: 1000 },
    { date: "2026-01-02", type: "buy", ref: "A", qty: 20, price: 100 },     // 2000 out of cash: -1000
    { date: "2026-01-05", type: "sell", ref: "A", qty: 10, price: 110 },    // +1100: 100
  ];
  const led = runLedger(txs, { cashAccount: true });
  const h = holdings(led, { quote: () => ({ price: 110, currency: "INR" }) });
  assert.ok(near(h.totals.cash, 100));
  const led2 = runLedger(txs.slice(0, 2), { cashAccount: true });
  assert.ok(near(holdings(led2, { quote: () => ({ price: 100 }) }).totals.cash, -1000));
});

test("cash account without any deposit: cash is shown (negative) even when no cash in / out exists", () => {
  const led = runLedger([{ date: "2026-01-02", type: "buy", ref: "A", qty: 1, price: 50 }], { cashAccount: true });
  assert.equal(led.cashMode, true);
  assert.ok(near(holdings(led, { quote: () => ({ price: 50 }) }).totals.cash, -50));
  assert.equal(runLedger([{ date: "2026-01-02", type: "buy", ref: "A", qty: 1, price: 50 }]).cashMode, false);
});

test("TWRR: a deposit or withdrawal is not performance, buys / sells are not flows", () => {
  const px = S([["2026-01-01", 100], ["2026-01-02", 100], ["2026-01-03", 110], ["2026-01-04", 110], ["2026-01-05", 110]]);
  const txs = [
    { date: "2026-01-01", type: "cash_in", amount: 1000 },
    { date: "2026-01-02", type: "buy", ref: "A", qty: 10, price: 100 },   // 1000: cash 0, holdings 1000
    { date: "2026-01-03", type: "cash_in", amount: 1000 },                // deposit on the +10% day, at the close
    { date: "2026-01-04", type: "sell", ref: "A", qty: 10, price: 110 },  // sale: cash only
    { date: "2026-01-05", type: "cash_out", amount: 500 },
  ];
  const h = valueHistory(txs, px, { cashAccount: true });
  const last = h.twr[h.twr.length - 1];
  assert.ok(near(last, 1.1, 1e-9), `twr ${last}`);                       // +10% on the first 1000, nothing else
  assert.deepEqual(h.undefinedDays, []);
});

test("TWRR with overdraft: return is on equity (holdings + negative cash), closed positions keep their result", () => {
  const px = S([["2026-01-01", 100], ["2026-01-02", 100], ["2026-01-03", 120], ["2026-01-04", 120]]);
  const txs = [
    { date: "2026-01-01", type: "cash_in", amount: 1000 },
    { date: "2026-01-02", type: "buy", ref: "A", qty: 20, price: 100 },   // 2000: cash -1000, equity 1000
    { date: "2026-01-03", type: "sell", ref: "A", qty: 20, price: 120 },  // closed: cash 1400, equity 1400
  ];
  const h = valueHistory(txs, px, { cashAccount: true });
  assert.ok(near(h.value[h.value.length - 1], 1400));
  assert.ok(near(h.twr[h.twr.length - 1], 1.4, 1e-9));                   // 20 shares x +20 on 1000 of equity = +40%
  assert.ok(near(h.cash[h.cash.length - 1], 1400));
});

test("TWRR with no equity at all (only an overdraft) is left flat and reported, never NaN", () => {
  const px = S([["2026-01-02", 100], ["2026-01-03", 110]]);
  const h = valueHistory([{ date: "2026-01-02", type: "buy", ref: "A", qty: 10, price: 100 }], px, { cashAccount: true });
  assert.ok(h.twr.every(Number.isFinite));
  assert.ok(h.undefinedDays.length >= 1);
});

test("import: a symbol that is not in the database is reported and the other rows still import", () => {
  const csv = "Date,Symbol,Type,Quantity,Price\n2026-01-02,AAA,buy,10,100\n2026-01-02,ZZZNOTHERE,buy,5,50\n2026-01-03,AAA,sell,5,110\n";
  const r = parseTradesCsv(csv, (x) => (x.symbol === "AAA" ? "s:1" : null));
  assert.equal(r.txs.length, 2);
  assert.ok(r.missing.includes("ZZZNOTHERE"));
});

// ---- Falcon 45c: price effect vs currency effect, and the transaction-currency view
import { currencySplit } from "../engine/currencyView.js";
test("currency split: price + FX equals the unrealised profit in the base currency", () => {
  // US stock bought at 100 x 10 when 1 USD = 80 INR, now 120 and 1 USD = 90 INR
  const led = runLedger([{ type: "buy", ref: "s:US", date: "2026-01-02", qty: 10, price: 100, fees: 0 }], { ccyOf: () => "USD", fxAt: () => 80 });
  const h = holdings(led, { quote: () => ({ price: 120, currency: "USD" }), fxNow: () => 90 });
  const s = currencySplit(h.rows);
  const r = s.holdings[0];
  assert.equal(r.pnlLocal, 200);                    // +20% in dollars
  assert.ok(Math.abs(r.localPct - 0.2) < 1e-12);
  assert.equal(r.unrealBase, 10 * 120 * 90 - 10 * 100 * 80);   // 28,000 rupees
  assert.equal(r.priceBase, 200 * 90);              // 18,000: the share's move at today's rate
  assert.equal(r.fxBase, 1000 * 10);                // 10,000: the dollar rising from 80 to 90 on the money put in
  assert.ok(Math.abs(s.total.priceBase + s.total.fxBase - r.unrealBase) < 1e-9);
  assert.ok(Math.abs(r.fxPct - (90 / 80 - 1)) < 1e-12);       // the currency's own move
  assert.ok(Math.abs((1 + r.localPct) * (1 + r.fxPct) - (1 + r.basePct)) < 1e-12);
  assert.equal(s.byCurrency.length, 1);
  assert.equal(s.byCurrency[0].currency, "USD");
  assert.equal(s.byCurrency[0].pnlLocal, 200);       // transaction-currency view: no conversion
});
test("currency split: a base-currency holding has no FX effect, closed positions are left out", () => {
  const led = runLedger([
    { type: "buy", ref: "s:IN", date: "2026-01-02", qty: 5, price: 100, fees: 0 },
    { type: "buy", ref: "s:X", date: "2026-01-02", qty: 1, price: 10, fees: 0 }, { type: "sell", ref: "s:X", date: "2026-02-02", qty: 1, price: 12, fees: 0 },
  ], { ccyOf: () => "INR", fxAt: () => 1 });
  const s = currencySplit(holdings(led, { quote: () => ({ price: 110, currency: "INR" }), fxNow: () => 1 }).rows);
  assert.equal(s.holdings.length, 1);
  assert.equal(s.total.fxBase, 0);
  assert.equal(s.total.priceBase, 50);
});

test("cash is a line of the holdings and every weight is a share of the whole", async () => {
  const { withCash } = await import("../engine/portfolio.js"), rows = [{ ref: "a", open: true, mvBase: 600 }, { ref: "b", open: true, mvBase: 200 }, { ref: "c", open: false, mvBase: null }];
  const w = withCash(rows, 200); assert.deepEqual(w.map((r) => r.weight), [0.6, 0.2, null, 0.2]); assert.equal(w[3].isCash, true);
  assert.equal(withCash(rows, null), rows); assert.deepEqual(withCash(rows, -400).map((r) => r.weight), [1.5, 0.5, null, -1]); assert.equal(withCash(rows, -900)[0].weight, null);
});

test("a holding bought before a split is worth what was paid for it, not a third of it", async () => {
  const { valueHistory, splitScale } = await import("../engine/portfolio.js");
  assert.equal(splitScale(166.25, 55.28), 3); assert.equal(splitScale(27.4, 83.73), 1 / 3); assert.equal(splitScale(78.07, 106.97), 1); assert.equal(splitScale(5.4, 540), 1); assert.equal(splitScale(103, 100), 1); assert.equal(splitScale(41.93, 30.16), 1);
  // DXJ, 3-for-1 on 20 Nov 2026: the stored closes are on today's basis throughout
  const time = ["2026-02-18", "2026-02-19", "2026-11-19", "2026-11-20", "2026-11-23"], close = [55, 56, 60, 61, 62], s = new Map([["s:DXJ", { time, close, currency: "USD" }]]);
  const buy = { type: "buy", ref: "s:DXJ", date: "2026-02-18", qty: 12, price: 165 }, split = { type: "split", ref: "s:DXJ", date: "2026-11-20", ratio: 3 };
  assert.deepEqual(valueHistory([buy, split], s).value, close.map((c) => 36 * c));
  // sold before the split, so nobody enters one: the days it was held are still right
  const sold = valueHistory([buy, { type: "sell", ref: "s:DXJ", date: "2026-11-19", qty: 12, price: 180 }], s);
  assert.equal(sold.value[0], 36 * 55); assert.ok(Math.abs(sold.ret[0]) < 1e-9); assert.equal(sold.value.at(-1), 0); assert.ok(Math.abs(sold.ret[2] - (180 * 12) / (36 * 56) + 1) < 1e-9);
  // a series that was never adjusted: the split entry does the work
  const raw = new Map([["s:DXJ", { time, close: [165, 168, 180, 61, 62], currency: "USD" }]]); assert.deepEqual(valueHistory([buy, split], raw).value, [12 * 165, 12 * 168, 12 * 180, 36 * 61, 36 * 62]);
  // more bought after it
  assert.equal(valueHistory([buy, split, { type: "buy", ref: "s:DXJ", date: "2026-11-23", qty: 4, price: 62 }], s).value.at(-1), 40 * 62);
});

test("the desk's order list: a blank first line, 'No. of Shares', 'CMP (₹)' as the price, '-' for a missing ISIN, the date from the file name (30 Dec 2026)", () => {
  const csv = ",,,,,,\nAction,Symbol,Name,ISIN,No. of Shares,CMP (₹),Trade Value (₹)\nSELL,CYIENT,CYIENT,-,290,1410.4,409016\nBUY,ABB,ABB India Limited,INE117A01022,38,7633,290054";
  const r = parseTradesCsv(csv, ({ symbol }) => `s:${symbol}`, { defaultDate: "2026-12-30" });
  assert.deepEqual(r.txs.map((t) => [t.date, t.type, t.ref, t.qty, t.price]), [["2026-12-30", "sell", "s:CYIENT", 290, 1410.4], ["2026-12-30", "buy", "s:ABB", 38, 7633]]);
  assert.match(r.errors[0], /CMP/);
  // a real price column wins over the market price, and a list without buy / sell is not a trade file
  assert.equal(parseTradesCsv("Date,Symbol,Action,Qty,CMP,Price (₹)\n2026-12-30,ABB,BUY,1,99,50", () => "s:x").txs[0].price, 50);
  assert.equal(parseTradesCsv("Date,Symbol,Qty,CMP\n2026-12-30,ABB,1,99", () => "s:x").txs.length, 0);
});

test("XIRR since inception: for the whole time beside the TWR; a yearly rate only after a year (Shankar Sir, 2 Jan 2027)", () => {
  const h = (dates, extIn, value) => ({ dates, extIn, extOut: dates.map(() => 0), value });
  const a = xirrSinceInception(h(["2026-11-27", "2026-12-27"], [100, 0], [100, 108])); // one deposit: the same as the plain return
  assert.ok(near(a.period, 0.08, 1e-6)); assert.equal(a.yearly, null); assert.equal(a.days, 30);
  const b = xirrSinceInception(h(["2026-11-27", "2026-12-17", "2026-12-27"], [100, 900, 0], [100, 1010, 1010])); // +10%, then ten times the money goes in and earns nothing
  assert.ok(b.period > 0.01 && b.period < 0.04);
  const c = xirrSinceInception(h(["2024-01-01", "2026-01-01"], [100, 0], [100, 121]));
  assert.ok(near(c.period, 0.21, 1e-6) && near(c.yearly, 0.1, 1e-3)); assert.equal(xirrSinceInception(h([], [], [])), null);
});
