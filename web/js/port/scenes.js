// The ported scenes: which files they need, where they start, and how to get their frame n.
// frame(n, screen) draws frame n (0 = first) of the scene into a 640x300 RGB565 picture and returns false once the scene is over.
// Going forward runs the logic steps in between, going back restarts the logic from the start of the scene (a few thousand cheap steps, no drawing).
import {musicPosition, stepsBeforePicture, stepTime} from './timing.js';
import {Tunnel} from './tunnel.js';
import {Dots} from './dots.js';

class Runner {
  constructor(effect, song, firstFrame) { Object.assign(this, {effect, song, firstFrame, steps: 0}); }
  runTo(steps) {
    if (steps < this.steps) { this.effect.reset(); this.steps = 0; }
    while (this.steps < steps) this.effect.step(musicPosition(this.song, stepTime(this.firstFrame, this.steps++)));
  }
}

class TunnelRunner extends Runner {
  frame(n, screen) {
    this.runTo(stepsBeforePicture(n));
    if (this.effect.finished) return false;
    this.effect.render(screen);
    return true;
  }
}

// The dots are shown one frame after they are drawn, and their size comes from the picture drawn before.
class DotsRunner extends Runner {
  constructor(...args) { super(...args); this.drawn = -1; }        // number of the last picture in the buffer
  frame(n, screen) {
    if (n <= this.drawn) { this.effect.reset(); this.steps = 0; this.drawn = -1; }
    for (let k = Math.max(this.drawn + 1, n - 2); k < n; k++) { this.runTo(stepsBeforePicture(k)); this.effect.draw(); }
    this.drawn = n - 1;
    this.runTo(stepsBeforePicture(n));
    if (this.effect.finished) return false;
    this.effect.show(screen);
    return true;
  }
}

export const SCENES = {
  d: {name: 'tunnel', firstFrame: 2629, files: ['text44.pcx'],
    create: (files, song) => new TunnelRunner(new Tunnel(files['text44.pcx']), song, 2629)},
  h: {name: 'dots', firstFrame: 5006, files: ['purprast.pcx', 'sidstf.pcx'],
    create: (files, song, {leftover} = {}) => new DotsRunner(new Dots(files['purprast.pcx'], files['sidstf.pcx'], leftover), song, 5006)},
};
