import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import { getAgentAccentHex } from '../lib/palette';
import { BOT_ART, getSectorArt, HUB_ART, type ArtQuad } from './artMetrics';
import { createBotPose, samplePath, updateBotPose } from './botMotion';
import type { ColonySector } from './colonyModel';
import { HUB_BASE_WIDTH, SECTOR_BASE_WIDTH, type GroundPoint } from './placement';
import {
  createBeamMaterial,
  createBlobShadowMaterial,
  createClayMaterial,
  createDustMaterial,
  createGhostMaterial,
  createPathMaterial,
  createScanMaterial,
  createSectorDecalMaterial,
  createSpriteMaterial,
  DECAL_EXTENT,
  displayColor,
  orbitDistance,
  sceneTime,
  setRingStyle,
  useDisposable,
  type RingStyle,
} from './sceneShaders';
import { getStatusColor } from './statusLook';
import type { CutoutTextures } from './useCutoutTextures';
import type { TaskStatus } from '../types/mission';

/** Where the camera looks from, refreshed once per frame. Everything upright turns to match. */
const view = { yaw: 0, pitch: 0 };

/** A press that travels further than this many px is a drag, not a click. */
const CLICK_SLOP_PX = 4;

/** Draw order. Uprights share one level and are sorted by distance, like cards on a stage. */
const ORDER = { decal: 2, path: 3, upright: 10 } as const;

const euler = new THREE.Euler(0, 0, 0, 'YXZ');
const scratch = new THREE.Vector3();

/** Height over width of a flat circle in the artwork. */
const PAINTED_SLOPE = 0.55;

/** For lights and shadows: they spread well past the building and shouldn't catch clicks. */
const ignorePointer = () => null;

/** Advances the shared clock and view angles before anything else draws. */
export function SceneDriver({ reducedMotion }: { reducedMotion: boolean }) {
  useFrame((state, delta) => {
    // Parked mid-beat when motion is reduced, so pulsing lights rest at a visible level.
    if (reducedMotion) sceneTime.value = 0.12;
    else sceneTime.value += Math.min(delta, 0.05);
    euler.setFromQuaternion(state.camera.quaternion);
    view.yaw = euler.y;
    view.pitch = euler.x;
    const controls = state.controls as { target?: THREE.Vector3 } | null;
    if (controls?.target) orbitDistance.value = state.camera.position.distanceTo(controls.target);
  }, -0.4);
  return null;
}

function useFacing() {
  const ref = useRef<THREE.Group>(null);
  useFrame(() => {
    if (ref.current) ref.current.rotation.y = view.yaw;
  });
  return ref;
}

const masks = new WeakMap<THREE.Texture, Uint8ClampedArray | null>();
const MASK_SIZE = 64;

/** Is the picture painted at this spot? Lets clicks fall through a cutout's empty corners. */
function isPainted(texture: THREE.Texture, uv: THREE.Vector2): boolean {
  let mask = masks.get(texture);
  if (mask === undefined) {
    const canvas = document.createElement('canvas');
    canvas.width = MASK_SIZE;
    canvas.height = MASK_SIZE;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    context?.drawImage(texture.image as CanvasImageSource, 0, 0, MASK_SIZE, MASK_SIZE);
    mask = context?.getImageData(0, 0, MASK_SIZE, MASK_SIZE).data ?? null;
    masks.set(texture, mask);
  }
  if (!mask) return true;
  const x = Math.min(MASK_SIZE - 1, Math.floor(uv.x * MASK_SIZE));
  const y = Math.min(MASK_SIZE - 1, Math.floor((1 - uv.y) * MASK_SIZE));
  return mask[(y * MASK_SIZE + x) * 4 + 3]! > 40;
}

interface ArtSpriteProps {
  art: ArtQuad;
  texture: THREE.Texture;
  material: THREE.ShaderMaterial;
  meshRef?: React.RefObject<THREE.Mesh>;
}

/** One cutout, upright and square to the camera. Its parent must already face the camera. */
function ArtSprite({ art, texture, material, meshRef }: ArtSpriteProps) {
  const ownRef = useRef<THREE.Mesh>(null);
  const ref = meshRef ?? ownRef;
  const geometry = useDisposable(() => {
    const plane = new THREE.PlaneGeometry(art.width, art.height);
    plane.translate(art.offsetX, art.offsetY, 0);
    return plane;
  }, [art]);

  const raycast = useMemo(
    () =>
      function raycastPainted(this: THREE.Mesh, ray: THREE.Raycaster, hits: THREE.Intersection[]) {
        const found: THREE.Intersection[] = [];
        THREE.Mesh.prototype.raycast.call(this, ray, found);
        hits.push(...found.filter((hit) => !hit.uv || isPainted(texture, hit.uv)));
      },
    [texture],
  );

  useFrame(() => {
    if (ref.current) ref.current.rotation.x = view.pitch;
  });

  return (
    <mesh
      ref={ref}
      geometry={geometry}
      material={material}
      raycast={raycast}
      renderOrder={ORDER.upright}
    />
  );
}

function useSpriteMaterial(texture: THREE.Texture | null, lift: number): THREE.ShaderMaterial {
  return useDisposable(() => createSpriteMaterial(texture, lift), [texture, lift]);
}

/**
 * Fades a picture in over its placeholder, instead of popping. A picture that was ready before the
 * first frame, as when the page was opened in the background, is simply there.
 */
function useFadeIn(material: THREE.ShaderMaterial, isLoaded: boolean, reducedMotion: boolean): void {
  const placeholderSeen = useRef(false);
  useLayoutEffect(() => {
    material.uniforms.uOpacity!.value = placeholderSeen.current && !reducedMotion ? 0 : 1;
  }, [material, reducedMotion]);
  useFrame((_, delta) => {
    if (!isLoaded) placeholderSeen.current = true;
    const opacity = material.uniforms.uOpacity!;
    if (opacity.value < 1) opacity.value = Math.min(1, opacity.value + Math.min(delta, 0.05) / 0.3);
  });
}

function usePointer(onActivate: () => void) {
  const canvas = useThree((state) => state.gl.domElement);
  useEffect(() => () => void (canvas.style.cursor = ''), [canvas]);
  return {
    onClick: (event: ThreeEvent<MouseEvent>) => {
      if (event.delta > CLICK_SLOP_PX) return;
      event.stopPropagation();
      onActivate();
    },
    onPointerOver: () => void (canvas.style.cursor = 'pointer'),
    onPointerOut: () => void (canvas.style.cursor = ''),
  };
}

interface GroundDecalProps {
  baseWidth: number;
  color: string;
  glow: number;
  ring: RingStyle;
  isSelected?: boolean;
}

function GroundDecal({ baseWidth, color, glow, ring, isSelected = false }: GroundDecalProps) {
  const material = useDisposable(createSectorDecalMaterial, []);
  useEffect(() => {
    const { uColor, uGlow, uSelected, uShadowSide } = material.uniforms;
    (uColor!.value as THREE.Color).copy(displayColor(color));
    uGlow!.value = glow;
    uSelected!.value = isSelected ? 1 : 0;
    (uShadowSide!.value as THREE.Vector2).set(0.92, -0.3);
    setRingStyle(material, ring);
  }, [material, color, glow, ring, isSelected]);
  const size = baseWidth * DECAL_EXTENT;
  const ref = useRef<THREE.Mesh>(null);
  useFrame(({ camera }) => {
    const mesh = ref.current;
    if (!mesh) return;
    // The painted base always has the proportions of one viewing angle. Stretch the ring to match,
    // so it hugs the base however steeply this spot is really being looked at.
    mesh.getWorldPosition(scratch);
    const slope = camera.position.y / camera.position.distanceTo(scratch);
    mesh.scale.y = THREE.MathUtils.clamp(PAINTED_SLOPE / slope, 0.6, 1.7);
  });
  return (
    <mesh
      ref={ref}
      material={material}
      rotation-x={-Math.PI / 2}
      position-y={0.02}
      raycast={ignorePointer}
      renderOrder={ORDER.decal}
    >
      <planeGeometry args={[size, size]} />
    </mesh>
  );
}

function PictureGhost({ color, width }: { color: string; width: number }) {
  const ref = useRef<THREE.Mesh>(null);
  const material = useDisposable(() => createGhostMaterial(color), [color]);
  useFrame(() => {
    if (ref.current) ref.current.rotation.x = view.pitch;
  });
  return (
    <mesh ref={ref} material={material} position-y={width * 0.26} renderOrder={ORDER.upright}>
      <planeGeometry args={[width, width * 0.62]} />
    </mesh>
  );
}

/** A built module for agents that have no artwork, in the same clay-and-ceramic style. */
function CustomPod({ accentHex }: { accentHex: string }) {
  const base = useDisposable(() => createClayMaterial({ color: '#4A4440' }), []);
  const ceramic = useDisposable(() => createClayMaterial({ color: '#E4DDD2', gloss: 0.22 }), []);
  const glass = useDisposable(() => createClayMaterial({ color: '#1B222E', gloss: 0.7 }), []);
  const light = useDisposable(() => createClayMaterial({ color: accentHex, glow: 1 }), [accentHex]);
  const flat = Math.PI / 8;
  return (
    <group>
      <mesh material={base} position-y={0.13} rotation-y={flat}>
        <cylinderGeometry args={[1.62, 1.78, 0.26, 8]} />
      </mesh>
      <mesh material={light} position-y={0.268} rotation={[-Math.PI / 2, 0, flat]}>
        <ringGeometry args={[1.38, 1.44, 8, 1]} />
      </mesh>
      <mesh material={ceramic} position-y={0.62}>
        <cylinderGeometry args={[0.92, 1.0, 0.74, 40]} />
      </mesh>
      <mesh material={glass} position-y={0.74}>
        <cylinderGeometry args={[0.945, 0.965, 0.24, 40]} />
      </mesh>
      <mesh material={ceramic} position-y={0.98}>
        <sphereGeometry args={[0.92, 40, 16, 0, Math.PI * 2, 0, Math.PI / 2]} />
      </mesh>
      <mesh material={light} position-y={1.84}>
        <sphereGeometry args={[0.17, 20, 14]} />
      </mesh>
      <mesh material={ceramic} position={[-1.12, 0.46, 0.5]}>
        <cylinderGeometry args={[0.17, 0.17, 0.42, 20]} />
      </mesh>
      <mesh material={glass} position={[0.22, 0.45, 0.95]} rotation-y={0.2}>
        <boxGeometry args={[0.34, 0.4, 0.12]} />
      </mesh>
      <mesh material={ceramic} position={[1.12, 0.38, 0.42]} rotation-y={0.4}>
        <boxGeometry args={[0.32, 0.26, 0.32]} />
      </mesh>
    </group>
  );
}

/** Scan ring, split so half passes behind the building and half in front. */
function ScanRing({ reducedMotion }: { reducedMotion: boolean }) {
  const material = useDisposable(createScanMaterial, []);
  const halves = useDisposable(() => {
    const behindBy = 0.7;
    const make = (thetaStart: number, shift: number) => {
      const half = new THREE.CylinderGeometry(1.56, 1.56, 0.3, 48, 1, true, thetaStart, Math.PI);
      half.translate(0, 0, shift);
      return half;
    };
    const back = make(Math.PI / 2, behindBy);
    const front = make(-Math.PI / 2, -behindBy);
    return { back, front, behindBy, dispose: () => (back.dispose(), front.dispose()) };
  }, []);
  useFrame(() => {
    const { uHeight, uOpacity } = material.uniforms;
    const sweep = reducedMotion ? 0.2 : Math.sin(sceneTime.value * 1.3);
    uHeight!.value = 1.15 + sweep * 0.85;
    uOpacity!.value = 0.95;
  });
  return (
    <>
      <mesh geometry={halves.back} material={material} position-z={-halves.behindBy} raycast={ignorePointer} renderOrder={ORDER.upright} />
      <mesh geometry={halves.front} material={material} position-z={halves.behindBy} raycast={ignorePointer} renderOrder={ORDER.upright} />
    </>
  );
}

function Beam({ color }: { color: string }) {
  const ref = useRef<THREE.Mesh>(null);
  const material = useDisposable(() => createBeamMaterial(color), [color]);
  const geometry = useDisposable(() => {
    const plane = new THREE.PlaneGeometry(2.7, 4.3);
    plane.translate(0, 1.9, 0);
    return plane;
  }, []);
  useFrame(() => {
    if (ref.current) ref.current.rotation.x = view.pitch;
  });
  // Set back a little so it always rises from behind the building.
  return (
    <mesh
      ref={ref}
      geometry={geometry}
      material={material}
      position-z={-0.6}
      raycast={ignorePointer}
      renderOrder={ORDER.upright}
    />
  );
}

const GLOW: Readonly<Record<TaskStatus, number>> = {
  blocked: 0.74,
  working: 0.6,
  verifying: 0.5,
  briefing: 0.34,
  returning: 0.34,
  partial: 0.34,
  done: 0.36,
  queued: 0.08,
};

interface HubProps {
  textures: CutoutTextures;
  isLoading: boolean;
  reducedMotion: boolean;
  onSelect: () => void;
}

const HUB_COLOR = '#A855F7';

export function HybridHubBillboard({ textures, isLoading, reducedMotion, onSelect }: HubProps) {
  const facing = useFacing();
  const texture = textures.get(HUB_ART.url);
  const material = useSpriteMaterial(texture, HUB_ART.halfBase * 1.15);
  useFadeIn(material, texture !== null, reducedMotion);
  const pointer = usePointer(onSelect);
  return (
    <group ref={facing} {...pointer}>
      <GroundDecal
        baseWidth={HUB_BASE_WIDTH}
        color={HUB_COLOR}
        glow={0.5}
        ring={isLoading ? 'briefing' : 'none'}
      />
      {texture ? (
        <ArtSprite art={HUB_ART} texture={texture} material={material} />
      ) : textures.hasFailed(HUB_ART.url) ? (
        <CustomPod accentHex={HUB_COLOR} />
      ) : (
        <PictureGhost color={HUB_COLOR} width={HUB_BASE_WIDTH} />
      )}
    </group>
  );
}

interface SectorProps {
  sector: ColonySector;
  textures: CutoutTextures;
  isSelected: boolean;
  reducedMotion: boolean;
  onSelect: (agentName: string, taskId: string | null) => void;
}

export function HybridSectorBillboard({
  sector,
  textures,
  isSelected,
  reducedMotion,
  onSelect,
}: SectorProps) {
  const { agent, place, task } = sector;
  const facing = useFacing();
  const status = task?.status ?? null;
  const accentHex = getAgentAccentHex(agent);
  const color = getStatusColor(status, accentHex);
  const art = getSectorArt(agent.name);
  const texture = art ? textures.get(art.url) : null;
  const material = useSpriteMaterial(texture, (SECTOR_BASE_WIDTH / 2) * 1.15);
  useFadeIn(material, texture !== null, reducedMotion);
  const pointer = usePointer(() => onSelect(agent.name, task?.id ?? null));

  useEffect(() => {
    material.uniforms.uBrightness!.value = isSelected ? 1.06 : 1;
  }, [material, isSelected]);

  return (
    <group position={[place.x, 0, place.z]} {...pointer}>
      <group ref={facing}>
        <GroundDecal
          baseWidth={SECTOR_BASE_WIDTH}
          color={color}
          glow={status ? GLOW[status] : 0.16}
          ring={status ?? 'none'}
          isSelected={isSelected}
        />
        {status === 'blocked' && <Beam color={color} />}
        {status === 'verifying' && <ScanRing reducedMotion={reducedMotion} />}
        {art && texture && <ArtSprite art={art} texture={texture} material={material} />}
        {art && !texture && !textures.hasFailed(art.url) && (
          <PictureGhost color={accentHex} width={SECTOR_BASE_WIDTH} />
        )}
      </group>
      {(!art || textures.hasFailed(art.url)) && <CustomPod accentHex={accentHex} />}
    </group>
  );
}

const PATH_HALF_WIDTH = 0.24;
const PATH_STEPS = 32;

/** Flat ribbon along the path; uv carries real distances so dashes keep their size. */
function createPathGeometry(place: GroundPoint): { geometry: THREE.BufferGeometry; length: number } {
  const positions: number[] = [];
  const uvs: number[] = [];
  const index: number[] = [];
  let length = 0;
  let previous = samplePath(place, 0);
  for (let i = 0; i <= PATH_STEPS; i += 1) {
    const at = samplePath(place, i / PATH_STEPS);
    const ahead = samplePath(place, Math.min(1, (i + 1) / PATH_STEPS));
    const back = samplePath(place, Math.max(0, (i - 1) / PATH_STEPS));
    const dx = ahead.x - back.x;
    const dz = ahead.z - back.z;
    const scale = PATH_HALF_WIDTH / (Math.hypot(dx, dz) || 1);
    length += Math.hypot(at.x - previous.x, at.z - previous.z);
    previous = at;
    positions.push(at.x - dz * scale, 0.035, at.z + dx * scale, at.x + dz * scale, 0.035, at.z - dx * scale);
    uvs.push(length, -PATH_HALF_WIDTH, length, PATH_HALF_WIDTH);
    if (i > 0) index.push(i * 2 - 2, i * 2 - 1, i * 2, i * 2, i * 2 - 1, i * 2 + 1);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(index);
  return { geometry, length };
}

/** How a status reads on the path: brightness, thickness, and which way the dashes run. */
const PATH_LOOK: Readonly<Record<TaskStatus | 'idle', readonly [opacity: number, weight: number, flow: number]>> = {
  idle: [0.2, 0.8, 0],
  queued: [0.42, 0.8, 0],
  briefing: [0.95, 1.15, 0.9],
  working: [0.85, 1, 0.45],
  verifying: [0.85, 1, 0.25],
  returning: [0.95, 1.15, -0.9],
  blocked: [1, 1.35, 0],
  partial: [0.6, 0.9, 0],
  done: [0.5, 0.8, 0],
};

export function SectorPath({ sector }: { sector: ColonySector }) {
  const { agent, place, task } = sector;
  const path = useDisposable(() => {
    const built = createPathGeometry(place);
    return { ...built, dispose: () => built.geometry.dispose() };
  }, [place]);
  const material = useDisposable(createPathMaterial, []);
  const status = task?.status ?? null;
  const color = getStatusColor(status, getAgentAccentHex(agent));

  useEffect(() => {
    const [opacity, weight, flow] = PATH_LOOK[status ?? 'idle'];
    const { uColor, uOpacity, uWeight, uFlow, uLength } = material.uniforms;
    (uColor!.value as THREE.Color).copy(displayColor(color));
    uOpacity!.value = opacity;
    uWeight!.value = weight;
    uFlow!.value = flow;
    uLength!.value = path.length;
  }, [material, color, status, path]);

  return (
    <mesh geometry={path.geometry} material={material} raycast={ignorePointer} renderOrder={ORDER.path} />
  );
}

interface BotProps {
  sector: ColonySector;
  status: TaskStatus;
  /** Offsets the walk cycle so bots don't move in lockstep. */
  phase: number;
  textures: CutoutTextures;
  reducedMotion: boolean;
  onSelect: (agentName: string, taskId: string | null) => void;
}

export function HybridBotBillboard({
  sector,
  status,
  phase,
  textures,
  reducedMotion,
  onSelect,
}: BotProps) {
  const { agent, place, task } = sector;
  const rootRef = useRef<THREE.Group>(null);
  const shadowRef = useRef<THREE.Mesh>(null);
  const spriteRef = useRef<THREE.Mesh>(null);
  const chipRef = useRef<THREE.Group>(null);
  const pose = useMemo(createBotPose, []);
  const texture = textures.get(BOT_ART.url);
  const material = useSpriteMaterial(texture, 0.42);
  const shadowMaterial = useDisposable(() => createBlobShadowMaterial(0.62), []);
  const pointer = usePointer(() => onSelect(agent.name, task?.id ?? null));
  const carries = status === 'briefing' || status === 'returning';
  const chipMaterial = useDisposable(() => {
    const chip = createClayMaterial({ color: status === 'returning' ? '#34D399' : '#7DD3FC', glow: 0.85 });
    // Sorted with the sprites, so it's drawn over the bot that carries it.
    chip.transparent = true;
    return chip;
  }, [status]);
  const chipFrameMaterial = useDisposable(() => {
    const frame = createClayMaterial({ color: '#2A313D', gloss: 0.4 });
    frame.transparent = true;
    return frame;
  }, []);

  useFrame(() => {
    const root = rootRef.current;
    if (!root) return;
    updateBotPose(pose, status, place, sceneTime.value + phase, reducedMotion);
    const groundY = pose.y > 0.2 ? 0.26 : 0;
    root.position.set(pose.x, groundY, pose.z);
    root.rotation.y = view.yaw;
    material.uniforms.uOpacity!.value = pose.opacity;
    shadowMaterial.uniforms.uOpacity!.value = 0.62 * pose.opacity;
    // The bot is painted walking right; mirror it when it heads left on screen.
    const rightward = pose.headingX * Math.cos(view.yaw) - pose.headingZ * Math.sin(view.yaw);
    const facing = rightward < 0 ? -1 : 1;
    const sprite = spriteRef.current;
    if (sprite) {
      sprite.scale.x = facing;
      sprite.rotation.z = pose.tilt;
      sprite.position.y = pose.y - groundY;
    }
    const chip = chipRef.current;
    if (chip) {
      // Held out in front, in the direction of travel.
      chip.position.set(facing * 0.34, pose.y - groundY + 0.5, 0.2);
      chip.rotation.set(view.pitch * 0.5, facing * -0.35, pose.tilt);
      chip.scale.setScalar(Math.max(0.001, pose.opacity));
    }
  });

  return (
    // Hidden without its picture: a shadow or a tablet with nobody holding it looks broken.
    <group ref={rootRef} {...pointer} visible={texture !== null}>
      <mesh
        ref={shadowRef}
        material={shadowMaterial}
        rotation-x={-Math.PI / 2}
        position={[0.05, 0.03, -0.02]}
        raycast={ignorePointer}
        renderOrder={ORDER.upright}
      >
        <planeGeometry args={[0.92, 0.62]} />
      </mesh>
      {texture && <ArtSprite art={BOT_ART} texture={texture} material={material} meshRef={spriteRef} />}
      {carries && (
        <group ref={chipRef}>
          <mesh material={chipFrameMaterial} renderOrder={ORDER.upright}>
            <boxGeometry args={[0.36, 0.27, 0.05]} />
          </mesh>
          <mesh material={chipMaterial} position-z={0.03} renderOrder={ORDER.upright}>
            <planeGeometry args={[0.29, 0.2]} />
          </mesh>
        </group>
      )}
    </group>
  );
}

/** Dust hanging in the air. It drifts in the world, so orbiting gives it real depth. */
export function DustMotes3D() {
  const material = useDisposable(createDustMaterial, []);
  const pixelRatio = useThree((state) => state.viewport.dpr);
  const geometry = useDisposable(() => {
    const count = 110;
    const positions = new Float32Array(count * 3);
    const seeds = new Float32Array(count);
    for (let i = 0; i < count; i += 1) {
      const angle = i * 2.39996;
      const radius = 2 + ((i * 7.3) % 17);
      positions[i * 3] = Math.cos(angle) * radius;
      positions[i * 3 + 1] = 0.6 + ((i * 1.91) % 5.4);
      positions[i * 3 + 2] = Math.sin(angle) * radius;
      seeds[i] = (i * 0.618034) % 1;
    }
    const built = new THREE.BufferGeometry();
    built.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    built.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));
    return built;
  }, []);
  useEffect(() => {
    material.uniforms.uPixelRatio!.value = pixelRatio;
  }, [material, pixelRatio]);
  return (
    <points geometry={geometry} material={material} raycast={ignorePointer} renderOrder={ORDER.upright + 1} />
  );
}
