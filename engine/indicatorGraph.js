// Indicator chaining (Technical Specification: dynamic indicator addition, indicator-on-indicator and multi-level chaining).
// Every indicator on a chart is an INSTANCE with its own key (studies.rsi, studies["rsi~a1"], studies.macd, custom moving
// average "ma:<id>") and its own input: a price series, or ONE OUTPUT of another instance, written "ind:<instanceKey>:<output>".
// Nothing here knows "RSI of RSI": any chainable instance can feed any other, to any depth. Pure functions, no browser code.
import { rsi, macd } from "./indicators.js";
import { movingAverage, roc, momentum, cmo, stdDev } from "./studies.js";
import { zScore } from "./studiesMore.js";

export const GRAPH_VERSION = "1.0 dependency graph with lazy topological evaluation, cycle guard, per-output inputs";

const PRICE_LABEL = { close: "Close", open: "Open", high: "High", low: "Low", hl2: "(H+L)/2", hlc3: "(H+L+C)/3", ohlc4: "(O+H+L+C)/4", rsc: "RSC (vs benchmark)" };
const int = (v, d, lo = 1, hi = 2000) => { const x = Math.round(+v); return Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : d; };
const MA_KINDS = ["SMA", "EMA", "WMA", "HMA", "DEMA", "TEMA", "SMMA"];

/** Studies that take ONE series in and give named series out. Add a study here and it can be chained, nothing else changes. */
export const CHAINABLE = {
  rsi: { name: "RSI", outputs: [["value", "RSI"]], desc: (p) => `${int(p.n, 14)}`, compute: (x, p) => ({ value: rsi(x, int(p.n, 14)) }) },
  macd: { name: "MACD", outputs: [["line", "MACD Line"], ["signal", "Signal Line"], ["hist", "Histogram"]], desc: (p) => `${int(p.fast, 12)}, ${int(p.slow, 26)}, ${int(p.signal, 9)}`, compute: (x, p) => { const m = macd(x, int(p.fast, 12), int(p.slow, 26), int(p.signal, 9)); return { line: m.line, signal: m.signal, hist: m.hist }; } },
  ma: { name: "Moving Average", outputs: [["value", "Average"]], desc: (p) => `${String(p.kind || "EMA").toUpperCase()} ${int(p.n, 20)}`, compute: (x, p) => ({ value: movingAverage(String(p.kind || "EMA").toUpperCase(), x, int(p.n, 20)) }) },
  roc: { name: "ROC", outputs: [["value", "ROC"]], desc: (p) => `${int(p.n, 12)}`, compute: (x, p) => ({ value: roc(x, int(p.n, 12)) }) },
  momentum: { name: "Momentum", outputs: [["value", "Momentum"]], desc: (p) => `${int(p.n, 10)}`, compute: (x, p) => ({ value: momentum(x, int(p.n, 10)) }) },
  cmo: { name: "CMO", outputs: [["value", "CMO"]], desc: (p) => `${int(p.n, 9)}`, compute: (x, p) => ({ value: cmo(x, int(p.n, 9)) }) },
  zscore: { name: "Z-score", outputs: [["value", "Z-score"]], desc: (p) => `${int(p.n, 20)}`, compute: (x, p) => ({ value: zScore(x, int(p.n, 20)) }) },
  stddev: { name: "Std deviation", outputs: [["value", "Std deviation"]], desc: (p) => `${int(p.n, 20)}`, compute: (x, p) => ({ value: stdDev(x, int(p.n, 20)) }) },
};
// the study key "ma2" / "ma3" are plain moving averages too
const GROUP = (base) => (/^ma\d?$/.test(base) ? "ma" : base);
const baseOf = (k) => String(k).split("~")[0];
export const customMaKey = (id) => `ma:${id}`;

/** [{ key, base, def, params, source, label, number, on }] every chainable instance in the studies state, in a stable order. */
export function listInstances(studies = {}) {
  const out = [];
  for (const [k, st] of Object.entries(studies || {})) {
    if (k === "mas" || !st || !(st.on || st.hidden)) continue;
    const g = GROUP(baseOf(k));
    if (!CHAINABLE[g]) continue;
    out.push({ key: k, group: g, def: CHAINABLE[g], params: { ...(g === "ma" ? { kind: "EMA", n: 20 } : {}), ...(st.params || {}) }, source: st.params?.source || "close", hidden: !!st.hidden });
  }
  for (const m of Array.isArray(studies.mas) ? studies.mas : []) {
    if (!m || m.on === false || !m.id) continue;
    out.push({ key: customMaKey(m.id), group: "ma", def: CHAINABLE.ma, params: { kind: m.kind || "SMA", n: m.n || 20 }, source: m.source || "close", hidden: false });
  }
  const seen = {};
  for (const i of out) { seen[i.group] = (seen[i.group] || 0) + 1; i.number = seen[i.group]; i.name = `${i.def.name} ${i.number}`; }
  return out;
}

const parseRef = (s) => { const m = /^ind:([^:]+(?::[^:]+)?):([A-Za-z]+)$/.exec(String(s || "")); return m ? { key: m[1], out: m[2] } : null; };
export const refOf = (key, out) => `ind:${key}:${out}`;
export const isRef = (s) => !!parseRef(s);

/** the instance keys a given instance reads from, directly */
const parentOf = (inst) => parseRef(inst.source)?.key || null;

/** Does `key` read (at any depth) from `from`? Used to refuse a circular input and to warn before a delete. */
export function dependsOn(studies, key, from) {
  const byKey = new Map(listInstances(studies).map((i) => [i.key, i]));
  const seen = new Set();
  let cur = byKey.get(key);
  while (cur && !seen.has(cur.key)) {
    seen.add(cur.key);
    const p = parentOf(cur);
    if (!p) return false;
    if (p === from) return true;
    cur = byKey.get(p);
  }
  return false;
}

/** every instance that reads, directly or through others, from `key` (what a delete would break) */
export function dependentsOf(studies, key) {
  return listInstances(studies).filter((i) => i.key !== key && dependsOn(studies, i.key, key));
}

/** the studies state without `key` and without everything built on it (the "delete them too" choice of the spec) */
export function removeWithDependents(studies, key) {
  const gone = new Set([key, ...dependentsOf(studies, key).map((i) => i.key)]);
  const next = { ...studies };
  for (const k of gone) if (k.startsWith("ma:")) { /* custom average */ } else delete next[k];
  if (Array.isArray(studies.mas)) next.mas = studies.mas.filter((m) => !gone.has(customMaKey(m.id)));
  return { studies: next, removed: [...gone] };
}

/** "RSI 2 — RSI 1 (14)" style name of one output of an instance, as shown in the Input Series list. */
export function outputLabel(inst, outKey, byKey) {
  const o = inst.def.outputs.find(([k]) => k === outKey) || inst.def.outputs[0];
  if (inst.def.outputs.length > 1) return `${inst.name} — ${o[1]}`;
  const par = parseRef(inst.source);
  const from = par && byKey.get(par.key) ? shortName(byKey.get(par.key), par.out) : PRICE_LABEL[inst.source] || "Close";
  return `${inst.name} — ${from} (${inst.def.desc(inst.params)})`;
}
const shortName = (inst, out) => (inst.def.outputs.length > 1 ? `${inst.name} ${(inst.def.outputs.find(([k]) => k === out) || inst.def.outputs[0])[1]}` : inst.name);

/** Inputs a new or existing indicator may be built on: [{ value, label, group }]. Price first, then every instance output that
 *  would not make a circle. `selfKey` = the instance being edited ("" for a new one). */
export function listInputs(studies = {}, selfKey = "", { rsc = false, price = ["close", "open", "high", "low"] } = {}) {
  const list = listInstances(studies), byKey = new Map(list.map((i) => [i.key, i]));
  const out = price.map((p) => ({ value: p, label: PRICE_LABEL[p] || p, group: "Price Data" }));
  if (rsc) out.push({ value: "rsc", label: PRICE_LABEL.rsc, group: "Price Data" });
  for (const i of list) {
    if (i.key === selfKey) continue;
    if (selfKey && dependsOn(studies, i.key, selfKey)) continue; // it already reads from us: a circle
    for (const [ok] of i.def.outputs) out.push({ value: refOf(i.key, ok), label: outputLabel(i, ok, byKey), group: "Existing Indicators" });
  }
  return out;
}

/** Display name of an `ind:` input, for pane titles. */
export function describeInput(studies, src) {
  const r = parseRef(src); if (!r) return PRICE_LABEL[src] || src;
  const list = listInstances(studies), byKey = new Map(list.map((i) => [i.key, i]));
  const i = byKey.get(r.key);
  return i ? shortName(i, r.out) : "removed indicator";
}

/** get(src) -> series or null. Evaluates only what is asked, once each (cached), upstream first; a circle or a removed indicator gives null. */
export function makeResolver(studies, price) {
  const byKey = new Map(listInstances(studies).map((i) => [i.key, i]));
  const done = new Map(), busy = new Set();
  const compute = (key) => {
    if (done.has(key)) return done.get(key);
    const inst = byKey.get(key);
    if (!inst || busy.has(key)) return null;
    busy.add(key);
    const x = get(inst.source);
    busy.delete(key);
    const res = x ? inst.def.compute(x, inst.params) : null;
    done.set(key, res);
    return res;
  };
  const get = (src) => {
    if (price[src]) return price[src];
    const r = parseRef(src);
    if (!r) return null;
    const res = compute(r.key);
    return res ? res[r.out] || null : null;
  };
  return get;
}
