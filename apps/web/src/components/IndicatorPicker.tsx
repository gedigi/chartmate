import { CORPORATE_EVENT_KINDS, MAX_INDICATORS, type CorporateEventKind, type IndicatorState } from '@chartmate/shared';
import { useId, useState, type JSX } from 'react';
import { CATALOG, indicatorLabel, type CatalogEntry } from '../chart/indicators/catalog';
import { Modal } from './Modal';
import './Indicators.css';

export interface IndicatorPickerProps {
  onAdd: (s: IndicatorState) => void;
  onClose: () => void;
  /** Indicators already on the layout; at MAX_INDICATORS the options are disabled. */
  count: number;
  /** Corporate event kinds hidden on stock charts (the Events group shows the others as on). */
  hiddenEvents?: readonly CorporateEventKind[];
  /** Shows / hides one kind of corporate event; without it there is no Events group. */
  onToggleEvent?: (kind: CorporateEventKind) => void;
}

/** The Events group: corporate events drawn as badges on stock charts (not indicators: no limit, no settings). */
const EVENTS: Record<CorporateEventKind, { name: string; label: string; letter: string }> = {
  earnings: { name: 'Earnings', label: 'Quarterly reports, EPS against the estimate', letter: 'E' },
  dividend: { name: 'Dividends', label: 'Ex-dividend dates and amounts', letter: 'D' },
  split: { name: 'Splits', label: 'Stock splits and their ratios', letter: 'S' },
};

const GROUPS: Array<{ key: string; title: string; has: (e: CatalogEntry) => boolean }> = [
  { key: 'main', title: 'Overlays', has: (e) => e.kind === undefined && e.pane === 'main' },
  { key: 'sub', title: 'Oscillators', has: (e) => e.kind === undefined && e.pane === 'sub' },
  { key: 'strategy', title: 'Strategies', has: (e) => e.kind === 'strategy' },
];

/** Indicators match on their code or name; strategies on the start of a word of their name (their code is internal). */
const matches = (e: CatalogEntry, q: string) => {
  if (!q) return true;
  if (e.kind === 'strategy') return e.label.toLowerCase().split(/[^a-z0-9]+/).some((w) => w.startsWith(q)) || e.label.toLowerCase().startsWith(q);
  return e.name.toLowerCase().includes(q) || e.label.toLowerCase().includes(q);
};

/** Modal list of the indicator catalog with a search filter. Stays open so several can be added. */
export function IndicatorPicker({ onAdd, onClose, count, hiddenEvents = [], onToggleEvent }: IndicatorPickerProps): JSX.Element {
  const [query, setQuery] = useState('');
  const [added, setAdded] = useState<string | null>(null);
  const idBase = useId();
  const q = query.trim().toLowerCase();
  const groups = GROUPS.map((g) => ({ ...g, items: CATALOG.filter((e) => g.has(e) && matches(e, q)) }));
  const eventKinds = onToggleEvent
    ? CORPORATE_EVENT_KINDS.filter((k) => !q || EVENTS[k].name.toLowerCase().includes(q) || EVENTS[k].label.toLowerCase().includes(q))
    : [];
  const empty = groups.every((g) => g.items.length === 0) && eventKinds.length === 0;
  const full = count >= MAX_INDICATORS;

  const add = (e: CatalogEntry) => {
    if (full) return;
    const s: IndicatorState = { name: e.name, pane: e.pane, calcParams: [...e.defaultParams], visible: true };
    onAdd(s);
    setAdded(`Added ${indicatorLabel(s)}`);
  };

  return (
    <Modal title="Indicators" onClose={onClose} className="indicator-picker">
      <input
        type="search"
        className="indicator-search"
        aria-label="Search indicators"
        placeholder="Search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        data-autofocus
      />
      {full && (
        <p className="indicator-limit" role="alert">
          Limit reached: a chart can have at most {MAX_INDICATORS} indicators. Remove one to add another.
        </p>
      )}
      <div className="indicator-groups">
        {groups.map((g) => g.items.length > 0 && (
          <section key={g.key} className="indicator-group">
            <h3 id={`${idBase}-${g.key}`} className="indicator-group-title">{g.title}</h3>
            <ul aria-labelledby={`${idBase}-${g.key}`}>
              {g.items.map((e) => (
                <li key={e.name}>
                  {e.kind === 'strategy' ? (
                    <button
                      type="button" className="indicator-option strategy-option" disabled={full} onClick={() => add(e)}
                      aria-label={e.label} aria-describedby={`${idBase}-${e.name}-rules`}
                    >
                      <span className="indicator-option-name">{e.label}</span>
                      <span className="indicator-option-label" id={`${idBase}-${e.name}-rules`}>{e.description}</span>
                    </button>
                  ) : (
                    <button type="button" className="indicator-option" disabled={full} title={e.description} onClick={() => add(e)}>
                      <span className="indicator-option-name">{e.name}</span>
                      <span className="indicator-option-label">{e.label}</span>
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </section>
        ))}
        {eventKinds.length > 0 && (
          <section className="indicator-group">
            <h3 id={`${idBase}-events`} className="indicator-group-title">Events</h3>
            <ul aria-labelledby={`${idBase}-events`}>
              {eventKinds.map((k) => {
                const shown = !hiddenEvents.includes(k);
                return (
                  <li key={k}>
                    <button
                      type="button" className="indicator-option event-option" aria-pressed={shown}
                      title={`${shown ? 'Hide' : 'Show'} ${EVENTS[k].name.toLowerCase()} on stock charts`} onClick={() => onToggleEvent!(k)}
                    >
                      <span className="indicator-option-name">{EVENTS[k].name}</span>
                      <span className="indicator-option-label">{EVENTS[k].label}</span>
                      <span className={`event-option-badge event-option-${k}`} aria-hidden="true">{EVENTS[k].letter}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        )}
        {empty && <p className="indicator-empty">No indicators match “{query.trim()}”.</p>}
      </div>
      <div className="indicator-picker-status" role="status">{added}</div>
    </Modal>
  );
}
