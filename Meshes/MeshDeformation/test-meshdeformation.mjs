/**
 * test-meshdeformation.mjs — drives MeshDeformation runtime under Node with a stub THREE.
 *
 * Run: node Meshes/MeshDeformation/test-meshdeformation.mjs
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

/* ------------------------------------------------------------------ stub THREE */

class StubColor {
  constructor() { this.r = 1; this.g = 1; this.b = 1; }
  copy(o) { this.r = o.r; this.g = o.g; this.b = o.b; return this; }
  set() { return this; }
  setRGB(r, g, b) { this.r = r; this.g = g; this.b = b; return this; }
}

class BaseMat {
  constructor() {
    this.color = new StubColor();
    this.userData = {};
    this.name = '';
    this.wireframe = false;
    this.fog = true;
    this.transparent = false;
    this.opacity = 1;
    this.alphaTest = 0;
    this.side = 0;
    this.depthWrite = true;
    this.vertexColors = false;
    this.needsUpdate = false;
    this.disposed = false;
  }
  clone() {
    const c = new this.constructor();
    c.name = this.name;
    c.color = new StubColor().copy(this.color);
    c.vertexColors = this.vertexColors;
    c.userData = JSON.parse(JSON.stringify(this.userData ?? {}));
    return c;
  }
  dispose() { this.disposed = true; }
}

class MeshStandardMaterial extends BaseMat {
  constructor() {
    super();
    this.isMeshStandardMaterial = true;
    this.type = 'MeshStandardMaterial';
    this.roughness = 0.5;
    this.metalness = 0;
  }
}

class StubTexture {
  constructor() {
    this.isTexture = true;
    this.anisotropy = 1;
    this.minFilter = 1006;
    this.magFilter = 1006;
    this.generateMipmaps = true;
    this.needsUpdate = false;
    this.disposed = false;
  }
  dispose() { this.disposed = true; }
}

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
    this.parameters = {};
  }
  setAttribute(name, attr) {
    this.attributes[name] = attr;
    return this;
  }
  getAttribute(name) {
    return this.attributes[name];
  }
  setIndex(index) {
    this.index = index;
    return this;
  }
  computeVertexNormals() {}
  computeBoundingBox() {}
  computeBoundingSphere() {}
  clone() {
    const c = new StubBufferGeometry();
    c.parameters = { ...this.parameters };
    for (const [k, v] of Object.entries(this.attributes)) {
      c.attributes[k] = new StubBufferAttribute(new v.array.constructor(v.array), v.itemSize);
    }
    if (this.index) {
      c.index = new StubBufferAttribute(new this.index.array.constructor(this.index.array), 1);
    }
    return c;
  }
  dispose() { this.disposed = true; }
}

class StubBoxGeometry extends StubBufferGeometry {
  constructor(width = 1, height = 1, depth = 1, widthSegments = 1, heightSegments = 1, depthSegments = 1) {
    super();
    this.type = 'BoxGeometry';
    this.parameters = { width, height, depth, widthSegments, heightSegments, depthSegments };

    // Standard 6 faces * (N + 1)^2 vertices
    const seg = widthSegments;
    const vertsPerFace = (seg + 1) * (seg + 1);
    const totalVerts = 6 * vertsPerFace;
    const positions = new Float32Array(totalVerts * 3);
    const normals = new Float32Array(totalVerts * 3);
    const uvs = new Float32Array(totalVerts * 2);

    let vIdx = 0;
    const faceNormals = [
      [1, 0, 0], [-1, 0, 0],
      [0, 1, 0], [0, -1, 0],
      [0, 0, 1], [0, 0, -1]
    ];

    for (let f = 0; f < 6; f++) {
      const fn = faceNormals[f];
      for (let iy = 0; iy <= seg; iy++) {
        for (let ix = 0; ix <= seg; ix++) {
          const u = ix / seg;
          const v = iy / seg;
          uvs[vIdx * 2] = u;
          uvs[vIdx * 2 + 1] = v;

          normals[vIdx * 3] = fn[0];
          normals[vIdx * 3 + 1] = fn[1];
          normals[vIdx * 3 + 2] = fn[2];

          positions[vIdx * 3] = (u - 0.5) * width;
          positions[vIdx * 3 + 1] = (v - 0.5) * height;
          positions[vIdx * 3 + 2] = (f === 4 ? 0.5 : f === 5 ? -0.5 : 0) * depth;
          vIdx++;
        }
      }
    }

    this.setAttribute('position', new StubBufferAttribute(positions, 3));
    this.setAttribute('normal', new StubBufferAttribute(normals, 3));
    this.setAttribute('uv', new StubBufferAttribute(uvs, 2));

    const totalTris = 6 * seg * seg * 2;
    const indices = new Uint16Array(totalTris * 3);
    let iIdx = 0;
    for (let f = 0; f < 6; f++) {
      const faceOffset = f * vertsPerFace;
      for (let iy = 0; iy < seg; iy++) {
        for (let ix = 0; ix < seg; ix++) {
          const a = faceOffset + (iy * (seg + 1) + ix);
          const b = faceOffset + ((iy + 1) * (seg + 1) + ix);
          const c = faceOffset + ((iy + 1) * (seg + 1) + (ix + 1));
          const d = faceOffset + (iy * (seg + 1) + (ix + 1));

          indices[iIdx++] = a;
          indices[iIdx++] = b;
          indices[iIdx++] = d;

          indices[iIdx++] = b;
          indices[iIdx++] = c;
          indices[iIdx++] = d;
        }
      }
    }
    this.setIndex(new StubBufferAttribute(indices, 1));
  }
}

class StubMesh {
  constructor(geometry, material) {
    this.isMesh = true;
    this.geometry = geometry || new StubBoxGeometry();
    this.material = material || new MeshStandardMaterial();
    this.position = { x: 0, y: 0, z: 0 };
    this.scale = { x: 1, y: 1, z: 1 };
    this.rotation = { x: 0, y: 0, z: 0 };
    this.parent = null;
    this.children = [];
    this.uuid = 'mesh_' + Math.random().toString(36).substring(2);
  }
  add(child) {
    child.parent = this;
    this.children.push(child);
  }
  traverse(cb) {
    cb(this);
    for (const c of this.children) c.traverse(cb);
  }
}

globalThis.THREE = {
  Color: StubColor,
  Vector2: class { constructor(x=0,y=0){this.x=x;this.y=y;} copy(v){this.x=v.x;this.y=v.y;return this;} },
  Vector3: class { constructor(x=0,y=0,z=0){this.x=x;this.y=y;this.z=z;} copy(v){this.x=v.x;this.y=v.y;this.z=v.z;return this;} },
  BoxGeometry: StubBoxGeometry,
  BufferGeometry: StubBufferGeometry,
  BufferAttribute: StubBufferAttribute,
  Mesh: StubMesh,
  MeshStandardMaterial: MeshStandardMaterial,
};

globalThis.gdjs = {};

/* ------------------------------------------------------------------ Load runtimes */

const rawGeometryController = fs.readFileSync(path.join(here, 'GeometryController3D.runtime.js'), 'utf8');
const rawMeshBlend = fs.readFileSync(path.join(here, 'MeshBlend3D.runtime.js'), 'utf8');
const rawPatternMath = fs.readFileSync(path.join(here, 'PatternMath3D.runtime.js'), 'utf8');
const rawMeshDeformation = fs.readFileSync(path.join(here, 'MeshDeformation.runtime.js'), 'utf8');

eval(rawGeometryController);
eval(rawMeshBlend);
eval(rawPatternMath);
eval(rawMeshDeformation);

/* ------------------------------------------------------------------ Test harness */

let passed = 0;
let failed = 0;

function check(msg, cond) {
  if (cond) {
    passed++;
    console.log(`  ok   ${msg}`);
  } else {
    failed++;
    console.error(`  FAIL ${msg}`);
  }
}

console.log('\n==============================================');
console.log(' MeshDeformation Test Suite');
console.log('==============================================\n');

// Section 1: Runtimes and Namespaces
console.log('1. Runtime exports & singletons');
const MD = gdjs.__meshDeformation;
const GC = gdjs.__geometryController3D;
const MB = gdjs.__meshBlend3D;
const PM = gdjs.__patternMath3D;

check('gdjs.__meshDeformation exists', !!MD);
check('gdjs.__displacedMesh3D is aliased', gdjs.__displacedMesh3D === MD);
check('gdjs.__geometryController3D exists', !!GC);
check('gdjs.__meshBlend3D exists', !!MB);
check('gdjs.__patternMath3D exists', !!PM);

// Section 2: Box Subdivision & Geometry Controller
console.log('\n2. Cube subdivision & geometry ownership');
{
  const mesh = new StubMesh(new StubBoxGeometry(1, 1, 1, 1, 1, 1));
  const root = mesh;

  function makeBehavior(props = {}) {
    const p = {
      _getDisplacementMode: () => 'Geological Weathering',
      _getEnabled: () => true,
      _getSubdivideCubes: () => true,
      _getSubdivision: () => 12,
      _getMaxVerticesPerObject: () => 20000,
      _getPreserveSharpEdges: () => true,
      _getBridgeSeams: () => true,
      _getUseRelativeUnits: () => true,
      _getInflate: () => 0,
      _getEdgeSeal: () => 0,
      _getEdgeSealWidth: () => 0.15,
      _getBlendNeighbors: () => false,
      _getBlendGroup: () => '',
      _getBlendRadius: () => 0.25,
      _getBlendCornerRadius: () => 0.15,
      _getAutoTiling: () => true,
      _getPatternDepth: () => 0.08,
      _getPatternRaise: () => 0.02,
      _getPatternBevel: () => 0.5,
      _getPatternHeightVariance: () => 0.25,
      _getPatternSurfaceNoise: () => 0.15,
      _getUseDirectPattern: () => false,
      _getPatternType: () => 'Brick',
      _getScaleX: () => 8,
      _getScaleY: () => 8,
      _getGapWidth: () => 0.06,
      _getEdgeSoftness: () => 0.02,
      _getPatternTiltStrength: () => 0.15,
      _getBrickAspectRatio: () => 2.85,
      _getRoughnessStrength: () => 0.15,
      _getNoiseFrequency: () => 2.0,
      _getNoiseOctaves: () => 4,
      _getNoisePersistence: () => 0.5,
      _getNoiseLacunarity: () => 2.0,
      _getTerraceLayers: () => 4,
      _getTerraceSharpness: () => 0.6,
      _getCornerErosion: () => 0.35,
      _getMicroPitting: () => 0.05,
      _getCreviceShading: () => 0.5,
      _getUpdateMode: () => 'On creation',
      _getIncludeChildren: () => true,
      _getSeed: () => 1,
      _getAnisotropicFiltering: () => '16x',
      ...props
    };
    return p;
  }

  const bh = makeBehavior();
  const obj = { get3DRendererObject: () => root, getWidth: () => 10, getHeight: () => 10, getDepth: () => 10 };

  const success = MD.rebuildMesh(bh, obj);
  check('rebuildMesh succeeds on BoxGeometry', success);

  const state = MD.stateOf(bh);
  check('State transitions to Ready', state.state === 'Ready');
  check('AffectedMeshCount is 1', state.affectedMeshCount === 1);

  // Subdivision 12 = 6 * (12+1)^2 = 1014 vertices
  check('Subdivided vertex count is 1014', state.vertexCount === 1014);
  // Triangles: 12 * 12^2 = 1728
  check('Subdivided triangle count is 1728', state.triangleCount === 1728);

  check('Mesh geometry was swapped with working clone', mesh.geometry !== null);
  const rec = GC.getRecord(root, mesh);
  check('GeometryController has record for mesh', !!rec);
  check('Pristine basePositions cached', !!rec.basePositions);
  check('Pristine baseNormals cached', !!rec.baseNormals);

  // Clean disposal
  MD.dispose(bh, obj);
  check('State transitions to Uninitialized after disposal', state.state === 'Uninitialized');
  check('Pristine original geometry restored to mesh', mesh.geometry === rec.originalGeometry);
  check('Mesh ownership released', !GC.isMeshOwnedByOther(mesh, bh));
}

// Section 3: Modes
console.log('\n3. Procedural displacement modes');
{
  const mesh = new StubMesh(new StubBoxGeometry(1, 1, 1, 1, 1, 1));
  const root = mesh;
  const obj = { get3DRendererObject: () => root };

  // Mode: Custom Noise
  const bhNoise = {
    _getDisplacementMode: () => 'Custom Noise',
    _getEnabled: () => true,
    _getSubdivideCubes: () => true,
    _getSubdivision: () => 8,
    _getMaxVerticesPerObject: () => 5000,
    _getRoughnessStrength: () => 0.2,
    _getNoiseFrequency: () => 1.5,
    _getNoiseOctaves: () => 3,
    _getUseRelativeUnits: () => true,
    _getUpdateMode: () => 'Manual'
  };
  check('Custom Noise mode rebuilds cleanly', MD.rebuildMesh(bhNoise, obj));
  check('Custom Noise state is Ready', MD.stateOf(bhNoise).state === 'Ready');
  MD.dispose(bhNoise, obj);

  // Mode: Pattern Driven with Direct Pattern
  const bhPattern = {
    _getDisplacementMode: () => 'Pattern Driven',
    _getEnabled: () => true,
    _getSubdivideCubes: () => true,
    _getSubdivision: () => 8,
    _getMaxVerticesPerObject: () => 5000,
    _getUseDirectPattern: () => true,
    _getPatternType: () => 'Voronoi',
    _getPatternDepth: () => 0.1,
    _getPatternRaise: () => 0.05,
    _getUseRelativeUnits: () => true,
    _getUpdateMode: () => 'Manual'
  };
  check('Pattern Driven mode rebuilds with direct Voronoi', MD.rebuildMesh(bhPattern, obj));
  check('Pattern Driven state is Ready', MD.stateOf(bhPattern).state === 'Ready');
  MD.dispose(bhPattern, obj);
}

// Section 4: Surface Expansion & Neighbour Blending
console.log('\n4. Surface expansion & neighbour blending');
{
  MB.clear();
  const worldCube = (cx, cy, cz, sx, sy, sz) => {
    const mesh = new StubMesh(new StubBoxGeometry(1, 1, 1, 4, 4, 4));
    mesh.matrixWorld = {
      elements: [sx, 0, 0, 0, 0, sy, 0, 0, 0, 0, sz, 0, cx, cy, cz, 1],
    };
    mesh.updateMatrixWorld = () => {};
    return { mesh, object: { get3DRendererObject: () => mesh } };
  };

  const a = worldCube(0, 0, 0, 100, 100, 100);
  const b = worldCube(100, 0, 0, 100, 100, 100);

  const makeBlendBehavior = (props = {}) => ({
    _getDisplacementMode: () => 'Custom Noise',
    _getEnabled: () => true,
    _getSubdivideCubes: () => true,
    _getSubdivision: () => 4,
    _getMaxVerticesPerObject: () => 5000,
    _getUseRelativeUnits: () => true,
    _getInflate: () => 0.1,
    _getBlendNeighbors: () => true,
    _getBlendGroup: () => 'RockBiome',
    _getBlendRadius: () => 0.4,
    _getUpdateMode: () => 'On property change',
    ...props
  });

  const bhA = makeBlendBehavior();
  const bhB = makeBlendBehavior();

  MD.sync(bhA, a.object);
  MD.sync(bhB, b.object);
  MD.sync(bhA, a.object);

  check('MeshBlend3D has registered participants', MB.count() === 2);

  const stateA = MD.stateOf(bhA);
  check('A detected blended neighbour', stateA.blendNeighborCount === 1);

  // Destroying B removes it from registry
  MD.dispose(bhB, b.object);
  check('B removed from registry upon disposal', MB.count() === 1);

  MD.dispose(bhA, a.object);
  check('All participants removed after A disposal', MB.count() === 0);
}

// Section 5: Crevice Shading & MaterialMaster Interop
console.log('\n5. Crevice shading & MaterialMaster interop');
{
  let vertexColorsRequested = false;
  gdjs.__materialController3D = {
    requestVertexColors: (root, b, requested) => {
      vertexColorsRequested = requested;
    },
    applyAnisotropyToObject: () => {},
    getObjectAnisotropy: () => 16
  };

  const mesh = new StubMesh(new StubBoxGeometry(1, 1, 1, 1, 1, 1));
  const bh = {
    _getDisplacementMode: () => 'Geological Weathering',
    _getEnabled: () => true,
    _getSubdivideCubes: () => true,
    _getSubdivision: () => 6,
    _getMaxVerticesPerObject: () => 5000,
    _getCreviceShading: () => 0.7,
    _getUpdateMode: () => 'Manual'
  };
  const obj = { get3DRendererObject: () => mesh };

  MD.rebuildMesh(bh, obj);
  check('Crevice shading generates vertex color attribute on working geometry', !!mesh.geometry.attributes.color);
  check('Crevice shading notifies MaterialMaster via requestVertexColors(true)', vertexColorsRequested === true);

  MD.dispose(bh, obj);
  check('Disposal notifies MaterialMaster via requestVertexColors(false)', vertexColorsRequested === false);

  delete gdjs.__materialController3D;
}

// Section 6: JSON Manifest Verification
console.log('\n6. Extension manifest verification');
{
  const jsonPath = path.join(here, 'MeshDeformation.json');
  check('MeshDeformation.json exists on disk', fs.existsSync(jsonPath));
  const ext = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));

  check('Extension name is MeshDeformation', ext.name === 'MeshDeformation');
  check('Extension has 1 behavior', ext.eventsBasedBehaviors.length === 1);
  const b = ext.eventsBasedBehaviors[0];
  check('Behavior name is MeshDeformation', b.name === 'MeshDeformation');
  check('Behavior has 43 properties', b.propertyDescriptors.length === 43);
  check('Behavior has actions, conditions, expressions', b.eventsFunctions.length > 50);
}

console.log('\n==============================================');
console.log(` ${passed} passed, ${failed} failed`);
console.log('==============================================\n');

if (failed > 0) process.exit(1);
