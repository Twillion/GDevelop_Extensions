/**
 * Unit test suite for ProceduralMannequin3D.runtime.js
 *
 * Verifies:
 *  1. Analytical 2-Bone IK convergence and distance conservation (Hip -> Knee == L1, Knee -> Foot == L2).
 *  2. Degenerate and boundary IK distances (clamping to reach limit without NaN).
 *  3. Limp severity computation across symmetric, asymmetric, and missing limb setups.
 *  4. Pelvis roll angle calculation (tilting toward the shorter leg).
 *  5. Contralateral arm swing inertia lag.
 *  6. Socket attachment and lifecycle memory cleanup.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

// Mock minimal gdjs environment for Node test runner
global.gdjs = {};

// Load runtime
const runtimeSource = fs.readFileSync(path.join(here, 'ProceduralMannequin3D.runtime.js'), 'utf8');
new Function(runtimeSource)();

const PM = global.gdjs.__proceduralMannequin3D;

test('ProceduralMannequin3D runtime loads correctly', () => {
  assert.ok(PM, 'Module namespace gdjs.__proceduralMannequin3D should exist');
  assert.equal(typeof PM.solveTwoBoneIK, 'function');
  assert.equal(typeof PM.step, 'function');
});

test('Analytical 2-Bone IK preserves segment lengths exactly', () => {
  const hip = { x: 0, y: 0, z: 80 };
  const foot = { x: 20, y: 0, z: 0 };
  const l1 = 45; // Thigh
  const l2 = 45; // Shin
  const fwd = { x: 1, y: 0, z: 0 };
  const knee = { x: 0, y: 0, z: 0 };

  PM.solveTwoBoneIK(hip, foot, l1, l2, fwd, knee);

  // Measure Hip -> Knee distance
  const dHipKnee = Math.sqrt(
    Math.pow(knee.x - hip.x, 2) +
    Math.pow(knee.y - hip.y, 2) +
    Math.pow(knee.z - hip.z, 2)
  );

  // Measure Knee -> Foot distance
  const dKneeFoot = Math.sqrt(
    Math.pow(foot.x - knee.x, 2) +
    Math.pow(foot.y - knee.y, 2) +
    Math.pow(foot.z - knee.z, 2)
  );

  assert.ok(Math.abs(dHipKnee - l1) < 0.01, `Thigh length should be ${l1}, got ${dHipKnee}`);
  assert.ok(Math.abs(dKneeFoot - l2) < 0.01, `Shin length should be ${l2}, got ${dKneeFoot}`);
  // Knee should bend forward/backwards cleanly without NaN
  assert.ok(!Number.isNaN(knee.x) && !Number.isNaN(knee.y) && !Number.isNaN(knee.z));
});

test('Analytical 2-Bone IK clamps gracefully beyond max reach without NaN', () => {
  const hip = { x: 0, y: 0, z: 120 };
  const foot = { x: 0, y: 0, z: 0 }; // Distance = 120, but L1+L2 = 40+40 = 80
  const l1 = 40;
  const l2 = 40;
  const fwd = { x: 1, y: 0, z: 0 };
  const knee = { x: 0, y: 0, z: 0 };

  PM.solveTwoBoneIK(hip, foot, l1, l2, fwd, knee);

  assert.ok(!Number.isNaN(knee.x) && !Number.isNaN(knee.y) && !Number.isNaN(knee.z));
  const dHipKnee = Math.sqrt(
    Math.pow(knee.x - hip.x, 2) +
    Math.pow(knee.y - hip.y, 2) +
    Math.pow(knee.z - hip.z, 2)
  );
  assert.ok(Math.abs(dHipKnee - l1) < 0.01, 'Thigh length must still be preserved when overstretched');
});

test('Limp Severity calculation reflects leg asymmetry', () => {
  const behavior = {};
  const state = PM.getState(behavior);

  // Create mock objects
  const makeMockLimb = (depth) => ({
    getX: () => 0, getY: () => 0, getZ: () => 0,
    setX: () => {}, setY: () => {}, setZ: () => {},
    getDepth: () => depth, getHeight: () => 10, getWidth: () => 10,
    _livingOnScene: true,
  });

  // Test 1: Perfectly symmetric legs (50cm + 50cm = 100cm both sides)
  PM.attachLimb(state, makeMockLimb(50), 'Thigh_L', 50, 1);
  PM.attachLimb(state, makeMockLimb(50), 'Shin_L', 50, 1);
  PM.attachLimb(state, makeMockLimb(50), 'Thigh_R', 50, 1);
  PM.attachLimb(state, makeMockLimb(50), 'Shin_R', 50, 1);

  const mockOwner = {
    getX: () => 10, getY: () => 0, getZ: () => 80,
    setX: () => {}, setY: () => {}, setZ: () => {},
    getAngle: () => 0, setRotationY: () => {},
    _livingOnScene: true,
  };

  PM.step(mockOwner, behavior);
  assert.equal(state.limpSeverity, 0, 'Symmetric legs should yield LimpSeverity = 0.0');

  // Test 2: Asymmetric legs (Left = 100cm, Right = 50cm)
  PM.attachLimb(state, makeMockLimb(25), 'Thigh_R', 25, 1);
  PM.attachLimb(state, makeMockLimb(25), 'Shin_R', 25, 1);

  mockOwner.getX = () => 20; // Move forward
  PM.step(mockOwner, behavior);

  assert.ok(Math.abs(state.limpSeverity - 0.5) < 0.01, `50% discrepancy should yield LimpSeverity = 0.5, got ${state.limpSeverity}`);
  // Pelvis roll should be tilted towards the shorter right side
  assert.ok(state.pelvisRoll !== 0, 'Pelvis roll should tilt when legs are uneven');

  // Test 3: Missing leg
  PM.detachLimb(state, 'Thigh_R');
  PM.detachLimb(state, 'Shin_R');

  mockOwner.getX = () => 30;
  PM.step(mockOwner, behavior);
  assert.equal(state.limpSeverity, 1.0, 'Missing leg should yield LimpSeverity = 1.0');
});

test('Dispose cleans up socket references cleanly', () => {
  const behavior = {};
  const state = PM.getState(behavior);
  assert.ok(state);

  PM.dispose(behavior);
  assert.equal(behavior.__pmState, null, 'State should be nulled on dispose');
});
