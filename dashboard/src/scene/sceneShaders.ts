import { useEffect, useMemo } from 'react';
import * as THREE from 'three';

/**
 * Shaders for the art scene. Everything here works in display space: colours go to the screen
 * exactly as written, with no lights, tone mapping or gamma conversion, so the rendered artwork
 * keeps its own colours and the ground around it is graded to match.
 */

/** Seconds since start, shared by every animated material. Frozen when motion is reduced. */
export const sceneTime: THREE.IUniform<number> = { value: 0 };
/** Distance from the camera to the point it orbits. Haze is measured from there. */
export const orbitDistance: THREE.IUniform<number> = { value: 30 };

/** A colour as three numbers in display space, skipping three's conversion to linear. */
export function displayColor(hex: string): THREE.Color {
  return new THREE.Color(hex).convertLinearToSRGB();
}

export function useDisposable<T extends { dispose: () => void }>(create: () => T, deps: unknown[]): T {
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const value = useMemo(create, deps);
  useEffect(() => () => value.dispose(), [value]);
  return value;
}

/** Dusk seen through dust: warm ground near the viewer, cooling to slate with distance. */
const DUSK = /* glsl */ `
uniform float uOrbitDistance;
vec3 duskGround(float viewDistance) {
  float q = (viewDistance - uOrbitDistance) / uOrbitDistance;
  vec3 c = mix(vec3(0.510, 0.267, 0.130), vec3(0.671, 0.388, 0.212), smoothstep(-0.25, -0.11, q));
  c = mix(c, vec3(0.796, 0.541, 0.345), smoothstep(-0.13, 0.0, q));
  c = mix(c, vec3(0.608, 0.420, 0.314), smoothstep(0.02, 0.14, q));
  c = mix(c, vec3(0.263, 0.278, 0.337), smoothstep(0.09, 0.32, q));
  c = mix(c, vec3(0.173, 0.208, 0.278), smoothstep(0.28, 0.56, q));
  return c;
}
float duskHaze(float viewDistance) {
  return smoothstep(0.05, 0.36, (viewDistance - uOrbitDistance) / uOrbitDistance);
}
`;

const LIGHT = /* glsl */ `
const vec3 KEY_DIRECTION = vec3(-0.52, 0.66, 0.54);
`;

export function createGroundMaterial(dust: THREE.Texture): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uDust: { value: dust }, uOrbitDistance: orbitDistance },
    vertexShader: /* glsl */ `
      varying vec3 vWorld;
      varying vec3 vNormalW;
      varying float vDistance;
      void main() {
        vec4 world = modelMatrix * vec4(position, 1.0);
        vec4 view = viewMatrix * world;
        vWorld = world.xyz;
        vNormalW = normal;
        vDistance = length(view.xyz);
        gl_Position = projectionMatrix * view;
      }`,
    fragmentShader: /* glsl */ `
      ${DUSK}
      ${LIGHT}
      uniform sampler2D uDust;
      varying vec3 vWorld;
      varying vec3 vNormalW;
      varying float vDistance;
      void main() {
        vec2 p = vWorld.xz;
        float haze = duskHaze(vDistance);
        vec3 colour = duskGround(vDistance);

        // Two octaves of the same tile at unrelated scales and angles, so it never visibly repeats.
        vec2 turned = vec2(p.x * 0.8 - p.y * 0.6, p.x * 0.6 + p.y * 0.8);
        vec4 broad = texture2D(uDust, p * 0.021);
        vec4 fine = texture2D(uDust, turned * 0.117);
        float drift = broad.r * 0.65 + fine.r * 0.35 - 0.5;
        float grain = fine.g - 0.5;

        vec3 bumped = normalize(vNormalW + vec3(fine.b - 0.5, 0.0, fine.a - 0.5) * 0.34);
        float light = clamp(dot(bumped, normalize(KEY_DIRECTION)) / 0.66, 0.3, 1.5);
        float relief = 1.0 + (light - 1.0) * 0.72 * (1.0 - haze * 0.72);
        relief += (drift * 0.34 + grain * 0.1) * (1.0 - haze * 0.8);

        // Trodden, slightly darker ground under the colony.
        float plaza = 1.0 - smoothstep(4.0, 15.0, length(p));
        colour *= relief * mix(1.03, 0.97, plaza);
        gl_FragColor = vec4(colour, 1.0);
      }`,
  });
}

/** Matte solid with one warm key, cool sky fill and a soft highlight: the look of the artwork. */
export function createClayMaterial(options: {
  color: string;
  glow?: number;
  gloss?: number;
  /** How much the dusk haze swallows it with distance. Buildings stay clear, like the artwork. */
  haze?: number;
}): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: displayColor(options.color) },
      uGlow: { value: options.glow ?? 0 },
      uGloss: { value: options.gloss ?? 0 },
      uHaze: { value: options.haze ?? 0 },
      uOrbitDistance: orbitDistance,
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormalW;
      varying vec3 vToCamera;
      varying float vDistance;
      varying float vHeight;
      void main() {
        #ifdef USE_INSTANCING
          mat4 model = modelMatrix * instanceMatrix;
        #else
          mat4 model = modelMatrix;
        #endif
        vec4 world = model * vec4(position, 1.0);
        vec3 scale2 = vec3(dot(model[0].xyz, model[0].xyz), dot(model[1].xyz, model[1].xyz), dot(model[2].xyz, model[2].xyz));
        vNormalW = normalize(mat3(model) * (normal / scale2));
        vToCamera = cameraPosition - world.xyz;
        vDistance = length(vToCamera);
        vHeight = world.y;
        gl_Position = projectionMatrix * viewMatrix * world;
      }`,
    fragmentShader: /* glsl */ `
      ${DUSK}
      ${LIGHT}
      uniform vec3 uColor;
      uniform float uGlow;
      uniform float uGloss;
      uniform float uHaze;
      varying vec3 vNormalW;
      varying vec3 vToCamera;
      varying float vDistance;
      varying float vHeight;
      void main() {
        vec3 n = normalize(vNormalW);
        vec3 key = normalize(KEY_DIRECTION);
        vec3 eye = normalize(vToCamera);
        float wrap = clamp((dot(n, key) + 0.25) / 1.25, 0.0, 1.0);
        float sky = 0.5 + 0.5 * n.y;
        vec3 light = vec3(1.0, 0.93, 0.83) * wrap * 0.82 + mix(vec3(0.34, 0.2, 0.13), vec3(0.42, 0.46, 0.56), sky) * 0.72;
        vec3 colour = uColor * light;
        colour *= mix(0.72, 1.0, smoothstep(0.0, 0.5, vHeight));
        colour += pow(max(dot(n, normalize(key + eye)), 0.0), 40.0) * uGloss;
        colour = mix(colour, uColor, uGlow);
        gl_FragColor = vec4(mix(colour, duskGround(vDistance), duskHaze(vDistance) * uHaze), 1.0);
      }`,
  });
}

/**
 * A cutout that stands on the ground and always faces the camera squarely, so the artwork is never
 * skewed. The picture's depth is taken from the front of its base: the ground can't slice through
 * it, while rocks and dunes nearer the viewer still pass in front.
 */
export function createSpriteMaterial(map: THREE.Texture | null, lift: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uMap: { value: map },
      uOpacity: { value: 1 },
      uLift: { value: lift },
      uBrightness: { value: 1 },
    },
    transparent: true,
    depthWrite: false,
    vertexShader: /* glsl */ `
      uniform float uLift;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        vec4 front = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        front.z += uLift;
        vec4 clip = projectionMatrix * front;
        gl_Position.z = clip.z / clip.w * gl_Position.w;
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      uniform float uOpacity;
      uniform float uBrightness;
      varying vec2 vUv;
      void main() {
        vec4 texel = texture2D(uMap, vUv, -0.6);
        float alpha = texel.a * uOpacity;
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(texel.rgb * uBrightness, alpha);
      }`,
  });
}

export type RingStyle =
  | 'none'
  | 'queued'
  | 'briefing'
  | 'working'
  | 'blocked'
  | 'verifying'
  | 'returning'
  | 'done'
  | 'partial';

const RING_MODE: Readonly<Record<RingStyle, number>> = {
  none: 0,
  queued: 1,
  briefing: 2,
  working: 3,
  blocked: 4,
  verifying: 5,
  returning: 6,
  done: 7,
  partial: 8,
};

/** Half the size of a ground decal, measured in base radii. */
export const DECAL_EXTENT = 2.4;

/** Contact shadow, status glow, status ring and selection ring, all in one ground decal. */
export function createSectorDecalMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: sceneTime,
      uColor: { value: new THREE.Color() },
      uMode: { value: 0 },
      uGlow: { value: 0.2 },
      uSelected: { value: 0 },
      uShadowSide: { value: new THREE.Vector2(1, 0) },
    },
    transparent: true,
    premultipliedAlpha: true,
    depthWrite: false,
    vertexShader: /* glsl */ `
      varying vec2 vPoint;
      void main() {
        vPoint = (uv * 2.0 - 1.0) * ${DECAL_EXTENT.toFixed(2)};
        vPoint.y = -vPoint.y;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uColor;
      uniform float uMode;
      uniform float uGlow;
      uniform float uSelected;
      uniform vec2 uShadowSide;
      varying vec2 vPoint;

      float band(float r, float at, float halfWidth) {
        float soft = fwidth(r) * 1.1;
        return 1.0 - smoothstep(halfWidth - soft, halfWidth + soft, abs(r - at));
      }
      float dashes(float turn, float count, float fill) {
        float x = abs(fract(turn * count) - 0.5) * 2.0;
        float soft = fwidth(turn * count) * 2.0;
        // The angle jumps from 1 to 0 on one spoke, where its derivative explodes.
        soft = min(soft, 0.2);
        return 1.0 - smoothstep(fill - soft, fill + soft, x);
      }
      vec4 over(vec4 top, vec4 bottom) { return top + bottom * (1.0 - top.a); }
      vec4 paint(vec3 colour, float alpha) { return vec4(colour * alpha, alpha); }

      void main() {
        float r = length(vPoint);
        float turn = atan(vPoint.y, vPoint.x) / 6.2831853 + 0.5;
        float beat = 0.5 + 0.5 * sin(uTime * 6.2831853);
        float breath = 0.5 + 0.5 * sin(uTime * 2.6);

        // Shadow pools under the base and leans away from the key light.
        float contact = 1.0 - smoothstep(0.82, 1.34, r);
        float lean = 1.0 - smoothstep(0.55, 1.75, length((vPoint - uShadowSide * 0.34) * vec2(1.0, 1.08)));
        vec4 result = paint(vec3(0.13, 0.055, 0.025), max(contact * 0.62, lean * 0.44));

        float glow = uGlow;
        if (uMode == 3.0) glow *= 0.78 + 0.32 * breath;
        if (uMode == 4.0) glow *= 0.7 + 0.45 * beat;
        float halo = exp(-pow(max(r - 0.9, 0.0) * 1.75, 2.0)) * (1.0 - smoothstep(1.9, ${DECAL_EXTENT.toFixed(2)}, r));
        result = over(paint(uColor, halo * glow), result);

        float ring = 0.0;
        if (uMode == 1.0) ring = band(r, 1.2, 0.014) * dashes(turn, 30.0, 0.42) * 0.85;
        else if (uMode == 2.0 || uMode == 6.0) {
          float way = uMode == 2.0 ? 1.0 : -1.0;
          float comet = fract(turn * way - uTime * 0.32);
          ring = band(r, 1.2, 0.012 + 0.02 * comet) * (0.32 + 0.68 * pow(comet, 2.5));
        }
        else if (uMode == 3.0) ring = band(r, 1.2, 0.026);
        else if (uMode == 4.0) {
          float ripple = fract(uTime * 0.55);
          ring = max(
            band(r, 1.2, 0.05) * (0.72 + 0.28 * beat),
            band(r, 1.2 + ripple * 0.95, 0.022) * (1.0 - ripple) * 0.85
          );
        }
        else if (uMode == 5.0) {
          float sweep = fract(turn - uTime * 0.22);
          float wedge = pow(sweep, 7.0) * 0.5 * smoothstep(0.7, 1.18, r) * (1.0 - step(1.2, r));
          ring = max(band(r, 1.2, 0.03) * dashes(turn - uTime * 0.05, 12.0, 0.6), wedge);
        }
        else if (uMode == 7.0) ring = band(r, 1.2, 0.018) * 0.95;
        else if (uMode == 8.0) ring = band(r, 1.2, 0.03) * dashes(turn, 8.0, 0.5);
        result = over(paint(mix(uColor, vec3(1.0), 0.16), clamp(ring, 0.0, 1.0)), result);

        result = over(paint(vec3(0.973, 0.98, 0.988), band(r, 1.36, 0.02) * uSelected), result);
        gl_FragColor = result;
      }`,
  });
}

export function setRingStyle(material: THREE.ShaderMaterial, style: RingStyle): void {
  material.uniforms.uMode!.value = RING_MODE[style];
}

/** Dashed light laid along the ground between the hub and a sector. */
export function createPathMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: sceneTime,
      uColor: { value: new THREE.Color() },
      uOpacity: { value: 0.3 },
      /** Dash speed in world units per second; negative runs back to the hub. */
      uFlow: { value: 0 },
      uWeight: { value: 1 },
      uLength: { value: 1 },
    },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uColor;
      uniform float uOpacity;
      uniform float uFlow;
      uniform float uWeight;
      uniform float uLength;
      varying vec2 vUv;
      const float PERIOD = 0.42;
      const float DASH = 0.12;
      void main() {
        // vUv.x is distance along the path, vUv.y distance from its centre line, in world units.
        float along = mod(vUv.x - uTime * uFlow, PERIOD) - PERIOD * 0.5;
        float reach = length(vec2(max(abs(along) - DASH, 0.0), vUv.y));
        float halfWidth = 0.036 * uWeight;
        float soft = fwidth(vUv.y) + 0.004;
        float dash = 1.0 - smoothstep(halfWidth - soft, halfWidth + soft, reach);
        float glow = exp(-vUv.y * vUv.y * 90.0) * 0.26;
        float ends = smoothstep(0.0, 0.35, vUv.x) * smoothstep(0.0, 0.35, uLength - vUv.x);
        gl_FragColor = vec4(mix(uColor, vec3(1.0), dash * 0.12), max(dash, glow) * uOpacity * ends);
      }`,
  });
}

/** Soft column of light rising from a blocked sector. */
export function createBeamMaterial(color: string): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: sceneTime, uColor: { value: displayColor(color) }, uLift: { value: 0.4 } },
    transparent: true,
    depthWrite: false,
    vertexShader: /* glsl */ `
      uniform float uLift;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        vec4 front = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        front.z += uLift;
        vec4 clip = projectionMatrix * front;
        gl_Position.z = clip.z / clip.w * gl_Position.w;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uColor;
      varying vec2 vUv;
      void main() {
        float beat = 0.5 + 0.5 * sin(uTime * 6.2831853);
        float x = abs(vUv.x - 0.5) * 2.0;
        float halfWidth = mix(0.98, 0.5, vUv.y);
        float core = 1.0 - smoothstep(halfWidth * 0.25, halfWidth, x);
        float rise = smoothstep(0.0, 0.12, vUv.y) * (1.0 - smoothstep(0.5, 1.0, vUv.y));
        gl_FragColor = vec4(mix(uColor, vec3(1.0, 0.93, 0.74), core * core * 0.4), core * rise * (0.5 + 0.22 * beat));
      }`,
  });
}

/** Horizontal scan ring that travels up and down a building being verified. */
export function createScanMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    // Height is a uniform, not a mesh position, so moving the ring never changes its draw order.
    uniforms: { uOpacity: { value: 1 }, uHeight: { value: 1 } },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      uniform float uHeight;
      varying float vAcross;
      void main() {
        vAcross = uv.y;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position + vec3(0.0, uHeight, 0.0), 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform float uOpacity;
      varying float vAcross;
      void main() {
        float x = abs(vAcross - 0.5) * 2.0;
        float core = 1.0 - smoothstep(0.1, 0.32, x);
        float glow = pow(1.0 - x, 2.0) * 0.5;
        gl_FragColor = vec4(mix(vec3(0.22, 0.74, 0.97), vec3(0.88, 0.98, 1.0), core), max(core, glow) * uOpacity);
      }`,
  });
}

/** Faint pulsing dome that holds a building's place while its picture loads. */
export function createGhostMaterial(color: string): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: sceneTime, uColor: { value: displayColor(color) } },
    transparent: true,
    depthWrite: false,
    depthTest: false,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uColor;
      varying vec2 vUv;
      void main() {
        vec2 p = vec2(vUv.x * 2.0 - 1.0, vUv.y);
        float dome = 1.0 - smoothstep(0.62, 0.94, length(p));
        float edge = smoothstep(0.35, 0.85, length(p));
        float pulse = 0.7 + 0.3 * sin(uTime * 3.4);
        gl_FragColor = vec4(mix(vec3(0.1, 0.12, 0.17), uColor, 0.25 + 0.5 * edge), dome * 0.62 * pulse);
      }`,
  });
}

/** Round, softly twinkling particles that keep a steady size on screen as they drift. */
export function createDustMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: sceneTime, uPixelRatio: { value: 1 } },
    transparent: true,
    depthWrite: false,
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uPixelRatio;
      attribute float aSeed;
      varying float vAlpha;
      void main() {
        vec3 p = position;
        p.x += sin(uTime * 0.11 + aSeed * 6.283) * 0.9;
        p.y += sin(uTime * 0.17 + aSeed * 12.566) * 0.35;
        p.z += cos(uTime * 0.09 + aSeed * 9.42) * 0.7;
        vec4 view = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * view;
        gl_PointSize = (1.6 + aSeed * 2.4) * uPixelRatio;
        vAlpha = 0.16 + 0.3 * (0.5 + 0.5 * sin(uTime * 0.6 + aSeed * 31.4));
      }`,
    fragmentShader: /* glsl */ `
      varying float vAlpha;
      void main() {
        float r = length(gl_PointCoord - 0.5) * 2.0;
        gl_FragColor = vec4(1.0, 0.92, 0.78, (1.0 - smoothstep(0.2, 1.0, r)) * vAlpha);
      }`,
  });
}

/** Soft round shadow for bots and boulders. */
export function createBlobShadowMaterial(opacity: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uOpacity: { value: opacity } },
    transparent: true,
    depthWrite: false,
    vertexShader: /* glsl */ `
      varying vec2 vPoint;
      void main() {
        vPoint = uv * 2.0 - 1.0;
        #ifdef USE_INSTANCING
          gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        #else
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        #endif
      }`,
    fragmentShader: /* glsl */ `
      uniform float uOpacity;
      varying vec2 vPoint;
      void main() {
        float a = 1.0 - smoothstep(0.15, 1.0, length(vPoint));
        gl_FragColor = vec4(0.13, 0.055, 0.025, a * uOpacity);
      }`,
  });
}
