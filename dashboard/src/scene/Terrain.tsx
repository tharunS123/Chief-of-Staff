import { useEffect, useMemo } from 'react';
import * as THREE from 'three';

function createSkyTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 32;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createLinearGradient(0, 0, 0, 512);
    grad.addColorStop(0.0, '#162032');
    grad.addColorStop(0.28, '#283347');
    grad.addColorStop(0.47, '#6b4c3e');
    grad.addColorStop(0.58, '#c98856');
    grad.addColorStop(0.69, '#dca16d');
    grad.addColorStop(1.0, '#9a5429');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 32, 512);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Flush radial-gradient crater texture (replaces protruding orange torus donuts).
 */
function createCraterDiskTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, 256, 256);
    const g = ctx.createRadialGradient(128, 128, 12, 128, 128, 124);
    g.addColorStop(0.0, 'rgba(66, 32, 14, 0.72)');
    g.addColorStop(0.48, 'rgba(84, 42, 19, 0.54)');
    g.addColorStop(0.68, 'rgba(130, 68, 32, 0.34)');
    g.addColorStop(0.80, 'rgba(205, 134, 86, 0.28)'); // Soft low-relief dust lip
    g.addColorStop(0.92, 'rgba(176, 105, 60, 0.08)');
    g.addColorStop(1.0, 'rgba(176, 105, 60, 0.0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(128, 128, 124, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createTerrainHeight(x: number, z: number): number {
  const dist = Math.hypot(x, z);
  const basinMask = THREE.MathUtils.smoothstep(dist, 10.2, 18.0);
  const dunes =
    Math.sin(x * 0.14) * Math.cos(z * 0.12) * 0.92 +
    Math.sin(x * 0.31 + z * 0.24) * 0.35 +
    Math.cos(z * 0.19 - x * 0.11) * 0.44;
  const ridge = Math.max(0, (dist - 19.5) * 0.1);
  return (dunes + ridge) * basinMask - 0.04;
}

interface RockSpec {
  pos: [number, number, number];
  scale: [number, number, number];
  rot: [number, number, number];
  color: string;
}

const ROCKS: ReadonlyArray<RockSpec> = [
  { pos: [-11.4, 0.22, -7.2], scale: [1.3, 0.72, 1.0], rot: [0.1, 0.6, -0.05], color: '#8C4B24' },
  { pos: [-12.6, 0.14, -5.8], scale: [0.65, 0.45, 0.6], rot: [0.3, 1.2, 0.1], color: '#A35A2D' },
  { pos: [12.1, 0.35, -8.5], scale: [1.65, 0.9, 1.2], rot: [-0.08, 0.4, 0.04], color: '#7A3E1D' },
  { pos: [13.2, 0.16, -6.9], scale: [0.75, 0.5, 0.7], rot: [0.2, 2.1, -0.1], color: '#9D572B' },
  { pos: [-10.8, 0.2, 8.8], scale: [1.15, 0.62, 0.95], rot: [0.05, 1.7, 0.08], color: '#8C4B24' },
  { pos: [11.6, 0.28, 8.2], scale: [1.4, 0.75, 1.1], rot: [-0.05, 0.9, 0.05], color: '#7F4220' },
  { pos: [0.8, 0.25, -13.2], scale: [1.9, 0.95, 1.3], rot: [0.04, 0.2, -0.02], color: '#8C4B24' },
  { pos: [-6.4, 0.15, -12.1], scale: [0.95, 0.52, 0.8], rot: [0.1, 2.4, 0.08], color: '#A85F31' },
  { pos: [7.6, 0.14, 11.4], scale: [0.85, 0.42, 0.75], rot: [-0.1, 1.1, 0.1], color: '#9C5529' },
  { pos: [-14.2, 0.42, 1.5], scale: [1.8, 1.0, 1.4], rot: [0.06, 0.75, -0.04], color: '#7A3E1D' },
  { pos: [14.5, 0.32, 1.1], scale: [1.35, 0.75, 1.0], rot: [0.12, 1.9, 0.05], color: '#8E4D26' },
  { pos: [-3.5, 0.08, 9.6], scale: [0.42, 0.24, 0.38], rot: [0.2, 0.5, 0.1], color: '#A65D30' },
  { pos: [4.2, 0.08, 9.9], scale: [0.36, 0.2, 0.32], rot: [0.1, 1.4, -0.1], color: '#965028' },
  { pos: [-8.9, 0.09, 2.2], scale: [0.48, 0.26, 0.4], rot: [0.15, 2.1, 0.05], color: '#A35A2D' },
  { pos: [9.4, 0.1, -2.5], scale: [0.55, 0.28, 0.45], rot: [-0.1, 0.8, 0.12], color: '#8A4823' },
  { pos: [-5.1, 0.07, 6.2], scale: [0.28, 0.16, 0.24], rot: [0.1, 0.9, 0.2], color: '#9A5428' },
  { pos: [5.6, 0.07, -6.1], scale: [0.32, 0.18, 0.26], rot: [-0.1, 1.8, 0.05], color: '#A65D30' },
];

interface CraterSpec {
  pos: [number, number, number];
  radius: number;
}

const CRATERS: ReadonlyArray<CraterSpec> = [
  { pos: [-9.2, 0.01, -9.8], radius: 2.3 },
  { pos: [10.4, 0.01, 4.6], radius: 1.8 },
  { pos: [-11.5, 0.01, 4.5], radius: 1.65 },
  { pos: [7.8, 0.01, -10.8], radius: 2.0 },
  { pos: [-4.2, 0.01, 11.4], radius: 1.55 },
];

export function Terrain({
  ochreTexture,
  onTerrainClick,
}: {
  ochreTexture: THREE.CanvasTexture;
  onTerrainClick: () => void;
}) {
  const skyTexture = useMemo(() => createSkyTexture(), []);
  const craterDiskTexture = useMemo(() => createCraterDiskTexture(), []);

  const terrainGeo = useMemo(() => {
    const geo = new THREE.PlaneGeometry(110, 110, 72, 72);
    geo.rotateX(-Math.PI / 2);
    const posAttr = geo.attributes.position as THREE.BufferAttribute;
    const colors = new Float32Array(posAttr.count * 3);
    const baseColor = new THREE.Color('#D1976B');
    const shadeColor = new THREE.Color('#A8683C');
    const warmColor = new THREE.Color('#DDA77A');
    const tmp = new THREE.Color();

    for (let i = 0; i < posAttr.count; i += 1) {
      const x = posAttr.getX(i);
      const z = posAttr.getZ(i);
      const y = createTerrainHeight(x, z);
      posAttr.setY(i, y);

      const n = 0.5 + 0.5 * Math.sin(x * 0.21 + z * 0.16);
      const distFade = THREE.MathUtils.clamp(Math.hypot(x, z) / 30, 0, 1);
      tmp.copy(baseColor).lerp(warmColor, n * 0.35).lerp(shadeColor, distFade * 0.48);
      colors[i * 3] = tmp.r;
      colors[i * 3 + 1] = tmp.g;
      colors[i * 3 + 2] = tmp.b;
    }

    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    return geo;
  }, []);

  const rockGeo = useMemo(() => new THREE.DodecahedronGeometry(0.65, 1), []);
  const craterGeo = useMemo(() => new THREE.CircleGeometry(1, 32), []);
  const skyGeo = useMemo(() => new THREE.SphereGeometry(68, 24, 20), []);

  useEffect(() => {
    return () => {
      skyTexture.dispose();
      craterDiskTexture.dispose();
      terrainGeo.dispose();
      rockGeo.dispose();
      craterGeo.dispose();
      skyGeo.dispose();
    };
  }, [skyTexture, craterDiskTexture, terrainGeo, rockGeo, craterGeo, skyGeo]);

  return (
    <group>
      {/* Warm dusk sky dome */}
      <mesh geometry={skyGeo} scale={[-1, 1, 1]} frustumCulled={false}>
        <meshBasicMaterial map={skyTexture} side={THREE.BackSide} depthWrite={false} fog={false} />
      </mesh>

      {/* Main planetary terrain with organic dusty Mars noise */}
      <mesh
        geometry={terrainGeo}
        receiveShadow
        onClick={(e) => {
          e.stopPropagation();
          onTerrainClick();
        }}
      >
        <meshStandardMaterial
          map={ochreTexture}
          vertexColors
          roughness={0.95}
          metalness={0.02}
        />
      </mesh>

      {/* Subtle colony ground shadow halo */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.02, 0]}>
        <ringGeometry args={[2.2, 8.9, 6]} />
        <meshBasicMaterial
          color="#5c2d14"
          transparent
          opacity={0.22}
          depthWrite={false}
        />
      </mesh>

      {/* Flush recessed gradient crater disks (zero floating torus donuts) */}
      {CRATERS.map((crater, idx) => (
        <mesh
          key={idx}
          geometry={craterGeo}
          position={crater.pos}
          rotation={[-Math.PI / 2, 0, 0]}
          scale={crater.radius}
        >
          <meshBasicMaterial
            map={craterDiskTexture}
            transparent
            depthWrite={false}
          />
        </mesh>
      ))}

      {/* Rounded low-poly ochre boulders & pebbles */}
      {ROCKS.map((rock, idx) => (
        <mesh
          key={idx}
          geometry={rockGeo}
          position={rock.pos}
          scale={rock.scale}
          rotation={rock.rot}
          castShadow
          receiveShadow
        >
          <meshStandardMaterial color={rock.color} roughness={0.92} metalness={0.02} />
        </mesh>
      ))}
    </group>
  );
}
