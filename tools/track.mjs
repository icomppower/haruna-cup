// Track pipeline: OSM ways -> stitched centerline -> local meters -> GSI DEM heights
// -> 2 m Catmull-Rom resample -> smoothed, grade-clamped profile.
// Data: (c) OpenStreetMap contributors (ODbL); 出典：国土地理院 (GSI elevation tiles).
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const ROOT = path.resolve(import.meta.dirname, '..');
const RAW = path.join(ROOT, 'data/raw');
const TILES = path.join(RAW, 'tiles');
fs.mkdirSync(TILES, { recursive: true });

export const CFG = {
  step: 2,            // m between samples
  smoothSigma: 30,    // m, elevation low-pass along the road
  maxGrade: 0.12,
  // course window, picked from the full chain (lon bounds of start / end nodes)
  startLon: Number(process.env.START_LON ?? 138.8872),
  endLon: Number(process.env.END_LON ?? 138.9172),
};

// ---------- 1. stitch ----------
export function stitch() {
  const osm = JSON.parse(fs.readFileSync(path.join(RAW, 'osm33.json'), 'utf8'));
  const ways = osm.elements.filter(e => e.type === 'way');
  const key = p => p.lat.toFixed(7) + ',' + p.lon.toFixed(7);
  const ends = new Map();
  for (const w of ways) for (const p of [w.geometry[0], w.geometry.at(-1)]) {
    const k = key(p); if (!ends.has(k)) ends.set(k, []); ends.get(k).push(w);
  }
  // walk a chain from every dangling end; keep the longest, oriented west -> east
  let best = null;
  for (const [k0, ws] of ends) if (ws.length === 1) {
    const used = new Set(); const pts = []; const bridges = [];
    let k = k0, w = ws[0];
    while (w) {
      used.add(w.id);
      let g = w.geometry; if (key(g[0]) !== k) g = [...g].reverse();
      const i0 = pts.length ? pts.length - 1 : 0;
      for (let i = pts.length ? 1 : 0; i < g.length; i++) pts.push(g[i]);
      if (w.tags.bridge) bridges.push([i0, pts.length - 1]);
      k = key(g.at(-1));
      w = (ends.get(k) || []).find(x => !used.has(x.id));
    }
    if (pts[0].lon < pts.at(-1).lon && (!best || pts.length > best.pts.length)) best = { pts, bridges, used };
  }
  const { pts, bridges, used } = best;
  return { pts, bridges, nWays: used.size, total: ways.length };
}

// ---------- 2. projection ----------
const R = 6378137;
export function projector(lat0, lon0) {
  const c = Math.cos(lat0 * Math.PI / 180);
  return {
    lat0, lon0,
    fwd: (lat, lon) => [(lon - lon0) * Math.PI / 180 * R * c, (lat - lat0) * Math.PI / 180 * R], // x east, y north
    inv: (x, y) => [lat0 + y / R * 180 / Math.PI, lon0 + x / (R * c) * 180 / Math.PI],
  };
}

// ---------- 3. DEM ----------
const tileCache = new Map();
export async function fetchTile(layer, z, x, y, ext = "png") {
  const f = path.join(TILES, `${layer}_${z}_${x}_${y}.${ext}`);
  const miss = f + '.404';
  if (fs.existsSync(miss)) return null;
  if (!fs.existsSync(f)) {
    const url = `https://cyberjapandata.gsi.go.jp/xyz/${layer}/${z}/${x}/${y}.${ext}`;
    const r = await fetch(url, { headers: { 'User-Agent': 'touge-track-builder/0.1' } });
    if (r.status === 404) { fs.writeFileSync(miss, ''); return null; }
    if (!r.ok) throw new Error(`${url} -> ${r.status}`);
    fs.writeFileSync(f, Buffer.from(await r.arrayBuffer()));
    await new Promise(s => setTimeout(s, 60));
  }
  return f;
}
export async function loadTile(layer, z, x, y) {
  const id = `${layer}/${z}/${x}/${y}`;
  if (tileCache.has(id)) return tileCache.get(id);
  const f = await fetchTile(layer, z, x, y);
  let h = null;
  if (f) {
    const { data, info } = await sharp(f).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    h = new Float32Array(256 * 256);
    for (let i = 0; i < 65536; i++) {
      const v = data[i * info.channels] * 65536 + data[i * info.channels + 1] * 256 + data[i * info.channels + 2];
      h[i] = v === 8388608 ? NaN : v < 8388608 ? v * 0.01 : (v - 16777216) * 0.01;
    }
  }
  tileCache.set(id, h); return h;
}
const LAYERS = [['dem5a_png', 15], ['dem5b_png', 15], ['dem_png', 14]];
// global pixel coords at zoom z
export function gpx(lat, lon, z) {
  const n = 256 * 2 ** z, s = Math.sin(lat * Math.PI / 180);
  return [(lon + 180) / 360 * n, (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n];
}
async function px(layer, z, ix, iy) {
  const t = await loadTile(layer, z, ix >> 8, iy >> 8);
  return t ? t[(iy & 255) * 256 + (ix & 255)] : NaN;
}
export const demStats = {};
export async function elevation(lat, lon) {
  for (const [layer, z] of LAYERS) {
    const [fx, fy] = gpx(lat, lon, z); const x0 = Math.floor(fx - 0.5), y0 = Math.floor(fy - 0.5);
    const tx = fx - 0.5 - x0, ty = fy - 0.5 - y0;
    const a = await px(layer, z, x0, y0), b = await px(layer, z, x0 + 1, y0), c = await px(layer, z, x0, y0 + 1), d = await px(layer, z, x0 + 1, y0 + 1);
    if ([a, b, c, d].some(Number.isNaN)) continue;
    demStats[layer] = (demStats[layer] || 0) + 1;
    return (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty;
  }
  demStats.none = (demStats.none || 0) + 1; return NaN;
}

// ---------- 4. resample ----------
function catmull(p0, p1, p2, p3, t) { // centripetal Catmull-Rom (Barry-Goldman); no loops on uneven node spacing
  const d = (a, b) => Math.max(1e-4, Math.sqrt(Math.hypot(a[0] - b[0], a[1] - b[1])));
  const t0 = 0, t1 = t0 + d(p0, p1), t2 = t1 + d(p1, p2), t3 = t2 + d(p2, p3), u = t1 + (t2 - t1) * t;
  const L = (a, b, ta, tb) => a.map((_, i) => (a[i] * (tb - u) + b[i] * (u - ta)) / (tb - ta));
  const A1 = L(p0, p1, t0, t1), A2 = L(p1, p2, t1, t2), A3 = L(p2, p3, t2, t3);
  const B1 = L(A1, A2, t0, t2), B2 = L(A2, A3, t1, t3);
  return L(B1, B2, t1, t2);
}
export function resample(xy, step) {
  // dense evaluation, then arc-length re-parameterisation
  const dense = [];
  for (let i = 0; i < xy.length - 1; i++) {
    const p1 = xy[i], p2 = xy[i + 1];
    const p0 = i > 0 ? xy[i - 1] : [2 * p1[0] - p2[0], 2 * p1[1] - p2[1]], p3 = i + 2 < xy.length ? xy[i + 2] : [2 * p2[0] - p1[0], 2 * p2[1] - p1[1]];
    const n = Math.max(2, Math.ceil(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) / 0.25));
    for (let j = 0; j < n; j++) dense.push(catmull(p0, p1, p2, p3, j / n));
  }
  dense.push(xy.at(-1));
  const out = [dense[0]]; let acc = 0;
  for (let i = 1; i < dense.length; i++) {
    let a = dense[i - 1], b = dense[i], d = Math.hypot(b[0] - a[0], b[1] - a[1]);
    while (acc + d >= step) {
      const t = (step - acc) / d; a = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      out.push(a); d = Math.hypot(b[0] - a[0], b[1] - a[1]); acc = 0;
    }
    acc += d;
  }
  return out;
}
export function gauss(arr, sigmaSamples) {
  const r = Math.ceil(sigmaSamples * 3), k = []; let ks = 0;
  for (let i = -r; i <= r; i++) { const v = Math.exp(-0.5 * (i / sigmaSamples) ** 2); k.push(v); ks += v; }
  return arr.map((_, i) => { let s = 0; for (let j = -r; j <= r; j++) s += arr[Math.min(arr.length - 1, Math.max(0, i + j))] * k[j + r]; return s / ks; });
}
export function clampGrade(z, step, g) {
  const o = [...z], m = g * step;
  for (let it = 0; it < 200; it++) {
    let ch = 0;
    for (let i = 1; i < o.length; i++) { const d = o[i] - o[i - 1]; if (Math.abs(d) > m) { const e = (Math.abs(d) - m) / 2 * Math.sign(d); o[i] -= e; o[i - 1] += e; ch++; } }
    if (!ch) break;
  }
  return o;
}

export async function buildCenterline() {
  const st = stitch();
  // course window
  const i0 = st.pts.findIndex(p => p.lon >= CFG.startLon);
  let i1 = st.pts.findIndex((p, i) => i > i0 && p.lon >= CFG.endLon && st.pts.slice(i).every(q => q.lon >= CFG.endLon - 1e-4));
  if (i1 < 0) i1 = st.pts.length - 1;
  const course = st.pts.slice(i0, i1 + 1);
  const lat0 = (Math.min(...course.map(p => p.lat)) + Math.max(...course.map(p => p.lat))) / 2;
  const lon0 = (Math.min(...course.map(p => p.lon)) + Math.max(...course.map(p => p.lon))) / 2;
  const P = projector(lat0, lon0);
  const xy = resample(course.map(p => P.fwd(p.lat, p.lon)), CFG.step);
  const zRaw = [];
  for (const [x, y] of xy) { const [la, lo] = P.inv(x, y); zRaw.push(await elevation(la, lo)); }
  // bridges: the DEM sees the ravine floor, so span deck height linearly between the abutments
  const near = p => { const [x, y] = P.fwd(p.lat, p.lon); let b = 0, bd = 1e9; xy.forEach((q, i) => { const d = Math.hypot(q[0] - x, q[1] - y); if (d < bd) { bd = d; b = i; } }); return b; };
  const bridges = [];
  for (const [a, b] of st.bridges) if (a >= i0 && b <= i1) {
    const ia = Math.max(0, near(st.pts[a]) - 4), ib = Math.min(xy.length - 1, near(st.pts[b]) + 4);
    for (let i = ia + 1; i < ib; i++) zRaw[i] = zRaw[ia] + (zRaw[ib] - zRaw[ia]) * (i - ia) / (ib - ia);
    bridges.push([ia, ib]);
  }
  const zDem = [...zRaw];
  const zS = clampGrade(gauss(zRaw, CFG.smoothSigma / CFG.step), CFG.step, CFG.maxGrade);
  // heading + curvature
  const n = xy.length, hdg = [], curv = [];
  for (let i = 0; i < n; i++) { const a = xy[Math.max(0, i - 1)], b = xy[Math.min(n - 1, i + 1)]; hdg.push(Math.atan2(b[1] - a[1], b[0] - a[0])); }
  for (let i = 0; i < n; i++) { const w = 4, a = hdg[Math.max(0, i - w)], b = hdg[Math.min(n - 1, i + w)]; let d = b - a; d = Math.atan2(Math.sin(d), Math.cos(d)); curv.push(d / ((Math.min(n - 1, i + w) - Math.max(0, i - w)) * CFG.step)); }
  return { st, i0, i1, P, xy, zRaw, zS, hdg, curv, bridges, osmNodes: course.length };
}

// hairpins: contiguous runs of tight radius with a big total heading change
export function hairpins(c) {
  const out = []; let i = 0; const n = c.xy.length;
  while (i < n) {
    if (Math.abs(c.curv[i]) > 1 / 45) {
      let j = i, turn = 0, rmin = 1e9;
      while (j < n && Math.abs(c.curv[j]) > 1 / 70 && Math.sign(c.curv[j]) === Math.sign(c.curv[i])) { turn += c.curv[j] * CFG.step; rmin = Math.min(rmin, 1 / Math.abs(c.curv[j])); j++; }
      if (Math.abs(turn) > 2.0) out.push({ s: Math.round((i + j) / 2) * CFG.step, i: Math.round((i + j) / 2), deg: Math.round(turn * 180 / Math.PI), rmin: +rmin.toFixed(1) });
      i = j;
    } else i++;
  }
  return out;
}

if (import.meta.filename === process.argv[1]) {
  const c = await buildCenterline();
  const n = c.xy.length, L = (n - 1) * CFG.step;
  const g = c.zS.map((z, i) => i ? (z - c.zS[i - 1]) / CFG.step : 0);
  const graw = c.zRaw.map((z, i) => i ? (z - c.zRaw[i - 1]) / CFG.step : 0);
  const hp = hairpins(c);
  const info = {
    ways: `${c.st.nWays}/${c.st.total}`, chainNodes: c.st.pts.length, courseNodes: c.osmNodes, samples: n, length_m: L,
    start: c.st.pts[c.i0], end: c.st.pts[c.i1],
    z: { start: +c.zS[0].toFixed(1), end: +c.zS.at(-1).toFixed(1), max: +Math.max(...c.zS).toFixed(1), min: +Math.min(...c.zS).toFixed(1) },
    drop_m: +(Math.max(...c.zS) - c.zS.at(-1)).toFixed(1),
    grade: { avg: +((c.zS.at(-1) - c.zS[0]) / L * 100).toFixed(2), maxSmoothed: +(Math.max(...g.map(Math.abs)) * 100).toFixed(1), maxRaw: +(Math.max(...graw.map(Math.abs)) * 100).toFixed(1) },
    smoothing_dz: { max: +Math.max(...c.zS.map((z, i) => Math.abs(z - c.zRaw[i]))).toFixed(2), mean: +(c.zS.reduce((a, z, i) => a + Math.abs(z - c.zRaw[i]), 0) / n).toFixed(2) },
    dem: demStats, bridges: c.bridges.map(b => b.map(i => i * CFG.step)), worst_dz_at_s: c.zS.map((z, i) => [Math.abs(z - c.zRaw[i]), i * CFG.step]).sort((a, b) => b[0] - a[0]).filter((v, i, arr) => arr.slice(0, i).every(w => Math.abs(w[1] - v[1]) > 150)).slice(0, 5).map(v => [+v[0].toFixed(2), v[1]]), hairpins: hp,
  };
  console.log(JSON.stringify(info, null, 1));
  fs.writeFileSync(path.join(ROOT, 'data/centerline.json'), JSON.stringify({ cfg: CFG, origin: { lat: c.P.lat0, lon: c.P.lon0 }, info, xy: c.xy.map(p => p.map(v => +v.toFixed(2))), zRaw: c.zRaw.map(v => +v.toFixed(2)), z: c.zS.map(v => +v.toFixed(2)), curv: c.curv.map(v => +v.toFixed(5)) }));
}
