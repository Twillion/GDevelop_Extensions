/** ToonRamp acceptance using the shipped JSON, real Three.js and an isolated headless browser.
 * Run: node Materials/MaterialMaster/test-toon-ramp-webgl.mjs
 * Does not connect to or operate the user's GDevelop editor or browser session.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const threePath = process.env.GDEVELOP_THREE_PATH ||
  path.resolve(here, '../../tools/gdjs-harness/runtime/pixi-renderers/three.js');
const toonDir = path.join(here, 'sub_extensions/MaterialToonRamp3D');
const toon = JSON.parse(fs.readFileSync(path.join(toonDir, 'MaterialToonRamp3D.json'), 'utf8'));
const toonCode = toon.eventsFunctions.find(f => f.name === 'onFirstSceneLoaded').events[0].inlineCode;
assert.ok(toonCode.includes(fs.readFileSync(path.join(toonDir, 'ToonRampMaterial3D.runtime.js'), 'utf8')),
  'The shipped JSON must contain the current runtime');
const sources = {
  chain: fs.readFileSync(path.join(here, 'ShaderChain.runtime.js')),
  controller: fs.readFileSync(path.join(here, 'MaterialController3D.runtime.js')),
  toon: toonCode,
  brdf: fs.readFileSync(path.join(here, 'sub_extensions/MaterialBRDF3D/BRDFMaterial.runtime.js')),
  subsurface: fs.readFileSync(path.join(here, 'sub_extensions/MaterialSubsurface3D/SubsurfaceMaterial3D.runtime.js')),
};

async function runCase(options) {
  window.gdjs = {};
  const order = options.reverse ? ['subsurface', 'brdf', 'toon'] : ['toon', 'brdf', 'subsurface'];
  for (const name of ['chain', 'controller', ...order]) {
    (0, eval)(await (await fetch('/runtime/' + name)).text());
  }
  const renderer = new THREE.WebGLRenderer({ antialias: false, preserveDrawingBuffer: true });
  renderer.setSize(96, 96);
  renderer.setClearColor(0x101010);
  renderer.toneMapping = THREE.NoToneMapping;
  const shaderErrors = [];
  renderer.debug.onShaderError = (gl, program, vertex, fragment) => {
    shaderErrors.push([gl.getProgramInfoLog(program), gl.getShaderInfoLog(vertex), gl.getShaderInfoLog(fragment)].join('\n'));
  };
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 20);
  camera.position.z = 3.5;
  const sun = new THREE.DirectionalLight(0xffffff, 2.5);
  sun.position.set(-3, 2, 4);
  scene.add(sun, new THREE.AmbientLight(0xffffff, 0.15));
  const geometry = new THREE.SphereGeometry(1, 64, 32);
  const material = options.physical
    ? new THREE.MeshPhysicalMaterial({ color: 0xa06c40, roughness: 0.22, clearcoat: 0.4 })
    : new THREE.MeshStandardMaterial({ color: 0xa06c40, roughness: 0.22 });
  const textures = [];
  if (options.maps) {
    const albedo = new THREE.DataTexture(new Uint8Array([
      220, 120, 70, 255, 80, 160, 220, 255, 80, 160, 220, 255, 220, 120, 70, 255,
    ]), 2, 2);
    albedo.colorSpace = THREE.SRGBColorSpace;
    albedo.needsUpdate = true;
    const normal = new THREE.DataTexture(new Uint8Array([128, 128, 255, 255]), 1, 1);
    normal.needsUpdate = true;
    material.map = albedo;
    material.normalMap = normal;
    textures.push(albedo, normal);
  }
  const root = new THREE.Group();
  const mesh = new THREE.Mesh(geometry, material);
  root.add(mesh);
  scene.add(root);
  const object = { get3DRendererObject: () => root, hasBehavior: () => false };
  const values = { Enabled: true, Steps: 3, ShadowSmoothness: 0.05, HardSpecular: true,
    TargetMode: 'All materials', MaterialIndex: 0, MaterialName: '', MeshName: '' };
  const behavior = Object.fromEntries(Object.keys(values).map(key => ['_get' + key, () => values[key]]));
  const render = () => {
    renderer.render(scene, camera);
    const gl = renderer.getContext();
    const pixels = new Uint8Array(96 * 96 * 4);
    gl.readPixels(0, 0, 96, 96, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    if (gl.getError() !== 0) shaderErrors.push('WebGL error after drawing');
    return pixels;
  };
  const changed = (a, b) => {
    let count = 0;
    for (let i = 0; i < a.length; i += 4) {
      if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 8) count++;
    }
    return count;
  };
  let subsurfaceBehavior;
  if (options.composition) {
    gdjs.__brdfMaterial3D.apply(object, { mode: 'oren-nayar', roughness: 0.4, followMaterialRoughness: true,
      diffuseFresnel: 0, diffuseFresnelFalloff: 1, diffuseFresnelTangentFalloff: 1,
      retroReflection: 0, retroReflectionFalloff: 1, retroReflectionTangentFalloff: 1,
      smoothTerminator: false, smoothTerminatorLength: 0.1, targetMode: 'All materials' });
    subsurfaceBehavior = { _getEnabled: () => true, _getScatteringStrength: () => 0.3 };
    gdjs.__subsurfaceMaterial3D.sync(subsurfaceBehavior, object);
  }
  const baseline = render();
  gdjs.__toonRampMaterial3D.sync(behavior, object);
  const enabled = render();
  const liveMaterial = mesh.material;
  const injected = gdjs.__m3dShaderChain.injectedIds(liveMaterial);
  const versionBefore = liveMaterial.version;
  const programsBefore = renderer.info.programs.length;
  values.Steps = 2;
  gdjs.__toonRampMaterial3D.tick(behavior, object, 0.016);
  const twoBands = render();
  values.Steps = 8;
  gdjs.__toonRampMaterial3D.tick(behavior, object, 0.016);
  const eightBands = render();
  values.HardSpecular = false;
  gdjs.__toonRampMaterial3D.tick(behavior, object, 0.016);
  const softSpecular = render();
  values.Enabled = false;
  gdjs.__toonRampMaterial3D.tick(behavior, object, 0.016);
  const disabled = render();
  const uniformOnly = liveMaterial.version === versionBefore && renderer.info.programs.length === programsBefore;
  gdjs.__toonRampMaterial3D.dispose(behavior);
  const disposed = render();
  const detached = !liveMaterial.__m3dToonRamp && gdjs.__toonRampMaterial3D.stateOf(behavior).state === 'Uninitialized';
  const result = { revision: THREE.REVISION, shaderErrors, injected, uniformOnly, detached,
    effectPixels: changed(baseline, enabled), bandPixels: changed(twoBands, eightBands),
    specularPixels: changed(eightBands, softSpecular), disabledPixels: changed(baseline, disabled),
    disposedPixels: changed(baseline, disposed) };
  if (subsurfaceBehavior) gdjs.__subsurfaceMaterial3D.dispose(subsurfaceBehavior);
  if (options.composition) gdjs.__brdfMaterial3D.releaseIfOwned(object);
  geometry.dispose();
  material.dispose();
  if (mesh.material !== material) mesh.material.dispose();
  textures.forEach(t => t.dispose());
  gdjs.__m3dShaderChain.clearTracked();
  renderer.dispose();
  renderer.forceContextLoss();
  return result;
}

const server = http.createServer((req, res) => {
  res.setHeader('Content-Type', req.url === '/' ? 'text/html' : 'text/javascript');
  if (req.url === '/') res.end('<script src="/three.js"></script><script src="/case.js"></script>');
  else if (req.url === '/three.js') res.end(fs.readFileSync(threePath));
  else if (req.url === '/case.js') res.end('window.runCase = ' + runCase.toString());
  else if (req.url.startsWith('/runtime/') && sources[req.url.slice(9)]) res.end(sources[req.url.slice(9)]);
  else { res.statusCode = 404; res.end(); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'material-toon-test-'));
const chrome = spawn(process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe', [
  '--headless=new', '--remote-debugging-port=0', '--user-data-dir=' + profile, '--use-gl=angle',
  '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-first-run', '--no-default-browser-check', 'about:blank',
], { windowsHide: true, stdio: 'ignore' });
let ws;
try {
  let port;
  for (let i = 0; i < 100; i++) {
    try { port = Number(fs.readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0]); break; }
    catch { await new Promise(resolve => setTimeout(resolve, 100)); }
  }
  assert.ok(port, 'Isolated headless Chrome must start');
  const tabs = await (await fetch('http://127.0.0.1:' + port + '/json')).json();
  ws = new WebSocket(tabs.find(tab => tab.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  let id = 0;
  const pending = new Map(), browserErrors = [];
  ws.onmessage = event => {
    const message = JSON.parse(event.data);
    const waiter = pending.get(message.id);
    if (waiter) {
      pending.delete(message.id);
      clearTimeout(waiter.timer);
      if (message.error) waiter.reject(new Error(JSON.stringify(message.error)));
      else waiter.resolve(message.result);
    }
    if (message.method === 'Runtime.exceptionThrown') browserErrors.push(message.params.exceptionDetails);
    if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') {
      browserErrors.push(message.params.args.map(a => a.value || a.description).join(' '));
    }
  };
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const requestId = ++id;
    const timer = setTimeout(() => { pending.delete(requestId); reject(new Error(method + ' timed out')); }, 20000);
    pending.set(requestId, { resolve, reject, timer });
    ws.send(JSON.stringify({ id: requestId, method, params }));
  });
  await send('Runtime.enable');
  await send('Page.enable');
  await send('Page.navigate', { url: 'http://127.0.0.1:' + server.address().port + '/' });
  for (let i = 0; i < 100; i++) {
    const result = await send('Runtime.evaluate', { expression: 'typeof window.runCase' });
    if (result.result.value === 'function') break;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  for (const options of [
    { physical: false }, { physical: true }, { physical: false, maps: true }, { physical: true, maps: true },
    { physical: true, maps: true, composition: true },
    { physical: true, maps: true, composition: true, reverse: true },
  ]) {
    const result = await send('Runtime.evaluate', {
      expression: 'window.runCase(' + JSON.stringify(options) + ')', awaitPromise: true, returnByValue: true,
    });
    assert.ok(!result.exceptionDetails, JSON.stringify(result.exceptionDetails));
    const data = result.result.value;
    console.log(JSON.stringify({ options, ...data }));
    assert.deepEqual(data.shaderErrors, [], 'Shader must compile and draw');
    assert.ok(data.injected.includes('toon-ramp'), 'ToonRamp must actually be active');
    if (options.composition) {
      assert.ok(data.injected.includes('brdf') && data.injected.includes('subsurface'), 'Both companion injectors must be active');
    }
    assert.ok(data.effectPixels > 100, 'Enabled ToonRamp must visibly affect the image');
    assert.ok(data.bandPixels > 100, 'Changing band count must visibly affect the image');
    assert.ok(data.specularPixels > 10, 'HardSpecular must visibly affect the image');
    assert.ok(data.uniformOnly, 'Runtime controls must not recompile the shader');
    assert.ok(data.detached, 'Disposal must detach material state');
    assert.equal(data.disabledPixels, 0, 'Disabled ToonRamp must restore the baseline image');
    assert.equal(data.disposedPixels, 0, 'Disposal must restore the baseline image');
  }
  assert.deepEqual(browserErrors, [], 'No browser runtime or shader errors');
  console.log('PASS: 6 real WebGL ToonRamp cases, including mapped Standard/Physical and both composition load orders.');
} finally {
  if (ws) ws.close();
  chrome.kill();
  server.close();
}
