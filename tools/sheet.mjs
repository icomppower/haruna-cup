// node tools/sheet.mjs <dir> <out.jpg> [cols] [tileW]  -> contact sheet of every png in dir
import sharp from 'sharp'; import fs from 'node:fs';
const [dir, out, cols = 3, tw = 640] = process.argv.slice(2), fl = fs.readdirSync(dir).filter(f => f.endsWith('.png')).sort(), C = +cols, TW = +tw;
const m0 = await sharp(dir + '/' + fl[0]).metadata(), TH = Math.round(TW * m0.height / m0.width);
const comp = await Promise.all(fl.map(async (f, i) => ({ input: await sharp(dir + '/' + f).resize(TW, TH).toBuffer(), left: (i % C) * TW, top: Math.floor(i / C) * TH })));
await sharp({ create: { width: C * TW, height: TH * Math.ceil(fl.length / C), channels: 3, background: '#000' } }).composite(comp).jpeg({ quality: 88 }).toFile(out);
console.log(out, fl.join(' '));
