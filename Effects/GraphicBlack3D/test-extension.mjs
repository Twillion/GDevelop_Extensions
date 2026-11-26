/**
 * Extension integration test harness for GraphicBlack3D.json.
 *
 * Validates:
 *  - Build freshness (running build-extension.mjs leaves GraphicBlack3D.json byte-identical)
 *  - GDevelop schema & structural invariants (56 properties, 57 functions, single runtime embed, Choice & stringWithSelector options)
 *  - End-to-end execution of every lifecycle hook, action (31), condition (4), and expression (19) compiled into GraphicBlack3D.json
 */

import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const jsonPath = path.join(__dirname, 'GraphicBlack3D.json');
const buildScriptPath = path.join(__dirname, 'build-extension.mjs');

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

/* ------------------------------------------------------------------ Build Freshness */

console.log('Running GraphicBlack3D extension tests...');

const rawBefore = fs.readFileSync(jsonPath, 'utf8');
test('Build freshness: build-extension.mjs matches GraphicBlack3D.json on disk', () => {
  execFileSync(process.execPath, [buildScriptPath], { cwd: __dirname, stdio: 'pipe' });
  const rawAfter = fs.readFileSync(jsonPath, 'utf8');
  assert.strictEqual(rawAfter, rawBefore, 'GraphicBlack3D.json must be rebuilt cleanly and byte-identical');
});

const ext = JSON.parse(rawBefore);
const behaviorDef = ext.eventsBasedBehaviors && ext.eventsBasedBehaviors[0];

/* ------------------------------------------------------------------ Schema & Metadata Checks */

test('Extension manifest & behavior metadata match GDevelop 3D extension invariants', () => {
  assert.equal(ext.name, 'GraphicBlack3D');
  assert.equal(ext.category, '3D');
  assert.ok(ext.previewIconUrl && ext.previewIconUrl.startsWith('data:image/svg+xml;base64,'));
  assert.strictEqual(ext.previewIconUrl, ext.iconUrl);
  assert.equal(ext.eventsBasedBehaviors.length, 1);

  assert.equal(behaviorDef.name, 'GraphicBlack3D');
  assert.equal(behaviorDef.propertyDescriptors.length, 56);
  assert.equal(behaviorDef.eventsFunctions.length, 57);

  const counts = behaviorDef.eventsFunctions.reduce((acc, f) => {
    const k = f.private ? 'lifecycle' : f.functionType;
    acc[k] = (acc[k] || 0) + 1;
    return acc;
  }, {});
  assert.deepEqual(counts, {
    lifecycle: 3,
    Action: 31,
    Condition: 4,
    NumberExpression: 17,
    StringExpression: 2,
  });
});

test('Single runtime embed, Choice default membership & stringWithSelector JSON arrays', () => {
  const runtimeSig = 'gdjs.__graphicBlack3D = {';
  let embedCount = 0;
  let onCreatedHasRuntime = false;

  for (const f of behaviorDef.eventsFunctions) {
    for (const ev of f.events || []) {
      assert.ok(ev.inlineCode, `${f.name} must have inlineCode`);
      new Function('eventsFunctionContext', 'runtimeScene', 'objects', ev.inlineCode);
      if (ev.inlineCode.includes(runtimeSig)) {
        embedCount++;
        if (f.name === 'onCreated') onCreatedHasRuntime = true;
      }
    }

    for (const p of f.parameters || []) {
      if (p.type === 'stringWithSelector') {
        const parsed = JSON.parse(p.supplementaryInformation);
        assert.ok(Array.isArray(parsed) && parsed.length > 0, `${f.name}.${p.name} selector array non-empty`);
      }
    }
  }

  assert.equal(embedCount, 1, 'Runtime IIFE should be embedded strictly once');
  assert.equal(onCreatedHasRuntime, true, 'Runtime IIFE must live inside onCreated');

  for (const pd of behaviorDef.propertyDescriptors) {
    if (pd.type === 'Choice') {
      assert.ok(Array.isArray(pd.extraInformation), `${pd.name} Choice must define extraInformation`);
      assert.ok(pd.extraInformation.includes(pd.value), `${pd.name} default "${pd.value}" missing from extraInformation`);
    }
  }
});

/* ------------------------------------------------------------------ End-to-End Execution Mock */

function installExtMocks() {
  class Vector2 { constructor(x = 0, y = 0) { this.x = x; this.y = y; } set(x, y) { this.x = x; this.y = y; return this; } copy(v) { this.x = v.x; this.y = v.y; return this; } }
  class Vector3 { constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; } set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; } copy(v) { this.x = v.x; this.y = v.y; this.z = v.z; return this; } }
  class Matrix4 {
    constructor() { this.elements = [1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1]; }
    identity() { this.elements = [1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1]; return this; }
    copy(m) { if (m && m.elements) this.elements = m.elements.slice(); return this; }
    invert() { return this; }
  }
  class Color { constructor(v = 0) { this.value = v; } }
  class Scene { constructor() { this.children = []; } add(c) { this.children.push(c); } }
  class Camera {
    constructor() {
      this.position = new Vector3();
      this.projectionMatrix = new Matrix4();
      this.projectionMatrixInverse = new Matrix4();
      this.near = 1;
      this.far = 5000;
      this.isPerspectiveCamera = true;
    }
  }
  class PlaneGeometry { dispose() {} }
  class EdgesGeometry { constructor(g, a) { this.sourceGeometry = g; this.thresholdAngle = a; } }
  class ShaderMaterial { constructor(o) { Object.assign(this, o); } dispose() {} }
  class MeshBasicMaterial { constructor(o = {}) { Object.assign(this, o); this.userData = {}; } }
  class MeshStandardMaterial {
    constructor(o = {}) { this.isMeshStandardMaterial = true; Object.assign(this, o); this.userData = {}; }
    clone() { const c = new MeshStandardMaterial(this); c.userData = {}; return c; }
  }
  class LineBasicMaterial { constructor(o = {}) { Object.assign(this, o); } }
  class Mesh {
    constructor(g, m) { this.isMesh = true; this.geometry = g; this.material = m; this.children = []; this.userData = {}; }
    add(c) { this.children.push(c); }
    traverse(fn) { fn(this); for (const c of this.children) { if (c.traverse) c.traverse(fn); else fn(c); } }
  }
  class LineSegments { constructor(g, m) { this.geometry = g; this.material = m; this.userData = {}; } }
  class DepthTexture {
    constructor(w, h) { this.image = { width: w, height: h }; }
    dispose() {}
  }
  class WebGLRenderTarget {
    constructor(w, h) { this.width = w; this.height = h; this.texture = { isTexture: true }; this.depthTexture = null; }
    dispose() {}
  }
  class Pass {
    constructor() { this.enabled = true; this.needsSwap = true; this.clear = false; this.renderToScreen = false; }
    setSize() {}
    render() {}
    dispose() {}
  }

  globalThis.THREE = {
    Vector2, Vector3, Matrix4, Color, Scene, Camera, PlaneGeometry, EdgesGeometry,
    ShaderMaterial, MeshBasicMaterial, MeshStandardMaterial, LineBasicMaterial,
    Mesh, LineSegments, DepthTexture, WebGLRenderTarget,
    DepthFormat: 1026, UnsignedIntType: 1014, NearestFilter: 1003, BackSide: 1,
  };
  globalThis.THREE_ADDONS = { Pass };
  delete globalThis.gdjs;
  globalThis.gdjs = {
    registerRuntimeSceneUnloadedCallback() {},
  };
}

function createHarness() {
  installExtMocks();

  const passes = [];
  const rt1 = new globalThis.THREE.WebGLRenderTarget(1280, 720);
  const rt2 = new globalThis.THREE.WebGLRenderTarget(1280, 720);
  const camera = new globalThis.THREE.Camera();
  const renderer = {
    getSize(v) { v.set(rt1.width, rt1.height); return v; },
    getDrawingBufferSize(v) { v.set(rt1.width, rt1.height); return v; },
    setRenderTarget() {},
    render() {},
    clear() {},
  };
  const composer = { renderTarget1: rt1, renderTarget2: rt2, passes };
  const layerRenderer = {
    getThreeEffectComposer() { return composer; },
    addPostProcessingPass(p) { passes.push(p); },
    removePostProcessingPass(p) { const i = passes.indexOf(p); if (i >= 0) passes.splice(i, 1); },
    getThreeCamera() { return camera; },
  };
  const runtimeScene = {
    hasLayer() { return true; },
    getLayer() { return { getRenderer() { return layerRenderer; } }; },
    getGame() {
      return {
        getGameResolutionWidth() { return 1280; },
        getGameResolutionHeight() { return 720; },
        getRenderer() { return { getThreeRenderer() { return renderer; } }; },
      };
    },
  };

  // Build live behavior instance matching all 56 propertyDescriptors
  const propValues = {};
  const behaviorInstance = {};
  for (const pd of behaviorDef.propertyDescriptors) {
    let val = pd.value;
    if (pd.type === 'Number') val = Number(pd.value);
    else if (pd.type === 'Boolean') val = pd.value === 'true';
    propValues[pd.name] = val;
    behaviorInstance['_get' + pd.name] = () => propValues[pd.name];
    behaviorInstance['_set' + pd.name] = (v) => { propValues[pd.name] = v; };
  }

  const controllerObj = {
    getBehavior(name) {
      return name === 'GraphicBlack3D' ? behaviorInstance : null;
    },
  };

  const propGeom = { getAttribute(a) { return a === 'normal' ? { count: 12 } : null; } };
  const propMesh = new globalThis.THREE.Mesh(propGeom, new globalThis.THREE.MeshStandardMaterial());
  const stylizedObj = {
    get3DRendererObject() { return propMesh; },
  };

  const fnByName = Object.fromEntries(behaviorDef.eventsFunctions.map((f) => [f.name, f]));
  const compiledByName = new Map();
  for (const f of behaviorDef.eventsFunctions) {
    compiledByName.set(f.name, new Function('eventsFunctionContext', 'runtimeScene', 'objects', f.events[0].inlineCode));
  }

  function invoke(name, args = {}) {
    const f = fnByName[name];
    assert.ok(f, `Unknown eventsFunction "${name}"`);
    const compiled = compiledByName.get(name);
    const ctx = {
      returnValue: undefined,
      getObjects(argName) {
        if (argName === 'Object') return [controllerObj];
        if (argName === 'TargetObjects') return [stylizedObj];
        return [];
      },
      getBehaviorName() { return 'GraphicBlack3D'; },
      getArgument(argName) { return args[argName]; },
    };
    compiled(ctx, runtimeScene, [controllerObj]);
    return ctx.returnValue;
  }

  return { runtimeScene, passes, propMesh, propValues, invoke };
}

test('Compiled lifecycle, presets & all actions/conditions/expressions execute round-trip cleanly', () => {
  const h = createHarness();
  const invokedFunctions = new Set();
  const call = (name, args) => {
    invokedFunctions.add(name);
    return h.invoke(name, args);
  };

  // Lifecycle: onCreated + doStepPreEvents
  call('onCreated');
  call('doStepPreEvents');
  assert.equal(call('IsPassActive'), true);
  assert.equal(call('IsDepthAvailable'), false);

  // Trigger EffectComposer resize so DepthTexture attaches
  h.passes[0].setSize(1280, 720);
  assert.equal(call('IsDepthAvailable'), true);

  // All 6 presets round-trip via ApplyPreset -> ActivePreset + expressions
  const presets = ['Season4FinalSeason', 'DefinitiveRemaster', 'HeavyComicNoir', 'MeatLockerHorror', 'SubtleInkWash', 'DebugInkLinesOnly'];
  for (const p of presets) {
    call('ApplyPreset', { Preset: p });
    assert.equal(call('ActivePreset'), p);
  }

  // Master & debug mode actions
  call('SetDebugViewMode', { Mode: 'InkLinesOnly' });
  call('SetMasterIntensity', { Intensity: 0.78 });
  assert.ok(Math.abs(call('MasterIntensity') - 0.78) < 1e-6);

  // Stage 1 actions + conditions + expressions
  call('SetGraphicBlackEnabled', { Enable: false });
  assert.equal(call('IsGraphicBlackEnabled'), false);
  call('SetGraphicBlackEnabled', { Enable: true });
  assert.equal(call('IsGraphicBlackEnabled'), true);
  call('SetGraphicBlackThreshold', { Threshold: 0.31 });
  call('SetGraphicBlackSoftness', { Softness: 0.04 });
  call('SetGraphicBlackAlpha', { Alpha: 0.88 });
  call('SetGraphicBlackDistanceRange', { NearDistance: 320, FarDistance: 1500 });
  call('SetGraphicBlackInkColor', { Color: '8;10;14' });
  assert.ok(Math.abs(call('GraphicBlackThreshold') - 0.31) < 1e-6);
  assert.ok(Math.abs(call('GraphicBlackSoftness') - 0.04) < 1e-6);
  assert.ok(Math.abs(call('GraphicBlackAlpha') - 0.88) < 1e-6);
  assert.equal(call('GraphicBlackNear'), 320);
  assert.equal(call('GraphicBlackFar'), 1500);

  // Stage 2 actions + condition + expressions
  call('SetSSLinesEnabled', { Enable: false });
  assert.equal(call('IsSSLinesEnabled'), false);
  call('SetSSLinesEnabled', { Enable: true });
  assert.equal(call('IsSSLinesEnabled'), true);
  call('SetSSLineColor', { Color: '12;12;16' });
  call('SetSSLineThickness', { Thickness: 2.3 });
  call('SetSSLineOpacity', { Opacity: 0.85 });
  call('SetSSLineDepthFade', { FadeNear: 120, FadeFar: 1400 });
  call('SetSSLineDepthParams', { DepthMagnitude: 4200, DepthExponent: 1.25, NormalSensitivity: 1.5 });
  call('SetSSLineLightModulation', { DirX: 0.2, DirY: -0.9, DirZ: -0.5, LightMagnitude: 1.4, LightExponent: 1.3, LightInfluence: 0.82 });
  assert.ok(Math.abs(call('SSLineThickness') - 2.3) < 1e-6);
  assert.ok(Math.abs(call('SSLineOpacity') - 0.85) < 1e-6);
  assert.equal(call('SSLineDepthFadeNear'), 120);
  assert.equal(call('SSLineDepthFadeFar'), 1400);
  assert.equal(call('SSLineDepthMagnitude'), 4200);
  assert.ok(Math.abs(call('SSLineLightInfluence') - 0.82) < 1e-6);

  // Stage 3 actions + expressions + StyleObjectsWithNPRInk
  call('SetNPRBandingEnabled', { Enable: true });
  call('SetNPRBandingParams', { Bands: 5, Softness: 0.12, Influence: 0.62 });
  call('SetCrosshatchingEnabled', { Enable: true });
  call('SetCrosshatchParams', { Intensity: 0.54, Density: 185 });
  call('StyleObjectsWithNPRInk', { Profile: 'Full', InkThickness: 2.0, CreaseAngle: 28 });
  assert.equal(call('NPRBands'), 5);
  assert.ok(Math.abs(call('HatchIntensity') - 0.54) < 1e-6);
  assert.equal(h.propMesh.children.length, 2, 'StyleObjectsWithNPRInk should add hull & crease children');

  // Stage 4 actions + expression
  call('SetFXBrushEnabled', { Enable: true });
  call('SetFXBrushParams', { Distortion: 1.35, NearScale: 28, FarScale: 11, FarPlane: 1600, PaperGrain: 0.08 });
  assert.ok(Math.abs(call('BrushOutlineDistortion') - 1.35) < 1e-6);

  // Stage 5 actions + expressions
  call('SetSplitTonemapEnabled', { Enable: true });
  call('SetNearFilmicCurve', { BlackPoint: 0.03, WhitePoint: 0.94, Pivot: 0.24, Toe: 0.6, Shoulder: 0.45 });
  call('SetFarFilmicCurve', { BlackPoint: 0.06, WhitePoint: 1.05, Pivot: 0.36, Toe: 0.2, Shoulder: 0.25 });
  call('SetGraduatedFilterEnabled', { Enable: true });
  call('SetGraduatedFilterColors', { TopColor: '170;190;180', BottomColor: '120;105;90', Intensity: 0.41, Vignette: 0.49 });
  assert.ok(Math.abs(call('GraduatedIntensity') - 0.41) < 1e-6);
  assert.ok(Math.abs(call('VignetteIntensity') - 0.49) < 1e-6);

  // Custom preset save/recall + JSON export/import round-trip
  call('SaveCustomPreset', { SlotName: 'MyComicLook' });
  const exportedJson = call('ExportSettingsJSON');
  assert.ok(typeof exportedJson === 'string' && exportedJson.includes('"graphicBlackThreshold":0.31'));

  call('ApplyPreset', { Preset: 'SubtleInkWash' });
  assert.notEqual(Math.round(call('GraphicBlackThreshold') * 100), 31);

  call('ApplyCustomPreset', { SlotName: 'MyComicLook' });
  assert.equal(call('ActivePreset'), 'MyComicLook');
  assert.ok(Math.abs(call('GraphicBlackThreshold') - 0.31) < 1e-6);

  call('ApplyPreset', { Preset: 'SubtleInkWash' });
  call('ApplySettingsFromJSON', { JSONString: exportedJson });
  assert.ok(Math.abs(call('GraphicBlackThreshold') - 0.31) < 1e-6);
  assert.ok(Math.abs(call('VignetteIntensity') - 0.49) < 1e-6);

  // Lifecycle destroy
  call('onDestroy');
  assert.equal(call('IsPassActive'), false);

  // Verify all 57 eventsFunctions were executed at least once
  assert.equal(
    invokedFunctions.size,
    behaviorDef.eventsFunctions.length,
    `Expected all ${behaviorDef.eventsFunctions.length} eventsFunctions to be tested, tested ${invokedFunctions.size}`
  );
});

console.log(`\nAll ${passed} GraphicBlack3D extension tests passed.`);
