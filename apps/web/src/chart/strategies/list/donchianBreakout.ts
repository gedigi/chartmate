import { atr } from '../../indicators/calc';
import { calcDonchian } from '../../indicators/custom/donchian';
import type { Orders } from '../backtest';
import { strategyIndicator, type StrategyDef } from '../define';

/** The classic channel breakout: enter on a new N-bar high (low), exit on an M-bar low (high), an ATR stop. */
export const donchianBreakout: StrategyDef = {
  name: 'STRAT_DONCHIAN',
  label: 'Donchian breakout',
  description:
    'The classic trend-following breakout: buy a close above the previous 20-bar high, sell a close below the previous 10-bar low, with a 2 ATR stop. Shorts mirror.',
  params: [
    { label: 'Entry channel', default: 20 },
    { label: 'Exit channel', default: 10 },
    { label: 'ATR period', default: 20 },
    { label: 'Stop (ATR)', default: 2, decimal: true, min: 0.1, max: 100 },
  ],
  direction: 2,
  orders(bars, [entryLen, exitLen, atrLen, stopAtr]) {
    const entry = calcDonchian(bars, entryLen!);
    const exit = calcDonchian(bars, exitLen!);
    const range = atr(bars, atrLen!).map((a) => a.atr);
    return bars.map((b, i): Orders | undefined => {
      const pe = entry[i - 1];
      const px = exit[i - 1];
      const a = range[i];
      if (!pe || !px || pe.upper === null || pe.lower === null || px.upper === null || px.lower === null || a == null) return undefined;
      const o: Orders = { exitLong: b.close < px.lower, exitShort: b.close > px.upper };
      if (b.close > pe.upper) o.enterLong = { stop: b.close - stopAtr! * a };
      if (b.close < pe.lower) o.enterShort = { stop: b.close + stopAtr! * a };
      return o;
    });
  },
};

export default strategyIndicator(donchianBreakout);
