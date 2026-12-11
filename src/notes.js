// Pace notes from the track's curvature: one entry per bend with direction, severity and whether it tightens.
// Rally-style scale: HAIRPIN, then 1 (slowest) .. 6 (fastest, nearly flat). Pure module (browser + Node).
import { t } from './i18n.js';
const RAD = [[20, 'HAIRPIN'], [32, 1], [48, 2], [70, 3], [100, 4], [145, 5], [210, 6]];
export const sevOf = r => { for (const [lim, s] of RAD) if (r < lim) return s; return null; };
export function paceNotes(tr) {
  const n = tr.n, st = tr.step, SF = tr.SF, k = new Float32Array(n);
  for (let i = 0; i < n; i++) { let s = 0, c = 0; for (let j = -3; j <= 3; j++) { const x = i + j; if (x >= 0 && x < n) { s += tr.f[x * SF + 11]; c++; } } k[i] = s / c; }   // 14 m box filter
  // direction: heading change of the tangent over the bend; t x t' (y) > 0 turns left in this X-east, Z-south frame
  const dirAt = i => { const a = Math.max(0, i - 2), b = Math.min(n - 1, i + 2), t0 = [tr.f[a * SF + 3], tr.f[a * SF + 5]], t1 = [tr.f[b * SF + 3], tr.f[b * SF + 5]]; return t0[0] * t1[1] - t0[1] * t1[0] > 0 ? 'R' : 'L'; };
  const on = 1 / 230, bends = []; let i = 0;
  while (i < n) {
    if (Math.abs(k[i]) < on) { i++; continue; }
    const sg = Math.sign(k[i]); let j = i, gap = 0;
    while (j < n - 1) { const x = k[j + 1]; if (Math.sign(x) === sg && Math.abs(x) >= on) { gap = 0; j++; } else if (gap < 6 && Math.sign(x) === sg) { gap++; j++; } else break; }   // bridge dips under 12 m
    j -= gap;
    let kmax = 0, im = i, turn = 0; for (let x = i; x <= j; x++) { turn += k[x] * st; if (Math.abs(k[x]) > kmax) { kmax = Math.abs(k[x]); im = x; } }
    const r = 1 / kmax, deg = Math.abs(turn) * 57.3, sev = deg >= 120 && r < 30 ? 'HAIRPIN' : sevOf(r);
    if (sev != null && deg > 14) {
      const len = (j - i) * st, at = (im - i) / Math.max(1, j - i), kq = Math.abs(k[i + Math.round((j - i) * 0.3)]);
      const tightens = len > 20 && at > 0.6 && kmax > kq * 1.5;   // the apex sits late and the bend is much tighter there than on entry
      bends.push({ s0: i * st, s1: j * st, apex: im * st, dir: dirAt(im), sev, r: +r.toFixed(1), deg: Math.round(deg), tightens });
    }
    i = j + 1;
  }
  return bends;
}
export const noteText = b => (b.sev === 'HAIRPIN' ? t(b.dir === 'L' ? 'HAIRPIN L' : 'HAIRPIN R') : b.sev + ' ' + t(b.dir === 'L' ? 'LEFT' : 'RIGHT')) + (b.tightens ? ' ' + t('TIGHTENS') : '');
export const noteShort = b => (b.sev === 'HAIRPIN' ? 'H' : b.sev) + t(b.dir);
