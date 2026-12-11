// node tools/live.mjs [url]  -> loads the deployed page on Metal Chromium, reports errors and the HUD line
import { chromium } from 'playwright'; import { GPU_ARGS } from './lib.mjs';
const url = process.argv[2] || 'https://touge-track.vercel.app/';
const b = await chromium.launch({ headless: true, args: GPU_ARGS }), p = await b.newPage({ viewport: { width: 1280, height: 720 } });
let errs = 0; p.on('console', m => { if (m.type() === 'error') { errs++; console.log('[page]', m.text().slice(0, 300)); } }); p.on('pageerror', e => { errs++; console.log('[pageerror]', e.message); });
await p.goto(url); await p.waitForFunction('window.__ready', null, { timeout: 90000 }); await p.waitForTimeout(3000);
console.log(url, '|', await p.evaluate(() => document.getElementById('stat').textContent), '| errors', errs);
await b.close();
