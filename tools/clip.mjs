// One video clip, frame-exact: node tools/clip.mjs <out.mp4> --course haruna --t0 30 --len 8 [--mode 0|1] [--kind vs] [--o '{"cam":"tv","watch":true}'] [--w 1920 --h 1080] [--car id] [--seed 1]
// Renders 60 fps frames through window.__clipFrame (2 sim steps each) and the game audio offline on the same clock, then muxes them.
import fs from 'node:fs'; import { spawn } from 'node:child_process'; import { open } from './lib.mjs';
const a = process.argv.slice(2), out = a[0], opt = (k, d) => { const i = a.indexOf('--' + k); return i < 0 ? d : a[i + 1]; };
const w = +opt('w', 1920), h = +opt('h', 1080), len = +opt('len', 8), t0 = +opt('t0', 10), mode = +opt('mode', 0), kind = opt('kind', 'vs'), o = JSON.parse(opt('o', '{}')), N = Math.round(len * 60);
const S = await open(`?course=${opt('course', 'haruna')}&cap&w=${w}&h=${h}${opt('car') ? '&car=' + opt('car') : ''}${opt('dir') ? '&dir=' + opt('dir') : ''}`, { w, h }), p = S.p;
await p.waitForFunction('window.__ready', null, { timeout: 180000 });
await p.evaluate(v => { Math.random = (s => () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296)(v >>> 0); }, +opt('seed', 1));   // the race's random form is seeded so a scouted race renders the same
console.log('start', JSON.stringify(await p.evaluate(([k, t, m, o, l]) => __clipStart(k, t, m, o, l), [kind, t0, mode, o, len])));
const vtmp = out.replace(/\.mp4$/, '.v.mp4'), atmp = out.replace(/\.mp4$/, '.wav');
const ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', '60', '-c:v', 'mjpeg', '-i', '-', '-c:v', 'libx264', '-preset', 'slow', '-crf', '15', '-pix_fmt', 'yuv420p', vtmp], { stdio: ['pipe', 'inherit', 'inherit'] });
const t1 = Date.now(); for (let i = 0; i < N; i++) { const b = Buffer.from(await p.evaluate(() => __clipFrame()), 'base64'); if (!ff.stdin.write(b)) await new Promise(r => ff.stdin.once('drain', r)); if (i % 120 === 0) console.log(i, JSON.stringify(await p.evaluate(() => __clipCar())), ((Date.now() - t1) / (i + 1)).toFixed(0) + ' ms/f'); }
ff.stdin.end(); await new Promise(r => ff.on('close', r));
fs.writeFileSync(atmp, Buffer.from(await p.evaluate(() => __clipAudio()), 'base64'));
console.log('end', JSON.stringify(await p.evaluate(() => __clipCar())), 'errors', S.errs()); await S.close();
await new Promise(r => spawn('ffmpeg', ['-y', '-loglevel', 'error', '-i', vtmp, '-i', atmp, '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '256k', '-shortest', out], { stdio: 'inherit' }).on('close', r));
fs.unlinkSync(vtmp); console.log('wrote', out); process.exit(0);
