import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const context = vm.createContext({ console, gdjs: {} });
const load = url => vm.runInContext(fs.readFileSync(new URL(url, import.meta.url), 'utf8'), context);
load('../../tools/gdjs-harness/runtime/pixi-renderers/three.js');
const { THREE, gdjs } = context;

const manifest = JSON.parse(fs.readFileSync(new URL('./MeshDeformation.json', import.meta.url), 'utf8'));
const actions = manifest.eventsBasedBehaviors[0].eventsFunctions;
const run = (name, object, behavior, value) => {
  const event = actions.find(fn => fn.name === name).events[0];
  object.getBehavior = () => behavior;
  new Function('gdjs', 'THREE', 'runtimeScene', 'eventsFunctionContext', event.inlineCode)(
    gdjs, THREE, runtimeScene, { getObjects: () => [object], getBehaviorName: () => 'MeshDeformation', getArgument: () => value }
  );
};

load('../../Effects/Outline3D/Outline3D.runtime.js');
const outline = gdjs.__outline3D;
const scene = new THREE.Scene();
let inverseScale = .01;
scene.scale.set(inverseScale, -inverseScale, inverseScale);
const runtimeScene = { getRenderer3DInverseWorldScale: () => inverseScale };

function makeCube(x = 0) {
  const root = new THREE.Group();
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
  mesh.scale.set(100, 110, 120);
  root.position.x = x;
  root.add(mesh);
  scene.add(root);
  let subdivide = true;
  let inflate = 10;
  const behavior = {
    _getUpdateMode: () => 'On property change',
    _getSubdivideCubes: () => subdivide,
    _setSubdivideCubes: value => { subdivide = value; },
    _getSubdivision: () => 8,
    _getUseRelativeUnits: () => false,
    _getInflate: () => inflate,
    _setInflate: value => { inflate = value; },
    _getDisplacementMode: () => 'Custom Noise',
    _getRoughnessStrength: () => 0,
    _getCreviceShading: () => 0,
    _getBridgeSeams: () => false,
  };
  return { mesh, root, behavior, object: { get3DRendererObject: () => root, getRuntimeScene: () => runtimeScene } };
}

const a = makeCube();
const original = a.mesh.geometry;
outline.addOutline(null, a.object, { style: 'Hull + Edges', lightTaper: 70 });
const item = () => a.object.__outline3DState.items[0];
const oldHull = item().hullMesh;
run('doStepPreEvents', a.object, a.behavior);
const deform = gdjs.__meshDeformation;
assert.equal(deform.stateOf(a.behavior).affectedMeshCount, 1, 'outline children do not count as deformation targets');
assert.equal(deform.stateOf(a.behavior).vertexCount, 486, 'eight segments subdivide all six native cube faces');
assert.equal(oldHull.geometry, original, 'precondition: outline attached before deformation');
outline.tick(runtimeScene);
assert.equal(item().hullMesh.geometry, a.mesh.geometry, 'hull follows newly subdivided mesh');
assert.equal(oldHull.parent, null, 'the obsolete hull is detached');
assert.equal(item().hullMaterial.uniforms.lightTaper.value, .7, 'light taper survives outline refresh');

function faceX() {
  return a.mesh.localToWorld(new THREE.Vector3(
    a.mesh.geometry.attributes.position.getX(40), 0, 0
  )).x;
}
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-6, `expected ${expected}, got ${actual}`);
near(faceX(), .6);
inverseScale = .02;
scene.scale.set(inverseScale, -inverseScale, inverseScale);
run('doStepPreEvents', a.object, a.behavior);
near(faceX(), 1.2);
outline.tick(runtimeScene);

const previousEdges = item().edgeGeometry;
const hullMaterial = item().hullMaterial;
const previousNormals = a.mesh.geometry.getAttribute('smoothNormal');
const normalVersion = previousNormals.version;
let disposed = false;
previousEdges.addEventListener('dispose', () => { disposed = true; });
run('SetInflate', a.object, a.behavior, 20);
run('doStepPreEvents', a.object, a.behavior);
near(faceX(), 1.4);
outline.tick(runtimeScene);
assert.equal(item().hullMaterial, hullMaterial, 'in-place deformation preserves the hull material');
assert.ok(previousNormals.version > normalVersion, 'in-place deformation refreshes shared hull normals');
assert.notEqual(item().edgeGeometry, previousEdges, 'crease geometry follows in-place deformation');
assert.ok(disposed, 'obsolete edge buffer is disposed');

run('SetSubdivideCubes', a.object, a.behavior, false);
run('doStepPreEvents', a.object, a.behavior);
assert.equal(a.mesh.geometry.attributes.position.count, 24, 'turning subdivision off restores base topology');
assert.equal(deform.stateOf(a.behavior).vertexCount, 24, 'budget tracks restored topology');
outline.tick(runtimeScene);
assert.equal(item().hullMesh.geometry, a.mesh.geometry, 'outline follows the topology downgrade');
deform.dispose(a.behavior, a.object);
outline.tick(runtimeScene);
assert.equal(a.mesh.geometry, original, 'cleanup restores original geometry');
assert.equal(item().hullMesh.geometry, original, 'outline follows the restored original');
outline.removeOutline(a.object);

// 100-unit-wide objects separated by a 30-unit gap. A 20-unit search must miss.
const b = makeCube(0);
const c = makeCube(130);
let radius = 20;
for (const cube of [b, c]) {
  cube.behavior._getBlendNeighbors = () => true;
  cube.behavior._getBlendRadius = () => radius;
  run('doStepPreEvents', cube.object, cube.behavior);
}
run('doStepPreEvents', b.object, b.behavior);
assert.equal(deform.stateOf(b.behavior).blendNeighborCount, 0, 'out-of-range cube is excluded in scene units');
radius = 40;
run('RebuildMesh', b.object, b.behavior);
assert.equal(deform.stateOf(b.behavior).blendNeighborCount, 1, 'neighbour enters the search when the scene-unit radius grows');
deform.dispose(b.behavior, b.object);
deform.dispose(c.behavior, c.object);

// Compare real relief geometry with the pristine grid in both procedural modes.
const relief = makeCube(400);
let mode = 'Pattern Driven';
relief.behavior._getDisplacementMode = () => mode;
relief.behavior._getInflate = () => 0;
relief.behavior._getUseDirectPattern = () => true;
relief.behavior._getPatternType = () => 'Checker';
relief.behavior._getScaleX = () => 2.2;
relief.behavior._getScaleY = () => 2.2;
relief.behavior._getRoughnessStrength = () => .15;
run('doStepPreEvents', relief.object, relief.behavior);
const record = gdjs.__geometryController3D.getRecord(relief.root, relief.mesh);
const pattern = record.workingGeometry.attributes.position.array.slice();
assert.ok(pattern.some((value, i) => Math.abs(value - record.basePositions[i]) > .01), 'pattern relief physically moves vertices');
mode = 'Geological Weathering';
run('RebuildMesh', relief.object, relief.behavior);
const weathered = record.workingGeometry.attributes.position.array;
assert.ok(weathered.every(Number.isFinite), 'weathered positions stay finite');
assert.ok(weathered.some((value, i) => Math.abs(value - pattern[i]) > .01), 'weathering produces distinct relief');
deform.dispose(relief.behavior, relief.object);

// glTF buffers can store normals and positions in the same interleaved array.
const packed = makeCube(600);
const buffer = new THREE.InterleavedBuffer(new Float32Array([
  0, 0, 0, 0, 0, 1, 1, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0, 1,
]), 6);
const packedGeometry = new THREE.BufferGeometry();
packedGeometry.setAttribute('position', new THREE.InterleavedBufferAttribute(buffer, 3, 0));
packedGeometry.setAttribute('normal', new THREE.InterleavedBufferAttribute(buffer, 3, 3));
packed.mesh.geometry = packedGeometry;
run('doStepPreEvents', packed.object, packed.behavior);
const packedPosition = packed.mesh.geometry.attributes.position;
assert.equal(packedPosition.getX(1), 1);
near(packedPosition.getZ(1) * packed.mesh.scale.z, 10);
near(packedGeometry.attributes.position.getZ(1), 0);
deform.dispose(packed.behavior, packed.object);
assert.equal(gdjs.__geometryController3D.getLiveVertexCount(), 0, 'owned geometry accounting returns to zero');
console.log(`Scaled deformation, topology, and outline integration passed on Three.js r${THREE.REVISION}.`);
