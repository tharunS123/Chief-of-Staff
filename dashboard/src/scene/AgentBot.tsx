import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { getAgentAccentHex } from '../lib/palette';
import { sampleArcPoint } from './hexMath';
import type { GroundPoint } from './placement';
import type { AgentSpec, TaskNode } from '../types/mission';

interface AgentBotProps {
  agent: AgentSpec;
  place: GroundPoint;
  /** Offsets the walk cycle and parking spot so bots don't overlap or move in lockstep. */
  phase: number;
  task: TaskNode | null;
  isSelected: boolean;
  reducedMotion: boolean;
  onSelect: (agentName: string, taskId: string | null) => void;
}

export function AgentBot({
  agent,
  place,
  phase,
  task,
  isSelected,
  reducedMotion,
  onSelect,
}: AgentBotProps) {
  const rootRef = useRef<THREE.Group>(null);
  const leftLegRef = useRef<THREE.Mesh>(null);
  const rightLegRef = useRef<THREE.Mesh>(null);
  const pipGroupRef = useRef<THREE.Group>(null);

  const sectorPos = useMemo<[number, number, number]>(() => [place.x, 0, place.z], [place]);
  const accentHex = getAgentAccentHex(agent);
  const status = task?.status ?? 'queued';

  const landerParkPos = useMemo<[number, number, number]>(() => {
    // Park beside the lander on the side this bot will leave from.
    const angle = Math.atan2(sectorPos[2], sectorPos[0]);
    return [Math.cos(angle) * 1.65, 0.34, Math.sin(angle) * 1.65];
  }, [sectorPos]);

  const sectorBayPos = useMemo<[number, number, number]>(() => {
    return [sectorPos[0] + 0.72, 0.32, sectorPos[2] + 0.76];
  }, [sectorPos]);

  const tetherGeo = useMemo(() => {
    const points: THREE.Vector3[] = [];
    for (let i = 0; i <= 24; i += 1) {
      const [x, y, z] = sampleArcPoint(landerParkPos, [sectorPos[0], 0.32, sectorPos[2]], i / 24, 0.9);
      points.push(new THREE.Vector3(x, y, z));
    }
    return new THREE.BufferGeometry().setFromPoints(points);
  }, [landerParkPos, sectorPos]);

  const tetherObject = useMemo(() => {
    const mat = new THREE.LineBasicMaterial({
      color: status === 'blocked' ? '#F59E0B' : accentHex,
      transparent: true,
      opacity: status === 'briefing' || status === 'returning' || status === 'blocked' ? 0.85 : 0.25,
    });
    return new THREE.Line(tetherGeo, mat);
  }, [tetherGeo, accentHex, status]);

  useEffect(() => {
    return () => {
      tetherGeo.dispose();
      tetherObject.material.dispose();
    };
  }, [tetherGeo, tetherObject]);

  const eyeColor =
    status === 'blocked'
      ? '#F59E0B'
      : status === 'done'
        ? '#34D399'
        : '#38BDF8';

  const holdsDataChip = status === 'briefing' || status === 'working' || status === 'returning';

  useFrame((state) => {
    const group = rootRef.current;
    if (!group) return;
    const t = state.clock.elapsedTime + phase * 0.73;

    let x = landerParkPos[0];
    let y = landerParkPos[1];
    let z = landerParkPos[2];
    let yaw = 0;
    let tiltZ = 0;
    let stride = 0;

    if (!task || status === 'queued') {
      x = landerParkPos[0];
      y = landerParkPos[1];
      z = landerParkPos[2];
      yaw = Math.atan2(sectorPos[0] - x, sectorPos[2] - z);
    } else if (status === 'briefing') {
      const progress = reducedMotion ? 0.5 : (t * 0.32) % 1;
      const p = sampleArcPoint(landerParkPos, sectorBayPos, progress, 0.28);
      const next = sampleArcPoint(landerParkPos, sectorBayPos, Math.min(1, progress + 0.05), 0.28);
      x = p[0];
      y = Math.max(0.32, p[1] + (reducedMotion ? 0 : Math.abs(Math.sin(t * 9)) * 0.06));
      z = p[2];
      yaw = Math.atan2(next[0] - x, next[2] - z);
      stride = reducedMotion ? 0 : Math.sin(t * 10) * 0.42;
    } else if (status === 'working') {
      const orbitAngle = reducedMotion ? 0.9 : t * 0.7;
      const radius = 1.24;
      x = sectorPos[0] + Math.cos(orbitAngle) * radius;
      z = sectorPos[2] + Math.sin(orbitAngle) * radius;
      y = 0.34 + (reducedMotion ? 0 : Math.sin(t * 4.2) * 0.05);
      yaw = -orbitAngle;
      stride = reducedMotion ? 0 : Math.sin(t * 8) * 0.3;
    } else if (status === 'blocked') {
      x = sectorPos[0] + 0.58;
      z = sectorPos[2] + 0.72;
      y = 0.34;
      yaw = Math.atan2(-x, -z);
      tiltZ = reducedMotion ? 0 : Math.sin(t * 3.5) * 0.09;
    } else if (status === 'verifying') {
      const paceAngle = reducedMotion ? 0.3 : t * 0.42;
      const radius = 1.36;
      x = sectorPos[0] + Math.cos(paceAngle) * radius;
      z = sectorPos[2] + Math.sin(paceAngle) * radius;
      y = 0.34;
      yaw = -paceAngle;
      stride = reducedMotion ? 0 : Math.sin(t * 5) * 0.24;
    } else if (status === 'returning') {
      const progress = reducedMotion ? 0.5 : (t * 0.32) % 1;
      const p = sampleArcPoint(sectorBayPos, landerParkPos, progress, 0.28);
      const next = sampleArcPoint(sectorBayPos, landerParkPos, Math.min(1, progress + 0.05), 0.28);
      x = p[0];
      y = Math.max(0.32, p[1] + (reducedMotion ? 0 : Math.abs(Math.sin(t * 9)) * 0.06));
      z = p[2];
      yaw = Math.atan2(next[0] - x, next[2] - z);
      stride = reducedMotion ? 0 : Math.sin(t * 10) * 0.42;
    } else if (status === 'done') {
      x = sectorBayPos[0];
      y = 0.32;
      z = sectorBayPos[2];
      yaw = Math.atan2(-x, -z);
    } else if (status === 'partial') {
      x = sectorPos[0] + 0.96;
      y = 0.32;
      z = sectorPos[2] + 0.22;
      yaw = Math.atan2(-x, -z);
    }

    group.position.set(x, y, z);
    group.rotation.set(0, yaw, tiltZ);

    if (leftLegRef.current && rightLegRef.current) {
      leftLegRef.current.rotation.x = stride;
      rightLegRef.current.rotation.x = -stride;
    }

    if (pipGroupRef.current && !reducedMotion) {
      pipGroupRef.current.rotation.y = t * 2.2;
      pipGroupRef.current.position.y = 1.08 + Math.sin(t * 3.5) * 0.06;
    }
  });

  const showTether = task !== null && status !== 'done';

  return (
    <group>
      {showTether && <primitive object={tetherObject} />}

      {/* Upgraded worker bot matching agent-bot.jpg */}
      <group
        ref={rootRef}
        position={landerParkPos}
        scale={isSelected ? 1.18 : 1.04}
        onClick={(e) => {
          if (e.delta > 4) return;
          e.stopPropagation();
          onSelect(agent.name, task?.id ?? null);
        }}
      >
        {/* Soft contact shadow disk */}
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.01, 0]}>
          <circleGeometry args={[0.28, 18]} />
          <meshBasicMaterial color="#0b0f17" transparent opacity={0.34} depthWrite={false} />
        </mesh>

        {/* Articulated short white legs/feet */}
        <mesh ref={leftLegRef} position={[-0.095, 0.1, 0]} castShadow>
          <capsuleGeometry args={[0.065, 0.07, 6, 10]} />
          <meshStandardMaterial color="#EEF2F6" roughness={0.32} metalness={0.08} />
        </mesh>
        <mesh ref={rightLegRef} position={[0.095, 0.1, 0]} castShadow>
          <capsuleGeometry args={[0.065, 0.07, 6, 10]} />
          <meshStandardMaterial color="#EEF2F6" roughness={0.32} metalness={0.08} />
        </mesh>

        {/* Rounded clay-white torso */}
        <mesh position={[0, 0.29, 0]} castShadow>
          <capsuleGeometry args={[0.17, 0.12, 10, 14]} />
          <meshStandardMaterial color="#F8FAFC" roughness={0.28} metalness={0.1} />
        </mesh>

        {/* Rounded backpack with glowing cyan/status LED strip */}
        <group position={[0, 0.31, -0.17]}>
          <mesh castShadow>
            <boxGeometry args={[0.24, 0.24, 0.14]} />
            <meshStandardMaterial color="#E2E8F0" roughness={0.34} metalness={0.12} />
          </mesh>
          <mesh position={[0, 0.07, -0.072]}>
            <boxGeometry args={[0.12, 0.032, 0.02]} />
            <meshStandardMaterial color={eyeColor} emissive={eyeColor} emissiveIntensity={2.0} />
          </mesh>
        </group>

        {/* Stubby rounded arms */}
        <mesh position={[-0.21, 0.31, holdsDataChip ? 0.1 : 0.01]} rotation={[holdsDataChip ? -0.95 : 0.15, 0, 0.32]} castShadow>
          <capsuleGeometry args={[0.055, 0.13, 6, 10]} />
          <meshStandardMaterial color="#F1F5F9" roughness={0.3} />
        </mesh>
        <mesh position={[0.21, 0.31, holdsDataChip ? 0.1 : 0.01]} rotation={[holdsDataChip ? -0.95 : 0.15, 0, -0.32]} castShadow>
          <capsuleGeometry args={[0.055, 0.13, 6, 10]} />
          <meshStandardMaterial color="#F1F5F9" roughness={0.3} />
        </mesh>

        {/* Glowing translucent blue data chip when briefing/working/returning */}
        {holdsDataChip && (
          <mesh position={[0, 0.34, 0.28]} rotation={[-0.25, 0.1, 0]}>
            <boxGeometry args={[0.18, 0.14, 0.028]} />
            <meshStandardMaterial
              color={status === 'returning' ? '#6EE7B7' : '#7DD3FC'}
              emissive={status === 'returning' ? '#10B981' : '#38BDF8'}
              emissiveIntensity={1.9}
              transparent
              opacity={0.82}
              roughness={0.12}
            />
          </mesh>
        )}

        {/* Oversized smooth white rounded helmet */}
        <mesh position={[0, 0.62, 0]} scale={[1.06, 0.96, 1]} castShadow>
          <sphereGeometry args={[0.26, 22, 18]} />
          <meshStandardMaterial color="#FFFFFF" roughness={0.22} metalness={0.08} />
        </mesh>

        {/* Round ear pods */}
        <mesh position={[-0.265, 0.62, 0]} rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[0.085, 0.085, 0.06, 14]} />
          <meshStandardMaterial color="#E2E8F0" roughness={0.3} metalness={0.16} />
        </mesh>
        <mesh position={[0.265, 0.62, 0]} rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[0.085, 0.085, 0.06, 14]} />
          <meshStandardMaterial color="#E2E8F0" roughness={0.3} metalness={0.16} />
        </mesh>

        {/* Curved glossy dark visor */}
        <mesh position={[0, 0.62, 0.16]} scale={[1.05, 0.78, 0.68]}>
          <sphereGeometry args={[0.21, 18, 14]} />
          <meshStandardMaterial color="#090F1A" roughness={0.1} metalness={0.78} />
        </mesh>

        {/* Two expressive glowing pill eyes */}
        <mesh position={[-0.085, 0.635, 0.295]} rotation={[0, 0, status === 'blocked' ? -0.18 : 0.08]}>
          <boxGeometry args={[0.075, 0.032, 0.02]} />
          <meshStandardMaterial color={eyeColor} emissive={eyeColor} emissiveIntensity={2.4} />
        </mesh>
        <mesh position={[0.085, 0.635, 0.295]} rotation={[0, 0, status === 'blocked' ? 0.18 : -0.08]}>
          <boxGeometry args={[0.075, 0.032, 0.02]} />
          <meshStandardMaterial color={eyeColor} emissive={eyeColor} emissiveIntensity={2.4} />
        </mesh>

        {/* Floating work pips while working */}
        {status === 'working' && (
          <group ref={pipGroupRef} position={[0, 1.08, 0]}>
            {[0, 1, 2].map((i) => {
              const a = (i * Math.PI * 2) / 3;
              return (
                <mesh key={i} position={[Math.cos(a) * 0.26, 0, Math.sin(a) * 0.26]}>
                  <boxGeometry args={[0.06, 0.06, 0.06]} />
                  <meshStandardMaterial color={accentHex} emissive={accentHex} emissiveIntensity={1.8} />
                </mesh>
              );
            })}
          </group>
        )}
      </group>
    </group>
  );
}
