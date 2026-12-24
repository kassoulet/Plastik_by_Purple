// Clipping of triangles against the view pyramid, whose sides are the planes x = z, x = -z, y = z and y = -z.
// A vertex is {x, y, z, screenX, screenY, outside, u, v}; all numbers are single precision.
import {WIDTH, HEIGHT} from './screen.js';

const {fround} = Math;
export const FAR = 5120;
const BEHIND = 1, FAR_AWAY = 32;                       // flags of "outside" besides those of the four planes
const PLANES = [
  {flag: 8, axis: 'x', other: 'y', sign: 1}, {flag: 16, axis: 'x', other: 'y', sign: -1},
  {flag: 2, axis: 'y', other: 'x', sign: 1}, {flag: 4, axis: 'y', other: 'x', sign: -1},
];

export function classify(vertex) {
  const {x, y, z} = vertex;
  let outside = z > FAR ? FAR_AWAY : 0;
  if (z <= 0) {
    outside |= BEHIND;
    if (x >= 0) outside |= -z > x ? 8 | 16 : 8; else outside |= x > z ? 8 | 16 : 16;
    if (y >= 0) outside |= -z > y ? 2 | 4 : 2; else outside |= y > z ? 2 | 4 : 4;
  } else {
    if (x > 0) { if (x >= z) outside |= 8; } else if (-x >= z) outside |= 16;
    if (y > 0) { if (y >= z) outside |= 2; } else if (-y >= z) outside |= 4;
  }
  vertex.outside = outside;
}

export function project(vertex, scaleX, scaleY) {
  const perspective = 1 / vertex.z;
  vertex.screenX = fround(vertex.x * scaleX * perspective + WIDTH / 2);
  vertex.screenY = fround(vertex.y * scaleY * perspective + HEIGHT / 2);
}

// Point where the edge from -> to meets a plane.  It is computed from the slope of the edge, so the order of the two ends matters for rounding.
function intersect({axis, other, sign}, from, to) {
  const along = fround(to[axis] - from[axis]), depth = fround(to.z - from.z);
  const slope = along === 0 ? 99911 : fround(depth / along);
  const crossing = (to.z - slope * to[axis]) / (1 - sign * slope);
  const point = {screenX: 0, screenY: 0, outside: 0, z: fround(crossing)};
  point[axis] = fround(sign * crossing);
  const done = fround(from.z - point.z), scale = 1 / (depth === 0 ? fround(0.001) : depth);
  const between = name => fround((from[name] - to[name]) * done * scale + from[name]);
  point[other] = between(other); point.u = between('u'); point.v = between('v');
  classify(point);
  return point;
}

// Clips against one plane after the other and hands what is left, one or more triangles, to draw(a, b, c).
export function clipTriangle(a, b, c, draw, plane = 0) {
  if (plane === PLANES.length) { draw(a, b, c); return; }
  const side = PLANES[plane], next = (p, q, r) => clipTriangle(p, q, r, draw, plane + 1);
  const outA = a.outside & side.flag, outB = b.outside & side.flag, outC = c.outside & side.flag;
  const corner = (inside, p, q) => next(inside, intersect(side, inside, p), intersect(side, inside, q));     // two vertices outside
  const cut = (outer, p, q) => {                                                                             // one outside: a quad is left
    const onQ = intersect(side, outer, q);
    next(onQ, p, q);
    next(onQ, p, intersect(side, outer, p));
  };
  if (outA && outB && outC) return;
  if (outA && outB) corner(c, a, b);
  else if (outB && outC) corner(a, b, c);
  else if (outA && outC) corner(b, a, c);
  else if (outA) cut(a, b, c);
  else if (outB) cut(b, c, a);
  else if (outC) cut(c, a, b);
  else next(a, b, c);
}
