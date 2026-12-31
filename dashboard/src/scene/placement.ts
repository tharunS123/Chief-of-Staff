import type { AgentSpec } from '../types/mission';

/** A spot on the ground, in world units, with the hub at the origin and +z towards the default camera. */
export interface GroundPoint {
  x: number;
  z: number;
}

/** `wide` rings the hub; `tall` stacks them in columns for portrait screens. */
export type ColonyShape = 'wide' | 'tall';

/** Width of a specialist's octagonal base, in world units. */
export const SECTOR_BASE_WIDTH = 3.3;
/** Width of the hub's landing disc, in world units. */
export const HUB_BASE_WIDTH = 4.2;

export const HUB_POINT: GroundPoint = { x: 0, z: 0 };

const TALL_MAX_ASPECT = 0.9;

/**
 * Every bundled specialist has its own place, whatever order the snapshot lists it in, so
 * buildings stay put between Demo and Live.
 */
const BUNDLED_PLACES: Readonly<Record<ColonyShape, Readonly<Record<string, GroundPoint>>>> = {
  wide: {
    'systems-architect': { x: -3.5, z: -7.5 },
    'voice-ai-engineer': { x: 3.5, z: -7.5 },
    'ux-designer': { x: -6.5, z: -2.2 },
    'data-architect': { x: 6.5, z: -2.2 },
    'design-systems': { x: -5.8, z: 5.3 },
    'swift-macos-engineer': { x: 5.8, z: 5.3 },
    'frontend-developer': { x: -2.1, z: 8.6 },
    'privacy-engineer': { x: 2.1, z: 8.6 },
  },
  // Three columns, staggered so neighbouring name labels never share a line.
  tall: {
    'systems-architect': { x: -4.2, z: -13.6 },
    'voice-ai-engineer': { x: 4.2, z: -13.6 },
    'ux-designer': { x: -4.2, z: -2 },
    'data-architect': { x: 4.2, z: -2 },
    'design-systems': { x: -4.2, z: 8 },
    'swift-macos-engineer': { x: 4.2, z: 8 },
    'privacy-engineer': { x: 0, z: -18 },
    'frontend-developer': { x: 0, z: 11.4 },
  },
};

export function getColonyShape(freeWidth: number, freeHeight: number): ColonyShape {
  return freeWidth / Math.max(1, freeHeight) < TALL_MAX_ASPECT ? 'tall' : 'wide';
}

/** Slots outside the bundled ring: straight back first, then alternating sides towards the front. */
function getOuterPlace(slot: number, shape: ColonyShape): GroundPoint {
  if (shape === 'tall') {
    const row = Math.floor(slot / 3);
    const column = ([0, -4.2, 4.2] as const)[slot % 3]!;
    return { x: column, z: (column === 0 ? -28 : -24) - row * 11 };
  }
  let ring = 0;
  let index = slot;
  let capacity = 14;
  while (index >= capacity) {
    index -= capacity;
    ring += 1;
    capacity += 6;
  }
  const side = index % 2 === 1 ? 1 : -1;
  const angle = side * Math.ceil(index / 2) * ((Math.PI * 2) / capacity);
  const radius = 12.4 + ring * 4.8;
  return { x: Math.sin(angle) * radius, z: -Math.cos(angle) * radius };
}

export function isBundledSpecialist(agentName: string): boolean {
  return Object.prototype.hasOwnProperty.call(BUNDLED_PLACES.wide, agentName);
}

export function getColonyPlacements(
  agents: ReadonlyArray<Pick<AgentSpec, 'name' | 'isHub'>>,
  shape: ColonyShape = 'wide',
): ReadonlyMap<string, GroundPoint> {
  const places = new Map<string, GroundPoint>();
  const custom: string[] = [];
  for (const agent of agents) {
    if (agent.isHub) continue;
    const place = BUNDLED_PLACES[shape][agent.name];
    if (place && isBundledSpecialist(agent.name)) places.set(agent.name, place);
    else custom.push(agent.name);
  }
  // Sorted by name so a reordered snapshot can't shuffle them.
  custom.sort().forEach((name, slot) => places.set(name, getOuterPlace(slot, shape)));
  return places;
}
