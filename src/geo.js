import { cityMesh } from "./city.js";
// CPU geometry: road ribbon + roadside furniture, terrain LOD data, trees. Deterministic (hash-seeded).
export const MAT = { ASPHALT: 0, CONCRETE: 1, TERRAIN: 2, RAIL: 3, POST: 4, REFL: 5, SIGN: 6, POLE: 7, LAMP: 8, MIRROR: 9, ORANGE: 10, WATER: 11, BUILD: 12, DOME: 13, LATTICE: 14, NEON: 15, JET: 16, WALL: 17, FENCE: 18, STAND: 19, TEXT: 20, SCREEN: 21 };
const hash = (a, b = 0, c = 0) => { let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ Math.imul(c | 0, 2147483647); h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; return (h >>> 0) / 4294967296; };
const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const nrm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
// tileable value noise for placement
const vnoise = (x, z, seed) => { const i = Math.floor(x), j = Math.floor(z), u = x - i, v = z - j, s = t => t * t * (3 - 2 * t); const a = hash(i, j, seed), b = hash(i + 1, j, seed), c = hash(i, j + 1, seed), d = hash(i + 1, j + 1, seed); return (a + (b - a) * s(u)) * (1 - s(v)) + (c + (d - c) * s(u)) * s(v); };

class MB {
  constructor() { this.v = []; this.i = []; this.nv = 0; }
  vert(p, n, u, v, mat, a0 = 0, a1 = 0, a2 = 0) { this.v.push(p[0], p[1], p[2], n[0], n[1], n[2], u, v, mat, a0, a1, a2); return this.nv++; }
  quad(a, b, c, d) { this.i.push(a, b, c, a, c, d); }
  // flat quad from 4 corners (a,b,c,d counter-clockwise seen from the normal side)
  face(a, b, c, d, mat, a0 = 0, a1 = 0, a2 = 0) { const n = nrm(cross([b[0] - a[0], b[1] - a[1], b[2] - a[2]], [d[0] - a[0], d[1] - a[1], d[2] - a[2]])); this.quad(this.vert(a, n, 0, 0, mat, a0, a1, a2), this.vert(b, n, 1, 0, mat, a0, a1, a2), this.vert(c, n, 1, 1, mat, a0, a1, a2), this.vert(d, n, 0, 1, mat, a0, a1, a2)); }
  box(c, X, Y, Z, mat, a0 = 0) { // half-extent vectors
    const P = (sx, sy, sz) => [c[0] + X[0] * sx + Y[0] * sy + Z[0] * sz, c[1] + X[1] * sx + Y[1] * sy + Z[1] * sz, c[2] + X[2] * sx + Y[2] * sy + Z[2] * sz];
    this.face(P(1, -1, -1), P(1, 1, -1), P(1, 1, 1), P(1, -1, 1), mat, a0); this.face(P(-1, -1, 1), P(-1, 1, 1), P(-1, 1, -1), P(-1, -1, -1), mat, a0);
    this.face(P(-1, 1, -1), P(-1, 1, 1), P(1, 1, 1), P(1, 1, -1), mat, a0); this.face(P(-1, -1, 1), P(-1, -1, -1), P(1, -1, -1), P(1, -1, 1), mat, a0);
    this.face(P(-1, -1, 1), P(1, -1, 1), P(1, 1, 1), P(-1, 1, 1), mat, a0); this.face(P(1, -1, -1), P(-1, -1, -1), P(-1, 1, -1), P(1, 1, -1), mat, a0);
  }
  cyl(base, X, Z, Y, r, h0, h1, mat, sides = 6, a0 = 0) {
    const ring = [];
    for (let k = 0; k <= sides; k++) { const a = k / sides * Math.PI * 2, n = add([X[0] * Math.cos(a), X[1] * Math.cos(a), X[2] * Math.cos(a)], Z, Math.sin(a)); const p0 = add(add(base, Y, h0), n, r), p1 = add(add(base, Y, h1), n, r); ring.push([this.vert(p0, n, k / sides, 0, mat, a0), this.vert(p1, n, k / sides, 1, mat, a0)]); }
    for (let k = 0; k < sides; k++) this.quad(ring[k][0], ring[k + 1][0], ring[k + 1][1], ring[k][1]);
  }
}

export function buildRoad(tr) {
  const n = tr.nGeo, st = tr.step, S = i => tr.sample(i * st), L = tr.length;
  // --- which side is the valley (guardrail) and which the cut (gutter) ---
  const { rail, gut } = tr.sides();
  // --- lamps (sodium): three around each hairpin on the outside, then every 40 m through the last 700 m ---
  const lampAt = new Map();
  const K = tr.kit, hpG = tr.meta.hairpins.filter(h => h.i < n);
  if (K.lamps === 'sodium') for (const h of hpG) { const sg = tr.f[h.i * tr.SF + 11] > 0 ? 1 : -1; for (const o of [-17, 0, 17]) { const i = h.i + o; if (i > 2 && i < n - 2) lampAt.set(i, sg); } }
  if (K.lamps === 'led' && !K.walls) for (let i = 4, k = 0; i < n - 4; i += 18, k++) lampAt.set(i, k % 2 ? 1 : -1);
  if (K.lamps === 'sodium' && !tr.meta.poses) for (let s = L - 700, k = 0; s < L - 10; s += 40, k++) { const i = Math.round(s / st); let ok = true; for (const j of lampAt.keys()) if (Math.abs(j - i) < 10) ok = false; if (ok) lampAt.set(i, k % 2 ? 1 : -1); }
  const signAt = new Map();
  if (K.signs !== 'none') hpG.forEach((h, k) => { const dir = tr.f[h.i * tr.SF + 11] > 0 ? -1 : 1; const i1 = h.i - 36; if (i1 > 0) signAt.set(i1, [1, dir]); if (k % 3 === 0 && h.i - 60 > 0) signAt.set(h.i - 60, [2, 0]); });
  const mirrorAt = new Map((K.mirrors ? hpG : []).map(h => [h.i + 3, tr.f[h.i * tr.SF + 11] > 0 ? 1 : -1]));

  const mb = new MB(), chunks = [], lamps = [], CH = 60;
  const WP = [[0, -0.17], [0.085, -0.125], [0.085, -0.06], [0.004, 0], [0.085, 0.06], [0.085, 0.125], [0, 0.17]]; // W-beam: (toward road, up)
  for (let c0 = 0; c0 < n - 1; c0 += CH) {
    const c1 = Math.min(n - 1, c0 + CH), first = mb.i.length, v0 = mb.nv;
    // ---- ribbon cross-section, left -> right ----
    const rows = [];
    for (let i = c0; i <= c1; i++) {
      const q = S(i), hw = q.width / 2, P = (d, h) => [q.p[0] + q.r[0] * d + q.u[0] * h, q.p[1] + q.r[1] * d + q.u[1] * h, q.p[2] + q.r[2] * d + q.u[2] * h];
      const br = tr.onBridge(i * st);
      const side = (k) => { const sg = k ? 1 : -1, g = gut[k][i], dep = 0.26 * g, lip = 0.03 + 0.12 * (1 - g); const o = P(sg * (hw + 3.5), 0); o[1] = tr.hNear(o[0], o[2]) - 0.12;
        if (br) return [[P(sg * (hw + 1.3), -1.45), sg * (hw + 1.3)], [P(sg * (hw + 1.3), lip), sg * (hw + 1.3)], [P(sg * (hw + 0.60), lip), sg * (hw + 0.6)], [P(sg * (hw + 0.42), lip), sg * (hw + 0.42)], [P(sg * (hw + 0.40), -0.015), sg * (hw + 0.4)], [P(sg * (hw + 0.12), -0.015), sg * (hw + 0.12)], [P(sg * (hw + 0.10), -0.015), sg * (hw + 0.1)], [P(sg * hw, 0), sg * hw]];   // deck: fascia, kerb, no gutter
        return [[o, sg * (hw + 3.5)], [P(sg * (hw + 0.62), lip - 0.06), sg * (hw + 0.62)], [P(sg * (hw + 0.60), lip), sg * (hw + 0.6)], [P(sg * (hw + 0.42), lip), sg * (hw + 0.42)], [P(sg * (hw + 0.40), -dep - 0.015), sg * (hw + 0.4)], [P(sg * (hw + 0.12), -dep - 0.015), sg * (hw + 0.12)], [P(sg * (hw + 0.10), -0.015), sg * (hw + 0.1)], [P(sg * hw, 0), sg * hw]]; };
      const l = side(0), r = side(1).reverse();
      rows.push({ q, hw, pts: [...l, [P(0, 0), 0], ...r], i, br });
    }
    const NP = rows[0].pts.length, mats = []; for (let k = 0; k < NP - 1; k++) mats.push(k === 0 || k === NP - 2 ? MAT.TERRAIN : (k === 7 || k === 8) ? MAT.ASPHALT : MAT.CONCRETE);
    for (let k = 0; k < NP - 1; k++) {
      let pa = -1, pb = -1;
      for (const row of rows) {
        const A = row.pts[k], B = row.pts[k + 1], nn = nrm(cross([B[0][0] - A[0][0], B[0][1] - A[0][1], B[0][2] - A[0][2]], row.q.t));
        const deck = row.br && mats[k] === MAT.TERRAIN, mk = deck ? MAT.CONCRETE : mats[k];
        const s = row.i * st, g = deck ? 0 : mats[k] === MAT.TERRAIN ? 1 : mats[k] === MAT.CONCRETE ? gut[k < 7 ? 0 : 1][row.i] : 0;   // concrete carries the gutter amount (lip shading)
        const a = mb.vert(A[0], nn, s, A[1], mk, row.hw, row.q.curv, g), b = mb.vert(B[0], nn, s, B[1], mk, row.hw, row.q.curv, g);
        if (pa >= 0) mb.quad(pa, a, b, pb); pa = a; pb = b;
      }
    }
    // ---- bridge deck underside and a pier wall at mid-span ----
    { let pa = -1, pb = -1;
      for (const row of rows) { if (!row.br) { pa = pb = -1; continue; } const A = row.pts[0][0], B = row.pts[NP - 1][0], dn = [-row.q.u[0], -row.q.u[1], -row.q.u[2]], s = row.i * st;
        const a = mb.vert(A, dn, s, -row.hw - 1.3, MAT.CONCRETE, row.hw, 0, 0), b = mb.vert(B, dn, s, row.hw + 1.3, MAT.CONCRETE, row.hw, 0, 0); if (pa >= 0) mb.quad(pa, pb, b, a); pa = a; pb = b; } }
    for (const [b0, b1] of tr.meta.bridges) { const sm = (b0 + b1) / 2, i = Math.round(sm / st); if (i < c0 || i >= c1 || b1 - b0 < 30) continue;
      const q = S(i), top = add(q.p, q.u, -1.45), g = tr.hNear(q.p[0], q.p[2]) - 0.6, hgt = (top[1] - g) / 2, c = [top[0], g + hgt, top[2]];
      mb.box(c, [q.r[0] * q.width * 0.32, 0, q.r[2] * q.width * 0.32], [0, hgt, 0], [q.t[0] * 0.55, 0, q.t[2] * 0.55], MAT.CONCRETE); }
    // ---- furniture ----
    for (const k of [0, 1]) {
      const sg = k ? 1 : -1; let prev = null;
      for (let i = c0; i <= c1; i++) {
        const q = S(i), hw = q.width / 2, base = add(q.p, q.r, sg * (hw + 0.98));
        if (rail[k][i]) {
          const ring = WP.map((w, j) => { const p = add(add(base, q.r, -sg * w[0]), q.u, 0.62 + w[1]); const t = WP[Math.min(6, j + 1)], b = WP[Math.max(0, j - 1)], dy = t[1] - b[1], dx = t[0] - b[0]; const nn = nrm(add([q.r[0] * -sg * dy, q.r[1] * -sg * dy, q.r[2] * -sg * dy], q.u, -dx)); return mb.vert(p, nn, i * st, j / 6, MAT.RAIL, 0, hash(i >> 1, k, 3)); });
          if (prev) for (let j = 0; j < 6; j++) mb.quad(prev[j], ring[j], ring[j + 1], prev[j + 1]);
          prev = ring;
          if (i % 2 === 0 && i < c1) { mb.cyl(add(base, q.r, sg * 0.07), q.r, q.t, q.u, 0.057, -0.4, 0.8, MAT.POST); mb.box(add(add(base, q.r, sg * 0.01), q.u, 0.62), [q.r[0] * 0.03, q.r[1] * 0.03, q.r[2] * 0.03], [q.u[0] * 0.09, q.u[1] * 0.09, q.u[2] * 0.09], [q.t[0] * 0.06, q.t[1] * 0.06, q.t[2] * 0.06], MAT.POST); }
          if ((Math.abs(q.curv) > 1 / 80 ? i % 4 : i % 8) === 0 && i < c1) { const cpos = add(add(base, q.r, sg * 0.07), q.u, 0.93), X = [q.r[0] * 0.055, q.r[1] * 0.055, q.r[2] * 0.055], Y = [q.u[0] * 0.055, q.u[1] * 0.055, q.u[2] * 0.055]; mb.face(add(add(cpos, X, -1), Y, -1), add(add(cpos, X, 1), Y, -1), add(add(cpos, X, 1), Y, 1), add(add(cpos, X, -1), Y, 1), MAT.REFL, k ? 2 : 1); }
        } else {
          prev = null;
          if ((Math.abs(q.curv) > 1 / 80 ? i % 4 === 1 : i % 10 === 5) && i < c1) { const b2 = add(q.p, q.r, sg * (hw + 1.05)); mb.cyl(b2, q.r, q.t, q.u, 0.04, -0.2, 0.95, MAT.RAIL, 6, 1); const cpos = add(b2, q.u, 0.83), X = [q.r[0] * 0.05, q.r[1] * 0.05, q.r[2] * 0.05], Y = [q.u[0] * 0.05, q.u[1] * 0.05, q.u[2] * 0.05], cp = add(cpos, q.t, -0.045); mb.face(add(add(cp, X, -1), Y, -1), add(add(cp, X, 1), Y, -1), add(add(cp, X, 1), Y, 1), add(add(cp, X, -1), Y, 1), MAT.REFL, k ? 2 : 1); }
        }
      }
    }
    for (let i = c0; i < c1; i++) {
      const q = S(i), hw = q.width / 2, cv = q.curv, s = i * st;
      const board = (d, hc, w, h, type, dir, postTop) => { const b = add(q.p, q.r, d); mb.cyl(b, q.r, q.t, q.u, 0.035, -0.3, postTop, MAT.POST); const c = add(add(b, [0, 1, 0], hc), q.t, -0.045), X = [q.r[0] * w / 2, 0, q.r[2] * w / 2], Y = [0, h / 2, 0]; const xn = nrm(X); X[0] = xn[0] * w / 2; X[2] = xn[2] * w / 2; mb.face(add(add(c, X, -1), Y, -1), add(add(c, X, 1), Y, -1), add(add(c, X, 1), Y, 1), add(add(c, X, -1), Y, 1), MAT.SIGN, type, dir); };
      if (Math.abs(cv) > 1 / 34 && i % 4 === 0) { const sg = cv > 0 ? 1 : -1; board(sg * (hw + 1.95), 1.2, 0.45, 0.6, 0, cv > 0 ? -1 : 1, 1.45); }
      if (signAt.has(i)) { const [type, dir] = signAt.get(i); board(-(hw + 1.75), 2.15, 0.78, 0.78, type, dir, 2.5); }
      if (mirrorAt.has(i)) { const sg = mirrorAt.get(i), b = add(q.p, q.r, sg * (hw + 2.5)); mb.cyl(b, q.r, q.t, q.u, 0.045, -0.3, 2.75, MAT.ORANGE);
        const nn = nrm(add([q.r[0] * -sg, 0, q.r[2] * -sg], q.t, -0.55)), X = nrm(cross([0, 1, 0], nn)), c = add(add(b, [0, 1, 0], 2.45), nn, 0.08), R = 0.42; mb.face(add(add(c, X, -R), [0, 1, 0], -R), add(add(c, X, R), [0, 1, 0], -R), add(add(c, X, R), [0, 1, 0], R), add(add(c, X, -R), [0, 1, 0], R), MAT.MIRROR); }
      if (lampAt.has(i)) { const sg = lampAt.get(i), b = add(q.p, q.r, sg * (hw + 1.55)), up = [0, 1, 0], inw = nrm([q.r[0] * -sg, 0, q.r[2] * -sg]), al = nrm([q.t[0], 0, q.t[2]]);
        mb.cyl(b, inw, al, up, 0.085, -0.3, 7.6, MAT.POLE, 8); const armC = add(add(b, up, 7.62), inw, 0.95); mb.box(armC, [inw[0] * 0.95, 0.06, inw[2] * 0.95], [0, 0.045, 0], [al[0] * 0.045, 0, al[2] * 0.045], MAT.POLE);
        const hd = add(add(b, up, 7.66), inw, 2.05); mb.box(hd, [inw[0] * 0.34, 0.02, inw[2] * 0.34], [0, 0.07, 0], [al[0] * 0.14, 0, al[2] * 0.14], MAT.POLE);
        const e = add(hd, up, -0.075), X = [inw[0] * 0.3, 0, inw[2] * 0.3], Z = [al[0] * 0.11, 0, al[2] * 0.11]; mb.face(add(add(e, X, -1), Z, 1), add(add(e, X, -1), Z, -1), add(add(e, X, 1), Z, -1), add(add(e, X, 1), Z, 1), MAT.LAMP);
        lamps.push({ p: add(hd, up, -0.12), s }); }
    }
    let lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (let v = v0; v < mb.nv; v++) for (let a = 0; a < 3; a++) { const x = mb.v[v * 12 + a]; if (x < lo[a]) lo[a] = x; if (x > hi[a]) hi[a] = x; }
    const c = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2];
    chunks.push({ first, count: mb.i.length - first, c, r: Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / 2 });
  }
  envMesh(tr, mb, chunks);
  if (K.walls) cityMesh(tr, mb, chunks, lamps, { MAT, earcut, nrm, cross, add });
  return { verts: new Float32Array(mb.v), idx: new Uint32Array(mb.i), chunks, lamps, rail, railLen: [0, 1].map(k => rail[k].reduce((a, b) => a + b, 0) * st) };
}

// ear clipping for simple polygons [[x,z],...]; returns index triples
export function earcut(P) {
  const n = P.length; let A = 0; for (let i = 0; i < n; i++) { const p = P[i], q = P[(i + 1) % n]; A += p[0] * q[1] - q[0] * p[1]; }
  const V = [...Array(n).keys()]; if (A < 0) V.reverse();
  const cr = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const inTri = (p, a, b, c) => cr(a, b, p) >= 0 && cr(b, c, p) >= 0 && cr(c, a, p) >= 0;
  const out = []; let guard = 0;
  while (V.length > 3 && guard++ < n * n) {
    let cut = false;
    for (let k = 0; k < V.length; k++) { const i0 = V[(k + V.length - 1) % V.length], i1 = V[k], i2 = V[(k + 1) % V.length], a = P[i0], b = P[i1], c = P[i2];
      if (cr(a, b, c) <= 1e-9) continue; let ok = true; for (const j of V) if (j !== i0 && j !== i1 && j !== i2 && inTri(P[j], a, b, c)) { ok = false; break; }
      if (!ok) continue; out.push(i0, i1, i2); V.splice(k, 1); cut = true; break; }
    if (!cut) { V.splice(0, 1); }   // degenerate leftover: drop a vertex rather than loop
  }
  if (V.length === 3) out.push(V[0], V[1], V[2]);
  return out;
}
// Lake Haruna surface, the Ikaho buildings and the start lay-by (env.json). Appended to the road mesh as extra chunks.
function envMesh(tr, mb, chunks) {
  const E = tr.env; if (!E) return;
  const close = (first, v0) => { let lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (let v = v0; v < mb.nv; v++) for (let a = 0; a < 3; a++) { const x = mb.v[v * 12 + a]; if (x < lo[a]) lo[a] = x; if (x > hi[a]) hi[a] = x; }
    if (mb.i.length > first) chunks.push({ first, count: mb.i.length - first, c: [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2], r: Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / 2, env: true }); };
  for (const w of [...(E.lake ? [E.lake] : []), ...(E.waters || [])]) { const first = mb.i.length, v0 = mb.nv, r = w.ring, y = w.y ?? (() => { const g = r.map(p => tr.height(p[0], p[1])).sort((a, b) => a - b); return g[g.length >> 1] + 0.35; })();   // city pools: just above the flat ground
    for (const p of r) mb.vert([p[0], y, p[1]], [0, 1, 0], p[0], p[1], MAT.WATER);
    const t = earcut(r); for (let k = 0; k < t.length; k += 3) mb.i.push(v0 + t[k], v0 + t[k + 2], v0 + t[k + 1]);
    close(first, v0); if (w === E.lake) E.lakeTris = t.length / 3; }
  // buildings: walls carry (seed, 0, levels), roofs (seed, 1, levels); uv = metres along the wall / above the base
  let first = mb.i.length, v0 = mb.nv, cnt = 0;
  // city towers get stepped crowns: an inset block (and a second, smaller one on the tallest) on the roof, lit at its own top
  const Q = [...E.town];
  for (let qi = 0; qi < Q.length; qi++) { const b = Q[qi];
    const r = b.ring, gy = r.map(p => tr.height(p[0], p[1])), base = b.base ?? Math.min(...gy) - 1.2, top = b.topAbs ?? Math.max(...gy) + b.lv * 3.1 + 0.4, seed = (b.id % 9973) / 9973, tn = 2 * (b.tone || 0);
    if ((b.tone || 0) >= 1 && (b.tier || 0) < 2 && top - Math.min(...gy) > (b.tier ? 130 : 60) && b.kind !== 'part-crown') {
      const cx = r.reduce((a, p) => a + p[0], 0) / r.length, cz = r.reduce((a, p) => a + p[1], 0) / r.length, k = b.tier ? 0.62 : 0.78, ph = (b.tier ? 5 : 6) + 7 * ((seed * 7.7) % 1), g0 = Math.min(...gy);
      Q.push({ id: b.id + 7 * ((b.tier || 0) + 1), kind: b.kind, tone: b.tone, tier: (b.tier || 0) + 1, ring: r.map(p => [cx + (p[0] - cx) * k, cz + (p[1] - cz) * k]), base: top - 0.3, topAbs: top + ph, lv: (top + ph - g0 - 0.4) / 3.1, g0 }); }
    let A = 0; for (let i = 0; i < r.length; i++) { const p = r[i], q = r[(i + 1) % r.length]; A += p[0] * q[1] - q[0] * p[1]; }
    const out = A > 0 ? 1 : -1; let u = 0;
    for (let i = 0; i < r.length; i++) { const p = r[i], q = r[(i + 1) % r.length], ex = q[0] - p[0], ez = q[1] - p[1], L = Math.hypot(ex, ez); if (L < 0.05) continue;
      const nn = [ez / L * out, 0, -ex / L * out], g0 = b.g0 ?? Math.min(...gy);
      const a = mb.vert([p[0], base, p[1]], nn, u, base - g0, MAT.BUILD, seed, tn, b.lv), b2 = mb.vert([q[0], base, q[1]], nn, u + L, base - g0, MAT.BUILD, seed, tn, b.lv), c = mb.vert([q[0], top, q[1]], nn, u + L, top - g0, MAT.BUILD, seed, tn, b.lv), d = mb.vert([p[0], top, p[1]], nn, u, top - g0, MAT.BUILD, seed, tn, b.lv);
      mb.quad(a, b2, c, d); u += L; }
    const rv = mb.nv; for (const p of r) mb.vert([p[0], top, p[1]], [0, 1, 0], p[0], p[1], MAT.BUILD, seed, 1 + tn, b.lv);
    const t = earcut(r); for (let k = 0; k < t.length; k += 3) mb.i.push(rv + t[k], rv + t[k + 2], rv + t[k + 1]);
    if (++cnt % 12 === 0) { close(first, v0); first = mb.i.length; v0 = mb.nv; }
  }
  close(first, v0);
  // sphere (cut at ymin): uv = (longitude 0..1, latitude 0..1 from the bottom), aux = (r, style)
  const sphere = (cx, cy, cz, r, ymin, mat, style, LON = 96, LAT = 48) => { const first = mb.i.length, v0 = mb.nv, a0 = Math.asin(Math.max(-1, Math.min(1, (ymin - cy) / r)));
    for (let j = 0; j <= LAT; j++) { const a = a0 + (Math.PI / 2 - a0) * j / LAT, ca = Math.cos(a), sa = Math.sin(a);
      for (let k = 0; k <= LON; k++) { const b = k / LON * Math.PI * 2, n = [ca * Math.cos(b), sa, ca * Math.sin(b)]; mb.vert([cx + r * n[0], cy + r * n[1], cz + r * n[2]], n, k / LON, (a + Math.PI / 2) / Math.PI, mat, r, style, 0); } }
    for (let j = 0; j < LAT; j++) for (let k = 0; k < LON; k++) { const a = v0 + j * (LON + 1) + k, b = a + 1, c = a + LON + 1, e = c + 1; mb.i.push(a, c, b, b, c, e); }
    close(first, v0); };
  const ground = (x, z, r) => Math.min(...[0, 1, 2, 3, 4, 5, 6, 7].map(k => tr.height(x + r * Math.cos(k * Math.PI / 4), z + r * Math.sin(k * Math.PI / 4))), tr.height(x, z));
  // tube between two points (6 sides), aux.x = style
  const tube = (p, q, r, mat, style = 0, sides = 6) => { const d = [q[0] - p[0], q[1] - p[1], q[2] - p[2]], L = Math.hypot(...d); if (L < 1e-3) return; const Y = d.map(v => v / L), h = Math.abs(Y[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], X = nrm(cross(Y, h)), Z = cross(Y, X); mb.cyl(p, X, Z, Y, r, 0, L, mat, sides, style); };
  // landmark domes: top `top` m above the ground, cut 1 m below the lowest ground point (LED skin, style 0)
  for (const d of E.domes || []) { const g0 = ground(d.x, d.z, d.r); sphere(d.x, g0 + d.top - d.r, d.z, d.r, g0 - 1, MAT.DOME, 0); }
  // balloon sign on a pole (striped lamp skin, style 1)
  for (const b of E.balloons || []) { const g0 = ground(b.x, b.z, 2), cy = g0 + b.top - b.r, first = mb.i.length, v0 = mb.nv;
    tube([b.x, g0 - 1, b.z], [b.x, cy - b.r * 0.6, b.z], 1.4, MAT.POST); close(first, v0); sphere(b.x, cy, b.z, b.r, cy - b.r - 1, MAT.DOME, 1, 48, 24); }
  // lattice tower: footprint lofted to a point with a curved taper, two decks, mast; uv = metres round / up
  for (const T of E.towers || []) { const first = mb.i.length, v0 = mb.nv, r = T.ring, c = [r.reduce((a, p) => a + p[0], 0) / r.length, r.reduce((a, p) => a + p[1], 0) / r.length], g0 = Math.min(...r.map(p => tr.height(p[0], p[1]))) - 0.5;
    const K = 16, prof = t => 0.035 + 0.965 * Math.pow(1 - t, 2.4), body = T.h * 0.86;
    const lvl = k => { const t = k / K; return r.map(p => [c[0] + (p[0] - c[0]) * prof(t), g0 + t * body, c[1] + (p[1] - c[1]) * prof(t)]); };
    let prev = lvl(0);
    for (let k = 1; k <= K; k++) { const cur = lvl(k); let u = 0;
      for (let i = 0; i < r.length; i++) { const j = (i + 1) % r.length, a = prev[i], b = prev[j], cc = cur[j], d = cur[i], L = Math.hypot(b[0] - a[0], b[2] - a[2]), n = nrm(cross([b[0] - a[0], b[1] - a[1], b[2] - a[2]], [d[0] - a[0], d[1] - a[1], d[2] - a[2]]));
        mb.quad(mb.vert(a, n, u, a[1] - g0, MAT.LATTICE, 0, 0, 0), mb.vert(b, n, u + L, b[1] - g0, MAT.LATTICE, 0, 0, 0), mb.vert(cc, n, u + L, cc[1] - g0, MAT.LATTICE, 0, 0, 0), mb.vert(d, n, u, d[1] - g0, MAT.LATTICE, 0, 0, 0)); u += L; }
      prev = cur; }
    for (const t of [0.13, 0.36]) { const s = prof(t) * 1.12, y = g0 + t * body; const fl = r.map(p => [c[0] + (p[0] - c[0]) * s, c[1] + (p[1] - c[1]) * s]), vv = mb.nv;
      for (const p of fl) mb.vert([p[0], y, p[1]], [0, 1, 0], p[0], p[1], MAT.LATTICE, 1, 0, 0); for (const p of fl) mb.vert([p[0], y - 2.5, p[1]], [0, -1, 0], p[0], p[1], MAT.LATTICE, 1, 0, 0);
      const tt = earcut(fl); for (let k = 0; k < tt.length; k += 3) { mb.i.push(vv + tt[k], vv + tt[k + 2], vv + tt[k + 1]); mb.i.push(fl.length + vv + tt[k], fl.length + vv + tt[k + 1], fl.length + vv + tt[k + 2]); } }
    tube([c[0], g0 + body - 2, c[1]], [c[0], g0 + T.h, c[1]], 0.6, MAT.POST);
    close(first, v0); }
  // observation wheel: LED rim (two rings), spokes, cabins, legs; plane spanned by ax (horizontal) and up
  for (const w of E.wheels || []) { const first = mb.i.length, v0 = mb.nv, A = [w.ax[0], 0, w.ax[1]], N = [-w.ax[1], 0, w.ax[0]], g0 = ground(w.x, w.z, 30), H = [w.x, g0 + w.hub, w.z], R = w.d / 2, K = 84;
    const at = (ang, rr, off) => [H[0] + A[0] * Math.cos(ang) * rr + N[0] * off, H[1] + Math.sin(ang) * rr, H[2] + A[2] * Math.cos(ang) * rr + N[2] * off];
    for (const off of [-3, 3]) for (let k = 0; k < K; k++) tube(at(k / K * 2 * Math.PI, R, off), at((k + 1) / K * 2 * Math.PI, R, off), 0.7, MAT.NEON, 1);
    for (let k = 0; k < w.cabins; k++) { const a = k / w.cabins * 2 * Math.PI; for (const off of [-3, 3]) tube(at(a, 3, off * 0.6), at(a, R, off), 0.22, MAT.POST); tube(at(a, R + 1, -3.5), at(a, R + 1, 3.5), 4.2, MAT.NEON, 2, 8); }
    tube(at(0, 0, -7), at(0, 0, 7), 3.2, MAT.POST, 0, 10);
    for (const sa of [-1, 1]) for (const sn of [-1, 1]) tube([H[0] + N[0] * sn * 5, H[1], H[2] + N[2] * sn * 5], [H[0] + A[0] * sa * 34 + N[0] * sn * 22, g0 - 1, H[2] + A[2] * sa * 34 + N[2] * sn * 22], 1.6, MAT.POST, 0, 8);
    close(first, v0); }
  // fountain jets: crossed quads, uv = (across, up), aux = (phase, height)
  if (E.jets && E.jets.length) { let first = mb.i.length, v0 = mb.nv, cnt = 0; const JH = 46, JW = 1.3;
    for (const [x, z, ph] of E.jets) { const y = tr.height(x, z) - 0.4;
      for (const [dx, dz] of [[1, 0], [0, 1]]) { const n = [dz, 0, -dx], a = mb.vert([x - dx * JW, y, z - dz * JW], n, 0, 0, MAT.JET, ph, JH, 0), b = mb.vert([x + dx * JW, y, z + dz * JW], n, 1, 0, MAT.JET, ph, JH, 0), c = mb.vert([x + dx * JW, y + JH, z + dz * JW], n, 1, 1, MAT.JET, ph, JH, 0), d = mb.vert([x - dx * JW, y + JH, z - dz * JW], n, 0, 1, MAT.JET, ph, JH, 0); mb.quad(a, b, c, d); }
      if (++cnt % 40 === 0) { close(first, v0); first = mb.i.length; v0 = mb.nv; } }
    close(first, v0); }
  // lay-by: flat asphalt beyond the gutter lip, a low kerb on its outer edge
  const lb = E.layby; if (lb) { const first = mb.i.length, v0 = mb.nv, sg = lb.side; let prev = null;
    for (let s = lb.s0; s <= lb.s1; s += 2) { const q = tr.sample(s), hw = q.width / 2, ta = Math.min(1, (s - lb.s0) / 10, (lb.s1 - s) / 10), w = lb.w * (0.35 + 0.65 * ta);
      const P = (d, h) => { const p = tr.at(s, sg * d, h); return p; }, up = q.u;
      const ds = [hw + lb.from, hw + lb.from + w, hw + lb.from + w + 0.25], row = [mb.vert(P(ds[0], 0.04), up, s, sg * ds[0], MAT.ASPHALT, 40, 0, 0), mb.vert(P(ds[1], 0.04), up, s, sg * ds[1], MAT.ASPHALT, 40, 0, 0), mb.vert(P(ds[1], 0.16), up, s, sg * ds[1], MAT.CONCRETE, 0, 0, 0), mb.vert(P(ds[2], 0.16), up, s, sg * ds[2], MAT.CONCRETE, 0, 0, 0), mb.vert(P(ds[2] + 0.6, -0.5), up, s, sg * (ds[2] + 0.6), MAT.TERRAIN, 0, 0, 1)];
      if (prev) for (let k = 0; k < 4; k++) if (k !== 1) { if (sg > 0) mb.quad(prev[k], row[k], row[k + 1], prev[k + 1]); else mb.quad(prev[k], prev[k + 1], row[k + 1], row[k]); }
      prev = row; }
    close(first, v0); }
}

// ---- terrain: LOD height layers (vertex-centred), normals, chunk bounds ----
export function buildTerrain(tr) {
  if (tr.N.sparse) return buildTerrainAtlas(tr);
  const { nx, nz, cell, chunk, x0, z0 } = tr.N, h = tr.h, LOD = 4, CC = chunk / cell;
  const layers = new Float32Array(nx * nz * LOD); layers.set(h, 0);
  for (let k = 1; k < LOD; k++) {
    const s = 1 << k, w = (nx - 1) / s + 1, hh = (nz - 1) / s + 1, o = nx * nz * k;
    for (let j = 0; j < hh; j++) for (let i = 0; i < w; i++) {
      const ci = i * s, cj = j * s; let v = h[cj * nx + ci];
      if (tr.d8[cj * nx + ci] < 200) { // near the road: conservative (min) so coarse terrain cannot rise through it
        for (let b = Math.max(0, cj - s + 1); b <= Math.min(nz - 1, cj + s - 1); b++) for (let a = Math.max(0, ci - s + 1); a <= Math.min(nx - 1, ci + s - 1); a++) { const t = h[b * nx + a]; if (t < v) v = t; }
        v -= 0.25 * s;
      }
      layers[o + j * nx + i] = v;
    }
  }
  const nrmTex = new Uint8Array(nx * nz * 4);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const a = h[j * nx + Math.max(0, i - 1)], b = h[j * nx + Math.min(nx - 1, i + 1)], c = h[Math.max(0, j - 1) * nx + i], d = h[Math.min(nz - 1, j + 1) * nx + i];
    const n = nrm([(a - b) / (2 * cell), 1, (c - d) / (2 * cell)]), k = (j * nx + i) * 4;
    nrmTex[k] = n[0] * 127.5 + 127.5; nrmTex[k + 1] = n[1] * 127.5 + 127.5; nrmTex[k + 2] = n[2] * 127.5 + 127.5; nrmTex[k + 3] = tr.d8[j * nx + i];
  }
  const chunks = [];
  for (let cj = 0; cj < (nz - 1) / CC; cj++) for (let ci = 0; ci < (nx - 1) / CC; ci++) {
    let lo = 1e9, hi = -1e9; for (let j = cj * CC; j <= cj * CC + CC; j++) for (let i = ci * CC; i <= ci * CC + CC; i++) { const v = h[j * nx + i]; if (v < lo) lo = v; if (v > hi) hi = v; }
    chunks.push({ ox: ci * CC, oz: cj * CC, c: [x0 + (ci + 0.5) * chunk, (lo + hi) / 2, z0 + (cj + 0.5) * chunk], r: Math.hypot(chunk * 0.71, (hi - lo) / 2 + 12) });
  }
  return { layers, nrmTex, chunks, tw: nx, th: nz, ...patchMesh(CC, LOD), LOD };
}
// shared patch mesh: (CC+1)^2 grid + skirt ring; index buffers per LOD step
function patchMesh(CC, LOD) {
  const V = CC + 1, pv = []; for (let j = 0; j < V; j++) for (let i = 0; i < V; i++) pv.push(i, j, 0);
  const ring = []; for (let i = 0; i < V; i++) ring.push([i, 0]); for (let j = 1; j < V; j++) ring.push([CC, j]); for (let i = CC - 1; i >= 0; i--) ring.push([i, CC]); for (let j = CC - 1; j > 0; j--) ring.push([0, j]);
  const sk0 = pv.length / 3; for (const [i, j] of ring) pv.push(i, j, 1);
  const idx = [], lods = [];
  for (let k = 0; k < LOD; k++) {
    const s = 1 << k, first = idx.length;
    for (let j = 0; j < CC; j += s) for (let i = 0; i < CC; i += s) { const a = j * V + i, b = a + s, c = a + s * V, d = c + s; idx.push(a, c, b, b, c, d); }
    for (let r = 0; r < ring.length; r += s) { const r2 = (r + s) % ring.length, a = ring[r][1] * V + ring[r][0], b = ring[r2][1] * V + ring[r2][0]; idx.push(a, b, sk0 + r, b, sk0 + r2, sk0 + r); }
    lods.push({ first, count: idx.length - first });
  }
  return { patchV: new Float32Array(pv), patchI: new Uint16Array(idx), lods };
}
// Long courses: only the chunks near the road exist. Each gets a 48-texel slot in an atlas (48 = 41 rounded up to
// a multiple of 8, so every LOD level lands on whole texels). Instance .w = 1 + ax + az * 4096 (atlas origin).
function buildTerrainAtlas(tr) {
  const { nx, nz, cell, chunk, x0, z0 } = tr.N, h = tr.h, LOD = 4, CC = chunk / cell, ch = tr.N.sparse.chunks, nC = ch.length / 2, PITCH = 48, SR = Math.ceil(Math.sqrt(nC)), AW = SR * PITCH;
  const layers = new Float32Array(AW * AW * LOD), nrmTex = new Uint8Array(AW * AW * 4), chunks = [];
  for (let q = 0; q < nC; q++) {
    const ci = ch[2 * q], cj = ch[2 * q + 1], ax = (q % SR) * PITCH, az = Math.floor(q / SR) * PITCH; let lo = 1e9, hi = -1e9;
    for (let k = 0; k < LOD; k++) {
      const s = 1 << k, o = AW * AW * k;
      for (let j = 0; j <= CC; j += s) for (let i = 0; i <= CC; i += s) {
        const gi = ci * CC + i, gj = cj * CC + j; let v = h[gj * nx + gi];
        if (k === 0) { if (v < lo) lo = v; if (v > hi) hi = v; }
        else if (tr.d8[gj * nx + gi] < 200) { for (let b = Math.max(0, gj - s + 1); b <= Math.min(nz - 1, gj + s - 1); b++) for (let a = Math.max(0, gi - s + 1); a <= Math.min(nx - 1, gi + s - 1); a++) { const t = h[b * nx + a]; if (t < v) v = t; } v -= 0.25 * s; }
        layers[o + ((az + j) / s) * AW + (ax + i) / s] = v;
      }
    }
    for (let j = 0; j <= CC; j++) for (let i = 0; i <= CC; i++) {
      const gi = ci * CC + i, gj = cj * CC + j, a = h[gj * nx + Math.max(0, gi - 1)], b = h[gj * nx + Math.min(nx - 1, gi + 1)], c = h[Math.max(0, gj - 1) * nx + gi], d = h[Math.min(nz - 1, gj + 1) * nx + gi];
      const n = nrm([(a - b) / (2 * cell), 1, (c - d) / (2 * cell)]), k = ((az + j) * AW + ax + i) * 4;
      nrmTex[k] = n[0] * 127.5 + 127.5; nrmTex[k + 1] = n[1] * 127.5 + 127.5; nrmTex[k + 2] = n[2] * 127.5 + 127.5; nrmTex[k + 3] = tr.d8[gj * nx + gi];
    }
    chunks.push({ ox: ci * CC, oz: cj * CC, w: 1 + ax + az * 4096, c: [x0 + (ci + 0.5) * chunk, (lo + hi) / 2, z0 + (cj + 0.5) * chunk], r: Math.hypot(chunk * 0.71, (hi - lo) / 2 + 12) });
  }
  return { layers, nrmTex, chunks, tw: AW, th: AW, ...patchMesh(CC, LOD), LOD };
}

export function buildFar(tr) {
  const F = tr.F, N = tr.N, n = F.n, v = new Float32Array(n * n * 6), X1 = N.x0 + (N.nx - 1) * N.cell, Z1 = N.z0 + (N.nz - 1) * N.cell;
  const H = (i, j) => tr.fh[Math.min(n - 1, Math.max(0, j)) * n + Math.min(n - 1, Math.max(0, i))];
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = F.x0 + i * F.cell, z = F.z0 + j * F.cell, inside = x > N.x0 + 1 && x < X1 - 1 && z > N.z0 + 1 && z < Z1 - 1 && (!N.sparse || tr.hasNear(x, z));
    const nn = nrm([(H(i - 1, j) - H(i + 1, j)) / (2 * F.cell), 1, (H(i, j - 1) - H(i, j + 1)) / (2 * F.cell)]);
    v.set([x, H(i, j) - (inside ? 150 : 0), z, nn[0], nn[1], nn[2]], (j * n + i) * 6);
  }
  const idx = new Uint32Array((n - 1) * (n - 1) * 6); let k = 0;
  for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) { const a = j * n + i; idx.set([a, a + n, a + 1, a + 1, a + n, a + n + 1], k); k += 6; }
  return { verts: v, idx };
}

// ---- trees ----
export const SPECIES = [
  { H: 23, trunkR: 0.34, crown0: 0.36, R: 2.9, tiers: 18, branches: 7, pow: 0.75, droop: 0.55, lift: 0.5, wide: 0.42, hang: 0.5 },   // sugi (Japanese cedar): tall, narrow
  { H: 17.5, trunkR: 0.3, crown0: 0.2, R: 3.7, tiers: 14, branches: 7, pow: 0.95, droop: 0.25, lift: 0.3, wide: 0.45, hang: 0.38 },   // broader conifer (hinoki / fir)
];
// Branch-card conifer: trunk + whorls of textured fronds (one drooping blade + one hanging blade per branch).
// Vertex: pos3, nrm3 (length = ambient occlusion), uv2 (uv.x < -0.5 marks trunk).
export function buildTree(sp, seed) {
  const v = [], idx = []; let nv = 0; const V = (p, n, ao, u, w) => { v.push(p[0], p[1], p[2], n[0] * ao, n[1] * ao, n[2] * ao, u < 0 ? u : u * 0.5, w); return nv++; };
  const SD = 6, rings = [[0, sp.trunkR * 1.3], [sp.H * 0.06, sp.trunkR], [sp.H * (sp.crown0 + 0.25), sp.trunkR * 0.6], [sp.H * 0.95, 0.04]];
  let prev = null;
  for (const [y, r] of rings) { const ring = []; for (let k = 0; k <= SD; k++) { const a = k / SD * 6.2832; ring.push(V([Math.cos(a) * r, y, Math.sin(a) * r], nrm([Math.cos(a), 0.1, Math.sin(a)]), 1, -1, y)); } if (prev) for (let k = 0; k < SD; k++) idx.push(prev[k], ring[k], prev[k + 1], prev[k + 1], ring[k], ring[k + 1]); prev = ring; }
  const N = sp.tiers, y0 = sp.H * sp.crown0, th = (sp.H * 0.97 - y0) / N;
  for (let t = 0; t < N; t++) {
    const f = t / (N - 1), nb = sp.branches - (f > 0.8 ? 1 : 0), ph = hash(t, seed, 2) * 6.28;
    for (let b = 0; b < nb; b++) {
      const h1 = hash(t, b, seed), h2 = hash(t, b, seed + 9), h3 = hash(t, b, seed + 19);
      const a = ph + (b + (h1 - 0.5) * 0.7) / nb * 6.2832, len = sp.R * (0.16 + 0.84 * Math.pow(1 - f, sp.pow)) * (0.7 + 0.55 * h2), y = y0 + (t + h3) * th;
      const droop = sp.droop * (1 - 0.6 * f) * (0.7 + 0.6 * h1), ca = Math.cos(a), sa = Math.sin(a), Wd = [-sa, 0, ca];
      const dir = p => [ca * Math.cos(p), Math.sin(p), sa * Math.cos(p)];
      const d1 = dir(-droop), d2 = dir(-droop + sp.lift), O = [ca * 0.1, y, sa * 0.1], M1 = add(O, d1, len * 0.55), T1 = add(M1, d2, len * 0.5);
      const hw = len * sp.wide, ao0 = 0.3 + 0.25 * f, ao1 = 0.6 + 0.4 * f, nn = nrm([ca * 0.55, 0.85, sa * 0.55]);
      const r0 = [V(add(O, Wd, -hw * 0.5), nn, ao0, 0, 0), V(add(O, Wd, hw * 0.5), nn, ao0, 1, 0)], r1 = [V(add(M1, Wd, -hw), nn, ao1 * 0.85, 0, 0.55), V(add(M1, Wd, hw), nn, ao1 * 0.85, 1, 0.55)], r2 = [V(add(T1, Wd, -hw * 0.8), nn, ao1, 0, 1), V(add(T1, Wd, hw * 0.8), nn, ao1, 1, 1)];
      idx.push(r0[0], r1[0], r0[1], r0[1], r1[0], r1[1], r1[0], r2[0], r1[1], r1[1], r2[0], r2[1]);
      // hanging blade in the vertical plane of the branch
      const dn = [0, -1, 0], hv = len * sp.hang, n2 = nrm([Wd[0] * 0.5 + ca * 0.5, 0.5, Wd[2] * 0.5 + sa * 0.5]), E = add(O, d1, len * 1.0);
      const q = [V(add(O, dn, -hv * 0.25), n2, ao0, 0, 0), V(add(O, dn, hv * 0.75), n2, ao0 * 0.8, 1, 0), V(add(E, dn, -hv * 0.25), n2, ao1, 0, 1), V(add(E, dn, hv * 0.75), n2, ao1 * 0.8, 1, 1)];
      idx.push(q[0], q[2], q[1], q[1], q[2], q[3]);
    }
  }
  // leader tuft
  for (let k = 0; k < 3; k++) { const a = k / 3 * 3.1416 + seed, X = [Math.cos(a), 0, Math.sin(a)], w = sp.R * 0.22, yb = sp.H * 0.86, n = nrm([X[2], 0.8, -X[0]]); const q = [V([-X[0] * w, yb, -X[2] * w], n, 0.9, 0, 0.35), V([X[0] * w, yb, X[2] * w], n, 0.9, 1, 0.35), V([-X[0] * w * 0.6, sp.H * 1.02, -X[2] * w * 0.6], n, 1, 0, 1), V([X[0] * w * 0.6, sp.H * 1.02, X[2] * w * 0.6], n, 1, 1, 1)]; idx.push(q[0], q[2], q[1], q[1], q[2], q[3]); }
  return { v: new Float32Array(v), idx: new Uint16Array(idx), halfW: sp.R * 1.2, H: sp.H * 1.04 };
}
// undergrowth clump (ferns / roadside grass): a fan of frond cards from the base. Unit size, scaled per instance.
export function buildBush(seed) {
  const v = [], idx = []; let nv = 0; const V = (p, n, ao, u, w) => { v.push(p[0], p[1], p[2], n[0] * ao, n[1] * ao, n[2] * ao, 0.5 + u * 0.5, w); return nv++; };
  const K = 4;
  for (let k = 0; k < K; k++) {
    const a = (k + hash(k, seed, 1) * 0.5) / K * 3.1416, X = [Math.cos(a) * 0.62, 0, Math.sin(a) * 0.62], lean = [(hash(k, seed, 2) - 0.5) * 0.3, 1, (hash(k, seed, 3) - 0.5) * 0.3], n = nrm([-X[2] * 0.5, 0.9, X[0] * 0.5]);
    const q = [V([-X[0], 0, -X[2]], n, 0.4, 0, 0), V([X[0], 0, X[2]], n, 0.4, 1, 0), V([-X[0] + lean[0], 1, -X[2] + lean[2]], n, 1, 0, 1), V([X[0] + lean[0], 1, X[2] + lean[2]], n, 1, 1, 1)];
    idx.push(q[0], q[2], q[1], q[1], q[2], q[3]);
  }
  return { v: new Float32Array(v), idx: new Uint16Array(idx), halfW: 1, H: 1 };
}
// frond texture: stem, side twigs and needle sprays. rgb = shade, a = coverage. v runs trunk -> tip.
export function branchTex(S = 256) {
  const W = 2 * S, A = new Float32Array(W * S), Sh = new Float32Array(W * S);
  const line = (x0, y0, x1, y1, w, val) => { // x in [0,2): [0,1) frond, [1,2) grass
    const xa = Math.max(0, Math.floor((Math.min(x0, x1) - w) * S) - 1), xb = Math.min(W - 1, Math.ceil((Math.max(x0, x1) + w) * S) + 1), ya = Math.max(0, Math.floor((Math.min(y0, y1) - w) * S) - 1), yb = Math.min(S - 1, Math.ceil((Math.max(y0, y1) + w) * S) + 1);
    const ex = x1 - x0, ey = y1 - y0, el = ex * ex + ey * ey || 1e-9;
    for (let y = ya; y <= yb; y++) for (let x = xa; x <= xb; x++) { const px = (x + 0.5) / S - x0, py = (y + 0.5) / S - y0, u = Math.min(1, Math.max(0, (px * ex + py * ey) / el)), d = Math.hypot(px - ex * u, py - ey * u), c = Math.min(1, Math.max(0, (w - d) * S + 0.5)); const k = y * W + x; if (c > A[k]) { A[k] = c; Sh[k] = val; } }
  };
  line(0.5, 0, 0.5, 0.97, 0.011, 0.35);
  const NS = 30;
  for (let k = 0; k < NS; k++) {
    const h = hash(k, 5, 77), h2 = hash(k, 6, 77), vv = 0.03 + 0.9 * (k + h * 0.6) / NS, side = k % 2 ? 1 : -1, ang = (30 + 26 * h2) * Math.PI / 180, taper = Math.sin(Math.min(1, vv * 1.6 + 0.25) * Math.PI * 0.5) * (1 - 0.55 * vv * vv);
    const len = 0.44 * taper * (0.75 + 0.4 * h), dx = side * Math.sin(ang), dy = Math.cos(ang), ex = 0.5 + dx * len, ey = Math.min(0.985, vv + dy * len);
    line(0.5, vv, ex, ey, 0.007, 0.4);
    const n = Math.max(3, Math.round(len / 0.016));
    for (let j = 0; j <= n; j++) {
      const t = j / n, px = 0.5 + (ex - 0.5) * t, py = vv + (ey - vv) * t;
      for (const s2 of [-1, 1]) { const hh = hash(k, j, s2 + 3), na = Math.atan2(dx, dy) + s2 * (0.55 + 0.5 * hh), nl = (0.04 + 0.04 * hh) * (1 - 0.4 * t); line(px, py, Math.min(0.97, Math.max(0.03, px + Math.sin(na) * nl)), Math.min(0.99, py + Math.cos(na) * nl), 0.0065, 0.6 + 0.4 * hash(k, j, 9 + s2)); }
    }
  }
  // grass tuft: curved blades fanning from the base
  for (let b = 0; b < 64; b++) {
    const h = hash(b, 1, 55), h2 = hash(b, 2, 55), h3 = hash(b, 3, 55), x0 = 1.5 + (h - 0.5) * 0.22, lean = (h - 0.5) * 1.5 + (h2 - 0.5) * 0.5, L = 0.4 + 0.56 * h3, w0 = 0.011 + 0.006 * h2;
    let px = x0, py = 0;
    for (let k = 0; k < 7; k++) { const t = (k + 1) / 7, ang = lean * (0.25 + 1.1 * t * t), nx = Math.min(1.96, Math.max(1.04, px + Math.sin(ang) * L / 7)), ny = Math.min(0.985, py + Math.cos(ang) * L / 7); line(px, py, nx, ny, w0 * (1 - 0.75 * t), 0.4 + 0.6 * t * (0.7 + 0.3 * h2)); px = nx; py = ny; }
  }
  const d = new Uint8Array(W * S * 4); for (let i = 0; i < W * S; i++) { const s = 255 * (A[i] > 0 ? Sh[i] : 0.6); d[i * 4] = s; d[i * 4 + 1] = s; d[i * 4 + 2] = s; d[i * 4 + 3] = 255 * A[i]; }
  return d;
}

export function placeTrees(tr) {
  const N = tr.N, X1 = N.x0 + (N.nx - 1) * N.cell, Z1 = N.z0 + (N.nz - 1) * N.cell, G = 4.7, CO = 240, FI = 60;
  const ncx = Math.ceil((X1 - N.x0) / CO), ncz = Math.ceil((Z1 - N.z0) / CO), buckets = new Map();
  let total = 0, bushes = 0;
  const put = (x, y, z, sc, sp, a, b, c) => { const ci = Math.floor((x - N.x0) / CO) + Math.floor((z - N.z0) / CO) * ncx, fi = Math.floor(((x - N.x0) % CO) / FI) + Math.floor(((z - N.z0) % CO) / FI) * 4, key = (ci * 16 + fi) * 3 + sp; if (!buckets.has(key)) buckets.set(key, []); buckets.get(key).push(x, y, z, sc, a * 6.2832, sp, 0.78 + 0.4 * b, c); total++; };
  for (let j = 0; j * G < Z1 - N.z0 - 12; j++) for (let i = 0; i * G < X1 - N.x0 - 12; i++) {
    const x = N.x0 + 6 + (i + hash(i, j, 11)) * G, z = N.z0 + 6 + (j + hash(i, j, 12)) * G;
    if (N.sparse && !tr.hasNear(x, z)) continue;
    if (tr.kit.walls) continue;   // city kit: no forest (buildings come from env.json)
    const dr = tr.distRoad(x, z); if (dr < 9.4) continue;
    const edge = Math.min(x - N.x0, z - N.z0, X1 - x, Z1 - z);
    let p = (dr < 60 ? 0.86 : 0.55) * Math.min(1, 0.45 + 1.1 * vnoise(x / 85, z / 85, 5)) * Math.min(1, edge / 160 + 0.25);
    if (hash(i, j, 13) > p) { if (dr < 45 && hash(i, j, 21) < 0.5 && tr.slope(x, z) < 0.7 && tr.clearOf(x, z)) { bushes++; put(x, tr.hNear(x, z) - 0.05, z, 0.3 + 0.6 * hash(i, j, 22), 2, hash(i, j, 23), hash(i, j, 24), hash(i, j, 25)); } continue; }
    if (tr.slope(x, z) > 0.95 || !tr.clearOf(x, z, hash(i, j, 19) < 0.85 ? 22 : 5)) continue;   // town: gardens, not forest, around the buildings   // keep crowns out of bridge decks, buildings and the lay-by
    const sp = (vnoise(x / 150, z / 150, 9) > 0.56) !== (hash(i, j, 14) < 0.14) ? 1 : 0;
    const sc = (0.72 + 0.62 * hash(i, j, 15)) * (dr < 14 ? 0.8 : 1);
    put(x, tr.hNear(x, z) - 0.35, z, sc, sp, hash(i, j, 16), hash(i, j, 17), hash(i, j, 18));
  }
  // roadside grass and ferns on the verge and the first few metres of bank
  if (!tr.kit.walls) for (let i = 0; i < tr.nGeo; i++) for (const sg of [-1, 1]) for (let r = 0; r < 14; r++) {
    if (hash(i, r, sg + 40) > 0.62) continue;
    const q = tr.sample(i * tr.step + hash(i, r, sg + 41) * tr.step), hw = q.width / 2, d = hw + 0.85 + hash(i, r, sg + 42) * 9.0 * (0.25 + 0.75 * hash(i, r, sg + 47)), o = sg * d;
    const x = q.p[0] + q.r[0] * o, z = q.p[2] + q.r[2] * o; if (!tr.inNear(x, z) || tr.onBridge(i * tr.step) || !tr.clearOf(x, z) || tr.distRoad(x, z) < d - 1.2 || (d > hw + 3.5 && tr.slope(x, z) > 0.7)) continue;
    let y = tr.hNear(x, z);
    if (d < hw + 3.5) { const ox = q.p[0] + q.r[0] * sg * (hw + 3.5), oz = q.p[2] + q.r[2] * sg * (hw + 3.5), yo = tr.hNear(ox, oz) - 0.12, t = (d - hw - 0.62) / 2.88; y = Math.max(y, (q.p[1] + q.r[1] * o + 0.03) * (1 - t) + yo * t); }
    put(x, y - 0.04, z, (0.22 + 0.5 * hash(i, r, sg + 43) ** 2), 2, hash(i, r, sg + 44), hash(i, r, sg + 45), hash(i, r, sg + 46)); bushes++;
  }
  const inst = new Float32Array(total * 8), coarse = [], fine = []; let o = 0;
  for (let ci = 0; ci < ncx * ncz; ci++) {
    const cf = o; let ymin = 1e9, ymax = -1e9;
    for (let fi = 0; fi < 16; fi++) {
      const f0 = o, cnt = [0, 0, 0]; let fy0 = 1e9, fy1 = -1e9;
      for (const sp of [0, 1, 2]) { const b = buckets.get((ci * 16 + fi) * 3 + sp); if (!b) continue; inst.set(b, o * 8); cnt[sp] = b.length / 8; o += cnt[sp]; for (let k = 1; k < b.length; k += 8) { if (b[k] < fy0) fy0 = b[k]; if (b[k] > fy1) fy1 = b[k]; } }
      if (o > f0) { const cx = N.x0 + (ci % ncx) * CO + (fi % 4 + 0.5) * FI, cz = N.z0 + Math.floor(ci / ncx) * CO + (Math.floor(fi / 4) + 0.5) * FI; fine.push({ first: f0, cnt, c: [cx, (fy0 + fy1) / 2 + 12, cz], r: Math.hypot(FI * 0.71, (fy1 - fy0) / 2 + 16) }); ymin = Math.min(ymin, fy0); ymax = Math.max(ymax, fy1); }
    }
    if (o > cf) coarse.push({ first: cf, count: o - cf, c: [N.x0 + (ci % ncx + 0.5) * CO, (ymin + ymax) / 2 + 12, N.z0 + (Math.floor(ci / ncx) + 0.5) * CO], r: Math.hypot(CO * 0.71, (ymax - ymin) / 2 + 16) });
  }
  return { inst, coarse, fine, total, bushes };
}

// tileable noise texture: R,G = fbm (different seeds), B = fine fbm, A = white
export function noiseTex(S = 256) {
  const d = new Uint8Array(S * S * 4);
  const fb = (x, y, seed, p0, oct) => { let a = 0, w = 0.5, t = 0; for (let o = 0; o < oct; o++) { const P = p0 << o, fx = x / S * P, fy = y / S * P, i = Math.floor(fx), j = Math.floor(fy), u = fx - i, v = fy - j, s = q => q * q * (3 - 2 * q); const H = (a2, b2) => hash(((a2 % P) + P) % P, ((b2 % P) + P) % P, seed + o * 17); a += w * ((H(i, j) + (H(i + 1, j) - H(i, j)) * s(u)) * (1 - s(v)) + (H(i, j + 1) + (H(i + 1, j + 1) - H(i, j + 1)) * s(u)) * s(v)); t += w; w *= 0.5; } return a / t; };
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const k = (y * S + x) * 4; d[k] = 255 * fb(x, y, 1, 4, 5); d[k + 1] = 255 * fb(x, y, 2, 4, 5); d[k + 2] = 255 * fb(x, y, 3, 16, 4); d[k + 3] = 255 * hash(x, y, 99); }
  return d;
}
