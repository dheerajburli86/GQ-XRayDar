import { test } from "node:test";
import assert from "node:assert/strict";
import { deriveFromQfr, rocketsForGrowth, rocketsForMargin, rocketsForReturn, tordCalc, tordStars, pfrfStars, returnCalc, dropTest, chooseTimeframes, halfStars, boxContents, checkStock, qfrTable, daysBetween, fmtFiled } from "../engine/grir.js";

const COFORGE = {
  isin: "INE591G01025", nse_symbol: "COFORGE", company_name: "Coforge", basis: "consolidated",
  the_ipt: { quarter: "Q4 FY26", period: "Jan-Mar 2026", filed_at: "2026-05-05T16:16:00+05:30", ipt_price: 1168.80, ipt_price_date: "2026-05-05", grade: 5,
    sales_yoy_pct: 31, ebitda_yoy_pct: 66, pat_yoy_pct: 117, ebitda_margin_pct: [19.7, 15.5], pat_margin_pct: [15.0, 9.0],
    rbp_weak: { price: 1280.40, date: "2026-05-06" }, rbp_strong: { price: 1422.80, date: "2026-05-26", psc_session: 15, lead_pts: 12.1 },
    status: "Passed-seasoned", test_stars: { sales_yoy: 1.5, qoq: 0.5, ebitda_m: 1, pat_m: 0.5, pat_gt_sales: 0.5, ipots: 1 } },
  ipots: [{ quarter: "Q1 FY27", filed: "2026-07-28", sales_yoy_pct: 49.9, stars: 1 }, { quarter: "Q2 FY27", filed: "2026-10-23", sales_yoy_pct: 54.8, stars: 1 }],
  pfrf: { score: 88.62, stars: 4, basis: "consolidated" },
  latest_close: { price: 2268.50, date: "2026-12-08" },
};

test("TORD* and returns match the Coforge worked example (spec 5.3)", () => {
  const t = tordCalc(1168.80, 2268.50);
  assert.deepEqual(t, { target_30: 4339.67, achieved_30_pct: 52.3, target_40: 6286.09, achieved_40_pct: 36.1, target_50: 8875.57, achieved_50_pct: 25.6, stars: 1 });
  const r = returnCalc({ iptPrice: 1168.80, iptDate: "2026-05-05", latest: 2268.50, latestDate: "2026-12-08", rbpStrong: { price: 1422.80 } });
  assert.equal(r.return_since_ipt.multiple, 1.94);
  assert.equal(r.return_since_ipt.pct, 94.1);
  assert.equal(r.return_since_ipt.days, 217);
  assert.equal(r.return_since_rbp_strong_pct, 59.4);
  assert.equal(daysBetween("2026-05-05", "2026-12-08"), 217);
});

test("star slabs: TORD* (5.2) and PFRF (6), with the spec's check values", () => {
  assert.deepEqual([19.9, 20, 29.9, 30, 39.9, 40, 49.9, 50, 120].map(tordStars), [5, 4, 4, 3, 3, 2, 2, 1, 1]);
  assert.deepEqual([90.08, 89.54, 84.84, 79.99, 74.99, 90, 85, 80, 75].map(pfrfStars), [5, 4, 3, 2, 1, 5, 4, 3, 2]);
  assert.equal(tordStars(NaN), null);
});

test("drop test: Y kept only with 15+ bars to THE IPT and 3+ yellow lines, else HY (Laurus case: 11 yearly bars)", () => {
  const mk = (from, to) => { const time = [], close = []; for (let y = from; y <= to; y++) for (let m = 1; m <= 12; m++) { time.push(`${y}-${String(m).padStart(2, "0")}-15`); close.push(100 + time.length); } return { time, open: close, high: close, low: close, close }; };
  const laurus = mk(2016, 2026);
  const y = dropTest(laurus, "2026-04-28", "Y");
  assert.equal(y.bars_to_ipt, 11);
  assert.equal(y.keep, false);
  const ch = chooseTimeframes(laurus, "2026-04-28");
  assert.deepEqual(ch.charts, ["W", "M", "Q", "HY"]);
  assert.equal(ch.drop_test.HY.used, true);
  assert.ok(ch.drop_test.HY.bars_to_ipt >= 15);
  const long = mk(2004, 2026);
  const c2 = chooseTimeframes(long, "2026-05-05");
  assert.deepEqual(c2.charts, ["W", "M", "Q", "Y"]);
  assert.equal(c2.drop_test.Y.bars_to_ipt, 23);
  assert.equal(c2.drop_test.Y.yellow_lines, 6);
});

test("box contents follow section 4.4 word for word", () => {
  const calc = { tord: tordCalc(1168.80, 2268.50), returns: returnCalc({ iptPrice: 1168.8, iptDate: "2026-05-05", latest: 2268.5, latestDate: "2026-12-08", rbpStrong: { price: 1422.8 } }), latest: { price: 2268.5, date: "2026-12-08" }, pfrfStars: 4 };
  const b = boxContents(COFORGE, calc, "INR");
  const txt = (line) => line.map((s) => s.t).join("");
  assert.equal(txt(b.tord.lines[0]), "TORD* grade: ★☆☆☆☆ 1/5");
  assert.equal(txt(b.tord.lines[1]), "30% CAGR: ₹4,339.67 | achieved 52.3%");
  assert.equal(txt(b.tord.lines[3]), "50% CAGR: ₹8,875.57 | achieved 25.6%");
  assert.equal(txt(b.iptLabel.lines[0]), "THE IPT: Q4 FY26");
  const [left, right] = b.ipt.columns;
  assert.deepEqual(left.map(txt), ["THE IPT: Q4 FY26 (Jan-Mar 2026)", "Filed 5 May 2026, 16:16 IST", "Sales +31% YoY", "EBITDA +66% YoY", "PAT +117% YoY", "RBP Strong: PSC session 15, lead +12.1", "Status: Passed-seasoned"]);
  assert.deepEqual(right.map(txt), ["IPT grade: ★★★★★ 5/5", "Price at IPT ₹1,168.80 (5 May 2026)", "RBP Weak ₹1,280.40 (6 May)", "RBP Strong ₹1,422.80 (26 May)", "EBITDA margin 19.7% vs 15.5%", "PAT margin 15.0% vs 9.0%"]);
  assert.equal(txt(b.ipt.footer[0]), "Sales YoY 1½★ | QoQ ½★ | EBITDA m 1★ | PAT m ½★ | PAT>Sales ½★ | IPOTS 1★");
  assert.deepEqual(b.ret.columns.map((c) => c.map(txt)), [["Return since RBP Strong", "Return +59.4%"], ["RBP Strong ₹1,422.80 (26 May 2026)", "Latest ₹2,268.50 (8 Dec 2026)"]]);
  assert.deepEqual(b.ipots.map((p) => p.lines.map(txt)), [["IPOTS Q1 FY27 | filed 28 Jul 2026", "Sales +49.9% YoY | 1★"], ["IPOTS Q2 FY27 | filed 23 Oct 2026", "Sales +54.8% YoY | 1★"]]);
  assert.equal(txt(b.pfrf.lines[0]), "PFRF: 88.62 / 100");
  assert.equal(txt(b.pfrf.lines[1]), "★★★★☆ 4/5");
  assert.equal(b.tord.colour, "#C8A2FF");
  assert.equal(b.pfrf.colour, "#FF8C00");
  assert.equal(b.ret.colour, "#1E90FF");
  assert.equal(b.ipt.colour, "#39FF14");
});

test("helpers: half stars, filing time, payload checks, QFR table", () => {
  assert.deepEqual([1.5, 0.5, 1, 2, 0].map(halfStars), ["1½", "½", "1", "2", "0"]);
  assert.equal(fmtFiled("2026-05-05T16:16:00+05:30"), "5 May 2026, 16:16 IST");
  assert.equal(checkStock(COFORGE).ok, true);
  assert.equal(checkStock({ nse_symbol: "X" }).ok, false);
  assert.match(checkStock({ ...COFORGE, pfrf: { score: 88.62, stars: 5 } }).warnings.join(), /differ/);
  const t = qfrTable([{ period: "H2 FY26", sales: 8638.5, ebitda_margin_pct: 18.6 }, { period: "H1 FY27", sales: 11698.5, ebitda_margin_pct: 19.5 }]);
  assert.deepEqual(t.head, ["(₹ crore)", "H2 FY26", "H1 FY27"]);
  assert.deepEqual(t.body[0], ["Sales", "8,638.50", "11,698.50"]);
  assert.deepEqual(t.body[1], ["EBITDA margin %", "18.60%", "19.50%"]);
});

test("renderer: Coforge Weekly layout lands on the measured coordinates (spec 4.3, within the box-text tolerance)", async () => {
  let canvas;
  try { canvas = await import("@napi-rs/canvas"); } catch { return; } // the canvas package is optional in a browser-only checkout
  const { grirSeries, drawGrirChart, GRIR_W, GRIR_H_ANNOTATED } = await import("../engine/grirRender.js");
  const time = [], close = [];
  let p = 20;
  for (let y = 2005; y <= 2026; y++) for (let w = 0; w < 52; w++) { const m = 1 + Math.floor(w / 4.34); const d = 1 + (w % 4) * 7; if (y === 2026 && m === 12 && d > 8) continue; time.push(`${y}-${String(Math.min(12, m)).padStart(2, "0")}-${String(d).padStart(2, "0")}`); p *= 1.003 + 0.01 * Math.sin(time.length / 9); close.push(p); }
  const daily = { time, open: close, high: close, low: close, close };
  const calc = { tord: tordCalc(1168.80, 2268.50), returns: returnCalc({ iptPrice: 1168.8, iptDate: "2026-05-05", latest: 2268.5, latestDate: "2026-12-08", rbpStrong: { price: 1422.8 } }), latest: { price: 2268.5, date: "2026-12-08" }, pfrfStars: 4 };
  const cv = canvas.createCanvas(GRIR_W, GRIR_H_ANNOTATED);
  const out = drawGrirChart(cv.getContext("2d"), grirSeries(daily, "W"), { tf: "W", symbol: "COFORGE", name: "Coforge", annotate: boxContents(COFORGE, calc, "INR"), marks: { iptDate: "2026-05-05", rbpStrongDate: "2026-05-26" } });
  const near = (a, b, tol) => Math.abs(a - b) <= tol;
  assert.deepEqual(out.placed.tord.slice(0, 2), [5, 50]);
  assert.ok(near(out.placed.iptLabel[1], 144, 2), `THE IPT label top ${out.placed.iptLabel[1]}`);
  assert.deepEqual(out.placed.ipt.slice(0, 2), [3, 516]);
  assert.ok(near(out.placed.ret[1], 729, 2) && out.placed.ret[0] === 3, `Return box ${out.placed.ret}`);
  assert.ok(near(out.placed.ipots[0][1], 796, 2), `IPOTS ${out.placed.ipots[0]}`);
  assert.ok(near(out.placed.ipots[1][0] - out.placed.ipots[0][2], 10, 0.5), "IPOTS labels 10 px apart");
  assert.ok(out.placed.pfrf[0] >= out.placed.tord[2], "PFRF box right of the TORD* box");
});

test("rockets: the reference's counts, payload override, and the layout extents (spec 4.3)", async () => {
  assert.deepEqual([31, 66, 117, 49.9, 54.8].map(rocketsForGrowth), [3, 3, 3, 3, 3]);
  assert.equal(rocketsForMargin([19.7, 15.5]), 2);
  assert.equal(rocketsForMargin([15.0, 9.0]), 3);
  assert.equal(rocketsForReturn(59.4), 3);
  assert.equal(rocketsForGrowth(-4), 0);
  const calc = { tord: tordCalc(1168.80, 2268.50), returns: returnCalc({ iptPrice: 1168.8, iptDate: "2026-05-05", latest: 2268.5, latestDate: "2026-12-08", rbpStrong: { price: 1422.8 } }), latest: { price: 2268.5, date: "2026-12-08" }, pfrfStars: 4 };
  const b = boxContents({ ...COFORGE, the_ipt: { ...COFORGE.the_ipt, rockets: { sales: 1 } } }, calc, "INR");
  assert.equal(b.ipt.columns[0][2].find((s) => s.k === "rocket").n, 1);
  assert.equal(b.ret.columns[0][1].find((s) => s.k === "rocket").n, 3);
  let canvas; try { canvas = await import("@napi-rs/canvas"); } catch { return; }
  const { grirSeries, drawGrirChart, GRIR_W, GRIR_H_ANNOTATED } = await import("../engine/grirRender.js");
  const time = [], close = []; let p = 20;
  for (let y = 2005; y <= 2026; y++) for (let w = 0; w < 52; w++) { const m = 1 + Math.floor(w / 4.34); const d = 1 + (w % 4) * 7; if (y === 2026 && m === 12 && d > 8) continue; time.push(`${y}-${String(Math.min(12, m)).padStart(2, "0")}-${String(d).padStart(2, "0")}`); p *= 1.003; close.push(p); }
  const cv = canvas.createCanvas(GRIR_W, GRIR_H_ANNOTATED);
  const fd = new URL("../server/assets/fonts/", import.meta.url).pathname;
  canvas.GlobalFonts.registerFromPath(fd + "asap-condensed-latin-700-normal.woff", "T Asap");
  canvas.GlobalFonts.registerFromPath(fd + "asap-condensed-latin-ext-700-normal.woff", "T Asap");
  canvas.GlobalFonts.registerFromPath(fd + "DejaVuSans-Bold.ttf", "T Star");
  canvas.GlobalFonts.registerFromPath(fd + "DejaVuSansMono-Bold.ttf", "T Mono");
  const out = drawGrirChart(cv.getContext("2d"), grirSeries({ time, open: close, high: close, low: close, close }, "W"), { tf: "W", symbol: "COFORGE", name: "Coforge", fonts: { text: "T Asap", star: "T Star", mono: "T Mono" }, annotate: boxContents(COFORGE, calc, "INR"), marks: { iptDate: "2026-05-05", rbpStrongDate: "2026-05-26" } });
  const near = (a, b, t) => Math.abs(a - b) <= t;
  assert.ok(near(out.placed.tord[3], 138, 2) && near(out.placed.tord[2], 286, 3), `TORD ${out.placed.tord}`);
  assert.ok(near(out.placed.iptLabel[1], 144, 1) && near(out.placed.iptLabel[2], 371, 4), `label ${out.placed.iptLabel}`);
  assert.ok(near(out.placed.ipt[2], 624, 4) && near(out.placed.ipt[3], 722, 3), `IPT box ${out.placed.ipt}`);
  assert.ok(near(out.placed.ret[2], 493, 4), `Return box ${out.placed.ret}`);
});

test("THE IPT box figures are computed from the QFR rows when the payload omits them (never overriding the payload)", () => {
  const rows = [
    { period: "Q1 FY26", sales: 46.5, ebitda: 8.74, ebitda_margin_pct: 18.8, pat: 6.16, pat_margin_pct: 13.25 },
    { period: "Q1 FY27", sales: 59.17, ebitda: 12.5, ebitda_margin_pct: 21.13, pat: 9.46, pat_margin_pct: 15.99 },
    { period: "Q2 FY27", sales: 70, ebitda: 13, pat: 10 }, { period: "Q2 FY26", sales: 54.35, ebitda: 9.33, pat: 6.86 },
  ];
  const d = deriveFromQfr({ the_ipt: { quarter: "Q1 FY27" } }, rows);
  assert.equal(d.the_ipt.sales_yoy_pct, 27.2);
  assert.equal(d.the_ipt.ebitda_yoy_pct, 43);
  assert.deepEqual(d.the_ipt.ebitda_margin_pct, [21.1, 18.8]);
  assert.deepEqual(d.ipots.map((p) => [p.quarter, p.sales_yoy_pct]), [["Q2 FY27", 28.8]]);
  const keep = deriveFromQfr({ the_ipt: { quarter: "Q1 FY27", sales_yoy_pct: 99 }, ipots: [{ quarter: "Q2 FY27" }] }, rows);
  assert.equal(keep.the_ipt.sales_yoy_pct, undefined);
  assert.equal(keep.ipots, null);
  assert.deepEqual(deriveFromQfr({ the_ipt: { quarter: "Q4 FY26" } }, rows).used, ["ipots"]);
});

test("a payload with only the IPT quarter and price still gets rockets, from the QFR rows (Titan Biotech case)", () => {
  const rows = [["Q1 FY26", 46.5, 8.74, 18.8, 6.16, 13.25], ["Q4 FY26", 48.83, 9.71, 19.89, 6.56, 13.43], ["Q1 FY27", 59.17, 12.5, 21.13, 9.46, 15.99]]
    .map(([period, sales, ebitda, ebitda_margin_pct, pat, pat_margin_pct]) => ({ period, sales, ebitda, ebitda_margin_pct, pat, pat_margin_pct }));
  const s = { the_ipt: { quarter: "Q1 FY27", ipt_price: 345.6, ipt_price_date: "2026-12-01" } };
  const d = deriveFromQfr(s, rows);
  const calc = { tord: tordCalc(345.6, 568.89), returns: returnCalc({ iptPrice: 345.6, iptDate: "2026-12-01", latest: 568.89, latestDate: "2026-12-17" }), latest: { price: 568.89, date: "2026-12-17" } };
  const b = boxContents({ ...s, the_ipt: { ...s.the_ipt, ...d.the_ipt }, ipots: d.ipots || [] }, calc, "INR");
  const rockets = b.ipt.columns.flat().flat().filter((x) => x.k === "rocket").map((x) => x.n);
  assert.deepEqual(rockets, [3, 3, 3, 2, 2]);
});
