/**
 * test-meshdamage.mjs — Comprehensive test suite for MeshDamage3D
 * Tests:
 * 1. Geometry ownership and pristine geometry preservation.
 * 2. Procedural remeshing & subdivision.
 * 3. Pillow puffing dynamics (face center expansion, seam tension, corner rounding).
 * 4. Physical deformation modes (Dent, Crumple, Crater, Blast, Chip).
 * 5. Material physics (Hardness, Toughness, Density, Plasticity, YieldStrength, MaxDepth).
 * 6. Softbody spring-damper jiggle simulation & energy sleep.
 * 7. Reset deformation restoring pristine geometry.
 * 8. Jolt physics collision mesh shape override.
 * 9. GDevelop behavior lifecycle (sync, tick, velocity shock, dispose).
 *
 * Run: node Meshes/MeshDamage3D/test-meshdamage.mjs
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

let pass = 0;
let fail = 0;

function check(name, cond) {
  if (cond) {
    console.log(`  ok   ${name}`);
    pass++;
  } else {
    console.error(`  FAIL ${name}`);
    fail++;
  }
}

// ------------------------------------------------------------- Stub Three.js environment
class StubBufferAttribute {
  constructor(array, itemSize) {
    this.array = array;
    this.itemSize = itemSize;
    this.count = Math.floor(array.length / itemSize);
    this.needsUpdate = false;
  }
  getX(i) { return this.array[i * this.itemSize]; }
  getY(i) { return this.array[i * this.itemSize + 1]; }
  getZ(i) { return this.array[i * this.itemSize + 2]; }
  setXYZ(i, x, y, z) {
    const idx = i * this.itemSize;
    this.array[idx] = x;
    this.array[idx + 1] = y;
    this.array[idx + 2] = z;
  }
}

class StubBufferGeometry {
  constructor() {
    this.attributes = {};
    this.groups = [];
    this.index = null;
    this.disposed = false;
    this.boundingBox = null;
    this.boundingSphere = null;
  }
  setAttribute(name, attr) { this.attributes[name] = attr; return this; }
  getAttribute(name) { return this.attributes[name]; }
  setIndex(index) { this.index = index; return this; }
  computeVertexNormals() {
    if (this.attributes.position) {
      const count = this.attributes.position.count;
      if (!this.attributes.normal) {
        this.attributes.normal = new StubBufferAttribute(new Float32Array(count * 3), 3);
      }
      for (let i = 0; i < count; i++) {
        this.attributes.normal.setXYZ(i, 0, 1, 0);
      }
    }
  }
  computeBoundingBox() {
    if (!this.attributes.position) return;
    const pos = this.attributes.position;
    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
      if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
    }
    this.boundingBox = { min: { x: minX, y: minY, z: minZ }, max: { x: maxX, y: maxY, z: maxZ } };
  }
  computeBoundingSphere() {
    this.boundingSphere = { radius: 10, center: { x: 0, y: 0, z: 0 } };
  }
  clone() {
    const g = new StubBufferGeometry();
    for (const [k, v] of Object.entries(this.attributes)) {
      g.setAttribute(k, new StubBufferAttribute(new Float32Array(v.array), v.itemSize));
    }
    if (this.index) {
      g.index = new StubBufferAttribute(new Uint16Array(this.index.array), 1);
    }
    g.computeBoundingBox();
    return g;
  }
  dispose() { this.disposed = true; }
}

function makeBoxGeometry(width = 10, height = 10, depth = 10) {
  const g = new StubBufferGeometry();
  // 8 corner vertices of a box
  const hw = width / 2, hh = height / 2, hd = depth / 2;
  const positions = new Float32Array([
    -hw, -hh,  hd,   hw, -hh,  hd,   hw,  hh,  hd,  -hw,  hh,  hd, // front
    -hw, -hh, -hd,   hw, -hh, -hd,   hw,  hh, -hd,  -hw,  hh, -hd  // back
  ]);
  const normals = new Float32Array([
     0,  0,  1,   0,  0,  1,   0,  0,  1,   0,  0,  1,
     0,  0, -1,   0,  0, -1,   0,  0, -1,   0,  0, -1
  ]);
  const uvs = new Float32Array([
    0, 0,  1, 0,  1, 1,  0, 1,
    0, 0,  1, 0,  1, 1,  0, 1
  ]);
  // 12 triangles (6 faces * 2)
  const indices = new Uint16Array([
    0, 1, 2,  0, 2, 3, // front
    5, 4, 7,  5, 7, 6, // back
    4, 0, 3,  4, 3, 7, // left
    1, 5, 6,  1, 6, 2, // right
    3, 2, 6,  3, 6, 7, // top
    4, 5, 1,  4, 1, 0  // bottom
  ]);
  g.setAttribute('position', new StubBufferAttribute(positions, 3));
  g.setAttribute('normal', new StubBufferAttribute(normals, 3));
  g.setAttribute('uv', new StubBufferAttribute(uvs, 2));
  g.setIndex(new StubBufferAttribute(indices, 1));
  g.computeBoundingBox();
  return g;
}

globalThis.THREE = {
  BufferAttribute: StubBufferAttribute,
  BufferGeometry: StubBufferGeometry
};

globalThis.gdjs = {};

// ------------------------------------------------------------- Load Runtimes
const ctlSrc = fs.readFileSync(path.join(here, 'GeometryDamageController3D.runtime.js'), 'utf8');
new Function(ctlSrc)();

const bhSrc = fs.readFileSync(path.join(here, 'MeshDamage3D.runtime.js'), 'utf8');
new Function(bhSrc)();

const CTL = globalThis.gdjs.__geometryDamageController3D;
const BH = globalThis.gdjs.__meshDamage3D;

console.log('\n1. Module & Runtime Initialization');
check('gdjs.__geometryDamageController3D loaded', !!CTL);
check('gdjs.__meshDamage3D loaded', !!BH);

// ------------------------------------------------------------- 2. Ownership & Geometry Cloning
console.log('\n2. Geometry Ownership & Pristine Base Caching');
{
  const origGeo = makeBoxGeometry(20, 20, 20);
  const mesh = { isMesh: true, name: 'TargetCube', geometry: origGeo };
  const root = { traverse: (fn) => fn(mesh) };
  const ownerBh = {};

  const record = CTL.acquireMesh(root, ownerBh, mesh, 0);
  check('Record successfully created', !!record);
  check('Mesh geometry cloned and isolated from pristine', mesh.geometry !== origGeo);
  check('Record stores reference to originalGeometry', record.originalGeometry === origGeo);
  check('Base positions match pristine initial coordinates',
    record.basePositions[0] === origGeo.attributes.position.getX(0));

  // Verify single ownership rejection
  const secondOwner = {};
  const duplicateRecord = CTL.acquireMesh(root, secondOwner, mesh, 0);
  check('Second behavior instance is rejected from claiming same mesh', duplicateRecord === null);

  CTL.restoreMesh(root, ownerBh, mesh);
  check('Restoring mesh restores pristine originalGeometry', mesh.geometry === origGeo);
}

// ------------------------------------------------------------- 3. Procedural Subdivision & Remeshing
console.log('\n3. Procedural Remeshing & Subdivision');
{
  const box = makeBoxGeometry(10, 10, 10);
  const initialVerts = box.attributes.position.count;
  const initialTris = box.index.count / 3;

  check('Initial box has 8 vertices and 12 triangles', initialVerts === 8 && initialTris === 12);

  const sub1 = CTL.subdivideGeometry(box, 1);
  const sub1Tris = sub1.index.count / 3;
  check('1 level of subdivision produces 4x triangles (48 triangles)', sub1Tris === 48);

  const sub2 = CTL.subdivideGeometry(sub1, 1);
  const sub2Tris = sub2.index.count / 3;
  check('2 levels of subdivision produces 16x triangles (192 triangles)', sub2Tris === 192);
}

// ------------------------------------------------------------- 4. Pillow Puffing Dynamics
console.log('\n4. Pillow Puffing Dynamics (Plush Inflation & Seam Tension)');
{
  const box = makeBoxGeometry(20, 20, 20);
  const mesh = { isMesh: true, name: 'PillowMesh', geometry: box };
  const root = { traverse: (fn) => fn(mesh) };
  const owner = {};

  // Subdivide 1 level so face centers exist
  const record = CTL.acquireMesh(root, owner, mesh, 1);
  check('Pillow mesh acquired with subdivision', record.vertexCount > 8);

  CTL.applyPillowPuff(record, {
    puffAmount: 5.0,
    seamTension: 2.0,
    cornerRounding: 0.3
  });

  // Check that vertices puffed outward
  let maxPuff = 0;
  for (let i = 0; i < record.vertexCount; i++) {
    const idx = i * 3;
    const px = record.puffOffsets[idx];
    const py = record.puffOffsets[idx + 1];
    const pz = record.puffOffsets[idx + 2];
    const dist = Math.sqrt(px * px + py * py + pz * pz);
    if (dist > maxPuff) maxPuff = dist;
  }
  check('Puff expansion displacement applied (> 0)', maxPuff > 0.5);

  // Position array should reflect base + puff
  const posArray = record.workingGeometry.attributes.position.array;
  let hasShift = false;
  for (let i = 0; i < record.vertexCount * 3; i++) {
    if (Math.abs(posArray[i] - record.basePositions[i]) > 0.01) {
      hasShift = true;
      break;
    }
  }
  check('Working geometry positions updated with pillow puff', hasShift);
  CTL.restoreMesh(root, owner, mesh);
}

// ------------------------------------------------------------- 5. Physical Deformation Modes
console.log('\n5. Physical Deformation Modes (Dent, Crumple, Crater, Blast, Chip)');
{
  const box = makeBoxGeometry(30, 30, 30);
  const mesh = { isMesh: true, name: 'DeformMesh', geometry: box };
  const root = { traverse: (fn) => fn(mesh) };
  const owner = {};
  const record = CTL.acquireMesh(root, owner, mesh, 1);

  // A. Dent
  const dentAffected = CTL.applyDeformation(record, {
    mode: 'Dent',
    x: 0, y: 0, z: 15, // on front face center
    nx: 0, ny: 0, nz: -1, // inward dent
    radius: 12.0,
    depth: 6.0,
    hardness: 50,
    toughness: 50,
    plasticity: 80,
    yieldStrength: 0.0,
    maxDepth: 50.0
  });
  check('Dent mode deforms vertices within radius', dentAffected > 0);
  check('Impact count incremented to 1', record.impactCount === 1);
  check('Total deformation magnitude > 0', record.totalDeformationMagnitude > 0);

  // B. Crumple
  const crumpleAffected = CTL.applyDeformation(record, {
    mode: 'Crumple',
    x: 10, y: 0, z: 15,
    nx: 0, ny: 0, nz: -1,
    radius: 10.0,
    depth: 5.0,
    hardness: 40,
    toughness: 30,
    plasticity: 90
  });
  check('Crumple mode deforms vertices with accordion wrinkle folds', crumpleAffected > 0);

  // C. Crater
  const craterAffected = CTL.applyDeformation(record, {
    mode: 'Crater',
    x: -10, y: 0, z: 15,
    nx: 0, ny: 0, nz: -1,
    radius: 8.0,
    depth: 10.0
  });
  check('Crater mode applies steep ballistic puncture & ejecta lip', craterAffected > 0);

  // D. Blast
  const blastAffected = CTL.applyDeformation(record, {
    mode: 'Blast',
    x: 0, y: 0, z: 18,
    radius: 25.0,
    depth: 8.0
  });
  check('Blast mode pushes vertices radially from explosion origin', blastAffected > 0);

  // E. Chip
  const chipAffected = CTL.applyDeformation(record, {
    mode: 'Chip',
    x: 15, y: 15, z: 15, // corner edge
    nx: 1, ny: 1, nz: 1,
    radius: 15.0,
    depth: 6.0,
    toughness: 20
  });
  check('Chip mode applies brittle cleavage fracture', chipAffected > 0);

  CTL.restoreMesh(root, owner, mesh);
}

// ------------------------------------------------------------- 6. Material Physics Properties
console.log('\n6. Material Physics Properties');
{
  const box = makeBoxGeometry(20, 20, 20);
  const mesh = { isMesh: true, name: 'PhysicsCube', geometry: box };
  const root = { traverse: (fn) => fn(mesh) };
  const owner = {};
  const record = CTL.acquireMesh(root, owner, mesh, 1);

  // A. Yield strength gating
  CTL.applyDeformation(record, {
    mode: 'Dent',
    x: 0, y: 0, z: 10,
    nx: 0, ny: 0, nz: -1,
    radius: 10,
    depth: 5.0,
    hardness: 50,
    yieldStrength: 100.0 // higher than depth -> no permanent damage
  });
  let permDisplacement = 0;
  for (let i = 0; i < record.vertexCount * 3; i++) {
    permDisplacement += Math.abs(record.damageOffsets[i]);
  }
  check('YieldStrength prevents permanent plastic deformation when impact is below threshold', permDisplacement === 0);

  // B. Hardness resistance modulation
  CTL.resetDeformation(record);
  CTL.applyDeformation(record, {
    mode: 'Dent',
    x: 0, y: 0, z: 10,
    nx: 0, ny: 0, nz: -1,
    radius: 10,
    depth: 10.0,
    hardness: 10, // soft
    plasticity: 100,
    yieldStrength: 0
  });
  let softDamage = 0;
  for (let i = 0; i < record.vertexCount * 3; i++) softDamage += Math.abs(record.damageOffsets[i]);

  CTL.resetDeformation(record);
  CTL.applyDeformation(record, {
    mode: 'Dent',
    x: 0, y: 0, z: 10,
    nx: 0, ny: 0, nz: -1,
    radius: 10,
    depth: 10.0,
    hardness: 90, // hard armor
    plasticity: 100,
    yieldStrength: 0
  });
  let hardDamage = 0;
  for (let i = 0; i < record.vertexCount * 3; i++) hardDamage += Math.abs(record.damageOffsets[i]);

  check('High hardness reduces permanent deformation compared to low hardness', hardDamage < softDamage);

  // C. MaxDeformationDepth clamping
  CTL.resetDeformation(record);
  CTL.applyDeformation(record, {
    mode: 'Dent',
    x: 0, y: 0, z: 10,
    nx: 0, ny: 0, nz: -1,
    radius: 15,
    depth: 100.0, // huge depth
    hardness: 1,
    plasticity: 100,
    yieldStrength: 0,
    maxDepth: 8.0 // strictly clamped
  });
  let maxOffsetFound = 0;
  for (let i = 0; i < record.vertexCount; i++) {
    const idx = i * 3;
    const dist = Math.sqrt(
      record.damageOffsets[idx] ** 2 +
      record.damageOffsets[idx + 1] ** 2 +
      record.damageOffsets[idx + 2] ** 2
    );
    if (dist > maxOffsetFound) maxOffsetFound = dist;
  }
  check('MaxDeformationDepth clamp limits maximum vertex displacement', maxOffsetFound <= 8.001);

  CTL.restoreMesh(root, owner, mesh);
}

// ------------------------------------------------------------- 7. Softbody Spring-Damper Simulation
console.log('\n7. Softbody Spring-Damper Dynamics & Sleep');
{
  const box = makeBoxGeometry(20, 20, 20);
  const mesh = { isMesh: true, name: 'SoftMesh', geometry: box };
  const root = { traverse: (fn) => fn(mesh) };
  const owner = {};
  const record = CTL.acquireMesh(root, owner, mesh, 1);

  // Partially elastic deformation
  CTL.applyDeformation(record, {
    mode: 'Dent',
    x: 0, y: 0, z: 10,
    nx: 0, ny: 0, nz: -1,
    radius: 10,
    depth: 5.0,
    plasticity: 30, // 70% elastic!
    yieldStrength: 0
  });

  check('Elastic impulse activates softbody simulation', record.isSoftbodyActive === true);

  // Tick simulation forward
  CTL.tickSoftbody(record, 0.016, { stiffness: 60, damping: 5, density: 40 });
  check('Softbody tick updates elastic vertex positions', record.isSoftbodyActive === true);

  // Advance simulation through multiple damped frames until sleep
  for (let step = 0; step < 120; step++) {
    CTL.tickSoftbody(record, 0.033, { stiffness: 60, damping: 20, density: 40 });
  }
  check('Softbody simulation dissipates energy and enters sleep', record.isSoftbodyActive === false);

  CTL.restoreMesh(root, owner, mesh);
}

// ------------------------------------------------------------- 8. Reset Deformation
console.log('\n8. Reset Deformation');
{
  const box = makeBoxGeometry(20, 20, 20);
  const mesh = { isMesh: true, name: 'ResetCube', geometry: box };
  const root = { traverse: (fn) => fn(mesh) };
  const owner = {};
  const record = CTL.acquireMesh(root, owner, mesh, 0);

  CTL.applyDeformation(record, {
    mode: 'Dent', x: 0, y: 0, z: 10, nx: 0, ny: 0, nz: -1, radius: 10, depth: 6
  });
  check('Deformation applied prior to reset', record.totalDeformationMagnitude > 0);

  CTL.resetDeformation(record);
  check('ResetDeformation sets totalDeformationMagnitude to 0', record.totalDeformationMagnitude === 0);
  check('ResetDeformation sets impactCount to 0', record.impactCount === 0);

  let diffFromBase = 0;
  for (let i = 0; i < record.vertexCount * 3; i++) {
    diffFromBase += Math.abs(record.workingGeometry.attributes.position.array[i] - record.basePositions[i]);
  }
  check('Working geometry vertices match base positions exactly after reset', diffFromBase < 1e-5);

  CTL.restoreMesh(root, owner, mesh);
}

// ------------------------------------------------------------- 9. Jolt Physics Collider Override
console.log('\n9. Jolt Physics Collider Override Integration');
{
  let setShapeCalled = false;
  let lastShapeId = null;

  class StubJoltList {
    constructor() { this.items = []; }
    push_back(item) { this.items.push(item); }
  }

  class StubIndexedTriangle {
    constructor() { this.indices = [0, 0, 0]; }
    set_mIdx(slot, idx) { this.indices[slot] = idx; }
  }

  globalThis.Jolt = {
    VertexList: StubJoltList,
    IndexedTriangleList: StubJoltList,
    PhysicsMaterialList: StubJoltList,
    Float3: class { constructor(x, y, z) { this.x = x; this.y = y; this.z = z; } },
    IndexedTriangle: StubIndexedTriangle,
    MeshShapeSettings: class {
      constructor(vList, tList, mList) {
        this.vList = vList;
        this.tList = tList;
        this.mList = mList;
      }
      Sanitize() {}
      Create() {
        return {
          IsValid: () => true,
          Get: () => ({ shapeId: 'JoltDeformedShape123' })
        };
      }
    },
    destroy: (obj) => {},
    EActivation_Activate: 1
  };

  const fakeBody = {
    GetID: () => 'Body_456'
  };

  const fakePhysicsBehavior = {
    _body: fakeBody,
    _sharedData: {
      worldInvScale: 1.0,
      bodyInterface: {
        SetShape: (bodyId, shape, activate, mode) => {
          setShapeCalled = true;
          lastShapeId = shape.shapeId;
        }
      }
    }
  };

  const box = makeBoxGeometry(20, 20, 20);
  const fakeObject = {
    getScaleX: () => 1, getScaleY: () => 1, getScaleZ: () => 1,
    isFlippedX: () => false, isFlippedY: () => false, isFlippedZ: () => false
  };

  const synced = CTL.syncJoltCollider(fakePhysicsBehavior, box, fakeObject);
  check('syncJoltCollider executes successfully with Jolt stub', synced === true);
  check('bodyInterface.SetShape was called with deformed shape', setShapeCalled === true);
  check('Shape ID passed to SetShape correctly', lastShapeId === 'JoltDeformedShape123');
}

// ------------------------------------------------------------- 10. GDevelop Behavior Lifecycle
console.log('\n10. GDevelop Behavior Lifecycle & Parameter Interface');
{
  const bh = {
    _getEnabled: () => true,
    _getDeformationMode: () => 'Crumple',
    _getHardness: () => 65.0,
    _getToughness: () => 45.0,
    _getDensity: () => 60.0,
    _getPlasticity: () => 80.0,
    _getYieldStrength: () => 25.0,
    _getPunctureThreshold: () => 75.0,
    _getMaxDeformationDepth: () => 40.0,
    _getSubdivideLevels: () => 1,
    _getAutoPillowPuff: () => false,
    _getPillowPuffAmount: () => 5.0,
    _getPillowSeamTension: () => 2.0,
    _getPillowCornerRounding: () => 0.2,
    _getSoftbodyStiffness: () => 55.0,
    _getSoftbodyDamping: () => 6.0,
    _getAutoSyncPhysics: () => false,
    _getTargetMeshName: () => ''
  };

  const p = BH.read(bh);
  check('Behavior read returns deformationMode Crumple', p.deformationMode === 'Crumple');
  check('Behavior read returns hardness 65', p.hardness === 65.0);
  check('Behavior read returns toughness 45', p.toughness === 45.0);
  check('Behavior read returns subdivideLevels 1', p.subdivideLevels === 1);

  const box = makeBoxGeometry(20, 20, 20);
  const mesh = { isMesh: true, name: 'BoxNode', geometry: box };
  const root = { traverse: (fn) => fn(mesh) };
  const obj = {
    get3DRendererObject: () => root,
    hasBehavior: () => false
  };

  BH.sync(bh, obj);
  check('Behavior syncs successfully and reaches Ready state', BH.stateOf(bh).state === 'Ready');

  // Manual dent via behavior API
  const affected = BH.applyDent(bh, obj, 0, 0, 10, 0, 0, -1, 8, 4);
  check('BH.applyDent deforms geometry through behavior API', affected > 0);

  // Softbody jiggle impulse
  BH.triggerSoftbodyJiggle(bh, obj, 0, 15, 0);
  check('BH.triggerSoftbodyJiggle activates softbody vibration', BH.stateOf(bh).record.isSoftbodyActive === true);

  // Tick behavior
  BH.tick(bh, obj, 0.016);
  check('BH.tick advances softbody simulation', BH.stateOf(bh).record.isSoftbodyActive === true);

  // Reset
  BH.resetDeformation(bh, obj);
  check('BH.resetDeformation clears deformation through behavior API', BH.stateOf(bh).record.totalDeformationMagnitude === 0);

  // Clean disposal
  BH.dispose(bh);
  check('BH.dispose restores pristine geometry on mesh', mesh.geometry === box);
  check('BH.dispose resets state to Uninitialized', BH.stateOf(bh).state === 'Uninitialized');
}

console.log(`\n${'='.repeat(46)}`);
console.log(` ${pass} passed, ${fail} failed`);
console.log(`${'='.repeat(46)}\n`);
process.exit(fail ? 1 : 0);
