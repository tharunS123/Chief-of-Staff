import { useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Check } from 'lucide-react';
import * as THREE from 'three';
import { getAgentAccentHex, shortAgentLabel, STATUS_STYLES } from '../lib/palette';
import { getSectorArt, HUB_ART, POD_EXTENT } from './artMetrics';
import type { ColonySector } from './colonyModel';
import { HUB_POINT, type ColonyShape, type GroundPoint } from './placement';
import type { WorkflowPhase } from '../types/mission';

interface LabelAnchor {
  place: GroundPoint;
  /** Distance up the screen from the ground point, in world units. Negative hangs below it. */
  rise: number;
  /** Decides which label stays when two collide. */
  priority: number;
}

interface LabelEntry {
  element: HTMLElement;
  anchor: LabelAnchor;
  width: number;
  height: number;
}

/** Live label elements. The projector moves them directly, so React never renders per frame. */
export type LabelRegistry = Map<string, LabelEntry>;

export function createLabelRegistry(): LabelRegistry {
  return new Map();
}

function useAnchoredLabel<T extends HTMLElement>(
  registry: LabelRegistry,
  id: string,
  anchor: LabelAnchor,
) {
  const ref = useRef<T>(null);
  // Runs after every render because the text (and so the size) may have changed.
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    registry.set(id, {
      element,
      anchor,
      width: element.offsetWidth,
      height: element.offsetHeight,
    });
  });
  useLayoutEffect(() => () => void registry.delete(id), [registry, id]);
  return ref;
}

interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

const GAP_PX = 5;
const EDGE_PX = 6;

function overlaps(a: Box, b: Box): boolean {
  return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
}

/** Screen position of the spot `rise` world units up the screen from a ground point. */
export interface ScreenPoint {
  x: number;
  y: number;
  /** Larger is further from the viewer. */
  depth: number;
}
export type ProjectLabel = (place: GroundPoint, rise: number, out: ScreenPoint) => void;

/** Pins every label to its building at a constant size, hiding the lesser of any two that collide. */
export function placeLabels(
  registry: LabelRegistry,
  viewportWidth: number,
  project: ProjectLabel,
): void {
  const queue = Array.from(registry.values(), (entry) => {
    const point = { x: 0, y: 0, depth: 0 };
    const { place, rise } = entry.anchor;
    project(place, rise, point);
    let left = point.x - entry.width / 2;
    if (point.x > 0 && point.x < viewportWidth) {
      // The building is on screen, so keep its whole name on screen too.
      left = Math.max(EDGE_PX, Math.min(viewportWidth - entry.width - EDGE_PX, left));
    }
    const top = rise > 0 ? point.y - entry.height - GAP_PX : point.y + GAP_PX;
    return { entry, left, top, depth: point.depth };
  });
  queue.sort((a, b) => b.entry.anchor.priority - a.entry.anchor.priority || a.depth - b.depth);

  const taken: Box[] = [];
  for (const { entry, left, top } of queue) {
    const box = { left, top, right: left + entry.width, bottom: top + entry.height };
    const visible = !taken.some((other) => overlaps(box, other));
    if (visible) taken.push(box);
    const { style } = entry.element;
    // Whole pixels keep the text crisp.
    style.transform = `translate3d(${Math.round(left)}px, ${Math.round(top)}px, 0)`;
    style.visibility = visible ? 'visible' : 'hidden';
    style.opacity = visible ? '1' : '0';
  }
}

/** Runs inside the canvas and keeps the labels on their buildings as the camera moves. */
export function LabelProjector({ registry }: { registry: LabelRegistry }) {
  const point = useMemo(() => new THREE.Vector3(), []);
  const up = useMemo(() => new THREE.Vector3(), []);
  useFrame(({ camera, size }) => {
    up.set(0, 1, 0).applyQuaternion(camera.quaternion);
    placeLabels(registry, size.width, (place, rise, out) => {
      point.set(place.x, 0, place.z).addScaledVector(up, rise).project(camera);
      out.x = (point.x * 0.5 + 0.5) * size.width;
      out.y = (0.5 - point.y * 0.5) * size.height;
      out.depth = point.z;
    });
  });
  return null;
}

const LABEL_BASE =
  'pointer-events-auto absolute left-0 top-0 whitespace-nowrap rounded-full border shadow-lg ' +
  'transition-[opacity,visibility,border-color,background-color] duration-150 ' +
  'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-400';

/** Starts hidden so labels never flash in the corner before the first frame places them. */
const UNPLACED = { visibility: 'hidden', opacity: 0 } as const;

/** Lighter text versions of the status colours, for contrast on the dark pill. */
const STATUS_TEXT_CLASS = {
  queued: 'text-slate-300',
  briefing: 'text-violet-200',
  working: 'text-blue-200',
  blocked: 'text-amber-300',
  verifying: 'text-sky-200',
  returning: 'text-purple-200',
  done: 'text-emerald-300',
  partial: 'text-yellow-200',
} as const;

function getSectorButtonLabel({ agent, task }: ColonySector): string {
  const parts = [`${shortAgentLabel(agent.name)} sector`];
  if (task) parts.push(STATUS_STYLES[task.status].label);
  if (task && task.round > 0) parts.push(`round ${task.round}`);
  return parts.join(', ');
}

/** Name, status and send-back round. */
function SectorLabelContent({ sector, stacked }: { sector: ColonySector; stacked: boolean }) {
  const { agent, task } = sector;
  const status = task?.status ?? null;
  return (
    <>
      <span
        aria-hidden="true"
        className="h-2 w-2 shrink-0 rounded-full"
        style={{ backgroundColor: status ? STATUS_STYLES[status].dotHex : getAgentAccentHex(agent) }}
      />
      <span className={stacked ? 'flex flex-col items-start leading-tight' : 'inline-flex items-center gap-1.5'}>
        <span>{shortAgentLabel(agent.name)}</span>
        {status && (
          <span className={`inline-flex items-center gap-1 ${STATUS_TEXT_CLASS[status]}`}>
            {STATUS_STYLES[status].label}
            {status === 'done' && <Check aria-hidden="true" className="h-3 w-3" strokeWidth={3} />}
            {task !== null && task.round > 0 && (
              <span className="rounded bg-orange-500/25 px-1 text-[10px] font-semibold text-orange-200">
                Round {task.round}
              </span>
            )}
          </span>
        )}
      </span>
    </>
  );
}

function SectorLabel({
  registry,
  sector,
  rise,
  isSelected,
  stacked,
  onSelect,
}: {
  registry: LabelRegistry;
  sector: ColonySector;
  rise: number;
  isSelected: boolean;
  stacked: boolean;
  onSelect: (agentName: string, taskId: string | null) => void;
}) {
  const { agent, place, task } = sector;
  const ref = useAnchoredLabel<HTMLButtonElement>(registry, agent.name, {
    place,
    rise,
    priority: isSelected ? 4 : task?.status === 'blocked' ? 3 : task ? 2 : 1,
  });
  return (
    <button
      ref={ref}
      type="button"
      onClick={() => onSelect(agent.name, task?.id ?? null)}
      aria-label={getSectorButtonLabel(sector)}
      aria-pressed={isSelected}
      style={UNPLACED}
      className={`${LABEL_BASE} inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium ${
        isSelected
          ? 'border-white/70 bg-[#121822] text-white'
          : 'border-white/15 bg-[#0e141f]/90 text-slate-100 hover:border-white/40'
      }`}
    >
      <SectorLabelContent sector={sector} stacked={stacked} />
    </button>
  );
}

function BeaconLabel({
  registry,
  sector,
  rise,
}: {
  registry: LabelRegistry;
  sector: ColonySector;
  rise: number;
}) {
  const ref = useAnchoredLabel<HTMLSpanElement>(registry, `${sector.agent.name}:beacon`, {
    place: sector.place,
    rise,
    priority: 5,
  });
  return (
    <span
      ref={ref}
      aria-hidden="true"
      style={UNPLACED}
      className="pointer-events-none absolute left-0 top-0 whitespace-nowrap rounded-full border border-amber-200/90 bg-amber-500 px-3 py-1 text-[11px] font-bold tracking-wide text-slate-950 shadow-[0_0_24px_rgba(245,158,11,0.7)]"
    >
      ? QUESTIONS
    </span>
  );
}

/** How far up the screen each kind of label sits from its building's ground point. */
export interface LabelLayout {
  hub: number;
  sector: number;
  getBeacon: (agentName: string) => number;
}

/** Labels for the painted buildings, in both the 3D scene and the Diorama. */
export const ART_LABEL_LAYOUT: Readonly<Record<ColonyShape, LabelLayout>> = {
  wide: {
    // Above the dome: bots wait their turn on the ground in front.
    hub: HUB_ART.up + 0.05,
    sector: -1.14,
    getBeacon: (name) => (getSectorArt(name) ?? POD_EXTENT).up + 0.3,
  },
  tall: {
    // Rows are close together, so the hub's name goes below its bots and beacons sit lower.
    hub: -1.95,
    sector: -1.14,
    getBeacon: (name) => (getSectorArt(name) ?? POD_EXTENT).up - 0.7,
  },
};

interface ColonyLabelsProps {
  registry: LabelRegistry;
  sectors: ReadonlyArray<ColonySector>;
  phase: WorkflowPhase;
  layout: LabelLayout;
  selectedTaskId: string | null;
  /** Two-line labels, for narrow screens. */
  stacked: boolean;
  onSelectSector: (agentName: string, taskId: string | null) => void;
  onSelectHub: () => void;
}

/**
 * Shared by the 3D scene and the Diorama. Labels are real buttons, so every building can be reached and opened from the keyboard.
 */
export function ColonyLabels({
  registry,
  sectors,
  phase,
  layout,
  selectedTaskId,
  stacked,
  onSelectSector,
  onSelectHub,
}: ColonyLabelsProps) {
  const hubRef = useAnchoredLabel<HTMLButtonElement>(registry, 'hub', {
    place: HUB_POINT,
    rise: layout.hub,
    priority: 3,
  });
  return (
    <div className="pointer-events-none absolute inset-0 z-[1] select-none overflow-hidden">
      <button
        ref={hubRef}
        type="button"
        onClick={onSelectHub}
        aria-label={`Chief of Staff hub, ${phase} phase. Reset view`}
        style={UNPLACED}
        className={`${LABEL_BASE} inline-flex items-center gap-1.5 border-purple-400/60 bg-[#121822]/95 px-3 py-1 text-[11px] font-semibold tracking-wide text-purple-100 hover:border-purple-300`}
      >
        <span aria-hidden="true" className="h-2 w-2 rounded-full bg-purple-400" />
        {stacked ? (
          <span className="flex flex-col items-start leading-tight">
            <span>CHIEF OF STAFF</span>
            <span className="font-medium text-purple-200">{phase.toUpperCase()}</span>
          </span>
        ) : (
          <span>CHIEF OF STAFF · {phase.toUpperCase()}</span>
        )}
      </button>
      {sectors.map((sector) => (
        <SectorLabel
          key={sector.agent.name}
          registry={registry}
          sector={sector}
          rise={layout.sector}
          isSelected={sector.task !== null && sector.task.id === selectedTaskId}
          stacked={stacked}
          onSelect={onSelectSector}
        />
      ))}
      {sectors
        .filter((sector) => sector.task?.status === 'blocked')
        .map((sector) => (
          <BeaconLabel
            key={sector.agent.name}
            registry={registry}
            sector={sector}
            rise={layout.getBeacon(sector.agent.name)}
          />
        ))}
    </div>
  );
}
