# PLASTIK - the assembly worth reading

Addresses are linear addresses of the unpacked flat image (`re/unpack_clean.py`), listing from `objdump -M intel`. File names without a path are modules of the port in `web/js/port/`.

## 1. A game-style fixed timestep, driven by the display refresh
Every scene is the same skeleton (scene A, `0x28900`..`0x28c98`):

```asm
28900: cmp  dword [0xec0030], 1      ; ticks accumulated by the timer callback
28907: jbe  render                   ; nothing (or only the leftover 1) -> just draw
2890d: call 0x3d220                  ; music position = order<<8 | row  (MIDAS play status)
...                                  ; one logic step (state += f(tick), scene switches on position)
28c48: mov  eax, [0xec0030]
28c4d: dec  dword [0xec0030]         ; consume one tick
28c8b: cmp  dword [0xec0030], 1
28c92: ja   0x2890d                  ; catch up: as many steps as ticks passed
```
The counter is bumped by a three-instruction callback at `0x3d190` (`inc dword [0xec0030]`) that MIDAS calls once per vertical retrace (`0x32f70` programs it after *measuring* the refresh with the `0x3da` retrace bit: `in al,dx / test al,8` loops at `0x32fe9`, then PIT channel 0 mode 0 `out 0x43,0x30`). Consequence for the port: the picture is a pure function of the number of logic steps and of the XM position, never of wall time; a slow PC drops frames but not speed. Our harness exploits exactly this (add K ticks per flip).

## 2. Three colour channels in one double
The 3D shading/filter code at `0x2accc` (called from `0x1d977`, about 3 KB unrolled four pixels at a time) builds RGB565 like this:

```asm
fld   dword [eax*4+0xc5b740]        ; weight A of this sample
...
mov   ch, [edx+0xb35680]            ; u >> 2 (table of 256 bytes)
mov   cl, [ebx+0xcee080]            ; v index
fmul  qword [ecx*8+0xc30f00]        ; 64K-entry table of doubles
...  (4 products, faddp)
fstp  qword [0x112dd0]              ; store the double ...
mov   dl, [0x112dd0]  ; shr edx,3   ; ... and read its BYTES 0, 2, 4 back:
mov   cl, [0x112dd2]  ; shr ecx,2 ; shl ecx,5  ; or ecx,edx
mov   dl, [0x112dd4]  ; shr edx,3 ; shl edx,11 ; or edx,ecx   -> RGB565
mov   [edi], edx  ; mov [edi+0x500], edx                      ; write the pixel pair, and the line below
```
Reading the channels out of the bytes of a double lets *one* `fmul`/`faddp` scale and add three colour channels at once. The table entries are doubles between 2 and 4 with the channels packed in the mantissa. The four weights of a sample add up to 256, so the sum is 512 * (1 + mean): the exponent is always the same, and the averaged channels always land in bytes 0, 2 and 4. The result is written twice across and twice down (`[edi+0x500]` is the next line). The port (`tunnel.js`) mixes the channels separately and gets the same pixels.

## 3. Getting at the code at all: PMODE/W in an emulator
The MZ file is a small LZ-style stub that unpacks PMODE/W, which reads its own `PMW1` overlay with DOS int 21h, decompresses and relocates the objects, enters protected mode and jumps to Watcom's `_cstart` (`0x5386c`, `jmp short` over the "WATCOM C/C++32 Run-Time system" banner). Running the stub's own code under Unicorn with a 20-line DOS stub (file I/O on the EXE itself) unpacks the program in 1.5 s, no unpacker to write. Pitfall met: DPMI `0300` calls to VBE 4F00 must keep the mode list within the first 256 bytes of the info block, because the program allocates a 512-byte DOS block per call and the next block overlaps the tail.

## 4. Triple buffering with the linear framebuffer
Frames are flipped with VBE function 4F07 (set display start) using y = 0 / 400 / 800 of a 1200-line virtual screen in the LFB; each call is one finished frame, which is what the harness hooks to grab frames and to advance its clock.

## A transcendental trap in the emulator, not in the demo
The palette of the stained-glass tunnel is built by multiplying in the log domain: `exp[log[4*v] + log[210]]`, with a byte log table made by `chop(46.1662*ln x)`. The builder (0x1d76c) runs `fld c; fild x; fldln2; fxch; fyl2x; fmul st,st(1); frndint; fistp` for x = 0..511. For x = 0 the real FPU gives -infinity (masked divide-by-zero), pops once, and `fistp` stores the "integer indefinite" whose low byte is 0. Unicorn 2.1.4 forgot the pop for that case, the stack grew by one `ln 2` and the whole table became `ln x * ln 2`: black palette, black scene. The cure in the harness is to feed x = 1 (same byte, 0). Watcom emits `frndint` with the control word forced to chop (0x1f7f) before every float-to-int, so the stored values are truncations; the JS port reproduces them with `Math.trunc`.

## 5. 150 discs for the price of their outlines
The light beams of scene F (`0x21640`, discs `0x21378`) are 150 filled discs each, added on top of one another. Filling them would touch most of the screen many times. Instead, each line of a disc writes only two numbers into a 16-bit map: `+light` where it starts and `-light` where it ends. One running sum over the whole picture (`0x2256d`) turns that into the finished light map. A disc costs its height, not its area.

## 6. Texture coordinates that share a register
The perspective mapper (`0x20918`, inner loop `0x3d35c`) divides once every 16 pixels and steps u and v in between as one packed 32-bit sum. The carry of u therefore leaks into v. The error is far below a texel, but it decides pixels, so `perspective.js` keeps it. The 16-bit textures of scene E are stored in 8-pixel wide strips (`u>>3 << 11 | v << 3 | u & 7`), which keeps neighbouring texels in the same cache line when the triangle is turned.

## 7. Visibility computed in advance
Scene G draws its triangles far to near without a depth buffer. `kola.bit` holds the answer to "will anything of this triangle be seen?": one bit per triangle, in drawing order, for each logic step, with `kola.idx` pointing at each step's list. The drawing loop (`0x4a1f0`) takes the next bit and skips the triangle if it is 0. The camera path is fixed, so this can be worked out once, on the authors' machine.

## 8. Bugs that belong to the picture
- The loader of scene G normalises face normals with `x*x + y*y + z + z` where `z*z` was meant. For some faces the sum is negative, the root is not a number, and the face is black.
- The line drawer `0x52c54` exchanges red and blue in every pixel it touches.
- Scene B looks for the face that should not be drawn by comparing a face number with a vertex number, and drops a different one.
- Rays nearly parallel to the tunnel's axis overflow the 32-bit store; the processor writes -2^31, and 17 frames show it.

## The reference: a static recompiler
The port was checked against the original code itself, translated by `re/x86js.py` from an `objdump` listing: one JavaScript function per x86 function, one `case` per instruction, flat memory and an array for the x87 stack. The control word is 0x127f (double precision), so JavaScript numbers agree with the processor. It is a test tool (`re/oracle/`), not part of the player. What it taught:
- `push [esp+x]` reads its operand before esp moves; a memory operand without a size takes it from the register.
- A pruned snapshot is only as good as its page trace: helpers that read memory on their own must mark the pages they read.
- "Empty" x87 registers keep old values, and F pops four values from an already empty stack in every frame (`0x3d56c`). An empty stack must stay empty.
- V8 does not optimise functions above about 60 KB of bytecode; splitting them took scene B from 600 to 27 ms per frame. The readable port needs about 2.
- G calls its renderer through function pointers that are filled in at run time, so the call graph alone does not find it; the emulator logs the targets.
