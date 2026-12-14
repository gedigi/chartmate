import { describe, expect, it } from 'vitest';
import { INDICATOR_PALETTE } from '../../src/chart/theme';
import {
  CATALOG, catalogEntry, defaultLineColor, defaultLineColors, defaultLineToken, effectiveLineColor, indicatorLabel, lineColorOverride, lineNamesFor,
  MAX_VARIABLE_LINES, migrateCalcParams, nextPeriod, paramLabelsFor, sparseLineColors, validateParam,
} from '../../src/chart/indicators/catalog';
import { CUSTOM_INDICATORS } from '../../src/chart/indicators/extensions';

describe('CATALOG', () => {
  it('every entry has one label per default param', () => {
    for (const e of CATALOG) expect(e.paramLabels.length, e.name).toBe(e.defaultParams.length);
  });

  it('names are unique', () => {
    const names = CATALOG.map((e) => e.name);
    expect(new Set(names).size).toBe(names.length);
  });

  it('contains the built-ins and the custom VWAP/ATR with the agreed labels and defaults', () => {
    expect(catalogEntry('MA')).toMatchObject({ label: 'Moving average (SMA)', pane: 'main', defaultParams: [5, 10, 30, 60] });
    expect(catalogEntry('SMA')).toMatchObject({ label: 'SMA (weighted, KLine)', pane: 'sub', defaultParams: [12, 2] });
    expect(catalogEntry('BOLL')).toMatchObject({ pane: 'main', defaultParams: [20, 2] });
    expect(catalogEntry('VWAP')).toMatchObject({ label: 'VWAP (by session or rolling days)', pane: 'main', defaultParams: [0], paramMin: [0] });
    expect(catalogEntry('VWAP')!.description).toMatch(/1D and longer/);
    expect(catalogEntry('ATR')).toMatchObject({ label: 'Average true range', pane: 'sub', defaultParams: [14] });
    expect(catalogEntry('RSI')).toMatchObject({ pane: 'sub', defaultParams: [6, 12, 24] });
    expect(catalogEntry('NOPE')).toBeUndefined();
    const expected = ['MA', 'EMA', 'BOLL', 'SAR', 'VWAP', 'BBI', 'VOL', 'MACD', 'RSI', 'KDJ', 'CCI', 'ATR', 'OBV', 'WR', 'DMI', 'ROC', 'MTM', 'TRIX', 'AO', 'SMA'];
    for (const n of expected) expect(catalogEntry(n), n).toBeDefined();
  });

  it('every line-color slot is named and there are at most 5', () => {
    for (const e of CATALOG) {
      expect(e.lines.length, e.name).toBeLessThanOrEqual(5);
      for (const l of e.lines) expect(l.length).toBeGreaterThan(0);
    }
  });
});

describe('default line colors (per-theme categorical palette)', () => {
  const DARK = ['#f2b861', '#a99bff', '#3fc8e4', '#ff8f5a', '#f27bd0', '#6f9dff'];
  const LIGHT = ['#c98512', '#5b49e0', '#0a8ea6', '#e0621a', '#c8399a', '#2f62d6'];
  // Slot (1-based) of each line, in figure order.
  const SLOTS: Record<string, number[]> = {
    MA: [1, 2, 3, 4], EMA: [1, 2, 3], BOLL: [2, 1, 3], SAR: [], BBI: [1], VWAP: [6], VOL: [1, 2, 3], MACD: [1, 2],
    RSI: [1, 2, 3], KDJ: [1, 2, 3], CCI: [1], ATR: [1], OBV: [1, 2], WR: [1, 2, 3], DMI: [1, 2, 3, 4], ROC: [1, 2],
    MTM: [1, 2], TRIX: [1, 2], AO: [], SMA: [1], WYCKOFF: [], PPO: [1, 2],
  };

  it('palettes are fixed per theme', () => {
    expect([...INDICATOR_PALETTE.dark]).toEqual(DARK);
    expect([...INDICATOR_PALETTE.light]).toEqual(LIGHT);
  });

  // Pins the shipped indicators; an added indicator pins its own slots in its test (see scripts/new-indicator.mjs).
  it('every shipped indicator line takes the palette color of its documented slot, in both themes', () => {
    for (const [name, slots] of Object.entries(SLOTS)) {
      const e = catalogEntry(name);
      expect(e, `${name} is in the catalog`).toBeDefined();
      expect(defaultLineColors(name, 'dark'), name).toEqual(slots.map((s) => DARK[s - 1]));
      expect(defaultLineColors(name, 'light'), name).toEqual(slots.map((s) => LIGHT[s - 1]));
      expect(slots, name).toHaveLength(e!.lines.length);
    }
  });

  it('no indicator has more lines than palette slots (no wrapping), and lines within one indicator are distinct', () => {
    for (const e of CATALOG) {
      expect(e.lines.length, e.name).toBeLessThanOrEqual(INDICATOR_PALETTE.dark.length);
      expect(new Set(defaultLineColors(e.name, 'dark')).size, e.name).toBe(e.lines.length);
    }
  });

  it('VWAP is slot 6 (blue: no other price-pane overlay uses it), and its template carries no fixed color', () => {
    expect(defaultLineColor(0, 'VWAP', 'dark')).toBe('#6f9dff');
    expect(defaultLineColor(0, 'VWAP', 'light')).toBe('#2f62d6');
    const others = CATALOG.filter((e) => e.pane === 'main' && e.name !== 'VWAP').flatMap((e) => defaultLineColors(e.name, 'dark'));
    expect(others).not.toContain('#6f9dff');
    const tpl = CUSTOM_INDICATORS.find((c) => c.catalog.name === 'VWAP')!.template;
    expect(tpl.styles?.lines?.[0]?.color).toBeUndefined();
  });

  it('unknown indicators fall back to the palette by line index', () => {
    expect(defaultLineColor(1, undefined, 'light')).toBe('#5b49e0');
    expect(defaultLineColor(0, 'NOPE', 'dark')).toBe('#f2b861');
  });
});

describe('palette references as line colors', () => {
  const RSI = { name: 'RSI' };
  it('a line\'s default reference is its palette slot (BOLL maps its lines through lineSlots)', () => {
    expect(defaultLineToken(0, 'RSI')).toBe('palette:0');
    expect(['Upper', 'Middle', 'Lower'].map((_, i) => defaultLineToken(i, 'BOLL'))).toEqual(['palette:1', 'palette:0', 'palette:2']);
  });

  it('a reference resolves to the palette color of the active theme, so it follows theme switches', () => {
    const s = { ...RSI, lineColors: ['palette:3'] };
    expect(effectiveLineColor(s, 0, 'dark')).toBe(INDICATOR_PALETTE.dark[3]);
    expect(effectiveLineColor(s, 0, 'light')).toBe(INDICATOR_PALETTE.light[3]);
  });

  it('up / down references resolve to the (custom) candle colors', () => {
    const appearance = { dark: { upColor: '#3366ff', downColor: '#ffaa00' } };
    expect(effectiveLineColor({ ...RSI, lineColors: ['down'] }, 0, 'dark', appearance)).toBe('#ffaa00');
  });

  it('the line\'s own default reference is no override; any other reference is', () => {
    expect(lineColorOverride('RSI', 1, 'palette:1')).toBeUndefined();
    expect(lineColorOverride('RSI', 1, 'palette:4')).toBe('palette:4');
    expect(lineColorOverride('RSI', 1, 'muted')).toBe('muted');
    // Hex colors saved before references keep working exactly as before.
    expect(lineColorOverride('RSI', 0, '#123456')).toBe('#123456');
    expect(lineColorOverride('RSI', 0, INDICATOR_PALETTE.light[0])).toBeUndefined();
  });

  it('sparseLineColors stores only the picked references (defaults become empty, trailing ones trimmed)', () => {
    expect(sparseLineColors('RSI', ['palette:0', 'palette:5', 'palette:2'])).toEqual(['', 'palette:5']);
    expect(sparseLineColors('RSI', ['palette:0', 'palette:1', 'palette:2'])).toBeUndefined();
  });
});

describe('indicatorLabel', () => {
  it('shows the name with params, or just the name when there are none', () => {
    expect(indicatorLabel({ name: 'RSI', calcParams: [14] })).toBe('RSI(14)');
    expect(indicatorLabel({ name: 'BOLL', calcParams: [20, 2.5] })).toBe('BOLL(20, 2.5)');
    expect(indicatorLabel({ name: 'VWAP', calcParams: [] })).toBe('VWAP');
  });
});

describe('validateParam', () => {
  it('requires integers ≥ 1 by default', () => {
    expect(validateParam('RSI', 0, '14')).toBeNull();
    expect(validateParam('RSI', 0, '0')).toMatch(/whole number/i);
    expect(validateParam('RSI', 0, '2.5')).toMatch(/whole number/i);
    expect(validateParam('RSI', 0, '')).toMatch(/required/i);
    expect(validateParam('RSI', 0, 'abc')).toMatch(/number/i);
  });

  it('caps integer periods at 1000', () => {
    expect(validateParam('RSI', 0, '1000')).toBeNull();
    expect(validateParam('RSI', 0, '1001')).toBe('Must be at most 1000');
  });

  it('allows decimals > 0 for the BOLL std-dev and all SAR params', () => {
    expect(validateParam('BOLL', 1, '2.5')).toBeNull();
    expect(validateParam('BOLL', 1, '0')).toMatch(/greater than 0/i);
    expect(validateParam('BOLL', 0, '2.5')).toMatch(/whole number/i);
    expect(validateParam('SAR', 0, '0.5')).toBeNull();
    expect(validateParam('SAR', 2, '-1')).toMatch(/greater than 0/i);
  });

  it('honors per-param integer ranges (WYCKOFF: sensitivity 0–50, lengths ≥ 1)', () => {
    expect(validateParam('WYCKOFF', 0, '14')).toBeNull();
    expect(validateParam('WYCKOFF', 0, '0')).toBe('Must be a whole number ≥ 1');
    expect(validateParam('WYCKOFF', 1, '0')).toBeNull();
    expect(validateParam('WYCKOFF', 1, '50')).toBeNull();
    expect(validateParam('WYCKOFF', 1, '51')).toBe('Must be at most 50');
    expect(validateParam('WYCKOFF', 1, '-1')).toBe('Must be a whole number ≥ 0');
    expect(validateParam('WYCKOFF', 1, '2.5')).toBe('Must be a whole number ≥ 0');
    expect(validateParam('WYCKOFF', 2, '0')).toBe('Must be a whole number ≥ 1');
    expect(validateParam('WYCKOFF', 2, '5')).toBeNull();
  });
});

describe('WYCKOFF catalog entry', () => {
  it('is an overlay with the agreed label, params and labels', () => {
    expect(catalogEntry('WYCKOFF')).toMatchObject({
      label: 'Wyckoff accumulation and distribution', pane: 'main', defaultParams: [14, 20, 5],
      paramLabels: ['RSI length', 'Trend sensitivity', 'Pivot length'], lines: [],
      paramMin: [1, 0, 1], paramMax: [1000, 50, 1000],
    });
  });
});

describe('migrateCalcParams', () => {
  it('pads stored params shorter than the catalog labels with the defaults', () => {
    expect(migrateCalcParams('RSI', [7])).toEqual([7, 12, 24]);
    expect(migrateCalcParams('RSI', [])).toEqual([6, 12, 24]);
  });
  it('drops extra params beyond the catalog labels and keeps complete ones unchanged', () => {
    expect(migrateCalcParams('RSI', [1, 2, 3, 4])).toEqual([1, 2, 3]);
    const full = [5, 6, 7];
    expect(migrateCalcParams('RSI', full)).toEqual(full);
  });
  it('leaves unknown indicators as stored', () => {
    expect(migrateCalcParams('NOPE', [1])).toEqual([1]);
  });
});

describe('indicators with periods the user adds and removes (MA, EMA)', () => {
  it('MA and EMA take a list of periods, up to one line per palette slot', () => {
    expect(catalogEntry('MA')!.variableParams).toEqual({ min: 1, max: MAX_VARIABLE_LINES });
    expect(catalogEntry('EMA')!.variableParams).toEqual({ min: 1, max: MAX_VARIABLE_LINES });
    expect(catalogEntry('RSI')!.variableParams).toBeUndefined();
    expect(MAX_VARIABLE_LINES).toBe(6);
  });

  it('migrateCalcParams keeps their own count (a single MA 50), at most the max; an empty list gets the defaults', () => {
    expect(migrateCalcParams('MA', [50])).toEqual([50]);
    expect(migrateCalcParams('EMA', [9, 21])).toEqual([9, 21]);
    expect(migrateCalcParams('MA', [5, 10, 30, 60])).toEqual([5, 10, 30, 60]); // older layouts unchanged
    expect(migrateCalcParams('MA', [1, 2, 3, 4, 5, 6, 7, 8])).toEqual([1, 2, 3, 4, 5, 6]);
    expect(migrateCalcParams('MA', [])).toEqual([5, 10, 30, 60]);
  });

  it('labels and lines follow the count; fixed indicators keep the catalog ones', () => {
    expect(paramLabelsFor('MA', 2)).toEqual(['MA1 period', 'MA2 period']);
    expect(lineNamesFor('EMA', [50])).toEqual(['EMA1']);
    expect(lineNamesFor('MA', [5, 10, 20, 50, 100, 200])).toHaveLength(6);
    expect(paramLabelsFor('BOLL', 2)).toEqual(['Period', 'Std dev']);
    expect(lineNamesFor('BOLL', [20, 2])).toEqual(['Upper', 'Middle', 'Lower']);
    expect(paramLabelsFor('NOPE', 2)).toEqual(['Param 1', 'Param 2']);
  });

  it('nextPeriod: the first unused default, else double the largest (capped, never a duplicate)', () => {
    expect(nextPeriod('MA', [50])).toBe(5);
    expect(nextPeriod('MA', [5, 10, 30, 60])).toBe(120);
    expect(nextPeriod('EMA', [6, 12, 20])).toBe(40);
    expect(nextPeriod('MA', [5, 10, 30, 60, 1000])).toBe(999);
  });
});

describe('TWAP', () => {
  it('is a price-pane overlay listed right after VWAP, in its own palette slot (pink), with the rolling days param', () => {
    const e = catalogEntry('TWAP')!;
    expect(e).toMatchObject({ label: 'TWAP (by session or rolling days)', pane: 'main', defaultParams: [0], lines: ['TWAP'], lineSlots: [4] });
    const names = CATALOG.map((c) => c.name);
    expect(names.indexOf('TWAP')).toBe(names.indexOf('VWAP') + 1);
    expect(defaultLineToken(0, 'TWAP')).toBe('palette:4');
  });
});

describe('VWAP / TWAP rolling days', () => {
  it('days are a whole number from 0 (by session) to 1000; older layouts without the param read as 0', () => {
    for (const name of ['VWAP', 'TWAP']) {
      expect(validateParam(name, 0, '0')).toBeNull();
      expect(validateParam(name, 0, '30')).toBeNull();
      expect(validateParam(name, 0, '-1')).toMatch(/≥ 0/);
      expect(validateParam(name, 0, '2.5')).toMatch(/whole number/);
      expect(migrateCalcParams(name, [])).toEqual([0]);
    }
  });

  it('the chip says the window only when there is one: VWAP, VWAP 30d', () => {
    expect(indicatorLabel({ name: 'VWAP', calcParams: [0] })).toBe('VWAP');
    expect(indicatorLabel({ name: 'VWAP', calcParams: [] })).toBe('VWAP');
    expect(indicatorLabel({ name: 'TWAP', calcParams: [30] })).toBe('TWAP 30d');
    expect(indicatorLabel({ name: 'RSI', calcParams: [6, 12, 24] })).toBe('RSI(6, 12, 24)');
  });
});
