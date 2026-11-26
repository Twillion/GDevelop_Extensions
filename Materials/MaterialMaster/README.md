# Material 3D: Micro-Extension Suite

A modular, composable 3D material architecture for GDevelop 5. Built on Three.js, it replaces monolithic inspectors with clean, focused micro-extensions centered on **Material 3D Core**.

> **Developer Guide:** Creating a custom sub-extension? See the [Sub-Extension Developer Guide & API Reference](SUB_EXTENSION_API.md).

---

## Suite Overview

| Extension | Behavior Name | Description | Properties |
| --- | --- | --- | :---: |
| **[Material3DCore](Material3DCore.json)** | `MaterialCore3D` | Base PBR material owner, surface color, roughness/metalness, wireframe/fog, render flags, and **centralized anisotropic filtering**. Preserves authored `.glb` maps. | **30** |
| **[MaterialBRDF3D](sub_extensions/MaterialBRDF3D/MaterialBRDF3D.json)** | `BRDFMaterial` | 13 custom diffuse lighting models (Lambert, Burley, Oren-Nayar, Minnaert, Toon, Callisto, Velvet, etc.) patched composably via `onBeforeCompile`. | 15 |
| **[MaterialTextureMaps3D](sub_extensions/MaterialTextureMaps3D/MaterialTextureMaps3D.json)** | `TextureMaps3D` | Dynamic image texture map assignment (Albedo, Normal, Roughness, Metalness, Ambient Occlusion, Emissive). | 13 |
| **[MaterialPhysical3D](sub_extensions/MaterialPhysical3D/MaterialPhysical3D.json)** | `PhysicalMaterial3D` | Promotes to `MeshPhysicalMaterial`: transmission, glass IOR, thickness, clearcoat, sheen, iridescence, and physical surface reflection anisotropy. | 19 |
| **[MaterialTriplanar3D](sub_extensions/MaterialTriplanar3D/MaterialTriplanar3D.json)** | `TriplanarMaterial3D` | 3-axis world/mesh-space projection mapping for organic terrains, cliff sides, and seamless geometry without UV unwrapping. | 8 |
| **[MaterialAnimated3D](sub_extensions/MaterialAnimated3D/MaterialAnimated3D.json)** | `AnimatedMaterial3D` | Texture UV transform animations, scrolling, sprite-sheet flipbook playback, and live video textures. | 21 |
| **[MaterialDistortion3D](sub_extensions/MaterialDistortion3D/MaterialDistortion3D.json)** | `DistortionMaterial3D` | Procedural UV perturbation (Sine Waves, Ripples, Twists) for heat haze, underwater mirages, and psychic vortex warping. | 10 |
| **[MaterialRetroPSX3D](sub_extensions/MaterialRetroPSX3D/MaterialRetroPSX3D.json)** | `RetroPSXMaterial3D` | PS1-era geometric vertex snapping, affine texture warping, 4x4 ordered Bayer dithering, and color quantization. | 16 |
| **[MaterialPatterns3D](sub_extensions/MaterialPatterns3D/MaterialPatterns3D.json)** | `TiledCustomPatternMaterial3D` | Infinite-resolution procedural GLSL patterns (brick, grid, tile, voronoi, wood, hexagons) with seedable weathering and procedural PBR response. | 27 |
| **[MaterialDecalDamage3D](sub_extensions/MaterialDecalDamage3D/MaterialDecalDamage3D.json)** | `DecalDamageMaterial3D` | Seedable procedural 3D noise damage overlays (blood splatter, rust weathering, surface cracks, fire char) with roughness modulation. | 11 |
| **[MaterialWetness3D](sub_extensions/MaterialWetness3D/MaterialWetness3D.json)** | `WetMaterial3D` | Dynamic non-compounding wetness darkening, porous surface absorption, and water film gloss. | 8 |
| **[MaterialMatcap3D](sub_extensions/MaterialMatcap3D/MaterialMatcap3D.json)** | `MatcapMaterial3D` | High-performance spherical environment reflection capturing (ZBrush/clay sculpting, metallic or iridescent spheres) with zero real-time lights. | 8 |
| **[MaterialToonRamp3D](sub_extensions/MaterialToonRamp3D/MaterialToonRamp3D.json)** | `ToonRampMaterial3D` | Quantized direct cel-shading light bands, customizable shadow stepping smoothness, and anime-style hard specular cutoff. | 8 |
| **[MaterialEmissivePulse3D](sub_extensions/MaterialEmissivePulse3D/MaterialEmissivePulse3D.json)** | `EmissivePulseMaterial3D` | Animated emissive glowing waveforms (Sine, Triangle, Sawtooth, Pulse, Heartbeat, Flicker, Strobe). | 10 |
| **[MaterialRimGlow3D](sub_extensions/MaterialRimGlow3D/MaterialRimGlow3D.json)** | `RimGlowMaterial3D` | Additive Fresnel silhouette edge emission for sci-fi shields, auras, and dramatic backlighting. | 8 |
| **[MaterialSubsurface3D](sub_extensions/MaterialSubsurface3D/MaterialSubsurface3D.json)** | `SubsurfaceMaterial3D` | Wrapped diffuse lighting and transmitted backlight scattering for translucent organic surfaces, skin, wax, and foliage. | 9 |
| **[MaterialDissolve3D](sub_extensions/MaterialDissolve3D/MaterialDissolve3D.json)** | `DissolveMaterial3D` | Procedural 3D noise disintegration cutouts with high-intensity glowing burn edges for deaths and teleportation. | 11 |
| **[MaterialPosterize3D](sub_extensions/MaterialPosterize3D/MaterialPosterize3D.json)** | `PosterizeMaterial3D` | Quantizes per-material fragment colors into discrete bands for stylized, cel-shaded, or retro looks. | 7 |
| **[MaterialHologram3D](sub_extensions/MaterialHologram3D/MaterialHologram3D.json)** | `HologramMaterial3D` | Sci-fi translucent projection with horizontal scanlines, high-frequency glitch flicker, and Fresnel edge alpha. | 12 |
| **[MaterialSpecularAA3D](sub_extensions/MaterialSpecularAA3D/MaterialSpecularAA3D.json)** | `SpecularAA3D` | Tokuyoshi & Kaplanyan geometric specular anti-aliasing to eliminate specular shimmering at grazing angles. | 4 |

---

## Architectural Principles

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

---

## Building and Testing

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
# Covers Standard/Physical materials, authored maps, BRDF + Subsurface in both load orders,
# visible band/specular controls, uniform-only updates, and exact disable/dispose restoration.
node Materials/MaterialMaster/test-toon-ramp-webgl.mjs

# Run the dedicated headless WebGL Specular AA test (101 assertions)
node Materials/MaterialMaster/sub_extensions/MaterialSpecularAA3D/test-specular-aa.mjs
```

ToonRamp remaps direct and ambient diffuse after the base BRDF; it does not preserve the BRDF's
original diffuse response. Subsurface adds its tint afterward. Its shader order is 400; the
material-controller contributor order remains 610. The ToonRamp WebGL checks use Three.js r185
in the current harness and run without interacting with the open editor.

