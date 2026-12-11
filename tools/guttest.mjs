// Gutter checks without a display: outcome by entry speed (jolt / damage / crash), gutters never add speed,
// damage lasts and pulls, a crash settles, determinism, and how each mode handles a crash.
import { TRACK_DIR, COURSE_OPT } from './argv.mjs';
import fs from 'node:fs'; import path from 'node:path';
const mem = new Map(); globalThis.localStorage = { getItem: k => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: k => mem.delete(k) };
const { loadTrack } = await import('../src/track.js'); const { newCar, stepCar, DT, TUNE } = await import('../src/sim.js'); const { createDrive } = await import('../src/drive.js');
const A = TRACK_DIR;
const tr = await loadTrack(async (n, t) => { const b = fs.readFileSync(path.join(A, n)); return t === 'json' ? JSON.parse(b) : b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); }, COURSE_OPT);
let ok = true; const say = (name, pass, detail) => { ok = ok && pass; console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}  ${detail}`); };
// a straight run with a full gutter on one side for 200 m
const SF = tr.SF, sd = tr.sides(); let site = null;
for (let i = 200; i < tr.n - 200 && !site; i += 5) for (const k of [0, 1]) { let good = true; for (let j = 0; j < 100 && good; j++) { const q = i + j; if (sd.gut[k][q] < 0.99 || Math.abs(tr.f[q * SF + 11]) > 1 / 400) good = false; } if (good) { site = { s: i * tr.step, k }; break; } }
console.log('test site', JSON.stringify(site));
// place a car near the gutter edge, angled 2.5 deg towards it, at speed
const place = (s, sg, kmh, angDeg = 2.5, eWheel = -0.3) => { const q = tr.sample(s), c = newCar(tr, s, 0), hw = q.width / 2, d = sg * (hw + eWheel - TUNE.trackHalf), p = tr.at(s, d, 0);
  Object.assign(c, { x: p[0], z: p[2], y: p[1], s, d, psi: Math.atan2(q.t[0], -q.t[2]) + sg * angDeg * Math.PI / 180, vx: kmh / 3.6, gear: kmh < 50 ? 2 : kmh < 80 ? 3 : 4 }); return c; };
const hold = (c) => ({ steer: 0, throttle: Math.round(255 * Math.min(1, Math.max(0, 0.35 + (c.v0 - Math.hypot(c.vx, c.vy)) * 0.3))), brake: 0, hb: 0, up: 0, down: 0 });
const run = (kmh, steps = 600, opts = {}) => { const sg = site.k ? 1 : -1, c = place(site.s, sg, kmh, opts.ang ?? 2.5, opts.e ?? -0.3); c.v0 = kmh / 3.6; const trace = [];
  let first = null; for (let i = 0; i < steps; i++) { stepCar(c, opts.input ? opts.input(c, i) : hold(c), tr); trace.push(Math.hypot(c.vx, c.vy)); if (!first && c.gutEvt) first = c.gutEvt; } return { c, trace, first }; };
for (const [kmh, want] of [[30, 'jolt'], [60, 'damage'], [75, 'damage'], [110, 'crash'], [130, 'crash']]) {
  const { c, first } = run(kmh), e = first, kind = e ? (e.kind === 'bent rim' || e.kind === 'puncture' ? 'damage' : e.kind) : 'none';
  say(`entry at ${kmh} km/h -> ${want}`, kind === want, `got ${e ? e.kind + ' at ' + e.kmh + ' km/h, wheel ' + ['FL', 'FR', 'RL', 'RR'][e.w] : 'no entry'}; damage ${c.wdmg.join('')}; crashed ${c.crashed}`);
}
// never a speed boost: same start, gutter run vs a run that stays on the road (angled away), same inputs
for (const kmh of [30, 60]) { const a = run(kmh, 360), b = run(kmh, 360, { ang: -2.5, e: -1.2 }); let worst = -1e9; for (let i = 0; i < 360; i++) worst = Math.max(worst, a.trace[i] - b.trace[i]);
  say(`no speed gain from the gutter at ${kmh} km/h`, worst < 0.03, `gutter run minus road run, max over 3 s: ${(worst * 3.6).toFixed(2)} km/h; end ${(a.trace.at(-1) * 3.6).toFixed(1)} vs ${(b.trace.at(-1) * 3.6).toFixed(1)} km/h`); }
// damage lasts and pulls: after a 60 km/h entry, steer back to the centre, then hands off: lateral drift towards the damaged side
{ const sg = site.k ? 1 : -1, { c } = run(60, 240); const dm = c.wdmg.slice(), side = (dm[1] + dm[3]) - (dm[0] + dm[2]);
  const c2 = place(site.s + 120, sg, 60, 0, -1.6); c2.wdmg = dm; c2.v0 = 60 / 3.6; const d0 = c2.d; for (let i = 0; i < 240; i++) stepCar(c2, hold(c2), tr);
  const clean = place(site.s + 120, sg, 60, 0, -1.6); clean.v0 = 60 / 3.6; for (let i = 0; i < 240; i++) stepCar(clean, hold(clean), tr);
  say('damage stays and pulls towards the damaged side', dm.some(x => x) && Math.sign(c2.d - clean.d) === Math.sign(side), `damage ${dm.join('')}, after 2 s hands-off the damaged car is ${(c2.d - clean.d).toFixed(2)} m to the ${(c2.d - clean.d) > 0 ? 'right' : 'left'} of a clean car`); }
// crash settles: stops within 3.5 s, inputs ignored
{ const { c } = run(120, 600); say('crash stops the car', c.crashed && Math.hypot(c.vx, c.vy) === 0, `crashed ${c.crashed} after ${c.crash ? c.crash.t.toFixed(2) : '-'} s, at d ${c.d.toFixed(2)} (edge ${(tr.sample(c.s).width / 2).toFixed(2)})`); }
// determinism
{ const a = run(75, 500).c, b = run(75, 500).c; say('deterministic', a.x === b.x && a.z === b.z && a.wdmg.join() === b.wdmg.join(), `dx ${Math.abs(a.x - b.x)}`); }
// modes
const D = createDrive(tr, null, { headless: true });
const crashNow = () => { const sg = site.k ? 1 : -1, c = place(site.s, sg, 120, 8, -0.05); c.v0 = 120 / 3.6; Object.assign(D.car, c, { t: D.car.t, step: D.car.step }); };
{ D.course = 1; D.startRace('ta', { auto: true }); D.advance(120 * 20); const s0 = D.car.s; crashNow(); let n = 0; while (D.race.phase === 'run' && n++ < 1000) D.advance(1);
  const R = D.race, r = R.result; say('time attack: crash offers a section restart', R.phase === 'crashed' && r.crash, `phase ${R.phase}, section ${r && r.section}/${r && r.sections}, snapshot at s ${R.snap && R.snap.car.s.toFixed(0)} (car was at ${s0.toFixed(0)} before the crash)`);
  const okR = D.restartSection(); say('time attack: restart from the section works', okR && R.phase === 'count' && Math.abs(D.car.s - R.snap.car.s) < 0.01 && !D.car.crash, `car back at s ${D.car.s.toFixed(0)}, time ${D.car.t.toFixed(2)} s`);
  D.course = 0; D.startRace('ta', { auto: true, saveAuto: true }); D.advance(120 * 10); const keep = JSON.parse(JSON.stringify(D.car)); D.car.crashed = true; D.car.crash = { t: 0, kmh: 99, s: D.car.s, side: 1 }; D.advance(1); D.restartSection(); let m = 0; while (D.race.finish == null && m++ < 120 * 200) D.advance(1);
  say('time attack: a restarted run is not saved as the ghost', D.race.result && !D.race.result.saved && /restarted/.test(D.race.result.note || ''), `note: ${D.race.result && D.race.result.note}`); }
{ D.course = 1; D.startRace('vs', { auto: true }); D.advance(120 * 5); crashNow(); let n = 0; while (D.race.phase === 'run' && n++ < 1000) D.advance(1); const r = D.race.result;
  say('battle: crashing loses', r && r.crash && r.win === false && D.race.phase === 'done', `result ${JSON.stringify(r)}`); }
{ D.start('drive', site.s - 400); D.advance(120 * 3); D.car.auto = true; const sn = D.snap && D.snap.car.s, r0 = D.restores || 0; crashNow(); let n = 0; while ((D.restores || 0) === r0 && n++ < 1000) D.advance(1);
  say('free drive: crash puts the car back at the last 250 m mark, on the line', !D.car.crash && D.snap && Math.abs(D.car.s - D.snap.car.s) < 0.01 && Math.hypot(D.car.vx, D.car.vy) <= D.line.vAt(D.car.s) * 0.7 + 1e-6, `snapshot s ${sn && sn.toFixed(0)}, car now at s ${D.car.s.toFixed(0)}, moving ${(Math.hypot(D.car.vx, D.car.vy) * 3.6).toFixed(0)} km/h`); }
console.log(ok ? 'GUTTER CHECKS PASS' : 'GUTTER CHECKS FAIL'); process.exit(ok ? 0 : 1);
