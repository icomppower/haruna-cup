// Per-course bot search: random search over the bot's line and speed-profile parameters (never the car physics),
// scored over the given cars. Saves the best set into tracks/<id>/track.json as bot.fwd / bot.rev.
// node tools/coursebot.mjs --course <id> [--dir rev] [--iters 200] [--cars fr-hatch,awd-gt] [--paces 1] [--dry]
// --paces 1,0.97,0.94 scores every car at each race pace (one-pace results can mislead on tight courses)
import { TRACK_DIR, COURSE_OPT, COURSE, DIRN } from './argv.mjs';
import fs from 'node:fs'; import path from 'node:path';
import { loadTrack, diskGetter } from '../src/track.js'; import { newCar, stepCar, packInput, DT, TUNE, applyPreset } from '../src/sim.js'; import { buildLine, newBot, botInput, BOT } from '../src/bot.js'; import { carOf } from '../src/cars.js';
const arg = (k, d) => process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1] : d;
const N = +arg('--iters', 200), CARS = arg('--cars', 'fr-hatch,awd-gt').split(','), PACES = arg('--paces', '1').split(',').map(Number), DRY = process.argv.includes('--dry');
const tr = await loadTrack(diskGetter(fs, TRACK_DIR), COURSE_OPT), hp = tr.meta.hairpins, loop = tr.loop;
const s0 = loop ? 20 : 60, sEnd = loop ? 20 + tr.meta.laps * tr.meta.lapLength : tr.length - 30, need = loop ? 0 : Math.ceil(0.7 * hp.filter(h => h.s > s0 && h.s < sEnd).length);
export function run(B0, carId, pace = 1) {
  const car = carOf(carId), T = applyPreset({ ...TUNE, ...car.tune }, tr.meta.handling), B = { ...B0, ...car.bot };
  const line = buildLine(tr, T, B), c = newCar(tr, s0), bot = newBot(); bot.pace = pace; const maxB = hp.map(() => 0); let stuck = 0, st = 0;
  while (c.s < sEnd && c.t < 1500 && !c.crashed) { stepCar(c, packInput(botInput(c, tr, line, bot, DT, T, B)), tr, T); const v = Math.hypot(c.vx, c.vy); for (let i = 0; i < hp.length; i++) if (Math.abs(c.s - hp[i].s) < 45 && v > 6) maxB[i] = Math.max(maxB[i], Math.abs(c.beta)); if (c.t > 4 && v < 1.5) { st += DT; if (st > 1.5) { stuck++; st = 0; } } else st = 0; }
  const dr = maxB.filter(x => x > 15 / 57.3).length, done = c.s >= sEnd;
  return { score: Math.max(0, c.wallHits - 1) * 6 + c.wallHits + c.t / 8 + Math.max(0, need - dr) * 25 + stuck * 300 + (done ? 0 : 1000) + c.gutN.damage * 30 + c.gutN.crash * 400, hits: c.wallHits, t: +c.t.toFixed(1), dr, stuck, gut: c.gutN.damage + c.gutN.crash, done };
}
const evalB = B => { const rs = CARS.flatMap(id => PACES.map(p => run(B, id, p))); return { score: rs.reduce((a, r) => a + r.score, 0), rs }; };
let seed = 12345; const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
const R = { aLat: [7, 11], hairpinMin: [9, 13.5], lookBase: [3, 8], lookGain: [0.25, 0.6], steerGain: [1.6, 3.6], dBase: [0.05, 0.5], dGain: [1.2, 4], leadA: [0.2, 0.6], leadB: [0.6, 1.1], lineIn: [1.0, 2.2], lineOut: [0.4, 1.4], curvK: [0.7, 1.05], brake: [6, 9], brakeGain: [0.2, 0.5], driftCurv: [0.03, 0.07], vMax: [30, loop ? 75 : 50] };
const start = { ...BOT, ...((tr.meta.bot || {})[DIRN] || {}) };
let bestB = start, best = evalB(bestB); console.log('start', JSON.stringify(best.rs));
for (let it = 0; it < N; it++) {
  const B = { ...bestB }, wide = it < N * 0.4;
  for (const [k, [lo, hi]] of Object.entries(R)) if (rnd() < 0.35) B[k] = wide ? lo + rnd() * (hi - lo) : Math.min(hi, Math.max(lo, B[k] + (rnd() - 0.5) * (hi - lo) * 0.25));
  const r = evalB(B); if (r.score < best.score) { best = r; bestB = B; console.log(it, best.score.toFixed(1), JSON.stringify(r.rs)); }
}
const diff = Object.fromEntries(Object.keys(R).filter(k => Math.abs(bestB[k] - BOT[k]) > 1e-6).map(k => [k, +bestB[k].toFixed(3)]));
console.log('BEST', JSON.stringify(best.rs), JSON.stringify(diff));
if (!DRY) { const f = path.join(TRACK_DIR, 'track.json'), m = JSON.parse(fs.readFileSync(f, 'utf8')); const keep = Object.fromEntries(Object.entries((m.bot || {})[DIRN] || {}).filter(([k]) => !(k in R))); m.bot = { ...(m.bot || {}), [DIRN]: { ...keep, ...diff } };   /* keeps non-searched keys (paceV, paceThr) */ fs.writeFileSync(f, JSON.stringify(m)); console.log('saved', COURSE, DIRN); }
