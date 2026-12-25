// Shared by the node tools: the port with its files from web/assets.  PLASTIK_TICKS=3 in the environment runs the port and the recompile at three
// ticks per picture (the first capture) instead of one (the player).
import fs from 'fs';
import {Demo, FILES, timetable} from '../web/js/port/demo.js';
export const TICKS = +(process.env.PLASTIK_TICKS || 1), TIMES = timetable(TICKS);
if (TICKS !== 1 && TICKS !== 3) throw new Error('PLASTIK_TICKS must be 1 or 3');
export const WEB = new URL('../web/', import.meta.url);
export const readSong = () => JSON.parse(fs.readFileSync(new URL('assets/system-times.json', WEB)));
export const makeDemo = () => new Demo(Object.fromEntries(FILES.map(name => [name, new Uint8Array(fs.readFileSync(new URL('assets/port/' + name, WEB)))])), readSong(), TICKS);
