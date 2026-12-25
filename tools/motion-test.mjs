// node tools/motion-test.mjs [SCENES]     does anything move per picture instead of per tick?  Runs the port of each scene twice from the same
// tick, at 3 and at 1 ticks per picture, and compares the pictures drawn after the same number of logic steps.  A scene that depends only on
// the ticks gives equal pictures.  For scenes that show a picture later than they draw it, the drawn picture is compared.
import {SCENES} from '../web/js/port/scenes.js';
import {makeDemo, readSong} from './lib.mjs';
const demo = makeDemo(), song = readSong(), blank = () => new Uint16Array(640 * 300);
for (const id of process.argv[2] ?? 'abcdefgh') {
  const scene = SCENES[id], length = demo.times.lengthOf(id), [slow, fast] = [3, 1].map(ticks => {
    const options = {leftover: demo.leftoverFor(id), rate: [scene.firstFrame * 3 / ticks, ticks]};
    if (scene.model) options.model = new Int16Array(demo.files[scene.model].slice().buffer);
    return {runner: scene.create(demo.files, song, options), screen: blank()};
  });
  if (id === 'e') { fast.runner.effect.leftBySwarm = slow.runner.effect.leftBySwarm; fast.runner.effect.reset(); }      // same start values
  const delayed = !!slow.runner.effect.show, drawn = ({runner, screen}) => delayed ? runner.effect.picture ?? runner.effect.coverage : screen;
  let compared = 0, different = 0, worst = 0, at = -1;
  for (let n = delayed ? 2 : 0; n < length; n++) {
    slow.runner.frame(n, slow.screen);
    for (const target = delayed ? 3 * n - 2 : 3 * n; at < target;) fast.runner.frame(++at, fast.screen);
    const a = drawn(slow), b = drawn(fast); let pixels = 0;
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) pixels++;
    compared++; if (pixels) different++; worst = Math.max(worst, pixels);
  }
  console.log(`scene ${id}: ${compared} pictures compared, ${different} differing, at most ${worst} pixels`);
}
