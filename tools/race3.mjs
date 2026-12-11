// Phase 3 captures: battle (dusk + night, chase + bumper) and time attack with the ghost, plus page-error count.
import { open } from './lib.mjs'; import fs from 'node:fs';
const out = process.argv[2] || 'shots/race'; fs.mkdirSync(out, { recursive: true });
const S = await open('?cap&w=1920&h=1080', { w: 1920, h: 1080 }); const p = S.p; await p.waitForFunction('window.__ready', null, { timeout: 90000 });
const grab = async (name) => { const b = await p.evaluate(() => __grab()); fs.writeFileSync(`${out}/${name}.png`, Buffer.from(b, 'base64')); };
const shots = [['vs_start_dusk', 'vs', 1.2, 0, { level: 2 }], ['vs_hairpin_dusk', 'vs', 14, 0, { level: 2 }], ['vs_night', 'vs', 9, 1, { level: 2 }], ['vs_bumper_night', 'vs', 20, 1, { level: 2, cam: 'bumper' }], ['vs_pass_dusk', 'vs', 6, 0, { level: 0, pace: 1.0 }]];
for (const [name, kind, t, mode, o] of shots) { const I = await p.evaluate(([k, t, m, o]) => __race(k, t, m, { course: 0, ...o }), [kind, t, mode, o]); await grab(name); console.log(name, 'gap', I.gap_m?.toFixed(1), 'm'); }
const r1 = await p.evaluate(() => __race('ta', 80, 0, { course: 0, pace: 0.93, saveAuto: true }).then(() => __w.drive.race.result)); console.log('ta run 1', JSON.stringify(r1));
for (const [name, t, mode] of [['ta_ghost_dusk', 12, 0], ['ta_ghost_night', 22, 1]]) { const I = await p.evaluate(([t, m]) => __race('ta', t, m, { course: 0, pace: 0.9 }), [t, mode]); await grab(name); console.log(name, 'ghost gap', I.gap_m?.toFixed(1), 'm', I.rival); }
console.log('page errors', S.errs()); await S.close();
