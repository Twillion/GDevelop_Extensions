// Is the generated tile actually blue noise?
//
// Everything Phase 5 concludes rests on this. A generator with a subtle bug produces something that
// looks exactly like noise, passes every casual inspection, and turns "blue noise does not beat the
// current hash" into a measurement of two hashes. So the spectrum is measured, not assumed.
//
// Four checks, in increasing order of what they would let through:
//   1. It is a permutation of 0..N-1, so every threshold level is used exactly once.
//   2. Its values are uniformly distributed. A blue spectrum with a skewed histogram is still a
//      biased sampling offset.
//   3. Its radially averaged power spectrum RISES with frequency — the definition of blue noise,
//      and the property the whole phase depends on.
//   4. WHITE noise fails check 3. Without this, a check that passed for both would prove nothing:
//      the discrimination is asserted rather than hoped for.

import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const SIZE = Number(process.env.BLUE_NOISE_SIZE || 128);
const file = path.join(here, 'blue-noise-' + SIZE + '.json');

assert.ok(fs.existsSync(file),
  `${path.basename(file)} is missing. Run: node make-blue-noise.mjs`);
const tile = JSON.parse(fs.readFileSync(file, 'utf8'));
assert.equal(tile.size, SIZE, 'tile size must match');
const bytes = Buffer.from(tile.base64, 'base64');
const N = SIZE * SIZE;
assert.equal(bytes.length, N, `tile must hold ${N} bytes, holds ${bytes.length}`);

/* ---- 1. Every 8-bit level used the same number of times ---- */
// The rank image is a permutation of 0..N-1 quantised to 8 bits, so with N = 16384 and 256 levels
// each level must appear exactly 64 times. Anything else means ranks were duplicated or skipped.
const histogram = new Int32Array(256);
for (let i = 0; i < N; i++) histogram[bytes[i]]++;
const expected = N / 256;
let worstBin = 0;
for (let v = 0; v < 256; v++) worstBin = Math.max(worstBin, Math.abs(histogram[v] - expected));
console.log(`  histogram: every level expected ${expected} times, worst deviation ${worstBin}`);
assert.equal(worstBin, 0,
  'the quantised tile must use every 8-bit level exactly equally — a rank image that does not is ' +
  'not a permutation, and thresholding it would favour some levels over others');

/**
 * Radially averaged power spectrum.
 *
 * Direct DFT rather than an FFT: 128x128 is 16384 points and this runs once, so the O(N^2) cost is
 * a few seconds and the code is short enough to be obviously correct. An FFT here would be a second
 * thing that could be subtly wrong, in the file whose entire job is to catch subtle wrongness.
 */
function radialSpectrum(values, size, bins = 32) {
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const centred = Float64Array.from(values, (v) => v - mean);
  const power = new Float64Array(bins);
  const counts = new Int32Array(bins);
  const nyquist = size / 2;

  // Separable DFT: transform rows, then columns. Same result as the 2-D transform, O(size^3)
  // instead of O(size^4).
  const reRow = new Float64Array(size * size), imRow = new Float64Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let u = 0; u < size; u++) {
      let re = 0, im = 0;
      for (let x = 0; x < size; x++) {
        const a = (-2 * Math.PI * u * x) / size;
        const v = centred[y * size + x];
        re += v * Math.cos(a); im += v * Math.sin(a);
      }
      reRow[y * size + u] = re; imRow[y * size + u] = im;
    }
  }
  for (let u = 0; u < size; u++) {
    for (let v = 0; v < size; v++) {
      let re = 0, im = 0;
      for (let y = 0; y < size; y++) {
        const a = (-2 * Math.PI * v * y) / size;
        const rr = reRow[y * size + u], ii = imRow[y * size + u];
        re += rr * Math.cos(a) - ii * Math.sin(a);
        im += rr * Math.sin(a) + ii * Math.cos(a);
      }
      // Wrap to signed frequencies so radius is measured from DC, not from the corner.
      const fu = u > nyquist ? u - size : u;
      const fv = v > nyquist ? v - size : v;
      const r = Math.sqrt(fu * fu + fv * fv);
      if (r === 0 || r > nyquist) continue;
      const bin = Math.min(bins - 1, Math.floor((r / nyquist) * bins));
      power[bin] += re * re + im * im;
      counts[bin]++;
    }
  }
  const out = [];
  for (let b = 0; b < bins; b++) out.push(counts[b] ? power[b] / counts[b] : 0);
  return out;
}

/**
 * The blue-noise test itself: low frequencies must carry far less energy than high ones.
 * Reported as the ratio of mean power in the lowest quarter of the spectrum to the highest quarter.
 */
function lowToHigh(spectrum) {
  const q = Math.max(1, Math.floor(spectrum.length / 4));
  const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
  return mean(spectrum.slice(0, q)) / mean(spectrum.slice(-q));
}

/* ---- 2 and 3. The spectrum ---- */
const values = Array.from(bytes, (b) => b / 255);
console.log('  computing the radially averaged power spectrum...');
const blue = radialSpectrum(values, SIZE);
const blueRatio = lowToHigh(blue);
console.log('  spectrum (low -> high frequency), normalised to the peak:');
const peak = Math.max(...blue);
const bars = blue.map((p) => Math.round((p / peak) * 40));
for (let b = 0; b < blue.length; b += 4) {
  console.log(`    f ${(b / blue.length).toFixed(2)}-${((b + 4) / blue.length).toFixed(2)}  ` +
    '#'.repeat(Math.max(1, Math.round(bars.slice(b, b + 4).reduce((a, c) => a + c, 0) / 4))));
}
console.log(`  low/high power ratio: ${blueRatio.toFixed(4)}  (blue noise << 1)`);

assert.ok(blueRatio < 0.25,
  `the lowest quarter of the spectrum carries ${(blueRatio * 100).toFixed(1)}% of the power of the ` +
  'highest quarter. Blue noise must suppress low frequencies hard; this tile does not, so it is ' +
  'not blue noise and every Phase 5 number taken with it would be a comparison of two hashes.');

// Monotone-ish rise: the first bin must be well below the last, and the trend must be upward.
let rising = 0;
for (let b = 1; b < blue.length; b++) if (blue[b] > blue[b - 1]) rising++;
console.log(`  bins rising over the previous: ${rising} of ${blue.length - 1}`);
assert.ok(rising > (blue.length - 1) * 0.55,
  `only ${rising} of ${blue.length - 1} spectrum bins rise with frequency. A blue spectrum trends ` +
  'upward across the band, not just at the ends.');

/* ---- 4. White noise must FAIL the same check ---- */
// Without this the threshold above could be passing everything.
let seed = 12345;
const white = [];
for (let i = 0; i < N; i++) {
  seed = (seed * 1103515245 + 12345) & 0x7fffffff;
  white.push(seed / 0x7fffffff);
}
const whiteRatio = lowToHigh(radialSpectrum(white, SIZE));
console.log(`  control — white noise low/high ratio: ${whiteRatio.toFixed(4)} (flat spectrum, near 1)`);
assert.ok(whiteRatio > 0.5,
  `white noise scored ${whiteRatio.toFixed(4)} on the same measure, which should be near 1. The ` +
  'spectrum measurement itself is wrong, so the blue result above means nothing.');
assert.ok(blueRatio < whiteRatio * 0.3,
  `the tile scored ${blueRatio.toFixed(4)} and white noise scored ${whiteRatio.toFixed(4)}. They ` +
  'are not separated widely enough for this test to be discriminating between them.');

console.log('');
console.log(`Blue noise confirmed: ${SIZE}x${SIZE}, low/high power ratio ${blueRatio.toFixed(4)} ` +
  `against white noise's ${whiteRatio.toFixed(4)}.`);
console.log('Phase 5 can use this tile. Regenerate with make-blue-noise.mjs; it is deterministic.');
