// The whole demo: the eight scenes in a row, 5257 frames.  Frame k is the k-th picture the demo draws; it is on the screen from
// (k + 1) * 3/70 s on, because the original shows a picture at the refresh after the one that finished it.
import {readPcx} from './pcx.js';
import {SCENES} from './scenes.js';
import {WIDTH, HEIGHT} from './screen.js';
import {TICKS_PER_SECOND, TICKS_PER_FRAME} from './timing.js';

export const FRAME_COUNT = 5257, SCREEN_HEIGHT = 400, BORDER = (SCREEN_HEIGHT - HEIGHT) / 2;
export const DURATION = (FRAME_COUNT + 1) * TICKS_PER_FRAME / TICKS_PER_SECOND;

const ORDER = Object.keys(SCENES);                     // a ... h
const lengthOf = id => (SCENES[ORDER[ORDER.indexOf(id) + 1]]?.firstFrame ?? FRAME_COUNT) - SCENES[id].firstFrame;
export const FILES = [...new Set(ORDER.flatMap(id => [...SCENES[id].files, ...(SCENES[id].model ? [SCENES[id].model] : [])]))];

// Number of the frame on the screen at a time in seconds; -1 = nothing yet (black).
export const frameAt = seconds => Math.min(FRAME_COUNT, Math.floor(seconds * TICKS_PER_SECOND / TICKS_PER_FRAME + 1e-6)) - 1;
export const timeOf = frame => (frame + 1) * TICKS_PER_FRAME / TICKS_PER_SECOND;
export const sceneAt = frame => ORDER.findLast(id => SCENES[id].firstFrame <= frame);

export class Demo {
  // files: the contents of FILES as Uint8Array, by name; song: assets/system-times.json
  constructor(files, song) {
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
      this.runner(before).frame(lengthOf(before) - 1, picture);
      return picture;
    }
    if (id === 'h') {
      const swarm = this.runner('b');
      swarm.frame(lengthOf('b'), this.picture);        // one past the last: B draws its last picture, then finds that it is over
      this.positions.b = Infinity;
      return swarm.effect.discs.slice();
    }
  }

  runner(id) {
    if (!this.runners[id]) {
      const scene = SCENES[id], options = {leftover: this.leftoverFor(id)};
      if (scene.model) options.model = new Int16Array(this.files[scene.model].slice().buffer);
      this.runners[id] = scene.create(this.files, this.song, options);
    }
    return this.runners[id];
  }

  // Computes frame k into this.screen (640x400 RGB565).  A generator: it yields between groups of frames when a jump has to work through
  // many of them, so that the caller can stop it.
  * goTo(k) {
    if (k < 0) { this.screen.fill(0); return; }
    const id = sceneAt(k), n = k - SCENES[id].firstFrame, runner = this.runner(id);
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
