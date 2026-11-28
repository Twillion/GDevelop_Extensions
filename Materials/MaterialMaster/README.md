[← Back to All Extensions](../../README.md) · [Materials Category](../README.md) · [Download All Extensions (ZIP)](https://github.com/Twillion/GDevelop_Extensions/releases/latest)

# Material 3D: Micro-Extension Suite

A modular, composable 3D material system for GDevelop 5. Instead of one giant behavior with hundreds of cluttered settings, you start with **Material 3D Core** and only import the specific material effects you want.

---

## Quick Start (No Coding)

1. **Import `Material3DCore.json` first** into GDevelop (**Project Manager → Extensions → Import an extension**).
2. **Import only the add-ons you want** from the table below (click any `.json` link → **Download raw file** on GitHub).
3. **Attach them as Behaviors** to the same 3D object in GDevelop — they automatically combine without breaking each other.

> **Tip:** Every `.json` file is ready to import. Most sub-extensions also work standalone, though **Material 3D Core** is recommended as the base so your `.glb` textures and anisotropic filtering are managed cleanly.

---

## Suite Overview (Core + 19 Add-ons)

| Extension | Behavior Name | What It Does | Properties |
| --- | --- | --- | :---: |
| **[Material3DCore](Material3DCore.json)** | `MaterialCore3D` | **Start here.** Base PBR material owner, surface color, roughness/metalness, wireframe/fog, render flags, and centralized anisotropic filtering. Preserves authored `.glb` maps. | **30** |
| **[MaterialBRDF3D](sub_extensions/MaterialBRDF3D/MaterialBRDF3D.json)** | `BRDFMaterial` | 13 custom diffuse lighting models (Lambert, Burley, Oren-Nayar, Minnaert, Toon, Callisto, Velvet, etc.). | 15 |
| **[MaterialTextureMaps3D](sub_extensions/MaterialTextureMaps3D/MaterialTextureMaps3D.json)** | `TextureMaps3D` | Assign custom image texture maps (Albedo, Normal, Roughness, Metalness, Ambient Occlusion, Emissive). | 13 |
| **[MaterialPhysical3D](sub_extensions/MaterialPhysical3D/MaterialPhysical3D.json)** | `PhysicalMaterial3D` | Glass & physical surfaces: transmission, IOR, thickness, clearcoat, sheen, iridescence, and surface reflection anisotropy. | 19 |
| **[MaterialTriplanar3D](sub_extensions/MaterialTriplanar3D/MaterialTriplanar3D.json)** | `TriplanarMaterial3D` | 3-axis world/mesh-space projection mapping for terrains, cliff sides, and seamless geometry without UV unwrapping. | 8 |
| **[MaterialAnimated3D](sub_extensions/MaterialAnimated3D/MaterialAnimated3D.json)** | `AnimatedMaterial3D` | Texture UV scrolling, sprite-sheet flipbook playback, and live video textures. | 21 |
| **[MaterialDistortion3D](sub_extensions/MaterialDistortion3D/MaterialDistortion3D.json)** | `DistortionMaterial3D` | Procedural UV warping (Sine Waves, Ripples, Twists) for heat haze, underwater mirages, and portals. | 10 |
| **[MaterialRetroPSX3D](sub_extensions/MaterialRetroPSX3D/MaterialRetroPSX3D.json)** | `RetroPSXMaterial3D` | PS1-era vertex snapping, affine texture warping, 4x4 ordered Bayer dithering, and color quantization. | 16 |
| **[MaterialPatterns3D](sub_extensions/MaterialPatterns3D/MaterialPatterns3D.json)** | `TiledCustomPatternMaterial3D` | Infinite-resolution procedural patterns (brick, grid, tile, voronoi, wood, hexagons) with seedable weathering. | 27 |
| **[MaterialDecalDamage3D](sub_extensions/MaterialDecalDamage3D/MaterialDecalDamage3D.json)** | `DecalDamageMaterial3D` | Seedable procedural 3D noise overlays (blood splatter, rust weathering, surface cracks, fire char). | 11 |
| **[MaterialWetness3D](sub_extensions/MaterialWetness3D/MaterialWetness3D.json)** | `WetMaterial3D` | Dynamic wetness darkening, porous surface absorption, and water-film gloss. | 8 |
| **[MaterialMatcap3D](sub_extensions/MaterialMatcap3D/MaterialMatcap3D.json)** | `MatcapMaterial3D` | Spherical environment reflection (ZBrush/clay sculpting, metallic or iridescent spheres) with zero real-time lights. | 8 |
| **[MaterialToonRamp3D](sub_extensions/MaterialToonRamp3D/MaterialToonRamp3D.json)** | `ToonRampMaterial3D` | Quantized cel-shading light bands, customizable shadow stepping smoothness, and anime-style hard specular cutoff. | 8 |
| **[MaterialEmissivePulse3D](sub_extensions/MaterialEmissivePulse3D/MaterialEmissivePulse3D.json)** | `EmissivePulseMaterial3D` | Animated glowing waveforms (Sine, Triangle, Sawtooth, Pulse, Heartbeat, Flicker, Strobe). | 10 |
| **[MaterialRimGlow3D](sub_extensions/MaterialRimGlow3D/MaterialRimGlow3D.json)** | `RimGlowMaterial3D` | Additive Fresnel silhouette edge emission for sci-fi shields, auras, and dramatic backlighting. | 8 |
| **[MaterialSubsurface3D](sub_extensions/MaterialSubsurface3D/MaterialSubsurface3D.json)** | `SubsurfaceMaterial3D` | Translucent backlight scattering for skin, wax, leaves, and organic surfaces. | 9 |
| **[MaterialDissolve3D](sub_extensions/MaterialDissolve3D/MaterialDissolve3D.json)** | `DissolveMaterial3D` | Procedural 3D noise disintegration cutouts with glowing burn edges for deaths and teleportation. | 11 |
| **[MaterialPosterize3D](sub_extensions/MaterialPosterize3D/MaterialPosterize3D.json)** | `PosterizeMaterial3D` | Quantizes per-material fragment colors into discrete bands for stylized or retro looks. | 7 |
| **[MaterialHologram3D](sub_extensions/MaterialHologram3D/MaterialHologram3D.json)** | `HologramMaterial3D` | Sci-fi translucent projection with horizontal scanlines, glitch flicker, and Fresnel edge alpha. | 12 |
| **[MaterialSpecularAA3D](sub_extensions/MaterialSpecularAA3D/MaterialSpecularAA3D.json)** | `SpecularAA3D` | Geometric specular anti-aliasing to eliminate shimmering highlights at grazing angles. | 4 |

---

<details>
<summary><strong>For Developers</strong> — Architecture, ShaderChain ordering, and build/test commands</summary>

Creating a custom sub-extension? See the [Sub-Extension Developer Guide & API Reference](SUB_EXTENSION_API.md).

### Architectural Principles

1. **Material 3D Core as the Single Authority:**
   - Owns the Three.js material lifecycle, mesh discovery, target filtering, and shader rebuild dispatching.
   - **Centralized Anisotropic Filtering:** Anisotropic texture filtering is exclusively managed by `Material3DCore`. All sub-extensions have duplicate anisotropy dropdowns removed, eliminating multi-writer texture sampler conflicts.
2. **Preservation of Authored Model Assets:**
   - Core never overtakes or destroys authored `.glb` material texture maps by default.
   - Loose texture map slot assignment is opt-in via `MaterialTextureMaps3D`.
3. **Composable Shader Injections:**
   - Uses `ShaderChain` to coordinate GLSL injectors from independent extensions without overwriting each other's shader hooks.
   - Contributors declare deterministic ordering:
     - Band 100: `brdf` (100)
     - Band 150: `texture-maps` (150)
     - Band 200: `physical` (200), `triplanar` (250)
     - Band 350: `animated` (350), `distortion` (360), `retro-psx` (380)
     - Band 400: `toon-ramp` (400), `pattern` (420), `decal-damage` (460)
     - Band 500: `wet` (500), `matcap` (550)
     - Band 600: `emissive-pulse` (620), `rim-glow` (630), `subsurface` (650)
     - Band 800: `dissolve` (820), `posterize3d` (850), `hologram` (870)
     - Band 900: `specular-aa` (900)

### Building and Testing

From the repository root:

```sh
# Build Core and all 19 sub-extensions
node Materials/MaterialMaster/build-extension.mjs
node Materials/MaterialMaster/sub_extensions/MaterialTextureMaps3D/build-extension.mjs
node Materials/MaterialMaster/sub_extensions/MaterialPhysical3D/build-extension.mjs
node Materials/MaterialMaster/sub_extensions/MaterialTriplanar3D/build-extension.mjs
node Materials/MaterialMaster/sub_extensions/MaterialAnimated3D/build-extension.mjs
node Materials/MaterialMaster/sub_extensions/MaterialDistortion3D/build-extension.mjs
node Materials/MaterialMaster/sub_extensions/MaterialRetroPSX3D/build-extension.mjs
node Materials/MaterialMaster/sub_extensions/MaterialPatterns3D/build-extension.mjs
node Materials/MaterialMaster/sub_extensions/MaterialDecalDamage3D/build-extension.mjs
node Materials/MaterialMaster/sub_extensions/MaterialWetness3D/build-extension.mjs
node Materials/MaterialMaster/sub_extensions/MaterialMatcap3D/build-extension.mjs
node Materials/MaterialMaster/sub_extensions/MaterialToonRamp3D/build-extension.mjs
node Materials/MaterialMaster/sub_extensions/MaterialEmissivePulse3D/build-extension.mjs
node Materials/MaterialMaster/sub_extensions/MaterialRimGlow3D/build-extension.mjs
node Materials/MaterialMaster/sub_extensions/MaterialSubsurface3D/build-extension.mjs
node Materials/MaterialMaster/sub_extensions/MaterialDissolve3D/build-extension.mjs
node Materials/MaterialMaster/sub_extensions/MaterialPosterize3D/build-extension.mjs
node Materials/MaterialMaster/sub_extensions/MaterialHologram3D/build-extension.mjs
node Materials/MaterialMaster/sub_extensions/MaterialBRDF3D/build-extension.mjs
node Materials/MaterialMaster/sub_extensions/MaterialSpecularAA3D/build-extension.mjs

# Run the full suite runtime and metadata test
node Materials/MaterialMaster/test-material-suite.mjs

# Run the integration fixture against the harness's bundled Three.js
node Materials/MaterialMaster/test-shader-fixture.mjs

# Compile and render the shipped ToonRamp in an isolated headless browser
node Materials/MaterialMaster/test-toon-ramp-webgl.mjs

# Run the dedicated headless WebGL Specular AA test (101 assertions)
node Materials/MaterialMaster/sub_extensions/MaterialSpecularAA3D/test-specular-aa.mjs
```

ToonRamp remaps direct and ambient diffuse after the base BRDF; it does not preserve the BRDF's
original diffuse response. Subsurface adds its tint afterward. Its shader order is 400; the
material-controller contributor order remains 610. The ToonRamp WebGL checks use Three.js r185
in the current harness and run without interacting with the open editor.

</details>
