// Player: libopenmpt (chiptune3) plays SYSTEM.XM and is the clock; the worker computes the picture for the time the clock shows.
import {timetable} from './port/demo.js';

// ?fps=70 shows a picture for every tick of the original's 70 Hz clock; anything else is the default, a picture every 3 ticks (23.3 per second).
const smooth = new URLSearchParams(location.search).get('fps') === '70', {frameAt, duration: DURATION} = timetable(smooth ? 1 : 3);

const $ = id => document.getElementById(id), slider = $('seek');
let player = null, audio = null, music = null, started = false, playing = false, dragging = false;
let base = 0, since = 0, volume = 1, muted = false, reported = null;       // time = base + seconds since then; reported = last word of the music player
const clock = () => performance.now() / 1000;
const time = () => Math.min(DURATION, playing ? base + clock() - since : base);
// between the module player and the ear; reading outputLatency can freeze the page for good in Firefox, so it is not read there; the picture is then early by that (unmeasured) delay
const FIREFOX = /firefox/i.test(navigator.userAgent);
const latency = () => (!FIREFOX && audio?.outputLatency || 0) + (audio?.baseLatency || 0);
const setTime = seconds => { base = seconds; since = clock(); };
const text = seconds => Math.floor(seconds / 60) + ':' + String(Math.floor(seconds % 60)).padStart(2, '0');

// picture
const context = $('cv').getContext('2d'), image = context.createImageData(640, 400), pixels = new Uint32Array(image.data.buffer);
const worker = new Worker(new URL('./worker.js' + (smooth ? '?ticks=1' : ''), import.meta.url), {type: 'module'});
let asked = null, shown = null, computed = 0, milliseconds = 0;
const workerReady = new Promise((resolve, reject) => {
  worker.onerror = error => { reject(error); console.error('demo worker', error.message); };
  worker.onmessage = ({data}) => {
    if (data.ready) { resolve(); return; }
    pixels.set(data.pixels);
    context.putImageData(image, 0, 0);
    shown = data.frame; computed++; milliseconds += data.milliseconds;
  };
});
let ready = false;
function show(seconds) {
  const frame = frameAt(seconds);
  if (!ready || frame === asked) return;
  asked = frame;
  worker.postMessage({frame});
}

// music
async function openPlayer() {
  const {ChiptuneJsPlayer} = await import('../vendor/chiptune3.js');
  audio = new AudioContext();
  player = new ChiptuneJsPlayer({context: audio, repeatCount: 0, interpolationFilter: 8});
  player.gain.connect(audio.destination);
  await new Promise(resolve => player.onInitialized(resolve));
  player.onProgress(({pos, order, row}) => {
    reported = {pos, order, row};
    if (!playing || clock() - since < 0.2) return;     // reports sent before a jump are still under way
    const heard = pos - latency();
    if (Math.abs(heard - time()) > 0.05) setTime(Math.max(0, heard));
  });
  player.onEnded(() => { if (!playing || time() < DURATION - 1) return; playing = false; base = DURATION; labels(); });
}
async function start() {
  if (started) return;
  started = true;
  $('go').hidden = true;
  await openPlayer();
  player.setVol(muted ? 0 : volume);
  player.play(music);
  play(base);
}
function play(seconds) {
  setTime(seconds ?? time());
  playing = true;
  if (seconds !== undefined) player.setPos(seconds);
  player.unpause();
  audio.resume();
  labels();
}
function pause() { base = time(); playing = false; player.pause(); labels(); }
function seek(seconds) {
  setTime(Math.max(0, Math.min(DURATION - 0.1, seconds)));
  player?.setPos(base);
}
function toggle() {
  if (!started) start();
  else if (playing) pause();
  else if (base >= DURATION - 0.1) { player.play(music); play(0); }
  else play();
}

// controls
function labels() { $('pp').textContent = playing ? 'Pause' : 'Play'; $('mute').textContent = muted || !volume ? 'Muted' : 'Vol'; }
function setVolume(value) { volume = Math.max(0, Math.min(1, value)); player?.setVol(muted ? 0 : volume); labels(); }
slider.max = Math.floor(DURATION * 10);
$('pp').onclick = () => { if (ready) toggle(); };
$('gob').onclick = start;
$('b5').onclick = () => seek(time() - 5);
$('f5').onclick = () => seek(time() + 5);
$('fs').onclick = () => document.fullscreenElement ? document.exitFullscreen() : $('stage').requestFullscreen();
$('mute').onclick = () => { muted = !muted; setVolume(volume); };
$('vol').oninput = event => setVolume(event.target.value / 100);
slider.oninput = () => seek(slider.value / 10);
slider.onpointerdown = () => { dragging = true; };
addEventListener('pointerup', () => { dragging = false; });
addEventListener('keydown', event => {
  if (event.target.tagName === 'INPUT' && event.target.type !== 'range') return;
  const action = {' ': () => $('pp').click(), p: () => $('pp').click(), ArrowLeft: () => seek(time() - (event.shiftKey ? 10 : 5)),
    ArrowRight: () => seek(time() + (event.shiftKey ? 10 : 5)), Home: () => seek(0), End: () => seek(DURATION - 1),
    f: () => $('fs').click(), m: () => $('mute').click()}[event.key.length === 1 ? event.key.toLowerCase() : event.key];
  if (action) { event.preventDefault(); action(); }
});

(function loop() {
  const now = time();
  show(now);
  if (!dragging) slider.value = Math.round(now * 10);
  $('tm').textContent = text(now) + ' / ' + text(DURATION);
  requestAnimationFrame(loop);
})();

// for the tests
window.pl = {seek, toggle, cur: time, frameAt, get playing() { return playing; }, get ready() { return ready; }, get shown() { return shown; },
  get music() { return reported; }, get latency() { return latency(); }, get stats() { return {computed, milliseconds}; }};

// Play is offered once everything is loaded, so that nothing loads while the demo runs.
try {
  const answer = await fetch('assets/system.xm');
  if (!answer.ok) throw new Error('system.xm: ' + answer.status);
  [music] = await Promise.all([answer.arrayBuffer(), workerReady]);
  ready = true;
  $('gomsg').hidden = true; $('gob').hidden = false; $('gob').focus();
} catch (error) {
  $('gomsg').textContent = 'Could not load the demo.';
  console.error(error);
}
