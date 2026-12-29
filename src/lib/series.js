// Loading instruments as bar series (securities or indices), with caching and
// currency alignment for relative-strength comparisons.
import { getExchangePref, barsForPref, exchangeOptions } from "./exchangePref.js";
import { majorCurrency } from "../../engine/fx.js";
import { countryFamily } from "../../engine/geography.js";
import { fixExtraKey } from "./instruments.js";

const cache = new Map();
export const clearSeriesCache = () => cache.clear();
const memo = (k, f) => { if (!cache.has(k)) cache.set(k, f().catch((e) => { cache.delete(k); throw e; })); return cache.get(k); };

/** ref: {kind:'sec', id} | {kind:'index', key} -> {time, open, high, low, close, volume, currency, label, kind} */
export function loadInstrument(api, ref, d) {
  if (!ref || ref.kind === "off") return Promise.resolve(null); // an option or an unlisted share: its prices are the portfolio's own trades (engine/offRef.js)
  if (ref.kind === "x") {
    return memo(`x:${ref.key}`, async () => {
      let s = await api.extraSeries?.(ref.key);
      if (!s?.dates?.length && fixExtraKey(ref.key) !== ref.key) s = await api.extraSeries?.(fixExtraKey(ref.key));
      if (!s?.dates?.length) return null;
      const c = s.close.map(Number);
      return { kind: "x", key: ref.key, label: s.label || ref.key, currency: s.currency && s.currency.length === 3 ? s.currency : "USD", time: s.dates, open: c, high: c, low: c, close: c, volume: null };
    });
  }
  if (ref.kind === "index") {
    return memo(`i:${ref.key}`, async () => {
      const s = await api.indexSeries(ref.key);
      if (!s) return null;
      const meta = d.indexByKey.get(ref.key);
      return { kind: "index", key: ref.key, label: meta?.name || ref.key, currency: meta?.currencyCode || "USD", time: s.dates, open: s.level, high: s.level, low: s.level, close: s.level, volume: null, n: s.n, nStale: s.nStale };
    });
  }
  // an Indian stock listed on both exchanges can show the other exchange's history when the person chose it (list 44g): the pick is part of the key
  return memo(`s:${ref.id}@${getExchangePref(ref.id) || ""}`, async () => {
    let b = await api.bars(ref.id);
    if (!b) return null;
    const sec = d.secById.get(ref.id);
    let exchange = null, exchangeError = null;
    if (sec?.universe === "india_stocks") {
      const alt = await barsForPref(sec);
      if (alt?.error) exchangeError = alt.error;
      else if (alt) { b = { ...b, time: alt.time, open: alt.open, high: alt.high, low: alt.low, close: alt.close, volume: alt.volume, adjustments: undefined }; exchange = alt.exchange; }
      if (!exchange) exchange = (await exchangeOptions(sec))?.stored || sec.exchange || null;
    }
    return { kind: "sec", id: ref.id, label: sec ? `${sec.symbol} · ${sec.name}` : ref.id, currency: b.currency || sec?.currency || "USD", ...b, exchange, exchangeError };
  });
}

export function loadFx(api, ccy) {
  const { major } = majorCurrency(ccy);
  if (major === "USD") return Promise.resolve(null);
  return memo(`fx:${major}`, () => api.fxSeries(major));
}

/** Closes converted to USD on each bar date (rate on or before the date). */
export async function closesInUsd(api, inst) {
  const { major, divisor } = majorCurrency(inst.currency);
  if (major === "USD" && divisor === 1) return inst.close;
  const fx = await loadFx(api, inst.currency);
  if (!fx) return inst.close.map((c) => c / divisor);
  const out = new Array(inst.time.length);
  let j = 0;
  for (let i = 0; i < inst.time.length; i++) {
    while (j + 1 < fx.dates.length && fx.dates[j + 1] <= inst.time[i]) j++;
    out[i] = (inst.close[i] / divisor) * fx.rate[j];
  }
  return out;
}

/** Bring A and B into one currency: unchanged if they share a major currency, else both USD. */
export async function alignCurrency(api, a, b) {
  const ma = majorCurrency(a.currency).major, mb = majorCurrency(b.currency).major;
  if (ma === mb) return { a: a.close, b: b.close, currency: ma };
  const [ua, ub] = await Promise.all([closesInUsd(api, a), closesInUsd(api, b)]);
  return { a: ua, b: ub, currency: "USD" };
}

/** Default benchmark for a security: its country CW index in local currency. */
export const defaultBenchmark = (sec) => (sec ? { kind: "index", key: `${countryFamily(sec.country)}|LCL|C:${sec.country}`, label: `${sec.country} ${countryFamily(sec.country)} (local)` } : { kind: "index", key: "CW|USD|G", label: "Global CW (USD)" });

/** The benchmark a stock is read against everywhere (stacked screens, Chart lab): BSE 500 for India, S&P 500 for the US,
 *  else its country index. Never the Sensex: the owner's reference for India is the BSE 500. */
export function stockBenchmark(sec, secs) {
  if (!sec) return defaultBenchmark(null);
  if (sec.country === "India") { const b = secs.find((x) => x.symbol === "BSE500"); if (b && b.id !== sec.id) return { kind: "sec", id: b.id, label: "BSE 500" }; }
  if (sec.country === "United States") { const b = secs.find((x) => x.symbol === "^GSPC" && x.assetClass === "Index"); if (b && b.id !== sec.id) return { kind: "sec", id: b.id, label: "S&P 500" }; }
  return defaultBenchmark(sec);
}
