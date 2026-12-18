import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import type { AccessoryId, DecorId, PetState } from '../../../shared/types';
import {
  enhanceModelMaterials,
  setupStorybookEnvironment,
} from './stylizeMaterials';
import { createIslandWater } from './islandWater';
import {
  createAmbientPetals,
  createChimneySmoke,
  createContactShadow,
  createPawPrintManager,
  createSwayingGrass,
} from './islandAtmosphere';
import { createIslandVillage } from './islandVillage';

export type SceneFocus = 'overview' | 'cat' | 'room' | 'shop' | 'math' | 'chinese' | 'english';
export type ReactionKind = 'pet' | 'feed' | 'feather_wand' | 'yarn_ball' | 'celebrate';

const ISLAND_EXPAND = 2.55;

export interface SceneReaction {
  id: number;
  kind: ReactionKind;
}

interface PurrIslandSceneProps {
  pet: PetState;
  focus: SceneFocus;
  focusVersion?: number;
  reaction: SceneReaction | null;
  onLandmarkClick: (target: SceneFocus) => void;
}

/* ------------------------------------------------------------------ */
/* Constants                                                           */
/* ------------------------------------------------------------------ */

const MODELS = {
  cat: '/models/tabby_cat.glb',
  kid: '/models/kid_avatar.glb',
  island: '/models/purr_island.glb',
  dock: '/models/dock_math.glb',
  fish: '/models/fish.glb',
  garden: '/models/garden_chinese.glb',
  harbor: '/models/harbor_english.glb',
  decor_cat_tree: '/models/decor_cat_tree.glb',
  decor_umbrella: '/models/decor_umbrella.glb',
  decor_lantern: '/models/decor_lantern.glb',
  decor_bowl: '/models/decor_bowl.glb',
  tree: '/models/cc0/tree_storybook.glb',
  bush: '/models/cc0/bush_flower.glb',
} as const;

const TOTAL_MODELS = Object.keys(MODELS).length;

const LOADING_LABELS: Record<keyof typeof MODELS, string> = {
  island: '正在铺好软软的青草地…',
  cat: '小狸正伸着懒腰跑过来…',
  kid: '小朋友正蹦蹦跳跳跑过来…',
  dock: '搭起数学钓鱼小木桥…',
  fish: '把彩色小鱼放进海里…',
  garden: '种下语文识字花田…',
  harbor: '点亮英语海港灯塔…',
  decor_cat_tree: '搬来猫爬架…',
  decor_umbrella: '撑开太阳伞…',
  decor_lantern: '挂上路灯…',
  decor_bowl: '摆好猫碗…',
  tree: '种下童话小树…',
  bush: '布置开花灌木…',
};

type QualityMode = 'high' | 'eco';

function readQualityMode(): QualityMode {
  try {
    return window.localStorage.getItem('purr_island_quality') === 'eco' ? 'eco' : 'high';
  } catch {
    return 'high';
  }
}

function isWalkablePoint(x: number, z: number): boolean {
  if (Math.hypot(x, z) >= 14.2) return false;
  // North hilltop slope / cottage footprint
  if (z < -1.2 && Math.abs(x) < 7.2) return false;
  // Center plaza fountain basin (0, 2.2)
  if (Math.hypot(x, z - 2.2) < 1.35) return false;
  // West windmill hill (-10.4, -6.6), East scenic knoll (9.8, -7.8), SW coastal mound (-9.6, 7.8)
  if (Math.hypot(x + 10.4, z + 6.6) < 3.6) return false;
  if (Math.hypot(x - 9.8, z + 7.8) < 3.3) return false;
  if (Math.hypot(x + 9.6, z - 7.8) < 2.6) return false;
  // Village cottages (Pet Market Shop & Storybook Library)
  if (Math.hypot(x + 6.8, z - 4.9) < 2.0) return false;
  if (Math.hypot(x - 6.5, z - 1.5) < 2.0) return false;
  // Keep out of the dock, garden and harbor landmark footprints.
  if (Math.hypot(x + 14.2, z - 3.2) < 2.2) return false;
  if (Math.hypot(x - 11.2, z + 2.2) < 2.2) return false;
  if (Math.hypot(x - 11.4, z - 6.8) < 2.3) return false;
  return true;
}

const TREE_PLACEMENTS: Array<{
  position: [number, number, number];
  scale: number;
  rotationY: number;
}> = [
  { position: [-13.2, 0.72, -4.4], scale: 1.32, rotationY: 0.4 },
  { position: [-6.6, 1.32, -11.4], scale: 1.24, rotationY: 1.7 },
  { position: [5.4, 1.32, -11.8], scale: 1.34, rotationY: 2.5 },
  { position: [12.8, 0.72, -6.4], scale: 1.22, rotationY: 0.9 },
  { position: [-12.6, 0.72, -0.4], scale: 1.36, rotationY: 3.4 },
  { position: [2.4, 1.32, -13.2], scale: 1.28, rotationY: 4.6 },
  { position: [-11.8, 0.72, 6.2], scale: 1.24, rotationY: 2.1 },
  { position: [5.4, 0.72, 10.6], scale: 1.18, rotationY: 5.1 },
  { position: [-7.2, 0.72, 10.8], scale: 1.2, rotationY: 1.2 },
  { position: [13.2, 0.72, 1.6], scale: 1.26, rotationY: 3.9 },
  { position: [-4.8, 1.32, -7.8], scale: 1.15, rotationY: 2.7 },
  { position: [4.8, 1.32, -7.8], scale: 1.18, rotationY: 0.6 },
  { position: [-10.8, 0.72, -10.2], scale: 1.28, rotationY: 4.1 },
  { position: [10.6, 0.72, -10.8], scale: 1.22, rotationY: 1.9 },
];

const BUSH_PLACEMENTS: Array<{
  position: [number, number, number];
  scale: number;
  rotationY: number;
}> = [
  { position: [-2.8, 1.32, -7.2], scale: 1.12, rotationY: 0.3 },
  { position: [2.8, 1.32, -7.2], scale: 1.16, rotationY: 1.4 },
  { position: [-8.6, 0.73, -2.8], scale: 1.08, rotationY: 2.2 },
  { position: [7.6, 0.73, -0.8], scale: 1.12, rotationY: 0.8 },
  { position: [-4.6, 0.73, 4.4], scale: 1.04, rotationY: 3.0 },
  { position: [4.1, 0.73, 0.4], scale: 1.02, rotationY: 4.1 },
  { position: [-1.8, 0.73, 7.6], scale: 1.12, rotationY: 5.2 },
  { position: [-3.8, 0.73, 9.6], scale: 1.05, rotationY: 1.1 },
  { position: [8.8, 0.73, -4.8], scale: 1.1, rotationY: 3.7 },
  { position: [8.4, 0.73, 6.2], scale: 1.08, rotationY: 2.4 },
  { position: [-9.8, 0.73, 5.2], scale: 1.1, rotationY: 0.5 },
  { position: [3.2, 0.73, 8.8], scale: 1.06, rotationY: 4.8 },
];

type CatClipKey = 'idle' | 'walk' | 'jump';

const DECOR_PLACEMENT: Record<
  DecorId,
  { position: [number, number, number]; rotationY: number }
> = {
  decor_cat_tree: { position: [-4.1, 0.74, 0.8], rotationY: 0.35 },
  decor_umbrella: { position: [-1.8, 0.28, 11.8], rotationY: 0 },
  decor_lantern: { position: [3.6, 0.74, 4.2], rotationY: -0.4 },
  decor_bowl: { position: [-2.1, 0.74, 4.6], rotationY: 0.5 },
};

const FOCUS_PRESETS: Record<
  SceneFocus,
  { position: [number, number, number]; target: [number, number, number] }
> = {
  overview: { position: [0, 21.5, 34.8], target: [0, 1.2, -0.4] },
  cat: { position: [0, 3.1, 10.6], target: [0, 1.35, 4.9] },
  room: { position: [0.6, 4.8, -0.5], target: [0, 2.5, -8.8] },
  shop: { position: [-3.6, 4.2, 10.2], target: [-6.8, 1.5, 4.9] },
  math: { position: [-9.2, 4.5, 9.8], target: [-15.0, 0.9, 3.2] },
  chinese: { position: [6.8, 4.6, 4.4], target: [11.2, 1.15, -2.2] },
  english: { position: [7.2, 4.6, 13.8], target: [11.4, 1.05, 6.8] },
};

export const LANDMARKS: Array<{
  key: SceneFocus;
  label: string;
  emoji: string;
  tone: string;
  anchor: [number, number, number];
}> = [
  {
    key: 'room',
    label: '温馨小屋',
    emoji: '🏡',
    tone: 'pin-room',
    anchor: [0, 4.65, -8.8],
  },
  {
    key: 'shop',
    label: '宠物小铺',
    emoji: '🛍️',
    tone: 'pin-shop',
    anchor: [-6.8, 3.75, 4.9],
  },
  {
    key: 'cat',
    label: '摸摸小狸',
    emoji: '🐱',
    tone: 'pin-cat',
    anchor: [-0.65, 2.35, 4.9],
  },
  {
    key: 'math',
    label: '数学码头',
    emoji: '🎣',
    tone: 'pin-math',
    anchor: [-14.8, 2.85, 3.2],
  },
  {
    key: 'chinese',
    label: '识字花田',
    emoji: '🌿',
    tone: 'pin-chinese',
    anchor: [11.2, 4.2, -2.2],
  },
  {
    key: 'english',
    label: '英语海港',
    emoji: '⛵',
    tone: 'pin-english',
    anchor: [11.4, 3.65, 6.8],
  },
];

const REACTION_DURATION: Record<ReactionKind, number> = {
  pet: 1.1,
  feed: 1.3,
  feather_wand: 1.5,
  yarn_ball: 1.6,
  celebrate: 1.8,
};

const CAT_BASE = { x: -0.68, y: 0.75, z: 4.9, scale: 1.05 };
const KID_BASE = { x: 0.72, y: 0.75, z: 4.85, scale: 0.95 };
const KID_WALK_SPEED = 3.45;
const CAT_FOLLOW_SPEED = 3.55;
const CAT_BESIDE_SIDE = -1.25;
const CAT_WALK_BEHIND = 0.45;
const CAT_STOP_BEHIND = -0.06;
const CAT_FOLLOW_START_DIST = 0.42;
const CAT_FOLLOW_STOP_DIST = 0.14;

/* ------------------------------------------------------------------ */
/* Small helpers                                                       */
/* ------------------------------------------------------------------ */

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function easeOutBack(t: number): number {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
}

function wrapAngle(angle: number): number {
  return Math.atan2(Math.sin(angle), Math.cos(angle));
}

function makeSkyTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 8;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const gradient = ctx.createLinearGradient(0, 0, 0, 256);
    gradient.addColorStop(0, '#87D4FA');
    gradient.addColorStop(0.55, '#B6E9FF');
    gradient.addColorStop(1, '#D8F3FF');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 8, 256);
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
 * geometry baked in world space, so rotating the raw group would swing it
 * around the island origin. Reparent under a pivot group placed at the mesh
 * center / base so head tilts, tail swishes and lid openings feel natural.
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
    // Shoulder / hip pivot at the top-center so limbs swing and never detach.
    point = new THREE.Vector3(center.x, box.max.y, center.z);
  } else if (anchor === 'base') {
    // Neck pivot at the bottom-center of the head.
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

interface FishOrbiter {
  object: THREE.Object3D;
  center: THREE.Vector3;
  radius: number;
  speed: number;
  phase: number;
}

interface DecorState {
  group: THREE.Object3D;
  visible: boolean;
  t: number;
}

interface SceneControls {
  setAccessory: (id: AccessoryId) => void;
  setPlacedDecors: (ids: DecorId[]) => void;
  setGardenGrowth: (value: number) => void;
  setHarborLights: (value: number) => void;
  setFocus: (target: SceneFocus) => void;
  triggerReaction: (kind: ReactionKind) => void;
}

interface CatRig {
  root: THREE.Object3D;
  body: THREE.Group | null;
  bodyBaseY: number;
  head: THREE.Group | null;
  tail: THREE.Group | null;
  earL: THREE.Group | null;
  earR: THREE.Group | null;
}

interface KidRig {
  root: THREE.Group;
  model: THREE.Object3D;
  head: THREE.Group | null;
  headBaseY: number;
  armL: THREE.Group | null;
  armR: THREE.Group | null;
  legL: THREE.Group | null;
  legR: THREE.Group | null;
}

interface Particle {
  sprite: THREE.Sprite;
  velocity: THREE.Vector3;
  age: number;
  life: number;
  spin: number;
  initialScale: number;
}

/* ------------------------------------------------------------------ */
/* Component                                                           */
/* ------------------------------------------------------------------ */

export const PurrIslandScene: React.FC<PurrIslandSceneProps> = ({
  pet,
  focus,
  focusVersion = 0,
  reaction,
  onLandmarkClick,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const pinRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const controlsRef = useRef<SceneControls | null>(null);
  const clickRef = useRef(onLandmarkClick);
  const petRef = useRef(pet);
  const focusRef = useRef(focus);
  const [progress, setProgress] = useState({ pct: 0, label: '正在唤醒呼噜岛…' });
  const [error, setError] = useState<string | null>(null);

  clickRef.current = onLandmarkClick;
  petRef.current = pet;
  focusRef.current = focus;

  /* ---------------- sync props into the live scene ---------------- */
  useEffect(() => {
    controlsRef.current?.setAccessory(pet.activeAccessory);
  }, [pet.activeAccessory]);

  useEffect(() => {
    controlsRef.current?.setPlacedDecors(pet.placedDecors);
  }, [pet.placedDecors]);

  useEffect(() => {
    controlsRef.current?.setGardenGrowth(pet.gardenGrowth);
  }, [pet.gardenGrowth]);

  useEffect(() => {
    controlsRef.current?.setHarborLights(pet.harborLights);
  }, [pet.harborLights]);

  useEffect(() => {
    controlsRef.current?.setFocus(focus);
  }, [focus, focusVersion]);

  useEffect(() => {
    if (reaction && reaction.id > 0) {
      controlsRef.current?.triggerReaction(reaction.kind);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reaction?.id]);

  /* ---------------- boot the 3D world ---------------- */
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
      setError('这台设备暂时打不开 3D 小岛，试试用平板或电脑的浏览器打开吧。');
      return undefined;
    }

    const setSize = (): { width: number; height: number } => {
      const width = Math.max(1, mount.clientWidth || window.innerWidth);
      const height = Math.max(1, mount.clientHeight || window.innerHeight);
      renderer.setSize(width, height, false);
      return { width, height };
    };

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.92;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.domElement.className = 'island-canvas';
    mount.appendChild(renderer.domElement);

    let size = setSize();

    const scene = new THREE.Scene();
    const storybookEnv = setupStorybookEnvironment(renderer, scene);
    const skyTexture = makeSkyTexture();
    scene.background = skyTexture;
    scene.fog = new THREE.FogExp2(0xcdeeff, 0.0024);

    const camera = new THREE.PerspectiveCamera(42, size.width / size.height, 0.1, 360);
    camera.position.set(...FOCUS_PRESETS.overview.position);

    /* Lights ------------------------------------------------------- */
    const hemisphere = new THREE.HemisphereLight(0xdaf4ff, 0x6ea85e, 0.65);
    scene.add(hemisphere);

    const ambient = new THREE.AmbientLight(0xfff5e4, 0.14);
    scene.add(ambient);

    const sun = new THREE.DirectionalLight(0xfff0cc, 1.55);
    sun.position.set(22, 30, 18);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.near = 2;
    sun.shadow.camera.far = 96;
    sun.shadow.camera.left = -26;
    sun.shadow.camera.right = 26;
    sun.shadow.camera.top = 26;
    sun.shadow.camera.bottom = -26;
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.025;
    sun.shadow.radius = 3;
    scene.add(sun);
    scene.add(sun.target);
    sun.target.position.set(0, 0, 0);

    const sunSprite = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: makeGlowTexture(),
        transparent: true,
        depthWrite: false,
        opacity: 0.85,
        fog: false,
      }),
    );
    sunSprite.position.set(-19, 18, -30);
    sunSprite.scale.setScalar(30);
    scene.add(sunSprite);

    /* Ocean & living atmosphere ------------------------------------ */
    const islandWater = createIslandWater(6.45 * ISLAND_EXPAND);
    scene.add(islandWater.mesh);

    const chimneySmoke = createChimneySmoke(new THREE.Vector3(0.95, 4.25, -9.35));
    scene.add(chimneySmoke.group);

    const ambientPetals = createAmbientPetals(54);
    scene.add(ambientPetals.group);

    const swayingGrass = createSwayingGrass(110);
    scene.add(swayingGrass.mesh);

    const islandVillage = createIslandVillage();
    scene.add(islandVillage.group);

    const pawPrints = createPawPrintManager(scene);

    const contactShadow = createContactShadow(0.62);
    contactShadow.position.set(CAT_BASE.x, CAT_BASE.y + 0.018, CAT_BASE.z);
    scene.add(contactShadow);

    const kidContactShadow = createContactShadow(0.55);
    kidContactShadow.position.set(KID_BASE.x, KID_BASE.y + 0.018, KID_BASE.z);
    scene.add(kidContactShadow);

    const seabed = new THREE.Mesh(
      new THREE.CircleGeometry(130, 48),
      new THREE.MeshStandardMaterial({ color: 0xf7e2b0, roughness: 1 }),
    );
    seabed.rotation.x = -Math.PI / 2;
    seabed.position.y = -0.7;
    scene.add(seabed);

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
      { x: -11, y: 9.5, z: -13, s: 2.6, speed: 0.16 },
      { x: 6, y: 11.2, z: -17, s: 3.4, speed: 0.1 },
      { x: 14, y: 8.6, z: -8, s: 2.1, speed: 0.2 },
      { x: -18, y: 12.4, z: -6, s: 2.8, speed: 0.12 },
      { x: 1, y: 13.4, z: -24, s: 4.2, speed: 0.08 },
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

    /* Post-processing & quality mode ------------------------------- */
    const composer = new EffectComposer(renderer);
    const renderPass = new RenderPass(scene, camera);
    const bloomPass = new UnrealBloomPass(
      new THREE.Vector2(size.width, size.height),
      0.18,
      0.45,
      1.02,
    );
    const outputPass = new OutputPass();
    composer.addPass(renderPass);
    composer.addPass(bloomPass);
    composer.addPass(outputPass);
    composer.setSize(size.width, size.height);

    let qualityMode: QualityMode = readQualityMode();
    const applyQualityMode = (mode: QualityMode): void => {
      qualityMode = mode;
      const high = mode === 'high';
      ambientPetals.group.visible = high;
      swayingGrass.mesh.visible = high;
      chimneySmoke.group.visible = true;
      bloomPass.enabled = high;
    };
    const onQualityChange = (event: Event): void => {
      const detail = (event as CustomEvent<QualityMode>).detail;
      applyQualityMode(detail === 'eco' ? 'eco' : 'high');
    };
    window.addEventListener('purr-quality-change', onQualityChange);
    applyQualityMode(qualityMode);

    /* Controls ----------------------------------------------------- */
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.075;
    controls.rotateSpeed = 0.42;
    controls.zoomSpeed = 0.7;
    controls.enablePan = false;
    controls.minDistance = 4.0;
    controls.maxDistance = 60;
    controls.minPolarAngle = 0.2;
    controls.maxPolarAngle = Math.PI * 0.47;
    controls.target.set(...FOCUS_PRESETS.overview.target);
    controls.update();

    /* Camera flight ------------------------------------------------ */
    const cameraFlight = {
      active: false,
      t: 0,
      duration: 0.95,
      fromPosition: new THREE.Vector3(),
      fromTarget: new THREE.Vector3(),
      toPosition: new THREE.Vector3(),
      toTarget: new THREE.Vector3(),
    };

    const applyFocus = (target: SceneFocus, immediate = false): void => {
      const preset = FOCUS_PRESETS[target] ?? FOCUS_PRESETS.overview;
      if (immediate) {
        camera.position.set(...preset.position);
        controls.target.set(...preset.target);
        cameraFlight.active = false;
        controls.enabled = true;
        controls.update();
        return;
      }
      cameraFlight.fromPosition.copy(camera.position);
      cameraFlight.fromTarget.copy(controls.target);
      cameraFlight.toPosition.set(...preset.position);
      cameraFlight.toTarget.set(...preset.target);
      cameraFlight.t = 0;
      cameraFlight.active = true;
      controls.enabled = false;
    };

    /* Live scene state --------------------------------------------- */
    const clock = new THREE.Clock();
    let elapsed = 0;

    let catRig: CatRig | null = null;
    const accessoryNodes: Partial<Record<'acc_scarf' | 'acc_bow' | 'acc_hat', THREE.Object3D>> = {};
    let currentAccessory: AccessoryId = petRef.current.activeAccessory;

    const decorStates = new Map<DecorId, DecorState>();
    const placedSet = new Set<DecorId>(petRef.current.placedDecors);

    let gardenCrops: THREE.Object3D | null = null;
    let gardenTarget = 0.45;
    let gardenCurrent = 0.45;

    const lighthouseGlowMaterials: THREE.MeshStandardMaterial[] = [];
    let lighthouseLight: THREE.PointLight | null = null;
    let harborTarget = 0;
    let harborCurrent = 0;

    let sailboat: THREE.Object3D | null = null;
    const sailboatBase = new THREE.Vector3();
    const sailboatBaseRotation = new THREE.Euler();

    let chestPivot: THREE.Group | null = null;
    let chestLight: THREE.PointLight | null = null;
    let chestOpen = 0;
    let chestTarget = 0;

    const fishOrbiters: FishOrbiter[] = [];
    const swayingTrees: Array<{ group: THREE.Object3D; phase: number }> = [];

    let catRoot: THREE.Object3D | null = null;
    let catMixer: THREE.AnimationMixer | null = null;
    let catIdleAction: THREE.AnimationAction | null = null;
    let catWalkAction: THREE.AnimationAction | null = null;
    let catJumpAction: THREE.AnimationAction | null = null;
    let activeCatAction: THREE.AnimationAction | null = null;
    let activeCatKey: CatClipKey | null = null;
    let catLoadToken = 0;
    let catFollowing = false;
    let catFollowSpeed = 0;

    const catPosition = new THREE.Vector3(CAT_BASE.x, CAT_BASE.y, CAT_BASE.z);
    let catHeading = 0;
    let walkBlend = 0;
    let walkCycle = 0;
    let pawAccum = 0;
    let nextPawIsLeft = true;

    let kidRig: KidRig | null = null;
    const kidPosition = new THREE.Vector3(KID_BASE.x, KID_BASE.y, KID_BASE.z);
    let kidHeading = 0;
    let kidWalkTarget: THREE.Vector3 | null = null;
    let kidWalkBlend = 0;
    let kidWalkCycle = 0;
    let kidHeadYaw = 0;

    let reactionKind: ReactionKind | null = null;
    let reactionStart = -10;

    const heartTexture = makeHeartTexture();
    const starTexture = makeStarTexture();
    const particles: Particle[] = [];

    const spawnBurst = (kind: 'heart' | 'star', count = 11): void => {
      const origin = new THREE.Vector3(
        catPosition.x,
        catPosition.y + 1.45,
        catPosition.z + 0.2,
      );
      for (let i = 0; i < count; i += 1) {
        const material = new THREE.SpriteMaterial({
          map: kind === 'heart' ? heartTexture : starTexture,
          transparent: true,
          depthWrite: false,
          opacity: 0,
          rotation: Math.random() * Math.PI,
        });
        const sprite = new THREE.Sprite(material);
        const angle = Math.random() * Math.PI * 2;
        const radius = 0.1 + Math.random() * 0.55;
        sprite.position.set(
          origin.x + Math.cos(angle) * radius,
          origin.y + Math.random() * 0.35,
          origin.z + Math.sin(angle) * radius * 0.7,
        );
        const scale = 0.16 + Math.random() * 0.16;
        sprite.scale.setScalar(scale);
        scene.add(sprite);
        particles.push({
          sprite,
          velocity: new THREE.Vector3(
            Math.cos(angle) * (0.18 + Math.random() * 0.3),
            0.75 + Math.random() * 0.65,
            Math.sin(angle) * (0.18 + Math.random() * 0.3),
          ),
          age: 0,
          life: 1.2 + Math.random() * 0.7,
          spin: (Math.random() - 0.5) * 1.6,
          initialScale: scale,
        });
      }
    };

    /* Load assets -------------------------------------------------- */
    const loader = new GLTFLoader();
    let loaded = 0;
    const bump = (key: keyof typeof MODELS): void => {
      loaded += 1;
      if (!disposed) {
        setProgress({
          pct: Math.round((loaded / TOTAL_MODELS) * 100),
          label: LOADING_LABELS[key],
        });
      }
    };
    const loadModel = async (key: keyof typeof MODELS): Promise<GLTF | null> => {
      try {
        const gltf = await loader.loadAsync(MODELS[key]);
        bump(key);
        return gltf;
      } catch {
        bump(key);
        return null;
      }
    };

    /* Interaction -------------------------------------------------- */
    const raycaster = new THREE.Raycaster();
    const pickables: THREE.Object3D[] = [];
    const landmarkLookup = new Map<THREE.Object3D, SceneFocus>();
    const walkableMeshes: THREE.Object3D[] = [];
    const pointerDown = { x: 0, y: 0 };

    let catPickableRoot: THREE.Object3D | null = null;
    const catPickableMeshes = new Set<THREE.Object3D>();

    const registerLandmark = (root: THREE.Object3D, key: SceneFocus): void => {
      root.traverse((child) => {
        const mesh = child as THREE.Mesh;
        if (mesh.isMesh) landmarkLookup.set(child, key);
      });
      pickables.push(root);
    };

    const unregisterCatLandmark = (): void => {
      catPickableMeshes.forEach((mesh) => landmarkLookup.delete(mesh));
      catPickableMeshes.clear();
      if (catPickableRoot) {
        const index = pickables.indexOf(catPickableRoot);
        if (index >= 0) pickables.splice(index, 1);
        catPickableRoot = null;
      }
    };

    const registerCatLandmark = (root: THREE.Object3D): void => {
      unregisterCatLandmark();
      root.traverse((child) => {
        const mesh = child as THREE.Mesh;
        if (mesh.isMesh) {
          landmarkLookup.set(child, 'cat');
          catPickableMeshes.add(child);
        }
      });
      catPickableRoot = root;
      pickables.push(root);
    };

    const onPointerDown = (event: PointerEvent): void => {
      pointerDown.x = event.clientX;
      pointerDown.y = event.clientY;
    };

    const onPointerUp = (event: PointerEvent): void => {
      const distance = Math.hypot(event.clientX - pointerDown.x, event.clientY - pointerDown.y);
      if (distance > 9) return;
      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;
      const ndc = new THREE.Vector2(
        ((event.clientX - rect.left) / rect.width) * 2 - 1,
        -((event.clientY - rect.top) / rect.height) * 2 + 1,
      );
      raycaster.setFromCamera(ndc, camera);
      const hits = raycaster.intersectObjects(pickables, true);
      let hitLandmark = false;
      for (const hit of hits) {
        const landmark = landmarkLookup.get(hit.object);
        if (landmark) {
          clickRef.current(landmark);
          hitLandmark = true;
          break;
        }
      }
      if (hitLandmark || walkableMeshes.length === 0) return;

      const walkHits = raycaster.intersectObjects(walkableMeshes, false);
      const walkHit = walkHits[0];
      if (!walkHit) return;
      if (isWalkablePoint(walkHit.point.x, walkHit.point.z)) {
        kidWalkTarget = new THREE.Vector3(walkHit.point.x, walkHit.point.y, walkHit.point.z);
      }
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);

    /* Resize ------------------------------------------------------- */
    const resizeObserver = new ResizeObserver(() => {
      size = setSize();
      camera.aspect = size.width / size.height;
      camera.updateProjectionMatrix();
      composer.setSize(size.width, size.height);
    });
    resizeObserver.observe(mount);

    /* Apply pet-driven look --------------------------------------- */
    const applyAccessory = (id: AccessoryId): void => {
      currentAccessory = id;
      (Object.keys(accessoryNodes) as Array<'acc_scarf' | 'acc_bow' | 'acc_hat'>).forEach((key) => {
        const node = accessoryNodes[key];
        if (node) node.visible = id === key;
      });
    };

    const applyPlacedDecors = (ids: DecorId[]): void => {
      const next = new Set(ids);
      placedSet.clear();
      next.forEach((id) => placedSet.add(id));
      decorStates.forEach((state, id) => {
        state.visible = next.has(id);
      });
    };

    const applyGardenGrowth = (growth: number): void => {
      const ratio = clamp01(growth / 6);
      gardenTarget = 0.45 + 0.7 * ratio;
    };

    const applyHarborLights = (level: number): void => {
      const ratio = clamp01(level / 6);
      harborTarget = ratio;
    };

    const triggerReaction = (kind: ReactionKind): void => {
      reactionKind = kind;
      reactionStart = elapsed;
      if (kind === 'celebrate') {
        spawnBurst('star', 16);
      } else if (kind === 'pet' || kind === 'feed') {
        spawnBurst('heart', 12);
      } else {
        spawnBurst('heart', 7);
      }
      if (kind === 'celebrate') {
        chestTarget = 1;
        window.setTimeout(() => {
          if (!disposed) chestTarget = 0;
        }, 1800);
      }
    };

    /* Cat model loading (custom GLB + rig/mixer support) ------------ */
    const fadeToCatAction = (key: CatClipKey, action: THREE.AnimationAction | null): void => {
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

    const disposeCatObject = (root: THREE.Object3D): void => {
      root.traverse((child) => {
        const mesh = child as THREE.Mesh;
        if (!mesh.isMesh) return;
        mesh.geometry?.dispose();
        const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        materials.forEach((material) => material.dispose());
      });
    };

    const mountCat = (gltf: GLTF | null): void => {
      if (!gltf) return;
      const modelScene = gltf.scene;

      // Cleanly remove the previous Xiao Li and unregister her old pickables.
      if (catRoot) {
        scene.remove(catRoot);
        disposeCatObject(catRoot);
        catRoot = null;
      }
      unregisterCatLandmark();
      if (catMixer) {
        catMixer.stopAllAction();
        catMixer = null;
      }
      catRig = null;
      catIdleAction = null;
      catWalkAction = null;
      catJumpAction = null;
      activeCatAction = null;
      activeCatKey = null;
      (Object.keys(accessoryNodes) as Array<'acc_scarf' | 'acc_bow' | 'acc_hat'>).forEach(
        (key) => {
          delete accessoryNodes[key];
        },
      );

      const hasScultaRig = Boolean(
        modelScene.getObjectByName('cat_body') ||
          modelScene.getObjectByName('cat_head') ||
          modelScene.getObjectByName('cat_tail'),
      );

      modelScene.position.set(0, 0, 0);
      modelScene.rotation.set(0, 0, 0);
      modelScene.scale.setScalar(1);
      modelScene.updateMatrixWorld(true);

      if (hasScultaRig) {
        modelScene.scale.setScalar(CAT_BASE.scale);
      } else {
        // Auto-fit arbitrary custom GLBs: ~1.28m tall, paws resting on y = 0.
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
      wrapper.position.copy(catPosition);
      wrapper.rotation.y = catHeading;
      wrapper.add(modelScene);
      scene.add(wrapper);
      catRoot = wrapper;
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

      // Auto-rig: AnimationMixer with smart clip lookup when clips exist.
      if (gltf.animations.length > 0) {
        catMixer = new THREE.AnimationMixer(modelScene);
        const pickClip = (pattern: RegExp): THREE.AnimationClip | null =>
          gltf.animations.find((clip) => pattern.test(clip.name.toLowerCase())) ?? null;
        const idleClip = pickClip(/idle|breathe|stand/) ?? gltf.animations[0] ?? null;
        const walkClip = pickClip(/walk|run|trot|move/) ?? null;
        const jumpClip = pickClip(/jump|happy|play|hop|celebrate/) ?? null;

        if (idleClip) {
          catIdleAction = catMixer.clipAction(idleClip);
          catIdleAction.setLoop(THREE.LoopRepeat, Infinity);
        }
        if (walkClip) {
          catWalkAction = catMixer.clipAction(walkClip);
          catWalkAction.setLoop(THREE.LoopRepeat, Infinity);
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
      registerCatLandmark(wrapper);
    };

    const mountKid = (gltf: GLTF | null): void => {
      if (!gltf) return;
      const kidScene = gltf.scene;

      if (kidRig) {
        scene.remove(kidRig.root);
        disposeCatObject(kidRig.root);
        kidRig = null;
      }

      kidScene.position.set(0, 0, 0);
      kidScene.rotation.set(0, 0, 0);
      kidScene.scale.setScalar(1);
      kidScene.updateMatrixWorld(true);

      enableShadows(kidScene);
      enhanceModelMaterials(kidScene, 'kid');

      const wrapper = new THREE.Group();
      wrapper.name = 'kid_root';
      wrapper.position.copy(kidPosition);
      wrapper.rotation.y = kidHeading;
      wrapper.scale.setScalar(KID_BASE.scale);
      wrapper.add(kidScene);
      scene.add(wrapper);
      scene.updateMatrixWorld(true);

      const headNode = kidScene.getObjectByName('kid_head') ?? null;
      const armLNode = kidScene.getObjectByName('kid_arm_l') ?? null;
      const armRNode = kidScene.getObjectByName('kid_arm_r') ?? null;
      const legLNode = kidScene.getObjectByName('kid_leg_l') ?? null;
      const legRNode = kidScene.getObjectByName('kid_leg_r') ?? null;

      const headPivot = headNode ? createPivot(headNode, 'base') : null;
      kidRig = {
        root: wrapper,
        model: kidScene,
        head: headPivot,
        headBaseY: headPivot ? headPivot.position.y : 0,
        armL: armLNode ? createPivot(armLNode, 'top') : null,
        armR: armRNode ? createPivot(armRNode, 'top') : null,
        legL: legLNode ? createPivot(legLNode, 'top') : null,
        legR: legRNode ? createPivot(legRNode, 'top') : null,
      };
    };

    const loadCatModel = async (options?: { bumpProgress?: boolean }): Promise<void> => {
      const token = ++catLoadToken;
      let url: string = MODELS.cat;
      let usingCustom = false;

      // Check Parent Admin's custom cat model status (200 + { exists }).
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

      let gltf: GLTF | null = null;
      try {
        gltf = await loader.loadAsync(url);
      } catch {
        if (usingCustom) {
          try {
            gltf = await loader.loadAsync(MODELS.cat);
          } catch {
            gltf = null;
          }
        }
      }

      if (options?.bumpProgress) bump('cat');
      if (disposed || token !== catLoadToken) return;
      mountCat(gltf);
    };

    const onCatModelChange = (): void => {
      void loadCatModel();
    };
    window.addEventListener('purr-cat-model-change', onCatModelChange);

    /* Assemble the island ----------------------------------------- */
    const build = async (): Promise<void> => {
      const [
        islandGltf,
        dockGltf,
        fishGltf,
        gardenGltf,
        harborGltf,
        catTreeGltf,
        umbrellaGltf,
        lanternGltf,
        bowlGltf,
        treeGltf,
        bushGltf,
        kidGltf,
      ] = await Promise.all([
        loadModel('island'),
        loadModel('dock'),
        loadModel('fish'),
        loadModel('garden'),
        loadModel('harbor'),
        loadModel('decor_cat_tree'),
        loadModel('decor_umbrella'),
        loadModel('decor_lantern'),
        loadModel('decor_bowl'),
        loadModel('tree'),
        loadModel('bush'),
        loadModel('kid'),
        loadCatModel({ bumpProgress: true }),
      ]);
      if (disposed) return;

      if (islandGltf) {
        const island = islandGltf.scene;
        island.position.set(0, 0, 0);
        enableShadows(island);
        enhanceModelMaterials(island, 'island');

        // Expand terrain & nature footprint horizontally (~2.4x area) while keeping exact ground heights.
        const terrainRoot = island.getObjectByName('island_terrain');
        if (terrainRoot) {
          terrainRoot.scale.set(ISLAND_EXPAND, 1, ISLAND_EXPAND);
          terrainRoot.traverse((child) => {
            const mesh = child as THREE.Mesh;
            if (!mesh.isMesh) return;
            const nodeName = (child.name || '').toLowerCase();
            if (nodeName === 'island_grass' || nodeName === 'island_sand') {
              walkableMeshes.push(child);
            }
          });
        }

        // Hide the old simple t1..t5 tree props, keeping boulders & flowers.
        const natureRoot = island.getObjectByName('island_nature');
        if (natureRoot) {
          natureRoot.scale.set(ISLAND_EXPAND, 1, ISLAND_EXPAND);
          natureRoot.traverse((child) => {
            if (/^t[1-5]_/.test(child.name)) child.visible = false;
          });
        }

        // Seat the cozy cottage cleanly on the expanded north hilltop and make it clickable to enter the room.
        const catHouse = island.getObjectByName('cat_house');
        if (catHouse) {
          catHouse.position.set(0, 0, -5.6);
          registerLandmark(catHouse, 'room');
        }
        const catNest = island.getObjectByName('cat_nest');
        if (catNest) {
          catNest.position.set(2.2, 0, -5.2);
        }

        scene.add(island);

        // Wire clickable village cottages from islandVillage.
        registerLandmark(islandVillage.shopCottage, 'shop');
        registerLandmark(islandVillage.libraryCottage, 'room');
      }

      if (dockGltf) {
        const dock = dockGltf.scene;
        dock.position.set(-14.2, 0.0, 3.2);
        enableShadows(dock);
        enhanceModelMaterials(dock, 'dock');
        scene.add(dock);
        scene.updateMatrixWorld(true);

        const lid = dock.getObjectByName('chest_lid');
        if (lid) chestPivot = createPivot(lid, 'hinge');

        const coins = dock.getObjectByName('chest_coins');
        if (coins) {
          coins.traverse((child) => {
            const mesh = child as THREE.Mesh;
            if (mesh.isMesh) {
              const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
              materials.forEach((material) => {
                const std = material as THREE.MeshStandardMaterial;
                if (std.isMeshStandardMaterial) {
                  std.emissive.set(0xffc94d);
                  std.emissiveIntensity = 0.55;
                }
              });
            }
          });
        }

        chestLight = new THREE.PointLight(0xffd166, 0, 6, 2);
        chestLight.position.set(-1.15, 1.6, -0.35);
        dock.add(chestLight);

        registerLandmark(dock, 'math');
      }

      if (fishGltf) {
        const tints = [0xff7b7b, 0xffc44d, 0x53d8d0];
        tints.forEach((tint, index) => {
          const fish = fishGltf.scene.clone(true);
          fish.traverse((child) => {
            const mesh = child as THREE.Mesh;
            if (mesh.isMesh) {
              const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
              const cloned = materials.map((material) => {
                const copy = material.clone();
                if (copy.name !== 'eye_white' && copy.name !== 'eye_black') {
                  (copy as THREE.MeshStandardMaterial).color.set(tint);
                }
                return copy;
              });
              mesh.material = Array.isArray(mesh.material) ? cloned : cloned[0];
            }
          });
          enhanceModelMaterials(fish, 'decor');
          fish.scale.setScalar(1.25);
          scene.add(fish);
          // Swim strictly in deep open water past the pier end (-17.7) and expanded beach (-18.36).
          fishOrbiters.push({
            object: fish,
            center: new THREE.Vector3(-21.2, -0.02, 3.8),
            radius: 1.05 + index * 0.38,
            speed: 0.42 + index * 0.12,
            phase: (Math.PI * 2 * index) / 3,
          });
        });
      }

      if (gardenGltf) {
        const garden = gardenGltf.scene;
        garden.position.set(11.2, 0.74, -2.2);
        garden.rotation.y = -0.35;
        enableShadows(garden);
        enhanceModelMaterials(garden, 'garden');
        scene.add(garden);
        gardenCrops = garden.getObjectByName('garden_crops') ?? null;
        if (gardenCrops) {
          gardenCrops.scale.y = gardenCurrent;
        }
        registerLandmark(garden, 'chinese');
      }

      if (harborGltf) {
        const harbor = harborGltf.scene;
        harbor.position.set(11.4, 0.25, 6.8);
        harbor.rotation.y = -0.45;
        enableShadows(harbor);
        enhanceModelMaterials(harbor, 'harbor');
        scene.add(harbor);
        scene.updateMatrixWorld(true);

        sailboat = harbor.getObjectByName('sailboat') ?? null;
        if (sailboat) {
          sailboatBase.copy(sailboat.position);
          sailboatBaseRotation.copy(sailboat.rotation);
        }

        const beacon = harbor.getObjectByName('lh_beacon');
        if (beacon) {
          beacon.traverse((child) => {
            const mesh = child as THREE.Mesh;
            if (mesh.isMesh) {
              const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
              materials.forEach((material) => {
                const std = material as THREE.MeshStandardMaterial;
                if (std.isMeshStandardMaterial) {
                  if (material.name === 'beacon_glow') lighthouseGlowMaterials.push(std);
                  std.emissive.set(0xffe9a8);
                  std.emissiveIntensity = Math.max(std.emissiveIntensity, 1.1);
                }
              });
            }
          });

          const worldPosition = new THREE.Vector3();
          beacon.getWorldPosition(worldPosition);
          lighthouseLight = new THREE.PointLight(0xffe6a3, 2.4, 15, 2);
          lighthouseLight.position.copy(harbor.worldToLocal(worldPosition.clone()));
          harbor.add(lighthouseLight);
        }

        registerLandmark(harbor, 'english');
      }

      const decorSources: Array<[DecorId, GLTF | null]> = [
        ['decor_cat_tree', catTreeGltf],
        ['decor_umbrella', umbrellaGltf],
        ['decor_lantern', lanternGltf],
        ['decor_bowl', bowlGltf],
      ];

      decorSources.forEach(([id, gltf]) => {
        if (!gltf) return;
        const group = gltf.scene;
        const placement = DECOR_PLACEMENT[id];
        group.position.set(...placement.position);
        group.rotation.y = placement.rotationY;
        enableShadows(group);
        enhanceModelMaterials(group, 'decor');
        scene.add(group);
        const state: DecorState = {
          group,
          visible: placedSet.has(id),
          t: placedSet.has(id) ? 1 : 0,
        };
        group.scale.setScalar(placedSet.has(id) ? 1 : 0.001);
        group.visible = placedSet.has(id);
        decorStates.set(id, state);
      });

      // Organic storybook trees & flowering bushes (gracefully optional).
      if (treeGltf) {
        TREE_PLACEMENTS.forEach((placement, index) => {
          const tree = treeGltf.scene.clone(true);
          tree.position.set(...placement.position);
          tree.rotation.y = placement.rotationY;
          tree.scale.setScalar(placement.scale);
          enableShadows(tree);
          enhanceModelMaterials(tree, 'island');
          scene.add(tree);
          swayingTrees.push({ group: tree, phase: index * 1.37 + 0.4 });
        });
      }

      if (bushGltf) {
        BUSH_PLACEMENTS.forEach((placement) => {
          const bush = bushGltf.scene.clone(true);
          bush.position.set(...placement.position);
          bush.rotation.y = placement.rotationY;
          bush.scale.setScalar(placement.scale);
          enableShadows(bush);
          enhanceModelMaterials(bush, 'island');
          scene.add(bush);
        });
      }

      mountKid(kidGltf);

      // Initial pet-driven values (props may have arrived before load).
      applyAccessory(petRef.current.activeAccessory);
      applyPlacedDecors(petRef.current.placedDecors);
      applyGardenGrowth(petRef.current.gardenGrowth);
      applyHarborLights(petRef.current.harborLights);
      applyFocus(focusRef.current, true);

      controlsRef.current = {
        setAccessory: applyAccessory,
        setPlacedDecors: applyPlacedDecors,
        setGardenGrowth: applyGardenGrowth,
        setHarborLights: applyHarborLights,
        setFocus: (target) => applyFocus(target),
        triggerReaction,
      };
    };

    void build();

    /* Animation loop ---------------------------------------------- */
    /* Kid animation: click-to-walk + idle charm -------------------- */
    const animateKid = (dt: number): void => {
      let moving = false;
      if (kidWalkTarget) {
        const dx = kidWalkTarget.x - kidPosition.x;
        const dz = kidWalkTarget.z - kidPosition.z;
        const distance = Math.hypot(dx, dz);
        if (distance <= 0.08) {
          kidWalkTarget = null;
        } else {
          moving = true;
          const dirX = dx / distance;
          const dirZ = dz / distance;
          const targetHeading = Math.atan2(dirX, dirZ);
          kidHeading += wrapAngle(targetHeading - kidHeading) * Math.min(1, dt * 9);

          const stepDistance = Math.min(distance, KID_WALK_SPEED * dt);
          kidPosition.x += dirX * stepDistance;
          kidPosition.z += dirZ * stepDistance;
          kidPosition.y += (kidWalkTarget.y - kidPosition.y) * Math.min(1, dt * 7);
        }
      }
      kidWalkBlend += ((moving ? 1 : 0) - kidWalkBlend) * Math.min(1, dt * 10);
      if (moving || kidWalkBlend > 0.01) kidWalkCycle += dt * 9.4;

      const rig = kidRig;
      if (!rig) return;

      // Happy cheer hop / arm wave alongside Xiao Li.
      let cheerHop = 0;
      let cheerWave = 0;
      if (reactionKind === 'celebrate' || reactionKind === 'pet') {
        const duration = REACTION_DURATION[reactionKind];
        const raw = (elapsed - reactionStart) / duration;
        if (raw >= 0 && raw <= 1) {
          const p = raw;
          if (reactionKind === 'celebrate') {
            cheerHop = Math.abs(Math.sin(p * Math.PI * 3)) * 0.3 * (1 - p * 0.3);
            cheerWave = Math.sin(p * Math.PI);
          } else {
            cheerHop = Math.abs(Math.sin(p * Math.PI * 2)) * 0.14;
            cheerWave = Math.sin(p * Math.PI) * 0.72;
          }
        }
      }

      const breathe = Math.sin(elapsed * 1.9);
      const stepHop = Math.abs(Math.sin(kidWalkCycle)) * 0.085 * kidWalkBlend;

      rig.root.position.set(kidPosition.x, kidPosition.y + stepHop + cheerHop, kidPosition.z);
      rig.root.rotation.y = kidHeading;

      // Soft breathing anchored at the sneakers (y = 0).
      rig.model.scale.set(
        1 + breathe * 0.011,
        1 + breathe * 0.016,
        1 + breathe * 0.011,
      );

      const swing = Math.sin(kidWalkCycle);
      const legAmplitude = 0.62 * kidWalkBlend;
      if (rig.legL) {
        rig.legL.rotation.x = swing * legAmplitude;
        rig.legL.rotation.z = 0;
      }
      if (rig.legR) {
        rig.legR.rotation.x = -swing * legAmplitude;
        rig.legR.rotation.z = 0;
      }

      const armSwing = swing * 0.5 * kidWalkBlend;
      const idleSway = Math.sin(elapsed * 1.6) * 0.04 * (1 - kidWalkBlend);
      if (rig.armL) {
        rig.armL.rotation.x = -armSwing + idleSway - cheerWave * 0.08;
        rig.armL.rotation.z =
          -0.07 - cheerWave * 1.5 - Math.sin(elapsed * 13) * 0.16 * cheerWave;
      }
      if (rig.armR) {
        rig.armR.rotation.x = armSwing + idleSway - cheerWave * 0.08;
        rig.armR.rotation.z =
          0.07 + cheerWave * 1.5 + Math.sin(elapsed * 13 + 0.8) * 0.16 * cheerWave;
      }

      // Occasional cheerful glance toward Xiao Li while idle.
      const toCatAngle = Math.atan2(
        catPosition.x - kidPosition.x,
        catPosition.z - kidPosition.z,
      );
      const relYawToCat = wrapAngle(toCatAngle - kidHeading);
      let targetHeadYaw = Math.sin(elapsed * 0.55) * 0.07 * (1 - kidWalkBlend);
      if (!moving && kidWalkBlend < 0.15) {
        const glanceWave = 0.5 + 0.5 * Math.sin(elapsed * 0.62 + 1.1);
        const g = clamp01((glanceWave - 0.6) / 0.3);
        const glance = g * g * (3 - 2 * g);
        targetHeadYaw += Math.max(-0.9, Math.min(0.9, relYawToCat)) * glance;
      }
      kidHeadYaw += (targetHeadYaw - kidHeadYaw) * Math.min(1, dt * 4.5);

      if (rig.head) {
        rig.head.rotation.x =
          Math.sin(kidWalkCycle * 2) * 0.05 * kidWalkBlend +
          Math.sin(elapsed * 1.2) * 0.025 -
          cheerWave * 0.16;
        rig.head.rotation.y = kidHeadYaw + Math.sin(kidWalkCycle) * 0.05 * kidWalkBlend;
        rig.head.rotation.z =
          Math.sin(elapsed * 0.8 + 0.6) * 0.045 * (1 - kidWalkBlend) + kidHeadYaw * 0.08;
        rig.head.position.y =
          rig.headBaseY +
          Math.abs(Math.sin(kidWalkCycle)) * 0.02 * kidWalkBlend +
          breathe * 0.004;
      }
    };

    const animateCat = (dt: number): void => {
      if (!catRig) return;

      // Companion AI: follow loosely while Kid walks, and stand cleanly BESIDE the Kid
      // facing forward when Kid stops (so the cat's full front view is clearly visible, with zero idle hopping).
      const kidIsWalking = kidWalkTarget !== null;
      const forwardX = Math.sin(kidHeading);
      const forwardZ = Math.cos(kidHeading);
      const rightX = Math.cos(kidHeading);
      const rightZ = -Math.sin(kidHeading);
      const behindOffset = kidIsWalking ? CAT_WALK_BEHIND : CAT_STOP_BEHIND;
      let followX = kidPosition.x - forwardX * behindOffset + rightX * CAT_BESIDE_SIDE;
      let followZ = kidPosition.z - forwardZ * behindOffset + rightZ * CAT_BESIDE_SIDE;
      // Fallback to the Kid's other side if the preferred left-side spot is outside walkable grass.
      if (!isWalkablePoint(followX, followZ)) {
        const altX = kidPosition.x - forwardX * behindOffset - rightX * CAT_BESIDE_SIDE;
        const altZ = kidPosition.z - forwardZ * behindOffset - rightZ * CAT_BESIDE_SIDE;
        if (isWalkablePoint(altX, altZ)) {
          followX = altX;
          followZ = altZ;
        }
      }

      const followDx = followX - catPosition.x;
      const followDz = followZ - catPosition.z;
      const targetDist = Math.hypot(followDx, followDz);
      const distToKid = Math.hypot(kidPosition.x - catPosition.x, kidPosition.z - catPosition.z);

      if (catFollowing) {
        if (targetDist <= CAT_FOLLOW_STOP_DIST) catFollowing = false;
      } else if (targetDist > CAT_FOLLOW_START_DIST) {
        catFollowing = true;
      }

      let targetHeading = catHeading;
      if (catFollowing && targetDist > 0.08) {
        targetHeading = Math.atan2(followDx, followDz);
      } else {
        // Settled beside the Kid: face the same front direction so the cat's full front is visible!
        targetHeading = kidHeading;
      }

      const targetSpeed = catFollowing ? CAT_FOLLOW_SPEED : 0;
      catFollowSpeed +=
        (targetSpeed - catFollowSpeed) * Math.min(1, dt * (catFollowing ? 8 : 10));
      if (!catFollowing && catFollowSpeed < 0.04) catFollowSpeed = 0;

      let moving = false;
      let stepDistance = 0;
      if (catFollowing && targetDist > 0.001) {
        stepDistance = Math.min(catFollowSpeed * dt, targetDist);
        if (stepDistance > 0.001) {
          catPosition.x += (followDx / targetDist) * stepDistance;
          catPosition.z += (followDz / targetDist) * stepDistance;
        }
        catPosition.y += (kidPosition.y - catPosition.y) * Math.min(1, dt * 7);
        moving = stepDistance > 0.004;
      } else {
        catFollowSpeed = 0;
        catPosition.y += (kidPosition.y - catPosition.y) * Math.min(1, dt * 7);
        moving = false;
      }

      catHeading +=
        wrapAngle(targetHeading - catHeading) * Math.min(1, dt * (moving ? 9 : 6));

      if (stepDistance > 0) {
        pawAccum += stepDistance;
        while (pawAccum >= 0.42) {
          pawAccum -= 0.42;
          const isLeft = nextPawIsLeft;
          nextPawIsLeft = !nextPawIsLeft;
          const side = isLeft ? -0.105 : 0.105;
          const pawX = catPosition.x + Math.cos(catHeading) * side;
          const pawZ = catPosition.z - Math.sin(catHeading) * side;
          pawPrints.spawn(pawX, catPosition.y, pawZ, catHeading, isLeft);
        }
      }
      if (!moving) pawAccum = 0;
      walkBlend += ((moving ? 1 : 0) - walkBlend) * Math.min(1, dt * 12);
      if (walkBlend < 0.015) walkBlend = 0;
      if (moving) walkCycle += dt * 9.6;

      let hop = 0;
      let squish = 0;
      let headNod = 0;
      let spin = 0;
      let tailWag = !moving && distToKid < 1.8 ? 0.22 : 0;

      if (reactionKind) {
        const duration = REACTION_DURATION[reactionKind];
        const raw = (elapsed - reactionStart) / duration;
        if (raw >= 0 && raw <= 1) {
          const p = raw;
          switch (reactionKind) {
            case 'pet':
              squish = Math.sin(p * Math.PI) * 0.07;
              headNod = Math.sin(p * Math.PI * 2) * 0.12;
              tailWag = 0.18;
              break;
            case 'feed':
              headNod = Math.sin(p * Math.PI * 3) * 0.22 * (1 - p * 0.5);
              squish = Math.sin(p * Math.PI) * 0.03;
              break;
            case 'feather_wand':
              hop = Math.abs(Math.sin(p * Math.PI * 2)) * 0.5;
              spin = Math.sin(p * Math.PI) * 0.55;
              tailWag = 0.4;
              break;
            case 'yarn_ball':
              hop = Math.abs(Math.sin(p * Math.PI * 2)) * 0.32;
              spin = p * Math.PI * 1.4;
              break;
            case 'celebrate':
              hop = Math.abs(Math.sin(p * Math.PI * 3)) * 0.52 * (1 - p * 0.35);
              squish = Math.sin(p * Math.PI * 6) * 0.032;
              spin = Math.sin(p * Math.PI * 2) * 0.18;
              break;
            default:
              break;
          }
        } else if (raw > 1) {
          reactionKind = null;
        }
      }

      const hasWalkClip = Boolean(catMixer && catWalkAction);
      const walkBounce = hasWalkClip
        ? 0
        : Math.abs(Math.sin(walkCycle)) * 0.085 * walkBlend;
      const walkSquash = hasWalkClip ? 0 : Math.sin(walkCycle * 2) * 0.03 * walkBlend;

      catRig.root.position.set(
        catPosition.x,
        catPosition.y + hop + walkBounce,
        catPosition.z,
      );
      catRig.root.rotation.y = catHeading + spin;

      if (catRig.body) {
        const breathe = Math.sin(elapsed * 2.05);
        const totalSquish = squish + walkSquash;
        catRig.body.scale.set(
          1 + breathe * 0.012 - totalSquish * 0.45,
          1 + breathe * 0.02 + totalSquish,
          1 + breathe * 0.012 - totalSquish * 0.45,
        );
        catRig.body.position.y = catRig.bodyBaseY + Math.sin(elapsed * 2.05) * 0.012;
      } else if (!hasWalkClip) {
        // Elastic squash-and-stretch for non-rigged custom GLBs.
        catRig.root.scale.set(1 - walkSquash * 0.4, 1 + walkSquash, 1 - walkSquash * 0.4);
      } else {
        catRig.root.scale.set(1, 1, 1);
      }

      if (catRig.head) {
        catRig.head.rotation.set(
          headNod + Math.sin(elapsed * 1.15) * 0.035,
          Math.sin(elapsed * 0.55) * 0.1,
          Math.sin(elapsed * 0.8 + 1.4) * 0.045,
        );
      }

      if (catRig.tail) {
        catRig.tail.rotation.set(
          Math.sin(elapsed * 1.9) * 0.07,
          Math.sin(elapsed * 1.2 + 0.4) * 0.24 + tailWag * Math.sin(elapsed * 9) * 0.4,
          Math.sin(elapsed * 1.6) * 0.18,
        );
      }

      const twitchL = Math.pow(Math.max(0, Math.sin(elapsed * 0.73)), 14) * 0.32;
      const twitchR = Math.pow(Math.max(0, Math.sin(elapsed * 0.61 + 2.1)), 14) * 0.32;
      if (catRig.earL) catRig.earL.rotation.z = 0.04 + twitchL;
      if (catRig.earR) catRig.earR.rotation.z = -0.04 - twitchR;

      // Skeletal walk / idle / jump clips when the model provides animations.
      if (catMixer) {
        let desiredKey: CatClipKey | null = null;
        let desiredAction: THREE.AnimationAction | null = null;
        if (reactionKind && catJumpAction) {
          desiredKey = 'jump';
          desiredAction = catJumpAction;
        } else if (moving && catWalkAction) {
          desiredKey = 'walk';
          desiredAction = catWalkAction;
        } else if (catIdleAction) {
          desiredKey = 'idle';
          desiredAction = catIdleAction;
        }
        if (desiredKey && desiredAction) fadeToCatAction(desiredKey, desiredAction);
        catMixer.update(dt);
      }
    };

    const animate = (): void => {
      raf = window.requestAnimationFrame(animate);
      const dt = Math.min(clock.getDelta(), 0.05);
      if (disposed) return;
      elapsed += dt;

      // Camera flight
      if (cameraFlight.active) {
        cameraFlight.t = Math.min(1, cameraFlight.t + dt / cameraFlight.duration);
        const eased = easeInOutCubic(cameraFlight.t);
        camera.position.lerpVectors(
          cameraFlight.fromPosition,
          cameraFlight.toPosition,
          eased,
        );
        controls.target.lerpVectors(cameraFlight.fromTarget, cameraFlight.toTarget, eased);
        if (cameraFlight.t >= 1) {
          cameraFlight.active = false;
          controls.enabled = true;
        }
      }
      controls.update();

      // Custom GLSL ocean, living atmosphere & village windmill/fountain.
      islandWater.update(elapsed);
      chimneySmoke.update(dt, elapsed);
      ambientPetals.update(dt, elapsed);
      swayingGrass.update(elapsed);
      pawPrints.update(dt);
      islandVillage.update(elapsed, dt);

      // Clouds drift
      clouds.forEach((cloud) => {
        cloud.group.position.x += cloud.speed * dt;
        if (cloud.group.position.x > 26) cloud.group.position.x = -26;
      });

      animateKid(dt);
      animateCat(dt);

      // Grounding shadows track both the Kid and Xiao Li.
      contactShadow.position.set(catPosition.x, catPosition.y + 0.018, catPosition.z);
      kidContactShadow.position.set(kidPosition.x, kidPosition.y + 0.018, kidPosition.z);

      // Gentle island breeze through the organic trees.
      swayingTrees.forEach((tree) => {
        tree.group.rotation.x = Math.sin(elapsed * 0.62 + tree.phase) * 0.018;
        tree.group.rotation.z = Math.cos(elapsed * 0.5 + tree.phase * 1.3) * 0.014;
      });

      // Fish
      fishOrbiters.forEach((fish, index) => {
        const angle = elapsed * fish.speed + fish.phase;
        fish.object.position.set(
          fish.center.x + Math.cos(angle) * fish.radius,
          fish.center.y + Math.sin(elapsed * 1.7 + index) * 0.045,
          fish.center.z + Math.sin(angle) * fish.radius,
        );
        fish.object.rotation.y = -(angle + Math.PI / 2);
        fish.object.rotation.z = Math.sin(elapsed * 2.6 + index) * 0.12;
      });

      // Chinese garden growth
      gardenCurrent += (gardenTarget - gardenCurrent) * Math.min(1, dt * 3);
      if (gardenCrops) {
        gardenCrops.scale.y = gardenCurrent;
      }

      // English harbor lights
      harborCurrent += (harborTarget - harborCurrent) * Math.min(1, dt * 3);
      if (lighthouseLight) {
        lighthouseLight.intensity = 1.6 + harborCurrent * 8;
      }
      lighthouseGlowMaterials.forEach((material) => {
        material.emissiveIntensity = 0.9 + harborCurrent * 2.6;
      });
      if (sailboat) {
        sailboat.position.y =
          sailboatBase.y + Math.sin(elapsed * 1.05) * 0.055;
        sailboat.rotation.z = sailboatBaseRotation.z + Math.sin(elapsed * 0.9) * 0.035;
        sailboat.rotation.x = sailboatBaseRotation.x + Math.sin(elapsed * 1.3 + 0.6) * 0.02;
      }

      // Math chest
      if (focusRef.current === 'math') chestTarget = Math.max(chestTarget, 0.85);
      chestOpen += (chestTarget - chestOpen) * Math.min(1, dt * 4);
      if (chestPivot) chestPivot.rotation.x = -0.9 * easeInOutCubic(clamp01(chestOpen));
      if (chestLight) chestLight.intensity = chestOpen * 2.4;

      // Shop decorations pop in / out
      decorStates.forEach((state) => {
        const delta = state.visible ? dt * 3.6 : -dt * 5.5;
        state.t = clamp01(state.t + delta);
        if (state.t <= 0.001) {
          if (state.group.visible) state.group.visible = false;
          return;
        }
        state.group.visible = true;
        const scale = state.visible ? Math.max(0.02, easeOutBack(state.t)) : state.t;
        state.group.scale.setScalar(scale);
      });

      // Floating heart / star particles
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
        particle.velocity.y += 0.12 * dt;
        particle.sprite.material.rotation += particle.spin * dt;
        const fade = Math.sin(Math.min(1, progress) * Math.PI);
        particle.sprite.material.opacity = fade;
        particle.sprite.scale.setScalar(
          particle.initialScale * (0.75 + progress * 0.45),
        );
      }

      // Project HTML pins onto the 3D anchors
      const width = mount.clientWidth || size.width;
      const height = mount.clientHeight || size.height;
      const projected = new THREE.Vector3();
      LANDMARKS.forEach((landmark) => {
        const element = pinRefs.current[landmark.key];
        if (!element) return;
        if (landmark.key === 'cat' && catRig) {
          projected.set(
            catRig.root.position.x,
            catRig.root.position.y + 1.6,
            catRig.root.position.z,
          );
        } else {
          projected.set(...landmark.anchor);
        }
        projected.project(camera);
        const visible =
          projected.z > -1 &&
          projected.z < 1 &&
          Math.abs(projected.x) < 1.08 &&
          Math.abs(projected.y) < 1.08;
        if (visible) {
          const x = (projected.x * 0.5 + 0.5) * width;
          const y = (-projected.y * 0.5 + 0.5) * height;
          element.style.transform = `translate3d(${x}px, ${y}px, 0) translate(-50%, -100%)`;
          element.style.opacity = '1';
          element.style.pointerEvents = 'auto';
        } else {
          element.style.opacity = '0';
          element.style.pointerEvents = 'none';
        }
      });

      if (qualityMode === 'high') {
        composer.render();
      } else {
        renderer.render(scene, camera);
      }
    };

    animate();

    /* Cleanup ------------------------------------------------------ */
    return () => {
      disposed = true;
      window.cancelAnimationFrame(raf);
      resizeObserver.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('purr-quality-change', onQualityChange);
      window.removeEventListener('purr-cat-model-change', onCatModelChange);
      controls.dispose();
      controlsRef.current = null;

      if (catMixer) {
        catMixer.stopAllAction();
        catMixer = null;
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

      islandWater.dispose();
      chimneySmoke.dispose();
      ambientPetals.dispose();
      swayingGrass.dispose();
      pawPrints.dispose();
      islandVillage.dispose();
      contactShadow.geometry.dispose();
      (contactShadow.material as THREE.MeshBasicMaterial).map?.dispose();
      (contactShadow.material as THREE.Material).dispose();
      kidContactShadow.geometry.dispose();
      (kidContactShadow.material as THREE.MeshBasicMaterial).map?.dispose();
      (kidContactShadow.material as THREE.Material).dispose();
      seabed.geometry.dispose();
      (seabed.material as THREE.Material).dispose();
      puffGeometry.dispose();
      cloudMaterial.dispose();
      skyTexture.dispose();
      heartTexture.dispose();
      starTexture.dispose();
      particles.forEach((particle) => {
        scene.remove(particle.sprite);
        particle.sprite.material.dispose();
      });
      particles.length = 0;

      renderPass.dispose();
      bloomPass.dispose();
      outputPass.dispose();
      composer.dispose();
      storybookEnv.dispose();

      renderer.dispose();
      if (renderer.domElement.parentElement === mount) {
        mount.removeChild(renderer.domElement);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handlePin = (target: SceneFocus) => {
    clickRef.current(target);
  };

  return (
    <div className="scene-root" ref={mountRef}>
      {LANDMARKS.map((landmark) => (
        <button
          key={landmark.key}
          type="button"
          className={`scene-pin ${landmark.tone}`}
          ref={(element) => {
            pinRefs.current[landmark.key] = element;
          }}
          onClick={() => handlePin(landmark.key)}
        >
          <span className="scene-pin-emoji" aria-hidden="true">
            {landmark.emoji}
          </span>
          <span className="scene-pin-label">{landmark.label}</span>
        </button>
      ))}

      {progress.pct < 100 && !error && (
        <div className="scene-loading">
          <div className="scene-loading-card">
            <div className="scene-loading-cat" aria-hidden="true">
              <span>🐱</span>
              <span className="scene-loading-paw">🐾</span>
            </div>
            <h2>欢迎来到小狸的呼噜岛</h2>
            <p className="scene-loading-label">{progress.label}</p>
            <div className="scene-progress">
              <div
                className="scene-progress-fill"
                style={{ width: `${Math.max(4, progress.pct)}%` }}
              />
            </div>
            <p className="scene-loading-tip">小提示：用手指转一转，就能看到小岛的另一边哦～</p>
          </div>
        </div>
      )}

      {error && (
        <div className="scene-loading">
          <div className="scene-loading-card scene-error-card">
            <div className="scene-loading-cat" aria-hidden="true">
              🐱
            </div>
            <h2>小狸卡住了…</h2>
            <p>{error}</p>
          </div>
        </div>
      )}
    </div>
  );
};

export default PurrIslandScene;
