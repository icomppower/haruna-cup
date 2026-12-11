// node tools/bench.mjs [--vs] (two-car battle on the sprint course) [--cam] (phase 1 60 s camera run; default is the bot's full descent) [--mode 0|1] [--w 2560 --h 1440] [--novsync] [--scale 1]  -> 60 s road run, prints PERF {...}
import { open } from './lib.mjs';
const a = process.argv.slice(2), opt = k => { const i = a.indexOf('--' + k); return i < 0 ? null : a[i + 1]; }, w = +(opt('w') || 2560), h = +(opt('h') || 1440);
const S = await open(`?bench${a.includes('--cam') ? '=cam' : a.includes('--vs') ? '=vs' : ''}&w=${w}&h=${h}&mode=${opt('mode') || 0}${opt('scale') ? '&scale=' + opt('scale') : ''}${opt('course') ? '&course=' + opt('course') : ''}`, { w: 1280, h: 720, headless: !a.includes('--headed'), extra: ['--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling', ...(a.includes('--novsync') ? ['--disable-gpu-vsync', '--disable-frame-rate-limit'] : [])] });
await S.p.waitForFunction('window.__perf', null, { timeout: 720000 });
console.log('errors', S.errs()); await S.close();
