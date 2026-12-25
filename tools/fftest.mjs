// node tools/fftest.mjs [URL]     the player in headless Firefox over WebDriver BiDi.  Without URL it serves web/ on port 8342.
// Checks: pages and links, no recompiled code in web/ (skipped with CUTOVER=0), no console errors, 16:10 picture, play (clock, music position,
// dropped frames), pause, end of the demo, and seeks forward and back with the canvas compared with the frames of the port run here in node.
// PLASTIK_TICKS=1 tests the player at ?fps=70 (a picture for every tick) instead of the plain address.
// SHOT=file.png saves a picture of the page.  It starts its own Firefox with its own profile and stops only that one.  snap Firefox can only use a profile below ~/snap/firefox/common.
import {spawn} from 'child_process'; import fs from 'fs'; import os from 'os'; import path from 'path'; import http from 'http';
import {SCENES} from '../web/js/port/scenes.js';
import {makeDemo, TICKS, TIMES} from './lib.mjs';
const {frameAt, frameCount: FRAME_COUNT, duration: DURATION} = TIMES, RATE = 70 / TICKS;
const WEB = new URL('../web/', import.meta.url).pathname, BIDI_PORT = 9342, WEB_PORT = 8342, sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
let url = process.argv[2], server = null;
if (!url) {
  const types = {'.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webp': 'image/webp', '.wasm': 'application/wasm'};
  server = http.createServer((request, answer) => {
    let file = path.join(WEB, decodeURIComponent(request.url.split('?')[0])); if (file.endsWith('/')) file += 'index.html';
    if (!file.startsWith(WEB) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { answer.writeHead(404); answer.end(); return; }
    answer.writeHead(200, {'content-type': types[path.extname(file)] || 'application/octet-stream'}); fs.createReadStream(file).pipe(answer);
  });
  await new Promise((resolve, reject) => { server.on('error', reject); server.listen(WEB_PORT, '127.0.0.1', resolve); });
  url = `http://127.0.0.1:${WEB_PORT}/`;
}
const profile = path.join(os.homedir(), 'snap/firefox/common/plastikx-test');
fs.rmSync(profile, {recursive: true, force: true}); fs.mkdirSync(profile, {recursive: true});
fs.writeFileSync(path.join(profile, 'user.js'), ['media.autoplay.default", 0', 'media.volume_scale", "0.0"', 'media.autoplay.blocking_policy", 0', 'browser.shell.checkDefaultBrowser", false', 'browser.cache.disk.enable", false']
  .map(line => `user_pref("${line});\n`).join(''));
const firefox = spawn('firefox', ['--headless', '--no-remote', '--profile', profile, `--remote-debugging-port=${BIDI_PORT}`, '--width=1200', '--height=1000'], {stdio: 'ignore', detached: true});
let fails = 0; const check = (ok, message) => { console.log((ok ? 'ok   ' : 'FAIL ') + message); if (!ok) fails++; };
async function stop(code) {
  try { process.kill(-firefox.pid, 'SIGTERM'); } catch {}                 // the group of the Firefox started above
  await sleep(1500);
  try { process.kill(-firefox.pid, 'SIGKILL'); } catch {}
  fs.rmSync(profile, {recursive: true, force: true, maxRetries: 5}); server?.close(); process.exit(code);
}
let socket;
for (let i = 0; i < 100 && !socket; i++) {
  await sleep(300);
  try { const s = new WebSocket(`ws://127.0.0.1:${BIDI_PORT}/session`); await new Promise((ok, no) => { s.onopen = ok; s.onerror = no; }); socket = s; } catch {}
}
if (!socket) { console.log('could not connect to Firefox'); await stop(1); }
let number = 0; const waiting = new Map(), logs = [];
socket.onmessage = ({data}) => { const m = JSON.parse(data); if (waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); } else if (m.method === 'log.entryAdded') logs.push(m.params.level + ': ' + m.params.text); };
const send = (method, params = {}) => new Promise(resolve => { waiting.set(++number, resolve); socket.send(JSON.stringify({id: number, method, params})); });
try {
  await send('session.new', {capabilities: {}}); await send('session.subscribe', {events: ['log.entryAdded']});
  const context = (await send('browsingContext.getTree')).result.contexts[0].context;
  const run = async code => {            // the value of an expression, by way of JSON
    const m = await send('script.evaluate', {expression: `(async()=>JSON.stringify(await (${code})))()`, target: {context}, awaitPromise: true});
    if (m.type === 'error' || m.result.type === 'exception') throw new Error(code + ': ' + (m.message || m.result.exceptionDetails.text));
    return m.result.result.value === undefined ? undefined : JSON.parse(m.result.result.value);
  };
  const open = address => send('browsingContext.navigate', {context, url: address, wait: 'complete'});
  const until = async (code, seconds) => { for (const end = Date.now() + seconds * 1000; Date.now() < end; await sleep(100)) if (await run(code)) return true; return false; };

  // pages
  for (const page of ['about.html', 'porting.html', 'writeups/WRITEUP-effects.html', 'writeups/WRITEUP-asm.html']) {
    if (!fs.existsSync(WEB + page)) { check(false, page + ' missing'); continue; }
    await open(new URL(page, url).href);
    const found = await run(`(async()=>{const im=[...document.images];await Promise.all(im.map(i=>{i.loading='eager';return i.decode().catch(()=>0)}));
      return {title:document.title,broken:im.filter(i=>!i.naturalWidth).map(i=>i.src),links:[...document.querySelectorAll('a[href]')].map(a=>a.href).filter(h=>h.startsWith(location.origin))}})()`);
    const bad = []; for (const link of new Set(found.links.map(l => l.split('#')[0]))) if ((await fetch(link)).status !== 200) bad.push(link);
    check(!bad.length && !found.broken.length && found.title, `${page}: "${found.title}", ${found.links.length} local links, broken: ${[...bad, ...found.broken].join(' ') || 'none'}`);
  }
  if (process.env.CUTOVER !== '0') {
    const walk = dir => fs.readdirSync(dir, {withFileTypes: true}).flatMap(e => e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]);
    const old = walk(WEB).filter(file => /gen\.mjs|x86rt|-init\.bin/.test(file) || /\.(m?js|html|json)$/.test(file) && /gen\.mjs|x86rt/.test(fs.readFileSync(file, 'utf8')));
    check(!old.length, `recompiled code in web/: ${old.join(' ') || 'none'}`);
  }

  // player: values of ?fps= that are not known give the default
  if (TICKS === 3) for (const wrong of ['?fps=60', '?ticks=1']) {
    await open(url + wrong); await until('window.pl&&window.pl.ready', 60); const got = await run('pl.frameAt(100)');
    check(got === frameAt(100), `${wrong}: frame at 100 s = ${got}, as at the plain address`);
  }
  await open(TICKS === 1 ? url + '?fps=70' : url);
  check(await run('pl.frameAt(100)') === frameAt(100), `picture rate ${RATE.toFixed(1)} per second`);
  const t0 = Date.now(); check(await until('window.pl&&window.pl.ready', 60), `player ready (${((Date.now() - t0) / 1000).toFixed(1)} s after the page load)`);
  const box = await run('(r=>[r.width,r.height])(document.getElementById("cv").getBoundingClientRect())');
  check(Math.abs(box[0] / box[1] - 1.6) < 0.01, `picture ${box.map(v => v.toFixed(1)).join(' x ')}, ratio ${(box[0] / box[1]).toFixed(3)} (16:10 wanted)`);
  await run('document.getElementById("gob").click()');
  check(await until('pl.playing&&pl.cur()>1.5&&pl.music&&pl.music.pos>1.5', 20), 'play: clock and music position run');
  await run('void(pl.log=[],(function f(){const m=pl.music;pl.log.push([pl.cur(),pl.shown,m.pos-pl.latency,performance.now(),pl.latency]);if(pl.log.length<1e5)requestAnimationFrame(f)})())');
  for (const [id, seconds] of [['a', 5], ['b', 45], ['c', 95], ['d', 120], ['e', 148], ['f', 170], ['g', 195], ['h', 216]]) {
    await run(`pl.seek(${seconds})`); await sleep(1000);
    const from = await run('(pl.log.length=0,{...pl.stats,t:pl.cur()})'); await sleep(6000);
    const to = await run('({...pl.stats,t:pl.cur()})'), log = await run('pl.log.slice()');
    const due = new Set(log.map(l => frameAt(l[0]))).size, seen = new Set(log.map(l => l[1])).size, lag = Math.max(...log.map(l => frameAt(l[0]) - l[1])), drift = Math.max(...log.map(l => Math.abs(l[0] - l[2])));
    // at 70 pictures a second a 60 Hz screen cannot show all: what counts then is one picture for every refresh that needs a new one
    const refreshes = log.length / (log.at(-1)[3] - log[0][3]) * 1000, possible = TICKS === 1 ? Math.min(RATE, refreshes) : RATE;
    let gap = 0; for (let i = 1; i < log.length; i++) gap = Math.max(gap, log[i][3] - log[i - 1][3]);
    const length = Math.round((to.t - from.t) * RATE), missed = Math.round((to.t - from.t) * possible) - (to.computed - from.computed);
    check(length > 100 && missed <= length * 0.05 && drift < 0.08, `play scene ${id} from ${seconds} s: ${(to.t - from.t).toFixed(1)} s, ${length} frames due, ${to.computed - from.computed} shown = ${((to.computed - from.computed) / (to.t - from.t)).toFixed(1)} a second at ${refreshes.toFixed(1)} screen refreshes, `
      + `at most ${lag} behind, ${((to.milliseconds - from.milliseconds) / (to.computed - from.computed)).toFixed(1)} ms/frame in the worker, clock vs heard music at most ${(drift * 1000).toFixed(0)} ms (audio latency ${(log.at(-1)[4] * 1000).toFixed(0)} ms), longest gap between screen refreshes ${gap.toFixed(0)} ms (${due}/${seen} sampled)`);
  }
  await run('document.getElementById("pp").click()'); await sleep(500);
  const still = 'pl.playing?null:[pl.cur(),pl.shown,pl.music.pos]', p1 = await run(still); await sleep(2000); const p2 = await run(still);
  check(p1 && String(p1) === String(p2), `pause: time, frame and music position ${p1} -> ${p2}`);

  if (process.env.SHOT) {
    const shot = await send('browsingContext.captureScreenshot', {context, origin: 'document'});
    fs.writeFileSync(process.env.SHOT, Buffer.from(shot.result.data, 'base64'));
  }

  // seeks while paused; canvas against the port in node
  const demo = makeDemo(), at = Object.keys(SCENES).flatMap(id => [(TIMES.first(id) + 0.5) / RATE, (TIMES.first(id) + 1.5) / RATE]);
  let slowest = 0;
  for (const seconds of [30, 200, 60, 100, 112, 90, 125, 150, 170, 5, 218, 224.9, ...at]) {
    const frame = frameAt(seconds), start = Date.now(); await run(`pl.seek(${seconds})`);
    const arrived = await until(`pl.shown===${frame}`, 20), took = Date.now() - start; slowest = Math.max(slowest, took);
    const base64 = await run('(()=>{const d=document.getElementById("cv").getContext("2d").getImageData(0,0,640,400).data;let s="";for(let i=0;i<d.length;i+=8192)s+=String.fromCharCode(...d.subarray(i,i+8192));return btoa(s)})()');
    const got = Buffer.from(base64, 'base64'), want = demo.frame(frame); let different = 0;
    for (let i = 0; i < want.length; i++) {
      const c = want[i], r = c >> 11, g = c >> 5 & 63, b = c & 31;
      if (got[i * 4] !== (r << 3 | r >> 2) || got[i * 4 + 1] !== (g << 2 | g >> 4) || got[i * 4 + 2] !== (b << 3 | b >> 2) || got[i * 4 + 3] !== 255) different++;
    }
    check(arrived && !different, `seek ${seconds.toFixed(2)} s: frame ${frame}, ${different} pixels differ from the port in node, ${took} ms`);
  }
  console.log(`     slowest seek ${slowest} ms (polled every 100 ms)`);
  await run('document.getElementById("pp").click()');
  await run('pl.seek(30)'); await sleep(2500); const after = await run('[pl.cur(),pl.shown,pl.playing]');
  check(after[2] && after[0] > 31.5 && after[0] < 34 && frameAt(after[0]) - after[1] <= 9 / TICKS, `play again after a seek: time and frame ${after}`);
  await run(`pl.seek(${DURATION - 3})`); await sleep(6000); const end = await run('[pl.cur(),pl.shown,pl.playing]');
  check(!end[2] && end[1] === FRAME_COUNT - 1, `end: stopped, last frame shown (${end})`);
  await run('document.getElementById("pp").click()'); await sleep(2500); const again = await run('[pl.cur(),pl.shown,pl.playing]');
  check(again[2] && again[0] > 1 && again[0] < 4, `play after the end starts again: ${again}`);
  const errors = logs.filter(l => l.startsWith('error')); check(!errors.length, `console errors: ${errors.length} ${errors.slice(0, 5).join(' | ')}`);
} catch (error) { check(false, String(error)); console.log(logs.slice(0, 10).join('\n')); }
console.log(fails ? `${fails} check(s) failed` : 'all checks passed');
await stop(fails ? 1 : 0);
