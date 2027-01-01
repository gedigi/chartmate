import type { Layout, SymbolInfo } from '@chartmate/shared';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../src/api/client';

const adapters = vi.hoisted(() => [] as Array<{ load: { mock: { calls: unknown[][] } }; removeIndicator: unknown; scrollToTimestamp: unknown; refreshStrategyHistory: { mock: { calls: unknown[][] } }; historyCb?: (s: string) => void }>);
vi.mock('../src/chart/ChartAdapter', () => ({
  ChartAdapter: class {
    constructor() { adapters.push(this as never); }
    seq = 0;
    load = vi.fn(); setTheme = vi.fn(); setCompact = vi.fn(); setChartType = vi.fn(); setSessionShading = vi.fn(); setMarkers = vi.fn(); setNewDrawingDefaults = vi.fn(); setEvents = vi.fn(); onEventHover = vi.fn(() => () => {}); onEventsShown = vi.fn(() => () => {});
    addIndicator = vi.fn(() => `ind_${++this.seq}`); updateIndicator = vi.fn(); removeIndicator = vi.fn();
    restoreDrawings = vi.fn(); serializeDrawings = vi.fn(() => []); onDrawingsChange = vi.fn(() => () => {}); onLockAllChange = vi.fn(() => () => {});
    resize = vi.fn(); destroy = vi.fn(); clear = vi.fn();
    setAppearance = vi.fn(); setPositionDefaults = vi.fn(); setNewDrawingColor = vi.fn(); onSelectionChange = vi.fn(() => () => {}); setMagnetOverride = vi.fn(); deselect = vi.fn();
    setSelectedPrice = vi.fn(() => true); setSelectedLabel = vi.fn(); setSelectedExtend = vi.fn(); setSelectedFill = vi.fn(); setShiftConstraint = vi.fn(); onPriceEditRequest = vi.fn(() => () => {});
    clearMeasure = vi.fn(); onMeasureChange = vi.fn(() => () => {});
    showRange = vi.fn(); onRangeCanceled = vi.fn(() => () => {}); onRangeShown = vi.fn(() => () => {}); plotWidth = vi.fn(() => 1000);
    scrollToTimestamp = vi.fn(); refreshStrategyHistory = vi.fn();
    historyCb: ((s: string) => void) | undefined;
    onStrategyHistory = vi.fn((cb: (s: string) => void) => { this.historyCb = cb; return () => {}; });
  },
}));

const { ChartView } = await import('../src/components/ChartView');
const { strategyRuns } = await import('../src/chart/strategies/results');
const { runBacktest } = await import('../src/chart/strategies/backtest');

const AAPL: SymbolInfo = { id: 'stock:AAPL', assetClass: 'stock', ticker: 'AAPL', name: 'Apple', pricePrecision: 2 };
const LAYOUT: Layout = {
  symbol: 'stock:AAPL', tf: '5m', session: 'rth', chartType: 'candle',
  indicators: [{ name: 'RSI', pane: 'sub', calcParams: [14], visible: true }],
};

beforeEach(() => {
  vi.spyOn(api.drawings, 'get').mockResolvedValue([]);
});
afterEach(() => vi.restoreAllMocks());

describe('ChartView indicator chips', () => {
  it('renders the active-indicator chips inside the chart area and wires them to setLayout', async () => {
    const setLayout = vi.fn();
    render(<ChartView layout={LAYOUT} setLayout={setLayout} symbolInfo={AAPL} theme="dark" />);
    await act(async () => { await Promise.resolve(); });
    const area = screen.getByTestId('chart-view').querySelector('.chart-area') as HTMLElement;
    const chips = within(area).getByRole('list', { name: /active indicators/i });
    // A strip above the canvas: first child of the chart area, outside the stage that holds the canvas host.
    const stage = area.querySelector('.chart-stage') as HTMLElement;
    expect(area.firstElementChild).toHaveClass('chart-toprow');
    expect(area.firstElementChild!.firstElementChild).toBe(chips);
    expect(stage.contains(chips)).toBe(false);
    expect(stage.contains(screen.getByTestId('chart-host'))).toBe(true);
    expect(chips).toHaveTextContent('RSI(14)');
    await userEvent.click(within(chips).getByRole('button', { name: 'Remove RSI(14)' }));
    const fn = setLayout.mock.calls[0]![0] as (l: Layout) => Layout;
    expect(fn(LAYOUT).indicators).toEqual([]);
  });

  it('without indicators the top row stays (one strip tall in CSS) so a save note never moves the canvas', async () => {
    render(<ChartView layout={{ ...LAYOUT, indicators: [] }} setLayout={vi.fn()} symbolInfo={AAPL} theme="dark" />);
    await act(async () => { await Promise.resolve(); });
    const area = screen.getByTestId('chart-view').querySelector('.chart-area') as HTMLElement;
    expect(screen.queryByRole('list', { name: /active indicators/i })).not.toBeInTheDocument();
    // The top row holds only the empty save-note stack (`:empty` → display: none); its height is reserved in CSS.
    const row = area.firstElementChild as HTMLElement;
    expect(row).toHaveClass('chart-toprow');
    expect(row.children).toHaveLength(1);
    expect(row.firstElementChild).toHaveClass('chart-save-notes');
    expect(row.firstElementChild!.childNodes).toHaveLength(0);
    expect(area.children[1]).toHaveClass('chart-stage');
  });
});

describe('ChartView strategy results', () => {
  const STRAT = { name: 'STRAT_MA_CROSS', pane: 'main' as const, calcParams: [50, 200, 0, 0.1], visible: true };
  const bars = [10, 10, 12].map((p, i) => ({ timestamp: Date.UTC(2026, 0, 5 + i), open: p, high: p, low: p, close: p }));
  const result = runBacktest(bars, [{ enterLong: {} }, undefined, undefined], { direction: 0, fee: 0 });
  const dataArrives = () => {
    const events = adapters.at(-1)!.load.mock.calls.at(-1)![1] as { onMeta: (m: unknown) => void };
    act(() => events.onMeta({ stale: false, notices: [], markers: [] }));
  };

  it('shows the visible strategies\' results under the chart once the data is in; a trade scrolls the chart to it', async () => {
    const layout = { ...LAYOUT, indicators: [STRAT] };
    const view = render(<ChartView layout={layout} setLayout={vi.fn()} symbolInfo={AAPL} theme="dark" />);
    await act(async () => { await Promise.resolve(); });
    act(() => strategyRuns.publish({ id: 'ind_1', name: STRAT.name, label: 'Moving average crossover', params: STRAT.calcParams, result }));
    expect(screen.queryByTestId('strategy-panel')).not.toBeInTheDocument(); // no data yet
    dataArrives();
    const panel = screen.getByTestId('strategy-panel');
    // Under the chart stage, above the range row.
    expect(panel.previousElementSibling).toHaveClass('chart-stage');
    expect(panel.nextElementSibling).toHaveClass('chart-bottomrow');
    await userEvent.click(within(panel).getByRole('button', { name: /Moving average crossover/ }));
    // The chart loads older history for the strategy; the panel says where that stands.
    expect(adapters.at(-1)!.refreshStrategyHistory.mock.calls.length).toBeGreaterThan(0);
    act(() => adapters.at(-1)!.historyCb!('loading'));
    expect(panel).toHaveTextContent('Loading older history…');
    act(() => adapters.at(-1)!.historyCb!('complete'));
    expect(panel).toHaveTextContent('All available history.');
    await userEvent.click(within(panel).getByRole('button', { name: /Jan 5 '26 · 19:00/ }) /* 5m chart: New York time */);
    expect(adapters.at(-1)!.scrollToTimestamp).toHaveBeenCalledWith(Date.UTC(2026, 0, 6));

    // Hidden: no results; removed: its run is forgotten.
    view.rerender(<ChartView layout={{ ...layout, indicators: [{ ...STRAT, visible: false }] }} setLayout={vi.fn()} symbolInfo={AAPL} theme="dark" />);
    expect(screen.queryByTestId('strategy-panel')).not.toBeInTheDocument();
    view.rerender(<ChartView layout={{ ...layout, indicators: [] }} setLayout={vi.fn()} symbolInfo={AAPL} theme="dark" />);
    expect(strategyRuns.getSnapshot().has('ind_1')).toBe(false);
  });
});
