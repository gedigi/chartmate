import { describe, expect, it } from 'vitest';
import { catalogEntry, CATALOG, indicatorLabel, validateParam } from '../../src/chart/indicators/catalog';
import { customIndicatorProblem } from '../../src/chart/indicators/extensions';
import type { BtBar } from '../../src/chart/strategies/backtest';
import { DEFAULT_FEE_PERCENT, runStrategy, strategyIndicator, strategyParams } from '../../src/chart/strategies/define';
import { bollingerReversion } from '../../src/chart/strategies/list/bollingerReversion';
import { donchianBreakout } from '../../src/chart/strategies/list/donchianBreakout';
import { maCrossover } from '../../src/chart/strategies/list/maCrossover';
import { rsiPullback } from '../../src/chart/strategies/list/rsiPullback';
import { trendBreakout } from '../../src/chart/strategies/list/trendBreakout';

const bars = (closes: number[], spread = 0.5): BtBar[] =>
  closes.map((c, i) => ({ timestamp: i * 1000, open: closes[i - 1] ?? c, high: c + spread, low: c - spread, close: c }));
const ALL = [trendBreakout, donchianBreakout, maCrossover, rsiPullback, bollingerReversion];

describe('strategy catalog entries', () => {
  it('are listed as strategies with valid catalog entries, direction and fee params', () => {
    for (const def of ALL) {
      const e = catalogEntry(def.name)!;
      expect(e, def.name).toBeDefined();
      expect(e.kind).toBe('strategy');
      expect(e.pane).toBe('main');
      expect(e.paramLabels.slice(-2)).toEqual(['Direction', 'Fee per side (%)']);
      expect(e.defaultParams.slice(-2)).toEqual([def.direction, DEFAULT_FEE_PERCENT]);
      expect(e.defaultParams.length).toBeLessThanOrEqual(10); // the layout schema keeps at most 10 params
      expect(customIndicatorProblem(strategyIndicator(def))).toBeNull();
    }
    expect(CATALOG.filter((e) => e.kind === 'strategy').map((e) => e.name)).toEqual(ALL.map((d) => d.name));
  });

  it('validates direction as an option and the fee as a decimal that may be 0', () => {
    const n = trendBreakout.params.length;
    expect(validateParam('STRAT_TREND', n, '2')).toBeNull();
    expect(validateParam('STRAT_TREND', n, '3')).toBe('Pick an option');
    expect(validateParam('STRAT_TREND', n + 1, '0')).toBeNull();
    expect(validateParam('STRAT_TREND', n + 1, '0.05')).toBeNull();
    expect(validateParam('STRAT_TREND', n + 1, '-1')).toBe('Must be at least 0');
    expect(validateParam('STRAT_TREND', n + 1, '6')).toBe('Must be at most 5');
    expect(validateParam('STRAT_TREND', 6, '0')).toBeNull(); // base bars may be 0
  });

  it('labels chips with the strategy and its direction', () => {
    expect(indicatorLabel({ name: 'STRAT_TREND', calcParams: catalogEntry('STRAT_TREND')!.defaultParams })).toBe('Trend breakout · long and short');
    expect(indicatorLabel({ name: 'STRAT_RSI2', calcParams: [2, 10, 200, 5, 0, 0.1] })).toBe('RSI 2 pullback · long');
  });

  it('reads the fee as percent and falls back to the defaults for missing params', () => {
    expect(strategyParams(maCrossover, [10, 30, 1, 0.5])).toEqual({ own: [10, 30], direction: 1, fee: 0.005 });
    expect(strategyParams(maCrossover, [])).toEqual({ own: [50, 200], direction: 0, fee: DEFAULT_FEE_PERCENT / 100 });
  });
});

describe('strategy rules', () => {
  it('moving average crossover: enters after the fast average crosses above, exits when it crosses back', () => {
    const closes = [10, 10, 10, 10, 12, 14, 16, 14, 10, 8, 8];
    const { result } = runStrategy(maCrossover, bars(closes), [2, 4, 0, 0]);
    expect(result.trades).toHaveLength(1);
    const t = result.trades[0]!;
    expect(t.side).toBe('long');
    expect(t.entryIndex).toBe(5); // fast crosses at bar 4's close → fills at bar 5's open
    expect(t.exitIndex).not.toBeNull();
  });

  it('donchian breakout: buys a close above the previous high, exits on a close below the previous exit-channel low', () => {
    const closes = [10, 10, 10, 10, 10, 12, 13, 14, 13, 11, 9, 9];
    const { result } = runStrategy(donchianBreakout, bars(closes, 0.1), [4, 2, 2, 50, 0, 0]);
    const t = result.trades[0]!;
    expect(t).toMatchObject({ side: 'long', entryIndex: 6, exitReason: 'signal' });
    expect(t.exitIndex).toBe(10); // the close at 11 (bar 9) is below the previous 2-bar low (13 − 0.1)
  });

  it('RSI 2 pullback: buys a dip above the trend average and sells the bounce above the exit average', () => {
    const closes = [...Array.from({ length: 12 }, (_, i) => 10 + i), 20, 18, 21, 22];
    const { result } = runStrategy(rsiPullback, bars(closes), [2, 20, 10, 2, 0, 0]);
    expect(result.trades[0]).toMatchObject({ side: 'long', entryIndex: 14, exitIndex: 15 });
  });

  it('Bollinger reversion: buys a close below the lower band and exits at the middle band', () => {
    const closes = [10, 10.2, 9.8, 10.1, 9.9, 10, 8, 9, 10.5, 10.5];
    const { result } = runStrategy(bollingerReversion, bars(closes, 0.1), [5, 1.5, 0, 0]);
    expect(result.trades[0]).toMatchObject({ side: 'long', entryIndex: 7 });
    expect(result.trades[0]!.exitIndex).toBe(9);
  });

  it('trend breakout: takes a breakout above the previous upper band only in an uptrend, with the stop at the midline', () => {
    // A long rise (uptrend), a flat base, then a breakout.
    const rise = Array.from({ length: 30 }, (_, i) => 100 + i);
    const base = Array.from({ length: 8 }, () => 129);
    const closes = [...rise, ...base, 131, 132, 133];
    const b = bars(closes, 0.5);
    const { result, marks } = runStrategy(trendBreakout, b, [20, 5, 5, 5, 100, 100, 3, 2, 0]);
    const t = result.trades.find((x) => x.entryIndex === 39);
    expect(t, JSON.stringify(result.trades)).toBeDefined();
    expect(t!.side).toBe('long');
    expect(marks[39]!.stop).not.toBeNull();
    expect(marks[39]!.stop!).toBeLessThan(131);
    // In the same data with shorts only, nothing is taken.
    expect(runStrategy(trendBreakout, b, [20, 5, 5, 5, 100, 100, 3, 1, 0]).result.trades).toHaveLength(0);
  });

  it('trend breakout: a breakout too far from the EMA waits for a retest of the broken level', () => {
    const rise = Array.from({ length: 30 }, (_, i) => 100 + i);
    const base = Array.from({ length: 8 }, () => 129);
    const closes = [...rise, ...base, 140, 135, 131, 134, 135];
    const b = bars(closes, 0.5);
    b[40] = { ...b[40]!, low: 129 }; // trades back to the broken level (129.5) and closes above it
    const { result } = runStrategy(trendBreakout, b, [20, 5, 5, 5, 1, 100, 3, 2, 0]);
    expect(result.trades.map((t) => t.entryIndex)).not.toContain(39);
    expect(result.trades.map((t) => t.entryIndex)).toContain(41);
  });
});
