import * as THREE from 'three';

/* ------------------------------------------------------------------ */
/* Shared helpers                                                      */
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

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function smoothstep(edge0: number, edge1: number, value: number): number {
  const t = clamp01((value - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/* ------------------------------------------------------------------ */
/* 1. Contact shadow                                                   */
/* ------------------------------------------------------------------ */

export function createContactShadow(radius = 0.62): THREE.Mesh {
  const size = 128;
  const { canvas, ctx } = createCanvas(size, size);

  const gradient = ctx.createRadialGradient(64, 64, 2, 64, 64, 62);
  gradient.addColorStop(0, 'rgba(20, 42, 30, 0.6)');
  gradient.addColorStop(0.42, 'rgba(20, 42, 30, 0.34)');
  gradient.addColorStop(0.76, 'rgba(20, 42, 30, 0.1)');
  gradient.addColorStop(1, 'rgba(20, 42, 30, 0)');
  ctx.fillStyle = gradient;
  ctx.beginPath();
  ctx.arc(64, 64, 62, 0, Math.PI * 2);
  ctx.fill();

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  texture.needsUpdate = true;

  const geometry = new THREE.PlaneGeometry(radius * 2, radius * 2);
  geometry.rotateX(-Math.PI / 2);

  const material = new THREE.MeshBasicMaterial({
    map: texture,
    transparent: true,
    depthWrite: false,
    opacity: 0.9,
    toneMapped: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'contact_shadow';
  mesh.position.y = 0.015;
  mesh.renderOrder = 1;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  return mesh;
}

/* ------------------------------------------------------------------ */
/* 2. Chimney smoke                                                    */
/* ------------------------------------------------------------------ */

function makeSmokePuffTexture(): THREE.CanvasTexture {
  const size = 128;
  const { canvas, ctx } = createCanvas(size, size);

  const puffs: Array<{ x: number; y: number; r: number }> = [
    { x: 64, y: 62, r: 46 },
    { x: 42, y: 70, r: 32 },
    { x: 86, y: 70, r: 32 },
    { x: 64, y: 84, r: 34 },
    { x: 50, y: 48, r: 28 },
    { x: 78, y: 48, r: 28 },
  ];

  puffs.forEach(({ x, y, r }) => {
    const gradient = ctx.createRadialGradient(x, y, 0, x, y, r);
    gradient.addColorStop(0, 'rgba(255, 255, 255, 0.72)');
    gradient.addColorStop(0.55, 'rgba(255, 253, 247, 0.34)');
    gradient.addColorStop(1, 'rgba(255, 252, 244, 0)');
    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  });

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

interface SmokePuff {
  sprite: THREE.Sprite;
  material: THREE.SpriteMaterial;
  age: number;
  life: number;
  phase: number;
  jitterX: number;
  jitterZ: number;
  spin: number;
}

export interface ChimneySmoke {
  group: THREE.Group;
  update: (dt: number, elapsed: number) => void;
  dispose: () => void;
}

export function createChimneySmoke(origin: THREE.Vector3): ChimneySmoke {
  const group = new THREE.Group();
  group.name = 'chimney_smoke';

  const texture = makeSmokePuffTexture();
  const rng = makeRng(60231);
  const count = 8;
  const puffs: SmokePuff[] = [];

  for (let i = 0; i < count; i += 1) {
    const material = new THREE.SpriteMaterial({
      map: texture,
      transparent: true,
      depthWrite: false,
      opacity: 0,
      rotation: rng() * Math.PI * 2,
      fog: false,
      toneMapped: false,
    });
    const sprite = new THREE.Sprite(material);
    sprite.scale.setScalar(0.2);
    group.add(sprite);

    const life = 3.7 + rng() * 0.9;
    puffs.push({
      sprite,
      material,
      age: (i / count) * life,
      life,
      phase: rng() * Math.PI * 2,
      jitterX: (rng() - 0.5) * 0.18,
      jitterZ: (rng() - 0.5) * 0.18,
      spin: (rng() - 0.5) * 0.35,
    });
  }

  let disposed = false;

  return {
    group,
    update: (dt: number, elapsed: number) => {
      if (disposed) return;
      const step = Math.min(Math.max(dt, 0), 0.1);

      puffs.forEach((puff) => {
        puff.age = (puff.age + step) % puff.life;
        const t = puff.age / puff.life;

        // Soft rising column that drifts with the island breeze (+X).
        const rise = t * 2.85;
        const driftX = t * t * 1.55 + Math.sin(elapsed * 0.75 + puff.phase) * 0.14 * t;
        const driftZ = -t * 0.32 + Math.cos(elapsed * 0.62 + puff.phase) * 0.16 * t;

        puff.sprite.position.set(
          origin.x + puff.jitterX + driftX,
          origin.y + rise,
          origin.z + puff.jitterZ + driftZ,
        );

        const puffScale = 0.26 + t * 1.15 + Math.sin(elapsed * 1.4 + puff.phase) * 0.03;
        puff.sprite.scale.setScalar(puffScale);
        puff.material.rotation = puff.phase + elapsed * puff.spin;

        const fadeIn = smoothstep(0, 0.1, t);
        const fadeOut = 1 - smoothstep(0.48, 1, t);
        puff.material.opacity = fadeIn * fadeOut * 0.72;
      });
    },
    dispose: () => {
      if (disposed) return;
      disposed = true;
      puffs.forEach((puff) => puff.material.dispose());
      puffs.length = 0;
      group.clear();
      texture.dispose();
    },
  };
}

/* ------------------------------------------------------------------ */
/* 3. Ambient petals & sunlight motes                                  */
/* ------------------------------------------------------------------ */

function makePetalTexture(): THREE.CanvasTexture {
  const size = 64;
  const { canvas, ctx } = createCanvas(size, size);

  ctx.clearRect(0, 0, size, size);
  ctx.save();
  ctx.translate(32, 32);

  const gradient = ctx.createLinearGradient(0, -24, 0, 24);
  gradient.addColorStop(0, '#fff0f5');
  gradient.addColorStop(0.45, '#ffc3da');
  gradient.addColorStop(1, '#ff93b8');

  ctx.fillStyle = gradient;
  ctx.beginPath();
  ctx.moveTo(0, 24);
  ctx.bezierCurveTo(-20, 10, -17, -17, 0, -25);
  ctx.bezierCurveTo(17, -17, 20, 10, 0, 24);
  ctx.closePath();
  ctx.fill();

  // Soft central crease highlight.
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(0, 16);
  ctx.quadraticCurveTo(-3, 0, 0, -16);
  ctx.stroke();

  ctx.fillStyle = 'rgba(255, 255, 255, 0.4)';
  ctx.beginPath();
  ctx.ellipse(-5, -8, 4, 7, -0.35, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

function makeMoteTexture(): THREE.CanvasTexture {
  const size = 64;
  const { canvas, ctx } = createCanvas(size, size);
  ctx.clearRect(0, 0, size, size);

  const gradient = ctx.createRadialGradient(32, 32, 0, 32, 32, 31);
  gradient.addColorStop(0, 'rgba(255, 251, 224, 0.98)');
  gradient.addColorStop(0.28, 'rgba(255, 236, 168, 0.72)');
  gradient.addColorStop(0.62, 'rgba(255, 222, 130, 0.24)');
  gradient.addColorStop(1, 'rgba(255, 218, 120, 0)');
  ctx.fillStyle = gradient;
  ctx.beginPath();
  ctx.arc(32, 32, 31, 0, Math.PI * 2);
  ctx.fill();

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

interface DriftMote {
  sprite: THREE.Sprite;
  material: THREE.SpriteMaterial;
  x: number;
  z: number;
  baseY: number;
  vx: number;
  vz: number;
  phase: number;
  swaySpeed: number;
  swayAmp: number;
  bobSpeed: number;
  bobAmp: number;
  scale: number;
  baseOpacity: number;
  rotBase: number;
  rotSpeed: number;
  isMote: boolean;
}

export interface AmbientPetals {
  group: THREE.Group;
  update: (dt: number, elapsed: number) => void;
  dispose: () => void;
}

export function createAmbientPetals(count = 36): AmbientPetals {
  const group = new THREE.Group();
  group.name = 'ambient_petals';

  const total = Math.max(0, Math.floor(count));
  const petalCount = Math.round(total * 0.67);
  const petalTexture = makePetalTexture();
  const moteTexture = makeMoteTexture();
  const rng = makeRng(34789);
  const motes: DriftMote[] = [];

  for (let i = 0; i < total; i += 1) {
    const isMote = i >= petalCount;
    const material = new THREE.SpriteMaterial({
      map: isMote ? moteTexture : petalTexture,
      transparent: true,
      depthWrite: false,
      opacity: 0,
      fog: false,
      toneMapped: false,
      blending: isMote ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    const sprite = new THREE.Sprite(material);
    group.add(sprite);

    const x = (rng() * 2 - 1) * 10.2;
    const z = (rng() * 2 - 1) * 10.2;
    const baseY = isMote ? 0.85 + rng() * 3.4 : 1.25 + rng() * 3.1;
    const scale = isMote ? 0.15 + rng() * 0.15 : 0.12 + rng() * 0.1;
    material.rotation = rng() * Math.PI * 2;
    sprite.scale.setScalar(scale);
    sprite.position.set(x, baseY, z);

    motes.push({
      sprite,
      material,
      x,
      z,
      baseY,
      vx: isMote ? 0.09 + rng() * 0.1 : 0.24 + rng() * 0.22,
      vz: (rng() - 0.5) * (isMote ? 0.06 : 0.14),
      phase: rng() * Math.PI * 2,
      swaySpeed: 0.5 + rng() * 0.7,
      swayAmp: isMote ? 0.16 + rng() * 0.16 : 0.26 + rng() * 0.24,
      bobSpeed: 0.7 + rng() * 0.9,
      bobAmp: isMote ? 0.12 + rng() * 0.14 : 0.2 + rng() * 0.2,
      scale,
      baseOpacity: isMote ? 0.5 + rng() * 0.25 : 0.68 + rng() * 0.2,
      rotBase: rng() * Math.PI * 2,
      rotSpeed: (rng() - 0.5) * 1.1,
      isMote,
    });
  }

  let disposed = false;

  return {
    group,
    update: (dt: number, elapsed: number) => {
      if (disposed) return;
      const step = Math.min(Math.max(dt, 0), 0.1);

      motes.forEach((mote) => {
        mote.x += mote.vx * step;
        mote.z += mote.vz * step;
        if (mote.x > 11) mote.x -= 22;
        if (mote.x < -11) mote.x += 22;
        if (mote.z > 11) mote.z -= 22;
        if (mote.z < -11) mote.z += 22;

        const sway = Math.sin(elapsed * mote.swaySpeed + mote.phase) * mote.swayAmp;
        const crossSway =
          Math.cos(elapsed * mote.swaySpeed * 0.8 + mote.phase * 1.3) * mote.swayAmp * 0.65;
        const bob = Math.sin(elapsed * mote.bobSpeed + mote.phase) * mote.bobAmp;

        mote.sprite.position.set(mote.x + sway, mote.baseY + bob, mote.z + crossSway);

        if (mote.isMote) {
          const twinkle = 0.5 + 0.5 * Math.sin(elapsed * 1.7 + mote.phase);
          mote.material.opacity = mote.baseOpacity * (0.45 + 0.55 * twinkle);
          mote.sprite.scale.setScalar(mote.scale * (0.82 + 0.28 * twinkle));
        } else {
          mote.material.opacity =
            mote.baseOpacity * (0.82 + 0.18 * Math.sin(elapsed * 1.25 + mote.phase));
          mote.material.rotation = mote.rotBase + elapsed * mote.rotSpeed;
        }
      });
    },
    dispose: () => {
      if (disposed) return;
      disposed = true;
      motes.forEach((mote) => mote.material.dispose());
      motes.length = 0;
      group.clear();
      petalTexture.dispose();
      moteTexture.dispose();
    },
  };
}

/* ------------------------------------------------------------------ */
/* 4. Swaying grass tufts & wildflowers                                */
/* ------------------------------------------------------------------ */

function buildTuftGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];

  const cBase = new THREE.Color('#3f9150');
  const cMid = new THREE.Color('#69bc58');
  const cTip = new THREE.Color('#b8e77c');
  const cTipLight = new THREE.Color('#cff2a4');
  const cFlowerWhite = new THREE.Color('#fff5f7');
  const cFlowerPink = new THREE.Color('#ffc1d7');
  const cFlowerYellow = new THREE.Color('#ffe68b');
  const cFlowerHeart = new THREE.Color('#ffd05e');

  const pushTri = (
    a: [number, number, number],
    b: [number, number, number],
    c: [number, number, number],
    ca: THREE.Color,
    cb: THREE.Color,
    cc: THREE.Color,
  ): void => {
    positions.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    normals.push(0, 1, 0, 0, 1, 0, 0, 1, 0);
    colors.push(ca.r, ca.g, ca.b, cb.r, cb.g, cb.b, cc.r, cc.g, cc.b);
  };

  const pushPoly = (
    center: [number, number, number],
    normalHint: [number, number, number],
    pts: Array<[number, number, number]>,
    color: THREE.Color,
  ): void => {
    for (let i = 0; i < pts.length - 1; i += 1) {
      const p = pts[i];
      const q = pts[i + 1];
      positions.push(center[0], center[1], center[2], p[0], p[1], p[2], q[0], q[1], q[2]);
      normals.push(
        normalHint[0],
        normalHint[1],
        normalHint[2],
        normalHint[0],
        normalHint[1],
        normalHint[2],
        normalHint[0],
        normalHint[1],
        normalHint[2],
      );
      colors.push(
        color.r,
        color.g,
        color.b,
        color.r,
        color.g,
        color.b,
        color.r,
        color.g,
        color.b,
      );
    }
  };

  const addBlade = (
    baseX: number,
    baseZ: number,
    angle: number,
    height: number,
    width: number,
    leanAmount: number,
  ): [number, number, number] => {
    const dirX = Math.cos(angle);
    const dirZ = Math.sin(angle);
    const perpX = -dirZ;
    const perpZ = dirX;

    const center = (t: number): [number, number, number] => [
      baseX + dirX * leanAmount * t * t,
      height * t,
      baseZ + dirZ * leanAmount * t * t,
    ];

    const c0 = cBase.clone().lerp(cMid, 0.15);
    const c1 = cBase.clone().lerp(cMid, 1);
    const c2 = cTip.clone().lerp(cTipLight, 0.35);

    const ctr0 = center(0);
    const ctr1 = center(0.58);
    const ctr2 = center(1);

    const w0 = width;
    const w1 = width * 0.5;

    const l0: [number, number, number] = [ctr0[0] - perpX * w0, ctr0[1], ctr0[2] - perpZ * w0];
    const r0: [number, number, number] = [ctr0[0] + perpX * w0, ctr0[1], ctr0[2] + perpZ * w0];
    const l1: [number, number, number] = [ctr1[0] - perpX * w1, ctr1[1], ctr1[2] - perpZ * w1];
    const r1: [number, number, number] = [ctr1[0] + perpX * w1, ctr1[1], ctr1[2] + perpZ * w1];

    pushTri(l0, r0, r1, c0, c0, c1);
    pushTri(l0, r1, l1, c0, c1, c1);
    pushTri(l1, r1, ctr2, c1, c1, c2);

    return ctr2;
  };

  const addFlower = (
    center: [number, number, number],
    petalColor: THREE.Color,
    phase: number,
  ): void => {
    const petalCount = 5;
    for (let i = 0; i < petalCount; i += 1) {
      const angle = phase + (i / petalCount) * Math.PI * 2;
      const dirX = Math.cos(angle);
      const dirZ = Math.sin(angle);
      const tangX = -dirZ;
      const tangZ = dirX;
      const innerX = center[0] + dirX * 0.012;
      const innerZ = center[2] + dirZ * 0.012;
      const outerX = center[0] + dirX * 0.068;
      const outerZ = center[2] + dirZ * 0.068;
      pushPoly(
        [center[0], center[1] + 0.012, center[2]],
        [0, 1, 0],
        [
          [innerX - tangX * 0.014, center[1] + 0.008, innerZ - tangZ * 0.014],
          [innerX + tangX * 0.014, center[1] + 0.008, innerZ + tangZ * 0.014],
          [outerX + tangX * 0.01, center[1] + 0.02, outerZ + tangZ * 0.01],
          [outerX - tangX * 0.01, center[1] + 0.02, outerZ - tangZ * 0.01],
        ],
        petalColor,
      );
    }

    // Tiny sunny flower heart.
    const h = 0.016;
    pushPoly(
      [center[0], center[1] + 0.024, center[2]],
      [0, 1, 0],
      [
        [center[0] - h, center[1] + 0.024, center[2] - h],
        [center[0] + h, center[1] + 0.024, center[2] - h],
        [center[0] + h, center[1] + 0.024, center[2] + h],
        [center[0] - h, center[1] + 0.024, center[2] + h],
      ],
      cFlowerHeart,
    );
  };

  // Fanned grass blades.
  const bladeCount = 6;
  for (let i = 0; i < bladeCount; i += 1) {
    const angle = (i / bladeCount) * Math.PI * 2 + (i % 2) * 0.35;
    const offset = 0.012 + (i % 3) * 0.018;
    const bx = Math.cos(angle) * offset;
    const bz = Math.sin(angle) * offset;
    const height = 0.3 + ((i * 37) % 11) / 11 * 0.16;
    const width = 0.03 + ((i * 17) % 7) / 7 * 0.014;
    const lean = 0.06 + ((i * 23) % 9) / 9 * 0.075;
    addBlade(bx, bz, angle, height, width, lean);
  }

  // Three slender stems carrying tiny wildflowers.
  const flowerColors = [cFlowerWhite, cFlowerPink, cFlowerYellow];
  for (let i = 0; i < 3; i += 1) {
    const angle = (i / 3) * Math.PI * 2 + 0.65;
    const bx = Math.cos(angle) * 0.03;
    const bz = Math.sin(angle) * 0.03;
    const height = 0.27 + i * 0.045;
    const tip = addBlade(bx, bz, angle, height, 0.02, 0.035);
    addFlower(
      [tip[0], tip[1] + 0.005, tip[2]],
      flowerColors[i % flowerColors.length],
      i * 0.5,
    );
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return geometry;
}

const ISLAND_LOBES = [
  { x: 0, z: 0, r: 6.45 },
  { x: -3.8, z: 1.5, r: 3.35 },
  { x: 3.9, z: 2.1, r: 3.25 },
  { x: 0, z: -2.8, r: 4.15 },
];

function meadowDepth(x: number, z: number): number {
  let best = -Infinity;
  for (const lobe of ISLAND_LOBES) {
    const depth = lobe.r - Math.hypot(x - lobe.x, z - lobe.z);
    if (depth > best) best = depth;
  }
  return best;
}

const GRASS_BLOCKERS: Array<{ x: number; z: number; r: number }> = [
  { x: 0, z: 1.25, r: 2.4 }, // center plaza, cat spot & stairs
  { x: 0.2, z: -3.3, r: 2.2 }, // cat-ear house & nest
  { x: -5.2, z: 1.5, r: 2.05 }, // math dock pad
  { x: 3.6, z: -0.9, r: 2.15 }, // chinese garden pad
  { x: 4.1, z: 2.7, r: 2.05 }, // english harbor pad
  { x: -2.7, z: -1.2, r: 1.15 }, // cat tree pad
  { x: -0.6, z: 4.7, r: 1.15 }, // beach umbrella pad
  { x: 1.9, z: 1.3, r: 0.85 }, // lantern pad
  { x: -1.1, z: 1.45, r: 0.85 }, // bowl pad
];

export interface SwayingGrass {
  mesh: THREE.InstancedMesh;
  update: (elapsed: number) => void;
  dispose: () => void;
}

export function createSwayingGrass(count = 75): SwayingGrass {
  const total = Math.max(1, Math.floor(count));
  const geometry = buildTuftGeometry();

  const windUniform = { value: 0 };
  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.88,
    metalness: 0,
    side: THREE.DoubleSide,
  });
  material.name = 'swaying_grass_material';
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = windUniform;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uTime;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
float windH = max(position.y, 0.0);
float windPhase = instanceMatrix[3].x * 0.62 + instanceMatrix[3].z * 0.48;
float windGust = sin(uTime * 1.7 + windPhase) * 0.075 + sin(uTime * 2.85 + windPhase * 1.6) * 0.028;
transformed.x += windGust * windH * 2.2;
transformed.z += windGust * windH * 0.9;`,
      );
  };
  material.customProgramCacheKey = () => 'purr_swaying_grass_v1';

  const mesh = new THREE.InstancedMesh(geometry, material, total);
  mesh.name = 'swaying_grass';
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;

  const rng = makeRng(88421);
  const spots: Array<{ x: number; z: number }> = [];
  const isBlocked = (x: number, z: number): boolean =>
    GRASS_BLOCKERS.some((b) => Math.hypot(x - b.x, z - b.z) < b.r);

  let guard = 0;
  while (spots.length < total && guard < total * 260) {
    guard += 1;
    const x = (rng() * 2 - 1) * 9.6;
    const z = (rng() * 2 - 1) * 9.6;
    const depth = meadowDepth(x, z);
    if (depth < 1.0 || depth > 4.6) continue;
    if (isBlocked(x, z)) continue;
    if (spots.some((p) => Math.hypot(x - p.x, z - p.z) < 0.26)) continue;
    spots.push({ x, z });
  }

  // Relaxed fallback ring sampling if the strict pass ran dry.
  let fallbackIndex = 0;
  while (spots.length < total && fallbackIndex < total * 12) {
    const angle = fallbackIndex * 2.399963 + 0.4;
    const radius = 3.1 + ((fallbackIndex * 0.37) % 2.6);
    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius + 0.4;
    fallbackIndex += 1;
    if (meadowDepth(x, z) < 0.7 || isBlocked(x, z)) continue;
    spots.push({ x, z });
  }
  while (spots.length < total) spots.push({ x: 0, z: 0 });

  const dummy = new THREE.Object3D();
  const tint = new THREE.Color();

  for (let i = 0; i < total; i += 1) {
    const spot = spots[i];
    dummy.position.set(spot.x, 0.735 + rng() * 0.02, spot.z);
    dummy.rotation.set(0, rng() * Math.PI * 2, 0);
    const scale = 0.82 + rng() * 0.62;
    dummy.scale.setScalar(scale);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);

    tint.setRGB(0.88 + rng() * 0.12, 0.9 + rng() * 0.1, 0.84 + rng() * 0.14);
    mesh.setColorAt(i, tint);
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;

  let disposed = false;

  return {
    mesh,
    update: (elapsed: number) => {
      if (disposed) return;
      windUniform.value = elapsed;
    },
    dispose: () => {
      if (disposed) return;
      disposed = true;
      geometry.dispose();
      material.dispose();
      mesh.dispose();
    },
  };
}

/* ------------------------------------------------------------------ */
/* 5. Paw print manager                                                */
/* ------------------------------------------------------------------ */

function makePawTexture(): THREE.CanvasTexture {
  const size = 128;
  const { canvas, ctx } = createCanvas(size, size);
  ctx.clearRect(0, 0, size, size);

  const gradient = ctx.createLinearGradient(0, 26, 0, 112);
  gradient.addColorStop(0, '#dcab76');
  gradient.addColorStop(0.55, '#c9965f');
  gradient.addColorStop(1, '#b27c4a');

  ctx.fillStyle = gradient;
  ctx.strokeStyle = 'rgba(122, 78, 42, 0.5)';
  ctx.lineWidth = 2.2;
  ctx.lineJoin = 'round';

  // Main pad (rounded heart / bean shape).
  ctx.beginPath();
  ctx.moveTo(64, 109);
  ctx.bezierCurveTo(41, 109, 28, 94, 32, 79);
  ctx.bezierCurveTo(35, 68, 49, 67, 58, 75);
  ctx.bezierCurveTo(61, 78, 67, 78, 70, 75);
  ctx.bezierCurveTo(79, 67, 93, 68, 96, 79);
  ctx.bezierCurveTo(100, 94, 87, 109, 64, 109);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Four toe beans.
  const toes: Array<{ x: number; y: number; rx: number; ry: number; rot: number }> = [
    { x: 38, y: 58, rx: 9.4, ry: 12.4, rot: -0.32 },
    { x: 55.5, y: 41, rx: 10, ry: 13.4, rot: -0.08 },
    { x: 76.5, y: 41, rx: 10, ry: 13.4, rot: 0.08 },
    { x: 94, y: 58, rx: 9.4, ry: 12.4, rot: 0.32 },
  ];
  toes.forEach((toe) => {
    ctx.beginPath();
    ctx.ellipse(toe.x, toe.y, toe.rx, toe.ry, toe.rot, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  });

  // Soft highlight dots for a cute toy-like sheen.
  ctx.fillStyle = 'rgba(255, 244, 224, 0.38)';
  ctx.beginPath();
  ctx.ellipse(56, 88, 11, 7, -0.4, 0, Math.PI * 2);
  ctx.fill();
  toes.forEach((toe) => {
    ctx.beginPath();
    ctx.ellipse(toe.x - 2.2, toe.y - 3.8, toe.rx * 0.36, toe.ry * 0.28, toe.rot, 0, Math.PI * 2);
    ctx.fill();
  });

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

interface PawEntry {
  mesh: THREE.Mesh;
  material: THREE.MeshBasicMaterial;
  age: number;
}

export interface PawPrintManager {
  spawn: (x: number, y: number, z: number, headingRad: number, isLeft: boolean) => void;
  update: (dt: number) => void;
  dispose: () => void;
}

export function createPawPrintManager(scene: THREE.Scene): PawPrintManager {
  const PRINT_LIFE = 3.2;
  const MAX_PRINTS = 48;

  const texture = makePawTexture();
  const geometry = new THREE.PlaneGeometry(0.36, 0.36);
  geometry.rotateX(-Math.PI / 2);
  geometry.rotateY(Math.PI);

  const entries: PawEntry[] = [];
  let disposed = false;

  const removeEntry = (entry: PawEntry): void => {
    scene.remove(entry.mesh);
    entry.material.dispose();
  };

  return {
    spawn: (x: number, y: number, z: number, headingRad: number, isLeft: boolean) => {
      if (disposed) return;

      const material = new THREE.MeshBasicMaterial({
        map: texture,
        transparent: true,
        depthWrite: false,
        opacity: 0,
        toneMapped: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      });

      const mesh = new THREE.Mesh(geometry, material);
      mesh.name = 'paw_print';
      mesh.position.set(x, y + 0.018, z);
      mesh.rotation.y = headingRad + (isLeft ? 0.11 : -0.11);
      mesh.scale.setScalar(0.82);
      mesh.renderOrder = 3;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      scene.add(mesh);

      entries.push({ mesh, material, age: 0 });

      while (entries.length > MAX_PRINTS) {
        const oldest = entries.shift();
        if (oldest) removeEntry(oldest);
      }
    },
    update: (dt: number) => {
      if (disposed) return;
      const step = Math.min(Math.max(dt, 0), 0.1);

      for (let i = entries.length - 1; i >= 0; i -= 1) {
        const entry = entries[i];
        entry.age += step;

        if (entry.age >= PRINT_LIFE) {
          removeEntry(entry);
          entries.splice(i, 1);
          continue;
        }

        const t = entry.age / PRINT_LIFE;
        const popT = Math.min(1, entry.age / 0.16);
        entry.mesh.scale.setScalar(0.82 + 0.18 * (1 - Math.pow(1 - popT, 3)));

        const fadeIn = Math.min(1, entry.age / 0.12);
        const fadeOut = Math.pow(1 - t, 1.35);
        entry.material.opacity = fadeIn * fadeOut * 0.92;
      }
    },
    dispose: () => {
      if (disposed) return;
      disposed = true;
      entries.forEach(removeEntry);
      entries.length = 0;
      geometry.dispose();
      texture.dispose();
    },
  };
}
