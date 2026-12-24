// Does one figure read the same on the screens (screen row) and in the API / agent answer (stock())? Compares the two for one stock. Pure.
const near = (a, b) => (a == null && b == null) || (a != null && b != null && (typeof a === "string" || typeof b === "string" ? String(a) === String(b) : Math.abs(a - b) <= Math.max(0.01, Math.abs(a) * 0.0005)));
export const CHECKED = [
  ["close", "Close", (f) => f.close, (s) => s.close], ["asOf", "Data date", (f) => f.asOf, (s) => s.asOf], ["ret1M", "1-month return", (f) => f.ret1M, (s) => s.returnsLocalPct?.["1M"]], ["ret12M", "12-month return", (f) => f.ret12M, (s) => s.returnsLocalPct?.["12M"] ?? s.returnsLocalPct?.["1Y"]],
  ["rsiD", "Daily RSI", (f) => f.rsiD, (s) => s.timeframes?.daily?.rsi], ["rsiW", "Weekly RSI", (f) => f.rsiW, (s) => s.timeframes?.weekly?.rsi], ["score", "AI score", (f) => f.score, (s) => s.score?.total], ["sector", "Sector", (_, sec) => sec.sector, (s) => s.instrument?.sector],
];
export function compareStock(row, answer) {
  const out = [];
  for (const [key, label, fromRow, fromAnswer] of CHECKED) {
    const a = fromRow(row.flat || {}, row.sec), b = fromAnswer(answer);
    if (a === undefined || b === undefined) continue; // one side does not carry it
    if (!near(a, b)) out.push({ key, label, screen: a, api: b });
  }
  return out;
}
