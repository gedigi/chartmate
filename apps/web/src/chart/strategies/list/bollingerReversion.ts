import type { Orders } from '../backtest';
import { strategyIndicator, type StrategyDef } from '../define';
import { sma, stdev } from '../series';

/** Mean reversion to the Bollinger middle band: buy a close below the lower band, exit back at the middle. */
export const bollingerReversion: StrategyDef = {
  name: 'STRAT_BOLL_REVERT',
  label: 'Bollinger band reversion',
  description:
    'Buy a close below the lower Bollinger band (20, 2) and exit when the close gets back to the middle band. Shorts mirror above the upper band. Suits range-bound markets; trends run it over.',
  params: [
    { label: 'Period', default: 20 },
    { label: 'Std dev', default: 2, decimal: true, min: 0.1, max: 10 },
  ],
  direction: 0,
  orders(bars, [len, k]) {
    const closes = bars.map((b) => b.close);
    const mid = sma(closes, len!);
    const sd = stdev(closes, len!);
    return bars.map((b, i): Orders | undefined => {
      const m = mid[i];
      const s = sd[i];
      if (m == null || s == null) return undefined;
      const o: Orders = { exitLong: b.close >= m, exitShort: b.close <= m };
      if (b.close < m - k! * s) o.enterLong = {};
      if (b.close > m + k! * s) o.enterShort = {};
      return o;
    });
  },
};

export default strategyIndicator(bollingerReversion);
