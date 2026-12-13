// Haruna Cup event layer: landing screen with attract mode, nickname, anonymous sign-in, live board,
// presence, live cars, replay storage and the "Live on Supabase" panel. The game underneath is unchanged.
import { createClient } from '@supabase/supabase-js';
import { TUNE } from './sim.js';

/* global __SB_URL__, __SB_KEY__ */
const SB_URL = typeof __SB_URL__ === 'string' ? __SB_URL__ : '', SB_KEY = typeof __SB_KEY__ === 'string' ? __SB_KEY__ : '';
const TAGLINE = 'Haruna Cup — race the room down a real mountain pass. Live board on Supabase.';
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const ls = { get: k => { try { return localStorage.getItem(k); } catch (e) { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* private mode */ } } };
const wrap = a => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };

export function createEvent({ drive, state, tr, hud, startRace, fmt, course, courses }) {
  // the picked course (src/courses.js): its id filters runs, board, replays and the Realtime channel
  const COURSE = course.id, CI = drive.course, MANY = courses.length > 1, BOARD = (MANY ? course.name + ' · ' : '') + course.label;
  const EV = TUNE.event, C = drive.COURSES[CI], $ = id => document.getElementById(id);
  const sb = SB_URL && SB_KEY ? createClient(SB_URL, SB_KEY) : null;
  const cid = Math.random().toString(36).slice(2, 10);
  const S = { course: COURSE, phase: 'landing', nick: ls.get('haruna.nick') || '', uid: null, runs: [], board: [], here: 0, hereNames: [], counts: null, feats: {}, msgs: [], edgeMs: null, last5: [], best: null, bestTried: new Set(), sentAt: 0, joined: false, lastRes: null, saved: null, tracked: false };
  const remotes = new Map();
  if (hud && hud.guide && EV.guide) { hud.guide.other = true; hud.guide.vs = true; }
  window.__ev = S;

  // ---------- DOM ----------
  const root = document.createElement('div'); root.id = 'ev';
  root.innerHTML = `
  <div id="evLand"><div class="evCard">
    <h1>Haruna Cup</h1><p class="evTag">${esc(TAGLINE)}</p>
    ${MANY ? `<div id="evPick">${courses.map(c => `<a href="?course=${esc(c.id)}" data-c="${esc(c.id)}"${c.id === COURSE ? ' class="on"' : ''}>${esc(c.name)}<i>${esc(c.label)}</i></a>`).join('')}</div>` : ''}
    <form id="evForm"><input id="evNick" maxlength="16" placeholder="Nickname" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="go"><button id="evGo" type="submit">Race</button></form>
    <p class="evHelp">Steer with ← → (Down brakes). Phone: left and right thumbs, both to brake. The car does the throttle.</p>
    <div id="evLast" class="evLast"></div>
  </div></div>
  <div id="evSide"><div id="evHere"></div><div id="evBoard"></div><div id="evPanel"></div></div>
  <div id="evRes"></div><div id="evTags"></div>
  <div id="evL" class="evZone">◀</div><div id="evR" class="evZone">▶</div>`;
  document.body.appendChild(root);
  const nickEl = $('evNick'); nickEl.value = S.nick;
  $('evForm').addEventListener('submit', e => { e.preventDefault(); go(); });
  // keys typed in the nickname box must not reach the game
  nickEl.addEventListener('keydown', e => e.stopPropagation()); nickEl.addEventListener('keyup', e => e.stopPropagation());
  addEventListener('keydown', e => { if (e.code === 'Enter' && S.phase === 'result') { e.preventDefault(); again(); } });
  $('evRes').addEventListener('click', e => { if (e.target.closest('#evAgain')) again(); });
  // phone: left and right thumb zones; both thumbs down brakes
  const zone = { L: 0, R: 0 }, applyZone = () => { drive.touch.steer = zone.R - zone.L; drive.touch.brake = zone.L && zone.R ? 1 : 0; };
  for (const k of ['L', 'R']) { const el = $('ev' + k), set = v => { zone[k] = v; el.classList.toggle('on', !!v); applyZone(); };
    el.addEventListener('pointerdown', e => { e.preventDefault(); set(1); try { el.setPointerCapture(e.pointerId); } catch (x) { /* synthetic event */ } }); el.addEventListener('pointerup', () => set(0)); el.addEventListener('pointercancel', () => set(0)); el.addEventListener('contextmenu', e => e.preventDefault()); }
  const setPhase = p => { S.phase = p; root.dataset.phase = p; document.body.dataset.ev = p; };

  // ---------- attract mode: the room's best replay if one is stored, else the bot, on a loop ----------
  function attract() {
    setPhase('landing'); drive.cam = 'chase'; drive.race = null; drive.rival = null;
    if (S.best) { drive.playInputs(S.best.inputs, C.s0); state.view = 'replay'; S.attract = 'replay'; }
    else { drive.start('bot', C.s0, -1.6); state.view = 'bot'; S.attract = 'bot'; }
  }
  function go() {
    const n = nickEl.value.trim().slice(0, 16); if (!n) { nickEl.focus(); return; }
    S.nick = n; ls.set('haruna.nick', n); nickEl.blur(); signIn(); start();
  }
  function start() { setPhase('race'); S.lastRes = null; S.saved = null; $('evRes').innerHTML = ''; drive.course = CI; drive.cam = 'chase'; startRace('ta'); }
  function again() { if (S.phase === 'result') start(); }

  // ---------- Supabase: auth ----------
  async function signIn() {
    if (!sb || S.uid) { track(); return; }
    try {
      let { data: { session } } = await sb.auth.getSession();
      if (!session) { const r = await sb.auth.signInAnonymously(); if (r.error) throw r.error; session = r.data.session; }
      S.uid = session.user.id; S.feats.auth = true; track(); counts(); if (S.pending) { const p = S.pending; S.pending = null; saveRun(p); }
    } catch (e) { console.warn('sign-in failed', e.message || e); S.err = 'sign-in failed'; }
    draw();
  }
  // ---------- database: runs + live board ----------
  const rebuild = () => { const best = new Map(); for (const r of S.runs) { const b = best.get(r.user_id); if (!b || r.time_ms < b.time_ms) best.set(r.user_id, r); } S.board = [...best.values()].sort((a, b) => a.time_ms - b.time_ms); draw(); };
  async function loadRuns() {
    if (!sb) return; const { data, error } = await sb.from('runs').select('id,user_id,nickname,time_ms,created_at').eq('course', COURSE).order('time_ms').limit(1000);
    if (error) { console.warn('runs', error.message); return; } S.runs = data; S.feats.db = true; rebuild(); findBest();
  }
  async function saveRun(res) {
    if (!sb) return; if (!S.uid) { S.pending = res; return; }
    const time_ms = Math.round(res.time * 1000), mine = S.runs.filter(r => r.user_id === S.uid), prev = mine.length ? Math.min(...mine.map(r => r.time_ms)) : null;
    const { data, error } = await sb.from('runs').insert({ nickname: S.nick, course: COURSE, time_ms }).select().single();
    if (error) { console.warn('insert', error.message); S.saved = 'not saved: ' + error.message; draw(); return; }
    S.saved = 'saved'; if (!S.runs.some(r => r.id === data.id)) { S.runs.push(data); rebuild(); }
    if ((prev == null || time_ms < prev) && !res.restarted && res.log) uploadReplay(data, res.log);   // a new personal best keeps its input log
    counts(); draw();
  }
  // ---------- storage: replays/<user id>/<run id>.json ----------
  async function uploadReplay(run, inputs) {
    const body = JSON.stringify({ v: 1, course: COURSE, run: run.id, nickname: run.nickname, time_ms: run.time_ms, car: drive.carId, steps: inputs.length * 3 / 16 | 0, inputs });
    const { error } = await sb.storage.from('replays').upload(`${run.user_id}/${run.id}.json`, new Blob([body], { type: 'application/json' }), { contentType: 'application/json' });
    if (error) { console.warn('replay', error.message); return; } S.feats.storage = true; S.replayUp = (S.replayUp || 0) + 1; counts();
  }
  // the fastest run that has a stored replay becomes the attract-mode drive
  async function findBest() {
    if (!sb || S.finding) return; S.finding = true;
    try { for (const r of S.board.slice(0, 5)) { if (S.best && S.best.time_ms <= r.time_ms) break; if (S.bestTried.has(r.id)) continue; S.bestTried.add(r.id);
      const res = await fetch(`${SB_URL}/storage/v1/object/public/replays/${r.user_id}/${r.id}.json`); if (!res.ok) continue;
      const j = await res.json(); if (j && j.inputs) { S.best = { inputs: j.inputs, time_ms: r.time_ms, nickname: r.nickname }; S.feats.storage = true; if (S.phase === 'landing') attract(); break; } } }
    catch (e) { /* offline: the bot keeps driving */ } S.finding = false; draw();
  }
  // ---------- counts for the panel (one SQL function), and the room-stats Edge Function ----------
  async function counts() { if (!sb) return; const { data, error } = await sb.rpc('room_counts'); if (!error && data) { S.counts = data; draw(); } }
  async function edge() {
    if (!sb) return; const t0 = performance.now();
    try { const res = await fetch(`${SB_URL}/functions/v1/room-stats?course=${encodeURIComponent(COURSE)}`, { headers: { apikey: SB_KEY } }); if (!res.ok) return; const j = await res.json(); S.edgeMs = Math.round(performance.now() - t0); S.feats.edge = true; S.last5 = (j.course ? j.course === COURSE : COURSE === courses[0].id) ? j.last5 || [] : [] /* a function that predates ?course= only knows the first course */; S.edge = j; draw(); }
    catch (e) { /* the function is optional */ }
  }
  // ---------- realtime: one channel for the course (database changes, presence, broadcast) ----------
  let ch = null; const tickMsg = () => S.msgs.push(performance.now());
  function join() {
    if (!sb) return;
    ch = sb.channel('course:' + COURSE, { config: { broadcast: { self: false }, presence: { key: cid } } });
    ch.on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'runs' }, p => { tickMsg(); const r = p.new; if (r.course !== COURSE || S.runs.some(x => x.id === r.id)) return; S.runs.push(r); if (S.counts) S.counts.runs++; rebuild(); setTimeout(findBest, 2500); })
      .on('presence', { event: 'sync' }, () => { tickMsg(); const st = ch.presenceState(), names = []; for (const k in st) for (const m of st[k]) if (m.nick) names.push(m.nick); S.here = names.length; S.hereNames = names; S.feats.presence = true; draw(); })
      .on('broadcast', { event: 'p' }, ({ payload: p }) => { tickMsg(); if (!p || p.i === cid) return; const now = performance.now(), o = remotes.get(p.i);
        if (o) Object.assign(o, { n: p.n, s: p.s, d: p.d, y: p.y, v: p.v, t: now }); else remotes.set(p.i, { n: p.n, s: p.s, d: p.d, y: p.y, v: p.v, t: now, rs: p.s, rd: p.d, ry: p.y, spin: 0 }); })
      .subscribe(st => { S.joined = st === 'SUBSCRIBED'; if (S.joined) { S.feats.rt = true; track(); } draw(); });
  }
  async function track() { if (ch && S.joined && S.uid && S.nick) { try { await ch.track({ nick: S.nick, uid: S.uid }); S.tracked = true; } catch (e) { /* retried on the next sign-in or join */ } } }
  function send(now) {
    const R = drive.race; if (!ch || !S.joined || S.phase !== 'race' || !R || R.phase !== 'run') return;
    const n = remotes.size + 1, hz = Math.min(n > EV.busyAt ? EV.sendHzBusy : EV.sendHz, EV.maxMsgs / n);   // the whole room stays under 100 messages a second
    if (now - S.sentAt < 1000 / hz) return; S.sentAt = now; const c = drive.car;
    ch.send({ type: 'broadcast', event: 'p', payload: { i: cid, n: S.nick, s: +c.s.toFixed(1), d: +c.d.toFixed(2), y: +c.psi.toFixed(3), v: +Math.hypot(c.vx, c.vy).toFixed(1) } }); tickMsg();
  }
  // other players, interpolated towards where their last message says they are now; nearest few only, no collision
  let shown = [];
  function stepRemotes(dt, now) {
    for (const [k, o] of remotes) { if (now - o.t > 3000) { remotes.delete(k); continue; }
      const ts = o.s + o.v * Math.min(0.6, (now - o.t) / 1000), kk = Math.min(1, dt * 8);
      if (Math.abs(ts - o.rs) > 40) { o.rs = ts; o.rd = o.d; o.ry = o.y; } else { o.rs += (ts - o.rs) * kk; o.rd += (o.d - o.rd) * kk; o.ry = wrap(o.ry + wrap(o.y - o.ry) * kk); }
      o.spin += o.v * dt / 0.29; }
    const me = drive.car.s; shown = [...remotes.values()].filter(o => Math.abs(o.rs - me) < 500).sort((a, b) => Math.abs(a.rs - me) - Math.abs(b.rs - me)).slice(0, EV.nearest);
  }
  const tags = $('evTags'); let tagEls = [];
  function drawTags(vp) {
    while (tagEls.length < shown.length) { const el = document.createElement('div'); el.className = 'evName'; tags.appendChild(el); tagEls.push(el); }
    tagEls.forEach((el, i) => { const o = shown[i]; if (!o || !vp) { el.style.display = 'none'; return; }
      const p = tr.at(Math.max(1, Math.min(tr.length - 1, o.rs)), o.rd, 1.75), w = vp[3] * p[0] + vp[7] * p[1] + vp[11] * p[2] + vp[15]; if (w < 0.5) { el.style.display = 'none'; return; }
      const x = (vp[0] * p[0] + vp[4] * p[1] + vp[8] * p[2] + vp[12]) / w, y = (vp[1] * p[0] + vp[5] * p[1] + vp[9] * p[2] + vp[13]) / w; if (Math.abs(x) > 1.1 || Math.abs(y) > 1.1) { el.style.display = 'none'; return; }
      el.style.display = ''; el.style.transform = `translate(${((x * 0.5 + 0.5) * innerWidth).toFixed(1)}px,${((0.5 - y * 0.5) * innerHeight).toFixed(1)}px) translate(-50%,-100%)`; if (el.textContent !== o.n) el.textContent = o.n; });
  }

  // ---------- drawing ----------
  let drawT = 0, dirty = true; const draw = () => { dirty = true; };
  const tm = ms => fmt(ms / 1000);
  function paint() {
    dirty = false; const now = performance.now(); S.msgs = S.msgs.filter(t => now - t < 10000);
    const mine = S.uid ? S.board.findIndex(r => r.user_id === S.uid) : -1, top = S.board.slice(0, 10);
    $('evHere').innerHTML = S.feats.presence ? `<b>${S.here}</b> here now` : '';
    $('evBoard').innerHTML = S.feats.db ? `<div class="evH">Live board · ${esc(BOARD)}</div>` + (top.length ? `<ol>${top.map((r, i) => `<li class="${i === mine ? 'me' : ''}"><span>${i + 1}</span><span>${esc(r.nickname)}</span><span>${tm(r.time_ms)}</span></li>`).join('')}</ol>` : `<div class="evEmpty">No times yet. Set the first one.</div>`) + (mine >= 0 ? `<div class="evMine">Your best ${tm(S.board[mine].time_ms)} · rank ${mine + 1} of ${S.board.length}</div>` : '') : '';
    const c = S.counts || {}, rows = [];
    if (S.feats.auth || c.players_today > 0) rows.push(['Auth', c.players_today ?? 1, 'players signed in today']);
    if (S.feats.db) rows.push(['Database', c.runs ?? S.runs.length, 'runs saved']);
    if (S.feats.rt) rows.push(['Realtime', S.msgs.length, 'messages in the last 10 s']);
    if (S.feats.presence) rows.push(['Presence', S.here, 'here now']);
    if (S.feats.storage || c.replays > 0) rows.push(['Storage', c.replays ?? S.replayUp ?? 0, 'replays stored']);
    if (S.feats.edge) rows.push(['Edge Function', S.edgeMs + ' ms', 'last response']);
    $('evPanel').innerHTML = rows.length ? `<div class="evH">Live on Supabase</div>` + rows.map(r => `<div class="evRow" data-f="${r[0]}"><span>${r[0]}</span><b>${r[1]}</b><i>${r[2]}</i></div>`).join('') : '';
    $('evLast').innerHTML = S.last5.length ? 'Last finishers: ' + S.last5.map(r => `${esc(r.nickname)} ${tm(r.time_ms)}`).join(' · ') : S.attract === 'replay' && S.best ? `Now driving: ${esc(S.best.nickname)}'s best, ${tm(S.best.time_ms)}` : '';
    if (S.phase === 'result' && S.lastRes) { const r = S.lastRes, ms = Math.round(r.time * 1000);
      $('evRes').innerHTML = `<div class="evCard"><div class="evBig">${tm(ms)}</div><div class="evSub">${esc(S.nick)}${mine >= 0 ? ` · rank ${mine + 1} of ${S.board.length} · best ${tm(S.board[mine].time_ms)}` : ''}${S.saved ? ' · ' + esc(S.saved) : sb ? ' · saving…' : ''}</div><button id="evAgain">Again</button><div class="evHelp">Enter or tap</div></div>`; }
  }
  // ---------- frame (called by the game loop) ----------
  function frame(dt, vp) {
    const now = performance.now(), c = drive.car, R = drive.race;
    if (S.phase === 'landing') { if (S.attract === 'replay' && (drive.mode === 'idle' || state.view !== 'replay') && c.s < C.s1 - 60) { S.best = null; attract(); }   // a replay that does not reach the line is dropped
      else if (c.s >= C.s1 || drive.mode === 'idle' || c.t > 240) attract(); }
    else if (S.phase === 'race' && R && R.phase === 'done' && R.result) { const res = { ...R.result, log: R.result.restarted ? null : drive.inputLog() }; S.lastRes = res; setPhase('result'); saveRun(res); draw(); }
    if (S.testDrive && S.phase === 'race') { const v = Math.hypot(c.vx, c.vy), st = Math.min(tr.length - 1, c.s + 4 + 0.3 * v), tp = tr.at(st, drive.line.dAt(st), 0); drive.touch.steer = Math.max(-1, Math.min(1, 3.4 * wrap(Math.atan2(tp[0] - c.x, -(tp[2] - c.z)) - c.psi))); }   // test hook: steers like a player would, through the same assists
    send(now); stepRemotes(dt, now); drawTags(vp);
    if ((drawT -= dt) < 0 || dirty) { drawT = 0.5; paint(); }
  }

  attract(); draw();
  if (sb) { join(); loadRuns(); counts(); edge(); setInterval(counts, 20000); setInterval(edge, 60000);
    sb.auth.getSession().then(({ data }) => { if (data.session) { S.uid = data.session.user.id; S.feats.auth = true; rebuild(); } }); }   // a returning player keeps their anonymous account
  return { frame, remotes: () => shown.map(o => ({ s: o.rs, d: o.rd, yaw: o.ry, v: o.v, spin: o.spin })), S, go, again, attract, dbg: { drive, state } };
}
