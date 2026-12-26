export type CameraMode = 'chase' | 'first' | 'overview';

export type TimeOfDay = 'morning' | 'afternoon' | 'sunset';

export type BikeColorId = 'teal' | 'cobalt' | 'amber' | 'crimson' | 'sage';

export interface BikeColorOption {
  id: BikeColorId;
  label: string;
  hex: string;
}

export const BIKE_COLORS: BikeColorOption[] = [
  { id: 'teal', label: 'Verde agua', hex: '#0d7a73' },
  { id: 'cobalt', label: 'Azul cobalto', hex: '#2858a8' },
  { id: 'amber', label: 'Mostaza', hex: '#c7831c' },
  { id: 'crimson', label: 'Rojo teja', hex: '#b63b36' },
  { id: 'sage', label: 'Salvia', hex: '#4f7359' },
];

export interface DistrictDef {
  id: string;
  name: string;
  subtitle: string;
  x: number;
  z: number;
  radius: number;
  color: string;
}

export interface AABBCollider {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  kind?: 'solid' | 'tree';
  id?: string;
}

export interface ControlState {
  accelerate: boolean;
  brake: boolean;
  handbrake: boolean;
  left: boolean;
  right: boolean;
  sprint: boolean;
}

export interface ScorePenalty {
  id: number;
  amount: number;
  source: 'object' | 'person' | 'car' | 'speed';
}

export type GameOverReason = 'car' | 'score';

export type NpcId = 'sofia' | 'mateo' | 'clara';

export type NpcMood =
  | 'alegre'
  | 'tranquilo'
  | 'cansado'
  | 'apresurado'
  | 'molesto'
  | 'sorprendido'
  | 'curioso'
  | 'sereno';

export interface NpcHudItem {
  id: NpcId;
  name: string;
  mood: NpcMood;
  energy: number;
  distanceMeters: number;
  screenX: number;
  screenY: number;
  visible: boolean;
  bubbleText: string | null;
  bubbleLoading: boolean;
  bubbleError: string | null;
  bubbleKind: 'player' | 'peer' | null;
}

export interface HudSnapshot {
  speedKmh: number;
  distanceKm: number;
  headingDeg: number;
  x: number;
  z: number;
  isBraking: boolean;
  isSprinting: boolean;
  currentDistrict: string;
  visitedIds: string[];
  totalDistricts: number;
  newlyDiscovered: DistrictDef | null;
  started: boolean;
  speedRatio: number;
  steerDeg: number;
  gearLabel: string;
  score: number;
  lastPenalty: ScorePenalty | null;
  inCity: boolean;
  gameOver: boolean;
  gameOverReason: GameOverReason | null;
  npcs: NpcHudItem[];
  nearbyNpcId: NpcId | null;
}

export const STORAGE_KEY = 'barrio_del_sol_progress_v1';
