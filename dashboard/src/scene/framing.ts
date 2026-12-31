import type { ViewInsets } from './viewInsets';

/** Vertical field of view. Narrow, so every building is seen from close to the angle it was painted at. */
export const CAMERA_FOV_DEG = 22;
/** Camera height above the horizon that matches the angle the buildings were rendered from. */
export const ART_ELEVATION = (32 * Math.PI) / 180;

export interface Viewport {
  width: number;
  height: number;
}

/** Something to keep in frame: a ground point plus the screen-aligned space its picture takes up. */
export interface FramedItem {
  x: number;
  z: number;
  halfWidth: number;
  up: number;
  down: number;
}

export interface FreeRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface OverviewFrame {
  targetX: number;
  targetZ: number;
  distance: number;
}

/** The scene's own breathing room inside the free area: beacons above, name labels below. */
function getPadding(viewport: Viewport): ViewInsets {
  return viewport.width < 768
    ? { top: 26, right: 10, bottom: 56, left: 10 }
    : { top: 40, right: 28, bottom: 52, left: 28 };
}

/** The part of the viewport the HUD leaves free, less the scene's own padding. */
export function getFreeRect(viewport: Viewport, insets: ViewInsets): FreeRect {
  const pad = getPadding(viewport);
  const left = insets.left + pad.left;
  const top = insets.top + pad.top;
  return {
    left,
    top,
    width: Math.max(120, viewport.width - left - insets.right - pad.right),
    height: Math.max(120, viewport.height - top - insets.bottom - pad.bottom),
  };
}

/** How far to slide the picture so the camera's target lands in the middle of the free area. */
export function getViewOffset(viewport: Viewport, insets: ViewInsets): { x: number; y: number } {
  const rect = getFreeRect(viewport, insets);
  return {
    x: viewport.width / 2 - (rect.left + rect.width / 2),
    y: viewport.height / 2 - (rect.top + rect.height / 2),
  };
}

/** Half-angle tangents of the free area, seen from the camera. */
export function getFreeTangents(
  viewport: Viewport,
  insets: ViewInsets,
): { horizontal: number; vertical: number } {
  const rect = getFreeRect(viewport, insets);
  const perPixel = Math.tan((CAMERA_FOV_DEG * Math.PI) / 360) / viewport.height;
  return { horizontal: rect.width * perPixel, vertical: rect.height * perPixel };
}

/**
 * Closest camera position, looking down at `elevation` from the front, that fits every item inside
 * the free area. Solved directly: each edge of the view is a plane that must clear every item.
 */
export function frameOverview(
  items: ReadonlyArray<FramedItem>,
  viewport: Viewport,
  insets: ViewInsets,
  elevation: number = ART_ELEVATION,
): OverviewFrame {
  const tan = getFreeTangents(viewport, insets);
  const sin = Math.sin(elevation);
  const cos = Math.cos(elevation);
  let right = -Infinity;
  let left = -Infinity;
  let top = -Infinity;
  let bottom = -Infinity;
  for (const item of items) {
    // Camera axes: right is +x, up is (0, cos, -sin), towards the camera is (0, sin, cos).
    const height = -item.z * sin;
    const near = item.z * cos;
    right = Math.max(right, item.x + item.halfWidth + tan.horizontal * near);
    left = Math.max(left, -item.x + item.halfWidth + tan.horizontal * near);
    top = Math.max(top, height + item.up + tan.vertical * near);
    bottom = Math.max(bottom, -height + item.down + tan.vertical * near);
  }
  if (!Number.isFinite(right)) return { targetX: 0, targetZ: 0, distance: 40 };

  const depth = Math.max((right + left) / (2 * tan.horizontal), (top + bottom) / (2 * tan.vertical));
  const centreX = (right - left) / 2;
  const centreY = (top - bottom) / 2;
  // Camera sits at centreX, centreY, depth along those axes. Follow its gaze down to the ground.
  const cameraY = centreY * cos + depth * sin;
  const cameraZ = -centreY * sin + depth * cos;
  const distance = cameraY / sin;
  return { targetX: centreX, targetZ: cameraZ - distance * cos, distance };
}
