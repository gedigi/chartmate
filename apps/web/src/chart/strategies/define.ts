import type { IndicatorDrawParams, KLineData } from 'klinecharts';
import { activeIndicatorColors } from '../indicators/colors';
import type { CustomIndicator } from '../indicators/types';
import { DIRECTION_LABELS, runBacktest, type BtBar, type Direction, type Orders, type Trade } from './backtest';
import { strategyRuns } from './results';

/** One parameter of a strategy's own rules. */
export interface StrategyParam {
  label: string;
  default: number;
  /** Accepts decimals > 0 (default: a whole number ≥ `min`). */
  decimal?: boolean;
  min?: number;
  max?: number;
}

/** A strategy: its rules as Orders per bar (decided at each bar's close, executed at the next open). */
export interface StrategyDef {
  /** Catalog / layout name (unique among indicators and strategies). */
  name: string;
  label: string;
  description: string;
  params: readonly StrategyParam[];
  /** Direction a new strategy starts with. */
  direction: Direction;
  orders(bars: readonly BtBar[], params: readonly number[]): Array<Orders | undefined>;
}

/** Fee per side (percent) a new strategy starts with: a typical broker / exchange cost plus a little slippage. */
export const DEFAULT_FEE_PERCENT = 0.1;
const MAX_FEE_PERCENT = 5;

/** One bar's marks: the open position's stop, and the trades that end on it (exit, or the last bar while open). */
export interface StrategyBar { stop: number | null; trades?: Trade[] }

const DIRECTION_SHORT = ['long', 'short', 'long and short'] as const;

/** The calc params of a strategy split into its own params, direction and fee (missing ones → defaults). */
export function strategyParams(def: StrategyDef, calcParams: readonly number[]): { own: number[]; direction: Direction; fee: number } {
  const own = def.params.map((p, i) => calcParams[i] ?? p.default);
  const d = calcParams[def.params.length];
  const direction: Direction = d === 0 || d === 1 || d === 2 ? d : def.direction;
  const feePct = calcParams[def.params.length + 1];
  const fee = typeof feePct === 'number' && Number.isFinite(feePct) && feePct >= 0 ? feePct / 100 : DEFAULT_FEE_PERCENT / 100;
  return { own, direction, fee };
}

/** Runs the strategy on `bars`: the per-bar marks the chart draws, and the full result (published for the panel). */
export function runStrategy(def: StrategyDef, bars: readonly BtBar[], calcParams: readonly number[]) {
  const { own, direction, fee } = strategyParams(def, calcParams);
  const result = runBacktest(bars, def.orders(bars, own), { direction, fee });
  const marks: StrategyBar[] = result.stops.map((stop) => ({ stop }));
  for (const t of result.trades) {
    const at = marks[t.exitIndex ?? marks.length - 1];
    if (at) (at.trades ??= []).push(t);
  }
  return { marks, result };
}

/** The strategy as a chart indicator on the price pane (no lines: it paints its trades itself). */
export function strategyIndicator(def: StrategyDef): CustomIndicator {
  const n = def.params.length;
  const defaultParams = [...def.params.map((p) => p.default), def.direction, DEFAULT_FEE_PERCENT];
  return {
    template: {
      name: def.name,
      shortName: def.label,
      series: 'price',
      calcParams: defaultParams,
      figures: [],
      calc: (dataList: KLineData[], indicator) => {
        const { marks, result } = runStrategy(def, dataList, indicator.calcParams);
        strategyRuns.publish({ id: indicator.id, name: def.name, label: def.label, params: [...indicator.calcParams], result });
        return marks;
      },
      draw: drawStrategy,
      // The legend: the strategy's name and direction (not its raw params), and the open position's stop at the crosshair.
      createTooltipDataSource: ({ indicator, crosshair }) => {
        const stop = (indicator.result as StrategyBar[] | undefined)?.[crosshair.dataIndex ?? -1]?.stop;
        const color = activeIndicatorColors().muted;
        return {
          name: def.label,
          calcParamsText: ` · ${DIRECTION_SHORT[strategyParams(def, indicator.calcParams as number[]).direction]}`,
          legends: stop === null || stop === undefined ? [] : [{ title: { text: 'Stop: ', color }, value: { text: stop.toFixed(indicator.precision), color } }],
        } as never;
      },
    },
    usePricePrecision: true,
    catalog: {
      name: def.name,
      label: def.label,
      kind: 'strategy',
      pane: 'main',
      defaultParams,
      paramLabels: [...def.params.map((p) => p.label), 'Direction', 'Fee per side (%)'],
      decimalParams: [...def.params.flatMap((p, i) => (p.decimal ? [i] : [])), n + 1],
      paramMin: [...def.params.map((p) => p.min ?? 1), 0, 0],
      paramMax: [...def.params.map((p) => p.max ?? 1000), DIRECTION_LABELS.length - 1, MAX_FEE_PERCENT],
      choices: { [n]: DIRECTION_LABELS },
      lines: [],
      chipLabel: (params) => `${def.label} · ${DIRECTION_SHORT[strategyParams(def, params).direction]}`,
      description: def.description,
    },
  };
}

const ARROW_W = 9;
const ARROW_H = 7;
const ARROW_GAP = 5;
const EXIT_R = 3.5;
const STOP_DASH = [4, 3];
const LINK_DASH = [2, 3];

/**
 * Paints a strategy's trades: the stop as a stepped dashed line while a position is open, a dashed line from each
 * entry to its exit (up color for a winner, down for a loser), an up arrow under a long entry bar / a down arrow over a
 * short one, and a ring at the exit. Colors from the chart's theme and appearance at paint time.
 */
export function drawStrategy({ ctx, chart, indicator, xAxis, yAxis }: IndicatorDrawParams<StrategyBar, number, unknown>): boolean {
  const data = chart.getDataList();
  const marks = indicator.result ?? [];
  if (data.length === 0 || marks.length === 0 || !indicator.visible) return true;
  const { realFrom, realTo } = chart.getVisibleRange();
  const from = Math.max(0, Math.floor(realFrom) - 1);
  const to = Math.min(data.length, marks.length, Math.ceil(realTo) + 1);
  if (to <= from) return true;
  const { halfGapBar } = chart.getBarSpace();
  const c = activeIndicatorColors();
  const x = (i: number) => xAxis.convertToPixel(i);
  const y = (v: number) => yAxis.convertToPixel(v);

  ctx.save();
  ctx.lineWidth = 1;

  // Stops: one horizontal step per bar, joined where the stop moves.
  ctx.strokeStyle = c.muted;
  ctx.setLineDash(STOP_DASH);
  ctx.beginPath();
  let drawing = false;
  for (let i = from; i < to; i++) {
    const s = marks[i]?.stop;
    if (s === null || s === undefined) { drawing = false; continue; }
    const x0 = x(i) - halfGapBar;
    const x1 = x(i) + halfGapBar;
    const ys = y(s);
    if (drawing) ctx.lineTo(x0, ys);
    else ctx.moveTo(x0, ys);
    ctx.lineTo(x1, ys);
    drawing = true;
  }
  ctx.stroke();

  // Trades that overlap the visible bars (each is stored on its exit bar, or the last bar while open).
  const lastClose = data.at(-1)!.close;
  for (let i = from; i < marks.length; i++) {
    for (const t of marks[i]?.trades ?? []) {
      if (t.entryIndex >= to) continue;
      const exitIndex = t.exitIndex ?? data.length - 1;
      const exitPrice = t.exitPrice ?? lastClose;
      const color = t.ret > 0 ? c.up : c.down;
      ctx.strokeStyle = color;
      ctx.setLineDash(LINK_DASH);
      ctx.beginPath();
      ctx.moveTo(x(t.entryIndex), y(t.entryPrice));
      ctx.lineTo(x(exitIndex), y(exitPrice));
      ctx.stroke();
      ctx.setLineDash([]);
      // Entry arrow, clear of the entry bar's wick.
      const bar = data[t.entryIndex];
      if (bar) {
        const ex = x(t.entryIndex);
        ctx.fillStyle = t.side === 'long' ? c.up : c.down;
        ctx.beginPath();
        if (t.side === 'long') {
          const top = y(bar.low) + ARROW_GAP;
          ctx.moveTo(ex, top);
          ctx.lineTo(ex + ARROW_W / 2, top + ARROW_H);
          ctx.lineTo(ex - ARROW_W / 2, top + ARROW_H);
        } else {
          const bottom = y(bar.high) - ARROW_GAP;
          ctx.moveTo(ex, bottom);
          ctx.lineTo(ex + ARROW_W / 2, bottom - ARROW_H);
          ctx.lineTo(ex - ARROW_W / 2, bottom - ARROW_H);
        }
        ctx.closePath();
        ctx.fill();
      }
      if (t.exitIndex !== null) {
        ctx.fillStyle = c.bg;
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(x(exitIndex), y(exitPrice), EXIT_R, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.lineWidth = 1;
      }
    }
  }
  ctx.restore();
  return true;
}
