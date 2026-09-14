// Phase 7 MSAA spike, framebuffer-level verification.
// docs/RENDERER-MODERNIZATION-PLAN.md section 7.
//
// The plan is explicit that reading back `renderTarget.samples` proves nothing: it returns what was
// REQUESTED, not what was ALLOCATED. So this asks the driver, in section 7's order:
//
//   1. gl.checkFramebufferStatus() === FRAMEBUFFER_COMPLETE after creation, on BOTH framebuffers
//      three builds for a multisampled target — the multisampled one that is rendered into and the
//      single-sampled resolve one that carries the depth texture.
//   2. gl.getParameter(gl.SAMPLES) on each BOUND framebuffer.
//   3. RESOLVED DEPTH CORRECTNESS. The check most likely to fail and the one colour rendering
//      cannot reveal. Three quads at known view distances, each in its own screen band; the depth
//      texture is sampled, linearized, and compared against those distances. A multisampled depth
//      attachment that resolves incorrectly renders colour perfectly while feeding garbage to GTAO,
//      SSR and contact shadows.
//
// Run with CHROME_ANGLE=d3d11 to measure on the real GPU instead of SwiftShader. The two are
// reported separately and never averaged: they are different implementations of multisampling.
//
// This exercises the SHIPPED ensureComposerDepth on a REAL EffectComposer, not a reimplementation
// of either. Node tests never compile GLSL and never allocate a framebuffer, so a Node-only version
// of this file would pass against every failure it is meant to catch.

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '../..');
const runtimeDir = path.join(repoRoot, 'tools/gdjs-harness/runtime/pixi-renderers');

const SIZE = 128;
const NEAR = 0.1;
const FAR = 200.0;
const FOV = 50;
const REQUESTED = Number(process.env.MSAA_SAMPLES || 4);

// Three planes at known view distances, each confined to its own horizontal band of the screen so a
// probe pixel has exactly one possible answer. World extents are derived from the band in NDC, so
// the geometry and the probe cannot drift apart when one of them is edited.
const TAN_HALF = Math.tan((FOV * Math.PI) / 360);
const BANDS = [
  { name: 'near', distance: 10, ndc: [-0.95, -0.38], probeNdc: -0.665 },
  { name: 'mid', distance: 30, ndc: [-0.30, 0.30], probeNdc: 0.0 },
  { name: 'far', distance: 80, ndc: [0.38, 0.95], probeNdc: 0.665 },
];
const PLANES = BANDS.map((b) => {
  const scale = b.distance * TAN_HALF;          // world half-extent at NDC 1.0, aspect 1
  const x0 = b.ndc[0] * scale, x1 = b.ndc[1] * scale;
  return {
    name: b.name, distance: b.distance,
    width: x1 - x0, height: 2 * 0.95 * scale,
    x: (x0 + x1) / 2, z: -b.distance,
    probeX: Math.round((b.probeNdc * 0.5 + 0.5) * SIZE),
  };
});
// A fourth probe on empty background, in the gap between the near and mid bands. Depth must read as
// the far plane; if it reads as anything else the depth texture is not this render's depth at all.
const BACKGROUND_PROBE_X = Math.round((-0.345 * 0.5 + 0.5) * SIZE);
// A window of columns straddling the near plane's right silhouette (NDC -0.38) out into the gap
// before the mid plane starts (NDC -0.30). Interior probes can only detect a depth attachment that
// never resolved at all. They CANNOT detect one that resolves INCORRECTLY, because every sample
// inside a flat plane carries the same depth and any resolve rule returns the same answer. An edge
// is the only place the samples disagree: a correct depth resolve returns the depth of ONE sample,
// never a blend, so every pixel across the silhouette must read either the plane or the background.
// It must stop SHORT of the mid plane's left edge: the control's own guard below rejected a first
// attempt whose window reached two pixels onto that plane, where a perfectly correct depth of 30 is
// neither the near plane nor the background and so reads as a blend.
const EDGE_SCAN = {
  x0: Math.round((-0.38 * 0.5 + 0.5) * SIZE) - 4,
  x1: Math.round((-0.30 * 0.5 + 0.5) * SIZE) - 2,
};

const page = `<canvas id=c></canvas>
<script src="/three.js"></script>
<script src="/ThreeAddons.js"></script>
<script>var gdjs = {};</script>
<script src="/runtime.js"></script>
<script>
const SIZE = ${SIZE}, NEAR = ${NEAR}, FAR = ${FAR}, FOV = ${FOV};
const PLANES = ${JSON.stringify(PLANES)};
const BACKGROUND_PROBE_X = ${BACKGROUND_PROBE_X};
const EDGE_SCAN = ${JSON.stringify(EDGE_SCAN)};

// Packs linear view distance into 16 bits across R and G so an 8-bit readback does not quantise the
// measurement into uselessness: one LSB is FAR/65025, about 3 thousandths of a world unit here.
// B carries the raw window depth for diagnostics.
const DEPTH_READ_FS = [
  'uniform sampler2D tDepth;',
  'uniform float uNear;',
  'uniform float uFar;',
  'varying vec2 vUv;',
  'void main() {',
  '  float d = texture2D(tDepth, vUv).x;',
  '  float ndc = d * 2.0 - 1.0;',
  '  float viewZ = (2.0 * uNear * uFar) / (uFar + uNear - ndc * (uFar - uNear));',
  '  float v = clamp(viewZ / uFar, 0.0, 1.0);',
  '  gl_FragColor = vec4(floor(v * 255.0) / 255.0, fract(v * 255.0), d, 1.0);',
  '}'
].join('\\n');

const DEPTH_READ_VS = [
  'varying vec2 vUv;',
  'void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }'
].join('\\n');

function buildScene() {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x000000);
  for (const p of PLANES) {
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(p.width, p.height),
      new THREE.MeshBasicMaterial({ color: 0xffffff }));
    mesh.position.set(p.x, 0, p.z);
    scene.add(mesh);
  }
  const camera = new THREE.PerspectiveCamera(FOV, 1, NEAR, FAR);
  camera.position.set(0, 0, 0);
  camera.lookAt(0, 0, -1);
  camera.updateMatrixWorld(true);
  return { scene: scene, camera: camera };
}

function probeFramebuffers(renderer, rt) {
  const gl = renderer.getContext();
  const props = renderer.properties.get(rt);
  const out = {};
  const look = function (label, fbo) {
    if (fbo === undefined || fbo === null) { out[label] = null; return; }
    // Through renderer.state, not gl directly: binding behind three's back desynchronises its
    // framebuffer cache and the next setRenderTarget silently skips a bind it thinks is redundant.
    renderer.state.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
    out[label] = {
      status: status,
      complete: status === gl.FRAMEBUFFER_COMPLETE,
      samples: gl.getParameter(gl.SAMPLES),
    };
  };
  look('multisampled', props.__webglMultisampledFramebuffer);
  look('resolve', props.__webglFramebuffer);
  renderer.state.bindFramebuffer(gl.FRAMEBUFFER, null);
  renderer.setRenderTarget(null);
  return out;
}

window.runMsaaProbe = function (samples, targetIndex, sabotage) {
  const canvas = document.getElementById('c');
  canvas.width = SIZE; canvas.height = SIZE;

  const renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: false, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1);
  renderer.setSize(SIZE, SIZE, false);
  renderer.toneMapping = THREE.NoToneMapping;
  const gl = renderer.getContext();

  const result = {
    requested: samples,
    webgl2: renderer.capabilities.isWebGL2 === true,
    maxSamples: gl.getParameter(gl.MAX_SAMPLES),
    gpu: (function () {
      const e = gl.getExtension('WEBGL_debug_renderer_info');
      return e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : 'unknown';
    })(),
    renderToTextureExt: !!gl.getExtension('WEBGL_multisampled_render_to_texture'),
  };

  // The real thing: GDevelop builds the composer exactly this way, and the depth attachment is the
  // shipped code path, not a copy of it.
  const composer = new THREE_ADDONS.EffectComposer(renderer);
  const pipeline = new gdjs.__cinematicPostFX3D.PostProcessorPipeline(renderer);
  pipeline.msaaSamples = samples;
  result.depthAttached = pipeline.ensureComposerDepth(composer);
  // rt1 and rt2 alternate as the scene buffer frame to frame — RenderPass has needsSwap=false and
  // three swapping passes follow it — so a depth attachment that works on only one of them would be
  // a frame-alternating bug, which is harder to see than a constant one.
  const rt = targetIndex === 2 ? composer.renderTarget2 : composer.renderTarget1;
  result.targetIndex = targetIndex === 2 ? 2 : 1;
  // NEGATIVE CONTROL. ensureComposerDepth forces stencilBuffer off whenever it asks for samples,
  // because three then allocates a DEPTH24_STENCIL8 multisampled renderbuffer while the resolve
  // framebuffer carries a DEPTH_COMPONENT24 texture, and blitFramebuffer's depth/stencil copy is
  // only defined when the formats match. Undoing that here — after ensureComposerDepth has disposed
  // the target but before the next bind rebuilds the framebuffer, which is the same window the
  // real assignment uses — is what makes the depth check falsifiable. If this run still produced
  // correct depth, item 3 would be passing for free and would prove nothing.
  if (sabotage === 'stencil') rt.stencilBuffer = true;
  result.sabotage = sabotage || null;
  result.samplesField = rt.samples;
  result.stencilBuffer = rt.stencilBuffer;
  result.hasDepthTexture = !!rt.depthTexture;
  result.rt2Samples = composer.renderTarget2 ? composer.renderTarget2.samples : null;
  result.rt2HasDepthTexture = !!(composer.renderTarget2 && composer.renderTarget2.depthTexture);

  const built = buildScene();
  renderer.setRenderTarget(rt);
  renderer.setClearColor(0x000000, 1);
  renderer.clear(true, true, true);
  renderer.render(built.scene, built.camera);
  renderer.setRenderTarget(null);      // render() has already resolved; this restores the binding

  result.framebuffers = probeFramebuffers(renderer, rt);
  result.glErrorAfterRender = gl.getError();

  // Read the RESOLVED depth texture through a shader, the way GTAO and SSR read it.
  const readTarget = new THREE.WebGLRenderTarget(SIZE, SIZE, {
    minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter,
    format: THREE.RGBAFormat, type: THREE.UnsignedByteType, depthBuffer: false,
  });
  const material = new THREE.ShaderMaterial({
    uniforms: { tDepth: { value: rt.depthTexture }, uNear: { value: NEAR }, uFar: { value: FAR } },
    vertexShader: DEPTH_READ_VS, fragmentShader: DEPTH_READ_FS,
    depthTest: false, depthWrite: false,
  });
  const quadScene = new THREE.Scene();
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
  quad.frustumCulled = false;
  quadScene.add(quad);
  renderer.setRenderTarget(readTarget);
  renderer.render(quadScene, new THREE.Camera());

  const px = new Uint8Array(SIZE * SIZE * 4);
  gl.readPixels(0, 0, SIZE, SIZE, gl.RGBA, gl.UNSIGNED_BYTE, px);
  renderer.setRenderTarget(null);
  result.glErrorAfterReadback = gl.getError();

  // Median of a 3x3 neighbourhood: one stray pixel on a band boundary must not decide the verdict.
  const sampleAt = function (x, y) {
    const vals = [];
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const i = ((y + dy) * SIZE + (x + dx)) * 4;
        vals.push((px[i] + px[i + 1] / 255) / 255 * FAR);
      }
    }
    vals.sort(function (a, b) { return a - b; });
    return vals[4];
  };
  const y = SIZE >> 1;
  result.depth = PLANES.map(function (p) {
    return { name: p.name, expected: p.distance, measured: sampleAt(p.probeX, y) };
  });
  result.backgroundDepth = sampleAt(BACKGROUND_PROBE_X, y);

  // Every pixel across the silhouette, unsmoothed — no 3x3 median here, because a median is exactly
  // what would hide a blended resolve.
  result.edgeScan = [];
  for (let ex = EDGE_SCAN.x0; ex <= EDGE_SCAN.x1; ex++) {
    const ei = (y * SIZE + ex) * 4;
    result.edgeScan.push({ x: ex, depth: (px[ei] + px[ei + 1] / 255) / 255 * FAR });
  }

  // Colour too, so a depth failure can be told apart from "nothing rendered at all".
  const colourTarget = new THREE.WebGLRenderTarget(SIZE, SIZE, {
    minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false });
  const copy = new THREE.ShaderMaterial({
    uniforms: { tDiffuse: { value: rt.texture } },
    vertexShader: DEPTH_READ_VS,
    fragmentShader: 'uniform sampler2D tDiffuse; varying vec2 vUv;' +
      'void main(){ gl_FragColor = vec4(texture2D(tDiffuse, vUv).rgb, 1.0); }',
    depthTest: false, depthWrite: false,
  });
  quad.material = copy;
  renderer.setRenderTarget(colourTarget);
  renderer.render(quadScene, new THREE.Camera());
  const cpx = new Uint8Array(SIZE * SIZE * 4);
  gl.readPixels(0, 0, SIZE, SIZE, gl.RGBA, gl.UNSIGNED_BYTE, cpx);
  renderer.setRenderTarget(null);
  result.colour = PLANES.map(function (p) {
    return { name: p.name, luminance: cpx[(y * SIZE + p.probeX) * 4] };
  });
  result.backgroundLuminance = cpx[(y * SIZE + BACKGROUND_PROBE_X) * 4];

  readTarget.dispose(); colourTarget.dispose();
  composer.renderTarget1.dispose(); composer.renderTarget2.dispose();
  renderer.dispose();
  return result;
};
</script>`;

const server = http.createServer((req, res) => {
  const serve = (file, type) => { res.setHeader('Content-Type', type); res.end(fs.readFileSync(file)); };
  if (req.url === '/three.js') serve(path.join(runtimeDir, 'three.js'), 'text/javascript');
  else if (req.url === '/ThreeAddons.js') serve(path.join(runtimeDir, 'ThreeAddons.js'), 'text/javascript');
  else if (req.url === '/runtime.js') serve(path.join(here, 'CinematicPostFX3D.runtime.js'), 'text/javascript');
  else { res.setHeader('Content-Type', 'text/html'); res.end(page); }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));

const angle = process.env.CHROME_ANGLE || 'swiftshader';
const backend = angle === 'swiftshader'
  ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']
  : ['--use-angle=' + angle, '--enable-gpu-rasterization', '--ignore-gpu-blocklist'];
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'cfx-msaa-'));
const chrome = spawn(process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  ['--headless=new', '--remote-debugging-port=0', '--user-data-dir=' + profile, '--use-gl=angle',
    ...backend, '--no-first-run', '--no-default-browser-check', 'about:blank'],
  { windowsHide: true, stdio: 'ignore' });

let ws;
try {
  let port;
  for (let i = 0; i < 200; i++) {
    try { port = Number(fs.readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0]); break; }
    catch { await new Promise((r) => setTimeout(r, 100)); }
  }
  if (!port) throw new Error('Chrome debugging endpoint unavailable');
  const tabs = await (await fetch('http://127.0.0.1:' + port + '/json')).json();
  ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((r) => { ws.onopen = r; });
  let id = 0; const pending = new Map(); const pageErrors = [];
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(m.error) : p.resolve(m.result); }
    if (m.method === 'Runtime.exceptionThrown') pageErrors.push(m.params.exceptionDetails.text);
  };
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    pending.set(++id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params }));
  });
  await send('Runtime.enable'); await send('Page.enable');
  await send('Page.navigate', { url: 'http://127.0.0.1:' + server.address().port + '/' });
  let ready = false;
  for (let i = 0; i < 200; i++) {
    const r = await send('Runtime.evaluate', { expression: 'typeof window.runMsaaProbe' });
    if (r.result.value === 'function') { ready = true; break; }
    await new Promise((r) => setTimeout(r, 100));
  }
  if (!ready) throw new Error('probe page never became ready: ' + pageErrors.join(' | '));

  const probe = async (samples, targetIndex, sabotage) => {
    const r = await send('Runtime.evaluate', {
      expression: `window.runMsaaProbe(${samples}, ${targetIndex}, ${sabotage || 'null'})`,
      returnByValue: true, awaitPromise: true,
    });
    if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails));
    return r.result.value;
  };

  const control = await probe(0, 1);
  const msaa = await probe(REQUESTED, 1);
  const msaaRt2 = await probe(REQUESTED, 2);
  const sabotaged = await probe(REQUESTED, 1, "'stencil'");

  // A silhouette pixel is only allowed to carry the depth of one of the two surfaces meeting there.
  // Anything in between means the resolve blended samples, which is the failure mode that leaves
  // colour perfect and depth wrong.
  const NEAR_PLANE_DISTANCE = BANDS[0].distance;
  const classifyEdge = (scan) => {
    const out = { plane: 0, background: 0, blended: [], };
    for (const s of scan) {
      if (Math.abs(s.depth - NEAR_PLANE_DISTANCE) / NEAR_PLANE_DISTANCE < 0.02) out.plane++;
      else if (Math.abs(s.depth - FAR) / FAR < 0.02) out.background++;
      else out.blended.push(s);
    }
    return out;
  };

  const report = (r) => {
    console.log(`  requested samples                 ${r.requested}`);
    console.log(`  rt.samples (REQUESTED, not proof) ${r.samplesField}   rt2 ${r.rt2Samples}`);
    console.log(`  depth attached                    ${r.depthAttached}  (rt1 ${r.hasDepthTexture}, rt2 ${r.rt2HasDepthTexture})`);
    for (const key of ['multisampled', 'resolve']) {
      const fb = r.framebuffers[key];
      console.log(`  ${(key + ' FBO').padEnd(33)} ` +
        (fb ? `complete=${fb.complete} status=0x${fb.status.toString(16)} GL_SAMPLES=${fb.samples}`
          : 'not created'));
    }
    console.log(`  gl.getError after render/readback  ${r.glErrorAfterRender} / ${r.glErrorAfterReadback}`);
    for (const d of r.depth) {
      const err = d.measured - d.expected;
      console.log(`  depth ${d.name.padEnd(4)} expected ${String(d.expected).padStart(3)}  measured ` +
        `${d.measured.toFixed(3).padStart(8)}  error ${err >= 0 ? '+' : ''}${err.toFixed(3)}  ` +
        `(${((Math.abs(err) / d.expected) * 100).toFixed(2)}%)`);
    }
    console.log(`  depth background   expected ${FAR}  measured ${r.backgroundDepth.toFixed(3)}`);
    console.log(`  colour at probes                  ${r.colour.map((c) => c.name + '=' + c.luminance).join(' ')} ` +
      `background=${r.backgroundLuminance}`);
    const edge = classifyEdge(r.edgeScan);
    console.log(`  silhouette scan (x ${r.edgeScan[0].x}..${r.edgeScan[r.edgeScan.length - 1].x})  ` +
      `${edge.plane} on the plane, ${edge.background} on the background, ${edge.blended.length} in between` +
      (edge.blended.length ? '  <-- blended resolve: ' +
        edge.blended.map((b) => b.x + ':' + b.depth.toFixed(2)).join(' ') : ''));
  };

  console.log(`GPU: ${control.gpu}  (ANGLE backend: ${angle})`);
  console.log(`WebGL2 ${control.webgl2}, MAX_SAMPLES ${control.maxSamples}, ` +
    `WEBGL_multisampled_render_to_texture ${control.renderToTextureExt}`);
  console.log('');
  console.log('CONTROL — samples 0 (what ships today)');
  report(control);
  console.log('');
  console.log(`MSAA — samples ${REQUESTED}, composer renderTarget1`);
  report(msaa);
  console.log('');
  console.log(`MSAA — samples ${REQUESTED}, composer renderTarget2 (the other half of the ping-pong)`);
  report(msaaRt2);
  console.log('');

  /* ---------------------------------------------------------------- the control must be sound */
  // If the single-sampled path cannot measure depth correctly, nothing the MSAA run reports means
  // anything: a failure would be the measurement's, not multisampling's.
  assert.ok(control.webgl2, 'WebGL2 is required — three cannot multisample a render target without it');
  assert.equal(control.framebuffers.resolve.complete, true, 'control: resolve FBO must be complete');
  assert.equal(control.framebuffers.multisampled, null,
    'control: samples 0 must NOT allocate a multisampled framebuffer');
  assert.equal(control.framebuffers.resolve.samples, 0, 'control: GL_SAMPLES must be 0');
  const TOLERANCE = 0.005;      // 0.5% of distance; 24-bit depth here is good to ~0.005%
  for (const d of control.depth) {
    assert.ok(Math.abs(d.measured - d.expected) / d.expected < TOLERANCE,
      `control: linearized depth at the ${d.name} plane must match its known distance, ` +
      `expected ${d.expected} got ${d.measured.toFixed(3)}`);
  }
  assert.ok(Math.abs(control.backgroundDepth - FAR) / FAR < TOLERANCE,
    `control: background depth must read as the far plane, got ${control.backgroundDepth.toFixed(3)}`);
  // The discrimination check. If a WRONG linearization also landed inside the tolerance, passing it
  // would prove nothing — so assert that a plausible wrong answer (raw window depth mistaken for a
  // linear one) is separated from the right one by far more than the tolerance.
  for (const d of control.depth) {
    const dNdc = (FAR + NEAR) / (FAR - NEAR) - (2 * FAR * NEAR) / ((FAR - NEAR) * d.expected);
    const wrong = ((dNdc + 1) / 2) * FAR;
    assert.ok(Math.abs(wrong - d.expected) / d.expected > TOLERANCE * 10,
      `the ${d.name} probe must separate correct linearization from a wrong one by a wide margin`);
  }
  assert.ok(control.colour.every((c) => c.luminance > 200),
    'control: all three planes must actually be drawn');
  const controlEdge = classifyEdge(control.edgeScan);
  assert.ok(controlEdge.plane > 0 && controlEdge.background > 0,
    "control: the silhouette scan window must actually straddle the near plane edge — " +
    `got ${controlEdge.plane} plane and ${controlEdge.background} background pixels`);
  assert.equal(controlEdge.blended.length, 0,
    'control: a single-sampled depth buffer cannot produce an in-between depth, so if this fails ' +
    'the edge classifier itself is wrong and the MSAA edge result means nothing');

  /* ----------------------------------------------------------------- section 7, items 1, 2, 3 */
  const notes = [];

  // 1. framebuffer completeness
  const msFb = msaa.framebuffers.multisampled;
  const resolveFb = msaa.framebuffers.resolve;
  const item1 = !!(msFb && msFb.complete && resolveFb && resolveFb.complete);
  if (!msFb) notes.push('three allocated no multisampled framebuffer at all');
  else if (!msFb.complete) notes.push(`multisampled FBO incomplete (0x${msFb.status.toString(16)})`);
  if (resolveFb && !resolveFb.complete) notes.push(`resolve FBO incomplete (0x${resolveFb.status.toString(16)})`);

  // 2. allocated sample count, from the driver, on the bound framebuffer
  const allocated = msFb ? msFb.samples : 0;
  const item2 = allocated >= 2;
  if (!item2) notes.push(`GL_SAMPLES on the bound framebuffer is ${allocated} — ` +
    'multisampling is not enabled regardless of what rt.samples says');

  // 3. resolved depth correctness
  const depthErrors = msaa.depth.map((d) => ({
    name: d.name, expected: d.expected, measured: d.measured,
    error: Math.abs(d.measured - d.expected) / d.expected,
  }));
  const backgroundError = Math.abs(msaa.backgroundDepth - FAR) / FAR;
  const edge = classifyEdge(msaa.edgeScan);
  const rt2Errors = msaaRt2.depth.map((d) => Math.abs(d.measured - d.expected) / d.expected);
  const item3 = depthErrors.every((d) => d.error < TOLERANCE) && backgroundError < TOLERANCE &&
    edge.blended.length === 0 && edge.plane > 0 && edge.background > 0 &&
    rt2Errors.every((e) => e < TOLERANCE);
  for (const d of depthErrors) {
    if (d.error >= TOLERANCE) notes.push(
      `resolved depth at the ${d.name} plane is ${d.measured.toFixed(3)} against a known ${d.expected} ` +
      `(${(d.error * 100).toFixed(1)}% off)`);
  }
  if (backgroundError >= TOLERANCE) notes.push(
    `resolved background depth is ${msaa.backgroundDepth.toFixed(3)} against a known ${FAR}`);
  if (edge.blended.length) notes.push(
    `${edge.blended.length} silhouette pixels resolved to a depth no surface occupies — ` +
    'the depth resolve is blending samples, not selecting one');
  if (!edge.plane || !edge.background) notes.push(
    'the silhouette scan window did not straddle an edge, so it proved nothing about the resolve rule');
  rt2Errors.forEach((e, i) => {
    if (e >= TOLERANCE) notes.push(`renderTarget2 depth at the ${msaaRt2.depth[i].name} plane is ` +
      `${msaaRt2.depth[i].measured.toFixed(3)} against a known ${msaaRt2.depth[i].expected}`);
  });
  const colourOk = msaa.colour.every((c) => c.luminance > 200);

  /* ------------------------------------------------- the depth check must be able to fail ---- */
  // Section 7 item 3 is the gate. A gate that cannot fail is not a gate. This run differs from the
  // MSAA run by one property, the one ensureComposerDepth sets, so if its depth still came back
  // correct then item 3 above passed for reasons having nothing to do with the code under test.
  const sabotageEdge = classifyEdge(sabotaged.edgeScan);
  const sabotageDetected =
    !(sabotaged.framebuffers.multisampled && sabotaged.framebuffers.multisampled.complete) ||
    !(sabotaged.framebuffers.resolve && sabotaged.framebuffers.resolve.complete) ||
    sabotaged.glErrorAfterRender !== 0 ||
    sabotaged.depth.some((d) => Math.abs(d.measured - d.expected) / d.expected >= TOLERANCE) ||
    Math.abs(sabotaged.backgroundDepth - FAR) / FAR >= TOLERANCE ||
    sabotageEdge.blended.length > 0;

  console.log(`FALSIFIABILITY — samples ${REQUESTED} with stencilBuffer forced back on`);
  report(sabotaged);
  console.log(`  detected as broken                ${sabotageDetected ? 'YES' : 'NO'}`);
  console.log('');
  assert.ok(sabotageDetected,
    'the depth check must REJECT a render whose multisampled depth attachment is mismatched with ' +
    'its resolve target. It did not, so item 3 cannot be distinguishing a correct resolve from an ' +
    'incorrect one and its PASS above is worthless.');

  console.log('SECTION 7 VERDICT');
  console.log(`  1. framebuffers complete            ${item1 ? 'PASS' : 'FAIL'}`);
  console.log(`  2. GL_SAMPLES allocated             ${item2 ? 'PASS' : 'FAIL'} (${allocated} of ${REQUESTED} requested)`);
  console.log(`  3. resolved depth correct           ${item3 ? 'PASS' : 'FAIL'}`);
  console.log(`     colour renders regardless        ${colourOk ? 'yes' : 'no'}` +
    (colourOk && !item3 ? '   <-- exactly the failure colour cannot reveal' : ''));
  for (const n of notes) console.log(`     note: ${n}`);

  // Raw output goes to the temp directory, not next to the source: the conclusions live in the
  // plan's section 7.9 and the run is repeatable, so a results file in the repo would just be
  // untracked noise that the next person has to decide what to do with.
  const dump = path.join(os.tmpdir(), 'msaa-spike-' + angle + '.json');
  fs.writeFileSync(dump,
    JSON.stringify({ angle, control, msaa, msaaRt2, sabotaged,
      verdict: { item1, item2, item3, allocated, notes } }, null, 2));
  console.log(`  raw results written to ${dump}`);

  if (!(item1 && item2 && item3)) {
    console.log('');
    console.log('Section 7 items 1-3 did not all pass on this backend. Per section 7 this is a');
    console.log('legitimate termination: record the negative result rather than working around it.');
    process.exitCode = 1;
  }
} finally {
  if (ws) ws.close();
  chrome.kill();
  server.close();
}
