// Top-down centerline + elevation profile -> shots/track-plot.png
import fs from 'node:fs'; import path from 'node:path'; import sharp from 'sharp';
const ROOT = path.resolve(import.meta.dirname, '..');
const c = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/centerline.json'), 'utf8'));
const { xy, z, zRaw, info } = c, step = c.cfg.step, n = xy.length, L = info.length_m;
const W = 1600, H = 2100, M = 70;
const xs = xy.map(p => p[0]), ys = xy.map(p => p[1]);
const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
const mapH = 1150, sc = Math.min((W - 2 * M) / (x1 - x0), (mapH - 2 * M) / (y1 - y0));
const ox = (W - (x1 - x0) * sc) / 2, oy = M + 40 + ((mapH - 2 * M) - (y1 - y0) * sc) / 2;
const X = x => ox + (x - x0) * sc, Y = y => oy + (y1 - y) * sc;
const zmin = Math.min(...z), zmax = Math.max(...z);
const col = v => { const t = (v - zmin) / (zmax - zmin); const h = 250 - 250 * t; return `hsl(${h.toFixed(0)},85%,${(48 + 8 * t).toFixed(0)}%)`; };
let s = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" font-family="Helvetica,Arial,sans-serif"><rect width="100%" height="100%" fill="#14161a"/>`;
s += `<text x="${M}" y="52" fill="#fff" font-size="34" font-weight="700">Haruna · Gunma Route 33 (渋川松井田線) — downhill course</text>`;
s += `<text x="${M}" y="88" fill="#aab" font-size="22">${(L / 1000).toFixed(2)} km · ${info.z.max.toFixed(0)} m → ${info.z.end.toFixed(0)} m (drop ${info.drop_m.toFixed(0)} m) · avg ${Math.abs(info.grade.avg).toFixed(1)}% · ${info.hairpins.length} hairpins · ${n} samples @ ${step} m</text>`;
for (let i = 0; i < n - 1; i += 2) { const j = Math.min(n - 1, i + 2); s += `<line x1="${X(xy[i][0]).toFixed(1)}" y1="${Y(xy[i][1]).toFixed(1)}" x2="${X(xy[j][0]).toFixed(1)}" y2="${Y(xy[j][1]).toFixed(1)}" stroke="${col(z[i])}" stroke-width="5" stroke-linecap="round"/>`; }
for (let km = 0; km * 1000 <= L; km++) { const i = Math.round(km * 1000 / step), p = xy[i]; s += `<circle cx="${X(p[0])}" cy="${Y(p[1])}" r="6" fill="#fff"/><text x="${X(p[0]) + 10}" y="${Y(p[1]) - 10}" fill="#fff" font-size="20">${km} km</text>`; }
info.hairpins.forEach((h, k) => { const p = xy[h.i]; s += `<circle cx="${X(p[0])}" cy="${Y(p[1])}" r="15" fill="none" stroke="#ffd34d" stroke-width="2.5"/><text x="${X(p[0])}" y="${Y(p[1]) + 34}" fill="#ffd34d" font-size="19" text-anchor="middle" font-weight="700">H${k + 1}</text>`; });
for (const [a, b] of info.bridges) { const p = xy[Math.round((a + b) / 2 / step)]; s += `<text x="${X(p[0]) + 22}" y="${Y(p[1]) + 6}" fill="#7fd" font-size="18">bridge</text>`; }
const lab = (i, t, c2) => { const p = xy[i]; s += `<circle cx="${X(p[0])}" cy="${Y(p[1])}" r="10" fill="${c2}"/><text x="${X(p[0]) - 16}" y="${Y(p[1]) + 7}" fill="${c2}" font-size="24" font-weight="700" text-anchor="end">${t}</text>`; };
lab(0, 'START (lake side)', '#5f5'); lab(n - 1, 'FINISH (Ikaho)', '#f66');
// scale bar + north
const sb = 500 * sc; s += `<line x1="${M}" y1="${mapH + 20}" x2="${M + sb}" y2="${mapH + 20}" stroke="#fff" stroke-width="4"/><text x="${M + sb + 12}" y="${mapH + 27}" fill="#fff" font-size="20">500 m</text>`;
s += `<text x="${W - M - 20}" y="150" fill="#fff" font-size="26" text-anchor="middle">N</text><path d="M${W - M - 20} 160 l-10 34 l10 -8 l10 8 z" fill="#fff"/>`;
// profile
const px0 = M + 30, px1 = W - M, py0 = mapH + 90, py1 = mapH + 560;
const PX = sv => px0 + sv / L * (px1 - px0), zl = Math.floor(zmin / 50) * 50, zh = Math.ceil(zmax / 50) * 50, PY = v => py1 - (v - zl) / (zh - zl) * (py1 - py0);
s += `<text x="${M}" y="${py0 - 22}" fill="#fff" font-size="26" font-weight="700">Elevation profile</text><text x="${M + 250}" y="${py0 - 22}" fill="#889" font-size="20">grey = raw GSI 5 m DEM under the centerline · colour = smoothed (σ ${c.cfg.smoothSigma} m), grade ≤ ${c.cfg.maxGrade * 100}%</text>`;
for (let v = zl; v <= zh; v += 50) s += `<line x1="${px0}" y1="${PY(v)}" x2="${px1}" y2="${PY(v)}" stroke="#333"/><text x="${px0 - 8}" y="${PY(v) + 6}" fill="#aab" font-size="18" text-anchor="end">${v}</text>`;
for (let km = 0; km * 1000 <= L; km++) s += `<line x1="${PX(km * 1000)}" y1="${py0}" x2="${PX(km * 1000)}" y2="${py1}" stroke="#333"/><text x="${PX(km * 1000)}" y="${py1 + 24}" fill="#aab" font-size="18" text-anchor="middle">${km} km</text>`;
s += `<polyline fill="none" stroke="#888" stroke-width="1.5" points="${zRaw.map((v, i) => `${PX(i * step).toFixed(1)},${PY(v).toFixed(1)}`).join(' ')}"/>`;
for (let i = 0; i < n - 4; i += 4) s += `<line x1="${PX(i * step).toFixed(1)}" y1="${PY(z[i]).toFixed(1)}" x2="${PX((i + 4) * step).toFixed(1)}" y2="${PY(z[i + 4]).toFixed(1)}" stroke="${col(z[i])}" stroke-width="3.5"/>`;
info.hairpins.forEach((h, k) => { s += `<line x1="${PX(h.s)}" y1="${PY(z[h.i]) - 8}" x2="${PX(h.s)}" y2="${PY(z[h.i]) - 30}" stroke="#ffd34d" stroke-width="2"/><text x="${PX(h.s)}" y="${PY(z[h.i]) - 36 - (k % 2) * 18}" fill="#ffd34d" font-size="15" text-anchor="middle">H${k + 1}</text>`; });
// grade strip
const gy0 = py1 + 70, gy1 = gy0 + 200, GY = g => (gy0 + gy1) / 2 - g / 0.14 * (gy1 - gy0) / 2;
s += `<text x="${M}" y="${gy0 - 14}" fill="#fff" font-size="26" font-weight="700">Grade %</text><text x="${M + 130}" y="${gy0 - 14}" fill="#889" font-size="20">(negative = downhill, 50 m average)</text>`;
for (const g of [-0.12, -0.06, 0, 0.06, 0.12]) s += `<line x1="${px0}" y1="${GY(g)}" x2="${px1}" y2="${GY(g)}" stroke="${g ? '#333' : '#666'}"/><text x="${px0 - 8}" y="${GY(g) + 6}" fill="#aab" font-size="18" text-anchor="end">${(g * 100).toFixed(0)}</text>`;
const w = 12; let gp = ''; for (let i = w; i < n - w; i += 3) gp += `${PX(i * step).toFixed(1)},${GY((z[i + w] - z[i - w]) / (2 * w * step)).toFixed(1)} `;
s += `<polyline fill="none" stroke="#6cf" stroke-width="2" points="${gp}"/>`;
s += `<text x="${M}" y="${H - 24}" fill="#889" font-size="18">Road data © OpenStreetMap contributors (ODbL) · Elevation 出典：国土地理院 (GSI dem5a) · equirectangular projection about ${c.origin.lat.toFixed(4)}°N ${c.origin.lon.toFixed(4)}°E</text></svg>`;
fs.mkdirSync(path.join(ROOT, 'shots'), { recursive: true });
await sharp(Buffer.from(s)).png().toFile(path.join(ROOT, 'shots/track-plot.png'));
console.log('shots/track-plot.png');
