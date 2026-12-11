// Contact sheet for the track expansion: per course a top-down centreline (north up), the elevation profile,
// length, bends and hairpins. node tools/contact.mjs <out.png>
import fs from 'node:fs'; import path from 'node:path'; import { chromium } from 'playwright';
const ROOT = path.resolve(import.meta.dirname, '..'), out = process.argv[2] || 'shots/contact.png';
const C = [
  ['T1', 'iroha-down', 'OSM 第一いろは坂 (Rt 120, one-way). 28 hairpins = the 28 signed curves な–ん.'],
  ['T1', 'iroha-up', 'OSM 第二いろは坂 (Rt 120, one-way), ends before the summit tunnel. 21 geometric hairpins vs 20 signed curves い–ね (pace notes count 20).'],
  ['T2', 'akagi', 'Pref. Rt 4 前橋赤城線. Window 3.0–13.4 km of the ref-4 road: fast lower section, hairpins, crest 1,432 m, ends at Ōnuma.'],
  ['T3', 'usui', 'Old Rt 18 (not the 碓氷バイパス). Window 4.7–16.7 km of the 21.6 km Yokokawa–Karuizawa road; ends at the pass.'],
  ['T4', 'myogi', 'Pref. Rt 196 上小坂四ツ家妙義線, the road round Mt Myogi. 7 km sprint window over the 732 m crest.'],
  ['T5', 'hakone', 'Hakone toll road, Odawara gate → Daikanzan, full length. Fast and wide: no hairpins.'],
  ['T6', 'dealsgap', 'US-129 from the NC-28 junction at Deals Gap to the bridge: 19.2 km (11.9 mi; the quoted figure is 11 mi).'],
  ['T7', 'hamilton', 'CA-130 Mount Hamilton Rd, Grant Ranch → summit.'],
  ['T8', 'crest-a', 'CA-2 option A: 64.3–76.3 km from La Cañada, high country past the two tunnels. Densest bends.'],
  ['T8', 'crest-b', 'CA-2 option B: 15.5–27.5 km, mid canyon.'],
  ['T8', 'crest-c', 'CA-2 option C: 2.1–14.1 km, lower canyon from La Cañada.'],
  ['T9', 'vegas', 'Real Strip race layout from the OSM circuit relation: 6.2 km anticlockwise, private-lot start, Koval, round the LED dome, Sands, down the Strip, Harmon. Generic LED dome landmark. 3 laps.'],
  ['T10', 'miami-sb', 'South Beach loop: Ocean Dr → 15th St → Collins Ave → 5th St.'],
  ['T10', 'miami-cw', 'Ocean Dr → 5th St → MacArthur Cswy → I-395 → Biscayne → Brickell → Rickenbacker Cswy → Key Biscayne. Lidar is bare earth (no bridge decks): decks rebuilt, crests 6/20/3/4/22/7 m.'],
];
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
function panel([t, id, note]) {
  const L = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/courses', id + '.line.json'), 'utf8')), S = L.summary, cfg = L.cfg, xy = L.xy, z = L.z, n = xy.length, step = 2;
  const W = 560, MH = 300, xs = xy.map(p => p[0]), ys = xy.map(p => p[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const sc = Math.min((W - 40) / (x1 - x0 || 1), (MH - 30) / (y1 - y0 || 1)), ox = (W - (x1 - x0) * sc) / 2, oy = (MH - (y1 - y0) * sc) / 2;
  const X = x => ox + (x - x0) * sc, Y = y => oy + (y1 - y) * sc;
  let d = ''; for (let i = 0; i < n; i += 2) d += (i ? 'L' : 'M') + X(xy[i][0]).toFixed(1) + ' ' + Y(xy[i][1]).toFixed(1); if (L.loop) d += 'Z';
  const hp = L.hairpins.map(h => { const p = xy[Math.min(n - 1, Math.round(h.s / step))]; return `<circle cx="${X(p[0]).toFixed(1)}" cy="${Y(p[1]).toFixed(1)}" r="3.2" fill="none" stroke="#FFB347" stroke-width="1.4"/>`; }).join('');
  const br = (L.bridges || []).map(([a, b]) => { let s = ''; for (let i = Math.round(a / step); i <= Math.round(b / step) && i < n; i += 2) s += (s ? 'L' : 'M') + X(xy[i][0]).toFixed(1) + ' ' + Y(xy[i][1]).toFixed(1); return `<path d="${s}" stroke="#6fd6e8" stroke-width="4" fill="none" opacity=".8"/>`; }).join('');
  const bar = [100, 200, 500, 1000, 2000].find(m => m * sc > 60) || 2000;
  const map = `<svg width="${W}" height="${MH}"><rect width="${W}" height="${MH}" fill="#101318"/>${br}<path d="${d}" stroke="#e9e6df" stroke-width="2" fill="none"/>${hp}
    <circle cx="${X(xy[0][0])}" cy="${Y(xy[0][1])}" r="6" fill="#3ddc84"/>${L.loop ? '' : `<circle cx="${X(xy[n - 1][0])}" cy="${Y(xy[n - 1][1])}" r="6" fill="#ff5a5a"/>`}
    <line x1="14" y1="${MH - 14}" x2="${14 + bar * sc}" y2="${MH - 14}" stroke="#aab" stroke-width="2"/><text x="14" y="${MH - 20}" fill="#aab" font-size="11">${bar >= 1000 ? bar / 1000 + ' km' : bar + ' m'}</text><text x="${W - 18}" y="18" fill="#aab" font-size="12">N↑</text></svg>`;
  const PH = 120, zmin = Math.min(...z, ...L.zRaw), zmax = Math.max(...z, ...L.zRaw), zr = Math.max(20, zmax - zmin), Ls = (n - 1) * step;
  const PX = s => 40 + s / Ls * (W - 50), PY = v => 8 + (1 - (v - zmin) / zr) * (PH - 26);
  let pr = '', pw = ''; for (let i = 0; i < n; i += 3) { pr += (i ? 'L' : 'M') + PX(i * step).toFixed(1) + ' ' + PY(L.zRaw[i]).toFixed(1); pw += (i ? 'L' : 'M') + PX(i * step).toFixed(1) + ' ' + PY(z[i]).toFixed(1); }
  const prof = `<svg width="${W}" height="${PH}"><rect width="${W}" height="${PH}" fill="#101318"/><path d="${pr}" stroke="#6d7480" stroke-width="1" fill="none"/><path d="${pw}" stroke="#FFB347" stroke-width="2" fill="none"/>
    <text x="4" y="14" fill="#aab" font-size="11">${Math.round(zmax)} m</text><text x="4" y="${PH - 20}" fill="#aab" font-size="11">${Math.round(zmin)} m</text><text x="${W - 4}" y="${PH - 4}" fill="#aab" font-size="11" text-anchor="end">${(Ls / 1000).toFixed(1)} km</text></svg>`;
  const dirs = (cfg.directions || []).join(' / '), title = `${t} · ${cfg.name}${cfg.variant ? ' · ' + cfg.variant : ''}${cfg.option ? ' · ' + cfg.option.split('·')[0].trim() : ''}`;
  const stats = `<b>${(S.length_m / 1000).toFixed(2)} km</b>${L.loop ? ' lap' : ''} · <b>${S.bends}</b> bends · <b>${S.hairpins}</b> hairpins · ${Math.round(S.z0)} → ${Math.round(S.z1)} m (${Math.round(S.zmin)}–${Math.round(S.zmax)}) · max grade ${S.maxGrade}% · ${S.bridges} bridges${S.tunnels ? ` · ${S.tunnels} tunnel/snow shed` : ''} · ${dirs}${L.loop ? ` · ${cfg.laps} laps` : ''}`;
  return `<div class="p"><div class="t">${esc(title)}</div><div class="s">${stats}</div>${map}${prof}<div class="n">${esc(note)}</div></div>`;
}
const html = `<!doctype html><meta charset="utf-8"><style>body{margin:0;background:#07090c;font:13px/1.4 -apple-system,Helvetica,Arial,sans-serif;color:#e9e6df;width:1180px;padding:18px}
h1{font-size:22px;margin:0 0 4px}.sub{color:#aab;margin-bottom:14px}.g{display:grid;grid-template-columns:repeat(2,560px);gap:20px}.p{background:#0c0f13;border-top:1px solid #FFB34788;padding:10px}
.t{font-weight:700;font-size:16px}.s{color:#cfd3da;margin:3px 0 6px}.n{color:#aab;margin-top:5px;font-size:12px}svg{display:block}</style>
<h1>Track expansion — data check (T1–T10)</h1><div class="sub">OSM centreline, 2 m centripetal spline, elevation smoothed (30 m) and grade-clamped. Map: north up, green start, red finish, amber rings = hairpins, cyan = bridges. Profile: amber = road as built, grey = raw DEM (bridges show the ground under the deck). Hairpins: ≥115° turn under 45 m radius. Bends: pace-note count as in the game.<br>© OpenStreetMap contributors (ODbL) · 出典：国土地理院 · USGS 3DEP</div>
<div class="g">${C.map(panel).join('')}</div>`;
fs.mkdirSync(path.dirname(out), { recursive: true }); const f = out.replace(/\.png$/, '.html'); fs.writeFileSync(f, html);
const b = await chromium.launch(), p = await b.newPage({ viewport: { width: 1216, height: 800 }, deviceScaleFactor: 1.5 });
await p.goto('file://' + path.resolve(f)); await p.screenshot({ path: out, fullPage: true }); await b.close(); console.log(out);
