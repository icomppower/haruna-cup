// Part 6 page checks: environment audio by place and time of day, fog option (key, button, persistence), phone layout.
// node tools/envshots.mjs [outdir]
import fs from 'node:fs'; import path from 'node:path'; import { open } from './lib.mjs';
const out = process.argv[2] || 'shots/env'; fs.mkdirSync(out, { recursive: true });
let ok = true; const say = (n, p, d) => { ok = ok && p; console.log(`${p ? 'PASS' : 'FAIL'}  ${n}  ${d}`); };
const S = await open('', { w: 1280, h: 720, extra: ['--autoplay-policy=no-user-gesture-required'] }), p = S.p, sleep = ms => p.waitForTimeout(ms);
await p.waitForFunction(() => window.__w && window.__w.drive && window.__w.car, null, { timeout: 120000 }); await sleep(400);
await p.keyboard.press('ArrowLeft'); await sleep(300);
const at = async (s, night) => {
  await p.evaluate(([s, night]) => { const w = __w, d = w.drive; if ((w.state.mode === 1) !== night) dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyN' })); d.start('drive', s); }, [s, night]);
  await sleep(3200); return p.evaluate(() => __w.drive.audioState());
};
const A = {};
for (const [k, s, n] of [['summit', 300, false], ['cut', 4200, false], ['forest', 6600, false], ['forestNight', 6600, true], ['town', 8500, true]]) { A[k] = await at(s, n); console.log(k, JSON.stringify(A[k])); }
say('audio running after a key press', A.summit && A.summit.ctx === 'running', A.summit && A.summit.ctx);
say('summit wind on near the top, gone low down', A.summit.wind > 0.03 && A.forest.wind < 0.005, `summit ${A.summit.wind}, forest ${A.forest.wind}`);
say('engine echo in the rock cut only (30-70 ms slap: a face 5-12 m away)', A.cut.echo > 0.3 && A.forest.echo < 0.05 && A.summit.echo < 0.05 && A.cut.echoMs > 30 && A.cut.echoMs < 70, `cut ${A.cut.echo} @ ${A.cut.echoMs} ms, forest ${A.forest.echo}, summit ${A.summit.echo}`);
say('forest reverb under the trees, less in town', A.forest.reverb > 0.25 && A.town.reverb < 0.6 * A.forest.reverb, `forest ${A.forest.reverb}, town ${A.town.reverb}`);
say('insects at night only', A.forest.insects === 0 && A.forestNight.insects > 0.008, `dusk ${A.forest.insects}, night ${A.forestNight.insects}`);
// fog: Shift+N cycles, button label follows, the choice survives a reload
const fog = () => p.evaluate(() => ({ f: __w.state.fog, label: document.getElementById('bF').textContent, d: +localStorage.getItem('touge.fog') }));
const f0 = await fog(); await p.keyboard.press('Shift+KeyN'); await sleep(150); const f1 = await fog(); await p.click('#bF'); await sleep(150); const f2 = await fog();
await p.screenshot({ path: path.join(out, 'fog_thick.png') });
await p.reload(); await p.waitForFunction(() => window.__w && window.__w.drive && window.__w.car, null, { timeout: 120000 }); await sleep(300); const f3 = await fog();
say('fog: off -> light (Shift+N) -> thick (button), kept after reload', f0.f === 0 && f1.f === 1 && f1.label === 'Fog: light' && f2.f === 2 && f2.label === 'Fog: thick' && f3.f === 2, JSON.stringify([f0, f1, f2, f3]));
await p.evaluate(() => __w.setFog(0)); const errs = S.errs(); say('no page errors (desktop)', errs === 0, `${errs}`); await S.close();
// phone: the bar still scrolls inside the screen and the page does not overflow sideways
const P = await open('', { w: 390, h: 844, touch: true }); await P.p.waitForFunction(() => window.__w && window.__w.drive && window.__w.car, null, { timeout: 120000 }); await P.p.waitForTimeout(400);
const ph = await P.p.evaluate(() => { const b = document.getElementById('bar'), f = document.getElementById('bF'); f.scrollIntoView({ inline: 'center' }); const r = f.getBoundingClientRect(); return { docOver: document.documentElement.scrollWidth - innerWidth, barRight: Math.round(b.getBoundingClientRect().right), vw: innerWidth, fogBtn: [Math.round(r.left), Math.round(r.right), Math.round(r.height)] }; });
await P.p.screenshot({ path: path.join(out, 'phone.png') });
say('phone 390 px: no sideways overflow, Fog button reachable and touch-sized', ph.docOver <= 0 && ph.barRight <= ph.vw && ph.fogBtn[0] >= 0 && ph.fogBtn[1] <= ph.vw && ph.fogBtn[2] >= 32, JSON.stringify(ph));
const e2 = P.errs(); say('no page errors (phone)', e2 === 0, `${e2}`); await P.close();
console.log(ok ? 'ENV PAGE CHECKS PASS' : 'ENV PAGE CHECKS FAIL'); process.exit(ok ? 0 : 1);
