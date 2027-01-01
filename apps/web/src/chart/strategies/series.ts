/** Moving-window series used by the strategies (pure; test/strategies/series.test.ts). Null during warm-up. */

export type Series = Array<number | null>;

/** Simple moving average of the last `n` values. */
export function sma(values: readonly number[], n: number): Series {
  const p = Math.max(1, Math.floor(n));
  let sum = 0;
  return values.map((v, i) => {
    sum += v;
    if (i >= p) sum -= values[i - p]!;
    return i >= p - 1 ? sum / p : null;
  });
}

/** Exponential moving average (k = 2 / (n + 1)), seeded with the simple average of the first `n` values. */
export function ema(values: readonly number[], n: number): Series {
  const p = Math.max(1, Math.floor(n));
  const k = 2 / (p + 1);
  let prev: number | null = null;
  let sum = 0;
  return values.map((v, i) => {
    if (prev === null) {
      sum += v;
      if (i < p - 1) return null;
      prev = sum / p;
      return prev;
    }
    prev = prev + k * (v - prev);
    return prev;
  });
}

/** Population standard deviation of the last `n` values. */
export function stdev(values: readonly number[], n: number): Series {
  const p = Math.max(1, Math.floor(n));
  const mean = sma(values, p);
  return values.map((_, i) => {
    const m = mean[i];
    if (m === null || m === undefined) return null;
    let s = 0;
    for (let j = i - p + 1; j <= i; j++) s += (values[j]! - m) ** 2;
    return Math.sqrt(s / p);
  });
}

/** Relative strength index with Wilder smoothing over `n` changes. */
export function rsi(values: readonly number[], n: number): Series {
  const p = Math.max(1, Math.floor(n));
  let gain = 0;
  let loss = 0;
  return values.map((v, i) => {
    if (i === 0) return null;
    const d = v - values[i - 1]!;
    const g = Math.max(0, d);
    const l = Math.max(0, -d);
    if (i < p) {
      gain += g;
      loss += l;
      return null;
    }
    if (i === p) {
      gain = (gain + g) / p;
      loss = (loss + l) / p;
    } else {
      gain = (gain * (p - 1) + g) / p;
      loss = (loss * (p - 1) + l) / p;
    }
    if (loss === 0) return gain === 0 ? 50 : 100;
    return 100 - 100 / (1 + gain / loss);
  });
}
