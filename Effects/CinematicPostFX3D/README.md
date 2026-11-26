# CinematicPostFX3D — Post-Processing, SSR, GTAO & Optics for GDevelop 5

**CinematicPostFX3D 2.6.1** is a post-processing pipeline for **GDevelop 5 3D layers**. Validated against installed **GDevelop 5.6.287 / Three.js r185 / WebGL2**. It attaches one pass to a layer's `EffectComposer` and runs screen-space reflections, ambient occlusion, HDR bloom, bokeh depth of field, camera motion blur, LUT grading and tone mapping.

---

## Native effects and reasons to use this extension

GDevelop now provides **N8AO ambient occlusion, depth of field, bloom and tone mapping** as native 3D layer effects. These names alone are no longer advantages of the extension. Native tone mapping also offers Neutral and AgX, which this extension does not implement. See the [native 3D effect reference](https://wiki.gdevelop.io/gdevelop5/all-features/scene3d/reference/).

| Extension feature | Difference from the installed native 3D effects |
| :--- | :--- |
| Screen-space reflections | Material reflectivity mask and roughness-dependent reflection blur. |
| GTAO | An alternative AO implementation with a polynomial multi-bounce approximation; no measured quality or speed advantage over native N8AO is claimed. |
| Bokeh depth of field | F-stop controls and eased centre-screen autofocus. Native DOF instead exposes focus range and transition distance. |
| Karis bloom | Firefly clamp, wider radius controls and tinted anamorphic streaks. Basic bloom is already native. |
| Camera motion blur | Reconstructs camera motion from depth; moving objects have no independent velocity buffer. |
| LUT grading, chromatic aberration, presets and settings serialization | Additional grading controls and convenience APIs. |

Choose one implementation of AO, DOF, bloom and tone mapping per layer to avoid applying the same effect twice. Use `Linear` here when a later native tone-mapping effect owns the tone curve. The overlapping working features remain available for existing event sheets and presets.

## Scene depth integration

On current GDevelop, the extension requests the layer's shared scene depth with `setSceneDepthTextureNeeded` and reads `getSceneDepthTexture`. It leaves the composer's ping-pong attachments and native MSAA configuration alone. This also works when native N8AO supplies the scene depth. Registration is balanced on layer switches and destruction.

On older runtimes without that API, a compatibility path attaches depth textures to both composer buffers. If depth is unavailable, GTAO, SSR, DOF and motion blur are skipped; bloom and grading still run. The **Depth buffer is available** condition reports the depth used by the pass.

---

## Units: GDevelop world units, not metres

Every world-space setting — GTAO radius, SSR max distance, focus distance — and the current-focus expression is in **GDevelop world units**. The extension converts distances using the scene's current renderer scale. At the installed default scale, 100 GDevelop units equal 1 Three.js unit.

A default perspective camera distance of `0.5 × layerHeight / tan(fov / 2)` is about **724 GDevelop units** for a 600px-tall game at 45°, or **7.24 Three.js units** at scale 0.01. Enter scene distances in properties and actions; do not divide them by 100 yourself.

**Upgrading from 2.6.0:** distances previously passed to shaders without this conversion. If you compensated by entering renderer-sized values, restore the intended scene distances. Restart the preview after reimporting the JSON, because the runtime is installed once per preview.

Sensible starting points:

| Setting | Default | Typical range |
| :--- | ---: | :--- |
| GTAO Radius | 50 | 20 – 150 |
| SSR Max Distance | 400 | 150 – 800 |
| Manual Focus Distance | 700 | wherever your subject is |

**Bloom is computed from the scene before Depth of Field**, on purpose. Reading the defocused image would tie glow brightness to the focus plane, which moves constantly under autofocus, and a highlight that spreads when defocused can drop below the bloom threshold and switch the glow off entirely.

**If bloom flickers while the camera moves**, that is a bright sub-pixel feature landing in a different texel each frame. Lower **Bloom Firefly Clamp** (bounds how much one pixel can swing a mip) or raise **Bloom Radius** (a wider blur is a more stable blur). Both are far more effective than lowering intensity.

Bloom thresholds are in **linear light**, not display values: the composer buffer is linear HDR and GDevelop converts to sRGB at the very end, so a surface that looks bright grey on screen is only about 0.6 here. Useful thresholds are well below 1.0; GDevelop own bloom effect uses 0.

The aperture and bokeh radius are scale-free: defocus is measured *relative* to the focus distance, so `f/2.8` looks the same whether your scene is 5 units deep or 5000.

---

## What each pass does

| Pass | Needs depth | Notes |
| :--- | :---: | :--- |
| **Ground Truth Ambient Occlusion** | yes | 4 slices × 6 steps of horizon search, the Jimenez arc integral, and a polynomial multi-bounce fit so coloured crevices keep their bounce light. Reduced resolution with a separable bilateral blur on both axes, upsampled depth-aware. |
| **Screen-Space Reflections** | yes | DDA screen-space raymarch with 4-step binary refinement, Schlick Fresnel weighting, and distance + screen-edge fade. Gated by a per-pixel reflectivity mask so only smooth or metallic surfaces reflect, then resolved with a blur that widens on rough surfaces. Reduced resolution. |
| **13-Tap Karis HDR Bloom** | no | Half-res pyramid, 5 mips, anti-firefly luma weighting on the first mip, progressive upsample that **adds** each matching mip back in. Optional anamorphic streaks via a dedicated wide horizontal blur pass, with a colour tint. |
| **Bokeh Depth of Field** | yes | 16-tap golden-angle spiral, dimensionless Circle of Confusion, optional centre-screen autofocus raycast with eased focus pulls. |
| **Motion Blur** | yes | Camera velocity reconstructed from depth and the previous frame's view-projection matrix. 6 samples, ramped in and out by speed so it cannot pop on and off. |
| **Chromatic Aberration** | no | Radial R/B split. |
| **Tone Mapping** | no | ACES Filmic, Reinhard, Cineon or Linear. Runs before GDevelop's `OutputPass`, which handles the sRGB conversion. |

**Reflections are gated by material.** Before raymarching, the pipeline renders the layer's 3D group once with every material swapped for a flat value encoding its reflectivity, derived from `roughness` and `metalness`. SSR then multiplies by that mask and skips masked-out pixels entirely — which also makes it cheaper, since most of a typical screen is rough dielectric.

GDevelop's default 3D material is fully rough (`roughness 1`, `metalness 0`) and therefore **does not reflect**. Make a surface reflective by lowering its roughness or raising its metalness — the `Material3D` extension in this repo is one way — or set `mesh.userData.ssrReflectivity` directly (and `userData.ssrRoughness` to control how sharp the reflection is). Setting **SSR Reflective Surfaces** to `Everything` restores the old mirror-the-whole-world behaviour, which is almost never what you want: it puts a partial mirror on floors, terrain and walls.

**AO and reflections render at reduced resolution** (see `EffectQuality`) and are upsampled with four depth-weighted taps rather than plain bilinear — straight bilinear bleeds them across silhouettes, which reads as a halo around every object. They are folded into the colour buffer *before* Depth of Field, so a reflection defocuses along with the surface it sits on instead of staying razor sharp on a blurred background.

**Normals are reconstructed from depth**, using a best-of-four-neighbours pick so silhouettes don't smear. Good enough for AO and reflections; it is not a substitute for a real normal buffer.

---

## Pipeline

```mermaid
flowchart TD
    RP["GDevelop RenderPass<br/>(scene colour + depth texture)"]
    GTAO["GTAO horizon search<br/>EffectQuality res"]
    BL["Bilateral blur H then V"]
    MASK["Reflectivity mask<br/>material roughness + metalness"]
    SSR["SSR DDA raymarch<br/>mask-gated"]
    RESOLVE["SSR resolve<br/>roughness-widened blur"]
    DOF["Bokeh DOF<br/>full res"]
    BLOOM["Karis pyramid<br/>5 mips down, 4 additive up"]
    MERGE["Merge AO + SSR<br/>depth-aware upsample"]
    STREAK["Anamorphic streak<br/>wide horizontal blur"]
    COMP["Composite<br/>+ bloom + streak + motion blur<br/>+ CA + tone map"]
    OUT["SMAA + OutputPass -> screen"]

    RP --> GTAO --> BL --> MERGE
    RP --> MASK --> SSR --> RESOLVE --> MERGE
    RP --> MERGE --> DOF --> COMP
    MERGE --> BLOOM --> STREAK --> COMP
    DOF --> COMP
    COMP --> OUT
```

---

## Presets & Player Custom Graphics

Set the **Preset Profile** property and it is applied once when the behavior is created, overwriting the properties below it. Leave it on **`Custom`** to use your own values, or **`PlayerCustom`** to load the player's saved settings. The **Apply cinematic preset** action does the same thing at runtime.

| Preset | SSR | GTAO | Bloom | Flares | DOF | Motion Blur |
| :--- | :---: | :---: | :---: | :---: | :--- | :---: |
| **`DefaultGameplay`** | 0.5 | 1.0 | 0.5 | off | off | 0.15 |
| **`CinematicCutscene`**| 0.4 | 1.2 | 0.8 | 0.25 | on, autofocus, f/2.8 | 0.4 |
| **`VibrantFantasy`**   | 0.6 | 1.1 | 0.85 warm | off | off | 0.15 |
| **`NightNeon`**        | 0.85 | 1.0 | 1.2 | 0.35 blue | on, autofocus, f/5.6 | 0.3 |
| **`HorrorTension`**    | off | 1.6 (no bounce) | 0.3 | off | on, autofocus, f/3.2 | 0.2 |
| **`PerformanceLite`**  | off | off | 0.5 | off | off | off |
| **`PlayerCustom`**     | user | user | user | user | user | user |

### Player Custom Graphics Actions

You can save and load the player's custom graphics settings directly in GDevelop event sheets:

* **Structure Variables**:
  * Action: **Save post-processing settings to global variable** (`SaveSettingsToGlobalVariable`)
  * Action: **Apply post-processing settings from global variable** (`ApplySettingsFromGlobalVariable`)
  * *(Also available for scene variables: `SaveSettingsToSceneVariable` / `ApplySettingsFromSceneVariable`)*
* **Named Custom Presets (In-Memory)**:
  * Action: **Save current settings as custom preset slot** (`SaveCurrentToCustomPreset`)
  * Action: **Apply custom preset slot** (`ApplyCustomPreset`)
  * Condition: **Custom preset slot exists** (`HasCustomPreset`)
* **Storage / Disk Persistence (JSON)**:
  * Expression: `Object.CinematicPostFX3D::ExportSettingsToJSON()`
  * Action: **Apply post-processing settings from JSON** (`ApplySettingsFromJSON`)

**Example event sheet pattern for player settings:**
```
// On Game Start:
Condition: Global Variable Playercustomizedgraphicsettingsset == true
Action: Apply post-processing settings from global variable GlobalVariable(PlayerGraphics)
Else:
Action: Apply cinematic preset "DefaultGameplay" on PostProcessingManager

// In Pause / Graphics Options Menu:
Action: Save current post-processing settings to global variable GlobalVariable(PlayerGraphics)
Action: Change Global Variable Playercustomizedgraphicsettingsset = true
Action: (Optional) Write GlobalVariableString(PlayerGraphics) to Storage "Settings"
```

## Limits & caveats

- **One instance drives the pipeline.** The compositor is per-renderer, so adding the behavior to a second object logs a warning and the extra instances stand down.
- **One layer at a time.** The pass attaches to a single layer's composer.
- **Reflections need reflective materials.** Nothing reflects out of the box, by design — see the SSR note above. The mask costs one extra scene render whenever SSR is on.
- **No real normal buffer.** Normals are still reconstructed from depth, so SSR and GTAO are noisier on thin silhouettes than a true G-buffer would be.
- **Depth precision.** A large camera far/near ratio reduces precision on distant geometry. Adjust the layer's clip planes to the scene.
- **Buffers are allocated on demand.** An initially disabled effect does not allocate intermediate targets. Enabling it allocates its buffers; they can remain cached until resize, quality change or destruction. At 1080p and Half quality, all effects use approximately 62 MiB of intermediate targets, excluding GDevelop's composer, shared scene/depth buffers, native AO buffers and resource textures. The experimental legacy MSAA budget is not a scene-wide memory limit on current GDevelop.
- **Resolution and cost.** `Full` / `Half` / `Quarter` scales AO, SSR and their mask. DOF and compositing use the layer composer's resolution; bloom begins at half that resolution. No frame-rate or superiority claims have been established by these correctness tests.
- **Reflection mask limits.** Multi-material meshes and texture alpha cutouts are supported. Custom shader displacement or cutouts supplied by another extension are not reproduced automatically by the mask's Basic material.
- **Transparent layers.** The extension preserves an empty scene background and restores clear colour and render target after its mask pass.

---

## Development

```bash
node build-extension.mjs
```

Regenerates `CinematicPostFX3D.json` from `CinematicPostFX3D.runtime.js` plus the declarations in the build script. The build refuses to write if any JS block fails to parse, if the GLSL fails its static checks, if the runtime is embedded more or less than once, or if a behavior property has no matching getter in the runtime's `PROPERTY_MAP`.

```bash
node test-runtime.mjs
```

Runs the pipeline against a Three.js mock that models render-target dispose semantics and composer ping-pong, and asserts on which passes run and what uniforms they receive.

```bash
node test-current-runtime-webgl.mjs
```

Runs **38 real WebGL checks** using the installed GDevelop layer-renderer methods, Three.js r185, native SceneDepthRenderPass and N8AO. Covers visible effect output, scene-unit conversion, autofocus, true zero-intensity bypass, multi-material and alpha-cutout masks, failure cleanup, native depth loss, resizing, composer replacement, duplicate instances and balanced layer/depth ownership. Uses a separate hidden headless Chrome process. This does not verify the user's open project or hardware GPU performance.

Additional suites: `test-memory-budget.mjs` checks intermediate allocation estimates and the experimental legacy MSAA guard; `test-msaa-webgl.mjs` verifies legacy depth resolves; `test-lut-webgl.mjs` checks LUT colour-space interpolation; `test-blue-noise.mjs` validates the experimental noise tile.

```bash
node test-extension.mjs
```

Tests the *generated* `CinematicPostFX3D.json` rather than the runtime source: it executes every action, condition and expression against a mock GDevelop events context. This catches the class of bug the build's parse check cannot — a mistyped `getArgument` name, a settings key that does not exist, or a `Set` action that forgets to write back to its behavior property and so silently reverts on the next frame. It also fails if the JSON is stale relative to the runtime.

```bash
node check-shaders.mjs
```

Static GLSL checks on their own: balanced delimiters, no undeclared `u*`/`t*` identifiers, and no uniform that is uploaded every frame but never read by the shader.

---

## Documentation

- [CHANGELOG.md](CHANGELOG.md) — what changed in each version, and how to migrate from 1.0.
- [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md) — architecture, the depth-attachment mechanism, and the maths behind each pass.
- [API_REFERENCE.md](API_REFERENCE.md) — every property, action, condition and expression.
