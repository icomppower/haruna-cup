// Driving HUD, "rally instrument" style: smoked-glass edge strips, thin amber/white lines, monospaced numerals.
// Pace notes (top centre) + objective, gap meter (left edge), course strip (bottom left), instruments (bottom right),
// rival tag with an off-screen edge arrow, optional racing-line guide, full course map on Y. Written by the frame loop.
import { paceNotes, noteText, noteShort } from './notes.js';
import { t, tx } from './i18n.js';
const AMB = '#FFB347', CYAN = '#6fd6e8', clamp = (x, a, b) => x < a ? a : x > b ? b : x;
const ABBR = { Avenue: 'Ave', Road: 'Rd', Lane: 'Ln', Drive: 'Dr', Street: 'St', Boulevard: 'Blvd', Parkway: 'Pkwy', Circle: 'Cir', North: 'N', South: 'S', East: 'E', West: 'W' };
const abbr = n => n.split(' ').map(w => ABBR[w] || w).join(' ');   // "East Harmon Avenue" -> "E Harmon Ave", as on the real signs
const fmt = s => `${Math.floor(s / 60)}:${(s % 60).toFixed(2).padStart(5, '0')}`;
const el = (tag, id, html = '') => { const e = document.createElement(tag); if (id) e.id = id; e.innerHTML = html; document.body.appendChild(e); return e; };

export function createHud({ tr, drive, state, carOf, driving }) {
  const bends = paceNotes(tr);
  const pn = el('div', 'pn', '<div class="n1"><b></b><span></span></div><div class="n2"></div><div class="obj"></div>');
  const gapm = el('div', 'gapm', '<div class="lb"></div><div class="tr"><i class="z"></i><u></u></div><div class="v"></div><div class="ar"></div>');
  const strip = el('div', 'strip', '<canvas></canvas>'), sc = strip.firstChild, sg = sc.getContext('2d');
  const inst = el('div', 'inst', '<div class="rb"><i class="red"></i><u></u><div class="tk"></div></div><div class="rw"><b class="gr"></b><div class="sp"><b></b><span>km/h</span></div><div class="ex"></div></div>');
  const ov = el('canvas', 'ov'), og = ov.getContext('2d');
  const fmap = el('div', 'fmap', '<div class="h"><b></b><span></span></div><canvas></canvas>'), mc = fmap.querySelector('canvas'), mg = mc.getContext('2d');
  const toast = el('div', 'hudtoast'), sign = el('div', 'street'), spl = el('div', 'splits'); spl.style.display = 'none';
  const E = { n1b: pn.querySelector('.n1 b'), n1s: pn.querySelector('.n1 span'), n2: pn.querySelector('.n2'), obj: pn.querySelector('.obj'),
    gl: gapm.querySelector('.lb'), gu: gapm.querySelector('u'), gv: gapm.querySelector('.v'), ga: gapm.querySelector('.ar'),
    rb: inst.querySelector('.rb'), ru: inst.querySelector('.rb u'), red: inst.querySelector('.rb .red'), tk: inst.querySelector('.tk'), gr: inst.querySelector('.gr'), sp: inst.querySelector('.sp b'), ex: inst.querySelector('.ex') };
  const store = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) { return null; } };
  const H = { mode: 0, guide: { vs: store('touge.guide.vs') === '1', other: store('touge.guide.other') !== '0' }, map: false, bends };
  const setText = (e, t) => { if (e.textContent !== t) e.textContent = t; };
  const show = (e, on) => { const d = on ? '' : 'none'; if (e.style.display !== d) e.style.display = d; };
  let toastT = 0; const say = (t, d = 1.6) => { toast.textContent = t; toast.style.opacity = 1; toastT = d; };
  const raceKind = () => drive.race ? (drive.race.kind === 'vs' ? 'vs' : 'other') : 'other';
  H.guideOn = () => H.mode === 0 && H.guide[raceKind()];
  H.toggleGuide = () => { const k = raceKind(); H.guide[k] = !H.guide[k]; store('touge.guide.' + k, H.guide[k] ? '1' : '0'); say(t(H.guide[k] ? 'LINE GUIDE ON' : 'LINE GUIDE OFF') + (k === 'vs' ? ' · ' + t('battles') : '')); };
  // H cycles: full -> lights out (no gap meter, no rival distances, no guide) -> off
  H.cycle = () => { if (!state.hud) { state.hud = true; H.mode = 0; say(t('HUD FULL')); } else if (H.mode === 0) { H.mode = 1; say(t('LIGHTS OUT')); } else { state.hud = false; H.mode = 0; } return state.hud; };
  H.toggleMap = () => { H.map = !H.map; };
  H.relang = () => { fmap.querySelector('.h b').textContent = t('COURSE MAP'); fmap.querySelector('.h span').textContent = t('Y close'); }; H.relang();
  H.say = say;

  // course elevation, cached per course
  let prof = null;
  const profile = C => { if (prof && prof.C === C) return prof; const N = 240, y = new Float32Array(N); let lo = 1e9, hi = -1e9; for (let i = 0; i < N; i++) { const s = C.s0 + (C.s1 - C.s0) * i / (N - 1); y[i] = tr.sample(s).p[1]; lo = Math.min(lo, y[i]); hi = Math.max(hi, y[i]); } return prof = { C, y, lo, hi, N }; };
  const fit = (cv, g) => { const w = cv.clientWidth, h = cv.clientHeight, dpr = Math.min(2, devicePixelRatio || 1); if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); } g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h); return [w, h]; };
  const nextBends = (s, n) => { const out = []; for (const b of bends) { if (b.s1 > s + 3 && b.s0 > s - 400) out.push(b); if (out.length >= n) break; } return out; };

  let gapPrev = null, closeEma = 0, flash = 0, rbMax = 0, rbRed = 0;
  H.frame = (dt, vpm, W, H_) => {
    const on = state.hud && driving();
    for (const e of [pn, strip, inst]) show(e, on);
    if ((toastT -= dt) < 0 && toast.style.opacity !== '0') toast.style.opacity = 0;
    if (!on) { show(gapm, false); show(fmap, false); show(spl, false); og.clearRect(0, 0, ov.width, ov.height); window.__w.hud = { on: false, mode: H.mode }; return; }
    const R = drive.race, I = drive.raceInfo(), V = drive.rival && !drive.rival.hidden ? drive.rival : null, fol = !!(drive.follow && V);
    const me = fol ? V.car : drive.car, oth = V ? (fol ? drive.car : V.car) : null, T = fol ? (V.T || drive.T) : drive.T, line = fol ? V.line : drive.line;
    const C = R ? R.course : { s0: 0, s1: tr.length - 120, name: 'Free drive' }, tag = V ? (V.kind === 'ghost' ? 'GHOST' : 'RIVAL') : null;
    // ---- landmark callouts (city courses): the invented name once per lap, ~140 m before passing it ----
    const LM = tr.env && tr.env.landmarks; if (LM && LM.length && !fol) { const LL = tr.meta.lapLength || tr.length, lap = Math.floor(me.s / LL), ls = me.s - lap * LL;
      for (let k = 0; k < LM.length; k++) { const key = lap * 1000 + k; if (ls > LM[k].s - 140 && ls < LM[k].s - 40 && H.lmLast !== key && !(H.lmSeen && H.lmSeen.has(key))) { (H.lmSeen ||= new Set()).add(key); H.lmLast = key; H.landmark = LM[k].name; say(LM[k].name.toUpperCase(), 2.4); } } }
    // ---- street sign (city courses): the real street name, US-sign style, for a few seconds after each turn onto a new street ----
    const ST = tr.env && tr.env.streets; if (ST && ST.length && !fol) { const LL = tr.meta.lapLength || tr.length, ls = ((me.s % LL) + LL) % LL;
      let k = -1; for (let j = 0; j < ST.length; j++) if (ST[j].s <= ls) k = j;   // before the first named street (the private start lot): no sign
      if (H.stK !== k) { H.stK = k; H.street = k < 0 ? null : ST[k].name; if (k >= 0) setText(sign, abbr(ST[k].name)); H.stT = k < 0 ? 0 : 4; }
      H.stT = (H.stT || 0) - dt; sign.style.opacity = H.stT > 0 ? 1 : 0; } else sign.style.opacity = 0;
    // ---- pace notes + objective ----
    const nb = nextBends(me.s, 4), b0 = nb.find(b => b.s0 > me.s - 2) || nb[0], inside = nb[0] && nb[0].s0 <= me.s;
    let n1 = '', d1 = '', n2 = '';
    if (b0) { const d = b0.s0 - me.s; n1 = noteText(b0); d1 = d > 0 ? Math.max(10, Math.round(d / 10) * 10) + 'm' : t('NOW'); const b1 = nb[nb.indexOf(b0) + 1]; if (b1 && b1.s0 - b0.s1 < 60) n2 = t('into {x}', { x: noteText(b1).toLowerCase() }); else if (inside) n2 = t('in {x}', { x: noteText(nb[0]).toLowerCase() }); }
    if (b0 && b0.s0 - me.s > 450) { n1 = t('STRAIGHT'); d1 = Math.round((b0.s0 - me.s) / 10) * 10 + 'm'; n2 = t('then {x}', { x: noteText(b0).toLowerCase() }); }
    setText(E.n1b, n1); setText(E.n1s, d1 ? '· ' + d1 : ''); setText(E.n2, n2); E.n1b.className = b0 && (b0.sev === 'HAIRPIN' || b0.sev <= 2) && b0.s0 - me.s < 450 ? 'hot' : '';
    let obj;
    const cn = tr.course && tr.course.id !== 'haruna' ? tx(tr.course.name) : null;
    if (!R) obj = state.view === 'bot' ? (cn ? t('BOT RUN') + ' · ' + cn : t('BOT RUN · full descent')) : state.view === 'replay' ? t('REPLAY') : cn ? t('FREE DRIVE') + ' · ' + cn : t('FREE DRIVE · Haruna descent');
    else { const tm = R.phase === 'count' ? 0 : I.time; const head = R.watch ? t(fol ? 'BOT VS BOT · camera on the red car' : 'BOT VS BOT · camera on the white car') : R.kind === 'vs' ? `${t('BATTLE')} · ${R.ladder ? t(R.ladder.rematch ? 'rematch {x}' : 'beat {x}', { x: tx(R.ladder.name) }) : t('finish ahead of the rival')} · ${t(I.level)}` : V ? t('TIME ATTACK · beat the ghost {t}', { t: fmt(V.time || 0) }) : t('TIME ATTACK · set a time'); obj = `${I.pos ? 'P' + I.pos + '/' + I.of + ' · ' : ''}${head}  ${fmt(tm)}`; if (C.laps) { const lap = Math.min(C.laps, 1 + Math.floor(Math.max(0, me.s - C.s0) / tr.meta.lapLength)); obj += '  ' + t('LAP {a}/{b}', { a: lap, b: C.laps }); H.lap = lap; }
      // lap + sector splits (laps only): thirds of a lap, each against your best for that sector on this course this session
      if (C.laps && !fol && !R.watch) { if (H.spR !== R) { H.spR = R; H.spK = 0; H.spT = 0; H.lapT0 = 0; H.spRows = []; H.lastLap = null; }
        const best = (H.best ||= {})[C.id] ||= { s: [null, null, null], lap: null }, X = R.spT || [];
        while (H.spK < X.length) { const T = X[H.spK], j = H.spK % 3, d = T - H.spT, b = best.s[j]; H.spRows.push({ lap: Math.floor(H.spK / 3) + 1, j, d, delta: b == null ? null : d - b }); if (b == null || d < b) best.s[j] = d; H.spT = T; H.spK++;
          if (j === 2) { const L = T - H.lapT0; H.lastLap = { t: L, delta: best.lap == null ? null : L - best.lap }; if (best.lap == null || L < best.lap) best.lap = L; H.lapT0 = T; } }
        const cur = Math.min(C.laps, Math.floor(H.spK / 3) + 1), rows = H.spRows.filter(r => r.lap === cur), dl = x => x == null ? '' : `<i class="${x <= 0 ? 'up' : 'dn'}">${x <= 0 ? '−' : '+'}${Math.abs(x).toFixed(2)}</i>`;
        spl.innerHTML = `<b>${t('LAP {n}', { n: cur })}</b>` + [0, 1, 2].map(j => { const r = rows.find(x => x.j === j); return `<div>S${j + 1} ${r ? fmt(r.d) + ' ' + dl(r.delta) : j === H.spK % 3 && R.phase !== 'done' ? fmt(Math.max(0, tm - H.spT)) : '—'}</div>`; }).join('')
          + (H.lastLap ? `<div class="ll">${t('LAST')} ${fmt(H.lastLap.t)} ${dl(H.lastLap.delta)}</div>` : '') + (best.lap != null ? `<div class="ll">${t('BEST')} ${fmt(best.lap)}</div>` : '');
        window.__w.splits = { lap: cur, rows: H.spRows.map(r => ({ lap: r.lap, s: r.j + 1, t: +r.d.toFixed(2), delta: r.delta == null ? null : +r.delta.toFixed(2) })), last: H.lastLap && +H.lastLap.t.toFixed(2), best: best.lap && +best.lap.toFixed(2) };
        show(spl, true); } else show(spl, false); }
    setText(E.obj, obj);
    // ---- gap meter (left edge): hidden in lights out ----
    const gapOn = !!(oth && H.mode === 0 && !(R && R.phase === 'count'));
    show(gapm, gapOn); let gap = null;
    if (gapOn) {
      gap = me.s - oth.s; const ag = Math.abs(gap);
      if (gapPrev != null && dt > 0) { const rate = (Math.abs(gapPrev) - ag) / dt; closeEma += (clamp(rate, -30, 30) - closeEma) * Math.min(1, dt * 3); } gapPrev = gap;
      const y = clamp(gap / 150, -1, 1);   // rival marker: above the centre line when it is ahead, below when behind
      E.gu.style.top = (50 + Math.sign(y) * Math.sqrt(Math.abs(y)) * 50).toFixed(1) + '%';
      setText(E.gl, t(gap >= 0 ? '{x} BEHIND' : '{x} AHEAD', { x: t(tag) })); setText(E.gv, (gap >= 0 ? '+' : '−') + ag.toFixed(0) + ' m');
      setText(E.ga, closeEma > 0.4 ? '▼ ' + closeEma.toFixed(1) : closeEma < -0.4 ? '▲ ' + (-closeEma).toFixed(1) : ''); E.ga.className = 'ar' + (closeEma > 0.4 ? ' cl' : '');
      gapm.classList.toggle('gh', tag === 'GHOST');
    } else { gapPrev = null; closeEma = 0; }
    // ---- course strip: elevation profile, both cars, next 3 bends, km left ----
    { const [w, h] = fit(sc, sg), P = profile(C), x0 = 8, x1 = w - 74, yT = 15, yB = h - 6, X = s => x0 + (x1 - x0) * clamp((s - C.s0) / (C.s1 - C.s0), 0, 1), Y = v => yB - (yB - yT) * (v - P.lo) / Math.max(1, P.hi - P.lo);
      sg.beginPath(); sg.moveTo(x0, yB); for (let i = 0; i < P.N; i++) sg.lineTo(x0 + (x1 - x0) * i / (P.N - 1), Y(P.y[i])); sg.lineTo(x1, yB); sg.closePath(); sg.fillStyle = '#ffffff12'; sg.fill();
      sg.beginPath(); for (let i = 0; i < P.N; i++) { const x = x0 + (x1 - x0) * i / (P.N - 1), y = Y(P.y[i]); i ? sg.lineTo(x, y) : sg.moveTo(x, y); } sg.strokeStyle = '#e9e6df88'; sg.lineWidth = 1; sg.stroke();
      const done = clamp((me.s - C.s0) / (C.s1 - C.s0), 0, 1); sg.save(); sg.beginPath(); sg.rect(x0, 0, (x1 - x0) * done, h); sg.clip(); sg.beginPath(); for (let i = 0; i < P.N; i++) { const x = x0 + (x1 - x0) * i / (P.N - 1), y = Y(P.y[i]); i ? sg.lineTo(x, y) : sg.moveTo(x, y); } sg.strokeStyle = AMB; sg.lineWidth = 1.5; sg.stroke(); sg.restore();
      sg.font = '600 9px ui-monospace,Menlo,monospace'; sg.textAlign = 'center';
      const up = nextBends(me.s, 4).filter(b => b.s0 > me.s).slice(0, 3);
      for (const b of up) { if (b.s0 > C.s1) break; const x = X(b.apex); sg.fillStyle = b.sev === 'HAIRPIN' || b.sev <= 2 ? AMB : '#e9e6dfcc'; sg.fillRect(x - 0.5, yT - 2, 1, yB - yT + 2); sg.fillText(noteShort(b), x, 9); }
      const car = (s, col, y0) => { const x = X(s), y = Y(tr.sample(clamp(s, C.s0, C.s1)).p[1]); sg.beginPath(); sg.moveTo(x, y - 2); sg.lineTo(x - 4, y - 9); sg.lineTo(x + 4, y - 9); sg.closePath(); sg.fillStyle = col; sg.fill(); };
      if (oth) car(oth.s, CYAN); car(me.s, AMB);
      sg.textAlign = 'right'; sg.fillStyle = '#e9e6df'; sg.font = '600 15px ui-monospace,Menlo,monospace'; sg.fillText((Math.max(0, C.s1 - me.s) / 1000).toFixed(2), w - 8, h / 2 + 2); sg.font = '9px ui-monospace,Menlo,monospace'; sg.fillStyle = '#e9e6df99'; sg.fillText(t('KM LEFT'), w - 8, h / 2 + 14);
      H.strip = { up: up.map(noteShort), left_km: +((C.s1 - me.s) / 1000).toFixed(2), done: +done.toFixed(3) };
    }
    // ---- instruments: horizontal rpm bar to a redline that follows the engine, gear, speed, shift flash ----
    { const mx = Math.ceil((T.redline + 700) / 1000) * 1000; if (mx !== rbMax || T.redline !== rbRed) { rbMax = mx; rbRed = T.redline; E.red.style.left = (T.redline / mx * 100).toFixed(2) + '%'; let t = ''; for (let r = 1000; r < mx; r += 1000) t += `<span style="left:${(r / mx * 100).toFixed(2)}%">${r / 1000}</span>`; E.tk.innerHTML = t; }
      const rpm = me.rpm || 0, kmh = Math.hypot(me.vx, me.vy) * 3.6, sh = rpm >= (T.upshiftRpm || T.redline - 300) && me.gear < T.gears.length;
      E.ru.style.width = clamp(rpm / mx * 100, 0, 100).toFixed(1) + '%'; flash = sh ? flash + dt : 0; inst.classList.toggle('shift', sh && (flash * 8 | 0) % 2 === 0); inst.classList.toggle('red', rpm > T.redline - 50);
      setText(E.gr, me.gear === 0 ? 'N' : String(me.gear)); setText(E.sp, Math.round(kmh).toString());
      setText(E.ex, `${drive.auto ? t('AUTO') : t('MAN')}${me.drift ? ' · ' + t('SLIDE {n}°', { n: Math.abs(Math.round(me.beta * 57.3)) }) : ''}${fol ? ' · ' + t('BOT CAM') : ''}`);
      H.inst = { rpm: Math.round(rpm), redline: T.redline, max: mx, gear: me.gear, kmh: Math.round(kmh), shift: sh };
    }
    // ---- overlay: line guide + rival tag ----
    const dpr = Math.min(2, devicePixelRatio || 1), cw = innerWidth, ch = innerHeight; if (ov.width !== Math.round(cw * dpr) || ov.height !== Math.round(ch * dpr)) { ov.width = Math.round(cw * dpr); ov.height = Math.round(ch * dpr); }
    og.setTransform(dpr, 0, 0, dpr, 0, 0); og.clearRect(0, 0, cw, ch);
    const m = vpm, proj = p => { const x = m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], y = m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13], w = m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15]; return [(x / w * 0.5 + 0.5) * cw, (0.5 - y / w * 0.5) * ch, w]; };
    let guideN = 0, guideAmb = 0;
    if (m && H.guideOn() && line && !drive.crashReplay) {
      og.lineCap = 'round'; og.lineJoin = 'round';
      for (let s = Math.ceil((me.s + 7) / 6) * 6; s < me.s + 96 && s < tr.length - 4; s += 6) {
        const q = tr.sample(s), d = line.dAt(s), brake = line.vAt(s) > line.vAt(s + 14) + 0.6, half = 0.55, len = 0.7;
        const c = tr.at(s, d, 0.06), tip = [c[0] + q.t[0] * len, c[1] + q.t[1] * len, c[2] + q.t[2] * len], l = [c[0] - q.r[0] * half, c[1] - q.r[1] * half, c[2] - q.r[2] * half], r = [c[0] + q.r[0] * half, c[1] + q.r[1] * half, c[2] + q.r[2] * half];
        const A = proj(l), B = proj(tip), Cc = proj(r); if (A[2] < 0.5 || B[2] < 0.5 || Cc[2] < 0.5) continue;
        const fade = clamp(1 - (s - me.s - 40) / 56, 0.25, 1); og.globalAlpha = 0.85 * fade; og.strokeStyle = brake ? AMB : '#f2efe6'; og.lineWidth = clamp(70 / B[2], 1, 4);
        og.beginPath(); og.moveTo(A[0], A[1]); og.lineTo(B[0], B[1]); og.lineTo(Cc[0], Cc[1]); og.stroke(); guideN++; if (brake) guideAmb++;
      }
      og.globalAlpha = 1;
    }
    let tagInfo = null;
    if (m && oth && H.mode === 0 && !drive.crashReplay) {
      const op = drive.view(fol ? 0 : 1); const p = op.pose.p, dist = Math.hypot(oth.x - me.x, oth.z - me.z), P = proj([p[0], p[1] + 1.75, p[2]]), mg2 = 46;
      const onScr = P[2] > 0.3 && P[0] > mg2 && P[0] < cw - mg2 && P[1] > mg2 && P[1] < ch - mg2;
      og.strokeStyle = CYAN; og.fillStyle = CYAN; og.font = '600 11px ui-monospace,Menlo,monospace'; og.textAlign = 'center'; og.lineWidth = 1.5;
      const label = `${t(tag)} ${dist.toFixed(0)} m`;
      if (onScr) { if (dist > 7) { const x = P[0], y = P[1]; og.beginPath(); og.moveTo(x - 7, y - 9); og.lineTo(x, y - 2); og.lineTo(x + 7, y - 9); og.stroke(); og.fillStyle = '#05070acc'; const tw = og.measureText(label).width; og.fillRect(x - tw / 2 - 5, y - 26, tw + 10, 14); og.fillStyle = CYAN; og.fillText(label, x, y - 15); } tagInfo = { on: true, x: Math.round(P[0]), y: Math.round(P[1]), dist: Math.round(dist), label }; }
      else { let dx = P[0] - cw / 2, dy = P[1] - ch / 2; if (P[2] <= 0.3) { dx = -dx; dy = Math.abs(dy) + ch; }   // behind the camera: point down/out
        const ph = cw <= 600, L = gapOn ? 76 : 30, Rr = cw - 30, Tt = ph ? 336 : 100, Bb = ch - (ph ? 136 : 92), mx = (L + Rr) / 2, my = (Tt + Bb) / 2;   // inside the panels, not on them
        const k = Math.min((Rr - L) / 2 / Math.max(1e-3, Math.abs(dx)), (Bb - Tt) / 2 / Math.max(1e-3, Math.abs(dy))), x = mx + dx * k, y = my + dy * k, a = Math.atan2(dy, dx);
        og.save(); og.translate(x, y); og.rotate(a); og.beginPath(); og.moveTo(10, 0); og.lineTo(-6, -8); og.lineTo(-2, 0); og.lineTo(-6, 8); og.closePath(); og.fill(); og.restore();
        const lx = clamp(x - Math.cos(a) * 24, 40, cw - 40), ly = clamp(y - Math.sin(a) * 20, 20, ch - 10); og.fillStyle = '#05070acc'; const tw = og.measureText(label).width; og.fillRect(lx - tw / 2 - 4, ly - 11, tw + 8, 14); og.fillStyle = CYAN; og.fillText(label, lx, ly);
        tagInfo = { on: false, x: Math.round(x), y: Math.round(y), dist: Math.round(dist), label }; }
    }
    // ---- full course map (Y): whole road, the course highlighted, both cars ----
    show(fmap, H.map);
    if (H.map) { const [w, h] = fit(mc, mg); let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (let i = 0; i < tr.n; i += 4) { const x = tr.f[i * tr.SF], z = tr.f[i * tr.SF + 2]; x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
      const k = Math.min((w - 20) / (x1 - x0), (h - 20) / (z1 - z0)), ox = (w - (x1 - x0) * k) / 2, oz = (h - (z1 - z0) * k) / 2, X = x => ox + (x - x0) * k, Z = z => oz + (z - z0) * k;
      const path = (a, b, col, lw) => { mg.beginPath(); for (let s = a; s <= b; s += 8) { const p = tr.sample(s).p; s === a ? mg.moveTo(X(p[0]), Z(p[2])) : mg.lineTo(X(p[0]), Z(p[2])); } mg.strokeStyle = col; mg.lineWidth = lw; mg.lineJoin = 'round'; mg.stroke(); };
      path(0, tr.length - 1, '#e9e6df40', 3); path(C.s0, C.s1, '#e9e6dfcc', 1.5); path(C.s0, Math.max(C.s0, Math.min(C.s1, me.s)), AMB, 2);
      for (const b of bends) if (b.sev === 'HAIRPIN' && b.apex > C.s0 && b.apex < C.s1) { const p = tr.sample(b.apex).p; mg.fillStyle = '#e9e6df88'; mg.fillRect(X(p[0]) - 1.5, Z(p[2]) - 1.5, 3, 3); }
      const dot = (c, col) => { mg.beginPath(); mg.arc(X(c.x), Z(c.z), 4.5, 0, 6.2832); mg.fillStyle = col; mg.fill(); mg.strokeStyle = '#000'; mg.lineWidth = 1; mg.stroke(); };
      const fp = tr.sample(C.s1).p; mg.fillStyle = '#fff'; mg.fillRect(X(fp[0]) - 3, Z(fp[2]) - 3, 6, 6); if (oth) dot(oth, CYAN); dot(me, AMB); }
    window.__w.hud = { on: true, mode: H.mode, note: n1, dist: d1, next: n2, obj, gap: gapOn ? { m: +gap.toFixed(1), close: +closeEma.toFixed(2), label: E.gl.textContent } : null, strip: H.strip, inst: H.inst, guide: { on: H.guideOn(), n: guideN, amber: guideAmb }, tag: tagInfo, map: H.map };
    if (R && R.kind === 'vs' && V && V.kind === 'bot') window.__w.board = { gap_m: me.s - oth.s, phase: R.phase, me: fol ? 1 : 0, shot: drive.cam === 'tv' && drive.tv ? drive.tv.kind : drive.cam, cuts: drive.tv ? drive.tv.n : 0 }; else window.__w.board = null;
  };
  return H;
}
