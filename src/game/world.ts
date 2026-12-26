import * as THREE from 'three';
import { ProceduralTextureSet, getFacadeTexture, getSignTexture } from './textures';
import { AABBCollider, DistrictDef } from './types';

export interface MovingCar {
  group: THREE.Group;
  wheels: THREE.Mesh[];
  progress: number;
  speed: number;
  laneOffset: number;
  direction: 1 | -1;
}

export interface Pedestrian {
  group: THREE.Group;
  leftLeg: THREE.Mesh;
  rightLeg: THREE.Mesh;
  leftArm: THREE.Mesh;
  rightArm: THREE.Mesh;
  startX: number;
  startZ: number;
  endX: number;
  endZ: number;
  t: number;
  dir: 1 | -1;
  speed: number;
  phase: number;
}

export interface TownWorld {
  colliders: AABBCollider[];
  districts: DistrictDef[];
  streetLampBulbs: THREE.MeshStandardMaterial[];
  fountainDrops: { mesh: THREE.Mesh; angle: number; speed: number; phase: number; radius: number }[];
  clouds: { group: THREE.Group; speed: number }[];
  cars: MovingCar[];
  pedestrians: Pedestrian[];
  waterMesh: THREE.Mesh;
  windmillBlades: THREE.Group | null;
  beaconRings: Map<string, THREE.Mesh>;
  update: (dt: number, elapsed: number, playerX: number, playerZ: number, visitedIds: Set<string>) => void;
  setNightGlow: (amount: number) => void;
  dispose: () => void;
}

const TOWN_LIMIT = 98;
const OUTER_ROAD = 68;
const ROAD_W = 10;

function createSeededRandom(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export function buildTownWorld(
  scene: THREE.Scene,
  textures: ProceduralTextureSet,
  maxAnisotropy: number
): TownWorld {
  const rand = createSeededRandom(2026);
  const colliders: AABBCollider[] = [];
  const streetLampBulbs: THREE.MeshStandardMaterial[] = [];
  const disposables: { dispose: () => void }[] = [];
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    disposables.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    disposables.push(m);
    return m;
  };

  const addBoxCollider = (
    cx: number,
    cz: number,
    sx: number,
    sz: number,
    pad = 0.2,
    kind: 'solid' | 'tree' = 'solid',
    id?: string
  ) => {
    colliders.push({
      minX: cx - sx / 2 - pad,
      maxX: cx + sx / 2 + pad,
      minZ: cz - sz / 2 - pad,
      maxZ: cz + sz / 2 + pad,
      kind,
      id,
    });
  };

  const districts: DistrictDef[] = [
    { id: 'plaza', name: 'Plaza Mayor', subtitle: 'Fuente central y quiosco', x: 0, z: 0, radius: 19, color: '#0d7a73' },
    { id: 'parque', name: 'Parque del Lago', subtitle: 'Estanque, puente y sombra', x: -35, z: -35, radius: 22, color: '#2e7d4f' },
    { id: 'mercado', name: 'Calle del Mercado', subtitle: 'Puestos frescos y torre del reloj', x: 35, z: -35, radius: 21, color: '#c77c1f' },
    { id: 'artesanos', name: 'Barrio Artesano', subtitle: 'Panadería, librería y balcones', x: -35, z: 35, radius: 21, color: '#b84a42' },
    { id: 'residencial', name: 'Zona Residencial', subtitle: 'Casitas con jardín y escuela', x: 35, z: 35, radius: 21, color: '#3b64a3' },
  ];

  // Shared materials
  const grassMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: textures.grass,
      roughness: 0.96,
      metalness: 0.0,
    })
  );
  const asphaltMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: textures.asphalt,
      roughness: 0.86,
      metalness: 0.02,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    })
  );
  const cobblestoneMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: textures.cobblestone,
      roughness: 0.82,
      metalness: 0.03,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    })
  );
  const sidewalkMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: textures.sidewalk,
      roughness: 0.88,
      metalness: 0.0,
    })
  );
  const curbMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x9aa19e, roughness: 0.85 }));
  const stripeMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xf1f3f0,
      roughness: 0.72,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    })
  );
  const bikeLaneMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x3b8668,
      roughness: 0.78,
      polygonOffset: true,
      polygonOffsetFactor: -1.5,
    })
  );
  const woodMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x7a5538, roughness: 0.82 }));
  const darkMetalMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x2c343b, roughness: 0.35, metalness: 0.82 }));
  const stoneMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xc9c4b9, roughness: 0.88 }));
  const whiteTrimMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xeeece6, roughness: 0.75 }));
  const roofTerracotta = trackMat(new THREE.MeshStandardMaterial({ color: 0xb75b42, map: textures.roofTile, roughness: 0.82 }));
  const roofSlate = trackMat(new THREE.MeshStandardMaterial({ color: 0x4b5866, map: textures.roofTile, roughness: 0.72, metalness: 0.12 }));
  const roofSage = trackMat(new THREE.MeshStandardMaterial({ color: 0x5d7a64, map: textures.roofTile, roughness: 0.8 }));
  const roofOchre = trackMat(new THREE.MeshStandardMaterial({ color: 0xc28a49, map: textures.roofTile, roughness: 0.82 }));
  const lampBulbMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xfff5da,
      emissive: 0xffd180,
      emissiveIntensity: 0.18,
      roughness: 0.2,
    })
  );
  streetLampBulbs.push(lampBulbMat);

  // 1. Base Ground & Rolling Natural Perimeter Hills
  const ground = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(560, 560)), grassMat);
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  // Natural rolling hills surrounding the town beyond playable zone
  const hillGeo = trackGeo(new THREE.SphereGeometry(1, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.5));
  const hillMatA = trackMat(new THREE.MeshStandardMaterial({ color: 0x5c894b, roughness: 0.96 }));
  const hillMatB = trackMat(new THREE.MeshStandardMaterial({ color: 0x4f7c43, roughness: 0.98 }));
  const hillCount = 26;
  for (let i = 0; i < hillCount; i++) {
    const angle = (i / hillCount) * Math.PI * 2 + (rand() - 0.5) * 0.18;
    const dist = 138 + rand() * 58;
    const rx = 28 + rand() * 26;
    const ry = 10 + rand() * 17;
    const rz = 24 + rand() * 22;
    const hill = new THREE.Mesh(hillGeo, i % 2 === 0 ? hillMatA : hillMatB);
    hill.position.set(Math.cos(angle) * dist, -1.5, Math.sin(angle) * dist);
    hill.scale.set(rx, ry, rz);
    hill.receiveShadow = true;
    scene.add(hill);
  }

  // 2. Road Network (Orthogonal Cross + Outer Ring Loop)
  const addRoadSegment = (x: number, z: number, lenX: number, lenZ: number, isEW: boolean, hasBikeLane = true) => {
    const mesh = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(lenX, lenZ)), asphaltMat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, 0.025, z);
    mesh.receiveShadow = true;
    scene.add(mesh);

    // Center dashed lane markings
    if (isEW) {
      for (let px = -lenX / 2 + 4; px < lenX / 2 - 4; px += 6.5) {
        if (Math.abs(x + px) < 19 && Math.abs(z) < 8) continue;
        if (Math.abs(x + px - OUTER_ROAD) < 6 || Math.abs(x + px + OUTER_ROAD) < 6) continue;
        const dash = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(3.0, 0.22)), stripeMat);
        dash.rotation.x = -Math.PI / 2;
        dash.position.set(x + px, 0.032, z);
        scene.add(dash);
      }
      if (hasBikeLane) {
        for (const side of [-1, 1]) {
          const lane = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(lenX, 1.35)), bikeLaneMat);
          lane.rotation.x = -Math.PI / 2;
          lane.position.set(x, 0.029, z + side * (ROAD_W / 2 - 0.85));
          lane.receiveShadow = true;
          scene.add(lane);
          const edge = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(lenX, 0.14)), stripeMat);
          edge.rotation.x = -Math.PI / 2;
          edge.position.set(x, 0.033, z + side * (ROAD_W / 2 - 1.56));
          scene.add(edge);
        }
      }
    } else {
      for (let pz = -lenZ / 2 + 4; pz < lenZ / 2 - 4; pz += 6.5) {
        if (Math.abs(z + pz) < 19 && Math.abs(x) < 8) continue;
        if (Math.abs(z + pz - OUTER_ROAD) < 6 || Math.abs(z + pz + OUTER_ROAD) < 6) continue;
        const dash = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(0.22, 3.0)), stripeMat);
        dash.rotation.x = -Math.PI / 2;
        dash.position.set(x, 0.032, z + pz);
        scene.add(dash);
      }
      if (hasBikeLane) {
        for (const side of [-1, 1]) {
          const lane = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(1.35, lenZ)), bikeLaneMat);
          lane.rotation.x = -Math.PI / 2;
          lane.position.set(x + side * (ROAD_W / 2 - 0.85), 0.029, z);
          lane.receiveShadow = true;
          scene.add(lane);
          const edge = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(0.14, lenZ)), stripeMat);
          edge.rotation.x = -Math.PI / 2;
          edge.position.set(x + side * (ROAD_W / 2 - 1.56), 0.033, z);
          scene.add(edge);
        }
      }
    }
  };

  // Main Cross Avenues
  addRoadSegment(0, 0, OUTER_ROAD * 2 + ROAD_W, ROAD_W, true, true);
  addRoadSegment(0, 0, ROAD_W, OUTER_ROAD * 2 + ROAD_W, false, true);
  // Outer Ring Roads
  addRoadSegment(0, -OUTER_ROAD, OUTER_ROAD * 2 + ROAD_W, ROAD_W, true, false);
  addRoadSegment(0, OUTER_ROAD, OUTER_ROAD * 2 + ROAD_W, ROAD_W, true, false);
  addRoadSegment(-OUTER_ROAD, 0, ROAD_W, OUTER_ROAD * 2 + ROAD_W, false, false);
  addRoadSegment(OUTER_ROAD, 0, ROAD_W, OUTER_ROAD * 2 + ROAD_W, false, false);

  // Subtle Scenic Crosswalks at major intersections
  const addCrosswalk = (x: number, z: number, vertical: boolean) => {
    for (let i = -3.6; i <= 3.6; i += 1.2) {
      const bar = new THREE.Mesh(
        trackGeo(new THREE.PlaneGeometry(vertical ? 0.65 : 2.2, vertical ? 2.2 : 0.65)),
        stripeMat
      );
      bar.rotation.x = -Math.PI / 2;
      bar.position.set(x + (vertical ? i : 0), 0.036, z + (vertical ? 0 : i));
      scene.add(bar);
    }
  };
  for (const offset of [-OUTER_ROAD, OUTER_ROAD]) {
    addCrosswalk(offset, 8.2, true);
    addCrosswalk(offset, -8.2, true);
    addCrosswalk(8.2, offset, false);
    addCrosswalk(-8.2, offset, false);
  }
  addCrosswalk(0, 21.5, true);
  addCrosswalk(0, -21.5, true);
  addCrosswalk(21.5, 0, false);
  addCrosswalk(-21.5, 0, false);

  // Sidewalk Block Pads (cleanly offset Y to avoid Z-fighting)
  const addSidewalkBlock = (cx: number, cz: number, w: number, d: number, isGrassTop = false) => {
    const base = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w, 0.1, d)), curbMat);
    base.position.set(cx, 0.04, cz);
    base.receiveShadow = true;
    scene.add(base);

    const top = new THREE.Mesh(
      trackGeo(new THREE.PlaneGeometry(w - 0.5, d - 0.5)),
      isGrassTop ? grassMat : sidewalkMat
    );
    top.rotation.x = -Math.PI / 2;
    top.position.set(cx, 0.095, cz);
    top.receiveShadow = true;
    scene.add(top);
  };

  // Four main town blocks (between road edge ±5 and outer edge ±63)
  addSidewalkBlock(-34, -34, 56, 56, true); // NW Park
  addSidewalkBlock(34, -34, 56, 56, false); // NE Market
  addSidewalkBlock(-34, 34, 56, 56, false); // SW Artisans
  addSidewalkBlock(34, 34, 56, 56, true); // SE Residential

  // 3. Central Plaza Mayor (Cobblestone circle + tiered fountain + café umbrellas)
  const plazaPad = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(20.5, 21, 0.07, 48)), cobblestoneMat);
  plazaPad.position.set(0, 0.015, 0);
  plazaPad.receiveShadow = true;
  scene.add(plazaPad);

  // Decorative stone ring pattern in plaza
  const plazaRing = new THREE.Mesh(trackGeo(new THREE.RingGeometry(11.5, 12.2, 48)), stoneMat);
  plazaRing.rotation.x = -Math.PI / 2;
  plazaRing.position.set(0, 0.056, 0);
  scene.add(plazaRing);

  // Fountain (Fuente Central)
  const fountainGroup = new THREE.Group();
  const basinOuter = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(3.8, 4.1, 0.72, 24)), stoneMat);
  basinOuter.position.y = 0.36;
  basinOuter.castShadow = true;
  basinOuter.receiveShadow = true;
  fountainGroup.add(basinOuter);

  const basinWaterMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0x3b9ab5,
      roughness: 0.12,
      metalness: 0.08,
      clearcoat: 0.9,
      bumpMap: textures.waterNormalBump,
      bumpScale: 0.03,
    })
  );
  const basinWater = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(3.25, 3.25, 0.56, 24)), basinWaterMat);
  basinWater.position.y = 0.42;
  fountainGroup.add(basinWater);

  const pedestal = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.55, 0.85, 2.2, 16)), stoneMat);
  pedestal.position.y = 1.2;
  pedestal.castShadow = true;
  fountainGroup.add(pedestal);

  const upperBowl = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(1.55, 0.5, 0.48, 20)), stoneMat);
  upperBowl.position.y = 2.2;
  upperBowl.castShadow = true;
  fountainGroup.add(upperBowl);

  const spire = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.18, 0.36, 1.0, 12)), stoneMat);
  spire.position.y = 2.85;
  spire.castShadow = true;
  fountainGroup.add(spire);

  const finial = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.26, 12, 10)), darkMetalMat);
  finial.position.y = 3.45;
  fountainGroup.add(finial);

  scene.add(fountainGroup);
  addBoxCollider(0, 0, 7.8, 7.8, 0.3);

  // Fountain water jet particles
  const fountainDrops: { mesh: THREE.Mesh; angle: number; speed: number; phase: number; radius: number }[] = [];
  const dropGeo = trackGeo(new THREE.SphereGeometry(0.12, 8, 6));
  const dropMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xdff6ff,
      roughness: 0.1,
      transparent: true,
      opacity: 0.85,
    })
  );
  for (let i = 0; i < 24; i++) {
    const mesh = new THREE.Mesh(dropGeo, dropMat);
    const angle = (i / 24) * Math.PI * 2;
    const radius = i % 2 === 0 ? 1.85 : 1.05;
    scene.add(mesh);
    fountainDrops.push({ mesh, angle, speed: 1.5 + (i % 3) * 0.25, phase: (i / 24) * Math.PI * 2, radius });
  }

  // Helper: District ground discovery rings (subtle, crisp, flat)
  const beaconRings = new Map<string, THREE.Mesh>();
  for (const d of districts) {
    if (d.id === 'plaza') continue;
    const ringGeo = trackGeo(new THREE.RingGeometry(2.2, 2.75, 36));
    const ringMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: d.color,
        transparent: true,
        opacity: 0.52,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(d.x, 0.14, d.z);
    scene.add(ring);
    beaconRings.set(d.id, ring);
  }

  // Helper: Composite Building Factory
  const buildHouse = (opts: {
    x: number;
    z: number;
    w: number;
    d: number;
    h: number;
    rotY?: number;
    wallColor: string;
    trimColor?: string;
    shutterColor?: string;
    roofMat: THREE.Material;
    roofType?: 'gable' | 'hip' | 'flat';
    floors?: number;
    windows?: number;
    hasShopfront?: boolean;
    awningColor?: number;
    signText?: string;
    signBg?: string;
    hasChimney?: boolean;
    hasBalcony?: boolean;
  }) => {
    const g = new THREE.Group();
    g.position.set(opts.x, 0.09, opts.z);
    if (opts.rotY) g.rotation.y = opts.rotY;

    const floors = opts.floors ?? (opts.h > 6.5 ? 2 : 1);
    const wins = opts.windows ?? Math.max(2, Math.round(opts.w / 3.4));
    const facadeTex = getFacadeTexture(
      textures,
      opts.wallColor,
      opts.trimColor ?? '#edeae2',
      opts.shutterColor ?? '#4a5f58',
      floors,
      wins,
      Boolean(opts.hasShopfront),
      maxAnisotropy
    );
    const sideTex = getFacadeTexture(
      textures,
      opts.wallColor,
      opts.trimColor ?? '#edeae2',
      opts.shutterColor ?? '#4a5f58',
      floors,
      Math.max(1, Math.round(opts.d / 4.2)),
      false,
      maxAnisotropy
    );
    const plainWallMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: opts.wallColor,
        roughness: 0.9,
        bumpMap: textures.plasterBump,
        bumpScale: 0.02,
      })
    );
    const frontMat = trackMat(new THREE.MeshStandardMaterial({ map: facadeTex, roughness: 0.86 }));
    const sideMat = trackMat(new THREE.MeshStandardMaterial({ map: sideTex, roughness: 0.86 }));

    // Stone plinth
    const plinth = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(opts.w + 0.25, 0.55, opts.d + 0.25)), stoneMat);
    plinth.position.y = 0.275;
    plinth.receiveShadow = true;
    plinth.castShadow = true;
    g.add(plinth);

    // Main body with textured faces
    const body = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(opts.w, opts.h, opts.d)),
      [sideMat, sideMat, plainWallMat, plainWallMat, frontMat, frontMat]
    );
    body.position.y = opts.h / 2 + 0.3;
    body.castShadow = true;
    body.receiveShadow = true;
    g.add(body);

    // Cornice molding
    const cornice = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(opts.w + 0.4, 0.28, opts.d + 0.4)), whiteTrimMat);
    cornice.position.y = opts.h + 0.32;
    cornice.castShadow = true;
    g.add(cornice);

    // Roof
    const rType = opts.roofType ?? 'hip';
    if (rType === 'hip') {
      const hipH = Math.min(3.6, Math.min(opts.w, opts.d) * 0.42);
      const roof = new THREE.Mesh(
        trackGeo(new THREE.ConeGeometry(Math.max(opts.w, opts.d) * 0.78, hipH, 4)),
        opts.roofMat
      );
      roof.position.y = opts.h + 0.42 + hipH / 2;
      roof.rotation.y = Math.PI / 4;
      roof.scale.set(opts.w / Math.max(opts.w, opts.d), 1, opts.d / Math.max(opts.w, opts.d));
      roof.castShadow = true;
      roof.receiveShadow = true;
      g.add(roof);
    } else if (rType === 'gable') {
      const shape = new THREE.Shape();
      const hw = opts.w / 2 + 0.45;
      const gh = Math.min(3.4, opts.w * 0.34);
      shape.moveTo(-hw, 0);
      shape.lineTo(0, gh);
      shape.lineTo(hw, 0);
      shape.closePath();
      const roofGeo = trackGeo(
        new THREE.ExtrudeGeometry(shape, { depth: opts.d + 0.7, bevelEnabled: false })
      );
      roofGeo.translate(0, 0, -(opts.d + 0.7) / 2);
      const roof = new THREE.Mesh(roofGeo, opts.roofMat);
      roof.position.y = opts.h + 0.42;
      roof.castShadow = true;
      roof.receiveShadow = true;
      g.add(roof);
    } else {
      const parapet = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(opts.w + 0.2, 0.65, opts.d + 0.2)),
        plainWallMat
      );
      parapet.position.y = opts.h + 0.72;
      parapet.castShadow = true;
      g.add(parapet);
    }

    // Chimney
    if (opts.hasChimney) {
      const chim = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.85, 2.2, 0.85)), stoneMat);
      chim.position.set(opts.w * 0.28, opts.h + 2.2, -opts.d * 0.18);
      chim.castShadow = true;
      g.add(chim);
    }

    // Awning for shops
    if (opts.awningColor !== undefined) {
      const awningMat = trackMat(new THREE.MeshStandardMaterial({ color: opts.awningColor, roughness: 0.78 }));
      const awning = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(opts.w * 0.78, 0.14, 1.85)), awningMat);
      awning.position.set(0, 3.15, opts.d / 2 + 0.78);
      awning.rotation.x = 0.28;
      awning.castShadow = true;
      g.add(awning);
    }

    // Shop signboard
    if (opts.signText) {
      const signTex = getSignTexture(
        textures,
        opts.signText,
        opts.signBg ?? '#263936',
        '#f7f3ea',
        '#d9c6a3',
        maxAnisotropy
      );
      const signMat = trackMat(new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.5 }));
      const sign = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(Math.min(opts.w * 0.72, 4.8), 1.05, 0.18)), signMat);
      sign.position.set(0, 4.05, opts.d / 2 + 0.12);
      g.add(sign);
    }

    // Small wrought iron balcony
    if (opts.hasBalcony && floors >= 2) {
      const bal = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(opts.w * 0.42, 0.16, 1.0)), stoneMat);
      bal.position.set(0, opts.h * 0.53, opts.d / 2 + 0.5);
      bal.castShadow = true;
      g.add(bal);
      const rail = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(opts.w * 0.42, 0.72, 0.08)), darkMetalMat);
      rail.position.set(0, opts.h * 0.53 + 0.44, opts.d / 2 + 0.96);
      g.add(rail);
    }

    scene.add(g);

    // Axis-aligned collider matching rotation
    const rotated = Math.abs(Math.sin(opts.rotY ?? 0)) > 0.7;
    addBoxCollider(opts.x, opts.z, rotated ? opts.d : opts.w, rotated ? opts.w : opts.d, 0.45);
  };

  // Helper: Wooden bench
  const addBench = (x: number, z: number, rotY: number) => {
    const g = new THREE.Group();
    g.position.set(x, 0.09, z);
    g.rotation.y = rotY;
    const seat = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.0, 0.1, 0.56)), woodMat);
    seat.position.y = 0.48;
    seat.castShadow = true;
    g.add(seat);
    const back = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.0, 0.46, 0.08)), woodMat);
    back.position.set(0, 0.76, -0.25);
    back.rotation.x = -0.15;
    back.castShadow = true;
    g.add(back);
    for (const lx of [-0.78, 0.78]) {
      const leg = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.1, 0.5, 0.52)), darkMetalMat);
      leg.position.set(lx, 0.25, 0);
      g.add(leg);
    }
    scene.add(g);
  };

  // Helper: Street Lamp
  const addLamp = (x: number, z: number) => {
    const g = new THREE.Group();
    g.position.set(x, 0.09, z);
    const base = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.16, 0.24, 0.55, 8)), darkMetalMat);
    base.position.y = 0.275;
    g.add(base);
    const pole = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.075, 0.11, 4.4, 8)), darkMetalMat);
    pole.position.y = 2.6;
    pole.castShadow = true;
    g.add(pole);
    const arm = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.4, 0.1, 0.1)), darkMetalMat);
    arm.position.set(0, 4.72, 0);
    g.add(arm);
    const bulb = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.24, 12, 10)), lampBulbMat);
    bulb.position.y = 4.95;
    g.add(bulb);
    const cap = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.34, 0.22, 8)), darkMetalMat);
    cap.position.y = 5.2;
    g.add(cap);
    scene.add(g);
  };

  // Helper: Café table + striped umbrella
  const addCafeTable = (x: number, z: number, umbrellaColor: number) => {
    const g = new THREE.Group();
    g.position.set(x, 0.06, z);
    const tbl = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.75, 0.75, 0.08, 16)), whiteTrimMat);
    tbl.position.y = 0.78;
    tbl.castShadow = true;
    g.add(tbl);
    const ped = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.06, 0.18, 0.78, 8)), darkMetalMat);
    ped.position.y = 0.39;
    g.add(ped);
    const pole = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.045, 0.045, 2.35, 8)), woodMat);
    pole.position.y = 1.6;
    g.add(pole);
    const umbMat = trackMat(new THREE.MeshStandardMaterial({ color: umbrellaColor, roughness: 0.75 }));
    const umb = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(1.75, 0.78, 8)), umbMat);
    umb.position.y = 2.75;
    umb.castShadow = true;
    g.add(umb);
    scene.add(g);
  };

  // Plaza furniture & details
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
    addBench(Math.cos(a) * 9.5, Math.sin(a) * 9.5, -a + Math.PI / 2);
    addLamp(Math.cos(a + 0.25) * 16.5, Math.sin(a + 0.25) * 16.5);
  }
  addCafeTable(-12.5, 11.5, 0x0d7a73);
  addCafeTable(-15.5, 8.2, 0xc7831c);
  addCafeTable(13.2, -10.8, 0xb63b36);
  addCafeTable(15.6, -7.2, 0x2858a8);

  // Flower planters around plaza corners
  const addPlanter = (x: number, z: number, flowerColor: number) => {
    const p = new THREE.Group();
    p.position.set(x, 0.06, z);
    const box = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.6, 0.58, 1.6)), stoneMat);
    box.position.y = 0.29;
    box.castShadow = true;
    p.add(box);
    const bush = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(0.68, 10, 8)),
      trackMat(new THREE.MeshStandardMaterial({ color: 0x3d7240, roughness: 0.9 }))
    );
    bush.scale.set(1.1, 0.65, 1.1);
    bush.position.y = 0.72;
    p.add(bush);
    const bloomMat = trackMat(new THREE.MeshStandardMaterial({ color: flowerColor, roughness: 0.7 }));
    for (let i = 0; i < 5; i++) {
      const fl = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.14, 6, 6)), bloomMat);
      const a = (i / 5) * Math.PI * 2;
      fl.position.set(Math.cos(a) * 0.42, 0.98, Math.sin(a) * 0.42);
      p.add(fl);
    }
    scene.add(p);
  };
  addPlanter(9, 13, 0xe06458);
  addPlanter(-9, 13, 0xe8b63a);
  addPlanter(9, -13, 0xe5869b);
  addPlanter(-9, -13, 0xf2c94c);

  // 4. NE BLOCK: CALLE DEL MERCADO (Market Stalls + Clock Tower + Café Sol + Mercado Local)
  // Iconic Clock Tower overlooking Plaza Mayor
  let windmillBlades: THREE.Group | null = null;
  const towerG = new THREE.Group();
  towerG.position.set(16.5, 0.09, -16.5);
  const tBase = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(6.8, 4.5, 6.8)), stoneMat);
  tBase.position.y = 2.25;
  tBase.castShadow = true;
  tBase.receiveShadow = true;
  towerG.add(tBase);
  const tShaft = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(5.6, 12.5, 5.6)),
    trackMat(new THREE.MeshStandardMaterial({ color: 0xe6dfd3, roughness: 0.88 }))
  );
  tShaft.position.y = 10.5;
  tShaft.castShadow = true;
  towerG.add(tShaft);
  const tCollar = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(6.3, 0.7, 6.3)), stoneMat);
  tCollar.position.y = 16.9;
  towerG.add(tCollar);
  const tRoof = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(4.6, 4.8, 4)), roofSlate);
  tRoof.position.y = 19.65;
  tRoof.rotation.y = Math.PI / 4;
  tRoof.castShadow = true;
  towerG.add(tRoof);
  // Clock faces on 4 sides
  const clockCanvas = document.createElement('canvas');
  clockCanvas.width = 256;
  clockCanvas.height = 256;
  const cc = clockCanvas.getContext('2d')!;
  cc.fillStyle = '#f8f5ee';
  cc.beginPath();
  cc.arc(128, 128, 118, 0, Math.PI * 2);
  cc.fill();
  cc.strokeStyle = '#2d3740';
  cc.lineWidth = 14;
  cc.stroke();
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    cc.beginPath();
    cc.moveTo(128 + Math.cos(a) * 84, 128 + Math.sin(a) * 84);
    cc.lineTo(128 + Math.cos(a) * 102, 128 + Math.sin(a) * 102);
    cc.lineWidth = i % 3 === 0 ? 9 : 4;
    cc.stroke();
  }
  cc.beginPath();
  cc.moveTo(128, 128);
  cc.lineTo(128, 62);
  cc.lineWidth = 10;
  cc.stroke();
  cc.beginPath();
  cc.moveTo(128, 128);
  cc.lineTo(176, 148);
  cc.lineWidth = 8;
  cc.stroke();
  const clockTex = new THREE.CanvasTexture(clockCanvas);
  clockTex.colorSpace = THREE.SRGBColorSpace;
  disposables.push(clockTex);
  const clockMat = trackMat(new THREE.MeshStandardMaterial({ map: clockTex, roughness: 0.35 }));
  const faceGeo = trackGeo(new THREE.CircleGeometry(1.55, 24));
  const faceOffsets: [number, number, number, number][] = [
    [0, 14.1, 2.84, 0],
    [0, 14.1, -2.84, Math.PI],
    [2.84, 14.1, 0, Math.PI / 2],
    [-2.84, 14.1, 0, -Math.PI / 2],
  ];
  faceOffsets.forEach(([fx, fy, fz, ry]) => {
    const face = new THREE.Mesh(faceGeo, clockMat);
    face.position.set(fx, fy, fz);
    face.rotation.y = ry;
    towerG.add(face);
  });
  // Spinning golden weathervane at peak
  const vane = new THREE.Group();
  vane.position.y = 22.4;
  const vBar = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(1.9, 0.14, 0.08)),
    trackMat(new THREE.MeshStandardMaterial({ color: 0xd9a845, metalness: 0.85, roughness: 0.25 }))
  );
  vane.add(vBar);
  towerG.add(vane);
  windmillBlades = vane;
  scene.add(towerG);
  addBoxCollider(16.5, -16.5, 6.8, 6.8, 0.45);

  // Market buildings
  buildHouse({
    x: 47,
    z: -49,
    w: 16,
    d: 11,
    h: 7.4,
    rotY: 0,
    wallColor: '#ead9be',
    shutterColor: '#3a6b63',
    roofMat: roofTerracotta,
    roofType: 'gable',
    hasShopfront: true,
    awningColor: 0x0d7a73,
    signText: 'MERCADO LOCAL',
    signBg: '#1c4d49',
    hasBalcony: true,
  });
  buildHouse({
    x: 24,
    z: -50,
    w: 13,
    d: 10,
    h: 6.8,
    rotY: 0,
    wallColor: '#e6cfc0',
    shutterColor: '#6f4239',
    roofMat: roofSlate,
    roofType: 'hip',
    hasShopfront: true,
    awningColor: 0xb63b36,
    signText: 'CAFÉ SOL',
    signBg: '#6b2c29',
  });
  buildHouse({
    x: 52,
    z: -24,
    w: 10,
    d: 14,
    h: 6.5,
    rotY: -Math.PI / 2,
    wallColor: '#dce3dc',
    shutterColor: '#415c4a',
    roofMat: roofSage,
    roofType: 'gable',
    hasShopfront: true,
    awningColor: 0xc7831c,
    signText: 'FRUTERÍA',
    signBg: '#7a5216',
  });

  // Colorful open-air Market Stalls in the NE plaza
  const stallColors = [0x2858a8, 0xc7831c, 0x0d7a73, 0xb63b36];
  const stallPositions: [number, number, number][] = [
    [25, -30, 0],
    [33, -30, 0],
    [41, -30, 0],
    [29, -39, Math.PI],
    [39, -39, Math.PI],
  ];
  stallPositions.forEach(([sx, sz, ry], idx) => {
    const sg = new THREE.Group();
    sg.position.set(sx, 0.09, sz);
    sg.rotation.y = ry;
    const counter = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(3.4, 1.0, 1.35)), woodMat);
    counter.position.y = 0.5;
    counter.castShadow = true;
    sg.add(counter);
    for (const px of [-1.55, 1.55]) {
      const post = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.12, 2.55, 0.12)), woodMat);
      post.position.set(px, 1.275, -0.5);
      sg.add(post);
      const postF = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.12, 2.35, 0.12)), woodMat);
      postF.position.set(px, 1.175, 0.5);
      sg.add(postF);
    }
    const canopyMat = trackMat(new THREE.MeshStandardMaterial({ color: stallColors[idx % stallColors.length], roughness: 0.78 }));
    const canopy = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(3.8, 0.16, 2.15)), canopyMat);
    canopy.position.set(0, 2.48, 0.08);
    canopy.rotation.x = 0.15;
    canopy.castShadow = true;
    sg.add(canopy);
    // Produce crates
    const produceColors = [0xe07a2c, 0x5ea344, 0xe8c338];
    for (let c = -1; c <= 1; c++) {
      const crate = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(0.85, 0.28, 0.75)),
        trackMat(new THREE.MeshStandardMaterial({ color: produceColors[(idx + c + 3) % 3], roughness: 0.8 }))
      );
      crate.position.set(c * 1.0, 1.12, 0.05);
      sg.add(crate);
    }
    scene.add(sg);
    addBoxCollider(sx, sz, 3.6, 1.6, 0.25);
  });

  // 5. NW BLOCK: PARQUE DEL LAGO (Pond, wooden dock/bridge, gazebo, picnic benches)
  const waterGeo = trackGeo(new THREE.CircleGeometry(14.5, 40));
  const waterMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0x3f97b0,
      roughness: 0.12,
      metalness: 0.1,
      clearcoat: 0.9,
      bumpMap: textures.waterNormalBump,
      bumpScale: 0.04,
    })
  );
  const waterMesh = new THREE.Mesh(waterGeo, waterMat);
  waterMesh.rotation.x = -Math.PI / 2;
  waterMesh.position.set(-37, 0.12, -37);
  waterMesh.scale.set(1.08, 0.82, 1);
  scene.add(waterMesh);
  addBoxCollider(-37, -37, 25, 19, -0.5);

  // Stone pond rim stones
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    const rx = -37 + Math.cos(a) * 15.8;
    const rz = -37 + Math.sin(a) * 12.1;
    const rock = new THREE.Mesh(trackGeo(new THREE.DodecahedronGeometry(0.7 + rand() * 0.5, 0)), stoneMat);
    rock.position.set(rx, 0.25, rz);
    rock.scale.set(1.4, 0.65, 1.1);
    rock.castShadow = true;
    scene.add(rock);
  }

  // Wooden dock extending over pond
  const dock = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(3.4, 0.22, 6.2)), woodMat);
  dock.position.set(-28, 0.26, -24.5);
  dock.castShadow = true;
  dock.receiveShadow = true;
  scene.add(dock);
  for (const px of [-1.45, 1.45]) {
    for (const pz of [-2.4, 0, 2.4]) {
      const post = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.11, 0.11, 0.85, 8)), woodMat);
      post.position.set(-28 + px, 0.38, -24.5 + pz);
      scene.add(post);
    }
  }

  // Park Gazebo (Quiosco del Parque)
  const gazebo = new THREE.Group();
  gazebo.position.set(-21, 0.1, -49);
  const gFloor = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(4.2, 4.4, 0.38, 8)), stoneMat);
  gFloor.position.y = 0.19;
  gFloor.receiveShadow = true;
  gazebo.add(gFloor);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const col = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.12, 0.14, 3.2, 8)), whiteTrimMat);
    col.position.set(Math.cos(a) * 3.5, 1.9, Math.sin(a) * 3.5);
    col.castShadow = true;
    gazebo.add(col);
  }
  const gRoof = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(4.8, 2.6, 8)), roofSage);
  gRoof.position.y = 4.7;
  gRoof.castShadow = true;
  gazebo.add(gRoof);
  scene.add(gazebo);
  addBoxCollider(-21, -49, 7.6, 7.6, 0.25);

  addBench(-24, -22, -Math.PI / 4);
  addBench(-48, -22, Math.PI / 5);
  addBench(-50, -49, Math.PI / 3);

  // 6. SW BLOCK: BARRIO DE LOS ARTESANOS (Cozy Townhouses & Shops)
  buildHouse({
    x: -22,
    z: 22,
    w: 11,
    d: 10,
    h: 7.4,
    rotY: Math.PI / 2,
    wallColor: '#e9d3b8',
    shutterColor: '#36584f',
    roofMat: roofTerracotta,
    roofType: 'gable',
    hasShopfront: true,
    awningColor: 0xb63b36,
    signText: 'PANADERÍA',
    signBg: '#6e2e2a',
    hasBalcony: true,
  });
  buildHouse({
    x: -22,
    z: 36,
    w: 11,
    d: 10,
    h: 8.1,
    rotY: Math.PI / 2,
    wallColor: '#d7e0e6',
    shutterColor: '#2d4661',
    roofMat: roofSlate,
    roofType: 'hip',
    hasShopfront: true,
    awningColor: 0x2858a8,
    signText: 'LIBRERÍA',
    signBg: '#203b66',
    hasBalcony: true,
  });
  buildHouse({
    x: -22,
    z: 50,
    w: 11,
    d: 10,
    h: 6.9,
    rotY: Math.PI / 2,
    wallColor: '#e2d8e8',
    shutterColor: '#564761',
    roofMat: roofOchre,
    roofType: 'gable',
    hasShopfront: true,
    awningColor: 0x4f7359,
    signText: 'FLORERÍA',
    signBg: '#36523e',
  });
  buildHouse({
    x: -48,
    z: 24,
    w: 13,
    d: 11,
    h: 7.2,
    rotY: Math.PI,
    wallColor: '#eadbc8',
    shutterColor: '#694e3f',
    roofMat: roofTerracotta,
    roofType: 'hip',
    hasChimney: true,
    hasBalcony: true,
  });
  buildHouse({
    x: -48,
    z: 44,
    w: 13,
    d: 13,
    h: 8.4,
    rotY: Math.PI / 2,
    wallColor: '#dfe3d4',
    shutterColor: '#3f5b49',
    roofMat: roofSage,
    roofType: 'gable',
    hasChimney: true,
    hasBalcony: true,
  });

  // 7. SE BLOCK: ZONA RESIDENCIAL (Houses with picket fences + Town School)
  buildHouse({
    x: 47,
    z: 22,
    w: 12,
    d: 10,
    h: 5.4,
    rotY: -Math.PI / 2,
    wallColor: '#efe9dc',
    shutterColor: '#355c7d',
    roofMat: roofSlate,
    roofType: 'gable',
    floors: 1,
    hasChimney: true,
  });
  buildHouse({
    x: 47,
    z: 44,
    w: 14,
    d: 11,
    h: 6.8,
    rotY: -Math.PI / 2,
    wallColor: '#ebd7c3',
    shutterColor: '#5a4337',
    roofMat: roofTerracotta,
    roofType: 'hip',
    hasChimney: true,
    signText: 'ESCUELA',
    signBg: '#2e4a69',
    hasShopfront: true,
  });
  buildHouse({
    x: 22,
    z: 50,
    w: 12,
    d: 10,
    h: 5.6,
    rotY: Math.PI,
    wallColor: '#dce5df',
    shutterColor: '#3e6253',
    roofMat: roofSage,
    roofType: 'gable',
    floors: 1,
    hasChimney: true,
  });
  buildHouse({
    x: 21,
    z: 23,
    w: 11,
    d: 10,
    h: 5.8,
    rotY: 0,
    wallColor: '#f0e2c9',
    shutterColor: '#785636',
    roofMat: roofOchre,
    roofType: 'hip',
    floors: 1,
    hasChimney: true,
  });

  // White picket fence accents in residential block
  const addFenceLine = (x1: number, z1: number, x2: number, z2: number) => {
    const dx = x2 - x1;
    const dz = z2 - z1;
    const len = Math.hypot(dx, dz);
    const angle = Math.atan2(dx, dz);
    const rail = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.1, 0.72, len)), whiteTrimMat);
    rail.position.set((x1 + x2) / 2, 0.45, (z1 + z2) / 2);
    rail.rotation.y = angle;
    rail.castShadow = true;
    scene.add(rail);
  };
  addFenceLine(12, 16, 28, 16);
  addFenceLine(39, 14, 55, 14);
  addFenceLine(14, 56, 32, 56);

  // Outer perimeter charming cottages around the ring road
  const outerCottages: [number, number, number, string, THREE.Material][] = [
    [-84, -46, Math.PI / 2, '#eee6d8', roofTerracotta],
    [-84, -18, Math.PI / 2, '#dce3e0', roofSlate],
    [-84, 24, Math.PI / 2, '#ecd8c4', roofOchre],
    [-84, 48, Math.PI / 2, '#dfe6dc', roofSage],
    [84, -48, -Math.PI / 2, '#e8dfd1', roofSlate],
    [84, -20, -Math.PI / 2, '#e8d2c3', roofTerracotta],
    [84, 24, -Math.PI / 2, '#d8e3e8', roofSlate],
    [84, 50, -Math.PI / 2, '#ebe1ca', roofOchre],
    [-46, -84, 0, '#e3e6dc', roofSage],
    [-16, -84, 0, '#eee2cf', roofTerracotta],
    [22, -84, 0, '#dce2e8', roofSlate],
    [50, -84, 0, '#ead8c5', roofOchre],
    [-46, 84, Math.PI, '#ecdcc8', roofTerracotta],
    [-16, 84, Math.PI, '#d8e3df', roofSage],
    [22, 84, Math.PI, '#e8dfd5', roofOchre],
    [48, 84, Math.PI, '#e3d8e0', roofSlate],
  ];
  outerCottages.forEach(([ox, oz, ry, col, rMat]) => {
    buildHouse({
      x: ox,
      z: oz,
      w: 11 + rand() * 3,
      d: 9.5 + rand() * 2,
      h: 5.2 + rand() * 2.2,
      rotY: ry,
      wallColor: col,
      roofMat: rMat,
      roofType: rand() > 0.5 ? 'gable' : 'hip',
      floors: 1,
      hasChimney: rand() > 0.4,
    });
  });

  // Street lamps along avenues
  for (let i = -54; i <= 54; i += 27) {
    if (Math.abs(i) < 12) continue;
    addLamp(7.2, i);
    addLamp(-7.2, i);
    addLamp(i, 7.2);
    addLamp(i, -7.2);
  }
  for (const r of [-OUTER_ROAD, OUTER_ROAD]) {
    for (let i = -48; i <= 48; i += 32) {
      addLamp(r + (r > 0 ? -7 : 7), i);
      addLamp(i, r + (r > 0 ? -7 : 7));
    }
  }

  // 8. Instanced Stylized Trees (Round Canopies + Cypress Groves)
  const treeSpots: { x: number; z: number; scale: number; kind: 'round' | 'cypress' }[] = [];

  // Park trees
  const parkCoords: [number, number][] = [
    [-18, -22], [-14, -34], [-14, -46], [-56, -18], [-56, -34],
    [-55, -50], [-42, -55], [-29, -56], [-48, -14], [-34, -14],
    [-52, -26], [-21, -15],
  ];
  parkCoords.forEach(([x, z]) => treeSpots.push({ x, z, scale: 0.9 + rand() * 0.4, kind: 'round' }));

  // Avenue & neighborhood accent trees
  const accentCoords: [number, number][] = [
    [13, 34], [34, 14], [34, 34], [55, 34], [55, 55],
    [-35, 16], [-35, 55], [-56, 34], [-56, 14],
    [14, -34], [48, -14], [34, -54], [56, -38],
  ];
  accentCoords.forEach(([x, z]) => treeSpots.push({ x, z, scale: 0.8 + rand() * 0.35, kind: rand() > 0.35 ? 'round' : 'cypress' }));

  // Outer ring forest grove perimeter (rich natural boundary fading to fog!)
  for (let i = 0; i < 160; i++) {
    const a = rand() * Math.PI * 2;
    const dist = 94 + rand() * 72;
    const x = Math.cos(a) * dist;
    const z = Math.sin(a) * dist;
    // keep road intersections clear
    if (Math.abs(x) < 10 && Math.abs(z) < 98) continue;
    if (Math.abs(z) < 10 && Math.abs(x) < 98) continue;
    treeSpots.push({ x, z, scale: 0.95 + rand() * 0.75, kind: rand() > 0.28 ? 'round' : 'cypress' });
  }

  const trunkGeo = trackGeo(new THREE.CylinderGeometry(0.22, 0.34, 2.7, 7));
  const trunkMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x6b4f39, roughness: 0.94 }));
  const canopyRoundGeo = trackGeo(new THREE.DodecahedronGeometry(2.1, 1));
  const canopyCypressGeo = trackGeo(new THREE.ConeGeometry(1.15, 5.6, 8));
  const foliageMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.86 }));

  const roundTrees = treeSpots.filter((t) => t.kind === 'round');
  const cypressTrees = treeSpots.filter((t) => t.kind === 'cypress');

  const trunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, treeSpots.length);
  trunkInst.castShadow = true;
  trunkInst.receiveShadow = true;
  const roundInst = new THREE.InstancedMesh(canopyRoundGeo, foliageMat, roundTrees.length);
  roundInst.castShadow = true;
  roundInst.receiveShadow = true;
  const cypressInst = new THREE.InstancedMesh(canopyCypressGeo, foliageMat, cypressTrees.length);
  cypressInst.castShadow = true;
  cypressInst.receiveShadow = true;

  const dummy = new THREE.Object3D();
  const cColor = new THREE.Color();
  const leafPalette = [0x4c8244, 0x5c944c, 0x3f703d, 0x6c9c51, 0x528052];

  let rIdx = 0;
  let cIdx = 0;
  treeSpots.forEach((t, i) => {
    dummy.position.set(t.x, 1.3 * t.scale, t.z);
    dummy.rotation.set(0, rand() * Math.PI * 2, 0);
    dummy.scale.set(t.scale, t.scale, t.scale);
    dummy.updateMatrix();
    trunkInst.setMatrixAt(i, dummy.matrix);

    // Register trunk collider for tree crash detection
    const trunkSize = 0.68 * t.scale;
    addBoxCollider(t.x, t.z, trunkSize, trunkSize, 0.08, 'tree', `tree-${i}`);

    cColor.setHex(leafPalette[Math.floor(rand() * leafPalette.length)]);
    if (t.kind === 'round') {
      dummy.position.set(t.x, 3.8 * t.scale, t.z);
      dummy.scale.set(t.scale * (0.9 + rand() * 0.25), t.scale * (0.85 + rand() * 0.25), t.scale * (0.9 + rand() * 0.25));
      dummy.updateMatrix();
      roundInst.setMatrixAt(rIdx, dummy.matrix);
      roundInst.setColorAt(rIdx, cColor);
      rIdx++;
    } else {
      dummy.position.set(t.x, 4.4 * t.scale, t.z);
      dummy.scale.set(t.scale * 0.92, t.scale * (0.95 + rand() * 0.35), t.scale * 0.92);
      dummy.updateMatrix();
      cypressInst.setMatrixAt(cIdx, dummy.matrix);
      cypressInst.setColorAt(cIdx, cColor);
      cIdx++;
    }
  });
  trunkInst.instanceMatrix.needsUpdate = true;
  roundInst.instanceMatrix.needsUpdate = true;
  if (roundInst.instanceColor) roundInst.instanceColor.needsUpdate = true;
  cypressInst.instanceMatrix.needsUpdate = true;
  if (cypressInst.instanceColor) cypressInst.instanceColor.needsUpdate = true;
  trunkInst.computeBoundingSphere();
  roundInst.computeBoundingSphere();
  cypressInst.computeBoundingSphere();
  scene.add(trunkInst, roundInst, cypressInst);

  // 9. Drifting Fluffy Clouds
  const clouds: { group: THREE.Group; speed: number }[] = [];
  const cloudMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.96, metalness: 0 }));
  const puffGeo = trackGeo(new THREE.SphereGeometry(1, 10, 8));
  for (let i = 0; i < 16; i++) {
    const cg = new THREE.Group();
    const puffs = 3 + Math.floor(rand() * 3);
    for (let p = 0; p < puffs; p++) {
      const m = new THREE.Mesh(puffGeo, cloudMat);
      const sx = 5 + rand() * 5;
      m.position.set((p - puffs / 2) * 5.2, rand() * 1.8, (rand() - 0.5) * 3.5);
      m.scale.set(sx, 2.5 + rand() * 1.6, 3.8 + rand() * 2.5);
      cg.add(m);
    }
    cg.position.set((rand() - 0.5) * 280, 44 + rand() * 18, (rand() - 0.5) * 280);
    scene.add(cg);
    clouds.push({ group: cg, speed: 1.4 + rand() * 1.8 });
  }

  // 10. Friendly Ambient Cars cruising the outer loop (±OUTER_ROAD)
  const carColors = [0x3d739e, 0xd4a43c, 0xc2544b];
  const cars: MovingCar[] = [];
  const wheelGeo = trackGeo(new THREE.CylinderGeometry(0.36, 0.36, 0.24, 14));
  wheelGeo.rotateZ(Math.PI / 2);
  const tireMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x222629, roughness: 0.88 }));
  const glassMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x5c7c94, roughness: 0.15, metalness: 0.35 }));
  const headLightMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xfff6d4, emissive: 0xffdf99, emissiveIntensity: 0.5 }));
  const tailLightMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xde3b33, emissive: 0xb5241e, emissiveIntensity: 0.4 }));

  carColors.forEach((col, i) => {
    const cg = new THREE.Group();
    const paint = trackMat(
      new THREE.MeshPhysicalMaterial({ color: col, roughness: 0.35, metalness: 0.22, clearcoat: 0.8 })
    );
    const chassis = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.9, 0.65, 3.9)), paint);
    chassis.position.y = 0.58;
    chassis.castShadow = true;
    cg.add(chassis);
    const cabin = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.68, 0.58, 2.05)), paint);
    cabin.position.set(0, 1.15, -0.18);
    cabin.castShadow = true;
    cg.add(cabin);
    const wind = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.72, 0.44, 1.85)), glassMat);
    wind.position.set(0, 1.14, -0.18);
    cg.add(wind);

    for (const lx of [-0.62, 0.62]) {
      const hl = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.28, 0.18, 0.08)), headLightMat);
      hl.position.set(lx, 0.64, 1.96);
      cg.add(hl);
      const tl = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.28, 0.16, 0.08)), tailLightMat);
      tl.position.set(lx, 0.64, -1.96);
      cg.add(tl);
    }

    const wheels: THREE.Mesh[] = [];
    for (const [wx, wz] of [
      [-0.95, 1.2],
      [0.95, 1.2],
      [-0.95, -1.2],
      [0.95, -1.2],
    ]) {
      const w = new THREE.Mesh(wheelGeo, tireMat);
      w.position.set(wx, 0.36, wz);
      w.castShadow = true;
      cg.add(w);
      wheels.push(w);
    }
    scene.add(cg);
    cars.push({
      group: cg,
      wheels,
      progress: i / carColors.length,
      speed: 7.2 + (i % 2) * 1.4,
      laneOffset: i % 2 === 0 ? 2.4 : -2.4,
      direction: i % 2 === 0 ? 1 : -1,
    });
  });

  // 11. Strolling Pedestrians
  const pedestrians: Pedestrian[] = [];
  const shirtPalette = [0xc95f4e, 0x3f789c, 0xd4a448, 0x5c8a66, 0x7c628f];
  const skinMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xe3b896, roughness: 0.75 }));
  const pantsMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x33414f, roughness: 0.85 }));

  const pedPaths: [number, number, number, number][] = [
    [-16, 15, 16, 15],
    [15, -16, 15, 16],
    [-15, -16, 15, -16],
    [-16, 14, -16, -14],
    [-14, 18, -14, 52],
    [14, -52, 14, -22],
    [18, -15, 48, -15],
    [-46, -16, -20, -16],
  ];
  pedPaths.forEach(([sx, sz, ex, ez], i) => {
    const pg = new THREE.Group();
    const shirtMat = trackMat(new THREE.MeshStandardMaterial({ color: shirtPalette[i % shirtPalette.length], roughness: 0.85 }));
    const torso = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.42, 0.58, 0.24)), shirtMat);
    torso.position.y = 1.12;
    torso.castShadow = true;
    pg.add(torso);
    const head = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.18, 10, 8)), skinMat);
    head.position.y = 1.62;
    head.castShadow = true;
    pg.add(head);
    const legGeo = trackGeo(new THREE.BoxGeometry(0.14, 0.72, 0.16));
    const leftLeg = new THREE.Mesh(legGeo, pantsMat);
    leftLeg.position.set(-0.11, 0.42, 0);
    pg.add(leftLeg);
    const rightLeg = new THREE.Mesh(legGeo, pantsMat);
    rightLeg.position.set(0.11, 0.42, 0);
    pg.add(rightLeg);
    const armGeo = trackGeo(new THREE.BoxGeometry(0.11, 0.52, 0.12));
    const leftArm = new THREE.Mesh(armGeo, shirtMat);
    leftArm.position.set(-0.28, 1.1, 0);
    pg.add(leftArm);
    const rightArm = new THREE.Mesh(armGeo, shirtMat);
    rightArm.position.set(0.28, 1.1, 0);
    pg.add(rightArm);

    scene.add(pg);
    pedestrians.push({
      group: pg,
      leftLeg,
      rightLeg,
      leftArm,
      rightArm,
      startX: sx,
      startZ: sz,
      endX: ex,
      endZ: ez,
      t: rand(),
      dir: i % 2 === 0 ? 1 : -1,
      speed: 1.15 + rand() * 0.45,
      phase: rand() * Math.PI * 2,
    });
  });

  // Helper to sample perimeter loop coordinates
  const sampleLoop = (p: number, offset: number, outPos: THREE.Vector3): number => {
    const r = OUTER_ROAD + offset;
    const u = ((p % 1) + 1) % 1;
    const side = u * 4;
    if (side < 1) {
      outPos.set(-r + side * 2 * r, 0.03, r);
      return Math.PI / 2;
    } else if (side < 2) {
      outPos.set(r, 0.03, r - (side - 1) * 2 * r);
      return Math.PI;
    } else if (side < 3) {
      outPos.set(r - (side - 2) * 2 * r, 0.03, -r);
      return -Math.PI / 2;
    } else {
      outPos.set(-r, 0.03, -r + (side - 3) * 2 * r);
      return 0;
    }
  };

  const _carPos = new THREE.Vector3();

  const update = (dt: number, elapsed: number, playerX: number, playerZ: number, visitedIds: Set<string>) => {
    // Ripple water textures
    textures.waterNormalBump.offset.x = (elapsed * 0.03) % 1;
    textures.waterNormalBump.offset.y = (elapsed * 0.02) % 1;

    // Fountain arcs
    for (const d of fountainDrops) {
      const cycle = ((elapsed * d.speed + d.phase) % (Math.PI * 2)) / (Math.PI * 2);
      const rad = 0.25 + cycle * d.radius;
      const y = 2.6 + Math.sin(cycle * Math.PI) * 1.45 - cycle * 1.75;
      d.mesh.position.set(Math.cos(d.angle) * rad, Math.max(0.75, y), Math.sin(d.angle) * rad);
    }

    // Drifting clouds
    for (const c of clouds) {
      c.group.position.x += c.speed * dt;
      if (c.group.position.x > 160) c.group.position.x = -160;
    }

    // Weathervane gentle turn
    if (windmillBlades) {
      windmillBlades.rotation.y = Math.sin(elapsed * 0.45) * 0.8 + elapsed * 0.12;
    }

    // District beacon ring gentle breathing fade for unvisited districts
    for (const [id, ring] of beaconRings.entries()) {
      const visited = visitedIds.has(id);
      ring.visible = !visited;
      if (!visited) {
        const s = 1 + Math.sin(elapsed * 2.2) * 0.1;
        ring.scale.set(s, s, 1);
      }
    }

    // Outer loop cars with courtesy braking around player
    const loopLen = OUTER_ROAD * 8;
    for (const car of cars) {
      sampleLoop(car.progress, car.laneOffset, _carPos);
      const distToPlayer = Math.hypot(_carPos.x - playerX, _carPos.z - playerZ);
      const speedFactor = distToPlayer < 8.5 ? 0 : distToPlayer < 13 ? 0.35 : 1;
      car.progress += (car.direction * car.speed * speedFactor * dt) / loopLen;
      const heading = sampleLoop(car.progress, car.laneOffset, _carPos);
      car.group.position.copy(_carPos);
      car.group.rotation.y = car.direction === 1 ? heading : heading + Math.PI;
      for (const w of car.wheels) {
        w.rotation.x += car.speed * speedFactor * dt * 2.6;
      }
    }

    // Pedestrians strolling
    for (const p of pedestrians) {
      const segLen = Math.hypot(p.endX - p.startX, p.endZ - p.startZ);
      p.t += (p.dir * p.speed * dt) / segLen;
      if (p.t >= 1) {
        p.t = 1;
        p.dir = -1;
      } else if (p.t <= 0) {
        p.t = 0;
        p.dir = 1;
      }
      const px = THREE.MathUtils.lerp(p.startX, p.endX, p.t);
      const pz = THREE.MathUtils.lerp(p.startZ, p.endZ, p.t);
      p.group.position.set(px, 0.09, pz);
      const ang = Math.atan2(
        (p.endX - p.startX) * p.dir,
        (p.endZ - p.startZ) * p.dir
      );
      p.group.rotation.y = ang;
      const swing = Math.sin(elapsed * 5.2 + p.phase) * 0.42;
      p.leftLeg.rotation.x = swing;
      p.rightLeg.rotation.x = -swing;
      p.leftArm.rotation.x = -swing * 0.7;
      p.rightArm.rotation.x = swing * 0.7;
    }
  };

  const setNightGlow = (amount: number) => {
    lampBulbMat.emissiveIntensity = 0.16 + amount * 1.45;
  };

  return {
    colliders,
    districts,
    streetLampBulbs,
    fountainDrops,
    clouds,
    cars,
    pedestrians,
    waterMesh,
    windmillBlades,
    beaconRings,
    update,
    setNightGlow,
    dispose: () => {
      disposables.forEach((d) => d.dispose());
    },
  };
}

export { TOWN_LIMIT };
