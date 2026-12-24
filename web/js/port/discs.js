// Filled discs with smooth edges on an 8-bit picture, either white (255) or black (0).
import {WIDTH, HEIGHT} from './screen.js';

const {fround, trunc} = Math;
const DIAGONAL = 0.707106781187, REST = 0.292893218813;                    // cos 45 degrees, and 1 minus that

// Edge pixels only get lighter under a white disc and only darker under a black one.  cover: 0..255
const edgeOf = white => white
  ? (picture, offset, cover) => { if (cover > picture[offset]) picture[offset] = cover; }
  : (picture, offset, cover) => { if (255 - cover < picture[offset]) picture[offset] = 255 - cover; };

export function drawDisc(picture, white, x, y, radius) {
  const top = fround(y - radius), bottom = fround(y + radius), colour = white ? 255 : 0, blend = edgeOf(white);
  if (bottom <= 0 || top >= HEIGHT || x + radius <= 0 || x - radius >= WIDTH) return;
  const square = fround(radius * radius), nearEnd = radius + (1 - radius * REST);

  // Line by line: the inside, and the edge pixels where the outline is steep.  Coordinates of the outline have 8 fraction bits.
  for (let row = trunc(top); row <= bottom; row++) {
    if (row <= 0 || row >= HEIGHT) continue;
    const distance = fround(row - y), rest = square - (row - y) * distance;
    if (rest < 0) continue;
    const half = Math.sqrt(rest), left = trunc((x - half) * 256), right = trunc((x + half) * 256);
    const first = left >> 8, last = right >> 8, line = row * WIDTH;
    if (last >= 0 && first < WIDTH) picture.fill(colour, line + Math.max(0, first + 1), line + Math.min(WIDTH, last + 1));
    if (distance < -radius * DIAGONAL - 1 || distance > nearEnd) continue;
    if (last + 1 > 0 && last + 1 < WIDTH) blend(picture, line + last + 1, right & 255);
    if (first > 0 && first < WIDTH) blend(picture, line + first, 255 - left & 255);
  }
  // Column by column: the edge pixels where the outline is flat.
  for (let column = trunc(x - radius), end = fround(x + radius); column <= end; column++) {
    const distance = fround(column - x), rest = square - (column - x) * distance;
    if (rest < 0 || distance < -radius * DIAGONAL || distance > nearEnd || column <= 0 || column >= WIDTH) continue;
    const half = Math.sqrt(rest), upper = trunc((y - half) * 256), lower = trunc((y + half) * 256);
    const first = upper >> 8, last = lower >> 8;
    if (last > 0 && last < HEIGHT - 1) blend(picture, (last + 1) * WIDTH + column, lower & 255);
    if (first > 0 && first < HEIGHT) blend(picture, first * WIDTH + column, 255 - upper & 255);
  }
}
