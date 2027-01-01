import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { runBacktest, type BtBar } from '../src/chart/strategies/backtest';
import type { StrategyRun } from '../src/chart/strategies/results';
import { StrategyPanel } from '../src/components/StrategyPanel';

const DAY = 86_400_000;
const T0 = Date.UTC(2026, 0, 5);
const bars: BtBar[] = [10, 10, 12, 12, 12, 9, 9, 11].map((p, i) => ({ timestamp: T0 + i * DAY, open: p, high: p, low: p, close: p }));
const orders = bars.map((_, i) => (i === 0 || i === 3 || i === 6 ? { enterLong: {} } : i === 1 || i === 4 ? { exitLong: true } : undefined));
const run: StrategyRun = { id: 'ind_1', name: 'STRAT_MA_CROSS', label: 'Moving average crossover', params: [], result: runBacktest(bars, orders, { direction: 0, fee: 0 }) };

describe('StrategyPanel', () => {
  it('renders nothing without runs', () => {
    const { container } = render(<StrategyPanel runs={[]} tf="1D" timeZone="UTC" pricePrecision={2} onShowTrade={() => {}} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('summarizes each strategy on one line, then expands to the stats, the tested range and the trades', async () => {
    const onShowTrade = vi.fn();
    render(<StrategyPanel runs={[run]} tf="1D" timeZone="UTC" pricePrecision={2} onShowTrade={onShowTrade} />);
    const summary = screen.getByRole('button', { name: /Moving average crossover/ });
    expect(summary).toHaveAttribute('aria-expanded', 'false');
    // 2 closed trades (+20%, −25%) and one still open (entered at 11, last close 11).
    expect(summary).toHaveTextContent('2 trades + 1 open');
    expect(summary).toHaveTextContent(`Return ${'\u2212'}10.0%`);
    expect(summary).toHaveTextContent(`Max drawdown ${'\u2212'}25.0%`);
    expect(screen.queryByRole('table')).not.toBeInTheDocument();

    await userEvent.click(summary);
    expect(summary).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText(/Jan 5, 2026 – Jan 12, 2026 · 8 bars/)).toBeInTheDocument();
    expect(screen.getByText(/not a forecast/)).toBeInTheDocument();
    expect(screen.queryByText(/history/)).not.toBeInTheDocument(); // no history state given
    const stat = (name: string) => screen.getByText(name, { selector: 'dt' }).nextElementSibling;
    expect(stat('Win rate')).toHaveTextContent('50.0%');
    expect(stat('Average win')).toHaveTextContent('+20.0%');
    expect(stat('Average loss')).toHaveTextContent(`${'\u2212'}25.0%`);
    expect(stat('Profit factor')).toHaveTextContent('0.80');
    expect(stat('Buy and hold')).toHaveTextContent('+10.0%');

    const rows = within(screen.getByRole('table')).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(3);
    expect(rows[0]).toHaveTextContent('Open'); // newest first
    expect(rows[2]).toHaveTextContent('10.00');
    await userEvent.click(within(rows[2]!).getByRole('button'));
    expect(onShowTrade).toHaveBeenCalledWith(T0 + DAY);
  });
});

describe('StrategyPanel history note', () => {
  it.each([
    ['loading', 'Loading older history…'],
    ['complete', 'All available history.'],
    ['partial', 'The oldest history is not loaded: scroll back to test more.'],
  ] as const)('%s', async (history, text) => {
    render(<StrategyPanel runs={[run]} history={history} tf="1D" timeZone="UTC" pricePrecision={2} onShowTrade={() => {}} />);
    await userEvent.click(screen.getByRole('button', { name: /Moving average crossover/ }));
    expect(screen.getByText(new RegExp(text.replace(/[.…]/g, '.')))).toBeInTheDocument();
  });
});
