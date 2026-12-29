import { describe, expect, it } from 'vitest';
import { CATALOG, catalogEntry, defaultLineColors, indicatorLabel } from '../../src/chart/indicators/catalog';
import indicator, { calcDonchian } from '../../src/chart/indicators/custom/donchian';
import { customIndicatorProblem } from '../../src/chart/indicators/extensions';
import { INDICATOR_PALETTE } from '../../src/chart/theme';

const bar = (high: number, low: number) => ({ open: low, high, low, close: high, volume: 0, timestamp: 0 });

describe('calcDonchian', () => {
  it('is the highest high and lowest low of the last `period` bars (the current one included) and their midpoint', () => {
    const bars = [bar(10, 8), bar(12, 9), bar(11, 7), bar(9, 8), bar(13, 10)];
    expect(calcDonchian(bars, 3)).toEqual([
      { upper: null, middle: null, lower: null },
      { upper: null, middle: null, lower: null },
      { upper: 12, middle: 9.5, lower: 7 },
      { upper: 12, middle: 9.5, lower: 7 },
      { upper: 13, middle: 10, lower: 7 },
    ]);
  });

  it('lets an old extreme drop out of the window', () => {
    const bars = [bar(20, 1), bar(10, 5), bar(10, 5), bar(10, 5)];
    expect(calcDonchian(bars, 2).at(-1)).toEqual({ upper: 10, middle: 7.5, lower: 5 });
  });

  it('returns one result per bar; a period of 1 is the bar itself', () => {
    expect(calcDonchian([], 20)).toEqual([]);
    expect(calcDonchian([bar(4, 2)], 1)).toEqual([{ upper: 4, middle: 3, lower: 2 }]);
    expect(calcDonchian([bar(4, 2), bar(5, 3)], 20).every((r) => r.upper === null)).toBe(true);
  });
});

describe('Donchian channels indicator', () => {
  it('is a valid custom indicator on the price pane, listed right after Bollinger Bands', () => {
    expect(customIndicatorProblem(indicator)).toBeNull();
    expect(catalogEntry('DC')).toMatchObject({
      label: 'Donchian channels', pane: 'main', defaultParams: [20], paramLabels: ['Period'], lines: ['Upper', 'Middle', 'Lower'],
    });
    const names = CATALOG.map((e) => e.name);
    expect(names.indexOf('DC')).toBe(names.indexOf('BOLL') + 1);
    expect(indicatorLabel({ name: 'DC', calcParams: [20] })).toBe('DC(20)');
    expect(indicator.usePricePrecision).toBe(true);
  });

  it('runs the calculation with the indicator period', async () => {
    const bars = [bar(10, 8), bar(12, 9), bar(11, 7)];
    expect(await indicator.template.calc(bars as never, { calcParams: [2] } as never)).toEqual(calcDonchian(bars, 2));
  });

  it.each(['dark', 'light'] as const)('draws its bands apart from Bollinger Bands and its midline like theirs, on the %s theme', (theme) => {
    const p = INDICATOR_PALETTE[theme];
    const [upper, middle, lower] = defaultLineColors('DC', theme);
    const [bollUpper, bollMiddle, bollLower] = defaultLineColors('BOLL', theme);
    expect([upper, middle, lower]).toEqual([p[3], p[0], p[4]]);
    expect([bollUpper, bollLower]).not.toContain(upper);
    expect([bollUpper, bollLower]).not.toContain(lower);
    expect(middle).toBe(bollMiddle);
  });
});
