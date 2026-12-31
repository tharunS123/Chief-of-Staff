import { useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { GroundPoint } from './placement';
import {
  createBlobShadowMaterial,
  createClayMaterial,
  createGroundMaterial,
  useDisposable,
} from './sceneShaders';
import { createDustTexture } from './textures';

interface Crater extends GroundPoint {
  radius: number;
  depth: number;
}

/** Deterministic 0..1 sequence, so the landscape is the same on every load. */
function createSequence(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 16807) % 2147483647;
    return (state - 1) / 2147483646;
  };
}

const CRATER_ANGLES: ReadonlyArray<readonly [angle: number, out: number, radius: number]> = [
  [0.42, 3.4, 2.3],
  [2.62, 3.1, 1.7],
  [3.65, 4.6, 2.7],
  [5.75, 5.2, 2.4],
  [1.75, 5.4, 2.1],
  [4.9, 9.5, 3.4],
];

function createCraters(clearRadius: number): Crater[] {
  return CRATER_ANGLES.map(([angle, out, radius]) => ({
    x: Math.cos(angle) * (clearRadius + out),
    z: Math.sin(angle) * (clearRadius + out),
    radius,
    depth: radius * 0.2,
  }));
}

function createHeightAt(clearRadius: number, craters: ReadonlyArray<Crater>) {
  return (x: number, z: number): number => {
    const r = Math.hypot(x, z);
    const open = THREE.MathUtils.smoothstep(r, clearRadius, clearRadius + 12);
    let y =
      (Math.sin(x * 0.17 + 1.3) * Math.cos(z * 0.13) * 0.5 +
        Math.sin(x * 0.33 + z * 0.27) * 0.22 +
        Math.cos(z * 0.21 - x * 0.09) * 0.3) *
      open;
    // Low ridges rolling away into the haze.
    const far = THREE.MathUtils.smoothstep(r, clearRadius + 10, clearRadius + 46);
    y += Math.max(0, Math.sin(x * 0.075 + 0.6) + Math.cos(z * 0.09 + x * 0.03)) * 2.1 * far;
    for (const crater of craters) {
      const d = Math.hypot(x - crater.x, z - crater.z) / crater.radius;
      if (d > 1.7) continue;
      const bowl = d < 1 ? (d * d - 1) * crater.depth : 0;
      const rim = Math.exp(-(((d - 1.03) / 0.2) ** 2)) * crater.depth * 0.55;
      y += bowl + rim;
    }
    return y;
  };
}

/** Rings of vertices, fine near the colony and coarse towards the horizon. */
function createGroundGeometry(heightAt: (x: number, z: number) => number, clearRadius: number) {
  const segments = 176;
  const radii = [0];
  while (radii[radii.length - 1]! < 420) {
    const r = radii[radii.length - 1]!;
    radii.push(r + (r < clearRadius - 1 ? 2 : r < clearRadius + 10 ? 0.32 : r * 0.05));
  }
  const count = radii.length * (segments + 1);
  const positions = new Float32Array(count * 3);
  const normals = new Float32Array(count * 3);
  const index: number[] = [];
  const normal = new THREE.Vector3();
  radii.forEach((r, ring) => {
    for (let s = 0; s <= segments; s += 1) {
      const angle = (s / segments) * Math.PI * 2;
      const x = Math.cos(angle) * r;
      const z = Math.sin(angle) * r;
      const i = (ring * (segments + 1) + s) * 3;
      const step = 0.08;
      normal
        .set(
          heightAt(x - step, z) - heightAt(x + step, z),
          step * 2,
          heightAt(x, z - step) - heightAt(x, z + step),
        )
        .normalize();
      positions[i] = x;
      positions[i + 1] = heightAt(x, z);
      positions[i + 2] = z;
      normals[i] = normal.x;
      normals[i + 1] = normal.y;
      normals[i + 2] = normal.z;
      if (ring > 0 && s < segments) {
        const outer = ring * (segments + 1) + s;
        const inner = outer - segments - 1;
        index.push(inner, inner + 1, outer, outer, inner + 1, outer + 1);
      }
    }
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geometry.setIndex(index);
  return geometry;
}

/** A weathered boulder: a ball knocked out of shape, shaded smoothly like the artwork's clay. */
function createRockGeometry(): THREE.BufferGeometry {
  const ball = new THREE.IcosahedronGeometry(1, 4);
  ball.deleteAttribute('uv');
  ball.deleteAttribute('normal');
  // Shared corners are what make the shading smooth.
  const geometry = mergeVertices(ball);
  ball.dispose();
  const position = geometry.getAttribute('position');
  const v = new THREE.Vector3();
  for (let i = 0; i < position.count; i += 1) {
    v.fromBufferAttribute(position, i);
    const dent =
      0.86 +
      0.13 * Math.sin(v.x * 3.1 + v.y * 2.3) +
      0.1 * Math.sin(v.y * 4.7 - v.z * 3.3) +
      0.05 * Math.sin(v.z * 8.1 + v.x * 6.2) +
      0.025 * Math.sin(v.x * 15.3 - v.y * 12.7);
    v.multiplyScalar(dent);
    position.setXYZ(i, v.x, v.y, v.z);
  }
  geometry.computeVertexNormals();
  return geometry;
}

interface Rock extends GroundPoint {
  y: number;
  size: number;
  squash: number;
  spin: number;
}

function createRocks(
  clearRadius: number,
  heightAt: (x: number, z: number) => number,
  keepClear: ReadonlyArray<GroundPoint>,
): Rock[] {
  const next = createSequence(4242);
  const rocks: Rock[] = [];
  const add = (r: number, size: number) => {
    const angle = next() * Math.PI * 2;
    const x = Math.cos(angle) * r;
    const z = Math.sin(angle) * r;
    if (keepClear.some((p) => Math.hypot(p.x - x, p.z - z) < 2.7 + size)) return;
    rocks.push({ x, z, y: heightAt(x, z), size, squash: 0.55 + next() * 0.25, spin: next() * 6.28 });
  };
  for (let i = 0; i < 26; i += 1) add(clearRadius + 2 + next() * 22, 0.3 + next() ** 2 * 0.75);
  for (let i = 0; i < 110; i += 1) add(4 + next() * (clearRadius + 16), 0.05 + next() ** 3 * 0.16);
  return rocks;
}

/** Mars at dusk. `sites` are the building plots, kept free of rocks and dunes. */
export function Terrain({ sites }: { sites: ReadonlyArray<GroundPoint> }) {
  const rocksRef = useRef<THREE.InstancedMesh>(null);
  const rockShadowsRef = useRef<THREE.InstancedMesh>(null);

  const clearRadius = useMemo(
    () => sites.reduce((max, site) => Math.max(max, Math.hypot(site.x, site.z)), 6) + 2.6,
    [sites],
  );
  const landscape = useMemo(() => {
    const heightAt = createHeightAt(clearRadius, createCraters(clearRadius));
    return { heightAt, rocks: createRocks(clearRadius, heightAt, sites) };
  }, [clearRadius, sites]);

  const groundGeometry = useDisposable(
    () => createGroundGeometry(landscape.heightAt, clearRadius),
    [landscape, clearRadius],
  );
  const rockGeometry = useDisposable(createRockGeometry, []);
  const dust = useDisposable(createDustTexture, []);
  const groundMaterial = useDisposable(() => createGroundMaterial(dust), [dust]);
  const rockMaterial = useDisposable(() => createClayMaterial({ color: '#B4703F', haze: 0.85 }), []);
  const shadowMaterial = useDisposable(() => createBlobShadowMaterial(0.5), []);
  const shadowGeometry = useDisposable(() => {
    const geometry = new THREE.PlaneGeometry(2, 2);
    geometry.rotateX(-Math.PI / 2);
    return geometry;
  }, []);

  useLayoutEffect(() => {
    const rocks = rocksRef.current;
    const shadows = rockShadowsRef.current;
    if (!rocks || !shadows) return;
    const dummy = new THREE.Object3D();
    landscape.rocks.forEach((rock, i) => {
      dummy.position.set(rock.x, rock.y + rock.size * rock.squash * 0.35, rock.z);
      dummy.rotation.set(0, rock.spin, 0);
      dummy.scale.set(rock.size, rock.size * rock.squash, rock.size * 0.85);
      dummy.updateMatrix();
      rocks.setMatrixAt(i, dummy.matrix);
      dummy.position.set(rock.x + rock.size * 0.35, rock.y + 0.03, rock.z - rock.size * 0.2);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(rock.size * 1.55, 1, rock.size * 1.25);
      dummy.updateMatrix();
      shadows.setMatrixAt(i, dummy.matrix);
    });
    rocks.instanceMatrix.needsUpdate = true;
    shadows.instanceMatrix.needsUpdate = true;
    rocks.computeBoundingSphere();
    shadows.computeBoundingSphere();
  }, [landscape]);

  const rockCount = landscape.rocks.length;
  return (
    <group>
      <mesh geometry={groundGeometry} material={groundMaterial} />
      <instancedMesh
        key={`shadows-${rockCount}`}
        ref={rockShadowsRef}
        args={[shadowGeometry, shadowMaterial, rockCount]}
        renderOrder={1}
      />
      <instancedMesh
        key={`rocks-${rockCount}`}
        ref={rocksRef}
        args={[rockGeometry, rockMaterial, rockCount]}
      />
    </group>
  );
}
