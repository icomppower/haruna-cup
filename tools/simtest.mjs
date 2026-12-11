// Headless bot descent: completion, stuck moments, hairpins drifted (slip angle > 15 deg), replay determinism.
import { TRACK_DIR, COURSE_OPT } from './argv.mjs';
import fs from 'node:fs'; import path from 'node:path';
import { loadTrack } from '../src/track.js'; import { newCar, stepCar, packInput, DT, TUNE, applyPreset } from '../src/sim.js'; import { buildLine, newBot, botInput, BOT, courseBot } from '../src/bot.js'; import { carOf } from '../src/cars.js';
const A = TRACK_DIR, V = process.argv.includes('-v'), ci = process.argv.indexOf('--car'), CAR = carOf(ci > 0 ? process.argv[ci + 1] : null);
const tr = await loadTrack(async (n, t) => { const b = fs.readFileSync(path.join(A, n)); return t === 'json' ? JSON.parse(b) : b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); }, COURSE_OPT);
const T = applyPreset({ ...TUNE, ...CAR.tune }, tr.meta.handling), B = { ...BOT, ...courseBot(tr), ...CAR.bot };
const line = buildLine(tr, T, B), hp = tr.meta.hairpins, maxB = hp.map(() => 0), s0 = tr.loop ? 20 : 60, sEnd = tr.loop ? s0 + tr.meta.laps * tr.meta.lapLength : tr.length - 30;
const c = newCar(tr, s0), bot = newBot(), rec = []; let stuckT = 0, stuck = [], hits = [], lastHits = 0, vmax = 0, driftSteps = 0;
while (c.s < sEnd && !c.crashed && c.t < 1500) {
  const inp = packInput(botInput(c, tr, line, bot, DT, T, B)); rec.push(inp); stepCar(c, inp, tr, T);
  const v = Math.hypot(c.vx, c.vy); vmax = Math.max(vmax, v); if (c.drift) driftSteps++;
  hp.forEach((h, i) => { if (Math.abs(c.s - h.s) < 45 && v > 6) maxB[i] = Math.max(maxB[i], Math.abs(c.beta) * 180 / Math.PI); });
  if (c.t > 4 && v < 1.5) { stuckT += DT; if (stuckT > 1.5 && (!stuck.length || c.s - stuck.at(-1) > 5)) stuck.push(Math.round(c.s)); } else stuckT = 0;
  if (c.wallHits > lastHits) { lastHits = c.wallHits; hits.push(Math.round(c.s)); }
  if (V && c.step % 600 === 0) console.log(`t=${c.t.toFixed(0)} s=${c.s.toFixed(0)} v=${(v * 3.6).toFixed(0)} km/h d=${c.d.toFixed(1)} beta=${(c.beta * 57.3).toFixed(0)} drift=${c.drift} gear=${c.gear}`);
}
const r = newCar(tr, s0); for (const inp of rec) stepCar(r, inp, tr, T);
const dev = Math.hypot(r.x - c.x, r.z - c.z), drifted = maxB.filter(x => x > 15).length;
const out = { gut: c.gutN, crashed: !!c.crashed, finished: c.s >= sEnd, laps: tr.loop ? tr.meta.laps : undefined, time_s: +c.t.toFixed(1), avg_kmh: +(c.s / c.t * 3.6).toFixed(1), max_kmh: +(vmax * 3.6).toFixed(0), drift_share: +(driftSteps / c.step).toFixed(2), hairpins_drifted: `${drifted}/${hp.length}`, hairpin_max_slip_deg: maxB.map(x => Math.round(x)), wall_hits: hits.length, wall_hits_at_s: hits, stuck_at_s: stuck, replay_dev_m: dev, steps: c.step };
console.log(CAR.id, JSON.stringify(out));
// gates: finish, 0 stuck, replay 0 m; touge courses drift >= 70% of hairpins; new courses also <= 2 wall touches
const fin = c.s >= sEnd, need = tr.loop ? 0 : Math.ceil(0.7 * hp.length), ok = fin && !stuck.length && drifted >= need && dev < 0.01 && (!tr.meta.poses || hits.length <= 2); console.log(ok ? 'GATES PASS' : 'GATES FAIL'); process.exit(ok ? 0 : 1);
