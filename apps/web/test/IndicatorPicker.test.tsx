import { MAX_INDICATORS, type IndicatorState, type Layout } from '@chartmate/shared';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { IndicatorButton } from '../src/components/IndicatorButton';
import { IndicatorPicker } from '../src/components/IndicatorPicker';

describe('IndicatorPicker', () => {
  it('is a modal dialog with Overlays and Oscillators groups and focuses the search box', () => {
    render(<IndicatorPicker count={0} onAdd={() => {}} onClose={() => {}} />);
    const dialog = screen.getByRole('dialog', { name: /indicators/i });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(within(dialog).getByRole('heading', { name: 'Overlays' })).toBeInTheDocument();
    expect(within(dialog).getByRole('heading', { name: 'Oscillators' })).toBeInTheDocument();
    expect(screen.getByRole('searchbox')).toHaveFocus();
    expect(within(dialog).getByRole('button', { name: /Moving average \(SMA\)/ })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: /VWAP \(by session or rolling days\)/ })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: /Average true range/ })).toBeInTheDocument();
  });

  it('on a touch screen the dialog takes the focus, not the search box (its keyboard would cover the sheet)', () => {
    vi.stubGlobal('matchMedia', (media: string) => ({ matches: media === '(pointer: coarse)', media, addEventListener() {}, removeEventListener() {} }));
    try {
      render(<IndicatorPicker count={0} onAdd={() => {}} onClose={() => {}} />);
      expect(screen.getByRole('dialog', { name: /indicators/i })).toHaveFocus();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('filtering "rsi" shows RSI and the RSI 2 strategy only; clicking adds RSI with default params', async () => {
    const onAdd = vi.fn();
    render(<IndicatorPicker count={0} onAdd={onAdd} onClose={() => {}} />);
    await userEvent.type(screen.getByRole('searchbox'), 'rsi');
    expect(within(screen.getByRole('list', { name: 'Strategies' })).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      expect.stringMatching(/^RSI 2 pullback/),
    ]);
    const items = within(screen.getByRole('list', { name: 'Oscillators' })).getAllByRole('listitem');
    expect(items).toHaveLength(1);
    expect(items[0]).toHaveTextContent('RSI');
    expect(screen.queryByRole('heading', { name: 'Overlays' })).not.toBeInTheDocument();
    await userEvent.click(within(items[0]!).getByRole('button'));
    expect(onAdd).toHaveBeenCalledWith({ name: 'RSI', pane: 'sub', calcParams: [6, 12, 24], visible: true });
  });

  it('lists the strategies in their own group, by name with their rules, and adds one with its defaults', async () => {
    const onAdd = vi.fn();
    render(<IndicatorPicker count={0} onAdd={onAdd} onClose={() => {}} />);
    const items = within(screen.getByRole('list', { name: 'Strategies' })).getAllByRole('listitem');
    expect(items.map((li) => li.querySelector('.indicator-option-name')?.textContent)).toEqual([
      'Trend breakout', 'Donchian breakout', 'Moving average crossover', 'RSI 2 pullback', 'Bollinger band reversion',
    ]);
    // Named by the strategy alone; its rules are the button's description.
    expect(within(items[0]!).getByRole('button', { name: 'Trend breakout' })).toHaveAccessibleDescription(/Donchian breakouts in the direction/);
    await userEvent.click(within(items[0]!).getByRole('button'));
    expect(onAdd).toHaveBeenCalledWith({ name: 'STRAT_TREND', pane: 'main', calcParams: [200, 50, 20, 14, 2, 3, 5, 2, 0.1], visible: true });
    expect(screen.getByRole('status')).toHaveTextContent('Added Trend breakout · long and short');
  });

  it('shows an empty state when nothing matches', async () => {
    render(<IndicatorPicker count={0} onAdd={() => {}} onClose={() => {}} />);
    await userEvent.type(screen.getByRole('searchbox'), 'zzzz');
    expect(screen.getByText(/no indicators match/i)).toBeInTheDocument();
  });

  it(`at ${MAX_INDICATORS} indicators the options are disabled and a message explains why`, async () => {
    const onAdd = vi.fn();
    render(<IndicatorPicker count={MAX_INDICATORS} onAdd={onAdd} onClose={() => {}} />);
    expect(screen.getByRole('alert')).toHaveTextContent(`at most ${MAX_INDICATORS} indicators`);
    const options = within(screen.getByRole('dialog')).getAllByRole('listitem').map((li) => within(li).getByRole('button'));
    expect(options.length).toBeGreaterThan(0);
    for (const o of options) expect(o).toBeDisabled();
    await userEvent.click(options[0]!);
    expect(onAdd).not.toHaveBeenCalled();
  });

  it('below the limit there is no message', () => {
    render(<IndicatorPicker count={MAX_INDICATORS - 1} onAdd={() => {}} onClose={() => {}} />);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('Escape closes', async () => {
    const onClose = vi.fn();
    render(<IndicatorPicker count={0} onAdd={() => {}} onClose={onClose} />);
    await userEvent.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalled();
  });

  it('traps Tab focus inside the dialog', async () => {
    render(<><button type="button">outside</button><IndicatorPicker count={0} onAdd={() => {}} onClose={() => {}} /></>);
    const dialog = screen.getByRole('dialog');
    for (let i = 0; i < 40; i++) {
      await userEvent.tab();
      expect(dialog.contains(document.activeElement)).toBe(true);
    }
    await userEvent.tab({ shift: true });
    expect(dialog.contains(document.activeElement)).toBe(true);
  });
});

const BASE: Layout = { symbol: 'crypto:BTC', tf: '1D', session: 'rth', chartType: 'candle', indicators: [] };

function Harness({ onLayout, initial = BASE }: { onLayout: (l: Layout) => void; initial?: Layout }) {
  const [layout, setLayoutState] = useState(initial);
  const setLayout = (fn: (l: Layout) => Layout) => setLayoutState((l) => { const n = fn(l); onLayout(n); return n; });
  return <IndicatorButton layout={layout} setLayout={setLayout} />;
}

describe('IndicatorButton', () => {
  it('opens the picker, appends picked indicators (duplicates allowed) and returns focus on close', async () => {
    const onLayout = vi.fn();
    render(<Harness onLayout={onLayout} />);
    const button = screen.getByRole('button', { name: 'Indicators' });
    expect(button).toBeEnabled();
    await userEvent.click(button);
    const dialog = screen.getByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: /Moving average \(SMA\)/ }));
    await userEvent.click(within(dialog).getByRole('button', { name: /Moving average \(SMA\)/ }));
    expect(onLayout).toHaveBeenLastCalledWith(expect.objectContaining({
      indicators: [
        { name: 'MA', pane: 'main', calcParams: [5, 10, 30, 60], visible: true },
        { name: 'MA', pane: 'main', calcParams: [5, 10, 30, 60], visible: true },
      ],
    }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(button).toHaveFocus();
  });

  it('never grows the layout beyond MAX_INDICATORS (picker reaching the limit mid-session)', async () => {
    const onLayout = vi.fn();
    const ind: IndicatorState = { name: 'MA', pane: 'main', calcParams: [5], visible: true };
    render(<Harness onLayout={onLayout} initial={{ ...BASE, indicators: Array.from({ length: MAX_INDICATORS - 1 }, () => ind) }} />);
    await userEvent.click(screen.getByRole('button', { name: 'Indicators' }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /Exponential moving average/ }));
    expect(onLayout).toHaveBeenLastCalledWith(expect.objectContaining({ indicators: expect.any(Array) }));
    expect((onLayout.mock.lastCall![0] as Layout).indicators).toHaveLength(MAX_INDICATORS);
    expect(within(screen.getByRole('dialog')).getByRole('button', { name: /Exponential moving average/ })).toBeDisabled();
    expect(screen.getByRole('alert')).toBeInTheDocument();
  });

  it('onAdd is guarded against a layout that is already full (stale layout prop)', async () => {
    const ind: IndicatorState = { name: 'MA', pane: 'main', calcParams: [5], visible: true };
    const full: Layout = { ...BASE, indicators: Array.from({ length: MAX_INDICATORS }, () => ind) };
    const setLayout = vi.fn();
    render(<IndicatorButton layout={BASE} setLayout={setLayout} />);
    await userEvent.click(screen.getByRole('button', { name: 'Indicators' }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /Exponential moving average/ }));
    const update = setLayout.mock.calls[0]![0] as (l: Layout) => Layout;
    expect(update(full)).toBe(full);
    expect(update(BASE).indicators).toHaveLength(1);
  });

  describe('Events', () => {
    it('lists earnings, dividends and splits as toggles (shown unless hidden), filtered by the search', async () => {
      const onToggleEvent = vi.fn();
      render(<IndicatorPicker count={0} onAdd={() => {}} onClose={() => {}} hiddenEvents={['dividend']} onToggleEvent={onToggleEvent} />);
      const dialog = screen.getByRole('dialog');
      expect(within(dialog).getByRole('heading', { name: 'Events' })).toBeInTheDocument();
      const earnings = within(dialog).getByRole('button', { name: /^Earnings/ });
      expect(earnings).toHaveAttribute('aria-pressed', 'true');
      expect(within(dialog).getByRole('button', { name: /^Dividends/ })).toHaveAttribute('aria-pressed', 'false');
      expect(within(dialog).getByRole('button', { name: /^Splits/ })).toHaveAttribute('aria-pressed', 'true');
      await userEvent.click(earnings);
      expect(onToggleEvent).toHaveBeenCalledWith('earnings');
      await userEvent.type(screen.getByRole('searchbox'), 'divid');
      expect(within(dialog).queryByRole('button', { name: /^Earnings/ })).not.toBeInTheDocument();
      expect(within(dialog).getByRole('button', { name: /^Dividends/ })).toBeInTheDocument();
    });

    it('are not counted against the indicator limit', () => {
      render(<IndicatorPicker count={MAX_INDICATORS} onAdd={() => {}} onClose={() => {}} hiddenEvents={[]} onToggleEvent={() => {}} />);
      expect(screen.getByRole('button', { name: /^Splits/ })).toBeEnabled();
    });

    it('without onToggleEvent there is no Events group', () => {
      render(<IndicatorPicker count={0} onAdd={() => {}} onClose={() => {}} />);
      expect(screen.queryByRole('heading', { name: 'Events' })).not.toBeInTheDocument();
    });

    it('IndicatorButton stores the hidden kinds in the layout (none hidden: no field)', async () => {
      let last: Layout | null = null;
      function Harness() {
        const [layout, setLayout] = useState<Layout>({ symbol: 'stock:AAPL', tf: '1D', session: 'rth', chartType: 'candle', indicators: [] });
        last = layout;
        return <IndicatorButton layout={layout} setLayout={(fn) => setLayout(fn)} />;
      }
      render(<Harness />);
      await userEvent.click(screen.getByRole('button', { name: 'Indicators' }));
      await userEvent.click(screen.getByRole('button', { name: /^Splits/ }));
      await userEvent.click(screen.getByRole('button', { name: /^Earnings/ }));
      expect(last!.hiddenEvents).toEqual(['earnings', 'split']);
      await userEvent.click(screen.getByRole('button', { name: /^Splits/ }));
      await userEvent.click(screen.getByRole('button', { name: /^Earnings/ }));
      expect(last!).not.toHaveProperty('hiddenEvents');
    });
  });
});
