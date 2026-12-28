import test from "node:test";
import assert from "node:assert/strict";
import { parseFpiCsv, fpiPeriod } from "../engine/fpiSector.js";
import { readPortfolioSheet } from "../engine/fundPortfolio.js";
import { createFundHoldings } from "../server/lib/fundHoldings.mjs";
const csv = 'period_end,sector,equity_auc_inr_cr,equity_net_investment_inr_cr,source_link\n2024-10-15,"Oil, Gas",566033,-12371,https://www.fpi.nsdl.co.in/a\n2024-10-31,"Oil, Gas","3,91,580",-9073,https://evil.example/a\n2024-10-15,IT,100,5,\n2024-10-31,IT,120,10,\n2024-10-31,Grand Total,1,1,\n';
test("NSDL file: read by column name, totals left out, only NSDL's own links kept", () => {
  const { rows, bad } = parseFpiCsv(csv); assert.equal(bad, 0); assert.equal(rows.length, 4); assert.equal(rows.find((r) => r.d === "2024-10-31" && r.sector === "Oil, Gas").auc, 391580); assert.equal(rows.find((r) => r.auc === 391580).source, null);
  assert.equal(parseFpiCsv(csv + "2024-11-15,IT,,3,\n").bad, 1); assert.throws(() => parseFpiCsv("a,b\n1,2"), /columns/);
});
test("a period adds the fortnights and compares with what was held before it", () => {
  const { rows } = parseFpiCsv(csv), one = fpiPeriod(rows, { n: 1 }), two = fpiPeriod(rows, { n: 2 });
  assert.equal(one.sectors[0].sector, "IT"); assert.equal(one.sectors[0].ofHeld, 10); assert.equal(one.sectors[1].run, -2); assert.equal(one.total.net, -9063);
  assert.equal(two.sectors[1].net, -21444); assert.equal(two.sectors[1].ofHeld, null); assert.equal(fpiPeriod(rows, { to: "2024-10-15" }).to, "2024-10-15"); assert.equal(fpiPeriod([]), null);
});
const sheet = (title, w, isin = "INE002A01018") => [[title], ["Name", "ISIN", "Industry", "Quantity", "Market value (Rs in Lacs)", "% to Net Assets"], ["Reliance", isin, "Oil", 1, 100, w]];
test("a title such as PORTFOLIO STATEMENT OF X FUND AS ON ... gives the scheme's name", () => {
  const n = (t) => readPortfolioSheet(sheet(t, 60), { sheet: "EDX" }).scheme;
  assert.equal(n("PORTFOLIO STATEMENT OF EDELWEISS  LIQUID FUND AS ON NOVEMBER 30, 2026"), "EDELWEISS LIQUID FUND"); assert.equal(n("PORTFOLIO STATEMENT OF EDEL NIFTY 100 QUALITY 30 INDEX FND AS ON NOVEMBER 30, 2026"), "Edelweiss NIFTY 100 QUALITY 30 INDEX Fund"); assert.equal(n("PORTFOLIO STATEMENT OF X MUTUAL FUND AS ON NOVEMBER 30, 2026"), "EDX");
});
test("a side table with the scheme's name again does not replace its portfolio, and AMFI's spelling is used", async () => {
  const ExcelJS = await import("exceljs").then((m) => m.default || m).catch(() => null); if (!ExcelJS) return;
  const wb = new ExcelJS.Workbook(); wb.addWorksheet("A").addRows(sheet("PORTFOLIO STATEMENT OF KOTAK CREDIT RISK FUND AS ON NOVEMBER 30, 2026", 95)); wb.addWorksheet("B").addRows(sheet("Kotak Credit Risk Fund-Direct Growth", 2, "INE040A01034"));
  const pool = { query: async (q) => ({ rows: /select distinct amc, fund/.test(q) ? [{ amc: "Kotak", fund: "Kotak Credit Risk Fund" }] : [{ t: 1 }] }) };
  const r = await createFundHoldings({ pool, log: () => {}, now: () => new Date("2026-12-28") }).upload({ amc: "Kotak", month: "2026-11-30", files: [{ name: "a.xlsx", data: Buffer.from(await wb.xlsx.writeBuffer()).toString("base64") }] });
  assert.equal(r.schemes.length, 1); assert.equal(r.schemes[0].total, 95); assert.equal(r.schemes[0].scheme, "Kotak Credit Risk Fund"); assert.equal(r.schemes[0].known, true);
});
test("email goes from the Gmail account when it is set, and a wrong password is said plainly", async () => {
  const { createChannels } = await import("../server/lib/channels.mjs"); let sent = null, opt = null;
  const c = createChannels({ gmailUser: "x@gmail.com", gmailPassword: "p" }, null, () => {}, (o) => { opt = o; return { sendMail: async (m) => { sent = m; } }; });
  assert.equal(c.email.enabled, true); await c.email.send("a@b.c", "S", "T"); assert.equal(sent.to, "a@b.c"); assert.equal(opt.port, 465);
  const bad = createChannels({ gmailUser: "x", gmailPassword: "p" }, null, () => {}, () => ({ sendMail: async () => { throw Object.assign(new Error("secret text"), { code: "EAUTH" }); } }));
  await assert.rejects(bad.email.send("a", "S", "T"), /Gmail refused/); assert.equal(createChannels({}, null).email.enabled, false);
});
test("an Indian share is in rupees even when the master list says dollars", async () => {
  const { toSecurity } = await import("../engine/classification.js"), { inHomeCurrency } = await import("../engine/homeCurrency.js");
  const s = toSecurity({ id: "1", symbol: "SAREGAMA", universe: "india_stocks", currency: "USD" }); assert.equal(s.currency, "INR"); assert.equal(s.currencyMajor, "INR");
  assert.equal(inHomeCurrency({ universe: "india_stocks", currency: "USD" }).currency, "INR"); assert.equal(inHomeCurrency({ universe: "global_etfs", currency: "USD" }).currency, "USD");
});
