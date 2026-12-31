import { useEffect, useMemo, useRef } from 'react';
import { Html } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { getAgentAccentHex, STATUS_STYLES, shortAgentLabel } from '../lib/palette';
import { HEX_RADIUS, getSectorWorldPosition } from './hexMath';
import type { ColonyTextureSet } from './textures';
import type { AgentSpec, TaskNode } from '../types/mission';

interface SectorModuleProps {
  agent: AgentSpec;
  task: TaskNode | null;
  isSelected: boolean;
  reducedMotion: boolean;
  textures: ColonyTextureSet;
  onSelect: (agentName: string, taskId: string | null) => void;
}

function SectorPropsGeometry({
  agentName,
  accentHex,
  textures,
}: {
  agentName: string;
  accentHex: string;
  textures: ColonyTextureSet;
}) {
  switch (agentName) {
    case 'ux-designer':
      // Observatory dome with cyan glass skylight, curved console + stool, angled holographic wireframe board
      return (
        <group position={[0, 0.3, 0]}>
          {/* Observatory base */}
          <mesh position={[-0.3, 0.18, -0.24]} castShadow receiveShadow>
            <cylinderGeometry args={[0.66, 0.72, 0.36, 16]} />
            <meshStandardMaterial map={textures.ceramic} color="#EDF2F7" roughness={0.38} metalness={0.14} />
          </mesh>
          {/* Upper dome */}
          <mesh position={[-0.3, 0.36, -0.24]} castShadow>
            <sphereGeometry args={[0.64, 22, 16, 0, Math.PI * 2, 0, Math.PI / 2]} />
            <meshStandardMaterial map={textures.ceramic} color="#F1F5F9" roughness={0.34} metalness={0.16} />
          </mesh>
          {/* Cyan glass skylight strip */}
          <mesh position={[-0.3, 0.62, 0.14]} rotation={[-0.55, 0, 0]}>
            <boxGeometry args={[0.42, 0.42, 0.12]} />
            <meshStandardMaterial
              color="#67E8F9"
              emissive={accentHex}
              emissiveIntensity={0.85}
              transparent
              opacity={0.78}
              roughness={0.1}
              metalness={0.3}
            />
          </mesh>
          {/* Curved drafting console + stool */}
          <mesh position={[0.42, 0.18, 0.46]} castShadow>
            <cylinderGeometry args={[0.36, 0.32, 0.24, 12, 1, false, 0, Math.PI]} />
            <meshStandardMaterial color="#334155" roughness={0.42} metalness={0.48} />
          </mesh>
          <mesh position={[0.46, 0.12, 0.8]} castShadow>
            <cylinderGeometry args={[0.11, 0.13, 0.22, 10]} />
            <meshStandardMaterial color="#CBD5E1" roughness={0.38} />
          </mesh>
          {/* Angled translucent cyan holographic wireframe board */}
          <group position={[0.56, 0.56, 0.04]} rotation={[-0.22, -0.45, 0]}>
            <mesh castShadow>
              <boxGeometry args={[0.78, 0.54, 0.05]} />
              <meshStandardMaterial color="#0F172A" roughness={0.22} metalness={0.6} />
            </mesh>
            <mesh position={[0, 0, 0.03]}>
              <planeGeometry args={[0.7, 0.46]} />
              <meshStandardMaterial
                color="#22D3EE"
                emissive={accentHex}
                emissiveIntensity={1.1}
                transparent
                opacity={0.72}
              />
            </mesh>
            {/* Wireframe mockup bars */}
            <mesh position={[-0.14, 0.12, 0.04]}>
              <planeGeometry args={[0.32, 0.08]} />
              <meshBasicMaterial color="#ECFEFF" />
            </mesh>
            <mesh position={[-0.12, -0.04, 0.04]}>
              <planeGeometry args={[0.36, 0.14]} />
              <meshBasicMaterial color="#A5F3FC" />
            </mesh>
            <mesh position={[0.18, -0.02, 0.04]}>
              <planeGeometry args={[0.18, 0.26]} />
              <meshBasicMaterial color="#67E8F9" />
            </mesh>
          </group>
        </group>
      );

    case 'design-systems':
      // Octagonal pod + neat stacks of color-coded ceramic cubes + translucent green glass swatch rack + mini gantry arm
      return (
        <group position={[0, 0.3, 0]}>
          {/* Compact octagonal pod */}
          <mesh position={[-0.4, 0.34, -0.3]} castShadow receiveShadow>
            <cylinderGeometry args={[0.48, 0.54, 0.68, 8]} />
            <meshStandardMaterial map={textures.ceramic} color="#F1F5F9" roughness={0.36} metalness={0.14} />
          </mesh>
          <mesh position={[-0.4, 0.7, -0.3]}>
            <cylinderGeometry args={[0.36, 0.44, 0.12, 8]} />
            <meshStandardMaterial color={accentHex} emissive={accentHex} emissiveIntensity={0.45} roughness={0.28} />
          </mesh>
          {/* Matte color-coded ceramic token cubes */}
          <mesh position={[0.22, 0.2, -0.18]} castShadow>
            <boxGeometry args={[0.38, 0.4, 0.38]} />
            <meshStandardMaterial color="#22C55E" roughness={0.42} />
          </mesh>
          <mesh position={[0.22, 0.54, -0.18]} rotation={[0, 0.25, 0]} castShadow>
            <boxGeometry args={[0.3, 0.28, 0.3]} />
            <meshStandardMaterial color="#FEF3C7" roughness={0.48} />
          </mesh>
          <mesh position={[0.58, 0.16, 0.18]} castShadow>
            <boxGeometry args={[0.32, 0.32, 0.32]} />
            <meshStandardMaterial color="#10B981" roughness={0.4} />
          </mesh>
          <mesh position={[0.18, 0.15, 0.3]} castShadow>
            <boxGeometry args={[0.3, 0.3, 0.3]} />
            <meshStandardMaterial color="#475569" roughness={0.45} metalness={0.35} />
          </mesh>
          <mesh position={[0.18, 0.39, 0.3]} rotation={[0, -0.18, 0]} castShadow>
            <boxGeometry args={[0.22, 0.18, 0.22]} />
            <meshStandardMaterial color="#F8FAFC" roughness={0.36} />
          </mesh>
          {/* Translucent green glass swatch rack */}
          <group position={[-0.36, 0.28, 0.48]} rotation={[0, 0.35, 0]}>
            {[-0.14, 0, 0.14].map((x, i) => (
              <mesh key={i} position={[x, 0, 0]}>
                <boxGeometry args={[0.08, 0.44, 0.26]} />
                <meshStandardMaterial
                  color={i === 1 ? '#4ADE80' : '#22C55E'}
                  emissive="#16A34A"
                  emissiveIntensity={0.45}
                  transparent
                  opacity={0.76}
                  roughness={0.14}
                />
              </mesh>
            ))}
          </group>
          {/* Mini articulated gantry arm */}
          <mesh position={[0.62, 0.48, -0.34]} castShadow>
            <cylinderGeometry args={[0.045, 0.055, 0.72, 8]} />
            <meshStandardMaterial color="#64748B" roughness={0.35} metalness={0.7} />
          </mesh>
          <mesh position={[0.42, 0.82, -0.22]} rotation={[0, 0.4, Math.PI / 2]}>
            <boxGeometry args={[0.07, 0.46, 0.07]} />
            <meshStandardMaterial color="#CBD5E1" roughness={0.32} metalness={0.45} />
          </mesh>
        </group>
      );

    case 'systems-architect':
      // Octagonal blueprint dome with orange copper cap ring & warm amber windows + lattice comms tower with solar fins & orange dish + pipes
      return (
        <group position={[0, 0.3, 0]}>
          {/* Octagonal blueprint dome */}
          <mesh position={[0.32, 0.32, 0.14]} castShadow receiveShadow>
            <cylinderGeometry args={[0.6, 0.66, 0.62, 8]} />
            <meshStandardMaterial map={textures.ceramic} color="#EDF2F7" roughness={0.38} metalness={0.16} />
          </mesh>
          {/* Orange copper cap ring */}
          <mesh position={[0.32, 0.65, 0.14]}>
            <cylinderGeometry args={[0.56, 0.63, 0.12, 8]} />
            <meshStandardMaterial color="#EA580C" emissive="#F97316" emissiveIntensity={0.4} roughness={0.3} metalness={0.55} />
          </mesh>
          {/* Warm amber windows */}
          {[0, 0.8, -0.8].map((a, i) => (
            <mesh key={i} position={[0.32 + Math.sin(a) * 0.61, 0.38, 0.14 + Math.cos(a) * 0.61]} rotation={[0, a, 0]}>
              <boxGeometry args={[0.24, 0.18, 0.05]} />
              <meshStandardMaterial color="#FDBA74" emissive="#F97316" emissiveIntensity={1.15} />
            </mesh>
          ))}
          {/* Red-orange/white lattice comms tower */}
          <group position={[-0.48, 0, -0.34]}>
            <mesh position={[0, 0.8, 0]} castShadow>
              <cylinderGeometry args={[0.09, 0.24, 1.6, 4, 1, true]} />
              <meshStandardMaterial color="#F97316" roughness={0.38} metalness={0.5} wireframe />
            </mesh>
            <mesh position={[0, 0.82, 0]}>
              <cylinderGeometry args={[0.04, 0.06, 1.64, 8]} />
              <meshStandardMaterial color="#F1F5F9" roughness={0.35} metalness={0.4} />
            </mesh>
            {/* Solar fins */}
            <mesh position={[-0.36, 0.92, 0]} rotation={[0.3, 0, 0]}>
              <boxGeometry args={[0.5, 0.04, 0.28]} />
              <meshStandardMaterial map={textures.solarPanel} roughness={0.25} metalness={0.65} />
            </mesh>
            <mesh position={[0.36, 0.92, 0]} rotation={[0.3, 0, 0]}>
              <boxGeometry args={[0.5, 0.04, 0.28]} />
              <meshStandardMaterial map={textures.solarPanel} roughness={0.25} metalness={0.65} />
            </mesh>
            {/* Glowing orange dish */}
            <mesh position={[0.1, 1.56, 0.1]} rotation={[-0.75, 0.3, 0]}>
              <coneGeometry args={[0.32, 0.14, 16, 1, true]} />
              <meshStandardMaterial color="#FDBA74" emissive="#F97316" emissiveIntensity={1.2} side={THREE.DoubleSide} />
            </mesh>
          </group>
          {/* Floor conduit pipes connecting tower & dome */}
          <mesh position={[-0.1, 0.09, -0.06]} rotation={[0, -0.5, Math.PI / 2]}>
            <cylinderGeometry args={[0.06, 0.06, 0.82, 10]} />
            <meshStandardMaterial color="#94A3B8" roughness={0.35} metalness={0.65} />
          </mesh>
        </group>
      );

    case 'data-architect':
      // Twin cylindrical ceramic silos with yellow domed caps, clamp rings, vertical glowing yellow gauges, stairs, overhead manifold + pump pod
      return (
        <group position={[0, 0.3, 0]}>
          {/* Left silo */}
          <group position={[-0.42, 0, -0.18]}>
            <mesh position={[0, 0.52, 0]} castShadow receiveShadow>
              <cylinderGeometry args={[0.38, 0.4, 1.04, 18]} />
              <meshStandardMaterial map={textures.ceramic} color="#F1F5F9" roughness={0.34} metalness={0.18} />
            </mesh>
            <mesh position={[0, 1.04, 0]}>
              <sphereGeometry args={[0.38, 18, 12, 0, Math.PI * 2, 0, Math.PI / 2]} />
              <meshStandardMaterial color="#EAB308" emissive="#CA8A04" emissiveIntensity={0.32} roughness={0.28} metalness={0.25} />
            </mesh>
            {/* Metallic clamp rings */}
            {[0.25, 0.58, 0.9].map((y, i) => (
              <mesh key={i} position={[0, y, 0]} rotation={[Math.PI / 2, 0, 0]}>
                <torusGeometry args={[0.395, 0.024, 6, 24]} />
                <meshStandardMaterial color="#64748B" roughness={0.3} metalness={0.78} />
              </mesh>
            ))}
            {/* Vertical glowing yellow gauge */}
            <mesh position={[0.1, 0.52, 0.385]}>
              <boxGeometry args={[0.08, 0.58, 0.04]} />
              <meshStandardMaterial color="#FEF08A" emissive="#EAB308" emissiveIntensity={1.4} />
            </mesh>
          </group>

          {/* Right silo */}
          <group position={[0.42, 0, -0.02]}>
            <mesh position={[0, 0.42, 0]} castShadow receiveShadow>
              <cylinderGeometry args={[0.36, 0.38, 0.84, 18]} />
              <meshStandardMaterial map={textures.ceramic} color="#E2E8F0" roughness={0.36} metalness={0.2} />
            </mesh>
            <mesh position={[0, 0.84, 0]}>
              <sphereGeometry args={[0.36, 18, 12, 0, Math.PI * 2, 0, Math.PI / 2]} />
              <meshStandardMaterial color="#EAB308" emissive="#CA8A04" emissiveIntensity={0.28} roughness={0.28} />
            </mesh>
            {[0.22, 0.52, 0.78].map((y, i) => (
              <mesh key={i} position={[0, y, 0]} rotation={[Math.PI / 2, 0, 0]}>
                <torusGeometry args={[0.375, 0.022, 6, 24]} />
                <meshStandardMaterial color="#64748B" roughness={0.3} metalness={0.78} />
              </mesh>
            ))}
            <mesh position={[-0.08, 0.42, 0.365]}>
              <boxGeometry args={[0.08, 0.44, 0.04]} />
              <meshStandardMaterial color="#FEF08A" emissive="#EAB308" emissiveIntensity={1.4} />
            </mesh>
          </group>

          {/* Overhead pipe manifold */}
          <mesh position={[0, 1.06, -0.1]} rotation={[0, -0.18, Math.PI / 2]}>
            <cylinderGeometry args={[0.065, 0.065, 0.86, 10]} />
            <meshStandardMaterial color="#FACC15" roughness={0.35} metalness={0.4} />
          </mesh>

          {/* Compact pump pod + mini stairs */}
          <mesh position={[0, 0.2, 0.52]} castShadow>
            <boxGeometry args={[0.52, 0.36, 0.38]} />
            <meshStandardMaterial color="#334155" roughness={0.44} metalness={0.5} />
          </mesh>
          <mesh position={[0.42, 0.1, 0.58]} rotation={[0.4, 0, 0]}>
            <boxGeometry args={[0.24, 0.08, 0.32]} />
            <meshStandardMaterial color="#94A3B8" roughness={0.45} metalness={0.5} />
          </mesh>
        </group>
      );

    case 'frontend-developer':
      // Rounded octagonal control bay with curved glossy dark panoramic blue UI monitor, angled console deck, side door + roof vent
      return (
        <group position={[0, 0.3, 0]}>
          {/* Rounded octagonal bay */}
          <mesh position={[0, 0.38, -0.14]} castShadow receiveShadow>
            <cylinderGeometry args={[0.78, 0.84, 0.72, 8]} />
            <meshStandardMaterial map={textures.ceramic} color="#EDF2F7" roughness={0.36} metalness={0.18} />
          </mesh>
          {/* Roof cooling vent */}
          <mesh position={[-0.22, 0.8, -0.22]} castShadow>
            <boxGeometry args={[0.42, 0.16, 0.34]} />
            <meshStandardMaterial color="#334155" roughness={0.45} metalness={0.55} />
          </mesh>
          {/* Curved glossy panoramic dark glass monitor */}
          <mesh position={[0, 0.54, 0.14]} rotation={[0, -0.55, 0]}>
            <cylinderGeometry args={[0.82, 0.82, 0.44, 24, 1, true, 0, 1.1]} />
            <meshStandardMaterial
              color="#0F172A"
              emissive={accentHex}
              emissiveIntensity={0.62}
              roughness={0.08}
              metalness={0.78}
              side={THREE.DoubleSide}
            />
          </mesh>
          {/* Glowing blue UI rectangles floating on glass */}
          <mesh position={[-0.18, 0.56, 0.68]} rotation={[0, -0.24, 0]}>
            <planeGeometry args={[0.28, 0.16]} />
            <meshBasicMaterial color="#60A5FA" />
          </mesh>
          <mesh position={[0.18, 0.56, 0.66]} rotation={[0, 0.22, 0]}>
            <planeGeometry args={[0.24, 0.16]} />
            <meshBasicMaterial color="#38BDF8" />
          </mesh>
          {/* Angled tactile console deck + LED dots */}
          <mesh position={[0, 0.2, 0.66]} rotation={[0.45, 0, 0]} castShadow>
            <boxGeometry args={[0.78, 0.18, 0.36]} />
            <meshStandardMaterial color="#1E293B" roughness={0.35} metalness={0.55} />
          </mesh>
          {[-0.22, -0.08, 0.08, 0.22].map((x, i) => (
            <mesh key={i} position={[x, 0.28, 0.72]}>
              <sphereGeometry args={[0.025, 8, 8]} />
              <meshStandardMaterial
                color={i % 2 === 0 ? '#60A5FA' : '#38BDF8'}
                emissive={i % 2 === 0 ? '#3B82F6' : '#38BDF8'}
                emissiveIntensity={2.0}
              />
            </mesh>
          ))}
        </group>
      );

    case 'swift-macos-engineer':
      // 4-post chamfered gantry frame with crimson rotary joints, articulated mini robotic arm over brushed-aluminum workstation chassis on red calibration pad
      return (
        <group position={[0, 0.3, 0]}>
          {/* Glowing red calibration pad */}
          <mesh position={[0, 0.03, 0]}>
            <boxGeometry args={[1.18, 0.06, 0.96]} />
            <meshStandardMaterial color="#7F1D1D" emissive="#EF4444" emissiveIntensity={0.48} roughness={0.35} />
          </mesh>
          {/* Sleek brushed-aluminum workstation chassis */}
          <mesh position={[0, 0.22, 0]} castShadow receiveShadow>
            <boxGeometry args={[0.78, 0.3, 0.56]} />
            <meshStandardMaterial color="#CBD5E1" roughness={0.22} metalness={0.78} />
          </mesh>
          <mesh position={[0, 0.38, 0.02]}>
            <planeGeometry args={[0.62, 0.38]} />
            <meshStandardMaterial color="#1E293B" roughness={0.12} metalness={0.75} />
          </mesh>
          {/* 4-post white-and-graphite gantry frame */}
          {[
            [-0.5, -0.38],
            [0.5, -0.38],
            [-0.5, 0.38],
            [0.5, 0.38],
          ].map(([x, z], i) => (
            <group key={i} position={[x!, 0, z!]}>
              <mesh position={[0, 0.56, 0]} castShadow>
                <boxGeometry args={[0.12, 1.04, 0.12]} />
                <meshStandardMaterial map={textures.ceramic} color="#E2E8F0" roughness={0.35} metalness={0.32} />
              </mesh>
              <mesh position={[0, 1.06, 0]}>
                <sphereGeometry args={[0.095, 10, 10]} />
                <meshStandardMaterial color={accentHex} emissive={accentHex} emissiveIntensity={0.5} roughness={0.28} />
              </mesh>
            </group>
          ))}
          {/* Top gantry rails */}
          <mesh position={[0, 1.06, -0.38]}>
            <boxGeometry args={[1.08, 0.1, 0.1]} />
            <meshStandardMaterial color="#334155" roughness={0.35} metalness={0.68} />
          </mesh>
          <mesh position={[0, 1.06, 0.38]}>
            <boxGeometry args={[1.08, 0.1, 0.1]} />
            <meshStandardMaterial color="#334155" roughness={0.35} metalness={0.68} />
          </mesh>
          {/* Articulated mini robotic arm poised over workstation */}
          <mesh position={[0, 1.02, 0]}>
            <boxGeometry args={[0.16, 0.14, 0.84]} />
            <meshStandardMaterial color="#475569" roughness={0.3} metalness={0.7} />
          </mesh>
          <mesh position={[0.06, 0.78, 0.04]} rotation={[0.25, 0, -0.25]}>
            <cylinderGeometry args={[0.045, 0.055, 0.42, 8]} />
            <meshStandardMaterial color={accentHex} emissive={accentHex} emissiveIntensity={0.45} roughness={0.28} />
          </mesh>
          <mesh position={[0.12, 0.56, 0.08]}>
            <sphereGeometry args={[0.06, 10, 10]} />
            <meshStandardMaterial color="#F87171" emissive="#EF4444" emissiveIntensity={1.6} />
          </mesh>
        </group>
      );

    case 'voice-ai-engineer':
      // White sound studio pod, parabolic acoustic dish with pink reflector ring, baffle fins with pink waveform LED bars, mic sensor mast
      return (
        <group position={[0, 0.3, 0]}>
          {/* Rounded sound studio pod */}
          <mesh position={[-0.24, 0.38, -0.18]} castShadow receiveShadow>
            <cylinderGeometry args={[0.58, 0.64, 0.72, 16]} />
            <meshStandardMaterial map={textures.ceramic} color="#F8FAFC" roughness={0.34} metalness={0.14} />
          </mesh>
          <mesh position={[-0.24, 0.74, -0.18]}>
            <sphereGeometry args={[0.58, 16, 12, 0, Math.PI * 2, 0, Math.PI / 2]} />
            <meshStandardMaterial map={textures.ceramic} color="#E2E8F0" roughness={0.32} metalness={0.18} />
          </mesh>
          {/* Stepped dark acoustic doorway */}
          <mesh position={[-0.24, 0.24, 0.42]}>
            <boxGeometry args={[0.38, 0.42, 0.1]} />
            <meshStandardMaterial color="#0F172A" roughness={0.25} />
          </mesh>
          {/* Parabolic acoustic dish with glowing pink reflector ring */}
          <group position={[0.48, 0.54, -0.06]} rotation={[-0.45, -0.35, 0]}>
            <mesh castShadow>
              <coneGeometry args={[0.48, 0.24, 20, 1, true]} />
              <meshStandardMaterial map={textures.ceramic} color="#F8FAFC" roughness={0.3} side={THREE.DoubleSide} />
            </mesh>
            <mesh position={[0, -0.06, 0]} rotation={[Math.PI / 2, 0, 0]}>
              <torusGeometry args={[0.44, 0.032, 8, 28]} />
              <meshStandardMaterial color="#F472B6" emissive={accentHex} emissiveIntensity={1.6} />
            </mesh>
            <mesh position={[0, 0.14, 0]}>
              <sphereGeometry args={[0.075, 10, 10]} />
              <meshStandardMaterial color="#F9A8D4" emissive={accentHex} emissiveIntensity={2.0} />
            </mesh>
          </group>
          {/* Acoustic baffle fins with pink waveform LED bars */}
          <group position={[0.48, 0.2, 0.44]}>
            {[-0.22, -0.08, 0.06, 0.2].map((x, i) => {
              const h = [0.22, 0.36, 0.3, 0.18][i]!;
              return (
                <mesh key={i} position={[x, h / 2, 0]} castShadow>
                  <boxGeometry args={[0.07, h, 0.18]} />
                  <meshStandardMaterial color="#F472B6" emissive={accentHex} emissiveIntensity={1.35} />
                </mesh>
              );
            })}
          </group>
          {/* Slender microphone sensor mast */}
          <mesh position={[-0.66, 0.72, 0.22]}>
            <cylinderGeometry args={[0.025, 0.03, 1.38, 8]} />
            <meshStandardMaterial color="#94A3B8" roughness={0.28} metalness={0.78} />
          </mesh>
          <mesh position={[-0.66, 1.44, 0.22]}>
            <sphereGeometry args={[0.065, 10, 10]} />
            <meshStandardMaterial color="#F472B6" emissive={accentHex} emissiveIntensity={1.8} />
          </mesh>
        </group>
      );

    case 'privacy-engineer':
      // Reinforced chamfered octagonal security vault pod, dark armor ribs, prominent circular graphite vault door with glowing emerald ring lock seal & wheel handle, 4 corner shield beacon masts
      return (
        <group position={[0, 0.3, 0]}>
          {/* Reinforced octagonal vault pod */}
          <mesh position={[0, 0.46, 0]} castShadow receiveShadow>
            <cylinderGeometry args={[0.72, 0.8, 0.92, 8]} />
            <meshStandardMaterial color="#1E293B" roughness={0.38} metalness={0.68} />
          </mesh>
          {/* Top armor cap */}
          <mesh position={[0, 0.98, 0]} castShadow>
            <cylinderGeometry args={[0.46, 0.66, 0.16, 8]} />
            <meshStandardMaterial map={textures.ceramic} color="#CBD5E1" roughness={0.34} metalness={0.42} />
          </mesh>
          {/* Dark armor ribs */}
          {[0, Math.PI / 2, Math.PI, (Math.PI * 3) / 2].map((a, i) => (
            <mesh key={i} position={[Math.sin(a) * 0.74, 0.46, Math.cos(a) * 0.74]} rotation={[0, a, 0]}>
              <boxGeometry args={[0.14, 0.84, 0.12]} />
              <meshStandardMaterial color="#334155" roughness={0.4} metalness={0.7} />
            </mesh>
          ))}
          {/* Prominent circular graphite vault door + glowing emerald ring seal + wheel handle */}
          <group position={[0, 0.46, 0.76]}>
            <mesh rotation={[Math.PI / 2, 0, 0]}>
              <cylinderGeometry args={[0.34, 0.36, 0.12, 24]} />
              <meshStandardMaterial color="#0F172A" roughness={0.28} metalness={0.8} />
            </mesh>
            <mesh position={[0, 0, 0.055]}>
              <torusGeometry args={[0.26, 0.032, 8, 28]} />
              <meshStandardMaterial color="#34D399" emissive={accentHex} emissiveIntensity={1.8} />
            </mesh>
            <mesh position={[0, 0, 0.08]}>
              <torusGeometry args={[0.12, 0.022, 6, 16]} />
              <meshStandardMaterial color="#CBD5E1" roughness={0.25} metalness={0.82} />
            </mesh>
          </group>
          {/* 4 corner emerald shield beacon masts */}
          {[
            [-0.86, -0.72],
            [0.86, -0.72],
            [-0.86, 0.72],
            [0.86, 0.72],
          ].map(([x, z], i) => (
            <group key={i} position={[x!, 0, z!]}>
              <mesh position={[0, 0.34, 0]}>
                <cylinderGeometry args={[0.04, 0.055, 0.68, 8]} />
                <meshStandardMaterial color="#475569" roughness={0.35} metalness={0.7} />
              </mesh>
              <mesh position={[0, 0.72, 0]}>
                <sphereGeometry args={[0.075, 10, 10]} />
                <meshStandardMaterial color="#34D399" emissive={accentHex} emissiveIntensity={1.9} />
              </mesh>
            </group>
          ))}
        </group>
      );

    default:
      return (
        <group position={[0, 0.3, 0]}>
          <mesh position={[0, 0.36, 0]} castShadow>
            <boxGeometry args={[0.76, 0.64, 0.76]} />
            <meshStandardMaterial map={textures.ceramic} color="#E2E8F0" roughness={0.4} metalness={0.25} />
          </mesh>
          <mesh position={[0, 0.74, 0]}>
            <boxGeometry args={[0.52, 0.12, 0.52]} />
            <meshStandardMaterial color={accentHex} emissive={accentHex} emissiveIntensity={0.6} />
          </mesh>
        </group>
      );
  }
}

export function SectorModule({
  agent,
  task,
  isSelected,
  reducedMotion,
  textures,
  onSelect,
}: SectorModuleProps) {
  const rimMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const beaconRef = useRef<THREE.Mesh>(null);
  const scanRingRef = useRef<THREE.Mesh>(null);

  const worldPos = useMemo(() => getSectorWorldPosition(agent.sectorIndex), [agent.sectorIndex]);
  const accentHex = getAgentAccentHex(agent);
  const status = task?.status ?? null;
  const statusStyle = status ? STATUS_STYLES[status] : null;

  const rimColor = useMemo(() => {
    if (!status) return accentHex;
    if (status === 'blocked' || status === 'verifying' || status === 'done' || status === 'partial' || status === 'queued') {
      return statusStyle!.rimHex;
    }
    return accentHex;
  }, [status, statusStyle, accentHex]);

  const baseEmissive = statusStyle ? statusStyle.emissiveIntensity : 0.32;

  const hexGeo = useMemo(() => new THREE.CylinderGeometry(HEX_RADIUS * 0.96, HEX_RADIUS * 1.03, 0.24, 6), []);
  const deckGeo = useMemo(() => new THREE.CylinderGeometry(HEX_RADIUS * 0.84, HEX_RADIUS * 0.89, 0.06, 6), []);
  const rimGeo = useMemo(() => {
    const geo = new THREE.RingGeometry(HEX_RADIUS * 0.87, HEX_RADIUS * 0.96, 6);
    geo.rotateX(-Math.PI / 2);
    geo.rotateY(Math.PI / 6);
    return geo;
  }, []);

  useEffect(() => {
    return () => {
      hexGeo.dispose();
      deckGeo.dispose();
      rimGeo.dispose();
    };
  }, [hexGeo, deckGeo, rimGeo]);

  useFrame((state, delta) => {
    const t = state.clock.elapsedTime;
    if (rimMatRef.current) {
      if (reducedMotion) {
        rimMatRef.current.emissiveIntensity = isSelected ? baseEmissive + 0.55 : baseEmissive;
      } else if (status === 'blocked') {
        const blink = 0.5 + 0.5 * Math.sin(t * Math.PI * 4);
        rimMatRef.current.emissiveIntensity = 0.9 + blink * 1.25;
      } else if (status === 'working') {
        rimMatRef.current.emissiveIntensity = baseEmissive + Math.sin(t * 2.8) * 0.35;
      } else {
        rimMatRef.current.emissiveIntensity = isSelected ? baseEmissive + 0.45 : baseEmissive;
      }
    }

    if (beaconRef.current && status === 'blocked') {
      const mat = beaconRef.current.material as THREE.MeshStandardMaterial;
      if (reducedMotion) {
        mat.opacity = 0.42;
      } else {
        const pulse = 0.5 + 0.5 * Math.sin(t * Math.PI * 4);
        mat.opacity = 0.28 + pulse * 0.26;
        beaconRef.current.scale.set(1, 0.92 + pulse * 0.14, 1);
      }
    }

    if (scanRingRef.current && status === 'verifying' && !reducedMotion) {
      scanRingRef.current.rotation.z += delta * 1.6;
      scanRingRef.current.position.y = 0.72 + Math.sin(t * 2.4) * 0.28;
    }
  });

  const isBlocked = status === 'blocked';
  const isVerifying = status === 'verifying';
  const isDone = status === 'done';
  const isPartial = status === 'partial';

  return (
    <group
      position={worldPos}
      onClick={(e) => {
        e.stopPropagation();
        onSelect(agent.name, task?.id ?? null);
      }}
    >
      {/* Basalt hex foundation */}
      <mesh geometry={hexGeo} position={[0, 0.12, 0]} receiveShadow castShadow>
        <meshStandardMaterial color="#2d3748" roughness={0.82} metalness={0.1} />
      </mesh>

      {/* Beveled basalt deck with readable mid-dark slate PBR texture */}
      <mesh geometry={deckGeo} position={[0, 0.26, 0]} receiveShadow>
        <meshStandardMaterial
          map={textures.basalt}
          color={isSelected ? '#e2e8f0' : '#c7d2e0'}
          roughness={0.82}
          metalness={0.08}
        />
      </mesh>

      {/* Status-colored neon hex rim */}
      <mesh geometry={rimGeo} position={[0, 0.298, 0]}>
        <meshStandardMaterial
          ref={rimMatRef}
          color={rimColor}
          emissive={rimColor}
          emissiveIntensity={baseEmissive}
          roughness={0.2}
          metalness={0.1}
        />
      </mesh>

      {/* Selected outer highlight ring */}
      {isSelected && (
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.31, 0]}>
          <ringGeometry args={[HEX_RADIUS * 1.0, HEX_RADIUS * 1.07, 6]} />
          <meshBasicMaterial color="#FFFFFF" transparent opacity={0.75} />
        </mesh>
      )}

      {/* Upgraded multi-part specialist building props */}
      <SectorPropsGeometry agentName={agent.name} accentHex={accentHex} textures={textures} />

      {/* Pulsing amber QUESTIONS beacon pillar when blocked */}
      {isBlocked && (
        <group>
          <mesh ref={beaconRef} position={[0, 1.9, 0]}>
            <cylinderGeometry args={[0.26, 0.85, 3.2, 16, 1, true]} />
            <meshStandardMaterial
              color="#F59E0B"
              emissive="#F59E0B"
              emissiveIntensity={1.9}
              transparent
              opacity={0.38}
              side={THREE.DoubleSide}
              depthWrite={false}
            />
          </mesh>
          <Html
            position={[0, 3.35, 0]}
            center
            distanceFactor={15}
            style={{ pointerEvents: 'none', userSelect: 'none' }}
          >
            <div className="animate-beacon whitespace-nowrap rounded-md border border-amber-300/80 bg-amber-500/90 px-2 py-0.5 text-[10px] font-bold tracking-wider text-slate-950 shadow-lg">
              ? QUESTIONS
            </div>
          </Html>
        </group>
      )}

      {/* Rotating cyan scan ring when verifying */}
      {isVerifying && (
        <mesh ref={scanRingRef} position={[0, 0.82, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[1.18, 0.04, 8, 32]} />
          <meshStandardMaterial
            color="#38BDF8"
            emissive="#38BDF8"
            emissiveIntensity={1.8}
            roughness={0.15}
          />
        </mesh>
      )}

      {/* Solid emerald check ring when done */}
      {isDone && (
        <mesh position={[0, 0.34, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[1.3, 0.036, 8, 32]} />
          <meshStandardMaterial
            color="#22C55E"
            emissive="#22C55E"
            emissiveIntensity={1.15}
            roughness={0.2}
          />
        </mesh>
      )}

      {/* Warm amber indicator segments when partial */}
      {isPartial && (
        <group position={[0, 0.34, 0]}>
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <mesh key={i} rotation={[Math.PI / 2, 0, (i * Math.PI) / 3]}>
              <torusGeometry args={[1.28, 0.035, 6, 8, Math.PI / 5]} />
              <meshStandardMaterial color="#EAB308" emissive="#EAB308" emissiveIntensity={1.1} />
            </mesh>
          ))}
        </group>
      )}

      {/* Sector crisp floating label */}
      <Html
        position={[0, 2.38, 0]}
        center
        distanceFactor={16}
        style={{ pointerEvents: 'none', userSelect: 'none' }}
      >
        <div
          className={`whitespace-nowrap rounded-full border px-2 py-0.5 text-[10px] font-medium shadow-md backdrop-blur-sm transition ${
            isSelected
              ? 'border-white/60 bg-[#121822]/95 text-white'
              : 'border-slate-600/50 bg-[#0d1117]/82 text-slate-200'
          }`}
        >
          <span
            className="mr-1.5 inline-block h-1.5 w-1.5 rounded-full align-middle"
            style={{ backgroundColor: accentHex }}
          />
          {shortAgentLabel(agent.name)}
        </div>
      </Html>
    </group>
  );
}
