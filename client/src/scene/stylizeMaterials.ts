import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

/* ------------------------------------------------------------------ */
/* Storybook environment                                               */
/* ------------------------------------------------------------------ */

export function setupStorybookEnvironment(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
): { dispose: () => void } {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new RoomEnvironment();
  const envTarget = pmrem.fromScene(envScene, 0.04);

  const previousEnvironment = scene.environment;
  const previousIntensity = scene.environmentIntensity;

  scene.environment = envTarget.texture;
  scene.environmentIntensity = 0.28;

  envScene.dispose();
  pmrem.dispose();

  let disposed = false;
  return {
    dispose: () => {
      if (disposed) return;
      disposed = true;
      if (scene.environment === envTarget.texture) {
        scene.environment = previousEnvironment;
        scene.environmentIntensity = previousIntensity;
      }
      envTarget.dispose();
    },
  };
}

/* ------------------------------------------------------------------ */
/* Small procedural-texture helpers                                    */
/* ------------------------------------------------------------------ */

function makeRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function createCanvas(
  width: number,
  height: number,
): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas context is unavailable');
  return { canvas, ctx };
}

function rgbaFromHex(hex: string, alpha: number): string {
  const value = hex.replace('#', '');
  const full =
    value.length === 3
      ? value
          .split('')
          .map((c) => c + c)
          .join('')
      : value;
  const r = parseInt(full.slice(0, 2), 16);
  const g = parseInt(full.slice(2, 4), 16);
  const b = parseInt(full.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/**
 * Calls `draw` for every wrapped copy of an element near the canvas so the
 * resulting texture tiles seamlessly in both axes.
 */
function drawTiledWrapped(
  size: number,
  x: number,
  y: number,
  radius: number,
  draw: (px: number, py: number) => void,
): void {
  for (let ox = -size; ox <= size; ox += size) {
    for (let oy = -size; oy <= size; oy += size) {
      const px = x + ox;
      const py = y + oy;
      if (px + radius < 0 || px - radius > size) continue;
      if (py + radius < 0 || py - radius > size) continue;
      draw(px, py);
    }
  }
}

function toCanvasTexture(
  canvas: HTMLCanvasElement,
  srgb: boolean,
  repeatX: number,
  repeatY: number,
): THREE.CanvasTexture {
  const texture = new THREE.CanvasTexture(canvas);
  if (srgb) texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(repeatX, repeatY);
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return texture;
}

/* ------------------------------------------------------------------ */
/* Cached procedural textures                                          */
/* ------------------------------------------------------------------ */

let grassTexture: THREE.CanvasTexture | null = null;
let sandTexture: THREE.CanvasTexture | null = null;
let woodTexture: THREE.CanvasTexture | null = null;
let furTexture: THREE.CanvasTexture | null = null;
let furBumpTexture: THREE.CanvasTexture | null = null;
let stuccoTexture: THREE.CanvasTexture | null = null;

export function getGrassTexture(): THREE.CanvasTexture {
  if (grassTexture) return grassTexture;
  const size = 256;
  const { canvas, ctx } = createCanvas(size, size);
  const rng = makeRng(90417);

  ctx.fillStyle = '#8ed064';
  ctx.fillRect(0, 0, size, size);

  // Soft watercolor dabs in sunlit spring greens.
  const dabPalette = ['#a8e078', '#7cc85c', '#b9e88a', '#6fc25a', '#9cdb70', '#c9ed9b', '#83d476'];
  for (let i = 0; i < 95; i += 1) {
    const x = rng() * size;
    const y = rng() * size;
    const radius = 12 + rng() * 30;
    const color = dabPalette[Math.floor(rng() * dabPalette.length)];
    const alpha = 0.2 + rng() * 0.24;
    const start = rgbaFromHex(color, alpha);
    const end = rgbaFromHex(color, 0);
    drawTiledWrapped(size, x, y, radius + 2, (px, py) => {
      const gradient = ctx.createRadialGradient(px, py, 0, px, py, radius);
      gradient.addColorStop(0, start);
      gradient.addColorStop(1, end);
      ctx.fillStyle = gradient;
      ctx.beginPath();
      ctx.arc(px, py, radius, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  // Tiny individual grass strokes for painterly detail.
  for (let i = 0; i < 620; i += 1) {
    const x = rng() * size;
    const y = rng() * size;
    const length = 4 + rng() * 8;
    const lean = (rng() - 0.5) * 4.5;
    const light = rng() > 0.44;
    const alpha = 0.18 + rng() * 0.28;
    const lineWidth = 0.8 + rng() * 0.9;
    const strokeColor = light
      ? `rgba(220, 246, 162, ${alpha})`
      : `rgba(61, 132, 57, ${alpha})`;
    drawTiledWrapped(size, x, y, 18, (px, py) => {
      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = lineWidth;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.quadraticCurveTo(px + lean * 0.35, py - length * 0.55, px + lean, py - length);
      ctx.stroke();
    });
  }

  grassTexture = toCanvasTexture(canvas, true, 4, 4);
  return grassTexture;
}

export function getSandTexture(): THREE.CanvasTexture {
  if (sandTexture) return sandTexture;
  const size = 256;
  const { canvas, ctx } = createCanvas(size, size);
  const rng = makeRng(31193);

  ctx.fillStyle = '#f3d795';
  ctx.fillRect(0, 0, size, size);

  // Soft sun-warmed patches.
  const patchPalette = ['#f8e4af', '#efd08b', '#fbeabc', '#ecc984', '#f6dfa2'];
  for (let i = 0; i < 90; i += 1) {
    const x = rng() * size;
    const y = rng() * size;
    const radius = 14 + rng() * 28;
    const color = patchPalette[Math.floor(rng() * patchPalette.length)];
    const alpha = 0.14 + rng() * 0.2;
    const start = rgbaFromHex(color, alpha);
    const end = rgbaFromHex(color, 0);
    drawTiledWrapped(size, x, y, radius + 2, (px, py) => {
      const gradient = ctx.createRadialGradient(px, py, 0, px, py, radius);
      gradient.addColorStop(0, start);
      gradient.addColorStop(1, end);
      ctx.fillStyle = gradient;
      ctx.beginPath();
      ctx.arc(px, py, radius, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  // Gentle wind ripples: horizontally periodic sine ridges, wrapped vertically.
  for (let band = 0; band < 17; band += 1) {
    const baseY = (band + 0.5) * (size / 17) + (rng() - 0.5) * 4;
    const cycles = 2 + Math.floor(rng() * 3);
    const amp = 2 + rng() * 3.2;
    const phase = rng() * Math.PI * 2;
    const lineWidth = 1.1 + rng() * 1.2;
    const light = rng() > 0.38;
    for (const shift of [-size, 0, size]) {
      // Slightly darker trough under the light crest.
      if (light) {
        ctx.strokeStyle = 'rgba(214, 176, 112, 0.2)';
        ctx.lineWidth = lineWidth;
        ctx.beginPath();
        for (let x = 0; x <= size; x += 4) {
          const y =
            baseY + shift + 1.7 + Math.sin((Math.PI * 2 * cycles * x) / size + phase) * amp;
          if (x === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
      ctx.strokeStyle = light ? 'rgba(255, 247, 216, 0.34)' : 'rgba(211, 172, 108, 0.22)';
      ctx.lineWidth = lineWidth;
      ctx.beginPath();
      for (let x = 0; x <= size; x += 4) {
        const y = baseY + shift + Math.sin((Math.PI * 2 * cycles * x) / size + phase) * amp;
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
  }

  // Tiny shell speckles.
  const specklePalette = [
    'rgba(255, 251, 238, 0.82)',
    'rgba(236, 198, 164, 0.66)',
    'rgba(214, 170, 122, 0.56)',
    'rgba(255, 228, 232, 0.72)',
  ];
  for (let i = 0; i < 150; i += 1) {
    const x = rng() * size;
    const y = rng() * size;
    const rx = 0.7 + rng() * 1.7;
    const ry = rx * (0.6 + rng() * 0.5);
    const rotation = rng() * Math.PI;
    ctx.fillStyle = specklePalette[Math.floor(rng() * specklePalette.length)];
    drawTiledWrapped(size, x, y, 3, (px, py) => {
      ctx.beginPath();
      ctx.ellipse(px, py, rx, ry, rotation, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  // A few tiny curved shell marks.
  for (let i = 0; i < 16; i += 1) {
    const x = rng() * size;
    const y = rng() * size;
    const r = 1.6 + rng() * 1.6;
    const start = rng() * Math.PI * 2;
    ctx.strokeStyle = 'rgba(255, 248, 230, 0.55)';
    ctx.lineWidth = 0.9;
    drawTiledWrapped(size, x, y, 4, (px, py) => {
      ctx.beginPath();
      ctx.arc(px, py, r, start, start + Math.PI * 1.2);
      ctx.stroke();
    });
  }

  sandTexture = toCanvasTexture(canvas, true, 4, 4);
  return sandTexture;
}

export function getWoodTexture(): THREE.CanvasTexture {
  if (woodTexture) return woodTexture;
  const size = 256;
  const { canvas, ctx } = createCanvas(size, size);
  const rng = makeRng(55109);
  const plankCount = 4;
  const plankHeight = size / plankCount;
  const plankBases = ['#edd2b2', '#e7c7a3', '#efd7b9', '#e3c09a'];

  // Cozy storybook planks (kept light so material tints stay rich).
  for (let p = 0; p < plankCount; p += 1) {
    ctx.fillStyle = plankBases[p % plankBases.length];
    ctx.fillRect(0, p * plankHeight, size, plankHeight + 1);
  }

  // Wavy grain lines, periodic across X so every plank tiles horizontally.
  for (let p = 0; p < plankCount; p += 1) {
    const y0 = p * plankHeight;
    for (let i = 0; i < 11; i += 1) {
      const baseY = y0 + 5 + rng() * (plankHeight - 10);
      const cycles = 1 + Math.floor(rng() * 3);
      const amp = 1 + rng() * 2.4;
      const phase = rng() * Math.PI * 2;
      const light = rng() > 0.45;
      const alpha = 0.08 + rng() * 0.16;
      const lineWidth = 0.8 + rng() * 1.5;
      ctx.strokeStyle = light
        ? `rgba(255, 243, 220, ${alpha})`
        : `rgba(146, 102, 62, ${alpha})`;
      ctx.lineWidth = lineWidth;
      for (const shift of [-size, 0, size]) {
        ctx.beginPath();
        for (let x = 0; x <= size; x += 4) {
          const y =
            baseY + shift + Math.sin((Math.PI * 2 * cycles * x) / size + phase) * amp;
          if (x === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
    }
  }

  // Knots.
  for (let i = 0; i < 4; i += 1) {
    const x = rng() * size;
    const y = rng() * size;
    const rx = 4 + rng() * 4;
    const ry = 2.5 + rng() * 2.5;
    drawTiledWrapped(size, x, y, rx + 3, (px, py) => {
      ctx.save();
      ctx.translate(px, py);
      ctx.scale(1, ry / rx);
      for (let ring = 0; ring < 3; ring += 1) {
        ctx.strokeStyle = `rgba(139, 94, 55, ${0.32 - ring * 0.08})`;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(0, 0, rx * (1 - ring * 0.26), 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    });
  }

  // Plank seams.
  for (let p = 0; p < plankCount; p += 1) {
    const y = p * plankHeight;
    ctx.fillStyle = 'rgba(122, 82, 48, 0.55)';
    ctx.fillRect(0, y, size, 2);
    ctx.fillStyle = 'rgba(255, 243, 220, 0.42)';
    ctx.fillRect(0, y + 2, size, 1.2);
  }

  // Staggered plank butt joints.
  for (let p = 0; p < plankCount; p += 1) {
    const x = (p * 73 + 31 + rng() * 30) % size;
    const y0 = p * plankHeight + 3;
    const h = plankHeight - 6;
    drawTiledWrapped(size, x, size / 2, 2 + h, (px) => {
      ctx.strokeStyle = 'rgba(110, 72, 42, 0.42)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(px, y0);
      ctx.lineTo(px, y0 + h);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255, 241, 214, 0.35)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(px + 1.6, y0);
      ctx.lineTo(px + 1.6, y0 + h);
      ctx.stroke();
    });
  }

  woodTexture = toCanvasTexture(canvas, true, 2, 2);
  return woodTexture;
}

export function getFurTexture(): THREE.CanvasTexture {
  if (furTexture) return furTexture;
  const size = 256;
  const { canvas, ctx } = createCanvas(size, size);
  const rng = makeRng(71357);

  // Near-white so material colors tint the fur naturally.
  ctx.fillStyle = '#faf6ef';
  ctx.fillRect(0, 0, size, size);

  const softPalette = ['#ffffff', '#f4ece0', '#efe4d6', '#fdf9f2'];
  for (let i = 0; i < 70; i += 1) {
    const x = rng() * size;
    const y = rng() * size;
    const radius = 12 + rng() * 24;
    const color = softPalette[Math.floor(rng() * softPalette.length)];
    const start = rgbaFromHex(color, 0.22);
    const end = rgbaFromHex(color, 0);
    drawTiledWrapped(size, x, y, radius + 2, (px, py) => {
      const gradient = ctx.createRadialGradient(px, py, 0, px, py, radius);
      gradient.addColorStop(0, start);
      gradient.addColorStop(1, end);
      ctx.fillStyle = gradient;
      ctx.beginPath();
      ctx.arc(px, py, radius, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  // Velvety micro-fur fibres.
  for (let i = 0; i < 1500; i += 1) {
    const x = rng() * size;
    const y = rng() * size;
    const length = 2 + rng() * 3.4;
    const angle = Math.PI * 0.5 + (rng() - 0.5) * 1.5;
    const light = rng() > 0.48;
    const alpha = light ? 0.12 + rng() * 0.14 : 0.07 + rng() * 0.12;
    const strokeColor = light
      ? `rgba(255, 253, 248, ${alpha})`
      : `rgba(190, 168, 140, ${alpha})`;
    const lineWidth = 0.7 + rng() * 0.6;
    const dx = Math.cos(angle) * length;
    const dy = Math.sin(angle) * length;
    drawTiledWrapped(size, x, y, 8, (px, py) => {
      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = lineWidth;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(px + dx, py + dy);
      ctx.stroke();
    });
  }

  furTexture = toCanvasTexture(canvas, true, 3, 3);
  return furTexture;
}

export function getFurBumpTexture(): THREE.CanvasTexture {
  if (furBumpTexture) return furBumpTexture;
  const size = 256;
  const { canvas, ctx } = createCanvas(size, size);
  const rng = makeRng(71358);

  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 1300; i += 1) {
    const x = rng() * size;
    const y = rng() * size;
    const length = 2 + rng() * 3.6;
    const angle = Math.PI * 0.5 + (rng() - 0.5) * 1.5;
    const light = rng() > 0.48;
    const alpha = 0.28 + rng() * 0.25;
    const strokeColor = light
      ? `rgba(184, 184, 184, ${alpha})`
      : `rgba(82, 82, 82, ${alpha})`;
    const lineWidth = 0.8 + rng() * 0.7;
    const dx = Math.cos(angle) * length;
    const dy = Math.sin(angle) * length;
    drawTiledWrapped(size, x, y, 8, (px, py) => {
      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = lineWidth;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(px + dx, py + dy);
      ctx.stroke();
    });
  }

  furBumpTexture = toCanvasTexture(canvas, false, 3, 3);
  return furBumpTexture;
}

export function getStuccoTexture(): THREE.CanvasTexture {
  if (stuccoTexture) return stuccoTexture;
  const size = 256;
  const { canvas, ctx } = createCanvas(size, size);
  const rng = makeRng(44021);

  // Warm, very light plaster; material tints supply the cottage color.
  ctx.fillStyle = '#fdf6ea';
  ctx.fillRect(0, 0, size, size);

  const mottlePalette = ['#ffffff', '#f5ead6', '#f0e2cc', '#fffaf1', '#f7eee0'];
  for (let i = 0; i < 110; i += 1) {
    const x = rng() * size;
    const y = rng() * size;
    const radius = 10 + rng() * 30;
    const color = mottlePalette[Math.floor(rng() * mottlePalette.length)];
    const alpha = 0.14 + rng() * 0.22;
    const start = rgbaFromHex(color, alpha);
    const end = rgbaFromHex(color, 0);
    drawTiledWrapped(size, x, y, radius + 2, (px, py) => {
      const gradient = ctx.createRadialGradient(px, py, 0, px, py, radius);
      gradient.addColorStop(0, start);
      gradient.addColorStop(1, end);
      ctx.fillStyle = gradient;
      ctx.beginPath();
      ctx.arc(px, py, radius, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  // Faint trowel sweeps.
  for (let i = 0; i < 120; i += 1) {
    const x = rng() * size;
    const y = rng() * size;
    const length = 8 + rng() * 16;
    const bend = (rng() - 0.5) * 4;
    const light = rng() > 0.5;
    const alpha = 0.05 + rng() * 0.08;
    const strokeColor = light
      ? `rgba(255, 255, 255, ${alpha})`
      : `rgba(214, 190, 156, ${alpha})`;
    const lineWidth = 1 + rng() * 1.4;
    drawTiledWrapped(size, x, y, 26, (px, py) => {
      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = lineWidth;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(px - length * 0.5, py);
      ctx.quadraticCurveTo(px, py + bend, px + length * 0.5, py + bend * 0.4);
      ctx.stroke();
    });
  }

  // Subtle mineral speckles.
  for (let i = 0; i < 460; i += 1) {
    const x = rng() * size;
    const y = rng() * size;
    const radius = 0.4 + rng() * 1.1;
    const light = rng() > 0.5;
    ctx.fillStyle = light
      ? `rgba(255, 255, 255, ${0.08 + rng() * 0.1})`
      : `rgba(202, 178, 144, ${0.05 + rng() * 0.08})`;
    drawTiledWrapped(size, x, y, 2.5, (px, py) => {
      ctx.beginPath();
      ctx.arc(px, py, radius, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  stuccoTexture = toCanvasTexture(canvas, true, 2, 2);
  return stuccoTexture;
}

/* ------------------------------------------------------------------ */
/* Storybook Fresnel rim light                                         */
/* ------------------------------------------------------------------ */

interface RimUniforms {
  uRimColor: { value: THREE.Color };
  uRimStrength: { value: number };
  uRimPower: { value: number };
}

export function applyStorybookRimLight(
  material: THREE.MeshStandardMaterial,
  rimColorHex = 0xfff1d6,
  rimStrength = 0.35,
  rimPower = 2.6,
): void {
  const existing = material.userData.__rimUniforms as RimUniforms | undefined;
  if (material.userData.__rimPatched && existing) {
    existing.uRimColor.value.setHex(rimColorHex);
    existing.uRimStrength.value = rimStrength;
    existing.uRimPower.value = rimPower;
    return;
  }

  const uniforms: RimUniforms = {
    uRimColor: { value: new THREE.Color(rimColorHex) },
    uRimStrength: { value: rimStrength },
    uRimPower: { value: rimPower },
  };

  material.userData.__rimPatched = true;
  material.userData.__rimUniforms = uniforms;
  material.customProgramCacheKey = () => 'storybook-env-rim-v1';

  const previousCompile = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    previousCompile.call(material, shader, renderer);

    shader.uniforms.uRimColor = uniforms.uRimColor;
    shader.uniforms.uRimStrength = uniforms.uRimStrength;
    shader.uniforms.uRimPower = uniforms.uRimPower;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vStoryRimNormal;
varying vec3 vStoryRimView;`,
      )
      .replace(
        '#include <defaultnormal_vertex>',
        `#include <defaultnormal_vertex>
vStoryRimNormal = normalize(transformedNormal);`,
      )
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
vStoryRimView = normalize(-mvPosition.xyz);`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform vec3 uRimColor;
uniform float uRimStrength;
uniform float uRimPower;
varying vec3 vStoryRimNormal;
varying vec3 vStoryRimView;`,
      )
      .replace(
        '#include <opaque_fragment>',
        `float storyRim = pow(1.0 - max(dot(normalize(vStoryRimNormal), normalize(vStoryRimView)), 0.0), uRimPower);
outgoingLight += uRimColor * (storyRim * uRimStrength);
#include <opaque_fragment>`,
      );
  };

  material.needsUpdate = true;
}

/* ------------------------------------------------------------------ */
/* Storybook pastel soft-toon character shader                         */
/* ------------------------------------------------------------------ */

interface SoftToonUniforms {
  uShadowTint: { value: THREE.Color };
  uToonMix: { value: number };
  uSpecScale: { value: number };
  uRimColor: { value: THREE.Color };
  uRimStrength: { value: number };
  uRimPower: { value: number };
  uPaperGrain: { value: number };
}

interface SoftToonOptions {
  shadowTintHex: number;
  toonMix: number;
  specScale: number;
  rimColorHex: number;
  rimStrength: number;
  rimPower: number;
  paperGrain: number;
}

export function applyStorybookSoftToon(
  material: THREE.MeshStandardMaterial,
  opts: SoftToonOptions,
): void {
  const existing = material.userData.__softToonUniforms as SoftToonUniforms | undefined;
  if (material.userData.__softToonPatched && existing) {
    existing.uShadowTint.value.setHex(opts.shadowTintHex);
    existing.uToonMix.value = opts.toonMix;
    existing.uSpecScale.value = opts.specScale;
    existing.uRimColor.value.setHex(opts.rimColorHex);
    existing.uRimStrength.value = opts.rimStrength;
    existing.uRimPower.value = opts.rimPower;
    existing.uPaperGrain.value = opts.paperGrain;
    return;
  }

  const uniforms: SoftToonUniforms = {
    uShadowTint: { value: new THREE.Color(opts.shadowTintHex) },
    uToonMix: { value: opts.toonMix },
    uSpecScale: { value: opts.specScale },
    uRimColor: { value: new THREE.Color(opts.rimColorHex) },
    uRimStrength: { value: opts.rimStrength },
    uRimPower: { value: opts.rimPower },
    uPaperGrain: { value: opts.paperGrain },
  };

  material.userData.__softToonPatched = true;
  material.userData.__softToonUniforms = uniforms;
  material.customProgramCacheKey = () => 'storybook-char-softtoon-v2';

  const previousCompile = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    previousCompile.call(material, shader, renderer);

    shader.uniforms.uShadowTint = uniforms.uShadowTint;
    shader.uniforms.uToonMix = uniforms.uToonMix;
    shader.uniforms.uSpecScale = uniforms.uSpecScale;
    shader.uniforms.uRimColor = uniforms.uRimColor;
    shader.uniforms.uRimStrength = uniforms.uRimStrength;
    shader.uniforms.uRimPower = uniforms.uRimPower;
    shader.uniforms.uPaperGrain = uniforms.uPaperGrain;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vStoryRimNormal;
varying vec3 vStoryRimView;
varying vec3 vStoryLocalPos;`,
      )
      .replace(
        '#include <defaultnormal_vertex>',
        `#include <defaultnormal_vertex>
vStoryRimNormal = normalize(transformedNormal);`,
      )
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
vStoryRimView = normalize(-mvPosition.xyz);
vStoryLocalPos = position;`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <lights_physical_pars_fragment>',
        `#include <lights_physical_pars_fragment>
uniform vec3 uShadowTint;
uniform float uToonMix;
uniform float uSpecScale;
uniform vec3 uRimColor;
uniform float uRimStrength;
uniform float uRimPower;
uniform float uPaperGrain;
varying vec3 vStoryRimNormal;
varying vec3 vStoryRimView;
varying vec3 vStoryLocalPos;

float storyPaperHash(vec3 p) {
  vec3 q = fract(p * 17.31);
  q += dot(q, q.yzx + 19.19);
  return fract((q.x + q.y) * q.z);
}

void RE_Direct_Storybook(
  const in IncidentLight directLight,
  const in vec3 geometryPosition,
  const in vec3 geometryNormal,
  const in vec3 geometryViewDir,
  const in vec3 geometryClearcoatNormal,
  const in PhysicalMaterial material,
  inout ReflectedLight reflectedLight
) {
  float rawNL = dot(geometryNormal, directLight.direction);
  float halfLambert = rawNL * 0.5 + 0.5;
  float smoothWrap = smoothstep(0.06, 0.88, halfLambert);
  float celStep = smoothstep(0.36, 0.64, halfLambert);
  float ramp = mix(smoothWrap, celStep, uToonMix);
  vec3 lightTint = mix(uShadowTint, vec3(1.03, 1.01, 0.98), ramp);
  vec3 irradiance = (0.42 + 0.58 * ramp) * directLight.color * lightTint;
  reflectedLight.directSpecular += (saturate(rawNL) * directLight.color) * BRDF_GGX(directLight.direction, geometryViewDir, geometryNormal, material) * uSpecScale;
  reflectedLight.directDiffuse += irradiance * BRDF_Lambert(material.diffuseColor);
}
#undef RE_Direct
#define RE_Direct RE_Direct_Storybook`,
      )
      .replace(
        '#include <opaque_fragment>',
        `float storyRim = pow(1.0 - max(dot(normalize(vStoryRimNormal), normalize(vStoryRimView)), 0.0), uRimPower);
float paperNoise = (storyPaperHash(floor(vStoryLocalPos * 56.0)) - 0.5) * uPaperGrain;
outgoingLight *= (1.0 + paperNoise);
outgoingLight += uRimColor * (storyRim * uRimStrength);
#include <opaque_fragment>`,
      );
  };

  material.needsUpdate = true;
}

/* ------------------------------------------------------------------ */
/* Delicate warm sepia inverted-hull storybook outline                 */
/* ------------------------------------------------------------------ */

function buildSmoothOutlineGeometry(
  source: THREE.BufferGeometry,
  thickness: number,
): THREE.BufferGeometry {
  const posAttr = source.getAttribute('position');
  const normAttr = source.getAttribute('normal');
  const count = posAttr.count;

  // Weld coincident seam vertices so the inflated outline shell never splits open at UV seams.
  const accum = new Map<string, [number, number, number]>();
  const keys = new Array<string>(count);

  for (let i = 0; i < count; i += 1) {
    const x = posAttr.getX(i);
    const y = posAttr.getY(i);
    const z = posAttr.getZ(i);
    const key = `${Math.round(x * 10000)},${Math.round(y * 10000)},${Math.round(z * 10000)}`;
    keys[i] = key;
    const nx = normAttr ? normAttr.getX(i) : 0;
    const ny = normAttr ? normAttr.getY(i) : 1;
    const nz = normAttr ? normAttr.getZ(i) : 0;
    const entry = accum.get(key);
    if (entry) {
      entry[0] += nx;
      entry[1] += ny;
      entry[2] += nz;
    } else {
      accum.set(key, [nx, ny, nz]);
    }
  }

  const outPositions = new Float32Array(count * 3);
  for (let i = 0; i < count; i += 1) {
    const entry = accum.get(keys[i])!;
    const len = Math.hypot(entry[0], entry[1], entry[2]) || 1;
    outPositions[i * 3] = posAttr.getX(i) + (entry[0] / len) * thickness;
    outPositions[i * 3 + 1] = posAttr.getY(i) + (entry[1] / len) * thickness;
    outPositions[i * 3 + 2] = posAttr.getZ(i) + (entry[2] / len) * thickness;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(outPositions, 3));
  if (source.index) {
    geo.setIndex(source.index.clone());
  }
  return geo;
}

function shouldOutlineCharacterMesh(mesh: THREE.Mesh, matName: string): boolean {
  const mName = (mesh.name || '').toLowerCase();
  if (mName === '__storybook_outline') return false;
  if (
    matName.startsWith('eye_') ||
    matName.includes('whisker') ||
    matName === 'pink_soft' ||
    matName.includes('gold_')
  ) {
    return false;
  }
  if (
    mName.includes('eye') ||
    mName.includes('whisk') ||
    mName.includes('nose') ||
    mName.includes('shine') ||
    mName.includes('btn_') ||
    mName.includes('bell')
  ) {
    return false;
  }
  return true;
}

/* ------------------------------------------------------------------ */
/* Material enhancement                                                */
/* ------------------------------------------------------------------ */

export type EnhanceRole = 'island' | 'cat' | 'kid' | 'dock' | 'garden' | 'harbor' | 'decor';

const ROLE_RIM: Record<EnhanceRole, { color: number; strength: number; power: number }> = {
  cat: { color: 0xfff5e0, strength: 0.34, power: 2.2 },
  kid: { color: 0xfff5e2, strength: 0.26, power: 2.5 },
  island: { color: 0xfff5da, strength: 0.2, power: 3.0 },
  dock: { color: 0xfff1d2, strength: 0.22, power: 2.9 },
  garden: { color: 0xfff3d6, strength: 0.22, power: 2.9 },
  harbor: { color: 0xfff3d8, strength: 0.22, power: 2.9 },
  decor: { color: 0xfff2d6, strength: 0.24, power: 2.8 },
};

const SOFT_FABRIC = new Set([
  'yarn_pink',
  'nest_cream',
  'nest_apricot',
  'pad_mint',
  'towel_teal',
  'pillow',
]);

const WOOD_EXTRA = new Set(['chest_wood', 'trunk_brown', 'bamboo_gold']);

const PLASTER_AND_CLOTH = new Set([
  'house_cream',
  'stone_cream',
  'roof_coral',
  'roof_gold',
  'roof_jade',
  'brick_red',
  'hull_cream',
  'lh_white',
  'lh_red',
  'book_cream',
  'umb_cream',
  'letter_white',
  'straw_gold',
  'sail_sun',
  'sail_coral',
  'flag_blue',
  'post_blue',
  'trim_teal',
]);

const STONE_NAMES = new Set(['stone_grey', 'stone_warm', 'rock_grey', 'slate_green', 'soil_rich']);

const METAL_NAMES = new Set([
  'gold_trim',
  'gold_coins',
  'gold_bell',
  'gold_btn',
  'gold_top',
  'fish_gold',
  'slot_gold',
  'brass_knob',
]);

function styleCharacterMaterial(
  material: THREE.MeshStandardMaterial,
  role: 'cat' | 'kid',
): void {
  const name = (material.name || '').toLowerCase();

  // Luminous glossy storybook eyes: keep clear & gently self-lit so they always sparkle.
  if (name.startsWith('eye_')) {
    if (name === 'eye_shine') return;
    material.roughness = 0.1;
    material.metalness = 0;
    material.envMapIntensity = 1.15;
    if (material.map) {
      material.emissiveMap = material.map;
      material.emissive = new THREE.Color(0xffffff);
      material.emissiveIntensity = 0.24;
    }
    material.needsUpdate = true;
    return;
  }

  // Whisper-thin translucent cream whiskers: keep soft & un-darkened.
  if (name.includes('whisker')) {
    material.roughness = 0.9;
    material.metalness = 0;
    material.envMapIntensity = 0.1;
    material.transparent = true;
    material.opacity = 0.72;
    material.depthWrite = false;
    material.needsUpdate = true;
    return;
  }

  // Brushed warm gold bell & overall buttons
  if (METAL_NAMES.has(name)) {
    material.roughness = 0.32;
    material.metalness = 0.65;
    material.envMapIntensity = 0.9;
    applyStorybookSoftToon(material, {
      shadowTintHex: 0xead4b8,
      toonMix: 0.22,
      specScale: 0.9,
      rimColorHex: 0xfff6dc,
      rimStrength: 0.28,
      rimPower: 2.6,
      paperGrain: 0.0,
    });
    return;
  }

  // Soft pastel matte finish across fur, skin, hair, and fabrics (zero CGI plastic glare!)
  const isSkinOrWhite =
    name === 'kid_face' ||
    name.startsWith('skin_') ||
    name === 'fur_leg_white' ||
    name === 'fur_white' ||
    name === 'sock_white' ||
    name === 'shirt_cream' ||
    name === 'shoe_white';
  const isHair = name.startsWith('hair_');
  const isFur = name.startsWith('fur_');

  // If this is a legacy UV-less fallback cat mesh without an embedded watercolor map,
  // apply soft procedural fur color only (never noisy bumpMap!).
  if (isFur && !material.map) {
    material.map = getFurTexture();
  }
  material.bumpMap = null;
  material.roughness = isHair ? 0.86 : 0.96;
  material.metalness = 0;
  material.envMapIntensity = isHair ? 0.18 : 0.12;

  const shadowTintHex = isSkinOrWhite
    ? 0xf7dbd6
    : isHair
      ? 0x8e727c
      : isFur
        ? 0xead6cc
        : 0xe6d6de;

  applyStorybookSoftToon(material, {
    shadowTintHex,
    toonMix: isSkinOrWhite ? 0.3 : isHair ? 0.44 : 0.38,
    specScale: isHair ? 0.26 : 0.04,
    rimColorHex: 0xfff5e2,
    rimStrength: isFur ? 0.34 : isSkinOrWhite ? 0.18 : role === 'cat' ? 0.28 : 0.24,
    rimPower: isFur ? 2.15 : 2.6,
    paperGrain: isSkinOrWhite ? 0.016 : 0.024,
  });
}

function styleSingleMaterial(
  material: THREE.MeshStandardMaterial,
  role: EnhanceRole,
): void {
  if (role === 'cat' || role === 'kid') {
    styleCharacterMaterial(material, role);
    return;
  }

  const name = (material.name || '').toLowerCase();
  const roleRim = ROLE_RIM[role];

  let rimColor = roleRim.color;
  let rimStrength = roleRim.strength;
  let rimPower = roleRim.power;
  let rimEnabled = true;
  let needsUpdate = true;

  // Preserve glossy eyes untouched except for making them extra bright & clear.
  if (name.startsWith('eye_')) {
    if (name === 'eye_shine') return;
    material.roughness = 0.14;
    material.metalness = 0;
    material.envMapIntensity = 1.25;
    material.needsUpdate = true;
    return;
  }

  // Preserve emissive windows, lanterns, beacons & bowl water.
  if (name.includes('glow')) return;
  if (name === 'water_clear') {
    material.roughness = 0.08;
    material.metalness = 0;
    material.needsUpdate = true;
    return;
  }

  if (
    name.startsWith('fur_') ||
    name.startsWith('plush_') ||
    SOFT_FABRIC.has(name)
  ) {
    if (!material.map) material.map = getFurTexture();
    material.bumpMap = getFurBumpTexture();
    material.bumpScale = name.startsWith('fur_') ? 0.016 : 0.009;
    material.roughness = name.startsWith('fur_') ? 0.9 : 0.88;
    material.metalness = 0;
    rimStrength = Math.min(0.5, roleRim.strength + 0.05);
    rimPower = 2.5;
  } else if (name === 'sisal_tan') {
    if (!material.map) material.map = getFurTexture();
    material.bumpMap = getFurBumpTexture();
    material.bumpScale = 0.035;
    material.roughness = 0.92;
    material.metalness = 0;
  } else if (name.startsWith('grass_')) {
    if (!material.map) {
      material.map = getGrassTexture();
      material.color.setHex(name === 'grass_upper' ? 0xf1fbe2 : 0xffffff);
    }
    material.roughness = 0.9;
    material.metalness = 0;
    rimStrength = roleRim.strength + 0.06;
    rimPower = 2.6;
  } else if (name.startsWith('leaf_') || name === 'crop_green') {
    if (!material.map) {
      material.map = getGrassTexture();
      material.color.setHex(name === 'leaf_bright' ? 0xffffff : 0xd9eec4);
    }
    material.roughness = 0.84;
    material.metalness = 0;
    rimStrength = roleRim.strength + 0.08;
    rimPower = 2.5;
  } else if (name.startsWith('sand_')) {
    if (!material.map) {
      material.map = getSandTexture();
      material.color.setHex(0xffffff);
    }
    material.roughness = 0.92;
    material.metalness = 0;
  } else if (name.startsWith('wood_') || WOOD_EXTRA.has(name)) {
    if (!material.map) material.map = getWoodTexture();
    material.roughness = name === 'trunk_brown' ? 0.9 : 0.84;
    material.metalness = 0;
  } else if (PLASTER_AND_CLOTH.has(name)) {
    if (!material.map) material.map = getStuccoTexture();
    material.roughness = name.startsWith('roof_') || name === 'brick_red' ? 0.84 : 0.86;
    material.metalness = 0;
    if (
      name === 'house_cream' ||
      name.startsWith('roof_') ||
      name === 'hull_cream' ||
      name === 'lh_white'
    ) {
      rimStrength = roleRim.strength + 0.05;
      rimPower = 2.7;
    }
  } else if (STONE_NAMES.has(name)) {
    if (name !== 'soil_rich' && !material.map) material.map = getStuccoTexture();
    material.roughness = name === 'soil_rich' ? 0.95 : 0.9;
    material.metalness = 0;
  } else if (METAL_NAMES.has(name)) {
    material.roughness = name === 'brass_knob' ? 0.28 : 0.34;
    material.metalness = name === 'brass_knob' ? 0.8 : 0.72;
    rimStrength = roleRim.strength + 0.05;
    rimPower = 2.6;
  } else if (name === 'iron_dark') {
    material.roughness = 0.72;
    material.metalness = 0.25;
  } else if (name === 'pink_soft') {
    material.roughness = 0.74;
    material.metalness = 0;
    rimStrength = roleRim.strength + 0.04;
    rimPower = 2.2;
  } else {
    // Velvety matte fallback for all remaining painted props/flowers/props.
    material.roughness = THREE.MathUtils.clamp(
      Number.isFinite(material.roughness) ? material.roughness : 0.82,
      0.78,
      0.92,
    );
    if (!Number.isFinite(material.metalness) || material.metalness < 0.15) {
      material.metalness = 0;
    }
  }

  if (rimEnabled) {
    applyStorybookRimLight(material, rimColor, rimStrength, rimPower);
  }
  if (needsUpdate) material.needsUpdate = true;
}

export function enhanceModelMaterials(root: THREE.Object3D, role: EnhanceRole): void {
  const seen = new Set<THREE.Material>();
  const isCharacter = role === 'cat' || role === 'kid';
  const outlineTargets: Array<{ mesh: THREE.Mesh; thickness: number }> = [];

  root.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh) return;
    if (mesh.name === '__storybook_outline') return;

    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    let primaryMatName = '';
    materials.forEach((entry, idx) => {
      if (!entry) return;
      if (idx === 0) primaryMatName = (entry.name || '').toLowerCase();
      if (seen.has(entry)) return;
      seen.add(entry);
      const standard = entry as THREE.MeshStandardMaterial;
      if (!standard.isMeshStandardMaterial) return;
      styleSingleMaterial(standard, role);
    });

    if (isCharacter) {
      const isWhisker = primaryMatName.includes('whisker') || mesh.name.toLowerCase().includes('whisk');
      // Prevent harsh dark pixelated self-shadow blotches across chibi faces, bangs, and plush fur
      // while keeping soft shadows cast onto grass, wood floor, and dock.
      mesh.receiveShadow = false;
      mesh.castShadow = !isWhisker;

      const hasOutline = mesh.children.some((c) => c.name === '__storybook_outline');
      if (!hasOutline && mesh.geometry && shouldOutlineCharacterMesh(mesh, primaryMatName)) {
        const isHair = primaryMatName.startsWith('hair_');
        outlineTargets.push({
          mesh,
          thickness: isHair ? 0.0065 : role === 'cat' ? 0.0082 : 0.0072,
        });
      }
    }
  });

  if (outlineTargets.length > 0) {
    const outlineMat = new THREE.MeshBasicMaterial({
      color: role === 'cat' ? 0x745849 : 0x6f5146,
      side: THREE.BackSide,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
    });
    for (const { mesh, thickness } of outlineTargets) {
      const outlineGeo = buildSmoothOutlineGeometry(mesh.geometry, thickness);
      const outlineMesh = new THREE.Mesh(outlineGeo, outlineMat);
      outlineMesh.name = '__storybook_outline';
      outlineMesh.castShadow = false;
      outlineMesh.receiveShadow = false;
      outlineMesh.renderOrder = -1;
      outlineMesh.raycast = () => undefined;
      mesh.add(outlineMesh);
    }
  }
}
