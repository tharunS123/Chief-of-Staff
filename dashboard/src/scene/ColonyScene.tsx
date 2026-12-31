import { useEffect, useMemo, useRef, useState } from 'react';
import { Canvas } from '@react-three/fiber';
import * as THREE from 'three';
import { BOT_RENDER, CHIEF_OF_STAFF_RENDER, getAgentRender } from '../lib/renders';
import { AgentBot } from './AgentBot';
import { CameraRig, HYBRID_OVERVIEW_POSITION, OVERVIEW_POSITION } from './CameraRig';
import { CanvasErrorBoundary, WebGLContextLostOverlay } from './CanvasErrorBoundary';
import {
  DustMotes3D,
  HybridBotBillboard,
  HybridHubBillboard,
  HybridSectorBillboard,
  useContactShadowTexture,
  useCutoutTextures,
} from './DioramaBillboard';
import { getSectorWorldPosition } from './hexMath';
import { HubLander } from './HubLander';
import { SectorModule } from './SectorModule';
import { Terrain } from './Terrain';
import { createColonyTextureSet } from './textures';
import type { MissionControlSnapshot, TaskNode } from '../types/mission';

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
}

function HybridWorldContents({
  snapshot,
  specialists,
  taskByAgent,
  selectedTaskId,
  reducedMotion,
  isLoading,
  onSelectSector,
  onResetSelection,
}: {
  snapshot: MissionControlSnapshot;
  specialists: MissionControlSnapshot['agents'];
  taskByAgent: Map<string, TaskNode>;
  selectedTaskId: string | null;
  reducedMotion: boolean;
  isLoading: boolean;
  onSelectSector: (agentName: string, taskId: string | null) => void;
  onResetSelection: () => void;
}) {
  const cutoutTextures = useCutoutTextures();
  const shadowTexture = useContactShadowTexture();

  const hubTexture = cutoutTextures.get(CHIEF_OF_STAFF_RENDER.cutoutUrl) ?? null;
  const botTexture = cutoutTextures.get(BOT_RENDER.cutoutUrl) ?? null;

  return (
    <>
      <DustMotes3D reducedMotion={reducedMotion} />

      <HybridHubBillboard
        phase={snapshot.session.phase}
        texture={hubTexture}
        shadowTexture={shadowTexture}
        reducedMotion={reducedMotion}
        isLoading={isLoading}
        onSelect={onResetSelection}
      />

      {specialists.map((agent) => {
        const agentTask = taskByAgent.get(agent.name) ?? null;
        const isSelected = Boolean(agentTask && agentTask.id === selectedTaskId);
        const renderAsset = getAgentRender(agent.name);
        const sectorTex = cutoutTextures.get(renderAsset.cutoutUrl) ?? null;
        return (
          <group key={agent.name}>
            <HybridSectorBillboard
              agent={agent}
              task={agentTask}
              texture={sectorTex}
              shadowTexture={shadowTexture}
              isSelected={isSelected}
              reducedMotion={reducedMotion}
              onSelect={onSelectSector}
            />
            <HybridBotBillboard
              agent={agent}
              task={agentTask}
              texture={botTexture}
              shadowTexture={shadowTexture}
              isSelected={isSelected}
              reducedMotion={reducedMotion}
              onSelect={onSelectSector}
            />
          </group>
        );
      })}
    </>
  );
}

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
}: ColonySceneProps) {
  const [contextLost, setContextLost] = useState(false);
  const [canvasKey, setCanvasKey] = useState(0);
  const cleanupContextListenersRef = useRef<(() => void) | null>(null);
  const isHybrid = renderStyle === 'hybrid';

  // Memoized procedural PBR textures disposed cleanly on unmount.
  const textures = useMemo(() => createColonyTextureSet(), []);
  useEffect(() => {
    return () => {
      textures.dispose();
    };
  }, [textures]);

  useEffect(() => {
    return () => {
      cleanupContextListenersRef.current?.();
      cleanupContextListenersRef.current = null;
    };
  }, [canvasKey]);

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

  const selectedTask = useMemo(
    () => snapshot.tasks.find((t) => t.id === selectedTaskId) ?? null,
    [snapshot.tasks, selectedTaskId],
  );

  const focusWorldPos = useMemo<[number, number, number] | null>(() => {
    if (!selectedTask) return null;
    const agent = snapshot.agents.find((a) => a.name === selectedTask.agentName);
    if (!agent || agent.isHub) return null;
    return getSectorWorldPosition(agent.sectorIndex);
  }, [selectedTask, snapshot.agents]);

  if (contextLost) {
    return (
      <WebGLContextLostOverlay
        onReload={() => {
          setContextLost(false);
          setCanvasKey((k) => k + 1);
        }}
      />
    );
  }

  const initialCameraPos = isHybrid ? HYBRID_OVERVIEW_POSITION : OVERVIEW_POSITION;

  return (
    <CanvasErrorBoundary fallbackHeader={fallbackHeader}>
      <div
        className="h-full w-full"
        aria-label={
          isHybrid
            ? 'Interactive Hybrid HD-2D Chief of Staff colony map'
            : 'Interactive 3D Chief of Staff colony map'
        }
      >
        <Canvas
          key={canvasKey}
          shadows="percentage"
          dpr={[1, 2]}
          camera={{ position: [...initialCameraPos], fov: 42, near: 0.1, far: 140 }}
          gl={{
            toneMapping: THREE.ACESFilmicToneMapping,
            toneMappingExposure: 1.06,
          }}
          onCreated={({ gl }) => {
            gl.shadowMap.enabled = true;
            gl.shadowMap.type = THREE.PCFSoftShadowMap;
            cleanupContextListenersRef.current?.();
            const canvas = gl.domElement;
            const handleLost = (event: Event) => {
              event.preventDefault();
              setContextLost(true);
            };
            const handleRestored = () => {
              setContextLost(false);
            };
            canvas.addEventListener('webglcontextlost', handleLost, false);
            canvas.addEventListener('webglcontextrestored', handleRestored, false);
            cleanupContextListenersRef.current = () => {
              canvas.removeEventListener('webglcontextlost', handleLost, false);
              canvas.removeEventListener('webglcontextrestored', handleRestored, false);
            };
          }}
        >
          {/* Warm dusk atmosphere haze matching Nano Banana + Bot Crossing aesthetic */}
          <color attach="background" args={['#1e293b']} />
          <fog attach="fog" args={['#c88b5b', 24, 62]} />

          {/* Boosted warm golden-hour key + cool fill lighting */}
          <ambientLight intensity={0.72} color="#fff1e2" />
          <hemisphereLight args={['#b8d0eb', '#a6633a', 1.25]} />
          <directionalLight
            position={[14, 18, 12]}
            intensity={2.05}
            color="#ffe5c4"
            castShadow
            shadow-mapSize-width={2048}
            shadow-mapSize-height={2048}
            shadow-camera-left={-16}
            shadow-camera-right={16}
            shadow-camera-top={16}
            shadow-camera-bottom={-16}
            shadow-camera-near={2}
            shadow-camera-far={48}
            shadow-bias={-0.0004}
          />
          <directionalLight position={[-13, 9, -11]} intensity={0.95} color="#93c5fd" />
          <directionalLight position={[10, 6, -14]} intensity={0.52} color="#fbbf24" />

          {/* Organic Mars terrain + sky dome + flush craters */}
          <Terrain ochreTexture={textures.ochreTerrain} onTerrainClick={onResetSelection} />

          {isHybrid ? (
            <HybridWorldContents
              snapshot={snapshot}
              specialists={specialists}
              taskByAgent={taskByAgent}
              selectedTaskId={selectedTaskId}
              reducedMotion={reducedMotion}
              isLoading={isLoading}
              onSelectSector={onSelectSector}
              onResetSelection={onResetSelection}
            />
          ) : (
            <>
              <HubLander
                phase={snapshot.session.phase}
                reducedMotion={reducedMotion}
                isLoading={isLoading}
                textures={textures}
                onSelect={onResetSelection}
              />

              {specialists.map((agent) => {
                const agentTask = taskByAgent.get(agent.name) ?? null;
                const isSelected = Boolean(agentTask && agentTask.id === selectedTaskId);
                return (
                  <group key={agent.name}>
                    <SectorModule
                      agent={agent}
                      task={agentTask}
                      isSelected={isSelected}
                      reducedMotion={reducedMotion}
                      textures={textures}
                      onSelect={onSelectSector}
                    />
                    <AgentBot
                      agent={agent}
                      task={agentTask}
                      isSelected={isSelected}
                      reducedMotion={reducedMotion}
                      onSelect={onSelectSector}
                    />
                  </group>
                );
              })}
            </>
          )}

          <CameraRig
            focusWorldPos={focusWorldPos}
            focusNonce={focusNonce}
            reducedMotion={reducedMotion}
            isHybrid={isHybrid}
          />
        </Canvas>
      </div>
    </CanvasErrorBoundary>
  );
}
