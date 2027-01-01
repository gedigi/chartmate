import type { BacktestResult } from './backtest';

/** The latest backtest of one strategy on the chart (published by its indicator's calc). */
export interface StrategyRun {
  /** The chart indicator's id. */
  id: string;
  /** Catalog name and label of the strategy. */
  name: string;
  label: string;
  params: readonly number[];
  result: BacktestResult;
}

type Listener = () => void;

/**
 * The backtests of the strategies on the chart, by chart indicator id: written by the strategy indicators' calc (every
 * time the chart recalculates them: new data, older pages, new params), read by the results panel. klinecharts-free.
 */
class StrategyRunStore {
  private runs: ReadonlyMap<string, StrategyRun> = new Map();
  private readonly listeners = new Set<Listener>();

  publish(run: StrategyRun): void {
    const next = new Map(this.runs);
    next.set(run.id, run);
    this.runs = next;
    this.emit();
  }

  forget(id: string): void {
    if (!this.runs.has(id)) return;
    const next = new Map(this.runs);
    next.delete(id);
    this.runs = next;
    this.emit();
  }

  /** The current runs; a new map after every change (for useSyncExternalStore). */
  readonly getSnapshot = (): ReadonlyMap<string, StrategyRun> => this.runs;

  readonly subscribe = (l: Listener): (() => void) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };

  private emit(): void {
    for (const l of [...this.listeners]) l();
  }
}

export const strategyRuns = new StrategyRunStore();
