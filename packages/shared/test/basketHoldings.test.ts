import { describe, expect, it } from 'vitest';
import { basketHoldings } from '../src/basket.js';
import type { BasketVersion } from '../src/types.js';

const DAY = 86_400_000;
const at = (d: string) => Date.parse(`${d}T12:00:00Z`);

describe('basketHoldings', () => {
  const versions: BasketVersion[] = [
    { effectiveFrom: '2024-01-02', weights: { 'stock:AAPL': 0.5, 'crypto:BTC': 0.5 } },
    { effectiveFrom: '2024-06-03', weights: { 'stock:MSFT': 0.2, 'stock:AAPL': 0.5, 'stock:NVDA': 0.3 } },
  ];

  it('lists the holdings of the version in effect, largest allocation first, in percent', () => {
    expect(basketHoldings(versions, at('2024-07-01'))).toEqual([
      { id: 'stock:AAPL', pct: 50 },
      { id: 'stock:NVDA', pct: 30 },
      { id: 'stock:MSFT', pct: 20 },
    ]);
  });

  it('a version dated later is not in effect yet; one starting today is', () => {
    expect(basketHoldings(versions, at('2024-06-02')).map((h) => h.id)).toEqual(['stock:AAPL', 'crypto:BTC']);
    expect(basketHoldings(versions, Date.parse('2024-06-03T00:00:00Z')).map((h) => h.id)).toEqual(['stock:AAPL', 'stock:NVDA', 'stock:MSFT']);
  });

  it('before the first version (a basket starting tomorrow): its first version', () => {
    expect(basketHoldings(versions, at('2024-01-02') - DAY).map((h) => h.id)).toEqual(['stock:AAPL', 'crypto:BTC']);
  });

  it('equal allocations keep a stable order (by ticker); weights not summing to 1 are shown as shares of their sum', () => {
    expect(basketHoldings([{ effectiveFrom: '2024-01-02', weights: { 'stock:MSFT': 2, 'stock:AAPL': 2, 'stock:V': 4 } }], at('2024-02-01')))
      .toEqual([{ id: 'stock:V', pct: 50 }, { id: 'stock:AAPL', pct: 25 }, { id: 'stock:MSFT', pct: 25 }]);
  });

  it('nothing to list: no versions, or weights that cannot be shares', () => {
    expect(basketHoldings([], at('2024-01-01'))).toEqual([]);
    expect(basketHoldings([{ effectiveFrom: '2024-01-02', weights: {} }], at('2024-02-01'))).toEqual([]);
  });
});
