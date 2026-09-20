/**
 * test-runtime.mjs
 * Comprehensive unit test suite for SimpleAdvancedLighting3D.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert';

const here = path.dirname(fileURLToPath(import.meta.url));

console.log('--- SimpleAdvancedLighting3D Test Suite ---\n');

// 1. Validate Extension JSON Manifest
console.log('1. Validating SimpleAdvancedLighting3D.json manifest...');
const jsonPath = path.join(here, 'SimpleAdvancedLighting3D.json');
assert.ok(fs.existsSync(jsonPath), 'SimpleAdvancedLighting3D.json must exist');

const rawJson = fs.readFileSync(jsonPath, 'utf8');
const manifest = JSON.parse(rawJson);
assert.ok(!rawJson.includes('Light3D::'), 'Custom lights must not depend on the separate Light3D extension');

assert.strictEqual(manifest.name, 'SimpleAdvancedLighting3D');
assert.strictEqual(manifest.category, '3D');
assert.ok(
  manifest.eventsBasedObjects && manifest.eventsBasedObjects.length === 3,
  'Must declare 3 custom 3D objects in eventsBasedObjects so GDevelop shows them in Add Object list'
);

const customObjectNames = manifest.eventsBasedObjects.map((o) => o.name);
assert.ok(customObjectNames.includes('ClusteredSpotLight3D'), 'Must include ClusteredSpotLight3D');
assert.ok(customObjectNames.includes('ClusteredPointLight3D'), 'Must include ClusteredPointLight3D');
assert.ok(customObjectNames.includes('ClusteredDirectionalLight3D'), 'Must include ClusteredDirectionalLight3D');

manifest.eventsBasedObjects.forEach((obj) => {
  assert.strictEqual(obj.is3D, true, `${obj.name} must have is3D: true`);
  assert.strictEqual(obj.isAnimatable, false, `${obj.name} must have isAnimatable: false`);
  assert.strictEqual(obj.isUsingLegacyInstancesRenderer, false, `${obj.name} must use GDevelop's modern 3D instances renderer`);
  const onCreated = obj.eventsFunctions.find((fn) => fn.name === 'onCreated');
  assert.ok(!onCreated.private, `${obj.name} lifecycle function must not be private`);
  assert.ok(onCreated.events[0].inlineCode.includes('object.getInstanceContainer()'), `${obj.name} must register against its rendering container`);
  assert.ok(obj.propertyDescriptors && obj.propertyDescriptors.length > 0, `${obj.name} must declare propertyDescriptors`);

  // A built-in 3D placeholder keeps the custom object independent of the Light3D extension.
  assert.ok(obj.objects && obj.objects.length >= 1, `${obj.name} must have at least 1 child object for 3D IDE recognition`);
  const child = obj.objects[0];
  assert.strictEqual(child.type, 'Scene3D::Cube3DObject', `${obj.name} child must be a built-in 3D cube`);
  assert.strictEqual(child.name, 'LightGizmo3D', `${obj.name} child name must be LightGizmo3D`);
  assert.strictEqual(child.content.isCastingShadow, false, `${obj.name} editor proxy must not cast shadows`);
  assert.match(child.persistentUuid, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-8[0-9a-f]{3}-[0-9a-f]{12}$/i);
  assert.ok(obj.instances && obj.instances.length >= 1, `${obj.name} must have an initial instance in instances[]`);
  assert.strictEqual(obj.instances[0].name, 'LightGizmo3D', `${obj.name} instance name must be LightGizmo3D`);
  assert.match(obj.instances[0].persistentUuid, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-8[0-9a-f]{3}-[0-9a-f]{12}$/i);

  // Verify ShadowBias property descriptor
  const propNames = obj.propertyDescriptors.map((p) => p.name);
  assert.ok(propNames.includes('ShadowBias'), `${obj.name} must include ShadowBias property`);
  if (obj.name !== 'ClusteredDirectionalLight3D') {
    assert.strictEqual(obj.propertyDescriptors.find((p) => p.name === 'Radius').value, '2', `${obj.name} default reach must be 2 m`);
  }

  // Verify Directional light has NO ShadowFilter (uses CSM), while Spot light has ShadowFilter
  if (obj.name === 'ClusteredDirectionalLight3D') {
    assert.ok(!propNames.includes('ShadowFilter'), 'ClusteredDirectionalLight3D must not have ShadowFilter (uses CSM)');
    assert.ok(propNames.includes('CSMCascades'), 'ClusteredDirectionalLight3D must have CSMCascades');
  }
  if (obj.name === 'ClusteredSpotLight3D') {
    assert.ok(propNames.includes('ShadowFilter'), 'ClusteredSpotLight3D must have ShadowFilter');
    assert.strictEqual(obj.propertyDescriptors.find((p) => p.name === 'CastShadows').value, 'false', 'Pending spot shadows must default off');
    assert.ok(obj.propertyDescriptors.find((p) => p.name === 'SpotAngle').description.includes('axis'), 'Spot angle must be explained as a half-angle');
    const shadowCondition = obj.eventsFunctions.find((f) => f.name === 'IsCastingShadows');
    assert.ok(shadowCondition.events[0].inlineCode.includes('returnValue = false'), 'Spot shadow condition must not claim an unimplemented map');
  }

  const fnNames = obj.eventsFunctions.map((f) => f.name);
  assert.ok(fnNames.includes('onCreated'), `${obj.name} must include onCreated lifecycle hook`);
  assert.ok(fnNames.includes('doStepPreEvents'), `${obj.name} must include doStepPreEvents lifecycle hook`);
  assert.ok(fnNames.includes('onDestroy'), `${obj.name} must include onDestroy lifecycle hook`);
  assert.ok(fnNames.includes('SetShadowBias'), `${obj.name} must include SetShadowBias action`);
  assert.ok(fnNames.includes('ShadowBias'), `${obj.name} must include ShadowBias expression`);

  // Verify recommended setup note in descriptions for spot
  if (obj.name === 'ClusteredSpotLight3D') {
    assert.ok(obj.description.includes('Recommended:'), `${obj.name} description must include recommended setup`);
  }
});
const childUuids = manifest.eventsBasedObjects.flatMap((obj) => [
  obj.objects[0].persistentUuid,
  obj.instances[0].persistentUuid,
]);
assert.strictEqual(new Set(childUuids).size, childUuids.length, 'Placeholder UUIDs must be unique');

const behaviorNames = manifest.eventsBasedBehaviors.map((b) => b.name);
assert.ok(behaviorNames.includes('SimpleShadowObject3D'), 'Must include SimpleShadowObject3D behavior');
assert.ok(behaviorNames.includes('SimpleLightingManager3D'), 'Must include SimpleLightingManager3D behavior');
assert.ok(behaviorNames.includes('ClusteredLight3D'), 'Must include ClusteredLight3D behavior');

// Verify ShadowBias on behaviors
const shadowObjBeh = manifest.eventsBasedBehaviors.find((b) => b.name === 'SimpleShadowObject3D');
assert.ok(shadowObjBeh.propertyDescriptors.map((p) => p.name).includes('shadowBias'), 'SimpleShadowObject3D must have shadowBias property');

const managerBeh = manifest.eventsBasedBehaviors.find((b) => b.name === 'SimpleLightingManager3D');
assert.ok(managerBeh.propertyDescriptors.map((p) => p.name).includes('defaultShadowBias'), 'SimpleLightingManager3D must have defaultShadowBias property');

// Verify Scene Functions: SetGlobalShadowBias & GlobalShadowBias
const sceneFnNames = manifest.eventsFunctions.map((f) => f.name);
assert.ok(sceneFnNames.includes('SetGlobalShadowBias'), 'Manifest must include SetGlobalShadowBias action');
assert.ok(sceneFnNames.includes('GlobalShadowBias'), 'Manifest must include GlobalShadowBias expression');

const generatedFunctions = [
  ...manifest.eventsFunctions,
  ...manifest.eventsBasedObjects.flatMap((o) => o.eventsFunctions),
  ...manifest.eventsBasedBehaviors.flatMap((b) => b.eventsFunctions || []),
];
for (const fn of generatedFunctions) {
  for (const event of fn.events || []) {
    if (event.inlineCode) new Function('eventsFunctionContext', 'objects', event.inlineCode);
  }
}

console.log('  Manifest structure (3D objects, editor proxies, honest pending shadows): PASS');

// 2. Test Kelvin to Linear RGB conversion
console.log('\n2. Testing Kelvin Blackbody color temperature conversion...');
// Mock environment
let postEventsCallback = null;
let postEventsRegistrationCount = 0;
let editorPostStepCallback = null;
let unloadedCallback = null;
let registeredShaderInjector = null;
let unregisteredShaderInjector = null;

globalThis.gdjs = {
  registerRuntimeScenePostEventsCallback: (cb) => { postEventsCallback = cb; postEventsRegistrationCount++; },
  registerInGameEditorPostStepCallback: (cb) => { editorPostStepCallback = cb; },
  registerRuntimeSceneUnloadedCallback: (cb) => { unloadedCallback = cb; },
  registerBehavior: () => {},
  __m3dShaderChain: {
    register: (inj) => { registeredShaderInjector = inj; },
    unregister: (id) => { unregisteredShaderInjector = id; },
    install: (mat) => { mat.__installed = true; },
    ensureAll: () => {},
  },
};

const mockTransform = (initial = 0) => ({
  x: initial, y: initial, z: initial,
  set(x, y, z) { this.x = x; this.y = y; this.z = z; },
  copy(other) { this.x = other.x; this.y = other.y; this.z = other.z; return this; },
});

class MockGroup {
  constructor() {
    this.name = '';
    this.parent = null;
    this.children = [];
    this.position = mockTransform();
    this.rotation = mockTransform();
    this.scale = mockTransform(1);
  }
  add(child) {
    this.children.push(child);
    child.parent = this;
  }
  remove(child) {
    const idx = this.children.indexOf(child);
    if (idx >= 0) this.children.splice(idx, 1);
    if (child.parent === this) child.parent = null;
  }
}

globalThis.THREE = {
  Vector3: class { constructor(x=0, y=0, z=0) { this.x = x; this.y = y; this.z = z; } applyMatrix4() { return this; } transformDirection() { return this; } normalize() { return this; } },
  Vector2: class { constructor(x=0, y=0) { this.x = x; this.y = y; } set(x, y) { this.x = x; this.y = y; } },
  Group: MockGroup,
  BufferGeometry: class { setAttribute() {} dispose() { this.disposed = true; } },
  Float32BufferAttribute: class { constructor() {} },
  LineBasicMaterial: class { constructor() {} dispose() { this.disposed = true; } },
  LineSegments: class { constructor(geometry, material) { this.geometry = geometry; this.material = material; this.parent = null; } },
  OctahedronGeometry: class { constructor() {} },
  SphereGeometry: class { dispose() { this.disposed = true; } },
  WireframeGeometry: class { constructor() {} },
  RingGeometry: class { constructor() {} dispose() { this.disposed = true; } },
  MeshBasicMaterial: class { constructor() {} dispose() { this.disposed = true; } },
  Mesh: class { constructor(geometry, material) { this.geometry = geometry; this.material = material; this.parent = null; } },
  PointLight: class { constructor() { this.color = { setRGB: () => {} }; this.parent = null; } },
  SpotLight: class {
    constructor() {
      this.color = { setRGB: () => {} };
      this.parent = null;
      this.target = { position: mockTransform(), parent: null };
    }
  },
  DataTexture: class { constructor(data, width, height) { this.image = { data, width, height }; } dispose() { this.disposed = true; } },
  DirectionalLight: class {
    constructor(color, intensity) {
      this.color = { setRGB: () => {} };
      this.intensity = intensity;
      this.castShadow = false;
      this.shadow = {
        bias: 0,
        camera: { near: 0.1, far: 100 },
      };
      this.position = { set: () => {} };
      this.target = { position: { copy: () => ({ add: () => {} }) }, parent: null };
      this.parent = null;
    }
  },
  RGBAFormat: 1023,
  FloatType: 1015,
  RGIntegerFormat: 1030,
  UnsignedIntType: 1014,
  RedIntegerFormat: 1031,
  UnsignedShortType: 1012,
};

// Load runtime
const runtimePath = path.join(here, 'SimpleAdvancedLighting3D.runtime.js');
const runtimeCode = fs.readFileSync(runtimePath, 'utf8');
eval(runtimeCode);

const sal = globalThis.gdjs.__simpleAdvancedLighting3D;
assert.ok(sal, 'Runtime global gdjs.__simpleAdvancedLighting3D must exist');

// Test Candlelight (1900K) -> warm red/orange
const candle = sal.kelvinToLinearRGB(1900);
assert.ok(candle[0] > candle[1] && candle[1] > candle[2], '1900K must have R > G > B (warm red/orange)');
console.log(`  1900K Candlelight RGB: [${candle.map((v) => v.toFixed(3)).join(', ')}] -> PASS`);

// Test Daylight (6500K) -> neutral
const daylight = sal.kelvinToLinearRGB(6500);
assert.ok(daylight[0] > 0.8 && daylight[1] > 0.8 && daylight[2] > 0.8, '6500K must be balanced white');
console.log(`  6500K Daylight RGB: [${daylight.map((v) => v.toFixed(3)).join(', ')}] -> PASS`);

// Test Overcast (8500K) -> cool blue tint
const overcast = sal.kelvinToLinearRGB(8500);
assert.ok(overcast[2] > overcast[0], '8500K must have Blue > Red');
console.log(`  8500K Overcast RGB: [${overcast.map((v) => v.toFixed(3)).join(', ')}] -> PASS`);

// 3. Test Quality Presets
console.log('\n3. Testing Quality Presets...');
const presets = sal.QUALITY_PRESETS;
assert.ok(presets.Low && presets.Balanced && presets.High, 'Must define Low, Balanced, High');
assert.strictEqual(presets.Low.maxLights, 64);
assert.strictEqual(presets.Balanced.maxLights, 128);
assert.strictEqual(presets.High.maxLights, 256);
assert.strictEqual(presets.Balanced.csmCascades, 2);
assert.strictEqual(presets.High.csmCascades, 3);
console.log('  Quality presets verification: PASS');

// 4. Test GDevelop Host CustomRuntimeObject3D Lifecycle (eventsBasedObjects integration)
console.log('\n4. Testing GDevelop eventsBasedObjects host object lifecycle...');

const mockThreeScene = new globalThis.THREE.Group();
mockThreeScene.traverse = function (cb) {
  cb({
    isMesh: true,
    material: {
      isMeshStandardMaterial: true,
      needsUpdate: false,
    },
  });
};

const mockScene = {
  getGame: () => ({
    getRenderer: () => ({
      getThreeRenderer: () => ({ capabilities: { isWebGL2: true } }),
      getCanvas: () => ({ width: 1920, height: 1080 }),
    }),
  }),
  getLayer: () => ({
    getRenderer: () => ({
      getThreeCamera: () => ({
        near: 0.1,
        far: 1000,
        matrixWorldInverse: { elements: [] },
      }),
      getThreeScene: () => mockThreeScene,
    }),
  }),
};

// Verify post events callback was registered by runtime
assert.ok(typeof postEventsCallback === 'function', 'gdjs.registerRuntimeScenePostEventsCallback must register a callback');

// Create a mock GDevelop CustomRuntimeObject3D
const mockRendererGroup = new globalThis.THREE.Group();
const mockHostSpot = {
  _getIntensity: () => 35,
  _getRadius: () => 14,
  _getSpotAngle: () => 50,
  _getPenumbra: () => 0.3,
  _getColorMode: () => 'Kelvin',
  _getTemperatureK: () => 4000,
  _getCastShadows: () => true,
  _getShadowFilter: () => 'PCF',
  _getMobility: () => 'Movable',
  getX: () => 100,
  getY: () => 200,
  getZ: () => 50,
  getAngle: () => 0,
  getRotationX: () => 0,
  getRotationY: () => 0,
  get3DRendererObject: () => mockRendererGroup,
  getInstanceContainer: () => mockScene,
};

// Initialize host light as GDevelop would in onCreated
const spotState = sal.initHostLight(mockHostSpot, 'Spot', { getInstanceContainer: () => mockScene });
assert.ok(spotState, 'initHostLight must return HostLightState');
assert.strictEqual(sal.getHostLight(mockHostSpot), spotState, 'getHostLight must return registered HostLightState');
assert.strictEqual(spotState.getIntensity(), 35, 'Intensity must match host object getter');
assert.strictEqual(spotState.getRadius(), 14, 'Radius must match host object getter');
assert.strictEqual(spotState.getSpotAngle(), 50, 'SpotAngle must match host object getter');
assert.strictEqual(spotState.getColorMode(), 'Kelvin', 'ColorMode must match host object getter');
assert.strictEqual(spotState.getTemperatureK(), 4000, 'TemperatureK must match host object getter');
assert.strictEqual(spotState.isCastingShadow(), true, 'CastShadows must be true');

// Verify default shadow bias on host light
assert.strictEqual(spotState.getShadowBias(), 0.001, 'Default spot shadow bias must be 0.001');

// Test shadow bias update
spotState.setShadowBias(0.0025);
assert.strictEqual(spotState.getShadowBias(), 0.0025, 'setShadowBias must update shadow bias');

// Verify child gizmo instance hiding at runtime
let childHidden = false;
let childRendererVisible = true;
let childIntensity = 1;
mockHostSpot._instanceContainer = {
  getAdhocListOfAllInstances: () => [
    {
      hide: (val) => { childHidden = val; },
      setIntensity: (val) => { childIntensity = val; },
      get3DRendererObject: () => ({
        set visible(v) { childRendererVisible = v; },
        get visible() { return childRendererVisible; },
        intensity: 1,
      }),
    },
  ],
};
spotState.attachGizmo();
assert.strictEqual(childHidden, true, 'LightGizmo3D child instance must be hidden at runtime');
assert.strictEqual(childRendererVisible, false, 'LightGizmo3D child 3D mesh must be hidden at runtime');
assert.strictEqual(childIntensity, 0, 'LightGizmo3D child light intensity must be silenced to 0 at runtime');

// Verify gizmo was attached as child of mockRendererGroup
assert.ok(spotState.gizmo, 'Gizmo must be generated');
assert.strictEqual(spotState.gizmo.parent, mockRendererGroup, 'Gizmo must attach to host 3D root');
assert.strictEqual(spotState.gizmo.visible, false, 'Runtime gizmo must not show in game renders');

const oldGizmo = spotState.gizmo;
spotState.setRadius(20);
assert.notStrictEqual(spotState.gizmo, oldGizmo, 'Radius change must rebuild the reach gizmo');
assert.strictEqual(oldGizmo.parent, null, 'Old gizmo must detach on radius change');
assert.strictEqual(oldGizmo.children[0].geometry.disposed, true, 'Old gizmo geometry must be disposed');
spotState.setSpotAngle(60);
assert.strictEqual(spotState.gizmoAngle, 60, 'Angle change must update the cone gizmo');

const sceneState = sal.getSceneState(mockScene);
assert.ok(sceneState.lights.has(spotState), 'Spot light must be registered in scene state');

const spotManifest = manifest.eventsBasedObjects.find((o) => o.name === 'ClusteredSpotLight3D');
const createdCode = spotManifest.eventsFunctions.find((f) => f.name === 'onCreated').events[0].inlineCode;
const unrelatedChildContainer = { getScene: () => ({}) };
new Function('eventsFunctionContext', 'objects', createdCode)(
  { getInstanceContainer: () => unrelatedChildContainer }, [mockHostSpot]
);
assert.strictEqual(postEventsRegistrationCount, 1, 'Repeated embedded runtime must register only one scene callback');
assert.strictEqual(sal.getHostLight(mockHostSpot), spotState, 'Generated onCreated must reuse the existing host light');
const secondHost = {
  ...mockHostSpot,
  get3DRendererObject: () => new globalThis.THREE.Group(),
  getInstanceContainer: () => mockScene,
};
let staleHostDisposed = false;
const staleState = {
  hostObject: secondHost,
  _lightType: 'Spot',
  onDestroy: () => { staleHostDisposed = true; sceneState.unregisterLight(staleState); },
};
sceneState.registerLight(staleState);
new Function('eventsFunctionContext', 'objects', createdCode)(
  { getInstanceContainer: () => unrelatedChildContainer }, [secondHost]
);
const secondState = sal.getHostLight(secondHost);
assert.ok(staleHostDisposed, 'Re-import must remove stale light state for the same host');
assert.strictEqual(secondState.scene, mockScene, 'onCreated must use the object rendering container, not the context child container');
assert.ok(sceneState.lights.has(secondState), 'Light must register in the rendered scene');
sal.destroyHostLight(secondHost);
spotState.setRadius(20);
spotState.setSpotAngle(60);
spotState.setShadowBias(0.0025);

// Test dynamic updates
spotState.setIntensity(50);
assert.strictEqual(spotState.getIntensity(), 50, 'setIntensity must update intensity');

sal.syncHostLight(mockHostSpot);

// Test host Directional Sun
const mockHostSun = {
  _getIntensity: () => 1.5,
  _getColorMode: () => 'RGB',
  _getColour: () => '255;250;240',
  _getCastShadows: () => true,
  _getShadowBias: () => 0.0007,
  _getCSMCascades: () => '3',
  _getMaxDistance: () => 120,
  getX: () => 0,
  getY: () => 0,
  getZ: () => 200,
  getAngle: () => 45,
  getRotationX: () => 30,
  getRotationY: () => 0,
  get3DRendererObject: () => new globalThis.THREE.Group(),
  getInstanceContainer: () => mockScene,
};

const sunState = sal.initHostLight(mockHostSun, 'Directional', { getInstanceContainer: () => mockScene });
assert.strictEqual(sceneState.sunObject, sunState, 'Directional light must be tracked as sunObject in sceneState');
assert.strictEqual(sunState.getShadowBias(), 0.0007, 'Directional sun must read custom ShadowBias');
assert.ok(sunState.light, 'Directional sun must instantiate THREE.DirectionalLight');
assert.strictEqual(sunState.light.parent, mockThreeScene, 'THREE.DirectionalLight must be attached to threeScene');
assert.strictEqual(sunState.light.shadow.bias, -0.0007, 'Directional light shadow bias must be negative of host bias');

// Test Scene Global Shadow Bias
assert.strictEqual(sal.getGlobalShadowBias(mockScene), 0.001, 'Default scene shadow bias must be 0.001');
sal.setGlobalShadowBias(mockScene, 0.003);
assert.strictEqual(sal.getGlobalShadowBias(mockScene), 0.003, 'setGlobalShadowBias must update scene default');

// Test light data texture packing and ShaderChain injection
sal.updateFrame(mockScene);
assert.ok(Math.abs(sceneState.lightDataArray[13] - 0.0025) < 1e-5, 'Light data texture slot idx+13 must pack spot shadow bias');
assert.strictEqual(sceneState.uniforms.u_salActiveLights.value, 1, 'Only finite point/spot lights belong in clustered data');
assert.strictEqual(sceneState.lightDataArray[3], 2000, '20 metres must reach 2000 GDevelop units');
assert.strictEqual(sceneState.clusterHeaderTexture.image.width, 16 * 9, 'Cluster header width must match shader lookup');
assert.ok(sceneState.binCounts.filter((count) => count > 0).length > 1, 'A light must occupy multiple intersecting clusters');
sal.setQuality(mockScene, 'High');
sal.updateFrame(mockScene);
assert.strictEqual(sceneState.lightDataTexture.image.height, 256, 'High preset must resize light data texture');
assert.strictEqual(sceneState.lightDataArray.length, 256 * 16, 'High preset must resize light data array');
sceneState.updateClusterAABBs({ fov: 60, aspect: 1, zoom: 1, near: 1, far: 1000 });
const unzoomedEdge = Math.abs(sceneState.clusterAABBs[0]);
sceneState.updateClusterAABBs({ fov: 60, aspect: 1, zoom: 0.5, near: 1, far: 1000 });
assert.ok(Math.abs(sceneState.clusterAABBs[0]) > unzoomedEdge * 1.9, 'Zooming out must widen conservative cluster bounds');
assert.strictEqual(sal.isSupported(mockScene), true, 'Real Three renderer capabilities must report WebGL2');
globalThis.gdjs.__advancedLighting3D = {};
sal.updateFrame(mockScene);
assert.strictEqual(sceneState.lastReason, 'ADVANCED_LIGHTING_CONFLICT', 'AdvancedLighting3D must disable simplified lighting');
assert.strictEqual(sceneState.uniforms.u_salActiveLights.value, 0, 'Conflict must zero clustered radiance');
assert.strictEqual(sal.isSupported(mockScene), false, 'Conflict must report unsupported');
delete globalThis.gdjs.__advancedLighting3D;
sal.updateFrame(mockScene);
assert.strictEqual(sceneState.lastReason, 'OK', 'Simplified lighting may resume after conflict clears');

// Test ShaderChain injector registration & contract
assert.ok(registeredShaderInjector, 'ShaderChain injector must be registered');
assert.strictEqual(registeredShaderInjector.id, 'simpleadvancedlighting3d');
assert.strictEqual(registeredShaderInjector.chunk, 'lights_fragment_begin');
assert.strictEqual(registeredShaderInjector.order, 100);
assert.strictEqual(registeredShaderInjector.isActive({ isMeshStandardMaterial: true }), true);
assert.strictEqual(registeredShaderInjector.isActive({ isMeshBasicMaterial: true }), false);
assert.strictEqual(registeredShaderInjector.key({}), 'SAL3D_V1');

// Test ShaderChain inject
const testShader = {
  uniforms: {},
  fragmentShader: '#include <lights_fragment_begin>\n',
};
registeredShaderInjector.inject(testShader, { isMeshStandardMaterial: true });
assert.ok(testShader.uniforms.u_salLightData, 'Shader uniforms must receive u_salLightData');
assert.ok(testShader.fragmentShader.includes('SimpleAdvancedLighting3D Clustered Evaluation'), 'Fragment shader must include clustered lighting evaluation');

assert.ok(typeof editorPostStepCallback === 'function', 'Scene editor must register a post-step lighting callback');
editorPostStepCallback({ getCurrentScene: () => mockScene });
assert.strictEqual(spotState.gizmo.visible, true, 'Scene editor must show the reach gizmo');
postEventsCallback(mockScene);
assert.strictEqual(spotState.gizmo.visible, false, 'Normal game tick must hide the reach gizmo');

// A real in-game editor creates its helper immediately, even if its post-step
// callback has not fired. The old 3D cube placeholder must leave the renderer.
const mockEditorThreeScene = new globalThis.THREE.Group();
const originalEditorGroup = new globalThis.THREE.Group();
mockEditorThreeScene.add(originalEditorGroup);
const editorLayerRenderer = {
  remove3DRendererObject: (group) => mockEditorThreeScene.remove(group),
  add3DRendererObject: (group) => mockEditorThreeScene.add(group),
  getThreeScene: () => mockEditorThreeScene,
};
const mockEditorScene = {
  getGame: () => ({ isInGameEdition: () => true }),
  getLayer: () => ({ getRenderer: () => editorLayerRenderer }),
  getRenderer3DInverseWorldScale: () => 0.01,
};
const editorObjectRenderer = { _threeGroup: originalEditorGroup };
let editorRadius = 2;
const mockEditorHost = {
  _getIntensity: () => 20,
  _getRadius: () => editorRadius,
  _getSpotAngle: () => 45,
  getInstanceContainer: () => mockEditorScene,
  getRenderer: () => editorObjectRenderer,
  get3DRendererObject: () => editorObjectRenderer._threeGroup,
  getLayer: () => '',
};
const editorLightState = sal.initHostLight(mockEditorHost, 'Spot', mockEditorScene);
assert.ok(editorLightState.editorMode, 'The in-game editor must activate editor preview mode');
assert.notStrictEqual(editorObjectRenderer._threeGroup, originalEditorGroup, 'Editor helper must replace the cube placeholder renderer');
assert.strictEqual(originalEditorGroup.parent, null, 'Old cube group must leave the 3D scene');
assert.strictEqual(editorLightState.gizmo.visible, true, 'Editor gizmo must be visible immediately on creation');
assert.strictEqual(editorLightState.gizmo.parent, editorObjectRenderer._threeGroup, 'Editor helper must contain the reach gizmo');
assert.strictEqual(editorLightState.editorLight.parent, editorObjectRenderer._threeGroup, 'Editor helper must contain a live preview spotlight');
assert.strictEqual(editorLightState.editorLight.distance, 2, 'Editor preview distance must honor GDevelop world scale');
editorRadius = 3;
sal.syncHostLight(mockEditorHost);
assert.strictEqual(editorLightState.editorLight.distance, 3, 'Editor preview must follow live Radius property updates');
const editorHelperGroup = editorObjectRenderer._threeGroup;
sal.destroyHostLight(mockEditorHost);
assert.strictEqual(editorHelperGroup.parent, null, 'Removing the light must remove its editor helper');
const reloadedEditorState = sal.initHostLight(mockEditorHost, 'Spot', mockEditorScene);
assert.strictEqual(editorObjectRenderer._threeGroup, editorHelperGroup, 'Hot reload must reuse the editor helper');
assert.strictEqual(editorHelperGroup.parent, mockEditorThreeScene, 'Hot reload must reattach the editor helper');
assert.strictEqual(reloadedEditorState.gizmo.visible, true, 'Hot reload must restore the visible gizmo');
sal.destroyHostLight(mockEditorHost);
const pointEditorGroup = new globalThis.THREE.Group();
mockEditorThreeScene.add(pointEditorGroup);
const pointEditorRenderer = { _threeGroup: pointEditorGroup };
const mockEditorPoint = {
  ...mockEditorHost,
  getRenderer: () => pointEditorRenderer,
  get3DRendererObject: () => pointEditorRenderer._threeGroup,
};
const pointEditorState = sal.initHostLight(mockEditorPoint, 'Point', mockEditorScene);
assert.ok(pointEditorState.editorLight instanceof globalThis.THREE.PointLight, 'Editor point light must have a native preview lamp');
assert.strictEqual(pointEditorState.gizmo.visible, true, 'Editor point reach gizmo must be visible');
assert.strictEqual(pointEditorGroup.parent, null, 'Editor point cube placeholder must be removed');
sal.destroyHostLight(mockEditorPoint);

// Test teardown (GDevelop onDestroy)
sal.destroyHostLight(mockHostSpot);
sal.destroyHostLight(mockHostSun);
assert.ok(!sceneState.lights.has(spotState), 'Spot light must be unregistered from scene state on destroy');
assert.strictEqual(sal.getHostLight(mockHostSpot), null, 'Host light state must be removed from WeakMap');
assert.strictEqual(spotState.gizmo, null, 'Gizmo must be disposed on destroy');
assert.strictEqual(sunState.light, null, 'Directional light must be null after destroy');
const nativeMesh = { isMesh: true, castShadow: false, receiveShadow: false };
const nativeShadowBehavior = new globalThis.gdjs.SimpleShadowObject3D(
  mockScene, { castShadows: true, receiveShadows: true },
  { get3DRendererObject: () => ({ traverse: (cb) => cb(nativeMesh) }) }
);
assert.deepEqual([nativeMesh.castShadow, nativeMesh.receiveShadow], [true, true], 'Shadow behavior must set native mesh flags');
nativeShadowBehavior.setCastShadows(false);
assert.strictEqual(nativeMesh.castShadow, false, 'Shadow setter must update native mesh flag');
nativeShadowBehavior.onDestroy();
assert.deepEqual([nativeMesh.castShadow, nativeMesh.receiveShadow], [false, false], 'Destroy must restore original native mesh flags');
unloadedCallback(mockScene);
assert.strictEqual(unregisteredShaderInjector, 'simpleadvancedlighting3d', 'Scene unload must unregister shader injector');
assert.strictEqual(mockScene.__salState, undefined, 'Scene unload must release state');
console.log('  GDevelop host object lifecycle, gizmos, and shader packing: PASS');

// 5. Direct-light GPU buffer accounting (no shadow targets are allocated yet)
console.log('\n5. Testing direct-light GPU buffer allocation...');
const coreState = sal.getSceneState({});
const coreBytes = coreState.lightDataArray.byteLength + coreState.clusterHeadersArray.byteLength + coreState.clusterIndicesArray.byteLength;
assert.ok(coreBytes < 256 * 1024, 'Balanced clustered data must stay below 256 KiB');
assert.strictEqual(coreState.spotSlots.length, 0, 'No owned spot shadow targets must be allocated');
assert.strictEqual(coreState.csmAtlas, null, 'No CSM atlas must be allocated');
coreState.dispose();
console.log(`  Balanced clustered buffers: ${(coreBytes / 1024).toFixed(1)} KiB; no shadow targets -> PASS`);

console.log('\n--- ALL TESTS PASSED! ---');
