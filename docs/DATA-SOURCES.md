# Data sources

Third-party data the extension and the apps ship or show, and the terms each one comes with.

| Data | Source | Terms | Where |
|---|---|---|---|
| Base map tiles | tile.openstreetmap.org | ODbL; keep "© OpenStreetMap contributors" on the map | `src/features/map/leaflet-map.ts` |
| Building footprints | OpenStreetMap (`scripts/campus-buildings.mjs`) | ODbL, same attribution | `src/features/map/buildings.json` |
| Room catalogue | IS MENDELU room catalogue (`scripts/campus-rooms.mjs`) | the student's own IS access | `src/features/map/rooms.json` |
| Indoor plans | My MENDELU map (`scripts/mm-indoor.mjs`) | permission below | `src/features/map/indoor/data/` |

## Indoor plans (My MENDELU)

Permission from the My MENDELU team, by e-mail to the project owner, 2026-12-18: the map data may be used in
IS Mendelu+ for rooms including corridors, doors, stairs, elevators and windows, adapted, not as a 1:1 copy.

What that means for the code:

- Never taken: walls (`wall`) and the building interior outlines (`outline`, `base`). `scripts/mm-indoor.mjs`
  takes only an allowlist of types, and `test/map/indoor.test.ts` fails if anything else gets into the files.
- Adapted, not copied: outlines simplified (Douglas-Peucker, 0.3 m) on a 1e-6° grid, only the attributes the map
  needs (kind, room category, IS code or name, seats), our own colours and labels, no My MENDELU icons.
- Attribution on the map whenever a floor is shown: "Data místností: © MENDELU (My MENDELU), upraveno".
- Anything beyond this (other types, the API called live from our clients, their icons) needs a new permission
  first.
