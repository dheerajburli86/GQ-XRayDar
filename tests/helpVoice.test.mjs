import test from "node:test";
import assert from "node:assert/strict";
import { TERMS } from "../src/lib/help/terms.js";
import { PAGE_HELP } from "../src/lib/help/pages.js";
import { NAV, navPage } from "../src/lib/nav.js";
import { speakable, chunks } from "../src/lib/voice.js";

const find = (x) => { const t = x.toLowerCase().trim(); return TERMS.find((e) => e.m.some((r) => r.test(t)))?.key || null; };

test("every menu page has a plain-English explanation", () => {
  for (const [, items] of NAV) for (const [k0] of items) {
    const k = navPage(k0);
    const e = PAGE_HELP[k];
    assert.ok(e, `no page help for ${k}`);
    for (const f of ["what", "why", "how"]) assert.ok(e[f] && e[f].length > 10, `${k}.${f}`);
  }
});
test("glossary entries are complete and unique", () => {
  const keys = new Set();
  for (const t of TERMS) {
    assert.ok(!keys.has(t.key), `duplicate ${t.key}`); keys.add(t.key);
    for (const f of ["what", "why", "how"]) assert.ok(t[f] && t[f].length > 5, `${t.key}.${f}`);
    assert.ok(t.m.length && t.m.every((r) => r instanceof RegExp));
  }
});
test("labels find the right explanation (and plain words find none)", () => {
  const cases = { "RSI (weekly)": "rsi", "RSC rising (W)": "rsc", "Market cap": "mcap", "ATM IV": "iv", "Strike": "strike", "PCR OI": "pcr", "GLOCOM": "glocom", "US 80 80": "glocom-band",
    "Cap segments": "size", "CAGR": "cagr", "XIRR (money-weighted)": "xirr", "Open interest": "oi", "Golden cross (3 days)": "golden-cross", "MMA state (weekly)": "mma", "YTD": "return",
    "Max drawdown": "drawdown", "EW/CW ratio": "ewcw", "CCR": "ccr", "TRMK": "trmk", "Long build-up": "buildup", "Theta / day": "greeks", "MACD above signal": "macd", "Sharpe ratio": "sharpe",
    "VaR 95%": "var", "Weight now %": "ww", "Sub-industry": "sub-industry", "Industry group": "industry-group" };
  for (const [label, key] of Object.entries(cases)) assert.equal(find(label), key, label);
  for (const plain of ["Base price", "Inside?", "Outside"]) assert.equal(find(plain), null, plain);
});
test("RSI explanation says what the letters stand for, what it means, why and how", () => {
  const r = TERMS.find((t) => t.key === "rsi");
  assert.match(r.full, /Relative Strength Index/);
  assert.match(r.how, /RSIMMA|Screener/);
});
test("answers are read aloud without markdown, links or tables", () => {
  const s = speakable("## Top 3\n**RELIANCE** is up 2.5% [Open chart](https://x.app/#/chart/1)\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\nPrice ₹1,200.");
  assert.doesNotMatch(s, /https?:|\*\*|##|\|/);
  assert.match(s, /two point five percent/); assert.match(s, /one thousand two hundred rupees/); assert.match(s, /table is shown on screen/);
  const c = chunks("A ".repeat(400) + ". Short one.", 220);
  assert.ok(c.every((x) => x.length <= 220) && c.length > 1);
});

import { UI_TERMS } from "../src/lib/help/uiTerms.js";
test("everyday labels (option chain tabs, columns, plain words) have explanations too", () => {
  const ALL = [...TERMS, ...UI_TERMS];
  const f = (x) => { const t = x.toLowerCase().trim(); return ALL.find((e) => e.m.some((r) => r.test(t)))?.key || null; };
  const cases = { "Chain": "ui-chain", "Chg OI": "oi", "OI profile": "ui-oi-profile", "Writing / buying": "ui-writing", "±12": "ui-strikes-shown", "ATM by spot": "ui-atm-by",
    "Name": "ui-symbol", "Date": "ui-date-time", "Vol": "volume", "Synthetic futures & parity": "ui-synthetic", "Multi-expiry": "ui-multi-expiry", "History": "ui-history", "Heat": "ui-heat" };
  for (const [label, key] of Object.entries(cases)) assert.equal(f(label), key, label);
  const keys = new Set(TERMS.map((t) => t.key));
  for (const t of UI_TERMS) { assert.ok(!keys.has(t.key), `duplicate ${t.key}`); keys.add(t.key); for (const k of ["what", "why", "how"]) assert.ok(t[k]?.length > 5, `${t.key}.${k}`); }
});

import { speakNumbers, intWords, CLOUD_VOICES, genderOf } from "../engine/ttsVoices.js";
import { createTts, ssml } from "../server/lib/tts.mjs";
test("numbers are said as words, not digit by digit", () => {
  assert.equal(speakNumbers("1,444"), "one thousand four hundred forty four");
  assert.equal(intWords(1250000), "one million two hundred fifty thousand");
  assert.equal(intWords(1250000, true), "twelve lakh fifty thousand");
  assert.equal(speakNumbers("₹5,000 crore"), "five thousand crore rupees");
  assert.equal(speakNumbers("$39.50B"), "thirty nine point five billion dollars");
  assert.equal(speakNumbers("-1.75%"), "minus one point seven five percent");
  assert.equal(speakNumbers("2026-12-04"), "four December twenty twenty six");
  assert.equal(speakNumbers("UN027 3M"), "UN027 3M");
});
test("voices: both genders in every cloud accent; names give the browser voice's gender", () => {
  const by = {}; for (const v of CLOUD_VOICES) (by[v.lang] ||= new Set()).add(v.gender);
  for (const [lang, g] of Object.entries(by)) assert.ok(g.has("male") && g.has("female"), lang);
  assert.equal(genderOf("Microsoft Zira - English (United States)"), "female");
  assert.equal(genderOf("Google UK English Male"), "male");
});
test("cloud voice: only known voices, text escaped, key never needed by the browser", async () => {
  assert.match(ssml("A & <B>", CLOUD_VOICES[0]), /A &amp; &lt;B&gt;/);
  let body = null;
  const tts = createTts({ key: "k", region: "centralindia", fetchFn: async (url, o) => { body = o.body; return { ok: true, arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer }; } });
  assert.equal(tts.status().cloud, true);
  assert.equal((await tts.speak("hello", "en-IN-NeerjaNeural")).length, 3);
  assert.match(body, /en-IN-NeerjaNeural/);
  await assert.rejects(tts.speak("hello", "not-a-voice"));
  assert.equal(createTts({ key: "", region: "" }).status().cloud, false);
});
