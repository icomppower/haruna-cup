// UI language: English, Traditional Chinese, Japanese. Keys are the English text itself, so English output never changes.
//   t('Time attack'), t('{n} laps', { n: 3 })   fixed UI strings with {var} slots
//   tx(s)                                        data names and composed English strings (career.js reasons, payout lines,
//                                                saved profile log lines, course race names): exact key first, then patterns
//   tv([key, vars])                              a stored message; string vars go through tx, a var named xU is upper-cased
// Choice: ?lang=en|zh|ja (also saved), else localStorage 'touge.lang', else the browser language. Pure module (browser + Node).
import { S } from './strings.js';
export const LANGS = [{ id: 'en', name: 'English', html: 'en' }, { id: 'zh', name: '繁體中文', html: 'zh-Hant' }, { id: 'ja', name: '日本語', html: 'ja' }];
const KEY = 'touge.lang', ok = x => LANGS.some(l => l.id === x);
const lsGet = () => { try { return localStorage.getItem(KEY); } catch (e) { return null; } };
const lsSet = v => { try { localStorage.setItem(KEY, v); } catch (e) { /* private mode */ } };
const fromBrowser = () => { const n = typeof navigator !== 'undefined' ? (navigator.languages || [navigator.language || '']) : [];
  for (const x of n) { const l = String(x).toLowerCase(); if (l.startsWith('zh')) return 'zh'; if (l.startsWith('ja')) return 'ja'; if (l.startsWith('en')) return 'en'; } return 'en'; };
let cur = 'en';
{ const q = typeof location !== 'undefined' && location.search ? new URLSearchParams(location.search).get('lang') : null;
  if (ok(q)) { cur = q; lsSet(q); } else { const s = lsGet(); cur = ok(s) ? s : fromBrowser(); } }
const subs = [];
export const missing = new Set();   // keys asked for in zh/ja with no translation (checked by tools/langtest.mjs)
export const lang = () => cur;
export const langInfo = () => LANGS.find(l => l.id === cur);
export const onLang = f => { subs.push(f); };
export function setLang(id) { if (!ok(id) || id === cur) return; cur = id; lsSet(id); for (const f of subs) f(cur); }
export const nextLang = () => LANGS[(LANGS.findIndex(l => l.id === cur) + 1) % LANGS.length].id;
const fill = (s, v) => v ? s.replace(/\{(\w+)\}/g, (m, k) => v[k] != null ? v[k] : m) : s;
export function t(key, v) {
  if (cur === 'en' || !key) return key ? fill(key, v) : '';
  const e = S[key]; if (!e || e[cur] == null) { missing.add(key); return fill(key, v); }
  return fill(e[cur], v);
}
// composed English strings -> translated; each pattern rebuilds the string from translated parts
const num = s => s;
const PAT = [
  [/^Full ([\d.]+) km$/, m => t('Full {n} km', { n: m[1] })],
  [/^(\d+) laps$/, m => t('{n} laps', { n: m[1] })],
  [/^Option ([A-C]) · (.+)$/, m => t('Option {x}', { x: m[1] }) + ' · ' + tx(m[2])],
  [/^needs (.+)$/, m => t('needs {x}', { x: tx(m[1]) })],
  [/^need (\d+) more credits$/, m => t('need {n} more credits', { n: num(m[1]) })],
  [/^(\w+) tier \((\d+) km\)$/, m => t('{x} tier ({n} km)', { x: tx(m[1]), n: m[2] })],
  [/^beat the (\w+) boss$/, m => t('beat the {x} boss', { x: tx(m[1]) })],
  [/^(win|close loss|clear loss|personal best) (\d+)$/, m => tx(m[1]) + ' ' + m[2]],
  [/^no wall hits \+(\d+)$/, m => t('no wall hits +{n}', { n: m[1] })],
  [/^profile version (\S+) is not supported by this build \((\S+)\)$/, m => t('profile version {a} is not supported by this build ({b})', { a: m[1], b: m[2] })],
  // saved profile log: "2026-11-29 Late Brake sprint: win +800"
  [/^(\d{4}-\d\d-\d\d) (.+) (\S+): (.+) \+(\d+)$/, m => `${m[1]} ${tx(m[2])} ${quiet(m[3]) ?? m[3]}: ${tx(m[4])} +${m[5]}`],   // course ids other than sprint/full stay as ids
];
const quiet = s => { if (S[s] && S[s][cur] != null) return S[s][cur]; for (const [re, f] of PAT) { const m = re.exec(s); if (m) return f(m); } return null; };
export function tx(s) {
  if (s == null || cur === 'en') return s; s = String(s);
  const r = quiet(s); if (r != null) return r; missing.add(s); return s;
}
// stored message: [key, vars]. Vars that are known names are translated; others (numbers, ids) pass through.
export function tv(m) {
  if (typeof m === 'string') return tx(m);
  const [k, v = {}] = m, o = {};
  for (const [a, b] of Object.entries(v)) { let x = typeof b === 'string' && cur !== 'en' ? (quiet(b) ?? b) : b; if (a.endsWith('U') && typeof x === 'string') x = x.toUpperCase(); o[a] = x; }
  return t(k, o);
}
