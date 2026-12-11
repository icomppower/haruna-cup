# touge-track

Phase 1 of the touge racer: Haruna (Gunma Route 33) as a raw WebGPU + WGSL track scene, no car. Brief and build report live in Notion (Research Bookmarks → "Touge racer").

- `pnpm install`, then `node tools/track.mjs && node tools/bake.mjs` (data), `node tools/build.mjs` (→ `dist/`), serve `dist/` on localhost.
- Checks: `node tools/pathcheck.mjs`, `node tools/bench.mjs --mode 0|1`, `node tools/screen.mjs`, `tools/round.sh <n>`.
- Track data for phase 2: `assets/track.json` + `track.f32` (per 2 m sample: pos, tangent, banked right, bank, width, curvature) and `near_h.u16`; access through `src/track.js`.

Road data © OpenStreetMap contributors (ODbL). Elevation and aerial imagery 出典：国土地理院.
