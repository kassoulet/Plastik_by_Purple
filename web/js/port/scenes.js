// The ported scenes: which files they need, where they start, and how to get their frame n.
// frame(n, screen) draws frame n (0 = first) of the scene into a 640x300 RGB565 picture and returns false once the scene is over.
// Going forward runs the logic steps in between, going back restarts the logic from the start of the scene (a few thousand cheap steps, no drawing).
import {musicPosition, stepsBeforePicture, stepTime} from './timing.js';
import {Tunnel} from './tunnel.js';
import {Dots} from './dots.js';
import {Ascent} from './ascent.js';
import {Greetings} from './greetings.js';
import {LightBox} from './lightbox.js';
import {Mirror} from './mirror.js';
import {Swarm} from './swarm.js';
import {Wireframe} from './wireframe.js';

class Runner {
  // How many frames a jump may go forward in one call.  Scenes that must work through the frames in between are advanced in small groups.
  get stride() { return Infinity; }
  constructor(effect, song, firstFrame) { Object.assign(this, {effect, song, firstFrame, steps: 0}); }
  runTo(steps) {
    if (steps < this.steps) { this.effect.reset(); this.steps = 0; }
    while (this.steps < steps) this.effect.step(musicPosition(this.song, stepTime(this.firstFrame, this.steps++)));
  }
}

// Scenes that draw the frame they show.
class DirectRunner extends Runner {
  frame(n, screen) {
    this.runTo(stepsBeforePicture(n));
    if (this.effect.finished) return false;
    this.effect.render(screen);
    return true;
  }
}

// Scenes whose pictures depend on how many were drawn before: those that a jump leaves out are prepared but not drawn.
class SequenceRunner extends Runner {
  get stride() { return 10; }
  constructor(...args) { super(...args); this.drawn = -1; }        // number of the last frame drawn or skipped
  frame(n, screen) {
    if (n <= this.drawn) { this.effect.reset(); this.steps = 0; this.drawn = -1; }
    while (this.drawn < n) {
      this.runTo(stepsBeforePicture(++this.drawn));
      if (this.effect.finished) return false;
      if (this.drawn < n) this.effect.skip(); else this.effect.render(screen);
    }
    return true;
  }
}

// Scenes that show each picture one frame after they draw it.  One more picture is drawn after a jump: the size of the dots of scene H comes
// from the picture before.
class DelayedRunner extends Runner {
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

// Scenes that draw over their previous picture: the frames in between are drawn too, without the parts that the next frame replaces.
class OverdrawRunner extends Runner {
  get stride() { return 10; }
  constructor(...args) { super(...args); this.drawn = -1; }        // number of the last frame drawn
  frame(n, screen) {
    if (n < this.drawn) { this.effect.reset(); this.steps = 0; this.drawn = -1; }
    while (this.drawn < n) {
      this.runTo(stepsBeforePicture(++this.drawn));
      if (!this.effect.finished) this.effect.draw(this.drawn === n);
    }
    if (this.effect.finished) return false;
    screen.set(this.effect.picture);
    return true;
  }
}

const NAME_FILES = ['vipa.pcx', 'rbecue.pcx', 'mads.pcx', 'thorsten.pcx', 'mystical.pcx'];

// files: PCX pictures (given to create() already decoded) and other files (given as bytes); model: a file of 16-bit numbers (given as Int16Array).
// leftover: what an earlier scene left in a picture buffer, shown in frame 0 of B and E (last picture of the scene before, RGB565) and of H (the
// 8-bit disc buffer of B, the last scene before H that uses it).  demo.js passes it on.
export const SCENES = {
  a: {name: 'wireframe', firstFrame: 0, files: [...NAME_FILES, 'design.pcx', 'adesign.pcx', 'flatcol.pcx'], model: 'model-a.bin',
    create: (files, song, {model}) => new DirectRunner(new Wireframe(files, model), song, 0)},
  b: {name: 'swarm', firstFrame: 955, files: ['desing1.pcx', 'flatcol.pcx', 'mp.pcx', 'ma.pcx'], model: 'model-b.bin',
    create: (files, song, {model, leftover} = {}) => new DelayedRunner(new Swarm(files, model, leftover), song, 955)},
  c: {name: 'ascent', firstFrame: 1912,
    files: ['pmap1.pcx', 'pmap2.pcx', 'pmap3.pcx', 'cloud1.pcx', 'cloud2.pcx', 'spysat6.pcx', 'fl01.pcx', 'fl02.pcx', 'fl03.pcx', 'aafont.pcx'],
    create: (files, song) => new OverdrawRunner(new Ascent(files), song, 1912)},
  d: {name: 'tunnel', firstFrame: 2629, files: ['text44.pcx'],
    create: (files, song) => new DirectRunner(new Tunnel(files['text44.pcx']), song, 2629)},
  e: {name: 'mirror', firstFrame: 3346, files: ['frakt.pcx', 'refmap.pcx', 'bp.pcx', 'ba.pcx'], model: 'model-e.bin',
    create: (files, song, {model, leftover} = {}) => new DelayedRunner(new Mirror(files, model, leftover), song, 3346)},
  f: {name: 'lightbox', firstFrame: 3824, files: ['wd40.pcx', 'slkkasse.pcx', 'lyskasse.pcx'],
    create: (files, song) => new SequenceRunner(new LightBox(files), song, 3824)},
  g: {name: 'greetings', firstFrame: 4302, files: ['greets.pcx', 'lugter2.3ds', 'kola.idx', 'kola.bit'],
    create: (files, song) => new DelayedRunner(new Greetings(files), song, 4302)},
  h: {name: 'dots', firstFrame: 5006, files: ['purprast.pcx', 'sidstf.pcx'],
    create: (files, song, {leftover} = {}) => new DelayedRunner(new Dots(files['purprast.pcx'], files['sidstf.pcx'], leftover), song, 5006)},
};
