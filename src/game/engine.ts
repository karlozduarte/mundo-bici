import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { BikeAudio } from './audio';
import { BicycleRig, createBicycleRig } from './bicycle';
import { NpcManager } from './npcs';
import { createProceduralTextures, ProceduralTextureSet } from './textures';
import {
  BikeColorId,
  CameraMode,
  ControlState,
  DistrictDef,
  GameOverReason,
  HudSnapshot,
  NpcId,
  ScorePenalty,
  STORAGE_KEY,
  TimeOfDay,
} from './types';
import { buildTownWorld, TOWN_LIMIT, TownWorld } from './world';

const CITY_HALF_SIZE = 73; // Outer edge of the town ring road (OUTER_ROAD + ROAD_W / 2)
const CITY_SPEED_LIMIT_KMH = 15;

interface SavedProgress {
  visitedIds: string[];
  distanceKm: number;
}

interface TimePreset {
  sky: number;
  fog: number;
  fogNear: number;
  fogFar: number;
  sunColor: number;
  sunIntensity: number;
  sunOffset: [number, number, number];
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  nightGlow: number;
  exposure: number;
}

const TIME_PRESETS: Record<TimeOfDay, TimePreset> = {
  morning: {
    sky: 0xcbe3f5,
    fog: 0xd9ebf7,
    fogNear: 78,
    fogFar: 255,
    sunColor: 0xfff4dd,
    sunIntensity: 2.3,
    sunOffset: [55, 62, 35],
    hemiSky: 0x9cd2fa,
    hemiGround: 0x6f8f5c,
    hemiIntensity: 1.05,
    nightGlow: 0.0,
    exposure: 1.08,
  },
  afternoon: {
    sky: 0xaed4f0,
    fog: 0xd6e6f2,
    fogNear: 76,
    fogFar: 245,
    sunColor: 0xffe8c2,
    sunIntensity: 2.55,
    sunOffset: [-48, 52, 42],
    hemiSky: 0x8dc2f0,
    hemiGround: 0x768557,
    hemiIntensity: 0.95,
    nightGlow: 0.08,
    exposure: 1.06,
  },
  sunset: {
    sky: 0xeba87c,
    fog: 0xe6ac85,
    fogNear: 68,
    fogFar: 220,
    sunColor: 0xffa663,
    sunIntensity: 2.35,
    sunOffset: [-76, 22, 24],
    hemiSky: 0xd99282,
    hemiGround: 0x4b4a42,
    hemiIntensity: 0.78,
    nightGlow: 1.0,
    exposure: 1.02,
  },
};

// Pre-allocated math helpers (zero GC in loop)
const _camDesired = new THREE.Vector3();
const _lookTarget = new THREE.Vector3();
const _skyTargetColor = new THREE.Color();
const _fogTargetColor = new THREE.Color();
const _sunTargetColor = new THREE.Color();
const _hemiSkyTarget = new THREE.Color();
const _hemiGroundTarget = new THREE.Color();

export class BikeGameEngine {
  private container: HTMLElement;
  private onHudUpdate: (snapshot: HudSnapshot) => void;
  private onContextLost?: () => void;
  private onNpcClick?: (npcId: NpcId) => void;

  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private sunLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;
  private textures: ProceduralTextureSet;
  private world: TownWorld;
  private npcs: NpcManager;
  private bike: BicycleRig;
  private audio: BikeAudio;
  private isSoftwareGl: boolean;
  private envMap: THREE.Texture | null = null;

  // Game & Physics State
  private started = false;
  private cameraMode: CameraMode = 'chase';
  private timeOfDay: TimeOfDay = 'afternoon';
  private nightGlowCurrent = 0.08;
  private posX = 2.6;
  private posZ = 34;
  private heading = 0; // 0 = facing North (-Z)
  private speed = 0; // m/s (forward positive, gentle reverse negative)
  private steerAngle = 0; // radians (positive = left)
  private rollAngle = 0;
  private distanceMeters = 0;
  private bumpCooldown = 0;
  private visitedIds = new Set<string>(['plaza']);
  private currentDistrict = 'Plaza Mayor';
  private pendingDiscovery: DistrictDef | null = null;
  private discoveryTimer = 0;
  private score = 100;
  private lastPenalty: ScorePenalty | null = null;
  private penaltyTimer = 0;
  private penaltySeq = 0;
  private speedingCooldown = 0;
  private gameOver = false;
  private gameOverReason: GameOverReason | null = null;
  private hitCooldowns = new Map<string, number>();

  // Free look drag offset
  private lookYawOffset = 0;
  private lookPitchOffset = 0;
  private isDragging = false;
  private pointerDownX = 0;
  private pointerDownY = 0;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private keyboardEnabled = true;
  private activeChatNpcId: NpcId | null = null;

  // Inputs
  private keys: ControlState = {
    accelerate: false,
    brake: false,
    handbrake: false,
    left: false,
    right: false,
    sprint: false,
  };
  private virtualControls: ControlState = {
    accelerate: false,
    brake: false,
    handbrake: false,
    left: false,
    right: false,
    sprint: false,
  };

  // Loop & timing
  private frameId = 0;
  private disposed = false;
  private lastTime = 0;
  private elapsed = 0;
  private hudEmitAccum = 0;
  private idleOrbitAngle = 0.35;

  // Bound event listeners
  private boundResize: () => void;
  private boundKeyDown: (e: KeyboardEvent) => void;
  private boundKeyUp: (e: KeyboardEvent) => void;
  private boundPointerDown: (e: PointerEvent) => void;
  private boundPointerMove: (e: PointerEvent) => void;
  private boundPointerUp: (e: PointerEvent) => void;
  private boundBlur: () => void;
  private boundContextLost: (e: Event) => void;
  private boundContextRestored: () => void;

  constructor(
    container: HTMLElement,
    onHudUpdate: (snapshot: HudSnapshot) => void,
    onContextLost?: () => void,
    onNpcClick?: (npcId: NpcId) => void
  ) {
    this.container = container;
    this.onHudUpdate = onHudUpdate;
    this.onContextLost = onContextLost;
    this.onNpcClick = onNpcClick;

    // Load saved progress from localStorage
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<SavedProgress>;
        if (Array.isArray(parsed.visitedIds)) {
          parsed.visitedIds.forEach((id) => this.visitedIds.add(id));
        }
        if (typeof parsed.distanceKm === 'number' && Number.isFinite(parsed.distanceKm)) {
          this.distanceMeters = Math.max(0, parsed.distanceKm * 1000);
        }
      }
    } catch {
      // ignore storage errors
    }

    // Detect software WebGL renderer string
    this.isSoftwareGl = (() => {
      try {
        const probe = document.createElement('canvas');
        const gl = probe.getContext('webgl2') || probe.getContext('webgl');
        if (!gl) return true;
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
        const gpu = String(gl.getParameter(param) || '');
        gl.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return true;
      }
    })();

    // Renderer
    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = TIME_PRESETS.afternoon.exposure;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.style.cursor = 'grab';
    this.renderer.domElement.style.outline = 'none';
    this.renderer.domElement.tabIndex = 0;
    this.renderer.domElement.setAttribute('aria-label', 'Lienzo 3D de Barrio del Sol');
    container.appendChild(this.renderer.domElement);

    // Scene & Fog
    const preset = TIME_PRESETS.afternoon;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(preset.sky);
    this.scene.fog = new THREE.Fog(preset.fog, preset.fogNear, preset.fogFar);

    // Procedural studio environment map for crisp chrome/glass reflections
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envMap = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environment = this.envMap;
    pmrem.dispose();

    // Camera
    const aspect = (container.clientWidth || window.innerWidth) / Math.max(1, container.clientHeight || window.innerHeight);
    this.camera = new THREE.PerspectiveCamera(58, aspect, 0.15, 420);
    this.camera.position.set(this.posX + 5.5, 4.1, this.posZ + 6.5);

    // Lights: warm directional key + cool sky/ground hemisphere
    this.hemiLight = new THREE.HemisphereLight(preset.hemiSky, preset.hemiGround, preset.hemiIntensity);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(preset.sunColor, preset.sunIntensity);
    this.sunLight.position.set(
      this.posX + preset.sunOffset[0],
      preset.sunOffset[1],
      this.posZ + preset.sunOffset[2]
    );
    this.sunLight.castShadow = !this.isSoftwareGl;
    this.sunLight.shadow.mapSize.width = 2048;
    this.sunLight.shadow.mapSize.height = 2048;
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 190;
    const d = 48;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.025;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    // Textures, Town World & Bicycle
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.textures = createProceduralTextures(maxAniso);
    this.world = buildTownWorld(this.scene, this.textures, maxAniso);
    this.npcs = new NpcManager(this.scene);
    this.bike = createBicycleRig(this.textures.contactShadow);
    this.bike.root.position.set(this.posX, 0.035, this.posZ);
    this.bike.root.rotation.y = this.heading;
    this.scene.add(this.bike.root);
    this.npcs.setBikeMount(this.bike.leanPivot);

    this.audio = new BikeAudio();

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    // Bind events
    this.boundResize = this.handleResize.bind(this);
    this.boundKeyDown = this.handleKeyDown.bind(this);
    this.boundKeyUp = this.handleKeyUp.bind(this);
    this.boundPointerDown = this.handlePointerDown.bind(this);
    this.boundPointerMove = this.handlePointerMove.bind(this);
    this.boundPointerUp = this.handlePointerUp.bind(this);
    this.boundBlur = this.handleWindowBlur.bind(this);
    this.boundContextLost = (e: Event) => {
      e.preventDefault();
      this.onContextLost?.();
    };
    this.boundContextRestored = () => {
      this.handleResize();
    };

    window.addEventListener('resize', this.boundResize);
    window.addEventListener('keydown', this.boundKeyDown, true);
    window.addEventListener('keyup', this.boundKeyUp, true);
    window.addEventListener('blur', this.boundBlur);
    this.renderer.domElement.addEventListener('pointerdown', this.boundPointerDown);
    window.addEventListener('pointermove', this.boundPointerMove);
    window.addEventListener('pointerup', this.boundPointerUp);
    this.renderer.domElement.addEventListener('webglcontextlost', this.boundContextLost);
    this.renderer.domElement.addEventListener('webglcontextrestored', this.boundContextRestored);

    this.lastTime = performance.now();
    this.emitHud();
    this.scheduleNext();
  }

  public focusCanvas() {
    this.renderer.domElement.focus({ preventScroll: true });
  }

  public setKeyboardEnabled(enabled: boolean) {
    this.keyboardEnabled = enabled;
    if (!enabled) {
      this.clearInputs();
    }
  }

  public sendNpcMessage(npcId: NpcId, message: string): boolean {
    if (!this.started || this.gameOver) return false;
    const sent = this.npcs.sendChatMessage(npcId, message, this.posX, this.posZ);
    this.emitHud();
    return sent;
  }

  public setActiveChatNpc(npcId: NpcId | null) {
    this.activeChatNpcId = npcId;
  }

  public engageNpcSocialStop(npcId: NpcId) {
    if (!this.started || this.gameOver) return;
    this.npcs.engageSocialStop(npcId, this.posX, this.posZ);
  }

  public notifyNpcTyping(npcId: NpcId) {
    if (!this.started || this.gameOver) return;
    this.npcs.notifyPlayerTyping(npcId, this.posX, this.posZ);
  }

  public releaseNpcSocialStop(npcId: NpcId | null) {
    this.npcs.releaseSocialStop(npcId, this.posX, this.posZ);
  }

  public start() {
    this.started = true;
    this.audio.unlock();
    this.focusCanvas();
    this.emitHud();
  }

  public resetRide() {
    this.posX = 2.6;
    this.posZ = 34;
    this.heading = 0;
    this.speed = 0;
    this.steerAngle = 0;
    this.rollAngle = 0;
    this.lookYawOffset = 0;
    this.lookPitchOffset = 0;
    this.score = 100;
    this.lastPenalty = null;
    this.penaltyTimer = 0;
    this.speedingCooldown = 0;
    this.gameOver = false;
    this.gameOverReason = null;
    this.hitCooldowns.clear();
    this.activeChatNpcId = null;
    this.npcs.reset();
    this.clearInputs();
    this.bike.root.position.set(this.posX, 0.035, this.posZ);
    this.bike.root.rotation.y = this.heading;
    this.focusCanvas();
    this.emitHud();
  }

  public startNewGame() {
    this.distanceMeters = 0;
    this.visitedIds = new Set<string>(['plaza']);
    this.currentDistrict = 'Plaza Mayor';
    this.pendingDiscovery = null;
    this.discoveryTimer = 0;
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // ignore storage errors
    }
    this.started = true;
    this.resetRide();
  }

  public setCameraMode(mode: CameraMode) {
    this.cameraMode = mode;
    this.lookYawOffset = 0;
    this.lookPitchOffset = 0;
  }

  public setTimeOfDay(tod: TimeOfDay) {
    this.timeOfDay = tod;
  }

  public setBikeColor(colorId: BikeColorId) {
    this.bike.setFrameColor(colorId);
  }

  public ringBell() {
    this.audio.playBell();
    this.bike.triggerBellBounce();
  }

  public setMuted(muted: boolean) {
    this.audio.setMuted(muted);
  }

  public setVirtualControl(key: keyof ControlState, active: boolean) {
    this.virtualControls[key] = active;
    if (active && !this.started && key === 'accelerate') {
      this.start();
    }
  }

  public getDistricts(): DistrictDef[] {
    return this.world.districts;
  }

  private saveProgress() {
    try {
      const payload: SavedProgress = {
        visitedIds: Array.from(this.visitedIds),
        distanceKm: this.distanceMeters / 1000,
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // ignore
    }
  }

  private handleResize() {
    if (this.disposed) return;
    const w = this.container.clientWidth || window.innerWidth;
    const h = Math.max(1, this.container.clientHeight || window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  private handleKeyDown(e: KeyboardEvent) {
    if (!this.keyboardEnabled) return;
    const target = e.target as HTMLElement | null;
    if (
      target &&
      (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')
    ) {
      return;
    }
    const code = e.code;
    const isSpace = code === 'Space' || e.key === ' ' || e.key === 'Spacebar';
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(code) || isSpace) {
      e.preventDefault();
    }
    if (!this.started && (code === 'KeyW' || code === 'ArrowUp' || code === 'Enter')) {
      this.start();
    }
    if (this.gameOver) {
      if (code === 'KeyR' || code === 'Enter') {
        this.resetRide();
      }
      return;
    }
    if (isSpace) {
      e.stopPropagation();
      this.keys.handbrake = true;
      if (this.started) {
        this.speed = 0;
        this.emitHud();
      }
      return;
    }
    switch (code) {
      case 'KeyW':
      case 'ArrowUp':
        this.keys.accelerate = true;
        break;
      case 'KeyS':
      case 'ArrowDown':
        this.keys.brake = true;
        break;
      case 'KeyA':
      case 'ArrowLeft':
        this.keys.left = true;
        break;
      case 'KeyD':
      case 'ArrowRight':
        this.keys.right = true;
        break;
      case 'ShiftLeft':
      case 'ShiftRight':
        this.keys.sprint = true;
        break;
      case 'KeyB':
        this.ringBell();
        break;
      case 'KeyR':
        this.resetRide();
        break;
    }
  }

  private handleKeyUp(e: KeyboardEvent) {
    if (e.code === 'Space' || e.key === ' ' || e.key === 'Spacebar') {
      this.keys.handbrake = false;
      return;
    }
    switch (e.code) {
      case 'KeyW':
      case 'ArrowUp':
        this.keys.accelerate = false;
        break;
      case 'KeyS':
      case 'ArrowDown':
        this.keys.brake = false;
        break;
      case 'KeyA':
      case 'ArrowLeft':
        this.keys.left = false;
        break;
      case 'KeyD':
      case 'ArrowRight':
        this.keys.right = false;
        break;
      case 'ShiftLeft':
      case 'ShiftRight':
        this.keys.sprint = false;
        break;
    }
  }

  private handlePointerDown(e: PointerEvent) {
    this.focusCanvas();
    this.isDragging = true;
    this.pointerDownX = e.clientX;
    this.pointerDownY = e.clientY;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;
    this.renderer.domElement.style.cursor = 'grabbing';
    this.audio.unlock();
  }

  private handlePointerMove(e: PointerEvent) {
    if (!this.isDragging) return;
    const dx = e.clientX - this.lastPointerX;
    const dy = e.clientY - this.lastPointerY;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;
    this.lookYawOffset = THREE.MathUtils.clamp(this.lookYawOffset - dx * 0.006, -1.65, 1.65);
    this.lookPitchOffset = THREE.MathUtils.clamp(this.lookPitchOffset + dy * 0.004, -0.35, 0.55);
  }

  private handlePointerUp(e: PointerEvent) {
    const wasDragging = this.isDragging;
    this.isDragging = false;
    this.renderer.domElement.style.cursor = 'grab';

    if (wasDragging && this.started && !this.gameOver && this.onNpcClick) {
      const moved = Math.hypot(e.clientX - this.pointerDownX, e.clientY - this.pointerDownY);
      if (moved < 6) {
        const rect = this.renderer.domElement.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          const ndcX = ((e.clientX - rect.left) / rect.width) * 2 - 1;
          const ndcY = -((e.clientY - rect.top) / rect.height) * 2 + 1;
          const hitNpcId = this.npcs.raycastNpc(ndcX, ndcY, this.camera);
          if (hitNpcId) {
            this.npcs.engageSocialStop(hitNpcId, this.posX, this.posZ);
            this.onNpcClick(hitNpcId);
          }
        }
      }
    }
  }

  private handleWindowBlur() {
    this.clearInputs();
  }

  private clearInputs() {
    this.isDragging = false;
    this.renderer.domElement.style.cursor = 'grab';
    this.keys.accelerate = false;
    this.keys.brake = false;
    this.keys.handbrake = false;
    this.keys.left = false;
    this.keys.right = false;
    this.keys.sprint = false;
    this.virtualControls.accelerate = false;
    this.virtualControls.brake = false;
    this.virtualControls.handbrake = false;
    this.virtualControls.left = false;
    this.virtualControls.right = false;
    this.virtualControls.sprint = false;
  }

  private afterDraw(cb: () => void) {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (gl && typeof gl.fenceSync === 'function') {
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (this.disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          this.frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          this.frameId = window.setTimeout(cb, 80);
        }
      };
      this.frameId = window.setTimeout(poll, 5);
    } else {
      this.frameId = window.setTimeout(cb, 80);
    }
  }

  private scheduleNext() {
    if (this.disposed) return;
    if (this.isSoftwareGl) {
      this.afterDraw(() => this.tick());
    } else {
      this.frameId = requestAnimationFrame(() => this.tick());
    }
  }

  private tick() {
    if (this.disposed) return;
    const now = performance.now();
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTime) / 1000));
    this.lastTime = now;
    this.elapsed += dt;

    this.stepAtmosphere(dt);
    this.stepPhysics(dt);
    if (!this.gameOver) {
      this.world.update(dt, this.elapsed, this.posX, this.posZ, this.visitedIds);
    }
    this.npcs.update(
      dt,
      this.posX,
      this.posZ,
      this.heading,
      Math.abs(this.speed) * 3.6,
      this.started,
      this.gameOver,
      this.activeChatNpcId
    );
    this.stepCamera(dt);

    // Follow shadow frustum centered near bike
    const preset = TIME_PRESETS[this.timeOfDay];
    this.sunLight.position.set(
      this.posX + preset.sunOffset[0],
      preset.sunOffset[1],
      this.posZ + preset.sunOffset[2]
    );
    this.sunLight.target.position.set(this.posX, 0, this.posZ);

    this.renderer.render(this.scene, this.camera);

    this.hudEmitAccum += dt;
    if (this.hudEmitAccum >= 0.04) {
      this.hudEmitAccum = 0;
      this.emitHud();
    }

    this.scheduleNext();
  }

  private stepAtmosphere(dt: number) {
    const p = TIME_PRESETS[this.timeOfDay];
    _skyTargetColor.setHex(p.sky);
    _fogTargetColor.setHex(p.fog);
    _sunTargetColor.setHex(p.sunColor);
    _hemiSkyTarget.setHex(p.hemiSky);
    _hemiGroundTarget.setHex(p.hemiGround);

    const k = 1 - Math.exp(-3.2 * dt);
    if (this.scene.background instanceof THREE.Color) {
      this.scene.background.lerp(_skyTargetColor, k);
    }
    if (this.scene.fog instanceof THREE.Fog) {
      this.scene.fog.color.lerp(_fogTargetColor, k);
      this.scene.fog.near = THREE.MathUtils.lerp(this.scene.fog.near, p.fogNear, k);
      this.scene.fog.far = THREE.MathUtils.lerp(this.scene.fog.far, p.fogFar, k);
    }
    this.sunLight.color.lerp(_sunTargetColor, k);
    this.sunLight.intensity = THREE.MathUtils.lerp(this.sunLight.intensity, p.sunIntensity, k);
    this.hemiLight.color.lerp(_hemiSkyTarget, k);
    this.hemiLight.groundColor.lerp(_hemiGroundTarget, k);
    this.hemiLight.intensity = THREE.MathUtils.lerp(this.hemiLight.intensity, p.hemiIntensity, k);
    this.renderer.toneMappingExposure = THREE.MathUtils.lerp(this.renderer.toneMappingExposure, p.exposure, k);

    this.nightGlowCurrent = THREE.MathUtils.lerp(this.nightGlowCurrent, p.nightGlow, k);
    this.world.setNightGlow(this.nightGlowCurrent);
    this.bike.setHeadlightGlow(this.nightGlowCurrent);
  }

  private stepPhysics(dt: number) {
    if (this.bumpCooldown > 0) this.bumpCooldown -= dt;
    if (this.speedingCooldown > 0) this.speedingCooldown -= dt;
    if (this.discoveryTimer > 0) {
      this.discoveryTimer -= dt;
      if (this.discoveryTimer <= 0) this.pendingDiscovery = null;
    }
    if (this.penaltyTimer > 0) {
      this.penaltyTimer -= dt;
      if (this.penaltyTimer <= 0) this.lastPenalty = null;
    }

    if (this.gameOver) {
      this.speed = 0;
      this.bike.updateAnimation(dt, 0, this.steerAngle, 0, false, false, false);
      this.audio.update(dt, 0, false, false, false);
      return;
    }

    const accel = this.started && (this.keys.accelerate || this.virtualControls.accelerate);
    const brake = this.started && (this.keys.brake || this.virtualControls.brake);
    const keyboardHandbrake = this.started && this.keys.handbrake;
    const touchBrake = this.started && this.virtualControls.handbrake;
    const left = this.started && (this.keys.left || this.virtualControls.left);
    const right = this.started && (this.keys.right || this.virtualControls.right);
    const sprint = this.started && (this.keys.sprint || this.virtualControls.sprint);

    const maxSpeed = sprint ? 11.2 : 8.2; // ~40 km/h sprint, ~29.5 km/h cruise
    const maxReverse = -2.2; // ~8 km/h gentle reverse

    if (keyboardHandbrake) {
      // Instant stop via Spacebar
      this.speed = 0;
    } else if (touchBrake) {
      // Mobile touch brake button: smooth deceleration down to 0 without reversing
      const decel = 5.2 * dt;
      if (this.speed > 0) this.speed = Math.max(0, this.speed - decel);
      else if (this.speed < 0) this.speed = Math.min(0, this.speed + decel);
    } else if (brake) {
      // S / ArrowDown: gentle braking when moving forward, smooth reverse when stopped
      if (this.speed > 0.2) {
        this.speed = Math.max(0, this.speed - 5.2 * dt);
      } else {
        this.speed = Math.max(maxReverse, this.speed - 2.6 * dt);
      }
    } else if (accel) {
      // Gradual acceleration while pedal key/button is held
      const rate = sprint ? 4.2 : 2.6;
      this.speed = Math.min(maxSpeed, this.speed + rate * dt);
    }
    // When neither pedal nor brake is held, maintain the current speed

    // Smooth steering angle
    const steerInput = (left ? 1 : 0) - (right ? 1 : 0);
    const speedFactor = Math.min(1, Math.abs(this.speed) / 4.5);
    const maxSteer = THREE.MathUtils.lerp(0.58, 0.34, Math.min(1, Math.abs(this.speed) / 10));
    const targetSteer = steerInput * maxSteer;
    this.steerAngle = THREE.MathUtils.damp(this.steerAngle, targetSteer, 8.5, dt);

    // Bicycle turn curvature proportional to speed & steer
    if (Math.abs(this.speed) > 0.08) {
      const dirSign = this.speed >= 0 ? 1 : -1;
      const turnRate = this.steerAngle * (1.75 + speedFactor * 1.45) * Math.min(1.15, Math.abs(this.speed) / 2.2);
      this.heading += turnRate * dirSign * dt;
    }

    // Realistic leaning angle into turns
    const targetRoll = this.started
      ? THREE.MathUtils.clamp(this.steerAngle * Math.min(1, Math.abs(this.speed) / 6.2) * 0.42, -0.26, 0.26)
      : 0;
    this.rollAngle = THREE.MathUtils.damp(this.rollAngle, targetRoll, 7.5, dt);

    // Integrate position (forward is -sin(heading), -cos(heading))
    const vx = -Math.sin(this.heading) * this.speed;
    const vz = -Math.cos(this.heading) * this.speed;
    const nextX = THREE.MathUtils.clamp(this.posX + vx * dt, -TOWN_LIMIT, TOWN_LIMIT);
    const nextZ = THREE.MathUtils.clamp(this.posZ + vz * dt, -TOWN_LIMIT, TOWN_LIMIT);

    // Smooth AABB collision sliding (objects: buildings, trees, stalls, fountain, etc.)
    const radius = 0.55;
    let resolvedX = nextX;
    let resolvedZ = nextZ;
    let hitObjectKey: string | null = null;
    let hitPersonKey: string | null = null;
    let hitNamedNpcId: NpcId | null = null;
    let hitCarKey: string | null = null;
    const preCollisionSpeedKmh = Math.abs(this.speed) * 3.6;

    for (let i = 0; i < this.world.colliders.length; i++) {
      const c = this.world.colliders[i];
      if (
        resolvedX + radius > c.minX &&
        resolvedX - radius < c.maxX &&
        resolvedZ + radius > c.minZ &&
        resolvedZ - radius < c.maxZ
      ) {
        const penLeft = resolvedX + radius - c.minX;
        const penRight = c.maxX - (resolvedX - radius);
        const penTop = resolvedZ + radius - c.minZ;
        const penBottom = c.maxZ - (resolvedZ - radius);
        const minPen = Math.min(penLeft, penRight, penTop, penBottom);
        if (minPen === penLeft) resolvedX = c.minX - radius;
        else if (minPen === penRight) resolvedX = c.maxX + radius;
        else if (minPen === penTop) resolvedZ = c.minZ - radius;
        else resolvedZ = c.maxZ + radius;
        hitObjectKey = c.id ?? `obj-${i}`;
      }
    }

    // Circle collision against strolling pedestrians
    if (this.started) {
      const pedRadius = 0.42;
      const minPedDist = radius + pedRadius;
      for (let i = 0; i < this.world.pedestrians.length; i++) {
        const p = this.world.pedestrians[i];
        const px = p.group.position.x;
        const pz = p.group.position.z;
        const dx = resolvedX - px;
        const dz = resolvedZ - pz;
        const distSq = dx * dx + dz * dz;
        if (distSq < minPedDist * minPedDist) {
          if (distSq > 0.0001) {
            const dist = Math.sqrt(distSq);
            const overlap = minPedDist - dist;
            resolvedX += (dx / dist) * overlap;
            resolvedZ += (dz / dist) * overlap;
          } else {
            resolvedX += minPedDist;
          }
          hitPersonKey = `ped-${i}`;
        }
      }

      // Circle collision against the 3 named autonomous NPCs (triggers Gemini dialogue!)
      const npcRadius = this.npcs.getRadius();
      const minNpcDist = radius + npcRadius;
      const npcPositions = this.npcs.getPositions();
      for (const npc of npcPositions) {
        const dx = resolvedX - npc.x;
        const dz = resolvedZ - npc.z;
        const distSq = dx * dx + dz * dz;
        if (distSq < minNpcDist * minNpcDist) {
          if (distSq > 0.0001) {
            const dist = Math.sqrt(distSq);
            const overlap = minNpcDist - dist;
            resolvedX += (dx / dist) * overlap;
            resolvedZ += (dz / dist) * overlap;
          } else {
            resolvedX += minNpcDist;
          }
          hitNamedNpcId = npc.id;
          hitPersonKey = `npc-${npc.id}`;
        }
      }
    }

    // Oriented bounding box collision against moving cars
    const carHalfW = 0.98;
    const carHalfL = 1.98;
    for (let i = 0; i < this.world.cars.length; i++) {
      const car = this.world.cars[i];
      const cx = car.group.position.x;
      const cz = car.group.position.z;
      const ry = car.group.rotation.y;
      const cosR = Math.cos(ry);
      const sinR = Math.sin(ry);
      const dx = resolvedX - cx;
      const dz = resolvedZ - cz;
      // World delta -> Car local space
      const lx = dx * cosR - dz * sinR;
      const lz = dx * sinR + dz * cosR;
      const clx = THREE.MathUtils.clamp(lx, -carHalfW, carHalfW);
      const clz = THREE.MathUtils.clamp(lz, -carHalfL, carHalfL);
      const dlx = lx - clx;
      const dlz = lz - clz;
      const distSq = dlx * dlx + dlz * dlz;
      if (distSq < radius * radius) {
        let pushLX = 0;
        let pushLZ = 0;
        if (distSq > 0.0001) {
          const dist = Math.sqrt(distSq);
          const overlap = radius - dist;
          pushLX = (dlx / dist) * overlap;
          pushLZ = (dlz / dist) * overlap;
        } else {
          // Player center inside car OBB: push out along nearest edge
          const penX = carHalfW + radius - Math.abs(lx);
          const penZ = carHalfL + radius - Math.abs(lz);
          if (penX < penZ) pushLX = (lx >= 0 ? 1 : -1) * penX;
          else pushLZ = (lz >= 0 ? 1 : -1) * penZ;
        }
        // Car local push -> World space
        resolvedX += pushLX * cosR + pushLZ * sinR;
        resolvedZ += -pushLX * sinR + pushLZ * cosR;
        hitCarKey = `car-${i}`;
      }
    }

    if (hitCarKey && this.started) {
      // Car collision: stop the bicycle immediately, set score to 0, and end the game
      this.speed = 0;
      const nextAllowed = this.hitCooldowns.get(hitCarKey) ?? -Infinity;
      if (this.elapsed >= nextAllowed) {
        this.hitCooldowns.set(hitCarKey, this.elapsed + 1.4);
        const lost = this.score;
        this.score = 0;
        this.recordPenalty(lost, 'car');
        this.audio.playBump(true);
        this.bumpCooldown = 0.45;
        this.triggerGameOver('car');
      }
    } else if (hitPersonKey && this.started) {
      // Person / NPC collision: keep speed, deduct 50 points, trigger Gemini reaction if named NPC
      if (hitNamedNpcId) {
        this.npcs.handlePlayerCollision(hitNamedNpcId, preCollisionSpeedKmh);
      }
      const nextAllowed = this.hitCooldowns.get(hitPersonKey) ?? -Infinity;
      if (this.elapsed >= nextAllowed) {
        this.hitCooldowns.set(hitPersonKey, this.elapsed + 1.4);
        this.applyPenalty(50, 'person');
        this.audio.playBump(true);
        this.bumpCooldown = 0.45;
      }
    } else if (hitObjectKey && this.started) {
      // Object collision (trees, buildings, stalls, etc.): keep speed, deduct 5 points
      const nextAllowed = this.hitCooldowns.get(hitObjectKey) ?? -Infinity;
      if (this.elapsed >= nextAllowed) {
        this.hitCooldowns.set(hitObjectKey, this.elapsed + 1.1);
        this.applyPenalty(5, 'object');
        this.audio.playBump(false);
        this.bumpCooldown = 0.45;
      }
    }

    // City speed limit check: deduct 10 points when exceeding 15 km/h inside the city
    if (this.started && !this.gameOver) {
      const inCity = this.isInCity(resolvedX, resolvedZ);
      const currentSpeedKmh = Math.abs(this.speed) * 3.6;
      if (inCity && currentSpeedKmh > CITY_SPEED_LIMIT_KMH + 0.05) {
        if (this.speedingCooldown <= 0) {
          this.speedingCooldown = 2.5;
          this.audio.playSpeedWarning();
          this.applyPenalty(10, 'speed');
        }
      }
    }

    const moved = Math.hypot(resolvedX - this.posX, resolvedZ - this.posZ);
    if (this.started && moved < 2) {
      this.distanceMeters += moved;
    }

    this.posX = resolvedX;
    this.posZ = resolvedZ;

    // Slightly elevate bike when crossing sidewalks/plaza smoothly
    const onCentralPlaza = Math.hypot(this.posX, this.posZ) < 20.5;
    const targetY = onCentralPlaza ? 0.055 : 0.032;
    this.bike.root.position.set(
      this.posX,
      THREE.MathUtils.damp(this.bike.root.position.y, targetY, 10, dt),
      this.posZ
    );
    this.bike.root.rotation.y = this.heading;

    const isActivelyBraking =
      keyboardHandbrake ||
      (touchBrake && Math.abs(this.speed) > 0.05) ||
      (brake && this.speed > 0.2);
    this.bike.updateAnimation(dt, this.speed, this.steerAngle, this.rollAngle, accel, isActivelyBraking, sprint && accel);

    this.audio.update(dt, this.speed, accel, isActivelyBraking, this.started);

    // District detection & discovery
    if (this.started) {
      let activeName = 'Calle del Pueblo';
      for (const d of this.world.districts) {
        const dist = Math.hypot(this.posX - d.x, this.posZ - d.z);
        if (dist <= d.radius) {
          activeName = d.name;
          if (!this.visitedIds.has(d.id)) {
            this.visitedIds.add(d.id);
            this.pendingDiscovery = d;
            this.discoveryTimer = 3.6;
            this.audio.playDiscoveryChime();
            this.saveProgress();
          }
          break;
        }
      }
      this.currentDistrict = activeName;
    }
  }

  private stepCamera(dt: number) {
    // Gently return free-look offset when not dragging
    if (!this.isDragging) {
      this.lookYawOffset = THREE.MathUtils.damp(this.lookYawOffset, 0, 3.8, dt);
      this.lookPitchOffset = THREE.MathUtils.damp(this.lookPitchOffset, 0, 3.8, dt);
    }

    const fwdX = -Math.sin(this.heading);
    const fwdZ = -Math.cos(this.heading);
    const viewYaw = this.heading + this.lookYawOffset;
    const camBackX = Math.sin(viewYaw);
    const camBackZ = Math.cos(viewYaw);

    if (!this.started) {
      // Gentle scenic showcase orbit behind bicycle overlooking Plaza Mayor
      this.idleOrbitAngle += dt * 0.14;
      const orbitDist = 7.4;
      const ox = Math.sin(this.idleOrbitAngle * 0.6) * 2.6;
      _camDesired.set(this.posX + ox + 1.2, 3.65, this.posZ + orbitDist);
      _lookTarget.set(this.posX - 0.5, 1.55, this.posZ - 14);
      this.camera.position.lerp(_camDesired, 1 - Math.exp(-3 * dt));
      this.camera.lookAt(_lookTarget);
      return;
    }

    // Dynamic subtle FOV widening at higher speeds
    const speedRatio = Math.min(1, Math.abs(this.speed) / 11);
    const targetFov =
      this.cameraMode === 'first'
        ? 66 + speedRatio * 10
        : this.cameraMode === 'overview'
          ? 54 + speedRatio * 4
          : 56 + speedRatio * 9;
    this.camera.fov = THREE.MathUtils.damp(this.camera.fov, targetFov, 5.5, dt);
    this.camera.updateProjectionMatrix();

    if (this.cameraMode === 'first') {
      // First-person cockpit right behind handlebars & flower basket!
      const headX = this.posX + fwdX * 0.18;
      const headZ = this.posZ + fwdZ * 0.18;
      _camDesired.set(headX, 1.62, headZ);
      this.camera.position.copy(_camDesired);
      const lookX = this.posX - Math.sin(viewYaw) * 14;
      const lookZ = this.posZ - Math.cos(viewYaw) * 14;
      _lookTarget.set(lookX, 1.38 + this.lookPitchOffset * 5, lookZ);
      this.camera.lookAt(_lookTarget);
    } else if (this.cameraMode === 'overview') {
      // Scenic elevated view over town rooftops
      const dist = 16.5;
      const height = 14.5 + this.lookPitchOffset * 6;
      _camDesired.set(this.posX + camBackX * dist, height, this.posZ + camBackZ * dist);
      this.camera.position.lerp(_camDesired, 1 - Math.exp(-5.5 * dt));
      _lookTarget.set(this.posX + fwdX * 5, 1.2, this.posZ + fwdZ * 5);
      this.camera.lookAt(_lookTarget);
    } else {
      // Third-person smooth chase camera
      const dist = 6.6 + speedRatio * 1.1;
      const height = 3.25 + this.lookPitchOffset * 2.5;
      _camDesired.set(this.posX + camBackX * dist, height, this.posZ + camBackZ * dist);
      this.camera.position.lerp(_camDesired, 1 - Math.exp(-6.5 * dt));
      _lookTarget.set(this.posX + fwdX * 6.5, 1.45, this.posZ + fwdZ * 6.5);
      this.camera.lookAt(_lookTarget);
    }
  }

  private emitHud() {
    const speedKmh = Math.abs(this.speed) * 3.6;
    const speedRatio = Math.min(1, Math.abs(this.speed) / 11.2);
    const gearLabel =
      this.speed < -0.15
        ? 'R'
        : speedKmh < 1
          ? 'N'
          : speedKmh < 10
            ? '1'
            : speedKmh < 18
              ? '2'
              : speedKmh < 26
                ? '3'
                : speedKmh < 34
                  ? '4'
                  : '5';

    this.onHudUpdate({
      speedKmh: Math.round(speedKmh),
      distanceKm: this.distanceMeters / 1000,
      headingDeg: ((THREE.MathUtils.radToDeg(this.heading) % 360) + 360) % 360,
      x: this.posX,
      z: this.posZ,
      isBraking:
        this.keys.handbrake ||
        (this.virtualControls.handbrake && Math.abs(this.speed) > 0.05) ||
        ((this.keys.brake || this.virtualControls.brake) && this.speed > 0.2),
      isSprinting: (this.keys.sprint || this.virtualControls.sprint) && (this.keys.accelerate || this.virtualControls.accelerate),
      currentDistrict: this.currentDistrict,
      visitedIds: Array.from(this.visitedIds),
      totalDistricts: this.world.districts.length,
      newlyDiscovered: this.pendingDiscovery,
      started: this.started,
      speedRatio,
      steerDeg: Math.round(THREE.MathUtils.radToDeg(this.steerAngle)),
      gearLabel,
      score: this.score,
      lastPenalty: this.lastPenalty,
      inCity: this.isInCity(this.posX, this.posZ),
      gameOver: this.gameOver,
      gameOverReason: this.gameOverReason,
      npcs: this.npcs.projectToHud(
        this.camera,
        this.container.clientWidth || window.innerWidth,
        Math.max(1, this.container.clientHeight || window.innerHeight),
        this.posX,
        this.posZ
      ),
      nearbyNpcId:
        this.started && !this.gameOver
          ? this.npcs.getNearestNpcIdWithin(this.posX, this.posZ, 6.0)
          : null,
    });
  }

  private isInCity(x: number, z: number): boolean {
    return Math.abs(x) <= CITY_HALF_SIZE && Math.abs(z) <= CITY_HALF_SIZE;
  }

  private triggerGameOver(reason: GameOverReason) {
    this.gameOver = true;
    this.gameOverReason = reason;
    this.speed = 0;
    this.clearInputs();
    this.emitHud();
  }

  private applyPenalty(amount: number, source: 'object' | 'person' | 'car' | 'speed') {
    this.score = Math.max(0, this.score - amount);
    this.recordPenalty(amount, source);
    if (this.score === 0) {
      this.triggerGameOver('score');
    }
  }

  private recordPenalty(amount: number, source: 'object' | 'person' | 'car' | 'speed') {
    this.penaltySeq += 1;
    this.lastPenalty = { id: this.penaltySeq, amount, source };
    this.penaltyTimer = 1.9;
    this.emitHud();
  }

  public dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    this.saveProgress();

    window.removeEventListener('resize', this.boundResize);
    window.removeEventListener('keydown', this.boundKeyDown, true);
    window.removeEventListener('keyup', this.boundKeyUp, true);
    window.removeEventListener('blur', this.boundBlur);
    this.renderer.domElement.removeEventListener('pointerdown', this.boundPointerDown);
    window.removeEventListener('pointermove', this.boundPointerMove);
    window.removeEventListener('pointerup', this.boundPointerUp);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.boundContextLost);
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.boundContextRestored);

    this.audio.dispose();
    this.npcs.dispose();
    this.world.dispose();
    this.bike.dispose();
    this.textures.dispose();
    this.envMap?.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
