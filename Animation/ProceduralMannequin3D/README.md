# Procedural Mannequin 3D — 0.1.0

A procedural kinematics, gait, and inverse-kinematics (IK) extension for GDevelop 3D.
Drives realistic and comedic walking animations directly from equipped 3D limb objects without pre-baked animation clips.

## Features

- **Object-Driven Kinematics:** Attach any 3D object (Cube3D, Model3D) to sockets (`Head`, `Thigh_L`, `Shin_L`, `Foot_L`, `Thigh_R`, `Shin_R`, `Foot_R`, `UpperArm_L`, `Forearm_L`, `Hand_L`, `UpperArm_R`, `Forearm_R`, `Hand_R`).
- **Emergent Limp Physics:** When left and right leg lengths differ, the gait engine dynamically drops the pelvis onto the stance leg and applies roll tilt ($\theta_{\text{roll}} = \arctan(\Delta Z / \text{PelvisWidth})$) toward the shorter leg.
- **Analytical 2-Bone IK:** Closed-form Law of Cosines knee and elbow solver with sagittal bending constraints. Guaranteed $O(1)$ constant time with zero iterative jitter or NaN singularities.
- **Ground-Displacement Stride:** Step frequency and stride distance adapt to the physical reach of the equipped limbs.
- **Contralateral Pendulum Arm Swing:** Arms counter-swing with mass-inertia lag and drag damping.
- **Gameplay Metrics:** Expressions for `LimpSeverity()` (0.0 to 1.0), `PelvisRollAngle()`, and `FootTouchdown("Left"|"Right")` for triggering dynamic footstep audio or resident suspicion.

## Usage in GDevelop

### 1. Installation
In GDevelop:
1. Open **Project Manager → Extensions → Import extension → from file**.
2. Select `ProceduralMannequin3D.json`.
3. Add the **Procedural Mannequin 3D** behavior to your character's root Torso 3D object.

### 2. Attaching Limbs
In your event sheet at scene startup (or when picking up / crafting limbs):
```
Condition: At the beginning of the scene (Trigger once)
Actions:
  - Attach limb [BurlapThigh_L] to socket "Thigh_L" of [Player] (length: 0, mass: 0)
  - Attach limb [BurlapShin_L] to socket "Shin_L" of [Player] (length: 0, mass: 0)
  - Attach limb [PegLeg_R] to socket "Thigh_R" of [Player] (length: 0, mass: 0)
  - Attach limb [PegShin_R] to socket "Shin_R" of [Player] (length: 0, mass: 0)
```
*(Leaving Length and Mass at 0 auto-detects them from the object's 3D depth and mass variables!)*

### 3. Footstep Sounds & Limp Reactions
```
Condition: The "Left" foot of [Player] touched down on the floor this frame
Actions:   Play sound "step_wood.wav"

Condition: [Player].ProceduralMannequin3D::LimpSeverity() > 0.35
Actions:   Change scene variable Suspicion: add 5 * TimeDelta()
```

## Architecture
- `ProceduralMannequin3D.runtime.js`: Core runtime engine in namespace `gdjs.__proceduralMannequin3D`.
- `build-extension.mjs`: Node build script generating the verified GDevelop JSON.
- `test-runtime.mjs`: Mathematical unit tests for IK segment length conservation and gait metrics.
