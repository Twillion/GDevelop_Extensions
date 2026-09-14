// Scene 3 (interior with a small bright emitter) — is it fit to be a measurement surface?
//
// Same standard scene 4 was held to: a test scene is not "done" when it renders, it is done when it
// demonstrably EXHIBITS the thing the phases depending on it are supposed to measure. Plan §0.2
// makes scene 3 the "RC ringing stress case"; §5 additionally measures blue-noise sampling here
// against the GTAO slice search and the SSR raymarch. A scene that happened to be flat, or open to
// the sky, or in which GTAO and SSR did nothing, would let both phases conclude something from a
// scene incapable of showing otherwise.
//
// So, in increasing order of what they would let through:
//   1. It renders, with no page errors, and is not degenerate.
//   2. It is genuinely an INTERIOR — proved by raycasting the camera frustum across the whole path,
//      not by looking for background-coloured pixels. Scene 3's far corners are deliberately almost
//      as dark as its background, so a pixel test could not tell a corner from an opening.
//   3. GTAO does real work in it, and the work it does is DARKENING. An AO term that changed the
//      image without darkening it would not be ambient occlusion.
//   4. SSR does real work in it. Measured separately, because the two passes fail independently
//      and CinematicPostFX3D scores a fully rough surface as unreflective — which is GDevelop's
//      default material, and would leave the SSR raymarch with nothing to march for.
//   5. The emitter produces the steep radial falloff §0.3's ringing metric is sampled along, AND
//      that falloff is attributable to the emitter rather than to the room lighting around it.
//
// (3), (4) and (5) are the ones that matter. (1) and (2) only stop it passing for a silly reason.

import assert from 'node:assert/strict';
import { openHarness } from './harness.mjs';
import { rmse } from './metrics.mjs';

const BASE = Number(process.env.BENCH_SIZE || 160);
const FRAMES = Number(process.env.BENCH_FRAMES || 8);

const toFloat = (buf) => {
  const f = new Float32Array(buf.length);
  for (let i = 0; i < buf.length; i++) f[i] = buf[i];
  return f;
};

/**
 * Mean luminance in a ring at radius r from a pixel, over the pixels that exist.
 * Rings, not a single ray: one ray outward from the emitter would run into a pillar and report a
 * cliff as a falloff. Averaging the ring measures the falloff and not what happens to be in the way.
 */
function radialProfile(frame, size, cx, cy, radii) {
  return radii.map((r) => {
    let acc = 0, n = 0;
    const steps = Math.max(16, Math.round(2 * Math.PI * r));
    for (let s = 0; s < steps; s++) {
      const a = (s / steps) * 2 * Math.PI;
      const x = Math.round(cx + Math.cos(a) * r);
      const y = Math.round(cy + Math.sin(a) * r);
      if (x < 0 || y < 0 || x >= size || y >= size) continue;
      acc += frame[y * size + x];
      n++;
    }
    return n ? acc / n : 0;
  });
}

const harness = await openHarness();
try {
  console.log(`Scene 3 — interior with a small bright emitter, ${BASE}px, ${FRAMES} frames`);

  /* ---- 1. It renders and is not degenerate ---- */
  const built = await harness.build('emitter-interior', BASE, {});
  console.log(`  build: webgl2=${built.webgl2} materials=${built.materials}`);
  assert.equal(built.webgl2, true, 'the bench must run on WebGL2');

  const first = toFloat(await harness.frame(0, FRAMES));
  let min = 255, max = 0, sum = 0;
  for (let i = 0; i < first.length; i++) {
    if (first[i] < min) min = first[i];
    if (first[i] > max) max = first[i];
    sum += first[i];
  }
  const mean = sum / first.length;
  console.log(`  luminance: min ${min} max ${max} mean ${mean.toFixed(1)}`);
  assert.ok(max - min > 100,
    `the frame spans only ${max - min} luminance levels; a small bright emitter in a dim room must ` +
    'produce a wide range or there is no dynamic range for under-sampling to show up in');
  assert.ok(mean > 10 && mean < 200, `mean luminance ${mean.toFixed(1)} suggests a blown or black frame`);

  /* ---- 2. It is an interior, along the WHOLE path ---- */
  // Every frame, not just the first: the camera arcs, and a path that leaves the shell part way
  // through would give a scene that is an interior only for the frames nobody checked.
  let worstCoverage = 1;
  for (let n = 0; n < FRAMES; n++) {
    const c = await harness.coverage(n, FRAMES, 8);
    worstCoverage = Math.min(worstCoverage, c.fraction);
  }
  console.log(`  frustum coverage across the path: worst ${(worstCoverage * 100).toFixed(1)}% of rays hit geometry`);
  assert.equal(worstCoverage, 1,
    `only ${(worstCoverage * 100).toFixed(1)}% of camera rays hit geometry at the worst frame — the ` +
    'camera can see out of the room, so this is not the enclosed interior §0.2 asks for and the ' +
    'emitter is not in a ringing case');

  /* ---- 3 and 4. GTAO and SSR must each do real work ---- */
  const shot = async (postfx, options = {}) => {
    const info = await harness.build('emitter-interior', BASE,
      { path: 'composer', stationary: true, postfx, ...options });
    return { info, px: toFloat(await harness.frame(0, FRAMES)) };
  };

  const plain = await shot({});
  // Without a depth texture every depth read is 0.0 and both passes become expensive no-ops that
  // would look exactly like "this scene does not exercise them".
  assert.equal(plain.info.postFx, true, 'the post-FX pipeline must be attached');
  const gtao = await shot({ enableGTAO: true, gtaoIntensity: 1.0, effectQuality: 'Full' });
  assert.equal(gtao.info.postFxDepthAttached, true,
    'GTAO must have a depth texture to read, or this measures a no-op rather than the pass');
  const ssr = await shot({ enableSSR: true, ssrIntensity: 0.8, effectQuality: 'Full' });

  const gtaoDelta = rmse(plain.px, gtao.px);
  const ssrDelta = rmse(plain.px, ssr.px);

  let darkened = 0, brightened = 0;
  for (let i = 0; i < plain.px.length; i++) {
    const d = plain.px[i] - gtao.px[i];
    if (d > 4) darkened++;
    else if (d < -4) brightened++;
  }
  console.log(`  GTAO on vs off: RMSE ${gtaoDelta.toFixed(3)}, ` +
    `${(100 * darkened / plain.px.length).toFixed(1)}% of pixels darkened, ` +
    `${(100 * brightened / plain.px.length).toFixed(1)}% brightened`);
  console.log(`  SSR  on vs off: RMSE ${ssrDelta.toFixed(3)}`);

  assert.ok(gtaoDelta > 1.0,
    `enabling GTAO changes this scene by only RMSE ${gtaoDelta.toFixed(3)}. Phase 5 would be ` +
    'comparing two sampling schemes inside a pass that is barely doing anything here.');
  assert.ok(darkened > brightened * 3,
    `GTAO darkened ${darkened} pixels and brightened ${brightened}. Ambient occlusion darkens; if ` +
    'those are comparable, what is being measured is not occlusion.');
  assert.ok(ssrDelta > 1.0,
    `enabling SSR changes this scene by only RMSE ${ssrDelta.toFixed(3)}. The floor is not ` +
    'reflective enough for the raymarch to have work, so Phase 5\'s SSR column would measure an ' +
    'empty pass. CinematicPostFX3D scores reflectivity as smooth^2 * (0.25 + 0.75 * metalness).');

  /* ---- 5. The radial profile §0.3's ringing metric needs ---- */
  await harness.build('emitter-interior', BASE, { stationary: true });
  const marker = await harness.marker(0, FRAMES);
  const lit = toFloat(await harness.frame(0, FRAMES));
  console.log(`  emitter projects to pixel (${marker.x}, ${marker.y}), on screen: ${marker.onScreen}`);
  assert.ok(marker.onScreen,
    'the emitter must be in frame on the stationary pose, or there is nothing to sample a radial ' +
    'profile outward from');

  const radii = [6, 12, 20, 30, 42, 56, 72];
  const profile = radialProfile(lit, BASE, marker.x, marker.y, radii);
  console.log('  radial profile: ' + radii.map((r, i) => `r${r}=${profile[i].toFixed(1)}`).join(' '));

  const span = profile[0] - profile[profile.length - 1];
  assert.ok(span > 25,
    `the radial intensity profile falls by only ${span.toFixed(1)} levels from the emitter to the ` +
    'edge of the sampled region. §0.3 differences this profile against a path-traced reference to ' +
    'measure ringing; a flat profile cannot show ringing either way.');

  /* ---- 5b. The falloff must come from the EMITTER, not from the room ---- */
  // The same control scene 4 uses for its leaf cards: rebuild without the thing under test and
  // confirm the measured property collapses. Without it, "there is a gradient here" could just be
  // the ambient light and the shape of the room.
  await harness.build('emitter-interior', BASE, { stationary: true, noEmitter: true });
  const dark = toFloat(await harness.frame(0, FRAMES));
  const bareProfile = radialProfile(dark, BASE, marker.x, marker.y, radii);
  const bareSpan = bareProfile[0] - bareProfile[bareProfile.length - 1];
  console.log('  without the emitter: ' + radii.map((r, i) => `r${r}=${bareProfile[i].toFixed(1)}`).join(' '));
  console.log(`  profile span: ${span.toFixed(1)} with the emitter, ${bareSpan.toFixed(1)} without`);

  assert.ok(span > Math.abs(bareSpan) * 4,
    `removing the emitter only moved the profile span from ${span.toFixed(1)} to ` +
    `${bareSpan.toFixed(1)}. The gradient is coming from the room and its ambient light, not from ` +
    'the emitter, so §0.3\'s ringing metric would be sampling the wrong thing here.');

  if (harness.errors.length) throw new Error('browser errors: ' + harness.errors.join(' | '));

  console.log('');
  console.log('Scene 3 is fit for purpose: it renders, it is fully enclosed, GTAO and SSR both do');
  console.log(`real work in it (RMSE ${gtaoDelta.toFixed(2)} and ${ssrDelta.toFixed(2)} against off), and the emitter`);
  console.log(`produces a steep radial falloff that collapses without it (${span.toFixed(1)} vs ${bareSpan.toFixed(1)}).`);
  console.log('');
  console.log('This unblocks Phase 5 (blue noise), which needs scenes 2 and 3 and both camera');
  console.log('states. It is ALSO one of the two scenes Phase 8 needs — scene 1 is still absent.');
} finally {
  harness.close();
}
