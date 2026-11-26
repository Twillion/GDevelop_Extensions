# GraphicBlack3D — Telltale "Graphic Black" 5-Stage Shader Extension for GDevelop 5

Version **1.1.1** removes false floor contours at shallow camera angles. Screen-space lines compare nearby positions against the local surface plane, with brush sampling centered on depth texels. Flat floors stay clear while real geometry boundaries retain ink. Normal reconstruction is independent of the renderer's world scale. The compositor uses GDevelop's shared scene depth and preserves layer alpha.

**GraphicBlack3D** adds a comic-book look inspired by the **Graphic Black** style in *The Walking Dead: The Final Season* and *The Walking Dead: The Telltale Definitive Series*.

Rather than a generic monochrome edge-detect filter, GraphicBlack3D implements all **5 coordinated stages** documented in the technical research archive:

> Technical Deep Dive: [Telltale Graphic Black Research Compendium](../../reference/Telltale_GraphicBlack_Research/README.md)

---

## Architecture: The 5-Stage Graphic Black Pipeline

| Stage | Telltale Subsystem | What It Does in `GraphicBlack3D` |
| :--- | :--- | :--- |
| **1. Graphic Black Core** | `Scene` (`Graphic Black *` properties) | Distance-gated ink on dark pixels relative to nearby scene color. With scene depth, samples across depth jumps have less influence. |
| **2. Screen Space Lines (SSLines)** | `T3EffectType` `eEffect_SSLines` | View-space normal reconstruction from the `THREE.DepthTexture` + Sobel depth/normal edge detection modulated by directional key light (`ShadowSide` vs. lit side) and attenuated across `DepthFadeNear`–`DepthFadeFar`. |
| **3. NPR Banding & Crosshatching** | `EnvLight` NPR flags + `Generate NPR Lines` | Soft stepped cel-lighting luminance bands, directional penumbra ink crosshatching in mid-dark shadow transitions, plus optional per-object mesh hull & crease geometry via `StyleObjectsWithNPRInk`. |
| **4. FX Brush & Paper Tooth** | `T3EffectBrushUtil` (`eEffect_FXBrushFilter`) | Dual-frequency `Near` / `Far` dry-brush UV warp breaking digital ink edges into hand-drawn strokes, plus subtle paper grain. |
| **5. Split Filmic Tonemap & Graduated Filter** | `T3EffectPostUtil::GetFilmicResult` & `module_post_effect` | Depth-blended ($Z_{\text{near}} \leftrightarrow Z_{\text{far}}$) $C^1$-continuous rational Toe-Pivot-Shoulder filmic curves, vertical screen color wash (`Graduated Top/Bottom`), and comic corner vignette. |

---

## Installation & Quick Start

The grazing-angle regression check runs in an isolated headless browser:
`node Effects/GraphicBlack3D/test-grazing-lines-webgl.mjs`. It checks flat floors at four angles,
with brush distortion on/off, under both renderer coordinate scales, and preserves real box contours.

1. Download or copy [`GraphicBlack3D.json`](GraphicBlack3D.json).
2. In GDevelop 5, open **Project Manager -> Functions/Behaviors -> Import extension**, select `GraphicBlack3D.json`.
3. Create a controller object (for example a hidden Sprite/Empty controller or main camera target) on your **3D Layer**, open **Behaviors -> Add a behavior**, and choose **Graphic Black 3D (Telltale Style)**.
4. Set **Target 3D Layer** to match the layer whose rendering type is **3D** (leave blank for the base layer) and pick a **Style Preset** (default: `Season4FinalSeason`).
5. Ensure **only one** active object on a layer carries the `GraphicBlack3D` behavior (duplicate instances log a warning and stand down automatically so the `EffectComposer` pass runs strictly once).

### Optional Per-Object Mesh Ink & Cel-Lighting Hook
For hero characters or architectural props that also benefit from object-space backface hull outlines (`THREE.SkinnedMesh` supported), `THREE.EdgesGeometry` crease ink, and material-level stepped direct diffuse light, run the **Apply mesh NPR hull and crease ink to 3D objects** (`StyleObjectsWithNPRInk`) action at scene start with one of:
- `Character` — stepped cel material + backface silhouette hull
- `PropWithHull` — stepped cel material + backface hull
- `SceneryCreases` — stepped cel material + `EdgesGeometry` crease lines
- `Full` — stepped cel material + backface hull + crease lines
- `OutlinesOnly` — crease lines only (no material rewrite)

### Using Graphic Black with Outline 3D and Toon Ramp

Keep **Outline 3D** for light-tapered mesh silhouettes and **Toon Ramp** for material lighting bands. Graphic Black adds layer-wide contrast, depth fades, hatching, brush distortion, paper grain, and grading. Its screen-space lines can pick up contacts and creases across the scene, but they also overlap with mesh silhouettes. Its optional mesh NPR action adds a separate hull or crease pass and can modify materials, so leave it off for objects already styled with Outline 3D and Toon Ramp.

The built-in presets leave Split Filmic Tonemap off to preserve the scene's existing lighting and color. `Season4FinalSeason` and `DefinitiveRemaster` also leave global NPR banding and crosshatching off. With Outline 3D active, you can reduce or disable Graphic Black's screen-space lines if both effects trace the same edges.

---

## Built-In Style Presets

| Preset | GB Threshold / Alpha | GB Near / Far | SSLine Thickness / Light Influence | NPR Bands / Hatching | Style |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **`Season4FinalSeason`** | `0.14` / `0.74` | `450` / `1800` | `1.8 px` / `0.70` | Off / Off | Local ink and a muted sage and earth wash. |
| **`DefinitiveRemaster`** | `0.12` / `0.63` | `600` / `2200` | `1.5 px` / `0.55` | Off / Off | Softer ink contours and lighter grading. |
| **`HeavyComicNoir`** | `0.19` / `0.90` | `800` / `2600` | `2.5 px` / `0.85` | 3 bands / `0.26` hatch | Deep ink in local shadows, thick contours, and a stronger vignette. |
| **`MeatLockerHorror`** | `0.16` / `0.78` | `280` / `1150` | `2.0 px` / `0.80` | 4 bands / `0.20` hatch | Close depth falloff with cold blue-green ink and wash. |
| **`SubtleInkWash`** | `0.10` / `0.38` | `650` / `2400` | `1.35 px` / `0.45` | Off / `0.08` hatch | Light ink and a warm parchment tint. |
| **`DebugInkLinesOnly`** | Off | Off | `2.0 px` / `0.75` | Off / Off | Extracted ink contours on paper white. |

---

## Debug View Modes

Set **Debug View** (`DebugViewMode`) in the behavior inspector or via `SetDebugViewMode` action:
- **`FinalComposite`** — Complete 5-stage Telltale Graphic Black composite.
- **`InkLinesOnly`** — Displays screen lines, crosshatching and filled shadow ink over parchment.
- **`GraphicBlackMask`** — Red shows the Graphic Black shadow mask, green shows distance falloff, and blue shows the screen-line weight.
- **`NormalsAndLightWeight`** — Renders view-space normal orientation and directional `ShadowSide` weighting.

---

## World-Unit Tuning Guide (GDevelop vs. Telltale Tool)

Telltale Tool authoring scenes typically measure in **meters** (`Graphic Black Near = 4.0`, `Far = 25.0`, `Depth Fade Far = 20.0`).
In **GDevelop 5**, default 3D layers place a 45° FOV camera roughly **~724 world units** away from $z = 0$ (characters and rooms often span 50–2,000 units). Therefore `GraphicBlack3D` scales default distances directly into GDevelop world units:
- **Near / Foreground Focus**: `Graphic Black Near = 450`, `FX Brush Far Plane = 1400`
- **Mid-to-Background Ink Fade**: `SSLine Depth Fade Near = 0`, `SSLine Depth Fade Far = 1650`, `Graphic Black Far = 1800`
- If your 3D world uses a tight meter-like scale (camera near `0.1`, rooms `10–30` units across), scale **Graphic Black Near/Far**, **SSLine Depth Fade Near/Far**, and **FX Brush Far Plane** down proportionally (e.g., `4`, `18`, `14`), and increase `SSLineDepthMagnitude` if thin silhouettes need stronger depth discrimination.

---

## Development & Verification

```bash
node "Effects/GraphicBlack3D/check-shaders.mjs"     # Static GLSL uniform & syntax check
node "Effects/GraphicBlack3D/build-extension.mjs"   # Recompile GraphicBlack3D.json from source
node "Effects/GraphicBlack3D/test-runtime.mjs"      # CPU math mirrors + Three.js EffectComposer mock tests
node "Effects/GraphicBlack3D/test-extension.mjs"    # Compiled JSON schema & all 57 function round-trip tests
```

Full API reference (all 56 properties, 31 actions, 4 conditions, and 19 expressions): see [API_REFERENCE.md](API_REFERENCE.md).
