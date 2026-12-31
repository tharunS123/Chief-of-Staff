export const HEX_RADIUS = 2.15;
export const HEX_SPACING = 1.08;

export function axialToWorld(q: number, r: number): [number, number, number] {
  const size = HEX_RADIUS * HEX_SPACING;
  const x = size * Math.sqrt(3) * (q + r / 2);
  const z = size * (3 / 2) * r;
  return [x, 0, z];
}

// Ring 0: hub (chief-of-staff)
// Ring 1 (indices 1..6): 6 primary adjacent sectors
// Ring 2 (indices 7..18): outer ring (covers remaining bundled + custom project/user agents)
export const SECTOR_RING_COORDS: ReadonlyArray<readonly [number, number]> = [
  [0, 0], // 0: chief-of-staff (central lander)
  [1, 0], [0, 1], [-1, 1], [-1, 0], [0, -1], [1, -1], // Ring 1
  [2, 0], [1, 1], [0, 2], [-1, 2], [-2, 2], [-2, 1], // Ring 2
  [-2, 0], [-1, -1], [0, -2], [1, -2], [2, -2], [2, -1],
];

const SPIRAL_DIRECTIONS: ReadonlyArray<readonly [number, number]> = [
  [-1, 1],
  [-1, 0],
  [0, -1],
  [1, -1],
  [1, 0],
  [0, 1],
];

/**
 * Generates deterministic axial coordinates for ring `ring >= 1` in clockwise spiral order.
 */
export function generateHexRing(ring: number): Array<[number, number]> {
  if (ring <= 0) return [[0, 0]];
  const coords: Array<[number, number]> = [];
  let q = ring;
  let r = 0;
  for (let side = 0; side < 6; side += 1) {
    const dir = SPIRAL_DIRECTIONS[side]!;
    for (let step = 0; step < ring; step += 1) {
      coords.push([q, r]);
      q += dir[0];
      r += dir[1];
    }
  }
  return coords;
}

export function getSectorAxial(sectorIndex: number): [number, number] {
  const safeIndex = Math.max(0, Math.floor(sectorIndex));
  if (safeIndex < SECTOR_RING_COORDS.length) {
    const preset = SECTOR_RING_COORDS[safeIndex]!;
    return [preset[0], preset[1]];
  }

  let remaining = safeIndex - SECTOR_RING_COORDS.length;
  let ring = 3;
  while (ring < 20) {
    const ringCoords = generateHexRing(ring);
    if (remaining < ringCoords.length) {
      return ringCoords[remaining]!;
    }
    remaining -= ringCoords.length;
    ring += 1;
  }
  return [ring, 0];
}

export function getSectorWorldPosition(sectorIndex: number): [number, number, number] {
  const [q, r] = getSectorAxial(sectorIndex);
  return axialToWorld(q, r);
}

/**
 * Quadratic bezier point along an elevated arc connecting hub and a sector.
 */
export function sampleArcPoint(
  start: readonly [number, number, number],
  end: readonly [number, number, number],
  t: number,
  arcHeight = 0.85,
): [number, number, number] {
  const u = Math.max(0, Math.min(1, t));
  const inv = 1 - u;
  const midX = (start[0] + end[0]) / 2;
  const midZ = (start[2] + end[2]) / 2;
  const midY = Math.max(start[1], end[1]) + arcHeight;
  return [
    inv * inv * start[0] + 2 * inv * u * midX + u * u * end[0],
    inv * inv * start[1] + 2 * inv * u * midY + u * u * end[1],
    inv * inv * start[2] + 2 * inv * u * midZ + u * u * end[2],
  ];
}
