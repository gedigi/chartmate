import type { IndicatorTemplate } from 'klinecharts';

/** One entry in the indicator picker. */
export interface CatalogEntry {
  /** KLineChart indicator name (registered template name). */
  name: string;
  /** Human-readable name shown in the picker. */
  label: string;
  pane: 'main' | 'sub';
  defaultParams: number[];
  /** One label per param (settings dialog). */
  paramLabels: string[];
  /** One name per line figure, in figure order (color inputs; colors map to `styles.lines[i]`). */
  lines: string[];
  /**
   * Palette slot (0-based, into `INDICATOR_PALETTE[theme]`) of each line, index-aligned with `lines`.
   * Default: line i uses slot i (so an indicator must not have more lines than palette slots).
   */
  lineSlots?: number[];
  /** Draws histogram bars (styles.bars[0] up/down colors are editable). */
  bars?: boolean;
  /**
   * Indices of params that accept decimals > 0 (or ≥ their `paramMin` when one is given, e.g. a fee of 0); every other
   * param must be an integer in 1…1000.
   */
  decimalParams?: number[];
  /** Per-param minimum of an integer param (index-aligned; missing entries default to 1). */
  paramMin?: number[];
  /** Per-param maximum of an integer param (index-aligned; missing entries default to 1000). */
  paramMax?: number[];
  /**
   * Default reference levels of an oscillator (thin dashed horizontal lines such as RSI 70 / 30 or MACD 0); the
   * settings dialog lets the user hide or edit them. Omit for overlays and indicators without conventional levels.
   */
  levels?: number[];
  /**
   * The params are a list the user grows or shrinks, one line per param (MA / EMA periods: track just MA 50, or six
   * averages). `defaultParams` is the list a new indicator starts with; `paramLabels` / `lines` describe it, and
   * other counts are named after the indicator (`MA3 period`, line `MA3`). At most `max` (the palette has 6 slots).
   */
  variableParams?: { min: number; max: number };
  /** The chip's label for these params (default: `NAME(p1, p2)`), e.g. `VWAP 30d`. */
  chipLabel?: (params: readonly number[]) => string;
  /** Optional longer explanation (picker / chip tooltip). */
  description?: string;
  /** A strategy (listed in the picker's Strategies group; its results show in the panel under the chart). */
  kind?: 'strategy';
  /**
   * Params picked from a list (edited with a select), by param index: the param stores the chosen option's index, e.g.
   * a strategy's direction (0 long only, 1 short only, 2 both).
   */
  choices?: Record<number, readonly string[]>;
}

/**
 * A custom indicator: drop a file in `src/chart/indicators/custom/` whose default export has this shape and
 * it is registered with KLineChart and listed in the picker automatically.
 *
 * A default export of the wrong shape is skipped with a console warning, but a module that THROWS while
 * being evaluated is fatal: the files are bundled with an eager `import.meta.glob`, so the exception
 * propagates to the app's entry point and the app fails to start. Keep module top-level code side-effect free.
 */
export interface CustomIndicator {
  // `any`: templates differ in their result/extendData types.
  template: IndicatorTemplate<any, number, any>;
  catalog: CatalogEntry;
  /** Format values with the symbol's price precision (default precision 4 when unknown). */
  usePricePrecision?: boolean;
}

/** `extendData` the chart adapter passes to every indicator. */
export interface IndicatorExtendData {
  assetClass?: 'stock' | 'crypto' | 'basket';
  /** False on 1D and longer timeframes (session-anchored indicators then span the whole series). */
  intraday?: boolean;
  pricePrecision?: number;
  /** Sessions follow UTC days (set for a basket holding crypto; crypto itself already uses UTC days). */
  utcDays?: boolean;
}
