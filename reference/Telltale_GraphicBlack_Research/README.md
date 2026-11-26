# Telltale Games "Graphic Black" Shader Pipeline — Technical Reverse-Engineering & Recreation Reference

> **Scope:** Technical analysis of Telltale Games' **Graphic Black** rendering architecture as shipped in *The Walking Dead: The Final Season* (Season 4) and *The Walking Dead: The Telltale Definitive Series* (`WDC`), built on the proprietary **Telltale Tool** engine, together with complete mathematical formulations and GLSL/Three.js design specs for its recreation as the [`GraphicBlack3D`](../../Effects/GraphicBlack3D/README.md) GDevelop 5 extension.

---

## Table of Contents

1. [Primary Reverse-Engineering Sources](#1-primary-reverse-engineering-sources)
2. [Executive Architectural Summary](#2-executive-architectural-summary)
3. [Stage 1 — Graphic Black Core (Distance-Gated Shadow Crushing)](#3-stage-1--graphic-black-core-distance-gated-shadow-crushing)
4. [Stage 2 — Light-Modulated Screen-Space Ink Lines (`SSLines`)](#4-stage-2--light-modulated-screen-space-ink-lines-sslines)
5. [Stage 3 — Mesh NPR Lines, Crease/Hull Outlines & Hatching](#5-stage-3--mesh-npr-lines-creasehull-outlines--hatching)
6. [Stage 4 — Painterly Dry-Brush Post-Filter (`FX Brush`)](#6-stage-4--painterly-dry-brush-post-filter-fx-brush)
7. [Stage 5 — NPR Cel-Banding, Depth-Split Filmic Tonemap & Graduated Filter](#7-stage-5--npr-cel-banding-depth-split-filmic-tonemap--graduated-filter)
8. [Disabling & Tuning Graphic Black in Telltale Tool (Empirical Verification)](#8-disabling--tuning-graphic-black-in-telltale-tool-empirical-verification)
9. [GDevelop 5 / Three.js r160 Mapping (`GraphicBlack3D`)](#9-gdevelop-5--threejs-r160-mapping-graphicblack3d)

---

## 1. Primary Reverse-Engineering Sources

Every engine symbol, uniform buffer layout, shader pass enum, and Lua property name documented below is verified against decompiled `WDC` engine structures and community relighting/modding toolchains:

| Source Repository | Inspected Files | Contribution |
|---|---|---|
| [`LucasSaragosa/TelltaleToolLib`](https://github.com/LucasSaragosa/TelltaleToolLib) | `ToolLibrary/Types/Scene.h`<br>`ToolLibrary/T3/T3Effect.h`<br>`ToolLibrary/T3/T3EffectCache.h`<br>`ToolLibrary/T3/T3EffectParameters.h` | C++ `Scene` serialized fields (`WDC`), `T3EffectType` (`WDC_eEffect_*`), `T3RenderTargetConstantID`, `T3MaterialChannelType`, `T3MaterialPropertyType`, `T3MaterialShaderInput`, `T3EffectField`, `T3EffectBrushUtil::SetParameters`, and `T3EffectPostUtil::GetFilmicResult`. |
| [`Telltale-Modding-Group/TTDS-Relighting`](https://github.com/Telltale-Modding-Group/TTDS-Relighting) | `Relight_Scripts_Library/RELIGHT_GlobalAdjustments.lua`<br>`RelightLevels/RELIGHT_102_adv_dairyMeatLocker.lua`<br>`TLSE_Scripts_Development/TLSE_Development_Editor_GUI_TabSceneProperties_Tab4.lua`<br>`...Tab8.lua`, `...Tab14.lua`, `...Tab15.lua`, `...Tab19.lua` | Complete `.scene` property taxonomy (`[NPR LINES]`, `[FX TONEMAP]`, `[SCREEN SPACE LINES]`, `[GRAPHIC BLACK]`, `[FX BRUSH]`), `EnvLight - NPR Banding`, `GetPreferences()` global toggles, and live production defaults. |
| [`Telltale-Modding-Group/TTDS-GraphicBlackDisabler`](https://github.com/Telltale-Modding-Group/TTDS-GraphicBlackDisabler) | `README.md`<br>`graphic-black-disabler/WDC_pc_ProjectSeason4_data/ProjectSettings.lua`<br>Material overrides (`material_character_base.prop`, `material_partial_npr.prop`, `material_environment_*.prop`, `material_ui_base.prop`) | Confirms Graphic Black spans project preferences, per-material `.prop` templates, scene shadow/contrast crushing, color grading, and per-scene `module_post_effect` graduated filters. |
| [`Telltale-Modding-Group/TTDS-NoOutlines`](https://github.com/Telltale-Modding-Group/TTDS-NoOutlines) | `README.md`<br>`WDC_pc_WalkingDead401_data/BoardingSchoolBasement.lua` | Confirms Season 4's comic line stack separates mesh NPR lines (`"Generate NPR Lines"`), painted ink/detail textures, screen-space depth lines (`"Screen Space Lines - Enabled"`), and `module_post_effect` green-brown graduated color filters. |

---

## 2. Executive Architectural Summary

A common misconception is that Telltale's **"Graphic Black"** mode is a simple Sobel outline filter or posterization LUT. Decompiled `T3EffectType` passes and `Scene` properties prove that it is instead a **coordinated 5-stage hybrid forward + deferred/post-process comic-book pipeline** inspired by *The Walking Dead* comic art (thick hand-inked contours, crushed blacks in unlit shadow pockets, directional pen hatching, dry-brush edge breakups, and stark comic contrast):

```mermaid
flowchart LR
    A["Forward / Deferred Scene Lighting<br/>+ NPR Cel-Banding & Hatching"] --> B["GBuffer / Linear Depth<br/>+ Smooth & Surface Normals"]
    A --> C["Mesh Outline & Compute NPR Lines<br/>WDC_eEffect_CS_LineGeneration<br/>WDC_eEffect_SceneToonOutline2"]
    B --> D["FX Brush UV Offset Pass<br/>WDC_eEffect_FX_BrushOutline<br/>WDC_eEffect_FX_BrushOffsetApply"]
    B --> E["Screen-Space Ink Lines<br/>WDC_eEffect_FX_SSLines<br/>SSLinesResolve_1x..4x"]
    D --> E
    C --> F["Graphic Black Shadow Crush<br/>Threshold / Softness / Alpha / Near-Far"]
    E --> F
    F --> G["Split Near/Far Filmic Tonemap<br/>+ module_post_effect Graduated Filter"]
    G --> H["FXAA / TAA Final Resolve<br/>WDC_eEffect_FX_FinalResolve"]
```

### Telltale Engine Render Targets & Pass IDs (`T3Effect.h` / `T3EffectCache.h`)

- **Render Feature Flags (`RenderFeatureType`)**:
  - `eRenderFeature_Brush = 0x3` (Lua `"brush"`)
  - `eRenderFeature_FinalResolve = 0x5` (Lua `"finalresolve"`)
  - `eRenderFeature_NPRLines = 0x7` (Lua `"nprlines"`)
- **Dedicated Render Targets (`T3RenderTargetConstantID`)**:
  - `eRenderTargetID_LinearDepth = 0x15`, `eRenderTargetID_LinearDepthQuarter = 0x24`
  - `eRenderTargetID_OutlineSrc = 0x25`, `eRenderTargetID_OutlineSrcQuarter = 0x26`, `eRenderTargetID_Outline = 0x27`, `eRenderTargetID_OutlineBlur1x..3x = 0x28..0x2A`
  - `eRenderTargetID_BrushOffset = 0x2B`
  - `eRenderTargetID_SSLines = 0x43`
- **Dedicated Shader Passes (`T3EffectType`)**:
  - `WDC_eEffect_SceneNPRLinesCS_Rasterize = 0x0B`
  - `WDC_eEffect_SceneToonOutline = 0x14`, `WDC_eEffect_SceneToonOutline2 = 0x15`, `WDC_eEffect_SceneToonOutline2_GBuffer = 0x16`
  - `WDC_eEffect_FX_CreateOutlineSrc = 0x32`, `WDC_eEffect_FX_CreateOutline = 0x33`
  - `WDC_eEffect_FX_BrushOutline = 0x34`, `WDC_eEffect_FX_BrushOutline_Simple = 0x35`, `WDC_eEffect_FX_BrushOffsetApply = 0x36`, `WDC_eEffect_FX_BrushOutlineBlurPrepare = 0x37`, `WDC_eEffect_FX_BrushOutlineBlur = 0x38`
  - `WDC_eEffect_FX_SSLines = 0x91`, `WDC_eEffect_FX_SSLinesResolve_1x..4x_Pass0/Pass1 = 0x92..0x99`
  - `WDC_eEffect_CS_LineGeneration = 0x0B4`

---

## 3. Stage 1 — Graphic Black Core (Distance-Gated Shadow Crushing)

### Engine Properties & Shader Inputs

In `ToolLibrary/Types/Scene.h` and `TLSE_Development_Editor_GUI_TabSceneProperties_Tab15.lua`, the core Graphic Black effect is controlled by five scene scalar parameters plus two global preferences flags:

| Lua Scene Property / Pref Key | C++ `Scene` Member | Material Input (`T3MaterialShaderInput`) | Role |
|---|---|---|---|
| `"Enable Graphic Black"` (Prefs) | Global preference | — | Master UI/menu toggle (`bool`) |
| `"Render - Graphic Black Enabled"` (Prefs) | Global preference | — | Renderer feature gate (`bool`) |
| `"Graphic Black Threshold"` | `mGraphicBlackThreshold` | `eMaterialShaderInput_GraphicBlackThreshold = 0x2D` | Luminance/lighting cutoff below which shadows crush to ink black |
| `"Graphic Black Softness"` | `mGraphicBlackSoftness` | `eMaterialShaderInput_GraphicBlackSoftness = 0x2F` | Width of the transition ramp around the threshold |
| `"Graphic Black Alpha"` | `mGraphicBlackAlpha` | `eMaterialShaderInput_GraphicBlackAlpha = 0x2E` | Opacity/strength of the black ink crush (`0` = off, `1` = solid black) |
| `"Graphic Black Near"` | `mGraphicBlackNear` | `eMaterialShaderInput_GraphicBlackNear = 0x30` | Near distance where Graphic Black ink begins / reaches full weight |
| `"Graphic Black Far"` | `mGraphicBlackFar` | `eMaterialShaderInput_GraphicBlackFar = 0x31` | Far distance where Graphic Black fades out (preventing distant silhouettes from turning into muddy blobs) |

Notably, exposing `mGraphicBlack*` as `T3MaterialShaderInput` (`0x2D..0x31`) as well as `T3EffectParameter_BufferHBAO` uniforms means Graphic Black can evaluate **both** at material shading time (using direct lighting/shadow attenuation before bloom/tonemap) and in post-processing using scene luminance and linear depth.

### Mathematical Formulation

Let $Y = \text{dot}(C_{\text{rgb}}, (0.2126, 0.7152, 0.0722))$ be pixel luminance, $z_{\text{lin}}$ be linear view-space distance, $T = \text{Threshold}$, $S = \max(\text{Softness}, 10^{-4})$, $\alpha = \text{Alpha}$, $z_{\text{near}} = \text{Near}$, and $z_{\text{far}} = \text{Far}$.

1. **Threshold-Softness Shadow Mask**:
   $$M_{\text{shadow}}(Y) = 1.0 - \text{smoothstep}\!\left(\max(0.0, T - \tfrac{1}{2}S),\; T + \tfrac{1}{2}S,\; Y\right)$$
   - When $T = 0, S = 0, \alpha = 0$ (as set by `TTDS-Relighting`'s `ForceGraphicBlackOffStart`), $M_{\text{shadow}} = 0$ and the pass is a mathematical no-op.
   - When $S \to 0$, $M_{\text{shadow}}$ approaches a hard comic-book ink step at $Y < T$.

2. **Distance Gate ($[z_{\text{near}}, z_{\text{far}}]$)**:
   $$W_{\text{dist}}(z_{\text{lin}}) = 1.0 - \text{smoothstep}(z_{\text{near}}, z_{\text{far}}, z_{\text{lin}})$$
   (Where $z_{\text{far}} > z_{\text{near}}$ attenuation keeps background vistas readable while foreground characters and interiors receive bold crushed blacks.)

3. **Composite Weight**:
   $$F_{\text{gb}} = \text{clamp}(\alpha \cdot M_{\text{shadow}}(Y) \cdot W_{\text{dist}}(z_{\text{lin}}),\; 0.0,\; 1.0)$$
   $$C_{\text{out}} = \text{mix}(C_{\text{lit}},\; C_{\text{ink}},\; F_{\text{gb}})$$
   where $C_{\text{ink}}$ is typically pure black `(0, 0, 0)` or deeply desaturated charcoal.

---

## 4. Stage 2 — Light-Modulated Screen-Space Ink Lines (`SSLines`)

### Engine Properties & Buffer Packing

From `Scene.h`, `Tab14.lua` (`[SCREEN SPACE LINES]`), `T3EffectCache.h` (`eEffectField_SSLine*`), and `T3EffectParameters.h`:

| Lua Scene Property | C++ `Scene` Field | Uniform Enum (`T3EffectField`) | Production Sample Value (`RELIGHT_102`) |
|---|---|---|---|
| `"Screen Space Lines - Enabled"` | `mbSSLinesEnabled` | — | `true` (`false` in Relight mod) |
| `"Screen Space Lines - Color"` | `mSSLineColor` | `eEffectField_SSLineColor = 0x1B9` | `Color(0, 0, 0, 1)` |
| `"Screen Space Lines - Thickness"` | `mSSLineThickness` | `eEffectField_SSLineThickness = 0x1BA` | `2.0` (scaled in C++: `thickness * height / 1080.0`) |
| `"Screen Space Lines - Depth Fade Near"` | `mSSLineDepthFadeNear` | `eEffectField_SSLineDepthFadeNear = 0x1BB` | `0.0` |
| `"Screen Space Lines - Depth Fade Far"` | `mSSLineDepthFadeFar` | `eEffectField_SSLineDepthFadeFar = 0x1BC` | `15.0` (meters in Telltale Tool) |
| `"Screen Space Lines - Depth Magnitude"` | `mSSLineDepthMagnitude` | `eEffectField_SSLineDepthMagnitude = 0x1BD` | `5000.0` |
| `"Screen Space Lines - Depth Exponent"` | `mSSLineDepthExponent` | `eEffectField_SSLineDepthExponent = 0x1BE` | `1.0` |
| `"Screen Space Lines - Light Direction"` | `mSSLineLightDirection` | `eEffectField_SSLineLightDirection = 0x1BF` | `Vector(0, -1, -1)` |
| `"Screen Space Lines - Light Magnitude"` | `mSSLineLightMagnitude` | `eEffectField_SSLineLightMagnitude = 0x1C0` | `1.0` |
| `"Screen Space Lines - Light Exponent"` | `mSSLineLightExponent` | `eEffectField_SSLineLightExponent = 0x1C1` | `1.0` |
| `"Screen Space Lines - Debug"` | `mSSLineDebug` | `eEffectField_SSLineDebug = 0x1C2` | `0` |

### Why Telltale's `SSLines` Looks Like Comic Inking Rather Than a Generic Edge Filter

Look closely at the parameters in `T3EffectParameters.h` and `Tab14.lua`: in addition to depth discontinuity (`DepthMagnitude`, `DepthExponent`, `DepthFadeNear/Far`) and resolution-normalized thickness (`thickness * viewportHeight / 1080`), Telltale includes **`SSLineLightDirection`**, **`SSLineLightMagnitude`**, and **`SSLineLightExponent`**, and executes up to four resolve scales (`WDC_eEffect_FX_SSLinesResolve_1x..4x_Pass0/Pass1 = 0x92..0x99`):

1. **Resolution-Normalized Neighborhood Sampling**:
   $$s_{\text{px}} = T_{\text{line}} \cdot \frac{H_{\text{viewport}}}{1080.0}, \qquad \mathbf{\delta} = \frac{s_{\text{px}}}{\mathbf{R}_{\text{screen}}}$$
   Sampling a 4- or 8-tap stencil around `uv + brushOffset` prevents thin 1px shimmer on high-DPI displays while keeping lines proportional to 1080p reference framing.

2. **Relative Depth & Normal Discontinuity**:
   $$\Delta z = \frac{\max_{k \in \mathcal{N}} |z_k - z_c|}{\max(z_c, 0.001)}, \qquad \Delta n = 1.0 - \min_{k \in \mathcal{N}} \text{dot}(\hat{\mathbf{n}}_c, \hat{\mathbf{n}}_k)$$
   $$E_{\text{raw}} = \text{clamp}\!\left(\Delta z \cdot \frac{M_{\text{depth}}}{1000.0} + \Delta n \cdot S_{\text{normal}},\; 0.0,\; 1.0\right)$$
   $$E_{\text{depth}} = E_{\text{raw}}^{\gamma_{\text{depth}}}$$
   Because `DepthMagnitude` defaults to `5000.0` in Telltale's metric units, scaling relative depth gradient ($\Delta z / z_c$) makes foreground/midground silhouettes trigger crisply while avoiding false positives on flat angled floors.

3. **Directional Light Modulation (Heavy Side / Light Side Comic Line Weight)**:
   In comic-book inking, an object's **shadowed contour** carries thick heavy ink, while its **lit edge** breaks up or thins out. Using reconstructed world/view surface normal $\hat{\mathbf{n}}$ and normalized light vector $\hat{\mathbf{L}}$:
   $$\mu_{\text{shadow}} = \text{clamp}\!\left(\frac{1.0 - \text{dot}(\hat{\mathbf{n}}, -\hat{\mathbf{L}})}{2.0},\; 0.0,\; 1.0\right)$$
   $$W_{\text{light}} = \text{clamp}\!\left((\mu_{\text{shadow}} \cdot M_{\text{light}})^{\gamma_{\text{light}}},\; 0.0,\; 1.0\right)$$
   Blended via `uSSLineLightInfluence` $\in [0, 1]$:
   $$W_{\text{mod}} = \text{mix}(1.0,\; W_{\text{light}},\; u_{\text{lightInfluence}})$$

4. **Depth Fade & Ink Composite**:
   $$F_{\text{fade}} = 1.0 - \text{smoothstep}(z_{\text{fadeNear}},\; z_{\text{fadeFar}},\; z_{\text{lin}})$$
   $$\alpha_{\text{line}} = \text{clamp}(E_{\text{depth}} \cdot W_{\text{mod}} \cdot F_{\text{fade}} \cdot C_{\text{line}.a},\; 0.0,\; 1.0)$$

---

## 5. Stage 3 — Mesh NPR Lines, Crease/Hull Outlines & Hatching

Telltale's `TTDS-NoOutlines` mod (`BoardingSchoolBasement.lua`) and `T3EffectCache.h` prove that Telltale Tool layers **geometry-space ink** underneath **screen-space ink**:

### A. Compute-Shader & Hull Mesh Lines (`NPRLines`)
- **Scene Properties (`Tab4.lua`)**:
  - `"Generate NPR Lines"` (`mbGenerateNPRLines`)
  - `"NPR Lines Alpha Bias"` (`mNPRLineAlphaBias`)
  - `"NPR Lines Alpha Falloff"` (`mNPRLineAlphaFalloff`)
  - `"NPR Lines Bias"` (`mNPRLineBias`)
  - `"NPR Lines Falloff"` (`mNPRLineFalloff`)
- **Compute / Raster Passes (`T3MaterialPassType`)**:
  - `eMaterialPass_LinesCS_Generate = 0x9`, `eMaterialPass_LinesCS_Rasterize = 0xA`, `eMaterialPass_Outline = 0x7`
  - `WDC_eEffect_CS_LineGeneration = 0x0B4`, `WDC_eEffect_SceneNPRLinesCS_Rasterize = 0x0B`
  - `WDC_eEffect_SceneToonOutline = 0x14`, `WDC_eEffect_SceneToonOutline2 = 0x15`
- **Material Properties (`T3MaterialPropertyType`)**:
  - `eMaterialProperty_OutlineColor = 0x3`, `eMaterialProperty_OutlineInvertColor = 0x4`, `eMaterialProperty_OutlineZRange = 0x5`
  - `eMaterialProperty_LineGenerateCreases = 0x7`, `eMaterialProperty_LineGenerateBoundaries = 0x8`, `eMaterialProperty_LineCreaseAngle = 0x9`, `eMaterialProperty_LineSmoothJaggedCreaseAngle = 0xA`
  - `eMaterialProperty_LineMinWidth = 0xD`, `eMaterialProperty_LineMaxWidth = 0xE`, `eMaterialProperty_LineWidthFromLighting = 0xF`
  - `eMaterialProperty_LitLineBias = 0x13`, `eMaterialProperty_LitLineScale = 0x14`
  - `eMaterialProperty_ConformNormal = 0x15`, `eMaterialProperty_UseArtistNormal = 0x1A`
- **Material Channels (`T3MaterialChannelType`)**:
  - `eMaterialChannel_OutlineSize = 0xA`
  - `eMaterialChannel_NPR_Hatching = 0x18`
  - `eMaterialChannel_LineColor = 0x19`
  - `eMaterialChannel_LineVisibility = 0x1A`
  - `eMaterialChannel_LineGenerationStyle = 0x1B`
  - `eMaterialChannel_LineWidth = 0x1C`
  - `eMaterialChannel_LineAlpha = 0x25`
  - `eMaterialChannel_SmoothSurfaceNormal = 0x2A` (pre-smoothed artist normals stored alongside split hard normals so extruded backface hulls do not crack apart at hard edges!)

### B. Penumbra Crosshatching (`eMaterialChannel_NPR_Hatching`)
In the shadow transition band $[T - S, T + S_{\text{hatch}}]$, Graphic Black introduces directional pen-and-ink hatching lines that thicken as luminance approaches $T$:
- Compute view-angle / screen-space hatch coordinates $(u_{\text{h}}, v_{\text{h}})$ rotated along key stroke directions ($+38^\circ$ primary hatch, $-52^\circ$ secondary crosshatch).
- Evaluate anti-aliased sinusoidal/triangle strokes whose threshold tightens as luminance drops from $T + 2S$ down to $T$, fading smoothly into solid Graphic Black inside the shadow core and fading out cleanly with distance.

---

## 6. Stage 4 — Painterly Dry-Brush Post-Filter (`FX Brush`)

### Engine Parameter Scaling (`T3EffectBrushUtil::SetParameters`)

From `Scene.h`, `Tab19.lua` (`[FX BRUSH]`), and `T3EffectParameters.h`, Telltale computes UV distortion and outline brush breakup via a two-tier Near/Far parameter block:

| Lua Scene Property | C++ Uniform Transform (`T3EffectBrushUtil::SetParameters`) |
|---|---|
| `"FX Brush Outline Enable"` / `"FX Brush Outline Filter Enable"` | Enables brush outline detection & blur filter |
| `"FX Brush Outline Size"` | `mBrushOutlineSize = 2.0f * params.mBrushOutlineSize` |
| `"FX Brush Outline Threshold"` | `mBrushOutlineThreshold = 0.1f * params.mBrushOutlineThreshold` |
| `"FX Brush Outline Color Threshold"` | `mBrushOutlineColorThreshold = params.mBrushOutlineColorThreshold` |
| `"FX Brush Outline Falloff"` | `mBrushOutlineFalloff = params.mBrushOutlineFalloff` |
| `"FX Brush Near Scale"` / `"FX Brush Near Detail"` | `mBrushNearScale`, `mBrushNearDetail = 10.0f * params.mBrushNearDetail` |
| `"FX Brush Far Scale"` / `"FX Brush Far Detail"` | `mBrushFarScale`, `mBrushFarDetail = 10.0f * params.mBrushFarDetail` |
| `"FX Brush Far Scale Boost"` | `mBrushFarScaleBoost = 5.0f * params.mBrushFarScaleBoost` |
| `"FX Brush Far Plane"` | `mBrushFar = params.mBrushFar / cameraFar` |
| `"FX Brush Far Plane Falloff"` / `"Max Scale"` | `mBrushFarRamp`, `mBrushInvFar`, `mBrushFarMaxScale` |
| Filter clamps | `mBrushFilterMax = (320/W, 320/H)`, `mBrushFilterSize = (1/(h*far*800), 1/(v*far*800))` |

### Effect on the Graphic Black Look
- Samples a 2-channel procedural brush displacement field (`eRenderTargetID_BrushOffset`) blending near-plane fine ink bristle noise with far-plane broad wash strokes over `[0, BrushFarPlane]`.
- Perturbs the UVs used by `SSLines` and color boundary sampling by a sub-pixel to 2-pixel dry-brush offset $\Delta \mathbf{uv}_{\text{brush}}$, giving contour strokes organic hand-drawn pressure variation instead of sterile razor-straight CG edges.

---

## 7. Stage 5 — NPR Cel-Banding, Depth-Split Filmic Tonemap & Graduated Filter

### A. NPR Cel-Banding (`EnvLight - NPR Banding` & `CellColors0..3`)
From `RELIGHT_102_adv_dairyMeatLocker.lua` (`"EnvLight - NPR Banding" = 1`), `T3MaterialShaderInput::eMaterialShaderInput_LightIntensityQuantized = 0x1A`, and `T3EffectField_CellColors0..3 = 0x1C4..0x1C7`:
- Quantizes diffuse luminance into discrete steps (`uNPRBands`, default `3.0`–`4.0`) with controllable ramp feathering (`uNPRBandSoftness`) and influence blend (`uNPRBandInfluence`), preserving original surface hue by scaling RGB by $Y_{\text{quantized}} / \max(Y, 10^{-4})$.

### B. Depth-Split Near/Far Piecewise Filmic Curve (`T3EffectPostUtil::GetFilmicResult`)
Unlike engines that run a single global ACES curve, `Scene.h` and `Tab8.lua` expose **independent Near and Far filmic parameter sets** (`mFXTonemapFilmicParams` + `mFXTonemapFilmicFarParams`, plus per-channel `RGB` variants):
- `BlackPoint` ($B$), `WhitePoint` ($W$), `Pivot` ($P$), `ToeIntensity` ($t$), `ShoulderIntensity` ($s$), and `mbInvertCurve` (`FX Tonemap Filmic Sign`).

From `T3EffectParameters.h`, Telltale precomputes a $C^1$-continuous piecewise rational curve mapping $x \in [B, W] \to [0, 1]$ through pivot $x = P$:

1. Let $s_c = \min(0.99, \max(0.0, s))$ and $t_1 = \min(0.99, \max(1.0 - t, 0.0))$.
2. Pivot output level (for `mbInvertCurve == false`):
   $$\tau = \frac{(1 - t_1)(P - B^+)}{(W - P)(1 - s_c) + (1 - t_1)(P - B^+)}, \qquad B^+ = \max(B, 0.0)$$
3. **Toe Segment** ($x \le P$):
   $$f_{\text{toe}}(x) = \frac{(1 - t_1)\tau (x - B^+)}{-t_1 x + P - B^+(1 - t_1)}$$
4. **Shoulder Segment** ($x > P$):
   Setting denominator $D_{\text{sh}}(x) = s_c x + (1 - s_c)W - P$ (enforcing $C^0$ continuity $f(P) = \tau$, $C^1$ slope continuity $f'_{\text{toe}}(P) = f'_{\text{sh}}(P)$, and highlight white point $f(W) = 1.0$):
   $$f_{\text{sh}}(x) = \frac{(\tau s_c + 1 - \tau)x + \tau W(1 - s_c) - P}{s_c x + (1 - s_c)W - P}$$
   *(Note: In `TelltaleToolLib`'s manual decompilation of `GetFilmicResult`, the `mbInvertCurve == false` denominator constant term reads `s * W - P`, whereas solving the shoulder boundary condition $f_{\text{sh}}(W) = 1$ alongside the `mbInvertCurve == true` branch confirms `(1.0f - s) * W - P` is the exact $C^1$-continuous rational denominator across the full $[0, 1]$ output range.)*

5. **Near / Far Depth Blend**:
   $$\mathbf{C}_{\text{tonemapped}} = \text{mix}\!\left(f_{\text{near}}(\mathbf{C}),\; f_{\text{far}}(\mathbf{C}),\; \text{smoothstep}(z_{\text{near}}, z_{\text{far}}, z_{\text{lin}})\right)$$
   This lets close-up character dialogue keep punchy comic contrast while distant backgrounds use a softer shoulder/black floor so far geometry does not collapse into solid black.

### C. `module_post_effect` Graduated Color Filter & Vignette
As documented in both `TTDS-NoOutlines` (`BoardingSchoolBasement.lua`) and `TTDS-GraphicBlackDisabler`, Telltale places a per-scene `module_post_effect` agent applying a stylized graduated screen-space wash (commonly moody green-brown in basements/exteriors or cold cyan-slate in the Dairy Meat Locker) plus `FX Vignette Tint` (`FX Vignette Falloff`, `Center`, `Corners`).

---

## 8. Disabling & Tuning Graphic Black in Telltale Tool (Empirical Verification)

From `RELIGHT_GlobalAdjustments.lua` and `BoardingSchoolBasement.lua`, the exact sequence needed to cleanly suppress Graphic Black in the Definitive Edition confirms every layer documented above:

```lua
-- 1. Global renderer & UI switches
local prefs = GetPreferences()
PropertySet(prefs, "Enable Graphic Black", false)
PropertySet(prefs, "Render - Graphic Black Enabled", false)

-- 2. Stage 1 Core Shadow Crush -> bypassed when Alpha/Threshold/Softness = 0
AgentSetProperty(sceneAgent, "Graphic Black Threshold", 0.0)
AgentSetProperty(sceneAgent, "Graphic Black Softness", 0.0)
AgentSetProperty(sceneAgent, "Graphic Black Alpha", 0.0)
AgentSetProperty(sceneAgent, "Graphic Black Near", 10000)
AgentSetProperty(sceneAgent, "Graphic Black Far", 10000)

-- 3. Stage 2 & 3 Ink Lines (Mesh NPR + Screen Space Lines)
AgentSetProperty(sceneAgent, "Generate NPR Lines", false)
AgentSetProperty(sceneAgent, "Screen Space Lines - Enabled", false)
RenderSetFeatureEnabled("nprlines", false)
RenderSetFeatureEnabled("brush", false)

-- 4. Stage 5 Graduated Color Filter
TLSE_AgentNameDestroy("module_post_effect", RELIGHT_SceneObject)
```

---

## 9. GDevelop 5 / Three.js r160 Mapping (`GraphicBlack3D`)

Recreating Telltale's pipeline in GDevelop 5 (`Three.js r160`) requires adapting two engine-level constraints cleanly handled inside [`Effects/GraphicBlack3D/`](../../Effects/GraphicBlack3D/README.md):

1. **Real Depth Attachment on GDevelop's `EffectComposer`**:
   GDevelop creates layer composers without a `THREE.DepthTexture` on `renderTarget1`/`renderTarget2`. `GraphicBlack3D` disposes and rebuilds both ping-pong render targets with a 24-bit `THREE.DepthTexture` (`UnsignedIntType`) whenever initialized or resized so `SSLines`, `Graphic Black Near/Far`, `FX Brush Far`, and `Split Filmic Tonemap` read exact scene depth.
2. **Best-of-4-Neighbors Normal Reconstruction**:
   Because GDevelop does not expose a separate G-buffer normal pass by default, `GraphicBlack3D` reconstructs view-space normals from minimum depth-delta neighbors (`abs(zR - zC) < abs(zL - zC)`) so `SSLines` directional light modulation (`uSSLineLightDirection`, `uSSLineLightMagnitude`, `uSSLineLightExponent`) and normal crease detection work out of the box on any imported 3D model, primitive, or terrain without requiring custom materials.
3. **World-Unit Scaling**:
   Telltale Tool measures scene distances in meters (`Graphic Black Near/Far`, `SSLine Depth Fade Near/Far ~ 15m`, `FX Brush Far Plane ~ 20m`). In a default GDevelop 5 3D layer (where the camera typically sits `~724` world units from `z = 0` at `45°` FOV), distances live in the hundreds to thousands. `GraphicBlack3D` uses GDevelop world units (`near ~ 300–600`, `far ~ 1200–2200`) by default with full user configurability and presets.
4. **Optional Per-Object Geometry Crease & Backface Hull Action (`StyleObjectsWithNPRInk`)**:
   Complements the screen-space pass with optional `THREE.EdgesGeometry` crease lines and `onBeforeCompile` backface silhouette hull extrusion on picked 3D objects (including `SkinnedMesh` characters), mirroring Telltale's `Generate NPR Lines` + `SceneToonOutline2` layer.
