// AI driver: follows a racing line with a grade-aware speed profile and drives through the same
// input struct as the player (steer, throttle, brake). Pure module.
import { TUNE } from './sim.js';
const clamp = (x, a, b) => x < a ? a : x > b ? b : x;
const wrap = a => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
const sm = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const gauss = (arr, sig) => { const r = Math.ceil(sig * 3), k = []; let ks = 0; for (let i = -r; i <= r; i++) { const v = Math.exp(-0.5 * (i / sig) ** 2); k.push(v); ks += v; } const n = arr.length, o = new Float32Array(n); for (let i = 0; i < n; i++) { let s = 0; for (let j = -r; j <= r; j++) s += arr[clamp(i + j, 0, n - 1)] * k[j + r]; o[i] = s / ks; } return o; };

export const BOT = { aLat: 9.686, vMax: 39, brake: 7.187, accel: 4, hairpinMin: 11.899, lookBase: 3.903, lookGain: 0.3, steerGain: 3.393, driftCurv: 0.042, tap: 0.14, dBase: 0.052, dGain: 1.2, leadA: 0.308, leadB: 0.855, lineIn: 1.734, lineOut: 0.871, curvK: 0.817, brakeGain: 0.234, gutAvoid: 1.5, gutEdge: 0.35, gutSteer: 2.5, dmgSlow: 0.12, lineGut: 0.6, gutEdgeV: 0.02, tcBeta: 0.12, tcGain: 6, steerTd: 0.14, paceK: 1, gutAhead: 15, offSlow: 0.16 };

// per-course bot parameters from the course's random search (track.json bot.fwd / bot.rev); none for Haruna
export const courseBot = tr => (tr.meta.bot && tr.meta.bot[tr.meta.reversed ? 'rev' : 'fwd']) || {};
export function buildLine(tr, T = TUNE, B = BOT) {
  const n = tr.n, st = tr.step, SF = tr.SF, u = new Float32Array(n), lim = new Float32Array(n);
  for (let i = 0; i < n; i++) { const k = tr.f[i * SF + 11]; u[i] = -Math.sign(k) * sm(1 / 140, 1 / 26, Math.abs(k)); lim[i] = tr.f[i * SF + 10] / 2 - T.halfWidth - 0.35; }
  const sd = tr.sides().gut, limL = new Float32Array(n), limR = new Float32Array(n);   // a sliding tail swings out: more room on a gutter side
  const w = Math.round(B.gutAhead / st), gmax = (a, i) => { let m = 0; for (let j = Math.max(0, i - w); j <= Math.min(n - 1, i + w); j++) m = Math.max(m, a[j]); return m; };   // a gutter that starts mid-bend counts from before it starts
  for (let i = 0; i < n; i++) { limL[i] = lim[i] - B.lineGut * gmax(sd[0], i); limR[i] = lim[i] - B.lineGut * gmax(sd[1], i); }
  const gn = gauss(u, 9), gw = gauss(u, 34), d = new Float32Array(n);
  for (let i = 0; i < n; i++) d[i] = clamp(lim[i] * (B.lineIn * gn[i] - B.lineOut * (gw[i] - 0.35 * gn[i])), -limL[i], limR[i]);
  const dl = gauss(d, 3), v = new Float32Array(n);
  for (let i = 0; i < n; i++) { const k = Math.abs(tr.f[i * SF + 11]); v[i] = Math.min(B.vMax, Math.max(k > 1 / 30 ? B.hairpinMin : 0, Math.sqrt(B.aLat / Math.max(1e-4, k * B.curvK)))); }
  for (let i = n - 2; i >= 0; i--) { const gy = tr.f[i * SF + 4]; v[i] = Math.min(v[i], Math.sqrt(v[i + 1] ** 2 + 2 * Math.max(2, B.brake + 9.81 * gy) * st)); }
  for (let i = 1; i < n; i++) { const gy = tr.f[i * SF + 4]; v[i] = Math.min(v[i], Math.sqrt(v[i - 1] ** 2 + 2 * Math.max(1, B.accel - 9.81 * gy) * st)); }
  const at = (arr, s) => { const x = clamp(s / st, 0, n - 1.001), i = Math.floor(x); return arr[i] + (arr[i + 1] - arr[i]) * (x - i); };
  return { d: dl, v, dAt: s => at(dl, s), vAt: s => at(v, s) };
}
export const newBot = () => ({ tapT: 0, tapDir: 0, cool: 0 });

export function botInput(c, tr, line, b, dt, T = TUNE, B = BOT) {
  const v = Math.hypot(c.vx, c.vy), la = B.lookBase + B.lookGain * v, st = Math.min(tr.length - 1, c.s + la);
  const wl = tr.f[Math.min(tr.n - 1, Math.round(st / tr.step)) * tr.SF + 10] / 2 - T.halfWidth - 0.3, gl = tr.gutAt(st, 0), gr = tr.gutAt(st, 1);
  const tp = tr.at(st, b.dOff ? clamp(line.dAt(st) + b.dOff, -wl + B.gutAvoid * gl, wl - B.gutAvoid * gr) : line.dAt(st), 0), dir = Math.atan2(tp[0] - c.x, -(tp[2] - c.z));
  const moveDir = c.psi + (v > 3 ? Math.atan2(c.vy, Math.max(c.vx, 0.5)) : 0);
  let steer, throttle = 0, brake = 0;
  let vt = line.vAt(Math.min(tr.length - 1, c.s + 0.18 * v + 2));
  vt *= B.paceK * (B.courseK || 1) * (1 - B.offSlow * Math.min(1, Math.abs(b.dOff || 0) / 2) * clamp((v - 18) / 14, 0, 1)); if (b.pace) vt *= B.paceV == null ? b.pace : 1 - (1 - b.pace) * clamp((vt - B.paceV * B.hairpinMin) / B.hairpinMin, 0, 1);   // per-course paceV: a slower pace slows only where the line is above paceV x hairpin speed, so hairpin drifts keep their tuned speed (slowing them makes the bot brake mid-drift and slide out tail-first); off the racing line (passing, making room): less grip to use (only matters fast)
  if (c.wdmg) { const nd = c.wdmg[0] + c.wdmg[1] + c.wdmg[2] + c.wdmg[3]; if (nd) vt *= 1 - B.dmgSlow * nd; }   // nurse a damaged car home
  if (b.vCap != null) vt = Math.min(vt, b.vCap);
  if (c.drift) {
    b.pe = null; const err = wrap(dir - moveDir) * c.driftDir;          // > 0: need to turn harder into the drift
    steer = c.driftDir * (err >= -0.04 ? clamp(B.dBase + B.dGain * err, 0, 1) : Math.max(-0.5, 3 * err));
    if (v > vt + 1.2) { brake = clamp((v - vt) * 0.22, 0, 0.8); throttle = 0.15; } else throttle = clamp(0.7 + (vt - v) * 0.15, 0.5, 1);
  } else {
    const err = wrap(dir - c.psi), de = b.pe == null ? 0 : wrap(err - b.pe) / dt; b.pe = err;   // PD on heading: damping stops heavier cars weaving
    steer = clamp(B.steerGain * (err + B.steerTd * de), -1, 1);
    if (v > vt + 0.8) brake = clamp((v - vt) * B.brakeGain, 0, 1); else throttle = clamp((vt - v) * 0.45 + 0.25, 0, 1);
    if (b.cool <= 0) { const ex = Math.abs(c.beta) - B.tcBeta; if (ex > 0) throttle *= clamp(1 - ex * B.tcGain, 0.15, 1); }   // tail out with no drift planned: feed the throttle in gently
  }
  if (b.pace && B.paceThr) throttle *= 1 - (1 - b.pace) * B.paceThr;   // per-course paceThr: a slower pace also feeds less throttle (corner exits, climbs)
  // keep the wheels off a gutter edge, the way a driver backs off when the tyres reach the white line
  for (let w = 0; w < 4; w++) { const side = w % 2, e = c.we ? c.we[w] : -9, m = B.gutEdge + B.gutEdgeV * v; if (e > -m && Math.max(tr.gutAt(c.s, side), tr.gutAt(Math.min(tr.length - 1, c.s + 0.6 * v), side)) >= 0.5) { const k = clamp((e + m) * B.gutSteer, 0, 0.6) * (w < 2 ? 1 : 0.6); steer = clamp(steer + (side ? -k : k), -1, 1); if (v > 12) { throttle = Math.min(throttle, 0.5 - 0.5 * clamp((e + m) / m, 0, 1)); if (v > 22 && e > -m * 0.5) brake = Math.max(brake, 0.3); } } }
  // drift entry: brake tap + steer when a tight bend is coming
  b.cool -= dt;
  if (b.tapT > 0) { b.tapT -= dt; brake = Math.max(brake, 0.9); throttle = 0; steer = b.tapDir; }
  else if (!c.drift && b.cool <= 0 && v > T.driftMinSpeed + 1.5) {
    let kmax = 0, ksign = 0; const SF = tr.SF;
    for (let ds = B.leadA * v; ds <= B.leadB * v + 6; ds += 2) { const i = Math.min(tr.n - 1, Math.round((c.s + ds) / tr.step)), k = tr.f[i * SF + 11]; if (Math.abs(k) > kmax) { kmax = Math.abs(k); ksign = Math.sign(k); } }
    if (kmax > B.driftCurv) { b.tapT = B.tap; b.tapDir = -ksign; b.cool = 1.6; }
  }
  return { steer, throttle, brake, hb: 0, up: 0, down: 0 };
}
