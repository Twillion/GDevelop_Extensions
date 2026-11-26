import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';

const here = new URL('.', import.meta.url);
let cleanup;
const context = vm.createContext({ console, performance, gdjs: {
  registerRuntimeSceneUnloadedCallback: fn => { cleanup = fn; },
} });
for (const file of ['../../tools/gdjs-harness/runtime/pixi-renderers/three.js',
  '../../Materials/MaterialMaster/ShaderChain.runtime.js', 'AdvancedLighting3D.runtime.js']) {
  vm.runInContext(fs.readFileSync(new URL(file, here), 'utf8'), context);
}
const { THREE: T, gdjs } = context, AL = gdjs.__advancedLighting3D;
// Validate the shipped API, not just the readable runtime: removing a runtime export must not
// strand an event action/condition/expression in the generated extension.
const extension = JSON.parse(fs.readFileSync(new URL('AdvancedLighting3D.json', here), 'utf8'));
const functions = [...extension.eventsFunctions,
  ...extension.eventsBasedBehaviors.flatMap(behavior => behavior.eventsFunctions),
  ...extension.eventsBasedObjects.flatMap(object => object.eventsFunctions)];
const names = extension.eventsFunctions.map(fn => fn.name);
assert.equal(extension.version, '4.4.0');
assert.ok(!names.includes('ToggleDebugVisualizer'), 'remove the empty clustered-light visualizer action');
assert.ok(names.includes('ToggleProbeDebugVisualizer'), 'preserve the working probe visualizer');
const runtimeSource = fs.readFileSync(new URL('AdvancedLighting3D.runtime.js', here), 'utf8');
let runtimeCopies = 0;
const calledMethods = new Set();
for (const fn of functions) for (const event of fn.events) {
  const code = event.inlineCode;
  if (code.includes('var RUNTIME_VERSION')) {
    assert.ok(code.includes(runtimeSource), 'generated lifecycle code must embed the current runtime');
    runtimeCopies++;
  }
  for (const [, method] of code.matchAll(/\bAL\.([A-Za-z_$][\w$]*)\s*\(/g)) {
    calledMethods.add(method);
    assert.equal(typeof AL[method], 'function', fn.name + ' calls missing runtime method ' + method);
  }
}
assert.ok(runtimeCopies > 0);
for (const method of ['setVolumetricFogDensity', 'setVolumetricAnisotropy',
  'setVolumetricFogEnabled', 'toggleDebugVisualizer']) assert.equal(AL[method], undefined);
console.log(`PASS generated API: ${functions.length} functions, ${calledMethods.size} linked runtime methods, current runtime embedded`);
function fixture() {
  const root = new T.Scene(), camera = new T.PerspectiveCamera(60, 1, 1, 5000);
  camera.position.set(0, -600, 500); camera.lookAt(0, 0, 0);
  const renderer = { capabilities: { isWebGL2: true }, shadowMap: { enabled: false },
    getContext: () => ({ MAX_TEXTURE_IMAGE_UNITS: 1, getParameter: () => 16 }),
    getDrawingBufferSize: v => v.set(320, 180) };
  const scene = { getGame: () => ({ getRenderer: () => ({ getThreeRenderer: () => renderer }) }),
    getLayer: () => ({ getRenderer: () => ({ getThreeScene: () => root, getThreeCamera: () => camera }) }) };
  const state = AL.registerSceneManager(scene);
  return { root, scene, state };
}
{
  const { root, scene, state } = fixture(); AL.setShadowMode(scene, 'Off');
  for (const field of ['enableVolumetricFog', 'volumetricFogDensity', 'volumetricAnisotropy',
    'showDebugVisualizer', 'debugGroup', 'sdfAutoVolume']) assert.ok(!(field in state), field + ' was removed');
  const material = new T.MeshStandardMaterial(), geometry = new T.BoxGeometry();
  let mapReads = 0;
  Object.defineProperty(material, 'normalMap', { get() { mapReads++; return null; } });
  const first = new T.Mesh(geometry, material), second = new T.Mesh(geometry, material);
  root.add(first, second);
  let walks = 0;
  const traverse = root.traverse;
  root.traverse = function (fn) { walks++; return traverse.call(this, fn); };
  AL.doStepPostEvents(scene);
  assert.equal(walks, 2, 'one shared material/budget walk plus Sun discovery; no second material walk');
  assert.equal(state.discoveredMaterials.size, 1, 'shared materials are discovered once');
  assert.equal(mapReads, 1, 'texture pressure is inspected once per unique shared material');
  assert.ok(material.__alInjection, 'discovery injects material in the same frame');
  const replacement = new T.MeshStandardMaterial();
  for (const key of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap']) replacement[key] = {};
  first.material = replacement; root.remove(second);
  walks = 0; AL.doStepPostEvents(scene);
  assert.equal(walks, 2);
  assert.equal(state.textureUnitBudget.material, 7, 'six authored maps plus r185 DFG lookup are charged immediately');
  assert.ok(replacement.__alInjection, 'an external swap receives lighting immediately');
  assert.equal(state.discoveredMaterials.size, 1, 'the discovery snapshot drops departed materials');
  assert.ok(!state.discoveredMaterials.has(material));
  first.material = new T.MeshPhysicalMaterial({ transmission: 1 });
  AL.doStepPostEvents(scene);
  assert.equal(state.textureUnitBudget.material, 2, 'DFG plus renderer-owned transmission sampler');
  cleanup(scene);
  assert.equal(state.discoveredMaterials.size, 0);
  console.log('PASS actual frame callback: one shared walk, immediate material swaps, bounded discovery snapshot');
}
const object = { getX: () => 0, getY: () => 0, getZ: () => 200, getRenderer: () => null };
for (const options of [
  { lightType: 'AreaCapsule', castShadow: true },
  { lightType: 'Point', castShadow: true, shadowTechnique: 'SDF' },
  { lightType: 'Spot', castShadow: true, shadowTechnique: 'None' },
]) {
  const { scene, state } = fixture();
  AL.registerLight(scene, object, {}, options);
  AL.__internals.refreshTextureUnitBudget(state, scene);
  assert.equal(state.textureUnitBudget.localMapsRequested, false);
  assert.equal(state.localMapsArmed, false, 'non-map lights must not arm map samplers');
  cleanup(scene);
}
{
  const { scene, state } = fixture();
  AL.applySceneShadowSettings(scene, { localShadowBackend: 'Owned' });
  const behavior = {};
  const light = AL.registerLight(scene, object, behavior, { lightType: 'Point', castShadow: true });
  AL.__internals.refreshTextureUnitBudget(state, scene);
  assert.equal(state.textureUnitBudget.localCost, 4, 'owned points use no duplicated native samplers');
  assert.equal(state.localMapsArmed, true);
  AL.applySceneShadowSettings(scene, { localShadowBackend: 'Native' });
  AL.__internals.refreshTextureUnitBudget(state, scene);
  assert.equal(state.textureUnitBudget.localCost, 4, 'points also use owned maps under the Native setting');
  light.active = false;
  AL.__internals.refreshTextureUnitBudget(state, scene);
  assert.equal(state.textureUnitBudget.localMapsRequested, true, 'an armed shader permutation stays stable');
  cleanup(scene);
}
console.log('PASS map arming eligibility, stable armed permutation and owned point sampler accounting');
{
  const parent = new T.Group(), caster = new T.Mesh(new T.BoxGeometry(), new T.MeshStandardMaterial());
  parent.position.x = 150; parent.scale.setScalar(100); parent.add(caster); parent.updateMatrixWorld(true);
  assert.equal(AL.__internals.moverAffectsLight(caster, {
    lightType: 'Point', radius: 1, worldPosition: new T.Vector3(),
  }), true, 'parent scale must enlarge caster bounds when testing influence');
  console.log('PASS caster influence includes inherited scale');
}
