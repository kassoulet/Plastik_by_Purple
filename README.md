# PLASTIK - Purple, The Party 1998 (DOS, 640x400 high colour)

Reverse engineering and web player for **plastik** by Purple (code vipa, rbecue; gfx thorsten, mads; music mystical). The original files (`PLASTIK.EXE`, `PLASTIKW.EXE`, `PLASTIK.DLL`, `SYSTEM.XM`) stay untouched next to the port.

**Status: done.** All eight scenes (A to H, 5257 frames, 0 - 225.3 s) are readable, hand-written JavaScript drawn live in the browser, with pause and seek. Played in one run from start to end, every frame is identical to a bit-exact reference of the original code (0 of 5257 differ). The reference, a mechanical translation of the machine code that used to be the player, is now only a test tool in `re/oracle/`. No video and no captured frames are shipped. Live: https://kassoulet.github.io/Plastik_by_Purple/

## The original
- `PLASTIK.EXE` (DOS): MZ stub + **PMODE/W 1.30** + Watcom C 32-bit flat program, **MIDAS Sound System 0.6.1**, VESA 2.0 linear framebuffer **640x400x16 (RGB565), triple buffered** (`-F`: 640x480). Software 3D engine, x87 floating point, no MMX. Needs a P200.
- `PLASTIKW.EXE`: the Win32 build (DirectDraw, MIDAS 1.1.2 DLL).
- `PLASTIK.DLL` is not a library but a data archive (33 PCX pictures, one 3DS scene, `kola.bit/.idx`): `re/dll.py`.
- `SYSTEM.XM`: the 3.8 minute module. The demo is a fixed-step function of the display tick counter and of the module position (order/row), see `re/NOTES.md`.
- Aspect ratio: 640x400 pixels are shown square (16:10), not stretched to 4:3. The frames are letterboxed 640x300 pictures, and the sphere and logo disc are round only at square pixels (stretching to 4:3 turned them into ovals). The original VGA mode is 70 Hz; whether the authors tuned for a 4:3 CRT is unknown, the picture content says square.

## What is in this repository
| path | content |
|---|---|
| `re/NOTES.md` | running log: formats, memory map, time model, scene table, todo |
| `re/unpack_clean.py`, `unpack_pmodew.py` | run the EXE's own PMODE/W loader under Unicorn, dump RAM at the program entry |
| `re/emucore.py`, `re/harness.py` | DOS/DPMI/VESA emulation, virtual clock, frame capture (`python3 harness.py NFRAMES OUTDIR [step]`, env `K`, `VIDEO`, `RAW`, `PROFILE`, `DUMP`) |
| `re/x86js.py`, `re/mk_init.py`, `re/mk_dinit.py` | static recompiler (objdump -> JS) and the entry-state packers (page list; D's older format) |
| `re/dll.py`, `re/xmtime.py` | archive parser + PCX decoder; XM order/row -> time table |
| `re/oracle/` | the reference: recompiled scenes (`js/*.gen.mjs`), their runtime and entry snapshots; used by the tests only |
| `web/` | site and player: `js/main.js` (page, music clock), `js/worker.js`, `js/port/` (the port: `demo.js` = the whole demo, `scenes.js` = the scenes, one module per effect), `assets/port/` (the demo's data), `assets/system.xm`, `assets/system-times.json`, libopenmpt in `vendor/` |
| `tools/` | tests, see below |
| `WRITEUP-asm.md`, `WRITEUP-effects.md` | write-ups (HTML: `../../tools/mkwriteups.sh . web`) |

Scene times: A 0:00, B 0:41, C 1:22, D 1:52, E 2:23, F 2:44, G 3:04, H 3:34, end 3:45.

Run the player: `cd web && python3 -m http.server 8000`. Pause, seek (slider, arrows, +-5 s), volume and fullscreen work; the module is the master clock and the picture follows it. A jump restarts the logic at the scene start and runs it up to the wanted time, drawing only what later pictures need.

Picture rate: the plain address draws a picture every 3 ticks of the 70 Hz clock (23.3 a second), as in the capture. **`?fps=70`** draws one for every tick, which is what the original does on a PC that is fast enough and whose VESA BIOS waits for the screen at each flip. Any other value gives the default. The speed of the movement is the same; pictures that are late are skipped, the music leads.

Regenerate the golden capture / the emulator video (needs `unicorn`, `numpy`, `Pillow`, `ffmpeg`; no `-I`):
```
python3 re/unpack_clean.py $PL_MEM            # 64 MB RAM image at the entry, ~2 s
cd re && PL_MEM=... VIDEO=~/tmp/claude/plastik.mp4 RAW=~/tmp/claude/raw python3 harness.py 5500 ~/tmp/claude/g 100   # 5.5 min without VIDEO on 2026-12-25; RAW gets crc.json, the input of tools/emu-test.mjs
```

## Checks
Numbers of 2026-12-24 and 25, node 26 and headless snap Firefox on the development machine.

| command | what it does | result |
|---|---|---|
| `node tools/chain-test.mjs` | the port in one run from frame 0 against the reference, whole 640x400 RGB565 screen (the demo is high colour, so palettes are part of the pixels) | 5257 frames, 0 differing, every scene ends at the same frame |
| `node tools/port-test.mjs a` (to `h`, optionally FROM TO) | one scene by itself | a 955, b 957, c 717, d 717, e 478, f 478, g 704, h 251 frames, 0 differing |
| `PLASTIK_TICKS=1 node tools/chain-test.mjs` | the same at one tick per picture (`?fps=70`), the recompile also run at that rate; what a scene leaves for a later one is handed over from the recompile's own run | 15771 pictures, 0 differing, every scene ends at the same picture (about 4.5 minutes) |
| `node tools/loader-test.mjs` | brightness of G's triangles and slopes of its camera path against the loader's results in the original's memory, bit for bit | 2701 of 2716 triangles compared, 0 differing (15 lie on a memory page the snapshot lacks); 96 slopes, 0 differing |
| `node tools/motion-test.mjs` | each scene at 3 and at 1 ticks per picture from the same tick, pictures after equal numbers of steps | A, B, D, E, G equal; C 9 of 717, F 415 of 478, H 249 of 249 differ (see "Frame rate") |
| `node tools/seek-test.mjs` | jumps against the chained run: fresh starts, forward, back, the same frame again, both sides of every scene start | 407 jumps to 111 frames, 0 differing, slowest 113 ms on 2026-12-25 (77 ms the day before; a fresh start, varies from run to run). With `PLASTIK_TICKS=1`: 405 jumps, 0 differing, slowest 275 ms |
| `node tools/fftest.mjs [URL]` | the player in headless Firefox: links, console errors, 16:10, playing in every scene, pause, 28 seeks with the canvas compared with the port in node, end and restart | all passed: 28 seeks with 0 differing pixels, slowest 0.2 s; in 6 s of play in each scene all 140 due frames shown, at most 1 frame behind, clock within 50 ms of the heard music. With `PLASTIK_TICKS=1`: all passed, 28 seeks with 0 differing pixels, slowest 0.6 s; 59.8 to 60.1 pictures a second in every scene at 60.2 screen refreshes, 2.9 to 6.5 ms per picture, at most 3 pictures behind |

Speed of the port in node, mean per frame and scene: 0.6 to 1.9 ms in one chained run, 1.0 to 3.2 ms in another (other jobs were running); the budget is 42.9 ms. Single frames went over it: 2 in the first run, 4 in the second (worst 47 and 78 ms). Older tools: `tools/test-scene.mjs` and `tools/test-d-scene.mjs` compare the reference with captured emulator frames (not run any more: `tools/emu-test.mjs` does it with checksums), `tools/uitest.mjs` needs Chrome (not run with this player).

## The port, scene by scene
Nothing in `web/` imports the reference, its runtime or a memory snapshot.

| scene | module | frames compared | differing | not exact / not checked |
|---|---|---|---|---|
| A, wireframe, names, title | `wireframe.js`, `lines.js` | 955 (0-954), same end | 0 | the FPS overlay (a debug key) is not ported |
| B, swarm of pyramids | `swarm.js`, `discs.js`, `title.js`, `clip.js`, `texture.js`, `depthsort.js` | 957 (0-956), same end | 0 | frame 0 shows the last picture of scene A |
| C, ascent with counters | `ascent.js` | 717 (0-716), same end | 0 | the first line of the window can read one line past the photograph; the port supplies the bytes that lie there in the original's memory (block header + next picture). FPS overlay not ported. Frames 711-712 are black in both |
| D, twisted tunnel | `tunnel.js` | 717 (0-716), same end | 0 | frame 0 is drawn black by rule: the original reads two unset stack values there, which gave black in the emulator run; on a real machine it could show something else |
| E, twisting mirror object | `mirror.js`, `clip.js`, `texture.js`, `lines.js` | 478 (0-477), same end | 0 | frame 0 shows the last picture of scene D. Two start values are left over from scene B: the twist counter (B counts its 2870 logic steps in the same variable) and the flat drawing mode and colour of the first picture (B's last visible triangle). They are constants here, equal to what the recompile of B leaves (`chain-test.mjs`) |
| F, light box | `lightbox.js`, `perspective.js`, `clip.js`, `depthsort.js` | 478 (0-477), same end | 0 | the lit sides are random and **were different at every showing**: scene C seeds the generator with the time of day (`srand(time())`, 0x22b04) and nothing else uses it before F. The port has the seed of the reference run, whose emulated clock said 4 April 1997, 15:00:00 UTC. The two leftover memory words that make frame 0 white are constants read from the snapshot |
| G, greetings | `greetings.js`, `studio3d.js`, `clip.js`, `texture.js`, `lines.js`, `depthsort.js` | 704 (0-703), same end | 0 | the brightness of the triangles and the slopes of the camera path follow the loader's code (normals 0x3fdf0, light 0x408b8, slopes 0x4230b, 0x42487, 0x425a6) since 2026-12-25; before, both were fitted. The reference has no code for the end of the scene and stops with an error at frame 704, which the test takes as the end; the port's end (2110 logic steps) comes from the original's code |
| H, picture of dots | `dots.js` | 251 (0-250), same end | 0 | frame 0 shows the disc buffer that scene B left behind (measured: identical bytes). Frame 250 has no emulator frame, only the recompile |

Between scenes nothing is drawn: the next scene starts in the next frame. The scenes share two picture buffers, and B, E and H show theirs before drawing into it, for one frame; `demo.js` hands these pictures on. `port-test.mjs` runs a scene by itself and takes them from the reference, `chain-test.mjs` takes nothing from it. After G's end H follows at once; H fades to black, the original then leaves for DOS, and the player stops on that black picture when the music ends.

Data: pictures from `PLASTIK.DLL`, copied unchanged to `web/assets/port/` (`python3 -I re/dll.py extract DIR`): the five names, `design.pcx`, `adesign.pcx` and the palette of `flatcol.pcx` (A), `pmap1-3`, `cloud1-2`, `spysat6`, `fl01-03` and `aafont` (C), `text44.pcx` (D), `purprast.pcx` and the palette of `sidstf.pcx` (H), `frakt`, `refmap`, `bp` and `ba` (E), `wd40`, `slkkasse` and `lyskasse` (F), `desing1`, `flatcol`, `mp` and `ma` (B), `greets`, and the files `lugter2.3ds` (the 3D scene), `kola.idx` and `kola.bit` (visibility lists) (G). The models of A, B and E are `model-a.bin`, `model-b.bin` and `model-e.bin`, stored in `PLASTIK.EXE` (`re/unpack_clean.py RAM.bin`, then `re/port_mesh.py RAM.bin OUT_DIR`). Every table is computed. Music position and frame grid are those of the capture (see the table below); `sin`, `cos`, `atan2` and `log` are the JS `Math` functions, as in the recompile.

## Exact vs approximated (kept honest)
| item | state |
|---|---|
| EXE unpack, entry, DLL archive layout, PCX decoding | exact (checked: all 33 PCX decode, entries tile the file with no gap) |
| Golden frames (tests only) | captured from the original code running in Unicorn, 640x400 RGB565 (`RAW=`); not shipped. |
| Time model of the capture | approximated: 70 Hz tick, frames every 3 ticks (23.3 fps), XM position from a theoretical timeline (`xmtime.py`) instead of MIDAS's player. The real demo ran at whatever frame rate the machine gave; the logic is tick-locked, so the *content* at a given tick is the same, the sampling is not. |
| Audio | libopenmpt playing `SYSTEM.XM`, not the MIDAS mixer of the original (interpolation, ramping differ). The time of each row was compared with the system libopenmpt: at most 1 ms apart up to its end at 225.28 s. Never listened to, and not compared with the original's sound. |
| Sync in Firefox | Reading the browser's `AudioContext.outputLatency` can freeze the page for good in Firefox (cause unknown), so since 2026-12-24 the player does not read it there and the picture runs ahead of the sound by the output delay, which is not measured. Headless Firefox, load + Play + seek: 0 of 12 loads froze with the read, 0 of 15 without it (other demos with the same code did freeze). |
| Port | exact against the reference, 5257/5257 frames in one run; what is stored as a constant is in the scene table above. |
| Reference against the emulator | Measured again on 2026-12-25 with fresh runs of the original in Unicorn, start to end, CRC32 of the whole 640x400 picture: at 3 ticks per picture 5256 pictures compared, 0 differing (`node tools/emu-test.mjs CRC.JSON`; D for the first time complete); at 12 ticks per picture 1314 compared, 0 differing. The last picture of H has no emulator picture. **At 1 tick per picture (`?fps=70`) the emulator was not run**, there the reference stands alone. The emulator run is one valid run of the demo, not what a given PC showed. |
| Frame rate | 23.3 pictures per second by default, as in the capture; `?fps=70` one per tick. The original's loop does not wait for the screen itself: it runs the ticks that have passed, draws and flips (VESA 4F07 with BL = 0), so only a BIOS that waits at the flip limits it to one picture per refresh; otherwise it draws the same tick again. All movement goes per tick. Per picture go: F's lit sides (new random numbers for each picture: a flicker of 23 or 70 changes a second) and its drawing order, taken from the depths of the picture before; H's dot sizes, taken from the picture before (up to 8,666 of 192,000 pixels between the two rates); C's counters and flashes, painted over the picture before (126 pixels, 9 pictures); G's visibility lists, which are read on instead of again when a picture is drawn without a step in between, so on a PC that draws more than 70 pictures a second G would lose triangles (from the code, not run). |
| Not checked | any browser but Firefox; full screen; phones; the sound. |

## Scene D
It was black in the first capture: a **Unicorn bug** (FYL2X with a zero operand does not pop the x87 stack) corrupted the log table that builds D's palette. Worked around in `re/harness.py`, details in `re/NOTES.md`.

## Next
Open: the models of A, B and E are cut from the EXE image, and the memory words of F's first frame are not derived. The original's own timing on a real PC is approximated by the harness (see the time model).
