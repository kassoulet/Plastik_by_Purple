// Scene G: a camera flies around words and boxes from a 3D Studio file while the greetings scroll over the picture.
import {WIDTH, HEIGHT} from './screen.js';
import {classify, clipTriangle} from './clip.js';
import {drawPlainTriangle} from './texture.js';
import {drawLine565} from './lines.js';
import {sortByDepth} from './depthsort.js';
import {read3ds, addSlopes, cornerLight, valueAt} from './studio3d.js';

const {fround, trunc} = Math;
const FIRST_TIME = 58, TIME_STEP = fround(0.2);        // in frames of the 3D Studio animation
const LAST_STEP = 2110;
const SCROLL_START = 100, SCROLL_TOP = 180, SCROLL_LINES = 99;
const WIRE_LIGHT = 0.5;
const WIRED = ['Loft01', 'Loft02', 'Loft03'];          // these boxes also show the edges of their triangles
const dim = grey => grey >> 3 << 11 | grey >> 2 << 5 | grey >> 3;                                     // a quarter of the brightness
const ASPECT = fround(2.56000018119812);

export class Greetings {
  // files: greets.pcx as returned by readPcx; lugter2.3ds, kola.idx and kola.bit as bytes
  constructor(files) {
    const {meshes, materials, lights, camera} = read3ds(files['lugter2.3ds']);
    this.meshes = meshes;
    addSlopes(camera.position); addSlopes(camera.roll);
    this.camera = camera;

    for (const mesh of meshes) {
      const [red, green, blue] = materials[mesh.material], light = cornerLight(mesh, lights), shade = (value, bright) => trunc(fround(value * bright * fround(1 / 255)));
      mesh.corners = mesh.points.map(() => ({x: 0, y: 0, z: 0, screenX: 0, screenY: 0, outside: 0, u: 0, v: 0}));
      mesh.triangles = mesh.faces.map((face, number) => {
        const bright = light[number];
        return {corners: face.map(i => mesh.corners[i]), wired: WIRED.includes(mesh.name),
          colour: shade(red, bright) >> 3 << 11 | shade(green, bright) >> 2 << 5 | shade(blue, bright) >> 3};
      });
    }

    // Which triangles are worth drawing was found out beforehand: for every logic step a list of bits, one per triangle in drawing order.
    const {buffer, byteOffset, byteLength} = files['kola.idx'];
    this.visibleStart = new Uint32Array(buffer.slice(byteOffset, byteOffset + byteLength));
    this.visible = files['kola.bit'];

    const greets = files['greets.pcx'];
    this.scrollWidth = greets.width;
    this.scrollText = Uint16Array.from(greets.pixels, c => dim(greets.palette[c * 3]));

    const half = Math.tan(camera.fieldOfView * 0.5 * fround(1 / 180) * 3.14159265359), narrow = fround(1 / half);
    this.scaleX = fround(half * WIDTH * 0.5 * narrow); this.scaleY = fround(0.5 * (half * ASPECT * HEIGHT) / ASPECT * narrow);
    this.lens = [narrow, fround(narrow * ASPECT), 1];
    this.picture = new Uint16Array(WIDTH * HEIGHT);
    this.reset();
  }

  reset() {
    this.time = FIRST_TIME;
    this.steps = 0;
    this.scroll = 0;
    this.openVisible();
    this.finished = false;
    this.picture.fill(0);
  }

  // One logic step (1/70 s).  position = order << 8 | row of the music.
  step(position) {
    if (this.time > SCROLL_START) this.scroll++;
    this.time = fround(this.time + TIME_STEP);
    this.steps++;
    this.openVisible();
    if (this.steps >= LAST_STEP || position >= 0x2a00) this.finished = true;
  }

  // Goes to the visibility list of the current step.  Only a step does this: a second picture without a step in between (it happens once, at the
  // start of the scene at 1 tick per picture) reads on after the list of the first, as in the original.
  openVisible() { this.visibleBit = this.visibleStart[this.steps + 2] * 8; }

  // Shows the picture drawn before and adds the greetings.
  show(screen) {
    screen.set(this.picture);
    for (let y = 0; y < SCROLL_LINES; y++)
      for (let x = 0, from = y * this.scrollWidth + this.scroll, target = (SCROLL_TOP + y) * WIDTH; x < WIDTH; x++, from++, target++)
        screen[target] += this.scrollText[from];
  }

  // Draws the picture for the current state.
  draw() {
    const view = this.viewMatrix(), depths = [], triangles = [];
    this.picture.fill(0);
    for (const mesh of this.meshes) {
      this.project(mesh, view);
      for (const triangle of mesh.triangles) {
        const [a, b, c] = triangle.corners;
        if (a.outside & b.outside & c.outside) continue;
        const facing = (a.z * b.y - a.y * b.z) * c.x + (a.x * b.z - a.z * b.x) * c.y + (a.y * b.x - a.x * b.y) * c.z;
        if (facing >= 0) continue;
        depths.push(-fround(a.z + b.z + c.z)); triangles.push(triangle);
      }
    }
    const order = triangles.map((_, i) => i);
    if (order.length) sortByDepth(depths, order, 0, order.length - 1);                                  // far to near

    const drawIfVisible = (triangle, a, b, c) => {
      const visible = this.visible[this.visibleBit >> 3] >> (this.visibleBit & 7) & 1;
      this.visibleBit++;
      if (visible) this.drawTriangle(triangle, a, b, c);
    };
    for (const number of order) {
      const triangle = triangles[number], [a, b, c] = triangle.corners;
      if (a.outside | b.outside | c.outside) clipTriangle(a, b, c, (...corners) => drawIfVisible(triangle, ...corners.map(corner => {
        const perspective = 1 / corner.z;
        return {screenX: fround(corner.x * this.scaleX * perspective + WIDTH / 2), screenY: fround(HEIGHT / 2 - corner.y * this.scaleY * perspective)};
      })));
      else drawIfVisible(triangle, a, b, c);
    }
  }

  drawTriangle({colour, wired}, a, b, c) {
    drawPlainTriangle(this.picture, colour, a, b, c);
    if (!wired) return;
    const line = (p, q) => drawLine565(this.picture, WIRE_LIGHT, p.screenX, p.screenY, q.screenX, q.screenY);
    line(a, b); line(b, c); line(a, c);
  }

  // The camera's matrix: three rows of four, single precision.
  viewMatrix() {
    const {camera, time} = this, position = valueAt(camera.position, time), [roll] = valueAt(camera.roll, time);
    const [dx, dy, dz] = camera.target.map((value, i) => fround(value - position[i])), length = fround(Math.sqrt(dy * dy + dx * dx + dz * dz));
    const lean = -roll * 3.1415 * (1 / 180), heading = -Math.atan2(dx, dz), rise = dy / length;
    const pitch = Math.atan2(rise, Math.sqrt(1 - rise * rise));
    const sinHeading = fround(Math.sin(heading)), cosHeading = fround(Math.cos(heading)), sinPitch = fround(Math.sin(pitch)), cosPitch = fround(Math.cos(pitch));
    const sinLean = fround(Math.sin(lean)), cosLean = fround(Math.cos(lean));
    const both = sinHeading * sinPitch, bothSingle = fround(both), other = -cosHeading * sinPitch;
    const rows = [
      [both * sinLean + cosHeading * cosLean, cosPitch * sinLean, sinHeading * cosLean - cosHeading * sinPitch * sinLean],
      [bothSingle * cosLean - cosHeading * sinLean, cosPitch * cosLean, other * cosLean - sinHeading * sinLean],
      [-sinHeading * cosPitch, sinPitch, cosHeading * cosPitch],
    ].map(row => row.map(fround));
    return rows.map(([mx, my, mz]) => [mx, my, mz, fround(my * -position[1] + mx * -position[0] + mz * -position[2])]);
  }

  project(mesh, view) {
    const [ox, oy, oz] = mesh.origin;
    const rows = view.map(([mx, my, mz, offset], i) =>
      [mx, my, mz, fround(my * oy + mx * ox + mz * oz + offset)].map(value => fround(value * this.lens[i])));
    mesh.points.forEach(([px, py, pz], i) => {
      const corner = mesh.corners[i], [x, y, z] = rows.map(([mx, my, mz, offset]) => mx * px + my * py + mz * pz + offset);
      corner.x = x; corner.y = y; corner.z = z;
      classify(corner);
      if (!corner.outside) {
        const perspective = 1 / z;
        corner.screenX = fround(x * perspective * this.scaleX + WIDTH / 2);
        corner.screenY = fround(y * perspective * -this.scaleY + HEIGHT / 2);
      }
      corner.x = fround(x); corner.y = fround(y); corner.z = fround(z);
    });
  }
}
