// Fixed-point decimals for the PMS backend (blueprint 2.2: no binary floating point for money, quantity, price or rates).
// A Dec is an immutable BigInt scaled by 10^18. Intermediate results keep 18 decimals; rounding happens only where a caller
// asks for it (`round(dp)`), i.e. at a currency posting or display boundary.
const SCALE_DIGITS = 18;
const SCALE = 10n ** BigInt(SCALE_DIGITS);
const NUM_RE = /^[+-]?(\d+\.?\d*|\.\d+)$/;

export class Dec {
  constructor(raw) { this.raw = raw; Object.freeze(this); }
  static of(x) {
    if (x instanceof Dec) return x;
    if (typeof x === "bigint") return new Dec(x * SCALE);
    if (typeof x === "number") {
      if (!Number.isFinite(x)) throw new RangeError("decimal: number is not finite");
      return Dec.of(x.toFixed(SCALE_DIGITS).replace(/\.?0+$/, "") || "0");
    }
    if (typeof x !== "string") throw new TypeError(`decimal: cannot read ${typeof x}`);
    const s = x.trim().replace(/,/g, "");
    if (!NUM_RE.test(s)) throw new RangeError(`decimal: "${x}" is not a number`);
    let neg = false, t = s;
    if (t[0] === "-" || t[0] === "+") { neg = t[0] === "-"; t = t.slice(1); }
    const [i, f = ""] = t.split(".");
    const frac = (f + "0".repeat(SCALE_DIGITS)).slice(0, SCALE_DIGITS);
    // digits beyond 18 decimals are rounded half-even rather than silently cut
    let raw = BigInt(i || "0") * SCALE + BigInt(frac || "0");
    if (f.length > SCALE_DIGITS) {
      const rest = f.slice(SCALE_DIGITS), first = Number(rest[0]);
      const tail = /[1-9]/.test(rest.slice(1));
      if (first > 5 || (first === 5 && (tail || (raw & 1n)))) raw += 1n;
    }
    return new Dec(neg ? -raw : raw);
  }
  add(o) { return new Dec(this.raw + Dec.of(o).raw); }
  sub(o) { return new Dec(this.raw - Dec.of(o).raw); }
  mul(o) { return new Dec(divRound(this.raw * Dec.of(o).raw, SCALE)); }
  div(o) { const d = Dec.of(o); if (d.raw === 0n) throw new RangeError("decimal: division by zero"); return new Dec(divRound(this.raw * SCALE, d.raw)); }
  neg() { return new Dec(-this.raw); }
  abs() { return this.raw < 0n ? this.neg() : this; }
  sign() { return this.raw === 0n ? 0 : this.raw < 0n ? -1 : 1; }
  isZero() { return this.raw === 0n; }
  cmp(o) { const r = Dec.of(o).raw; return this.raw < r ? -1 : this.raw > r ? 1 : 0; }
  eq(o) { return this.cmp(o) === 0; }
  lt(o) { return this.cmp(o) < 0; }
  gt(o) { return this.cmp(o) > 0; }
  lte(o) { return this.cmp(o) <= 0; }
  gte(o) { return this.cmp(o) >= 0; }
  min(o) { const d = Dec.of(o); return this.lte(d) ? this : d; }
  max(o) { const d = Dec.of(o); return this.gte(d) ? this : d; }
  /** Round to `dp` decimals. mode: "even" (banker's, default), "up" (away from zero on .5) or "floor" / "ceil". */
  round(dp = 2, mode = "even") {
    if (dp >= SCALE_DIGITS) return this;
    const unit = 10n ** BigInt(SCALE_DIGITS - dp);
    return new Dec(divRound(this.raw, unit, mode) * unit);
  }
  /** Decimal string; with `dp` the value is rounded and padded to exactly that many places. */
  toString(dp) {
    const v = dp == null ? this : this.round(dp);
    const neg = v.raw < 0n, a = neg ? -v.raw : v.raw;
    const whole = a / SCALE;
    let frac = (a % SCALE).toString().padStart(SCALE_DIGITS, "0");
    frac = dp == null ? frac.replace(/0+$/, "") : frac.slice(0, dp);
    return `${neg && (whole !== 0n || /[1-9]/.test(frac)) ? "-" : ""}${whole}${frac ? "." + frac : ""}`;
  }
  toNumber() { return Number(this.toString()); }
  toJSON() { return this.toString(); }
}

function divRound(n, d, mode = "even") {
  const q = n / d, r = n % d;
  if (r === 0n) return q;
  const neg = (n < 0n) !== (d < 0n), twice = (r < 0n ? -r : r) * 2n, dd = d < 0n ? -d : d;
  if (mode === "floor") return neg ? q - 1n : q;
  if (mode === "ceil") return neg ? q : q + 1n;
  const up = twice > dd || (twice === dd && (mode === "up" || (q & 1n) !== 0n));
  return up ? (neg ? q - 1n : q + 1n) : q;
}

export const D = (x) => Dec.of(x);
export const ZERO = Dec.of(0);
export const sum = (xs) => xs.reduce((a, x) => a.add(x), ZERO);

/** Decimal places a currency posts in (ISO 4217 minor units; the common zero- and three-decimal ones). */
const MINOR = { JPY: 0, KRW: 0, VND: 0, CLP: 0, ISK: 0, HUF: 2, KWD: 3, BHD: 3, OMR: 3, JOD: 3, TND: 3 };
export const currencyDp = (ccy) => (ccy && MINOR[String(ccy).toUpperCase()] != null ? MINOR[String(ccy).toUpperCase()] : 2);
/** Round an amount at a currency posting boundary. */
export const money = (x, ccy) => Dec.of(x).round(currencyDp(ccy));
