# GraphicBlack3D — API Reference

Complete reference for the **GraphicBlack3D** GDevelop 5 behavior (`GraphicBlack3D.json`), generated from [`GraphicBlack3D.runtime.js`](GraphicBlack3D.runtime.js) and [`build-extension.mjs`](build-extension.mjs).

- **Extension Name**: `GraphicBlack3D`
- **Behavior Name**: `GraphicBlack3D` (`Graphic Black 3D (Telltale Style)`)
- **Category**: `3D`
- **Properties**: `56`
- **Events Functions**: `57` (`3` private lifecycle, `31` Actions, `4` Conditions, `17` Number Expressions, `2` String Expressions)

---

## 1. Behavior Properties (56)

### Master & Presets
| Property | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `Preset` | Choice | `Season4FinalSeason` | `Custom`, `Season4FinalSeason`, `DefinitiveRemaster`, `HeavyComicNoir`, `MeatLockerHorror`, `SubtleInkWash`, `DebugInkLinesOnly` |
| `MasterIntensity` | Number | `1.0` | Crossfade between untouched scene (`0`) and full 5-stage composite (`1`). |
| `TargetLayer` | Layer | `""` | 3D layer name whose `EffectComposer` hosts the pass (empty = base layer). |
| `DebugViewMode` | Choice | `FinalComposite` | `FinalComposite`, `InkLinesOnly`, `GraphicBlackMask`, `NormalsAndLightWeight` |
| `Diagnostics` | Boolean | `false` | Log EffectComposer attachment, depth buffer status, and camera planes once. |

### Stage 1: Graphic Black (Shadow Crush)
| Property | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `EnableGraphicBlack` | Boolean | `true` | Toggle Stage 1 distance-gated shadow crushing. |
| `GraphicBlackThreshold` | Number | `0.14` | Source luminance cutoff for local shadow ink. Nearby contrast controls how much ink is applied. |
| `GraphicBlackSoftness` | Number | `0.06` | Feathering width around `GraphicBlackThreshold`. |
| `GraphicBlackAlpha` | Number | `0.74` | Maximum shadow crush ink opacity (`0`–`1`). |
| `GraphicBlackNear` | Number | `450` | World distance where shadow-crush distance attenuation begins. |
| `GraphicBlackFar` | Number | `1800` | World distance where shadow crushing fades completely out. |
| `GraphicBlackInkColor` | Color | `4;4;6` | Ink color for crushed shadow pockets. |

### Stage 2: Screen Space Lines (SSLines)
| Property | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `EnableSSLines` | Boolean | `true` | Toggle Stage 2 screen-space ink outlines. |
| `SSLineColor` | Color | `6;6;8` | Contour ink RGB color. |
| `SSLineOpacity` | Number | `0.95` | Ink line opacity (`0`–`1`). |
| `SSLineThickness` | Number | `1.8` | Resolution-normalized line radius (px at 1080p reference). |
| `SSLineDepthFadeNear` | Number | `0` | World distance where line distance fade begins. |
| `SSLineDepthFadeFar` | Number | `1650` | World distance where ink lines fade out completely. |
| `SSLineDepthMagnitude` | Number | `5000` | Sensitivity multiplier to relative depth discontinuities. |
| `SSLineDepthExponent` | Number | `1.15` | Exponent shaping depth-edge response roll-off. |
| `SSLineNormalSensitivity` | Number | `1.35` | Sensitivity to view-space surface normal angle creases. |
| `SSLineLightDirectionX` | Number | `0` | Incoming directional key light X travel component. |
| `SSLineLightDirectionY` | Number | `-1` | Incoming directional key light Y travel component. |
| `SSLineLightDirectionZ` | Number | `-1` | Incoming directional key light Z travel component. |
| `SSLineLightMagnitude` | Number | `1.15` | Multiplier emphasizing contours on shadowed surfaces. |
| `SSLineLightExponent` | Number | `1.1` | Power curve shaping shadowed-to-lit line taper. |
| `SSLineLightInfluence` | Number | `0.7` | `0` = uniform silhouette thickness, `1` = full directional light taper. |

### Stage 3: NPR Banding & Crosshatching
| Property | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `EnableNPRBanding` | Boolean | `false` | Toggle stepped cel-lighting luminance quantization. |
| `NPRBands` | Number | `4` | Number of discrete luminance bands (`1`–`12`). |
| `NPRBandSoftness` | Number | `0.16` | Transition feather width between bands (`0.005`–`0.48`). |
| `NPRBandInfluence` | Number | `0.20` | Blend weight of cel quantization (`0`–`1`). |
| `EnableCrosshatching` | Boolean | `false` | Toggle directional penumbra ink hatching. |
| `HatchIntensity` | Number | `0.12` | Opacity of penumbra crosshatch strokes (`0`–`1`). |
| `HatchDensity` | Number | `140` | Screen-space hatching line frequency (`10`–`600`). |

### Stage 4: FX Brush & Paper
| Property | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `EnableFXBrush` | Boolean | `true` | Toggle dual-scale dry-brush UV edge distortion. |
| `BrushOutlineDistortion` | Number | `0.95` | UV displacement pixel strength (`0`–`6`). |
| `BrushNearScale` | Number | `24` | Near brush pattern frequency. |
| `BrushFarScale` | Number | `9` | Far brush pattern frequency. |
| `BrushFarPlane` | Number | `1400` | World distance where near brush blends into far brush scale. |
| `BrushPaperGrain` | Number | `0.012` | Fine midtone paper texture strength (`0`–`0.35`). |

### Stage 5: Split Filmic Tonemap & Graduated Tint
| Property | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `EnableSplitTonemap` | Boolean | `false` | Toggle depth-split Telltale $C^1$ rational Toe-Pivot-Shoulder tonemapper. |
| `NearBlackPoint` | Number | `0.025` | Near-plane black floor (`0`–`0.4`). |
| `NearWhitePoint` | Number | `0.96` | Near-plane highlight ceiling. |
| `NearFilmicPivot` | Number | `0.26` | Near-plane toe-to-shoulder pivot (`0.05`–`0.9`). |
| `NearFilmicToe` | Number | `0.58` | Near-plane shadow toe contrast (`0`–`1`). |
| `NearFilmicShoulder` | Number | `0.42` | Near-plane highlight shoulder roll-off (`0`–`0.99`). |
| `FarBlackPoint` | Number | `0.05` | Far-plane black floor (`0`–`0.4`). |
| `FarWhitePoint` | Number | `1.02` | Far-plane highlight ceiling. |
| `FarFilmicPivot` | Number | `0.34` | Far-plane toe-to-shoulder pivot (`0.05`–`0.9`). |
| `FarFilmicToe` | Number | `0.22` | Far-plane shadow toe intensity (`0`–`1`). |
| `FarFilmicShoulder` | Number | `0.25` | Far-plane highlight shoulder roll-off (`0`–`0.99`). |
| `EnableGraduatedFilter` | Boolean | `true` | Toggle vertical graduated screen wash. |
| `GraduatedTopColor` | Color | `176;194;178` | Upper screen graduated tint. |
| `GraduatedBottomColor` | Color | `132;118;96` | Lower screen graduated tint. |
| `GraduatedIntensity` | Number | `0.15` | Graduated filter blend intensity (`0`–`1`). |
| `VignetteIntensity` | Number | `0.12` | Comic corner vignette intensity (`0`–`1.5`). |

---

## 2. Actions (31)

| Group | Action Name | Parameters |
| :--- | :--- | :--- |
| **Master & Presets** | `ApplyPreset` | `Preset` (`Season4FinalSeason`, `DefinitiveRemaster`, `HeavyComicNoir`, `MeatLockerHorror`, `SubtleInkWash`, `DebugInkLinesOnly`) |
| | `SetDebugViewMode` | `Mode` (`FinalComposite`, `InkLinesOnly`, `GraphicBlackMask`, `NormalsAndLightWeight`) |
| | `SetMasterIntensity` | `Intensity` (number) |
| | `SaveCustomPreset` | `SlotName` (string, default `"PlayerCustom"`) |
| | `ApplyCustomPreset` | `SlotName` (string, default `"PlayerCustom"`) |
| | `ApplySettingsFromJSON` | `JSONString` (string) |
| **Stage 1: Graphic Black** | `SetGraphicBlackEnabled` | `Enable` (yes/no) |
| | `SetGraphicBlackThreshold` | `Threshold` (number) |
| | `SetGraphicBlackSoftness` | `Softness` (number) |
| | `SetGraphicBlackAlpha` | `Alpha` (number) |
| | `SetGraphicBlackDistanceRange` | `NearDistance` (number), `FarDistance` (number) |
| | `SetGraphicBlackInkColor` | `Color` (color) |
| **Stage 2: SSLines** | `SetSSLinesEnabled` | `Enable` (yes/no) |
| | `SetSSLineColor` | `Color` (color) |
| | `SetSSLineThickness` | `Thickness` (number) |
| | `SetSSLineOpacity` | `Opacity` (number) |
| | `SetSSLineDepthFade` | `FadeNear` (number), `FadeFar` (number) |
| | `SetSSLineDepthParams` | `DepthMagnitude` (number), `DepthExponent` (number), `NormalSensitivity` (number) |
| | `SetSSLineLightModulation` | `DirX`, `DirY`, `DirZ`, `LightMagnitude`, `LightExponent`, `LightInfluence` (numbers) |
| **Stage 3: NPR & Mesh Ink** | `SetNPRBandingEnabled` | `Enable` (yes/no) |
| | `SetNPRBandingParams` | `Bands` (number), `Softness` (number), `Influence` (number) |
| | `SetCrosshatchingEnabled` | `Enable` (yes/no) |
| | `SetCrosshatchParams` | `Intensity` (number), `Density` (number) |
| | `StyleObjectsWithNPRInk` | `TargetObjects` (`objectList`), `Profile` (`Character`, `PropWithHull`, `SceneryCreases`, `Full`, `OutlinesOnly`), `InkThickness` (number), `CreaseAngle` (number) |
| **Stage 4: FX Brush** | `SetFXBrushEnabled` | `Enable` (yes/no) |
| | `SetFXBrushParams` | `Distortion`, `NearScale`, `FarScale`, `FarPlane`, `PaperGrain` (numbers) |
| **Stage 5: Split Tonemap & Tint** | `SetSplitTonemapEnabled` | `Enable` (yes/no) |
| | `SetNearFilmicCurve` | `BlackPoint`, `WhitePoint`, `Pivot`, `Toe`, `Shoulder` (numbers) |
| | `SetFarFilmicCurve` | `BlackPoint`, `WhitePoint`, `Pivot`, `Toe`, `Shoulder` (numbers) |
| | `SetGraduatedFilterEnabled` | `Enable` (yes/no) |
| | `SetGraduatedFilterColors` | `TopColor` (color), `BottomColor` (color), `Intensity` (number), `Vignette` (number) |

---

## 3. Conditions (4)

| Condition | Description |
| :--- | :--- |
| `IsPassActive` | Returns true when `GraphicBlackPass` is attached to the target 3D layer `EffectComposer`. |
| `IsDepthAvailable` | Returns true once `THREE.DepthTexture` is attached to the composer's ping-pong targets. |
| `IsGraphicBlackEnabled` | Returns true when Stage 1 shadow crushing is enabled. |
| `IsSSLinesEnabled` | Returns true when Stage 2 Screen Space Lines are enabled. |

---

## 4. Expressions (19)

### String Expressions (2)
- `ActivePreset()` — Name of the currently selected preset slot or `"Custom"`.
- `ExportSettingsJSON()` — Serialized JSON string of all active Graphic Black settings.

### Number Expressions (17)
- `MasterIntensity()`
- `GraphicBlackThreshold()`, `GraphicBlackSoftness()`, `GraphicBlackAlpha()`, `GraphicBlackNear()`, `GraphicBlackFar()`
- `SSLineThickness()`, `SSLineOpacity()`, `SSLineDepthFadeNear()`, `SSLineDepthFadeFar()`, `SSLineDepthMagnitude()`, `SSLineLightInfluence()`
- `NPRBands()`, `HatchIntensity()`
- `BrushOutlineDistortion()`
- `GraduatedIntensity()`, `VignetteIntensity()`

---

## 5. JavaScript Runtime Helper Namespace (`gdjs.__graphicBlack3D`)

For advanced JavaScript events or automated tests, `gdjs.__graphicBlack3D` exposes:
- **Constants & State**: `PRESETS`, `CUSTOM_PRESETS`, `DEFAULT_SETTINGS`, `GraphicBlackPipeline`, `GraphicBlackPass`
- **CPU Math Mirrors**: `linearizeDepth`, `computeGraphicBlackFactor`, `computeSSLineWeight`, `quantizeNPRLuma`, `evalTelltaleFilmic`, `evalSplitFilmicTonemap`, `parseColor`
- **Lifecycle & Controls**: `registerBehavior`, `stepBehavior`, `syncBehaviorProperties`, `destroyBehavior`, `applyPreset`, `saveCustomPreset`, `applyCustomPreset`, `exportSettingsJSON`, `applySettingsJSON`, `updateSettings`, `getSettings`, `getSetting`, `isDepthAvailable`, `isPassActive`, `applyObjectNPRStyle`
