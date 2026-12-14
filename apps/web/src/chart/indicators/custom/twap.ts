import { rollingTwap, twap } from '../calc';
import { DAYS_PARAM, daysChipLabel, daysTooltip, sessionKey, windowMs } from '../sessionAverages';
import type { CustomIndicator, IndicatorExtendData } from '../types';

/**
 * Session TWAP (time-weighted average price) on the price pane: the running mean of each bar's (o+h+l+c)/4, every
 * bar counted equally. By session (days 0, the default) it resets like VWAP's: on intraday charts on the New York
 * calendar date for stocks and stock-only baskets and on the UTC date for crypto and baskets holding crypto
 * (`utcDays`); on 1D and longer timeframes it spans the whole loaded series. With N days: a rolling N-day TWAP on any
 * timeframe (sessionAverages.ts). The chart adapter supplies asset class and timeframe via `extendData`.
 */
const indicator: CustomIndicator = {
  template: {
    name: 'TWAP',
    shortName: 'TWAP',
    series: 'price',
    calcParams: [0], // rolling days; 0: by session (sessionAverages.ts)
    figures: [{ key: 'twap', title: 'TWAP: ', type: 'line' }],
    styles: { lines: [{ style: 'solid', smooth: false, size: 1, dashedValue: [2, 2] }] }, // color: palette slot 4 (pink), set by the chart adapter per theme
    calc: (dataList, ind) => {
      const window = windowMs(ind.calcParams);
      return window !== null ? rollingTwap(dataList, window) : twap(dataList, sessionKey(ind.extendData as IndicatorExtendData | undefined));
    },
    createTooltipDataSource: daysTooltip,
  },
  catalog: {
    name: 'TWAP', label: 'TWAP (by session or rolling days)', pane: 'main', ...DAYS_PARAM, lines: ['TWAP'],
    chipLabel: daysChipLabel('TWAP'),
    lineSlots: [4], // pink: apart from VWAP's blue (slot 5) and the first moving averages and Bollinger Bands (slots 0-3)
    description: 'Time-weighted average price: each bar counts equally (no volume). Resets each session on intraday charts and spans the whole loaded series on 1D and longer, or set rolling days (e.g. 30) for an N-day TWAP on any timeframe.',
  },
};

export default indicator;
