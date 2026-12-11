// Part 5 checks without a display: payouts, first upgrade within 3 runs (real races), upgrades move bot lap times the
// right way (logged), rating tracks lap time, ladder gets harder, quick-battle matching, no rubber-banding, profile
// round trip, course lock. node tools/careertest.mjs [--quick]
import { TRACK_DIR, COURSE_OPT } from './argv.mjs';
import fs from 'node:fs'; import path from 'node:path';
const mem = new Map(); globalThis.localStorage = { getItem: k => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: k => mem.delete(k) };
const { loadTrack } = await import('../src/track.js'); const { createDrive } = await import('../src/drive.js'); const K = await import('../src/career.js');
const { newCar, stepCar, packInput, DT, TUNE } = await import('../src/sim.js'); const { buildLine, newBot, botInput, BOT } = await import('../src/bot.js'); const { carOf, CARS } = await import('../src/cars.js');
const A = TRACK_DIR, QUICK = process.argv.includes('--quick');
const tr = await loadTrack(async (n, t) => { const b = fs.readFileSync(path.join(A, n)); return t === 'json' ? JSON.parse(b) : b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); }, COURSE_OPT);
const D = createDrive(tr, null, { headless: true }); let ok = true; const say = (n, p, d) => { ok = ok && p; console.log(`${p ? 'PASS' : 'FAIL'}  ${n}  ${d}`); };
const CO = { sprint: [5500, 6950], full: [60, tr.length - 120] };
const lap = (id, parts, course, pace) => { const C = carOf(id), { T, B } = K.withParts({ ...TUNE, ...C.tune }, { ...BOT, ...C.bot }, parts), line = buildLine(tr, T, B), [s0, s1] = CO[course], c = newCar(tr, s0, -1.6), b = newBot(); b.pace = pace;
  while (c.s < s1 && !c.crashed && c.t < 900) stepCar(c, packInput(botInput(c, tr, line, b, DT, T, B)), tr, T); return c.crashed ? null : c.t; };
const inc = (id, parts, course, pace) => { const C = carOf(id), { T, B } = K.withParts({ ...TUNE, ...C.tune }, { ...BOT, ...C.bot }, parts), line = buildLine(tr, T, B), [s0, s1] = CO[course], c = newCar(tr, s0, -1.6), b = newBot(); b.pace = pace;
  while (c.s < s1 && !c.crashed && c.t < 900) stepCar(c, packInput(botInput(c, tr, line, b, DT, T, B)), tr, T); return { t: c.crashed ? null : c.t, bad: c.crashed || c.gutN.damage > 0 || c.wallHits > 0 }; };

// 1. payout table
{ const P = 1000, pay = (r, c = 'sprint') => K.payout({ kind: 'vs', course: c, ...r }, { purse: P }).credits;
  const t = { win: pay({ win: true, time: 60, wall_hits: 1 }), winClean: pay({ win: true, time: 60, wall_hits: 0 }), close: pay({ win: false, time: 61.5, rival_time: 60, wall_hits: 2 }), clear: pay({ win: false, time: 63, rival_time: 60, wall_hits: 2 }), crash: pay({ win: false, crash: true, time: 30, wall_hits: 0 }),
    pb: K.payout({ kind: 'ta', course: 'full', newBest: true, wall_hits: 3 }, {}).credits, pbClean: K.payout({ kind: 'ta', course: 'full', newBest: true, wall_hits: 0 }, {}).credits, noPb: K.payout({ kind: 'ta', course: 'full', newBest: false, wall_hits: 0 }, {}).credits, watch: K.payout({ kind: 'vs', watch: true, win: true }, { purse: P }).credits };
  say('payouts: win 100%, close loss 50%, clear loss 25%, crash 25%, +20% clean, PB bonus, nothing when watching', t.win === 1000 && t.winClean === 1200 && t.close === 500 && t.clear === 250 && t.crash === 250 && t.pb === 900 && t.pbClean === 1080 && t.noPb === 0 && t.watch === 0, JSON.stringify(t)); }

// 2. first upgrade within 3 runs: three real sprint battles against ladder rival 1 with a slow "player" (the bot at low pace)
{ const r = K.rivalFor(K.newProfile(), 'sprint', 0), cheapest = Math.min(...K.UPGRADES.filter(u => u.tier === 0).map(u => u.price)), runs = [];
  for (const pp of [0.8, 0.84, 0.9]) { D.course = 0; D.level = 3; D.parts = {}; D.startRace('vs', { auto: true, rival: { carId: r.car, parts: r.parts, pace: r.pace, name: r.name, i: 0, course: 'sprint', purse: r.purse } }); D.bot.pace = pp;
    let n = 0; while ((D.race.finish == null && !D.car.crashed) && n++ < 120 * 400) D.advance(1); const res = D.race.result; runs.push({ pace: pp, win: res.win, gap_s: res.rival_time != null ? +(res.time - res.rival_time).toFixed(1) : null, walls: res.wall_hits, credits: K.payout(res, { purse: r.purse }).credits }); }
  const sum = runs.reduce((a, x) => a + x.credits, 0), worst = 3 * Math.round(r.purse * 0.25);
  say('first upgrade affordable within 3 runs', sum >= cheapest && worst >= cheapest, `cheapest ${cheapest} CR; 3 real runs vs ${r.name}: ${JSON.stringify(runs)} = ${sum} CR; worst case 3 clear losses = ${worst} CR`); }

// 3. every upgrade makes the bot faster (both courses, every car, pace 0.96), rating follows lap time
{ const rows = [], bad = []; const P = QUICK ? [0.96] : [0.98, 0.94];
  let incS = 0, incU = 0, runsU = 0, runsS = 0;
  for (const C of CARS) for (const course of ['sprint', 'full']) for (const pc of P) { const base = inc(C.id, {}, course, pc); runsS++; if (base.bad) incS++;
    for (const u of K.UPGRADES) { const p = { [u.slot]: u.lvl || 1 }, r = inc(C.id, p, course, pc), d = (r.t - base.t) / base.t * 100; runsU++; if (r.bad) incU++;
      rows.push(`${C.id} ${course} ${pc} ${u.id} ${base.t?.toFixed(2)}${base.bad ? '!' : ''} -> ${r.t?.toFixed(2)}${r.bad ? '!' : ''} (${d.toFixed(2)}%)`); if (!base.bad && !r.bad && d > 0.3) bad.push(rows.at(-1)); } }
  fs.mkdirSync('shots/career', { recursive: true }); fs.writeFileSync('shots/career/upgrade_laps.txt', rows.join('\n') + '\n');
  const clean = rows.filter(r => !r.includes('!')).length;
  say('upgrades make the bot faster (logged to shots/career/upgrade_laps.txt)', bad.length <= clean * 0.02 && incU / runsU <= Math.max(0.05, 2 * incS / runsS), `${clean - bad.length}/${clean} clean pairs faster or within 0.3%; worst: ${bad.slice(0, 3).join(' | ') || 'none'}; incidents (wall or gutter damage) stock ${incS}/${runsS}, upgraded ${incU}/${runsU}`);
  // rating vs lap time over the package ladder of every car (sprint, pace 0.96): higher rating, lower time
  const pts = []; for (const C of CARS) for (let k = 0; k <= 9; k += QUICK ? 3 : 1) { const t = lap(C.id, K.pkg(k), 'sprint', 0.96); if (t) pts.push([K.rating(C.id, K.pkg(k)), t]); }
  const rk = a => { const s = a.map((v, i) => [v, i]).sort((x, y) => x[0] - y[0]), r = Array(a.length); s.forEach(([, i], j) => r[i] = j); return r; }, ra = rk(pts.map(p => p[0])), rb = rk(pts.map(p => p[1])), n = pts.length;
  const rho = 1 - 6 * ra.reduce((a, x, i) => a + (x - rb[i]) ** 2, 0) / (n * (n * n - 1));
  say('performance rating tracks bot lap time', rho < -0.9, `Spearman rank correlation rating vs sprint time ${rho.toFixed(3)} over ${n} car/package pairs`); }

// 4. ladder: each rung is harder than the one before (rival's own solo time at its pace), boss last
for (const course of ['sprint', 'full']) { const P = K.newProfile(), ts = [0, 1, 2, 3, 4].map(i => { const r = K.rivalFor(P, course, i); return +(lap(r.car, r.parts, course, r.pace) ?? 9999).toFixed(2); });
  say(`ladder ${course}: every rival faster than the last, boss fastest`, ts.every((t, i) => !i || t < ts[i - 1]) && K.LADDER[course][4].boss, `rival solo times ${ts.join(' > ')} s; rematch of rival 1 ${(lap(K.LADDER[course][0].car, K.rivalFor({ ...P, ladder: { ...P.ladder, [course]: [1, 0, 0, 0, 0] } }, course, 0).parts, course, K.rivalFor({ ...P, ladder: { ...P.ladder, [course]: [1, 0, 0, 0, 0] } }, course, 0).pace) ?? 0).toFixed(2)} s`); }

// 5. quick-battle matching: the rival's package lands near the player's rating
{ const cases = [['fr-hatch', {}, 'rotary-fr'], ['fr-hatch', K.pkg(4), 'awd-gt'], ['awd-gt', K.pkg(9), 'turbo-fr'], ['turbo-fr', K.pkg(6), 'fr-hatch']].map(([me, p, rv]) => { const tgt = K.rating(me, p), k = K.matchPkg(rv, tgt); const m = K.matchRival(rv, tgt); return { me, mine: tgt, rival: rv, theirs: K.rating(rv, K.pkg(k)), pace: m.pace }; });
  say('quick battle: rival matched to your rating', cases.every(c => Math.abs(c.mine - c.theirs) <= 25 || c.pace > 0.93), JSON.stringify(cases)); }

// 6. no rubber-banding: the rival's pace never moves with the gap
{ D.course = 0; D.level = 3; D.startRace('vs', { auto: true, rival: { carId: 'fr-hatch', parts: {}, pace: 0.9, name: 'x', i: 0, course: 'sprint', purse: 1 } }); D.bot.pace = 0.8; const seen = new Set(), gaps = []; let n = 0;
  while (D.race.finish == null && !D.car.crashed && n++ < 120 * 120) { D.advance(1); if (n % 120 === 0) { seen.add(D.rival.bot.pace); gaps.push(D.car.s - D.rival.car.s); } }
  say('no rubber-banding: rival pace fixed whatever the gap', seen.size === 1 && [...seen][0] === 0.9, `paces seen ${[...seen].join(',')}; gap ranged ${Math.min(...gaps).toFixed(0)}..${Math.max(...gaps).toFixed(0)} m`); }

// 7. parts reach the sim; the high-rev swap revs to 11,000
{ D.carId = 'fr-hatch'; D.parts = { engine: 3, brakes: 1 }; D.start('drive'); const T = D.T; D.parts = {}; D.start('drive');
  say('equipped parts reach the car physics', T.redline === 11000 && T.brakeDecel > D.T.brakeDecel * 1.1 && Math.max(...T.torque.map(p => p[0])) > 11000, `swap redline ${T.redline}, brakes ${T.brakeDecel.toFixed(2)} vs ${D.T.brakeDecel.toFixed(2)} m/s²`); }

// 8. profile: versioned, export/import round trip, rejects junk, clamps hand edits
{ const P = K.newProfile(); P.credits = 1234; P.odo = 25300; K.buy({ ...P, credits: 99999 }, 'awd-gt', K.UPG.tires); K.carState(P, 'awd-gt').own = { tires: 1, engine: 2 }; K.carState(P, 'awd-gt').eq = { engine: 1 }; P.ladder.sprint = [1, 2, 0, 0, 0]; P.pb.sprint = 66.4;
  const back = K.importProfile(K.exportProfile(P)), canon = o => JSON.stringify(o, (k, v) => v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort()) : v), same = canon(back) === canon(P);
  const errs = [() => K.importProfile('{"app":"other","v":1}'), () => K.importProfile('{"app":"touge-track","v":99}'), () => K.importProfile('nonsense')].map(f => { try { f(); return 'accepted'; } catch (e) { return 'rejected'; } });
  const hacked = K.importProfile(JSON.stringify({ ...P, credits: -50, cars: { 'awd-gt': { own: { engine: 9, tires: 1 }, eq: { engine: 9, lsd: 1 }, paint: 'nope' } } }));
  const S = { get: k => mem.get(k), set: (k, v) => mem.set(k, v) }; K.saveProfile(S, P); const reload = K.loadProfile(S);
  say('profile: export/import round trip, reload, rejects foreign/future files, clamps edits', same && canon(reload) === canon(P) && errs.every(e => e === 'rejected') && hacked.credits === 0 && hacked.cars['awd-gt'].own.engine === 3 && !hacked.cars['awd-gt'].eq.lsd && hacked.cars['awd-gt'].paint === 'factory', `round trip ${same}, foreign/future/junk ${errs.join('/')}, hacked -> ${JSON.stringify(hacked.cars['awd-gt'])} credits ${hacked.credits}`); }

// 9. course lock, tiers, buy rules
{ const P = K.newProfile(), lock0 = K.courseOpen(P, 'full'); P.ladder.sprint = [1, 1, 1, 1, 1]; const lock1 = K.courseOpen(P, 'full');
  const Q = K.newProfile(); Q.credits = 100000; const r = [K.buy(Q, 'fr-hatch', K.UPG.engine2), K.buy(Q, 'fr-hatch', K.UPG.coil)]; Q.odo = 8000; r.push(K.buy(Q, 'fr-hatch', K.UPG.coil)); r.push(K.buy(Q, 'fr-hatch', K.UPG.engine1)); Q.odo = 20000; r.push(K.buy(Q, 'fr-hatch', K.UPG.engine2));
  say('full course opens with the sprint ladder; tiers and stage order gate the parts', !lock0 && lock1 && r[0] && r[1] && r[2] === null && r[3] === null && r[4] === null && K.carState(Q, 'fr-hatch').eq.engine === 2, `full open ${lock0} -> ${lock1}; buys ${JSON.stringify(r)}`); }
console.log(ok ? 'CAREER CHECKS PASS' : 'CAREER CHECKS FAIL'); process.exit(ok ? 0 : 1);
