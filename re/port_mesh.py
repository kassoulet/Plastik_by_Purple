#!/usr/bin/env python3
"""port_mesh.py RAM.bin OUT.bin - the wireframe model of scene A: 5760 vertices (x, z, y as int16) at 0x1031d0 of PLASTIK.EXE's data segment.
RAM.bin = output of unpack_clean.py.  The face list after it (0x10b8d0) is just 0, 1, 2, ... and is not needed."""
import struct,sys
m=open(sys.argv[1],'rb').read()
assert struct.unpack_from('<2I',m,0x1031c8)==(5760,1920) and struct.unpack_from('<5760h',m,0x10b8d0)==tuple(range(5760))
open(sys.argv[2],'wb').write(m[0x1031d0:0x1031d0+5760*6])
