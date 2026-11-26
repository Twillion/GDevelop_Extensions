// The §0.1 render-target budget and §7.9's MSAA guard.
//
// TWO HALVES, and the second is the one that can actually catch something.
//
//   1. Node: the guard's decisions at fixed resolutions. Cheap, and it pins the behaviour §7.9
//      specifies — step down rather than refuse, never grant more than was asked for.
//   2. WebGL: the ESTIMATE against what the pipeline REALLY ALLOCATED after a real frame.
//
// Half 1 alone would be worthless. It would assert that arithmetic written in this file agrees
// with arithmetic written in the runtime, which it will, forever, including on the day someone adds
// a render target to executeCompositing and forgets to account for it. Only half 2 notices that —
// it walks the targets the pipeline actually built and sums their real width, height, type and
// depth buffer. An estimate that drifts LOW is the dangerous direction, because it grants
// multisampling the budget cannot pay for, so that is the direction asserted hardest.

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
const MB = 1048576;

const page = `<canvas id=c></canvas>
<script src="/three.js"></script>
<script src="/ThreeAddons.js"></script>
<script>var gdjs = {};</script>
<script src="/runtime.js"></script>
<script>
const API = () => gdjs.__cinematicPostFX3D;

/** Pure-arithmetic half, run in the page so it is the SHIPPED functions being measured. */
window.grant = function (w, h, settings, requested) {
  return API().__grantMsaaSamples(w, h, settings, requested);
};
window.estimate = function (w, h, settings) {
  return {
    pipeline: API().__pipelineTargetBytes(w, h, settings),
    pair0: API().__composerPairBytes(w, h, 0),
    pair4: API().__composerPairBytes(w, h, 4),
    ceiling: API().__MEMORY_CEILING_BYTES,
  };
};

/**
 * Render one real frame with these settings, then measure what actually got allocated.
 * Not a prediction of what would be allocated — a walk over the objects that exist.
 */
window.measure = function (size, settings) {
  const canvas = document.getElementById('c');
  canvas.width = size; canvas.height = size;
  const renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: false });
  renderer.setPixelRatio(1);
  renderer.setSize(size, size, false);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x101418);
  scene.add(new THREE.AmbientLight(0xffffff, 0.6));
  const light = new THREE.PointLight(0xffffff, 5e5, 4000, 2);
  light.position.set(80, 120, 140);
  scene.add(light);
  // Something reflective and something to occlude, so the SSR and GTAO passes are not skipped for
  // want of content and then reported as costing nothing.
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(1200, 1200),
    new THREE.MeshStandardMaterial({ color: 0x8a9099, roughness: 0.1, metalness: 0.9 }));
  floor.rotation.x = -Math.PI / 2; floor.position.y = -120;
  scene.add(floor);
  const box = new THREE.Mesh(new THREE.BoxGeometry(160, 160, 160),
    new THREE.MeshStandardMaterial({ color: 0xccaa88, roughness: 0.7 }));
  scene.add(box);
  const camera = new THREE.PerspectiveCamera(50, 1, 1, 3000);
  camera.position.set(0, 90, 420);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld(true);

  const composer = new THREE_ADDONS.EffectComposer(renderer);
  const pipeline = new (API().PostProcessorPipeline)(renderer);
  Object.keys(settings).forEach((k) => { pipeline.settings[k] = settings[k]; });
  pipeline.activeBehavior = { __test: true };
  const pass = new (API().CinematicPostFXPass)(pipeline);
  pass._layerRenderer = {
    getThreeEffectComposer: () => composer,
    getThreeCamera: () => camera,
    getThreeGroup: () => scene,
  };
  pipeline.ensureComposerDepth(composer);
  composer.addPass(new THREE_ADDONS.RenderPass(scene, camera));
  composer.addPass(pass);
  composer.addPass(new THREE_ADDONS.OutputPass());
  composer.render(0.016);
  composer.render(0.016);

  // Bytes per pixel from the target's ACTUAL type, not from what the settings implied.
  const bytesOf = (rt) => {
    if (!rt) return 0;
    const half = rt.texture && rt.texture.type === THREE.HalfFloatType;
    const colour = half ? 8 : 4;
    const depth = rt.depthBuffer ? 4 : 0;
    return rt.width * rt.height * (colour + depth);
  };

  const named = ['gtaoTarget', 'gtaoBlurTarget', 'ssrTarget', 'ssrBlurTarget', 'ssrMaskTarget',
    'mergeTarget', 'streakTarget', 'dofTarget'];
  const present = {};
  let actual = 0;
  named.forEach((n) => {
    if (pipeline[n]) { present[n] = [pipeline[n].width, pipeline[n].height]; actual += bytesOf(pipeline[n]); }
  });
  (pipeline.bloomDownTargets || []).forEach((t) => { actual += bytesOf(t); });
  (pipeline.bloomUpTargets || []).forEach((t) => { actual += bytesOf(t); });
  const bloomLevels = (pipeline.bloomDownTargets || []).length;

  const estimated = API().__pipelineTargetBytes(size, size, pipeline.settings);
  const gl = renderer.getContext();
  const glError = gl.getError();

  pipeline.dispose();
  composer.renderTarget1.dispose(); composer.renderTarget2.dispose();
  renderer.dispose();
  return { actual, estimated, present, bloomLevels, glError, depthAttached: pipeline.depthAttached };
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
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'cfx-budget-'));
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
    const r = await send('Runtime.evaluate', { expression: 'typeof window.measure' });
    if (r.result.value === 'function') { ready = true; break; }
    await new Promise((r) => setTimeout(r, 100));
  }
  if (!ready) throw new Error('budget page never became ready: ' + pageErrors.join(' | '));
  const call = async (expr) => {
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails));
    return r.result.value;
  };

  /* ================================================================ 1. The guard's decisions === */
  // Everything on, which is the case that matters: a budget guard that only holds for a bare
  // pipeline is a guard for the configuration nobody ships.
  const HEAVY = {
    enableGTAO: true, gtaoIntensity: 1.0, enableSSR: true, ssrIntensity: 0.6,
    ssrSurfaces: 'MaterialBased', enableBloom: true, anamorphicFlares: 0.3,
    enableDOF: true, effectQuality: 'Half',
  };

  console.log('SECTION 0.1 BUDGET — 128 MB of render targets, everything enabled');
  console.log('  res          own passes   +pair@0x   +pair@4x     guard grants (asked 4x)');
  const rows = [[1280, 720], [1920, 1080]];
  const grants = {};
  for (const [w, h] of rows) {
    const est = await call(`window.estimate(${w}, ${h}, ${JSON.stringify(HEAVY)})`);
    const g = await call(`window.grant(${w}, ${h}, ${JSON.stringify(HEAVY)}, 4)`);
    grants[`${w}x${h}`] = g;
    console.log(`  ${String(w + 'x' + h).padEnd(12)} ` +
      `${(est.pipeline / MB).toFixed(1).padStart(7)} MB ` +
      `${((est.pipeline + est.pair0) / MB).toFixed(1).padStart(9)} MB ` +
      `${((est.pipeline + est.pair4) / MB).toFixed(1).padStart(9)} MB ` +
      `${String(g.granted + 'x').padStart(14)}` +
      (g.steppedDown ? '  (stepped down)' : ''));
  }

  // §7.9's arithmetic, now enforced rather than recorded: 4x does not fit at 1080p.
  assert.equal(grants['1920x1080'].granted, 0,
    'at 1080p with every pass on, the guard must refuse multisampling entirely — §7.9 measured the ' +
    `ping-pong pair alone at 237 MB against a 128 MB ceiling, but the guard granted ` +
    `${grants['1920x1080'].granted}x`);
  assert.equal(grants['1920x1080'].steppedDown, true, 'and it must report that it stepped down');

  // A guard that only ever says no is not a guard, it is a disable switch. It has to grant
  // something where something genuinely fits.
  const light720 = await call(`window.grant(1280, 720, ${JSON.stringify({ effectQuality: 'Half' })}, 4)`);
  console.log(`  1280x720, no passes enabled, asked 4x  ->  ${light720.granted}x ` +
    `(${(light720.totalBytes / MB).toFixed(1)} MB of ${(light720.ceilingBytes / MB).toFixed(0)} MB)`);
  assert.ok(light720.granted >= 2,
    'with no post passes enabled at 720p there is room for multisampling; a guard that refuses ' +
    `here is refusing everything. It granted ${light720.granted}x.`);

  // Never more than asked for, at any resolution. A guard that "helpfully" upgrades a request is
  // spending budget the caller did not ask to spend.
  for (const [w, h] of rows.concat([[320, 240]])) {
    for (const asked of [0, 2, 4, 8]) {
      const g = await call(`window.grant(${w}, ${h}, ${JSON.stringify(HEAVY)}, ${asked})`);
      assert.ok(g.granted <= asked,
        `asked for ${asked}x at ${w}x${h} and the guard granted ${g.granted}x — it must never ` +
        'grant more than was requested');
      assert.ok([0, 2, 4, 8].includes(g.granted), `granted ${g.granted}, which is not a sample count`);
    }
  }
  console.log('  never grants more than requested: holds at every resolution and request tested');

  /* ====================================================== 2. The estimate vs reality (WebGL) === */
  console.log('');
  console.log('ESTIMATE vs WHAT WAS ACTUALLY ALLOCATED, after a real frame');
  const CASES = [
    { label: 'GTAO only', settings: { enableGTAO: true, gtaoIntensity: 1.0, effectQuality: 'Half' } },
    { label: 'SSR only', settings: { enableSSR: true, ssrIntensity: 0.6, ssrSurfaces: 'MaterialBased', effectQuality: 'Half' } },
    { label: 'bloom + streaks', settings: { enableBloom: true, anamorphicFlares: 0.3 } },
    { label: 'DOF + GTAO + SSR', settings: { enableDOF: true, enableGTAO: true, gtaoIntensity: 1.0, enableSSR: true, ssrIntensity: 0.6, ssrSurfaces: 'MaterialBased', effectQuality: 'Half' } },
    { label: 'everything', settings: HEAVY },
  ];
  const SIZE = 256;
  for (const c of CASES) {
    const m = await call(`window.measure(${SIZE}, ${JSON.stringify(c.settings)})`);
    const drift = m.estimated - m.actual;
    console.log(`  ${c.label.padEnd(18)} actual ${(m.actual / 1024).toFixed(0).padStart(6)} KB   ` +
      `estimated ${(m.estimated / 1024).toFixed(0).padStart(6)} KB   ` +
      `drift ${(drift >= 0 ? '+' : '') + (drift / 1024).toFixed(0)} KB   ` +
      `[${Object.keys(m.present).join(' ') || 'none'}${m.bloomLevels ? ' bloom x' + m.bloomLevels : ''}]`);
    assert.equal(m.glError, 0, `${c.label}: GL error ${m.glError}`);
    assert.ok(m.actual > 0, `${c.label}: nothing was allocated, so this case measures nothing`);
    assert.ok(drift >= 0,
      `${c.label}: the estimate is ${(-drift / 1024).toFixed(0)} KB BELOW what was actually ` +
      'allocated. Underestimating is the dangerous direction — the guard would grant multisampling ' +
      'the budget cannot pay for. A render target was probably added to executeCompositing without ' +
      'being added to pipelineTargetBytes.');
    assert.ok(drift <= m.actual * 0.02,
      `${c.label}: the estimate is ${(drift / 1024).toFixed(0)} KB above reality, more than 2%. ` +
      'Overestimating refuses multisampling that would have fitted.');
  }

  console.log('');
  console.log('The budget accounting matches what the pipeline really allocates in every');
  console.log('configuration tested, and §7.9\'s guard enforces the 128 MB ceiling: 4x is refused');
  console.log('at 1080p with the passes on, and granted at 720p where it fits.');
} finally {
  if (ws) ws.close();
  chrome.kill();
  server.close();
}
