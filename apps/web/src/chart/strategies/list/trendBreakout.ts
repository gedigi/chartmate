import { atr } from '../../indicators/calc';
import { calcDonchian } from '../../indicators/custom/donchian';
import type { Orders } from '../backtest';
import { strategyIndicator, type StrategyDef } from '../define';
import { ema, sma } from '../series';

/** Bars a breakout that ran too far from the EMA stays eligible for a retest of its level. */
export const RETEST_BARS = 5;
/** Bars back the EMA's slope is measured over. */
const SLOPE_BARS = 5;

/**
 * The three-layer trend breakout: trade Donchian breakouts only in the direction of both moving averages, after a
 * base, not too far from the EMA (else wait for a retest), with the stop at the channel's midline, trailed.
 */
export const trendBreakout: StrategyDef = {
  name: 'STRAT_TREND',
  label: 'Trend breakout',
  description:
    'Donchian breakouts in the direction of both moving averages: close above the SMA and EMA above the SMA (rising), a base where the upper band stopped rising, then a close above the previous upper band. Stretched breakouts wait for a retest. Stop at the channel midline (on a retest, the low of the retest bar if lower), trailed along the midline. Shorts mirror.',
  params: [
    { label: 'Trend SMA', default: 200 },
    { label: 'Momentum EMA', default: 50 },
    { label: 'Channel period', default: 20 },
    { label: 'ATR period', default: 14 },
    { label: 'Max extension (ATR)', default: 2, decimal: true, min: 0.1, max: 100 },
    { label: 'Max stop (ATR)', default: 3, decimal: true, min: 0.1, max: 100 },
    { label: 'Base bars', default: 5, min: 0 },
  ],
  direction: 2,
  orders(bars, [smaLen, emaLen, dcLen, atrLen, maxExt, maxStop, base]) {
    const closes = bars.map((b) => b.close);
    const slow = sma(closes, smaLen!);
    const fast = ema(closes, emaLen!);
    const dc = calcDonchian(bars, dcLen!);
    const range = atr(bars, atrLen!).map((a) => a.atr);
    const out: Array<Orders | undefined> = [];
    let longRetest: { level: number; until: number } | null = null;
    let shortRetest: { level: number; until: number } | null = null;
    for (let i = 0; i < bars.length; i++) {
      const b = bars[i]!;
      const s = slow[i];
      const f = fast[i];
      const fPast = fast[i - SLOPE_BARS];
      const prev = dc[i - 1];
      const a = range[i];
      const mid = dc[i]!.middle;
      if (s == null || f == null || fPast == null || !prev || prev.upper === null || prev.lower === null || a == null || mid === null) {
        out.push(undefined);
        continue;
      }
      // The stop trails the midline while the close is on the trade's side of it.
      const o: Orders = {};
      if (mid < b.close) o.trailLong = mid;
      if (mid > b.close) o.trailShort = mid;
      const up = b.close > s && f > s && f > fPast;
      const down = b.close < s && f < s && f < fPast;
      // Base: the previous bar's upper (lower) band has not risen (fallen) over the last `base` bars.
      let flatUp = true;
      let flatDown = true;
      for (let k = 1; k <= base!; k++) {
        const p = dc[i - 1 - k];
        if (!p || p.upper === null || p.lower === null) { flatUp = false; flatDown = false; break; }
        if (p.upper < prev.upper) flatUp = false;
        if (p.lower > prev.lower) flatDown = false;
      }
      // A breakout's stop is the midline; a retest's is the lower (higher) of the midline and the retest bar's low (high).
      let goLong: number | null = null;
      let goShort: number | null = null;
      if (up && b.close > prev.upper && flatUp) {
        if (b.close - f > maxExt! * a) longRetest = { level: prev.upper, until: i + RETEST_BARS };
        else goLong = mid;
      } else if (up && longRetest && i <= longRetest.until && b.low <= longRetest.level && b.close > longRetest.level) {
        goLong = Math.min(mid, b.low);
      }
      if (down && b.close < prev.lower && flatDown) {
        if (f - b.close > maxExt! * a) shortRetest = { level: prev.lower, until: i + RETEST_BARS };
        else goShort = mid;
      } else if (down && shortRetest && i <= shortRetest.until && b.high >= shortRetest.level && b.close < shortRetest.level) {
        goShort = Math.max(mid, b.high);
      }
      if (longRetest && i >= longRetest.until) longRetest = null;
      if (shortRetest && i >= shortRetest.until) shortRetest = null;
      if (goLong !== null && goLong < b.close && b.close - goLong <= maxStop! * a) { o.enterLong = { stop: goLong }; longRetest = null; }
      if (goShort !== null && goShort > b.close && goShort - b.close <= maxStop! * a) { o.enterShort = { stop: goShort }; shortRetest = null; }
      out.push(o);
    }
    return out;
  },
};

export default strategyIndicator(trendBreakout);
