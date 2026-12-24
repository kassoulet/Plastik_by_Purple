// Scene E: a turning, writhing object with a mirror surface over a still background.  The rotation angles differ from vertex to vertex (by the
// distance from the centre) and drift with time, which twists the object.  The mirror is an environment map: the texture coordinates of a
// vertex are the x and y of its turned normal.  Two or three times the music lights up the edges of the triangles.
import {WIDTH, HEIGHT} from './screen.js';
import {FAR, classify, clipTriangle, project} from './clip.js';
import {drawFlatTriangle, drawTexturedTriangle} from './texture.js';
import {drawLine565} from './lines.js';

const {fround, trunc} = Math;
const SCALE_X = 320, SCALE_Y = 149;                    // perspective; the original computes 149.99.. for y and cuts it
const FIRST_COLOUR = 63454;                            // left over from an earlier scene
const TITLE_X = 470, TITLE_SIZE = 126;
const at = (position, start) => position === start || position === start + 1;
const toInt32 = value => Math.abs(value) < 2147483648 ? trunc(value) : -2147483648;   // like the x87 store

const rgb565 = ({pixels, palette}) => Uint16Array.from(pixels, c => palette[c * 3] >> 1 << 11 | palette[c * 3 + 1] << 5 | palette[c * 3 + 2] >> 1);

// Vertex normals: the unit normals of the faces are summed up in whole numbers, each addition cut, and divided by their count.
function vertexNormals(points, faces) {
  const sums = new Int32Array(points.length), counts = new Int32Array(points.length / 3);
  for (let f = 0; f < faces.length; f += 3) {
    const [a, b, c] = faces.subarray(f, f + 3), edge = (p, q, axis) => points[q * 3 + axis] - points[p * 3 + axis];
    const [abX, abY, abZ] = [0, 1, 2].map(axis => edge(a, b, axis)), [acX, acY, acZ] = [0, 1, 2].map(axis => edge(a, c, axis));
    const x = abY * acZ - abZ * acY, y = abZ * acX - abX * acZ, z = abX * acY - abY * acX;
    const scale = fround(65536 / Math.sqrt(y * y + x * x + z * fround(z)));
    const normal = [fround(x * scale), fround(y * scale), fround(fround(z) * scale)];
    for (const vertex of [a, b, c]) {
      counts[vertex]++;
      for (let axis = 0; axis < 3; axis++) sums[vertex * 3 + axis] = toInt32(sums[vertex * 3 + axis] + normal[axis]);
    }
  }
  return sums.map((sum, i) => toInt32(sum * fround(1 / (counts[trunc(i / 3)] || 1))));
}

// Quicksort of triangle numbers by depth.  Written out because the order of equal depths shows in the picture.
function sortByDepth(depth, order, first, last) {
  for (;;) {
    let low = first, high = last;
    const pivot = depth[low + high >> 1];
    while (low < high) {
      while (depth[low] < pivot) low++;
      while (depth[high] > pivot) high--;
      if (low <= high) {
        [depth[low], depth[high]] = [depth[high], depth[low]];
        [order[low], order[high]] = [order[high], order[low]];
        low++; high--;
      }
    }
    if (high > first) sortByDepth(depth, order, first, high);
    if (low >= last) return;
    first = low;
  }
}

export class Mirror {
  // files: frakt.pcx (background), refmap.pcx (what the mirror shows), bp.pcx (title) and ba.pcx (its transparency), as returned by readPcx;
  // model: Uint16Array: vertex count, face count, x y z per vertex, three vertex numbers per face.
  // previous: the picture the scene before (D) left on the screen: it is what the very first frame shows.
  constructor(files, model, previous = null) {
    const [vertexCount, faceCount] = model, points = Int16Array.from(model.subarray(2, 2 + vertexCount * 3));
    this.points = points;
    this.faces = Uint16Array.from(model.subarray(2 + vertexCount * 3, 2 + (vertexCount + faceCount) * 3));
    this.normals = vertexNormals(points, this.faces);
    this.twist = Int32Array.from({length: vertexCount}, (_, i) => {
      const [x, y, z] = points.subarray(i * 3, i * 3 + 3);
      return trunc(1000 - Math.sqrt(fround(x * x + y * y + z * z) || 1));
    });
    this.sine = Float32Array.from({length: 1024}, (_, i) => Math.sin(i * 2 * 0.0009765625 * 3.1415));      // 1024 steps per turn
    this.cosine = Float32Array.from({length: 1024}, (_, i) => Math.cos(i * 2 * 0.0009765625 * 3.1415));
    this.background = rgb565(files['frakt.pcx']);
    this.reflection = rgb565(files['refmap.pcx']);
    this.title = rgb565(files['bp.pcx']);
    this.titleAlpha = files['ba.pcx'].pixels.map(v => v >> 3);
    this.vertices = Array.from({length: vertexCount}, () => ({x: 0, y: 0, z: 0, screenX: 0, screenY: 0, outside: 0, u: 0, v: 0}));
    this.depth = new Int32Array(faceCount); this.order = new Int32Array(faceCount);
    this.picture = new Uint16Array(WIDTH * HEIGHT);
    this.previous = previous;
    this.reset();
  }

  reset() {
    this.position = 0x1c00;
    this.angleX = this.angleY = this.angleZ = 0;
    this.distance = 1300;
    this.twistTime = 2870;                             // left over from the start of the demo
    this.edgeLight = 0;
    this.started = false;
    this.finished = false;
    if (this.previous) this.picture.set(this.previous); else this.picture.fill(0);
  }

  // One logic step (1/70 s).  position = order << 8 | row of the music.
  step(position) {
    this.position = position; this.started = true;
    if (at(position, 0x1d00)) this.distance = 900;     // jumps forward, then drifts back
    if (at(position, 0x1e00)) this.distance = 1100;
    if (at(position, 0x1f00) || at(position, 0x1d00)) this.edgeLight = 1;
    this.edges = this.edgeLight > 0.01;
    if (this.edges) this.edgeLight = fround(this.edgeLight - 0.02);
    if (position >= 0x2000) this.finished = true;
    if (this.distance < 1400) this.distance += 10;
    this.angleX = fround(this.angleX + 0.01);
    this.angleY = fround(this.angleY + 0.015);
    this.angleZ = fround(this.angleZ + 0.02);
    this.twistTime++;
  }

  // Shows the picture drawn before, with the title on it.
  show(screen) {
    screen.set(this.picture);
    if (this.position < 0x1e00 || this.position > 0x2f00) return;
    for (let y = 0; y < TITLE_SIZE; y++)
      for (let x = 0; x < TITLE_SIZE; x++) {
        const from = y * TITLE_SIZE + x, target = y * WIDTH + TITLE_X + x, alpha = this.titleAlpha[from];
        const mix = (a, b) => a + trunc((b - a) * alpha / 32), under = screen[target], over = this.title[from];
        screen[target] = mix(under >> 11, over >> 11) << 11 | mix(under >> 5 & 63, over >> 5 & 63) << 5 | mix(under & 31, over & 31);
      }
  }

  // Draws the picture for the current state.
  draw() {
    this.picture.set(this.background);
    const {vertices, faces, depth, order} = this;
    this.transform();
    for (let f = 0; f < order.length; f++) {
      const a = vertices[faces[f * 3]], b = vertices[faces[f * 3 + 1]], c = vertices[faces[f * 3 + 2]];
      depth[f] = trunc(a.z + b.z + c.z); order[f] = f;
    }
    sortByDepth(depth, order, 0, order.length - 1);
    for (let i = order.length - 1; i >= 0; i--) {      // far to near
      const f = order[i], a = vertices[faces[f * 3]], b = vertices[faces[f * 3 + 1]], c = vertices[faces[f * 3 + 2]];
      if (a.outside & b.outside & c.outside) continue;
      const facing = (a.z * b.y - a.y * b.z) * c.x + (a.x * b.z - a.z * b.x) * c.y + (a.y * b.x - a.x * b.y) * c.z;
      if (facing <= 0) continue;
      if (a.outside | b.outside | c.outside) clipTriangle(a, b, c, (p, q, r) => {
        for (const vertex of [p, q, r]) project(vertex, SCALE_X, SCALE_Y);
        this.drawTriangle(p, q, r);
      });
      else this.drawTriangle(a, b, c);
    }
  }

  drawTriangle(a, b, c) {
    // The drawing mode is set by the logic, so the first picture still has the one of an earlier scene: the object is a flat silhouette.
    if (!this.started) { drawFlatTriangle(this.picture, FIRST_COLOUR, a, b, c); return; }
    drawTexturedTriangle(this.picture, this.reflection, a, b, c);
    if (!this.edges) return;
    const line = (p, q) => drawLine565(this.picture, this.edgeLight, p.screenX, p.screenY, q.screenX, q.screenY);
    line(a, b); line(b, c); line(c, a);
  }

  transform() {
    const {points, normals, twist, vertices, sine, cosine, distance} = this;
    const steps = angle => trunc(angle * 1024 * 0.31831927423205475 * 0.5);
    const baseX = steps(this.angleX), baseY = steps(this.angleY), baseZ = steps(this.angleZ);
    for (let i = 0; i < vertices.length; i++) {
      const vertex = vertices[i], extra = trunc((twist[i] + this.twistTime) / 4);
      const indexX = baseX + extra & 1023, indexY = baseY + extra & 1023, indexZ = baseZ + extra & 1023;
      const sinX = sine[indexX], cosX = cosine[indexX], sinY = sine[indexY], cosY = cosine[indexY], sinZ = sine[indexZ], cosZ = cosine[indexZ];
      // about y, then z, then x; the results that go through memory are rounded to single precision
      const rotate = (x, y, z, out) => {
        const x1 = fround(cosY * x - sinY * z), z1 = cosY * z + sinY * x;
        const y1 = fround(cosZ * y - sinZ * x1);
        out[0] = fround(sinZ * y + cosZ * x1); out[1] = fround(cosX * y1 + sinX * z1); out[2] = cosX * z1 - sinX * y1;
        return out;
      };
      rotate(points[i * 3], points[i * 3 + 1], points[i * 3 + 2], scratch);
      vertex.x = scratch[0]; vertex.y = scratch[1]; vertex.z = fround(scratch[2] + distance);
      rotate(normals[i * 3], normals[i * 3 + 1], normals[i * 3 + 2], scratch);
      vertex.u = fround(scratch[0] * 0.001953125 + 128); vertex.v = fround(scratch[1] * 0.001953125 + 128);
      classify(vertex);
      if (!vertex.outside) project(vertex, SCALE_X, SCALE_Y);
    }
  }
}
const scratch = [0, 0, 0];
