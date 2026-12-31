import { useCallback, useLayoutEffect, useMemo, useRef } from 'react';
import { OrbitControls } from '@react-three/drei';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import {
  ART_ELEVATION,
  frameOverview,
  getFreeTangents,
  getViewOffset,
  type FramedItem,
} from './framing';
import type { GroundPoint } from './placement';
import { stepSprings } from './spring';
import { useCameraCommand } from './useCameraCommand';
import type { ViewInsets } from './viewInsets';

const DEG = Math.PI / 180;
const FOCUS_HEIGHT = 0.9;
const MIN_FOCUS_DISTANCE = 21;
const MIN_DISTANCE = 15;

/** How far the camera may tip, above the horizon. Artwork only holds up near its painted angle. */
const ELEVATION_LIMITS = {
  art: { min: 24 * DEG, max: 42 * DEG },
  mesh: { min: 11 * DEG, max: 78 * DEG },
} as const;

/** Everything the camera eases: an orbit pose plus where on screen its target sits. */
const POSE_KEYS = ['x', 'y', 'z', 'yaw', 'elevation', 'logDistance', 'offsetX', 'offsetY'] as const;
type Pose = Record<(typeof POSE_KEYS)[number], number>;

const SETTLED: Readonly<Pose> = {
  x: 0.002,
  y: 0.002,
  z: 0.002,
  yaw: 0.0003,
  elevation: 0.0003,
  logDistance: 0.0003,
  offsetX: 0.2,
  offsetY: 0.2,
};

function createPose(): Pose {
  return { x: 0, y: 0, z: 0, yaw: 0, elevation: ART_ELEVATION, logDistance: Math.log(40), offsetX: 0, offsetY: 0 };
}

/** What the camera is resting on. `user` means they moved it, so nothing but a command may. */
type Hold = { kind: 'overview' } | { kind: 'focus'; agentName: string } | { kind: 'user' };

interface CameraRigProps {
  items: ReadonlyArray<FramedItem>;
  placements: ReadonlyMap<string, GroundPoint>;
  insets: ViewInsets;
  focusNonce: number;
  focusAgentName: string | null;
  reducedMotion: boolean;
  limits: keyof typeof ELEVATION_LIMITS;
}

export function CameraRig({
  items,
  placements,
  insets,
  focusNonce,
  focusAgentName,
  reducedMotion,
  limits,
}: CameraRigProps) {
  const controlsRef = useRef<OrbitControlsImpl>(null);
  const camera = useThree((state) => state.camera) as THREE.PerspectiveCamera;
  const size = useThree((state) => state.size);
  const { min: minElevation, max: maxElevation } = ELEVATION_LIMITS[limits];

  const rig = useRef({
    pose: createPose(),
    goal: createPose(),
    velocity: Object.fromEntries(POSE_KEYS.map((key) => [key, 0])) as Pose,
    moving: false,
    hold: { kind: 'overview' } as Hold,
    viewport: { width: 0, height: 0 },
  });

  const overview = useMemo(() => frameOverview(items, size, insets), [items, size, insets]);
  const roam = useMemo(
    () => items.reduce((max, item) => Math.max(max, Math.hypot(item.x, item.z)), 0) + 1.5,
    [items],
  );

  /** Put the pose on the real camera and controls. */
  const applyPose = useCallback(() => {
    const controls = controlsRef.current;
    if (!controls) return;
    const { pose } = rig.current;
    const distance = Math.exp(pose.logDistance);
    controls.target.set(pose.x, pose.y, pose.z);
    camera.position.set(
      pose.x + Math.sin(pose.yaw) * Math.cos(pose.elevation) * distance,
      pose.y + Math.sin(pose.elevation) * distance,
      pose.z + Math.cos(pose.yaw) * Math.cos(pose.elevation) * distance,
    );
    camera.setViewOffset(size.width, size.height, pose.offsetX, pose.offsetY, size.width, size.height);
    controls.update();
  }, [camera, size]);

  /** Read back whatever the user has done with the controls. */
  const readPose = useCallback(() => {
    const controls = controlsRef.current;
    if (!controls) return;
    const { pose } = rig.current;
    pose.x = controls.target.x;
    pose.y = controls.target.y;
    pose.z = controls.target.z;
    pose.yaw = controls.getAzimuthalAngle();
    pose.elevation = Math.PI / 2 - controls.getPolarAngle();
    pose.logDistance = Math.log(controls.getDistance());
  }, []);

  const goTo = useCallback(
    (hold: Hold, instant: boolean) => {
      const state = rig.current;
      if (!state.moving) {
        readPose();
        POSE_KEYS.forEach((key) => (state.velocity[key] = 0));
      }
      state.hold = hold;
      const { goal, pose } = state;
      const offset = getViewOffset(size, insets);
      goal.offsetX = offset.x;
      goal.offsetY = offset.y;
      const place = hold.kind === 'focus' ? placements.get(hold.agentName) : undefined;
      if (hold.kind === 'focus' && place) {
        // Keep the direction the user is looking from; just move in.
        const tan = getFreeTangents(size, insets);
        const fit = Math.max(2.9 / tan.horizontal, 2.6 / tan.vertical, MIN_FOCUS_DISTANCE);
        goal.x = place.x;
        goal.y = FOCUS_HEIGHT;
        goal.z = place.z;
        goal.yaw = pose.yaw;
        goal.elevation = ART_ELEVATION;
        goal.logDistance = Math.log(Math.min(fit, overview.distance));
      } else {
        goal.x = overview.targetX;
        goal.y = 0;
        goal.z = overview.targetZ;
        // Unwind to the front by the shorter way round.
        goal.yaw = Math.round(pose.yaw / (Math.PI * 2)) * Math.PI * 2;
        goal.elevation = ART_ELEVATION;
        goal.logDistance = Math.log(overview.distance);
      }
      if (instant || reducedMotion) {
        Object.assign(pose, goal);
        state.moving = false;
        applyPose();
      } else {
        state.moving = true;
      }
    },
    [applyPose, insets, overview, placements, readPose, reducedMotion, size],
  );

  // Frame the colony before the first paint, and keep it framed when the window, the HUD or the
  // colony's own size changes. A camera the user has moved is left where it is.
  useLayoutEffect(() => {
    const state = rig.current;
    const resized = state.viewport.width !== size.width || state.viewport.height !== size.height;
    state.viewport = { width: size.width, height: size.height };
    if (state.hold.kind !== 'user') {
      goTo(state.hold, resized);
    } else if (resized) {
      const offset = getViewOffset(size, insets);
      state.pose.offsetX = offset.x;
      state.pose.offsetY = offset.y;
      camera.setViewOffset(size.width, size.height, offset.x, offset.y, size.width, size.height);
    }
    // `goTo` changes whenever any input to the framing does.
  }, [goTo, camera, insets, size]);

  useCameraCommand(focusNonce, focusAgentName, (command) => goTo(command, false));

  useFrame((_, delta) => {
    const controls = controlsRef.current;
    if (!controls) return;
    const state = rig.current;
    const { pose, goal, velocity } = state;

    if (!state.moving) {
      if (state.hold.kind !== 'user') return;
      // Keep the colony within reach however far the user pans.
      const { target } = controls;
      const reach = Math.hypot(target.x, target.z);
      const pull = reach > roam ? roam / reach : 1;
      const dx = target.x * pull - target.x;
      const dz = target.z * pull - target.z;
      const dy = THREE.MathUtils.clamp(target.y, 0, 1.6) - target.y;
      if (dx !== 0 || dy !== 0 || dz !== 0) {
        target.set(target.x + dx, target.y + dy, target.z + dz);
        camera.position.set(camera.position.x + dx, camera.position.y + dy, camera.position.z + dz);
      }
      return;
    }

    state.moving = !stepSprings(POSE_KEYS, pose, goal, velocity, SETTLED, delta);
    applyPose();
  }, -0.5);

  const handleStart = () => {
    const state = rig.current;
    state.moving = false;
    state.hold = { kind: 'user' };
  };

  return (
    <OrbitControls
      ref={controlsRef}
      makeDefault
      enableDamping={!reducedMotion}
      dampingFactor={0.09}
      rotateSpeed={0.7}
      zoomSpeed={0.8}
      screenSpacePanning={false}
      minDistance={MIN_DISTANCE}
      maxDistance={overview.distance * 1.35}
      minPolarAngle={Math.PI / 2 - maxElevation}
      maxPolarAngle={Math.PI / 2 - minElevation}
      onStart={handleStart}
    />
  );
}
