import { rollingVwap, vwap } from '../calc';
import { DAYS_PARAM, daysChipLabel, daysTooltip, sessionKey, windowMs } from '../sessionAverages';
import type { CustomIndicator, IndicatorExtendData } from '../types';

/**
 * VWAP on the price pane. By session (days 0, the default): on intraday charts the session resets on the New York
 * calendar date for stocks and stock-only baskets and on the UTC date for crypto and baskets holding crypto
 * (`utcDays`); on 1D and longer timeframes (where every bar is its own session) it is anchored to the first loaded bar
 * instead. With N days: a rolling N-day VWAP on any timeframe (sessionAverages.ts). The chart adapter supplies asset
 * class and timeframe via `extendData`.
 */
const indicator: CustomIndicator = {
  template: {
    name: 'VWAP',
    shortName: 'VWAP',
    series: 'price',
    calcParams: [0], // rolling days; 0: by session (sessionAverages.ts)
    figures: [{ key: 'vwap', title: 'VWAP: ', type: 'line' }],
    styles: { lines: [{ style: 'solid', smooth: false, size: 1, dashedValue: [2, 2] }] }, // color: palette slot 5 (blue), set by the chart adapter per theme
    calc: (dataList, ind) => {
      const window = windowMs(ind.calcParams);
      return window !== null ? rollingVwap(dataList, window) : vwap(dataList, sessionKey(ind.extendData as IndicatorExtendData | undefined));
    },
    createTooltipDataSource: daysTooltip,
  },
  catalog: {
    name: 'VWAP', label: 'VWAP (by session or rolling days)', pane: 'main', ...DAYS_PARAM, lines: ['VWAP'],
    chipLabel: daysChipLabel('VWAP'),
    lineSlots: [5], // blue: apart from the default moving averages (slots 0-3), BOLL 0-2, BBI 0 and TWAP 4
    description: 'Resets each session on intraday charts and spans the whole loaded series on 1D and longer, or set rolling days (e.g. 30) for an N-day VWAP on any timeframe.',
  },
};

export default indicator;
