// Bot vs bot: several races per course; both cars must finish with nobody stuck. Prints winner, margin, lead changes.
import { TRACK_DIR, COURSE_OPT } from './argv.mjs';
import fs from 'node:fs'; import path from 'node:path';
const { loadTrack } = await import('../src/track.js'); const { createDrive } = await import('../src/drive.js');
const A = TRACK_DIR;
const tr = await loadTrack(async (n, t) => { const b = fs.readFileSync(path.join(A, n)); return t === 'json' ? JSON.parse(b) : b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); }, COURSE_OPT);
const D = createDrive(tr, null, { headless: true }); let ok = true, wins = [0, 0];
for (const [course, runs] of [[0, 8], [1, 3]]) for (let k = 0; k < runs; k++) {
  D.course = course; D.startRace('vs', { watch: true }); let n = 0, stuck = 0, st = [0, 0], lead = 0, passes = 0, contact = 0;
  while ((D.race.finish == null || D.race.rivalFinish == null) && n++ < 120 * 900) {
    D.advance(1); const c = D.car, r = D.rival.car; if (c.bump > 0) { contact++; c.bump = 0; }
    [c, r].forEach((q, i) => { const fin = i ? D.race.rivalFinish : D.race.finish; if (fin == null && q.t > 4 && Math.hypot(q.vx, q.vy) < 1.5) { st[i] += 1 / 120; if (st[i] > 1.5) { stuck++; st[i] = 0; } } else st[i] = 0; });
    const l = Math.sign(c.s - r.s); if (l && lead && l !== lead) passes++; if (l) lead = l;
  }
  const R = D.race, done = R.finish != null && R.rivalFinish != null, white = R.finish < R.rivalFinish; wins[white ? 0 : 1]++; ok = ok && done && stuck === 0;
  console.log(`${done && !stuck ? 'PASS' : 'FAIL'}  ${D.COURSES[course].id}  ${white ? 'white' : 'red'} wins by ${Math.abs(R.finish - R.rivalFinish).toFixed(2)} s  white ${R.finish?.toFixed(1)} red ${R.rivalFinish?.toFixed(1)}  lead changes ${passes}  contact ${(contact / 120).toFixed(1)} s  walls ${D.car.wallHits},${D.rival.car.wallHits}  stuck ${stuck}  result.win ${R.result.win}`);
}
console.log(`wins white ${wins[0]} red ${wins[1]}`, ok ? 'WATCH CHECKS PASS' : 'WATCH CHECKS FAIL'); process.exit(ok ? 0 : 1);
