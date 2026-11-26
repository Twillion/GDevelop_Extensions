import assert from 'node:assert/strict';
import fs from 'node:fs';
import { openHarness } from '../../demos/bench/harness.mjs';

function eventCodes(relativePath) {
  const extension = JSON.parse(fs.readFileSync(new URL(relativePath, import.meta.url), 'utf8'));
  return Object.fromEntries(extension.eventsBasedBehaviors[0].eventsFunctions.map(fn => [fn.name, fn.events[0].inlineCode]));
}

async function exercise(lodEvents, deformEvents, outlineSource) {
  const check = (condition, message) => { if (!condition) throw Error(message); };
  new Function(outlineSource)();
  const previousOnMessage = window.onmessage;
  let jobs = 0;
  const NativeWorker = window.Worker;
  window.Worker = class extends NativeWorker {
    postMessage(...args) {
      jobs++;
      return super.postMessage(...args);
    }
  };

  const scene = new THREE.Scene();
  let inverseScale = .01;
  scene.scale.set(inverseScale, -inverseScale, inverseScale);
  const root = new THREE.Group();
  root.position.set(700, 850, 20);
  scene.add(root);
  const geometry = new THREE.PlaneGeometry(100, 100, 20, 20);
  const sourceIndex = geometry.index;
  const material = new THREE.MeshBasicMaterial();
  const mesh = new THREE.Mesh(geometry, material);
  mesh.castShadow = true;
  root.add(mesh);
  const sibling = new THREE.Mesh(geometry, material);
  const cubeMaterials = new Array(6).fill(material);
  const grouped = new THREE.Mesh(new THREE.BoxGeometry(), cubeMaterials);
  root.add(grouped);
  root.children.unshift(root.children.pop());

  const main = new THREE.PerspectiveCamera();
  main.position.z = 500;
  const camera = new THREE.PerspectiveCamera();
  const rig = new THREE.Group();
  rig.add(camera);
  const runtimeScene = {
    getLayer: name => ({ getRenderer: () => ({ getThreeCamera: () => name === 'Gameplay' ? camera : main }) }),
    getRenderer3DInverseWorldScale: () => inverseScale,
  };
  const lod = {
    _getLOD1Distance: () => 5, _getLOD2Distance: () => 10, _getShadowCutoff: () => 8,
    _getLOD1Reduction: () => 50, _getLOD2Reduction: () => 80,
  };
  const deformation = {
    _getDisplacementMode: () => 'Custom Noise', _getRoughnessStrength: () => .1,
    _getCreviceShading: () => 0, _getBridgeSeams: () => false,
  };
  const object = {
    get3DRendererObject: () => root, getRuntimeScene: () => runtimeScene, getLayer: () => 'Gameplay',
    getBehavior: name => name === 'LOD' ? lod : deformation,
  };
  lod.owner = object;
  const run = (codes, name, behaviorName, args = {}) =>
    new Function('runtimeScene', 'eventsFunctionContext', codes[name])(runtimeScene, {
      getObjects: () => [object], getBehaviorName: () => behaviorName, getArgument: key => args[key],
    });
  const lodEvent = (name, args) => run(lodEvents, name, 'LOD', args);
  const deformEvent = name => run(deformEvents, name, 'Deform');
  const position = distance => {
    rig.position.copy(root.getWorldPosition(new THREE.Vector3()));
    camera.position.set(distance * inverseScale * 100, 0, 0);
  };
  const step = distance => { position(distance); lodEvent('doStepPostEvents'); };
  const ready = async state => {
    for (let i = 0; state.isDecimating && i < 200; i++) await new Promise(resolve => setTimeout(resolve, 10));
    check(state.isDecimationComplete, 'real worker finishes decimation');
  };

  gdjs.__outline3D.addOutline(runtimeScene, object, { style: 'Hull + Edges' });
  const item = () => object.__outline3DState.items.find(entry => entry.parentMesh === mesh);
  lodEvent('onCreated');
  check(window.onmessage === previousOnMessage, 'runtime does not replace the window message handler');
  step(12);
  const api = gdjs.__autoMeshLOD3D;
  const state = api.getState(lod);
  check(state.currentLOD === 0 && state.currentTriangles === 800, 'pending tiers keep full topology and truthful counts');
  check(grouped.geometry.index.count === 36, 'grouped materials are left intact');
  await ready(state);
  step(4);
  check(state.currentLOD === 0 && mesh.castShadow, 'near camera on the object layer preserves full topology and shadows');
  step(5.5);
  check(state.currentLOD === 1 && state.currentTriangles < 800, 'named layer camera enters LOD1 in metres');
  check(mesh.geometry !== geometry && sibling.geometry.index === sourceIndex, 'LOD swaps private indices without modifying a shared source');
  gdjs.__outline3D.tick(runtimeScene);
  check(item().hullMesh.geometry === mesh.geometry, 'outline hull follows LOD geometry');
  const oldEdges = item().edgeGeometry;
  step(11);
  check(state.currentLOD === 2 && !mesh.castShadow, 'far camera enters LOD2 and suppresses casting');
  gdjs.__outline3D.tick(runtimeScene);
  check(item().edgeGeometry !== oldEdges, 'outline edges refresh when LOD index changes');
  const renderer = new THREE.WebGLRenderer({ antialias: false });
  const view = new THREE.OrthographicCamera(-2, 2, 2, -2, .1, 20);
  view.position.copy(root.getWorldPosition(new THREE.Vector3()));
  view.position.z += 5;
  renderer.setSize(64, 64);
  let drawnIndexCount;
  mesh.onAfterRender = (_renderer, _scene, _camera, drawnGeometry) => {
    drawnIndexCount = drawnGeometry.index.count;
  };
  renderer.render(scene, view);
  check(drawnIndexCount === state.currentTriangles * 3 && renderer.getContext().getError() === 0, 'the reduced geometry and outline render in WebGL');
  renderer.dispose();
  step(9.5);
  check(state.currentLOD === 2, 'hysteresis holds LOD2 near the boundary');
  step(8.8);
  check(state.currentLOD === 1, 'LOD2 releases below its inward threshold');
  step(4.7);
  check(state.currentLOD === 1, 'hysteresis holds LOD1 near the boundary');
  step(4.4);
  check(state.currentLOD === 0 && mesh.castShadow, 'LOD0 and shadows restore at near range');
  inverseScale = .02;
  scene.scale.set(inverseScale, -inverseScale, inverseScale);
  step(5.5);
  check(state.currentLOD === 1, 'world-scale changes leave metre thresholds consistent');

  // MeshDeformation can start after LOD has already swapped indices.
  deformEvent('doStepPreEvents');
  const owner = gdjs.__geometryController3D.getRecord(root, mesh);
  check(owner.originalGeometry === geometry, 'deformation captures the full pristine geometry');
  const deformedIndex = mesh.geometry.index;
  step(12);
  check(mesh.geometry === owner.workingGeometry && mesh.geometry.index === deformedIndex && state.currentLOD === 0, 'LOD yields to deformation');
  gdjs.__outline3D.tick(runtimeScene);
  check(item().hullMesh.geometry === owner.workingGeometry, 'outline follows the deformed mesh after LOD yields');
  gdjs.__meshDeformation.dispose(deformation, object);
  step(11);
  await ready(state);
  step(11);
  check(state.currentLOD === 2, 'LOD resumes after deformation releases its geometry');
  lodEvent('onDeActivate');
  check(mesh.geometry === geometry && mesh.castShadow, 'deactivation restores shared source and casting');

  // Replace a model child while the worker has its previous geometry snapshot.
  step(11);
  root.remove(mesh);
  const replacement = new THREE.Mesh(new THREE.PlaneGeometry(50, 50, 10, 10), material);
  root.add(replacement);
  step(11);
  await ready(state);
  step(11);
  check(state.originalTriangles === 200 && state.currentLOD === 2, 'model replacement discards old worker output and reduces the new mesh');
  step(2);
  check(!replacement.castShadow, 'near range does not turn on shadows for a non-caster');
  lodEvent('onDestroy');
  check(replacement.geometry.index.count === 600, 'destruction restores replacement source indices');
  const proxy = await api.bakeHLODCluster([object], 100);
  check(proxy.positions.length > 0 && proxy.normals.length > 0 && proxy.uvs.length > 0 && proxy.indices.length > 0, 'HLOD data survives worker transfer');
  check(jobs >= 4, 'decimation ran through actual browser workers');
  window.Worker = NativeWorker;
  return { revision: THREE.REVISION, workerJobs: jobs };
}

const lod = eventCodes('./AutoMeshLOD3D.json');
const deformation = eventCodes('../MeshDeformation/MeshDeformation.json');
const outline = fs.readFileSync(new URL('../../Effects/Outline3D/Outline3D.runtime.js', import.meta.url), 'utf8');
const harness = await openHarness();
try {
  const args = [lod, deformation, outline].map(value => JSON.stringify(value)).join(',');
  const result = await harness.evaluateRaw(`(${exercise.toString()})(${args})`);
  assert.deepEqual(harness.errors, []);
  console.log('Generated LOD, mesh ownership, and browser worker checks passed:', result);
} finally {
  harness.close();
}
