// Runs the pattern library off the main thread (the chart-shape replay takes seconds on a few hundred stocks).
import { runPatternLibrary } from "../../engine/patternLibrary.js";

self.onmessage = (e) => {
  const { bars, patterns, opts } = e.data;
  try { self.postMessage({ ok: true, rows: runPatternLibrary(new Map(bars), patterns, opts) }); }
  catch (err) { self.postMessage({ ok: false, error: String(err?.message || err) }); }
};
