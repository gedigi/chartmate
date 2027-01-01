import { nyToUtc, type Bar, type SymbolInfo } from '@chartmate/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';

type ActionCb = (data?: unknown) => void;

const k = vi.hoisted(() => {
  const state = { chart: null as unknown as ReturnType<typeof makeChart> };
  function makeChart() {
    const data: Array<{ timestamp: number }> = [];
    const actions = new Map<string, Set<ActionCb>>();
    const chart = {
      data, actions, width: 1000,
      setStyles: vi.fn(), setFormatter: vi.fn(), overrideXAxis: vi.fn(), setSymbol: vi.fn(), setPeriod: vi.fn(), setDataLoader: vi.fn(),
      setTimezone: vi.fn(), resetData: vi.fn(), resize: vi.fn(), getDataList: vi.fn(() => data),
      getIndicators: vi.fn(() => []), overrideIndicator: vi.fn(), getOverlays: vi.fn(() => []), createOverlay: vi.fn(), removeOverlay: vi.fn(),
      overrideOverlay: vi.fn(),
      setBarSpace: vi.fn(), setOffsetRightDistance: vi.fn(),
      getSize: vi.fn((paneId?: string, pos?: string) => (paneId === 'candle_pane' && pos === 'main' ? { width: chart.width, height: 400 } : null)),
      subscribeAction: vi.fn((type: string, cb: ActionCb) => {
        if (!actions.has(type)) actions.set(type, new Set());
        actions.get(type)!.add(cb);
      }),
      unsubscribeAction: vi.fn((type: string, cb?: ActionCb) => {
        if (cb) actions.get(type)?.delete(cb);
        else actions.delete(type);
      }),
      fire: (type: string) => { for (const cb of actions.get(type) ?? []) cb({}); },
    };
    return chart;
  }
  return { state, init: vi.fn(() => { state.chart = makeChart(); return state.chart; }) };
});

vi.mock('klinecharts', () => ({
  init: k.init,
  dispose: vi.fn(),
  registerIndicator: vi.fn(),
  registerOverlay: vi.fn(),
  getOverlayClass: () => null,
  getSupportedIndicators: () => [],
}));

const { ChartAdapter, MAX_HISTORY_PAGES, MAX_STRATEGY_BARS } = await import('../../src/chart/ChartAdapter');
const { api } = await import('../../src/api/client');

const AAPL: SymbolInfo = { id: 'stock:AAPL', assetClass: 'stock', ticker: 'AAPL', name: 'Apple', pricePrecision: 2 };
const BTC: SymbolInfo = { id: 'crypto:BTC', assetClass: 'crypto', ticker: 'BTC', name: 'Bitcoin', pricePrecision: 2 };
const events = () => ({ onMeta: vi.fn(), onError: vi.fn(), onConnection: vi.fn() });
const chart = () => k.state.chart;
const DAY = 86_400_000;
const MIN = 60_000;

const bar = (ts: number): Bar => ({ ts, open: 1, high: 1, low: 1, close: 1, volume: 1 });
const response = (symbol: SymbolInfo, bars: Bar[], hasMoreBefore: boolean) => ({
  symbol: symbol.id, tf: '1D' as const, session: 'rth' as const, hasMoreBefore, stale: false, notices: [], markers: [], bars,
});
type Loader = { getBars: (p: unknown) => Promise<void> };
const loader = () => chart().setDataLoader.mock.calls.at(-1)![0] as Loader;

let el: HTMLElement;
beforeEach(() => {
  vi.restoreAllMocks();
  el = document.createElement('div');
});

/** Loads `bars` as the init page (KLineChart: replaces the data, then `ready`). */
async function loadWith(symbol: SymbolInfo, tf: '1D' | '5m', bars: Bar[], hasMoreBefore = false) {
  const a = new ChartAdapter(el, { theme: 'dark' });
  a.load({ symbol, tf, session: 'rth', pollMs: 15000 }, events());
  vi.spyOn(api, 'bars').mockResolvedValue(response(symbol, bars, hasMoreBefore));
  await loader().getBars({
    type: 'init', timestamp: null, symbol: { ticker: symbol.id }, period: tf === '1D' ? { type: 'day', span: 1 } : { type: 'minute', span: 5 },
    callback: (d: Array<{ timestamp: number }>) => { chart().data.splice(0, chart().data.length, ...d); },
  });
  return a;
}

const weekdays = (from: number, to: number) => {
  const out: Bar[] = [];
  for (let t = from; t <= to; t += DAY) if (![0, 6].includes(new Date(t).getUTCDay())) out.push(bar(t));
  return out;
};


type Store = { _dataLoadMore: { forward: boolean }; _loading: boolean; _processDataLoad: ReturnType<typeof vi.fn> };
function withStore(): Store {
  const store: Store = { _dataLoadMore: { forward: true }, _loading: false, _processDataLoad: vi.fn() };
  (chart() as unknown as { getChartStore: () => Store }).getChartStore = () => store;
  return store;
}
/** The chart's indicators: a visible strategy (or not). */
function indicators(list: Array<{ name: string; visible: boolean }>) {
  chart().getIndicators.mockImplementation((() => list.map((x, i) => ({ id: `ind_${i}`, ...x, figures: [] }))) as never);
}
/** An older page arrives (KLineChart prepends it); `more`: whether older data still exists. */
async function olderPage(store: Store, bars: Bar[], more: boolean) {
  vi.spyOn(api, 'bars').mockResolvedValue(response(AAPL, bars, more));
  await loader().getBars({
    type: 'forward', timestamp: chart().data[0]!.timestamp, symbol: { ticker: AAPL.id }, period: { type: 'day', span: 1 },
    callback: (d: Array<{ timestamp: number }>) => { chart().data.unshift(...d); store._dataLoadMore.forward = more; },
  });
}

describe('ChartAdapter: history for strategies', () => {
  it('with a visible strategy, loads older pages until there is no older data, reporting its progress', async () => {
    const a = await loadWith(AAPL, '1D', weekdays(Date.UTC(2026, 0, 1), Date.UTC(2026, 9, 15)), true);
    const store = withStore();
    const states: string[] = [];
    a.onStrategyHistory((s) => states.push(s));
    indicators([{ name: 'STRAT_DONCHIAN', visible: true }]);
    a.refreshStrategyHistory();
    expect(store._processDataLoad).toHaveBeenCalledTimes(1);
    expect(store._processDataLoad).toHaveBeenCalledWith('forward');
    await olderPage(store, weekdays(Date.UTC(2025, 0, 1), Date.UTC(2025, 11, 31)), true);
    expect(store._processDataLoad).toHaveBeenCalledTimes(2);
    await olderPage(store, weekdays(Date.UTC(2024, 0, 1), Date.UTC(2024, 11, 31)), false);
    expect(store._processDataLoad).toHaveBeenCalledTimes(2);
    expect(states).toEqual(['loading', 'complete']);
  });

  it('loads nothing without a visible strategy (a hidden one or a plain indicator)', async () => {
    const a = await loadWith(AAPL, '1D', weekdays(Date.UTC(2026, 0, 1), Date.UTC(2026, 9, 15)), true);
    const store = withStore();
    indicators([{ name: 'STRAT_DONCHIAN', visible: false }, { name: 'RSI', visible: true }]);
    a.refreshStrategyHistory();
    expect(store._processDataLoad).not.toHaveBeenCalled();
  });

  it('waits while KLineChart is already loading (that page\'s arrival continues)', async () => {
    const a = await loadWith(AAPL, '1D', weekdays(Date.UTC(2026, 0, 1), Date.UTC(2026, 9, 15)), true);
    const store = withStore();
    store._loading = true;
    indicators([{ name: 'STRAT_TREND', visible: true }]);
    a.refreshStrategyHistory();
    expect(store._processDataLoad).not.toHaveBeenCalled();
  });

  it('stops at MAX_HISTORY_PAGES per load, and at MAX_STRATEGY_BARS bars, reporting partial history', async () => {
    const a = await loadWith(AAPL, '1D', weekdays(Date.UTC(2026, 0, 1), Date.UTC(2026, 9, 15)), true);
    const store = withStore();
    const states: string[] = [];
    a.onStrategyHistory((s) => states.push(s));
    indicators([{ name: 'STRAT_MA_CROSS', visible: true }]);
    for (let i = 0; i < 100; i++) a.refreshStrategyHistory(); // pages that never arrive
    expect(store._processDataLoad).toHaveBeenCalledTimes(MAX_HISTORY_PAGES);
    expect(states.at(-1)).toBe('partial');

    const b = await loadWith(AAPL, '1D', weekdays(Date.UTC(2026, 0, 1), Date.UTC(2026, 9, 15)), true);
    const store2 = withStore();
    indicators([{ name: 'STRAT_MA_CROSS', visible: true }]);
    chart().data.splice(0, chart().data.length, ...Array.from({ length: MAX_STRATEGY_BARS }, (_, i) => ({ timestamp: i * DAY })));
    b.refreshStrategyHistory();
    expect(store2._processDataLoad).not.toHaveBeenCalled();
  });
});
