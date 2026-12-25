// Reader for 3D Studio files: meshes, materials, lights, and the camera's motion.  The file has z upwards, the demo y, so y and z are exchanged.
const {fround} = Math;

export function read3ds(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), float = at => view.getFloat32(at, true);
  const word = at => view.getUint16(at, true), long = at => view.getUint32(at, true), point = at => [float(at), float(at + 8), float(at + 4)];
  const text = at => { let name = ''; for (; bytes[at]; at++) name += String.fromCharCode(bytes[at]); return name; };
  // handlers: {chunk id: function(start, end)}
  const walk = (start, end, handlers) => {
    for (let at = start; at < end; at += long(at + 2)) handlers[word(at)]?.(at + 6, at + long(at + 2));
  };

  const materials = {}, meshes = [], lights = [], camera = {};
  walk(6, bytes.length, {
    0x3d3d: (start, end) => walk(start, end, {
      0xafff: (from, to) => {
        let name;
        walk(from, to, {
          0xa000: at => { name = text(at); },
          0xa020: at => { materials[name] = [...bytes.subarray(at + 6, at + 9)]; },                      // diffuse colour
        });
      },
      0x4000: (from, to) => {
        const name = text(from);
        walk(from + name.length + 1, to, {
          0x4600: at => { lights.push({position: point(at), brightness: float(at + 18)}); },      // white lights only
          0x4100: (first, last) => {
            const mesh = {name};
            walk(first, last, {
              0x4110: at => { mesh.points = Array.from({length: word(at)}, (_, i) => point(at + 2 + i * 12)); },
              0x4160: at => { mesh.origin = point(at + 36); },
              0x4120: (at, stop) => {
                const count = word(at);
                mesh.faces = Array.from({length: count}, (_, i) => [0, 2, 4].map(offset => word(at + 2 + i * 8 + offset)));
                walk(at + 2 + count * 8, stop, {
                  0x4130: names => { mesh.material = text(names); },
                  0x4150: groups => { mesh.smoothing = Array.from({length: count}, (_, i) => long(groups + i * 4)); },
                });
              },
            });
            mesh.points = mesh.points.map(p => p.map((value, axis) => fround(value - mesh.origin[axis])));
            meshes.push(mesh);
          },
        });
      },
    }),
    0xb000: (start, end) => {
      // a track: 10 bytes, the number of keys, then per key its time, a word of spline flags (none used here) and the values
      const track = (at, size, read) => Array.from({length: long(at + 10)}, (_, i) => {
        const key = at + 14 + i * (6 + size);
        if (word(key + 4)) throw new Error('spline parameters are not supported');
        return {time: long(key), value: read(key + 6)};
      });
      walk(start, end, {
        0xb003: (from, to) => walk(from, to, {
          0xb020: at => { camera.position = track(at, 12, point); },
          0xb023: at => { camera.fieldOfView = track(at, 4, key => [float(key)])[0].value[0]; },
          0xb024: at => { camera.roll = track(at, 4, key => [float(key)]); },
        }),
        0xb004: (from, to) => walk(from, to, {0xb020: at => { camera.target = track(at, 12, point)[0].value; }}),
      });
    },
  });
  return {meshes, materials, lights, camera};
}

// Adds to each key the slopes with which the curve arrives and leaves: half the way between the neighbours, scaled for uneven times (0x4230b).
// The file has no tension, continuity or bias, which would come in here.
export function addSlopes(keys) {
  const last = keys.length - 1, way = (a, b) => keys[b].value.map((value, i) => fround(value - keys[a].value[i]));
  for (let i = 1; i < last; i++) {
    const before = keys[i].time - keys[i - 1].time, after = keys[i + 1].time - keys[i].time, middle = (before + after) / 2;
    const come = way(i - 1, i), go = way(i, i + 1), slope = share => come.map((d, axis) => fround(0.5 * share * d + 0.5 * share * go[axis]));
    keys[i].arrive = slope(fround(before / middle));
    keys[i].leave = slope(fround(after / middle));
  }
  // at the two ends, where a neighbour is missing, the original (0x42487, 0x425a6) works with the next key and the one after it
  const end = (near, far, time, farTime) => near.map((d, i) => {
    const half = fround(far[i] * 0.5);
    return fround(far[i] * (0.25 - time / (farTime * 2)) + (d - half) * 3 * 0.5 + half);
  });
  keys[0].leave = end(way(0, 1), way(0, 2), keys[1].time - keys[0].time, keys[2].time - keys[0].time);
  keys[last].arrive = end(way(last - 1, last), way(last - 2, last), keys[last].time - keys[last - 1].time, keys[last].time - keys[last - 2].time);
  return keys;
}

// Value of a track at a time: a Hermite curve between two keys.
export function valueAt(keys, time) {
  let i = 0;
  while (time > keys[i + 1].time) i++;
  const from = keys[i], to = keys[i + 1], t = fround((time - from.time) / (to.time - from.time)), t2 = t * t, t3 = t2 * t;
  const late = 3 * t2 - 2 * t3, early = 2 * t3 - 3 * t2 + 1, leave = t3 - 2 * t2 + t, arrive = t3 - t2;
  // the first component uses the weights as they are, the others in single precision
  return from.value.map((_, c) => {
    const weight = c === 0 ? w => w : fround;
    return fround(weight(late) * to.value[c] + weight(early) * from.value[c] + weight(leave) * from.leave[c] + weight(arrive) * to.arrive[c]);
  });
}

// Brightness (0..255) of the first corner of every triangle of a mesh, as the original's loader computes it (normals 0x3fdf0, light 0x408b8).
export function cornerLight({points, faces, smoothing, origin}, lights) {
  const cross = faces.map(([a, b, c]) => {
    const [ex, ey, ez] = points[b].map((value, i) => value - points[a][i]), [fx, fy, fz] = points[c].map((value, i) => value - points[a][i]);
    return [ey * fz - ez * fy, ez * fx - ex * fz, ex * fy - ey * fx];
  });

  // The loader gives the triangles around a point that share a smoothing group one common vertex, and every triangle writes its normals into
  // its three vertices, so the last one counts.  Vertex number 0 also means "none yet".
  const vertexOf = faces.map(() => [0, 0, 0]), normals = [];
  let count = 0;
  faces.forEach((face, number) => {
    const own = vertexOf[number];
    for (let k = 0; k < 3; k++) if (!own[k]) own[k] = count++;
    if (!smoothing?.[number]) {
      const [x, y, z] = cross[number], scale = 1 / Math.sqrt(x * x + y * y + z + z);   // the original's slip, z + z for z * z: NaN, and then black, for some triangles
      for (const vertex of own) normals[vertex] = [x * scale, y * scale, z * scale].map(fround);
      return;
    }
    const sums = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];                                    // larger triangles count more
    faces.forEach((other, i) => {
      if (!(smoothing[i] & smoothing[number])) return;
      face.forEach((point, k) => {
        if (!other.includes(point)) return;
        cross[i].forEach((value, axis) => { sums[k][axis] += value; });
        other.forEach((otherPoint, j) => { if (otherPoint === point) vertexOf[i][j] = own[k]; });
      });
    });
    sums.forEach(([x, y, z], k) => {
      const scale = 1 / Math.sqrt(y * y + x * x + z * z);
      normals[own[k]] = [x * scale, y * scale, z * scale].map(fround);
    });
  });

  const pointOf = [];
  faces.forEach((face, number) => face.forEach((point, k) => { pointOf[vertexOf[number][k]] ??= point; }));
  const bright = pointOf.map((point, vertex) => {
    const [nx, ny, nz] = normals[vertex];
    let sum = 0;
    for (const {position, brightness} of lights) {
      const [dx, dy, dz] = points[point].map((value, i) => value + origin[i] - position[i]), [sx, sy, sz] = [dx, dy, dz].map(fround);
      const near = 1 / fround(Math.sqrt(dy * sy + dx * sx + dz * sz));
      const facing = fround(sy * near * ny + sx * near * nx + sz * near * nz);
      if (!(facing <= 0)) sum = fround(facing * brightness * 255 + sum);
      if (sum > 255) sum = 255;
    }
    return sum;
  });
  return vertexOf.map(([first]) => bright[first]);
}
