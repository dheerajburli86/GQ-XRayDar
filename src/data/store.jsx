// App-wide data: security master, screen rows, index catalogue and regimes,
// loaded once from whichever data source is configured, plus user settings.
import { setEtfAum } from "../lib/etfAum.js";
import { createContext, startTransition, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { labelIndexSecurity } from "../lib/currencyLabel.js";
import { getApi, onProgress, DATA_SOURCE } from "./api.js";
import { layerFlat } from "../../engine/screenRow.js";
import { packRows, flatReader, addColumns } from "./pack.js";
import { usePersistent } from "../lib/storage.js";
import { mergeExtras } from "../../engine/rowExtras.js";
import { splitFromParts } from "../../engine/scoring.js";
import { METHODOLOGY } from "../../engine/methodology.js";
import { clearSeriesCache } from "../lib/series.js";
import { inHomeCurrency } from "../../engine/homeCurrency.js";
import { idbSet, idbLatest } from "../lib/idbCache.js";

const PARTS = ["technical", "relative", "participation", "fundamentals", "timeframe"];
const Ctx = createContext(null);
export const useData = () => useContext(Ctx);

export const DEFAULT_SETTINGS = {
  theme: "dark", ccy: "USD", family: "CW", relative: false, horizon: "3M", tf: "W", capFilter: "All",
  benchmark: "country", market: "India", inrUnit: "cr", scoreWeights: METHODOLOGY.scoring.weights,
};

export function DataProvider({ children }) {
  const api = getApi();
  const [state, setState] = useState({ phase: "loading", progress: null, error: null });
  const [base, setBase] = useState(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [aumTick, setAumTick] = useState(0);
  const [settings, setSettings] = usePersistent("settings", DEFAULT_SETTINGS);
  const s = useMemo(() => ({ ...DEFAULT_SETTINGS, ...settings }), [settings]);

  useEffect(() => onProgress((p) => setState((x) => ({ ...x, progress: p }))), []);
  useEffect(() => {
    let alive = true;
    // a bundle (security master, screen rows, index catalogue, regimes) -> the shared app state
    const build = (info, bundle) => {
      const { packed, idx, regimes } = bundle;
      const secs = bundle.secs.map((x) => labelIndexSecurity(inHomeCurrency(x))); // each index name carries its currency (item 19)
      const secById = new Map(secs.map((x) => [x.id, x]));
      // technical / fundamental / combined scores (engine/scoring.js splitFromParts), once per run, as columns of their own
      if (!packed.cols.scoreTech) addColumns(packed, PARTS.map((k) => `score_${k}`), ["scoreTech", "scoreFund", "scoreCombined", "scoreBasis"], (v) => { const sp = splitFromParts(Object.fromEntries(PARTS.map((k, i) => [k, v[i]]))); return [sp.technical, sp.fundamental, sp.combined, sp.combinedBasis]; });
      const rows = [], flatAt = flatReader(packed);
      for (let i = 0; i < packed.ids.length; i++) { const sec = secById.get(packed.ids[i]); if (sec) rows.push({ id: sec.id, sec, flat: flatAt(i), rsRank: packed.rs[i] }); }
      const indexByKey = new Map(idx.map((m) => [m.key, m]));
      const countries = [...new Set(secs.map((x) => x.country).filter(Boolean))].sort();
      const regions = [...new Set(secs.map((x) => x.region).filter(Boolean))].sort();
      const classifications = [...new Set(secs.map((x) => x.classification).filter(Boolean))].sort();
      // published sectors (FinXray-style for India / US) plus the GICS sectors the cross-market (Global / region) scopes use
      const sectors = [...new Set(secs.flatMap((x) => [x.sector, x.gicsSector]).filter((v) => v && v !== "Others"))].sort();
      return { info, secs, secById, rows, rowById: new Map(rows.map((r) => [r.id, r])), indices: idx, indexByKey, regimes, countries, regions, classifications, sectors };
    };
    (async () => {
      let shownStale = false;
      try {
        if (reloadKey) { await api.clearCache?.(); clearSeriesCache(); }
        // First open after a new engine run: show the previous run's bundle at once (it carries its own run info)
        // and swap in the new one when it has downloaded, instead of a blank loading screen for the whole download.
        await new Promise((r) => { requestAnimationFrame(() => setTimeout(r)); setTimeout(r, 400); }); // the opening page is drawn first
        const stale = DATA_SOURCE === "supabase" && !reloadKey ? await idbLatest() : null;
        if (stale?.value?.info && alive) {
          setBase(build(stale.value.info, stale.value));
          setState({ phase: "ready", progress: null, error: null, refreshing: true });
          shownStale = true;
        }
        const info = await api.info();
        // the startup tables only change when the engine finishes a new run, so they are cached per run
        const ck = DATA_SOURCE === "supabase" && info.run?.runId ? `bundle:${info.run.runId}:${info.run.finished || ""}` : null;
        let bundle = ck && !reloadKey ? (stale?.key === ck ? stale.value : null) : null;
        if (shownStale && stale.key === ck && alive) { setState({ phase: "ready", progress: null, error: null }); return; }
        if (!bundle) {
          const [secs, srows, idx, regimes] = await Promise.all([api.securities(), api.screenRows(), api.indexList(), api.regimes()]);
          bundle = { info, secs, packed: await packRows(srows.filter((r) => r.flat), info.screenKeys), idx, regimes };
          if (ck) idbSet(ck, bundle);
        }
        if (!alive) return;
        setBase(build(info, bundle));
        setState({ phase: "ready", progress: null, error: null });
      } catch (e) {
        // a failed refresh behind an already-shown bundle keeps the page usable and says so
        if (alive) setState(shownStale ? { phase: "ready", progress: null, error: null, refreshing: false, refreshError: e } : { phase: "error", progress: null, error: e });
      }
    })();
    return () => { alive = false; };
  }, [api, reloadKey]);

  // delivery, promoter pledge and the latest result (India) join the rows when they arrive; the page never waits for them
  const [extras, setExtras] = useState(null);
  useEffect(() => {
    if (!base || !api?.rowExtras) return undefined;
    let on = true;
    Promise.resolve(api.rowExtras()).then((x) => { if (on && x) startTransition(() => setExtras(x)); }).catch(() => {});
    return () => { on = false; };
  }, [base, api]);
  const splitRows = useMemo(() => mergeExtras(base ? base.rows : [], extras), [base, extras]);
  // composite score under the user's weights (components are stored per row). Keyed on the weights' VALUES: the
  // settings object is re-read from storage on every change, so its identity changes even when the weights do not.
  const swKey = JSON.stringify(s.scoreWeights || {});
  const rows = useMemo(() => {
    const w = JSON.parse(swKey);
    const def = METHODOLOGY.scoring.weights;
    const same = Object.keys(def).every((k) => (w[k] ?? def[k]) === def[k]);
    if (same) return splitRows;
    return splitRows.map((r) => {
      let tot = 0, ws = 0;
      for (const k of PARTS) {
        const v = r.flat[`score_${k}`];
        if (v == null) continue;
        tot += (w[k] || 0) * v; ws += w[k] || 0;
      }
      return { ...r, flat: layerFlat(r.flat, { score: ws ? Math.round(tot / ws) : null }) };
    });
  }, [splitRows, swKey]);

  // ETF AUM, for the size column of every table (loaded after the main data, never blocks it)
  useEffect(() => {
    if (!base || !api?.etfAum) return undefined;
    let on = true;
    Promise.resolve(api.etfAum()).then((r) => { if (on) { setEtfAum(r); setAumTick((x) => x + 1); } }).catch(() => {});
    return () => { on = false; };
  }, [base, api]);

  // a toggle must paint at once: the settings write is urgent, the re-render of every page that reads it is not
  const setSetting = useCallback((k, v) => startTransition(() => setSettings((old) => ({ ...DEFAULT_SETTINGS, ...old, [k]: v }))), [setSettings]);
  // the lookup must hold the same finished rows as the list (score split, own weights, daily extras), not the bundle's raw ones
  const rowById = useMemo(() => new Map(rows.map((r) => [r.id, r])), [rows]);
  const value = useMemo(() => ({
    api, mode: DATA_SOURCE, state, ...(base || {}), rows, rowById, settings: s,
    reload: () => setReloadKey((k) => k + 1),
    setSetting,
  }), [api, state, base, rows, rowById, s, setSetting, aumTick]); // eslint-disable-line react-hooks/exhaustive-deps
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
