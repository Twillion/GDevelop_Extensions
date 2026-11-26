/** Real WebGL face-orientation and display tests. Uses an isolated, hidden Chrome profile. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const runtimeDir = process.env.GDJS_RUNTIME || 'C:/Users/chris/AppData/Local/Programs/GDevelop/resources/GDJS/Runtime';
const extension = JSON.parse(fs.readFileSync(path.join(here, 'InGameCamera3D.json'), 'utf8'));
const embedded = extension.eventsBasedBehaviors.find(b => b.name === 'Camera3D').eventsFunctions.find(f => f.name === 'onCreated').events[0].inlineCode;
const source = fs.readFileSync(path.join(here, 'InGameCamera3D.runtime.js'), 'utf8');
assert.ok(embedded.includes(source), 'Generated JSON must match the runtime');

function run() {
  const IGC = gdjs.__inGameCamera3D, errors = [];
  const renderer = new THREE.WebGLRenderer({ antialias: false, preserveDrawingBuffer: true });
  renderer.setSize(96, 96);
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.debug.onShaderError = (gl, program, vertex, fragment) => errors.push([
    gl.getProgramInfoLog(program), gl.getShaderInfoLog(vertex), gl.getShaderInfoLog(fragment),
  ].join('\n'));
  let checks = 0;
  const ok = (condition, message) => { if (!condition) throw Error(message); checks++; };
  const red = [255, 0, 0], green = [0, 255, 0], blue = [0, 0, 255], yellow = [255, 255, 0];
  const makeTexture = (inverted = false) => {
    const bytes = new Uint8Array(8 * 4 * 4);
    for (let y = 0; y < 4; y++) for (let x = 0; x < 8; x++) {
      const top = inverted ? y < 2 : y >= 2;
      const color = x === 0 || x === 7 ? [255, 255, 255] : top ? (x < 4 ? red : green) : (x < 4 ? blue : yellow);
      bytes.set([...color, 255], (y * 8 + x) * 4);
    }
    const texture = new THREE.DataTexture(bytes, 8, 4);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.minFilter = texture.magFilter = THREE.NearestFilter;
    texture.needsUpdate = true;
    if (inverted) { texture.repeat.y = -1; texture.offset.y = 1; }
    return texture;
  };
  const texture = makeTexture();
  const cameraFeed = { rendered: true, target: { texture, width: 8, height: 4 }, textureEpoch: 1 };
  const scene = new THREE.Scene();
  scene.scale.y = -1;
  const runtimeScene = {
    getGame: () => ({ getRenderer: () => ({ getThreeRenderer: () => renderer }) }), getElapsedTime: () => 16,
  };
  const camera = new THREE.OrthographicCamera(-0.5, 0.5, 0.5, -0.5, 0.1, 10);
  const normals = { Front: [0, 0, 1], Back: [0, 0, -1], Left: [-1, 0, 0], Right: [1, 0, 0], Top: [0, -1, 0], Bottom: [0, 1, 0] };
  const pixel = (u, v) => {
    const gl = renderer.getContext(), p = new Uint8Array(4);
    gl.readPixels(Math.floor(u * 96), Math.floor(v * 96), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, p);
    return Array.from(p).slice(0, 3);
  };
  const colorIs = (actual, expected) => actual.every((v, i) => Math.abs(v - expected[i]) <= 2);
  const corners = () => [pixel(0.3, 0.75), pixel(0.7, 0.75), pixel(0.3, 0.25), pixel(0.7, 0.25)];
  const expectCorners = (expected, label) => corners().forEach((color, index) => ok(colorIs(color, expected[index]), label + ' corner ' + index + ': ' + color));
  function screen(face, mode = 'Y', back = 'X', repeat = false, materialMode = 'Unlit', feed = cameraFeed) {
    const original = new THREE.MeshBasicMaterial({ color: 0x222222 });
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), Array(6).fill(original));
    const cubeRenderer = Object.create(gdjs.Cube3DRuntimeObjectRenderer.prototype);
    cubeRenderer._boxMesh = mesh;
    cubeRenderer._cube3DRuntimeObject = {
      getTileScale: () => 1.5, shouldRepeatTextureOnFaceAtIndex: () => repeat,
      getFacesOrientation: () => mode, getBackFaceUpThroughWhichAxisRotation: () => back,
    };
    const object = { getRenderer: () => cubeRenderer, getWidth: () => 100, getHeight: () => 100, getDepth: () => 100 };
    const behavior = {};
    IGC.bind(runtimeScene, object, behavior, feed, { faceName: face, materialMode });
    cubeRenderer.updateTextureUvMapping(); // The actual installed GDevelop implementation.
    scene.add(mesh);
    const normal = new THREE.Vector3(...normals[face]); normal.y *= -1;
    camera.position.copy(normal).multiplyScalar(3);
    camera.up.set(0, face === 'Front' || face === 'Back' ? 1 : 0, face === 'Front' || face === 'Back' ? 0 : 1);
    camera.lookAt(0, 0, 0); camera.updateMatrixWorld(true);
    const draw = () => { renderer.setRenderTarget(null); renderer.render(scene, camera); };
    const dispose = () => { IGC.unbind(runtimeScene, behavior); scene.remove(mesh); mesh.geometry.dispose(); original.dispose(); };
    return { mesh, behavior, draw, dispose };
  }
  let faces = 0;
  for (const face of Object.keys(normals)) for (const mode of ['Y', 'Z']) for (const back of ['X', 'Y']) for (const repeat of [false, true]) {
    const s = screen(face, mode, back, repeat); s.draw();
    expectCorners([red, green, blue, yellow], face + '/' + mode + '/' + back + '/' + repeat);
    s.dispose(); faces++;
  }
  for (const face of Object.keys(normals)) {
    const s = screen(face, 'Z', 'X', false, 'Lit'); s.draw();
    expectCorners([red, green, blue, yellow], face + '/Lit'); s.dispose();
  }
  const s = screen('Back');
  s.draw();
  const material = IGC.bindingOf(s.behavior).slots[0].clone;
  const version = material.version, programs = renderer.info.programs.length;
  IGC.configureScreen(s.behavior, { rotation: 90 }); s.draw();
  expectCorners([blue, red, yellow, green], 'clockwise 90');
  IGC.configureScreen(s.behavior, { rotation: 180 }); s.draw();
  expectCorners([yellow, blue, green, red], 'clockwise 180');
  IGC.configureScreen(s.behavior, { rotation: 270 }); s.draw();
  expectCorners([green, yellow, red, blue], 'clockwise 270');
  IGC.configureScreen(s.behavior, { rotation: 0, flipHorizontal: true }); s.draw();
  expectCorners([green, red, yellow, blue], 'horizontal flip');
  IGC.configureScreen(s.behavior, { flipHorizontal: false, flipVertical: true }); s.draw();
  expectCorners([blue, yellow, red, green], 'vertical flip');
  IGC.configureScreen(s.behavior, { flipVertical: false, fitMode: 'Fit' }); s.draw();
  ok(colorIs(pixel(0.5, 0.1), [0, 0, 0]), 'Fit creates black horizontal bars');
  ok(colorIs(pixel(0.05, 0.6), [255, 255, 255]), 'Fit retains the full source width');
  IGC.configureScreen(s.behavior, { fitMode: 'Fill' }); s.draw();
  ok(colorIs(pixel(0.05, 0.6), red), 'Fill crops the source border');
  ok(!colorIs(pixel(0.5, 0.1), [0, 0, 0]), 'Fill covers the face');
  IGC.configureScreen(s.behavior, { fitMode: 'Fit', rotation: 90 }); s.draw();
  ok(colorIs(pixel(0.1, 0.5), [0, 0, 0]), 'Fit accounts for rotated aspect');
  ok(material.version === version && renderer.info.programs.length === programs, 'Display controls do not recompile');
  s.dispose();
  const invertedTexture = makeTexture(true);
  const capture = { is2DLayer: true, texture: invertedTexture, pixiRT: { width: 8, height: 4 }, textureEpoch: 1 };
  const twoD = screen('Left', 'Z', 'Y', true, 'Unlit', capture); twoD.draw();
  expectCorners([red, green, blue, yellow], '2D capture texture transform'); twoD.dispose();
  ok(invertedTexture.repeat.y === -1 && invertedTexture.offset.y === 1, 'Source capture transform remains unchanged');

  // Exercise an actual camera pass at GDevelop's current 100-units-per-metre world scale.
  const filmedScene = new THREE.Scene();
  filmedScene.scale.set(0.01, -0.01, 0.01);
  const filmedGeometry = new THREE.PlaneGeometry(200, 100).rotateX(Math.PI / 2);
  const filmedMaterial = new THREE.MeshBasicMaterial({ map: texture, side: THREE.DoubleSide });
  filmedScene.add(new THREE.Mesh(filmedGeometry, filmedMaterial));
  const liveScene = {
    getGame: () => ({ getRenderer: () => ({ getThreeRenderer: () => renderer }) }),
    getLayer: () => ({ getRenderer: () => ({ getThreeScene: () => filmedScene }) }),
    getElapsedTime: () => 16, getBackgroundColor: () => 0,
    getRenderer3DInverseWorldScale: () => 0.01,
  };
  const cameraObject = { getX: () => 0, getY: () => 300, getZ: () => 0, getLayer: () => '', getName: () => 'TestCamera' };
  const cameraBehavior = {};
  const live = IGC.registerCamera(liveScene, cameraObject, cameraBehavior, {
    preset: 'Custom', customW: 96, customH: 48, fov: 45, near: 3, far: 2000, forwardAxis: '-Y',
  });
  const previousTarget = new THREE.WebGLRenderTarget(8, 8);
  renderer.setRenderTarget(previousTarget);
  renderer.setClearColor(0x123456, 0.4);
  IGC.tick(liveScene);
  ok(live.rendered, 'Camera produces a real render target');
  ok(Math.abs(live.threeCamera.position.y + 3) < 1e-6 && Math.abs(live.threeCamera.near - 0.03) < 1e-6,
    'Camera position and clipping planes use current GDevelop world scale');
  ok(renderer.getRenderTarget() === previousTarget && renderer.getClearAlpha() === 0.4 &&
    renderer.getClearColor(new THREE.Color()).getHex() === 0x123456, 'Camera pass restores target and clear state: ' +
      JSON.stringify({ targetRestored: renderer.getRenderTarget() === previousTarget, alpha: renderer.getClearAlpha(), color: renderer.getClearColor(new THREE.Color()).getHex() }));
  const samples = [[0.42, 0.6], [0.58, 0.6], [0.42, 0.4], [0.58, 0.4]];
  for (let i = 0; i < samples.length; i++) {
    const color = new Uint8Array(4);
    renderer.readRenderTargetPixels(live.target, Math.floor(samples[i][0] * 96), Math.floor(samples[i][1] * 48), 1, 1, color);
    ok(colorIs(Array.from(color).slice(0, 3), [red, green, blue, yellow][i]), 'Actual camera feed quadrant ' + i + ': ' + color);
  }
  IGC.disposeScene(liveScene);
  renderer.setRenderTarget(null); previousTarget.dispose(); filmedGeometry.dispose(); filmedMaterial.dispose();
  ok(renderer.getContext().getError() === 0 && errors.length === 0, JSON.stringify(errors));
  IGC.disposeScene(runtimeScene);
  texture.dispose(); invertedTexture.dispose(); renderer.dispose(); renderer.forceContextLoss();
  return { revision: THREE.REVISION, faceCases: faces, checks, errors };
}

const routes = {
  '/three.js': fs.readFileSync(process.env.GDEVELOP_THREE_PATH || path.join(runtimeDir, 'pixi-renderers/three.js')),
  '/stub.js': 'var gdjs = { RuntimeObject3DRenderer: class {}, toRad: degrees => degrees * Math.PI / 180 };',
  '/cube.js': fs.readFileSync(path.join(runtimeDir, 'Extensions/3D/Cube3DRuntimeObjectPixiRenderer.js')),
  '/runtime.js': source,
  '/test.js': 'window.run = ' + run.toString(),
};
const server = http.createServer((req, res) => {
  if (req.url === '/') {
    res.setHeader('Content-Type', 'text/html');
    res.end(Object.keys(routes).map(url => '<script src="' + url + '"></script>').join(''));
  } else if (routes[req.url]) { res.setHeader('Content-Type', 'text/javascript'); res.end(routes[req.url]); }
  else { res.statusCode = 404; res.end(); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'igc-screen-webgl-'));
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
  assert.ok(port, 'Headless browser must start');
  const tabs = await (await fetch('http://127.0.0.1:' + port + '/json')).json();
  ws = new WebSocket(tabs.find(tab => tab.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  let id = 0;
  const pending = new Map(), errors = [];
  ws.onmessage = event => {
    const m = JSON.parse(event.data), p = pending.get(m.id);
    if (p) { pending.delete(m.id); clearTimeout(p.timer); m.error ? p.reject(m.error) : p.resolve(m.result); }
    if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails);
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push(m.params.args.map(a => a.value || a.description).join(' '));
  };
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const n = ++id, timer = setTimeout(() => { pending.delete(n); reject(Error(method + ' timed out')); }, 20000);
    pending.set(n, { resolve, reject, timer }); ws.send(JSON.stringify({ id: n, method, params }));
  });
  await send('Runtime.enable'); await send('Page.enable');
  await send('Page.navigate', { url: 'http://127.0.0.1:' + server.address().port + '/' });
  for (let i = 0; i < 100; i++) {
    const r = await send('Runtime.evaluate', { expression: 'typeof window.run' });
    if (r.result.value === 'function') break;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  const result = await send('Runtime.evaluate', { expression: 'window.run()', returnByValue: true });
  assert.ok(!result.exceptionDetails, JSON.stringify(result.exceptionDetails));
  assert.deepEqual(errors, [], 'No browser errors');
  console.log('PASS InGameCamera3D WebGL:', JSON.stringify(result.result.value));
} finally {
  if (ws) ws.close(); chrome.kill(); server.close();
}
