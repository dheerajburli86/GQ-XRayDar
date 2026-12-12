"""Weinstein Stage Analysis & Mansfield Relative Strength (GQ XRayDar, from the owner's guide, Dec 2026).

Same rules as XRayDar's engine/weinstein.js, so a stock screened here reads the same as on the dashboard:

* daily OHLCV resampled to weekly W-FRI bars;
* stage on the 30-week SMA, slope over 4 weeks, flat band +/- 0.5%:
  2 = close above a rising SMA, 4 = close below a falling SMA,
  1 = flat SMA after a decline (close 30 weeks ago below the SMA then), else 3;
* Mansfield RS = (RP / SMA52(RP) - 1) x 100 with RP = asset / benchmark x 100, inner-aligned on the week;
* base resistance / support = high.rolling(12).max().shift(1) / low.rolling(12).min().shift(1) (no lookahead);
* Stage 2A breakout, Stage 2B pullback, the stage + RS regime matrix;
* top-down 3-tier gate (market, sector, stock) and the ranking protocol:
  score = 0.6 x stock-vs-market MRS + 0.4 x sector-vs-market MRS, active triggers first.

Rules describe the chart; they are not a forecast.

Usage:
    weekly = resample_to_weekly(daily_df)            # DatetimeIndex, columns open/high/low/close/volume
    res = analyze(stock_daily, market_daily, sector_daily)
    ranked = rank_universe({"ABC": (stock_df, sector_df), ...}, market_df)
"""
from __future__ import annotations

from dataclasses import dataclass

import numpy as np
import pandas as pd


@dataclass
class Params:
    sma_weeks: int = 30
    rs_weeks: int = 52
    base_weeks: int = 12
    slope_weeks: int = 4
    flat_band: float = 0.005
    pullback_band: float = 0.03
    breakout_volume: float = 1.5
    vol_weeks: int = 10
    market_gate: str = "s12"  # "s12": market in Stage 1 or 2 (ranking protocol); "not4": market not in Stage 4


REGIMES = {
    "leader": "Stage 2 Leader",
    "lagging": "Stage 2 Lagging",
    "s1div": "Stage 1 RS Divergence",
    "s1": "Stage 1 Base",
    "s3dist": "Stage 3 Distribution",
    "s3": "Stage 3 Topping",
    "s4lag": "Stage 4 Laggard",
    "s4": "Stage 4 Decline",
}


def resample_to_weekly(df: pd.DataFrame) -> pd.DataFrame:
    """Daily OHLCV (DatetimeIndex) -> weekly W-FRI bars. A close-only frame gets high = low = open = close."""
    df = df.sort_index()
    if "close" not in df.columns:
        raise ValueError("a 'close' column is required")
    df = df.copy()
    for c in ("open", "high", "low"):
        if c not in df.columns:
            df[c] = df["close"]
    agg = {"open": "first", "high": "max", "low": "min", "close": "last"}
    if "volume" in df.columns:
        agg["volume"] = "sum"
    return df.resample("W-FRI").agg(agg).dropna(subset=["close"])


def compute_mansfield_rs(asset_close: pd.Series, benchmark_close: pd.Series, baseline_weeks: int = 52) -> pd.Series:
    """MRS = ((RP / SMA_n(RP)) - 1) * 100 on weekly closes, inner-aligned; reindexed to the asset's weeks."""
    aligned = pd.concat({"asset": asset_close, "bench": benchmark_close}, axis=1).dropna()
    aligned = aligned[aligned["bench"] > 0]
    rp = (aligned["asset"] / aligned["bench"]) * 100.0
    rp_sma = rp.rolling(baseline_weeks, min_periods=baseline_weeks).mean()
    mrs = ((rp / rp_sma) - 1.0) * 100.0
    return mrs.reindex(asset_close.index)


def classify_single_instrument_stage(w: pd.DataFrame, p: Params = Params()) -> pd.DataFrame:
    """Weekly stages (1-4), SMA, slope, base boundaries and relative volume for one instrument."""
    w = w.copy()
    w["sma_30w"] = w["close"].rolling(p.sma_weeks, min_periods=p.sma_weeks).mean()
    w["sma_slope_pct"] = w["sma_30w"] / w["sma_30w"].shift(p.slope_weeks) - 1.0
    w["prior_resistance"] = w["high"].rolling(p.base_weeks, min_periods=4).max().shift(1)
    w["prior_support"] = w["low"].rolling(p.base_weeks, min_periods=4).min().shift(1)
    if "volume" in w.columns:
        avg = w["volume"].rolling(p.vol_weeks, min_periods=p.vol_weeks).mean().shift(1)
        w["rel_volume"] = np.where(avg > 0, w["volume"] / avg, np.nan)
    else:
        w["rel_volume"] = np.nan

    above = w["close"] > w["sma_30w"]
    below = w["close"] < w["sma_30w"]
    rising = w["sma_slope_pct"] > p.flat_band
    falling = w["sma_slope_pct"] < -p.flat_band
    flat = ~rising & ~falling & w["sma_slope_pct"].notna()
    prior_decline = w["close"].shift(p.sma_weeks) < w["sma_30w"].shift(p.sma_weeks)

    stage = np.select(
        [above & rising, below & falling, flat & prior_decline],
        [2, 4, 1],
        default=3,
    ).astype(float)
    stage[w["sma_slope_pct"].isna().to_numpy()] = np.nan
    w["stage"] = stage
    return w


def _regime(stage, mrs, slope) -> str | None:
    if pd.isna(stage):
        return None
    if stage == 2:
        return "leader" if (mrs > 0 and slope > 0) else "lagging"
    if stage == 1:
        return "s1div" if slope > 0 else "s1"
    if stage == 3:
        return "s3dist" if slope < 0 else "s3"
    return "s4lag" if (mrs < 0 and slope < 0) else "s4"


def detect_signals(w: pd.DataFrame, p: Params = Params()) -> pd.DataFrame:
    """Stage 2A breakouts and Stage 2B pullbacks (needs 'mrs' and 'mrs_slope' columns)."""
    w = w.copy()
    rs_ok = w["mrs"] > 0
    w["stage2a_breakout"] = (
        (w["stage"] == 2)
        & (w["close"] > w["prior_resistance"])
        & (w["close"].shift(1) <= w["prior_resistance"].shift(1))
        & rs_ok
        & (w["mrs_slope"] > 0)
        & (w["rel_volume"] >= p.breakout_volume)
    )
    est = (w["stage"].shift(1) == 2) & (w["stage"].shift(2) == 2) & (w["stage"].shift(3) == 2)
    w["stage2b_pullback"] = (
        (w["stage"] == 2)
        & est
        & (w["sma_slope_pct"] > p.flat_band)
        & ((w["low"] - w["sma_30w"]) / w["sma_30w"] <= p.pullback_band)
        & (w["close"] > w["sma_30w"])
        & (w["close"] > w["open"])
        & (w["close"] > w["close"].shift(1))
        & (w["rel_volume"].shift(1) < 1.0)
        & rs_ok
    )
    return w


def top_down(market_stage, sector_stage, sector_mrs, sector_mrs_slope, stage, mrs_m, mrs_m_slope, mrs_s, has_sector, p: Params = Params()) -> dict:
    """Tweak 1 / section 8 gate. Returns the three tier checks, alignment and the leadership score."""
    def ok(v):
        return v is not None and not pd.isna(v)

    market_ok = None if not ok(market_stage) else (market_stage != 4 if p.market_gate == "not4" else market_stage in (1, 2))
    sector_ok = None if not has_sector else bool(sector_stage == 2 and ok(sector_mrs) and sector_mrs > 0 and ok(sector_mrs_slope) and sector_mrs_slope > 0)
    stock_ok = bool(stage == 2 and ok(mrs_m) and mrs_m > 0 and ok(mrs_m_slope) and mrs_m_slope > 0 and (not has_sector or (ok(mrs_s) and mrs_s > 0)))
    score = 0.6 * mrs_m + 0.4 * (sector_mrs if ok(sector_mrs) else 0.0) if ok(mrs_m) else np.nan
    return {
        "market_ok": market_ok,
        "sector_ok": sector_ok,
        "stock_ok": stock_ok,
        "top_down_aligned": market_ok is True and sector_ok is True and stock_ok,
        "score": score,
    }


def analyze(stock_daily: pd.DataFrame, market_daily: pd.DataFrame, sector_daily: pd.DataFrame | None = None, p: Params = Params()) -> dict:
    """Full weekly analysis of one stock against its broad market and its sector index (daily frames in)."""
    w = classify_single_instrument_stage(resample_to_weekly(stock_daily), p)
    mw = classify_single_instrument_stage(resample_to_weekly(market_daily), p)
    sw = classify_single_instrument_stage(resample_to_weekly(sector_daily), p) if sector_daily is not None else None

    w["mrs"] = compute_mansfield_rs(w["close"], mw["close"], p.rs_weeks)
    w["mrs_slope"] = w["mrs"] - w["mrs"].shift(p.slope_weeks)
    if sw is not None:
        w["mrs_sector"] = compute_mansfield_rs(w["close"], sw["close"], p.rs_weeks)
        sw["mrs"] = compute_mansfield_rs(sw["close"], mw["close"], p.rs_weeks)
        sw["mrs_slope"] = sw["mrs"] - sw["mrs"].shift(p.slope_weeks)
    else:
        w["mrs_sector"] = np.nan
    w = detect_signals(w, p)
    w["regime"] = [_regime(s, m, d) for s, m, d in zip(w["stage"], w["mrs"], w["mrs_slope"])]

    last = w.iloc[-1]
    week = w.index[-1]
    m_stage = mw["stage"].get(week, mw["stage"].iloc[-1])
    if sw is not None:
        s_row = sw.loc[week] if week in sw.index else sw.iloc[-1]
        s_stage, s_mrs, s_slope = s_row["stage"], s_row["mrs"], s_row["mrs_slope"]
    else:
        s_stage = s_mrs = s_slope = np.nan
    gate = top_down(m_stage, s_stage, s_mrs, s_slope, last["stage"], last["mrs"], last["mrs_slope"], last["mrs_sector"], sw is not None, p)
    recent = w.tail(52)
    return {
        "weekly": w,
        "as_of": week,
        "stage": last["stage"],
        "regime": REGIMES.get(last["regime"]),
        "stock_vs_market_mrs": last["mrs"],
        "stock_mrs_slope": last["mrs_slope"],
        "stock_vs_sector_mrs": last["mrs_sector"],
        "market_stage": m_stage,
        "sector_stage": s_stage,
        "sector_vs_market_mrs": s_mrs,
        "sector_mrs_slope": s_slope,
        "stage2a_breakout": bool(last["stage2a_breakout"]),
        "stage2b_pullback": bool(last["stage2b_pullback"]),
        "weeks_since_2a": _weeks_since(recent["stage2a_breakout"]),
        "weeks_since_2b": _weeks_since(recent["stage2b_pullback"]),
        **gate,
    }


def _weeks_since(flags: pd.Series):
    hits = np.flatnonzero(flags.to_numpy())
    return int(len(flags) - 1 - hits[-1]) if len(hits) else None


def rank_universe(universe: dict, market_daily: pd.DataFrame, p: Params = Params(), trigger_within: int = 2) -> pd.DataFrame:
    """Ranking protocol (guide section 8).

    universe: {ticker: (stock_daily_df, sector_daily_df_or_None)}.
    Keeps top-down aligned names (step 1 + 2), puts active 2A / 2B triggers first (within `trigger_within` weeks),
    then sorts by the leadership score.
    """
    rows = []
    for ticker, (stock, sector) in universe.items():
        try:
            r = analyze(stock, market_daily, sector, p)
        except (ValueError, KeyError, IndexError):
            continue
        r.pop("weekly")
        rows.append({"ticker": ticker, **r})
    df = pd.DataFrame(rows)
    if df.empty:
        return df
    df = df[df["top_down_aligned"] & (df["stock_vs_sector_mrs"].fillna(1) > 0)]
    trig = (df["weeks_since_2a"].fillna(999) <= trigger_within) | (df["weeks_since_2b"].fillna(999) <= trigger_within)
    df = df.assign(trigger=trig).sort_values(["trigger", "score"], ascending=[False, False])
    return df.reset_index(drop=True)


if __name__ == "__main__":
    # Self-check on a synthetic series: a base, then a steady advance that outruns a flat benchmark.
    idx = pd.bdate_range("2019-01-01", periods=1500)
    rng = np.random.default_rng(7)
    base = np.r_[np.full(600, 100.0), 100 * np.exp(np.cumsum(np.full(900, 0.0012)))] * np.exp(rng.normal(0, 0.004, 1500))
    stock = pd.DataFrame({"close": base, "volume": 1000.0}, index=idx)
    market = pd.DataFrame({"close": 100 * np.exp(rng.normal(0, 0.003, 1500).cumsum() * 0.2)}, index=idx)
    out = analyze(stock, market)
    print({k: v for k, v in out.items() if k != "weekly"})
