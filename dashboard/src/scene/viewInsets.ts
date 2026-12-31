/**
 * Space the HUD covers at each edge of the viewport, in CSS px. The colony is framed inside what is
 * left. Values come from section 2 of docs/ux/mission-control.md.
 */
export interface ViewInsets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

/** Below this the HUD uses its phone layout (bottom bar, full-width sheet). */
const PHONE_MAX_WIDTH = 768;
/** From this width the sidebar starts open. */
const SIDEBAR_OPEN_MIN_WIDTH = 1280;

/** The HUD's resting state at each width, for when the caller passes no insets. */
export function getDefaultViewInsets(viewportWidth: number): ViewInsets {
  if (viewportWidth < PHONE_MAX_WIDTH) return { top: 56, right: 0, bottom: 68, left: 0 };
  return {
    top: 68,
    right: viewportWidth >= SIDEBAR_OPEN_MIN_WIDTH ? 376 : 0,
    bottom: 0,
    left: 0,
  };
}
