import { isDrawingColorToken, MAX_LINE_WIDTH, MIN_LINE_WIDTH, type IndicatorState, type LineStyleKind, type ThemedAppearance } from '@chartmate/shared';
import { useId, useState, type FormEvent, type JSX } from 'react';
import {
  catalogEntry, defaultLineToken, lineColorOverride, lineNamesFor, migrateCalcParams, nextPeriod, paramLabelsFor, sparseLineColors, validateParam,
} from '../chart/indicators/catalog';
import { drawingSwatches } from '../chart/drawingColors';
import { defaultBarColors, effectiveBarColors, type ThemeName } from '../chart/theme';
import { LINE_STYLES, parseLineStyle } from '../chart/drawingStyles';
import { formatLevels, parseLevels } from '../chart/indicators/levels';
import { Modal } from './Modal';
import { PaletteColorPicker } from './PaletteColorPicker';
import './Indicators.css';

export interface IndicatorSettingsProps {
  state: IndicatorState;
  onSave: (s: IndicatorState) => void;
  onClose: () => void;
  /** Active theme: the default bar colors of histogram indicators follow its up / down colors. */
  theme?: ThemeName;
  /** Chart appearance: default bar colors are the active theme's (custom) candle colors. */
  appearance?: ThemedAppearance;
}

const WIDTHS = Array.from({ length: MAX_LINE_WIDTH - MIN_LINE_WIDTH + 1 }, (_, i) => MIN_LINE_WIDTH + i);
const DEFAULT_BARS = { up: 'up', down: 'down' } as const;

/**
 * The swatch a histogram side shows: a palette reference as stored; a hex saved before references stays (a "Custom"
 * swatch) unless it is that side's default, which becomes the up / down reference.
 */
function barPick(side: 'up' | 'down', stored: { up: string; down: string } | undefined, theme: ThemeName, appearance?: ThemedAppearance): string {
  if (!stored) return side;
  if (isDrawingColorToken(stored[side])) return stored[side];
  return effectiveBarColors(theme, appearance, stored)[side] === defaultBarColors(theme, appearance)[side] ? side : stored[side];
}

/**
 * Edits one indicator's params (validated: integers ≥ 1, except params the catalog marks as decimal, which
 * must be > 0) and line colors. Colors are picked from the theme palette (PaletteColorPicker) and stored as palette
 * references, so they follow theme switches; they are only saved while they differ from the defaults, so untouched
 * (or reset) indicators keep following the active theme's indicator palette. The same applies to line widths
 * (1–4) / styles (solid, dashed, dotted) and, for histogram indicators, the up/down bar colors.
 * Oscillators with catalog reference levels (RSI 70 / 30, MACD 0, …) get a Levels section: a show toggle and the
 * level values, saved only while they differ from the defaults (hidden → `showLevels: false`).
 * MA / EMA (`variableParams`): periods are added and removed (one line each, e.g. just MA 50); a line keeps its
 * color, width and style when an earlier one is removed.
 */
export function IndicatorSettings({ state, onSave, onClose, theme = 'dark', appearance }: IndicatorSettingsProps): JSX.Element {
  const swatches = drawingSwatches(theme, appearance);
  const entry = catalogEntry(state.name);
  const defaults = entry?.defaultParams ?? state.calcParams;
  const variable = entry?.variableParams;

  // Explicit migration of stored params (shorter lists are padded with defaults); the user sees complete values
  // and Save writes the clean, complete list.
  const [values, setValues] = useState(() => {
    const params = entry ? migrateCalcParams(state.name, state.calcParams) : state.calcParams;
    const count = variable ? params.length : paramLabelsFor(state.name, state.calcParams.length).length;
    return Array.from({ length: count }, (_, i) => String(params[i] ?? ''));
  });
  const labels = paramLabelsFor(state.name, values.length);
  const lines = lineNamesFor(state.name, values);
  const initialLines = lineNamesFor(state.name, entry ? migrateCalcParams(state.name, state.calcParams) : state.calcParams);
  const defaultColors = lines.map((_, i) => defaultLineToken(i, state.name));
  // Each line's palette reference (or the hex it was saved with before references); its default slot when unset.
  const [colors, setColors] = useState(() => initialLines.map((_, i) => lineColorOverride(state.name, i, state.lineColors?.[i]) ?? defaultLineToken(i, state.name)));
  const [widths, setWidths] = useState(() => initialLines.map((_, i) => state.lineWidths?.[i] ?? 1));
  const [styles, setStyles] = useState<LineStyleKind[]>(() => initialLines.map((_, i) => state.lineStyles?.[i] ?? 'solid'));
  const canRemove = variable !== undefined && values.length > Math.max(variable.min, 1);
  const canAdd = variable !== undefined && values.length < variable.max;
  /** Removes period `i` and its line (the lines after it keep their own color, width and style). */
  const removePeriod = (i: number) => {
    const drop = <T,>(xs: T[]) => xs.filter((_, j) => j !== i);
    setValues(drop);
    setColors(drop);
    setWidths(drop);
    setStyles(drop);
  };
  const addPeriod = () => {
    const n = values.length;
    const period = nextPeriod(state.name, values.map(Number).filter((v) => Number.isFinite(v)));
    setValues((vs) => [...vs, String(period)]);
    setColors((cs) => [...cs, defaultLineToken(n, state.name)]);
    setWidths((ws) => [...ws, 1]);
    setStyles((ss) => [...ss, 'solid']);
  };
  const hasBars = entry?.bars === true;
  const [bars, setBars] = useState<{ up: string; down: string }>(() => ({
    up: barPick('up', state.barColors, theme, appearance), down: barPick('down', state.barColors, theme, appearance),
  }));
  const defaultLevels = entry?.levels;
  const [showLevels, setShowLevels] = useState(state.showLevels !== false);
  const [levelsText, setLevelsText] = useState(() => formatLevels(state.levels ?? defaultLevels ?? []));
  const idBase = useId();

  const errors = values.map((v, i) => validateParam(state.name, i, v));
  const parsedLevels = parseLevels(levelsText);
  // Hidden levels never block saving: invalid text then keeps the stored values.
  const levelsError = defaultLevels && showLevels && 'error' in parsedLevels ? parsedLevels.error : null;
  const valid = errors.every((e) => e === null) && levelsError === null;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!valid) return;
    const next: IndicatorState = { name: state.name, pane: state.pane, calcParams: values.map(Number), visible: state.visible };
    // Style overrides are only saved while they differ from the defaults (clean shape; the adapter writes the
    // defaults back when an override goes away). Colors are per line: only the edited lines are stored ('' = the
    // theme default), so the others keep following the active theme.
    const lineColors = lines.length > 0 ? sparseLineColors(state.name, colors) : undefined;
    if (lineColors) next.lineColors = lineColors;
    if (lines.length > 0 && widths.some((w) => w !== 1)) next.lineWidths = widths;
    if (lines.length > 0 && styles.some((s) => s !== 'solid')) next.lineStyles = styles;
    if (hasBars && (bars.up !== DEFAULT_BARS.up || bars.down !== DEFAULT_BARS.down)) next.barColors = { ...bars };
    if (defaultLevels) {
      const levels = 'levels' in parsedLevels ? parsedLevels.levels : state.levels;
      if (levels && (levels.length !== defaultLevels.length || levels.some((v, i) => v !== defaultLevels[i]))) next.levels = levels;
      if (!showLevels) next.showLevels = false;
    }
    onSave(next);
    onClose();
  };

  const reset = () => {
    const params = variable ? defaults : labels.map((_, i) => defaults[i]);
    const resetLines = lineNamesFor(state.name, params);
    setValues(params.map((d) => String(d ?? '')));
    setColors(resetLines.map((_, i) => defaultLineToken(i, state.name)));
    setWidths(resetLines.map(() => 1));
    setStyles(resetLines.map(() => 'solid'));
    setBars({ ...DEFAULT_BARS });
    setShowLevels(true);
    setLevelsText(formatLevels(defaultLevels ?? []));
  };

  return (
    <Modal title={`${entry?.kind === 'strategy' ? entry.label : state.name} settings`} onClose={onClose} className="indicator-settings">
      <form onSubmit={submit} noValidate>
        {entry?.kind === 'strategy'
          ? entry.description && <p className="indicator-settings-subtitle">{entry.description}</p>
          : entry && entry.label !== state.name && <p className="indicator-settings-subtitle">{entry.label}</p>}
        {labels.length === 0 && <p className="indicator-settings-note">This indicator has no parameters.</p>}
        {labels.map((label, i) => {
          const id = `${idBase}-p${i}`;
          const err = errors[i];
          const options = entry?.choices?.[i];
          if (options) {
            return (
              <div key={id} className="settings-row settings-choice">
                <label htmlFor={id}>{label}</label>
                <select id={id} value={values[i]} onChange={(e) => setValues((vs) => vs.map((v, j) => (j === i ? e.target.value : v)))}>
                  {options.map((o, k) => <option key={o} value={String(k)}>{o}</option>)}
                </select>
              </div>
            );
          }
          return (
            <div key={id} className={variable ? 'settings-row settings-period' : 'settings-row'}>
              <label htmlFor={id}>{label}</label>
              <input
                id={id}
                type="text"
                inputMode="decimal"
                value={values[i]}
                aria-invalid={err ? 'true' : undefined}
                aria-describedby={err ? `${id}-err` : undefined}
                onChange={(e) => setValues((vs) => vs.map((v, j) => (j === i ? e.target.value : v)))}
                data-autofocus={i === 0 ? true : undefined}
              />
              {canRemove && (
                <button type="button" className="settings-remove" aria-label={`Remove ${label}`} title="Remove" onClick={() => removePeriod(i)}>
                  <svg width="12" height="12" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true" focusable="false">
                    <path d="M5 5l10 10M15 5L5 15" />
                  </svg>
                </button>
              )}
              {err && <span id={`${id}-err`} className="form-error settings-error">{err}</span>}
            </div>
          );
        })}
        {variable && (
          <div className="settings-add">
            <button type="button" onClick={addPeriod} disabled={!canAdd} title={canAdd ? undefined : `At most ${variable.max} lines`}>
              Add period
            </button>
          </div>
        )}
        {lines.length > 0 && (
          <fieldset className="settings-colors">
            <legend>Colors</legend>
            {lines.map((line, i) => {
              const id = `${idBase}-c${i}`;
              return (
                <div key={id} className="settings-row settings-line">
                  <label htmlFor={id}>{line} color</label>
                  <PaletteColorPicker
                    id={id} label={`${line} color`} value={colors[i]!} swatches={swatches}
                    onPick={(token) => setColors((cs) => cs.map((c, j) => (j === i ? token : c)))}
                    onReset={() => setColors((cs) => cs.map((c, j) => (j === i ? defaultColors[i]! : c)))}
                  />
                  <select
                    aria-label={`${line} width`} title="Width" value={widths[i]}
                    onChange={(e) => setWidths((ws) => ws.map((w, j) => (j === i ? Number(e.target.value) : w)))}
                  >
                    {WIDTHS.map((w) => <option key={w} value={w}>{w}px</option>)}
                  </select>
                  <select
                    aria-label={`${line} style`} title="Style" value={styles[i]}
                    onChange={(e) => setStyles((ss) => ss.map((s, j) => (j === i ? parseLineStyle(e.target.value) : s)))}
                  >
                    {LINE_STYLES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
                  </select>
                </div>
              );
            })}
          </fieldset>
        )}
        {hasBars && (
          <fieldset className="settings-colors">
            <legend>Histogram</legend>
            {(['up', 'down'] as const).map((k) => {
              const id = `${idBase}-bar-${k}`;
              return (
                <div key={k} className="settings-row settings-line">
                  <label htmlFor={id}>{k === 'up' ? 'Up' : 'Down'} bar color</label>
                  <PaletteColorPicker
                    id={id} label={`${k === 'up' ? 'Up' : 'Down'} bar color`} value={bars[k]} swatches={swatches}
                    onPick={(token) => setBars((b) => ({ ...b, [k]: token }))}
                    onReset={() => setBars((b) => ({ ...b, [k]: DEFAULT_BARS[k] }))}
                  />
                </div>
              );
            })}
          </fieldset>
        )}
        {defaultLevels && (
          <fieldset className="settings-colors">
            <legend>Levels</legend>
            <label className="settings-check">
              <input type="checkbox" checked={showLevels} onChange={(e) => setShowLevels(e.target.checked)} />
              Show reference lines
            </label>
            <div className="settings-row">
              <label htmlFor={`${idBase}-levels`}>Values</label>
              <input
                id={`${idBase}-levels`}
                type="text"
                value={levelsText}
                disabled={!showLevels}
                placeholder="None"
                aria-invalid={levelsError ? 'true' : undefined}
                aria-describedby={levelsError ? `${idBase}-levels-err` : undefined}
                onChange={(e) => setLevelsText(e.target.value)}
              />
              {levelsError && <span id={`${idBase}-levels-err`} className="form-error settings-error">{levelsError}</span>}
            </div>
          </fieldset>
        )}
        <div className="settings-actions">
          <button type="button" onClick={reset}>Reset</button>
          <span className="settings-actions-spacer" />
          <button type="button" onClick={onClose}>Cancel</button>
          <button type="submit" className="primary" disabled={!valid}>Save</button>
        </div>
      </form>
    </Modal>
  );
}
