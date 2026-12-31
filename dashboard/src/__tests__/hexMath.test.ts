import { describe, expect, it } from 'vitest';
import { BUNDLED_AGENTS } from '../demo/scenarios';
import { getSectorArt, HUB_ART } from '../scene/artMetrics';
import {
  ART_ELEVATION,
  CAMERA_FOV_DEG,
  frameOverview,
  getFreeRect,
  getViewOffset,
  type FramedItem,
} from '../scene/framing';
import { sampleArcPoint } from '../scene/hexMath';
import {
  getColonyPlacements,
  getColonyShape,
  HUB_BASE_WIDTH,
  HUB_POINT,
  SECTOR_BASE_WIDTH,
  type GroundPoint,
} from '../scene/placement';
import { getDefaultViewInsets, type ViewInsets } from '../scene/viewInsets';

const custom = (name: string) => ({ name, isHub: false });

describe('where buildings stand', () => {
  it('keeps every bundled specialist in place whatever order the agents arrive in', () => {
    const demo = getColonyPlacements(BUNDLED_AGENTS);
    const live = getColonyPlacements([
      custom('general-purpose'),
      ...[...BUNDLED_AGENTS].reverse(),
      custom('aardvark'),
    ]);
    expect(demo.size).toBe(8);
    demo.forEach((place, name) => expect(live.get(name)).toEqual(place));
  });

  it('gives custom agents their own outer places, by name rather than by order', () => {
    const names = Array.from({ length: 20 }, (_, i) => custom(`custom-${i}`));
    for (const shape of ['wide', 'tall'] as const) {
      const places = getColonyPlacements([...BUNDLED_AGENTS, ...names], shape);
      const shuffled = getColonyPlacements([...names].reverse().concat(BUNDLED_AGENTS), shape);
      expect([...shuffled].sort()).toEqual([...places].sort());

      const all: GroundPoint[] = [HUB_POINT, ...places.values()];
      all.forEach((a, i) =>
        all.slice(i + 1).forEach((b) => {
          expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(SECTOR_BASE_WIDTH);
        }),
      );
    }
  });

  it('never places the hub, or an agent named after an object property', () => {
    const places = getColonyPlacements([{ name: 'chief-of-staff', isHub: true }, custom('constructor')]);
    expect([...places.keys()]).toEqual(['constructor']);
    expect(Number.isFinite(places.get('constructor')!.x)).toBe(true);
  });
});

/** Projects a point as the camera rig would, in CSS px from the top left of the window. */
function project(
  point: { x: number; z: number; up: number; side: number },
  frame: ReturnType<typeof frameOverview>,
  viewport: { width: number; height: number },
  insets: ViewInsets,
) {
  const sin = Math.sin(ART_ELEVATION);
  const cos = Math.cos(ART_ELEVATION);
  const dx = point.x - frame.targetX + point.side;
  const dz = point.z - frame.targetZ;
  const depth = frame.distance - dz * cos;
  const focal = viewport.height / 2 / Math.tan((CAMERA_FOV_DEG * Math.PI) / 360);
  const offset = getViewOffset(viewport, insets);
  return {
    x: viewport.width / 2 - offset.x + (dx / depth) * focal,
    y: viewport.height / 2 - offset.y - ((-dz * sin + point.up) / depth) * focal,
  };
}

describe('framing the colony inside the HUD', () => {
  const cases: [string, number, number, ViewInsets][] = [
    ['1440 wide, sidebar open', 1440, 900, getDefaultViewInsets(1440)],
    ['1280 wide, sidebar open and a card', 1280, 800, { top: 68, right: 376, bottom: 148, left: 0 }],
    ['1024 wide, sidebar closed', 1024, 768, getDefaultViewInsets(1024)],
    ['1024 wide, banner showing', 1024, 768, { top: 140, right: 0, bottom: 0, left: 0 }],
    ['phone', 375, 812, getDefaultViewInsets(375)],
    ['phone with a banner', 375, 812, { top: 152, right: 0, bottom: 68, left: 0 }],
  ];

  it.each(cases)('fits every building in the free area, and fills it: %s', (_, width, height, insets) => {
    const viewport = { width, height };
    const free = getFreeRect(viewport, insets);
    const items: FramedItem[] = [
      { ...HUB_POINT, halfWidth: HUB_BASE_WIDTH / 2, up: HUB_ART.up, down: HUB_ART.down },
      ...Array.from(
        getColonyPlacements(BUNDLED_AGENTS, getColonyShape(free.width, free.height)),
        ([name, place]) => {
          const { up, down } = getSectorArt(name)!;
          return { ...place, halfWidth: SECTOR_BASE_WIDTH / 2, up, down };
        },
      ),
    ];
    const frame = frameOverview(items, viewport, insets);
    const corners = items.flatMap(({ x, z, halfWidth, up, down }) =>
      [halfWidth, -halfWidth].flatMap((side) =>
        [up, -down].map((rise) => project({ x, z, side, up: rise }, frame, viewport, insets)),
      ),
    );
    const left = Math.min(...corners.map((c) => c.x));
    const right = Math.max(...corners.map((c) => c.x));
    const top = Math.min(...corners.map((c) => c.y));
    const bottom = Math.max(...corners.map((c) => c.y));

    expect(left).toBeGreaterThanOrEqual(free.left - 0.5);
    expect(right).toBeLessThanOrEqual(free.left + free.width + 0.5);
    expect(top).toBeGreaterThanOrEqual(free.top - 0.5);
    expect(bottom).toBeLessThanOrEqual(free.top + free.height + 0.5);
    // Clear of the HUD itself, with room to spare.
    expect(right).toBeLessThan(width - insets.right);
    expect(top).toBeGreaterThan(insets.top);
    // No further back than it has to be.
    expect(Math.max((right - left) / free.width, (bottom - top) / free.height)).toBeGreaterThan(0.97);
  });

  it('centres the view on the free area, not on the window', () => {
    const viewport = { width: 1440, height: 900 };
    const none = { top: 0, right: 0, bottom: 0, left: 0 };
    const open = getViewOffset(viewport, { ...none, right: 376 });
    const closed = getViewOffset(viewport, none);
    expect(open.x - closed.x).toBeCloseTo(188);
    expect(open.y).toBeCloseTo(closed.y);
  });

  it('uses the HUD’s resting layout when no insets are passed', () => {
    expect(getDefaultViewInsets(1440)).toEqual({ top: 68, right: 376, bottom: 0, left: 0 });
    expect(getDefaultViewInsets(1024)).toEqual({ top: 68, right: 0, bottom: 0, left: 0 });
    expect(getDefaultViewInsets(375)).toEqual({ top: 56, right: 0, bottom: 68, left: 0 });
  });
});

describe('sampleArcPoint', () => {
  it('samples a raised curve and stays between its ends', () => {
    const start: [number, number, number] = [0, 0, 0];
    const end: [number, number, number] = [4, 0, 0];
    expect(sampleArcPoint(start, end, -1, 1)).toEqual(start);
    expect(sampleArcPoint(start, end, 2, 1)).toEqual(end);
    const [x, y, z] = sampleArcPoint(start, end, 0.5, 1);
    expect(x).toBeCloseTo(2, 5);
    expect(y).toBeCloseTo(0.5, 5);
    expect(z).toBeCloseTo(0, 5);
  });
});
