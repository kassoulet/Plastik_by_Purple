// Clock of the demo: logic runs at 70 steps (ticks) per second, the player shows a picture for every one of them.
// The node tools can also run the port at 3 ticks per picture, the rate of the first reference capture.
export const TICKS_PER_SECOND = 70, DEFAULT_TICKS_PER_FRAME = 1;

// Music position (order << 8 | row) at a time in seconds.  song = assets/system-times.json: rows = [order, row, start time, ...].
export function musicPosition(song, seconds) {
  let first = 0, last = song.rows.length;
  while (first < last) {
    const middle = (first + last) >> 1;
    if (song.rows[middle][2] <= seconds) first = middle + 1; else last = middle;
  }
  const [order, row] = song.rows[Math.max(0, first - 1)];
  return order << 8 | row;
}

// Logic steps done before picture n of a scene is drawn.  The tick counter starts at 0 and the scene loops keep one tick back, so the
// first picture is drawn before any step and the second one after only two.
export const stepsBeforePicture = (n, ticksPerFrame) => n === 0 ? 0 : n * ticksPerFrame - 1;

// Time of logic step k (0, 1, ...) of a scene whose first picture is number firstFrame of the demo.
export const stepTime = (firstFrame, k, ticksPerFrame) => (firstFrame * ticksPerFrame + 1 + k) / TICKS_PER_SECOND;
