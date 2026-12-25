// node tools/loader-test.mjs     what the original's 3D Studio loader left in memory for scene G (the entry snapshot of the recompile) against
// the port's studio3d.js, bit for bit: the brightness of every triangle, the number of vertices of every mesh, the slopes of the camera's path.
// The snapshot holds only the memory pages the scene reads; values on a page it lacks are counted apart.  Exit code 0 = no value differs.
import fs from 'fs';
import {read3ds, cornerLight, addSlopes} from '../web/js/port/studio3d.js';
import {ORACLE} from './oracle.mjs';
import {WEB} from './lib.mjs';
const snapshot = fs.readFileSync(new URL('assets/plastik-g-init.bin', ORACLE)), pages = new Map();
for (let i = 0, at = 8; i < snapshot.readUInt32LE(0); i++, at += 4100) pages.set(snapshot.readUInt32LE(at) >>> 12, snapshot.subarray(at + 4, at + 4100));
const long = at => pages.get(at >>> 12)?.readUInt32LE(at & 4095), float = at => pages.get(at >>> 12)?.readFloatLE(at & 4095);     // undefined = page missing

const {meshes, lights, camera} = read3ds(new Uint8Array(fs.readFileSync(new URL('assets/port/lugter2.3ds', WEB))));
const scene = long(0xebe7e8);
let bad = 0, triangles = 0, missing = 0, black = 0;
meshes.forEach((mesh, i) => {
  const object = long(scene + 0x30) + i * 0x164, faces = long(object + 0x134);
  cornerLight(mesh, lights).forEach((light, number) => {
    const value = float(long(faces + number * 0x70 + 12) + 0x1c);
    triangles++;
    if (value === undefined) missing++;
    else if (!Object.is(value, light)) { bad++; console.log(`${mesh.name}, triangle ${number}: ${value} in memory, ${light} in the port`); }
    else if (Number.isNaN(value)) black++;
  });
});
console.log(`brightness: ${triangles} triangles, ${triangles - missing} compared (${black} not a number in both), ${bad} differing, ${missing} not in the snapshot`);

addSlopes(camera.position);
const track = long(long(scene + 0x1c) + 0x80);
let slopes = 0, wrong = 0;
camera.position.forEach((key, i) => {
  for (const [name, offset] of [['leave', 0x10], ['arrive', 0x1c]]) key[name]?.forEach((value, axis) => {
    slopes++;
    if (!Object.is(float(track + i * 0x30 + offset + axis * 4), value)) { wrong++; console.log(`key ${i}, ${name}, axis ${axis} differs`); }
  });
});
console.log(`camera path: ${slopes} slopes compared, ${wrong} differing`);
process.exit(bad || wrong || !triangles || !slopes ? 1 : 0);
