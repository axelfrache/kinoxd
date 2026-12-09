# Maps

## Making a map

Open the map editor from the menu (**Map editor**, next to the map list):

- Draw rooms, then cut windows and doors into their walls. Zombies come in through the windows. Players buy the doors to open the rooms behind them.
- Place the spawns, the perk machines, the wall guns, the mystery box, the Overclock machine, the traps and the props.
- Build upstairs with the floor tabs (**Ground floor**, **1st floor**, **2nd floor**, or Page Up / Page Down). The floor below shows dashed. Put **Stairs** in a room downstairs and draw a room over the whole flight on the floor above. A flight is free, or closed until bought when it has a price. Use **Void** upstairs to open a room's floor onto the room below, for a mezzanine or a double-height hall. A void gets a railing, unless you let players drop through it.
- The editor checks the map with the same rules as the game and lists what to fix.
- The draft is saved in the browser as you go. **Save to My maps** adds the map to the menu's map list, **Test play** starts a game on it, and **Export** downloads a `<id>.kinoxd-map.json` file. **Import** opens such a file.

Locally, or on a server that allows custom maps, players can play their own maps in solo and in co-op. In co-op, the host's map is sent to the other players.

## Offering maps on a server

The server reads its map policy from its environment:

| Variable | Default | Meaning |
| --- | --- | --- |
| `MAPS_DIR` | none | Folder of map files (`*.json`, exported from the editor), e.g. a ConfigMap mounted read-only |
| `MAPS_BUILTIN` | `all` | Maps shipped with the game to keep: `all`, `none`, or a comma list of ids (`bunker`) |
| `MAPS_ALLOW_CUSTOM` | `true` | Whether players may play their own maps |
| `DEFAULT_MAP` | `bunker`, else the first map offered | Map selected first |

`GET /api/maps` returns the policy and the list of maps, and `GET /api/maps/<id>` returns one map. The server only checks a map's shape and size; the browsers fully validate a map before playing it.

## Format

A map is JSON (`format: "kinoxd-map"`, `version: 2`; version 1 files still load, as ground-floor maps). The types live in `frontend/src/maps/format.ts` and the rules in `frontend/src/maps/validate.ts`. `frontend/src/maps/builtin/bunker.json` is a complete example.

Coordinates are in metres on the ground: `[x, z]`, with north being −Z. Rooms are axis-aligned rectangles, and their edges are the centre lines of the walls. Rooms that share an edge share one wall.

Rooms, openings and objects take an optional `floor` (0, the ground floor, when left out; up to 2). Rooms on different floors may overlap. A floor is 3.2 m high. Stairs (`{ "kind": "stairs", "at": [x, z], "facing": "E", "cost": 750 }`) are a 5.2 × 2 m flight centred on `at`, climbing toward `facing` from their floor to the next one. They link the room they stand in to the room above them, like a door. Windows, spawns, start rooms and traps stay on the ground floor: zombies climb in downstairs and take the stairs. A room upstairs can list `voids` (`[{ "rect": [minX, minZ, maxX, maxZ], "drop": true }]`): there is no floor there, so it opens onto the room below. A void must lie inside its room and over a single room of the floor below. It gets a railing unless `drop` is set (players can then jump down; zombies still take the stairs). `frontend/src/maps/builtin/manor.json` uses stairs, a void and three floors.
