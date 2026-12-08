// Cross-asset series (tas_xasset): shared by the Cross-Asset page and the home widget.
import { createClient } from "@supabase/supabase-js";
import { DATA_SOURCE } from "../data/api.js";
import { XASSETS, XASSET_CLASSES } from "../../engine/crossAsset.js";

let cached = null;
export function loadSeries() { cached ||= load().catch((e) => { cached = null; throw e; }); return cached; }

async function load() {
  if (DATA_SOURCE === "demo") {
    // Demo: deterministic random walks with class-level co-movement (DEMO DATA banner is shown).
    let seed = 7; const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    const g = () => Math.sqrt(-2 * Math.log(Math.max(1e-9, rnd()))) * Math.cos(2 * Math.PI * rnd());
    const dates = []; for (let t = Date.parse("2023-01-02"); dates.length < 900; t += 86400000) { const d = new Date(t); if (d.getUTCDay() % 6) dates.push(d.toISOString().slice(0, 10)); }
    const common = {}; for (const c of XASSET_CLASSES) common[c] = dates.map(() => g());
    const mkt = dates.map(() => g());
    return XASSETS.map((a, i) => { let p = 100; const vol = { Equities: 0.011, REITs: 0.013, Commodities: 0.014, Crypto: 0.035, Currencies: 0.005, "Fixed income": 0.006 }[a.cls]; const beta = a.cls === "Equities" || a.cls === "REITs" ? 0.8 : a.cls === "Crypto" ? 0.5 : a.cls === "Fixed income" ? -0.2 : 0.1;
      return { key: a.key, label: a.label, cls: a.cls, source: "demo", dates, close: dates.map((_, k) => (p *= Math.exp(vol * (0.6 * common[a.cls][k] + beta * mkt[k] + 0.5 * g()) + 0.0002 * (i % 3)))) }; });
  }
  const sb = createClient(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_ANON_KEY, { auth: { persistSession: false } });
  const { data, error } = await sb.from("tas_xasset").select("key,label,asset_class,source,currency,dates,close,updated_at");
  if (error) throw new Error(error.message);
  const order = new Map(XASSETS.map((a, i) => [a.key, i]));
  return data.map((r) => ({ key: r.key, label: r.label, cls: r.asset_class, source: r.source, updated: r.updated_at, dates: r.dates, close: r.close })).sort((a, b) => (order.get(a.key) ?? 99) - (order.get(b.key) ?? 99));
}
