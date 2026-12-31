import { useEffect, useState } from 'react';
import type { ViewInsets } from '../scene/viewInsets';

/** Widths from section 2 of docs/ux/mission-control.md. */
export type Breakpoint = 'phone' | 'medium' | 'wide';

const MEDIUM_MIN = 768;
const WIDE_MIN = 1280;
/** The sidebar plus its margin. */
const SIDEBAR_INSET = 376;
/** Free width from which the task card is one wide strip. */
const WIDE_CARD_MIN = 736;
/** Below this the sidebar's three regions scroll as one. */
const SHORT_SIDEBAR = 640;

export interface Viewport {
  width: number;
  height: number;
}

export function getBreakpoint(width: number): Breakpoint {
  if (width < MEDIUM_MIN) return 'phone';
  return width < WIDE_MIN ? 'medium' : 'wide';
}

export function isWideCard(width: number, isSidebarVisible: boolean): boolean {
  if (getBreakpoint(width) === 'phone') return false;
  return width - (isSidebarVisible ? SIDEBAR_INSET : 0) >= WIDE_CARD_MIN;
}

/** The sidebar fills the height at wide, starts below the top bar at medium, and is a sheet on phones. */
export function isShortSidebar({ width, height }: Viewport): boolean {
  const reserved = { phone: 56, medium: 76 + 16, wide: 16 + 16 }[getBreakpoint(width)];
  return height - reserved < SHORT_SIDEBAR;
}

/**
 * What the HUD covers at each edge, for the scene to frame the colony in the rest. On phones the
 * sheet covers the colony, so it never changes these.
 */
export function getViewInsets({
  width,
  isSidebarVisible,
  hasBanner,
  hasCard,
}: {
  width: number;
  isSidebarVisible: boolean;
  hasBanner: boolean;
  hasCard: boolean;
}): ViewInsets {
  if (getBreakpoint(width) === 'phone') {
    return { top: hasBanner ? 152 : 56, right: 0, bottom: hasCard ? 188 : 68, left: 0 };
  }
  const cardInset = isWideCard(width, isSidebarVisible) ? 148 : 192;
  return {
    top: hasBanner ? 140 : 68,
    right: isSidebarVisible ? SIDEBAR_INSET : 0,
    bottom: hasCard ? cardInset : 0,
    left: 0,
  };
}

export function useViewport(): Viewport {
  const [viewport, setViewport] = useState<Viewport>(() => ({
    width: window.innerWidth,
    height: window.innerHeight,
  }));

  useEffect(() => {
    const onResize = () => {
      setViewport((prev) =>
        prev.width === window.innerWidth && prev.height === window.innerHeight
          ? prev
          : { width: window.innerWidth, height: window.innerHeight },
      );
    };
    onResize();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  return viewport;
}
