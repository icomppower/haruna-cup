// Per-course bot check across race paces with the course's saved bot params, as the game runs it.
// node tools/pacesweep.mjs --course <id> [--dir rev] [--paces 1,0.93,0.86] (Hard, Normal, Easy) [--cars fr-hatch,rotary-fr,turbo-fr,awd-gt]
import { TRACK_DIR, COURSE_OPT } from './argv.mjs';
import fs from 'node:fs';
import { loadTrack, diskGetter } from '../src/track.js'; import { newCar, stepCar, packInput, DT, TUNE, applyPreset } from '../src/sim.js'; import { buildLine, newBot, botInput, BOT, courseBot } from '../src/bot.js'; import { carOf } from '../src/cars.js';
const arg = (k, d) => process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1] : d;
const PACES = arg('--paces', '1,0.93,0.86').split(',').map(Number), CARS = arg('--cars', 'fr-hatch,rotary-fr,turbo-fr,awd-gt').split(',');
const tr = await loadTrack(diskGetter(fs, TRACK_DIR), COURSE_OPT), loop = tr.loop, s0 = loop ? 20 : 60, sEnd = loop ? 20 + tr.meta.laps * tr.meta.lapLength : tr.length - 30;
let bad = 0;
for (const id of CARS) { const car = carOf(id), T = applyPreset({ ...TUNE, ...car.tune }, tr.meta.handling), B = { ...BOT, ...courseBot(tr), ...car.bot }, line = buildLine(tr, T, B), out = [];
  for (const p of PACES) { const c = newCar(tr, s0), b = newBot(); b.pace = p; while (c.s < sEnd && c.t < 1500 && !c.crashed) stepCar(c, packInput(botInput(c, tr, line, b, DT, T, B)), tr, T);
    const done = c.s >= sEnd, g = c.gutN.damage + c.gutN.crash; if (!done || c.gutN.crash || c.wallHits > 5) bad++; out.push(`${p}:${done ? c.t.toFixed(0) + 's' : 'DNF@' + c.s.toFixed(0)} w${c.wallHits} g${g}`); }
  console.log(id.padEnd(10), out.join('  ')); }
console.log(bad ? `FLAG ${bad}` : 'CLEAN');
