import bunkerJson from './builtin/bunker.json';
import manorJson from './builtin/manor.json';
import { mustMap } from './validate';
import type { MapData } from './format';

/** Maps that ship with the game. A deployment can hide them (see the server's MAPS_BUILTIN). */
export const BUILTIN_MAPS: MapData[] = [mustMap(bunkerJson), mustMap(manorJson)];
export const DEFAULT_MAP_ID = 'bunker';
export const builtinMap = (id: string) => BUILTIN_MAPS.find(m => m.id === id) ?? null;
