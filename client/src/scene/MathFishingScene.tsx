import React, { useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type {
  AccessoryId,
  AnswerSubmitResponse,
  PetState,
  QuestionItem,
  QuestionOption,
  SubjectDailyProgress,
} from '../../../shared/types';
import { api, ApiError } from '../api';
import type { SoundEngine } from '../audio/soundEngine';
import type { LearningMode } from '../components/game/LearningModal';
import { VisualAidCard } from '../components/game/VisualAidCard';
import {
  enhanceModelMaterials,
  getWoodTexture,
  setupStorybookEnvironment,
} from './stylizeMaterials';
import '../styles/mathFishing.css';

export interface MathFishingSceneProps {
  mode: LearningMode;
  pet: PetState;
  progress?: SubjectDailyProgress;
  sound: SoundEngine;
  onClose: () => void;
  onAnswered: (result: AnswerSubmitResponse) => void;
  onSwitchMode?: (mode: LearningMode) => void;
}

/* ------------------------------------------------------------------ */
/* Constants                                                           */
/* ------------------------------------------------------------------ */

const MODELS = {
  dock: '/models/dock_math.glb',
  kid: '/models/kid_avatar.glb',
  fish: '/models/fish.glb',
  cat: '/models/tabby_cat.glb',
} as const;

const FISH_TINTS = [0xff8a5c, 0xffc94d, 0x3fd8cf, 0xd89bf5];

const CAMERA_TARGET = new THREE.Vector3(0, 1.15, 0.9);
const ROD_BASE_PITCH = 0.95;
const CAST_DURATION = 0.55;
const DEFAULT_CAT_BUBBLE = '小狸把小鱼竿准备好啦，一起数一数吧！';
const PILLAR_FALLBACK_MESSAGE = '水里的小鱼身上没有这个数字哦，再看看哪条鱼是对的吧～';
const GONE_FISH_MESSAGE = '这条小鱼刚才害羞地游走啦，换一条试试看～';

type Phase = 'loading' | 'ready' | 'limit' | 'empty' | 'error';

/* ------------------------------------------------------------------ */
/* Small math helpers                                                  */
/* ------------------------------------------------------------------ */

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

/**
 * Matches typed input against the answer options shown on the fish.
 * 1. exact label (ignoring case & whitespace)
 * 2. numeric match (e.g. "8" -> "8:00 八点" / "8个" / "8")
 * 3. case-insensitive substring match for text answers (e.g. "正方" -> "正方体")
 */
function matchOption(rawInput: string, options: QuestionOption[]): QuestionOption | null {
  const raw = rawInput.trim();
  if (!raw) return null;
  const lower = raw.toLowerCase();
  const compact = lower.replace(/\s+/g, '');

  for (const option of options) {
    const label = option.label.trim();
    if (label.toLowerCase() === lower || label.toLowerCase().replace(/\s+/g, '') === compact) {
      return option;
    }
  }

  if (/^[-+]?\d+(?:\.\d+)?$/.test(compact)) {
    const target = Number(compact);
    for (const option of options) {
      const lead = option.label.trim().match(/^[-+]?\d+(?:\.\d+)?/);
      if (lead && Number(lead[0]) === target) return option;
    }
    for (const option of options) {
      if (!option.sublabel) continue;
      const lead = option.sublabel.trim().match(/^[-+]?\d+(?:\.\d+)?/);
      if (lead && Number(lead[0]) === target) return option;
    }
    for (const option of options) {
      const tokens = option.label.match(/[-+]?\d+(?:\.\d+)?/g) ?? [];
      if (tokens.some((token) => Number(token) === target)) return option;
    }
    return null;
  }

  for (const option of options) {
    if (option.label.toLowerCase().includes(lower)) return option;
  }
  for (const option of options) {
    if (option.sublabel && option.sublabel.toLowerCase().includes(lower)) return option;
  }
  for (const option of options) {
    if (lower.includes(option.label.trim().toLowerCase())) return option;
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* Procedural textures                                                 */
/* ------------------------------------------------------------------ */

function makeSkyTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 8;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const gradient = ctx.createLinearGradient(0, 0, 0, 256);
    gradient.addColorStop(0, '#6ec9f7');
    gradient.addColorStop(0.5, '#a9e3ff');
    gradient.addColorStop(0.86, '#d6f2ff');
    gradient.addColorStop(1, '#e6f8ff');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 8, 256);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function makeGlowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const gradient = ctx.createRadialGradient(128, 128, 4, 128, 128, 128);
    gradient.addColorStop(0, 'rgba(255,252,224,0.95)');
    gradient.addColorStop(0.35, 'rgba(255,246,196,0.55)');
    gradient.addColorStop(1, 'rgba(255,246,196,0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 256, 256);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function makeHeartTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, 128, 128);
    const gradient = ctx.createLinearGradient(20, 16, 108, 112);
    gradient.addColorStop(0, '#ff9db4');
    gradient.addColorStop(1, '#ff5d84');
    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.moveTo(64, 108);
    ctx.bezierCurveTo(8, 74, 12, 24, 41, 20);
    ctx.bezierCurveTo(56, 18, 63, 32, 64, 40);
    ctx.bezierCurveTo(65, 32, 72, 18, 87, 20);
    ctx.bezierCurveTo(116, 24, 120, 74, 64, 108);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.65)';
    ctx.beginPath();
    ctx.ellipse(42, 44, 9, 6, -0.6, 0, Math.PI * 2);
    ctx.fill();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function makeStarTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, 128, 128);
    ctx.translate(64, 64);
    ctx.fillStyle = '#FFD166';
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.lineWidth = 5;
    ctx.beginPath();
    for (let i = 0; i < 10; i += 1) {
      const radius = i % 2 === 0 ? 54 : 24;
      const angle = (Math.PI / 5) * i - Math.PI / 2;
      const x = Math.cos(angle) * radius;
      const y = Math.sin(angle) * radius;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function makeSplashTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const gradient = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
    gradient.addColorStop(0, 'rgba(255,255,255,0.98)');
    gradient.addColorStop(0.55, 'rgba(196,243,255,0.9)');
    gradient.addColorStop(1, 'rgba(140,224,255,0)');
    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.arc(32, 32, 30, 0, Math.PI * 2);
    ctx.fill();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/* ------------------------------------------------------------------ */
/* Model helpers                                                       */
/* ------------------------------------------------------------------ */

function enableShadows(root: THREE.Object3D): void {
  root.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (mesh.isMesh) {
      mesh.castShadow = true;
      mesh.receiveShadow = true;
    }
  });
}

/**
 * glTF groups exported from the asset pipeline have identity transforms and
 * geometry baked in world space, so reparent under a pivot placed at the
 * desired anchor so head tilts, tail swishes and lid openings feel natural.
 */
function createPivot(
  object: THREE.Object3D,
  anchor: 'center' | 'tail' | 'hinge' | 'top' | 'base',
): THREE.Group | null {
  const parent = object.parent;
  if (!parent) return null;

  object.updateWorldMatrix(true, true);
  const box = new THREE.Box3().setFromObject(object);
  if (box.isEmpty()) return null;

  const center = box.getCenter(new THREE.Vector3());
  let point = center.clone();
  if (anchor === 'tail') {
    point = new THREE.Vector3(center.x, box.min.y, box.max.z);
  } else if (anchor === 'hinge') {
    point = new THREE.Vector3(center.x, box.min.y, box.min.z);
  } else if (anchor === 'top') {
    point = new THREE.Vector3(center.x, box.max.y, center.z);
  } else if (anchor === 'base') {
    point = new THREE.Vector3(center.x, box.min.y, center.z);
  }

  const pivot = new THREE.Group();
  parent.add(pivot);
  parent.updateMatrixWorld(true);
  pivot.position.copy(parent.worldToLocal(point.clone()));
  pivot.updateMatrixWorld(true);
  pivot.attach(object);
  return pivot;
}

function disposeObject(root: THREE.Object3D): void {
  root.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.geometry?.dispose();
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    materials.forEach((material) => {
      const std = material as THREE.MeshStandardMaterial;
      std.map?.dispose();
      std.dispose();
    });
  });
}

/* ------------------------------------------------------------------ */
/* Fish layout helpers                                                 */
/* ------------------------------------------------------------------ */

function computeFishHalfWidth(
  camera: THREE.PerspectiveCamera,
  size: { width: number; height: number },
): number {
  const aspect = size.width / Math.max(1, size.height);
  const fovRad = (camera.fov * Math.PI) / 180;
  const forward = new THREE.Vector3();
  camera.getWorldDirection(forward);
  const toFishPlane = new THREE.Vector3(0, 0.25, 4.0).sub(camera.position);
  const distance = Math.max(1.5, toFishPlane.dot(forward));
  return Math.tan(fovRad / 2) * distance * aspect;
}

function computeFishSlots(
  count: number,
  halfWidth: number,
): Array<{ x: number; z: number }> {
  const maxX = Math.min(3.45, Math.max(1.05, halfWidth * 0.72));
  if (count <= 1) return [{ x: 0, z: 4.15 }];
  if (count === 2) {
    return [
      { x: -maxX * 0.74, z: 3.95 },
      { x: maxX * 0.74, z: 4.15 },
    ];
  }
  if (count === 3) {
    return [
      { x: -maxX * 0.92, z: 3.8 },
      { x: 0, z: 4.65 },
      { x: maxX * 0.92, z: 3.8 },
    ];
  }
  return [
    { x: -maxX * 0.96, z: 3.75 },
    { x: -maxX * 0.34, z: 4.75 },
    { x: maxX * 0.34, z: 4.75 },
    { x: maxX * 0.96, z: 3.75 },
  ];
}

/* ------------------------------------------------------------------ */
/* Tropical ocean shader                                               */
/* ------------------------------------------------------------------ */

const OCEAN_VERTEX = /* glsl */ `
uniform float uTime;

varying vec3 vWorldPos;
varying float vWave;

void main() {
  vec3 pos = position;

  float t = uTime;
  float w1 = sin(pos.x * 0.32 + t * 0.9);
  float w2 = sin(pos.z * 0.44 - t * 1.2);
  float w3 = sin((pos.x + pos.z) * 0.2 + t * 0.6);
  float w4 = sin((pos.x * 0.7 - pos.z * 0.55) * 0.55 + t * 1.5);

  float wave = w1 * 0.07 + w2 * 0.055 + w3 * 0.04 + w4 * 0.025;
  pos.y += wave;
  vWave = wave;

  vec4 worldPosition = modelMatrix * vec4(pos, 1.0);
  vWorldPos = worldPosition.xyz;

  gl_Position = projectionMatrix * viewMatrix * worldPosition;
}
`;

const OCEAN_FRAGMENT = /* glsl */ `
uniform float uTime;
uniform vec2 uPierCenter;
uniform vec2 uPierHalf;
uniform float uPierRot;
uniform vec4 uPilings[6];
uniform vec3 uShallow;
uniform vec3 uMid;
uniform vec3 uFar;
uniform vec3 uHorizon;
uniform vec3 uFoam;
uniform vec3 uSun;

varying vec3 vWorldPos;
varying float vWave;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float valueNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

void main() {
  vec2 p = vWorldPos.xz;
  float t = uTime;
  float radial = length(p - vec2(0.0, 2.0));

  // Turquoise shallows near the pier, deepening into sunlit sky blue.
  float depth = smoothstep(1.0, 16.0, radial);
  vec3 waterColor = mix(uShallow, uMid, depth);
  float farMix = smoothstep(16.0, 46.0, radial);
  waterColor = mix(waterColor, uFar, farMix);
  float horizonMix = smoothstep(34.0, 78.0, radial);
  waterColor = mix(waterColor, uHorizon, horizonMix);

  // Soft drifting caustic shimmer.
  float causticA = sin(p.x * 1.1 + t * 0.8 + sin(p.y * 0.7 + t * 0.4) * 1.1);
  float causticB = sin(p.y * 1.28 - t * 0.92 + sin(p.x * 0.6 - t * 0.5) * 1.1);
  float caustic = causticA * causticB;
  float causticMask = 1.0 - smoothstep(12.0, 42.0, radial);
  waterColor += uShallow * ((caustic * 0.5 + 0.5) * 0.09) * causticMask;

  // White foam lapping around the pier footprint.
  float sd = 99.0;
  if (uPierHalf.x > 0.001) {
    vec2 d = p - uPierCenter;
    float c = cos(uPierRot);
    float s = sin(uPierRot);
    vec2 q = vec2(d.x * c - d.y * s, d.x * s + d.y * c);
    vec2 boxD = abs(q) - uPierHalf;
    sd = length(max(boxD, 0.0)) + min(max(boxD.x, boxD.y), 0.0);
  }
  float outside = smoothstep(-0.08, 0.06, sd);
  float breath = 0.5 + 0.5 * sin(t * 1.2 + sd * 2.0);
  float band = (1.0 - smoothstep(0.06, 0.4 + 0.22 * breath, sd)) * outside;
  float foamNoise = valueNoise(p * 2.3 + vec2(t * 0.14, -t * 0.11));
  float pierFoam = band * (0.42 + 0.58 * smoothstep(0.2, 0.72, foamNoise + 0.15 * breath));

  // Foam rings around each pier piling.
  float pilingFoam = 0.0;
  for (int i = 0; i < 6; i++) {
    vec4 pl = uPilings[i];
    if (pl.w > 0.0) {
      float pd = distance(p, pl.xy);
      float ring = (1.0 - smoothstep(pl.z * 0.45, pl.z, pd)) * smoothstep(0.02, 0.12, pd);
      float rippleRadius = pl.z * 1.45 + 0.07 * sin(t * 1.1 + float(i));
      float ripple = (1.0 - smoothstep(0.0, 0.1, abs(pd - rippleRadius))) * 0.35;
      pilingFoam += (ring * 0.62 + ripple) * pl.w;
    }
  }
  float foamAmount = clamp(pierFoam * 0.9 + pilingFoam, 0.0, 1.0);
  waterColor = mix(waterColor, uFoam, foamAmount);

  // Sunlit glints.
  float sparkleField = valueNoise(p * 3.1 + vec2(t * 0.32, -t * 0.21));
  float sparkleFlicker = 0.5 + 0.5 * sin(t * 2.3 + p.x * 3.1 + p.y * 2.4);
  float glint = smoothstep(0.78, 0.93, sparkleField) * smoothstep(0.1, 0.85, caustic) * sparkleFlicker;
  glint *= (1.0 - smoothstep(14.0, 48.0, radial));
  waterColor += uSun * glint * 0.65;
  waterColor += uFar * smoothstep(0.06, 0.13, vWave) * 0.05 * (1.0 - horizonMix);

  float alpha = mix(0.92, 1.0, smoothstep(1.0, 26.0, radial));
  alpha = mix(alpha, 1.0, foamAmount * 0.8);

  gl_FragColor = vec4(waterColor, alpha);

  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

interface OceanHandle {
  mesh: THREE.Mesh;
  update: (elapsed: number) => void;
  setPierFootprint: (
    centerX: number,
    centerZ: number,
    halfX: number,
    halfZ: number,
    rotationY: number,
    pilings: Array<{ x: number; z: number }>,
  ) => void;
  dispose: () => void;
}

function createOcean(): OceanHandle {
  const geometry = new THREE.PlaneGeometry(120, 120, 64, 64);
  geometry.rotateX(-Math.PI / 2);

  const pilingsUniform: THREE.Vector4[] = Array.from(
    { length: 6 },
    () => new THREE.Vector4(0, 0, 0, 0),
  );
  const uniforms = {
    uTime: { value: 0 },
    uPierCenter: { value: new THREE.Vector2(0, 0.2) },
    uPierHalf: { value: new THREE.Vector2(0, 0) },
    uPierRot: { value: 0 },
    uPilings: { value: pilingsUniform },
    uShallow: { value: new THREE.Color('#63e4dd') },
    uMid: { value: new THREE.Color('#2bb6dc') },
    uFar: { value: new THREE.Color('#9bdcf6') },
    uHorizon: { value: new THREE.Color('#cdeeff') },
    uFoam: { value: new THREE.Color('#fbffff') },
    uSun: { value: new THREE.Color('#fff8dc') },
  };

  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: OCEAN_VERTEX,
    fragmentShader: OCEAN_FRAGMENT,
    transparent: true,
    depthWrite: false,
    fog: false,
    side: THREE.FrontSide,
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'math_fishing_ocean';
  mesh.position.y = 0;
  mesh.receiveShadow = false;
  mesh.castShadow = false;
  mesh.renderOrder = 0;

  let isDisposed = false;

  return {
    mesh,
    update: (elapsed: number) => {
      if (isDisposed) return;
      uniforms.uTime.value = elapsed;
    },
    setPierFootprint: (centerX, centerZ, halfX, halfZ, rotationY, pilings) => {
      if (isDisposed) return;
      uniforms.uPierCenter.value.set(centerX, centerZ);
      uniforms.uPierHalf.value.set(halfX > 0 ? Math.max(0.4, halfX) : 0, halfZ > 0 ? Math.max(0.4, halfZ) : 0);
      uniforms.uPierRot.value = rotationY;
      for (let i = 0; i < pilingsUniform.length; i += 1) {
        const piling = pilings[i];
        if (piling) pilingsUniform[i].set(piling.x, piling.z, 0.62, 1);
        else pilingsUniform[i].set(0, 0, 0, 0);
      }
    },
    dispose: () => {
      if (isDisposed) return;
      isDisposed = true;
      geometry.dispose();
      material.dispose();
    },
  };
}

/* ------------------------------------------------------------------ */
/* Props: fishing bobber & wooden bucket                               */
/* ------------------------------------------------------------------ */

function createBobber(): THREE.Group {
  const group = new THREE.Group();
  const redMat = new THREE.MeshStandardMaterial({
    color: 0xff5d6c,
    roughness: 0.42,
    metalness: 0.05,
    emissive: 0x4a0d14,
    emissiveIntensity: 0.15,
  });
  const whiteMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.45,
    metalness: 0.02,
  });

  const top = new THREE.Mesh(new THREE.SphereGeometry(0.08, 12, 10), redMat);
  top.position.y = 0.035;
  top.castShadow = true;
  group.add(top);

  const bottom = new THREE.Mesh(new THREE.SphereGeometry(0.08, 12, 10), whiteMat);
  bottom.position.y = -0.035;
  bottom.scale.set(1, 0.7, 1);
  group.add(bottom);

  const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.2, 6), whiteMat);
  stick.position.y = 0.14;
  group.add(stick);

  const tip = new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 8), redMat);
  tip.position.y = 0.245;
  group.add(tip);

  return group;
}

function createBucket(): THREE.Group {
  const group = new THREE.Group();
  const woodMap = getWoodTexture();
  const woodMat = new THREE.MeshStandardMaterial({
    map: woodMap,
    color: 0xe9c391,
    roughness: 0.84,
    metalness: 0,
    side: THREE.DoubleSide,
  });
  const woodDarkMat = new THREE.MeshStandardMaterial({
    map: woodMap,
    color: 0xc9975f,
    roughness: 0.86,
    metalness: 0,
  });
  const metalMat = new THREE.MeshStandardMaterial({
    color: 0x9aa7b3,
    roughness: 0.35,
    metalness: 0.65,
  });
  const waterMat = new THREE.MeshStandardMaterial({
    color: 0x4fd4e0,
    roughness: 0.16,
    metalness: 0.1,
    transparent: true,
    opacity: 0.92,
  });
  const fishMat = new THREE.MeshStandardMaterial({
    color: 0xff8a5c,
    roughness: 0.6,
    metalness: 0.05,
  });

  const body = new THREE.Mesh(
    new THREE.CylinderGeometry(0.36, 0.28, 0.5, 18, 1, true),
    woodMat,
  );
  body.position.y = 0.25;
  group.add(body);

  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.05, 18), woodDarkMat);
  base.position.y = 0.025;
  group.add(base);

  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.035, 8, 20), woodDarkMat);
  rim.rotation.x = Math.PI / 2;
  rim.position.y = 0.5;
  group.add(rim);

  const bandLow = new THREE.Mesh(new THREE.TorusGeometry(0.31, 0.02, 6, 20), metalMat);
  bandLow.rotation.x = Math.PI / 2;
  bandLow.position.y = 0.14;
  group.add(bandLow);

  const bandHigh = new THREE.Mesh(new THREE.TorusGeometry(0.342, 0.02, 6, 20), metalMat);
  bandHigh.rotation.x = Math.PI / 2;
  bandHigh.position.y = 0.38;
  group.add(bandHigh);

  const water = new THREE.Mesh(new THREE.CylinderGeometry(0.31, 0.31, 0.03, 18), waterMat);
  water.position.y = 0.37;
  group.add(water);

  // A little fish peeking out of the bucket.
  const fishBody = new THREE.Mesh(new THREE.SphereGeometry(0.07, 10, 8), fishMat);
  fishBody.scale.set(1.5, 0.8, 0.75);
  fishBody.position.set(-0.04, 0.45, 0.03);
  fishBody.rotation.z = 0.25;
  group.add(fishBody);

  const fishTail = new THREE.Mesh(new THREE.ConeGeometry(0.065, 0.14, 6), fishMat);
  fishTail.position.set(-0.2, 0.52, 0.03);
  fishTail.rotation.z = -0.85;
  group.add(fishTail);

  enableShadows(group);
  return group;
}

/* ------------------------------------------------------------------ */
/* Scene interfaces                                                    */
/* ------------------------------------------------------------------ */

interface SceneController {
  setAccessory: (id: AccessoryId) => void;
  setOptions: (options: QuestionOption[]) => void;
  castRod: () => void;
  playCatch: (optionId: string) => void;
  playWrongFish: (optionId: string) => void;
  resetAnimation: () => void;
}

interface FishEntry {
  optionId: string;
  object: THREE.Object3D;
  base: THREE.Vector3;
  baseScale: number;
  baseYaw: number;
  phase: number;
  speed: number;
  swayX: number;
  swayZ: number;
  state: 'idle' | 'wrong' | 'catching' | 'caught';
  wrongT: number;
  wrongDir: THREE.Vector3;
}

interface CatchAnim {
  optionId: string;
  t: number;
  duration: number;
  from: THREE.Vector3;
  to: THREE.Vector3;
  arc: number;
}

interface CatRig {
  root: THREE.Group;
  body: THREE.Group | null;
  bodyBaseY: number;
  head: THREE.Group | null;
  tail: THREE.Group | null;
  earL: THREE.Group | null;
  earR: THREE.Group | null;
}

interface Particle {
  sprite: THREE.Sprite;
  velocity: THREE.Vector3;
  age: number;
  life: number;
  spin: number;
  initialScale: number;
  gravity: number;
}

/* ------------------------------------------------------------------ */
/* Component                                                           */
/* ------------------------------------------------------------------ */

export const MathFishingScene: React.FC<MathFishingSceneProps> = ({
  mode,
  pet,
  progress,
  sound,
  onClose,
  onAnswered,
  onSwitchMode,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const controlsRef = useRef<SceneController | null>(null);
  const pillRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const catBubbleElRef = useRef<HTMLDivElement | null>(null);
  const fishClickRef = useRef<(optionId: string) => void>(() => undefined);
  const catClickRef = useRef<() => void>(() => undefined);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const petRef = useRef(pet);
  const mountedRef = useRef(true);
  const requestRef = useRef(0);
  const catchTimerRef = useRef<number | null>(null);
  const speakTimerRef = useRef<number | null>(null);
  const promptSpeakTimerRef = useRef<number | null>(null);

  petRef.current = pet;

  const [phase, setPhase] = useState<Phase>('loading');
  const [question, setQuestion] = useState<QuestionItem | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(1);
  const [hint, setHint] = useState<string | null>(null);
  const [result, setResult] = useState<AnswerSubmitResponse | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [remaining, setRemaining] = useState(progress?.remaining ?? 0);
  const [pendingMistakes, setPendingMistakes] = useState(progress?.pendingMistakes ?? 0);
  const [inputValue, setInputValue] = useState('');
  const [inputNotice, setInputNotice] = useState<string | null>(null);
  const [eliminated, setEliminated] = useState<string[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showVisual, setShowVisual] = useState(false);
  const [catBubble, setCatBubble] = useState(DEFAULT_CAT_BUBBLE);
  const [showCatchCard, setShowCatchCard] = useState(false);
  const [loadingProgress, setLoadingProgress] = useState({
    pct: 0,
    label: '正在铺好海边小木桥…',
  });
  const [sceneError, setSceneError] = useState<string | null>(null);

  /* ---------------------------- lifecycle --------------------------- */

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (catchTimerRef.current) window.clearTimeout(catchTimerRef.current);
      if (speakTimerRef.current) window.clearTimeout(speakTimerRef.current);
      if (promptSpeakTimerRef.current) window.clearTimeout(promptSpeakTimerRef.current);
    };
  }, []);

  useEffect(() => {
    return () => {
      sound.stopSpeaking();
    };
  }, [sound]);

  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', handleKey);
      document.body.style.overflow = previousOverflow;
    };
  }, [onClose]);

  useEffect(() => {
    if (progress) {
      setRemaining(progress.remaining);
      setPendingMistakes(progress.pendingMistakes);
    }
  }, [progress]);

  useEffect(() => {
    controlsRef.current?.setAccessory(pet.activeAccessory);
  }, [pet.activeAccessory]);

  /* ---------------------------- questions --------------------------- */

  const loadQuestion = useCallback(async () => {
    const token = (requestRef.current += 1);
    if (catchTimerRef.current) {
      window.clearTimeout(catchTimerRef.current);
      catchTimerRef.current = null;
    }
    if (promptSpeakTimerRef.current) {
      window.clearTimeout(promptSpeakTimerRef.current);
      promptSpeakTimerRef.current = null;
    }
    if (speakTimerRef.current) {
      window.clearTimeout(speakTimerRef.current);
      speakTimerRef.current = null;
    }
    setPhase('loading');
    setQuestion(null);
    setResult(null);
    setHint(null);
    setSelectedId(null);
    setAttempt(1);
    setSubmitting(false);
    setError(null);
    setInputValue('');
    setInputNotice(null);
    setEliminated([]);
    setShowVisual(false);
    setShowCatchCard(false);
    setCatBubble(DEFAULT_CAT_BUBBLE);
    controlsRef.current?.setOptions([]);
    controlsRef.current?.resetAnimation();

    try {
      const response = await api.getNextQuestion('math', mode);
      if (!mountedRef.current || token !== requestRef.current) return;
      setRemaining(response.remainingToday);
      if (response.reachedDailyLimit) {
        setPhase('limit');
        return;
      }
      if (!response.question) {
        setPhase('empty');
        return;
      }
      setQuestion(response.question);
      setPhase('ready');
      const spoken = response.question.audioText || response.question.prompt;
      const promptQuestion = response.question;
      promptSpeakTimerRef.current = window.setTimeout(() => {
        if (mountedRef.current && token === requestRef.current) {
          sound.speak(spoken, promptQuestion.audioLang ?? 'zh-CN');
        }
      }, 320);
    } catch (caught) {
      if (!mountedRef.current || token !== requestRef.current) return;
      const message =
        caught instanceof ApiError
          ? caught.message
          : '呼噜岛的题目暂时找不到，休息一下再来吧。';
      setError(message);
      setPhase('error');
    }
  }, [mode, sound]);

  useEffect(() => {
    void loadQuestion();
    return () => {
      requestRef.current += 1;
      sound.stopSpeaking();
    };
  }, [loadQuestion, sound]);

  useEffect(() => {
    if (phase === 'ready' && question) {
      controlsRef.current?.setOptions(question.options);
    }
  }, [phase, question]);

  /* ---------------------------- answering --------------------------- */

  const submitOption = useCallback(
    async (optionId: string) => {
      if (!question || submitting || result) return;
      if (eliminated.includes(optionId)) {
        sound.playGentleHint();
        setInputNotice(GONE_FISH_MESSAGE);
        return;
      }

      setSubmitting(true);
      setHint(null);
      setInputNotice(null);
      setSelectedId(optionId);
      setShowCatchCard(false);
      controlsRef.current?.castRod();

      try {
        const response = await api.submitAnswer({
          questionId: question.id,
          selectedOptionId: optionId,
          attemptNumber: attempt,
          isReviewMistake: mode === 'review',
        });
        if (!mountedRef.current) return;
        onAnswered(response);

        if (response.correct) {
          setResult(response);
          setSelectedId(optionId);
          setCatBubble(response.catMessage || '太棒啦！钓上来一条大鱼！');
          sound.stopSpeaking();
          sound.playSplash();
          sound.playSuccess();
          sound.playCoin();
          controlsRef.current?.playCatch(optionId);
          setRemaining(response.dailyProgress?.math?.remaining ?? remaining);
          setPendingMistakes(
            response.dailyProgress?.math?.pendingMistakes ?? pendingMistakes,
          );
          if (catchTimerRef.current) window.clearTimeout(catchTimerRef.current);
          catchTimerRef.current = window.setTimeout(() => {
            if (mountedRef.current) setShowCatchCard(true);
          }, 1050);
          if (speakTimerRef.current) window.clearTimeout(speakTimerRef.current);
          speakTimerRef.current = window.setTimeout(() => {
            if (mountedRef.current) {
              sound.speak(
                response.catMessage || '钓上来啦！',
                question.audioLang === 'en-US' ? 'en-US' : 'zh-CN',
              );
            }
          }, 900);
        } else {
          setAttempt((value) => value + 1);
          setHint(response.hint ?? question.hint ?? '再仔细看看，小狸相信你！');
          setEliminated((previous) =>
            previous.includes(optionId) ? previous : [...previous, optionId],
          );
          setInputValue('');
          setCatBubble(response.catMessage || '呀，差一点点！换一条小鱼试试看～');
          sound.playGentleHint();
          sound.speak(response.catMessage || '没关系，我们再试一次～', 'zh-CN');
          controlsRef.current?.playWrongFish(optionId);
          if (question.visualCue) setShowVisual(true);
          setRemaining(response.dailyProgress?.math?.remaining ?? remaining);
          setPendingMistakes(
            response.dailyProgress?.math?.pendingMistakes ?? pendingMistakes,
          );
        }
      } catch (caught) {
        if (!mountedRef.current) return;
        setHint(
          caught instanceof ApiError
            ? caught.message
            : '小狸刚刚走神了，再试一次试试吧～',
        );
        setSelectedId(null);
        sound.playGentleHint();
      } finally {
        if (mountedRef.current) setSubmitting(false);
      }
    },
    [
      question,
      submitting,
      result,
      eliminated,
      attempt,
      mode,
      sound,
      onAnswered,
      remaining,
      pendingMistakes,
    ],
  );

  const handleFishClick = useCallback(
    (optionId: string) => {
      if (!question || submitting || result) return;
      const option = question.options.find((entry) => entry.id === optionId);
      if (!option) return;
      if (eliminated.includes(optionId)) {
        sound.playGentleHint();
        setInputNotice(GONE_FISH_MESSAGE);
        return;
      }
      sound.playClick();
      setInputValue(option.label);
      void submitOption(optionId);
    },
    [question, submitting, result, eliminated, sound, submitOption],
  );

  const handleCatClick = useCallback(() => {
    sound.playMeow();
    setCatBubble('喵～一起数一数，哪条小鱼身上的答案是对的吧！');
  }, [sound]);

  const handleTypedSubmit = (event?: React.FormEvent) => {
    event?.preventDefault();
    if (!question || submitting || result) return;
    const raw = inputValue.trim();
    if (!raw) {
      sound.playGentleHint();
      setInputNotice('先在下面输入答案，或者直接点水里的小鱼吧～');
      inputRef.current?.focus();
      return;
    }
    const matched = matchOption(raw, question.options);
    if (!matched) {
      sound.playGentleHint();
      setInputNotice(PILLAR_FALLBACK_MESSAGE);
      return;
    }
    setInputNotice(null);
    sound.playClick();
    if (!eliminated.includes(matched.id)) setInputValue(matched.label);
    void submitOption(matched.id);
  };

  const replayQuestion = () => {
    if (!question) return;
    const text = question.audioText || question.prompt;
    sound.speak(text, question.audioLang ?? 'zh-CN');
  };

  fishClickRef.current = handleFishClick;
  catClickRef.current = handleCatClick;

  /* ------------------------ boot the 3D world ----------------------- */

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return undefined;

    let disposed = false;
    let raf = 0;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        powerPreference: 'high-performance',
      });
    } catch {
      setSceneError('这台设备暂时打不开 3D 海边码头，试试用平板或电脑的浏览器打开吧。');
      return undefined;
    }

    const getSize = (): { width: number; height: number } => ({
      width: Math.max(1, mount.clientWidth || window.innerWidth),
      height: Math.max(1, mount.clientHeight || window.innerHeight),
    });
    let size = getSize();

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(size.width, size.height, false);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.94;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.domElement.className = 'mf-canvas';
    mount.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const storybookEnv = setupStorybookEnvironment(renderer, scene);
    const skyTexture = makeSkyTexture();
    scene.background = skyTexture;
    scene.fog = new THREE.FogExp2(0xcdeeff, 0.005);

    const camera = new THREE.PerspectiveCamera(42, size.width / size.height, 0.1, 240);
    const applyCamera = (): void => {
      camera.aspect = size.width / size.height;
      const aspect = camera.aspect;
      const narrow = aspect < 1.05 ? 1 + (1.05 - aspect) * 0.55 : 1;
      camera.position.set(0, 4.15 * Math.min(1.18, narrow), 9.8 * narrow);
      camera.lookAt(CAMERA_TARGET);
      camera.updateProjectionMatrix();
    };
    applyCamera();

    /* Lights ------------------------------------------------------- */
    const hemisphere = new THREE.HemisphereLight(0xdaf4ff, 0x6ea85e, 0.68);
    scene.add(hemisphere);

    const ambient = new THREE.AmbientLight(0xfff5e4, 0.16);
    scene.add(ambient);

    const sun = new THREE.DirectionalLight(0xfff0cc, 1.55);
    sun.position.set(12, 19, 12);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.near = 1;
    sun.shadow.camera.far = 60;
    sun.shadow.camera.left = -14;
    sun.shadow.camera.right = 14;
    sun.shadow.camera.top = 14;
    sun.shadow.camera.bottom = -14;
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.03;
    sun.shadow.radius = 3;
    scene.add(sun);
    scene.add(sun.target);
    sun.target.position.set(0, 0.6, 1.0);

    const glowTexture = makeGlowTexture();
    const sunSprite = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: glowTexture,
        transparent: true,
        depthWrite: false,
        opacity: 0.82,
        fog: false,
      }),
    );
    sunSprite.position.set(-18, 16, -26);
    sunSprite.scale.setScalar(28);
    scene.add(sunSprite);

    /* Clouds ------------------------------------------------------- */
    const cloudMaterial = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 1,
      metalness: 0,
      transparent: true,
      opacity: 0.94,
      fog: false,
    });
    const puffGeometry = new THREE.SphereGeometry(1, 12, 9);
    const clouds: Array<{ group: THREE.Group; speed: number }> = [];
    const cloudLayout = [
      { x: -11, y: 9.6, z: -15, s: 2.5, speed: 0.16 },
      { x: 6, y: 11.2, z: -19, s: 3.2, speed: 0.1 },
      { x: 15, y: 8.8, z: -10, s: 2.1, speed: 0.2 },
      { x: -18, y: 12.4, z: -7, s: 2.7, speed: 0.12 },
      { x: 1, y: 13.4, z: -26, s: 4.0, speed: 0.08 },
    ];
    cloudLayout.forEach((config) => {
      const group = new THREE.Group();
      const puffCount = 4 + Math.floor(Math.random() * 3);
      for (let i = 0; i < puffCount; i += 1) {
        const puff = new THREE.Mesh(puffGeometry, cloudMaterial);
        puff.position.set(
          (i - puffCount / 2) * 0.9 + Math.random() * 0.3,
          Math.random() * 0.4,
          Math.random() * 0.5 - 0.25,
        );
        puff.scale.set(1.1 + Math.random() * 0.5, 0.72 + Math.random() * 0.25, 0.9);
        group.add(puff);
      }
      group.position.set(config.x, config.y, config.z);
      group.scale.setScalar(config.s * 0.55);
      scene.add(group);
      clouds.push({ group, speed: config.speed });
    });

    /* Ocean, textures, props -------------------------------------- */
    const ocean = createOcean();
    scene.add(ocean.mesh);

    const heartTexture = makeHeartTexture();
    const starTexture = makeStarTexture();
    const splashTexture = makeSplashTexture();
    const particles: Particle[] = [];

    const fishGroup = new THREE.Group();
    fishGroup.name = 'math_fishing_fish';
    scene.add(fishGroup);

    const bobber = createBobber();
    bobber.position.set(0.84, 0.08, 2.5);
    scene.add(bobber);
    const bobberBase = new THREE.Vector3(0.84, 0.08, 2.5);
    let bobberJiggle = 0;

    const LINE_POINTS = 18;
    const linePositions = new Float32Array(LINE_POINTS * 3);
    const lineGeometry = new THREE.BufferGeometry();
    const linePosAttr = new THREE.BufferAttribute(linePositions, 3);
    lineGeometry.setAttribute('position', linePosAttr);
    const lineMaterial = new THREE.LineBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.92,
    });
    const fishingLine = new THREE.Line(lineGeometry, lineMaterial);
    fishingLine.frustumCulled = false;
    scene.add(fishingLine);

    /* Mutable scene state ------------------------------------------ */
    let elapsed = 0;

    const fishEntries: FishEntry[] = [];
    const fishPickables: THREE.Object3D[] = [];
    let fishTemplate: THREE.Object3D | null = null;
    let currentOptions: QuestionOption[] = [];
    let catchAnim: CatchAnim | null = null;

    let castActive = false;
    let castStart = -10;
    let rodCheerStart = -1;
    let catCelebrateStart = -1;
    let catEncourageStart = -1;

    let kidRoot: THREE.Group | null = null;
    let kidRodPivot: THREE.Group | null = null;
    let rodTipObject: THREE.Object3D | null = null;
    let kidHeadPivot: THREE.Group | null = null;
    let kidArmRPivot: THREE.Group | null = null;
    let kidArmLPivot: THREE.Group | null = null;

    let catRig: CatRig | null = null;
    let catPickRoot: THREE.Object3D | null = null;
    let catMixer: THREE.AnimationMixer | null = null;
    let catIdleAction: THREE.AnimationAction | null = null;
    let catJumpAction: THREE.AnimationAction | null = null;
    let activeCatAction: THREE.AnimationAction | null = null;
    let activeCatKey: 'idle' | 'jump' | null = null;
    const accessoryNodes: Partial<Record<'acc_scarf' | 'acc_bow' | 'acc_hat', THREE.Object3D>> =
      {};
    let currentAccessory: AccessoryId = petRef.current.activeAccessory;

    let chestPivot: THREE.Group | null = null;
    let chestOpen = 0;
    let chestTarget = 0;

    const dockMeshes: THREE.Mesh[] = [];
    const dockPilings: Array<{ x: number; z: number }> = [];
    let fallbackPier: THREE.Group | null = null;
    let pierBox = new THREE.Box3(
      new THREE.Vector3(-2.9, -0.55, -2.4),
      new THREE.Vector3(2.9, 2.8, 1.35),
    );
    let pierFrontZ = 1.35;
    let deckFallback = 1.0;
    const pierFootprint = {
      centerX: 0,
      centerZ: 0.2,
      halfX: 2.8,
      halfZ: 1.5,
      rotationY: 0,
    };
    const deckRay = new THREE.Raycaster();
    const rayOrigin = new THREE.Vector3();
    const rayDir = new THREE.Vector3(0, -1, 0);

    let kidSpot = { x: 0.66, y: 1.0, z: 0.72 };
    let catSpot = { x: -0.62, y: 1.0, z: 0.76 };
    let bucketSpot = { x: 1.6, y: 1.0, z: 0.45 };
    const bucketTarget = new THREE.Vector3(1.6, 1.62, 0.45);

    /* Particle bursts ---------------------------------------------- */
    const spawnBurst = (
      kind: 'heart' | 'star' | 'splash',
      origin: THREE.Vector3,
      count = 10,
      strength = 1,
    ): void => {
      const texture =
        kind === 'heart' ? heartTexture : kind === 'star' ? starTexture : splashTexture;
      for (let i = 0; i < count; i += 1) {
        const material = new THREE.SpriteMaterial({
          map: texture,
          transparent: true,
          depthWrite: false,
          opacity: 0,
          rotation: kind === 'splash' ? 0 : Math.random() * Math.PI,
        });
        const sprite = new THREE.Sprite(material);
        const angle = Math.random() * Math.PI * 2;
        const radius =
          kind === 'splash' ? 0.05 + Math.random() * 0.35 : 0.1 + Math.random() * 0.45;
        sprite.position.set(
          origin.x + Math.cos(angle) * radius,
          origin.y + (kind === 'splash' ? Math.random() * 0.1 : Math.random() * 0.3),
          origin.z + Math.sin(angle) * radius * 0.7,
        );
        const scale =
          (kind === 'splash' ? 0.14 + Math.random() * 0.12 : 0.16 + Math.random() * 0.15) *
          strength;
        sprite.scale.setScalar(scale);
        scene.add(sprite);
        const speed =
          (kind === 'splash' ? 0.85 + Math.random() * 0.85 : 0.45 + Math.random() * 0.45) *
          strength;
        particles.push({
          sprite,
          velocity: new THREE.Vector3(
            Math.cos(angle) *
              (0.35 + Math.random() * 0.55) *
              strength *
              (kind === 'splash' ? 1.2 : 0.6),
            speed * (kind === 'splash' ? 1.5 : 1.0),
            Math.sin(angle) *
              (0.3 + Math.random() * 0.45) *
              strength *
              (kind === 'splash' ? 1.1 : 0.6),
          ),
          age: 0,
          life: kind === 'splash' ? 0.65 + Math.random() * 0.35 : 1.2 + Math.random() * 0.7,
          spin: kind === 'splash' ? 0 : (Math.random() - 0.5) * 1.6,
          initialScale: scale,
          gravity: kind === 'splash' ? -4.2 : 0.12,
        });
      }
    };

    /* Fish management ---------------------------------------------- */
    const clearFish = (): void => {
      for (const fish of fishEntries) {
        fishGroup.remove(fish.object);
        fish.object.traverse((child) => {
          const mesh = child as THREE.Mesh;
          if (!mesh.isMesh) return;
          const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          materials.forEach((material) => material.dispose());
        });
      }
      fishEntries.length = 0;
      fishPickables.length = 0;
    };

    const rebuildFish = (): void => {
      clearFish();
      catchAnim = null;
      if (!fishTemplate || currentOptions.length === 0) return;
      const halfWidth = computeFishHalfWidth(camera, size);
      const slots = computeFishSlots(currentOptions.length, halfWidth);
      const template = fishTemplate;
      currentOptions.forEach((option, index) => {
        const fishScene = template.clone(true);
        const tint = new THREE.Color(FISH_TINTS[index % FISH_TINTS.length]);
        fishScene.traverse((child) => {
          const mesh = child as THREE.Mesh;
          if (!mesh.isMesh) return;
          const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          const cloned = materials.map((material) => {
            const copy = material.clone();
            if (copy.name !== 'eye_white' && copy.name !== 'eye_black') {
              const std = copy as THREE.MeshStandardMaterial;
              if (std.color) std.color.set(tint);
              if (std.emissive) {
                std.emissive.set(tint);
                std.emissiveIntensity = 0.08;
              }
            }
            return copy;
          });
          mesh.material = Array.isArray(mesh.material) ? cloned : cloned[0];
          mesh.userData.optionId = option.id;
          mesh.castShadow = true;
          mesh.receiveShadow = false;
        });
        enhanceModelMaterials(fishScene, 'decor');
        const scale = 1.35;
        fishScene.scale.setScalar(scale);
        const slot = slots[index] ?? { x: 0, z: 4.15 };
        // baseYaw stores loop direction (+1 clockwise / -1 counter-clockwise)
        const loopDir = index % 2 === 0 ? 1 : -1;
        fishScene.position.set(slot.x, 0.03, slot.z);
        fishScene.rotation.set(0, loopDir > 0 ? 0 : Math.PI, 0);
        fishGroup.add(fishScene);
        fishEntries.push({
          optionId: option.id,
          object: fishScene,
          base: new THREE.Vector3(slot.x, 0.03, slot.z),
          baseScale: scale,
          baseYaw: loopDir,
          phase: index * 1.65 + 0.4,
          speed: 0.72 + (index % 3) * 0.12,
          swayX: 0.48 + (index % 2) * 0.14,
          swayZ: 0.24 + (index % 2) * 0.08,
          state: 'idle',
          wrongT: 0,
          wrongDir: new THREE.Vector3(),
        });
        fishPickables.push(fishScene);
      });
    };

    const relayoutFish = (): void => {
      if (fishEntries.length === 0) return;
      const halfWidth = computeFishHalfWidth(camera, size);
      const slots = computeFishSlots(fishEntries.length, halfWidth);
      fishEntries.forEach((fish, index) => {
        const slot = slots[index];
        if (!slot) return;
        fish.base.x = slot.x;
        fish.base.z = slot.z;
      });
    };

    const setOptions = (options: QuestionOption[]): void => {
      currentOptions = options;
      rebuildFish();
    };

    /* Dock placement ----------------------------------------------- */
    const buildFallbackPier = (): void => {
      const pierGroup = new THREE.Group();
      const plankMat = new THREE.MeshStandardMaterial({
        map: getWoodTexture(),
        color: 0xf2d4a8,
        roughness: 0.86,
        metalness: 0,
      });
      const deck = new THREE.Mesh(new THREE.BoxGeometry(5.8, 0.2, 2.5), plankMat);
      deck.position.set(0, 0.95, 0.1);
      pierGroup.add(deck);
      const pilingMat = new THREE.MeshStandardMaterial({
        map: getWoodTexture(),
        color: 0xc99c6a,
        roughness: 0.9,
        metalness: 0,
      });
      const pilingGeo = new THREE.CylinderGeometry(0.12, 0.14, 1.7, 10);
      const pilingPositions: Array<[number, number]> = [
        [-2.5, 1.15],
        [-0.8, 1.15],
        [0.9, 1.15],
        [2.6, 1.15],
        [-2.5, -1.0],
        [2.6, -1.0],
      ];
      pilingPositions.forEach(([px, pz]) => {
        const piling = new THREE.Mesh(pilingGeo, pilingMat);
        piling.position.set(px, 0.1, pz);
        pierGroup.add(piling);
      });
      enableShadows(pierGroup);
      scene.add(pierGroup);
      fallbackPier = pierGroup;
      scene.updateMatrixWorld(true);
      pierBox = new THREE.Box3(
        new THREE.Vector3(-2.9, -0.75, -1.15),
        new THREE.Vector3(2.9, 1.05, 1.35),
      );
      pierFrontZ = 1.35;
      deckFallback = 1.05;
      pierFootprint.centerX = 0;
      pierFootprint.centerZ = 0.1;
      pierFootprint.halfX = 2.9;
      pierFootprint.halfZ = 1.25;
      pierFootprint.rotationY = 0;
      dockPilings.push(...pilingPositions.map(([x, z]) => ({ x, z })));
    };

    const mountDock = (gltf: GLTF | null): void => {
      if (!gltf) {
        buildFallbackPier();
        return;
      }
      const dock = gltf.scene;
      dock.position.set(0, 0, 0);
      dock.rotation.set(0, 0, 0);
      dock.scale.setScalar(1);
      dock.updateMatrixWorld(true);

      const preBox = new THREE.Box3().setFromObject(dock);
      if (preBox.isEmpty()) {
        buildFallbackPier();
        return;
      }
      const preSize = preBox.getSize(new THREE.Vector3());
      const maxHoriz = Math.max(preSize.x, preSize.z);
      let scale = 1;
      if (maxHoriz > 0.001 && (maxHoriz < 2.2 || maxHoriz > 12)) {
        scale = 6.8 / maxHoriz;
      }
      dock.scale.setScalar(scale);
      dock.rotation.y = -0.34;
      dock.updateMatrixWorld(true);

      const rotatedBox = new THREE.Box3().setFromObject(dock);
      const rotatedCenter = rotatedBox.getCenter(new THREE.Vector3());
      dock.position.x += -rotatedCenter.x;
      dock.position.z += 1.35 - rotatedBox.max.z;
      dock.position.y += -0.55 - rotatedBox.min.y;
      dock.updateMatrixWorld(true);

      enableShadows(dock);
      enhanceModelMaterials(dock, 'dock');
      scene.add(dock);
      scene.updateMatrixWorld(true);

      dock.traverse((child) => {
        const mesh = child as THREE.Mesh;
        if (mesh.isMesh) dockMeshes.push(mesh);
      });

      const finalBox = new THREE.Box3().setFromObject(dock);
      pierBox = finalBox;
      pierFrontZ = finalBox.max.z;

      const localHalfX = (preSize.x * scale) / 2;
      const localHalfZ = (preSize.z * scale) / 2;
      const rotatedHalfZ = (rotatedBox.max.z - rotatedBox.min.z) / 2;
      pierFootprint.centerX = 0;
      pierFootprint.centerZ = 1.35 - rotatedHalfZ;
      pierFootprint.halfX = Math.max(0.45, localHalfX);
      pierFootprint.halfZ = Math.max(0.45, localHalfZ);
      pierFootprint.rotationY = dock.rotation.y;

      const cosR = Math.cos(dock.rotation.y);
      const sinR = Math.sin(dock.rotation.y);
      const marginX = Math.min(0.35, localHalfX * 0.3);
      const marginZ = Math.min(0.35, localHalfZ * 0.3);
      const localCorners: Array<[number, number]> = [
        [-localHalfX + marginX, localHalfZ - marginZ],
        [localHalfX - marginX, localHalfZ - marginZ],
        [-localHalfX + marginX, -localHalfZ + marginZ],
        [localHalfX - marginX, -localHalfZ + marginZ],
        [0, localHalfZ - marginZ],
        [0, -localHalfZ + marginZ],
      ];
      localCorners.forEach(([lx, lz]) => {
        dockPilings.push({
          x: pierFootprint.centerX + lx * cosR + lz * sinR,
          z: pierFootprint.centerZ - lx * sinR + lz * cosR,
        });
      });

      // Estimate the pier deck height from upward-facing surfaces.
      const sampleYs: number[] = [];
      for (const sx of [-0.7, 0, 0.7]) {
        for (const sz of [-0.4, 0.25, 0.8]) {
          rayOrigin.set(sx, 14, sz);
          deckRay.set(rayOrigin, rayDir);
          const hits = deckRay.intersectObjects(dockMeshes, false);
          for (const hit of hits) {
            if (!hit.face) continue;
            const normal = hit.face.normal
              .clone()
              .transformDirection(hit.object.matrixWorld);
            if (normal.y > 0.5 && hit.point.y > 0.1) {
              sampleYs.push(hit.point.y);
              break;
            }
          }
        }
      }
      if (sampleYs.length > 0) {
        sampleYs.sort((a, b) => a - b);
        deckFallback = THREE.MathUtils.clamp(
          sampleYs[Math.floor(sampleYs.length * 0.35)],
          0.35,
          2.4,
        );
      } else {
        deckFallback = THREE.MathUtils.clamp(
          finalBox.min.y + (finalBox.max.y - finalBox.min.y) * 0.38,
          0.4,
          2.2,
        );
      }

      const lid = dock.getObjectByName('chest_lid');
      if (lid) chestPivot = createPivot(lid, 'hinge');
      const coins = dock.getObjectByName('chest_coins');
      if (coins) {
        coins.traverse((child) => {
          const mesh = child as THREE.Mesh;
          if (!mesh.isMesh) return;
          const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          materials.forEach((material) => {
            const std = material as THREE.MeshStandardMaterial;
            if (std.isMeshStandardMaterial) {
              std.emissive.set(0xffc94d);
              std.emissiveIntensity = 0.55;
            }
          });
        });
      }
    };

    const findDeckSpot = (
      preferredX: number,
      preferredZ: number,
    ): { x: number; y: number; z: number; onDeck: boolean } => {
      if (dockMeshes.length === 0) {
        return { x: preferredX, y: deckFallback, z: preferredZ, onDeck: false };
      }
      const candidates: Array<[number, number]> = [
        [preferredX, preferredZ],
        [preferredX * 0.75, preferredZ - 0.2],
        [preferredX * 0.5, preferredZ - 0.35],
        [0, preferredZ - 0.4],
        [0, 0.25],
      ];
      for (const [x, z] of candidates) {
        rayOrigin.set(x, 14, z);
        deckRay.set(rayOrigin, rayDir);
        const hits = deckRay.intersectObjects(dockMeshes, false);
        for (const hit of hits) {
          if (!hit.face) continue;
          const normal = hit.face.normal.clone().transformDirection(hit.object.matrixWorld);
          if (
            normal.y > 0.5 &&
            hit.point.y > 0.1 &&
            hit.point.y <= deckFallback + 0.4
          ) {
            return {
              x,
              y: THREE.MathUtils.clamp(hit.point.y, 0.35, 2.6),
              z,
              onDeck: true,
            };
          }
        }
      }
      return { x: preferredX, y: deckFallback, z: preferredZ, onDeck: false };
    };

    /* Kid + fishing rod -------------------------------------------- */
    const buildRod = (wrapper: THREE.Group, handLocal: THREE.Vector3): void => {
      const rodPivot = new THREE.Group();
      rodPivot.position.copy(handLocal);
      rodPivot.rotation.set(ROD_BASE_PITCH, 0, -0.18);
      wrapper.add(rodPivot);
      kidRodPivot = rodPivot;

      const rodMat = new THREE.MeshStandardMaterial({
        color: 0xf2c14e,
        roughness: 0.52,
        metalness: 0.16,
        emissive: 0x5a3b00,
        emissiveIntensity: 0.12,
      });
      const rodMesh = new THREE.Mesh(
        new THREE.CylinderGeometry(0.018, 0.046, 2.75, 10, 1),
        rodMat,
      );
      rodMesh.position.y = 1.375;
      rodMesh.castShadow = true;
      rodPivot.add(rodMesh);

      const bandMat = new THREE.MeshStandardMaterial({
        color: 0xb57a1f,
        roughness: 0.6,
        metalness: 0.2,
      });
      [0.55, 1.35, 2.15].forEach((bandY) => {
        const band = new THREE.Mesh(
          new THREE.TorusGeometry(Math.max(0.02, 0.034 - bandY * 0.004), 0.008, 6, 12),
          bandMat,
        );
        band.rotation.x = Math.PI / 2;
        band.position.y = bandY;
        rodPivot.add(band);
      });

      const handleMat = new THREE.MeshStandardMaterial({
        color: 0x8a5a2e,
        roughness: 0.8,
        metalness: 0.05,
      });
      const handle = new THREE.Mesh(
        new THREE.CylinderGeometry(0.05, 0.055, 0.52, 10),
        handleMat,
      );
      handle.position.y = -0.1;
      handle.castShadow = true;
      rodPivot.add(handle);

      const reelMat = new THREE.MeshStandardMaterial({
        color: 0x63c4f2,
        roughness: 0.4,
        metalness: 0.35,
      });
      const reel = new THREE.Mesh(new THREE.TorusGeometry(0.09, 0.03, 8, 16), reelMat);
      reel.position.set(0.09, 0.42, 0.03);
      reel.rotation.y = Math.PI / 2;
      rodPivot.add(reel);

      const tipMat = new THREE.MeshStandardMaterial({
        color: 0xff7e8f,
        roughness: 0.4,
        metalness: 0.05,
      });
      const tipMesh = new THREE.Mesh(new THREE.SphereGeometry(0.03, 8, 8), tipMat);
      tipMesh.position.y = 2.76;
      rodPivot.add(tipMesh);

      rodTipObject = new THREE.Object3D();
      rodTipObject.position.set(0, 2.78, 0);
      rodPivot.add(rodTipObject);
    };

    const mountKid = (gltf: GLTF | null): void => {
      if (!gltf) return;
      const kidScene = gltf.scene;
      kidScene.position.set(0, 0, 0);
      kidScene.rotation.set(0, 0, 0);
      kidScene.scale.setScalar(1);
      kidScene.updateMatrixWorld(true);
      enableShadows(kidScene);
      enhanceModelMaterials(kidScene, 'kid');

      const wrapper = new THREE.Group();
      wrapper.name = 'kid_root';
      wrapper.position.set(kidSpot.x, kidSpot.y, kidSpot.z);
      wrapper.rotation.y = 0.1;
      wrapper.scale.setScalar(0.95);
      wrapper.add(kidScene);
      scene.add(wrapper);
      scene.updateMatrixWorld(true);
      kidRoot = wrapper;

      const headNode = kidScene.getObjectByName('kid_head') ?? null;
      const armLNode = kidScene.getObjectByName('kid_arm_l') ?? null;
      const armRNode = kidScene.getObjectByName('kid_arm_r') ?? null;

      kidHeadPivot = headNode ? createPivot(headNode, 'base') : null;
      kidArmRPivot = armRNode ? createPivot(armRNode, 'top') : null;
      kidArmLPivot = armLNode ? createPivot(armLNode, 'top') : null;

      const handLocal = new THREE.Vector3(-0.34, 1.02, 0.22);
      if (armRNode) {
        wrapper.updateMatrixWorld(true);
        const armBox = new THREE.Box3().setFromObject(armRNode);
        if (!armBox.isEmpty()) {
          const armCenter = armBox.getCenter(new THREE.Vector3());
          const handWorld = new THREE.Vector3(
            armCenter.x,
            armBox.min.y + 0.03,
            armCenter.z,
          );
          handLocal.copy(wrapper.worldToLocal(handWorld));
          handLocal.x = THREE.MathUtils.clamp(handLocal.x, -0.75, 0.75);
          handLocal.y = THREE.MathUtils.clamp(handLocal.y, 0.55, 1.55);
          handLocal.z = THREE.MathUtils.clamp(handLocal.z, -0.45, 0.6);
        }
      }
      buildRod(wrapper, handLocal);
    };

    /* Xiao Li (cat) ------------------------------------------------- */
    const applyAccessory = (id: AccessoryId): void => {
      currentAccessory = id;
      (['acc_scarf', 'acc_bow', 'acc_hat'] as const).forEach((key) => {
        const node = accessoryNodes[key];
        if (node) node.visible = id === key;
      });
    };

    const fadeToCatAction = (
      key: 'idle' | 'jump',
      action: THREE.AnimationAction | null,
    ): void => {
      if (!action) return;
      if (activeCatKey === key && activeCatAction === action) return;
      const previous = activeCatAction;
      action.reset();
      action.setEffectiveWeight(1);
      action.fadeIn(0.18).play();
      if (previous && previous !== action) previous.fadeOut(0.18);
      activeCatAction = action;
      activeCatKey = key;
    };

    const mountCat = (gltf: GLTF | null): void => {
      if (!gltf) return;
      const modelScene = gltf.scene;

      if (catRig) {
        scene.remove(catRig.root);
        disposeObject(catRig.root);
        catRig = null;
      }
      catPickRoot = null;
      if (catMixer) {
        catMixer.stopAllAction();
        catMixer = null;
      }
      catIdleAction = null;
      catJumpAction = null;
      activeCatAction = null;
      activeCatKey = null;
      (['acc_scarf', 'acc_bow', 'acc_hat'] as const).forEach((key) => {
        delete accessoryNodes[key];
      });

      modelScene.position.set(0, 0, 0);
      modelScene.rotation.set(0, 0, 0);
      modelScene.scale.setScalar(1);
      modelScene.updateMatrixWorld(true);

      const hasScultaRig = Boolean(
        modelScene.getObjectByName('cat_body') ||
          modelScene.getObjectByName('cat_head') ||
          modelScene.getObjectByName('cat_tail'),
      );
      if (hasScultaRig) {
        modelScene.scale.setScalar(1.05);
      } else {
        const box = new THREE.Box3().setFromObject(modelScene);
        if (!box.isEmpty()) {
          const boxSize = box.getSize(new THREE.Vector3());
          const fitScale = boxSize.y > 1e-4 ? 1.28 / boxSize.y : 1;
          const center = box.getCenter(new THREE.Vector3());
          modelScene.scale.setScalar(fitScale);
          modelScene.position.set(
            -center.x * fitScale,
            -box.min.y * fitScale,
            -center.z * fitScale,
          );
        }
      }

      enableShadows(modelScene);
      enhanceModelMaterials(modelScene, 'cat');

      const wrapper = new THREE.Group();
      wrapper.name = 'cat_root';
      wrapper.position.set(catSpot.x, catSpot.y, catSpot.z);
      wrapper.rotation.y = 0.24;
      wrapper.add(modelScene);
      scene.add(wrapper);
      scene.updateMatrixWorld(true);

      accessoryNodes.acc_scarf = modelScene.getObjectByName('acc_scarf') ?? undefined;
      accessoryNodes.acc_bow = modelScene.getObjectByName('acc_bow') ?? undefined;
      accessoryNodes.acc_hat = modelScene.getObjectByName('acc_hat') ?? undefined;

      const bodyNode = modelScene.getObjectByName('cat_body') ?? null;
      const headNode = modelScene.getObjectByName('cat_head') ?? null;
      const tailNode = modelScene.getObjectByName('cat_tail') ?? null;
      const earLNode = modelScene.getObjectByName('ear_l') ?? null;
      const earRNode = modelScene.getObjectByName('ear_r') ?? null;

      const bodyPivot = bodyNode ? createPivot(bodyNode, 'center') : null;
      catRig = {
        root: wrapper,
        body: bodyPivot,
        bodyBaseY: bodyPivot ? bodyPivot.position.y : 0,
        head: headNode ? createPivot(headNode, 'center') : null,
        tail: tailNode ? createPivot(tailNode, 'tail') : null,
        earL: earLNode ? createPivot(earLNode, 'center') : null,
        earR: earRNode ? createPivot(earRNode, 'center') : null,
      };
      catPickRoot = wrapper;

      if (gltf.animations.length > 0) {
        catMixer = new THREE.AnimationMixer(modelScene);
        const pickClip = (pattern: RegExp): THREE.AnimationClip | null =>
          gltf.animations.find((clip) => pattern.test(clip.name.toLowerCase())) ?? null;
        const idleClip = pickClip(/idle|breathe|stand/) ?? gltf.animations[0] ?? null;
        const jumpClip = pickClip(/jump|happy|play|hop|celebrate/) ?? null;
        if (idleClip) {
          catIdleAction = catMixer.clipAction(idleClip);
          catIdleAction.setLoop(THREE.LoopRepeat, Infinity);
        }
        if (jumpClip) {
          catJumpAction = catMixer.clipAction(jumpClip);
          catJumpAction.setLoop(THREE.LoopOnce, 1);
          catJumpAction.clampWhenFinished = true;
        }
        if (catIdleAction) {
          catIdleAction.play();
          activeCatAction = catIdleAction;
          activeCatKey = 'idle';
        }
      }

      applyAccessory(currentAccessory);
    };

    /* Scene controller actions ------------------------------------- */
    const castRod = (): void => {
      castActive = true;
      castStart = elapsed;
      bobberJiggle = 0.85;
    };

    const playCatch = (optionId: string): void => {
      const fish = fishEntries.find((entry) => entry.optionId === optionId);
      if (!fish) return;
      fish.state = 'catching';
      const from = fish.object.position.clone();
      catchAnim = {
        optionId,
        t: 0,
        duration: 1.15,
        from,
        to: bucketTarget.clone(),
        arc: 2.65,
      };
      spawnBurst('splash', new THREE.Vector3(from.x, 0.14, from.z), 20, 1.15);
      rodCheerStart = elapsed;
      catCelebrateStart = elapsed;
      bobberJiggle = 0.7;
      chestTarget = 1;
      window.setTimeout(() => {
        if (!disposed) chestTarget = 0;
      }, 1800);
      spawnBurst(
        'heart',
        new THREE.Vector3(catSpot.x, catSpot.y + 1.35, catSpot.z + 0.1),
        8,
        1.0,
      );
      spawnBurst(
        'star',
        new THREE.Vector3(kidSpot.x, kidSpot.y + 1.6, kidSpot.z + 0.1),
        10,
        1.0,
      );
    };

    const playWrongFish = (optionId: string): void => {
      const fish = fishEntries.find((entry) => entry.optionId === optionId);
      if (!fish || fish.state !== 'idle') return;
      fish.state = 'wrong';
      fish.wrongT = 0;
      const dirX = fish.base.x >= 0 ? 1 : -1;
      // Flee strictly seaward (+Z) away from the pier and shore.
      fish.wrongDir.set(dirX * 0.75, 0, 0.85).normalize();
      spawnBurst(
        'splash',
        new THREE.Vector3(fish.object.position.x, 0.14, fish.object.position.z),
        9,
        0.8,
      );
      bobberJiggle = 0.5;
      catEncourageStart = elapsed;
    };

    const triggerCatHappy = (): void => {
      catCelebrateStart = elapsed;
      if (catRig) {
        spawnBurst(
          'heart',
          new THREE.Vector3(
            catRig.root.position.x,
            catRig.root.position.y + 1.35,
            catRig.root.position.z + 0.12,
          ),
          7,
          0.95,
        );
      }
    };

    const resetAnimation = (): void => {
      castActive = false;
      rodCheerStart = -1;
      catCelebrateStart = -1;
      catEncourageStart = -1;
      chestTarget = 0;
      catchAnim = null;
    };

    controlsRef.current = {
      setAccessory: applyAccessory,
      setOptions,
      castRod,
      playCatch,
      playWrongFish,
      resetAnimation,
    };

    /* Interaction -------------------------------------------------- */
    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    const pointerDownPos = { x: 0, y: 0 };

    const onPointerDown = (event: PointerEvent): void => {
      pointerDownPos.x = event.clientX;
      pointerDownPos.y = event.clientY;
    };

    const onPointerUp = (event: PointerEvent): void => {
      const distance = Math.hypot(
        event.clientX - pointerDownPos.x,
        event.clientY - pointerDownPos.y,
      );
      if (distance > 10) return;
      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;
      pointerNdc.set(
        ((event.clientX - rect.left) / rect.width) * 2 - 1,
        -((event.clientY - rect.top) / rect.height) * 2 + 1,
      );
      raycaster.setFromCamera(pointerNdc, camera);

      if (fishPickables.length > 0) {
        const fishHits = raycaster.intersectObjects(fishPickables, true);
        for (const hit of fishHits) {
          let current: THREE.Object3D | null = hit.object;
          while (current && !current.userData.optionId) current = current.parent;
          const optionId = current?.userData.optionId as string | undefined;
          if (optionId) {
            fishClickRef.current(optionId);
            return;
          }
        }
      }

      if (catPickRoot) {
        const catHits = raycaster.intersectObject(catPickRoot, true);
        if (catHits.length > 0) {
          triggerCatHappy();
          catClickRef.current();
        }
      }
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);

    /* Resize ------------------------------------------------------- */
    const resizeObserver = new ResizeObserver(() => {
      size = getSize();
      renderer.setSize(size.width, size.height, false);
      applyCamera();
      relayoutFish();
    });
    resizeObserver.observe(mount);

    /* Load assets & assemble --------------------------------------- */
    const loader = new GLTFLoader();
    const TOTAL_ASSETS = 4;
    let loadedAssets = 0;
    const bump = (label: string): void => {
      loadedAssets += 1;
      if (!disposed) {
        setLoadingProgress({
          pct: Math.round((loadedAssets / TOTAL_ASSETS) * 100),
          label,
        });
      }
    };

    const loadSafe = async (url: string): Promise<GLTF | null> => {
      try {
        return await loader.loadAsync(url);
      } catch {
        return null;
      }
    };

    const loadCatGltf = async (): Promise<GLTF | null> => {
      let url: string = MODELS.cat;
      let usingCustom = false;
      try {
        const response = await fetch('/api/admin/custom-cat-model');
        if (response.ok) {
          const status = (await response.json()) as { exists?: boolean };
          if (status.exists) {
            url = `/api/custom-model/tabby_cat.glb?v=${Date.now()}`;
            usingCustom = true;
          }
        }
      } catch {
        /* Offline or API unavailable: use the bundled cat model. */
      }
      try {
        return await loader.loadAsync(url);
      } catch {
        if (usingCustom) {
          try {
            return await loader.loadAsync(MODELS.cat);
          } catch {
            return null;
          }
        }
        return null;
      }
    };

    const onCatModelChange = (): void => {
      void loadCatGltf().then((gltf) => {
        if (disposed) return;
        if (!gltf) return;
        mountCat(gltf);
      });
    };
    window.addEventListener('purr-cat-model-change', onCatModelChange);

    const mountBucket = (): void => {
      const bucket = createBucket();
      bucket.position.set(bucketSpot.x, bucketSpot.y, bucketSpot.z);
      bucket.rotation.y = -0.35;
      scene.add(bucket);
      bucketTarget.set(bucketSpot.x, bucketSpot.y + 0.62, bucketSpot.z);
    };

    const build = async (): Promise<void> => {
      const [dockGltf, kidGltf, fishGltf, catGltf] = await Promise.all([
        loadSafe(MODELS.dock).then((gltf) => {
          bump('正在铺好海边小木桥…');
          return gltf;
        }),
        loadSafe(MODELS.kid).then((gltf) => {
          bump('小朋友正扛着鱼竿跑过来…');
          return gltf;
        }),
        loadSafe(MODELS.fish).then((gltf) => {
          bump('把彩色小鱼放进海里…');
          return gltf;
        }),
        loadCatGltf().then((gltf) => {
          bump('小狸正伸着懒腰跑过来…');
          return gltf;
        }),
      ]);
      if (disposed) return;

      mountDock(dockGltf);
      ocean.setPierFootprint(
        pierFootprint.centerX,
        pierFootprint.centerZ,
        pierFootprint.halfX,
        pierFootprint.halfZ,
        pierFootprint.rotationY,
        dockPilings,
      );

      const kidResult = findDeckSpot(0.66, Math.max(0.35, pierFrontZ - 0.62));
      const catResult = findDeckSpot(-0.62, Math.max(0.35, pierFrontZ - 0.58));
      kidSpot = { x: kidResult.x, y: kidResult.y, z: kidResult.z };
      catSpot = { x: catResult.x, y: catResult.y, z: catResult.z };
      if (Math.abs(kidSpot.x - catSpot.x) < 0.95) {
        catSpot.x = kidSpot.x - 1.05;
      }

      const preferredBucket = findDeckSpot(1.65, Math.max(0.35, pierFrontZ - 0.92));
      let bucketX = preferredBucket.x;
      if (bucketX < kidSpot.x + 0.55) bucketX = kidSpot.x + 0.55;
      const maxBucketX = pierBox.max.x - 0.32;
      if (bucketX > maxBucketX) {
        bucketX = Math.max(pierBox.min.x + 0.32, Math.min(kidSpot.x + 0.55, maxBucketX));
      }
      const bucketZ = preferredBucket.z;
      const bucketCheck = findDeckSpot(bucketX, bucketZ);
      bucketSpot = {
        x: bucketX,
        y: bucketCheck.onDeck ? bucketCheck.y : kidSpot.y,
        z: bucketZ,
      };

      bobberBase.set(
        kidSpot.x + 0.18,
        0.08,
        Math.min(2.7, Math.max(2.15, pierFrontZ + 1.15)),
      );
      bobber.position.set(bobberBase.x, bobberBase.y, bobberBase.z);

      mountBucket();
      mountKid(kidGltf);
      mountCat(catGltf);

      if (fishGltf) {
        fishTemplate = fishGltf.scene;
        rebuildFish();
      }

      applyAccessory(petRef.current.activeAccessory);
      setLoadingProgress({ pct: 100, label: '小鱼已经游到码头边啦～' });
    };

    void build();

    /* Per-frame updates -------------------------------------------- */
    const updateFish = (dt: number, t: number): void => {
      const minWaterZ = pierFrontZ + 1.55;
      for (const fish of fishEntries) {
        if (fish.state === 'idle') {
          const dir = fish.baseYaw >= 0 ? 1 : -1;
          const angle = (t * fish.speed + fish.phase) * dir;
          const px = fish.base.x + Math.cos(angle) * fish.swayX;
          const pz = Math.max(minWaterZ, fish.base.z + Math.sin(angle) * fish.swayZ);
          const py = 0.03 + Math.sin(t * 2.3 + fish.phase) * 0.035;
          // Velocity tangent along elliptical loop; fish.glb nose points along +X.
          const vx = -Math.sin(angle) * fish.swayX * dir;
          const vz = Math.cos(angle) * fish.swayZ * dir;
          const heading = Math.atan2(-vz, vx);
          const tailWag = Math.sin(t * 6.2 + fish.phase) * 0.13;
          fish.object.position.set(px, py, pz);
          fish.object.rotation.set(
            0,
            heading + tailWag,
            Math.sin(t * 2.6 + fish.phase) * 0.07,
          );
          fish.object.scale.setScalar(fish.baseScale);
          fish.object.visible = true;
        } else if (fish.state === 'wrong') {
          fish.wrongT = Math.min(1, fish.wrongT + dt * 1.9);
          const eased = easeInOutCubic(fish.wrongT);
          const fleeHeading = Math.atan2(-fish.wrongDir.z, fish.wrongDir.x);
          fish.object.position.set(
            fish.base.x + fish.wrongDir.x * eased * 1.65,
            0.03 - eased * 0.82,
            Math.max(minWaterZ, fish.base.z + fish.wrongDir.z * eased * 1.45),
          );
          fish.object.rotation.set(
            0,
            fleeHeading + Math.sin(t * 18) * 0.2,
            -eased * 0.45,
          );
          fish.object.scale.setScalar(fish.baseScale * (1 - eased * 0.35));
          if (fish.wrongT >= 1) fish.object.visible = false;
        }
      }
    };

    const updateCatch = (dt: number): void => {
      if (!catchAnim) return;
      const anim = catchAnim;
      const fish = fishEntries.find((entry) => entry.optionId === anim.optionId);
      anim.t += dt / anim.duration;
      const p = clamp01(anim.t);
      const horizontal = easeInOutCubic(p);
      const posX = THREE.MathUtils.lerp(anim.from.x, anim.to.x, horizontal);
      const posZ = THREE.MathUtils.lerp(anim.from.z, anim.to.z, horizontal);
      const baseY = THREE.MathUtils.lerp(anim.from.y, anim.to.y, p);
      const posY = baseY + 4 * anim.arc * p * (1 - p);
      if (fish) {
        fish.object.visible = true;
        fish.object.position.set(posX, posY, posZ);
        fish.object.rotation.y += dt * 10;
        fish.object.rotation.z += dt * 5;
        fish.object.rotation.x = Math.sin(p * Math.PI) * 0.5;
      }
      if (p >= 1) {
        if (fish) {
          fish.object.visible = false;
          fish.state = 'caught';
        }
        spawnBurst(
          'star',
          new THREE.Vector3(anim.to.x, anim.to.y + 0.15, anim.to.z),
          8,
          0.85,
        );
        catchAnim = null;
      }
    };

    const updateKid = (t: number): void => {
      let hop = Math.sin(t * 1.9) * 0.012;
      let rodPitchOffset = 0;
      let rodRollOffset = 0;
      let armLift = 0;

      if (castActive) {
        const p = (t - castStart) / CAST_DURATION;
        if (p >= 1) castActive = false;
        else if (p >= 0) {
          const swing = Math.sin(p * Math.PI);
          rodPitchOffset += 0.62 * swing;
          rodRollOffset -= 0.16 * swing;
          armLift += 0.32 * swing;
        }
      }
      if (rodCheerStart >= 0) {
        const p = (t - rodCheerStart) / 1.55;
        if (p >= 1) rodCheerStart = -1;
        else {
          const lift = Math.sin(p * Math.PI);
          rodPitchOffset -= 0.66 * lift;
          rodRollOffset += Math.sin(p * Math.PI * 3) * 0.16 * lift;
          armLift += 0.55 * lift;
          hop += Math.abs(Math.sin(p * Math.PI * 2)) * 0.1 * (1 - p * 0.4);
        }
      }

      if (kidRoot) {
        kidRoot.position.set(kidSpot.x, kidSpot.y + hop, kidSpot.z);
        kidRoot.rotation.y = 0.1 + Math.sin(t * 0.8) * 0.04;
      }
      if (kidRodPivot) {
        kidRodPivot.rotation.x = ROD_BASE_PITCH + rodPitchOffset + Math.sin(t * 1.35) * 0.028;
        kidRodPivot.rotation.z = -0.18 + rodRollOffset + Math.sin(t * 1.05 + 0.5) * 0.022;
      }
      if (kidHeadPivot) {
        kidHeadPivot.rotation.set(
          Math.sin(t * 1.1) * 0.045 - armLift * 0.12,
          Math.sin(t * 0.7) * 0.09,
          Math.sin(t * 0.9 + 0.6) * 0.03,
        );
      }
      if (kidArmRPivot) {
        kidArmRPivot.rotation.x = -0.15 - armLift * 0.55 + Math.sin(t * 1.5) * 0.04;
      }
      if (kidArmLPivot) {
        kidArmLPivot.rotation.x = Math.sin(t * 1.3 + 1.2) * 0.06;
      }
    };

    const animateCat = (dt: number, t: number): void => {
      if (!catRig) return;
      let hop = 0;
      let spin = 0;
      let headTilt = 0;
      let celebrating = false;

      if (catCelebrateStart >= 0) {
        const p = (t - catCelebrateStart) / 1.6;
        if (p >= 1) catCelebrateStart = -1;
        else {
          celebrating = true;
          hop = Math.abs(Math.sin(p * Math.PI * 3)) * 0.5 * (1 - p * 0.3);
          spin = p * Math.PI * 2;
          headTilt = Math.sin(p * Math.PI * 4) * 0.12;
        }
      } else if (catEncourageStart >= 0) {
        const p = (t - catEncourageStart) / 1.1;
        if (p >= 1) catEncourageStart = -1;
        else headTilt = Math.sin(p * Math.PI) * 0.28;
      }

      catRig.root.position.set(
        catSpot.x,
        catSpot.y + hop + Math.sin(t * 2.0) * 0.008,
        catSpot.z,
      );
      catRig.root.rotation.y = 0.24 + spin;
      catRig.root.rotation.z = Math.sin(t * 1.1) * 0.02;

      if (catRig.body) {
        const breathe = Math.sin(t * 2.05);
        catRig.body.scale.set(
          1 + breathe * 0.012,
          1 + breathe * 0.02,
          1 + breathe * 0.012,
        );
        catRig.body.position.y = catRig.bodyBaseY + Math.sin(t * 2.05) * 0.01;
      }
      if (catRig.head) {
        catRig.head.rotation.set(
          headTilt + Math.sin(t * 1.15) * 0.04,
          Math.sin(t * 0.55) * 0.12 + 0.16,
          Math.sin(t * 0.8 + 1.4) * 0.05,
        );
      }
      if (catRig.tail) {
        const wag = celebrating ? 0.45 : 0.22;
        catRig.tail.rotation.set(
          Math.sin(t * 1.9) * 0.08,
          Math.sin(t * 1.25 + 0.4) * wag,
          Math.sin(t * 1.6) * 0.2,
        );
      }
      const twitchL = Math.pow(Math.max(0, Math.sin(t * 0.73)), 14) * 0.32;
      const twitchR = Math.pow(Math.max(0, Math.sin(t * 0.61 + 2.1)), 14) * 0.32;
      if (catRig.earL) catRig.earL.rotation.z = 0.04 + twitchL;
      if (catRig.earR) catRig.earR.rotation.z = -0.04 - twitchR;

      if (catMixer) {
        let desiredKey: 'idle' | 'jump' | null = null;
        let desiredAction: THREE.AnimationAction | null = null;
        if (celebrating && catJumpAction) {
          desiredKey = 'jump';
          desiredAction = catJumpAction;
        } else if (catIdleAction) {
          desiredKey = 'idle';
          desiredAction = catIdleAction;
        }
        if (desiredKey && desiredAction) fadeToCatAction(desiredKey, desiredAction);
        catMixer.update(dt);
      }
    };

    const tipWorld = new THREE.Vector3();
    const bobberPos = new THREE.Vector3();
    const lineControl = new THREE.Vector3();
    const curvePoint = new THREE.Vector3();

    const updateLine = (t: number, dt: number): void => {
      const bob = Math.sin(t * 1.9) * 0.035;
      let bobX = bobberBase.x;
      const bobZ = bobberBase.z;
      let extraRoll = 0;
      if (bobberJiggle > 0) {
        bobberJiggle = Math.max(0, bobberJiggle - dt * 2.2);
        bobX += Math.sin(t * 26) * 0.06 * bobberJiggle;
        extraRoll = Math.sin(t * 24) * 0.25 * bobberJiggle;
      }
      bobber.position.set(bobX, bobberBase.y + bob, bobZ);
      bobber.rotation.z = Math.sin(t * 2.4) * 0.12 + extraRoll;

      if (!rodTipObject) {
        fishingLine.visible = false;
        return;
      }
      fishingLine.visible = true;
      rodTipObject.getWorldPosition(tipWorld);
      bobberPos.set(bobber.position.x, bobber.position.y + 0.14, bobber.position.z);
      lineControl.lerpVectors(tipWorld, bobberPos, 0.5);
      lineControl.y -= 0.55;

      for (let i = 0; i < LINE_POINTS; i += 1) {
        const u = i / (LINE_POINTS - 1);
        const a = (1 - u) * (1 - u);
        const b = 2 * (1 - u) * u;
        const c = u * u;
        curvePoint.set(
          a * tipWorld.x + b * lineControl.x + c * bobberPos.x,
          a * tipWorld.y + b * lineControl.y + c * bobberPos.y,
          a * tipWorld.z + b * lineControl.z + c * bobberPos.z,
        );
        linePositions[i * 3] = curvePoint.x;
        linePositions[i * 3 + 1] = curvePoint.y;
        linePositions[i * 3 + 2] = curvePoint.z;
      }
      linePosAttr.needsUpdate = true;
    };

    const updateParticles = (dt: number): void => {
      for (let i = particles.length - 1; i >= 0; i -= 1) {
        const particle = particles[i];
        particle.age += dt;
        const progress = particle.age / particle.life;
        if (progress >= 1) {
          scene.remove(particle.sprite);
          particle.sprite.material.dispose();
          particles.splice(i, 1);
          continue;
        }
        particle.sprite.position.addScaledVector(particle.velocity, dt);
        particle.velocity.y += particle.gravity * dt;
        particle.sprite.material.rotation += particle.spin * dt;
        const fade = Math.sin(Math.min(1, progress) * Math.PI);
        particle.sprite.material.opacity = fade;
        particle.sprite.scale.setScalar(
          particle.initialScale * (0.75 + progress * 0.5),
        );
      }
    };

    const updateChest = (dt: number): void => {
      chestOpen += (chestTarget - chestOpen) * Math.min(1, dt * 4);
      if (chestPivot) chestPivot.rotation.x = -0.85 * easeInOutCubic(clamp01(chestOpen));
    };

    const projected = new THREE.Vector3();
    const updateProjections = (t: number): void => {
      const width = mount.clientWidth || size.width;
      const height = mount.clientHeight || size.height;

      for (const fish of fishEntries) {
        const element = pillRefs.current[fish.optionId];
        if (!element) continue;
        const active = fish.object.visible && fish.state === 'idle';
        if (!active) {
          element.style.opacity = '0';
          element.style.pointerEvents = 'none';
          continue;
        }
        fish.object.getWorldPosition(projected);
        projected.y += 0.62;
        projected.project(camera);
        const onScreen =
          projected.z > -1 &&
          projected.z < 1 &&
          Math.abs(projected.x) < 1.12 &&
          Math.abs(projected.y) < 1.12;
        if (onScreen) {
          const x = (projected.x * 0.5 + 0.5) * width;
          const y =
            (-projected.y * 0.5 + 0.5) * height +
            Math.sin(t * 2.1 + fish.phase) * 3;
          element.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -100%)`;
          element.style.opacity = '1';
          element.style.pointerEvents = 'auto';
        } else {
          element.style.opacity = '0';
          element.style.pointerEvents = 'none';
        }
      }

      const bubbleEl = catBubbleElRef.current;
      if (bubbleEl && catRig) {
        projected.set(
          catRig.root.position.x,
          catRig.root.position.y + 1.9,
          catRig.root.position.z,
        );
        projected.project(camera);
        const ok =
          projected.z > -1 &&
          projected.z < 1 &&
          Math.abs(projected.x) < 1.2 &&
          Math.abs(projected.y) < 1.2;
        if (ok) {
          const x = (projected.x * 0.5 + 0.5) * width;
          const y = (-projected.y * 0.5 + 0.5) * height;
          bubbleEl.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -100%)`;
          bubbleEl.style.opacity = '1';
        } else {
          bubbleEl.style.opacity = '0';
        }
      }
    };

    /* Animation loop ----------------------------------------------- */
    const clock = new THREE.Clock();
    const animate = (): void => {
      raf = window.requestAnimationFrame(animate);
      if (disposed) return;
      const dt = Math.min(clock.getDelta(), 0.05);
      elapsed += dt;

      ocean.update(elapsed);
      clouds.forEach((cloud) => {
        cloud.group.position.x += cloud.speed * dt;
        if (cloud.group.position.x > 26) cloud.group.position.x = -26;
      });

      updateFish(dt, elapsed);
      updateCatch(dt);
      updateKid(elapsed);
      animateCat(dt, elapsed);
      updateLine(elapsed, dt);
      updateParticles(dt);
      updateChest(dt);
      updateProjections(elapsed);

      renderer.render(scene, camera);
    };
    animate();

    /* Cleanup ------------------------------------------------------ */
    return () => {
      disposed = true;
      window.cancelAnimationFrame(raf);
      resizeObserver.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('purr-cat-model-change', onCatModelChange);
      controlsRef.current = null;

      if (catMixer) {
        catMixer.stopAllAction();
        catMixer = null;
      }

      clearFish();

      if (fallbackPier) {
        scene.remove(fallbackPier);
        disposeObject(fallbackPier);
        fallbackPier = null;
      }

      scene.traverse((object) => {
        const mesh = object as THREE.Mesh;
        if (mesh.isMesh) {
          mesh.geometry?.dispose();
          const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          materials.forEach((material) => {
            const std = material as THREE.MeshStandardMaterial;
            std.map?.dispose();
            std.dispose();
          });
        }
        const sprite = object as THREE.Sprite;
        if (sprite.isSprite) sprite.material.dispose();
      });

      if (fishTemplate) {
        fishTemplate.traverse((child) => {
          const mesh = child as THREE.Mesh;
          if (!mesh.isMesh) return;
          mesh.geometry?.dispose();
          const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          materials.forEach((material) => material.dispose());
        });
        fishTemplate = null;
      }

      ocean.dispose();
      puffGeometry.dispose();
      cloudMaterial.dispose();
      skyTexture.dispose();
      glowTexture.dispose();
      heartTexture.dispose();
      starTexture.dispose();
      splashTexture.dispose();
      lineGeometry.dispose();
      lineMaterial.dispose();

      particles.forEach((particle) => {
        scene.remove(particle.sprite);
        particle.sprite.material.dispose();
      });
      particles.length = 0;

      storybookEnv.dispose();
      renderer.dispose();
      if (renderer.domElement.parentElement === mount) {
        mount.removeChild(renderer.domElement);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* ---------------------------- derived ----------------------------- */

  const liveProgress = result?.dailyProgress?.math ?? progress;
  const completed = liveProgress?.completedToday ?? 0;
  const limit = liveProgress?.limit ?? 8;
  const percent = Math.min(100, Math.round((completed / Math.max(1, limit)) * 100));
  const liveRemaining = liveProgress?.remaining ?? remaining;
  const livePendingMistakes = liveProgress?.pendingMistakes ?? pendingMistakes;

  /* ---------------------------- render ------------------------------ */

  return (
    <div
      className="mf-root"
      role="dialog"
      aria-modal="true"
      aria-label="数学海边码头 · 钓鱼挑战"
    >
      <div className="mf-canvas-mount" ref={mountRef} />

      {phase === 'ready' && question && !result && (
        <div className="mf-fish-layer">
          {question.options.map((option, index) => {
            const gone = eliminated.includes(option.id);
            return (
              <button
                key={option.id}
                type="button"
                ref={(element) => {
                  pillRefs.current[option.id] = element;
                }}
                className={[
                  'mf-fish-pill',
                  `mf-fish-pill-${index % 4}`,
                  gone ? 'is-gone' : '',
                  selectedId === option.id && submitting ? 'is-casting' : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
                disabled={gone}
                onPointerDown={(event) => event.stopPropagation()}
                onPointerUp={(event) => event.stopPropagation()}
                onClick={() => handleFishClick(option.id)}
                aria-label={`选择答案 ${option.label}`}
              >
                <span className="mf-fish-pill-label">{option.label}</span>
                {option.sublabel && (
                  <span className="mf-fish-pill-sub">{option.sublabel}</span>
                )}
              </button>
            );
          })}
        </div>
      )}

      {phase === 'ready' && question && !result && (
        <div className="mf-cat-bubble" ref={catBubbleElRef}>
          <span className="mf-cat-bubble-name">{pet.catName}</span>
          <span>{catBubble}</span>
        </div>
      )}

      <div className="mf-overlay">
        <header className="mf-topbar">
          <button type="button" className="mf-back-btn" onClick={onClose}>
            <span aria-hidden="true">←</span> 返回呼噜岛
          </button>

          <div className="mf-title-chip">
            <span className="mf-title-emoji" aria-hidden="true">
              🎣
            </span>
            <span className="mf-title-text">数学海边码头 · 钓鱼挑战</span>
            {mode === 'review' && <span className="mf-review-tag">错题复习</span>}
          </div>

          <div className="mf-top-stats">
            <div className="mf-progress-chip" title={`今日已完成 ${completed} / ${limit} 题`}>
              <span className="mf-progress-label">
                已完成 {completed} / {limit} 题
              </span>
              <span className="mf-progress-track" aria-hidden="true">
                <span className="mf-progress-fill" style={{ width: `${percent}%` }} />
              </span>
              {liveRemaining > 0 && (
                <span className="mf-progress-left">还剩 {liveRemaining} 题</span>
              )}
            </div>
            <span className="mf-stat-chip coins">🪙 {pet.coins}</span>
            {livePendingMistakes > 0 && (
              <span className="mf-stat-chip mistakes">📚 错题 {livePendingMistakes}</span>
            )}
          </div>
        </header>

        {phase === 'loading' && (
          <div className="mf-question-dock">
            <div className="mf-question-card mf-question-loading">
              <div className="mf-loading-emoji" aria-hidden="true">
                🐱
              </div>
              <h3>小狸正在准备题目…</h3>
              <div className="mf-skeleton" />
              <div className="mf-skeleton short" />
            </div>
          </div>
        )}

        {phase === 'limit' && (
          <div className="mf-state-layer">
            <div className="mf-state-card">
              <div className="mf-state-emoji" aria-hidden="true">
                🌅
              </div>
              <h3>小狸今天学饱啦！</h3>
              <p>
                今天的海边钓鱼挑战已经完成啦，去和小狸玩逗猫棒吧，明天再来码头钓大鱼～
              </p>
              <div className="mf-state-actions">
                {livePendingMistakes > 0 && onSwitchMode && (
                  <button
                    type="button"
                    className="mf-btn soft"
                    onClick={() => onSwitchMode('review')}
                  >
                    📚 复习 {livePendingMistakes} 道错题
                  </button>
                )}
                <button type="button" className="mf-btn primary" onClick={onClose}>
                  🏝️ 返回呼噜岛
                </button>
              </div>
            </div>
          </div>
        )}

        {phase === 'empty' && (
          <div className="mf-state-layer">
            <div className="mf-state-card">
              <div className="mf-state-emoji" aria-hidden="true">
                {mode === 'review' ? '🌟' : '🌱'}
              </div>
              <h3>{mode === 'review' ? '错题都学会啦！' : '题库正在发芽…'}</h3>
              <p>
                {mode === 'review'
                  ? '小狸把错题本翻了一遍，全部都被你攻克啦，好厉害！'
                  : '这里暂时还没有题目，等家长添加一些题，小狸马上就来考你！'}
              </p>
              <div className="mf-state-actions">
                <button type="button" className="mf-btn primary" onClick={onClose}>
                  🏝️ 返回呼噜岛
                </button>
              </div>
            </div>
          </div>
        )}

        {phase === 'error' && (
          <div className="mf-state-layer">
            <div className="mf-state-card">
              <div className="mf-state-emoji" aria-hidden="true">
                🐾
              </div>
              <h3>小狸绊了一下…</h3>
              <p>{error ?? '网络开小差了，再试一次吧。'}</p>
              <div className="mf-state-actions">
                <button
                  type="button"
                  className="mf-btn primary"
                  onClick={() => void loadQuestion()}
                >
                  再试一次
                </button>
                <button type="button" className="mf-btn soft" onClick={onClose}>
                  返回呼噜岛
                </button>
              </div>
            </div>
          </div>
        )}

        {phase === 'ready' && question && !result && (
          <div className="mf-question-dock">
            <section className="mf-question-card" aria-live="polite">
              {mode === 'review' && (
                <div className="mf-review-banner">📚 错题复习时间 · 慢慢想，小狸陪着你</div>
              )}
              <div className="mf-question-head">
                <span className="mf-kicker">{question.knowledgeTag}</span>
                {question.sourceName && (
                  <span className="mf-source">{question.sourceName}</span>
                )}
                <div className="mf-question-tools">
                  <button
                    type="button"
                    className="mf-tool-btn"
                    onClick={replayQuestion}
                  >
                    🔊 再听一遍
                  </button>
                  {question.visualCue && (
                    <button
                      type="button"
                      className={`mf-tool-btn ${showVisual ? 'is-open' : ''}`}
                      onClick={() => setShowVisual((value) => !value)}
                    >
                      💡 小教具 {showVisual ? '▲' : '▼'}
                    </button>
                  )}
                </div>
              </div>

              <div className="mf-prompt">{question.prompt}</div>

              {question.visualCue && showVisual && (
                <div className="mf-visual-wrap">
                  <VisualAidCard cue={question.visualCue} />
                </div>
              )}

              <form className="mf-answer-bar" onSubmit={handleTypedSubmit}>
                <input
                  ref={inputRef}
                  className="mf-answer-input"
                  type="text"
                  inputMode="text"
                  autoComplete="off"
                  autoCorrect="off"
                  spellCheck={false}
                  placeholder="输入鱼身上的答案，或直接点水里的小鱼"
                  value={inputValue}
                  onChange={(event) => {
                    setInputValue(event.target.value);
                    if (inputNotice) setInputNotice(null);
                  }}
                  disabled={submitting}
                  aria-label="输入答案"
                />
                <button type="submit" className="mf-cast-btn" disabled={submitting}>
                  {submitting ? '⏳ 甩竿中…' : '🎣 甩竿钓鱼！'}
                </button>
              </form>

              {inputNotice && (
                <div className="mf-input-notice" role="status">
                  💛 {inputNotice}
                </div>
              )}

              {hint && (
                <div className="mf-hint" role="status">
                  <span className="mf-hint-icon" aria-hidden="true">
                    🐱
                  </span>
                  <span>
                    <b>{pet.catName}：</b>
                    {hint}
                  </span>
                </div>
              )}
            </section>
          </div>
        )}
      </div>

      {result && showCatchCard && (
        <div className="mf-catch-layer" role="dialog" aria-modal="true" aria-label="钓鱼成功">
          <div className="mf-catch-card">
            <div className="mf-catch-badge" aria-hidden="true">
              🎉
            </div>
            <div className="mf-catch-fish" aria-hidden="true">
              🐟
            </div>
            <h3>🎉 钓上来一条大鱼！</h3>
            <p className="mf-catch-message">
              {result.catMessage || '太棒啦！小狸给你鼓掌！'}
            </p>
            {result.explanation && (
              <div className="mf-catch-explanation">
                <span aria-hidden="true">💡</span>
                <span>{result.explanation}</span>
              </div>
            )}
            <div className="mf-rewards">
              <span className="mf-reward coin">🪙 +{result.rewards.coins} 金币</span>
              <span className="mf-reward heart">💞 +{result.rewards.intimacy} 亲密度</span>
              <span className="mf-reward mood">😊 +{result.rewards.mood} 心情</span>
            </div>
            {result.stageChanged && (
              <div className="mf-stage-note">
                {result.stageChanged.reason === 'level_up'
                  ? `🌟 小狸把难度升到第 ${result.stageChanged.newStage} 阶啦，你太棒了！`
                  : '🌱 小狸把难度调软了一点点，我们慢慢来～'}
              </div>
            )}
            <div className="mf-catch-actions">
              <button
                type="button"
                className="mf-btn primary big"
                onClick={() => void loadQuestion()}
              >
                🎣 再钓一条
              </button>
              <button type="button" className="mf-btn soft big" onClick={onClose}>
                🏝️ 返回呼噜岛
              </button>
            </div>
          </div>
        </div>
      )}

      {loadingProgress.pct < 100 && !sceneError && (
        <div className="mf-loading">
          <div className="mf-loading-card">
            <div className="mf-loading-hero" aria-hidden="true">
              🎣
            </div>
            <h2>欢迎来到数学海边码头</h2>
            <p className="mf-loading-label">{loadingProgress.label}</p>
            <div className="mf-loading-progress">
              <div
                className="mf-loading-progress-fill"
                style={{ width: `${Math.max(6, loadingProgress.pct)}%` }}
              />
            </div>
            <p className="mf-loading-tip">小鱼正在水里吐泡泡，马上就能钓鱼啦～</p>
          </div>
        </div>
      )}

      {sceneError && (
        <div className="mf-loading">
          <div className="mf-loading-card">
            <div className="mf-loading-hero" aria-hidden="true">
              🐱
            </div>
            <h2>小狸卡住了…</h2>
            <p className="mf-loading-label">{sceneError}</p>
            <div className="mf-state-actions">
              <button type="button" className="mf-btn primary" onClick={onClose}>
                返回呼噜岛
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default MathFishingScene;
