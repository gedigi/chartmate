import { useLayoutEffect, useState } from 'react';

/** Where a scroll box was scrolled to by the user; module-level in the caller, so it outlives the component. */
export interface ScrollMemory {
  top: number;
}

/** How long after the user's input a scroll is still theirs. */
const INPUT_MS = 1000;
/** A scroll this soon after one of the user's continues it (momentum after the finger or the trackpad lets go). */
const CHAIN_MS = 250;

/**
 * Keeps a scroll box where the user put it. Only the user's own scrolling (wheel or trackpad, touch with its momentum,
 * keys, the scrollbar, focus moving to a row out of view) moves the remembered position; any other change of `scrollTop` (a click on a row that loads a
 * symbol, the list shrinking while it reloads, a browser quirk) is undone. Once `ready` (its rows are there), a newly
 * mounted box goes back to the remembered position, and keeps going back while its content grows until it gets there
 * or the user scrolls. Pass the returned callback as the box's `ref`.
 */
export function useKeptScroll(memory: ScrollMemory, ready: boolean): (el: HTMLElement | null) => void {
  const [el, setEl] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (!el || !ready) return;
    let lastInput = -Infinity;
    let lastOwn = -Infinity;
    let held = false;
    /** Still on the way back to the remembered position (the content may be too short for it yet). */
    let pending = true;
    /** What `scrollTop` read right after this hook set it: the scroll event that follows is its own. */
    let setTo: number | null = null;

    const restore = () => {
      if (memory.top <= 0 || el.scrollTop === memory.top) { pending = false; return; }
      el.scrollTop = memory.top;
      setTo = el.scrollTop;
      if (setTo === memory.top) pending = false;
    };
    const input = () => { lastInput = Date.now(); };
    const forget = () => { lastInput = -Infinity; lastOwn = -Infinity; };
    const onScroll = () => {
      const top = el.scrollTop;
      if (setTo !== null && top === setTo) { setTo = null; return; }
      setTo = null;
      const now = Date.now();
      if (held || now - lastInput < INPUT_MS || now - lastOwn < CHAIN_MS) {
        lastOwn = now;
        memory.top = top;
        pending = false;
        return;
      }
      restore();
    };
    const onPointerDown = (e: PointerEvent) => {
      // A press on the box itself is on its scrollbar; one on its content (a row) is a click, never a scroll.
      if (e.target === el) { held = true; input(); } else forget();
    };
    const onPointerUp = () => { held = false; };
    const onKeyDown = (e: KeyboardEvent) => {
      // Enter and Space act on the focused row (select it); other keys may scroll.
      if (e.key === 'Enter' || e.key === ' ') forget(); else input();
    };

    const onFocusIn = (e: FocusEvent) => {
      // Focus moving to a row out of view (a screen reader, Tab) scrolls it into view; a clicked row is in view.
      if (!(e.target instanceof Element) || e.target === el) return;
      const r = e.target.getBoundingClientRect();
      const box = el.getBoundingClientRect();
      if (r.bottom <= box.top || r.top >= box.bottom) input();
    };

    const opts = { passive: true } as const;
    el.addEventListener('scroll', onScroll, opts);
    el.addEventListener('wheel', input, opts);
    el.addEventListener('touchstart', input, opts);
    el.addEventListener('touchmove', input, opts);
    el.addEventListener('dragover', input, opts);
    el.addEventListener('keydown', onKeyDown);
    el.addEventListener('pointerdown', onPointerDown);
    el.addEventListener('focusin', onFocusIn);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => { if (pending) restore(); });
      ro.observe(el);
      for (const child of el.children) ro.observe(child);
    }
    restore();
    return () => {
      el.removeEventListener('scroll', onScroll);
      el.removeEventListener('wheel', input);
      el.removeEventListener('touchstart', input);
      el.removeEventListener('touchmove', input);
      el.removeEventListener('dragover', input);
      el.removeEventListener('keydown', onKeyDown);
      el.removeEventListener('pointerdown', onPointerDown);
      el.removeEventListener('focusin', onFocusIn);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
      ro?.disconnect();
    };
  }, [el, ready, memory]);
  return setEl;
}
