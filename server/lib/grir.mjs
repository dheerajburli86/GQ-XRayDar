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
import { grirSeries, drawGrirChart, GRIR_W, GRIR_H_ANNOTATED, GRIR_H_CLEAN } from "../../engine/grirRender.js";
import { qfrFromProwess } from "../../engine/prowessFinancials.js";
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
  return {
    name: "cmie_prowess",
    async qfr(instrumentId, n = 8) {
      try {
        const raw = (await pool.query("select public.stock_financials($1::uuid) as j", [instrumentId])).rows[0]?.j;
        const rows = qfrFromProwess(raw, n);
        return rows.length ? { rows, basis: "SA", source: "CMIE Prowess (standalone export)" } : null;
      } catch { return null; }
    },
  };
}

export function createGrir({ pool, data, log = console.log, provider = null }) {
  const fundamentals = provider || createFundamentalProvider(pool);

  async function resolve(s) {
    const q = async (sql, v) => (await pool.query(sql, v)).rows[0] || null;
    const cols = "id::text, symbol, name, currency, isin, company_about, universe";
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
  async function renderStock(s, { asOf: reqAsOf } = {}) {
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
    if (drv.used.length) { sx = { ...s, the_ipt: { ...s.the_ipt, ...drv.the_ipt }, ipots: drv.ipots || s.ipots }; warnings.push(`THE IPT box figures computed from the QFR rows (${calc.qfrBasis === "consolidated" ? "consolidated" : "standalone, SA"}): ${drv.used.join(", ")}`); }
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
    const result = { ...stockResult(s, calc, tfs), symbol, company_name: s.company_name || inst.name, layout: audit.placed || null, grir_version: GRIR_VERSION };
    return { stock: s, inst, symbol, calc, tfs, pngs, qfr, result, ccy };
  }

  // ---- 1-page GRIR sheet (section 9) ----
  const LBL = 30, M = 12, PAGE_W = GRIR_W * 2 + M * 3;
  function fontsFor(doc) {
    doc.addFileToVFS("DejaVuSans.ttf", fs.readFileSync(path.join(FONT_DIR, "DejaVuSans.ttf")).toString("base64"));
    doc.addFont("DejaVuSans.ttf", "DejaVu", "normal");
    doc.addFileToVFS("DejaVuSans-Bold.ttf", fs.readFileSync(path.join(FONT_DIR, "DejaVuSans-Bold.ttf")).toString("base64"));
    doc.addFont("DejaVuSans-Bold.ttf", "DejaVu", "bold");
  }
  function sheetHeight(r) {
    const tbl = qfrTable(r.qfr);
    return 56 + 2 * LBL + GRIR_H_ANNOTATED + M + GRIR_H_CLEAN + M + (tbl ? 46 + (tbl.body.length + 1) * 30 + 52 : 60) + M;
  }
  function drawSheet(doc, r, idx, total) {
    const H = sheetHeight(r), s = r.stock, t = r.calc.tord;
    doc.setFillColor(13, 13, 13); doc.rect(0, 0, PAGE_W, H, "F");
    // header
    doc.setFont("DejaVu", "bold"); doc.setFontSize(22); doc.setTextColor(255, 255, 255);
    const rank = s.rank != null ? `#${s.rank}  ` : "";
    doc.text(`${rank}${s.company_name || r.inst.name}`, M, 32);
    const nameW = doc.getTextWidth(`${rank}${s.company_name || r.inst.name}`);
    doc.setFont("DejaVu", "normal"); doc.setFontSize(14); doc.setTextColor(200, 200, 200);
    const bits = [r.symbol, `THE IPT ${s.the_ipt.quarter}`, Number.isFinite(s.the_ipt.grade) ? `IPT ${s.the_ipt.grade}/5` : null,
      s.ipots_score != null ? `IPOTS ${s.ipots_score}` : (s.ipots?.length ? `IPOTS ×${s.ipots.length}` : null),
      t ? `TORD* ${t.stars}/5` : null, s.composite != null ? `Composite ${s.composite}` : null].filter(Boolean);
    doc.text(bits.join(" · "), M + nameW + 24, 32);
    if (s.rank != null && s.rank_of != null) { doc.text(`Rank ${s.rank} of ${s.rank_of}`, PAGE_W - M, 32, { align: "right" }); }
    else if (total > 1) doc.text(`${idx + 1} of ${total}`, PAGE_W - M, 32, { align: "right" });
    // charts at original size (1 px = 1 pt)
    const y1 = 56 + LBL, [tfA, tfB, tfC, tfD] = r.tfs.charts;
    const tab = (tf, x, y) => { doc.setFont("DejaVu", "bold"); doc.setFontSize(20); doc.setTextColor(255, 212, 0); doc.text(`${tf === "HY" ? "HY" : tf} · ${TF_LABEL[tf]}`, x, y - 8); };
    const put = (tf, x, y, h) => { doc.addImage(new Uint8Array(r.pngs[tf]), "PNG", x, y, GRIR_W, h, undefined, "FAST"); };
    tab(tfA, M, y1); tab(tfB, M * 2 + GRIR_W, y1);
    put(tfA, M, y1, GRIR_H_ANNOTATED);
    put(tfB, M * 2 + GRIR_W, y1, GRIR_H_CLEAN);
    // description in the free space under the Monthly chart
    const d = r.calc.description;
    const dx = M * 2 + GRIR_W, dy = y1 + GRIR_H_CLEAN + M;
    doc.setFont("DejaVu", "normal"); doc.setFontSize(22); doc.setTextColor(235, 235, 235);
    if (d?.description_text) doc.text(doc.splitTextToSize(d.description_text, GRIR_W - 16), dx + 8, dy + 26, { lineHeightFactor: 1.35 });
    if (d && !d.verified_by) { doc.setFontSize(11); doc.setTextColor(255, 170, 0); doc.text("Description: unverified auto-draft", dx + 8, y1 + GRIR_H_ANNOTATED - 6); }
    const y2 = y1 + GRIR_H_ANNOTATED + M + LBL;
    tab(tfC, M, y2); tab(tfD, M * 2 + GRIR_W, y2);
    put(tfC, M, y2, GRIR_H_CLEAN);
    put(tfD, M * 2 + GRIR_W, y2, GRIR_H_CLEAN);
    // consolidated QFR table across the bottom
    let y3 = y2 + GRIR_H_CLEAN + M;
    const tbl = qfrTable(r.qfr);
    doc.setFillColor(255, 255, 255); doc.rect(M, y3, PAGE_W - 2 * M, H - y3 - M, "F");
    doc.setFillColor(43, 58, 143); doc.rect(M, y3, PAGE_W - 2 * M, 40, "F");
    doc.setFont("DejaVu", "bold"); doc.setFontSize(20); doc.setTextColor(255, 255, 255);
    const latest = r.calc.latest?.date;
    doc.text(`QFR${r.calc.qfrBasis === "SA" ? " (standalone, SA)" : " (consolidated)"}${latest ? ` as of ${+latest.slice(8, 10)} ${["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"][+latest.slice(5, 7) - 1]} ${latest.slice(0, 4)}` : ""}`, M + 12, y3 + 27);
    if (tbl) {
      const x0 = M + 10, w0 = 250, colW = Math.min(170, (PAGE_W - 2 * M - 20 - w0) / Math.max(1, tbl.head.length - 1));
      let y = y3 + 58;
      doc.setFillColor(43, 58, 143); doc.rect(x0, y, w0 + colW * (tbl.head.length - 1), 30, "F");
      doc.setTextColor(255, 255, 255); doc.setFontSize(18);
      tbl.head.forEach((h, i) => doc.text(h, i ? x0 + w0 + colW * i - 8 : x0 + 8, y + 21, { align: i ? "right" : "left" }));
      doc.setFont("DejaVu", "normal"); doc.setTextColor(20, 20, 20);
      tbl.body.forEach((row, k) => {
        y += 30;
        if (k % 2) { doc.setFillColor(238, 241, 250); doc.rect(x0, y, w0 + colW * (tbl.head.length - 1), 30, "F"); }
        row.forEach((c, i) => doc.text(String(c), i ? x0 + w0 + colW * i - 8 : x0 + 8, y + 21, { align: i ? "right" : "left" }));
      });
    } else { doc.setFont("DejaVu", "normal"); doc.setFontSize(16); doc.setTextColor(90, 90, 90); doc.text("No QFR rows were supplied or found.", M + 10, y3 + 56); }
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
    const t0 = Date.now(), renders = [];
    for (const s of stocks) {
      try { renders.push(await renderStock(s, { asOf: body.as_of })); }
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
