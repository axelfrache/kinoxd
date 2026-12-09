// Which maps this server offers, from its environment:
//   MAPS_DIR           folder of `*.json` map files (e.g. a ConfigMap mounted read-only); none by default
//   MAPS_BUILTIN       maps shipped with the game to keep: `all` (default), `none`, or a comma list of ids
//   MAPS_ALLOW_CUSTOM  whether players may play their own maps (imported or made in the editor); `true` by default
//   DEFAULT_MAP        id of the map selected first; the first available map otherwise
// Out of the box (local / development) everything is allowed. A deployment lists its maps and turns custom ones off.
// The server only checks a map's shape and size: the browsers fully validate a map before playing it.
import fs from 'node:fs';
import path from 'node:path';
import type { MapInfo, MapRef, MapsConfig, ErrorReason } from './protocol.js';

export const MAP_ID_RE = /^[a-z0-9][a-z0-9-]{0,39}$/;
export const MAP_MAX_BYTES = 48 * 1024;
/** Map the game ships with, used when nothing else is configured. */
export const FALLBACK_MAP = 'bunker';

export interface MapEntry extends MapInfo { data: Record<string, unknown> }
export interface MapCatalog extends Omit<MapsConfig, 'maps'> { maps: MapEntry[] }

type Env = Record<string, string | undefined>;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Shape check: a Kinoxd map object with a valid id and name, small enough to relay. */
export function looksLikeMap(v: unknown): v is Record<string, unknown> & { id: string; name: string } {
  return isObj(v) && v.format === 'kinoxd-map' && typeof v.id === 'string' && MAP_ID_RE.test(v.id)
    && typeof v.name === 'string' && v.name.length <= 40 && Array.isArray(v.rooms)
    && Buffer.byteLength(JSON.stringify(v)) <= MAP_MAX_BYTES;
}

const flag = (v: string | undefined, def: boolean) => v === undefined || v.trim() === '' ? def : !/^(false|0|no|off)$/i.test(v.trim());

function builtinList(v: string | undefined): 'all' | string[] {
  if (v === undefined || v.trim().toLowerCase() === 'all') return 'all';
  if (v.trim().toLowerCase() === 'none') return [];
  return v.split(',').map(s => s.trim().toLowerCase()).filter(s => MAP_ID_RE.test(s));
}

/** Reads the map files of `dir` (sorted by file name). Bad files are skipped with a warning. */
export function readMapDir(dir: string, log: (m: string) => void = console.warn): MapEntry[] {
  let files: string[];
  try { files = fs.readdirSync(dir).filter(f => f.endsWith('.json')).sort(); } catch (e) {
    log(`maps: cannot read MAPS_DIR ${dir}: ${(e as Error).message}`); return [];
  }
  const out: MapEntry[] = [];
  for (const f of files) {
    let v: unknown;
    try { v = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); } catch { log(`maps: ${f} is not valid JSON, skipped`); continue; }
    if (!looksLikeMap(v)) { log(`maps: ${f} is not a Kinoxd map (or is over ${MAP_MAX_BYTES / 1024} KB), skipped`); continue; }
    if (out.some(m => m.id === v.id)) { log(`maps: ${f} reuses the id "${v.id}", skipped`); continue; }
    out.push({ id: v.id, name: v.name, author: typeof v.author === 'string' ? v.author : undefined, data: v });
  }
  return out;
}

export function loadMapCatalog(env: Env = process.env, log?: (m: string) => void): MapCatalog {
  const maps = env.MAPS_DIR ? readMapDir(path.resolve(env.MAPS_DIR), log) : [];
  const builtin = builtinList(env.MAPS_BUILTIN);
  const cat: MapCatalog = { allowCustom: flag(env.MAPS_ALLOW_CUSTOM, true), builtin, default: '', maps };
  const wanted = env.DEFAULT_MAP?.trim().toLowerCase();
  cat.default = wanted && isOffered(cat, wanted) ? wanted
    : builtin === 'all' || builtin.includes(FALLBACK_MAP) ? FALLBACK_MAP
    : maps[0]?.id ?? builtin[0] ?? FALLBACK_MAP;
  if (wanted && cat.default !== wanted) (log ?? console.warn)(`maps: DEFAULT_MAP "${wanted}" is not offered, using "${cat.default}"`);
  return cat;
}

/** Whether a map id is offered: one of the server's files, or a built-in map that is kept. */
export function isOffered(cat: MapCatalog, id: string) {
  return cat.maps.some(m => m.id === id) || (MAP_ID_RE.test(id) && (cat.builtin === 'all' || cat.builtin.includes(id)));
}

/** The map a co-op room is created with, or why it is refused. */
export function resolveMapRef(cat: MapCatalog, ref: MapRef | undefined): MapRef | ErrorReason {
  if (!ref) return { id: cat.default };
  if ('id' in ref) return isOffered(cat, ref.id) ? { id: ref.id } : 'map_unknown';
  if (!cat.allowCustom) return 'map_forbidden';
  return looksLikeMap(ref.custom) ? { custom: ref.custom } : 'bad_request';
}

/** What `GET /api/maps` answers: the policy and the server's own maps (without their content). */
export const publicConfig = (cat: MapCatalog): MapsConfig =>
  ({ allowCustom: cat.allowCustom, builtin: cat.builtin, default: cat.default, maps: cat.maps.map(({ id, name, author }) => ({ id, name, author })) });
