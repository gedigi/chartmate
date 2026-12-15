import { act, fireEvent, render, screen } from '@testing-library/react';
import type { JSX } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useKeptScroll, type ScrollMemory } from '../src/state/useKeptScroll';

/** A scroll box whose scrollTop is clamped to [0, max] like a browser's (jsdom stores any value). */
function Box({ memory, ready = true, max = 1000 }: { memory: ScrollMemory; ready?: boolean; max?: number }): JSX.Element {
  const ref = useKeptScroll(memory, ready);
  const clamp = (el: HTMLElement | null) => {
    if (!el || 'clamped' in el.dataset) return;
    el.dataset.clamped = '';
    let top = 0;
    Object.defineProperty(el, 'scrollTop', {
      get: () => top,
      set: (v: number) => { top = Math.max(0, Math.min(Number(el.dataset.max), v)); },
    });
  };
  return (
    <div data-testid="box" data-max={max} ref={(el) => { clamp(el); ref(el); }}>
      <div data-testid="row" role="button">Row</div>
    </div>
  );
}

const box = () => screen.getByTestId('box');
/** The user scrolls with the wheel (or a trackpad) to `top`. */
const wheelTo = (top: number) => { fireEvent.wheel(box()); box().scrollTop = top; fireEvent.scroll(box()); };
/** Something other than the user moves the box to `top`. */
const movedTo = (top: number) => { box().scrollTop = top; fireEvent.scroll(box()); };

describe('useKeptScroll', () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date', 'setTimeout'] }); });
  afterEach(() => { vi.useRealTimers(); });

  it('remembers where the user scrolled and goes back there when mounted again', () => {
    const memory: ScrollMemory = { top: 0 };
    const first = render(<Box memory={memory} />);
    wheelTo(240);
    expect(memory.top).toBe(240);
    first.unmount();
    render(<Box memory={memory} />);
    expect(box().scrollTop).toBe(240);
  });

  it('waits until it is ready (the rows are loaded) before restoring', () => {
    const memory: ScrollMemory = { top: 240 };
    const view = render(<Box memory={memory} ready={false} />);
    expect(box().scrollTop).toBe(0);
    view.rerender(<Box memory={memory} ready />);
    expect(box().scrollTop).toBe(240);
  });

  it('undoes a jump the user did not make (clicking a row loads a symbol; the list stays put)', () => {
    const memory: ScrollMemory = { top: 0 };
    render(<Box memory={memory} />);
    wheelTo(240);
    vi.advanceTimersByTime(2000);
    fireEvent.pointerDown(screen.getByTestId('row'));
    fireEvent.click(screen.getByTestId('row'));
    movedTo(0);
    expect(box().scrollTop).toBe(240);
    expect(memory.top).toBe(240);
  });

  it('a click on a row right after scrolling does not let a jump through either', () => {
    const memory: ScrollMemory = { top: 0 };
    render(<Box memory={memory} />);
    wheelTo(240);
    fireEvent.pointerDown(screen.getByTestId('row'));
    movedTo(0);
    expect(box().scrollTop).toBe(240);
  });

  it('keeps a clamped position from overwriting the memory, and goes back once the rows are long enough', () => {
    const memory: ScrollMemory = { top: 600 };
    let grow: () => void = () => {};
    const observe = vi.fn();
    vi.stubGlobal('ResizeObserver', class {
      constructor(cb: () => void) { grow = cb; }
      observe = observe;
      disconnect() {}
    });
    try {
      render(<Box memory={memory} max={300} />);
      expect(box().scrollTop).toBe(300); // as far as the short list goes
      expect(memory.top).toBe(600);
      box().dataset.max = '1000'; // quotes and names arrived: the list is taller
      act(() => grow());
      expect(box().scrollTop).toBe(600);
      expect(observe).toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('follows every way the user scrolls: wheel, touch (with its momentum), keys, the scrollbar', () => {
    const memory: ScrollMemory = { top: 0 };
    render(<Box memory={memory} />);
    fireEvent.touchStart(box());
    movedTo(100);
    expect(memory.top).toBe(100);
    // Momentum keeps scrolling after the finger is lifted: one scroll event per frame.
    for (let t = 0; t < 40; t++) { vi.advanceTimersByTime(16); movedTo(100 + t * 5); }
    expect(memory.top).toBe(295);
    vi.advanceTimersByTime(2000);
    fireEvent.keyDown(box(), { key: 'PageDown' });
    movedTo(500);
    expect(memory.top).toBe(500);
    vi.advanceTimersByTime(2000);
    // Dragging the scrollbar: the press is on the box itself, and may be held for a while.
    fireEvent.pointerDown(box());
    vi.advanceTimersByTime(3000);
    movedTo(700);
    expect(memory.top).toBe(700);
    fireEvent.pointerUp(window);
    vi.advanceTimersByTime(2000);
    movedTo(0);
    expect(box().scrollTop).toBe(700);
  });

  it('lets focus bring a row that is out of view into view (a screen reader moving through the list)', () => {
    const memory: ScrollMemory = { top: 0 };
    render(<Box memory={memory} />);
    wheelTo(240);
    vi.advanceTimersByTime(2000);
    const row = screen.getByTestId('row');
    const rect = (top: number, bottom: number) => ({ top, bottom, left: 0, right: 100, width: 100, height: bottom - top, x: 0, y: top, toJSON() {} });
    vi.spyOn(box(), 'getBoundingClientRect').mockReturnValue(rect(0, 400) as DOMRect);
    vi.spyOn(row, 'getBoundingClientRect').mockReturnValue(rect(900, 940) as DOMRect);
    fireEvent.focusIn(row);
    movedTo(800);
    expect(memory.top).toBe(800);
    vi.advanceTimersByTime(2000);
    // A row in view (one just clicked) gives no such pass.
    vi.spyOn(row, 'getBoundingClientRect').mockReturnValue(rect(380, 420) as DOMRect);
    fireEvent.focusIn(row);
    movedTo(0);
    expect(box().scrollTop).toBe(800);
  });

  it('Enter or Space on a row selects it: not a scroll', () => {
    const memory: ScrollMemory = { top: 0 };
    render(<Box memory={memory} />);
    wheelTo(240);
    vi.advanceTimersByTime(2000);
    fireEvent.keyDown(screen.getByTestId('row'), { key: 'Enter' });
    movedTo(0);
    expect(box().scrollTop).toBe(240);
  });
});
