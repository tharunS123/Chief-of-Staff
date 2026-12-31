import { useEffect, useMemo, useRef } from 'react';
import { Html } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { HEX_RADIUS } from './hexMath';
import type { ColonyTextureSet } from './textures';
import type { WorkflowPhase } from '../types/mission';

interface HubLanderProps {
  phase: WorkflowPhase;
  reducedMotion: boolean;
  isLoading: boolean;
  textures: ColonyTextureSet;
  onSelect: () => void;
}

export function HubLander({
  phase,
  reducedMotion,
  isLoading,
  textures,
  onSelect,
}: HubLanderProps) {
  const dishRef = useRef<THREE.Group>(null);
  const pulseRingRef = useRef<THREE.Mesh>(null);
  const domeMatRef = useRef<THREE.MeshStandardMaterial>(null);

  const hexGeo = useMemo(() => {
    return new THREE.CylinderGeometry(HEX_RADIUS * 0.96, HEX_RADIUS * 1.03, 0.28, 6);
  }, []);

  const padGeo = useMemo(() => {
    return new THREE.CylinderGeometry(HEX_RADIUS * 0.78, HEX_RADIUS * 0.84, 0.09, 28);
  }, []);

  const rimGeo = useMemo(() => {
    const geo = new THREE.RingGeometry(HEX_RADIUS * 0.56, HEX_RADIUS * 0.63, 40);
    geo.rotateX(-Math.PI / 2);
    return geo;
  }, []);

  const outerRimGeo = useMemo(() => {
    const geo = new THREE.RingGeometry(HEX_RADIUS * 0.88, HEX_RADIUS * 0.95, 6);
    geo.rotateX(-Math.PI / 2);
    geo.rotateY(Math.PI / 6);
    return geo;
  }, []);

  useEffect(() => {
    return () => {
      hexGeo.dispose();
      padGeo.dispose();
      rimGeo.dispose();
      outerRimGeo.dispose();
    };
  }, [hexGeo, padGeo, rimGeo, outerRimGeo]);

  useFrame((state, delta) => {
    if (reducedMotion) return;
    const t = state.clock.elapsedTime;
    if (dishRef.current) {
      dishRef.current.rotation.y += delta * 0.42;
    }
    if (pulseRingRef.current) {
      const mat = pulseRingRef.current.material as THREE.MeshStandardMaterial;
      const base = isLoading ? 1.7 : 1.15;
      const speed = isLoading ? 3.5 : 1.8;
      mat.emissiveIntensity = base + Math.sin(t * speed) * 0.35;
    }
    if (domeMatRef.current) {
      domeMatRef.current.emissiveIntensity = 0.9 + Math.sin(t * 2.2) * 0.22;
    }
  });

  // 4 articulated hydraulic legs positioned symmetrically around the hull
  const legAngles = [0.65, 2.49, 3.8, 5.63];

  return (
    <group
      position={[0, 0, 0]}
      onClick={(e) => {
        e.stopPropagation();
        onSelect();
      }}
    >
      {/* Central basalt hex foundation */}
      <mesh geometry={hexGeo} position={[0, 0.14, 0]} receiveShadow castShadow>
        <meshStandardMaterial map={textures.basalt} color="#cbd5e1" roughness={0.82} metalness={0.08} />
      </mesh>

      {/* Outer glowing purple hex rim */}
      <mesh geometry={outerRimGeo} position={[0, 0.285, 0]}>
        <meshStandardMaterial
          color="#A855F7"
          emissive="#A855F7"
          emissiveIntensity={0.95}
          roughness={0.22}
        />
      </mesh>

      {/* Warm dusty ochre circular landing pad matching chief-of-staff-lander.jpg */}
      <mesh geometry={padGeo} position={[0, 0.31, 0]} receiveShadow castShadow>
        <meshStandardMaterial
          map={textures.ochreTerrain}
          color="#C98049"
          roughness={0.86}
          metalness={0.05}
        />
      </mesh>

      {/* Glowing recessed purple ring around the lander */}
      <mesh ref={pulseRingRef} geometry={rimGeo} position={[0, 0.362, 0]}>
        <meshStandardMaterial
          color="#C084FC"
          emissive="#A855F7"
          emissiveIntensity={1.25}
          roughness={0.18}
        />
      </mesh>

      {/* 4 articulated hydraulic landing legs with round padded feet */}
      {legAngles.map((angle, idx) => (
        <group key={idx} rotation={[0, angle, 0]}>
          {/* Hip housing collar */}
          <mesh position={[0.78, 0.78, 0]} rotation={[0, 0, 0.25]} castShadow>
            <boxGeometry args={[0.24, 0.28, 0.28]} />
            <meshStandardMaterial map={textures.ceramic} color="#D8E0E9" roughness={0.4} metalness={0.18} />
          </mesh>
          {/* Upper strut */}
          <mesh position={[1.02, 0.68, 0]} rotation={[0, 0, 0.68]} castShadow>
            <boxGeometry args={[0.17, 0.62, 0.19]} />
            <meshStandardMaterial map={textures.ceramic} color="#EEF2F6" roughness={0.34} metalness={0.15} />
          </mesh>
          {/* Hydraulic piston rod */}
          <mesh position={[0.88, 0.56, 0]} rotation={[0, 0, 0.85]}>
            <cylinderGeometry args={[0.04, 0.04, 0.58, 10]} />
            <meshStandardMaterial color="#64748B" roughness={0.28} metalness={0.78} />
          </mesh>
          {/* Ankle knuckle */}
          <mesh position={[1.22, 0.48, 0]} castShadow>
            <sphereGeometry args={[0.095, 12, 10]} />
            <meshStandardMaterial color="#64748B" roughness={0.36} metalness={0.62} />
          </mesh>
          {/* Round padded foot */}
          <mesh position={[1.24, 0.39, 0]} castShadow receiveShadow>
            <cylinderGeometry args={[0.2, 0.24, 0.1, 18]} />
            <meshStandardMaterial color="#CBD5E1" roughness={0.42} metalness={0.3} />
          </mesh>
        </group>
      ))}

      {/* Front boarding hatch + ramp with dual side rails */}
      <group position={[0, 0.36, 0]}>
        {/* Dark hatch doorway recess */}
        <mesh position={[0, 0.38, 0.82]}>
          <boxGeometry args={[0.42, 0.46, 0.18]} />
          <meshStandardMaterial color="#0F172A" roughness={0.25} metalness={0.4} />
        </mesh>
        {/* Sloped ceramic ramp */}
        <mesh position={[0, 0.14, 1.16]} rotation={[0.42, 0, 0]} castShadow receiveShadow>
          <boxGeometry args={[0.48, 0.06, 0.86]} />
          <meshStandardMaterial map={textures.ceramic} color="#E8EEF4" roughness={0.38} metalness={0.18} />
        </mesh>
        {/* Dual handrails */}
        <mesh position={[-0.22, 0.27, 1.12]} rotation={[0.42, 0, 0]}>
          <cylinderGeometry args={[0.022, 0.022, 0.8, 8]} />
          <meshStandardMaterial color="#94A3B8" roughness={0.3} metalness={0.72} />
        </mesh>
        <mesh position={[0.22, 0.27, 1.12]} rotation={[0.42, 0, 0]}>
          <cylinderGeometry args={[0.022, 0.022, 0.8, 8]} />
          <meshStandardMaterial color="#94A3B8" roughness={0.3} metalness={0.72} />
        </mesh>
      </group>

      {/* Rounded spherical white clay-ceramic hull */}
      <mesh position={[0, 1.06, 0]} scale={[1, 0.86, 1]} castShadow receiveShadow>
        <sphereGeometry args={[0.92, 32, 24]} />
        <meshStandardMaterial
          map={textures.ceramic}
          color="#F1F5F9"
          roughness={0.36}
          metalness={0.12}
        />
      </mesh>

      {/* Glossy dark equatorial viewport band */}
      <mesh position={[0, 1.08, 0]} scale={[1, 0.22, 1]}>
        <cylinderGeometry args={[0.935, 0.935, 0.95, 36]} />
        <meshStandardMaterial color="#111827" roughness={0.1} metalness={0.75} />
      </mesh>

      {/* Tiny purple status LED pips around hull */}
      {[0.4, 2.2, 4.0, 5.5].map((a, idx) => (
        <mesh
          key={idx}
          position={[Math.sin(a) * 0.87, 1.24, Math.cos(a) * 0.87]}
        >
          <sphereGeometry args={[0.032, 8, 8]} />
          <meshStandardMaterial color="#C084FC" emissive="#A855F7" emissiveIntensity={2.0} />
        </mesh>
      ))}

      {/* Beveled ceramic collar around purple dome */}
      <mesh position={[0, 1.72, 0]} castShadow>
        <cylinderGeometry args={[0.46, 0.56, 0.14, 24]} />
        <meshStandardMaterial color="#CBD5E1" roughness={0.38} metalness={0.28} />
      </mesh>

      {/* Glowing purple top sensor dome */}
      <mesh position={[0, 1.78, 0]}>
        <sphereGeometry args={[0.42, 24, 18, 0, Math.PI * 2, 0, Math.PI / 2]} />
        <meshStandardMaterial
          ref={domeMatRef}
          color="#D8B4FE"
          emissive="#A855F7"
          emissiveIntensity={1.0}
          roughness={0.12}
          metalness={0.18}
        />
      </mesh>

      {/* Shoulder-mounted rotating satellite dish matching reference */}
      <group position={[0.62, 1.56, 0.18]} rotation={[0, -0.35, -0.45]}>
        <mesh position={[0, -0.06, 0]} castShadow>
          <boxGeometry args={[0.24, 0.14, 0.24]} />
          <meshStandardMaterial color="#64748B" roughness={0.4} metalness={0.62} />
        </mesh>
        <group ref={dishRef} position={[0, 0.12, 0]}>
          <mesh position={[0, 0.08, 0]}>
            <cylinderGeometry args={[0.045, 0.055, 0.22, 10]} />
            <meshStandardMaterial color="#94A3B8" metalness={0.72} roughness={0.3} />
          </mesh>
          <mesh position={[0, 0.24, 0.06]} rotation={[-0.78, 0, 0]} castShadow>
            <coneGeometry args={[0.34, 0.14, 20, 1, true]} />
            <meshStandardMaterial
              map={textures.ceramic}
              color="#F8FAFC"
              metalness={0.2}
              roughness={0.35}
              side={THREE.DoubleSide}
            />
          </mesh>
          <mesh position={[0, 0.34, 0.17]}>
            <sphereGeometry args={[0.045, 10, 10]} />
            <meshStandardMaterial color="#D8B4FE" emissive="#A855F7" emissiveIntensity={2.1} />
          </mesh>
        </group>
      </group>

      {/* Floating Hub Label — lifted well clear of the purple top dome */}
      <Html
        position={[0, 3.15, 0]}
        center
        distanceFactor={15}
        style={{ pointerEvents: 'none', userSelect: 'none' }}
      >
        <div className="whitespace-nowrap rounded-full border border-purple-400/50 bg-[#121822]/90 px-2.5 py-0.5 text-[10px] font-semibold tracking-wide text-purple-100 shadow-lg backdrop-blur-sm">
          <span className="mr-1.5 inline-block h-1.5 w-1.5 rounded-full bg-purple-400 align-middle" />
          CHIEF OF STAFF · {phase.toUpperCase()}
        </div>
      </Html>
    </group>
  );
}
