// Kinoxd map format (`*.kinoxd-map.json`). Pure data, no Three.js: shared by the game, the editor and the tests.
//
// The world is axis-aligned (the game's colliders are axis-aligned boxes): rooms are rectangles, walls run along
// their edges, windows and doors are cut into those walls, objects stand in the rooms or hang on the walls.
// Coordinates are metres on the ground plane: [x, z], with -Z = north. Rooms, openings and objects sit on a floor
// (0 = ground floor, the default); stairs climb from their floor to the one above.

export const MAP_FORMAT = 'kinoxd-map';
/** Version 2 added floors and stairs; version 1 files are read as ground-floor-only maps. */
export const MAP_VERSION = 2;
/** Floors a map can have (ground floor included). */
export const FLOORS = 3;
export const FLOOR_LABELS = ['Ground floor', '1st floor', '2nd floor'];
/** A straight flight of stairs: length along its facing, width across, in metres. */
export const STAIRS = { length: 5.2, width: 2 };

export type Vec2 = [number, number];
/** Direction something faces: N = -Z, E = +X, S = +Z, W = -X. */
export type Facing = 'N' | 'E' | 'S' | 'W';
export const FACINGS: Facing[] = ['N', 'E', 'S', 'W'];
export const FACING_VEC: Record<Facing, Vec2> = { N: [0, -1], E: [1, 0], S: [0, 1], W: [-1, 0] };
/** Yaw (rotation about Y) of a model built facing +Z once turned to `f`. */
export const facingYaw = (f: Facing) => Math.atan2(FACING_VEC[f][0], FACING_VEC[f][1]);

export type Theme = 'bunker' | 'warehouse' | 'office' | 'concrete' | 'manor' | 'stone';
export const THEMES: Record<Theme, { label: string; color: string }> = {
  bunker: { label: 'Bunker', color: '#8a7a52' },
  warehouse: { label: 'Warehouse', color: '#4f6a80' },
  office: { label: 'Office', color: '#7d7258' },
  concrete: { label: 'Concrete', color: '#6b6b6b' },
  manor: { label: 'Manor', color: '#7a3a2e' },
  stone: { label: 'Stone', color: '#7f786a' },
};

/** Interior of a room: [minX, minZ, maxX, maxZ], i.e. the centre lines of its walls. */
export type Rect = [number, number, number, number];
export interface MapRoom {
  id: string; name: string; rect: Rect; theme: Theme;
  /** Open from the start (players spawn in a start room; the others open with their doors). */
  start?: boolean;
  /** Ceiling lights; spread automatically over the room when absent. */
  lights?: Vec2[];
  /** Floor the room is on (0 = ground floor when absent). */
  floor?: number;
  /** Upstairs: where the room has no floor, open onto the room below (a mezzanine round a hall, a double-height room). */
  voids?: MapVoid[];
}
/** A hole in a room's floor, with a railing round it unless players may drop through (`drop`). */
export interface MapVoid { rect: Rect; drop?: boolean }

/** Cut into a wall: `at` is the centre of the opening on the wall's centre line. */
export interface MapOpening { type: 'window' | 'door'; at: Vec2; width: number; cost?: number; floor?: number }

/** Something hung on a wall: `at` is on the wall's centre line, `facing` points into the room it is seen from. */
export interface WallMount { at: Vec2; facing: Facing }

export type TrapKind = 'electric' | 'fire' | 'shutters';
export type MapObject = (
  | { kind: 'spawn'; at: Vec2 }
  | { kind: 'perk'; perk: string; at: Vec2 }
  | { kind: 'wallbuy'; weapon: string; at: Vec2; facing: Facing }
  | { kind: 'box'; at: Vec2; facing: Facing }
  | { kind: 'overclock'; at: Vec2; facing: Facing }
  | { kind: 'prop'; model: string; at: Vec2; rot?: number; size?: number; y?: number; collide?: boolean }
  /** Electric doorway: `at` is the centre of a door. */
  | { kind: 'trap'; trap: 'electric'; at: Vec2; switch: WallMount }
  /** Fire grate, 2 × 3.6 m (rot 1 = turned a quarter). */
  | { kind: 'trap'; trap: 'fire'; at: Vec2; rot?: 0 | 1; switch: WallMount }
  /** Armored shutters on every window of the room the switch is in. */
  | { kind: 'trap'; trap: 'shutters'; switch: WallMount }
  /** A flight of stairs centred on `at`, climbing toward `facing` to the floor above; a price closes it until bought. */
  | { kind: 'stairs'; at: Vec2; facing: Facing; cost?: number }
) & {
  /** Floor the object is on (0 = ground floor when absent); for stairs, the floor they start from. */
  floor?: number;
};
export type ObjectKind = MapObject['kind'];

export interface MapData {
  format: typeof MAP_FORMAT; version: typeof MAP_VERSION;
  id: string; name: string; author?: string;
  /** Decor outside: the night street (made for the Bunker layout) or nothing but the ground. */
  exterior?: 'street' | 'grounds' | 'none';
  rooms: MapRoom[]; openings: MapOpening[]; objects: MapObject[];
}

// ---------- what maps may reference (checked against the game's own tables in the tests) ----------
export const PERK_IDS = ['iron', 'quick', 'wind', 'energy', 'double'] as const;
export const PERK_LABELS: Record<string, string> = { iron: 'Colossus Cola', quick: 'Lightning Soda', wind: 'Phoenix Tonic', energy: 'Marathon Malt', double: 'Rapid Fizz' };
export const PERK_COLORS: Record<string, string> = { iron: '#ff7a5a', quick: '#6fd0ff', wind: '#7dffa8', energy: '#ffd24a', double: '#ff9a3a' };
/** Weapons sold off the walls. */
export const WALLBUY_WEAPONS = ['shotgun', 'smg', 'ar'] as const;
export const WEAPON_LABELS: Record<string, string> = { shotgun: 'Sawback 12', smg: 'Kestrel', ar: 'Ravager' };
/** Props that can be placed (interior and street pieces from the asset list). */
export const PROP_MODELS = [
  'barrel', 'pallet', 'palletBroken', 'couch', 'pipes', 'wheels', 'trash1', 'trash2', 'cinder', 'crate', 'wheel',
  'barrierP', 'barrierT', 'barrierT2', 'cone', 'cone2', 'containerR', 'containerG', 'hydrant', 'streetLight', 'trafficLight',
  'truck', 'pickup', 'sports', 'truckA', 'pickupA', 'sportsCar', 'waterTower', 'sign', 'blood1', 'blood2', 'blood3',
  'bookcase', 'tableLarge', 'chair', 'bench', 'bookStand', 'books1', 'books2', 'candleStand', 'candles3', 'chandelier',
  'chestWood', 'cabinet', 'bed', 'nightstand', 'banner1', 'banner2', 'shield', 'weaponStand', 'wallLantern', 'vase1',
  'vase2', 'vaseBroken', 'cauldron', 'pot', 'barrelApples', 'crateCarrots', 'shelfBottles', 'shelfArch', 'workbench', 'stool',
  'bucket', 'cage', 'potion', 'plate', 'mug', 'bookRow1', 'bookRow2', 'bookRow3', 'skull', 'skullCandle', 'candlesMelted', 'coffin', 'jackOLantern',
  'ribcage', 'bone', 'deadTree', 'plaqueCandles', 'crypt', 'coffinOld', 'shovel', 'fireBasket', 'urn', 'rocks',
  'pine', 'benchOld', 'obelisk', 'rug', 'rugRound',
] as const;
export const TRAP_KINDS: TrapKind[] = ['electric', 'fire', 'shutters'];
export const TRAP_LABELS: Record<TrapKind, string> = { electric: 'Electric doorway', fire: 'Fire grate', shutters: 'Armored shutters' };

/** Limits that keep a map (and a co-op room carrying it) small. */
export const LIMITS = { rooms: 32, openings: 96, objects: 600, coord: 120, roomMin: 3, roomMax: 80, bytes: 48 * 1024, nameLen: 40 };

/** Floor of a room, opening or object. */
export const floorOf = (x: { floor?: number }) => x.floor ?? 0;

export const blankMap = (): MapData => ({
  format: MAP_FORMAT, version: MAP_VERSION, id: 'my-map', name: 'My map', author: '', exterior: 'none',
  rooms: [{ id: 'A', name: 'Start room', rect: [-6, -6, 6, 6], theme: 'bunker', start: true }],
  openings: [{ type: 'window', at: [0, -6], width: 2 }],
  objects: [{ kind: 'spawn', at: [0, 2] }, { kind: 'box', at: [-3, 5.25], facing: 'N' }, { kind: 'overclock', at: [4.75, 0], facing: 'W' }],
});

/** File name for an exported map. */
export const mapFileName = (m: MapData) => `${m.id || 'map'}.kinoxd-map.json`;
