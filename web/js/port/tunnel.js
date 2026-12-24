// Scene D: two textured tunnels in one picture.
//
// The camera sits inside an endless cylinder.  For every corner of a 40x19 grid of 16-pixel blocks a ray is cast at the cylinder wall; the
// hit point gives the texture coordinates (angle round the axis, distance along it) and a brightness that falls with distance.  This is done
// for two cylinders with different centres and view angles: their texture coordinates are ADDED and the nearer (darker) brightness is kept,
// which is what twists the picture.  Between the corners everything is interpolated linearly, and the texture is filtered bilinearly at
// 320x150, each result drawn as 2x2 pixels.
import {WIDTH, HEIGHT} from './screen.js';
import {rotationXYZ, rotated} from './matrix.js';

const {fround, trunc} = Math;
const BLOCK = 16, COLUMNS = WIDTH / BLOCK, ROWS = 19;             // 19 rows = 304 lines: the last block is cut at line 300
const CORNERS_X = COLUMNS + 1, CORNERS_Y = ROWS + 1;
const FIXED = 65536;                                               // 16.16 fixed point
const RADIUS_SQUARED = 262144;                                     // cylinder radius 512
const ONE_OVER_PI = 0.31830988654751274;                           // the demo's own constant (a little off 1/pi)
const DARK_LEVELS = 32, LEVELS = 64;                               // 0..31 black to full colour, 32..63 full colour to white

// ---- tables ----

// The texture palette is darkened by a constant 210 through logarithm / exponential tables: colour = exp(log(4c) + log(210)).
function tunnelPalette(palette) {
  const log = v => v === 0 ? 0 : trunc(46.1662 * Math.log(v)) & 255;
  const exp = v => Math.min(255, trunc(v * 0.004 * 0.00390625 * Math.exp(0.021660868774124792 * v)));
  return Uint8Array.from(palette, c => exp(log(4 * c) + log(210)));
}

// Filtering three colour channels with one multiplication: red, green and blue are put 16 bits apart in the mantissa of a double between 2
// and 4.  Four of them, weighted with weights that add up to 256, give 512 * (1 + mean): the exponent changes but the mantissa holds the
// three averaged channels at the same places, 8 fraction bits under each.
const packedDouble = new Float64Array(1), packedBytes = new Uint8Array(packedDouble.buffer);   // bytes 0, 2, 4 = blue, green, red

function shadedColours(palette) {
  const table = new Float64Array(LEVELS * 256);
  packedDouble[0] = 2;
  for (let level = 0; level < LEVELS; level++)
    for (let colour = 0; colour < 256; colour++) {
      for (let channel = 0; channel < 3; channel++) {
        const c = palette[colour * 3 + channel], white = level - DARK_LEVELS;
        packedBytes[4 - 2 * channel] = white < 0 ? trunc(c * level / 32) : trunc(c * (31 - white) / 32 + 8 * white);
      }
      table[level << 8 | colour] = packedDouble[0];
    }
  return table;
}

// weights of the 2x2 texels for the 16x16 positions inside a texel, index = (v * 16 + u) * 4
function bilinearWeights() {
  const weights = new Float64Array(16 * 16 * 4);
  for (let v = 0, i = 0; v < 16; v++)
    for (let u = 0; u < 16; u++) {
      weights[i++] = (16 - u) * (16 - v); weights[i++] = u * (16 - v);
      weights[i++] = (16 - u) * v; weights[i++] = u * v;
    }
  return weights;
}

// one eighth of the difference of two 16.16 numbers; the top byte is lost, as in the original
const eighth = difference => difference << 8 >> 11;

// Truncates like the x87 store: a value outside the 32-bit range becomes -2^31 (it does not wrap).  Rays almost parallel to the axis hit the
// wall so far away that this happens; the block next to such a corner shows it.
const toInt32 = value => Math.abs(value) < 2147483648 ? trunc(value) : -2147483648;

export class Tunnel {
  // texture = text44.pcx (256x256) as returned by readPcx
  constructor(texture) {
    this.texels = texture.pixels;
    this.colours = shadedColours(tunnelPalette(texture.palette));
    this.weights = bilinearWeights();
    const corners = CORNERS_X * CORNERS_Y;
    this.along = new Int32Array(corners);         // texture u: distance along the axis, sum of both tunnels
    this.around = new Int32Array(corners);        // texture v: angle round the axis, sum of both tunnels
    this.light = new Int32Array(corners);
    this.reset();
  }

  reset() {
    this.fade = 200;                              // > 0: fading in from black; < 0: flash; 0: normal
    this.cameraZ = -256;
    this.angleY = 0;
    this.angleZ = fround(3.14);
    this.secondTilt = fround(0.3);                // extra x and y rotation of the second tunnel
    this.centreA = this.centreB = NaN;            // set by the first logic step
    this.finished = false;
  }

  // One logic step (1/70 s).  position = order << 8 | row of the music.
  step(position) {
    if (this.fade === 0) {                        // flashes on the first two rows of orders 25, 26 and 27
      if (position === 0x1900 || position === 0x1901 || position === 0x1a00 || position === 0x1a01) this.fade = -125;
      else if (position === 0x1b00 || position === 0x1b01) this.fade = -127;
    }
    if (position >= 0x1c00) this.finished = true;
    if (this.fade > 0) this.fade--;
    else if (this.fade < 0) this.fade += 2;
    if (this.fade > 0) this.cameraZ = fround(this.cameraZ + trunc(this.fade / 40));   // extra speed at the start

    const tilt = Math.sin(this.angleZ), angle = this.angleZ + 0.013;
    this.angleZ = fround(angle);
    this.centreA = fround(Math.sin(angle * 4.4 * 0.5) * 2 + 2.32);
    this.centreB = fround(Math.cos(angle * 5.4 * 0.25) * 2 + 2.32);
    this.secondTilt = fround(tilt * 0.16666666666666666);
    this.cameraZ = fround(this.cameraZ + 8);
    this.angleY = fround(this.angleY + 0.0063);
  }

  // Draws the 640x300 RGB565 picture for the current state.
  render(screen) {
    if (Number.isNaN(this.centreA)) { screen.fill(0); return; }   // before the first step the original reads unset stack: a black picture
    this.along.fill(0); this.around.fill(0); this.light.fill(0);
    this.castRays(rotationXYZ(0, this.angleY, this.angleZ), this.centreA, this.centreB);
    this.castRays(rotationXYZ(this.secondTilt, fround(this.angleY + this.secondTilt), this.angleZ), this.centreB, this.centreA);
    this.applyFade();
    for (let row = 0; row < ROWS; row++)
      for (let column = 0; column < COLUMNS; column++) this.drawBlock(screen, column, row);
  }

  // Adds one tunnel to the corner tables.  squashX/Y scale the ray: the wall is an ellipse whose shape changes with time.
  castRays(matrix, squashX, squashY) {
    const {along, around, light, cameraZ} = this;
    for (let row = 0, corner = 0; row < CORNERS_Y; row++)
      for (let column = 0; column < CORNERS_X; column++, corner++) {
        const x = (column - 20) * 500, y = (row - 12) * 500, z = 12000;
        const rayX = fround(rotated(matrix, x, y, z, 0)), rayY = fround(rotated(matrix, x, y, z, 1)), rayZ = fround(rotated(matrix, x, y, z, 2));
        const scale = 1 / Math.sqrt(rayY * rayY + rayX * rayX + rayZ * rayZ);
        const dirX = fround(rayX * scale), dirY = fround(rayY * scale), dirZ = fround(rayZ * scale);

        // the camera is on the axis, so the quadratic equation of the hit has no linear term
        const wallX = dirX * squashX, wallY = dirY * squashY, a = wallX * wallX + wallY * wallY;
        const t = Math.sqrt(4 * a * RADIUS_SQUARED) / (2 * a);
        const angle = Math.atan2(t * dirY, fround(t * dirX));
        const hitZ = t * dirZ + cameraZ;

        along[corner] = toInt32(hitZ * 0.1 * FIXED + along[corner]);
        around[corner] = toInt32(angle * 256 * ONE_OVER_PI * 0.5 * FIXED + around[corner]);

        const distance = Math.abs(fround(fround(hitZ) - cameraZ)) || 1;
        const brightness = distance > 10000 ? 1 : Math.min(90, 32768 / distance);
        const value = trunc(fround(brightness) * FIXED);
        if (light[corner] === 0 || light[corner] > value) light[corner] = value;
      }
  }

  applyFade() {
    const {light, fade} = this;
    if (fade > 0) for (let i = 0; i < light.length; i++) light[i] = trunc(light[i] * (255 - fade) / 256);
    if (fade < 0) for (let i = 0; i < light.length; i++) light[i] = trunc(light[i] * (128 - fade) / 128);
  }

  drawBlock(screen, column, row) {
    const {along, around, light, texels, colours, weights} = this;
    const topLeft = row * CORNERS_X + column, bottomLeft = topLeft + CORNERS_X;
    // values at the left and right edge of the current line, and their change per line
    let uLeft = along[topLeft], uRight = along[topLeft + 1], vLeft = around[topLeft], vRight = around[topLeft + 1];
    let lightLeft = light[topLeft], lightRight = light[topLeft + 1];
    const uLeftStep = eighth(along[bottomLeft] - uLeft), uRightStep = eighth(along[bottomLeft + 1] - uRight);
    const vLeftStep = eighth(around[bottomLeft] - vLeft), vRightStep = eighth(around[bottomLeft + 1] - vRight);
    const lightLeftStep = eighth(light[bottomLeft] - lightLeft), lightRightStep = eighth(light[bottomLeft + 1] - lightRight);

    for (let line = 0; line < BLOCK; line += 2) {
      const y = row * BLOCK + line;
      if (y >= HEIGHT) return;
      let target = y * WIDTH + column * BLOCK;
      // 8.8 fixed point from here.  v and light share one 32-bit number (light in the upper half): one addition steps both, and what
      // overflows from v goes into the lowest bits of light, so they cannot be separated without changing pixels.
      let u = uLeft >>> 8, vAndLight = (vLeft >>> 8) + (lightLeft >>> 8 << 16) | 0;
      const uStep = eighth(uRight - uLeft) >> 8, vAndLightStep = (eighth(vRight - vLeft) >> 8) + (eighth(lightRight - lightLeft) >> 8 << 16) | 0;
      for (let x = 0; x < BLOCK; x += 2, target += 2) {
        const texelU = u >>> 8 & 255, texelV = vAndLight >>> 8 & 255, nextU = texelU + 1 & 255, nextV = texelV + 1 & 255;
        const weight = (vAndLight & 0xf0 | u >>> 4 & 15) * 4, shade = vAndLight >>> 26 << 8;
        packedDouble[0] = weights[weight] * colours[shade | texels[texelV << 8 | texelU]]
          + weights[weight + 1] * colours[shade | texels[texelV << 8 | nextU]]
          + weights[weight + 2] * colours[shade | texels[nextV << 8 | texelU]]
          + weights[weight + 3] * colours[shade | texels[nextV << 8 | nextU]];
        const colour = packedBytes[4] >> 3 << 11 | packedBytes[2] >> 2 << 5 | packedBytes[0] >> 3;
        screen[target] = screen[target + 1] = screen[target + WIDTH] = screen[target + WIDTH + 1] = colour;
        u += uStep; vAndLight = vAndLight + vAndLightStep | 0;
      }
      uLeft = uLeft + uLeftStep | 0; uRight = uRight + uRightStep | 0; vLeft = vLeft + vLeftStep | 0; vRight = vRight + vRightStep | 0;
      lightLeft = lightLeft + lightLeftStep | 0; lightRight = lightRight + lightRightStep | 0;
    }
  }
}
