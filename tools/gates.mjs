// Phase 2 gates that do not need a display: bot descent + replay determinism, in Node and in the browser build.
import { execFileSync } from 'node:child_process'; import { open } from './lib.mjs';
let ok = true; const say = (name, pass, detail) => { ok = ok && pass; console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}  ${detail}`); };
try { const o = execFileSync('node', ['tools/pathcheck.mjs']).toString(); say('path check (phase 1)', true, o.trim().slice(0, 90)); } catch (e) { say('path check (phase 1)', false, String(e.stdout).slice(0, 200)); }
const firstJSON = t => { const l = t.split('\n')[0]; return JSON.parse(l.slice(l.indexOf('{'))); };   // simtest prints '<car id> {json}'
let nodeRes; try { nodeRes = firstJSON(execFileSync('node', ['tools/simtest.mjs']).toString()); } catch (e) { nodeRes = firstJSON(String(e.stdout)); }
say('node: bot finishes the descent', nodeRes.finished && !nodeRes.stuck_at_s.length, `time ${nodeRes.time_s} s, wall touches ${nodeRes.wall_hits}, stuck ${nodeRes.stuck_at_s.length}`);
say('node: hairpins drifted >= 12 of 17', +nodeRes.hairpins_drifted.split('/')[0] >= 12, nodeRes.hairpins_drifted + ' ' + JSON.stringify(nodeRes.hairpin_max_slip_deg));
say('node: replay within 1 cm', nodeRes.replay_dev_m < 0.01, `deviation ${nodeRes.replay_dev_m} m over ${nodeRes.steps} steps`);
const S = await open('?cap&w=640&h=360', { w: 640, h: 360 }); await S.p.waitForFunction('window.__ready', null, { timeout: 90000 });
const r = await S.p.evaluate(() => __botRun());
say('browser: bot finishes the descent', r.finished && r.stuck === 0, `time ${r.time_s} s, wall touches ${r.wall_hits}, stuck ${r.stuck}`);
say('browser: hairpins drifted >= 12 of 17', r.hairpins_drifted >= 12, `${r.hairpins_drifted}/17`);
say('browser: replay within 1 cm', r.replay_dev_m < 0.01, `deviation ${r.replay_dev_m} m`);
say('browser: no page errors', S.errs() === 0, `${S.errs()} errors`);
console.log(`note: node vs browser finish time ${nodeRes.time_s} s vs ${r.time_s} s`);
await S.close(); console.log(ok ? 'ALL GATES PASS' : 'GATES FAIL'); process.exit(ok ? 0 : 1);
