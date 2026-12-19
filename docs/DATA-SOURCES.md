# Data sources

Third-party data the extension and the apps ship or show, and the terms each one comes with.

| Data | Source | Terms | Where |
|---|---|---|---|
| Base map tiles | tile.openstreetmap.org | ODbL; keep "© OpenStreetMap contributors" on the map | `src/features/map/leaflet-map.ts` |
| Building footprints | OpenStreetMap (`scripts/campus-buildings.mjs`) | ODbL, same attribution | `src/features/map/buildings.json` |
| Room catalogue | IS MENDELU room catalogue (`scripts/campus-rooms.mjs`) | the student's own IS access | `src/features/map/rooms.json` |
| Indoor plans | My MENDELU map (`scripts/mm-indoor.mjs`) | permission below | `src/features/map/indoor/data/` |
| Outdoor walking network and building entrances | OpenStreetMap (`scripts/campus-paths.mjs`) | ODbL 1.0; "© OpenStreetMap contributors" on the map, which shows the route; the file carries source, attribution and licence | `src/features/map/nav/paths.json` |
| Matroš subject list ([tp, abbreviation, name]) | mendelu.matros.cz, the materials list the project owner saved while logged in, 2026-12-18; a one-off snapshot, no account data | links to the site only, nothing of its content is shown | `src/lib/matros-subjects.json` |

## Indoor plans (My MENDELU)

Permission from the My MENDELU team, by e-mail to the project owner, 2026-12-18: the map data may be used in
IS+ for rooms including corridors, doors, stairs, elevators and windows, adapted, not as a 1:1 copy.

What that means for the code:

- Ramps (`ramp`) added with the owner's confirmation on 2026-12-18 that the permission covers them too.
- Never taken: walls (`wall`) and the building interior outlines (`outline`, `base`). `scripts/mm-indoor.mjs`
  takes only an allowlist of types, and `test/map/indoor.test.ts` fails if anything else gets into the files.
- Adapted, not copied: outlines simplified (Douglas-Peucker, 0.3 m) on a 1e-6° grid, only the attributes the map
  needs (kind, room category, IS code or name, seats), our own colours and labels, no My MENDELU icons.
- No attribution on the map: the permission does not ask for one (the owner, 2026-12-19); what it asks is that
  the plans do not look 1:1 like My MENDELU's.
- Anything beyond this (other types, the API called live from our clients, their icons) needs a new permission
  first.
