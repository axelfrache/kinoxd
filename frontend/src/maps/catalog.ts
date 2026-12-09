// Which maps can be played here: the built-in ones the server keeps, the server's own maps, and (when the server
// allows it) the player's own maps, kept in this browser.
import type { MapRef, MapsConfig } from '../net/protocol';
import { BUILTIN_MAPS, builtinMap, DEFAULT_MAP_ID } from './builtin';
import type { MapData } from './format';
import { checkMap, mustMap } from './validate';

/** No server answering (`npm run dev` without the backend, static hosting): everything is allowed. */
export const OPEN_CONFIG: MapsConfig = { allowCustom: true, builtin: 'all', default: DEFAULT_MAP_ID, maps: [] };

export async function fetchMapsConfig(): Promise<MapsConfig> {
  try {
    const r = await fetch('api/maps', { headers: { accept: 'application/json' } });
    if (!r.ok || !r.headers.get('content-type')?.includes('json')) return OPEN_CONFIG;
    const c = await r.json() as MapsConfig;
    return typeof c.allowCustom === 'boolean' && Array.isArray(c.maps) ? c : OPEN_CONFIG;
  } catch { return OPEN_CONFIG; }
}

export type MapSource = 'builtin' | 'server' | 'custom';
export interface MapOption { key: string; id: string; name: string; author?: string; source: MapSource }

// ---------- the player's own maps (this browser) ----------
const LIB_KEY = 'kinoxd.maps';
export function customMaps(): MapData[] {
  try {
    const v = JSON.parse(localStorage.getItem(LIB_KEY) ?? '[]');
    return Array.isArray(v) ? v.map(m => checkMap(m).map).filter((m): m is MapData => !!m) : [];
  } catch { return []; }
}
const writeLib = (maps: MapData[]) => localStorage.setItem(LIB_KEY, JSON.stringify(maps));
/** Saves (or replaces, same id) a map in the library. Returns whether one was replaced. */
export function saveCustomMap(m: MapData) {
  const lib = customMaps(), i = lib.findIndex(x => x.id === m.id);
  if (i >= 0) lib[i] = m; else lib.push(m);
  writeLib(lib); return i >= 0;
}
export function deleteCustomMap(id: string) { writeLib(customMaps().filter(m => m.id !== id)); }

// ---------- what the menus offer ----------
const keptBuiltin = (c: MapsConfig, id: string) => c.builtin === 'all' || c.builtin.includes(id);

export function mapOptions(c: MapsConfig): MapOption[] {
  const serverIds = new Set(c.maps.map(m => m.id));
  return [
    ...BUILTIN_MAPS.filter(m => keptBuiltin(c, m.id) && !serverIds.has(m.id)).map(m => ({ key: 'builtin:' + m.id, id: m.id, name: m.name, author: m.author, source: 'builtin' as const })),
    ...c.maps.map(m => ({ key: 'server:' + m.id, id: m.id, name: m.name, author: m.author, source: 'server' as const })),
    ...(c.allowCustom ? customMaps().map(m => ({ key: 'custom:' + m.id, id: m.id, name: m.name, author: m.author, source: 'custom' as const })) : []),
  ];
}

/** Option selected by default: the last one played if still offered, else the server's default. */
export function defaultOption(opts: MapOption[], c: MapsConfig, last: string | null) {
  return opts.find(o => o.key === last) ?? opts.find(o => o.id === c.default && o.source !== 'custom') ?? opts[0] ?? null;
}

const serverCache = new Map<string, Promise<MapData>>();
function serverMap(id: string) {
  let p = serverCache.get(id);
  if (!p) {
    p = fetch('api/maps/' + encodeURIComponent(id)).then(r => { if (!r.ok) throw new Error(`Map ${id}: HTTP ${r.status}`); return r.json(); }).then(mustMap);
    p.catch(() => serverCache.delete(id));
    serverCache.set(id, p);
  }
  return p;
}

export async function loadOption(o: MapOption): Promise<MapData> {
  if (o.source === 'server') return serverMap(o.id);
  const m = o.source === 'builtin' ? builtinMap(o.id) : customMaps().find(x => x.id === o.id);
  if (!m) throw new Error(`Map ${o.name} is not available`);
  return m;
}

/** What a co-op room is created with: the id of a map everyone has, or a custom map carried whole. */
export async function refFor(o: MapOption): Promise<MapRef> {
  return o.source === 'custom' ? { custom: await loadOption(o) } : { id: o.id };
}

/** The map of a co-op room (sent by the server). Custom maps are validated like an imported file. */
export async function resolveRef(ref: MapRef, c: MapsConfig): Promise<MapData> {
  if ('custom' in ref) return mustMap(ref.custom);
  if (c.maps.some(m => m.id === ref.id)) return serverMap(ref.id);
  const m = builtinMap(ref.id);
  if (!m) throw new Error(`Unknown map ${ref.id}`);
  return m;
}

/** Name of a room's map for the lobby, without loading it. */
export function refName(ref: MapRef | null, c: MapsConfig) {
  if (!ref) return '';
  if ('custom' in ref) { const n = (ref.custom as { name?: unknown } | null)?.name; return typeof n === 'string' ? n : 'Custom map'; }
  return c.maps.find(m => m.id === ref.id)?.name ?? builtinMap(ref.id)?.name ?? ref.id;
}
