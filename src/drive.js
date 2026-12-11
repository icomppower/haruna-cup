// Driving layer: input (keyboard / gamepad / wheel), fixed-step sim loop, bot, replay recording,
// cameras, audio, HUD and the tuning panel. The renderer only asks for a camera and a car pose.
import { DT, TUNE, newCar, stepCar, packInput, carPose, collideCars, applyPreset } from './sim.js';
import { buildLine, newBot, botInput, BOT, courseBot } from './bot.js';
import { carOf, DEFAULT_CAR } from './cars.js';
import { withParts } from './career.js';
import { t } from './i18n.js';

const clamp = (x, a, b) => x < a ? a : x > b ? b : x;
const DEFAULT_TUNE = JSON.parse(JSON.stringify(TUNE));
// input mapping for pads and wheels; saved with the tuning JSON
export const INPUT = { steerAxis: 0, throttleButton: 7, brakeButton: 6, throttleAxis: -1, brakeAxis: -1, invertPedals: true, handbrakeButton: 0, shiftUpButton: 5, shiftDownButton: 4, deadzone: 0.06, steerCurve: 1.4 };

export function createDrive(tr, carInfo, opts = {}) {
  // per-car physics: the car's overrides on top of TUNE (so the T panel still applies), and its own bot speed profile
  const CB = courseBot(tr), tuneFor = id => applyPreset(Object.assign({}, TUNE, carOf(id).tune), tr.meta.handling), botFor = id => Object.assign({}, BOT, CB, carOf(id).bot), lines = new Map();
  const lineFor = (id, T, B) => { const k = id + '|' + T.halfWidth + '|' + JSON.stringify(B); if (!lines.has(k)) { if (lines.size > 12) lines.clear(); lines.set(k, buildLine(tr, T, B)); } return lines.get(k); };
  const keys = new Set(), D = { carId: DEFAULT_CAR, rivalId: null, T: tuneFor(DEFAULT_CAR), B: botFor(DEFAULT_CAR), car: newCar(tr), mode: 'idle', rec: [], bot: newBot(), line: buildLine(tr), acc: 0, cam: 'chase', camPos: null, camDir: null, wheelSpin: 0, roll: 0, pitch: 0, stats: null, replay: null, replayI: 0, last: null };
  const hp = tr.meta.hairpins;
  const resetStats = () => { D.stats = { maxSlip: hp.map(() => 0), stuck: 0, stuckT: 0, vmax: 0 }; };
  D.start = (mode, s = 60, d = -1.6) => { D.crashReplay = null; D.crashDone = false; D.frames = []; D.lastEvt = [null, null]; D.shake = 0; D.wd = [0, 0, 0, 0]; D.snap = null; D.follow = 0; D.race = null; D.rival = null; D.field = []; D.startS = s; D.startD = d; D.car = newCar(tr, s, d); D.car.auto = D.auto !== false; D.mode = mode; D.rec = []; D.bot = newBot(); refreshT(); D.acc = 0; D.camPos = null; D.replayI = 0; resetStats(); };
  // upgrades (career.js) sit on top of the car's own values; player and rival can run the same car with different parts
  function refreshT() { const P = withParts(tuneFor(D.carId), botFor(D.carId), D.parts); D.T = P.T; D.B = P.B; D.line = lineFor(D.carId, D.T, D.B); const V = D.rival; if (V && V.kind === 'bot') { const Q = withParts(tuneFor(V.carId), botFor(V.carId), V.parts); V.T = Q.T; V.B = Q.B; V.line = lineFor(V.carId, V.T, V.B); } }
  D.parts = {}; D.odo = 0; D.tuneFor = tuneFor; D.botFor = botFor; D.specFor = (id, parts) => withParts(tuneFor(id), botFor(id), parts); D.lineFor = id => lineFor(id, tuneFor(id), botFor(id));
  D.auto = true; resetStats(); D.crashReplay = null; D.crashDone = false; D.frames = []; D.lastEvt = [null, null]; D.shake = 0; D.wd = [0, 0, 0, 0];
  try { const sv = JSON.parse(localStorage.getItem('touge.tune') || 'null'); if (sv) { Object.assign(TUNE, sv.tune || {}); Object.assign(INPUT, sv.input || {}); } } catch (e) { /* no saved tuning */ }

  // ---------- input ----------
  if (!opts.headless) {
    addEventListener('keydown', e => { keys.add(e.code); if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault(); });
    addEventListener('keyup', e => keys.delete(e.code));
    addEventListener('blur', () => keys.clear());
  }
  D.keys = keys; D.touch = { steer: 0, throttle: 0, brake: 0 };
  function readInput() {
    let steer = (keys.has('ArrowRight') ? 1 : 0) - (keys.has('ArrowLeft') ? 1 : 0), throttle = keys.has('ArrowUp') ? 1 : 0, brake = keys.has('ArrowDown') ? 1 : 0, hb = keys.has('Space'), up = keys.has('KeyX'), down = keys.has('KeyZ');
    steer += D.touch.steer; throttle = Math.max(throttle, D.touch.throttle); brake = Math.max(brake, D.touch.brake);
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const p of pads) {
      if (!p || !p.connected) continue;
      const dz = v => Math.abs(v) < INPUT.deadzone ? 0 : (v - Math.sign(v) * INPUT.deadzone) / (1 - INPUT.deadzone);
      const sx = dz(p.axes[INPUT.steerAxis] || 0); steer += Math.sign(sx) * Math.pow(Math.abs(sx), INPUT.steerCurve);
      const ped = (ax, bt) => { if (ax >= 0 && p.axes[ax] != null) return clamp(INPUT.invertPedals ? (1 - p.axes[ax]) / 2 : (p.axes[ax] + 1) / 2, 0, 1); const b = p.buttons[bt]; return b ? b.value : 0; };
      throttle = Math.max(throttle, ped(INPUT.throttleAxis, INPUT.throttleButton)); brake = Math.max(brake, ped(INPUT.brakeAxis, INPUT.brakeButton));
      hb = hb || !!p.buttons[INPUT.handbrakeButton]?.pressed; up = up || !!p.buttons[INPUT.shiftUpButton]?.pressed; down = down || !!p.buttons[INPUT.shiftDownButton]?.pressed;
      D.pad = p.id;
    }
    return { steer: clamp(steer, -1, 1), throttle, brake, hb, up, down };
  }

  // ---------- simulation ----------
  function track(c) {
    const v = Math.hypot(c.vx, c.vy), st = D.stats; st.vmax = Math.max(st.vmax, v);
    for (let i = 0; i < hp.length; i++) if (Math.abs(c.s - hp[i].s) < 45 && v > 6) st.maxSlip[i] = Math.max(st.maxSlip[i], Math.abs(c.beta) * 57.2958);
    if (c.t > 4 && v < 1.5 && D.mode === 'bot') { st.stuckT += DT; if (st.stuckT > 1.5) { st.stuck++; st.stuckT = 0; } } else st.stuckT = 0;
  }
  function stepOnce() {
    const c = D.car, R = D.race; if (c.done && D.mode !== 'drive') return false;
    if (R && (R.phase === 'count' || R.phase === 'crashed')) return false;
    if (D.crashReplay) return false;
    let inp;
    if (D.mode === 'bot') inp = packInput(botInput(c, tr, D.line, D.bot, DT, D.T, D.B));
    else if (D.mode === 'replay') { inp = D.replay[D.replayI++]; if (!inp) { D.mode = 'idle'; return false; } if (inp.auto != null) c.auto = !!inp.auto; }
    else if (D.mode === 'drive' && R && (R.finish != null || R.auto)) { if (R.finish != null) D.bot.vCap = 0; else if (!R.watch) D.bot.vCap = null; inp = packInput(botInput(c, tr, D.line, D.bot, DT, D.T, D.B)); inp.auto = 1; c.auto = true; }
    else if (D.mode === 'drive' && EVT()) { c.auto = true; if (stuckCheck(c)) return true; inp = packInput(assist(c, readInput())); inp.auto = 1; }
    else if (D.mode === 'drive') { c.auto = D.auto; inp = packInput(readInput()); inp.auto = c.auto ? 1 : 0; const sp = Math.hypot(c.vx, c.vy); if (!c.crash && sp > 1) D.odo += sp * DT; }   // mileage: only the player's own driving
    else return false;
    if (D.mode !== 'replay') D.rec.push(inp);
    stepCar(c, inp, tr, D.T); track(c); D.last = inp;
    if (R) raceStep(c, R);
    checkpoint(c, R);
    if (c.crashed && !D.crashDone) { D.crashDone = true; if (opts.headless || D.mode === 'bot') afterCrash(); else startCrashReplay(); }
    D.wheelSpin += c.vx * DT / D.T.wheelRadius;
    return true;
  }
  // ---------- Haruna Cup event assists (values: TUNE.event) ----------
  const EVT = () => TUNE.event && TUNE.event.on && D.race && D.race.kind === 'ta' && !D.race.auto ? TUNE.event : null;
  function assist(c, raw) {
    const E = TUNE.event, v = Math.hypot(c.vx, c.vy), kmh = v * 3.6;
    const lock = kmh <= E.lockLoKmh ? 1 : kmh >= E.lockHiKmh ? E.lockHi : 1 + (E.lockHi - 1) * (kmh - E.lockLoKmh) / (E.lockHiKmh - E.lockLoKmh);
    const tgt = raw.steer * lock, cur = D.evSteer || 0, away = Math.abs(tgt) > Math.abs(cur) && tgt * cur >= 0, rate = DT / (away ? E.steerIn : E.steerOut);
    D.evSteer = cur + clamp(tgt - cur, -rate, rate);
    const vt = D.line.vAt(Math.min(tr.length - 1, c.s + 0.18 * v + 2)) * E.brakeOver;
    let brake = raw.brake, throttle = E.autoThrottle ? (brake > 0.05 ? 0 : 1) : raw.throttle;
    if (v > vt) { brake = Math.max(brake, clamp(0.25 + (v - vt) * 0.3, 0, 1)); throttle = 0; }
    return { steer: D.evSteer, throttle, brake, hb: 0, up: 0, down: 0 };
  }
  function stuckCheck(c) {
    const E = TUNE.event, q = tr.sample(c.s), rel = c.psi - Math.atan2(q.t[0], -q.t[2]), back = Math.cos(rel) < -0.2 || c.vx < -1, slow = c.t > 2.5 && Math.hypot(c.vx, c.vy) * 3.6 < E.stuckKmh;
    D.evStuck = back || slow ? (D.evStuck || 0) + DT : 0;
    if (D.evStuck < E.stuckS) return false;
    const t0 = c.t, n = safeCar(c); n.vx = Math.max(6, D.line.vAt(c.s) * E.resetV); n.gear = 2; n.t = t0 + DT; D.car = n; D.evStuck = 0; D.evSteer = 0; D.evResets = (D.evResets || 0) + 1; D.camPos = D.camDir = null; D.cut = true;
    if (D.race) D.race.restarted = true;   // a reset run is timed, but its input log no longer replays
    return true;
  }
  // a stored input log (base64, 4 bytes a step) played back from the sprint start: the landing screen's best replay
  D.playInputs = (b64, s0) => { const u = decode(b64), a = []; for (let k = 0; k + 3 < u.length; k += 4) { const f = u[k + 3]; a.push({ steer: u[k] - 128, throttle: u[k + 1], brake: u[k + 2], hb: f & 1, up: f >> 1 & 1, down: f >> 2 & 1, auto: f & 8 ? 1 : 0 }); } D.start('replay', s0, -1.6); D.replay = a; D.replayI = 0; };
  D.inputLog = () => encode(D.rec);
  // other players' cars (Realtime Broadcast), drawn as see-through ghosts: [{ s, d, yaw, v }]
  D.remoteViews = (list) => list.map(o => { const s = clamp(o.s, 1, tr.length - 1), p = tr.at(s, o.d, 0), c = { x: p[0], y: p[1], z: p[2], s, psi: o.yaw }; return { pose: carPose(c, tr), delta: 0, spin: (o.spin || 0), brake: 0, wd: [0, 0, 0, 0], wsurf: [0, 0, 0, 0], v: o.v, s, d: o.d, psi: o.yaw, wet: 0, ghost: true, tint: [1, 1, 1] }; });
  D.update = (dt) => { refreshT(); if (D.race && D.race.phase === 'count') { D.race.count -= dt; if (D.race.count <= 0) D.race.phase = 'run'; } if (D.car.bump > 0) D.car.bump = Math.max(0, D.car.bump - dt * 4); D.acc = Math.min(D.acc + dt, 0.1); let n = 0; if (D.crashReplay) { D.acc = 0; replayTick(dt); } else while (D.acc >= DT && n < 12) { stepOnce(); D.acc -= DT; n++; } smooth(dt); feedback(dt); record(); };
  D.advance = (steps) => { refreshT(); if (D.race && D.race.phase === 'count') D.race.phase = 'run'; for (let i = 0; i < steps; i++) if (!stepOnce()) break; smooth(1); };      // fast-forward, no rendering
  D.replayLast = () => { D.replay = D.rec.slice(); const s0 = D.startS || 60; D.race = null; D.rival = null; D.car = newCar(tr, s0, D.startD ?? -1.6); D.mode = 'replay'; D.replayI = 0; D.camPos = null; resetStats(); };
  D.result = () => ({ finished: D.car.done, time_s: +D.car.t.toFixed(1), wall_hits: D.car.wallHits, stuck: D.stats.stuck, hairpins_drifted: D.stats.maxSlip.filter(x => x > 15).length, hairpin_max_slip_deg: D.stats.maxSlip.map(x => Math.round(x)), max_kmh: Math.round(D.stats.vmax * 3.6) });

  // ---------- crash handling: section snapshots, restart, slow-motion replay ----------
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const takeSnap = (c, R) => { const V = D.rival; return { car: clone(c), rec: D.rec.length, ghost: V && V.kind === 'ghost' ? { car: clone(V.car), i: V.i, spin: V.spin, hidden: !!V.hidden } : null, sec: R ? R.sec : 0 }; };
  D.sections = (C) => Math.max(2, Math.round((C.s1 - C.s0) / 500));            // sprint: 3 sections; full: 17
  function checkpoint(c, R) {
    if (c.crash) return;
    if (R && R.kind === 'ta' && !R.watch) { const n = D.sections(R.course), k = Math.min(n - 1, Math.floor((c.s - R.course.s0) / ((R.course.s1 - R.course.s0) / n))); if (R.sec == null || k > R.sec) { R.sec = k; R.snap = takeSnap(c, R); } }
    else if (!R && D.mode === 'drive') { const k = Math.floor(c.s / 250); if (!D.snap || k > D.snap.k) { D.snap = takeSnap(c, null); D.snap.k = k; } }
  }
  // a restart never hands back a doomed car: same place along the road, but on the racing line, straight, at a safe speed
  function safeCar(snapCar) {
    const c = clone(snapCar), s = c.s, d = D.line.dAt(s), q = tr.sample(s), p = tr.at(s, d, 0), v = Math.min(Math.hypot(c.vx, c.vy), D.line.vAt(s) * 0.7);
    Object.assign(c, { x: p[0], z: p[2], y: p[1], d, psi: Math.atan2(q.t[0], -q.t[2]), vx: v, vy: 0, r: 0, drift: 0, driftDir: 0, gripK: 1, crash: null, crashed: false, wsurf: [0, 0, 0, 0], gutT: [9, 9, 9, 9], wdrop: [0, 0, 0, 0] });
    return c;
  }
  D.restartSection = () => {
    const R = D.race; if (!R || R.phase !== 'crashed' || !R.snap) return false; const S = R.snap;
    D.car = safeCar(S.car); D.rec.length = S.rec; if (S.ghost && D.rival) { Object.assign(D.rival, { car: clone(S.ghost.car), i: S.ghost.i, spin: S.ghost.spin, hidden: S.ghost.hidden }); }
    R.phase = 'count'; R.count = 2; R.restarted = true; R.result = null; D.crashDone = false; D.crashReplay = null; D.camPos = D.camDir = null; D.cut = true; return true;
  };
  function afterCrash() {
    const R = D.race, c = D.car, V = D.rival; D.crashReplay = null;
    if (R && R.kind === 'vs' && R.finish == null) { R.finish = c.t; R.phase = 'done'; R.result = { kind: 'vs', course: R.course.id, time: +c.t.toFixed(3), watch: R.watch, auto: R.auto, win: false, crash: true, gap_m: +(c.s - V.car.s).toFixed(1), level: R.level.name, wall_hits: c.wallHits }; }
    else if (R && R.kind === 'ta' && R.finish == null) { R.phase = 'crashed'; R.result = { kind: 'ta', course: R.course.id, crash: true, auto: R.auto, time: +c.t.toFixed(3), section: (R.sec ?? 0) + 1, sections: D.sections(R.course), kmh: c.crash.kmh, wall_hits: c.wallHits }; }
    else if (!R && D.mode === 'drive' && D.snap) { D.restores = (D.restores || 0) + 1; D.car = safeCar(D.snap.car); D.crashDone = false; D.camPos = D.camDir = null; D.cut = true; }
  }
  // the last 6 s of what was drawn, so a crash can be shown again at a third of the speed
  const view = (c, o, spin, wd) => ({ pose: tilt(carPose(c, tr), o.roll || 0, o.pitch || 0, wd), delta: c.delta, spin, brake: c.brake > 0.05 ? 1 : 0, wd: wd.slice(), wsurf: c.wsurf.slice(), v: Math.hypot(c.vx, c.vy), s: c.s, d: c.d, psi: c.psi, wet: tr.sides().wet(c.s) });
  function record() { if (opts.headless || D.crashReplay || D.mode !== 'drive' && D.mode !== 'replay') return; const V = D.rival, f = { t: D.car.t, a: view(D.car, D, D.wheelSpin, D.wd), b: V ? view(V.car, V, V.spin, V.wd || [0, 0, 0, 0]) : null }; D.frames.push(f); while (D.frames.length && D.frames[0].t < f.t - 6) D.frames.shift(); }
  function startCrashReplay() { const cr = D.car.crash; if (!D.frames.length) { afterCrash(); return; } const t0 = D.car.t - cr.t; D.crashReplay = { rt: Math.max(D.frames[0].t, t0 - 2.2), end: D.frames.at(-1).t + 0.4, i: 0, crash: cr, slow: 0.3 }; D.cut = true; D.camPos = D.camDir = null; }
  function replayTick(dt) { const X = D.crashReplay; X.rt += dt * X.slow; while (X.i < D.frames.length - 1 && D.frames[X.i + 1].t <= X.rt) X.i++; if (X.rt >= X.end) afterCrash(); }
  D.skipReplay = () => { if (D.crashReplay) { afterCrash(); return true; } return false; };
  D.view = (k) => { const X = D.crashReplay; if (X) { const f = D.frames[X.i]; return k ? f.b : f.a; } const V = D.rival; return k ? (V ? view(V.car, V, V.spin, V.wd || [0, 0, 0, 0]) : null) : view(D.car, D, D.wheelSpin, D.wd); };

  // ---------- race: time attack with ghost, battle against the bot ----------
  // races on this course. Haruna keeps the ids 'sprint' / 'full' (saved ghosts, bests and ladders use them); other
  // courses key by course, direction and variant, e.g. 'akagi@rev/full', 'iroha-down+modern/full'.
  const CM = tr.course, RACES = CM && CM.races && CM.races.length ? CM.races : [{ id: 'sprint', name: 'Hairpin sprint 1.5 km', s0: 5500, s1: 6950 }, { id: 'full', name: 'Full descent 8.5 km', s0: 60, s1e: 120 }];
  const ckey = r => !CM || CM.id === 'haruna' ? r.id : `${CM.id}${CM.dir === 'rev' ? '@rev' : ''}${CM.variant_on ? '+' + CM.variant_on : ''}/${r.id}`;
  const COURSES = D.COURSES = RACES.map(r => ({ id: ckey(r), race: r.id, name: r.name, s0: r.s0, laps: r.laps || null, s1: r.laps ? r.s0 + r.laps * tr.meta.lapLength : r.s1 ?? tr.length - (r.s1e ?? 120) }));
  // Auto: the ladder rival's own pace, or a quick-battle rival matched to the player's rating at Normal pace (app.js)
  const LEVELS = D.LEVELS = [{ name: 'Easy', pace: 0.86 }, { name: 'Normal', pace: 0.93 }, { name: 'Hard', pace: 1.0 }, { name: 'Auto', pace: null }];
  D.course = 0; D.level = 3;
  const store = { get: (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); return true; } catch (e) { return false; } } };
  const encode = (rec) => { const u = new Uint8Array(rec.length * 4); rec.forEach((r, i) => { u[i * 4] = r.steer + 128; u[i * 4 + 1] = r.throttle; u[i * 4 + 2] = r.brake; u[i * 4 + 3] = r.hb | r.up << 1 | r.down << 2 | (r.auto ? 8 : 0); }); let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode.apply(null, u.subarray(i, i + 8192)); return btoa(s); };
  const decode = (b64) => { const s = atob(b64), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; };
  D.ghostOf = (id) => { try { const g = JSON.parse(store.get('touge.ghost.' + id) || 'null'); return g && g.inputs ? g : null; } catch (e) { return null; } };
  D.startRace = (kind, o = {}) => {
    const C = COURSES[D.course], q = tr.sample(C.s0), g = Math.min(1.5, q.width / 2 - D.T.halfWidth - 0.3);
    D.start('drive', C.s0, kind === 'vs' ? g : -1.6); D.camDir = null;
    D.race = { kind, course: C, phase: 'count', count: 3, tune0: JSON.stringify(D.T), finish: null, rivalFinish: null, result: null, auto: !!o.auto || !!o.watch, watch: !!o.watch, form: [0.965 + Math.random() * 0.035, 0.965 + Math.random() * 0.035], saveAuto: !!o.saveAuto, level: LEVELS[D.level], ladder: o.rival && o.rival.name ? o.rival : null };
    D.race.pace = LEVELS[D.level].pace ?? (o.rival && o.rival.pace) ?? 0.93;   // fixed for the whole race: no rubber-banding
    D.tv = null; if (o.watch) D.cam = 'tv'; else if (D.cam === 'tv') D.cam = 'chase';
    if (kind === 'vs') { const rv = o.rival || {}, id = rv.carId || D.rivalId || D.carId; D.rival = { kind: 'bot', carId: id, parts: rv.parts || {}, car: newCar(tr, C.s0 + (o.watch ? 0 : 7), -g), bot: newBot(), spin: 0 }; refreshT();
      // street circuits race a grid of five: three more bots (the rival's car and line, each at its own pace) line up ahead, the player starts last
      if (tr.course && tr.course.handling === 'circuit' && !o.watch && !o.solo) for (let k = 0; k < 3; k++)
        D.field.push({ car: newCar(tr, C.s0 + 14 + 7 * k, k % 2 ? -g : g), bot: newBot(), spin: 0, pace: [0.985, 0.965, 0.945][k], finish: null, tint: [[0.15, 0.45, 1.0], [1.0, 0.78, 0.08], [0.2, 0.9, 0.4]][k] }); }
    else if (TUNE.event && TUNE.event.on) { D.rival = null; D.evSteer = 0; D.evStuck = 0; D.evResets = 0; }
    else { const gh = D.ghostOf(C.id); D.rival = gh ? { kind: 'ghost', carId: gh.car || DEFAULT_CAR, car: newCar(tr, C.s0, -1.6), inputs: decode(gh.inputs), i: 0, spin: 0, T: { ...DEFAULT_TUNE, ...gh.tune }, time: gh.time } : null; }
  };
  function raceStep(c, R) {
    const V = D.rival, C = R.course;
    if (C.laps && tr.meta.lapLength) { const k = Math.min(C.laps * 3, Math.floor(Math.max(0, c.s - C.s0) / (tr.meta.lapLength / 3))); (R.spT ||= []); while (R.spT.length < k) R.spT.push(c.t); }   // sector crossings, on the sim clock
    if (V && V.kind === 'bot') {
      const rc = V.car, rb = V.bot, gap = c.s - rc.s;            // gap > 0: the player is ahead
      rb.pace = R.pace;
      const B_FAST = 28, avoid = (b, me, ot) => { const g = ot.s - me.s, l = ot.d - me.d, v = Math.hypot(me.vx, me.vy); let want = 0, cap = null;      // g > 0: the other car is ahead of me
        // no pass starts above ~100 km/h: a swerve while braking from flat out ends in the gutter; sit ~9 m back instead
        const fast = v > B_FAST, going = Math.abs(b.dOff || 0) > 1;
        if (g > 0 && g < 14 && Math.abs(l) < 1.9) { const ov = Math.hypot(ot.vx, ot.vy); if (!fast || going && v < B_FAST + 3) { want = ot.d > 0 ? -1.9 : 1.9; if (g < 7 && Math.abs(l) < 1.7) cap = ov + 1.0; } else cap = ov + clamp((g - 9) * 0.6, -4, 2); }   // go round, or hold ~9 m back; do not ram
        else if (Math.abs(g) < 6) want = Math.sign(-l || 1) * 0.7;                                                                          // side by side: leave room
        b.dOff = (b.dOff || 0) + (want - (b.dOff || 0)) * Math.min(1, DT * 3); return cap; };
      const cap = avoid(rb, rc, c); rb.vCap = R.rivalFinish != null ? 0 : cap;
      if (R.watch) { rb.pace = clamp(R.form[1] + gap * 0.002, 0.93, 1); if (R.finish == null) { D.bot.vCap = avoid(D.bot, c, rc); D.bot.pace = clamp(R.form[0] - gap * 0.002, 0.93, 1); } }
      stepCar(rc, packInput(botInput(rc, tr, V.line, rb, DT, V.T, V.B)), tr, V.T); V.spin += rc.vx * DT / V.T.wheelRadius;
      collideCars(c, rc, tr, D.T);
      for (const F of D.field) { const fc = F.car, fb = F.bot; fb.pace = R.pace * F.pace;
        let ah = null, ga = 1e9; for (const ot of [c, rc, ...D.field.map(x => x.car)]) { if (ot === fc) continue; const gg = ot.s - fc.s; if (gg > -6 && gg < ga) { ga = gg; ah = ot; } }   // the nearest car ahead (or alongside)
        const fcap = ah ? avoid(fb, fc, ah) : null; fb.vCap = F.finish != null ? 0 : fcap;
        stepCar(fc, packInput(botInput(fc, tr, V.line, fb, DT, V.T, V.B)), tr, V.T); F.spin += fc.vx * DT / V.T.wheelRadius;
        collideCars(c, fc, tr, D.T); collideCars(rc, fc, tr, V.T);
        if (F.finish == null && fc.s >= C.s1) F.finish = fc.t; }
      for (let a = 0; a < D.field.length; a++) for (let b = a + 1; b < D.field.length; b++) collideCars(D.field[a].car, D.field[b].car, tr, V.T);
    } else if (V && V.kind === 'ghost') {
      const rc = V.car, k = V.i * 4;
      if (k < V.inputs.length) { const f = V.inputs[k + 3]; rc.auto = !!(f & 8); stepCar(rc, { steer: V.inputs[k] - 128, throttle: V.inputs[k + 1], brake: V.inputs[k + 2], hb: f & 1, up: f >> 1 & 1, down: f >> 2 & 1 }, tr, V.T); V.i++; V.spin += rc.vx * DT / V.T.wheelRadius; }
      else V.hidden = true;
    }
    if (V && R.rivalFinish == null && V.car.s >= C.s1) R.rivalFinish = V.car.t;
    if (R.finish == null && c.s >= C.s1) {
      R.finish = c.t; R.phase = 'done'; const res = R.result = { kind: R.kind, course: C.id, time: +c.t.toFixed(3), auto: R.auto, wall_hits: c.wallHits, restarted: !!R.restarted };
      if (R.kind === 'vs') { res.watch = R.watch; res.win = R.rivalFinish == null; if (D.field.length) { res.position = 1 + (R.rivalFinish != null ? 1 : 0) + D.field.filter(F => F.finish != null).length; res.of = 2 + D.field.length; res.win = res.position === 1; } res.rivalCrash = !!V.car.crashed; res.gap_m = +(c.s - V.car.s).toFixed(1); res.rival_time = R.rivalFinish; res.level = R.level.name; }
      else {
        const old = D.ghostOf(C.id); res.best = old ? old.time : null; res.delta = old ? +(c.t - old.time).toFixed(3) : null;
        const same = JSON.stringify(D.T) === R.tune0, rec = D.rec.slice();
        if (!R.auto || R.saveAuto) { if (R.restarted) res.note = 'restarted from a section: ghost not saved'; else if (!same) res.note = 'tuning changed mid-run: ghost not saved'; else if (!old || c.t < old.time) res.saved = store.set('touge.ghost.' + C.id, JSON.stringify({ time: res.time, steps: rec.length, car: D.carId, tune: JSON.parse(R.tune0), inputs: encode(rec) })); }
        res.newBest = !old || c.t < old.time;
      }
    }
  }
  D.raceInfo = () => { const R = D.race; if (!R) return null; const V = D.rival, c = D.car; const others = [V && !V.hidden && V.kind === 'bot' ? V.car : null, ...D.field.map(F => F.car)].filter(Boolean), pos = others.length ? 1 + others.filter(o => o.s > c.s).length : null; return { pos, of: others.length ? others.length + 1 : null, kind: R.kind, watch: R.watch, follow: D.follow, phase: R.phase, count: R.count, time: R.finish ?? c.t, left_m: Math.max(0, R.course.s1 - c.s), gap_m: V && !V.hidden ? c.s - V.car.s : null, rival: V ? V.kind : null, result: R.result, replay: !!D.crashReplay, rivalCrashed: !!(V && V.car.crashed), course: R.course, level: R.level.name }; };

  // ---------- pose + cameras ----------
  const lean = (c, o, k) => { o.roll = (o.roll || 0) + (clamp(-(c.ayLast || 0) * 0.006, -0.07, 0.07) - (o.roll || 0)) * k; o.pitch = (o.pitch || 0) + (clamp((c.ax || 0) * 0.004, -0.04, 0.04) - (o.pitch || 0)) * k; }; // nose up under power, down under brakes
  const drops = (c, o, k) => { o.wd = o.wd || [0, 0, 0, 0]; for (let w = 0; w < 4; w++) o.wd[w] += ((c.wdrop ? c.wdrop[w] : 0) - o.wd[w]) * k; };
  function smooth(dt) { const k = 1 - Math.exp(-dt * 8), kw = 1 - Math.exp(-dt * 30); lean(D.car, D, k); drops(D.car, D, kw); if (D.rival) { lean(D.rival.car, D.rival, k); drops(D.rival.car, D.rival, kw); } for (const F of D.field) { lean(F.car, F, k); drops(F.car, F, kw); } }
  // gutter feedback: camera jolt, entry thunk, pad rumble; continuous rumble while a wheel is in the channel
  const KICK = { jolt: 0.35, 'bent rim': 0.7, puncture: 0.7, crash: 1 };
  function feedback(dt) {
    D.shake *= Math.exp(-dt * 5);
    [D.car, D.rival && D.rival.kind === 'bot' ? D.rival.car : null].forEach((c, i) => { if (!c || !c.gutEvt || c.gutEvt === D.lastEvt[i]) return; D.lastEvt[i] = c.gutEvt; const w = watched(); if (c !== w) return; D.shake = Math.max(D.shake, KICK[c.gutEvt.kind]); thunk(KICK[c.gutEvt.kind]); pad(KICK[c.gutEvt.kind], 260); });
    const w = watched(), g = w.wsurf ? w.wsurf.filter(x => x === 1).length : 0, v = Math.hypot(w.vx, w.vy); D.inGut = g; D.rumble = g ? Math.min(1, 0.25 + v / 30) * (g > 1 ? 1 : 0.7) : 0;
    if (D.rumble && !D.crashReplay) { D.shake = Math.max(D.shake, 0.12 * D.rumble); pad(D.rumble * 0.45, 90); }
  }
  let padT = 0;
  function pad(mag, ms) { if (opts.headless || !navigator.getGamepads) return; const now = performance.now(); if (now < padT) return; padT = now + ms * 0.8; for (const p of navigator.getGamepads()) { const a = p && p.vibrationActuator; if (a && a.playEffect) a.playEffect('dual-rumble', { duration: ms, strongMagnitude: Math.min(1, mag), weakMagnitude: Math.min(1, mag * 0.6) }).catch(() => {}); } }
  const TH = 0.69, WB = 2.4;
  const tilt = (P, roll, pitch, wd) => {
    const P0 = P;
    if (wd) { const l = (wd[0] + wd[2]) / 2, r = (wd[1] + wd[3]) / 2, f = (wd[0] + wd[1]) / 2, b = (wd[2] + wd[3]) / 2, h = (l + r) / 2;   // a wheel in the channel drops that corner
      roll += -(r - l) / (2 * TH); pitch += -(f - b) / WB; P = { ...P, p: [P.p[0] - P.u[0] * h, P.p[1] - P.u[1] * h, P.p[2] - P.u[2] * h] }; }
    const cr = Math.cos(roll), sr = Math.sin(roll), cp = Math.cos(pitch), sp = Math.sin(pitch);
    const r = [P.r[0] * cr + P.u[0] * sr, P.r[1] * cr + P.u[1] * sr, P.r[2] * cr + P.u[2] * sr], u0 = [P.u[0] * cr - P.r[0] * sr, P.u[1] * cr - P.r[1] * sr, P.u[2] * cr - P.r[2] * sr];
    const f = [P.f[0] * cp + u0[0] * sp, P.f[1] * cp + u0[1] * sp, P.f[2] * cp + u0[2] * sp], u = [u0[0] * cp - P.f[0] * sp, u0[1] * cp - P.f[1] * sp, u0[2] * cp - P.f[2] * sp];
    return { p: P.p, f, r, u, flat: P0 };
  };
  D.pose = () => D.view(0).pose;
  D.fieldViews = () => D.crashReplay ? [] : D.field.map(F => ({ ...view(F.car, F, F.spin, F.wd || [0, 0, 0, 0]), tint: F.tint }));
  D.rivalPose = () => D.view(1).pose;
  const UP = [0, 1, 0], lift = (e, m = 0.7) => { const g = tr.height(e[0], e[2]) + m; if (e[1] < g) e[1] = g; return e; };
  const watched = () => D.follow && D.rival ? D.rival.car : D.car;
  // chase: sits behind the direction of travel (so the slide angle is visible), with lag
  function chaseCam(c, P, dt) {
    const v = Math.hypot(c.vx, c.vy), mv = v > 4 ? c.psi + Math.atan2(c.vy, Math.max(c.vx, 0.5)) * 0.7 : c.psi, want = [Math.sin(mv), 0, -Math.cos(mv)];
    if (!D.camDir) D.camDir = want; const kd = 1 - Math.exp(-dt * 5.5);
    let dx = D.camDir[0] + (want[0] - D.camDir[0]) * kd, dz = D.camDir[2] + (want[2] - D.camDir[2]) * kd; const l = Math.hypot(dx, dz) || 1; D.camDir = [dx / l, 0, dz / l];
    const dist = 3.6 + Math.min(0.9, v * 0.022), h = 1.35, goal = [P.p[0] - D.camDir[0] * dist, P.p[1] + h + P.f[1] * -dist * 0.6, P.p[2] - D.camDir[2] * dist];
    if (!D.camPos) D.camPos = goal; const kp = 1 - Math.exp(-dt * 9);
    D.camPos = lift([D.camPos[0] + (goal[0] - D.camPos[0]) * kp, D.camPos[1] + (goal[1] - D.camPos[1]) * kp, D.camPos[2] + (goal[2] - D.camPos[2]) * kp]);
    return { eye: D.camPos, tgt: [P.p[0] + P.f[0] * 2.5, P.p[1] + 1.0, P.p[2] + P.f[2] * 2.5], up: UP, fov: 56 + Math.min(12, v * 0.28), hl: true };
  }
  // grid: a crane shot from high behind both cars that lands on the chase position at "GO"
  function gridCam(c, P, R) {
    const k = clamp(R.count / 3, 0, 1), e = lift(tr.at(Math.max(2, c.s - 3.6 - 9 * k * k), c.d * (1 - k), 1.35 + 4.2 * k * k));
    D.camDir = [Math.sin(c.psi), 0, -Math.cos(c.psi)]; D.camPos = e;
    return { eye: e, tgt: [P.p[0] + P.f[0] * 2.5, P.p[1] + 1.0, P.p[2] + P.f[2] * 2.5], up: UP, fov: 56, hl: true };
  }
  // finish: slow orbit that closes in on the winner (the player's own car in a battle)
  function finishCam(dt, R) {
    const res = R.result, w = R.watch && res && !res.win && D.rival ? D.rival.car : D.car, P = carPose(w, tr);
    if (D.orbR !== R) { D.orbR = R; const e = D.lastCam && D.lastCam.eye, dx = e ? e[0] - P.p[0] : 0, dz = e ? e[2] - P.p[2] : 0, dist = Math.hypot(dx, dz);
      if (e && dist > 3 && dist < 12 && dx * P.f[0] + dz * P.f[2] < 0) { D.orbA = Math.atan2(dx, dz); D.orbD = dist; D.orbH = e[1] - P.p[1]; }                    // carry on from the chase camera
      else { D.orbA = Math.atan2(P.f[0], P.f[2]) + 0.75; D.orbD = 7.5; D.orbH = 1.2; D.cut = true; } }                                                       // otherwise cut to the front quarter
    const k = 1 - Math.exp(-dt * 1.2); D.orbA += dt * 0.3; D.orbD += (5.4 - D.orbD) * k; D.orbH += (1.45 - D.orbH) * k;
    D.orbE = lift([P.p[0] + Math.sin(D.orbA) * D.orbD, P.p[1] + D.orbH, P.p[2] + Math.cos(D.orbA) * D.orbD]);
    return { eye: D.orbE, tgt: [P.p[0], P.p[1] + 0.75, P.p[2]], up: UP, fov: 46, hl: true };
  }
  // bot vs bot: a TV director that cuts between a chase, trackside, head-on and high shot
  const SHOTS = ['chase', 'side', 'front', 'side', 'heli', 'side'];
  function tvCam(dt) {
    const a = D.car, b = D.rival.car, w = watched(), close = Math.abs(a.s - b.s) < 30, lead = close ? (a.s >= b.s ? a : b) : w, tail = close ? (lead === a ? b : a) : w;
    const Pl = carPose(lead, tr), Pt = carPose(tail, tr), foc = [(Pl.p[0] + Pt.p[0]) / 2, (Pl.p[1] + Pt.p[1]) / 2 + 0.7, (Pl.p[2] + Pt.p[2]) / 2];
    let T = D.tv; if (!T) T = D.tv = { i: -1, t: 0, n: 0 };
    T.t -= dt;
    if (T.t <= 0 || (T.kind === 'side' && lead.s > T.s + 7)) {
      T.i = (T.i + 1) % SHOTS.length; T.kind = SHOTS[T.i]; T.t = T.kind === 'side' ? 9 : T.kind === 'chase' ? 7 : 4.5; T.n++; D.cut = true; D.camPos = D.camDir = null;
      if (T.kind === 'side') { const v = Math.hypot(lead.vx, lead.vy); T.s = Math.min(tr.length - 5, lead.s + 22 + v * 1.5); const q = tr.sample(T.s), pv = tr.sample(Math.max(0, T.s - 30)).p;
        const sd = ((pv[0] - q.p[0]) * q.r[0] + (pv[2] - q.p[2]) * q.r[2]) > 0 ? -1 : 1; T.eye = lift(tr.at(T.s, sd * (q.width / 2 + 0.5), 1.6), 1.4); }   // outside of the bend: it sees the approach
    }
    if (T.kind === 'side') { const dl = Math.hypot(Pl.p[0] - T.eye[0], Pl.p[2] - T.eye[2]), m = clamp((30 - dl) / 18, 0, 1), sf = [foc[0] + (Pl.p[0] - foc[0]) * m, foc[1] + (Pl.p[1] + 0.7 - foc[1]) * m, foc[2] + (Pl.p[2] - foc[2]) * m], dist = Math.hypot(sf[0] - T.eye[0], sf[1] - T.eye[1], sf[2] - T.eye[2]);   // both cars from afar, the leader as it goes by
      return { eye: T.eye, tgt: sf, up: UP, fov: clamp(2 * Math.atan(5.5 / dist) * 57.3, 15, 54), hl: true }; }
    if (T.kind === 'front') return { eye: lift(tr.at(Math.min(tr.length - 2, lead.s + 9.5), clamp(lead.d * 0.5, -1.5, 1.5), 1.0)), tgt: foc, up: UP, fov: 46, hl: true };
    if (T.kind === 'heli') return { eye: lift(tr.at(Math.max(2, tail.s - 13), 0, 8.5)), tgt: foc, up: UP, fov: 50, hl: true };
    return chaseCam(tail, Pt, dt);
  }
  // crash replay: a trackside camera ahead of where the wheel dropped in, following the car at a third of the speed
  function replayCam() { const X = D.crashReplay, f = D.frames[X.i].a, q = tr.sample(X.crash.s), sg = X.crash.side;
    if (!X.eye) X.eye = lift(tr.at(Math.min(tr.length - 2, X.crash.s + 14), -sg * (q.width / 2 - 0.5), 1.8), 1.0);
    const p = f.pose.p, dist = Math.hypot(p[0] - X.eye[0], p[2] - X.eye[2]); return { eye: X.eye, tgt: [p[0], p[1] + 0.6, p[2]], up: UP, fov: clamp(2 * Math.atan(4.5 / Math.max(1, dist)) * 57.3, 18, 60), hl: true }; }
  D.nextCam = () => { const o = D.race && D.race.watch ? ['tv', 'chase', 'bumper'] : ['chase', 'bumper'], i = o.indexOf(D.cam); D.cam = o[(i + 1) % o.length]; D.camPos = D.camDir = null; D.tv = null; D.cut = true; };
  D.camera = (dt) => {
    const R = D.race, c = watched(), P = carPose(c, tr), v = Math.hypot(c.vx, c.vy); let cam;
    if (R && R.phase === 'count') cam = gridCam(c, P, R);
    else if (R && R.phase === 'done') cam = finishCam(dt, R);
    else if (D.cam === 'tv' && R && R.watch && D.rival) cam = tvCam(dt);
    else if (D.cam === 'bumper') { const ci = D.carInfo || carInfo, fz = (ci ? -ci.bbox.lo[2] : 2) - 0.95, eh = 1.16, e = [P.p[0] + P.f[0] * fz + P.u[0] * eh, P.p[1] + P.f[1] * fz + P.u[1] * eh, P.p[2] + P.f[2] * fz + P.u[2] * eh]; cam = { eye: e, tgt: [e[0] + P.f[0] * 10, e[1] + P.f[1] * 10 - 0.75, e[2] + P.f[2] * 10], up: P.u, fov: 70 + Math.min(10, v * 0.22), hl: true }; }
    else cam = chaseCam(c, P, dt);
    if (D.crashReplay) cam = replayCam();
    else if (D.shake > 0.01 && cam.eye) { const t = performance.now() / 1000, a = D.shake * 0.09; cam = { ...cam, eye: [cam.eye[0] + Math.sin(t * 53) * a * 0.5, cam.eye[1] + Math.sin(t * 71 + 1) * a, cam.eye[2] + Math.cos(t * 61) * a * 0.5] }; }
    return D.lastCam = cam;
  };

  // ---------- audio (starts on the first key or click) ----------
  let AC = null, nodes = null;
  // environment along the road, one value per 2 m sample: rock cut beside the road (echo), trees (diffuse reverb),
  // altitude (summit wind), town (less forest, no echo). Pure track data, so it is the same every run.
  const ENV = (() => { const n = tr.n, st = tr.step, cut = new Float32Array(n), tree = new Float32Array(n), wind = new Float32Array(n), town0 = tr.env && tr.env.town.length ? Math.min(...tr.env.town.map(b => b.s)) - 40 : 1e9;
    for (let i = 0; i < n; i++) { const q = tr.sample(i * st), hw = q.width / 2; let rise = 0; for (const sg of [-1, 1]) { const p = tr.at(i * st, sg * (hw + 7), 0); rise = Math.max(rise, tr.hNear(p[0], p[2]) - q.p[1]); }
      const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); }, town = i * st > town0 ? 1 : 0, br = tr.onBridge(i * st) ? 1 : 0;
      cut[i] = sm(2.5, 9, rise) * (1 - town * 0.6); tree[i] = (1 - 0.6 * town) * (1 - 0.5 * br) * (1 - 0.4 * cut[i]); wind[i] = sm(1060, 1150, q.p[1]) + 0.35 * br; }
    const smooth = a => { const o = new Float32Array(n); for (let i = 0; i < n; i++) { let s = 0, c = 0; for (let j = -8; j <= 8; j++) { const x = i + j; if (x >= 0 && x < n) { s += a[x]; c++; } } o[i] = s / c; } return o; };
    const crowd = new Float32Array(n), E = tr.env || {};
    if (E.stands) {   // street circuit: concrete walls both sides slap the engine back, footbridges and the monorail close it in; grandstands roar
      const ins = (s, a, b) => s >= a && s <= b, LL = n * st;
      for (let i = 0; i < n; i++) { const s = i * st; let fb = 0; for (const f of E.foot || []) if (Math.abs(((s - f + LL / 2) % LL + LL) % LL - LL / 2) < 14) fb = 1;
        cut[i] = 0.45 + 0.55 * fb; tree[i] = 0.18; wind[i] = 0; crowd[i] = (E.stands || []).some(g => ins(s, Math.min(g.s0, g.s1) - 60, Math.max(g.s0, g.s1) + 60)) ? 1 : 0; } }
    return { cut: smooth(cut), tree: smooth(tree), wind: smooth(wind), crowd: smooth(smooth(crowd)) }; })();
  D.envAt = s => { const i = Math.min(tr.n - 1, Math.max(0, Math.round(s / tr.step))); return { cut: ENV.cut[i], tree: ENV.tree[i], wind: ENV.wind[i], crowd: ENV.crowd[i] }; };
  D.night = false;
  // ctx: an OfflineAudioContext for video capture (headless pages included); the frames then set D.audioT, the clip's own clock
  D.audioOn = ctx => {
    if (AC || (opts.headless && !ctx)) return; const Ctx = window.AudioContext || window.webkitAudioContext; if (!Ctx && !ctx) return;
    AC = ctx || new Ctx(); const master = AC.createGain(); master.gain.value = 0.5; master.connect(AC.destination);
    const o1 = AC.createOscillator(), o2 = AC.createOscillator(), o3 = AC.createOscillator(); o1.type = 'sawtooth'; o2.type = 'square'; o3.type = 'sawtooth';
    const g1 = AC.createGain(), g2 = AC.createGain(), g3 = AC.createGain(), lp = AC.createBiquadFilter(), eg = AC.createGain(); lp.type = 'lowpass'; lp.Q.value = 1.2; g1.gain.value = 0.5; g2.gain.value = 0.22; g3.gain.value = 0.2;
    const ws = AC.createWaveShaper(), curve = new Float32Array(257); for (let i = 0; i < 257; i++) { const x = i / 128 - 1; curve[i] = Math.tanh(x * 2.2); } ws.curve = curve;
    o1.connect(g1); o2.connect(g2); o3.connect(g3); g1.connect(ws); g2.connect(ws); g3.connect(ws); ws.connect(lp); lp.connect(eg); eg.connect(master);
    const nb = AC.createBuffer(1, AC.sampleRate * 2, AC.sampleRate), nd = nb.getChannelData(0); let seed = 7; for (let i = 0; i < nd.length; i++) { seed = (seed * 1664525 + 1013904223) >>> 0; nd[i] = seed / 2147483648 - 1; }
    const ns = AC.createBufferSource(); ns.buffer = nb; ns.loop = true; const bp = AC.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 5; const tg = AC.createGain(); tg.gain.value = 0; ns.connect(bp); bp.connect(tg); tg.connect(master);
    const rb = AC.createBiquadFilter(); rb.type = 'lowpass'; rb.frequency.value = 320; const rg = AC.createGain(); rg.gain.value = 0; ns.connect(rb); rb.connect(rg); rg.connect(master);   // road / wind rumble
    // gutter rumble: low noise chopped by the channel joints (about 14 per second), clearly lower than the wall scrape
    const gl = AC.createBiquadFilter(); gl.type = 'lowpass'; gl.frequency.value = 150; const gm = AC.createGain(); gm.gain.value = 0; const lfo = AC.createOscillator(); lfo.type = 'square'; lfo.frequency.value = 14; const lg = AC.createGain(); lg.gain.value = 0.5; const gg = AC.createGain(); gg.gain.value = 0.5;
    ns.connect(gl); gl.connect(gg); lfo.connect(lg); lg.connect(gg.gain); gg.connect(gm); gm.connect(master); lfo.start();
    o1.start(); o2.start(); o3.start(); ns.start();
    // ---- environment ----
    const send = AC.createGain(); eg.connect(send); tg.connect(send);                   // engine + tyres feed the echo and the reverb
    // slap echo off a rock cut: short delay with a little feedback, darker than the source
    const dl = AC.createDelay(0.5), fb = AC.createGain(), el = AC.createBiquadFilter(), ew = AC.createGain(); dl.delayTime.value = 0.06; fb.gain.value = 0.28; el.type = 'lowpass'; el.frequency.value = 2400; ew.gain.value = 0;
    send.connect(dl); dl.connect(el); el.connect(fb); fb.connect(dl); el.connect(ew); ew.connect(master);
    // forest: short diffuse reverb from a generated impulse (decaying, high end damped)
    const ir = AC.createBuffer(2, Math.round(AC.sampleRate * 1.3), AC.sampleRate); let sd = 11;
    for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); let lpS = 0; for (let i = 0; i < d.length; i++) { sd = (sd * 1664525 + 1013904223) >>> 0; const w = sd / 2147483648 - 1, t = i / AC.sampleRate; lpS += (w - lpS) * (0.55 - 0.35 * Math.min(1, t / 1.3)); d[i] = lpS * Math.exp(-t * 4.2) * (t < 0.012 ? t / 0.012 : 1); } }
    const cv = AC.createConvolver(); cv.buffer = ir; const rw = AC.createGain(); rw.gain.value = 0; send.connect(cv); cv.connect(rw); rw.connect(master);
    // summit wind: band-passed noise, gusting on two slow, unrelated oscillators
    const wn = AC.createBufferSource(); wn.buffer = nb; wn.loop = true; wn.playbackRate.value = 0.37; const wb = AC.createBiquadFilter(); wb.type = 'bandpass'; wb.frequency.value = 380; wb.Q.value = 0.8; const wg = AC.createGain(); wg.gain.value = 0; const gust = AC.createGain(); gust.gain.value = 0.6;
    const g1o = AC.createOscillator(), g2o = AC.createOscillator(), g1g = AC.createGain(), g2g = AC.createGain(); g1o.frequency.value = 0.13; g2o.frequency.value = 0.051; g1g.gain.value = 0.25; g2g.gain.value = 0.15; g1o.connect(g1g); g2o.connect(g2g); g1g.connect(gust.gain); g2g.connect(gust.gain);
    const wf = AC.createGain(); wf.gain.value = 90; g1o.connect(wf); wf.connect(wb.frequency);
    wn.connect(wb); wb.connect(gust); gust.connect(wg); wg.connect(master); wn.start(); g1o.start(); g2o.start();
    // grandstand crowd (street circuits): broadband roar plus a brighter chatter layer, swelling slowly
    const cg = AC.createGain(); cg.gain.value = 0; cg.connect(master);
    for (const [rate, f, q, k] of [[0.83, 520, 0.7, 1], [1.21, 1700, 1.4, 0.45]]) { const cs = AC.createBufferSource(); cs.buffer = nb; cs.loop = true; cs.playbackRate.value = rate; const cf = AC.createBiquadFilter(); cf.type = 'bandpass'; cf.frequency.value = f; cf.Q.value = q; const ck = AC.createGain(); ck.gain.value = k; cs.connect(cf); cf.connect(ck); ck.connect(cg); cs.start(); }
    // night insects: a few crickets, each a high tone chirping in pulse trains at its own rate
    const ig = AC.createGain(); ig.gain.value = 0; ig.connect(master); const crick = [];
    for (const [hz, rate, tr2, pan] of [[4300, 31, 1.7, -0.6], [4650, 27, 1.15, 0.5], [3950, 35, 2.3, 0.1]]) {
      const o = AC.createOscillator(); o.frequency.value = hz; const a = AC.createGain(); a.gain.value = 0; const pu = AC.createOscillator(); pu.type = 'square'; pu.frequency.value = rate; const pg = AC.createGain(); pg.gain.value = 0.5;
      const tw = AC.createOscillator(); tw.type = 'square'; tw.frequency.value = tr2; const tg2 = AC.createGain(); tg2.gain.value = 0.5; const mix = AC.createGain(); mix.gain.value = 0;
      pu.connect(pg); pg.connect(a.gain); tw.connect(tg2); tg2.connect(mix.gain); const sp = AC.createStereoPanner ? AC.createStereoPanner() : AC.createGain(); if (sp.pan) sp.pan.value = pan;
      o.connect(a); a.connect(mix); mix.connect(sp); sp.connect(ig); o.start(); pu.start(); tw.start(); crick.push(o); }
    nodes = { o1, o2, o3, lp, eg, bp, tg, rg, master, gm, lfo, nb, ew, dl, rw, wg, ig, cg };
  };
  D.audioOff = () => { AC = null; nodes = null; D.audioT = null; };
  const aNow = () => D.audioT ?? AC.currentTime;
  function thunk(mag) { // a dull hit: a falling sine plus a short burst of low noise
    if (!nodes || D.mute) return; const t = aNow(), o = AC.createOscillator(), g = AC.createGain(); o.type = 'sine'; o.frequency.setValueAtTime(95, t); o.frequency.exponentialRampToValueAtTime(38, t + 0.18);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.5 * mag + 0.15, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.3); o.connect(g); g.connect(nodes.master); o.start(t); o.stop(t + 0.32);
    const n = AC.createBufferSource(); n.buffer = nodes.nb; const f = AC.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 400; const ng = AC.createGain(); ng.gain.setValueAtTime(0.35 * mag, t); ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.12); n.connect(f); f.connect(ng); ng.connect(nodes.master); n.start(t, Math.random()); n.stop(t + 0.14);
    D.thunks = (D.thunks || 0) + 1;
  }
  D.mute = false;
  D.audio = () => {
    if (!nodes) return; const c = D.car, t = aNow(), on = (D.mode === 'drive' || D.mode === 'bot' || D.mode === 'replay') && !D.mute, f = c.rpm / 30, v = Math.hypot(c.vx, c.vy);
    nodes.o1.frequency.setTargetAtTime(f, t, 0.03); nodes.o2.frequency.setTargetAtTime(f * 0.5, t, 0.03); nodes.o3.frequency.setTargetAtTime(f * 2.01, t, 0.03);
    nodes.lp.frequency.setTargetAtTime(500 + c.rpm * 0.28 + c.throttle * 1900, t, 0.05); nodes.eg.gain.setTargetAtTime(on ? 0.07 + 0.16 * c.throttle + 0.05 * c.rpm / 7000 : 0, t, 0.05);
    nodes.bp.frequency.setTargetAtTime(820 + v * 9 + c.slip * 260, t, 0.05); nodes.tg.gain.setTargetAtTime(on ? Math.pow(c.slip, 1.6) * 0.38 + (c.wall ? 0.2 : 0) + (c.bump || 0) * 0.3 : 0, t, 0.04);
    nodes.rg.gain.setTargetAtTime(on ? Math.min(0.25, v * 0.006) : 0, t, 0.1);
    nodes.gm.gain.setTargetAtTime(on && !D.crashReplay ? (D.rumble || 0) * 0.55 : 0, t, 0.03); nodes.lfo.frequency.setTargetAtTime(6 + v * 0.45, t, 0.1);
    const E = D.envAt(c.s || 0), hw = 3.5; D.envNow = E;
    nodes.ew.gain.setTargetAtTime(on ? 0.5 * E.cut : 0, t, 0.25); nodes.dl.delayTime.setTargetAtTime(2 * (hw + 6 - 3 * E.cut) / 343, t, 0.3);
    nodes.rw.gain.setTargetAtTime(on ? 0.32 * E.tree : 0, t, 0.4);
    nodes.cg.gain.setTargetAtTime(on ? 0.16 * E.crowd * (R => R && R.phase === 'done' ? 1.8 : 1)(D.race) : 0, t, 0.6);   // louder once the flag falls
    nodes.wg.gain.setTargetAtTime(on ? (0.05 + Math.min(0.12, v * 0.0025)) * E.wind : 0, t, 0.6);
    nodes.ig.gain.setTargetAtTime(on && D.night ? 0.014 * (1 - 0.7 * E.wind) * (1 - Math.min(0.8, v / 30)) : 0, t, 0.8);   // engine noise masks them at speed
  };
  D.audioState = () => (nodes ? { ctx: AC.state, engineHz: +(D.car.rpm / 30).toFixed(1), squeal: +nodes.tg.gain.value.toFixed(3), engine: +nodes.eg.gain.value.toFixed(3), gutRumble: +nodes.gm.gain.value.toFixed(3), thunks: D.thunks || 0, echo: +nodes.ew.gain.value.toFixed(3), crowd: +nodes.cg.gain.value.toFixed(3), echoMs: +(nodes.dl.delayTime.value * 1000).toFixed(1), reverb: +nodes.rw.gain.value.toFixed(3), wind: +nodes.wg.gain.value.toFixed(3), insects: +nodes.ig.gain.value.toFixed(4), env: D.envNow } : null);

  // ---------- tuning panel ----------
  D.tuneJSON = () => JSON.stringify({ tune: TUNE, input: INPUT }, null, 1);
  D.loadTune = (obj) => { Object.assign(TUNE, obj.tune || obj); if (obj.input) Object.assign(INPUT, obj.input); try { localStorage.setItem('touge.tune', JSON.stringify({ tune: TUNE, input: INPUT })); } catch (e) { /* private mode */ } };
  D.resetTune = () => { Object.assign(TUNE, JSON.parse(JSON.stringify(DEFAULT_TUNE))); try { localStorage.removeItem('touge.tune'); } catch (e) { /* private mode */ } };
  D.buildPanel = (el) => {
    el.innerHTML = '';
    const head = document.createElement('div'); head.className = 'ph';
    head.innerHTML = `<b>${t('Handling')}</b> <button id="tSave">${t('Save JSON')}</button> <button id="tLoad">${t('Load JSON')}</button> <button id="tReset">${t('Reset')}</button> <input id="tFile" type="file" accept="application/json" style="display:none">`;
    el.appendChild(head);
    const row = (obj, k, store) => { const v = obj[k]; if (typeof v !== 'number') return; const d = store[k] ?? v, lo = d === 0 ? -1 : Math.min(d * 0.25, d * 2.5), hi = d === 0 ? 1 : Math.max(d * 0.25, d * 2.5), r = document.createElement('label'); r.className = 'pr';
      r.innerHTML = `<span>${k}</span><input type="range" min="${lo}" max="${hi}" step="${(hi - lo) / 400}" value="${v}"><input type="number" step="any" value="${+v.toFixed(4)}">`;
      const [rg, nm] = r.querySelectorAll('input'), set = (x) => { obj[k] = x; D.loadTune({}); };
      rg.oninput = () => { nm.value = +(+rg.value).toFixed(4); set(+rg.value); }; nm.onchange = () => { rg.value = nm.value; set(+nm.value); }; el.appendChild(r); };
    for (const k of Object.keys(TUNE)) row(TUNE, k, DEFAULT_TUNE);
    const g = document.createElement('div'); g.className = 'ph'; g.innerHTML = `<b>${t('Gears')}</b> <input id="tGears" value="${TUNE.gears.join(', ')}" style="width:60%">`; el.appendChild(g);
    g.querySelector('#tGears').onchange = (e) => { const a = e.target.value.split(',').map(Number).filter(x => x > 0); if (a.length) { TUNE.gears = a; D.loadTune({}); } };
    const ih = document.createElement('div'); ih.className = 'ph'; ih.innerHTML = `<b>${t('Pad / wheel mapping')}</b> ${t('(axis or button index; -1 = unused)')}`; el.appendChild(ih);
    for (const k of Object.keys(INPUT)) { if (typeof INPUT[k] === 'boolean') { const r = document.createElement('label'); r.className = 'pr'; r.innerHTML = `<span>${k}</span><input type="checkbox" ${INPUT[k] ? 'checked' : ''}>`; r.querySelector('input').onchange = (e) => { INPUT[k] = e.target.checked; D.loadTune({}); }; el.appendChild(r); } else { const r = document.createElement('label'); r.className = 'pr'; r.innerHTML = `<span>${k}</span><input type="number" step="any" value="${INPUT[k]}">`; r.querySelector('input').onchange = (e) => { INPUT[k] = +e.target.value; D.loadTune({}); }; el.appendChild(r); } }
    head.querySelector('#tSave').onclick = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([D.tuneJSON()], { type: 'application/json' })); a.download = 'touge-tuning.json'; a.click(); };
    head.querySelector('#tLoad').onclick = () => head.querySelector('#tFile').click();
    head.querySelector('#tFile').onchange = async (e) => { const f = e.target.files[0]; if (f) { D.loadTune(JSON.parse(await f.text())); D.buildPanel(el); } };
    head.querySelector('#tReset').onclick = () => { D.resetTune(); D.buildPanel(el); };
  };
  D.TUNE = TUNE; D.BOT = BOT; D.INPUT = INPUT;
  return D;
}
