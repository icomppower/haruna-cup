// Part 4 HUD in the real page: layout at 1280x720 and the 390 px phone (touch), clear of the centre third of the road,
// no overlaps, pace notes, gap meter (hidden in lights out), rival tag + edge arrow, line guide, redline follows the engine,
// full map on Y; dusk and night shots. node tools/hudshots.mjs <outdir>
import fs from 'node:fs'; import path from 'node:path'; import { open } from './lib.mjs';
const out = process.argv[2] || 'shots/hud'; fs.mkdirSync(out, { recursive: true });
let ok = true; const say = (n, p, d) => { ok = ok && p; console.log(`${p ? 'PASS' : 'FAIL'}  ${n}  ${d}`); };
const key = (p, code, o = {}) => p.evaluate(([c, o]) => dispatchEvent(new KeyboardEvent('keydown', { code: c, ...o })), [code, o]);
async function run(w, h, tag, touch) {
  const S = await open('', { w, h, touch }), p = S.p; await p.waitForFunction(() => window.__w && window.__w.drive && window.__w.hud, null, { timeout: 120000 }); await p.waitForTimeout(600);
  const sleep = ms => p.waitForTimeout(ms), shot = n => p.screenshot({ path: path.join(out, `${tag}_${n}.png`) });
  const boxes = () => p.evaluate(() => { const r = {}; for (const id of ['pn', 'gapm', 'strip', 'inst', 'wheels', 'attr', 'pads', 'hud', 'fmap', ...(document.getElementById('bar').scrollWidth > document.getElementById('bar').clientWidth + 1 ? ['bar'] : [...document.querySelectorAll('#bar button')].map(b => b.id)), ...[...document.querySelectorAll('#pads button')].map(b => b.id)]) { const e = document.getElementById(id); if (!e || getComputedStyle(e).display === 'none' || getComputedStyle(e).visibility === 'hidden') continue; const b = e.getBoundingClientRect(); if (b.width && b.height) r[id] = [b.left, b.top, b.right, b.bottom].map(Math.round); } return r; });
  // a battle with the bot driving the player car, so both cars move; fast-forward into the hairpins
  await p.evaluate(() => { const d = __w.drive; d.course = 0; d.level = 1; dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyV' })); d.race.auto = true; }); await sleep(300);
  await p.evaluate(() => { const d = __w.drive; d.advance(120 * 13); }); await sleep(500);
  let H = await p.evaluate(() => __w.hud), B = await boxes();
  const hudIds = ['pn', 'gapm', 'strip', 'inst', 'wheels'], cx0 = w / 3, cx1 = 2 * w / 3, cy0 = h * (touch ? 0.36 : 0.3), cy1 = h * (touch ? 0.74 : 0.94);
  const inter = (a, b) => a[0] < b[2] - 1 && b[0] < a[2] - 1 && a[1] < b[3] - 1 && b[1] < a[3] - 1;
  const centre = hudIds.filter(k => B[k] && inter(B[k], [cx0, cy0, cx1, cy1]));
  say(`${tag}: HUD panels clear the centre third of the road`, centre.length === 0, `zone x ${cx0 | 0}-${cx1 | 0} y ${cy0 | 0}-${cy1 | 0}; hits ${centre.join(',') || 'none'}; ${hudIds.map(k => k + ' ' + (B[k] || '-')).join(' | ')}`);
  const ids = Object.keys(B).filter(k => k !== 'pads' && k !== 'fmap' && k !== 'hud'), ov = []; for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) if (inter(B[ids[i]], B[ids[j]]) && !(ids[i].startsWith('p') && ids[i].length === 2 && ids[j].startsWith('p') && ids[j].length === 2)) ov.push(ids[i] + '/' + ids[j]);
  const inView = ids.filter(k => B[k][0] < 0 || B[k][1] < 0 || B[k][2] > w + 0.5 || B[k][3] > h + 0.5);
  say(`${tag}: no HUD/button overlaps, all on screen`, ov.length === 0 && inView.length === 0, `overlaps ${ov.join(',') || 'none'}; off-screen ${inView.join(',') || 'none'}`);
  say(`${tag}: pace note, objective, gap meter, strip, instruments live`, /^(HAIRPIN [LR]|[1-6] (LEFT|RIGHT)|STRAIGHT)/.test(H.note) && /m$|NOW/.test(H.dist) && /^BATTLE · finish ahead of the rival/.test(H.obj) && H.gap && /RIVAL (AHEAD|BEHIND)/.test(H.gap.label) && H.strip.up.length === 3 && H.inst.kmh > 20, JSON.stringify({ note: H.note, dist: H.dist, next: H.next, obj: H.obj, gap: H.gap, strip: H.strip, inst: H.inst }));
  say(`${tag}: rival tag says RIVAL with the distance`, H.tag && /^RIVAL \d+ m$/.test(H.tag.label), JSON.stringify(H.tag));
  await shot('battle_dusk');
  // line guide: off in battles by default, E turns it on; amber chevrons in a braking zone
  const g0 = H.guide.on; await key(p, 'KeyE'); await sleep(150); let A = 0, N = 0;
  for (let i = 0; i < 40 && !A; i++) { await p.evaluate(() => __w.drive.advance(24)); await sleep(60); const g = await p.evaluate(() => __w.hud.guide); N = Math.max(N, g.n); A = g.amber; }
  say(`${tag}: line guide off in battle by default, E shows chevrons, amber in a braking zone`, !g0 && N >= 8 && A > 0, `default ${g0}, chevrons ${N}, amber ${A}`);
  await shot('battle_guide'); await key(p, 'KeyE');
  // lights out hides the gap meter and the rival tag; H again hides all, H again full
  await key(p, 'KeyH'); await sleep(150); const lo = await p.evaluate(() => ({ h: __w.hud, gap: getComputedStyle(document.getElementById('gapm')).display, pn: getComputedStyle(document.getElementById('pn')).display }));
  say(`${tag}: lights out hides the gap meter and the rival tag, pace notes stay`, lo.h.mode === 1 && lo.gap === 'none' && !lo.h.tag && lo.pn !== 'none', JSON.stringify({ mode: lo.h.mode, gap: lo.gap, tag: lo.h.tag, pn: lo.pn }));
  await shot('lightsout'); await key(p, 'KeyH'); await key(p, 'KeyH'); await sleep(100);
  // redline follows the engine: raise it like a high-rev swap
  const r0 = await p.evaluate(() => ({ red: document.querySelector('#inst .red').style.left, m: __w.hud.inst })); await p.evaluate(() => { __w.drive.TUNE.redline = 11000; __w.drive.TUNE.upshiftRpm = 10600; }); await sleep(150);
  const r1 = await p.evaluate(() => ({ red: document.querySelector('#inst .red').style.left, m: __w.hud.inst, ticks: document.querySelectorAll('#inst .tk span').length }));
  say(`${tag}: redline marker moves with the engine (7,700 -> 11,000 rpm)`, r0.m.redline !== 11000 && r1.m.redline === 11000 && r1.m.max === 12000 && r0.red !== r1.red && r1.ticks === 11, `${r0.m.redline} @ ${r0.red} of ${r0.m.max} -> ${r1.m.redline} @ ${r1.red} of ${r1.m.max}, ${r1.ticks} ticks`);
  await p.evaluate(() => __w.drive.start && 0);
  // off-screen arrow: rival far behind -> edge arrow
  await p.evaluate(() => { const d = __w.drive; d.rival.car.s -= 0; }); 
  const tg = await p.evaluate(async () => { const d = __w.drive, V = d.rival; const c = V.car; const s0 = d.car.s - 60, q = __w.tr.sample(s0); Object.assign(c, { s: s0, x: q.p[0], z: q.p[2], y: q.p[1] }); await new Promise(r => setTimeout(r, 200)); return __w.hud.tag; });
  say(`${tag}: rival behind the camera gets an edge arrow on screen`, tg && tg.on === false && tg.x >= 0 && tg.x <= w && tg.y >= 0 && tg.y <= h, JSON.stringify(tg));
  // full map
  await key(p, 'KeyY'); await sleep(200); const fm = await p.evaluate(() => { const e = document.getElementById('fmap'), b = e.getBoundingClientRect(); return { on: __w.hud.map, d: getComputedStyle(e).display, b: [b.left, b.top, b.right, b.bottom].map(Math.round) }; });
  say(`${tag}: Y opens the full course map on screen`, fm.on && fm.d !== 'none' && fm.b[0] >= 0 && fm.b[2] <= w && fm.b[3] <= h, JSON.stringify(fm)); await shot('map'); await key(p, 'KeyY');
  // ghost label in time attack (fake a ghost by saving the bot's run), night shot
  await p.evaluate(() => { dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyN' })); }); await p.evaluate(() => __w.drive.advance(240)); await sleep(400); await shot('battle_night');
  const ta = await p.evaluate(async () => { const d = __w.drive; d.startRace('ta', { auto: true, saveAuto: true }); d.race.phase = 'run'; d.advance(120 * 200); return d.race.result; });
  await p.evaluate(() => { dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyG' })); __w.drive.race.auto = true; }); await sleep(200); await p.evaluate(() => __w.drive.advance(120 * 12)); await sleep(400);
  H = await p.evaluate(() => __w.hud);
  say(`${tag}: time attack shows GHOST labels and the target time`, (!H.tag || /^GHOST/.test(H.tag.label)) && H.gap && /GHOST/.test(H.gap.label) && /TIME ATTACK · beat the ghost \d:\d\d\.\d\d/.test(H.obj), JSON.stringify({ obj: H.obj, gap: H.gap, tag: H.tag, saved: ta && ta.saved }));
  await shot('ta_night');
  console.log(tag, 'page errors', S.errs()); ok = ok && S.errs() === 0; await S.close();
}
await run(1280, 720, 'desk', false); await run(390, 844, 'phone', true);
console.log(ok ? 'HUD PAGE CHECKS PASS' : 'HUD PAGE CHECKS FAIL'); process.exit(ok ? 0 : 1);
