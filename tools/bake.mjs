// Bake: centerline.json + GSI tiles -> tracks/haruna/{track.json, track.f32, near_h.u16, near_d.u8, far_h.u16, far.jpg}
// World axes: X east, Y up, Z south (so north = -Z). Units metres.
// Data: (c) OpenStreetMap contributors (ODbL); 出典：国土地理院 (GSI dem5a/dem5b/dem + seamlessphoto).
import fs from 'node:fs'; import path from 'node:path'; import sharp from 'sharp';
import { projector, loadTile, fetchTile, gpx, gauss } from './track.mjs';
const ROOT = path.resolve(import.meta.dirname, '..'), A = path.join(ROOT, 'tracks/haruna');
const c = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/centerline.json'), 'utf8'));
const P = projector(c.origin.lat, c.origin.lon), n = c.xy.length, step = c.cfg.step;
const CELL = 3, CHUNK = 120, FCELL = 60, FN = 384, MARGIN = 300;
const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// ---- mosaic sampler over a lat/lon box for a layer fallback list ----
async function mosaic(layers, box) { // box: [latMin, lonMin, latMax, lonMax]
  const ms = [];
  for (const [layer, z] of layers) {
    const [xa, ya] = gpx(box[2], box[1], z), [xb, yb] = gpx(box[0], box[3], z);
    const tx0 = Math.floor(xa / 256) , ty0 = Math.floor(ya / 256), tx1 = Math.floor(xb / 256), ty1 = Math.floor(yb / 256);
    const w = (tx1 - tx0 + 1) * 256, h = (ty1 - ty0 + 1) * 256, d = new Float32Array(w * h).fill(NaN);
    for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) {
      const t = await loadTile(layer, z, tx, ty); if (!t) continue;
      for (let r = 0; r < 256; r++) d.set(t.subarray(r * 256, r * 256 + 256), ((ty - ty0) * 256 + r) * w + (tx - tx0) * 256);
    }
    ms.push({ z, w, h, d, ox: tx0 * 256, oy: ty0 * 256 });
    console.log('mosaic', layer, z, `${tx1 - tx0 + 1}x${ty1 - ty0 + 1} tiles`);
  }
  return (lat, lon) => {
    for (const m of ms) {
      const [fx, fy] = gpx(lat, lon, m.z), x = fx - 0.5 - m.ox, y = fy - 0.5 - m.oy, x0 = Math.floor(x), y0 = Math.floor(y);
      if (x0 < 0 || y0 < 0 || x0 + 1 >= m.w || y0 + 1 >= m.h) continue;
      const a = m.d[y0 * m.w + x0], b = m.d[y0 * m.w + x0 + 1], cc = m.d[(y0 + 1) * m.w + x0], d = m.d[(y0 + 1) * m.w + x0 + 1];
      if (a !== a || b !== b || cc !== cc || d !== d) continue;
      const tx = x - x0, ty = y - y0; return (a * (1 - tx) + b * tx) * (1 - ty) + (cc * (1 - tx) + d * tx) * ty;
    }
    return NaN;
  };
}

// ---- track frames ----
const curvS = gauss(c.curv, 4);
const pos = c.xy.map((p, i) => [p[0], c.z[i], -p[1]]);
const T = [], Rt = [], bank = [], width = [];
for (let i = 0; i < n; i++) {
  const a = pos[Math.max(0, i - 1)], b = pos[Math.min(n - 1, i + 1)]; let t = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]; const l = Math.hypot(...t); t = t.map(v => v / l);
  // right = T x up, flattened
  let r = [-t[2], 0, t[0]]; const rl = Math.hypot(r[0], r[2]); r = [r[0] / rl, 0, r[2] / rl];
  const k = Math.abs(curvS[i]);
  const bk = Math.max(-0.065, Math.min(0.065, curvS[i] * 1.1)); // left turn (curv>0) raises the right edge
  bank.push(bk); width.push(7.0 + 2.4 * sm(1 / 45, 1 / 15, k)); T.push(t); Rt.push(r);
}
const bankS = gauss(bank, 6), widthS = gauss(width, 8);
for (let i = 0; i < n; i++) { const b = bankS[i], r = Rt[i]; Rt[i] = [r[0] * Math.cos(b), Math.sin(b), r[2] * Math.cos(b)]; }

// ---- rects ----
const xs = pos.map(p => p[0]), zs = pos.map(p => p[2]);
const snap = (v, up) => (up ? Math.ceil(v / CHUNK) : Math.floor(v / CHUNK)) * CHUNK;
const X0 = snap(Math.min(...xs) - MARGIN, 0), X1 = snap(Math.max(...xs) + MARGIN, 1), Z0 = snap(Math.min(...zs) - MARGIN, 0), Z1 = snap(Math.max(...zs) + MARGIN, 1);
const NX = (X1 - X0) / CELL + 1, NZ = (Z1 - Z0) / CELL + 1;
const FX0 = Math.floor(((X0 + X1) / 2 - FN * FCELL / 2) / FCELL) * FCELL, FZ0 = Math.floor(((Z0 + Z1) / 2 - FN * FCELL / 2) / FCELL) * FCELL, FV = FN + 1;
console.log('near', X0, X1, Z0, Z1, NX, NZ, 'far', FX0, FZ0);
const ll = (x, z) => P.inv(x, -z);
const boxOf = (x0, z0, x1, z1, m) => { const a = ll(x0 - m, z1 + m), b = ll(x1 + m, z0 - m); return [a[0], a[1], b[0], b[1]]; };

// ---- far heights ----
const farS = await mosaic([['dem_png', 12]], boxOf(FX0, FZ0, FX0 + FN * FCELL, FZ0 + FN * FCELL, 200));
const far = new Float32Array(FV * FV);
for (let j = 0; j < FV; j++) for (let i = 0; i < FV; i++) { const [la, lo] = ll(FX0 + i * FCELL, FZ0 + j * FCELL); far[j * FV + i] = farS(la, lo); }
let nan = 0; for (let k = 0; k < far.length; k++) if (far[k] !== far[k]) nan++;
for (let it = 0; it < 400 && nan; it++) { // fill no-data (lake surface) from neighbours
  const f2 = far.slice(); nan = 0;
  for (let j = 0; j < FV; j++) for (let i = 0; i < FV; i++) if (far[j * FV + i] !== far[j * FV + i]) {
    let s = 0, m = 1e9, k = 0; for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const v = far[Math.min(FV - 1, Math.max(0, j + dj)) * FV + Math.min(FV - 1, Math.max(0, i + di))]; if (v === v) { s += v; m = Math.min(m, v); k++; } }
    if (k) f2[j * FV + i] = m; else nan++;
  }
  far.set(f2);
}
const farBil = (x, z) => { const fx = (x - FX0) / FCELL, fz = (z - FZ0) / FCELL, i = Math.floor(fx), j = Math.floor(fz), tx = fx - i, tz = fz - j; const g = (a, b) => far[Math.min(FV - 1, b) * FV + Math.min(FV - 1, a)]; return (g(i, j) * (1 - tx) + g(i + 1, j) * tx) * (1 - tz) + (g(i, j + 1) * (1 - tx) + g(i + 1, j + 1) * tx) * tz; };

// ---- near natural heights ----
const nearS = await mosaic([['dem5a_png', 15], ['dem5b_png', 15], ['dem_png', 14]], boxOf(X0, Z0, X1, Z1, 50));
const H = new Float32Array(NX * NZ); let miss = 0;
for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) { const x = X0 + i * CELL, z = Z0 + j * CELL, [la, lo] = ll(x, z); let v = nearS(la, lo); if (v !== v) { v = farBil(x, z); miss++; } H[j * NX + i] = v; }
console.log('near samples', NX * NZ, 'missing->far', miss);

// ---- carve ----
const D = new Float32Array(NX * NZ).fill(1e9), RZ = new Float32Array(NX * NZ), HW = new Float32Array(NX * NZ);
const RAD = 44;
for (let s = 0; s < n - 1; s++) {
  const a = pos[s], b = pos[s + 1], ex = b[0] - a[0], ez = b[2] - a[2], el2 = ex * ex + ez * ez;
  const i0 = Math.max(0, Math.floor((Math.min(a[0], b[0]) - RAD - X0) / CELL)), i1 = Math.min(NX - 1, Math.ceil((Math.max(a[0], b[0]) + RAD - X0) / CELL));
  const j0 = Math.max(0, Math.floor((Math.min(a[2], b[2]) - RAD - Z0) / CELL)), j1 = Math.min(NZ - 1, Math.ceil((Math.max(a[2], b[2]) + RAD - Z0) / CELL));
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const x = X0 + i * CELL, z = Z0 + j * CELL; let u = ((x - a[0]) * ex + (z - a[2]) * ez) / el2; u = Math.min(1, Math.max(0, u));
    const cx = a[0] + ex * u, cz = a[2] + ez * u, d = Math.hypot(x - cx, z - cz), k = j * NX + i;
    if (d < D[k]) {
      const r = Rt[s], hw = (widthS[s] * (1 - u) + widthS[s + 1] * u) / 2, ds = (x - cx) * r[0] + (z - cz) * r[2];
      const by = Rt[s][1] * (1 - u) + Rt[s + 1][1] * u;
      D[k] = d; HW[k] = hw; RZ[k] = a[1] + (b[1] - a[1]) * u + by * Math.max(-hw - 1, Math.min(hw + 1, ds));
    }
  }
}
const out = new Float32Array(NX * NZ); let cutMax = 0, fillMax = 0;
for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) {
  const k = j * NX + i; let h = H[k];
  if (D[k] < RAD) {
    const d = D[k], hw = HW[k], dz = h - RZ[k], d0 = hw + 3.4;
    const d1 = d0 + (dz > 0 ? Math.min(11, Math.max(1.6, dz * 0.42)) : Math.min(24, Math.max(4, -dz * 1.5)));
    const t = sm(d0, d1, d), sink = 0.4 * (1 - sm(d0, d0 + 3, d));
    if (d < hw) { if (dz > 0) cutMax = Math.max(cutMax, dz); else fillMax = Math.max(fillMax, -dz); }
    h = RZ[k] - sink + (h - RZ[k]) * t;
  }
  const edge = Math.min(i, j, NX - 1 - i, NZ - 1 - j) * CELL;
  if (edge < 120) { const f = farBil(X0 + i * CELL, Z0 + j * CELL); h = f + (h - f) * sm(0, 120, edge); }
  out[k] = h;
}
console.log('carve: max cut', cutMax.toFixed(1), 'max fill', fillMax.toFixed(1));

// ---- write ----
const q16 = (arr) => { let lo = 1e9, hi = -1e9; for (const v of arr) { if (v < lo) lo = v; if (v > hi) hi = v; } lo = Math.floor(lo) - 1; const sc = (Math.ceil(hi) + 1 - lo) / 65535; const u = new Uint16Array(arr.length); for (let k = 0; k < arr.length; k++) u[k] = Math.round((arr[k] - lo) / sc); return { u, lo, sc }; };
const nq = q16(out), fq = q16(far);
fs.writeFileSync(path.join(A, 'near_h.u16'), Buffer.from(nq.u.buffer));
fs.writeFileSync(path.join(A, 'far_h.u16'), Buffer.from(fq.u.buffer));
const d8 = new Uint8Array(NX * NZ); for (let k = 0; k < d8.length; k++) d8[k] = Math.min(255, Math.round(D[k] * 4));
fs.writeFileSync(path.join(A, 'near_d.u8'), Buffer.from(d8.buffer));
const SF = 12, tr = new Float32Array(n * SF);
for (let i = 0; i < n; i++) tr.set([...pos[i], ...T[i], ...Rt[i], bankS[i], widthS[i], curvS[i]], i * SF);
fs.writeFileSync(path.join(A, 'track.f32'), Buffer.from(tr.buffer));

// ---- far aerial photo (GSI seamlessphoto z13) resampled onto the far rect, 1024^2 ----
{
  const z = 13, box = boxOf(FX0, FZ0, FX0 + FN * FCELL, FZ0 + FN * FCELL, 0);
  const [xa, ya] = gpx(box[2], box[1], z), [xb, yb] = gpx(box[0], box[3], z);
  const tx0 = Math.floor(xa / 256), ty0 = Math.floor(ya / 256), tx1 = Math.floor(xb / 256), ty1 = Math.floor(yb / 256), w = (tx1 - tx0 + 1) * 256, h = (ty1 - ty0 + 1) * 256;
  const img = Buffer.alloc(w * h * 3);
  for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) {
    const f = await fetchTile('seamlessphoto', z, tx, ty, 'jpg'); if (!f) continue;
    const { data } = await sharp(f).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    for (let r = 0; r < 256; r++) data.copy(img, (((ty - ty0) * 256 + r) * w + (tx - tx0) * 256) * 3, r * 768, r * 768 + 768);
  }
  const S = 1024, o = Buffer.alloc(S * S * 3);
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
    const [la, lo] = ll(FX0 + (i + 0.5) / S * FN * FCELL, FZ0 + (j + 0.5) / S * FN * FCELL), [gx, gy] = gpx(la, lo, z);
    const px = Math.min(w - 1, Math.max(0, Math.floor(gx - tx0 * 256))), py = Math.min(h - 1, Math.max(0, Math.floor(gy - ty0 * 256)));
    img.copy(o, (j * S + i) * 3, (py * w + px) * 3, (py * w + px) * 3 + 3);
  }
  await sharp(o, { raw: { width: S, height: S, channels: 3 } }).jpeg({ quality: 86 }).toFile(path.join(A, 'far.jpg'));
  console.log('far.jpg', `${tx1 - tx0 + 1}x${ty1 - ty0 + 1} tiles`);
}
const meta = {
  name: 'Haruna / Gunma Route 33', attribution: '© OpenStreetMap contributors (ODbL) · 出典：国土地理院', origin: c.origin,
  n, step, length: (n - 1) * step, sampleFloats: SF, sampleLayout: 'pos3,tangent3,right3(banked),bank,width,curvature',
  near: { x0: X0, z0: Z0, nx: NX, nz: NZ, cell: CELL, chunk: CHUNK, hmin: nq.lo, hscale: nq.sc },
  far: { x0: FX0, z0: FZ0, n: FV, cell: FCELL, hmin: fq.lo, hscale: fq.sc },
  hairpins: c.info.hairpins, bridges: c.info.bridges, info: c.info,
};
fs.writeFileSync(path.join(A, 'track.json'), JSON.stringify(meta));
console.log('ok', fs.readdirSync(A).map(f => f + ' ' + fs.statSync(path.join(A, f)).size).join(', '));
