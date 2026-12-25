// The bit-exact recompile of one scene as a reference: step() returns the next frame (640x400 RGB565) or null at the end.
import fs from 'fs';
export const ORACLE = new URL('../re/oracle/', import.meta.url);
export const runtime = await import(new URL('js/x86rt.mjs', ORACLE));
import {TIMES} from './lib.mjs';

// The entry state of each scene was taken from the run at 3 ticks per picture.  What a scene leaves for a later one depends on the rate, so a
// chained run can hand it over: carry = an object that all scenes of the run share.  [from, to, name, address, bytes, address is a pointer]
const PICTURE = 640 * 300;
const HANDED_OVER = [['a', 'b', 'last picture', 0xebea78, PICTURE * 2, true], ['d', 'e', 'last picture', 0xebea78, PICTURE * 2, true],
  ['b', 'h', 'disc buffer', 0xebea3c, PICTURE, true], ['b', 'e', 'step counter', 0xebe99c, 4, false], ['b', 'e', 'triangle colour', 0xebe980, 4, false]];
export async function makeOracle(id, song, carry = null) {
  const module = await import(new URL(`js/plastik-${id}-scene.mjs`, ORACLE));
  const scene = new module[id.toUpperCase() + 'Scene'](module.unpackInit(fs.readFileSync(new URL(`assets/plastik-${id}-init.bin`, ORACLE))), song, TIMES.first(id));
  const at = ([, , , address, , pointer]) => pointer ? runtime.rd32(address) : address;
  const report = [];
  if (carry) for (const item of HANDED_OVER) {
    if (item[1] !== id) continue;
    const bytes = carry[item[0] + item[2]];
    if (!bytes) { report.push(`${item[2]} of ${item[0]} from the snapshot: compare scene ${item[0]} too${TIMES.ticksPerFrame === 3 ? '' : ', or this scene cannot agree at this rate'}`); continue; }
    let different = 0; const address = at(item);
    bytes.forEach((value, i) => { if (runtime.m8[address + i] !== value) different++; });
    runtime.m8.set(bytes, address);
    report.push(`${item[2]} of ${item[0]}: ${different} of ${bytes.length} bytes differ from the snapshot${bytes.length === 4 ? ` (value ${new DataView(bytes.buffer).getUint32(0, true)})` : ''}`);
  }
  const leave = () => { if (carry) for (const item of HANDED_OVER) if (item[0] === id) carry[item[0] + item[2]] = runtime.m8.slice(at(item), at(item) + item[4]); };
  return {report, step() {
    let screen;
    try { screen = scene.step(); } catch (error) {
      // the recompile of scene G has no code for the end of the scene, it stops there with this error
      if (id !== 'g' || !/non-generated function 4990c/.test(error.message)) throw error;
    }
    if (!screen) leave();
    return screen ? new Uint16Array(screen.buffer, screen.byteOffset, 640 * 400) : null;
  }};
}
