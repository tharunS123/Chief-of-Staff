import { useEffect, useMemo, useRef, useState } from 'react';
import { Html } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { getAgentAccentHex, shortAgentLabel, STATUS_STYLES } from '../lib/palette';
import {
  ALL_RENDERS,
  BOT_RENDER,
  CHIEF_OF_STAFF_RENDER,
  getAgentRender,
  hasCustomAgentCutout,
} from '../lib/renders';
import { HEX_RADIUS, getSectorWorldPosition, sampleArcPoint } from './hexMath';
import type { AgentSpec, TaskNode, WorkflowPhase } from '../types/mission';

/**
 * Natural aspect ratios (width / height) of the verified transparent PNG cutouts
 * in `dashboard/public/renders/cutouts/` so billboard planes never stretch.
 */
export const CUTOUT_ASPECT_RATIOS: Readonly<Record<string, number>> = {
  '/renders/cutouts/chief-of-staff-lander.png': 800 / 697,
  '/renders/cutouts/agent-bot.png': 311 / 512,
  '/renders/cutouts/ux-designer.png': 800 / 653,
  '/renders/cutouts/design-systems.png': 800 / 569,
  '/renders/cutouts/systems-architect.png': 800 / 686,
  '/renders/cutouts/data-architect.png': 800 / 707,
  '/renders/cutouts/frontend-developer.png': 800 / 644,
  '/renders/cutouts/swift-macos-engineer.png': 794 / 766,
  '/renders/cutouts/voice-ai-engineer.png': 778 / 752,
  '/renders/cutouts/privacy-engineer.png': 800 / 679,
};

export function getCutoutAspectRatio(cutoutUrl: string): number {
  return CUTOUT_ASPECT_RATIOS[cutoutUrl] ?? 1.15;
}

export function getAllCutoutUrls(): string[] {
  return ALL_RENDERS.map((r) => r.cutoutUrl);
}

/**
 * Loads all 10 transparent PNG cutouts once via THREE.TextureLoader,
 * configures crisp SRGB filtering, and disposes every texture on unmount.
 */
export function useCutoutTextures(): ReadonlyMap<string, THREE.Texture> {
  const [textures, setTextures] = useState<ReadonlyMap<string, THREE.Texture>>(() => new Map());

  useEffect(() => {
    let active = true;
    const loader = new THREE.TextureLoader();
    const loaded = new Map<string, THREE.Texture>();
    const urls = getAllCutoutUrls();

    const finishOne = (url: string, tex: THREE.Texture) => {
      if (!active) {
        tex.dispose();
        return;
      }
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.minFilter = THREE.LinearMipmapLinearFilter;
      tex.magFilter = THREE.LinearFilter;
      tex.anisotropy = 4;
      tex.generateMipmaps = true;
      tex.needsUpdate = true;
      loaded.set(url, tex);
      setTextures(new Map(loaded));
    };

    for (const url of urls) {
      loader.load(
        url,
        (tex) => finishOne(url, tex),
        undefined,
        () => {
          // Non-fatal fallback: custom glass pod or silhouette placeholder renders cleanly.
        },
      );
    }

    return () => {
      active = false;
      for (const tex of loaded.values()) {
        tex.dispose();
      }
      loaded.clear();
    };
  }, []);

  return textures;
}

/**
 * Reusable soft radial contact shadow disc texture (zero harsh edges).
 */
export function useContactShadowTexture(): THREE.CanvasTexture {
  const tex = useMemo(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, 128, 128);
      const grad = ctx.createRadialGradient(64, 64, 6, 64, 64, 62);
      grad.addColorStop(0, 'rgba(18, 8, 2, 0.58)');
      grad.addColorStop(0.55, 'rgba(28, 12, 4, 0.30)');
      grad.addColorStop(1, 'rgba(28, 12, 4, 0.0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(64, 64, 62, 0, Math.PI * 2);
      ctx.fill();
    }
    const canvasTex = new THREE.CanvasTexture(canvas);
    canvasTex.colorSpace = THREE.SRGBColorSpace;
    canvasTex.needsUpdate = true;
    return canvasTex;
  }, []);

  useEffect(() => {
    return () => {
      tex.dispose();
    };
  }, [tex]);

  return tex;
}

/**
 * Warm drifting 3D Mars dust motes for rich HD-2D parallax depth when orbiting.
 */
export function DustMotes3D({ reducedMotion }: { reducedMotion: boolean }) {
  const pointsRef = useRef<THREE.Points>(null);

  const geometry = useMemo(() => {
    const count = 90;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i += 1) {
      const a = (i * 2.39996) % (Math.PI * 2);
      const r = 2.5 + ((i * 7.3) % 15);
      positions[i * 3] = Math.cos(a) * r;
      positions[i * 3 + 1] = 0.5 + ((i * 1.91) % 5.2);
      positions[i * 3 + 2] = Math.sin(a) * r;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    return geo;
  }, []);

  useEffect(() => {
    return () => {
      geometry.dispose();
    };
  }, [geometry]);

  useFrame((_, delta) => {
    if (reducedMotion || !pointsRef.current) return;
    pointsRef.current.rotation.y += delta * 0.025;
  });

  return (
    <points ref={pointsRef} geometry={geometry}>
      <pointsMaterial
        color="#fde6c4"
        size={0.09}
        transparent
        opacity={0.42}
        depthWrite={false}
        sizeAttenuation
      />
    </points>
  );
}

/**
 * Helper: yaw-only (cylindrical) billboard rotation so standees face the camera
 * horizontally while staying firmly upright on the Y=0 ground plane.
 */
function faceCameraYawOnly(
  obj: THREE.Object3D,
  worldPos: THREE.Vector3,
  camera: THREE.Camera,
): void {
  const dx = camera.position.x - worldPos.x;
  const dz = camera.position.z - worldPos.z;
  obj.rotation.set(0, Math.atan2(dx, dz), 0);
}

interface HybridHubBillboardProps {
  phase: WorkflowPhase;
  texture: THREE.Texture | null;
  shadowTexture: THREE.CanvasTexture;
  reducedMotion: boolean;
  isLoading: boolean;
  onSelect: () => void;
}

export function HybridHubBillboard({
  phase,
  texture,
  shadowTexture,
  reducedMotion,
  isLoading,
  onSelect,
}: HybridHubBillboardProps) {
  const billboardRef = useRef<THREE.Group>(null);
  const pulseRingRef = useRef<THREE.Mesh>(null);
  const worldVec = useMemo(() => new THREE.Vector3(0, 0, 0), []);

  const aspect = getCutoutAspectRatio(CHIEF_OF_STAFF_RENDER.cutoutUrl);
  const planeHeight = 3.25;
  const planeWidth = planeHeight * aspect;

  const rimGeo = useMemo(() => {
    const geo = new THREE.RingGeometry(HEX_RADIUS * 0.88, HEX_RADIUS * 0.99, 6);
    geo.rotateX(-Math.PI / 2);
    geo.rotateY(Math.PI / 6);
    return geo;
  }, []);

  const padGeo = useMemo(() => {
    return new THREE.CylinderGeometry(HEX_RADIUS * 0.92, HEX_RADIUS * 0.96, 0.04, 6);
  }, []);

  useEffect(() => {
    return () => {
      rimGeo.dispose();
      padGeo.dispose();
    };
  }, [rimGeo, padGeo]);

  useFrame((state) => {
    if (billboardRef.current) {
      faceCameraYawOnly(billboardRef.current, worldVec, state.camera);
    }
    if (!reducedMotion && pulseRingRef.current) {
      const mat = pulseRingRef.current.material as THREE.MeshStandardMaterial;
      const base = isLoading ? 1.85 : 1.2;
      const speed = isLoading ? 3.5 : 1.8;
      mat.emissiveIntensity = base + Math.sin(state.clock.elapsedTime * speed) * 0.35;
    }
  });

  return (
    <group
      position={[0, 0, 0]}
      onClick={(e) => {
        e.stopPropagation();
        onSelect();
      }}
    >
      {/* Low, flush 3D docking pad so the cutout hex base never looks double-stacked */}
      <mesh geometry={padGeo} position={[0, 0.02, 0]} receiveShadow>
        <meshStandardMaterial color="#2b3545" roughness={0.85} metalness={0.08} />
      </mesh>

      {/* Soft contact shadow disc */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.042, 0]}>
        <circleGeometry args={[HEX_RADIUS * 0.95, 28]} />
        <meshBasicMaterial map={shadowTexture} transparent depthWrite={false} />
      </mesh>

      {/* Glowing purple 3D hex rim */}
      <mesh ref={pulseRingRef} geometry={rimGeo} position={[0, 0.046, 0]}>
        <meshStandardMaterial
          color="#C084FC"
          emissive="#A855F7"
          emissiveIntensity={1.25}
          roughness={0.22}
        />
      </mesh>

      {/* Upright Y-axis cylindrical billboard of the actual Nano Banana lander cutout */}
      <group ref={billboardRef} position={[0, 0.04, 0]}>
        {texture ? (
          <mesh position={[0, planeHeight / 2 - 0.14, 0]} renderOrder={10}>
            <planeGeometry args={[planeWidth, planeHeight]} />
            <meshBasicMaterial
              map={texture}
              toneMapped={false}
              transparent
              alphaTest={0.08}
              side={THREE.DoubleSide}
            />
          </mesh>
        ) : (
          <mesh position={[0, 1.0, 0]}>
            <sphereGeometry args={[0.9, 18, 16]} />
            <meshBasicMaterial color="#A855F7" transparent opacity={0.45} />
          </mesh>
        )}

        {/* Label positioned cleanly above the dome cutout so it never clips */}
        <Html
          position={[0, planeHeight + 0.25, 0]}
          center
          distanceFactor={17}
          style={{ pointerEvents: 'none', userSelect: 'none' }}
        >
          <div className="whitespace-nowrap rounded-full border border-purple-400/60 bg-[#121822]/92 px-2.5 py-0.5 text-[10px] font-semibold tracking-wide text-purple-100 shadow-lg backdrop-blur-sm">
            <span className="mr-1.5 inline-block h-1.5 w-1.5 rounded-full bg-purple-400 align-middle" />
            CHIEF OF STAFF · {phase.toUpperCase()}
          </div>
        </Html>
      </group>
    </group>
  );
}

interface HybridSectorBillboardProps {
  agent: AgentSpec;
  task: TaskNode | null;
  texture: THREE.Texture | null;
  shadowTexture: THREE.CanvasTexture;
  isSelected: boolean;
  reducedMotion: boolean;
  onSelect: (agentName: string, taskId: string | null) => void;
}

export function HybridSectorBillboard({
  agent,
  task,
  texture,
  shadowTexture,
  isSelected,
  reducedMotion,
  onSelect,
}: HybridSectorBillboardProps) {
  const billboardRef = useRef<THREE.Group>(null);
  const rimMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const beaconRef = useRef<THREE.Mesh>(null);
  const scanRingRef = useRef<THREE.Mesh>(null);
  const worldVec = useMemo(() => new THREE.Vector3(), []);

  const worldPos = useMemo(() => getSectorWorldPosition(agent.sectorIndex), [agent.sectorIndex]);
  const accentHex = getAgentAccentHex(agent);
  const renderAsset = getAgentRender(agent.name);
  const hasCutout = hasCustomAgentCutout(agent.name);
  const aspect = getCutoutAspectRatio(renderAsset.cutoutUrl);
  const planeHeight = 2.65;
  const planeWidth = planeHeight * aspect;

  const status = task?.status ?? null;
  const statusStyle = status ? STATUS_STYLES[status] : null;
  const isBlocked = status === 'blocked';
  const isVerifying = status === 'verifying';
  const isDone = status === 'done';
  const isPartial = status === 'partial';
  const isWorking = status === 'working';

  const rimColor = useMemo(() => {
    if (!status) return accentHex;
    if (isBlocked || isVerifying || isDone || isPartial || status === 'queued') {
      return statusStyle!.rimHex;
    }
    return accentHex;
  }, [status, statusStyle, accentHex, isBlocked, isVerifying, isDone, isPartial]);

  const baseEmissive = statusStyle ? statusStyle.emissiveIntensity : 0.35;

  const padGeo = useMemo(
    () => new THREE.CylinderGeometry(HEX_RADIUS * 0.9, HEX_RADIUS * 0.94, 0.036, 6),
    [],
  );
  const rimGeo = useMemo(() => {
    const geo = new THREE.RingGeometry(HEX_RADIUS * 0.87, HEX_RADIUS * 0.98, 6);
    geo.rotateX(-Math.PI / 2);
    geo.rotateY(Math.PI / 6);
    return geo;
  }, []);

  useEffect(() => {
    return () => {
      padGeo.dispose();
      rimGeo.dispose();
    };
  }, [padGeo, rimGeo]);

  useFrame((state, delta) => {
    const t = state.clock.elapsedTime;
    worldVec.set(worldPos[0], 0, worldPos[2]);

    if (billboardRef.current) {
      faceCameraYawOnly(billboardRef.current, worldVec, state.camera);
    }

    if (rimMatRef.current) {
      if (reducedMotion) {
        rimMatRef.current.emissiveIntensity = isSelected ? baseEmissive + 0.6 : baseEmissive;
      } else if (isBlocked) {
        const blink = 0.5 + 0.5 * Math.sin(t * Math.PI * 4);
        rimMatRef.current.emissiveIntensity = 0.9 + blink * 1.3;
      } else if (isWorking) {
        rimMatRef.current.emissiveIntensity = baseEmissive + Math.sin(t * 2.8) * 0.35;
      } else {
        rimMatRef.current.emissiveIntensity = isSelected ? baseEmissive + 0.55 : baseEmissive;
      }
    }

    if (beaconRef.current && isBlocked) {
      const mat = beaconRef.current.material as THREE.MeshBasicMaterial;
      if (reducedMotion) {
        mat.opacity = 0.34;
      } else {
        const pulse = 0.5 + 0.5 * Math.sin(t * Math.PI * 4);
        mat.opacity = 0.22 + pulse * 0.24;
        beaconRef.current.scale.set(1, 0.92 + pulse * 0.14, 1);
      }
    }

    if (scanRingRef.current && isVerifying && !reducedMotion) {
      scanRingRef.current.rotation.z += delta * 1.6;
    }
  });

  return (
    <group
      position={worldPos}
      onClick={(e) => {
        e.stopPropagation();
        onSelect(agent.name, task?.id ?? null);
      }}
    >
      {/* Low, flush 3D docking pad (prevents double-stacked look under cutout hex base) */}
      <mesh geometry={padGeo} position={[0, 0.018, 0]} receiveShadow>
        <meshStandardMaterial color="#2c3647" roughness={0.86} metalness={0.08} />
      </mesh>

      {/* Soft contact shadow disc */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.039, 0]}>
        <circleGeometry args={[HEX_RADIUS * 0.92, 24]} />
        <meshBasicMaterial map={shadowTexture} transparent depthWrite={false} />
      </mesh>

      {/* Glowing status neon hex rim */}
      <mesh geometry={rimGeo} position={[0, 0.044, 0]}>
        <meshStandardMaterial
          ref={rimMatRef}
          color={rimColor}
          emissive={rimColor}
          emissiveIntensity={baseEmissive}
          roughness={0.22}
        />
      </mesh>

      {/* Crisp selection additive ground ring (keeps PNG cutout vibrant & untinted) */}
      {isSelected && (
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.052, 0]}>
          <ringGeometry args={[HEX_RADIUS * 0.99, HEX_RADIUS * 1.1, 6]} />
          <meshBasicMaterial color="#FFFFFF" transparent opacity={0.82} depthWrite={false} />
        </mesh>
      )}

      {/* Rotating 3D cyan scan ring flush on ground when verifying */}
      {isVerifying && (
        <mesh ref={scanRingRef} position={[0, 0.09, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[HEX_RADIUS * 0.94, 0.045, 8, 36]} />
          <meshBasicMaterial color="#38BDF8" transparent opacity={0.92} />
        </mesh>
      )}

      {/* Solid 3D emerald check ring when done */}
      {isDone && (
        <mesh position={[0, 0.065, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[HEX_RADIUS * 0.88, 0.04, 8, 32]} />
          <meshBasicMaterial color="#22C55E" transparent opacity={0.9} />
        </mesh>
      )}

      {/* Dashed 3D amber ring when partial */}
      {isPartial && (
        <group position={[0, 0.065, 0]}>
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <mesh key={i} rotation={[Math.PI / 2, 0, (i * Math.PI) / 3]}>
              <torusGeometry args={[HEX_RADIUS * 0.9, 0.038, 6, 8, Math.PI / 5]} />
              <meshBasicMaterial color="#EAB308" />
            </mesh>
          ))}
        </group>
      )}

      {/* Pulsing translucent 3D amber QUESTIONS beacon pillar when blocked */}
      {isBlocked && (
        <mesh ref={beaconRef} position={[0, 1.9, 0]} renderOrder={4}>
          <cylinderGeometry args={[0.28, 0.92, 3.6, 18, 1, true]} />
          <meshBasicMaterial
            color="#F59E0B"
            transparent
            opacity={0.34}
            side={THREE.DoubleSide}
            depthWrite={false}
          />
        </mesh>
      )}

      {/* Upright Y-axis cylindrical billboard cutout (or glass-hex custom agent fallback) */}
      <group ref={billboardRef} position={[0, isSelected ? 0.16 : 0.04, 0]}>
        {hasCutout && texture ? (
          <mesh position={[0, planeHeight / 2 - 0.16, 0]} renderOrder={8}>
            <planeGeometry args={[planeWidth, planeHeight]} />
            <meshBasicMaterial
              map={texture}
              toneMapped={false}
              transparent
              alphaTest={0.08}
              side={THREE.DoubleSide}
            />
          </mesh>
        ) : (
          <group position={[0, 0.85, 0]}>
            <mesh>
              <cylinderGeometry args={[0.8, 0.88, 1.0, 6]} />
              <meshStandardMaterial
                color="#1E293B"
                roughness={0.4}
                metalness={0.25}
                transparent
                opacity={0.92}
              />
            </mesh>
            <mesh position={[0, 0.56, 0]}>
              <cylinderGeometry args={[0.56, 0.68, 0.16, 6]} />
              <meshBasicMaterial color={accentHex} />
            </mesh>
          </group>
        )}

        {/* Blocked floating ? pill clearly above the building cutout */}
        {isBlocked && (
          <Html
            position={[0, planeHeight + 0.55, 0]}
            center
            distanceFactor={16}
            style={{ pointerEvents: 'none', userSelect: 'none' }}
          >
            <div className="animate-beacon whitespace-nowrap rounded-full border border-amber-200/90 bg-amber-500 px-2.5 py-0.5 text-[10px] font-bold tracking-wider text-slate-950 shadow-lg">
              ? QUESTIONS
            </div>
          </Html>
        )}

        {/* Crisp sector label cleanly below the front lip so it never obscures the building */}
        <Html
          position={[0, 0.08, 1.25]}
          center
          distanceFactor={17}
          style={{ pointerEvents: 'none', userSelect: 'none' }}
        >
          <div
            className={`whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[10px] font-medium shadow-md backdrop-blur-sm ${
              isSelected
                ? 'border-white/70 bg-[#121822]/96 text-white'
                : 'border-white/15 bg-[#0d1117]/88 text-slate-100'
            }`}
          >
            <span
              className="mr-1.5 inline-block h-1.5 w-1.5 rounded-full align-middle"
              style={{ backgroundColor: statusStyle?.dotHex ?? accentHex }}
            />
            {shortAgentLabel(agent.name)}
            {task && task.round > 0 && (
              <span className="ml-1 rounded bg-orange-500/25 px-1 font-mono text-[9px] font-semibold text-orange-200">
                r{task.round}
              </span>
            )}
          </div>
        </Html>
      </group>
    </group>
  );
}

interface HybridBotBillboardProps {
  agent: AgentSpec;
  task: TaskNode | null;
  texture: THREE.Texture | null;
  shadowTexture: THREE.CanvasTexture;
  isSelected: boolean;
  reducedMotion: boolean;
  onSelect: (agentName: string, taskId: string | null) => void;
}

export function HybridBotBillboard({
  agent,
  task,
  texture,
  shadowTexture,
  isSelected,
  reducedMotion,
  onSelect,
}: HybridBotBillboardProps) {
  const rootRef = useRef<THREE.Group>(null);
  const spriteMeshRef = useRef<THREE.Mesh>(null);
  const shadowRef = useRef<THREE.Mesh>(null);
  const chipRef = useRef<THREE.Mesh>(null);

  const sectorPos = useMemo(() => getSectorWorldPosition(agent.sectorIndex), [agent.sectorIndex]);
  const accentHex = getAgentAccentHex(agent);
  const status = task?.status ?? 'queued';
  const aspect = getCutoutAspectRatio(BOT_RENDER.cutoutUrl);
  const botHeight = 1.05;
  const botWidth = botHeight * aspect;

  const landerParkPos = useMemo<[number, number, number]>(() => {
    const angle = (agent.sectorIndex * Math.PI * 2) / 8;
    return [Math.cos(angle) * 1.95, 0.05, Math.sin(angle) * 1.95];
  }, [agent.sectorIndex]);

  const sectorBayPos = useMemo<[number, number, number]>(() => {
    return [sectorPos[0] + 0.92, 0.05, sectorPos[2] + 0.96];
  }, [sectorPos]);

  // Curved 3D Bezier arc tether between lander & sector
  const tetherGeo = useMemo(() => {
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 28; i += 1) {
      const [x, y, z] = sampleArcPoint(landerParkPos, [sectorPos[0], 0.08, sectorPos[2]], i / 28, 1.05);
      pts.push(new THREE.Vector3(x, y, z));
    }
    return new THREE.BufferGeometry().setFromPoints(pts);
  }, [landerParkPos, sectorPos]);

  const tetherObject = useMemo(() => {
    const isActive =
      status === 'briefing' || status === 'working' || status === 'returning' || status === 'verifying';
    const mat = new THREE.LineBasicMaterial({
      color: status === 'blocked' ? '#F59E0B' : status === 'verifying' ? '#38BDF8' : accentHex,
      transparent: true,
      opacity: status === 'blocked' ? 0.92 : isActive ? 0.78 : 0.28,
    });
    return new THREE.Line(tetherGeo, mat);
  }, [tetherGeo, accentHex, status]);

  useEffect(() => {
    return () => {
      tetherGeo.dispose();
      tetherObject.material.dispose();
    };
  }, [tetherGeo, tetherObject]);

  const tmpPos = useMemo(() => new THREE.Vector3(), []);
  const tmpCamRight = useMemo(() => new THREE.Vector3(), []);
  const tmpDir = useMemo(() => new THREE.Vector3(), []);

  useFrame((state) => {
    const root = rootRef.current;
    if (!root) return;
    const t = state.clock.elapsedTime + agent.sectorIndex * 0.73;

    let x = landerParkPos[0];
    let y = 0.05;
    let z = landerParkPos[2];
    let vx = sectorPos[0] - x;
    let vz = sectorPos[2] - z;
    let tiltZ = 0;

    if (!task || status === 'queued') {
      x = landerParkPos[0];
      z = landerParkPos[2];
      vx = sectorPos[0] - x;
      vz = sectorPos[2] - z;
    } else if (status === 'briefing') {
      const p = reducedMotion ? 0.5 : (t * 0.28) % 1;
      const cur = sampleArcPoint(landerParkPos, sectorBayPos, p, 0.22);
      const nxt = sampleArcPoint(landerParkPos, sectorBayPos, Math.min(1, p + 0.04), 0.22);
      x = cur[0];
      y = 0.05 + (reducedMotion ? 0 : Math.abs(Math.sin(t * 9)) * 0.12);
      z = cur[2];
      vx = nxt[0] - x;
      vz = nxt[2] - z;
    } else if (status === 'working') {
      const a = reducedMotion ? 0.75 : t * 0.72;
      const r = 1.48;
      x = sectorPos[0] + Math.cos(a) * r;
      z = sectorPos[2] + Math.sin(a) * r;
      y = 0.05 + (reducedMotion ? 0 : Math.abs(Math.sin(t * 4.5)) * 0.09);
      vx = -Math.sin(a);
      vz = Math.cos(a);
    } else if (status === 'blocked') {
      x = sectorPos[0] + 0.85;
      z = sectorPos[2] + 0.92;
      vx = -x;
      vz = -z;
      tiltZ = reducedMotion ? 0 : Math.sin(t * 3.8) * 0.09;
    } else if (status === 'verifying') {
      const a = reducedMotion ? 0.2 : t * 0.45;
      const r = 1.62;
      x = sectorPos[0] + Math.cos(a) * r;
      z = sectorPos[2] + Math.sin(a) * r;
      vx = -Math.sin(a);
      vz = Math.cos(a);
    } else if (status === 'returning') {
      const p = reducedMotion ? 0.5 : (t * 0.28) % 1;
      const cur = sampleArcPoint(sectorBayPos, landerParkPos, p, 0.22);
      const nxt = sampleArcPoint(sectorBayPos, landerParkPos, Math.min(1, p + 0.04), 0.22);
      x = cur[0];
      y = 0.05 + (reducedMotion ? 0 : Math.abs(Math.sin(t * 9)) * 0.12);
      z = cur[2];
      vx = nxt[0] - x;
      vz = nxt[2] - z;
    } else if (status === 'done') {
      x = sectorBayPos[0];
      z = sectorBayPos[2];
      vx = -x;
      vz = -z;
    } else if (status === 'partial') {
      x = sectorPos[0] + 1.15;
      z = sectorPos[2] + 0.35;
      vx = -x;
      vz = -z;
    }

    root.position.set(x, y, z);
    tmpPos.set(x, y, z);
    faceCameraYawOnly(root, tmpPos, state.camera);

    // Keep shadow disc glued flat on the ground directly underneath the bot
    if (shadowRef.current) {
      shadowRef.current.position.set(x, 0.032, z);
    }

    // Flip horizontally based on screen-space travel direction relative to camera right
    if (spriteMeshRef.current) {
      tmpCamRight.set(1, 0, 0).applyQuaternion(state.camera.quaternion);
      tmpDir.set(vx, 0, vz);
      const facingLeft = tmpDir.dot(tmpCamRight) < 0;
      spriteMeshRef.current.scale.x = facingLeft ? -1 : 1;
      spriteMeshRef.current.rotation.z = tiltZ;
    }

    if (chipRef.current && !reducedMotion) {
      chipRef.current.position.y = 0.44 + Math.sin(t * 4) * 0.05;
    }
  });

  const showTether = task !== null && status !== 'done';
  const showChip = task !== null && (status === 'returning' || status === 'briefing');

  return (
    <group>
      {showTether && <primitive object={tetherObject} />}

      {/* Grounded elliptical contact shadow disc */}
      <mesh ref={shadowRef} rotation={[-Math.PI / 2, 0, 0]} position={[landerParkPos[0], 0.032, landerParkPos[2]]}>
        <circleGeometry args={[0.38, 18]} />
        <meshBasicMaterial map={shadowTexture} transparent depthWrite={false} />
      </mesh>

      {/* Upright agent-bot.png cutout billboard */}
      <group
        ref={rootRef}
        position={landerParkPos}
        scale={isSelected ? 1.16 : 1}
        onClick={(e) => {
          e.stopPropagation();
          onSelect(agent.name, task?.id ?? null);
        }}
      >
        {texture ? (
          <mesh ref={spriteMeshRef} position={[0, botHeight / 2, 0]} renderOrder={14}>
            <planeGeometry args={[botWidth, botHeight]} />
            <meshBasicMaterial
              map={texture}
              toneMapped={false}
              transparent
              alphaTest={0.08}
              side={THREE.DoubleSide}
            />
          </mesh>
        ) : (
          <mesh ref={spriteMeshRef} position={[0, 0.42, 0]}>
            <capsuleGeometry args={[0.16, 0.22, 6, 8]} />
            <meshBasicMaterial color="#F8FAFC" />
          </mesh>
        )}

        {/* Glowing translucent 3D report/brief data chip */}
        {showChip && (
          <mesh ref={chipRef} position={[0.3, 0.44, 0.08]} rotation={[0.15, 0.25, 0]}>
            <boxGeometry args={[0.2, 0.14, 0.035]} />
            <meshBasicMaterial
              color={status === 'returning' ? '#34D399' : '#38BDF8'}
              transparent
              opacity={0.9}
            />
          </mesh>
        )}
      </group>
    </group>
  );
}
