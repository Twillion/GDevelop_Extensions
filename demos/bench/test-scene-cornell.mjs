// Scene 1 (Cornell-ish box) — is it fit to be a GI reference?
//
// Plan §0.2 calls it "flat-shaded, strong coloured bounce. GI reference." §0.3 differences a
// path-traced reference against it and reports RMSE in a marked floor/wall region. §8 gates
// Radiance Cascades on that comparison, and §11 says the gates are unusable if the offline
// reference cannot be matched on light units.
//
// So the scene's job is not to look like a Cornell box. It is to be MATCHABLE, and to leave room
// for the effect Phase 8 would add. The checks, in increasing order of what they would let through:
//
//   1. It renders and is not degenerate.
//   2. It is enclosed — raycast, not inferred from background pixels.
//   3. The coloured walls are strongly saturated. Without strong chroma on the walls there is no
//      coloured bounce to compute, and §0.2's "strong coloured bounce" is the whole brief.
//   4. THE SURFACES THAT SHOULD RECEIVE BOUNCE ARE COLOUR-NEUTRAL RIGHT NOW. This is the property
//      that makes it a reference rather than a picture. If the floor were already tinted by direct
//      light, no later measurement could tell bounce from what was there to begin with.
//   5. There are surfaces receiving NO direct light at all — the camera-facing block faces, lit
//      only from above. They are black here and they are where indirect light shows most.
//   6. The parity manifest is complete, and its light falloff formula is the one the renderer
//      ACTUALLY compiled. Asserting the string would prove nothing; this measures the falloff.
//
// (6) is the one §11 is about, and it is the reason this file exists in the shape it does.

import assert from 'node:assert/strict';
import { openHarness } from './harness.mjs';

const BASE = Number(process.env.BENCH_SIZE || 160);
const FRAMES = Number(process.env.BENCH_FRAMES || 6);

// sRGB -> linear. Ratios of displayed bytes are meaningless without this: the transfer curve would
// turn a factor of 1.41 in light into a factor of about 1.26 on screen, and the falloff check below
// would quietly compare the wrong numbers.
const toLinear = (v) => {
  const c = v / 255;
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
};

const harness = await openHarness();
try {
  console.log(`Scene 1 — Cornell-ish box, ${BASE}px`);

  /* ---- 1. It renders ---- */
  const built = await harness.build('cornell', BASE, {});
  console.log(`  build: webgl2=${built.webgl2} materials=${built.materials}`);
  assert.equal(built.webgl2, true, 'the bench must run on WebGL2');

  const pixel = (rgb, x, yFromTop) => {
    const i = ((BASE - 1 - yFromTop) * BASE + x) * 3;
    return [rgb[i], rgb[i + 1], rgb[i + 2]];
  };
  const rgb = await harness.frameRGB(0, FRAMES);
  let min = 255, max = 0, sum = 0;
  for (let i = 0; i < rgb.length; i++) {
    if (rgb[i] < min) min = rgb[i];
    if (rgb[i] > max) max = rgb[i];
    sum += rgb[i];
  }
  console.log(`  channel range: min ${min} max ${max} mean ${(sum / rgb.length).toFixed(1)}`);
  assert.ok(max - min > 150, `the frame spans only ${max - min} levels`);

  /* ---- 2. Enclosed, across the whole path ---- */
  let worst = 1;
  for (let n = 0; n < FRAMES; n++) {
    const c = await harness.coverage(n, FRAMES, 8);
    worst = Math.min(worst, c.fraction);
    if (c.fraction < 1) console.log(`    frame ${n} misses at ndc ${JSON.stringify(c.misses)}`);
  }
  console.log(`  frustum coverage across the path: worst ${(worst * 100).toFixed(1)}%`);
  assert.equal(worst, 1,
    'the camera can see out of the box, so light would leave the scene and a path-traced ' +
    'reference would disagree with this render for reasons that have nothing to do with GI');

  /* ---- 3. The coloured walls actually carry colour ---- */
  const leftWall = pixel(rgb, 6, Math.round(BASE / 2));
  const rightWall = pixel(rgb, BASE - 7, Math.round(BASE / 2));
  console.log(`  left wall  rgb ${leftWall}`);
  console.log(`  right wall rgb ${rightWall}`);
  assert.ok(leftWall[0] > leftWall[1] * 2 && leftWall[0] > leftWall[2] * 2,
    `the left wall reads ${leftWall}; it must be strongly red-dominant or there is no coloured ` +
    'bounce for Phase 8 to compute');
  assert.ok(rightWall[1] > rightWall[0] * 1.5 && rightWall[1] > rightWall[2] * 1.3,
    `the right wall reads ${rightWall}; it must be strongly green-dominant`);

  /* ---- 4. The receiving surfaces are neutral NOW ---- */
  // Chroma as max-channel minus min-channel. The back wall and ceiling are white Lambertian lit by
  // a white light, so under direct-only lighting they must be grey. Any tint there after a GI
  // solution runs is bounce, and that inference only holds if it is grey to begin with.
  const chroma = (p) => Math.max(...p) - Math.min(...p);
  const backWall = pixel(rgb, Math.round(BASE / 2), Math.round(BASE * 0.34));
  const ceiling = pixel(rgb, Math.round(BASE / 2), Math.round(BASE * 0.05));
  console.log(`  back wall  rgb ${backWall}  chroma ${chroma(backWall)}`);
  console.log(`  ceiling    rgb ${ceiling}  chroma ${chroma(ceiling)}`);
  assert.ok(chroma(backWall) <= 2,
    `the back wall reads ${backWall}, chroma ${chroma(backWall)}. A GI reference needs its ` +
    'receiving surfaces neutral under direct light, or coloured bounce cannot be attributed.');
  assert.ok(chroma(ceiling) <= 2, `the ceiling reads ${ceiling}, chroma ${chroma(ceiling)}`);
  assert.ok(Math.max(...backWall) < 255,
    'the back wall is clipped, and a clipped surface cannot show a difference against a reference');

  /* ---- 5. There is somewhere for indirect light to show ---- */
  // The blocks' camera-facing sides are lit only from above, so dot(N,L) is near zero and they are
  // black. That is correct for direct-only lighting and it is exactly where bounce would appear.
  let dark = 0;
  for (let i = 0; i < rgb.length; i += 3) {
    if (rgb[i] < 12 && rgb[i + 1] < 12 && rgb[i + 2] < 12) dark++;
  }
  const darkFraction = dark / (BASE * BASE);
  console.log(`  pixels receiving essentially no direct light: ${(darkFraction * 100).toFixed(1)}%`);
  assert.ok(darkFraction > 0.04,
    `only ${(darkFraction * 100).toFixed(1)}% of the frame is unlit. With every surface already ` +
    'directly lit there is little headroom for indirect light to show, which makes this a weak ' +
    'GI reference.');
  assert.ok(darkFraction < 0.5,
    `${(darkFraction * 100).toFixed(1)}% of the frame is black; the scene is mostly unlit`);

  /* ---- 6. The parity manifest, and the falloff it claims ---- */
  const spec = await harness.spec(0, FRAMES);
  assert.ok(spec, 'the scene must publish a reference-parity manifest');
  console.log(`  manifest: legacyLights=${spec.legacyLights}, ${spec.lights.length} light(s), ` +
    `${spec.surfaces.length} surface classes, camera fov ${spec.camera.fov}`);
  assert.equal(spec.legacyLights, true,
    'the manifest must report legacy lights ON, matching GDevelop, which sets useLegacyLights ' +
    'unconditionally. This value is read off the renderer, not off the scene\'s request.');
  assert.equal(spec.ambient, null,
    'ambient light would fake exactly the effect Phase 8 exists to compute');
  const light = spec.lights[0];
  assert.ok(light && light.distance > 0 && light.attenuation,
    'the light must declare a cutoff distance and its attenuation formula. Under legacy lights a ' +
    'point light with distance 0 has NO falloff at all — the attenuation branch returns 1.0 — and ' +
    'a reference renderer would have no way to know that from the intensity alone.');
  for (const key of ['position', 'intensity', 'decay', 'colour']) {
    assert.ok(light[key] !== undefined, `the light manifest is missing ${key}`);
  }
  for (const s of spec.surfaces) {
    assert.ok(Array.isArray(s.albedo) && s.roughness === 1 && s.metalness === 0,
      `surface ${s.name} must be Lambertian and declare its albedo for an offline renderer to match`);
  }

  // The formula is MEASURED, not trusted. Doubling the cutoff changes the brightness of a surface
  // at a known distance by a predictable ratio under the legacy formula, and by a completely
  // different one under physical inverse-square. This is what tells them apart.
  const LIGHT_Y = light.position[1];
  // High on the back wall, ABOVE the tall block, which tops out at y = 330. The back wall's centre
  // is the obvious choice and it is occluded: the probe then lands on the block's unlit front face,
  // where both samples are near zero and their ratio is noise. The assertion below catches that
  // case rather than leaving it to be rediscovered.
  const PROBE = [0, 460, -277.5];
  const d = Math.hypot(PROBE[0], PROBE[1] - LIGHT_Y, PROBE[2]);
  const legacyAtt = (cutoff) => Math.pow(Math.max(0, 1 - d / cutoff), light.decay);
  // The probe PIXEL is projected from the probe POINT, not chosen by eye. Picking a plausible
  // pixel and assuming it was the back wall centre is how this check first failed: the pixel was
  // 316 units from the light rather than the 384 the prediction used, and the measured ratio came
  // out 7% off a formula that was in fact correct.
  const projected = await harness.marker(0, FRAMES, PROBE);
  assert.ok(projected && projected.onScreen, 'the falloff probe point must be visible');
  const px = projected.x, py = BASE - 1 - projected.y;

  const sample = async (cutoff) => {
    await harness.build('cornell', BASE, { lightCutoff: cutoff });
    const f = await harness.frameRGB(0, FRAMES);
    return toLinear(pixel(f, px, py)[0]);
  };
  const near = await sample(1400);
  const far = await sample(2800);
  assert.ok(near > 0.02 && far > 0.02,
    `the falloff probe reads ${near.toFixed(4)} and ${far.toFixed(4)} in linear light. It is ` +
    'occluded or unlit, and a ratio of two near-zero values measures nothing.');
  const measuredRatio = far / near;
  const legacyRatio = legacyAtt(2800) / legacyAtt(1400);
  // What the same probe would do if the falloff were physical inverse-square with three's window.
  const physical = (cutoff) => (1 / (d * d)) * Math.pow(Math.max(0, 1 - Math.pow(d / cutoff, 4)), 2);
  const physicalRatio = physical(2800) / physical(1400);

  console.log(`  falloff probe at ${d.toFixed(0)} units from the light:`);
  console.log(`    cutoff 1400 -> 2800 measured ratio ${measuredRatio.toFixed(4)}`);
  console.log(`    legacy formula predicts          ${legacyRatio.toFixed(4)}`);
  console.log(`    physical inverse-square predicts ${physicalRatio.toFixed(4)}`);
  assert.ok(Math.abs(measuredRatio - legacyRatio) / legacyRatio < 0.05,
    `the manifest declares the legacy attenuation ${light.attenuation}, which predicts a ratio of ` +
    `${legacyRatio.toFixed(4)}, but doubling the cutoff actually changed the surface by ` +
    `${measuredRatio.toFixed(4)}. The manifest does not describe the shader that ran, so an ` +
    'offline reference built from it would not match.');
  assert.ok(Math.abs(legacyRatio - physicalRatio) / legacyRatio > 0.2,
    'the two candidate falloff laws must predict clearly different ratios at this probe, or the ' +
    'check above cannot tell them apart and proves nothing');

  if (harness.errors.length) throw new Error('browser errors: ' + harness.errors.join(' | '));

  console.log('');
  console.log('Scene 1 is fit for purpose: enclosed, strongly coloured walls, neutral receiving');
  console.log('surfaces, and real unlit area for indirect light to show in. Its parity manifest is');
  console.log('complete AND its declared falloff was measured against the shader that ran.');
  console.log('');
  console.log('All four plan scenes now exist. Phase 8 is still gated on the offline path tracer');
  console.log('§8 requires — this scene makes that renderer buildable, it does not replace it.');
} finally {
  harness.close();
}
