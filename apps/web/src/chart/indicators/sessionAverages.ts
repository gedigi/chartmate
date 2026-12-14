import type { IndicatorCreateTooltipDataSourceCallback, IndicatorTooltipData } from 'klinecharts';
import { nyDayKey, utcDayKey } from './calc';
import type { CatalogEntry, IndicatorExtendData } from './types';

/**
 * What VWAP and TWAP share: one param, the window in days. 0 (the default, and what layouts saved before the param
 * existed read as): reset each session on intraday charts, the whole loaded series on 1D and longer. N: a rolling
 * window of the last N calendar days on any timeframe (e.g. a 30-day VWAP), across sessions.
 */

const DAY_MS = 86_400_000;

/** Catalog fields of the days param. */
export const DAYS_PARAM: Pick<CatalogEntry, 'defaultParams' | 'paramLabels' | 'paramMin' | 'paramMax'> = {
  defaultParams: [0],
  paramLabels: ['Rolling days (0: each session)'],
  paramMin: [0],
  paramMax: [1000],
};

/** The window in days set on an indicator (0, or missing in older layouts: by session). */
export function windowDays(params: readonly unknown[] | undefined): number {
  const d = Number(params?.[0] ?? 0);
  return Number.isFinite(d) && d > 0 ? Math.floor(d) : 0;
}

/** The rolling window in ms, or null for the session behavior. */
export function windowMs(params: readonly unknown[] | undefined): number | null {
  const d = windowDays(params);
  return d > 0 ? d * DAY_MS : null;
}

/** The session day key for `extendData`, or a single key (no reset) on 1D and longer charts. */
export function sessionKey(ext: IndicatorExtendData | undefined): (ts: number) => number {
  if (ext?.intraday === false) return () => 0;
  return ext?.assetClass === 'crypto' || ext?.utcDays === true ? utcDayKey : nyDayKey;
}

/** Chip label: `VWAP` by session, `VWAP 30d` with a window. */
export const daysChipLabel = (name: string) => (params: readonly number[]): string => {
  const d = windowDays(params);
  return d > 0 ? `${name} ${d}d` : name;
};

/**
 * Legend title text after the name: ` 30d` with a window, nothing by session (never KLineChart's `(0)`). KLineChart
 * keeps its own name, legends and features for the fields left out (its type asks for all of them).
 */
export const daysTooltip: IndicatorCreateTooltipDataSourceCallback<unknown> = ({ indicator }) => {
  const d = windowDays(indicator.calcParams);
  return { calcParamsText: d > 0 ? ` ${d}d` : '' } as Partial<IndicatorTooltipData> as IndicatorTooltipData;
};
