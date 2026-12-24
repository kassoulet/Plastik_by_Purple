#!/usr/bin/env python3
"""port_mesh.py RAM.bin OUT_DIR - the 3D models of the readable port, which are stored in PLASTIK.EXE's data segment (RAM.bin = output of unpack_clean.py).
model-a.bin: scene A, 5760 vertices (x, z, y as int16); its face list is just 0, 1, 2, ... and is not needed.
model-b.bin: scene B, 130 places on a sphere (x, y, z as int16).
model-e.bin: scene E, uint16 vertex count, uint16 face count, vertices (x, y, z as int16), faces (3 vertex numbers as int16)."""
import struct,sys
m=open(sys.argv[1],'rb').read(); out=sys.argv[2]+'/'
assert struct.unpack_from('<2I',m,0x1031c8)==(5760,1920) and struct.unpack_from('<5760h',m,0x10b8d0)==tuple(range(5760))
open(out+'model-a.bin','wb').write(m[0x1031d0:0x1031d0+5760*6])
v,f=struct.unpack_from('<2I',m,0x10f5c8); assert (v,f)==(662,1320)
open(out+'model-e.bin','wb').write(struct.pack('<2H',v,f)+m[0x10f5d0:0x10f5d0+v*6+f*6])
assert struct.unpack_from('<I',m,0x112450)==(130,)
open(out+'model-b.bin','wb').write(m[0x112458:0x112458+130*6])
