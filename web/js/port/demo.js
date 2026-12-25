// The whole demo: the eight scenes in a row, 15771 frames, one per tick (5257 at 3 ticks per picture, the rate of the first capture, for the node tools).  Frame k is the k-th
// picture the demo draws; it is on the screen from (k + 1) * ticks/70 s on, because the original shows a picture at the refresh after the one
// that finished it.
import {readPcx} from './pcx.js';
import {SCENES, rateOf} from './scenes.js';
import {WIDTH, HEIGHT} from './screen.js';
import {TICKS_PER_SECOND, DEFAULT_TICKS_PER_FRAME} from './timing.js';

export const SCREEN_HEIGHT = 400, BORDER = (SCREEN_HEIGHT - HEIGHT) / 2;
const ORDER = Object.keys(SCENES);                     // a ... h

// Which picture is on the screen when, for 1 (the player) or 3 ticks per picture.
export function timetable(ticksPerFrame = DEFAULT_TICKS_PER_FRAME) {
  const first = id => rateOf(id, ticksPerFrame)[0], frameCount = ticksPerFrame === 1 ? 15771 : 5257, perSecond = TICKS_PER_SECOND / ticksPerFrame;
  return {
    ticksPerFrame, frameCount, first,
    lengthOf: id => (id === ORDER.at(-1) ? frameCount : first(ORDER[ORDER.indexOf(id) + 1])) - first(id),
    duration: (frameCount + 1) / perSecond,
    // number of the frame on the screen at a time in seconds; -1 = nothing yet (black)
    frameAt: seconds => Math.min(frameCount, Math.floor(seconds * perSecond + 1e-6)) - 1,
    sceneAt: frame => ORDER.findLast(id => first(id) <= frame),
  };
}
export const FILES = [...new Set(ORDER.flatMap(id => [...SCENES[id].files, ...(SCENES[id].model ? [SCENES[id].model] : [])]))];

export class Demo {
  // files: the contents of FILES as Uint8Array, by name; song: assets/system-times.json; ticksPerFrame: 1 (if left out) or 3
  constructor(files, song, ticksPerFrame) {
    this.times = timetable(ticksPerFrame);
    this.song = song;
    this.files = Object.fromEntries(Object.entries(files).map(([name, bytes]) => [name, name.endsWith('.pcx') ? readPcx(bytes) : bytes]));
    this.runners = {};
    this.positions = {};                               // last frame computed of each scene
    this.screen = new Uint16Array(WIDTH * SCREEN_HEIGHT);
    this.picture = this.screen.subarray(WIDTH * BORDER, WIDTH * (BORDER + HEIGHT));
  }

  // The scenes share two picture buffers.  A scene that shows its buffer before drawing into it shows what the last user left there.
  leftoverFor(id) {
    if (id === 'b' || id === 'e') {
      const before = id === 'b' ? 'a' : 'd', picture = new Uint16Array(WIDTH * HEIGHT);
      this.runner(before).frame(this.times.lengthOf(before) - 1, picture);
      return picture;
    }
    if (id === 'h') {
      const swarm = this.runner('b');
      swarm.frame(this.times.lengthOf('b'), this.picture);        // one past the last: B draws its last picture, then finds that it is over
      this.positions.b = Infinity;
      return swarm.effect.discs.slice();
    }
  }

  runner(id) {
    if (!this.runners[id]) {
      const scene = SCENES[id], options = {leftover: this.leftoverFor(id), rate: rateOf(id, this.times.ticksPerFrame)};
      if (scene.model) options.model = new Int16Array(this.files[scene.model].slice().buffer);
      this.runners[id] = scene.create(this.files, this.song, options);
    }
    return this.runners[id];
  }

  // Computes frame k into this.screen (640x400 RGB565).  A generator: it yields between groups of frames when a jump has to work through
  // many of them, so that the caller can stop it.
  * goTo(k) {
    if (k < 0) { this.screen.fill(0); return; }
    const id = this.times.sceneAt(k), n = k - this.times.first(id), runner = this.runner(id);
    let at = this.positions[id] ?? -1;
    if (at >= n) at = -1;                              // backwards: from the start of the scene
    this.positions[id] = -1;
    while (at + runner.stride < n) {
      at += runner.stride;
      runner.frame(at, this.picture);
      this.positions[id] = at;
      yield at;
    }
    if (!runner.frame(n, this.picture)) throw new Error(`scene ${id} ended before frame ${n}`);
    this.positions[id] = n;
  }

  frame(k) {
    for (const _ of this.goTo(k));
    return this.screen;
  }
}
