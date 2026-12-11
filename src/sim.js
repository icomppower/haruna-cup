import { GUTTER } from './track.js';
// Car simulation: fixed 120 Hz, deterministic, track-relative collision. Pure module (browser + Node).
// Body frame: x forward, y right, yaw positive = turning right. World: X east, Y up, Z south.
// Heading psi: 0 = north (-Z), increasing clockwise seen from above.
export const DT = 1 / 120;

// Every handling value lives here. The T panel edits this object; save/load is plain JSON.
// Handling presets per course type, applied on top of TUNE + the car's own values. 'touge' is the game as tuned on
// Haruna (no change). 'circuit': street circuits are grip and top speed, not drift: more tyre, less drift assist,
// a later automatic drift entry and taller final drive for the long straights.
export const PRESETS = {
  touge: { mul: {}, set: {} },
  circuit: { mul: { muFront: 1.06, muRear: 1.09, assistGain: 0.6, driftTurnAssist: 0.5, driftSpeedKeep: 0.92, finalDrive: 0.86, entryKick: 0.7 }, set: { autoEnterAngle: 0.42 } },
};
export function applyPreset(T, name) { const P = PRESETS[name]; if (!P || name === 'touge') return T; const o = { ...T }; for (const [k, m] of Object.entries(P.mul)) o[k] = T[k] * m; return Object.assign(o, P.set); }
export const TUNE = {
  // chassis
  mass: 960, inertia: 1350, wheelbase: 2.4, cgToFront: 1.15, cgHeight: 0.48, halfWidth: 0.82,
  // tyres (grip model underneath)
  muFront: 1.5, muRear: 1.48, tyreB: 9.0, tyreC: 1.35, tyreFalloff: 0.12,
  // steering
  steerMaxLow: 0.56, steerMaxHigh: 0.10, steerSpeedRef: 34, steerRate: 5.0, yawDamp: 0.35,
  // engine and drivetrain
  powerScale: 1.75, frontDrive: 0, torque: null, idleRpm: 950, redline: 7700, gears: [3.59, 2.02, 1.38, 1.0, 0.86], finalDrive: 4.3, wheelRadius: 0.29,
  upshiftRpm: 7300, downshiftRpm: 4300, shiftTime: 0.16, engineBrake: 0.9,
  // brakes and resistance
  brakeDecel: 10.5, brakeFrontBias: 0.7, handbrakeDecel: 4.0, drag: 0.42, rolling: 0.18,
  // drift entry
  driftMinSpeed: 11, brakeTapWindow: 0.4, brakeTapSteer: 0.3, flickWindow: 0.32, flickSwing: 1.1, autoEnterAngle: 0.3, entryKick: 0.75,
  // holding the drift
  driftRearGrip: 0.854, driftAngleMin: 0.26, driftAngleMax: 0.666, driftThrottleAngle: 0.35, assistGain: 3.4, assistYawDamp: 0.55, assistMaxSteer: 0.62,
  driftSpeedKeep: 0.72, driftYawAuthority: 1.0, assistTorque: 10, assistTorqueDamp: 3.2, driftCircleMin: 0.72, spinGuard: 14, driftTurnAssist: 5.012,
  // exit
  exitAngle: 0.09, exitSteer: 0.22, exitTime: 0.12, gripBlendTime: 0.35,
  // walls
  // car-to-car contact
  carLength: 4.1, carWidth: 1.66, carBounce: 0.25,
  wallRestitution: 0.12, wallScrub: 0.06, wallScrubAngle: 0.55, wallDrag: 0.5, wallAlign: 2.2, wallMargin: 0.12,
  // gutters and verges. Walls: body edge this far past the asphalt on the cut (gutter) side and the rail side.
  trackHalf: 0.69, gutWallCut: 0.72, gutWallRail: 0.88,
  // penalty by speed when a wheel drops in (km/h): below jolt = jolt; jolt..crash = puncture / bent rim; above = crash
  gutJoltKmh: 40, gutCrashKmh: 90, gutJoltLoss: 0.05, gutDamageLoss: 0.12,
  gutGrip: 0.6, gutDrag: 1.6, gutHold: 4, vergeGrip: 0.78, vergeDrag: 0.9,
  // damage lasts the rest of the run: grip on that axle, steady pull towards the damaged side, drag
  dmgGrip: 0.82, dmgPull: 0.035, dmgDrag: 0.35,
  // crash: the caught wheel yanks the car into the slope or rail; inputs are ignored until it stops
  crashYaw: 2.4, crashDecel: 7, crashRearGrip: 0.35,
  // Haruna Cup event: first-time-player assists. Every event value lives in this one block.
  event: {
    on: true,
    steerIn: 0.25, steerOut: 0.15,                 // s: steering ramps to its target, and back to centre
    lockLoKmh: 40, lockHiKmh: 120, lockHi: 0.35,   // max lock: 100% below lockLo, down to lockHi at lockHiKmh
    autoThrottle: true, autoShift: true,
    brakeOver: 1.05,                               // auto brake above the bot's speed profile x this
    fenceLoss: 0.10, fencePush: 0.5, fenceEase: 6, // per contact: speed lost, metres pushed back, heading ease rate (1/s)
    noGutters: true,
    stuckS: 2, stuckKmh: 5, resetV: 0.7,           // stuck or backwards this long: back on the line at resetV x profile speed
    guide: true,
    sendHz: 4, sendHzBusy: 2, busyAt: 20, maxMsgs: 80, nearest: 8,   // live cars over Realtime Broadcast
  },
};
export const SURF = ['road', 'gutter', 'verge', 'terrain'];

const clamp = (x, a, b) => x < a ? a : x > b ? b : x;
const wrap = a => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
export const torqueAt = (rpm, T = TUNE) => { // Nm: the car's own curve (cars.js) or the twin-cam 1.6-ish default
  const cut = rpm > T.redline ? 0.2 : 1, P = T.torque;
  if (P) { if (rpm <= P[0][0]) return P[0][1] * cut; for (let i = 1; i < P.length; i++) if (rpm <= P[i][0]) { const [r0, n0] = P[i - 1], [r1, n1] = P[i]; return (n0 + (n1 - n0) * (rpm - r0) / (r1 - r0)) * cut; } return P[P.length - 1][1] * cut; }
  const x = clamp(rpm / 1000, 0.8, 8.2);
  return Math.max(0, 62 + 34 * x - 3.05 * x * x - 0.02 * x * x * x) * cut;
};
const tyre = (alpha, T) => { const p = Math.sin(T.tyreC * Math.atan(T.tyreB * alpha)); return p * (1 - T.tyreFalloff * Math.min(1, Math.abs(alpha) / 0.9)); };

export function newCar(tr, s = 60, d = -1.6) {
  const q = tr.sample(s), p = tr.at(s, d, 0);
  return {
    x: p[0], z: p[2], y: p[1], psi: Math.atan2(q.t[0], -q.t[2]), vx: 0, vy: 0, r: 0, s, d,
    steer: 0, delta: 0, gear: 1, rpm: 950, shiftT: 0, auto: true, ax: 0,
    drift: 0, driftDir: 0, driftT: 0, exitT: 0, gripK: 1, brakeEdgeT: 9, prevBrake: 0, steerHist: 0, steerHistT: 9, prevUp: 0, prevDown: 0,
    wsurf: [0, 0, 0, 0], we: [0, 0, 0, 0], wdrop: [0, 0, 0, 0], wdmg: [0, 0, 0, 0], gutT: [9, 9, 9, 9], gutEvt: null, gutN: { jolt: 0, damage: 0, crash: 0 }, crash: null, crashed: false,
    wall: 0, wallHits: 0, wallT: 9, ayLast: 0, flick: 0, betaTarget: 0, slip: 0, beta: 0, slipF: 0, slipR: 0, t: 0, step: 0, throttle: 0, brake: 0, done: false,
  };
}

// inputs are quantised so a recording replays bit-for-bit
export const packInput = (i) => ({ steer: Math.round(clamp(i.steer, -1, 1) * 127), throttle: Math.round(clamp(i.throttle, 0, 1) * 255), brake: Math.round(clamp(i.brake, 0, 1) * 255), hb: i.hb ? 1 : 0, up: i.up ? 1 : 0, down: i.down ? 1 : 0 });

export function stepCar(c, inp, tr, T = TUNE) {
  const dt = DT, cr0 = c.crash, steerIn = cr0 ? 0 : inp.steer / 127, thr = cr0 ? 0 : inp.throttle / 255, brk = cr0 ? 0.25 : inp.brake / 255, hb = cr0 ? 0 : inp.hb;
  if (c.crashed) { c.vx = c.vy = c.r = 0; c.t += dt; c.step++; return c; }
  const a = T.cgToFront, b = T.wheelbase - a, m = T.mass, g = 9.81;
  const q = tr.sample(c.s), psiT = Math.atan2(q.t[0], -q.t[2]), rel = wrap(c.psi - psiT);
  const speed = Math.hypot(c.vx, c.vy), vxs = Math.max(Math.abs(c.vx), 2.0);
  const beta = Math.atan2(c.vy, Math.max(c.vx, 0.5));
  // ---- steering input filter ----
  c.steer += clamp(steerIn - c.steer, -T.steerRate * dt, T.steerRate * dt);
  // ---- gearbox ----
  if (c.shiftT > 0) c.shiftT -= dt;
  const ratio = T.gears[c.gear - 1] * T.finalDrive, wheelRpm = Math.max(0, c.vx) / (2 * Math.PI * T.wheelRadius) * 60;
  c.rpm = Math.max(T.idleRpm, wheelRpm * ratio);
  if (c.auto) {
    if (c.rpm > T.upshiftRpm && c.gear < T.gears.length && c.shiftT <= 0) { c.gear++; c.shiftT = T.shiftTime; }
    else if (c.gear > 1 && c.shiftT <= 0 && wheelRpm * T.gears[c.gear - 2] * T.finalDrive < T.downshiftRpm + 900) { if (c.rpm < T.downshiftRpm) { c.gear--; c.shiftT = T.shiftTime; } }
  } else {
    if (inp.up && !c.prevUp && c.gear < T.gears.length) { c.gear++; c.shiftT = T.shiftTime; }
    if (inp.down && !c.prevDown && c.gear > 1 && wheelRpm * T.gears[c.gear - 2] * T.finalDrive < T.redline + 400) { c.gear--; c.shiftT = T.shiftTime; }
  }
  c.prevUp = inp.up; c.prevDown = inp.down;
  // ---- drift entry detection ----
  c.brakeEdgeT += dt; let tap = false; if (brk > 0.3 && c.prevBrake <= 0.3) c.brakeEdgeT = 0; if (brk <= 0.3 && c.prevBrake > 0.3 && c.brakeEdgeT < T.brakeTapWindow) tap = true; c.prevBrake = brk;
  c.steerHistT += dt; if (Math.abs(steerIn) > 0.5 && Math.sign(steerIn) !== Math.sign(c.steerHist)) { if (c.steerHist !== 0 && c.steerHistT < T.flickWindow && Math.abs(steerIn - c.steerHist) > T.flickSwing) c.flick = Math.sign(steerIn); c.steerHist = steerIn; c.steerHistT = 0; } else if (Math.abs(steerIn) > 0.5) { c.steerHist = steerIn; c.steerHistT = 0; }
  if (!c.drift && speed > T.driftMinSpeed) {
    let dir = 0;
    if (tap && Math.abs(steerIn) > T.brakeTapSteer) dir = Math.sign(steerIn);
    else if (hb && Math.abs(steerIn) > T.brakeTapSteer) dir = Math.sign(steerIn);
    else if (c.flick) dir = c.flick;
    else if (Math.abs(beta) > T.autoEnterAngle) dir = -Math.sign(beta);
    if (dir) { c.drift = 1; c.driftDir = dir; c.driftT = 0; c.exitT = 0; c.r += dir * T.entryKick; c.brakeEdgeT = 9; }
  }
  c.flick = 0;
  // ---- drift hold / exit ----
  if (c.drift) {
    c.driftT += dt;
    if (Math.abs(steerIn) > 0.6 && Math.sign(steerIn) === -c.driftDir && c.driftT > 0.35) { c.driftDir = -c.driftDir; c.r += c.driftDir * T.entryKick * 0.8; c.driftT = 0; } // transition
    const calm = Math.abs(beta) < T.exitAngle && steerIn * c.driftDir < T.exitSteer;
    c.exitT = calm ? c.exitT + dt : 0;
    if (c.exitT > T.exitTime || speed < T.driftMinSpeed * 0.55) { c.drift = 0; c.driftDir = 0; }
  }
  c.gripK += clamp((c.drift ? 0 : 1) - c.gripK, -dt / 0.12, dt / T.gripBlendTime);
  const rearGrip = T.driftRearGrip + (1 - T.driftRearGrip) * c.gripK;
  // ---- front wheel angle: player steering, or assist-driven countersteer in a drift ----
  const steerMax = T.steerMaxHigh + (T.steerMaxLow - T.steerMaxHigh) / (1 + (speed / T.steerSpeedRef) ** 2 * 6);
  const flow = Math.atan2(c.vy + a * c.r, vxs);                 // direction the front axle is actually moving
  let delta = c.steer * steerMax, betaTarget = 0;
  if (c.drift) {
    const sp = clamp(c.steer * c.driftDir, 0, 1), mag = sp < 0.06 ? 0 : T.driftAngleMin + (T.driftAngleMax - T.driftAngleMin) * sp;
    betaTarget = -c.driftDir * mag * (1 - T.driftThrottleAngle + T.driftThrottleAngle * thr);
    const rPath = c.ayLast / vxs;
    const u = clamp(T.assistGain * (beta - betaTarget) - T.assistYawDamp * (c.r - rPath), -0.2, 0.2) * T.driftYawAuthority;
    const opp = Math.min(0, c.steer * c.driftDir) * c.driftDir * steerMax * 1.6;   // steering against the slide passes straight through
    delta = clamp(flow + u + opp, -T.assistMaxSteer, T.assistMaxSteer);
    delta = delta * (1 - c.gripK) + c.steer * steerMax * c.gripK;
  }
  delta += T.dmgPull * ((c.wdmg[1] + 0.5 * c.wdmg[3]) - (c.wdmg[0] + 0.5 * c.wdmg[2]));   // a flat or bent wheel pulls towards its side
  c.delta = delta;
  // ---- loads ----
  const L = T.wheelbase, Nf = Math.max(0.15 * m * g, m * g * b / L - m * c.ax * T.cgHeight / L), Nr = Math.max(0.15 * m * g, m * g * a / L + m * c.ax * T.cgHeight / L);
  // ---- longitudinal ----
  const drive = c.shiftT > 0 ? 0 : torqueAt(c.rpm, T) * thr * T.powerScale * ratio * 0.9 / T.wheelRadius * (c.rpm >= T.redline ? 0 : 1);
  const engBrake = (1 - thr) * T.engineBrake * m * (c.rpm / 7000) * (c.vx > 1 ? 1 : 0);
  const brakeF = brk * T.brakeDecel * m, bF = brakeF * T.brakeFrontBias, bR = brakeF * (1 - T.brakeFrontBias) + (hb ? T.handbrakeDecel * m : 0);
  const sgn = c.vx > 0.3 ? 1 : c.vx < -0.3 ? -1 : c.vx / 0.3;
  let FxR = (drive - engBrake * sgn) * (1 - T.frontDrive) - bR * sgn, FxF = (drive - engBrake * sgn) * T.frontDrive - bF * sgn;   // frontDrive > 0: 4WD (engine braking splits too)
  const wg = (w) => (c.wsurf[w] === 1 ? T.gutGrip : c.wsurf[w] >= 2 ? T.vergeGrip : 1) * (c.wdmg[w] ? T.dmgGrip : 1);
  const kF = (wg(0) + wg(1)) / 2, kR = (wg(2) + wg(3)) / 2 * (cr0 ? T.crashRearGrip : 1);
  const capR = T.muRear * Nr * rearGrip * kR, capF = T.muFront * Nf * kF;
  FxR = clamp(FxR, -capR, capR); FxF = clamp(FxF, -capF, capF);
  // ---- lateral (from actual slip) ----
  const alphaF = flow - delta, alphaR = Math.atan2(c.vy - b * c.r, vxs);
  const circR = Math.max(c.drift ? T.driftCircleMin : 0, Math.sqrt(Math.max(0.12, 1 - (FxR / capR) ** 2))) * (hb ? 0.55 : 1), circF = Math.sqrt(Math.max(0.2, 1 - (FxF / capF) ** 2));
  const lowV = clamp(speed / 3, 0, 1);
  const FyF = -capF * circF * tyre(alphaF, T) * lowV, FyR = -capR * circR * tyre(alphaR, T) * lowV;
  // ---- grade and bank ----
  const cs = Math.cos(rel), sn = Math.sin(rel), gx = -g * (q.t[1] * cs + q.r[1] * sn), gy = -g * (-q.t[1] * sn + q.r[1] * cs);
  // ---- arcade speed keep: give back part of what the slide scrubs ----
  let keep = 0;
  const offRoad = c.wsurf[0] + c.wsurf[1] + c.wsurf[2] + c.wsurf[3] > 0;
  if (c.drift && thr > 0.2 && !offRoad) { const scrub = (FyF * Math.sin(delta) - (FyF * Math.cos(delta) + FyR) * Math.tan(beta)); keep = Math.max(0, scrub) * T.driftSpeedKeep * thr * (1 - c.gripK); }
  let rough = 0; for (let w = 0; w < 4; w++) rough += (c.wsurf[w] === 1 ? T.gutDrag : c.wsurf[w] >= 2 ? T.vergeDrag : 0) + (c.wdmg[w] ? T.dmgDrag : 0);
  const dragF = (T.drag * speed * speed + T.rolling * m + rough * m + (cr0 ? T.crashDecel * m : 0)) * (speed > 0.2 ? 1 : 0);   // gutters only ever take speed away
  const Fx = FxR + FxF * Math.cos(delta) - FyF * Math.sin(delta) + keep - dragF * (c.vx / Math.max(speed, 0.2));
  const Fy = FyF * Math.cos(delta) + FxF * Math.sin(delta) + FyR - dragF * (c.vy / Math.max(speed, 0.2));
  // arcade turn-in: steering into the slide pulls the path tighter without costing speed
  const turnIn = c.drift ? c.driftDir * T.driftTurnAssist * clamp(c.steer * c.driftDir, 0, 1) * (1 - c.gripK) * lowV : 0;
  const ax = Fx / m + gx, ay = Fy / m + gy + turnIn;
  let Mz = a * (FyF * Math.cos(delta) + FxF * Math.sin(delta)) - b * FyR - T.yawDamp * T.inertia * c.r * (c.drift ? 0.4 : 1) * lowV;
  if (c.drift) { // drift assist: hold the slide at the commanded angle even when the tyres are saturated
    const over = Math.max(0, Math.abs(beta) - T.driftAngleMax - 0.08) * Math.sign(beta);
    Mz += T.inertia * (1 - c.gripK) * lowV * (T.assistTorque * (beta - betaTarget) + T.spinGuard * over - T.assistTorqueDamp * (c.r - c.ayLast / vxs));
  }
  c.vx += (ax + c.vy * c.r) * dt; c.vy += (ay - c.vx * c.r) * dt; c.r += Mz / T.inertia * dt;
  if (c.vx < 0 && brk > 0 && thr === 0) c.vx = Math.min(0, c.vx + 4 * dt);
  c.ax += (ax - c.ax) * 0.2; c.ayLast = ay;
  c.psi = wrap(c.psi + c.r * dt);
  // ---- integrate position in the world, then re-project to track coordinates ----
  const fx = Math.sin(c.psi), fz = -Math.cos(c.psi), rx = Math.cos(c.psi), rz = Math.sin(c.psi);
  let wvx = fx * c.vx + rx * c.vy, wvz = fz * c.vx + rz * c.vy;
  c.x += wvx * dt; c.z += wvz * dt;
  let s = c.s, qq = q;
  for (let it = 0; it < 3; it++) { qq = tr.sample(s); const th = Math.hypot(qq.t[0], qq.t[2]), tx = qq.t[0] / th, tz = qq.t[2] / th; const along = (c.x - qq.p[0]) * tx + (c.z - qq.p[2]) * tz; const dd = (c.x - qq.p[0]) * -tz + (c.z - qq.p[2]) * tx; s = clamp(s + along / Math.max(0.35, 1 + dd * qq.curv), 0, tr.length - 0.01); }
  qq = tr.sample(s);
  const th = Math.hypot(qq.t[0], qq.t[2]), tx = qq.t[0] / th, tz = qq.t[2] / th, nx = -tz, nz = tx;   // n = right of the tangent
  let d = (c.x - qq.p[0]) * nx + (c.z - qq.p[2]) * nz;
  // ---- walls: clamp the lateral offset, scrub speed, never stop dead ----
  const gSide = tr.gutAt(s, d > 0 ? 1 : 0), lim = qq.width / 2 - T.halfWidth + T.gutWallRail + (T.gutWallCut - T.gutWallRail) * gSide;
  c.wall = 0;
  if (Math.abs(d) > lim) {
    const side = Math.sign(d), vOut = (wvx * nx + wvz * nz) * side, vAl = wvx * tx + wvz * tz;
    d = side * lim; c.x = qq.p[0] + nx * d; c.z = qq.p[2] + nz * d;
    const EV = T.event && T.event.on ? T.event : null;
    if (EV) {   // event fence: once per contact lose a little speed, step back towards the road, ease the heading; never spin or stop
      const fresh = c.wallT > 0.4, al = vAl * (fresh ? 1 - EV.fenceLoss : 1);
      if (fresh) { c.wallHits++; d = side * Math.max(0, lim - EV.fencePush); c.x = qq.p[0] + nx * d; c.z = qq.p[2] + nz * d; c.evEase = 0.5; }
      wvx = tx * al; wvz = tz * al; c.wallT = 0; c.drift = 0; c.driftDir = 0;
    } else if (vOut > 0) {
      const sp = Math.hypot(wvx, wvz) || 1, ang = vOut / sp, fresh = c.wallT > 0.3, k = fresh ? 1 - Math.min(0.3, T.wallScrub + T.wallScrubAngle * ang * ang) : 1 - T.wallDrag * dt;
      const nOut = -T.wallRestitution * vOut, al = vAl * k;
      wvx = tx * al + nx * side * nOut; wvz = tz * al + nz * side * nOut;
      if (c.wallT > 0.4) c.wallHits++;
      c.wallT = 0;
    } else { const k = 1 - T.wallDrag * dt; wvx *= k; wvz *= k; }
    c.vx = wvx * fx + wvz * fz; c.vy = wvx * rx + wvz * rz;
    const tgt = Math.atan2(tx, -tz) + (vAl < 0 ? Math.PI : 0), err = wrap(tgt - c.psi);
    if (EV) { c.r *= 1 - 8 * dt; }
    else if (!c.crash) { c.r += clamp(err * T.wallAlign, -3, 3) * dt * 6; c.r *= 1 - 2.5 * dt; }
    c.wall = side;
  }
  if (c.evEase > 0) { const EV = T.event, tgt = Math.atan2(tx, -tz), err = wrap(tgt - c.psi); c.psi = wrap(c.psi + err * Math.min(1, EV.fenceEase * dt)); c.r *= 1 - 6 * dt; c.evEase -= dt; }
  c.wallT += dt;
  wvx = fx * c.vx + rx * c.vy; wvz = fz * c.vx + rz * c.vy;
  gutters(c, tr, T, s, d, tx, tz, nx, nz, wvx, wvz, a, b, dt);
  c.s = s; c.d = d; c.y = qq.p[1] + qq.r[1] * d;
  c.beta = Math.atan2(c.vy, Math.max(c.vx, 0.5)) * clamp(speed / 4, 0, 1); c.slipF = alphaF; c.slipR = alphaR;
  c.slip = clamp(Math.max(Math.abs(alphaR), Math.abs(alphaF)) / 0.35, 0, 1) * clamp(speed / 6, 0, 1);
  c.throttle = thr; c.brake = brk; c.betaTarget = betaTarget;
  c.t += dt; c.step++;
  if (c.s >= tr.length - 30) c.done = true;
  return c;
}

// Per wheel: which surface it is on, the offset past the asphalt edge, the drop into the channel, and what
// happens at the moment a wheel drops into a gutter (judged on speed). Deterministic; runs after the walls.
function gutters(c, tr, T, s, d, tx, tz, nx, nz, wvx, wvz, a, b, dt) {
  const rel = wrap(c.psi - Math.atan2(tx, -tz)), cr = Math.cos(rel), sr = Math.sin(rel), v = Math.hypot(wvx, wvz), kmh = v * 3.6;
  let hold = 0;
  if (T.event && T.event.on && T.event.noGutters) { for (let w = 0; w < 4; w++) { c.wsurf[w] = 0; c.wdrop[w] = 0; c.we[w] = -1; c.gutT[w] += dt; } return; }   // event: gutters do nothing
  for (let w = 0; w < 4; w++) {
    const lx = w < 2 ? a : -b, ly = w % 2 ? T.trackHalf : -T.trackHalf, dw = d + lx * sr + ly * cr, sw = clamp(s + lx * cr - ly * sr, 0, tr.length - 0.01);
    const side = dw > 0 ? 1 : 0, g = tr.gutAt(sw, side), e = Math.abs(dw) - tr.sample(sw).width / 2;
    const surf = g >= 0.5 ? (e < 0.14 ? 0 : e <= GUTTER.outer ? 1 : e <= GUTTER.lipOut ? 2 : 3) : (e < 0.42 ? 0 : e <= GUTTER.rail ? 2 : 3);
    c.we[w] = e; c.wdrop[w] = surf === 1 ? Math.min(GUTTER.depth * g, 0.16) : surf === 2 && g < 0.5 ? -0.12 : 0;   // rail side: kerb lifts the wheel
    if (surf === 1 && c.wsurf[w] !== 1 && c.gutT[w] > 0.3 && !c.crash && v > 1) {
      const sg = side ? 1 : -1, kind = kmh >= T.gutCrashKmh ? 'crash' : kmh >= T.gutJoltKmh ? (w < 2 ? 'bent rim' : 'puncture') : 'jolt';
      if (kind === 'crash') { c.crash = { t: 0, w, side: sg, kmh, s }; c.drift = 0; c.driftDir = 0; c.r += sg * T.crashYaw; c.gutN.crash++; }
      else if (kind === 'jolt') { c.vx *= 1 - T.gutJoltLoss; c.vy *= 1 - T.gutJoltLoss; c.r += sg * 0.08; c.gutN.jolt++; }
      else { c.wdmg[w] = 1; c.vx *= 1 - T.gutDamageLoss; c.vy *= 1 - T.gutDamageLoss; c.r += sg * 0.3; c.gutN.damage++; }
      c.gutEvt = { kind, kmh: Math.round(kmh), w, t: c.t, s: Math.round(s), n: (c.gutEvt ? c.gutEvt.n : 0) + 1 };
    }
    c.gutT[w] = surf === 1 ? 0 : c.gutT[w] + dt; c.wsurf[w] = surf;
    if (surf === 1) hold = side ? 1 : -1;
  }
  // a wheel in the channel has to climb the inner wall to get out: lateral speed back towards the road is held
  if (hold) { const vl = wvx * nx + wvz * nz; if (vl * hold < 0) { const k = vl * Math.min(1, T.gutHold * dt), fx = Math.sin(c.psi), fz = -Math.cos(c.psi), rx = Math.cos(c.psi), rz = Math.sin(c.psi); wvx -= nx * k; wvz -= nz * k; c.vx = wvx * fx + wvz * fz; c.vy = wvx * rx + wvz * rz; } }
  if (c.crash) { c.crash.t += dt; if (v < 1.2 || c.crash.t > 3.5) { c.crashed = true; c.vx = c.vy = c.r = 0; } }
}

// Two cars touching: oriented boxes, separated along the axis of least overlap, closing speed traded
// between them. Neither car is ever stopped dead.
export function collideCars(a, b, tr, T = TUNE) {
  const rx = b.x - a.x, rz = b.z - a.z; if (rx * rx + rz * rz > (T.carLength + 1) ** 2) return false;
  const hl = T.carLength / 2, hw = T.carWidth / 2;
  const ax = (c) => [[Math.sin(c.psi), -Math.cos(c.psi)], [Math.cos(c.psi), Math.sin(c.psi)]];   // forward, right
  const A = ax(a), B = ax(b); let best = 1e9, nx = 0, nz = 0;
  for (const n of [A[0], A[1], B[0], B[1]]) {
    const ext = (X) => hl * Math.abs(X[0][0] * n[0] + X[0][1] * n[1]) + hw * Math.abs(X[1][0] * n[0] + X[1][1] * n[1]);
    const d = rx * n[0] + rz * n[1], ov = ext(A) + ext(B) - Math.abs(d); if (ov <= 0) return false;
    if (ov < best) { best = ov; const s = d < 0 ? -1 : 1; nx = n[0] * s; nz = n[1] * s; }
  }
  const pen = best * 0.5; a.x -= nx * pen; a.z -= nz * pen; b.x += nx * pen; b.z += nz * pen;      // n points from a to b
  const wa = [A[0][0] * a.vx + A[1][0] * a.vy, A[0][1] * a.vx + A[1][1] * a.vy], wb = [B[0][0] * b.vx + B[1][0] * b.vy, B[0][1] * b.vx + B[1][1] * b.vy];
  const vn = (wb[0] - wa[0]) * nx + (wb[1] - wa[1]) * nz;
  if (vn < 0) {
    const j = -(1 + T.carBounce) * vn * 0.5;
    wa[0] -= nx * j; wa[1] -= nz * j; wb[0] += nx * j; wb[1] += nz * j;
    a.vx = wa[0] * A[0][0] + wa[1] * A[0][1]; a.vy = wa[0] * A[1][0] + wa[1] * A[1][1]; b.vx = wb[0] * B[0][0] + wb[1] * B[0][1]; b.vy = wb[0] * B[1][0] + wb[1] * B[1][1];
    a.bump = b.bump = Math.min(1, Math.abs(vn) / 4 + 0.2);
  }
  return true;
}

// position + orientation for rendering
export function carPose(c, tr) {
  const q = tr.sample(c.s), f = [Math.sin(c.psi), 0, -Math.cos(c.psi)];
  // tilt the forward vector onto the road plane
  const up = q.u, dn = f[0] * up[0] + f[2] * up[2], fw = [f[0] - up[0] * dn, -up[1] * dn, f[2] - up[2] * dn], l = Math.hypot(fw[0], fw[1], fw[2]);
  const F = [fw[0] / l, fw[1] / l, fw[2] / l], R = [F[1] * up[2] - F[2] * up[1], F[2] * up[0] - F[0] * up[2], F[0] * up[1] - F[1] * up[0]];
  return { p: [c.x, c.y, c.z], f: F, r: R, u: up };
}
