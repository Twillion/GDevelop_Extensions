/** Current installed GDevelop adapter + real r185 shaders, in an isolated hidden browser. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const installed = process.env.GDJS_RUNTIME || 'C:/Users/chris/AppData/Local/Programs/GDevelop/resources/GDJS/Runtime';
const ext = JSON.parse(fs.readFileSync(path.join(here, 'CinematicPostFX3D.json'), 'utf8'));
const runtime = fs.readFileSync(path.join(here, 'CinematicPostFX3D.runtime.js'), 'utf8');
assert.ok(ext.eventsBasedBehaviors[0].eventsFunctions.find(f => f.name === 'onCreated').events[0].inlineCode.includes(runtime.trim()), 'Rebuild the extension before testing');

function run() {
  const T = THREE, FX = gdjs.__cinematicPostFX3D, checks = [], shaderErrors = [];
  const ok = (condition, label) => { checks.push(label); if (!condition) throw Error(label); };
  const renderer = new T.WebGLRenderer({ antialias: false, preserveDrawingBuffer: true });
  renderer.setSize(128, 96); renderer.toneMapping = T.NoToneMapping;
  renderer.debug.onShaderError = (gl, program, vs, fs) => shaderErrors.push([gl.getProgramInfoLog(program), gl.getShaderInfoLog(vs), gl.getShaderInfoLog(fs)].join('\n'));
  const scene = new T.Scene(), group = new T.Group(); scene.add(group);
  scene.background = new T.Color(0x202020);
  const camera = new T.PerspectiveCamera(50, 128 / 96, .01, 50);
  camera.position.set(3, 2.5, 6); camera.lookAt(0, .5, 0); camera.updateMatrixWorld(true);
  group.add(new T.AmbientLight(0xffffff, 2));
  const light = new T.DirectionalLight(0xffffff, 3); light.position.set(2, 5, 3); group.add(light);
  const ground = new T.Mesh(new T.PlaneGeometry(16, 16), new T.MeshStandardMaterial({ color: 0x999999, roughness: .06, metalness: .9 }));
  ground.rotation.x = -Math.PI / 2; group.add(ground);
  const cube = new T.Mesh(new T.BoxGeometry(1, 1.5, 1), new T.MeshStandardMaterial({ color: 0xe02010, roughness: .8 }));
  cube.position.set(0, .75, 0); group.add(cube);
  const glow = new T.Mesh(new T.SphereGeometry(.18, 16, 12), new T.MeshBasicMaterial({ color: new T.Color(8, 4, .1) }));
  glow.position.set(-1, 1, 0); group.add(glow);
  let scale = .01;
  const runtimeScene = {
    getGame: () => ({ getRenderer: () => ({ getThreeRenderer: () => renderer }) }),
    getScene() { return this; }, getRenderer3DInverseWorldScale: () => scale,
    getLayer: name => ({ getRenderer: () => layers[name || ''] }), hasLayer: name => !!layers[name || ''],
  };
  const layers = {};
  const makeLayer = () => {
    // Actual installed methods, with the fields its constructor normally initializes.
    const lr = Object.create(gdjs.LayerPixiRenderer.prototype);
    lr._threeScene = scene; lr._threeGroup = group; lr._threeCamera = camera;
    lr._layer = { getRendererEffects: () => ({}) };
    lr._threeEffectComposer = new THREE_ADDONS.EffectComposer(renderer, new T.WebGLRenderTarget(128, 96, { type: T.HalfFloatType, stencilBuffer: true }));
    lr._threeRenderPass = new THREE_ADDONS.RenderPass(scene, camera);
    lr._threeFinalPasses = [new THREE_ADDONS.OutputPass()]; lr._postProcessingPasses = [];
    lr._sceneDepthTextureUsersCount = 0; lr._sceneDepthRenderPass = null; lr._customRenderPass = null; lr._renderTargetSamples = 4;
    lr._threeEffectComposer.addPass(lr._threeRenderPass);
    lr._threeEffectComposer.addPass(lr._threeFinalPasses[0]);
    return lr;
  };
  layers[''] = makeLayer(); layers.Other = makeLayer(); const lr = layers[''];
  const props = { ...FX.DEFAULT_SETTINGS, preset: 'Custom' };
  const behavior = { _getPreset: () => 'Custom' };
  // The generated property getters retain GDevelop units throughout serialization.
  const propertyNames = { targetLayer:'TargetLayer', enableGTAO:'EnableGTAO', enableSSR:'EnableSSR', enableDOF:'EnableDOF', enableBloom:'EnableBloom', enableMotionBlur:'EnableMotionBlur', gtaoRadius:'GTAORadius', gtaoIntensity:'GTAOIntensity', gtaoMultiBounce:'GTAOMultiBounce', ssrMaxDistance:'SSRMaxDistance', ssrIntensity:'SSRIntensity', ssrSurfaces:'SSRSurfaces', manualFocusDistance:'ManualFocusDistance', autofocus:'Autofocus', toneMapping:'ToneMapping', chromaticAberration:'ChromaticAberration', anamorphicFlares:'AnamorphicFlares' };
  for (const [key, name] of Object.entries(propertyNames)) { behavior['_get' + name] = () => props[key]; behavior['_set' + name] = value => props[key] = value; }
  FX.registerBehavior(runtimeScene, {}, behavior);
  behavior._getMasterIntensity = () => props.masterIntensity;
  const pipeline = behavior.__cinematicPipeline;
  const composer = lr.getThreeEffectComposer();
  const tick = () => { FX.syncBehaviorProperties(runtimeScene, {}, behavior); FX.stepBehavior(runtimeScene, {}, behavior); };
  const draw = () => { tick(); composer.render(.016); const px = new Uint8Array(128 * 96 * 4); renderer.getContext().readPixels(0, 0, 128, 96, renderer.getContext().RGBA, renderer.getContext().UNSIGNED_BYTE, px); return px; };
  const difference = (a, b) => a.reduce((sum, v, i) => sum + (i % 4 === 3 ? 0 : Math.abs(v - b[i])), 0) / (a.length * .75);
  props.toneMapping = 'Linear'; props.enableGTAO = props.enableSSR = props.enableDOF = props.enableBloom = props.enableMotionBlur = false; props.chromaticAberration = 0;
  const baseline = draw();
  ok(lr._sceneDepthTextureUsersCount === 1, 'one shared-depth registration');
  ok(!composer.renderTarget1.depthTexture && !composer.renderTarget2.depthTexture, 'composer targets remain owned by GDevelop');
  ok(lr.getSceneDepthTexture() && FX.isDepthAvailable(runtimeScene, behavior), 'native SceneDepthRenderPass supplies depth');
  props.enableGTAO = true; draw();
  ok(pipeline.gtaoMaterial.uniforms.tDepth.value === lr.getSceneDepthTexture(), 'GTAO reads native depth rather than composer depth');
  ok(pipeline.gtaoMaterial.uniforms.uRadius.value === .5, '50 scene-unit AO radius becomes 0.5 renderer units');
  ok(difference(baseline, draw()) > .05, 'AO visibly changes the frame');
  props.enableGTAO = false; props.enableSSR = true; draw();
  ok(pipeline.ssrMaterial.uniforms.uMaxDistance.value === 4, '400 scene-unit reflection reach becomes 4 renderer units');
  ok(difference(baseline, draw()) > .01, 'SSR visibly changes reflective surfaces');
  props.enableSSR = false; props.enableDOF = true; props.autofocus = false; props.manualFocusDistance = 200; draw();
  ok(pipeline.dofMaterial.uniforms.uFocusDistance.value === 2, '200 scene-unit manual focus becomes 2 renderer units');
  ok(difference(baseline, draw()) > .1, 'DOF visibly changes out-of-focus geometry');
  props.enableSSR = props.enableGTAO = props.enableBloom = true; props.masterIntensity = 0;
  ok(difference(baseline, draw()) < .01, 'master intensity zero bypasses DOF, merged AO/reflections, bloom and tone mapping');
  props.masterIntensity = 1; props.enableSSR = props.enableGTAO = false;
  props.enableDOF = false; props.enableBloom = true; draw();
  ok(difference(baseline, draw()) > .1, 'bloom visibly changes HDR highlights');
  props.enableBloom = false;
  const toneDeltas = {};
  for (const mode of ['ACESFilmic', 'Reinhard', 'Cineon']) { props.toneMapping = mode; toneDeltas[mode] = difference(baseline, draw()); ok(toneDeltas[mode] > .1, mode + ' tone curve changes pixels'); }
  props.toneMapping = 'Linear'; props.chromaticAberration = .02;
  ok(difference(baseline, draw()) > .01, 'chromatic aberration visibly changes coloured edges');
  props.chromaticAberration = 0; props.enableMotionBlur = true;
  draw(); camera.position.x += .1; camera.updateMatrixWorld(true); const moving = draw();
  props.enableMotionBlur = false; const still = draw();
  ok(difference(moving, still) > .01, 'camera motion blur changes moving-frame pixels');
  // Focus conversion uses real raycasting; hidden parents must not steal focus.
  camera.position.set(0, .75, 6); camera.lookAt(0, .75, 0); camera.updateMatrixWorld(true);
  props.enableDOF = true; props.autofocus = true; props.manualFocusDistance = 700;
  for (let i = 0; i < 90; i++) draw();
  ok(Math.abs(FX.getCurrentFocusDistance(runtimeScene, behavior) - 550) < 1, 'autofocus expression returns scene units');
  ok(Math.abs(pipeline.dofMaterial.uniforms.uFocusDistance.value - 5.5) < .01, 'autofocus shader receives renderer units');
  const hidden = new T.Group(); hidden.visible = false; group.add(hidden);
  const near = cube.clone(); near.position.set(0, .75, 3); hidden.add(near);
  draw(); draw(); draw();
  ok(Math.abs(pipeline.autofocusHitDistance - 550) < 1, 'hidden parent is excluded from autofocus');
  scale = .02; props.autofocus = false; props.manualFocusDistance = 200; props.enableGTAO = props.enableSSR = true; draw();
  ok(pipeline.gtaoMaterial.uniforms.uRadius.value === 1 && pipeline.ssrMaterial.uniforms.uMaxDistance.value === 8 && pipeline.dofMaterial.uniforms.uFocusDistance.value === 4, 'world-scale changes are read every frame');
  scale = .01;
  // A custom native AO scene pass provides its own beauty depth, not the composer depth.
  const nativeAO = new THREE_ADDONS.N8AOPass(scene, camera, 128, 96);
  nativeAO.configuration.halfRes = true; nativeAO.configuration.gammaCorrection = false;
  nativeAO.configuration.accumulate = false; nativeAO.configuration.stencil = true;
  lr.setCustomRenderPass(nativeAO); draw();
  ok(pipeline.gtaoMaterial.uniforms.tDepth.value === nativeAO.beautyRenderTarget.depthTexture, 'native N8AO depth remains compatible');
  lr.setCustomRenderPass(null);
  // Multi-material reflectivity mask, alpha cutouts, and state restoration at actual pixels.
  const maskCamera = new T.OrthographicCamera(-2, 2, 1.5, -1.5, .1, 20); maskCamera.position.z = 5;
  const maskGroup = new T.Group();
  const shiny = new T.MeshStandardMaterial({ roughness: 0, metalness: 1 });
  const rough = new T.MeshStandardMaterial({ roughness: 1 });
  const box = new T.Mesh(new T.BoxGeometry(2, 2, 1), [rough, rough, rough, rough, shiny, rough]); maskGroup.add(box); maskGroup.updateMatrixWorld(true);
  pipeline._rt('ssrMaskTarget', 128, 96, false, true);
  renderer.setClearColor(0x123456, .3); const sentinel = new T.WebGLRenderTarget(8, 8); renderer.setRenderTarget(sentinel);
  const originals = box.material;
  pipeline.renderReflectivityMask(renderer, maskGroup, maskCamera);
  const readMask = (x, y) => { const p = new Uint8Array(4); renderer.readRenderTargetPixels(pipeline.ssrMaskTarget, x, y, 1, 1, p); return p; };
  ok(readMask(64, 48)[0] > 250 && readMask(64, 48)[1] < 2, 'multi-material box encodes reflectivity, not albedo');
  ok(box.material === originals, 'multi-material array restored by identity');
  ok(renderer.getRenderTarget() === sentinel && renderer.getClearColor(new T.Color()).getHex() === 0x123456 && renderer.getClearAlpha() === .3, 'reflection mask restores render target and full clear colour');
  const actualRender = renderer.render; renderer.render = () => { throw Error('injected mask render failure'); };
  try { pipeline.renderReflectivityMask(renderer, maskGroup, maskCamera); } catch (e) { if (e.message !== 'injected mask render failure') throw e; } finally { renderer.render = actualRender; }
  ok(box.material === originals && renderer.getRenderTarget() === sentinel && renderer.getClearColor(new T.Color()).getHex() === 0x123456, 'mask failure also restores materials, target, and clear colour');
  const tex = new T.DataTexture(new Uint8Array([0, 255, 0, 0, 0, 255, 0, 255]), 2, 1);
  tex.needsUpdate = true; tex.magFilter = tex.minFilter = T.NearestFilter;
  shiny.map = tex; shiny.alphaTest = .5; shiny.needsUpdate = true;
  pipeline.renderReflectivityMask(renderer, maskGroup, maskCamera);
  ok(readMask(48, 48)[0] === 0 && readMask(80, 48)[0] > 250, 'cutout alpha is retained without tinting the encoded reflectivity');
  maskGroup.remove(box); pipeline.renderReflectivityMask(renderer, maskGroup, maskCamera);
  ok(pipeline._maskMaterialList.length === 0, 'detached models release cached mask materials and texture references');
  scene.background = null; props.enableSSR = props.enableGTAO = props.enableDOF = false;
  draw(); draw(); ok(scene.background === null, 'transparent layer background remains untouched');
  // Resizing uses the composer resolution even when it differs from the canvas.
  composer.setSize(80, 60); tick(); composer.render(.016);
  ok(pipeline._w === 80 && pipeline._h === 60 && lr.getSceneDepthTexture().image.width === 80, 'composer resize keeps native depth and effect buffers aligned');
  const getDepth = lr.getSceneDepthTexture; lr.getSceneDepthTexture = () => null;
  props.enableGTAO = props.enableSSR = props.enableDOF = true; tick(); composer.render(.016);
  ok(!FX.isDepthAvailable(runtimeScene, behavior) && pipeline.compositeMaterial.uniforms.uEnableGTAO.value === 0 && pipeline.compositeMaterial.uniforms.uEnableSSR.value === 0 && pipeline.compositeMaterial.uniforms.uEnableMotionBlur.value === 0, 'missing native depth safely skips all depth effects');
  lr.getSceneDepthTexture = getDepth;
  // Simulate replacing the composer while the layer keeps its registration list.
  const rebuilt = new THREE_ADDONS.EffectComposer(renderer, new T.WebGLRenderTarget(80, 60, { type: T.HalfFloatType, stencilBuffer: true }));
  rebuilt.addPass(lr._threeRenderPass); rebuilt.addPass(lr._threeFinalPasses[0]); lr._threeEffectComposer = rebuilt;
  tick();
  ok(rebuilt.passes.includes(pipeline.customPass) && lr._postProcessingPasses.length === 1 && lr._sceneDepthTextureUsersCount === 1, 'composer replacement repairs pass order without duplicate registrations');
  // A second behavior must not move the active owner's pass to its own target layer.
  FX.registerBehavior(runtimeScene, {}, { _getTargetLayer: () => 'Other', _getPreset: () => 'Custom' });
  ok(pipeline.targetLayerRenderer === lr && layers.Other._sceneDepthTextureUsersCount === 0, 'ignored instance cannot hijack layer or depth registration');
  for (let i = 0; i < 5; i++) tick();
  ok(lr._sceneDepthTextureUsersCount === 1, 'repeated updates do not multiply depth registrations');
  props.targetLayer = 'Other'; tick();
  ok(lr._sceneDepthTextureUsersCount === 0 && layers.Other._sceneDepthTextureUsersCount === 1, 'layer switching transfers depth ownership exactly once');
  FX.destroyBehavior(runtimeScene, behavior);
  ok(layers.Other._sceneDepthTextureUsersCount === 0 && !renderer.__cinematicPostProcessor, 'destroy releases shared depth and the pipeline');
  ok(shaderErrors.length === 0, 'all actual shader permutations compile');
  ok(renderer.getContext().getError() === 0, 'no GL errors');
  renderer.setRenderTarget(null); sentinel.dispose(); nativeAO.dispose(); composer.dispose();
  for (const layer of Object.values(layers)) { layer._sceneDepthRenderPass?.dispose(); layer._threeEffectComposer.dispose(); }
  renderer.dispose();
  return { revision: T.REVISION, checks: checks.length, labels: checks, toneDeltas, shaderErrors };
}
const routes = { '/three.js': path.join(installed, 'pixi-renderers/three.js'), '/addons.js': path.join(installed, 'pixi-renderers/ThreeAddons.js'), '/layer.js': path.join(installed, 'pixi-renderers/layer-pixi-renderer.js'), '/extension.js': path.join(here, 'CinematicPostFX3D.runtime.js') };
const page = `<script src="/three.js"></script><script src="/addons.js"></script><script>var gdjs={Logger:class{warn(){} error(){}}};</script><script src="/layer.js"></script><script src="/extension.js"></script><script>window.run=${run.toString()};</script>`;
const server = http.createServer((req, res) => { if (req.url === '/') { res.setHeader('Content-Type', 'text/html'); res.end(page); } else if (routes[req.url]) { res.setHeader('Content-Type', 'text/javascript'); res.end(fs.readFileSync(routes[req.url])); } else { res.statusCode = 204; res.end(); } });
await new Promise(r => server.listen(0, '127.0.0.1', r));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'cinematic-current-'));
const chrome = spawn(process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe', ['--headless=new', '--remote-debugging-port=0', '--user-data-dir=' + profile, '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-first-run', '--no-default-browser-check', 'about:blank'], { windowsHide: true, stdio: 'ignore' });
let ws;
try {
  let port;
  for (let i = 0; i < 100; i++) { try { port = Number(fs.readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').split(/\r?\n/)[0]); break; } catch { await new Promise(r => setTimeout(r, 100)); } }
  if (!port) throw Error('Hidden Chrome did not start');
  const tabs = await (await fetch('http://127.0.0.1:' + port + '/json')).json();
  ws = new WebSocket(tabs.find(t => t.type === 'page').webSocketDebuggerUrl);
  await new Promise(r => ws.onopen = r);
  let id = 0; const pending = new Map(), errors = [];
  ws.onmessage = event => { const m = JSON.parse(event.data); if (m.id) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(m.error) : p.resolve(m.result); } if (m.method === 'Runtime.exceptionThrown' || (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error')) errors.push(m.params); };
  const send = (method, params = {}) => new Promise((resolve, reject) => { pending.set(++id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })); });
  await send('Runtime.enable'); await send('Page.enable'); await send('Page.navigate', { url: 'http://127.0.0.1:' + server.address().port });
  for (let i = 0; i < 100; i++) { const r = await send('Runtime.evaluate', { expression: 'typeof window.run' }); if (r.result.value === 'function') break; await new Promise(r => setTimeout(r, 100)); }
  const result = await send('Runtime.evaluate', { expression: 'window.run()', awaitPromise: true, returnByValue: true });
  if (result.exceptionDetails) throw Error(JSON.stringify(result.exceptionDetails));
  assert.deepEqual(errors, [], 'No browser/shader errors');
  console.log(JSON.stringify(result.result.value, null, 2));
} finally { ws?.close(); chrome.kill(); server.close(); }
