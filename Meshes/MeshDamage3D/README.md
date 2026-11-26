# MeshDamage3D — 3D Physical Mesh Damage & Softbody Deformation

A physical 3D geometry deformation, procedural remeshing, pillow puffing, and softbody dynamics extension for GDevelop 5 with native Jolt Physics (`Physics3D`) collision mesh synchronization.

---

## Key Features

1. **Physical Deformation Modes:**
   - **Dent:** Metal impact indentation with plastic flow rim/ridge displacement.
   - **Crumple:** Vehicle crash accordion folding with sinusoidal wrinkle noise.
   - **Crater:** Steep ballistic projectile puncture with raised ejecta lip rim.
   - **Blast:** Spherical shockwave displacement pushing vertices radially from explosion origin.
   - **Chip:** Brittle fracture edge cleavage for stone and concrete.

2. **Material Physics Parameters:**
   - **Hardness (1-100):** Indentation resistance; modulates effective penetration depth.
   - **Toughness (1-100):** Ductility vs. brittle fracture; high toughness yields smooth continuous deformation, low toughness creates jagged tearing.
   - **Density (1-100):** Mass inertia factor influencing impact resistance and softbody vibration.
   - **Plasticity (0-100%):** Division between permanent plastic deformation and elastic springback.
   - **YieldStrength:** Minimum impact velocity/impulse required before permanent plastic deformation begins.
   - **MaxDeformationDepth:** Strict safety clamp preventing inverted or inside-out geometry.

3. **Procedural Remeshing & Pillow Dynamics:**
   - **Procedural Subdivision:** Subdivides low-poly cubes or meshes into 4x or 16x triangles for smooth high-fidelity deformation.
   - **Pillow Puffing:** Plush internal inflation expanding vertices along local normals while edge seam tension keeps borders tight and corners rounded.
   - **Softbody Simulation:** Dynamic spring-damper jiggle simulation with automatic energy dissipation sleep.

4. **Jolt Physics (`Physics3D`) Synchronization:**
   - Detects velocity shock impulses during physical collisions.
   - Dynamically rebuilds Jolt collision mesh (`Jolt.MeshShapeSettings`) and overrides the active physics collider via `bodyInterface.SetShape(bodyId, shape, true, Jolt.EActivation_Activate)`.

5. **Single Ownership Architecture:**
   - Adheres strictly to single-ownership geometry management: caches pristine base geometry on attach and restores it upon behavior destruction.
   - Mutates `mesh.geometry` only, never altering `mesh.material`.
   - Fully compatible with `MaterialMaster` and all shader sub-extensions (such as `MaterialDecalDamage3D` for blood/rust decals on top of physical dents).

---

## Behavior Properties

| Property | Type | Default | Description |
|---|---|---|---|
| `Enabled` | Boolean | `true` | Enable or disable physical deformation. |
| `DeformationMode` | Choice | `Dent` | Default mode: `Dent`, `Crumple`, `Crater`, `Blast`, or `Chip`. |
| `Hardness` | Number | `50` | Resistance to indentation (1=clay/foam, 100=reinforced armor). |
| `Toughness` | Number | `50` | Ductility vs brittle fracture (1=brittle stone, 100=ductile titanium). |
| `Density` | Number | `50` | Material mass density influencing softbody inertia and impact threshold. |
| `Plasticity` | Number | `70` | Percentage of deformation that remains permanent vs elastic springback. |
| `YieldStrength` | Number | `20` | Velocity threshold required to start permanent plastic deformation. |
| `PunctureThreshold` | Number | `80` | Force required to penetrate and crater through geometry. |
| `MaxDeformationDepth`| Number | `50` | Maximum displacement clamp preventing mesh self-inversion. |
| `SubdivideLevels` | Number | `0` | Procedural subdivision levels (0=original, 1=4x triangles, 2=16x triangles). |
| `AutoPillowPuff` | Boolean | `false` | Automatically inflates geometry into a plush pillow shape on start. |
| `PillowPuffAmount` | Number | `5.0` | Outward inflation expansion distance at face centers. |
| `PillowSeamTension` | Number | `2.0` | Seam tightness exponent keeping borders taut. |
| `PillowCornerRounding` | Number | `0.2` | Spherical rounding factor applied to mesh corners (0.0 to 1.0). |
| `SoftbodyStiffness` | Number | `50` | Spring constant $k$ for elastic vibration and jiggle. |
| `SoftbodyDamping` | Number | `5` | Oscillation damping $c$ dissipating vibration energy over time. |
| `AutoSyncPhysics` | Boolean | `true` | Automatically updates Jolt physics collision shape when geometry deforms. |
| `TargetMeshName` | String | `""` | Optional child mesh node name (blank = first mesh found). |

---

## Actions, Conditions & Expressions

### Actions
- `ApplyDent(X, Y, Z, NormalX, NormalY, NormalZ, Radius, Depth)`
- `ApplyCrumple(X, Y, Z, NormalX, NormalY, NormalZ, Radius, Depth)`
- `ApplyCrater(X, Y, Z, NormalX, NormalY, NormalZ, Radius, Depth)`
- `ApplyBlast(X, Y, Z, Radius, Depth)`
- `ApplyChip(X, Y, Z, NormalX, NormalY, NormalZ, Radius, Depth)`
- `ApplyPillowPuff(PuffAmount, SeamTension, CornerRounding)`
- `TriggerSoftbodyJiggle(ImpulseX, ImpulseY, ImpulseZ)`
- `ResetDeformation()`
- `SyncPhysicsCollider()`
- Setters for all behavior properties (`SetHardness`, `SetToughness`, `SetPlasticity`, `SetSubdivideLevels`, etc.)

### Conditions
- `IsEnabled()`
- `HasDeformation()`
- `IsSoftbodyActive()`
- `IsPhysicsSynced()`

### Expressions
- `TotalDeformation()`: Total accumulated deformation depth.
- `ImpactCount()`: Number of impacts applied.
- `VertexCount()`: Current vertex count of the working geometry.
- `Hardness()`, `Toughness()`, `Density()`, `Plasticity()`, `YieldStrength()`, `PuffAmount()`
- `State()`: Diagnostic string (`Ready`, `WaitingForMesh`, `Uninitialized`).
- `DeformationMode()`: Current mode name.

---

## Building and Testing

```sh
# Build MeshDamage3D extension JSON
node Meshes/MeshDamage3D/build-extension.mjs

# Run the test suite (45 assertions)
node Meshes/MeshDamage3D/test-meshdamage.mjs
```
