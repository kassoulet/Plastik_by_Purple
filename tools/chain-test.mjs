// node tools/chain-test.mjs [SCENES]     (PLASTIK_TICKS=1: a picture for every tick)     the port played in one run from frame 0, against the bit-exact recompile, frame by frame
// SCENES (default abcdefgh): scenes to compare; the port always runs from frame 0 to the last of them.  Nothing in the port comes from the
// recompile, not even the pictures left behind by earlier scenes.  The recompile hands over what its own scenes left (compared with the snapshots,
// which come from the run at 3 ticks per picture).  Prints one line per scene; exit code 0 = every compared frame identical.
import {SCENES} from '../web/js/port/scenes.js';
import {makeDemo, readSong, TICKS, TIMES} from './lib.mjs';
import {makeOracle} from './oracle.mjs';
const compare = process.argv[2] ?? 'abcdefgh', demo = makeDemo(), song = readSong(), ids = Object.keys(SCENES);
let bad = 0, total = 0;
const carry = {}, budget = TICKS * 1000 / 70;
for (const id of ids) {
  const first = TIMES.first(id), end = first + TIMES.lengthOf(id), oracle = compare.includes(id) ? await makeOracle(id, song, carry) : null;
  for (const line of oracle?.report ?? []) console.log(`scene ${id} gets the ${line}`);
  let different = 0, milliseconds = 0, worst = 0, slow = 0;
  for (let k = first; k < end; k++) {
    const start = performance.now(), screen = demo.frame(k), spent = performance.now() - start;
    milliseconds += spent; worst = Math.max(worst, spent); if (spent > budget) slow++;
    if (!oracle) continue;
    const reference = oracle.step(); let pixels = 0;
    if (!reference) { console.log(`frame ${k}: the recompile has already ended`); different++; continue; }
    for (let p = 0; p < screen.length; p++) if (screen[p] !== reference[p]) pixels++;
    if (pixels && ++different <= 5) console.log(`frame ${k} (${id} ${k - first}): ${pixels} pixels differ`);
  }
  const sameEnd = !oracle || !oracle.step();
  console.log(`scene ${id}: frames ${first}..${end - 1}, ${oracle ? `${end - first} compared, ${different} differing, same end: ${sameEnd ? 'yes' : 'NO'}` : 'not compared'}, `
    + `port mean ${(milliseconds / (end - first)).toFixed(1)} ms, worst ${worst.toFixed(1)} ms, ${slow} over ${budget.toFixed(1)} ms`);
  if (oracle) { total += end - first; bad += different + !sameEnd; }
  if (compare.indexOf(id) === compare.length - 1) break;
}
console.log(`chained run: ${total} frames compared, ${bad} problems`);
process.exit(bad || !total ? 1 : 0);
