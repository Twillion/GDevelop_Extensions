# Mesh Deformation 3D (MeshDeformation)

Physical 3D mesh deformation, procedural cube subdivision, pattern relief, geological weathering, and organic neighbour blending for GDevelop 5.

Version **1.0.1** uses GDevelop scene units for absolute inflate and blend radius, and turning subdivision off restores the original vertex layout. If you had reduced absolute distances to compensate for the previous renderer scaling error, restore your intended scene-unit values. Use **Outline 3D 1.1.1** to keep silhouette and edge ink attached when the surface rebuilds.

Version **1.0.2** coordinates with **AutoMeshLOD3D 2.0.1**. When deformation starts, LOD returns the full mesh before deformation captures its base. LOD can resume on that mesh after deformation releases it.

`MeshDeformation` allows you to create high-detail physical geometry (such as eroded cliff faces, carved stone blocks, cobblestone surfaces, and organic voxel-style terrain) directly on stock 3D models or GDevelop's built-in 3D Cube (`Cube3DObject`) without sculpting high-poly assets or baking displacement maps in external tools.

---

## 🚀 Key Features

- **Procedural Box Subdivision:** Dynamically subdivides 6-face cubes into high-density vertex grids ($6 \times (N+1)^2$ vertices) while respecting configurable geometry budgets.
- **4 Displacement Modes:**
  - **`Hybrid`:** Combines procedural geometric patterns with geological weathering and micro-pitting.
  - **`Pattern Driven`:** Displaces vertices inward/outward along base normals based on 2D SDF patterns (Brick, Checker, Grid, Hexagons, Voronoi, Wood Planks, etc.).
  - **`Geological Weathering`:** Uses multi-octave 3D fractal simplex noise with horizontal sedimentary terraces, sharp terrace shelves, and corner/edge erosion.
  - **`Custom Noise`:** Clean, predictable layered FBM noise without pattern or terrace processing.
- **Surface Expansion & Sealing:**
  - `Inflate`: Expands surface volume outward in relative or world units.
  - `EdgeSeal` & `EdgeSealWidth`: Restores eroded border rims along face edges, keeping tightly packed blocks flush without gaps.
  - `BridgeSeams`: Seamlessly welds shared vertices across adjacent cube faces to prevent cracks.
- **Organic Neighbour Blending:**
  - Automatically identifies nearby participating cubes in the same `BlendGroup`.
  - Bulges and smoothly fuses adjacent faces together into contiguous rock formations or terrain masses.
  - Dynamically updates when neighbours are added, moved, or destroyed.
- **Crevice Shading:**
  - Approximates contact ambient occlusion and gap shadows based on displacement depth and pattern gaps.
  - Automatically calculates vertex colors and tints deep crevices darker while preserving the underlying object color.
- **Single-Owner Geometry Architecture:**
  - Exclusively manages `mesh.geometry` via `GeometryController3D`.
  - Completely preserves the original pristine geometry and restores it cleanly upon behavior removal.
- **Seamless Interoperability:**
  - Works 100% standalone with standard GDevelop 3D objects.
  - Automatically detects `MaterialMaster` when present to synchronize procedural pattern parameters and request `vertexColors` activation.

---

## 📦 Import & Usage

1. In GDevelop, open the **Project Manager** $\rightarrow$ **Game settings** $\rightarrow$ **Extensions**.
2. Click **Search for new extensions** $\rightarrow$ **Import extension** $\rightarrow$ select `MeshDeformation.json`.
3. Add the **Mesh Deformation 3D** behavior to any 3D object (such as a 3D Cube).
4. Configure the **Displacement Mode**, **Subdivision**, and deformation parameters in the behavior inspector.

---

## ⚙️ Properties Reference

### Displacement & Mode
- **Displacement mode:** `Hybrid`, `Pattern Driven`, `Geological Weathering`, or `Custom Noise`.
- **Enabled:** Quickly enable/disable deformation without resetting configured properties.

### Geometry Budget
- **Subdivide cubes:** When enabled on a `Cube3DObject`, automatically rebuilds the mesh with a subdivided `THREE.BoxGeometry`.
- **Subdivision:** Number of segments per face (e.g. `8` = 486 vertices, `12` = 1,014 vertices, `16` = 1,734 vertices).
- **Max vertices per object:** Safety threshold (default `20,000`) preventing accidental runaway subdivisions.
- **Preserve sharp edges:** Retains crisp normal discontinuities at cube edges where desired.
- **Bridge seams:** Normalizes offsets and normals along shared face boundaries.

### Surface Expansion
- **Use relative units:** When `true`, expansion and blend values scale proportionally with the object's smallest dimension.
- **Inflate:** Distance to push the surface outward.
- **Edge seal:** Clamps corner erosion back to the base surface at the face borders (`0` = open chipped edges, `1` = flush sealed edges).
- **Edge seal width:** Width of the sealed border zone.

### Neighbour Blending
- **Blend with neighbours:** Enables proximity detection and surface fusion with adjacent cubes.
- **Blend group:** Only blend with objects sharing the same group name (empty string blends with all participating objects).
- **Blend radius:** Interaction reach for neighbour fusion.
- **Blend corner radius:** Softens the fusion bridge where multiple cubes meet.

### Pattern Displacement
- **Use direct pattern:** When `true`, uses the behavior's own pattern settings; when `false`, reads from `PatternMaterial3D` on the object if present.
- **Pattern type:** `Brick`, `Grid`, `Checker`, `Stripes`, `Dots`, `Hexagons`, `Voronoi`, `Herringbone`, `Basketweave`, `WoodPlanks`, `Solid`.
- **Pattern depth / raise:** Inward depression for grout/gaps and outward raise for tiles/bricks.
- **Pattern bevel / height variance / surface noise:** Adds physical realism, micro-tilt, and chipping across individual tiles.

### Geological Displacement
- **Roughness strength:** Amplitude of the 3D fractal noise displacement.
- **Noise frequency / octaves / persistence / lacunarity:** Full control over fractal noise scales and detail.
- **Terrace layers & sharpness:** Creates stratified sedimentary rock layers with cliff shelves.
- **Corner erosion:** Chips and rounds sharp object corners and edges.
- **Micro pitting:** High-frequency surface porosity.

### Crevice Shading
- **Crevice shading:** Darkness multiplier for recesses, cracks, and mortar lines (`0` to `1`).

---

## 🛠️ Building & Testing

To build the extension JSON from runtime source:
```sh
node Meshes/MeshDeformation/build-extension.mjs
```

To run the automated Node test suite:
```sh
node Meshes/MeshDeformation/test-meshdeformation.mjs
```

Run `node Meshes/MeshDeformation/test-current-runtime.mjs` for the scale, topology, relief, and Outline 3D integration checks on GDevelop's bundled Three.js.
