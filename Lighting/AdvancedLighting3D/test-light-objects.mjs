import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';

const here = new URL('.', import.meta.url);
let unload;
const context = vm.createContext({ console, performance, gdjs: {
  registerRuntimeSceneUnloadedCallback: fn => { unload = fn; },
} });
for (const file of ['../../tools/gdjs-harness/runtime/pixi-renderers/three.js',
  '../../Materials/MaterialMaster/ShaderChain.runtime.js', 'AdvancedLighting3D.runtime.js', 'LightObjects3D.runtime.js'])
  vm.runInContext(fs.readFileSync(new URL(file, here), 'utf8'), context);
const { THREE: T, gdjs } = context, AL = gdjs.__advancedLighting3D, api = AL.lightObjects;
const manifest = JSON.parse(fs.readFileSync(new URL('AdvancedLighting3D.json', here)));
assert.equal(manifest.version, '4.4.0');
assert.equal(manifest.dependencies.length, 0);
assert.equal(manifest.eventsBasedObjects.length, 3);
function fixture(editor = false) {
  const root = new T.Scene(), overlay = new T.Scene(), camera = new T.PerspectiveCamera(60, 1, 1, 5000);
  const renderer = { capabilities: { isWebGL2: true }, shadowMap: { enabled: false },
    getContext: () => ({ MAX_TEXTURE_IMAGE_UNITS: 1, getParameter: () => 16 }),
    getDrawingBufferSize: v => v.set(320, 180) };
  const scene = { getScene() { return this; }, getGame: () => ({ isInGameEdition: () => editor,
    getRenderer: () => ({ getThreeRenderer: () => renderer }) }),
    getLayer: name => ({ getRenderer: () => ({ getThreeScene: () => name === 'Overlay' ? overlay : root,
      getThreeCamera: () => camera }) }) };
  return { scene, root, overlay };
}
function host(f, name, layer = '') {
  const data = manifest.eventsBasedObjects.find(o => o.name === name);
  const props = Object.fromEntries(data.propertyDescriptors.map(p => [p.name,
    p.type === 'Number' ? Number(p.value) : p.type === 'Boolean' ? p.value === 'true' : p.value]));
  let root = new T.Group(), visible = true, hidden = false;
  (layer ? f.overlay : f.root).add(root);
  const object = { getInstanceContainer: () => f.scene, getLayer: () => layer,
    get3DRendererObject: () => root, isVisible: () => visible,
    _instanceContainer: { getObjects: n => n === 'LightGizmo3D' ? [{ hide: b => { hidden = b; } }] : [] } };
  for (const name of Object.keys(props)) {
    object['_get' + name] = () => props[name];
    object['_set' + name] = v => { props[name] = v; };
  }
  const invoke = (name, value) => {
    const fn = data.eventsFunctions.find(f => f.name === name);
    assert.ok(fn, name);
    const ctx = { getObjects: () => [object], getArgument: () => value };
    context.eventsFunctionContext = ctx; context.runtimeScene = f.scene;
    for (const e of fn.events) vm.runInContext('(function(){\n' + e.inlineCode + '\n})()', context);
    return ctx.returnValue;
  };
  return { object, props, data, invoke, root: () => root, hidden: () => hidden,
    hide: () => { visible = false; }, show: () => { visible = true; },
    replaceRoot: () => { root.removeFromParent(); root = new T.Group(); f.root.add(root); } };
}
{
  const f = fixture(), point = host(f, 'ClusteredPointLight3D'), spot = host(f, 'ClusteredSpotLight3D');
  point.invoke('onCreated'); spot.invoke('onCreated');
  const state = AL.stateOf(f.scene), p = api.getState(point.object), s = api.getState(spot.object);
  assert.equal(state.lights.size, 2, 'objects register into the existing renderer');
  assert.equal(state.lights.has(p.__alLight), true);
  assert.equal(p.__alLight.radius, 2); assert.equal(s.__alLight.lightType, 'Spot');
  assert.equal(s.__alLight.spotInnerAngle, 36);
  assert.ok(point.hidden() && spot.hidden(), 'only private child placeholders are hidden');
  assert.equal(p.gizmo.visible, false, 'no gizmos in gameplay');
  assert.equal(f.root.children.filter(n => n.isPointLight || n.isSpotLight).length, 0, 'no second direct-light renderer');
  spot.invoke('SetIntensity', 0); assert.equal(s.__alLight.currentIntensity, 0);
  spot.invoke('SetIntensity', 35); assert.equal(s.__alLight.currentIntensity, 35);
  spot.invoke('SetCastShadows', true); spot.invoke('SetShadowTechnique', 'ShadowMap');
  spot.invoke('SetShadowFilter', 'VSM'); spot.invoke('SetShadowMapStatic', true);
  assert.equal(s.__alLight.castShadow, true); assert.equal(s.__alLight.shadowTechnique, 'ShadowMap');
  assert.equal(s.__alLight.shadowMapFilter, 'VSM'); assert.equal(s.__alLight.shadowMapStatic, true);
  assert.equal(spot.invoke('IsCastingShadows'), false, 'enabled flag alone is not an allocated shadow');
  point.invoke('SetTemperatureK', 1900);
  assert.equal(p.__alLight.colorMode, 'Kelvin'); assert.equal(point.invoke('TemperatureK'), 1900);
  point.invoke('SetColour', '0;128;255'); assert.equal(p.__alLight.colorMode, 'RGB');
  assert.deepEqual(Array.from(p.__alLight.lightColor), [0,128,255]);
  const oldGizmo = p.gizmo; let disposed = 0;
  oldGizmo.geometry.addEventListener('dispose', () => disposed++);
  point.invoke('SetRadius', 5); assert.equal(p.__alLight.radius, 5); assert.equal(disposed, 1);
  assert.equal(p.gizmo.geometry.attributes.position.array[0], 500, 'meter conversion reaches gizmos');
  point.props.Intensity = 77; api.syncScene(f.scene); assert.equal(p.__alLight.currentIntensity, 77, 'editor property changes sync without events');
  point.hide(); api.syncScene(f.scene); assert.equal(p.__alLight.active, false);
  point.show(); api.syncScene(f.scene); assert.equal(p.__alLight.active, true);
  point.invoke('onHotReloading'); assert.equal(state.lights.size, 2, 'hot reload never duplicates lights');
  point.replaceRoot(); api.syncScene(f.scene); assert.equal(p.gizmo.parent, point.root());
  point.invoke('onDestroy'); point.invoke('onDestroy'); assert.equal(state.lights.size, 1, 'destruction is idempotent');
  unload(f.scene); assert.equal(api.getState(spot.object), undefined); assert.equal(s.gizmo, null);
  console.log('PASS local objects: shared renderer, generated actions, shadows, units, visibility, editor edits, root replacement, reload and cleanup');
}
{
  const f = fixture(); f.root.scale.set(0.01,-0.01,0.01);
  const point = host(f, 'ClusteredPointLight3D'); point.root().position.set(0,0,-200);
  point.invoke('onCreated'); AL.doStepPostEvents(f.scene);
  const state = AL.stateOf(f.scene), light = api.getState(point.object).__alLight;
  assert.equal(light.worldUnitsPerMeter, 1);
  assert.equal(state.lightDataArray[3], 2, 'two metres occupy two rendered world units');
  assert.equal(light.viewDistance, 2, 'diagnostics still report metres on the scaled renderer');
  const material = new T.MeshStandardMaterial();
  AL.__internals.injectShaderOnMaterial(material, state, null);
  const shader = { uniforms: {}, defines: {},
    vertexShader: T.ShaderLib.standard.vertexShader, fragmentShader: T.ShaderLib.standard.fragmentShader };
  material.onBeforeCompile(shader);
  assert.equal(shader.defines.AL_WORLD_UNITS_PER_METER, '1.0');
  assert.ok(material.customProgramCacheKey().includes('|U1'), 'scaled scenes get a separate program variant');
  unload(f.scene); material.dispose();
  console.log('PASS scaled renderer: light reach, inverse-square shader units, diagnostics and program variant');
}
{
  const f = fixture(true), point = host(f, 'ClusteredPointLight3D');
  point.invoke('onCreated'); const p = api.getState(point.object);
  assert.equal(p.gizmo.visible, true);
  point.props.Radius = 3; api.syncScene(f.scene); assert.equal(p.__alLight.radius, 3);
  unload(f.scene);
  console.log('PASS editor authoring gizmos and live property sync');
}
{
  const f = fixture(), native = new T.DirectionalLight(0xff8000, 0.4);
  native.position.set(4,5,6); native.target.position.set(9,8,7); native.castShadow = true;
  f.overlay.add(native, native.target);
  const initial = { color: native.color.clone(), position: native.position.clone(), target: native.target.position.clone() };
  const sun = host(f, 'ClusteredDirectionalLight3D', 'Overlay'); sun.root().position.set(80,90,100);
  sun.invoke('onCreated'); sun.invoke('SetIntensity', 2);
  assert.equal(api.getState(sun.object).sunPool.light, native, 'adopts the correct layer sun');
  assert.equal(f.overlay.children.filter(n => n.isDirectionalLight).length, 1);
  assert.equal(f.root.children.filter(n => n.isDirectionalLight).length, 0);
  assert.equal(AL.stateOf(f.scene).lights.size, 0, 'sun is never packed as a local light');
  assert.equal(native.intensity, 2); assert.deepEqual(Array.from(native.position.toArray()), [80,90,100]);
  assert.deepEqual(Array.from(native.target.position.toArray()), [80,90,101]);
  const second = host(f, 'ClusteredDirectionalLight3D', 'Overlay'); second.invoke('onCreated');
  second.invoke('SetIntensity', 5); assert.equal(native.intensity, 2, 'multiple sun objects do not double illumination');
  sun.hide(); api.syncScene(f.scene); assert.equal(native.intensity, 5, 'visible sun takes control');
  sun.invoke('onDestroy'); assert.equal(native.intensity, 5);
  second.invoke('onDestroy'); assert.equal(native.intensity, 0.4);
  assert.ok(native.color.equals(initial.color)); assert.ok(native.position.equals(initial.position));
  assert.ok(native.target.position.equals(initial.target)); assert.equal(native.castShadow, true);
  unload(f.scene);
  const own = fixture(), ownSun = host(own, 'ClusteredDirectionalLight3D'); ownSun.invoke('onCreated');
  assert.equal(own.root.children.filter(n => n.isDirectionalLight).length, 1);
  unload(own.scene); assert.equal(own.root.children.filter(n => n.isDirectionalLight).length, 0);
  console.log('PASS Sun adoption, layers, transforms, visibility, multiple owners, state restoration and owned-resource cleanup');
}
