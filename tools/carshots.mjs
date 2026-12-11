// Car select in the real page: lazy model loading (network), pick by real clicks with a hit-test, rival chip, choice saved across a reload,
// credits follow the cars on screen, phone 390 px layout. node tools/carshots.mjs <outdir>
import fs from 'node:fs'; import path from 'node:path'; import { open } from './lib.mjs';
const out = process.argv[2] || 'shots/cars'; fs.mkdirSync(out, { recursive: true });
let ok = true; const say = (n, p, d) => { ok = ok && p; console.log(`${p ? 'PASS' : 'FAIL'}  ${n}  ${d}`); };
async function run(w, h, tag) {
  const S = await open('', { w, h }), p = S.p, req = []; p.on('request', r => { const m = r.url().match(/assets\/cars\/([\w-]+)\.(bin|json)/); if (m) req.push(m[1] + '.' + m[2]); });
  await p.waitForFunction(() => window.__w && window.__w.drive && window.__garage, null, { timeout: 120000 }); await p.waitForTimeout(800);
  const shot = n => p.screenshot({ path: path.join(out, `${tag}_${n}.png`) });
  const sleep = ms => p.waitForTimeout(ms), hitClick = async (sel) => { const r = await p.evaluate(sel => { const e = document.querySelector(sel); if (!e) return null; e.scrollIntoView({ block: 'center' }); const b = e.getBoundingClientRect(), x = b.left + b.width / 2, y = b.top + b.height / 2, top = document.elementFromPoint(x, y); return { x, y, hit: !!top && (top === e || e.contains(top)), inView: b.left >= 0 && b.right <= innerWidth + 0.5 && b.top >= 0 && b.bottom <= innerHeight + 0.5 }; }, sel); if (r && r.hit) await p.mouse.click(r.x, r.y); return r; };
  say(`${tag}: only the default car's model is fetched at start`, req.length === 2 && req.every(x => x.startsWith('fr-hatch.')), req.join(', '));
  const bar = await hitClick('#bCar'); await sleep(300); let G = await p.evaluate(() => window.__w.garage);
  say(`${tag}: Car button opens the car select (real click, hit-test)`, bar && bar.hit && G.open && G.cards.length === 4, `hit ${bar && bar.hit}, cards ${G.cards.map(c => c.name + ' ' + c.ps + ' PS ' + c.kg + ' kg ' + c.drive).join(' | ')}`);
  const fit = await p.evaluate(() => { const g = document.querySelector('#garage .gw'); return { sw: g.scrollWidth, cw: g.clientWidth, right: g.getBoundingClientRect().right }; });
  say(`${tag}: panel fits the screen width`, fit.sw <= fit.cw + 1 && fit.right <= w + 0.5, JSON.stringify(fit));
  await shot('select');
  const c1 = await hitClick('#garage [data-car="awd-gt"]'); await p.waitForFunction(() => window.__w.drive.carId === 'awd-gt', null, { timeout: 15000 }).catch(() => {}); G = await p.evaluate(() => window.__w.garage);
  say(`${tag}: picking the AWD GT coupe loads only that model and selects it`, c1.hit && G.car === 'awd-gt' && req.filter(x => x.startsWith('awd-gt.')).length === 2 && !req.some(x => /rotary|turbo/.test(x)), `hit ${c1.hit}, car ${G.car}, fetched ${req.join(', ')}`);
  const c2 = await hitClick('#garage [data-rival="rotary-fr"]'); await sleep(200); G = await p.evaluate(() => window.__w.garage);
  say(`${tag}: rival chip sets the rival's car`, c2.hit && G.rival === 'rotary-fr', `hit ${c2.hit}, rival ${G.rival}`);
  await shot('select_picked');
  const go = await hitClick('#garage [data-go]'); await sleep(400);
  say(`${tag}: DRIVE closes the select and starts driving the new car`, go.hit && await p.evaluate(() => !window.__w.garage.open && window.__w.state.view === 'drive' && window.__w.drive.carId === 'awd-gt'), `hit ${go.hit}`);
  await p.evaluate(() => dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyV' }))); await p.waitForFunction(() => { const d = window.__w.drive; return d.race && d.race.phase === 'run' && d.car.t > 3 && window.__w.models.get('rotary-fr') && !(window.__w.models.get('rotary-fr') instanceof Promise); }, null, { timeout: 30000 }).catch(() => {});
  const cr = await p.evaluate(() => document.getElementById('attr').textContent), info = await p.evaluate(() => ({ rival: window.__w.drive.rival.carId, board: window.__w.board && window.__w.board.rows }));
  say(`${tag}: battle uses the rival's own car; credits list both cars`, info.rival === 'rotary-fr' && /David_Holiday, CC BY 4\.0, modified: badges removed, wheels split/.test(cr) && /Lexyc16, CC BY 4\.0, modified/.test(cr) && !/Raain86/.test(cr), cr.replace(/\s+/g, ' ').slice(-190));
  await shot('battle');
  await p.reload(); await p.waitForFunction(() => window.__w && window.__w.drive, null, { timeout: 120000 });
  const after = await p.evaluate(() => ({ car: window.__w.drive.carId, rival: window.__w.drive.rivalId }));
  say(`${tag}: choice survives a reload`, after.car === 'awd-gt' && after.rival === 'rotary-fr', JSON.stringify(after));
  console.log(tag, 'page errors', S.errs()); ok = ok && S.errs() === 0; await S.close();
}
await run(1280, 720, 'desk'); await run(390, 844, 'phone');
console.log(ok ? 'CAR PAGE CHECKS PASS' : 'CAR PAGE CHECKS FAIL'); process.exit(ok ? 0 : 1);
