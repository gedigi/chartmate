import { describe, expect, it } from 'vitest';
import { ema, rsi, sma, stdev } from '../../src/chart/strategies/series';

describe('series helpers', () => {
  it('sma: null until n values, then the mean of the last n', () => {
    expect(sma([1, 2, 3, 4, 5], 3)).toEqual([null, null, 2, 3, 4]);
    expect(sma([], 3)).toEqual([]);
  });

  it('ema: seeded with the sma of the first n values, then smoothed with 2/(n+1)', () => {
    const out = ema([1, 2, 3, 4, 5], 3);
    expect(out.slice(0, 2)).toEqual([null, null]);
    expect(out[2]).toBeCloseTo(2);
    expect(out[3]).toBeCloseTo(2 + 0.5 * (4 - 2));
    expect(out[4]).toBeCloseTo(3 + 0.5 * (5 - 3));
  });

  it('stdev: population standard deviation of the last n values', () => {
    const out = stdev([2, 4, 4, 4, 5, 5, 7, 9], 8);
    expect(out[7]).toBeCloseTo(2);
    expect(out[6]).toBeNull();
  });

  it('rsi: Wilder smoothing; 100 with only gains, 0 with only losses, null during warm-up', () => {
    expect(rsi([1, 2, 3, 4], 2)).toEqual([null, null, 100, 100]);
    expect(rsi([4, 3, 2, 1], 2)).toEqual([null, null, 0, 0]);
    const out = rsi([10, 11, 10, 11, 12], 2);
    // changes: +1, -1, +1, +1; first avg gain 0.5, loss 0.5 → 50; then gain (0.5+1)/2=0.75, loss 0.25 → 75; then 0.875/0.125 → 87.5
    expect(out[2]).toBeCloseTo(50);
    expect(out[3]).toBeCloseTo(75);
    expect(out[4]).toBeCloseTo(87.5);
  });
});
