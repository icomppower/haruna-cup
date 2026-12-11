// Phase 3 checks without a display: battles on both courses at every bot level (finish, no stuck car, contact count),
// an overtake scenario, and the time attack ghost (saved, reloaded, replays to the same spot).
import { TRACK_DIR, COURSE_OPT } from './argv.mjs';
import fs from 'node:fs'; import path from 'node:path';
const mem = new Map(); globalThis.localStorage = { getItem: k => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: k => mem.delete(k) };
const { loadTrack } = await import('../src/track.js'); const { createDrive } = await import('../src/drive.js');
const A = TRACK_DIR;
const tr = await loadTrack(async (n, t) => { const b = fs.readFileSync(path.join(A, n)); return t === 'json' ? JSON.parse(b) : b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); }, COURSE_OPT);
const D = createDrive(tr, null, { headless: true }); let ok = true; const say = (name, pass, detail) => { ok = ok && pass; console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}  ${detail}`); };
function battle(course, level, playerPace) {
  D.course = course; D.level = level; D.startRace('vs', { auto: true });
  let bumps = 0, was = false, stuck = 0, stT = [0, 0], minGap = 1e9, maxGap = -1e9, lead = 0, passes = 0, n = 0;
  while ((D.race.finish == null && !D.car.crashed) || (D.race.rivalFinish == null && !D.rival.car.crashed)) {
    D.bot.pace = typeof playerPace === 'function' ? playerPace(D.car.t) : playerPace; D.advance(1); if (++n > 120 * 900) break;
    const c = D.car, r = D.rival.car, touch = c.bump > 0.9 * (c.lastBump || 0) && c.bump > 0; if (c.bump > 0 && !was) bumps++; was = c.bump > 0; c.bump = 0;
    [c, r].forEach((k, i) => { const fin = i ? D.race.rivalFinish : D.race.finish; if (fin == null && !k.crashed && k.t > 4 && Math.hypot(k.vx, k.vy) < 1.5) { stT[i] += 1 / 120; if (stT[i] > 1.5) { stuck++; stT[i] = 0; } } else stT[i] = 0; });
    const gap = c.s - r.s; minGap = Math.min(minGap, gap); maxGap = Math.max(maxGap, gap); const l = Math.sign(gap); if (l && lead && l !== lead) passes++; if (l) lead = l;
  }
  const R = D.race, crashes = [D.car, D.rival.car].filter(k => k.crashed).length, gut = [D.car, D.rival.car].map(k => k.gutN.damage + '/' + k.gutN.crash).join(' '); return { crashes, gut, done: (R.finish != null || D.car.crashed) && (R.rivalFinish != null || D.rival.car.crashed), player: R.finish, rival: R.rivalFinish, win: R.result?.win, bumps, stuck, passes, gap: [Math.round(minGap), Math.round(maxGap)], walls: [D.car.wallHits, D.rival.car.wallHits] };
}
for (const course of [0, 1]) for (const level of [0, 1, 2]) {
  const r = battle(course, level, 1), nm = `${D.COURSES[course].id} · bot ${D.LEVELS[level].name} · equal-pace player`;
  say('battle ' + nm, r.done && r.stuck === 0, `player ${r.player?.toFixed(1)} s, rival ${r.rival?.toFixed(1)} s, contacts ${r.bumps}, lead changes ${r.passes}, gap ${r.gap} m, walls ${r.walls}, stuck ${r.stuck}, gutter damage/crash ${r.gut}`);
}
{ const r = battle(0, 2, t => t < 12 ? 1.05 : 0.72); say('battle sprint · slow player gets overtaken', r.done && r.stuck === 0 && r.win === false, `player ${r.player?.toFixed(1)} s, rival ${r.rival?.toFixed(1)} s, contacts ${r.bumps}, lead changes ${r.passes}, gap ${r.gap} m, walls ${r.walls}`); }
{ const r = battle(0, 0, 1); say('battle sprint · fast player beats the easy bot', r.win === true, `win ${r.win}, player ${r.player?.toFixed(1)} s`); }
for (const course of [0, 1]) {
  const id = D.COURSES[course].id; D.course = course; D.startRace('ta', { auto: true, saveAuto: true }); D.bot.pace = 0.9;
  let n = 0; while (D.race.finish == null && n++ < 120 * 900) D.advance(1); const fin = [D.car.x, D.car.z], t1 = D.race.result.time, saved = D.race.result.saved, g = D.ghostOf(id);
  say(`time attack ${id}: ghost saved`, !!saved && !!g && g.time === t1, `time ${t1} s, ${(mem.get('touge.ghost.' + id).length / 1024).toFixed(0)} KB stored`);
  D.startRace('ta', { auto: true, saveAuto: true }); D.bot.pace = 1; const V = D.rival; n = 0; while (V && V.i * 4 < V.inputs.length && n++ < 120 * 900) D.advance(1);
  const dev = V ? Math.hypot(V.car.x - fin[0], V.car.z - fin[1]) : NaN; say(`time attack ${id}: ghost replays within 1 cm`, dev < 0.01 && Math.abs(V.car.t - t1) < 0.001, `deviation ${dev} m, ghost time ${V?.car.t.toFixed(3)} s`);
  while (D.race.finish == null && n++ < 120 * 1800) D.advance(1); const r2 = D.race.result; say(`time attack ${id}: faster run becomes the new best`, r2.newBest && r2.time < t1 && D.ghostOf(id).time === r2.time, `second run ${r2.time} s, delta ${r2.delta} s`);
}
console.log(ok ? 'RACE CHECKS PASS' : 'RACE CHECKS FAIL'); process.exit(ok ? 0 : 1);
