// Draws the daily GLOCOM / LOCOM workbook and sends it on Telegram, once per data date, to the in-house people who switched it on
// (settings.glocomDaily). Rows: engine/glocomDaily.js. The same file can be downloaded any time from the GLOCOM page.
import { DAILY_SHEETS, dailyRows, dailyChanges } from "../../engine/glocomDaily.js";
import { esc } from "./telegram.mjs";

const FILL = { 1: "FFC6EFCE", 2: "FFE2F0D9", 3: "FFFFF2CC", 4: "FFFCE4D6", 5: "FFF8CBAD" };
const day = (iso) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { timeZone: "UTC", weekday: "long", day: "2-digit", month: "short", year: "numeric" }).replace(",", "");
const COLS = [["Rank", 7, "rank"], ["Move (places vs previous)", 12, "move"], [null, 44, "name"], [null, 15, "label"], ["Band code", 10, "code"], ["Category change", 24, "change"], ["Category move (+ up, - down, bands)", 14, "steps"], ["1W avg return", 11, "w", "0.0%"], ["6M return", 10, "m6", "0.0%"], ["1Y return", 10, "y", "0.0%"],
  ["%ile score (0-100)", 12, "score", "0.0"], ["%ile 1W", 9, "pW", "0%"], ["%ile 6M", 9, "p6m", "0%"], ["%ile 1Y", 9, "p1y", "0%"], ["Stocks", 9, "n"]];

export async function glocomDailyFile(getGroups, { date = null, run = null } = {}) {
  const sheets = [];
  for (const s of DAILY_SHEETS) sheets.push({ ...s, data: dailyRows(await getGroups(s.scope), date) });
  const have = sheets.filter((s) => s.data?.rows.length);
  if (!have.length) throw Object.assign(new Error("no GLOCOM history stored yet"), { status: 404 });
  const asOf = have.find((s) => s.name.startsWith("Global"))?.data.asOf || have[0].data.asOf;
  const { default: ExcelJS } = await import("exceljs");
  const wb = new ExcelJS.Workbook(); wb.creator = "GQ XRayDar";
  const font = { name: "Calibri", size: 11 };
  const rm = wb.addWorksheet("Read me"); rm.getColumn(1).width = 140;
  [`GLOCOM / LOCOM as on ${day(asOf)} (end of day)`, `Source: ${run ? `XRayDar engine run ${run}` : "XRayDar"}. Global is in USD; returns are market-cap weighted averages of each group's stocks.`, `Sheets: ${have.map((s) => s.name).join(", ")}.`,
    "India sheets use Sir's classification; only stocks in that list are included.", ...have.filter((s) => s.data.asOf !== asOf).map((s) => `${s.name} are as on ${day(s.data.asOf)}, the latest session stored for that market.`),
    "Move = rank at the previous session minus rank now (+3 = up 3 places). Category change = band at the previous session → band now; Category move counts band steps (+1 = one band better).",
  ].forEach((t, i) => { const c = rm.getCell(i + 1, 1); c.value = t; c.font = i ? font : { ...font, bold: true, size: 14 }; c.alignment = { wrapText: true, vertical: "top" }; });
  for (const s of have) {
    const ws = wb.addWorksheet(s.name, { views: [{ state: "frozen", xSplit: 3, ySplit: 4 }] });
    ws.getCell("A1").value = `${s.title} as on ${s.data.asOf.split("-").reverse().join("-")}`; ws.getCell("A1").font = { ...font, bold: true, size: 13 };
    ws.getCell("A2").value = `Move and Category change compare with the previous stored session (${s.data.previous || "none"}). Returns: market-cap weighted average of the group's stocks. Groups with fewer than 5 stocks are shown but not ranked.`; ws.getCell("A2").font = { ...font, italic: true, color: { argb: "FF666666" } };
    COLS.forEach(([l, w], i) => { const c = ws.getCell(4, i + 1); c.value = l || (i === 2 ? s.noun : s.band); c.font = { ...font, bold: true, color: { argb: "FFFFFFFF" } }; c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0F2A4A" } }; c.alignment = { wrapText: true, vertical: "middle" }; ws.getColumn(i + 1).width = w; });
    s.data.rows.forEach((r, j) => COLS.forEach(([, , k, fmt], i) => { const c = ws.getCell(5 + j, i + 1), v = r[k]; c.value = v == null ? null : v; c.font = font; if (fmt) c.numFmt = fmt; if (i < 6 && FILL[r.code]) c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: FILL[r.code] } }; }));
    ws.autoFilter = { from: { row: 4, column: 1 }, to: { row: 4 + s.data.rows.length, column: COLS.length } };
  }
  return { name: `GLOCOM_LOCOM_${asOf.replace(/-/g, "")}_EOD.xlsx`, asOf, body: Buffer.from(await wb.xlsx.writeBuffer()), changes: dailyChanges(have) };
}

export function createGlocomDaily({ pool, data, shareBot, log = console.log }) {
  async function tick() {
    if (!shareBot?.enabled) return { skipped: "share bot not configured" };
    const { rows: who } = await pool.query(`select id, email, share_chat_id from tas_user where share_chat_id is not null and audience = 'inhouse' and coalesce(role, '') <> 'disabled' and (settings->>'glocomDaily')::boolean is true`);
    if (!who.length) return { sent: 0 };
    const g = await data.api.glocomGroups("G|sector"), asOf = g?.dates?.at(-1);
    if (!asOf) return { sent: 0 };
    const { rows: done } = await pool.query(`select user_id from tas_digest_log where kind = 'glocom_daily' and period_key = $1`, [asOf]);
    const due = who.filter((u) => !done.some((d) => d.user_id === u.id));
    if (!due.length) return { sent: 0 };
    const st = await data.get(), file = await glocomDailyFile((s) => data.api.glocomGroups(s), { run: st.info?.runId });
    let sent = 0;
    for (const u of due) {
      const claim = await pool.query(`insert into tas_digest_log (user_id, kind, period_key) values ($1, 'glocom_daily', $2) on conflict do nothing returning 1`, [u.id, asOf]); // claimed first: never twice
      if (!claim.rowCount) continue;
      try { await shareBot.document(u.share_chat_id, file.body, file.name, `<b>GLOCOM / LOCOM</b> as on ${esc(asOf)}\n${file.changes.length ? esc(file.changes.join("\n").slice(0, 800)) : "No group changed its band."}`); sent++; }
      catch (e) { log(`[glocom-daily] ${u.email}: ${e.message}`); }
    }
    if (sent) log(`[glocom-daily] sent ${file.name} to ${sent}`);
    return { sent };
  }
  return { tick };
}
