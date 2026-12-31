import { describe, expect, it } from 'vitest';
import {
  axialToWorld,
  generateHexRing,
  getSectorAxial,
  getSectorWorldPosition,
  HEX_RADIUS,
  HEX_SPACING,
  sampleArcPoint,
  SECTOR_RING_COORDS,
} from '../scene/hexMath';

describe('hexMath', () => {
  it('places hub sector 0 at the world origin', () => {
    expect(getSectorAxial(0)).toEqual([0, 0]);
    expect(getSectorWorldPosition(0)).toEqual([0, 0, 0]);
  });

  it('produces uniform pointy-top spacing for Ring 1 sectors', () => {
    const expectedDist = HEX_RADIUS * HEX_SPACING * Math.sqrt(3);
    for (let i = 1; i <= 6; i += 1) {
      const [x, y, z] = getSectorWorldPosition(i);
      expect(y).toBe(0);
      expect(Math.hypot(x, z)).toBeCloseTo(expectedDist, 5);
    }
  });

  it('generates deterministic unique ring 3 spiral coordinates beyond SECTOR_RING_COORDS', () => {
    const ring3 = generateHexRing(3);
    expect(ring3).toHaveLength(18);
    const seen = new Set(ring3.map(([q, r]) => `${q},${r}`));
    expect(seen.size).toBe(18);

    const overflowIdx = SECTOR_RING_COORDS.length;
    expect(getSectorAxial(overflowIdx)).toEqual(ring3[0]);
    expect(getSectorAxial(overflowIdx + 17)).toEqual(ring3[17]);

    // Check ring 3 coordinates are strictly outside ring 2.
    const existing = new Set(SECTOR_RING_COORDS.map(([q, r]) => `${q},${r}`));
    for (const [q, r] of ring3) {
      expect(existing.has(`${q},${r}`)).toBe(false);
    }
  });

  it('computes axialToWorld matching the canonical spec formula', () => {
    const size = HEX_RADIUS * HEX_SPACING;
    const [x, y, z] = axialToWorld(1, 1);
    expect(x).toBeCloseTo(size * Math.sqrt(3) * 1.5, 5);
    expect(y).toBe(0);
    expect(z).toBeCloseTo(size * 1.5, 5);
  });

  it('samples elevated quadratic arc points cleanly clamped to [0, 1]', () => {
    const start: [number, number, number] = [0, 0, 0];
    const end: [number, number, number] = [4, 0, 0];
    expect(sampleArcPoint(start, end, -1, 1)).toEqual(start);
    expect(sampleArcPoint(start, end, 2, 1)).toEqual(end);
    const mid = sampleArcPoint(start, end, 0.5, 1.0);
    expect(mid[0]).toBeCloseTo(2, 5);
    expect(mid[1]).toBeCloseTo(0.5, 5);
    expect(mid[2]).toBeCloseTo(0, 5);
  });
});
