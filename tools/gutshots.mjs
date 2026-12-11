// Gutter checks in the real page (Metal WebGPU, real-time loop): numeric asserts plus screenshots.
// node tools/gutshots.mjs <outdir>
import fs from 'node:fs'; import path from 'node:path'; import { open } from './lib.mjs';
const out = process.argv[2] || 'shots/gut'; fs.mkdirSync(out, { recursive: true });
let ok = true; const say = (n, p, d) => { ok = ok && p; console.log(`${p ? 'PASS' : 'FAIL'}  ${n}  ${d}`); };
const S = await open('?gutdbg', { w: 1600, h: 900 }), p = S.p;
await p.waitForFunction(() => window.__w && window.__w.drive && window.__gutPlace, null, { timeout: 120000 });
await p.keyboard.press('ShiftLeft');   // user gesture: starts audio
const sites = await p.evaluate(() => { const tr = __w.tr, sd = tr.sides(), SF = tr.SF, res = { dry: null, wet: null };
  for (let i = 300; i < tr.n - 200; i += 5) for (const k of [0, 1]) { let good = true; for (let j = 0; j < 90 && good; j++) { const q = i + j; if (sd.gut[k][q] < 0.99 || Math.abs(tr.f[q * SF + 11]) > 1 / 300) good = false; }
    if (good) { const s = i * tr.step, w = sd.wet(s + 30) && sd.wet(s + 120); if (w && !res.wet) res.wet = { s, k }; if (!w && !sd.wet(s + 30) && !res.dry) res.dry = { s, k }; } }
  return res; });
console.log('sites', JSON.stringify(sites));
const sleep = ms => p.waitForTimeout(ms), G = () => p.evaluate(() => window.__w.gut), shot = n => p.screenshot({ path: path.join(out, n + '.png') });
const until = async (f, ms = 6000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const g = await G(); if (f(g)) return g; await sleep(30); } return await G(); };
const mode = async (m) => p.evaluate(m => { if (__w.state.mode !== m) dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyN' })); }, m);
// A: low speed jolt, dusk, debug overlay on
await mode(0); await p.evaluate(([s, k]) => __gutPlace(s + 30, k, 30, 2.5, -0.3, 0.12), [sites.dry.s, sites.dry.k]);
let g = await until(g => g.car.evt && g.car.evt.s >= sites.dry.s + 30); await sleep(250); g = await G(); await shot('A_jolt_dusk_debug');
say('A jolt below 40 km/h', g.car.evt && g.car.evt.kind === 'jolt', `event ${JSON.stringify(g.car.evt)}; wheels ${g.car.wsurf.join('')}; drops ${g.car.wdrop.map(x => x.toFixed(2))}`);
const vis = await p.evaluate(() => ['wheels', 'gutdbg'].map(id => { const b = document.getElementById(id).getBoundingClientRect(); return b.width > 0 && b.height > 0; }));
say('A feedback: wheel icon, dust, rumble, thunk, shake, debug text', vis.every(Boolean) && g.wheelCls.some(c => c.includes('g')) && g.puffs > 0 && g.rumble > 0 && g.audio && g.audio.thunks > 0 && /gutter/.test(g.dbg || ''), `icon ${JSON.stringify(g.wheelCls)}, sprites ${g.puffs}, rumble ${g.rumble.toFixed(2)}, audio ${JSON.stringify(g.audio)}, shake ${g.shake}, icon+panel visible ${vis}`);
// B: mid speed damage, night, wet run
await mode(1); await p.evaluate(([s, k]) => __gutPlace(s + 30, k, 65, 2.5, -0.3, 0.45), [sites.wet.s, sites.wet.k]);
g = await until(g => g.car.evt && g.car.evt.s >= sites.wet.s + 30, 8000); await sleep(200); g = await G(); await shot('B_damage_night_spray'); console.log('B car', await p.evaluate(() => { const c = __w.drive.car; return [__w.state.view, __w.drive.mode, c.s.toFixed(1), c.d.toFixed(2), (Math.hypot(c.vx, c.vy) * 3.6).toFixed(0), c.wsurf.join('')].join(' '); }));
say('B damage at 40-90 km/h', g.car.evt && ['bent rim', 'puncture'].includes(g.car.evt.kind) && g.car.wdmg.some(x => x), `event ${JSON.stringify(g.car.evt)}; damage ${g.car.wdmg.join('')}; icon ${JSON.stringify(g.wheelCls)}; sprites ${g.puffs}`);
console.log('B probe', await p.evaluate(async () => { const a = __w.drive.car.t; await new Promise(r => setTimeout(r, 500)); return [a, __w.drive.car.t, document.getElementById('stat').textContent.slice(0, 80)]; }));
await sleep(1500); await shot('B2_damage_after');
// C: crash at 120, slow-motion replay, then free drive puts the car back
await mode(0); await p.evaluate(([s, k]) => __gutPlace(s + 30, k, 120, 3, -0.2, 0.6), [sites.dry.s, sites.dry.k]);
g = await until(g => g.replay, 9000); await sleep(1400); await shot('C_crash_replay'); const msg = await p.evaluate(() => document.getElementById('msg').textContent);
say('C crash -> slow-motion replay', g.replay && g.car.crash && /CRASH/.test(msg), `replay ${g.replay}, crash ${JSON.stringify(g.car.crash)}, message "${msg.slice(0, 60)}"`);
await sleep(1800); await shot('C2_crash_replay_late');
await p.keyboard.press('Enter'); await sleep(400); g = await G();
say('C Enter skips the replay, car back on the road', !g.replay && !g.car.crash, `replay ${g.replay}, crash ${g.car.crash}`);
// D: time attack crash offers a section restart
await p.evaluate(() => { __w.drive.course = 1; }); await p.keyboard.press('KeyG'); await sleep(3600); await p.evaluate(([s, k]) => __gutPlace(s + 30, k, 120, 3, -0.2, 0.6, true), [sites.dry.s, sites.dry.k]);
await until(g => g.replay, 9000); await p.keyboard.press('Enter'); await sleep(300); await shot('D_timeattack_crashed');
const ph = await p.evaluate(() => [__w.drive.race.phase, document.getElementById('msg').textContent]);
say('D time attack crash: restart offered', ph[0] === 'crashed' && /Restart section/.test(ph[1]), `phase ${ph[0]}, message "${ph[1].slice(0, 90)}"`);
const btn = await p.evaluate(() => { const b = document.querySelector('#msg .act[data-act=section]'); if (!b) return null; const r = b.getBoundingClientRect(), e = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return e === b; });
say('D restart button is clickable (hit-test)', btn === true, `elementFromPoint hits the button: ${btn}`);
await p.click('#msg .act[data-act=section]'); await sleep(300); const ph2 = await p.evaluate(() => __w.drive.race.phase);
say('D restart from section', ph2 === 'count' || ph2 === 'run', `phase after click ${ph2}`);
// E: night lip visibility, car stopped next to a gutter, chase camera
await mode(1); await p.evaluate(([s, k]) => __gutPlace(s, k, 25, 0, -1.3, 0), [sites.dry.s, sites.dry.k]); await sleep(2500); await shot('E_lip_night');
await mode(0); await sleep(600); await shot('E_lip_dusk');
console.log('page errors', S.errs()); ok = ok && S.errs() === 0; await S.close();
// F: phone layout
const P2 = await open('?gutdbg', { w: 390, h: 844 }), q = P2.p; await q.waitForFunction(() => window.__gutPlace, null, { timeout: 120000 });
await q.evaluate(([s, k]) => __gutPlace(s + 30, k, 65, 2.5, -0.3, 0.45), [sites.dry.s, sites.dry.k]); await q.waitForTimeout(1800); await q.screenshot({ path: path.join(out, 'F_phone.png') });
const lay = await q.evaluate(() => { const r = (id) => { const b = document.getElementById(id).getBoundingClientRect(); return [b.left, b.top, b.right, b.bottom].map(Math.round); }; return { wheels: r('wheels'), dbg: r('gutdbg'), map: r('map'), vw: innerWidth, vh: innerHeight }; });
const inside = (b) => b[2] > b[0] && b[0] >= 0 && b[1] >= 0 && b[2] <= lay.vw && b[3] <= lay.vh;
say('F phone: wheel icon and debug panel on screen', inside(lay.wheels) && inside(lay.dbg), JSON.stringify(lay));
console.log('phone page errors', P2.errs()); ok = ok && P2.errs() === 0; await P2.close();
console.log(ok ? 'GUTTER PAGE CHECKS PASS' : 'GUTTER PAGE CHECKS FAIL'); process.exit(ok ? 0 : 1);
