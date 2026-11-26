/**
 * test-tween3d.mjs
 * Comprehensive verification suite for Tween3D (v2.6.2).
 *
 * Run:
 *   node "C:\Users\chris\Documents\Projects & Engine Dev\GDevelop_Extensions\Cameras\Tween3D\test-tween3d.mjs"
 */

import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const THREE_PATH = 'C:\\Users\\chris\\AppData\\Local\\Programs\\GDevelop\\resources\\GDJS\\Runtime\\pixi-renderers\\three.js';
const CAMERA_TWEENS_RUNTIME_PATH = path.resolve(here, '..', 'CameraTweens3d', 'CameraTweens3D.runtime.js');

/* ------------------------------------------------------------- Helpers */

let passed = 0;
let failed = 0;

function test(name, fn) {
  try {
    fn();
    passed++;
    console.log(`  PASS  ${name}`);
  } catch (err) {
    failed++;
    console.error(`  FAIL  ${name}\n        ${err && err.stack ? err.stack : err}`);
  }
}

function approx(a, b, tol = 1e-4, label = '') {
  if (Math.abs(a - b) > tol || Number.isNaN(a) || Number.isNaN(b)) {
    assert.fail(`${label ? label + ': ' : ''}expected ${a} ≈ ${b} (tol ${tol}, diff ${Math.abs(a - b)})`);
  }
}

function quatAngleDeg(q1, q2) {
  const d = Math.min(1, Math.abs(q1.x * q2.x + q1.y * q2.y + q1.z * q2.z + q1.w * q2.w));
  return (2 * Math.acos(d)) * (180 / Math.PI);
}

/* ------------------------------------------------------------- Load Real Three.js */

function loadThreeInVm() {
  if (!fs.existsSync(THREE_PATH)) {
    throw new Error(`GDevelop bundled three.js not found at: ${THREE_PATH}`);
  }
  const threeSrc = fs.readFileSync(THREE_PATH, 'utf8');
  const ctx = {
    Math, Number, Array, Object, String, Boolean, Error, TypeError, RangeError,
    Float32Array, Float64Array, Int32Array, Uint16Array, Uint32Array, Uint8Array,
    Map, Set, WeakMap, JSON, Date, RegExp, Promise, console,
    setTimeout, clearTimeout,
    self: null,
    window: null,
  };
  ctx.globalThis = ctx;
  ctx.self = ctx;
  ctx.window = ctx;
  vm.runInNewContext(threeSrc, ctx, { filename: 'three.js' });
  if (!ctx.THREE || !ctx.THREE.PerspectiveCamera) {
    throw new Error('Failed to load THREE from GDevelop bundled three.js');
  }
  return ctx.THREE;
}

const RealTHREE = loadThreeInVm();
globalThis.THREE = RealTHREE;

/* ------------------------------------------------------------- GDJS Sandbox Harness */

function createHarness() {
  const preEventsCallbacks = [];
  const unloadedCallbacks = [];

  class ManuallyResolvableTask {
    constructor() {
      this.isResolved = false;
    }
    resolve() {
      this.isResolved = true;
    }
    update() {
      return this.isResolved;
    }
  }

  const gdjs = {
    toRad: (deg) => deg * (Math.PI / 180),
    toDegrees: (rad) => rad * (180 / Math.PI),
    registerRuntimeScenePreEventsCallback: (cb) => preEventsCallbacks.push(cb),
    registerRuntimeSceneUnloadedCallback: (cb) => unloadedCallbacks.push(cb),
    ManuallyResolvableTask,
  };
  globalThis.gdjs = gdjs;

  const runtimeSrc = fs.readFileSync(path.join(here, 'Tween3D.runtime.js'), 'utf8');
  vm.runInThisContext(runtimeSrc, { filename: 'Tween3D.runtime.js' });
  const T3D = gdjs.__tween3D;
  assert.ok(T3D, 'gdjs.__tween3D must register on load');

  function makeLayer(name = '', opts = {}) {
    const cam = opts.orthographic
      ? new RealTHREE.OrthographicCamera(-640, 640, 360, -360, 0.1, 2000)
      : new RealTHREE.PerspectiveCamera(opts.fov || 45, 16 / 9, 0.1, 2000);
    cam.rotation.order = 'ZYX';

    const state = {
      name,
      width: opts.width || 1280,
      height: opts.height || 720,
      cameraX: opts.x || 0,
      cameraY: opts.y || 0,
      cameraZ: opts.z || 0,
      cameraRotation: opts.rz || 0, // GDevelop degrees, cam.rotation.z = -toRad
      zoomFactor: 1,
      isCameraZDirty: opts.dirtyZ !== undefined ? opts.dirtyZ : true,
      timeScale: 1,
      elapsedMs: 16.6667,
      ortho: !!opts.orthographic,
      invWorldScale: opts.invWorldScale || 0.01,
    };

    if (opts.rx) cam.rotation.x = gdjs.toRad(opts.rx);
    if (opts.ry) cam.rotation.y = gdjs.toRad(opts.ry);

    const syncCamPos = () => {
      const fovArg = state.ortho ? null : cam.fov;
      const zVal = (!state.isCameraZDirty || !fovArg)
        ? state.cameraZ
        : (0.5 * state.height / state.zoomFactor / Math.tan(0.5 * gdjs.toRad(fovArg)));
      cam.position.set(
        state.cameraX * state.invWorldScale,
        -state.cameraY * state.invWorldScale,
        zVal * state.invWorldScale
      );
      cam.rotation.z = -gdjs.toRad(state.cameraRotation);
    };
    syncCamPos();

    const renderer = {
      getThreeCamera: () => cam,
      updatePosition: syncCamPos,
      invalidateRotation: () => {},
      getCameraRotationX: () => gdjs.toDegrees(cam.rotation.x),
      setCameraRotationX: (deg) => { cam.rotation.x = gdjs.toRad(deg); },
      getCameraRotationY: () => gdjs.toDegrees(cam.rotation.y),
      setCameraRotationY: (deg) => { cam.rotation.y = gdjs.toRad(deg); },
      setCamera3DFieldOfView: (fov) => {
        if (!state.ortho) {
          cam.fov = Math.min(Math.max(fov, 0), 180);
        }
      },
      getCamera3DFieldOfView: () => (state.ortho ? 0 : cam.fov),
    };

    const layer = {
      _cam: cam,
      _state: state,
      getName: () => state.name,
      getWidth: () => state.width,
      getHeight: () => state.height,
      getRenderer: () => renderer,
      getElapsedTime: () => state.elapsedMs * state.timeScale,
      setTimeScale: (ts) => { state.timeScale = ts; },
      getCameraX: () => state.cameraX,
      getCameraY: () => state.cameraY,
      setCameraX: (v) => { state.cameraX = v; syncCamPos(); },
      setCameraY: (v) => { state.cameraY = v; syncCamPos(); },
      setCameraZ: (v, fov) => {
        if (fov) {
          const rad = gdjs.toRad(fov);
          const zf = 0.5 * state.height / (v * Math.tan(0.5 * rad));
          if (zf > 0) state.zoomFactor = zf;
        }
        state.cameraZ = v;
        state.isCameraZDirty = false;
        syncCamPos();
      },
      getCameraZ: (fov) => {
        if (!state.isCameraZDirty || !fov) return state.cameraZ;
        return 0.5 * state.height / state.zoomFactor / Math.tan(0.5 * gdjs.toRad(fov));
      },
      setCameraRotation: (deg) => { state.cameraRotation = deg; syncCamPos(); },
      getCameraRotation: () => state.cameraRotation,
      setCameraRotationX: (deg) => renderer.setCameraRotationX(deg),
      getCameraRotationX: () => renderer.getCameraRotationX(),
      setCameraRotationY: (deg) => renderer.setCameraRotationY(deg),
      getCameraRotationY: () => renderer.getCameraRotationY(),
      setCamera3DFieldOfView: (fov) => renderer.setCamera3DFieldOfView(fov),
      getCamera3DFieldOfView: () => renderer.getCamera3DFieldOfView(),
    };
    return layer;
  }

  function makeScene(layersMap) {
    let elapsedMs = 16.6667;
    const deletedObjects = [];
    const scene = {
      _layers: layersMap || new Map([['', makeLayer('')]]),
      _deletedObjects: deletedObjects,
      getLayer: (name = '') => scene._layers.get(name || '') || null,
      getElapsedTime: () => elapsedMs,
      setElapsedMs: (ms) => {
        elapsedMs = ms;
        scene._layers.forEach((l) => { l._state.elapsedMs = ms; });
      },
      getRenderer3DInverseWorldScale: () => 0.01,
      getRenderer3DWorldScale: () => 100,
      markObjectForDeletion: (obj) => { deletedObjects.push(obj); },
      stepPreEvents: (dtSec) => {
        scene.setElapsedMs(dtSec * 1000);
        for (const cb of preEventsCallbacks) cb(scene);
      },
      unload: () => {
        for (const cb of unloadedCallbacks) cb(scene);
      },
    };
    return scene;
  }

  function makeObject3D(opts = {}) {
    let x = opts.x ?? 0;
    let y = opts.y ?? 0;
    let z = opts.z ?? 0;
    let rx = opts.rx ?? 0;
    let ry = opts.ry ?? 0;
    let rz = opts.rz ?? 0;
    const origW = opts.origW ?? 100;
    const origH = opts.origH ?? 100;
    const origD = opts.origD ?? 100;
    let w = opts.w ?? origW;
    let h = opts.h ?? origH;
    let d = opts.d ?? origD;
    const originRatio = opts.originRatio || [0, 0, 0]; // Cube3D default [0,0,0], BottomCenterZ [0.5, 0.5, 0]
    const centerRatio = opts.centerRatio || [0.5, 0.5, 0.5];
    const behaviors = new Map();
    let hidden = !!opts.hidden;

    const obj = {
      id: opts.id ?? Math.floor(Math.random() * 100000),
      name: opts.name || 'Obj3D',
      _livingOnScene: true,
      _behaviors: [],
      getLayer: () => opts.layer || '',
      getElapsedTime: () => (opts.scene ? opts.scene.getLayer(opts.layer || '').getElapsedTime() : 16.6667),
      getX: () => x,
      getY: () => y,
      getZ: () => z,
      setX: (v) => { x = v; },
      setY: (v) => { y = v; },
      setZ: (v) => { z = v; },
      getDrawableX: () => x - w * originRatio[0],
      getDrawableY: () => y - h * originRatio[1],
      getDrawableZ: () => z - d * originRatio[2],
      getCenterX: () => w * centerRatio[0],
      getCenterY: () => h * centerRatio[1],
      getCenterZ: () => d * centerRatio[2],
      getCenterXInScene: () => obj.getDrawableX() + obj.getCenterX(),
      getCenterYInScene: () => obj.getDrawableY() + obj.getCenterY(),
      getCenterZInScene: () => obj.getDrawableZ() + obj.getCenterZ(),
      setCenterPositionInScene: (cx, cy) => {
        x = cx + x - (obj.getDrawableX() + obj.getCenterX());
        y = cy + y - (obj.getDrawableY() + obj.getCenterY());
      },
      setCenterZInScene: (cz) => {
        z = cz + z - (obj.getDrawableZ() + obj.getCenterZ());
      },
      getRotationX: () => rx,
      getRotationY: () => ry,
      getAngle: () => rz,
      setRotationX: (v) => { rx = v; },
      setRotationY: (v) => { ry = v; },
      setAngle: (v) => { rz = v; },
      getWidth: () => w,
      getHeight: () => h,
      getDepth: () => d,
      setWidth: (v) => { w = v; },
      setHeight: (v) => { h = v; },
      setDepth: (v) => { d = v; },
      getScaleX: () => Math.abs(w / origW),
      getScaleY: () => Math.abs(h / origH),
      getScaleZ: () => Math.abs(d / origD),
      setScaleX: (s) => { w = origW * Math.max(0, s); },
      setScaleY: (s) => { h = origH * Math.max(0, s); },
      setScaleZ: (s) => { d = origD * Math.max(0, s); },
      deleteFromScene: () => {
        if (obj._livingOnScene) {
          obj._livingOnScene = false;
          if (opts.scene) opts.scene.markObjectForDeletion(obj);
        }
      },
      hide: (flag) => {
        hidden = flag !== undefined ? !!flag : true;
      },
      isHidden: () => hidden,
      attachBehavior: (name, beh) => {
        behaviors.set(name, beh);
        obj._behaviors.push(beh);
        return beh;
      },
      getBehavior: (name) => behaviors.get(name),
    };
    return obj;
  }

  return { gdjs, T3D, makeLayer, makeScene, makeObject3D };
}

/* ============================================================================
 * 1. CROSS-VERIFICATION AGAINST REAL THREE.JS
 * ========================================================================== */

console.log('\n[1/5] Cross-checking math against GDevelop bundled Three.js');
const h1 = createHarness();
const { math } = h1.T3D;

test('Euler ZYX <-> Quaternion round-trip matches RealTHREE across 25 random + gimbal cases', () => {
  const cases = [
    [0, 0, 0], [30, 0, 0], [0, -45, 0], [0, 0, 120],
    [25, -60, 145], [-85, 42, -175], [10, 90, 35], [-10, -90, 45],
    [180, 0, 0], [0, 89.9999, -180], [45, 89.9999999, 130],
  ];
  // Deterministic LCG for extra coverage
  let seed = 1337;
  const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  for (let i = 0; i < 15; i++) {
    cases.push([(rand() - 0.5) * 360, (rand() - 0.5) * 179, (rand() - 0.5) * 360]);
  }

  const D2R = Math.PI / 180;
  for (const [dx, dy, dz] of cases) {
    const rx = dx * D2R, ry = dy * D2R, rz = dz * D2R;
    const qOurs = math.eulerZYXToQuat(rx, ry, rz);
    const eThree = new RealTHREE.Euler(rx, ry, rz, 'ZYX');
    const qThree = new RealTHREE.Quaternion().setFromEuler(eThree);

    const diffDeg = quatAngleDeg(qOurs, qThree);
    assert.ok(diffDeg < 1e-4, `Quaternion mismatch for (${dx},${dy},${dz}): ${diffDeg} deg`);

    // Compare quatToEulerZYX against Three's Euler.setFromQuaternion
    const eOutOurs = math.quatToEulerZYX(qOurs);
    const eOutThree = new RealTHREE.Euler().setFromQuaternion(qThree, 'ZYX');
    // Verify both reconstructed quaternions match qThree (safe across gimbal lock)
    const qReOurs = new RealTHREE.Quaternion().setFromEuler(new RealTHREE.Euler(eOutOurs.x, eOutOurs.y, eOutOurs.z, 'ZYX'));
    const qReThree = new RealTHREE.Quaternion().setFromEuler(eOutThree);
    assert.ok(quatAngleDeg(qReOurs, qReThree) < 1e-4, `Reconstructed Euler mismatch for (${dx},${dy},${dz})`);
  }
});

test('cameraLookAtQuat matches THREE.PerspectiveCamera.lookAt for Z-up, Y-up, and collinear edge cases', () => {
  const configs = [
    { eye: [0, 0, 100], target: [300, 150, 50], standOnY: false },
    { eye: [-250, 400, 120], target: [100, -150, 80], standOnY: false },
    { eye: [10, 20, 300], target: [-40, 80, 10], standOnY: true },
    { eye: [0, 0, 500], target: [0, 0, 0], standOnY: false }, // straight down Z (collinear with Z+)
    { eye: [0, 500, 0], target: [0, 0, 0], standOnY: true },  // straight along Y (collinear with Y+)
  ];

  for (const cfg of configs) {
    const cam = new RealTHREE.PerspectiveCamera(45, 1, 0.1, 2000);
    cam.rotation.order = 'ZYX';
    if (cfg.standOnY) cam.up.set(0, 1, 0); else cam.up.set(0, 0, 1);
    cam.position.set(cfg.eye[0], -cfg.eye[1], cfg.eye[2]);
    cam.lookAt(cfg.target[0], -cfg.target[1], cfg.target[2]);

    const qOurs = math.cameraLookAtQuat(
      cfg.eye[0], cfg.eye[1], cfg.eye[2],
      cfg.target[0], cfg.target[1], cfg.target[2],
      cfg.standOnY, 0, null
    );
    const angleDiff = quatAngleDeg(qOurs, cam.quaternion);
    assert.ok(angleDiff < 1e-3, `LookAt mismatch for ${JSON.stringify(cfg)}: ${angleDiff} deg`);
  }

  // Zero-distance fallback preserves fallbackQuat
  const fb = math.eulerZYXToQuat(0.3, 0.2, -0.5);
  const qZero = math.cameraLookAtQuat(10, 20, 30, 10, 20, 30, false, 0, fb);
  assert.ok(quatAngleDeg(qZero, fb) < 1e-6);
});

test('markerCameraQuat matches InGameCamera3D syncTransform across all 6 axes', () => {
  const AXIS_VECS = {
    '+X': [1, 0, 0], '-X': [-1, 0, 0],
    '+Y': [0, 1, 0], '-Y': [0, -1, 0],
    '+Z': [0, 0, 1], '-Z': [0, 0, -1],
  };

  for (const axis of Object.keys(AXIS_VECS)) {
    const marker = h1.makeObject3D({ x: 100, y: 200, z: 50, rx: 12, ry: -18, rz: 42 });
    const qOurs = math.markerCameraQuat(marker, axis, 0);

    // Reference via RealTHREE matching InGameCamera3D.runtime.js (and -Y up for +-Z)
    const e = new RealTHREE.Euler(gdjs.toRad(12), gdjs.toRad(-18), gdjs.toRad(42), 'ZYX');
    const m4 = new RealTHREE.Matrix4().makeRotationFromEuler(e);
    const av = AXIS_VECS[axis];
    const fwd = new RealTHREE.Vector3(av[0], av[1], av[2]).applyMatrix4(m4);
    const upL = (axis === '+Z' || axis === '-Z') ? new RealTHREE.Vector3(0, -1, 0) : new RealTHREE.Vector3(0, 0, 1);
    const up = upL.applyMatrix4(m4);

    const refCam = new RealTHREE.PerspectiveCamera();
    refCam.rotation.order = 'ZYX';
    refCam.position.set(150, -250, 100);
    refCam.up.set(up.x, -up.y, up.z);
    refCam.lookAt(150 + fwd.x, -250 - fwd.y, 100 + fwd.z);

    assert.ok(quatAngleDeg(qOurs, refCam.quaternion) < 1e-4, `Marker axis ${axis} mismatch`);
  }
});

test('objectLookAtQuat aligns every ForwardAxis (+X/-X/+Y/-Y/+Z/-Z) onto target vector', () => {
  const AXIS_VECS = {
    '+X': [1, 0, 0], '-X': [-1, 0, 0],
    '+Y': [0, 1, 0], '-Y': [0, -1, 0],
    '+Z': [0, 0, 1], '-Z': [0, 0, -1],
  };
  const targets = [
    [200, 150, 75],
    [-120, 80, -40],
    [0, 0, 300], // straight up +Z
  ];

  for (const target of targets) {
    const len = Math.hypot(target[0], target[1], target[2]);
    const exp = [target[0] / len, target[1] / len, target[2] / len];

    for (const [axis, localVec] of Object.entries(AXIS_VECS)) {
      const q = math.objectLookAtQuat(0, 0, 0, target[0], target[1], target[2], axis, null);
      // Verify via RealTHREE Euler ZYX round-trip (as A_RuntimeObject3DRenderer applies)
      const e = math.quatToEulerZYX(q);
      const qThree = new RealTHREE.Quaternion().setFromEuler(new RealTHREE.Euler(e.x, e.y, e.z, 'ZYX'));
      const vThree = new RealTHREE.Vector3(localVec[0], localVec[1], localVec[2]).applyQuaternion(qThree);

      approx(vThree.x, exp[0], 1e-4, `${axis} X for ${target}`);
      approx(vThree.y, exp[1], 1e-4, `${axis} Y for ${target}`);
      approx(vThree.z, exp[2], 1e-4, `${axis} Z for ${target}`);
    }
  }
});

test('slerpQuatUnclamped matches THREE.Quaternion.slerp on [0,1] and overshoots cleanly', () => {
  const q0 = math.eulerZYXToQuat(0, 0, -350 * Math.PI / 180);
  const q1 = math.eulerZYXToQuat(0, 0, -10 * Math.PI / 180);
  const tq0 = new RealTHREE.Quaternion(q0.x, q0.y, q0.z, q0.w);
  const tq1 = new RealTHREE.Quaternion(q1.x, q1.y, q1.z, q1.w);

  for (const t of [0, 0.25, 0.5, 0.75, 1]) {
    const r = math.slerpQuatUnclamped(q0, q1, t);
    const ref = tq0.clone().slerp(tq1, t);
    assert.ok(quatAngleDeg(r, ref) < 1e-4, `SLERP mismatch at t=${t}`);
  }

  // Overshoot at t=1.2 goes slightly beyond 10 deg to ~14 deg (20 * 1.2 = 24 deg past 350 -> 14 deg)
  const over = math.slerpQuatUnclamped(q0, q1, 1.2);
  const e = math.quatToEulerZYX(over);
  const degZ = -e.z * (180 / Math.PI);
  approx(((degZ % 360) + 360) % 360, 14, 1e-3, 'Unclamped SLERP overshoot angle');
});

/* ============================================================================
 * 2. CAMERA TWEEN FUNCTIONAL TESTS
 * ========================================================================== */

console.log('\n[2/5] Camera tweening, markers, look-at, orbit, splines & control');

test('TweenCameraRotation3D takes 20 deg shortest arc from 350 -> 10 and supports easeOutBack', () => {
  const h = createHarness();
  const scene = h.makeScene();
  const layer = scene.getLayer('');
  layer.setCameraRotation(350);

  h.T3D.tweenCameraRotation(scene, 'rot', '', 0, 0, 10, 'linear', 1.0);
  scene.stepPreEvents(0.5);
  const midRot = ((layer.getCameraRotation() % 360) + 360) % 360;
  approx(midRot, 0, 1e-3, 'Midpoint of 350 -> 10 must cross 0, not 180');

  scene.stepPreEvents(0.5);
  assert.ok(h.T3D.cameraTweenHasFinished(scene, 'rot'));
  const endRot = ((layer.getCameraRotation() % 360) + 360) % 360;
  approx(endRot, 10, 1e-3, 'End rotation');

  // Test easeOutBack overshoot
  layer.setCameraRotation(0);
  h.T3D.tweenCameraRotation(scene, 'back', '', 0, 0, 90, 'easeOutBack', 1.0);
  scene.stepPreEvents(0.6); // easeOutBack peaks above 1.0 around t=0.6
  assert.ok(layer.getCameraRotation() > 90, `Expected overshoot > 90 deg, got ${layer.getCameraRotation()}`);
  scene.stepPreEvents(0.4);
  approx(layer.getCameraRotation(), 90, 1e-3, 'Settles exactly at 90');
});

test('Disjoint channels (Position + LookAt + FOV) compose cleanly in parallel', () => {
  const h = createHarness();
  const scene = h.makeScene();
  const layer = scene.getLayer('');
  layer.setCameraX(0); layer.setCameraY(0); layer.setCameraZ(500, 45);

  h.T3D.tweenCameraPosition(scene, 'pos', '', 300, 0, 200, 'easeInOutQuad', 1.0);
  h.T3D.tweenCameraLookAtPosition(scene, 'look', '', 300, 400, 0, false, 0, 'linear', 1.0);
  h.T3D.tweenCameraFOV(scene, 'fov', '', 32, 'easeOutSine', 1.0);

  for (let i = 0; i < 10; i++) scene.stepPreEvents(0.1);

  approx(layer.getCameraX(), 300, 1e-3, 'pos X');
  approx(layer.getCameraY(), 0, 1e-3, 'pos Y');
  approx(layer.getCameraZ(layer.getCamera3DFieldOfView()), 200, 1e-3, 'pos Z');
  approx(layer.getCamera3DFieldOfView(), 32, 1e-3, 'FOV');

  // Verify camera actually points toward (300, 400, 0) from (300, 0, 200)
  const expectedQ = math.cameraLookAtQuat(300, 0, 200, 300, 400, 0, false, 0, null);
  assert.ok(quatAngleDeg(layer._cam.quaternion, expectedQ) < 1e-3, 'Final look direction matches target');
});

test('TweenCameraTransform3D writes FOV before Z and respects TargetFOV=0', () => {
  const h = createHarness();
  const scene = h.makeScene();
  const layer = scene.getLayer('');
  layer.setCamera3DFieldOfView(50);

  h.T3D.tweenCameraTransform(scene, 'shot1', '', 100, -50, 250, 15, 0, 30, 0, 'linear', 0.5);
  scene.stepPreEvents(0.5);
  approx(layer.getCamera3DFieldOfView(), 50, 1e-4, 'TargetFOV=0 preserves FOV');
  approx(layer.getCameraZ(50), 250, 1e-4, 'Z');

  h.T3D.tweenCameraTransform(scene, 'shot2', '', -100, 200, 180, -10, 5, -20, 35, 'linear', 0);
  assert.ok(h.T3D.cameraTweenHasFinished(scene, 'shot2'), 'Duration=0 finishes immediately');
  approx(layer.getCamera3DFieldOfView(), 35, 1e-4, 'TargetFOV=35 updates FOV');
  approx(layer.getCameraX(), -100, 1e-4, 'Instant cut X');
  approx(layer.getCameraY(), 200, 1e-4, 'Instant cut Y');
  approx(layer.getCameraZ(35), 180, 1e-4, 'Instant cut Z');
});

test('TweenCameraToMarker3D cuts (dur=0), blends (dur=1), and tracks moving markers', () => {
  const h = createHarness();
  const scene = h.makeScene();
  const layer = scene.getLayer('');
  const marker = h.makeObject3D({ x: 400, y: 100, z: 120, w: 0, h: 0, d: 0, rx: 5, ry: -10, rz: 90 });

  // Instant cut
  h.T3D.tweenCameraToMarker(scene, 'cut', '', marker, '+X', 0, 'linear', 0, false);
  assert.ok(h.T3D.cameraTweenHasFinished(scene, 'cut'));
  approx(layer.getCameraX(), 400, 1e-4);
  approx(layer.getCameraY(), 100, 1e-4);
  approx(layer.getCameraZ(45), 120, 1e-4);
  assert.ok(quatAngleDeg(layer._cam.quaternion, math.markerCameraQuat(marker, '+X', 0)) < 1e-3);

  // Moving marker tracking
  const marker2 = h.makeObject3D({ x: 0, y: 0, z: 0, w: 0, h: 0, d: 0, rx: 0, ry: 0, rz: 0 });
  h.T3D.tweenCameraToMarker(scene, 'blend', '', marker2, '+Y', 60, 'linear', 1.0, true);
  scene.stepPreEvents(0.5);
  marker2.setX(200);
  marker2.setZ(300);
  marker2.setAngle(45);
  scene.stepPreEvents(0.5);

  approx(layer.getCameraX(), 200, 1e-3, 'Tracked marker X');
  approx(layer.getCameraZ(60), 300, 1e-3, 'Tracked marker Z');
  approx(layer.getCamera3DFieldOfView(), 60, 1e-3, 'Marker FOV');
  assert.ok(quatAngleDeg(layer._cam.quaternion, math.markerCameraQuat(marker2, '+Y', 0)) < 1e-3);
});

test('TweenCameraLookAtObject3D tracks moving target with head offset and handles mid-tween deletion', () => {
  const h = createHarness();
  const scene = h.makeScene();
  const layer = scene.getLayer('');
  layer.setCameraX(0); layer.setCameraY(-300); layer.setCameraZ(150, 45);

  const actor = h.makeObject3D({
    x: 0, y: 0, z: 0, w: 60, h: 60, d: 180,
    originRatio: [0.5, 0.5, 0], centerRatio: [0.5, 0.5, 0.5], // BottomCenterZ + ObjectCenter -> centerZ = 90
  });

  h.T3D.tweenCameraLookAtObject(scene, 'lookActor', '', actor, 0, 0, 70, false, 8, true, 'linear', 1.0);
  scene.stepPreEvents(0.4);
  actor.setX(120);
  actor.setY(40);
  scene.stepPreEvents(0.3);
  // Destroy actor mid-tween before last step
  actor.deleteFromScene();
  scene.stepPreEvents(0.3);

  assert.ok(h.T3D.cameraTweenHasFinished(scene, 'lookActor'));
  // Final aim should match cached position (120, 40, 90+70=160) with roll 8 deg
  const expQ = math.cameraLookAtQuat(0, -300, 150, 120, 40, 160, false, 8, null);
  assert.ok(quatAngleDeg(layer._cam.quaternion, expQ) < 1e-3, 'Gracefully uses last cached position when destroyed');
});

test('OrbitCameraAroundPosition3D and OrbitCameraAroundObject3D (Relative & Absolute, off-target blend)', () => {
  const h = createHarness();
  const scene = h.makeScene();
  const layer = scene.getLayer('');

  // Start at (200, 0, 0) looking AWAY (0,0,0 rot) so initial orientation != lookAt
  layer.setCameraX(200); layer.setCameraY(0); layer.setCameraZ(0, 45);
  const startQuatBefore = layer._cam.quaternion.clone();

  h.T3D.orbitCameraAroundPosition(scene, 'orbRel', '', 0, 0, 0, 'Relative (By delta)', 100, 90, 30, 0, 'linear', 1.0);
  // At tiny first step, position & orientation shouldn't snap violently away from startQuatBefore
  scene.stepPreEvents(0.001);
  assert.ok(quatAngleDeg(layer._cam.quaternion, startQuatBefore) < 2, 'No initial snap when starting off-target');

  scene.stepPreEvents(0.999);
  // End: dist = 200+100 = 300, az = 0+90 = 90 deg, el = 30 deg
  const expX = 300 * Math.cos(30 * Math.PI / 180) * Math.cos(90 * Math.PI / 180);
  const expY = 300 * Math.cos(30 * Math.PI / 180) * Math.sin(90 * Math.PI / 180);
  const expZ = 300 * Math.sin(30 * Math.PI / 180);
  approx(layer.getCameraX(), expX, 1e-2, 'Orbit X');
  approx(layer.getCameraY(), expY, 1e-2, 'Orbit Y');
  approx(layer.getCameraZ(45), expZ, 1e-2, 'Orbit Z');
  const expLook = math.cameraLookAtQuat(expX, expY, expZ, 0, 0, 0, false, 0, null);
  assert.ok(quatAngleDeg(layer._cam.quaternion, expLook) < 1e-2, 'Orbit looks dead-center at target');

  // Absolute mode around moving object
  const actor = h.makeObject3D({ x: 50, y: 50, z: 0, w: 0, h: 0, d: 0 });
  h.T3D.orbitCameraAroundObject(scene, 'orbAbs', '', actor, 0, 0, 80, 'Absolute (To angle)', 400, -90, 15, 5, true, 'linear', 1.0);
  scene.stepPreEvents(0.5);
  actor.setX(150);
  scene.stepPreEvents(0.5);

  const cX = 150, cY = 50, cZ = 80;
  const oX = cX + 400 * Math.cos(15 * Math.PI / 180) * Math.cos(-90 * Math.PI / 180);
  const oY = cY + 400 * Math.cos(15 * Math.PI / 180) * Math.sin(-90 * Math.PI / 180);
  const oZ = cZ + 400 * Math.sin(15 * Math.PI / 180);
  approx(layer.getCameraX(), oX, 1e-2, 'Tracked Orbit X');
  approx(layer.getCameraY(), oY, 1e-2, 'Tracked Orbit Y');
  approx(layer.getCameraZ(45), oZ, 1e-2, 'Tracked Orbit Z');
  const expLook2 = math.cameraLookAtQuat(oX, oY, oZ, cX, cY, cZ, false, 5, null);
  assert.ok(quatAngleDeg(layer._cam.quaternion, expLook2) < 1e-2, 'Tracked orbit aim + roll');
});

test('3D Spline paths: edge cases, JSON load, constant arc-length speed, tangent & look-at dolly', () => {
  const h = createHarness();
  const scene = h.makeScene();
  const layer = scene.getLayer('');

  // Empty path safe no-op
  assert.equal(h.T3D.getPathPointCount(scene, 'empty'), 0);
  assert.equal(h.T3D.getPathLength(scene, 'empty', false), 0);
  h.T3D.tweenCameraAlongPath(scene, 'noop', '', 'empty', false, false, 0, 1, 'linear', 1);
  assert.equal(h.T3D.cameraTweenExists(scene, 'noop'), false);

  // 1-point & 2-point splines
  h.T3D.addPathPoint(scene, 'p1', 10, 20, 30);
  assert.equal(h.T3D.getPathLength(scene, 'p1', false), 0);
  h.T3D.addPathPoint(scene, 'p2', 0, 0, 0);
  h.T3D.addPathPoint(scene, 'p2', 300, 400, 0);
  approx(h.T3D.getPathLength(scene, 'p2', false), 500, 1e-4, '2-point length');

  // Unequal segment lengths (100 vs 900) should still move at constant speed!
  h.T3D.loadPathFromJSON(scene, 'unequal', '[[0,0,0],[100,0,0],[1000,0,0]]');
  assert.equal(h.T3D.getPathPointCount(scene, 'unequal'), 3);
  h.T3D.loadPathFromJSON(scene, 'dolly', JSON.stringify([
    { x: 0, y: 0, z: 100 },
    { x: 0, y: 0, z: 100 }, // duplicate consecutive point should be filtered cleanly
    { x: 100, y: 0, z: 100 },
    { x: 1000, y: 100, z: 200 },
    { x: 1300, y: -50, z: 150 },
  ]));

  const actor = h.makeObject3D({ x: 600, y: 300, z: 50, w: 0, h: 0, d: 0 });
  h.T3D.tweenCameraAlongPathLookingAtObject(scene, 'dollyShot', '', 'dolly', actor, 0, 0, 50, false, false, 'linear', 1.0);

  const positions = [];
  for (let i = 0; i < 10; i++) {
    scene.stepPreEvents(0.1);
    positions.push([layer.getCameraX(), layer.getCameraY(), layer.getCameraZ(45)]);
  }
  const stepDists = [];
  for (let i = 1; i < positions.length; i++) {
    stepDists.push(Math.hypot(
      positions[i][0] - positions[i - 1][0],
      positions[i][1] - positions[i - 1][1],
      positions[i][2] - positions[i - 1][2]
    ));
  }
  const avg = stepDists.reduce((a, b) => a + b, 0) / stepDists.length;
  for (const sd of stepDists) {
    assert.ok(Math.abs(sd - avg) / avg < 0.03, `Step distance ${sd.toFixed(2)} varied too much from avg ${avg.toFixed(2)}`);
  }

  // Closed loop wraps smoothly
  h.T3D.loadPathFromJSON(scene, 'loop', '[[100,0,0],[0,100,0],[-100,0,0],[0,-100,0]]');
  assert.ok(h.T3D.getPathLength(scene, 'loop', true) > 500);
  h.T3D.tweenCameraAlongPath(scene, 'loopCam', '', 'loop', true, true, 0, 1, 'linear', 1.0);
  scene.stepPreEvents(1.0);
  approx(layer.getCameraX(), 100, 1e-2, 'Closed loop returns to start X');
  approx(layer.getCameraY(), 0, 1e-2, 'Closed loop returns to start Y');

  // Regression: starting TweenCameraAlongPathLookingAtObject3D or followTangent from opposite side must NOT swing off target
  layer.setCameraX(1200); layer.setCameraY(600); layer.setCameraZ(200, 45);
  layer.setCameraRotationX(0); layer.setCameraRotationY(0); layer.setCameraRotation(180);
  h.T3D.tweenCameraAlongPathLookingAtObject(scene, 'noSwingLook', '', 'dolly', actor, 0, 0, 50, false, false, 'linear', 1.0);
  for (const stepDt of [0.01, 0.49, 0.5]) {
    scene.stepPreEvents(stepDt);
    const ex = layer.getCameraX(), ey = layer.getCameraY(), ez = layer.getCameraZ(45);
    const qExp = math.cameraLookAtQuat(ex, ey, ez, actor.getCenterXInScene(), actor.getCenterYInScene(), actor.getCenterZInScene() + 50, false, 0, null);
    assert.ok(quatAngleDeg(layer._cam.quaternion, qExp) < 1e-2, `LookAt dolly stayed locked on target after +${stepDt}s`);
  }

  // followTangent starting from opposite orientation must also align immediately with path tangent
  layer.setCameraX(-500); layer.setCameraY(500); layer.setCameraZ(300, 45);
  layer.setCameraRotationX(20); layer.setCameraRotationY(-10); layer.setCameraRotation(-150);
  h.T3D.loadPathFromJSON(scene, 'tangentLine', '[[0,0,100],[200,0,100],[400,200,150]]');
  const tanSpline = math.compileSpline([{ x: 0, y: 0, z: 100 }, { x: 200, y: 0, z: 100 }, { x: 400, y: 200, z: 150 }], false);
  h.T3D.tweenCameraAlongPath(scene, 'noSwingTan', '', 'tangentLine', false, true, 0, 1, 'linear', 1.0);
  for (const frac of [0.01, 0.5]) {
    scene.stepPreEvents(frac === 0.01 ? 0.01 : 0.49);
    const p = tanSpline.sampleAt(frac);
    const t = tanSpline.sampleTangent(frac);
    const qExp = math.cameraLookAtQuat(p.x, p.y, p.z, p.x + t[0], p.y + t[1], p.z + t[2], false, 0, null);
    assert.ok(quatAngleDeg(layer._cam.quaternion, qExp) < 1e-2, `followTangent aligned directly at u=${frac}`);
  }
});

test('Control lifecycle: Pause, Resume, Stop (jump/no-jump), Remove, StopAllOnLayer, cubic-bezier, Unload', () => {
  const h = createHarness();
  const uiLayer = h.makeLayer('UI3D');
  const scene = h.makeScene(new Map([['', h.makeLayer('')], ['UI3D', uiLayer]]));
  const baseLayer = scene.getLayer('');

  h.T3D.tweenCameraPosition(scene, 't1', '', 100, 0, 0, 'cubic-bezier(0.22, 1, 0.36, 1)', 1.0);
  h.T3D.tweenCameraPosition(scene, 't2', 'UI3D', 500, 0, 0, 'linear', 1.0);

  scene.stepPreEvents(0.5);
  const xAtPause = baseLayer.getCameraX();
  assert.ok(xAtPause > 50, 'cubic-bezier(0.22,1,0.36,1) should ease out past 50 at t=0.5');
  approx(h.T3D.cameraTweenProgress(scene, 't1'), 0.5, 1e-4);
  assert.ok(h.T3D.cameraTweenEasedProgress(scene, 't1') > 0.5);

  h.T3D.pauseCameraTween(scene, 't1');
  assert.equal(h.T3D.cameraTweenIsPlaying(scene, 't1'), false);
  scene.stepPreEvents(0.3);
  approx(baseLayer.getCameraX(), xAtPause, 1e-6, 'Paused tween stays frozen');

  h.T3D.resumeCameraTween(scene, 't1');
  assert.equal(h.T3D.cameraTweenIsPlaying(scene, 't1'), true);

  // Stop only UI3D layer without jumping (t2 ran 0.5s + 0.3s while t1 was paused -> 400)
  h.T3D.stopAllCameraTweensOnLayer(scene, 'UI3D', false);
  assert.equal(h.T3D.cameraTweenHasFinished(scene, 't2'), true);
  approx(uiLayer.getCameraX(), 400, 1e-2);
  assert.equal(h.T3D.cameraTweenIsPlaying(scene, 't1'), true, 'Base layer tween unaffected');

  // Stop t1 with jumpToEnd = true
  h.T3D.stopCameraTween(scene, 't1', true);
  assert.equal(h.T3D.cameraTweenHasFinished(scene, 't1'), true);
  approx(baseLayer.getCameraX(), 100, 1e-4);

  // Ease3D helper
  approx(h.T3D.easeValue('cubic-bezier(0.22, 1, 0.36, 1)', 10, 110, 0), 10, 1e-5);
  approx(h.T3D.easeValue('cubic-bezier(0.22, 1, 0.36, 1)', 10, 110, 1), 110, 1e-5);
  assert.ok(h.T3D.easeValue('easeInQuad', 0, 100, 0.5) < 50);

  // Remove & Unload cleanup
  h.T3D.removeAllCameraTweensOnLayer(scene, 'UI3D');
  assert.equal(h.T3D.cameraTweenExists(scene, 't2'), false);
  scene.unload();
  assert.equal(h.T3D.cameraTweenExists(scene, 't1'), false);
});

test('Unnamed camera tweens stay independent across layers and still replace overlapping channels', () => {
  const h = createHarness();
  const scene = h.makeScene(new Map([
    ['', h.makeLayer('')], ['Other', h.makeLayer('Other')], ['Reserved', h.makeLayer('Reserved')],
  ]));
  // Explicit identifiers must remain usable even if they resemble an internal auto-name.
  h.T3D.tweenCameraPosition(scene, '__t3d_auto_cam_1', 'Reserved', 900, 0, 100, 'linear', 1);
  h.T3D.tweenCameraPosition(scene, '', '', 100, 0, 100, 'linear', 1);
  h.T3D.tweenCameraPosition(scene, '', 'Other', 200, 0, 100, 'linear', 1);
  h.T3D.tweenCameraFOV(scene, '', '', 60, 'linear', 1);
  assert.equal(h.T3D.cameraTweenIsPlaying(scene, '__t3d_auto_cam_1'), true);
  assert.equal(h.T3D.cameraTweenIsPlaying(scene, '__t3d_auto_cam_2'), true);
  const cancelledTask = new h.gdjs.ManuallyResolvableTask();
  h.T3D.awaitCameraTween(scene, '__t3d_auto_cam_2', cancelledTask);
  h.T3D.tweenCameraPosition(scene, '', '', 300, 0, 100, 'linear', 1);
  assert.equal(cancelledTask.isResolved, true, 'Overlapping camera channels still cancel awaited tweens');
  assert.equal(h.T3D.cameraTweenHasFinished(scene, '__t3d_auto_cam_2'), false);
  scene.stepPreEvents(1);
  approx(scene.getLayer('').getCameraX(), 300);
  approx(scene.getLayer('Other').getCameraX(), 200);
  approx(scene.getLayer('Reserved').getCameraX(), 900);
  approx(scene.getLayer('').getCamera3DFieldOfView(), 60);
  assert.equal(h.T3D.cameraTweenHasFinished(scene, '__t3d_auto_cam_1'), true, 'Named completion remains queryable');
  for (const id of [3, 4, 5]) {
    assert.equal(h.T3D.cameraTweenExists(scene, '__t3d_auto_cam_' + id), false, 'Finished anonymous camera entries are released');
  }
});

test('Unnamed object position and rotation compose and release their completed entries', () => {
  const h = createHarness();
  const scene = h.makeScene();
  const obj = h.makeObject3D({ scene });
  const beh = obj.attachBehavior('Tween3D', { owner: obj });
  h.T3D.initBehavior(obj, beh, {});
  h.T3D.tweenObjectSize(scene, obj, beh, '__t3d_auto_obj_1', 100, 100, 100, 'linear', 1, false);
  h.T3D.tweenObjectPosition(scene, obj, beh, '', 100, 200, 300, 'linear', 1, false);
  h.T3D.tweenObjectRotation(scene, obj, beh, '', 0, 0, 90, 'linear', 1, false);
  const doneTask = new h.gdjs.ManuallyResolvableTask();
  h.T3D.awaitObjectTween(beh, '__t3d_auto_obj_2', doneTask);
  assert.equal(doneTask.isResolved, false, 'Unnamed position remains active alongside rotation');
  scene.setElapsedMs(500);
  h.T3D.stepBehavior(scene, obj, beh);
  approx(obj.getX(), 50);
  approx(obj.getAngle(), 45);
  h.T3D.stepBehavior(scene, obj, beh);
  approx(obj.getX(), 100);
  approx(obj.getY(), 200);
  approx(obj.getZ(), 300);
  approx(obj.getAngle(), 90);
  assert.equal(doneTask.isResolved, true);
  assert.equal(h.T3D.objectTweenHasFinished(beh, '__t3d_auto_obj_1'), true);
  for (const id of [2, 3]) {
    assert.equal(h.T3D.objectTweenExists(beh, '__t3d_auto_obj_' + id), false, 'Finished anonymous object entries are released');
  }
});

test('Zero-duration and stopped unnamed tweens release their entries', () => {
  const h = createHarness();
  const scene = h.makeScene();
  const obj = h.makeObject3D({ scene });
  const beh = obj.attachBehavior('Tween3D', { owner: obj });
  h.T3D.initBehavior(obj, beh, {});
  h.T3D.tweenCameraPosition(scene, '', '', 100, 0, 100, 'linear', 0);
  h.T3D.tweenObjectPosition(scene, obj, beh, '', 200, 0, 0, 'linear', 0, false);
  approx(scene.getLayer('').getCameraX(), 100);
  approx(obj.getX(), 200);
  assert.equal(h.T3D.cameraTweenExists(scene, '__t3d_auto_cam_1'), false);
  assert.equal(h.T3D.objectTweenExists(beh, '__t3d_auto_obj_2'), false);
  h.T3D.tweenCameraPosition(scene, '', '', 300, 0, 100, 'linear', 1);
  h.T3D.tweenObjectPosition(scene, obj, beh, '', 400, 0, 0, 'linear', 1, false);
  h.T3D.stopAllCameraTweens(scene, false);
  h.T3D.stopAllObjectTweens(beh, false);
  scene.setElapsedMs(0);
  h.T3D.stepScene(scene);
  h.T3D.stepBehavior(scene, obj, beh);
  assert.equal(h.T3D.cameraTweenExists(scene, '__t3d_auto_cam_3'), false);
  assert.equal(h.T3D.objectTweenExists(beh, '__t3d_auto_obj_4'), false);
  approx(scene.getLayer('').getCameraX(), 100);
  approx(obj.getX(), 200);
});

test('Two distinct path points remain an open segment when Closed is enabled', () => {
  const h = createHarness();
  const scene = h.makeScene();
  const points = [{ x: 0, y: 0, z: 0 }, { x: 100, y: 0, z: 0 }];
  const spline = h.T3D.math.compileSpline(points, true);
  const deduped = h.T3D.math.compileSpline([points[0], points[1], points[1]], true);
  for (const u of [-0.2, 0, 0.99, 1, 1.2]) {
    approx(spline.sampleAt(u).x, u * 100, 1e-6, 'No wrapping or endpoint teleport');
    approx(deduped.sampleAt(u).x, u * 100, 1e-6, 'Rule uses distinct points');
    approx(spline.sampleTangent(u)[0], 1);
  }
  h.T3D.loadPathFromJSON(scene, 'two', '[[0,0,0],[100,0,0]]');
  approx(h.T3D.getPathLength(scene, 'two', true), 100);
  h.T3D.tweenCameraAlongPath(scene, 'camera', '', 'two', true, true, 0, 1, 'linear', 1);
  const obj = h.makeObject3D({ scene, w: 0, h: 0, d: 0 });
  const beh = obj.attachBehavior('Tween3D', { owner: obj });
  h.T3D.initBehavior(obj, beh, {});
  h.T3D.tweenObjectAlongPath(scene, obj, beh, 'object', 'two', true, true, '+X', 0, 1, 'linear', 1, false, false);
  for (const ms of [990, 10]) {
    scene.setElapsedMs(ms);
    h.T3D.stepScene(scene);
    h.T3D.stepBehavior(scene, obj, beh);
  }
  approx(scene.getLayer('').getCameraX(), 100);
  approx(obj.getX(), 100);
  h.T3D.setCameraPositionOnPath(scene, '', 'two', 1, 20, true, true);
  h.T3D.setObjectPositionOnPath(scene, obj, 'two', 1, 20, true, '+X', true, false);
  approx(scene.getLayer('').getCameraX(), 120);
  approx(obj.getX(), 120);
});

test('v2.0.0 channel auto-cancellation, auto-naming, global controls & async AwaitCameraTween3D', () => {
  const h = createHarness();
  const layers = new Map([
    ['', h.makeLayer('', { fov: 45 })],
    ['UI3D', h.makeLayer('UI3D', { fov: 45 })],
  ]);
  const scene = h.makeScene(layers);
  const marker = h.makeObject3D({ scene, x: 300, y: 150, z: 80, w: 0, h: 0, d: 0, rz: 90 });

  assert.equal(h.T3D.VERSION, '2.6.2');

  // Start disjoint channels on base layer + another tween on UI3D
  h.T3D.tweenCameraPosition(scene, 't_p', '', 100, 0, 200, 'linear', 2);
  h.T3D.tweenCameraLookAtPosition(scene, 't_r', '', 100, 100, 0, false, 0, 'linear', 2);
  h.T3D.tweenCameraFOV(scene, 't_f', '', 60, 'linear', 2);
  h.T3D.tweenCameraPosition(scene, 'ui', 'UI3D', 50, 50, 100, 'linear', 2);
  assert.equal(h.T3D.cameraTweenIsPlaying(scene, 't_p'), true);
  assert.equal(h.T3D.cameraTweenIsPlaying(scene, 't_r'), true);
  assert.equal(h.T3D.cameraTweenIsPlaying(scene, 't_f'), true);
  assert.equal(h.T3D.cameraTweenIsPlaying(scene, 'ui'), true);

  // Await task on t_p is unresolved while playing; resolves when cancelled by conflicting tween
  const replacedTask = new h.gdjs.ManuallyResolvableTask();
  h.T3D.awaitCameraTween(scene, 't_p', replacedTask);
  assert.equal(replacedTask.isResolved, false);

  // TweenCameraToMarker3D touches POS|ROT|FOV on '' -> auto-cancels t_p, t_r, t_f, preserves 'ui' on 'UI3D'
  h.T3D.tweenCameraToMarker(scene, 'shot', '', marker, '+X', 35, 'linear', 0.5, false);
  assert.equal(replacedTask.isResolved, true, 'Replaced tween resolves awaited task');
  assert.equal(h.T3D.cameraTweenExists(scene, 't_p'), false);
  assert.equal(h.T3D.cameraTweenHasFinished(scene, 't_p'), false);
  assert.equal(h.T3D.cameraTweenExists(scene, 't_r'), false);
  assert.equal(h.T3D.cameraTweenExists(scene, 't_f'), false);
  assert.equal(h.T3D.cameraTweenIsPlaying(scene, 'shot'), true);
  assert.equal(h.T3D.cameraTweenIsPlaying(scene, 'ui'), true);

  const shotTask = new h.gdjs.ManuallyResolvableTask();
  h.T3D.awaitCameraTween(scene, 'shot', shotTask);
  assert.equal(shotTask.isResolved, false);

  scene.setElapsedMs(500);
  h.T3D.stepScene(scene);
  assert.equal(h.T3D.cameraTweenHasFinished(scene, 'shot'), true);
  assert.equal(shotTask.isResolved, true, 'Finished tween resolves awaited task');
  approx(scene.getLayer('').getCamera3DFieldOfView(), 35, 1e-3);

  // Already-finished or missing tween resolves immediately
  const immediateDone = new h.gdjs.ManuallyResolvableTask();
  h.T3D.awaitCameraTween(scene, 'shot', immediateDone);
  assert.equal(immediateDone.isResolved, true);
  const immediateMissing = new h.gdjs.ManuallyResolvableTask();
  h.T3D.awaitCameraTween(scene, 'no_such_tween', immediateMissing);
  assert.equal(immediateMissing.isResolved, true);

  // Auto-naming (empty Name) + pauseAll/resumeAll/anyPlaying/stopAll/removeAll
  h.T3D.removeAllCameraTweens(scene);
  assert.equal(h.T3D.anyCameraTweenIsPlaying(scene), false);
  h.T3D.tweenCameraPosition(scene, '', '', 500, 0, 120, 'linear', 1.0);
  assert.equal(h.T3D.anyCameraTweenIsPlaying(scene), true);

  h.T3D.pauseAllCameraTweens(scene, '');
  assert.equal(h.T3D.anyCameraTweenIsPlaying(scene), false);
  h.T3D.resumeAllCameraTweens(scene, '');
  assert.equal(h.T3D.anyCameraTweenIsPlaying(scene), true);

  h.T3D.stopAllCameraTweens(scene, true);
  assert.equal(h.T3D.anyCameraTweenIsPlaying(scene), false);
  approx(scene.getLayer('').getCameraX(), 500, 1e-3);
  h.T3D.removeAllCameraTweens(scene);
});

test('v2.0.0 CameraShot3D, PushCameraForward3D, and PathWaypoint3D workflows', () => {
  const h = createHarness();
  const scene = h.makeScene();

  // CameraShot3D with AutoHideOnStart + custom ForwardAxis & TargetFOV
  const wideObj = h.makeObject3D({ scene, x: -200, y: 100, z: 150, w: 0, h: 0, d: 0, rz: 45 });
  const wideBeh = wideObj.attachBehavior('CameraShot3D', { owner: wideObj });
  h.T3D.registerCameraShot(scene, wideObj, wideBeh, {
    shotName: 'Wide',
    forwardAxis: '+X',
    fov: 55,
    autoHide: true,
  });
  assert.equal(wideObj.isHidden(), true, 'AutoHideOnStart hides shot marker');

  h.T3D.cutCameraToShot(scene, 'Wide', '');
  approx(scene.getLayer('').getCameraX(), -200, 1e-3);
  approx(scene.getLayer('').getCameraY(), 100, 1e-3);
  approx(scene.getLayer('').getCameraZ(55), 150, 1e-3);
  approx(scene.getLayer('').getCamera3DFieldOfView(), 55, 1e-3);

  const cuObj = h.makeObject3D({ scene, x: 200, y: -50, z: 90, w: 0, h: 0, d: 0, rz: 0 });
  const cuBeh = cuObj.attachBehavior('CameraShot3D', { owner: cuObj });
  h.T3D.registerCameraShot(scene, cuObj, cuBeh, {
    shotName: 'CloseUp',
    forwardAxis: '+X',
    fov: 28,
    autoHide: false,
  });
  assert.equal(cuObj.isHidden(), false);

  h.T3D.blendCameraToShot(scene, 'toCU', 'CloseUp', 'linear', 1.0, '', true);
  // Move target marker mid-blend to test TrackMarker
  scene.setElapsedMs(500);
  cuObj.setX(300);
  h.T3D.stepScene(scene);
  scene.setElapsedMs(500);
  h.T3D.stepScene(scene);
  approx(scene.getLayer('').getCameraX(), 300, 1e-3);
  approx(scene.getLayer('').getCamera3DFieldOfView(), 28, 1e-3);

  // PushCameraForward3D moves along camera forward axis (with marker +X, rz=0 -> facing +X in Three? Let's verify exact displacement distance & sign reversal)
  const xStart = scene.getLayer('').getCameraX();
  const yStart = scene.getLayer('').getCameraY();
  const zStart = scene.getLayer('').getCameraZ(28);
  h.T3D.pushCameraForward(scene, 'pushIn', '', 120, 'linear', 0.5);
  scene.setElapsedMs(500);
  h.T3D.stepScene(scene);
  const movedDist = Math.hypot(
    scene.getLayer('').getCameraX() - xStart,
    scene.getLayer('').getCameraY() - yStart,
    scene.getLayer('').getCameraZ(28) - zStart
  );
  approx(movedDist, 120, 1e-2, 'PushCameraForward distance');

  // Pull back same distance
  h.T3D.pushCameraForward(scene, 'pullBack', '', -120, 'linear', 0.5);
  scene.setElapsedMs(500);
  h.T3D.stepScene(scene);
  approx(scene.getLayer('').getCameraX(), xStart, 1e-2);
  approx(scene.getLayer('').getCameraY(), yStart, 1e-2);
  approx(scene.getLayer('').getCameraZ(28), zStart, 1e-2);

  h.T3D.unregisterCameraShot(scene, cuBeh);

  // PathWaypoint3D registered out of order (3, 1, 2)
  const wp3 = h.makeObject3D({ scene, x: 400, y: 0, z: 200, w: 0, h: 0, d: 0 });
  const wp1 = h.makeObject3D({ scene, x: 0, y: 0, z: 200, w: 0, h: 0, d: 0 });
  const wp2 = h.makeObject3D({ scene, x: 200, y: 100, z: 200, w: 0, h: 0, d: 0 });
  const wb3 = wp3.attachBehavior('PathWaypoint3D', { owner: wp3 });
  const wb1 = wp1.attachBehavior('PathWaypoint3D', { owner: wp1 });
  const wb2 = wp2.attachBehavior('PathWaypoint3D', { owner: wp2 });

  h.T3D.registerPathWaypoint(scene, wp3, wb3, { pathName: 'dolly', order: 3, autoHide: true });
  h.T3D.registerPathWaypoint(scene, wp1, wb1, { pathName: 'dolly', order: 1, autoHide: true });
  h.T3D.registerPathWaypoint(scene, wp2, wb2, { pathName: 'dolly', order: 2, autoHide: true });
  assert.equal(wp1.isHidden(), true);
  assert.equal(h.T3D.getPathPointCount(scene, 'dolly'), 3);
  assert.ok(h.T3D.getPathLength(scene, 'dolly', false) > 400);

  h.T3D.tweenCameraAlongPath(scene, 'dollyRun', '', 'dolly', false, false, 0, 1, 'linear', 1.0);
  // Starts near wp1 (0,0,200)
  scene.setElapsedMs(1);
  h.T3D.stepScene(scene);
  assert.ok(scene.getLayer('').getCameraX() < 5, 'Starts near wp1 (Order 1)');
  scene.setElapsedMs(499);
  h.T3D.stepScene(scene);
  // Halfway -> near wp2 (200, 100, 200)
  approx(scene.getLayer('').getCameraX(), 200, 2.0);
  approx(scene.getLayer('').getCameraY(), 100, 2.0);
  scene.setElapsedMs(500);
  h.T3D.stepScene(scene);
  // End -> wp3 (400, 0, 200)
  approx(scene.getLayer('').getCameraX(), 400, 1e-2);
  approx(scene.getLayer('').getCameraY(), 0, 1e-2);

  // Move wp3 and rebuild path dynamically
  wp3.setX(600);
  assert.equal(h.T3D.rebuildPathFromWaypoints(scene, 'dolly'), 3);
  h.T3D.unregisterPathWaypoint(scene, wb2);
  assert.equal(h.T3D.getPathPointCount(scene, 'dolly'), 2);

  // In GDevelop's 3D in-game editor (isInGameEdition() === true), AutoHideOnStart
  // must keep CameraShot3D and PathWaypoint3D visible so they can be seen & edited in 3D.
  const editorScene = h.makeScene();
  editorScene.getGame = () => ({ isInGameEdition: () => true });
  const edShotObj = h.makeObject3D({ scene: editorScene, x: 0, y: 0, z: 100 });
  const edWpObj = h.makeObject3D({ scene: editorScene, x: 50, y: 0, z: 100 });
  h.T3D.registerCameraShot(editorScene, edShotObj, { owner: edShotObj }, { shotName: 'EdShot', fov: 45, forwardAxis: '+X', autoHide: true });
  h.T3D.registerPathWaypoint(editorScene, edWpObj, { owner: edWpObj }, { pathName: 'edPath', order: 1, autoHide: true });
  assert.equal(edShotObj.isHidden(), false, 'CameraShot3D stays visible in 3D in-game editor');
  assert.equal(edWpObj.isHidden(), false, 'PathWaypoint3D stays visible in 3D in-game editor');
});

/* ============================================================================
 * 3. 3D OBJECT BEHAVIOR TESTS
 * ========================================================================== */

console.log('\n[3/5] 3D Object (Tween3D behavior) tests');

test('TweenPosition3D, TweenRotation3D (SLERP, no Z negation), TweenScale3D (exp + center), TweenSize3D', () => {
  const h = createHarness();
  const scene = h.makeScene();
  const obj = h.makeObject3D({ scene, x: 0, y: 0, z: 0, origW: 100, origH: 100, origD: 100 });
  const beh = obj.attachBehavior('Tween3D', { owner: obj });
  h.T3D.initBehavior(obj, beh, { timeScale: 1 });

  h.T3D.tweenObjectPosition(scene, obj, beh, 'pos', 100, -200, 300, 'linear', 1.0, false);
  obj.setAngle(350);
  h.T3D.tweenObjectRotation(scene, obj, beh, 'rot', 20, -10, 10, 'linear', 1.0, false);

  scene.setElapsedMs(500);
  h.T3D.stepBehavior(scene, obj, beh);
  approx(obj.getX(), 50, 1e-3);
  approx(obj.getY(), -100, 1e-3);
  approx(obj.getZ(), 150, 1e-3);

  scene.setElapsedMs(500);
  h.T3D.stepBehavior(scene, obj, beh);
  assert.ok(h.T3D.objectTweenHasFinished(beh, 'pos'));
  assert.ok(h.T3D.objectTweenHasFinished(beh, 'rot'));
  approx(obj.getRotationX(), 20, 1e-3);
  approx(obj.getRotationY(), -10, 1e-3);
  approx(obj.getAngle(), 10, 1e-3);

  // Exponential scale from center preserves 3D center
  obj.setX(100); obj.setY(100); obj.setZ(100);
  const cxBefore = obj.getCenterXInScene();
  const cyBefore = obj.getCenterYInScene();
  const czBefore = obj.getCenterZInScene();
  h.T3D.tweenObjectScale(scene, obj, beh, 'sc', 4, 4, 4, 'linear', 1.0, true, true, false);
  scene.setElapsedMs(500);
  h.T3D.stepBehavior(scene, obj, beh);
  // exp(1 -> 4 at t=0.5) === 2
  approx(obj.getScaleX(), 2, 1e-4, 'Exponential scale mid');
  approx(obj.getScaleZ(), 2, 1e-4, 'Exponential scale Z mid');
  approx(obj.getCenterXInScene(), cxBefore, 1e-4, 'Center X preserved');
  approx(obj.getCenterYInScene(), cyBefore, 1e-4, 'Center Y preserved');
  approx(obj.getCenterZInScene(), czBefore, 1e-4, 'Center Z preserved');

  // Size W/H/D
  h.T3D.tweenObjectSize(scene, obj, beh, 'sz', 150, 80, 220, 'linear', 0.5, false);
  scene.setElapsedMs(500);
  h.T3D.stepBehavior(scene, obj, beh);
  approx(obj.getWidth(), 150, 1e-3);
  approx(obj.getHeight(), 80, 1e-3);
  approx(obj.getDepth(), 220, 1e-3);
});

test('Object LookAt, Match Object, Path Follow, DestroyOnFinish & TimeScale', () => {
  const h = createHarness();
  const scene = h.makeScene();
  const actor = h.makeObject3D({ scene, x: 0, y: 0, z: 0, w: 20, h: 20, d: 20 });
  const beh = actor.attachBehavior('Tween3D', { owner: actor });
  h.T3D.initBehavior(actor, beh, { timeScale: 0.5 });

  const target = h.makeObject3D({ scene, x: 0, y: 200, z: 100, w: 0, h: 0, d: 0, rx: 15, ry: -20, rz: 60 });
  h.T3D.tweenObjectLookAtObject(scene, actor, beh, 'look', target, 0, 0, 0, '+Y', true, 'linear', 1.0, false);

  // At timeScale=0.5, 1000ms elapsed advances 0.5s of tween
  scene.setElapsedMs(1000);
  h.T3D.stepBehavior(scene, actor, beh);
  approx(h.T3D.objectTweenProgress(beh, 'look'), 0.5, 1e-4);

  h.T3D.setObjectTimeScale(beh, 1.0);
  scene.setElapsedMs(500);
  h.T3D.stepBehavior(scene, actor, beh);
  assert.ok(h.T3D.objectTweenHasFinished(beh, 'look'));

  // Verify +Y axis points toward target center from actor center
  const qFinal = math.eulerZYXToQuat(
    gdjs.toRad(actor.getRotationX()),
    gdjs.toRad(actor.getRotationY()),
    gdjs.toRad(actor.getAngle())
  );
  const yWorld = math.rotateVecByQuat([0, 1, 0], qFinal);
  const dx = target.getCenterXInScene() - actor.getCenterXInScene();
  const dy = target.getCenterYInScene() - actor.getCenterYInScene();
  const dz = target.getCenterZInScene() - actor.getCenterZInScene();
  const dl = Math.hypot(dx, dy, dz);
  approx(yWorld[0], dx / dl, 1e-3, 'Object LookAt +Y X');
  approx(yWorld[1], dy / dl, 1e-3, 'Object LookAt +Y Y');
  approx(yWorld[2], dz / dl, 1e-3, 'Object LookAt +Y Z');

  // Match object
  h.T3D.tweenObjectToObject(scene, actor, beh, 'match', target, true, true, false, 'linear', 0.5, false);
  scene.setElapsedMs(500);
  h.T3D.stepBehavior(scene, actor, beh);
  approx(actor.getX(), 0, 1e-3);
  approx(actor.getY(), 200, 1e-3);
  approx(actor.getZ(), 100, 1e-3);
  approx(actor.getRotationX(), 15, 1e-3);
  approx(actor.getRotationY(), -20, 1e-3);
  approx(actor.getAngle(), 60, 1e-3);

  // Move along path + DestroyOnFinish
  h.T3D.loadPathFromJSON(scene, 'objPath', '[[0,0,0],[200,0,0],[400,200,100]]');
  h.T3D.tweenObjectAlongPath(scene, actor, beh, 'ride', 'objPath', false, true, '+X', 0, 1, 'linear', 1.0, true);
  scene.setElapsedMs(1000);
  h.T3D.stepBehavior(scene, actor, beh);
  approx(actor.getX(), 400, 1e-2);
  approx(actor.getY(), 200, 1e-2);
  approx(actor.getZ(), 100, 1e-2);
  assert.equal(actor._livingOnScene, false, 'DestroyOnFinish deletes object');
  assert.equal(scene._deletedObjects.includes(actor), true);

  h.T3D.disposeBehavior(beh);
  assert.equal(h.T3D.objectTweenExists(beh, 'ride'), false);
});

test('v2.0.0 TweenUniformScale3D, AwaitTween3D, and AnyIsPlaying on objects', () => {
  const h = createHarness();
  const scene = h.makeScene();
  const obj = h.makeObject3D({ scene, x: 50, y: 50, z: 50, origW: 100, origH: 100, origD: 100 });
  const beh = obj.attachBehavior('Tween3D', { owner: obj });
  h.T3D.initBehavior(obj, beh, { timeScale: 1 });

  assert.equal(h.T3D.anyObjectTweenIsPlaying(beh), false);
  const cx = obj.getCenterXInScene();
  const cy = obj.getCenterYInScene();
  const cz = obj.getCenterZInScene();

  h.T3D.tweenObjectUniformScale(scene, obj, beh, '', 4, 'linear', 1.0, false, true);
  assert.equal(h.T3D.anyObjectTweenIsPlaying(beh), true);

  scene.setElapsedMs(500);
  h.T3D.stepBehavior(scene, obj, beh);
  approx(obj.getScaleX(), 2, 1e-4, 'Uniform scale mid X');
  approx(obj.getScaleY(), 2, 1e-4, 'Uniform scale mid Y');
  approx(obj.getScaleZ(), 2, 1e-4, 'Uniform scale mid Z');
  approx(obj.getCenterXInScene(), cx, 1e-4);
  approx(obj.getCenterYInScene(), cy, 1e-4);
  approx(obj.getCenterZInScene(), cz, 1e-4);

  h.T3D.tweenObjectPosition(scene, obj, beh, 'slide', 250, 50, 50, 'linear', 0.5, false);
  const objTask = new h.gdjs.ManuallyResolvableTask();
  h.T3D.awaitObjectTween(beh, 'slide', objTask);
  assert.equal(objTask.isResolved, false);

  scene.setElapsedMs(500);
  h.T3D.stepBehavior(scene, obj, beh);
  assert.equal(objTask.isResolved, true, 'AwaitTween3D resolves on completion');
  assert.equal(h.T3D.anyObjectTweenIsPlaying(beh), false);

  const missingTask = new h.gdjs.ManuallyResolvableTask();
  h.T3D.awaitObjectTween(beh, 'missing', missingTask);
  assert.equal(missingTask.isResolved, true);
});

test('Cube3DObject scale tweens preserve base UV tiling while size tweens re-tile normally', () => {
  const h = createHarness();
  const scene = h.makeScene();
  let w = 40, hSize = 40, d = 40;
  const origW = 40, origH = 40, origD = 40;
  const boxMeshScale = {
    x: w, y: hSize, z: d,
    set(nx, ny, nz) { this.x = nx; this.y = ny; this.z = nz; }
  };
  let lastUvScale = null;
  const renderer = {
    _boxMesh: { scale: boxMeshScale },
    updateSize() {
      boxMeshScale.set(w, hSize, d);
      this.updateTextureUvMapping();
    },
    updateTextureUvMapping() {
      lastUvScale = [boxMeshScale.x, boxMeshScale.y, boxMeshScale.z];
    },
  };
  let cx = 0, cy = 0, cz = 0;
  const cube = {
    getLayer: () => '',
    getX: () => cx - w / 2,
    getY: () => cy - hSize / 2,
    getZ: () => cz - d / 2,
    setX: (vx) => { cx = vx + w / 2; },
    setY: (vy) => { cy = vy + hSize / 2; },
    setZ: (vz) => { cz = vz + d / 2; },
    getCenterXInScene: () => cx,
    getCenterYInScene: () => cy,
    getCenterZInScene: () => cz,
    setCenterPositionInScene: (nx, ny) => { cx = nx; cy = ny; },
    setCenterZInScene: (nz) => { cz = nz; },
    getOriginalWidth: () => origW,
    getOriginalHeight: () => origH,
    getOriginalDepth: () => origD,
    getWidth: () => w,
    getHeight: () => hSize,
    getDepth: () => d,
    setWidth: (v) => { w = v; renderer.updateSize(); },
    setHeight: (v) => { hSize = v; renderer.updateSize(); },
    setDepth: (v) => { d = v; renderer.updateSize(); },
    getScaleX: () => w / origW,
    getScaleY: () => hSize / origH,
    getScaleZ: () => d / origD,
    setScaleX: (s) => { cube.setWidth(origW * s); },
    setScaleY: (s) => { cube.setHeight(origH * s); },
    setScaleZ: (s) => { cube.setDepth(origD * s); },
    getRenderer: () => renderer,
    _renderer: renderer,
  };
  const beh = { owner: cube };
  h.T3D.initBehavior(cube, beh, { timeScale: 1 });

  h.T3D.tweenObjectUniformScale(scene, cube, beh, 'pulse', 1.6, 'linear', 0.5, false, true);
  scene.setElapsedMs(500);
  h.T3D.stepBehavior(scene, cube, beh);
  approx(w, 64, 1e-4, 'Cube width scaled to 1.6x');
  approx(boxMeshScale.x, 64, 1e-4, 'Mesh scale restored to scaled width');
  approx(boxMeshScale.y, 64, 1e-4, 'Mesh scale restored to scaled height');
  approx(boxMeshScale.z, 64, 1e-4, 'Mesh scale restored to scaled depth');
  assert.deepEqual(lastUvScale, [40, 40, 40], 'Scale tween locks UV mapping to original dimensions');

  h.T3D.tweenObjectSize(scene, cube, beh, 'resize', 100, 80, 120, 'linear', 0.5, false);
  scene.setElapsedMs(500);
  h.T3D.stepBehavior(scene, cube, beh);
  assert.deepEqual(lastUvScale, [100, 80, 120], 'Size tween continues to re-tile UVs normally');
});

test('v2.2.0 3D Path Guide Lines (open & closed tube, toggle, live rebuild, cleanup) & centerOnPath', () => {
  const h = createHarness();
  const prevThree = global.THREE;
  global.THREE = RealTHREE;
  try {
    const scene = h.makeScene();
    const layer = scene.getLayer('');
    const threeGroup = new RealTHREE.Group();
    const origRenderer = layer.getRenderer();
    origRenderer.add3DRendererObject = (o) => threeGroup.add(o);
    origRenderer.remove3DRendererObject = (o) => threeGroup.remove(o);

    const wp1 = h.makeObject3D({ scene, x: -100, y: -100, z: 40, origW: 20, origH: 20, origD: 20 });
    const wp2 = h.makeObject3D({ scene, x: 100, y: -100, z: 80, origW: 20, origH: 20, origD: 20 });
    const wp3 = h.makeObject3D({ scene, x: 100, y: 100, z: 60, origW: 20, origH: 20, origD: 20 });
    const wp4 = h.makeObject3D({ scene, x: -100, y: 100, z: 90, origW: 20, origH: 20, origD: 20 });
    h.T3D.registerPathWaypoint(scene, wp1, { owner: wp1 }, { pathName: 'loop', order: 1, closedLoop: true, guideColor: '255;190;40', autoHide: true });
    h.T3D.registerPathWaypoint(scene, wp2, { owner: wp2 }, { pathName: 'loop', order: 2, closedLoop: true, guideColor: '255;190;40', autoHide: true });
    h.T3D.registerPathWaypoint(scene, wp3, { owner: wp3 }, { pathName: 'loop', order: 3, closedLoop: true, guideColor: '255;190;40', autoHide: true });
    h.T3D.registerPathWaypoint(scene, wp4, { owner: wp4 }, { pathName: 'loop', order: 4, closedLoop: true, guideColor: '255;190;40', autoHide: true });

    assert.equal(h.T3D.pathGuideIsVisible(scene, 'loop'), false);
    assert.equal(threeGroup.children.length, 0);

    // Toggle ON -> creates a 3D guide group (tube + 4 node spheres + 4 direction cones = 9 children)
    assert.equal(h.T3D.togglePathGuide(scene, 'loop', true, '255;190;40', 2.2, ''), true);
    assert.equal(h.T3D.pathGuideIsVisible(scene, 'loop'), true);
    assert.equal(threeGroup.children.length, 1);
    assert.equal(threeGroup.children[0].children.length, 9, '1 TubeGeometry mesh + 4 waypoint spheres + 4 direction cones');

    // Center-on-path object riding aligns object center to waypoint center
    const rider = h.makeObject3D({ scene, x: 0, y: 0, z: 0, origW: 40, origH: 40, origD: 40 });
    const riderBeh = rider.attachBehavior('Tween3D', { owner: rider });
    h.T3D.initBehavior(rider, riderBeh, { timeScale: 1 });
    h.T3D.tweenObjectAlongPath(scene, rider, riderBeh, 'cycle', 'loop', true, true, '+X', 0, 1, 'linear', 4.0, false, true);
    scene.setElapsedMs(1);
    h.T3D.stepBehavior(scene, rider, riderBeh);
    approx(rider.getCenterXInScene(), wp1.getCenterXInScene(), 1.0, 'Rider centered X near wp1');
    approx(rider.getCenterYInScene(), wp1.getCenterYInScene(), 1.0, 'Rider centered Y near wp1');
    approx(rider.getCenterZInScene(), wp1.getCenterZInScene(), 1.0, 'Rider centered Z near wp1');

    // Toggle OFF removes guide mesh cleanly
    assert.equal(h.T3D.togglePathGuide(scene, 'loop'), false);
    assert.equal(threeGroup.children.length, 0);

    // SetAllPathGuidesVisible turns all guides ON and OFF
    h.T3D.setAllPathGuidesVisible(scene, true);
    assert.equal(threeGroup.children.length, 1);
    h.T3D.disposeScene(scene);
    assert.equal(threeGroup.children.length, 0, 'disposeScene cleans up 3D guide meshes');
  } finally {
    global.THREE = prevThree;
  }
});

test('v2.3.0 Single-object multi-instance paths using per-instance Order variable (with decimal mid-insert & live re-sort)', () => {
  const h = createHarness();
  const scene = h.makeScene();

  const makeVarMap = (init) => {
    const store = new Map(Object.entries(init));
    return {
      has: (k) => store.has(k),
      get: (k) => ({
        getAsNumber: () => Number(store.get(k)),
        getAsString: () => String(store.get(k)),
        getAsBoolean: () => Boolean(store.get(k)),
      }),
      set: (k, v) => store.set(k, v),
    };
  };

  // All 4 instances share ONE PathWaypoint3D behavior config (pathName='track', order=1),
  // differentiated only by their per-instance "Order" variable!
  const instA = h.makeObject3D({ scene, x: 200, y: 0, z: 0, origW: 20, origH: 20, origD: 20 });
  const instB = h.makeObject3D({ scene, x: 0,   y: 0, z: 0, origW: 20, origH: 20, origD: 20 });
  const instC = h.makeObject3D({ scene, x: 300, y: 0, z: 0, origW: 20, origH: 20, origD: 20 });
  const instD = h.makeObject3D({ scene, x: 100, y: 0, z: 0, origW: 20, origH: 20, origD: 20 });
  const vA = makeVarMap({ Order: 3 });
  const vB = makeVarMap({ Order: 1 });
  const vC = makeVarMap({ Order: 4 });
  const vD = makeVarMap({ Order: 2 });
  instA.getVariables = () => vA;
  instB.getVariables = () => vB;
  instC.getVariables = () => vC;
  instD.getVariables = () => vD;

  // Register out of order (3, 1, 4, 2)
  h.T3D.registerPathWaypoint(scene, instA, { owner: instA }, { pathName: 'track', order: 1 });
  h.T3D.registerPathWaypoint(scene, instB, { owner: instB }, { pathName: 'track', order: 1 });
  h.T3D.registerPathWaypoint(scene, instC, { owner: instC }, { pathName: 'track', order: 1 });
  h.T3D.registerPathWaypoint(scene, instD, { owner: instD }, { pathName: 'track', order: 1 });

  assert.equal(h.T3D.getPathPointCount(scene, 'track'), 4);
  // Straight line from center X=10 -> 110 -> 210 -> 310 => total length = 300
  approx(h.T3D.getPathLength(scene, 'track', false), 300, 1.5, 'Sorted by per-instance Order variable (1,2,3,4)');

  // Mid-track insertion with decimal Order = 2.5 (center X=160)
  const instMid = h.makeObject3D({ scene, x: 150, y: 0, z: 0, origW: 20, origH: 20, origD: 20 });
  const vMid = makeVarMap({ Order: 2.5 });
  instMid.getVariables = () => vMid;
  h.T3D.registerPathWaypoint(scene, instMid, { owner: instMid }, { pathName: 'track', order: 1 });
  assert.equal(h.T3D.getPathPointCount(scene, 'track'), 5);
  approx(h.T3D.getPathLength(scene, 'track', false), 300, 1.5, 'Decimal Order=2.5 inserts cleanly without backtracking');

  // Live variable edit: move instB(1) to Order=5 -> path now backtracks (length > 400)
  vB.set('Order', 5);
  assert.ok(h.T3D.getPathLength(scene, 'track', false) > 400, 'Live Order variable edit immediately re-sorts path');

  // Custom OrderVariable name (e.g. "StepIndex" instead of "Order")
  const c1 = h.makeObject3D({ scene, x: 200, y: 0, z: 0, origW: 20, origH: 20, origD: 20 });
  const c2 = h.makeObject3D({ scene, x: 0,   y: 0, z: 0, origW: 20, origH: 20, origD: 20 });
  const c3 = h.makeObject3D({ scene, x: 100, y: 0, z: 0, origW: 20, origH: 20, origD: 20 });
  c1.getVariables = () => makeVarMap({ StepIndex: 30 });
  c2.getVariables = () => makeVarMap({ StepIndex: 10 });
  c3.getVariables = () => makeVarMap({ StepIndex: 20 });
  h.T3D.registerPathWaypoint(scene, c1, { owner: c1, _getOrderVariable: () => 'StepIndex' }, { pathName: 'customVarTrack', orderVariable: 'StepIndex' });
  h.T3D.registerPathWaypoint(scene, c2, { owner: c2, _getOrderVariable: () => 'StepIndex' }, { pathName: 'customVarTrack', orderVariable: 'StepIndex' });
  h.T3D.registerPathWaypoint(scene, c3, { owner: c3, _getOrderVariable: () => 'StepIndex' }, { pathName: 'customVarTrack', orderVariable: 'StepIndex' });
  approx(h.T3D.getPathLength(scene, 'customVarTrack', false), 200, 1.5, 'Custom OrderVariable ("StepIndex") sorts 10->20->30 cleanly');
});

test('v2.3.0 InGameEditor live refresh syncs initialVariables on reloadInstances & redraws guide via editor._currentScene', () => {
  const prevThree = global.THREE;
  global.THREE = RealTHREE;
  try {
    let editorPostStepCb = null;
    const h = createHarness();
    // Reload runtime cleanly with registerInGameEditorPostStepCallback captured
    delete h.gdjs.__tween3D;
    h.gdjs.registerInGameEditorPostStepCallback = (cb) => { editorPostStepCb = cb; };
    const src = fs.readFileSync(path.join(here, 'Tween3D.runtime.js'), 'utf8');
    vm.runInThisContext(src, { filename: 'Tween3D.runtime.js' });
    const T3D = h.gdjs.__tween3D;
    assert.ok(typeof editorPostStepCb === 'function', 'InGameEditor post-step callback registered');

    const scene = h.makeScene();
    scene.getGame = () => ({ isInGameEdition: () => true });
    const layer = scene.getLayer('');
    const threeGroup = new RealTHREE.Group();
    layer.getRenderer().add3DRendererObject = (o) => threeGroup.add(o);
    layer.getRenderer().remove3DRendererObject = (o) => threeGroup.remove(o);

    const makeVarsContainer = (initArr) => {
      const m = new Map();
      const apply = (arr, keep) => {
        if (!keep) m.clear();
        for (const item of arr || []) m.set(item.name, item.value);
      };
      apply(initArr, false);
      return {
        has: (k) => m.has(k),
        get: (k) => ({
          getAsNumber: () => Number(m.get(k)),
          getAsString: () => String(m.get(k)),
          getAsBoolean: () => Boolean(m.get(k)),
        }),
        initFrom: (arr, keep) => apply(arr, keep),
      };
    };

    const wpA = h.makeObject3D({ scene, x: 0,   y: 0, z: 0, origW: 10, origH: 10, origD: 10 });
    const wpB = h.makeObject3D({ scene, x: 100, y: 0, z: 0, origW: 10, origH: 10, origD: 10 });
    const wpC = h.makeObject3D({ scene, x: 200, y: 0, z: 0, origW: 10, origH: 10, origD: 10 });
    wpA.persistentUuid = 'u-a'; wpA.getName = () => 'Path_Ed'; wpA.getVariables = () => wpAVars;
    wpB.persistentUuid = 'u-b'; wpB.getName = () => 'Path_Ed'; wpB.getVariables = () => wpBVars;
    wpC.persistentUuid = 'u-c'; wpC.getName = () => 'Path_Ed'; wpC.getVariables = () => wpCVars;
    const wpAVars = makeVarsContainer([{ name: 'Order', type: 'number', value: 1 }]);
    const wpBVars = makeVarsContainer([{ name: 'Order', type: 'number', value: 2 }]);
    const wpCVars = makeVarsContainer([{ name: 'Order', type: 'number', value: 3 }]);

    scene.getAdhocListOfAllInstances = () => [wpA, wpB, wpC];
    scene._objects = {
      containsKey: (n) => n === 'Path_Ed',
      get: () => ({ variables: [{ name: 'Order', type: 'number', value: 1 }] }),
    };

    T3D.registerPathWaypoint(scene, wpA, { owner: wpA }, { pathName: 'ed_path', orderVariable: 'Order', showGuideInEditor: true });
    T3D.registerPathWaypoint(scene, wpB, { owner: wpB }, { pathName: 'ed_path', orderVariable: 'Order', showGuideInEditor: true });
    T3D.registerPathWaypoint(scene, wpC, { owner: wpC }, { pathName: 'ed_path', orderVariable: 'Order', showGuideInEditor: true });

    // Mock GDevelop 5.6 InGameEditor: stores scene on _currentScene and reloadInstances does NOT update getVariables()!
    const mockEditor = {
      _currentScene: scene,
      getEditedInstanceContainer: () => scene,
      reloadInstances: () => {},
    };

    // First post-step hooks reloadInstances & draws initial guide (length 200)
    editorPostStepCb(mockEditor);
    approx(T3D.getPathLength(scene, 'ed_path', false), 200, 1.5, 'Initial editor path 1->2->3 = 200');
    assert.equal(threeGroup.children.length, 1);
    const firstGroup = threeGroup.children[0];

    // User edits wpA's Order from 1 -> 4 in the Properties panel (GDevelop sends reloadInstances with initialVariables)
    mockEditor.reloadInstances([
      { persistentUuid: 'u-a', initialVariables: [{ name: 'Order', type: 'number', value: 4 }] },
    ]);
    editorPostStepCb(mockEditor);
    approx(T3D.getPathLength(scene, 'ed_path', false), 300, 1.5, 'Live reloadInstances re-sorted path to 2->3->4 (len ~300)');
    assert.notEqual(threeGroup.children[0], firstGroup, '3D guide mesh immediately rebuilt without reloading editor');
  } finally {
    global.THREE = prevThree;
  }
});

test('v2.5.1 SplineTrack3D local->world transform, 3-axis gizmo, drop-lines, Ctrl+Z/Y Undo/Redo, ClosedLoop auto-sync, and stepScene', () => {
  const prevThree = global.THREE;
  global.THREE = RealTHREE;
  try {
    let editorPostStepCb = null;
    const h = createHarness();
    delete h.gdjs.__tween3D;
    h.gdjs.registerInGameEditorPostStepCallback = (cb) => { editorPostStepCb = cb; };
    const src = fs.readFileSync(path.join(here, 'Tween3D.runtime.js'), 'utf8');
    vm.runInThisContext(src, { filename: 'Tween3D.runtime.js' });
    const T3D = h.gdjs.__tween3D;

    const scene = h.makeScene();
    scene.getGame = () => ({ isInGameEdition: () => true });
    const trackGroup = new RealTHREE.Group();
    let propPoints = '[[0,0,0],[100,0,0],[200,0,10]]';
    let propClosed = false;
    let propColor = '255;195;40';
    let propThickness = 2.2;

    const trackObj = h.makeObject3D({ scene, x: 50, y: 20, z: 10, origW: 48, origH: 48, origD: 48, w: 48, h: 48, d: 48 });
    trackObj.getName = () => 'Track_Hero';
    trackObj.getRuntimeScene = () => scene;
    trackObj.get3DRendererObject = () => trackGroup;
    trackObj._getPathName = () => 'hero_track';
    trackObj._getPointsJSON = () => propPoints;
    trackObj._setPointsJSON = (v) => { propPoints = v; };
    trackObj._getClosedLoop = () => propClosed;
    trackObj._setClosedLoop = (v) => { propClosed = !!v; };
    trackObj._getGuideColor = () => propColor;
    trackObj._setGuideColor = (v) => { propColor = v; };
    trackObj._getGuideThickness = () => propThickness;
    trackObj._setGuideThickness = (v) => { propThickness = Number(v); };
    trackObj._getShowGuideInEditor = () => true;
    trackObj._getShowGuideAtRuntime = () => true;

    const trackRec = T3D.registerSplineTrack(scene, trackObj, {
      pathName: 'hero_track', pointsJSON: propPoints, closedLoop: false,
      guideColor: propColor, guideThickness: 2.2, showGuideInEditor: true, showGuideAtRuntime: true,
    });

    // Moving & scaling the whole track object transforms world spline length cleanly
    approx(T3D.getPathLength(scene, 'hero_track', false), 200.5, 2.0, 'Unscaled track length ~200');
    trackObj.setScaleX(2); trackObj.setScaleY(2); trackObj.setScaleZ(2);
    approx(T3D.getPathLength(scene, 'hero_track', false), 401.0, 3.0, '2x scaled whole track length ~401');

    // Selecting track in 3D Editor shows native floating toolbar & updates properties via updateObjectProperties
    let lastToolbarId = null;
    let lastToolbarItems = null;
    let origUndoCalls = 0;
    let origRedoCalls = 0;
    const savedPropCalls = [];
    const mockEditor = {
      _currentScene: scene,
      getSelectedObjects: () => [trackObj],
      showToolbar: (id, items) => { lastToolbarId = id; lastToolbarItems = items; },
      updateObjectProperties: (name, props) => { savedPropCalls.push({ name, props }); },
      captureLeftMouseButton: () => {},
      isCapturedLeftMouseButtonPressed: () => false,
      _sendUndo: () => { origUndoCalls++; },
      _sendRedo: () => { origRedoCalls++; },
    };
    editorPostStepCb(mockEditor);
    assert.equal(lastToolbarId, 'tween3d-spline-track');
    assert.equal(lastToolbarItems.length, 13, '4 mode buttons + divider + undo/redo + divider + closed/reverse + divider + thickness/color');
    assert.ok(trackRec.dropLineGroup && trackRec.dropLineGroup.visible === true, 'Elevation drop-lines visible when track selected');
    assert.ok(trackRec.gizmoHitMeshes && trackRec.gizmoHitMeshes.length === 4, '3-axis gizmo has x, y, z, xy hit targets');

    // Clicking Closed Loop persists ClosedLoop: "1" (GDevelop string spec) AND auto-syncs resolveEffectiveClosed
    const closedBtn = lastToolbarItems.find((it) => it.id === 't3d-closed');
    closedBtn.onClick();
    assert.equal(propClosed, true);
    assert.equal(savedPropCalls[0].name, 'Track_Hero');
    assert.equal(savedPropCalls[0].props.ClosedLoop, '1');
    assert.ok(T3D.getPathLength(scene, 'hero_track', false) > 650, 'resolveEffectiveClosed closes SplineTrack3D path length even when closedArg=false');

    const runner = h.makeObject3D({ scene, x: 0, y: 0, z: 0, origW: 10, origH: 10, origD: 10 });
    const runnerBeh = runner.attachBehavior('Tween3D', { owner: runner });
    T3D.initBehavior(runner, runnerBeh, { timeScale: 1 });
    T3D.tweenObjectAlongPath(scene, runner, runnerBeh, 'autoClose', 'hero_track', false, false, '+X', 0, 1, 'linear', 1.0, false, true);
    scene.setElapsedMs(1000);
    T3D.stepBehavior(scene, runner, runnerBeh);
    approx(runner.getCenterXInScene(), 50, 2.0, 'tweenObjectAlongPath auto-loops back to start point when ClosedLoop=true');

    // Manual script paths still obey explicit closed=false even alongside a SplineTrack3D
    T3D.clearPath(scene, 'manual_open');
    T3D.addPathPoint(scene, 'manual_open', 0, 0, 0);
    T3D.addPathPoint(scene, 'manual_open', 100, 0, 0);
    T3D.addPathPoint(scene, 'manual_open', 200, 0, 0);
    approx(T3D.getPathLength(scene, 'manual_open', false), 200, 1.5, 'Manual script path remains open when closedArg=false');

    // Clicking Reverse Direction flips point order and persists PointsJSON
    const revBtn = lastToolbarItems.find((it) => it.id === 't3d-reverse');
    revBtn.onClick();
    const reversedPts = JSON.parse(propPoints);
    assert.deepEqual(reversedPts, [[200, 0, 10], [100, 0, 0], [0, 0, 0]], 'Reverse flips point array');
    assert.equal(savedPropCalls[1].props.PointsJSON, propPoints);

    // Rapid Thickness slider changes coalesce into ONE undo step and persist stringified numbers
    const thickSlider = lastToolbarItems.find((it) => it.id === 't3d-thickness');
    thickSlider.onChange(4.0);
    thickSlider.onChange(5.54);
    assert.equal(propThickness, 5.5);
    assert.equal(savedPropCalls[savedPropCalls.length - 1].props.GuideThickness, '5.5');

    // Changing Color picker converts #00ff80 -> "0;255;128" and persists
    const colorItem = lastToolbarItems.find((it) => it.id === 't3d-color');
    colorItem.onChange('#00ff80');
    assert.equal(propColor, '0;255;128');
    assert.equal(savedPropCalls[savedPropCalls.length - 1].props.GuideColor, '0;255;128');

    // Ctrl+Z (_sendUndo) undoes color -> coalesced thickness -> reverse without calling origSendUndo
    mockEditor._sendUndo();
    assert.equal(propColor, '255;195;40', 'Ctrl+Z restored previous GuideColor');
    assert.equal(origUndoCalls, 0);

    mockEditor._sendUndo();
    assert.equal(propThickness, 2.2, 'Ctrl+Z collapsed rapid slider drags into one undo step back to 2.2');
    assert.equal(origUndoCalls, 0);

    mockEditor._sendUndo();
    assert.deepEqual(JSON.parse(propPoints), [[0, 0, 0], [100, 0, 0], [200, 0, 10]], 'Ctrl+Z restored pre-reverse PointsJSON');
    assert.equal(origUndoCalls, 0);

    // Moving the whole track object in select mode interleaves scene undo before earlier track undo
    trackObj.setX(120);
    editorPostStepCb(mockEditor);
    mockEditor._sendUndo();
    assert.equal(origUndoCalls, 1, 'Whole-track gizmo move delegates first Ctrl+Z to GDevelop scene undo');
    assert.equal(propClosed, true, 'Track property ClosedLoop waits until scene move is undone');

    mockEditor._sendUndo();
    assert.equal(propClosed, false, 'Subsequent Ctrl+Z undoes earlier ClosedLoop edit back to false');
    assert.equal(origUndoCalls, 1);

    // Ctrl+Y immediately after a track undo redoes the track edit without calling origSendRedo
    mockEditor._sendRedo();
    assert.equal(propClosed, true, 'Ctrl+Y redid ClosedLoop edit');
    assert.equal(origRedoCalls, 0);

    // Undo past empty track stack falls through to GDevelop scene undo (and corresponding redo)
    mockEditor._sendUndo();
    assert.equal(propClosed, false);
    mockEditor._sendUndo();
    assert.equal(origUndoCalls, 2, 'Empty track undo stack falls through to GDevelop scene undo');
    mockEditor._sendRedo();
    assert.equal(origRedoCalls, 1, 'After falling through to scene undo in select mode, Ctrl+Y delegates to scene redo');

    const redoBtn = lastToolbarItems.find((it) => it.id === 't3d-redo');
    const undoBtn = lastToolbarItems.find((it) => it.id === 't3d-undo');
    redoBtn.onClick();
    redoBtn.onClick();
    redoBtn.onClick();
    redoBtn.onClick();
    assert.equal(propClosed, true);
    assert.equal(propColor, '0;255;128', 'Toolbar Redo restored all 4 edits in exact forward order');
    assert.equal(propThickness, 5.5);
    undoBtn.onClick();
    assert.equal(propColor, '255;195;40', 'Toolbar Undo reverts most recent track edit');

    // Clicking Move Points activates 'move', selects point 0, and shows the 3-axis point gizmo
    const moveBtn = lastToolbarItems.find((it) => it.id === 't3d-move-pt');
    moveBtn.onClick();
    editorPostStepCb(mockEditor);
    assert.equal(mockEditor.__t3dTrackEd.mode, 'move');
    assert.equal(mockEditor.__t3dTrackEd.activeIndex, 0);
    assert.ok(trackRec.pointGizmoGroup && trackRec.pointGizmoGroup.visible === true, '3-axis point gizmo visible at active point in move mode');

    // stepScene refreshes a SplineTrack3D cleanly even in a fresh scene with ZERO camera tweens
    const freshScene = h.makeScene();
    freshScene.getGame = () => ({ isInGameEdition: () => false });
    const freshGroup = new RealTHREE.Group();
    let freshColor = '255;100;50';
    const freshTrack = h.makeObject3D({ scene: freshScene, x: 0, y: 0, z: 0, origW: 48, origH: 48, origD: 48 });
    freshTrack.getRuntimeScene = () => freshScene;
    freshTrack.get3DRendererObject = () => freshGroup;
    freshTrack._getPathName = () => 'fresh_track';
    freshTrack._getPointsJSON = () => '[[0,0,0],[100,0,0]]';
    freshTrack._getClosedLoop = () => false;
    freshTrack._getGuideColor = () => freshColor;
    freshTrack._getGuideThickness = () => 2.2;
    freshTrack._getShowGuideInEditor = () => true;
    freshTrack._getShowGuideAtRuntime = () => true;
    const freshRec = T3D.registerSplineTrack(freshScene, freshTrack, {
      pathName: 'fresh_track', pointsJSON: '[[0,0,0],[100,0,0]]', closedLoop: false,
      guideColor: freshColor, guideThickness: 2.2, showGuideInEditor: true, showGuideAtRuntime: true,
    });
    const prevVisual = freshRec.visualGroup;
    freshColor = '40;200;255';
    T3D.stepScene(freshScene);
    assert.notEqual(freshRec.visualGroup, prevVisual, 'stepScene refreshes SplineTrack3D even when scene has no camera tweens');
  } finally {
    global.THREE = prevThree;
  }
});

test('Checkpoint gizmos and dragging use world axes under rotation, non-uniform scale, and flips', () => {
  const fixtures = [
    { angles: [0, 0, 70], scale: [1, 1, 1], nested: false },
    { angles: [25, -35, 60], scale: [2, 0.5, 3], nested: false },
    { angles: [-30, 40, 110], scale: [-1.5, 2, 0.75], nested: true },
  ];
  for (const fixture of fixtures) for (const axis of ['x', 'y', 'z', 'xy']) {
    const h = createHarness();
    let editorStep;
    delete h.gdjs.__tween3D;
    h.gdjs.registerInGameEditorPostStepCallback = (cb) => { editorStep = cb; };
    vm.runInThisContext(fs.readFileSync(path.join(here, 'Tween3D.runtime.js'), 'utf8'));
    const T = h.gdjs.__tween3D;
    const scene = h.makeScene();
    scene.getGame = () => ({ isInGameEdition: () => true });
    // Use GDevelop's real scene convention: scaled Three.js units with mirrored Y.
    const worldFrame = new RealTHREE.Scene();
    worldFrame.scale.set(0.01, -0.01, 0.01);
    const parent = new RealTHREE.Group();
    if (fixture.nested) {
      parent.rotation.set(-0.2, 0.1, 0.3);
      parent.scale.set(1, 1.7, 0.8);
    }
    worldFrame.add(parent);
    const trackGroup = new RealTHREE.Group();
    trackGroup.position.set(120, 80, 50);
    trackGroup.rotation.set(...fixture.angles.map((a) => a * Math.PI / 180), 'ZYX');
    trackGroup.scale.set(...fixture.scale);
    parent.add(trackGroup);
    const camera = new RealTHREE.PerspectiveCamera(50, 1, 0.01, 100);
    camera.position.set(6, -7, 8);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld(true);
    const renderer = scene.getLayer('').getRenderer();
    renderer.getThreeCamera = () => camera;
    renderer.getThreeScene = () => worldFrame;
    let pointsJSON = '[[17,23,31],[100,0,0],[200,40,20]]';
    const originalPointsJSON = pointsJSON;
    const track = h.makeObject3D({ scene });
    track.getName = () => 'RotatedTrack';
    track.getRuntimeScene = () => scene;
    track.get3DRendererObject = () => trackGroup;
    track._getPointsJSON = () => pointsJSON;
    track._setPointsJSON = (value) => { pointsJSON = value; };
    const rec = T.registerSplineTrack(scene, track, {
      pathName: 'rotated', pointsJSON, showGuideInEditor: true,
    });
    let toolbar, down = false;
    let cursor = new RealTHREE.Vector3(100, 100, 100);
    const grid = {
      isSnappingEnabledByDefault: true, gridWidth: 10, gridHeight: 20, gridDepth: 5,
      getSnappedX: (v) => Math.round(v / 10) * 10,
      getSnappedY: (v) => Math.round(v / 20) * 20,
      getSnappedZ: (v) => Math.round(v / 5) * 5,
    };
    const editor = {
      _currentScene: scene,
      getSelectedObjects: () => [track],
      showToolbar: (_, items) => { toolbar = items; },
      captureLeftMouseButton: () => {},
      isCapturedLeftMouseButtonPressed: () => down,
      getEditorGrid: () => grid,
      updateObjectProperties: (_, props) => { assert.equal(props.PointsJSON, pointsJSON); },
      setRayFromCursor: (raycaster) => {
        raycaster.ray.set(camera.position, cursor.clone().sub(camera.position).normalize());
      },
      _sendUndo: () => assert.fail('Point drag must use track undo'),
      _sendRedo: () => assert.fail('Point drag must use track redo'),
    };
    editorStep(editor);
    toolbar.find((item) => item.id === 't3d-move-pt').onClick();
    editorStep(editor);
    assert.equal(rec.pointGizmoGroup.visible, true);
    const firstPointWorld = () => trackGroup.localToWorld(new RealTHREE.Vector3(...JSON.parse(pointsJSON)[0]));
    const startWorld = firstPointWorld();
    const startScene = worldFrame.worldToLocal(startWorld.clone());
    const gizmo = rec.pointGizmoGroup;
    const gizmoOrigin = gizmo.getWorldPosition(new RealTHREE.Vector3());
    approx(gizmoOrigin.distanceTo(startWorld), 0, 1e-7, 'Gizmo is anchored at the checkpoint');
    const lengths = [];
    for (const [index, key] of ['x', 'y', 'z'].entries()) {
      const unit = new RealTHREE.Vector3().setComponent(index, 1);
      const rendered = gizmo.localToWorld(unit.clone()).sub(gizmoOrigin);
      const expected = unit.clone().transformDirection(worldFrame.matrixWorld);
      approx(rendered.clone().normalize().distanceTo(expected), 0, 1e-7, key + ' arrow follows scene axis');
      lengths.push(rendered.length());
    }
    approx(lengths[0], lengths[1], 1e-7, 'Track scaling does not distort arrows');
    approx(lengths[0], lengths[2], 1e-7, 'All arrows have the same scale');
    // Pick the real Three.js hit mesh, then drag it using successive camera rays.
    const hitMesh = rec.gizmoHitMeshes.find((mesh) => mesh.userData.t3dGizmoAxis === axis);
    cursor = hitMesh.localToWorld(new RealTHREE.Vector3(0, axis === 'xy' ? 0 : 0.21, 0));
    down = true;
    editorStep(editor);
    assert.equal(editor.__t3dTrackEd.dragAxis, axis, 'Ray picks the displayed ' + axis + ' handle');
    const shiftScene = new RealTHREE.Vector3(axis === 'x' || axis === 'xy' ? 27 : 0,
      axis === 'y' || axis === 'xy' ? 33 : 0, axis === 'z' ? 19 : 0);
    const shiftedWorld = worldFrame.localToWorld(startScene.clone().add(shiftScene));
    cursor.add(shiftedWorld.sub(startWorld));
    editorStep(editor);
    const expectedScene = startScene.clone().add(shiftScene);
    if (axis === 'x' || axis === 'xy') expectedScene.x = grid.getSnappedX(expectedScene.x);
    if (axis === 'y' || axis === 'xy') expectedScene.y = grid.getSnappedY(expectedScene.y);
    if (axis === 'z') expectedScene.z = grid.getSnappedZ(expectedScene.z);
    const actualScene = worldFrame.worldToLocal(firstPointWorld());
    // Local points are persisted to 0.1 units; allow their transformed rounding error.
    for (const key of ['x', 'y', 'z']) approx(actualScene[key], expectedScene[key], 0.35, axis + ' drag world ' + key);
    down = false;
    editorStep(editor);
    const draggedPointsJSON = pointsJSON;
    assert.notEqual(draggedPointsJSON, originalPointsJSON);
    editor._sendUndo();
    assert.equal(pointsJSON, originalPointsJSON, 'Undo restores local control points');
    editor._sendRedo();
    assert.equal(pointsJSON, draggedPointsJSON, 'Redo restores the world-axis drag');
    T.unregisterSplineTrack(scene, track);
    assert.equal(rec.pointGizmoGroup, null, 'Unregister releases the gizmo');
    assert.equal(trackGroup.children.length, 0, 'No detached overlay is left behind');
  }
});

test('v2.6.0 Path offsets (DistanceOffset / FractionOffset), Reverse travel, Range, and SetPositionOnPath3D trains', () => {
  const h = createHarness();
  const scene = h.makeScene();
  const track = h.makeObject3D({ scene, x: 0, y: 0, z: 0, origW: 48, origH: 48, origD: 48 });
  const loopPts = [[300, 0, 0], [0, 300, 0], [-300, 0, 0], [0, -300, 0]];
  let trackX = 0;
  track.getX = () => trackX;
  track._getPathName = () => 'train_loop';
  track._getPointsJSON = () => JSON.stringify(loopPts);
  track._getClosedLoop = () => true;
  track._getGuideColor = () => '255;195;40';
  track._getGuideThickness = () => 2.2;
  track._getShowGuideInEditor = () => true;
  track._getShowGuideAtRuntime = () => false;

  h.T3D.registerSplineTrack(scene, track, {
    pathName: 'train_loop',
    pointsJSON: JSON.stringify(loopPts),
    closedLoop: true,
    guideColor: '255;195;40',
    guideThickness: 2.2,
    showGuideInEditor: true,
    showGuideAtRuntime: false,
  });

  const totalLen = h.T3D.getPathLength(scene, 'train_loop', false);
  assert.ok(totalLen > 1700 && totalLen < 2100, `Closed SplineTrack3D auto-syncs ClosedLoop and computes circumference (${totalLen})`);

  // 1) 3-car train using DistanceOffset (0, -45, -90) with non-linear easing (easeInOutSine) + closed wrap
  const cars = [0, -45, -90].map((offset) => {
    const obj = h.makeObject3D({ scene, x: 0, y: 0, z: 0, origW: 20, origH: 20, origD: 20 });
    const beh = obj.attachBehavior('Tween3D', { owner: obj, _getTimeScale: () => 1 });
    h.T3D.initBehavior(obj, beh, { timeScale: 1 });
    h.T3D.tweenObjectAlongPath(scene, obj, beh, 'train', 'train_loop', false, true, '+X', 0, 1, 'easeInOutSine', 2.0, false, true, offset, 0);
    return { obj, beh, offset };
  });

  const center = (o) => [o.getX() + 10, o.getY() + 10, o.getZ() + 10];
  const d3 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

  // Step through start (t=0, wraps negative offsets behind start!), peak speed, and near end
  for (const dt of [0.001, 0.5, 0.5, 0.5]) {
    scene.setElapsedMs(dt * 1000);
    cars.forEach((c) => h.T3D.stepBehavior(scene, c.obj, c.beh));
    const c0 = center(cars[0].obj);
    const c1 = center(cars[1].obj);
    const c2 = center(cars[2].obj);
    const gap01 = d3(c0, c1);
    const gap12 = d3(c1, c2);
    assert.ok(gap01 > 43 && gap01 < 45.2, `Car 0->1 spacing matches ~45 world-unit arc (${gap01})`);
    assert.ok(Math.abs(gap01 - gap12) < 0.6, `Equal spacing preserved across easeInOutSine curve (${gap01} vs ${gap12})`);
  }

  // 2) 4 platforms evenly distributed with FractionOffset (0, 0.25, 0.5, 0.75)
  const plats = [0, 0.25, 0.5, 0.75].map((fracOff) => {
    const obj = h.makeObject3D({ scene, x: 0, y: 0, z: 0, origW: 20, origH: 20, origD: 20 });
    const beh = obj.attachBehavior('Tween3D', { owner: obj, _getTimeScale: () => 1 });
    h.T3D.initBehavior(obj, beh, { timeScale: 1 });
    h.T3D.tweenObjectAlongPath(scene, obj, beh, 'plat', 'train_loop', false, false, '+X', 0, 1, 'linear', 4.0, false, true, 0, fracOff);
    return { obj, beh };
  });
  scene.setElapsedMs(1000); // t = 0.25 -> fractions 0.25, 0.5, 0.75, 1.0(0)
  plats.forEach((p) => h.T3D.stepBehavior(scene, p.obj, p.beh));
  const pCenters = plats.map((p) => center(p.obj));
  const diag02 = d3(pCenters[0], pCenters[2]);
  const diag13 = d3(pCenters[1], pCenters[3]);
  assert.ok(diag02 > 580 && diag13 > 580, 'Opposite platforms sit across the loop');
  approx(d3(pCenters[0], pCenters[1]), d3(pCenters[1], pCenters[2]), 1.5, 'Quarter-offset platforms stay equally spaced');

  // 3) Reverse travel (1 -> 0) moves backward along open track & orients along -tangent
  h.T3D.clearPath(scene, 'line_open');
  h.T3D.addPathPoint(scene, 'line_open', 0, 0, 0);
  h.T3D.addPathPoint(scene, 'line_open', 200, 0, 0);
  const revObj = h.makeObject3D({ scene, x: 0, y: 0, z: 0, origW: 20, origH: 20, origD: 20 });
  const revBeh = revObj.attachBehavior('Tween3D', { owner: revObj, _getTimeScale: () => 1 });
  h.T3D.initBehavior(revObj, revBeh, { timeScale: 1 });
  h.T3D.tweenObjectAlongPath(scene, revObj, revBeh, 'rev', 'line_open', false, true, '+X', 1, 0, 'linear', 1.0, false, true, 0, 0);
  scene.setElapsedMs(250);
  h.T3D.stepBehavior(scene, revObj, revBeh);
  approx(revObj.getX() + 10, 150, 1e-2, 'Reverse path moves 200 -> 0 (150 at t=0.25)');
  scene.setElapsedMs(750);
  h.T3D.stepBehavior(scene, revObj, revBeh);
  approx(revObj.getX() + 10, 0, 1e-2, 'Reverse path arrives at 0 at t=1.0');
  approx(Math.abs(((revObj.getAngle() % 360) + 360) % 360), 180, 1e-2, '+X aligns with -tangent (180 deg) at end of reverse');

  // 4) Direct placement (setObjectPositionOnPath & setCameraPositionOnPath) + cache invalidation when track moves
  const probe = h.makeObject3D({ scene, x: 0, y: 0, z: 0, origW: 20, origH: 20, origD: 20 });
  assert.equal(h.T3D.setObjectPositionOnPath(scene, probe, 'line_open', 0, 60, false, '+X', false, true), true);
  approx(probe.getX() + 10, 60, 1e-2, 'Pure world-distance placement via Progress=0, DistanceOffset=60');
  assert.equal(h.T3D.setObjectPositionOnPath(scene, probe, 'train_loop', 0.25, 0, false, '+X', false, true), true);
  const beforeMoveX = probe.getX();
  trackX = 500;
  assert.equal(h.T3D.setObjectPositionOnPath(scene, probe, 'train_loop', 0.25, 0, false, '+X', false, true), true);
  approx(probe.getX() - beforeMoveX, 500, 1e-2, 'Spline cache invalidates cleanly when SplineTrack3D moves');
  assert.equal(h.T3D.setCameraPositionOnPath(scene, '', 'train_loop', 0.5, -50, true, false), true);
  assert.ok(Math.abs(scene.getLayer('').getCameraX() - 500) > 100 || Math.abs(scene.getLayer('').getCameraY()) > 10, 'setCameraPositionOnPath updated camera position');
});

/* ============================================================================
 * 4. LIVE INTEROP TEST WITH CameraTweens3D.runtime.js
 * ========================================================================== */

console.log('\n[4/5] Live interoperability test with CameraTweens3D');

test('CameraTweens3D procedural breathing/shake layers cleanly atop Tween3D with zero cumulative drift', () => {
  assert.ok(fs.existsSync(CAMERA_TWEENS_RUNTIME_PATH), 'CameraTweens3D.runtime.js must exist');
  const h = createHarness();
  const ctSrc = fs.readFileSync(CAMERA_TWEENS_RUNTIME_PATH, 'utf8');
  vm.runInThisContext(ctSrc, { filename: 'CameraTweens3D.runtime.js' });
  const CT = h.gdjs.__cameraTweens3D;
  assert.ok(CT, 'gdjs.__cameraTweens3D loaded');

  const scene = h.makeScene();
  const layer = scene.getLayer('');
  layer.setCameraX(0); layer.setCameraY(0); layer.setCameraZ(300, 50);

  const player = h.makeObject3D({ scene, x: 0, y: 0, z: 0, w: 100, h: 100, d: 180 });
  const ctBeh = player.attachBehavior('CameraTweens3D', { owner: player });
  CT.initialize(player, ctBeh, {
    presetProfile: 'Immersive Horror (Outlast / RE7)',
    worldUnitsPerMeter: 100,
    layerName: '',
  });
  CT.addTrauma(ctBeh, 0.7);

  // Tween camera while CameraTweens3D breathes and shakes on top
  h.T3D.tweenCameraTransform(scene, 'dramaticCut', '', 250, -120, 180, 12, -8, 40, 0, 'easeInOutSine', 1.0);

  let maxShakeOffset = 0;
  for (let frame = 0; frame < 60; frame++) {
    scene.setElapsedMs(1000 / 60);
    // 1. Behavior doStepPreEvents (CameraTweens3D releases previous offsets)
    CT.doStepPreEvents(scene, player, ctBeh);
    // 2. callbacksRuntimeScenePreEvents (Tween3D steps base camera)
    h.T3D.stepScene(scene);
    // 3. Measure clean base vs post-events shaken camera
    const baseCamX = layer._cam.position.x;
    CT.doStepPostEvents(scene, player, ctBeh);
    maxShakeOffset = Math.max(maxShakeOffset, Math.abs(layer._cam.position.x - baseCamX));
  }

  assert.ok(maxShakeOffset > 0.001, `CameraTweens3D shake/breathing did apply offsets (${maxShakeOffset})`);
  assert.ok(h.T3D.cameraTweenHasFinished(scene, 'dramaticCut'));

  // Release CameraTweens3D on next pre-events and check zero base drift!
  CT.doStepPreEvents(scene, player, ctBeh);
  approx(layer._cam.position.x, 250 * 0.01, 1e-4, 'Base cam X exact after CameraTweens3D release');
  approx(layer._cam.position.y, -(-120) * 0.01, 1e-4, 'Base cam Y exact after CameraTweens3D release');
  approx(layer._cam.position.z, 180 * 0.01, 1e-4, 'Base cam Z exact after CameraTweens3D release');
  const expectedQ = math.eulerZYXToQuat(gdjs.toRad(12), gdjs.toRad(-8), gdjs.toRad(-40));
  assert.ok(quatAngleDeg(layer._cam.quaternion, expectedQ) < 1e-3, 'Base cam quaternion exact with zero drift');

  CT.dispose(scene, ctBeh);
});

/* ============================================================================
 * 5. GENERATED Tween3D.json ROUND-TRIP SMOKE CHECK
 * ========================================================================== */

console.log('\n[5/5] Generated Tween3D.json smoke verification');

test('Tween3D.json executes generated inlineCode cleanly against mock eventsFunctionContext', () => {
  const jsonPath = path.join(here, 'Tween3D.json');
  const ext = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
  const runtimeRaw = fs.readFileSync(path.join(here, 'Tween3D.runtime.js'), 'utf8');

  assert.equal(ext.name, 'Tween3D');
  assert.equal(ext.version, '2.6.2');
  assert.equal(ext.eventsBasedObjects.length, 1, 'SplineTrack3D custom 3D object exported');
  assert.equal(ext.eventsBasedObjects[0].name, 'SplineTrack3D');
  assert.equal(ext.eventsBasedBehaviors.length, 3);
  const behMap = new Map(ext.eventsBasedBehaviors.map((b) => [b.name, b]));
  const behDef = behMap.get('Tween3D');
  const shotBehDef = behMap.get('CameraShot3D');
  const wpBehDef = behMap.get('PathWaypoint3D');
  assert.ok(behDef && shotBehDef && wpBehDef, 'All 3 behaviors (Tween3D, CameraShot3D, PathWaypoint3D) present');

  const allBehFns = ext.eventsBasedBehaviors.flatMap((b) => b.eventsFunctions);
  const allFns = [...ext.eventsFunctions, ...allBehFns];

  // Verify every Expression & ExpressionAndCondition function serializes expressionType as { type: "expression" }
  const exprFns = allFns.filter(
    (f) => f.functionType === 'Expression' || f.functionType === 'ExpressionAndCondition'
  );
  assert.equal(exprFns.length, 10, 'Expected 10 numeric Expression / ExpressionAndCondition functions');
  for (const f of exprFns) {
    assert.ok(
      f.expressionType && typeof f.expressionType === 'object' && f.expressionType.type === 'expression',
      `${f.name} must have expressionType: { type: "expression" }, got ${JSON.stringify(f.expressionType)}`
    );
    if (f.functionType === 'ExpressionAndCondition') {
      assert.ok(typeof f.sentence === 'string' && f.sentence.length > 0, `${f.name} needs condition sentence`);
    }
  }

  // Verify StringExpression functions (CameraShot3D.ShotName, PathWaypoint3D.PathName)
  const strExprFns = allFns.filter((f) => f.functionType === 'StringExpression');
  assert.equal(strExprFns.length, 2, 'Expected 2 StringExpression functions');
  for (const f of strExprFns) {
    assert.equal(f.expressionType?.type, 'string', `${f.name} must have expressionType: { type: "string" }`);
  }

  // Verify async: true on AwaitCameraTween3D & Tween3D.AwaitTween3D
  const awaitCamFn = ext.eventsFunctions.find((f) => f.name === 'AwaitCameraTween3D');
  const awaitObjFn = behDef.eventsFunctions.find((f) => f.name === 'AwaitTween3D');
  assert.equal(awaitCamFn?.async, true, 'AwaitCameraTween3D must have async: true');
  assert.equal(awaitObjFn?.async, true, 'Tween3D.AwaitTween3D must have async: true');
  assert.ok(awaitCamFn.events[0].inlineCode.includes('ManuallyResolvableTask'));
  assert.ok(awaitObjFn.events[0].inlineCode.includes('ManuallyResolvableTask'));

  // Verify identifier supplementaryInformation (must start with scene/object), max params <= 14, & trailing optional rules
  for (const f of allFns) {
    assert.ok((f.parameters || []).length <= 14, `${f.name} has too many parameters (${(f.parameters || []).length})`);
    let seenOptional = false;
    for (const p of f.parameters || []) {
      if (p.type === 'identifier') {
        assert.ok(
          typeof p.supplementaryInformation === 'string' && /^(scene|object)/.test(p.supplementaryInformation),
          `${f.name}.${p.name} identifier scope must start with scene/object, got ${JSON.stringify(p.supplementaryInformation)}`
        );
      }
      if (p.optional) {
        seenOptional = true;
        assert.equal(typeof p.defaultValue, 'string', `${f.name}.${p.name} optional needs string defaultValue`);
      } else {
        assert.equal(seenOptional, false, `${f.name}.${p.name} required param cannot follow optional param`);
      }
    }
  }
  for (const b of ext.eventsBasedBehaviors) {
    for (const f of b.eventsFunctions) {
      if (f.functionType === 'ExpressionAndCondition') {
        assert.ok(
          !/_PARAM0_\b/.test(f.sentence || ''),
          `${b.name}.${f.name} ExpressionAndCondition sentence must not contain _PARAM0_`
        );
      }
    }
  }

  // Verify free functions use 1-based _PARAM1_.._PARAMN_ (never _PARAM0_ = currentScene),
  // and behavior functions across all 3 behaviors use _PARAM0_ + _PARAM2_.._PARAM(N-1)_ (never _PARAM1_)
  for (const f of ext.eventsFunctions) {
    if (!f.sentence) continue;
    const count = (f.parameters || []).length;
    for (const m of f.sentence.matchAll(/_PARAM(\d+)_/g)) {
      const idx = Number(m[1]);
      assert.ok(
        idx >= 1 && idx <= count,
        `Free function ${f.name} sentence has invalid _PARAM${idx}_ (must be 1..${count})`
      );
    }
  }
  for (const b of ext.eventsBasedBehaviors) {
    for (const f of b.eventsFunctions) {
      if (!f.sentence) continue;
      const count = (f.parameters || []).length;
      for (const m of f.sentence.matchAll(/_PARAM(\d+)_/g)) {
        const idx = Number(m[1]);
        assert.ok(
          idx >= 0 && idx < count && idx !== 1,
          `Behavior ${b.name}.${f.name} sentence has invalid _PARAM${idx}_ (count=${count})`
        );
      }
    }
  }

  // Verify runtime appears strictly twice (onSceneLoaded + Tween3D.onCreated)
  let embedHits = 0;
  for (const f of allFns) {
    for (const ev of f.events) {
      if (ev.inlineCode.includes(runtimeRaw)) embedHits++;
    }
  }
  assert.equal(embedHits, 2, 'Runtime embedded strictly twice');

  // Execute generated inlineCode in an environment matching GDevelop's real startup order:
  // createObjectsFrom (CameraShot3D.onCreated, PathWaypoint3D.onCreated) runs BEFORE onSceneLoaded!
  const h = createHarness();
  delete globalThis.gdjs.__tween3D;
  const scene = h.makeScene();

  const makeCtx = (args = {}, objMap = {}, behName = 'Tween3D') => ({
    returnValue: undefined,
    task: undefined,
    getArgument: (name) => args[name],
    getObjects: (name) => objMap[name] || [],
    getBehaviorName: () => behName,
  });

  const runFree = (fnName, args, objMap) => {
    const f = ext.eventsFunctions.find((x) => x.name === fnName);
    assert.ok(f, `Missing free function ${fnName}`);
    const ctx = makeCtx(args, objMap);
    new Function('runtimeScene', 'eventsFunctionContext', f.events[0].inlineCode)(scene, ctx);
    return ctx;
  };

  const runBehOn = (bDef, bName, obj, fnName, args = {}, objMap = {}) => {
    const f = bDef.eventsFunctions.find((x) => x.name === fnName);
    assert.ok(f, `Missing behavior function ${bDef.name}.${fnName}`);
    const ctx = makeCtx(args, { ...objMap, Object: [obj] }, bName);
    new Function('runtimeScene', 'eventsFunctionContext', f.events[0].inlineCode)(scene, ctx);
    return ctx;
  };

  // Pre-init CameraShot3D & PathWaypoint3D (before onSceneLoaded!)
  const heroShotObj = h.makeObject3D({ scene, x: 300, y: 150, z: 80, w: 0, h: 0, d: 0, rz: 90 });
  const heroShotBeh = heroShotObj.attachBehavior('CameraShot3D', {
    owner: heroShotObj,
    _getShotName: () => 'HeroShot',
    _getFOV: () => 32,
    _getForwardAxis: () => '+X',
    _getAutoHideOnStart: () => true,
  });
  runBehOn(shotBehDef, 'CameraShot3D', heroShotObj, 'onCreated');
  assert.equal(heroShotObj.isHidden(), true, 'CameraShot3D pre-init hides marker');

  assert.ok(!wpBehDef.propertyDescriptors.some((p) => p.name === 'Order'), 'PathWaypoint3D no longer duplicates Order as a behavior property');

  const makeSimpleVars = (init) => {
    const map = new Map(Object.entries(init));
    return {
      has: (k) => map.has(k),
      get: (k) => ({
        getAsNumber: () => Number(map.get(k)),
        getAsString: () => String(map.get(k)),
        setNumber: (v) => map.set(k, Number(v)),
      }),
    };
  };

  const wp2Obj = h.makeObject3D({ scene, x: 400, y: 0, z: 120, w: 0, h: 0, d: 0 });
  wp2Obj.getVariables = () => makeSimpleVars({ Order: 2 });
  const wp2Beh = wp2Obj.attachBehavior('PathWaypoint3D', {
    owner: wp2Obj,
    _getPathName: () => 'heroDolly',
    _getAutoHideOnStart: () => true,
  });
  const wp1Obj = h.makeObject3D({ scene, x: 0, y: 0, z: 120, w: 0, h: 0, d: 0 });
  wp1Obj.getVariables = () => makeSimpleVars({ Order: 1 });
  const wp1Beh = wp1Obj.attachBehavior('PathWaypoint3D', {
    owner: wp1Obj,
    _getPathName: () => 'heroDolly',
    _getAutoHideOnStart: () => true,
  });
  runBehOn(wpBehDef, 'PathWaypoint3D', wp2Obj, 'onCreated');
  runBehOn(wpBehDef, 'PathWaypoint3D', wp1Obj, 'onCreated');
  assert.equal(wp1Obj.isHidden(), true, 'PathWaypoint3D pre-init hides waypoint');

  // Now run onSceneLoaded & Tween3D.onCreated
  const mover = h.makeObject3D({ scene, x: 0, y: 0, z: 0, origW: 100, origH: 100, origD: 100 });
  const beh = mover.attachBehavior('Tween3D', {
    owner: mover,
    _getTimeScale: () => 1,
  });
  runFree('onSceneLoaded', {});
  runBehOn(behDef, 'Tween3D', mover, 'onCreated');

  // Verify pre-registered CameraShot3D works right after onSceneLoaded
  runFree('CutCameraToShot3D', { ShotName: 'HeroShot', Layer: '' });
  approx(scene.getLayer('').getCameraX(), 300, 1e-3);
  approx(scene.getLayer('').getCamera3DFieldOfView(), 32, 1e-3);

  // Move marker and BlendCameraToShot3D + AwaitCameraTween3D async task
  heroShotObj.setX(500);
  runFree('BlendCameraToShot3D', {
    Name: 'blendHero', ShotName: 'HeroShot', Easing: 'linear', Duration: 0.5, Layer: '', TrackMarker: false,
  });
  const camAwaitCtx = runFree('AwaitCameraTween3D', { Name: 'blendHero' });
  assert.ok(camAwaitCtx.task, 'AwaitCameraTween3D assigns eventsFunctionContext.task');
  assert.equal(camAwaitCtx.task.isResolved, false);
  scene.stepPreEvents(0.5);
  assert.equal(camAwaitCtx.task.isResolved, true);
  assert.equal(runFree('CameraTweenHasFinished3D', { Name: 'blendHero' }).returnValue, true);
  assert.equal(runFree('CameraTweenProgress3D', { Name: 'blendHero' }).returnValue, 1);
  approx(scene.getLayer('').getCameraX(), 500, 1e-3);

  // PushCameraForward3D
  runFree('PushCameraForward3D', { Name: 'push', Distance: 100, Easing: 'linear', Duration: 0, Layer: '' });
  approx(scene.getLayer('').getCameraX(), 500, 1e-2);
  approx(scene.getLayer('').getCameraY(), 250, 1e-2, 'PushCameraForward3D moved +100 along +Y');
  approx(scene.getLayer('').getCameraZ(32), 80, 1e-2);

  // Pre-registered PathWaypoint3D works cleanly
  runFree('TweenCameraAlongPath3D', {
    Name: 'wpRun', PathName: 'heroDolly', Easing: 'linear', Duration: 0.5,
    FollowTangent: false, Closed: false, Layer: '',
  });
  scene.stepPreEvents(0.005);
  assert.ok(scene.getLayer('').getCameraX() < 10, 'Starts near wp1 (Order 1)');
  scene.stepPreEvents(0.245);
  approx(scene.getLayer('').getCameraX(), 200, 1e-2);
  scene.stepPreEvents(0.25);
  approx(scene.getLayer('').getCameraX(), 400, 1e-2);

  // Tween3D.TweenUniformScale3D + AwaitTween3D + AnyIsPlaying
  runBehOn(behDef, 'Tween3D', mover, 'TweenUniformScale3D', {
    Name: 'grow', Scale: 2, Easing: 'linear', Duration: 0.5, DestroyOnFinish: false, ScaleFromCenter: true,
  });
  assert.equal(runBehOn(behDef, 'Tween3D', mover, 'AnyIsPlaying').returnValue, true);
  const objAwaitCtx = runBehOn(behDef, 'Tween3D', mover, 'AwaitTween3D', { Name: 'grow' });
  assert.ok(objAwaitCtx.task && objAwaitCtx.task.isResolved === false);
  runBehOn(behDef, 'Tween3D', mover, 'doStepPreEvents');
  scene.setElapsedMs(500);
  runBehOn(behDef, 'Tween3D', mover, 'doStepPreEvents');
  assert.equal(objAwaitCtx.task.isResolved, true);
  assert.equal(runBehOn(behDef, 'Tween3D', mover, 'Progress', { Name: 'grow' }).returnValue, 1);
  approx(mover.getScaleX(), 2, 1e-3);

  // v2.6.0 generated-code smoke tests: TweenAlongPath3D (omitted optional args + offsets/reverse),
  // TweenAlongPathRange3D, SetPositionOnPath3D, and SetCameraPositionOnPath3D
  const pathObjA = h.makeObject3D({ scene, x: 0, y: 0, z: 0, origW: 20, origH: 20, origD: 20 });
  pathObjA.attachBehavior('Tween3D', { owner: pathObjA, _getTimeScale: () => 1 });
  runBehOn(behDef, 'Tween3D', pathObjA, 'onCreated');
  // Omitted trailing args must still behave identically to 0..1 forward
  runBehOn(behDef, 'Tween3D', pathObjA, 'TweenAlongPath3D', {
    Name: 'compat', PathName: 'heroDolly', Easing: 'linear', Duration: 0.5,
    FollowPath: true, ForwardAxis: '+X', Closed: false, DestroyOnFinish: false, CenterOnPath: true,
  });
  scene.setElapsedMs(1);
  runBehOn(behDef, 'Tween3D', pathObjA, 'doStepPreEvents');
  scene.setElapsedMs(500);
  runBehOn(behDef, 'Tween3D', pathObjA, 'doStepPreEvents');
  approx(pathObjA.getX() + 10, 400, 1e-1, 'Generated TweenAlongPath3D backwards-compatible when optional args omitted');

  // With Reverse + DistanceOffset
  runBehOn(behDef, 'Tween3D', pathObjA, 'TweenAlongPath3D', {
    Name: 'revOff', PathName: 'heroDolly', Easing: 'linear', Duration: 1.0,
    FollowPath: true, ForwardAxis: '+X', Closed: false, DestroyOnFinish: false, CenterOnPath: true,
    DistanceOffset: -40, FractionOffset: 0, Reverse: true,
  });
  scene.setElapsedMs(1);
  runBehOn(behDef, 'Tween3D', pathObjA, 'doStepPreEvents');
  approx(pathObjA.getX() + 10, 359.6, 1.0, 'Generated TweenAlongPath3D Reverse + DistanceOffset starts near 400 - 40 = 360');

  // TweenAlongPathRange3D (0.25 -> 0.75, DistanceOffset: 20 -> 120..320)
  runBehOn(behDef, 'Tween3D', pathObjA, 'TweenAlongPathRange3D', {
    Name: 'rng', PathName: 'heroDolly', StartFraction: 0.25, EndFraction: 0.75,
    Easing: 'linear', Duration: 1.0, FollowPath: false, ForwardAxis: '+X',
    Closed: false, DestroyOnFinish: false, CenterOnPath: true, DistanceOffset: 20,
  });
  scene.setElapsedMs(1);
  runBehOn(behDef, 'Tween3D', pathObjA, 'doStepPreEvents');
  approx(pathObjA.getX() + 10, 120.2, 1.0, 'Generated TweenAlongPathRange3D starts near 0.25*400 + 20 = 120');
  scene.setElapsedMs(1000);
  runBehOn(behDef, 'Tween3D', pathObjA, 'doStepPreEvents');
  approx(pathObjA.getX() + 10, 320, 1e-1);

  // SetPositionOnPath3D + SetCameraPositionOnPath3D
  runBehOn(behDef, 'Tween3D', pathObjA, 'SetPositionOnPath3D', {
    PathName: 'heroDolly', Progress: 0.5, DistanceOffset: -50,
    FollowPath: true, ForwardAxis: '+X', Closed: false, CenterOnPath: true,
  });
  approx(pathObjA.getX() + 10, 150, 1e-1, 'Generated SetPositionOnPath3D places object at 0.5*400 - 50 = 150');
  runFree('SetCameraPositionOnPath3D', {
    PathName: 'heroDolly', Progress: 0.25, DistanceOffset: 30, FollowTangent: true, Closed: false, Layer: '',
  });
  approx(scene.getLayer('').getCameraX(), 130, 1e-1, 'Generated SetCameraPositionOnPath3D places camera at 130');

  // Cleanup onDestroy hooks
  runBehOn(shotBehDef, 'CameraShot3D', heroShotObj, 'onDestroy');
  runBehOn(wpBehDef, 'PathWaypoint3D', wp1Obj, 'onDestroy');
  runBehOn(wpBehDef, 'PathWaypoint3D', wp2Obj, 'onDestroy');

  const eased = runFree('Ease3D', { Easing: 'easeInOutQuad', From: 0, To: 100, Progress: 0.5 }).returnValue;
  approx(eased, 50, 1e-4);
});

/* ------------------------------------------------------------- Summary */

console.log(`\n========================================`);
console.log(` Tween3D Tests: ${passed} passed, ${failed} failed`);
console.log(`========================================\n`);

if (failed > 0) process.exit(1);
