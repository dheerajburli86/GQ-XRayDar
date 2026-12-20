// Quality / valuation / momentum cards (owner's list, 20 Dec 2026; the idea is Trendlyne's DVM): three scores 0-100, each
// with ONE plain sentence, built only from numbers the app already computes. Labels are descriptive (strong / middling /
// weak; low / middle / high against its OWN history), never buy / sell. A card with no inputs is "not available".
import { qualityGrade, peZone } from "./fundCharts.js";

export const VERDICT_VERSION = 1;
const num = (v) => typeof v === "number" && Number.isFinite(v);
const band = (s) => (s >= 67 ? "Strong" : s >= 40 ? "Middling" : "Weak");

export function qualityCard(fs) {
  const q = qualityGrade(fs);
  if (!q) return { key: "quality", title: "Quality", score: null, label: "Not available", sentence: "Not enough statements held to grade the business." };
  const have = q.parts.filter((p) => p.points != null).sort((a, b) => b.points - a.points);
  const best = have[0], worst = have[have.length - 1];
  const fmt = (p) => `${p.label.toLowerCase()} ${p.raw.toFixed(p.unit === "×" ? 2 : 1)}${p.unit === "×" ? "×" : "%"}`;
  return { key: "quality", title: "Quality", score: q.score, label: band(q.score), sentence: have.length > 1 ? `Best: ${fmt(best)}. Weakest: ${fmt(worst)}.` : `Based on ${fmt(best)}.`, parts: q.parts };
}

export function valuationCard(pe) {
  const z = peZone(pe);
  if (!z) return { key: "valuation", title: "Valuation", score: null, label: "Not available", sentence: "Not enough earnings history to compare P/E with its own past." };
  // higher score = cheaper against its own history, so all three cards read "higher is better for the holder"
  const score = Math.round((1 - z.rank) * 100);
  const word = z.zone === "low" ? "low" : z.zone === "high" ? "high" : "in the middle";
  return { key: "valuation", title: "Valuation", score, label: z.zone === "low" ? "Low P/E vs own past" : z.zone === "high" ? "High P/E vs own past" : "Middle of own past",
    sentence: `P/E ${z.now.toFixed(1)} is ${word} against its own history (typical ${z.median.toFixed(1)}).${pe.estimated ? " An estimate: per-share earnings are not held." : ""}`, estimated: !!pe.estimated };
}

export function momentumCard(split, rets = {}) {
  const s = split?.technical;
  if (!num(s)) return { key: "momentum", title: "Momentum", score: null, label: "Not available", sentence: "No technical reading yet." };
  const r3 = rets.ret3M, tail = num(r3) ? ` Last 3 months: ${r3 >= 0 ? "+" : ""}${r3.toFixed(1)}%.` : "";
  const text = s >= 67 ? "Trend, relative strength and participation mostly agree on strength." : s >= 40 ? "The trend signals are mixed." : "Trend and relative strength are mostly weak.";
  return { key: "momentum", title: "Momentum", score: s, label: band(s), sentence: text + tail };
}

/** The three cards. A description of what the data shows, not advice. */
export function verdictCards({ fs, pe, split, rets } = {}) {
  return [qualityCard(fs), valuationCard(pe), momentumCard(split, rets)];
}
