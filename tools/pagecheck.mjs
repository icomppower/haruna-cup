// node tools/pagecheck.mjs <event course id> [url] — the built page for one course at desktop size and at 390 px.
// Numeric asserts only; reads from the live Supabase project, writes nothing (no nickname is entered).
import { serve, GPU_ARGS } from './lib.mjs'; import { chromium } from 'playwright'; import { COURSES, pickCourse } from '../src/courses.js';
const C = pickCourse(process.argv[2]); if (!C) { console.error(`usage: node tools/pagecheck.mjs <${COURSES.map(c => c.id).join('|')}> [url]`); process.exit(1); }
const srv = process.argv[3] ? null : await serve(), base = process.argv[3] || srv.url, res = [], ok = (name, pass, note = '') => { res.push(pass); console.log(`${pass ? 'PASS' : 'FAIL'} ${name} ${note}`); };
const wait = ms => new Promise(r => setTimeout(r, ms));
for (const [label, w, h, touch] of [['desktop size', 1280, 720, false], ['390 px', 390, 844, true]]) {
  const b = await chromium.launch({ headless: true, args: GPU_ARGS }), ctx = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, ...(touch ? { hasTouch: true, isMobile: true } : {}) }), p = await ctx.newPage(), errs = [], reqs = [];
  p.on('console', m => { if (m.type() === 'error') errs.push(m.text().slice(0, 300)); }); p.on('pageerror', e => errs.push(e.message)); p.on('request', r => { const m = r.url().match(/\/tracks\/([^/]+)\//); if (m) reqs.push(m[1]); });
  const st = () => p.evaluate(() => { const E = window.__event, S = E.S, c = E.dbg.drive.car, hit = el => { const r = el.getBoundingClientRect(); if (!r.width) return false; const t = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return t === el || el.contains(t); };
    return { course: S.course, phase: S.phase, attract: S.attract, s: c.s, kmh: Math.hypot(c.vx, c.vy) * 3.6, nick: hit(document.getElementById('evNick')), go: hit(document.getElementById('evGo')), picks: [...document.querySelectorAll('#evPick a')].map(a => ({ id: a.dataset.c, on: a.classList.contains('on'), hit: hit(a) })), board: (document.querySelector('#evBoard .evH') || {}).textContent || '', overflow: document.documentElement.scrollWidth > innerWidth }; });
  let ready = true; try { await p.goto(base + '?course=' + C.id); await p.waitForFunction(() => window.__ready && window.__event, null, { timeout: 90000 }); } catch (e) { ready = false; errs.push(String(e.message).slice(0, 200)); }
  ok(`${label}: page ready`, ready);
  if (ready) { const a = await st(); await wait(3000); const z = await st(), tracks = [...new Set(reqs)];
    ok(`${label}: this course is the one loaded, and only its files`, z.course === C.id && tracks.length === 1 && tracks[0] === C.track, `course ${z.course}, track folders fetched: ${tracks.join(',')}`);
    ok(`${label}: attract mode is driving`, z.phase === 'landing' && z.s !== a.s && z.kmh > 10, `${z.attract} ${z.kmh.toFixed(0)} km/h`);
    ok(`${label}: nickname box and Race reachable, no sideways scroll`, z.nick && z.go && !z.overflow);
    ok(`${label}: course picker ${COURSES.length > 1 ? 'lists every enabled course, this one marked, all reachable' : 'hidden with one course'}`, COURSES.length > 1 ? z.picks.length === COURSES.length && z.picks.every(x => x.hit && x.on === (x.id === C.id)) : z.picks.length === 0, z.picks.map(x => x.id + (x.on ? '*' : '') + (x.hit ? '' : '(covered)')).join(' '));
    ok(`${label}: board is this course's`, z.board === '' || z.board.toLowerCase().includes(C.label.toLowerCase()), z.board); }
  ok(`0 page errors at ${label}`, errs.length === 0, errs.slice(0, 3).join(' | '));
  await b.close();
}
console.log(res.every(Boolean) ? `PAGE CHECK PASS ${C.id}` : `PAGE CHECK FAIL ${C.id}`); if (srv) srv.close(); process.exit(res.every(Boolean) ? 0 : 1);
