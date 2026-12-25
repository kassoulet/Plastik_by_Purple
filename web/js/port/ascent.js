// Scene C: rising from the ground into orbit.  A 320x200 window over a still background zooms out of three aerial photographs, nested one in
// the other; two layers of clouds rush past, everything fades to grey, and ten counters run down beside it.  Three pictures flash over the
// whole screen near the end and leave their black silhouettes behind.
import {WIDTH, HEIGHT} from './screen.js';

const {trunc} = Math;
const VIEW_WIDTH = 320, VIEW_HEIGHT = 200, VIEW_X = 60, VIEW_Y = 40;
const MAP_WIDTH = 640, MAP_HEIGHT = 400, MAP_SIZE = MAP_WIDTH * MAP_HEIGHT;
const ONE = 65536;                                     // 16.16 fixed point; zoom = map pixels per view pixel
const FADE_START = 0x515, FADE_END = 0x715;            // logic steps: clouds come in and the photographs go to grey
const FADE_GREY = 0x55;

// The ten counters: start value and what is taken away per logic step.
const COUNTERS = [
  [60000000, 25789], [70000000 - 10, 24456], [80000000 - 20, 33545], [90000000 - 30, 52734], [70000000 - 40, 36645],
  [60000000 - 50, 24239], [30000000 - 60, 13234], [40000000 - 70, 16642], [50000000 - 80, 23416], [60000000 - 90, 13347],
];
const COUNTER_X = 460, COUNTER_Y = 100, COUNTER_DIGITS = 13, COUNTERS_END = 0x1530;
const FONT_WIDTH = 500, GLYPH_WIDTH = 6, GLYPH_HEIGHT = 8;

// music position (one row each) -> picture and colour
const FLASHES = new Map([
  [0x1530, ['fl01.pcx', 0xffff]], [0x1531, ['fl01.pcx', 0]], [0x1536, ['fl02.pcx', 0xffff]],
  [0x1537, ['fl02.pcx', 0]], [0x153c, ['fl03.pcx', 0xffff]], [0x153d, ['fl03.pcx', 0]],
]);

function upsideDown({pixels}) {
  const out = new Uint8Array(MAP_SIZE);
  for (let y = 0; y < MAP_HEIGHT; y++) out.set(pixels.subarray(y * MAP_WIDTH, (y + 1) * MAP_WIDTH), (MAP_HEIGHT - 1 - y) * MAP_WIDTH);
  return out;
}

// value * weight / 16 with the value cut to 6 bits, index = weight << 8 | value
const weighted = new Uint8Array(17 * 256);
for (let weight = 0; weight <= 16; weight++)
  for (let value = 0; value < 256; value++) weighted[weight << 8 | value] = (value >> 2) * 4 * weight >> 4;

// Bilinear sample at map position offset; the weights are sixteenths.  The four products are cut to whole numbers one by one and the
// weights as well, so the result is a little darker than a real average.
function sample(map, offset, bottomRight, right, below) {
  return weighted[16 - bottomRight - right - below << 8 | map[offset]] + weighted[right << 8 | map[offset + 1]]
    + weighted[below << 8 | map[offset + MAP_WIDTH]] + weighted[bottomRight << 8 | map[offset + MAP_WIDTH + 1]];
}

// Pastes the inner map, at half size, into the middle of the outer one, so that zooming the outer map to 1:1 continues in the inner map at 2:1.
function nest(outer, inner) {
  for (let y = 0; y < VIEW_HEIGHT; y++)
    for (let x = 0; x < VIEW_WIDTH; x++) outer[(y + 100) * MAP_WIDTH + x + 160] = weighted[16 << 8 | inner[y * 2 * MAP_WIDTH + x * 2]];
}

// At full width the zoom reads one line below the map.  In the original's memory an 8-byte block header (0x3e809: the size of the
// block, 256000 + 8, with the lowest bit set for "in use") and the next picture follow.
const BLOCK_HEADER = [0, 0, 0, 0, 0x09, 0xe8, 0x03, 0x00];
function withNextInMemory(map, next) {
  const out = new Uint8Array(MAP_SIZE + 8 + MAP_WIDTH);
  out.set(map); out.set(BLOCK_HEADER, MAP_SIZE); out.set(next.subarray(0, MAP_WIDTH), MAP_SIZE + 8);
  return out;
}

export class Ascent {
  // files: pmap1..3 (photographs), cloud1..2, spysat6 (background), fl01..03 (flashes), aafont (font), as returned by readPcx
  constructor(files) {
    const [far, middle, near] = ['pmap1.pcx', 'pmap2.pcx', 'pmap3.pcx'].map(name => upsideDown(files[name]));
    this.clouds = [files['cloud1.pcx'].pixels, files['cloud2.pcx'].pixels];
    nest(middle, near); nest(far, middle);
    this.maps = [withNextInMemory(far, middle), withNextInMemory(middle, near), withNextInMemory(near, this.clouds[0])];
    this.files = files;
    this.font = files['aafont.pcx'].pixels;
    const {pixels, palette} = files['spysat6.pcx'];
    this.background = Uint16Array.from(pixels, c => palette[c * 3] >> 1 << 11 | palette[c * 3 + 1] << 5 | palette[c * 3 + 2] >> 1);
    this.grey = Uint16Array.from({length: 256}, (_, v) => v === 255 ? 0 : v >> 3 << 11 | v >> 2 << 5 | v >> 3);   // 255 was forgotten in the table
    this.view = new Uint8Array(VIEW_WIDTH * VIEW_HEIGHT);
    this.picture = new Uint16Array(WIDTH * HEIGHT);    // never cleared: counters and flashes stay
    this.reset();
  }

  reset() {
    this.position = 0;
    this.time = 0;
    this.map = 0; this.zoom = 2 * ONE;
    this.cloudTime = 1;
    this.cloudZooms = [1, 1];
    this.finished = false;
    this.picture.set(this.background);
  }

  // One logic step (1/70 s).  position = order << 8 | row of the music.
  step(position) {
    this.position = position;
    this.time++;
    // The zoom grows linearly; each map covers the last factor of two before the next, coarser one takes over.
    this.map = 0; this.zoom = this.time * 46;
    while (this.zoom < ONE && this.map < 2) { this.zoom *= 2; this.map++; }
    this.zoom = Math.min(this.zoom, 2 * ONE);
    const phase = this.cloudTime * 246 & 0xffff;       // the two layers are half a cycle apart
    this.cloudZooms = [ONE + phase, ONE + (phase + 0x8000 & 0xffff)];
    this.cloudTime++;
    if (position >= 0x1600) this.finished = true;
  }

  // Draws the current state over the previous picture.  The window is redrawn completely by every frame, so it can be left out (withWindow
  // = false) for frames that are not shown; the counters and flashes cannot.
  draw(withWindow) {
    if (withWindow) this.drawWindow();
    if (this.position <= COUNTERS_END)
      COUNTERS.forEach(([start, speed], i) => this.drawText(COUNTER_X, COUNTER_Y + i * 10, String(start - this.time * speed).padStart(COUNTER_DIGITS)));
    const flash = FLASHES.get(this.position);
    if (flash) {
      const {pixels} = this.files[flash[0]];
      for (let i = 0; i < pixels.length; i++) if (pixels[i]) this.picture[i] = flash[1];
    }
  }

  drawWindow() {
    const {view, picture, grey, time} = this;
    if (time < FADE_END) this.zoomMap(this.maps[this.map], this.zoom); else view.fill(FADE_GREY);
    if (time > FADE_START) {
      const fade = Math.min(time - FADE_START, 512);
      if (time < FADE_END) {
        const keep = FADE_END - time >> 1;             // 255..0
        for (let i = 0; i < view.length; i++) view[i] = trunc(FADE_GREY * (256 - keep) / 256) + (view[i] * keep >> 8);
      }
      this.clouds.forEach((cloud, i) => {
        const zoom = this.cloudZooms[i], middle = Math.abs(255 - trunc((zoom - ONE) / 129));     // 0 in the middle of the cycle
        this.addClouds(cloud, zoom, trunc(((255 - middle) * fade >> 9) * 2 / 3));
      });
    }
    for (let y = 0; y < VIEW_HEIGHT; y++)
      for (let x = 0, from = y * VIEW_WIDTH, to = (VIEW_Y + y) * WIDTH + VIEW_X; x < VIEW_WIDTH; x++) picture[to++] = grey[view[from++]];
  }

  // The view is filled from the bottom of the map upwards.
  zoomMap(map, zoom) {
    const {view} = this;
    for (let row = 0, target = 0; row < VIEW_HEIGHT; row++) {
      const y = (VIEW_HEIGHT / 2 - row) * zoom, fractionY = y >> 12 & 15, line = ((y >> 16) + 200) * MAP_WIDTH + 320;
      for (let column = 0, x = -VIEW_WIDTH / 2 * zoom; column < VIEW_WIDTH; column++, x += zoom) {
        const fractionX = x >> 12 & 15, both = fractionX * fractionY >> 4;
        view[target++] = sample(map, line + (x >> 16), both, fractionX - both, fractionY - both);
      }
    }
  }

  addClouds(cloud, zoom, strength) {
    const {view} = this;
    for (let row = 0; row < VIEW_HEIGHT; row++) {
      const line = (((row - VIEW_HEIGHT / 2) * zoom >> 16) + 200) * MAP_WIDTH + 320;
      for (let column = 0, x = -VIEW_WIDTH / 2 * zoom; column < VIEW_WIDTH - 1; column++, x += zoom)
        view[row * VIEW_WIDTH + column] += cloud[line + (x >> 16)] * strength >> 8;      // the last column gets none
    }
  }

  // Grey 6x8 characters; the background is put back under each one first.
  drawText(left, top, text) {
    const {picture, background, font} = this;
    for (let i = 0; i < text.length; i++) {
      const glyph = (text.charCodeAt(i) - 32) * GLYPH_WIDTH;
      for (let y = 0; y < GLYPH_HEIGHT; y++)
        for (let x = 0; x < GLYPH_WIDTH; x++) {
          const target = (top + y) * WIDTH + left + i * GLYPH_WIDTH + x, light = font[y * FONT_WIDTH + glyph + x] >> 2;
          picture[target] = font[y * FONT_WIDTH + glyph + x] ? light >> 1 << 11 | light << 5 | light >> 1 : background[target];
        }
    }
  }
}
