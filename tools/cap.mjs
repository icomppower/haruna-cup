// node tools/cap.mjs <outdir> [--w 2560 --h 1440] [--poses] [--fly "t,mode;..."] [--look "ex,ey,ez,tx,ty,tz,mode,fov;..."] [--rig "s,mode;..."]
import fs from 'node:fs'; import path from 'node:path'; import { open } from './lib.mjs';
const a = process.argv.slice(2), out = a[0], opt = k => { const i = a.indexOf('--' + k); return i < 0 ? null : a[i + 1] ?? true; }, has = k => a.includes('--' + k);
const w = +(opt('w') || 2560), h = +(opt('h') || 1440); fs.mkdirSync(out, { recursive: true });
const S = await open(`?cap&w=${w}&h=${h}${opt("car") ? "&car=" + opt("car") : ""}`, { w, h }), p = S.p;
await p.waitForFunction('window.__ready', null, { timeout: 90000 }).catch(() => console.log('not ready'));
const snap = n => p.screenshot({ path: path.join(out, n + '.png') });
if (has('poses')) for (let i = 0; i < 6; i++) { await p.evaluate(i => __pose(i), i); await snap(`pose${i + 1}`); if (has('both')) { await p.evaluate(i => __pose(i, 1 - __w.POSES[i].mode), i); await snap(`pose${i + 1}_alt`); } }
if (opt('fly')) for (const q of opt('fly').split(';')) { const [t, m] = q.split(',').map(Number); await p.evaluate(([t, m]) => __fly(t, m || 0), [t, m]); await snap(`fly_${m ? 'night' : 'dusk'}_${String(t.toFixed(2)).padStart(5, '0')}`); }
if (opt('look')) { let k = 0; for (const q of opt('look').split(';')) { const v = q.split(',').map(Number); await p.evaluate(v => __look(v.slice(0, 3), v.slice(3, 6), v[6] || 0, v[7] || 60, true), v); await snap(`look${k++}`); } }
if (opt('rig')) for (const q of opt('rig').split(';')) { const [s, m, back = 0, up = 0] = q.split(',').map(Number); await p.evaluate(([s, m, back, up]) => { const e = __at(s, -1.55, 1.35 + up), t = __at(s + 16, -1.0, 0.9); return __look(e, t, m || 0, 62, true); }, [s, m, back, up]); await snap(`rig_${s}_${m ? 'night' : 'dusk'}`); }
// --bot "t,mode,cam;..."  bot fast-forwarded to time t, framed by the game camera (cam: chase|bumper)
if (opt('bot')) for (const q of opt('bot').split(';')) { const [t, m, cam = 'chase'] = q.split(','); const r = await p.evaluate(([t, m, cam]) => __bot(t, m, cam), [+t, +m || 0, cam]); await snap(`bot_${+m ? 'night' : 'dusk'}_${cam}_${String((+t).toFixed(1)).padStart(5, '0')}`); console.log(JSON.stringify(r)); }
// --park "s,d,yawDeg,steer,mode,dist,azDeg,height,fov;..."  parked car with an orbit camera around it
if (opt('park')) { let k = 0; for (const q of opt('park').split(';')) { const [s, d, yaw, steer, m, dist, az, h, fov] = q.split(',').map(Number); await p.evaluate(([s, d, yaw, steer, m, dist, az, h, fov]) => { const c = __park(s, d, yaw, steer), a = __w.drive.car.psi + az * Math.PI / 180; return __look([c[0] + Math.sin(a) * dist, c[1] + h, c[2] - Math.cos(a) * dist], [c[0], c[1] + 0.55, c[2]], m, fov, true); }, [s, d, yaw, steer, m, dist, az, h, fov]); await snap(`park${k++}_${m ? 'night' : 'dusk'}`); } }
console.log('errors', S.errs()); await S.close();
