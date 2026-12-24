// Anti-aliased lines that add light to an 8-bit picture (saturating).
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

// Clips the line to the window and draws it.  All coordinates are single precision.
export function drawLine(picture, light, x0, y0, x1, y1) {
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
    picture[offset + minorStride] = Math.min(255, picture[offset + minorStride] + light[coverage]);
    picture[offset] = Math.min(255, picture[offset] + light[255 - coverage]);
    if (remaining === 0) return;
    offset += majorStride; fraction += slopeStep;
    if (fraction >= FRACTION) { fraction -= FRACTION; offset += minorStride; }
  }
}
