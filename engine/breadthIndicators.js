// Market-breadth indicators derived from the stored breadth record (advancers, decliners, new highs / lows,
// % above averages, up / down volume, simplified Bullish Percent). All arrays align with rec.dates.
// Volume-based ones are null on records written before up / down volume was stored (they fill after the next engine run).
const num = (v) => typeof v === "number" && Number.isFinite(v);
const ema = (x, n) => { const k = 2 / (n + 1), out = new Array(x.length).fill(null); let prev = null; for (let i = 0; i < x.length; i++) { if (!num(x[i])) continue; prev = prev == null ? x[i] : x[i] * k + prev * (1 - k); out[i] = prev; } return out; };
const sma = (x, n) => x.map((_, i) => { if (i < n - 1) return null; let s = 0; for (let j = i - n + 1; j <= i; j++) { if (!num(x[j])) return null; s += x[j]; } return s / n; });

export function breadthIndicators(rec) {
  const L = rec?.dates?.length || 0; if (!L) return null;
  const adv = rec.adv, dec = rec.dec, nh = rec.newHigh, nl = rec.newLow;
  const hasVol = rec.upVol && rec.upVol.some((x) => x > 0);
  const net = adv.map((a, i) => (a + dec[i] > 0 ? ((a - dec[i]) / (a + dec[i])) * 1000 : 0));
  const e19 = ema(net, 19), e39 = ema(net, 39);
  const mcclellan = e19.map((x, i) => (num(x) && num(e39[i]) ? x - e39[i] : null));
  let s = 0; const summation = mcclellan.map((x) => (num(x) ? (s += x) : null));
  const adRatio = adv.map((a, i) => (dec[i] > 0 ? a / dec[i] : null));
  const frac = adv.map((a, i) => (a + dec[i] > 0 ? a / (a + dec[i]) : null)), z = ema(frac, 10);
  const thrust = z.map((x, i) => { if (!num(x) || x <= 0.615) return false; for (let j = Math.max(0, i - 10); j < i; j++) if (num(z[j]) && z[j] < 0.4) return true; return false; });
  const hl = nh.map((h, i) => (h + nl[i] > 0 ? (100 * h) / (h + nl[i]) : null)), highLow = sma(hl.map((x) => (num(x) ? x : 50)), 10);
  const nhnl = nh.map((h, i) => h - nl[i]);
  const udRatio = hasVol ? rec.upVol.map((u, i) => (rec.dnVol[i] > 0 ? u / rec.dnVol[i] : null)) : null;
  // each day's net up volume as a % of that day's volume, added up. Raw volumes add rupiah penny stocks to US mega caps and once read 6.43e14.
  let cv = 0; const cvi = hasVol ? rec.upVol.map((u, i) => { const t = u + rec.dnVol[i]; return t > 0 ? (cv += (100 * (u - rec.dnVol[i])) / t) : cv; }) : null;
  const trin = hasVol ? adv.map((a, i) => (dec[i] > 0 && rec.dnVol[i] > 0 && rec.upVol[i] > 0 ? (a / dec[i]) / (rec.upVol[i] / rec.dnVol[i]) : null)) : null;
  return { dates: rec.dates, adLine: rec.adLine, adRatio, mcclellan, summation, zweig: z, zweigThrust: thrust, highLow, nhnl, bpi: rec.bpi || null, trin, udRatio, cvi, participation: rec.pct50, hasVol };
}
