// Sliding-window scan of a routed road: bends and hairpins per window (to pick a course segment).
// node tools/windows.mjs <id> <len_m> [count]
import fs from 'node:fs';
const [id, len, cnt = 3] = process.argv.slice(2), L = JSON.parse(fs.readFileSync(`data/courses/${id}.line.json`)), step = 2, n = L.xy.length, W = +len;
const score = (a, b) => { const bs = L.bends.filter(x => x.apex >= a && x.apex <= b), hp = L.hairpins.filter(x => x.s >= a && x.s <= b).length; return { bends: bs.length, hp, sc: bs.length + 2 * hp }; };
const all = []; for (let a = 0; a + W <= (n - 1) * step; a += 100) all.push({ a, b: a + W, ...score(a, a + W) });
all.sort((x, y) => y.sc - x.sc); const pick = [];
for (const w of all) { if (pick.every(p => w.b <= p.a || w.a >= p.b)) pick.push(w); if (pick.length >= +cnt) break; }
for (const p of pick) console.log(id, `${p.a}-${p.b} m`, `bends ${p.bends} hairpins ${p.hp}`, `z ${L.z[p.a / step].toFixed(0)} -> ${L.z[Math.min(n - 1, p.b / step)].toFixed(0)}`);
// worst smoothing gaps
const g = L.z.map((z, i) => [Math.abs(z - L.zRaw[i]), i * step]).sort((a, b) => b[0] - a[0]).filter((v, i, arr) => arr.slice(0, i).every(w => Math.abs(w[1] - v[1]) > 300)).slice(0, 3);
console.log('  worst dz', JSON.stringify(g.map(v => [+v[0].toFixed(1), v[1]])), 'bridges', JSON.stringify(L.bridges), 'tunnels', JSON.stringify(L.tunnels));
