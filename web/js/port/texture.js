// Textured triangles on an RGB565 picture (affine mapping, no filtering), as drawn by the demo's 3D engine.
import {WIDTH} from './screen.js';

const {fround, trunc} = Math;
const ONE = 65536;                                     // 16.16 fixed point
const lineOf = y => trunc(y + 0.9999999);              // first picture line at or below y

// One edge of the triangle, or the texture along it: value at the current line and change per line, both 16.16 whole numbers.
class Slope {
  constructor(step) { this.step = trunc(step); this.value = 0; }
  next() { this.value = this.value + this.step | 0; }
}

// a, b, c: {screenX, screenY, u, v}; texture: 256x256 RGB565 colours.  The triangle has to be inside the picture.
export function drawTexturedTriangle(picture, texture, a, b, c) {
  let top = a, middle = b, bottom = c;
  if (top.screenY > middle.screenY) [top, middle] = [middle, top];
  if (top.screenY > bottom.screenY) [top, bottom] = [bottom, top];
  if (middle.screenY > bottom.screenY) [middle, bottom] = [bottom, middle];
  const x0 = top.screenX, y0 = top.screenY, x1 = middle.screenX, y1 = middle.screenY, x2 = bottom.screenX, y2 = bottom.screenY;
  const height = fround(y2 - y0), upperHeight = fround(y1 - y0), lowerHeight = fround(y2 - y1);
  if (height === 0) return;

  const area = (x0 - x2) * fround(y1 - y2) - (x1 - x2) * fround(y0 - y2);
  if (area === 0) return;
  // texture change per pixel to the right, the same for the whole triangle
  const perArea = fround(ONE / area);
  const uStep = trunc(((top.u - bottom.u) * fround(y1 - y2) - (middle.u - bottom.u) * fround(y0 - y2)) * perArea);
  const vStep = trunc(((top.v - bottom.v) * fround(y1 - y2) - (middle.v - bottom.v) * fround(y0 - y2)) * perArea);

  const longWidth = fround(x2 - x0), upperWidth = fround(x1 - x0);
  const middleIsLeft = fround(upperHeight / height * longWidth - upperWidth) > 0;
  const perLine = fround(ONE / height), perUpperLine = fround(ONE / upperHeight), perLowerLine = fround(ONE / lowerHeight);
  const span = {picture, texture, uStep, vStep};

  // upper part: from the top vertex, texture coordinates are followed along the left edge
  let left, right, u, v;
  const long = new Slope(longWidth * perLine), firstLine = lineOf(y0), upperOffset = firstLine - y0;
  if (upperHeight !== 0) {
    const short = new Slope(fround(upperWidth * perUpperLine));
    [left, right] = middleIsLeft ? [short, long] : [long, short];
  } else left = right = long;
  if (!middleIsLeft) { u = new Slope((bottom.u - top.u) * perLine); v = new Slope((bottom.v - top.v) * perLine); }
  else if (upperHeight !== 0) { u = new Slope((middle.u - top.u) * perUpperLine); v = new Slope((middle.v - top.v) * perUpperLine); }
  else { u = new Slope(0); v = new Slope(0); }
  const startX = fround(trunc(x0 * ONE));
  for (const edge of new Set([left, right])) edge.value = trunc(fround(edge.step * upperOffset + startX));
  u.value = trunc(u.step * upperOffset + trunc(top.u * ONE)); v.value = trunc(v.step * upperOffset + trunc(top.v * ONE));
  const middleLine = lineOf(y1);
  if (upperHeight !== 0) drawLines(span, firstLine, middleLine, left, right, u, v);
  if (lowerHeight === 0) return;

  // lower part: the edge middle -> bottom replaces the short one
  const short = new Slope((x2 - x1) * perLowerLine), lowerOffset = middleLine - y1;
  short.value = trunc(short.step * lowerOffset + x1 * ONE);
  if (middleIsLeft) {
    left = short;
    u = new Slope((bottom.u - middle.u) * perLowerLine); v = new Slope((bottom.v - middle.v) * perLowerLine);
    u.value = trunc(u.step * lowerOffset + middle.u * ONE); v.value = trunc(v.step * lowerOffset + middle.v * ONE);
  } else right = short;
  drawLines(span, middleLine, lineOf(y2), left, right, u, v);
}

function drawLines({picture, texture, uStep, vStep}, from, to, left, right, u, v) {
  const stepU = uStep >> 1, stepV = vStep >> 1;        // inside a line texture coordinates have 15 fraction bits
  for (let y = from; y < to; y++) {
    const start = left.value >>> 16, end = right.value >>> 16;
    let texelU = u.value >>> 1, texelV = v.value >>> 1;
    for (let target = y * WIDTH + start, last = y * WIDTH + end; target < last; target++) {
      picture[target] = texture[(texelV >>> 15 & 255) << 8 | texelU >>> 15 & 255];
      texelU = texelU + stepU | 0; texelV = texelV + stepV | 0;
    }
    left.next(); right.next(); u.next(); v.next();
  }
}

// The same triangle in one colour.  Its edges are computed in a slightly different way, so they can differ by a pixel.
export function drawFlatTriangle(picture, colour, a, b, c) {
  let top = a, middle = b, bottom = c;
  if (top.screenY > middle.screenY) [top, middle] = [middle, top];
  if (top.screenY > bottom.screenY) [top, bottom] = [bottom, top];
  if (middle.screenY > bottom.screenY) [middle, bottom] = [bottom, middle];
  const x0 = top.screenX, y0 = top.screenY, x1 = middle.screenX, y1 = middle.screenY, x2 = bottom.screenX, y2 = bottom.screenY;
  const height = fround(y2 - y0), upperHeight = fround(y1 - y0), lowerHeight = fround(y2 - y1);
  if (height === 0) return;
  const longWidth = fround(x2 - x0), perLine = fround(1 / height);
  const middleIsLeft = fround((y1 - y0) * perLine * longWidth - fround(x1 - x0)) > 0;

  const long = new Slope(middleIsLeft ? longWidth * ONE / height : longWidth * ONE * perLine);
  const short = new Slope(upperHeight === 0 ? 0 : fround((x1 - x0) * ONE) / upperHeight);
  const firstLine = lineOf(y0), middleLine = lineOf(y1), startX = trunc(x0 * ONE);
  for (const edge of [long, short]) edge.value = trunc(edge.step * (firstLine - y0) + startX);
  const fill = (from, to, left, right) => {
    for (let y = from; y < to; y++, left.next(), right.next()) {
      const start = left.value >> 16, end = right.value >> 16;
      if (end > start) picture.fill(colour, y * WIDTH + start, y * WIDTH + end);
    }
  };
  if (upperHeight !== 0) fill(firstLine, middleLine, middleIsLeft ? short : long, middleIsLeft ? long : short);
  if (lowerHeight === 0) return;
  const lower = new Slope((x2 - x1) * ONE / lowerHeight);
  lower.value = trunc(lower.step * (middleLine - y1) + x1 * ONE);
  fill(middleLine, lineOf(y2), middleIsLeft ? lower : long, middleIsLeft ? long : lower);
}

// A one-coloured triangle again, as drawn by the 3D Studio player of scene G: it starts on the line above the first whole one, so everything
// sits up to a line higher.
export function drawPlainTriangle(picture, colour, a, b, c) {
  let top = a, middle = b, bottom = c;
  if (top.screenY > middle.screenY) [top, middle] = [middle, top];
  if (top.screenY > bottom.screenY) [top, bottom] = [bottom, top];
  if (middle.screenY > bottom.screenY) [middle, bottom] = [bottom, middle];
  const x0 = top.screenX, y0 = top.screenY, x1 = middle.screenX, y1 = middle.screenY, x2 = bottom.screenX, y2 = bottom.screenY;
  const height = fround(y2 - y0), upperHeight = fround(y1 - y0), lowerHeight = fround(y2 - y1);
  if (height === 0) return;
  const longWidth = fround(x2 - x0), upperWidth = fround(x1 - x0), middleIsLeft = fround(1 / height * upperHeight * longWidth - upperWidth) > 0;
  const above = y => trunc(y + 0.99999) - y;           // way to the next whole line

  const startX = trunc(x0 * ONE), long = new Slope(fround(longWidth * fround(1 / height * ONE)));
  const short = new Slope(upperHeight === 0 ? 0 : fround(upperWidth * fround(ONE / upperHeight)));
  for (const edge of [long, short]) edge.value = trunc(edge.step * above(y0) + startX);
  const fill = (from, to, left, right) => {
    for (let y = from; y < to; y++, left.next(), right.next()) {
      const start = left.value >>> 16, end = right.value >>> 16;
      if (end > start) picture.fill(colour, y * WIDTH + start, y * WIDTH + end);
    }
  };
  if (upperHeight !== 0) fill(trunc(y0), trunc(y1), middleIsLeft ? short : long, middleIsLeft ? long : short);
  if (lowerHeight === 0) return;
  const lower = new Slope(fround(fround(x2 - x1) * fround(ONE / lowerHeight)));
  lower.value = trunc(lower.step * above(y1) + x1 * ONE);
  fill(trunc(y1), trunc(y2), middleIsLeft ? lower : long, middleIsLeft ? long : lower);
}
