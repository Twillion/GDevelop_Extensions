// Phase 7 item 4, per docs/RENDERER-MODERNIZATION-PLAN.md section 7:
// "Measure against section 0.1 budgets; compare against SMAA and Phase 2 on scenes 2 and 4."
//
// Items 1-3 of section 7 are framebuffer-level and live in Effects/CinematicPostFX3D/test-msaa-webgl.mjs.
// This file is the quality-and-cost half, and it exists only because those passed.
//
// WHAT SCENE 4 IS FOR. It carries two kinds of edge on purpose:
//
//   - thin geometric fence slats, which MSAA SHOULD fix: coverage is resolved per sample;
//   - alpha-tested leaf cutouts, which MSAA should NOT fix without alpha-to-coverage: the fragment
//     shader runs once per pixel and either discards or does not, so every sample in a pixel gets
//     the same answer.
//
// So the expected result is an asymmetry. If NEITHER improves, multisampling is not actually on —
// which is why every configuration here asserts the sample count the DRIVER reports, not the one
// three was asked for. The slats-only variant is the same scene built without leaf cards, so the
// two numbers isolate which kind of edge moved.
//
// Every composer-path configuration is compared against a composer-path reference. OutputPass's
// tone mapping and colour conversion are a systematic difference from a direct-to-canvas render,
// and differencing across it would measure the chain rather than the anti-aliasing.

import { openHarness } from './harness.mjs';
import { rmse, ssim, temporalErrorDelta, downsample, brightRegionMask, stats } from './metrics.mjs';

const BASE = Number(process.env.BENCH_SIZE || 160);
const REF_SCALE = 4;                       // 4x linear = 16 samples per pixel
const FRAMES = Number(process.env.BENCH_FRAMES || 12);
const TIMING_FRAMES = Number(process.env.BENCH_TIMING_FRAMES || 40);
const SAMPLES = Number(process.env.MSAA_SAMPLES || 4);

// Plan section 0.3 asks for 120 frames on the temporal metric and 200 on timing. Reduced here for
// the same reason run-specular-aa.mjs reduces them: the reference pass is 16x the pixels on a
// software rasteriser. Printed, not hidden.
const SPEC_FRAMES = 120, SPEC_TIMING = 200;

// Scene 4's two variants, plus scene 2. Scene 4's slats-only build is the control that tells
// "MSAA does nothing here" apart from "MSAA is not on".
const SCENES = [
  { id: 'scene2', scene: 'sphere-array', options: {}, label: 'scene 2 — rough-metal sphere array' },
  { id: 'scene4', scene: 'foliage', options: {}, label: 'scene 4 — foliage (leaf cutouts + slats)' },
  { id: 'scene4-slats', scene: 'foliage', options: { noFoliage: true }, label: 'scene 4 — slats only, no leaf cards' },
];

const CONFIGS = [
  { id: 'composer', label: 'composer, no AA (baseline)', options: { path: 'composer' } },
  { id: 'msaa2', label: 'composer, MSAA 2x', options: { path: 'composer', samples: 2 } },
  { id: 'msaa', label: `composer, MSAA ${SAMPLES}x`, options: { path: 'composer', samples: SAMPLES } },
  { id: 'smaa', label: 'composer, SMAA (what GDevelop ships)', options: { path: 'composer', smaa: true } },
  { id: 'msaa+smaa', label: `composer, MSAA ${SAMPLES}x + SMAA`, options: { path: 'composer', samples: SAMPLES, smaa: true } },
];

// Phase 2's filter is a material-side technique and only applies where there is a specular
// highlight to filter, so it is measured on scene 2 alone. Section 2 already recorded that it does
// nothing for coverage aliasing; running it on the cutouts would only restate that.
const SPECULAR_AA = { id: 'specaa', label: 'composer, Phase 2 specular AA', options: { path: 'composer', specularAA: true, sigma2: 0.15 } };

const toFloat = (buf) => { const f = new Float32Array(buf.length); for (let i = 0; i < buf.length; i++) f[i] = buf[i]; return f; };

async function sequence(harness, scene, size, options, downFactor) {
  const info = await harness.build(scene, size, options);
  const frames = [];
  for (let n = 0; n < FRAMES; n++) {
    const raw = await harness.frame(n, FRAMES);
    frames.push(downFactor ? downsample(toFloat(raw), size, downFactor) : toFloat(raw));
  }
  return { info, frames };
}

const harness = await openHarness();
const memoryNote = [];
try {
  console.log(`Phase 7 item 4 — ${BASE}px, ${FRAMES} frames, ${REF_SCALE}x reference, MSAA ${SAMPLES}x requested`);
  console.log(`  backend: ${harness.backend}   GPU: ${await harness.gpu()}`);
  if (harness.backend === 'swiftshader') {
    console.log('  COST CAVEAT: SwiftShader is a software rasteriser and pays for multisampling');
    console.log('  roughly in proportion to the sample count. Its MSAA timings are NOT a proxy for');
    console.log('  hardware MSAA cost. Re-run with CHROME_ANGLE=d3d11 for the cost half.');
  }
  if (FRAMES < SPEC_FRAMES) console.log(`  NOTE: plan specifies ${SPEC_FRAMES} temporal frames; running ${FRAMES} on SwiftShader.`);
  if (TIMING_FRAMES < SPEC_TIMING) console.log(`  NOTE: plan specifies ${SPEC_TIMING} timing frames; running ${TIMING_FRAMES}.`);
  console.log('');

  const table = [];
  for (const s of SCENES) {
    // The reference: the same chain at 4x with no anti-aliasing of any kind. Rendering it with the
    // technique under test enabled would bake the answer into the question.
    const ref = await sequence(harness, s.scene, BASE * REF_SCALE,
      { ...s.options, path: 'composer' }, REF_SCALE);
    const { mask, count } = brightRegionMask(ref.frames[Math.floor(FRAMES / 2)], 10);

    const configs = s.id === 'scene2' ? [...CONFIGS, SPECULAR_AA] : CONFIGS;
    console.log(`${s.label}   marked region ${count} px (${(100 * count / (BASE * BASE)).toFixed(1)}%)`);

    for (const c of configs) {
      const run = await sequence(harness, s.scene, BASE, { ...s.options, ...c.options }, 0);

      // The gate that keeps this table honest.
      if (c.options.samples) {
        if (run.info.allocatedSamples < 2) {
          throw new Error(`${s.id}/${c.id}: ${c.options.samples}x was requested but the driver ` +
            `allocated ${run.info.allocatedSamples} samples. Every quality number for this ` +
            'configuration would be a measurement of single-sampled rendering wearing an MSAA label.');
        }
        // A driver may round a request UP as well as down — SwiftShader has no 2x mode and serves
        // a 2x request with 4 samples. The row is still valid, but it is a 4x row, and labelling it
        // 2x would put a number in the table under a heading it does not belong to.
        const mismatch = run.info.allocatedSamples !== c.options.samples
          ? `  <-- NOT the requested count; this row measures ${run.info.allocatedSamples}x` : '';
        memoryNote.push(`${s.id}/${c.id}: driver allocated ${run.info.allocatedSamples} of ` +
          `${c.options.samples} requested (MAX_SAMPLES ${run.info.maxSamples})${mismatch}`);
      } else if (run.info.allocatedSamples !== 0) {
        throw new Error(`${s.id}/${c.id}: no multisampling was requested but the driver reports ` +
          `${run.info.allocatedSamples} samples`);
      }
      if (c.options.specularAA && !run.info.specularAAInjected) {
        throw new Error(`${s.id}/${c.id}: specular AA was requested but did NOT reach the shader`);
      }

      const mid = Math.floor(FRAMES / 2);
      const timing = await harness.time(TIMING_FRAMES);
      table.push({
        scene: s.id, config: c.id, label: c.label,
        allocated: run.info.allocatedSamples,
        temporal: temporalErrorDelta(run.frames, ref.frames, mask),
        rmse: rmse(run.frames[mid], ref.frames[mid]),
        ssim: ssim(run.frames[mid], ref.frames[mid], BASE, BASE),
        timing: stats(timing.samples),
        timingMethod: timing.method,
      });
      console.log(`  measured ${c.id}`);
    }
    console.log('');
  }

  /* ------------------------------------------------------------------------------- the table */
  console.log('='.repeat(92));
  console.log('PHASE 7 ITEM 4 — quality and cost, composer path');
  console.log('='.repeat(92));
  console.log('scene          config        GL_SAMPLES   temporal      RMSE     SSIM     frame ms');
  console.log('-'.repeat(92));
  for (const s of SCENES) {
    for (const r of table.filter((t) => t.scene === s.id)) {
      console.log(
        r.scene.padEnd(15) + r.config.padEnd(13) + String(r.allocated).padStart(6) +
        r.temporal.toFixed(3).padStart(13) + r.rmse.toFixed(2).padStart(10) +
        r.ssim.toFixed(4).padStart(9) +
        (r.timing.median.toFixed(2) + '/' + r.timing.p95.toFixed(2)).padStart(14));
    }
    console.log('-'.repeat(92));
  }
  console.log('frame ms is median/p95 WHOLE-FRAME wall clock. Per plan section 0.4 this CANNOT');
  console.log('certify the 4.0 ms GPU pass budget: GPU-pass timing is UNAVAILABLE here, and an');
  console.log('unavailable measurement is not a pass.');

  /* ------------------------------------------------------- the asymmetry scene 4 exists for */
  const pick = (scene, config) => table.find((t) => t.scene === scene && t.config === config);
  const drop = (base, other) => ((base.temporal - other.temporal) / base.temporal) * 100;

  console.log('');
  console.log('THE ASYMMETRY SCENE 4 EXISTS TO SHOW');
  const slatsBase = pick('scene4-slats', 'composer'), slatsMsaa = pick('scene4-slats', 'msaa');
  const foliBase = pick('scene4', 'composer'), foliMsaa = pick('scene4', 'msaa');
  const slatsDrop = drop(slatsBase, slatsMsaa), foliDrop = drop(foliBase, foliMsaa);
  console.log(`  thin geometric slats only   ${slatsBase.temporal.toFixed(3)} -> ` +
    `${slatsMsaa.temporal.toFixed(3)}   ${slatsDrop >= 0 ? '-' : '+'}${Math.abs(slatsDrop).toFixed(1)}%`);
  console.log(`  slats + alpha-tested leaves ${foliBase.temporal.toFixed(3)} -> ` +
    `${foliMsaa.temporal.toFixed(3)}   ${foliDrop >= 0 ? '-' : '+'}${Math.abs(foliDrop).toFixed(1)}%`);
  console.log('');
  if (slatsDrop > 5 && slatsDrop > foliDrop) {
    console.log('  Reads as expected: multisampling resolves the geometric silhouettes and the');
    console.log('  alpha-tested cutouts dilute the gain, because the fragment shader runs once per');
    console.log('  pixel and either discards or does not. Alpha-to-coverage is what would change');
    console.log('  the second row, and it is not enabled.');
  } else if (slatsDrop <= 5 && foliDrop <= 5) {
    console.log('  NEITHER kind of edge improved. Since the driver confirmed the sample count, this');
    console.log('  is not "MSAA is off" — it is MSAA genuinely failing to help on this content at');
    console.log('  this resolution. Record it as such; do not reach for a workaround.');
  } else {
    console.log('  The two rows did not separate the way the scene was built to separate them.');
    console.log('  Read the numbers before drawing a conclusion from them.');
  }

  /* -------------------------------------------------------------- section 0.1 memory ceiling */
  // Arithmetic, not a measurement: it does not depend on which GPU this ran on, and it is the half
  // of item 4 that does not improve with a faster card.
  //
  // A multisampled target in three is not one allocation, it is two. setupRenderTarget builds a
  // multisampled COLOUR renderbuffer and a multisampled DEPTH renderbuffer on the multisampled
  // framebuffer, AND keeps the single-sampled colour texture and depth texture on the resolve
  // framebuffer that blitFramebuffer writes into. Counting only the sample multiplier understates
  // it by the whole resolve pair. The depth attachments are not optional: CinematicPostFX3D
  // attaches a DepthTexture to both targets so GTAO, SSR, DOF and motion blur have anything to read.
  console.log('');
  console.log('SECTION 0.1 MEMORY CEILING — 128 MB of render targets and volume textures combined');
  console.log('  EffectComposer ping-pong pair, RGBA16F colour + DEPTH_COMPONENT24 depth texture:');
  const CEILING_MB = 128;
  const pairMB = (w, h, samples) => {
    const colour = w * h * 8;                      // RGBA16F
    const depth = w * h * 4;                       // DEPTH_COMPONENT24, padded to 32 bits
    // the resolve pair, plus the multisampled renderbuffers that blit into it
    const per = colour + depth + (samples > 0 ? (colour + depth) * samples : 0);
    return (per * 2) / 1048576;                    // rt1 and rt2 both carry it
  };
  for (const [w, h] of [[1280, 720], [1920, 1080]]) {
    const row = [0, 2, 4, 8].map((s) => {
      const mb = pairMB(w, h, s);
      return `${(s === 0 ? 'off' : s + 'x').padStart(3)} ${mb.toFixed(0).padStart(4)} MB${mb > CEILING_MB ? '*' : ' '}`;
    });
    console.log(`  ${String(w + 'x' + h).padEnd(10)} ${row.join('  ')}`);
  }
  console.log(`  * over the ${CEILING_MB} MB ceiling on its own, before CinematicPostFX3D's GTAO,`);
  console.log("    SSR, mask, merge, streak, DOF and five-level bloom pyramid are counted at all.");
  console.log('  Both targets must carry the samples: RenderPass has needsSwap=false and the passes');
  console.log('  after it swap, so rt1 and rt2 alternate as the scene buffer from frame to frame.');

  if (memoryNote.length) {
    console.log('');
    console.log('ALLOCATED SAMPLE COUNTS (from the driver, not from renderTarget.samples)');
    for (const n of memoryNote) console.log('  ' + n);
  }
  if (harness.errors.length) console.log('\nbrowser errors: ' + harness.errors.join(' | '));
} finally {
  harness.close();
}
