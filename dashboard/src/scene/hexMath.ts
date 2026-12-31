/** Radius of a sector's hex base in the plain mesh view. Where sectors stand is in placement.ts. */
export const HEX_RADIUS = 2.15;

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
