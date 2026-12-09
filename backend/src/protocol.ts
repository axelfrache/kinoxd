// Lobby / relay protocol between the browser and the server.
// Keep in sync with frontend/src/net/protocol.ts (`ServerMsg` / `ClientMsg`).
// Game payloads (`d`) are opaque to the server: it only routes them between the players of a room.

export type Mode = 'classic' | 'hell';
export interface PlayerInfo { id: number; name: string; char: number }
/**
 * The map of a co-op room: one the server offers or the game ships with (by id), or a player's own map carried
 * whole (only when the server allows custom maps). Browsers validate a map's content; the server checks its shape.
 */
export type MapRef = { id: string } | { custom: Record<string, unknown> };
export interface MapInfo { id: string; name: string; author?: string }
/** `GET /api/maps`: which maps this server offers. */
export interface MapsConfig {
  /** Whether players may play their own maps (editor, imported files). */
  allowCustom: boolean;
  /** Maps shipped with the game that are kept: all of them, or these ids. */
  builtin: 'all' | string[];
  /** Map selected first. */
  default: string;
  /** The server's own maps (`GET /api/maps/<id>` for one's content). */
  maps: MapInfo[];
}

export type ClientMsg =
  | { t: 'create'; name: string; mode: Mode; map?: MapRef }
  | { t: 'join'; code: string; name: string }
  | { t: 'start' }
  | { t: 'send'; to: 'all' | 'host' | number; d: unknown }
  | { t: 'leave' };

export type ServerMsg =
  | { t: 'joined'; code: string; you: number; host: number; mode: Mode; map: MapRef; players: PlayerInfo[] }
  | { t: 'players'; host: number; players: PlayerInfo[] }
  | { t: 'started'; mode: Mode; map: MapRef }
  | { t: 'msg'; from: number; d: unknown }
  | { t: 'error'; reason: ErrorReason }
  | { t: 'closed'; reason: 'host_left' };

export type ErrorReason = 'not_found' | 'full' | 'started' | 'bad_request' | 'not_host' | 'not_in_room' | 'in_room' | 'map_unknown' | 'map_forbidden';

export const MAX_PLAYERS = 4;
export const NAME_MAX = 16;
