// What an indicator cannot tell you, shown beside its settings (tracker 18.60.5). Estimates = worked out from candles without tick data; detectors =
// shapes found by fixed rules, which can appear and fail.
const EST = "Estimate: worked out from candles, because trade-by-trade data is not held. Read its direction, not its exact level.";
const RULE = "Found by fixed rules, not a forecast. The newest shape can change or disappear as candles arrive.";
const SMART = "Compares volume with price on whole candles; it cannot see who traded.";
export const STUDY_NOTE = { cvd: EST, demandIdx: `${EST} This is a simplified form of the original.`, udvol: EST, klinger: SMART, iii: SMART, ad: SMART, cmf: SMART, gapo: RULE,
  ...Object.fromEntries(["structure", "fvg", "vcp", "wyckoff", "darvas", "fractals", "zigzag", "pivotHL", "equalHL", "sweeps", "premDisc", "candlesMore", "barsPA", "orderBlocks", "supplyDemand", "autoTrend", "elliott", "harmonic", "gannFan"].map((k) => [k, RULE])),
  mesa: "Assumes prices move in cycles; often they do not.", cycleSine: "Assumes prices move in cycles; often they do not.", timeCycles: "Measures past rhythm in the price; it may not repeat.", volCones: "Shows how much the price has moved in the past, not how much it will." };
delete STUDY_NOTE.gapo;
