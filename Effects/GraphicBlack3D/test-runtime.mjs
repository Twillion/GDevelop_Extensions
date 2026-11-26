/**
 * Runtime test harness for GraphicBlack3D.runtime.js using a lightweight Three.js + GDJS mock.
 *
 * Verifies:
 *  - CPU math mirrors (linearizeDepth, Graphic Black threshold/alpha/distance, SSLines directional modulation,
 *    NPR banding continuity, C1-continuous Telltale Filmic curve & Split Near/Far blend, parseColor)
 *  - EffectComposer DepthTexture attachment & resize disposal on renderTarget1 / renderTarget2
 *  - Uniform uploads for all 6 presets and preservation of explicit 0 values in executeCompositing
 *  - Per-object NPR style helper (Mesh, SkinnedMesh hull binding, EdgesGeometry creases, re-apply idempotency)
 *  - Duplicate-behavior stand-down, blank/NaN numeric property safety, destroy & scene-unloaded cleanup
 */

import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const runtimePath = path.join(__dirname, 'GraphicBlack3D.runtime.js');
const runtimeCode = fs.readFileSync(runtimePath, 'utf8');

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed++;
    console.log(`  PASS  ${name}`);
  } catch (err) {
    console.error(`  FAIL  ${name}`);
    throw err;
  }
}

/* ------------------------------------------------------------------ Mock THREE + THREE_ADDONS + GDJS */

function installMocks() {
  class Vector2 {
    constructor(x = 0, y = 0) {
      this.x = x;
      this.y = y;
    }
    set(x, y) {
      this.x = x;
      this.y = y;
      return this;
    }
    copy(v) {
      this.x = v.x;
      this.y = v.y;
      return this;
    }
  }

  class Vector3 {
    constructor(x = 0, y = 0, z = 0) {
      this.x = x;
      this.y = y;
      this.z = z;
    }
    set(x, y, z) {
      this.x = x;
      this.y = y;
      this.z = z;
      return this;
    }
    copy(v) {
      this.x = v.x;
      this.y = v.y;
      this.z = v.z;
      return this;
    }
  }

  class Matrix4 {
    constructor() {
      this.elements = [
        1, 0, 0, 0,
        0, 1, 0, 0,
        0, 0, 1, 0,
        0, 0, 0, 1,
      ];
    }
    identity() {
      this.elements = [
        1, 0, 0, 0,
        0, 1, 0, 0,
        0, 0, 1, 0,
        0, 0, 0, 1,
      ];
      return this;
    }
    copy(m) {
      if (m && m.elements) this.elements = m.elements.slice();
      return this;
    }
    invert() {
      return this;
    }
  }

  class Color {
    constructor(v = 0) {
      this.value = v;
    }
  }

  class Scene {
    constructor() {
      this.children = [];
    }
    add(obj) {
      this.children.push(obj);
    }
  }

  class Camera {
    constructor() {
      this.position = new Vector3();
      this.projectionMatrix = new Matrix4();
      this.projectionMatrixInverse = new Matrix4();
      this.near = 1;
      this.far = 5000;
      this.isPerspectiveCamera = true;
      this.isOrthographicCamera = false;
    }
  }

  class PlaneGeometry {
    constructor(w, h) {
      this.w = w;
      this.h = h;
      this.disposed = false;
    }
    dispose() {
      this.disposed = true;
    }
  }

  class EdgesGeometry {
    constructor(geom, thresholdAngle) {
      this.sourceGeometry = geom;
      this.thresholdAngle = thresholdAngle;
    }
  }

  class ShaderMaterial {
    constructor(opts) {
      this.vertexShader = opts.vertexShader;
      this.fragmentShader = opts.fragmentShader;
      this.uniforms = opts.uniforms || {};
      this.depthTest = opts.depthTest;
      this.depthWrite = opts.depthWrite;
      this.disposed = false;
    }
    dispose() {
      this.disposed = true;
    }
  }

  class MeshBasicMaterial {
    constructor(opts = {}) {
      Object.assign(this, opts);
      this.userData = {};
    }
  }

  class MeshStandardMaterial {
    constructor(opts = {}) {
      this.isMeshStandardMaterial = true;
      Object.assign(this, opts);
      this.userData = {};
    }
    clone() {
      const c = new MeshStandardMaterial(this);
      c.userData = {};
      return c;
    }
  }

  class LineBasicMaterial {
    constructor(opts = {}) {
      Object.assign(this, opts);
    }
  }

  class Mesh {
    constructor(geometry, material) {
      this.isMesh = true;
      this.geometry = geometry || null;
      this.material = material || null;
      this.children = [];
      this.userData = {};
      this.name = '';
      this.frustumCulled = true;
    }
    add(child) {
      this.children.push(child);
    }
    traverse(fn) {
      fn(this);
      for (const ch of this.children) {
        if (typeof ch.traverse === 'function') ch.traverse(fn);
        else fn(ch);
      }
    }
  }

  class SkinnedMesh extends Mesh {
    constructor(geometry, material) {
      super(geometry, material);
      this.isSkinnedMesh = true;
      this.bindMode = 'attached';
      this.boundWith = null;
      this.skeleton = null;
      this.bindMatrix = null;
    }
    bind(skeleton, bindMatrix) {
      this.boundWith = { skeleton, bindMatrix };
    }
  }

  class LineSegments {
    constructor(geometry, material) {
      this.geometry = geometry;
      this.material = material;
      this.userData = {};
      this.name = '';
    }
  }

  class DepthTexture {
    constructor(width, height) {
      this.image = { width, height };
      this.format = null;
      this.type = null;
      this.minFilter = null;
      this.magFilter = null;
      this.generateMipmaps = true;
      this.disposeCount = 0;
    }
    dispose() {
      this.disposeCount++;
    }
  }

  class WebGLRenderTarget {
    constructor(width, height) {
      this.width = width;
      this.height = height;
      this.texture = { isTexture: true, tag: `color_${width}x${height}` };
      this.depthTexture = null;
      this.disposeCount = 0;
    }
    dispose() {
      this.disposeCount++;
    }
  }

  class PassBase {
    constructor() {
      this.enabled = true;
      this.needsSwap = true;
      this.clear = false;
      this.renderToScreen = false;
    }
    setSize() {}
    render() {}
    dispose() {}
  }

  globalThis.THREE = {
    Vector2,
    Vector3,
    Matrix4,
    Color,
    Scene,
    Camera,
    PlaneGeometry,
    EdgesGeometry,
    ShaderMaterial,
    MeshBasicMaterial,
    MeshStandardMaterial,
    LineBasicMaterial,
    Mesh,
    SkinnedMesh,
    LineSegments,
    DepthTexture,
    WebGLRenderTarget,
    DepthFormat: 1026,
    UnsignedIntType: 1014,
    NearestFilter: 1003,
    BackSide: 1,
  };

  globalThis.THREE_ADDONS = {
    Pass: PassBase,
  };

  const unloadedCallbacks = [];
  globalThis.gdjs = {
    registerRuntimeSceneUnloadedCallback(cb) {
      unloadedCallbacks.push(cb);
    },
    __unloadedCallbacks: unloadedCallbacks,
  };

  return { WebGLRenderTarget, Camera, Mesh, SkinnedMesh, MeshStandardMaterial };
}

function createSceneHarness(MockClasses, width = 1280, height = 720) {
  const passes = [];
  const rt1 = new MockClasses.WebGLRenderTarget(width, height);
  const rt2 = new MockClasses.WebGLRenderTarget(width, height);
  const camera = new MockClasses.Camera();

  const renderCalls = [];
  const renderer = {
    getSize(vec) {
      vec.set(rt1.width, rt1.height);
      return vec;
    },
    getDrawingBufferSize(vec) {
      vec.set(rt1.width, rt1.height);
      return vec;
    },
    setRenderTarget(rt) {
      renderCalls.push({ type: 'setRenderTarget', rt });
    },
    render(scene, cam) {
      renderCalls.push({ type: 'render', scene, cam });
    },
    clear() {},
  };

  const composer = {
    renderTarget1: rt1,
    renderTarget2: rt2,
    passes,
  };

  const layerRenderer = {
    getThreeEffectComposer() {
      return composer;
    },
    addPostProcessingPass(p) {
      passes.push(p);
    },
    removePostProcessingPass(p) {
      const idx = passes.indexOf(p);
      if (idx >= 0) passes.splice(idx, 1);
    },
    getThreeCamera() {
      return camera;
    },
  };

  const runtimeScene = {
    hasLayer(name) {
      return name === '' || name === 'UI3D';
    },
    getLayer() {
      return {
        getRenderer() {
          return layerRenderer;
        },
      };
    },
    getGame() {
      return {
        getGameResolutionWidth() {
          return rt1.width;
        },
        getGameResolutionHeight() {
          return rt1.height;
        },
        getRenderer() {
          return {
            getThreeRenderer() {
              return renderer;
            },
          };
        },
      };
    },
  };

  return { renderer, composer, layerRenderer, runtimeScene, camera, rt1, rt2, passes, renderCalls };
}

function makeBehaviorWithSettings(settings, presetName = 'Custom') {
  const store = Object.assign({}, settings);
  let currentPreset = presetName;
  const behavior = {
    _getPreset() {
      return currentPreset;
    },
    _setPreset(v) {
      currentPreset = v;
    },
  };

  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  for (const key of Object.keys(store)) {
    const k = key;
    const suffix = cap(k);
    behavior['_get' + suffix] = () => store[k];
    behavior['_set' + suffix] = (v) => {
      store[k] = v;
    };
  }
  behavior.__store = store;
  return behavior;
}

/* ------------------------------------------------------------------ Run Tests */

console.log('Running GraphicBlack3D runtime tests...');
const MockClasses = installMocks();
vm.runInThisContext(runtimeCode, { filename: runtimePath });
const gb = globalThis.gdjs.__graphicBlack3D;

test('Runtime exports API & is idempotent on double execution', () => {
  assert.ok(gb, 'gdjs.__graphicBlack3D should be defined');
  assert.equal(typeof gb.registerBehavior, 'function');
  assert.equal(typeof gb.evalTelltaleFilmic, 'function');
  assert.equal(typeof gb.applyObjectNPRStyle, 'function');

  // Re-run should bail via guard and preserve identity
  vm.runInThisContext(runtimeCode, { filename: runtimePath });
  assert.strictEqual(globalThis.gdjs.__graphicBlack3D, gb);
});

test('CPU math: linearizeDepth perspective & orthographic accuracy', () => {
  const near = 10;
  const far = 1000;
  const zNear = gb.linearizeDepth(0.0, near, far, false);
  const zFar = gb.linearizeDepth(1.0, near, far, false);
  const zMid = gb.linearizeDepth(0.5, near, far, false);
  assert.ok(Math.abs(zNear - near) < 1e-4, `expected near=${near}, got ${zNear}`);
  assert.ok(Math.abs(zFar - far) < 1e-3, `expected far=${far}, got ${zFar}`);
  assert.ok(zMid > near && zMid < far, `expected mid depth between ${near} and ${far}, got ${zMid}`);

  assert.equal(gb.linearizeDepth(0.25, 10, 110, true), 35);
});

test('CPU math: computeGraphicBlackFactor & Relight disabled state', () => {
  // Relight GraphicBlackDisabler state: threshold=0, softness=0, alpha=0 => 0
  assert.equal(gb.computeGraphicBlackFactor(0.05, 0.0, 0.0, 0.0, 100.0, 450.0, 1800.0), 0.0);
  assert.equal(gb.computeGraphicBlackFactor(0.0, 0.22, 0.06, 0.0, 100.0, 450.0, 1800.0), 0.0);

  // A dark fold can receive full ink while a flat surface at the same value stays readable.
  const darkNear = gb.computeGraphicBlackFactor(0.02, 0.22, 0.06, 0.92, 100.0, 450.0, 1800.0, 0.12);
  assert.ok(Math.abs(darkNear - 0.92) < 1e-5, `expected ~0.92, got ${darkNear}`);
  const flatNear = gb.computeGraphicBlackFactor(0.02, 0.22, 0.06, 0.92, 100.0, 450.0, 1800.0);
  assert.ok(Math.abs(flatNear - darkNear * 0.12) < 1e-5);

  // Lit pixel above threshold => 0
  const litNear = gb.computeGraphicBlackFactor(0.75, 0.22, 0.06, 0.92, 100.0, 450.0, 1800.0, 1.2);
  assert.equal(litNear, 0.0);

  // Far fade attenuation
  const midDist = gb.computeGraphicBlackFactor(0.02, 0.22, 0.06, 0.92, 1125.0, 450.0, 1800.0, 0.12);
  const beyondFar = gb.computeGraphicBlackFactor(0.02, 0.22, 0.06, 0.92, 1900.0, 450.0, 1800.0, 0.12);
  assert.ok(midDist > 0.1 && midDist < 0.92);
  assert.equal(beyondFar, 0.0);
});

test('CPU math: computeSSLineWeight shadowed normals > lit normals', () => {
  const shadowed = gb.computeSSLineWeight(0.2, 0.4, 5000.0, 1.15, -0.8, 1.15, 1.1, 0.7, 200.0, 0.0, 1650.0);
  const lit = gb.computeSSLineWeight(0.2, 0.4, 5000.0, 1.15, 0.9, 1.15, 1.1, 0.7, 200.0, 0.0, 1650.0);
  assert.ok(shadowed > lit, `expected shadowed (${shadowed}) > lit (${lit})`);

  // Zero light influence equalizes lit and shadow side
  const noInflShadow = gb.computeSSLineWeight(0.2, 0.4, 5000.0, 1.15, -0.8, 1.15, 1.1, 0.0, 200.0, 0.0, 1650.0);
  const noInflLit = gb.computeSSLineWeight(0.2, 0.4, 5000.0, 1.15, 0.9, 1.15, 1.1, 0.0, 200.0, 0.0, 1650.0);
  assert.ok(Math.abs(noInflShadow - noInflLit) < 1e-6);

  // Depth gradient alone with depthMag=0 produces 0 when normalGrad=0
  assert.equal(gb.computeSSLineWeight(0.5, 0.0, 0.0, 1.0, -1.0, 1.0, 1.0, 0.5, 100.0, 0.0, 1650.0), 0.0);

  // Past fadeFar => 0
  assert.equal(gb.computeSSLineWeight(0.5, 0.5, 5000.0, 1.0, -1.0, 1.0, 1.0, 0.7, 2000.0, 0.0, 1650.0), 0.0);
});

test('CPU math: quantizeNPRLuma continuity and monotonic behavior', () => {
  const vals = [];
  for (let i = 0; i <= 100; i++) {
    const luma = i / 100;
    const q = gb.quantizeNPRLuma(luma, 4.0, 0.16);
    assert.ok(Number.isFinite(q) && q >= 0 && q <= 2, `invalid quantized value ${q}`);
    vals.push(q);
  }
  for (let i = 1; i < vals.length; i++) {
    assert.ok(vals[i] >= vals[i - 1] - 1e-6, 'NPR quantize ramp must remain monotonic');
  }
  // Plateau check inside first band vs step upward across band center (0.5 / 4 = 0.125)
  assert.ok(gb.quantizeNPRLuma(0.05, 4.0, 0.05) < gb.quantizeNPRLuma(0.22, 4.0, 0.05));
});

test('CPU math: evalTelltaleFilmic hits 0 at B, 1 at W, C1-continuous at pivot P', () => {
  const B = 0.025;
  const W = 0.96;
  const P = 0.26;
  const toe = 0.58;
  const shoulder = 0.42;

  assert.equal(gb.evalTelltaleFilmic(0.0, B, W, P, toe, shoulder), 0.0);
  assert.equal(gb.evalTelltaleFilmic(B, B, W, P, toe, shoulder), 0.0);
  assert.equal(gb.evalTelltaleFilmic(W, B, W, P, toe, shoulder), 1.0);
  assert.equal(gb.evalTelltaleFilmic(2.5, B, W, P, toe, shoulder), 1.0);

  // C0 and C1 continuity at pivot P
  const h = 1e-5;
  const fLeft = gb.evalTelltaleFilmic(P - h, B, W, P, toe, shoulder);
  const fAt = gb.evalTelltaleFilmic(P, B, W, P, toe, shoulder);
  const fRight = gb.evalTelltaleFilmic(P + h, B, W, P, toe, shoulder);
  assert.ok(Math.abs(fAt - fLeft) < 1e-4 && Math.abs(fRight - fAt) < 1e-4, 'C0 continuity broken at pivot');

  const dLeft = (fAt - fLeft) / h;
  const dRight = (fRight - fAt) / h;
  assert.ok(Math.abs(dLeft - dRight) < 1e-2, `C1 slope mismatch at pivot: left=${dLeft}, right=${dRight}`);
});

test('CPU math: evalSplitFilmicTonemap interpolates near and far curves by depth', () => {
  const nearP = { nearBlackPoint: 0.01, nearWhitePoint: 0.9, nearFilmicPivot: 0.22, nearFilmicToe: 0.65, nearFilmicShoulder: 0.5 };
  const farP = { farBlackPoint: 0.08, farWhitePoint: 1.1, farFilmicPivot: 0.40, farFilmicToe: 0.15, farFilmicShoulder: 0.2 };

  const atNear = gb.evalSplitFilmicTonemap(0.3, 0.25, 0.2, 200.0, 450.0, 1800.0, nearP, farP);
  const atMid = gb.evalSplitFilmicTonemap(0.3, 0.25, 0.2, 1125.0, 450.0, 1800.0, nearP, farP);
  const atFar = gb.evalSplitFilmicTonemap(0.3, 0.25, 0.2, 2200.0, 450.0, 1800.0, nearP, farP);

  assert.ok(Math.abs(atMid[0] - (atNear[0] + atFar[0]) * 0.5) < 1e-4);
  assert.ok(Math.abs(atMid[1] - (atNear[1] + atFar[1]) * 0.5) < 1e-4);
  assert.ok(Math.abs(atMid[2] - (atNear[2] + atFar[2]) * 0.5) < 1e-4);
});

test('parseColor parses GD colors, hex, numbers, and arrays', () => {
  assert.deepEqual(gb.parseColor('4;128;250'), [4, 128, 250]);
  assert.deepEqual(gb.parseColor('#ff8000'), [255, 128, 0]);
  assert.deepEqual(gb.parseColor('#f80'), [255, 136, 0]);
  assert.deepEqual(gb.parseColor(0x102030), [16, 32, 48]);
  assert.deepEqual(gb.parseColor([11, 22, 33]), [11, 22, 33]);
  assert.deepEqual(gb.parseColor('bad-input', [9, 8, 7]), [9, 8, 7]);
});

test('EffectComposer DepthTexture attach & resize disposes cleanly', () => {
  const h = createSceneHarness(MockClasses, 1280, 720);
  const behavior = makeBehaviorWithSettings(gb.DEFAULT_SETTINGS, 'Season4FinalSeason');

  gb.registerBehavior(h.runtimeScene, {}, behavior);
  assert.equal(gb.isPassActive(h.runtimeScene, behavior), true);
  assert.equal(h.passes.length, 1);

  const pass = h.passes[0];
  pass.setSize(1280, 720);

  assert.equal(gb.isDepthAvailable(h.runtimeScene, behavior), true);
  assert.ok(h.rt1.depthTexture, 'renderTarget1 should receive DepthTexture');
  assert.ok(h.rt2.depthTexture, 'renderTarget2 should receive DepthTexture');
  assert.equal(h.rt1.disposeCount, 1, 'renderTarget1 must be disposed before reconfiguring depthTexture');
  assert.equal(h.rt2.disposeCount, 1, 'renderTarget2 must be disposed before reconfiguring depthTexture');

  // Resize both targets and re-trigger setSize
  const firstDt1 = h.rt1.depthTexture;
  h.rt1.width = 1920;
  h.rt1.height = 1080;
  h.rt2.width = 1920;
  h.rt2.height = 1080;
  pass.setSize(1920, 1080);

  assert.equal(firstDt1.disposeCount, 1, 'old DepthTexture must be disposed on resize');
  assert.equal(h.rt1.depthTexture.image.width, 1920);
  assert.equal(h.rt1.depthTexture.image.height, 1080);
  assert.equal(h.rt1.disposeCount, 2);

  gb.destroyBehavior(h.runtimeScene, behavior);
});

test('All 6 presets render & upload uniforms cleanly, preserving explicit 0 settings', () => {
  const h = createSceneHarness(MockClasses, 1280, 720);
  const behavior = makeBehaviorWithSettings(gb.DEFAULT_SETTINGS, 'Season4FinalSeason');
  gb.registerBehavior(h.runtimeScene, {}, behavior);

  const pass = h.passes[0];
  const pipeline = behavior.__graphicBlackPipeline;
  const cu = pipeline.compositeMaterial.uniforms;

  const presetNames = [
    'Season4FinalSeason',
    'DefinitiveRemaster',
    'HeavyComicNoir',
    'MeatLockerHorror',
    'SubtleInkWash',
    'DebugInkLinesOnly',
  ];

  for (const name of presetNames) {
    assert.ok(gb.PRESETS[name], `Missing preset ${name}`);
    gb.applyPreset(h.runtimeScene, behavior, name);
    pass.render(h.renderer, h.rt2, h.rt1, 0.016, false);

    assert.equal(cu.uMasterIntensity.value, gb.PRESETS[name].masterIntensity);
    assert.equal(cu.uEnableGraphicBlack.value, gb.PRESETS[name].enableGraphicBlack ? 1 : 0);
    assert.equal(cu.uEnableSSLines.value, gb.PRESETS[name].enableSSLines ? 1 : 0);
    assert.equal(cu.uEnableFXBrush.value, gb.PRESETS[name].enableFXBrush ? 1 : 0);
    assert.equal(cu.uEnableSplitTonemap.value, gb.PRESETS[name].enableSplitTonemap ? 1 : 0);
    for (const [uKey, uObj] of Object.entries(cu)) {
      if (typeof uObj.value === 'number') {
        assert.ok(Number.isFinite(uObj.value), `Preset ${name} produced non-finite uniform ${uKey}`);
      }
    }
  }

  // Verify explicit zeros are NOT overwritten by || fallbacks
  gb.updateSettings(h.runtimeScene, behavior, {
    ssLineDepthMagnitude: 0,
    ssLineLightMagnitude: 0,
    ssLineLightInfluence: 0,
    graphicBlackThreshold: 0,
    graphicBlackAlpha: 0,
    ssLineOpacity: 0,
    nearFilmicToe: 0,
    nearFilmicShoulder: 0,
  });
  pass.render(h.renderer, h.rt2, h.rt1, 0.016, false);
  assert.equal(cu.uSSLineDepthMagnitude.value, 0);
  assert.equal(cu.uSSLineLightMagnitude.value, 0);
  assert.equal(cu.uSSLineLightInfluence.value, 0);
  assert.equal(cu.uGBThreshold.value, 0);
  assert.equal(cu.uGBAlpha.value, 0);
  assert.equal(cu.uSSLineOpacity.value, 0);
  assert.equal(cu.uNearTonemapB.value.x, 0);
  assert.equal(cu.uNearTonemapB.value.y, 0);

  gb.destroyBehavior(h.runtimeScene, behavior);
});

test('applyObjectNPRStyle supports Mesh, SkinnedMesh hull binding, EdgesGeometry creases & idempotent updates', () => {
  const h = createSceneHarness(MockClasses, 1280, 720);

  const staticGeom = {
    getAttribute(attr) {
      return attr === 'normal' ? { count: 24 } : null;
    },
  };
  const skinnedGeom = {
    getAttribute(attr) {
      return attr === 'normal' ? { count: 64 } : null;
    },
  };

  const stdMat = new MockClasses.MeshStandardMaterial({ color: 0xffffff });
  const staticMesh = new MockClasses.Mesh(staticGeom, stdMat);
  const skinnedMesh = new MockClasses.SkinnedMesh(skinnedGeom, stdMat);
  skinnedMesh.skeleton = { bones: [{ name: 'root' }] };
  skinnedMesh.bindMatrix = new globalThis.THREE.Matrix4();

  const gdObjects = [
    { get3DRendererObject: () => staticMesh },
    { get3DRendererObject: () => skinnedMesh },
  ];

  gb.applyObjectNPRStyle(h.runtimeScene, gdObjects, 'Full', 2.4, 35);

  // Materials should be cel-wrapped clones
  assert.ok(staticMesh.material.userData.__gbCelWrapped);
  assert.notStrictEqual(staticMesh.material, stdMat);
  assert.strictEqual(staticMesh.material, skinnedMesh.material, 'shared base material should reuse cached cel clone');

  // Hull + crease children added
  const staticHull = staticMesh.children.find((c) => c.userData && c.userData.__gbInkHull);
  const staticCrease = staticMesh.children.find((c) => c.userData && c.userData.__gbInkCrease);
  assert.ok(staticHull, 'expected backface hull mesh on static mesh');
  assert.ok(staticCrease, 'expected EdgesGeometry LineSegments on static mesh');
  assert.equal(staticCrease.geometry.thresholdAngle, 35);

  const skinnedHull = skinnedMesh.children.find((c) => c.userData && c.userData.__gbInkHull);
  assert.ok(skinnedHull && skinnedHull.isSkinnedMesh, 'expected SkinnedMesh hull for rigged character');
  assert.strictEqual(skinnedHull.boundWith.skeleton, skinnedMesh.skeleton);

  // Re-applying with new thickness must update existing uniform without duplicating children
  gb.applyObjectNPRStyle(h.runtimeScene, gdObjects, 'Full', 3.8, 35);
  assert.equal(staticMesh.children.length, 2);
  assert.equal(staticHull.material.userData.thickUniform.value, 3.8);
});

test('Duplicate behavior stands down cleanly & blank/NaN properties remain finite', () => {
  const h = createSceneHarness(MockClasses, 1280, 720);
  const first = makeBehaviorWithSettings(gb.DEFAULT_SETTINGS, 'Season4FinalSeason');
  const second = makeBehaviorWithSettings(gb.DEFAULT_SETTINGS, 'HeavyComicNoir');

  gb.registerBehavior(h.runtimeScene, {}, first);
  gb.registerBehavior(h.runtimeScene, {}, second);

  assert.equal(second.__graphicBlackIgnored, true);
  assert.strictEqual(first.__graphicBlackPipeline.activeBehavior, first);

  // Second behavior stepping / syncing must not override first
  gb.stepBehavior(h.runtimeScene, {}, second);
  gb.syncBehaviorProperties(h.runtimeScene, {}, second);
  assert.strictEqual(first.__graphicBlackPipeline.activeBehavior, first);

  // Inject blank strings and NaN into active behavior settings
  gb.updateSettings(h.runtimeScene, first, {
    masterIntensity: '',
    ssLineThickness: undefined,
    graphicBlackThreshold: 'not-a-number',
    nearFilmicPivot: NaN,
  });

  const pass = h.passes[0];
  pass.render(h.renderer, h.rt2, h.rt1, 0.016, false);
  const cu = first.__graphicBlackPipeline.compositeMaterial.uniforms;
  assert.equal(cu.uMasterIntensity.value, 1.0);
  assert.equal(cu.uSSLineThickness.value, 1.8);
  assert.equal(cu.uGBThreshold.value, 0.0);
  assert.equal(cu.uNearTonemapA.value.z, 0.26);

  gb.destroyBehavior(h.runtimeScene, first);
});

test('Scene unload callback detaches pass and disposes pipeline', () => {
  const h = createSceneHarness(MockClasses, 1280, 720);
  const behavior = makeBehaviorWithSettings(gb.DEFAULT_SETTINGS, 'Season4FinalSeason');
  gb.registerBehavior(h.runtimeScene, {}, behavior);

  assert.equal(h.passes.length, 1);
  assert.ok(h.renderer.__graphicBlackProcessor);

  // Fire registered scene unloaded callback
  assert.ok(globalThis.gdjs.__unloadedCallbacks.length >= 1);
  for (const cb of globalThis.gdjs.__unloadedCallbacks) {
    cb(h.runtimeScene);
  }

  assert.equal(h.passes.length, 0, 'pass should be removed from layer on scene unload');
  assert.equal(h.renderer.__graphicBlackProcessor, undefined, 'pipeline should delete renderer cache on dispose');
  assert.equal(gb.isPassActive(h.runtimeScene, behavior), false, 'pass should be inactive after scene unload');
});

console.log(`\nAll ${passed} GraphicBlack3D runtime tests passed.`);
