import { afterAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadMapCatalog, looksLikeMap, publicConfig, resolveMapRef } from './maps.js';
import { Rooms, parseClientMsg, type Conn } from './rooms.js';
import type { ServerMsg } from './protocol.js';

const map = (id: string, extra: object = {}) => ({ format: 'kinoxd-map', version: 1, id, name: id.toUpperCase(), rooms: [], ...extra });
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kinoxd-maps-'));
fs.writeFileSync(path.join(dir, 'a.json'), JSON.stringify(map('arena', { author: 'Me' })));
fs.writeFileSync(path.join(dir, 'b.json'), JSON.stringify(map('arena')));        // same id: skipped
fs.writeFileSync(path.join(dir, 'c.json'), '{ nope');                            // not JSON: skipped
fs.writeFileSync(path.join(dir, 'd.json'), JSON.stringify({ hello: 'world' }));  // not a map: skipped
fs.writeFileSync(path.join(dir, 'e.json'), JSON.stringify(map('yard')));
fs.writeFileSync(path.join(dir, 'notes.txt'), 'ignored');
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));
const quiet = () => {};

describe('map catalog', () => {
  it('allows everything when nothing is configured (local play)', () => {
    const cat = loadMapCatalog({}, quiet);
    expect(publicConfig(cat)).toEqual({ allowCustom: true, builtin: 'all', default: 'bunker', maps: [] });
    expect(resolveMapRef(cat, undefined)).toEqual({ id: 'bunker' });
    expect(resolveMapRef(cat, { custom: map('mine') })).toEqual({ custom: map('mine') });
  });

  it('reads the map folder, skipping bad files', () => {
    const logs: string[] = [];
    const cat = loadMapCatalog({ MAPS_DIR: dir }, m => logs.push(m));
    expect(publicConfig(cat).maps).toEqual([{ id: 'arena', name: 'ARENA', author: 'Me' }, { id: 'yard', name: 'YARD', author: undefined }]);
    expect(logs).toHaveLength(3);
  });

  it('applies a deployment policy: listed maps only, no custom maps', () => {
    const cat = loadMapCatalog({ MAPS_DIR: dir, MAPS_BUILTIN: 'none', MAPS_ALLOW_CUSTOM: 'false', DEFAULT_MAP: 'yard' }, quiet);
    expect(cat).toMatchObject({ allowCustom: false, builtin: [], default: 'yard' });
    expect(resolveMapRef(cat, { id: 'arena' })).toEqual({ id: 'arena' });
    expect(resolveMapRef(cat, { id: 'bunker' })).toBe('map_unknown');
    expect(resolveMapRef(cat, { custom: map('mine') })).toBe('map_forbidden');
    expect(resolveMapRef(cat, undefined)).toEqual({ id: 'yard' });
  });

  it('falls back to an offered map when DEFAULT_MAP is not offered', () => {
    expect(loadMapCatalog({ MAPS_DIR: dir, MAPS_BUILTIN: 'none', DEFAULT_MAP: 'bunker' }, quiet).default).toBe('arena');
    expect(loadMapCatalog({ MAPS_BUILTIN: 'bunker, other' }, quiet)).toMatchObject({ builtin: ['bunker', 'other'], default: 'bunker' });
  });

  it('checks the shape and size of a map', () => {
    expect(looksLikeMap(map('ok'))).toBe(true);
    expect(looksLikeMap(map('Bad Id'))).toBe(false);
    expect(looksLikeMap({ ...map('ok'), format: 'other' })).toBe(false);
    expect(looksLikeMap(map('big', { pad: 'x'.repeat(50 * 1024) }))).toBe(false);
  });
});

describe('co-op rooms and maps', () => {
  const client = (id: number) => { const inbox: ServerMsg[] = []; const conn: Conn = { id, send: m => inbox.push(m) }; return { conn, last: () => inbox[inbox.length - 1] }; };

  it('creates the room on the chosen map and hands it to everyone', () => {
    const rooms = new Rooms(Math.random, loadMapCatalog({ MAPS_DIR: dir }, quiet));
    const host = client(1), guest = client(2);
    rooms.create(host.conn, 'Host', 'classic', { custom: map('mine') });
    const joined = host.last() as Extract<ServerMsg, { t: 'joined' }>;
    expect(joined.map).toEqual({ custom: map('mine') });
    rooms.join(guest.conn, joined.code, 'Guest');
    expect(guest.last()).toMatchObject({ t: 'joined', map: { custom: map('mine') } });
    rooms.start(host.conn);
    expect(guest.last()).toEqual({ t: 'started', mode: 'classic', map: { custom: map('mine') } });
  });

  it('refuses maps the server does not offer', () => {
    const rooms = new Rooms(Math.random, loadMapCatalog({ MAPS_DIR: dir, MAPS_BUILTIN: 'none', MAPS_ALLOW_CUSTOM: 'false' }, quiet));
    const a = client(3);
    rooms.create(a.conn, 'A', 'classic', { custom: map('mine') });
    expect(a.last()).toEqual({ t: 'error', reason: 'map_forbidden' });
    rooms.create(a.conn, 'A', 'classic', { id: 'bunker' });
    expect(a.last()).toEqual({ t: 'error', reason: 'map_unknown' });
    rooms.create(a.conn, 'A', 'classic', { id: 'yard' });
    expect(a.last()).toMatchObject({ t: 'joined', map: { id: 'yard' } });
  });

  it('parses the map of a create message', () => {
    expect(parseClientMsg(JSON.stringify({ t: 'create', name: 'A', mode: 'hell', map: { id: 'yard' } }))).toEqual({ t: 'create', name: 'A', mode: 'hell', map: { id: 'yard' } });
    expect(parseClientMsg(JSON.stringify({ t: 'create', name: 'A', mode: 'hell' }))).toEqual({ t: 'create', name: 'A', mode: 'hell' });
    expect(parseClientMsg(JSON.stringify({ t: 'create', name: 'A', mode: 'hell', map: 'yard' }))).toBeNull();
  });
});
