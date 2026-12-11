// node tools/sbcheck.mjs — proves the Supabase side works, using only the publishable key from .env.local.
// Test rows use the nickname "sbcheck"; delete them afterwards from the dashboard (never with a service role key in code).
import { createClient } from '@supabase/supabase-js'; import fs from 'node:fs';
const env = {}; for (const l of fs.readFileSync(new URL('../.env.local', import.meta.url), 'utf8').split('\n')) { const m = l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/); if (m) env[m[1]] = m[2]; }
const mk = () => createClient(env.SUPABASE_URL, env.SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false } });
const a = mk(), b = mk(), out = [], line = (n, ok, note = '') => { out.push(ok); console.log(`${n}. ${ok ? 'PASS' : 'FAIL'} ${note}`); };
const wait = (ms) => new Promise(r => setTimeout(r, ms));
const joined = ch => new Promise((res, rej) => { const t = setTimeout(() => rej(new Error('subscribe timeout')), 10000); ch.subscribe(s => { if (s === 'SUBSCRIBED') { clearTimeout(t); res(); } }); });
try {
  const si = await a.auth.signInAnonymously(); line(1, !si.error && !!si.data.user, 'anonymous sign-in returns a user' + (si.error ? ': ' + si.error.message : ''));
  const ins = await a.from('runs').insert({ nickname: 'sbcheck', course: 'sbcheck', time_ms: 61234 }).select().single(); line(2, !ins.error, 'insert of a test run' + (ins.error ? ': ' + ins.error.message : ''));
  const sel = await a.from('runs').select('id,time_ms').eq('id', ins.data?.id ?? '00000000-0000-0000-0000-000000000000'); line(3, !sel.error && sel.data.length === 1 && sel.data[0].time_ms === 61234, 'select returns that run');
  let got = null, dbReady = false; const ch = b.channel('sbcheck-db').on('system', {}, m => { if (m.extension === 'postgres_changes' && m.status === 'ok') dbReady = true; }).on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'runs' }, p => { if (p.new.nickname === 'sbcheck' && p.new.time_ms === 62345) got = p.new; });
  await joined(ch); for (let i = 0; i < 40 && !dbReady; i++) await wait(250); await a.from('runs').insert({ nickname: 'sbcheck', course: 'sbcheck', time_ms: 62345 });
  for (let i = 0; i < 40 && !got; i++) await wait(250); line(4, !!got, 'Realtime subscription receives a second insert');
  const bad = await a.from('runs').insert({ nickname: 'sbcheck', course: 'sbcheck', time_ms: 1000 }); line(5, !!bad.error, 'insert with time_ms 1000 is rejected' + (bad.error ? ` (${bad.error.code})` : ''));
  let heard = null; const c1 = a.channel('sbcheck-bc'), c2 = b.channel('sbcheck-bc').on('broadcast', { event: 'p' }, m => { heard = m.payload; });
  await joined(c2); await joined(c1); await c1.send({ type: 'broadcast', event: 'p', payload: { s: 5500, d: 0, yaw: 0, speed: 20 } });
  for (let i = 0; i < 40 && !heard; i++) await wait(250); line(6, !!heard && heard.s === 5500, 'Broadcast received by a second client');
} catch (e) { console.log('ERROR', e.message); out.push(false); }
console.log(out.length === 6 && out.every(Boolean) ? 'SBCHECK PASS' : 'SBCHECK FAIL'); process.exit(out.every(Boolean) && out.length === 6 ? 0 : 1);
