import test from "node:test";
import assert from "node:assert/strict";
import { importPortfolio, importWatchlist, parseEml, kindOf } from "../server/lib/importer.mjs";
import { merge3 } from "../server/lib/merge3.mjs";

const secs = [
  { id: "indomim", symbol: "INDOMIM", isin: "INE0IMM01011", country: "India", capUsd: 2e9 },
  { id: "tcs", symbol: "TCS", isin: "INE467B01029", country: "India", capUsd: 1.5e11 },
  { id: "aapl", symbol: "AAPL", country: "United States", capUsd: 3e12 },
];
function fakeUserdata(init = {}) {
  const docs = { ...init }; let v = 0; const ver = {};
  return {
    docs,
    async getDoc(_u, k, fb) { return k in docs ? structuredClone(docs[k]) : fb; },
    async updateDoc(_u, k, fn, fb) { const next = await fn(k in docs ? structuredClone(docs[k]) : fb); docs[k] = next; ver[k] = ++v; return { value: next }; },
  };
}
const csv = "Date,Symbol,Type,Quantity,Price\n01-12-2026,INDOMIM,BUY,1410,1425\n14-12-2026,INDOMIM,BUY,2040,1468.36\n14-12-2026,NOPE,BUY,1,1\n";

test("preview saves nothing; apply appends and keeps earlier trades", async () => {
  const ud = fakeUserdata({ portfolios: [{ id: "p", name: "IMB 27-Nov-2026", txs: [{ id: "x", date: "2026-11-27", type: "buy", ref: "s:tcs", qty: 1, price: 4000 }] }] });
  const pre = await importPortfolio({ userId: "u", body: { portfolio: "IMB 27-Nov", text: csv }, userdata: ud, secs });
  assert.equal(pre.applied, false); assert.equal(pre.trades.length, 2); assert.deepEqual(pre.notFound, ["NOPE"]);
  assert.equal(ud.docs.portfolios[0].txs.length, 1);
  const ok = await importPortfolio({ userId: "u", body: { portfolio: "IMB 27-Nov", text: csv, apply: true }, userdata: ud, secs });
  assert.equal(ok.applied, true); assert.equal(ud.docs.portfolios[0].txs.length, 3);
  // the same file again: both trades are duplicates, nothing added
  const again = await importPortfolio({ userId: "u", body: { portfolio: "IMB 27-Nov", text: csv, apply: true }, userdata: ud, secs });
  assert.equal(again.trades.length, 0); assert.equal(again.duplicates.length, 2); assert.equal(ud.docs.portfolios[0].txs.length, 3);
});

test("structured rows from a bot, new portfolio created on apply", async () => {
  const ud = fakeUserdata();
  const out = await importPortfolio({ userId: "u", body: { portfolio: "Bot book", rows: [{ date: "2026-12-14", type: "buy", symbol: "AAPL", qty: 5, price: 200 }], apply: true }, userdata: ud, secs });
  assert.equal(out.applied, true); assert.equal(ud.docs.portfolios[0].name, "Bot book"); assert.equal(ud.docs.portfolios[0].txs[0].ref, "s:aapl");
});

test("a screenshot goes through the AI reader, dates filled when missing", async () => {
  const ud = fakeUserdata({ portfolios: [{ id: "p", name: "Main", txs: [] }] });
  const ai = async (what, src) => { assert.equal(what, "trades"); assert.ok(src.image.startsWith("data:image/png;base64,")); return "```csv\ndate,type,symbol,isin,exchange,qty,price,fees,note\n,buy,TCS,,NSE,10,3900,,\n```"; };
  const out = await importPortfolio({ userId: "u", body: { file: { name: "holdings.png", type: "image/png", data: Buffer.from("png").toString("base64") }, date: "2026-12-10" }, userdata: ud, secs, ai });
  assert.equal(out.trades.length, 1); assert.equal(out.trades[0].date, "2026-12-10"); assert.equal(out.sources[0].via, "ai");
});

test("without the AI reader a screenshot is reported, not guessed", async () => {
  const ud = fakeUserdata({ portfolios: [{ id: "p", name: "Main", txs: [] }] });
  const out = await importPortfolio({ userId: "u", body: { file: { name: "a.jpg", data: "AAAA" } }, userdata: ud, secs, ai: null });
  assert.equal(out.trades.length, 0); assert.match(out.errors[0], /AI reader/);
});

test("an email's CSV attachment is read", async () => {
  const b64 = Buffer.from(csv).toString("base64");
  const eml = `From: broker@x.com\r\nSubject: trades\r\nContent-Type: multipart/mixed; boundary="BB"\r\n\r\n--BB\r\nContent-Type: text/plain\r\n\r\nPlease find attached.\r\n--BB\r\nContent-Type: text/csv; name="trades.csv"\r\nContent-Disposition: attachment; filename="trades.csv"\r\nContent-Transfer-Encoding: base64\r\n\r\n${b64}\r\n--BB--\r\n`;
  const p = parseEml(eml);
  assert.equal(p.parts.length, 1); assert.equal(p.body, "Please find attached.");
  const ud = fakeUserdata({ portfolios: [{ id: "p", name: "Main", txs: [] }] });
  const out = await importPortfolio({ userId: "u", body: { file: { name: "mail.eml", data: Buffer.from(eml).toString("base64") } }, userdata: ud, secs });
  assert.equal(out.trades.length, 2);
  assert.equal(kindOf("x.PDF"), "pdf"); assert.equal(kindOf("x", "image/jpeg"), "image");
});

test("watchlist import adds symbols, preview first", async () => {
  const ud = fakeUserdata({ watchlists: { w1: { name: "Ideas", ids: ["tcs"] } } });
  const pre = await importWatchlist({ userId: "u", body: { watchlist: "ideas", symbols: ["TCS", "AAPL", "ZZZ"] }, userdata: ud, secs });
  assert.deepEqual(pre.add.map((x) => x.id), ["aapl"]); assert.equal(pre.alreadyOn.length, 1); assert.deepEqual(pre.notFound, ["ZZZ"]);
  await importWatchlist({ userId: "u", body: { watchlist: "ideas", symbols: ["TCS", "AAPL"], apply: true }, userdata: ud, secs });
  assert.deepEqual(ud.docs.watchlists.w1.ids, ["tcs", "aapl"]);
});

test("a browser saving its stale copy after a bot import keeps the import (merge)", () => {
  const base = [{ id: "p", name: "Main", txs: [] }];
  const theirs = [{ id: "p", name: "Main", txs: [{ id: "bot1", date: "2026-12-14", type: "buy", ref: "s:tcs", qty: 1, price: 1 }] }];
  const mine = [{ id: "p", name: "Main renamed", txs: [] }];
  const m = merge3(base, mine, theirs);
  assert.equal(m[0].name, "Main renamed"); assert.equal(m[0].txs.length, 1);
});

test("a PDF contract note is read through its text layer and the AI reader", async () => {
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF(); doc.text("Contract note 14-12-2026  BUY INDOMIM 2040 @ 1468.36", 10, 10);
  const data = Buffer.from(doc.output("arraybuffer")).toString("base64");
  let seen = "";
  const ai = async (_w, src) => { seen = src.text; return "date,type,symbol,isin,exchange,qty,price,fees,note\n2026-12-14,buy,INDOMIM,,NSE,2040,1468.36,,"; };
  const ud = fakeUserdata({ portfolios: [{ id: "p", name: "Main", txs: [] }] });
  const out = await importPortfolio({ userId: "u", body: { file: { name: "note.pdf", data } }, userdata: ud, secs, ai });
  assert.match(seen, /INDOMIM/); assert.equal(out.trades.length, 1);
});
