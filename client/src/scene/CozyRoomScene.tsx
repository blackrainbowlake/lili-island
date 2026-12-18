import React, { useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { ArrowLeft, Moon, ShoppingBag, Sun } from 'lucide-react';
import type { AccessoryId, PetState, SnackId } from '../../../shared/types';
import type { SoundEngine } from '../audio/soundEngine';
import type { PetAction } from '../components/game/PetInteractBar';
import { enhanceModelMaterials, setupStorybookEnvironment } from './stylizeMaterials';
import '../styles/cozyRoom.css';

export interface CozyRoomSceneProps {
  pet: PetState;
  sound: SoundEngine;
  busy?: boolean;
  onPetAction: (action: PetAction) => Promise<void> | void;
  onEquipAccessory: (accessoryId: AccessoryId) => Promise<void> | void;
  onOpenShop: () => void;
  onLaunchMath: () => void;
  onClose: () => void;
}

type RoomStation = 'cat' | 'bed' | 'yarn' | 'bowl' | 'cattree' | 'lamp' | 'wardrobe' | 'desk';

interface RoomHotspot {
  id: RoomStation;
  label: string;
  emoji: string;
  anchor: [number, number, number];
}

const ROOM_HOTSPOTS: RoomHotspot[] = [
  { id: 'bed', label: '午睡小床', emoji: '🛏️', anchor: [-2.7, 1.55, -2.0] },
  { id: 'bowl', label: '喂零食', emoji: '🥣', anchor: [-0.95, 0.72, 1.75] },
  { id: 'yarn', label: '滚毛线球', emoji: '🧶', anchor: [0.85, 0.65, 1.45] },
  { id: 'cattree', label: '猫爬架', emoji: '🐾', anchor: [3.15, 2.05, -2.05] },
  { id: 'desk', label: '去钓数学鱼', emoji: '🎣', anchor: [2.85, 1.55, 0.9] },
  { id: 'wardrobe', label: '换装镜', emoji: '🎀', anchor: [-3.3, 2.0, 0.9] },
];

const ACCESSORIES: Array<{ id: AccessoryId; name: string; emoji: string }> = [
  { id: 'none', name: '原样小狸', emoji: '🐱' },
  { id: 'acc_scarf', name: '小红领巾', emoji: '🧣' },
  { id: 'acc_bow', name: '珊瑚蝴蝶结', emoji: '🎀' },
  { id: 'acc_hat', name: '阳光小草帽', emoji: '👒' },
];

interface CatRig {
  root: THREE.Object3D;
  body: THREE.Object3D | null;
  bodyBaseY: number;
  head: THREE.Object3D | null;
  tail: THREE.Object3D | null;
  earL: THREE.Object3D | null;
  earR: THREE.Object3D | null;
}

interface KidRig {
  root: THREE.Object3D;
  head: THREE.Object3D | null;
  armL: THREE.Object3D | null;
  armR: THREE.Object3D | null;
  legL: THREE.Object3D | null;
  legR: THREE.Object3D | null;
}

interface RoomParticle {
  sprite: THREE.Sprite;
  velocity: THREE.Vector3;
  age: number;
  life: number;
  spin: number;
  initialScale: number;
}

interface RoomController {
  setAccessory: (acc: AccessoryId) => void;
  setCozyNight: (night: boolean) => void;
  playPet: () => void;
  playYarn: () => void;
  playFeather: () => void;
  playFeed: () => void;
  playCatTree: () => void;
  toggleNap: () => boolean;
}

function createPivot(
  node: THREE.Object3D,
  mode: 'center' | 'tail' | 'top' = 'center',
): THREE.Group | null {
  const parent = node.parent;
  if (!parent) return null;
  const box = new THREE.Box3().setFromObject(node);
  if (box.isEmpty()) return null;
  const center = box.getCenter(new THREE.Vector3());
  const worldAnchor =
    mode === 'tail'
      ? new THREE.Vector3(center.x, box.min.y, box.max.z)
      : mode === 'top'
        ? new THREE.Vector3(center.x, box.max.y, center.z)
        : center;
  const localAnchor = parent.worldToLocal(worldAnchor.clone());
  const pivot = new THREE.Group();
  pivot.name = `${node.name}_pivot`;
  pivot.position.copy(localAnchor);
  parent.add(pivot);
  pivot.attach(node);
  return pivot;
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

function makeWoodFloorTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#e5bd8d';
  ctx.fillRect(0, 0, 512, 512);
  const plankH = 64;
  for (let row = 0; row < 8; row += 1) {
    const y = row * plankH;
    const tone = (row % 3) * 6 - 6;
    ctx.fillStyle = `rgb(${227 + tone}, ${186 + tone}, ${136 + tone})`;
    ctx.fillRect(0, y, 512, plankH - 2);
    ctx.strokeStyle = 'rgba(138, 92, 48, 0.14)';
    ctx.lineWidth = 1.5;
    for (let g = 0; g < 4; g += 1) {
      ctx.beginPath();
      ctx.moveTo(0, y + 12 + g * 14);
      ctx.bezierCurveTo(170, y + 8 + g * 14, 340, y + 18 + g * 14, 512, y + 12 + g * 14);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(116, 76, 38, 0.24)';
    ctx.fillRect(0, y + plankH - 2, 512, 2);
    const seamX = ((row * 163) % 360) + 70;
    ctx.fillRect(seamX, y, 2, plankH);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  return tex;
}

function makeRugTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 512, 512);
  const rings: Array<[number, string]> = [
    [248, '#f6c28b'],
    [232, '#fff5e4'],
    [206, '#f9d89c'],
    [172, '#fff8ec'],
    [134, '#ffd2c2'],
    [98, '#fff7e8'],
    [60, '#bce2d5'],
  ];
  rings.forEach(([r, color]) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(256, 256, r, 0, Math.PI * 2);
    ctx.fill();
  });
  // Cute paw motif at center
  ctx.fillStyle = 'rgba(244, 152, 118, 0.55)';
  ctx.beginPath();
  ctx.arc(256, 268, 22, 0, Math.PI * 2);
  ctx.fill();
  [
    [232, 238],
    [248, 228],
    [264, 228],
    [280, 238],
  ].forEach(([x, y]) => {
    ctx.beginPath();
    ctx.arc(x, y, 8, 0, Math.PI * 2);
    ctx.fill();
  });
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeEmojiSpriteTexture(emoji: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.font = '82px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(emoji, 64, 68);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeWindowSkyTexture(night: boolean): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  if (night) {
    grad.addColorStop(0, '#1e2c59');
    grad.addColorStop(0.65, '#3a4c84');
    grad.addColorStop(1, '#6f6c9a');
  } else {
    grad.addColorStop(0, '#72ccff');
    grad.addColorStop(0.68, '#b9ecff');
    grad.addColorStop(1, '#68d5db');
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);
  if (night) {
    ctx.fillStyle = '#fff5b8';
    ctx.beginPath();
    ctx.arc(192, 62, 24, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#253568';
    ctx.beginPath();
    ctx.arc(202, 56, 20, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255, 250, 210, 0.9)';
    [
      [42, 48, 3],
      [92, 34, 2.5],
      [138, 66, 3],
      [64, 108, 2],
      [152, 114, 2.5],
      [218, 128, 2.5],
      [110, 88, 2],
    ].forEach(([x, y, r]) => {
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    });
  } else {
    ctx.fillStyle = '#fff4c2';
    ctx.beginPath();
    ctx.arc(196, 62, 24, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
    [
      [66, 76, 22],
      [90, 72, 26],
      [116, 78, 20],
      [156, 124, 18],
      [176, 120, 22],
    ].forEach(([x, y, r]) => {
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    });
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function wrapAngle(angle: number): number {
  let a = angle;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export const CozyRoomScene: React.FC<CozyRoomSceneProps> = ({
  pet,
  sound,
  busy = false,
  onPetAction,
  onEquipAccessory,
  onOpenShop,
  onLaunchMath,
  onClose,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const hotspotRefs = useRef<Partial<Record<RoomStation, HTMLButtonElement | null>>>({});
  const controllerRef = useRef<RoomController | null>(null);

  const [loadingPct, setLoadingPct] = useState(0);
  const [loadingDone, setLoadingDone] = useState(false);
  const [cozyNight, setCozyNight] = useState(false);
  const [napping, setNapping] = useState(false);
  const [wardrobeOpen, setWardrobeOpen] = useState(false);
  const [speech, setSpeech] = useState<string>(
    `欢迎来到${pet.catName || '小狸'}的温馨小屋！点地板散步，或者点屋里的玩具一起玩吧～`,
  );

  const petRef = useRef(pet);
  petRef.current = pet;

  const speechTimerRef = useRef<number | null>(null);
  const showSpeech = useCallback((text: string) => {
    setSpeech(text);
    if (speechTimerRef.current) window.clearTimeout(speechTimerRef.current);
    speechTimerRef.current = window.setTimeout(() => {
      setSpeech('');
    }, 4200);
  }, []);

  const triggerStationRef = useRef<(station: RoomStation) => void>(() => undefined);

  const snackCount = (Object.keys(pet.snacks) as SnackId[]).reduce(
    (sum, key) => sum + (pet.snacks[key] ?? 0),
    0,
  );

  const handleStation = useCallback(
    async (station: RoomStation) => {
      sound.unlock();
      sound.playClick();
      const ctrl = controllerRef.current;

      if (station === 'cat') {
        setNapping(false);
        ctrl?.playPet();
        showSpeech(`${petRef.current.catName}开心地蹭了蹭你，呼噜呼噜～`);
        await onPetAction('pet');
        return;
      }
      if (station === 'yarn') {
        setNapping(false);
        ctrl?.playYarn();
        showSpeech('哇！毛线球滚起来啦，小狸飞扑过去追球！');
        await onPetAction('yarn_ball');
        return;
      }
      if (station === 'bowl') {
        setNapping(false);
        ctrl?.playFeed();
        if (snackCount <= 0) {
          showSpeech('小碗空啦，去商店给小狸挑点小鱼干吧～');
        } else {
          showSpeech(`${petRef.current.catName}跑去饭碗边大口吃零食，好香呀！`);
        }
        await onPetAction('feed');
        return;
      }
      if (station === 'cattree') {
        setNapping(false);
        ctrl?.playCatTree();
        sound.playMeow();
        showSpeech(`${petRef.current.catName}蹦到猫爬架旁边磨爪爪、伸懒腰啦！`);
        return;
      }
      if (station === 'lamp') {
        setCozyNight((prev) => {
          const next = !prev;
          ctrl?.setCozyNight(next);
          showSpeech(
            next
              ? '点亮温暖小夜灯，窗外升起亮晶晶的星星啦 ✨'
              : '拉开窗帘，温暖的海边阳光照进屋里啦 ☀️',
          );
          return next;
        });
        return;
      }
      if (station === 'bed') {
        const nowNapping = ctrl ? ctrl.toggleNap() : !napping;
        setNapping(nowNapping);
        if (nowNapping) {
          setCozyNight(true);
          ctrl?.setCozyNight(true);
          sound.playPurr();
          showSpeech('晚安时间～小朋友和小狸依偎在温暖的小床边打盹 Zzz…');
        } else {
          setCozyNight(false);
          ctrl?.setCozyNight(false);
          sound.playMeow();
          showSpeech('睡饱起床啦！元气满满继续玩耍吧！');
        }
        return;
      }
      if (station === 'wardrobe') {
        setWardrobeOpen((prev) => !prev);
        showSpeech('打开穿衣镜衣柜，给小狸换身可爱装扮吧！');
        return;
      }
      if (station === 'desk') {
        showSpeech('拿起小鱼竿，去海边码头钓数学鱼吧！');
        onLaunchMath();
      }
    },
    [napping, onLaunchMath, onPetAction, showSpeech, snackCount, sound],
  );

  triggerStationRef.current = (station) => {
    void handleStation(station);
  };

  const handleFeather = useCallback(async () => {
    sound.unlock();
    sound.playClick();
    setNapping(false);
    controllerRef.current?.playFeather();
    showSpeech('逗猫棒晃呀晃，小狸高高跳起来扑抓啦！');
    await onPetAction('feather_wand');
  }, [onPetAction, showSpeech, sound]);

  useEffect(() => {
    controllerRef.current?.setAccessory(pet.activeAccessory);
  }, [pet.activeAccessory]);

  useEffect(() => {
    return () => {
      if (speechTimerRef.current) window.clearTimeout(speechTimerRef.current);
    };
  }, []);

  /* ----------------------- Three.js 3D Room ----------------------- */
  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return undefined;

    let disposed = false;
    let raf = 0;

    const getSize = () => ({
      width: Math.max(1, mount.clientWidth || window.innerWidth),
      height: Math.max(1, mount.clientHeight || window.innerHeight),
    });
    let size = getSize();

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(size.width, size.height, false);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.02;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.domElement.className = 'cr-canvas';
    mount.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#faebd7');
    const storybookEnv = setupStorybookEnvironment(renderer, scene);

    const camera = new THREE.PerspectiveCamera(42, size.width / size.height, 0.1, 100);
    camera.position.set(0.2, 5.1, 7.6);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.enablePan = false;
    controls.minDistance = 4.2;
    controls.maxDistance = 11.2;
    controls.minPolarAngle = 0.35;
    controls.maxPolarAngle = Math.PI * 0.45;
    controls.minAzimuthAngle = -0.82;
    controls.maxAzimuthAngle = 0.82;
    controls.target.set(0, 1.05, -0.35);
    controls.update();

    /* Lights ------------------------------------------------------- */
    const hemiLight = new THREE.HemisphereLight(0xfff7e6, 0xd4a97d, 0.95);
    scene.add(hemiLight);

    const sunLight = new THREE.DirectionalLight(0xfff1d6, 1.35);
    sunLight.position.set(4.5, 8.5, 5.5);
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.set(2048, 2048);
    sunLight.shadow.camera.left = -6;
    sunLight.shadow.camera.right = 6;
    sunLight.shadow.camera.top = 6;
    sunLight.shadow.camera.bottom = -6;
    sunLight.shadow.bias = -0.0005;
    scene.add(sunLight);

    const lampLight = new THREE.PointLight(0xffbe6b, 0.4, 9.5, 1.6);
    lampLight.position.set(-1.35, 1.85, -2.55);
    scene.add(lampLight);

    /* Room Architecture -------------------------------------------- */
    const roomGroup = new THREE.Group();
    scene.add(roomGroup);

    const floorTex = makeWoodFloorTexture();
    const floorMat = new THREE.MeshStandardMaterial({
      map: floorTex,
      roughness: 0.72,
      metalness: 0.04,
    });
    const floorMesh = new THREE.Mesh(new THREE.BoxGeometry(8.8, 0.2, 7.2), floorMat);
    floorMesh.position.set(0, -0.1, 0);
    floorMesh.receiveShadow = true;
    roomGroup.add(floorMesh);

    const rugTex = makeRugTexture();
    const rugMat = new THREE.MeshStandardMaterial({
      map: rugTex,
      transparent: true,
      roughness: 0.92,
    });
    const rugMesh = new THREE.Mesh(new THREE.CylinderGeometry(2.15, 2.15, 0.025, 42), rugMat);
    rugMesh.position.set(-0.1, 0.015, 0.35);
    rugMesh.receiveShadow = true;
    roomGroup.add(rugMesh);

    const wallMat = new THREE.MeshStandardMaterial({ color: 0xfff5e4, roughness: 0.88 });
    const wainscotMat = new THREE.MeshStandardMaterial({ color: 0xdfba8e, roughness: 0.78 });
    const trimMat = new THREE.MeshStandardMaterial({ color: 0xc99663, roughness: 0.72 });

    // Back wall
    const backWall = new THREE.Mesh(new THREE.BoxGeometry(8.8, 4.1, 0.22), wallMat);
    backWall.position.set(0, 2.05, -3.55);
    backWall.receiveShadow = true;
    roomGroup.add(backWall);

    const backWainscot = new THREE.Mesh(new THREE.BoxGeometry(8.7, 1.05, 0.26), wainscotMat);
    backWainscot.position.set(0, 0.525, -3.52);
    backWainscot.receiveShadow = true;
    roomGroup.add(backWainscot);

    // Left wall
    const leftWall = new THREE.Mesh(new THREE.BoxGeometry(0.22, 4.1, 7.2), wallMat);
    leftWall.position.set(-4.35, 2.05, 0);
    leftWall.receiveShadow = true;
    roomGroup.add(leftWall);

    const leftWainscot = new THREE.Mesh(new THREE.BoxGeometry(0.26, 1.05, 7.1), wainscotMat);
    leftWainscot.position.set(-4.32, 0.525, 0);
    leftWainscot.receiveShadow = true;
    roomGroup.add(leftWainscot);

    // Right wall
    const rightWall = new THREE.Mesh(new THREE.BoxGeometry(0.22, 4.1, 7.2), wallMat);
    rightWall.position.set(4.35, 2.05, 0);
    rightWall.receiveShadow = true;
    roomGroup.add(rightWall);

    const rightWainscot = new THREE.Mesh(new THREE.BoxGeometry(0.26, 1.05, 7.1), wainscotMat);
    rightWainscot.position.set(4.32, 0.525, 0);
    rightWainscot.receiveShadow = true;
    roomGroup.add(rightWainscot);

    /* Sunny Sea-View Window on Back Wall --------------------------- */
    const daySkyTex = makeWindowSkyTexture(false);
    const nightSkyTex = makeWindowSkyTexture(true);
    const windowGlassMat = new THREE.MeshBasicMaterial({ map: daySkyTex });
    const windowGroup = new THREE.Group();
    windowGroup.position.set(0.35, 2.35, -3.41);
    const windowGlass = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 1.55), windowGlassMat);
    windowGroup.add(windowGlass);
    const frameH = new THREE.BoxGeometry(2.12, 0.12, 0.12);
    const frameV = new THREE.BoxGeometry(0.12, 1.72, 0.12);
    const topF = new THREE.Mesh(frameH, trimMat);
    topF.position.y = 0.82;
    const botF = new THREE.Mesh(new THREE.BoxGeometry(2.26, 0.14, 0.22), trimMat);
    botF.position.set(0, -0.82, 0.04);
    const leftF = new THREE.Mesh(frameV, trimMat);
    leftF.position.x = -1.0;
    const rightF = new THREE.Mesh(frameV, trimMat);
    rightF.position.x = 1.0;
    const crossV = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1.58, 0.08), trimMat);
    const crossH = new THREE.Mesh(new THREE.BoxGeometry(1.94, 0.06, 0.08), trimMat);
    windowGroup.add(topF, botF, leftF, rightF, crossV, crossH);
    roomGroup.add(windowGroup);

    /* Framed Portrait of Xiao Li (cat_portrait.jpg) ---------------- */
    const portraitLoader = new THREE.TextureLoader();
    const portraitTex = portraitLoader.load('/images/cat_portrait.jpg');
    portraitTex.colorSpace = THREE.SRGBColorSpace;
    const portraitGroup = new THREE.Group();
    portraitGroup.position.set(-2.3, 2.45, -3.41);
    const pFrame = new THREE.Mesh(
      new THREE.BoxGeometry(1.22, 1.22, 0.08),
      new THREE.MeshStandardMaterial({ color: 0xba7f49, roughness: 0.62 }),
    );
    const pArt = new THREE.Mesh(
      new THREE.PlaneGeometry(1.04, 1.04),
      new THREE.MeshStandardMaterial({ map: portraitTex, roughness: 0.45 }),
    );
    pArt.position.z = 0.045;
    portraitGroup.add(pFrame, pArt);
    roomGroup.add(portraitGroup);

    /* Clickable Stations Registry ---------------------------------- */
    const pickables: THREE.Object3D[] = [];
    const stationLookup = new Map<THREE.Object3D, RoomStation>();
    const registerStation = (root: THREE.Object3D, station: RoomStation): void => {
      root.traverse((child) => {
        const mesh = child as THREE.Mesh;
        if (mesh.isMesh) stationLookup.set(child, station);
      });
      pickables.push(root);
    };

    /* 1. Kid's Cozy Bed + Cat Cushion ('bed') ---------------------- */
    const bedGroup = new THREE.Group();
    bedGroup.position.set(-2.65, 0, -2.05);
    const woodMat = new THREE.MeshStandardMaterial({ color: 0xc58a53, roughness: 0.72 });
    const mattressMat = new THREE.MeshStandardMaterial({ color: 0xfffaf2, roughness: 0.9 });
    const quiltMat = new THREE.MeshStandardMaterial({ color: 0xffa88c, roughness: 0.88 });
    const pillowMat = new THREE.MeshStandardMaterial({ color: 0xffe49e, roughness: 0.86 });

    const bedFrame = new THREE.Mesh(new THREE.BoxGeometry(2.15, 0.34, 2.35), woodMat);
    bedFrame.position.y = 0.25;
    const headboard = new THREE.Mesh(new THREE.BoxGeometry(2.18, 1.15, 0.16), woodMat);
    headboard.position.set(0, 0.65, -1.12);
    const mattress = new THREE.Mesh(new THREE.BoxGeometry(1.98, 0.24, 2.18), mattressMat);
    mattress.position.y = 0.5;
    const quilt = new THREE.Mesh(new THREE.BoxGeometry(2.04, 0.26, 1.48), quiltMat);
    quilt.position.set(0, 0.53, 0.36);
    const pillow = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.18, 0.48), pillowMat);
    pillow.position.set(0, 0.68, -0.72);
    bedGroup.add(bedFrame, headboard, mattress, quilt, pillow);

    // Plush round cat cushion right next to the bed
    const cushionOuter = new THREE.Mesh(
      new THREE.TorusGeometry(0.46, 0.13, 14, 28),
      new THREE.MeshStandardMaterial({ color: 0xf6c58b, roughness: 0.9 }),
    );
    cushionOuter.rotation.x = Math.PI / 2;
    cushionOuter.position.set(1.25, 0.14, 0.68);
    const cushionInner = new THREE.Mesh(
      new THREE.CylinderGeometry(0.42, 0.44, 0.14, 24),
      new THREE.MeshStandardMaterial({ color: 0xfff3de, roughness: 0.92 }),
    );
    cushionInner.position.set(1.25, 0.08, 0.68);
    bedGroup.add(cushionOuter, cushionInner);
    enableShadows(bedGroup);
    roomGroup.add(bedGroup);
    registerStation(bedGroup, 'bed');

    /* 2. Cozy Floor Lamp ('lamp') ---------------------------------- */
    const lampGroup = new THREE.Group();
    lampGroup.position.set(-1.35, 0, -2.55);
    const lampBase = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, 0.08, 20), trimMat);
    lampBase.position.y = 0.04;
    const lampPole = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.04, 1.55, 12), trimMat);
    lampPole.position.y = 0.82;
    const lampShadeMat = new THREE.MeshStandardMaterial({
      color: 0xffe6b5,
      emissive: 0xffb347,
      emissiveIntensity: 0.18,
      roughness: 0.65,
    });
    const lampShade = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.34, 0.36, 22), lampShadeMat);
    lampShade.position.y = 1.66;
    lampGroup.add(lampBase, lampPole, lampShade);
    enableShadows(lampGroup);
    roomGroup.add(lampGroup);
    registerStation(lampGroup, 'lamp');

    /* 3. Study Desk ('desk') --------------------------------------- */
    const deskGroup = new THREE.Group();
    deskGroup.position.set(2.95, 0, 0.95);
    deskGroup.rotation.y = -Math.PI / 2;
    const deskTop = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.1, 0.95), woodMat);
    deskTop.position.y = 0.88;
    deskGroup.add(deskTop);
    [
      [-0.75, -0.38],
      [0.75, -0.38],
      [-0.75, 0.38],
      [0.75, 0.38],
    ].forEach(([lx, lz]) => {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.88, 0.1), trimMat);
      leg.position.set(lx, 0.44, lz);
      deskGroup.add(leg);
    });
    const openBookL = new THREE.Mesh(
      new THREE.BoxGeometry(0.32, 0.04, 0.42),
      new THREE.MeshStandardMaterial({ color: 0xfffdf8, roughness: 0.8 }),
    );
    openBookL.position.set(-0.18, 0.95, 0);
    openBookL.rotation.z = 0.08;
    const openBookR = new THREE.Mesh(
      new THREE.BoxGeometry(0.32, 0.04, 0.42),
      new THREE.MeshStandardMaterial({ color: 0xfffdf8, roughness: 0.8 }),
    );
    openBookR.position.set(0.18, 0.95, 0);
    openBookR.rotation.z = -0.08;
    const pencilCup = new THREE.Mesh(
      new THREE.CylinderGeometry(0.08, 0.07, 0.22, 14),
      new THREE.MeshStandardMaterial({ color: 0x6ec6ca, roughness: 0.5 }),
    );
    pencilCup.position.set(0.58, 1.04, -0.18);
    deskGroup.add(openBookL, openBookR, pencilCup);
    enableShadows(deskGroup);
    roomGroup.add(deskGroup);
    registerStation(deskGroup, 'desk');

    /* 4. Wardrobe & Mirror ('wardrobe') ---------------------------- */
    const wardrobeGroup = new THREE.Group();
    wardrobeGroup.position.set(-3.55, 0, 0.9);
    wardrobeGroup.rotation.y = Math.PI / 2;
    const mirrorStand = new THREE.Mesh(new THREE.BoxGeometry(0.95, 1.75, 0.14), woodMat);
    mirrorStand.position.y = 0.96;
    const mirrorGlass = new THREE.Mesh(
      new THREE.PlaneGeometry(0.76, 1.52),
      new THREE.MeshStandardMaterial({
        color: 0xdff5ff,
        metalness: 0.55,
        roughness: 0.16,
      }),
    );
    mirrorGlass.position.set(0, 0.96, 0.08);
    const mirrorFoot = new THREE.Mesh(new THREE.BoxGeometry(1.02, 0.12, 0.44), trimMat);
    mirrorFoot.position.y = 0.06;
    wardrobeGroup.add(mirrorStand, mirrorGlass, mirrorFoot);
    enableShadows(wardrobeGroup);
    roomGroup.add(wardrobeGroup);
    registerStation(wardrobeGroup, 'wardrobe');

    /* 5. Interactive Rolling Yarn Ball ('yarn') -------------------- */
    const yarnGroup = new THREE.Group();
    const yarnBall = new THREE.Mesh(
      new THREE.SphereGeometry(0.22, 20, 16),
      new THREE.MeshStandardMaterial({ color: 0xff708a, roughness: 0.85 }),
    );
    const yarnStripe1 = new THREE.Mesh(
      new THREE.TorusGeometry(0.22, 0.025, 8, 22),
      new THREE.MeshStandardMaterial({ color: 0xffb3c1, roughness: 0.85 }),
    );
    const yarnStripe2 = yarnStripe1.clone();
    yarnStripe2.rotation.x = Math.PI / 2.2;
    yarnStripe2.rotation.y = 0.6;
    yarnGroup.add(yarnBall, yarnStripe1, yarnStripe2);
    yarnGroup.position.set(0.85, 0.22, 1.45);
    enableShadows(yarnGroup);
    scene.add(yarnGroup);
    registerStation(yarnGroup, 'yarn');

    const yarnPos = yarnGroup.position;
    const yarnVel = new THREE.Vector3();

    /* 6. Animated Feather Wand (appears when playing!) ------------- */
    const wandGroup = new THREE.Group();
    const wandStick = new THREE.Mesh(
      new THREE.CylinderGeometry(0.015, 0.024, 1.25, 10),
      new THREE.MeshStandardMaterial({ color: 0xf4c452, roughness: 0.5 }),
    );
    wandStick.position.y = 0.62;
    const feather1 = new THREE.Mesh(
      new THREE.ConeGeometry(0.11, 0.34, 10),
      new THREE.MeshStandardMaterial({ color: 0xff78a8, roughness: 0.7 }),
    );
    feather1.position.set(0.18, 1.18, 0);
    feather1.rotation.z = -2.2;
    const feather2 = new THREE.Mesh(
      new THREE.ConeGeometry(0.09, 0.28, 10),
      new THREE.MeshStandardMaterial({ color: 0x57d6c8, roughness: 0.7 }),
    );
    feather2.position.set(0.12, 1.1, 0.08);
    feather2.rotation.z = -2.4;
    wandGroup.add(wandStick, feather1, feather2);
    wandGroup.visible = false;
    scene.add(wandGroup);

    /* Particles ---------------------------------------------------- */
    const heartTex = makeEmojiSpriteTexture('💖');
    const starTex = makeEmojiSpriteTexture('✨');
    const zzzTex = makeEmojiSpriteTexture('💤');
    const particles: RoomParticle[] = [];

    const spawnBurst = (
      kind: 'heart' | 'star' | 'zzz',
      origin: THREE.Vector3,
      count = 8,
    ): void => {
      const map = kind === 'heart' ? heartTex : kind === 'star' ? starTex : zzzTex;
      for (let i = 0; i < count; i += 1) {
        const mat = new THREE.SpriteMaterial({
          map,
          transparent: true,
          depthWrite: false,
          opacity: 0,
        });
        const sprite = new THREE.Sprite(mat);
        const angle = (Math.PI * 2 * i) / count + Math.random() * 0.5;
        const r = kind === 'zzz' ? 0.12 : 0.15 + Math.random() * 0.4;
        sprite.position.set(
          origin.x + Math.cos(angle) * r,
          origin.y + Math.random() * 0.25,
          origin.z + Math.sin(angle) * r,
        );
        const initialScale = kind === 'zzz' ? 0.28 : 0.2 + Math.random() * 0.14;
        sprite.scale.setScalar(initialScale);
        scene.add(sprite);
        particles.push({
          sprite,
          velocity: new THREE.Vector3(
            Math.cos(angle) * (kind === 'zzz' ? 0.08 : 0.28),
            kind === 'zzz' ? 0.55 : 0.75 + Math.random() * 0.45,
            Math.sin(angle) * (kind === 'zzz' ? 0.06 : 0.28),
          ),
          age: 0,
          life: kind === 'zzz' ? 1.8 : 1.2 + Math.random() * 0.5,
          spin: kind === 'zzz' ? 0 : (Math.random() - 0.5) * 1.4,
          initialScale,
        });
      }
    };

    /* Live character & room state ---------------------------------- */
    let catRig: CatRig | null = null;
    let kidRig: KidRig | null = null;
    const accessoryNodes: Partial<Record<'acc_scarf' | 'acc_bow' | 'acc_hat', THREE.Object3D>> = {};
    let currentAccessory: AccessoryId = petRef.current.activeAccessory;

    const kidPos = new THREE.Vector3(0.55, 0, 0.3);
    const catPos = new THREE.Vector3(-0.65, 0, 0.45);
    let kidHeading = -0.25;
    let catHeading = 0.25;
    let kidTarget: THREE.Vector3 | null = null;
    let catTarget: THREE.Vector3 | null = null;

    let isNightMode = false;
    let nightBlend = 0;
    let isNapMode = false;
    let napZzzCooldown = 0;

    let activePlay: 'none' | 'pet' | 'yarn' | 'feather' | 'feed' | 'cattree' = 'none';
    let playTimer = 0;

    const applyAccessory = (acc: AccessoryId): void => {
      currentAccessory = acc;
      (['acc_scarf', 'acc_bow', 'acc_hat'] as const).forEach((key) => {
        const node = accessoryNodes[key];
        if (node) node.visible = key === acc;
      });
    };

    controllerRef.current = {
      setAccessory: applyAccessory,
      setCozyNight: (night) => {
        isNightMode = night;
        windowGlassMat.map = night ? nightSkyTex : daySkyTex;
        windowGlassMat.needsUpdate = true;
      },
      playPet: () => {
        isNapMode = false;
        activePlay = 'pet';
        playTimer = 1.6;
        spawnBurst('heart', new THREE.Vector3(catPos.x, 1.35, catPos.z), 10);
      },
      playYarn: () => {
        isNapMode = false;
        activePlay = 'yarn';
        playTimer = 3.2;
        const dir = new THREE.Vector3(
          (Math.random() - 0.5) * 2.2,
          0,
          (Math.random() - 0.5) * 2.0,
        );
        if (dir.lengthSq() < 0.4) dir.set(1.5, 0, 0.8);
        yarnVel.copy(dir.normalize().multiplyScalar(3.4));
        spawnBurst('star', new THREE.Vector3(yarnPos.x, 0.5, yarnPos.z), 7);
      },
      playFeather: () => {
        isNapMode = false;
        activePlay = 'feather';
        playTimer = 2.8;
        catTarget = new THREE.Vector3(kidPos.x - 0.85, 0, kidPos.z + 0.3);
        spawnBurst('star', new THREE.Vector3(catPos.x, 1.4, catPos.z), 8);
      },
      playFeed: () => {
        isNapMode = false;
        activePlay = 'feed';
        playTimer = 2.4;
        catTarget = new THREE.Vector3(-0.95, 0, 1.25);
        spawnBurst('heart', new THREE.Vector3(-0.95, 0.9, 1.65), 8);
      },
      playCatTree: () => {
        isNapMode = false;
        activePlay = 'cattree';
        playTimer = 2.4;
        catTarget = new THREE.Vector3(2.35, 0, -1.65);
        spawnBurst('star', new THREE.Vector3(3.05, 1.6, -2.05), 9);
      },
      toggleNap: () => {
        isNapMode = !isNapMode;
        activePlay = 'none';
        if (isNapMode) {
          kidTarget = new THREE.Vector3(-1.3, 0, -1.1);
          catTarget = new THREE.Vector3(-1.4, 0, -1.35);
          napZzzCooldown = 0.4;
        } else {
          kidTarget = new THREE.Vector3(0.55, 0, 0.35);
          catTarget = new THREE.Vector3(-0.6, 0, 0.5);
        }
        return isNapMode;
      },
    };

    /* Load 3D Assets (Cat, Kid, Bowl, Cat Tree) -------------------- */
    const loader = new GLTFLoader();
    let loaded = 0;
    const total = 4;
    const loadSafe = async (url: string): Promise<GLTF | null> => {
      try {
        const gltf = await loader.loadAsync(url);
        loaded += 1;
        if (!disposed) setLoadingPct(Math.round((loaded / total) * 100));
        return gltf;
      } catch {
        loaded += 1;
        if (!disposed) setLoadingPct(Math.round((loaded / total) * 100));
        return null;
      }
    };

    const loadAssets = async () => {
      let catUrl = '/models/tabby_cat.glb';
      let isCustomCat = false;
      try {
        const response = await fetch('/api/admin/custom-cat-model');
        if (response.ok) {
          const status = (await response.json()) as { exists?: boolean };
          if (status.exists) {
            catUrl = `/api/custom-model/tabby_cat.glb?v=${Date.now()}`;
            isCustomCat = true;
          }
        }
      } catch {
        // Fallback to built-in model
      }

      const [catGltf, kidGltf, bowlGltf, treeGltf] = await Promise.all([
        loadSafe(catUrl),
        loadSafe('/models/kid_avatar.glb'),
        loadSafe('/models/decor_bowl.glb'),
        loadSafe('/models/decor_cat_tree.glb'),
      ]);
      if (disposed) return;

      if (catGltf) {
        const cat = catGltf.scene;
        if (isCustomCat) {
          cat.updateMatrixWorld(true);
          const box = new THREE.Box3().setFromObject(cat);
          const bSize = box.getSize(new THREE.Vector3());
          const fit = bSize.y > 1e-4 ? 1.18 / bSize.y : 1;
          const center = box.getCenter(new THREE.Vector3());
          cat.scale.setScalar(fit);
          cat.position.set(-center.x * fit, -box.min.y * fit, -center.z * fit);
        } else {
          cat.scale.setScalar(0.95);
        }
        enableShadows(cat);
        enhanceModelMaterials(cat, 'cat');
        const wrapper = new THREE.Group();
        wrapper.position.copy(catPos);
        wrapper.rotation.y = catHeading;
        wrapper.add(cat);
        scene.add(wrapper);
        scene.updateMatrixWorld(true);

        accessoryNodes.acc_scarf = cat.getObjectByName('acc_scarf') ?? undefined;
        accessoryNodes.acc_bow = cat.getObjectByName('acc_bow') ?? undefined;
        accessoryNodes.acc_hat = cat.getObjectByName('acc_hat') ?? undefined;

        const bodyPivot = cat.getObjectByName('cat_body')
          ? createPivot(cat.getObjectByName('cat_body')!, 'center')
          : null;
        catRig = {
          root: wrapper,
          body: bodyPivot,
          bodyBaseY: bodyPivot ? bodyPivot.position.y : 0,
          head: cat.getObjectByName('cat_head')
            ? createPivot(cat.getObjectByName('cat_head')!, 'center')
            : null,
          tail: cat.getObjectByName('cat_tail')
            ? createPivot(cat.getObjectByName('cat_tail')!, 'tail')
            : null,
          earL: cat.getObjectByName('ear_l')
            ? createPivot(cat.getObjectByName('ear_l')!, 'center')
            : null,
          earR: cat.getObjectByName('ear_r')
            ? createPivot(cat.getObjectByName('ear_r')!, 'center')
            : null,
        };
        applyAccessory(currentAccessory);
        registerStation(wrapper, 'cat');
      }

      if (kidGltf) {
        const kid = kidGltf.scene;
        kid.scale.setScalar(0.96);
        enableShadows(kid);
        enhanceModelMaterials(kid, 'kid');
        const wrapper = new THREE.Group();
        wrapper.position.copy(kidPos);
        wrapper.rotation.y = kidHeading;
        wrapper.add(kid);
        scene.add(wrapper);
        scene.updateMatrixWorld(true);

        kidRig = {
          root: wrapper,
          head: kid.getObjectByName('kid_head')
            ? createPivot(kid.getObjectByName('kid_head')!, 'center')
            : null,
          armL: kid.getObjectByName('kid_arm_l')
            ? createPivot(kid.getObjectByName('kid_arm_l')!, 'top')
            : null,
          armR: kid.getObjectByName('kid_arm_r')
            ? createPivot(kid.getObjectByName('kid_arm_r')!, 'top')
            : null,
          legL: kid.getObjectByName('kid_leg_l')
            ? createPivot(kid.getObjectByName('kid_leg_l')!, 'top')
            : null,
          legR: kid.getObjectByName('kid_leg_r')
            ? createPivot(kid.getObjectByName('kid_leg_r')!, 'top')
            : null,
        };
      }

      // Feeding bowl corner ('bowl')
      const bowlWrapper = new THREE.Group();
      bowlWrapper.position.set(-0.95, 0, 1.8);
      const matMesh = new THREE.Mesh(
        new THREE.BoxGeometry(0.9, 0.02, 0.56),
        new THREE.MeshStandardMaterial({ color: 0xa7d9cc, roughness: 0.9 }),
      );
      matMesh.position.y = 0.01;
      bowlWrapper.add(matMesh);
      if (bowlGltf) {
        const b = bowlGltf.scene;
        b.scale.setScalar(1.05);
        enableShadows(b);
        enhanceModelMaterials(b, 'decor');
        bowlWrapper.add(b);
      } else {
        const fallbackBowl = new THREE.Mesh(
          new THREE.CylinderGeometry(0.24, 0.28, 0.14, 18),
          new THREE.MeshStandardMaterial({ color: 0xff8a65, roughness: 0.4 }),
        );
        fallbackBowl.position.y = 0.08;
        bowlWrapper.add(fallbackBowl);
      }
      roomGroup.add(bowlWrapper);
      registerStation(bowlWrapper, 'bowl');

      // Cat tree corner ('cattree')
      if (treeGltf) {
        const ct = treeGltf.scene;
        ct.position.set(3.15, 0, -2.15);
        ct.rotation.y = -0.5;
        ct.scale.setScalar(1.08);
        enableShadows(ct);
        enhanceModelMaterials(ct, 'decor');
        roomGroup.add(ct);
        registerStation(ct, 'cattree');
      }

      setLoadingDone(true);
    };

    void loadAssets();

    /* Raycast clicks (stations + click-to-walk floor) -------------- */
    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    const pointerDown = { x: 0, y: 0 };

    const onPointerDown = (event: PointerEvent) => {
      pointerDown.x = event.clientX;
      pointerDown.y = event.clientY;
    };

    const onPointerUp = (event: PointerEvent) => {
      if (Math.hypot(event.clientX - pointerDown.x, event.clientY - pointerDown.y) > 8) return;
      const rect = renderer.domElement.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      pointerNdc.set(
        ((event.clientX - rect.left) / rect.width) * 2 - 1,
        -((event.clientY - rect.top) / rect.height) * 2 + 1,
      );
      raycaster.setFromCamera(pointerNdc, camera);

      const stationHits = raycaster.intersectObjects(pickables, true);
      if (stationHits.length > 0) {
        const hitStation = stationLookup.get(stationHits[0].object);
        if (hitStation) {
          triggerStationRef.current(hitStation);
          return;
        }
      }

      const floorHits = raycaster.intersectObjects([floorMesh, rugMesh], false);
      if (floorHits.length > 0) {
        const pt = floorHits[0].point;
        const clampedX = THREE.MathUtils.clamp(pt.x, -2.8, 2.2);
        const clampedZ = THREE.MathUtils.clamp(pt.z, -2.0, 2.55);
        isNapMode = false;
        setNapping(false);
        kidTarget = new THREE.Vector3(clampedX, 0, clampedZ);
      }
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);

    /* Resize ------------------------------------------------------- */
    const resizeObserver = new ResizeObserver(() => {
      size = getSize();
      camera.aspect = size.width / size.height;
      camera.updateProjectionMatrix();
      renderer.setSize(size.width, size.height, false);
    });
    resizeObserver.observe(mount);

    /* Animation Loop ----------------------------------------------- */
    const clock = new THREE.Clock();
    const projVec = new THREE.Vector3();
    let elapsed = 0;
    let kidWalkCycle = 0;
    let catWalkCycle = 0;

    const dayBg = new THREE.Color('#faebd7');
    const nightBg = new THREE.Color('#232946');
    const dayHemi = new THREE.Color('#fff7e6');
    const nightHemi = new THREE.Color('#5a6799');

    const animate = () => {
      raf = window.requestAnimationFrame(animate);
      const dt = Math.min(clock.getDelta(), 0.05);
      if (disposed) return;
      elapsed += dt;

      controls.update();

      // Smooth Day / Cozy Night Lighting
      const targetNight = isNightMode ? 1 : 0;
      nightBlend += (targetNight - nightBlend) * Math.min(1, dt * 4);
      (scene.background as THREE.Color).lerpColors(dayBg, nightBg, nightBlend);
      hemiLight.color.lerpColors(dayHemi, nightHemi, nightBlend);
      hemiLight.intensity = THREE.MathUtils.lerp(0.95, 0.36, nightBlend);
      sunLight.intensity = THREE.MathUtils.lerp(1.35, 0.25, nightBlend);
      lampLight.intensity = THREE.MathUtils.lerp(0.4, 3.6, nightBlend);
      lampShadeMat.emissiveIntensity = THREE.MathUtils.lerp(0.18, 1.35, nightBlend);

      // Yarn Ball Physics
      if (yarnVel.lengthSq() > 0.0004) {
        yarnPos.x += yarnVel.x * dt;
        yarnPos.z += yarnVel.z * dt;
        if (yarnPos.x < -2.6 || yarnPos.x > 2.2) {
          yarnPos.x = THREE.MathUtils.clamp(yarnPos.x, -2.6, 2.2);
          yarnVel.x *= -0.75;
        }
        if (yarnPos.z < -2.2 || yarnPos.z > 2.65) {
          yarnPos.z = THREE.MathUtils.clamp(yarnPos.z, -2.2, 2.65);
          yarnVel.z *= -0.75;
        }
        yarnGroup.rotation.z -= yarnVel.x * dt * 4.5;
        yarnGroup.rotation.x += yarnVel.z * dt * 4.5;
        yarnVel.multiplyScalar(Math.pow(0.28, dt));
      }

      // Active play timer & feather wand animation
      if (playTimer > 0) {
        playTimer = Math.max(0, playTimer - dt);
        if (activePlay === 'yarn') {
          catTarget = new THREE.Vector3(yarnPos.x, 0, yarnPos.z);
        }
        if (activePlay === 'feather') {
          wandGroup.visible = true;
          wandGroup.position.set(
            kidPos.x - 0.32,
            0.78,
            kidPos.z + 0.12,
          );
          wandGroup.rotation.set(
            0.55 + Math.sin(elapsed * 7.5) * 0.28,
            kidHeading + 0.3,
            Math.cos(elapsed * 5.2) * 0.35,
          );
        } else {
          wandGroup.visible = false;
        }
        if (playTimer === 0) {
          activePlay = 'none';
          wandGroup.visible = false;
        }
      }

      // Kid walking
      let kidMoving = false;
      if (kidTarget) {
        const dx = kidTarget.x - kidPos.x;
        const dz = kidTarget.z - kidPos.z;
        const dist = Math.hypot(dx, dz);
        if (dist > 0.12) {
          kidMoving = true;
          const step = Math.min(dist, 2.3 * dt);
          kidPos.x += (dx / dist) * step;
          kidPos.z += (dz / dist) * step;
          const desired = Math.atan2(dx, dz);
          kidHeading += wrapAngle(desired - kidHeading) * Math.min(1, dt * 8);
          kidWalkCycle += dt * 9;
        } else {
          kidTarget = null;
        }
      }
      if (kidRig) {
        const bob = kidMoving ? Math.abs(Math.sin(kidWalkCycle)) * 0.05 : Math.sin(elapsed * 1.8) * 0.01;
        kidRig.root.position.set(kidPos.x, bob, kidPos.z);
        kidRig.root.rotation.y = kidHeading;
        const swing = kidMoving ? Math.sin(kidWalkCycle) * 0.45 : 0;
        if (kidRig.legL) kidRig.legL.rotation.x = swing;
        if (kidRig.legR) kidRig.legR.rotation.x = -swing;
        if (kidRig.armL) kidRig.armL.rotation.x = -swing * 0.65;
        if (kidRig.armR) {
          kidRig.armR.rotation.x =
            activePlay === 'feather' ? -0.95 + Math.sin(elapsed * 7.5) * 0.35 : swing * 0.65;
        }
        if (kidRig.head) {
          kidRig.head.rotation.y = Math.sin(elapsed * 0.8) * 0.1;
          kidRig.head.rotation.x = isNapMode ? 0.16 : 0;
        }
      }

      // Cat settles cleanly BESIDE the Kid facing forward when idle (no hopping when stopped).
      if (!catTarget && !isNapMode && activePlay === 'none') {
        const besideX = THREE.MathUtils.clamp(kidPos.x - 1.08, -2.8, 2.2);
        const besideZ = THREE.MathUtils.clamp(kidPos.z + 0.05, -2.0, 2.55);
        if (Math.hypot(besideX - catPos.x, besideZ - catPos.z) > 0.45) {
          catTarget = new THREE.Vector3(besideX, 0, besideZ);
        }
      }

      let catMoving = false;
      if (catTarget) {
        const dx = catTarget.x - catPos.x;
        const dz = catTarget.z - catPos.z;
        const dist = Math.hypot(dx, dz);
        const stopRadius = activePlay === 'yarn' ? 0.42 : 0.14;
        if (dist > stopRadius) {
          catMoving = true;
          const speed = activePlay === 'yarn' ? 3.2 : 2.35;
          const step = Math.min(dist, speed * dt);
          catPos.x += (dx / dist) * step;
          catPos.z += (dz / dist) * step;
          const desired = Math.atan2(dx, dz);
          catHeading += wrapAngle(desired - catHeading) * Math.min(1, dt * 9);
          catWalkCycle += dt * 10;
        } else if (activePlay !== 'yarn') {
          catTarget = null;
        }
      } else if (!isNapMode && activePlay === 'none') {
        catHeading += wrapAngle(kidHeading - catHeading) * Math.min(1, dt * 6);
      }

      // Nap Zzz bubbles
      if (isNapMode && !catMoving) {
        napZzzCooldown -= dt;
        if (napZzzCooldown <= 0) {
          napZzzCooldown = 1.6;
          spawnBurst('zzz', new THREE.Vector3(catPos.x, 1.25, catPos.z), 1);
        }
      }

      if (catRig) {
        let hop = catMoving ? Math.abs(Math.sin(catWalkCycle)) * 0.08 : 0;
        let spin = 0;
        if (activePlay === 'pet') {
          hop += Math.abs(Math.sin(elapsed * 8)) * 0.18;
        } else if (activePlay === 'feather' || activePlay === 'cattree') {
          hop += Math.abs(Math.sin(elapsed * 6.5)) * 0.32;
          spin = Math.sin(elapsed * 5) * 0.25;
        } else if (activePlay === 'feed') {
          hop = 0;
        }
        catRig.root.position.set(catPos.x, hop, catPos.z);
        catRig.root.rotation.y = catHeading + spin;
        if (catRig.body) {
          const breathe = isNapMode ? Math.sin(elapsed * 1.4) * 0.035 : Math.sin(elapsed * 2.2) * 0.022;
          catRig.body.scale.set(1 + breathe, 1 - breathe * 0.5, 1 + breathe);
          catRig.body.position.y = catRig.bodyBaseY + (isNapMode ? -0.05 : 0);
        }
        if (catRig.head) {
          const nod = activePlay === 'feed' ? 0.32 + Math.sin(elapsed * 11) * 0.14 : isNapMode ? 0.22 : 0;
          catRig.head.rotation.set(
            nod + Math.sin(elapsed * 1.2) * 0.04,
            Math.sin(elapsed * 0.7) * 0.12,
            Math.sin(elapsed * 0.9) * 0.05,
          );
        }
        if (catRig.tail) {
          const wagSpeed = activePlay !== 'none' ? 7.5 : 1.8;
          catRig.tail.rotation.y = Math.sin(elapsed * wagSpeed) * 0.35;
        }
        const twitch = Math.pow(Math.max(0, Math.sin(elapsed * 0.75)), 14) * 0.28;
        if (catRig.earL) catRig.earL.rotation.z = 0.04 + twitch;
        if (catRig.earR) catRig.earR.rotation.z = -0.04 - twitch;
      }

      // Particles
      for (let i = particles.length - 1; i >= 0; i -= 1) {
        const p = particles[i];
        p.age += dt;
        const t = p.age / p.life;
        if (t >= 1) {
          scene.remove(p.sprite);
          p.sprite.material.dispose();
          particles.splice(i, 1);
          continue;
        }
        p.sprite.position.addScaledVector(p.velocity, dt);
        p.sprite.material.rotation += p.spin * dt;
        p.sprite.material.opacity = Math.sin(Math.min(1, t) * Math.PI);
        p.sprite.scale.setScalar(p.initialScale * (0.8 + t * 0.45));
      }

      // Project floating hotspot pins
      ROOM_HOTSPOTS.forEach((spot) => {
        const el = hotspotRefs.current[spot.id];
        if (!el) return;
        if (spot.id === 'yarn') {
          projVec.set(yarnPos.x, 0.58, yarnPos.z);
        } else {
          projVec.set(...spot.anchor);
        }
        projVec.project(camera);
        if (projVec.z > -1 && projVec.z < 1 && Math.abs(projVec.x) < 1.05 && Math.abs(projVec.y) < 1.05) {
          const x = (projVec.x * 0.5 + 0.5) * size.width;
          const y = (-projVec.y * 0.5 + 0.5) * size.height;
          el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -100%)`;
          el.style.opacity = '1';
          el.style.pointerEvents = 'auto';
        } else {
          el.style.opacity = '0';
          el.style.pointerEvents = 'none';
        }
      });

      renderer.render(scene, camera);
    };

    animate();

    return () => {
      disposed = true;
      window.cancelAnimationFrame(raf);
      resizeObserver.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      controls.dispose();
      storybookEnv.dispose();
      floorTex.dispose();
      rugTex.dispose();
      daySkyTex.dispose();
      nightSkyTex.dispose();
      portraitTex.dispose();
      heartTex.dispose();
      starTex.dispose();
      zzzTex.dispose();
      particles.forEach((p) => {
        scene.remove(p.sprite);
        p.sprite.material.dispose();
      });
      renderer.dispose();
      if (renderer.domElement.parentNode === mount) {
        mount.removeChild(renderer.domElement);
      }
      controllerRef.current = null;
    };
  }, []);

  return (
    <div className="cr-root">
      <div className="cr-canvas-mount" ref={mountRef} />

      <div className="cr-hotspot-layer">
        {ROOM_HOTSPOTS.map((spot) => (
          <button
            key={spot.id}
            type="button"
            className="cr-hotspot-pin"
            ref={(el) => {
              hotspotRefs.current[spot.id] = el;
            }}
            onClick={() => void handleStation(spot.id)}
          >
            <span aria-hidden="true">{spot.emoji}</span>
            <span>{spot.label}</span>
          </button>
        ))}
      </div>

      <header className="cr-topbar">
        <button type="button" className="cr-back-btn" onClick={onClose}>
          <ArrowLeft size={18} strokeWidth={2.6} />
          <span>回到呼噜岛</span>
        </button>

        <div className="cr-room-badge">
          <span className="cr-room-title">🏡 {pet.catName || '小狸'}与我的温馨小屋</span>
          <div className="cr-stat-pills">
            <span className="cr-stat-pill">🐟 饱食 {Math.round(pet.hunger)}</span>
            <span className="cr-stat-pill">😊 心情 {Math.round(pet.mood)}</span>
            <span className="cr-stat-pill">💞 亲密 {pet.intimacy}</span>
          </div>
        </div>

        <div className="cr-top-right">
          <button
            type="button"
            className={`cr-mode-btn ${cozyNight ? 'night' : ''}`}
            onClick={() => void handleStation('lamp')}
          >
            {cozyNight ? <Moon size={16} /> : <Sun size={16} />}
            <span>{cozyNight ? '暖灯晚安' : '阳光白天'}</span>
          </button>
        </div>
      </header>

      {speech && (
        <div className="cr-speech-toast" role="status">
          <span aria-hidden="true">🐱</span>
          <span>{speech}</span>
        </div>
      )}

      {wardrobeOpen && (
        <aside className="cr-wardrobe-card" aria-label="穿衣镜换装">
          <div className="cr-wardrobe-head">
            <span>🎀 小狸穿衣镜</span>
            <button
              type="button"
              className="cr-wardrobe-close"
              onClick={() => setWardrobeOpen(false)}
              aria-label="关闭换装"
            >
              ×
            </button>
          </div>
          <div className="cr-wardrobe-list">
            {ACCESSORIES.map((acc) => {
              const owned = acc.id === 'none' || pet.ownedAccessories.includes(acc.id);
              const active = pet.activeAccessory === acc.id;
              return (
                <button
                  key={acc.id}
                  type="button"
                  className={`cr-acc-btn ${active ? 'active' : ''} ${owned ? '' : 'locked'}`}
                  onClick={() => {
                    if (!owned) {
                      showSpeech(`还没买${acc.name}呢，去小狸商店逛逛吧！`);
                      onOpenShop();
                      return;
                    }
                    void onEquipAccessory(acc.id);
                    showSpeech(
                      acc.id === 'none'
                        ? '小狸摘下配饰，露出软软的白胸毛啦～'
                        : `小狸戴上${acc.name}啦，转个圈照镜子！`,
                    );
                  }}
                >
                  <span style={{ fontSize: 22 }} aria-hidden="true">
                    {acc.emoji}
                  </span>
                  <span>{acc.name}</span>
                  <span style={{ fontSize: 11, opacity: 0.72 }}>
                    {active ? '佩戴中' : owned ? '点击换上' : '商店解锁'}
                  </span>
                </button>
              );
            })}
          </div>
        </aside>
      )}

      <div className="cr-tip-hint">
        💡 点击地板自由散步 · 拖动旋转房间视角 · 点击小狸或家具互动
      </div>

      <footer className="cr-dock">
        <button
          type="button"
          className="cr-action-btn"
          disabled={busy}
          onClick={() => void handleStation('cat')}
        >
          🤚 摸摸抱抱
        </button>
        <button
          type="button"
          className="cr-action-btn"
          disabled={busy}
          onClick={() => void handleFeather()}
        >
          🪶 逗猫棒
        </button>
        <button
          type="button"
          className="cr-action-btn"
          disabled={busy}
          onClick={() => void handleStation('yarn')}
        >
          🧶 滚毛线球
        </button>
        <button
          type="button"
          className="cr-action-btn"
          disabled={busy}
          onClick={() => void handleStation('bowl')}
        >
          🍤 喂零食 ({snackCount})
        </button>
        <button
          type="button"
          className={`cr-action-btn ${napping ? 'active' : ''}`}
          onClick={() => void handleStation('bed')}
        >
          {napping ? '☀️ 睡醒起床' : '🛏️ 一起午睡'}
        </button>
        <button
          type="button"
          className={`cr-action-btn ${wardrobeOpen ? 'active' : ''}`}
          onClick={() => void handleStation('wardrobe')}
        >
          🎀 换装镜
        </button>
        <button type="button" className="cr-action-btn primary" onClick={onOpenShop}>
          <ShoppingBag size={16} />
          <span>小狸商店</span>
        </button>
      </footer>

      {!loadingDone && (
        <div className="cr-loading">
          <div className="cr-loading-card">
            <div className="cr-loading-emoji" aria-hidden="true">
              🏡
            </div>
            <strong>正在推开温馨小屋的木门…</strong>
            <div className="cr-loading-bar">
              <div className="cr-loading-fill" style={{ width: `${loadingPct}%` }} />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default CozyRoomScene;
