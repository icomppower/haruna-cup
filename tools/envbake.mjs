// Environment bake: Lake Haruna shoreline and the Ikaho town edge from OpenStreetMap (ODbL), plus the start lay-by.
// In: data/raw/lake_osm.json, data/raw/env_osm.json (Overpass, cached). Out: tracks/haruna/env.json (world metres, X east, Z south).
// node tools/envbake.mjs
import fs from 'node:fs'; import { loadTrack } from '../src/track.js';
const tr = await loadTrack(async (n, t) => { const b = fs.readFileSync('tracks/haruna/' + n); return t === 'json' ? JSON.parse(b) : b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); });
const { lat: la0, lon: lo0 } = tr.meta.origin, R = 6378137, c0 = Math.cos(la0 * Math.PI / 180);
const W = (lat, lon) => [+((lon - lo0) * Math.PI / 180 * R * c0).toFixed(2), +(-(lat - la0) * Math.PI / 180 * R).toFixed(2)];
const L = tr.length, st = tr.step;
// nearest centreline sample: arc length and lateral distance
const near = (x, z) => { let b = 1e18, bi = 0; for (let i = 0; i < tr.n; i++) { const k = i * tr.SF, d = (tr.f[k] - x) ** 2 + (tr.f[k + 2] - z) ** 2; if (d < b) { b = d; bi = i; } } return { s: bi * st, d: Math.sqrt(b), hw: tr.f[bi * tr.SF + 10] / 2 }; };

// ---- lake: stitch the multipolygon's outer ways into one ring ----
const lw = JSON.parse(fs.readFileSync('data/raw/lake_osm.json')).elements.map(w => w.geometry.map(g => [g.lat, g.lon]));
const key = p => p[0].toFixed(7) + ',' + p[1].toFixed(7);
let ring = lw.shift();
while (lw.length) { const end = key(ring.at(-1)); const i = lw.findIndex(w => key(w[0]) === end || key(w.at(-1)) === end); if (i < 0) break; let w = lw.splice(i, 1)[0]; if (key(w[0]) !== end) w = w.reverse(); ring = ring.concat(w.slice(1)); }
if (key(ring[0]) === key(ring.at(-1))) ring.pop();
const lake = { y: 1084, ring: ring.map(([a, b]) => W(a, b)), left: lw.length };

// ---- town: buildings whose footprint sits beside the last 900 m, clear of the road ----
const els = JSON.parse(fs.readFileSync('data/raw/env_osm.json')).elements.filter(e => e.type === 'way' && e.tags && e.tags.building && e.geometry);
const town = []; let skipped = { far: 0, road: 0, early: 0 };
const hash = (a) => { let h = Math.imul(a | 0, 374761393); h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; return (h >>> 0) / 4294967296; };
for (const e of els) {
  let pts = e.geometry.map(g => W(g.lat, g.lon)); if (key([pts[0][0], pts[0][1]]) === key([pts.at(-1)[0], pts.at(-1)[1]])) pts.pop();
  if (pts.length < 3) continue;
  const cx = pts.reduce((a, p) => a + p[0], 0) / pts.length, cz = pts.reduce((a, p) => a + p[1], 0) / pts.length, nc = near(cx, cz);
  if (nc.s < L - 900) { skipped.early++; continue; }
  if (nc.d > 170) { skipped.far++; continue; }
  if (pts.some(([x, z]) => { const q = near(x, z); return q.d < q.hw + 4.5; })) { skipped.road++; continue; }
  const t = e.tags, kind = t.building, lv = +t['building:levels'] || (kind === 'hotel' ? 4 + Math.floor(hash(e.id) * 4) : kind === 'house' || kind === 'garage' || kind === 'toilets' || kind === 'roof' ? 1 : 1 + Math.floor(hash(e.id) * 2.6));
  // signed area -> counter-clockwise seen from above (X east, Z south => clockwise in x,z numbers)
  let A = 0; for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; A += p[0] * q[1] - q[0] * p[1]; }
  if (A > 0) pts.reverse();
  town.push({ id: e.id, kind, lv: Math.min(9, lv), s: nc.s, d: +nc.d.toFixed(1), ring: pts });
}

// ---- start lay-by: right shoulder (gutter side, nearly flat), beyond the gutter lip ----
const layby = { s0: 6, s1: 86, side: 1, from: 0.62, w: 8 };

const out = { note: 'Lake Haruna and Ikaho buildings © OpenStreetMap contributors (ODbL)', lake, town, layby };
fs.writeFileSync('tracks/haruna/env.json', JSON.stringify(out));
console.log(`lake ring ${lake.ring.length} pts (unstitched ways left ${lake.left}); town ${town.length} buildings (skipped ${JSON.stringify(skipped)}); levels ${JSON.stringify(town.reduce((a, b) => (a[b.lv] = (a[b.lv] || 0) + 1, a), {}))}; s range ${Math.min(...town.map(b => b.s))}-${Math.max(...town.map(b => b.s))}; ${fs.statSync('tracks/haruna/env.json').size} B`);
