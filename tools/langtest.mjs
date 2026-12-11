// Language switch (English / 繁體中文 / 日本語): node tools/langtest.mjs
// Node: every UI key has both translations; composed strings (career reasons, payout lines, saved log lines) translate.
// Page (desk + phone): English by default; the picker's language buttons switch live; the choice survives a reload;
// picker, garage tabs, a battle and a time attack in zh and ja leave no untranslated key and no stray English words.
import { open } from './lib.mjs';
import { literalKeys, dataKeys } from './langkeys.mjs';
let ok = true; const say = (n, p, d = '') => { ok = ok && p; console.log(`${p ? 'PASS' : 'FAIL'}  ${n}  ${d}`); };

// ---- Node ----
{ const { S } = await import('../src/strings.js'), I = await import('../src/i18n.js');
  const all = new Set([...literalKeys(), ...await dataKeys()]), gap = [...all].filter(k => !S[k] || !S[k].zh || !S[k].ja);
  say('table: every UI key has zh and ja', gap.length === 0, `${all.size} keys${gap.length ? ', missing ' + JSON.stringify(gap.slice(0, 8)) : ''}`);
  const slots = Object.entries(S).filter(([k, v]) => ['zh', 'ja'].some(l => JSON.stringify((k.match(/\{\w+\}/g) || []).sort()) !== JSON.stringify((v[l].match(/\{\w+\}/g) || []).sort())));
  say('table: translations keep the same {slots}', slots.length === 0, slots.map(x => x[0]).slice(0, 5).join(' | '));
  const cases = { 'needs Engine stage 1': ['需要引擎第一階', 'エンジン ステージ1が必要'], 'need 120 more credits': ['還差 120 點', 'あと 120 CR 必要'], 'Club tier (8 km)': ['會員級（8 km）', 'クラブ ランク（8 km）'],
    'win 800': ['勝出 800', '勝利 800'], 'no wall hits +160': ['零撞牆 +160', 'ノーヒット +160'], 'Full 10.4 km': ['全程 10.4 km', 'フル 10.4 km'], '3 laps': ['3 圈', '3 周'],
    '2026-11-29 Late Brake sprint: win +960': ['2026-11-29 遲煞 衝刺: 勝出 +960', '2026-11-29 レイトブレーキ スプリント: 勝利 +960'], 'Option B · mid canyon': ['方案 B · 峽谷中段', '案 B・渓谷の中盤'.replace('・', ' · ')] };
  for (const [l, j] of [['zh', 0], ['ja', 1]]) { I.setLang(l); const bad = Object.entries(cases).filter(([s, want]) => I.tx(s) !== want[j]); say(`tx: composed strings in ${l}`, bad.length === 0, bad.map(([s]) => `${s} -> ${I.tx(s)}`).join(' | '));
    const m = I.tv(['{cU} LADDER CLEARED', { cU: 'sprint' }]); say(`tv: stored message in ${l}`, m === (l === 'zh' ? '衝刺挑戰榜完成' : 'スプリント 勝ち抜き戦クリア'), m); }
  I.setLang('en'); say('English unchanged', I.tx('needs Engine stage 1') === 'needs Engine stage 1' && I.t('{n} laps', { n: 3 }) === '3 laps' && I.tv(['{cU} LADDER CLEARED', { cU: 'sprint' }]) === 'SPRINT LADDER CLEARED'); }

// ---- page ----
// English words allowed in zh/ja screens: units, keys, licences, author handles, real street / invented landmark names
const ALLOW = new Set(['Enter', 'Space', 'Shift', 'JSON', 'ODbL', 'OpenStreetMap', 'USGS', 'NAIP', '3DEP', 'Raain86', 'English', 'touge', 'profile', 'json', 'rpm', 'km', 'PS', 'kg', 'LAP', 'HUD', 'BOSS', 'ECU', 'AWD', 'GTクーペ', 'CPU', 'FR', 'GT', 'TV',
  'BEST', 'NEW', ...(await import('../src/cars.js')).CARS.flatMap(c => String(c.author).match(/[A-Za-z][A-Za-z'-]{3,}/g) || [])]);
const leftovers = async p => (await p.evaluate(() => ['#msg', '#pn', '#bar', '#picker', '#garage', '#gapm', '#inst', '#hudtoast', '#keys'].map(s => { const e = document.querySelector(s); return e && e.offsetParent !== null || (e && getComputedStyle(e).display !== 'none') ? e.innerText : ''; }).join('\n')))
  .match(/[A-Za-z][A-Za-z'-]{3,}/g)?.filter(w => !ALLOW.has(w)) || [];
const race = async (p, kind) => { await p.evaluate(k => { __w.state.view = 'drive'; __w.drive.startRace(k, k === 'vs' ? { auto: true } : { auto: true, saveAuto: false }); }, kind);
  await p.waitForTimeout(300); const count = await p.evaluate(() => document.getElementById('msg').innerText);
  await p.evaluate(() => { for (let i = 0; i < 400 && !(__w.drive.race && __w.drive.race.result); i++) __w.drive.advance(240); });
  await p.waitForTimeout(400); return { count, done: await p.evaluate(() => document.getElementById('msg').innerText), hud: await p.evaluate(() => __w.hud && __w.hud.obj) }; };
for (const [tag, o] of [['desk', { w: 1280, h: 720 }], ['phone', { w: 390, h: 844, touch: true }]]) {
  const S = await open('?course=haruna', o), p = S.p;
  await p.waitForFunction('window.__ready', null, { timeout: 120000 });
  say(`${tag}: English by default`, await p.evaluate(() => __w.lang === 'en' && document.getElementById('bT').textContent === 'Time attack'), await p.evaluate(() => __w.lang));
  await p.click('#bC'); await p.waitForSelector('#picker [data-lang="zh"]');
  const lb = await p.$('#picker [data-lang="zh"]'), hit = await lb.evaluate(el => { el.scrollIntoView({ block: 'center' }); const r = el.getBoundingClientRect(); return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === el; });
  say(`${tag}: picker language button is hit-testable`, hit);
  await lb.click(); await p.waitForTimeout(150);
  const z = await p.evaluate(() => ({ lang: __w.lang, head: document.querySelector('#picker .gh').firstChild.textContent, bar: document.getElementById('bT').textContent, html: document.documentElement.lang, btn: document.getElementById('bLang').textContent }));
  say(`${tag}: switches live to Traditional Chinese`, z.lang === 'zh' && z.head === '選擇賽道' && z.bar === '計時賽' && z.html === 'zh-Hant' && z.btn === '繁體中文', JSON.stringify(z));
  const fit = await p.evaluate(() => { const r = document.querySelector('#picker .gw').getBoundingClientRect(); return { l: r.left, r: r.right, vw: innerWidth }; });
  say(`${tag}: zh picker fits the screen`, fit.l >= 0 && fit.r <= fit.vw + 1, JSON.stringify(fit));
  await p.goto(p.url().replace(/[?&]lang=[^&]*/, '')); await p.waitForFunction('window.__ready', null, { timeout: 120000 });
  const kept = await p.evaluate(() => ({ lang: __w.lang, bar: document.getElementById('bT').textContent, title: document.title }));
  say(`${tag}: choice survives a reload`, kept.lang === 'zh' && kept.bar === '計時賽' && kept.title.startsWith('山道賽道'), JSON.stringify(kept));
  for (const L of ['zh', 'ja']) {
    if (L === 'ja') { await p.click('#bLang'); await p.waitForTimeout(150); say(`${tag}: bar button cycles to Japanese`, await p.evaluate(() => __w.lang === 'ja' && document.getElementById('bT').textContent === 'タイムアタック')); }
    await p.evaluate(() => __i18n.missing.clear());
    const words = new Set();
    await p.click('#bC'); await p.waitForSelector('#picker [data-ptab]'); for (const r of ['jp', 'us-mtn', 'us-city']) { await p.click(`#picker [data-ptab="${r}"]`); (await leftovers(p)).forEach(w => words.add(w)); } await p.click('#picker [data-pclose]');
    for (const tab of ['cars', 'upgrades', 'ladder', 'profile']) { await p.evaluate(t => __garage.open(t), tab); await p.waitForTimeout(80); (await leftovers(p)).forEach(w => words.add(w)); }
    await p.evaluate(() => __garage.close(false));
    const vs = await race(p, 'vs'); (await leftovers(p)).forEach(w => words.add(w)); const ta = await race(p, 'ta'); (await leftovers(p)).forEach(w => words.add(w));
    const miss = await p.evaluate(() => [...__i18n.missing]);
    say(`${tag} ${L}: no untranslated keys on picker, garage, battle, time attack`, miss.length === 0, JSON.stringify(miss.slice(0, 8)));
    say(`${tag} ${L}: no stray English words`, words.size === 0, [...words].slice(0, 12).join(' '));
    console.log(`  ${L} battle: ${vs.done.replace(/\n+/g, ' / ').slice(0, 160)}\n  ${L} time attack: ${ta.done.replace(/\n+/g, ' / ').slice(0, 160)}\n  ${L} hud: ${ta.hud}`);
  }
  await p.keyboard.press('KeyW'); await p.waitForTimeout(150);
  say(`${tag}: W cycles back to English`, await p.evaluate(() => __w.lang === 'en' && document.getElementById('bT').textContent === 'Time attack'));
  say(`${tag}: no page errors`, S.errs() === 0, S.errs() + ' errors'); await S.close();
}
console.log(ok ? 'LANG CHECKS PASS' : 'LANG CHECKS FAIL'); process.exit(ok ? 0 : 1);
