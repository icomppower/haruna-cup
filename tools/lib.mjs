// shared harness bits: static server for dist/ + Chromium on Metal WebGPU
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import { chromium } from 'playwright';
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.jpg': 'image/jpeg' };
export function serve(dir = 'dist') {
  return new Promise(res => { const s = http.createServer((q, r) => { const f = path.join(dir, decodeURIComponent(q.url.split('?')[0]).replace(/^\/$/, '/index.html')); fs.readFile(f, (e, b) => { if (e) { r.writeHead(404); r.end(); } else { r.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); r.end(b); } }); }).listen(0, '127.0.0.1', () => res({ url: `http://127.0.0.1:${s.address().port}/`, close: () => s.close() })); });
}
export const GPU_ARGS = ['--enable-unsafe-webgpu', '--enable-features=WebGPU', '--use-angle=metal', '--ignore-gpu-blocklist'];
export async function open(query, { w = 2560, h = 1440, headless = true, extra = [], touch = false } = {}) {
  const srv = await serve(), b = await chromium.launch({ headless, args: [...GPU_ARGS, ...extra] }), p = await b.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1, ...(touch ? { hasTouch: true, isMobile: true } : {}) });
  let errs = 0; p.on('console', m => { const t = m.text(); if (m.type() === 'error') { errs++; console.log('[page]', t.slice(0, 1200)); } else if (t.startsWith('PERF')) console.log(t); }); p.on('pageerror', e => { errs++; console.log('[pageerror]', e.message); });
  await p.goto(srv.url + query);
  return { p, b, srv, errs: () => errs, close: async () => { await b.close(); srv.close(); } };
}
