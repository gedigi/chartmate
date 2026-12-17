import type { Bar, BasketVersion, Marker, SymbolId } from './types.js';
import { parseSymbolId } from './types.js';
import { nyToUtc, parseDateString, utcDateString } from './nytime.js';

const DAY_MS = 86_400_000;

export class BasketValidationError extends Error {
  /**
   * @param symbol for missing-data errors: the constituent lacking data.
   * @param needTs for missing-data errors: a close before this ts was needed (absent = any data at all).
   */
  constructor(message: string, readonly symbol?: SymbolId, readonly needTs?: number) {
    super(message);
    this.name = 'BasketValidationError';
  }
}

/** Most constituents a single basket version may hold. */
export const MAX_CONSTITUENTS = 50;
/** Most versions a basket may hold. */
export const MAX_BASKET_VERSIONS = 100;
/** Most distinct constituents across all of a basket's versions. */
export const MAX_BASKET_SYMBOLS = 100;
/** Earliest allowed `effectiveFrom`. */
export const MIN_EFFECTIVE_DATE = '1970-01-01';

/** Latest allowed `effectiveFrom` (YYYY-MM-DD): tomorrow, UTC. */
export function maxEffectiveDate(now: number = Date.now()): string {
  return utcDateString(Math.floor(now / DAY_MS) * DAY_MS + DAY_MS);
}

export function validateVersions(versions: BasketVersion[], opts: { now?: number } = {}): void {
  if (versions.length === 0) throw new BasketValidationError('Basket needs at least one version');
  if (versions.length > MAX_BASKET_VERSIONS) throw new BasketValidationError(`A basket may have at most ${MAX_BASKET_VERSIONS} versions`);
  const symbols = new Set(versions.flatMap((v) => Object.keys(v.weights ?? {})));
  if (symbols.size > MAX_BASKET_SYMBOLS) {
    throw new BasketValidationError(`A basket may hold at most ${MAX_BASKET_SYMBOLS} different symbols across its versions`);
  }
  const maxDate = maxEffectiveDate(opts.now ?? Date.now());
  const minTs = parseDateString(MIN_EFFECTIVE_DATE);
  const maxTs = parseDateString(maxDate);
  let prevTs = -Infinity;
  versions.forEach((v, k) => {
    const label = `Version ${k + 1}`;
    let ts: number;
    try {
      ts = parseDateString(v.effectiveFrom);
    } catch {
      throw new BasketValidationError(`${label}: invalid effectiveFrom date ${v.effectiveFrom}`);
    }
    if (ts < minTs || ts > maxTs) {
      throw new BasketValidationError(`${label}: Effective date must be between ${MIN_EFFECTIVE_DATE} and ${maxDate}`);
    }
    if (ts <= prevTs) throw new BasketValidationError(`${label}: effectiveFrom must be strictly after the previous version`);
    prevTs = ts;
    const entries = Object.entries(v.weights);
    if (entries.length === 0) throw new BasketValidationError(`${label}: no weights`);
    if (entries.length > MAX_CONSTITUENTS) {
      throw new BasketValidationError(`${label}: at most ${MAX_CONSTITUENTS} constituents (got ${entries.length})`);
    }
    let sum = 0;
    for (const [id, w] of entries) {
      let cls: string;
      try {
        cls = parseSymbolId(id).assetClass;
      } catch {
        throw new BasketValidationError(`${label}: invalid constituent ${id}`);
      }
      if (cls !== 'stock' && cls !== 'crypto') throw new BasketValidationError(`${label}: ${id} cannot be a constituent (no nested baskets)`);
      if (typeof w !== 'number' || !Number.isFinite(w) || w <= 0) throw new BasketValidationError(`${label}: weight for ${id} must be a positive number`);
      sum += w;
    }
    if (Math.abs(sum - 1) > 1e-6) throw new BasketValidationError(`${label}: weights must sum to 1 (got ${sum})`);
  });
}

export function normalizeWeights(w: Record<string, number>): Record<string, number> {
  const sum = Object.values(w).reduce((a, b) => a + b, 0);
  if (!(sum > 0) || !Number.isFinite(sum)) throw new Error('Weights must sum to a positive number');
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(w)) out[k] = v / sum;
  return out;
}

const tickerOf = (id: SymbolId): string => id.slice(id.indexOf(':') + 1);

/** A basket holding and its share of the version's weights, in percent. */
export interface BasketHolding { id: SymbolId; pct: number }

/**
 * The holdings of the basket version in effect at `now` (the last one whose `effectiveFrom` has started, UTC; the first
 * one when none has yet), largest allocation first (ties by ticker). Allocations are the version's weights as
 * percentages of their sum.
 */
export function basketHoldings(versions: readonly BasketVersion[], now: number = Date.now()): BasketHolding[] {
  if (versions.length === 0) return [];
  const today = utcDateString(now);
  const sorted = [...versions].sort((a, b) => (a.effectiveFrom < b.effectiveFrom ? -1 : a.effectiveFrom > b.effectiveFrom ? 1 : 0));
  const current = sorted.filter((v) => v.effectiveFrom <= today).at(-1) ?? sorted[0]!;
  const entries = Object.entries(current.weights).filter(([, w]) => Number.isFinite(w) && w > 0);
  const sum = entries.reduce((a, [, w]) => a + w, 0);
  if (!(sum > 0)) return [];
  return entries
    .map(([id, w]) => ({ id: id as SymbolId, pct: (w / sum) * 100 }))
    .sort((a, b) => b.pct - a.pct || tickerOf(a.id).localeCompare(tickerOf(b.id)) || a.id.localeCompare(b.id));
}

export type DailySeries = Record<SymbolId, Bar[]>;
export interface VersionUnits { effectiveTs: number; units: Record<SymbolId, number>; levelAtStart: number }
export interface UnitsResult { versions: VersionUnits[]; startTs: number; notices: string[] }

/** Index of the first bar with ts >= t (bars ascending). */
function lowerBound(bars: Bar[], t: number): number {
  let lo = 0;
  let hi = bars.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (bars[mid]!.ts < t) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** Most consecutive invalid daily closes skipped to find a valid one to size at. */
const MAX_INVALID_CLOSES = 5;
/** How far back (calendar days before the latest invalid close) a valid close to size at may be. */
const MAX_WALK_BACK_MS = 10 * DAY_MS;

const validClose = (c: number) => Number.isFinite(c) && c > 0;

/**
 * `id`'s close before `ts` for sizing: the last bar's, or, when that close is not a positive finite number (bad
 * provider data would size infinite, negative or NaN units), the last valid one up to MAX_INVALID_CLOSES bars and
 * MAX_WALK_BACK_MS further back, with a notice. Throws when there is no bar (`missing` message) or no valid close in
 * reach.
 */
function sizingClose(daily: DailySeries, id: SymbolId, ts: number, missing: string, notices: Set<string>): number {
  const bars = daily[id];
  const i = bars ? lowerBound(bars, ts) : 0;
  if (i === 0) throw new BasketValidationError(missing, id, ts);
  const oldest = bars![i - 1]!.ts - MAX_WALK_BACK_MS;
  for (let j = i - 1; j >= Math.max(0, i - 1 - MAX_INVALID_CLOSES); j--) {
    const b = bars![j]!;
    if (b.ts < oldest) break;
    if (!validClose(b.close)) continue;
    if (j < i - 1) {
      const skipped = bars!.slice(j + 1, i).map((x) => utcDateString(x.ts)).join(', ');
      notices.add(`${id}: invalid close on ${skipped}; sized at the close of ${utcDateString(b.ts)}.`);
    }
    return b.close;
  }
  throw new BasketValidationError(`${id} has no valid close before ${utcDateString(ts)}`, id, ts);
}

export function computeVersionUnits(versions: BasketVersion[], daily: DailySeries, baseValue: number): UnitsResult {
  if (!Number.isFinite(baseValue) || !(baseValue > 0)) throw new BasketValidationError('baseValue must be a positive finite number');
  const v0 = versions[0];
  if (!v0) throw new BasketValidationError('Basket needs at least one version');
  const notices: string[] = [];
  const skips = new Set<string>(); // notices about invalid closes, once each
  const T = parseDateString(v0.effectiveFrom);

  let S = T;
  let limitingId: SymbolId | undefined;
  for (const id of Object.keys(v0.weights)) {
    const bars = daily[id];
    if (!bars || bars.length === 0) throw new BasketValidationError('No data for ' + id, id);
    const cand = bars[0]!.ts + DAY_MS;
    if (cand > S) {
      S = cand;
      limitingId = id;
    }
  }
  if (S > T && limitingId !== undefined) {
    notices.push(`Basket starts ${utcDateString(S)}: ${limitingId} has no data before that date.`);
  }

  // Weights are normalized (validation allows a 1e-6 slack in their sum) so each version starts exactly at its level.
  const units0: Record<SymbolId, number> = {};
  for (const [id, w] of Object.entries(normalizeWeights(v0.weights))) {
    units0[id] = (w * baseValue) / sizingClose(daily, id, S, 'No data for ' + id, skips);
  }
  const out: VersionUnits[] = [{ effectiveTs: S, units: units0, levelAtStart: baseValue }];

  for (let k = 1; k < versions.length; k++) {
    const v = versions[k]!;
    const Tk = parseDateString(v.effectiveFrom);
    if (Tk <= S) throw new BasketValidationError('Version ' + (k + 1) + ' starts before basket start');
    const prev = out[k - 1]!;
    let L = 0;
    for (const [id, u] of Object.entries(prev.units)) {
      L += u * sizingClose(daily, id, Tk, 'No data for ' + id + ' before ' + v.effectiveFrom, skips);
    }
    if (!Number.isFinite(L) || !(L > 0)) throw new BasketValidationError('Version ' + (k + 1) + ' has non-positive index level before ' + v.effectiveFrom);
    const units: Record<SymbolId, number> = {};
    for (const [id, w] of Object.entries(normalizeWeights(v.weights))) {
      units[id] = (w * L) / sizingClose(daily, id, Tk, 'No data for ' + id + ' before ' + v.effectiveFrom, skips);
    }
    out.push({ effectiveTs: Tk, units, levelAtStart: L });
  }

  return { versions: out, startTs: S, notices: [...notices, ...skips] };
}

/** 04:00 NY (the start of the pre-market session, DST-aware) on the date whose UTC midnight is `dayTs`. */
function nySessionStartOn(dayTs: number): number {
  const d = new Date(dayTs);
  return nyToUtc(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), 4, 0);
}

/**
 * `units` with the start and every version switch moved from 00:00 UTC of their date to the start of that date's
 * NY session (04:00 NY), for stock-only baskets on intraday timeframes. Units are sized at the prior regular close;
 * at 00:00 UTC the previous NY day's post-market can still be trading (19:00 EST), and applying new units to it
 * would value that session with holdings sized for the next one (and split a 2h ETH bucket between versions).
 * Daily bars and baskets holding crypto (UTC grid) keep 00:00 UTC.
 */
export function alignUnitsToNySessions(units: UnitsResult): UnitsResult {
  return {
    ...units,
    startTs: nySessionStartOn(units.startTs),
    versions: units.versions.map((v) => ({ ...v, effectiveTs: nySessionStartOn(v.effectiveTs) })),
  };
}

export interface ConstituentSeries { id: SymbolId; bars: Bar[] }

const validBar = (b: Bar) => validClose(b.open) && validClose(b.high) && validClose(b.low) && validClose(b.close);

/**
 * Basket bars from the constituents' bars (each series ascending). From the basket start S on, bars follow the
 * active version's units. With `simulate`, timestamps before S are emitted too, as `simulated` bars valued with
 * version 0's units held fixed (Σ units0 × price): they begin once every version-0 constituent has a value and
 * reach the base value at S's prior close, so the series is continuous. A bar is only emitted when at least one
 * active constituent has a real bar at that timestamp; the others are forward-filled (timestamps where an active
 * constituent has no value yet, e.g. a later version's constituent before its first bar, are skipped).
 * A constituent bar whose open, high, low or close is not a positive finite number (bad provider data) counts as
 * no bar at its timestamp: the constituent is forward-filled there instead of drawing a NaN or a spike.
 * Every constituent of a version that is active at some timeline timestamp must have an entry in `series`
 * (possibly with no bars); an absent entry is a caller bug and throws an Error.
 */
export function buildBasketBars(units: UnitsResult, series: ConstituentSeries[], opts: { simulate?: boolean } = {}): Bar[] {
  const { startTs, versions } = units;
  const simulate = opts.simulate === true;
  const tsSet = new Set<number>();
  const idx: number[] = [];
  const last: (number | undefined)[] = [];
  const byId = new Map<SymbolId, number>();
  series.forEach((s, j) => {
    byId.set(s.id, j);
    idx.push(0);
    last.push(undefined);
    for (const b of s.bars) tsSet.add(b.ts);
  });
  const timeline = [...tsSet].sort((a, b) => a - b);

  const out: Bar[] = [];
  let vi = 0;
  // Current bar of each series at timeline step (undefined when none at t).
  const cur: (Bar | undefined)[] = new Array(series.length);
  for (const t of timeline) {
    while (vi + 1 < versions.length && versions[vi + 1]!.effectiveTs <= t) vi++;
    for (let j = 0; j < series.length; j++) {
      const bars = series[j]!.bars;
      let b: Bar | undefined;
      let i = idx[j]!;
      while (i < bars.length && bars[i]!.ts <= t) {
        if (bars[i]!.ts === t && validBar(bars[i]!)) b = bars[i];
        i++;
      }
      idx[j] = i;
      cur[j] = b;
    }
    const before = t < startTs;
    if (!before || simulate) {
      let o = 0, h = 0, l = 0, c = 0;
      let complete = true;
      let real = false;
      const ver = versions[vi]!; // before S this is version 0
      for (const [id, u] of Object.entries(ver.units)) {
        const j = byId.get(id);
        if (j === undefined) {
          throw new Error(`buildBasketBars: constituent ${id} (version ${vi + 1}) is missing from series`);
        }
        const b = cur[j];
        if (b) {
          real = true;
          o += u * b.open; h += u * b.high; l += u * b.low; c += u * b.close;
        } else {
          const lc = last[j];
          if (lc === undefined) { complete = false; break; }
          o += u * lc; h += u * lc; l += u * lc; c += u * lc;
        }
      }
      if (complete && real) {
        const bar: Bar = { ts: t, open: o, high: h, low: l, close: c, volume: 0 };
        if (before) bar.simulated = true;
        out.push(bar);
      }
    }
    // Update last closes for every series that had a bar at t.
    for (let j = 0; j < series.length; j++) if (cur[j]) last[j] = cur[j]!.close;
  }
  return out;
}

export function versionMarkers(units: UnitsResult): Marker[] {
  return units.versions.slice(1).map((v, i) => ({ ts: v.effectiveTs, label: `v${i + 2}` }));
}
