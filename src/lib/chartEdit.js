// "add RSI and Bollinger", "remove volume", "log scale", "last 3 years", "hide price", "compare with Nifty 50", "clear the chart": what a person can do to the open
// chart by hand, done from a sentence (Alok Sir, 16.2-05 / 18.4). Pure. A sentence with anything it does not know returns null, and the GQ agent answers it.
import { STUDIES } from "../../engine/studies.js";
const ALIAS = { "relative strength index": "rsi", "bollinger bands": "bb", bollinger: "bb", bb: "bb", "on balance volume": "obv", "average true range": "atr", stochastic: "stoch", "stochastic rsi": "stochRsi", ichimoku: "ichimoku", supertrend: "supertrend", "super trend": "supertrend", "parabolic sar": "psar", psar: "psar", sar: "psar", keltner: "keltner", donchian: "donchian", pivots: "pivots", "pivot points": "pivots", adx: "adx", kst: "kst", roc: "roc", cci: "cci", mfi: "mfi", "money flow": "mfi", aroon: "aroon", vwap: "vwap", zigzag: "zigzag", alligator: "alligator", momentum: "momentum", "williams r": "willr", "order blocks": "orderBlocks", trendlines: "autoTrend", "trend lines": "autoTrend", "rsi of rsi": "rsi2", "mansfield": "mansfield", "relative volume": "rvol" };
for (const s of STUDIES) { const short = s.label.replace(/\(.*?\)/g, "").toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim(); if (short.length > 2 && !ALIAS[short]) ALIAS[short] = s.key; if (/^[a-z]{3,6}$/.test(s.key) && !ALIAS[s.key]) ALIAS[s.key] = s.key; }
const NAMES = Object.keys(ALIAS).sort((a, b) => b.length - a.length), nameOf = (k) => STUDIES.find((s) => s.key === k)?.label.replace(/ \(.*\)$/, "") || k;
const FLAGS = [[/\bvolume profile\b/, "vp", "volume profile"], [/\bvolumes?\b/, "vol", "volume"], [/\bmacd\b/, "macd", "MACD"], [/\brsi\b/, "rsi", "RSI"], [/\b(?:rsc|relative strength)\b/, "rscPane", "relative strength (RSC)"], [/\bmma\b/, "mma", "MMA"], [/\b(?:support(?: (?:and|&) resistance)?|key levels|levels)\b/, "sr", "key levels"], [/\bfib(?:onacci)?\b/, "fib", "Fibonacci"], [/\bchart patterns?\b|\bpatterns\b/, "pat", "chart patterns"]];
const ON = /\b(?:add|show|put|turn on|switch on|enable|display|draw|include|plot|with)\b/, OFF = /\b(?:remove|hide|delete|turn off|switch off|disable|take off|drop|without|clear)\b/;
const FILL = new Set("add show put turn switch enable display draw include plot with remove hide delete off on disable take drop without clear the a an to from on in it its this my me please pls can could you and also chart charts graph screen indicator indicators line lines as just only now of for set make use scale period last past zoom view open current".split(" "));
const RANGE = [[/\b(?:last |past )?(?:1|one) ?(?:y|yr|year)s?\b/, "1Y"], [/\b(?:last |past )?(?:2|two) ?(?:y|yr|year)s?\b/, "2Y"], [/\b(?:last |past )?(?:3|three) ?(?:y|yr|year)s?\b/, "3Y"], [/\b(?:last |past )?(?:5|five) ?(?:y|yr|year)s?\b/, "5Y"], [/\b(?:last |past )?(?:10|ten) ?(?:y|yr|year)s?\b/, "10Y"], [/\b(?:last |past )?(?:6|six) ?(?:m|month)s?\b/, "6M"], [/\b(?:last |past )?(?:3|three) ?(?:m|month)s?\b/, "3M"], [/\b(?:full|all|entire|maximum|max)(?: the)? ?(?:history|data|time)?\b/, "max"]];

/** -> {say: [text], lab: {patch}, studies: {key: true|false}, clear, avgOnly, compare, mas:[{kind,n}]} or null */
export function parseChartEdit(text) {
  let t = ` ${String(text || "").toLowerCase().replace(/[^a-z0-9&\s-]/g, " ").replace(/\s+/g, " ").trim()} `; if (t.trim().length < 3 || /\b(?:why|what|how|when|which|who|explain|should|alert|screen for|find|stocks)\b/.test(t)) return null;
  const out = { say: [], lab: {}, studies: {}, mas: [] }, eat = (re) => { t = t.replace(re, " "); }; let any = false;
  const cmp = t.match(/\bcompare(?: it| this)? (?:with|to|against|and) (.+?) $/);
  if (cmp) return { ...out, compare: cmp[1].trim(), say: [] };
  if (/\b(?:stop|remove|clear|hide)\b.*\bcompar(?:e|ison)\b/.test(t)) return { ...out, compare: null, uncompare: true, say: ["removed the comparison"] };
  if (/\b(?:clear|remove|delete|hide)\b (?:all|everything|every indicator|all (?:the )?indicators|the indicators)\b/.test(t) || /\b(?:clean|plain|empty) chart\b/.test(t)) return { ...out, clear: true, say: ["removed every indicator"] };
  if (/\bhide\b.*\bprices?\b|\baverages only\b|\bonly (?:the )?averages\b/.test(t)) return { ...out, avgOnly: true, say: ["the price line is hidden; only the averages are left"] };
  if (/\bshow\b (?:the )?prices?(?: again| back)? /.test(t)) return { ...out, avgOnly: false, say: ["the price line is back"] };
  if (/\blog(?:arithmic)?\b/.test(t)) { const off = OFF.test(t) || /\bno log\b/.test(t); out.lab.scale = off ? "linear" : "log"; out.say.push(off ? "normal scale" : "log scale"); eat(/\blog(?:arithmic)?\b/); any = true; }
  else if (/\b(?:linear|normal|arithmetic) scale\b/.test(t)) { out.lab.scale = "linear"; out.say.push("normal scale"); eat(/\b(?:linear|normal|arithmetic) scale\b/); any = true; }
  else if (/\bpercent(?:age)? scale\b/.test(t)) { out.lab.scale = "percent"; out.say.push("percent scale"); eat(/\bpercent(?:age)? scale\b/); any = true; }
  const off = OFF.test(t), on = ON.test(t) && !off;
  if (off || on) {
    for (const m of [...t.matchAll(/\b(\d{1,3}) ?-?(?:day |period )?(ema|sma|wma|dma|moving average|average)\b|\b(ema|sma|wma|dma)s? ?(\d{1,3})\b/g)]) { const n = +(m[1] || m[4]), w = m[2] || m[3]; if (n > 1) { out.mas.push({ n, kind: w === "ema" ? "EMA" : w === "wma" ? "WMA" : "SMA", on }); out.say.push(`${on ? "added" : "removed"} the ${n}-period ${w === "ema" ? "EMA" : w === "wma" ? "WMA" : "average"}`); any = true; } eat(m[0]); }
    for (const nm of NAMES) { const re = new RegExp(`\\b${nm.replace(/ /g, "[ -]")}\\b`); const k = ALIAS[nm]; if (["rsi", "macd", "ma", "ma2", "ma3"].includes(k) || !re.test(t)) continue; out.studies[k] = on; out.say.push(`${on ? "added" : "removed"} ${nameOf(k)}`); eat(re); any = true; }
    for (const [re, k, nm] of FLAGS) if (re.test(t)) { out.lab[k] = on; out.say.push(`${on ? "added" : "removed"} ${nm}`); eat(re); any = true; }
  }
  if (!off) for (const [re, r] of RANGE) if (re.test(t)) { out.lab.range = r === "max" ? null : r; out.say.push(r === "max" ? "showing the full history" : `showing the last ${r.replace("Y", r === "1Y" ? " year" : " years").replace("M", " months")}`); eat(re); any = true; break; }
  if (!any || t.split(/[\s-]+/).filter(Boolean).some((w) => !FILL.has(w))) return null;
  return out;
}
/** Applies the edit to the saved Chart Lab view. ranges = the range buttons this period offers. */
export function editLab(view, e, { inhouse = true } = {}) {
  const v = { ...view, plain: true };
  if (e.clear) return { ...v, ema: false, sma: false, mma: false, sr: false, vp: false, rsi: false, rscPane: false, macd: false, fib: false, pat: false, studies: { mas: [] } };
  Object.assign(v, e.lab); if (!inhouse) v.mma = false;
  const st = { ...(v.studies || {}) }; for (const [k, on] of Object.entries(e.studies)) st[k] = { ...(st[k] || {}), on };
  let mas = [...(st.mas || [])];
  for (const m of e.mas) { if (m.on) { if (!mas.some((x) => x.n === m.n && x.kind === m.kind)) mas.push({ id: `m${m.kind}${m.n}${mas.length}`, on: true, kind: m.kind, n: m.n, color: ["#38bdf8", "#f59e0b", "#a78bfa", "#22c55e", "#f43f5e"][mas.length % 5], width: 1 }); } else mas = mas.filter((x) => x.n !== m.n); }
  st.mas = mas; v.studies = st; return v;
}
