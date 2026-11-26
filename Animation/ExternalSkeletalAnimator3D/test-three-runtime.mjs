/** Integration checks against the installed GDevelop renderers and Three.js.
 * No editor, browser, canvas, or project is opened or changed.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const runtime = process.env.GDEVELOP_RUNTIME_PATH || path.join(process.env.LOCALAPPDATA,
  'Programs/GDevelop/resources/GDJS/Runtime');
const arrays = new Map();
const context = vm.createContext({ console, gdjs: {
  toRad: d => d * Math.PI / 180,
  staticArray(key) { if (!arrays.has(key)) arrays.set(key, []); return arrays.get(key); },
} });
for (const file of ['pixi-renderers/three.js', 'Extensions/3D/A_RuntimeObject3DRenderer.js',
  'Extensions/3D/Model3DRuntimeObject3DRenderer.js']) {
  vm.runInContext(fs.readFileSync(path.join(runtime, file), 'utf8'), context);
}
vm.runInContext(fs.readFileSync(path.join(here, 'ExternalSkeletalAnimator3D.runtime.js'), 'utf8'), context);
const { THREE: T, gdjs } = context, ESA = gdjs.__externalSkeletalAnimator3D;
let checks = 0;
const near = (a, b, message) => { checks++; assert.ok(Math.abs(a - b) < 1e-7, `${message}: ${a} != ${b}`); };
const vecNear = (a, b, message) => ['x', 'y', 'z'].forEach(k => near(a[k], b[k], message + '.' + k));

function target(parent, model = false) {
  const data = { x: 10, y: 20, z: 30, w: 20, h: 30, d: 100, rx: 0, ry: 0, angle: 0,
    _originPoint: [0, 0, 0], _centerPoint: [0, 0, 0], _modelResourceName: 'Target.glb',
    isFlippedX: () => false, isFlippedY: () => false, isFlippedZ: () => false };
  for (const [method, key] of Object.entries({ X: 'x', Y: 'y', Z: 'z', Width: 'w', Height: 'h',
    Depth: 'd', RotationX: 'rx', RotationY: 'ry', Angle: 'angle' })) data['get' + method] = () => data[key];
  const container = { getLayer: () => ({ getRenderer: () => ({ add3DRendererObject: o => parent.add(o) }) }),
    getGame: () => ({ getModel3DManager: () => ({ getModel: () => ({ scene: new T.Group() }) }) }) };
  const renderer = model ? new gdjs.Model3DRuntimeObjectRenderer(data, container) :
    new gdjs.RuntimeObject3DRenderer(data, container, new T.Group());
  data.getRenderer = () => renderer;
  for (const [method, key] of Object.entries({ X: 'x', Y: 'y', Z: 'z', RotationX: 'rx',
    RotationY: 'ry', Angle: 'angle' })) data['set' + method] = value => {
    data[key] = value;
    if (['x', 'y', 'z'].includes(key)) renderer.updatePosition(); else renderer.updateRotation();
  };
  renderer.updatePosition();
  return data;
}

// Frame transforms model layer scale/reflection plus nested custom containers.
for (const model of [false, true]) for (const factor of [1, 0.01]) for (const reflected of [false, true]) {
  const layer = new T.Group();
  layer.position.set(90, -70, 13);
  layer.rotation.set(0.15, -0.2, 0.3);
  layer.scale.set(factor, reflected ? -factor : factor, factor);
  const container = new T.Group();
  container.position.set(17, -10, 12);
  container.rotation.set(0.2, -0.3, 0.4);
  container.scale.set(2, 3, 4);
  layer.add(container);
  const bone = new T.Bone(); bone.name = 'RightHand';
  bone.position.set(300, 400, 120); bone.rotation.set(0.35, -0.6, 0.8, 'ZYX');
  container.add(bone);
  const sword = target(container, model);
  const socket = { object: sword, node: bone, dx: 10, dy: -5, dz: 3 };
  const state = { rig: {}, sockets: [socket] };
  for (let frame = 0; frame < 3; frame++) {
    if (frame === 1) { sword.w = 80; if (model) sword._originPoint[0] = 0.5; }
    if (frame === 2 && model) sword._centerPoint[1] = 0.7; // same dimensions, new anchor
    ESA.updateSockets(state);
    const expected = new T.Vector3(10, -5, 3).applyQuaternion(bone.quaternion).add(bone.position);
    vecNear(sword.getRenderer().get3DRendererObject().position, expected, 'socket in object frame');
    near(Math.abs(sword.getRenderer().get3DRendererObject().quaternion.dot(bone.quaternion)), 1, 'socket orientation');
  }
}
console.log('PASS 8 socket fixtures: Cube/Model renderers, scale, reflection, nested transforms, resize and origin changes');

// Attaching across different layer/container frames must still land on the bone.
{
  const root = new T.Group(), source = new T.Group(), destination = new T.Group();
  root.add(source, destination);
  source.position.set(30, 60, -10); source.rotation.z = 0.5; source.scale.setScalar(0.01);
  destination.position.set(-30, -70, 50); destination.rotation.z = -0.2; destination.scale.setScalar(0.02);
  const bone = new T.Bone(); bone.name = 'Hand'; bone.position.set(50, 20, 80); source.add(bone);
  const sword = target(destination);
  ESA.updateSockets({ rig: {}, sockets: [{ object: sword, node: bone, dx: 0, dy: 0, dz: 0 }] });
  vecNear(sword.getRenderer().get3DRendererObject().getWorldPosition(new T.Vector3()),
    bone.getWorldPosition(new T.Vector3()), 'cross-container world position');
  near(sword.angle, 0.7 * 180 / Math.PI, 'cross-container orientation');
}
console.log('PASS socket conversion between different containers');

// Use a real mixer with its root INSIDE the renderer wrapper, as Model3D does.
const wrapper = new T.Group(), skeletonRoot = new T.Group(), hips = new T.Bone();
hips.name = 'Hips'; hips.position.y = 1; skeletonRoot.add(hips); wrapper.add(skeletonRoot);
const mesh = new T.SkinnedMesh(new T.BufferGeometry(), new T.MeshBasicMaterial());
mesh.bind(new T.Skeleton([hips])); skeletonRoot.add(mesh);
const mixer = new T.AnimationMixer(skeletonRoot);
const makeClip = name => new T.AnimationClip(name, 1, [new T.QuaternionKeyframeTrack('Hips.quaternion',
  [0, 1], [0, 0, 0, 1, 0, 0, Math.sin(0.25), Math.cos(0.25)])]);
const builtInClip = makeClip('BuiltIn'), builtIn = mixer.clipAction(builtInClip).play();
const renderer = { _threeObject: wrapper, _animationMixer: mixer, _action: builtIn,
  _originalModel: { scene: skeletonRoot } };
const object = { getRenderer: () => renderer };
const files = { animations: [makeClip('Walk'), makeClip('Run')] };
const scene = { getGame: () => ({ getModel3DManager: () => ({ getModel: () => files }) }) };
const behavior = {}, state = ESA.getState(behavior);
assert.ok(ESA.play(scene, object, behavior, 'Moves.glb', 'Walk', true, 1, 0.2, 'Visual root motion'));
const walkAction = state.action;
mixer.update(0.1);
near(walkAction.time, 0.1, 'engine advances mixer once');
ESA.step(object, behavior);
near(walkAction.time, 0.1, 'behavior does not double-advance mixer');
assert.ok(ESA.play(scene, object, behavior, 'Moves.glb', 'Run', true, 1, 0.2, 'Visual root motion'));
const runAction = state.action;
ESA.dispose(behavior);
assert.equal(mixer.existingAction(walkAction.getClip()), null);
assert.equal(mixer.existingAction(runAction.getClip()), null);
assert.equal(mixer.existingAction(builtInClip), builtIn, 'engine action remains cached');
assert.equal(walkAction.isRunning(), false); assert.equal(runAction.isRunning(), false);
builtIn.reset().play(); mixer.update(0.1);
near(builtIn.time, 0.1, 'native animation still works after disposal');
console.log('PASS real mixer playback, crossfade cleanup and preservation of native animation');

// A renderer/mixer replacement releases old extension actions and bone references.
assert.ok(ESA.play(scene, object, behavior, 'Moves.glb', 'Walk', true, 1, 0, 'Visual root motion'));
const old = state.action;
state.layers.set('Upper', { action: old }); state.sockets.push({ node: hips });
renderer._animationMixer = new T.AnimationMixer(skeletonRoot);
ESA.refreshRig(object, state);
assert.equal(old.isRunning(), false); assert.equal(mixer.existingAction(old.getClip()), null);
assert.equal(state.layers.size, 0); assert.equal(state.sockets[0].node, null);
assert.equal(state.action, null);
console.log('PASS model reload releases old actions, layers and socket bones');
console.log(`Three r${T.REVISION}: ${checks} numerical checks plus mixer ownership checks passed`);
