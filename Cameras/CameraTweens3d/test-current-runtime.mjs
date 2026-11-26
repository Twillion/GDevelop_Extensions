import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const installed = process.env.GDJS_RUNTIME ||
  'C:/Users/chris/AppData/Local/Programs/GDevelop/resources/GDJS/Runtime';
const context = vm.createContext({
  console,
  gdjs: { Logger: class {}, toRad: degrees => degrees * Math.PI / 180 },
});
function load(directory, file) {
  vm.runInContext(fs.readFileSync(path.join(directory, file), 'utf8'), context, { filename: file });
}

const renderers = path.join(installed, 'pixi-renderers');
load(renderers, 'three.js');
load(renderers, 'layer-pixi-renderer.js');
load(here, 'CameraTweens3D.runtime.js');
const { THREE, gdjs } = context;
const CT = gdjs.__cameraTweens3D;

let units = .01;
const layers = new Map();
const scene = {
  getRenderer3DInverseWorldScale: () => units,
  getLayer: name => layers.get(name),
  getElapsedTime: () => 1000 / 60,
};

function makeLayer(name, fov, x) {
  const camera = new THREE.PerspectiveCamera(fov, 1, .1, 100);
  camera.rotation.order = 'ZYX';
  const renderer = Object.create(gdjs.LayerPixiRenderer.prototype);
  const layer = {
    getRenderer: () => renderer,
    getCameraX: () => x,
    getCameraY: () => 100,
    getCameraZ: () => 500,
    getCameraRotation: () => 0,
    getRuntimeScene: () => scene,
    getInstanceContainer: () => ({
      getGame: () => ({ isInGameEdition: () => true, getPixelsRounding: () => false }),
    }),
    setCamera3DFieldOfView: value => renderer.setCamera3DFieldOfView(value),
    getCamera3DFieldOfView: () => renderer.getCamera3DFieldOfView(),
  };
  renderer._layer = layer;
  renderer._threeCamera = camera;
  renderer.updatePosition();
  layers.set(name, layer);
  return { camera, renderer, layer };
}

const base = makeLayer('', 50, 200);
const other = makeLayer('Other', 73, 300);
const object = { getX: () => 0, getY: () => 0, getZ: () => 0, _behaviors: [] };
const behavior = {};
CT.initialize(object, behavior, { worldUnitsPerMeter: 100, breathingProfile: 'Off' });
const pre = () => CT.doStepPreEvents(scene, object, behavior);
const post = () => CT.doStepPostEvents(scene, object, behavior);
const step = () => { pre(); post(); };
let checks = 0;
function close(actual, expected, label) {
  assert.ok(Math.abs(actual - expected) < 1e-7, `${label}: expected ${expected}, got ${actual}`);
  checks++;
}
function position(actual, expected, label) {
  close(actual.distanceTo(expected), 0, label);
}

const expectedBase = new THREE.Vector3(2, -1, 5);
position(base.camera.position, expectedBase, 'native renderer positions the camera in scaled, mirrored units');
base.camera.rotation.set(.25, -.7, .16);
const direction = new THREE.Vector3(0, 0, 1).applyQuaternion(base.camera.quaternion);
CT.applyRecoil(behavior, 0, 0, 4);
post();
const kickback = CT.getRecoilKickbackZ(behavior);
assert.ok(Math.abs(kickback) > .01, 'recoil must produce a measurable offset');
const expectedKick = expectedBase.clone().addScaledVector(direction, kickback * units);
position(base.camera.position, expectedKick, 'rotated recoil is applied in renderer units');
pre();
position(base.camera.position, expectedBase, 'pre-events restores the native camera position');

units = .02;
base.renderer.updatePosition();
other.renderer.updatePosition();
const scaledBase = new THREE.Vector3(4, -2, 10);
const scaledDirection = new THREE.Vector3(0, 0, 1).applyQuaternion(base.camera.quaternion);
post();
position(base.camera.position, scaledBase.clone().addScaledVector(scaledDirection, CT.getRecoilKickbackZ(behavior) * units),
  'runtime scale changes affect translation without changing scene-unit expressions');
pre();
position(base.camera.position, scaledBase, 'scaled offsets restore cleanly');

base.layer.setCamera3DFieldOfView(61);
post();
close(base.camera.fov, 61, 'inherited FOV follows a native FOV event');
CT.tweenFOV(behavior, 89, .2);
for (let i = 0; i < 20; i++) step();
close(base.camera.fov, 89, 'explicit tween reaches target and holds');
pre();
close(base.camera.fov, 61, 'events see the native FOV beneath the tween');
base.layer.setCamera3DFieldOfView(65);
post();
close(base.camera.fov, 89, 'held tween survives base FOV changes');
CT.releaseFOVTween(behavior, .2);
for (let i = 0; i < 16; i++) step();
close(base.camera.fov, 65, 'release tween returns to the latest native FOV');

CT.applyRecoil(behavior, 0, 0, 4);
step();
CT.setTargetLayer(behavior, 'Other');
position(base.camera.position, scaledBase, 'switching target restores the previous layer immediately');
post();
close(other.camera.fov, 73, 'new layer keeps its own native FOV');
const replacement = new THREE.PerspectiveCamera(57, 1, .1, 100);
other.renderer._threeCamera = replacement;
other.renderer.updatePosition();
post();
position(other.camera.position, new THREE.Vector3(6, -2, 10), 'replacing a camera restores the detached camera');
close(replacement.fov, 57, 'replacement camera establishes a new inherited FOV');
CT.dispose(scene, behavior);
position(replacement.position, new THREE.Vector3(6, -2, 10), 'destroy restores the last camera even after replacement');

const early = {};
CT.initialize(object, early);
CT.tweenFOV(early, 95, 1);
CT.doStepPostEvents(scene, object, early);
assert.ok(base.camera.fov > 65 && base.camera.fov < 66, 'a tween started before the first step starts at native FOV');
checks++;
CT.dispose(scene, early);
console.log(`CameraTweens3D passed ${checks} checks with installed Three.js r${THREE.REVISION} and LayerPixiRenderer.`);
