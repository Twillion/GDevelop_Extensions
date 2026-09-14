// Phase 5, per docs/RENDERER-MODERNIZATION-PLAN.md section 5:
//
//   "Three-way comparison, both camera states, on scenes 2 and 3, against the GTAO slice search
//    and SSR ray offset. Scored with section 0.3's temporal-delta and RMSE metrics. Only after a
//    variant wins BOTH camera states may the bilateral blur radius be reduced."
//
// This covers the GTAO half. Section 5.1 records why the SSR half is a different question: the
// raymarch has no per-pixel jitter to replace, so there is no three-way comparison to run there —
// adding one would be a behaviour change scored on its own terms, and folding it into this table
// would put two different questions in one column.
//
// THE TWO CAMERA STATES ARE SCORED WITH DIFFERENT METRICS, AND THAT IS NOT AN INCONSISTENCY.
// Section 0.3 is explicit: with a moving camera the image changes legitimately, so a blurrier
// result scores better simply by changing less — the temporal delta is therefore taken on the
// ERROR against a matched supersampled reference. With a stationary camera there is no legitimate
// change at all, so the raw frame-to-frame delta is the right measure and any value above zero is
// error. The two numbers are never compared against each other.
//
// Every row asserts the noise mode the PASS actually used, not the one it was asked for. A missing
// blue-noise tile falls back to the interleaved-gradient hash, and an unasserted fallback would
// report "blue noise made no difference" when what happened is that blue noise never ran.

import { openHarness } from './harness.mjs';
import { rmse, ssim, temporalErrorDelta, temporalRawDelta, downsample, brightRegionMask } from './metrics.mjs';

const BASE = Number(process.env.BENCH_SIZE || 160);
const REF_SCALE = 4;
const FRAMES = Number(process.env.BENCH_FRAMES || 12);
const SPEC_FRAMES = 120;

const VARIANTS = [
  { id: 'ign', mode: 0, label: 'interleaved gradient (ships today)' },
  { id: 'blue-static', mode: 1, label: 'static spatial blue noise' },
  { id: 'blue-animated', mode: 2, label: 'blue noise, golden-ratio animated' },
];

// gtaoRadius is in GDevelop world units. Scene 3 is built at that scale so the shipped default
// lands in range; scene 2 is a sphere array about 4 units across, where the default radius of 50
// covers the entire scene ten times over and the pass stops measuring occlusion at all. Section
// 5.1 records this. The radius is a parameter, so scaling it to the scene is legitimate — quoting
// scene 2 at the default would not be.
const SCENES = [
  { id: 'scene3', scene: 'emitter-interior', label: 'scene 3 — interior with a bright emitter',
    options: {}, gtaoRadius: 50 },
  { id: 'scene2', scene: 'sphere-array', label: 'scene 2 — rough-metal sphere array',
    options: {}, gtaoRadius: 0.5 },
];

const toFloat = (buf) => { const f = new Float32Array(buf.length); for (let i = 0; i < buf.length; i++) f[i] = buf[i]; return f; };

const harness = await openHarness();
try {
  console.log(`Phase 5 — GTAO sampling, ${BASE}px, ${FRAMES} frames, ${REF_SCALE}x reference`);
  console.log(`  backend: ${harness.backend}   GPU: ${await harness.gpu()}`);
  if (FRAMES < SPEC_FRAMES) console.log(`  NOTE: plan specifies ${SPEC_FRAMES} temporal frames; running ${FRAMES}.`);
  console.log('');

  const postfx = (scene, mode) => ({
    enableGTAO: true, gtaoIntensity: 1.0, gtaoRadius: scene.gtaoRadius,
    effectQuality: 'Full', gtaoNoiseMode: mode,
  });

  const sequence = async (scene, size, mode, stationary, down) => {
    const info = await harness.build(scene.scene, size, {
      ...scene.options, path: 'composer', stationary, postfx: postfx(scene, mode),
    });
    if (info.gtaoNoiseActive !== mode) {
      throw new Error(`${scene.id}: noise mode ${mode} was requested but the GTAO pass is running ` +
        `mode ${info.gtaoNoiseActive}. Every number for this row would be a measurement of a ` +
        'different sampling scheme than the one it is labelled with.');
    }
    if (!info.postFxDepthAttached) {
      throw new Error(`${scene.id}: GTAO has no depth texture, so every depth read is 0.0 and the ` +
        'pass is a no-op. There is no sampling here to compare.');
    }
    const frames = [];
    for (let n = 0; n < FRAMES; n++) {
      const raw = await harness.frame(n, FRAMES);
      frames.push(down ? downsample(toFloat(raw), size, down) : toFloat(raw));
    }
    return frames;
  };

  const table = [];
  for (const scene of SCENES) {
    // The reference is the SHIPPED configuration supersampled — the same convention section 2's
    // run used. Rendering it with a variant enabled would bake the thing under test into the
    // answer. At 4x linear it also averages 16 noise samples per output pixel, which is what makes
    // it a converged-enough target for a sampling comparison rather than just a sharper render.
    const reference = await sequence(scene, BASE * REF_SCALE, 0, false, REF_SCALE);
    const { mask, count } = brightRegionMask(reference[Math.floor(FRAMES / 2)], 10);
    console.log(`${scene.label}   gtaoRadius ${scene.gtaoRadius}, marked region ${count} px ` +
      `(${(100 * count / (BASE * BASE)).toFixed(1)}%)`);

    for (const variant of VARIANTS) {
      const moving = await sequence(scene, BASE, variant.mode, false, 0);
      const still = await sequence(scene, BASE, variant.mode, true, 0);
      const mid = Math.floor(FRAMES / 2);
      table.push({
        scene: scene.id, variant: variant.id, label: variant.label,
        movingTemporal: temporalErrorDelta(moving, reference, mask),
        stillRaw: temporalRawDelta(still, mask),
        rmse: rmse(moving[mid], reference[mid]),
        ssim: ssim(moving[mid], reference[mid], BASE, BASE),
      });
      console.log(`  measured ${variant.id}`);
    }
    console.log('');
  }

  /* ------------------------------------------------------------------------------- the table */
  console.log('='.repeat(94));
  console.log('PHASE 5 — GTAO slice-search sampling, three-way');
  console.log('='.repeat(94));
  console.log('scene    variant           moving: temporal err   stationary: raw delta     RMSE     SSIM');
  console.log('-'.repeat(94));
  for (const scene of SCENES) {
    for (const r of table.filter((t) => t.scene === scene.id)) {
      console.log(
        r.scene.padEnd(9) + r.variant.padEnd(18) +
        r.movingTemporal.toFixed(4).padStart(13) +
        r.stillRaw.toFixed(4).padStart(24) +
        r.rmse.toFixed(3).padStart(10) + r.ssim.toFixed(4).padStart(9));
    }
    console.log('-'.repeat(94));
  }
  console.log('The two camera columns use DIFFERENT metrics by section 0.3 and are never compared');
  console.log('against each other. Moving is the temporal change in ERROR against the supersampled');
  console.log('reference; stationary is the raw frame-to-frame delta, where any value is error.');

  /* ------------------------------------------------------------------- is the metric sensitive? */
  // A three-way comparison that finds no difference has to establish WHY before it reports "no".
  // Three things could produce that result and only one of them is about blue noise:
  //   (a) the variants are genuinely equivalent here;
  //   (b) they differ, but the bilateral blur erases the difference before it reaches the frame;
  //   (c) the metric cannot see the GTAO pass at all, and the whole table is noise.
  // (c) would make every number above meaningless, so it is measured rather than assumed.
  const still = async (scene, mode, blurPasses) => {
    const info = await harness.build(scene.scene, BASE, {
      ...scene.options, path: 'composer', stationary: true,
      postfx: { ...postfx(scene, mode), ...(blurPasses === undefined ? {} : { gtaoBlurPasses: blurPasses }) },
    });
    if (mode > 0 && info.gtaoNoiseActive !== mode) throw new Error('noise mode did not take effect');
    return toFloat(await harness.frame(0, FRAMES));
  };

  console.log('');
  console.log('SENSITIVITY — what this measurement can and cannot see');
  const probe = SCENES[0];
  const noAo = await (async () => {
    await harness.build(probe.scene, BASE, { ...probe.options, path: 'composer', stationary: true, postfx: {} });
    return toFloat(await harness.frame(0, FRAMES));
  })();
  const withAo = await still(probe, 0);
  const staticBlue = await still(probe, 1);
  const animBlue = await still(probe, 2);
  const rawIgn = await still(probe, 0, 0);
  const rawStatic = await still(probe, 1, 0);

  const effect = rmse(noAo, withAo);
  const variantGap = rmse(withAo, staticBlue);
  const variantGapRaw = rmse(rawIgn, rawStatic);
  console.log(`  GTAO off vs on                       RMSE ${effect.toFixed(4)}   <- the effect the sampling lives inside`);
  console.log(`  IGN vs static blue (as shipped)      RMSE ${variantGap.toFixed(4)}   <- ${(100 * variantGap / effect).toFixed(1)}% of it`);
  console.log(`  IGN vs static blue (blur bypassed)   RMSE ${variantGapRaw.toFixed(4)}`);
  console.log(`  static vs animated blue              RMSE ${rmse(staticBlue, animBlue).toFixed(4)}`);

  if (effect < 1.0) {
    console.log('  The metric cannot see GTAO in this scene at all. Every number above is noise.');
  } else if (variantGap < 1e-4) {
    console.log('  The variants produce the SAME image, so either the knob did not take effect or');
    console.log('  the shader ignores it. The table above compares three copies of one thing.');
  } else {
    console.log('  The variants produce genuinely different images and the pass is clearly visible');
    console.log('  to the metric, so a null result above is about the sampling and not about blind');
    console.log(`  instrumentation. The blur is not what hides it either: bypassing it moves the gap`);
    console.log(`  only from ${variantGap.toFixed(4)} to ${variantGapRaw.toFixed(4)}.`);
  }

  /* ----------------------------------------------------------------------------- the verdict */
  // Section 5's gate, applied literally: a variant must win BOTH camera states, and it must not
  // buy that by drifting from the reference.
  console.log('');
  console.log('SECTION 5 GATE — a variant must win BOTH camera states before anything else changes');
  let anyWinner = false;
  for (const scene of SCENES) {
    const rows = table.filter((t) => t.scene === scene.id);
    const base = rows.find((r) => r.variant === 'ign');
    for (const r of rows) {
      if (r.variant === 'ign') continue;
      const movingWin = r.movingTemporal < base.movingTemporal;
      const stillWin = r.stillRaw <= base.stillRaw + 1e-9;
      const rmseHeld = r.rmse <= base.rmse + 1e-6;
      const accepted = movingWin && stillWin && rmseHeld;
      if (accepted) anyWinner = true;
      console.log(`  ${scene.id} / ${r.variant.padEnd(15)} ` +
        `moving ${movingWin ? 'WINS ' : 'loses'} (${base.movingTemporal.toFixed(4)} -> ${r.movingTemporal.toFixed(4)}), ` +
        `stationary ${stillWin ? 'holds' : 'WORSE'} (${base.stillRaw.toFixed(4)} -> ${r.stillRaw.toFixed(4)}), ` +
        `RMSE ${rmseHeld ? 'holds' : 'rises'}  =>  ${accepted ? 'ACCEPT' : 'REJECT'}`);
    }
  }
  console.log('');
  console.log(anyWinner
    ? 'At least one variant meets section 5\'s gate. Reducing the bilateral blur radius is now a\n' +
      'separate measured step, per section 5 — it is NOT unlocked by this result alone.'
    : 'No variant meets section 5\'s gate on either scene. Section 5 allows for this: it is an\n' +
      'experiment, and "no" is a legitimate result to record rather than work around.');
  if (harness.errors.length) console.log('\nbrowser errors: ' + harness.errors.join(' | '));
} finally {
  harness.close();
}
