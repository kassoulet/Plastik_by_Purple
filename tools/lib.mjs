// Shared by the node tools: the port with its files from web/assets.
import fs from 'fs';
import {Demo, FILES} from '../web/js/port/demo.js';
export const WEB = new URL('../web/', import.meta.url);
export const readSong = () => JSON.parse(fs.readFileSync(new URL('assets/system-times.json', WEB)));
export const makeDemo = () => new Demo(Object.fromEntries(FILES.map(name => [name, new Uint8Array(fs.readFileSync(new URL('assets/port/' + name, WEB)))])), readSong());
