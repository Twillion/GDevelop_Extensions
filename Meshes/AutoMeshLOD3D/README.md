# AutoMeshLOD3D

AutoMeshLOD3D 2.0.1 generates two simpler versions of a mesh and switches between them as the camera moves. It measures from the mesh to the 3D camera on the object's own GDevelop layer. Distances use metres, with 1 metre equal to 100 GDevelop scene units. The default LOD1 and LOD2 thresholds are 2,500 and 6,000 scene units. Reduce them if your scene is smaller.

- AutoMeshLOD3D uses the first eligible indexed mesh on the object. It skips meshes with material arrays, partial draw ranges, and instanced meshes. Stock multi-material 3D boxes are skipped.
- Generation uses a Web Worker when available and falls back to synchronous processing when a worker cannot start. The mesh stays at full detail until the requested tier exists. Returning toward the camera uses a 10% hysteresis band.
- LOD switching uses a private clone, with one set of vertex buffers shared by all its tiers. Deactivation or removal restores the source geometry. The shadow cutoff temporarily suppresses existing shadow casting.
- Pair with **MeshDeformation 1.0.2** for safe handoff. Deformation takes priority on the mesh it owns. **Outline 3D 1.1.1** follows LOD's geometry and index changes.
- The legacy HLOD action computes data without placing a proxy in the scene. JavaScript callers can await `gdjs.__autoMeshLOD3D.bakeHLODCluster(objects, budget)` to use the returned geometry data.

Import `AutoMeshLOD3D.json` and add the behavior to a 3D model. See [API_REFERENCE.md](API_REFERENCE.md) for editor controls and [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md) for the original design.

Run `node Meshes/AutoMeshLOD3D/test-runtime.mjs` for the decimator checks and `node Meshes/AutoMeshLOD3D/test-current-runtime.mjs` for generated events, browser workers, and geometry handoff tests.
