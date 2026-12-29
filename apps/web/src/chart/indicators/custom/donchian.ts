import type { CustomIndicator } from '../types';

export interface DonchianResult {
  upper: number | null;
  middle: number | null;
  lower: number | null;
}

/**
 * Donchian channels: the highest high and the lowest low of the last `period` bars (the current one included) and
 * their midpoint; null until there are `period` bars. Monotonic deques keep it linear in the number of bars.
 */
export function calcDonchian(bars: ReadonlyArray<{ high: number; low: number }>, period: number): DonchianResult[] {
  const n = Math.max(1, Math.floor(period));
  const highs: number[] = []; // indices of bars whose highs decrease
  const lows: number[] = []; // indices of bars whose lows increase
  return bars.map((b, i) => {
    while (highs.length > 0 && bars[highs.at(-1)!]!.high <= b.high) highs.pop();
    highs.push(i);
    while (lows.length > 0 && bars[lows.at(-1)!]!.low >= b.low) lows.pop();
    lows.push(i);
    if (highs[0]! <= i - n) highs.shift();
    if (lows[0]! <= i - n) lows.shift();
    if (i < n - 1) return { upper: null, middle: null, lower: null };
    const upper = bars[highs[0]!]!.high;
    const lower = bars[lows[0]!]!.low;
    return { upper, middle: (upper + lower) / 2, lower };
  });
}

/** Donchian channels on the price pane. */
const indicator: CustomIndicator = {
  template: {
    name: 'DC',
    shortName: 'DC',
    calcParams: [20],
    figures: [
      { key: 'upper', title: 'Upper: ', type: 'line' },
      { key: 'middle', title: 'Middle: ', type: 'line' },
      { key: 'lower', title: 'Lower: ', type: 'line' },
    ],
    calc: (dataList, ind) => calcDonchian(dataList, ind.calcParams[0] ?? 20),
  },
  usePricePrecision: true,
  catalog: {
    name: 'DC',
    label: 'Donchian channels',
    pane: 'main',
    defaultParams: [20],
    paramLabels: ['Period'],
    lines: ['Upper', 'Middle', 'Lower'],
    // Orange and pink bands, apart from Bollinger's violet / cyan and VWAP's blue; the midline gold, like Bollinger's
    // middle band and the first moving average.
    lineSlots: [3, 0, 4],
    description: 'The highest high and lowest low of the last N bars, with their midpoint: breakouts and the range a market is trading in.',
  },
};

export default indicator;
