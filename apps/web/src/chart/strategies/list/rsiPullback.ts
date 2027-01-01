import type { Orders } from '../backtest';
import { strategyIndicator, type StrategyDef } from '../define';
import { rsi, sma } from '../series';

/** Short-term mean reversion in a trend: buy a deeply oversold RSI 2 above the long average, sell the bounce. */
export const rsiPullback: StrategyDef = {
  name: 'STRAT_RSI2',
  label: 'RSI 2 pullback',
  description:
    'Buy a sharp dip in an uptrend: RSI 2 below 10 while the close is above the 200 SMA; exit on a close above the 5 SMA. Shorts mirror (RSI above 90 below the SMA). Best known on stock indexes.',
  params: [
    { label: 'RSI period', default: 2 },
    { label: 'Oversold level', default: 10, decimal: true, min: 0.1, max: 49 },
    { label: 'Trend SMA', default: 200 },
    { label: 'Exit SMA', default: 5 },
  ],
  direction: 0,
  orders(bars, [rsiLen, level, trendLen, exitLen]) {
    const closes = bars.map((b) => b.close);
    const r = rsi(closes, rsiLen!);
    const trend = sma(closes, trendLen!);
    const exit = sma(closes, exitLen!);
    return bars.map((b, i): Orders | undefined => {
      const v = r[i];
      const t = trend[i];
      const x = exit[i];
      if (v == null || t == null || x == null) return undefined;
      const o: Orders = { exitLong: b.close > x, exitShort: b.close < x };
      if (b.close > t && v < level!) o.enterLong = {};
      if (b.close < t && v > 100 - level!) o.enterShort = {};
      return o;
    });
  },
};

export default strategyIndicator(rsiPullback);
