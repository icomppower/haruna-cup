// Course centreline from a config: OSM roads in a bbox -> shortest path through waypoints -> local metres ->
// 2 m centripetal Catmull-Rom resample -> elevation from the region's DEM -> bridge decks -> smoothed, grade-clamped profile.
// node tools/course.mjs <id>   (config data/courses/<id>.json) -> data/courses/<id>.line.json
// Data: © OpenStreetMap contributors (ODbL); elevation 出典：国土地理院 (Japan) or USGS 3DEP (US).
import fs from 'node:fs'; import path from 'node:path';
import { overpass, roadsQuery } from './osm.mjs';
import { projector, resample, gauss, hairpins } from './track.mjs';
import { sources } from './dem.mjs';
import { paceNotes } from '../src/notes.js';
const ROOT = path.resolve(import.meta.dirname, '..');
export const cfgOf = id => JSON.parse(fs.readFileSync(path.join(ROOT, 'data/courses', id + '.json'), 'utf8'));

// ---------- routing over the OSM way graph ----------
const key = (lat, lon) => lat.toFixed(7) + ',' + lon.toFixed(7);
export function graph(osm, cfg) {
  const nodes = new Map(), adj = new Map();
  const add = (k, lat, lon) => { if (!nodes.has(k)) { nodes.set(k, [lat, lon]); adj.set(k, []); } };
  const pref = cfg.prefer ? new RegExp(cfg.prefer) : null, avoid = cfg.avoid ? new RegExp(cfg.avoid) : null;
  for (const w of osm.elements) {
    if (w.type !== 'way' || !w.geometry) continue;
    const t = w.tags || {}; if (avoid && avoid.test(`${t.highway}|${t.ref || ''}|${t.name || ''}`)) continue;
    if (t.area === 'yes' || t.access === 'no' || t.access === 'private') continue;
    const ow = cfg.oneway ? (t.oneway === 'yes' || t.oneway === '1' || t.junction === 'roundabout' ? 1 : t.oneway === '-1' ? -1 : 0) : 0;
    const pen = pref && !pref.test(`${t.highway}|${t.ref || ''}|${t.name || ''}`) ? (cfg.offPenalty ?? 4) : 1;
    const g = w.geometry, flags = { way: w.id, bridge: t.bridge && t.bridge !== 'no' ? 1 : 0, tunnel: t.tunnel && t.tunnel !== 'no' ? 1 : 0, layer: +(t.layer || 0), name: t.name || t['name:en'] || '', ref: t.ref || '', hw: t.highway, lanes: +(t.lanes || 0) };
    for (let i = 0; i < g.length; i++) add(key(g[i].lat, g[i].lon), g[i].lat, g[i].lon);
    for (let i = 0; i + 1 < g.length; i++) {
      const a = key(g[i].lat, g[i].lon), b = key(g[i + 1].lat, g[i + 1].lon), d = hav(g[i], g[i + 1]);
      if (ow >= 0) adj.get(a).push({ to: b, d, c: d * pen, flags });
      if (ow <= 0) adj.get(b).push({ to: a, d, c: d * pen, flags });
    }
  }
  return { nodes, adj };
}
const hav = (p, q) => { const R = 6371008, la = (q.lat - p.lat) * Math.PI / 180, lo = (q.lon - p.lon) * Math.PI / 180, m = Math.cos((p.lat + q.lat) * Math.PI / 360); return R * Math.hypot(la, lo * m); };
function nearestNode(G, lat, lon, filter) {
  let b = null, bd = 1e18;
  for (const [k, [la, lo]] of G.nodes) { if (filter && !G.adj.get(k).some(e => filter(e.flags))) continue; const d = hav({ lat, lon }, { lat: la, lon: lo }); if (d < bd) { bd = d; b = k; } }
  return { k: b, d: bd };
}
function dijkstra(G, a, b) {
  const dist = new Map([[a, 0]]), prev = new Map(), done = new Set(); const heap = [[0, a]];
  const push = x => { heap.push(x); let i = heap.length - 1; while (i) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
  const pop = () => { const t = heap[0], l = heap.pop(); if (heap.length) { heap[0] = l; let i = 0; for (;;) { const L = 2 * i + 1, R = L + 1; let m = i; if (L < heap.length && heap[L][0] < heap[m][0]) m = L; if (R < heap.length && heap[R][0] < heap[m][0]) m = R; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return t; };
  while (heap.length) {
    const [d, u] = pop(); if (done.has(u)) continue; done.add(u); if (u === b) break;
    for (const e of G.adj.get(u)) { const nd = d + e.c; if (nd < (dist.get(e.to) ?? 1e18)) { dist.set(e.to, nd); prev.set(e.to, [u, e]); push([nd, e.to]); } }
  }
  if (!prev.has(b) && a !== b) throw new Error('no route ' + a + ' -> ' + b);
  const path = []; let u = b; while (u !== a) { const [p, e] = prev.get(u); path.push({ k: u, e }); u = p; } path.reverse();
  return path;
}
export function route(G, cfg) {
  const snap = cfg.snap ? new RegExp(cfg.snap) : null, f = snap ? fl => snap.test(`${fl.hw}|${fl.ref}|${fl.name}`) : null;
  const wps = cfg.route.map(([la, lo]) => { const n = nearestNode(G, la, lo, f); if (n.d > 150) throw new Error(`waypoint ${la},${lo} is ${n.d.toFixed(0)} m from the road`); return n.k; });
  const pts = [{ ...pt(G, wps[0]), f: null }];
  for (let i = 0; i + 1 < wps.length; i++) for (const { k, e } of dijkstra(G, wps[i], wps[i + 1])) pts.push({ ...pt(G, k), f: e.flags });
  pts[0].f = pts[1].f;
  return pts; // { lat, lon, f: flags of the edge arriving at this point }
}
const pt = (G, k) => { const [lat, lon] = G.nodes.get(k); return { lat, lon }; };

// course taken verbatim from an OSM circuit relation (cfg.relation = id): main-lap members (role forward/backward)
// stitched in order, pit lane and alternative layouts skipped; flags come from each member way's tags.
export async function relationPts(cfg) {
  const id = cfg.relation, rel = (await overpass(cfg.osm.name + '_rel', `[out:json][timeout:120];relation(${id});out geom;`)).elements.find(e => e.type === 'relation');
  const tags = new Map((await overpass(cfg.osm.name + '_relways', `[out:json][timeout:120];relation(${id});way(r);out tags;`)).elements.map(e => [e.id, e.tags || {}]));
  const pts = [];
  for (const m of rel.members) {
    if (m.type !== 'way' || !(m.role === 'forward' || m.role === 'backward')) continue;
    const t = tags.get(m.ref) || {}, g = m.role === 'backward' ? [...m.geometry].reverse() : m.geometry;
    const f = { way: m.ref, bridge: t.bridge && t.bridge !== 'no' ? 1 : 0, tunnel: t.tunnel && t.tunnel !== 'no' ? 1 : 0, layer: +(t.layer || 0), name: t.highway === 'raceway' ? '' : t.name || '', ref: t.ref || '', hw: t.highway, lanes: +(t.lanes || 0) };
    if (pts.length && hav(pts.at(-1), g[0]) > 1) throw new Error(`relation ${id}: gap of ${hav(pts.at(-1), g[0]).toFixed(0)} m before way ${m.ref}`);
    for (let i = pts.length ? 1 : 0; i < g.length; i++) pts.push({ lat: g[i].lat, lon: g[i].lon, f });
  }
  if (cfg.type === 'loop' && hav(pts[0], pts.at(-1)) > 1) throw new Error(`relation ${id} does not close`);
  pts[0].f = pts[1].f;
  return pts;
}

// ---------- closed-loop resample: wrap the spline so the seam is smooth, then scale the ring by <0.1% so it is
// a whole number of 2 m steps (sample n-1 -> sample 0 is exactly one step) ----------
function resampleLoop(src, step) {
  const k = 3, ext = [...src.slice(-k - 1, -1), ...src, ...src.slice(1, k + 1)], r = resample(ext, step / 10), p0 = src[0], h = r.length >> 1;
  let i0 = 0, i1 = h, b0 = 1e18, b1 = 1e18;
  for (let i = 0; i < r.length; i++) { const d = Math.hypot(r[i][0] - p0[0], r[i][1] - p0[1]); if (i < h) { if (d < b0) { b0 = d; i0 = i; } } else if (d < b1) { b1 = d; i1 = i; } }
  const ring = r.slice(i0, i1 + 1); ring[ring.length - 1] = ring[0];
  let L = 0; for (let i = 1; i < ring.length; i++) L += Math.hypot(ring[i][0] - ring[i - 1][0], ring[i][1] - ring[i - 1][1]);
  const N = Math.round(L / step), u = resample(ring, L / N).slice(0, N), sc = N * step / L;
  const cx = u.reduce((a, p) => a + p[0], 0) / N, cy = u.reduce((a, p) => a + p[1], 0) / N;
  return u.map(p => [cx + (p[0] - cx) * sc, cy + (p[1] - cy) * sc]);
}
const gaussLoop = (arr, sg) => { const n = arr.length, r = Math.ceil(sg * 3), k = []; let ks = 0; for (let i = -r; i <= r; i++) { const v = Math.exp(-0.5 * (i / sg) ** 2); k.push(v); ks += v; } return arr.map((_, i) => { let s = 0; for (let j = -r; j <= r; j++) s += arr[((i + j) % n + n) % n] * k[j + r]; return s / ks; }); };

// grade clamp run to convergence (the Haruna bake's 200-pass version stops early on long steep runs)
function clampGrade(z, step, g) {
  const o = [...z], m = g * step;
  for (let it = 0; it < 50000; it++) { let ch = 0; for (let i = 1; i < o.length; i++) { const d = o[i] - o[i - 1]; if (Math.abs(d) > m + 1e-6) { const e = (Math.abs(d) - m) / 2 * Math.sign(d); o[i] -= e; o[i - 1] += e; ch++; } } if (!ch) break; }
  return o;
}
// detours: replace the lap between two anchors with a road route through `via` (a variant that keeps the rest of the real lap)
function detour(pts, G, list) {
  const at = ([lat, lon], from = 0) => { let b = from, bd = 1e18; for (let i = from; i < pts.length; i++) { const d = hav(pts[i], { lat, lon }); if (d < bd) { bd = d; b = i; } } return b; };
  for (const d of list) {
    const i0 = at(d.from), i1 = at(d.to, i0 + 1);
    const r = route(G, { route: [[pts[i0].lat, pts[i0].lon], ...d.via, [pts[i1].lat, pts[i1].lon]] });
    pts = [...pts.slice(0, i0), ...r, ...pts.slice(i1 + 1)];
  }
  return pts;
}
// ---------- build ----------
export async function buildLine(cfg) {
  const osm = await overpass(cfg.osm.name, roadsQuery(cfg.osm.bbox, cfg.osm.filter));
  const loop = cfg.type === 'loop';
  let pts = cfg.relation ? await relationPts(cfg) : route(graph(osm, cfg), cfg);
  if (cfg.detours) pts = detour(pts, graph(osm, cfg), cfg.detours);
  if (cfg.trim) { // trim [m from start, m from end] off the routed path
    const cum = [0]; for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + hav(pts[i - 1], pts[i]));
    pts = pts.filter((_, i) => cum[i] >= (cfg.trim[0] || 0) && cum[i] <= cum.at(-1) - (cfg.trim[1] || 0));
  }
  const lats = pts.map(p => p.lat), lons = pts.map(p => p.lon);
  const P = projector((Math.min(...lats) + Math.max(...lats)) / 2, (Math.min(...lons) + Math.max(...lons)) / 2);
  const raw = pts.map(p => P.fwd(p.lat, p.lon));
  // drop duplicate consecutive points
  const src = [raw[0]], srcF = [pts[0].f]; for (let i = 1; i < raw.length; i++) if (Math.hypot(raw[i][0] - src.at(-1)[0], raw[i][1] - src.at(-1)[1]) > 0.3) { src.push(raw[i]); srcF.push(pts[i].f); }
  const step = cfg.step || 2; let xy = loop ? resampleLoop(src, step) : resample(src, step), n = xy.length;
  // minRadius: city junctions are right angles in OSM; ease any corner tighter than this into a drivable arc (the walls follow the line)
  if (cfg.minRadius) { const K = 3, kMax = 1 / cfg.minRadius, W = Math.ceil(cfg.minRadius * 1.2 / step);
    const kAt = (P, i) => { const m = P.length, a = P[(i - K + m) % m], b = P[i], c = P[(i + K) % m], ux = b[0] - a[0], uy = b[1] - a[1], vx = c[0] - b[0], vy = c[1] - b[1]; return Math.abs(Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy)) / Math.max(1e-6, Math.hypot(ux, uy) + Math.hypot(vx, vy)) * 2; };
    for (let it = 0; it < 80; it++) { const m = xy.length, mask = new Uint8Array(m); let bad = 0;
      for (let i = 0; i < m; i++) { if (!loop && (i < K || i >= m - K)) continue; if (kAt(xy, i) > kMax) { bad++; for (let d = -W; d <= W; d++) { const x = i + d; if (loop) mask[(x + m) % m] = 1; else if (x > 0 && x < m - 1) mask[x] = 1; } } }
      if (!bad) break;
      for (let pass = 0; pass < 40; pass++) { const o = xy.map(p => p.slice()); for (let i = 0; i < m; i++) if (mask[i]) { const a = o[(i - 1 + m) % m], c = o[(i + 1) % m]; xy[i] = [(a[0] + o[i][0] + c[0]) / 3, (a[1] + o[i][1] + c[1]) / 3]; } }
      xy = loop ? resampleLoop(xy, step) : resample(xy, step); }
    n = xy.length; }
  // flags per sample from the nearest source segment, searched in a moving window so self-crossings cannot jump
  const F = []; let j = 0;
  for (let i = 0; i < n; i++) {
    let b = j, bd = 1e18; for (let t = Math.max(0, j - 3); t < Math.min(src.length - 1, j + 60); t++) { const a = src[t], c = src[t + 1], ex = c[0] - a[0], ey = c[1] - a[1], u = Math.max(0, Math.min(1, ((xy[i][0] - a[0]) * ex + (xy[i][1] - a[1]) * ey) / (ex * ex + ey * ey || 1))), d = Math.hypot(a[0] + ex * u - xy[i][0], a[1] + ey * u - xy[i][1]); if (d < bd) { bd = d; b = t; } }
    if (loop && i < 4) b = Math.min(b, 3); j = b; F.push(srcF[b + 1] || srcF[b]);
  }
  // window: keep [from, to] metres of the routed road (picked from the full road by bend density)
  const full = { xy, n }; let F2 = F;
  if (cfg.window && !loop) { const i0 = Math.round(cfg.window[0] / step), i1 = Math.min(n - 1, Math.round(cfg.window[1] / step)); xy = xy.slice(i0, i1 + 1); F2 = F.slice(i0, i1 + 1); n = xy.length; }
  if (F2 !== F) { F.length = 0; F.push(...F2); }
  const S = sources(cfg.region), zRaw = [];
  if (process.env.SCAN) for (let i = 0; i < n; i++) zRaw.push(0);   // geometry-only scan (segment picking)
  else for (const [x, y] of xy) { const [la, lo] = P.inv(x, y); zRaw.push(await S.line(la, lo)); }
  let nan = zRaw.filter(v => v !== v).length; if (nan) { for (let i = 0; i < n; i++) if (zRaw[i] !== zRaw[i]) { let a = i, b = i; while (a > 0 && zRaw[a] !== zRaw[a]) a--; while (b < n - 1 && zRaw[b] !== zRaw[b]) b++; zRaw[i] = zRaw[a] === zRaw[a] ? (zRaw[b] === zRaw[b] ? zRaw[a] + (zRaw[b] - zRaw[a]) * (i - a) / (b - a || 1) : zRaw[a]) : zRaw[b]; } }
  // runs of a flag -> [i0, i1] sample ranges
  const runs = (fl, pad = 0, minLen = 3) => { const out = []; let i = 0; while (i < n) { if (F[i] && F[i][fl]) { let k = i; while (k < n && F[k] && F[k][fl]) k++; if (k - i >= minLen) out.push([Math.max(0, i - pad), Math.min(n - 1, k - 1 + pad)]); i = k; } else i++; } return out; };
  const bridges = runs('bridge', 4), tunnels = runs('tunnel', 2);
  // bridge decks: DEM sees the water or ravine under the deck. Straight line between abutments, or a crest
  // (cfg.crest: [{ at: metres along the route inside the bridge, h: deck rise above the abutments, grade }]) for the tall causeway spans.
  const zLine = [...zRaw];
  for (const [a, b] of [...bridges, ...tunnels]) {
    for (let i = a + 1; i < b; i++) zLine[i] = zRaw[a] + (zRaw[b] - zRaw[a]) * (i - a) / (b - a);
    for (const c of cfg.crest || []) { const ci = Math.round(c.at / step); if (ci < a || ci > b) continue;
      const ramp = c.h / (c.grade || 0.05) / step; for (let i = a; i <= b; i++) { const t = Math.min(1, Math.min(i - a, b - i) / ramp); zLine[i] += c.h * t * t * (3 - 2 * t); } }
  }
  const sm = cfg.smoothSigma ?? 30, g = cfg.maxGrade ?? 0.12;
  let zS = loop ? gaussLoop(zLine, sm / step) : gauss(zLine, sm / step);
  zS = clampGrade(zS, step, g);
  const hdg = [], curv = [];
  for (let i = 0; i < n; i++) { const a = loop ? xy[(i - 1 + n) % n] : xy[Math.max(0, i - 1)], b = loop ? xy[(i + 1) % n] : xy[Math.min(n - 1, i + 1)]; hdg.push(Math.atan2(b[1] - a[1], b[0] - a[0])); }
  for (let i = 0; i < n; i++) { const w = 4, ia = loop ? (i - w + n) % n : Math.max(0, i - w), ib = loop ? (i + w) % n : Math.min(n - 1, i + w); let d = hdg[ib] - hdg[ia]; d = Math.atan2(Math.sin(d), Math.cos(d)); curv.push(d / ((loop ? 2 * w : ib - ia) * step)); }
  // traffic calming (speed bumps etc.) near the course
  const calm = [];
  for (const e of osm.elements) if (e.type === 'node' && e.tags && e.tags.traffic_calming) { const [x, y] = P.fwd(e.lat, e.lon); let bi = -1, bd = 1e18; for (let i = 0; i < n; i++) { const d = Math.hypot(xy[i][0] - x, xy[i][1] - y); if (d < bd) { bd = d; bi = i; } } if (bd < 10) calm.push({ s: bi * step, kind: e.tags.traffic_calming, id: e.id }); }
  calm.sort((a, b) => a.s - b.s);
  const names = []; let last = null; for (let i = 0; i < n; i++) { const f = F[i]; const nm = f && (f.name || f.ref); if (nm && nm !== last) { names.push({ s: i * step, name: f.name, ref: f.ref, hw: f.hw }); last = nm; } }
  return { cfg, full, origin: { lat: P.lat0, lon: P.lon0 }, P, xy, zRaw, zS, curv, bridges, tunnels, calm, names, loop, nWays: new Set(F.filter(Boolean).map(f => f.way)).size, demNaN: nan };
}

// pace-note bends counted exactly as in the game (notes.js on gauss-smoothed curvature)
export function bendsOf(c) {
  const n = c.xy.length, step = c.cfg.step || 2, cs = gauss(c.curv, 4), f = new Float32Array(n * 12);
  for (let i = 0; i < n; i++) { const a = c.xy[Math.max(0, i - 1)], b = c.xy[Math.min(n - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; f[i * 12 + 3] = (b[0] - a[0]) / l; f[i * 12 + 5] = -(b[1] - a[1]) / l; f[i * 12 + 11] = cs[i]; }
  return paceNotes({ n, step, SF: 12, f });
}
export function summary(c) {
  const step = c.cfg.step || 2, n = c.xy.length, L = (c.loop ? n : n - 1) * step, z = c.zS;
  const g = z.map((v, i) => i ? (v - z[i - 1]) / step : 0), hp = hairpins({ xy: c.xy, curv: c.curv }), b = bendsOf(c);
  let climb = 0, desc = 0; for (let i = 1; i < n; i++) { const d = z[i] - z[i - 1]; if (d > 0) climb += d; else desc -= d; }
  return { length_m: L, samples: n, z0: +z[0].toFixed(1), z1: +z.at(-1).toFixed(1), zmin: +Math.min(...z).toFixed(1), zmax: +Math.max(...z).toFixed(1), climb: Math.round(climb), descent: Math.round(desc),
    maxGrade: +(Math.max(...g.map(Math.abs)) * 100).toFixed(1), smooth_dz_max: +Math.max(...z.map((v, i) => Math.abs(v - c.zRaw[i]))).toFixed(1),
    bends: b.length, hairpins: hp.length, hairpinsNotes: b.filter(x => x.sev === 'HAIRPIN').length, bridges: c.bridges.length, tunnels: c.tunnels.length, calming: c.calm.length, ways: c.nWays, demNaN: c.demNaN };
}

if (import.meta.filename === process.argv[1]) {
  const id = process.argv[2], cfg = cfgOf(id), c = await buildLine(cfg), s = summary(c);
  console.log(id, JSON.stringify(s));
  const step = cfg.step || 2;
  fs.writeFileSync(path.join(ROOT, 'data/courses', id + '.line.json'), JSON.stringify({ id, cfg, origin: c.origin, loop: c.loop, summary: s, names: c.names.map(({ s, name }) => ({ s, name })), xy: c.xy.map(p => p.map(v => +v.toFixed(2))), zRaw: c.zRaw.map(v => +v.toFixed(2)), z: c.zS.map(v => +v.toFixed(2)), curv: c.curv.map(v => +v.toFixed(5)),
    bridges: c.bridges.map(([a, b]) => [a * step, b * step]), tunnels: c.tunnels.map(([a, b]) => [a * step, b * step]), calm: c.calm, hairpins: hairpins({ xy: c.xy, curv: c.curv }), bends: bendsOf(c) }));
}
