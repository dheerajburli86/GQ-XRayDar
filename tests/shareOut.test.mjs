import test from "node:test";
import assert from "node:assert/strict";
import { createShareOut, fileOf } from "../server/lib/shareOut.mjs";
import { createChannels } from "../server/lib/channels.mjs";
import { watchlistExcel } from "../server/lib/portfolioExcel.mjs";
const u = { id: "u1", email: "sir@x.test", displayName: "Sir\r\nBcc: z@z.z" }, png = { name: "a/b<c>.exe", mime: "image/png", data: Buffer.from("pic").toString("base64") };
test("share by email: one message per address, with the file, and answers go to the sender", async () => {
  const mails = [], ch = createChannels({ gmailUser: "app@x.test", gmailPassword: "p" }, null, () => {}, () => ({ sendMail: async (m) => { if (/bad@/.test(m.to)) throw new Error("no"); mails.push(m); } }));
  const s = createShareOut({ channels: ch, appUrl: "https://app.test" }), r = await s.email(u, { to: "A@b.co, bad@b.co a@b.co", note: "hello", title: "TCS", link: "#/stock/1", file: fileOf(png) });
  assert.deepEqual([r.sent, r.failed], [["a@b.co"], ["bad@b.co"]]); assert.equal(mails[0].replyTo, "sir@x.test"); assert.ok(!/[\r\n]/.test(mails[0].subject)); assert.match(mails[0].text, /hello[\s\S]*https:\/\/app\.test\/#\/stock\/1/); assert.equal(mails[0].attachments[0].filename, "a b c .exe.png"); assert.equal(String(mails[0].attachments[0].content), "pic");
  for (const to of ["", "nope", "a@b.co,b@b.co,c@b.co,d@b.co,e@b.co,f@b.co"]) await assert.rejects(s.email(u, { to }));
  await s.email(u, { to: "a@b.co", link: "https://evil.test" }); assert.ok(!mails.at(-1).text.includes("evil"));
  await assert.rejects((async () => { for (let i = 0; i < 25; i++) await s.email(u, { to: "a@b.co" }); })(), (e) => e.status === 429);
  await assert.rejects(createShareOut({ channels: createChannels({}) }).email(u, { to: "a@b.co" }), /not switched on/);
});
test("share to GQ Chat: waits under a random name for 30 minutes; only pictures and Excel files", () => {
  let t = 0; const s = createShareOut({ channels: null, now: () => t }), { url } = s.forChat(u, { title: "TCS", file: fileOf(png) }), key = url.split("#take=")[1];
  assert.match(key, /^[\w-]{43}$/); assert.equal(Buffer.from(s.take(key).file.data, "base64").toString(), "pic"); assert.throws(() => s.take("x"), /no longer/); t = 31 * 60_000; assert.throws(() => s.take(key), /no longer/);
  assert.throws(() => fileOf({ mime: "text/html", data: "YQ==" }), (e) => e.status === 415); assert.throws(() => fileOf({ mime: "image/png", data: "" }));
});
test("a watchlist leaves as an Excel file", async () => {
  const f = await watchlistExcel({ on: "2027-01-01", w: { name: "Tech", items: [{ symbol: "TCS", name: "TCS", exchange: "NSE", ccy: "INR", price: 3000, chg: 30, pct: 0.01, date: "2026-12-31" }] } }), { default: X } = await import("exceljs"), w = new X.Workbook(); await w.xlsx.load(f.body);
  assert.equal(f.name, "Tech 2027-01-01.xlsx"); assert.deepEqual([w.worksheets[0].getCell("B5").value, w.worksheets[0].getCell("H5").value], ["TCS", 0.01]);
});
