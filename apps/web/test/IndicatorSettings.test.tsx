import type { IndicatorState } from '@chartmate/shared';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { IndicatorSettings } from '../src/components/IndicatorSettings';

const RSI: IndicatorState = { name: 'RSI', pane: 'sub', calcParams: [6, 12, 24], visible: true };
const BOLL: IndicatorState = { name: 'BOLL', pane: 'main', calcParams: [20, 2], visible: true };
const MA: IndicatorState = { name: 'MA', pane: 'main', calcParams: [5, 10, 30, 60], visible: true };

const save = () => screen.getByRole('button', { name: 'Save' });

/** The color a palette picker button shows (its chip), as #rrggbb. */
function shown(label: string): string {
  const chip = screen.getByRole('button', { name: label }).querySelector<HTMLElement>('.color-picker-chip')!;
  const m = /rgb\((\d+), (\d+), (\d+)\)/.exec(chip.style.backgroundColor);
  return m ? `#${m.slice(1).map((n) => Number(n).toString(16).padStart(2, '0')).join('')}` : chip.style.backgroundColor;
}
/** The swatch name a palette picker button shows ("Gold", "Up color", "Custom #123456", …). */
const shownName = (label: string) => screen.getByRole('button', { name: label }).title.replace(/^Color: /, '');
/** Opens the picker labeled `label` and picks the swatch named `swatch`. */
async function pick(label: string, swatch: string) {
  await userEvent.click(screen.getByRole('button', { name: label }));
  await userEvent.click(screen.getByRole('option', { name: swatch }));
}

describe('IndicatorSettings', () => {
  it('a strategy: titled by its name with its rules, direction as a select, the fee as a decimal that may be 0', async () => {
    const onSave = vi.fn();
    const strat: IndicatorState = { name: 'STRAT_RSI2', pane: 'main', calcParams: [2, 10, 200, 5, 0, 0.1], visible: true };
    render(<IndicatorSettings state={strat} onSave={onSave} onClose={() => {}} />);
    expect(screen.getByRole('dialog', { name: 'RSI 2 pullback settings' })).toBeInTheDocument();
    expect(screen.getByText(/RSI 2 below 10/)).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Colors' })).not.toBeInTheDocument();
    const direction = screen.getByRole('combobox', { name: 'Direction' });
    expect(direction).toHaveDisplayValue('Long only');
    await userEvent.selectOptions(direction, 'Long and short');
    const fee = screen.getByRole('textbox', { name: 'Fee per side (%)' });
    await userEvent.clear(fee);
    await userEvent.type(fee, '0');
    await userEvent.click(save());
    expect(onSave).toHaveBeenCalledWith({ ...strat, calcParams: [2, 10, 200, 5, 2, 0] });
  });


  it('renders a dialog with one numeric input per param and one palette color picker per line', () => {
    render(<IndicatorSettings state={RSI} onSave={() => {}} onClose={() => {}} />);
    expect(screen.getByRole('dialog', { name: /RSI/ })).toHaveAttribute('aria-modal', 'true');
    expect(screen.getByLabelText('RSI1 period')).toHaveValue('6');
    expect(screen.getByLabelText('RSI2 period')).toHaveValue('12');
    expect(screen.getByLabelText('RSI3 period')).toHaveValue('24');
    // Palette swatches only: no free color input anywhere in the dialog.
    expect(document.querySelector('input[type="color"]')).toBeNull();
    expect(shownName('RSI1 color')).toBe('Gold');
    expect(shownName('RSI3 color')).toBe('Cyan');
  });

  it('entering 0 for an RSI period shows an error and disables Save', async () => {
    const onSave = vi.fn();
    render(<IndicatorSettings state={RSI} onSave={onSave} onClose={() => {}} />);
    const input = screen.getByLabelText('RSI1 period');
    await userEvent.clear(input);
    await userEvent.type(input, '0');
    expect(screen.getByText(/whole number/i)).toBeInTheDocument();
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(save()).toBeDisabled();
    await userEvent.clear(input);
    await userEvent.type(input, '2.5');
    expect(save()).toBeDisabled();
  });

  it('a valid edit saves the new params (no colors unless changed)', async () => {
    const onSave = vi.fn();
    const onClose = vi.fn();
    render(<IndicatorSettings state={RSI} onSave={onSave} onClose={onClose} />);
    const input = screen.getByLabelText('RSI1 period');
    await userEvent.clear(input);
    await userEvent.type(input, '14');
    expect(save()).toBeEnabled();
    await userEvent.click(save());
    expect(onSave).toHaveBeenCalledWith({ name: 'RSI', pane: 'sub', calcParams: [14, 12, 24], visible: true });
    expect(onClose).toHaveBeenCalled();
  });

  it('BOLL std-dev accepts decimals; a picked swatch is saved as a palette reference in lineColors', async () => {
    const onSave = vi.fn();
    render(<IndicatorSettings state={BOLL} onSave={onSave} onClose={() => {}} />);
    const sd = screen.getByLabelText('Std dev');
    await userEvent.clear(sd);
    await userEvent.type(sd, '2.5');
    await pick('Middle color', 'Orange');
    await userEvent.click(save());
    const saved = onSave.mock.calls[0]![0] as IndicatorState;
    expect(saved.calcParams).toEqual([20, 2.5]);
    // Only the edited line is stored ('' = theme default), so the others keep following the theme.
    expect(saved.lineColors).toEqual(['', 'palette:3']);
  });

  it('Escape in an open swatch popover closes the popover only, not the dialog', async () => {
    const onClose = vi.fn();
    render(<IndicatorSettings state={RSI} onSave={() => {}} onClose={onClose} />);
    await userEvent.click(screen.getByRole('button', { name: 'RSI1 color' }));
    expect(screen.getByRole('listbox', { name: 'RSI1 color' })).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('Reset restores default params and colors', async () => {
    const onSave = vi.fn();
    render(<IndicatorSettings state={{ ...RSI, calcParams: [3, 4, 5], lineColors: ['#000000', '#111111', '#222222'] }} onSave={onSave} onClose={() => {}} />);
    await userEvent.click(screen.getByRole('button', { name: 'Reset' }));
    expect(screen.getByLabelText('RSI1 period')).toHaveValue('6');
    await userEvent.click(save());
    const saved = onSave.mock.calls[0]![0] as IndicatorState;
    expect(saved.calcParams).toEqual([6, 12, 24]);
    // Clean shape: colors equal to the defaults are dropped (the adapter writes the defaults back itself).
    expect(saved).not.toHaveProperty('lineColors');
  });

  it('stored colors that all equal the defaults are dropped on save (clean shape)', async () => {
    const onSave = vi.fn();
    render(<IndicatorSettings state={{ ...RSI, lineColors: ['#f2b861', '#a99bff', '#3fc8e4'] }} onSave={onSave} onClose={() => {}} />);
    await userEvent.click(save());
    expect(onSave.mock.calls[0]![0]).not.toHaveProperty('lineColors');
  });

  it('migrates stored calcParams shorter than the param labels: padded with defaults, silently, saved clean', async () => {
    const onSave = vi.fn();
    render(<IndicatorSettings state={{ ...RSI, calcParams: [7] }} onSave={onSave} onClose={() => {}} />);
    expect(screen.getByLabelText('RSI1 period')).toHaveValue('7');
    expect(screen.getByLabelText('RSI2 period')).toHaveValue('12');
    expect(screen.getByLabelText('RSI3 period')).toHaveValue('24');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(document.querySelector('.settings-error')).toBeNull();
    await userEvent.click(save());
    expect(onSave.mock.calls[0]![0].calcParams).toEqual([7, 12, 24]);
  });

  it('Cancel / Escape close without saving', async () => {
    const onSave = vi.fn();
    const onClose = vi.fn();
    render(<IndicatorSettings state={RSI} onSave={onSave} onClose={onClose} />);
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await userEvent.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(2);
    expect(onSave).not.toHaveBeenCalled();
  });

  describe('reference levels', () => {
    const show = () => screen.getByRole('checkbox', { name: 'Show reference lines' });
    const values = () => screen.getByLabelText('Values');

    it('oscillators show their default levels (old layouts without levels); unchanged levels are not saved', async () => {
      const onSave = vi.fn();
      render(<IndicatorSettings state={RSI} onSave={onSave} onClose={() => {}} />);
      expect(screen.getByRole('group', { name: 'Levels' })).toBeInTheDocument();
      expect(show()).toBeChecked();
      expect(values()).toHaveValue('70, 30');
      await userEvent.click(save());
      expect(onSave.mock.calls[0]![0]).toEqual(RSI);
    });

    it('overlays have no Levels section', () => {
      render(<IndicatorSettings state={BOLL} onSave={() => {}} onClose={() => {}} />);
      expect(screen.queryByRole('group', { name: 'Levels' })).not.toBeInTheDocument();
    });

    it('edited values and the hide toggle are saved; stored values are shown', async () => {
      const onSave = vi.fn();
      render(<IndicatorSettings state={{ ...RSI, levels: [80, 20] }} onSave={onSave} onClose={() => {}} />);
      expect(values()).toHaveValue('80, 20');
      await userEvent.clear(values());
      await userEvent.type(values(), '75, 50, 25');
      await userEvent.click(show());
      expect(values()).toBeDisabled();
      await userEvent.click(save());
      expect(onSave.mock.calls[0]![0]).toEqual({ ...RSI, levels: [75, 50, 25], showLevels: false });
    });

    it('invalid values show an error and disable Save while the levels are shown', async () => {
      render(<IndicatorSettings state={RSI} onSave={() => {}} onClose={() => {}} />);
      await userEvent.clear(values());
      await userEvent.type(values(), '70, high');
      expect(values()).toHaveAttribute('aria-invalid', 'true');
      expect(save()).toBeDisabled();
      await userEvent.clear(values());
      await userEvent.type(values(), '1 2 3 4 5 6');
      expect(screen.getByText('At most 5 levels')).toBeInTheDocument();
      await userEvent.click(show()); // hidden levels never block saving
      expect(save()).toBeEnabled();
    });

    it('clearing the values saves an empty list (no lines)', async () => {
      const onSave = vi.fn();
      render(<IndicatorSettings state={RSI} onSave={onSave} onClose={() => {}} />);
      await userEvent.clear(values());
      await userEvent.click(save());
      expect(onSave.mock.calls[0]![0]).toEqual({ ...RSI, levels: [] });
    });

    it('Reset restores the default levels and shows them', async () => {
      const onSave = vi.fn();
      render(<IndicatorSettings state={{ ...RSI, levels: [90, 10], showLevels: false }} onSave={onSave} onClose={() => {}} />);
      expect(show()).not.toBeChecked();
      await userEvent.click(screen.getByRole('button', { name: 'Reset' }));
      expect(show()).toBeChecked();
      expect(values()).toHaveValue('70, 30');
      await userEvent.click(save());
      const saved = onSave.mock.calls[0]![0] as IndicatorState;
      expect(saved).not.toHaveProperty('levels');
      expect(saved).not.toHaveProperty('showLevels');
    });
  });

  it('VWAP from an older layout (no params) shows its rolling days at 0 and saves them', async () => {
    const onSave = vi.fn();
    render(<IndicatorSettings state={{ name: 'VWAP', pane: 'main', calcParams: [], visible: true }} onSave={onSave} onClose={() => {}} />);
    const days = screen.getByLabelText('Rolling days (0: each session)');
    expect(days).toHaveValue('0');
    await userEvent.clear(days);
    await userEvent.type(days, '30');
    await userEvent.click(save());
    expect(onSave).toHaveBeenCalledWith({ name: 'VWAP', pane: 'main', calcParams: [30], visible: true });
  });

  it('an indicator with no params says so (every catalog one has some now: e.g. one saved by a newer version)', () => {
    render(<IndicatorSettings state={{ name: 'NOPE', pane: 'sub', calcParams: [], visible: true }} onSave={() => {}} onClose={() => {}} />);
    expect(screen.getByText(/no parameters/i)).toBeInTheDocument();
    expect(save()).toBeEnabled();
  });

  describe('periods that can be added and removed (MA, EMA)', () => {
    it('removing periods down to one line saves just that period; the kept line keeps its color', async () => {
      const onSave = vi.fn();
      render(<IndicatorSettings state={MA} onSave={onSave} onClose={() => {}} />);
      expect(shownName('MA4 color')).toBe('Orange');
      for (let i = 0; i < 3; i++) await userEvent.click(screen.getByRole('button', { name: 'Remove MA1 period' }));
      expect(screen.getByLabelText('MA1 period')).toHaveValue('60');
      expect(screen.queryByLabelText('MA2 period')).toBeNull();
      expect(shownName('MA1 color')).toBe('Orange');
      // The last period cannot be removed.
      expect(screen.queryByRole('button', { name: 'Remove MA1 period' })).toBeNull();
      await userEvent.click(save());
      expect(onSave).toHaveBeenCalledWith({ name: 'MA', pane: 'main', calcParams: [60], visible: true, lineColors: ['palette:3'] });
    });

    it('Add period appends an unused default with its palette color, up to six lines', async () => {
      const onSave = vi.fn();
      render(<IndicatorSettings state={{ ...MA, calcParams: [50] }} onSave={onSave} onClose={() => {}} />);
      await userEvent.click(screen.getByRole('button', { name: 'Add period' }));
      expect(screen.getByLabelText('MA2 period')).toHaveValue('5');
      expect(shownName('MA2 color')).toBe('Violet');
      for (let i = 0; i < 4; i++) await userEvent.click(screen.getByRole('button', { name: 'Add period' }));
      expect(screen.getByLabelText('MA6 period')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Add period' })).toBeDisabled();
      await userEvent.click(save());
      expect(onSave.mock.calls[0]![0]).toEqual({ name: 'MA', pane: 'main', calcParams: [50, 5, 10, 30, 60, 120], visible: true });
    });

    it('Reset brings back the default periods; indicators with fixed params have no Add period', async () => {
      render(<IndicatorSettings state={{ ...MA, calcParams: [50] }} onSave={() => {}} onClose={() => {}} />);
      await userEvent.click(screen.getByRole('button', { name: 'Reset' }));
      expect(screen.getByLabelText('MA4 period')).toHaveValue('60');
    });

    it('a fixed-params indicator (RSI) offers no Add period or remove buttons', () => {
      render(<IndicatorSettings state={RSI} onSave={() => {}} onClose={() => {}} />);
      expect(screen.queryByRole('button', { name: 'Add period' })).toBeNull();
      expect(screen.queryByRole('button', { name: /^Remove / })).toBeNull();
    });
  });
});
