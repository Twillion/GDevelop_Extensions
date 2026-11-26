import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const source = fs.readFileSync(path.join(here, 'InGameCamera3D.runtime.js'), 'utf8');
const extension = JSON.parse(fs.readFileSync(path.join(here, 'InGameCamera3D.json'), 'utf8'));
const context = vm.createContext({ console, gdjs: {} });
vm.runInContext(fs.readFileSync(process.env.GDEVELOP_THREE_PATH ||
  path.resolve(here, '../../tools/gdjs-harness/runtime/pixi-renderers/three.js'), 'utf8'), context);
vm.runInContext(source, context);
const { THREE, gdjs } = context, IGC = gdjs.__inGameCamera3D;
let passed = 0;
function test(name, fn) { fn(); console.log('PASS ' + name); passed++; }
const scene = { getGame: () => ({ getRenderer: () => ({ getThreeRenderer: () => ({
  getRenderTarget: () => null, setRenderTarget: () => {},
}) }) }), getElapsedTime: () => 16 };
function screen() {
  const original = new THREE.MeshBasicMaterial();
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), Array(6).fill(original));
  const renderer = { _boxMesh: mesh };
  const size = [100, 100, 100];
  return { original, mesh, renderer, size, behavior: {},
    object: { getRenderer: () => renderer, getWidth: () => size[0], getHeight: () => size[1], getDepth: () => size[2] } };
}
const texture = new THREE.DataTexture(new Uint8Array(200 * 100 * 4), 200, 100);
texture.needsUpdate = true;
const camera = { rendered: true, textureEpoch: 1, target: { texture, width: 200, height: 100 } };
const bind = (s, spec = {}) => IGC.bind(scene, s.object, s.behavior, camera, { faceName: 'Front', ...spec });

test('Six face slots are isolated without editing the shared texture or geometry', () => {
  const textureVersion = texture.version;
  for (const face of Object.keys(IGC.FACE_INDEX)) {
    const s = screen(), originalUV = Array.from(s.mesh.geometry.attributes.uv.array);
    assert.equal(bind(s, { faceName: face }), true);
    const slot = IGC.FACE_SLOT[IGC.FACE_INDEX[face]];
    for (let i = 0; i < 6; i++) assert.equal(s.mesh.material[i] === s.original, i !== slot);
    assert.equal(s.mesh.material[slot].map, texture);
    assert.deepEqual(Array.from(s.mesh.geometry.attributes.uv.array), originalUV);
    IGC.unbind(scene, s.behavior);
    assert.ok(s.mesh.material.every(m => m === s.original));
  }
  assert.equal(texture.version, textureVersion);
  assert.equal(texture.rotation, 0);
  assert.equal(texture.repeat.x, 1);
  assert.equal(texture.repeat.y, 1);
});

test('Independent displays and uniform-only orientation/fit updates', () => {
  const a = screen(), b = screen();
  bind(a); bind(b, { rotation: 90, flipHorizontal: true, fitMode: 'Fit', materialMode: 'Lit' });
  const ba = IGC.bindingOf(a.behavior), bb = IGC.bindingOf(b.behavior);
  assert.notDeepEqual(Array.from(ba.screenUniforms.uIGCScreenTransform.value.elements), Array.from(bb.screenUniforms.uIGCScreenTransform.value.elements));
  assert.equal(bb.slots[0].clone.map, bb.slots[0].clone.emissiveMap);
  const version = ba.slots[0].clone.version;
  IGC.configureScreen(a.behavior, { rotation: -90, flipVertical: true, fitMode: 'Fill', autoOrientation: false });
  assert.equal(ba.rotation, 270);
  assert.equal(bb.rotation, 90);
  assert.equal(ba.screenUniforms.uIGCAutoOrientation.value, 0);
  assert.equal(ba.slots[0].clone.version, version);
  IGC.unbind(scene, a.behavior); IGC.unbind(scene, b.behavior);
});

test('Fit follows source aspect and face resizing even when the camera skips a frame', () => {
  const s = screen(); bind(s, { fitMode: 'Fit' });
  const matrix = IGC.bindingOf(s.behavior).screenUniforms.uIGCScreenTransform.value;
  assert.equal(matrix.elements[4], 2);
  s.size[0] = 200;
  IGC.tick(scene);
  assert.equal(matrix.elements[4], 1);
  camera.target.width = 100;
  IGC.tick(scene);
  assert.equal(matrix.elements[0], 2);
  camera.target.width = 200;
  IGC.unbind(scene, s.behavior);
});

test('Mesh replacement, dead objects and scene teardown dispose only owned materials', () => {
  const s = screen(); bind(s);
  const oldBinding = IGC.bindingOf(s.behavior), oldClone = oldBinding.slots[0].clone;
  let disposed = 0, textureDisposed = 0;
  oldClone.addEventListener('dispose', () => disposed++);
  texture.addEventListener('dispose', () => textureDisposed++);
  s.renderer._boxMesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), Array(6).fill(s.original));
  IGC.tick(scene);
  assert.equal(disposed, 1);
  assert.ok(s.mesh.material.every(m => m === s.original));
  assert.equal(oldBinding.slots[0].clone.map, texture);
  let replacementDisposed = 0;
  oldBinding.slots[0].clone.addEventListener('dispose', () => replacementDisposed++);
  s.object._livingOnScene = false;
  IGC.tick(scene);
  assert.equal(replacementDisposed, 1);
  assert.equal(IGC.bindingOf(s.behavior), null);
  const other = screen(); bind(other);
  IGC.disposeScene(scene);
  assert.equal(IGC.bindingOf(other.behavior), null);
  assert.ok(other.mesh.material.every(m => m === other.original));
  assert.equal(textureDisposed, 0);
});

test('Generated screen controls persist before binding and survive rebinding', () => {
  assert.equal(extension.version, '0.4.0');
  const def = extension.eventsBasedBehaviors.find(b => b.name === 'LiveScreen');
  const s = screen();
  const values = Object.fromEntries(def.propertyDescriptors.map(p => [p.name,
    p.type === 'Boolean' ? p.value === 'true' : p.type === 'Number' ? Number(p.value) : p.value]));
  for (const name of Object.keys(values)) {
    s.behavior['_get' + name] = () => values[name];
    s.behavior['_set' + name] = v => { values[name] = v; };
  }
  s.object.getBehavior = () => s.behavior;
  const run = (name, args = {}) => {
    const fn = def.eventsFunctions.find(f => f.name === name);
    context.scene = scene;
    context.efc = { getObjects: () => [s.object], getBehaviorName: () => 'LiveScreen', getArgument: key => args[key] };
    context.body = fn.events[0].inlineCode;
    vm.runInContext('(new Function("runtimeScene", "eventsFunctionContext", body))(scene, efc)', context);
  };
  run('SetScreenRotation', { Value: 90 }); run('SetFlipHorizontal', { Value: true }); run('SetFitMode', { Value: 'Fit' });
  assert.equal(values.ScreenRotation, 90);
  bind(s);
  run('doStepPreEvents');
  assert.equal(IGC.bindingOf(s.behavior).rotation, 90);
  assert.equal(IGC.bindingOf(s.behavior).flipHorizontal, true);
  IGC.unbind(scene, s.behavior); bind(s); run('doStepPreEvents');
  assert.equal(IGC.bindingOf(s.behavior).fitMode, 'Fit');
  IGC.unbind(scene, s.behavior);
  for (const owner of [...extension.eventsBasedBehaviors, { eventsFunctions: extension.eventsFunctions }]) {
    for (const fn of owner.eventsFunctions) for (const event of fn.events || []) {
      new Function('runtimeScene', 'eventsFunctionContext', event.inlineCode);
    }
  }
  const embedded = extension.eventsBasedBehaviors.flatMap(b => b.eventsFunctions).flatMap(f => f.events || [])
    .some(event => event.inlineCode.includes(source));
  assert.ok(embedded, 'Generated extension embeds the current source');
});
console.log(`InGameCamera3D: ${passed} runtime/metadata groups passed (Three.js r${THREE.REVISION}).`);
