// Pictures in RGB565, and the semi-transparent titles.
import {WIDTH} from './screen.js';

const SIZE = 126;

export const rgb565 = ({pixels, palette}) =>
  Uint16Array.from(pixels, c => palette[c * 3] >> 1 << 11 | palette[c * 3 + 1] << 5 | palette[c * 3 + 2] >> 1);

// A 126x126 title: colours and transparency come from two pictures.
export class Title {
  constructor(picture, transparency) {
    this.colours = rgb565(picture);
    this.alpha = transparency.pixels.map(v => v >> 3);
  }

  draw(screen, left, top) {
    for (let y = 0; y < SIZE; y++)
      for (let x = 0; x < SIZE; x++) {
        const from = y * SIZE + x, target = (top + y) * WIDTH + left + x, alpha = this.alpha[from];
        const mix = (a, b) => a + Math.trunc((b - a) * alpha / 32), under = screen[target], over = this.colours[from];
        screen[target] = mix(under >> 11, over >> 11) << 11 | mix(under >> 5 & 63, over >> 5 & 63) << 5 | mix(under & 31, over & 31);
      }
  }
}
