// Overpass fetch with mirror fallback and an on-disk cache (data/raw/osm/<name>.json, gitignored).
// Data: © OpenStreetMap contributors (ODbL).
import fs from 'node:fs'; import path from 'node:path';
const ROOT = path.resolve(import.meta.dirname, '..'), DIR = path.join(ROOT, 'data/raw/osm');
const MIRRORS = ['https://overpass-api.de/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter', 'https://overpass.kumi.systems/api/interpreter', 'https://overpass.private.coffee/api/interpreter'];
export async function overpass(name, query, { refresh = false } = {}) {
  fs.mkdirSync(DIR, { recursive: true });
  const f = path.join(DIR, name + '.json');
  if (!refresh && fs.existsSync(f)) return JSON.parse(fs.readFileSync(f, 'utf8'));
  let last;
  for (let round = 0; round < 4; round++) for (const m of MIRRORS) {
    try {
      const r = await fetch(m, { method: 'POST', headers: { 'User-Agent': 'touge-track-builder/0.2', 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'data=' + encodeURIComponent(query), signal: AbortSignal.timeout(180000) });
      const t = await r.text();
      if (!r.ok || !t.trimStart().startsWith('{')) { last = `${m} ${r.status} ${t.slice(0, 120)}`; continue; }
      const j = JSON.parse(t); if (j.remark && /runtime error|timed out/i.test(j.remark)) { last = m + ' ' + j.remark; continue; }
      fs.writeFileSync(f, t); return j;
    } catch (e) { last = `${m} ${e.message}`; }
    await new Promise(s => setTimeout(s, 4000 * (round + 1)));
  }
  throw new Error('overpass failed: ' + last);
}
// roads in a bbox [s, w, n, e]; filter is an Overpass tag filter string
export const roadsQuery = (bb, filter = '["highway"~"^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|motorway_link|trunk_link|primary_link|secondary_link|tertiary_link)$"]') =>
  `[out:json][timeout:170];(way${filter}(${bb.join(',')}););out tags geom;(node["traffic_calming"](${bb.join(',')}););out;`;
