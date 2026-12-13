// Novice-driver check, no display needed. A first-time player through the event assists: steers towards the racing
// line with on/off input only (full left, full right or nothing) and never touches the brake.
//   node tools/novice.mjs <event course id>          pass = finishes with no stuck moment, in a time the runs table accepts
//   node tools/novice.mjs --pick <track> [fwd|rev]   prints the s0 / s1 of the 2 km section with the most hairpins
import fs from 'node:fs'; import path from 'node:path';
const mem = new Map(); globalThis.localStorage = { getItem: k => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: k => mem.delete(k) };
const { loadTrack, diskGetter } = await import('../src/track.js'), { createDrive } = await import('../src/drive.js'), { TUNE, DT } = await import('../src/sim.js'), { COURSES, pickCourse, applyCourse, raceIndex } = await import('../src/courses.js');
const ROOT = path.resolve(import.meta.dirname, '..'), a = process.argv.slice(2);
const load = async (track, dir) => { const d = path.join(ROOT, 'tracks', track); if (!fs.existsSync(d + '/track.json')) { console.error(`tracks/${track}/ is missing`); process.exit(1); }
  const meta = JSON.parse(fs.readFileSync(d + '/meta.json', 'utf8')), tr = await loadTrack(diskGetter(fs, d), { dir: meta.directions && meta.directions.length > 1 ? dir : 'fwd' }); tr.course = meta; tr.course.dir = tr.meta.reversed ? 'rev' : 'fwd'; return tr; };

if (a[0] === '--pick') {
  const tr = await load(a[1], a[2] === 'rev' ? 'rev' : 'fwd'), LEN = 2000, hp = tr.meta.hairpins || []; let best = null;
  for (let s0 = 100; s0 + LEN <= tr.length - 150; s0 += 50) { const n = hp.filter(h => h.s > s0 + 150 && h.s < s0 + LEN - 100).length; if (!best || n > best.n) best = { s0, s1: s0 + LEN, n }; }
  if (!best) { console.error('course shorter than 2.25 km: use race: \'full\' instead of s0 / s1'); process.exit(1); }
  console.log(`s0: ${best.s0}, s1: ${best.s1}   (${best.n} hairpins in 2.0 km, ${tr.course.dir})`); process.exit(0);
}

const C = pickCourse(a[0]); if (!C) { console.error(`usage: node tools/novice.mjs <${COURSES.map(c => c.id).join('|')}>`); process.exit(1); }
const tr = await load(C.track, C.dir); if (C.variant && (tr.course.variants || []).slice(1).includes(C.variant)) tr.course.variant_on = C.variant;
applyCourse(tr, C, TUNE);
const D = createDrive(tr, null, { headless: true }); D.course = raceIndex(D, C); D.startRace('ta');
const wrap = x => { while (x > Math.PI) x -= 2 * Math.PI; while (x < -Math.PI) x += 2 * Math.PI; return x; };
const R = D.race, RC = R.course, E = TUNE.event; let slow = 0, slowMax = 0, minKmh = 999, n = 0;
while (R.phase !== 'done' && R.phase !== 'crashed' && n++ < 700 / DT) {
  const c = D.car, v = Math.hypot(c.vx, c.vy), st = Math.min(tr.length - 1, c.s + 4 + 0.3 * v), tp = tr.at(st, D.line.dAt(st), 0), err = wrap(Math.atan2(tp[0] - c.x, -(tp[2] - c.z)) - c.psi);
  D.touch.steer = err > 0.03 ? 1 : err < -0.03 ? -1 : 0; D.touch.brake = 0; D.touch.throttle = 0;
  D.advance(1);
  if (D.car.t > 2.5) { const kmh = Math.hypot(D.car.vx, D.car.vy) * 3.6; minKmh = Math.min(minKmh, kmh); slow = kmh < E.stuckKmh ? slow + DT : 0; slowMax = Math.max(slowMax, slow); }
}
const res = R.result || {}, t = res.time ?? D.car.t, done = R.phase === 'done' && !res.crash, resets = D.evResets || 0;
const checks = [
  ['finishes the course', done, `${((RC.s1 - RC.s0) / 1000).toFixed(2)} km in ${t.toFixed(1)} s, reached ${Math.round(D.car.s - RC.s0)} m`],
  ['no stuck moment', resets === 0 && slowMax < 0.5, `resets ${resets}, longest crawl ${slowMax.toFixed(1)} s, slowest ${minKmh.toFixed(0)} km/h, fence touches ${D.car.wallHits}`],
  ['time the runs table accepts (30 to 600 s; aim for 60 to 240)', done && t >= 30 && t <= 600, `${t.toFixed(1)} s`],
];
let ok = true; for (const [name, pass, note] of checks) { ok = ok && pass; console.log(`${pass ? 'PASS' : 'FAIL'} ${name}  ${note}`); }
console.log(ok ? `NOVICE PASS ${C.id}` : `NOVICE FAIL ${C.id}`); process.exit(ok ? 0 : 1);
