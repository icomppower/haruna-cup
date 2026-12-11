// node tools/tunebot.mjs [iters]  -> random search over bot parameters (and the turn-in assist), prints the best set
import { TRACK_DIR, COURSE_OPT } from './argv.mjs';
import fs from 'node:fs'; import path from 'node:path';
import { loadTrack } from '../src/track.js'; import { newCar, stepCar, packInput, DT, TUNE } from '../src/sim.js'; import { buildLine, newBot, botInput, BOT } from '../src/bot.js';
const A = TRACK_DIR, N = +process.argv[2] || 200;
const tr = await loadTrack(async (n, t) => { const b = fs.readFileSync(path.join(A, n)); return t === 'json' ? JSON.parse(b) : b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); }, COURSE_OPT);
const hp = tr.meta.hairpins;
function run(B, T) {
  const line = buildLine(tr, T, B), c = newCar(tr), bot = newBot(), maxB = hp.map(() => 0); let stuck = 0, st = 0, vmin = 99;
  while (!c.done && c.t < 600) { stepCar(c, packInput(botInput(c, tr, line, bot, DT, T, B)), tr, T); const v = Math.hypot(c.vx, c.vy); if (c.t > 6) vmin = Math.min(vmin, v); for (let i = 0; i < hp.length; i++) if (Math.abs(c.s - hp[i].s) < 45 && v > 6) maxB[i] = Math.max(maxB[i], Math.abs(c.beta)); if (c.t > 4 && v < 1.5) { st += DT; if (st > 1.5) { stuck++; st = 0; } } else st = 0; }
  const dr = maxB.filter(x => x > 15 / 57.3).length, over = maxB.filter(x => x > 50 / 57.3).length;
  return { score: c.wallHits * 4 + c.t / 8 + (dr < 14 ? 200 : 0) + stuck * 300 + (c.done ? 0 : 1000) + over * 20, hits: c.wallHits, t: +c.t.toFixed(1), dr, vmin: +vmin.toFixed(1) };
}
let seed = 12345; const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
const R = { aLat: [7, 10.5], hairpinMin: [10.5, 13.5], lookBase: [3, 8], lookGain: [0.25, 0.6], steerGain: [1.6, 3.4], dBase: [0.05, 0.5], dGain: [1.2, 4], leadA: [0.2, 0.6], leadB: [0.6, 1.1], lineIn: [1.0, 2.2], lineOut: [0.4, 1.4], curvK: [0.7, 1.0], brake: [6, 9], brakeGain: [0.2, 0.5] }, RT = { driftTurnAssist: [0, 6], driftRearGrip: [0.8, 0.95], driftAngleMax: [0.55, 0.72] };
let bestB = { ...BOT }, bestT = { ...TUNE }, best = run(bestB, bestT); console.log('start', JSON.stringify(best));
for (let it = 0; it < N; it++) {
  const B = { ...bestB }, T = { ...bestT }, wide = it < N * 0.4;
  for (const [k, [lo, hi]] of Object.entries(R)) if (rnd() < 0.35) B[k] = wide ? lo + rnd() * (hi - lo) : Math.min(hi, Math.max(lo, B[k] + (rnd() - 0.5) * (hi - lo) * 0.25));
  for (const [k, [lo, hi]] of Object.entries(RT)) if (rnd() < 0.3) T[k] = wide ? lo + rnd() * (hi - lo) : Math.min(hi, Math.max(lo, T[k] + (rnd() - 0.5) * (hi - lo) * 0.25));
  const r = run(B, T); if (r.score < best.score) { best = r; bestB = B; bestT = T; console.log(it, JSON.stringify(r)); }
}
const rd = o => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === 'number' ? +v.toFixed(3) : v]));
console.log('BOT', JSON.stringify(rd(bestB))); console.log('TUNE', JSON.stringify(Object.fromEntries(Object.keys(RT).map(k => [k, +bestT[k].toFixed(3)]))));
