// Path check: camera never under road/terrain on the 60 s run and the six poses; terrain never pokes through the road.
import { TRACK_DIR, COURSE_OPT } from './argv.mjs';
import fs from 'node:fs'; import path from 'node:path';
import { loadTrack, runCam, runS, poseCam, POSES, RUN } from '../src/track.js';
const A = TRACK_DIR;
const tr = await loadTrack(async (n, t) => { const b = fs.readFileSync(path.join(A, n)); return t === 'json' ? JSON.parse(b) : b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); }, COURSE_OPT);
let fail = 0; const bad = (m) => { fail++; if (fail < 12) console.log('FAIL', m); };
// 1. road vs terrain (LOD0 mesh)
let worst = 1e9, checked = 0;
for (let i = 0; i < tr.n; i++) {
  const s = i * tr.step, q = tr.sample(s), hw = q.width / 2;
  for (let d = -hw - 0.6; d <= hw + 0.6; d += 0.4) { const p = tr.at(s, d, 0), gap = p[1] - tr.hNear(p[0], p[2]); checked++; if (gap < worst) worst = gap; if (gap < 0.05) bad(`terrain through road s=${s} d=${d.toFixed(1)} gap=${gap.toFixed(2)}`); }
}
// 2. camera clearance
const clr = (eye) => eye[1] - tr.height(eye[0], eye[2]);
let minRun = 1e9;
for (let k = 0; k <= 600; k++) { const c = runCam(tr, k / 10), g = clr(c.eye); if (g < minRun) minRun = g; if (g < 0.6) bad(`run t=${k / 10} clearance ${g.toFixed(2)}`); }
const poses = POSES.map((p, i) => { const c = poseCam(tr, i), g = clr(c.eye); if (g < 0.6) bad(`pose ${i + 1} ${p.name} clearance ${g.toFixed(2)}`); return `${i + 1}:${p.name}=${g.toFixed(1)}m`; });
console.log(JSON.stringify({ roadSamples: checked, minRoadOverTerrain_m: +worst.toFixed(3), run: { s0: RUN.s0, s1: +runS(tr, 60).toFixed(0), minClearance_m: +minRun.toFixed(2), points: 601 }, poses, fails: fail }));
process.exit(fail ? 1 : 0);
