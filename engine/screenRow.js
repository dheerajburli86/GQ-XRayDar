// Flat "screen row": every screenable field of one security as a positional
// array, so the whole universe (20k+ securities) loads in one light request
// instead of 20k full snapshots. The full snapshot (with evidence) is fetched
// per security on demand.

import { FIELDS } from "./fields.js";

// Identity fields come from the security master; everything else is flattened.
const IDENTITY = new Set(["wbSector", "wbIndustry", "wbAlso", "wbSource", "symbol", "name", "country", "region", "classification", "sector", "industryGroup", "industry", "subIndustry", "gicsSector", "gicsIndustryGroup", "cap", "capUsd", "currency", "assetClass"]);
export const SCREEN_KEYS = FIELDS.filter((f) => !IDENTITY.has(f.key)).map((f) => f.key);

const rnd = (v) => (typeof v === "number" ? (Number.isFinite(v) ? Math.round(v * 10000) / 10000 : null) : v);

// getters resolved once (a FIELDS.find per key per row was ~10^5 comparisons per security in the nightly run)
let GETTERS = null;
export function buildFlat(fullRow) {
  if (!GETTERS) { const byKey = new Map(FIELDS.map((f) => [f.key, f])); GETTERS = SCREEN_KEYS.map((k) => byKey.get(k).get); }
  return GETTERS.map((get) => {
    const v = get(fullRow);
    return v === undefined ? null : rnd(v);
  });
}

export function decodeFlat(arr, keys = SCREEN_KEYS) {
  const o = {};
  for (let i = 0; i < keys.length; i++) o[keys[i]] = arr[i];
  return o;
}

/** `flat` with some figures added or replaced, whether it is a plain object or the browser's column reader (src/data/pack.js). */
export function layerFlat(flat, add) {
  if (Object.getPrototypeOf(flat) === Object.prototype) return { ...flat, ...add };
  const out = Object.create(flat);
  for (const k of Object.keys(add)) Object.defineProperty(out, k, { value: add[k], enumerable: true, writable: true, configurable: true });
  return out;
}
