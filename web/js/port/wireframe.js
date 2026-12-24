// Scene A: the opening.  A wireframe model of 1920 separate triangles (two edges of each are drawn) turns in front of the camera, its light
// adding up in an 8-bit picture shown through a palette.  The model is rippled: every coordinate c is scaled by 1 + sin(c) / stiffness, and
// the music makes the stiffness drop suddenly, which makes the model explode and settle again.  The five names of the group are added on
// top as glowing pictures, and the "design" title is blended over everything.
import {WIDTH, HEIGHT} from './screen.js';
import {rotationXYZ} from './matrix.js';
import {coverageLight, drawLine} from './lines.js';

const {fround, trunc} = Math;
const CENTRE_X = 440, CENTRE_Y = 200, FOCAL_LENGTH = 64;
const NAME_X = 50, NAME_Y = 150, NAME_FIRST_LINE = 50, NAME_LINES = 130, NAME_WIDTH = 255;
const TITLE_TOP = 70, TITLE_BOTTOM = 215;

// names in order of appearance: shown while start <= music position < end
const NAMES = [
  {file: 'vipa.pcx', start: 0x100, end: 0x11f}, {file: 'rbecue.pcx', start: 0x11f, end: 0x13f},
  {file: 'mads.pcx', start: 0x200, end: 0x21f}, {file: 'thorsten.pcx', start: 0x21f, end: 0x23f},
  {file: 'mystical.pcx', start: 0x300, end: 0x31f},
];
const at = (position, start) => position === start || position === start + 1;   // a music event lasts two rows

const rgb565 = (red, green, blue) => red << 11 | green << 5 | blue;

export class Wireframe {
  // files: the five name pictures, design.pcx (title), adesign.pcx (its transparency), flatcol.pcx (palette), as returned by readPcx;
  // model: Int16Array of x, z, y per vertex, three vertices per triangle.
  constructor(files, model) {
    this.model = model;
    this.vertexCount = model.length / 3;
    this.names = NAMES.map(name => ({...name, picture: files[name.file].pixels}));
    this.title = Uint16Array.from(files['design.pcx'].pixels, c => {
      const [red, green, blue] = files['design.pcx'].palette.subarray(c * 3, c * 3 + 3);     // 6 bits per channel
      return rgb565(red >> 1, green, blue >> 1);
    });
    this.titleAlpha = files['adesign.pcx'].pixels.map(v => v >> 3);
    this.palettes = new Uint16Array(64 * 256);                                               // brightness << 8 | value
    const palette = files['flatcol.pcx'].palette;
    for (let brightness = 0; brightness < 64; brightness++)
      for (let value = 0; value < 256; value++)
        this.palettes[brightness << 8 | value] = rgb565((palette[value * 3] >> 1) * brightness >> 6, palette[value * 3 + 1] * brightness >> 6, (palette[value * 3 + 2] >> 1) * brightness >> 6);
    this.sine = Float32Array.from({length: 1024}, (_, i) => Math.sin(i));                     // of whole radians: a noise-like ripple
    this.light = new Uint8Array(WIDTH * HEIGHT);
    this.screenX = new Float32Array(this.vertexCount);
    this.screenY = new Float32Array(this.vertexCount);
    this.visible = new Uint8Array(this.vertexCount);
    this.reset();
  }

  reset() {
    this.position = 0;
    this.angleX = 0; this.angleY = 0; this.angleZ = fround(3.14);
    this.distance = 4000;
    this.stiffness = 1024; this.inverseStiffness = fround(1 / 1024);
    this.lineLight = 0;                            // brightness of the lines
    this.nameLight = 0;                            // 63 when a name appears, then fades
    this.brightness = 0;                           // of the palette, in quarters
    this.titleState = 'hidden'; this.titleLevel = 0;
    this.finished = false;
  }

  // One logic step (1/70 s).  position = order << 8 | row of the music.
  step(position) {
    this.position = position;
    if (this.nameLight > 0) this.nameLight--;
    if ([0x100, 0x120, 0x200, 0x220, 0x300].some(start => at(position, start))) this.nameLight = 63;

    if (at(position, 0x400)) this.titleState = 'appearing';
    if (at(position, 0x500)) this.titleState = 'leaving';
    if (this.titleState === 'appearing' && this.titleLevel < 126) this.titleLevel++;
    if (this.titleState === 'leaving') {
      if (this.titleLevel > 0) this.titleLevel--;
      if (this.titleLevel < 1) this.titleState = 'hidden';
    }

    if (position >= 0x600) this.stepRipple(position);
    if (position >= 0x73f) this.finished = true;

    if (this.brightness < 252) this.brightness++;
    if (position >= 0x720 && this.lineLight > 0.0047) this.lineLight = fround(this.lineLight - 0.0047);
    if (position <= 0x900 && this.brightness >= 252 && this.lineLight < 0.65) this.lineLight = fround(this.lineLight + 0.0004);

    if (this.distance > 1000) this.distance = fround(this.distance - 2);
    if (this.distance > 900 && this.distance <= 1000) this.distance = fround(this.distance - (this.distance - 900) * 2 * 0.01);   // slows down at the end

    this.angleX = fround(this.angleX + 0.0035);
    this.angleY = fround(this.angleY + 0.0023);
    this.angleZ = fround(this.angleZ + 0.0023);
  }

  stepRipple(position) {
    if (at(position, 0x600) && this.stiffness > 50) { this.lineLight = fround(0.7); this.stiffness = 1; }
    if (at(position, 0x628) && this.stiffness > 50) this.stiffness = 3;
    if (at(position, 0x700) && this.stiffness > 20) { this.lineLight = fround(0.6); this.stiffness = 2; }
    if (at(position, 0x720) && this.stiffness > 50) this.stiffness = 2;
    if (this.stiffness < 1024) this.stiffness = fround(this.stiffness + 0.3);
    this.inverseStiffness = fround(1 / this.stiffness);
  }

  // Draws the 640x300 RGB565 picture for the current state.
  render(screen) {
    this.light.fill(0);
    this.projectModel();
    this.drawModel();
    for (const {picture, start, end} of this.names) if (this.position >= start && this.position < end) this.addName(picture);
    const {light, palettes} = this, level = this.brightness >> 2 << 8;
    for (let i = 0; i < light.length; i++) screen[i] = palettes[level | light[i]];
    if (this.titleLevel >> 2 > 0) this.blendTitle(screen, this.titleLevel >> 2);
  }

  projectModel() {
    const {model, sine, stiffness, inverseStiffness, screenX, screenY, visible, distance} = this;
    const m = rotationXYZ(this.angleX, this.angleY, this.angleZ);
    const ripple = c => c * (sine[c & 1023] + stiffness) * inverseStiffness;
    for (let i = 0; i < this.vertexCount; i++) {
      const x = ripple(model[i * 3]), y = ripple(model[i * 3 + 2]), z = ripple(model[i * 3 + 1]), roundedX = fround(x);
      const viewX = fround(roundedX * m[0] + y * m[3] + z * m[6]);
      const viewY = fround(x * m[1] + y * m[4] + z * m[7]);
      const viewZ = fround(roundedX * m[2] + y * m[5] + z * m[8] - distance);
      visible[i] = viewZ < 0 ? 1 : 0;                                  // the camera looks towards negative z
      if (!visible[i]) continue;
      const perspective = fround(FOCAL_LENGTH / viewZ);
      screenX[i] = viewX * perspective + CENTRE_X;
      screenY[i] = viewY * perspective + CENTRE_Y;
    }
  }

  drawModel() {
    const {screenX, screenY, visible, light} = this, lineLight = coverageLight(this.lineLight);
    for (let a = 0; a < this.vertexCount; a += 3) {
      const b = a + 1, c = a + 2;
      if (!visible[a] || !visible[b] || !visible[c]) continue;
      drawLine(light, lineLight, screenX[a], screenY[a], screenX[b], screenY[b]);
      drawLine(light, lineLight, screenX[a], screenY[a], screenX[c], screenY[c]);
    }
  }

  // Adds lines 50..179 of a 256x256 name picture, faded by nameLight / 64.
  addName(picture) {
    const {light, nameLight} = this;
    for (let line = 0; line < NAME_LINES; line++) {
      const source = (NAME_FIRST_LINE + line) * 256, target = (NAME_Y + line) * WIDTH + NAME_X;
      for (let x = 0; x < NAME_WIDTH; x++) light[target + x] = Math.min(255, light[target + x] + (picture[source + x] * nameLight >> 6));
    }
  }

  // Blends the title over the RGB565 screen.  level = 1..31; the transparency of a pixel is level * its alpha / 31.
  blendTitle(screen, level) {
    const {title, titleAlpha} = this;
    for (let i = TITLE_TOP * WIDTH; i < TITLE_BOTTOM * WIDTH; i++) {
      const alpha = trunc(level * titleAlpha[i] / 31);
      if (alpha === 0) continue;
      const from = screen[i], to = title[i];
      const mix = (a, b) => a + trunc((b - a) * alpha / 32);
      screen[i] = rgb565(mix(from >> 11, to >> 11), mix(from >> 5 & 63, to >> 5 & 63), mix(from & 31, to & 31));
    }
  }
}
