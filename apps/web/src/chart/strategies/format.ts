import type { Timeframe } from '@chartmate/shared';
import { crosshairDate, zonedParts } from '../timeLabels';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MINUS = '\u2212';

/** "+12.3%" / "−4.0%" (a true minus sign), one decimal; "—" for null. */
export function formatPercent(v: number | null, opts: { signed?: boolean } = {}): string {
  if (v === null || !Number.isFinite(v)) return '—';
  const pct = v * 100;
  const text = `${Math.abs(pct).toFixed(1)}%`;
  if (pct < 0 && text !== '0.0%') return `${MINUS}${text}`;
  return opts.signed !== false && pct > 0 && text !== '0.0%' ? `+${text}` : text;
}

/** Profit factor with two decimals; "—" without losing trades. */
export function formatRatio(v: number | null): string {
  return v === null || !Number.isFinite(v) ? '—' : v.toFixed(2);
}

/** The tested span with years: "Mar 3, 2025 – Dec 30, 2026" (one date when both ends share a day). */
export function formatTestedRange(from: number, to: number, timeZone: string): string {
  const a = zonedParts(from, timeZone);
  const b = zonedParts(to, timeZone);
  const date = (p: typeof a) => `${MONTHS[p.month]} ${p.day}, ${p.year}`;
  return date(a) === date(b) ? date(a) : `${date(a)} – ${date(b)}`;
}

/** When a trade's bar starts, as the crosshair shows it ("Wed Sep 30 '26 · 12:30" intraday, the date otherwise). */
export function formatTradeTime(ts: number, tf: Timeframe, timeZone: string): string {
  return crosshairDate(ts, tf, timeZone);
}
