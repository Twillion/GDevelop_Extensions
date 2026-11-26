/**
 * test-material-suite.mjs — drives the complete Material 3D Micro-Extension Suite under Node with a stub THREE.
 *
 * Run: node MaterialMaster/test-materialmaster.mjs
 *
 * WHAT THIS PROVES, AND WHAT IT DOES NOT
 *
 * It does NOT prove the extension works in GDevelop. Only loading it in the editor does that, and
 * two whole classes of failure are invisible here by construction: the stub THREE never compiles
 * GLSL, so a broken shader passes every check below and simply never draws; and nothing here
 * exercises how GDevelop actually loads and installs the runtimes.
 *
 * What it does prove is the behaviour a JSON lint cannot see and that fails silently in-engine:
 * the property-override layer, material-class selection, exact mesh/slot targeting, restoration,
 * shader-chain composition and clone survival, contributor attach/detach across material
 * generations, geometry ownership and disposal, the hot-path guards that keep static contributors
 * from resolving targets every frame, and the surface-expansion, neighbour-blending, tint and UV
 * arithmetic added for packed voxel grids.
 *
 * All twelve runtime files are loaded here; keep it that way when adding one.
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
  /**
   * Models THREE.Material.copy() faithfully, which the first version of this stub did not:
   *   - userData is JSON round-tripped, so an object stored there loses its prototype
   *   - custom direct properties (__brdfPatched, __brdfOriginalRef) are NOT carried over
   *   - onBeforeCompile is NOT carried over
   * Getting this wrong is what let "src.clone is not a function" reach GDevelop.
   */
  clone() {
    const c = new this.constructor();
    for (const k of ['name', 'wireframe', 'fog', 'transparent', 'opacity', 'alphaTest',
                     'side', 'depthWrite', 'roughness', 'metalness', 'emissiveIntensity',
                     'transmission', 'ior', 'thickness', 'clearcoat', 'clearcoatRoughness',
                     'map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap',
                     'vertexColors', 'aoMapIntensity', 'envMapIntensity', 'alphaMap',
                     'flatShading', 'toneMapped']) {
      if (this[k] !== undefined) c[k] = this[k];
    }
    // A Vector2 on the real material, so a plain assignment would alias it into the clone.
    if (this.normalScale) c.normalScale = new THREE.Vector2(this.normalScale.x, this.normalScale.y);
    if (this.color) c.color = new StubColor().copy(this.color);
    if (this.emissive) c.emissive = new StubColor().copy(this.emissive);
    c.userData = JSON.parse(JSON.stringify(this.userData ?? {}));
    return c;
  }
  dispose() { this.disposed = true; }
}
class MeshBasicMaterial extends BaseMat { constructor() { super(); this.isMeshBasicMaterial = true; this.type = 'MeshBasicMaterial'; } }
class MeshStandardMaterial extends BaseMat {
  constructor() { super(); this.isMeshStandardMaterial = true; this.type = 'MeshStandardMaterial';
    this.roughness = 0.5; this.metalness = 0; this.emissive = new StubColor(); this.emissiveIntensity = 1;
    this.normalScale = new THREE.Vector2(1, 1); this.aoMapIntensity = 1; this.envMapIntensity = 1;
    this.alphaMap = null; this.flatShading = false; this.toneMapped = true; }
}
class MeshPhysicalMaterial extends MeshStandardMaterial {
  constructor() { super(); this.isMeshPhysicalMaterial = true; this.type = 'MeshPhysicalMaterial';
    this.transmission = 0; this.ior = 1.5; this.thickness = 0.01; this.clearcoat = 0; this.clearcoatRoughness = 0;
    // Native r160 fields used by the sheen / iridescence / anisotropy module.
    this.sheen = 0; this.sheenColor = new StubColor(); this.sheenRoughness = 1;
    this.iridescence = 0; this.iridescenceIOR = 1.3; this.iridescenceThicknessRange = [100, 400];
    this.anisotropy = 0; this.anisotropyRotation = 0; }
}
class StubTexture {
  constructor() {
    this.isTexture = true;
    this.wrapS = 1001;
    this.wrapT = 1001;
    // What gdjs.PixiImageManager.getThreeTexture actually produces: LinearFilter, which is one
    // of the two filters for which Three.js generates no mipmaps at all.
    this.minFilter = 1006;
    this.magFilter = 1006;
    this.generateMipmaps = true;
    this.userData = {};
    this.repeat = new THREE.Vector2(1,1);
    this.offset = new THREE.Vector2();
    this.center = new THREE.Vector2(.5,.5);
    this.rotation = 0;
    this.anisotropy = 1;
    this.needsUpdate = false;
    this.disposed = false;
    this.updates = 0;
  }
  clone() {
    const t = new StubTexture();
    t.anisotropy = this.anisotropy;
    t.wrapS = this.wrapS;
    t.wrapT = this.wrapT;
    t.minFilter = this.minFilter;
    t.magFilter = this.magFilter;
    t.generateMipmaps = this.generateMipmaps;
    return t;
  }
  dispose() { this.disposed = true; }
  update() { this.updates++; }
}

class StubDataTexture extends StubTexture {
  constructor(data, width, height, format) {
    super();
    this.isDataTexture = true;
    this.image = { data, width, height };
    this.format = format;
  }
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
  }
  setAttribute(name, attr) { this.attributes[name] = attr; return this; }
  getAttribute(name) { return this.attributes[name]; }
  deleteAttribute(name) { delete this.attributes[name]; }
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
  computeBoundingBox() {}
  computeBoundingSphere() {}
  clone() {
    const g = new StubBufferGeometry();
    for (const [k, v] of Object.entries(this.attributes)) {
      g.setAttribute(k, new StubBufferAttribute(new Float32Array(v.array), v.itemSize));
    }
    g.groups = this.groups.map(grp => ({ ...grp }));
    if (this.index) g.index = { array: new Uint16Array(this.index.array), count: this.index.count };
    return g;
  }
  dispose() { this.disposed = true; }
}

class StubBoxGeometry extends StubBufferGeometry {
  constructor(width = 1, height = 1, depth = 1, ws = 1, hs = 1, ds = 1) {
    super();
    this.type = 'BoxGeometry';
    this.parameters = { width, height, depth, widthSegments: ws, heightSegments: hs, depthSegments: ds };
    const seg = ws;
    const faceVerts = (seg + 1) * (seg + 1);
    const totalVerts = 6 * faceVerts;
    const positions = new Float32Array(totalVerts * 3);
    const normals = new Float32Array(totalVerts * 3);
    const uvs = new Float32Array(totalVerts * 2);

    const faceNormals = [
      [1, 0, 0], [-1, 0, 0],
      [0, 1, 0], [0, -1, 0],
      [0, 0, 1], [0, 0, -1],
    ];

    let vIdx = 0;
    for (let f = 0; f < 6; f++) {
      const fn = faceNormals[f];
      this.groups.push({ start: f * seg * seg * 6, count: seg * seg * 6, materialIndex: f });
      for (let iy = 0; iy <= seg; iy++) {
        for (let ix = 0; ix <= seg; ix++) {
          const u = ix / seg;
          const v = 1 - (iy / seg);
          uvs[vIdx * 2] = u;
          uvs[vIdx * 2 + 1] = v;
          normals[vIdx * 3] = fn[0];
          normals[vIdx * 3 + 1] = fn[1];
          normals[vIdx * 3 + 2] = fn[2];

          const px = (u - 0.5) * width;
          const py = (v - 0.5) * height;
          if (fn[0] !== 0) {
            positions[vIdx * 3] = fn[0] * width * 0.5;
            positions[vIdx * 3 + 1] = py;
            positions[vIdx * 3 + 2] = px;
          } else if (fn[1] !== 0) {
            positions[vIdx * 3] = px;
            positions[vIdx * 3 + 1] = fn[1] * height * 0.5;
            positions[vIdx * 3 + 2] = py;
          } else {
            positions[vIdx * 3] = px;
            positions[vIdx * 3 + 1] = py;
            positions[vIdx * 3 + 2] = fn[2] * depth * 0.5;
          }
          vIdx++;
        }
      }
    }
    this.setAttribute('position', new StubBufferAttribute(positions, 3));
    this.setAttribute('normal', new StubBufferAttribute(normals, 3));
    this.setAttribute('uv', new StubBufferAttribute(uvs, 2));
    this.index = { count: 6 * seg * seg * 6, array: new Uint16Array(6 * seg * seg * 6) };
  }
}

globalThis.THREE = {
  MeshBasicMaterial, MeshStandardMaterial, MeshPhysicalMaterial,
  Color: StubColor,
  BufferAttribute: StubBufferAttribute,
  BufferGeometry: StubBufferGeometry,
  BoxGeometry: StubBoxGeometry,
  FrontSide: 0, BackSide: 1, DoubleSide: 2,
  NormalBlending: 1, AdditiveBlending: 2, MultiplyBlending: 4,
  SRGBColorSpace: 'srgb', LinearSRGBColorSpace: 'srgb-linear',
  NearestFilter: 1003, NearestMipmapNearestFilter: 1004, NearestMipmapLinearFilter: 1005,
  LinearFilter: 1006, LinearMipmapNearestFilter: 1007, LinearMipmapLinearFilter: 1008,
  RepeatWrapping: 1000, ClampToEdgeWrapping: 1001,
  Vector2: class {
    constructor(x = 0, y = 0) { this.x = x; this.y = y; }
    set(x, y) { this.x = x; this.y = y; return this; }
    copy(v) { this.x = v.x; this.y = v.y; return this; }
  },
  Vector3: class { constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; } set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; } },
  Matrix3: class { setUvTransform() { return this; } identity() { return this; } },
  Texture: StubTexture,
  DataTexture: StubDataTexture,
  RGBAFormat: 1023,
  // A minimal stand-in for the real chunk, carrying the one call BRDF rewrites. Without this the
  // injector cannot be exercised at all, which is how a shader edit reaches the engine untested.
  ShaderChunk: {
    lights_physical_pars_fragment: [
      'void RE_Direct_Physical( const in IncidentLight directLight, const in vec3 geometryPosition,',
      '  const in vec3 geometryNormal, const in vec3 geometryViewDir, inout ReflectedLight reflectedLight ) {',
      '  float dotNL = saturate( dot( geometryNormal, directLight.direction ) );',
      '  vec3 irradiance = dotNL * directLight.color;',
      '  reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );',
      '}',
      'void RE_IndirectDiffuse_Physical( const in vec3 irradiance, inout ReflectedLight reflectedLight ) {',
      '  reflectedLight.indirectDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );',
      '}',
    ].join('\n'),
  },
};

globalThis.gdjs = {};

/* ------------------------------------------------------------------ load runtime */

const chainSrc = fs.readFileSync(path.join(here, 'ShaderChain.runtime.js'), 'utf8');
new Function('runtimeScene', 'eventsFunctionContext', chainSrc)(null, null);
const controllerSrc = fs.readFileSync(path.join(here, 'MaterialController3D.runtime.js'), 'utf8');
new Function('runtimeScene', 'eventsFunctionContext', controllerSrc)(null, null);
const coreSrc = fs.readFileSync(path.join(here, 'MaterialCore3D.runtime.js'), 'utf8');
new Function('runtimeScene', 'eventsFunctionContext', coreSrc)(null, null);
const textureMapsSrc = fs.readFileSync(path.join(here, 'sub_extensions', 'MaterialTextureMaps3D', 'TextureMaps3D.runtime.js'), 'utf8');
new Function('runtimeScene', 'eventsFunctionContext', textureMapsSrc)(null, null);
const physicalSrc = fs.readFileSync(path.join(here, 'sub_extensions', 'MaterialPhysical3D', 'PhysicalMaterial3D.runtime.js'), 'utf8');
new Function('runtimeScene', 'eventsFunctionContext', physicalSrc)(null, null);
const wetSrc = fs.readFileSync(path.join(here, 'sub_extensions', 'MaterialWetness3D', 'WetMaterial3D.runtime.js'), 'utf8');
new Function('runtimeScene', 'eventsFunctionContext', wetSrc)(null, null);
const animatedSrc = fs.readFileSync(path.join(here, 'sub_extensions', 'MaterialAnimated3D', 'AnimatedMaterial3D.runtime.js'), 'utf8');
new Function('runtimeScene', 'eventsFunctionContext', animatedSrc)(null, null);
const patternMathSrc = fs.readFileSync(path.join(here, 'sub_extensions', 'MaterialPatterns3D', 'PatternMath3D.runtime.js'), 'utf8');
new Function('runtimeScene', 'eventsFunctionContext', patternMathSrc)(null, null);
const patternSrc = fs.readFileSync(path.join(here, 'sub_extensions', 'MaterialPatterns3D', 'PatternMaterial3D.runtime.js'), 'utf8');
new Function('runtimeScene', 'eventsFunctionContext', patternSrc)(null, null);
const brdfSrc = fs.readFileSync(path.join(here, 'sub_extensions', 'MaterialBRDF3D', 'BRDFMaterial.runtime.js'), 'utf8');
new Function('runtimeScene', 'eventsFunctionContext', brdfSrc)(null, null);
const specularAASrc = fs.readFileSync(path.join(here, 'sub_extensions', 'MaterialSpecularAA3D', 'SpecularAA3D.runtime.js'), 'utf8');
new Function('runtimeScene', 'eventsFunctionContext', specularAASrc)(null, null);
const retroPSXSrc = fs.readFileSync(path.join(here, 'sub_extensions', 'MaterialRetroPSX3D', 'RetroPSXMaterial3D.runtime.js'), 'utf8');
new Function('runtimeScene', 'eventsFunctionContext', retroPSXSrc)(null, null);
const emissivePulseSrc = fs.readFileSync(path.join(here, 'sub_extensions', 'MaterialEmissivePulse3D', 'EmissivePulseMaterial3D.runtime.js'), 'utf8');
new Function('runtimeScene', 'eventsFunctionContext', emissivePulseSrc)(null, null);
const rimGlowSrc = fs.readFileSync(path.join(here, 'sub_extensions', 'MaterialRimGlow3D', 'RimGlowMaterial3D.runtime.js'), 'utf8');
new Function('runtimeScene', 'eventsFunctionContext', rimGlowSrc)(null, null);
const dissolveSrc = fs.readFileSync(path.join(here, 'sub_extensions', 'MaterialDissolve3D', 'DissolveMaterial3D.runtime.js'), 'utf8');
new Function('runtimeScene', 'eventsFunctionContext', dissolveSrc)(null, null);
const distortionSrc = fs.readFileSync(path.join(here, 'sub_extensions', 'MaterialDistortion3D', 'DistortionMaterial3D.runtime.js'), 'utf8');
new Function('runtimeScene', 'eventsFunctionContext', distortionSrc)(null, null);
const matcapSrc = fs.readFileSync(path.join(here, 'sub_extensions', 'MaterialMatcap3D', 'MatcapMaterial3D.runtime.js'), 'utf8');
new Function('runtimeScene', 'eventsFunctionContext', matcapSrc)(null, null);
const decalDamageSrc = fs.readFileSync(path.join(here, 'sub_extensions', 'MaterialDecalDamage3D', 'DecalDamageMaterial3D.runtime.js'), 'utf8');
new Function('runtimeScene', 'eventsFunctionContext', decalDamageSrc)(null, null);
const triplanarSrc = fs.readFileSync(path.join(here, 'sub_extensions', 'MaterialTriplanar3D', 'TriplanarMaterial3D.runtime.js'), 'utf8');
new Function('runtimeScene', 'eventsFunctionContext', triplanarSrc)(null, null);
const hologramSrc = fs.readFileSync(path.join(here, 'sub_extensions', 'MaterialHologram3D', 'HologramMaterial3D.runtime.js'), 'utf8');
new Function('runtimeScene', 'eventsFunctionContext', hologramSrc)(null, null);
const toonRampSrc = fs.readFileSync(path.join(here, 'sub_extensions', 'MaterialToonRamp3D', 'ToonRampMaterial3D.runtime.js'), 'utf8');
new Function('runtimeScene', 'eventsFunctionContext', toonRampSrc)(null, null);
const subsurfaceSrc = fs.readFileSync(path.join(here, 'sub_extensions', 'MaterialSubsurface3D', 'SubsurfaceMaterial3D.runtime.js'), 'utf8');
new Function('runtimeScene', 'eventsFunctionContext', subsurfaceSrc)(null, null);
const M3 = globalThis.gdjs.__material3D;
if (!M3) { console.error('FAIL: runtime did not register gdjs.__material3D'); process.exit(1); }

/* ------------------------------------------------------------------ stub object/behavior */

let nextMeshId = 1;
const makeMesh = (name, mat, geom = {}) => ({
  isMesh: true, name, uuid: `mesh-${nextMeshId++}`, material: mat, geometry: geom, userData: {},
  castShadow: false, receiveShadow: false, renderOrder: 0,
  traverse(fn) { fn(this); },
});

const makeBehavior = (props) => {
  const b = {};
  for (const [k, v] of Object.entries(props)) {
    b['_get' + k] = () => props[k];
    b['_set' + k] = (nv) => { props[k] = nv; };
  }
  return b;
};

const DEFAULTS = {
  ApplyOnCreation: true, UpdateMode: 'Apply once', CloneMaterials: true, IncludeChildren: true,
  TargetMode: 'All materials', MaterialIndex: 0, MaterialName: '', MeshName: '',
  ShaderType: 'Auto', UseBaseColor: false, BaseColor: '255;255;255',
  UseRoughness: false, Roughness: 0.5, UseMetalness: false, Metalness: 0,
  UseEmissive: false, EmissiveColor: '0;0;0', EmissiveStrength: 1,
  AlbedoMap: '', NormalMap: '', NormalScale: 1, RoughnessMap: '', MetalnessMap: '',
  AOMap: '', AOIntensity: 1, EmissiveMap: '',
  Transmission: 0, IOR: 1.5, Thickness: 0.1, Clearcoat: 0, ClearcoatRoughness: 0,
  TextureFiltering: 'Keep Original', AnisotropicFiltering: '16x', TilingX: 1, TilingY: 1, OffsetX: 0, OffsetY: 0,
  RotationAngle: 0, RotationCenterX: 0.5, RotationCenterY: 0.5,
  EnableScroll: false, ScrollSpeedX: 0, ScrollSpeedY: 0, ScrollRotationSpeed: 0,
  EnableFlipbook: false, FlipbookColumns: 1, FlipbookRows: 1, FlipbookFPS: 12,
  FlipbookLoop: true, FlipbookTotalFrames: 0,
  AlphaMode: 'Preserve', Alpha: 1, AlphaCutoff: 0.1, DepthWrite: true,
  MaterialSide: 'Preserve', Wireframe: false, Fog: true,
  CastShadow: true, ReceiveShadow: true, RenderOrder: 0,
  Sheen: 0, SheenColor: '255;255;255', SheenRoughness: 1,
  Iridescence: 0, IridescenceIOR: 1.3, IridescenceThicknessMin: 100, IridescenceThicknessMax: 400,
  Anisotropy: 0, AnisotropyRotation: 0,
  Wetness: 0, Porosity: 0.5,
};

const setup = (overrideProps = {}, baseMat = new MeshStandardMaterial()) => {
  const mesh = makeMesh('Body', baseMat);
  const behavior = makeBehavior({ ...DEFAULTS, ...overrideProps });
  const object = {
    get3DRendererObject: () => mesh,
    hasBehavior: (name) => name === 'MaterialCore3D' || name === 'MaterialMaster'
  };
  const game = { getImageManager: () => ({ getPIXITexture: () => null }) };
  return { mesh, behavior, object, game };
};

/* ------------------------------------------------------------------ assertions */

let pass = 0, fail = 0;
const check = (name, cond, detail = '') => {
  if (cond) { pass++; console.log(`  ok   ${name}`); }
  else { fail++; console.log(`  FAIL ${name}${detail ? '  — ' + detail : ''}`); }
};

console.log('\n1. Material class selection');
{
  const a = setup();
  M3.applyToBehavior(a.behavior, a.object, a.game);
  check('Auto with no physical props builds Standard',
    a.mesh.material.isMeshStandardMaterial && !a.mesh.material.isMeshPhysicalMaterial,
    a.mesh.material.type);

  const b = setup({ Transmission: 0.9 });
  M3.applyToBehavior(b.behavior, b.object, b.game);
  check('Core ignores extracted transmission fields', b.mesh.material.isMeshPhysicalMaterial !== true, b.mesh.material.type);
  check('  and does not assign transmission', b.mesh.material.transmission === undefined, String(b.mesh.material.transmission));

  const c = setup({ Clearcoat: 0.5 });
  M3.applyToBehavior(c.behavior, c.object, c.game);
  check('Core ignores extracted clearcoat fields', c.mesh.material.isMeshPhysicalMaterial !== true, c.mesh.material.type);

  const d = setup({ ShaderType: 'Basic (unlit)' });
  M3.applyToBehavior(d.behavior, d.object, d.game);
  check('Explicit Basic builds Basic', d.mesh.material.isMeshBasicMaterial === true, d.mesh.material.type);

  const e = setup({ ShaderType: 'Physical (transmission, clearcoat)' });
  M3.applyToBehavior(e.behavior, e.object, e.game);
  check('Explicit Physical builds Physical even with no physical props',
    e.mesh.material.isMeshPhysicalMaterial === true, e.mesh.material.type);
}

console.log('\n2. Preserve defaults do not clobber the model');
{
  const authored = new MeshStandardMaterial();
  authored.transparent = true; authored.opacity = 0.4; authored.side = THREE.DoubleSide;
  const a = setup({}, authored);
  M3.applyToBehavior(a.behavior, a.object, a.game);
  check('AlphaMode Preserve keeps transparency', a.mesh.material.transparent === true);
  check('AlphaMode Preserve keeps opacity', a.mesh.material.opacity === 0.4, String(a.mesh.material.opacity));
  check('MaterialSide Preserve keeps DoubleSide', a.mesh.material.side === THREE.DoubleSide, String(a.mesh.material.side));

  const b = setup({ AlphaMode: 'Opaque' }, (() => { const m = new MeshStandardMaterial(); m.transparent = true; m.opacity = 0.4; return m; })());
  M3.applyToBehavior(b.behavior, b.object, b.game);
  check('AlphaMode Opaque does flatten transparency', b.mesh.material.transparent === false && b.mesh.material.opacity === 1);
}

console.log('\n3. Runtime override layer');
{
  const a = setup();
  M3.applyToBehavior(a.behavior, a.object, a.game);
  check('starts at property roughness', a.mesh.material.roughness === 0.5, String(a.mesh.material.roughness));

  M3.setOverride(a.behavior, 'Roughness', 0.9);
  check('override marks dirty', M3.isDirty(a.behavior) === true);
  M3.refreshSettings(a.behavior);
  check('refresh applies the override', a.mesh.material.roughness === 0.9, String(a.mesh.material.roughness));
  check('refresh clears dirty', M3.isDirty(a.behavior) === false);

  // The falsy-value trap: hasOwnProperty, not truthiness.
  M3.setOverride(a.behavior, 'Roughness', 0);
  M3.refreshSettings(a.behavior);
  check('override of 0 wins over the property', a.mesh.material.roughness === 0, String(a.mesh.material.roughness));

  M3.setOverride(a.behavior, 'Wireframe', true);
  M3.refreshSettings(a.behavior);
  check('boolean override applies', a.mesh.material.wireframe === true);

  M3.setOverride(a.behavior, 'CastShadow', false);
  M3.setOverride(a.behavior, 'RenderOrder', 7);
  M3.refreshSettings(a.behavior);
  check('mesh-level castShadow override applies', a.mesh.castShadow === false);
  check('mesh-level renderOrder override applies', a.mesh.renderOrder === 7, String(a.mesh.renderOrder));
}

console.log('\n4. Diagnostics reflect reality');
{
  const a = setup();
  check('state before apply is Uninitialized', M3.getStateName(a.behavior) === 'Uninitialized', M3.getStateName(a.behavior));
  M3.applyToBehavior(a.behavior, a.object, a.game);
  check('state after apply is Ready', M3.getStateName(a.behavior) === 'Ready', M3.getStateName(a.behavior));
  check('mesh count is 1', M3.getMeshCount(a.behavior) === 1, String(M3.getMeshCount(a.behavior)));
  check('material count is 1', M3.getMaterialCount(a.behavior) === 1, String(M3.getMaterialCount(a.behavior)));
  check('no error recorded', M3.getError(a.behavior) === '', M3.getError(a.behavior));
  check('material class reported as Standard', M3.getMaterialClassName(a.behavior) === 'Standard', M3.getMaterialClassName(a.behavior));

  const b = setup({ Transmission: 0.5 });
  M3.applyToBehavior(b.behavior, b.object, b.game);
  check('legacy physical fields do not affect Core diagnostics', M3.getMaterialClassName(b.behavior) === 'Standard', M3.getMaterialClassName(b.behavior));

  // No renderer at all — the failure must be visible, not silent.
  const c = setup();
  c.object.get3DRendererObject = () => null;
  M3.applyToBehavior(c.behavior, c.object, c.game);
  check('missing renderer reports a non-Ready state', M3.getStateName(c.behavior) !== 'Ready', M3.getStateName(c.behavior));
  check('  and matched zero meshes', M3.getMeshCount(c.behavior) === 0, String(M3.getMeshCount(c.behavior)));
}

console.log('\n5. Targeting by mesh name');
{
  const a = setup({ TargetMode: 'Mesh name', MeshName: 'Nope' });
  M3.applyToBehavior(a.behavior, a.object, a.game);
  check('non-matching mesh name matches nothing', M3.getMaterialCount(a.behavior) === 0, String(M3.getMaterialCount(a.behavior)));

  const b = setup({ TargetMode: 'Mesh name', MeshName: 'Body' });
  M3.applyToBehavior(b.behavior, b.object, b.game);
  check('matching mesh name matches one', M3.getMaterialCount(b.behavior) === 1, String(M3.getMaterialCount(b.behavior)));
}

console.log('\n6. Restore drops overrides');
{
  const a = setup();
  M3.applyToBehavior(a.behavior, a.object, a.game);
  M3.setOverride(a.behavior, 'Roughness', 0.99);
  const st = M3.getBehaviorState(a.behavior);
  M3.restoreOriginalMaterials(st, [a.mesh]);
  check('restore clears overrides', Object.keys(st.overrides).length === 0, JSON.stringify(st.overrides));
  check('restore clears dirty', st.dirty === false);
  check('restore resets state', st.state === 'Uninitialized', st.state);
}

console.log('\n7. BRDF composition hook');
{
  const brdfSrc = fs.readFileSync(path.join(here, 'sub_extensions', 'MaterialBRDF3D', 'BRDFMaterial.runtime.js'), 'utf8');
  new Function('runtimeScene', 'eventsFunctionContext', brdfSrc)(null, null);
  const B = globalThis.gdjs.__brdfMaterial3D;
  check('BRDF runtime registers', !!B);
  check('  and exports reapplyIfPatched', typeof B.reapplyIfPatched === 'function');

  const a = setup();
  // Nothing patched yet — the hook must be a no-op, not an error.
  check('reapplyIfPatched is a no-op when unpatched', B.reapplyIfPatched(a.object) === false);

  // Patch, then let Material3D swap the material out from under it.
  B.apply(a.object, B.readParams(makeBehavior({
    BRDFModel: 'oren-nayar', Roughness: 0.5, FollowMaterialRoughness: false,
    DiffuseFresnel: 1, DiffuseFresnelFalloff: 0.75, DiffuseFresnelTangentFalloff: 0.75,
    RetroReflection: 1, RetroReflectionFalloff: 0.75, RetroReflectionTangentFalloff: 0.75,
    SmoothTerminator: 0, SmoothTerminatorLength: 0.5,
  })));
  check('BRDF waits for Core targets instead of replacing the material', a.mesh.material.userData.__brdfPatched !== true);
  check('  and records params for re-patching', !!a.mesh.userData.__brdf || !!a.object.get3DRendererObject().userData.__brdf);

  M3.applyToBehavior(a.behavior, a.object, a.game);
  check('BRDF patch survives a Material3D apply', a.mesh.material.__brdfPatched === true,
    'patch was lost — the composition hook did not fire');
  check('  and the live material has an onBeforeCompile hook',
    typeof a.mesh.material.onBeforeCompile === 'function');

  // Regression: reported from GDevelop as "TypeError: src.clone is not a function".
  // THREE.Material.copy() JSON round-trips userData, so a Material stored there came back as a
  // plain object on the next clone. Repeated apply/clone cycles must stay stable.
  let threw = null;
  try {
    for (let i = 0; i < 4; i++) {
      M3.applyToBehavior(a.behavior, a.object, a.game);
      B.reapplyIfPatched(a.object);
    }
  } catch (e) { threw = e; }
  check('repeated apply + re-patch cycles do not throw', threw === null, threw && threw.message);
  check('  material is still patched after 4 cycles', a.mesh.material.__brdfPatched === true);
  check('  and BRDF no longer keeps an original material clone reference',
    a.mesh.material.__brdfOriginalRef === undefined);

  // A clone of a patched material must not claim to be patched — it has no hook.
  const stray = a.mesh.material.clone();
  check('a clone of a patched material reads as unpatched',
    stray.__brdfPatched === undefined, 'clone inherited a stale patched flag');
}


console.log('\n10. Shared shader chain');
{
  const chain = globalThis.gdjs.__m3dShaderChain;
  check('chain registered', !!chain);
  check('BRDF registered itself as an injector', chain.registeredIds().indexOf('brdf') >= 0,
    JSON.stringify(chain.registeredIds()));

  // Two injectors must both run. Before the chain, whichever assigned onBeforeCompile last won.
  const ran = [];
  chain.register({
    id: 'test-early', chunk: 'map_fragment', order: 100,
    isActive: (m) => m.__testEarly === true,
    key: () => 'v1',
    inject: (shader) => { ran.push('test-early'); shader.fragmentShader += '\n// early'; },
  });
  chain.register({
    id: 'test-late', chunk: 'roughnessmap_fragment', order: 900,
    isActive: (m) => m.__testLate === true,
    key: () => 'v1',
    inject: (shader) => { ran.push('test-late'); shader.fragmentShader += '\n// late'; },
  });

  const mat = new MeshStandardMaterial();
  mat.__testEarly = true;
  mat.__testLate = true;
  chain.install(mat);
  const shader = { uniforms: {}, fragmentShader: 'void main(){}', vertexShader: '' };
  mat.onBeforeCompile(shader);

  check('both injectors ran', ran.join(',') === 'test-early,test-late', ran.join(','));
  check('  ordered by declared order', ran[0] === 'test-early');
  check('  both edits are present in the shader',
    shader.fragmentShader.includes('// early') && shader.fragmentShader.includes('// late'));
  check('injectedIds reports what ran', chain.injectedIds(mat).join(',') === 'test-early,test-late',
    chain.injectedIds(mat).join(','));
  check('hasInjector answers per id', chain.hasInjector(mat, 'test-late') === true);

  // Cache key must distinguish feature combinations, or Three.js reuses one compiled program
  // across materials whose generated source differs.
  const keyBoth = mat.customProgramCacheKey();
  mat.__testLate = false;
  const keyOne = mat.customProgramCacheKey();
  check('cache key varies with the active set', keyBoth !== keyOne, `${keyBoth} vs ${keyOne}`);

  // A failing injector must not cost the others their edits.
  chain.register({
    id: 'test-throws', chunk: 'map_fragment', order: 50,
    isActive: (m) => m.__testEarly === true,
    key: () => 'v1',
    inject: () => { throw new Error('deliberate'); },
  });
  const shader2 = { uniforms: {}, fragmentShader: 'void main(){}', vertexShader: '' };
  let threw2 = null;
  try { mat.onBeforeCompile(shader2); } catch (e) { threw2 = e; }
  check('a throwing injector does not break the chain', threw2 === null, threw2 && threw2.message);
  check('  and the healthy injector still applied', shader2.fragmentShader.includes('// early'));

  // The copy() trap again, one level up: clones lose onBeforeCompile entirely.
  const cloned = mat.clone();
  check('a clone loses the chain hook', chain.isInstalled(cloned) === false);
  cloned.__testEarly = true;
  check('ensure() re-installs it', chain.ensure(cloned) === true);
  check('  and the clone is now hooked', chain.isInstalled(cloned) === true);
}

console.log('\n11. Chain survives a Material3D apply');
{
  const chain = globalThis.gdjs.__m3dShaderChain;
  const B = globalThis.gdjs.__brdfMaterial3D;
  const a = setup();
  B.apply(a.object, B.readParams(makeBehavior({
    BRDFModel: 'toon', Roughness: 0.5, FollowMaterialRoughness: false,
    DiffuseFresnel: 1, DiffuseFresnelFalloff: 0.75, DiffuseFresnelTangentFalloff: 0.75,
    RetroReflection: 1, RetroReflectionFalloff: 0.75, RetroReflectionTangentFalloff: 0.75,
    SmoothTerminator: 0, SmoothTerminatorLength: 0.5,
  })));
  M3.applyToBehavior(a.behavior, a.object, a.game);
  check('BRDF installed the chain on the Core-owned material', chain.isInstalled(a.mesh.material) === true);
  check('chain is still installed after a material rebuild', chain.isInstalled(a.mesh.material) === true,
    'the ensure() pass in applyToBehavior did not run');
  check('  and BRDF is still an active injector on it',
    chain.activeFor(a.mesh.material).some((i) => i.id === 'brdf'));
}


console.log('\n12. BRDF polish: ordering, dead sliders, honest diagnostics');
{
  const chain = globalThis.gdjs.__m3dShaderChain;
  const B = globalThis.gdjs.__brdfMaterial3D;

  const brdfBehavior = (over = {}) => makeBehavior({
    BRDFModel: 'oren-nayar', Roughness: 0.5, FollowMaterialRoughness: true,
    DiffuseFresnel: 1, DiffuseFresnelFalloff: 0.75, DiffuseFresnelTangentFalloff: 0.75,
    RetroReflection: 1, RetroReflectionFalloff: 0.75, RetroReflectionTangentFalloff: 0.75,
    SmoothTerminator: 0, SmoothTerminatorLength: 0.5, ...over,
  });

  // The dead sliders are gone: readParams must not reach for colour getters that no longer exist.
  const params = B.readParams(brdfBehavior());
  check('readParams no longer reads colour', !('r' in params) && !('g' in params) && !('b' in params),
    Object.keys(params).join(','));
  check('  and does read the follow toggle', params.followMaterialRoughness === true);

  // BRDF is the base layer and must sort ahead of the modifier bands.
  const ids = chain.registeredIds();
  const early = { id: 'z-late-probe', chunk: 'roughnessmap_fragment', order: 500,
    isActive: (m) => m.__probe === true, key: () => 'v', inject: () => {} };
  chain.register(early);
  const mat = new MeshStandardMaterial();
  mat.__probe = true;
  const a = setup();
  B.apply(a.object, B.readParams(brdfBehavior()));
  M3.applyToBehavior(a.behavior, a.object, a.game);
  a.mesh.material.__probe = true;
  const order = chain.activeFor(a.mesh.material).map((i) => i.id);
  check('BRDF sorts before a band-400 modifier', order.indexOf('brdf') === 0, order.join(','));

  // Follow-material-roughness: the diffuse uniform tracks material.roughness.
  const b = setup({ Roughness: 0.9, UseRoughness: true });
  B.apply(b.object, B.readParams(brdfBehavior()));
  M3.applyToBehavior(b.behavior, b.object, b.game);
  check('diffuse roughness follows the material',
    Math.abs(b.mesh.material.__brdfUniforms.uBrdfRoughness.value - 0.9) < 1e-9,
    String(b.mesh.material.__brdfUniforms.uBrdfRoughness.value));

  // With the toggle off, the behavior's own number is authoritative again.
  const c = setup();
  B.apply(c.object, B.readParams(brdfBehavior({ FollowMaterialRoughness: false, Roughness: 0.25 })));
  M3.applyToBehavior(c.behavior, c.object, c.game);
  check('toggle off keeps the behavior roughness',
    Math.abs(c.mesh.material.__brdfUniforms.uBrdfRoughness.value - 0.25) < 1e-9,
    String(c.mesh.material.__brdfUniforms.uBrdfRoughness.value));

  // Unlit: BRDF has no lighting stage to patch. It must report that, not claim success.
  const d = setup();
  B.apply(d.object, B.readParams(brdfBehavior()));
  M3.applyToBehavior(d.behavior, d.object, d.game);
  const unlitShader = { uniforms: {}, fragmentShader: 'void main(){ gl_FragColor = vec4(1.0); }', vertexShader: '' };
  let unlitThrew = null;
  try { d.mesh.material.onBeforeCompile(unlitShader); } catch (e) { unlitThrew = e; }
  check('an unlit shader does not crash the chain', unlitThrew === null, unlitThrew && unlitThrew.message);
  check('  and brdf is NOT reported as injected', chain.hasInjector(d.mesh.material, 'brdf') === false,
    'it claimed to be active on a material with no lighting stage');

  // A lit shader: brdf must be reported as injected, and the diffuse call must be present.
  const e = setup();
  B.apply(e.object, B.readParams(brdfBehavior()));
  M3.applyToBehavior(e.behavior, e.object, e.game);
  const litShader = {
    uniforms: {},
    fragmentShader: '#include <common>\n#include <lights_physical_pars_fragment>\nvoid main(){}',
    vertexShader: '',
  };
  e.mesh.material.onBeforeCompile(litShader);
  check('a lit shader reports brdf injected', chain.hasInjector(e.mesh.material, 'brdf') === true);
  check('  and the custom diffuse call is in the source', litShader.fragmentShader.includes('brdfCustom('));
  check('  and the helper library was added', litShader.fragmentShader.includes('brdf_orenNayar'));
  check('  and runtime reports the patch active only after compilation', B.isPatchActive(e.object) === true);
}

console.log('\n13. BRDF lifecycle and exact material-slot targeting');
{
  const B = globalThis.gdjs.__brdfMaterial3D;
  const params = B.readParams(makeBehavior({
    BRDFModel: 'oren-nayar', Roughness: 0.5, FollowMaterialRoughness: false,
    DiffuseFresnel: 1, DiffuseFresnelFalloff: 0.75, DiffuseFresnelTangentFalloff: 0.75,
    RetroReflection: 1, RetroReflectionFalloff: 0.75, RetroReflectionTangentFalloff: 0.75,
    SmoothTerminator: 0, SmoothTerminatorLength: 0.5,
  }));

  const mesh = makeMesh('Multi', [new MeshStandardMaterial(), new MeshStandardMaterial()]);
  const object = {
    get3DRendererObject: () => mesh,
    hasBehavior: (name) => name === 'MaterialCore3D' || name === 'MaterialMaster'
  };
  const behavior = makeBehavior({ ...DEFAULTS, TargetMode: 'Material index', MaterialIndex: 1 });
  const game = { getImageManager: () => ({ getThreeTexture: () => null }) };

  B.apply(object, params);
  M3.applyToBehavior(behavior, object, game);

  check('BRDF patches only the exact Core target slot',
    mesh.material[0].__brdfPatched !== true && mesh.material[1].__brdfPatched === true);
  check('Material3D retains only the selected slot after BRDF reattachment',
    M3.getBehaviorState(behavior).targetMaterials.length === 1 &&
    M3.getBehaviorState(behavior).targetMaterials[0] === mesh.material[1]);

  const untouchedRoughness = mesh.material[0].roughness;
  M3.setOverride(behavior, 'Roughness', 0.91);
  M3.refreshSettings(behavior);
  check('a later setter does not modify the neighboring material slot',
    mesh.material[0].roughness === untouchedRoughness && mesh.material[1].roughness === 0.91,
    `${mesh.material[0].roughness},${mesh.material[1].roughness}`);

  const priorLivePatch = mesh.material[1];
  B.apply(object, params);
  check('BRDF parameter reapply does not replace the Core-owned material', mesh.material[1] === priorLivePatch);
  M3.reapply(behavior, object, game);
  check('Core reapply disposes its previous material exactly once', priorLivePatch.disposed === true);
}

console.log('\n14. Shared material controller');
{
  const C = globalThis.gdjs.__materialController3D;
  check('controller runtime registers', !!C);

  const mesh = makeMesh('Controlled', [new MeshStandardMaterial(), new MeshStandardMaterial()]);
  const root = mesh;
  const calls = [];
  C.registerContributor(root, 'late', {
    id: 'late', order: 500,
    attach: (mat, context) => calls.push(`late:${context.slot}:${context.generation}`),
  });
  C.registerContributor(root, 'early', {
    id: 'early', order: 100,
    attach: (mat, context) => calls.push(`early:${context.slot}:${context.generation}`),
    requiresPhysical: () => true,
  });

  const generation1 = C.commitTargets(root, [{ mesh, slot: 1, material: mesh.material[1] }]);
  check('first target commit creates generation 1', generation1 === 1, String(generation1));
  check('contributors attach in declared order', calls.join(',') === 'early:1:1,late:1:1', calls.join(','));
  check('controller preserves the exact selected slot',
    C.getTargets(root).length === 1 && C.getTargets(root)[0].slot === 1);
  check('contributors negotiate Physical material requirement', C.requiredMaterialClass(root) === 'Physical');
  check('active contributor ids are ordered', C.activeContributorIds(root).join(',') === 'early,late');

  const replacement = new MeshStandardMaterial();
  mesh.material[1] = replacement;
  check('target lookup resolves the current live material, not a stale reference',
    C.getTargets(root)[0].material === replacement);

  C.requestUniformRefresh(root, 'early');
  C.requestShaderRebuild(root, 'pattern type');
  C.requestMaterialRebuild(root, 'class change');
  const requests = C.consumeRequests(root);
  check('controller separates uniform, shader, and material requests',
    requests.uniforms[0] === 'early' && requests.shader[0] === 'pattern type' &&
    requests.material[0] === 'class change');
  const emptyRequests = C.consumeRequests(root);
  check('consuming requests clears them',
    emptyRequests.uniforms.length === 0 && emptyRequests.shader.length === 0 && emptyRequests.material.length === 0);

  let detached = 0;
  C.registerContributor(root, 'removable', {
    id: 'removable', order: 700,
    detach: () => { detached++; },
  });
  C.unregisterContributor(root, 'removable');
  check('late registration attaches and unregister detaches the contributor', detached === 1, String(detached));
  const lifecycleOwner = {};
  const lifecycleTexture = new StubTexture();
  const lifecycleResource = { disposed: false, dispose() { this.disposed = true; } };
  C.acquireTextureClone(root, lifecycleOwner, lifecycleTexture);
  C.ownResource(root, lifecycleOwner, lifecycleResource);
  const ownedClone = C.getState(root, false).textureOwners.get(lifecycleOwner).get(lifecycleTexture);
  check('controller clear releases the root state', C.clear(root) === true && C.getState(root, false) === null);
  check('controller clear disposes resources regardless of behavior destruction order',
    ownedClone.disposed === true && lifecycleResource.disposed === true);
}

console.log('\n15. Physical Material contributor');
{
  const P = globalThis.gdjs.__physicalMaterial3D;
  check('Physical Material runtime registers', !!P);
  const a = setup();
  const physicalBehavior = makeBehavior({
    Transmission: 0.8, IOR: 1.45, Thickness: 0.25,
    Clearcoat: 0.4, ClearcoatRoughness: 0.2,
    Sheen: 0.3, SheenColor: '128;64;255', SheenRoughness: 0.6,
    Iridescence: 0.5, IridescenceIOR: 1.7,
    IridescenceThicknessMin: 200, IridescenceThicknessMax: 600,
    Anisotropy: 0.7, AnisotropyRotation: 90,
  });

  // Contributor-first lifecycle order: it registers before Core has produced target materials.
  P.sync(physicalBehavior, a.object);
  check('Physical contributor waits safely when Core has no targets',
    P.stateOf(physicalBehavior).state === 'WaitingForCore');
  M3.applyToBehavior(a.behavior, a.object, a.game);
  check('Core Auto mode negotiates Physical class from the contributor',
    a.mesh.material.isMeshPhysicalMaterial === true, a.mesh.material.type);
  check('Physical contributor applies fields after the Core commit',
    a.mesh.material.transmission === 0.8 && a.mesh.material.clearcoat === 0.4 &&
    a.mesh.material.iridescence === 0.5 && a.mesh.material.anisotropy === 0.7);
  check('Physical contributor converts anisotropy rotation to radians',
    Math.abs(a.mesh.material.anisotropyRotation - Math.PI / 2) < 1e-9,
    String(a.mesh.material.anisotropyRotation));
  check('controller reports the physical contributor',
    globalThis.gdjs.__materialController3D.activeContributorIds(a.mesh).includes('physical'));
}

console.log('\n16. Wet Material contributor');
{
  const W = globalThis.gdjs.__wetMaterial3D;
  check('Wet Material runtime registers', !!W);
  const a = setup();
  M3.applyToBehavior(a.behavior, a.object, a.game);
  const wetBehavior = makeBehavior({ Wetness: 0.5, Porosity: 1, WetRoughness: 0.02, DarkeningStrength: 0.4 });
  const dryColor = a.mesh.material.color.r;
  const dryRoughness = a.mesh.material.roughness;
  W.sync(wetBehavior, a.object);
  check('Wet contributor reaches Ready after Core has targets', W.stateOf(wetBehavior).state === 'Ready');
  check('Wet contributor darkens from the dry baseline',
    Math.abs(a.mesh.material.color.r - dryColor * 0.8) < 1e-6, String(a.mesh.material.color.r));
  check('Wet contributor blends roughness toward its configurable target',
    Math.abs(a.mesh.material.roughness - (dryRoughness + (0.02 - dryRoughness) * 0.5)) < 1e-9,
    String(a.mesh.material.roughness));
  for (let i = 0; i < 10; i++) W.sync(wetBehavior, a.object);
  check('repeated contributor sync does not compound darkening',
    Math.abs(a.mesh.material.color.r - dryColor * 0.8) < 1e-6, String(a.mesh.material.color.r));
  W.dispose(wetBehavior);
  check('removing Wet contributor restores the composed dry color',
    Math.abs(a.mesh.material.color.r - dryColor) < 1e-6, String(a.mesh.material.color.r));
  check('removing Wet contributor restores dry roughness',
    Math.abs(a.mesh.material.roughness - dryRoughness) < 1e-9, String(a.mesh.material.roughness));
  check('controller removes only the Wet contributor',
    !globalThis.gdjs.__materialController3D.activeContributorIds(a.mesh).includes('wetness'));
}

console.log('\n17. Animated Material contributor');
{
  const A = globalThis.gdjs.__animatedMaterial3D;
  check('Animated Material runtime registers', !!A);
  const source = new StubTexture();
  const base = new MeshStandardMaterial(); base.map = source;
  const a = setup({}, base);
  M3.applyToBehavior(a.behavior, a.object, a.game);
  const behavior = makeBehavior({
    TilingX: 2, TilingY: 3, OffsetX: .1, OffsetY: .2, RotationAngle: 0,
    RotationCenterX: .5, RotationCenterY: .5, EnableScroll: true,
    ScrollSpeedX: .5, ScrollSpeedY: .25, ScrollRotationSpeed: 90,
    EnableFlipbook: true, FlipbookColumns: 2, FlipbookRows: 2,
    FlipbookFPS: 10, FlipbookLoop: true, FlipbookTotalFrames: 4,
  });
  A.sync(behavior, a.object);
  const animatedTexture = a.mesh.material.map;
  check('Animated contributor clones mutable texture state', animatedTexture !== source);
  check('Animated contributor applies flipbook-scaled tiling',
    animatedTexture.repeat.x === 1 && animatedTexture.repeat.y === 1.5,
    `${animatedTexture.repeat.x},${animatedTexture.repeat.y}`);
  A.tick(behavior, a.object, 0.1);
  check('Animated contributor advances scrolling without a material rebuild',
    Math.abs(animatedTexture.offset.x - 0.65) < 1e-9 && Math.abs(animatedTexture.rotation - Math.PI/20) < 1e-9,
    `${animatedTexture.offset.x},${animatedTexture.rotation}`);
  check('Animated contributor advances the flipbook deterministically', A.stateOf(behavior).frame === 1);
  A.dispose(behavior);
  check('removing Animated contributor restores the original map', a.mesh.material.map === source);
  check('controller disposes the contributor-owned texture clone', animatedTexture.disposed === true);
}

console.log('\n18. Tiled Custom Pattern Material procedural shader');
{
  const P = globalThis.gdjs.__patternMaterial3D;
  check('Pattern Material runtime registers', !!P);
  const a = setup();
  M3.applyToBehavior(a.behavior, a.object, a.game);
  const behavior = makeBehavior({Enabled:true,PatternType:'Brick',ScaleX:8,ScaleY:4,Seed:42,GapWidth:.06,EdgeSoftness:.02,PrimaryColor:'200;100;50',SecondaryColor:'120;60;30',BorderColor:'30;30;30',TextureOverlayColor:'128;255;64',Saturation:.4,ColorVariation:.2,NoiseScale:2,NoiseStrength:.15,SurfaceRoughness:.65,BorderRoughness:.9,Metalness:0,Strength:1});
  P.sync(behavior,a.object);
  check('Pattern contributor attaches to the Core material', a.mesh.material.__m3dPattern?.enabled === true);
  check('Pattern injector is active before compilation',
    gdjs.__m3dShaderChain.activeFor(a.mesh.material).some(i=>i.id==='pattern-material'));
  const shader={uniforms:{},vertexShader:'#include <common>\n#include <uv_vertex>\nvoid main(){}',fragmentShader:'#include <common>\nvoid main(){vec4 diffuseColor=vec4(1.);float roughnessFactor=.5;float metalnessFactor=0.;#include <map_fragment>\n#include <roughnessmap_fragment>\n#include <metalnessmap_fragment>}'};
  a.mesh.material.onBeforeCompile(shader);
  check('Pattern shader injects deterministic structure and noise functions',
    shader.fragmentShader.includes('m3dPattern(')&&shader.fragmentShader.includes('m3dNoise('));
  check('Pattern shader drives color, roughness and metalness',
    shader.fragmentShader.includes('diffuseColor.rgb*=')&&shader.fragmentShader.includes('roughnessFactor=mix')&&shader.fragmentShader.includes('metalnessFactor=mix'));
  check('Pattern shader applies RGB overlay tint and saturation',
    shader.fragmentShader.includes('uM3DPatternOverlayColor')&&shader.fragmentShader.includes('uM3DPatternSaturation'));
  const uniforms=a.mesh.material.__m3dPattern.uniforms;
  check('Pattern recipe values are uniforms', uniforms.uM3DPatternSeed.value===42&&uniforms.uM3DPatternScale.value.x===8&&uniforms.uM3DPatternSaturation.value===.4);
  check('RGB overlay is stored as a shader color uniform',
    !!uniforms.uM3DPatternOverlayColor.value&&uniforms.uM3DPatternOverlayColor.value.g>uniforms.uM3DPatternOverlayColor.value.r);
  behavior._setSeed(99);P.sync(behavior,a.object);
  check('changing recipe values updates stable uniforms without replacing material',
    a.mesh.material.__m3dPattern.uniforms===uniforms&&uniforms.uM3DPatternSeed.value===99,
    `${a.mesh.material.__m3dPattern.uniforms===uniforms},${uniforms.uM3DPatternSeed.value}`);
  P.dispose(behavior);
  check('removing Pattern contributor deactivates its shader feature', !a.mesh.material.__m3dPattern);

  // Standalone pattern test on an object with manual texture, without Core
  const manualMesh = { uuid: 'manual-mesh-1', isMesh: true, material: new MeshStandardMaterial() };
  manualMesh.material.map = new StubTexture(); // simulate manual texture added by user
  const standaloneObject = {
    get3DRendererObject: () => {
      return {
        isMesh: false,
        traverse: (cb) => { cb(manualMesh); }
      };
    }
  };
  const standaloneBehavior = makeBehavior({
    Enabled: true, PatternType: 'Hexagons', ScaleX: 6, ScaleY: 6, Seed: 77,
    GapWidth: 0.05, EdgeSoftness: 0.02, PrimaryColor: '220;180;100',
    SecondaryColor: '180;140;60', BorderColor: '30;20;10',
    TextureOverlayColor: '255;255;255', Saturation: 1, ColorVariation: 0.1,
    NoiseScale: 3, NoiseStrength: 0.2, SurfaceRoughness: 0.5,
    BorderRoughness: 0.8, Metalness: 0.1, Strength: 1
  });

  P.sync(standaloneBehavior, standaloneObject);
  check('Pattern functions standalone on object with manual texture without Core',
    P.stateOf(standaloneBehavior).state === 'Ready');
  check('Pattern attaches to manual mesh material in standalone mode',
    manualMesh.material.__m3dPattern?.enabled === true);
  check('ShaderChain is installed on manual mesh material in standalone mode',
    gdjs.__m3dShaderChain.isInstalled(manualMesh.material) === true);
  check('OverwriteTexture defaults to true when omitted',
    P.read(standaloneBehavior).overwriteTexture === true);
  check('uM3DPatternOverwriteTexture uniform is 1 when enabled',
    manualMesh.material.__m3dPattern.uniforms.uM3DPatternOverwriteTexture.value === 1);
  check('AutoTiling defaults to true when omitted',
    P.read(standaloneBehavior).autoTiling === true);
  check('uM3DPatternAutoTiling uniform is 1 when enabled',
    manualMesh.material.__m3dPattern.uniforms.uM3DPatternAutoTiling.value === 1);

  const standaloneShader = {
    uniforms: {},
    vertexShader: '#include <common>\n#include <uv_vertex>\nvoid main(){}',
    fragmentShader: '#include <common>\nvoid main(){\nvec4 diffuseColor=vec4(1.);\n#include <map_fragment>\n#include <roughnessmap_fragment>\n#include <metalnessmap_fragment>\n}'
  };
  manualMesh.material.onBeforeCompile(standaloneShader);
  check('Standalone pattern shader injects successfully',
    standaloneShader.fragmentShader.includes('m3dPattern(') &&
    gdjs.__m3dShaderChain.injectedIds(manualMesh.material).includes('pattern-material'));
  check('Standalone pattern does not duplicate uv attribute in vertex shader',
    !standaloneShader.vertexShader.includes('attribute vec2 uv'));
  check('Standalone pattern injects overwrite texture branch',
    standaloneShader.fragmentShader.includes('uM3DPatternOverwriteTexture>0.5') &&
    standaloneShader.fragmentShader.includes('diffuseColor.rgb=mix(diffuseColor.rgb,m3dPatternResult.color'));
  check('Standalone pattern injects auto tiling aspect calculation',
    standaloneShader.fragmentShader.includes('uM3DPatternAutoTiling>0.5') &&
    standaloneShader.vertexShader.includes('vM3DPatternNormal=normal'));

  standaloneBehavior._setOverwriteTexture = (val) => { standaloneBehavior._overwriteTexture = val; };
  standaloneBehavior._getOverwriteTexture = () => standaloneBehavior._overwriteTexture;
  standaloneBehavior._setOverwriteTexture(false);
  standaloneBehavior._setAutoTiling = (val) => { standaloneBehavior._autoTiling = val; };
  standaloneBehavior._getAutoTiling = () => standaloneBehavior._autoTiling;
  standaloneBehavior._setAutoTiling(false);
  P.sync(standaloneBehavior, standaloneObject);
  check('Setting overwrite texture to false updates uniform to 0 in-place',
    manualMesh.material.__m3dPattern.uniforms.uM3DPatternOverwriteTexture.value === 0);
  check('Setting auto tiling to false updates uniform to 0 in-place',
    manualMesh.material.__m3dPattern.uniforms.uM3DPatternAutoTiling.value === 0);

  // Visual Glitch prevention & RotationAngle tests
  check('Pattern shader uses Dave Hoskins sine-free hash to eliminate circular moiré tree-rings',
    standaloneShader.fragmentShader.includes('0.1031') && standaloneShader.fragmentShader.includes('33.33'));
  check('Pattern shader uses Analytic Anti-Aliasing (fwidth) to eliminate distance shimmering',
    standaloneShader.fragmentShader.includes('fwidth(d)') && standaloneShader.fragmentShader.includes('1.0-smoothstep(0.0,aa,d)'));
  check('Pattern shader injects rotation matrix transform',
    standaloneShader.fragmentShader.includes('uM3DPatternRotation') && standaloneShader.fragmentShader.includes('mat2(cR,sR,-sR,cR)'));

  // Test calcScale on thin walls and curbs to verify NO frequency explosion
  const thinWallObj = { getWidth: () => 2000, getHeight: () => 100, getDepth: () => 20 };
  const wallScale = P.calcScale(null, thinWallObj);
  check('calcScale normalizes thin wall to reference 100 without explosion',
    Math.abs(wallScale[0] - 20) < 1e-5 && Math.abs(wallScale[1] - 1) < 1e-5 && Math.abs(wallScale[2] - 0.2) < 1e-5,
    `${wallScale[0]},${wallScale[1]},${wallScale[2]}`);

  const defaultCubeObj = { getWidth: () => 100, getHeight: () => 100, getDepth: () => 100 };
  const cubeScale = P.calcScale(null, defaultCubeObj);
  check('calcScale preserves 1:1:1 on default 100x100x100 cube',
    cubeScale[0] === 1 && cubeScale[1] === 1 && cubeScale[2] === 1);

  const meterModelObj = { getWidth: () => 2.0, getHeight: () => 1.0, getDepth: () => 0.5 };
  const meterScale = P.calcScale(null, meterModelObj);
  check('calcScale normalizes small meter-scale model relative to max dimension',
    meterScale[0] === 1.0 && meterScale[1] === 0.5 && meterScale[2] === 0.25);

  // Test RotationAngle uniform updates
  standaloneBehavior._setRotationAngle = (val) => { standaloneBehavior._rotationAngle = val; };
  standaloneBehavior._getRotationAngle = () => standaloneBehavior._rotationAngle;
  standaloneBehavior._setRotationAngle(90);
  P.sync(standaloneBehavior, standaloneObject);
  check('Setting RotationAngle to 90 updates uM3DPatternRotation uniform to PI/2',
    Math.abs(manualMesh.material.__m3dPattern.uniforms.uM3DPatternRotation.value - Math.PI / 2) < 1e-5);
  standaloneBehavior._setRotationAngle(45);
  P.sync(standaloneBehavior, standaloneObject);
  check('Setting RotationAngle to 45 updates uM3DPatternRotation uniform to PI/4',
    Math.abs(manualMesh.material.__m3dPattern.uniforms.uM3DPatternRotation.value - Math.PI / 4) < 1e-5);

  P.dispose(standaloneBehavior);
  check('Standalone disposal cleans up pattern state', !manualMesh.material.__m3dPattern);
}

console.log('\n19. External deformation vertex color coordination and pattern math');
{
  const PM = globalThis.gdjs.__patternMath3D;

  check('PatternMath3D runtime registers', !!PM);
  // Vertex colors coordination with external behaviors via MaterialController3D
  const testMesh = makeMesh('CubeMesh', new MeshStandardMaterial());
  const cubeObj = { get3DRendererObject: () => testMesh };

  check('Initially requiresVertexColors is false', gdjs.__materialController3D.requiresVertexColors(testMesh) === false);
  gdjs.__materialController3D.requestVertexColors(testMesh, 'ExternalDeformation', true);
  check('requiresVertexColors is true after request', gdjs.__materialController3D.requiresVertexColors(testMesh) === true);

  const coreMat = new MeshStandardMaterial();
  const coreSetup = setup({}, coreMat);
  coreSetup.mesh = testMesh;
  M3.applyToBehavior(coreSetup.behavior, cubeObj, coreSetup.game);
  check('Material 3D Core enables vertexColors on materials when requested', testMesh.material.vertexColors === true);

  gdjs.__materialController3D.requestVertexColors(testMesh, 'ExternalDeformation', false);
  check('requiresVertexColors returns to false when cleared', gdjs.__materialController3D.requiresVertexColors(testMesh) === false);

  // Enhanced pattern relief math (bevel, height variance, surface noise)
  const bevelEvalFlat = PM.evalPattern(0.1, 0.5, { type: 'Brick', scaleX: 1, scaleY: 1, bevel: 0, gap: 0.05, softness: 0.02 });
  const bevelEvalCurved = PM.evalPattern(0.1, 0.5, { type: 'Brick', scaleX: 1, scaleY: 1, bevel: 1.0, gap: 0.05, softness: 0.02 });
  check('PatternBevel produces curved convex relief profile',
    typeof bevelEvalCurved.relief === 'number' && bevelEvalCurved.relief < bevelEvalFlat.relief);

  const cell1 = PM.evalPattern(0.2, 0.2, { type: 'Brick', scaleX: 4, scaleY: 4, seed: 10 });
  const cell2 = PM.evalPattern(0.8, 0.8, { type: 'Brick', scaleX: 4, scaleY: 4, seed: 10 });
  check('Pattern produces cellHash for individual brick height variance',
    typeof cell1.cellHash === 'number' && typeof cell2.cellHash === 'number' && cell1.cellHash !== cell2.cellHash);
}

/* ================================================================= 20. Anisotropic Texture Filtering */
{
  console.log('\n20. Anisotropic Texture Filtering');

  const MC = gdjs.__materialController3D;
  const PHY = gdjs.__physicalMaterial3D;
  const ANIM = gdjs.__animatedMaterial3D;
  const WET = gdjs.__wetMaterial3D;
  const PAT = gdjs.__patternMaterial3D;
  const BRDF = gdjs.__brdfMaterial3D;
  check('MaterialController3D registers resolveAnisotropy and apply helpers',
    typeof MC.resolveAnisotropy === 'function' &&
    typeof MC.applyAnisotropyToMaterial === 'function' &&
    typeof MC.applyAnisotropyToObject === 'function' &&
    typeof MC.getObjectAnisotropy === 'function');

  // 1. Resolution
  check('resolveAnisotropy("16x") resolves to 16', MC.resolveAnisotropy('16x') === 16);
  check('resolveAnisotropy("8x") resolves to 8', MC.resolveAnisotropy('8x') === 8);
  check('resolveAnisotropy("4x") resolves to 4', MC.resolveAnisotropy('4x') === 4);
  check('resolveAnisotropy("2x") resolves to 2', MC.resolveAnisotropy('2x') === 2);
  check('resolveAnisotropy("1 (Off)") resolves to 1', MC.resolveAnisotropy('1 (Off)') === 1);
  check('resolveAnisotropy("Keep Original") resolves to null', MC.resolveAnisotropy('Keep Original') === null);
  check('resolveAnisotropy(16) numeric resolves to 16', MC.resolveAnisotropy(16) === 16);
  check('resolveAnisotropy("Max") resolves to valid positive number (fallback 16 without renderer capabilities)',
    typeof MC.resolveAnisotropy('Max') === 'number' && MC.resolveAnisotropy('Max') >= 1);

  // 2. applyAnisotropyToMaterial on multiple texture slots
  const multiTexMat = new MeshStandardMaterial();
  const mapTex = new StubTexture();
  const normTex = new StubTexture();
  const roughTex = new StubTexture();
  multiTexMat.map = mapTex;
  multiTexMat.normalMap = normTex;
  multiTexMat.roughnessMap = roughTex;

  MC.applyAnisotropyToMaterial(multiTexMat, 16);
  check('applyAnisotropyToMaterial updates map.anisotropy', mapTex.anisotropy === 16);
  check('applyAnisotropyToMaterial flags map.needsUpdate', mapTex.needsUpdate === true);
  check('applyAnisotropyToMaterial updates normalMap.anisotropy', normTex.anisotropy === 16);
  check('applyAnisotropyToMaterial updates roughnessMap.anisotropy', roughTex.anisotropy === 16);

  // 3. MaterialCore3D integration
  const baseMatWithTex = new MeshStandardMaterial();
  const baseTex = new StubTexture();
  baseMatWithTex.map = baseTex;

  const coreSetup = setup({ AnisotropicFiltering: '16x' }, baseMatWithTex);
  M3.applyToBehavior(coreSetup.behavior, coreSetup.object, coreSetup.game);

  const coreState = M3.getBehaviorState(coreSetup.behavior);
  const liveCoreMat = coreState.targetMaterials[0];
  check('Core material inherits texture with anisotropy 16', liveCoreMat.map && liveCoreMat.map.anisotropy === 16);
  check('M3.getAnisotropicFiltering reports 16x', M3.getAnisotropicFiltering(coreSetup.behavior) === '16x');
  check('M3.getTextureAnisotropy reports 16', M3.getTextureAnisotropy(coreSetup.behavior) === 16);

  // Runtime update via override
  M3.setOverride(coreSetup.behavior, 'AnisotropicFiltering', '4x');
  M3.refreshSettings(coreSetup.behavior);
  check('Changing AnisotropicFiltering to 4x updates texture anisotropy in-place', liveCoreMat.map.anisotropy === 4);
  check('Texture needsUpdate flagged on anisotropy change', liveCoreMat.map.needsUpdate === true);
  check('getObjectAnisotropy reports 4 on root', MC.getObjectAnisotropy(coreSetup.mesh) === 4);

  // 4. Centralized Anisotropic Filtering Authority
  // In the modular suite, MaterialCore3D is the sole authority for texture anisotropy.
  // Sub-behaviors do not fight or overwrite texture anisotropy.
  const subTex = new StubTexture();
  const subMat = new MeshStandardMaterial();
  subMat.map = subTex;
  const subMesh = makeMesh('SubMesh', subMat);
  const subObj = {
    get3DRendererObject: () => subMesh,
    hasBehavior: (name) => name === 'MaterialCore3D'
  };

  // Attach Core first with 16x
  const coreBh2 = makeBehavior({ AnisotropicFiltering: '16x' });
  M3.applyToBehavior(coreBh2, subObj, { getImageManager: () => ({ getPIXITexture: () => null }) });
  check('Core establishes initial 16x anisotropy', subTex.anisotropy === 16);

  // Sub-extensions sync without overwriting or resetting texture anisotropy
  const physBehavior = makeBehavior({
    Transmission: 0.5, IOR: 1.5, Thickness: 0.1, Clearcoat: 0.8, ClearcoatRoughness: 0.1,
    Sheen: 0, SheenColor: '255;255;255', SheenRoughness: 1, Iridescence: 0, IridescenceIOR: 1.3,
    IridescenceThicknessMin: 100, IridescenceThicknessMax: 400, Anisotropy: 0.5, AnisotropyRotation: 0
  });
  PHY.sync(physBehavior, subObj);
  M3.reapply(coreBh2, subObj, { getImageManager: () => ({ getPIXITexture: () => null }) });
  check('PhysicalMaterial3D syncs on Core without disturbing texture anisotropy', subMesh.material.map && subMesh.material.map.anisotropy === 16);
  check('Physical surface reflection anisotropy is applied separately', subMesh.material.anisotropy === 0.5);

  const wetBh2 = makeBehavior({ Wetness: 0.5, Porosity: 0.5, WetRoughness: 0.02, DarkeningStrength: 0.35 });
  WET.sync(wetBh2, subObj);
  check('WetMaterial3D syncs on Core without disturbing texture anisotropy', subTex.anisotropy === 16);

  const animBehavior2 = makeBehavior({
    TilingX: 1, TilingY: 1, OffsetX: 0, OffsetY: 0, RotationAngle: 0,
    RotationCenterX: 0.5, RotationCenterY: 0.5, ScrollSpeedX: 0, ScrollSpeedY: 0,
    ScrollRotationSpeed: 0, FlipbookColumns: 1, FlipbookRows: 1, FlipbookFPS: 12,
    FlipbookTotalFrames: 0, EnableScroll: false, EnableFlipbook: false, FlipbookLoop: true
  });
  ANIM.sync(animBehavior2, subObj);
  check('AnimatedMaterial3D syncs on Core without disturbing texture anisotropy', subTex.anisotropy === 16);

  const patBh2 = makeBehavior({
    Enabled: true, PatternType: 'Brick', ScaleX: 8, ScaleY: 8, AutoTiling: true,
    Seed: 1, GapWidth: 0.06, EdgeSoftness: 0.02, PrimaryColor: '180;180;180',
    SecondaryColor: '130;130;130', BorderColor: '45;45;45', TextureOverlayColor: '255;255;255',
    Saturation: 1, OverwriteTexture: true, ColorVariation: 0.15, NoiseScale: 2,
    NoiseStrength: 0.15, SurfaceRoughness: 0.6, BorderRoughness: 0.9, Metalness: 0, Strength: 1
  });
  PAT.sync(patBh2, subObj);
  check('PatternMaterial3D syncs on Core without disturbing texture anisotropy', subTex.anisotropy === 16);

  PHY.dispose(physBehavior);
  WET.dispose(wetBh2);
  ANIM.dispose(animBehavior2);
  PAT.dispose(patBh2);

  // 9. Keep Original leaves anisotropy unchanged
  const keepMat = new MeshStandardMaterial();
  const keepTex = new StubTexture();
  keepTex.anisotropy = 4;
  keepTex.needsUpdate = false;
  MC.applyAnisotropyToMaterial(keepMat, null);
  check('"Keep Original" (null) leaves existing anisotropy untouched', keepTex.anisotropy === 4);
  check('"Keep Original" does not trigger needsUpdate', keepTex.needsUpdate === false);
}

console.log('\n21. Baked PBR roughness & metalness preservation');
{
  // 1. By default (UseRoughness: false, UseMetalness: false), mesh with baked roughness 0.22 and metalness 0.88 is preserved
  const bakedMat = new MeshStandardMaterial();
  bakedMat.roughness = 0.22;
  bakedMat.metalness = 0.88;
  const a = setup({}, bakedMat);
  M3.applyToBehavior(a.behavior, a.object, a.game);
  check('Baked roughness is preserved when UseRoughness is false', Math.abs(a.mesh.material.roughness - 0.22) < 1e-4, String(a.mesh.material.roughness));
  check('Baked metalness is preserved when UseMetalness is false', Math.abs(a.mesh.material.metalness - 0.88) < 1e-4, String(a.mesh.material.metalness));

  // 2. Override roughness when UseRoughness is true
  const b = setup({ UseRoughness: true, Roughness: 0.77 }, bakedMat.clone());
  M3.applyToBehavior(b.behavior, b.object, b.game);
  check('Roughness is overridden when UseRoughness is true', Math.abs(b.mesh.material.roughness - 0.77) < 1e-4, String(b.mesh.material.roughness));

  // 3. Override metalness when UseMetalness is true
  const c = setup({ UseMetalness: true, Metalness: 0.95 }, bakedMat.clone());
  M3.applyToBehavior(c.behavior, c.object, c.game);
  check('Metalness is overridden when UseMetalness is true', Math.abs(c.mesh.material.metalness - 0.95) < 1e-4, String(c.mesh.material.metalness));

  // 4. A map that arrived with the model keeps the wrap mode the model authored. Core used to
  //    force Repeat here, which bleeds a ClampToEdge atlas for every other object drawing that
  //    same shared texture, and outlives RestoreMaterials because Core never owned it. Textures
  //    Core loads itself are set to Repeat in loadTexture; the clone AnimatedMaterial3D drives
  //    is set to Repeat where it is created, so tiling and scrolling still wrap.
  const mappedMat = new MeshStandardMaterial();
  const bakedTex = new StubTexture();
  bakedTex.wrapS = THREE.ClampToEdgeWrapping;
  bakedTex.wrapT = THREE.ClampToEdgeWrapping;
  mappedMat.map = bakedTex;
  const d = setup({}, mappedMat);
  M3.applyToBehavior(d.behavior, d.object, d.game);
  check("A model's own texture keeps the wrap mode it was authored with",
    bakedTex.wrapS === THREE.ClampToEdgeWrapping && bakedTex.wrapT === THREE.ClampToEdgeWrapping,
    String(bakedTex.wrapS));
  check('  and is still the map bound to the material', d.mesh.material.map === bakedTex);
}

console.log('\n22. Standalone Contributor behaviors (without Core)');
{
  const PHYS = globalThis.gdjs.__physicalMaterial3D;
  const WET = globalThis.gdjs.__wetMaterial3D;
  const ANIM = globalThis.gdjs.__animatedMaterial3D;

  // 1. Standalone PhysicalMaterial3D promotes Standard to Physical and sets physical properties
  const stdMat = new MeshStandardMaterial();
  const stdMesh = makeMesh('StdMesh', stdMat);
  const stdObj = { get3DRendererObject: () => stdMesh }; // No hasBehavior
  const physBh = makeBehavior({
    Transmission: 0.85, IOR: 1.52, Thickness: 0.25, Clearcoat: 0.9, ClearcoatRoughness: 0.1,
    Sheen: 0.5, SheenColor: '255;200;200', SheenRoughness: 0.3, Iridescence: 0.7,
    IridescenceIOR: 1.4, IridescenceThicknessMin: 120, IridescenceThicknessMax: 380,
    Anisotropy: 0.6, AnisotropyRotation: 45, AnisotropicFiltering: '16x',
    TargetMode: 'All materials', MaterialIndex: 0, MaterialName: '', MeshName: ''
  });
  PHYS.sync(physBh, stdObj);
  check('Standalone PhysicalMaterial3D promotes Standard material to Physical', stdMesh.material.isMeshPhysicalMaterial === true);
  check('Standalone PhysicalMaterial3D sets transmission', Math.abs(stdMesh.material.transmission - 0.85) < 1e-4);
  check('Standalone PhysicalMaterial3D sets clearcoat', Math.abs(stdMesh.material.clearcoat - 0.9) < 1e-4);
  check('Standalone PhysicalMaterial3D reaches Ready state', PHYS.stateOf(physBh).state === 'Ready');
  PHYS.dispose(physBh);

  // 2. Standalone WetMaterial3D applies darkening and wet roughness
  const dryMat = new MeshStandardMaterial();
  dryMat.roughness = 0.8;
  const dryMesh = makeMesh('DryMesh', dryMat);
  const dryObj = { get3DRendererObject: () => dryMesh };
  const wetBh = makeBehavior({
    Wetness: 0.75, Porosity: 0.6, WetRoughness: 0.05, DarkeningStrength: 0.4,
    AnisotropicFiltering: '16x', TargetMode: 'All materials', MaterialIndex: 0, MaterialName: '', MeshName: ''
  });
  WET.sync(wetBh, dryObj);
  check('Standalone WetMaterial3D reaches Ready', WET.stateOf(wetBh).state === 'Ready');
  check('Standalone WetMaterial3D reduces roughness', dryMesh.material.roughness < 0.8);
  check('Standalone WetMaterial3D reports isWet', WET.read(wetBh).wetness > 0);
  WET.dispose(wetBh);
  check('Disposing standalone WetMaterial3D restores original roughness', Math.abs(dryMesh.material.roughness - 0.8) < 1e-4);

  // 3. Standalone AnimatedMaterial3D clones map and scrolls UV
  const animMat = new MeshStandardMaterial();
  const origTex = new StubTexture();
  animMat.map = origTex;
  const animMesh = makeMesh('AnimMesh', animMat);
  const animObj = { get3DRendererObject: () => animMesh };
  const animBh = makeBehavior({
    TilingX: 2, TilingY: 3, OffsetX: 0.1, OffsetY: 0.2, RotationAngle: 0, RotationCenterX: 0.5, RotationCenterY: 0.5,
    EnableScroll: true, ScrollSpeedX: 1, ScrollSpeedY: 2, ScrollRotationSpeed: 0,
    EnableFlipbook: false, FlipbookColumns: 1, FlipbookRows: 1, FlipbookFPS: 12, FlipbookLoop: true, FlipbookTotalFrames: 0,
    AnisotropicFiltering: '16x', TargetMode: 'All materials', MaterialIndex: 0, MaterialName: '', MeshName: ''
  });
  ANIM.sync(animBh, animObj);
  check('Standalone AnimatedMaterial3D reaches Ready', ANIM.stateOf(animBh).state === 'Ready');
  check('Standalone AnimatedMaterial3D cloned original map', animMesh.material.map !== origTex);
  check('Standalone AnimatedMaterial3D applied tiling', animMesh.material.map.repeat.x === 2 && animMesh.material.map.repeat.y === 3);
  ANIM.tick(animBh, animObj, 0.5);
  check('Standalone AnimatedMaterial3D scrolled offset X', Math.abs(animMesh.material.map.offset.x - 0.6) < 1e-4);
  ANIM.dispose(animBh);
  check('Disposing standalone AnimatedMaterial3D restores original map', animMesh.material.map === origTex);
}

console.log('\n23. Material slot targeting on multi-material meshes');
{
  const MC = globalThis.gdjs.__materialController3D;
  const PHYS = globalThis.gdjs.__physicalMaterial3D;
  const WET = globalThis.gdjs.__wetMaterial3D;

  const mat0 = new MeshStandardMaterial(); mat0.name = 'SlotZero'; mat0.roughness = 0.5;
  const mat1 = new MeshStandardMaterial(); mat1.name = 'Gold';     mat1.roughness = 0.3;
  const mat2 = new MeshStandardMaterial(); mat2.name = 'Glass';    mat2.roughness = 0.1;
  const multiMesh = makeMesh('MultiMesh', [mat0, mat1, mat2]);
  const multiObj = { get3DRendererObject: () => multiMesh };

  // 1. resolveBehaviorTargets with 'All materials'
  const allBh = makeBehavior({ TargetMode: 'All materials', MaterialIndex: 0, MaterialName: '', MeshName: '' });
  const allTargets = MC.resolveBehaviorTargets(multiMesh, allBh);
  check('TargetMode "All materials" resolves all 3 slots', allTargets.length === 3);

  // 2. resolveBehaviorTargets with 'First material'
  const firstBh = makeBehavior({ TargetMode: 'First material', MaterialIndex: 0, MaterialName: '', MeshName: '' });
  const firstTargets = MC.resolveBehaviorTargets(multiMesh, firstBh);
  check('TargetMode "First material" resolves slot 0 only', firstTargets.length === 1 && firstTargets[0].slot === 0);

  // 3. resolveBehaviorTargets with 'Material index' = 1
  const idxBh = makeBehavior({ TargetMode: 'Material index', MaterialIndex: 1, MaterialName: '', MeshName: '' });
  const idxTargets = MC.resolveBehaviorTargets(multiMesh, idxBh);
  check('TargetMode "Material index" resolves slot 1 only', idxTargets.length === 1 && idxTargets[0].slot === 1 && idxTargets[0].material === mat1);

  // 4. resolveBehaviorTargets with 'Material name' = 'Gold'
  const nameBh = makeBehavior({ TargetMode: 'Material name', MaterialIndex: 0, MaterialName: 'Gold', MeshName: '' });
  const nameTargets = MC.resolveBehaviorTargets(multiMesh, nameBh);
  check('TargetMode "Material name" resolves "Gold" material only', nameTargets.length === 1 && nameTargets[0].material.name === 'Gold');

  // 5. Standalone PhysicalMaterial3D targeted to slot 2 ('Glass' or MaterialIndex: 2)
  const physSlotBh = makeBehavior({
    Transmission: 0.9, IOR: 1.5, Thickness: 0.1, Clearcoat: 0, ClearcoatRoughness: 0,
    Sheen: 0, SheenColor: '255;255;255', SheenRoughness: 1, Iridescence: 0, IridescenceIOR: 1.3,
    IridescenceThicknessMin: 100, IridescenceThicknessMax: 400, Anisotropy: 0, AnisotropyRotation: 0,
    AnisotropicFiltering: '16x', TargetMode: 'Material index', MaterialIndex: 2, MaterialName: '', MeshName: ''
  });
  PHYS.sync(physSlotBh, multiObj);
  check('Only slot 2 is promoted to PhysicalMaterial', multiMesh.material[2].isMeshPhysicalMaterial === true);
  check('Slot 0 remains StandardMaterial', multiMesh.material[0].isMeshStandardMaterial && !multiMesh.material[0].isMeshPhysicalMaterial);
  check('Slot 1 remains StandardMaterial', multiMesh.material[1].isMeshStandardMaterial && !multiMesh.material[1].isMeshPhysicalMaterial);
  check('Slot 2 has transmission applied', multiMesh.material[2].transmission === 0.9);
  PHYS.dispose(physSlotBh);

  // 6. Standalone WetMaterial3D targeted to slot 1 ('Gold')
  const wetSlotBh = makeBehavior({
    Wetness: 1, Porosity: 0.5, WetRoughness: 0.01, DarkeningStrength: 0.35,
    AnisotropicFiltering: '16x', TargetMode: 'Material index', MaterialIndex: 1, MaterialName: '', MeshName: ''
  });
  const dryRough1 = multiMesh.material[1].roughness;
  WET.sync(wetSlotBh, multiObj);
  check('WetMaterial3D targets only slot 1 (roughness reduced)', multiMesh.material[1].roughness < dryRough1);
  check('Slot 0 roughness untouched by targeted WetMaterial', multiMesh.material[0].roughness === 0.5);
  WET.dispose(wetSlotBh);
}

console.log('\n24. Authentic SDF patterns & brick aspect ratio');
{
  const PM = globalThis.gdjs.__patternMath3D;

  // 1. Herringbone (mode 8) evaluates cleanly with signed displacement
  const hRes = PM.evalPattern(0.5, 0.5, { type: 'Herringbone', scaleX: 4, scaleY: 4, gap: 0.06, softness: 0.02, seed: 1 });
  check('Herringbone evaluates without error', typeof hRes.relief === 'number' && Number.isFinite(hRes.relief));
  check('Herringbone produces signed height', typeof hRes.height === 'number');

  // 2. Basketweave (mode 9) evaluates cleanly
  const bRes = PM.evalPattern(0.3, 0.7, { type: 'Basketweave', scaleX: 4, scaleY: 4, gap: 0.06, softness: 0.02, seed: 1 });
  check('Basketweave evaluates without error', typeof bRes.relief === 'number' && Number.isFinite(bRes.relief));

  // 3. WoodPlanks (mode 10) evaluates cleanly
  const wRes = PM.evalPattern(0.2, 0.8, { type: 'WoodPlanks', scaleX: 3, scaleY: 3, gap: 0.06, softness: 0.02, seed: 1 });
  check('WoodPlanks evaluates without error', typeof wRes.relief === 'number' && Number.isFinite(wRes.relief));

  // 4. Brick (mode 2) aspect ratio ~2.85: center of brick is flat top (relief = 1.0)
  const brickCenter = PM.evalPattern(0.178125, 0.0625, { type: 'Brick', scaleX: 8, scaleY: 8, gap: 0.06, softness: 0.02, seed: 1, brickAspectRatio: 2.85 });
  check('Brick center has flat top face (relief = 1.0)', Math.abs(brickCenter.relief - 1.0) < 1e-3, String(brickCenter.relief));

  // 5. Mortar groove in brick produces negative relief
  const brickMortar = PM.evalPattern(0.0, 0.0, { type: 'Brick', scaleX: 8, scaleY: 8, gap: 0.06, softness: 0.02, seed: 1, brickAspectRatio: 2.85 });
  check('Brick mortar groove produces negative relief', brickMortar.relief < 0, String(brickMortar.relief));

  // 6. Brick per-cell tilt and height variance
  const brickA = PM.evalPattern(0.178125, 0.0625, { type: 'Brick', scaleX: 8, scaleY: 8, gap: 0.06, softness: 0.02, seed: 1, heightVariance: 0.25, brickAspectRatio: 2.85 });
  const brickB = PM.evalPattern(0.178125, 0.3125, { type: 'Brick', scaleX: 8, scaleY: 8, gap: 0.06, softness: 0.02, seed: 1, heightVariance: 0.25, brickAspectRatio: 2.85 });
  check('Different brick rows produce distinct cell hashes', brickA.cellHash !== brickB.cellHash);
  check('Height variance produces distinct heights between bricks', Math.abs(brickA.height - brickB.height) > 0.001);

  // 7. Inverted smoothstep fix: edge transitions are smooth and non-inverted (fill >= 0 and <= 1)
  for (let m = 1; m <= 10; m++) {
    const res = PM.evalPattern(0.123, 0.456, { mode: m, scaleX: 6, scaleY: 6, gap: 0.08, softness: 0.03, seed: 42 });
    check(`Pattern mode ${m} fill is within [0, 1]`, res.fill >= 0 && res.fill <= 1, String(res.fill));
  }
}

console.log('\n26. Automatic material isolation on shared materials across objects');
{
  const MC = globalThis.gdjs.__materialController3D;
  const PATTERN = globalThis.gdjs.__patternMaterial3D;
  const WET = globalThis.gdjs.__wetMaterial3D;

  // 1. Standalone PatternMaterial3D isolates shared material and does NOT bleed to sibling objects
  const sharedMat = new MeshStandardMaterial();
  const meshA = makeMesh('Step', sharedMat);
  const objA = { get3DRendererObject: () => meshA };
  const meshB = makeMesh('Wall', sharedMat);
  const objB = { get3DRendererObject: () => meshB };

  check('Before sync: meshA and meshB share exact same material instance', meshA.material === meshB.material);

  const patternBh = makeBehavior({
    Enabled: true, PatternType: 'Brick', ScaleX: 4, ScaleY: 4, Seed: 1, GapWidth: 0.06, EdgeSoftness: 0.02,
    PrimaryColor: '200;200;200', SecondaryColor: '150;150;150', BorderColor: '80;80;80', TextureOverlayColor: '255;255;255',
    Saturation: 1, ColorVariation: 0.15, NoiseScale: 2, NoiseStrength: 0.15, SurfaceRoughness: 0.6, BorderRoughness: 0.9,
    Metalness: 0, Strength: 1, OverwriteTexture: true, AutoTiling: true, AnisotropicFiltering: '16x',
    TargetMode: 'All materials', MaterialIndex: 0, MaterialName: '', MeshName: ''
  });

  PATTERN.sync(patternBh, objA);

  check('meshA material was cloned and isolated', meshA.material !== sharedMat);
  check('meshA material has pattern installed', meshA.material.__m3dPattern && meshA.material.__m3dPattern.enabled === true);
  check('meshB material remains original sharedMat', meshB.material === sharedMat);
  check('meshB material does NOT have pattern (no bleed-through to other objects!)', meshB.material.__m3dPattern === undefined);

  // 2. Repeated sync calls on objA do NOT re-clone or recreate isolated material
  const isolatedMatA = meshA.material;
  PATTERN.sync(patternBh, objA);
  check('Repeated sync reuses isolated material without re-cloning', meshA.material === isolatedMatA);

  PATTERN.dispose(patternBh);

  // 3. Multi-material mesh (e.g. 6-face 3D Box) with slot targeting
  const sharedFaceMat = new MeshStandardMaterial();
  const multiMeshA = makeMesh('BoxA', [sharedFaceMat, sharedFaceMat, sharedFaceMat]);
  const multiObjA = { get3DRendererObject: () => multiMeshA };
  const multiMeshB = makeMesh('BoxB', [sharedFaceMat, sharedFaceMat, sharedFaceMat]);
  const multiObjB = { get3DRendererObject: () => multiMeshB };

  const slotPatternBh = makeBehavior({
    Enabled: true, PatternType: 'Brick', ScaleX: 4, ScaleY: 4, Seed: 1, GapWidth: 0.06, EdgeSoftness: 0.02,
    PrimaryColor: '200;200;200', SecondaryColor: '150;150;150', BorderColor: '80;80;80', TextureOverlayColor: '255;255;255',
    Saturation: 1, ColorVariation: 0.15, NoiseScale: 2, NoiseStrength: 0.15, SurfaceRoughness: 0.6, BorderRoughness: 0.9,
    Metalness: 0, Strength: 1, OverwriteTexture: true, AutoTiling: true, AnisotropicFiltering: '16x',
    TargetMode: 'Material index', MaterialIndex: 1, MaterialName: '', MeshName: ''
  });

  PATTERN.sync(slotPatternBh, multiObjA);

  check('Slot 1 on BoxA was isolated', multiMeshA.material[1] !== sharedFaceMat);
  check('Slot 1 on BoxA has pattern installed', multiMeshA.material[1].__m3dPattern && multiMeshA.material[1].__m3dPattern.enabled === true);
  check('Slot 0 on BoxA was NOT modified', multiMeshA.material[0].__m3dPattern === undefined);
  check('Slot 1 on BoxB remains untouched sharedFaceMat with NO pattern', multiMeshB.material[1] === sharedFaceMat && multiMeshB.material[1].__m3dPattern === undefined);

  PATTERN.dispose(slotPatternBh);

  // 4. Standalone WetMaterial3D also isolates shared material
  const dryShared = new MeshStandardMaterial();
  dryShared.roughness = 0.85;
  const wetMeshA = makeMesh('WetObj', dryShared);
  const wetObjA = { get3DRendererObject: () => wetMeshA };
  const wetMeshB = makeMesh('DryObj', dryShared);
  const wetObjB = { get3DRendererObject: () => wetMeshB };

  const wetBh = makeBehavior({
    Wetness: 1, Porosity: 0.5, WetRoughness: 0.1, DarkeningStrength: 0.35,
    AnisotropicFiltering: '16x', TargetMode: 'All materials', MaterialIndex: 0, MaterialName: '', MeshName: ''
  });

  WET.sync(wetBh, wetObjA);
  check('WetObj material was isolated from shared material', wetMeshA.material !== dryShared);
  check('WetObj material has wet roughness applied', wetMeshA.material.roughness < 0.85);
  check('DryObj material remains dryShared with original roughness 0.85', wetMeshB.material === dryShared && wetMeshB.material.roughness === 0.85);

  WET.dispose(wetBh);
}

console.log('\n27. Inspector panel preset & primary selector positioning and preset resolution across Micro-Extension Suite');
{
  const suiteFolders = [
    'Material3DCore',
    'MaterialTextureMaps3D',
    'MaterialPhysical3D',
    'MaterialAnimated3D',
    'MaterialWetness3D',
    'MaterialSpecularAA3D',
    'MaterialPatterns3D',
    'MaterialBRDF3D',
    'MaterialRetroPSX3D'
  ];

  const extJsons = {};
  for (const folder of suiteFolders) {
    const jsonPath = folder === 'Material3DCore'
      ? path.join(here, `${folder}.json`)
      : path.join(here, 'sub_extensions', folder, `${folder}.json`);
    check(`${folder}.json exists on disk`, fs.existsSync(jsonPath));
    extJsons[folder] = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
  }

  // 0. Anisotropic Filtering Centralization check
  // AnisotropicFiltering must be present in Material3DCore and ABSENT in all other extensions.
  for (const [folder, json] of Object.entries(extJsons)) {
    const b = json.eventsBasedBehaviors[0];
    check(`${folder} property defaults use GDevelop's value field`,
      b.propertyDescriptors.every(p => typeof p.value === 'string' && p.defaultValue === undefined));
    const hasAnisoProp = b.propertyDescriptors.some(p => p.name === 'AnisotropicFiltering');
    if (folder === 'Material3DCore') {
      check('Material3DCore has AnisotropicFiltering property', hasAnisoProp);
    } else {
      check(`${folder} has NO duplicate AnisotropicFiltering property`, !hasAnisoProp);
    }
  }

  // 1. Core
  const coreB = extJsons.Material3DCore.eventsBasedBehaviors[0];
  check('Core behavior exists in JSON', !!coreB);
  check('Core property 0 is Preset', coreB.propertyDescriptors[0].name === 'Preset');
  check('Core property 0 group is Presets & Material Class', coreB.propertyDescriptors[0].group === 'Presets & Material Class');
  check('Core property 1 is ShaderType', coreB.propertyDescriptors[1].name === 'ShaderType');
  check('Core property 1 group is Presets & Material Class', coreB.propertyDescriptors[1].group === 'Presets & Material Class');
  check('Core has exactly 30 properties (clean UI)', coreB.propertyDescriptors.length === 30);
  check('Core starts with 16x anisotropic filtering in the editor',
    coreB.propertyDescriptors.find(p => p.name === 'AnisotropicFiltering')?.value === '16x');
  check('Core applies itself on creation by default in the editor',
    coreB.propertyDescriptors.find(p => p.name === 'ApplyOnCreation')?.value === 'true');
  const coreLastProps = coreB.propertyDescriptors.slice(-8).map((p) => p.name);
  check('Core targeting & apply properties are at the end', coreLastProps.includes('TargetMode') && coreLastProps.includes('ApplyOnCreation'));
  check('Core does NOT have loose AlbedoMap property', !coreB.propertyDescriptors.some(p => p.name === 'AlbedoMap'));

  // 2. Texture Maps
  const texB = extJsons.MaterialTextureMaps3D.eventsBasedBehaviors[0];
  check('TextureMaps behavior exists in JSON', !!texB);
  check('TextureMaps has AlbedoMap property', texB.propertyDescriptors.some(p => p.name === 'AlbedoMap'));
  check('TextureMaps has NormalMap property', texB.propertyDescriptors.some(p => p.name === 'NormalMap'));
  const texLastProps = texB.propertyDescriptors.slice(-4).map((p) => p.name);
  check('TextureMaps targeting properties are at the end', texLastProps.includes('TargetMode') && texLastProps.includes('MeshName'));

  // 3. Physical
  const physB = extJsons.MaterialPhysical3D.eventsBasedBehaviors[0];
  check('Physical behavior exists in JSON', !!physB);
  check('Physical property 0 is Preset', physB.propertyDescriptors[0].name === 'Preset');
  check('Physical property 0 group is Presets & Glass', physB.propertyDescriptors[0].group === 'Presets & Glass');
  check('Physical has reflection Anisotropy', physB.propertyDescriptors.some(p => p.name === 'Anisotropy'));
  const physLastProps = physB.propertyDescriptors.slice(-4).map((p) => p.name);
  check('Physical targeting properties are at the end', physLastProps.includes('TargetMode') && physLastProps.includes('MeshName'));

  // 4. Pattern
  const patB = extJsons.MaterialPatterns3D.eventsBasedBehaviors[0];
  check('Pattern behavior exists in JSON', !!patB);
  check('Pattern property 0 is Preset', patB.propertyDescriptors[0].name === 'Preset');
  check('Pattern property 0 group is Presets & Pattern', patB.propertyDescriptors[0].group === 'Presets & Pattern');
  check('Pattern property 1 is PatternType', patB.propertyDescriptors[1].name === 'PatternType');
  check('Pattern property 2 is Enabled', patB.propertyDescriptors[2].name === 'Enabled');
  const patLastProps = patB.propertyDescriptors.slice(-4).map((p) => p.name);
  check('Pattern targeting properties are at the end', patLastProps.includes('TargetMode') && patLastProps.includes('MeshName'));

  // 5. BRDF
  const brdfB = extJsons.MaterialBRDF3D.eventsBasedBehaviors[0];
  check('BRDF behavior exists in JSON', !!brdfB);
  check('BRDF property 0 is BRDFModel', brdfB.propertyDescriptors[0].name === 'BRDFModel');
  check('BRDF property 0 group is Model', brdfB.propertyDescriptors[0].group === 'Model');
  const brdfLastProps = brdfB.propertyDescriptors.slice(-4).map((p) => p.name);
  check('BRDF targeting properties are at the end', brdfLastProps.includes('TargetMode') && brdfLastProps.includes('MeshName'));

  // 6. Animated
  const animB = extJsons.MaterialAnimated3D.eventsBasedBehaviors[0];
  check('Animated behavior exists in JSON', !!animB);
  check('Animated property 0 group is UV Transform', animB.propertyDescriptors[0].group === 'UV Transform');
  const animLastProps = animB.propertyDescriptors.slice(-4).map((p) => p.name);
  check('Animated targeting properties are at the end', animLastProps.includes('TargetMode') && animLastProps.includes('MeshName'));

  // 7. Wet
  const wetB = extJsons.MaterialWetness3D.eventsBasedBehaviors[0];
  check('Wet behavior exists in JSON', !!wetB);
  check('Wet property 0 group is Wet Surface', wetB.propertyDescriptors[0].group === 'Wet Surface');
  const wetLastProps = wetB.propertyDescriptors.slice(-4).map((p) => p.name);
  check('Wet targeting properties are at the end', wetLastProps.includes('TargetMode') && wetLastProps.includes('MeshName'));

  // 8. Specular AA
  const specB = extJsons.MaterialSpecularAA3D.eventsBasedBehaviors[0];
  check('SpecularAA behavior exists in JSON', !!specB);
  check('SpecularAA dedicated test exists on disk', fs.existsSync(path.join(here, 'sub_extensions', 'MaterialSpecularAA3D', 'test-specular-aa.mjs')));

  // 9. Retro PSX
  const retroB = extJsons.MaterialRetroPSX3D.eventsBasedBehaviors[0];
  check('RetroPSX behavior exists in JSON', !!retroB);
  check('RetroPSX property 0 is Preset', retroB.propertyDescriptors[0].name === 'Preset');
  check('RetroPSX property 0 group is Presets & Profile', retroB.propertyDescriptors[0].group === 'Presets & Profile');
  check('RetroPSX has EnablePixelation property', retroB.propertyDescriptors.some(p => p.name === 'EnablePixelation'));
  check('RetroPSX has ForceNearestFilter property', retroB.propertyDescriptors.some(p => p.name === 'ForceNearestFilter'));
  check('RetroPSX has EnableAffineWarp property', retroB.propertyDescriptors.some(p => p.name === 'EnableAffineWarp'));
  check('RetroPSX has EnableVertexSnap property', retroB.propertyDescriptors.some(p => p.name === 'EnableVertexSnap'));
  const retroLastProps = retroB.propertyDescriptors.slice(-4).map((p) => p.name);
  check('RetroPSX targeting properties are at the end', retroLastProps.includes('TargetMode') && retroLastProps.includes('MeshName'));

  // 8. Runtime preset resolution: Core presets
  const chromeSetup = setup({ Preset: 'Metal / Chrome' });
  M3.applyToBehavior(chromeSetup.behavior, chromeSetup.object, chromeSetup.game);
  check('Core Metal / Chrome preset applies metalness 1.0', chromeSetup.mesh.material.metalness === 1.0);
  check('Core Metal / Chrome preset applies low roughness 0.05', chromeSetup.mesh.material.roughness === 0.05);

  const rubberSetup = setup({ Preset: 'Rubber' });
  M3.applyToBehavior(rubberSetup.behavior, rubberSetup.object, rubberSetup.game);
  check('Core Rubber preset applies high roughness 0.9', rubberSetup.mesh.material.roughness === 0.9);
  check('Core Rubber preset applies metalness 0.0', rubberSetup.mesh.material.metalness === 0.0);

  const glassSetup = setup({ Preset: 'Glass / Window', ShaderType: 'Auto' });
  M3.applyToBehavior(glassSetup.behavior, glassSetup.object, glassSetup.game);
  check('Core Glass / Window preset promotes to PhysicalMaterial under Auto', glassSetup.mesh.material.isMeshPhysicalMaterial === true);

  // 9. Runtime preset resolution: Pattern presets
  const PATTERN = globalThis.gdjs.__patternMaterial3D;
  const brickBh = makeBehavior({ Preset: 'Red Brick', PatternType: 'Brick' });
  const brickParams = PATTERN.read(brickBh);
  check('Pattern Red Brick preset resolves Brick mode', brickParams.type === 'Brick');
  check('Pattern Red Brick preset resolves brick primary color', brickParams.primary === '180;60;45');
  check('Pattern Red Brick preset resolves roughness 0.8', brickParams.roughPrimary === 0.8);

  const subwayBh = makeBehavior({ Preset: 'Subway Tiles', PatternType: 'Brick' });
  const subwayParams = PATTERN.read(subwayBh);
  check('Pattern Subway Tiles preset resolves Tiles mode', subwayParams.type === 'Tiles');
  check('Pattern Subway Tiles preset resolves gap 0.03', subwayParams.gap === 0.03);

  // 10. Runtime preset resolution: Physical presets
  const PHYSICAL = globalThis.gdjs.__physicalMaterial3D;
  const glassBh = makeBehavior({ Preset: 'Clear Glass' });
  const glassParams = PHYSICAL.read(glassBh);
  check('Physical Clear Glass preset resolves transmission 0.95', glassParams.transmission === 0.95);
  check('Physical Clear Glass preset resolves ior 1.5', glassParams.ior === 1.5);

  const carBh = makeBehavior({ Preset: 'Car Lacquer' });
  const carParams = PHYSICAL.read(carBh);
  check('Physical Car Lacquer preset resolves clearcoat 1.0', carParams.clearcoat === 1.0);
}

console.log('\n28. Performance hot-path guards');
{
  const MC = globalThis.gdjs.__materialController3D;
  const cases = [
    ['Physical', globalThis.gdjs.__physicalMaterial3D, makeBehavior({ Preset:'Custom', Transmission:0, IOR:1.5, Thickness:.1, Clearcoat:0, ClearcoatRoughness:0, Sheen:0, SheenColor:'255;255;255', SheenRoughness:1, Iridescence:0, IridescenceIOR:1.3, IridescenceThicknessMin:100, IridescenceThicknessMax:400, Anisotropy:0, AnisotropyRotation:0, AnisotropicFiltering:'8x', TargetMode:'All materials', MaterialIndex:0, MaterialName:'', MeshName:'' })],
    ['Wet', globalThis.gdjs.__wetMaterial3D, makeBehavior({ Wetness:.5, Porosity:.5, WetRoughness:.05, DarkeningStrength:.35, AnisotropicFiltering:'8x', TargetMode:'All materials', MaterialIndex:0, MaterialName:'', MeshName:'' })],
    ['Pattern', globalThis.gdjs.__patternMaterial3D, makeBehavior({ Preset:'Custom', Enabled:true, PatternType:'Brick', ScaleX:8, ScaleY:8, RotationAngle:0, Seed:1, GapWidth:.06, EdgeSoftness:.02, PrimaryColor:'180;180;180', SecondaryColor:'130;130;130', BorderColor:'45;45;45', TextureOverlayColor:'255;255;255', Saturation:1, ColorVariation:.15, NoiseScale:2, NoiseStrength:.15, SurfaceRoughness:.6, BorderRoughness:.9, Metalness:0, Strength:1, OverwriteTexture:true, AutoTiling:true, AnisotropicFiltering:'8x', TargetMode:'All materials', MaterialIndex:0, MaterialName:'', MeshName:'' })]
  ];
  for (const [name, runtime, behavior] of cases) {
    const a = setup();
    M3.applyToBehavior(a.behavior, a.object, a.game);
    runtime.sync(behavior, a.object);
    MC.resetPerformanceMetrics(a.mesh);
    for (let i = 0; i < 1000; i++) runtime.tick(behavior, a.object);
    const metrics = MC.getPerformanceMetrics(a.mesh);
    check(`${name} performs zero target resolutions over 1000 unchanged ticks`, metrics.targetResolutions === 0, JSON.stringify(metrics));
    check(`${name} performs zero anisotropy scans over 1000 unchanged ticks`, metrics.anisotropyScans === 0, JSON.stringify(metrics));
    runtime.dispose(behavior);
  }

  const animSource = new StubTexture();
  const animMaterial = new MeshStandardMaterial(); animMaterial.map = animSource;
  const a = setup({}, animMaterial);
  M3.applyToBehavior(a.behavior, a.object, a.game);
  const behavior = makeBehavior({ TilingX:1, TilingY:1, OffsetX:0, OffsetY:0, RotationAngle:0, RotationCenterX:.5, RotationCenterY:.5, EnableScroll:false, ScrollSpeedX:0, ScrollSpeedY:0, ScrollRotationSpeed:0, EnableFlipbook:false, FlipbookColumns:1, FlipbookRows:1, FlipbookFPS:12, FlipbookLoop:true, FlipbookTotalFrames:0, AnisotropicFiltering:'8x', TargetMode:'All materials', MaterialIndex:0, MaterialName:'', MeshName:'' });
  globalThis.gdjs.__animatedMaterial3D.sync(behavior, a.object);
  MC.resetPerformanceMetrics(a.mesh);
  for (let i = 0; i < 1000; i++) globalThis.gdjs.__animatedMaterial3D.tick(behavior, a.object, 1/60);
  const metrics = MC.getPerformanceMetrics(a.mesh);
  check('Inactive Animated performs zero target resolutions over 1000 ticks', metrics.targetResolutions === 0, JSON.stringify(metrics));
  check('Inactive Animated performs zero anisotropy scans over 1000 ticks', metrics.anisotropyScans === 0, JSON.stringify(metrics));
  globalThis.gdjs.__animatedMaterial3D.dispose(behavior);

  const zeroPattern = setup();
  M3.applyToBehavior(zeroPattern.behavior, zeroPattern.object, zeroPattern.game);
  const zeroBehavior = makeBehavior({ Preset:'Custom', Enabled:true, PatternType:'Brick', ScaleX:8, ScaleY:8, RotationAngle:0, Seed:1, GapWidth:.06, EdgeSoftness:.02, PrimaryColor:'180;180;180', SecondaryColor:'130;130;130', BorderColor:'45;45;45', TextureOverlayColor:'255;255;255', Saturation:1, ColorVariation:.15, NoiseScale:2, NoiseStrength:.15, SurfaceRoughness:.6, BorderRoughness:.9, Metalness:0, Strength:0, OverwriteTexture:true, AutoTiling:true, AnisotropicFiltering:'8x', TargetMode:'All materials', MaterialIndex:0, MaterialName:'', MeshName:'' });
  globalThis.gdjs.__patternMaterial3D.sync(zeroBehavior, zeroPattern.object);
  check('Zero-strength Pattern adds no active fragment injector',
    !gdjs.__m3dShaderChain.activeFor(zeroPattern.mesh.material).some((injector) => injector.id === 'pattern-material'));
  globalThis.gdjs.__patternMaterial3D.dispose(zeroBehavior);
}

console.log('\n31. Authored .glb material survival');
{
  const game = { getImageManager: () => ({ getPIXITexture: () => null }) };

  /* --- A class change cannot clone: a Standard material does not become a Physical one. So
     everything the model authored has to be carried onto the replacement by hand. Only
     name/color/map/roughness/metalness were, which meant an emissive, double-sided,
     transparent glTF material came back black, opaque and single-sided the moment any
     Physical field promoted the class. */
  const authored = new MeshStandardMaterial();
  authored.name = 'LeafCard';
  authored.emissive.setRGB(0.2, 0.8, 0.4);
  authored.emissiveIntensity = 2.5;
  authored.side = THREE.DoubleSide;
  authored.transparent = true;
  authored.opacity = 0.4;
  authored.alphaTest = 0.25;
  authored.vertexColors = true;
  authored.flatShading = true;
  authored.aoMapIntensity = 0.6;
  authored.envMapIntensity = 3;
  authored.normalScale.set(0.3, 0.3);
  authored.alphaMap = new StubTexture();

  const promoted = setup({ ShaderType: 'Physical (transmission, clearcoat)' }, authored);
  M3.applyToBehavior(promoted.behavior, promoted.object, promoted.game);
  const pm = promoted.mesh.material;
  check('A class change builds the requested class', pm.isMeshPhysicalMaterial === true, pm.type);
  check('  and is not the material the model shipped', pm !== authored);
  check('  emissive colour survives the change', Math.abs(pm.emissive.g - 0.8) < 1e-6, String(pm.emissive.g));
  check('  emissive intensity survives', pm.emissiveIntensity === 2.5, String(pm.emissiveIntensity));
  check('  double-sided survives', pm.side === THREE.DoubleSide, String(pm.side));
  check('  transparency survives', pm.transparent === true && Math.abs(pm.opacity - 0.4) < 1e-6, String(pm.opacity));
  check('  alpha test survives', Math.abs(pm.alphaTest - 0.25) < 1e-6, String(pm.alphaTest));
  check('  vertex colours survive', pm.vertexColors === true);
  check('  flat shading survives', pm.flatShading === true);
  check('  AO intensity survives', Math.abs(pm.aoMapIntensity - 0.6) < 1e-6, String(pm.aoMapIntensity));
  check('  env map intensity survives', pm.envMapIntensity === 3, String(pm.envMapIntensity));
  check('  alpha map survives', pm.alphaMap === authored.alphaMap);
  check('  normal scale survives', Math.abs(pm.normalScale.x - 0.3) < 1e-6, String(pm.normalScale.x));
  check('  and normal scale is a copy, not the model’s own Vector2', pm.normalScale !== authored.normalScale);
  check('  material name survives', pm.name === 'LeafCard', pm.name);

  /* --- Forcing a wrap mode belongs on the clone a UV contributor drives, which the extension
     owns, never on the shared source that came with the model. */
  const C = globalThis.gdjs.__materialController3D;
  const clampSource = new StubTexture();
  clampSource.wrapS = THREE.ClampToEdgeWrapping;
  clampSource.wrapT = THREE.ClampToEdgeWrapping;
  const wrapHost = makeMesh('WrapHost', new MeshStandardMaterial());
  const uvClone = C.acquireTextureClone(wrapHost, {}, clampSource);
  check('The clone a UV contributor drives is forced to Repeat, so tiling wraps',
    uvClone.wrapS === THREE.RepeatWrapping && uvClone.wrapT === THREE.RepeatWrapping, String(uvClone.wrapS));
  check('  and the shared source it was cloned from is untouched',
    clampSource.wrapS === THREE.ClampToEdgeWrapping, String(clampSource.wrapS));

  /* --- Three.js r160 samples aoMap from uv1. The Blender glTF exporter writes one UV set
     unless a second is added deliberately, so an AO map on a typical export sampled an
     attribute that did not exist and contributed nothing, with a clean console. */
  const aoMat = new MeshStandardMaterial();
  aoMat.aoMap = new StubTexture();
  const aoGeom = new StubBufferGeometry();
  const aoUv = new StubBufferAttribute(new Float32Array([0, 0, 1, 0, 1, 1]), 2);
  aoGeom.setAttribute('uv', aoUv);
  const aoMesh = makeMesh('Body', aoMat, aoGeom);
  const aoBehavior = makeBehavior({ ...DEFAULTS });
  const aoObject = { get3DRendererObject: () => aoMesh, hasBehavior: () => true };
  M3.applyToBehavior(aoBehavior, aoObject, game);
  check('A single-UV model has uv aliased onto uv1 so its AO map is sampled',
    aoGeom.attributes.uv1 === aoUv);
  check('  and the alias is reported rather than silent',
    M3.getAOUvAliasCount(aoBehavior) === 1, String(M3.getAOUvAliasCount(aoBehavior)));

  const uv2Mat = new MeshStandardMaterial();
  uv2Mat.aoMap = new StubTexture();
  const uv2Geom = new StubBufferGeometry();
  const ownUv1 = new StubBufferAttribute(new Float32Array([0, 0, 0.5, 0, 0.5, 0.5]), 2);
  uv2Geom.setAttribute('uv', new StubBufferAttribute(new Float32Array([0, 0, 1, 0, 1, 1]), 2));
  uv2Geom.setAttribute('uv1', ownUv1);
  const uv2Behavior = makeBehavior({ ...DEFAULTS });
  M3.applyToBehavior(uv2Behavior, {
    get3DRendererObject: () => makeMesh('Body', uv2Mat, uv2Geom), hasBehavior: () => true
  }, game);
  check('A model that ships a real second UV set keeps it', uv2Geom.attributes.uv1 === ownUv1);
  check('  and reports no aliasing', M3.getAOUvAliasCount(uv2Behavior) === 0);

  /* --- Mesh and material names were unguessable: the expressions could read back the string
     you typed but never what was there to type. */
  const stoneMat = new MeshStandardMaterial(); stoneMat.name = 'StoneMat';
  const mossMat = new MeshStandardMaterial(); mossMat.name = 'MossMat';
  const rockMesh = makeMesh('Rock_LOD0', stoneMat);
  const mossMesh = makeMesh('Moss', mossMat);
  const modelRoot = { name: 'Scene', traverse(fn) { fn(this); fn(rockMesh); fn(mossMesh); } };
  const modelObject = { get3DRendererObject: () => modelRoot, hasBehavior: () => true };
  check('MeshNames lists what "Mesh name" targeting can match',
    M3.listMeshNames(modelObject) === 'Rock_LOD0, Moss', M3.listMeshNames(modelObject));
  check('MaterialNames lists what "Material name" targeting can match',
    M3.listMaterialNames(modelObject) === 'StoneMat, MossMat', M3.listMaterialNames(modelObject));

  const missBehavior = makeBehavior({ ...DEFAULTS, TargetMode: 'Mesh name', MeshName: 'Rock_LOD1' });
  M3.applyToBehavior(missBehavior, modelObject, game);
  const missError = M3.getError(missBehavior);
  check('A mesh-name miss says which name was looked for', missError.includes('Rock_LOD1'), missError);
  check('  and lists the names that are actually on the object',
    missError.includes('Rock_LOD0') && missError.includes('Moss'), missError);

  /* --- NormalScale applied only to maps this behavior loaded, so it was inert on a model's own
     normal map. It now reaches it, but only when actually set: a default of 1 would otherwise
     overwrite the strength the model authored just by attaching the behavior. */
  const keepNormal = new MeshStandardMaterial();
  keepNormal.normalMap = new StubTexture();
  keepNormal.normalScale.set(0.25, 0.25);
  const nsKeep = setup({}, keepNormal);
  M3.applyToBehavior(nsKeep.behavior, nsKeep.object, nsKeep.game);
  check('An authored normal strength is left alone while NormalScale is at its default',
    Math.abs(nsKeep.mesh.material.normalScale.x - 0.25) < 1e-6, String(nsKeep.mesh.material.normalScale.x));

  const setNormal = new MeshStandardMaterial();
  setNormal.normalMap = new StubTexture();
  setNormal.normalScale.set(0.25, 0.25);
  const nsSet = setup({ NormalScale: 2 }, setNormal);
  M3.applyToBehavior(nsSet.behavior, nsSet.object, nsSet.game);
  check('  and a set NormalScale now reaches the model’s own normal map',
    Math.abs(nsSet.mesh.material.normalScale.x - 2) < 1e-6, String(nsSet.mesh.material.normalScale.x));
}

console.log('\n32. Anisotropic filtering actually filters');
{
  const C = globalThis.gdjs.__materialController3D;
  const game = { getImageManager: () => ({ getPIXITexture: () => null }) };

  /* --- The bug: GDevelop builds every 3D texture with minFilter = LinearFilter, and Three.js
     generates no mipmaps for that filter. Anisotropy samples ALONG a mip chain, so with no
     chain it changed nothing -- while reading back as 16 and reporting itself as enabled. */
  const stock = new StubTexture();
  check('A stock engine texture arrives unmipmapped, which is the whole bug',
    stock.minFilter === THREE.LinearFilter, String(stock.minFilter));

  const groundMat = new MeshStandardMaterial();
  groundMat.map = stock;
  const ground = setup({}, groundMat);
  M3.applyToBehavior(ground.behavior, ground.object, ground.game);
  check('Applying anisotropy gives the texture a mip chain to sample',
    stock.minFilter === THREE.LinearMipmapLinearFilter, String(stock.minFilter));
  check('  and mipmap generation is switched on', stock.generateMipmaps === true);
  check('  and the anisotropy level is set', stock.anisotropy === 16, String(stock.anisotropy));
  check('  and the change is uploaded', stock.needsUpdate === true);

  /* --- Nearest is the pixel-art choice. Forcing a mip chain there would blur exactly what the
     user asked to keep crisp, so anisotropy leaves it alone. */
  const pixelArt = new StubTexture();
  pixelArt.minFilter = THREE.NearestFilter;
  pixelArt.generateMipmaps = false;
  C.applyAnisotropyToMaterial({ map: pixelArt }, 16);
  check('Nearest-filtered textures keep their crisp filter', pixelArt.minFilter === THREE.NearestFilter);
  check('  and are not given mipmaps', pixelArt.generateMipmaps === false);

  /* --- Turning anisotropy off must not drag a mip chain in behind it. */
  const off = new StubTexture();
  C.applyAnisotropyToMaterial({ map: off }, 1);
  check('Anisotropy of 1 does not force mipmaps on', off.minFilter === THREE.LinearFilter, String(off.minFilter));

  /* --- Re-applying the same value must not re-upload the image every frame. */
  const steady = new StubTexture();
  C.applyAnisotropyToMaterial({ map: steady }, 16);
  steady.needsUpdate = false;
  C.applyAnisotropyToMaterial({ map: steady }, 16);
  check('Re-applying an unchanged anisotropy does not re-upload the texture',
    steady.needsUpdate === false);

  /* --- "Configured" and "working" are separate questions, and the old condition only ever
     answered the first one while sounding like it answered the second. */
  const lying = new StubTexture();
  lying.anisotropy = 16;
  lying.minFilter = THREE.LinearFilter;
  const lyingMesh = makeMesh('Ground', (() => { const m = new MeshStandardMaterial(); m.map = lying; return m; })());
  check('Anisotropy set on an unmipmapped texture reports as NOT effective',
    C.isAnisotropyEffective(lyingMesh) === false);
  lying.minFilter = THREE.LinearMipmapLinearFilter;
  check('  and reports effective once there is a mip chain to sample',
    C.isAnisotropyEffective(lyingMesh) === true);
}

console.log('\n33. Wireframe and fog stop flattening the model');
{
  /* --- Both were written unconditionally from their property defaults, so merely attaching the
     behavior forced wireframe off and fog on over whatever the model authored. */
  const foggy = new MeshStandardMaterial();
  foggy.fog = false;
  foggy.wireframe = true;
  const kept = setup({}, foggy);
  M3.applyToBehavior(kept.behavior, kept.object, kept.game);
  check('A model that authored fog off keeps it off', kept.mesh.material.fog === false);
  check('A model that authored wireframe on keeps it on', kept.mesh.material.wireframe === true);

  const forcedOff = setup({ Fog: false }, new MeshStandardMaterial());
  M3.applyToBehavior(forcedOff.behavior, forcedOff.object, forcedOff.game);
  check('Setting Fog to false still turns fog off', forcedOff.mesh.material.fog === false);

  const forcedOn = setup({ Wireframe: true }, new MeshStandardMaterial());
  M3.applyToBehavior(forcedOn.behavior, forcedOn.object, forcedOn.game);
  check('Setting Wireframe to true still turns wireframe on', forcedOn.mesh.material.wireframe === true);

  // The setter override is what makes "force it back off" reachable from events.
  const viaSetter = setup({}, (() => { const m = new MeshStandardMaterial(); m.wireframe = true; return m; })());
  M3.applyToBehavior(viaSetter.behavior, viaSetter.object, viaSetter.game);
  M3.setOverride(viaSetter.behavior, 'Wireframe', false);
  M3.reapply(viaSetter.behavior, viaSetter.object, viaSetter.game);
  check('A Wireframe setter can still force it off from events',
    viaSetter.mesh.material.wireframe === false);
}

console.log('\n34. Shader chain v2 — tracking, replacement recovery, upgrade');
{
  const chain = globalThis.gdjs.__m3dShaderChain;

  check('chain reports its version', chain.VERSION === 2, String(chain.VERSION));
  check('registry and tracking live on shared state, not in the closure',
    !!globalThis.gdjs.__m3dShaderChainState &&
    Array.isArray(globalThis.gdjs.__m3dShaderChainState.injectors) &&
    Array.isArray(globalThis.gdjs.__m3dShaderChainState.tracked));

  chain.register({
    id: 'v2-probe', chunk: 'map_fragment', order: 450,
    isActive: (m) => m.__v2Probe === true,
    key: () => 'v1',
    inject: (shader) => { shader.fragmentShader += '\n// v2-probe'; },
  });

  // --- install tracks
  const before = chain.trackedCount();
  const tracked = new MeshStandardMaterial();
  tracked.__v2Probe = true;
  chain.install(tracked);
  check('install() adds the material to the tracked list',
    chain.trackedCount() === before + 1, `${before} -> ${chain.trackedCount()}`);
  check('installing the same material twice does not double-track',
    (chain.install(tracked), chain.trackedCount()) === before + 1);

  // --- the material-replacement case: a runtime swaps in a fresh material and the hook is gone.
  // Simulated here by stripping the hook the way `new THREE.MeshStandardMaterial()` would.
  tracked.onBeforeCompile = () => {};
  tracked.__m3dChainInstalled = false;
  check('a material that lost its hook reads as not installed',
    chain.isInstalled(tracked) === false);
  check('ensureAll() re-patches it', chain.ensureAll() >= 1);
  check('  and it dispatches injectors again', (() => {
    const shader = { uniforms: {}, fragmentShader: 'void main(){}', vertexShader: '' };
    tracked.onBeforeCompile(shader);
    return chain.injectedIds(tracked).includes('v2-probe');
  })());

  // --- ensureAll must not patch materials no injector claims
  const bystander = new MeshStandardMaterial();
  chain.install(bystander);
  bystander.onBeforeCompile = () => {};
  bystander.__m3dChainInstalled = false;
  chain.ensureAll();
  check('ensureAll() leaves a material with no active injectors alone',
    chain.isInstalled(bystander) === false);

  // --- uninstall releases and untracks
  const disposable = new MeshStandardMaterial();
  disposable.__v2Probe = true;
  chain.install(disposable);
  const trackedWith = chain.trackedCount();
  chain.uninstall(disposable);
  check('uninstall() clears the installed flag', chain.isInstalled(disposable) === false);
  check('uninstall() stops tracking the material',
    chain.trackedCount() === trackedWith - 1, `${trackedWith} -> ${chain.trackedCount()}`);
  check('  and ensureAll() does not resurrect it',
    (chain.ensureAll(), chain.isInstalled(disposable)) === false);

  // --- clone safety, restated against v2
  const cloned = tracked.clone();
  check('a clone drops the chain hook', chain.isInstalled(cloned) === false);
  cloned.__v2Probe = true;
  check('ensure() re-installs on the clone', chain.ensure(cloned) === true);

  // --- unregister
  chain.register({ id: 'v2-temp', chunk: 'map_fragment', order: 460,
    isActive: () => false, key: () => 'v1', inject: () => {} });
  check('unregister() removes an injector',
    chain.unregister('v2-temp') === true && chain.registeredIds().indexOf('v2-temp') < 0);

  // --- UPGRADE: a newer copy replaces this one and must re-bind already-installed materials.
  // Their hooks close over the OLD module's dispatch, so a version bump has to re-install them
  // rather than trust the __m3dChainInstalled flag they still carry.
  const survivor = new MeshStandardMaterial();
  survivor.__v2Probe = true;
  chain.install(survivor);
  const hookBefore = survivor.onBeforeCompile;

  globalThis.gdjs.__m3dShaderChain.VERSION = 1;          // pretend the resident copy is older
  new Function('runtimeScene', 'eventsFunctionContext', chainSrc)(null, null);
  const upgraded = globalThis.gdjs.__m3dShaderChain;

  check('a newer copy replaces an older one', upgraded.VERSION === 2);
  check('  and inherits the shared injector registry',
    upgraded.registeredIds().includes('v2-probe'));
  check('  and re-installs materials the old copy had patched',
    survivor.onBeforeCompile !== hookBefore);
  check('  so those materials still dispatch correctly', (() => {
    const shader = { uniforms: {}, fragmentShader: 'void main(){}', vertexShader: '' };
    survivor.onBeforeCompile(shader);
    return upgraded.injectedIds(survivor).includes('v2-probe');
  })());

  // An equal version must NOT replace — otherwise every extension embedding this file would
  // reinstall over the others on every load.
  const sameRef = globalThis.gdjs.__m3dShaderChain;
  new Function('runtimeScene', 'eventsFunctionContext', chainSrc)(null, null);
  check('an equal version leaves the resident copy in place',
    globalThis.gdjs.__m3dShaderChain === sameRef);
}

console.log('\n35. Standalone Material3DCore anisotropic filtering & asynchronous model handling');
{
  const C = globalThis.gdjs.__materialController3D;
  const game = { getImageManager: () => ({ getPIXITexture: () => null }) };

  // 1. MaterialCore3D tested alone with unmipmapped texture
  const stockTex = new StubTexture();
  check('Standalone: stock texture arrives unmipmapped with LinearFilter',
    stockTex.minFilter === THREE.LinearFilter);
  const standaloneMat = new MeshStandardMaterial();
  standaloneMat.map = stockTex;
  const standalone = setup({ AnisotropicFiltering: '16x' }, standaloneMat);
  M3.applyToBehavior(standalone.behavior, standalone.object, standalone.game);
  check('Standalone Material3DCore applies 16x anisotropy without TextureMaps',
    stockTex.anisotropy === 16, String(stockTex.anisotropy));
  check('Standalone Material3DCore creates LinearMipmapLinearFilter mip chain',
    stockTex.minFilter === THREE.LinearMipmapLinearFilter, String(stockTex.minFilter));
  check('Standalone Material3DCore enables generateMipmaps',
    stockTex.generateMipmaps === true);
  check('Anisotropic filtering is actively effective on object',
    C.isAnisotropyEffective(standalone.mesh) === true);
  check('Controller reports object anisotropy as 16',
    C.getObjectAnisotropy(standalone.mesh) === 16, String(C.getObjectAnisotropy(standalone.mesh)));
  check('Core behavior reports texture anisotropy as 16',
    M3.getTextureAnisotropy(standalone.behavior) === 16, String(M3.getTextureAnisotropy(standalone.behavior)));

  // 2. Asynchronous GLTF model loading (object has 0 meshes on frame 0)
  const makeGroup = () => {
    const g = {
      isGroup: true,
      children: [],
      traverse(fn) {
        fn(this);
        for (const child of this.children.slice()) {
          if (child && typeof child.traverse === 'function') child.traverse(fn);
          else fn(child);
        }
      },
      add(child) {
        if (child) {
          child.parent = this;
          this.children.push(child);
        }
      },
      remove(child) {
        const idx = this.children.indexOf(child);
        if (idx >= 0) {
          this.children.splice(idx, 1);
          child.parent = null;
        }
      }
    };
    return g;
  };

  const asyncRoot = makeGroup();
  const asyncObj = {
    get3DRendererObject: () => asyncRoot,
    hasBehavior: (name) => name === 'MaterialCore3D' || name === 'MaterialMaster'
  };
  const asyncBehavior = makeBehavior({ ...DEFAULTS, AnisotropicFiltering: '16x' });
  const mockScene = { getGame: () => game };

  // Frame 0: GLTF still loading, 0 meshes
  M3.tick(asyncBehavior, asyncObj, mockScene);
  check('Frame 0: enters WaitingForMesh when 0 meshes present',
    M3.getStateName(asyncBehavior) === 'WaitingForMesh');

  // Frame 1: Real GLTF model arrives asynchronously
  const realGltfTex = new StubTexture();
  const realGltfMesh = makeMesh('GltfModelMesh', (() => {
    const m = new MeshStandardMaterial();
    m.map = realGltfTex;
    return m;
  })());
  asyncRoot.add(realGltfMesh);

  M3.tick(asyncBehavior, asyncObj, mockScene);
  check('Frame 1: transitions to Ready once GLTF arrives',
    M3.getStateName(asyncBehavior) === 'Ready');
  check('Frame 1: GLTF model texture receives 16x anisotropy',
    realGltfTex.anisotropy === 16, String(realGltfTex.anisotropy));
  check('Frame 1: GLTF model texture receives mipmaps',
    realGltfTex.minFilter === THREE.LinearMipmapLinearFilter && realGltfTex.generateMipmaps === true);
  check('Frame 1: Anisotropy is effective on real GLTF model',
    C.isAnisotropyEffective(asyncRoot) === true);

  // 3. Placeholder mesh replaced by real model
  const placeRoot = makeGroup();
  const placeMesh = makeMesh('_invalidModel', new MeshStandardMaterial());
  placeRoot.add(placeMesh);
  const placeObj = {
    get3DRendererObject: () => placeRoot,
    hasBehavior: (name) => name === 'MaterialCore3D' || name === 'MaterialMaster'
  };
  const placeBehavior = makeBehavior({ ...DEFAULTS, AnisotropicFiltering: '16x' });
  M3.tick(placeBehavior, placeObj, mockScene);
  check('Placeholder: initially attaches to placeholder mesh',
    M3.getStateName(placeBehavior) === 'Ready');

  // Engine replaces placeholder with real GLTF model
  placeRoot.remove(placeMesh);
  const swappedTex = new StubTexture();
  const swappedMesh = makeMesh('RealMesh', (() => {
    const m = new MeshStandardMaterial();
    m.map = swappedTex;
    return m;
  })());
  placeRoot.add(swappedMesh);

  M3.tick(placeBehavior, placeObj, mockScene);
  check('Placeholder replacement: re-attaches to real model when placeholder detached',
    M3.getStateName(placeBehavior) === 'Ready');
  check('Placeholder replacement: real model texture receives 16x anisotropy',
    swappedTex.anisotropy === 16, String(swappedTex.anisotropy));
  check('Placeholder replacement: real model texture receives mipmaps',
    swappedTex.minFilter === THREE.LinearMipmapLinearFilter);

  // 4. Late-arriving texture enforcement
  const lateMat = new MeshStandardMaterial();
  const lateSetup = setup({ AnisotropicFiltering: '16x' }, lateMat);
  M3.applyToBehavior(lateSetup.behavior, lateSetup.object, lateSetup.game);
  check('Late setup: starts Ready with untextured material',
    M3.getStateName(lateSetup.behavior) === 'Ready');

  const lateTex = new StubTexture();
  lateSetup.mesh.material.map = lateTex;
  check('Late texture initially has LinearFilter and anisotropy 1',
    lateTex.minFilter === THREE.LinearFilter && lateTex.anisotropy === 1);

  M3.tick(lateSetup.behavior, lateSetup.object, { getGame: () => lateSetup.game });
  check('Frame tick enforces 16x anisotropy on late-arriving texture',
    lateTex.anisotropy === 16, String(lateTex.anisotropy));
  check('Frame tick enforces mipmaps on late-arriving texture',
    lateTex.minFilter === THREE.LinearMipmapLinearFilter);
  check('Late texture is uploaded', lateTex.needsUpdate === true);

  // 5. Synchronous setter execution
  M3.setOverride(lateSetup.behavior, 'AnisotropicFiltering', '8x');
  M3.refreshSettings(lateSetup.behavior, lateSetup.game);
  check('Synchronous refresh applies 8x anisotropy to texture immediately',
    lateTex.anisotropy === 8, String(lateTex.anisotropy));

  M3.setOverride(lateSetup.behavior, 'TextureAnisotropy', 4);
  M3.refreshSettings(lateSetup.behavior, lateSetup.game);
  check('Synchronous refresh applies 4x numeric anisotropy to texture immediately',
    lateTex.anisotropy === 4, String(lateTex.anisotropy));
  check('The active mode expression reflects the numeric setter',
    M3.getAnisotropicFiltering(lateSetup.behavior) === '4');

  const coreJson = JSON.parse(fs.readFileSync(path.join(here, 'Material3DCore.json'), 'utf8'));
  const enabledCode = coreJson.eventsBasedBehaviors[0].eventsFunctions
    .find(f => f.name === 'IsAnisotropicFilteringEnabled').events[0].inlineCode;
  const enabledContext = {
    getObjects: () => [lateSetup.object],
    getBehaviorName: () => 'MaterialCore3D',
    returnValue: false
  };
  lateSetup.object.getBehavior = () => lateSetup.behavior;
  const runEnabledCondition = () =>
    new Function('runtimeScene', 'eventsFunctionContext', enabledCode)(null, enabledContext);
  runEnabledCondition();
  check('Generated enabled condition follows the numeric 4x setter',
    enabledContext.returnValue === true);
  M3.setOverride(lateSetup.behavior, 'TextureAnisotropy', 1);
  M3.refreshSettings(lateSetup.behavior, lateSetup.game);
  runEnabledCondition();
  check('Generated enabled condition turns off after numeric 1x setter',
    enabledContext.returnValue === false);

  // A Texture Maps contributor can add a map after Core's first filtering pass.
  const mapped = setup({ AnisotropicFiltering: '16x' });
  mapped.mesh.parent = {};
  const sharedImage = new StubTexture();
  const mappedGame = {
    getImageManager: () => ({ getThreeTexture: () => sharedImage })
  };
  M3.applyToBehavior(mapped.behavior, mapped.object, mappedGame);
  const mapBehavior = makeBehavior({ AlbedoMap: 'late-albedo' });
  globalThis.gdjs.__textureMaps3D.sync(mapBehavior, mapped.object, mappedGame);
  const contributorMap = mapped.mesh.material.map;
  check('Texture Maps assigns a late map before Core filters it',
    contributorMap && contributorMap.anisotropy === 1 && contributorMap.minFilter === THREE.LinearFilter);
  M3.tick(mapped.behavior, mapped.object, { getGame: () => mappedGame });
  check('Core gives the late Texture Maps map 16x anisotropy and mipmaps',
    contributorMap.anisotropy === 16 && contributorMap.minFilter === THREE.LinearMipmapLinearFilter);
  check('Core uploads the filtered Texture Maps map', contributorMap.needsUpdate === true);
}

console.log('\n36. MaterialRetroPSX3D sub-extension — Retro PSX & Pixelation');
{
  const RETRO = globalThis.gdjs.__retroPSXMaterial3D;
  check('gdjs.__retroPSXMaterial3D is loaded', !!RETRO);

  // 1. Presets resolution
  const psxBh = makeBehavior({ Preset: 'Authentic PSX' });
  const psxParams = RETRO.read(psxBh);
  check('Retro Authentic PSX preset resolves pixelation on', psxParams.enablePixelation === true);
  check('Retro Authentic PSX preset resolves pixel resolution 32x32', psxParams.pixelResolutionX === 32 && psxParams.pixelResolutionY === 32);
  check('Retro Authentic PSX preset resolves affine warp on', psxParams.enableAffineWarp === true);
  check('Retro Authentic PSX preset resolves vertex snap 240', psxParams.vertexSnapResolution === 240);
  check('Retro Authentic PSX preset resolves 32 levels per channel', psxParams.colorBands === 32);
  check('Retro Authentic PSX preset resolves dither scale 2.0', psxParams.ditherScale === 2.0);
  check('Retro Authentic PSX preset resolves force nearest filter', psxParams.forceNearestFilter === true);

  const crunchyBh = makeBehavior({ Preset: 'Crunchy Pixel Art' });
  const crunchyParams = RETRO.read(crunchyBh);
  check('Retro Crunchy Pixel Art preset resolves pixel resolution 24x24', crunchyParams.pixelResolutionX === 24 && crunchyParams.pixelResolutionY === 24);
  check('Retro Crunchy Pixel Art preset resolves affine warp off', crunchyParams.enableAffineWarp === false);
  check('Retro Crunchy Pixel Art preset resolves color bands 12', crunchyParams.colorBands === 12);
  check('Retro Crunchy Pixel Art preset resolves dither scale 2.0', crunchyParams.ditherScale === 2.0);

  const retroPackage = JSON.parse(fs.readFileSync(path.join(here, 'sub_extensions',
    'MaterialRetroPSX3D', 'MaterialRetroPSX3D.json'), 'utf8'));
  const retroDefaults = Object.fromEntries(retroPackage.eventsBasedBehaviors[0]
    .propertyDescriptors.map(p => [p.name, p.type === 'Boolean' ? p.value === 'true' :
      p.type === 'Number' ? Number(p.value) : p.value]));
  const realPresetBh = makeBehavior({ ...retroDefaults, Preset: 'Crunchy Pixel Art' });
  const realPreset = RETRO.read(realPresetBh);
  check('Preset wins over actual editor getters', realPreset.pixelResolutionX === 24 &&
    realPreset.enableAffineWarp === false && realPreset.enableVertexSnap === false);
  RETRO.useCustom(realPresetBh);
  realPresetBh._setColorBands(20);
  const copiedCustom = RETRO.read(realPresetBh);
  check('Editing a preset copies its remaining settings into Custom', realPresetBh._getPreset() === 'Custom' &&
    copiedCustom.pixelResolutionX === 24 && copiedCustom.enableAffineWarp === false && copiedCustom.colorBands === 20);
  const retroFunctions = retroPackage.eventsBasedBehaviors[0].eventsFunctions;
  check('Pixel mode and world density have event setters',
    retroFunctions.some(f => f.name === 'SetPixelMode') && retroFunctions.some(f => f.name === 'SetWorldTexelDensity'));

  // 2. Target attachment & nearest filtering enforcement
  const testTex = new StubTexture();
  testTex.magFilter = THREE.LinearFilter;
  testTex.minFilter = THREE.LinearFilter;
  const retroMat = new MeshStandardMaterial();
  retroMat.map = testTex;

  const retroSetup = setup({}, retroMat);
  M3.applyToBehavior(retroSetup.behavior, retroSetup.object, retroSetup.game);

  const eventBh = makeBehavior({ ...retroDefaults, Preset: 'Crunchy Pixel Art' });
  retroSetup.object.getBehavior = () => eventBh;
  let eventValue = 20;
  const eventContext = {
    getObjects: () => [retroSetup.object], getBehaviorName: () => 'RetroPSXMaterial3D',
    getArgument: () => eventValue
  };
  new Function('runtimeScene', 'eventsFunctionContext',
    retroFunctions.find(f => f.name === 'SetColorBands').events[0].inlineCode)(null, eventContext);
  check('Event setter copies the active preset before changing one field',
    eventBh._getPreset() === 'Custom' && RETRO.read(eventBh).pixelResolutionX === 24 &&
    RETRO.read(eventBh).enableAffineWarp === false && RETRO.read(eventBh).colorBands === 20);
  eventValue = 'World Space Density';
  new Function('runtimeScene', 'eventsFunctionContext',
    retroFunctions.find(f => f.name === 'SetPixelMode').events[0].inlineCode)(null, eventContext);
  check('Pixel mode event action accepts World Space Density', RETRO.read(eventBh).pixelMode === eventValue);
  RETRO.dispose(eventBh);

  const retroBehavior = makeBehavior({
    Preset: 'Custom',
    EnablePixelation: true,
    PixelResolutionX: 32,
    PixelResolutionY: 32,
    ForceNearestFilter: true,
    EnableAffineWarp: true,
    AffineIntensity: 1.0,
    EnableVertexSnap: true,
    VertexSnapResolution: 240,
    ColorBands: 16,
    DitherStrength: 1.2,
    DitherScale: 2.0,
    TargetMode: 'All materials'
  });

  const syncOk = RETRO.sync(retroBehavior, retroSetup.object);
  check('RetroPSX syncs successfully with MaterialCore3D object', syncOk === true);
  check('RetroPSX state is Ready', RETRO.stateOf(retroBehavior).state === 'Ready');

  const liveMat = retroSetup.mesh.material;
  check('RetroPSX state attached to material', !!liveMat.__m3dRetroPSX);
  check('RetroPSX uniforms created on material', !!liveMat.__m3dRetroPSX.uniforms);
  check('RetroPSX vertex snap uniform is a 320x240 grid',
    liveMat.__m3dRetroPSX.uniforms.uM3DVertexSnap.value.x === 320 &&
    liveMat.__m3dRetroPSX.uniforms.uM3DVertexSnap.value.y === 240);
  check('RetroPSX pixel res uniform set to (32, 32)',
    liveMat.__m3dRetroPSX.uniforms.uM3DPixelRes.value.x === 32 && liveMat.__m3dRetroPSX.uniforms.uM3DPixelRes.value.y === 32);
  check('RetroPSX color bands uniform set to 16', liveMat.__m3dRetroPSX.uniforms.uM3DColorBands.value === 16);
  check('RetroPSX dither scale uniform set to 2.0', liveMat.__m3dRetroPSX.uniforms.uM3DDitherScale.value === 2.0);

  // Check Nearest filtering
  check('ForceNearestFilter switches texture magFilter to NearestFilter', liveMat.map.magFilter === THREE.NearestFilter);
  check('ForceNearestFilter switches texture minFilter to NearestFilter', liveMat.map.minFilter === THREE.NearestFilter);
  check('Texture flagged for update after filtering change', liveMat.map.needsUpdate === true);
  check('RetroPSX filters a private texture clone', liveMat.map !== testTex &&
    testTex.magFilter === THREE.LinearFilter && testTex.minFilter === THREE.LinearMipmapLinearFilter);
  const filteredMap = liveMat.map;
  liveMat.needsUpdate = false;
  retroBehavior._setDitherStrength(1.5);
  RETRO.sync(retroBehavior, retroSetup.object);
  check('Uniform-only adjustment keeps texture clone and compiled material',
    liveMat.map === filteredMap && liveMat.needsUpdate === false &&
    liveMat.__m3dRetroPSX.uniforms.uM3DDitherStrength.value === 1.5);

  // 3. ShaderChain integration
  check('Material has ShaderChain installed', typeof liveMat.onBeforeCompile === 'function');
  const chain = globalThis.gdjs.__m3dShaderChain;
  check('ShaderChain has retro-psx injector registered', chain.registeredIds().includes('retro-psx'));

  const activeInjectors = chain.activeFor(liveMat);
  check('retro-psx injector is active for patched material', activeInjectors.some(inj => inj.id === 'retro-psx'));

  // Test shader injection execution
  const dummyShader = {
    uniforms: {},
    vertexShader: '#include <common>\n#include <project_vertex>',
    fragmentShader: '#include <common>\n#include <map_fragment>\n#include <dithering_fragment>'
  };
  const retroInj = activeInjectors.find(inj => inj.id === 'retro-psx');
  retroInj.inject(dummyShader, liveMat);
  check('Shader injection adds vertex snap to vertexShader', dummyShader.vertexShader.includes('uM3DVertexSnap'));
  check('Shader injection adds affine coords to vertexShader', dummyShader.vertexShader.includes('vM3DAffineUv'));
  check('Shader injection adds Bayer dithering to fragmentShader', dummyShader.fragmentShader.includes('m3dBayer4x4'));
  check('Shader injection uses scaled dither coordinates', dummyShader.fragmentShader.includes('m3dDitherCoord'));
  check('Shader injection replaces map_fragment with retro UV mapping', dummyShader.fragmentShader.includes('m3dRetroMapUv'));
  check('Affine coordinates follow transformed map UVs', dummyShader.vertexShader.includes('vM3DAffineUv = vMapUv'));
  check('World density derives UV grid from meters per UV unit',
    dummyShader.fragmentShader.includes('metersPerU') && dummyShader.fragmentShader.includes('dFdx(vM3DViewPos)'));
  check('32 color levels use a 31-step denominator', dummyShader.fragmentShader.includes('uM3DColorBands - 1.0'));

  // 4. Detach & Filter Restoration
  RETRO.dispose(retroBehavior);
  check('Disposing RetroPSX detaches state from material', !liveMat.__m3dRetroPSX);
  check('Disposing restores texture magFilter to original LinearFilter', liveMat.map.magFilter === THREE.LinearFilter);
  check('Disposing restores texture minFilter to Core-managed LinearMipmapLinearFilter', liveMat.map.minFilter === THREE.LinearMipmapLinearFilter);
  check('Disposing rebinds the original texture', liveMat.map === testTex);

  // 5. Standalone Cube3D mesh support (without MaterialCore3D)
  const cubeFaces = [0,1,2,3,4,5].map(() => {
    const m = new MeshStandardMaterial();
    m.map = new StubTexture();
    m.map.magFilter = THREE.LinearFilter;
    m.map.minFilter = THREE.LinearFilter;
    return m;
  });
  const standaloneMesh = { isMesh: true, material: cubeFaces, uuid: 'standalone_cube_1' };
  const standaloneObj = { get3DRendererObject: () => standaloneMesh, hasBehavior: () => false };
  const standaloneBh = makeBehavior({ Preset: 'Authentic PSX' });
  const standaloneSync = RETRO.sync(standaloneBh, standaloneObj);
  check('Standalone: RetroPSX syncs on 6-sided Cube3D mesh without Core', standaloneSync === true);
  check('Standalone: state is Ready', RETRO.stateOf(standaloneBh).state === 'Ready');
  check('Standalone: all 6 faces receive NearestFilter', standaloneMesh.material.every(m => m.map.magFilter === THREE.NearestFilter));
  check('Standalone: all 6 faces have ShaderChain installed', standaloneMesh.material.every(m => typeof m.onBeforeCompile === 'function'));
  check('Standalone: all 6 faces have retroPSX attached', standaloneMesh.material.every(m => !!m.__m3dRetroPSX));
  RETRO.dispose(standaloneBh);
  check('Standalone: disposing restores texture filters on all faces', standaloneMesh.material.every(m => m.map.magFilter === THREE.LinearFilter));

  // Shared source, changing target, and a map arriving after the first sync.
  const sharedTexture = new StubTexture();
  const targetFaces = [0, 1].map(() => { const m = new MeshStandardMaterial(); m.map = sharedTexture; return m; });
  const targetMesh = makeMesh('TargetCube', targetFaces);
  const targetObject = { get3DRendererObject: () => targetMesh, hasBehavior: () => false };
  const targetBh = makeBehavior({ ...retroDefaults, Preset: 'Authentic PSX',
    TargetMode: 'Material index', MaterialIndex: 0 });
  RETRO.sync(targetBh, targetObject);
  const oldTarget = targetMesh.material[0], untargeted = targetMesh.material[1];
  check('Nearest filter leaves an untargeted shared texture unchanged',
    oldTarget.map !== sharedTexture && untargeted.map === sharedTexture &&
    sharedTexture.magFilter === THREE.LinearFilter);
  targetBh._setMaterialIndex(1);
  RETRO.sync(targetBh, targetObject);
  const newTarget = targetMesh.material[1];
  check('Changing targets removes PSX state and map clone from the previous slot',
    !oldTarget.__m3dRetroPSX && oldTarget.map === sharedTexture &&
    !!newTarget.__m3dRetroPSX && newTarget.map !== sharedTexture);
  const nearestClone = newTarget.map;
  RETRO.useCustom(targetBh);
  targetBh._setForceNearestFilter(false);
  RETRO.sync(targetBh, targetObject);
  check('Turning nearest filtering off restores source without disabling other PSX effects',
    newTarget.map === sharedTexture && nearestClone.disposed &&
    newTarget.__m3dRetroPSX.uniforms.uM3DEnablePixelate.value === 1);
  targetBh._setForceNearestFilter(true);
  RETRO.sync(targetBh, targetObject);
  check('Turning nearest filtering back on creates a new private clone',
    newTarget.map !== sharedTexture && newTarget.map.minFilter === THREE.NearestFilter);
  const lateTexture = new StubTexture(), priorClone = newTarget.map;
  newTarget.map = lateTexture;
  RETRO.tick(targetBh, targetObject, 0.016);
  check('Late replacement map gets its own nearest-filtered clone',
    newTarget.map !== lateTexture && newTarget.map.minFilter === THREE.NearestFilter && priorClone.disposed);
  RETRO.dispose(targetBh);
  check('Disposal restores the late replacement and leaves shared source untouched',
    newTarget.map === lateTexture && lateTexture.magFilter === THREE.LinearFilter &&
    sharedTexture.magFilter === THREE.LinearFilter && !oldTarget.__m3dRetroPSX);

  // Animated Material installs a per-object clone and moves its UVs every frame.
  RETRO.sync(targetBh, targetObject);
  const psxCloneBeforeAnimation = newTarget.map;
  newTarget.__m3dAnimatedOriginalMaps = { map: psxCloneBeforeAnimation };
  const animatedClone = psxCloneBeforeAnimation.clone();
  newTarget.map = animatedClone;
  RETRO.tick(targetBh, targetObject, 0.016);
  check('Late Animated Material clone stays bound and follows UV animation',
    newTarget.map === animatedClone && animatedClone.minFilter === THREE.NearestFilter &&
    newTarget.__m3dAnimatedOriginalMaps.map === lateTexture && psxCloneBeforeAnimation.disposed);
  animatedClone.offset.set(0.25, 0.5);
  check('Animated Material can still move the nearest-filtered texture',
    newTarget.map.offset.x === 0.25 && newTarget.map.offset.y === 0.5);
  RETRO.dispose(targetBh);
  check('PSX disposal restores the Animated Material filter and source pointer',
    newTarget.map === animatedClone && animatedClone.minFilter === THREE.LinearFilter &&
    newTarget.__m3dAnimatedOriginalMaps.map === lateTexture);
  delete newTarget.__m3dAnimatedOriginalMaps;

  const animatedSource = new StubTexture();
  const animatedMat = new MeshStandardMaterial();
  animatedMat.map = animatedSource;
  const animatedSetup = setup({}, animatedMat);
  M3.applyToBehavior(animatedSetup.behavior, animatedSetup.object, animatedSetup.game);
  const psxWithAnimation = makeBehavior({ ...retroDefaults });
  RETRO.sync(psxWithAnimation, animatedSetup.object);
  const animatedBh = makeBehavior({ ...DEFAULTS, EnableScroll: true, ScrollSpeedX: 0.5 });
  const ANIMATED = globalThis.gdjs.__animatedMaterial3D;
  ANIMATED.sync(animatedBh, animatedSetup.object);
  RETRO.tick(psxWithAnimation, animatedSetup.object, 0.016);
  const animatedLiveMat = animatedSetup.mesh.material, movingMap = animatedLiveMat.map;
  ANIMATED.tick(animatedBh, animatedSetup.object, 0.5);
  check('Real Animated Material scrolling moves PSX-filtered map',
    animatedLiveMat.map === movingMap && movingMap.minFilter === THREE.NearestFilter &&
    movingMap.offset.x === 0.25);
  RETRO.dispose(psxWithAnimation);
  check('PSX releases real Animated Material texture without disposing it',
    animatedLiveMat.map === movingMap && movingMap.minFilter === THREE.LinearMipmapLinearFilter &&
    !movingMap.disposed);
  ANIMATED.dispose(animatedBh);

  const rebuildSource = new StubTexture(), rebuildMat = new MeshStandardMaterial();
  rebuildMat.map = rebuildSource;
  const rebuildSetup = setup({}, rebuildMat);
  M3.applyToBehavior(rebuildSetup.behavior, rebuildSetup.object, rebuildSetup.game);
  const rebuildPsx = makeBehavior({ ...retroDefaults });
  RETRO.sync(rebuildPsx, rebuildSetup.object);
  const previousMaterial = rebuildSetup.mesh.material;
  M3.reapply(rebuildSetup.behavior, rebuildSetup.object, rebuildSetup.game);
  RETRO.tick(rebuildPsx, rebuildSetup.object, 0.016);
  check('Core material rebuild reattaches PSX and releases previous generation',
    rebuildSetup.mesh.material !== previousMaterial &&
    !!rebuildSetup.mesh.material.__m3dRetroPSX && !previousMaterial.__m3dRetroPSX);
  RETRO.dispose(rebuildPsx);

  // 6. Hot-path guard
  const hotMat = new MeshStandardMaterial();
  const hotSetup = setup({}, hotMat);
  M3.applyToBehavior(hotSetup.behavior, hotSetup.object, hotSetup.game);
  const hotBh = makeBehavior({ Preset: 'Authentic PSX' });
  RETRO.sync(hotBh, hotSetup.object);
  for (let i = 0; i < 1000; i++) {
    RETRO.tick(hotBh, hotSetup.object, 0.016);
  }
  check('RetroPSX performs 1000 unchanged ticks cleanly without error', RETRO.stateOf(hotBh).state === 'Ready');
  RETRO.dispose(hotBh);
}

/* ------------------------------------------------------------------ 37. MaterialEmissivePulse3D sub-extension */
{
  console.log('\n37. MaterialEmissivePulse3D sub-extension — Animated Emissive Glow');
  const PULSE = globalThis.gdjs.__emissivePulseMaterial3D;
  check('gdjs.__emissivePulseMaterial3D is loaded', !!PULSE);

  const pulseDefaults = {
    Enabled: true,
    Waveform: 'Sine',
    Frequency: 1.5,
    MinIntensity: 0.1,
    MaxIntensity: 3.0,
    ColorTint: '255;255;255',
    TargetMode: 'All materials',
    MaterialIndex: 0,
    MaterialName: '',
    MeshName: ''
  };

  const bh = makeBehavior(pulseDefaults);
  const p = PULSE.read(bh);
  check('EmissivePulse read returns enabled true', p.enabled === true);
  check('EmissivePulse read returns Sine waveform', p.waveform === 'Sine');
  check('EmissivePulse read returns frequency 1.5', p.frequency === 1.5);
  check('EmissivePulse read returns minIntensity 0.1', p.minIntensity === 0.1);
  check('EmissivePulse read returns maxIntensity 3.0', p.maxIntensity === 3.0);
  check('EmissivePulse read returns ColorTint 255;255;255', p.colorTint === '255;255;255');

  // Waveform evaluations
  const sineMid = PULSE.evaluateWaveform('Sine', 0.0, 1.0, 0);
  const sinePeak = PULSE.evaluateWaveform('Sine', 0.25, 1.0, 0);
  const sineTrough = PULSE.evaluateWaveform('Sine', 0.75, 1.0, 0);
  check('Sine waveform reaches mid at t=0', Math.abs(sineMid - 0.5) < 1e-4);
  check('Sine waveform reaches peak (1.0) at quarter cycle', Math.abs(sinePeak - 1.0) < 1e-4);
  check('Sine waveform reaches trough (0.0) at three-quarter cycle', Math.abs(sineTrough - 0.0) < 1e-4);

  const hbRest = PULSE.evaluateWaveform('Heartbeat', 0.8, 1.0, 0);
  const hbBeat1 = PULSE.evaluateWaveform('Heartbeat', 0.08, 1.0, 0);
  check('Heartbeat waveform rests at end of cycle', hbRest < 0.05);
  check('Heartbeat waveform spikes at primary systolic peak', hbBeat1 > 0.95);

  const strobeOn = PULSE.evaluateWaveform('Strobe', 0.05, 1.0, 0);
  const strobeOff = PULSE.evaluateWaveform('Strobe', 0.5, 1.0, 0);
  check('Strobe is on early in cycle', strobeOn === 1.0);
  check('Strobe is off later in cycle', strobeOff === 0.0);

  // Sync with Core
  const mat = new MeshStandardMaterial();
  mat.emissive.setRGB(0.2, 0.1, 0.0);
  const setupRes = setup({}, mat);
  M3.applyToBehavior(setupRes.behavior, setupRes.object, setupRes.game);

  const pulseBh = makeBehavior({ ...pulseDefaults });
  PULSE.sync(pulseBh, setupRes.object);

  check('Pulse syncs successfully with MaterialCore3D object', PULSE.stateOf(pulseBh).state === 'Ready');
  const liveMat = setupRes.mesh.material;
  check('Material has __m3dEmissivePulse attached', !!liveMat.__m3dEmissivePulse);
  check('Material has uM3DPulseIntensity uniform', !!liveMat.__m3dEmissivePulse.uniforms.uM3DPulseIntensity);
  check('Material has uM3DPulseColor uniform', !!liveMat.__m3dEmissivePulse.uniforms.uM3DPulseColor);
  check('Color uniform defaults to (1, 1, 1)',
    liveMat.__m3dEmissivePulse.uniforms.uM3DPulseColor.value.r === 1 &&
    liveMat.__m3dEmissivePulse.uniforms.uM3DPulseColor.value.g === 1 &&
    liveMat.__m3dEmissivePulse.uniforms.uM3DPulseColor.value.b === 1);

  // ShaderChain verification
  const chain = globalThis.gdjs.__m3dShaderChain;
  check('Material has ShaderChain installed', chain.isInstalled(liveMat));
  check('ShaderChain has emissive-pulse injector registered', chain.registeredIds().includes('emissive-pulse'));

  const fakeShader = {
    uniforms: {},
    fragmentShader: '#include <emissivemap_fragment>\nvoid main(){}'
  };
  liveMat.needsUpdate = false;
  liveMat.onBeforeCompile(fakeShader);

  check('Shader injection declares uM3DPulseColor & uM3DPulseIntensity',
    fakeShader.fragmentShader.includes('uniform vec3 uM3DPulseColor;') &&
    fakeShader.fragmentShader.includes('uniform float uM3DPulseIntensity;'));
  check('Shader injection adds to totalEmissiveRadiance without overwriting',
    fakeShader.fragmentShader.includes('totalEmissiveRadiance += uM3DPulseColor * uM3DPulseIntensity;'));

  // Zero-recompile uniform animation
  liveMat.needsUpdate = false;
  PULSE.tick(pulseBh, setupRes.object, 0.25 / 1.5); // tick to peak
  check('Tick updates intensity uniform', liveMat.__m3dEmissivePulse.uniforms.uM3DPulseIntensity.value > 2.5);
  check('Tick updates without flagging material needsUpdate (zero recompile)', liveMat.needsUpdate === false);

  // Disable pulse sets intensity to 0
  pulseBh._setEnabled = (v) => { pulseBh._getEnabled = () => !!v; };
  pulseBh._setEnabled(false);
  PULSE.sync(pulseBh, setupRes.object);
  PULSE.tick(pulseBh, setupRes.object, 0.016);
  check('Disabled pulse drives intensity to 0.0', liveMat.__m3dEmissivePulse.uniforms.uM3DPulseIntensity.value === 0.0);

  // Re-enable and test color tint
  pulseBh._setEnabled(true);
  pulseBh._setColorTint = (v) => { pulseBh._getColorTint = () => String(v); };
  pulseBh._setColorTint('255;100;50');
  PULSE.sync(pulseBh, setupRes.object);
  check('Color tint updates uniform R to 1.0', liveMat.__m3dEmissivePulse.uniforms.uM3DPulseColor.value.r === 1.0);
  check('Color tint updates uniform G to ~0.392', Math.abs(liveMat.__m3dEmissivePulse.uniforms.uM3DPulseColor.value.g - 100/255) < 1e-3);
  check('Color tint updates uniform B to ~0.196', Math.abs(liveMat.__m3dEmissivePulse.uniforms.uM3DPulseColor.value.b - 50/255) < 1e-3);

  // Standalone mode on multi-slot mesh
  const slot0Mat = new MeshStandardMaterial();
  const slot1Mat = new MeshPhysicalMaterial();
  const multiMesh = makeMesh('MultiMesh', [slot0Mat, slot1Mat]);
  const standaloneRoot = { traverse: (fn) => fn(multiMesh) };
  const standaloneObj = { get3DRendererObject: () => standaloneRoot, hasBehavior: () => false };

  const targetedBh = makeBehavior({
    ...pulseDefaults,
    TargetMode: 'Material index',
    MaterialIndex: 1
  });

  PULSE.sync(targetedBh, standaloneObj);
  check('Targeted slot 1 has emissive pulse', !!multiMesh.material[1].__m3dEmissivePulse);
  check('Untargeted slot 0 does not have emissive pulse', !multiMesh.material[0].__m3dEmissivePulse);

  // Clean disposal
  PULSE.dispose(pulseBh);
  check('Disposing clears pulse state', !liveMat.__m3dEmissivePulse);
  check('Disposing sets state to Uninitialized', PULSE.stateOf(pulseBh).state === 'Uninitialized');
  PULSE.dispose(targetedBh);
}

console.log('\n38. MaterialRimGlow3D sub-extension — Fresnel Rim Glow');
{
  const RIM = globalThis.gdjs.__rimGlowMaterial3D;
  check('gdjs.__rimGlowMaterial3D is loaded', !!RIM);

  const rimDefaults = {
    Enabled: true,
    GlowColor: '180;20;255',
    Intensity: 2.5,
    Power: 4.0,
    TargetMode: 'All materials',
    MaterialIndex: 0,
    MaterialName: '',
    MeshName: ''
  };

  const bh = makeBehavior(rimDefaults);
  const p = RIM.read(bh);
  check('RimGlow read returns enabled true', p.enabled === true);
  check('RimGlow read returns glowColor 180;20;255', p.glowColor === '180;20;255');
  check('RimGlow read returns intensity 2.5', p.intensity === 2.5);
  check('RimGlow read returns power 4.0', p.power === 4.0);

  // Sync with Core
  const mat = new MeshStandardMaterial();
  const setupRes = setup({}, mat);
  M3.applyToBehavior(setupRes.behavior, setupRes.object, setupRes.game);

  const rimBh = makeBehavior({ ...rimDefaults });
  RIM.sync(rimBh, setupRes.object);

  check('RimGlow syncs successfully with MaterialCore3D object', RIM.stateOf(rimBh).state === 'Ready');
  const liveMat = setupRes.mesh.material;
  check('Material has __m3dRimGlow attached', !!liveMat.__m3dRimGlow);
  check('Material has uM3DRimColor uniform', !!liveMat.__m3dRimGlow.uniforms.uM3DRimColor);
  check('Material has uM3DRimIntensity uniform', !!liveMat.__m3dRimGlow.uniforms.uM3DRimIntensity);
  check('Material has uM3DRimPower uniform', !!liveMat.__m3dRimGlow.uniforms.uM3DRimPower);
  check('Uniform color parses correctly (~0.706, ~0.078, 1.0)',
    Math.abs(liveMat.__m3dRimGlow.uniforms.uM3DRimColor.value.r - 180 / 255) < 1e-3 &&
    Math.abs(liveMat.__m3dRimGlow.uniforms.uM3DRimColor.value.g - 20 / 255) < 1e-3 &&
    Math.abs(liveMat.__m3dRimGlow.uniforms.uM3DRimColor.value.b - 1.0) < 1e-3);

  // ShaderChain verification
  const chain = globalThis.gdjs.__m3dShaderChain;
  check('Material has ShaderChain installed', chain.isInstalled(liveMat));
  check('ShaderChain has rim-glow injector registered', chain.registeredIds().includes('rim-glow'));

  const fakeShader = {
    uniforms: {},
    vertexShader: '#include <project_vertex>\nvoid main(){}',
    fragmentShader: '#include <emissivemap_fragment>\nvoid main(){}'
  };
  liveMat.needsUpdate = false;
  liveMat.onBeforeCompile(fakeShader);

  check('Shader injection declares uM3DRimColor, uM3DRimIntensity, uM3DRimPower',
    fakeShader.fragmentShader.includes('uniform vec3 uM3DRimColor;') &&
    fakeShader.fragmentShader.includes('uniform float uM3DRimIntensity;') &&
    fakeShader.fragmentShader.includes('uniform float uM3DRimPower;'));
  check('Shader injection calculates Fresnel rim and adds to totalEmissiveRadiance',
    fakeShader.fragmentShader.includes('totalEmissiveRadiance += uM3DRimColor * (_m3dRim * uM3DRimIntensity);'));

  // Fallback dithering_fragment test
  const fallbackShader = {
    uniforms: {},
    vertexShader: 'void main(){}',
    fragmentShader: '#include <dithering_fragment>\nvoid main(){}'
  };
  liveMat.onBeforeCompile(fallbackShader);
  check('Shader injection falls back to dithering_fragment when emissivemap is missing',
    fallbackShader.fragmentShader.includes('gl_FragColor.rgb += uM3DRimColor * (_m3dRim * uM3DRimIntensity);'));

  // Zero-recompile uniform animation
  liveMat.needsUpdate = false;
  rimBh._setIntensity(4.0);
  rimBh._setPower(5.5);
  RIM.tick(rimBh, setupRes.object, 0.016);
  check('Tick updates intensity uniform to 4.0', liveMat.__m3dRimGlow.uniforms.uM3DRimIntensity.value === 4.0);
  check('Tick updates power uniform to 5.5', liveMat.__m3dRimGlow.uniforms.uM3DRimPower.value === 5.5);
  check('Tick updates without flagging material needsUpdate (zero recompile)', liveMat.needsUpdate === false);

  // Disabling drives intensity to 0.0 with zero recompile
  rimBh._setEnabled(false);
  RIM.sync(rimBh, setupRes.object);
  RIM.tick(rimBh, setupRes.object, 0.016);
  check('Disabled rim glow drives intensity to 0.0', liveMat.__m3dRimGlow.uniforms.uM3DRimIntensity.value === 0.0);

  // Standalone mode on multi-slot mesh
  const slot0Mat = new MeshStandardMaterial();
  const slot1Mat = new MeshStandardMaterial();
  const multiMesh = makeMesh('MultiMesh', [slot0Mat, slot1Mat]);
  const standaloneRoot = { traverse: (fn) => fn(multiMesh) };
  const standaloneObj = { get3DRendererObject: () => standaloneRoot, hasBehavior: () => false };

  const targetedBh = makeBehavior({
    ...rimDefaults,
    TargetMode: 'Material index',
    MaterialIndex: 0
  });
  RIM.sync(targetedBh, standaloneObj);
  check('Targeted slot 0 has rim glow', !!multiMesh.material[0].__m3dRimGlow);
  check('Untargeted slot 1 does not have rim glow', !multiMesh.material[1].__m3dRimGlow);

  // Clean disposal
  RIM.dispose(rimBh);
  check('Disposing clears rim glow state from material', !liveMat.__m3dRimGlow);
  check('Disposing sets state to Uninitialized', RIM.stateOf(rimBh).state === 'Uninitialized');
  RIM.dispose(targetedBh);
}

console.log('\n39. MaterialDissolve3D sub-extension — Procedural 3D Noise Dissolve');
{
  const DISSOLVE = globalThis.gdjs.__dissolveMaterial3D;
  check('gdjs.__dissolveMaterial3D is loaded', !!DISSOLVE);

  const dissolveDefaults = {
    Enabled: true,
    Threshold: 0.0,
    EdgeWidth: 0.06,
    EdgeColor: '255;80;10',
    EdgeGlow: 6.0,
    NoiseScale: 14.0,
    Seed: 42.0,
    TargetMode: 'All materials',
    MaterialIndex: 0,
    MaterialName: '',
    MeshName: ''
  };

  const bh = makeBehavior(dissolveDefaults);
  const p = DISSOLVE.read(bh);
  check('Dissolve read returns enabled true', p.enabled === true);
  check('Dissolve read returns threshold 0.0', p.threshold === 0.0);
  check('Dissolve read returns edgeWidth 0.06', p.edgeWidth === 0.06);
  check('Dissolve read returns edgeColor 255;80;10', p.edgeColor === '255;80;10');
  check('Dissolve read returns edgeGlow 6.0', p.edgeGlow === 6.0);
  check('Dissolve read returns noiseScale 14.0', p.noiseScale === 14.0);
  check('Dissolve read returns seed 42.0', p.seed === 42.0);

  // Sync with Core
  const mat = new MeshStandardMaterial();
  const setupRes = setup({}, mat);
  M3.applyToBehavior(setupRes.behavior, setupRes.object, setupRes.game);

  const dissolveBh = makeBehavior({ ...dissolveDefaults });
  DISSOLVE.sync(dissolveBh, setupRes.object);

  check('Dissolve syncs successfully with MaterialCore3D object', DISSOLVE.stateOf(dissolveBh).state === 'Ready');
  const liveMat = setupRes.mesh.material;
  check('Material has __m3dDissolve attached', !!liveMat.__m3dDissolve);
  check('Material has uM3DDissolveThreshold uniform', !!liveMat.__m3dDissolve.uniforms.uM3DDissolveThreshold);
  check('Material has uM3DDissolveEdgeWidth uniform', !!liveMat.__m3dDissolve.uniforms.uM3DDissolveEdgeWidth);
  check('Material has uM3DDissolveEdgeColor uniform', !!liveMat.__m3dDissolve.uniforms.uM3DDissolveEdgeColor);
  check('Material has uM3DDissolveEdgeGlow uniform', !!liveMat.__m3dDissolve.uniforms.uM3DDissolveEdgeGlow);
  check('Material has uM3DDissolveNoiseScale uniform', !!liveMat.__m3dDissolve.uniforms.uM3DDissolveNoiseScale);
  check('Material has uM3DDissolveSeed uniform', !!liveMat.__m3dDissolve.uniforms.uM3DDissolveSeed);

  check('Uniform edge color parses correctly (1.0, ~0.314, ~0.039)',
    Math.abs(liveMat.__m3dDissolve.uniforms.uM3DDissolveEdgeColor.value.r - 1.0) < 1e-3 &&
    Math.abs(liveMat.__m3dDissolve.uniforms.uM3DDissolveEdgeColor.value.g - 80 / 255) < 1e-3 &&
    Math.abs(liveMat.__m3dDissolve.uniforms.uM3DDissolveEdgeColor.value.b - 10 / 255) < 1e-3);

  // ShaderChain verification
  const chain = globalThis.gdjs.__m3dShaderChain;
  check('Material has ShaderChain installed', chain.isInstalled(liveMat));
  check('ShaderChain has dissolve injector registered', chain.registeredIds().includes('dissolve'));

  const fakeShader = {
    uniforms: {},
    vertexShader: '#include <project_vertex>\nvoid main(){}',
    fragmentShader: '#include <emissivemap_fragment>\nvoid main(){}'
  };
  liveMat.needsUpdate = false;
  liveMat.onBeforeCompile(fakeShader);

  check('Vertex shader receives varying vec3 vM3DDissolvePos',
    fakeShader.vertexShader.includes('varying vec3 vM3DDissolvePos;'));
  check('Vertex shader assigns vM3DDissolvePos = transformed before project_vertex',
    fakeShader.vertexShader.includes('vM3DDissolvePos = transformed;\n#include <project_vertex>'));
  check('Fragment shader receives varying vec3 vM3DDissolvePos and uniforms',
    fakeShader.fragmentShader.includes('varying vec3 vM3DDissolvePos;') &&
    fakeShader.fragmentShader.includes('uniform float uM3DDissolveThreshold;') &&
    fakeShader.fragmentShader.includes('uniform float uM3DDissolveEdgeWidth;') &&
    fakeShader.fragmentShader.includes('uniform vec3 uM3DDissolveEdgeColor;'));
  check('Fragment shader contains 3D FBM noise functions',
    fakeShader.fragmentShader.includes('_m3dDissolveFbm(vec3 p)'));
  check('Fragment shader injects discard and glowing edge on emissivemap_fragment',
    fakeShader.fragmentShader.includes('if (_dVal < uM3DDissolveThreshold) {\n    discard;\n  }') &&
    fakeShader.fragmentShader.includes('totalEmissiveRadiance += uM3DDissolveEdgeColor * (_edgeFactor * _edgeFactor * uM3DDissolveEdgeGlow);'));

  // Fallback dithering_fragment test
  const fallbackShader = {
    uniforms: {},
    vertexShader: '#include <begin_vertex>\nvoid main(){}',
    fragmentShader: '#include <dithering_fragment>\nvoid main(){}'
  };
  liveMat.onBeforeCompile(fallbackShader);
  check('Fallback vertex injection handles begin_vertex',
    fallbackShader.vertexShader.includes('vM3DDissolvePos = transformed;'));
  check('Fallback fragment injection handles dithering_fragment',
    fallbackShader.fragmentShader.includes('gl_FragColor.rgb += uM3DDissolveEdgeColor * (_edgeFactor * _edgeFactor * uM3DDissolveEdgeGlow);'));

  // Zero-recompile uniform animation
  liveMat.needsUpdate = false;
  dissolveBh._setThreshold(0.75);
  dissolveBh._setEdgeGlow(10.0);
  DISSOLVE.tick(dissolveBh, setupRes.object, 0.016);
  check('Tick updates threshold uniform to 0.75', liveMat.__m3dDissolve.uniforms.uM3DDissolveThreshold.value === 0.75);
  check('Tick updates edge glow uniform to 10.0', liveMat.__m3dDissolve.uniforms.uM3DDissolveEdgeGlow.value === 10.0);
  check('Tick updates without flagging material needsUpdate (zero recompile)', liveMat.needsUpdate === false);

  // Standalone mode on multi-slot mesh
  const slot0Mat = new MeshStandardMaterial();
  const slot1Mat = new MeshStandardMaterial();
  const multiMesh = makeMesh('MultiMesh', [slot0Mat, slot1Mat]);
  const standaloneRoot = { traverse: (fn) => fn(multiMesh) };
  const standaloneObj = { get3DRendererObject: () => standaloneRoot, hasBehavior: () => false };

  const targetedBh = makeBehavior({
    ...dissolveDefaults,
    TargetMode: 'Material index',
    MaterialIndex: 1
  });
  DISSOLVE.sync(targetedBh, standaloneObj);
  check('Targeted slot 1 has dissolve', !!multiMesh.material[1].__m3dDissolve);
  check('Untargeted slot 0 does not have dissolve', !multiMesh.material[0].__m3dDissolve);

  // Clean disposal
  DISSOLVE.dispose(dissolveBh);
  check('Disposing clears dissolve state from material', !liveMat.__m3dDissolve);
  check('Disposing sets state to Uninitialized', DISSOLVE.stateOf(dissolveBh).state === 'Uninitialized');
  DISSOLVE.dispose(targetedBh);
}

console.log('\n40. Integration bug fixes: SpecularAA3D lifecycle & RetroPSX + PatternMaterial composition');
{
  // 1. SpecularAA3D tick and dispose
  const SAA = globalThis.gdjs.__specularAA3D;
  check('gdjs.__specularAA3D is loaded', !!SAA);
  check('SpecularAA3D has tick method', typeof SAA.tick === 'function');
  check('SpecularAA3D has dispose method', typeof SAA.dispose === 'function');

  const saaDefaults = {
    Enabled: true,
    IncludeGeometricCurvature: true,
    FilterWidth: 1.0,
    ClampThreshold: 0.1,
    TargetMode: 'All materials',
    MaterialIndex: 0,
    MaterialName: '',
    MeshName: ''
  };

  const matPhysical = new MeshPhysicalMaterial();
  const setupRes = setup({}, matPhysical);
  M3.applyToBehavior(setupRes.behavior, setupRes.object, setupRes.game);

  const saaBh = makeBehavior(saaDefaults);
  let tickThrew = false;
  try {
    SAA.tick(saaBh, setupRes.object);
  } catch (e) {
    tickThrew = true;
    console.error(e);
  }
  check('SpecularAA tick executes without throwing', !tickThrew);
  check('SpecularAA stores object reference on behavior', !!saaBh.__specaaObject);

  // Call dispose
  let disposeThrew = false;
  try {
    SAA.dispose(saaBh, setupRes.object);
  } catch (e) {
    disposeThrew = true;
    console.error(e);
  }
  check('SpecularAA dispose executes without throwing', !disposeThrew);
  check('SpecularAA clears object reference after dispose', saaBh.__specaaObject === null);

  // 2. RetroPSX + PatternMaterial composition
  const PSX = globalThis.gdjs.__retroPSXMaterial3D;
  const PATTERN = globalThis.gdjs.__patternMaterial3D;
  check('gdjs.__retroPSXMaterial3D is loaded', !!PSX);
  check('gdjs.__patternMaterial3D is loaded', !!PATTERN);

  const compMat = new MeshStandardMaterial();
  compMat.map = new StubTexture();
  const compSetup = setup({}, compMat);
  M3.applyToBehavior(compSetup.behavior, compSetup.object, compSetup.game);

  const psxBh = makeBehavior({
    PixelationPreset: 'Authentic PSX',
    TargetMode: 'All materials',
    MaterialIndex: 0, MaterialName: '', MeshName: ''
  });
  const patternBh = makeBehavior({
    Enabled: true,
    PatternType: 'Checkerboard',
    BlendMode: 'Multiply',
    ScaleX: 4.0, ScaleY: 4.0,
    ColorA: '255;255;255', ColorB: '0;0;0',
    TargetMode: 'All materials',
    MaterialIndex: 0, MaterialName: '', MeshName: ''
  });

  PSX.sync(psxBh, compSetup.object);
  PATTERN.sync(patternBh, compSetup.object);

  const liveCompMat = compSetup.mesh.material;
  const chain = globalThis.gdjs.__m3dShaderChain;
  check('Comp material has ShaderChain installed', chain.isInstalled(liveCompMat));

  const compShader = {
    uniforms: {},
    vertexShader: '#include <common>\n#include <uv_vertex>\n#include <project_vertex>\nvoid main(){}',
    fragmentShader: '#include <common>\n#include <map_fragment>\nvoid main(){}'
  };

  let compCompileThrew = false;
  try {
    liveCompMat.onBeforeCompile(compShader);
  } catch (e) {
    compCompileThrew = true;
    console.error(e);
  }

  check('RetroPSX + PatternMaterial compile together without throwing', !compCompileThrew);
  check('RetroPSX replaced map_fragment with diffuseColor *= sampledDiffuseColor',
    compShader.fragmentShader.includes('diffuseColor *= sampledDiffuseColor;'));
  check('PatternMaterial successfully attached to the rewritten anchor',
    compShader.fragmentShader.includes('m3dPatternResult'));

  PSX.dispose(psxBh);
  PATTERN.dispose(patternBh);
}

console.log('\n41. MaterialDistortion3D sub-extension — UV Coordinate Distortion');
{
  const DISTORTION = globalThis.gdjs.__distortionMaterial3D;
  check('gdjs.__distortionMaterial3D is loaded', !!DISTORTION);

  const distortionDefaults = {
    Enabled: true,
    DistortionType: 'Sine Wave',
    Speed: 2.0,
    Amplitude: 0.05,
    UvScaleX: 8.0,
    UvScaleY: 8.0,
    TargetMode: 'All materials',
    MaterialIndex: 0,
    MaterialName: '',
    MeshName: ''
  };

  const bh = makeBehavior(distortionDefaults);
  const p = DISTORTION.read(bh);
  check('Distortion read returns enabled true', p.enabled === true);
  check('Distortion read returns distortionType 0 (Sine)', p.distortionType === 0);
  check('Distortion read returns speed 2.0', p.speed === 2.0);
  check('Distortion read returns amplitude 0.05', p.amplitude === 0.05);
  check('Distortion read returns uvScaleX 8.0', p.uvScaleX === 8.0);
  check('Distortion read returns uvScaleY 8.0', p.uvScaleY === 8.0);

  // Sync with Core
  const mat = new MeshStandardMaterial();
  mat.map = new StubTexture();
  const setupRes = setup({}, mat);
  M3.applyToBehavior(setupRes.behavior, setupRes.object, setupRes.game);

  const distBh = makeBehavior({ ...distortionDefaults });
  DISTORTION.sync(distBh, setupRes.object);

  check('Distortion syncs successfully with MaterialCore3D object', DISTORTION.stateOf(distBh).state === 'Ready');
  const liveMat = setupRes.mesh.material;
  check('Material has __m3dDistortion attached', !!liveMat.__m3dDistortion);
  check('Material has uM3DDistortionType uniform', !!liveMat.__m3dDistortion.uniforms.uM3DDistortionType);
  check('Material has uM3DDistortionTime uniform', !!liveMat.__m3dDistortion.uniforms.uM3DDistortionTime);
  check('Material has uM3DDistortionAmplitude uniform', !!liveMat.__m3dDistortion.uniforms.uM3DDistortionAmplitude);
  check('Material has uM3DDistortionScale uniform', !!liveMat.__m3dDistortion.uniforms.uM3DDistortionScale);

  // ShaderChain verification
  const chain = globalThis.gdjs.__m3dShaderChain;
  check('Material has ShaderChain installed', chain.isInstalled(liveMat));
  check('ShaderChain has distortion injector registered', chain.registeredIds().includes('distortion'));

  const fakeShader = {
    uniforms: {},
    vertexShader: 'void main(){}',
    fragmentShader: '#include <map_fragment>\ntexture2D( map, vMapUv )\nvoid main(){}'
  };
  liveMat.needsUpdate = false;
  liveMat.onBeforeCompile(fakeShader);

  check('Shader injection declares distortion uniforms',
    fakeShader.fragmentShader.includes('uniform int uM3DDistortionType;') &&
    fakeShader.fragmentShader.includes('uniform float uM3DDistortionTime;') &&
    fakeShader.fragmentShader.includes('uniform float uM3DDistortionAmplitude;'));
  check('Shader injection replaces texture2D sample with _m3dDistortedUv',
    fakeShader.fragmentShader.includes('texture2D( map, _m3dDistortedUv )'));

  // Zero-recompile uniform animation
  liveMat.needsUpdate = false;
  distBh._setSpeed(4.0);
  distBh._setAmplitude(0.12);
  DISTORTION.tick(distBh, setupRes.object, 0.016);
  check('Tick updates amplitude uniform to 0.12', liveMat.__m3dDistortion.uniforms.uM3DDistortionAmplitude.value === 0.12);
  check('Tick increments time uniform', liveMat.__m3dDistortion.uniforms.uM3DDistortionTime.value > 0);
  check('Tick updates without flagging needsUpdate (zero recompile)', liveMat.needsUpdate === false);

  // Standalone mode on multi-slot mesh
  const slot0Mat = new MeshStandardMaterial();
  const slot1Mat = new MeshStandardMaterial();
  const multiMesh = makeMesh('MultiMesh', [slot0Mat, slot1Mat]);
  const standaloneRoot = { traverse: (fn) => fn(multiMesh) };
  const standaloneObj = { get3DRendererObject: () => standaloneRoot, hasBehavior: () => false };

  const targetedBh = makeBehavior({
    ...distortionDefaults,
    TargetMode: 'Material index',
    MaterialIndex: 1
  });
  DISTORTION.sync(targetedBh, standaloneObj);
  check('Targeted slot 1 has distortion', !!multiMesh.material[1].__m3dDistortion);
  check('Untargeted slot 0 does not have distortion', !multiMesh.material[0].__m3dDistortion);

  // Clean disposal
  DISTORTION.dispose(distBh);
  check('Disposing clears distortion state from material', !liveMat.__m3dDistortion);
  check('Disposing sets state to Uninitialized', DISTORTION.stateOf(distBh).state === 'Uninitialized');
  DISTORTION.dispose(targetedBh);
}

console.log('\n42. MaterialMatcap3D sub-extension — Spherical Environment Matcap Mapping');
{
  const MATCAP = globalThis.gdjs.__matcapMaterial3D;
  check('gdjs.__matcapMaterial3D is loaded', !!MATCAP);

  const matcapDefaults = {
    Enabled: true,
    MatcapTexture: '',
    BlendMode: 'Replace',
    Strength: 1.0,
    TargetMode: 'All materials',
    MaterialIndex: 0,
    MaterialName: '',
    MeshName: ''
  };

  const bh = makeBehavior(matcapDefaults);
  const p = MATCAP.read(bh);
  check('Matcap read returns enabled true', p.enabled === true);
  check('Matcap read returns matcapTexture ""', p.matcapTexture === '');
  check('Matcap read returns blendMode 0 (Replace)', p.blendMode === 0);
  check('Matcap read returns strength 1.0', p.strength === 1.0);

  // Sync with Core
  const mat = new MeshStandardMaterial();
  const setupRes = setup({}, mat);
  M3.applyToBehavior(setupRes.behavior, setupRes.object, setupRes.game);

  const matcapBh = makeBehavior({ ...matcapDefaults });
  MATCAP.sync(matcapBh, setupRes.object);

  check('Matcap syncs successfully with MaterialCore3D object', MATCAP.stateOf(matcapBh).state === 'Ready');
  const liveMat = setupRes.mesh.material;
  check('Material has __m3dMatcap attached', !!liveMat.__m3dMatcap);
  check('Material has uM3DMatcapMap uniform', !!liveMat.__m3dMatcap.uniforms.uM3DMatcapMap);
  check('Fallback procedural matcap texture assigned', !!liveMat.__m3dMatcap.uniforms.uM3DMatcapMap.value);
  check('Material has uM3DMatcapBlend uniform', !!liveMat.__m3dMatcap.uniforms.uM3DMatcapBlend);
  check('Material has uM3DMatcapStrength uniform', !!liveMat.__m3dMatcap.uniforms.uM3DMatcapStrength);

  // ShaderChain verification
  const chain = globalThis.gdjs.__m3dShaderChain;
  check('Material has ShaderChain installed', chain.isInstalled(liveMat));
  check('ShaderChain has matcap injector registered', chain.registeredIds().includes('matcap'));

  const fakeShader = {
    uniforms: {},
    vertexShader: 'void main(){}',
    fragmentShader: 'void main(){\n#include <normal_fragment_maps>\n}'
  };
  liveMat.needsUpdate = false;
  liveMat.onBeforeCompile(fakeShader);

  check('Shader injection declares matcap uniforms',
    fakeShader.fragmentShader.includes('uniform sampler2D uM3DMatcapMap;') &&
    fakeShader.fragmentShader.includes('uniform int uM3DMatcapBlend;') &&
    fakeShader.fragmentShader.includes('uniform float uM3DMatcapStrength;'));
  check('Shader injection samples view-space normal matcap uv',
    fakeShader.fragmentShader.includes('texture2D(uM3DMatcapMap, _m3dMatcapUv)'));

  // Zero-recompile uniform animation
  liveMat.needsUpdate = false;
  matcapBh._setStrength(0.75);
  matcapBh._setBlendMode('Multiply');
  MATCAP.tick(matcapBh, setupRes.object, 0.016);
  check('Tick updates strength uniform to 0.75', liveMat.__m3dMatcap.uniforms.uM3DMatcapStrength.value === 0.75);
  check('Tick updates blend mode uniform to 1 (Multiply)', liveMat.__m3dMatcap.uniforms.uM3DMatcapBlend.value === 1);
  check('Tick updates without flagging needsUpdate (zero recompile)', liveMat.needsUpdate === false);

  // Standalone mode on multi-slot mesh
  const slot0Mat = new MeshStandardMaterial();
  const slot1Mat = new MeshStandardMaterial();
  const multiMesh = makeMesh('MultiMesh', [slot0Mat, slot1Mat]);
  const standaloneRoot = { traverse: (fn) => fn(multiMesh) };
  const standaloneObj = { get3DRendererObject: () => standaloneRoot, hasBehavior: () => false };

  const targetedBh = makeBehavior({
    ...matcapDefaults,
    TargetMode: 'Material index',
    MaterialIndex: 0
  });
  MATCAP.sync(targetedBh, standaloneObj);
  check('Targeted slot 0 has matcap', !!multiMesh.material[0].__m3dMatcap);
  check('Untargeted slot 1 does not have matcap', !multiMesh.material[1].__m3dMatcap);

  // Clean disposal
  MATCAP.dispose(matcapBh);
  check('Disposing clears matcap state from material', !liveMat.__m3dMatcap);
  check('Disposing sets state to Uninitialized', MATCAP.stateOf(matcapBh).state === 'Uninitialized');
  MATCAP.dispose(targetedBh);
}

console.log('\n43. MaterialDecalDamage3D sub-extension — Procedural Surface Decal Damage & Weathering');
{
  const DAMAGE = globalThis.gdjs.__decalDamageMaterial3D;
  check('gdjs.__decalDamageMaterial3D is loaded', !!DAMAGE);

  const damageDefaults = {
    Enabled: true,
    DamageType: 'Blood',
    DamageAmount: 0.6,
    DamageColor: '180;10;10',
    RoughnessOffset: -0.2,
    MaskScale: 12.0,
    Seed: 7.0,
    TargetMode: 'All materials',
    MaterialIndex: 0,
    MaterialName: '',
    MeshName: ''
  };

  const bh = makeBehavior(damageDefaults);
  const p = DAMAGE.read(bh);
  check('Damage read returns enabled true', p.enabled === true);
  check('Damage read returns damageType "Blood"', p.damageType === 'Blood');
  check('Damage read returns damageAmount 0.6', p.damageAmount === 0.6);
  check('Damage read returns damageColor 180;10;10', p.damageColor === '180;10;10');
  check('Damage read returns roughnessOffset -0.2', p.roughnessOffset === -0.2);
  check('Damage read returns maskScale 12.0', p.maskScale === 12.0);
  check('Damage read returns seed 7.0', p.seed === 7.0);

  // Sync with Core
  const mat = new MeshStandardMaterial();
  const setupRes = setup({}, mat);
  M3.applyToBehavior(setupRes.behavior, setupRes.object, setupRes.game);

  const damageBh = makeBehavior({ ...damageDefaults });
  DAMAGE.sync(damageBh, setupRes.object);

  check('Damage syncs successfully with MaterialCore3D object', DAMAGE.stateOf(damageBh).state === 'Ready');
  const liveMat = setupRes.mesh.material;
  check('Material has __m3dDecalDamage attached', !!liveMat.__m3dDecalDamage);
  check('Material has uM3DDecalDamageAmount uniform', !!liveMat.__m3dDecalDamage.uniforms.uM3DDecalDamageAmount);
  check('Material has uM3DDecalDamageColor uniform', !!liveMat.__m3dDecalDamage.uniforms.uM3DDecalDamageColor);
  check('Material has uM3DDecalDamageRoughness uniform', !!liveMat.__m3dDecalDamage.uniforms.uM3DDecalDamageRoughness);
  check('Material has uM3DDecalDamageScale uniform', !!liveMat.__m3dDecalDamage.uniforms.uM3DDecalDamageScale);
  check('Material has uM3DDecalDamageSeed uniform', !!liveMat.__m3dDecalDamage.uniforms.uM3DDecalDamageSeed);

  // ShaderChain verification
  const chain = globalThis.gdjs.__m3dShaderChain;
  check('Material has ShaderChain installed', chain.isInstalled(liveMat));
  check('ShaderChain has decal-damage injector registered', chain.registeredIds().includes('decal-damage'));

  const fakeShader = {
    uniforms: {},
    vertexShader: '#include <project_vertex>\nvoid main(){}',
    fragmentShader: '#include <map_fragment>\n#include <roughnessmap_fragment>\nvoid main(){}'
  };
  liveMat.needsUpdate = false;
  liveMat.onBeforeCompile(fakeShader);

  check('Vertex shader receives vM3DDecalDamagePos declaration', fakeShader.vertexShader.includes('varying vec3 vM3DDecalDamagePos;'));
  check('Fragment shader receives 3D noise functions', fakeShader.fragmentShader.includes('float _m3dDecalDamageFbm(vec3 p)'));
  check('Fragment shader blends diffuse color with damage color',
    fakeShader.fragmentShader.includes('diffuseColor.rgb = mix(diffuseColor.rgb, uM3DDecalDamageColor, _m3dDecalDamageMask);'));
  check('Fragment shader modulates roughness',
    fakeShader.fragmentShader.includes('roughnessFactor = clamp(roughnessFactor + uM3DDecalDamageRoughness * _m3dDecalDamageMask, 0.04, 1.0);'));

  // Zero-recompile uniform animation
  liveMat.needsUpdate = false;
  damageBh._setDamageAmount(0.9);
  damageBh._setRoughnessOffset(0.3);
  DAMAGE.tick(damageBh, setupRes.object, 0.016);
  check('Tick updates amount uniform to 0.9', liveMat.__m3dDecalDamage.uniforms.uM3DDecalDamageAmount.value === 0.9);
  check('Tick updates roughness offset uniform to 0.3', liveMat.__m3dDecalDamage.uniforms.uM3DDecalDamageRoughness.value === 0.3);
  check('Tick updates without flagging needsUpdate (zero recompile)', liveMat.needsUpdate === false);

  // Standalone mode on multi-slot mesh
  const slot0Mat = new MeshStandardMaterial();
  const slot1Mat = new MeshStandardMaterial();
  const multiMesh = makeMesh('MultiMesh', [slot0Mat, slot1Mat]);
  const standaloneRoot = { traverse: (fn) => fn(multiMesh) };
  const standaloneObj = { get3DRendererObject: () => standaloneRoot, hasBehavior: () => false };

  const targetedBh = makeBehavior({
    ...damageDefaults,
    TargetMode: 'Material index',
    MaterialIndex: 1
  });
  DAMAGE.sync(targetedBh, standaloneObj);
  check('Targeted slot 1 has damage', !!multiMesh.material[1].__m3dDecalDamage);
  check('Untargeted slot 0 does not have damage', !multiMesh.material[0].__m3dDecalDamage);

  // Clean disposal
  DAMAGE.dispose(damageBh);
  check('Disposing clears damage state from material', !liveMat.__m3dDecalDamage);
  check('Disposing sets state to Uninitialized', DAMAGE.stateOf(damageBh).state === 'Uninitialized');
  DAMAGE.dispose(targetedBh);
}

console.log('\n44. MaterialTriplanar3D sub-extension — Triplanar Projection Mapping');
{
  const TRIPLANAR = globalThis.gdjs.__triplanarMaterial3D;
  check('gdjs.__triplanarMaterial3D is loaded', !!TRIPLANAR);

  const triplanarDefaults = {
    Enabled: true,
    TextureMap: '',
    TileScale: 2.0,
    BlendSharpness: 4.0,
    TargetMode: 'All materials',
    MaterialIndex: 0,
    MaterialName: '',
    MeshName: ''
  };

  const bh = makeBehavior(triplanarDefaults);
  const p = TRIPLANAR.read(bh);
  check('Triplanar read returns enabled true', p.enabled === true);
  check('Triplanar read returns textureMap ""', p.textureMap === '');
  check('Triplanar read returns tileScale 2.0', p.tileScale === 2.0);
  check('Triplanar read returns blendSharpness 4.0', p.blendSharpness === 4.0);

  // Sync with Core
  const mat = new MeshStandardMaterial();
  const setupRes = setup({}, mat);
  M3.applyToBehavior(setupRes.behavior, setupRes.object, setupRes.game);

  const triplanarBh = makeBehavior({ ...triplanarDefaults });
  TRIPLANAR.sync(triplanarBh, setupRes.object);

  check('Triplanar syncs successfully with MaterialCore3D object', TRIPLANAR.stateOf(triplanarBh).state === 'Ready');
  const liveMat = setupRes.mesh.material;
  check('Material has __m3dTriplanar attached', !!liveMat.__m3dTriplanar);
  check('Material has uM3DTriplanarMap uniform', !!liveMat.__m3dTriplanar.uniforms.uM3DTriplanarMap);
  check('Fallback procedural triplanar texture assigned', !!liveMat.__m3dTriplanar.uniforms.uM3DTriplanarMap.value);
  check('Material has uM3DTriplanarScale uniform', !!liveMat.__m3dTriplanar.uniforms.uM3DTriplanarScale);
  check('Material has uM3DTriplanarSharpness uniform', !!liveMat.__m3dTriplanar.uniforms.uM3DTriplanarSharpness);

  // ShaderChain verification
  const chain = globalThis.gdjs.__m3dShaderChain;
  check('Material has ShaderChain installed', chain.isInstalled(liveMat));
  check('ShaderChain has triplanar injector registered', chain.registeredIds().includes('triplanar'));

  const fakeShader = {
    uniforms: {},
    vertexShader: '#include <project_vertex>\nvoid main(){}',
    fragmentShader: '#include <map_fragment>\nvoid main(){}'
  };
  liveMat.needsUpdate = false;
  liveMat.onBeforeCompile(fakeShader);

  check('Vertex shader receives vM3DTriplanarPos declaration', fakeShader.vertexShader.includes('varying vec3 vM3DTriplanarPos;'));
  check('Fragment shader receives triplanar uniforms and blending',
    fakeShader.fragmentShader.includes('uniform sampler2D uM3DTriplanarMap;') &&
    fakeShader.fragmentShader.includes('uniform float uM3DTriplanarScale;') &&
    fakeShader.fragmentShader.includes('uniform float uM3DTriplanarSharpness;'));
  check('Fragment shader blends X, Y, and Z axis planar projections',
    fakeShader.fragmentShader.includes('_colX') &&
    fakeShader.fragmentShader.includes('_colY') &&
    fakeShader.fragmentShader.includes('_colZ') &&
    fakeShader.fragmentShader.includes('_triColor'));

  // Zero-recompile uniform animation
  liveMat.needsUpdate = false;
  triplanarBh._setTileScale(5.0);
  triplanarBh._setBlendSharpness(8.0);
  TRIPLANAR.tick(triplanarBh, setupRes.object, 0.016);
  check('Tick updates scale uniform to 5.0', liveMat.__m3dTriplanar.uniforms.uM3DTriplanarScale.value === 5.0);
  check('Tick updates sharpness uniform to 8.0', liveMat.__m3dTriplanar.uniforms.uM3DTriplanarSharpness.value === 8.0);
  check('Tick updates without flagging needsUpdate (zero recompile)', liveMat.needsUpdate === false);

  // Standalone mode on multi-slot mesh
  const slot0Mat = new MeshStandardMaterial();
  const slot1Mat = new MeshStandardMaterial();
  const multiMesh = makeMesh('MultiMesh', [slot0Mat, slot1Mat]);
  const standaloneRoot = { traverse: (fn) => fn(multiMesh) };
  const standaloneObj = { get3DRendererObject: () => standaloneRoot, hasBehavior: () => false };

  const targetedBh = makeBehavior({
    ...triplanarDefaults,
    TargetMode: 'Material index',
    MaterialIndex: 0
  });
  TRIPLANAR.sync(targetedBh, standaloneObj);
  check('Targeted slot 0 has triplanar', !!multiMesh.material[0].__m3dTriplanar);
  check('Untargeted slot 1 does not have triplanar', !multiMesh.material[1].__m3dTriplanar);

  // Clean disposal
  TRIPLANAR.dispose(triplanarBh);
  check('Disposing clears triplanar state from material', !liveMat.__m3dTriplanar);
  check('Disposing sets state to Uninitialized', TRIPLANAR.stateOf(triplanarBh).state === 'Uninitialized');
  TRIPLANAR.dispose(targetedBh);
}

console.log('\n45. MaterialHologram3D sub-extension — Sci-Fi Hologram, Scanlines & Glitch');
{
  const HOLOGRAM = globalThis.gdjs.__hologramMaterial3D;
  check('gdjs.__hologramMaterial3D is loaded', !!HOLOGRAM);

  const hologramDefaults = {
    Enabled: true,
    Color: '0;220;255',
    ScanlineDensity: 35.0,
    ScanlineSpeed: 3.0,
    FlickerRate: 15.0,
    FresnelAlpha: true,
    FresnelPower: 2.5,
    BaseAlpha: 0.7,
    TargetMode: 'All materials',
    MaterialIndex: 0,
    MaterialName: '',
    MeshName: ''
  };

  const bh = makeBehavior(hologramDefaults);
  const p = HOLOGRAM.read(bh);
  check('Hologram read returns enabled true', p.enabled === true);
  check('Hologram read returns color 0;220;255', p.color === '0;220;255');
  check('Hologram read returns scanlineDensity 35.0', p.scanlineDensity === 35.0);
  check('Hologram read returns scanlineSpeed 3.0', p.scanlineSpeed === 3.0);
  check('Hologram read returns flickerRate 15.0', p.flickerRate === 15.0);
  check('Hologram read returns fresnelAlpha true', p.fresnelAlpha === true);
  check('Hologram read returns fresnelPower 2.5', p.fresnelPower === 2.5);
  check('Hologram read returns baseAlpha 0.7', p.baseAlpha === 0.7);

  // Sync with Core
  const mat = new MeshStandardMaterial();
  const origTransparent = mat.transparent;
  const origDepthWrite = mat.depthWrite;
  const setupRes = setup({}, mat);
  M3.applyToBehavior(setupRes.behavior, setupRes.object, setupRes.game);

  const hologramBh = makeBehavior({ ...hologramDefaults });
  HOLOGRAM.sync(hologramBh, setupRes.object);

  check('Hologram syncs successfully with MaterialCore3D object', HOLOGRAM.stateOf(hologramBh).state === 'Ready');
  const liveMat = setupRes.mesh.material;
  check('Material has __m3dHologram attached', !!liveMat.__m3dHologram);
  check('Material transparency set to true', liveMat.transparent === true);
  check('Material depthWrite set to false', liveMat.depthWrite === false);
  check('Material original render state backed up',
    liveMat.__m3dHologramOrig.transparent === origTransparent &&
    liveMat.__m3dHologramOrig.depthWrite === origDepthWrite);

  // ShaderChain verification
  const chain = globalThis.gdjs.__m3dShaderChain;
  check('Material has ShaderChain installed', chain.isInstalled(liveMat));
  check('ShaderChain has hologram injector registered', chain.registeredIds().includes('hologram'));

  const fakeShader = {
    uniforms: {},
    vertexShader: 'void main(){}',
    fragmentShader: '#include <dithering_fragment>\nvoid main(){}'
  };
  liveMat.needsUpdate = false;
  liveMat.onBeforeCompile(fakeShader);

  check('Shader injection declares hologram uniforms',
    fakeShader.fragmentShader.includes('uniform vec3 uM3DHologramColor;') &&
    fakeShader.fragmentShader.includes('uniform float uM3DHologramScanDensity;') &&
    fakeShader.fragmentShader.includes('uniform float uM3DHologramFlickerRate;'));
  check('Shader injection computes scanlines, flicker, and Fresnel alpha',
    fakeShader.fragmentShader.includes('gl_FragColor.rgb = _hlFinalColor * _hlFlicker;') &&
    fakeShader.fragmentShader.includes('gl_FragColor.a = clamp(uM3DHologramBaseAlpha * (_hlScan * 0.5 + 0.5 + _hlFresnel * 0.8), 0.0, 1.0);'));

  // Zero-recompile uniform animation
  liveMat.needsUpdate = false;
  hologramBh._setScanlineSpeed(6.0);
  hologramBh._setBaseAlpha(0.9);
  HOLOGRAM.tick(hologramBh, setupRes.object, 0.016);
  check('Tick updates scanline speed to 6.0', liveMat.__m3dHologram.uniforms.uM3DHologramScanSpeed.value === 6.0);
  check('Tick updates base alpha to 0.9', liveMat.__m3dHologram.uniforms.uM3DHologramBaseAlpha.value === 0.9);
  check('Tick increments hologram time uniform', liveMat.__m3dHologram.uniforms.uM3DHologramTime.value > 0);
  check('Tick updates without flagging needsUpdate (zero recompile)', liveMat.needsUpdate === false);

  // Standalone mode on multi-slot mesh
  const slot0Mat = new MeshStandardMaterial();
  const slot1Mat = new MeshStandardMaterial();
  const multiMesh = makeMesh('MultiMesh', [slot0Mat, slot1Mat]);
  const standaloneRoot = { traverse: (fn) => fn(multiMesh) };
  const standaloneObj = { get3DRendererObject: () => standaloneRoot, hasBehavior: () => false };

  const targetedBh = makeBehavior({
    ...hologramDefaults,
    TargetMode: 'Material index',
    MaterialIndex: 1
  });
  HOLOGRAM.sync(targetedBh, standaloneObj);
  check('Targeted slot 1 has hologram', !!multiMesh.material[1].__m3dHologram);
  check('Untargeted slot 0 does not have hologram', !multiMesh.material[0].__m3dHologram);

  // Clean disposal restores previous transparent & depthWrite
  HOLOGRAM.dispose(hologramBh);
  check('Disposing clears hologram state from material', !liveMat.__m3dHologram);
  check('Disposing restores original transparent flag', liveMat.transparent === origTransparent);
  check('Disposing restores original depthWrite flag', liveMat.depthWrite === origDepthWrite);
  check('Disposing sets state to Uninitialized', HOLOGRAM.stateOf(hologramBh).state === 'Uninitialized');
  HOLOGRAM.dispose(targetedBh);
}

console.log('\n46. MaterialToonRamp3D sub-extension — Stylized Cel / Toon Lighting Ramp');
{
  const TOON = globalThis.gdjs.__toonRampMaterial3D;
  check('gdjs.__toonRampMaterial3D is loaded', !!TOON);

  const toonDefaults = {
    Enabled: true,
    Steps: 3,
    ShadowSmoothness: 0.05,
    HardSpecular: true,
    TargetMode: 'All materials',
    MaterialIndex: 0,
    MaterialName: '',
    MeshName: ''
  };

  const bh = makeBehavior(toonDefaults);
  const p = TOON.read(bh);
  check('Toon read returns enabled true', p.enabled === true);
  check('Toon read returns steps 3', p.steps === 3);
  check('Toon read returns shadowSmoothness 0.05', p.shadowSmoothness === 0.05);
  check('Toon read returns hardSpecular true', p.hardSpecular === true);

  // Sync with Core
  const mat = new MeshStandardMaterial();
  const setupRes = setup({}, mat);
  M3.applyToBehavior(setupRes.behavior, setupRes.object, setupRes.game);

  const toonBh = makeBehavior({ ...toonDefaults });
  TOON.sync(toonBh, setupRes.object);

  check('Toon syncs successfully with MaterialCore3D object', TOON.stateOf(toonBh).state === 'Ready');
  const liveMat = setupRes.mesh.material;
  check('Material has __m3dToonRamp attached', !!liveMat.__m3dToonRamp);
  check('Material has uM3DToonSteps uniform', !!liveMat.__m3dToonRamp.uniforms.uM3DToonSteps);
  check('Material has uM3DToonSmoothness uniform', !!liveMat.__m3dToonRamp.uniforms.uM3DToonSmoothness);
  check('Material has uM3DToonHardSpecular uniform', !!liveMat.__m3dToonRamp.uniforms.uM3DToonHardSpecular);

  // ShaderChain verification
  const chain = globalThis.gdjs.__m3dShaderChain;
  check('Material has ShaderChain installed', chain.isInstalled(liveMat));
  check('ShaderChain has toon-ramp injector registered', chain.registeredIds().includes('toon-ramp'));

  const fakeShader = {
    uniforms: {},
    vertexShader: 'void main(){}',
    fragmentShader: '#include <lights_fragment_end>\nvoid main(){}'
  };
  liveMat.needsUpdate = false;
  liveMat.onBeforeCompile(fakeShader);

  check('Shader injection declares toon uniforms',
    fakeShader.fragmentShader.includes('uniform float uM3DToonSteps;') &&
    fakeShader.fragmentShader.includes('uniform float uM3DToonSmoothness;') &&
    fakeShader.fragmentShader.includes('uniform float uM3DToonHardSpecular;'));
  check('Shader injection remaps direct and ambient diffuse after lighting accumulation',
    fakeShader.fragmentShader.includes('reflectedLight.directDiffuse = _m3dLit') &&
    fakeShader.fragmentShader.includes('reflectedLight.indirectDiffuse = _m3dLit') &&
    fakeShader.fragmentShader.indexOf('if (uM3DToonEnabled > 0.5)') >
      fakeShader.fragmentShader.indexOf('#include <lights_fragment_end>'));
  check('Shader injection applies hard specular thresholding',
    fakeShader.fragmentShader.includes('if (uM3DToonHardSpecular > 0.5)') &&
    /reflectedLight\.directSpecular\s*=\s*\(_m3dSpecLum\s*>\s*[\d.]+\)\s*\?[^;]+:\s*vec3\(0\.0\)/.test(fakeShader.fragmentShader));

  // Zero-recompile uniform animation
  liveMat.needsUpdate = false;
  toonBh._setSteps(5);
  toonBh._setShadowSmoothness(0.15);
  TOON.tick(toonBh, setupRes.object, 0.016);
  check('Tick updates steps uniform to 5', liveMat.__m3dToonRamp.uniforms.uM3DToonSteps.value === 5);
  check('Tick updates shadow smoothness uniform to 0.15', liveMat.__m3dToonRamp.uniforms.uM3DToonSmoothness.value === 0.15);
  check('Tick updates without flagging needsUpdate (zero recompile)', liveMat.needsUpdate === false);

  // Standalone mode on multi-slot mesh
  const slot0Mat = new MeshStandardMaterial();
  const slot1Mat = new MeshStandardMaterial();
  const multiMesh = makeMesh('MultiMesh', [slot0Mat, slot1Mat]);
  const standaloneRoot = { traverse: (fn) => fn(multiMesh) };
  const standaloneObj = { get3DRendererObject: () => standaloneRoot, hasBehavior: () => false };

  const targetedBh = makeBehavior({
    ...toonDefaults,
    TargetMode: 'Material index',
    MaterialIndex: 0
  });
  TOON.sync(targetedBh, standaloneObj);
  check('Targeted slot 0 has toon ramp', !!multiMesh.material[0].__m3dToonRamp);
  check('Untargeted slot 1 does not have toon ramp', !multiMesh.material[1].__m3dToonRamp);

  // Clean disposal
  TOON.dispose(toonBh);
  check('Disposing clears toon ramp state from material', !liveMat.__m3dToonRamp);
  check('Disposing sets state to Uninitialized', TOON.stateOf(toonBh).state === 'Uninitialized');
  TOON.dispose(targetedBh);
}

console.log('\n47. MaterialSubsurface3D sub-extension — Fast Subsurface Scattering (SSS)');
{
  const SUBSURFACE = globalThis.gdjs.__subsurfaceMaterial3D;
  check('gdjs.__subsurfaceMaterial3D is loaded', !!SUBSURFACE);

  const subsurfaceDefaults = {
    Enabled: true,
    SubsurfaceColor: '255;70;40',
    ScatteringStrength: 1.5,
    WrapFactor: 0.4,
    TransmissionPower: 3.0,
    TargetMode: 'All materials',
    MaterialIndex: 0,
    MaterialName: '',
    MeshName: ''
  };

  const bh = makeBehavior(subsurfaceDefaults);
  const p = SUBSURFACE.read(bh);
  check('Subsurface read returns enabled true', p.enabled === true);
  check('Subsurface read returns subsurfaceColor 255;70;40', p.subsurfaceColor === '255;70;40');
  check('Subsurface read returns scatteringStrength 1.5', p.scatteringStrength === 1.5);
  check('Subsurface read returns wrapFactor 0.4', p.wrapFactor === 0.4);
  check('Subsurface read returns transmissionPower 3.0', p.transmissionPower === 3.0);

  // Sync with Core
  const mat = new MeshStandardMaterial();
  const setupRes = setup({}, mat);
  M3.applyToBehavior(setupRes.behavior, setupRes.object, setupRes.game);

  const subsurfaceBh = makeBehavior({ ...subsurfaceDefaults });
  SUBSURFACE.sync(subsurfaceBh, setupRes.object);

  check('Subsurface syncs successfully with MaterialCore3D object', SUBSURFACE.stateOf(subsurfaceBh).state === 'Ready');
  const liveMat = setupRes.mesh.material;
  check('Material has __m3dSubsurface attached', !!liveMat.__m3dSubsurface);
  check('Material has uM3DSubsurfaceColor uniform', !!liveMat.__m3dSubsurface.uniforms.uM3DSubsurfaceColor);
  check('Material has uM3DSubsurfaceStrength uniform', !!liveMat.__m3dSubsurface.uniforms.uM3DSubsurfaceStrength);
  check('Material has uM3DSubsurfaceWrap uniform', !!liveMat.__m3dSubsurface.uniforms.uM3DSubsurfaceWrap);
  check('Material has uM3DSubsurfacePower uniform', !!liveMat.__m3dSubsurface.uniforms.uM3DSubsurfacePower);

  check('Uniform color parses correctly (1.0, ~0.274, ~0.156)',
    Math.abs(liveMat.__m3dSubsurface.uniforms.uM3DSubsurfaceColor.value.r - 1.0) < 1e-3 &&
    Math.abs(liveMat.__m3dSubsurface.uniforms.uM3DSubsurfaceColor.value.g - 70 / 255) < 1e-3 &&
    Math.abs(liveMat.__m3dSubsurface.uniforms.uM3DSubsurfaceColor.value.b - 40 / 255) < 1e-3);

  // ShaderChain verification
  const chain = globalThis.gdjs.__m3dShaderChain;
  check('Material has ShaderChain installed', chain.isInstalled(liveMat));
  check('ShaderChain has subsurface injector registered', chain.registeredIds().includes('subsurface'));

  const fakeShader = {
    uniforms: {},
    vertexShader: 'void main(){}',
    fragmentShader: '#include <lights_fragment_end>\nvoid main(){}'
  };
  liveMat.needsUpdate = false;
  liveMat.onBeforeCompile(fakeShader);

  check('Shader injection declares subsurface uniforms',
    fakeShader.fragmentShader.includes('uniform vec3 uM3DSubsurfaceColor;') &&
    fakeShader.fragmentShader.includes('uniform float uM3DSubsurfaceStrength;') &&
    fakeShader.fragmentShader.includes('uniform float uM3DSubsurfaceWrap;') &&
    fakeShader.fragmentShader.includes('uniform float uM3DSubsurfacePower;'));
  check('Shader injection adds backlight transmission to reflectedLight.directDiffuse',
    fakeShader.fragmentShader.includes('reflectedLight.directDiffuse += _sssRadiance;'));

  // Zero-recompile uniform animation
  liveMat.needsUpdate = false;
  subsurfaceBh._setScatteringStrength(2.5);
  subsurfaceBh._setWrapFactor(0.6);
  SUBSURFACE.tick(subsurfaceBh, setupRes.object, 0.016);
  check('Tick updates scattering strength to 2.5', liveMat.__m3dSubsurface.uniforms.uM3DSubsurfaceStrength.value === 2.5);
  check('Tick updates wrap factor to 0.6', liveMat.__m3dSubsurface.uniforms.uM3DSubsurfaceWrap.value === 0.6);
  check('Tick updates without flagging needsUpdate (zero recompile)', liveMat.needsUpdate === false);

  // Standalone mode on multi-slot mesh
  const slot0Mat = new MeshStandardMaterial();
  const slot1Mat = new MeshStandardMaterial();
  const multiMesh = makeMesh('MultiMesh', [slot0Mat, slot1Mat]);
  const standaloneRoot = { traverse: (fn) => fn(multiMesh) };
  const standaloneObj = { get3DRendererObject: () => standaloneRoot, hasBehavior: () => false };

  const targetedBh = makeBehavior({
    ...subsurfaceDefaults,
    TargetMode: 'Material index',
    MaterialIndex: 1
  });
  SUBSURFACE.sync(targetedBh, standaloneObj);
  check('Targeted slot 1 has subsurface', !!multiMesh.material[1].__m3dSubsurface);
  check('Untargeted slot 0 does not have subsurface', !multiMesh.material[0].__m3dSubsurface);

  // Clean disposal
  SUBSURFACE.dispose(subsurfaceBh);
  check('Disposing clears subsurface state from material', !liveMat.__m3dSubsurface);
  check('Disposing sets state to Uninitialized', SUBSURFACE.stateOf(subsurfaceBh).state === 'Uninitialized');
  SUBSURFACE.dispose(targetedBh);
}

console.log(`\n${'='.repeat(46)}`);
console.log(` ${pass} passed, ${fail} failed`);
console.log(`${'='.repeat(46)}\n`);
process.exit(fail ? 1 : 0);


