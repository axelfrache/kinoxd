# Maps

## Making a map

Open the map editor from the menu (**Map editor**, next to the map list):

- Draw rooms, then cut windows and doors into their walls. Zombies come in through the windows. Players buy the doors to open the rooms behind them.
- Place the spawns, the perk machines, the wall guns, the mystery box, the Overclock machine, the traps and the props.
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

A map is JSON (`format: "kinoxd-map"`, `version: 1`). The types live in `frontend/src/maps/format.ts` and the rules in `frontend/src/maps/validate.ts`. `frontend/src/maps/builtin/bunker.json` is a complete example.

Coordinates are in metres on the ground: `[x, z]`, with north being −Z. Rooms are axis-aligned rectangles, and their edges are the centre lines of the walls. Rooms that share an edge share one wall.
