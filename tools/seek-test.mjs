// node tools/seek-test.mjs     (PLASTIK_TICKS=1: a picture for every tick)     jumps in the port against its own chained run: both sides of every scene start, the ends, and other frames,
// each reached (1) by a fresh demo that starts there and (2) by one demo that jumps through all of them in a mixed order.
// Compares hashes of the whole screen.  Exit code 0 = all equal.  Prints the slowest jumps.
import {createHash} from 'crypto';
import {SCENES} from '../web/js/port/scenes.js';
import {makeDemo, TIMES} from './lib.mjs';
const FRAME_COUNT = TIMES.frameCount;
const hash = screen => createHash('sha1').update(new Uint8Array(screen.buffer)).digest('hex');
const starts = Object.keys(SCENES).map(TIMES.first), targets = new Set([FRAME_COUNT - 1]);
for (const start of starts) for (const offset of [-2, -1, 0, 1, 2, 3, 100, 137, 220]) if (start + offset >= 0 && start + offset < FRAME_COUNT) targets.add(start + offset);
for (let i = 0; i < 40; i++) targets.add((i * 1609 + 37) % FRAME_COUNT);
const list = [...targets], chain = makeDemo(), want = new Map();
for (let k = 0; k < FRAME_COUNT; k++) { const screen = chain.frame(k); if (targets.has(k)) want.set(k, hash(screen)); }
let bad = 0; const times = [];
const check = (how, demo, k) => {
  const start = performance.now(), screen = demo.frame(k); times.push([performance.now() - start, `${how} ${k}`]);
  if (hash(screen) !== want.get(k)) { bad++; console.log(`${how}: frame ${k} differs from the chained run`); }
};
for (const k of list) check('fresh start at', makeDemo(), k);
const jumper = makeDemo(), mixed = list.map((k, i) => [(i * 7919) % list.length + i / 1e4, k]).sort((a, b) => a[0] - b[0]).map(x => x[1]);
for (const k of [...mixed, ...list.sort((a, b) => b - a)]) { check('jump to', jumper, k); if (k % 3 === 0) check('same frame again', jumper, k); }
times.sort((a, b) => b[0] - a[0]);
console.log('slowest:', times.slice(0, 6).map(([ms, what]) => `${what}: ${ms.toFixed(0)} ms`).join(', '));
console.log(`${times.length} jumps to ${list.length} frames, ${bad} differing`);
process.exit(bad ? 1 : 0);
