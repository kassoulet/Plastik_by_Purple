// Textured triangles with perspective correction on an 8-bit picture.  u/z, v/z and 1/z are linear on the screen; the division is done for every
// 16th pixel of a line and the texture coordinates in between are interpolated.
import {WIDTH} from './screen.js';

const {fround, trunc} = Math;
const ONE = 65536;                                     // 16.16 fixed point for the edges
const RUN = 16;                                        // pixels between two divisions
const lineOf = y => trunc(y + 0.9999999);              // first picture line at or below y

// To the nearest whole number, halves to the even one.  Numbers that do not fit in 32 bits (1/z next to 0 at the far end of a run) give -2^31.
function toNearest(value) {
  if (Math.abs(value) >= 2147483648) return -2147483648;
  const rounded = Math.round(value);
  return rounded - value === 0.5 && rounded & 1 ? rounded - 1 : rounded;
}

// A point of the texture plane: u and v over z, and w = 16 / z.  v runs upwards.
function overDepth({z, u, v}) {
  const w = fround(16 / z);
  return {u: fround(u * w), v: fround(-v * w), w};
}
// change from one point to another per line, as exact as it is computed
const slope = (from, to, perLine) => ({u: (to.u - from.u) * perLine / ONE, v: (to.v - from.v) * perLine / ONE, w: (to.w - from.w) * perLine / ONE});
const single = ({u, v, w}) => ({u: fround(u), v: fround(v), w: fround(w)});
const along = (point, step, distance) => single({u: step.u * distance + point.u, v: step.v * distance + point.v, w: step.w * distance + point.w});

// a, b, c: {screenX, screenY, z, u, v}; texture: 256x256 bytes.  The triangle has to be inside the picture.
export function drawPerspectiveTriangle(picture, texture, a, b, c) {
  let top = a, middle = b, bottom = c;
  if (top.screenY > middle.screenY) [top, middle] = [middle, top];
  if (top.screenY > bottom.screenY) [top, bottom] = [bottom, top];
  if (middle.screenY > bottom.screenY) [middle, bottom] = [bottom, middle];
  const x0 = top.screenX, y0 = top.screenY, x1 = middle.screenX, y1 = middle.screenY, x2 = bottom.screenX, y2 = bottom.screenY;
  const height = fround(y2 - y0), upperHeight = fround(y1 - y0), lowerHeight = fround(y2 - y1);
  if (height === 0) return;
  const middleToBottom = fround(y1 - y2), topToBottom = fround(y0 - y2);
  const area = (x0 - x2) * middleToBottom - (x1 - x2) * topToBottom;
  if (area === 0) return;

  // change per 16 pixels to the right, and per pixel
  const atTop = overDepth(top), atMiddle = overDepth(middle), atBottom = overDepth(bottom), perArea = fround(16 / fround(area));
  const perRun = name => ((atTop[name] - atBottom[name]) * middleToBottom - (atMiddle[name] - atBottom[name]) * topToBottom) * perArea;
  const runExact = {u: perRun('u'), v: perRun('v'), w: perRun('w')}, run = single(runExact);
  const pixel = single({u: runExact.u / 1048576, v: runExact.v / 1048576, w: runExact.w / 1048576});     // per 1/65536 pixel
  const surface = {picture, texture, run, pixel};

  const longWidth = fround(x2 - x0), upperWidth = fround(x1 - x0);
  const middleIsLeft = fround(upperHeight / height * longWidth - upperWidth) > 0;
  const perLine = fround(ONE / height), perUpperLine = fround(ONE / upperHeight), perLowerLine = fround(ONE / lowerHeight);
  const firstLine = lineOf(y0), middleLine = lineOf(y1), startX = trunc(x0 * ONE);
  const edgeFrom = (step, offset, x) => ({step, x: trunc(step * offset + x)});

  // upper part; the texture is followed along the left edge
  const long = edgeFrom(trunc(longWidth * perLine), firstLine - y0, startX);
  let left = long, right = long, step = single(slope(atTop, atBottom, perLine)), start = along(atTop, step, firstLine - y0);
  if (upperHeight !== 0) {
    const short = edgeFrom(trunc(fround(upperWidth * perUpperLine)), firstLine - y0, startX);
    if (middleIsLeft) {
      left = short;
      step = single(slope(atTop, atMiddle, perUpperLine)); start = along(atTop, step, firstLine - y0);
    } else right = short;
    start = drawLines(surface, firstLine, middleLine, left, right, start, step);
  }
  if (lowerHeight === 0) return;

  // lower part: the edge middle -> bottom replaces the short one
  const short = edgeFrom(trunc((x2 - x1) * perLowerLine), middleLine - y1, x1 * ONE);
  if (middleIsLeft) {
    const exactStep = slope(atMiddle, atBottom, perLowerLine);
    left = short; right = long;
    start = along(atMiddle, exactStep, middleLine - y1); step = single(exactStep);
  } else { left = long; right = short; }
  drawLines(surface, middleLine, lineOf(y2), left, right, start, step);
}

// Draws the lines from..to-1, moves the edges down and returns the texture position at the left edge of the next line.
function drawLines({picture, texture, run, pixel}, from, to, left, right, start, step) {
  for (let y = from; y < to; y++) {
    const x = left.x >>> 16, width = (right.x >>> 16) - x;
    if (width > 0) drawLine(picture, y * WIDTH + x, width, texture, along(start, pixel, (x << 16) - left.x), run);
    left.x = left.x + left.step | 0; right.x = right.x + right.step | 0;
    start = {u: fround(start.u + step.u), v: fround(start.v + step.v), w: fround(start.w + step.w)};
  }
  return start;
}

function drawLine(picture, target, width, texture, {u, v, w}, run) {
  let depth = 256 / w, texelU = toNearest(u * depth), texelV = toNearest(v * depth);                      // 8 fraction bits
  for (let done = 0; done < width; done += RUN) {
    u = fround(u + run.u); v = fround(v + run.v); w = fround(w + run.w);
    depth = 256 / w;
    const nextU = toNearest(u * depth), nextV = toNearest(v * depth);
    // v and u share one 32-bit number, 16 bits each, so u carries into the last bit of v
    const step = (nextV - texelV >>> 4) << 16 | (nextU - texelU >>> 4) & 0xffff;
    let position = texelV << 16 | texelU & 0xffff;
    for (const end = target + Math.min(RUN, width - done); target < end; target++) {
      picture[target] = texture[position >>> 24 << 8 | position >>> 8 & 255];
      position = position + step | 0;
    }
    texelU = nextU; texelV = nextV;
  }
}
