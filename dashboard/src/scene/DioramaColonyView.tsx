import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, Maximize2, Minus, Plus } from 'lucide-react';
import { getAgentAccentHex, shortAgentLabel, STATUS_STYLES } from '../lib/palette';
import {
  BOT_RENDER,
  CHIEF_OF_STAFF_RENDER,
  getAgentRender,
  hasCustomAgentCutout,
} from '../lib/renders';
import type { AgentSpec, MissionControlSnapshot, TaskNode } from '../types/mission';

const STAGE_W = 1400;
const STAGE_H = 920;
const HUB_POS = { x: 700, y: 455 } as const;
const MIN_ZOOM = 0.65;
const MAX_ZOOM = 2.2;
const RIGHT_SIDEBAR_PX = 356;

interface SectorPlacement {
  x: number;
  y: number;
  width: number;
}

const BUNDLED_LAYOUT: Readonly<Record<string, SectorPlacement>> = {
  'systems-architect': { x: 470, y: 225, width: 228 },
  'voice-ai-engineer': { x: 930, y: 225, width: 222 },
  'ux-designer': { x: 250, y: 412, width: 226 },
  'data-architect': { x: 1150, y: 412, width: 226 },
  'design-systems': { x: 348, y: 638, width: 228 },
  'swift-macos-engineer': { x: 1052, y: 638, width: 222 },
  'frontend-developer': { x: 572, y: 730, width: 228 },
  'privacy-engineer': { x: 842, y: 730, width: 226 },
};

function getPlacement(agent: AgentSpec, extraIndex: number): SectorPlacement {
  const preset = BUNDLED_LAYOUT[agent.name];
  if (preset) return preset;

  // Deterministic outer ellipse slot for any dynamic custom agents
  const angle = -Math.PI * 0.75 + extraIndex * 0.85;
  return {
    x: HUB_POS.x + Math.cos(angle) * 560,
    y: HUB_POS.y + Math.sin(angle) * 340,
    width: 190,
  };
}

function sampleQuadBezier(
  p0x: number,
  p0y: number,
  cpx: number,
  cpy: number,
  p1x: number,
  p1y: number,
  t: number,
): { x: number; y: number } {
  const u = Math.max(0, Math.min(1, t));
  const inv = 1 - u;
  return {
    x: inv * inv * p0x + 2 * inv * u * cpx + u * u * p1x,
    y: inv * inv * p0y + 2 * inv * u * cpy + u * u * p1y,
  };
}

function getControlPoint(x1: number, y1: number, x2: number, y2: number): { cpx: number; cpy: number } {
  const mx = (x1 + x2) / 2;
  const my = (y1 + y2) / 2;
  const dist = Math.hypot(x2 - x1, y2 - y1);
  return {
    cpx: mx,
    cpy: my - Math.min(68, dist * 0.16),
  };
}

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

interface DioramaColonyViewProps {
  snapshot: MissionControlSnapshot;
  selectedTaskId: string | null;
  focusNonce: number;
  reducedMotion: boolean;
  onSelectSector: (agentName: string, taskId: string | null) => void;
  onResetSelection: () => void;
}

interface CameraState {
  panX: number;
  panY: number;
  zoom: number;
}

export function DioramaColonyView({
  snapshot,
  selectedTaskId,
  focusNonce,
  reducedMotion,
  onSelectSector,
  onResetSelection,
}: DioramaColonyViewProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [viewport, setViewport] = useState<{ w: number; h: number }>({ w: 1280, h: 800 });
  const [camera, setCamera] = useState<CameraState>({ panX: 0, panY: 0, zoom: 1 });
  const [animTime, setAnimTime] = useState(0);

  const dragRef = useRef<{
    active: boolean;
    pointerId: number;
    startX: number;
    startY: number;
    originPanX: number;
    originPanY: number;
    moved: boolean;
  }>({
    active: false,
    pointerId: -1,
    startX: 0,
    startY: 0,
    originPanX: 0,
    originPanY: 0,
    moved: false,
  });

  const lerpRafRef = useRef<number | null>(null);
  const cameraRef = useRef<CameraState>(camera);
  cameraRef.current = camera;

  // Measure viewport cleanly so the lander centers inside the visible area left of the sidebar.
  useEffect(() => {
    const updateSize = () => {
      const el = containerRef.current;
      if (!el) return;
      setViewport({ w: el.clientWidth || 1280, h: el.clientHeight || 800 });
    };
    updateSize();
    window.addEventListener('resize', updateSize);
    return () => window.removeEventListener('resize', updateSize);
  }, []);

  const visibleRightInset = viewport.w >= 768 ? RIGHT_SIDEBAR_PX : 0;
  const usableW = Math.max(360, viewport.w - visibleRightInset);
  const usableH = Math.max(360, viewport.h);
  const baseScale = Math.min(usableW / (STAGE_W * 0.96), usableH / (STAGE_H * 0.96));
  const centerX = usableW / 2;
  const centerY = usableH / 2;

  const cancelLerp = useCallback(() => {
    if (lerpRafRef.current !== null) {
      cancelAnimationFrame(lerpRafRef.current);
      lerpRafRef.current = null;
    }
  }, []);

  const animateCameraTo = useCallback(
    (target: CameraState) => {
      cancelLerp();
      if (reducedMotion) {
        setCamera(target);
        return;
      }
      const start = { ...cameraRef.current };
      const startTime = performance.now();
      const durationMs = 520;

      const step = (now: number) => {
        const rawT = Math.min(1, (now - startTime) / durationMs);
        const eased = 1 - Math.pow(1 - rawT, 3);
        setCamera({
          panX: start.panX + (target.panX - start.panX) * eased,
          panY: start.panY + (target.panY - start.panY) * eased,
          zoom: start.zoom + (target.zoom - start.zoom) * eased,
        });
        if (rawT < 1) {
          lerpRafRef.current = requestAnimationFrame(step);
        } else {
          lerpRafRef.current = null;
        }
      };

      lerpRafRef.current = requestAnimationFrame(step);
    },
    [cancelLerp, reducedMotion],
  );

  useEffect(() => () => cancelLerp(), [cancelLerp]);

  // Subtle animation clock for multiple moving bots
  useEffect(() => {
    if (reducedMotion) {
      setAnimTime(0);
      return;
    }
    let rafId = 0;
    const t0 = performance.now();
    const tick = (now: number) => {
      setAnimTime((now - t0) / 1000);
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [reducedMotion]);

  const specialists = useMemo(
    () => snapshot.agents.filter((a) => !a.isHub),
    [snapshot.agents],
  );

  const taskByAgent = useMemo(() => {
    const priority: Record<TaskNode['status'], number> = {
      blocked: 8,
      working: 7,
      verifying: 6,
      briefing: 5,
      returning: 4,
      partial: 3,
      queued: 2,
      done: 1,
    };
    const map = new Map<string, TaskNode>();
    for (const task of snapshot.tasks) {
      if (task.archived) continue;
      const existing = map.get(task.agentName);
      if (!existing || priority[task.status] > priority[existing.status]) {
        map.set(task.agentName, task);
      }
    }
    return map;
  }, [snapshot.tasks]);

  const placements = useMemo(() => {
    let extra = 0;
    const map = new Map<string, SectorPlacement>();
    for (const agent of specialists) {
      if (!BUNDLED_LAYOUT[agent.name]) {
        map.set(agent.name, getPlacement(agent, extra));
        extra += 1;
      } else {
        map.set(agent.name, getPlacement(agent, 0));
      }
    }
    return map;
  }, [specialists]);

  // Focus camera gently when a task/sector is selected or Focus in Colony / Reset View is triggered
  useEffect(() => {
    if (focusNonce === 0) return;
    const selectedTask = snapshot.tasks.find((t) => t.id === selectedTaskId);
    if (!selectedTask) {
      animateCameraTo({ panX: 0, panY: 0, zoom: 1 });
      return;
    }
    const placement = placements.get(selectedTask.agentName);
    if (!placement) {
      animateCameraTo({ panX: 0, panY: 0, zoom: 1 });
      return;
    }
    const targetZoom = 1.24;
    const dx = (STAGE_W / 2 - placement.x) * baseScale * targetZoom * 0.72;
    const dy = (STAGE_H / 2 - placement.y) * baseScale * targetZoom * 0.72;
    animateCameraTo({ panX: dx, panY: dy, zoom: targetZoom });
  }, [focusNonce, selectedTaskId, snapshot.tasks, placements, baseScale, animateCameraTo]);

  // Depth-sorted drawable items (hub + specialists) by ground y coordinate
  const sortedItems = useMemo(() => {
    type DrawItem =
      | { kind: 'hub'; y: number }
      | { kind: 'sector'; agent: AgentSpec; placement: SectorPlacement; y: number };

    const items: DrawItem[] = [{ kind: 'hub', y: HUB_POS.y }];
    for (const agent of specialists) {
      const placement = placements.get(agent.name);
      if (placement) {
        items.push({ kind: 'sector', agent, placement, y: placement.y });
      }
    }
    items.sort((a, b) => a.y - b.y);
    return items;
  }, [specialists, placements]);

  // Compute live worker bot positions for all agents that have tasks (plus subtle parked bots when idle)
  const botSprites = useMemo(() => {
    return specialists
      .filter((agent) => taskByAgent.has(agent.name))
      .map((agent) => {
        const task = taskByAgent.get(agent.name)!;
        const placement = placements.get(agent.name)!;
        const status = task.status;
        const seed = agent.sectorIndex * 1.37;
        const t = reducedMotion ? 0 : animTime + seed;

        const hubAnchorX = HUB_POS.x + Math.sign(placement.x - HUB_POS.x || 1) * 92;
        const hubAnchorY = HUB_POS.y + 44;
        const apronX = placement.x + (placement.x < HUB_POS.x ? 76 : -76);
        const apronY = placement.y + 52;
        const { cpx, cpy } = getControlPoint(hubAnchorX, hubAnchorY, apronX, apronY);

        let x = apronX;
        let y = apronY;
        let flipX = placement.x < HUB_POS.x;
        let stateClass = '';
        let showChip: 'cyan' | 'emerald' | null = null;
        let showQuestion = false;

        if (status === 'queued') {
          const angle = (agent.sectorIndex * Math.PI * 2) / 8;
          x = HUB_POS.x + Math.cos(angle) * 145;
          y = HUB_POS.y + Math.sin(angle) * 82 + 24;
          flipX = placement.x < x;
        } else if (status === 'briefing') {
          const p = reducedMotion ? 0.52 : (t * 0.24) % 1;
          const pt = sampleQuadBezier(hubAnchorX, hubAnchorY, cpx, cpy, apronX, apronY, p);
          x = pt.x;
          y = pt.y;
          flipX = apronX < hubAnchorX;
          stateClass = reducedMotion ? '' : 'animate-bot-bob';
          showChip = 'cyan';
        } else if (status === 'working') {
          const orbit = reducedMotion ? 0.2 : Math.sin(t * 1.05) * 38;
          const prevOrbit = reducedMotion ? 0.2 : Math.sin((t - 0.05) * 1.05) * 38;
          x = placement.x + orbit;
          y = placement.y + 62 + (reducedMotion ? 0 : Math.cos(t * 1.05) * 12);
          flipX = orbit < prevOrbit;
          stateClass = reducedMotion ? '' : 'animate-bot-bob';
          showChip = 'cyan';
        } else if (status === 'blocked') {
          x = apronX;
          y = apronY;
          flipX = HUB_POS.x < x;
          stateClass = reducedMotion ? '' : 'animate-bot-rock';
          showQuestion = true;
        } else if (status === 'verifying') {
          const pace = reducedMotion ? 0 : Math.sin(t * 0.85) * 56;
          const prevPace = reducedMotion ? 0 : Math.sin((t - 0.05) * 0.85) * 56;
          x = placement.x + pace;
          y = placement.y + 72;
          flipX = pace < prevPace;
          stateClass = reducedMotion ? '' : 'animate-bot-bob';
        } else if (status === 'returning') {
          const p = reducedMotion ? 0.48 : (t * 0.24) % 1;
          const pt = sampleQuadBezier(apronX, apronY, cpx, cpy, hubAnchorX, hubAnchorY, p);
          x = pt.x;
          y = pt.y;
          flipX = hubAnchorX < apronX;
          stateClass = reducedMotion ? '' : 'animate-bot-bob';
          showChip = 'emerald';
        } else if (status === 'done') {
          x = apronX;
          y = apronY + 8;
          flipX = HUB_POS.x < x;
        } else if (status === 'partial') {
          x = apronX + (placement.x < HUB_POS.x ? -18 : 18);
          y = apronY + 12;
          flipX = HUB_POS.x < x;
        }

        return {
          agent,
          task,
          x,
          y,
          flipX,
          stateClass,
          showChip,
          showQuestion,
        };
      });
  }, [specialists, taskByAgent, placements, animTime, reducedMotion]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button')) return;
    cancelLerp();
    dragRef.current = {
      active: true,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originPanX: camera.panX,
      originPanY: camera.panY,
      moved: false,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag.active || drag.pointerId !== e.pointerId) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    if (Math.hypot(dx, dy) > 4) drag.moved = true;
    setCamera((prev) => ({
      ...prev,
      panX: drag.originPanX + dx,
      panY: drag.originPanY + dy,
    }));
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag.active || drag.pointerId !== e.pointerId) return;
    drag.active = false;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore if capture was already released.
    }
    if (!drag.moved) {
      onResetSelection();
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    cancelLerp();
    const factor = e.deltaY < 0 ? 1.1 : 0.91;
    setCamera((prev) => ({
      ...prev,
      zoom: Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, prev.zoom * factor)),
    }));
  };

  const zoomBy = (factor: number) => {
    const next = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, cameraRef.current.zoom * factor));
    animateCameraTo({ ...cameraRef.current, zoom: next });
  };

  const resetZoom = () => {
    animateCameraTo({ panX: 0, panY: 0, zoom: 1 });
  };

  const effectiveScale = baseScale * camera.zoom;

  return (
    <div
      ref={containerRef}
      role="region"
      aria-label="Interactive Chief of Staff Mars colony diorama"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onWheel={handleWheel}
      className="relative h-full w-full cursor-grab overflow-hidden select-none active:cursor-grabbing"
      style={{
        background: [
          'radial-gradient(ellipse 75% 42% at 38% 12%, rgba(217, 152, 96, 0.28) 0%, rgba(44, 53, 71, 0) 70%)',
          'radial-gradient(ellipse 95% 60% at 38% 66%, rgba(196, 122, 68, 0.55) 0%, rgba(156, 86, 44, 0) 70%)',
          'linear-gradient(180deg, #2c3547 0%, #3d4354 20%, #8e5f44 40%, #c98856 54%, #ab6233 74%, #824420 100%)',
        ].join(', '),
      }}
    >
      {/* Subtle organic crater depressions on the Mars basin (zero harsh stripes or floating donuts) */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background: [
            'radial-gradient(ellipse 14% 7% at 14% 72%, rgba(72, 34, 15, 0.34) 0%, rgba(198, 129, 78, 0.14) 55%, transparent 72%)',
            'radial-gradient(ellipse 11% 5.5% at 62% 86%, rgba(68, 32, 14, 0.30) 0%, rgba(198, 129, 78, 0.12) 55%, transparent 74%)',
            'radial-gradient(ellipse 9% 4.5% at 28% 50%, rgba(84, 41, 18, 0.22) 0%, transparent 70%)',
            'radial-gradient(ellipse 16% 8% at 54% 48%, rgba(112, 54, 24, 0.18) 0%, transparent 72%)',
          ].join(', '),
        }}
      />

      {/* Ambient floating Mars dust motes */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        {DUST_MOTES.map((m, idx) => (
          <span
            key={idx}
            className="animate-dust absolute rounded-full bg-amber-100/50 blur-[0.5px]"
            style={{
              left: m.left,
              top: m.top,
              width: m.size,
              height: m.size,
              animationDelay: m.delay,
            }}
          />
        ))}
      </div>

      {/* Transformed Isometric World Stage */}
      <div
        className="pointer-events-none absolute left-0 top-0"
        style={{
          width: STAGE_W,
          height: STAGE_H,
          transformOrigin: '0 0',
          transform: `translate3d(${centerX + camera.panX - (STAGE_W * effectiveScale) / 2}px, ${centerY + camera.panY - (STAGE_H * effectiveScale) / 2}px, 0) scale(${effectiveScale})`,
        }}
      >
        {/* Soft horizon ground plate shadow */}
        <div
          aria-hidden="true"
          className="absolute rounded-full"
          style={{
            left: 140,
            top: 155,
            width: 1120,
            height: 675,
            background:
              'radial-gradient(ellipse at center, rgba(64, 30, 12, 0.36) 0%, rgba(64, 30, 12, 0.14) 58%, transparent 76%)',
          }}
        />

        {/* Animated SVG curved tether paths between hub lander and specialist sectors */}
        <svg
          width={STAGE_W}
          height={STAGE_H}
          viewBox={`0 0 ${STAGE_W} ${STAGE_H}`}
          className="pointer-events-none absolute inset-0"
          style={{ zIndex: 120 }}
        >
          {specialists.map((agent) => {
            const placement = placements.get(agent.name);
            if (!placement) return null;
            const task = taskByAgent.get(agent.name) ?? null;
            const status = task?.status ?? 'queued';
            const accentHex = getAgentAccentHex(agent);
            const { cpx, cpy } = getControlPoint(HUB_POS.x, HUB_POS.y + 18, placement.x, placement.y + 12);
            const d = `M ${HUB_POS.x} ${HUB_POS.y + 18} Q ${cpx} ${cpy} ${placement.x} ${placement.y + 12}`;

            const strokeColor =
              status === 'blocked'
                ? '#F59E0B'
                : status === 'verifying'
                  ? '#38BDF8'
                  : status === 'done'
                    ? '#22C55E'
                    : accentHex;

            const isActive = status === 'briefing' || status === 'working' || status === 'returning' || status === 'verifying';
            const opacity =
              status === 'blocked'
                ? 0.9
                : isActive
                  ? 0.78
                  : status === 'done'
                    ? 0.35
                    : 0.22;

            return (
              <g key={agent.name}>
                {/* Subtle soft glow underline for active/blocked paths */}
                {(isActive || status === 'blocked') && (
                  <path
                    d={d}
                    fill="none"
                    stroke={strokeColor}
                    strokeWidth={status === 'blocked' ? 8 : 6}
                    strokeLinecap="round"
                    opacity={0.18}
                  />
                )}
                <path
                  d={d}
                  fill="none"
                  stroke={strokeColor}
                  strokeWidth={status === 'blocked' ? 3 : isActive ? 2.5 : 1.75}
                  strokeDasharray={isActive || status === 'blocked' ? '10 8' : '6 10'}
                  strokeLinecap="round"
                  opacity={opacity}
                  className={isActive || status === 'blocked' ? 'animate-tether-flow' : undefined}
                />
              </g>
            );
          })}
        </svg>

        {/* Depth-sorted Hub + Specialist Sectors */}
        {sortedItems.map((item) => {
          if (item.kind === 'hub') {
            return (
              <div
                key="hub-chief-of-staff"
                className="pointer-events-auto absolute -translate-x-1/2 -translate-y-1/2"
                style={{ left: HUB_POS.x, top: HUB_POS.y, width: 288, zIndex: HUB_POS.y }}
              >
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onResetSelection();
                  }}
                  aria-label="Chief of Staff Central Lander"
                  className="group relative flex w-full flex-col items-center focus-visible:outline-none"
                >
                  {/* Purple ground aura */}
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute bottom-4 h-24 w-64 rounded-full blur-2xl"
                    style={{ backgroundColor: 'rgba(168, 85, 247, 0.34)' }}
                  />
                  {/* Soft contact shadow */}
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute bottom-3 h-14 w-60 rounded-full bg-black/45 blur-md"
                  />
                  <img
                    src={CHIEF_OF_STAFF_RENDER.cutoutUrl}
                    alt={CHIEF_OF_STAFF_RENDER.alt}
                    draggable={false}
                    className="relative z-10 w-full drop-shadow-[0_18px_22px_rgba(0,0,0,0.52)] transition duration-200 group-hover:-translate-y-1 group-hover:scale-[1.02]"
                  />
                  {/* Hub pill placed cleanly BELOW the ramp lip so it never overlaps the purple dome */}
                  <span className="relative z-20 -mt-2 inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-purple-400/55 bg-[#121822]/92 px-3 py-1 text-[11px] font-semibold tracking-wide text-purple-100 shadow-lg backdrop-blur-md">
                    <span className="h-2 w-2 rounded-full bg-purple-400 shadow-[0_0_8px_rgba(168,85,247,0.9)]" />
                    CHIEF OF STAFF · {snapshot.session.phase.toUpperCase()}
                  </span>
                </button>
              </div>
            );
          }

          const { agent, placement } = item;
          const task = taskByAgent.get(agent.name) ?? null;
          const status = task?.status ?? null;
          const statusStyle = status ? STATUS_STYLES[status] : null;
          const accentHex = getAgentAccentHex(agent);
          const renderAsset = getAgentRender(agent.name);
          const hasCutout = hasCustomAgentCutout(agent.name);
          const isSelected = Boolean(task && task.id === selectedTaskId);
          const isBlocked = status === 'blocked';
          const isVerifying = status === 'verifying';
          const isWorking = status === 'working';
          const isDone = status === 'done';
          const isPartial = status === 'partial';

          const glowHex =
            isBlocked
              ? '#F59E0B'
              : isVerifying
                ? '#38BDF8'
                : isDone
                  ? '#22C55E'
                  : accentHex;

          return (
            <div
              key={agent.name}
              className="pointer-events-auto absolute -translate-x-1/2 -translate-y-1/2"
              style={{
                left: placement.x,
                top: placement.y,
                width: placement.width,
                zIndex: Math.round(placement.y) + (isSelected ? 120 : 0),
              }}
            >
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectSector(agent.name, task?.id ?? null);
                }}
                aria-label={`${shortAgentLabel(agent.name)} sector${task ? `, ${statusStyle?.label}` : ''}`}
                className={`group relative flex w-full flex-col items-center transition duration-200 focus-visible:outline-none ${
                  isSelected ? '-translate-y-1.5 scale-[1.04]' : 'hover:-translate-y-1'
                }`}
              >
                {/* Status-colored ambient ground glow */}
                <span
                  aria-hidden="true"
                  className={`pointer-events-none absolute bottom-5 h-20 w-[86%] rounded-full blur-2xl ${
                    isWorking && !reducedMotion ? 'animate-pulse' : ''
                  }`}
                  style={{
                    backgroundColor: glowHex,
                    opacity: isSelected ? 0.56 : isBlocked ? 0.52 : isWorking ? 0.42 : 0.24,
                  }}
                />

                {/* Soft drop-shadow base */}
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute bottom-4 h-12 w-[78%] rounded-full bg-black/45 blur-md"
                />

                {/* Verifying animated dashed cyan scan ring ellipse */}
                {isVerifying && (
                  <span
                    aria-hidden="true"
                    className={`pointer-events-none absolute bottom-2 h-24 w-[96%] rounded-full border-2 border-dashed border-sky-400/90 shadow-[0_0_16px_rgba(56,189,248,0.55)] ${
                      reducedMotion ? '' : 'animate-pulse'
                    }`}
                  />
                )}

                {/* Partial dashed amber ring */}
                {isPartial && (
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute bottom-2 h-24 w-[94%] rounded-full border-2 border-dashed border-yellow-400/80"
                  />
                )}

                {/* Pulsing amber QUESTIONS beacon pillar when blocked */}
                {isBlocked && (
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute -top-24 left-1/2 z-30 flex -translate-x-1/2 flex-col items-center"
                  >
                    <span className="animate-beacon whitespace-nowrap rounded-full border border-amber-200/90 bg-amber-500 px-3 py-1 text-[11px] font-bold tracking-wider text-slate-950 shadow-[0_0_24px_rgba(245,158,11,0.85)]">
                      ? QUESTIONS
                    </span>
                    <span
                      className="mt-1 h-28 w-14 rounded-t-full blur-sm"
                      style={{
                        background:
                          'linear-gradient(180deg, rgba(245, 158, 11, 0.85) 0%, rgba(245, 158, 11, 0.14) 100%)',
                      }}
                    />
                  </div>
                )}

                {/* Selected highlight halo */}
                {isSelected && (
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute bottom-2 h-24 w-[98%] rounded-full border-2 shadow-[0_0_20px_rgba(255,255,255,0.35)]"
                    style={{ borderColor: '#f8fafc' }}
                  />
                )}

                {/* Actual Nano Banana transparent PNG cutout (or sleek glass-hex fallback for custom agents) */}
                {hasCutout ? (
                  <img
                    src={renderAsset.cutoutUrl}
                    alt={renderAsset.alt}
                    draggable={false}
                    className="relative z-10 w-full drop-shadow-[0_14px_18px_rgba(0,0,0,0.48)] transition duration-200 group-hover:drop-shadow-[0_20px_24px_rgba(0,0,0,0.58)]"
                  />
                ) : (
                  <div
                    className="relative z-10 flex h-28 w-36 flex-col items-center justify-center rounded-2xl border border-white/20 bg-[#121822]/85 p-3 text-center shadow-glass backdrop-blur-md"
                    style={{ boxShadow: `0 0 24px ${accentHex}40` }}
                  >
                    <span
                      className="mb-1.5 h-8 w-8 rounded-lg"
                      style={{ backgroundColor: accentHex }}
                    />
                    <span className="text-[11px] font-semibold text-white">
                      {shortAgentLabel(agent.name)}
                    </span>
                    <span className="text-[9px] uppercase tracking-wider text-slate-400">
                      Custom Sector
                    </span>
                  </div>
                )}

                {/* Crisp non-overlapping label pill on the front-bottom lip */}
                <span
                  className={`relative z-20 -mt-1 inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[11px] font-medium shadow-lg backdrop-blur-md transition ${
                    isSelected
                      ? 'border-white/70 bg-[#121822]/96 text-white'
                      : 'border-white/15 bg-[#0e141f]/88 text-slate-100 group-hover:border-white/35'
                  }`}
                >
                  <span
                    className={`h-2 w-2 shrink-0 rounded-full ${isWorking && !reducedMotion ? 'animate-pulse' : ''}`}
                    style={{ backgroundColor: statusStyle?.dotHex ?? accentHex }}
                  />
                  <span>{shortAgentLabel(agent.name)}</span>
                  {task && isDone && (
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" aria-label="Done" />
                  )}
                  {task && task.round > 0 && (
                    <span className="rounded bg-orange-500/25 px-1 font-mono text-[9px] font-semibold text-orange-200">
                      r{task.round}
                    </span>
                  )}
                </span>
              </button>
            </div>
          );
        })}

        {/* Animated Nano Banana Worker Bot Cutout Sprites */}
        {botSprites.map((bot) => (
          <div
            key={`bot-${bot.agent.name}`}
            className="pointer-events-auto absolute -translate-x-1/2 -translate-y-full"
            style={{
              left: bot.x,
              top: bot.y,
              width: 44,
              zIndex: Math.round(bot.y) + 260,
            }}
          >
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onSelectSector(bot.agent.name, bot.task.id);
              }}
              aria-label={`${shortAgentLabel(bot.agent.name)} worker bot`}
              className="relative flex w-full flex-col items-center focus-visible:outline-none"
            >
              {/* Tiny amber ? indicator when blocked */}
              {bot.showQuestion && (
                <span className="animate-beacon absolute -top-6 rounded-full bg-amber-400 px-1.5 py-0.5 text-[9px] font-extrabold text-slate-950 shadow">
                  ?
                </span>
              )}

              {/* Grounded elliptical contact shadow */}
              <span
                aria-hidden="true"
                className="pointer-events-none absolute -bottom-1 h-2.5 w-8 rounded-full bg-black/50 blur-[2px]"
              />

              <div className={bot.stateClass}>
                <img
                  src={BOT_RENDER.cutoutUrl}
                  alt={BOT_RENDER.alt}
                  draggable={false}
                  className="relative z-10 w-11 drop-shadow-[0_6px_8px_rgba(0,0,0,0.45)]"
                  style={{
                    transform: bot.flipX ? 'scaleX(-1)' : undefined,
                  }}
                />
                {bot.showChip && (
                  <span
                    aria-hidden="true"
                    className={`pointer-events-none absolute bottom-5 z-20 h-3 w-3.5 rounded-[3px] border shadow ${
                      bot.showChip === 'emerald'
                        ? 'border-emerald-200 bg-emerald-400/90 shadow-[0_0_10px_rgba(16,185,129,0.9)]'
                        : 'border-cyan-100 bg-sky-400/90 shadow-[0_0_10px_rgba(56,189,248,0.9)]'
                    }`}
                    style={{
                      left: bot.flipX ? 2 : undefined,
                      right: bot.flipX ? undefined : 2,
                    }}
                  />
                )}
              </div>
            </button>
          </div>
        ))}
      </div>

      {/* Compact Zoom / Fit Controls positioned cleanly left of the right sidebar */}
      <div
        className="pointer-events-auto fixed bottom-4 z-20 flex items-center gap-1 rounded-xl border border-white/12 bg-[#121822]/80 p-1 shadow-glass backdrop-blur-md max-md:right-4"
        style={{ right: viewport.w >= 768 ? 368 : 16 }}
        role="group"
        aria-label="Diorama zoom controls"
      >
        <button
          type="button"
          onClick={() => zoomBy(0.84)}
          aria-label="Zoom out diorama"
          className="rounded-lg p-1.5 text-slate-200 transition hover:bg-white/10 hover:text-white"
        >
          <Minus className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={resetZoom}
          aria-label="Reset diorama zoom"
          className="inline-flex items-center gap-1 rounded-lg px-2 py-1 font-mono text-[10px] font-medium text-slate-200 transition hover:bg-white/10 hover:text-white"
        >
          <Maximize2 className="h-3 w-3 text-slate-400" />
          {Math.round(camera.zoom * 100)}%
        </button>
        <button
          type="button"
          onClick={() => zoomBy(1.18)}
          aria-label="Zoom in diorama"
          className="rounded-lg p-1.5 text-slate-200 transition hover:bg-white/10 hover:text-white"
        >
          <Plus className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
