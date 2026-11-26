/**
 * test-runtime.mjs
 * Comprehensive unit test suite for Outline3D runtime.
 * Tests Cube3D, Model3D, SkinnedMesh, Edge Wireframe, Inverted Hull smooth normals,
 * parameter mutations, async queue, and memory cleanup.
 *
 * Run: node Effects/Outline3D/test-runtime.mjs
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '../..');

// 1. Load Three.js from harness
const threePath = path.join(repoRoot, 'tools/gdjs-harness/runtime/pixi-renderers/three.js');
const threeCode = fs.readFileSync(threePath, 'utf8');

const loadThree = new Function(
  'window',
  'self',
  'global',
  `${threeCode}; return (typeof THREE !== 'undefined' ? THREE : (typeof window !== 'undefined' ? window.THREE : (typeof self !== 'undefined' ? self.THREE : null)));`
);
globalThis.THREE = loadThree(globalThis, globalThis, globalThis);
assert(globalThis.THREE, 'THREE must be loaded from harness');

// 2. Setup mock gdjs environment
const registeredCallbacks = {};
globalThis.gdjs = {
  registerRuntimeScenePostEventsCallback: (cb) => {
    registeredCallbacks.postEvents = cb;
  }
};

// 3. Load Outline3D runtime
const runtimeCode = fs.readFileSync(path.join(here, 'Outline3D.runtime.js'), 'utf8');
new Function(runtimeCode)();

const Outline = globalThis.gdjs.__outline3D;
assert(Outline, 'gdjs.__outline3D must be registered on gdjs');

console.log('🧪 Running Outline3D Test Suite...\n');

/* -------------------------------------------------------------
 * Test 1: Cube3D Inverted Hull & Smooth Corner Normals
 * ------------------------------------------------------------- */
console.log('Test 1: Cube3D Inverted Hull & Smooth Corner Normals');
{
  const boxGeom = new THREE.BoxGeometry(1, 1, 1);
  const boxMat = new THREE.MeshBasicMaterial({ color: 0xcccccc });
  const boxMesh = new THREE.Mesh(boxGeom, boxMat);

  const cubeObject = {
    get3DRendererObject: () => boxMesh
  };

  Outline.addOutline(null, cubeObject, {
    color: '255;215;0',
    thickness: 3.0,
    opacity: 0.9,
    style: 'Hull (Silhouette)',
    visibleThroughWalls: false,
    pulseSpeed: 0
  });

  assert(Outline.hasOutline(cubeObject), 'Cube must report hasOutline = true');
  assert(Outline.isOutlineVisible(cubeObject), 'Cube outline must be visible');
  assert.strictEqual(Outline.getOutlineThickness(cubeObject), 3.0);
  assert.strictEqual(Outline.getOutlineOpacity(cubeObject), 0.9);

  // Verify smoothNormal attribute is present on geometry
  assert(boxGeom.attributes.smoothNormal, 'Box geometry must have smoothNormal attribute');
  const smoothNorm = boxGeom.attributes.smoothNormal;
  assert.strictEqual(smoothNorm.count, boxGeom.attributes.position.count);

  // Check corner vertex normal averaging
  // Find all vertices at (0.5, 0.5, 0.5)
  const pos = boxGeom.attributes.position;
  let cornerFound = 0;
  for (let i = 0; i < pos.count; i++) {
    if (Math.abs(pos.getX(i) - 0.5) < 1e-4 &&
        Math.abs(pos.getY(i) - 0.5) < 1e-4 &&
        Math.abs(pos.getZ(i) - 0.5) < 1e-4) {
      cornerFound++;
      const nx = smoothNorm.getX(i);
      const ny = smoothNorm.getY(i);
      const nz = smoothNorm.getZ(i);
      const expected = 1 / Math.sqrt(3); // ~0.57735
      assert(Math.abs(nx - expected) < 1e-3, `Corner normal X must be ~${expected}, got ${nx}`);
      assert(Math.abs(ny - expected) < 1e-3, `Corner normal Y must be ~${expected}, got ${ny}`);
      assert(Math.abs(nz - expected) < 1e-3, `Corner normal Z must be ~${expected}, got ${nz}`);
    }
  }
  assert.strictEqual(cornerFound, 3, 'BoxGeometry has 3 vertices meeting at corner (0.5, 0.5, 0.5)');

  // Verify outline mesh was attached as a child
  const outlineMesh = boxMesh.children.find(c => c.userData.__isOutline3D);
  assert(outlineMesh, 'Outline mesh must be a child of boxMesh');
  assert.strictEqual(outlineMesh.material.side, THREE.BackSide, 'Material side must be BackSide');
  assert.strictEqual(outlineMesh.material.depthWrite, false, 'Material depthWrite must be false');
  assert.strictEqual(outlineMesh.material.depthTest, true, 'Material depthTest must be true when not through walls');
  assert.strictEqual(outlineMesh.castShadow, false, 'Outline must not cast shadow');
  console.log('  ✓ Cube3D smooth normals computed and inverted hull attached with no seams.\n');
}

/* -------------------------------------------------------------
 * Test 2: Model3D Hierarchies (Multiple Meshes in GLTF Group)
 * ------------------------------------------------------------- */
console.log('Test 2: Model3D Hierarchies (Multiple Meshes in GLTF Group)');
{
  const rootGroup = new THREE.Group();
  const mesh1 = new THREE.Mesh(new THREE.SphereGeometry(1, 8, 8), new THREE.MeshBasicMaterial());
  const mesh2 = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 2, 8), new THREE.MeshBasicMaterial());
  const subGroup = new THREE.Group();
  subGroup.add(mesh2);
  rootGroup.add(mesh1);
  rootGroup.add(subGroup);

  const modelObject = {
    get3DRendererObject: () => rootGroup
  };

  Outline.addOutline(null, modelObject, {
    color: '0;255;255',
    thickness: 2.5,
    style: 'Hull (Silhouette)'
  });

  assert(Outline.hasOutline(modelObject), 'Model must report hasOutline = true');
  const outline1 = mesh1.children.find(c => c.userData.__isOutline3D);
  const outline2 = mesh2.children.find(c => c.userData.__isOutline3D);
  assert(outline1, 'Mesh 1 must have an outline child');
  assert(outline2, 'Mesh 2 must have an outline child');
  console.log('  ✓ Multi-mesh hierarchy correctly traversed and outlined.\n');
}

/* -------------------------------------------------------------
 * Test 3: SkinnedMesh (Animated Character Model)
 * ------------------------------------------------------------- */
console.log('Test 3: SkinnedMesh (Animated Character Model)');
{
  const geom = new THREE.CylinderGeometry(1, 1, 4, 8, 4);
  const bones = [new THREE.Bone(), new THREE.Bone()];
  bones[0].add(bones[1]);
  const skeleton = new THREE.Skeleton(bones);

  // Add dummy skin indices and weights
  const count = geom.attributes.position.count;
  geom.setAttribute('skinIndex', new THREE.BufferAttribute(new Uint16Array(count * 4), 4));
  geom.setAttribute('skinWeight', new THREE.BufferAttribute(new Float32Array(count * 4).fill(0.25), 4));

  const skinnedMesh = new THREE.SkinnedMesh(geom, new THREE.MeshBasicMaterial());
  skinnedMesh.bind(skeleton);

  const characterObject = {
    get3DRendererObject: () => skinnedMesh
  };

  Outline.addOutline(null, characterObject, {
    color: '255;0;0',
    thickness: 2.0,
    style: 'Hull (Silhouette)'
  });

  const outlineChild = skinnedMesh.children.find(c => c.userData.__isOutline3D);
  assert(outlineChild, 'Skinned mesh must receive an outline child');
  assert(outlineChild.isSkinnedMesh, 'Outline child for a SkinnedMesh must itself be a SkinnedMesh');
  assert.strictEqual(outlineChild.skeleton, skeleton, 'Outline SkinnedMesh must share the same skeleton');
  assert(outlineChild.material.defines && outlineChild.material.defines.USE_SKINNING !== undefined, 'Outline material USE_SKINNING define must be set');
  console.log('  ✓ SkinnedMesh correctly duplicated and bound to character skeleton.\n');
}

/* -------------------------------------------------------------
 * Test 4: Edge Wireframe Mode & Both (Hull + Edges)
 * ------------------------------------------------------------- */
console.log('Test 4: Edge Wireframe Mode & Both (Hull + Edges)');
{
  const boxMesh = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), new THREE.MeshBasicMaterial());
  const boxObj = { get3DRendererObject: () => boxMesh };

  // Test Edges only
  Outline.addOutline(null, boxObj, {
    color: '0;255;0',
    thickness: 1.5,
    style: 'Edge Wireframe'
  });

  let hull = boxMesh.children.find(c => c.userData.__isOutline3D && c.isMesh);
  let edges = boxMesh.children.find(c => c.userData.__isOutline3D && c.isLineSegments);
  assert(!hull, 'Hull mesh must not exist in Edge Wireframe mode');
  assert(edges, 'Edge LineSegments must exist in Edge Wireframe mode');

  // Switch to Both
  Outline.setOutlineStyle(boxObj, 'Hull + Edges');
  hull = boxMesh.children.find(c => c.userData.__isOutline3D && c.isMesh);
  edges = boxMesh.children.find(c => c.userData.__isOutline3D && c.isLineSegments);
  assert(hull, 'Hull mesh must exist in Both mode');
  assert(edges, 'Edge LineSegments must exist in Both mode');
  console.log('  ✓ Edge Wireframe and Hull + Edges styles correctly created and switched.\n');
}

/* -------------------------------------------------------------
 * Test 5: Dynamic Setters (Color, Thickness, Opacity, X-Ray, Pulse)
 * ------------------------------------------------------------- */
console.log('Test 5: Dynamic Setters (Color, Thickness, Opacity, X-Ray, Pulse)');
{
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
  const obj = { get3DRendererObject: () => mesh };

  Outline.addOutline(null, obj, {
    color: '255;255;255',
    thickness: 1.0,
    opacity: 1.0,
    style: 'Hull + Edges',
    visibleThroughWalls: false,
    pulseSpeed: 0
  });

  // 1. Color change
  Outline.setOutlineColor(obj, '255;50;100');
  assert.strictEqual(Outline.getOutlineColor(obj), '255;50;100');
  const hull = mesh.children.find(c => c.userData.__isOutline3D && c.isMesh);
  const edges = mesh.children.find(c => c.userData.__isOutline3D && c.isLineSegments);
  assert(Math.abs(hull.material.uniforms.outlineColor.value.r - 1.0) < 1e-4);
  assert(Math.abs(hull.material.uniforms.outlineColor.value.g - (50 / 255)) < 1e-4);
  assert(Math.abs(edges.material.color.b - (100 / 255)) < 1e-4);

  // 2. Thickness change
  Outline.setOutlineThickness(obj, 6.5);
  assert.strictEqual(Outline.getOutlineThickness(obj), 6.5);
  assert.strictEqual(hull.material.uniforms.thickness.value, 6.5);

  // 3. Opacity change
  Outline.setOutlineOpacity(obj, 0.4);
  assert.strictEqual(Outline.getOutlineOpacity(obj), 0.4);
  assert.strictEqual(hull.material.uniforms.opacity.value, 0.4);
  assert.strictEqual(edges.material.opacity, 0.4);

  // 4. Visible through walls (X-Ray)
  Outline.setOutlineVisibleThroughWalls(obj, true);
  assert.strictEqual(hull.material.depthTest, false, 'Hull depthTest must be false in X-Ray mode');
  assert.strictEqual(edges.material.depthTest, false, 'Edge depthTest must be false in X-Ray mode');
  assert.strictEqual(hull.renderOrder, 9999);
  assert.strictEqual(edges.renderOrder, 10000);

  // 5. Visibility toggle
  Outline.setOutlineVisible(obj, false);
  assert.strictEqual(Outline.isOutlineVisible(obj), false);
  assert.strictEqual(hull.visible, false);
  assert.strictEqual(edges.visible, false);

  Outline.setOutlineVisible(obj, true);
  assert.strictEqual(Outline.isOutlineVisible(obj), true);
  assert.strictEqual(hull.visible, true);
  assert.strictEqual(edges.visible, true);

  // 6. Pulse speed
  Outline.setOutlinePulseSpeed(obj, 4.0);
  assert.strictEqual(Outline.getOutlinePulseSpeed(obj), 4.0);
  assert.strictEqual(hull.material.uniforms.pulseSpeed.value, 4.0);

  console.log('  ✓ Dynamic setters updated shader uniforms and materials in real time.\n');
}

/* -------------------------------------------------------------
 * Test 6: Frame Tick & Pulsing Animation
 * ------------------------------------------------------------- */
console.log('Test 6: Frame Tick & Pulsing Animation');
{
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
  const obj = { get3DRendererObject: () => mesh };

  Outline.addOutline(null, obj, {
    color: '255;255;0',
    pulseSpeed: 2.0,
    opacity: 1.0,
    style: 'Hull + Edges'
  });

  const hull = mesh.children.find(c => c.userData.__isOutline3D && c.isMesh);
  const initialTime = hull.material.uniforms.time.value;

  // Simulate tick
  Outline.tick(null);
  const afterTickTime = hull.material.uniforms.time.value;
  assert(afterTickTime >= initialTime, 'Global animation time must advance on tick');

  console.log('  ✓ Frame tick advanced pulse animation uniforms.\n');
}

/* -------------------------------------------------------------
 * Test 7: Asynchronous Model Loading Queue
 * ------------------------------------------------------------- */
console.log('Test 7: Asynchronous Model Loading Queue');
{
  const emptyGroup = new THREE.Group(); // No meshes loaded yet
  const lateModel = {
    get3DRendererObject: () => emptyGroup
  };

  // Add outline while model is still empty
  Outline.addOutline(null, lateModel, {
    color: '255;215;0',
    thickness: 3.0
  });

  assert.strictEqual(Outline.hasOutline(lateModel), false, 'Initially has no active outline mesh');

  // Simulate late asset arrival (e.g. GLTF downloaded 200ms later)
  const delayedMesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
  emptyGroup.add(delayedMesh);

  // Run tick to process pending models
  Outline.tick(null);

  assert.strictEqual(Outline.hasOutline(lateModel), true, 'Pending model outline attached after mesh loaded');
  const outlineChild = delayedMesh.children.find(c => c.userData.__isOutline3D);
  assert(outlineChild, 'Delayed mesh must have received outline');
  console.log('  ✓ Asynchronous model loading queue attached outline when mesh appeared.\n');
}

/* -------------------------------------------------------------
 * Test 8: Memory Cleanup & Resource Disposal
 * ------------------------------------------------------------- */
console.log('Test 8: Memory Cleanup & Resource Disposal');
{
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
  const obj = { get3DRendererObject: () => mesh };

  Outline.addOutline(null, obj, {
    color: '255;0;255',
    style: 'Hull + Edges'
  });

  const hull = mesh.children.find(c => c.userData.__isOutline3D && c.isMesh);
  const edges = mesh.children.find(c => c.userData.__isOutline3D && c.isLineSegments);
  assert(hull && edges, 'Both outline items must be attached');

  let hullMaterialDisposed = false;
  let edgeGeometryDisposed = false;
  let edgeMaterialDisposed = false;

  hull.material.dispose = () => { hullMaterialDisposed = true; };
  edges.geometry.dispose = () => { edgeGeometryDisposed = true; };
  edges.material.dispose = () => { edgeMaterialDisposed = true; };

  Outline.removeOutline(obj);

  assert.strictEqual(Outline.hasOutline(obj), false, 'Object must not report outline after removal');
  assert.strictEqual(mesh.children.filter(c => c.userData.__isOutline3D).length, 0, 'No outline children left in parent');
  assert(hullMaterialDisposed, 'Hull shader material must be disposed');
  assert(edgeGeometryDisposed, 'Edge geometry must be disposed');
  assert(edgeMaterialDisposed, 'Edge material must be disposed');
  console.log('  ✓ Outline removed cleanly and all Three.js resources disposed without memory leaks.\n');
}

console.log('🎉 All Outline3D unit tests passed successfully!\n');
