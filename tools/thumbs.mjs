// node tools/thumbs.mjs OUT_DIR FRAME...     frames of the port as binary PPM files (640x400)
import fs from 'fs'; import {makeDemo} from './lib.mjs';
const [out, ...frames] = process.argv.slice(2), demo = makeDemo();
for (const k of frames) {
  const rgb = Buffer.alloc(640 * 400 * 3);
  demo.frame(+k).forEach((c, i) => { rgb[i * 3] = (c >> 11) * 255 / 31; rgb[i * 3 + 1] = (c >> 5 & 63) * 255 / 63; rgb[i * 3 + 2] = (c & 31) * 255 / 31; });
  fs.writeFileSync(`${out}/g${k.padStart(4, '0')}.ppm`, Buffer.concat([Buffer.from('P6 640 400 255\n'), rgb]));
}
