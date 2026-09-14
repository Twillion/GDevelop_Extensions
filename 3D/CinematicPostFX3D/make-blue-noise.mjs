// Void-and-cluster blue-noise tile generator, for plan section 5.
//
// Ulichney, "The void-and-cluster method for dither array generation" (1993). Produces a
// permutation of 0..N-1 over a toroidal tile whose thresholded subsets are, at every level, as
// evenly spread as the method can make them — which is what "blue noise" means operationally and
// what makes it a better sampling offset than a hash.
//
// WHY GENERATE IT RATHER THAN EMBED A DOWNLOADED TILE. The tile has to be reproducible from this
// repository, and it has to be checkable. test-blue-noise.mjs measures the radially averaged power
// spectrum of whatever this produces and fails if it is not actually blue — a generator with a
// subtle bug produces something that looks like noise, passes every casual inspection, and makes
// every number in Phase 5 meaningless. The plan has been caught by that class of error twice.
//
// Output is written next to this file as a base64 byte array the runtime embeds directly. 128x128
// is 16 KB raw, about 22 KB base64, against an extension JSON already past 240 KB.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

const SIZE = Number(process.env.BLUE_NOISE_SIZE || 128);
const SIGMA = 1.9;                       // Ulichney's recommended filter width
const N = SIZE * SIZE;

// Deterministic PRNG: the tile must be identical on every machine and every run, or a measurement
// taken today cannot be compared against one taken tomorrow.
let seed = Number(process.env.BLUE_NOISE_SEED || 0x5eed1e);
function random() {
  seed = (seed * 1103515245 + 12345) & 0x7fffffff;
  return seed / 0x7fffffff;
}

/**
 * Truncated Gaussian kernel, precomputed once.
 *
 * Truncation radius is 3 sigma; beyond that the weight is under 1.2% of the peak and including it
 * costs the whole algorithm a large constant factor for no change in the ranking it produces.
 */
const RADIUS = Math.min(Math.floor(SIZE / 2) - 1, Math.ceil(SIGMA * 3));
const KERNEL = [];
for (let dy = -RADIUS; dy <= RADIUS; dy++) {
  for (let dx = -RADIUS; dx <= RADIUS; dx++) {
    const d2 = dx * dx + dy * dy;
    KERNEL.push({ dx, dy, w: Math.exp(-d2 / (2 * SIGMA * SIGMA)) });
  }
}

const binary = new Uint8Array(N);
const energy = new Float64Array(N);

// Splatting the kernel on every change keeps the energy field exact while costing one kernel
// footprint per move, instead of rescanning the tile. The whole method is O(N * kernel), not O(N^2).
function splat(index, sign) {
  const x0 = index % SIZE, y0 = (index / SIZE) | 0;
  for (let k = 0; k < KERNEL.length; k++) {
    const kx = KERNEL[k];
    // Toroidal, so the tile repeats seamlessly. A tile whose edges are not wrapped during
    // generation shows a visible seam wherever it is tiled across the screen.
    const x = (x0 + kx.dx + SIZE) % SIZE;
    const y = (y0 + kx.dy + SIZE) % SIZE;
    energy[y * SIZE + x] += sign * kx.w;
  }
}

/** Index of the tightest cluster: the highest-energy pixel that is currently a one. */
function tightestCluster() {
  let best = -1, bestEnergy = -Infinity;
  for (let i = 0; i < N; i++) {
    if (binary[i] && energy[i] > bestEnergy) { bestEnergy = energy[i]; best = i; }
  }
  return best;
}

/** Index of the largest void: the lowest-energy pixel that is currently a zero. */
function largestVoid() {
  let best = -1, bestEnergy = Infinity;
  for (let i = 0; i < N; i++) {
    if (!binary[i] && energy[i] < bestEnergy) { bestEnergy = energy[i]; best = i; }
  }
  return best;
}

/* ---------------------------------------------------------- the initial binary pattern (IBP) */
// About a tenth of the tile, scattered at random and then relaxed until moving a point no longer
// helps. The relaxation is what turns an arbitrary random start into the well-spread pattern every
// later phase is ranked relative to.
const INITIAL = Math.max(1, Math.round(N / 10));
let placed = 0;
while (placed < INITIAL) {
  const i = Math.floor(random() * N);
  if (binary[i]) continue;
  binary[i] = 1; splat(i, +1); placed++;
}
for (;;) {
  const cluster = tightestCluster();
  binary[cluster] = 0; splat(cluster, -1);
  const vd = largestVoid();
  if (vd === cluster) { binary[cluster] = 1; splat(cluster, +1); break; }
  binary[vd] = 1; splat(vd, +1);
}

const ibp = Uint8Array.from(binary);
const rank = new Int32Array(N).fill(-1);

/* ---- Phase I: remove the ones, tightest cluster first, ranking downward from INITIAL-1 ---- */
for (let r = INITIAL - 1; r >= 0; r--) {
  const cluster = tightestCluster();
  binary[cluster] = 0; splat(cluster, -1);
  rank[cluster] = r;
}

/* ---- Phases II and III: from the IBP again, fill the largest voids, ranking upward ----
 *
 * Ulichney describes these as two phases because past half density it is the ZEROS that are
 * sparse, so the question flips from "where is the largest void" to "where is the tightest cluster
 * of zeros". On a TOROIDAL tile those are the same pixel, and the identity is exact rather than
 * approximate: the kernel is applied with wraparound, so for every pixel the ones-energy and the
 * zeros-energy sum to the same constant, the total kernel weight. Maximising the zeros-energy is
 * therefore minimising the ones-energy, and both phases collapse into one loop.
 *
 * Worth stating rather than silently merging, because the plausible-looking alternative — reading
 * "tightest cluster" literally against the ones-field and inserting at the HIGHEST-energy zero —
 * is wrong in a way the eye cannot see. It packs the upper half of the values together, giving a
 * tile that is blue at low thresholds and white at high ones. That still looks like noise.
 */
binary.set(ibp);
energy.fill(0);
for (let i = 0; i < N; i++) if (binary[i]) splat(i, +1);
for (let r = INITIAL; r < N; r++) {
  const vd = largestVoid();
  if (vd < 0) throw new Error('no void left at rank ' + r);
  binary[vd] = 1; splat(vd, +1);
  rank[vd] = r;
}

/* --------------------------------------------------------------------------- checks and output */
for (let i = 0; i < N; i++) {
  if (rank[i] < 0 || rank[i] >= N) throw new Error(`rank ${rank[i]} out of range at ${i}`);
}
const seen = new Uint8Array(N);
for (let i = 0; i < N; i++) {
  if (seen[rank[i]]) throw new Error(`duplicate rank ${rank[i]}`);
  seen[rank[i]] = 1;
}

// Quantised to 8 bits, which is what the texture carries. Done here rather than in the shader so
// the tile that is tested is byte-for-byte the tile that ships.
const bytes = new Uint8Array(N);
for (let i = 0; i < N; i++) bytes[i] = Math.min(255, Math.floor((rank[i] / N) * 256));

const out = path.join(here, 'blue-noise-' + SIZE + '.json');
fs.writeFileSync(out, JSON.stringify({
  size: SIZE,
  sigma: SIGMA,
  seed: Number(process.env.BLUE_NOISE_SEED || 0x5eed1e),
  note: 'Void-and-cluster (Ulichney 1993) rank image, quantised to 8 bits. ' +
        'Regenerate with: node make-blue-noise.mjs. Verified by test-blue-noise.mjs.',
  base64: Buffer.from(bytes).toString('base64'),
}, null, 2) + '\n');

console.log(`Wrote ${out}`);
console.log(`  ${SIZE}x${SIZE}, sigma ${SIGMA}, kernel radius ${RADIUS}, IBP ${INITIAL} points`);
console.log(`  ${bytes.length} bytes raw, ${Buffer.from(bytes).toString('base64').length} base64`);
console.log('  Run test-blue-noise.mjs to confirm the spectrum is actually blue.');
