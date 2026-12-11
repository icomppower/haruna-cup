import sharp from 'sharp'; import fs from 'node:fs';
const D = process.argv[2], C = D + '/critic/', names = ['dusk_front34', 'dusk_rear34', 'dusk_side', 'night_front34', 'night_rear34', 'dusk_hairpin_angled'];
fs.readdirSync(D + '/park').sort().forEach((f, i) => { }); let i = 0;
for (const f of fs.readdirSync(D + '/park').sort((a, b) => parseInt(a.slice(4)) - parseInt(b.slice(4)))) { const n = `car${i + 1}_${names[i]}`; await sharp(D + '/park/' + f).resize(1280).png().toFile(C + n + '_overview.png'); await sharp(D + '/park/' + f).extract({ left: 640, top: 420, width: 1280, height: 720 }).toFile(C + n + '_crop_centre.png'); i++; }
const sheet = async (pre, out) => { const fl = fs.readdirSync(D + '/run').filter(f => f.startsWith(pre)).sort(), tw = 480, th = 270; const comp = await Promise.all(fl.map(async (f, k) => ({ input: await sharp(D + '/run/' + f).resize(tw, th).toBuffer(), left: (k % 4) * tw, top: Math.floor(k / 4) * th }))); await sharp({ create: { width: 4 * tw, height: th * Math.ceil(fl.length / 4), channels: 3, background: '#000' } }).composite(comp).png().toFile(C + out); };
await sheet('bot_dusk', 'chase_dusk_sheet_12_frames_t15-290s.png'); await sheet('bot_night', 'chase_night_sheet_12_frames_t15-290s.png');
for (const f of fs.readdirSync(D + '/native')) await sharp(D + '/native/' + f).resize(1280).png().toFile(C + 'game_' + f.replace('bot_', '').replace('.png', '') + '_1280.png');
for (const k of [3, 6]) await sharp(D + `/poses/pose${k}.png`).resize(1280).png().toFile(C + `phase1_view${k}_no_car_1280.png`);
console.log('critic set:', fs.readdirSync(C).length); console.log(fs.readdirSync(C).join('\n'));
