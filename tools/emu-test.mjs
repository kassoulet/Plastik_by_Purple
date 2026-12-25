// node tools/emu-test.mjs CRC.JSON     the recompile against a run of the original in the emulator, picture by picture (CRC32 of 640x400 RGB565).
// CRC.JSON is written by re/harness.py (see the README): K=3 for the normal rate, K=1 together with PLASTIK_TICKS=1 here.
// The emulator's flip k + 1 shows picture k.  Exit code 0 = every picture that the emulator showed is identical.
import fs from 'fs';
import {crc32} from 'zlib';
import {SCENES} from '../web/js/port/scenes.js';
import {readSong, TIMES} from './lib.mjs';
import {makeOracle} from './oracle.mjs';
const flips = JSON.parse(fs.readFileSync(process.argv[2])), song = readSong(), carry = {};
let total = 0, bad = 0;
for (const id of Object.keys(SCENES)) {
  const oracle = await makeOracle(id, song, carry), first = TIMES.first(id);
  let compared = 0, different = 0, n = 0;
  for (let screen; (screen = oracle.step()); n++) {
    const wanted = flips[first + n + 1];
    if (wanted === undefined) continue;
    compared++;
    if (crc32(new Uint8Array(screen.buffer, screen.byteOffset, screen.byteLength)) !== wanted && ++different <= 5) console.log(`scene ${id}: picture ${n} differs`);
  }
  console.log(`scene ${id}: ${n} pictures, ${compared} compared, ${different} differing`);
  total += compared; bad += different;
}
console.log(`${total} pictures compared, ${bad} differing; the emulator made ${flips.length} flips`);
process.exit(bad || !total ? 1 : 0);
