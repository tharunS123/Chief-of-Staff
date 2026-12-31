import { HUB_POINT, type GroundPoint } from './placement';
import type { TaskStatus } from '../types/mission';

/** Radius at which paths meet the hub and a sector, just outside their bases. */
const HUB_EDGE = 2.65;
const SECTOR_EDGE = 2.05;
/** Height of the top of a sector's base. */
const PAD_HEIGHT = 0.26;
const PAD_ORBIT = 1.34;
/** Seconds for one trip along a path. */
const TRIP_SECONDS = 5;

export interface BotPose {
  x: number;
  y: number;
  z: number;
  /** Direction of travel (or gaze) on the ground. */
  headingX: number;
  headingZ: number;
  /** Lean, in radians. */
  tilt: number;
  /** 0..1, so trips can fade in and out at each end. */
  opacity: number;
}

export function createBotPose(): BotPose {
  return { x: 0, y: 0, z: 0, headingX: 1, headingZ: 0, tilt: 0, opacity: 1 };
}

/** Point `t` (0..1) along the gently curved ground path from the hub to a sector. */
export function samplePath(sector: GroundPoint, t: number): GroundPoint {
  const dx = sector.x - HUB_POINT.x;
  const dz = sector.z - HUB_POINT.z;
  const length = Math.hypot(dx, dz) || 1;
  const ux = dx / length;
  const uz = dz / length;
  const startX = HUB_POINT.x + ux * HUB_EDGE;
  const startZ = HUB_POINT.z + uz * HUB_EDGE;
  const endX = sector.x - ux * SECTOR_EDGE;
  const endZ = sector.z - uz * SECTOR_EDGE;
  // Bow every path towards the back so left and right mirror each other.
  const bow = Math.min(1.1, length * 0.12) * (dx < 0 ? 1 : -1);
  const midX = (startX + endX) / 2 - uz * bow;
  const midZ = (startZ + endZ) / 2 + ux * bow;
  const u = Math.min(1, Math.max(0, t));
  const v = 1 - u;
  return {
    x: v * v * startX + 2 * v * u * midX + u * u * endX,
    z: v * v * startZ + 2 * v * u * midZ + u * u * endZ,
  };
}

function travel(out: BotPose, sector: GroundPoint, seconds: number, homeward: boolean, still: boolean): void {
  const progress = still ? 0.5 : (seconds / TRIP_SECONDS) % 1;
  const at = samplePath(sector, homeward ? 1 - progress : progress);
  const ahead = samplePath(sector, homeward ? 0.96 - progress : progress + 0.04);
  const behind = samplePath(sector, homeward ? 1.04 - progress : progress - 0.04);
  out.x = at.x;
  out.z = at.z;
  out.headingX = ahead.x - behind.x;
  out.headingZ = ahead.z - behind.z;
  if (still) return;
  out.y = Math.abs(Math.sin(seconds * 7)) * 0.07;
  out.tilt = Math.sin(seconds * 7) * 0.05;
  out.opacity = Math.min(1, progress / 0.07, (1 - progress) / 0.07);
}

/**
 * Where a worker bot is and what it's doing, for any status. Pure, so the 3D scene and the Diorama
 * act out exactly the same story. With `still`, bots snap to a representative spot.
 */
export function updateBotPose(
  out: BotPose,
  status: TaskStatus,
  sector: GroundPoint,
  seconds: number,
  still: boolean,
): BotPose {
  // Stand on the side of the building that faces the middle of the colony, towards the viewer.
  const inward = sector.x < 0 ? 1 : -1;
  out.y = 0;
  out.tilt = 0;
  out.opacity = 1;

  switch (status) {
    case 'queued': {
      const at = samplePath(sector, 0.04);
      out.x = at.x;
      out.z = at.z;
      out.headingX = sector.x - at.x;
      out.headingZ = sector.z - at.z;
      break;
    }
    case 'briefing':
      travel(out, sector, seconds, false, still);
      break;
    case 'returning':
      travel(out, sector, seconds, true, still);
      break;
    case 'working': {
      const angle = still ? Math.PI * 0.36 : seconds * 0.7;
      out.x = sector.x + Math.cos(angle) * PAD_ORBIT;
      out.z = sector.z + Math.sin(angle) * PAD_ORBIT;
      out.y = PAD_HEIGHT + (still ? 0 : Math.abs(Math.sin(seconds * 5)) * 0.05);
      out.headingX = -Math.sin(angle);
      out.headingZ = Math.cos(angle);
      break;
    }
    case 'verifying': {
      const swing = still ? 0.2 : Math.sin(seconds * 0.65);
      const angle = Math.PI / 2 + swing * 1.15;
      out.x = sector.x + Math.cos(angle) * PAD_ORBIT;
      out.z = sector.z + Math.sin(angle) * PAD_ORBIT;
      out.y = PAD_HEIGHT;
      out.headingX = still ? inward : -Math.cos(seconds * 0.65);
      out.headingZ = 0;
      break;
    }
    case 'blocked':
      out.x = sector.x + inward * 0.98;
      out.z = sector.z + 0.95;
      out.y = PAD_HEIGHT;
      out.headingX = HUB_POINT.x - out.x;
      out.headingZ = HUB_POINT.z - out.z;
      out.tilt = still ? 0 : Math.sin(seconds * 3.6) * 0.09;
      break;
    case 'partial':
      out.x = sector.x + inward * 1.95;
      out.z = sector.z + 1.05;
      out.headingX = HUB_POINT.x - out.x;
      out.headingZ = HUB_POINT.z - out.z;
      break;
    case 'done':
    default:
      out.x = sector.x + inward * 1.02;
      out.z = sector.z + 0.92;
      out.y = PAD_HEIGHT;
      out.headingX = HUB_POINT.x - out.x;
      out.headingZ = HUB_POINT.z - out.z;
      break;
  }
  return out;
}
