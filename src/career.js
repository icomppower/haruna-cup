import { COURSE_REGION } from './locale.js';
// Career: upgrades, performance rating, payouts, rival ladder and the saved profile. Pure module (browser + Node).
// Upgrades change the car's physics (TUNE) and the speed profile the bot plans with (BOT), so a rival with the same
// parts really is faster: no hidden bonus, and race pace never depends on the gap (no rubber-banding).
import { TUNE, torqueAt } from './sim.js';
import { BOT } from './bot.js';
import { carOf, CARS } from './cars.js';

const clamp = (x, a, b) => x < a ? a : x > b ? b : x;
// the engine as [rpm, Nm] points (cars without a curve get one sampled from the default formula), so stages can scale it
const curveOf = T => T.torque ? T.torque.map(p => p.slice()) : Array.from({ length: Math.ceil((T.redline + 1000) / 500) - 1 }, (_, i) => { const r = 1000 + i * 500; return [r, +torqueAt(r, { ...T, torque: null, redline: 1e9 }).toFixed(1)]; });

// slot: one item per slot (engine has levels 1..3). tier: mileage tier needed. needs: an item that must be owned first.
export const UPGRADES = [
  { id: 'brakes', slot: 'brakes', name: 'Big brake kit', price: 550, tier: 0, desc: 'four-pot calipers, bigger discs: brake later' },
  { id: 'tires', slot: 'tires', name: 'Sport tyres', price: 700, tier: 0, desc: 'stickier compound: more grip everywhere' },
  { id: 'engine1', slot: 'engine', lvl: 1, name: 'Engine stage 1', price: 900, tier: 0, desc: 'intake, exhaust, ECU map: +7% torque' },
  { id: 'coil', slot: 'coil', name: 'Coilovers', price: 1500, tier: 1, desc: 'lower, stiffer: less roll, sharper turn-in' },
  { id: 'lsd', slot: 'lsd', name: 'Limited-slip diff', price: 1600, tier: 1, desc: 'both rear wheels drive: better exits, steadier slides' },
  { id: 'weight', slot: 'weight', name: 'Weight reduction', price: 2400, tier: 2, desc: 'stripped interior, light panels: -7% mass' },
  { id: 'engine2', slot: 'engine', lvl: 2, name: 'Engine stage 2', price: 3000, tier: 2, needs: 'engine1', desc: 'cams, ported head: +15% torque, +400 rpm' },
  { id: 'gearbox', slot: 'gearbox', name: 'Close-ratio gearbox', price: 3200, tier: 3, desc: 'gears closer together: stays in the power band' },
  { id: 'swap', slot: 'engine', lvl: 3, name: 'High-rev engine swap', price: 8000, tier: 4, needs: 'engine2', desc: 'race engine that revs to 11,000 rpm' },
];
export const UPG = Object.fromEntries(UPGRADES.map(u => [u.id, u]));
export const SLOTS = ['engine', 'tires', 'brakes', 'coil', 'lsd', 'weight', 'gearbox'];

// parts: { engine: 0..3, tires: 0|1, brakes, coil, lsd, weight, gearbox } -> { T, B } with the changes applied
export function withParts(T0, B0, parts = {}) {
  const T = { ...T0 }, B = { ...B0 }, p = parts;
  const eng = p.engine | 0;
  if (eng >= 1) {
    const r0 = T0.redline, k = eng === 1 ? 1.07 : eng === 2 ? 1.15 : 1.12, f = eng === 3 ? 11000 / r0 : 1;
    T.torque = curveOf(T0).map(([r, n]) => [Math.round(r * f), +(n * k).toFixed(1)]);
    if (eng === 2) { T.redline = r0 + 400; T.upshiftRpm = T0.upshiftRpm + 400; }
    if (eng === 3) { T.redline = 11000; T.upshiftRpm = Math.round(T0.upshiftRpm * f); T.downshiftRpm = Math.round(T0.downshiftRpm * f); T.finalDrive = +(T0.finalDrive * f).toFixed(3); T.idleRpm = 1200; }
    B.accel = B.accel * (eng === 1 ? 1.03 : eng === 2 ? 1.07 : 1.12);
  }
  if (p.tires) { T.muFront *= 1.06; T.muRear *= 1.06; B.aLat *= 1.05; B.hairpinMin *= 1.02; }
  if (p.brakes) { T.brakeDecel *= 1.12; B.brake *= 1.1; }
  if (p.coil) { T.cgHeight *= 0.93; T.yawDamp *= 1.1; T.steerRate *= 1.1; T.muFront *= 1.02; T.muRear *= 1.02; B.aLat *= 1.02; }
  if (p.lsd) { T.muRear *= 1.025; T.driftSpeedKeep = Math.min(0.85, T.driftSpeedKeep * 1.04); B.accel *= 1.06; B.hairpinMin *= 1.025; }
  if (p.weight) { T.mass *= 0.93; T.inertia *= 0.93; B.brake *= 1.03; B.accel *= 1.04; }
  if (p.gearbox) { const g = T.gears, n = g.length, top = g[n - 1] * 1.08; T.gears = g.map((x, i) => i === 0 ? x : +(g[0] * Math.pow(top / g[0], i / (n - 1))).toFixed(3)); B.accel *= 1.05; }
  return { T, B };
}
export const partsList = p => SLOTS.filter(s => p && p[s]).map(s => s === 'engine' ? ['', 'engine1', 'engine2', 'swap'][p.engine] : s);

// ---------- performance rating ----------
// Measured with tools/upgtest.mjs: bot lap time vs the stock FR hatchback (%, + = slower) and the mean gain of each
// upgrade over 4 cars x 6 paces x both courses. Rating = 500 + 40 per 1% of lap time, so 10 points ~ 0.25% (0.17 s on the sprint).
export const CAR_PCT = { 'fr-hatch': 0, 'rotary-fr': 0.76, 'turbo-fr': 0.52, 'awd-gt': -0.25 };
export const GAIN_PCT = { brakes: 0.46, tires: 1.43, engine1: 0.45, engine2: 1.04, swap: 1.88, coil: 0.54, lsd: 0.53, weight: 0.72, gearbox: 0.45 };
export function rating(carId, parts = {}) {
  const ids = partsList(parts), n = ids.length, g = ids.reduce((a, id) => a + GAIN_PCT[id], 0) * (1 - 0.01 * Math.max(0, n - 1));   // gains overlap a little when stacked
  return Math.round(500 + 40 * (g - (CAR_PCT[carId] ?? 0)));
}
// bot packages: the k cheapest-first parts, used to build rivals and to match a quick-battle rival to the player
export const PKG_ORDER = ['brakes', 'tires', 'engine1', 'coil', 'lsd', 'engine2', 'weight', 'gearbox', 'swap'];
export const pkg = k => { const p = {}; for (const id of PKG_ORDER.slice(0, k)) { const u = UPG[id]; p[u.slot] = u.lvl || 1; } return p; };
// quick battle: the package nearest your rating; if the rival's car tops out (or overshoots), the gap is made up in pace before
// the start (1% lap time ~ 1.56% pace, measured), then pace stays fixed for the whole race
export const matchRival = (carId, target, base = 0.93) => { const k = matchPkg(carId, target), d = target - rating(carId, pkg(k)); return { parts: pkg(k), pace: +clamp(base * (1 + d / 40 * 0.0156), 0.86, 0.98).toFixed(3), pr: rating(carId, pkg(k)) }; };
export const matchPkg = (carId, target) => { let best = 0, bd = 1e9; for (let k = 0; k <= PKG_ORDER.length; k++) { const d = Math.abs(rating(carId, pkg(k)) - target); if (d < bd) { bd = d; best = k; } } return best; };

// ---------- mileage tiers ----------
export const TIERS = [{ km: 0, name: 'Rookie' }, { km: 8, name: 'Club' }, { km: 20, name: 'Regular' }, { km: 40, name: 'Expert' }, { km: 70, name: 'Master' }];
export const tierOf = m => { let t = 0; TIERS.forEach((x, i) => { if (m / 1000 >= x.km) t = i; }); return t; };

// ---------- paint (cosmetic): unlocked at mileage tiers and ladder bosses ----------
export const PAINTS = [
  { id: 'factory', name: 'Factory', rgb: null, at: 'start' },
  { id: 'blue', name: 'Midnight blue', rgb: [0.08, 0.16, 0.42], tier: 1 },
  { id: 'gunmetal', name: 'Gunmetal', rgb: [0.2, 0.22, 0.24], tier: 2 },
  { id: 'yellow', name: 'Signal yellow', rgb: [0.95, 0.72, 0.06], boss: 'sprint' },
  { id: 'orange', name: 'Sunset orange', rgb: [0.95, 0.32, 0.06], tier: 3 },
  { id: 'green', name: 'Forest green', rgb: [0.06, 0.26, 0.12], tier: 4 },
  { id: 'gold', name: 'Champagne', rgb: [0.78, 0.66, 0.42], boss: 'full' },
];
export const paintOpen = (P, x) => x.at === 'start' || (x.tier != null && tierOf(P.odo) >= x.tier) || (x.boss != null && (P.ladder[x.boss] || [])[4] > 0);
export const paintHow = x => x.tier != null ? `${TIERS[x.tier].name} tier (${TIERS[x.tier].km} km)` : x.boss ? `beat the ${x.boss} boss` : '';

// ---------- rival ladder: 5 per course, boss last; clearing a course's ladder opens the next course ----------
// skill = the bot's pace (share of its own speed profile). purse = credits for a win.
export const LADDER = {
  sprint: [
    { name: 'Late Brake', car: 'fr-hatch', pkg: 0, skill: 0.87, purse: 800 },
    { name: 'Switchback', car: 'rotary-fr', pkg: 1, skill: 0.89, purse: 950 },
    { name: 'Cold Tyres', car: 'turbo-fr', pkg: 2, skill: 0.91, purse: 1100 },
    { name: 'Night Shift', car: 'awd-gt', pkg: 3, skill: 0.93, purse: 1300 },
    { name: 'Five Hairpins', car: 'rotary-fr', pkg: 5, skill: 0.96, purse: 2000, boss: true },
  ],
  full: [
    { name: 'Lakeside', car: 'turbo-fr', pkg: 3, skill: 0.92, purse: 2400 },
    { name: 'Long Haul', car: 'awd-gt', pkg: 4, skill: 0.93, purse: 2800 },
    { name: 'Wet Line', car: 'turbo-fr', pkg: 6, skill: 0.94, purse: 3200 },
    { name: 'Gutter Runner', car: 'rotary-fr', pkg: 7, skill: 0.95, purse: 3700 },
    { name: 'The Descent', car: 'awd-gt', pkg: 9, skill: 0.98, purse: 6000, boss: true },
  ],
};
export const COURSE_ORDER = ['sprint', 'full'];
export const REMATCH = { bonus: 0.5, pkg: 1, skill: 0.01 };   // a beaten rival comes back one package and 1% pace stronger, and pays 50% more
export const rivalFor = (P, course, i) => { const r = LADDER[course][i], beat = (P.ladder[course] || [])[i] > 0, k = Math.min(PKG_ORDER.length, r.pkg + (beat ? REMATCH.pkg : 0));
  return { ...r, course, i, rematch: beat, parts: pkg(k), pace: Math.min(0.98, r.skill + (beat ? REMATCH.skill : 0)), pr: rating(r.car, pkg(k)), purse: Math.round(r.purse * (beat ? 1 + REMATCH.bonus : 1)) }; };
export const nextRung = (P, course) => { const L = P.ladder[course] || []; for (let i = 0; i < 5; i++) if (!(L[i] > 0)) return i; return 5; };
// Haruna: the sprint ladder opens the full course. Other courses register their races when loaded (registerCourse)
// and open by region: Japan once the Haruna sprint ladder is cleared, US mountain once any other Japan ladder is
// cleared, City once any US mountain ladder is cleared. Keys look like 'akagi@rev/full' (course id first).
const REG = {}, idOf = key => key.split(/[@+/]/)[0];
const cleared = (P, pred) => Object.keys(P.ladder).some(k => pred(k) && nextRung(P, k) >= 5);
export const courseOpen = (P, course) => {
  const k = COURSE_ORDER.indexOf(course); if (course === 'sprint' || course === 'full') return k <= 0 || nextRung(P, COURSE_ORDER[k - 1]) >= 5;
  const reg = COURSE_REGION[idOf(course)] || 'jp';
  if (reg === 'jp') return nextRung(P, 'sprint') >= 5;
  if (reg === 'us-mtn') return cleared(P, x => x !== 'sprint' && x !== 'full' && COURSE_REGION[idOf(x)] === 'jp');
  return cleared(P, x => COURSE_REGION[idOf(x)] === 'us-mtn');
};
const POOL = { jp: ['Cedar Line', 'Fog Lamp', 'Toll Gate', 'Snow Chains', 'Rain Guard', 'Night Bus', 'Kei Truck', 'Paper Map', 'Hot Spring', 'Rest Stop', 'Mirror Post', 'Hand Brake'],
  'us-mtn': ['Double Yellow', 'Switchback Sam', 'Gravel Shoulder', 'Overlook', 'Ranger Station', 'Pine Needle', 'Turnout', 'Canyon Echo', 'Mile Marker', 'Rockfall'],
  'us-city': ['Neon', 'Night Shift', 'Valet', 'Crosswalk', 'Red Light', 'Causeway', 'Last Call', 'Palm Row', 'Ocean Breeze', 'Tail Lights'] };
const TEMPLATE = LADDER.full;
export function registerCourse(key, info) {   // info: { region, length (m of the race) }
  if (LADDER[key]) return; REG[key] = info; COURSE_ORDER.push(key);
  const f = Math.max(0.35, info.length / 8500), pool = POOL[info.region] || POOL.jp; let h = 0; for (const ch of key) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  LADDER[key] = TEMPLATE.map((r, i) => ({ ...r, name: pool[(h + i * 3) % pool.length], purse: Math.round(r.purse * f / 50) * 50 }));
  LADDER[key][4].name = pool[(h + 13) % pool.length] === LADDER[key][0].name ? pool[(h + 14) % pool.length] : pool[(h + 13) % pool.length];
  QUICK_PURSE[key] = Math.round(1300 * f / 50) * 50; PB_BONUS[key] = Math.round(900 * f / 50) * 50; CLOSE_S[key] = Math.max(2, Math.round(5 * f));
}
export const ensureCourse = (P, key) => { if (!P.ladder[key]) P.ladder[key] = [0, 0, 0, 0, 0]; if (!(key in P.pb)) P.pb[key] = null; };

// ---------- payouts ----------
export const QUICK_PURSE = { sprint: 400, full: 1300 }, PB_BONUS = { sprint: 300, full: 900 }, CLOSE_S = { sprint: 2, full: 5 };
export const LEVEL_K = { Easy: 0.6, Normal: 1, Hard: 1.4, Auto: 1 };
// res: the race result from drive.js. ctx: { purse, course, ladder: rival or null, practice, test }
export function payout(res, ctx) {
  const out = { credits: 0, lines: [], kind: null };
  if (!res || res.watch || ctx.test || ctx.auto) return out;
  const clean = !res.crash && (res.wall_hits | 0) === 0;
  if (res.kind === 'vs') {
    const close = !res.win && !res.crash && res.rival_time != null && res.time - res.rival_time <= CLOSE_S[res.course];
    const k = res.win ? 1 : close ? 0.5 : 0.25; out.kind = res.win ? 'win' : close ? 'close loss' : 'clear loss';
    const base = Math.round(ctx.purse * k); out.lines.push(`${out.kind} ${base}`); out.credits = base;
  } else if (res.kind === 'ta') {
    if (res.newBest && !res.restarted) { out.kind = 'personal best'; out.credits = PB_BONUS[res.course]; out.lines.push(`personal best ${out.credits}`); }
  }
  if (out.credits && clean) { const b = Math.round(out.credits * 0.2); out.credits += b; out.lines.push(`no wall hits +${b}`); }
  return out;
}

// ---------- profile: versioned, saved in localStorage, export/import as JSON ----------
export const PROFILE_V = 1, PROFILE_KEY = 'touge.profile';
export const newProfile = () => ({ app: 'touge-track', v: PROFILE_V, credits: 0, odo: 0, races: 0, earned: 0, cars: {}, ladder: { sprint: [0, 0, 0, 0, 0], full: [0, 0, 0, 0, 0] }, pb: { sprint: null, full: null }, log: [] });
const num = (x, d = 0) => Number.isFinite(+x) ? +x : d;
// any older or hand-edited profile comes back as a valid current one (unknown fields dropped, numbers clamped)
export function migrate(src) {
  if (!src || typeof src !== 'object' || src.app !== 'touge-track') throw new Error('not a touge-track profile');
  if (!(src.v >= 1) || src.v > PROFILE_V) throw new Error('profile version ' + src.v + ' is not supported by this build (' + PROFILE_V + ')');
  const P = newProfile();
  P.credits = Math.max(0, Math.round(num(src.credits))); P.odo = Math.max(0, num(src.odo)); P.races = Math.max(0, num(src.races) | 0); P.earned = Math.max(0, num(src.earned));
  for (const C of CARS) { const s = src.cars && src.cars[C.id]; if (!s) continue; const own = {}, eq = {};
    for (const sl of SLOTS) { const mx = sl === 'engine' ? 3 : 1, o = clamp(num(s.own && s.own[sl]) | 0, 0, mx); if (o) own[sl] = o; const e = clamp(num(s.eq && s.eq[sl]) | 0, 0, o); if (e) eq[sl] = e; }
    P.cars[C.id] = { own, eq, paint: PAINTS.some(x => x.id === s.paint) ? s.paint : 'factory' }; }
  const KEYRE = /^[a-z0-9-]{1,32}(@rev)?(\+[a-z]{1,12})?\/[a-z]{1,12}$/, keys = new Set([...COURSE_ORDER, ...Object.keys(src.ladder || {}).filter(k => KEYRE.test(k)), ...Object.keys(src.pb || {}).filter(k => KEYRE.test(k))]);
  for (const c of keys) { const L = src.ladder && src.ladder[c]; if (Array.isArray(L)) P.ladder[c] = [0, 1, 2, 3, 4].map(i => Math.max(0, num(L[i]) | 0)); const b = src.pb && src.pb[c]; P.pb[c] = b > 0 ? +b : null; }
  if (Array.isArray(src.log)) P.log = src.log.slice(-12).map(x => String(x).slice(0, 120));
  return P;
}
export const loadProfile = (S) => { try { const raw = S.get(PROFILE_KEY); return raw ? migrate(JSON.parse(raw)) : newProfile(); } catch (e) { return newProfile(); } };
export const saveProfile = (S, P) => S.set(PROFILE_KEY, JSON.stringify(P));
export const exportProfile = P => JSON.stringify({ ...P, exported: new Date().toISOString() }, null, 1);
export const importProfile = text => migrate(JSON.parse(text));
export const carState = (P, id) => P.cars[id] || (P.cars[id] = { own: {}, eq: {}, paint: 'factory' });

// buy / equip: returns null on success or the reason it is not possible
export function canBuy(P, carId, u) {
  const own = carState(P, carId).own;
  if ((own[u.slot] | 0) >= (u.lvl || 1)) return 'owned';
  if (u.lvl && (own.engine | 0) < u.lvl - 1) return 'needs ' + UPG[u.needs].name;
  if (tierOf(P.odo) < u.tier) return `${TIERS[u.tier].name} tier (${TIERS[u.tier].km} km)`;
  if (P.credits < u.price) return 'need ' + (u.price - P.credits) + ' more credits';
  return null;
}
export function buy(P, carId, u) { const why = canBuy(P, carId, u); if (why) return why; const S = carState(P, carId); P.credits -= u.price; S.own[u.slot] = u.lvl || 1; S.eq[u.slot] = u.lvl || 1; return null; }
export function equip(P, carId, u, on) { const S = carState(P, carId), lv = u.lvl || 1; if ((S.own[u.slot] | 0) < lv) return 'not owned'; if (on) S.eq[u.slot] = lv; else if ((S.eq[u.slot] | 0) >= lv) { if (lv > 1) S.eq[u.slot] = lv - 1; else delete S.eq[u.slot]; } return null; }
export const isOn = (P, carId, u) => { const e = carState(P, carId).eq[u.slot] | 0; return u.lvl ? e === u.lvl : e > 0; };
