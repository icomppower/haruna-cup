// Course picker (L): region tabs, switching course reloads with only that course's files fetched.
import { open } from './lib.mjs';
let ok = true; const say = (n, p, d) => { ok = ok && p; console.log(`${p ? 'PASS' : 'FAIL'}  ${n}  ${d}`); };
for (const [tag, o] of [['desk', { w: 1280, h: 720 }], ['phone', { w: 390, h: 844, touch: true }]]) {
  const S = await open('?course=haruna', o), p = S.p, got = []; p.on('request', r => { const u = r.url(); if (u.includes('/tracks/')) got.push(u.split('/tracks/')[1]); });
  await p.waitForFunction('window.__ready', null, { timeout: 120000 });
  await p.click('#bC'); await p.waitForSelector('#picker [data-pc]'); const tabs = await p.$$eval('#picker [data-ptab]', b => b.map(x => x.textContent));
  say(`${tag}: picker opens with region tabs`, tabs.length === 3, tabs.join(' / '));
  const fit = await p.evaluate(() => { const r = document.querySelector('#picker .gw').getBoundingClientRect(); return { l: r.left, r: r.right, vw: innerWidth }; }); say(`${tag}: picker fits the screen`, fit.l >= 0 && fit.r <= fit.vw + 1, JSON.stringify(fit));
  const b = await p.$('#picker [data-pc="iroha-down"]'), hit = await b.evaluate(el => { const r = el.getBoundingClientRect(); return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === el; });
  say(`${tag}: course button is hit-testable`, hit, String(hit));
  got.length = 0; await Promise.all([p.waitForNavigation(), b.click()]); await p.waitForFunction('window.__ready', null, { timeout: 120000 });
  const id = await p.evaluate(() => __w.tr.course.id), other = got.filter(u => !u.startsWith('iroha-down/'));
  say(`${tag}: switched course loads only that course`, id === 'iroha-down' && other.length === 0, `course ${id}; fetched ${got.length} files, others ${JSON.stringify(other)}`);
  say(`${tag}: no page errors`, S.errs() === 0, S.errs() + ' errors'); await S.close();
}
console.log(ok ? 'PICKER CHECKS PASS' : 'PICKER CHECKS FAIL'); process.exit(ok ? 0 : 1);
