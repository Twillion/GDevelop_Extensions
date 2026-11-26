import assert from 'node:assert/strict';
import fs from 'node:fs';
import { openHarness } from '../../demos/bench/harness.mjs';

const source = fs.readFileSync(new URL('./Outline3D.runtime.js', import.meta.url), 'utf8');
const manifest = JSON.parse(fs.readFileSync(new URL('./Outline3D.json', import.meta.url), 'utf8'));
const action = manifest.eventsFunctions.find(fn => fn.name === 'SetOutlineLightTaper3D');
const behavior = manifest.eventsBasedBehaviors[0];
const onCreated = behavior.eventsFunctions.find(fn => fn.name === 'onCreated');
assert.ok(action.events[0].inlineCode.includes(source.trim()), 'Rebuild the extension before testing');
assert.equal(behavior.propertyDescriptors.find(prop => prop.name === 'LightTaper').value, '0');

function measure(actionCode, createCode) {
  const renderer = new THREE.WebGLRenderer({ antialias: false });
  const shaderErrors = [];
  renderer.debug.onShaderError = (gl, program, vertex, fragment) => {
    shaderErrors.push([gl.getProgramInfoLog(program), gl.getShaderInfoLog(vertex), gl.getShaderInfoLog(fragment)].join('\n'));
  };
  const size = 256;
  renderer.setSize(size, size);
  const target = new THREE.WebGLRenderTarget(size, size);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xffffff);
  const camera = new THREE.OrthographicCamera(-1.6, 1.6, 1.6, -1.6, .1, 20);
  camera.position.z = 5;
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 64, 32), new THREE.MeshBasicMaterial({ color: 0xffffff }));
  scene.add(mesh);
  const object = { get3DRendererObject: () => mesh };
  gdjs.__outline3D.addOutline(null, object, { color: '#000000', thickness: 26 });
  const setTaper = percent => new Function('eventsFunctionContext', actionCode)({
    getObjects: () => [object],
    getArgument: () => percent,
  });
  const pixels = new Uint8Array(size * 4);
  function widths() {
    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
    renderer.readRenderTargetPixels(target, 0, size / 2, size, 1, pixels);
    const widths = [0, 0];
    for (let x = 0; x < size; x++) {
      if (pixels[x * 4] < 30) widths[Number(x >= size / 2)]++;
    }
    return widths;
  }

  const sun = new THREE.DirectionalLight(0xffffff, 2);
  sun.position.x = 4;
  scene.add(sun, sun.target);
  const uniform = widths();
  setTaper(80);
  const sunRight = widths();
  sun.position.x = -4;
  const sunLeft = widths();
  scene.remove(sun, sun.target);

  const point = new THREE.PointLight(0xffffff, 16, 6);
  point.position.x = 3;
  scene.add(point);
  const pointNear = widths();
  point.position.x = 8;
  const pointFar = widths();
  scene.remove(point);

  const spot = new THREE.SpotLight(0xffffff, 16, 6, Math.PI / 5, .3);
  spot.position.x = -3;
  scene.add(spot, spot.target);
  const spotHit = widths();
  spot.target.position.set(-3, 3, 0);
  const spotMiss = widths();
  setTaper(0);
  const reset = widths();
  setTaper(80);
  scene.remove(spot, spot.target);
  scene.add(new THREE.AmbientLight(0xffffff, 10));
  const ambient = widths();

  // Exercise the generated inspector setup on a real skinned draw.
  const skinnedGeometry = mesh.geometry.clone();
  const vertexCount = skinnedGeometry.attributes.position.count;
  const weights = new Float32Array(vertexCount * 4);
  for (let i = 0; i < vertexCount; i++) weights[i * 4] = 1;
  skinnedGeometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Uint16Array(vertexCount * 4), 4));
  skinnedGeometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weights, 4));
  const skinned = new THREE.SkinnedMesh(skinnedGeometry, mesh.material);
  const bone = new THREE.Bone();
  skinned.add(bone);
  skinned.bind(new THREE.Skeleton([bone]));
  scene.remove(mesh);
  scene.add(skinned, sun, sun.target);
  const skinnedObject = {
    get3DRendererObject: () => skinned,
    getBehavior: () => ({
      _getColor: () => '#000000', _getThickness: () => 60, _getLightTaper: () => 80,
      _getOpacity: () => 1, _getStyle: () => 'Hull (Silhouette)', _getVisibleThroughWalls: () => false,
      _getPulseSpeed: () => 0, _getEnabled: () => true,
    }),
  };
  new Function('runtimeScene', 'eventsFunctionContext', createCode)(null, {
    getObjects: () => [skinnedObject],
    getBehaviorName: () => 'Outline3D',
  });
  const skinnedLit = widths();
  gdjs.__outline3D.setOutlineLightTaper(skinnedObject, 0);
  const skinnedUniform = widths();

  const glError = renderer.getContext().getError();
  gdjs.__outline3D.removeOutline(skinnedObject);
  skinned.skeleton.dispose();
  skinnedGeometry.dispose();
  gdjs.__outline3D.removeOutline(object);
  mesh.geometry.dispose();
  mesh.material.dispose();
  target.dispose();
  renderer.dispose();
  return { revision: THREE.REVISION, uniform, sunRight, sunLeft, pointNear, pointFar, spotHit, spotMiss, ambient, reset, skinnedLit, skinnedUniform, glError, shaderErrors };
}

const harness = await openHarness();
try {
  await harness.evaluateRaw(source);
  const args = [action, onCreated].map(fn => JSON.stringify(fn.events[0].inlineCode)).join(',');
  const result = await harness.evaluateRaw(`(${measure.toString()})(${args})`);
  console.log(result);
  assert.deepEqual(result.shaderErrors, []);
  const { uniform, sunRight, sunLeft, pointNear, pointFar, spotHit, spotMiss, ambient, reset } = result;
  assert.ok(uniform.every(width => width >= 5) && Math.abs(uniform[0] - uniform[1]) <= 1, 'the baseline has two visible, equally thick sides');
  const thinsOnly = (widths, litSide) => {
    assert.ok(widths[litSide] <= uniform[litSide] - 3, 'the illuminated side is visibly thinner');
    assert.ok(Math.abs(widths[1 - litSide] - uniform[1 - litSide]) <= 1, 'the unlit side keeps full thickness');
  };
  thinsOnly(sunRight, 1);
  thinsOnly(sunLeft, 0);
  thinsOnly(pointNear, 1);
  thinsOnly(spotHit, 0);
  for (const widths of [pointFar, spotMiss, ambient, reset]) assert.deepEqual(widths, uniform);
  assert.ok(result.skinnedUniform[0] >= 5 && result.skinnedLit[0] <= result.skinnedUniform[0] - 3, 'the behavior tapers skinned hulls on the lit side');
  assert.equal(result.skinnedLit[1], result.skinnedUniform[1], 'skinned hulls keep full thickness on the unlit side');
  assert.equal(result.glError, 0);
  assert.deepEqual(harness.errors, []);
  console.log('Light taper WebGL pixel checks passed.');
} finally {
  harness.close();
}
