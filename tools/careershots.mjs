// Part 5 in the real page, at 1280x720 and on the 390 px phone (touch): garage tabs fit, buy + before/after, test drive
// (no credits, no mileage), mileage from your own driving, a ladder race paid and recorded, profile survives a reload and
// an export -> reset -> import, paint, course lock. node tools/careershots.mjs <outdir>
import fs from 'node:fs'; import path from 'node:path'; import { open } from './lib.mjs';
const out = process.argv[2] || 'shots/career'; fs.mkdirSync(out, { recursive: true });
let ok = true; const say = (n, p, d) => { ok = ok && p; console.log(`${p ? 'PASS' : 'FAIL'}  ${n}  ${d}`); };
const key = (p, code, type = 'keydown') => p.evaluate(([c, t]) => dispatchEvent(new KeyboardEvent(t, { code: c })), [code, type]);
const same = (a, b) => canon({ ...a, odo: 0 }) === canon({ ...b, odo: 0 }) && Math.abs(a.odo - b.odo) < 1;
const canon = o => JSON.stringify(o, (k, v) => v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).filter(([x]) => x !== 'exported').sort()) : v);
async function run(w, h, tag, touch) {
  const S = await open('', { w, h, touch }), p = S.p, sleep = ms => p.waitForTimeout(ms), shot = n => p.screenshot({ path: path.join(out, `${tag}_${n}.png`) });
  const ready = () => p.waitForFunction(() => window.__w && window.__w.career && window.__w.drive && window.__w.car, null, { timeout: 120000 });
  await ready(); await sleep(500); p.on('dialog', d => d.accept());
  const P = () => p.evaluate(() => JSON.parse(JSON.stringify(__w.career.P)));
  const fit = () => p.evaluate(() => { const g = document.querySelector('#garage .gw'), bs = [...document.querySelectorAll('#garage button')].filter(b => b.offsetParent), r = g.getBoundingClientRect();
    return { over: g.scrollWidth - g.clientWidth, left: Math.round(r.left), right: Math.round(r.right), vw: innerWidth, small: bs.filter(b => matchMedia('(pointer:coarse)').matches && b.getBoundingClientRect().height < 32).map(b => b.textContent.slice(0, 18)), tabs: [...document.querySelectorAll('#garage .gt button')].map(b => Math.round(b.getBoundingClientRect().right)) }; });
  const fits = f => f.over <= 0 && f.left >= 0 && f.right <= f.vw && !f.small.length && f.tabs.every(x => x <= f.vw);
  const P0 = await P(); say(`${tag}: fresh profile (a parked car adds no mileage)`, P0.v === 1 && P0.credits === 0 && P0.odo === 0, `v${P0.v} credits ${P0.credits} odo ${P0.odo}`);
  // course lock + automatic bot level
  // L opens the course picker; picking Haruna's full course while the sprint ladder is open is refused
  await key(p, 'KeyL'); await p.waitForSelector('#picker [data-pc="haruna"][data-race="full"]', { timeout: 10000 }); await p.click('#picker [data-pc="haruna"][data-race="full"]'); await sleep(200); const lk = await p.evaluate(() => ({ course: __w.drive.course, toast: document.getElementById('hudtoast').textContent, lvl: document.getElementById('bL').textContent }));
  say(`${tag}: full course locked until the sprint ladder is cleared; bot level Auto`, lk.course === 0 && /clear the sprint ladder/.test(lk.toast) && lk.lvl === 'Bot: Auto', JSON.stringify(lk));
  // upgrades: before/after, buy
  await p.evaluate(() => { __w.career.P.credits = 1000; __w.career.save(); }); await key(p, 'KeyI'); await sleep(150);
  await p.click('#garage [data-tab="upgrades"]'); await p.click('#garage [data-sel="1"]'); await sleep(100);
  const ba = await p.evaluate(() => [...document.querySelectorAll('#garage .sc > div:not(.scn)')].map(d => d.textContent.replace(/\s+/g, ' ').trim()));
  say(`${tag}: before/after card for sport tyres (grip and rating up)`, ba.some(x => /^GRIP ?1\.\d+→ 1\.\d+/.test(x)) && ba.some(x => /^RATING ?\d+→ \d+/.test(x)), ba.join(' | '));
  const T0 = await p.evaluate(() => __w.drive.T.brakeDecel); await p.click('#garage [data-buy="brakes"]'); await sleep(150);
  const b1 = await p.evaluate(() => ({ credits: __w.career.P.credits, own: __w.career.P.cars[__w.drive.carId].own, parts: __w.drive.parts, brake: __w.drive.T.brakeDecel }));
  say(`${tag}: buying the brake kit charges 550, fits it, and the car brakes harder`, b1.credits === 450 && b1.own.brakes === 1 && b1.parts.brakes === 1 && b1.brake > T0 * 1.1, `${JSON.stringify(b1)} (was ${T0})`);
  await p.click('#garage [data-sel="1"]'); const f1 = await fit(); say(`${tag}: garage upgrades tab fits the screen`, fits(f1), JSON.stringify(f1)); await shot('garage_upgrades');
  // test drive: the part is on the car, but nothing is paid or counted
  await p.click('#garage [data-test="1"]'); await sleep(200); await key(p, 'ArrowUp'); await sleep(2500); await key(p, 'ArrowUp', 'keyup');
  const td = await p.evaluate(() => ({ test: __w.career.test, parts: __w.drive.parts, odo: __w.drive.odo, prof: __w.career.P.odo, credits: __w.career.P.credits, mode: __w.drive.mode }));
  say(`${tag}: test drive runs the part with no credits or mileage`, td.test && td.parts.tires === 1 && td.odo > 10 && td.prof === 0 && td.credits === 450, JSON.stringify(td));
  // own driving counts as mileage
  await key(p, 'Enter'); await sleep(200); await key(p, 'ArrowUp'); await sleep(2500); await key(p, 'ArrowUp', 'keyup'); await sleep(100);
  const od = await p.evaluate(() => ({ test: __w.career.test, parts: __w.drive.parts, prof: +__w.career.P.odo.toFixed(1) }));
  say(`${tag}: free drive adds mileage; test parts are gone`, !od.test && !od.parts.tires && od.parts.brakes === 1 && od.prof > 10, JSON.stringify(od));
  // ladder: only rival 1 open, race it; the bot drives the player car to the line, then the result is settled as a player run
  await key(p, 'KeyQ'); await sleep(150); const lad = await p.evaluate(() => ({ rows: document.querySelectorAll('#garage .lr').length, race: [...document.querySelectorAll('#garage [data-race]')].map(b => b.dataset.race), tab: __w.garage.tab }));
  const f2 = await fit(); say(`${tag}: ladder shows 2 x 5 rivals, only the first is open; fits`, lad.rows === 10 && lad.race.join() === 'sprint:0' && fits(f2), JSON.stringify({ ...lad, fit: f2 })); await shot('ladder');
  await p.click('#garage [data-race="sprint:0"]'); await sleep(400);
  const st = await p.evaluate(() => ({ msg: document.getElementById('msg').textContent, pace: __w.drive.race.pace, rival: __w.drive.rival.carId, obj: __w.hud.obj }));
  say(`${tag}: ladder race against Late Brake at its own fixed pace`, /Late Brake/.test(st.msg) && st.pace === 0.87 && st.rival === 'fr-hatch', JSON.stringify(st));
  await p.evaluate(() => { const d = __w.drive; d.race.auto = true; d.race.phase = 'run'; d.bot.pace = 0.95; let n = 0; while (d.race.finish == null && !d.car.crashed && n++ < 120 * 200) d.advance(1); d.race.auto = false; }); await sleep(600);
  const rs = await p.evaluate(() => ({ res: __w.drive.race.result, paid: __w.drive.race.paid, P: __w.career.P, msg: document.getElementById('msg').textContent }));
  const exp = rs.res.win ? 800 : 0;
  say(`${tag}: win pays the purse (+20% if clean) and ticks the ladder`, rs.res.win && rs.paid.credits === (rs.res.wall_hits ? 800 : 960) && rs.P.credits === 450 + rs.paid.credits && rs.P.ladder.sprint[0] === 1 && /\+\d[\d,]* CR/.test(rs.msg), `win ${rs.res.win}, walls ${rs.res.wall_hits}, paid ${JSON.stringify(rs.paid)}, credits ${rs.P.credits}, ladder ${rs.P.ladder.sprint}; msg "${rs.msg.slice(0, 140)}" (${exp})`);
  await shot('result');
  // reload: the profile is still there
  const before = await P(); await p.reload(); await ready(); await sleep(400); const after = await P();
  say(`${tag}: profile survives a reload`, same(before, after) && after.credits > 450, `credits ${after.credits}, odo ${after.odo.toFixed(1)}, ladder ${after.ladder.sprint}, parts ${JSON.stringify(after.cars)}`);
  // export -> reset -> import
  await key(p, 'KeyI'); await p.click('#garage [data-tab="profile"]'); const dl = p.waitForEvent('download'); await p.click('#garage [data-exp="1"]'); const file = path.join(out, `${tag}_profile.json`); await (await dl).saveAs(file);
  const f3 = await fit(); await shot('profile');
  await p.click('#garage [data-reset="1"]'); await sleep(150); const reset = await P();
  await p.setInputFiles('#gFile', file); await sleep(300); const back = await P();
  say(`${tag}: export, reset, import gives the same profile`, reset.credits === 0 && same(back, after) && fits(f3), `reset credits ${reset.credits}; imported credits ${back.credits}, odo ${back.odo.toFixed(1)}; file ${fs.statSync(file).size} B; msg "${await p.evaluate(() => (document.querySelector('#garage .gn') || {}).textContent)}"`);
  // paint: unlocked at the Club tier (8 km); the car is shown in it
  await p.evaluate(() => { __w.career.P.odo = 9000; __w.career.save(); }); await p.click('#garage [data-tab="upgrades"]'); await p.click('#garage [data-paint="blue"]'); await sleep(100);
  const pt = await p.evaluate(() => ({ paint: __w.career.P.cars[__w.drive.carId].paint, locked: [...document.querySelectorAll('#garage [data-paint]:disabled')].map(b => b.dataset.paint) }));
  say(`${tag}: paint picks up at its tier; later ones stay locked`, pt.paint === 'blue' && pt.locked.includes('gold') && !pt.locked.includes('blue'), JSON.stringify(pt));
  await key(p, 'Escape'); await key(p, 'Enter'); await p.evaluate(() => { const d = __w.drive; d.advance(120 * 3); }); await sleep(800); await shot('paint');
  const errs = S.errs(); say(`${tag}: no page errors`, errs === 0, `${errs}`);
  await S.close();
}
await run(1280, 720, 'desk', false);
await run(390, 844, 'phone', true);
console.log(ok ? 'CAREER PAGE CHECKS PASS' : 'CAREER PAGE CHECKS FAIL'); process.exit(ok ? 0 : 1);
