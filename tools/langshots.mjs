// Screenshots of the translated UI: node tools/langshots.mjs <outdir>  -> garage + race HUD in zh and ja, desk and phone
import { open } from './lib.mjs';
const out = process.argv[2] || 'shots/lang';
import fs from 'node:fs'; fs.mkdirSync(out, { recursive: true });
for (const [tag, o] of [['desk', { w: 1280, h: 720 }], ['phone', { w: 390, h: 844, touch: true }]]) for (const L of ['zh', 'ja']) {
  const S = await open(`?course=haruna&lang=${L}`, o), p = S.p; await p.waitForFunction('window.__ready', null, { timeout: 120000 });
  await p.evaluate(() => __garage.open('upgrades')); await p.waitForTimeout(300); await p.screenshot({ path: `${out}/${tag}-${L}-garage.png` });
  await p.evaluate(() => { __garage.close(false); __w.state.view = 'drive'; __w.drive.startRace('vs', { auto: true }); for (let i = 0; i < 40; i++) __w.drive.advance(240); });
  await p.waitForTimeout(600); await p.screenshot({ path: `${out}/${tag}-${L}-race.png` }); await S.close();
}
console.log('shots in', out);
