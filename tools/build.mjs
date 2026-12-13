// node tools/build.mjs (always minified, no comments: bundled library doc comments must not reach dist)  -> dist/{index.html, app.js, favicon.svg, og.jpg, assets/*, tracks/<enabled>/*}
// Haruna Cup ships one car and the courses enabled in src/courses.js. The Supabase project URL and publishable key are read at build time
// from .env.local (or the environment); nothing else is read from it.
import { build } from 'esbuild'; import fs from 'node:fs'; import { COURSES } from '../src/courses.js';
const env = { ...process.env };
if (fs.existsSync('.env.local')) for (const l of fs.readFileSync('.env.local', 'utf8').split('\n')) { const m = l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/); if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, ''); }
const SB_URL = env.SUPABASE_URL || '', SB_KEY = env.SUPABASE_PUBLISHABLE_KEY || '';
if (!SB_URL || !SB_KEY) console.warn('build: SUPABASE_URL / SUPABASE_PUBLISHABLE_KEY not set: the game builds without the live features');
fs.mkdirSync('dist/assets', { recursive: true });
await build({ entryPoints: ['src/app.js'], bundle: true, format: 'esm', outfile: 'dist/app.js', minify: true, legalComments: 'none', logLevel: 'warning', define: { __SB_URL__: JSON.stringify(SB_URL), __SB_KEY__: JSON.stringify(SB_KEY) } });
fs.copyFileSync('index.html', 'dist/index.html');
for (const f of ['favicon.svg', 'og.jpg']) if (fs.existsSync('public/' + f)) fs.copyFileSync('public/' + f, 'dist/' + f);
const SHIP = { tracks: [...new Set(COURSES.map(c => c.track))], car: 'fr-hatch' };
for (const t of SHIP.tracks) if (!fs.existsSync(`tracks/${t}/track.json`)) { console.error(`build: tracks/${t}/ is missing (src/courses.js enables it)`); process.exit(1); }
fs.rmSync('dist/assets', { recursive: true, force: true }); fs.mkdirSync('dist/assets/cars', { recursive: true });
for (const f of fs.readdirSync('assets/cars')) if (f.startsWith(SHIP.car + '.')) fs.copyFileSync('assets/cars/' + f, 'dist/assets/cars/' + f);
fs.rmSync('dist/tracks', { recursive: true, force: true }); for (const t of SHIP.tracks) fs.cpSync('tracks/' + t, 'dist/tracks/' + t, { recursive: true });
fs.writeFileSync('dist/tracks/index.json', JSON.stringify(JSON.parse(fs.readFileSync('tracks/index.json', 'utf8')).filter(c => SHIP.tracks.includes(c.id))));
console.log('built', fs.statSync('dist/app.js').size, 'bytes js');
