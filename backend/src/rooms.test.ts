import { describe, expect, it } from 'vitest';
import { Rooms, parseClientMsg, sanitizeName, type Conn } from './rooms.js';
import type { ServerMsg } from './protocol.js';

let ids = 0;
function client() {
  const inbox: ServerMsg[] = [];
  const conn: Conn = { id: ++ids, send: m => inbox.push(m) };
  return { conn, inbox, last: () => inbox[inbox.length - 1] };
}
function setup() {
  let seed = 0;
  const rooms = new Rooms(() => (seed++ % 24) / 24);
  const host = client();
  rooms.create(host.conn, 'Host', 'classic');
  const code = (host.last() as Extract<ServerMsg, { t: 'joined' }>).code;
  return { rooms, host, code };
}

describe('Rooms', () => {
  it('creates a room with a 4-letter code and the creator as host', () => {
    const { host, code } = setup();
    expect(code).toMatch(/^[A-HJ-NP-Z]{4}$/);
    expect(host.last()).toMatchObject({ t: 'joined', you: host.conn.id, host: host.conn.id, mode: 'classic', players: [{ name: 'Host', char: 0 }] });
  });

  it('joins case-insensitively, gives each player a free character and tells the others', () => {
    const { rooms, host, code } = setup();
    const a = client(), b = client();
    rooms.join(a.conn, code.toLowerCase(), 'Ana');
    rooms.join(b.conn, ` ${code} `, 'Bob');
    expect(b.last()).toMatchObject({ t: 'joined', host: host.conn.id });
    expect((b.last() as Extract<ServerMsg, { t: 'joined' }>).players.map(p => p.char)).toEqual([0, 1, 2]);
    expect(host.last()).toMatchObject({ t: 'players', players: [{ name: 'Host' }, { name: 'Ana' }, { name: 'Bob' }] });
  });

  it('rejects unknown codes, full rooms and started games', () => {
    const { rooms, host, code } = setup();
    const x = client();
    rooms.join(x.conn, 'ZZZZ', 'X');
    expect(x.last()).toEqual({ t: 'error', reason: 'not_found' });
    for (let i = 0; i < 3; i++) rooms.join(client().conn, code, 'P');
    rooms.join(x.conn, code, 'X');
    expect(x.last()).toEqual({ t: 'error', reason: 'full' });

    const s = setup(), y = client();
    s.rooms.start(s.host.conn);
    s.rooms.join(y.conn, s.code, 'Y');
    expect(y.last()).toEqual({ t: 'error', reason: 'started' });
    expect(host.inbox.length).toBeGreaterThan(0);
  });

  it('only lets the host start, and announces the mode to everyone', () => {
    const { rooms, host, code } = setup();
    const a = client();
    rooms.join(a.conn, code, 'Ana');
    rooms.start(a.conn);
    expect(a.last()).toEqual({ t: 'error', reason: 'not_host' });
    rooms.start(host.conn);
    expect(host.last()).toEqual({ t: 'started', mode: 'classic', map: { id: 'bunker' } });
    expect(a.last()).toEqual({ t: 'started', mode: 'classic', map: { id: 'bunker' } });
  });

  it('relays to everyone else, to the host, or to one player, stamping the sender', () => {
    const { rooms, host, code } = setup();
    const a = client(), b = client();
    rooms.join(a.conn, code, 'Ana'); rooms.join(b.conn, code, 'Bob');
    const before = host.inbox.length;
    rooms.relay(a.conn, 'all', { k: 1 });
    expect(host.last()).toEqual({ t: 'msg', from: a.conn.id, d: { k: 1 } });
    expect(b.last()).toEqual({ t: 'msg', from: a.conn.id, d: { k: 1 } });
    expect(a.inbox.some(m => m.t === 'msg')).toBe(false);
    rooms.relay(b.conn, 'host', 'h');
    expect(host.inbox.length).toBe(before + 2);
    rooms.relay(host.conn, a.conn.id, 'p');
    expect(a.last()).toEqual({ t: 'msg', from: host.conn.id, d: 'p' });
    expect(b.last()).toEqual({ t: 'msg', from: a.conn.id, d: { k: 1 } });
  });

  it('hands the lobby to the next player when the host leaves before the start', () => {
    const { rooms, host, code } = setup();
    const a = client();
    rooms.join(a.conn, code, 'Ana');
    rooms.leave(host.conn);
    expect(a.last()).toMatchObject({ t: 'players', host: a.conn.id, players: [{ name: 'Ana' }] });
  });

  it('closes a started game when the host leaves, and deletes empty rooms', () => {
    const { rooms, host, code } = setup();
    const a = client();
    rooms.join(a.conn, code, 'Ana');
    rooms.start(host.conn);
    rooms.leave(host.conn);
    expect(a.last()).toEqual({ t: 'closed', reason: 'host_left' });
    expect(rooms.size).toBe(0);
    expect(rooms.roomOf(a.conn.id)).toBeUndefined();

    const s = setup();
    s.rooms.leave(s.host.conn);
    expect(s.rooms.size).toBe(0);
  });

  it('refuses to create or join twice from the same connection', () => {
    const { rooms, host, code } = setup();
    rooms.join(host.conn, code, 'Again');
    expect(host.last()).toEqual({ t: 'error', reason: 'in_room' });
  });
});

describe('parseClientMsg / sanitizeName', () => {
  it('accepts well-formed messages and rejects the rest', () => {
    expect(parseClientMsg('{"t":"create","name":"A","mode":"hell"}')).toEqual({ t: 'create', name: 'A', mode: 'hell' });
    expect(parseClientMsg('{"t":"send","to":3,"d":[1]}')).toEqual({ t: 'send', to: 3, d: [1] });
    expect(parseClientMsg('{"t":"create","name":"A","mode":"easy"}')).toBeNull();
    expect(parseClientMsg('{"t":"send","to":"everyone"}')).toBeNull();
    expect(parseClientMsg('not json')).toBeNull();
    expect(parseClientMsg('null')).toBeNull();
  });

  it('strips markup and caps the length of player names', () => {
    expect(sanitizeName('<b>Zoé</b>', 'P')).toBe('bZoéb');
    expect(sanitizeName('a'.repeat(40), 'P')).toHaveLength(16);
    expect(sanitizeName('   ', 'Player 2')).toBe('Player 2');
    expect(sanitizeName(42, 'Player 1')).toBe('Player 1');
  });
});
