// Bake a course: data/courses/<id>.line.json -> tracks/<id>/{track.json, track.f32, near_h.u16, near_d.u8, far_h.u16, far.jpg, env.json, meta.json}
// Same layout as the Haruna bake (tools/bake.mjs), plus: near terrain stored as a corridor of 120 m chunks within
// 300 m of the road (meta.near.sparse), far grid scaled to the course, loops, and the region's DEM/aerial adapters.
// World axes: X east, Y up, Z south. Data: © OpenStreetMap contributors (ODbL); 出典：国土地理院 / USGS 3DEP, NAIP.
// node tools/coursebake.mjs <id>
import fs from 'node:fs'; import path from 'node:path'; import sharp from 'sharp';
import { projector, gauss } from './track.mjs';
import { sources, aerial } from './dem.mjs';
import { kitOf } from '../src/locale.js';
const ROOT = path.resolve(import.meta.dirname, '..'), id = process.argv[2];
const c = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/courses', id + '.line.json'), 'utf8')), cfg = c.cfg;
const A = path.join(ROOT, 'tracks', id); fs.mkdirSync(A, { recursive: true });
const P = projector(c.origin.lat, c.origin.lon), n = c.xy.length, step = 2, loop = !!c.loop, kit = kitOf(cfg.locale);
const CELL = 3, CHUNK = 120, CC = CHUNK / CELL, FN = 384, MARGIN = 300, RAD = 44;
const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const wrapG = (arr, sg) => { if (!loop) return gauss(arr, sg); const r = Math.ceil(sg * 3), k = []; let ks = 0; for (let i = -r; i <= r; i++) { const v = Math.exp(-0.5 * (i / sg) ** 2); k.push(v); ks += v; } return arr.map((_, i) => { let s = 0; for (let j = -r; j <= r; j++) s += arr[((i + j) % n + n) % n] * k[j + r]; return s / ks; }); };
const S = sources(cfg.region);

// ---- track frames (as the Haruna bake; widening in hairpins from the kit, or the course cfg "widen" in metres) ----
const curvS = wrapG(c.curv, 4), pos = c.xy.map((p, i) => [p[0], c.z[i], -p[1]]);
const nb = i => loop ? [(i - 1 + n) % n, (i + 1) % n] : [Math.max(0, i - 1), Math.min(n - 1, i + 1)];
const T = [], Rt = [], bank = [], width = [];
for (let i = 0; i < n; i++) {
  const [ia, ib] = nb(i), a = pos[ia], b = pos[ib]; let t = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]; const l = Math.hypot(...t); t = t.map(v => v / l);
  let r = [-t[2], 0, t[0]]; const rl = Math.hypot(r[0], r[2]); r = [r[0] / rl, 0, r[2] / rl];
  const k = Math.abs(curvS[i]);
  bank.push(Math.max(-kit.bankMax, Math.min(kit.bankMax, curvS[i] * 1.1))); width.push(cfg.width + (cfg.widen ?? kit.widen) * sm(1 / 45, 1 / 15, k)); T.push(t); Rt.push(r);
}
const bankS = wrapG(bank, 6), widthS = wrapG(width, 8);
for (let i = 0; i < n; i++) { const b = bankS[i], r = Rt[i]; Rt[i] = [r[0] * Math.cos(b), Math.sin(b), r[2] * Math.cos(b)]; }

// ---- rects: near grid (cells of 3 m, only chunks near the road are kept) and a far grid sized to the course ----
const xs = pos.map(p => p[0]), zs = pos.map(p => p[2]);
const snap = (v, up) => (up ? Math.ceil(v / CHUNK) : Math.floor(v / CHUNK)) * CHUNK;
const X0 = snap(Math.min(...xs) - MARGIN, 0), X1 = snap(Math.max(...xs) + MARGIN, 1), Z0 = snap(Math.min(...zs) - MARGIN, 0), Z1 = snap(Math.max(...zs) + MARGIN, 1);
const NX = (X1 - X0) / CELL + 1, NZ = (Z1 - Z0) / CELL + 1, NCX = (NX - 1) / CC, NCZ = (NZ - 1) / CC;
const FCELL = Math.max(60, Math.ceil((Math.max(X1 - X0, Z1 - Z0) + 16000) / FN / 10) * 10), FV = FN + 1;
const FX0 = Math.floor(((X0 + X1) / 2 - FN * FCELL / 2) / FCELL) * FCELL, FZ0 = Math.floor(((Z0 + Z1) / 2 - FN * FCELL / 2) / FCELL) * FCELL;
const ll = (x, z) => P.inv(x, -z);
console.log(id, 'near', X1 - X0, 'x', Z1 - Z0, 'm', NX, NZ, 'far cell', FCELL);

// ---- far heights ----
const far = new Float32Array(FV * FV); let fnan = 0;
for (let j = 0; j < FV; j++) for (let i = 0; i < FV; i++) { const [la, lo] = ll(FX0 + i * FCELL, FZ0 + j * FCELL); let v = await S.far(la, lo); if (v !== v) fnan++; else if (kit.water && v < kit.water.floor) v = kit.water.floor; far[j * FV + i] = v; }
for (let it = 0; it < 400 && fnan; it++) { const f2 = far.slice(); fnan = 0; for (let j = 0; j < FV; j++) for (let i = 0; i < FV; i++) if (far[j * FV + i] !== far[j * FV + i]) { let m = 1e9, k = 0; for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const v = far[Math.min(FV - 1, Math.max(0, j + dj)) * FV + Math.min(FV - 1, Math.max(0, i + di))]; if (v === v) { m = Math.min(m, v); k++; } } if (k) f2[j * FV + i] = m; else fnan++; } far.set(f2); }
const farBil = (x, z) => { const fx = (x - FX0) / FCELL, fz = (z - FZ0) / FCELL, i = Math.floor(fx), j = Math.floor(fz), tx = fx - i, tz = fz - j; const g = (a, b) => far[Math.min(FV - 1, b) * FV + Math.min(FV - 1, a)]; return (g(i, j) * (1 - tx) + g(i + 1, j) * tx) * (1 - tz) + (g(i, j + 1) * (1 - tx) + g(i + 1, j + 1) * tx) * tz; };
console.log('far done');

// ---- distance to the road (and the road height under each cell) over the whole near grid ----
const D = new Float32Array(NX * NZ).fill(1e9), RZ = new Float32Array(NX * NZ), HW = new Float32Array(NX * NZ), R2 = MARGIN + 10;
const segs = loop ? n : n - 1;
for (let s = 0; s < segs; s++) {
  const a = pos[s], b = pos[(s + 1) % n], ex = b[0] - a[0], ez = b[2] - a[2], el2 = ex * ex + ez * ez;
  const i0 = Math.max(0, Math.floor((Math.min(a[0], b[0]) - R2 - X0) / CELL)), i1 = Math.min(NX - 1, Math.ceil((Math.max(a[0], b[0]) + R2 - X0) / CELL));
  const j0 = Math.max(0, Math.floor((Math.min(a[2], b[2]) - R2 - Z0) / CELL)), j1 = Math.min(NZ - 1, Math.ceil((Math.max(a[2], b[2]) + R2 - Z0) / CELL));
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const x = X0 + i * CELL, z = Z0 + j * CELL; let u = ((x - a[0]) * ex + (z - a[2]) * ez) / el2; u = Math.min(1, Math.max(0, u));
    const cx = a[0] + ex * u, cz = a[2] + ez * u, d = Math.hypot(x - cx, z - cz), k = j * NX + i;
    if (d < D[k]) { const s1 = (s + 1) % n, r = Rt[s], hw = (widthS[s] * (1 - u) + widthS[s1] * u) / 2, ds = (x - cx) * r[0] + (z - cz) * r[2], by = Rt[s][1] * (1 - u) + Rt[s1][1] * u;
      D[k] = d; HW[k] = hw; RZ[k] = a[1] + (b[1] - a[1]) * u + by * Math.max(-hw - 1, Math.min(hw + 1, ds)); }
  }
}
// chunks within MARGIN of the road
const keep = new Uint8Array(NCX * NCZ); const chunks = [];
for (let cj = 0; cj < NCZ; cj++) for (let ci = 0; ci < NCX; ci++) { let m = 1e9; for (let j = cj * CC; j <= cj * CC + CC; j++) for (let i = ci * CC; i <= ci * CC + CC; i++) m = Math.min(m, D[j * NX + i]); if (m < MARGIN) { keep[cj * NCX + ci] = 1; chunks.push(ci, cj); } }
console.log('chunks', chunks.length / 2, 'of', NCX * NCZ);

// ---- natural heights in kept chunks, carve, blend to far at the corridor edge ----
const out = new Float32Array(NX * NZ); let cutMax = 0, fillMax = 0, miss = 0;
for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) {
  const k = j * NX + i, x = X0 + i * CELL, z = Z0 + j * CELL, ci = Math.min(NCX - 1, Math.floor(i / CC)), cj = Math.min(NCZ - 1, Math.floor(j / CC));
  const inKept = keep[cj * NCX + ci] || (i % CC === 0 && ci > 0 && keep[cj * NCX + ci - 1]) || (j % CC === 0 && cj > 0 && keep[(cj - 1) * NCX + ci]) || (i % CC === 0 && j % CC === 0 && ci > 0 && cj > 0 && keep[(cj - 1) * NCX + ci - 1]);
  if (!inKept) { out[k] = farBil(x, z); continue; }
  const [la, lo] = ll(x, z); let h = await S.near(la, lo); if (h !== h) { h = farBil(x, z); miss++; }
  if (kit.water && h < kit.water.floor) h = kit.water.floor;
  if (D[k] < RAD) {
    const d = D[k], hw = HW[k], dz = h - RZ[k], d0 = hw + kit.shoulder;
    const d1 = d0 + (dz > 0 ? Math.min(11, Math.max(1.6, dz * 0.42)) : Math.min(24, Math.max(4, -dz * 1.5)));
    const t = sm(d0, d1, d), sink = 0.4 * (1 - sm(d0, d0 + 3, d));
    if (d < hw) { if (dz > 0) cutMax = Math.max(cutMax, dz); else fillMax = Math.max(fillMax, -dz); }
    h = RZ[k] - sink + (h - RZ[k]) * t;
  }
  const f = farBil(x, z); h = f + (h - f) * (1 - sm(MARGIN - 120, MARGIN, D[k]));
  out[k] = h;
}
console.log('carve: max cut', cutMax.toFixed(1), 'max fill', fillMax.toFixed(1), 'near missing->far', miss);

// ---- write ----
const q16 = (arr) => { let lo = 1e9, hi = -1e9; for (const v of arr) { if (v < lo) lo = v; if (v > hi) hi = v; } lo = Math.floor(lo) - 1; const sc = (Math.ceil(hi) + 1 - lo) / 65535; const u = new Uint16Array(arr.length); for (let k = 0; k < arr.length; k++) u[k] = Math.round((arr[k] - lo) / sc); return { u, lo, sc }; };
const V = CC + 1, nC = chunks.length / 2, ch = new Float32Array(nC * V * V), d8 = new Uint8Array(nC * V * V);
for (let q = 0; q < nC; q++) { const ci = chunks[2 * q], cj = chunks[2 * q + 1]; for (let j = 0; j < V; j++) for (let i = 0; i < V; i++) { const k = (cj * CC + j) * NX + ci * CC + i; ch[q * V * V + j * V + i] = out[k]; d8[q * V * V + j * V + i] = Math.min(255, Math.round(D[k] * 4)); } }
const nq = q16(ch), fq = q16(far);
fs.writeFileSync(path.join(A, 'near_h.u16'), Buffer.from(nq.u.buffer)); fs.writeFileSync(path.join(A, 'near_d.u8'), Buffer.from(d8.buffer)); fs.writeFileSync(path.join(A, 'far_h.u16'), Buffer.from(fq.u.buffer));
const SF = 12, tr = new Float32Array(n * SF);
for (let i = 0; i < n; i++) tr.set([...pos[i], ...T[i], ...Rt[i], bankS[i], widthS[i], curvS[i]], i * SF);
fs.writeFileSync(path.join(A, 'track.f32'), Buffer.from(tr.buffer));
{ const box = (() => { const a = ll(FX0, FZ0 + FN * FCELL), b = ll(FX0 + FN * FCELL, FZ0); return [a[0], a[1], b[0], b[1]]; })(), Sz = 1024;
  const img = await aerial(cfg.region, box, (i, j) => ll(FX0 + (i + 0.5) / Sz * FN * FCELL, FZ0 + (j + 0.5) / Sz * FN * FCELL), Sz);
  await sharp(img, { raw: { width: Sz, height: Sz, channels: 3 } }).jpeg({ quality: 86 }).toFile(path.join(A, 'far.jpg')); }

// ---- camera poses and the 60 s camera run, from the course data ----
const L = loop ? n * step : (n - 1) * step, hp = c.hairpins || [];
const dens = s => hp.filter(h => Math.abs(h.s - s) < 400).length + c.bends.filter(b => Math.abs(b.apex - s) < 400).length * 0.3;
const hot = [...hp.map(h => h.s), ...c.bends.map(b => b.apex)].filter(s => s > 300 && s < L - 300).sort((a, b) => dens(b) - dens(a))[0] ?? L / 2;
let straight = 400, best = 1e9; for (let s = 200; s < L - 400; s += 20) { let m = 0; for (let x = s; x < s + 160; x += 4) m += Math.abs(curvS[Math.round(x / step)]); if (m < best) { best = m; straight = s + 60; } }
const hpNear = hp.length ? hp.reduce((a, h) => Math.abs(h.s - hot) < Math.abs(a.s - hot) ? h : a).s : hot;
const night = (cfg.lighting || ['dusk']).includes('night') ? 1 : 0, dusk = (cfg.lighting || []).includes('dusk') ? 0 : 1;
const poses = [
  { name: 'establishing', mode: dusk, kind: 'orbit', s: hot, off: [260, 150, 160], s2: hot + 40, h2: -10, fov: 46 },
  { name: 'bends-above', mode: dusk, kind: 'orbit', s: hot - 10, off: [70, 95, 95], s2: hot, h2: 0, fov: 55 },
  { name: 'chase-straight', mode: dusk, kind: 'rig', s: straight, fov: 62 },
  { name: 'bend-road', mode: dusk, kind: 'rig', s: Math.max(40, hpNear - 90), fov: 62 },
  { name: 'roadside', mode: dusk, kind: 'orbit', s: straight + 40, off: null, d: 2.2, h: 0.75, s2: straight + 58, d2: -3.2, h2: 0.3, fov: 58 },
  { name: 'night-section', mode: night, kind: 'rig', s: Math.max(40, hot - 200), fov: 62 },
];
const races = loop ? [{ id: 'race', name: `${cfg.laps || 3} laps`, s0: 20, laps: cfg.laps || 3 }] : [{ id: 'full', name: `Full ${(L / 1000).toFixed(1)} km`, s0: 60, s1e: 120 }];
const meta = {
  name: cfg.name, locale: cfg.locale, handling: cfg.handling, attribution: '© OpenStreetMap contributors (ODbL) · ' + S.attribution, origin: c.origin, loop, laps: cfg.laps || 3,
  n, step, length: (n - 1) * step, sampleFloats: SF, sampleLayout: 'pos3,tangent3,right3(banked),bank,width,curvature',
  near: { x0: X0, z0: Z0, nx: NX, nz: NZ, cell: CELL, chunk: CHUNK, hmin: nq.lo, hscale: nq.sc, sparse: { cc: CC, chunks } },
  far: { x0: FX0, z0: FZ0, n: FV, cell: FCELL, hmin: fq.lo, hscale: fq.sc },
  hairpins: hp, bridges: c.bridges, tunnels: c.tunnels || [], bumps: c.calm || [], run: { s0: Math.max(60, Math.min(L - 1400, hot - 400)) }, poses, info: c.summary,
};
fs.writeFileSync(path.join(A, 'track.json'), JSON.stringify(meta));
// course descriptor (registry entry; the page reads tracks/index.json)
const course = { id, name: cfg.name, variant: cfg.variant || null, option: cfg.option || null, region: cfg.locale === 'jp' ? 'jp' : cfg.locale, locale: cfg.locale, type: cfg.type, handling: cfg.handling,
  directions: cfg.directions, variants: cfg.variants || null, lighting: cfg.lighting, laps: loop ? cfg.laps || 3 : null, drive: cfg.drive, signs: cfg.signs || cfg.locale,
  races, length: loop ? n * step : (n - 1) * step, hairpins: hp.length, bends: c.bends.length, attribution: meta.attribution };
fs.writeFileSync(path.join(A, 'meta.json'), JSON.stringify(course, null, 1));
if (!fs.existsSync(path.join(A, 'env.json'))) fs.writeFileSync(path.join(A, 'env.json'), JSON.stringify({ town: [] }));
// landmark domes (cfg.domes: lat, lon, radius, top height above ground) -> env.domes [{ x, z, r, top }], rewritten every bake
{ const ef = path.join(A, 'env.json'), E = JSON.parse(fs.readFileSync(ef, 'utf8')); delete E.domes;
  if (cfg.domes) E.domes = cfg.domes.map(d => { const [x, y] = P.fwd(d.lat, d.lon); return { x: +x.toFixed(2), z: +(-y).toFixed(2), r: d.r, top: d.top }; });
  fs.writeFileSync(ef, JSON.stringify(E)); }
console.log('ok', fs.readdirSync(A).map(f => f + ' ' + fs.statSync(path.join(A, f)).size).join(', '));
