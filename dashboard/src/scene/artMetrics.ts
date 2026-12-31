import { AGENT_RENDERS, BOT_RENDER, CHIEF_OF_STAFF_RENDER } from '../lib/renders';
import { HUB_BASE_WIDTH, SECTOR_BASE_WIDTH } from './placement';

/** Where the subject sits inside a cutout, in the image's own pixels. */
interface ArtMetrics {
  width: number;
  height: number;
  /** Extent of the painted subject. */
  left: number;
  right: number;
  top: number;
  bottom: number;
  /** Row of the spot the subject stands on: the centre of its footprint. */
  groundRow: number;
}

const SECTOR_METRICS: Readonly<Record<string, ArtMetrics>> = {
  'ux-designer': { width: 800, height: 653, left: 20, right: 779, top: 20, bottom: 632, groundRow: 418 },
  'design-systems': { width: 800, height: 569, left: 20, right: 779, top: 20, bottom: 548, groundRow: 332 },
  'systems-architect': { width: 800, height: 686, left: 20, right: 779, top: 20, bottom: 665, groundRow: 450 },
  'data-architect': { width: 800, height: 707, left: 21, right: 778, top: 21, bottom: 685, groundRow: 476 },
  'frontend-developer': { width: 800, height: 644, left: 19, right: 780, top: 19, bottom: 624, groundRow: 412 },
  'swift-macos-engineer': { width: 794, height: 766, left: 21, right: 772, top: 21, bottom: 744, groundRow: 535 },
  'voice-ai-engineer': { width: 778, height: 752, left: 21, right: 756, top: 21, bottom: 730, groundRow: 526 },
  'privacy-engineer': { width: 800, height: 679, left: 19, right: 780, top: 19, bottom: 659, groundRow: 452 },
};

const HUB_METRICS: ArtMetrics = { width: 800, height: 697, left: 19, right: 780, top: 20, bottom: 677, groundRow: 520 };
const BOT_METRICS: ArtMetrics = { width: 311, height: 512, left: 14, right: 296, top: 14, bottom: 497, groundRow: 478 };

const BOT_WIDTH = 0.64;

/** A cutout sized for the world: the ground point is the origin, x runs right and y up the picture. */
export interface ArtQuad {
  url: string;
  width: number;
  height: number;
  /** Centre of the picture relative to the ground point. */
  offsetX: number;
  offsetY: number;
  /** Painted extent above and below the ground point. */
  up: number;
  down: number;
  /** Half the width of the painted footprint. */
  halfBase: number;
}

function toQuad(url: string, m: ArtMetrics, baseWidth: number): ArtQuad {
  const unit = baseWidth / (m.right - m.left);
  return {
    url,
    width: m.width * unit,
    height: m.height * unit,
    offsetX: (m.width / 2 - (m.left + m.right) / 2) * unit,
    offsetY: (m.groundRow - m.height / 2) * unit,
    up: (m.groundRow - m.top) * unit,
    down: (m.bottom - m.groundRow) * unit,
    halfBase: baseWidth / 2,
  };
}

export const HUB_ART = toQuad(CHIEF_OF_STAFF_RENDER.cutoutUrl, HUB_METRICS, HUB_BASE_WIDTH);
export const BOT_ART = toQuad(BOT_RENDER.cutoutUrl, BOT_METRICS, BOT_WIDTH);

const SECTOR_ART: ReadonlyMap<string, ArtQuad> = new Map(
  Object.entries(SECTOR_METRICS).map(([name, metrics]) => [
    name,
    toQuad(AGENT_RENDERS[name]!.cutoutUrl, metrics, SECTOR_BASE_WIDTH),
  ]),
);

/** Null for custom agents, which have no artwork and get a built pod instead. */
export function getSectorArt(agentName: string): ArtQuad | null {
  return SECTOR_ART.get(agentName) ?? null;
}

/** Space a custom agent's pod takes up on screen. */
export const POD_EXTENT = { up: 1.7, down: 0.95, halfBase: SECTOR_BASE_WIDTH / 2 } as const;

export function getAllArt(): ReadonlyArray<ArtQuad> {
  return [HUB_ART, BOT_ART, ...SECTOR_ART.values()];
}
