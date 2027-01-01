import type { Timeframe } from '@chartmate/shared';
import { useId, useState, type JSX } from 'react';
import type { BacktestStats, Trade } from '../chart/strategies/backtest';
import { formatPercent, formatRatio, formatTestedRange, formatTradeTime } from '../chart/strategies/format';
import type { StrategyRun } from '../chart/strategies/results';
import type { StrategyHistory } from '../chart/ChartAdapter';
import { Sparkline } from './Sparkline';
import './StrategyPanel.css';

export interface StrategyPanelProps {
  /** The backtests of the visible strategies on the chart, in layout order. */
  runs: readonly StrategyRun[];
  /** The older history the chart is loading for the strategies (the results follow it as it arrives). */
  history?: StrategyHistory;
  tf: Timeframe;
  /** The chart's time zone (trade times and the tested range read as on the time axis). */
  timeZone: string;
  pricePrecision: number;
  /** Scrolls the chart to a trade's entry bar. */
  onShowTrade: (timestamp: number) => void;
}

/** Most points of the equity sparkline (the curve is sampled down to it). */
const EQUITY_POINTS = 160;

function sample(values: readonly number[], max: number): number[] {
  if (values.length <= max) return [...values];
  const step = (values.length - 1) / (max - 1);
  return Array.from({ length: max }, (_, i) => values[Math.round(i * step)]!);
}

const tone = (v: number | null) => (v === null || v === 0 ? undefined : v > 0 ? 'up' : 'down');

/**
 * Results of the strategies on the chart, under it: one block per strategy, collapsed to a one-line summary (trades,
 * total return, max drawdown); expanded, the tested range, the statistics, the equity curve and the trade list (newest
 * first; a trade scrolls the chart to its entry).
 */
const HISTORY_NOTE: Record<StrategyHistory, string> = {
  idle: '',
  loading: 'Loading older history…',
  complete: 'All available history.',
  partial: 'The oldest history is not loaded: scroll back to test more.',
};

export function StrategyPanel({ runs, history = 'idle', tf, timeZone, pricePrecision, onShowTrade }: StrategyPanelProps): JSX.Element | null {
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set());
  if (runs.length === 0) return null;
  const toggle = (id: string) => setOpen((s) => {
    const next = new Set(s);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  });
  return (
    <section className="strategy-panel" aria-label="Strategy results" data-testid="strategy-panel">
      {runs.map((r) => (
        <StrategyBlock
          key={r.id} run={r} history={history} expanded={open.has(r.id)} onToggle={() => toggle(r.id)}
          tf={tf} timeZone={timeZone} pricePrecision={pricePrecision} onShowTrade={onShowTrade}
        />
      ))}
    </section>
  );
}

interface BlockProps extends Omit<StrategyPanelProps, 'runs'> { run: StrategyRun; expanded: boolean; onToggle: () => void }

function StrategyBlock({ run, history = 'idle', expanded, onToggle, tf, timeZone, pricePrecision, onShowTrade }: BlockProps): JSX.Element {
  const id = useId();
  const { stats, trades, equity } = run.result;
  const open = trades.filter((t) => t.exitIndex === null).length;
  return (
    <div className="strategy-block" data-expanded={expanded}>
      <button type="button" className="strategy-summary" aria-expanded={expanded} aria-controls={`${id}-body`} onClick={onToggle}>
        <svg className="strategy-caret" width="10" height="10" viewBox="0 0 10 10" aria-hidden="true" focusable="false">
          <path d="M3 2l4 3-4 3" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        <span className="strategy-name">{run.label}</span>
        <span className="strategy-fact">{tradeCount(stats.closed, open)}</span>
        <span className="strategy-fact">
          <span className="strategy-fact-label">Return</span> <span className={tone(stats.totalReturn)}>{formatPercent(stats.totalReturn)}</span>
        </span>
        <span className="strategy-fact strategy-fact-wide">
          <span className="strategy-fact-label">Max drawdown</span> {formatPercent(-stats.maxDrawdown)}
        </span>
      </button>
      {expanded && (
        <div className="strategy-body" id={`${id}-body`}>
          <p className="strategy-range">
            {stats.from !== null && stats.to !== null ? formatTestedRange(stats.from, stats.to, timeZone) : 'No bars'} · {stats.bars.toLocaleString('en-US')} bars.
            {HISTORY_NOTE[history] && ` ${HISTORY_NOTE[history]}`} Past results, not a forecast.
          </p>
          <div className="strategy-overview">
            <Stats stats={stats} open={open} />
            <div className="strategy-equity">
              <span className="strategy-equity-label">Equity</span>
              <Sparkline values={sample(equity, EQUITY_POINTS)} width={180} height={44} />
            </div>
          </div>
          <TradeList trades={trades} tf={tf} timeZone={timeZone} pricePrecision={pricePrecision} onShowTrade={onShowTrade} />
        </div>
      )}
    </div>
  );
}

function tradeCount(closed: number, open: number): string {
  const text = `${closed} ${closed === 1 ? 'trade' : 'trades'}`;
  return open > 0 ? `${text} + ${open} open` : text;
}

function Stats({ stats, open }: { stats: BacktestStats; open: number }): JSX.Element {
  const rows: Array<[string, string, string | undefined]> = [
    ['Total return', formatPercent(stats.totalReturn), tone(stats.totalReturn)],
    ['Buy and hold', formatPercent(stats.buyHold), tone(stats.buyHold)],
    ['Max drawdown', formatPercent(-stats.maxDrawdown), undefined],
    ['Trades', tradeCount(stats.closed, open), undefined],
    ['Win rate', formatPercent(stats.winRate, { signed: false }), undefined],
    ['Average win', formatPercent(stats.avgWin), tone(stats.avgWin)],
    ['Average loss', formatPercent(stats.avgLoss), tone(stats.avgLoss)],
    ['Profit factor', formatRatio(stats.profitFactor), undefined],
    ['Time in market', formatPercent(stats.exposure, { signed: false }), undefined],
  ];
  return (
    <dl className="strategy-stats">
      {rows.map(([k, v, t]) => (
        <div key={k} className="strategy-stat">
          <dt>{k}</dt>
          <dd className={t}>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

function TradeList({ trades, tf, timeZone, pricePrecision, onShowTrade }: Omit<StrategyPanelProps, 'runs'> & { trades: readonly Trade[] }): JSX.Element {
  if (trades.length === 0) return <p className="strategy-empty">No trades on the loaded bars.</p>;
  const price = (v: number | null) => (v === null ? '—' : v.toFixed(pricePrecision));
  const newestFirst = [...trades].reverse();
  return (
    <div className="strategy-trades">
      <table>
        <thead>
          <tr>
            <th scope="col">Side</th>
            <th scope="col">Entry</th>
            <th scope="col" className="num">Price</th>
            <th scope="col">Exit</th>
            <th scope="col" className="num">Price</th>
            <th scope="col" className="num">Return</th>
          </tr>
        </thead>
        <tbody>
          {newestFirst.map((t) => (
            <tr key={`${t.entryIndex}-${t.side}`}>
              <td><span className={t.side === 'long' ? 'up' : 'down'}>{t.side === 'long' ? 'Long' : 'Short'}</span></td>
              <td>
                <button type="button" className="strategy-trade-link" onClick={() => onShowTrade(t.entryTs)} title="Show on the chart">
                  {formatTradeTime(t.entryTs, tf, timeZone)}
                </button>
              </td>
              <td className="num">{price(t.entryPrice)}</td>
              <td>{t.exitTs === null ? 'Open' : `${formatTradeTime(t.exitTs, tf, timeZone)}${t.exitReason === 'stop' ? ' · stop' : ''}`}</td>
              <td className="num">{price(t.exitPrice)}</td>
              <td className={`num ${tone(t.ret) ?? ''}`}>{formatPercent(t.ret)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
