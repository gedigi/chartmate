import { describe, expect, it } from 'vitest';
import { runBacktest, type BtBar, type Orders } from '../../src/chart/strategies/backtest';

const bar = (i: number, o: number, h: number, l: number, c: number): BtBar => ({ timestamp: i * 1000, open: o, high: h, low: l, close: c });
/** Flat bars at `prices` (open = high = low = close). */
const flat = (prices: number[]) => prices.map((p, i) => bar(i, p, p, p, p));
const at = (n: number, map: Record<number, Orders>) => Array.from({ length: n }, (_, i) => map[i]);

describe('runBacktest', () => {
  it('fills a signal at the next bar open and exits at the next open after the exit signal', () => {
    const bars = [bar(0, 10, 10, 10, 10), bar(1, 11, 12, 11, 12), bar(2, 12, 13, 12, 13), bar(3, 14, 14, 14, 14)];
    const r = runBacktest(bars, at(4, { 0: { enterLong: {} }, 1: { exitLong: true } }), { direction: 2, fee: 0 });
    expect(r.trades).toHaveLength(1);
    expect(r.trades[0]).toMatchObject({ side: 'long', entryIndex: 1, entryPrice: 11, exitIndex: 2, exitPrice: 12, exitReason: 'signal' });
    expect(r.trades[0]!.ret).toBeCloseTo(12 / 11 - 1);
    expect(r.stats.totalReturn).toBeCloseTo(12 / 11 - 1);
  });

  it('charges the fee on entry and exit', () => {
    const r = runBacktest(flat([10, 10, 20, 20]), at(4, { 0: { enterLong: {} }, 1: { exitLong: true } }), { direction: 2, fee: 0.01 });
    // entry at 10 (bar 1), exit at 20 (bar 2 open)
    expect(r.trades[0]!.ret).toBeCloseTo(0.99 * 0.99 * 2 - 1);
  });

  it('exits at the stop when the low reaches it, and at the open when the bar gaps through it', () => {
    const bars = [bar(0, 10, 10, 10, 10), bar(1, 10, 10.5, 9.5, 10), bar(2, 10, 10, 8.5, 9), bar(3, 9, 9, 9, 9)];
    const r = runBacktest(bars, at(4, { 0: { enterLong: { stop: 9 } } }), { direction: 2, fee: 0 });
    expect(r.trades[0]).toMatchObject({ exitIndex: 2, exitPrice: 9, exitReason: 'stop' });

    const gap = [bar(0, 10, 10, 10, 10), bar(1, 10, 10, 10, 10), bar(2, 8, 8.5, 7.5, 8), bar(3, 8, 8, 8, 8)];
    const g = runBacktest(gap, at(4, { 0: { enterLong: { stop: 9 } } }), { direction: 2, fee: 0 });
    expect(g.trades[0]).toMatchObject({ exitIndex: 2, exitPrice: 8, exitReason: 'stop' });
  });

  it('skips an entry whose stop is already past the fill price', () => {
    const r = runBacktest(flat([10, 9, 9]), at(3, { 0: { enterLong: { stop: 9.5 } } }), { direction: 2, fee: 0 });
    expect(r.trades).toHaveLength(0);
  });

  it('ratchets a trailing stop and never loosens it', () => {
    const bars = flat([10, 10, 11, 12, 12, 11]);
    const r = runBacktest(bars, at(6, { 0: { enterLong: { stop: 8 } }, 1: { trailLong: 9 }, 2: { trailLong: 10 }, 3: { trailLong: 9.5 } }), { direction: 2, fee: 0 });
    expect(r.stops.slice(1, 5)).toEqual([8, 9, 10, 10]);
  });

  it('mirrors shorts: profit when price falls, stop above', () => {
    const bars = [bar(0, 10, 10, 10, 10), bar(1, 10, 10, 10, 10), bar(2, 9, 9, 8, 8), bar(3, 8, 8, 8, 8), bar(4, 8, 11, 8, 10)];
    const r = runBacktest(bars, at(5, { 0: { enterShort: { stop: 10.5 } }, 2: { trailShort: 9 } }), { direction: 2, fee: 0 });
    expect(r.trades[0]).toMatchObject({ side: 'short', entryPrice: 10, exitIndex: 4, exitPrice: 9, exitReason: 'stop' });
    expect(r.trades[0]!.ret).toBeCloseTo(0.1);
  });

  it('filters entries by direction and reverses on an opposite signal when both sides are allowed', () => {
    const orders = at(5, { 0: { enterShort: {} }, 1: { enterLong: {} }, 2: { enterShort: {} } });
    expect(runBacktest(flat([10, 10, 10, 10, 10]), orders, { direction: 0, fee: 0 }).trades.map((t) => t.side)).toEqual(['long']);
    expect(runBacktest(flat([10, 10, 10, 10, 10]), orders, { direction: 1, fee: 0 }).trades.map((t) => t.side)).toEqual(['short']);
    const both = runBacktest(flat([10, 10, 10, 10, 10]), orders, { direction: 2, fee: 0 });
    expect(both.trades.map((t) => [t.side, t.entryIndex, t.exitIndex])).toEqual([['short', 1, 2], ['long', 2, 3], ['short', 3, null]]);
  });

  it('keeps a trade open at the end, marked to market, out of the closed-trade stats', () => {
    const r = runBacktest(flat([10, 10, 15]), at(3, { 0: { enterLong: {} } }), { direction: 2, fee: 0 });
    expect(r.trades[0]).toMatchObject({ exitIndex: null, exitReason: null });
    expect(r.trades[0]!.ret).toBeCloseTo(0.5);
    expect(r.stats.closed).toBe(0);
    expect(r.stats.winRate).toBeNull();
    expect(r.stats.totalReturn).toBeCloseTo(0.5);
    expect(r.stats.exposure).toBeCloseTo(2 / 3);
  });

  it('computes win rate, averages, profit factor, drawdown and buy and hold', () => {
    // trade 1: 10 → 12 (+20%), trade 2: 12 → 9 (−25%)
    const prices = [10, 10, 12, 12, 12, 9, 9];
    const r = runBacktest(flat(prices), at(7, { 0: { enterLong: {} }, 1: { exitLong: true }, 3: { enterLong: {} }, 4: { exitLong: true } }), { direction: 2, fee: 0 });
    expect(r.stats).toMatchObject({ closed: 2, wins: 1, bars: 7, from: 0, to: 6000 });
    expect(r.stats.winRate).toBeCloseTo(0.5);
    expect(r.stats.avgWin).toBeCloseTo(0.2);
    expect(r.stats.avgLoss).toBeCloseTo(-0.25);
    expect(r.stats.profitFactor).toBeCloseTo(0.8);
    expect(r.stats.totalReturn).toBeCloseTo(1.2 * 0.75 - 1);
    expect(r.stats.maxDrawdown).toBeCloseTo(0.25);
    expect(r.stats.buyHold).toBeCloseTo(-0.1);
    expect(r.equity).toHaveLength(7);
  });

  it('has no profit factor without losing trades, and handles no bars', () => {
    const r = runBacktest(flat([10, 10, 11, 11]), at(4, { 0: { enterLong: {} }, 1: { exitLong: true } }), { direction: 2, fee: 0 });
    expect(r.stats.profitFactor).toBeNull();
    const e = runBacktest([], [], { direction: 2, fee: 0 });
    expect(e.trades).toEqual([]);
    expect(e.stats).toMatchObject({ closed: 0, totalReturn: 0, maxDrawdown: 0, buyHold: null, bars: 0, from: null, to: null });
  });
});
