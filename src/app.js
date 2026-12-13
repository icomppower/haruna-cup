import { loadTrack, runCam, poseCam, posesOf, RUN } from './track.js';
import { kitOf, REGIONS } from './locale.js';
import * as G from './geo.js';
import { COMMON, SCENE, SHADOW, BAKE, SKYBAKE, POST, CAR } from './wgsl.js';
import { createDrive } from './drive.js';
import { createHud } from './hud.js';
import { CARS as ROSTER, CAR as CAR_BY, carOf, DEFAULT_CAR, creditHTML, peakPS } from './cars.js';
import { newCar, TUNE } from './sim.js';
import { COURSES as EVENT_COURSES, pickCourse, applyCourse, raceIndex } from './courses.js';
import * as K from './career.js';
import { createEvent } from './event.js';
import { t, tx, tv, LANGS, lang, langInfo, setLang, nextLang, onLang, missing } from './i18n.js';

const Q = new URLSearchParams(location.search), CAP = Q.has('cap'), BENCH = Q.has('bench');
// course: ?course=<event course id from src/courses.js>, else the first enabled one. Only this course's folder is fetched.
const lsGet = k => { try { return localStorage.getItem(k); } catch (e) { return null; } };
const EC = pickCourse(Q.get('course')) || EVENT_COURSES[0], COURSE_ID = EC.track;
const COURSE_DIR = EC.dir === 'rev' ? 'rev' : 'fwd';
const $ = id => document.getElementById(id);
const log = (...a) => console.log(...a);
// ---------- math ----------
const v3 = { sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], add: (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k], dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], norm: a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }, len: a => Math.hypot(a[0], a[1], a[2]) };
const M = {
  mul(a, b) { const o = new Float64Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3]; return o; },
  lookAt(e, t, u) { const f = v3.norm(v3.sub(t, e)), s = v3.norm(v3.cross(f, u)), v = v3.cross(s, f); return [s[0], v[0], -f[0], 0, s[1], v[1], -f[1], 0, s[2], v[2], -f[2], 0, -v3.dot(s, e), -v3.dot(v, e), v3.dot(f, e), 1]; },
  persp(fovy, asp, n, f) { const t = 1 / Math.tan(fovy / 2), A = n / (f - n), B = n * f / (f - n); return [t / asp, 0, 0, 0, 0, t, 0, 0, 0, 0, A, -1, 0, 0, B, 0]; },   // reversed Z
  ortho(r, n, f) { return [1 / r, 0, 0, 0, 0, 1 / r, 0, 0, 0, 0, -1 / (f - n), 0, 0, 0, -n / (f - n), 1]; },
  inv(m) {
    const o = new Float64Array(16), a = m;
    const b00 = a[0] * a[5] - a[1] * a[4], b01 = a[0] * a[6] - a[2] * a[4], b02 = a[0] * a[7] - a[3] * a[4], b03 = a[1] * a[6] - a[2] * a[5], b04 = a[1] * a[7] - a[3] * a[5], b05 = a[2] * a[7] - a[3] * a[6];
    const b06 = a[8] * a[13] - a[9] * a[12], b07 = a[8] * a[14] - a[10] * a[12], b08 = a[8] * a[15] - a[11] * a[12], b09 = a[9] * a[14] - a[10] * a[13], b10 = a[9] * a[15] - a[11] * a[13], b11 = a[10] * a[15] - a[11] * a[14];
    const d = 1 / (b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06);
    o[0] = (a[5] * b11 - a[6] * b10 + a[7] * b09) * d; o[1] = (a[2] * b10 - a[1] * b11 - a[3] * b09) * d; o[2] = (a[13] * b05 - a[14] * b04 + a[15] * b03) * d; o[3] = (a[10] * b04 - a[9] * b05 - a[11] * b03) * d;
    o[4] = (a[6] * b08 - a[4] * b11 - a[7] * b07) * d; o[5] = (a[0] * b11 - a[2] * b08 + a[3] * b07) * d; o[6] = (a[14] * b02 - a[12] * b05 - a[15] * b01) * d; o[7] = (a[8] * b05 - a[10] * b02 + a[11] * b01) * d;
    o[8] = (a[4] * b10 - a[5] * b08 + a[7] * b06) * d; o[9] = (a[1] * b08 - a[0] * b10 - a[3] * b06) * d; o[10] = (a[12] * b04 - a[13] * b02 + a[15] * b00) * d; o[11] = (a[9] * b02 - a[8] * b04 - a[11] * b00) * d;
    o[12] = (a[5] * b07 - a[4] * b09 - a[6] * b06) * d; o[13] = (a[0] * b09 - a[1] * b07 + a[2] * b06) * d; o[14] = (a[13] * b01 - a[12] * b03 - a[14] * b00) * d; o[15] = (a[8] * b03 - a[9] * b01 + a[10] * b00) * d;
    return o;
  },
};

// ---------- lighting setups ----------
const dirOf = (az, el) => { const a = az * Math.PI / 180, e = el * Math.PI / 180; return [Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e)]; };
// fog option (Shift+N / Fog button): density multiplier on the mode's haze, and a grey-white tint
const FOG = [{ name: 'off', d: 0 }, { name: 'light', d: 0.0075, tint: [1.05, 1.05, 1.08] }, { name: 'thick', d: 0.03, tint: [1.1, 1.1, 1.12] }];   // d: extinction per metre at the camera (visibility ~3/d)
const MODES = [
  { name: 'dusk', az: 236, el: 5.5, I: 22, tint: [1, 1, 1], cloud: 1, glow: 0, exposure: 0.8, fog: 7e-5, lamp: 0.5, hl: 0, bloom: 0.045 },
  { name: 'night', az: 150, el: 44, I: 0.05, tint: [0.72, 0.84, 1.0], cloud: 0.9, glow: 0.012, exposure: 2.2, fog: 5e-5, lamp: 1, hl: 1, bloom: 0.085 },
];
function sunTransmittance(dir) {
  const RE = 6360e3, RA = 6440e3, p = [0, RE + 1000, 0], b = v3.dot(p, dir), c = v3.dot(p, p) - RA * RA, t = -b + Math.sqrt(b * b - c), n = 48; let oR = 0, oM = 0;
  for (let i = 0; i < n; i++) { const q = v3.add(p, dir, (i + 0.5) * t / n), h = v3.len(q) - RE; oR += Math.exp(-h / 8000) * t / n; oM += Math.exp(-h / 1300) * t / n; }
  return [5.8e-6, 13.5e-6, 33.1e-6].map(br => Math.exp(-(br * oR + 9e-6 * 1.1 * oM)));
}

// static page text (index.html): the bar, the key list, the title. Re-run on a language change.
const BAR = { bT: 'Time attack', bVs: 'Battle', bW: 'Bot vs bot', bCar: 'Garage', bQ: 'Ladder', bG: 'Line', bD: 'Drive', bB: 'Bot', bN: 'Night', bV: 'View', bR: 'Cam run' };
const KEYS_HELP = 'G time attack (ghost) · V battle vs bot · O bot vs bot (O again swaps the car you watch) · L course · J bot level · Enter free drive (arrows, Space handbrake, Z/X shift, M auto/manual) · C camera (bot vs bot: TV, chase, bumper) · Y course map · E line guide · T tuning · P replay · K mute · B bot run · 1–6 views · N dusk/night · Shift+N fog · R camera run · F free-fly · H HUD: full / lights out / off · U gutter debug · I garage (cars, upgrades, paint, profile) · Q rival ladder · W language';
function applyStatic() {
  document.documentElement.lang = langInfo().html; document.title = 'Haruna Cup';
  for (const [id, s] of Object.entries(BAR)) { const b = document.getElementById(id); if (b) b.textContent = t(s); }
  const k = document.getElementById('keys'); if (k) k.textContent = t(KEYS_HELP);
  const l = document.getElementById('bLang'); if (l) { l.textContent = langInfo().name; l.title = t('Language'); }
}
async function main() {
  if (!navigator.gpu) { $('msg').textContent = t('WebGPU is not available in this browser.'); return; }
  let adapter = null;   // some phones return nothing for one power preference and an adapter for another
  for (const o of [{ powerPreference: 'high-performance' }, {}, { powerPreference: 'low-power' }]) { try { adapter = await navigator.gpu.requestAdapter(o); } catch (e) {} if (adapter) break; }
  if (!adapter) { $('msg').textContent = t('This browser has WebGPU switched off or does not support this phone\'s graphics chip. Try Safari on iOS 26 or Chrome on Android 12 or later, or open the link on a laptop.'); return; }
  const hasTS = adapter.features.has('timestamp-query');
  const device = await adapter.requestDevice({ requiredFeatures: hasTS ? ['timestamp-query'] : [] });
  device.addEventListener('uncapturederror', e => console.error('GPU', e.error.message.slice(0, 900)));
  const canvas = $('c'), ctx = canvas.getContext('webgpu'), CF = navigator.gpu.getPreferredCanvasFormat();
  ctx.configure({ device, format: CF, alphaMode: 'opaque' });
  const HDR = 'rgba16float', MS = 4, SH = 2048;
  const U = GPUBufferUsage, TU = GPUTextureUsage;

  // ---------- data ----------
  applyStatic(); $('msg').textContent = t('Loading track…');
  const TB = 'tracks/' + COURSE_ID + '/', get = base => async (n, t) => { const r = await fetch(base + n); if (!r.ok) throw new Error(base + n + ' ' + r.status); return t === 'json' ? r.json() : r.arrayBuffer(); };
  let courseMeta = null; try { courseMeta = await get(TB)('meta.json', 'json'); } catch (e) { courseMeta = null; }
  const tr = await loadTrack(get(courseMeta ? TB : 'tracks/haruna/'), { dir: courseMeta && courseMeta.directions && courseMeta.directions.length > 1 ? COURSE_DIR : 'fwd' });
  tr.course = courseMeta || { id: 'haruna', name: 'Haruna', region: 'jp', locale: 'jp', directions: ['down'], races: [] }; tr.course.dir = tr.meta.reversed ? 'rev' : 'fwd';
  { const vr = EC.variant; if (vr && (tr.course.variants || []).slice(1).includes(vr)) tr.course.variant_on = vr; }
  applyCourse(tr, EC, TUNE);
  const setAttr = () => { const C = tr.course, el = document.getElementById('crs'); if (el) el.textContent = `${C.id === 'haruna' ? t('Haruna · Gunma Route 33') : tx(C.name) + (C.variant ? ' · ' + tx(C.variant) : '')} · ${t('road © OpenStreetMap contributors (ODbL)')} · ${C.region === 'jp' ? t('elevation & aerial 出典：国土地理院') : t('elevation USGS 3DEP · aerial USGS NAIP')}`; }; setAttr(); onLang(setAttr);
  const POSES = posesOf(tr), KITW = `const KIT_CENTRE: i32 = ${({ white: 0, 'double-yellow': 1, none: 2 })[kitOf(tr.course.locale).centre] ?? 0};`, CITY = !!kitOf(tr.course.locale).walls, KC = c => { c = c.replace('const KIT_CENTRE: i32 = 0;', KITW); return CITY ? c.replace('const KIT_CITY: bool = false;', 'const KIT_CITY: bool = true;').replace('const SODIUM = vec3f(1.0, 0.56, 0.20);', 'const SODIUM = vec3f(0.92, 0.96, 1.0);').replace('* 40.0) * F.misc2.x * i.k', '* 9.0) * F.misc2.x * i.k * 0.35').replace('emis = SODIUM * 60.0 * F.misc2.x;', 'emis = SODIUM * 9.0 * F.misc2.x;') : c; };
  const road = G.buildRoad(tr), terr = G.buildTerrain(tr), far = G.buildFar(tr), trees = G.placeTrees(tr), tmesh = [...G.SPECIES.map((s, i) => G.buildTree(s, i + 1)), G.buildBush(5)];
  const buf = (data, usage) => { const b = device.createBuffer({ size: Math.ceil(data.byteLength / 4) * 4, usage: usage | U.COPY_DST }); device.queue.writeBuffer(b, 0, data); return b; };
  const roadVB = buf(road.verts, U.VERTEX), roadIB = buf(road.idx, U.INDEX), patchVB = buf(terr.patchV, U.VERTEX), patchIB = buf(terr.patchI, U.INDEX);
  const farVB = buf(far.verts, U.VERTEX), farIB = buf(far.idx, U.INDEX), instVB = buf(trees.inst, U.VERTEX);
  const treeVB = tmesh.map(m => buf(m.v, U.VERTEX)), treeIB = tmesh.map(m => buf(m.idx, U.INDEX));
  // car models: fetched only when a car is picked (assets/cars/<id>.json + .bin), cached by id. The scene runs without one.
  const models = new Map();
  const loadModel = (id) => { if (models.has(id)) { const m = models.get(id); return m instanceof Promise ? m : Promise.resolve(m); }
    const pr = (async () => { const info = await (await fetch(`assets/cars/${id}.json`)).json(), cb = await (await fetch(`assets/cars/${id}.bin`)).arrayBuffer(), dv = new DataView(cb); let off = 0; const parts = [];
      for (const pt of info.parts) {
        const v = new Float32Array(pt.nv * 10);
        for (let k = 0; k < pt.nv; k++) { const o = off + k * 12; for (let a = 0; a < 3; a++) v[k * 10 + a] = pt.lo[a] + dv.getUint16(o + a * 2, true) / 65535 * pt.ext[a];
          let x = dv.getInt8(o + 6) / 127, y = dv.getInt8(o + 7) / 127; const z = 1 - Math.abs(x) - Math.abs(y); if (z < 0) { const ox = x; x = (1 - Math.abs(y)) * Math.sign(ox || 1); y = (1 - Math.abs(ox)) * Math.sign(y || 1); } const l = Math.hypot(x, y, z) || 1; v[k * 10 + 3] = x / l; v[k * 10 + 4] = y / l; v[k * 10 + 5] = z / l;
          for (let a = 0; a < 3; a++) v[k * 10 + 6 + a] = Math.pow(dv.getUint8(o + 8 + a) / 255, 2.2); v[k * 10 + 9] = dv.getUint8(o + 11); }
        off += pt.nv * 12; const idx = new Uint32Array(cb.slice(off, off + pt.ni * 4)); off += pt.ni * 4;
        parts.push({ vb: buf(v, U.VERTEX), ib: buf(idx, U.INDEX), ni: pt.ni });
      }
      const M = { id, info, parts, bytes: cb.byteLength }; models.set(id, M); return M; })();
    models.set(id, pr); pr.catch(() => models.delete(id)); return pr; };
  const modelNow = id => { const m = models.get(id); if (m && !(m instanceof Promise)) return m; if (!m) loadModel(id).catch(() => {}); return null; };
  const savedCar = (() => { try { return localStorage.getItem('touge.car'); } catch (e) { return null; } })(), firstCar = CAR_BY[Q.get('car')] ? Q.get('car') : CAR_BY[savedCar] ? savedCar : DEFAULT_CAR;
  let carInfo = null; try { carInfo = (await loadModel(firstCar)).info; } catch (e) { carInfo = null; }
  const lampData = new Float32Array(road.lamps.length * 4); road.lamps.forEach((l, i) => lampData.set([...l.p, 1], i * 4));
  const lampVB = buf(lampData, U.VERTEX);
  const PUFF_MAX = 640, puffArr = new Float32Array(PUFF_MAX * 8), puffVB = buf(puffArr, U.VERTEX), puffs = []; let puffN = 0, puffAcc = [0, 0, 0, 0, 0, 0, 0, 0];
  const NPASS = 4, tInst = new Float32Array(terr.chunks.length * 4 * NPASS), tInstBuf = device.createBuffer({ size: tInst.byteLength, usage: U.VERTEX | U.COPY_DST });

  // ---------- samplers / textures ----------
  const skyS = device.createSampler({ addressModeU: 'repeat', addressModeV: 'clamp-to-edge', magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear' });
  const repS = device.createSampler({ addressModeU: 'repeat', addressModeV: 'repeat', magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear', maxAnisotropy: 8 });
  const clampS = device.createSampler({ magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear', maxAnisotropy: 4 });
  const linS = device.createSampler({ magFilter: 'linear', minFilter: 'linear' });
  const shadowS = device.createSampler({ compare: 'less', magFilter: 'linear', minFilter: 'linear' });
  const postMod = device.createShaderModule({ code: POST });
  const blitP = new Map();
  const fullPipe = (mod, fs, format, blend) => device.createRenderPipeline({ layout: 'auto', vertex: { module: mod, entryPoint: 'vs' }, fragment: { module: mod, entryPoint: fs, targets: [{ format, blend }] } });
  function genMips(tex, format, levels) {
    if (!blitP.has(format)) blitP.set(format, fullPipe(postMod, 'fsBlit', format));
    const p = blitP.get(format), enc = device.createCommandEncoder();
    for (let l = 1; l < levels; l++) {
      const bg = device.createBindGroup({ layout: p.getBindGroupLayout(0), entries: [{ binding: 0, resource: tex.createView({ baseMipLevel: l - 1, mipLevelCount: 1 }) }, { binding: 1, resource: linS }] });
      const ps = enc.beginRenderPass({ colorAttachments: [{ view: tex.createView({ baseMipLevel: l, mipLevelCount: 1 }), loadOp: 'clear', storeOp: 'store' }] });
      ps.setPipeline(p); ps.setBindGroup(0, bg); ps.draw(3); ps.end();
    }
    device.queue.submit([enc.finish()]);
  }
  const mipN = (w, h) => Math.floor(Math.log2(Math.max(w, h))) + 1;
  const tex2d = (w, h, format, data, mips = true) => { const levels = mips ? mipN(w, h) : 1, t = device.createTexture({ size: [w, h], format, mipLevelCount: levels, usage: TU.TEXTURE_BINDING | TU.COPY_DST | TU.RENDER_ATTACHMENT }); if (data) device.queue.writeTexture({ texture: t }, data, { bytesPerRow: w * 4 }, [w, h]); if (mips && data) genMips(t, format, levels); return t; };
  const noiseT = tex2d(256, 256, 'rgba8unorm', G.noiseTex(256));
  const branchT = tex2d(512, 256, 'rgba8unorm', G.branchTex(256));
  const nx = terr.tw, nz = terr.th;   // dense grid (Haruna) or the chunk atlas (long courses)
  const nrmT = tex2d(nx, nz, 'rgba8unorm', terr.nrmTex);
  const heightT = device.createTexture({ size: [nx, nz, terr.LOD], format: 'r32float', usage: TU.TEXTURE_BINDING | TU.COPY_DST });
  device.queue.writeTexture({ texture: heightT }, terr.layers, { bytesPerRow: nx * 4, rowsPerImage: nz }, [nx, nz, terr.LOD]);
  const photoBmp = await createImageBitmap(await (await fetch((courseMeta ? TB : 'tracks/haruna/') + 'far.jpg')).blob());
  const photoT = tex2d(1024, 1024, 'rgba8unorm', null); device.queue.copyExternalImageToTexture({ source: photoBmp }, { texture: photoT }, [1024, 1024]); genMips(photoT, 'rgba8unorm', mipN(1024, 1024));
  const shadowT = device.createTexture({ size: [SH, SH, 3], format: 'depth32float', usage: TU.RENDER_ATTACHMENT | TU.TEXTURE_BINDING });
  const shadowViews = [0, 1, 2].map(i => shadowT.createView({ dimension: '2d', baseArrayLayer: i, arrayLayerCount: 1 }));
  const SKYW = 1024, SKYH = 512, SKYL = 8;
  const skyT = device.createTexture({ size: [SKYW, SKYH], format: HDR, mipLevelCount: SKYL, usage: TU.TEXTURE_BINDING | TU.RENDER_ATTACHMENT });
  const AT = 1024, ATL = mipN(AT, AT);
  const atlasC = device.createTexture({ size: [AT, AT], format: 'rgba8unorm', mipLevelCount: ATL, usage: TU.TEXTURE_BINDING | TU.RENDER_ATTACHMENT });
  const atlasN = device.createTexture({ size: [AT, AT], format: 'rgba8unorm', mipLevelCount: ATL, usage: TU.TEXTURE_BINDING | TU.RENDER_ATTACHMENT });
  const dummy = tex2d(1, 1, 'rgba8unorm', new Uint8Array([128, 128, 128, 255]), false);

  // ---------- bind groups ----------
  const V = GPUShaderStage.VERTEX, Fr = GPUShaderStage.FRAGMENT;
  const bgl = device.createBindGroupLayout({ entries: [
    { binding: 0, visibility: V | Fr, buffer: {} }, { binding: 1, visibility: Fr, texture: { sampleType: 'depth', viewDimension: '2d-array' } }, { binding: 2, visibility: Fr, sampler: { type: 'comparison' } },
    { binding: 3, visibility: Fr, texture: {} }, { binding: 4, visibility: Fr, sampler: {} }, { binding: 5, visibility: Fr, texture: {} }, { binding: 6, visibility: Fr, sampler: {} }, { binding: 7, visibility: Fr, texture: {} },
    { binding: 8, visibility: V, texture: { sampleType: 'unfilterable-float', viewDimension: '2d-array' } }, { binding: 9, visibility: Fr, texture: {} }, { binding: 10, visibility: Fr, texture: {} }, { binding: 11, visibility: Fr, texture: {} }, { binding: 12, visibility: Fr, sampler: {} }, { binding: 13, visibility: Fr, texture: {} }] });
  const FB = new Float32Array(228), frameBuf = device.createBuffer({ size: FB.byteLength, usage: U.UNIFORM | U.COPY_DST });
  const mainBG = (ac, an) => device.createBindGroup({ layout: bgl, entries: [{ binding: 0, resource: { buffer: frameBuf } }, { binding: 1, resource: shadowT.createView({ dimension: '2d-array' }) }, { binding: 2, resource: shadowS }, { binding: 3, resource: skyT.createView() }, { binding: 4, resource: skyS }, { binding: 5, resource: noiseT.createView() }, { binding: 6, resource: repS }, { binding: 7, resource: nrmT.createView() }, { binding: 8, resource: heightT.createView({ dimension: '2d-array' }) }, { binding: 9, resource: photoT.createView() }, { binding: 10, resource: ac.createView() }, { binding: 11, resource: an.createView() }, { binding: 12, resource: clampS }, { binding: 13, resource: branchT.createView() }] });
  const BG = mainBG(atlasC, atlasN), BGbake = mainBG(dummy, dummy);
  const sbgl = device.createBindGroupLayout({ entries: [{ binding: 0, visibility: V, buffer: {} }, { binding: 1, visibility: V, texture: { sampleType: 'unfilterable-float', viewDimension: '2d-array' } }, { binding: 2, visibility: Fr, texture: {} }, { binding: 3, visibility: Fr, sampler: {} }, { binding: 4, visibility: Fr, texture: {} }] });
  const SB = [0, 1, 2].map(() => new Float32Array(32)), sBuf = SB.map(a => device.createBuffer({ size: a.byteLength, usage: U.UNIFORM | U.COPY_DST }));
  const sBG = sBuf.map(b => device.createBindGroup({ layout: sbgl, entries: [{ binding: 0, resource: { buffer: b } }, { binding: 1, resource: heightT.createView({ dimension: '2d-array' }) }, { binding: 2, resource: atlasC.createView() }, { binding: 3, resource: clampS }, { binding: 4, resource: branchT.createView() }] }));

  // ---------- pipelines ----------
  const check = async (m, name) => { const info = await m.getCompilationInfo(); for (const x of info.messages) if (x.type === 'error') console.error(`WGSL ${name}:${x.lineNum}: ${x.message}`); };
  const mod = device.createShaderModule({ code: KC(COMMON + SCENE) }), smod = device.createShaderModule({ code: SHADOW }), bmod = device.createShaderModule({ code: KC(COMMON) + BAKE }), kmod = device.createShaderModule({ code: SKYBAKE });
  await Promise.all([check(mod, 'scene'), check(smod, 'shadow'), check(bmod, 'bake'), check(kmod, 'sky'), check(postMod, 'post')]);
  const layout = device.createPipelineLayout({ bindGroupLayouts: [bgl] }), slayout = device.createPipelineLayout({ bindGroupLayouts: [sbgl] });
  const at = (loc, off, format) => ({ shaderLocation: loc, offset: off, format });
  const VB = {
    stat: [{ arrayStride: 48, attributes: [at(0, 0, 'float32x3'), at(1, 12, 'float32x3'), at(2, 24, 'float32x2'), at(3, 32, 'float32'), at(4, 36, 'float32x3')] }],
    terr: [{ arrayStride: 12, attributes: [at(0, 0, 'float32x3')] }, { arrayStride: 16, stepMode: 'instance', attributes: [at(1, 0, 'float32x4')] }],
    far: [{ arrayStride: 24, attributes: [at(0, 0, 'float32x3'), at(1, 12, 'float32x3')] }],
    tree: [{ arrayStride: 32, attributes: [at(0, 0, 'float32x3'), at(1, 12, 'float32x3'), at(2, 24, 'float32x2')] }, { arrayStride: 32, stepMode: 'instance', attributes: [at(3, 0, 'float32x4'), at(4, 16, 'float32x4')] }],
    imp: [{ arrayStride: 32, stepMode: 'instance', attributes: [at(3, 0, 'float32x4'), at(4, 16, 'float32x4')] }],
    glow: [{ arrayStride: 16, stepMode: 'instance', attributes: [at(0, 0, 'float32x4')] }],
    puff: [{ arrayStride: 32, stepMode: 'instance', attributes: [at(0, 0, 'float32x4'), at(1, 16, 'float32x4')] }],
    statS: [{ arrayStride: 48, attributes: [at(0, 0, 'float32x3')] }],
    treeS: [{ arrayStride: 32, attributes: [at(0, 0, 'float32x3'), at(2, 24, 'float32x2')] }, { arrayStride: 32, stepMode: 'instance', attributes: [at(3, 0, 'float32x4'), at(4, 16, 'float32x4')] }],
  };
  const mk = (vs, fs, buffers, o = {}) => device.createRenderPipeline({ layout, vertex: { module: mod, entryPoint: vs, buffers }, fragment: { module: mod, entryPoint: fs, targets: [{ format: HDR, blend: o.blend }] }, primitive: { topology: 'triangle-list', cullMode: 'none' }, depthStencil: { format: 'depth32float', depthWriteEnabled: o.dw ?? true, depthCompare: o.cmp || 'greater' }, multisample: { count: MS, alphaToCoverageEnabled: !!o.a2c } });
  const P = {
    stat: mk('vsStatic', 'fsStatic', VB.stat), terr: mk('vsTerrain', 'fsTerrain', VB.terr), far: mk('vsFar', 'fsFar', VB.far),
    tree: mk('vsTree', 'fsTree', VB.tree, { a2c: true }), imp: mk('vsImp', 'fsImp', VB.imp, { a2c: true }),
    sky: mk('vsSky', 'fsSky', [], { dw: false, cmp: 'greater-equal' }),
    puff: mk('vsPuff', 'fsPuff', VB.puff, { dw: false, blend: { color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'zero', dstFactor: 'one' } } }),
    glow: mk('vsGlow', 'fsGlow', VB.glow, { dw: false, blend: { color: { srcFactor: 'one', dstFactor: 'one' }, alpha: { srcFactor: 'zero', dstFactor: 'one' } } }),
  };
  const mkS = (vs, buffers, fs) => device.createRenderPipeline({ layout: slayout, vertex: { module: smod, entryPoint: vs, buffers }, fragment: fs ? { module: smod, entryPoint: fs, targets: [] } : undefined, primitive: { topology: 'triangle-list', cullMode: 'none' }, depthStencil: { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'less', depthBias: 2, depthBiasSlopeScale: 2.2 } });
  const carBGL = device.createBindGroupLayout({ entries: [{ binding: 0, visibility: V | Fr, buffer: {} }] });
  const mkCar = () => { const CU = [0, 1, 2, 3, 4].map(() => new Float32Array(280)), buf = CU.map(a => device.createBuffer({ size: a.byteLength, usage: U.UNIFORM | U.COPY_DST })), bg = buf.map(b => device.createBindGroup({ layout: carBGL, entries: [{ binding: 0, resource: { buffer: b } }] })); return { CU, buf, bg }; };
  const CARS = Array.from({ length: 10 }, mkCar), RIVAL_TINT = [1.0, 0.1, 0.07];   // player, rival / ghost
  const setSlot = (S, M) => { if (S.M === M) return; S.M = M; M.info.mats.forEach((m, i) => { if (i < 64) for (const a of S.CU) a.set([m.rough, m.metal, m.emis, m.kind], 24 + i * 4); }); };
  const carMod = device.createShaderModule({ code: KC(COMMON) + CAR }); await check(carMod, 'car');
  const carVB = [{ arrayStride: 40, attributes: [at(0, 0, 'float32x3'), at(1, 12, 'float32x3'), at(2, 24, 'float32x3'), at(3, 36, 'float32')] }];
  const carPipe = device.createRenderPipeline({ layout: device.createPipelineLayout({ bindGroupLayouts: [bgl, carBGL] }), vertex: { module: carMod, entryPoint: 'vsCar', buffers: carVB }, fragment: { module: carMod, entryPoint: 'fsCar', targets: [{ format: HDR }] }, primitive: { topology: 'triangle-list', cullMode: 'none' }, depthStencil: { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'greater' }, multisample: { count: MS } });
  const carShadowPipe = device.createRenderPipeline({ layout: device.createPipelineLayout({ bindGroupLayouts: [sbgl, carBGL] }), vertex: { module: smod, entryPoint: 'vsCar', buffers: [{ arrayStride: 40, attributes: [at(0, 0, 'float32x3')] }] }, primitive: { topology: 'triangle-list', cullMode: 'none' }, depthStencil: { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'less', depthBias: 2, depthBiasSlopeScale: 2.2 } });
  const PS = { stat: mkS('vsStatic', VB.statS), terr: mkS('vsTerrain', VB.terr), tree: mkS('vsTree', VB.treeS, 'fsTree'), imp: mkS('vsImp', VB.imp, 'fsImp') };

  // ---------- impostor atlas bake ----------
  {
    const bbgl = device.createBindGroupLayout({ entries: [{ binding: 0, visibility: V | Fr, buffer: {} }] });
    const pipe = device.createRenderPipeline({ layout: device.createPipelineLayout({ bindGroupLayouts: [bgl, bbgl] }), vertex: { module: bmod, entryPoint: 'vsBake', buffers: VB.tree.slice(0, 1) }, fragment: { module: bmod, entryPoint: 'fsBake', targets: [{ format: 'rgba8unorm' }, { format: 'rgba8unorm' }] }, primitive: { cullMode: 'none' }, depthStencil: { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'less' }, multisample: { count: 4 } });
    const ms = () => device.createTexture({ size: [AT, AT], format: 'rgba8unorm', sampleCount: 4, usage: TU.RENDER_ATTACHMENT }), mc = ms(), mn = ms(), md = device.createTexture({ size: [AT, AT], format: 'depth32float', sampleCount: 4, usage: TU.RENDER_ATTACHMENT });
    const enc = device.createCommandEncoder();
    const ps = enc.beginRenderPass({ colorAttachments: [{ view: mc.createView(), resolveTarget: atlasC.createView({ baseMipLevel: 0, mipLevelCount: 1 }), clearValue: [0.035, 0.055, 0.025, 0], loadOp: 'clear', storeOp: 'discard' }, { view: mn.createView(), resolveTarget: atlasN.createView({ baseMipLevel: 0, mipLevelCount: 1 }), clearValue: [0.5, 0.6, 0.9, 0], loadOp: 'clear', storeOp: 'discard' }], depthStencilAttachment: { view: md.createView(), depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'discard' } });
    ps.setPipeline(pipe); ps.setBindGroup(0, BGbake);
    tmesh.slice(0, 2).forEach((m, i) => { const ub = buf(new Float32Array([m.halfW, m.H, i, 0]), U.UNIFORM); ps.setBindGroup(1, device.createBindGroup({ layout: bbgl, entries: [{ binding: 0, resource: { buffer: ub } }] })); ps.setViewport(i * AT / 2, 0, AT / 2, AT, 0, 1); ps.setVertexBuffer(0, treeVB[i]); ps.setIndexBuffer(treeIB[i], 'uint16'); ps.drawIndexed(m.idx.length); });
    ps.end(); device.queue.submit([enc.finish()]); genMips(atlasC, 'rgba8unorm', ATL); genMips(atlasN, 'rgba8unorm', ATL);
  }

  // ---------- sky bake ----------
  const skyPipe = fullPipe(kmod, 'fs', HDR), skyU = device.createBuffer({ size: 48, usage: U.UNIFORM | U.COPY_DST }), skyBG = device.createBindGroup({ layout: skyPipe.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: skyU } }] });
  const state = { fog: 0, mode: -1, view: CAP ? 'pose' : 'drive', showCar: false, t: 0, pose: 0, free: { pos: [0, 0, 0], yaw: 0, pitch: 0 }, scale: 1, hud: true, bench: null };
  let sunDir, sunCol;
  function setFog(f) { state.fog = f; try { localStorage.setItem('touge.fog', String(f)); } catch (e) { } const b = document.getElementById('bF'); if (b) b.textContent = t('Fog: {x}', { x: t(FOG[f].name) }); }
  function setMode(m) {
    if (m === state.mode) return; state.mode = m; const md = MODES[m]; sunDir = dirOf(md.az, md.el);
    const tt = sunTransmittance(sunDir); sunCol = tt.map((x, i) => x * md.I * md.tint[i]);
    device.queue.writeBuffer(skyU, 0, new Float32Array([...sunDir, md.I, ...md.tint, md.cloud, 0.82, -0.57, md.glow, 1 - md.hl]));
    const enc = device.createCommandEncoder(), ps = enc.beginRenderPass({ colorAttachments: [{ view: skyT.createView({ baseMipLevel: 0, mipLevelCount: 1 }), loadOp: 'clear', storeOp: 'store' }] });
    ps.setPipeline(skyPipe); ps.setBindGroup(0, skyBG); ps.draw(3); ps.end(); device.queue.submit([enc.finish()]); genMips(skyT, HDR, SKYL);
  }

  // ---------- render targets ----------
  let W = 0, H = 0, IW = 0, IH = 0, RT = null;
  const downP = fullPipe(postMod, 'fsDown', HDR), upP = fullPipe(postMod, 'fsUp', HDR, { color: { srcFactor: 'one', dstFactor: 'one' }, alpha: { srcFactor: 'one', dstFactor: 'one' } }), compP = fullPipe(postMod, 'fsComp', CF);
  const BL = 6;
  function alloc() {
    const iw = Math.max(64, Math.round(W * state.scale / 2) * 2), ih = Math.max(64, Math.round(H * state.scale / 2) * 2);
    if (RT && iw === IW && ih === IH) return; IW = iw; IH = ih;
    if (RT) for (const t of RT.all) t.destroy();
    const msC = device.createTexture({ size: [IW, IH], format: HDR, sampleCount: MS, usage: TU.RENDER_ATTACHMENT }), msD = device.createTexture({ size: [IW, IH], format: 'depth32float', sampleCount: MS, usage: TU.RENDER_ATTACHMENT | TU.TEXTURE_BINDING });
    const res = device.createTexture({ size: [IW, IH], format: HDR, usage: TU.RENDER_ATTACHMENT | TU.TEXTURE_BINDING }), bl = [];
    for (let i = 0; i < BL; i++) bl.push(device.createTexture({ size: [Math.max(2, IW >> (i + 1)), Math.max(2, IH >> (i + 1))], format: HDR, usage: TU.RENDER_ATTACHMENT | TU.TEXTURE_BINDING }));
    const sbg = (p, t) => device.createBindGroup({ layout: p.getBindGroupLayout(0), entries: [{ binding: 0, resource: t.createView() }, { binding: 1, resource: linS }] });
    RT = { all: [msC, msD, res, ...bl], msC: msC.createView(), msD: msD.createView(), res: res.createView(), bl: bl.map(t => t.createView()),
      down: bl.map((t, i) => sbg(downP, i ? bl[i - 1] : res)), up: bl.map(t => sbg(upP, t)), comp0: sbg(compP, res),
      comp1: device.createBindGroup({ layout: compP.getBindGroupLayout(1), entries: [{ binding: 0, resource: { buffer: frameBuf } }, { binding: 1, resource: bl[0].createView() }, { binding: 2, resource: msD.createView() }] }) };
  }
  function resize() {
    const w = +Q.get('w') || Math.min(2560, Math.round(innerWidth * devicePixelRatio)), h = +Q.get('h') || Math.round(w * innerHeight / innerWidth);
    if (w !== W || h !== H) { W = w; H = h; canvas.width = W; canvas.height = H; RT && RT.all.forEach(t => t.destroy()); RT = null; alloc(); }
  }
  resize(); addEventListener('resize', resize);

  // ---------- GPU timing ----------
  const qs = hasTS ? device.createQuerySet({ type: 'timestamp', count: 2 }) : null, qres = hasTS ? device.createBuffer({ size: 16, usage: U.QUERY_RESOLVE | U.COPY_SRC }) : null;
  const qpool = hasTS ? [0, 1, 2, 3].map(() => ({ b: device.createBuffer({ size: 16, usage: U.MAP_READ | U.COPY_DST }), busy: false })) : [];
  let gpuMs = 0, gpuEma = 0; const onGpu = [];

  // ---------- frame ----------
  let lastVP = null; const planes = new Float64Array(24);
  const sphereIn = (c, r) => { for (let i = 0; i < 6; i++) { const o = i * 4; if (planes[o] * c[0] + planes[o + 1] * c[1] + planes[o + 2] * c[2] + planes[o + 3] < -r) return false; } return true; };
  const SPLIT = [0.25, 42, 165, 620], SWITCH = 135;
  function render(cam, car = null, car2 = null, extra = []) {
    alloc(); if (car && !car.M) car = null; if (car2 && !car2.M) car2 = null; if (car) setSlot(CARS[0], car.M); if (car2) setSlot(CARS[1], car2.M);
    extra = (extra || []).filter(e => e && e.M).slice(0, 8); extra.forEach((e, k) => setSlot(CARS[2 + k], e.M));   // the rest of a street-circuit grid
    const md = MODES[state.mode], asp = W / H, fov = (cam.fov || 60) * Math.PI / 180;
    const view = M.lookAt(cam.eye, cam.tgt, cam.up || [0, 1, 0]), proj = M.persp(fov, asp, 0.25, 40000), vp = M.mul(proj, view), ivp = M.inv(vp);
    const pvp = cam.pvp || lastVP || vp; lastVP = vp;
    const fwd = v3.norm(v3.sub(cam.tgt, cam.eye)), eye = cam.eye;
    for (let i = 0; i < 4; i++) { const r3 = vp[3 + i * 4]; planes[i] = r3 + vp[i * 4]; planes[4 + i] = r3 - vp[i * 4]; planes[8 + i] = r3 + vp[1 + i * 4]; planes[12 + i] = r3 - vp[1 + i * 4]; planes[16 + i] = vp[2 + i * 4]; planes[20 + i] = r3 - vp[2 + i * 4]; }
    for (let i = 0; i < 6; i++) { const o = i * 4, l = Math.hypot(planes[o], planes[o + 1], planes[o + 2]); for (let k = 0; k < 4; k++) planes[o + k] /= l; }
    // cascades (bounding spheres, texel-snapped)
    const L = sunDir, lr = v3.norm(v3.cross([0, 1, 0], L)), lu = v3.cross(L, lr), cas = [];
    const k2 = (1 + asp * asp) * Math.tan(fov / 2) ** 2;
    for (let c = 0; c < 3; c++) {
      const n = SPLIT[c], f = SPLIT[c + 1]; let cd, rad;
      if (k2 >= (f - n) / (f + n)) { cd = f; rad = f * Math.sqrt(k2); } else { cd = 0.5 * (f + n) * (1 + k2); rad = 0.5 * Math.sqrt((f - n) ** 2 + 2 * (f * f + n * n) * k2 + (f + n) ** 2 * k2 * k2); }
      rad = Math.ceil(rad * 1.02); let C = v3.add(eye, fwd, cd); const tx = 2 * rad / SH;
      const a = Math.round(v3.dot(C, lr) / tx) * tx, b = Math.round(v3.dot(C, lu) / tx) * tx, d = v3.dot(C, L);
      C = [lr[0] * a + lu[0] * b + L[0] * d, lr[1] * a + lu[1] * b + L[1] * d, lr[2] * a + lu[2] * b + L[2] * d];
      const back = 700, lv = M.lookAt(v3.add(C, L, back), C, [0, 1, 0]), m = M.mul(M.ortho(rad, 0, back + rad), lv);
      cas.push({ m, C, rad, back });
    }
    const inCas = (c, r, k) => { const v = v3.sub(c, cas[k].C), al = v3.dot(v, L), pp = v3.dot(v, v) - al * al; return pp < (cas[k].rad + r) ** 2 && al > -(cas[k].rad + r) && al < cas[k].back + r; };
    // uniforms
    FB.set(vp, 0); FB.set(pvp, 16); FB.set(ivp, 32); for (let c = 0; c < 3; c++) FB.set(cas[c].m, 48 + c * 16);
    FB.set([...eye, state.t], 96); FB.set([...L, state.mode], 100); FB.set([...sunCol, 1 / SH], 104); FB.set(FOG[state.fog].tint || [1, 1, 1], 108); FB[111] = Math.max(md.fog, FOG[state.fog].d * Math.exp((eye[1] - 700) / 520)); const shOn = !md.hl; FB.set(shOn ? [md.exposure, SPLIT[1], SPLIT[2], SPLIT[3]] : [md.exposure, 0, 0, 0], 112); FB.set([IW, IH, 1 / IW, 1 / IH], 116);
    const hlOn = md.hl && cam.hl !== false;
    let rt = v3.norm(v3.cross(fwd, [0, 1, 0])), hb = v3.add(v3.add(eye, fwd, -1.2), [0, 1, 0], -0.7), hdir = v3.norm(v3.add(fwd, [0, 1, 0], -0.02)), hsep = 0.72;
    const fillCar = (S, car, ghost, tint) => {
      const P = car.pose, X = P.r, Y = P.u, Z = [-P.f[0], -P.f[1], -P.f[2]];
      S.CU[0].set([X[0], X[1], X[2], 0, Y[0], Y[1], Y[2], 0, Z[0], Z[1], Z[2], 0, P.p[0], P.p[1], P.p[2], 1], 0);
      const G = P.flat || P, WX = G.r, WY = G.u, WZ = [-G.f[0], -G.f[1], -G.f[2]]; // wheels stay on the road plane; only the body rolls and pitches
      S.M.info.wheels.forEach((w, i) => { const st = i < 2 ? -car.delta : 0, cs = Math.cos(st), sn = Math.sin(st), ca = Math.cos(car.spin), sa = Math.sin(car.spin);
        // wheel local = Ry(steer) * Rx(spin)
        const lx = [cs, 0, -sn], ly = [sn * sa, ca, cs * sa], lz = [sn * ca, -sa, cs * ca], col = (v) => [WX[0] * v[0] + WY[0] * v[1] + WZ[0] * v[2], WX[1] * v[0] + WY[1] * v[1] + WZ[1] * v[2], WX[2] * v[0] + WY[2] * v[1] + WZ[2] * v[2]];
        const a = col(lx), b = col(ly), c = col(lz), o = col(w.c), dz = car.wd ? car.wd[i] : 0; o[0] -= WY[0] * dz; o[1] -= WY[1] * dz; o[2] -= WY[2] * dz;   // a wheel in the gutter sits lower
        S.CU[i + 1].set([a[0], a[1], a[2], 0, b[0], b[1], b[2], 0, c[0], c[1], c[2], 0, G.p[0] + o[0], G.p[1] + o[1], G.p[2] + o[2], 1], 0); });
      S.CU.forEach((u, i) => { u.set([P.p[1], car.brake, md.hl ? 1 : 0, ghost ? 1 : 0, tint[0], tint[1], tint[2], tint[3] || 0], 16); device.queue.writeBuffer(S.buf[i], 0, u); });
    };
    const halfOf = I => [(I.bbox.hi[2] - I.bbox.lo[2]) / 2, (I.bbox.hi[0] - I.bbox.lo[0]) / 2];
    if (car) { // the car's own headlights are the night light source
      const P = car.pose, HC = car2 && car2.focus ? car2 : car, HP = HC.pose, HI = HC.M.info, hz = -HI.bbox.lo[2] - 0.05, half = halfOf(car.M.info); rt = HP.r; hsep = HI.track * 0.42; hb = v3.add(v3.add(HP.p, HP.f, hz), HP.u, 0.62); hdir = v3.norm(v3.add(HP.f, [0, 1, 0], -0.035));
      fillCar(CARS[0], car, false, car.paint ? [...car.paint, 1] : [1, 1, 1, 0]);
      FB.set([P.p[0], P.p[1], P.p[2], car.psi], 212); FB.set([half[0], half[1], car.brake, md.hl ? 1 : 0.0], 216);
    } else { FB.fill(0, 212, 220); }
    if (car2) { fillCar(CARS[1], car2, car2.ghost, car2.ghost ? [1, 1, 1] : RIVAL_TINT); if (car2.ghost) FB.fill(0, 220, 228); else { const P = car2.pose; const h2 = halfOf(car2.M.info); FB.set([P.p[0], P.p[1], P.p[2], car2.psi, h2[0], h2[1], 0, 0], 220); } } else FB.fill(0, 220, 228);
    extra.forEach((e, k) => fillCar(CARS[2 + k], e, !!e.ghost, e.tint));
    const drawCar = (ps, S = CARS[0]) => { for (let i = 0; i < 5; i++) { ps.setBindGroup(1, S.bg[i]); const cp = S.M.parts[i]; ps.setVertexBuffer(0, cp.vb); ps.setIndexBuffer(cp.ib, 'uint32'); ps.drawIndexed(cp.ni); } };
    const lam = road.lamps.map(l => ({ l, d: Math.hypot(l.p[0] - eye[0], l.p[1] - eye[1], l.p[2] - eye[2]) })).sort((a, b) => a.d - b.d).filter(x => x.d < 110).slice(0, 16);
    FB.set([...v3.add(hb, rt, -hsep), hlOn ? (car ? 14000 : 6000) : 0], 120); FB.set([...v3.add(hb, rt, hsep), lam.length], 124); FB.set([...hdir, 0], 128);
    const N = tr.N, Fm = tr.F; FB.set([N.x0, N.z0, 1 / (N.nx * N.cell), 1 / (N.nz * N.cell)], 132); FB.set([Fm.x0, Fm.z0, 1 / ((Fm.n - 1) * Fm.cell), 1 / ((Fm.n - 1) * Fm.cell)], 136);
    FB.set([md.lamp, SWITCH, cam.mb ?? 0.36, md.bloom], 140); FB.set([tmesh[0].halfW, tmesh[0].H, tmesh[1].halfW, tmesh[1].H], 144);
    lam.forEach((x, i) => FB.set([...x.l.p, (x.l.I || 1900) * (1 - Math.min(1, Math.max(0, (x.d - 85) / 25)))], 148 + i * 4));
    device.queue.writeBuffer(frameBuf, 0, FB);
    for (let c = 0; c < 3; c++) { SB[c].set(cas[c].m, 0); SB[c].set([...eye, SWITCH], 16); SB[c].set(FB.subarray(144, 148), 20); SB[c].set([...L, 0], 24); SB[c].set([N.x0, N.z0, 0, 0], 28); device.queue.writeBuffer(sBuf[c], 0, SB[c]); }
    // terrain LOD + visibility per pass
    const lodOf = ch => { const d = Math.hypot(ch.c[0] - eye[0], ch.c[2] - eye[2]) - 85; return d < 200 ? 0 : d < 520 ? 1 : d < 1150 ? 2 : 3; };
    const tDraw = [];
    for (let p = 0; p < NPASS; p++) {
      const by = [[], [], [], []];
      for (const ch of terr.chunks) if (p === 0 ? sphereIn(ch.c, ch.r) : inCas(ch.c, ch.r, p - 1)) by[lodOf(ch)].push(ch);
      let o = p * terr.chunks.length; const dl = [];
      for (let l = 0; l < 4; l++) { dl.push([o, by[l].length]); for (const ch of by[l]) { tInst[o * 4] = ch.ox; tInst[o * 4 + 1] = ch.oz; tInst[o * 4 + 2] = l; tInst[o * 4 + 3] = ch.w || 0; o++; } }
      tDraw.push(dl);
    }
    device.queue.writeBuffer(tInstBuf, 0, tInst);
    const nearFine = trees.fine.filter(f => Math.hypot(f.c[0] - eye[0], f.c[1] - eye[1], f.c[2] - eye[2]) < SWITCH + f.r);
    const drawTerr = (ps, p) => { ps.setVertexBuffer(0, patchVB); ps.setVertexBuffer(1, tInstBuf); ps.setIndexBuffer(patchIB, 'uint16'); tDraw[p].forEach(([o, n], l) => { if (n) ps.drawIndexed(terr.lods[l].count, n, terr.lods[l].first, 0, o); }); };
    const drawTreeMesh = (ps, list) => { for (const sp of [0, 1, 2]) { ps.setVertexBuffer(0, treeVB[sp]); ps.setVertexBuffer(1, instVB); ps.setIndexBuffer(treeIB[sp], 'uint16'); for (const f of list) if (f.cnt[sp]) ps.drawIndexed(tmesh[sp].idx.length, f.cnt[sp], 0, 0, f.first + (sp > 0 ? f.cnt[0] : 0) + (sp > 1 ? f.cnt[1] : 0)); } };
    const enc = device.createCommandEncoder();
    let stats = { draws: 0 };
    // shadows
    for (let c = 0; c < 3 && shOn; c++) {
      const ps = enc.beginRenderPass({ colorAttachments: [], depthStencilAttachment: { view: shadowViews[c], depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'store' }, ...(hasTS && c === 0 ? { timestampWrites: { querySet: qs, beginningOfPassWriteIndex: 0 } } : {}) });
      ps.setBindGroup(0, sBG[c]);
      ps.setPipeline(PS.terr); drawTerr(ps, c + 1);
      ps.setPipeline(PS.stat); ps.setVertexBuffer(0, roadVB); ps.setIndexBuffer(roadIB, 'uint32'); for (const ch of road.chunks) if (inCas(ch.c, ch.r, c)) ps.drawIndexed(ch.count, 1, ch.first);
      ps.setPipeline(PS.tree); drawTreeMesh(ps, nearFine.filter(f => inCas(f.c, f.r, c)));
      ps.setPipeline(PS.imp); ps.setVertexBuffer(0, instVB); for (const ch of trees.coarse) if (inCas(ch.c, ch.r, c)) ps.draw(6, ch.count, 0, ch.first);
      if (car || (car2 && !car2.ghost) || extra.length) { ps.setPipeline(carShadowPipe); if (car) drawCar(ps); if (car2 && !car2.ghost) drawCar(ps, CARS[1]); extra.forEach((e, k) => { if (!e.ghost) drawCar(ps, CARS[2 + k]); }); }
      ps.end();
    }
    // main
    {
      const ps = enc.beginRenderPass({ colorAttachments: [{ view: RT.msC, resolveTarget: RT.res, clearValue: [0, 0, 0, 1], loadOp: 'clear', storeOp: 'discard' }], depthStencilAttachment: { view: RT.msD, depthClearValue: 0, depthLoadOp: 'clear', depthStoreOp: 'store' }, ...(hasTS && !shOn ? { timestampWrites: { querySet: qs, beginningOfPassWriteIndex: 0 } } : {}) });
      ps.setBindGroup(0, BG);
      ps.setPipeline(P.stat); ps.setVertexBuffer(0, roadVB); ps.setIndexBuffer(roadIB, 'uint32');
      for (const ch of road.chunks) if (sphereIn(ch.c, ch.r)) { ps.drawIndexed(ch.count, 1, ch.first); stats.draws++; }
      if (car || car2 || extra.length) { ps.setPipeline(carPipe); if (car) drawCar(ps); if (car2) drawCar(ps, CARS[1]); extra.forEach((e, k) => drawCar(ps, CARS[2 + k])); }
      ps.setPipeline(P.tree); drawTreeMesh(ps, nearFine.filter(f => sphereIn(f.c, f.r)));
      ps.setPipeline(P.terr); drawTerr(ps, 0);
      ps.setPipeline(P.imp); ps.setVertexBuffer(0, instVB);
      const vis = trees.coarse.filter(ch => sphereIn(ch.c, ch.r)).map(ch => [ch, Math.hypot(ch.c[0] - eye[0], ch.c[2] - eye[2])]).sort((a, b) => a[1] - b[1]);
      for (const [ch] of vis) { ps.draw(6, ch.count, 0, ch.first); stats.draws++; }
      ps.setPipeline(P.far); ps.setVertexBuffer(0, farVB); ps.setIndexBuffer(farIB, 'uint32'); ps.drawIndexed(far.idx.length);
      ps.setPipeline(P.sky); ps.draw(3);
      ps.setPipeline(P.glow); ps.setVertexBuffer(0, lampVB); ps.draw(6, road.lamps.length);
      if (puffN) { ps.setPipeline(P.puff); ps.setVertexBuffer(0, puffVB); ps.draw(6, puffN); }
      ps.end();
    }
    // bloom
    for (let i = 0; i < BL; i++) { const ps = enc.beginRenderPass({ colorAttachments: [{ view: RT.bl[i], loadOp: 'clear', storeOp: 'store' }] }); ps.setPipeline(downP); ps.setBindGroup(0, RT.down[i]); ps.draw(3); ps.end(); }
    for (let i = BL - 2; i >= 0; i--) { const ps = enc.beginRenderPass({ colorAttachments: [{ view: RT.bl[i], loadOp: 'load', storeOp: 'store' }] }); ps.setPipeline(upP); ps.setBindGroup(0, RT.up[i + 1]); ps.draw(3); ps.end(); }
    {
      const ps = enc.beginRenderPass({ colorAttachments: [{ view: ctx.getCurrentTexture().createView(), loadOp: 'clear', storeOp: 'store' }], ...(hasTS ? { timestampWrites: { querySet: qs, endOfPassWriteIndex: 1 } } : {}) });
      ps.setPipeline(compP); ps.setBindGroup(0, RT.comp0); ps.setBindGroup(1, RT.comp1); ps.draw(3); ps.end();
    }
    let slot = null;
    if (hasTS) { enc.resolveQuerySet(qs, 0, 2, qres, 0); slot = qpool.find(q => !q.busy); if (slot) { enc.copyBufferToBuffer(qres, 0, slot.b, 0, 16); slot.busy = true; } }
    device.queue.submit([enc.finish()]);
    if (slot) slot.b.mapAsync(GPUMapMode.READ).then(() => { const a = new BigInt64Array(slot.b.getMappedRange()); const ms = Number(a[1] - a[0]) / 1e6; slot.b.unmap(); slot.busy = false; if (ms > 0 && ms < 1000) { gpuMs = ms; gpuEma = gpuEma ? gpuEma * 0.9 + ms * 0.1 : ms; onGpu.forEach(f => f(ms)); } });
    return stats;
  }

  // ---------- cameras ----------
  const freeCam = () => { const f = state.free, d = [Math.cos(f.pitch) * Math.sin(f.yaw), Math.sin(f.pitch), -Math.cos(f.pitch) * Math.cos(f.yaw)]; return { eye: f.pos, tgt: v3.add(f.pos, d), up: [0, 1, 0], fov: 62, hl: true }; };
  const toFree = (c) => { const d = v3.norm(v3.sub(c.tgt, c.eye)); state.free = { pos: [...c.eye], yaw: Math.atan2(d[0], -d[2]), pitch: Math.asin(d[1]) }; };
  const drive = createDrive(tr, carInfo, { headless: CAP }); drive.carId = firstCar; if (CAR_BY[Q.get('rival')]) drive.rivalId = Q.get('rival');
  const DRIVING = new Set(['drive', 'bot', 'replay']); let EVENT = null;
  // credits follow the cars on screen
  const credEl = $('carcred'); let credKey = '';
  const updateCredits = () => { const ids = [drive.carId]; const V = drive.rival; if (V && DRIVING.has(state.view) && V.carId && !ids.includes(V.carId)) ids.push(V.carId); const k = ids.join('|'); if (k === credKey) return; credKey = k; credEl.innerHTML = ids.map(id => ' · ' + creditHTML(carOf(id))).join(''); }; onLang(() => { credKey = ''; updateCredits(); });
  let paintHook = () => null;   // set by the career block (not loaded in capture mode)
  const carNow = () => { if (!(DRIVING.has(state.view) || state.showCar)) return null; const M = modelNow(drive.carId); if (!M) return null; const v = drive.view(0); return { ...v, psi: v.psi, M, paint: paintHook(drive.carId) }; };
  const fieldNow = () => { if (EVENT && DRIVING.has(state.view)) { const M = modelNow(drive.carId); return M ? drive.remoteViews(EVENT.remotes()).map(v => ({ ...v, M })) : []; } if (!DRIVING.has(state.view) || !drive.field || !drive.field.length) return []; const V = drive.rival, M = modelNow((V && V.carId) || drive.carId); return M ? drive.fieldViews().map(v => ({ ...v, M })) : []; };
  const rivalNow = () => { const V = drive.rival; if (!(DRIVING.has(state.view) && V && !V.hidden)) return null; const M = modelNow(V.carId || drive.carId); if (!M) return null; const v = drive.view(1); return { ...v, M, ghost: V.kind === 'ghost', focus: V.kind === 'bot' && !!drive.follow }; };
  // dust (dry) or spray (wet run) from each wheel in a gutter; a little dust off the verge
  function puffTick(dt, views) {
    views.forEach((v, k) => { if (!v || !v.wsurf || !v.M) return; const P = v.pose.flat || v.pose;
      v.M.info.wheels.forEach((w, i) => { const sf = v.wsurf[i], rate = sf === 1 ? 10 + v.v * 2.2 : sf >= 2 && v.v > 4 ? v.v * 0.5 : 0; if (!rate || v.v < 1.5) { puffAcc[k * 4 + i] = 0; return; }
        puffAcc[k * 4 + i] += rate * dt; const wet = sf === 1 && v.wet, side = w.c[0] > 0 ? 1 : -1;
        while (puffAcc[k * 4 + i] >= 1 && puffs.length < PUFF_MAX) { puffAcc[k * 4 + i]--; const y = w.c[1] - w.r * 0.85 - (v.wd ? v.wd[i] : 0), c = [w.c[0], y, w.c[2]];
          const p = [0, 1, 2].map(a => P.p[a] + P.r[a] * c[0] + P.u[a] * c[1] - P.f[a] * c[2]), rnd = () => Math.random() * 2 - 1, up = wet ? 1.6 + Math.random() * 2.2 : 0.6 + Math.random() * 1.2;
          const vel = [0, 1, 2].map(a => -P.f[a] * v.v * (wet ? 0.18 : 0.1) + P.u[a] * up + P.r[a] * side * (wet ? 1.4 : 0.6) + rnd() * 0.5);
          puffs.push({ p, vel, age: 0, life: wet ? 0.7 + Math.random() * 0.4 : 1.4 + Math.random() * 0.8, s0: wet ? 0.12 : 0.25, s1: wet ? 0.55 : 1.6, a: sf === 1 ? (wet ? 0.5 : 0.42) : 0.18, wet: wet ? 1 : 0 }); } }); });
    let n = 0; for (let j = puffs.length - 1; j >= 0; j--) { const q = puffs[j]; q.age += dt; if (q.age >= q.life) { puffs.splice(j, 1); continue; } const drag = Math.exp(-dt * (q.wet ? 0.8 : 2.2)); q.vel[1] -= (q.wet ? 9.8 : 0.6) * dt; for (let a = 0; a < 3; a++) { q.vel[a] *= drag; q.p[a] += q.vel[a] * dt; }
      const t = q.age / q.life; puffArr.set([q.p[0], q.p[1], q.p[2], q.s0 + (q.s1 - q.s0) * Math.sqrt(t), q.a * (1 - t) * Math.min(1, t * 8), q.wet, 0, 0], n * 8); n++; }
    puffN = n; if (n) device.queue.writeBuffer(puffVB, 0, puffArr, 0, n * 8);
  }
  // per-wheel icon (gutter amber, verge grey, damaged red) and the U debug overlay
  const SURF = ['road', 'gutter', 'verge', 'terrain'], WN = ['FL', 'FR', 'RL', 'RR']; let dbgOn = Q.has('gutdbg');
  const wEl = $('wheels'), wCells = wEl ? [...wEl.querySelectorAll('i')] : [];
  function wheelHud() {
    const c = drive.follow && drive.rival ? drive.rival.car : drive.car, show = DRIVING.has(state.view) && state.hud; wEl.style.display = show ? 'block' : 'none'; if (!show) return;
    const v = drive.crashReplay ? drive.view(0) : null, ws = v ? v.wsurf : c.wsurf;
    wCells.forEach((el, i) => { const cls = (ws[i] === 1 ? 'g' : ws[i] >= 2 ? 'v' : '') + (c.wdmg[i] ? ' d' : ''); if (el.className !== cls) el.className = cls; });
    const gd = $('gutdbg'); gd.style.display = dbgOn ? 'block' : 'none'; if (!dbgOn) return;
    const T = drive.TUNE, gl = tr.gutAt(c.s, 0), gr = tr.gutAt(c.s, 1), e = c.gutEvt;
    const rows = WN.map((n, i) => `${n}  ${SURF[ws[i]].padEnd(7)} ${(c.we[i] >= 0 ? '+' : '') + c.we[i].toFixed(2)} m  drop ${(c.wdrop[i] * 100).toFixed(0).padStart(2)} cm${c.wdmg[i] ? '  DAMAGED' : ''}`);
    gd.textContent = `GUTTER DEBUG (U)  physics on\nlateral offset = wheel centre past the asphalt edge\n${rows.join('\n')}\ncar d ${c.d.toFixed(2)} m · ${(Math.hypot(c.vx, c.vy) * 3.6).toFixed(0)} km/h · s ${c.s.toFixed(0)}\ngutter L ${gl.toFixed(2)} R ${gr.toFixed(2)} · channel +${0.12}..+${0.40} m\nbands: <${T.gutJoltKmh} jolt · <${T.gutCrashKmh} damage · crash\nlast: ${e ? `${e.kind} ${e.kmh} km/h ${WN[e.w]} at s ${e.s}` : '—'}\ncount: jolt ${c.gutN.jolt} · damage ${c.gutN.damage} · crash ${c.gutN.crash}${c.crash ? '\nCRASH' + (c.crashed ? ' (stopped)' : '') : ''}`;
  }
  let lastDt = 1 / 60;
  const camNow = () => DRIVING.has(state.view) ? drive.camera(lastDt) : state.view === 'run' ? { ...runCam(tr, state.t % RUN.T), fov: 62, hl: true } : state.view === 'pose' ? poseCam(tr, state.pose) : freeCam();
  const vpOf = (c) => M.mul(M.persp((c.fov || 60) * Math.PI / 180, W / H, 0.25, 40000), M.lookAt(c.eye, c.tgt, c.up || [0, 1, 0]));

  setMode(+Q.get('mode') || 0); setFog(Q.has('fog') ? Math.min(2, Math.max(0, +Q.get('fog') || 0)) : (() => { try { return Math.min(2, +localStorage.getItem('touge.fog') || 0); } catch (e) { return 0; } })());
  $('msg').textContent = '';
  const info = adapter.info || {}, adapterName = `${info.vendor || ''} ${info.architecture || ''}`.trim();
  window.__w = { FOG, setFog, tr, road, drive, get car() { const M = modelNow(drive.carId); return M ? M.info : null; }, models, trees: trees.total - trees.bushes, bushes: trees.bushes, lamps: road.lamps.length, adapter: adapterName, POSES, state, MODES };

  // ---------- capture hooks ----------
  const raf = () => new Promise(r => requestAnimationFrame(r));
  const shot = async (cam, mode) => { setMode(mode ?? cam.mode ?? state.mode); updateCredits(); await raf(); render(cam, cam.car === false ? null : carNow(), cam.car === false ? null : rivalNow(), cam.car === false ? [] : fieldNow()); await device.queue.onSubmittedWorkDone(); await raf(); window.__last = cam; return true; };
  window.__pose = (i, mode) => { state.showCar = false; state.view = 'pose'; state.pose = i; const c = poseCam(tr, i); return shot({ ...c, mb: 0 }, mode ?? c.mode); };
  window.__fly = (t, mode = 0) => { state.showCar = false; state.view = 'run'; state.t = t; const c = { ...runCam(tr, t), fov: 62, hl: true }, p = { ...runCam(tr, Math.max(0, t - 1 / 60)), fov: 62 }; return shot({ ...c, pvp: vpOf(p) }, mode); };
  window.__look = (e, t, mode = 0, fov = 60, hl = false) => shot({ eye: e, tgt: t, up: [0, 1, 0], fov, hl, mb: 0 }, mode);
  window.__at = (s, d = 0, h = 0) => tr.at(s, d, h);
  // car hooks: park the car on the track, or fast-forward the bot to a time and frame it with the game camera
  // gutter test hook: free drive with the car next to a gutter, angled towards it, at a set speed
  window.__gutPlace = (s, k, kmh, angDeg = 2.5, e = -0.3, thr = 0.35, keep = false) => { if (!keep) { drive.start('drive', s); state.view = 'drive'; } const q = tr.sample(s), c = drive.car, sg = k ? 1 : -1, d = sg * (q.width / 2 + e - drive.TUNE.trackHalf), p = tr.at(s, d, 0);
    Object.assign(c, { x: p[0], z: p[2], y: p[1], s, d, psi: Math.atan2(q.t[0], -q.t[2]) + sg * angDeg * Math.PI / 180, vx: kmh / 3.6, gear: kmh < 50 ? 2 : kmh < 80 ? 3 : 4 }); if (!keep) drive.snap = null; drive.touch.throttle = thr; drive.camPos = drive.camDir = null; lastVP = null; return d; };
  window.__park = (s, d = -1.6, yawDeg = 0, steer = 0) => { drive.car = newCar(tr, s, d); drive.car.psi += yawDeg * Math.PI / 180; drive.car.delta = steer; drive.mode = 'idle'; state.showCar = true; state.view = 'free'; return drive.pose().p; };
  window.__bot = async (t, mode = 0, camKind = 'chase') => {
    if (drive.mode !== 'bot' || drive.car.t > t) drive.start('bot');
    const pre = Math.max(0, Math.round((t - 1.5) * 120) - drive.car.step); drive.advance(pre); drive.camPos = null; drive.camDir = null; drive.cam = camKind;
    const n = Math.round(t * 120) - drive.car.step; for (let i = 0; i < n; i += 2) { drive.advance(2); drive.camera(1 / 60); }
    state.view = 'bot'; const c = drive.camera(1 / 60), cc = drive.car, v = [Math.sin(cc.psi) * cc.vx + Math.cos(cc.psi) * cc.vy, 0, -Math.cos(cc.psi) * cc.vx + Math.sin(cc.psi) * cc.vy];
    const prev = { ...c, eye: v3.add(c.eye, v, -1 / 60), tgt: v3.add(c.tgt, v, -1 / 60) };
    await shot({ ...c, eye: [...c.eye], pvp: vpOf(prev) }, mode); return { t: +cc.t.toFixed(2), s: +cc.s.toFixed(1), kmh: +(Math.hypot(cc.vx, cc.vy) * 3.6).toFixed(0), slip: +(cc.beta * 57.3).toFixed(0), drift: cc.drift, gear: cc.gear };
  };
  window.__botRun = () => { drive.start('bot'); drive.advance(200000); const a = drive.result(), fin = [drive.car.x, drive.car.z]; drive.replayLast(); drive.advance(200000); return { ...a, replay_dev_m: Math.hypot(drive.car.x - fin[0], drive.car.z - fin[1]), final: fin }; };
  // race hook: start a race with the bot at the wheel, fast-forward t seconds, frame it with the game camera
  window.__race = async (kind, t = 0, mode = 0, o = {}) => { if (o.course != null) drive.course = o.course; if (o.level != null) drive.level = o.level; drive.startRace(kind, { auto: true, ...o }); if (o.pace) drive.bot.pace = o.pace; state.view = 'drive'; drive.cam = o.cam || 'chase'; const n = Math.round(t * 120); drive.advance(Math.max(0, n - 180)); drive.camPos = null; drive.camDir = null; for (let i = Math.max(0, n - 180); i < n; i += 2) { drive.advance(2); drive.camera(1 / 60); } const c = drive.camera(1 / 60); await shot({ ...c, mb: 0.3 }, mode); return drive.raceInfo(); };
  window.__grab = () => { render(window.__last, window.__last.car === false ? null : carNow(), window.__last.car === false ? null : rivalNow(), window.__last.car === false ? [] : fieldNow()); return canvas.toDataURL('image/png').split(',')[1]; };
  // video capture: start a race (or a bot-vs-bot watch with o.watch) and fast-forward to t0, then __clipFrame renders one 60 fps frame
  // (2 sim steps) as JPEG with the game audio rendered offline on the clip's own clock; __clipAudio returns that audio as 16-bit WAV
  window.__clipStart = (kind, t0, mode = 0, o = {}, len = 10) => {
    if (o.course != null) drive.course = o.course; if (o.level != null) drive.level = o.level; drive.startRace(kind, { auto: true, ...o }); if (o.pace) drive.bot.pace = o.pace;
    state.view = 'drive'; drive.cam = o.cam || 'chase'; const n = Math.round(t0 * 120); drive.advance(Math.max(0, n - 240)); drive.camPos = null; drive.camDir = null;
    for (let i = Math.max(0, n - 240); i < n; i += 2) { drive.advance(2); drive.camera(1 / 60); } if (o.cam) drive.cam = o.cam;
    drive.audioOff(); window.__clipCtx = new OfflineAudioContext(2, Math.ceil((len + 0.5) * 48000), 48000); drive.audioOn(window.__clipCtx); drive.night = !!mode; window.__clipMode = mode; window.__clipI = 0;
    return drive.raceInfo();
  };
  window.__clipFrame = async (q = 0.92) => { const i = window.__clipI++; drive.audioT = i / 60; drive.advance(2); drive.audio(); const c = drive.camera(1 / 60); await shot({ ...c, mb: 0.35 }, window.__clipMode);
    return canvas.toDataURL('image/jpeg', q).split(',')[1]; };
  window.__clipCar = () => { const c = drive.car; return { t: +c.t.toFixed(2), s: +c.s.toFixed(0), kmh: +(Math.hypot(c.vx, c.vy) * 3.6).toFixed(0), slip: +(c.beta * 57.3).toFixed(0), crashed: c.crashed }; };
  window.__clipAudio = async () => { const b = await window.__clipCtx.startRendering(), L = b.getChannelData(0), R = b.getChannelData(1), n = L.length, buf = new ArrayBuffer(44 + n * 4), v = new DataView(buf);
    const ws = (o, t) => { for (let k = 0; k < t.length; k++) v.setUint8(o + k, t.charCodeAt(k)); }; ws(0, 'RIFF'); v.setUint32(4, 36 + n * 4, true); ws(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 2, true); v.setUint32(24, 48000, true); v.setUint32(28, 192000, true); v.setUint16(32, 4, true); v.setUint16(34, 16, true); ws(36, 'data'); v.setUint32(40, n * 4, true);
    for (let k = 0; k < n; k++) { v.setInt16(44 + k * 4, Math.max(-1, Math.min(1, L[k])) * 32767, true); v.setInt16(46 + k * 4, Math.max(-1, Math.min(1, R[k])) * 32767, true); }
    drive.audioOff(); const u = new Uint8Array(buf); let str = ''; for (let k = 0; k < u.length; k += 32768) str += String.fromCharCode.apply(null, u.subarray(k, k + 32768)); return btoa(str); };
  window.__ready = true;
  if (CAP) { $('hud').style.display = 'none'; $('bar').style.display = 'none'; $('pads').style.display = 'none'; canvas.style.width = W + 'px'; canvas.style.height = H + 'px'; return; }

  // ---------- interactive loop ----------
  const keys = new Set();
  const hud = createHud({ tr, drive, state, carOf, driving: () => DRIVING.has(state.view) });
  const startBench = (kind = 'bot') => { state.bench = { kind, dt: [], gpu: [], sc: [], t0: performance.now() }; if (kind === 'cam') { state.view = 'run'; state.t = 0; } else if (kind === 'vs') { drive.cam = 'chase'; drive.level = 2; drive.startRace('vs', { auto: true }); drive.race.phase = 'run'; state.view = 'drive'; } else { drive.cam = 'chase'; drive.start('bot'); state.view = 'bot'; } };
  const startDrive = (test) => { testParts = test || null; applyCar(); drive.start('drive'); state.view = 'drive'; lastVP = null; if (test) hud.say(t('TEST DRIVE · no credits or mileage'), 3); };
  const startRace = (kind, o = {}) => { testParts = null; applyCar(); if (kind === 'vs' && !o.watch && !o.rival) o = { ...o, rival: quickRival() }; drive.startRace(kind, o); state.view = 'drive'; state.bench = null; lastVP = null; };
  const CM = tr.course, isH = CM.id === 'haruna';
  const labels = () => { const C = drive.COURSES[drive.course]; $('bC').textContent = isH ? (C.id === 'full' ? t('Full 8.5 km') : t('Sprint 1.5 km')) : `${tx(CM.name)} ${C.laps ? t('{n} laps', { n: C.laps }) : t('{n} km', { n: ((C.s1 - C.s0) / 1000).toFixed(1) })}`; $('bL').textContent = t('Bot: {x}', { x: t(drive.LEVELS[drive.level].name) }); };
  // a course id as the player sees it: Haruna's 'sprint' / 'full', other courses by name (English keeps the id, as before)
  const courseLbl = id => lang() === 'en' ? id : isH ? t(id) : `${tx(CM.name)} ${tx((drive.COURSES.find(c => c.id === id) || {}).name || '')}`.trim();
  const cycle = (k) => { if (k === 'course') { const n = (drive.course + 1) % drive.COURSES.length, id = drive.COURSES[n].id; if (K.courseOpen(PF, id)) drive.course = n; else { drive.course = 0; hud.say(t('{c} · clear the {p} ladder first (Q)', { c: tx(drive.COURSES[n].name).toUpperCase(), p: courseLbl(K.COURSE_ORDER[K.COURSE_ORDER.indexOf(id) - 1]) }), 2.6); } } else drive.level = (drive.level + 1) % drive.LEVELS.length; labels(); };
  // language: the bar button and W cycle English -> 繁體中文 -> 日本語; the picker and the garage's profile tab list all three
  onLang(() => { applyStatic(); labels(); setFog(state.fog); msgLast = null; hud.relang(); if (pOpen) drawPicker(); if (gOpen) drawGarage(); if (panelOn) drive.buildPanel(panel); window.__w.lang = lang(); });
  window.__w.lang = lang(); window.__i18n = { set: setLang, get: lang, missing };
  $('bLang').onclick = () => setLang(nextLang());
  labels(); $('bT').onclick = () => startRace('ta'); $('bVs').onclick = () => startRace('vs'); const watch = () => { const R = drive.race; if (R && R.watch && R.phase !== 'done' && DRIVING.has(state.view)) { drive.follow = 1 - drive.follow; drive.camPos = null; drive.camDir = null; lastVP = null; } else startRace('vs', { watch: true }); }; $('bW').onclick = watch; $('bC').onclick = () => openPicker(); $('bL').onclick = () => cycle('level');
  const fmt = (s) => `${Math.floor(s / 60)}:${(s % 60).toFixed(2).padStart(5, '0')}`; let msgLast = '';
  const tapBtn = (id, label) => `<button class="act" data-act="${id}">${label}</button>`;
  const raceMsg = () => { const I = drive.raceInfo(); if (!DRIVING.has(state.view)) return '';
    if (drive.crashReplay) { const X = drive.crashReplay.crash; return `<div class="big">${t('CRASH')}</div><div>${t('{n} km/h into the gutter · replay at ⅓ speed', { n: X.kmh.toFixed(0) })}</div><div class="sm">${tapBtn('skip', t('Skip (Enter)'))}</div>`; }
    if (!I) return '';
    if (I.phase === 'crashed') { const r = I.result; return `<div class="big">${t('CRASHED')}</div><div>${t('gutter at {n} km/h · section {a} of {b}', { n: r.kmh.toFixed(0), a: r.section, b: r.sections })}</div><div class="sm">${tapBtn('section', t('Restart section {n} (Enter)', { n: r.section }))} ${tapBtn('retry', t('Retry from the start (G)'))}</div><div class="sm">${t('a restarted run is timed but not saved as your ghost')}</div>`; }
    if (I.phase === 'count') { const R = drive.race, L = R.ladder, rv = drive.rival, lv = I.level ? t(I.level) : '';
      const vs = I.kind === 'vs' && !I.watch ? `${L ? (L.boss ? t('BOSS') + ' ' : '') + tx(L.name) + (L.rematch ? ' ' + t('(rematch)') : '') : t('Battle · matched rival')} · ${t('rating {a} vs your {b}', { a: K.rating(rv.carId, rv.parts), b: K.rating(drive.carId, drive.parts) })} · ${t('bot {x}', { x: lv })}${L && R.level.pace != null ? ' ' + t('(set by hand: practice, ladder not counted)') : ''}` : '';
      return `<div class="big">${Math.ceil(I.count)}</div><div>${I.watch ? t('Bot vs bot · white vs red') : vs || t('Time attack') + (I.rival ? ' · ' + t('ghost on') : '')} · ${tx(I.course.name)}</div>`; }
    if (I.phase === 'run') return I.time < 0.8 ? `<div class="big">${t('GO')}</div>` : '';
    if (EVENT) return '';   // the event layer draws its own result screen
    const r = I.result, lv = r.level ? t(r.level) : '', gap = Math.abs(r.gap_m).toFixed(0), again = earnHTML() + `<div class="sm">${t('G time attack · V battle · Q ladder · Enter free drive')}</div>`;
    if (r.watch) return `<div class="big" style="color:${r.win ? '#fff' : '#ff5a4d'}">${r.win ? t('WHITE WINS') : t('RED WINS')}</div>${r.crash ? `<div>${t('white crashed')}</div>` : r.rivalCrash ? `<div>${t('red crashed')}</div>` : ''}<div>${t(r.win ? 'white {t} · ahead by {m} m' : 'white {t} · behind by {m} m', { t: fmt(r.time), m: gap })}</div><div class="sm">${t('O bot vs bot again · G time attack · V battle · Enter free drive')}</div>`;
    if (r.kind === 'vs' && r.position && !r.crash) { const ord = t(['1ST', '2ND', '3RD', '4TH', '5TH'][r.position - 1] || '{n}TH', { n: r.position }); return `<div class="big">${r.position === 1 ? t('YOU WIN') : t('{o} PLACE', { o: ord })}</div><div>${t('{o} of {n}', { o: ord, n: r.of })} · ${fmt(r.time)} · ${t('bot {x}', { x: lv })}</div>${again}`; }
    if (r.kind === 'vs') return r.crash ? `<div class="big">${t('YOU LOSE')}</div><div>${t('crashed out at {t}', { t: fmt(r.time) })} · ${t('bot {x}', { x: lv })}</div>${again}` : `<div class="big">${r.win ? t('YOU WIN') : t('YOU LOSE')}</div><div>${fmt(r.time)} · ${t(r.win ? 'ahead by {m} m' : 'behind by {m} m', { m: gap })} · ${t('bot {x}', { x: lv })}${r.rivalCrash ? ' · ' + t('the bot crashed') : ''}</div>${again}`;
    return `<div class="big">${fmt(r.time)}</div><div>${r.best == null ? t('first time set') : r.newBest ? t('NEW BEST · {d} s', { d: r.delta.toFixed(2) }) : t('best {t} · +{d} s', { t: fmt(r.best), d: r.delta.toFixed(2) })}${r.saved ? ' · ' + t('ghost saved') : ''}${r.note ? ' · ' + tx(r.note) : ''}</div>${again}`; };
  // ---------- career (career.js): profile, mileage, payouts; the rival for a quick battle is matched to your rating ----------
  const CS = { get: k => { try { return localStorage.getItem(k); } catch (e) { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); return true; } catch (e) { return false; } } };
  let PF = K.loadProfile(CS), testParts = null, odoSeen = drive.odo, saveT = 0;
  if (!CS.get(K.PROFILE_KEY)) { for (const c of K.COURSE_ORDER) { const g = drive.ghostOf(c); if (g) PF.pb[c] = g.time; } K.saveProfile(CS, PF); }   // first visit: bests from saved ghosts
  const save = () => K.saveProfile(CS, PF); addEventListener('pagehide', () => save());
  const eqOf = id => ({ ...K.carState(PF, id).eq });
  function applyCar() { drive.parts = testParts || eqOf(drive.carId); }
  const paintOf = id => { const x = K.PAINTS.find(p => p.id === K.carState(PF, id).paint); return x && x.rgb ? x.rgb : null; }; paintHook = paintOf;
  const quickRival = () => { const id = drive.rivalId || drive.carId, m = K.matchRival(id, K.rating(drive.carId, drive.parts)); return { carId: id, parts: m.parts, pace: m.pace }; };
  const fmtN = n => (+n).toLocaleString('en-US', { maximumFractionDigits: 2 });
  function settle(R) {
    const res = R.result, L = R.ladder, C = res.course, practice = !!L && R.level.pace != null, out = { credits: 0, lines: [], msgs: [] };
    if (testParts || R.auto || res.watch) return { ...out, skip: true };
    const pbNew = res.kind === 'ta' && !res.crash && !res.restarted && (PF.pb[C] == null || res.time < PF.pb[C]);
    const purse = L && !practice ? L.purse : Math.round(K.QUICK_PURSE[C] * K.LEVEL_K[R.level.name]);
    Object.assign(out, K.payout({ ...res, newBest: pbNew }, { purse }), { msgs: [] });
    if (pbNew) PF.pb[C] = res.time;
    if (L && res.win) {
      if (practice) out.msgs.push(['practice: the bot level was set by hand (J), so the ladder does not count it']);
      else { const first = !(PF.ladder[C][L.i] > 0); PF.ladder[C][L.i] = (PF.ladder[C][L.i] | 0) + 1; const nx = K.nextRung(PF, C);
        out.msgs.push(first ? (nx < 5 ? ['{a} beaten · next: {b}', { a: L.name, b: K.LADDER[C][nx].name }] : ['{a} beaten', { a: L.name }]) : ['rematch won (+{n}%)', { n: K.REMATCH.bonus * 100 }]);
        if (first && L.boss) { out.msgs.push(['{cU} LADDER CLEARED', { cU: courseLbl(C) }]); const nc = K.COURSE_ORDER[K.COURSE_ORDER.indexOf(C) + 1]; if (nc) out.msgs.push(['{c} unlocked', { c: drive.COURSES.find(c => c.id === nc).name }]); const pt = K.PAINTS.find(p => p.boss === C); if (pt) out.msgs.push(['paint unlocked: {p}', { p: pt.name }]); } }
    }
    PF.races++; PF.credits += out.credits; PF.earned += out.credits;
    PF.log.push(`${new Date().toISOString().slice(0, 10)} ${res.kind === 'vs' ? (L ? L.name : 'battle') : 'time attack'} ${C}: ${out.kind || (res.crash ? 'crash' : 'no prize')} +${out.credits}`); PF.log = PF.log.slice(-12);
    save(); return out;
  }
  function careerTick(dt) {
    const d = drive.odo - odoSeen; odoSeen = drive.odo;
    if (d > 0 && !testParts) { const t0 = K.tierOf(PF.odo); PF.odo += d; const t1 = K.tierOf(PF.odo); if (t1 > t0) { const pt = K.PAINTS.find(p => p.tier === t1); hud.say(pt ? t('{x} TIER · new upgrades · paint: {p}', { x: tx(K.TIERS[t1].name).toUpperCase(), p: tx(pt.name) }) : t('{x} TIER · new upgrades', { x: tx(K.TIERS[t1].name).toUpperCase() }), 3.5); save(); } }
    const R = drive.race; if (R && R.phase === 'done' && R.result && !R.paid) R.paid = settle(R);
    if ((saveT -= dt) < 0) { saveT = 5; if (d > 0) save(); }
    window.__w.career.credits = PF.credits; window.__w.career.odo = +PF.odo.toFixed(1);
  }
  const earnHTML = () => { const p = drive.race && drive.race.paid; if (!p || p.skip) return ''; return `<div class="earn">${p.credits ? '+' + fmtN(p.credits) + ' ' + t('CR') : t('no credits')}</div>${p.lines.length ? `<div class="sm">${p.lines.map(tx).join(' · ')}</div>` : ''}${p.msgs.map(m => `<div class="sm">${tv(m)}</div>`).join('')}`; };

  // ---------- garage: cars · upgrades (stat card, before/after, buy, equip, test drive, paint) · rival ladder · profile ----------
  const gEl = $('garage'), TABS = ['cars', 'upgrades', 'ladder', 'profile']; let gOpen = false, gPick = drive.carId, gBusy = null, gFrom = null, gTab = 'cars', gSel = 0, lSel = null, gMsg = '';
  const store = (k, v) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { /* private mode */ } };
  // ---------- course picker (L): region tabs, course rows, direction / variant / race. Another course reloads the page
  // with ?course=..., so only the picked course's files are ever fetched. ----------
  for (const C of drive.COURSES) if (!isH) { K.registerCourse(C.id, { region: CM.region, length: C.s1 - C.s0 }); K.ensureCourse(PF, C.id); }
  { const want = Q.get('race') || lsGet('touge.race.' + CM.id), i = drive.COURSES.findIndex(c => c.race === want); if (i >= 0 && (isH ? K.courseOpen(PF, drive.COURSES[i].id) : true)) drive.course = i; }
  const pEl = $('picker'); let pOpen = false, pTab = CM.region || 'jp', pIdx = null, pList = null;
  const DIRN = { down: 'Downhill', up: 'Uphill', north: 'Northbound', south: 'Southbound', acw: 'Anticlockwise', out: 'Outbound' };
  const go = (id, dir, race, vr) => { store('touge.course', id); store('touge.dir.' + id, dir); if (race) store('touge.race.' + id, race); const q = new URLSearchParams(location.search); q.set('course', id); q.set('dir', dir); if (race) q.set('race', race); if (vr) q.set('var', vr); else q.delete('var'); location.search = q.toString(); };
  function drawPicker() {
    const list = (pList || []).filter(c => (c.region || 'jp') === pTab), cur = c => c.id === CM.id;
    const row = (c, k) => { const dirs = c.directions || ['down'], vars = c.variants || [null], races = c.races && c.races.length ? c.races : [{ id: 'full', name: 'Full' }];
      const btns = dirs.flatMap((d, di) => vars.flatMap(v => races.map(r => { const dir = di ? 'rev' : 'fwd', on = cur(c) && (CM.dir || 'fwd') === dir && (CM.variant_on || null) === (v && v !== vars[0] ? v : null) && drive.COURSES[drive.course].race === r.id;
        return `<button data-pc="${c.id}" data-dir="${dir}" data-race="${r.id}" data-var="${v && v !== vars[0] ? v : ''}" class="${on ? 'on' : ''}">${dirs.length > 1 ? t(DIRN[d] || d) + ' · ' : ''}${v ? t(v) + ' · ' : ''}${tx(r.name)}</button>`; })));
      return `<div class="gc ${cur(c) ? 'on' : ''}${k === pIdx ? ' on' : ''}" data-row="${k}"><div class="pc"><canvas data-map="${c.id}" width="64" height="64"></canvas><div><b>${tx(c.name)}</b>${c.variant ? `<span class="tg">${tx(c.variant)}</span>` : ''}<div class="bl">${t(c.type === 'loop' ? '{n} km lap' : '{n} km', { n: (c.length / 1000).toFixed(1) })} · ${t('{n} hairpins', { n: c.hairpins })}${c.option ? ' · ' + tx(c.option) : ''}</div></div></div><div class="gr" style="grid-column:1/3">${btns.join('')}</div></div>`; };
    pEl.innerHTML = `<div class="gw"><div class="gh">${t('CHOOSE A COURSE')}<span>${t('← → region · ↑ ↓ course · Enter go · Esc close')}</span></div><div class="gt">${REGIONS.map(r => `<button data-ptab="${r.id}" class="${r.id === pTab ? 'on' : ''}">${t(r.name).toUpperCase()}</button>`).join('')}</div><div class="gb">${pList ? (list.map(row).join('') || `<div class="bl lk">${t('No courses in this region yet.')}</div>`) : t('Loading…')}</div><div class="gr lang">${t('LANGUAGE')} ${LANGS.map(l => `<button data-lang="${l.id}" class="${l.id === lang() ? 'on' : ''}">${l.name}</button>`).join('')}</div><div class="gf"><span>${t('Ladders open by region: Japan, then USA mountain, then City.')}</span><button class="gx" data-pclose="1">${t('CLOSE')}</button></div></div>`;
    for (const cv of pEl.querySelectorAll('canvas[data-map]')) { const c = (pList || []).find(x => x.id === cv.dataset.map), g = cv.getContext('2d'); if (!c || !c.map) continue; g.strokeStyle = cur(c) ? '#FFB347' : '#e9e6dfcc'; g.lineWidth = 1.6; g.beginPath(); c.map.forEach(([x, y], i) => { const X = 6 + x * 52, Y = 6 + y * 52; if (i) g.lineTo(X, Y); else g.moveTo(X, Y); }); if (c.type === 'loop') g.closePath(); g.stroke(); }
    window.__w.picker = { open: pOpen, tab: pTab, rows: list.map(c => c.id) };
  }
  const openPicker = async () => { pOpen = true; pEl.style.display = 'flex'; drawPicker(); if (!pList) { try { pList = await (await fetch('tracks/index.json')).json(); } catch (e) { pList = []; } drawPicker(); } };
  const shutPicker = () => { pOpen = false; pEl.style.display = 'none'; if (window.__w.picker) window.__w.picker.open = false; };
  pEl.addEventListener('click', e => { const el = e.target.closest('[data-pc],[data-ptab],[data-pclose],[data-lang]'); if (!el) { if (e.target === pEl) shutPicker(); return; } const d = el.dataset;
    if (d.lang) { setLang(d.lang); return; }
    if (d.ptab) { pTab = d.ptab; pIdx = null; drawPicker(); return; } if (d.pclose) { shutPicker(); return; }
    if (d.pc === CM.id && d.dir === (CM.dir || 'fwd') && (d.var || '') === (CM.variant_on || '')) { const i = drive.COURSES.findIndex(c => c.race === d.race); if (i >= 0) { if (!K.courseOpen(PF, drive.COURSES[i].id) && isH) { shutPicker(); hud.say(t('{c} · clear the {p} ladder first (Q)', { c: tx(drive.COURSES[i].name).toUpperCase(), p: courseLbl('sprint') }), 2.6); return; } drive.course = i; store('touge.race.' + CM.id, d.race); labels(); } shutPicker(); return; }
    go(d.pc, d.dir, d.race, d.var); });
  const pickerKey = k => { const list = (pList || []).filter(c => (c.region || 'jp') === pTab);
    if (k === 'Escape' || k === 'KeyL') shutPicker();
    else if (k === 'ArrowLeft' || k === 'ArrowRight') { const i = REGIONS.findIndex(r => r.id === pTab); pTab = REGIONS[(i + (k === 'ArrowRight' ? 1 : REGIONS.length - 1)) % REGIONS.length].id; pIdx = null; drawPicker(); }
    else if (k === 'ArrowUp' || k === 'ArrowDown') { if (list.length) { pIdx = pIdx == null ? 0 : (pIdx + (k === 'ArrowDown' ? 1 : list.length - 1)) % list.length; drawPicker(); } }
    else if (k === 'Enter' && pIdx != null && list[pIdx]) { const b = pEl.querySelector(`[data-row="${pIdx}"] [data-pc]`); if (b) b.click(); } };
  const specOf = (id, parts) => { const T = drive.specFor(id, parts).T, ps = peakPS(T); return { T, ps, pr: K.rating(id, parts) }; };
  const gStats = id => { const C = carOf(id), { T, ps, pr } = specOf(id, eqOf(id)); return { T, C, ps, pr, pw: ps / T.mass, trac: T.frontDrive > 0 ? 1 : T.cgToFront / T.wheelbase, agil: T.mass / T.inertia }; };
  const onIn = (p, u) => { const e = p[u.slot] | 0; return u.lvl ? e === u.lvl : e > 0; };
  const toggled = (p, u) => { const q = { ...p }; if (onIn(q, u)) { if (u.lvl > 1) q[u.slot] = u.lvl - 1; else delete q[u.slot]; } else q[u.slot] = u.lvl || 1; return q; };
  const STAT = [['RATING', x => x.pr, '', 1], ['POWER', x => x.ps, ' PS', 1], ['WEIGHT', x => Math.round(x.T.mass), ' kg', -1], ['REDLINE', x => x.T.redline, ' rpm', 1], ['GRIP', x => +((x.T.muFront + x.T.muRear) / 2).toFixed(2), '', 1], ['BRAKES', x => +x.T.brakeDecel.toFixed(1), ' m/s²', 1]];
  const ladderRows = () => K.COURSE_ORDER.filter(c => drive.COURSES.some(x => x.id === c)).flatMap(c => [0, 1, 2, 3, 4].map(i => [c, i])).filter(([c, i]) => K.courseOpen(PF, c) && (i === K.nextRung(PF, c) || PF.ladder[c][i] > 0));
  function tabCars() {
    const S = ROSTER.map(c => gStats(c.id)), mx = k => Math.max(...S.map(x => x[k]));
    const card = x => `<div class="gc${x.C.id === gPick ? ' on' : ''}" data-car="${x.C.id}"><div><b>${t(x.C.name)}</b><span class="tg">${x.C.drive}</span></div><div class="nums">${t('rating {n}', { n: x.pr })}\n${x.ps} PS  ${Math.round(x.T.mass)} kg\n${x.T.redline} rpm</div><div class="bl">${t(x.C.blurb)}${gBusy === x.C.id ? ' · ' + t('loading…') : ''}${K.partsList(eqOf(x.C.id)).length ? ' · ' + t('{n} upgrades fitted', { n: K.partsList(eqOf(x.C.id)).length }) : ''}</div><div class="bars">${[['POWER/WEIGHT', x.pw / mx('pw')], ['TRACTION', x.trac / mx('trac')], ['AGILITY', x.agil / mx('agil')]].map(([l, v]) => `<span>${t(l)}<i><u style="width:${(v * 100).toFixed(0)}%"></u></i></span>`).join('')}</div></div>`;
    const chips = ['', ...ROSTER.map(c => c.id)].map(id => `<button data-rival="${id}" class="${(drive.rivalId || '') === id ? 'on' : ''}">${id ? t(carOf(id).name) : t('same as yours')}</button>`).join('');
    return `${S.map(card).join('')}<div class="gr">${t('QUICK BATTLE RIVAL')} ${chips}</div><div class="gn">${t('The quick-battle rival (V) gets upgrades that match your rating. Ladder rivals (Q) bring their own cars.')}</div>`;
  }
  function tabUpgrades() {
    const id = gPick, eq = eqOf(id), u = K.UPGRADES[gSel], after = toggled(eq, u), A = specOf(id, eq), B = specOf(id, after), st = K.carState(PF, id);
    const cell = ([l, f, unit, dir]) => { const a = f(A), b = f(B), d = b - a, cls = !d ? '' : (d > 0) === (dir > 0) ? 'up' : 'dn'; return `<div><span>${t(l)}</span><b>${fmtN(a)}${unit}</b>${d ? `<i class="${cls}">→ ${fmtN(b)}${unit}</i>` : '<i></i>'}</div>`; };
    const row = (x, i) => { const own = (st.own[x.slot] | 0) >= (x.lvl || 1), on = onIn(eq, x), why = own ? null : K.canBuy(PF, id, x), lock = why && !/credits/.test(why);
      const btn = own ? `<button data-eq="${x.id}" class="${on ? 'on' : ''}">${on ? t('FITTED') : t('FIT')}</button>` : why ? `<button disabled>${fmtN(x.price)} ${t('CR')}</button>` : `<button data-buy="${x.id}" class="buy">${t('BUY {n}', { n: fmtN(x.price) })}</button>`;
      return `<div class="ur${i === gSel ? ' sel' : ''}${lock ? ' lk' : ''}" data-sel="${i}"><div><b>${t(x.name)}</b><span>${t(x.desc)}${why && why !== 'owned' ? ' · ' + tx(why) : ''}</span></div>${btn}</div>`; };
    const paints = K.PAINTS.map(p => { const open = K.paintOpen(PF, p); return `<button data-paint="${p.id}" class="${st.paint === p.id ? 'on' : ''}" ${open ? '' : `disabled title="${tx(K.paintHow(p))}"`}><u style="background:${p.rgb ? `rgb(${p.rgb.map(c => Math.round(Math.pow(c, 1 / 2.2) * 255)).join(',')})` : 'linear-gradient(90deg,#eee,#888)'}"></u>${t(p.name)}${open ? '' : ' · ' + tx(K.paintHow(p))}</button>`; }).join('');
    return `<div class="sc"><div class="scn">${t(carOf(id).name)} · ${t(onIn(eq, u) ? 'without {x}' : 'with {x}', { x: t(u.name) })}</div>${STAT.map(cell).join('')}</div>
      <div class="ul">${K.UPGRADES.map(row).join('')}</div>
      <div class="gr"><button data-test="1" class="tst">${t(onIn(eq, u) ? 'TEST DRIVE WITHOUT {x}' : 'TEST DRIVE WITH {x}', { x: t(u.name).toUpperCase() })}</button><span>${t('free drive, no credits or mileage')}</span></div>
      <div class="gr pnt">${t('PAINT')} ${paints}</div>`;
  }
  function tabLadder() {
    const me = K.rating(drive.carId, eqOf(drive.carId)), manual = drive.LEVELS[drive.level].pace != null;
    const sec = c => { const open = K.courseOpen(PF, c), nx = K.nextRung(PF, c), C = drive.COURSES.find(x => x.id === c);
      const rows = [0, 1, 2, 3, 4].map(i => { const r = K.rivalFor(PF, c, i), n = PF.ladder[c][i] | 0, can = open && (i === nx || n > 0), sel = lSel && lSel[0] === c && lSel[1] === i;
        return `<div class="lr${n ? ' won' : ''}${i === nx && open ? ' nx' : ''}${can ? '' : ' lk'}${sel ? ' sel' : ''}"><div><b>${i + 1}. ${tx(r.name)}</b>${r.boss ? `<span class="tg">${t('BOSS')}</span>` : ''}<span>${t(carOf(r.car).name)} · ${t('rating {n}', { n: r.pr })} · ${t('pace {n}%', { n: Math.round(r.pace * 100) })}${n ? ' · ' + t('beaten ×{n}', { n }) : ''}</span></div><div class="pz">${fmtN(r.purse)} ${t('CR')}</div>${can ? `<button data-race="${c}:${i}" class="${n ? '' : 'buy'}">${n ? t('REMATCH') : t('RACE')}</button>` : '<button disabled>—</button>'}</div>`; }).join('');
      return `<div class="lh">${tx(C.name).toUpperCase()}<span>${open ? t('{n}/5 beaten', { n: Math.min(nx, 5) }) + (nx >= 5 ? ' · ' + t('cleared') : '') : t('locked · clear the {p} ladder', { p: courseLbl(K.COURSE_ORDER[K.COURSE_ORDER.indexOf(c) - 1]) })}</span></div>${rows}`; };
    return `<div class="gn">${t('Your {car}: rating {r}. Win 100% of the purse, close loss (within {a} s sprint / {b} s full) 50%, clear loss 25%, +20% with no wall hits. Rematches: the rival comes back stronger and pays +{n}%.', { car: t(carOf(drive.carId).name), r: me, a: K.CLOSE_S.sprint, b: K.CLOSE_S.full, n: K.REMATCH.bonus * 100 })}${manual ? ` <b class="warn">${t('Bot level is set by hand (J): ladder races are practice until it is back on Auto.')}</b>` : ''}</div>${K.COURSE_ORDER.map(sec).join('')}`;
  }
  function tabProfile() {
    const ti = K.tierOf(PF.odo), nx = K.TIERS[ti + 1], km = PF.odo / 1000, pct = nx ? (km - K.TIERS[ti].km) / (nx.km - K.TIERS[ti].km) : 1, fmt2 = x => x == null ? '—' : `${Math.floor(x / 60)}:${(x % 60).toFixed(2).padStart(5, '0')}`;
    return `<div class="pf"><div><span>${t('CREDITS')}</span><b>${fmtN(PF.credits)}</b></div><div><span>${t('EARNED')}</span><b>${fmtN(PF.earned)}</b></div><div><span>${t('RACES')}</span><b>${PF.races}</b></div><div><span>${t('MILEAGE')}</span><b>${km.toFixed(1)} km</b></div><div><span>${t('BEST SPRINT')}</span><b>${fmt2(PF.pb.sprint)}</b></div><div><span>${t('BEST FULL')}</span><b>${fmt2(PF.pb.full)}</b></div></div>
      <div class="tb">${t('{x} TIER', { x: tx(K.TIERS[ti].name).toUpperCase() })}${nx ? ' · ' + t('{n} km to {x}', { n: (nx.km - km).toFixed(1), x: tx(nx.name) }) : ' · ' + t('top tier')}<i><u style="width:${(Math.min(1, pct) * 100).toFixed(0)}%"></u></i></div>
      <div class="lg">${PF.log.slice().reverse().map(x => `<div>${tx(x)}</div>`).join('') || `<div>${t('no races yet')}</div>`}</div>
      <div class="gr lang">${t('LANGUAGE')} ${LANGS.map(l => `<button data-lang="${l.id}" class="${l.id === lang() ? 'on' : ''}">${l.name}</button>`).join('')}</div>
      <div class="gr"><button data-exp="1">${t('EXPORT PROFILE')}</button><button data-imp="1">${t('IMPORT PROFILE')}</button><button data-reset="1">${t('RESET')}</button><input id="gFile" type="file" accept="application/json,.json" style="display:none"></div>${gMsg ? `<div class="gn">${tv(gMsg)}</div>` : ''}<div class="gn">${t('Profile v{n}: credits, mileage, parts, paint, ladder and bests. Ghost laps stay in this browser.', { n: K.PROFILE_V })}</div>`;
  }
  function drawGarage() {
    const P = carOf(gPick), tier = K.tierOf(PF.odo), body = { cars: tabCars, upgrades: tabUpgrades, ladder: tabLadder, profile: tabProfile }[gTab]();
    const hint = t({ cars: '↑ ↓ car · Enter drive', upgrades: '↑ ↓ part · Enter buy / fit · Space test drive', ladder: '↑ ↓ rival · Enter race', profile: '' }[gTab]);
    gEl.innerHTML = `<div class="gw"><div class="gh">${t('GARAGE')}<span>${fmtN(PF.credits)} ${t('CR')} · ${(PF.odo / 1000).toFixed(1)} km · ${tx(K.TIERS[tier].name)}</span></div><div class="gt">${TABS.map(x => `<button data-tab="${x}" class="${x === gTab ? 'on' : ''}">${t(x.toUpperCase())}</button>`).join('')}<span>${t('← → tabs')}${hint ? ' · ' + hint : ''} · ${t('Esc close')}</span></div><div class="gb">${body}</div><div class="gf"><span>${creditHTML(P)}</span><button class="gx" data-go="1">${t('DRIVE')}</button></div></div>`;
    window.__w.garage = { open: gOpen, tab: gTab, pick: gPick, car: drive.carId, rival: drive.rivalId, busy: gBusy, sel: gSel, cards: ROSTER.map(c => { const x = gStats(c.id); return { id: c.id, name: c.name, ps: x.ps, kg: Math.round(x.T.mass), drive: c.drive, pr: x.pr }; }) };
  }
  const pickCar = id => { if (!CAR_BY[id]) return Promise.resolve(); gPick = id; gBusy = modelNow(id) ? null : id; drawGarage();
    return loadModel(id).then(() => { if (gPick !== id) return; gBusy = null; drive.carId = id; store('touge.car', id); applyCar(); drawGarage(); }).catch(() => { gBusy = null; drawGarage(); }); };
  const openGarage = (tab = 'cars') => { gOpen = true; gTab = tab; gFrom = drive.carId; gPick = drive.carId; gMsg = ''; gEl.style.display = 'flex'; if (tab === 'ladder') { const L = ladderRows(); lSel = L.find(([c, i]) => i === K.nextRung(PF, c)) || L[0] || null; } drawGarage(); };
  const shutGarage = (go) => { gOpen = false; gEl.style.display = 'none'; window.__w.garage.open = false; if (go || (gFrom !== drive.carId && DRIVING.has(state.view))) startDrive(); };
  const rowAct = (u) => { const own = (K.carState(PF, gPick).own[u.slot] | 0) >= (u.lvl || 1);
    const why = own ? K.equip(PF, gPick, u, !K.isOn(PF, gPick, u)) : K.buy(PF, gPick, u); if (why) hud.say(tx(why).toUpperCase(), 2); else { save(); applyCar(); if (!own) hud.say(t('{x} FITTED', { x: t(u.name).toUpperCase() }), 2); } drawGarage(); };
  const testDrive = () => { const u = K.UPGRADES[gSel], p = toggled(eqOf(gPick), u); drive.carId = gPick; gOpen = false; gEl.style.display = 'none'; startDrive(p); };
  async function raceLadder(c, i) { if (!K.courseOpen(PF, c)) return; const r = K.rivalFor(PF, c, i); try { await loadModel(r.car); } catch (e) { /* race without the model */ }
    drive.course = drive.COURSES.findIndex(x => x.id === c); labels(); gOpen = false; gEl.style.display = 'none';
    startRace('vs', { rival: { carId: r.car, parts: r.parts, pace: r.pace, name: r.name, i, course: c, rematch: r.rematch, purse: r.purse, boss: !!r.boss } }); }
  function garageKey(e) {
    const k = e.code, dn = k === 'ArrowDown';
    if (k === 'ArrowLeft' || k === 'ArrowRight') { gTab = TABS[(TABS.indexOf(gTab) + (k === 'ArrowRight' ? 1 : TABS.length - 1)) % TABS.length]; if (gTab === 'ladder' && !lSel) lSel = ladderRows()[0] || null; drawGarage(); }
    else if (k === 'ArrowDown' || k === 'ArrowUp') {
      if (gTab === 'cars') { const i = ROSTER.findIndex(c => c.id === gPick), n = ROSTER.length; pickCar(ROSTER[(i + (dn ? 1 : n - 1)) % n].id); }
      else if (gTab === 'upgrades') { gSel = (gSel + (dn ? 1 : K.UPGRADES.length - 1)) % K.UPGRADES.length; drawGarage(); }
      else if (gTab === 'ladder') { const L = ladderRows(); if (L.length) { const j = L.findIndex(([c, i]) => lSel && c === lSel[0] && i === lSel[1]); lSel = L[(j + (dn ? 1 : L.length - 1) + L.length) % L.length]; drawGarage(); } }
    }
    else if (k === 'Enter') { if (gTab === 'upgrades') rowAct(K.UPGRADES[gSel]); else if (gTab === 'ladder') { if (lSel) raceLadder(lSel[0], lSel[1]); } else if (!gBusy) shutGarage(true); }
    else if (k === 'Space' && gTab === 'upgrades') testDrive();
    else if (k === 'Escape' || k === 'KeyI' || k === 'KeyQ') shutGarage(false);
  }
  gEl.addEventListener('click', e => { const el = e.target.closest('[data-car],[data-rival],[data-go],[data-tab],[data-sel],[data-buy],[data-eq],[data-paint],[data-test],[data-race],[data-exp],[data-imp],[data-reset],[data-lang]'); if (!el) { if (e.target === gEl) shutGarage(false); return; }
    const d = el.dataset;
    if (d.tab) { gTab = d.tab; gMsg = ''; if (gTab === 'ladder' && !lSel) lSel = ladderRows()[0] || null; drawGarage(); }
    else if (d.car) pickCar(d.car);
    else if (d.rival != null) { drive.rivalId = d.rival || null; store('touge.rival', drive.rivalId); drawGarage(); }
    else if (d.go) { if (!gBusy) shutGarage(true); }
    else if (d.buy || d.eq) { const u = K.UPG[d.buy || d.eq]; gSel = K.UPGRADES.indexOf(u); rowAct(u); }
    else if (d.sel != null) { gSel = +d.sel; drawGarage(); }
    else if (d.paint) { K.carState(PF, gPick).paint = d.paint; save(); drawGarage(); }
    else if (d.test) testDrive();
    else if (d.race) { const [c, i] = d.race.split(':'); raceLadder(c, +i); }
    else if (d.exp) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([K.exportProfile(PF)], { type: 'application/json' })); a.download = 'touge-profile.json'; a.click(); gMsg = ['Profile exported as touge-profile.json.']; drawGarage(); }
    else if (d.imp) gEl.querySelector('#gFile').click();
    else if (d.reset) { if (confirm(t('Reset the profile? Credits, parts, paint, mileage and ladder progress are lost. Export first to keep a copy.'))) { PF = K.newProfile(); save(); applyCar(); gMsg = ['Profile reset.']; drawGarage(); } }
    else if (d.lang) { setLang(d.lang); }
  });
  gEl.addEventListener('change', async e => { if (e.target.id !== 'gFile' || !e.target.files[0]) return; try { PF = K.importProfile(await e.target.files[0].text()); save(); applyCar(); gMsg = ['Profile imported: {c} CR, {k} km.', { c: fmtN(PF.credits), k: (PF.odo / 1000).toFixed(1) }]; } catch (err) { gMsg = ['Import failed: {e}', { e: err.message }]; } drawGarage(); });
  try { const r = localStorage.getItem('touge.rival'); if (CAR_BY[r] && !drive.rivalId) drive.rivalId = r; } catch (e) { /* private mode */ }
  $('bCar').onclick = () => gOpen ? shutGarage(false) : openGarage('cars'); $('bQ').onclick = () => gOpen ? shutGarage(false) : openGarage('ladder');
  window.__garage = { open: openGarage, close: shutGarage, pick: pickCar, key: code => garageKey({ code }) };
  window.__w.career = { K, get P() { return PF; }, save, reload: () => { PF = K.loadProfile(CS); applyCar(); }, race: raceLadder, quickRival, get test() { return testParts; }, testDrive, rowAct, credits: PF.credits, odo: 0 };
  applyCar();
  const panel = $('panel'); let panelOn = false;
  $('msg').addEventListener('click', (e) => { const a = e.target.dataset && e.target.dataset.act; if (a === 'skip') drive.skipReplay(); else if (a === 'section') drive.restartSection(); else if (a === 'retry') startRace('ta'); });
  const gesture = () => drive.audioOn(); addEventListener('keydown', gesture, { once: true }); addEventListener('pointerdown', gesture, { once: true });
  addEventListener('keydown', e => {
    if (EVENT) return;   // Haruna Cup: the event layer owns the keys (left / right / down, Enter)
    if (gOpen) { if (!(e.target && e.target.tagName === 'INPUT')) { garageKey(e); e.preventDefault(); } return; }
    if (pOpen) { pickerKey(e.code === 'Enter' || e.code === 'Escape' || e.code.startsWith('Arrow') || e.code === 'KeyL' ? e.code : ''); e.preventDefault(); return; }
    if (e.code === 'KeyI' && !(e.target && e.target.tagName === 'INPUT')) { openGarage('cars'); return; }
    if (e.code === 'KeyQ' && state.view !== 'free' && !(e.target && e.target.tagName === 'INPUT')) { openGarage('ladder'); return; }
    keys.add(e.code);
    if (e.target && e.target.tagName === 'INPUT') return;
    if (e.code >= 'Digit1' && e.code <= 'Digit6') { state.showCar = false; state.view = 'pose'; state.pose = +e.code[5] - 1; setMode(POSES[state.pose].mode); lastVP = null; }
    if (e.code === 'KeyN') { if (e.shiftKey) setFog((state.fog + 1) % FOG.length); else setMode(1 - state.mode); }
    if (e.code === 'KeyR') { state.showCar = false; state.view = 'run'; }
    if (e.code === 'Enter') { if (!drive.skipReplay() && !drive.restartSection()) startDrive(); }
    if (e.code === 'KeyU') dbgOn = !dbgOn;
    if (e.code === 'KeyW' && state.view !== 'free') setLang(nextLang());
    if (e.code === 'KeyG') startRace('ta');
    if (e.code === 'KeyV') startRace('vs');
    if (e.code === 'KeyO') watch();
    if (e.code === 'KeyL') openPicker();
    if (e.code === 'KeyJ') cycle('level');
    if (e.code === 'KeyC') drive.nextCam();
    if (e.code === 'KeyM') drive.auto = !drive.auto;
    if (e.code === 'KeyP' && drive.rec.length) { drive.replayLast(); state.view = 'replay'; }
    if (e.code === 'KeyK') drive.mute = !drive.mute;
    if (e.code === 'KeyY') hud.toggleMap();
    if (e.code === 'KeyE' && DRIVING.has(state.view)) hud.toggleGuide();
    if (e.code === 'KeyT') { panelOn = !panelOn; panel.style.display = panelOn ? 'block' : 'none'; if (panelOn) drive.buildPanel(panel); }
    if (e.code === 'KeyF') { toFree(camNow()); state.view = 'free'; }
    if (e.code === 'KeyB') startBench(e.shiftKey ? 'cam' : 'bot');
    if (e.code === 'KeyH') { hud.cycle(); $('hud').style.display = state.hud ? '' : 'none'; }
  });
  addEventListener('keyup', e => keys.delete(e.code));
  let drag = null;
  canvas.addEventListener('pointerdown', e => { if (DRIVING.has(state.view)) return; if (state.view !== 'free') { toFree(camNow()); state.view = 'free'; } drag = [e.clientX, e.clientY]; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointermove', e => { if (!drag) return; state.free.yaw += (e.clientX - drag[0]) * 0.004; state.free.pitch = Math.max(-1.5, Math.min(1.5, state.free.pitch - (e.clientY - drag[1]) * 0.004)); drag = [e.clientX, e.clientY]; });
  canvas.addEventListener('pointerup', () => drag = null);
  $('bN').onclick = () => setMode(1 - state.mode); $('bF').onclick = () => setFog((state.fog + 1) % FOG.length);
  $('bV').onclick = () => { state.view = 'pose'; state.pose = (state.pose + 1) % 6; setMode(POSES[state.pose].mode); lastVP = null; };
  $('bR').onclick = () => { state.showCar = false; state.view = 'run'; };
  $('bD').onclick = () => startDrive(); $('bG').onclick = () => hud.toggleGuide(); $('bB').onclick = () => startBench('bot');
  for (const [id, fn] of [['pL', v => drive.touch.steer = -v], ['pR', v => drive.touch.steer = v], ['pG', v => drive.touch.throttle = v], ['pS', v => drive.touch.brake = v]]) { const el = $(id); el.addEventListener('pointerdown', e => { e.preventDefault(); fn(1); el.setPointerCapture(e.pointerId); }); el.addEventListener('pointerup', () => fn(0)); el.addEventListener('pointercancel', () => fn(0)); }
  onGpu.push(ms => { if (state.bench) state.bench.gpu.push(ms); });
  const SCALES = [1, 0.9, 0.8, 0.7, 0.6, 0.5]; let si = 0, hold = 0, last = performance.now(), fpsEma = 60, hudT = 0;
  if (Q.has('scale')) { si = -1; state.scale = +Q.get('scale'); }
  function tick(now) {
    const dt = Math.min(0.1, (now - last) / 1000); last = now; fpsEma = fpsEma * 0.95 + (1 / Math.max(dt, 1e-3)) * 0.05;
    if (state.view === 'run') state.t += dt;
    lastDt = dt; { const M = modelNow(drive.carId); if (M) drive.carInfo = M.info; } updateCredits(); if (DRIVING.has(state.view)) { drive.update(dt); drive.night = state.mode === 1; drive.audio(); if (state.view === 'replay' && drive.mode === 'idle') state.view = 'drive'; }
    if (state.view === 'free') {
      const f = state.free, sp = (keys.has('ShiftLeft') ? 90 : 18) * dt, d = [Math.sin(f.yaw), 0, -Math.cos(f.yaw)], r = [Math.cos(f.yaw), 0, Math.sin(f.yaw)];
      const mv = (v, k) => { f.pos = v3.add(f.pos, v, k); };
      if (keys.has('KeyW')) mv([d[0] * Math.cos(f.pitch), Math.sin(f.pitch), d[2] * Math.cos(f.pitch)], sp); if (keys.has('KeyS')) mv([d[0] * Math.cos(f.pitch), Math.sin(f.pitch), d[2] * Math.cos(f.pitch)], -sp);
      if (keys.has('KeyD')) mv(r, sp); if (keys.has('KeyA')) mv(r, -sp); if (keys.has('KeyE')) mv([0, 1, 0], sp); if (keys.has('KeyQ')) mv([0, 1, 0], -sp);
      f.pos[1] = Math.max(f.pos[1], tr.height(f.pos[0], f.pos[2]) + 0.8);
    }
    // dynamic resolution from GPU time (falls back to frame time without timestamp queries)
    if (si >= 0) {
      const load = hasTS ? gpuEma : 1000 / fpsEma * 0.8; hold -= dt;
      if (hold <= 0) { if (load > 14.0 && si < SCALES.length - 1) { si++; hold = 0.6; gpuEma *= 0.9; } else if (load < 11.8 && si > 0) { si--; hold = 2; gpuEma *= 1.08; } }
      state.scale = SCALES[si];
    }
    const cam = camNow(); if (drive.cut) { drive.cut = false; lastVP = null; } const cv = carNow(), rv = rivalNow(); puffTick(drive.crashReplay ? dt * drive.crashReplay.slow : dt, [cv, rv]); render(cam, cv, rv, fieldNow()); wheelHud();
    window.__w.gut = { car: { wsurf: drive.car.wsurf.slice(), we: drive.car.we.map(x => +x.toFixed(3)), wdrop: drive.car.wdrop.slice(), wdmg: drive.car.wdmg.slice(), evt: drive.car.gutEvt, n: drive.car.gutN, crash: drive.car.crash, crashed: drive.car.crashed }, puffs: puffN, shake: +drive.shake.toFixed(3), rumble: drive.rumble || 0, replay: !!drive.crashReplay, audio: drive.audioState(), dbg: dbgOn ? $('gutdbg').textContent : null, wheelCls: wCells.map(e => e.className) };
    careerTick(dt); hud.frame(dt, DRIVING.has(state.view) ? vpOf(cam) : null); if (EVENT) EVENT.frame(dt, vpOf(cam), W, H);
    { const m = raceMsg(); if (m !== msgLast) { $('msg').innerHTML = m; msgLast = m; $('msg').style.paddingBottom = drive.crashReplay ? (innerWidth < 600 ? '44vh' : '58vh') : drive.race && (drive.race.phase === 'done' || drive.race.phase === 'crashed') ? (innerWidth < 600 ? '26vh' : '46vh') : ''; } }   // the result sits above the car the camera circles
    const b = state.bench;
    if (b) {
      b.dt.push(dt * 1000); b.sc.push(state.scale);
      if (b.kind === 'cam' ? state.t >= RUN.T : b.kind === 'vs' ? (!drive.race || drive.race.finish != null) : (drive.car.done || drive.car.t > 600)) {
        const st = a => { const s = [...a].sort((x, y) => x - y); return { avg: +(s.reduce((x, y) => x + y, 0) / s.length).toFixed(2), p99: +s[Math.floor(s.length * 0.99)].toFixed(2), max: +s[s.length - 1].toFixed(2) }; };
        const d = b.dt.slice(5), perf = { res: `${W}x${H}`, mode: MODES[state.mode].name, frames: d.length, fps: +(1000 / st(d).avg).toFixed(1), frame_ms: st(d), gpu_ms: b.gpu.length ? st(b.gpu) : null, scale: { avg: +(b.sc.reduce((x, y) => x + y, 0) / b.sc.length).toFixed(3), min: Math.min(...b.sc) }, trees: trees.total - trees.bushes, adapter: adapterName, run: b.kind, ...(b.kind === 'bot' ? { bot: drive.result() } : {}), ...(b.kind === 'vs' ? { race: drive.race && drive.race.result } : {}) };
        log('PERF ' + JSON.stringify(perf)); window.__perf = perf; $('perf').textContent = 'PERF ' + JSON.stringify(perf); state.bench = null;
      }
    }
    if ((hudT -= dt) < 0) { hudT = 0.25; $('stat').textContent = `${t(MODES[state.mode].name)} · ${t(state.view)}${state.view === 'pose' ? ' ' + (state.pose + 1) + ' ' + POSES[state.pose].name : ''} · ${fpsEma.toFixed(0)} fps · gpu ${gpuEma.toFixed(1)} ms · ${IW}×${IH} (${Math.round(state.scale * 100)}%)${state.bench ? ' · BENCH ' + state.t.toFixed(0) + ' s' : ''}`; }
    requestAnimationFrame(tick);
  }
  if (BENCH) startBench(['cam', 'vs'].includes(Q.get('bench')) ? Q.get('bench') : 'bot'); else { drive.course = raceIndex(drive, EC); EVENT = createEvent({ drive, state, tr, hud, startRace, fmt, course: EC, courses: EVENT_COURSES }); window.__event = EVENT; }
  // a fresh visit (no ?course in the address) starts at the course picker, so the player chooses where to drive first
  if (!EVENT && !Q.get('course') && !CAP && !BENCH) openPicker();
  requestAnimationFrame(tick);
}
main().catch(e => { console.error(e.stack || e); const m = document.getElementById('msg'); if (m) m.textContent = String(e); });
