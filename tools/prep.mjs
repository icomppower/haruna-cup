// node tools/prep.mjs shots/rN  -> critic/ : per-pose overview + native crops, run contact sheets, burst strips
import sharp from 'sharp'; import fs from 'node:fs';
const D = process.argv[2], R = D + '/raw/', C = D + '/critic/'; fs.mkdirSync(C, { recursive: true });
for (const f of fs.readdirSync(R).filter(f => f.startsWith('pose'))) {
  const n = f.replace('.png', '');
  await sharp(R + f).resize(1280).png().toFile(C + n + '_overview.png');
  await sharp(R + f).extract({ left: 640, top: 500, width: 1280, height: 720 }).toFile(C + n + '_crop_centre.png');
  await sharp(R + f).extract({ left: 0, top: 720, width: 1280, height: 720 }).toFile(C + n + '_crop_lowleft.png');
}
const sheet = async (pre, out, cols = 4, tw = 480) => { const fl = fs.readdirSync(D + '/run').filter(f => f.startsWith(pre)).sort(); if (!fl.length) return; const th = tw * 9 / 16; const comp = await Promise.all(fl.map(async (f, i) => ({ input: await sharp(D + '/run/' + f).resize(tw, th).toBuffer(), left: (i % cols) * tw, top: Math.floor(i / cols) * th }))); await sharp({ create: { width: cols * tw, height: th * Math.ceil(fl.length / cols), channels: 3, background: '#000' } }).composite(comp).png().toFile(C + out); };
await sheet('fly_dusk', 'run_dusk_sheet_t2.5-57.5s_every5s.png'); await sheet('fly_night', 'run_night_sheet_t2.5-57.5s_every5s.png');
for (const f of fs.readdirSync(D + '/run').filter(f => /fly_(dusk_12|dusk_42|night_27|night_52)/.test(f))) fs.copyFileSync(D + '/run/' + f, C + f.replace('.png', '_native720.png'));
const bf = fs.readdirSync(D + '/burst').sort();
for (let b = 0; b < bf.length; b += 3) { const comp = await Promise.all(bf.slice(b, b + 3).map(async (f, i) => ({ input: await sharp(D + '/burst/' + f).extract({ left: 880, top: 420, width: 800, height: 600 }).toBuffer(), left: i * 800, top: 0 }))); await sharp({ create: { width: 2400, height: 600, channels: 3, background: '#000' } }).composite(comp).png().toFile(C + `burst${b / 3 + 1}_3_consecutive_frames_native_crop.png`); }
console.log('critic set:', fs.readdirSync(C).length, 'files'); console.log(fs.readdirSync(C).join('\n'));
