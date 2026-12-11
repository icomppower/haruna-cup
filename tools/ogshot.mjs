// node tools/ogshot.mjs — 1200x630 screenshot of the landing screen for the page preview (public/og.jpg), plus check shots.
import { serve, GPU_ARGS } from './lib.mjs'; import { chromium } from 'playwright';
const out = process.argv[2] || 'public/og.jpg', srv = await serve();
for (const [w, h, f, touch] of [[1200, 630, out, false], [390, 844, process.argv[3], true]]) { if (!f) continue;
  const b = await chromium.launch({ headless: true, args: GPU_ARGS }), p = await b.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1, ...(touch ? { hasTouch: true, isMobile: true } : {}) });
  await p.goto(srv.url); await p.waitForFunction(() => window.__ready && window.__event); await new Promise(r => setTimeout(r, 9000));
  await p.screenshot({ path: f, type: 'jpeg', quality: 86 }); await b.close(); }
srv.close();
