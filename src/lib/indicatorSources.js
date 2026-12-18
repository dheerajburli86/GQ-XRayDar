import { DERIVED_SOURCES } from "../../engine/studies.js";
import { baseKey } from "./chartOverlays.js";

/** [[value, label]] of the derived inputs that exist on the chart now. Exported for tests. */
export function indicatorSources(studies = {}, selfKey = "", current) {
  const act = Object.keys(studies).filter((k) => k !== "mas" && k !== selfKey && studies[k]?.on).map((k) => ({ b: baseKey(k), src: studies[k]?.params?.source }));
  const has = (f) => act.some(f);
  const out = [];
  if (has((a) => a.b === "rsi")) out.push(["rsi", "RSI"]);
  if (has((a) => a.b === "rsi2" || (a.b === "rsi" && (a.src === "rsi" || a.src === "rsi2")))) out.push(["rsi2", "RSI of RSI"]);
  if (has((a) => a.b === "rsc")) out.push(["rsc", "RSC (vs benchmark)"]);
  if (current && DERIVED_SOURCES.some(([v]) => v === current) && !out.some(([v]) => v === current)) out.push(DERIVED_SOURCES.find(([v]) => v === current));
  return out;
}

