// Order of the indicator panes under a chart (owner's list 44c / 44d, 17 Dec 2026).
// Default rule: RSI of RSI always sits BELOW the RSI pane it is built from (it used to land above it, because the study panes were
// listed before the "averages of RSI" pane). After that, a person can move any pane up or down; the order is remembered per screen
// (synced doc "chart.paneOrder") and only changes the order: the indicators, their settings and the data are untouched.
import { usePersistent } from "./storage.js";

const base = (k) => String(k).split("~")[0];
const isRsi = (k) => base(k) === "rsi" || base(k) === "avg-rsi";
const isBaseRsi = (p) => isRsi(p.key) && p.chain !== "rsi";
// a chained RSI (an RSI whose input is another RSI) carries chain: "rsi"; the old stand-alone rsi2 pane counts the same
const isRsiOfRsi = (p) => base(p.key) === "rsi2" || p.chain === "rsi";

/** panes: [{ key, ... }] -> the same panes in display order. saved = keys the person has arranged (unknown keys are ignored). */
export function orderPanes(panes, saved = []) {
  let list = (panes || []).slice();
  // RSI of RSI right after the last RSI pane
  const lastRsi = list.reduce((a, p, i) => (isBaseRsi(p) ? i : a), -1);
  if (lastRsi >= 0) {
    const mis = list.filter((p, i) => isRsiOfRsi(p) && i < lastRsi);
    if (mis.length) {
      const rest = list.filter((p) => !mis.includes(p));
      const at = rest.reduce((a, p, i) => (isBaseRsi(p) ? i : a), -1);
      rest.splice(at + 1, 0, ...mis);
      list = rest;
    }
  }
  if (saved?.length) {
    const pos = new Map(saved.map((k, i) => [k, i]));
    const arranged = list.filter((p) => pos.has(p.key)).sort((a, b) => pos.get(a.key) - pos.get(b.key));
    const others = list.filter((p) => !pos.has(p.key));
    // panes the person has not arranged keep their place in the default order after the arranged ones
    list = [...arranged, ...others];
  }
  return list;
}

/** keys with `key` moved one step (dir -1 = up, +1 = down); the same array when it cannot move. */
export function moveKey(keys, key, dir) {
  const i = keys.indexOf(key), j = i + dir;
  if (i < 0 || j < 0 || j >= keys.length) return keys;
  const out = keys.slice(); [out[i], out[j]] = [out[j], out[i]];
  return out;
}

/** const po = usePaneOrder("stock"); po.apply(panes) -> ordered panes; po.mover(ordered, i) -> props for the pane's up / down buttons. */
export function usePaneOrder(ctx) {
  const [all, setAll] = usePersistent("chart.paneOrder", {});
  const saved = all?.[ctx] || [];
  const apply = (panes) => orderPanes(panes, saved);
  const mover = (ordered, i) => {
    const keys = ordered.map((p) => p.key);
    const go = (dir) => setAll({ ...(all || {}), [ctx]: moveKey(keys, keys[i], dir) });
    return { canUp: i > 0, canDown: i < ordered.length - 1, up: () => go(-1), down: () => go(1) };
  };
  return { apply, saved, mover, reset: () => { const o = { ...(all || {}) }; delete o[ctx]; setAll(o); }, arranged: saved.length > 0 };
}
