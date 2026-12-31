import * as THREE from 'three';

export interface ColonyTextureSet {
  ceramic: THREE.CanvasTexture;
  basalt: THREE.CanvasTexture;
  solarPanel: THREE.CanvasTexture;
  dispose: () => void;
}

function makeCanvas(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D | null] {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return [canvas, canvas.getContext('2d')];
}

function configureRepeat(
  tex: THREE.CanvasTexture,
  repeatX: number,
  repeatY: number,
  colorSpace: THREE.ColorSpace = THREE.SRGBColorSpace,
): THREE.CanvasTexture {
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.colorSpace = colorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function createCeramicTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 256);
  if (ctx) {
    ctx.fillStyle = '#EEF2F6';
    ctx.fillRect(0, 0, 256, 256);

    for (let i = 0; i < 1600; i += 1) {
      const x = (i * 73) % 256;
      const y = (i * 151 + Math.floor(i / 4)) % 256;
      ctx.fillStyle = i % 2 === 0 ? 'rgba(203,213,225,0.2)' : 'rgba(255,255,255,0.34)';
      ctx.fillRect(x, y, 2, 2);
    }

    ctx.strokeStyle = 'rgba(100,116,139,0.28)';
    ctx.lineWidth = 2;
    ctx.strokeRect(2, 2, 124, 124);
    ctx.strokeRect(130, 2, 124, 124);
    ctx.strokeRect(2, 130, 124, 124);
    ctx.strokeRect(130, 130, 124, 124);

    ctx.strokeStyle = 'rgba(255,255,255,0.55)';
    ctx.lineWidth = 1;
    ctx.strokeRect(4, 4, 120, 120);
    ctx.strokeRect(132, 4, 120, 120);
    ctx.strokeRect(4, 132, 120, 120);
    ctx.strokeRect(132, 132, 120, 120);

    ctx.fillStyle = 'rgba(71,85,105,0.42)';
    const rivets: ReadonlyArray<[number, number]> = [
      [10, 10], [118, 10], [10, 118], [118, 118],
      [138, 10], [246, 10], [138, 118], [246, 118],
      [10, 138], [118, 138], [10, 246], [118, 246],
      [138, 138], [246, 138], [138, 246], [246, 246],
    ];
    for (const [rx, ry] of rivets) {
      ctx.beginPath();
      ctx.arc(rx, ry, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  return configureRepeat(new THREE.CanvasTexture(canvas), 1, 1);
}

/**
 * Mid-dark slate basalt deck (#334052 base, #47576e seams) tuned so hex tops
 * show crisp panel readability instead of crushing to pitch-black.
 */
function createBasaltTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 256);
  if (ctx) {
    ctx.fillStyle = '#334052';
    ctx.fillRect(0, 0, 256, 256);

    // Soft stone mottling
    for (let i = 0; i < 160; i += 1) {
      const x = (i * 97 + 13) % 256;
      const y = (i * 61 + 29) % 256;
      const r = 10 + (i % 24);
      ctx.fillStyle = i % 2 === 0 ? 'rgba(71,87,110,0.22)' : 'rgba(30,41,59,0.24)';
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Etched modular grid seams
    ctx.strokeStyle = '#47576e';
    ctx.lineWidth = 2;
    for (let g = 0; g <= 256; g += 32) {
      ctx.beginPath();
      ctx.moveTo(g, 0);
      ctx.lineTo(g, 256);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(0, g);
      ctx.lineTo(256, g);
      ctx.stroke();
    }

    // Subtle concentric bevel panel accent
    ctx.strokeStyle = 'rgba(148,163,184,0.22)';
    ctx.lineWidth = 2;
    ctx.strokeRect(32, 32, 192, 192);
    ctx.strokeRect(80, 80, 96, 96);

    // Fine mineral speckle
    for (let i = 0; i < 700; i += 1) {
      const x = (i * 41) % 256;
      const y = (i * 113) % 256;
      ctx.fillStyle = i % 2 === 0 ? 'rgba(226,232,240,0.08)' : 'rgba(15,23,42,0.12)';
      ctx.fillRect(x, y, 1.5, 1.5);
    }
  }
  return configureRepeat(new THREE.CanvasTexture(canvas), 2, 2);
}

/**
 * Deterministic 2D hash in 0..1.
 */
function hash2(x: number, y: number): number {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

/**
 * Tiling dust for the ground: r = broad drifts, g = grain, b and a = slope for relief shading.
 */
export function createDustTexture(): THREE.DataTexture {
  const size = 256;
  const lattice = (cells: number, salt: number) => (x: number, y: number) => {
    const u = (x / size) * cells;
    const v = (y / size) * cells;
    const x0 = Math.floor(u);
    const y0 = Math.floor(v);
    const fx = u - x0;
    const fy = v - y0;
    const sx = fx * fx * (3 - 2 * fx);
    const sy = fy * fy * (3 - 2 * fy);
    const at = (i: number, j: number) => hash2((i % cells) + salt, (j % cells) + salt * 3.7);
    const top = at(x0, y0) * (1 - sx) + at(x0 + 1, y0) * sx;
    const bottom = at(x0, y0 + 1) * (1 - sx) + at(x0 + 1, y0 + 1) * sx;
    return top * (1 - sy) + bottom * sy;
  };
  const octaves = [4, 8, 16, 32, 64].map((cells, i) => ({ noise: lattice(cells, i + 1), weight: 0.5 ** i }));
  const total = octaves.reduce((sum, octave) => sum + octave.weight, 0);
  const heights = new Float32Array(size * size);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      heights[y * size + x] =
        octaves.reduce((sum, octave) => sum + octave.noise(x, y) * octave.weight, 0) / total;
    }
  }

  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const i = y * size + x;
      const right = heights[y * size + ((x + 1) % size)]!;
      const below = heights[((y + 1) % size) * size + x]!;
      data[i * 4] = Math.max(0, Math.min(255, 128 + (heights[i]! - 0.5) * 520));
      data[i * 4 + 1] = hash2(x + 0.5, y + 7.5) * 255;
      data[i * 4 + 2] = Math.max(0, Math.min(255, 128 - (right - heights[i]!) * 2600));
      data[i * 4 + 3] = Math.max(0, Math.min(255, 128 - (below - heights[i]!) * 2600));
    }
  }

  const tex = new THREE.DataTexture(data, size, size);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

function createSolarPanelTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(128, 128);
  if (ctx) {
    ctx.fillStyle = '#0F1E3A';
    ctx.fillRect(0, 0, 128, 128);

    const grad = ctx.createLinearGradient(0, 0, 128, 128);
    grad.addColorStop(0, 'rgba(56,189,248,0.18)');
    grad.addColorStop(0.5, 'rgba(30,58,138,0.08)');
    grad.addColorStop(1, 'rgba(14,165,233,0.22)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);

    ctx.strokeStyle = 'rgba(148,163,184,0.45)';
    ctx.lineWidth = 2;
    for (let i = 0; i <= 128; i += 32) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i, 128);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(148,163,184,0.32)';
    ctx.lineWidth = 1.5;
    for (let j = 0; j <= 128; j += 16) {
      ctx.beginPath();
      ctx.moveTo(0, j);
      ctx.lineTo(128, j);
      ctx.stroke();
    }
  }
  return configureRepeat(new THREE.CanvasTexture(canvas), 1, 1);
}

export function createColonyTextureSet(): ColonyTextureSet {
  const ceramic = createCeramicTexture();
  const basalt = createBasaltTexture();
  const solarPanel = createSolarPanelTexture();

  return {
    ceramic,
    basalt,
    solarPanel,
    dispose: () => {
      ceramic.dispose();
      basalt.dispose();
      solarPanel.dispose();
    },
  };
}
