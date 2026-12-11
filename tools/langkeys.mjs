// Every string the UI can show, for the translation table (src/strings.js): literal t('...') keys in src/ (first
// argument, both arms of a ternary) plus the data the UI translates with t()/tx() (cars, upgrades, tiers, paints,
// rivals, courses, levels...). node tools/langkeys.mjs [--missing zh,ja] -> prints keys (or the ones without a translation)
import fs from 'node:fs'; import path from 'node:path';
const R = path.resolve(import.meta.dirname, '..');
const NOT_UI = new Set(['loop']);   // literals inside a t() condition, not shown
export function literalKeys() {
  const out = new Set();
  for (const f of fs.readdirSync(path.join(R, 'src')).filter(f => f.endsWith('.js') && !['strings.js', 'i18n.js'].includes(f))) {
    const s = fs.readFileSync(path.join(R, 'src', f), 'utf8'); let i = 0;
    while ((i = s.indexOf('t(', i)) >= 0) { const pre = s[i - 1]; i += 2; if (pre && /[\w$.]/.test(pre)) continue;
      let d = 0, j = i, q = null, arg = ''; for (; j < s.length; j++) { const c = s[j];
        if (q) { arg += c; if (c === '\\') { arg += s[++j]; continue; } if (c === q) q = null; continue; }
        if (c === "'" || c === '"' || c === '`') { q = c; arg += c; continue; }
        if (c === '(' || c === '[' || c === '{') d++; else if (c === ')' || c === ']' || c === '}') { if (d === 0) break; d--; } else if (c === ',' && d === 0) break; arg += c; }
      for (const m of arg.matchAll(/'((?:[^'\\]|\\.)*)'/g)) if (m[1] && !/^\{\w+\}$/.test(m[1]) && !NOT_UI.has(m[1])) out.add(m[1].replace(/\\'/g, "'")); }
  }
  return out;
}
export async function dataKeys() {
  const out = new Set(), add = x => { if (x != null && x !== '') out.add(String(x)); };
  const K = await import('../src/career.js'), C = await import('../src/cars.js'), L = await import('../src/locale.js'), A = fs.readFileSync(path.join(R, 'src/app.js'), 'utf8');
  for (const c of C.CARS) { add(c.name); add(c.blurb); add(c.mods); }
  for (const u of K.UPGRADES) { add(u.name); add(u.desc); }
  K.TIERS.forEach(x => add(x.name)); K.PAINTS.forEach(x => add(x.name)); L.REGIONS.forEach(r => add(r.name));
  for (const c of Object.keys(K.LADDER)) K.LADDER[c].forEach(r => add(r.name));
  for (const m of A.matchAll(/const POOL\b/g)) void m;
  const pool = fs.readFileSync(path.join(R, 'src/career.js'), 'utf8').match(/const POOL = (\{[\s\S]*?\});/); if (pool) for (const m of pool[1].matchAll(/'([^']+)'/g)) if (!/^(jp|us-mtn|us-city)$/.test(m[1])) add(m[1]);
  for (const m of (A.match(/const DIRN = \{([^}]*)\}/) || ['', ''])[1].matchAll(/: '([^']+)'/g)) add(m[1]);
  for (const m of (A.match(/const BAR = \{([^}]*)\}/) || ['', ''])[1].matchAll(/: '([^']+)'/g)) add(m[1]);
  add((A.match(/const KEYS_HELP = '([^']+)'/) || [])[1]);
  for (const m of (A.match(/const FOG = \[([^\]]*)\]/) || ['', ''])[1].matchAll(/name: '([^']+)'/g)) add(m[1]);
  for (const m of A.matchAll(/\{ name: '(dusk|night)'/g)) add(m[1]);
  ['drive', 'bot', 'replay', 'pose', 'run', 'free'].forEach(add);                                  // state.view on the status line
  for (const m of (A.match(/TABS = \[([^\]]*)\]/) || ['', ''])[1].matchAll(/'([^']+)'/g)) add(m[1].toUpperCase());
  for (const m of (A.match(/const STAT = \[([\s\S]*?)\];/) || ['', ''])[1].matchAll(/\['([A-Z ]+)'/g)) add(m[1]);
  for (const m of (A.match(/const hint = t\(\{([^}]*)\}/) || ['', ''])[1].matchAll(/: '([^']+)'/g)) add(m[1]);
  for (const m of fs.readFileSync(path.join(R, 'src/drive.js'), 'utf8').matchAll(/LEVELS = \[([^\]]*)\]/g)) for (const n of m[1].matchAll(/name: '([^']+)'/g)) add(n[1]);
  for (const m of fs.readFileSync(path.join(R, 'src/drive.js'), 'utf8').matchAll(/note = '([^']+)'/g)) add(m[1]);
  ['thick', 'GHOST', 'RIVAL', 'L', 'R', 'sprint', 'full', 'battle', 'time attack', 'crash', 'no prize', 'win', 'close loss', 'clear loss', 'personal best', 'owned', 'not owned', 'classic', 'modern',
   'not a touge-track profile', 'Profile exported as touge-profile.json.', 'Profile reset.', 'Profile imported: {c} CR, {k} km.', 'Import failed: {e}', 'Full {n} km', '{n} laps', 'Option {x}',
   'needs {x}', 'need {n} more credits', '{x} tier ({n} km)', 'beat the {x} boss', 'no wall hits +{n}', 'profile version {a} is not supported by this build ({b})',
   'practice: the bot level was set by hand (J), so the ladder does not count it', '{a} beaten · next: {b}', '{a} beaten', 'rematch won (+{n}%)', '{cU} LADDER CLEARED', '{c} unlocked', 'paint unlocked: {p}'].forEach(add);
  for (const d of fs.readdirSync(path.join(R, 'tracks'))) { const f = path.join(R, 'tracks', d, 'meta.json'); if (!fs.existsSync(f)) continue; const m = JSON.parse(fs.readFileSync(f, 'utf8'));
    add(m.name); add(m.variant); add(m.option ? m.option.replace(/^Option [A-C] · /, '') : null); (m.races || []).forEach(r => { if (!/^Full [\d.]+ km$|^\d+ laps$/.test(r.name)) add(r.name); }); (m.variants || []).forEach(add); }
  return out;
}
if (import.meta.filename === process.argv[1]) {
  const all = new Set([...literalKeys(), ...await dataKeys()]), mi = process.argv.includes('--missing') ? process.argv[process.argv.indexOf('--missing') + 1].split(',') : null;
  const { S } = await import('../src/strings.js');
  const list = [...all].filter(k => !mi || mi.some(l => !S[k] || S[k][l] == null));
  for (const k of list) console.log(JSON.stringify(k)); console.error(`${list.length} of ${all.size} keys${mi ? ' missing ' + mi : ''}`);
}
