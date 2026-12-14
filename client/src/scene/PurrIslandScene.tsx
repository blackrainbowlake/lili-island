import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { AccessoryId, DecorId, PetState } from '../../../shared/types';

export type SceneFocus = 'overview' | 'cat' | 'math' | 'chinese' | 'english';
export type ReactionKind = 'pet' | 'feed' | 'feather_wand' | 'yarn_ball' | 'celebrate';

export interface SceneReaction {
  id: number;
  kind: ReactionKind;
}

interface PurrIslandSceneProps {
  pet: PetState;
  focus: SceneFocus;
  reaction: SceneReaction | null;
  onLandmarkClick: (target: SceneFocus) => void;
}

/* ------------------------------------------------------------------ */
/* Constants                                                           */
/* ------------------------------------------------------------------ */

const MODELS = {
  cat: '/models/tabby_cat.glb',
  island: '/models/purr_island.glb',
  dock: '/models/dock_math.glb',
  fish: '/models/fish.glb',
  garden: '/models/garden_chinese.glb',
  harbor: '/models/harbor_english.glb',
  decor_cat_tree: '/models/decor_cat_tree.glb',
  decor_umbrella: '/models/decor_umbrella.glb',
  decor_lantern: '/models/decor_lantern.glb',
  decor_bowl: '/models/decor_bowl.glb',
} as const;

const TOTAL_MODELS = Object.keys(MODELS).length;

const LOADING_LABELS: Record<keyof typeof MODELS, string> = {
  island: '正在铺好软软的青草地…',
  cat: '小狸正伸着懒腰跑过来…',
  dock: '搭起数学钓鱼小木桥…',
  fish: '把彩色小鱼放进海里…',
  garden: '种下语文识字花田…',
  harbor: '点亮英语海港灯塔…',
  decor_cat_tree: '搬来猫爬架…',
  decor_umbrella: '撑开太阳伞…',
  decor_lantern: '挂上路灯…',
  decor_bowl: '摆好猫碗…',
};

const DECOR_PLACEMENT: Record<
  DecorId,
  { position: [number, number, number]; rotationY: number }
> = {
  decor_cat_tree: { position: [-2.7, 0.74, -1.2], rotationY: 0.35 },
  decor_umbrella: { position: [-0.6, 0.28, 4.7], rotationY: 0 },
  decor_lantern: { position: [1.9, 0.74, 1.3], rotationY: -0.4 },
  decor_bowl: { position: [-1.1, 0.74, 1.45], rotationY: 0.5 },
};

const FOCUS_PRESETS: Record<
  SceneFocus,
  { position: [number, number, number]; target: [number, number, number] }
> = {
  overview: { position: [0, 9.4, 15.2], target: [0, 1.0, 0.3] },
  cat: { position: [0, 2.3, 5.5], target: [0, 1.35, 0.85] },
  math: { position: [-2.7, 3.2, 6.4], target: [-5.9, 0.9, 1.2] },
  chinese: { position: [0.5, 3.5, 4.6], target: [3.4, 1.15, -0.9] },
  english: { position: [1.3, 3.5, 8.1], target: [4.1, 1.05, 2.7] },
};

export const LANDMARKS: Array<{
  key: SceneFocus;
  label: string;
  emoji: string;
  tone: string;
  anchor: [number, number, number];
}> = [
  {
    key: 'cat',
    label: '摸摸小狸',
    emoji: '🐱',
    tone: 'pin-cat',
    anchor: [0, 2.35, 1.4],
  },
  {
    key: 'math',
    label: '数学码头',
    emoji: '🎣',
    tone: 'pin-math',
    anchor: [-5.6, 2.75, 1.4],
  },
  {
    key: 'chinese',
    label: '识字花田',
    emoji: '🌿',
    tone: 'pin-chinese',
    anchor: [3.7, 4.15, -0.9],
  },
  {
    key: 'english',
    label: '英语海港',
    emoji: '⛵',
    tone: 'pin-english',
    anchor: [4.2, 3.6, 2.7],
  },
];

const REACTION_DURATION: Record<ReactionKind, number> = {
  pet: 1.1,
  feed: 1.3,
  feather_wand: 1.5,
  yarn_ball: 1.6,
  celebrate: 1.8,
};

const CAT_BASE = { x: 0, y: 0.75, z: 1.35, scale: 1.05 };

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
  anchor: 'center' | 'tail' | 'hinge',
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
  }, [focus]);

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
    renderer.toneMappingExposure = 1.04;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.domElement.className = 'island-canvas';
    mount.appendChild(renderer.domElement);

    let size = setSize();

    const scene = new THREE.Scene();
    const skyTexture = makeSkyTexture();
    scene.background = skyTexture;
    scene.fog = new THREE.Fog(0xd9f3ff, 36, 90);

    const camera = new THREE.PerspectiveCamera(42, size.width / size.height, 0.1, 220);
    camera.position.set(...FOCUS_PRESETS.overview.position);

    /* Lights ------------------------------------------------------- */
    const hemisphere = new THREE.HemisphereLight(0xe8f8ff, 0xa5d6a0, 1.15);
    scene.add(hemisphere);

    const ambient = new THREE.AmbientLight(0xfff6e5, 0.32);
    scene.add(ambient);

    const sun = new THREE.DirectionalLight(0xfff3d6, 2.15);
    sun.position.set(13, 20, 11);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.near = 1;
    sun.shadow.camera.far = 60;
    sun.shadow.camera.left = -17;
    sun.shadow.camera.right = 17;
    sun.shadow.camera.top = 17;
    sun.shadow.camera.bottom = -17;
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

    /* Ocean -------------------------------------------------------- */
    const waterGeometry = new THREE.PlaneGeometry(96, 96, 56, 56);
    waterGeometry.rotateX(-Math.PI / 2);
    const waterBase = Float32Array.from(
      waterGeometry.getAttribute('position').array as Float32Array,
    );
    const waterMaterial = new THREE.MeshStandardMaterial({
      color: 0x39c6dd,
      roughness: 0.18,
      metalness: 0.22,
      transparent: true,
      opacity: 0.8,
    });
    const water = new THREE.Mesh(waterGeometry, waterMaterial);
    water.position.y = -0.02;
    water.receiveShadow = false;
    scene.add(water);

    const seabed = new THREE.Mesh(
      new THREE.CircleGeometry(46, 48),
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

    /* Controls ----------------------------------------------------- */
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.075;
    controls.rotateSpeed = 0.42;
    controls.zoomSpeed = 0.7;
    controls.enablePan = false;
    controls.minDistance = 3.4;
    controls.maxDistance = 27;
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

    const catBasePosition = new THREE.Vector3(CAT_BASE.x, CAT_BASE.y, CAT_BASE.z);
    const catBaseRotationY = 0;

    let reactionKind: ReactionKind | null = null;
    let reactionStart = -10;

    const heartTexture = makeHeartTexture();
    const starTexture = makeStarTexture();
    const particles: Particle[] = [];

    const spawnBurst = (kind: 'heart' | 'star', count = 11): void => {
      const origin = new THREE.Vector3(0, CAT_BASE.y + 1.45, CAT_BASE.z + 0.2);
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
    const pointerDown = { x: 0, y: 0 };

    const registerLandmark = (root: THREE.Object3D, key: SceneFocus): void => {
      root.traverse((child) => {
        const mesh = child as THREE.Mesh;
        if (mesh.isMesh) landmarkLookup.set(child, key);
      });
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
      for (const hit of hits) {
        const landmark = landmarkLookup.get(hit.object);
        if (landmark) {
          clickRef.current(landmark);
          break;
        }
      }
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);

    /* Resize ------------------------------------------------------- */
    const resizeObserver = new ResizeObserver(() => {
      size = setSize();
      camera.aspect = size.width / size.height;
      camera.updateProjectionMatrix();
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

    /* Assemble the island ----------------------------------------- */
    const build = async (): Promise<void> => {
      const [
        islandGltf,
        catGltf,
        dockGltf,
        fishGltf,
        gardenGltf,
        harborGltf,
        catTreeGltf,
        umbrellaGltf,
        lanternGltf,
        bowlGltf,
      ] = await Promise.all([
        loadModel('island'),
        loadModel('cat'),
        loadModel('dock'),
        loadModel('fish'),
        loadModel('garden'),
        loadModel('harbor'),
        loadModel('decor_cat_tree'),
        loadModel('decor_umbrella'),
        loadModel('decor_lantern'),
        loadModel('decor_bowl'),
      ]);
      if (disposed) return;

      if (islandGltf) {
        const island = islandGltf.scene;
        island.position.set(0, 0, 0);
        enableShadows(island);
        scene.add(island);
      }

      if (catGltf) {
        const cat = catGltf.scene;
        cat.position.set(CAT_BASE.x, CAT_BASE.y, CAT_BASE.z);
        cat.scale.setScalar(CAT_BASE.scale);
        enableShadows(cat);
        scene.add(cat);
        scene.updateMatrixWorld(true);

        accessoryNodes.acc_scarf = cat.getObjectByName('acc_scarf') ?? undefined;
        accessoryNodes.acc_bow = cat.getObjectByName('acc_bow') ?? undefined;
        accessoryNodes.acc_hat = cat.getObjectByName('acc_hat') ?? undefined;

        const bodyNode = cat.getObjectByName('cat_body') ?? null;
        const headNode = cat.getObjectByName('cat_head') ?? null;
        const tailNode = cat.getObjectByName('cat_tail') ?? null;
        const earLNode = cat.getObjectByName('ear_l') ?? null;
        const earRNode = cat.getObjectByName('ear_r') ?? null;

        const bodyPivot = bodyNode ? createPivot(bodyNode, 'center') : null;
        catRig = {
          root: cat,
          body: bodyPivot,
          bodyBaseY: bodyPivot ? bodyPivot.position.y : 0,
          head: headNode ? createPivot(headNode, 'center') : null,
          tail: tailNode ? createPivot(tailNode, 'tail') : null,
          earL: earLNode ? createPivot(earLNode, 'center') : null,
          earR: earRNode ? createPivot(earRNode, 'center') : null,
        };
        applyAccessory(currentAccessory);
        registerLandmark(cat, 'cat');
      }

      if (dockGltf) {
        const dock = dockGltf.scene;
        dock.position.set(-5.2, 0.0, 1.5);
        enableShadows(dock);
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
          fish.scale.setScalar(1.15);
          scene.add(fish);
          fishOrbiters.push({
            object: fish,
            center: new THREE.Vector3(-7.4, 0.02, 1.8),
            radius: 0.9 + index * 0.38,
            speed: 0.42 + index * 0.12,
            phase: (Math.PI * 2 * index) / 3,
          });
        });
      }

      if (gardenGltf) {
        const garden = gardenGltf.scene;
        garden.position.set(3.6, 0.74, -0.9);
        garden.rotation.y = -0.35;
        enableShadows(garden);
        scene.add(garden);
        gardenCrops = garden.getObjectByName('garden_crops') ?? null;
        if (gardenCrops) {
          gardenCrops.scale.y = gardenCurrent;
        }
        registerLandmark(garden, 'chinese');
      }

      if (harborGltf) {
        const harbor = harborGltf.scene;
        harbor.position.set(4.1, 0.25, 2.7);
        harbor.rotation.y = -0.45;
        enableShadows(harbor);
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
    const animateCat = (): void => {
      if (!catRig) return;

      let hop = 0;
      let squish = 0;
      let headNod = 0;
      let spin = 0;
      let tailWag = 0;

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

      catRig.root.position.set(
        catBasePosition.x,
        catBasePosition.y + hop,
        catBasePosition.z,
      );
      catRig.root.rotation.y = catBaseRotationY + spin;

      if (catRig.body) {
        const breathe = Math.sin(elapsed * 2.05);
        catRig.body.scale.set(
          1 + breathe * 0.012 - squish * 0.45,
          1 + breathe * 0.02 + squish,
          1 + breathe * 0.012 - squish * 0.45,
        );
        catRig.body.position.y = catRig.bodyBaseY + Math.sin(elapsed * 2.05) * 0.012;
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
    };

    let frame = 0;

    const animate = (): void => {
      raf = window.requestAnimationFrame(animate);
      const dt = Math.min(clock.getDelta(), 0.05);
      if (disposed) return;
      elapsed += dt;
      frame += 1;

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

      // Water ripples
      const positionAttr = waterGeometry.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < positionAttr.count; i += 1) {
        const baseX = waterBase[i * 3];
        const baseZ = waterBase[i * 3 + 2];
        const height =
          Math.sin(baseX * 0.5 + elapsed * 1.1) * 0.05 +
          Math.sin(baseZ * 0.78 - elapsed * 1.55) * 0.035 +
          Math.sin((baseX + baseZ) * 0.28 + elapsed * 0.7) * 0.022;
        positionAttr.setY(i, height);
      }
      positionAttr.needsUpdate = true;
      if (frame % 3 === 0) waterGeometry.computeVertexNormals();

      // Clouds drift
      clouds.forEach((cloud) => {
        cloud.group.position.x += cloud.speed * dt;
        if (cloud.group.position.x > 26) cloud.group.position.x = -26;
      });

      animateCat();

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
        projected.set(...landmark.anchor).project(camera);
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
      controls.dispose();
      controlsRef.current = null;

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

      waterGeometry.dispose();
      waterMaterial.dispose();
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
