// node tools/upgtest.mjs [car|all] [paces]  -> bot solo lap times on the sprint and full course, stock vs each single upgrade vs packages
import { TRACK_DIR, COURSE_OPT } from './argv.mjs';
import fs from 'node:fs'; import path from 'node:path';
import { loadTrack } from '../src/track.js'; import { newCar, stepCar, packInput, DT, TUNE } from '../src/sim.js'; import { buildLine, newBot, botInput, BOT } from '../src/bot.js'; import { carOf, CARS } from '../src/cars.js';
import { withParts } from '../src/career.js';
const [which = 'all', pj = '0.96'] = process.argv.slice(2), paces = pj.split(',').map(Number);
const A = TRACK_DIR, tr = await loadTrack(async (n, t) => { const b = fs.readFileSync(path.join(A, n)); return t === 'json' ? JSON.parse(b) : b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); }, COURSE_OPT);
const CO = [['sprint', 5500, 6950], ['full', 60, tr.length - 120]];
export function lap(id, parts, s0, s1, pace) { const C = carOf(id), { T, B } = withParts({ ...TUNE, ...C.tune }, { ...BOT, ...C.bot }, parts), line = buildLine(tr, T, B), c = newCar(tr, s0, -1.6), b = newBot(); b.pace = pace;
  while (c.s < s1 && !c.crashed && c.t < 900) stepCar(c, packInput(botInput(c, tr, line, b, DT, T, B)), tr, T);
  return c.crashed ? 'CRASH' : +(c.t.toFixed(2)) + (c.gutN.damage ? 'd' : ''); }
const SETS = [['stock', {}], ['brakes', { brakes: 1 }], ['tires', { tires: 1 }], ['engine1', { engine: 1 }], ['coil', { coil: 1 }], ['lsd', { lsd: 1 }], ['weight', { weight: 1 }], ['engine2', { engine: 2 }], ['gearbox', { gearbox: 1 }], ['swap', { engine: 3 }],
  ['all-st2', { engine: 2, tires: 1, brakes: 1, coil: 1, lsd: 1, weight: 1, gearbox: 1 }], ['all-swap', { engine: 3, tires: 1, brakes: 1, coil: 1, lsd: 1, weight: 1, gearbox: 1 }]];
for (const C of CARS) { if (which !== 'all' && which !== C.id) continue;
  for (const [nm, p] of SETS) console.log(C.id.padEnd(10), nm.padEnd(9), CO.map(([cn, s0, s1]) => cn + ' ' + paces.map(pc => String(lap(C.id, p, s0, s1, pc)).padStart(7)).join(' ')).join('   ')); }
