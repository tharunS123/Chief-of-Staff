import { useEffect, useRef } from 'react';
import { OrbitControls } from '@react-three/drei';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';

export const OVERVIEW_POSITION: readonly [number, number, number] = [0, 13.5, 16.5];
export const OVERVIEW_TARGET: readonly [number, number, number] = [0, 0.2, 0];
export const HYBRID_OVERVIEW_POSITION: readonly [number, number, number] = [1.2, 11.2, 19.6];
export const HYBRID_OVERVIEW_TARGET: readonly [number, number, number] = [1.2, 0.45, 0];
export const FOCUS_OFFSET: readonly [number, number, number] = [3.8, 4.8, 5.4];
const FOCUS_DURATION_SEC = 0.55;

interface CameraRigProps {
  focusWorldPos: readonly [number, number, number] | null;
  focusNonce: number;
  reducedMotion: boolean;
  isHybrid?: boolean;
}

export function CameraRig({
  focusWorldPos,
  focusNonce,
  reducedMotion,
  isHybrid = false,
}: CameraRigProps) {
  const controlsRef = useRef<OrbitControlsImpl>(null);
  const { camera } = useThree();

  const animRef = useRef<{
    active: boolean;
    elapsed: number;
    startPos: THREE.Vector3;
    endPos: THREE.Vector3;
    startTarget: THREE.Vector3;
    endTarget: THREE.Vector3;
  }>({
    active: false,
    elapsed: 0,
    startPos: new THREE.Vector3(),
    endPos: new THREE.Vector3(),
    startTarget: new THREE.Vector3(),
    endTarget: new THREE.Vector3(),
  });

  useEffect(() => {
    const controls = controlsRef.current;
    if (!controls) return;

    const baseTarget = isHybrid ? HYBRID_OVERVIEW_TARGET : OVERVIEW_TARGET;
    const basePos = isHybrid ? HYBRID_OVERVIEW_POSITION : OVERVIEW_POSITION;

    const endTarget = focusWorldPos
      ? new THREE.Vector3(focusWorldPos[0], 0.6, focusWorldPos[2])
      : new THREE.Vector3(baseTarget[0], baseTarget[1], baseTarget[2]);

    const endPos = focusWorldPos
      ? new THREE.Vector3(
          focusWorldPos[0] + FOCUS_OFFSET[0],
          FOCUS_OFFSET[1],
          focusWorldPos[2] + FOCUS_OFFSET[2],
        )
      : new THREE.Vector3(basePos[0], basePos[1], basePos[2]);

    if (reducedMotion) {
      animRef.current.active = false;
      camera.position.copy(endPos);
      controls.target.copy(endTarget);
      controls.update();
      return;
    }

    animRef.current = {
      active: true,
      elapsed: 0,
      startPos: camera.position.clone(),
      endPos,
      startTarget: controls.target.clone(),
      endTarget,
    };
  }, [focusWorldPos, focusNonce, reducedMotion, isHybrid, camera]);

  useFrame((_, delta) => {
    const anim = animRef.current;
    const controls = controlsRef.current;
    if (!anim.active || !controls) return;

    anim.elapsed += Math.min(delta, 0.05);
    const rawT = Math.min(1, anim.elapsed / FOCUS_DURATION_SEC);
    // Cubic ease-out
    const eased = 1 - Math.pow(1 - rawT, 3);

    camera.position.lerpVectors(anim.startPos, anim.endPos, eased);
    controls.target.lerpVectors(anim.startTarget, anim.endTarget, eased);
    controls.update();

    if (rawT >= 1) {
      anim.active = false;
    }
  });

  return (
    <OrbitControls
      ref={controlsRef}
      makeDefault
      enableDamping={!reducedMotion}
      dampingFactor={0.08}
      minDistance={6}
      maxDistance={34}
      maxPolarAngle={isHybrid ? Math.PI * 0.43 : Math.PI * 0.44}
      minPolarAngle={isHybrid ? 0.42 : 0.22}
      onStart={() => {
        animRef.current.active = false;
      }}
    />
  );
}
