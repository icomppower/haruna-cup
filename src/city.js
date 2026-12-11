// Street-circuit dressing for the us-city kit (race night on the Strip layout). Everything is generated from the track
// samples and env.json (tools/citybake.mjs): concrete walls with sheeting + debris fence, white floodlight poles,
// screened pedestrian bridges, monorail guideway, pit building with a roof display, grandstands, start gantry,
// sign pylons and roof names in an LED dot font (invented names only), entrance canopies, a colonnade with fountains,
// and two shaped landmarks (guitar tower, tilted cloud canopy). Appended to the road mesh as extra chunks.
const hsh = (a, b = 0) => { const x = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return x - Math.floor(x); };
export const CHARS = ' ABCDEFGHIJKLMNOPQRSTUVWXYZ';

export function cityMesh(tr, mb, chunks, lamps, { MAT, earcut, nrm, cross, add }) {
  const E = tr.env || {}, st = tr.step, n = tr.nGeo, LL = n * st;
  const S = s => tr.sample(((s % LL) + LL) % LL);
  const close = (first, v0) => { if (mb.i.length <= first) return; let lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (let v = v0; v < mb.nv; v++) for (let a = 0; a < 3; a++) { const x = mb.v[v * 12 + a]; if (x < lo[a]) lo[a] = x; if (x > hi[a]) hi[a] = x; }
    chunks.push({ first, count: mb.i.length - first, c: [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2], r: Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / 2, env: true }); };
  const P = (q, d, h) => [q.p[0] + q.r[0] * d + q.u[0] * h, q.p[1] + q.r[1] * d + q.u[1] * h, q.p[2] + q.r[2] * d + q.u[2] * h];
  const sc = (v, k) => [v[0] * k, v[1] * k, v[2] * k], neg = v => [-v[0], -v[1], -v[2]];
  const flat = v => { const l = Math.hypot(v[0], v[2]) || 1; return [v[0] / l, 0, v[2] / l]; };
  const quad = (a, b, c, d, nn, mat, a0 = 0, a1 = 0, a2 = 0, uv = [[0, 0], [1, 0], [1, 1], [0, 1]]) => mb.quad(mb.vert(a, nn, uv[0][0], uv[0][1], mat, a0, a1, a2), mb.vert(b, nn, uv[1][0], uv[1][1], mat, a0, a1, a2), mb.vert(c, nn, uv[2][0], uv[2][1], mat, a0, a1, a2), mb.vert(d, nn, uv[3][0], uv[3][1], mat, a0, a1, a2));
  const box = (c, X, Y, Z, mat, a0 = 0) => mb.box(c, X, Y, Z, mat, a0);
  const sideOf = (q, x, z) => Math.sign((x - q.p[0]) * q.r[0] + (z - q.p[2]) * q.r[2]) || 1;
  const gnd = (x, z) => tr.height(x, z);

  // ---- 1. walls, debris fence, floodlight poles: both sides, the whole lap, chunked every 60 samples ----
  const WD = 0.8, WH = 1.05, FH = 4.4;
  for (let c0 = 0; c0 < n; c0 += 60) {
    const c1 = Math.min(n, c0 + 60), first = mb.i.length, v0 = mb.nv;
    for (const sg of [-1, 1]) {
      let prev = null;
      for (let i = c0; i <= c1; i++) {
        const s = i * st, q = S(s), hw = q.width / 2, d0 = sg * (hw + WD), d1 = sg * (hw + WD + 0.55), dF = sg * (hw + WD + 0.12);
        const inN = sc(q.r, -sg), outN = sc(q.r, sg);
        const row = [mb.vert(P(q, d0, -0.2), inN, s, 0, MAT.WALL, 0, sg, 0), mb.vert(P(q, d0, WH), inN, s, WH, MAT.WALL, 0, sg, 0),
          mb.vert(P(q, d0, WH), q.u, s, WH, MAT.WALL, 0, sg, 1), mb.vert(P(q, d1, WH), q.u, s, WH, MAT.WALL, 0, sg, 1),
          mb.vert(P(q, d1, WH), outN, s, WH, MAT.WALL, 0, sg, 1), mb.vert(P(q, d1, -0.4), outN, s, 0, MAT.WALL, 0, sg, 1),
          mb.vert(P(q, dF, WH), inN, s, WH, MAT.FENCE, 0, 0, 0), mb.vert(P(q, dF - sg * 0.45, WH + FH), inN, s, WH + FH, MAT.FENCE, 0, 0, 0)];
        if (prev) { for (const [a, b] of [[0, 1], [2, 3], [4, 5]]) { if (sg > 0) mb.quad(prev[a], row[a], row[b], prev[b]); else mb.quad(prev[a], prev[b], row[b], row[a]); } mb.quad(prev[6], row[6], row[7], prev[7]); }
        prev = row;
        if (i % 2 === 0 && i < c1) mb.cyl(P(q, dF, WH - 0.1), q.r, q.t, nrm(add(q.u, q.r, -sg * 0.1)), 0.06, 0, FH + 0.1, MAT.POST, 5);
        // floodlights: one pole every 30 m per side, staggered, leaning over the track
        if (i < c1 && (i + (sg > 0 ? 7 : 0)) % 15 === 0) {
          const b = P(q, sg * (hw + WD + 1.1), 0), up = [0, 1, 0], inw = flat(sc(q.r, -sg)), al = flat(q.t), H = 13.5;
          mb.cyl(b, inw, al, up, 0.16, -0.3, H, MAT.POLE, 8);
          const hd = add(add(b, up, H + 0.2), inw, 1.6); box(hd, sc(inw, 1.7), [0, 0.12, 0], sc(al, 0.5), MAT.POLE);
          const e = add(hd, up, -0.14); quad(add(add(e, inw, -1.6), al, 0.42), add(add(e, inw, -1.6), al, -0.42), add(add(e, inw, 1.6), al, -0.42), add(add(e, inw, 1.6), al, 0.42), [0, -1, 0], MAT.LAMP);
          lamps.push({ p: add(e, up, -0.2), s, I: 800 });
        }
      }
    }
    close(first, v0);
  }

  // ---- 2. pedestrian bridges: a screened box across the track with escalator towers and a lit underside ----
  for (const sb of E.foot || []) { const first = mb.i.length, v0 = mb.nv, q = S(sb), hw = q.width / 2, span = hw + 15, t = flat(q.t), r = flat(q.r);
    box(add(q.p, [0, 1, 0], 8.0), sc(r, span), [0, 1.0, 0], sc(t, 2.6), MAT.WALL, 2);
    for (const sg of [-1, 1]) { const c = add(q.p, r, sg * (span + 4)), g = gnd(c[0], c[2]); box([c[0], g + 6.5, c[2]], sc(r, 4), [0, 6.5, 0], sc(t, 4.5), MAT.WALL, 2); }
    lamps.push({ p: add(q.p, [0, 6.4, 0], 0), s: sb, I: 600 });
    close(first, v0); }

  // ---- 3. monorail guideway on columns ----
  for (const line of E.monorail || []) { let first = mb.i.length, v0 = mb.nv, acc = 0;
    for (let k = 0; k + 1 < line.length; k++) { const [x0, z0] = line[k], [x1, z1] = line[k + 1], L = Math.hypot(x1 - x0, z1 - z0); if (L < 0.5) continue;
      const g0 = gnd(x0, z0), g1 = gnd(x1, z1), c = [(x0 + x1) / 2, (g0 + g1) / 2 + 9.2, (z0 + z1) / 2], d = [(x1 - x0) / L, 0, (z1 - z0) / L];
      box(c, sc(d, L / 2 + 0.3), [0, 0.8, 0], [-d[2] * 0.55, 0, d[0] * 0.55], MAT.CONCRETE);
      for (let u = (30 - acc % 30) % 30; u < L; u += 30) { const x = x0 + d[0] * u, z = z0 + d[2] * u, g = gnd(x, z); box([x, g + 4.2, z], [0.6, 0, 0], [0, 4.6, 0], [0, 0, 0.6], MAT.CONCRETE); }
      acc += L; if (k % 20 === 19) { close(first, v0); first = mb.i.length; v0 = mb.nv; } }
    close(first, v0); }

  // ---- 4. pit building: extruded footprint, glazed bands, a roof display (building tone 8) ----
  if (E.pit) { const first = mb.i.length, v0 = mb.nv, r = E.pit.ring, g0 = Math.min(...r.map(p => gnd(p[0], p[1]))), top = g0 + E.pit.h, lv = E.pit.h / 3.1;
    let A = 0; for (let k = 0; k < r.length; k++) { const p = r[k], o = r[(k + 1) % r.length]; A += p[0] * o[1] - o[0] * p[1]; } const out = A > 0 ? 1 : -1; let u = 0;
    for (let k = 0; k < r.length; k++) { const p = r[k], o = r[(k + 1) % r.length], ex = o[0] - p[0], ez = o[1] - p[1], L = Math.hypot(ex, ez); if (L < 0.05) continue; const nn = [ez / L * out, 0, -ex / L * out];
      quad([p[0], g0 - 1, p[1]], [o[0], g0 - 1, o[1]], [o[0], top, o[1]], [p[0], top, p[1]], nn, MAT.BUILD, 0.5, 16, lv, [[u, -1], [u + L, -1], [u + L, top - g0], [u, top - g0]]); u += L; }
    const rv = mb.nv; for (const p of r) mb.vert([p[0], top, p[1]], [0, 1, 0], p[0], p[1], MAT.BUILD, 0.5, 17, lv); const tt = earcut(r); for (let k = 0; k < tt.length; k += 3) mb.i.push(rv + tt[k], rv + tt[k + 2], rv + tt[k + 1]);
    close(first, v0); }

  // ---- 5. grandstands: raked rows behind the fence, a roof on columns ----
  for (const g of E.stands || []) { let first = mb.i.length, v0 = mb.nv, prev = null; const R = 14;
    for (let s = g.s0, k = 0; s <= g.s1; s += 3, k++) { const q = S(s), hw = q.width / 2, sg = sideOf(q, g.x, g.z) * g.dir, base = hw + WD + 2.5, prof = [];
      for (let j = 0; j <= R; j++) { const d = base + j * 0.85, h = 0.9 + j * 0.52; prof.push([d, h - 0.52], [d, h]); } prof.push([base + R * 0.85 + 0.9, 0.9 + R * 0.52], [base + R * 0.85 + 0.9, -0.5]);
      const row = prof.map(([d, h], j) => mb.vert(P(q, sg * d, h), j % 2 ? q.u : sc(q.r, -sg), s, j * 0.5, MAT.STAND, 0, 0, 0));
      if (prev) for (let j = 0; j + 1 < row.length; j++) { if (sg > 0) mb.quad(prev[j], row[j], row[j + 1], prev[j + 1]); else mb.quad(prev[j], prev[j + 1], row[j + 1], row[j]); }
      prev = row;
      if (k % 6 === 0) { const top = 0.9 + R * 0.52 + 5.5; for (const dd of [base, base + R * 0.85 + 0.8]) mb.cyl(P(q, sg * dd, 0), q.r, q.t, [0, 1, 0], 0.18, -0.4, top, MAT.POLE, 6); }
      if (k % 4 === 0) lamps.push({ p: P(q, sg * (base + 6), 0.9 + R * 0.52 + 5), s, I: 500 });
      if (k % 30 === 29) { close(first, v0); first = mb.i.length; v0 = mb.nv; prev = null; s -= 3; }
    }
    { const top = 0.9 + R * 0.52 + 5.6; let pr = null; for (let s = g.s0; s <= g.s1; s += 6) { const q = S(s), hw = q.width / 2, sg = sideOf(q, g.x, g.z) * g.dir, base = hw + WD + 2.0;
        const a = mb.vert(P(q, sg * base, top), [0, -1, 0], s, 0, MAT.WALL, 5, 0, 0), b = mb.vert(P(q, sg * (base + R * 0.85 + 1.8), top + 1.2), [0, -1, 0], s, 1, MAT.WALL, 5, 0, 0);
        if (pr) mb.quad(pr[0], a, b, pr[1]); pr = [a, b]; } }
    close(first, v0); }

  // ---- 6. start/finish gantry ----
  { const first = mb.i.length, v0 = mb.nv, q = S(12), hw = q.width / 2, t = flat(q.t), r = flat(q.r);
    for (const sg of [-1, 1]) box(add(P(q, sg * (hw + WD + 0.8), 0), [0, 1, 0], 4.2), sc(r, 0.5), [0, 4.6, 0], sc(t, 0.5), MAT.WALL, 3);
    box(add(q.p, [0, 1, 0], 7.6), sc(r, hw + WD + 1.3), [0, 0.9, 0], sc(t, 0.6), MAT.WALL, 3);
    close(first, v0); }

  // ---- LED dot text: one quad per character, uv 0..1, aux = (char code, colour, seed) ----
  const text = (str, c, right, up, nn, hgt, col, seed, slant = 0) => { const N = str.length, w = hgt * 0.78, L = N * w; let o = add(c, right, -L / 2);
    for (let k = 0; k < N; k++) { const code = Math.max(0, CHARS.indexOf(str[k])), a = add(o, nn, 0.03), b = add(a, right, w), cc = add(add(b, up, hgt), right, hgt * slant), d = add(add(a, up, hgt), right, hgt * slant);
      if (code) quad(a, b, cc, d, nn, MAT.TEXT, code, col, seed); o = add(o, right, w); } };

  // ---- 7. sign pylons: column, LED screen, name cabinet facing both directions of travel ----
  for (const p of E.pylons || []) { const first = mb.i.length, v0 = mb.nv, q = S(p.s), hw = q.width / 2, sg = sideOf(q, p.x, p.z), t = flat(q.t), r = flat(q.r), col = Math.floor(hsh(p.seed, 3) * 6);
    const K = p.style === 'big' ? 1.9 : 1;   // 'big': the giant LED marquee some resorts run along the Strip
    const base = P(q, sg * (hw + WD + 10 + (K - 1) * 6), 0), g = gnd(base[0], base[2]), B = [base[0], g, base[2]], W = K > 1 ? 30 : Math.min(18, Math.max(11, p.name.length * 1.25));
    box(add(B, [0, 1, 0], 9 * K), [0.9 * K, 0, 0], [0, 9.5 * K, 0], [0, 0, 0.9 * K], MAT.WALL, 4);
    box(add(B, [0, 1, 0], 23.5 * K), sc(r, W / 2), [0, 5.2 * K, 0], sc(t, 0.7), MAT.WALL, 4, );
    box(add(B, [0, 1, 0], 33.5 * K), sc(r, W / 2 + 0.6), [0, 3.2 * K, 0], sc(t, 0.9), MAT.WALL, 4);
    for (const f of [-1, 1]) { const nn = sc(t, f), right = sc(r, -f), cS = add(add(B, [0, 1, 0], 18.6 * K), nn, 0.72), hS = 4.7 * K, wS = W / 2 - 0.4;
      quad(add(add(cS, right, -wS), [0, 1, 0], 0), add(add(cS, right, wS), [0, 1, 0], 0), add(add(cS, right, wS), [0, 1, 0], 2 * hS), add(add(cS, right, -wS), [0, 1, 0], 2 * hS), nn, MAT.SCREEN, p.seed, 0, 0);
      text(p.name.toUpperCase(), add(add(B, [0, 1, 0], 31.6 * K + (K - 1) * 0.6), nn, 0.92), right, [0, 1, 0], nn, Math.min(3.6 * K, (W + 0.4) / (p.name.length * 0.78)), K > 1 ? 1 : col, p.seed); }
    // entrance canopy (porte-cochere) set back behind the pylon, warm downlights underneath
    const cc = P(q, sg * (hw + WD + 30), 0), gc = gnd(cc[0], cc[2]);
    if (tr.clearOf(cc[0], cc[2], 6)) { box([cc[0], gc + 7, cc[2]], sc(t, 14), [0, 0.5, 0], sc(r, 8), MAT.WALL, 5); for (const a of [-1, 1]) for (const b2 of [-1, 1]) { const pc = add(add([cc[0], gc, cc[2]], t, a * 12), r, b2 * 6.5); mb.cyl(pc, [1, 0, 0], [0, 0, 1], [0, 1, 0], 0.45, -0.5, 6.6, MAT.WALL, 8, 6); }
      lamps.push({ p: [cc[0], gc + 6.2, cc[2]], s: p.s, I: 600 }); }
    close(first, v0); }

  // ---- 8. names on landmark facades, near the top of the face that looks at the road ----
  for (const R of E.roofNames || []) { const first = mb.i.length, v0 = mb.nv, [ax, az] = R.a, [bx, bz] = R.b, L = Math.hypot(bx - ax, bz - az), e = [(bx - ax) / L, 0, (bz - az) / L], mid = [(ax + bx) / 2, 0, (az + bz) / 2];
    let nn = [e[2], 0, -e[0]]; if (tr.distRoad(mid[0] + nn[0] * 6, mid[2] + nn[2] * 6) > tr.distRoad(mid[0] - nn[0] * 6, mid[2] - nn[2] * 6)) nn = neg(nn);
    const scr = R.style === 'script', right = cross(neg(nn), [0, 1, 0]), str = R.name.toUpperCase(), hgt = Math.min(scr ? 14 : 9, Math.max(scr ? 6 : 2.5, 0.85 * L / (str.length * (scr ? 0.95 : 0.78)))), g0 = Math.min(gnd(ax, az), gnd(bx, bz));
    const y = scr ? g0 + R.top + 0.5 : g0 + Math.max(6, R.top - hgt - 3); text(str, [mid[0] + nn[0] * 0.4, y, mid[2] + nn[2] * 0.4], right, [0, 1, 0], nn, hgt, scr ? 0 : Math.floor(hsh(L, 7) * 6), Math.floor(L), scr ? 0.3 : 0);   // 'script': a gold signature that leans like handwriting
    close(first, v0); }

  // ---- 9. colonnade with fountain jets along a frontage ----
  for (const c of E.colonnades || []) { const first = mb.i.length, v0 = mb.nv; let pt = null;
    for (let s = c.s0; s <= c.s1; s += 7) { const q = S(s), sg = sideOf(q, c.x, c.z), b = P(q, sg * (q.width / 2 + c.off), 0), g = gnd(b[0], b[2]), B = [b[0], g, b[2]];
      mb.cyl(B, [1, 0, 0], [0, 0, 1], [0, 1, 0], 0.75, -0.5, 12.5, MAT.WALL, 10, 6); if (pt) { const m = [(pt[0] + B[0]) / 2, (pt[1] + B[1]) / 2 + 13.2, (pt[2] + B[2]) / 2], d = [B[0] - pt[0], 0, B[2] - pt[2]], Ld = Math.hypot(d[0], d[2]) || 1; box(m, sc(d, 0.5 + 0.6 / Ld), [0, 0.7, 0], [-d[2] / Ld * 1.1, 0, d[0] / Ld * 1.1], MAT.WALL, 6); }
      pt = B;
      const j = add(P(q, sg * (q.width / 2 + c.off - 6), 0), [0, 0, 0], 0), gj = gnd(j[0], j[2]) - 0.2, ph = hsh(s, 5);
      for (const [dx, dz] of [[1, 0], [0, 1]]) { const nn = [dz, 0, -dx], JW = 0.7, JH = 9; quad([j[0] - dx * JW, gj, j[2] - dz * JW], [j[0] + dx * JW, gj, j[2] + dz * JW], [j[0] + dx * JW, gj + JH, j[2] + dz * JW], [j[0] - dx * JW, gj + JH, j[2] - dz * JW], nn, MAT.JET, ph, JH, 0); } }
    close(first, v0); }

  // ---- 10. shaped landmarks ----
  for (const sh of E.shapes || []) { const first = mb.i.length, v0 = mb.nv, fN = [Math.cos(sh.face), 0, Math.sin(sh.face)], ax = [-fN[2], 0, fN[0]], g = gnd(sh.x, sh.z) - 1, O = [sh.x, g, sh.z];
    if (sh.type === 'guitar') {   // upright guitar slab facing the road: body bouts, waist, neck, headstock; blue glass, neon outline and strings
      const H = sh.h, hwOf = y => { const e = (cy, rx, ry) => { const t = (y - cy) / ry; return Math.abs(t) < 1 ? rx * Math.sqrt(1 - t * t) : 0; };
        if (y <= 122) return Math.max(e(42, 50, 44), e(95, 38, 30), y > 52 && y < 82 ? 30 : 0, 4); if (y <= H - 18) return 9; return 9 + 5 * Math.min(1, (y - (H - 18)) / 5); };
      const ys = []; for (let y = 0; y <= H; y += 3) ys.push(y); if (ys.at(-1) !== H) ys.push(H);
      const poly = [...ys.map(y => [hwOf(y), y]), ...ys.slice().reverse().map(y => [-hwOf(y), y])], D = 12, lv = H / 3.1;
      const at = (x, y, d) => add(add(add(O, ax, x), [0, 1, 0], y), fN, d);
      for (const f of [-1, 1]) { const nn = sc(fN, f), v1 = mb.nv; for (const [x, y] of poly) mb.vert(at(x, y, f * D), nn, x + 60, y, MAT.BUILD, 0.31, 8, lv); const tt = earcut(poly); for (let k = 0; k < tt.length; k += 3) mb.i.push(v1 + tt[k], v1 + tt[k + 1], v1 + tt[k + 2]); }
      let u = 0; for (let k = 0; k < poly.length; k++) { const [x0, y0] = poly[k], [x1, y1] = poly[(k + 1) % poly.length], L = Math.hypot(x1 - x0, y1 - y0); if (L < 0.01) continue; const nn = nrm(add(sc(ax, (y1 - y0) / L), [0, 1, 0], -(x1 - x0) / L));
        quad(at(x0, y0, -D), at(x1, y1, -D), at(x1, y1, D), at(x0, y0, D), nn, MAT.BUILD, 0.31, 8, lv, [[u, y0], [u + L, y1], [u + L, y1], [u, y0]]); u += L; }
      for (let k = 0; k < poly.length; k += 1) { const [x0, y0] = poly[k], [x1, y1] = poly[(k + 1) % poly.length]; if (y0 < 1 && y1 < 1) continue; const a = at(x0 * 1.01, y0, D + 0.3), b = at(x1 * 1.01, y1, D + 0.3); const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], Ld = Math.hypot(...d); if (Ld > 0.01) { const Y = sc(d, 1 / Ld), X = nrm(cross(Y, fN)), Z = cross(Y, X); mb.cyl(a, X, Z, Y, 0.45, 0, Ld, MAT.NEON, 5, 1); } }
      for (let k = 0; k < 6; k++) { const x = -5 + k * 2; const a = at(x, 30, D + 0.6), b = at(x * 0.8, H - 4, D + 0.6), d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], Ld = Math.hypot(...d), Y = sc(d, 1 / Ld), X = nrm(cross(Y, fN)), Z = cross(Y, X); mb.cyl(a, X, Z, Y, 0.22, 0, Ld, MAT.NEON, 4, 2); }
    }
    if (sh.type === 'campanile') {   // brick bell tower: square shaft, open belfry, pyramid roof, gold finial
      const w = 6, H = sh.h, sq = (y0, y1, hw, mat, a0 = 0) => box(add(O, [0, 1, 0], (y0 + y1) / 2), sc(ax, hw), [0, (y1 - y0) / 2, 0], sc(fN, hw), mat, a0);
      sq(0, H * 0.72, w, MAT.WALL, 6); sq(H * 0.72, H * 0.8, w + 0.6, MAT.WALL, 6); sq(H * 0.8, H * 0.83, w + 0.9, MAT.WALL, 6);
      const tip = add(O, [0, 1, 0], H), c4 = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => add(add(add(O, [0, 1, 0], H * 0.83), ax, a * (w + 0.9)), fN, b * (w + 0.9)));
      for (let k = 0; k < 4; k++) { const a = c4[k], b = c4[(k + 1) % 4], nn = nrm(cross([b[0] - a[0], b[1] - a[1], b[2] - a[2]], [tip[0] - a[0], tip[1] - a[1], tip[2] - a[2]])); mb.quad(mb.vert(a, nn, 0, 0, MAT.WALL, 6, 0, 0), mb.vert(b, nn, 1, 0, MAT.WALL, 6, 0, 0), mb.vert(tip, nn, 0.5, 1, MAT.WALL, 6, 0, 0), mb.vert(tip, nn, 0.5, 1, MAT.WALL, 6, 0, 0)); }
      mb.cyl(tip, [1, 0, 0], [0, 0, 1], [0, 1, 0], 0.5, 0, 5, MAT.NEON, 6, 2);
    }
    if (sh.type === 'cloud') {    // tilted oval canopy, 146 x 49 m, 29-39 m up, projection screen underneath
      const RX = 73, RZ = 24.5, K = 48, y0 = 29, y1 = 39, ring = [];
      for (let k = 0; k < K; k++) { const a = k / K * Math.PI * 2, lx = Math.cos(a) * RX, lz = Math.sin(a) * RZ, y = y0 + (y1 - y0) * (lx / RX * 0.5 + 0.5); ring.push([lx, lz, y]); }
      const at = (lx, lz, y) => add(add(add(O, ax, lx), fN, -lz - RZ - 4), [0, 1, 0], y);
      const top = ring.map(([lx, lz, y]) => at(lx, lz, y + 1.6)), bot = ring.map(([lx, lz, y]) => at(lx, lz, y)), poly = ring.map(([lx, lz]) => [lx, lz]), tt = earcut(poly);
      const vt = mb.nv; for (const p of top) mb.vert(p, [0, 1, 0], 0, 0, MAT.CONCRETE, 0, 0, 0); for (let k = 0; k < tt.length; k += 3) mb.i.push(vt + tt[k], vt + tt[k + 1], vt + tt[k + 2]);
      const vb = mb.nv; ring.forEach(([lx, lz], k) => mb.vert(bot[k], [0, -1, 0], lx / (2 * RX) + 0.5, lz / (2 * RZ) + 0.5, MAT.SCREEN, 777, 0, 0)); for (let k = 0; k < tt.length; k += 3) mb.i.push(vb + tt[k], vb + tt[k + 2], vb + tt[k + 1]);
      for (let k = 0; k < K; k++) { const j = (k + 1) % K, nn = flat(add(sc(ax, ring[k][0]), fN, -ring[k][1])); quad(bot[k], bot[j], top[j], top[k], nn, MAT.WALL, 2); }
      for (const lx of [-50, -18, 18, 50]) { const b = at(lx, 0, 0), yt = y0 + (y1 - y0) * (lx / RX * 0.5 + 0.5); mb.cyl(b, [1, 0, 0], [0, 0, 1], [0, 1, 0], 1.1, -1, yt, MAT.POLE, 8); }
    }
    close(first, v0); }
}
