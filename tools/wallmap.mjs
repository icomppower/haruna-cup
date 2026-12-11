// Where the bot hits walls: node tools/wallmap.mjs --course <id> [--dir rev] [--car fr-hatch] [--paces 1,0.93]
import { TRACK_DIR, COURSE_OPT } from './argv.mjs';
import fs from 'node:fs';
import { loadTrack, diskGetter } from '../src/track.js'; import { newCar, stepCar, packInput, DT, TUNE, applyPreset } from '../src/sim.js'; import { buildLine, newBot, botInput, BOT, courseBot } from '../src/bot.js'; import { carOf } from '../src/cars.js';
const arg = (k, d) => process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1] : d;
const tr = await loadTrack(diskGetter(fs, TRACK_DIR), COURSE_OPT), loop = tr.loop, s0 = loop ? 20 : 60, sEnd = loop ? 20 + tr.meta.laps * tr.meta.lapLength : tr.length - 30;
const car = carOf(arg('--car', 'fr-hatch')), T = applyPreset({ ...TUNE, ...car.tune }, tr.meta.handling), B = { ...BOT, ...courseBot(tr), ...car.bot }, line = buildLine(tr, T, B);
for (const p of arg('--paces', '1,0.93').split(',').map(Number)) { const c = newCar(tr, s0), b = newBot(); b.pace = p; let h = 0, drifts = 0, wasD = false; const hits = [];
  while (c.s < sEnd && c.t < 1500 && !c.crashed) { stepCar(c, packInput(botInput(c, tr, line, b, DT, T, B)), tr, T); if (c.drift && !wasD) drifts++; wasD = !!c.drift; if (c.wallHits > h) { h = c.wallHits; hits.push(`${c.s.toFixed(0)}(${(Math.hypot(c.vx, c.vy) * 3.6).toFixed(0)}${c.drift ? 'D' : ''})`); } }
  console.log(p, c.t.toFixed(0) + 's', 'drifts', drifts, 'hits', hits.join(' ')); }
