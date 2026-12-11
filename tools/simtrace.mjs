// node tools/simtrace.mjs s0 s1 [every]  -> bot trace between two arc lengths
import { TRACK_DIR, COURSE_OPT } from './argv.mjs';
import fs from 'node:fs'; import path from 'node:path';
import { loadTrack } from '../src/track.js'; import { newCar, stepCar, packInput, DT } from '../src/sim.js'; import { buildLine, newBot, botInput } from '../src/bot.js';
const A = TRACK_DIR, [s0, s1, ev = 30] = process.argv.slice(2).map(Number);
const tr = await loadTrack(async (n, t) => { const b = fs.readFileSync(path.join(A, n)); return t === 'json' ? JSON.parse(b) : b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); }, COURSE_OPT);
const line = buildLine(tr), c = newCar(tr), bot = newBot();
console.log('   t      s    v   vt     d  dln  wid  R    beta btgt dr steer thr brk wall');
while (!c.done && c.s < s1 && c.t < 900) {
  const raw = botInput(c, tr, line, bot, DT); stepCar(c, packInput(raw), tr);
  if (c.s >= s0 && c.step % ev === 0) { const q = tr.sample(c.s), v = Math.hypot(c.vx, c.vy); console.log(`${c.t.toFixed(2).padStart(6)} ${c.s.toFixed(0).padStart(5)} ${(v).toFixed(1).padStart(5)} ${line.vAt(c.s).toFixed(1).padStart(4)} ${c.d.toFixed(1).padStart(5)} ${line.dAt(c.s).toFixed(1).padStart(4)} ${q.width.toFixed(1)} ${(Math.abs(q.curv) > 1e-3 ? Math.round(1 / q.curv) : 999).toString().padStart(4)} ${(c.beta * 57.3).toFixed(0).padStart(5)} ${(c.betaTarget * 57.3).toFixed(0).padStart(4)} ${c.drift ? (c.driftDir > 0 ? ' R' : ' L') : ' .'} ${raw.steer.toFixed(2).padStart(5)} ${raw.throttle.toFixed(1)} ${raw.brake.toFixed(1)} ${c.wall ? (c.wall > 0 ? 'R' : 'L') : ''}`); }
}
