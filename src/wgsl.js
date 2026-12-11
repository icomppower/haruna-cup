// All WGSL. COMMON is prepended to every scene module.
export const FRAME_STRUCT = /* wgsl */`
struct Frame {
  vp: mat4x4f, pvp: mat4x4f, ivp: mat4x4f,
  cas: array<mat4x4f, 3>,
  cam: vec4f,      // eye, time
  sun: vec4f,      // dir to key light, night flag
  sunCol: vec4f,   // radiance, shadow map texel
  fogCol: vec4f,   // tint, density
  misc: vec4f,     // exposure, cascade far x3
  res: vec4f,      // internal w,h,1/w,1/h
  hl0: vec4f,      // headlight L pos, intensity
  hl1: vec4f,      // headlight R pos, lamp count
  hlDir: vec4f,
  nearR: vec4f,    // x0,z0,1/nx/cell,1/nz/cell
  farR: vec4f,     // x0,z0,1/size,1/size
  misc2: vec4f,    // lamp intensity, mesh/impostor switch distance, motion blur, bloom
  treeDim: vec4f,  // halfW0,H0,halfW1,H1
  lamps: array<vec4f, 16>,
  carA: vec4f,     // car position, yaw
  carB: vec4f,     // half length, half width, brake light, lights on
  carC: vec4f,     // second car position, yaw
  carD: vec4f,     // second car half length, half width
}`;
export const COMMON = /* wgsl */`
diagnostic(off, derivative_uniformity);
const KIT_CENTRE: i32 = 0;   // replaced per course by app.js (locale kit): 0 JP, 1 US double yellow, 2 none
const KIT_CITY: bool = false;   // replaced per course by app.js: street circuit (paved ground, white LED floodlights)
${FRAME_STRUCT}
@group(0) @binding(0) var<uniform> F: Frame;
@group(0) @binding(1) var shadowT: texture_depth_2d_array;
@group(0) @binding(2) var shadowS: sampler_comparison;
@group(0) @binding(3) var skyT: texture_2d<f32>;
@group(0) @binding(4) var skyS: sampler;
@group(0) @binding(5) var noiseT: texture_2d<f32>;
@group(0) @binding(6) var repS: sampler;
@group(0) @binding(7) var nrmT: texture_2d<f32>;
@group(0) @binding(8) var heightT: texture_2d_array<f32>;
@group(0) @binding(9) var photoT: texture_2d<f32>;
@group(0) @binding(10) var atlasC: texture_2d<f32>;
@group(0) @binding(11) var atlasN: texture_2d<f32>;
@group(0) @binding(12) var clampS: sampler;
@group(0) @binding(13) var branchT: texture_2d<f32>;
const PI = 3.14159265;
const SODIUM = vec3f(1.0, 0.56, 0.20);
const HLCOL = vec3f(1.0, 0.93, 0.80);
fn sat(x: f32) -> f32 { return clamp(x, 0.0, 1.0); }
fn nz(p: vec2f) -> vec4f { return textureSample(noiseT, repS, p); }
fn h4(n: f32) -> vec4f { return fract(sin(vec4f(n * 12.9898, n * 78.233, n * 37.719, n * 93.989)) * 43758.5453); }
fn h21(p: vec2f) -> f32 { return fract(sin(dot(p, vec2f(127.1, 311.7))) * 43758.5453); }
fn skyUV(d: vec3f) -> vec2f { return vec2f(atan2(d.z, d.x) / (2.0 * PI) + 0.5, acos(clamp(d.y, -1.0, 1.0)) / PI); }
fn skyLod(d: vec3f, lod: f32) -> vec3f { return textureSampleLevel(skyT, skyS, skyUV(d), lod).rgb; }

fn carOcc1(wp: vec3f, A: vec4f, B: vec4f) -> f32 {
  let d = wp.xz - A.xz; let sn = sin(A.w); let cs = cos(A.w);
  let l = vec2f(d.x * cs + d.y * sn, d.x * sn - d.y * cs);            // x right, y forward
  let q = abs(l) - B.yx + vec2f(0.12, 0.12);
  let sd = length(max(q, vec2f(0.0))) + min(max(q.x, q.y), 0.0);
  let core = 1.0 - smoothstep(-0.3, 0.12, sd); let soft = 1.0 - smoothstep(0.0, 1.1, sd);
  return 1.0 - (0.78 * core + 0.2 * soft) * (1.0 - smoothstep(0.12, 0.4, wp.y - A.y));
}
fn carOcc(wp: vec3f) -> f32 {
  var o = 1.0;
  if (F.carB.x > 0.0) { o = carOcc1(wp, F.carA, F.carB); }
  if (F.carD.x > 0.0) { o = min(o, carOcc1(wp, F.carC, F.carD)); }
  return o;
}
struct Surf { alb: vec3f, rough: f32, f0: f32, ao: f32, retro: f32, trans: f32, lamp: f32 }
fn surf(alb: vec3f, rough: f32) -> Surf { return Surf(alb, rough, 0.04, 1.0, 0.0, 0.0, 1.0); }

fn shadow(wp: vec3f, N: vec3f, dist: f32) -> f32 {
  let far = F.misc.yzw;
  if (dist > far.z) { return 1.0; }
  var ci = 0; var bs = 0.06;
  if (dist > far.x) { ci = 1; bs = 0.2; }
  if (dist > far.y) { ci = 2; bs = 0.7; }
  let p = F.cas[ci] * vec4f(wp + N * bs + F.sun.xyz * bs * 0.6, 1.0);
  let uv = p.xy * vec2f(0.5, -0.5) + 0.5;
  if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0 || p.z > 1.0) { return 1.0; }
  let o = F.sunCol.w; var s = 0.0;
  for (var y = -1; y <= 1; y++) { for (var x = -1; x <= 1; x++) {
    s += textureSampleCompareLevel(shadowT, shadowS, uv + vec2f(f32(x), f32(y)) * o, ci, p.z - 0.0006);
  } }
  return mix(s / 9.0, 1.0, smoothstep(far.z * 0.8, far.z, dist));
}
fn ggx(N: vec3f, V: vec3f, L: vec3f, rough: f32, f0: f32) -> f32 {
  let H = normalize(V + L); let a = max(rough * rough, 0.004); let a2 = a * a;
  let nh = sat(dot(N, H)); let nv = max(dot(N, V), 0.001); let nl = sat(dot(N, L));
  let d = a2 / (PI * pow(nh * nh * (a2 - 1.0) + 1.0, 2.0));
  let k = a * 0.5; let g = 1.0 / ((nv * (1.0 - k) + k) * (nl * (1.0 - k) + k));
  let f = f0 + (1.0 - f0) * pow(1.0 - sat(dot(V, H)), 5.0);
  return min(d * g * f * 0.25, 40.0);
}
fn headlamp(wp: vec3f, N: vec3f, V: vec3f, P: vec3f, s: Surf) -> vec3f {
  let Lv = P - wp; let d2 = dot(Lv, Lv); let L = Lv * inverseSqrt(d2);
  let D = F.hlDir.xyz; let dir = -L;
  // low beam: sharp cut-off just under the horizon, kicked up on the left (nearside, left-hand traffic),
  // hot spot right under the cut, foreground held back so the near road does not flood
  let hz = normalize(vec3f(D.x, 0.0, D.z)); let rt = vec3f(-hz.z, 0.0, hz.x);
  let hx = dot(dir, rt); let ch = dot(normalize(vec3f(dir.x, 0.0, dir.z)), hz);
  let a = -dir.y + D.y + 0.035;                                      // depression below the car's horizon (rad): the beam pitches with the body
  let aCut = 0.012 - 0.022 * smoothstep(-0.02, -0.16, hx);           // nearside kick
  let top = smoothstep(aCut - 0.007, aCut + 0.005, a);
  let prof = 0.1 + 0.9 * exp(-max(a - aCut - 0.008, 0.0) / 0.035);
  let hor = 0.3 * smoothstep(0.55, 0.93, ch) + 0.7 * smoothstep(0.9, 0.993, ch);
  let I = F.hl0.w * 0.8 * hor * mix(0.03, prof, top) / (d2 + 150.0);
  let ndl = sat(dot(N, L)) + 0.24 * sat(N.y) * sat(ch * 3.0 - 2.0) * top;
  let retro = (s.retro * 5.0 + 0.008) * pow(sat(dot(V, L)), 30.0);
  let face = smoothstep(-0.1, 0.4, dot(V, D));        // a camera looking into the beam (TV shots) must not white out the road
  // retroreflective sheeting returns light above the cut too (signs, delineators): use the beam's spill, not the cut
  let Ir = F.hl0.w * 0.8 * hor * mix(0.25, prof, top) / (d2 + 150.0);
  return HLCOL * (I * mix(1.0, 0.38, face) * (s.alb / PI * ndl + vec3f(ggx(N, V, L, s.rough, s.f0)) * ndl * (1.0 - 0.97 * face) + s.alb * s.trans * 0.02) + Ir * s.alb * retro);
}
fn lit(wp: vec3f, N: vec3f, s: Surf) -> vec3f {
  let Vv = F.cam.xyz - wp; let dist = length(Vv); let V = Vv / dist;
  let L = F.sun.xyz; let ndl = sat(dot(N, L));
  let co = carOcc(wp);
  let sh = shadow(wp, N, dist) * co;
  var c = F.sunCol.rgb * sh * (s.alb / PI * ndl + vec3f(ggx(N, V, L, s.rough, s.f0)) * ndl);
  c += F.sunCol.rgb * sh * s.alb * s.trans * (0.25 * sat(dot(-N, L)) + 0.12 * pow(sat(dot(-V, L)), 3.0));
  // sky ambient + rough reflection
  let amb = skyLod(N, 5.0) * 0.7 + skyLod(vec3f(0.0, 1.0, 0.0), 6.0) * 0.3;
  c += amb * s.alb * s.ao * co;
  let fres = s.f0 + (max(1.0 - s.rough, s.f0) - s.f0) * pow(1.0 - sat(dot(N, V)), 5.0);
  let R = reflect(-V, N);
  c += skyLod(vec3f(R.x, abs(R.y) + 0.02, R.z), 1.5 + s.rough * 5.0) * fres * s.ao * mix(0.9, 0.22, s.rough) * co;
  if (F.hl0.w > 0.0) { c += headlamp(wp, N, V, F.hl0.xyz, s) + headlamp(wp, N, V, F.hl1.xyz, s); }
  if (F.carB.x > 0.0) {
    let fw = vec3f(sin(F.carA.w), 0.0, -cos(F.carA.w)); let tp = F.carA.xyz - fw * (F.carB.x + 0.15) + vec3f(0.0, 0.62, 0.0);
    let Lv = tp - wp; let d2 = dot(Lv, Lv); let Lt = Lv * inverseSqrt(d2);
    let back = smoothstep(-0.1, 0.5, dot(-Lt, -fw));
    c += vec3f(1.0, 0.07, 0.03) * (0.35 * F.carB.w + 0.7 * F.carB.z) * back / (1.0 + d2 + 0.12 * d2 * d2) * s.alb * (sat(dot(N, Lt)) + 0.15) * 0.9;
  }
  let nl = i32(F.hl1.w);
  for (var i = 0; i < nl; i++) {
    let Lv = F.lamps[i].xyz - wp; let d2 = dot(Lv, Lv);
    if (d2 > 6400.0) { continue; }
    let Ll = Lv * inverseSqrt(d2);
    let I = F.lamps[i].w * F.misc2.x * pow(sat(Ll.y), 2.2) / (d2 + 90.0) * (1.0 - smoothstep(3600.0, 6400.0, d2));
    let nl2 = sat(dot(N, Ll));
    c += SODIUM * I * s.lamp * s.alb * (nl2 / PI + s.trans * 0.03);
  }
  return c;
}
fn fogT(wp: vec3f) -> f32 {
  let Vv = wp - F.cam.xyz; let d = length(Vv); let dir = Vv / d;
  let b = 1.0 / 520.0; let k = F.fogCol.w * exp(-(F.cam.y - 700.0) * b);
  let dy = dir.y * d * b;
  var od = k * d;
  if (abs(dy) > 1e-3) { od *= (1.0 - exp(-dy)) / dy; }
  return exp(-min(od, 30.0));
}
fn fog(c: vec3f, wp: vec3f) -> vec3f {
  let Vv = wp - F.cam.xyz; let d = length(Vv); let dir = Vv / d;
  let t = fogT(wp);
  let hd = normalize(vec3f(dir.x, 0.06 + max(dir.y, 0.0) * 0.5, dir.z));
  var fc = skyLod(hd, 4.0) * F.fogCol.rgb;
  // headlights scatter in the fog: a veil brightest down the beam (only the fog option is dense enough to show it)
  if (F.hl0.w > 0.0) { fc += HLCOL * F.hl0.w * 4.5e-6 * (0.25 + 1.4 * pow(sat(dot(dir, F.hlDir.xyz)), 10.0)) * sat((F.fogCol.w - 1e-4) / 2e-3); }
  return c * t + fc * (1.0 - t);
}

// ---------- materials ----------
fn asphalt(uv: vec2f, hw: f32, curv: f32, dist: f32, N: ptr<function, vec3f>) -> Surf {
  let d = uv.y; let ad = abs(d);
  let fade = sat(1.0 - dist / 70.0);
  let lo = nz(uv * vec2f(0.013, 0.05)); let mid = nz(uv * 0.19); let gr = nz(uv * 0.47); let fine = nz(uv * 1.53);
  var alb = vec3f(0.078, 0.076, 0.074) * (0.72 + 0.56 * lo.r) * (0.86 + 0.28 * mid.g);
  alb *= mix(1.0, 0.45 + 1.1 * gr.a * (0.5 + fine.a), fade * 0.9) * (0.9 + 0.2 * fine.b);
  var rough = 0.86;
  // polished wheel tracks
  let lc = hw * 0.5;
  let wt = exp(-pow((ad - lc - 0.82) / 0.3, 2.0)) + exp(-pow((ad - lc + 0.82) / 0.3, 2.0));
  alb *= 1.0 - 0.2 * wt; rough -= 0.05 * wt;
  // patch repairs
  let cell = floor(uv.x / 29.0); let h = h4(cell + 3.0);
  let pc = (cell + 0.2 + 0.5 * h.y) * 29.0; let pl = 1.5 + 4.0 * h.z; let pd = (h.w - 0.5) * hw * 1.1; let pw = 0.7 + 1.1 * h.x;
  let aw = fwidth(uv.x) + 0.01; let ad2 = fwidth(d) + 0.01;
  let wob = (mid.r - 0.5) * 0.12;
  let ex = pl - abs(uv.x - pc) + wob; let ey = pw - abs(d - pd) + wob;
  let inp = smoothstep(-aw - 0.05, aw + 0.05, ex) * smoothstep(-ad2 - 0.05, ad2 + 0.05, ey) * step(0.22, h.x);   // soft-edged: rolled-in, not cut
  let tone = mix(0.9, 1.07, step(0.5, h.y));
  alb = mix(alb, alb * tone * (0.85 + 0.3 * fine.a), inp);
  let seal = inp * (1.0 - smoothstep(0.01, 0.05 + aw * 0.6, min(ex, ey))) * 0.3 * smoothstep(0.35, 0.55, mid.b);
  // tar-sealed cracks
  let tn = nz(uv * vec2f(0.027, 0.12)).g; let tw = fwidth(tn) * 1.0 + 0.0016;
  let tar = (1.0 - smoothstep(tw * 0.3, tw * 1.6, abs(tn - 0.47))) * smoothstep(0.55, 0.66, lo.b + 0.2 * mid.r) * (0.45 + 0.4 * gr.b);
  let dark = max(seal, tar * 0.9);
  alb = mix(alb, alb * 0.42, dark); rough = mix(rough, 0.9, dark * 0.6);   // sealant reads darker, not black
  // red anti-slip surfacing through the hairpins
  let red = 0.0;
  alb = mix(alb, vec3f(0.15, 0.058, 0.044) * (0.6 + 0.8 * gr.a * fade + 0.4 * (1.0 - fade)) * (0.8 + 0.4 * lo.r), red * 0.86);
  // paint
  let pwr = nz(uv * vec2f(0.31, 1.7)); let chip = mix(1.0, smoothstep(0.2, 0.42, fine.b + 0.35 * pwr.r), fade);
  let wear = (0.3 + 0.7 * smoothstep(0.3, 0.6, pwr.g)) * chip;
  var ctr = 1.0 - smoothstep(0.075 - ad2 * 0.5, 0.075 + ad2 * 0.5, ad);
  if (KIT_CENTRE == 1) { ctr = 1.0 - smoothstep(0.055 - ad2 * 0.5, 0.055 + ad2 * 0.5, abs(ad - 0.12)); }
  if (KIT_CENTRE == 2) { ctr = 0.0; }
  let edge = 1.0 - smoothstep(0.075 - ad2 * 0.5, 0.075 + ad2 * 0.5, abs(ad - (hw - 0.45)));
  alb = mix(alb, vec3f(0.60, 0.37, 0.045), ctr * wear * 0.92);
  alb = mix(alb, vec3f(0.60, 0.60, 0.57), edge * wear * 0.9);
  // needles and grit collecting along the kerb
  let litter = smoothstep(hw - 0.42, hw - 0.02, ad + (mid.b - 0.5) * 0.5) * smoothstep(0.3, 0.7, lo.g + 0.3 * gr.g);
  alb = mix(alb, vec3f(0.10, 0.075, 0.045) * (0.6 + 0.8 * gr.r), litter * 0.75);
  let nn = *N; *N = normalize(nn + vec3f(gr.r - 0.5, 0.0, gr.g - 0.5) * 0.22 * fade);
  var s = surf(alb, rough); s.retro = 0.004 + (ctr + edge) * wear * 0.025; s.ao = 0.9; s.lamp = 1.0;
  return s;
}
fn nzv(vA: vec2f, vB: vec2f, w: f32, k: f32) -> vec4f { if (w < 0.01) { return nz(vA * k); } if (w > 0.99) { return nz(vB * k); } return mix(nz(vA * k), nz(vB * k), w); }
fn lat1(u: f32, v: f32) -> f32 { let g = vec2f(u, v) / 2.5; let fw = fwidth(g) + 0.01; let cl = abs(fract(g) - 0.5); return max(smoothstep(0.435 - fw.x, 0.435 + fw.x, cl.x), smoothstep(0.435 - fw.y, 0.435 + fw.y, cl.y)); }
fn terrainSurf(wp: vec3f, N: ptr<function, vec3f>, dr: f32, dist: f32, verge: f32) -> Surf {
  let n = *N; let slope = 1.0 - n.y;
  let steep = smoothstep(0.2, 0.45, slope);
  // steep faces: project on whichever fixed diagonal lies more along the face, cross-fading near 45 degrees
  let wB = smoothstep(-0.2, 0.2, abs(n.x + n.z) - abs(n.x - n.z));
  let vA = vec2f(dot(wp.xz, vec2f(0.7071, 0.7071)), wp.y * 1.2); let vB = vec2f(dot(wp.xz, vec2f(0.7071, -0.7071)), wp.y * 1.2);
  let a = mix(nz(wp.xz * 0.11), nzv(vA, vB, wB, 0.11), steep); let b = nz(wp.xz * 0.013); let c = mix(nz(wp.xz * 0.9), nzv(vA, vB, wB, 0.9), steep);
  let c2 = mix(nz(wp.xz * 0.23), nzv(vA, vB, wB, 0.23), steep);
  let near = sat(1.0 - dist / 90.0);
  var alb = mix(vec3f(0.070, 0.050, 0.032), vec3f(0.115, 0.095, 0.058), a.r) * (0.65 + 0.7 * c.a * near + 0.35 * (1.0 - near));
  let moss = smoothstep(0.5, 0.72, b.g + a.g * 0.3);
  alb = mix(alb, vec3f(0.045, 0.075, 0.028), moss * 0.55);
  let vg = max(verge, 1.0 - smoothstep(7.0, 12.0, dr + (a.b - 0.5) * 4.0));
  alb = mix(alb, mix(vec3f(0.050, 0.085, 0.024), vec3f(0.15, 0.14, 0.060), smoothstep(0.3, 0.75, c2.g * 0.6 + a.r * 0.4)) * (0.55 + 0.9 * c.b * c.a * 2.0 * near + 0.45 * (1.0 - near)), vg);
  let rk = smoothstep(0.24, 0.40, slope + (a.r - 0.5) * 0.14);
  let st = nz(vec2f(wp.y * 0.33 + a.g * 0.8, dot(wp.xz, vec2f(0.061, 0.043)))); let jn = smoothstep(0.0, 0.05, abs(c2.g - 0.5)) * smoothstep(0.0, 0.04, abs(st.b - 0.5));
  let rock = mix(vec3f(0.11, 0.10, 0.095), vec3f(0.25, 0.23, 0.20), st.r) * (0.4 + 1.1 * c.r * (0.5 + c2.a)) * mix(vec3f(1.0), vec3f(0.55, 0.8, 0.45), smoothstep(0.5, 0.75, c2.r) * 0.45) * (0.4 + 0.6 * jn);
  alb = mix(alb, rock, rk);
  // steep cuts beside the road are held by a concrete lattice frame, grass and soil in the cells
  let fr = rk * (1.0 - smoothstep(16.0, 22.0, dr)) * smoothstep(0.32, 0.42, slope);
  let lv = wp.y * 1.35;
  let beam = mix(lat1(vA.x, lv), lat1(vB.x, lv), wB) * fr;
  let cellc = mix(vec3f(0.06, 0.05, 0.035), vec3f(0.07, 0.10, 0.035), smoothstep(0.35, 0.7, c2.g + 0.3 * a.g));
  alb = mix(alb, cellc * (0.7 + 0.6 * c.a), fr * (1.0 - beam));
  alb = mix(alb, vec3f(0.34, 0.33, 0.31) * (0.75 + 0.35 * c.r) * (1.0 - 0.35 * smoothstep(0.6, 0.85, a.b)), beam);
  let puv = (wp.xz - F.farR.xy) * F.farR.zw;
  let ph = textureSample(photoT, clampS, puv).rgb;
  let phl = pow(ph, vec3f(2.2)) * 0.42 * (0.75 + 0.5 * b.r);
  let far = smoothstep(220.0, 800.0, dist);
  alb = mix(alb, phl, far);
  *N = normalize(n + vec3f(c.r - 0.5, 0.0, c.g - 0.5) * 0.55 * (1.0 - far) * near + vec3f(0.0, (st.r - 0.5) * 1.1 + (1.0 - jn) * 0.5, 0.0) * rk * near);   // ledges and joints catch a lamp
  if (KIT_CITY) {   // street circuit: paved lots and sidewalks, concrete and old asphalt, no grass
    let pv = nz(wp.xz * 0.05); let pc = nz(wp.xz * 0.7);
    alb = mix(vec3f(0.075, 0.075, 0.078), vec3f(0.16, 0.155, 0.15), smoothstep(0.35, 0.65, pv.r)) * (0.8 + 0.35 * pc.g);
    alb = mix(alb, phl * 0.8, far * 0.5);
  }
  var s = surf(alb, 0.95); s.lamp = 0.4;
  s.ao = mix(mix(mix(0.28, 1.0, max(vg, rk * 0.6)), 0.7, far), mix(0.55, 1.0, beam), fr);
  if (KIT_CITY) { s.ao = 1.0; s.rough = 0.85; }
  return s;
}
// foliage colour + coverage shared by tree mesh and the impostor bake. uv.x < -0.5 = trunk.
fn foliage(op: vec3f, uv: vec2f, tint: f32, species: f32, ao: f32) -> vec4f {
  let n1 = nz(vec2f(op.x + op.z * 0.7, op.y) * 0.35);
  if (uv.x < -0.5) {
    let an = atan2(op.z, op.x);
    let fis = nz(vec2f(an * 1.9, op.y * 0.05)); let fis2 = nz(vec2f(an * 5.0, op.y * 0.21));
    let bark = mix(vec3f(0.020, 0.016, 0.013), vec3f(0.075, 0.056, 0.042), smoothstep(0.3, 0.7, fis.r * 0.6 + fis2.g * 0.4));
    return vec4f(bark * (0.35 + 1.1 * fis2.a * fis2.b * 2.0) * (0.7 + 0.5 * n1.g), 1.0);
  }
  let t = textureSample(branchT, clampS, uv);
  var base = mix(vec3f(0.028, 0.052, 0.020), vec3f(0.050, 0.074, 0.024), sat(species));
  if (species > 1.5) { base = mix(vec3f(0.045, 0.082, 0.022), vec3f(0.15, 0.125, 0.055), smoothstep(1.06, 1.15, tint)) * (0.6 + 0.9 * uv.y); }
  let col = base * tint * (0.6 + 0.8 * n1.r) * (0.45 + 0.75 * t.r) * (0.2 + 0.85 * ao);
  let lod = textureQueryLod1(uv);
  return vec4f(col, sat(t.a * (1.0 + 0.45 * lod)));
}
fn textureQueryLod1(uv: vec2f) -> f32 { let d = max(length(dpdx(uv) * vec2f(2.0, 1.0)), length(dpdy(uv) * vec2f(2.0, 1.0))) * 256.0; return max(0.0, log2(max(d, 1e-6))); }
`;

export const SCENE = /* wgsl */`
// ---- static (road + furniture) ----
struct SVI { @location(0) pos: vec3f, @location(1) nrm: vec3f, @location(2) uv: vec2f, @location(3) mat: f32, @location(4) aux: vec3f }
struct SVO { @builtin(position) clip: vec4f, @location(0) wp: vec3f, @location(1) nrm: vec3f, @location(2) uv: vec2f, @location(3) @interpolate(flat) mat: f32, @location(4) aux: vec3f }
@vertex fn vsStatic(v: SVI) -> SVO { var o: SVO; o.clip = F.vp * vec4f(v.pos, 1.0); o.wp = v.pos; o.nrm = v.nrm; o.uv = v.uv; o.mat = v.mat; o.aux = v.aux; return o; }
fn sdSeg(p: vec2f, a: vec2f, b: vec2f) -> f32 { let pa = p - a; let ba = b - a; return length(pa - ba * sat(dot(pa, ba) / dot(ba, ba))); }
fn seg7(p: vec2f, mask: u32) -> f32 { // p in [-0.5,0.5]x[-1,1]
  var d = 9.0;
  if ((mask & 1u) != 0u) { d = min(d, sdSeg(p, vec2f(-0.4, 0.9), vec2f(0.4, 0.9))); }
  if ((mask & 2u) != 0u) { d = min(d, sdSeg(p, vec2f(0.4, 0.9), vec2f(0.4, 0.0))); }
  if ((mask & 4u) != 0u) { d = min(d, sdSeg(p, vec2f(0.4, 0.0), vec2f(0.4, -0.9))); }
  if ((mask & 8u) != 0u) { d = min(d, sdSeg(p, vec2f(-0.4, -0.9), vec2f(0.4, -0.9))); }
  if ((mask & 16u) != 0u) { d = min(d, sdSeg(p, vec2f(-0.4, 0.0), vec2f(-0.4, -0.9))); }
  if ((mask & 32u) != 0u) { d = min(d, sdSeg(p, vec2f(-0.4, 0.9), vec2f(-0.4, 0.0))); }
  if ((mask & 64u) != 0u) { d = min(d, sdSeg(p, vec2f(-0.4, 0.0), vec2f(0.4, 0.0))); }
  return d;
}
var<private> GLYPH: array<vec2u, 26> = array<vec2u, 26>(vec2u(589284910u, 17u), vec2u(589252158u, 30u), vec2u(587743790u, 14u), vec2u(588826174u, 30u), vec2u(554648095u, 31u), vec2u(554648095u, 16u), vec2u(589021742u, 15u), vec2u(589284913u, 17u), vec2u(138547342u, 14u), vec2u(606144583u, 12u), vec2u(625758801u, 17u), vec2u(554189328u, 31u), vec2u(588961649u, 17u), vec2u(591062577u, 17u), vec2u(588826158u, 14u), vec2u(554649150u, 16u), vec2u(626574894u, 13u), vec2u(625952318u, 17u), vec2u(35078671u, 30u), vec2u(138547359u, 4u), vec2u(588826161u, 14u), vec2u(353945137u, 4u), vec2u(727369265u, 10u), vec2u(581052977u, 17u), vec2u(138553905u, 4u), vec2u(545392703u, 31u));   // 5x7 LED font A-Z (rows 0-5 in x, row 6 in y)
fn hue3(h: f32) -> vec3f { return clamp(abs(fract(h + vec3f(0.0, 0.6667, 0.3333)) * 6.0 - 3.0) - 1.0, vec3f(0.0), vec3f(1.0)); }
fn npal(k: i32) -> vec3f { var c = vec3f(1.0, 0.72, 0.25); if (k == 1) { c = vec3f(1.0, 0.95, 0.85); } else if (k == 2) { c = vec3f(1.0, 0.22, 0.68); } else if (k == 3) { c = vec3f(0.2, 0.85, 1.0); } else if (k == 4) { c = vec3f(1.0, 0.2, 0.12); } else if (k == 5) { c = vec3f(0.35, 1.0, 0.45); } return c; }
@fragment fn fsStatic(i: SVO, @builtin(front_facing) ff: bool) -> @location(0) vec4f {
  let m = i32(i.mat + 0.5); let dist = distance(F.cam.xyz, i.wp);
  // only thin two-sided parts (rail, reflector, sign, mirror) flip with facing; the road ribbon keeps its built normal
  var N = normalize(i.nrm); if (!ff && (m == 3 || m == 5 || m == 6 || m == 9)) { N = -N; }
  var s = surf(vec3f(0.5), 0.8); var emis = vec3f(0.0);
  let wn = nz(i.wp.xz * 0.37 + i.wp.y * 0.21);
  if (m == 0) { s = asphalt(i.uv, i.aux.x, i.aux.y, dist, &N);
    if (KIT_CITY) {   // race night: the track is washed before the session, so it reads dark and damp; floodlights stretch into long glints, signs streak in it
      let pud = smoothstep(0.38, 0.78, nz(i.wp.xz * 0.045).g + 0.25 * wn.r);
      let nf = sat(F.sun.w); s.alb *= mix(1.0, mix(0.5, 0.3, pud), nf); s.rough = mix(s.rough, mix(0.34, 0.1, pud), nf);   // damp only after dark: low sun on a wet sheen blows the road out
      let R = reflect(normalize(i.wp - F.cam.xyz), normalize(mix(N, normalize(i.nrm), 0.85))); let az = atan2(R.x, R.z) * 38.0; let k = floor(az); let fk = fract(az); let soft = smoothstep(0.0, 0.4, fk) * smoothstep(1.0, 0.6, fk) * (0.35 + 0.65 * nz(i.wp.xz * vec2f(0.21, 0.37)).r);
      let graze = pow(sat(1.0 - R.y * 4.0), 3.0) * sat(1.0 - dist / 260.0);
      emis = npal(i32(h21(vec2f(k, 7.0)) * 6.0)) * step(0.5, h21(vec2f(k, 3.0))) * soft * graze * (0.3 + 0.7 * pud) * 0.09 * F.sun.w;
    } }
  else if (m == 1) {
    let st = nz(vec2f(i.uv.x * 0.09, i.uv.y * 0.6)); let g = nz(i.wp.xz * 2.1);
    var alb = vec3f(0.33, 0.33, 0.32) * (0.65 + 0.5 * st.r) * (0.75 + 0.5 * g.a);
    let joint = 1.0 - smoothstep(0.012, 0.03 + fwidth(i.uv.x), abs(fract(i.uv.x / 2.0) - 0.5) * 2.0);
    alb *= 1.0 - 0.5 * joint * sat(1.0 - dist / 35.0);
    alb = mix(alb, vec3f(0.07, 0.085, 0.045), smoothstep(0.62, 0.85, st.g + 0.3 * wn.r) * 0.3);   // moss
    let e = abs(i.uv.y) - i.aux.x;                                       // metres beyond the asphalt edge
    let chan = smoothstep(0.11, 0.13, e) * (1.0 - smoothstep(0.39, 0.41, e));
    alb = mix(alb, vec3f(0.07, 0.055, 0.035), smoothstep(0.45, 0.7, wn.g) * 0.5 * i.aux.z * chan);   // silt in the channel
    // gutter lips: pale, clean concrete with retroreflective beads, so the hazard reads at night
    let lip = (smoothstep(0.395, 0.41, e) * (1.0 - smoothstep(0.6, 0.625, e)) + (1.0 - smoothstep(0.09, 0.11, e))) * smoothstep(0.3, 0.6, i.aux.z);
    alb = mix(alb, vec3f(0.52, 0.51, 0.48) * (0.9 + 0.15 * st.r), lip);
    s = surf(alb, 0.9); s.ao = 0.85; s.retro = 0.035 * lip;
  }
  else if (m == 2) { s = terrainSurf(i.wp, &N, 5.0, dist, 1.0); }
  else if (m == 3) {
    let st = nz(vec2f(i.uv.x * 0.6, i.uv.y * 0.15 + i.wp.y * 0.3));
    var alb = vec3f(0.56, 0.56, 0.54) * (0.78 + 0.3 * st.r);
    alb = mix(alb, vec3f(0.25, 0.23, 0.20), smoothstep(0.52, 0.8, st.g + 0.25 * wn.b) * 0.4);  // grime streaks
    alb = mix(alb, vec3f(0.22, 0.11, 0.06), smoothstep(0.8, 0.92, wn.r + 0.3 * st.b) * 0.5);  // rust
    s = surf(alb, 0.5); s.f0 = 0.05;
  }
  else if (m == 4) { s = surf(vec3f(0.30, 0.31, 0.32) * (0.7 + 0.5 * wn.r), 0.45); s.f0 = 0.25; }
  else if (m == 5) {
    let r = length(i.uv - 0.5); if (r > 0.5) { discard; }
    let col = mix(vec3f(0.85, 0.85, 0.8), vec3f(0.95, 0.42, 0.05), step(1.5, i.aux.x));
    s = surf(col * mix(0.5, 0.25, step(0.4, r)), 0.3); s.retro = 1.6 * step(r, 0.4);
  }
  else if (m == 6) {
    let t = i32(i.aux.x + 0.5); let dir = i.aux.y; var uv = i.uv; if (!ff) { uv.x = 1.0 - uv.x; }
    var col = vec3f(0.85, 0.62, 0.03);
    if (t == 0) {
      var x = uv.x; if (dir < 0.0) { x = 1.0 - x; }
      let k = fract((x + abs(uv.y - 0.5) * 0.9) * 1.55 + 0.2);
      col = mix(col, vec3f(0.02), smoothstep(0.42, 0.47, k) * (1.0 - smoothstep(0.93, 0.98, k)));
    } else if (t == 1) {
      let p = uv - 0.5; let dd = abs(p.x) + abs(p.y); if (dd > 0.5) { discard; }
      col = mix(col, vec3f(0.02), step(0.44, dd) * step(dd, 0.47));
      let q = vec2f(p.x * dir, p.y);
      var e = sdSeg(q, vec2f(-0.07, -0.26), vec2f(-0.07, -0.02)); e = min(e, sdSeg(q, vec2f(-0.07, -0.02), vec2f(0.1, 0.16)));
      e = min(e, sdSeg(q, vec2f(0.1, 0.16), vec2f(-0.03, 0.15))); e = min(e, sdSeg(q, vec2f(0.1, 0.16), vec2f(0.09, 0.03)));
      col = mix(col, vec3f(0.02), 1.0 - smoothstep(0.03, 0.04, e));
    } else {
      let p = uv - 0.5; let r = length(p); if (r > 0.5) { discard; }
      col = mix(vec3f(0.82), vec3f(0.72, 0.04, 0.04), step(0.39, r));
      let q = p * vec2f(1.0, 1.0) / 0.17;
      let e = min(seg7(vec2f((q.x + 0.75) * 1.0, q.y), 102u), seg7(vec2f(q.x - 0.75, q.y), 63u));
      col = mix(col, vec3f(0.03, 0.08, 0.42), (1.0 - smoothstep(0.14, 0.2, e)) * step(r, 0.38));
    }
    s = surf(col * (0.85 + 0.2 * wn.r), 0.4); s.retro = 0.22 + 0.6 * step(0.3, col.r - col.b);
  }
  else if (m == 7) { s = surf(vec3f(0.11, 0.105, 0.10) * (0.7 + 0.6 * wn.r), 0.5); s.f0 = 0.06; }
  else if (m == 8) { s = surf(vec3f(0.3), 0.5); emis = SODIUM * 60.0 * F.misc2.x; }
  else if (m == 9) {
    let r = length(i.uv - 0.5); if (r > 0.5) { discard; }
    if (r > 0.44 || !ff) { s = surf(vec3f(0.80, 0.27, 0.03), 0.5); } else { s = surf(vec3f(0.01), 0.04); s.f0 = 0.92; let q = normalize(N + vec3f(i.uv.x - 0.5, 0.5 - i.uv.y, 0.0) * 0.9); N = q; }
  }
  else if (m == 11) {   // lake: dark water, wind ripples, sky in the reflection
    let t = F.cam.w; let r1 = nz(i.wp.xz * 0.021 + vec2f(t * 0.004, t * 0.0025)); let r2 = nz(i.wp.xz * 0.067 - vec2f(t * 0.006, -t * 0.004));
    N = normalize(vec3f((r1.r + r2.g - 1.0) * 0.06, 1.0, (r1.g + r2.r - 1.0) * 0.06));
    s = surf(vec3f(0.018, 0.028, 0.026), 0.06); s.f0 = 0.02; s.ao = 1.0; s.lamp = 0.0;
    if (KIT_CITY) { emis = vec3f(0.02, 0.09, 0.12) * (0.7 + 0.3 * r1.r); }
  }
  else if (m == 12) {   // buildings: rendered plaster / tile walls, window bands, lit rooms after dark
    let seed = i.aux.x; let roof = fract(i.aux.y * 0.5 + 0.01) > 0.25; let tone = i32(floor(i.aux.y * 0.5 + 0.01)); let lv = i.aux.z;
    let pal = h4(floor(seed * 9973.0) + 7.0);
    var wall = mix(vec3f(0.42, 0.40, 0.36), vec3f(0.50, 0.48, 0.45), pal.x);
    if (pal.y > 0.72) { wall = vec3f(0.36, 0.30, 0.24); } else if (pal.y > 0.5) { wall = vec3f(0.45, 0.45, 0.44); }
    // facade tones (city): 1 cream render, 2 gold glass, 3 bronze glass, 4 blue glass, 5 dark glass, 6 city default, 7 pink neon, 9 terracotta, 10 ochre (red tile roofs)
    var glass = tone >= 2 && tone <= 5; var tint = vec3f(0.0);
    if (tone == 1) { wall = vec3f(0.62, 0.57, 0.49); } else if (tone == 10) { wall = vec3f(0.74, 0.46, 0.26); } else if (tone == 9) { wall = vec3f(0.62, 0.34, 0.25); } else if (tone == 2) { tint = vec3f(0.55, 0.40, 0.14); } else if (tone == 3) { tint = vec3f(0.36, 0.23, 0.13); } else if (tone == 4) { tint = vec3f(0.12, 0.20, 0.25); } else if (tone == 5) { tint = vec3f(0.07, 0.08, 0.09); }
    // city default facades vary: 0 punched windows, 1 balcony bands, 2 curtain glass
    let fstyle = select(0, select(1, 2, pal.z > 0.68), pal.z > 0.36);
    if (tone == 6 && fstyle == 2) { glass = true; tint = vec3f(0.06 + 0.07 * pal.x, 0.08 + 0.05 * pal.y, 0.1 + 0.05 * pal.x); }
    let g = nz(i.wp.xz * 0.9 + i.wp.y * 0.5);
    if (roof && tone == 8) {   // pit building roof: one huge LED display, abstract colour sweeps (no logo)
      let t = F.cam.w; let uvr = i.uv * 0.02; s = surf(vec3f(0.02), 0.3); s.lamp = 0.0;
      emis = hue3(fract(uvr.x * 0.6 + t * 0.06 + 0.15 * sin(uvr.y * 3.0 + t))) * (0.6 + 0.4 * sin(uvr.x * 8.0 - t * 2.0)) * 1.4 * F.sun.w;
    }
    else if (roof && tone == 10) {   // ochre resort: red clay tile roofs, ridges every 0.3 m
      let rid = 0.75 + 0.25 * smoothstep(0.2, 0.5, abs(fract(i.uv.x / 0.3) - 0.5)); s = surf(vec3f(0.40, 0.11, 0.06) * rid * (0.8 + 0.3 * g.r), 0.6);
      emis = vec3f(1.0, 0.45, 0.25) * 0.05 * F.sun.w; }
    else if (roof) { s = surf(mix(vec3f(0.10, 0.10, 0.11), vec3f(0.20, 0.13, 0.10), step(0.7, pal.z)) * (0.8 + 0.3 * g.r), 0.7); }
    else if (tone == 8) {   // pit building walls: concrete with three glazed, brightly lit floor bands
      let fy = fract(i.uv.y / 6.5); let band = smoothstep(0.25, 0.3, fy) * (1.0 - smoothstep(0.85, 0.9, fy));
      s = surf(mix(vec3f(0.45, 0.45, 0.46), vec3f(0.05, 0.06, 0.07), band), mix(0.8, 0.1, band)); s.f0 = mix(0.04, 0.12, band);
      emis = vec3f(0.9, 0.95, 1.0) * band * (0.5 + 0.5 * step(0.4, h21(vec2f(floor(i.uv.x / 7.0), floor(i.uv.y / 6.5))))) * 0.45 * F.sun.w;
    }
    else {
      let v = i.uv.y - 1.3; let fl = floor(v / 3.1); let fy = fract(v / 3.1) * 3.1;
      let col = floor(i.uv.x / 2.6); let fx = fract(i.uv.x / 2.6) * 2.6;
      let aw = fwidth(i.uv.x) + 0.02;
      let win = smoothstep(0.55 - aw, 0.55 + aw, fx) * (1.0 - smoothstep(2.05 - aw, 2.05 + aw, fx)) * smoothstep(0.8, 0.85, fy) * (1.0 - smoothstep(2.25, 2.3, fy)) * step(0.0, v) * step(fl, lv - 1.0);
      let stain = smoothstep(0.55, 0.8, g.g) * 0.25 * (1.0 - smoothstep(0.0, 4.0, i.uv.y));
      s = surf(mix(wall * (0.85 + 0.2 * g.r) * (1.0 - stain), vec3f(0.03, 0.035, 0.04), win), mix(0.85, 0.12, win)); s.f0 = mix(0.04, 0.07, win);
      let room = h21(vec2f(col, fl) + seed * 131.0);
      var on = step(mix(0.72, 0.45, F.sun.w), room) * win;
      if (glass) {   // curtain wall: tinted mirror glass, mullion grid, more rooms lit
        let mul = max(smoothstep(0.08 + aw, 0.08 - aw, fx) , smoothstep(0.12, 0.0, fy)) * step(0.0, v);
        s = surf(mix(tint, tint * 0.35, mul), 0.12); s.f0 = 0.16; on = step(mix(0.6, 0.35, F.sun.w), room) * (1.0 - mul) * step(0.0, v) * step(fl, lv - 1.0);
      }
      if (tone == 6 && fstyle == 1) {   // balcony bands: a bright slab edge per floor, a continuous dark glass ribbon, rooms lit in 4 m runs
        let slab = 1.0 - smoothstep(0.28, 0.36, fy); let rib = smoothstep(0.55, 0.62, fy) * (1.0 - smoothstep(2.6, 2.68, fy)) * step(0.0, v) * step(fl, lv - 1.0);
        s = surf(mix(mix(wall * 0.7, wall * 1.25, slab), vec3f(0.03, 0.035, 0.045), rib), mix(0.8, 0.15, rib)); s.f0 = mix(0.04, 0.1, rib);
        let rm = h21(vec2f(floor(i.uv.x / 4.0), fl) + seed * 71.0); on = rib * step(0.5, rm);
      }
      let tall = smoothstep(10.0, 30.0, lv); on = on * step(tall * 0.45, fract(room * 7.31));
      emis = mix(vec3f(1.0, 0.72, 0.42), vec3f(0.85, 0.9, 1.0), step(0.85, room)) * on * mix(0.35, 1.6, F.sun.w) * (0.7 + 0.6 * fract(room * 17.0)) * (1.0 - 0.55 * tall);
      if (glass) { emis = emis * mix(vec3f(1.0), normalize(tint + 0.05) * 1.4, 0.5); }
      let topY = lv * 3.1 + 1.3;
      if (tone == 0) {   // crown lights on towers after dark (mountain towns)
        emis += vec3f(1.0, 0.8, 0.5) * smoothstep(topY - 7.0, topY - 1.0, i.uv.y) * step(20.0, lv) * F.sun.w;
      } else {           // city night: every building gets its own colour story
        let t = F.cam.w; let nw = F.sun.w;
        // neon colour per building: amber, gold, magenta, violet, cyan, red (7 = pink neon facade)
        let k = i32(floor(pal.w * 6.0)); var nc = vec3f(1.0, 0.55, 0.2);
        if (k == 1) { nc = vec3f(1.0, 0.78, 0.3); } else if (k == 2) { nc = vec3f(1.0, 0.2, 0.65); } else if (k == 3) { nc = vec3f(0.6, 0.3, 1.0); } else if (k == 4) { nc = vec3f(0.15, 0.8, 1.0); } else if (k == 5) { nc = vec3f(1.0, 0.18, 0.12); }
        if (tone == 7) { nc = vec3f(1.0, 0.28, 0.62); } else if (tone == 2) { nc = vec3f(1.0, 0.75, 0.3); } else if (tone == 3) { nc = vec3f(1.0, 0.6, 0.3); } else if (tone == 4) { nc = vec3f(0.3, 0.7, 1.0); } else if (tone == 5) { nc = vec3f(0.9, 0.25, 0.9); } else if (tone == 1) { nc = mix(vec3f(1.0, 0.85, 0.6), nc, 0.35); }
        // rooms: fewer lit, light tinted per building
        let wc = mix(vec3f(1.0, 0.68, 0.36), nc, 0.3 + 0.3 * pal.z);
        emis = wc * on * step(0.55, fract(room * 3.7)) * mix(0.2, 0.42, nw) * (0.6 + 0.6 * fract(room * 17.0)) * (1.0 - 0.4 * tall);
        s.alb = s.alb * mix(1.0, 0.45, nw * step(5.5, f32(tone)) * select(1.0, 0.0, tone == 10));   // city blocks read dark between the lights
        if (glass) { emis = emis * normalize(tint + 0.08) * 1.5 + normalize(tint + 0.1) * 0.06 * nw; }
        if (tone == 3) { emis += vec3f(1.0, 0.93, 0.8) * (1.0 - smoothstep(0.1, 0.35, abs(fract(i.uv.y / 6.2) - 0.05) * 6.2)) * step(0.0, v) * step(fl, lv - 1.0) * 0.9 * nw; }   // white stripe every two floors
        // floodlit facades: cream render warm from below; some plain blocks washed in their neon colour
        if (tone == 1 || tone == 9 || tone == 10) { emis += wall * vec3f(1.0, 0.72, 0.42) * (0.45 * exp(-i.uv.y / 40.0) + 0.07) * nw * (1.0 - win * 0.7); }
        if (tone == 6 && pal.x > 0.9) { emis += nc * nc * (0.22 * exp(-i.uv.y / 10.0) + 0.012) * nw * (1.0 - win * 0.7); }
        // street-level neon: two chasing bands on most podiums; pink-neon facades carry bands on every floor
        let chase = 0.55 + 0.45 * sin(i.uv.x * 0.45 - t * 2.6 + seed * 60.0);
        let b1 = 1.0 - smoothstep(0.08, 0.28, abs(i.uv.y - 4.6)); let b2 = 1.0 - smoothstep(0.06, 0.22, abs(i.uv.y - 8.2));
        if (pal.y > 0.3 || tone == 7) { emis += nc * nc * (b1 + b2 * 0.7) * chase * 1.8 * nw; }
        if (tone == 7) { emis += nc * nc * (1.0 - smoothstep(0.06, 0.2, abs(fy - 0.4))) * step(0.0, v) * step(fl, lv - 1.0) * 1.2 * nw; }
        // vertical LED stripes on some towers
        if (tone == 6 && pal.z > 0.72 && lv > 12.0) { emis += nc * (1.0 - smoothstep(0.4, 1.2, abs(fract(i.uv.x / 16.0) * 16.0 - 8.0))) * (0.6 + 0.4 * sin(i.uv.y * 0.08 - t * 1.5)) * nc * 1.1 * nw; }
        // LED screens on some podiums at street level
        if (tone == 6 && pal.y > 0.82) { let um = i.uv.x - floor(i.uv.x / 70.0) * 70.0; let inS = step(12.0, um) * step(um, 44.0) * step(3.0, i.uv.y) * step(i.uv.y, 11.0);
          if (inS > 0.5) { let px = floor(vec2f(um, i.uv.y) * 2.5); let sw = hue3(fract(seed * 3.1 + px.x * 0.01 + t * 0.07 + 0.1 * sin(px.y * 0.3 + t)));
            s = surf(vec3f(0.02), 0.3); emis = sw * (0.55 + 0.45 * sin(px.x * 0.15 - t * 2.0 + seed * 9.0)) * 1.3 * nw; } }
        // crown: the building's own colour
        emis += nc * nc * 1.2 * smoothstep(topY - 8.0, topY - 1.0, i.uv.y) * step(12.0, lv) * nw;
      }
    }
    s.lamp = 0.6;
  }
  else if (m == 13 && i.aux.y > 0.5) {   // balloon sign: lit fabric gores, no lettering
    let gk = i32(floor(fract(i.uv.x * 6.0) * 3.0)); var c1 = vec3f(0.92, 0.12, 0.12); if (gk == 1) { c1 = vec3f(0.95, 0.93, 0.88); } else if (gk == 2) { c1 = vec3f(0.12, 0.25, 0.85); }
    s = surf(c1 * 0.5, 0.6); s.lamp = 0.3; emis = c1 * (0.9 + 0.2 * sin(F.cam.w * 0.8)) * smoothstep(0.02, 0.1, i.uv.y);
  }
  else if (m == 13) {   // landmark dome: an unbranded LED skin, slow colour waves on an LED dot grid (no logos, no figures)
    let t = F.cam.w; let u = i.uv.x; let v = i.uv.y; let r = i.aux.x;
    let w1 = sin(u * 6.2832 * 3.0 + v * 9.0 - t * 0.35); let w2 = sin(v * 14.0 - t * 0.6 + sin(u * 6.2832 * 2.0 + t * 0.2) * 1.5);
    let hue = fract(0.62 + 0.12 * w1 + 0.08 * w2 + t * 0.01);
    let col = clamp(abs(fract(hue + vec3f(0.0, 0.6667, 0.3333)) * 6.0 - 3.0) - 1.0, vec3f(0.0), vec3f(1.0));
    let band = 0.55 + 0.45 * smoothstep(-0.3, 0.9, w2);
    let px = vec2f(u * 6.2832 * r, v * 3.1416 * r) / 0.8; let fp = abs(fract(px) - 0.5);   // LED pucks ~1.6 m apart
    let aa = fwidth(px.x) + fwidth(px.y); let dot = mix(1.0 - smoothstep(0.22, 0.32, max(fp.x, fp.y)), 0.55, smoothstep(0.15, 0.6, aa));
    s = surf(vec3f(0.02), 0.35); s.f0 = 0.05; s.lamp = 0.0;
    emis = mix(col, vec3f(1.0), 0.15) * band * dot * 2.2;
  }
  else if (m == 14) {   // lattice tower: cross-braced iron panels (holes discarded), gold floodlit after dark; aux.x = 1 solid deck
    if (i.aux.x < 0.5) {
      let q = i.uv / vec2f(5.0, 5.0); let f = fract(q); let aw2 = fwidth(q.x) + fwidth(q.y) + 0.035;
      let bar = max(max(step(f.x, aw2), step(1.0 - aw2, f.x)), max(step(f.y, aw2), step(1.0 - aw2, f.y)));
      let dia = max(step(abs(f.x - f.y), aw2), step(abs(f.x + f.y - 1.0), aw2));
      if (max(bar, dia) < 0.5) { discard; }
    }
    s = surf(vec3f(0.24, 0.16, 0.10) * (0.8 + 0.3 * wn.r), 0.55); s.f0 = 0.1; s.lamp = 0.4;
    emis = vec3f(1.0, 0.6, 0.22) * (0.2 + 0.08 * sin(i.uv.y * 0.05)) * F.sun.w; s.alb = s.alb * 0.6;
  }
  else if (m == 15) {   // neon: aux.x 1 = LED rim (hue chase), 2 = lit cabin
    let t = F.cam.w; let hue = fract(t * 0.04 + (i.wp.x + i.wp.y + i.wp.z) * 0.0035);
    let col = clamp(abs(fract(hue + vec3f(0.0, 0.6667, 0.3333)) * 6.0 - 3.0) - 1.0, vec3f(0.0), vec3f(1.0));
    s = surf(vec3f(0.08), 0.3); s.lamp = 0.0;
    if (i.aux.x > 1.5) { s = surf(vec3f(0.5, 0.55, 0.6), 0.1); s.f0 = 0.3; emis = vec3f(0.75, 0.85, 1.0) * 0.9; } else { emis = mix(col, vec3f(1.0), 0.2) * 2.4; }
  }
  else if (m == 16) {   // fountain jet: a column that rises and falls in a wave along the lake front; dithered edges, emissive spray
    let t = F.cam.w; let ph = i.aux.x;
    let show = smoothstep(-0.35, 0.15, sin(t * 0.11));
    let h = show * (0.18 + 0.82 * pow(0.5 + 0.5 * sin(t * 1.1 - ph * 37.0), 1.6));
    let v = i.uv.y; let w = (1.0 - v * 0.55) * 0.32;
    let core = 1.0 - smoothstep(w * 0.25, w, abs(i.uv.x - 0.5));
    let topf = 1.0 - smoothstep(h - 0.12, h, v);
    let a = core * topf * (0.8 + 0.2 * nz(vec2f(i.uv.x * 3.0, v * 8.0 - t * 2.5)).r);
    if (a < 0.35) { discard; }
    s = surf(vec3f(0.6, 0.7, 0.75), 0.2); s.lamp = 0.0; emis = vec3f(0.72, 0.86, 1.0) * (0.5 + 0.7 * (1.0 - v)) * 0.85;
  }
  else if (m == 17) {   // street-circuit concrete: aux.x style (0 track wall, 2 bridge/cloud screen, 3 gantry, 4 sign cabinet, 5 canopy, 6 stone columns)
    let st = i32(i.aux.x + 0.5); let t = F.cam.w;
    if (st == 0) {   // wall: grey concrete base, printed sheeting bands in panels (invented colours, no text) on the road face
      let pnl = floor(i.uv.x / 12.0); let hp = h21(vec2f(pnl, 3.0)); let face = i.aux.z < 0.5;
      var c = vec3f(0.34, 0.34, 0.33) * (0.8 + 0.3 * wn.r);
      if (face && i.uv.y > 0.42) { c = npal(i32(hp * 6.0)) * 0.55; if (hp > 0.82) { c = vec3f(0.04); } let stripe = 1.0 - smoothstep(0.03, 0.06, abs(fract(i.uv.x / 12.0) - 0.5 - 0.3 * (hp - 0.5))); c = mix(c, vec3f(0.9), stripe * 0.8); }
      s = surf(c, 0.7); s.lamp = 1.0;
    } else if (st == 2) {   // aluminium screen panels, an LED strip, lit underside
      s = surf(vec3f(0.16, 0.17, 0.19) * (0.85 + 0.3 * wn.r), 0.4); s.f0 = 0.3; s.lamp = 0.8;
      s.alb = s.alb * 0.6; emis = vec3f(0.85, 0.92, 1.0) * (step(N.y, -0.5) * 0.35 + (1.0 - smoothstep(0.01, 0.03, abs(fract(i.wp.y * 0.5) - 0.5))) * 0.12 * step(abs(N.y), 0.5));
    } else if (st == 3) {   // gantry: black frame, a row of five red lights
      s = surf(vec3f(0.03), 0.4); let cu = fract(i.uv.x * 5.0) - 0.5; let lt = 1.0 - smoothstep(0.16, 0.22, length(vec2f(cu, (i.uv.y - 0.5) * 0.6)));
      emis = vec3f(1.0, 0.05, 0.02) * lt * 3.0 * step(abs(N.y), 0.5);
    } else if (st == 4) {   // sign cabinet: black, neon trim on the face edges
      s = surf(vec3f(0.025), 0.35); s.f0 = 0.08;
      let e = min(min(i.uv.x, 1.0 - i.uv.x), min(i.uv.y, 1.0 - i.uv.y)); let k = i32(h21(floor(i.wp.xz * 0.05)) * 6.0);
      emis = npal(k) * (1.0 - smoothstep(0.015, 0.035, e)) * 1.8 * (0.8 + 0.2 * sin(t * 4.0 + i.wp.y));
    } else if (st == 5) {   // canopy / stand roof: cream fascia, warm downlight grid underneath
      s = surf(vec3f(0.55, 0.5, 0.42), 0.6); let g = fract(i.wp.xz / 3.0) - 0.5;
      emis = vec3f(1.0, 0.8, 0.55) * step(N.y, -0.5) * (0.25 + 1.6 * (1.0 - smoothstep(0.05, 0.12, length(g))));
    } else {   // stone colonnade, warm floodlit
      s = surf(vec3f(0.62, 0.57, 0.48) * (0.85 + 0.25 * wn.r), 0.7); emis = vec3f(1.0, 0.74, 0.38) * 0.55 * (0.5 + 0.5 * exp(-max(0.0, i.wp.y - F.cam.y + 2.0) / 9.0));
    }
  }
  else if (m == 18) {   // debris fence: wire mesh up close, a thin dithered veil far away
    let q = vec2f(i.uv.x + i.uv.y, i.uv.x - i.uv.y) / 0.16; let f = abs(fract(q) - 0.5); let fw = fwidth(q.x) + fwidth(q.y);
    let wire = max(1.0 - smoothstep(0.0, 0.05 + fw, 0.5 - f.x), 1.0 - smoothstep(0.0, 0.05 + fw, 0.5 - f.y));
    let cov = wire * 0.8 * (1.0 - smoothstep(0.2, 0.55, fw));
    if (cov < h21(floor(i.clip.xy) + vec2f(0.0, 13.0)) * 0.95 + 0.03) { discard; }
    s = surf(vec3f(0.10, 0.105, 0.11), 0.45); s.f0 = 0.25; s.lamp = 0.6;
  }
  else if (m == 19) {   // grandstand crowd: people as coloured blocks, phone lights twinkling
    let cell = floor(vec2f(i.uv.x / 0.55, i.uv.y)); let r = h21(cell); let occ = step(0.12, r);
    let fx = fract(i.uv.x / 0.55); let body = smoothstep(0.08, 0.16, fx) * (1.0 - smoothstep(0.84, 0.92, fx));
    let fy = fract(i.uv.y); let head = step(0.62, fy) * (1.0 - step(0.9, fy)) * step(0.35, fx) * (1.0 - step(0.65, fx));
    let shirt = mix(mix(vec3f(0.035, 0.035, 0.04) * (0.6 + 0.8 * fract(r * 5.3)), hue3(fract(r * 7.13)) * 0.12 + 0.03, step(0.8, fract(r * 3.7))) * step(fy, 0.62), vec3f(0.12, 0.08, 0.06), head);
    s = surf(mix(vec3f(0.06, 0.06, 0.07), shirt, occ * body), 0.8); s.lamp = 0.45;
    emis = vec3f(0.9, 0.95, 1.0) * step(0.993, h21(cell + floor(F.cam.w * 0.7))) * 1.2;
  }
  else if (m == 20) {   // LED dot text: aux = (char code 1..26, colour, seed)
    let code = i32(i.aux.x + 0.5); let g = vec2f(i.uv.x * 6.0 - 0.5, (1.0 - i.uv.y) * 8.0 - 0.5);
    let cx = i32(floor(g.x + 0.5)); let ry = i32(floor(g.y + 0.5)); var on = 0.0;
    if (code >= 1 && code <= 26 && cx >= 0 && cx < 5 && ry >= 0 && ry < 7) { let gl = GLYPH[code - 1];
      if (ry < 6) { on = f32((gl.x >> u32(ry * 5 + 4 - cx)) & 1u); } else { on = f32((gl.y >> u32(4 - cx)) & 1u); } }
    let fw = fwidth(g.x) + fwidth(g.y); let dd = length(fract(g + 0.5) - 0.5);
    let dotm = mix(1.0 - smoothstep(0.3, 0.44, dd), 0.75, smoothstep(0.35, 1.0, fw));
    let col = npal(i32(i.aux.y + 0.5)); let chase = 0.8 + 0.2 * sin(F.cam.w * 3.0 - i.wp.x * 0.15 - i.wp.z * 0.15 + i.aux.z);
    s = surf(vec3f(0.015), 0.4); s.lamp = 0.0; emis = col * dotm * (on * 3.2 * chase + 0.02);
  }
  else if (m == 21) {   // LED screen: abstract animated content (colour fields, sweeping bands), visible pixel grid up close
    let t = F.cam.w; let sd = i.aux.x; let res = vec2f(96.0, 54.0); let px = (floor(i.uv * res) + 0.5) / res;
    let sc = i32(fract(sd * 0.13 + floor(t / 6.0) * 0.37) * 3.0);
    var c = hue3(fract(sd * 0.031 + px.x * 0.25 + t * 0.05));
    if (sc == 1) { c = mix(npal(i32(sd) % 6), vec3f(1.0), step(0.5, fract(px.y * 4.0 - t * 0.8)) * 0.6); }
    else if (sc == 2) { let r = length(px - vec2f(0.5 + 0.3 * sin(t + sd), 0.5)); c = hue3(fract(r * 2.0 - t * 0.3 + sd * 0.1)) * (1.0 - smoothstep(0.2, 0.6, r)) + 0.05; }
    let f = fract(i.uv * res); let fw = fwidth(i.uv.x * res.x); let grid = mix(step(0.12, f.x) * step(0.12, f.y), 0.8, smoothstep(0.3, 1.0, fw));
    s = surf(vec3f(0.02), 0.3); s.lamp = 0.0; emis = c * grid * 1.5;
  }
  else { s = surf(vec3f(0.80, 0.27, 0.03) * (0.75 + 0.4 * wn.r), 0.5); }
  var c = lit(i.wp, N, s) + emis;
  return vec4f(fog(c, i.wp), 1.0);
}

// ---- near terrain patches ----
struct TVO { @builtin(position) clip: vec4f, @location(0) wp: vec3f, @location(1) at: vec3f }
// inst = (grid x, grid z, lod, atlas): atlas 0 = dense grid (Haruna), else 1 + ax + az * 4096 (chunk slot origin)
fn atlasOf(inst: vec4f, p: vec2f) -> vec2i { if (inst.w < 0.5) { return vec2i(inst.xy + p); } let w = u32(inst.w - 1.0); return vec2i(i32(w % 4096u), i32(w / 4096u)) + vec2i(p); }
@vertex fn vsTerrain(@location(0) p: vec3f, @location(1) inst: vec4f) -> TVO {
  let lod = u32(inst.z); let step = f32(1u << lod);
  let tex = vec2i(inst.xy + p.xy); let at = atlasOf(inst, p.xy);
  let h = textureLoad(heightT, at / i32(1u << lod), lod, 0).r - p.z * 14.0;
  var o: TVO; o.wp = vec3f(F.nearR.x + f32(tex.x) * 3.0, h, F.nearR.y + f32(tex.y) * 3.0); o.at = vec3f(vec2f(at), inst.w); o.clip = F.vp * vec4f(o.wp, 1.0); return o;
}
@fragment fn fsTerrain(i: TVO) -> @location(0) vec4f {
  var uv = (i.wp.xz - F.nearR.xy) * F.nearR.zw + 0.5 / vec2f(textureDimensions(nrmT));
  if (i.at.z > 0.5) { uv = (i.at.xy + 0.5) / vec2f(textureDimensions(nrmT)); }
  let t = textureSample(nrmT, clampS, uv);
  var N = normalize(t.xyz * 2.0 - 1.0); let dist = distance(F.cam.xyz, i.wp);
  let s = terrainSurf(i.wp, &N, t.a * 63.75, dist, 0.0);
  return vec4f(fog(lit(i.wp, N, s), i.wp), 1.0);
}
// ---- far terrain ----
struct FVO { @builtin(position) clip: vec4f, @location(0) wp: vec3f, @location(1) nrm: vec3f }
@vertex fn vsFar(@location(0) p: vec3f, @location(1) n: vec3f) -> FVO { var o: FVO; o.wp = p; o.nrm = n; o.clip = F.vp * vec4f(p, 1.0); return o; }
@fragment fn fsFar(i: FVO) -> @location(0) vec4f {
  var N = normalize(i.nrm); let dist = distance(F.cam.xyz, i.wp);
  var s = terrainSurf(i.wp, &N, 99.0, max(dist, 900.0), 0.0);
  N = normalize(i.nrm);
  var c = lit(i.wp, N, s);
  // town lights after dark
  let ph = textureSample(photoT, clampS, (i.wp.xz - F.farR.xy) * F.farR.zw).rgb;
  let lum = dot(ph, vec3f(0.333)); let sa = max(ph.r, max(ph.g, ph.b)) - min(ph.r, min(ph.g, ph.b));
  let urban = smoothstep(0.36, 0.55, lum) * (1.0 - smoothstep(0.06, 0.16, sa));
  let cell = floor(i.wp.xz / 26.0); let hh = h21(cell);
  let f = fract(i.wp.xz / 26.0) - 0.5;
  c += mix(SODIUM, vec3f(1.0, 0.9, 0.75), hh) * urban * step(0.80, hh) * exp(-dot(f, f) * 40.0) * (0.25 + 1.6 * F.sun.w) * 1.6;
  return vec4f(fog(c, i.wp), 1.0);
}

// ---- trees ----
struct TrVO { @builtin(position) clip: vec4f, @location(0) wp: vec3f, @location(1) nrm: vec3f, @location(2) uv: vec2f, @location(3) op: vec3f, @location(4) @interpolate(flat) q: vec4f }
@vertex fn vsTree(@location(0) pos: vec3f, @location(1) nrm: vec3f, @location(2) uv: vec2f, @location(3) ip: vec4f, @location(4) iq: vec4f) -> TrVO {
  let c = cos(iq.x); let s = sin(iq.x);
  let cd = distance(F.cam.xyz, ip.xyz);
  var sc = ip.w; if (iq.y > 1.5) { sc *= 1.0 - smoothstep(55.0, 80.0, cd); }
  let p = vec3f(pos.x * c + pos.z * s, pos.y * (0.8 + 0.42 * iq.w), -pos.x * s + pos.z * c) * sc;
  var o: TrVO; o.wp = ip.xyz + p; o.nrm = vec3f(nrm.x * c + nrm.z * s, nrm.y, -nrm.x * s + nrm.z * c); o.uv = uv; o.op = pos + iq.w * 31.0; o.q = iq;
  o.clip = F.vp * vec4f(o.wp, 1.0);
  if (distance(F.cam.xyz, ip.xyz) > F.misc2.y) { o.clip = vec4f(0.0, 0.0, -2.0, 1.0); }
  return o;
}
fn treeShade(wp: vec3f, N: vec3f, col: vec3f, leaf: f32) -> vec3f {
  var s = surf(col, 0.95); s.trans = leaf; s.ao = 0.75; s.f0 = 0.02;
  return fog(lit(wp, N, s), wp);
}
@fragment fn fsTree(i: TrVO, @builtin(front_facing) ff: bool) -> @location(0) vec4f {
  let ao = length(i.nrm);
  let f = foliage(i.op, i.uv, i.q.z, i.q.y, ao);
  let leaf = step(-0.5, i.uv.x);
  let nb = nz(i.op.xy * 0.9 + i.op.z * 0.7).rgb - 0.5;
  var N = normalize(i.nrm / max(ao, 1e-3) + nb * (0.9 * leaf + 0.35));
  let a = mix(1.0, sat((f.a - 0.4) * 2.2 + 0.5), leaf);
  if (a < 0.03) { discard; }
  return vec4f(treeShade(i.wp, N, f.rgb, leaf), a);
}
struct IVO { @builtin(position) clip: vec4f, @location(0) wp: vec3f, @location(1) uv: vec2f, @location(2) @interpolate(flat) q: vec4f, @location(3) @interpolate(flat) rt: vec3f, @location(4) @interpolate(flat) up: vec3f }
@vertex fn vsImp(@builtin(vertex_index) vi: u32, @location(3) ip: vec4f, @location(4) iq: vec4f) -> IVO {
  var cs = array<vec2f, 6>(vec2f(-1.0, 0.0), vec2f(1.0, 0.0), vec2f(1.0, 1.0), vec2f(-1.0, 0.0), vec2f(1.0, 1.0), vec2f(-1.0, 1.0));
  let q = cs[vi];
  let tc = F.cam.xyz - ip.xyz; let dist = length(tc);
  let h = normalize(vec3f(tc.x, 0.0, tc.z));
  let rt = vec3f(h.z, 0.0, -h.x);
  let el = clamp(tc.y / dist, 0.0, 0.9) * 0.6;
  let up = normalize(vec3f(h.x * el, 1.0, h.z * el));
  let dim = mix(F.treeDim.xy, F.treeDim.zw, iq.y);
  var o: IVO;
  o.wp = ip.xyz + (rt * q.x * dim.x + up * q.y * dim.y * (0.8 + 0.42 * iq.w)) * ip.w;
  o.uv = vec2f((q.x * 0.5 + 0.5) * 0.5 + iq.y * 0.5, 1.0 - q.y); o.q = iq; o.rt = rt; o.up = up;
  o.clip = F.vp * vec4f(o.wp, 1.0);
  if (dist <= F.misc2.y || iq.y > 1.5) { o.clip = vec4f(0.0, 0.0, -2.0, 1.0); }
  return o;
}
@fragment fn fsImp(i: IVO) -> @location(0) vec4f {
  let c = textureSample(atlasC, clampS, i.uv); let n = textureSample(atlasN, clampS, i.uv).xyz * 2.0 - 1.0;
  let toC = normalize(cross(i.rt, i.up));
  let N = normalize(i.rt * n.x + i.up * n.y + toC * n.z);
  let a = sat((c.a - 0.42) * 3.0 + 0.5);
  if (a < 0.02) { discard; }
  let col = c.rgb / max(c.a, 0.25) * i.q.z * (0.7 + 0.6 * nz(i.wp.xz * 0.004).r);
  return vec4f(treeShade(i.wp, N, col, 0.85), a);
}

// ---- sky ----
struct KVO { @builtin(position) clip: vec4f, @location(0) ndc: vec2f }
@vertex fn vsSky(@builtin(vertex_index) vi: u32) -> KVO { let p = vec2f(f32((vi << 1u) & 2u), f32(vi & 2u)) * 2.0 - 1.0; var o: KVO; o.clip = vec4f(p, 0.0, 1.0); o.ndc = p; return o; }
@fragment fn fsSky(i: KVO) -> @location(0) vec4f {
  let a = F.ivp * vec4f(i.ndc, 0.5, 1.0); let d = normalize(a.xyz / a.w - F.cam.xyz);
  var c = textureSampleLevel(skyT, skyS, skyUV(d), 0.0).rgb;
  let cs = dot(d, F.sun.xyz);
  let horizon = smoothstep(-0.01, 0.02, d.y);
  if (F.sun.w < 0.5) { c += F.sunCol.rgb * (smoothstep(0.99996, 0.99999, cs) * 60.0 + pow(sat(cs), 900.0) * 1.2) * horizon; }
  else {
    c += vec3f(0.9, 0.95, 1.0) * smoothstep(0.99990, 0.99995, cs) * 2.2;
    let p = d * 190.0; let cell = floor(p); let hh = h4(dot(cell, vec3f(1.0, 57.0, 113.0)));
    let f = fract(p) - 0.5 - (hh.xyz - 0.5) * 0.7;
    c += vec3f(0.8, 0.85, 1.0) * step(0.93, hh.w) * exp(-dot(f, f) * 90.0) * 0.5 * (0.3 + hh.x) * smoothstep(0.02, 0.25, d.y);
  }
  c = mix(c, fog(c, F.cam.xyz + d * 2500.0), sat((F.fogCol.w - 1e-4) / 3e-4));   // the fog option greys the sky too
  return vec4f(c, 1.0);
}
// ---- lamp glow sprites ----
struct GVO { @builtin(position) clip: vec4f, @location(0) q: vec2f, @location(1) k: f32 }
@vertex fn vsGlow(@builtin(vertex_index) vi: u32, @location(0) lp: vec4f) -> GVO {
  var cs = array<vec2f, 6>(vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0), vec2f(-1.0, -1.0), vec2f(1.0, 1.0), vec2f(-1.0, 1.0));
  var o: GVO; o.q = cs[vi];
  let c = F.vp * vec4f(lp.xyz, 1.0);
  let px = max(1.1 * F.res.y / c.w * 0.9, 5.0);       // ~1.1 m world, at least 5 px
  o.clip = c + vec4f(o.q * px * F.res.zw * 2.0 * c.w, 0.0, 0.0);
  o.k = fogT(lp.xyz) / (1.0 + c.w * 0.004);
  return o;
}
// ---- dust and water thrown up by a wheel in a gutter (alpha-blended, lit by daylight and the headlights) ----
struct PVO { @builtin(position) clip: vec4f, @location(0) q: vec2f, @location(1) a: f32, @location(2) col: vec3f }
@vertex fn vsPuff(@builtin(vertex_index) vi: u32, @location(0) pp: vec4f, @location(1) pk: vec4f) -> PVO {
  var cs = array<vec2f, 6>(vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0), vec2f(-1.0, -1.0), vec2f(1.0, 1.0), vec2f(-1.0, 1.0));
  var o: PVO; o.q = cs[vi];
  let c = F.vp * vec4f(pp.xyz, 1.0); let px = pp.w * F.res.y / c.w * 0.9;
  o.clip = c + vec4f(o.q * px * F.res.zw * 2.0 * c.w, 0.0, 0.0);
  let base = mix(vec3f(0.42, 0.36, 0.28), vec3f(0.62, 0.66, 0.7), pk.y);          // dust / water
  var sf = surf(base, 1.0); let V = normalize(F.cam.xyz - pp.xyz); let N = V;
  var lit = F.sunCol.rgb * 0.1 * (1.0 - F.sun.w) + vec3f(0.02, 0.025, 0.035) * F.sun.w;
  if (F.carB.w > 0.5) { lit += (headlamp(pp.xyz, N, V, F.hl0.xyz, sf) + headlamp(pp.xyz, N, V, F.hl1.xyz, sf)) / max(base, vec3f(0.05)) * 2.5; }
  o.col = base * lit; o.a = pk.x;
  return o;
}
@fragment fn fsPuff(i: PVO) -> @location(0) vec4f {
  let r = length(i.q); let a = sat(1.0 - r * r) * i.a; if (a < 0.003) { discard; }
  return vec4f(i.col * a, a);
}
@fragment fn fsGlow(i: GVO) -> @location(0) vec4f {
  let r = length(i.q); let g = pow(sat(1.0 - r), 3.0);
  return vec4f(SODIUM * (g * 5.0 + pow(sat(1.0 - r * 3.0), 2.0) * 40.0) * F.misc2.x * i.k, 0.0);
}
`;

export const SHADOW = /* wgsl */`
diagnostic(off, derivative_uniformity);
struct SU { vp: mat4x4f, cam: vec4f, dim: vec4f, light: vec4f, nearR: vec4f }
@group(0) @binding(0) var<uniform> S: SU;
@group(0) @binding(1) var heightT: texture_2d_array<f32>;
@group(0) @binding(2) var atlasC: texture_2d<f32>;
@group(0) @binding(3) var clampS: sampler;
@group(0) @binding(4) var branchT: texture_2d<f32>;
@vertex fn vsStatic(@location(0) pos: vec3f) -> @builtin(position) vec4f { return S.vp * vec4f(pos, 1.0); }
struct CarU { model: mat4x4f, p: vec4f, q: vec4f, mats: array<vec4f, 64> }   // p: ground y, brake, lights, ghost; q: paint tint
@group(1) @binding(0) var<uniform> C: CarU;
@vertex fn vsCar(@location(0) pos: vec3f) -> @builtin(position) vec4f { return S.vp * (C.model * vec4f(pos, 1.0)); }
@vertex fn vsTerrain(@location(0) p: vec3f, @location(1) inst: vec4f) -> @builtin(position) vec4f {
  let lod = u32(inst.z); let tex = vec2i(inst.xy + p.xy);
  var at = tex; if (inst.w > 0.5) { let w = u32(inst.w - 1.0); at = vec2i(i32(w % 4096u), i32(w / 4096u)) + vec2i(p.xy); }
  let h = textureLoad(heightT, at / i32(1u << lod), lod, 0).r - p.z * 14.0;
  return S.vp * vec4f(S.nearR.x + f32(tex.x) * 3.0, h, S.nearR.y + f32(tex.y) * 3.0, 1.0);
}
struct IO { @builtin(position) clip: vec4f, @location(0) uv: vec2f }
@vertex fn vsTree(@location(0) pos: vec3f, @location(2) uv: vec2f, @location(3) ip: vec4f, @location(4) iq: vec4f) -> IO {
  let c = cos(iq.x); let s = sin(iq.x);
  let p = vec3f(pos.x * c + pos.z * s, pos.y * (0.8 + 0.42 * iq.w), -pos.x * s + pos.z * c) * ip.w;
  var o: IO; o.uv = uv; o.clip = S.vp * vec4f(ip.xyz + p, 1.0);
  let cd = distance(S.cam.xyz, ip.xyz);
  if (cd > S.cam.w || (iq.y > 1.5 && cd > 55.0)) { o.clip = vec4f(0.0, 0.0, -2.0, 1.0); }
  return o;
}
@fragment fn fsTree(i: IO) { if (i.uv.x > -0.5 && textureSampleLevel(branchT, clampS, i.uv, 1.0).a < 0.35) { discard; } }
@vertex fn vsImp(@builtin(vertex_index) vi: u32, @location(3) ip: vec4f, @location(4) iq: vec4f) -> IO {
  var cs = array<vec2f, 6>(vec2f(-1.0, 0.0), vec2f(1.0, 0.0), vec2f(1.0, 1.0), vec2f(-1.0, 0.0), vec2f(1.0, 1.0), vec2f(-1.0, 1.0));
  let q = cs[vi]; let h = normalize(vec3f(S.light.x, 0.0, S.light.z)); let rt = vec3f(h.z, 0.0, -h.x);
  let dim = mix(S.dim.xy, S.dim.zw, iq.y);
  var o: IO; o.uv = vec2f((q.x * 0.5 + 0.5) * 0.5 + iq.y * 0.5, 1.0 - q.y);
  o.clip = S.vp * vec4f(ip.xyz + (rt * q.x * dim.x + vec3f(0.0, 1.0, 0.0) * q.y * dim.y * (0.8 + 0.42 * iq.w)) * ip.w, 1.0);
  if (distance(S.cam.xyz, ip.xyz) <= S.cam.w || iq.y > 1.5) { o.clip = vec4f(0.0, 0.0, -2.0, 1.0); }
  return o;
}
@fragment fn fsImp(i: IO) { if (textureSampleLevel(atlasC, clampS, i.uv, 0.0).a < 0.45) { discard; } }
`;

// impostor bake: side view of one tree mesh into colour + normal
export const BAKE = /* wgsl */`
struct BU { dim: vec4f }   // halfW, H, species, tileX
@group(1) @binding(0) var<uniform> B: BU;
struct BO { @builtin(position) clip: vec4f, @location(0) nrm: vec3f, @location(1) uv: vec2f, @location(2) op: vec3f }
@vertex fn vsBake(@location(0) pos: vec3f, @location(1) nrm: vec3f, @location(2) uv: vec2f) -> BO {
  var o: BO; o.clip = vec4f(pos.x / B.dim.x, pos.y / B.dim.y * 2.0 - 1.0, 0.5 - pos.z / 30.0, 1.0); o.nrm = nrm; o.uv = uv; o.op = pos; return o;
}
struct BF { @location(0) c: vec4f, @location(1) n: vec4f }
@fragment fn fsBake(i: BO, @builtin(front_facing) ff: bool) -> BF {
  let ao = length(i.nrm);
  let f = foliage(i.op, i.uv, 1.0, B.dim.z, ao);
  if (f.a < 0.4) { discard; }
  var n = i.nrm / max(ao, 1e-3); if (n.z < 0.0) { n = normalize(vec3f(n.x, n.y, -n.z * 0.3)); }
  var o: BF; o.c = vec4f(f.rgb, 1.0); o.n = vec4f(n * 0.5 + 0.5, 1.0); return o;
}
`;

export const SKYBAKE = /* wgsl */`
struct KU { sun: vec4f, tint: vec4f, glow: vec4f }   // sun dir + intensity; tint rgb + cloud amount; glow dir xz + strength
@group(0) @binding(0) var<uniform> K: KU;
const PI = 3.14159265; const RE = 6360e3; const RA = 6440e3; const HR = 8000.0; const HM = 1300.0;
const BR = vec3f(5.8e-6, 13.5e-6, 33.1e-6); const BM = 9e-6;
@vertex fn vs(@builtin(vertex_index) vi: u32) -> @builtin(position) vec4f { return vec4f(vec2f(f32((vi << 1u) & 2u), f32(vi & 2u)) * 2.0 - 1.0, 0.0, 1.0); }
fn rsi(ro: vec3f, rd: vec3f, r: f32) -> vec2f { let b = dot(ro, rd); let c = dot(ro, ro) - r * r; let h = b * b - c; if (h < 0.0) { return vec2f(1e9, -1e9); } let s = sqrt(h); return vec2f(-b - s, -b + s); }
fn od(p: vec3f, d: vec3f) -> vec2f { let t = rsi(p, d, RA).y; let ds = t / 6.0; var o = vec2f(0.0); for (var i = 0; i < 6; i++) { let q = p + d * (f32(i) + 0.5) * ds; let h = length(q) - RE; o += vec2f(exp(-h / HR), exp(-h / HM)) * ds; } return o; }
fn hash(p: vec2f) -> f32 { return fract(sin(dot(p, vec2f(127.1, 311.7))) * 43758.5453); }
fn vn(p: vec2f) -> f32 { let i = floor(p); let f = fract(p); let u = f * f * (3.0 - 2.0 * f); return mix(mix(hash(i), hash(i + vec2f(1.0, 0.0)), u.x), mix(hash(i + vec2f(0.0, 1.0)), hash(i + vec2f(1.0, 1.0)), u.x), u.y); }
fn fbm(p0: vec2f) -> f32 { var p = p0; var a = 0.5; var s = 0.0; for (var i = 0; i < 6; i++) { s += a * vn(p); p = p * 2.03 + 17.0; a *= 0.5; } return s; }
@fragment fn fs(@builtin(position) fc: vec4f) -> @location(0) vec4f {
  let uv = fc.xy / vec2f(1024.0, 512.0);
  let th = uv.y * PI; let ph = (uv.x - 0.5) * 2.0 * PI;
  let rd = vec3f(sin(th) * cos(ph), cos(th), sin(th) * sin(ph));
  let ro = vec3f(0.0, RE + 1000.0, 0.0); let sun = K.sun.xyz;
  var tmax = rsi(ro, rd, RA).y; let g = rsi(ro, rd, RE); var ground = false;
  if (g.x > 0.0 && g.x < tmax) { tmax = g.x; ground = true; }
  let n = 20; let ds = tmax / f32(n); var o = vec2f(0.0); var sr = vec3f(0.0); var smi = vec3f(0.0);
  for (var i = 0; i < n; i++) {
    let p = ro + rd * (f32(i) + 0.5) * ds; let h = length(p) - RE;
    let dr = exp(-h / HR) * ds; let dm = exp(-h / HM) * ds; o += vec2f(dr, dm);
    let sh = rsi(p, sun, RE);
    if (!(sh.x > 0.0 && sh.x < 1e8)) { let ol = od(p, sun); let tr = exp(-(BR * (o.x + ol.x) + BM * 1.1 * (o.y + ol.y))); sr += tr * dr; smi += tr * dm; }
  }
  let mu = dot(rd, sun); let pr = 3.0 / (16.0 * PI) * (1.0 + mu * mu); let gg = 0.76;
  let pm = 3.0 / (8.0 * PI) * ((1.0 - gg * gg) * (1.0 + mu * mu)) / ((2.0 + gg * gg) * pow(1.0 + gg * gg - 2.0 * gg * mu, 1.5));
  var c = K.sun.w * K.tint.rgb * (sr * BR * pr + smi * BM * pm);
  // multiple-scattering fill so the dusk zenith is not black
  c += K.sun.w * K.tint.rgb * vec3f(0.012, 0.018, 0.034) * (0.4 + 0.6 * sat1(sun.y * 6.0 + 0.5)) * exp(-max(rd.y, 0.0) * 1.2);
  let viewT = exp(-(BR * o.x + BM * 1.1 * o.y));
  if (ground) { c += viewT * vec3f(0.03, 0.045, 0.025) * K.sun.w * K.tint.rgb * (0.02 + 0.12 * max(sun.y, 0.0)); }
  else if (rd.y > 0.015) {
    // cloud deck
    let t = 4200.0 / rd.y; let cp = rd.xz * t;
    let dens = smoothstep(0.50, 0.78, fbm(cp * 0.00016 + vec2f(3.0, 11.0)) + 0.18 * fbm(cp * 0.0011)) * K.tint.w * smoothstep(0.015, 0.09, rd.y);
    let wisp = smoothstep(0.55, 0.9, fbm(vec2f(cp.x * 0.00006, cp.y * 0.0004) + 40.0)) * 0.45 * K.tint.w * smoothstep(0.03, 0.2, rd.y);
    let cpos = ro + rd * t; let ol = od(cpos, sun); let st = exp(-(BR * ol.x + BM * 1.1 * ol.y));
    let lit = K.sun.w * K.tint.rgb * st * (0.035 + 0.25 * pow(sat1(mu), 6.0) + 0.06 * pow(sat1(mu), 1.5)) + c * 0.35 + K.sun.w * K.tint.rgb * vec3f(0.006, 0.008, 0.013);
    let far = exp(-t * 1.6e-5);
    c = mix(c, mix(c, lit, far), sat1(dens + wisp));
  }
  c += K.sun.w * K.tint.rgb * vec3f(0.16, 0.055, 0.014) * K.glow.w * exp(-abs(rd.y) * 4.0) * pow(sat1(dot(normalize(vec3f(rd.x, 0.0, rd.z)), normalize(vec3f(sun.x, 0.0, sun.z))) * 0.5 + 0.5), 2.0);
  // light pollution from the plain after dark
  let gd = normalize(vec3f(K.glow.x, 0.0, K.glow.y));
  c += vec3f(1.0, 0.62, 0.32) * K.glow.z * pow(sat1(dot(normalize(vec3f(rd.x, 0.0, rd.z)), gd) * 0.5 + 0.5), 3.0) * exp(-abs(rd.y) * 9.0);
  return vec4f(max(c, vec3f(0.0)), 1.0);
}
fn sat1(x: f32) -> f32 { return clamp(x, 0.0, 1.0); }
`;

export const POST = /* wgsl */`
${FRAME_STRUCT}
struct VO { @builtin(position) clip: vec4f, @location(0) uv: vec2f }
@vertex fn vs(@builtin(vertex_index) vi: u32) -> VO { let p = vec2f(f32((vi << 1u) & 2u), f32(vi & 2u)); var o: VO; o.clip = vec4f(p * 2.0 - 1.0, 0.0, 1.0); o.uv = vec2f(p.x, 1.0 - p.y); return o; }
@group(0) @binding(0) var srcT: texture_2d<f32>;
@group(0) @binding(1) var srcS: sampler;
@fragment fn fsBlit(i: VO) -> @location(0) vec4f { return textureSampleLevel(srcT, srcS, i.uv, 0.0); }
@fragment fn fsDown(i: VO) -> @location(0) vec4f {
  let t = 1.0 / vec2f(textureDimensions(srcT));
  var c = textureSampleLevel(srcT, srcS, i.uv, 0.0).rgb * 4.0;
  c += textureSampleLevel(srcT, srcS, i.uv + t * vec2f(-1.0, -1.0), 0.0).rgb + textureSampleLevel(srcT, srcS, i.uv + t * vec2f(1.0, -1.0), 0.0).rgb;
  c += textureSampleLevel(srcT, srcS, i.uv + t * vec2f(-1.0, 1.0), 0.0).rgb + textureSampleLevel(srcT, srcS, i.uv + t * vec2f(1.0, 1.0), 0.0).rgb;
  return vec4f(clamp(c / 8.0, vec3f(0.0), vec3f(80.0)), 1.0);
}
@fragment fn fsUp(i: VO) -> @location(0) vec4f {
  let t = 1.0 / vec2f(textureDimensions(srcT));
  var c = vec3f(0.0);
  c += textureSampleLevel(srcT, srcS, i.uv + t * vec2f(-1.0, 1.0), 0.0).rgb + textureSampleLevel(srcT, srcS, i.uv + t * vec2f(1.0, 1.0), 0.0).rgb;
  c += textureSampleLevel(srcT, srcS, i.uv + t * vec2f(-1.0, -1.0), 0.0).rgb + textureSampleLevel(srcT, srcS, i.uv + t * vec2f(1.0, -1.0), 0.0).rgb;
  c += (textureSampleLevel(srcT, srcS, i.uv + t * vec2f(-2.0, 0.0), 0.0).rgb + textureSampleLevel(srcT, srcS, i.uv + t * vec2f(2.0, 0.0), 0.0).rgb
      + textureSampleLevel(srcT, srcS, i.uv + t * vec2f(0.0, -2.0), 0.0).rgb + textureSampleLevel(srcT, srcS, i.uv + t * vec2f(0.0, 2.0), 0.0).rgb) * 0.5;
  return vec4f(c / 6.0, 1.0);
}
@group(1) @binding(0) var<uniform> F: Frame;
@group(1) @binding(1) var bloomT: texture_2d<f32>;
@group(1) @binding(2) var depthT: texture_depth_multisampled_2d;
fn aces(x: vec3f) -> vec3f { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), vec3f(0.0), vec3f(1.0)); }
@fragment fn fsComp(i: VO) -> @location(0) vec4f {
  let px = vec2i(clamp(i.uv * F.res.xy, vec2f(0.0), F.res.xy - 1.0));
  let d = textureLoad(depthT, px, 0);
  let ndc = vec4f(i.uv.x * 2.0 - 1.0, 1.0 - i.uv.y * 2.0, max(d, 1e-6), 1.0);
  let w = F.ivp * ndc; let pc = F.pvp * vec4f(w.xyz / w.w, 1.0);
  let puv = vec2f(pc.x / pc.w * 0.5 + 0.5, 0.5 - pc.y / pc.w * 0.5);
  var vel = (i.uv - puv) * F.misc2.z;
  let vl = length(vel); if (vl > 0.035) { vel *= 0.035 / vl; }
  if (pc.w <= 0.0) { vel = vec2f(0.0); }
  var c = vec3f(0.0);
  let j = fract(sin(dot(i.clip.xy, vec2f(12.9898, 78.233))) * 43758.5453) - 0.5;
  for (var k = 0; k < 8; k++) { c += textureSampleLevel(srcT, srcS, i.uv - vel * ((f32(k) + 0.5 + j * 0.7) / 8.0 - 0.5), 0.0).rgb; }
  c /= 8.0;
  c = max(c, vec3f(0.0));
  c = mix(c, textureSampleLevel(bloomT, srcS, i.uv, 0.0).rgb, F.misc2.w);
  c *= F.misc.x;
  let q = i.uv - 0.5; c *= 1.0 - dot(q, q) * 0.38;
  c = aces(c);
  c = pow(c, vec3f(1.0 / 2.2));
  c += (fract(sin(dot(i.clip.xy + 3.7, vec2f(39.346, 11.135))) * 43758.5453) - 0.5) / 255.0;
  return vec4f(c, 1.0);
}
`;

// ---- car ----
export const CAR = /* wgsl */`
struct CarU { model: mat4x4f, p: vec4f, q: vec4f, mats: array<vec4f, 64> }   // p: ground y, brake, lights, ghost; q: paint tint
@group(1) @binding(0) var<uniform> C: CarU;
struct CVO { @builtin(position) clip: vec4f, @location(0) wp: vec3f, @location(1) nrm: vec3f, @location(2) col: vec3f, @location(3) @interpolate(flat) mat: u32, @location(4) lp: vec3f }
@vertex fn vsCar(@location(0) pos: vec3f, @location(1) nrm: vec3f, @location(2) col: vec3f, @location(3) mat: f32) -> CVO {
  var o: CVO; let w = C.model * vec4f(pos, 1.0); o.wp = w.xyz; o.nrm = (C.model * vec4f(nrm, 0.0)).xyz; o.col = col; o.mat = u32(mat + 0.5); o.lp = pos; o.clip = F.vp * w; return o;
}
@fragment fn fsCar(i: CVO, @builtin(front_facing) ff: bool) -> @location(0) vec4f {
  if (C.p.w > 0.5) { let px = vec2i(i.clip.xy); if (((px.x + px.y) & 1) == 0) { discard; } }   // ghost: screen-door
  let m = C.mats[i.mat]; let kind = i32(m.w + 0.5);
  var N = normalize(i.nrm); if (!ff) { N = -N; }
  let Vv = F.cam.xyz - i.wp; let dist = length(Vv); let V = Vv / dist;
  var s = surf(min(i.col, vec3f(0.5)) * 0.8, clamp(m.x, 0.08, 1.0)); var emis = vec3f(0.0); var coat = 0.0; var refl = 0.28;
  if (m.y > 0.5) { s.f0 = 0.55; s.alb = i.col * 0.35; }
  if (kind == 1) { s.alb = select(i.col * 0.5 * C.q.rgb, C.q.rgb * 0.5 * max(i.col.r, max(i.col.g, i.col.b)), C.q.w > 0.5);   // q.w: paint replaces the colour, keeping the model's light/dark panels
    s.rough = 0.5; s.f0 = 0.05; coat = 0.45; refl = 0.45; }
  else if (kind == 2) { s.alb = vec3f(0.012, 0.014, 0.016); s.rough = 0.06; s.f0 = 0.09; coat = 0.5; refl = 1.6; }
  else if (kind == 3) { s.alb = vec3f(0.6); s.rough = 0.2; emis = HLCOL * mix(0.0, 7.0, C.p.z); s.alb = vec3f(0.25); }
  else if (kind == 4) { s.rough = 0.3; emis = vec3f(1.0, 0.06, 0.03) * max(i.col.r, 0.3) * (0.2 + 1.3 * C.p.z + 14.0 * C.p.y); }
  else if (kind == 5) { let rubber = 1.0 - smoothstep(0.03, 0.09, dot(i.col, vec3f(0.333))); s.alb = mix(i.col * 0.6, vec3f(0.012), rubber); s.rough = mix(0.5, 0.95, rubber); s.f0 = mix(0.3, 0.02, rubber); }
  else if (kind == 6) { s.f0 = 0.4; s.alb = i.col * 0.25; s.rough = 0.4; }
  s.ao = 0.45 + 0.55 * smoothstep(0.05, 0.6, i.wp.y - C.p.x); s.lamp = 0.16;
  var c = lit(i.wp, N, s) + emis;
  if (coat > 0.0) {   // clear coat: a sharp second lobe over the base
    let R = reflect(-V, N); let fr = 0.04 + 0.96 * pow(1.0 - sat(dot(N, V)), 5.0);
    c += skyLod(vec3f(R.x, abs(R.y) + 0.02, R.z), 1.2) * fr * coat * s.ao * refl;
    c += F.sunCol.rgb * ggx(N, V, F.sun.xyz, 0.12, 0.04) * sat(dot(N, F.sun.xyz)) * shadow(i.wp, N, dist) * coat;
  }
  if (C.p.w > 0.5) { c = c * 0.35 + vec3f(0.12, 0.42, 0.7) * (0.25 + 0.9 * pow(1.0 - sat(dot(N, V)), 2.0)) / max(F.misc.x, 0.05); }
  return vec4f(fog(c, i.wp), 1.0);
}
`;
