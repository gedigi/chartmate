import type { Orders } from '../backtest';
import { strategyIndicator, type StrategyDef } from '../define';
import { sma } from '../series';

/** Fast / slow simple moving average crossover, always in the market's direction once it crosses. */
export const maCrossover: StrategyDef = {
  name: 'STRAT_MA_CROSS',
  label: 'Moving average crossover',
  description:
    'Buy when the fast simple moving average crosses above the slow one (the 50 / 200 "golden cross"), exit when it crosses back below. Shorts mirror.',
  params: [
    { label: 'Fast SMA', default: 50 },
    { label: 'Slow SMA', default: 200 },
  ],
  direction: 0,
  orders(bars, [fastLen, slowLen]) {
    const closes = bars.map((b) => b.close);
    const fast = sma(closes, fastLen!);
    const slow = sma(closes, slowLen!);
    return bars.map((_, i): Orders | undefined => {
      const f = fast[i];
      const s = slow[i];
      const pf = fast[i - 1];
      const ps = slow[i - 1];
      if (f == null || s == null || pf == null || ps == null) return undefined;
      const crossUp = pf <= ps && f > s;
      const crossDown = pf >= ps && f < s;
      const o: Orders = { exitLong: crossDown, exitShort: crossUp };
      if (crossUp) o.enterLong = {};
      if (crossDown) o.enterShort = {};
      return o;
    });
  },
};

export default strategyIndicator(maCrossover);
