// Scene F: a turning box whose six sides switch at random, for every picture, between a dark and a lit texture.  A lit side that faces the
// viewer throws a beam of light: 150 discs on a line from the side outwards, added up in a light map that fades the picture to white.
import {WIDTH, HEIGHT} from './screen.js';
import {classify, clipTriangle, project} from './clip.js';
import {drawPerspectiveTriangle} from './perspective.js';
import {rotationXYZ, rotated} from './matrix.js';
import {sortByDepth} from './depthsort.js';

const {fround, trunc} = Math;
const STRETCH_X = fround(0.85), STRETCH_Y = fround(1.2036);          // the picture's 640x300 pixels are not square
const SCALE = 320, DISTANCE = 1000, FAR = 5120;
const SCALE_Y = trunc(300 * 1.02 * 0.5 * 0.8333333333333333 / 0.85);
const BOX = 250, BEAM_START = 220, BEAM_END = 1500, BEAM_DISCS = 150, BRIGHTEST = 50;

const CORNERS = [[-1, -1, 1], [1, -1, 1], [1, -1, -1], [-1, -1, -1], [-1, 1, 1], [1, 1, 1], [1, 1, -1], [-1, 1, -1]]
  .map(corner => corner.map(sign => sign * BOX));
// Two triangles per side.  The sides are in the order of their beams below.
const TRIANGLES = [[0, 1, 2], [0, 2, 3], [0, 4, 5], [0, 5, 1], [1, 5, 6], [1, 6, 2], [2, 6, 7], [2, 7, 3], [3, 7, 4], [3, 4, 0], [4, 7, 6], [4, 6, 5]];
const BEAM_DIRECTIONS = [[0, -1, 0], [0, 0, 1], [1, 0, 0], [0, 0, -1], [-1, 0, 0], [0, 1, 0]];
const TEXTURE_CORNERS = [[[0, 0], [255, 0], [255, 255]], [[0, 0], [255, 255], [0, 255]]];                 // first and second triangle of a side

// C library random numbers, 0..32767
class Random {
  constructor(seed) { this.state = seed; }
  next() { this.state = Math.imul(this.state, 0x41c64e6d) + 0x3039 | 0; return this.state >>> 16 & 0x7fff; }
}
// State of the generator when the scene starts.  Scene C starts it with srand(time(NULL)) and nothing uses it until here, so it is the time of
// day at which C began: in the reference run 4 April 1997, 15:00:00 UTC (the emulator's clock).  Every showing of the original had its own.
const FIRST_SEED = Date.UTC(1997, 3, 4, 15) / 1000;

// colours[light << 8 | c]: picture colour c (RGB565) under light 0..255, from the plain colour to white
function litColours(palette) {
  const colours = new Uint16Array(65536);
  for (let light = 0; light < 256; light++)
    for (let c = 0; c < 256; c++) {
      const mix = (value, white) => (value * (255 - light) >> 8) + (white * light >> 8);
      colours[light << 8 | c] = (mix(palette[c * 3] >> 1, 31) << 11) + (mix(palette[c * 3 + 1], 63) << 5) + mix(palette[c * 3 + 2] >> 1, 31);
    }
  return colours;
}

export class LightBox {
  // files: wd40.pcx (background and palette), slkkasse.pcx (dark side), lyskasse.pcx (lit side), as returned by readPcx
  constructor(files) {
    this.background = files['wd40.pcx'].pixels;
    this.colours = litColours(files['wd40.pcx'].palette);
    this.textures = [files['slkkasse.pcx'].pixels, files['lyskasse.pcx'].pixels];
    this.indexed = new Uint8Array(WIDTH * HEIGHT);
    this.lightChange = new Int16Array(WIDTH * HEIGHT + WIDTH);
    const vertex = () => ({x: 0, y: 0, z: 0, screenX: 0, screenY: 0, outside: 0, u: 0, v: 0});
    this.corners = CORNERS.map(vertex);
    this.beams = BEAM_DIRECTIONS.map(direction => ({from: direction.map(d => d * BEAM_START), to: direction.map(d => d * BEAM_END)}));
    this.reset();
  }

  reset() {
    this.angleX = this.angleY = this.angleZ = 0;
    this.random = new Random(FIRST_SEED);
    this.finished = false;
    // The original's buffers start with what the memory manager left there.  In the light map that is enough to make the whole first picture
    // white, except for its first pixel.
    this.lightChange.fill(0); this.lightChange[0] = 32; this.lightChange[1] = 1024;
    this.indexed.fill(0); this.indexed[0] = 32;
  }

  // One logic step (1/70 s).  position = order << 8 | row of the music.
  step(position) {
    if (position >= 0x2400) this.finished = true;
    this.angleX = fround(this.angleX + 0.004);
    this.angleY = fround(this.angleY + 0.008);
    this.angleZ = fround(this.angleZ + 0.01);
  }

  // Everything of a picture except drawing it.  Needed for the pictures that a jump leaves out, because each picture takes random numbers and
  // is sorted by the depths of the one before.
  prepare() {
    this.matrix = rotationXYZ(this.angleX, this.angleY, this.angleZ).map((value, i) => value * [STRETCH_X, STRETCH_Y, 1][i % 3]);
    this.camera = [fround(Math.sin(this.angleX) * 300), fround(Math.sin(this.angleY) * 150), -DISTANCE];
    // the depth order uses the corners of the picture before, the picture itself the new ones
    const order = this.depthOrder();
    const lit = TRIANGLES.map(() => this.random.next() % 2);                                             // only the first six are used
    CORNERS.forEach((corner, i) => {
      const vertex = this.corners[i];
      this.transform(corner, vertex);
      classify(vertex);
      if (vertex.outside) return;
      vertex.screenX = fround(SCALE * vertex.x / vertex.z + WIDTH / 2);
      vertex.screenY = fround(SCALE_Y * vertex.y / vertex.z + HEIGHT / 2);
    });
    return {order, lit};
  }

  // Goes on without drawing.
  skip() { this.prepare(); this.lightChange.fill(0); this.indexed.set(this.background); }

  // Draws the picture for the current state.
  render(screen) {
    const {indexed, colours, lightChange} = this, {order, lit} = this.prepare();
    for (let i = order.length - 1; i >= 0; i--) this.drawTriangle(order[i], this.textures[lit[order[i] >> 1]]);
    this.drawBeams(lit);

    let light = 0;                                                                                      // the light map holds differences
    for (let i = 0; i < screen.length; i++) {
      light = light + lightChange[i] & 0xffff;
      screen[i] = colours[Math.min(light, 255) << 8 | indexed[i]];
    }
    lightChange.fill(0);
    indexed.set(this.background);
  }

  transform([x, y, z], vertex) {
    const {matrix, camera} = this;
    vertex.x = fround(rotated(matrix, x, y, z, 0) - camera[0]);
    vertex.y = fround(rotated(matrix, x, y, z, 1) - camera[1]);
    vertex.z = fround(rotated(matrix, x, y, z, 2) - camera[2]);
  }

  depthOrder() {
    const depth = Int32Array.from(TRIANGLES, ([a, b, c]) => trunc(this.corners[a].z + this.corners[b].z + this.corners[c].z));
    const order = Int32Array.from(TRIANGLES, (_, i) => i);
    sortByDepth(depth, order, 0, order.length - 1);
    return order;
  }

  drawTriangle(number, texture) {
    const [a, b, c] = TRIANGLES[number].map(corner => this.corners[corner]);
    if (a.outside & b.outside & c.outside) return;
    const facing = (a.z * b.y - a.y * b.z) * c.x + (a.x * b.z - a.z * b.x) * c.y + (a.y * b.x - a.x * b.y) * c.z;
    if (facing >= 0) return;
    [a, b, c].forEach((vertex, i) => { [vertex.u, vertex.v] = TEXTURE_CORNERS[number & 1][i]; });
    const draw = (p, q, r) => drawPerspectiveTriangle(this.indexed, texture, p, q, r);
    if (a.outside | b.outside | c.outside) clipTriangle(a, b, c, (p, q, r) => {
      for (const vertex of [p, q, r]) project(vertex, SCALE, SCALE_Y);
      draw(p, q, r);
    });
    else draw(a, b, c);
  }

  drawBeams(lit) {
    for (let side = 5; side >= 0; side--) {
      const from = {}, to = {};
      this.transform(this.beams[side].from, from); this.transform(this.beams[side].to, to);
      // the more the beam points at the viewer, the brighter it is
      const strength = Math.min(BRIGHTEST, trunc((from.z - to.z) * 0.25));
      if (lit[side] && strength > 0) this.drawBeam(from, to, strength);
    }
  }

  drawBeam(from, to, strength) {
    const each = 1 / BEAM_DISCS, stepX = fround((to.x - from.x) * each), stepY = fround((to.y - from.y) * each), stepZ = fround((to.z - from.z) * each);
    const middle = fround((from.z + to.z) * 0.5);
    if (middle >= FAR) return;
    const light = trunc(fround(strength * fround(250 / BEAM_DISCS) * fround(1 / 12)));
    let {x, y, z} = from;
    for (let i = 0; i < BEAM_DISCS; i++) {
      if (z > 1) {
        const perspective = 1 / z;
        this.addDisc(trunc(SCALE * x * perspective + WIDTH / 2), trunc(SCALE_Y * y * perspective + HEIGHT / 2), trunc(16777216 / trunc(z * 380)) >> 1, light);
      }
      x = fround(x + stepX); y = fround(y + stepY); z = fround(z + stepZ);
    }
  }

  // Adds light on a disc: only its left and right ends are marked, the light in between comes from summing up along the line.
  addDisc(x, y, radius, light) {
    if (radius <= 0 || y + radius <= 0 || x + radius <= 0 || x - radius >= WIDTH || y - radius >= HEIGHT) return;
    const line = (row, half) => {
      if (row <= 0 || row >= HEIGHT) return;
      this.lightChange[row * WIDTH + Math.min(WIDTH, Math.max(0, x - half))] += light;
      this.lightChange[row * WIDTH + Math.min(WIDTH, Math.max(0, x + half))] -= light;
    };
    // circle in eighths: (long, short) walks from (radius, 0) to the diagonal
    let long = radius, short = 0, lastLong = -1, lastShort = -1, shortSquare = 0, limit = 0;
    while (short < long) {
      if (lastLong !== long) { line(y + long, short); line(y - long, short); }
      if (lastShort !== short) { line(y + short, long); if (short !== 0) line(y - short, long); }
      lastShort = short; lastLong = long;
      if (shortSquare <= limit) { shortSquare += 2 * short + 1; short++; }
      else { long--; limit += 2 * long - 1; }
    }
  }
}
