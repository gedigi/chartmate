import { nyDayKey, twap, utcDayKey } from '../calc';
import type { CustomIndicator, IndicatorExtendData } from '../types';

/**
 * Session TWAP (time-weighted average price) on the price pane: the running mean of each bar's (o+h+l+c)/4, every
 * bar counted equally. Sessions reset like VWAP's: on intraday charts on the New York calendar date for stocks and
 * stock-only baskets and on the UTC date for crypto and baskets holding crypto (`utcDays`); on 1D and longer
 * timeframes it spans the whole loaded series. The chart adapter supplies asset class and timeframe via `extendData`.
 */
const indicator: CustomIndicator = {
  template: {
    name: 'TWAP',
    shortName: 'TWAP',
    series: 'price',
    calcParams: [],
    figures: [{ key: 'twap', title: 'TWAP: ', type: 'line' }],
    styles: { lines: [{ style: 'solid', smooth: false, size: 1, dashedValue: [2, 2] }] }, // color: palette slot 4 (pink), set by the chart adapter per theme
    calc: (dataList, ind) => {
      const ext = ind.extendData as IndicatorExtendData | undefined;
      if (ext?.intraday === false) return twap(dataList, () => 0);
      return twap(dataList, ext?.assetClass === 'crypto' || ext?.utcDays === true ? utcDayKey : nyDayKey);
    },
  },
  catalog: {
    name: 'TWAP', label: 'TWAP (session, intraday)', pane: 'main', defaultParams: [], paramLabels: [], lines: ['TWAP'],
    lineSlots: [4], // pink: apart from VWAP's blue (slot 5) and the first moving averages and Bollinger Bands (slots 0-3)
    description: 'Time-weighted average price: each bar counts equally (no volume). Resets each session on intraday charts; on 1D and longer timeframes it spans the whole loaded series.',
  },
};

export default indicator;
