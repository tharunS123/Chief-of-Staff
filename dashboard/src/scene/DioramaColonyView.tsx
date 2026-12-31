import { memo, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef } from 'react';
import { Maximize2, Minus, Plus } from 'lucide-react';
import { getAgentAccentHex } from '../lib/palette';
import { BOT_ART, getSectorArt, HUB_ART, POD_EXTENT, type ArtQuad } from './artMetrics';
import { createBotPose, samplePath, updateBotPose } from './botMotion';
import { ART_LABEL_LAYOUT, ColonyLabels, createLabelRegistry, placeLabels } from './ColonyLabels';
import { useColonyModel, type ColonySector } from './colonyModel';
import { DUSK_BACKDROP } from './duskBackdrop';
import { getFreeRect } from './framing';
import {
  getColonyShape,
  HUB_BASE_WIDTH,
  HUB_POINT,
  SECTOR_BASE_WIDTH,
  type GroundPoint,
} from './placement';
import { stepSprings } from './spring';
import { getStatusColor } from './statusLook';
import { useCameraCommand } from './useCameraCommand';
import { useElementSize, useViewInsets } from './useViewport';
import type { ViewInsets } from './viewInsets';
import type { MissionControlSnapshot, TaskStatus } from '../types/mission';

/** Stage pixels per world unit, across and into the picture. Ground circles become ellipses. */
const UNIT = 69;
const TILT = 0.53;

const MIN_ZOOM = 0.65;
const MAX_ZOOM = 2.2;
const FOCUS_ZOOM = 1.45;
const CLICK_SLOP_PX = 4;
/** From this much free width the HUD leaves room beside its card for the zoom control. */
const ZOOM_BESIDE_CARD_WIDTH = 736;
const ZOOM_CONTROL_HEIGHT = 50;

const stageX = (point: GroundPoint) => point.x * UNIT;
const stageY = (point: GroundPoint) => point.z * UNIT * TILT;
/** Stacking follows the ground: whatever stands nearer the viewer is drawn on top. */
const stackAt = (y: number) => 1000 + Math.round(y);

interface DustMote {
  left: string;
  top: string;
  size: number;
  delay: string;
}

const DUST_MOTES: ReadonlyArray<DustMote> = [
  { left: '8%', top: '28%', size: 3, delay: '0s' },
  { left: '16%', top: '62%', size: 2, delay: '2.1s' },
  { left: '24%', top: '36%', size: 2.5, delay: '4.3s' },
  { left: '34%', top: '18%', size: 2, delay: '1.2s' },
  { left: '44%', top: '76%', size: 3, delay: '3.6s' },
  { left: '53%', top: '25%', size: 2, delay: '5.5s' },
  { left: '62%', top: '82%', size: 2.5, delay: '0.8s' },
  { left: '70%', top: '31%', size: 3, delay: '2.9s' },
  { left: '79%', top: '54%', size: 2, delay: '4.7s' },
  { left: '88%', top: '22%', size: 2.5, delay: '1.7s' },
  { left: '92%', top: '68%', size: 2, delay: '6.1s' },
  { left: '12%', top: '84%', size: 3, delay: '3.1s' },
];

function Cutout({ art, className }: { art: ArtQuad; className?: string }) {
  return (
    <img
      src={art.url}
      alt=""
      draggable={false}
      className={`absolute max-w-none ${className ?? ''}`}
      style={{
        width: art.width * UNIT,
        height: art.height * UNIT,
        left: (art.offsetX - art.width / 2) * UNIT,
        top: -(art.offsetY + art.height / 2) * UNIT,
      }}
    />
  );
}

/** Module for agents that have no artwork, drawn to match the 3D view's built pod. */
function CustomPod({ accentHex }: { accentHex: string }) {
  const shade = `pod-${useId()}`;
  return (
    <svg
      viewBox="-120 -125 240 190"
      width={240}
      height={190}
      className="absolute max-w-none drop-shadow-[0_12px_16px_rgba(0,0,0,0.45)]"
      style={{ left: -120, top: -125 }}
    >
      <linearGradient id={shade} x1="0" x2="1">
        <stop offset="0.1" stopColor="#f0eae0" />
        <stop offset="0.45" stopColor="#ddd5c9" />
        <stop offset="1" stopColor="#8f867b" />
      </linearGradient>
      <path d="M-114 4 L-48 -50 L48 -50 L114 4 L114 20 L48 60 L-48 60 L-114 20Z" fill="#25211f" />
      <path d="M-114 4 L-48 -50 L48 -50 L114 4 L48 44 L-48 44Z" fill="#4a4440" />
      <path d="M-98 2 L-42 -42 L42 -42 L98 2 L42 35 L-42 35Z" fill="none" stroke={accentHex} strokeWidth="3" />
      <path d="M-62 -34 V6 A62 26 0 0 0 62 6 V-34 A62 62 0 0 0 -62 -34Z" fill={`url(#${shade})`} />
      <path d="M-62 -26 V-10 A62 26 0 0 0 62 -10 V-26 A62 26 0 0 1 -62 -26Z" fill="#1b222e" />
      <circle cx="0" cy="-98" r="10" fill={accentHex} />
      <circle cx="-3" cy="-101" r="3.5" fill="#fff" opacity="0.7" />
    </svg>
  );
}

function GroundEllipse({ width, background }: { width: number; background: string }) {
  const height = width * TILT;
  return (
    <span
      className="pointer-events-none absolute"
      style={{ width, height, left: -width / 2, top: -height / 2, background }}
    />
  );
}

/** Status ring around a base. Same vocabulary as the 3D view's ground decals. */
function StatusRing({ status, color, still }: { status: TaskStatus; color: string; still: boolean }) {
  const rx = SECTOR_BASE_WIDTH * 0.6 * UNIT;
  const ry = rx * TILT;
  const shared = { cx: 0, cy: 0, rx, ry, fill: 'none', stroke: color } as const;
  const flow = still ? undefined : 'animate-tether-flow';
  return (
    <svg className="pointer-events-none absolute overflow-visible" width={1} height={1}>
      {status === 'queued' && <ellipse {...shared} strokeWidth={2} strokeDasharray="7 9" opacity={0.8} />}
      {(status === 'briefing' || status === 'returning') && (
        <>
          <ellipse {...shared} strokeWidth={1.5} opacity={0.4} />
          <ellipse
            {...shared}
            strokeWidth={4}
            strokeLinecap="round"
            strokeDasharray="60 30"
            opacity={0.9}
            className={flow}
            style={status === 'returning' ? { animationDirection: 'reverse' } : undefined}
          />
        </>
      )}
      {status === 'working' && <ellipse {...shared} strokeWidth={4} opacity={0.95} />}
      {status === 'blocked' && (
        <>
          <ellipse {...shared} rx={rx * 1.14} ry={ry * 1.14} strokeWidth={2} opacity={0.6} />
          <ellipse {...shared} strokeWidth={8} className={still ? undefined : 'animate-beacon'} />
        </>
      )}
      {status === 'verifying' && (
        <ellipse {...shared} strokeWidth={5} strokeDasharray="24 12" className={flow} />
      )}
      {status === 'done' && <ellipse {...shared} strokeWidth={3} opacity={0.95} />}
      {status === 'partial' && <ellipse {...shared} strokeWidth={5} strokeDasharray="46 46" />}
    </svg>
  );
}

/** Hex alpha of the glow around each base. */
const AURA_ALPHA: Readonly<Record<TaskStatus, string>> = {
  blocked: 'b0',
  working: '88',
  verifying: '80',
  briefing: '58',
  returning: '58',
  partial: '58',
  done: '60',
  queued: '20',
};

interface StageProps {
  sectors: ReadonlyArray<ColonySector>;
  selectedTaskId: string | null;
  reducedMotion: boolean;
}

/** Everything that stands still. Only renders again when the colony itself changes. */
const Stage = memo(function Stage({ sectors, selectedTaskId, reducedMotion }: StageProps) {
  return (
    <>
      {/* Light and shadow on the ground come first, so they never tint a bot or a building. */}
      <div className="absolute" style={{ left: stageX(HUB_POINT), top: stageY(HUB_POINT) }}>
        <GroundEllipse
          width={HUB_BASE_WIDTH * 2 * UNIT}
          background="radial-gradient(closest-side, rgba(168,85,247,0.62) 40%, rgba(168,85,247,0) 100%)"
        />
        <GroundEllipse
          width={HUB_BASE_WIDTH * 1.35 * UNIT}
          background="radial-gradient(closest-side, rgba(20,8,4,0.58) 60%, rgba(20,8,4,0) 100%)"
        />
      </div>
      {sectors.map(({ agent, place, task }) => {
        const status = task?.status ?? null;
        const color = getStatusColor(status, getAgentAccentHex(agent));
        return (
          <div key={agent.name} className="absolute" style={{ left: stageX(place), top: stageY(place) }}>
            <GroundEllipse
              width={SECTOR_BASE_WIDTH * 2.1 * UNIT}
              background={`radial-gradient(closest-side, ${color}${status ? AURA_ALPHA[status] : '38'} 42%, ${color}00 100%)`}
            />
            <GroundEllipse
              width={SECTOR_BASE_WIDTH * 1.3 * UNIT}
              background="radial-gradient(closest-side, rgba(20,8,4,0.55) 62%, rgba(20,8,4,0) 100%)"
            />
            {status && <StatusRing status={status} color={color} still={reducedMotion} />}
            {task !== null && task.id === selectedTaskId && (
              <svg className="pointer-events-none absolute overflow-visible" width={1} height={1}>
                <ellipse
                  rx={SECTOR_BASE_WIDTH * 0.69 * UNIT}
                  ry={SECTOR_BASE_WIDTH * 0.69 * UNIT * TILT}
                  fill="none"
                  stroke="#f8fafc"
                  strokeWidth={3}
                />
              </svg>
            )}
          </div>
        );
      })}

      <svg className="pointer-events-none absolute overflow-visible" width={1} height={1}>
        {sectors.map(({ agent, place, task }) => {
          const status = task?.status ?? null;
          const color = getStatusColor(status, getAgentAccentHex(agent));
          const [from, middle, to] = [0, 0.5, 1].map((t) => {
            const point = samplePath(place, t);
            return { x: stageX(point), y: stageY(point) };
          }) as [{ x: number; y: number }, { x: number; y: number }, { x: number; y: number }];
          const bendX = 2 * middle.x - (from.x + to.x) / 2;
          const bendY = 2 * middle.y - (from.y + to.y) / 2;
          const d = `M ${from.x} ${from.y} Q ${bendX} ${bendY} ${to.x} ${to.y}`;
          const isMoving =
            status === 'briefing' || status === 'working' || status === 'returning' || status === 'verifying';
          const isLoud = isMoving || status === 'blocked';
          return (
            <g key={agent.name} fill="none" stroke={color} strokeLinecap="round">
              {isLoud && <path d={d} strokeWidth={10} opacity={0.2} />}
              <path
                d={d}
                strokeWidth={status === 'blocked' ? 4 : isLoud ? 3 : 2}
                strokeDasharray={isLoud ? '10 8' : '6 12'}
                opacity={isLoud ? 0.95 : 0.4}
                className={isMoving && !reducedMotion ? 'animate-tether-flow' : undefined}
                style={status === 'briefing' || status === 'working' ? undefined : { animationDirection: 'reverse' }}
              />
            </g>
          );
        })}
      </svg>

      <div className="group absolute" style={{ left: stageX(HUB_POINT), top: stageY(HUB_POINT), zIndex: stackAt(0) }}>
        <Cutout
          art={HUB_ART}
          className="cursor-pointer drop-shadow-[0_14px_18px_rgba(0,0,0,0.4)] transition-transform duration-200 group-hover:-translate-y-1"
        />
      </div>

      {sectors.map(({ agent, place, task }) => {
        const status = task?.status ?? null;
        const accentHex = getAgentAccentHex(agent);
        const color = getStatusColor(status, accentHex);
        const art = getSectorArt(agent.name);
        const y = stageY(place);
        return (
          <div
            key={agent.name}
            data-agent={agent.name}
            className="group absolute"
            style={{ left: stageX(place), top: y, zIndex: stackAt(y) }}
          >
            {status === 'blocked' && (
              <span
                className="pointer-events-none absolute"
                style={{
                  left: -70,
                  width: 140,
                  top: -((art ?? POD_EXTENT).up * UNIT) - 95,
                  height: 230,
                  background: `linear-gradient(180deg, ${color}00 0%, ${color}b3 45%, ${color} 100%)`,
                  maskImage: 'linear-gradient(90deg, transparent, #000 38%, #000 62%, transparent)',
                  WebkitMaskImage: 'linear-gradient(90deg, transparent, #000 38%, #000 62%, transparent)',
                }}
              />
            )}
            <div className="cursor-pointer transition-transform duration-200 group-hover:-translate-y-1">
              {art ? (
                <Cutout art={art} className="drop-shadow-[0_12px_16px_rgba(0,0,0,0.4)]" />
              ) : (
                <CustomPod accentHex={accentHex} />
              )}
            </div>
          </div>
        );
      })}
    </>
  );
});

/** Where the view is centred on the stage, how far in, and where on screen that centre sits. */
const VIEW_KEYS = ['x', 'y', 'logScale', 'anchorX', 'anchorY'] as const;
type View = Record<(typeof VIEW_KEYS)[number], number>;
const SETTLED: Readonly<View> = { x: 0.2, y: 0.2, logScale: 0.0004, anchorX: 0.2, anchorY: 0.2 };
const createView = (): View => ({ x: 0, y: 0, logScale: 0, anchorX: 0, anchorY: 0 });

type Hold = { kind: 'overview' } | { kind: 'focus'; agentName: string } | { kind: 'user' };

interface StageBounds {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

function getStageBounds(placements: ReadonlyMap<string, GroundPoint>): StageBounds {
  const bounds: StageBounds = { left: 0, right: 0, top: 0, bottom: 0 };
  const include = (place: GroundPoint, half: number, up: number, down: number) => {
    bounds.left = Math.min(bounds.left, stageX(place) - half * UNIT);
    bounds.right = Math.max(bounds.right, stageX(place) + half * UNIT);
    bounds.top = Math.min(bounds.top, stageY(place) - up * UNIT);
    bounds.bottom = Math.max(bounds.bottom, stageY(place) + down * UNIT);
  };
  include(HUB_POINT, HUB_BASE_WIDTH / 2, HUB_ART.up, HUB_ART.down);
  placements.forEach((place, name) => {
    const { up, down } = getSectorArt(name) ?? POD_EXTENT;
    include(place, SECTOR_BASE_WIDTH * 0.6, up, down);
  });
  return bounds;
}

interface DioramaColonyViewProps {
  snapshot: MissionControlSnapshot;
  selectedTaskId: string | null;
  focusNonce: number;
  reducedMotion: boolean;
  onSelectSector: (agentName: string, taskId: string | null) => void;
  onResetSelection: () => void;
  /** HUD coverage in CSS px; defaults to the HUD's resting layout for the current width. */
  viewInsets?: ViewInsets;
}

interface Drag {
  pointerId: number;
  startX: number;
  startY: number;
  lastX: number;
  lastY: number;
  moved: boolean;
  target: Element | null;
}

export function DioramaColonyView({
  snapshot,
  selectedTaskId,
  focusNonce,
  reducedMotion,
  onSelectSector,
  onResetSelection,
  viewInsets,
}: DioramaColonyViewProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const percentRef = useRef<HTMLSpanElement>(null);
  const botRefs = useRef(new Map<string, HTMLDivElement>());
  const dragRef = useRef<Drag | null>(null);
  const registry = useMemo(() => createLabelRegistry(), []);

  const viewport = useElementSize(containerRef);
  const insets = useViewInsets(viewport.width, viewInsets);
  // On narrow screens the zoom control sits below the colony; keep the front row clear of it.
  const isBesideCard = viewport.width - insets.left - insets.right >= ZOOM_BESIDE_CARD_WIDTH;
  const free = getFreeRect(viewport, {
    ...insets,
    bottom: insets.bottom + (isBesideCard ? 0 : ZOOM_CONTROL_HEIGHT),
  });
  const shape = getColonyShape(free.width, free.height);
  const { sectors, placements, selectedAgentName } = useColonyModel(snapshot, selectedTaskId, shape);

  const bounds = useMemo(() => getStageBounds(placements), [placements]);
  const fitScale = Math.min(
    free.width / (bounds.right - bounds.left),
    free.height / (bounds.bottom - bounds.top),
  );
  const anchorX = free.left + free.width / 2;
  const anchorY = free.top + free.height / 2;

  const view = useRef({
    pose: createView(),
    goal: createView(),
    velocity: createView(),
    moving: false,
    hold: { kind: 'overview' } as Hold,
    size: '',
  });

  /** Writes the view straight to the DOM; React is not involved in motion. */
  const applyView = useCallback(() => {
    const { pose } = view.current;
    const scale = Math.exp(pose.logScale);
    const left = pose.anchorX - pose.x * scale;
    const top = pose.anchorY - pose.y * scale;
    if (stageRef.current) {
      stageRef.current.style.transform = `translate3d(${left}px, ${top}px, 0) scale(${scale})`;
    }
    if (percentRef.current) {
      const percent = `${Math.round((scale / fitScale) * 100)}%`;
      if (percentRef.current.textContent !== percent) percentRef.current.textContent = percent;
    }
    placeLabels(registry, viewport.width, (place, rise, out) => {
      out.x = left + stageX(place) * scale;
      out.y = top + (stageY(place) - rise * UNIT) * scale;
      out.depth = -place.z;
    });
  }, [fitScale, registry, viewport.width]);

  const goTo = useCallback(
    (hold: Hold, instant: boolean) => {
      const state = view.current;
      const { goal } = state;
      state.hold = hold;
      goal.anchorX = anchorX;
      goal.anchorY = anchorY;
      const place = hold.kind === 'focus' ? placements.get(hold.agentName) : undefined;
      if (place) {
        goal.x = stageX(place);
        goal.y = stageY(place) - 0.6 * UNIT;
        goal.logScale = Math.log(fitScale * FOCUS_ZOOM);
      } else {
        goal.x = (bounds.left + bounds.right) / 2;
        goal.y = (bounds.top + bounds.bottom) / 2;
        goal.logScale = Math.log(fitScale);
      }
      state.moving = !(instant || reducedMotion);
      if (!state.moving) {
        Object.assign(state.pose, goal);
        Object.assign(state.velocity, createView());
        applyView();
      }
    },
    [anchorX, anchorY, applyView, bounds, fitScale, placements, reducedMotion],
  );

  // Frame the colony before the first paint and whenever the free area or the colony changes size.
  // A view the user has moved is left alone.
  useLayoutEffect(() => {
    const state = view.current;
    const size = `${viewport.width}x${viewport.height}`;
    const resized = state.size !== size;
    state.size = size;
    if (state.hold.kind !== 'user') goTo(state.hold, resized);
  }, [goTo, viewport.width, viewport.height]);

  useCameraCommand(focusNonce, selectedAgentName, (command) => goTo(command, false));

  // Labels can change size with their text, so place them after every render too.
  useLayoutEffect(applyView);

  const bots = useMemo(
    () =>
      sectors.flatMap(({ agent, place, task }, index) =>
        task ? [{ name: agent.name, place, status: task.status, phase: index * 1.37 }] : [],
      ),
    [sectors],
  );

  const poseBots = useCallback(
    (seconds: number) => {
      for (const { name, place, status, phase } of bots) {
        const element = botRefs.current.get(name);
        if (!element) continue;
        const pose = updateBotPose(createBotPose(), status, place, seconds + phase, reducedMotion);
        const y = stageY(pose);
        element.style.transform = `translate3d(${stageX(pose)}px, ${y}px, 0)`;
        element.style.zIndex = String(stackAt(y));
        element.style.opacity = String(pose.opacity);
        const figure = element.lastElementChild as HTMLElement;
        const facing = pose.headingX < 0 ? -1 : 1;
        figure.style.transform = `translateY(${-pose.y * UNIT}px) rotate(${-pose.tilt}rad) scaleX(${facing})`;
      }
    },
    [bots, reducedMotion],
  );

  useLayoutEffect(() => {
    poseBots(performance.now() / 1000);
    if (reducedMotion) return;
    let frame = 0;
    let previous = performance.now();
    const tick = (now: number) => {
      poseBots(now / 1000);
      const state = view.current;
      if (state.moving) {
        const delta = Math.max(0, now - previous) / 1000;
        state.moving = !stepSprings(VIEW_KEYS, state.pose, state.goal, state.velocity, SETTLED, delta);
        applyView();
      }
      previous = now;
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [poseBots, applyView, reducedMotion]);

  const takeOver = useCallback(() => {
    const state = view.current;
    state.moving = false;
    state.hold = { kind: 'user' };
    Object.assign(state.velocity, createView());
  }, []);

  const clampScale = useCallback(
    (scale: number) => Math.min(fitScale * MAX_ZOOM, Math.max(fitScale * MIN_ZOOM, scale)),
    [fitScale],
  );

  // Attached by hand because React's wheel listener is passive, and a trackpad pinch would
  // otherwise zoom the whole page.
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const handleWheel = (event: WheelEvent) => {
      event.preventDefault();
      takeOver();
      const { pose } = view.current;
      const box = container.getBoundingClientRect();
      const before = Math.exp(pose.logScale);
      const after = clampScale(before * Math.exp(-event.deltaY * (event.ctrlKey ? 0.01 : 0.0015)));
      // Keep the spot under the pointer still.
      const fromX = event.clientX - box.left - pose.anchorX;
      const fromY = event.clientY - box.top - pose.anchorY;
      pose.x += fromX / before - fromX / after;
      pose.y += fromY / before - fromY / after;
      pose.logScale = Math.log(after);
      applyView();
    };
    container.addEventListener('wheel', handleWheel, { passive: false });
    return () => container.removeEventListener('wheel', handleWheel);
  }, [applyView, clampScale, takeOver]);

  const zoomBy = (factor: number) => {
    const state = view.current;
    const from = state.moving ? state.goal : state.pose;
    const logScale = Math.log(clampScale(Math.exp(from.logScale) * factor));
    state.goal = { ...from, logScale };
    state.hold = { kind: 'user' };
    state.moving = !reducedMotion;
    if (reducedMotion) {
      state.pose = { ...state.goal };
      applyView();
    }
  };

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    const target = event.target as Element;
    if (event.button !== 0 || target.closest('button')) return;
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      lastX: event.clientX,
      lastY: event.clientY,
      moved: false,
      target,
    };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    if (!drag.moved) {
      if (Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) <= CLICK_SLOP_PX) return;
      drag.moved = true;
      takeOver();
    }
    const { pose } = view.current;
    const scale = Math.exp(pose.logScale);
    pose.x = Math.min(bounds.right, Math.max(bounds.left, pose.x - (event.clientX - drag.lastX) / scale));
    pose.y = Math.min(bounds.bottom, Math.max(bounds.top, pose.y - (event.clientY - drag.lastY) / scale));
    drag.lastX = event.clientX;
    drag.lastY = event.clientY;
    applyView();
  };

  const handlePointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    if (drag.moved || event.type === 'pointercancel') return;
    const agentName = drag.target?.closest<HTMLElement>('[data-agent]')?.dataset.agent;
    const sector = sectors.find(({ agent }) => agent.name === agentName);
    if (sector) onSelectSector(sector.agent.name, sector.task?.id ?? null);
    else onResetSelection();
  };

  const zoomButton =
    'rounded-lg p-1.5 text-slate-200 transition hover:bg-white/10 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-orange-400 max-md:p-2.5';

  return (
    <div
      ref={containerRef}
      role="region"
      aria-label="Interactive Chief of Staff Mars colony diorama"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      className="relative isolate z-0 h-full w-full cursor-grab touch-none select-none overflow-hidden active:cursor-grabbing"
      style={{ background: DUSK_BACKDROP }}
    >
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        {DUST_MOTES.map((mote) => (
          <span
            key={mote.left}
            className={`absolute rounded-full bg-amber-100/50 blur-[0.5px] ${reducedMotion ? 'opacity-40' : 'animate-dust'}`}
            style={{
              left: mote.left,
              top: mote.top,
              width: mote.size,
              height: mote.size,
              animationDelay: mote.delay,
            }}
          />
        ))}
      </div>

      {/* The picture itself. Names, statuses and actions are on the labels below. */}
      <div ref={stageRef} aria-hidden="true" className="absolute left-0 top-0 isolate" style={{ transformOrigin: '0 0' }}>
        <Stage sectors={sectors} selectedTaskId={selectedTaskId} reducedMotion={reducedMotion} />
        {bots.map(({ name, status }) => (
          <div
            key={name}
            ref={(element) => {
              if (element) botRefs.current.set(name, element);
              else botRefs.current.delete(name);
            }}
            data-agent={name}
            className="absolute left-0 top-0 cursor-pointer"
          >
            <GroundEllipse
              width={56}
              background="radial-gradient(closest-side, rgba(20,8,4,0.7) 30%, rgba(20,8,4,0) 100%)"
            />
            <div className="absolute">
              <Cutout art={BOT_ART} />
              {(status === 'briefing' || status === 'returning') && (
                <span
                  className={`absolute h-3 w-4 rounded-[3px] border ${
                    status === 'returning'
                      ? 'border-emerald-100 bg-emerald-400 shadow-[0_0_10px_rgba(16,185,129,0.9)]'
                      : 'border-cyan-50 bg-sky-400 shadow-[0_0_10px_rgba(56,189,248,0.9)]'
                  }`}
                  style={{ left: 10, top: -36 }}
                />
              )}
            </div>
          </div>
        ))}
      </div>

      <ColonyLabels
        registry={registry}
        sectors={sectors}
        phase={snapshot.session.phase}
        layout={ART_LABEL_LAYOUT[shape]}
        selectedTaskId={selectedTaskId}
        stacked={viewport.width < 768}
        onSelectSector={onSelectSector}
        onSelectHub={onResetSelection}
      />

      <div
        className="absolute z-[2] flex items-center gap-1 rounded-xl border border-white/15 bg-[#121822]/90 p-1 shadow-glass"
        style={{
          right: insets.right + (viewport.width < 768 ? 12 : 16),
          bottom: isBesideCard || insets.bottom === 0 ? 16 : insets.bottom + 8,
        }}
        role="group"
        aria-label="Diorama zoom controls"
      >
        <button type="button" onClick={() => zoomBy(1 / 1.18)} aria-label="Zoom out diorama" className={zoomButton}>
          <Minus aria-hidden="true" className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => goTo({ kind: 'overview' }, false)}
          aria-label="Reset diorama zoom"
          className={`inline-flex items-center gap-1 text-[11px] font-medium tabular-nums ${zoomButton}`}
        >
          <Maximize2 aria-hidden="true" className="h-3 w-3 text-slate-400" />
          <span ref={percentRef} className="min-w-[4ch] text-right" />
        </button>
        <button type="button" onClick={() => zoomBy(1.18)} aria-label="Zoom in diorama" className={zoomButton}>
          <Plus aria-hidden="true" className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
