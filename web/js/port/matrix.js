// Rotation matrices of the 3D engine: 3x3, row vectors, single precision elements, products summed in double precision.
function multiply(a, b) {
  const out = new Float32Array(9);
  for (let row = 0; row < 9; row += 3)
    for (let col = 0; col < 3; col++)
      out[row + col] = a[row] * b[col] + a[row + 1] * b[3 + col] + a[row + 2] * b[6 + col];
  return out;
}

// Rotation about x, then y, then z.
export function rotationXYZ(angleX, angleY, angleZ) {
  const cx = Math.cos(angleX), sx = Math.sin(angleX), cy = Math.cos(angleY), sy = Math.sin(angleY), cz = Math.cos(angleZ), sz = Math.sin(angleZ);
  const aboutX = Float32Array.of(1, 0, 0, 0, cx, -sx, 0, sx, cx);
  const aboutY = Float32Array.of(cy, 0, sy, 0, 1, 0, -sy, 0, cy);
  const aboutZ = Float32Array.of(cz, -sz, 0, sz, cz, 0, 0, 0, 1);
  return multiply(multiply(aboutX, aboutY), aboutZ);
}

// [x y z] * m, component c, not rounded
export const rotated = (m, x, y, z, c) => x * m[c] + y * m[3 + c] + z * m[6 + c];
