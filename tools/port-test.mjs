// node tools/port-test.mjs SCENE [FROM TO]     readable port (web/js/port) against the bit-exact recompile, frame by frame
// SCENE = a | c | d | h, frames FROM..TO inclusive (default: the whole scene; a later FROM runs only the logic of the frames before it in the port).
// Compares the whole 640x400 RGB565 screen: the demo runs in high colour, so there is no separate palette, palettes are part of the pixels.
// Also checks that both end at the same frame when TO is past the end.  Exit code 0 = every compared frame identical.  FROM shows the port's
// seek: use it with split ranges.  STANDALONE=1: scene H gets no picture from scene G for its frame 0 (default: taken from the oracle).
import fs from 'fs';
import {readPcx} from '../web/js/port/pcx.js';
import {SCENES} from '../web/js/port/scenes.js';
const [id, from = '0', to = '99999'] = process.argv.slice(2), scene = SCENES[id], first = +from, last = +to;
if (!scene || !(first <= last)) { console.error('usage: node tools/port-test.mjs ' + Object.keys(SCENES).join('|') + ' [FROM TO]'); process.exit(2); }
const web = new URL('../web/', import.meta.url), song = JSON.parse(fs.readFileSync(new URL('assets/system-times.json', web)));

// the oracle
const recompiled = await import(new URL(`js/plastik-${id}-scene.mjs`, web)), runtime = await import(new URL('js/x86rt.mjs', web));
const oracle = new recompiled[id.toUpperCase() + 'Scene'](recompiled.unpackInit(fs.readFileSync(new URL(`assets/plastik-${id}-init.bin`, web))), song, scene.firstFrame);

// the port
const files = Object.fromEntries(scene.files.map(name => [name, readPcx(fs.readFileSync(new URL('assets/port/' + name, web)))]));
const options = {};
if (scene.model) options.model = new Int16Array(new Uint8Array(fs.readFileSync(new URL('assets/port/' + scene.model, web))).buffer);
if (id === 'h' && !process.env.STANDALONE) {
  const buffer = runtime.rd32(0xebea3c);           // scene G's last 8-bit picture, an input of scene H
  options.leftover = runtime.m8.slice(buffer, buffer + 640 * 300);
  console.log('scene H: the leftover picture of scene G shown in frame 0 comes from the oracle (scene G is not ported)');
}
const port = scene.create(files, song, options), screen = new Uint16Array(640 * 400), picture = screen.subarray(640 * 50, 640 * 350);

let nonBlack = 0, compared = 0, different = 0, milliseconds = 0, ended = false;
for (let n = 0; n <= last; n++) {
  const expected = oracle.step();
  if (!expected) { ended = true; break; }
  if (n < first) continue;
  const start = performance.now(), alive = port.frame(n, picture);
  milliseconds += performance.now() - start;
  const reference = new Uint16Array(expected.buffer, expected.byteOffset, 640 * 400);
  let pixels = 0;
  if (reference.some(v => v)) nonBlack++; else if (process.env.ALL) console.log(`frame ${n}: reference is black`);
  if (alive) { for (let i = 0; i < screen.length; i++) if (screen[i] !== reference[i]) pixels++; } else pixels = screen.length;
  compared++;
  if (pixels) { different++; if (different <= 10 || process.env.ALL) console.log(`frame ${n}: ${alive ? pixels + ' pixels differ' : 'the port has already ended'}`); }
}
let endOk = true;
if (ended) { endOk = !port.frame(first + compared, picture); console.log('end of the scene after the same frame:', endOk ? 'yes' : 'NO'); }
console.log(`scene ${id}: frames ${first}..${first + compared - 1}, ${compared} compared (${nonBlack} not black), ${different} differing, port ${(milliseconds / compared).toFixed(1)} ms/frame`);
process.exit(different || !compared || !endOk ? 1 : 0);
