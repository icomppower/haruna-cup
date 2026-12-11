// node tools/eventtest.mjs — two desktop players and one 390 px phone on the built page, against the live Supabase project.
// Numeric asserts only. Test rows use nicknames starting "t-"; delete them from the dashboard afterwards.
import { serve, GPU_ARGS } from './lib.mjs'; import { chromium } from 'playwright';
const URL0 = process.argv[2] || null, srv = URL0 ? null : await serve(), url = URL0 || srv.url, BR = [];
const res = [], ok = (name, pass, note = '') => { res.push(pass); console.log(`${pass ? 'PASS' : 'FAIL'} ${name} ${note}`); };
const wait = ms => new Promise(r => setTimeout(r, ms));
// one browser per player: pages that share a browser starve each other of frames
async function page(w, h, touch) { const b = await chromium.launch({ headless: true, args: GPU_ARGS }); BR.push(b); const ctx = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, ...(touch ? { hasTouch: true, isMobile: true } : {}) }), p = await ctx.newPage(); p.errs = [];
  p.on('console', m => { if (m.type() === 'error') p.errs.push(m.text().slice(0, 300)); }); p.on('pageerror', e => p.errs.push(e.message)); await p.goto(url); await p.waitForFunction(() => window.__ready && window.__event, null, { timeout: 90000 }); return p; }
const st = p => p.evaluate(() => { const E = window.__event, S = E.S, D = E.dbg.drive, R = D.race, c = D.car, hit = id => { const el = document.getElementById(id), r = el.getBoundingClientRect(); if (!r.width) return false; const t = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return t === el || el.contains(t); };
  return { phase: S.phase, attract: S.attract, s: c.s, kmh: Math.hypot(c.vx, c.vy) * 3.6, race: R ? R.phase : null, t: c.t, hits: c.wallHits, resets: D.evResets || 0, saved: S.saved, here: S.here, board: S.board.map(r => r.nickname), shown: E.remotes().length, tags: [...document.querySelectorAll('.evName')].filter(e => e.style.display !== 'none').map(e => e.textContent), rows: [...document.querySelectorAll('.evRow')].map(e => e.dataset.f + '=' + e.querySelector('b').textContent), nickHit: hit('evNick'), goHit: hit('evGo'), tag: (document.querySelector('.evTag') || {}).textContent, zones: getComputedStyle(document.getElementById('evL')).display, title: document.title, view: E.dbg.state.view, guide: !!(window.__w.hud && window.__w.hud.guide && window.__w.hud.guide.on), overflow: document.documentElement.scrollWidth > innerWidth, best: !!S.best, uid: S.uid }; });
const tag = Date.now().toString(36).slice(-4), A = await page(1280, 720), B = await page(1280, 720), P = await page(390, 844, true);
let a = await st(A); const a0 = a.s; await wait(2500); a = await st(A);
ok('landing: attract mode is driving', a.phase === 'landing' && a.s !== a0 && a.kmh > 10, `${a.attract} ${a.kmh.toFixed(0)} km/h`);
ok('landing: tagline, title, nickname box and Race button reachable', /race the room down a real mountain pass/.test(a.tag) && a.title === 'Haruna Cup' && a.nickHit && a.goHit);
let ph = await st(P); ok('phone 390: nickname box and Race reachable, no sideways scroll', ph.nickHit && ph.goHit && !ph.overflow);
ok('landing: board and Supabase rows visible before sign-in', a.rows.some(r => r.startsWith('Database')) && a.rows.some(r => r.startsWith('Realtime')), a.rows.join(' '));
for (const [p, n] of [[A, 't-a' + tag], [B, 't-b' + tag]]) { await p.fill('#evNick', n); await p.click('#evGo'); }
await wait(7000); a = await st(A);
ok('race: started, auto throttle moves the car with no key held', a.phase === 'race' && a.race === 'run' && a.kmh > 20, `${a.kmh.toFixed(0)} km/h, guide ${a.guide}`);
ok('race: signed in anonymously', !!a.uid);
await A.evaluate(() => { window.__event.S.testDrive = true; }); await B.evaluate(() => { window.__event.S.testDrive = true; });
await P.fill('#evNick', 't-p' + tag); await P.tap('#evGo'); await wait(5000); ph = await st(P); ok('phone 390: thumb zones shown while racing', ph.phase === 'race' && ph.zones === 'flex');
let seen = 0, tags = [], here = [0, 0], stuckMax = 0, minKmh = 999;
for (let i = 0; i < 150; i++) { await wait(1000); a = await st(A); const bb = await st(B); seen = Math.max(seen, a.shown, bb.shown); if (a.tags.length) tags = a.tags; here = [Math.max(here[0], a.here), Math.max(here[1], bb.here)]; if (a.phase === 'race' && a.t > 6) minKmh = Math.min(minKmh, a.kmh); if (a.phase === 'result' && bb.phase === 'result') break; }
const bb = await st(B);
ok('race: both players finished the sprint', a.phase === 'result' && bb.phase === 'result', `A ${a.t.toFixed(1)} s, fence ${a.hits}, resets ${a.resets}, slowest ${minKmh.toFixed(0)} km/h`);
await wait(4000); a = await st(A); const b2 = await st(B);
ok('database: both runs saved', a.saved === 'saved' && b2.saved === 'saved', `${a.saved} / ${b2.saved}`);
ok('realtime: each browser shows the other player on the board', a.board.includes('t-b' + tag) && b2.board.includes('t-a' + tag));
ok('presence: same "here now" count in both, at least 2', here[0] >= 2 && here[0] === here[1], here.join(' / '));
ok('broadcast: other cars drawn with a name tag', seen >= 1 && tags.length >= 1, `cars ${seen}, tags ${tags.join(',')}`);
ok('panel: one row per live feature', ['Auth', 'Database', 'Realtime', 'Presence'].every(f => a.rows.some(r => r.startsWith(f))), a.rows.join(' · '));
await A.keyboard.press('Enter'); await wait(1500); a = await st(A); ok('result: Enter starts again', a.phase === 'race');
ok('0 page errors at desktop size', A.errs.length + B.errs.length === 0, [...A.errs, ...B.errs].slice(0, 3).join(' | '));
ok('0 page errors at 390 px', P.errs.length === 0, P.errs.slice(0, 3).join(' | '));
console.log(res.every(Boolean) ? 'EVENT TEST PASS' : 'EVENT TEST FAIL'); for (const x of BR) await x.close(); if (srv) srv.close(); process.exit(res.every(Boolean) ? 0 : 1);
