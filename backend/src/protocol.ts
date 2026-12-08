// Lobby / relay protocol between the browser and the server.
// Keep in sync with frontend/src/net/protocol.ts (`ServerMsg` / `ClientMsg`).
// Game payloads (`d`) are opaque to the server: it only routes them between the players of a room.

export type Mode = 'classic' | 'hell';
export interface PlayerInfo { id: number; name: string; char: number }

export type ClientMsg =
  | { t: 'create'; name: string; mode: Mode }
  | { t: 'join'; code: string; name: string }
  | { t: 'start' }
  | { t: 'send'; to: 'all' | 'host' | number; d: unknown }
  | { t: 'leave' };

export type ServerMsg =
  | { t: 'joined'; code: string; you: number; host: number; mode: Mode; players: PlayerInfo[] }
  | { t: 'players'; host: number; players: PlayerInfo[] }
  | { t: 'started'; mode: Mode }
  | { t: 'msg'; from: number; d: unknown }
  | { t: 'error'; reason: ErrorReason }
  | { t: 'closed'; reason: 'host_left' };

export type ErrorReason = 'not_found' | 'full' | 'started' | 'bad_request' | 'not_host' | 'not_in_room' | 'in_room';

export const MAX_PLAYERS = 4;
export const NAME_MAX = 16;
