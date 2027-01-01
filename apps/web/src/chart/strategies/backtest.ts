/**
 * The strategy backtest engine: pure (no klinecharts), unit-tested in test/strategies/backtest.test.ts.
 *
 * A strategy reads bars up to a bar's close and returns that bar's Orders, which the engine executes at the NEXT
 * bar's open (no look-ahead). One position at a time, fully invested; the fee is charged on entry and on exit.
 */

export interface BtBar { timestamp: number; open: number; high: number; low: number; close: number }

/** What a strategy wants done at the next bar's open, decided at a bar's close. */
export interface Orders {
  /** Open a long position (ignored while long; reverses a short). `stop`: its initial protective stop. */
  enterLong?: { stop?: number };
  enterShort?: { stop?: number };
  /** Close a long position at the next open. */
  exitLong?: boolean;
  exitShort?: boolean;
  /** Trailing stop candidate for an open long (the stop only ever moves up). */
  trailLong?: number;
  /** Trailing stop candidate for an open short (the stop only ever moves down). */
  trailShort?: number;
}

/** Which entries are taken: 0 long only, 1 short only, 2 both. */
export type Direction = 0 | 1 | 2;
export const DIRECTION_LABELS = ['Long only', 'Short only', 'Long and short'] as const;

export interface BacktestOptions {
  direction: Direction;
  /** Fee per side, as a fraction of the traded value (0.001 = 0.1%). */
  fee: number;
}

export interface Trade {
  side: 'long' | 'short';
  entryIndex: number;
  entryTs: number;
  entryPrice: number;
  /** Null while the trade is still open at the last bar. */
  exitIndex: number | null;
  exitTs: number | null;
  exitPrice: number | null;
  exitReason: 'signal' | 'stop' | null;
  /** Net return after fees (an open trade: marked at the last close, entry fee only). */
  ret: number;
}

export interface BacktestStats {
  /** Closed trades, and how many of them made money. */
  closed: number;
  wins: number;
  winRate: number | null;
  /** Mean net return of the winning / losing closed trades (avgLoss is negative). */
  avgWin: number | null;
  avgLoss: number | null;
  /** Sum of the winning returns over the sum of the losing ones; null without losing trades. */
  profitFactor: number | null;
  /** Final equity − 1 (open trades marked to market). */
  totalReturn: number;
  /** Largest fall of the closing equity from its previous peak, as a positive fraction. */
  maxDrawdown: number;
  /** Last close / first close − 1 over the same bars; null without bars. */
  buyHold: number | null;
  /** Share of bars that ended in a position. */
  exposure: number;
  bars: number;
  from: number | null;
  to: number | null;
}

export interface BacktestResult {
  trades: Trade[];
  stats: BacktestStats;
  /** Equity at each bar's close (starts at 1). */
  equity: number[];
  /** The open position's stop at each bar (null when flat or without a stop). */
  stops: Array<number | null>;
}

interface Position { side: 'long' | 'short'; entryIndex: number; entryPrice: number; stop: number | null; equityIn: number }

/** Price ratio of a position: what its equity is multiplied by when price moves from entry to `price`. */
const ratio = (p: Position, price: number) => (p.side === 'long' ? price / p.entryPrice : Math.max(0, 2 - price / p.entryPrice));

export function runBacktest(bars: readonly BtBar[], orders: ReadonlyArray<Orders | undefined>, opts: BacktestOptions): BacktestResult {
  const fee = Math.max(0, opts.fee);
  const longOk = opts.direction !== 1;
  const shortOk = opts.direction !== 0;
  const trades: Trade[] = [];
  const equity: number[] = [];
  const stops: Array<number | null> = [];
  let cash = 1;
  let pos: Position | null = null;
  let pending: Orders | undefined;
  let inMarket = 0;

  const close = (i: number, price: number, reason: 'signal' | 'stop') => {
    const p = pos!;
    const r = ratio(p, price);
    cash = p.equityIn * r * (1 - fee);
    trades.push({
      side: p.side, entryIndex: p.entryIndex, entryTs: bars[p.entryIndex]!.timestamp, entryPrice: p.entryPrice,
      exitIndex: i, exitTs: bars[i]!.timestamp, exitPrice: price, exitReason: reason, ret: (1 - fee) * (1 - fee) * r - 1,
    });
    pos = null;
  };
  const open = (i: number, side: 'long' | 'short', stop: number | undefined) => {
    const price = bars[i]!.open;
    if (stop !== undefined && (side === 'long' ? stop >= price : stop <= price)) return; // the stop is already hit
    pos = { side, entryIndex: i, entryPrice: price, stop: stop ?? null, equityIn: cash * (1 - fee) };
  };

  for (let i = 0; i < bars.length; i++) {
    const b = bars[i]!;
    if (pending) {
      const wantLong = longOk && pending.enterLong !== undefined;
      const wantShort = shortOk && pending.enterShort !== undefined;
      const cur = pos as Position | null;
      if (cur?.side === 'long' && (pending.exitLong || wantShort)) close(i, b.open, 'signal');
      else if (cur?.side === 'short' && (pending.exitShort || wantLong)) close(i, b.open, 'signal');
      if (!(pos as Position | null)) {
        if (wantLong) open(i, 'long', pending.enterLong!.stop);
        else if (wantShort) open(i, 'short', pending.enterShort!.stop);
      }
    }
    // The stop, within this bar: a gap through it fills at the open (never on the entry bar: checked at entry).
    const p = pos as Position | null;
    if (p && p.stop !== null) {
      if (p.side === 'long') {
        if (b.open <= p.stop && p.entryIndex < i) close(i, b.open, 'stop');
        else if (b.low <= p.stop) close(i, p.stop, 'stop');
      } else if (b.open >= p.stop && p.entryIndex < i) close(i, b.open, 'stop');
      else if (b.high >= p.stop) close(i, p.stop, 'stop');
    }
    const held = pos as Position | null;
    stops.push(held?.stop ?? null);
    equity.push(held ? held.equityIn * ratio(held, b.close) : cash);
    if (held) inMarket++;
    pending = orders[i];
    if (held && pending) {
      const t = held.side === 'long' ? pending.trailLong : pending.trailShort;
      if (t !== undefined && Number.isFinite(t)) {
        if (held.stop === null) held.stop = t;
        else held.stop = held.side === 'long' ? Math.max(held.stop, t) : Math.min(held.stop, t);
      }
    }
  }

  const last = bars.at(-1);
  const still = pos as Position | null;
  if (still && last) {
    trades.push({
      side: still.side, entryIndex: still.entryIndex, entryTs: bars[still.entryIndex]!.timestamp, entryPrice: still.entryPrice,
      exitIndex: null, exitTs: null, exitPrice: null, exitReason: null, ret: (1 - fee) * ratio(still, last.close) - 1,
    });
  }
  return { trades, stats: statsOf(bars, trades, equity, inMarket), equity, stops };
}

function statsOf(bars: readonly BtBar[], trades: readonly Trade[], equity: readonly number[], inMarket: number): BacktestStats {
  const closed = trades.filter((t) => t.exitIndex !== null);
  const wins = closed.filter((t) => t.ret > 0);
  const losses = closed.filter((t) => t.ret <= 0);
  const sum = (ts: readonly Trade[]) => ts.reduce((s, t) => s + t.ret, 0);
  const lossSum = -sum(losses);
  let peak = 1;
  let maxDrawdown = 0;
  for (const e of equity) {
    peak = Math.max(peak, e);
    if (peak > 0) maxDrawdown = Math.max(maxDrawdown, 1 - e / peak);
  }
  const first = bars[0];
  const last = bars.at(-1);
  return {
    closed: closed.length,
    wins: wins.length,
    winRate: closed.length > 0 ? wins.length / closed.length : null,
    avgWin: wins.length > 0 ? sum(wins) / wins.length : null,
    avgLoss: losses.length > 0 ? -lossSum / losses.length : null,
    profitFactor: lossSum > 0 ? sum(wins) / lossSum : null,
    totalReturn: (equity.at(-1) ?? 1) - 1,
    maxDrawdown,
    buyHold: first && last && first.close > 0 ? last.close / first.close - 1 : null,
    exposure: bars.length > 0 ? inMarket / bars.length : 0,
    bars: bars.length,
    from: first?.timestamp ?? null,
    to: last?.timestamp ?? null,
  };
}
