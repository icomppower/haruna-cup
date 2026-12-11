// node tools/car.mjs data/car.<id>.json  -> assets/cars/<id>.json + assets/cars/<id>.bin
// Bakes a glTF/GLB car into a compact binary: body + four wheel parts, per-vertex colour (base colour
// texture sampled at the vertex), material kinds for paint / glass / lights / tyres.
// Local car space: +X right, +Y up, -Z forward; origin on the ground midway between the axles.
import fs from 'node:fs'; import path from 'node:path'; import sharp from 'sharp';
const cfgPath = process.argv[2], cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8')), ROOT = path.resolve(import.meta.dirname, '..');
const src = path.resolve(ROOT, cfg.source), dir = path.dirname(src);
let g, bins = [];
if (src.endsWith('.glb')) { const b = fs.readFileSync(src), jl = b.readUInt32LE(12); g = JSON.parse(b.subarray(20, 20 + jl).toString()); bins[0] = b.subarray(20 + jl + 8); }
else { g = JSON.parse(fs.readFileSync(src, 'utf8')); bins = g.buffers.map(bf => fs.readFileSync(path.join(dir, decodeURIComponent(bf.uri)))); }
const CT = { 5120: [Int8Array, 1], 5121: [Uint8Array, 1], 5122: [Int16Array, 2], 5123: [Uint16Array, 2], 5125: [Uint32Array, 4], 5126: [Float32Array, 4] }, NC = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
function acc(i) {
  const a = g.accessors[i], bv = g.bufferViews[a.bufferView], [TA, sz] = CT[a.componentType], n = NC[a.type], buf = bins[bv.buffer], off = (bv.byteOffset || 0) + (a.byteOffset || 0), stride = bv.byteStride || sz * n;
  const out = new Float32Array(a.count * n), dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const rd = { 5120: (o) => dv.getInt8(o), 5121: (o) => dv.getUint8(o), 5122: (o) => dv.getInt16(o, true), 5123: (o) => dv.getUint16(o, true), 5125: (o) => dv.getUint32(o, true), 5126: (o) => dv.getFloat32(o, true) }[a.componentType];
  const norm = a.normalized ? { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 }[a.componentType] : 1;
  for (let k = 0; k < a.count; k++) for (let c = 0; c < n; c++) out[k * n + c] = rd(off + k * stride + c * sz) / norm;
  return out;
}
const mul = (a, b) => { const o = new Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3]; return o; };
const local = n => { if (n.matrix) return n.matrix; const t = n.translation || [0, 0, 0], q = n.rotation || [0, 0, 0, 1], s = n.scale || [1, 1, 1], [x, y, z, w] = q; return [(1 - 2 * (y * y + z * z)) * s[0], 2 * (x * y + z * w) * s[0], 2 * (x * z - y * w) * s[0], 0, 2 * (x * y - z * w) * s[1], (1 - 2 * (x * x + z * z)) * s[1], 2 * (y * z + x * w) * s[1], 0, 2 * (x * z + y * w) * s[2], 2 * (y * z - x * w) * s[2], (1 - 2 * (x * x + y * y)) * s[2], 0, t[0], t[1], t[2], 1]; };
// ---- textures ----
const texCache = new Map();
// cfg.fill: { materialName: [[u0, v0, u1, v1, [r, g, b]], ...] } paints texture rects (badges, emblems) before sampling
async function tex(ti, fills) {
  if (ti == null) return null; if (texCache.has(ti)) return texCache.get(ti);
  const im = g.images[g.textures[ti].source]; let data;
  if (im.uri) data = fs.readFileSync(path.join(dir, decodeURIComponent(im.uri))); else { const bv = g.bufferViews[im.bufferView]; data = bins[bv.buffer].subarray(bv.byteOffset || 0, (bv.byteOffset || 0) + bv.byteLength); }
  let t = null; try { const r = await sharp(data).resize(512, 512, { fit: 'fill' }).removeAlpha().raw().toBuffer({ resolveWithObject: true }); t = { d: r.data, w: r.info.width, h: r.info.height };
    for (const [u0, v0, u1, v1, c] of fills || []) for (let y = Math.floor(v0 * t.h); y < Math.min(t.h, Math.ceil(v1 * t.h)); y++) for (let x = Math.floor(u0 * t.w); x < Math.min(t.w, Math.ceil(u1 * t.w)); x++) t.d.set(c, (y * t.w + x) * 3);
  } catch (e) { console.log('texture decode failed', im.uri || im.name, e.message.slice(0, 60)); }
  texCache.set(ti, t); return t;
}
const lin = v => Math.pow(v / 255, 2.2);
// ---- axes ----
const AX = { '+x': [1, 0, 0], '-x': [-1, 0, 0], '+y': [0, 1, 0], '-y': [0, -1, 0], '+z': [0, 0, 1], '-z': [0, 0, -1] }, F = AX[cfg.forward], U = AX[cfg.up], Rt = [F[1] * U[2] - F[2] * U[1], F[2] * U[0] - F[0] * U[2], F[0] * U[1] - F[1] * U[0]];
const toLocal = p => [p[0] * Rt[0] + p[1] * Rt[1] + p[2] * Rt[2], p[0] * U[0] + p[1] * U[1] + p[2] * U[2], -(p[0] * F[0] + p[1] * F[1] + p[2] * F[2])];
const wheelRe = ['fl', 'fr', 'rl', 'rr'].map(k => new RegExp(cfg.wheels?.[k] || '^$', 'i')), wheelMatRe = cfg.wheelMaterials ? new RegExp(cfg.wheelMaterials, 'i') : null, skipRe = cfg.skip ? new RegExp(cfg.skip, 'i') : null, wheelNodeRe = cfg.wheelNodes ? new RegExp(cfg.wheelNodes, 'i') : null;
const kindOf = name => { for (const [re, kind] of cfg.kinds) if (new RegExp(re, 'i').test(name)) return kind; return 0; };
const KIND = { opaque: 0, paint: 1, glass: 2, headlight: 3, taillight: 4, tyre: 5, chrome: 6 };
// ---- collect ----
const parts = [0, 1, 2, 3, 4].map(() => ({ pos: [], nrm: [], col: [], mat: [], idx: [] })), wtmp = { pos: [], nrm: [], col: [], mat: [], idx: [] }, mats = [], matIx = new Map(), seenNames = new Set();
async function walk(ni, M, part, pathName, wn) {
  const n = g.nodes[ni], W = mul(M, local(n)), name = pathName + '/' + (n.name || '');
  if (skipRe && skipRe.test(n.name || '')) return;
  if (wheelNodeRe && wheelNodeRe.test(n.name || '')) wn = true;
  let p = part; wheelRe.forEach((re, k) => { if (re.test(n.name || '')) p = k + 1; });
  if (n.mesh != null) for (const pr of g.meshes[n.mesh].primitives) {
    if (pr.mode != null && pr.mode !== 4) continue;
    const m = g.materials[pr.material ?? 0] || {}, mname = m.name || 'mat' + pr.material, pbr = m.pbrMetallicRoughness || {};
    if (skipRe && skipRe.test(mname)) continue;
    seenNames.add(mname);
    if (!matIx.has(mname)) { matIx.set(mname, mats.length); const kind = KIND[kindOf(mname)] ?? 0, ov = (cfg.override || {})[mname] || {}; mats.push({ name: mname, kind, rough: ov.rough ?? Math.max(cfg.minRough ?? 0, pbr.roughnessFactor ?? 0.6), metal: ov.metal ?? (cfg.ignoreMetal ? 0 : pbr.metallicFactor ?? 0), emis: (m.emissiveFactor || [0, 0, 0]).some(v => v > 0) ? 1 : 0, color: ov.color || null }); }
    const mi = matIx.get(mname), P = acc(pr.attributes.POSITION), Nn = pr.attributes.NORMAL != null ? acc(pr.attributes.NORMAL) : null, UV = pr.attributes.TEXCOORD_0 != null ? acc(pr.attributes.TEXCOORD_0) : null;
    const t = mats[mi].color ? null : await tex(pbr.baseColorTexture?.index, (cfg.fill || {})[mname]), bf = mats[mi].color || (pbr.baseColorFactor || [1, 1, 1, 1]).slice(0, 3);
    const split = wn || (wheelMatRe && wheelMatRe.test(mname)), D = split ? wtmp : parts[p], base = D.pos.length / 3;
    for (let k = 0; k < P.length / 3; k++) {
      const x = P[k * 3], y = P[k * 3 + 1], z = P[k * 3 + 2], w = [W[0] * x + W[4] * y + W[8] * z + W[12], W[1] * x + W[5] * y + W[9] * z + W[13], W[2] * x + W[6] * y + W[10] * z + W[14]];
      D.pos.push(...toLocal(w));
      let nn = [0, 1, 0]; if (Nn) { const a = Nn[k * 3], b = Nn[k * 3 + 1], c = Nn[k * 3 + 2], v = [W[0] * a + W[4] * b + W[8] * c, W[1] * a + W[5] * b + W[9] * c, W[2] * a + W[6] * b + W[10] * c], l = Math.hypot(...v) || 1; nn = toLocal(v.map(q => q / l)); }
      D.nrm.push(...nn);
      let c = bf; if (t && UV) { const u = ((UV[k * 2] % 1) + 1) % 1, v = ((UV[k * 2 + 1] % 1) + 1) % 1, o = (Math.min(t.h - 1, Math.floor(v * t.h)) * t.w + Math.min(t.w - 1, Math.floor(u * t.w))) * 3; c = [lin(t.d[o]) * bf[0], lin(t.d[o + 1]) * bf[1], lin(t.d[o + 2]) * bf[2]]; }
      D.col.push(...c); D.mat.push(mi);
    }
    const I = pr.indices != null ? acc(pr.indices) : Float32Array.from({ length: P.length / 3 }, (_, k) => k);
    for (let k = 0; k < I.length; k++) D.idx.push(base + I[k]);
  }
  for (const ch of n.children || []) await walk(ch, W, p, name, wn);
}
const I4 = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
for (const r of g.scenes[g.scene || 0].nodes) await walk(r, I4, 0, '', false);
{ // merged or tagged wheel geometry: send each triangle to the corner it sits in (front = -Z, left = -X) around the wheel set's centre
  const tmp = wtmp; let mx = [1e9, -1e9], mz = [1e9, -1e9]; for (let k = 0; k < tmp.pos.length; k += 3) { mx = [Math.min(mx[0], tmp.pos[k]), Math.max(mx[1], tmp.pos[k])]; mz = [Math.min(mz[0], tmp.pos[k + 2]), Math.max(mz[1], tmp.pos[k + 2])]; }
  const ccx = (mx[0] + mx[1]) / 2, ccz = (mz[0] + mz[1]) / 2, maps = [new Map(), new Map(), new Map(), new Map()];
  for (let k = 0; k < tmp.idx.length; k += 3) {
    const a = tmp.idx[k], b = tmp.idx[k + 1], c = tmp.idx[k + 2], cx = (tmp.pos[a * 3] + tmp.pos[b * 3] + tmp.pos[c * 3]) / 3, cz = (tmp.pos[a * 3 + 2] + tmp.pos[b * 3 + 2] + tmp.pos[c * 3 + 2]) / 3;
    const w = (cz < ccz ? 0 : 2) + (cx < ccx ? 0 : 1), W4 = parts[w + 1], mp = maps[w];
    for (const v of [a, b, c]) { if (!mp.has(v)) { mp.set(v, W4.pos.length / 3); W4.pos.push(tmp.pos[v * 3], tmp.pos[v * 3 + 1], tmp.pos[v * 3 + 2]); W4.nrm.push(tmp.nrm[v * 3], tmp.nrm[v * 3 + 1], tmp.nrm[v * 3 + 2]); W4.col.push(tmp.col[v * 3], tmp.col[v * 3 + 1], tmp.col[v * 3 + 2]); W4.mat.push(tmp.mat[v]); } W4.idx.push(mp.get(v)); }
  }
}
// ---- wheels: centre, radius; fit scale to the real wheelbase ----
const bb = D => { const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (let k = 0; k < D.pos.length; k += 3) for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], D.pos[k + a]); hi[a] = Math.max(hi[a], D.pos[k + a]); } return { lo, hi, c: lo.map((v, a) => (v + hi[a]) / 2) }; };
const wb = parts.slice(1).map(bb);
if (wb.some(b => !isFinite(b.c[0]))) { console.log('WHEELS NOT FOUND. Node names:'); const names = []; const ls = (ni, d) => { names.push('  '.repeat(d) + (g.nodes[ni].name || '?')); (g.nodes[ni].children || []).forEach(c => ls(c, d + 1)); }; g.scenes[0].nodes.forEach(r => ls(r, 0)); console.log(names.slice(0, 200).join('\n')); process.exit(1); }
const wheelbaseSrc = Math.abs((wb[0].c[2] + wb[1].c[2]) / 2 - (wb[2].c[2] + wb[3].c[2]) / 2), scale = cfg.wheelbase / wheelbaseSrc;
const ox = (wb[0].c[0] + wb[1].c[0] + wb[2].c[0] + wb[3].c[0]) / 4, oz = (wb[0].c[2] + wb[1].c[2] + wb[2].c[2] + wb[3].c[2]) / 4, oy = Math.min(...wb.map(b => b.lo[1]));
for (const D of parts) for (let k = 0; k < D.pos.length; k += 3) { D.pos[k] = (D.pos[k] - ox) * scale; D.pos[k + 1] = (D.pos[k + 1] - oy) * scale; D.pos[k + 2] = (D.pos[k + 2] - oz) * scale; }
const wheels = parts.slice(1).map(D => { const b = bb(D); for (let k = 0; k < D.pos.length; k += 3) { D.pos[k] -= b.c[0]; D.pos[k + 1] -= b.c[1]; D.pos[k + 2] -= b.c[2]; } return { c: b.c.map(v => +v.toFixed(4)), r: +((b.hi[1] - b.lo[1]) / 2).toFixed(4) }; });
// cfg.drop: [[materialRegex, [x0, y0, z0], [x1, y1, z1]], ...] removes body triangles whose centroid sits in the box (modelled lettering, emblems)
for (const [re, lo, hi] of cfg.drop || []) { const R = new RegExp(re, 'i'), P = parts[0], keep = []; let n = 0;
  for (let t = 0; t < P.idx.length; t += 3) { const v = [0, 1, 2].map(j => P.idx[t + j]), c = [0, 1, 2].map(a => (P.pos[v[0] * 3 + a] + P.pos[v[1] * 3 + a] + P.pos[v[2] * 3 + a]) / 3);
    if (R.test(mats[P.mat[v[0]]].name) && c.every((x, a) => x >= lo[a] && x <= hi[a])) n++; else keep.push(...v); }
  P.idx = keep; console.log('drop', re, n, 'tris'); }
// cfg.kindBox: [[materialRegex, kind, [x0, y0, z0], [x1, y1, z1]], ...] gives the part of a material inside the box its own kind (one lamp material shared front and rear)
for (const [re, kind, lo, hi] of cfg.kindBox || []) { const Rx = new RegExp(re, 'i'), P = parts[0], made = new Map(); let n = 0;
  for (let v = 0; v < P.mat.length; v++) { const mi = P.mat[v]; if (!Rx.test(mats[mi].name)) continue; const p3 = [P.pos[v * 3], P.pos[v * 3 + 1], P.pos[v * 3 + 2]]; if (!p3.every((x, a) => x >= lo[a] && x <= hi[a])) continue;
    if (!made.has(mi)) { made.set(mi, mats.length); mats.push({ ...mats[mi], name: mats[mi].name + '#' + kind, kind: KIND[kind] }); } P.mat[v] = made.get(mi); n++; }
  console.log('kindBox', re, kind, n, 'verts'); }
if (process.env.DUMP) fs.writeFileSync(process.env.DUMP, JSON.stringify({ p: parts[0], names: mats.map(m => m.name) }));
const body = bb(parts[0]);
// front check: front wheels (fl, fr) must be at -Z, left wheels at -X
const okFront = wheels[0].c[2] < wheels[2].c[2], okLeft = wheels[0].c[0] < wheels[1].c[0];
// ---- pack: pos i16 (per-part bbox), normal oct i8, colour u8, mat u8 ----
const oct = n => { const s = Math.abs(n[0]) + Math.abs(n[1]) + Math.abs(n[2]) || 1; let x = n[0] / s, y = n[1] / s; if (n[2] < 0) { const tx = (1 - Math.abs(y)) * (x >= 0 ? 1 : -1), ty = (1 - Math.abs(x)) * (y >= 0 ? 1 : -1); x = tx; y = ty; } return [Math.round(x * 127), Math.round(y * 127)]; };
const chunks = [], meta = []; let vtot = 0, itot = 0;
for (const D of parts) {
  const b = bb(D), nv = D.pos.length / 3, vb = Buffer.alloc(nv * 12), ext = b.hi.map((v, a) => Math.max(1e-6, v - b.lo[a]));
  for (let k = 0; k < nv; k++) { for (let a = 0; a < 3; a++) vb.writeUInt16LE(Math.round((D.pos[k * 3 + a] - b.lo[a]) / ext[a] * 65535), k * 12 + a * 2); const o = oct([D.nrm[k * 3], D.nrm[k * 3 + 1], D.nrm[k * 3 + 2]]); vb.writeInt8(o[0], k * 12 + 6); vb.writeInt8(o[1], k * 12 + 7); for (let a = 0; a < 3; a++) vb.writeUInt8(Math.round(255 * Math.pow(Math.min(1, Math.max(0, D.col[k * 3 + a])), 1 / 2.2)), k * 12 + 8 + a); vb.writeUInt8(D.mat[k], k * 12 + 11); }
  const ib = Buffer.from(new Uint32Array(D.idx).buffer);
  meta.push({ nv, ni: D.idx.length, lo: b.lo.map(v => +v.toFixed(5)), ext: ext.map(v => +v.toFixed(5)) }); chunks.push(vb, ib); vtot += nv; itot += D.idx.length;
}
const bin = Buffer.concat(chunks);
const out = { name: cfg.name, attribution: cfg.attribution, license: cfg.license, url: cfg.url, wheelbase: cfg.wheelbase, track: +(wheels[1].c[0] - wheels[0].c[0]).toFixed(3), wheels, parts: meta, mats: mats.map(({ kind, rough, metal, emis }, i) => ({ name: 'm' + i, kind, rough: +rough.toFixed(3), metal: +metal.toFixed(3), emis })), bbox: { lo: body.lo.map(v => +v.toFixed(3)), hi: body.hi.map(v => +v.toFixed(3)) } };
const id = path.basename(cfgPath, '.json').replace(/^car\./, ''); fs.mkdirSync(path.join(ROOT, 'assets/cars'), { recursive: true });
fs.writeFileSync(path.join(ROOT, `assets/cars/${id}.json`), JSON.stringify(out)); fs.writeFileSync(path.join(ROOT, `assets/cars/${id}.bin`), bin);
console.log(`${cfg.name}: ${vtot} verts, ${itot / 3} tris, ${mats.length} materials, car.bin ${(bin.length / 1048576).toFixed(2)} MB`);
console.log('body bbox', out.bbox, '| length', (body.hi[2] - body.lo[2]).toFixed(2), 'width', (body.hi[0] - body.lo[0]).toFixed(2), 'height', body.hi[1].toFixed(2), '| scale', scale.toFixed(4));
console.log('wheels', JSON.stringify(wheels), '| front at -Z:', okFront, '| left at -X:', okLeft);
console.log('materials:', mats.map(m => `${m.name}:${Object.keys(KIND)[m.kind]}`).join(', '));
