// Scene H: the closing picture made of 96x80 dots.
//
// A flat grid of 7680 points turns about z and moves towards and away from the camera.  Every point is projected, looks up the brightness
// of the picture at the place where it lands on the screen, and is drawn as an anti-aliased disc whose radius is that brightness: a
// halftone screen that rotates over a still picture.  The discs go into an 8-bit coverage buffer that is shown through a palette, one
// frame later (the scene shows the buffer before it draws the next one).
import {WIDTH, HEIGHT} from './screen.js';
import {rotationXYZ, rotated} from './matrix.js';

const {fround, trunc} = Math;
const GRID_COLUMNS = 96, GRID_ROWS = 80;
const FULL_LIGHT = 63;                             // palette levels 0 (black) .. 63

// 64 brightness levels of the palette in RGB565, index = level << 8 | value.  The palette of the picture is read backwards, channels
// included, so value 0 is its last colour; the background is then replaced by colour 1.
function fadedPalettes(palette) {
  const reversed = Uint8Array.from(palette).reverse(), table = new Uint16Array((FULL_LIGHT + 1) * 256);
  reversed.copyWithin(0, 3, 6);
  for (let level = 0; level <= FULL_LIGHT; level++)
    for (let value = 0; value < 256; value++) {
      const [red, green, blue] = reversed.subarray(value * 3, value * 3 + 3);
      table[level << 8 | value] = (red >> 1) * level >> 6 << 11 | green * level >> 6 << 5 | (blue >> 1) * level >> 6;
    }
  return table;
}

export class Dots {
  // picture = purprast.pcx (640x300), colours = sidstf.pcx (only its palette is used), as returned by readPcx.
  // leftover = the 8-bit buffer the previous scene (G) left behind: it is what the very first frame shows.
  constructor(picture, colours, leftover = null) {
    this.brightness = picture.pixels;
    this.palettes = fadedPalettes(colours.palette);
    this.leftover = leftover;
    this.coverage = new Uint8Array(WIDTH * HEIGHT);
    this.gridX = new Int32Array(GRID_COLUMNS * GRID_ROWS);
    this.gridY = new Int32Array(GRID_COLUMNS * GRID_ROWS);
    for (let row = 0, i = 0; row < GRID_ROWS; row++)
      for (let column = 0; column < GRID_COLUMNS; column++, i++) {
        this.gridX[i] = trunc((column - 48.03) * 100);
        this.gridY[i] = trunc((row - 40.04) * 100);
      }
    this.reset();
  }

  reset() {
    this.angle = 0;
    this.cameraZ = 2500;
    this.time = 0;
    this.light = FULL_LIGHT;
    this.dotScale = fround(0.01);                  // radius per unit of brightness, follows the spacing of the dots
    this.finished = false;
    if (this.leftover) this.coverage.set(this.leftover); else this.coverage.fill(0);
  }

  // One logic step (1/70 s).  position = order << 8 | row of the music.
  step(position) {
    this.cameraZ = fround(Math.sin(this.time * 3.1415 * 0.001953125) * 1500 + 1500 + 460);
    this.angle = fround(this.angle + 0.003);
    if (position >= 0x2b2c && this.light > 0) this.light--;
    if (position >= 0x2c00) this.time = 4000;
    this.time += 2;
    if (this.time >= 3000) this.finished = true;
  }

  // Shows the buffer as a 640x300 RGB565 picture.
  show(screen) {
    const {coverage, palettes} = this, level = this.light << 8;
    for (let i = 0; i < coverage.length; i++) screen[i] = palettes[level | coverage[i]];
  }

  // Draws the dots for the current state into the buffer.
  draw() {
    const {gridX, gridY, cameraZ, brightness, dotScale} = this, matrix = rotationXYZ(0, 0, this.angle);
    this.coverage.fill(0);
    let firstX = 0, firstY = 0;
    for (let i = 0; i < gridX.length; i++) {
      const x = fround(rotated(matrix, gridX[i], gridY[i], 0, 0)), y = fround(rotated(matrix, gridX[i], gridY[i], 0, 1));
      const depth = fround(rotated(matrix, gridX[i], gridY[i], 0, 2) + cameraZ);
      const perspective = 256 / (depth === 0 ? fround(0.01) : depth);
      const screenX = fround(x * perspective + 320), screenY = fround(y * perspective + 150);
      if (i === 0) { firstX = screenX; firstY = screenY; }
      // the distance between the first two dots sets the size of the dots of the next picture
      if (i === 1) {
        const spacingX = screenX - firstX, spacingY = screenY - firstY;
        this.dotScale = fround(Math.sqrt(spacingX * spacingX + spacingY * spacingY) * 0.003333333333333333);
      }
      if (screenX <= 0 || screenX >= WIDTH || screenY <= 0 || screenY >= HEIGHT || depth <= 10) continue;
      const radius = fround(brightness[trunc(screenY) * WIDTH + trunc(screenX)] * dotScale);
      if (radius > 0.01) this.drawDisc(screenX, screenY, radius);
    }
  }

  lighten(offset, value) { if (value > this.coverage[offset]) this.coverage[offset] = value; }

  // Anti-aliased disc.  First pass: one span per line, solid between its ends; in the lines near the middle, where the outline is steep,
  // the two end pixels get the fraction of the exact end (8 bits).  Second pass: the same by columns for the flat top and bottom.
  drawDisc(centreX, centreY, radius) {
    const {coverage} = this;
    const top = fround(centreY - radius), bottom = fround(centreY + radius), left = centreX - radius, right = centreX + radius;
    if (bottom <= 0 || top >= HEIGHT || right <= 0 || left >= WIDTH) return;
    const radiusSquared = fround(radius * radius);
    const steepFrom = -radius * 0.707106781187, steepTo = radius + (1 - radius * 0.292893218813);   // cos 45, 1 - cos 45

    for (let y = trunc(top); y <= bottom; y++) {
      if (y <= 0 || y >= HEIGHT) continue;
      const dy = y - centreY, halfSquared = radiusSquared - dy * fround(dy);
      if (halfSquared < 0) continue;
      const half = Math.sqrt(halfSquared), line = y * WIDTH;
      const start = trunc((centreX - half) * 256), end = trunc((centreX + half) * 256), startX = start >> 8, endX = end >> 8;   // 24.8
      if (endX >= 0 && startX < WIDTH) coverage.fill(255, line + Math.max(0, startX + 1), line + Math.min(WIDTH, endX + 1));
      if (fround(dy) < steepFrom - 1 || fround(dy) > steepTo) continue;
      if (endX + 1 > 0 && endX + 1 < WIDTH) this.lighten(line + endX + 1, end & 255);
      if (startX > 0 && startX < WIDTH) this.lighten(line + startX, 255 - start & 255);
    }

    for (let x = trunc(left); x <= fround(right); x++) {
      const dx = x - centreX, halfSquared = radiusSquared - dx * fround(dx);
      if (halfSquared < 0) continue;
      if (x <= 0 || x >= WIDTH || fround(dx) < steepFrom || fround(dx) > steepTo) continue;
      const half = Math.sqrt(halfSquared);
      const start = trunc((centreY - half) * 256), end = trunc((centreY + half) * 256), startY = start >> 8, endY = end >> 8;
      if (endY > 0 && endY < HEIGHT - 1) this.lighten((endY + 1) * WIDTH + x, end & 255);
      if (startY > 0 && startY < HEIGHT) this.lighten(startY * WIDTH + x, 255 - start & 255);
    }
  }
}
