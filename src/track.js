import { kitOf } from './locale.js';
// Roadside cross-section beyond the asphalt edge (metres outward from width/2): edge strip, gutter channel, lip.
export const GUTTER = { inner: 0.12, outer: 0.40, depth: 0.26, lipOut: 0.62, rail: 0.98 };
// Shared track access (browser + Node). World: X east, Y up, Z south. Spline samples every `step` m.
// Phase 2 physics runs on this: sample(s) gives the banked frame, at(s,d,h) a track-relative point.
export class Track {
  // opt.dir: 'rev' drives the baked spline backwards. Loop courses are unrolled (laps + 1 copies of the ring) so
  // every clamp and index in the sim, bot and HUD works on one long road; meshes use the first lap only (nGeo).
  // meta.near.sparse: only terrain chunks near the road are stored (long courses); the rest falls back to far terrain.
  constructor(meta, f32, nearH, nearD, farH, opt = {}) {
    meta = { ...meta }; let f = f32;
    const SF = meta.sampleFloats, n0 = meta.n, st = meta.step;
    if (opt.dir === 'rev') {
      f = new Float32Array(f32.length);
      for (let i = 0; i < n0; i++) { const a = i * SF, b = (n0 - 1 - i) * SF; f.set(f32.subarray(b, b + SF), a); for (const k of [3, 4, 5, 6, 7, 8, 9, 11]) f[a + k] = -f[a + k]; }
      const L = (n0 - 1) * st + (meta.loop ? st : 0);
      meta.hairpins = (meta.hairpins || []).map(h => ({ ...h, s: L - h.s, deg: -h.deg })).reverse();
      meta.bridges = (meta.bridges || []).map(([a, b]) => [L - b, L - a]).reverse();
      meta.bumps = (meta.bumps || []).map(b => ({ ...b, s: L - b.s })).reverse();
      meta.reversed = true;
    }
    this.lapN = n0; this.nGeo = n0;
    if (meta.loop) {   // ring of n0 samples, n0 -> 0 is one step: unroll
      const U = (meta.laps || 3) + 1, uf = new Float32Array(n0 * U * SF + SF);
      for (let k = 0; k < U; k++) uf.set(f.subarray(0, n0 * SF), k * n0 * SF);
      uf.set(f.subarray(0, SF), n0 * U * SF);
      const lap = n0 * st, rep = (arr, fn) => { const o = []; for (let k = 0; k < U; k++) for (const x of arr) o.push(fn(x, k * lap)); return o; };
      meta.lapLength = lap; meta.hairpins = rep(meta.hairpins || [], (h, o) => ({ ...h, s: h.s + o })); meta.bridges = rep(meta.bridges || [], ([a, b], o) => [a + o, b + o]); meta.bumps = rep(meta.bumps || [], (b, o) => ({ ...b, s: b.s + o }));
      f = uf; meta.n = n0 * U + 1; meta.length = (meta.n - 1) * st; this.nGeo = n0 + 1;
    }
    if (meta.reversed || meta.loop) meta.hairpins = meta.hairpins.map(h => ({ ...h, i: Math.round(h.s / st) }));
    this.kit = kitOf(meta.locale);
    Object.assign(this, { meta, f, n: meta.n, step: meta.step, length: meta.length, SF: meta.sampleFloats, N: meta.near, F: meta.far, loop: !!meta.loop });
    this.fh = new Float32Array(meta.far.n ** 2); for (let i = 0; i < this.fh.length; i++) this.fh[i] = meta.far.hmin + farH[i] * meta.far.hscale;
    const { nx, nz, hmin, hscale } = meta.near, sp = meta.near.sparse;
    this.h = new Float32Array(nx * nz);
    if (!sp) { for (let i = 0; i < this.h.length; i++) this.h[i] = hmin + nearH[i] * hscale; this.d8 = nearD; }
    else {   // fill from the far grid, then paste the stored chunks
      const N = meta.near, CC = sp.cc, V = CC + 1; this.d8 = new Uint8Array(nx * nz).fill(255); this.has = new Uint8Array(Math.ceil((nx - 1) / CC) * Math.ceil((nz - 1) / CC));
      for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) this.h[j * nx + i] = this.hFar(N.x0 + i * N.cell, N.z0 + j * N.cell);
      for (let c = 0; c < sp.chunks.length / 2; c++) { const ci = sp.chunks[2 * c], cj = sp.chunks[2 * c + 1], o = c * V * V; this.has[cj * Math.ceil((nx - 1) / CC) + ci] = 1;
        for (let j = 0; j < V; j++) for (let i = 0; i < V; i++) { const k = (cj * CC + j) * nx + ci * CC + i; this.h[k] = hmin + nearH[o + j * V + i] * hscale; this.d8[k] = nearD[o + j * V + i]; } }
    }
    this.carveBridges();
  }
  // terrain chunk present at (x, z)? (always for the dense Haruna grid)
  hasNear(x, z) { if (!this.inNear(x, z)) return false; if (!this.has) return true; const N = this.N, CC = N.sparse.cc, ci = Math.min(Math.ceil((N.nx - 1) / CC) - 1, Math.floor((x - N.x0) / (N.cell * CC))), cj = Math.min(Math.ceil((N.nz - 1) / CC) - 1, Math.floor((z - N.z0) / (N.cell * CC))); return !!this.has[cj * Math.ceil((N.nx - 1) / CC) + ci]; }
  // The elevation model fills each bridge's gully up to the deck. Cut it back out so the bridge spans: depth peaks
  // mid-span (up to 8 m), fades out 28-40 m to either side of the road. The sim never reads terrain, only cameras do.
  carveBridges() {
    const N = this.N, h = this.h; this.bridgeDepth = []; this.bridgePts = [];
    for (const [a, b] of this.meta.bridges) {
      const D = Math.min(8, 0.19 * (b - a)), pts = []; for (let s = a - 4; s <= b + 4; s += 1) pts.push([s, this.sample(Math.min(s, this.length - 0.01))]);
      const xs = pts.map(([, q]) => q.p[0]), zs = pts.map(([, q]) => q.p[2]);
      const i0 = Math.max(0, Math.floor((Math.min(...xs) - 45 - N.x0) / N.cell)), i1 = Math.min(N.nx - 1, Math.ceil((Math.max(...xs) + 45 - N.x0) / N.cell));
      const j0 = Math.max(0, Math.floor((Math.min(...zs) - 45 - N.z0) / N.cell)), j1 = Math.min(N.nz - 1, Math.ceil((Math.max(...zs) + 45 - N.z0) / N.cell));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const x = N.x0 + i * N.cell, z = N.z0 + j * N.cell; let best = 1e9, bs = 0, bq = null;
        for (const [s, q] of pts) { const d = (x - q.p[0]) ** 2 + (z - q.p[2]) ** 2; if (d < best) { best = d; bs = s; bq = q; } }
        const along = (x - bq.p[0]) * bq.t[0] + (z - bq.p[2]) * bq.t[2], s = bs + along, u = (s - a) / (b - a);
        if (u <= 0 || u >= 1) continue;
        const lat = Math.sqrt(best), fade = 1 - Math.min(1, Math.max(0, (lat - 28) / 12)), dep = D * Math.pow(Math.sin(Math.PI * u), 0.8) * fade;
        const floor = bq.p[1] - dep; if (h[j * N.nx + i] > floor) h[j * N.nx + i] = floor;
      }
      this.bridgeDepth.push(D); this.bridgePts.push(...pts.filter(([s]) => s >= a && s <= b).map(([, q]) => [q.p[0], q.p[2]]));
    }
  }
  bridgeDist(x, z) { let b = 1e9; for (const p of this.bridgePts) b = Math.min(b, (x - p[0]) ** 2 + (z - p[1]) ** 2); return Math.sqrt(b); }
  // env.json (optional): flatten the near terrain under the start lay-by, sink the far terrain inside the lake shore
  setEnv(env) {
    this.env = env; if (!env) return;
    const N = this.N, h = this.h, lb = env.layby;
    if (lb) { const sg = lb.side;   // only ever lowers the ground, so it can never rise through the gutter
      for (let s = lb.s0 - 8; s <= lb.s1 + 8; s += 1) { const q = this.sample(s), hw = q.width / 2, ws = Math.min(1, Math.max(0, Math.min(s - lb.s0 + 8, lb.s1 + 8 - s) / 8));
        for (let d = hw + 0.4; d <= hw + lb.from + lb.w + 6; d += 1) { const p = this.at(s, sg * d, 0), i = Math.round((p[0] - N.x0) / N.cell), j = Math.round((p[2] - N.z0) / N.cell); if (i < 0 || j < 0 || i >= N.nx || j >= N.nz) continue;
          const wd = Math.min(1, Math.max(0, (hw + lb.from + lb.w + 6 - d) / 6)) * ws, k = j * N.nx + i, y = q.p[1] - (d < hw + lb.from + 2.5 ? 0.4 : 0.12); h[k] = Math.min(h[k], h[k] + (y - h[k]) * wd); } } }
    if (env.lake) { const F = this.F, r = env.lake.ring, xs = r.map(p => p[0]), zs = r.map(p => p[1]);
      for (let j = 0; j < F.n; j++) for (let i = 0; i < F.n; i++) { const x = F.x0 + i * F.cell, z = F.z0 + j * F.cell; if (x < Math.min(...xs) - 120 || x > Math.max(...xs) + 120 || z < Math.min(...zs) - 120 || z > Math.max(...zs) + 120) continue;
        const k = j * F.n + i, dd = polyDist(r, x, z); if (dd < 90) this.fh[k] = Math.min(this.fh[k], env.lake.y + (dd < 0 ? -4 : Math.min(this.fh[k] - env.lake.y, -4 + dd * 0.5))); } }
  }
  // clear ground for trees: not under bridge decks, the lay-by or a building
  clearOf(x, z, town = 4) {
    if (this.bridgeDist(x, z) < 15) return false; const E = this.env; if (!E) return true;
    const T = E.townBox; if (T && x > T[0] - town && x < T[1] + town && z > T[2] - town && z < T[3] + town) for (const b of E.town) if (x > b.x0 - town && x < b.x1 + town && z > b.z0 - town && z < b.z1 + town) return false;
    if (E.waters) for (const w of E.waters) if (x > w.x0 - town && x < w.x1 + town && z > w.z0 - town && z < w.z1 + town && w.hit(x, z)) return false;
    if (E.domes) for (const d of E.domes) if (Math.hypot(x - d.x, z - d.z) < d.r + town) return false;
    if (E.laybyBox && x > E.laybyBox[0] && x < E.laybyBox[1] && z > E.laybyBox[2] && z < E.laybyBox[3] && E.laybyHit(x, z)) return false;
    return true;
  }
  onBridge(s) { for (const [a, b] of this.meta.bridges) if (s >= a && s <= b) return true; return false; }
  // linear-interpolated sample at arc length s
  sample(s) {
    const f = this.f, SF = this.SF, x = Math.min(this.n - 1.0001, Math.max(0, s / this.step)), i = Math.floor(x), t = x - i, a = i * SF, b = a + SF;
    const L = k => f[a + k] + (f[b + k] - f[a + k]) * t, nrm = (v) => { const l = Math.hypot(v[0], v[1], v[2]); return [v[0] / l, v[1] / l, v[2] / l]; };
    const p = [L(0), L(1), L(2)], tg = nrm([L(3), L(4), L(5)]), r = nrm([L(6), L(7), L(8)]);
    const u = [r[1] * tg[2] - r[2] * tg[1], r[2] * tg[0] - r[0] * tg[2], r[0] * tg[1] - r[1] * tg[0]];
    return { p, t: tg, r, u, bank: L(9), width: L(10), curv: L(11) };
  }
  at(s, d = 0, h = 0) { const q = this.sample(s); return [q.p[0] + q.r[0] * d + q.u[0] * h, q.p[1] + q.r[1] * d + q.u[1] * h, q.p[2] + q.r[2] * d + q.u[2] * h]; }
  inNear(x, z) { const N = this.N; return x >= N.x0 && z >= N.z0 && x <= N.x0 + (N.nx - 1) * N.cell && z <= N.z0 + (N.nz - 1) * N.cell; }
  // height of the rendered LOD0 terrain mesh (same triangle split as the index buffer)
  hNear(x, z) {
    const N = this.N, fx = Math.min(N.nx - 1.001, Math.max(0, (x - N.x0) / N.cell)), fz = Math.min(N.nz - 1.001, Math.max(0, (z - N.z0) / N.cell));
    const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, k = j * N.nx + i, h = this.h;
    const a = h[k], b = h[k + 1], c = h[k + N.nx], d = h[k + N.nx + 1];
    return u + v <= 1 ? a + (b - a) * u + (c - a) * v : d + (c - d) * (1 - u) + (b - d) * (1 - v);
  }
  hFar(x, z) {
    const F = this.F, fx = Math.min(F.n - 1.001, Math.max(0, (x - F.x0) / F.cell)), fz = Math.min(F.n - 1.001, Math.max(0, (z - F.z0) / F.cell));
    const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, k = j * F.n + i, h = this.fh;
    return (h[k] * (1 - u) + h[k + 1] * u) * (1 - v) + (h[k + F.n] * (1 - u) + h[k + F.n + 1] * u) * v;
  }
  // Valley side gets a guardrail, cut side a concrete gutter. gut[k][i] (k: 0 left, 1 right) is 1 for a full
  // gutter and 0 for a rail, blended over 10 m. Shared by the renderer (geo.js) and the sim.
  sides() {
    if (this._sides) return this._sides;
    const n = this.n, st = this.step, drop = [new Float32Array(n), new Float32Array(n)];
    for (let i = 0; i < n; i++) { const q = this.sample(i * st); for (const k of [0, 1]) { const sg = k ? 1 : -1, p = this.at(i * st, sg * (q.width / 2 + 13), 0); drop[k][i] = p[1] - this.hNear(p[0], p[2]); } }
    const rail = [new Uint8Array(n), new Uint8Array(n)], gut = [new Float32Array(n), new Float32Array(n)];
    for (const k of [0, 1]) {
      const d = drop[k], a = new Float32Array(n);
      for (let i = 0; i < n; i++) { let s = 0, c = 0; for (let j = -6; j <= 6; j++) { const x = i + j; if (x >= 0 && x < n) { s += d[x]; c++; } } a[i] = s / c; }
      let on = 0; for (let i = 0; i < n; i++) { if (a[i] > 1.5) on = 1; else if (a[i] < 0.8) on = 0; rail[k][i] = on; }
      for (const [b0, b1] of this.meta.bridges) for (let i = Math.max(0, b0 / st - 6 | 0); i <= Math.min(n - 1, b1 / st + 6); i++) rail[k][i] = 1;
      // drop runs shorter than 24 m, close gaps shorter than 16 m
      const runs = (val, minLen) => { let i = 0; while (i < n) { if (rail[k][i] === val) { let j = i; while (j < n && rail[k][j] === val) j++; if (j - i < minLen && i > 0 && j < n) for (let x = i; x < j; x++) rail[k][x] = 1 - val; i = j; } else i++; } };
      runs(0, 8); runs(1, 12);
      for (let i = 0; i < n; i++) { let s = 0, c = 0; for (let j = -5; j <= 5; j++) { const x = i + j; if (x >= 0 && x < n) { s += rail[k][x]; c++; } } gut[k][i] = 1 - s / c; }
    }
    if (!this.kit.gutters) for (const k of [0, 1]) gut[k].fill(0);   // US kits: shoulder, not a gutter
    // a third of the gutter runs hold standing water (spray instead of dust); fixed by position, so deterministic
    const wet = (s) => { const x = Math.sin(Math.floor(s / 90) * 12.9898) * 43758.5453; return x - Math.floor(x) < 0.33; };
    return this._sides = { rail, gut, wet };
  }
  gutAt(s, k) { const g = this.sides().gut[k], x = Math.min(this.n - 1.001, Math.max(0, s / this.step)), i = Math.floor(x); return g[i] + (g[i + 1] - g[i]) * (x - i); }
  height(x, z) { return this.inNear(x, z) ? this.hNear(x, z) : this.hFar(x, z); }
  distRoad(x, z) { const N = this.N; if (!this.inNear(x, z)) return 99; return this.d8[Math.round((z - N.z0) / N.cell) * N.nx + Math.round((x - N.x0) / N.cell)] / 4; }
  slope(x, z) { const e = 3; return Math.hypot(this.hNear(x + e, z) - this.hNear(x - e, z), this.hNear(x, z + e) - this.hNear(x, z - e)) / (2 * e); }
}

// signed distance to a closed ring (negative inside)
export function polyDist(r, x, z) {
  let inside = false, b = 1e18;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [xi, zi] = r[i], [xj, zj] = r[j];
    if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) inside = !inside;
    const ex = xj - xi, ez = zj - zi, t = Math.max(0, Math.min(1, ((x - xi) * ex + (z - zi) * ez) / (ex * ex + ez * ez || 1))); b = Math.min(b, (x - xi - ex * t) ** 2 + (z - zi - ez * t) ** 2); }
  return inside ? -Math.sqrt(b) : Math.sqrt(b);
}
// ---- scripted 60 s camera run (B) at chase-cam height ----
export const RUN = { s0: 5300, T: 60, lane: -1.55, eyeH: 1.35, vmax: 34, aLat: 9.5, accel: 3.2, brake: 6.5 };
export function buildRun(tr) {
  const st = tr.step, n = tr.n, v = new Float32Array(n);
  for (let i = 0; i < n; i++) v[i] = Math.min(RUN.vmax, Math.sqrt(RUN.aLat / Math.max(1e-4, Math.abs(tr.f[i * tr.SF + 11]))));
  for (let i = n - 2; i >= 0; i--) v[i] = Math.min(v[i], Math.sqrt(v[i + 1] ** 2 + 2 * RUN.brake * st));
  for (let i = 1; i < n; i++) v[i] = Math.min(v[i], Math.sqrt(v[i - 1] ** 2 + 2 * RUN.accel * st));
  const dt = 1 / 240, m = Math.round(RUN.T / dt) + 1, S = new Float32Array(m); let s = (tr.meta.run && tr.meta.run.s0) ?? RUN.s0;
  for (let k = 0; k < m; k++) { S[k] = s; const x = Math.min(n - 1.001, s / st), i = Math.floor(x); s = Math.min(tr.length - 40, s + (v[i] + (v[i + 1] - v[i]) * (x - i)) * dt); }
  tr.runS = S; tr.runDt = dt; tr.runV = v; return S;
}
export function runS(tr, t) { const x = Math.min(tr.runS.length - 1.001, Math.max(0, t / tr.runDt)), i = Math.floor(x); return tr.runS[i] + (tr.runS[i + 1] - tr.runS[i]) * (x - i); }
// camera rig on the road at arc length s
export function rigAt(tr, s, lane = RUN.lane, eyeH = RUN.eyeH) {
  const eye = tr.at(s, lane, eyeH), q = tr.sample(s);
  // look-ahead: average two points so hairpins pan smoothly
  const a = tr.at(Math.min(tr.length, s + 9), lane * 0.8, 0.95), b = tr.at(Math.min(tr.length, s + 22), lane * 0.5, 0.9);
  const tgt = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
  return { eye, tgt, up: [q.u[0] * 0.6, 1, q.u[2] * 0.6], s };
}
export function runCam(tr, t) { return rigAt(tr, runS(tr, t)); }

// ---- fixed views (keys 1-6). Defined on track coordinates so they follow the baked data. ----
// kind 'rig': chase-cam rig at s. kind 'orbit': eye = at(s) + offset (east, up, south), target = at(s2, d2, h2).
export const POSES = [
  { name: 'establishing', mode: 0, kind: 'orbit', s: 5800, off: [300, 140, 120], s2: 5850, h2: -10, fov: 46 },
  { name: 'hairpins-above', mode: 0, kind: 'orbit', s: 5790, off: [70, 95, 95], s2: 5800, h2: 0, fov: 55 },
  { name: 'chase-straight', mode: 0, kind: 'rig', s: 3050, fov: 62 },
  { name: 'hairpin-road', mode: 0, kind: 'rig', s: 5712, fov: 62 },
  { name: 'gutter-rail', mode: 0, kind: 'orbit', s: 4410, off: null, d: 2.2, h: 0.75, s2: 4428, d2: -3.2, h2: 0.3, fov: 58 },
  { name: 'night-section', mode: 1, kind: 'rig', s: 5600, fov: 62 },
];
export const posesOf = tr => tr.meta.poses || POSES;
export function poseCam(tr, i) {
  const p = posesOf(tr)[i];
  if (p.kind === 'rig') return { ...rigAt(tr, p.s), fov: p.fov, mode: p.mode, hl: true };
  const base = tr.at(p.s, p.d || 0, p.h || 0), eye = p.off ? [base[0] + p.off[0], base[1] + p.off[1], base[2] + p.off[2]] : base;
  return { eye, tgt: tr.at(p.s2, p.d2 || 0, p.h2 || 0), up: [0, 1, 0], fov: p.fov, mode: p.mode, hl: false };
}

// loader shared by the page and the Node tools
export async function loadTrack(get, opt = {}) {
  const meta = await get('track.json', 'json');
  const [f, nh, nd, fh] = await Promise.all([get('track.f32'), get('near_h.u16'), get('near_d.u8'), get('far_h.u16')]);
  const tr = new Track(meta, new Float32Array(f), new Uint16Array(nh), new Uint8Array(nd), new Uint16Array(fh), opt);
  let env = null; try { env = await get('env.json', 'json'); } catch (e) { env = null; }
  if (env) { env.town = env.town || []; if (tr.meta.reversed && env.layby) { const L = tr.length, lb = env.layby; env.layby = { ...lb, s0: L - lb.s1, s1: L - lb.s0, side: -lb.side }; } }
  if (env) { for (const b of env.town) { const xs = b.ring.map(p => p[0]), zs = b.ring.map(p => p[1]); Object.assign(b, { x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) }); }
    const lb = env.layby; if (lb) { const pts = []; for (let s = lb.s0; s <= lb.s1; s += 2) { const q = tr.sample(s), hw = q.width / 2; pts.push(tr.at(s, lb.side * (hw + lb.from + 0.3), 0), tr.at(s, lb.side * (hw + lb.from + lb.w + 1.5), 0)); }
      env.laybyBox = [Math.min(...pts.map(p => p[0])), Math.max(...pts.map(p => p[0])), Math.min(...pts.map(p => p[2])), Math.max(...pts.map(p => p[2]))];
      env.laybyHit = (x, z) => { for (let s = lb.s0 - 2; s <= lb.s1 + 2; s += 2) { const q = tr.sample(s), dx = x - q.p[0], dz = z - q.p[2], al = dx * q.t[0] + dz * q.t[2]; if (Math.abs(al) > 1.2) continue; const lat = (dx * q.r[0] + dz * q.r[2]) * lb.side, hw = q.width / 2; if (lat > hw && lat < hw + lb.from + lb.w + 2) return true; } return false; }; } }
  if (env && env.waters) for (const w of env.waters) { const r = w.ring, xs = r.map(p => p[0]), zs = r.map(p => p[1]); Object.assign(w, { x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs),
    hit: (x, z) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [xi, zi] = r[i], [xj, zj] = r[j]; if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) c = !c; } return c; } }); }
  if (env) env.townBox = env.town.length ? [Math.min(...env.town.map(b => b.x0)) - 4, Math.max(...env.town.map(b => b.x1)) + 4, Math.min(...env.town.map(b => b.z0)) - 4, Math.max(...env.town.map(b => b.z1)) + 4] : null;
  tr.setEnv(env);
  buildRun(tr); return tr;
}
// Node tools: read a course folder from disk. id 'haruna' = the original course.
export function diskGetter(fs, dir) { return async (n, t) => { const b = fs.readFileSync(dir + '/' + n); return t === 'json' ? JSON.parse(b) : b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); }; }
