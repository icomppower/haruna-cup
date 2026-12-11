// node tools/cartest.mjs  -> per-car checks: bot runs clean at several paces, the cars drive differently (4WD traction out of a
// hairpin, light FR rotates quickest), baked models under 2 MB, credits per car, generic names.
import { TRACK_DIR, COURSE_OPT } from './argv.mjs';
import fs from 'node:fs'; import path from 'node:path';
const mem = new Map(); globalThis.localStorage = { getItem: k => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: k => mem.delete(k) };
const { createDrive } = await import('../src/drive.js');
import { loadTrack } from '../src/track.js'; import { newCar, stepCar, packInput, DT, TUNE } from '../src/sim.js'; import { buildLine, newBot, botInput, BOT } from '../src/bot.js'; import { CARS } from '../src/cars.js';
const A = TRACK_DIR, tr = await loadTrack(async (n, t) => { const b = fs.readFileSync(path.join(A, n)); return t === 'json' ? JSON.parse(b) : b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); }, COURSE_OPT);
let ok = true; const say = (name, pass, detail) => { ok = ok && pass; console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}  ${detail}`); };
const S0 = 1040;   // a long straight
const place = (T, v) => { const c = newCar(tr, S0, 0), q = tr.sample(S0); c.psi = Math.atan2(q.t[0], -q.t[2]); c.vx = v; c.gear = 1; return c; };
const res = {};
for (const C of CARS) {
  const T = { ...TUNE, ...C.tune }, B = { ...BOT, ...C.bot }, line = buildLine(tr, T, B), r = res[C.id] = {};
  r.laps = [1, 0.96, 0.92].map(p => { const c = newCar(tr), b = newBot(); b.pace = p; while (!c.done && !c.crashed && c.t < 700) stepCar(c, packInput(botInput(c, tr, line, b, DT, T, B)), tr, T); return { t: +c.t.toFixed(1), done: c.done, crash: c.crashed, dmg: c.gutN.damage }; });
  say(`${C.id}: bot runs the full course clean at pace 1 / 0.96 / 0.92`, r.laps.every(l => l.done && !l.crash && !l.dmg), r.laps.map(l => `${l.t} s${l.dmg ? ' dmg' + l.dmg : ''}${l.crash ? ' CRASH' : ''}`).join(', '));
  { const c = place(T, 25 / 3.6); let t = 0; while (c.vx < 80 / 3.6 && t < 20) { stepCar(c, packInput({ steer: 0, throttle: 1, brake: 0 }), tr, T); t += DT; } r.exit = +t.toFixed(2); }   // hairpin exit: 25 -> 80 km/h flat out
  { const c = place(T, 60 / 3.6); c.gear = 2; let t = 0, h0 = c.psi; while (Math.abs(c.psi - h0) < 0.5 && t < 5) { stepCar(c, packInput({ steer: 0.6, throttle: 0.3, brake: 0 }), tr, T); t += DT; } r.yaw = +t.toFixed(3); }   // time to turn 0.5 rad at 60 km/h
  { const st = fs.statSync(path.join(A, `cars/${C.id}.bin`)).size, js = JSON.parse(fs.readFileSync(path.join(A, `cars/${C.id}.json`))); r.mb = +(st / 1048576).toFixed(2); say(`${C.id}: baked model under 2 MB, credit and generic name`, st < 2 * 1048576 && js.name === C.name && /^Car model by \S+, CC BY 4\.0, modified: /.test(js.attribution) && /^https:\/\/sketchfab\.com\/models\/[0-9a-f]{32}$/.test(C.url), `${r.mb} MB, "${js.name}", ${js.attribution}`); }
}
console.log('car        25-80 km/h   turn 0.5 rad at 60   bot laps');
for (const C of CARS) console.log(C.id.padEnd(10), String(res[C.id].exit + ' s').padStart(9), String(res[C.id].yaw + ' s').padStart(14), '       ', res[C.id].laps.map(l => l.t).join(' / '));
const by = k => CARS.map(C => [C.id, res[C.id][k]]).sort((a, b) => a[1] - b[1]);
say('4WD pulls out of a hairpin quickest (25 -> 80 km/h)', by('exit')[0][0] === 'awd-gt' && res['awd-gt'].exit < 0.9 * Math.min(...CARS.filter(c => c.drive === 'FR').map(c => res[c.id].exit)), by('exit').map(([k, v]) => `${k} ${v} s`).join(', '));
say('light FR hatchback rotates quickest', by('yaw')[0][0] === 'fr-hatch', by('yaw').map(([k, v]) => `${k} ${v} s`).join(', '));
{ // every car against every car as the rival, both courses, all bot levels (player = bot at full pace, no avoidance)
  const D = createDrive(tr, null, { headless: true }); let runs = 0, dmg = 0, crash = 0, unfinished = 0;
  for (const me of CARS) for (const riv of CARS) for (const course of [0, 1]) for (const level of [0, 1, 2]) {
    D.carId = me.id; D.rivalId = riv.id; D.course = course; D.level = level; D.startRace('vs', { auto: true }); let n = 0;
    while ((D.race.finish == null && !D.car.crashed) || (D.race.rivalFinish == null && !D.rival.car.crashed)) { D.advance(1); if (++n > 120 * 900) { unfinished++; break; } }
    runs++; dmg += D.rival.car.gutN.damage; crash += D.rival.car.gutN.crash; }
  say(`mixed-car battles: rival gutter damage and crashes stay rare (${runs} battles)`, crash <= 2 && dmg / runs <= 0.3 && !unfinished, `rival damage ${dmg} (${(dmg / runs).toFixed(2)} per battle), rival crashes ${crash}, unfinished ${unfinished}`);
}
console.log(ok ? 'CAR CHECKS PASS' : 'CAR CHECKS FAIL'); process.exit(ok ? 0 : 1);
