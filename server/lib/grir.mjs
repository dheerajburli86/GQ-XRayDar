// GRIR export: renders GRIR pages (W annotated, M, Q, Y or HY clean) from the price history and the payload, and packs
// them as PNGs in a ZIP or as a PDF of 1-page GRIR sheets. Spec: "GQ XRayDar: Native GRIR Automation" (13 Dec 2026).
// Fundamentals (THE IPT, IPOTS, PFRF, QFR) come in the payload (phase 1); a missing QFR table is assembled by the
// FundamentalDataProvider below (CMIE Prowess today, standalone -> "SA"; GQuants' own source plugs in here later).
import path from "node:path";
import { fileURLToPath } from "node:url";
import fs from "node:fs";
import { createCanvas, GlobalFonts } from "@napi-rs/canvas";
import JSZip from "jszip";
import { jsPDF } from "jspdf";
import { chooseTimeframes, deriveFromQfr, tordCalc, returnCalc, pfrfStars, boxContents, checkStock, qfrTable, stockResult, GRIR_VERSION } from "../../engine/grir.js";
import { grirSeries, drawGrirChart, drawIptPanel, GRIR_W, GRIR_H_ANNOTATED, GRIR_H_CLEAN, GRIR_H_RSC } from "../../engine/grirRender.js";
import { qfrFromProwess } from "../../engine/prowessFinancials.js";
import { investorSheet } from "../../engine/grirSheet.js";
import { HttpError } from "./http.mjs";

const FONT_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "assets", "fonts");
export const GRIR_FONTS = { text: "GRIR Asap", star: "GRIR Star", mono: "GRIR Mono" };
let fontsReady = false;
function registerFonts() {
  if (fontsReady) return;
  GlobalFonts.registerFromPath(path.join(FONT_DIR, "asap-condensed-latin-700-normal.woff"), GRIR_FONTS.text);
  GlobalFonts.registerFromPath(path.join(FONT_DIR, "asap-condensed-latin-ext-700-normal.woff"), GRIR_FONTS.text);
  GlobalFonts.registerFromPath(path.join(FONT_DIR, "DejaVuSans-Bold.ttf"), GRIR_FONTS.star);
  GlobalFonts.registerFromPath(path.join(FONT_DIR, "DejaVuSansMono-Bold.ttf"), GRIR_FONTS.mono);
  fontsReady = true;
}
const TF_LABEL = { W: "Weekly", M: "Monthly", Q: "Quarterly", Y: "Yearly", HY: "Half-yearly" };
export const MAX_BATCH = 50;

/** FundamentalDataProvider: consolidated quarterly P&L for the QFR table. Phase 2 swaps the source, not the callers. */
export function createFundamentalProvider(pool) {
  const cache = new Map();
  const raw = async (instrumentId) => {
    if (cache.has(instrumentId)) return cache.get(instrumentId);
    let j = null;
    try { j = (await pool.query("select public.stock_financials($1::uuid) as j", [instrumentId])).rows[0]?.j || null; } catch { j = null; }
    if (cache.size > 200) cache.clear();
    cache.set(instrumentId, j);
    return j;
  };
  return {
    name: "cmie_prowess",
    raw,
    async qfr(instrumentId, n = 8) {
      const rawJ = await raw(instrumentId);
      if (!rawJ) return null;
      try {
        const rows = qfrFromProwess(rawJ, n);
        return rows.length ? { rows, basis: "SA", source: "CMIE Prowess (standalone export)" } : null;
      } catch { return null; }
    },
  };
}

export function createGrir({ pool, data, log = console.log, provider = null }) {
  const fundamentals = provider || createFundamentalProvider(pool);

  async function resolve(s) {
    const q = async (sql, v) => (await pool.query(sql, v)).rows[0] || null;
    const cols = "id::text, symbol, name, currency, isin, company_about, universe, market_cap_local";
    if (s.instrument_id) return q(`select ${cols} from instruments where id = $1::uuid`, [s.instrument_id]);
    if (s.isin) {
      const r = await q(`select ${cols} from instruments where isin = $1 and universe in ('india_stocks','us_stocks','global')
                         order by is_active desc, (coalesce(kite_exchange, exchange) = 'NSE') desc limit 1`, [String(s.isin).trim().toUpperCase()]);
      if (r) return r;
    }
    if (s.nse_symbol) {
      const sym = String(s.nse_symbol).trim().toUpperCase();
      const r = await q(`select ${cols} from instruments where universe = 'india_stocks' and (symbol = $1 or regexp_replace(symbol, '-(EQ|BE|BZ|ST|SM)$', '') = $1)
                         order by is_active desc, (coalesce(kite_exchange, exchange) = 'NSE') desc limit 1`, [sym]);
      if (r) return r;
    }
    if (s.bse_code) return q(`select ${cols} from instruments where universe = 'india_stocks' and kite_token is not null and (kite_token >> 8) = $1::bigint order by is_active desc limit 1`, [String(s.bse_code)]);
    return null;
  }

  async function description(inst, isin) {
    const key = isin || inst?.isin;
    if (key) {
      const { rows } = await pool.query(`select isin, description_text, source, verified_by, updated_at from tas_company_description where isin = $1`, [key]);
      if (rows[0]) return rows[0];
    }
    // cache miss: draft once from the heatmap's stored "about" text, flagged unverified until Shankar's office audits it
    const about = String(inst?.company_about || "").replace(/\s+/g, " ").trim();
    if (!about || !key) return null;
    const words = about.split(" "), text = words.length > 80 ? `${words.slice(0, 80).join(" ").replace(/[,;:]$/, "")}…` : about;
    const draft = { isin: key, description_text: text, source: "auto-draft from the company's stored profile (unverified)", verified_by: null };
    await pool.query(`insert into tas_company_description (isin, nse_symbol, description_text, source, verified_by, updated_at)
                      values ($1, $2, $3, $4, null, now()) on conflict (isin) do nothing`, [key, inst?.symbol?.replace(/-(EQ|BE|BZ|ST|SM)$/, "") || null, text, draft.source]).catch(() => {});
    return draft;
  }

  /** Everything one GRIR page needs, plus its PNGs. */
  async function renderStock(s, { asOf: reqAsOf, layout = "rsc" } = {}) {
    registerFonts();
    const chk = checkStock(s);
    if (!chk.ok) return { error: chk.errors.join("; "), result: { nse_symbol: s?.nse_symbol || null, isin: s?.isin || null, error: chk.errors.join("; ") } };
    const warnings = [...chk.warnings];
    const inst = await resolve(s);
    if (!inst) return { error: "instrument not found", result: { nse_symbol: s.nse_symbol || null, isin: s.isin || null, error: "instrument not found (isin / nse_symbol / bse_code)" } };
    let daily = await data.api.bars(inst.id);
    if (!daily?.time?.length) return { error: "no price history", result: { nse_symbol: s.nse_symbol || inst.symbol, error: "no price history" } };
    const asOf = s.as_of || reqAsOf || null;
    if (asOf) { let k = daily.time.length; while (k > 0 && daily.time[k - 1] > asOf) k--; daily = { ...daily, time: daily.time.slice(0, k), open: daily.open.slice(0, k), high: daily.high.slice(0, k), low: daily.low.slice(0, k), close: daily.close.slice(0, k), volume: daily.volume?.slice(0, k) }; }
    const n = daily.time.length;
    const ipt = s.the_ipt;
    const iptDate = ipt.ipt_price_date || String(ipt.filed_at || "").slice(0, 10);
    const closeOn = (d) => { let k = -1; for (let i = 0; i < n; i++) { if (daily.time[i] <= d) k = i; else break; } return k >= 0 ? { price: daily.close[k], date: daily.time[k] } : null; };
    const iptPrice = ipt.ipt_price > 0 ? ipt.ipt_price : closeOn(iptDate)?.price;
    if (!(ipt.ipt_price > 0) && iptPrice) warnings.push(`IPT price taken from the stored close on ${closeOn(iptDate).date}`);
    const latest = s.latest_close?.price > 0 ? { price: s.latest_close.price, date: s.latest_close.date || daily.time[n - 1] } : { price: daily.close[n - 1], date: daily.time[n - 1] };
    if (s.latest_close?.price > 0 && s.latest_close.date) {
      const ours = closeOn(s.latest_close.date);
      if (ours && Math.abs(ours.price / s.latest_close.price - 1) > 0.02) warnings.push(`payload latest close ${s.latest_close.price} differs from the stored close ${ours.price} on ${ours.date} by more than 2%`);
    }
    const ccy = inst.universe === "india_stocks" ? "INR" : inst.currency || "USD";
    const calc = {
      instrumentId: inst.id, iptPrice, latest, warnings,
      tord: tordCalc(iptPrice, latest.price),
      returns: returnCalc({ iptPrice, iptDate, latest: latest.price, latestDate: latest.date, rbpStrong: ipt.rbp_strong }),
      pfrfStars: s.pfrf && Number.isFinite(s.pfrf.score) ? pfrfStars(s.pfrf.score) : null,
    };
    // QFR: the payload's rows, else the provider (marked SA when the source is standalone)
    let qfr = Array.isArray(s.qfr) && s.qfr.length ? s.qfr : null;
    calc.qfrBasis = qfr ? (s.basis === "consolidated" || !s.basis ? "consolidated" : "SA") : null;
    if (!qfr) {
      const got = await fundamentals.qfr(inst.id);
      if (got) { qfr = got.rows; calc.qfrBasis = got.basis; warnings.push(`QFR assembled from ${got.source}; marked ${got.basis}`); }
      else warnings.push("no QFR rows in the payload and none from the data source");
    }
    calc.description = s.company_description ? { description_text: s.company_description, source: "payload", verified_by: "payload" } : await description(inst, s.isin);
    if (!calc.description) warnings.push("no company description: add one with POST /api/company-descriptions/bulk");
    else if (!calc.description.verified_by) warnings.push("company description is an unverified auto-draft");
    const tfs = chooseTimeframes(daily, iptDate);
    if (tfs.warnings) warnings.push(...tfs.warnings);
    const drv = deriveFromQfr(s, qfr);
    let sx = s;
    if (drv.used.length) { sx = { ...s, the_ipt: { ...s.the_ipt, ...drv.the_ipt }, ipots: drv.ipots || drv.ipotsAll || s.ipots }; warnings.push(`THE IPT box figures computed from the QFR rows (${calc.qfrBasis === "consolidated" ? "consolidated" : "standalone, SA"}): ${drv.used.join(", ")}`); }
    let sheet = null;
    if (inst.universe === "india_stocks" && fundamentals.raw) {
      try { const rawJ = await fundamentals.raw(inst.id); if (rawJ) sheet = investorSheet(rawJ, { price: latest.price, capLocal: inst.market_cap_local > 0 ? Number(inst.market_cap_local) : null }); }
      catch (e) { warnings.push(`investor block not drawn: ${e.message}`); }
    }
    const boxes = boxContents(sx, calc, ccy);
    const pngs = {}, audit = {};
    const symbol = (s.nse_symbol || inst.symbol || "").replace(/-(EQ|BE|BZ|ST|SM)$/, "");
    for (const tf of tfs.charts) {
      const annotated = tf === "W";
      const cv = createCanvas(GRIR_W, annotated ? GRIR_H_ANNOTATED : GRIR_H_CLEAN);
      const ctx = cv.getContext("2d");
      const series = grirSeries(daily, tf);
      const out = drawGrirChart(ctx, series, { tf, symbol, name: s.company_name || inst.name, fonts: GRIR_FONTS,
        annotate: annotated ? boxes : null,
        marks: annotated ? { iptDate, rbpStrongDate: ipt.rbp_strong?.date, ipots: sx.ipots || [] } : null });
      if (out.warnings) warnings.push(...out.warnings);
      if (annotated) audit.placed = out.placed;
      pngs[tf] = cv.toBuffer("image/png");
    }
    // version 2 of the sheet: RSC (stock / relevant index) Weekly and Monthly in the space the tight layout frees
    if (layout === "rsc") {
      try {
        const bench = inst.universe === "india_stocks" ? (await pool.query(`select id::text, name from instruments where universe = 'india_indices' and symbol = 'BSE500' limit 1`)).rows[0] : null;
        const bb = bench ? await data.api.bars(bench.id) : null;
        if (bb?.time?.length) {
          const ratio = { time: [], open: [], high: [], low: [], close: [], volume: [] };
          let j = -1;
          for (let i = 0; i < daily.time.length; i++) {
            while (j + 1 < bb.time.length && bb.time[j + 1] <= daily.time[i]) j++;
            if (j < 0 || !(bb.close[j] > 0) || !(daily.close[i] > 0)) continue;
            const v = daily.close[i] / bb.close[j];
            ratio.time.push(daily.time[i]); ratio.open.push(v); ratio.high.push(v); ratio.low.push(v); ratio.close.push(v); ratio.volume.push(0);
          }
          // price pane = the stock itself, lower pane = the RSC line (stock / index) with its own MMA ribbon; both on the same dates
          const keep = new Set(ratio.time), sd = { time: [], open: [], high: [], low: [], close: [], volume: [] };
          for (let i = 0; i < daily.time.length; i++) if (keep.has(daily.time[i])) { sd.time.push(daily.time[i]); sd.open.push(daily.open[i]); sd.high.push(daily.high[i]); sd.low.push(daily.low[i]); sd.close.push(daily.close[i]); sd.volume.push(daily.volume?.[i] || 0); }
          const benchLabel = String(bench.name || "BSE 500").replace(/\s+/g, "");
          for (const [tf, key] of [["W", "rscW"], ["M", "rscM"]]) {
            const cv = createCanvas(GRIR_W, GRIR_H_RSC), ctx = cv.getContext("2d");
            drawGrirChart(ctx, grirSeries(sd, tf), { tf, symbol, name: s.company_name || inst.name, fonts: GRIR_FONTS, compact: true, rscOf: benchLabel, rscSeries: grirSeries(ratio, tf) });
            pngs[key] = cv.toBuffer("image/png");
          }
        } else warnings.push("RSC charts not drawn: no index history for this market");
      } catch (e) { warnings.push(`RSC charts not drawn: ${e.message}`); }
    }
    let iptH = 0;
    if (layout !== "classic") {                       // IPT details as their own panel (row 2, left)
      const probe = createCanvas(GRIR_W, 10).getContext("2d");
      iptH = drawIptPanel(probe, boxes, GRIR_FONTS, GRIR_W, false).h;
      if (iptH > 0) { const cv = createCanvas(GRIR_W, iptH); drawIptPanel(cv.getContext("2d"), boxes, GRIR_FONTS, GRIR_W, true); pngs.ipt = cv.toBuffer("image/png"); }
    }
    const result = { ...stockResult(s, calc, tfs), symbol, company_name: s.company_name || inst.name, layout: audit.placed || null, grir_version: GRIR_VERSION };
    return { stock: s, inst, symbol, calc, tfs, pngs, qfr, result, ccy, sheet, iptH, layout: layout === "rsc" && pngs.rscW ? "rsc" : layout === "classic" ? "classic" : "tight" };
  }

  // ---- 1-page GRIR sheet (section 9) ----
  const LBL = 30, M = 12, PAGE_W = GRIR_W * 2 + M * 3;
  function fontsFor(doc) {
    doc.addFileToVFS("DejaVuSans.ttf", fs.readFileSync(path.join(FONT_DIR, "DejaVuSans.ttf")).toString("base64"));
    doc.addFont("DejaVuSans.ttf", "DejaVu", "normal");
    doc.addFileToVFS("DejaVuSans-Bold.ttf", fs.readFileSync(path.join(FONT_DIR, "DejaVuSans-Bold.ttf")).toString("base64"));
    doc.addFont("DejaVuSans-Bold.ttf", "DejaVu", "bold");
  }
  // The investor block under the QFR table: five chart cards, then three tables (spec 9 reference page).
  const CH = 250, ROW = 27, BLOCK_GAP = 14;
  function blockHeight(sh) {
    if (!sh) return 0;
    const t = [sh.tables.report, sh.tables.ratios, sh.tables.half].filter(Boolean);
    const nCharts = Object.keys(sh.charts).filter((k) => k !== "years").length;
    return BLOCK_GAP + (nCharts ? CH + BLOCK_GAP : 0) + (t.length ? Math.max(...t.map((x) => x.rows.length + 1)) * ROW + BLOCK_GAP : 0) + 30;
  }
  const HB = 100; // header band: the company name, big and white, in the centre
  const XR = M * 2 + GRIR_W;
  /** Positions of every chart and panel for the three sheet layouts (classic, tight, rsc). */
  function geom(r) {
    const lay = r.layout || "classic", y1 = HB + LBL, g = { lay, y1 };
    if (lay === "classic") { g.end = y1 + GRIR_H_ANNOTATED + M + LBL + GRIR_H_CLEAN; return g; }
    // tight / rsc, row by row (full width, two columns of GRIR_W):
    //   1 Weekly | Monthly   2 IPT details | About the company + QFR   [3 RSC Weekly | RSC Monthly (rsc only)]   last: Quarterly | Yearly (or Half-yearly)
    const tbl = qfrTable(r.qfr), qfrH = tbl ? 30 + 8 + (tbl.body.length + 1) * 25 + 6 : 60;
    g.y2 = y1 + GRIR_H_ANNOTATED + M + LBL;                        // row 2 top (Weekly is tall, with its annotations; About the company sits under Monthly)
    g.qfrH = qfrH; g.h2 = Math.max(r.iptH || 0, qfrH);
    let y = g.y2 + g.h2 + M;
    if (lay === "rsc") { g.yR = y + LBL; y = g.yR + GRIR_H_RSC + M; }
    g.yQ = y + LBL;                                               // Quarterly | Yearly
    g.end = g.yQ + GRIR_H_CLEAN;
    return g;
  }
  function sheetHeight(r) {
    const g = geom(r);
    if (g.lay === "classic") {
      const tbl = qfrTable(r.qfr);
      return HB + LBL + GRIR_H_ANNOTATED + M + LBL + GRIR_H_CLEAN + M + (tbl ? 46 + (tbl.body.length + 1) * 30 + 52 : 60) + blockHeight(r.sheet) + M;
    }
    return g.end + M + 30 + (r.sheet ? blockHeight(r.sheet) : 0) + 24;
  }
  const chartNum = (v, pct) => (v == null ? "" : pct ? `${Math.round(v)}%` : Math.abs(v) >= 100 ? Math.round(v).toLocaleString("en-IN") : Math.abs(v) >= 10 ? String(+v.toFixed(1)) : String(+v.toFixed(2)));
  function drawChartCard(doc, c, years, x, y, w, h) {
    doc.setFillColor(255, 255, 255); doc.setDrawColor(210, 210, 215); doc.rect(x, y, w, h, "FD");
    doc.setFont("DejaVu", "bold"); doc.setFontSize(11); doc.setTextColor(30, 30, 30); doc.text(c.title, x + w / 2, y + 17, { align: "center" });
    // legend
    if (c.series.length > 1) {
      doc.setFont("DejaVu", "normal"); doc.setFontSize(9);
      let lx = x + w / 2 - c.series.reduce((a, se) => a + doc.getTextWidth(se.name) + 24, 0) / 2;
      for (const se of c.series) { doc.setDrawColor(se.color); doc.setLineWidth(1.5); doc.line(lx, y + 29, lx + 12, y + 29); doc.setTextColor(60, 60, 60); doc.text(se.name, lx + 16, y + 32); lx += doc.getTextWidth(se.name) + 24; }
    }
    const px0 = x + 22, px1 = x + w - 22, py0 = y + 62, py1 = y + h - 30;
    const all = c.series.flatMap((se) => se.values).filter((v) => v != null);
    if (!all.length) return;
    let lo = Math.min(...all), hi = Math.max(...all); if (hi === lo) { hi += 1; lo -= 1; }
    const X = (i) => px0 + ((px1 - px0) * i) / Math.max(1, years.length - 1), Y = (v) => py1 - ((v - lo) / (hi - lo)) * (py1 - py0);
    c.series.forEach((se, si) => {
      doc.setDrawColor(se.color); doc.setFillColor(se.color); doc.setLineWidth(1.6);
      let prev = null;
      se.values.forEach((v, i) => { if (v == null) { prev = null; return; } if (prev) doc.line(prev[0], prev[1], X(i), Y(v)); prev = [X(i), Y(v)]; });
      doc.setFont("DejaVu", "bold"); doc.setFontSize(8.5); doc.setTextColor(se.color === "#7f7f7f" ? 110 : se.color === "#ff7f0e" ? 235 : 31, se.color === "#7f7f7f" ? 110 : se.color === "#ff7f0e" ? 120 : 110, se.color === "#7f7f7f" ? 110 : se.color === "#ff7f0e" ? 20 : 180);
      se.values.forEach((v, i) => { if (v == null) return; doc.circle(X(i), Y(v), 2.2, "F"); const below = c.series.length > 1 && si === c.series.length - 1; doc.text(chartNum(v, c.pct), X(i), below ? Y(v) + 13 : Y(v) - 6, { align: "center" }); });
    });
    doc.setFont("DejaVu", "bold"); doc.setFontSize(8.5); doc.setTextColor(40, 40, 40);
    years.forEach((yr, i) => doc.text(yr, X(i), y + h - 10, { align: "center" }));
    doc.setLineWidth(1);
  }
  function drawKvTable(doc, t, x, y, w, firstCol) {
    const col = (i) => (i === 0 ? firstCol : (w - firstCol) / (t.head.length - 1));
    doc.setFillColor(160, 166, 235); doc.rect(x, y, w, ROW, "F");
    doc.setFont("DejaVu", "bold"); doc.setFontSize(12.5); doc.setTextColor(20, 20, 40);
    if (t.head.length === 2 && t.head[1] === "") doc.text(t.head[0], x + w / 2, y + 18, { align: "center" });
    else { let cx = x; t.head.forEach((h, i) => { doc.text(h, i === 0 ? cx + 8 : cx + col(i) / 2, y + 18, { align: i === 0 ? "left" : "center" }); cx += col(i); }); }
    doc.setFont("DejaVu", "normal"); doc.setFontSize(12.5);
    t.rows.forEach((row, k) => {
      const ry = y + ROW * (k + 1);
      doc.setFillColor(...(k % 2 ? [244, 245, 255] : [232, 234, 252])); doc.rect(x, ry, w, ROW, "F");
      doc.setTextColor(25, 25, 35);
      let cx = x; row.forEach((cell, i) => { doc.text(String(cell), i === 0 ? cx + 8 : cx + col(i) / 2, ry + 18, { align: i === 0 ? "left" : "center", maxWidth: col(i) - 12 }); cx += col(i); });
    });
  }
  function drawInvestorBlock(doc, sh, x, y, w) {
    y += BLOCK_GAP;
    const keys = ["salesEbitdaPat", "eps", "roeRoce", "capex", "margins"].filter((k) => sh.charts[k]);
    if (keys.length) {
      const gap = 10, cw = (w - gap * (keys.length - 1)) / keys.length;
      keys.forEach((k, i) => drawChartCard(doc, sh.charts[k], sh.charts.years, x + i * (cw + gap), y, cw, CH));
      y += CH + BLOCK_GAP;
    }
    const tabs = [[sh.tables.report, 0.42], [sh.tables.ratios, 0.56], [sh.tables.half, 0.5]].filter(([t]) => t);
    if (tabs.length) {
      const gap = 14, tw = (w - gap * (tabs.length - 1)) / tabs.length;
      tabs.forEach(([t, f], i) => drawKvTable(doc, t, x + i * (tw + gap), y, tw, tw * f));
    }
    doc.setFont("DejaVu", "normal"); doc.setFontSize(9); doc.setTextColor(110, 110, 120);
    doc.text(doc.splitTextToSize(sh.notes.join(" "), w), x, y + (tabs.length ? Math.max(...tabs.map(([t]) => t.rows.length + 1)) * ROW + 14 : 14));
  }
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const asOfText = (d) => (d ? ` as of ${+d.slice(8, 10)} ${MONTHS[+d.slice(5, 7) - 1]} ${d.slice(0, 4)}` : "");
  /** QFR band + table inside a box (x, y, w); fs scales the type. Returns the y after the table. */
  function drawQfr(doc, r, x, y, w, { band = 40, row = 30, fs = 18, w0 = 250, bandFs = 20 } = {}) {
    const tbl = qfrTable(r.qfr), latest = r.calc.latest?.date;
    doc.setFillColor(43, 58, 143); doc.rect(x, y, w, band, "F");
    doc.setFont("DejaVu", "bold"); doc.setFontSize(bandFs); doc.setTextColor(255, 255, 255);
    doc.text(`QFR${r.calc.qfrBasis === "SA" ? " (standalone, SA)" : " (consolidated)"}${asOfText(latest)}`, x + 12, y + band * 0.68);
    if (!tbl) { doc.setFont("DejaVu", "normal"); doc.setFontSize(14); doc.setTextColor(90, 90, 90); doc.text("No QFR rows were supplied or found.", x + 10, y + band + 24); return y + band + 30; }
    const colW = Math.min(170, (w - 20 - w0) / Math.max(1, tbl.head.length - 1)), x0 = x + 10;
    let yy = y + band + 8;
    doc.setFillColor(43, 58, 143); doc.rect(x0, yy, w0 + colW * (tbl.head.length - 1), row, "F");
    doc.setTextColor(255, 255, 255); doc.setFontSize(fs);
    tbl.head.forEach((h, i) => doc.text(h, i ? x0 + w0 + colW * i - 6 : x0 + 8, yy + row * 0.7, { align: i ? "right" : "left" }));
    doc.setFont("DejaVu", "normal"); doc.setTextColor(20, 20, 20);
    tbl.body.forEach((rw, k) => {
      yy += row;
      if (k % 2) { doc.setFillColor(238, 241, 250); doc.rect(x0, yy, w0 + colW * (tbl.head.length - 1), row, "F"); }
      rw.forEach((c, i) => doc.text(String(c), i ? x0 + w0 + colW * i - 6 : x0 + 8, yy + row * 0.7, { align: i ? "right" : "left" }));
    });
    return yy + row;
  }
  function drawSheet(doc, r, idx, total) {
    const H = sheetHeight(r), s = r.stock, t = r.calc.tord, g = geom(r);
    doc.setFillColor(13, 13, 13); doc.rect(0, 0, PAGE_W, H, "F");
    // header: the company name, big, white, centred in the black band; the facts under it
    const name = s.company_name || r.inst.name;
    doc.setFont("DejaVu", "bold"); doc.setFontSize(42); doc.setTextColor(255, 255, 255);
    doc.text(name, PAGE_W / 2, 52, { align: "center" });
    doc.setFont("DejaVu", "normal"); doc.setFontSize(16); doc.setTextColor(205, 205, 205);
    const bits = [r.symbol, `THE IPT ${s.the_ipt.quarter}`, Number.isFinite(s.the_ipt.grade) ? `IPT ${s.the_ipt.grade}/5` : null,
      s.ipots_score != null ? `IPOTS ${s.ipots_score}` : (s.ipots?.length ? `IPOTS ×${s.ipots.length}` : null),
      t ? `TORD* ${t.stars}/5` : null, s.composite != null ? `Composite ${s.composite}` : null].filter(Boolean);
    doc.text(bits.join(" · "), PAGE_W / 2, 82, { align: "center" });
    doc.setFontSize(14); doc.setTextColor(170, 170, 170);
    if (s.rank != null && s.rank_of != null) doc.text(`Rank ${s.rank} of ${s.rank_of}`, PAGE_W - M, 26, { align: "right" });
    else if (total > 1) doc.text(`${idx + 1} of ${total}`, PAGE_W - M, 26, { align: "right" });
    const [tfA, tfB, tfC, tfD] = r.tfs.charts, y1 = g.y1;
    const tab = (label, x, y) => { doc.setFont("DejaVu", "bold"); doc.setFontSize(20); doc.setTextColor(255, 212, 0); doc.text(label, x, y - 8); };
    const tabTf = (tf, x, y) => tab(`${tf} · ${TF_LABEL[tf]}`, x, y);
    const put = (png, x, y, h) => { doc.addImage(new Uint8Array(png), "PNG", x, y, GRIR_W, h, undefined, "FAST"); };
    const d = r.calc.description;
    const describe = (x, y, w, fs) => {
      doc.setFont("DejaVu", "normal"); doc.setFontSize(fs); doc.setTextColor(235, 235, 235);
      if (d?.description_text) doc.text(doc.splitTextToSize(d.description_text, w - 16), x + 8, y + fs + 4, { lineHeightFactor: 1.3 });
      if (d && !d.verified_by) { doc.setFontSize(10); doc.setTextColor(255, 170, 0); doc.text("Description: unverified auto-draft", x + 8, y + 112); }
    };
    tabTf(tfA, M, y1); tabTf(tfB, XR, y1);
    put(r.pngs[tfA], M, y1, GRIR_H_ANNOTATED);
    put(r.pngs[tfB], XR, y1, GRIR_H_CLEAN);
    let yBlock;
    if (g.lay === "classic") {
      describe(XR, y1 + GRIR_H_CLEAN + M, GRIR_W, 22);
      const y2 = y1 + GRIR_H_ANNOTATED + M + LBL;
      tabTf(tfC, M, y2); tabTf(tfD, XR, y2);
      put(r.pngs[tfC], M, y2, GRIR_H_CLEAN); put(r.pngs[tfD], XR, y2, GRIR_H_CLEAN);
      const y3 = y2 + GRIR_H_CLEAN + M;
      doc.setFillColor(255, 255, 255); doc.rect(M, y3, PAGE_W - 2 * M, H - y3 - M, "F");
      const tbl = qfrTable(r.qfr);
      drawQfr(doc, r, M, y3, PAGE_W - 2 * M);
      if (r.sheet) drawInvestorBlock(doc, r.sheet, M + 10, y3 + 58 + (tbl ? (tbl.body.length + 1) * 30 : 30), PAGE_W - 2 * M - 20);
      doc.setFont("DejaVu", "normal"); doc.setFontSize(12); doc.setTextColor(90, 90, 90);
      doc.text("* TORD* basis: 30% CAGR 5-year target (3.71293 × the IPT price). Figures in ₹ crore. GQ XRayDar GRIR sheet.", M + 10, H - M - 8);
      return;
    }
    // tight / rsc, row by row. Row 1 (Weekly with its annotations | Monthly) was drawn above.
    tab("IPT details", M, g.y2); tab("QFR", XR, g.y2); tab("About the company", XR, y1 + GRIR_H_CLEAN + M + LBL);
    if (r.pngs.ipt) doc.addImage(new Uint8Array(r.pngs.ipt), "PNG", M, g.y2, GRIR_W, r.iptH, undefined, "FAST");
    describe(XR, y1 + GRIR_H_CLEAN + M + LBL, GRIR_W, 15);                // About the company: in the space under Monthly
    doc.setFillColor(255, 255, 255); doc.rect(XR, g.y2, GRIR_W, g.qfrH, "F");
    drawQfr(doc, r, XR, g.y2, GRIR_W, { band: 30, row: 25, fs: 11.5, w0: 112, bandFs: 14 });
    if (g.lay === "rsc") {                                              // row 3: RSC Weekly | RSC Monthly, directly before Quarterly / Yearly
      tab("RSC · Weekly", M, g.yR); put(r.pngs.rscW, M, g.yR, GRIR_H_RSC);
      tab("RSC · Monthly", XR, g.yR); put(r.pngs.rscM, XR, g.yR, GRIR_H_RSC);
    }
    tabTf(tfC, M, g.yQ); put(r.pngs[tfC], M, g.yQ, GRIR_H_CLEAN);      // last row: Quarterly (left) | Yearly or Half-yearly (right)
    tabTf(tfD, XR, g.yQ); put(r.pngs[tfD], XR, g.yQ, GRIR_H_CLEAN);
    yBlock = g.end + M;
    doc.setFillColor(255, 255, 255); doc.rect(M, yBlock, PAGE_W - 2 * M, H - yBlock - M, "F");
    if (r.sheet) drawInvestorBlock(doc, r.sheet, M + 10, yBlock, PAGE_W - 2 * M - 20);
    doc.setFont("DejaVu", "normal"); doc.setFontSize(12); doc.setTextColor(90, 90, 90);
    doc.text("* TORD* basis: 30% CAGR 5-year target (3.71293 × the IPT price). Figures in ₹ crore. GQ XRayDar GRIR sheet.", M + 10, H - M - 8);
  }
  function buildPdf(renders) {
    const ok = renders.filter((r) => r.pngs);
    const first = ok[0];
    const doc = new jsPDF({ unit: "pt", format: [PAGE_W, first ? sheetHeight(first) : 400], orientation: "portrait", compress: true });
    fontsFor(doc);
    let page = 0;
    if (ok.length > 1) {
      // the omission rule, once, at the start of a multi-company report (never as a box on a company page)
      doc.setFillColor(13, 13, 13); doc.rect(0, 0, PAGE_W, 400, "F");
      doc.setFont("DejaVu", "bold"); doc.setFontSize(26); doc.setTextColor(255, 255, 255); doc.text(`GRIR report · ${ok.length} companies`, M + 10, 60);
      doc.setFont("DejaVu", "normal"); doc.setFontSize(17); doc.setTextColor(220, 220, 220);
      doc.text(doc.splitTextToSize("Note: each company shows Weekly (with the IMB annotations), Monthly, Quarterly and EITHER Yearly or Half-yearly. Yearly is shown only when its yellow averages (EMA 3-15) are formed at THE IPT bar: at least 15 yearly candles up to and including THE IPT candle and at least 3 yellow averages there. Otherwise Half-yearly is shown in its place. * TORD* is graded on the 30% CAGR 5-year target (3.71293 × the IPT price).", PAGE_W - 60), M + 10, 110, { lineHeightFactor: 1.4 });
      const failed = renders.filter((r) => !r.pngs);
      if (failed.length) { doc.setTextColor(255, 140, 0); doc.text(`Not rendered: ${failed.map((r) => `${r.result.nse_symbol || r.result.isin || "?"} (${r.error})`).join("; ")}`.slice(0, 900), M + 10, 300, { maxWidth: PAGE_W - 60 }); }
      page = 1;
    }
    ok.forEach((r, i) => {
      if (page) doc.addPage([PAGE_W, sheetHeight(r)], "portrait");
      drawSheet(doc, r, i, ok.length); page++;
    });
    return Buffer.from(doc.output("arraybuffer"));
  }
  async function buildZip(renders) {
    const zip = new JSZip();
    for (const r of renders) {
      if (!r.pngs) continue;
      const dir = zip.folder(r.symbol || r.inst.id);
      for (const tf of r.tfs.charts) dir.file(`${r.symbol}_${tf}_${TF_LABEL[tf]}.png`, r.pngs[tf]);
      dir.file("result.json", JSON.stringify(r.result, null, 2));
    }
    zip.file("results.json", JSON.stringify(renders.map((r) => r.result), null, 2));
    return zip.generateAsync({ type: "nodebuffer", compression: "STORE" });
  }

  /** POST /api/grir/export. output: "pdf" (default) | "zip" | "json" (results + base64 PNGs, for the app's preview). */
  async function exportGrir(body) {
    const stocks = Array.isArray(body?.stocks) ? body.stocks : body?.the_ipt ? [body] : null;
    if (!stocks?.length) throw new HttpError(400, "stocks: [] is required (see the GRIR payload example)");
    if (stocks.length > MAX_BATCH) throw new HttpError(400, `at most ${MAX_BATCH} stocks per request`);
    const output = String(body.output || "pdf").toLowerCase();
    if (!["pdf", "zip", "json"].includes(output)) throw new HttpError(400, "output must be pdf, zip or json");
    // layout: "classic" (the original sheet), "tight" (no dead space), "rsc" (tight + RSC Weekly / Monthly charts); default rsc (Sirs, 17 Dec 2026; non-Indian stocks have no RSC and fall back to tight)
    const layout = ["classic", "tight", "rsc"].includes(String(body.layout || "").toLowerCase()) ? String(body.layout).toLowerCase() : "rsc";
    const t0 = Date.now(), renders = [];
    for (const s of stocks) {
      try { renders.push(await renderStock(s, { asOf: body.as_of, layout })); }
      catch (e) { log(`[grir] ${s?.nse_symbol || s?.isin}: ${e.stack || e.message}`); renders.push({ error: e.message, result: { nse_symbol: s?.nse_symbol || null, isin: s?.isin || null, error: e.message } }); }
    }
    const results = renders.map((r) => r.result);
    log(`[grir] ${stocks.length} stock(s), ${renders.filter((r) => r.pngs).length} rendered, ${output}, ${Date.now() - t0} ms`);
    if (output === "json") return { results, images: renders.filter((r) => r.pngs).map((r) => ({ symbol: r.symbol, charts: Object.fromEntries(r.tfs.charts.map((tf) => [tf, `data:image/png;base64,${r.pngs[tf].toString("base64")}`])) })) };
    if (!renders.some((r) => r.pngs)) throw new HttpError(422, `nothing rendered: ${results.map((r) => `${r.nse_symbol || r.isin}: ${r.error}`).join("; ")}`);
    const name = stocks.length === 1 ? `GRIR_${renders[0].symbol || "stock"}_${(body.as_of || renders[0].calc?.latest?.date || "").replace(/-/g, "")}` : `GRIR_batch_${stocks.length}_${new Date().toISOString().slice(0, 10).replace(/-/g, "")}`;
    const buf = output === "zip" ? await buildZip(renders) : buildPdf(renders);
    const meta = Buffer.from(JSON.stringify(results)).toString("base64");
    const headers = { "content-type": output === "zip" ? "application/zip" : "application/pdf", "content-length": buf.length, "cache-control": "no-store",
      "content-disposition": `attachment; filename="${name}.${output}"`, "access-control-expose-headers": "x-grir-results, x-grir-results-truncated, content-disposition" };
    if (meta.length <= 7000) headers["x-grir-results"] = meta; else headers["x-grir-results-truncated"] = "1";
    return { __raw: { status: 200, body: buf, headers } };
  }

  /** POST /api/company-descriptions/bulk: upsert audited descriptions. rows: [{isin, nse_symbol?, bse_code?, description_text, source?, verified_by?}] */
  async function bulkDescriptions(body, who) {
    const rows = Array.isArray(body) ? body : Array.isArray(body?.rows) ? body.rows : null;
    if (!rows?.length) throw new HttpError(400, "send rows: [{isin, description_text, ...}]");
    if (rows.length > 10000) throw new HttpError(400, "at most 10,000 rows per request");
    let n = 0; const bad = [];
    for (const r of rows) {
      const isin = String(r.isin || "").trim().toUpperCase(), text = String(r.description_text || "").replace(/\s+/g, " ").trim();
      if (!/^[A-Z]{2}[A-Z0-9]{9}[0-9]$/.test(isin) || !text) { bad.push(r.isin || "(no isin)"); continue; }
      await pool.query(`insert into tas_company_description (isin, nse_symbol, bse_code, description_text, source, verified_by, updated_at)
        values ($1, $2, $3, $4, $5, $6, now())
        on conflict (isin) do update set nse_symbol = coalesce(excluded.nse_symbol, tas_company_description.nse_symbol),
          bse_code = coalesce(excluded.bse_code, tas_company_description.bse_code), description_text = excluded.description_text,
          source = excluded.source, verified_by = excluded.verified_by, updated_at = now()`,
      [isin, r.nse_symbol ? String(r.nse_symbol).toUpperCase().slice(0, 40) : null, r.bse_code ? String(r.bse_code).slice(0, 6) : null, text.slice(0, 2000),
        String(r.source || "bulk upload").slice(0, 200), r.verified_by === null ? null : String(r.verified_by || who || "").slice(0, 120) || null]);
      n++;
    }
    return { upserted: n, rejected: bad.length, rejectedIsins: bad.slice(0, 50) };
  }
  async function listDescriptions({ q = "", unverified = false, limit = 200 } = {}) {
    const { rows } = await pool.query(`select isin, nse_symbol, bse_code, description_text, source, verified_by, updated_at from tas_company_description
      where ($1 = '' or isin ilike $1 || '%' or nse_symbol ilike $1 || '%' or description_text ilike '%' || $1 || '%') and (not $2 or verified_by is null)
      order by updated_at desc limit $3`, [String(q).trim(), !!unverified, Math.min(1000, Math.max(1, +limit || 200))]);
    return rows;
  }
  /** For the upload preview: does XRayDar know each company and hold prices for it? (read only) */
  async function lookup(stocks) {
    const out = [];
    for (const s of stocks || []) {
      try {
        const inst = await resolve(s);
        if (!inst) { out.push({ found: false }); continue; }
        const b = await data.api.bars(inst.id);
        const n = b?.time?.length || 0;
        out.push({ found: true, symbol: inst.symbol, name: inst.name, isin: inst.isin || null, lastClose: n ? { price: b.close[n - 1], date: b.time[n - 1] } : null });
      } catch { out.push({ found: false }); }
    }
    return out;
  }
  return { exportGrir, renderStock, bulkDescriptions, listDescriptions, buildPdf, buildZip, lookup };
}
