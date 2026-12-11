// Car roster: generic names, credits per CC BY (author, license, link, what was modified), and per-car physics.
import { t } from './i18n.js';
// tune overrides TUNE (sim.js); bot overrides BOT (bot.js) for the speed profile the AI drives to.
// torque: [rpm, Nm] points, linear in between (before the arcade powerScale). frontDrive: share of drive torque on the front axle.
export const CARS = [
  { id: 'fr-hatch', name: 'FR hatchback', drive: 'FR', author: 'Raain86', url: 'https://sketchfab.com/models/552435085b5a4e20a0e89150c3c0f292', mods: 'badges removed, wheels split',
    blurb: 'light, revs to 7,700, rotates on a lift', tune: {}, bot: {} },
  { id: 'rotary-fr', name: 'Rotary FR coupe', drive: 'FR', author: 'Lexyc16', url: 'https://sketchfab.com/models/8ac0df459f514950ab83ac37109a06ab', mods: 'badges removed, wheels split',
    blurb: '50:50 balance, smooth turbo rotary, long slides',
    tune: { mass: 1230, inertia: 1760, wheelbase: 2.43, cgToFront: 1.215, cgHeight: 0.46, halfWidth: 0.85, carLength: 4.29, carWidth: 1.7,
      torque: [[1000, 120], [2000, 172], [3000, 228], [3500, 245], [5000, 240], [6000, 226], [7000, 200], [7500, 170]], redline: 7300, upshiftRpm: 7000, downshiftRpm: 4100,
      gears: [3.48, 2.02, 1.39, 1.0, 0.72], finalDrive: 4.3, wheelRadius: 0.32, driftRearGrip: 0.85, brakeFrontBias: 0.68 },
    bot: { paceK: 0.98 } },
  { id: 'turbo-fr', name: 'FR turbo coupe', drive: 'FR', author: 'Lexyc16', url: 'https://sketchfab.com/models/f2a917a924734a89a020e7f970e55e7c', mods: 'badges removed, wheels split',
    blurb: 'turbo lag below 3,500, then a big midrange shove',
    tune: { mass: 1240, inertia: 1820, wheelbase: 2.525, cgToFront: 1.16, cgHeight: 0.47, halfWidth: 0.86, carLength: 4.52, carWidth: 1.73,
      torque: [[1000, 105], [2000, 140], [3000, 200], [3500, 245], [4000, 268], [4800, 275], [6000, 262], [7000, 228], [7700, 200]], redline: 7500, upshiftRpm: 7200, downshiftRpm: 4500,
      gears: [3.32, 1.9, 1.31, 1.0, 0.76], finalDrive: 4.3, wheelRadius: 0.33, driftRearGrip: 0.85, brakeFrontBias: 0.72 },
    bot: { paceK: 0.98 } },
  { id: 'awd-gt', name: 'AWD GT coupe', drive: '4WD', author: 'David_Holiday', url: 'https://sketchfab.com/models/d739b0650f6b49e7a3b80d46106ed749', mods: 'badges removed, wheels split',
    blurb: 'twin-turbo six, rear-biased 4WD: heavy, pulls hard out of hairpins',
    tune: { mass: 1430, inertia: 2250, wheelbase: 2.615, cgToFront: 1.09, cgHeight: 0.48, halfWidth: 0.87, carLength: 4.55, carWidth: 1.76, frontDrive: 0.3,
      torque: [[1000, 135], [2000, 195], [3000, 285], [4400, 353], [6000, 335], [7000, 300], [8000, 255]], redline: 8000, upshiftRpm: 7600, downshiftRpm: 4600,
      gears: [3.21, 1.93, 1.3, 1.0, 0.75], finalDrive: 4.11, wheelRadius: 0.33, driftRearGrip: 0.88, entryKick: 0.6, brakeDecel: 10.8, brakeFrontBias: 0.74 },
    bot: { paceK: 0.98 } },
];
export const CAR = Object.fromEntries(CARS.map(c => [c.id, c]));
export const DEFAULT_CAR = 'fr-hatch';
export const carOf = id => CAR[id] || CAR[DEFAULT_CAR];
export const creditHTML = c => `${t('Car model by {a}', { a: c.author })}, <a href="${c.url}" target="_blank" rel="noopener">CC BY 4.0</a>, ${t('modified: {x}', { x: t(c.mods) })}`;
// peak power in PS from the torque curve (before the game's arcade scale), for the select screen
export const peakPS = T => { let best = 0; const pts = T.torque; if (!pts) { for (let r = 1000; r <= T.redline; r += 100) { const x = r / 1000; best = Math.max(best, (62 + 34 * x - 3.05 * x * x - 0.02 * x * x * x) * r / 7023); } return Math.round(best); } for (const [r, n] of pts) if (r <= T.redline) best = Math.max(best, n * r / 7023); return Math.round(best); };
