// The bit-exact recompile of one scene as a reference: step() returns the next frame (640x400 RGB565) or null at the end.
import fs from 'fs';
export const ORACLE = new URL('../re/oracle/', import.meta.url);
export const runtime = await import(new URL('js/x86rt.mjs', ORACLE));
const FIRST = {a: 0, b: 955, c: 1912, d: 2629, e: 3346, f: 3824, g: 4302, h: 5006};
export async function makeOracle(id, song) {
  const module = await import(new URL(`js/plastik-${id}-scene.mjs`, ORACLE));
  const scene = new module[id.toUpperCase() + 'Scene'](module.unpackInit(fs.readFileSync(new URL(`assets/plastik-${id}-init.bin`, ORACLE))), song, FIRST[id]);
  return {step() {
    let screen;
    try { screen = scene.step(); } catch (error) {
      // the recompile of scene G has no code for the end of the scene, it stops there with this error
      if (id !== 'g' || !/non-generated function 4990c/.test(error.message)) throw error;
    }
    return screen ? new Uint16Array(screen.buffer, screen.byteOffset, 640 * 400) : null;
  }};
}
