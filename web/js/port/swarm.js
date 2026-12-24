// Scene B: a swarm of up to 130 small pyramids on a turning sphere, all pointing at a target that circles around, next to a set of pulsing
// discs.  The music changes the size of the sphere and the distance.
import {WIDTH, HEIGHT} from './screen.js';
import {classify, clipTriangle, project} from './clip.js';
import {drawFlatTriangle} from './texture.js';
import {drawDisc} from './discs.js';
import {rotationXYZ, rotated} from './matrix.js';
import {sortByDepth} from './depthsort.js';
import {rgb565, Title} from './title.js';

const {fround, trunc} = Math;
const TURN = 0.001953125;                              // 1 / 512
const SCALE_X = trunc(WIDTH * fround(1.2) * 0.5 / fround(1.2)), SCALE_Y = trunc(HEIGHT * 1.44 * 0.5 * 0.8333333333333333 / 1.2);
const STRETCH_X = fround(1.2), STRETCH_Y = fround(fround(1.2) * 1.2 * 1.18);                            // for pixels that are not square
const DISCS_X = 495, DISCS_Y = 150, SWARM_X = -600, TARGET_ORBIT = 2000;
const TITLE_X = 20, TITLE_Y = 180;
const PYRAMID = [[0, 0, 52], [0, -43, -49], [43, 0, -49], [0, 43, -49], [-43, 0, -49]].map(([x, y, z]) => [3 * x, -3 * y, 3 * z]);
const SIDES = [[0, 1, 2], [0, 2, 3], [0, 3, 4], [0, 4, 1], [2, 1, 3], [3, 1, 4]];
const at = (position, start) => position === start || position === start + 1;

// What the music can trigger.  "event" holds one of these, then counts down from 100 to 0 in steps of 10, and nothing can happen before it is 0.
const CLOSER = 201, SPREAD = 202, SHRINK = 203, NEAR = 204;
const DEAD_END = 205;                                  // no effect, and as its countdown misses 0, nothing happens after it

// Orientation that looks from eye to target with the y axis up: rows are right, up, and backwards.  Each value is used unrounded where it is
// computed and in single precision afterwards.
function lookAt(eye, target) {
  const sum = (a, b, c) => fround(a) + fround(b) + fround(c);
  const d = eye.map((e, i) => e - target[i]), byLength = 1 / Math.sqrt(sum(d[0] * fround(d[0]), d[1] * fround(d[1]), d[2] * fround(d[2])));
  const back = d.map(c => fround(fround(c) * byLength)), [bx, by, bz] = back;

  const flat = [-by * bx, 1 - by * by, -by * bz], byFlat = 1 / Math.sqrt(sum(...flat.map(c => c * fround(c))));
  const [ux, uy, uz] = flat.map(c => fround(fround(c) * byFlat));
  const right = [by * uz - bz * uy, bz * ux - bx * uz, bx * uy - by * ux], [rx, ry, rz] = right.map(fround);
  const up = [right[1] * bz - rz * by, right[2] * bx - rx * bz, right[0] * by - ry * bx];
  const byUp = 1 / Math.sqrt(sum(...up.map(c => c * fround(c))));
  return Float32Array.of(rx, ry, rz, ...up.map(c => fround(c) * byUp), bx, by, bz);
}

export class Swarm {
  // files: desing1.pcx (palette of the discs), flatcol.pcx (palette of the pyramids), mp.pcx (title), ma.pcx (its transparency);
  // model: Int16Array, x y z of the places on the sphere; previous: the last picture of scene A, which the first frame shows.
  constructor(files, model, previous = null) {
    this.places = model;
    this.placeCount = model.length / 3;
    const discPalette = files['desing1.pcx'].palette.slice();
    discPalette.copyWithin(765, 762, 765);             // colour 255 is the same as 254
    this.discColours = Uint16Array.from({length: 256}, (_, c) => {
      const shade = value => value * 63 >> 6;
      return shade(discPalette[c * 3] >> 1) << 11 | shade(discPalette[c * 3 + 1]) << 5 | shade(discPalette[c * 3 + 2] >> 1);
    });
    this.sideColours = rgb565({pixels: Uint8Array.from({length: 256}, (_, c) => c), palette: files['flatcol.pcx'].palette});
    this.title = new Title(files['mp.pcx'], files['ma.pcx']);
    this.discs = new Uint8Array(WIDTH * HEIGHT);
    this.picture = new Uint16Array(WIDTH * HEIGHT);
    this.previous = previous;
    this.reset();
  }

  reset() {
    this.position = 0x800;
    this.time = 0;
    this.count = 0;                                    // pyramids in the swarm
    this.size = 800; this.distance = 2000;
    this.angleX = this.angleY = this.angleZ = 0;
    this.event = 0;
    this.finished = false;
    this.discs.fill(255);
    if (this.previous) this.picture.set(this.previous); else this.picture.fill(0);
  }

  // One logic step (1/70 s).  position = order << 8 | row of the music.
  step(position) {
    this.position = position;
    if (position <= 0xf1a && this.count < this.placeCount) this.count++;
    if (position >= 0xf00 && this.count > 0) this.count--;
    const trigger = (when, event) => { if (when && this.event === 0) this.event = event; };
    trigger(at(position, 0xa00), SPREAD);
    trigger(at(position, 0xb00), SHRINK);
    trigger(at(position, 0xc00), CLOSER);
    trigger(at(position, 0xd00), SPREAD);
    trigger(at(position, 0xe00), NEAR);
    trigger(position === 0xe06, DEAD_END);
    trigger(at(position, 0xf00), NEAR);
    trigger(position === 0xf06, DEAD_END);
    if (position === 0x1000) this.finished = true;
    if (this.event !== 0) {
      if (this.event === CLOSER) this.distance -= 900;
      if (this.event === SPREAD) this.size = 1800;
      if (this.event === SHRINK) this.size = 10;
      if (this.event === NEAR) this.distance = 1000;
      if (this.event >= CLOSER && this.event <= NEAR) this.event = 100;
      this.event = this.event - 10 & 0xffff;
    }
    if (this.size > 700) this.size = fround(this.size - 10);
    if (this.size < 700) this.size = fround(this.size + 10);
    if (this.distance < 2000) this.distance += 20;
    this.angleX = fround(this.angleX + 0.003);
    this.angleY = fround(this.angleY + 0.004);
    this.angleZ = fround(this.angleZ + 0.005);
    this.time += 3;
  }

  // Shows the picture drawn before, with the title on it.
  show(screen) {
    screen.set(this.picture);
    if (this.position >= 0xc00 && this.position <= 0xf3d) this.title.draw(screen, TITLE_X, TITLE_Y);
  }

  // Draws the picture for the current state.
  draw() {
    this.drawDiscs();
    for (let i = 0; i < this.picture.length; i++) this.picture[i] = this.discColours[this.discs[i]];
    this.drawSwarm();
  }

  drawDiscs() {
    const {discs} = this, angle = this.time * 3.1415 * TURN, THIRD = 2.094333333333333;
    drawDisc(discs, false, DISCS_X, DISCS_Y, 250);
    drawDisc(discs, true, DISCS_X, DISCS_Y, 110);
    // a black disc that circles slowly, and three white ones that circle around its centre and change their size
    const slow = angle * 0.25 + THIRD, centreX = 12 * Math.sin(slow), centreY = 12 * Math.cos(slow);
    drawDisc(discs, false, fround(centreX + DISCS_X), fround(centreY + DISCS_Y), 90);
    for (const offset of [THIRD, 4.188666666666666, 6.283]) {
      const own = angle + offset, sine = Math.sin(own), cosine = Math.cos(own);
      drawDisc(discs, true, fround(sine * 45 + DISCS_X + centreX), fround(cosine * 45 + DISCS_Y + centreY), fround(cosine * 8 + 30));
    }
  }

  drawSwarm() {
    const {picture} = this, {points, vertices, faces} = this.buildSwarm();
    const depth = Int32Array.from(faces, ([a, b, c]) => trunc(vertices[a].z + vertices[b].z + vertices[c].z)), order = Int32Array.from(faces, (_, i) => i);
    sortByDepth(depth, order, 0, order.length - 1);
    for (let i = order.length - 1; i >= 0; i--) {      // far to near
      const number = order[i], [a, b, c] = faces[number].map(vertex => vertices[vertex]);
      if (number === vertices.length - 1) continue;    // meant to leave out the target, but it compares a face with a vertex number
      if (a.outside & b.outside & c.outside) continue;
      const facing = (a.z * b.y - a.y * b.z) * c.x + (a.x * b.z - a.z * b.x) * c.y + (a.y * b.x - a.x * b.y) * c.z;
      if (!(facing > 0)) continue;
      const colour = this.sideColours[this.brightness(points, faces[number])];
      if (a.outside | b.outside | c.outside) clipTriangle(a, b, c, (p, q, r) => {
        for (const vertex of [p, q, r]) project(vertex, SCALE_X, SCALE_Y);
        drawFlatTriangle(picture, colour, p, q, r);
      });
      else drawFlatTriangle(picture, colour, a, b, c);
    }
  }

  // Light from the viewer: 0 for a side seen edge-on to 255.
  brightness(points, [a, b, c]) {
    const [e1x, e1y, e1z] = points[b].map((value, i) => value - points[a][i]), [e2x, e2y, e2z] = points[c].map((value, i) => value - points[a][i]);
    const x = e1y * e2z - e1z * e2y, y = e1z * e2x - e1x * e2z, z = e1x * e2y - e1y * e2x;
    const normalZ = fround(fround(z) * (1 / Math.sqrt(fround(y * fround(y) + x * fround(x) + z * fround(z)))));
    return Math.min(255, Math.max(0, trunc(-255 * normalZ)));
  }

  // All corners in whole numbers (points) and as seen by the camera (vertices), and the triangles as vertex numbers.
  buildSwarm() {
    const {places, size, count} = this, points = [], faces = [];
    const turned = rotationXYZ(this.angleX, this.angleY, this.angleZ).map((value, i) => value * [STRETCH_X, STRETCH_Y, 1][i % 3]);
    const orbit = this.time * 2.1415 * TURN;
    const target = [Math.sin(orbit), Math.cos(orbit), Math.cos(this.time * 2.3415 * TURN)].map(value => fround(value * TARGET_ORBIT));
    for (let i = 0; i < count; i++) {
      const place = [0, 1, 2].map(c => fround(rotated(turned, places[i * 3], places[i * 3 + 1], places[i * 3 + 2], c)));
      const [dx, dy, dz] = place.map((value, c) => value - target[c]);
      const pull = 800 / (fround(Math.sqrt(dx * dx + dy * dy + dz * dz)) || 1);
      const eye = place.map((value, c) => fround(value - fround((value * size * 0.00125 - target[c]) * pull)));
      const matrix = lookAt(eye, target);
      SIDES.forEach(side => faces.push(side.map(corner => i * PYRAMID.length + corner)));
      for (const [x, y, z] of PYRAMID) {
        const [px, py, pz] = [0, 1, 2].map(c => fround(rotated(matrix, x, y, z, c) - eye[c]));
        points.push([trunc(px + SWARM_X), trunc(py), trunc(pz)]);
      }
    }
    faces.push([points.length, points.length, points.length]);                                          // the target, as an invisible triangle
    points.push([trunc(-target[0] + SWARM_X), trunc(-target[1]), trunc(target[2])]);
    const vertices = points.map(([x, y, z]) => {
      const vertex = {x, y, z: z + this.distance, screenX: 0, screenY: 0, outside: 0, u: 0, v: 0};
      classify(vertex);
      if (!vertex.outside) {
        vertex.screenX = fround(SCALE_X * vertex.x / vertex.z + WIDTH / 2);
        vertex.screenY = fround(SCALE_Y * vertex.y / vertex.z + HEIGHT / 2);
      }
      return vertex;
    });
    return {points, vertices, faces};
  }
}
