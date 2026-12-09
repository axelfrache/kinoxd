// ---------- Lobby / relay envelope (keep in sync with backend/src/protocol.ts) ----------
export type Mode = 'classic' | 'hell';
export interface PlayerInfo { id: number; name: string; char: number }
/** A room's map: one the server offers or the game ships with (by id), or a player's own map carried whole. */
export type MapRef = { id: string } | { custom: unknown };
export interface MapInfo { id: string; name: string; author?: string }
/** `GET /api/maps`: which maps this server offers. */
export interface MapsConfig { allowCustom: boolean; builtin: 'all' | string[]; default: string; maps: MapInfo[] }

export type ClientMsg =
  | { t: 'create'; name: string; mode: Mode; map?: MapRef }
  | { t: 'join'; code: string; name: string }
  | { t: 'start' }
  | { t: 'send'; to: 'all' | 'host' | number; d: GameMsg }
  | { t: 'leave' };

export type ServerMsg =
  | { t: 'joined'; code: string; you: number; host: number; mode: Mode; map: MapRef; players: PlayerInfo[] }
  | { t: 'players'; host: number; players: PlayerInfo[] }
  | { t: 'started'; mode: Mode; map: MapRef }
  | { t: 'msg'; from: number; d: GameMsg }
  | { t: 'error'; reason: string }
  | { t: 'closed'; reason: 'host_left' };

// ---------- Game messages, relayed as-is by the server ----------
// The host's browser runs the zombies and the rounds; every client simulates its own player,
// weapons and economy, and reports hits on zombies to the host.

/** [id, type, x, y, z, rotY, anim, hp, flags (1 = enraged)] — positions rounded to the centimetre. */
export type ZSnap = [number, number, number, number, number, number, number, number, number];
export type Vec3 = [number, number, number];
/** 0 alive, 1 down (can be revived), 2 dead (respawns next round). */
export type LifeState = 0 | 1 | 2;
/** 0 idle, 1 walk, 2 run, 3 crouch. */
export type PeerAnim = 0 | 1 | 2 | 3;
/** Kill effect: 0 none, 1 electric, 2 burn. */
export type KillFx = 0 | 1 | 2;
export type DropId = 'max' | 'x2' | 'insta' | 'nuke';

/** pt = view pitch, m = held weapon id (WEAPONS key, '' for none), l = its Overclock level. */
export interface PeerSnap { p: Vec3; yaw: number; pt: number; m: string; l: number; a: PeerAnim; st: LifeState; pts: number; kills: number }

export type GameMsg =
  // host → all, ~15 Hz: zombies, round, barricades
  | { k: 'snap'; r: number; ir: boolean; dog: boolean; w: number[]; z: ZSnap[] }
  // any → all, ~15 Hz: the sender's player
  | { k: 'pl'; s: PeerSnap }
  // host → all: a zombie died (drives the death animation on the replicas)
  | { k: 'zdie'; id: number; h: boolean; f?: Vec3; o: KillFx }
  // guest → host: damage dealt to a zombie; the host answers the shooter with an award
  | { k: 'hit'; id: number; dmg: number; h: boolean; f?: Vec3; o: KillFx; pts?: number; np?: boolean }
  | { k: 'award'; n: number; kill: boolean; head: boolean }
  // host → one guest: a zombie hit them (kb = knockback direction × strength)
  | { k: 'hurt'; dmg: number; kb?: [number, number] }
  // shared world: doors, traps, barricade repairs (to the host), power-ups
  | { k: 'door'; i: number }
  | { k: 'trap'; i: number }
  | { k: 'rep'; i: number }
  | { k: 'drop'; key: number; id: DropId; x: number; z: number; y?: number }
  | { k: 'pick'; key: number }
  // a teammate finished reviving the receiver
  | { k: 'revive' }
  // cosmetic: other players' shots and explosions
  | { k: 'shot'; s: string }
  | { k: 'knife' }
  | { k: 'boom'; p: Vec3; r: number; c: number; small: boolean }
  // host → all: everyone is down, the game is over
  | { k: 'over' };

export const r2 = (v: number) => Math.round(v * 100) / 100;
