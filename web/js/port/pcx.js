// Reader for the PCX pictures of PLASTIK.DLL: 8 bits per pixel, run-length coded, 256-colour palette in the last 768 bytes.
export function readPcx(bytes) {
  const word = offset => bytes[offset] | bytes[offset + 1] << 8;
  const width = word(8) - word(4) + 1, height = word(10) - word(6) + 1, bytesPerLine = word(66);
  if (bytes[3] !== 8 || bytes[65] !== 1 || bytes[bytes.length - 769] !== 12) throw new Error('not an 8-bit PCX with a palette');
  const pixels = new Uint8Array(width * height), line = new Uint8Array(bytesPerLine);
  let read = 128;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < bytesPerLine;) {
      let value = bytes[read++], run = 1;
      if (value >= 0xc0) { run = value & 0x3f; value = bytes[read++]; }
      line.fill(value, x, x += run);
    }
    pixels.set(line.subarray(0, width), y * width);
  }
  // the demo keeps palettes in the 6-bit range of the VGA DAC
  return {width, height, pixels, palette: Uint8Array.from(bytes.subarray(bytes.length - 768), v => v >> 2)};
}
