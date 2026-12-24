// Anti-aliased lines that add light to a picture (saturating): 8-bit or RGB565.
import {WIDTH, HEIGHT} from './screen.js';

const {fround, trunc} = Math;
const LEFT = 1, RIGHT = WIDTH - 2, TOP = 1, BOTTOM = HEIGHT - 2;   // clip window
const FRACTION = 4294967296;                                      // 0.32 fixed point

const clamp = (value, low, high) => value <= low ? low : value >= high ? high : value;
// -1 before the window, 1 after it, 0 inside
const side = (value, low, high) => value < low ? -1 : value > high ? 1 : 0;

// Brightness of a pixel for each coverage 0..255.
export function coverageLight(intensity) {
  const light = new Uint8Array(256);
  for (let i = 0; i < 256; i++) light[i] = Math.min(255, fround(i * intensity));
  return light;
}

export function drawLine(picture, light, x0, y0, x1, y1) {
  traceLine(x0, y0, x1, y1, (offset, coverage) => { picture[offset] = Math.min(255, picture[offset] + light[coverage]); });
}

// Grey light on an RGB565 picture.  The original puts the channels back in the wrong order, so every pixel touched by a line also has its red
// and blue exchanged (twice where two lines cross).
export function drawLine565(picture, intensity, x0, y0, x1, y1) {
  traceLine(x0, y0, x1, y1, (offset, coverage) => {
    const colour = picture[offset], light5 = trunc(coverage * 0.125 * intensity), light6 = trunc(coverage * 0.25 * intensity);
    const red = Math.min(31, (colour >> 11) + light5), green = Math.min(63, (colour >> 5 & 63) + light6), blue = Math.min(31, (colour & 31) + light5);
    picture[offset] = blue << 11 | green << 5 | red;
  });
}

// Clips the line to the window and calls plot(offset, coverage 0..255) for two neighbouring pixels per step.  All coordinates are single
// precision.
function traceLine(x0, y0, x1, y1, plot) {
  let from = side(x0, LEFT, RIGHT), to = side(x1, LEFT, RIGHT);
  if (from && from === to) return;
  if (from || to) {
    // Both ends are recomputed from the line equation, also the one that was inside: that moves it by a rounding error, as in the original.
    const slope = (y1 - y0) / (x1 - x0), offset = y0 - x0 * slope;
    x0 = clamp(x0, LEFT, RIGHT); y0 = fround(x0 * slope + offset);
    x1 = clamp(x1, LEFT, RIGHT); y1 = fround(x1 * slope + offset);
  }
  from = side(y0, TOP, BOTTOM); to = side(y1, TOP, BOTTOM);
  if (from && from === to) return;
  if (from || to) {
    const slope = (x1 - x0) / (y1 - y0), offset = x0 - y0 * slope;
    y0 = clamp(y0, TOP, BOTTOM); x0 = fround(clamp(y0 * slope + offset, LEFT, RIGHT));
    y1 = clamp(y1, TOP, BOTTOM); x1 = fround(clamp(y1 * slope + offset, LEFT, RIGHT));
  }

  // Work along the longer direction ("major"), always forwards: a direction that runs backwards is mirrored, coordinate and stride both.
  let major = x0, majorEnd = x1, minor = y0, majorLength = fround(x1 - x0), minorLength = fround(y1 - y0);
  let majorStride = 1, minorStride = WIDTH, minorLimit = BOTTOM, minorEnd = y1;
  if (majorLength <= 0) { majorStride = -1; major = -major; majorEnd = -majorEnd; majorLength = -majorLength; }
  if (minorLength <= 0) { minorStride = -WIDTH; minor = -minor; minorEnd = -minorEnd; minorLength = -minorLength; }
  if (minorLength > majorLength) {
    [major, minor, majorEnd] = [minor, major, minorEnd];
    [majorLength, minorLength] = [minorLength, majorLength];
    [majorStride, minorStride] = [minorStride, majorStride];
    minorLimit = RIGHT;
  }
  const exactSlope = majorLength === 0 ? 0 : minorLength / majorLength, slope = fround(exactSlope);
  const slopeStep = trunc(Math.min(exactSlope * FRACTION, FRACTION - 1)) >>> 0;

  // Start at the whole pixel of the first end; skip pixels whose minor coordinate is outside the picture.
  let pixel = trunc(major), remaining = Math.abs(trunc(majorEnd) - pixel), position, line;
  for (;; pixel++, remaining--) {
    if (remaining < 0) return;
    const exact = (pixel - major) * slope + minor;
    position = fround(exact); line = trunc(exact);
    if (line < 0) line--;                                         // mirrored: the pixel pair starts one line further
    if (Math.abs(line) >= 1 && Math.abs(line) <= minorLimit) break;
  }
  let offset = majorStride * pixel + minorStride * line, fraction = trunc(position % 1 * FRACTION) >>> 0;
  for (;; remaining--) {
    const coverage = fraction >>> 24;                             // shared between this pixel and its neighbour in the minor direction
    plot(offset + minorStride, coverage);
    plot(offset, 255 - coverage);
    if (remaining === 0) return;
    offset += majorStride; fraction += slopeStep;
    if (fraction >= FRACTION) { fraction -= FRACTION; offset += minorStride; }
  }
}
