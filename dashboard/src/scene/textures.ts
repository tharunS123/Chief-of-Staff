import * as THREE from 'three';

export interface ColonyTextureSet {
  ceramic: THREE.CanvasTexture;
  basalt: THREE.CanvasTexture;
  ochreTerrain: THREE.CanvasTexture;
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
 * Deterministic 2D hash for smooth organic multi-scale Mars dust noise (zero stripes!).
 */
function hash2(x: number, y: number): number {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function createOchreTerrainTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(512, 512);
  if (ctx) {
    // Rich warm base between #b0693c and #8f4f28
    const baseGrad = ctx.createRadialGradient(256, 256, 24, 256, 256, 360);
    baseGrad.addColorStop(0, '#b56e40');
    baseGrad.addColorStop(0.65, '#a15d34');
    baseGrad.addColorStop(1, '#8f4f28');
    ctx.fillStyle = baseGrad;
    ctx.fillRect(0, 0, 512, 512);

    // Broad organic dust clouds (multi-scale soft radial blobs — tile-safe with wrap offsets)
    for (let i = 0; i < 140; i += 1) {
      const cx = hash2(i, 1) * 512;
      const cy = hash2(i, 2) * 512;
      const radius = 26 + hash2(i, 3) * 78;
      const lighter = hash2(i, 4) > 0.45;
      const color = lighter ? 'rgba(202, 130, 82, 0.11)' : 'rgba(112, 56, 24, 0.12)';

      for (const ox of [-512, 0, 512]) {
        for (const oy of [-512, 0, 512]) {
          const px = cx + ox;
          const py = cy + oy;
          if (px + radius < 0 || px - radius > 512 || py + radius < 0 || py - radius > 512) continue;
          const g = ctx.createRadialGradient(px, py, 2, px, py, radius);
          g.addColorStop(0, color);
          g.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(px, py, radius, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    // Fine scattered mineral grain & pebbles
    for (let i = 0; i < 3800; i += 1) {
      const x = hash2(i, 11) * 512;
      const y = hash2(i, 17) * 512;
      const sz = hash2(i, 23) > 0.85 ? 2.6 : 1.5;
      const pick = i % 5;
      if (pick === 0) ctx.fillStyle = 'rgba(228,166,118,0.22)';
      else if (pick === 1 || pick === 2) ctx.fillStyle = 'rgba(98,47,20,0.22)';
      else ctx.fillStyle = 'rgba(166,94,50,0.18)';
      ctx.fillRect(x, y, sz, sz);
    }
  }
  return configureRepeat(new THREE.CanvasTexture(canvas), 6, 6);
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
  const ochreTerrain = createOchreTerrainTexture();
  const solarPanel = createSolarPanelTexture();

  return {
    ceramic,
    basalt,
    ochreTerrain,
    solarPanel,
    dispose: () => {
      ceramic.dispose();
      basalt.dispose();
      ochreTerrain.dispose();
      solarPanel.dispose();
    },
  };
}
