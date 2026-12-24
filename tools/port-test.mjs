// node tools/port-test.mjs SCENE [FROM TO]     readable port (web/js/port) against the bit-exact recompile, frame by frame
// SCENE = a | b | c | d | e | f | g | h, frames FROM..TO inclusive (default: the whole scene; a later FROM runs only the logic of the frames before it in the port).
// Compares the whole 640x400 RGB565 screen: the demo runs in high colour, so there is no separate palette, palettes are part of the pixels.
// Also checks that both end at the same frame when TO is past the end.  Exit code 0 = every compared frame identical.  FROM shows the port's
// seek: use it with split ranges.  STANDALONE=1: scenes B, E and H start without the picture of the scene before, so their frame 0 differs.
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
const files = Object.fromEntries(scene.files.map(name => {
  const bytes = new Uint8Array(fs.readFileSync(new URL('assets/port/' + name, web)));
  return [name, name.endsWith('.pcx') ? readPcx(bytes) : bytes];
}));
const options = {};
if (scene.model) options.model = new Int16Array(new Uint8Array(fs.readFileSync(new URL('assets/port/' + scene.model, web))).buffer);
const leftovers = {b: [0xebea78, 2], e: [0xebea78, 2], h: [0xebea3c, 1]};   // pointer to the picture buffer, bytes per pixel
if (leftovers[id] && !process.env.STANDALONE) {
  const [pointer, size] = leftovers[id], buffer = runtime.rd32(pointer), bytes = runtime.m8.slice(buffer, buffer + 640 * 300 * size);
  options.leftover = size === 2 ? new Uint16Array(bytes.buffer) : bytes;
  console.log(`scene ${id}: the picture that the scene before left behind, shown in frame 0, comes from the oracle`);
}
const port = scene.create(files, song, options), screen = new Uint16Array(640 * 400), picture = screen.subarray(640 * 50, 640 * 350);

let nonBlack = 0, compared = 0, different = 0, milliseconds = 0, ended = false;
for (let n = 0; n <= last; n++) {
  let expected;
  try { expected = oracle.step(); } catch (error) {
    // the recompile of scene G has no code for the end of the scene, it stops there with this error
    if (id !== 'g' || !/non-generated function 4990c/.test(error.message)) throw error;
  }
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
