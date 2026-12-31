import { useLayoutEffect, useMemo, useState, type RefObject } from 'react';
import type { Viewport } from './framing';
import { getDefaultViewInsets, type ViewInsets } from './viewInsets';

/**
 * Size of an element, updated only when it really changes. Pass a `mountKey` that changes whenever
 * the ref moves to a new element, or the old one goes on being measured.
 */
export function useElementSize(ref: RefObject<HTMLElement>, mountKey?: unknown): Viewport {
  const [size, setSize] = useState<Viewport>(() => ({
    width: window.innerWidth || 1280,
    height: window.innerHeight || 800,
  }));

  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const measure = () => {
      const { clientWidth: width, clientHeight: height } = element;
      if (width === 0 || height === 0) return;
      setSize((prev) => (prev.width === width && prev.height === height ? prev : { width, height }));
    };
    measure();
    window.addEventListener('resize', measure);
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    observer?.observe(element);
    return () => {
      window.removeEventListener('resize', measure);
      observer?.disconnect();
    };
  }, [ref, mountKey]);

  return size;
}

/** The caller's insets, or the HUD's resting layout, with an identity that follows the numbers. */
export function useViewInsets(viewportWidth: number, given: ViewInsets | undefined): ViewInsets {
  const { top, right, bottom, left } = given ?? getDefaultViewInsets(viewportWidth);
  return useMemo(() => ({ top, right, bottom, left }), [top, right, bottom, left]);
}
