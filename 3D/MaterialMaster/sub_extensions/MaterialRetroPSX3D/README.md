# Material 3D: Retro PSX & Pixelation (`MaterialRetroPSX3D`)

**Author:** Christopher Monhollen (`Twillion`)  
**Version:** 1.0.0 · **Category:** 3D  
**Tested against:** GDevelop 5 with Three.js r160

A modular sub-extension for the **Material 3D Suite** (`Material3DCore` / `MaterialMaster`) that brings authentic 90s console aesthetics, PSX hardware emulation, and stylized "fake pixel art" to 3D meshes without needing hand-drawn pixel-art textures.

---

## What It Does

Standard high-resolution PBR textures and 3D models often look too clean or modern for retro-themed games. Instead of manually downscaling textures in external image editors or applying a fullscreen post-processing filter that blurs the entire screen (including UI and silhouettes), **MaterialRetroPSX3D** applies retro visual effects directly to the material and geometry:

1. **Surface UV Pixelation:** Quantizes standard/high-res texture coordinates into discrete, customizable pixel blocks ($32\times 32$, $64\times 64$, $128\times 128$) directly on the 3D surface.
2. **Point / Nearest-Neighbor Filtering Enforcement:** Uses per-material texture clones with `THREE.NearestFilter`, leaving shared source textures untouched and restoring them upon removal or disposal. Existing per-object Animated Material texture clones are filtered in place so scrolling and flipbooks keep working.
3. **Affine Texture Warping ("Texture Swimming"):** Recreates the authentic PS1 perspective-uncorrected texture mapping as polygons tilt and rotate relative to the camera.
4. **Vertex Jitter / Snapping ("Polygon Wobble"):** Emulates fixed-point integer coordinate math by snapping clip-space vertex positions to a retro resolution grid (e.g. 240 for a $320\times 240$ look).
5. **15-Bit Color Banding & 4×4 Bayer Dithering:** Recreates 32 levels per RGB channel with hardware cross-hatch matrix dithering across lighting and shadow ramps.

Surface UV pixelation and affine warping currently affect the albedo map. Point filtering applies to the material's texture maps, including PBR maps. World Space Density computes the albedo UV grid from the triangle's 3D size and UV gradients; triangles with collapsed UVs fall back to the X/Y UV resolutions.

---

## Presets

| Preset | Pixelation | Affine Warp | Vertex Snapping | Color Depth | Bayer Dither | Dither Scale |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| **Authentic PSX** | $32\times 32$ (On) | On ($1.0$) | Grid 320×240 | 32 (15-bit) | $1.2$ | $2.0$ |
| **Crunchy Pixel Art** | $24\times 24$ (On) | Off | Off | 12 (9-bit) | $1.5$ | $2.0$ |
| **Dithered 16-Bit** | Off | Off | Off | 16 (12-bit) | $1.5$ | $2.0$ |
| **Vertex Wobble Only**| Off | Off | Grid 213×160 | Off | Off | $1.0$ |
| **Custom** | User-defined | User-defined | User-defined | User-defined | User-defined | User-defined |

---

## Behavior Properties

### Presets & Profile
* **Retro Preset:** Named presets apply their complete profile. Select `Custom` to use the individual inspector properties. An event action changing an individual effect setting copies the active preset into `Custom` first, preserving its other values.

### Surface Pixelation
* **Enable pixelation:** Quantize surface texture coordinates to a pixel grid (`true` / `false`).
* **Pixel mode:** `UV Resolution` or `World Space Density`.
* **Pixel resolution X:** Number of texel blocks horizontally across U (default: `32`).
* **Pixel resolution Y:** Number of texel blocks vertically across V (default: `32`).
* **World texel density:** Pixels per meter when Pixel mode is set to World Space Density (default: `32`).
* **Force nearest filtering:** Enforces sharp point sampling on textures, disabling blurry bilinear filtering (default: `true`).

### PSX Geometry & Warping
* **Enable affine texture warping:** Bypasses perspective-correct UV division for authentic PS1 texture swimming (`true` / `false`).
* **Affine warp intensity:** Intensity of affine texture warping ($0.0$ to $1.0$).
* **Enable vertex jitter/snapping:** Snaps 3D vertices to a discrete screen-space grid (`true` / `false`).
* **Vertex snap resolution:** Grid resolution for vertex snapping (default: `240`).

### Color & Dithering
* **Color depth bands:** Discrete color levels per channel ($32$ for 15-bit RGB 5:5:5, $16$ for 12-bit, $12$ for crunchy, $0$ for continuous).
* **Bayer dither strength:** Intensity of the 4×4 ordered Bayer dithering matrix on lighting ramps.
* **Bayer dither pixel scale:** Size of dither matrix cells in screen pixels (default: `2.0`). Essential for high-DPI and 1080p+ screens where 1px dither is invisible.

### Targeting
* **Target mode:** `All materials`, `First material`, `Material index`, `Material name`, or `Mesh name`.
* **Material slot index:** Used when Target mode is `Material index`.
* **Material name:** Matches authored `.glb` material name.
* **Mesh name:** Matches authored `.glb` mesh node name.

---

## Integration & Standalone Dual-Mode

This sub-extension works seamlessly in both setups:
* **Standalone Mode:** Can be attached directly to any 3D object (`Cube3D`, `Box3D`, or `Model3D`) without requiring `MaterialCore3D`. It bundles its own lightweight runtime manager and `ShaderChain` coordinator.
* **Material 3D Core Mode:** When `MaterialCore3D` is attached to the object, it automatically integrates via `SUB_EXTENSION_API.md`:
  - Registers as contributor ID `'retro-psx'` in order band 390, after UV animation; its shader injector runs in band 250.
  - Injects into `#include <common>`, `#include <project_vertex>`, `#include <map_fragment>` (band 250), and `#include <dithering_fragment>` (band 850).
  - Preserves single material ownership and coexists with `MaterialAnimated3D`, `MaterialTextureMaps3D`, `MaterialBRDF3D`, etc.
