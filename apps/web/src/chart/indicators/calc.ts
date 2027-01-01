import { nyParts } from '@chartmate/shared';

/** Pure indicator calculations (no klinecharts import) — unit-tested in test/indicators/calc.test.ts. */

export interface VwapBar { timestamp: number; high: number; low: number; close: number; volume?: number }
export interface AtrBar { high: number; low: number; close: number }
export interface TwapBar { timestamp: number; open: number; high: number; low: number; close: number }

/**
 * Session TWAP: the running mean of each bar's average price (o+h+l+c)/4, every bar weighted equally (time, not
 * volume), restarting whenever `dayKey(timestamp)` changes. Needs no volume, so it also works where volume is missing.
 */
export function twap(bars: TwapBar[], dayKey: (ts: number) => number): Array<{ twap: number | null }> {
  const out: Array<{ twap: number | null }> = [];
  let key: number | null = null;
  let sum = 0;
  let n = 0;
  for (const b of bars) {
    const k = dayKey(b.timestamp);
    if (k !== key) {
      key = k;
      sum = 0;
      n = 0;
    }
    sum += (b.open + b.high + b.low + b.close) / 4;
    n++;
    out.push({ twap: sum / n });
  }
  return out;
}

/**
 * Session VWAP: cumulative Σ(typical·volume) / Σ(volume) with typical = (h+l+c)/3, restarting whenever
 * `dayKey(timestamp)` changes. Null while the session's cumulative volume is 0 (or volume is missing).
 */
export function vwap(bars: VwapBar[], dayKey: (ts: number) => number): Array<{ vwap: number | null }> {
  const out: Array<{ vwap: number | null }> = [];
  let key: number | null = null;
  let pv = 0;
  let vol = 0;
  for (const b of bars) {
    const k = dayKey(b.timestamp);
    if (k !== key) {
      key = k;
      pv = 0;
      vol = 0;
    }
    const v = b.volume ?? 0;
    pv += ((b.high + b.low + b.close) / 3) * v;
    vol += v;
    out.push({ vwap: vol > 0 ? pv / vol : null });
  }
  return out;
}

/**
 * Running sums over a sliding time window: for each bar, the bars whose timestamp is within `windowMs` before it (the
 * bar itself included), i.e. `timestamp > bar.timestamp - windowMs`. Bars must be in time order.
 */
function slidingSums<B extends { timestamp: number }>(bars: B[], windowMs: number, add: (b: B, sign: 1 | -1) => void, read: () => void): void {
  let start = 0;
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i]!;
    add(b, 1);
    while (start < i && bars[start]!.timestamp <= b.timestamp - windowMs) add(bars[start++]!, -1);
    read();
  }
}

/**
 * Rolling VWAP over the last `windowMs` (e.g. 30 days): Σ(typical·volume) / Σ(volume) of the bars in the window,
 * typical = (h+l+c)/3, across sessions. Null while the window holds no volume.
 */
export function rollingVwap(bars: VwapBar[], windowMs: number): Array<{ vwap: number | null }> {
  const out: Array<{ vwap: number | null }> = [];
  let pv = 0;
  let vol = 0;
  slidingSums(bars, windowMs, (b, sign) => {
    const v = b.volume ?? 0;
    pv += sign * ((b.high + b.low + b.close) / 3) * v;
    vol += sign * v;
  }, () => { out.push({ vwap: vol > 0 ? pv / vol : null }); });
  return out;
}

/** Rolling TWAP over the last `windowMs`: the mean of the bars' (o+h+l+c)/4 in the window, across sessions. */
export function rollingTwap(bars: TwapBar[], windowMs: number): Array<{ twap: number | null }> {
  const out: Array<{ twap: number | null }> = [];
  let sum = 0;
  let n = 0;
  slidingSums(bars, windowMs, (b, sign) => {
    sum += sign * ((b.open + b.high + b.low + b.close) / 4);
    n += sign;
  }, () => { out.push({ twap: n > 0 ? sum / n : null }); });
  return out;
}

/**
 * Average True Range with Wilder smoothing.
 * TR = max(h−l, |h−prevC|, |l−prevC|) (first bar: h−l). The first ATR (at index period−1) is the mean of
 * the first `period` TRs; then ATR = (prevATR·(period−1) + TR) / period.
 */
export function atr(bars: readonly AtrBar[], period: number): Array<{ atr: number | null }> {
  const out: Array<{ atr: number | null }> = [];
  const p = Math.max(1, Math.floor(period));
  let prevClose: number | null = null;
  let sum = 0;
  let prev: number | null = null;
  bars.forEach((b, i) => {
    const tr = prevClose === null
      ? b.high - b.low
      : Math.max(b.high - b.low, Math.abs(b.high - prevClose), Math.abs(b.low - prevClose));
    prevClose = b.close;
    if (i < p - 1) {
      sum += tr;
      out.push({ atr: null });
    } else if (i === p - 1) {
      prev = (sum + tr) / p;
      out.push({ atr: prev });
    } else {
      prev = ((prev as number) * (p - 1) + tr) / p;
      out.push({ atr: prev });
    }
  });
  return out;
}

/** New York calendar date of `ts` as yyyymmdd (DST-aware) — session key for stocks and baskets. */
export function nyDayKey(ts: number): number {
  const p = nyParts(ts);
  return p.y * 10000 + p.m * 100 + p.d;
}

/** UTC calendar day number of `ts` — session key for crypto. */
export function utcDayKey(ts: number): number {
  return Math.floor(ts / 86_400_000);
}
