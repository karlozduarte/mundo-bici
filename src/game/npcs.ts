import * as THREE from 'three';
import type { NpcHudItem, NpcId, NpcMood } from './types';

interface NpcEncounter {
  type: 'approach' | 'collision';
  speedKmh: number;
  atElapsed: number;
}

interface NpcChatTurn {
  role: 'player' | 'npc';
  text: string;
  atElapsed: number;
}

interface NpcConfig {
  id: NpcId;
  name: string;
  shirtColor: number;
  pantsColor: number;
  hairColor: number;
  accentColor: number;
  hatColor?: number;
  hasSunhat?: boolean;
  baseSpeed: number;
  initialEnergy: number;
  initialMood: NpcMood;
  waypoints: [number, number][];
}

interface NpcEntity {
  config: NpcConfig;
  group: THREE.Group;
  ring: THREE.Mesh;
  leftLeg: THREE.Mesh;
  rightLeg: THREE.Mesh;
  leftArm: THREE.Mesh;
  rightArm: THREE.Mesh;
  waypointIndex: number;
  walkPhase: number;
  energy: number;
  mood: NpcMood;
  restingTimer: number;
  chatTimer: number;
  chatPartnerId: NpcId | null;
  lastPeerChatAt: number;
  lastPeerSummary: string;
  playerInsideRadius: boolean;
  lastApproachCallAt: number;
  lastCollisionCallAt: number;
  encounters: NpcEncounter[];
  chatMemory: NpcChatTurn[];
  bubbleText: string | null;
  bubbleLoading: boolean;
  bubbleError: string | null;
  bubbleKind: 'player' | 'peer' | null;
  bubbleTimer: number;
  requestSeq: number;
  screenX: number;
  screenY: number;
  visible: boolean;
  socialStopActive: boolean;
  socialSuppressedUntilExit: boolean;
  socialStartedBeyondResume: boolean;
  lastPlayerTypingAt: number;
  followingPlayer: boolean;
  ridingBike: boolean;
}

const NPC_CONFIGS: NpcConfig[] = [
  {
    id: 'sofia',
    name: 'Sofía',
    shirtColor: 0x0d7a73,
    pantsColor: 0x3b4856,
    hairColor: 0x5c3824,
    accentColor: 0xf4e8d1,
    baseSpeed: 0.95,
    initialEnergy: 84,
    initialMood: 'alegre',
    // Loops around Plaza Mayor fountain & East avenue toward the market
    waypoints: [
      [7.8, 12.5],
      [12.5, 4.5],
      [12.5, -10.5],
      [4.5, -12.5],
      [-5.5, -12.5],
      [-7.5, 2.5],
      [-6.5, 13.5],
    ],
  },
  {
    id: 'mateo',
    name: 'Mateo',
    shirtColor: 0xc7831c,
    pantsColor: 0x455442,
    hairColor: 0x2f2620,
    accentColor: 0xe6dac5,
    hatColor: 0x323b42,
    baseSpeed: 0.82,
    initialEnergy: 68,
    initialMood: 'tranquilo',
    // Walks Plaza Mayor South edge & Artisan street
    waypoints: [
      [-10.5, 12.5],
      [-3.5, 13.5],
      [9.5, 13.5],
      [13.0, 22.0],
      [-12.5, 22.0],
      [-13.5, 5.0],
      [-12.0, -5.0],
    ],
  },
  {
    id: 'clara',
    name: 'Clara',
    shirtColor: 0xb85648,
    pantsColor: 0x4e6656,
    hairColor: 0x6b3e26,
    accentColor: 0xf6eedf,
    hasSunhat: true,
    baseSpeed: 1.05,
    initialEnergy: 92,
    initialMood: 'curioso',
    // Walks Plaza Mayor North edge toward the park
    waypoints: [
      [-12.5, -12.5],
      [-2.5, -11.5],
      [8.5, -11.5],
      [12.0, 7.5],
      [5.5, 13.0],
      [-6.5, 10.5],
      [-13.5, -2.5],
    ],
  },
];

const PEER_LINES: Record<string, [string, string]> = {
  'sofia-mateo': [
    '¡Mateo! Te guardé un café recién hecho.',
    'Gracias Sofía, me hace falta para la tarde.',
  ],
  'sofia-clara': [
    '¡Clara! Qué bonitas están las flores de la plaza.',
    '¡Sí! Con este sol florecieron rapidísimo.',
  ],
  'mateo-clara': [
    'Clara, revisé los bancos del parque esta mañana.',
    '¡Genial Mateo! Los vecinos te lo agradecen mucho.',
  ],
};

const LOCAL_GREETINGS: Record<
  NpcId,
  { friendly: string[]; tired: string[]; afterCrash: string[] }
> = {
  sofia: {
    friendly: [
      '¡Hola! Qué lindo día para pasear en bici.',
      '¡Buenas! Cuando quieras te preparo un café en Café Sol.',
      '¡Hola! Si quieres charlar, escríbeme abajo.',
    ],
    tired: [
      'Hola... hoy estuve todo el día en la cafetería, qué cansancio.',
      '¡Buenas! Necesito un respiro y otro cafecito.',
    ],
    afterCrash: [
      '¡Ey! Todavía me acuerdo del golpe, maneja con cuidado.',
      'Hola... por favor frena un poco al pasar cerca.',
    ],
  },
  mateo: {
    friendly: [
      '¡Qué tal! Recuerda ir tranquilo por la plaza.',
      'Buenas tardes. Bonita bicicleta traes hoy.',
      'Hola vecino, ¿en qué te puedo ayudar?',
    ],
    tired: [
      'Buenas... estoy agotado de trabajar la madera.',
      'Hola, hoy ya no me quedan muchas fuerzas.',
    ],
    afterCrash: [
      'Oye, ten más cuidado esta vez, todavía me duele el susto.',
      'Más despacio por aquí, ¿sí?',
    ],
  },
  clara: {
    friendly: [
      '¡Hola! Las flores del parque están preciosas hoy.',
      '¡Qué alegría verte! ¿Vienes a dar una vuelta por el lago?',
      '¡Buenas! Qué tranquilo se siente el barrio hoy.',
    ],
    tired: [
      'Hola... caminé demasiado revisando los árboles.',
      '¡Buenas! Me vendría bien sentarme un rato a la sombra.',
    ],
    afterCrash: [
      '¡Hola! Cuidado con los peatones, la última vez me asustaste mucho.',
      'Por favor reduce la velocidad cuando te acerques.',
    ],
  },
};

const LOCAL_COLLISION_LINES: Record<NpcId, { hard: string[]; soft: string[] }> = {
  sofia: {
    hard: [
      '¡Ay! ¡Casi tiro las tazas, ibas rapidísimo!',
      '¡Uy! Por favor baja la velocidad en la plaza.',
    ],
    soft: [
      '¡Ay! Qué susto me diste con la bici.',
      '¡Cuidado! Casi nos tropezamos.',
    ],
  },
  mateo: {
    hard: [
      '¡Ey! El límite en la ciudad es 15 km/h, ¡ten cuidado!',
      '¡Oye! Así no se maneja entre la gente.',
    ],
    soft: [
      '¡Cuidado por donde vas, vecino!',
      'Frena un poco cuando pases cerca.',
    ],
  },
  clara: {
    hard: [
      '¡Ay! ¡Qué golpe! Hay que respetar a los peatones.',
      '¡Por favor frena! Podrías lastimar a alguien.',
    ],
    soft: [
      '¡Uy! No te vi venir, maneja con calma.',
      '¡Cuidado! Casi pisamos las flores.',
    ],
  },
};

const LOCAL_CHAT_FALLBACKS: Record<NpcId, string[]> = {
  sofia: [
    '¡Qué gusto charlar contigo! Cuando gustes pasa por un café.',
    '¡Me alegra saludarte! Disfruta mucho el paseo por el barrio.',
    'Ahora estoy un poquito ocupada, pero seguimos platicando en un rato.',
  ],
  mateo: [
    'Entendido, vecino. Disfruta la ruta y respeta los 15 km/h.',
    'Qué bien que pasas a saludar. Seguimos charlando luego.',
    'Por aquí todo tranquilo en la plaza. ¡Buen paseo!',
  ],
  clara: [
    '¡Qué bonito escuchar eso! El parque está lleno de vida hoy.',
    'Gracias por saludar, cuida mucho las plantas al pasar.',
    'Me encanta verte por aquí. Hablamos mejor en un momento.',
  ],
};

const PLAYER_APPROACH_RADIUS = 5.0;
const PLAYER_SOCIAL_STOP_RADIUS = 6.0;
const PLAYER_SOCIAL_RESUME_RADIUS = 8.0;
const FOLLOW_STOP_DISTANCE = 3.0;
const DISMOUNT_MAX_SPEED_KMH = 1.2;
const NPC_RADIUS = 0.44;
const APPROACH_COOLDOWN_SEC = 10.5;
const COLLISION_COOLDOWN_SEC = 6.0;
const GLOBAL_API_COOLDOWN_SEC = 6.0;
const PEER_INTERACTION_RADIUS = 3.4;
const PEER_COOLDOWN_SEC = 18.0;

const _projVec = new THREE.Vector3();
const _worldPos = new THREE.Vector3();

function dampAngle(current: number, target: number, lambda: number, dt: number): number {
  const diff = Math.atan2(Math.sin(target - current), Math.cos(target - current));
  return current + diff * (1 - Math.exp(-lambda * dt));
}

export class NpcManager {
  private scene: THREE.Scene;
  private bikeMount: THREE.Object3D | null = null;
  private npcs: NpcEntity[] = [];
  private disposables: { dispose: () => void }[] = [];
  private lastGlobalApiCallAt = -Infinity;
  private elapsed = 0;
  private latestPlayerX = 0;
  private latestPlayerZ = 0;
  private latestPlayerHeading = 0;
  private latestPlayerSpeedKmh = 0;

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
      this.disposables.push(g);
      return g;
    };
    const trackMat = <T extends THREE.Material>(m: T): T => {
      this.disposables.push(m);
      return m;
    };

    const skinMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xe4b894, roughness: 0.72 }));
    const shoeMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x2c3035, roughness: 0.8 }));
    const strawMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xdfc184, roughness: 0.88 }));

    const legGeo = trackGeo(new THREE.BoxGeometry(0.16, 0.74, 0.18));
    const armGeo = trackGeo(new THREE.BoxGeometry(0.13, 0.56, 0.14));
    const shoeGeo = trackGeo(new THREE.BoxGeometry(0.17, 0.1, 0.25));
    const torsoGeo = trackGeo(new THREE.BoxGeometry(0.48, 0.64, 0.28));
    const headGeo = trackGeo(new THREE.SphereGeometry(0.21, 14, 12));
    const hairGeo = trackGeo(new THREE.SphereGeometry(0.22, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.56));
    const brimGeo = trackGeo(new THREE.CylinderGeometry(0.36, 0.36, 0.04, 16));
    const crownGeo = trackGeo(new THREE.CylinderGeometry(0.18, 0.21, 0.16, 12));
    const capGeo = trackGeo(new THREE.SphereGeometry(0.225, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.52));
    const visorGeo = trackGeo(new THREE.BoxGeometry(0.24, 0.03, 0.14));
    const badgeGeo = trackGeo(new THREE.RingGeometry(0.5, 0.62, 24));

    NPC_CONFIGS.forEach((cfg) => {
      const group = new THREE.Group();
      const [startX, startZ] = cfg.waypoints[0];
      group.position.set(startX, 0.09, startZ);

      const shirtMat = trackMat(new THREE.MeshStandardMaterial({ color: cfg.shirtColor, roughness: 0.82 }));
      const pantsMat = trackMat(new THREE.MeshStandardMaterial({ color: cfg.pantsColor, roughness: 0.88 }));
      const hairMat = trackMat(new THREE.MeshStandardMaterial({ color: cfg.hairColor, roughness: 0.86 }));
      const accentMat = trackMat(new THREE.MeshStandardMaterial({ color: cfg.accentColor, roughness: 0.78 }));

      // Subtle ground ring in character's signature color so NPCs stand out clearly
      const ringMat = trackMat(
        new THREE.MeshBasicMaterial({
          color: cfg.shirtColor,
          transparent: true,
          opacity: 0.42,
          side: THREE.DoubleSide,
          depthWrite: false,
        })
      );
      const ring = new THREE.Mesh(badgeGeo, ringMat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.04;
      group.add(ring);

      // Torso + vest/apron accent
      const torso = new THREE.Mesh(torsoGeo, shirtMat);
      torso.position.y = 1.15;
      torso.castShadow = true;
      group.add(torso);

      const scarf = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.32, 0.14, 0.3)), accentMat);
      scarf.position.set(0, 1.44, 0);
      group.add(scarf);

      // Head + hair + distinctive hat
      const head = new THREE.Mesh(headGeo, skinMat);
      head.position.y = 1.72;
      head.castShadow = true;
      group.add(head);

      const hair = new THREE.Mesh(hairGeo, hairMat);
      hair.position.y = 1.76;
      group.add(hair);

      if (cfg.hasSunhat) {
        const brim = new THREE.Mesh(brimGeo, strawMat);
        brim.position.y = 1.88;
        brim.castShadow = true;
        group.add(brim);
        const crown = new THREE.Mesh(crownGeo, strawMat);
        crown.position.y = 1.97;
        group.add(crown);
      } else if (cfg.hatColor !== undefined) {
        const capMat = trackMat(new THREE.MeshStandardMaterial({ color: cfg.hatColor, roughness: 0.76 }));
        const cap = new THREE.Mesh(capGeo, capMat);
        cap.position.y = 1.78;
        group.add(cap);
        const visor = new THREE.Mesh(visorGeo, capMat);
        visor.position.set(0, 1.8, 0.22);
        group.add(visor);
      } else {
        const bun = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.11, 10, 8)), hairMat);
        bun.position.set(0, 1.8, -0.2);
        group.add(bun);
      }

      // Legs
      const leftLeg = new THREE.Mesh(legGeo, pantsMat);
      leftLeg.position.set(-0.12, 0.44, 0);
      leftLeg.castShadow = true;
      const leftShoe = new THREE.Mesh(shoeGeo, shoeMat);
      leftShoe.position.set(0, -0.35, 0.04);
      leftLeg.add(leftShoe);
      group.add(leftLeg);

      const rightLeg = new THREE.Mesh(legGeo, pantsMat);
      rightLeg.position.set(0.12, 0.44, 0);
      rightLeg.castShadow = true;
      const rightShoe = new THREE.Mesh(shoeGeo, shoeMat);
      rightShoe.position.set(0, -0.35, 0.04);
      rightLeg.add(rightShoe);
      group.add(rightLeg);

      // Arms
      const leftArm = new THREE.Mesh(armGeo, shirtMat);
      leftArm.position.set(-0.32, 1.14, 0);
      leftArm.castShadow = true;
      group.add(leftArm);

      const rightArm = new THREE.Mesh(armGeo, shirtMat);
      rightArm.position.set(0.32, 1.14, 0);
      rightArm.castShadow = true;
      group.add(rightArm);

      scene.add(group);

      this.npcs.push({
        config: cfg,
        group,
        ring,
        leftLeg,
        rightLeg,
        leftArm,
        rightArm,
        waypointIndex: 1,
        walkPhase: Math.random() * Math.PI * 2,
        energy: cfg.initialEnergy,
        mood: cfg.initialMood,
        restingTimer: 0,
        chatTimer: 0,
        chatPartnerId: null,
        lastPeerChatAt: -Infinity,
        lastPeerSummary: '',
        playerInsideRadius: false,
        lastApproachCallAt: -Infinity,
        lastCollisionCallAt: -Infinity,
        encounters: [],
        chatMemory: [],
        bubbleText: null,
        bubbleLoading: false,
        bubbleError: null,
        bubbleKind: null,
        bubbleTimer: 0,
        requestSeq: 0,
        screenX: 0,
        screenY: 0,
        visible: false,
        socialStopActive: false,
        socialSuppressedUntilExit: false,
        socialStartedBeyondResume: false,
        lastPlayerTypingAt: -Infinity,
        followingPlayer: false,
        ridingBike: false,
      });
    });
  }

  public setBikeMount(mount: THREE.Object3D) {
    this.bikeMount = mount;
  }

  public getRadius(): number {
    return NPC_RADIUS;
  }

  public getPositions(): { id: NpcId; x: number; z: number }[] {
    return this.npcs
      .filter((n) => !n.ridingBike)
      .map((n) => ({
        id: n.config.id,
        x: n.group.position.x,
        z: n.group.position.z,
      }));
  }

  public pushOut(id: NpcId, newX: number, newZ: number) {
    // Keep NPC upright and unaffected so bike continues smoothly past
    void id;
    void newX;
    void newZ;
  }

  public reset() {
    this.lastGlobalApiCallAt = -Infinity;
    this.npcs.forEach((npc) => {
      if (npc.ridingBike) {
        this.dismountNpcToWorld(npc, npc.config.waypoints[0][0], npc.config.waypoints[0][1]);
      }
      const [sx, sz] = npc.config.waypoints[0];
      npc.group.position.set(sx, 0.09, sz);
      npc.group.rotation.set(0, 0, 0);
      npc.ring.visible = true;
      npc.leftLeg.position.y = 0.44;
      npc.rightLeg.position.y = 0.44;
      npc.leftLeg.rotation.set(0, 0, 0);
      npc.rightLeg.rotation.set(0, 0, 0);
      npc.leftArm.rotation.set(0, 0, 0);
      npc.rightArm.rotation.set(0, 0, 0);
      npc.waypointIndex = 1;
      npc.energy = npc.config.initialEnergy;
      npc.mood = npc.config.initialMood;
      npc.restingTimer = 0;
      npc.chatTimer = 0;
      npc.chatPartnerId = null;
      npc.lastPeerChatAt = -Infinity;
      npc.lastPeerSummary = '';
      npc.playerInsideRadius = false;
      npc.lastApproachCallAt = -Infinity;
      npc.lastCollisionCallAt = -Infinity;
      npc.encounters = [];
      npc.chatMemory = [];
      npc.bubbleText = null;
      npc.bubbleLoading = false;
      npc.bubbleError = null;
      npc.bubbleKind = null;
      npc.bubbleTimer = 0;
      npc.requestSeq += 1;
      npc.socialStopActive = false;
      npc.socialSuppressedUntilExit = false;
      npc.socialStartedBeyondResume = false;
      npc.lastPlayerTypingAt = -Infinity;
      npc.followingPlayer = false;
      npc.ridingBike = false;
    });
  }

  private mountNpcOnBike(npc: NpcEntity): boolean {
    if (!this.bikeMount) return false;
    if (this.npcs.some((n) => n.ridingBike && n.config.id !== npc.config.id)) {
      return false;
    }
    this.bikeMount.add(npc.group);
    npc.group.position.set(0, 0.04, 0.72);
    npc.group.rotation.set(0, Math.PI, 0);
    npc.ring.visible = false;
    // Seated comfortably on the rear rack facing forward alongside the cyclist
    npc.leftLeg.position.y = 0.62;
    npc.rightLeg.position.y = 0.62;
    npc.leftLeg.rotation.set(-1.05, 0, -0.24);
    npc.rightLeg.rotation.set(-1.05, 0, 0.24);
    npc.leftArm.rotation.set(-0.75, 0, 0.14);
    npc.rightArm.rotation.set(-0.75, 0, -0.14);
    npc.ridingBike = true;
    npc.followingPlayer = false;
    npc.socialStopActive = false;
    npc.socialSuppressedUntilExit = false;
    npc.chatTimer = 0;
    npc.chatPartnerId = null;
    npc.restingTimer = 0;
    return true;
  }

  private dismountNpcToWorld(npc: NpcEntity, x: number, z: number) {
    this.scene.add(npc.group);
    npc.group.position.set(x, 0.09, z);
    npc.group.rotation.set(
      0,
      Math.atan2(this.latestPlayerX - x, this.latestPlayerZ - z),
      0
    );
    npc.ring.visible = true;
    npc.leftLeg.position.y = 0.44;
    npc.rightLeg.position.y = 0.44;
    npc.leftLeg.rotation.set(0, 0, 0);
    npc.rightLeg.rotation.set(0, 0, 0);
    npc.leftArm.rotation.set(0, 0, 0);
    npc.rightArm.rotation.set(0, 0, 0);
    npc.ridingBike = false;
    npc.followingPlayer = false;
    npc.socialStopActive = false;
    npc.socialStartedBeyondResume = false;
    npc.socialSuppressedUntilExit = true;
  }

  public engageSocialStop(id: NpcId, playerX: number, playerZ: number) {
    const npc = this.npcs.find((n) => n.config.id === id);
    if (!npc || npc.ridingBike) return;
    npc.group.getWorldPosition(_worldPos);
    const dist = Math.hypot(_worldPos.x - playerX, _worldPos.z - playerZ);
    npc.socialStopActive = true;
    npc.socialSuppressedUntilExit = false;
    npc.socialStartedBeyondResume = dist > PLAYER_SOCIAL_RESUME_RADIUS;
    npc.lastPlayerTypingAt = this.elapsed;
    npc.chatTimer = 0;
    npc.chatPartnerId = null;
    npc.restingTimer = 0;
  }

  public notifyPlayerTyping(id: NpcId, playerX: number, playerZ: number) {
    const npc = this.npcs.find((n) => n.config.id === id);
    if (!npc || npc.ridingBike) return;
    npc.group.getWorldPosition(_worldPos);
    const dist = Math.hypot(_worldPos.x - playerX, _worldPos.z - playerZ);
    npc.lastPlayerTypingAt = this.elapsed;
    if (!npc.socialStopActive) {
      npc.socialStopActive = true;
      npc.socialSuppressedUntilExit = false;
      npc.socialStartedBeyondResume = dist > PLAYER_SOCIAL_RESUME_RADIUS;
      npc.chatTimer = 0;
      npc.chatPartnerId = null;
      npc.restingTimer = 0;
    }
  }

  public releaseSocialStop(id: NpcId | null, playerX: number, playerZ: number) {
    const targets = id ? this.npcs.filter((n) => n.config.id === id) : this.npcs;
    for (const npc of targets) {
      if (npc.ridingBike) continue;
      npc.group.getWorldPosition(_worldPos);
      const dist = Math.hypot(_worldPos.x - playerX, _worldPos.z - playerZ);
      npc.socialStopActive = false;
      npc.socialStartedBeyondResume = false;
      if (dist <= PLAYER_SOCIAL_RESUME_RADIUS) {
        npc.socialSuppressedUntilExit = true;
      }
    }
  }

  public getNearestNpcIdWithin(playerX: number, playerZ: number, maxDist: number): NpcId | null {
    // Always prioritize the passenger riding on the bike so the player can easily chat or ask them to dismount
    const rider = this.npcs.find((n) => n.ridingBike);
    if (rider) return rider.config.id;

    let bestId: NpcId | null = null;
    let bestDist = maxDist;
    for (const npc of this.npcs) {
      npc.group.getWorldPosition(_worldPos);
      const dist = Math.hypot(_worldPos.x - playerX, _worldPos.z - playerZ);
      if (dist <= bestDist) {
        bestDist = dist;
        bestId = npc.config.id;
      }
    }
    return bestId;
  }

  public raycastNpc(ndcX: number, ndcY: number, camera: THREE.PerspectiveCamera): NpcId | null {
    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), camera);
    let closestId: NpcId | null = null;
    let closestDist = Infinity;
    for (const npc of this.npcs) {
      const hits = raycaster.intersectObject(npc.group, true);
      if (hits.length > 0 && hits[0].distance < closestDist) {
        closestDist = hits[0].distance;
        closestId = npc.config.id;
      }
    }
    return closestId;
  }

  public sendChatMessage(id: NpcId, rawMessage: string, playerX: number, playerZ: number): boolean {
    const npc = this.npcs.find((n) => n.config.id === id);
    if (!npc) return false;
    const message = rawMessage.trim().slice(0, 240);
    if (!message) return false;

    // Keep the NPC stopped and smoothly turning toward the player while conversing
    this.engageSocialStop(id, playerX, playerZ);

    // Enforce strict global 6-second cooldown between Gemini API calls
    const elapsedSinceLastApi = this.elapsed - this.lastGlobalApiCallAt;
    if (elapsedSinceLastApi < GLOBAL_API_COOLDOWN_SEC) {
      const waitSec = Math.max(1, Math.ceil(GLOBAL_API_COOLDOWN_SEC - elapsedSinceLastApi));
      npc.bubbleLoading = false;
      npc.bubbleText = null;
      npc.bubbleError = `Espera ${waitSec} s antes de enviar otro mensaje.`;
      npc.bubbleKind = 'player';
      npc.bubbleTimer = 3.0;
      return false;
    }
    this.lastGlobalApiCallAt = this.elapsed;

    // Mild friendly social boost unless recently crashed into
    const hadRecentCrash = npc.encounters.some(
      (e) => e.type === 'collision' && this.elapsed - e.atElapsed < 25
    );
    if (!hadRecentCrash) {
      npc.energy = Math.min(100, npc.energy + 4);
      if (npc.mood !== 'molesto') {
        npc.mood = npc.config.id === 'clara' ? 'curioso' : npc.config.id === 'sofia' ? 'alegre' : 'tranquilo';
      }
    }

    const previousMemory = npc.chatMemory.slice(-10).map((turn) => ({
      role: turn.role,
      text: turn.text,
      secondsAgo: Math.max(0, Math.round(this.elapsed - turn.atElapsed)),
    }));

    npc.chatMemory.push({
      role: 'player',
      text: message,
      atElapsed: this.elapsed,
    });
    if (npc.chatMemory.length > 14) npc.chatMemory.shift();

    npc.group.getWorldPosition(_worldPos);
    const dist = Math.hypot(_worldPos.x - playerX, _worldPos.z - playerZ);

    void this.requestDialogue(npc, 'chat', 0, dist, message, previousMemory);
    return true;
  }

  public handlePlayerCollision(id: NpcId, speedKmh: number) {
    const npc = this.npcs.find((n) => n.config.id === id);
    if (!npc) return;

    // Cooldown guard so repeated contact frames don't drain energy rapidly
    if (this.elapsed - npc.lastCollisionCallAt < COLLISION_COOLDOWN_SEC) return;
    npc.lastCollisionCallAt = this.elapsed;
    npc.lastApproachCallAt = this.elapsed;

    const roundedSpeed = Math.round(Math.abs(speedKmh));
    // Dynamic internal state update on collision
    npc.energy = Math.max(0, npc.energy - (roundedSpeed >= 15 ? 18 : 10));
    npc.mood = roundedSpeed >= 12 ? 'molesto' : 'sorprendido';
    if (roundedSpeed >= 12) {
      // Stop following if the cyclist crashed hard into the NPC
      npc.followingPlayer = false;
    }
    npc.chatTimer = 0;
    npc.chatPartnerId = null;
    npc.encounters.push({
      type: 'collision',
      speedKmh: roundedSpeed,
      atElapsed: this.elapsed,
    });
    if (npc.encounters.length > 8) npc.encounters.shift();

    // Local reaction only — Gemini is reserved strictly for direct chat messages
    const pool =
      roundedSpeed >= 12
        ? LOCAL_COLLISION_LINES[npc.config.id].hard
        : LOCAL_COLLISION_LINES[npc.config.id].soft;
    npc.bubbleLoading = false;
    npc.bubbleError = null;
    npc.bubbleText = pool[Math.floor(Math.random() * pool.length)];
    npc.bubbleKind = 'player';
    npc.bubbleTimer = 5.0;
  }

  public update(
    dt: number,
    playerX: number,
    playerZ: number,
    playerHeading: number,
    playerSpeedKmh: number,
    started: boolean,
    freezeWorld: boolean,
    activeChatNpcId: NpcId | null = null
  ) {
    this.elapsed += dt;
    this.latestPlayerX = playerX;
    this.latestPlayerZ = playerZ;
    this.latestPlayerHeading = playerHeading;
    this.latestPlayerSpeedKmh = playerSpeedKmh;

    // 1. Decay dialogue bubbles even when world is paused (so crash reaction remains readable!)
    for (const npc of this.npcs) {
      if (npc.bubbleTimer > 0 && !npc.bubbleLoading) {
        npc.bubbleTimer -= dt;
        if (npc.bubbleTimer <= 0) {
          npc.bubbleText = null;
          npc.bubbleError = null;
          npc.bubbleKind = null;
        }
      }
    }

    if (freezeWorld) return;

    // 2. Evaluate social stop state for each NPC before peer crossings
    if (started) {
      for (const npc of this.npcs) {
        if (npc.ridingBike) {
          npc.socialStopActive = false;
          continue;
        }
        const distToPlayer = Math.hypot(
          npc.group.position.x - playerX,
          npc.group.position.z - playerZ
        );
        const isChatOpenWithNpc = activeChatNpcId === npc.config.id;

        if (npc.followingPlayer) {
          // While actively following the player, ignore proximity social stop so the NPC walks up to 3 m
          npc.socialStopActive = false;
          continue;
        }

        if (distToPlayer > PLAYER_SOCIAL_RESUME_RADIUS && !npc.socialStartedBeyondResume) {
          // Player moved beyond 8 m: release stop and clear suppression
          npc.socialStopActive = false;
          npc.socialSuppressedUntilExit = false;
        } else if (npc.socialStartedBeyondResume && distToPlayer <= PLAYER_SOCIAL_RESUME_RADIUS) {
          // Once player rides within 8 m of a clicked NPC, the normal 8 m exit rule applies
          npc.socialStartedBeyondResume = false;
        }

        if (!npc.socialStopActive && !npc.socialSuppressedUntilExit && (distToPlayer < PLAYER_SOCIAL_STOP_RADIUS || isChatOpenWithNpc)) {
          // Immediately stop walking and prepare to face the bicycle
          npc.socialStopActive = true;
          npc.socialStartedBeyondResume = distToPlayer > PLAYER_SOCIAL_RESUME_RADIUS;
          npc.lastPlayerTypingAt = this.elapsed;
          npc.chatTimer = 0;
          npc.chatPartnerId = null;
          npc.restingTimer = 0;
        }
      }
    }

    // 3. Check autonomous NPC-to-NPC crossings
    for (let i = 0; i < this.npcs.length; i++) {
      for (let j = i + 1; j < this.npcs.length; j++) {
        const a = this.npcs[i];
        const b = this.npcs[j];
        if (a.ridingBike || b.ridingBike) continue;
        if (a.followingPlayer || b.followingPlayer) continue;
        if (a.socialStopActive || b.socialStopActive) continue;
        if (a.chatTimer > 0 || b.chatTimer > 0) continue;
        if (a.bubbleLoading || b.bubbleLoading) continue;
        if (
          this.elapsed - a.lastPeerChatAt < PEER_COOLDOWN_SEC ||
          this.elapsed - b.lastPeerChatAt < PEER_COOLDOWN_SEC
        ) {
          continue;
        }
        const dist = Math.hypot(
          a.group.position.x - b.group.position.x,
          a.group.position.z - b.group.position.z
        );
        if (dist <= PEER_INTERACTION_RADIUS) {
          this.startPeerInteraction(a, b);
        }
      }
    }

    // 4. Autonomous movement, social stop facing, energy/mood simulation, and < 5 m greeting trigger
    for (const npc of this.npcs) {
      if (npc.ridingBike) {
        // Subtle alive sway while riding on the rear rack
        const wind = Math.min(0.18, Math.abs(playerSpeedKmh) * 0.008);
        npc.leftArm.rotation.x = -0.75 + Math.sin(this.elapsed * 5.2) * wind;
        npc.rightArm.rotation.x = -0.75 + Math.sin(this.elapsed * 5.2 + 0.6) * wind;
        npc.playerInsideRadius = true;
        continue;
      }

      const distToPlayer = Math.hypot(
        npc.group.position.x - playerX,
        npc.group.position.z - playerZ
      );

      if (npc.followingPlayer) {
        // Walk toward the bicycle while maintaining a polite 3 m distance
        const dx = playerX - npc.group.position.x;
        const dz = playerZ - npc.group.position.z;
        const targetYaw = Math.atan2(dx, dz);
        npc.group.rotation.y = dampAngle(npc.group.rotation.y, targetYaw, 7.5, dt);

        if (distToPlayer > FOLLOW_STOP_DISTANCE) {
          const followSpeed = Math.min(1.65, npc.config.baseSpeed * 1.55);
          const step = Math.min(distToPlayer - FOLLOW_STOP_DISTANCE, followSpeed * dt);
          npc.group.position.x += (dx / distToPlayer) * step;
          npc.group.position.z += (dz / distToPlayer) * step;

          npc.walkPhase += step * 3.1;
          const swing = Math.sin(npc.walkPhase) * 0.42;
          npc.leftLeg.rotation.x = swing;
          npc.rightLeg.rotation.x = -swing;
          npc.leftArm.rotation.x = -swing * 0.65;
          npc.rightArm.rotation.x = swing * 0.65;
          npc.energy = Math.max(0, npc.energy - 0.55 * dt);
        } else {
          npc.leftLeg.rotation.x = THREE.MathUtils.damp(npc.leftLeg.rotation.x, 0, 10, dt);
          npc.rightLeg.rotation.x = THREE.MathUtils.damp(npc.rightLeg.rotation.x, 0, 10, dt);
          npc.leftArm.rotation.x = THREE.MathUtils.damp(npc.leftArm.rotation.x, 0, 8, dt);
          npc.rightArm.rotation.x = THREE.MathUtils.damp(npc.rightArm.rotation.x, 0, 8, dt);
        }
      } else if (npc.socialStopActive) {
        // Stop immediately and turn smoothly to face the bicycle
        const targetYaw = Math.atan2(
          playerX - npc.group.position.x,
          playerZ - npc.group.position.z
        );
        npc.group.rotation.y = dampAngle(npc.group.rotation.y, targetYaw, 6.5, dt);
        npc.leftLeg.rotation.x = THREE.MathUtils.damp(npc.leftLeg.rotation.x, 0, 10, dt);
        npc.rightLeg.rotation.x = THREE.MathUtils.damp(npc.rightLeg.rotation.x, 0, 10, dt);
        if (npc.bubbleLoading) {
          npc.leftArm.rotation.x = Math.sin(this.elapsed * 3.8 + npc.walkPhase) * 0.14;
          npc.rightArm.rotation.x = -Math.sin(this.elapsed * 3.8 + npc.walkPhase) * 0.14;
        } else {
          npc.leftArm.rotation.x = THREE.MathUtils.damp(npc.leftArm.rotation.x, 0, 8, dt);
          npc.rightArm.rotation.x = THREE.MathUtils.damp(npc.rightArm.rotation.x, 0, 8, dt);
        }
      } else if (npc.chatTimer > 0) {
        // Face chat partner while talking
        npc.chatTimer -= dt;
        const partner = this.npcs.find((n) => n.config.id === npc.chatPartnerId);
        if (partner) {
          const targetYaw = Math.atan2(
            partner.group.position.x - npc.group.position.x,
            partner.group.position.z - npc.group.position.z
          );
          npc.group.rotation.y = dampAngle(npc.group.rotation.y, targetYaw, 6.5, dt);
        }
        npc.leftLeg.rotation.x = THREE.MathUtils.damp(npc.leftLeg.rotation.x, 0, 8, dt);
        npc.rightLeg.rotation.x = THREE.MathUtils.damp(npc.rightLeg.rotation.x, 0, 8, dt);
        npc.leftArm.rotation.x = Math.sin(this.elapsed * 4.5 + npc.walkPhase) * 0.18;
        npc.rightArm.rotation.x = -Math.sin(this.elapsed * 4.5 + npc.walkPhase) * 0.18;
        if (npc.chatTimer <= 0) {
          npc.chatPartnerId = null;
        }
      } else if (npc.restingTimer > 0) {
        // Pause to recover energy
        npc.restingTimer -= dt;
        npc.energy = Math.min(100, npc.energy + 12 * dt);
        npc.leftLeg.rotation.x = THREE.MathUtils.damp(npc.leftLeg.rotation.x, 0, 8, dt);
        npc.rightLeg.rotation.x = THREE.MathUtils.damp(npc.rightLeg.rotation.x, 0, 8, dt);
        npc.leftArm.rotation.x = THREE.MathUtils.damp(npc.leftArm.rotation.x, 0, 8, dt);
        npc.rightArm.rotation.x = THREE.MathUtils.damp(npc.rightArm.rotation.x, 0, 8, dt);
        if (npc.restingTimer <= 0) {
          npc.mood = npc.energy >= 75 ? 'alegre' : 'sereno';
        }
      } else {
        // Autonomous calm waypoint strolling
        const [tx, tz] = npc.config.waypoints[npc.waypointIndex];
        const dx = tx - npc.group.position.x;
        const dz = tz - npc.group.position.z;
        const dist = Math.hypot(dx, dz);

        if (dist < 0.7) {
          npc.waypointIndex = (npc.waypointIndex + 1) % npc.config.waypoints.length;
        } else {
          const speedScale = npc.energy < 30 ? 0.72 : npc.energy > 80 ? 1.08 : 1.0;
          const step = npc.config.baseSpeed * speedScale * dt;
          npc.group.position.x += (dx / dist) * step;
          npc.group.position.z += (dz / dist) * step;
          const walkYaw = Math.atan2(dx, dz);
          npc.group.rotation.y = dampAngle(npc.group.rotation.y, walkYaw, 7.0, dt);

          npc.walkPhase += step * 3.1;
          const swing = Math.sin(npc.walkPhase) * 0.4;
          npc.leftLeg.rotation.x = swing;
          npc.rightLeg.rotation.x = -swing;
          npc.leftArm.rotation.x = -swing * 0.65;
          npc.rightArm.rotation.x = swing * 0.65;
        }

        // Gradual energy drain while walking
        npc.energy = Math.max(0, npc.energy - 0.85 * dt);
        if (npc.energy <= 20) {
          npc.restingTimer = 4.5;
          npc.mood = 'cansado';
        } else if (npc.energy < 32 && npc.mood !== 'molesto' && npc.mood !== 'sorprendido') {
          npc.mood = 'cansado';
        } else if (
          npc.energy > 72 &&
          npc.mood !== 'molesto' &&
          npc.mood !== 'sorprendido' &&
          npc.mood !== 'curioso'
        ) {
          npc.mood = npc.config.initialMood;
        }
      }

      // Check < 5 m player approach trigger (uses local predefined greetings — NO Gemini API call!)
      if (started) {
        const insideNow = distToPlayer < PLAYER_APPROACH_RADIUS;
        if (insideNow && !npc.playerInsideRadius) {
          const npcReady = this.elapsed - npc.lastApproachCallAt >= APPROACH_COOLDOWN_SEC;
          if (npcReady && !npc.bubbleLoading) {
            npc.lastApproachCallAt = this.elapsed;
            const roundedSpeed = Math.round(Math.abs(playerSpeedKmh));

            // Mood shift based on prior collisions
            const hadCrash = npc.encounters.some((e) => e.type === 'collision');
            if (hadCrash) {
              npc.mood = 'molesto';
            } else if (npc.energy < 30) {
              npc.mood = 'cansado';
            } else {
              npc.mood = npc.config.id === 'clara' ? 'curioso' : npc.config.id === 'sofia' ? 'alegre' : 'tranquilo';
            }

            npc.encounters.push({
              type: 'approach',
              speedKmh: roundedSpeed,
              atElapsed: this.elapsed,
            });
            if (npc.encounters.length > 8) npc.encounters.shift();

            // Show a local predefined greeting without spending API quota
            if (npc.bubbleKind !== 'player' || !npc.bubbleText) {
              const pool = hadCrash
                ? LOCAL_GREETINGS[npc.config.id].afterCrash
                : npc.energy < 30
                  ? LOCAL_GREETINGS[npc.config.id].tired
                  : LOCAL_GREETINGS[npc.config.id].friendly;
              const line = pool[Math.floor(Math.random() * pool.length)];
              npc.bubbleText = line;
              npc.bubbleError = null;
              npc.bubbleKind = 'peer';
              npc.bubbleTimer = 5.0;
            }
          }
        }
        npc.playerInsideRadius = insideNow;
      }
    }
  }

  private startPeerInteraction(a: NpcEntity, b: NpcEntity) {
    a.chatTimer = 3.6;
    b.chatTimer = 3.6;
    a.chatPartnerId = b.config.id;
    b.chatPartnerId = a.config.id;
    a.lastPeerChatAt = this.elapsed;
    b.lastPeerChatAt = this.elapsed;

    // Small social boost to mood & energy when chatting with a neighbor
    a.energy = Math.min(100, a.energy + 12);
    b.energy = Math.min(100, b.energy + 12);
    if (a.mood !== 'molesto') a.mood = 'alegre';
    if (b.mood !== 'molesto') b.mood = 'tranquilo';

    const key = `${a.config.id}-${b.config.id}`;
    const altKey = `${b.config.id}-${a.config.id}`;
    const pair = PEER_LINES[key] ?? PEER_LINES[altKey];
    const lineA = pair ? pair[0] : `¡Hola ${b.config.name}!`;
    const lineB = pair ? pair[1] : `¡Qué tal ${a.config.name}!`;

    a.lastPeerSummary = `Acabas de saludar y conversar con ${b.config.name}: "${lineA}"`;
    b.lastPeerSummary = `Acabas de conversar con ${a.config.name}: "${lineB}"`;

    if (!a.bubbleLoading && a.bubbleKind !== 'player') {
      a.bubbleText = lineA;
      a.bubbleError = null;
      a.bubbleKind = 'peer';
      a.bubbleTimer = 3.8;
    }
    if (!b.bubbleLoading && b.bubbleKind !== 'player') {
      b.bubbleText = lineB;
      b.bubbleError = null;
      b.bubbleKind = 'peer';
      b.bubbleTimer = 3.8;
    }
  }

  private async requestDialogue(
    npc: NpcEntity,
    event: 'chat',
    speedKmh: number,
    distanceMeters: number,
    userMessage?: string,
    overrideChatMemory?: { role: 'player' | 'npc'; text: string; secondsAgo: number }[]
  ) {
    const seq = ++npc.requestSeq;
    npc.bubbleLoading = true;
    npc.bubbleError = null;
    npc.bubbleText = null;
    npc.bubbleKind = 'player';
    npc.bubbleTimer = 0;

    // Include recent encounters and collisions so chat replies remember them
    const encSlice = npc.encounters.slice(-6);
    const previousEncounters = encSlice.map((enc) => ({
      type: enc.type,
      speedKmh: enc.speedKmh,
      secondsAgo: Math.max(0, Math.round(this.elapsed - enc.atElapsed)),
    }));

    const chatMemory =
      overrideChatMemory ??
      npc.chatMemory.slice(-10).map((turn) => ({
        role: turn.role,
        text: turn.text,
        secondsAgo: Math.max(0, Math.round(this.elapsed - turn.atElapsed)),
      }));

    const otherRider = this.npcs.find((n) => n.ridingBike && n.config.id !== npc.config.id);

    try {
      const response = await fetch('/api/npc/dialogue', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          npcId: npc.config.id,
          event,
          energy: Math.round(npc.energy),
          mood: npc.mood,
          collisionSpeedKmh: speedKmh,
          distanceMeters,
          encounters: previousEncounters,
          chatMemory,
          userMessage,
          isFollowing: npc.followingPlayer,
          isRidingBike: npc.ridingBike,
          bikeSpeedKmh: Math.round(Math.abs(this.latestPlayerSpeedKmh)),
          bikeOccupiedBy: otherRider ? otherRider.config.name : '',
          lastPeerInteraction: npc.lastPeerSummary || undefined,
        }),
      });

      const payload = (await response.json().catch(() => ({}))) as {
        line?: string;
        action?: 'SEGUIR' | 'DETENERSE' | 'SUBIR' | 'BAJAR' | null;
        error?: string;
        code?: string;
        quotaWindow?: 'minute' | 'day' | 'cooldown' | 'unknown';
      };

      if (seq !== npc.requestSeq) return;

      npc.bubbleLoading = false;
      if (!response.ok || !payload.line) {
        if (response.status === 429) {
          const notice =
            payload.quotaWindow === 'day'
              ? 'Cuota diaria agotada (por día).'
              : payload.quotaWindow === 'minute'
                ? 'Cuota por minuto agotada.'
                : payload.quotaWindow === 'cooldown'
                  ? payload.error || 'Espera unos segundos.'
                  : payload.error || 'Límite de cuota alcanzado (429).';
          const fallbackPool = LOCAL_CHAT_FALLBACKS[npc.config.id];
          const fallbackLine = fallbackPool[Math.floor(Math.random() * fallbackPool.length)];
          npc.bubbleError = notice;
          npc.bubbleText = fallbackLine;
          npc.bubbleTimer = 7.5;
          npc.chatMemory.push({
            role: 'npc',
            text: fallbackLine,
            atElapsed: this.elapsed,
          });
          if (npc.chatMemory.length > 14) npc.chatMemory.shift();
          return;
        }
        npc.bubbleError = payload.error || 'No se pudo obtener respuesta de Gemini.';
        npc.bubbleTimer = 4.5;
        return;
      }

      // Defensive strip in case any [ACCION:...] tag ever reached the client
      const inlineMatch = payload.line.match(/\[\s*ACCION\s*:\s*(SEGUIR|DETENERSE|SUBIR|BAJAR)\s*\]/i);
      const action =
        payload.action === 'SEGUIR' ||
        payload.action === 'DETENERSE' ||
        payload.action === 'SUBIR' ||
        payload.action === 'BAJAR'
          ? payload.action
          : inlineMatch
            ? (inlineMatch[1].toUpperCase() as 'SEGUIR' | 'DETENERSE' | 'SUBIR' | 'BAJAR')
            : null;
      let visibleLine = payload.line
        .replace(/\[\s*ACCION\s*:[^\]]*\]/gi, '')
        .replace(/\s+/g, ' ')
        .trim();

      if (action === 'SEGUIR' && !npc.ridingBike) {
        npc.followingPlayer = true;
        npc.socialStopActive = false;
        npc.socialSuppressedUntilExit = false;
        npc.chatTimer = 0;
        npc.chatPartnerId = null;
        npc.restingTimer = 0;
      } else if (action === 'DETENERSE' && !npc.ridingBike) {
        npc.followingPlayer = false;
        npc.socialStopActive = false;
        npc.socialStartedBeyondResume = false;
        npc.socialSuppressedUntilExit = distanceMeters <= PLAYER_SOCIAL_RESUME_RADIUS;
      } else if (action === 'SUBIR' && !npc.ridingBike) {
        if (npc.mood === 'molesto') {
          // Extra guard: never mount an upset NPC even if an action slipped through
        } else {
          const mounted = this.mountNpcOnBike(npc);
          if (!mounted) {
            visibleLine = '¡Ya va otro vecino atrás, mejor te acompaño luego!';
          }
        }
      } else if (action === 'BAJAR' && npc.ridingBike) {
        if (Math.abs(this.latestPlayerSpeedKmh) >= DISMOUNT_MAX_SPEED_KMH) {
          visibleLine = '¡Detén la bicicleta primero para que pueda bajarme!';
        } else {
          const rightX = Math.cos(this.latestPlayerHeading);
          const rightZ = -Math.sin(this.latestPlayerHeading);
          const dx = this.latestPlayerX + rightX * 1.45;
          const dz = this.latestPlayerZ + rightZ * 1.45;
          this.dismountNpcToWorld(npc, dx, dz);
        }
      }

      npc.bubbleText = visibleLine;
      npc.bubbleError = null;
      npc.bubbleTimer = 8.5;

      // Store NPC's spoken reply (without tags) in memory so future chats remember it
      npc.chatMemory.push({
        role: 'npc',
        text: visibleLine,
        atElapsed: this.elapsed,
      });
      if (npc.chatMemory.length > 14) npc.chatMemory.shift();
    } catch {
      if (seq !== npc.requestSeq) return;
      npc.bubbleLoading = false;
      npc.bubbleError = 'Sin conexión con el servidor de diálogo.';
      npc.bubbleTimer = 4.5;
    }
  }

  public projectToHud(
    camera: THREE.PerspectiveCamera,
    viewportW: number,
    viewportH: number,
    playerX: number,
    playerZ: number
  ): NpcHudItem[] {
    return this.npcs.map((npc) => {
      npc.group.getWorldPosition(_worldPos);
      _projVec.set(_worldPos.x, _worldPos.y + 2.38, _worldPos.z);
      _projVec.project(camera);

      const inFront = _projVec.z >= -1 && _projVec.z <= 1;
      const sx = (_projVec.x * 0.5 + 0.5) * viewportW;
      const sy = (-_projVec.y * 0.5 + 0.5) * viewportH;
      const dist = camera.position.distanceTo(_worldPos);
      const distanceMeters = Math.hypot(_worldPos.x - playerX, _worldPos.z - playerZ);
      const visible =
        inFront &&
        dist < 58 &&
        sx >= -60 &&
        sx <= viewportW + 60 &&
        sy >= -80 &&
        sy <= viewportH + 40;

      npc.screenX = sx;
      npc.screenY = sy;
      npc.visible = visible;

      return {
        id: npc.config.id,
        name: npc.config.name,
        mood: npc.mood,
        energy: Math.round(npc.energy),
        distanceMeters,
        screenX: sx,
        screenY: sy,
        visible,
        bubbleText: npc.bubbleText,
        bubbleLoading: npc.bubbleLoading,
        bubbleError: npc.bubbleError,
        bubbleKind: npc.bubbleKind,
      };
    });
  }

  public dispose() {
    this.disposables.forEach((d) => d.dispose());
    this.disposables = [];
  }
}
