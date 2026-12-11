// City scenery bake for a street circuit: OSM buildings (+ building:parts) at their real footprints and heights, lakes,
// and the config's signature pieces (lattice tower, observation wheel, balloon sign, fountain jets, invented landmark
// names for the HUD). Writes into tracks/<id>/env.json next to the domes from coursebake. Real names never leave the
// raw OSM cache: the config refers to features by OSM id, and only invented names are written.
// node tools/citybake.mjs <id>     (run after coursebake; config: data/courses/<id>.json "city")
// Data: © OpenStreetMap contributors (ODbL).
import fs from 'node:fs'; import path from 'node:path';
import { overpass } from './osm.mjs'; import { projector } from './track.mjs';
const ROOT = path.resolve(import.meta.dirname, '..'), id = process.argv[2];
const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/courses', id + '.json'), 'utf8')), C = cfg.scenery;
const L = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/courses', id + '.line.json'), 'utf8')), P = projector(L.origin.lat, L.origin.lon);
const xy = L.xy, n = xy.length, step = 2, hw = cfg.width / 2;
const bb = C.bbox, osm = await overpass(cfg.osm.name + '_city', `[out:json][timeout:170];(way["building"](${bb});way["building:part"](${bb});way["natural"="water"](${bb});way["amenity"="fountain"](${bb});way["attraction"](${bb}););out tags geom;`);
const hash = k => { let h = k % 2147483647; h = (h * 48271) % 2147483647; return h / 2147483647; };
const W = (lat, lon) => { const [x, y] = P.fwd(lat, lon); return [+x.toFixed(2), +(-y).toFixed(2)]; };   // world [x, z]
// road samples in world xz on a 40 m grid for quick nearest queries
const G = new Map(), gk = (x, z) => Math.floor(x / 40) + ',' + Math.floor(z / 40);
for (let i = 0; i < n; i++) { const p = [xy[i][0], -xy[i][1]], k = gk(...p); if (!G.has(k)) G.set(k, []); G.get(k).push(i); }
function near(x, z, R = 2000) { let b = 1e9, bi = -1; const r = Math.ceil(Math.min(R, 2000) / 40), cx = Math.floor(x / 40), cz = Math.floor(z / 40);
  for (let ring = 0; ring <= r; ring++) { for (let i = cx - ring; i <= cx + ring; i++) for (let j = cz - ring; j <= cz + ring; j++) { if (Math.max(Math.abs(i - cx), Math.abs(j - cz)) !== ring) continue; for (const s of G.get(i + ',' + j) || []) { const d = Math.hypot(xy[s][0] - x, -xy[s][1] - z); if (d < b) { b = d; bi = s; } } } if (b < ring * 40) break; }
  return { d: b, i: bi }; }
const inPoly = (r, x, z) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [xi, zi] = r[i], [xj, zj] = r[j]; if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) c = !c; } return c; };
const area = r => { let A = 0; for (let i = 0; i < r.length; i++) { const p = r[i], q = r[(i + 1) % r.length]; A += p[0] * q[1] - q[0] * p[1]; } return Math.abs(A / 2); };
const cen = r => [r.reduce((a, p) => a + p[0], 0) / r.length, r.reduce((a, p) => a + p[1], 0) / r.length];
const ringOf = g => { const r = g.map(p => W(p.lat, p.lon)); if (r.length > 2 && r[0][0] === r.at(-1)[0] && r[0][1] === r.at(-1)[1]) r.pop(); return r; };
// a footprint the road runs through or that comes within the kerb margin
function onRoad(r) { const xs = r.map(p => p[0]), zs = r.map(p => p[1]), x0 = Math.min(...xs) - hw - 4, x1 = Math.max(...xs) + hw + 4, z0 = Math.min(...zs) - hw - 4, z1 = Math.max(...zs) + hw + 4;
  for (let i = 0; i < n; i++) { const x = xy[i][0], z = -xy[i][1]; if (x < x0 || x > x1 || z < z0 || z > z1) continue; if (inPoly(r, x, z)) return true; for (const p of r) if (Math.hypot(p[0] - x, p[1] - z) < hw + 4) return true; }
  return false; }
const num = v => { const f = parseFloat(v); return f === f ? f : null; };
const heightOf = (t, A) => { const h = num(t.height) ?? (num(t['building:levels']) != null ? num(t['building:levels']) * 3.3 : null); if (h != null) return h;
  const k = t.building || ''; return /parking|garage/.test(k) || /parking/i.test(t.name || '') ? 15 : k === 'hotel' ? 30 : k === 'house' ? 6 : A > 20000 ? 18 : 10; };
const TONE = C.tones || {}, HGT = C.heights || {}, SKIP = new Set((C.skip || []).map(String)), ids = new Set();
const toneOf = (e, t) => { if (TONE[e.id] != null) return TONE[e.id]; const c = (t['building:colour'] || '').toLowerCase(), m = (t['building:material'] || '').toLowerCase();
  if (/mirror|glass/.test(m)) return /b8860b|gold|brown|bronze/.test(c) ? 3 : 4; return /^#f[0-9a-f]{5}$|white|cream|beige|#f6e3ce|#b4aaa7/.test(c) ? 1 : 6; };   // 6 = city default night look

const els = osm.elements.filter(e => e.type === 'way' && e.geometry && e.tags);
const parts = els.filter(e => e.tags['building:part']).map(e => ({ e, r: ringOf(e.geometry) }));
const town = [], skipped = { far: 0, road: 0, tiny: 0, kind: 0, parent: 0 }, special = new Set([...(C.lattice || []), ...(C.balloons || []), ...(C.wheels || []).map(w => w.id)].map(String));
for (const { e, r, part } of [...els.filter(e => e.tags.building && !e.tags['building:part']).map(e => ({ e, r: ringOf(e.geometry) })), ...parts.map(p => ({ ...p, part: true }))]) {
  const t = e.tags; if (special.has(String(e.id)) || SKIP.has(String(e.id))) continue;
  if (/^(roof|bridge|construction|ruins|carport)$/.test(t.building || '') || t.building === 'no' || (part && t['building:part'] === 'roof')) { skipped.kind++; continue; }
  if (r.length < 3) continue; const A = area(r); if (A < 40) { skipped.tiny++; continue; }
  const [cx, cz] = cen(r), nr = near(cx, cz, C.radius + 200); if (nr.d > C.radius) { skipped.far++; continue; }
  if (onRoad(r)) { skipped.road++; continue; }
  const h = HGT[e.id] ?? heightOf(t, A);
  // a parent outline with an explicit height that has parts inside: the parts carry the shape
  if (!part && t.height && parts.some(p => { const [px, pz] = cen(p.r); return inPoly(r, px, pz); })) { skipped.parent++; continue; }
  town.push({ id: e.id, kind: part ? 'part' : t.building, lv: +(h / 3.1).toFixed(2), tone: toneOf(e, t), s: nr.i * step, d: +nr.d.toFixed(1), ring: r }); ids.add(e.id);
}
// lakes: the listed fountain lakes plus any sizeable water near the road
const waters = [];
for (const e of els) { const t = e.tags; if (!(t.natural === 'water' || t.amenity === 'fountain')) continue; const r = ringOf(e.geometry); if (r.length < 3) continue;
  const A = area(r), [cx, cz] = cen(r), nr = near(cx, cz, 600), listed = (C.fountains || []).includes(e.id);
  if (!listed && (A < C.waterMin || nr.d > C.waterRoad)) continue; if (onRoad(r)) continue;
  if (waters.some(w => inPoly(w.ring, cx, cz))) continue; waters.push({ id: e.id, ring: r, fountain: listed }); }
// fountain jets: along the lake edge that faces the road, 10 m inside the shore
const jets = [];
for (const w of waters.filter(w => w.fountain)) { const r = w.ring, [cx, cz] = cen(r), d = r.map(p => near(p[0], p[1], 800).d), dmin = Math.min(...d);
  let L = 0; const seg = []; for (let i = 0; i < r.length; i++) { const p = r[i], q = r[(i + 1) % r.length], l = Math.hypot(q[0] - p[0], q[1] - p[1]); seg.push([L, l]); L += l; }
  for (let s = 0; s < L; s += C.jetSpacing || 9) { let i = seg.findIndex(([a, l]) => s < a + l); const [a, l] = seg[i], p = r[i], q = r[(i + 1) % r.length], u = (s - a) / l, x = p[0] + (q[0] - p[0]) * u, z = p[1] + (q[1] - p[1]) * u;
    const dd = d[i] + (d[(i + 1) % r.length] - d[i]) * u; if (dd > dmin + (C.jetBand || 140)) continue;
    const k = Math.hypot(cx - x, cz - z) || 1, ix = x + (cx - x) / k * 10, iz = z + (cz - z) / k * 10; if (!inPoly(r, ix, iz)) continue;
    jets.push([+ix.toFixed(2), +iz.toFixed(2), +(s / L).toFixed(4)]); } }
// signature pieces
const byId = new Map(els.map(e => [e.id, e])), foot = i => { const e = byId.get(i); if (!e) throw new Error('missing OSM way ' + i); return ringOf(e.geometry); };
const towers = (C.lattice || []).map(i => { const r = foot(i), e = byId.get(i); return { ring: r, h: num(e.tags.height) || 150 }; });
const balloons = (C.balloons || []).map(i => { const r = foot(i), [x, z] = cen(r), e = byId.get(i); return { x: +x.toFixed(2), z: +z.toFixed(2), r: +Math.sqrt(area(r) / Math.PI).toFixed(1), top: num(e.tags.height) || 40 }; });
const wheels = (C.wheels || []).map(w => { const r = foot(w.id), [x, z] = cen(r); let best = 0, ax = [1, 0];   // wheel plane = footprint's long axis
  for (let a = 0; a < 180; a += 1) { const c = Math.cos(a * Math.PI / 180), s = Math.sin(a * Math.PI / 180), ext = Math.max(...r.map(p => (p[0] - x) * c + (p[1] - z) * s)) - Math.min(...r.map(p => (p[0] - x) * c + (p[1] - z) * s)); if (ext > best) { best = ext; ax = [c, s]; } }
  return { x: +x.toFixed(2), z: +z.toFixed(2), ax: ax.map(v => +v.toFixed(4)), d: w.d, hub: w.hub, cabins: w.cabins || 28 }; });
// invented landmark names, announced by the HUD on approach (s = nearest point on the lap)
const landmarks = (C.landmarks || []).map(l => { const r = foot(l.id), [x, z] = cen(r), nr = near(x, z, 1500); return { name: l.name, s: nr.i * step, d: Math.round(nr.d) }; }).sort((a, b) => a.s - b.s)
  .reduce((A, l) => { const p = A.at(-1); if (p && l.s - p.s < 120) { p.name += ' · ' + l.name; p.d = Math.min(p.d, l.d); } else A.push({ ...l }); return A; }, []);   // close pairs share one callout

// ---- race-night structures ----
const st2 = (await overpass(cfg.osm.name + '_struct', `[out:json][timeout:170];(way["highway"~"footway|pedestrian|steps"]["bridge"](${bb});way["railway"="monorail"](${bb});way["man_made"="bridge"](${bb}););out tags geom;`)).elements.filter(e => e.geometry);
const lapN = n, seg = i => [[xy[i][0], -xy[i][1]], [xy[(i + 1) % lapN][0], -xy[(i + 1) % lapN][1]]];
const crossS = (a, b) => { let best = null; for (let i = 0; i < lapN; i++) { const [p, q] = seg(i), d1 = [b[0] - a[0], b[1] - a[1]], d2 = [q[0] - p[0], q[1] - p[1]], den = d1[0] * d2[1] - d1[1] * d2[0]; if (Math.abs(den) < 1e-9) continue;
  const t = ((p[0] - a[0]) * d2[1] - (p[1] - a[1]) * d2[0]) / den, u = ((p[0] - a[0]) * d1[1] - (p[1] - a[1]) * d1[0]) / den; if (t >= 0 && t <= 1 && u >= 0 && u <= 1) best = (i + u) * step; } return best; };
// pedestrian bridges: footway/bridge ways that actually cross the lap; one per 60 m
const fbr = []; for (const e of st2) { if (e.tags.railway) continue; const r = ringOf(e.geometry).length > 1 ? e.geometry.map(p => W(p.lat, p.lon)) : null; if (!r) continue;
  for (let k = 0; k + 1 < r.length; k++) { const sx = crossS(r[k], r[k + 1]); if (sx != null && !fbr.some(f => Math.abs(f - sx) < 60)) fbr.push(+sx.toFixed(1)); } }
fbr.sort((a, b) => a - b);
// monorail: guideway polylines (world xz), only pieces within 600 m of the lap
const monorail = st2.filter(e => e.tags.railway === 'monorail').map(e => e.geometry.map(p => W(p.lat, p.lon))).filter(l => l.some(p => near(p[0], p[1], 700).d < 600));
// grandstands, pylons, roof names, canopies, colonnade, special shapes (config by lap metre / OSM id)
const sAt = (ll, s) => ll ? near(...W(ll[0], ll[1]), 400).i * step : s;   // lap metre from a [lat, lon] anchor (survives course variants)
const stands = (C.stands || []).map(g => { const ref = g.toward || g.away, [x, z] = cen(foot2(ref)); return { s0: sAt(g.at0, g.s0), s1: sAt(g.at1, g.s1), x: +x.toFixed(1), z: +z.toFixed(1), dir: g.toward ? 1 : -1 }; });
const lmPts = (C.landmarks || []).map(l => { const r = foot2(l.id), [x, z] = cen(r), nr = near(x, z, 1500); return { name: l.name, id: l.id, x: +x.toFixed(1), z: +z.toFixed(1), s: nr.i * step, d: Math.round(nr.d), ring: r, h: hOf(l.id) }; });
function foot2(i) { const e = byId.get(i); if (!e) throw new Error('missing OSM way ' + i); return ringOf(e.geometry); }
function hOf(i) { const e = byId.get(i), t = e.tags; return HGT[i] ?? heightOf(t, area(ringOf(e.geometry))); }
const pylons = lmPts.filter(l => !(C.noPylon || []).includes(l.id)).map(l => ({ name: l.name, s: l.s, x: l.x, z: l.z, seed: l.id % 997, style: (C.signStyle || {})[l.id] }));
// a name on the face of the landmark that looks at the road, near its top
const roofNames = lmPts.filter(l => (C.roofName || []).includes(l.id)).map(l => { const r = l.ring; let bi = 0, bd = 1e9;
  for (let k = 0; k < r.length; k++) { const a = r[k], b = r[(k + 1) % r.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 12) continue; const d = near((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, 1200).d ; if (d < bd) { bd = d; bi = k; } }
  const st = (C.signStyle || {})[l.id];
  if (st === 'script') {   // script signs stand on the roof like a signature on the crown: across the footprint as the road sees it, through its centre
    let r = l.ring, top = l.h, bestH = 0;   // on the tallest building part inside the footprint (the tower, not the podium)
    for (const e of byId.values()) { if (!e.tags || !e.tags['building:part'] || !e.geometry) continue; const pr = ringOf(e.geometry), [px, pz] = cen(pr); if (!inPoly(l.ring, px, pz)) continue; const ph = hOf(e.id); if (ph > bestH) { bestH = ph; r = pr; top = ph; } }
    const [cx, cz] = cen(r), nr = near(cx, cz, 1500), nx = xy[nr.i][0] - cx, nz = -xy[nr.i][1] - cz, k = Math.hypot(nx, nz), n = [nx / k, nz / k], e = [-n[1], n[0]];
    const pe = r.map(p => (p[0] - cx) * e[0] + (p[1] - cz) * e[1]), pn = r.map(p => (p[0] - cx) * n[0] + (p[1] - cz) * n[1]);
    const lo = Math.min(...pe), hi = Math.max(...pe), m = (hi - lo) * 0.1, f = 0, P2 = t => [+(cx + e[0] * t + n[0] * f).toFixed(2), +(cz + e[1] * t + n[1] * f).toFixed(2)];
    return { name: l.name, a: P2(lo + m), b: P2(hi - m), top: +top.toFixed(1), style: st }; }
  const a = r[bi], b = r[(bi + 1) % r.length]; return { name: l.name, a, b, top: +(l.h).toFixed(1), style: st }; });
const pit = C.pit ? (() => { const r = foot2(C.pit.id); return { ring: r, h: C.pit.h }; })() : null;
// special shapes placed relative to a landmark footprint: at the footprint point nearest the road, `inset` metres in
const shapes = (C.shapes || []).map(sh => { const r = foot2(sh.id), [cx, cz] = cen(r);
  if (sh.s != null || sh.at) { const i = Math.round(sAt(sh.at, sh.s) / step), p = [xy[i][0], -xy[i][1]], k = Math.hypot(cx - p[0], cz - p[1]) || 1, x = p[0] + (cx - p[0]) / k * sh.off, z = p[1] + (cz - p[1]) / k * sh.off; return { ...sh, x: +x.toFixed(1), z: +z.toFixed(1), face: +Math.atan2(p[1] - z, p[0] - x).toFixed(4) }; } let bp = r[0], bd = 1e9; for (const p of r) { const d = near(p[0], p[1], 1200).d; if (d < bd) { bd = d; bp = p; } }
  const k = Math.hypot(cx - bp[0], cz - bp[1]) || 1, x = bp[0] + (cx - bp[0]) / k * (sh.inset || 0), z = bp[1] + (cz - bp[1]) / k * (sh.inset || 0), nr = near(x, z, 1500);
  const rp = [xy[nr.i][0], -xy[nr.i][1]], face = Math.atan2(rp[1] - z, rp[0] - x);   // angle from the shape to the road
  return { ...sh, x: +x.toFixed(1), z: +z.toFixed(1), face: +face.toFixed(4) }; });
// street names along the lap (real names; a name must hold for 60 m, so junction crossings do not flash a sign)
const streets = (() => { const N = (L.names || []).filter(x => x.name), Ln = n * step, out = [];
  N.forEach((x, k) => { const nx = N[(k + 1) % N.length], len = ((nx.s - x.s) + Ln) % Ln || Ln; if (len >= 60 && (!out.length || out.at(-1).name !== x.name)) out.push({ s: x.s, name: x.name }); });
  return out; })();
const colonnades = (C.colonnades || []).map(c => { const l = lmPts.find(m => m.id === c.id); return { s0: l.s - c.len / 2, s1: l.s + c.len / 2, x: l.x, z: l.z, off: c.off }; });

const ef = path.join(ROOT, 'tracks', id, 'env.json'), E = JSON.parse(fs.readFileSync(ef, 'utf8'));
Object.assign(E, { note: 'City buildings and water © OpenStreetMap contributors (ODbL); landmark names are invented', town, waters: waters.map(({ ring }) => ({ ring })), jets, towers, balloons, wheels, landmarks,
  foot: fbr, monorail, stands, pylons, roofNames, pit, shapes, colonnades, streets });
fs.writeFileSync(ef, JSON.stringify(E));
const lv = town.map(b => b.lv * 3.1);
console.log(`${id}: ${town.length} buildings (${town.filter(b => b.kind === 'part').length} parts; skipped ${JSON.stringify(skipped)}), over 100 m: ${lv.filter(h => h > 100).length}, tallest ${Math.max(...lv).toFixed(0)} m; waters ${waters.length}; jets ${jets.length}; towers ${towers.length}; balloons ${balloons.length}; wheels ${wheels.length}; landmarks ${landmarks.length}; footbridges ${fbr.length} at ${fbr.map(Math.round).join(',')}; monorail ${monorail.length}; pylons ${pylons.length}; roof names ${roofNames.length}; shapes ${shapes.length}; env.json ${(fs.statSync(ef).size / 1024).toFixed(0)} KB`);
