// Registry: tracks/*/meta.json -> tracks/index.json (the course picker's list; ordered by region, then ORDER).
// node tools/courses.mjs
import fs from 'node:fs'; import path from 'node:path';
const ROOT = path.resolve(import.meta.dirname, '..'), T = path.join(ROOT, 'tracks');
export const ORDER = ['haruna', 'iroha-down', 'iroha-up', 'akagi', 'usui', 'myogi', 'hakone', 'dealsgap', 'hamilton', 'crest', 'crest-a', 'crest-b', 'crest-c', 'vegas', 'vegas-twist', 'miami-sb', 'miami-cw'];
// 64-point outline, normalised to [0,1] (x east, y south), for the picker's map preview
function mapOf(id) { const b = fs.readFileSync(path.join(T, id, 'track.f32')), f = new Float32Array(b.buffer, b.byteOffset, b.byteLength / 4), n = f.length / 12, P = [];
  for (let k = 0; k < 64; k++) { const i = Math.round(k / 63 * (n - 1)) * 12; P.push([f[i], f[i + 2]]); }
  const xs = P.map(p => p[0]), zs = P.map(p => p[1]), x0 = Math.min(...xs), z0 = Math.min(...zs), sc = Math.max(Math.max(...xs) - x0, Math.max(...zs) - z0) || 1;
  return P.map(([x, z]) => [+((x - x0) / sc).toFixed(3), +((z - z0) / sc).toFixed(3)]); }
const list = fs.readdirSync(T).filter(d => fs.existsSync(path.join(T, d, 'meta.json')) && fs.existsSync(path.join(T, d, 'track.f32'))).map(d => JSON.parse(fs.readFileSync(path.join(T, d, 'meta.json'), 'utf8')))
  .filter(c => ORDER.includes(c.id)).sort((a, b) => ORDER.indexOf(a.id) - ORDER.indexOf(b.id))
  .map(({ id, name, variant, option, region, locale, type, directions, variants, lighting, laps, length, hairpins, bends, races }) => ({ id, name, variant, option, region, locale, type, directions, variants, lighting, laps, length, hairpins, bends, races, map: mapOf(id) }));
fs.writeFileSync(path.join(T, 'index.json'), JSON.stringify(list, null, 1));
console.log('tracks/index.json:', list.map(c => c.id).join(', '));
