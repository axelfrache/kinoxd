import { MAX_PLAYERS, NAME_MAX, type ClientMsg, type ErrorReason, type MapRef, type Mode, type PlayerInfo, type ServerMsg } from './protocol.js';
import { loadMapCatalog, resolveMapRef, type MapCatalog } from './maps.js';

/** A connected client, independent of the transport (a WebSocket in production, a stub in tests). */
export interface Conn { id: number; send(msg: ServerMsg): void }

interface Member { conn: Conn; name: string; char: number }
export interface Room { code: string; mode: Mode; map: MapRef; host: number; started: boolean; members: Map<number, Member> }

// No I/O/0/1 so a code read aloud or off a screen is unambiguous.
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';

export function sanitizeName(raw: unknown, fallback: string) {
  const s = typeof raw === 'string' ? raw.replace(/[^\p{L}\p{N} _.-]/gu, '').trim().slice(0, NAME_MAX) : '';
  return s || fallback;
}

/**
 * Rooms of up to MAX_PLAYERS players. The first player is the host: their browser runs the
 * zombie / round simulation, the server only manages membership and relays game messages.
 */
export class Rooms {
  private rooms = new Map<string, Room>();
  private byConn = new Map<number, Room>();
  constructor(private random: () => number = Math.random, private maps: MapCatalog = loadMapCatalog({})) {}

  get size() { return this.rooms.size; }
  roomOf(connId: number) { return this.byConn.get(connId); }

  handle(conn: Conn, msg: ClientMsg) {
    switch (msg.t) {
      case 'create': return this.create(conn, msg.name, msg.mode, msg.map);
      case 'join': return this.join(conn, msg.code, msg.name);
      case 'start': return this.start(conn);
      case 'send': return this.relay(conn, msg.to, msg.d);
      case 'leave': return this.leave(conn);
    }
  }

  private fail(conn: Conn, reason: ErrorReason) { conn.send({ t: 'error', reason }); }

  private newCode() {
    for (;;) {
      let c = '';
      for (let i = 0; i < 4; i++) c += CODE_CHARS[Math.floor(this.random() * CODE_CHARS.length)];
      if (!this.rooms.has(c)) return c;
    }
  }

  private players(room: Room): PlayerInfo[] {
    return [...room.members.entries()].map(([id, m]) => ({ id, name: m.name, char: m.char }));
  }

  private broadcast(room: Room, msg: ServerMsg, except?: number) {
    for (const [id, m] of room.members) if (id !== except) m.conn.send(msg);
  }

  create(conn: Conn, name: string, mode: Mode, mapRef?: MapRef) {
    if (this.byConn.has(conn.id)) return this.fail(conn, 'in_room');
    if (mode !== 'classic' && mode !== 'hell') return this.fail(conn, 'bad_request');
    const map = resolveMapRef(this.maps, mapRef);
    if (typeof map === 'string') return this.fail(conn, map);
    const room: Room = { code: this.newCode(), mode, map, host: conn.id, started: false, members: new Map() };
    room.members.set(conn.id, { conn, name: sanitizeName(name, 'Player 1'), char: 0 });
    this.rooms.set(room.code, room); this.byConn.set(conn.id, room);
    conn.send({ t: 'joined', code: room.code, you: conn.id, host: room.host, mode, map, players: this.players(room) });
  }

  join(conn: Conn, rawCode: string, name: string) {
    if (this.byConn.has(conn.id)) return this.fail(conn, 'in_room');
    const room = this.rooms.get(String(rawCode ?? '').trim().toUpperCase());
    if (!room) return this.fail(conn, 'not_found');
    if (room.started) return this.fail(conn, 'started');
    if (room.members.size >= MAX_PLAYERS) return this.fail(conn, 'full');
    // each player gets a different character: the lowest free slot
    const used = new Set([...room.members.values()].map(m => m.char));
    let char = 0; while (used.has(char)) char++;
    room.members.set(conn.id, { conn, name: sanitizeName(name, 'Player ' + (room.members.size + 1)), char });
    this.byConn.set(conn.id, room);
    conn.send({ t: 'joined', code: room.code, you: conn.id, host: room.host, mode: room.mode, map: room.map, players: this.players(room) });
    this.broadcast(room, { t: 'players', host: room.host, players: this.players(room) }, conn.id);
  }

  start(conn: Conn) {
    const room = this.byConn.get(conn.id);
    if (!room) return this.fail(conn, 'not_in_room');
    if (room.host !== conn.id) return this.fail(conn, 'not_host');
    if (room.started) return;
    room.started = true;
    this.broadcast(room, { t: 'started', mode: room.mode, map: room.map });
  }

  relay(conn: Conn, to: 'all' | 'host' | number, d: unknown) {
    const room = this.byConn.get(conn.id);
    if (!room) return this.fail(conn, 'not_in_room');
    const msg: ServerMsg = { t: 'msg', from: conn.id, d };
    if (to === 'all') this.broadcast(room, msg, conn.id);
    else {
      const target = room.members.get(to === 'host' ? room.host : to);
      if (target && target.conn.id !== conn.id) target.conn.send(msg);
    }
  }

  /** Also called when the socket closes. */
  leave(conn: Conn) {
    const room = this.byConn.get(conn.id);
    if (!room) return;
    room.members.delete(conn.id); this.byConn.delete(conn.id);
    if (room.members.size === 0) { this.rooms.delete(room.code); return; }
    if (room.host === conn.id) {
      if (room.started) {
        // the host's browser was running the simulation: the game cannot go on without it
        this.broadcast(room, { t: 'closed', reason: 'host_left' });
        for (const id of room.members.keys()) this.byConn.delete(id);
        this.rooms.delete(room.code);
        return;
      }
      room.host = room.members.keys().next().value!;
    }
    this.broadcast(room, { t: 'players', host: room.host, players: this.players(room) });
  }
}

/** Validates an incoming frame; returns null when it is not a well-formed client message. */
export function parseClientMsg(raw: string): ClientMsg | null {
  let m: unknown;
  try { m = JSON.parse(raw); } catch { return null; }
  if (!m || typeof m !== 'object') return null;
  const o = m as Record<string, unknown>;
  switch (o.t) {
    case 'create': {
      if (typeof o.name !== 'string' || (o.mode !== 'classic' && o.mode !== 'hell')) return null;
      const map = parseMapRef(o.map);
      if (map === null) return null;
      return map ? { t: 'create', name: o.name, mode: o.mode, map } : { t: 'create', name: o.name, mode: o.mode };
    }
    case 'join': return typeof o.code === 'string' && typeof o.name === 'string' ? { t: 'join', code: o.code, name: o.name } : null;
    case 'start': return { t: 'start' };
    case 'leave': return { t: 'leave' };
    case 'send': {
      const to = o.to;
      if (to !== 'all' && to !== 'host' && !(typeof to === 'number' && Number.isInteger(to))) return null;
      return { t: 'send', to, d: o.d };
    }
    default: return null;
  }
}

/** `undefined` when absent, `null` when malformed. */
function parseMapRef(v: unknown): MapRef | undefined | null {
  if (v === undefined) return undefined;
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  if (typeof o.id === 'string') return { id: o.id };
  if (o.custom && typeof o.custom === 'object' && !Array.isArray(o.custom)) return { custom: o.custom as Record<string, unknown> };
  return null;
}
