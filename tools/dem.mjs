// Elevation and aerial adapters. Every sampler is (lat, lon) -> metres (NaN where there is no data).
//   gsi       GSI dem5a / dem5b (5 m) then dem_png (10 m) tiles, Japan. 出典：国土地理院
//   usgs      USGS 3DEP through The National Map ImageServer (1 m lidar where flown), US. Public domain.
//   terrarium AWS Terrain Tiles (Mapzen terrarium PNG), global fallback for far terrain.
// Aerial: GSI seamlessphoto tiles (Japan), USGS NAIP Plus ImageServer (US, public domain).
// Raw downloads are cached under data/raw/ (gitignored).
import fs from 'node:fs'; import path from 'node:path'; import sharp from 'sharp';
import { loadTile, fetchTile, gpx } from './track.mjs';
const ROOT = path.resolve(import.meta.dirname, '..'), RAW = path.join(ROOT, 'data/raw');
const UA = { 'User-Agent': 'touge-track-builder/0.2' };
const sleep = ms => new Promise(s => setTimeout(s, ms));
async function get(url, tries = 5) {
  let e; for (let i = 0; i < tries; i++) { try { const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(120000) }); if (r.status === 404) return null; if (r.ok) return Buffer.from(await r.arrayBuffer()); e = new Error(url + ' -> ' + r.status); } catch (x) { e = x; } await sleep(1500 * (i + 1)); }
  throw e;
}
const bil = (d, w, h, x, y) => { // x, y in pixel-centre coordinates
  const x0 = Math.floor(x), y0 = Math.floor(y); if (x0 < 0 || y0 < 0 || x0 + 1 >= w || y0 + 1 >= h) return NaN;
  const a = d[y0 * w + x0], b = d[y0 * w + x0 + 1], c = d[(y0 + 1) * w + x0], e = d[(y0 + 1) * w + x0 + 1]; if (a !== a || b !== b || c !== c || e !== e) return NaN;
  const tx = x - x0, ty = y - y0; return (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + e * tx) * ty;
};

// ---------- GSI ----------
const GSI_NEAR = [['dem5a_png', 15], ['dem5b_png', 15], ['dem_png', 14]];
export function gsi(layers = GSI_NEAR) {
  return async (lat, lon) => {
    for (const [layer, z] of layers) {
      const [fx, fy] = gpx(lat, lon, z), x = fx - 0.5, y = fy - 0.5, x0 = Math.floor(x), y0 = Math.floor(y), v = [];
      for (const [i, j] of [[x0, y0], [x0 + 1, y0], [x0, y0 + 1], [x0 + 1, y0 + 1]]) { const t = await loadTile(layer, z, i >> 8, j >> 8); v.push(t ? t[(j & 255) * 256 + (i & 255)] : NaN); }
      if (v.some(Number.isNaN)) continue;
      const tx = x - x0, ty = y - y0; return (v[0] * (1 - tx) + v[1] * tx) * (1 - ty) + (v[2] * (1 - tx) + v[3] * tx) * ty;
    }
    return NaN;
  };
}

// ---------- USGS 3DEP (square-degree blocks, row-major north first, F32 + 1-bit validity trailer) ----------
const USGS = 'https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/exportImage';
export function usgs(res = 1) { // res: approx metres per pixel
  const PX = 1024, B = +(PX * res / 111320).toFixed(5), cache = new Map(), dir = path.join(RAW, 'usgs'); fs.mkdirSync(dir, { recursive: true });
  const block = async (bi, bj) => {
    const k = `${res}_${bj}_${bi}`; if (cache.has(k)) return cache.get(k);
    const f = path.join(dir, k + '.f32'); let buf;
    if (fs.existsSync(f)) buf = fs.readFileSync(f);
    else {
      // pixel centres sit on the block grid: extent is padded half a pixel so neighbouring blocks share edges exactly
      const w = bi * B, s = bj * B, px = B / (PX - 1), bb = [w - px / 2, s - px / 2, w + B + px / 2, s + B + px / 2];
      buf = await get(`${USGS}?bbox=${bb.map(v => v.toFixed(8)).join(',')}&bboxSR=4326&imageSR=4326&size=${PX},${PX}&format=bsq&pixelType=F32&noData=-9999&interpolation=RSP_BilinearInterpolation&f=image`);
      if (!buf || buf.length < PX * PX * 4) throw new Error('usgs block ' + k + ' short: ' + (buf && buf.length));
      fs.writeFileSync(f, buf); await sleep(150);
    }
    const d = new Float32Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + PX * PX * 4)); for (let i = 0; i < d.length; i++) if (d[i] < -1000 || d[i] > 1e5) d[i] = NaN;
    cache.set(k, d); if (cache.size > 400) cache.delete(cache.keys().next().value); return d;
  };
  return async (lat, lon) => {
    const bi = Math.floor(lon / B), bj = Math.floor(lat / B), d = await block(bi, bj);
    const x = (lon - bi * B) / B * (PX - 1), y = (1 - (lat - bj * B) / B) * (PX - 1);
    const v = bil(d, PX, PX, Math.min(PX - 1.0001, x), Math.min(PX - 1.0001, y));
    return v;
  };
}

// ---------- AWS Terrain Tiles (terrarium) ----------
const TT = new Map();
async function terrTile(z, x, y) {
  const id = `${z}/${x}/${y}`; if (TT.has(id)) return TT.get(id);
  const dir = path.join(RAW, 'terrarium'); fs.mkdirSync(dir, { recursive: true });
  const f = path.join(dir, `${z}_${x}_${y}.png`); let buf;
  if (fs.existsSync(f)) buf = fs.readFileSync(f); else { buf = await get(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`); if (buf) fs.writeFileSync(f, buf); }
  let h = null;
  if (buf) { const { data, info } = await sharp(buf).removeAlpha().raw().toBuffer({ resolveWithObject: true }); h = new Float32Array(65536); for (let i = 0; i < 65536; i++) h[i] = data[i * info.channels] * 256 + data[i * info.channels + 1] + data[i * info.channels + 2] / 256 - 32768; }
  TT.set(id, h); return h;
}
export function terrarium(z = 12) {
  return async (lat, lon) => {
    const [fx, fy] = gpx(lat, lon, z), x = fx - 0.5, y = fy - 0.5, x0 = Math.floor(x), y0 = Math.floor(y), v = [];
    for (const [i, j] of [[x0, y0], [x0 + 1, y0], [x0, y0 + 1], [x0 + 1, y0 + 1]]) { const t = await terrTile(z, i >> 8, j >> 8); v.push(t ? t[(j & 255) * 256 + (i & 255)] : NaN); }
    const tx = x - x0, ty = y - y0; return (v[0] * (1 - tx) + v[1] * tx) * (1 - ty) + (v[2] * (1 - tx) + v[3] * tx) * ty;
  };
}
// first non-NaN of several samplers
export const chain = (...ss) => async (lat, lon) => { for (const s of ss) { const v = await s(lat, lon); if (v === v) return v; } return NaN; };

// near / far / centreline elevation sources per data region
export function sources(region) {
  if (region === 'jp') return { line: gsi(), near: gsi(), far: chain(gsi([['dem_png', 12]]), terrarium(12)), attribution: '出典：国土地理院', demName: 'GSI dem5a/dem5b/dem10b' };
  if (region === 'us') return { line: usgs(1), near: chain(usgs(3), terrarium(13)), far: terrarium(12), attribution: 'USGS 3DEP', demName: 'USGS 3DEP 1 m / 1/3″' };
  throw new Error('region ' + region);
}

// ---------- aerial tint for the far terrain: (lat, lon) grid -> 1024^2 RGB ----------
// ll(i, j) maps output pixel centres to lat/lon. Returns a raw RGB buffer.
export async function aerial(region, box, ll, S = 1024) { // box [latMin, lonMin, latMax, lonMax]
  const o = Buffer.alloc(S * S * 3);
  if (region === 'jp') {
    const z = 13, [xa, ya] = gpx(box[2], box[1], z), [xb, yb] = gpx(box[0], box[3], z);
    const tx0 = Math.floor(xa / 256), ty0 = Math.floor(ya / 256), tx1 = Math.floor(xb / 256), ty1 = Math.floor(yb / 256), w = (tx1 - tx0 + 1) * 256, h = (ty1 - ty0 + 1) * 256;
    const img = Buffer.alloc(w * h * 3);
    for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) {
      const f = await fetchTile('seamlessphoto', z, tx, ty, 'jpg'); if (!f) continue;
      const { data } = await sharp(f).removeAlpha().raw().toBuffer({ resolveWithObject: true });
      for (let r = 0; r < 256; r++) data.copy(img, (((ty - ty0) * 256 + r) * w + (tx - tx0) * 256) * 3, r * 768, r * 768 + 768);
    }
    for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
      const [la, lo] = ll(i, j), [gx, gy] = gpx(la, lo, z), px = Math.min(w - 1, Math.max(0, Math.floor(gx - tx0 * 256))), py = Math.min(h - 1, Math.max(0, Math.floor(gy - ty0 * 256)));
      img.copy(o, (j * S + i) * 3, (py * w + px) * 3, (py * w + px) * 3 + 3);
    }
    return o;
  }
  // NAIP Plus: one 2048^2 request over the box in lat/lon, resampled
  const dir = path.join(RAW, 'naip'); fs.mkdirSync(dir, { recursive: true });
  // square pixels in degrees, so the server keeps the requested extent
  const P = 2048, PH = Math.round(P * (box[2] - box[0]) / (box[3] - box[1])), key = box.map(v => v.toFixed(4)).join('_'), f = path.join(dir, key + '.jpg');
  if (!fs.existsSync(f)) {
    const buf = await get(`https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPPlus/ImageServer/exportImage?bbox=${box[1]},${box[0]},${box[3]},${box[2]}&bboxSR=4326&imageSR=4326&size=${P},${PH}&format=jpg&f=image`);
    if (!buf) throw new Error('naip export failed'); fs.writeFileSync(f, buf);
  }
  const { data, info } = await sharp(f).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
    const [la, lo] = ll(i, j), px = Math.min(info.width - 1, Math.max(0, Math.floor((lo - box[1]) / (box[3] - box[1]) * info.width))), py = Math.min(info.height - 1, Math.max(0, Math.floor((box[2] - la) / (box[2] - box[0]) * info.height)));
    data.copy(o, (j * S + i) * 3, (py * info.width + px) * 3, (py * info.width + px) * 3 + 3);
  }
  return o;
}
