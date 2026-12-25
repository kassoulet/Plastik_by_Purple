// Runs the demo.  The player asks for the frame that its clock is at; the worker computes it and sends the 640x400 picture as RGBA.
// Nothing is computed ahead or kept.  A jump may take a moment (see Demo.goTo); a newer request replaces it.
import {Demo, FILES} from './port/demo.js';

const ticksPerFrame = new URLSearchParams(location.search).get('ticks') === '1' ? 1 : 3;

const load = name => fetch(new URL('../assets/' + name, import.meta.url)).then(answer => {
  if (!answer.ok) throw new Error(`${name}: ${answer.status}`);
  return answer.arrayBuffer();
});
const [song, ...contents] = await Promise.all([load('system-times.json').then(bytes => JSON.parse(new TextDecoder().decode(bytes))),
  ...FILES.map(name => load('port/' + name))]);
const demo = new Demo(Object.fromEntries(FILES.map((name, i) => [name, new Uint8Array(contents[i])])), song, ticksPerFrame);

// RGB565 to the canvas format, once per colour
const COLOURS = Uint32Array.from({length: 65536}, (_, colour) => {
  const red = colour >> 11, green = colour >> 5 & 63, blue = colour & 31;
  return (0xff000000 | (blue << 3 | blue >> 2) << 16 | (green << 2 | green >> 4) << 8 | red << 3 | red >> 2) >>> 0;
});

let wanted = null, shown = null, running = false;
const pause = () => new Promise(resolve => setTimeout(resolve, 0));    // lets a newer request in

async function run() {
  running = true;
  while (wanted !== shown) {
    const frame = wanted, start = performance.now();
    let since = start, replaced = false;
    for (const _ of demo.goTo(frame)) {
      if (performance.now() - since < 30) continue;
      await pause();
      since = performance.now();
      // while playing the request moves on by itself: finish the jump then, give it up only for another place
      if (wanted < frame || wanted > frame + 300 / ticksPerFrame) { replaced = true; break; }
    }
    if (replaced) continue;
    const pixels = new Uint32Array(demo.screen.length);
    for (let i = 0; i < pixels.length; i++) pixels[i] = COLOURS[demo.screen[i]];
    shown = frame;
    postMessage({frame, pixels, milliseconds: performance.now() - start}, [pixels.buffer]);
    await pause();
  }
  running = false;
}
onmessage = ({data}) => { wanted = data.frame; if (!running) run(); };
postMessage({ready: true});
