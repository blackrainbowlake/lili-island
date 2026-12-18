import * as THREE from 'three';

export interface IslandVillageHandle {
  group: THREE.Group;
  shopCottage: THREE.Group;
  libraryCottage: THREE.Group;
  windmillGroup: THREE.Group;
  update: (elapsed: number, dt: number) => void;
  dispose: () => void;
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

function makeAwningTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const stripes = 8;
  const w = canvas.width / stripes;
  for (let i = 0; i < stripes; i += 1) {
    ctx.fillStyle = i % 2 === 0 ? '#ff7c6e' : '#fff8ee';
    ctx.fillRect(i * w, 0, w, canvas.height);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeSignTexture(title: string, sub: string, accent = '#b47d43'): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#fbf0d9';
  ctx.fillRect(0, 0, 256, 128);
  ctx.strokeStyle = accent;
  ctx.lineWidth = 10;
  ctx.strokeRect(5, 5, 246, 118);
  ctx.fillStyle = '#53351a';
  ctx.font = 'bold 30px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(title, 128, 56);
  ctx.fillStyle = '#8b6238';
  ctx.font = 'bold 20px sans-serif';
  ctx.fillText(sub, 128, 94);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makePlazaTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 512, 512);

  ctx.fillStyle = '#e7d7bc';
  ctx.beginPath();
  ctx.arc(256, 256, 246, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#f3e7d1';
  ctx.beginPath();
  ctx.arc(256, 256, 226, 0, Math.PI * 2);
  ctx.fill();

  const ringRadii = [76, 126, 176, 224];
  ringRadii.forEach((r, idx) => {
    ctx.strokeStyle = 'rgba(156, 126, 88, 0.34)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(256, 256, r, 0, Math.PI * 2);
    ctx.stroke();

    const stones = 12 + idx * 8;
    for (let s = 0; s < stones; s += 1) {
      const a = (Math.PI * 2 * s) / stones + idx * 0.2;
      ctx.beginPath();
      ctx.moveTo(256 + Math.cos(a) * (r - 22), 256 + Math.sin(a) * (r - 22));
      ctx.lineTo(256 + Math.cos(a) * r, 256 + Math.sin(a) * r);
      ctx.stroke();
    }
  });

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Large Open-World Storybook Village Layout (~2.7x larger area, ~36m x 34m island):
 * - Rolling scenic hills (West Windmill Hill, East Overlook Knoll, SW Coastal Mound)
 * - Animated rotating windmill towering over the NW ridge
 * - Spacious Central Cobblestone Plaza (0, 2.2) with bubbling fountain, benches & fingerpost
 * - Long organic cobblestone avenues connecting all districts & coastlines
 * - Clickable village cottages (Pet Market Shop & Storybook Study House)
 * - 4 generous reserved expansion districts (预留街区 A/B/C/D) for future rooms & games
 */
export function createIslandVillage(): IslandVillageHandle {
  const group = new THREE.Group();
  group.name = 'island_storybook_village';

  const texturesToDispose: THREE.Texture[] = [];

  const grassHillMat = new THREE.MeshStandardMaterial({ color: 0x7bc257, roughness: 0.92 });
  const grassHillTopMat = new THREE.MeshStandardMaterial({ color: 0x8ad064, roughness: 0.9 });
  const stoneMat = new THREE.MeshStandardMaterial({ color: 0xe8dcc6, roughness: 0.88 });
  const stoneTrimMat = new THREE.MeshStandardMaterial({ color: 0xd5c4a8, roughness: 0.85 });
  const woodMat = new THREE.MeshStandardMaterial({ color: 0xc28a52, roughness: 0.78 });
  const darkWoodMat = new THREE.MeshStandardMaterial({ color: 0x8c5b32, roughness: 0.82 });
  const creamWallMat = new THREE.MeshStandardMaterial({ color: 0xfff5e2, roughness: 0.86 });
  const warmGlowMat = new THREE.MeshStandardMaterial({
    color: 0xffe9a6,
    emissive: 0xffc864,
    emissiveIntensity: 0.85,
    roughness: 0.35,
  });

  /* ---------------------------------------------------------------- */
  /* 1. Rolling Scenic Hills (Grand Scale for 36m x 34m Island)       */
  /* ---------------------------------------------------------------- */
  // West Windmill Hill (-10.4, 0.72, -6.6)
  const westHill = new THREE.Group();
  westHill.position.set(-10.4, 0.72, -6.6);
  const wHillBase = new THREE.Mesh(
    new THREE.SphereGeometry(3.6, 26, 16, 0, Math.PI * 2, 0, Math.PI * 0.5),
    grassHillMat,
  );
  wHillBase.scale.set(1.22, 0.56, 1.08);
  const wHillShoulder = new THREE.Mesh(
    new THREE.SphereGeometry(2.3, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.5),
    grassHillTopMat,
  );
  wHillShoulder.position.set(-1.9, 0, 1.8);
  wHillShoulder.scale.set(1.0, 0.44, 1.0);
  const wHillTop = new THREE.Mesh(
    new THREE.CylinderGeometry(1.75, 2.35, 0.28, 22),
    grassHillTopMat,
  );
  wHillTop.position.y = 1.78;
  westHill.add(wHillBase, wHillShoulder, wHillTop);
  enableShadows(westHill);
  group.add(westHill);

  // East Scenic Overlook Knoll (9.8, 0.72, -7.8)
  const eastHill = new THREE.Group();
  eastHill.position.set(9.8, 0.72, -7.8);
  const eHillBase = new THREE.Mesh(
    new THREE.SphereGeometry(3.4, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.5),
    grassHillMat,
  );
  eHillBase.scale.set(1.2, 0.5, 1.02);
  const eHillSub = new THREE.Mesh(
    new THREE.SphereGeometry(2.25, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.5),
    grassHillTopMat,
  );
  eHillSub.position.set(1.8, 0, 1.8);
  eHillSub.scale.set(1.05, 0.42, 0.95);
  eastHill.add(eHillBase, eHillSub);
  enableShadows(eastHill);
  group.add(eastHill);

  // Southwest Coastal Grassy Knoll (-9.6, 0.72, 7.8)
  const swMound = new THREE.Mesh(
    new THREE.SphereGeometry(2.55, 22, 12, 0, Math.PI * 2, 0, Math.PI * 0.5),
    grassHillMat,
  );
  swMound.position.set(-9.6, 0.72, 7.8);
  swMound.scale.set(1.2, 0.38, 0.96);
  swMound.receiveShadow = true;
  swMound.castShadow = true;
  group.add(swMound);

  /* ---------------------------------------------------------------- */
  /* 2. Animated Rotating Storybook Windmill on West Hill             */
  /* ---------------------------------------------------------------- */
  const windmillGroup = new THREE.Group();
  windmillGroup.name = 'village_windmill';
  windmillGroup.position.set(-10.4, 2.58, -6.6);
  windmillGroup.rotation.y = 0.58;
  windmillGroup.scale.setScalar(1.22);

  const wmBase = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.12, 0.42, 14), stoneTrimMat);
  wmBase.position.y = 0.21;
  const wmTower = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.92, 2.55, 16), creamWallMat);
  wmTower.position.y = 1.65;
  const wmRoof = new THREE.Mesh(
    new THREE.ConeGeometry(0.84, 0.92, 16),
    new THREE.MeshStandardMaterial({ color: 0xd9664c, roughness: 0.74 }),
  );
  wmRoof.position.y = 3.35;
  const wmFinial = new THREE.Mesh(new THREE.SphereGeometry(0.1, 10, 8), darkWoodMat);
  wmFinial.position.y = 3.84;
  const wmDoor = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.74, 0.14), darkWoodMat);
  wmDoor.position.set(0, 0.68, 0.9);
  const wmWindow = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.36, 0.12), warmGlowMat);
  wmWindow.position.set(0, 1.85, 0.74);

  const windmillHub = new THREE.Group();
  windmillHub.position.set(0, 2.68, 0.74);
  const hubCap = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.18, 0.34, 12), darkWoodMat);
  hubCap.rotation.x = Math.PI / 2;
  windmillHub.add(hubCap);

  const sailClothMat = new THREE.MeshStandardMaterial({
    color: 0xfff8eb,
    roughness: 0.85,
    side: THREE.DoubleSide,
  });
  for (let i = 0; i < 4; i += 1) {
    const blade = new THREE.Group();
    blade.rotation.z = (Math.PI / 2) * i;
    const spar = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.72, 0.06), darkWoodMat);
    spar.position.y = 0.9;
    const sail = new THREE.Mesh(new THREE.BoxGeometry(0.44, 1.26, 0.025), sailClothMat);
    sail.position.set(0.22, 1.06, 0.02);
    blade.add(spar, sail);
    windmillHub.add(blade);
  }

  windmillGroup.add(wmBase, wmTower, wmRoof, wmFinial, wmDoor, wmWindow, windmillHub);
  enableShadows(windmillGroup);
  group.add(windmillGroup);

  /* ---------------------------------------------------------------- */
  /* 3. Spacious Central Cobblestone Town Plaza (0, 2.2) + Fountain   */
  /* ---------------------------------------------------------------- */
  const plazaTex = makePlazaTexture();
  texturesToDispose.push(plazaTex);
  const plazaMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(3.1, 3.2, 0.04, 42),
    new THREE.MeshStandardMaterial({
      map: plazaTex,
      transparent: true,
      roughness: 0.88,
    }),
  );
  plazaMesh.position.set(0, 0.755, 2.2);
  plazaMesh.receiveShadow = true;
  group.add(plazaMesh);

  const fountainGroup = new THREE.Group();
  fountainGroup.position.set(0, 0.76, 2.2);
  fountainGroup.scale.setScalar(1.15);
  const basinOuter = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.98, 0.34, 22), stoneTrimMat);
  basinOuter.position.y = 0.17;
  const waterMat = new THREE.MeshStandardMaterial({
    color: 0x62d9e6,
    roughness: 0.18,
    metalness: 0.08,
    transparent: true,
    opacity: 0.88,
  });
  const basinWater = new THREE.Mesh(new THREE.CylinderGeometry(0.78, 0.78, 0.06, 22), waterMat);
  basinWater.position.y = 0.31;
  const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.24, 0.64, 14), stoneMat);
  pedestal.position.y = 0.58;
  const topBowl = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.16, 0.16, 16), stoneTrimMat);
  topBowl.position.y = 0.9;
  const waterJet = new THREE.Mesh(
    new THREE.SphereGeometry(0.17, 12, 10),
    new THREE.MeshStandardMaterial({
      color: 0xdffcff,
      emissive: 0x8ef2ff,
      emissiveIntensity: 0.35,
      transparent: true,
      opacity: 0.85,
      roughness: 0.2,
    }),
  );
  waterJet.position.y = 1.08;
  fountainGroup.add(basinOuter, basinWater, pedestal, topBowl, waterJet);
  enableShadows(fountainGroup);
  group.add(fountainGroup);

  /* ---------------------------------------------------------------- */
  /* 4. Long Winding Village Cobblestone Avenues                      */
  /* ---------------------------------------------------------------- */
  const addStreetPath = (points: Array<[number, number, number]>, radius = 0.44): void => {
    for (let i = 0; i < points.length - 1; i += 1) {
      const [x1, y1, z1] = points[i];
      const [x2, y2, z2] = points[i + 1];
      const dist = Math.hypot(x2 - x1, z2 - z1);
      const steps = Math.max(1, Math.round(dist / 0.82));
      for (let s = 0; s < steps; s += 1) {
        const t = s / steps;
        const x = THREE.MathUtils.lerp(x1, x2, t);
        const y = THREE.MathUtils.lerp(y1, y2, t);
        const z = THREE.MathUtils.lerp(z1, z2, t);
        const jitter = (((i * 7 + s * 13) % 5) - 2) * 0.04;
        const stone = new THREE.Mesh(
          new THREE.CylinderGeometry(radius + jitter, radius + 0.05 + jitter, 0.048, 10),
          (i + s) % 2 === 0 ? stoneMat : stoneTrimMat,
        );
        stone.position.set(x, y, z);
        stone.scale.set(1.14, 1, 0.88);
        stone.rotation.y = (i + s) * 0.7;
        stone.receiveShadow = true;
        group.add(stone);
      }
    }
  };

  // North Grand Steps: Plaza (0, 2.2) -> North Hilltop Cozy Cottage (0, -7.1)
  addStreetPath(
    [
      [0, 0.76, -0.4],
      [0, 0.86, -1.6],
      [0, 1.12, -3.2],
      [0, 1.35, -5.0],
      [0, 1.36, -6.9],
    ],
    0.5,
  );
  // West Market Avenue: Plaza -> Pet Market Shop -> Math Fishing Dock (-14.2, 3.2)
  addStreetPath(
    [
      [-2.8, 0.76, 2.3],
      [-5.2, 0.76, 2.7],
      [-7.8, 0.76, 3.0],
      [-10.6, 0.75, 3.1],
      [-13.0, 0.56, 3.15],
    ],
    0.45,
  );
  // East Garden Avenue: Plaza -> Storybook Library -> Chinese Garden (11.2, -2.2)
  addStreetPath(
    [
      [2.8, 0.76, 1.7],
      [5.4, 0.76, 0.4],
      [7.8, 0.76, -0.9],
      [9.8, 0.76, -1.8],
    ],
    0.44,
  );
  // Southeast Harbor Promenade: Plaza -> English Harbor (11.4, 6.8)
  addStreetPath(
    [
      [2.2, 0.76, 4.1],
      [4.8, 0.76, 5.2],
      [7.8, 0.74, 6.1],
      [10.2, 0.5, 6.6],
    ],
    0.42,
  );
  // South & Southwest Leisure Trail: Plaza -> South Expansion Meadows & Beach
  addStreetPath(
    [
      [-1.5, 0.76, 4.6],
      [-3.4, 0.76, 7.1],
      [-5.4, 0.76, 8.9],
    ],
    0.4,
  );
  addStreetPath(
    [
      [0.6, 0.76, 4.8],
      [1.4, 0.76, 7.6],
      [1.9, 0.54, 10.2],
    ],
    0.4,
  );

  /* ---------------------------------------------------------------- */
  /* 5. Street Furniture (Benches, Warm Streetlamps, Fingerpost)      */
  /* ---------------------------------------------------------------- */
  const addParkBench = (x: number, y: number, z: number, rotY: number): void => {
    const bench = new THREE.Group();
    bench.position.set(x, y, z);
    bench.rotation.y = rotY;
    const seat = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.08, 0.44), woodMat);
    seat.position.y = 0.36;
    const back = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.36, 0.07), woodMat);
    back.position.set(0, 0.58, -0.18);
    back.rotation.x = -0.14;
    [-0.48, 0.48].forEach((lx) => {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.36, 0.36), darkWoodMat);
      leg.position.set(lx, 0.18, 0);
      bench.add(leg);
    });
    bench.add(seat, back);
    enableShadows(bench);
    group.add(bench);
  };

  addParkBench(-2.35, 0.75, 0.15, 0.72);
  addParkBench(2.35, 0.75, 0.15, -0.72);
  addParkBench(-2.35, 0.75, 4.25, 2.35);
  addParkBench(8.4, 1.9, -6.5, -0.58); // Scenic bench atop the East Overlook Knoll!
  addParkBench(-8.2, 1.55, 7.2, 0.6); // Scenic bench on the SW coastal mound!

  const addStreetLamp = (x: number, y: number, z: number): void => {
    const lamp = new THREE.Group();
    lamp.position.set(x, y, z);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.068, 1.68, 8), darkWoodMat);
    pole.position.y = 0.84;
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.055, 0.055), darkWoodMat);
    arm.position.set(0.15, 1.62, 0);
    const lantern = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 8), warmGlowMat);
    lantern.position.set(0.3, 1.5, 0);
    lamp.add(pole, arm, lantern);
    enableShadows(lamp);
    group.add(lamp);
  };

  addStreetLamp(-3.4, 0.75, 1.6);
  addStreetLamp(3.4, 0.75, 1.4);
  addStreetLamp(-8.8, 0.75, 2.2);
  addStreetLamp(7.8, 0.75, -1.9);
  addStreetLamp(5.6, 0.75, 6.1);
  addStreetLamp(-2.8, 0.75, 7.4);

  /* ---------------------------------------------------------------- */
  /* 6. Clickable Village Cottage A: Pet Market Shop (宠物杂货铺)     */
  /* ---------------------------------------------------------------- */
  const shopCottage = new THREE.Group();
  shopCottage.name = 'village_pet_shop';
  shopCottage.position.set(-6.8, 0.75, 4.9);
  shopCottage.rotation.y = 0.48;
  shopCottage.scale.setScalar(1.15);

  const shopWall = new THREE.Mesh(
    new THREE.BoxGeometry(2.15, 1.42, 1.75),
    new THREE.MeshStandardMaterial({ color: 0xffecc7, roughness: 0.84 }),
  );
  shopWall.position.y = 0.72;
  const shopRoof = new THREE.Mesh(
    new THREE.ConeGeometry(1.72, 1.05, 4),
    new THREE.MeshStandardMaterial({ color: 0xff7b6b, roughness: 0.76 }),
  );
  shopRoof.position.y = 1.92;
  shopRoof.rotation.y = Math.PI / 4;

  const awningTex = makeAwningTexture();
  texturesToDispose.push(awningTex);
  const awning = new THREE.Mesh(
    new THREE.BoxGeometry(1.75, 0.12, 0.68),
    new THREE.MeshStandardMaterial({ map: awningTex, roughness: 0.7 }),
  );
  awning.position.set(0, 1.15, 1.06);
  awning.rotation.x = 0.28;

  const shopDoor = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.92, 0.1), darkWoodMat);
  shopDoor.position.set(-0.42, 0.48, 0.87);
  const shopCounter = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.54, 0.32), woodMat);
  shopCounter.position.set(0.45, 0.28, 0.96);
  const shopWin = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.48, 0.1), warmGlowMat);
  shopWin.position.set(0.45, 0.78, 0.87);

  shopCottage.add(shopWall, shopRoof, awning, shopDoor, shopCounter, shopWin);
  enableShadows(shopCottage);
  group.add(shopCottage);

  /* ---------------------------------------------------------------- */
  /* 7. Clickable Village Cottage B: Storybook Study House (呼噜书屋) */
  /* ---------------------------------------------------------------- */
  const libraryCottage = new THREE.Group();
  libraryCottage.name = 'village_study_house';
  libraryCottage.position.set(6.5, 0.75, 1.5);
  libraryCottage.rotation.y = -0.62;
  libraryCottage.scale.setScalar(1.15);

  const libWall = new THREE.Mesh(
    new THREE.BoxGeometry(2.05, 1.52, 1.7),
    new THREE.MeshStandardMaterial({ color: 0xe6f4ea, roughness: 0.85 }),
  );
  libWall.position.y = 0.76;
  const libRoof = new THREE.Mesh(
    new THREE.ConeGeometry(1.66, 1.12, 4),
    new THREE.MeshStandardMaterial({ color: 0x4d92c4, roughness: 0.74 }),
  );
  libRoof.position.y = 2.02;
  libRoof.rotation.y = Math.PI / 4;

  const libDoor = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.96, 0.1), darkWoodMat);
  libDoor.position.set(0, 0.48, 0.85);
  const libWinL = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.1, 16), warmGlowMat);
  libWinL.rotation.x = Math.PI / 2;
  libWinL.position.set(-0.62, 0.96, 0.85);
  const libWinR = libWinL.clone();
  libWinR.position.x = 0.62;
  const libChimney = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.85, 0.34), stoneTrimMat);
  libChimney.position.set(0.62, 2.05, -0.35);

  libraryCottage.add(libWall, libRoof, libDoor, libWinL, libWinR, libChimney);
  enableShadows(libraryCottage);
  group.add(libraryCottage);

  /* ---------------------------------------------------------------- */
  /* 8. Four Generous Reserved Expansion Districts (预留街区 A/B/C/D) */
  /* ---------------------------------------------------------------- */
  const addExpansionSign = (
    x: number,
    z: number,
    rotY: number,
    title: string,
    sub: string,
  ): void => {
    const tex = makeSignTexture(title, sub);
    texturesToDispose.push(tex);
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.072, 1.1, 8), woodMat);
    post.position.set(x, 1.28, z);
    const board = new THREE.Mesh(
      new THREE.BoxGeometry(1.28, 0.66, 0.08),
      new THREE.MeshStandardMaterial({ map: tex, roughness: 0.72 }),
    );
    board.position.set(x, 1.64, z);
    board.rotation.y = rotY;
    post.castShadow = true;
    board.castShadow = true;
    group.add(post, board);
  };

  addExpansionSign(-5.2, 9.2, 0.35, '✨ 预留街区 A', '西南海景新建筑区');
  addExpansionSign(-7.8, -1.6, 0.55, '✨ 预留街区 B', '风车山脚扩建空地');
  addExpansionSign(5.6, 8.8, -0.35, '✨ 预留街区 C', '东南海岸乐园空地');
  addExpansionSign(6.8, -5.6, -0.48, '✨ 预留街区 D', '东坡花园预留地');

  [
    [-6.6, 9.8],
    [-3.6, 10.2],
    [-9.2, -1.1],
    [-6.4, -2.5],
    [4.4, 9.6],
    [7.1, 9.4],
  ].forEach(([fx, fz]) => {
    const fencePost = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.075, 0.62, 8), woodMat);
    fencePost.position.set(fx, 1.05, fz);
    fencePost.castShadow = true;
    group.add(fencePost);
  });

  /* ---------------------------------------------------------------- */
  /* 9. Wildflower Clusters, Plaza Fingerpost & Sunny Beach Picnic    */
  /* ---------------------------------------------------------------- */
  const flowerColors = [0xff8da1, 0xffd166, 0xb892ff, 0xffffff, 0xff9f68];
  const stemMat = new THREE.MeshStandardMaterial({ color: 0x5ca844, roughness: 0.9 });
  const flowerBeds: Array<[number, number, number]> = [
    [-8.4, 1.45, -5.8],
    [-11.8, 1.38, -5.2],
    [-9.4, 1.75, -7.8],
    [8.2, 1.36, -6.9],
    [10.6, 1.65, -7.2],
    [11.4, 1.24, -8.5],
    [-2.5, 0.76, -0.4],
    [2.5, 0.76, -0.4],
    [-4.2, 0.76, 1.6],
    [4.2, 0.76, 1.2],
    [-8.6, 1.15, 7.6],
    [3.5, 0.76, 6.2],
    [-1.6, 0.76, 8.2],
    [8.4, 0.76, 4.2],
  ];
  flowerBeds.forEach(([bx, by, bz], bedIdx) => {
    for (let f = 0; f < 4; f += 1) {
      const angle = (Math.PI * 2 * f) / 4 + bedIdx * 0.5;
      const fx = bx + Math.cos(angle) * 0.34;
      const fz = bz + Math.sin(angle) * 0.34;
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.028, 0.2, 5), stemMat);
      stem.position.set(fx, by + 0.1, fz);
      const petal = new THREE.Mesh(
        new THREE.DodecahedronGeometry(0.095, 0),
        new THREE.MeshStandardMaterial({
          color: flowerColors[(bedIdx + f) % flowerColors.length],
          roughness: 0.7,
        }),
      );
      petal.position.set(fx, by + 0.22, fz);
      group.add(stem, petal);
    }
  });

  // Classic 3-way wooden fingerpost beside the central plaza
  const fingerPost = new THREE.Group();
  fingerPost.position.set(2.85, 0.75, 3.6);
  const fpPole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.075, 1.62, 8), darkWoodMat);
  fpPole.position.y = 0.81;
  const arrow1 = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.18, 0.055), woodMat);
  arrow1.position.set(-0.24, 1.36, 0);
  arrow1.rotation.y = 0.25;
  const arrow2 = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.18, 0.055), woodMat);
  arrow2.position.set(0.24, 1.12, 0);
  arrow2.rotation.y = -0.32;
  const arrow3 = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.18, 0.055), woodMat);
  arrow3.position.set(0.2, 0.88, 0.1);
  arrow3.rotation.y = 0.58;
  fingerPost.add(fpPole, arrow1, arrow2, arrow3);
  enableShadows(fingerPost);
  group.add(fingerPost);

  // Sunny beach picnic spot on the expanded south sandy shore
  const picnic = new THREE.Group();
  picnic.position.set(2.2, 0.31, 11.4);
  picnic.rotation.y = -0.22;
  const blanket = new THREE.Mesh(
    new THREE.BoxGeometry(1.85, 0.03, 1.45),
    new THREE.MeshStandardMaterial({ color: 0xffc6a8, roughness: 0.92 }),
  );
  const blanketInner = new THREE.Mesh(
    new THREE.BoxGeometry(1.5, 0.034, 1.12),
    new THREE.MeshStandardMaterial({ color: 0xfff7e8, roughness: 0.92 }),
  );
  const basket = new THREE.Mesh(
    new THREE.BoxGeometry(0.46, 0.28, 0.34),
    new THREE.MeshStandardMaterial({ color: 0xd19452, roughness: 0.82 }),
  );
  basket.position.set(0.42, 0.16, -0.28);
  picnic.add(blanket, blanketInner, basket);
  enableShadows(picnic);
  group.add(picnic);

  return {
    group,
    shopCottage,
    libraryCottage,
    windmillGroup,
    update: (elapsed: number, dt: number) => {
      windmillHub.rotation.z -= dt * 0.72;
      const pulse = 0.88 + Math.sin(elapsed * 4.2) * 0.14;
      waterJet.scale.set(pulse, 1.15 + Math.sin(elapsed * 5.6) * 0.18, pulse);
      waterJet.position.y = 1.06 + Math.sin(elapsed * 4.8) * 0.035;
    },
    dispose: () => {
      texturesToDispose.forEach((t) => t.dispose());
    },
  };
}
