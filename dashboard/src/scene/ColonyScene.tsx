import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Loader2 } from 'lucide-react';
import * as THREE from 'three';
import { AgentBot } from './AgentBot';
import { getSectorArt, HUB_ART, POD_EXTENT } from './artMetrics';
import { CameraRig } from './CameraRig';
import { CanvasErrorBoundary, WebGLContextLostOverlay } from './CanvasErrorBoundary';
import {
  ART_LABEL_LAYOUT,
  ColonyLabels,
  createLabelRegistry,
  LabelProjector,
  type LabelLayout,
} from './ColonyLabels';
import { useColonyModel, type ColonySector } from './colonyModel';
import {
  DustMotes3D,
  HybridBotBillboard,
  HybridHubBillboard,
  HybridSectorBillboard,
  SceneDriver,
  SectorPath,
} from './DioramaBillboard';
import { DUSK_BACKDROP } from './duskBackdrop';
import { EagerResizeObserver } from './eagerResizeObserver';
import { CAMERA_FOV_DEG, getFreeRect, type FramedItem } from './framing';
import { HubLander } from './HubLander';
import {
  getColonyShape,
  HUB_BASE_WIDTH,
  HUB_POINT,
  SECTOR_BASE_WIDTH,
  type GroundPoint,
} from './placement';
import { SectorModule } from './SectorModule';
import { Terrain } from './Terrain';
import { createColonyTextureSet } from './textures';
import { useCutoutTextures, type CutoutTextures } from './useCutoutTextures';
import { useElementSize, useViewInsets } from './useViewport';
import type { ViewInsets } from './viewInsets';
import type { MissionControlSnapshot } from '../types/mission';

export type ColonyRenderStyle = 'hybrid' | 'mesh';

interface ColonySceneProps {
  snapshot: MissionControlSnapshot;
  selectedTaskId: string | null;
  focusNonce: number;
  reducedMotion: boolean;
  isLoading: boolean;
  renderStyle?: ColonyRenderStyle;
  onSelectSector: (agentName: string, taskId: string | null) => void;
  onResetSelection: () => void;
  fallbackHeader?: React.ReactNode;
  /** HUD coverage in CSS px; defaults to the HUD's resting layout for the current width. */
  viewInsets?: ViewInsets;
}

interface WorldProps {
  sectors: ReadonlyArray<ColonySector>;
  selectedTaskId: string | null;
  reducedMotion: boolean;
  isLoading: boolean;
  onSelectSector: (agentName: string, taskId: string | null) => void;
  onResetSelection: () => void;
  onReady: () => void;
}

/** Tells the page the first full frame is up. */
function ReadySignal({ ready, onReady }: { ready: boolean; onReady: () => void }) {
  const sent = useRef(false);
  useFrame(() => {
    if (!ready || sent.current) return;
    sent.current = true;
    onReady();
  });
  return null;
}

/** The rendered artwork standing in a real 3D landscape. Placeholders hold each place until it loads. */
function ArtWorld({
  textures,
  sectors,
  selectedTaskId,
  reducedMotion,
  isLoading,
  onSelectSector,
  onResetSelection,
  onReady,
}: WorldProps & { textures: CutoutTextures }) {
  return (
    <>
      <ReadySignal ready={textures.settled} onReady={onReady} />
      <DustMotes3D />
      <HybridHubBillboard
        textures={textures}
        isLoading={isLoading}
        reducedMotion={reducedMotion}
        onSelect={onResetSelection}
      />
      {sectors.map((sector, index) => (
        <group key={sector.agent.name}>
          <SectorPath sector={sector} />
          <HybridSectorBillboard
            sector={sector}
            textures={textures}
            isSelected={sector.task !== null && sector.task.id === selectedTaskId}
            reducedMotion={reducedMotion}
            onSelect={onSelectSector}
          />
          {sector.task && (
            <HybridBotBillboard
              sector={sector}
              status={sector.task.status}
              phase={index * 1.37}
              textures={textures}
              reducedMotion={reducedMotion}
              onSelect={onSelectSector}
            />
          )}
        </group>
      ))}
    </>
  );
}

/** Plain modelled shapes, lit and tone-mapped the usual way. */
function MeshWorld({
  sectors,
  selectedTaskId,
  reducedMotion,
  isLoading,
  onSelectSector,
  onResetSelection,
  onReady,
}: WorldProps) {
  const textures = useMemo(() => createColonyTextureSet(), []);
  useEffect(() => () => textures.dispose(), [textures]);
  return (
    <>
      <ReadySignal ready onReady={onReady} />
      <ambientLight intensity={0.72} color="#fff1e2" />
      <hemisphereLight args={['#b8d0eb', '#a6633a', 1.25]} />
      <directionalLight
        position={[-14, 18, 12]}
        intensity={2.05}
        color="#ffe5c4"
        castShadow
        shadow-mapSize-width={2048}
        shadow-mapSize-height={2048}
        shadow-camera-left={-18}
        shadow-camera-right={18}
        shadow-camera-top={18}
        shadow-camera-bottom={-18}
        shadow-camera-near={2}
        shadow-camera-far={56}
        shadow-bias={-0.0004}
      />
      <directionalLight position={[13, 9, -11]} intensity={0.95} color="#93c5fd" />
      <mesh rotation-x={-Math.PI / 2} position-y={0.015} receiveShadow raycast={() => null}>
        <planeGeometry args={[44, 44]} />
        <shadowMaterial color="#210e06" opacity={0.42} />
      </mesh>
      <HubLander reducedMotion={reducedMotion} isLoading={isLoading} textures={textures} onSelect={onResetSelection} />
      {sectors.map((sector, index) => {
        const isSelected = sector.task !== null && sector.task.id === selectedTaskId;
        return (
          <group key={sector.agent.name}>
            <SectorModule
              agent={sector.agent}
              place={sector.place}
              task={sector.task}
              isSelected={isSelected}
              reducedMotion={reducedMotion}
              textures={textures}
              onSelect={onSelectSector}
            />
            {sector.task && (
              <AgentBot
                agent={sector.agent}
                place={sector.place}
                phase={index}
                task={sector.task}
                isSelected={isSelected}
                reducedMotion={reducedMotion}
                onSelect={onSelectSector}
              />
            )}
          </group>
        );
      })}
    </>
  );
}

/** Reports a lost WebGL context. Lives inside the canvas so it lets go before the canvas does. */
function ContextWatcher({ onLost }: { onLost: () => void }) {
  const canvas = useThree((state) => state.gl.domElement);
  useEffect(() => {
    const handleLost = (event: Event) => {
      event.preventDefault();
      onLost();
    };
    canvas.addEventListener('webglcontextlost', handleLost);
    return () => canvas.removeEventListener('webglcontextlost', handleLost);
  }, [canvas, onLost]);
  return null;
}

/** Measure at once and without delay, so the renderer starts even while the page is hidden. */
const CANVAS_RESIZE = { scroll: false, debounce: 0, polyfill: EagerResizeObserver };

const HUB_FRAME: FramedItem = {
  ...HUB_POINT,
  halfWidth: HUB_BASE_WIDTH / 2,
  up: HUB_ART.up,
  down: HUB_ART.down,
};

function toFramedItem([agentName, place]: readonly [string, GroundPoint]): FramedItem {
  const extent = getSectorArt(agentName) ?? POD_EXTENT;
  return { ...place, halfWidth: SECTOR_BASE_WIDTH * 0.6, up: extent.up, down: extent.down };
}

const MESH_LABEL_LAYOUT: LabelLayout = { hub: 2.75, sector: -1.42, getBeacon: () => 2.9 };

export function ColonyScene({
  snapshot,
  selectedTaskId,
  focusNonce,
  reducedMotion,
  isLoading,
  renderStyle = 'hybrid',
  onSelectSector,
  onResetSelection,
  fallbackHeader,
  viewInsets,
}: ColonySceneProps) {
  const [contextLost, setContextLost] = useState(false);
  const [canvasKey, setCanvasKey] = useState(0);
  const frameRef = useRef<HTMLDivElement>(null);
  const isArt = renderStyle === 'hybrid';
  const cutouts = useCutoutTextures(isArt);

  // The lost-context screen replaces the frame, so recovery brings a new element to measure.
  const viewport = useElementSize(frameRef, contextLost);
  const insets = useViewInsets(viewport.width, viewInsets);
  const free = getFreeRect(viewport, insets);
  const shape = getColonyShape(free.width, free.height);
  const { sectors, placements, selectedAgentName } = useColonyModel(snapshot, selectedTaskId, shape);
  const items = useMemo(() => [HUB_FRAME, ...Array.from(placements, toFramedItem)], [placements]);

  // Each canvas (first load, switch of style, recovery) announces its own first frame.
  const canvasId = `${renderStyle}-${canvasKey}`;
  const [readyId, setReadyId] = useState<string | null>(null);
  const handleReady = useCallback(() => setReadyId(canvasId), [canvasId]);
  const handleLost = useCallback(() => setContextLost(true), []);
  const registry = useMemo(() => createLabelRegistry(), []);

  const world: WorldProps = {
    sectors,
    selectedTaskId,
    reducedMotion,
    isLoading,
    onSelectSector,
    onResetSelection,
    onReady: handleReady,
  };

  if (contextLost) {
    return (
      <WebGLContextLostOverlay
        onReload={() => {
          setContextLost(false);
          setCanvasKey((key) => key + 1);
        }}
      />
    );
  }

  return (
    <CanvasErrorBoundary fallbackHeader={fallbackHeader}>
      <div
        ref={frameRef}
        role="region"
        aria-label={isArt ? 'Interactive 3D Chief of Staff colony' : 'Interactive colony in plain 3D shapes'}
        // `isolate` keeps every label and beacon in here below the HUD, whatever its z-index.
        className="relative isolate z-0 h-full w-full overflow-hidden"
        style={{ background: DUSK_BACKDROP }}
        onWheel={(event) => {
          // Labels sit over the canvas; let scrolling on one zoom the scene like anywhere else.
          const label = (event.target as Element).closest('button');
          const canvas = label && frameRef.current?.querySelector('canvas');
          if (canvas) canvas.dispatchEvent(new WheelEvent('wheel', event.nativeEvent));
        }}
      >
        <Canvas
          key={canvasId}
          shadows={!isArt}
          dpr={[1, 2]}
          resize={CANVAS_RESIZE}
          camera={{ fov: CAMERA_FOV_DEG, near: 1, far: 600 }}
          gl={{ toneMapping: isArt ? THREE.NoToneMapping : THREE.ACESFilmicToneMapping }}
          onPointerMissed={(event) => {
            if (event.type === 'click') onResetSelection();
          }}
        >
          <ContextWatcher onLost={handleLost} />
          <CameraRig
            items={items}
            placements={placements}
            insets={insets}
            focusNonce={focusNonce}
            focusAgentName={selectedAgentName}
            reducedMotion={reducedMotion}
            limits={isArt ? 'art' : 'mesh'}
          />
          <SceneDriver reducedMotion={reducedMotion} />
          <Terrain sites={items} />
          {isArt ? <ArtWorld {...world} textures={cutouts} /> : <MeshWorld {...world} />}
          <LabelProjector registry={registry} />
        </Canvas>

        <ColonyLabels
          registry={registry}
          sectors={sectors}
          phase={snapshot.session.phase}
          layout={isArt ? ART_LABEL_LAYOUT[shape] : MESH_LABEL_LAYOUT}
          selectedTaskId={selectedTaskId}
          stacked={viewport.width < 768}
          onSelectSector={onSelectSector}
          onSelectHub={onResetSelection}
        />

        {readyId !== canvasId && (
          <div
            role="status"
            className="pointer-events-none absolute z-[2] inline-flex -translate-x-1/2 -translate-y-1/2 items-center gap-2 rounded-full border border-white/15 bg-[#0e141f]/90 px-3.5 py-2 text-xs font-medium text-slate-100 shadow-lg"
            style={{ left: free.left + free.width / 2, top: free.top + free.height / 2 }}
          >
            <Loader2 aria-hidden="true" className="h-3.5 w-3.5 animate-spin text-orange-300" />
            Loading colony…
          </div>
        )}
      </div>
    </CanvasErrorBoundary>
  );
}
