// node tools/cartrace.mjs <car> <s0> <s1> [every]  bot run with one car, trace between s0 and s1
import { TRACK_DIR, COURSE_OPT } from './argv.mjs';
import fs from 'node:fs'; import path from 'node:path';
import { loadTrack } from '../src/track.js'; import { newCar, stepCar, packInput, DT, TUNE } from '../src/sim.js'; import { buildLine, newBot, botInput, BOT } from '../src/bot.js'; import { carOf } from '../src/cars.js';
const [id, s0, s1, ev = 15, x = '{}'] = process.argv.slice(2), X = JSON.parse(x), CAR = carOf(id), T = { ...TUNE, ...CAR.tune, ...X.tune }, B = { ...BOT, ...CAR.bot, ...X.bot };
const A = TRACK_DIR, tr = await loadTrack(async (n, t) => { const b = fs.readFileSync(path.join(A, n)); return t === 'json' ? JSON.parse(b) : b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); }, COURSE_OPT);
const line = buildLine(tr, T, B), c = newCar(tr), bot = newBot();
while (!c.done && !c.crashed && c.t < 900 && c.s < +s1) { const i = botInput(c, tr, line, bot, DT, T, B); stepCar(c, packInput(i), tr, T);
  if (c.s > +s0 && c.step % +ev === 0) console.log(`t ${c.t.toFixed(2)} s ${c.s.toFixed(1)} v ${(Math.hypot(c.vx, c.vy) * 3.6).toFixed(0)} vt ${(line.vAt(c.s) * 3.6).toFixed(0)} d ${c.d.toFixed(2)} line ${line.dAt(c.s).toFixed(2)} beta ${(c.beta * 57.3).toFixed(0)} drift ${c.drift} st ${i.steer.toFixed(2)} th ${i.throttle.toFixed(2)} br ${i.brake.toFixed(2)} g ${c.gear} rpm ${c.rpm.toFixed(0)} curv ${tr.sample(c.s).curv.toFixed(3)} gut ${tr.gutAt(c.s, 0).toFixed(1)}/${tr.gutAt(c.s, 1).toFixed(1)} we ${c.we.map(x => x.toFixed(2))} ${c.crash ? 'CRASH' : ''}`); }
console.log('end', c.s.toFixed(0), c.t.toFixed(1), JSON.stringify(c.gutN), c.crashed);
