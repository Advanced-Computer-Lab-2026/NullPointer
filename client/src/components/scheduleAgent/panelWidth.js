import { useCallback, useEffect, useRef, useState } from 'react';

// Width of the schedule agent window. The advisor drags its left edge (or uses the arrow keys on it) to make it wider
// or narrower; a double click puts it back to DEFAULT. From the sm breakpoint up the draft editor gives the page a right
// margin of the same width, so the page and the window share the screen instead of the window covering the page.
export const PANEL_WIDTH = Object.freeze({ DEFAULT: 460, MIN: 360, MAX: 900, KEY_STEP: 20 });

// The page keeps at least this much room beside the window, counted from the page's own left edge (so the side
// navigation is not counted as room): its header actions, tables and week grid stay usable at the widest window.
export const PAGE_MIN_WIDTH = 360;

/**
 * The window width kept inside its limits: never below MIN, never above MAX, and never so wide that the page (which
 * starts at `pageLeft` pixels from the left of the screen) keeps less than PAGE_MIN_WIDTH. On a screen too small for
 * both, MIN wins (below sm the window covers the page anyway).
 */
export function clampPanelWidth(width, pageLeft = 0, viewport = window.innerWidth) {
  const max = Math.min(PANEL_WIDTH.MAX, viewport - pageLeft - PAGE_MIN_WIDTH);
  return Math.round(Math.max(PANEL_WIDTH.MIN, Math.min(max, width)));
}

/**
 * The window width owned by the page that docks the window: { width, setWidth, resizing, setResizing, pageRef }.
 * `pageRef` goes on the page's content box (its left edge limits the width); `setWidth` clamps; `resizing` is true
 * while the advisor drags, so the page margin follows the pointer without an animation.
 */
export function useAgentPanelWidth() {
  const pageRef = useRef(null);
  const [width, setRawWidth] = useState(PANEL_WIDTH.DEFAULT);
  const [resizing, setResizing] = useState(false);

  const clamp = useCallback(
    (w) => clampPanelWidth(w, pageRef.current?.getBoundingClientRect().left ?? 0),
    [],
  );
  const setWidth = useCallback((w) => setRawWidth(clamp(w)), [clamp]);

  // Keeps the window and the page inside the screen when the browser gets smaller.
  useEffect(() => {
    const onWindowResize = () => setRawWidth((w) => clamp(w));
    window.addEventListener('resize', onWindowResize);
    return () => window.removeEventListener('resize', onWindowResize);
  }, [clamp]);

  return { width, setWidth, resizing, setResizing, pageRef };
}
