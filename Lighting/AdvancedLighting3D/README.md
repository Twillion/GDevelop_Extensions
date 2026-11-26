# AdvancedLighting3D — Clustered Dynamic Lighting, Baked Indirect GI & SDF Soft Shadows

**AdvancedLighting3D** is a complete dynamic lighting architecture and material pipeline for
**GDevelop 5 (Three.js WebGL2 backend)**. It covers direct light, indirect GI, and raymarched soft shadows:

1. **Direct light.** By partitioning the camera view frustum into a 3D grid of **3,456 spatial clusters**
($16 \times 9 \times 24$ depth slices), it can register up to **512 active dynamic lights**
(torches, streetlamps, campfires, neon signs, magic spells, muzzle flashes) without shader
recompilation for ordinary light updates (Karis area light specular
reflections, blackbody Kelvin colour temperatures, IES photometric profiles, and spot cones).

2. **Indirect light.** A **`LightProbeVolume3D`** bakes the scene's ambient into a small RGBA16F 3D
texture that **`ReceiveLightProbes`** objects sample per fragment, so a character walking under a
canopy, into a cave, or along a red-lit corridor picks up the ambient colour of *that place* instead
of the single flat ambient value a scene otherwise gets. About 16 KB of VRAM at default settings and
no additional draw calls.

3. **SDF Soft Shadows.** An **`SDFVolume3D`** bakes scene geometry into an
R16F 3D Signed Distance Field via exact Ericson triangle queries and Felzenszwalb's $O(N)$ separable
Euclidean Distance Transform. The injected PBR shader raymarches this distance field with Quilez's
improved penumbra estimator, delivering approximate contact-hardening soft shadows for the
directional light when Directional Light Shadows is `DistanceField`, and clustered local lights whose Shadow Technique selects SDF. Local shadow candidates are ordered by distance to each cluster center; the per-fragment budget defaults to four. This is a conservative surface-distance approximation; small features require sufficient voxel resolution.

> **Why one extension.** All three systems inject into the same `lights_fragment_begin` chunk of the same
> shared materials. Unifying them provides **one injection, one customProgramCacheKey and one
> post-events tick**, guaranteeing that direct clustered lights, probe irradiance, and SDF raymarched
> shadows evaluate in optimal mathematical order with zero cache collisions.

---

## Object lights — 4.4.0

The object-based interface from SimpleAdvancedLighting3D is now part of this extension. Add
**3D Clustered Point Light**, **3D Clustered Spot Light**, or **3D Sun Light** from the object menu.
Point and spot objects register directly with the same renderer as `ClusteredLight3D` behaviors;
do not attach a second light behavior to them. RGB/Kelvin color, radius, cone, penumbra, wireframe
editor gizmos, and local shadow controls are included. Gizmos and the placeholder cube stay hidden
in gameplay. One meter of radius is 100 authored GDevelop units, including renderers that scale
the Three.js scene by 0.01.

For point/spot shadows, enable **Cast shadows** and choose **Auto**, **ShadowMap**, or **SDF**.
They share `AdvancedShadowManager3D`, scene budgets, and diagnostics with behavior-backed lights.
The unused mobility and reserved shadow settings from the separate extension were discarded.
Newer Three.js PCF comparison-depth maps automatically use the existing Owned local shadow pass;
GDevelop's native shadow-map type is left intact.

The Sun object adopts its layer's existing directional light, or creates one if absent, and aims
along its local **+Z** axis. Use one Sun object per layer. Removing the last Sun object restores
the adopted light's color, intensity, position, target, visibility, and shadow flag. Sun shadows
remain scene settings under `AdvancedShadowManager3D`. Clustered lighting and the scene-wide
shadow manager operate on the base 3D layer; other layers retain their native lighting.

**Migration:** import `AdvancedLighting3D.json` 4.4.0 and recreate old SimpleAdvancedLighting3D
instances using these objects. Copy their position, rotation, intensity, radius, and color;
rebind old object actions to the corresponding new actions. `SpotAngle` remains a half-angle.
`SetColour` switches to RGB and `SetTemperatureK` switches to Kelvin. Replace the old scene manager
with `AdvancedShadowManager3D` when needed. Remove the old extension after replacing its objects,
behaviors, and event references. The extension namespace changes, so re-import alone does not
automatically convert existing projects.

Validation: generated object events against real GDJS `CustomRuntimeObject3D` containers and
Three.js r185 verify visible point/spot illumination, cone rotation, partial shadow coverage,
visibility, hidden placeholders, reload, deletion, and scene unload. Unit checks cover editor
property updates, gizmo disposal, and Sun adoption/restoration. Desktop editor placement and
export acceptance have not been manually checked.

---

## Cleanup update — 4.3.0

Removed unfinished runtime features: volumetric fog settings/setters and the empty clustered-light
debug visualizer. `ToggleDebugVisualizer` has been removed from the event action list. Delete any
old uses of that action when updating an existing project; it never drew any debug geometry.
Custom JavaScript that calls the three old volumetric setters must also remove those calls.

The working probe-sphere visualizer remains available through `ToggleProbeDebugVisualizer` and
the probe volume's **Show Debug Spheres** property. Fog is outside this extension's scope.
Clustered lighting, probes, SDF, CSM, local PCF/VSM maps, contact shadows, flicker and tweens remain.

## Compatibility checks

Checked with GDevelop 5.6.287 / Three.js r185 using automated runtime and headless WebGL tests.

- Cached local maps are invalidated when casters leave the light, are hidden/deleted, or stop
  casting. Bone and morph animation also invalidate maps without requiring object movement.
- Dirty maps remain pending across cadence or face-budget deferrals. Explicit static maps retain
  their existing behavior and do not follow caster changes.
- Material discovery shares the sampler-budget traversal; shared materials are inspected once.
  Safety checks still run each frame so
  external material/light changes are accounted for immediately; no ten-frame cache is used.
- The budget includes r185's DFG lookup and physical transmission texture. Validation counts both
  integer cluster textures as well as regular samplers. Cascades are released when the budget
  rejects them or their Sun disappears.

On a 16-unit GPU, a six-map material together with probes, SDF and contact shadows can force both
cascades and local maps off. The allocator prioritizes explicitly requested probe/SDF/contact
features before cascades and local maps. Inspect the effective settings when combining features.
Skinned and morph-capable casters currently invalidate local maps conservatively each frame,
including when their animation is paused; the shadow cadence and face budget still apply.

---

## 🌟 Key Highlights

- **Clustered light evaluation:** Up to 512 registered lights; each pixel evaluates up to 64 entries in its cluster. Cost depends on overlap and shadow settings.
- **Stable light updates:** Light data is streamed through WebGL2 data textures, so ordinary lights can spawn, move, and extinguish without shader recompilation. The heavier local-shadow permutation arms once, only when the first compatible shadow-casting Spot or Point light appears, and then stays stable for the scene lifetime.
- **Physically Based Area Lights (Karis Model):** Replaces artificial pinpoint specular reflections with realistic broad reflections for glowing embers, light bulbs, and neon tube/capsule lights.
- **Blackbody Radiation Color Temperature:** Set authentic physical lighting in Kelvin (1,800K candle flames to 8,500K moonlight).
- **IES Photometric Profiles:** Real-world architectural light distributions (wall sconces, streetlamps, spotlights, downlights), carried to the GPU in the fourth light texel.
- **Volumetric SDF Soft Shadows:** Fast 3D Signed Distance Field raymarching using Inigo Quilez's penumbra estimator. Contact-hardening soft shadows for the directional light and clustered local lights. CSM uses extension-owned shadow-map passes for the directional light.
- **O(N) Separable Euclidean Distance Transform:** Static geometry is converted into high-precision distance volumes using Ericson triangle distance tests and 3-axis Felzenszwalb parabolic envelopes under an amortised frame budget.
- **Baked Indirect Light Probes:** A 3D grid of probes captures occlusion and coloured bounce, sampled with one hardware-filtered `sampler3D` fetch per fragment. Caves go dark because there is rock overhead; the corridor goes red because the wall beside it is red.
- **Day / Night Probe Blending:** Blend day and night volumes on the GPU without rebaking. The generated night volume is a darker, blue-tinted altitude gradient, not a separate geometry-aware night bake.
- **Binary Stream Files (.lpg.bin & .sdf.bin):** Both probe grids and SDF distance volumes can be exported during authoring and loaded instantly in shipping builds with zero runtime baking.
- **Hybrid Co-Existence Pipeline:** Seamlessly adds to GDevelop's native directional light, skybox and ambient light without breaking changes.

---

## 📐 The Unified Lighting Pipeline

```mermaid
flowchart TD
    subgraph "1. Dynamic Scene Lights & SDF Volume"
        L1["Point Lights & Torches"]
        L2["Neon Tubes & Area Capsules"]
        L3["Spotlights & Flashlights"]
        L4["Directional Light"]
        SDFVol["SDF Volume 3D Grid"]
    end

    subgraph "2. CPU View-Space Broadphase (< 0.1ms)"
        Cam["Camera View Transform"]
        Frustum["16 x 9 x 24 Logarithmic Cluster Grid"]
        Arvo["Arvo Sphere/Cone-to-AABB Tests"]
    end

    subgraph "3. Packed WebGL2 GPU Buffers (< 1 MB VRAM)"
        TexLight["uClusteredLightData (RGBA32F)<br/>PosXYZ, Radius, ColorRGB, ShadowFlag, SrcRadius"]
        Tex3D["uClusterGrid3D (Data3DTexture RG32UI)<br/>16x9x24 Voxels -> (Offset, Count)"]
        TexIdx["uLightIndexList (DataTexture R16UI)<br/>Concatenated Light Index Stream"]
        TexSDF["uSdfVolume (Data3DTexture R16F)<br/>Global Signed Distance Field Volume"]
    end

    subgraph "4. Injected PBR Material Shader"
        Frag["gl_FragCoord + Linear View Depth"]
        Lookup["Sample (Offset, Count) in 3D Cluster Texture"]
        Karis["Karis Area Specular + Frostbite Windowed Attenuation"]
        Shape["IES Profile + Spot Inner/Outer Cone"]
        Raymarch["Quilez SDF Shadow Raymarcher (Directional + Clustered)"]
        Probe["Probe Grid Irradiance (receivers only)"]
    end

    L1 --> Cam
    L2 --> Cam
    L3 --> Cam
    Cam --> Frustum
    Frustum --> Arvo
    Arvo --> TexLight
    Arvo --> Tex3D
    Arvo --> TexIdx
    SDFVol --> TexSDF

    TexLight --> Karis
    Tex3D --> Lookup
    TexIdx --> Lookup
    Frag --> Lookup
    Lookup --> Karis
    Karis --> Shape
    TexSDF --> Raymarch
    L4 --> Raymarch
    Shape --> Raymarch
    Raymarch --> FinalLit["Final Lit Surface"]
    Probe --> FinalLit
```

---

## 📊 Comparison: Standard GDevelop Lighting vs. AdvancedLighting3D

| Metric / Capability | Standard GDevelop 3D Lighting | AdvancedLighting3D |
| :--- | :--- | :--- |
| **Max Dynamic Lights** | Depends on the renderer and material path | **64–512 registered lights (256 default), with at most 64 in one cluster** |
| **Performance** | Depends on light count, material and shadow passes | **Clustered selection limits lights evaluated per fragment; a current native comparison benchmark is still needed** |
| **Shader Hitching on Spawn** | Light-count changes can alter the render path | **Ordinary light updates stream through textures without recompiling** |
| **Specular highlights** | Standard point/spot lighting | **Representative-point sphere/capsule highlights** |
| **Light Color Modeling** | Manual RGB hex codes | **Kelvin Blackbody Temperature (1,800K–8,500K)** |
| **Light Profiles** | Point and spot distributions | **IES-style preset lobes (not arbitrary IES-file import)** |
| **Dynamic Shadows** | Traditional shadow maps: multi-pass rasterization, acne, peter-panning, strictly limited light count | **SDF Raymarched Soft Shadows: single 3D distance field, contact hardening, directional + clustered lights, zero extra draw calls** |
| **Indirect / Ambient Light** | One flat ambient value for the whole scene | **Spatially varying baked probe grid (occlusion + coloured bounce)** |
| **Ambient in a Cave** | Same as outdoors | **Dark, because the bake saw rock overhead** |
| **Day / Night Ambient** | Manual re-tint | **GPU blend between day and night volumes; generated night lighting is an approximate tinted gradient** |
| **GPU VRAM Overhead** | Depends on native light and shadow settings | **Cluster buffers scale with MaxLights; probes and SDF scale with volume resolution; CSM scales with cascade count and map size** |

---

## Shadow modes and CSM

Auto is the default. CSM follows the first visible native directional light on the base 3D layer; it does not add another source of brightness. If there is no native directional light, CSM stays inactive. Add one in GDevelop before expecting directional-light shadows.

Shadowing is configured on four independent axes, not one combined mode enum.

**Who shadows the scene** (`SetShadowMode`): `Auto` (this extension does), `Native` (leave the stock
GDevelop shadow system alone), or `Off`.

**How the directional light shadows** (`SetSunShadows`): `Cascades`, `DistanceField`, or `Off`.

**How local clustered lights shadow.** Each light picks its own technique from its Shadow Technique
property and what the budget allows: a real depth map, the baked distance field, or nothing. Two
scene-level settings control the depth maps:

| Setting | Choices | What it changes |
| --- | --- | --- |
| Maps: Depth renderer | `Native` / `Owned` | Selects the renderer for spots. Native creates a zero-intensity spot and duplicates each map sampler; changing the native light count can recompile materials. Owned renders maps directly without native shadow-light permutations. Point lights always use owned radial-depth maps and PCF with either setting. |
| Maps: Filter | `PCF` / `VSM` | Default for lights whose own Shadow Map Filter is `Auto`. |

**Contact shadows** are a separate, additive layer: short-range screen-space darkening marched
against a full-resolution depth prepass, costing **one** texture unit shared by every light rather
than one each. The ray starts above the receiver normal, jitters within each step and blends its hit
interval. It also reconstructs each sampled view-space position and rejects hits lying on the
receiver's own plane; this prevents the detached horizontal bars caused by neighboring floor-depth
texels at shallow viewing angles.

**Local shadow-map slots follow the current view.** A light competes only when it occupies a cluster
rendered by the active camera in the current frame. Spotlights use their finite cone for this test,
not the much larger range sphere, so an off-screen cone cannot reserve a slot just because its range
encloses the FPS camera. Visible candidates are ordered first by their nearest occupied depth slice
and then by cluster coverage, with a small incumbent allowance to avoid flicker between nearly equal
lights. Off-screen lights release their slots immediately. The limit is four slots; lights beyond it
fall back to SDF when available or remain lit without a local map.

**Texture-unit protection is automatic.** Before shadow work, the extension reads the GPU's
fragment-texture limit and maintains the scene's most texture-heavy Standard/Physical material plus
native GDevelop shadow casters. One combined maintenance pass handles both this budget and automatic
material discovery every ten frames; feature-demand changes invalidate it immediately. It reserves the clustered-light core first, then explicitly
attached probes, SDF and contact shadows, then CSM, then local maps. Any complete feature block that
does not fit is removed from the shader permutation before compilation and a warning explains what
was disabled. This also handles other scene lights safely: changing them may make
Three recompile a material, but the recompiled variant cannot request more samplers than the
allocator admitted.

The linked-program ladder measures **22 active fragment samplers** with every feature on using Native
local maps, or **18** with Owned maps. Neither fits the WebGL2 guaranteed minimum of 16. On a
simulated 16-unit device the tested fallback compiles at 14 units, retains CSM, and rejects the
eight-unit Native-local block before linking. Use Owned,
fewer material maps, DistanceField directional-light shadows, or fewer native shadow casters when you want to
retain more features on constrained GPUs.

#### PCF or VSM

PCF takes nine depth comparisons per light per pixel and averages them; that averaging is the only
thing making the edge soft, so a softer PCF shadow costs more every frame, forever.

VSM stores the **mean and standard deviation** of depth instead of depth itself. Statistics can be
blurred where a depth value cannot, so the map is blurred once when it is rendered and then read
with a **single** bilinear tap, and Chebyshev's inequality converts the two moments back into a
visibility estimate. Softness becomes a property of the map, paid once per map update, instead of a
per-pixel cost. Bias tuning also largely goes away, because nothing is being compared against
itself.

**Set it per light** (`ClusteredLight3D` → Shadow Map Filter: `Auto | PCF | VSM`, or the
`SetShadowMapFilter` action). `Auto` follows the scene-level Maps: Filter setting, so that stays a
real default rather than dead weight. A light asking for VSM promotes the scene's depth renderer to
Owned on its own; point lights ignore the setting and stay on PCF.

Mixing is the point, and it is *cheaper* than turning VSM on scene-wide, not more expensive:

* The shader is **unchanged**. `uAlLocalKind[slot].x` was already a per-slot uniform (0 = spot PCF,
  1 = point, 2 = spot VSM), so the per-slot branch already existed. Nothing was added to the
  per-pixel path.
* Moments targets are **per slot**, allocated only for lights that asked. One VSM light among four
  allocates one buffer, not four — and a light switched back to PCF releases its buffer.
* Blur passes run **per VSM slot**, so fewer VSM lights means fewer passes.

The rule of thumb is about motion, because the cost sits in map regeneration: VSM saves 8 texture
fetches per lit pixel per light per frame, and spends roughly `2 x mapSize² x 8` fetches each time
the map re-renders. At a 512 map that is 4.2M, which a light covering 50,000 screen pixels earns
back after about 11 still frames; at 1024 it is nearer 42. The extension only re-renders a map when
something inside that light actually moves, so **static casters → VSM, casters that move every
frame → PCF.**

Two controls, and they pull against each other:

* **Maps: VSM softness** (default 4) — blur radius in map texels. Past about 8 the Chebyshev
  estimate starts eroding the shadow itself; on the reference scene radius 8 retained 56% of PCF's
  shadow area against 77% at radius 4.
* **Maps: VSM light bleed reduction** (default 0.15) — crushes the technique's characteristic
  artefact, where a surface shadowed by two stacked occluders brightens instead of going dark. It is
  paid for directly in softness. Measured on the reference scene at a fixed radius: 0 gives a
  1278 px penumbra, 0.15 gives 464 px, 0.30 gives 332 px. Three.js defaults this to 0.30; the
  default here is **0.15**, because at 0.30 the result comes out harder than the PCF it replaced,
  which defeats the point of choosing VSM at all. Raise it only if you actually see light leaking
  through stacked geometry.

Stated plainly: **at the shipped defaults VSM is not dramatically softer than PCF.** Choose it for
one texture fetch instead of nine, and for softness that costs nothing to widen — then raise VSM
softness or lower light bleed reduction to spend that headroom.

One implementation note, because it is the difference between VSM working and VSM being a slower
PCF: the moments are taken over **linearised** depth. A perspective depth buffer puts every surface
a spot light can usefully reach into roughly the top 8% of [0,1] — measured at 234..255 of 255 here.
Variance is a squared quantity, so that compression collapses the standard deviation below what the
16-bit store can even hold, and Chebyshev degenerates into exactly the hard step VSM exists to
avoid. Three's own VSM converts the projected depth as-is, which is why its spot VSM shadows look
barely softer than its PCF ones.

Use SetShadowMode, or add one **AdvancedShadowManager3D** to configure the scene in the inspector. CSM supports 2–4 cascades (default 3), 1024/2048/4096 maps (default 2048), maximum distance, practical split lambda, depth/normal bias, PCF softness and seam blending. Fitting handles the mirrored Y root and Z-up coordinates, snaps to shadow texels, overlaps cascade transition bands and fades the final cascade to an unshadowed directional light. Meshes keep their authored Three.js `castShadow` and `receiveShadow` flags, so enable those flags on the casters and receivers that should participate. Mode changes and scene cleanup release owned maps and restore renderer settings.

SDF baking now yields during voxel seeding, each distance-transform scanline, and conversion. Geometry collection and GPU texture upload remain synchronous. Deleting/resizing a volume cancels stale bake work. Loaded files validate bounds and samples. Zero normal bias is valid. Empty fields stay finite. Conservative half-voxel-diagonal dilation reduces thin-wall leaks, at the cost of slightly thicker silhouettes; rebake older SDF files to use this change.

SDF is **static geometry only**: moving casters need CSM for directional-light shadows or local shadow maps for Spot/Point lights. Only the base 3D layer is currently managed. Per-light `ShadowBias` offsets local SDF rays in voxel-size units; the global SDF normal bias controls the directional light.

### Validation

Run `node Lighting/AdvancedLighting3D/test-runtime.mjs`, `test-shadow-runtime.mjs` and `test-maintenance.mjs`
(use the same directory prefix for each command). `test-local-shadow-maps-webgl.mjs` checks moving,
hidden, deleted, disabled and animated casters, deferred updates, static caching, and point shadows.
`test-shadow-webgl.mjs` checks CSM/SDF output and restoration; `test-owned-depth-webgl.mjs` compares
native/owned spot output with bounded pixel differences. `test-vsm-webgl.mjs` and
`test-contact-shadows-webgl.mjs` cover filtering/contact pixels. `test-sampler-ladder.mjs` counts
linked regular and integer samplers and verifies the automatic 16-unit fallback. WebGL tests use
the repository's Three.js r185 and headless Chrome with SwiftShader. They require Chrome (or
`CHROME_PATH`), run separately from the user's browser/editor, and are not hardware GPU benchmarks.

Software-WebGL tests are not hardware performance measurements or a full GDevelop export test. Desktop/mobile GPU profiling and editor/export acceptance testing remain outstanding. No universal 60 FPS guarantee is made.

## 🚀 Quick Start Guide

1. **No scene manager to add.** The runtime installs itself when the scene loads. Optionally call `SetMaxLights` (64–512, default 256) if you expect more than 256 simultaneous lights.
2. **Add Light Behavior:** Add the **`ClusteredLight3D`** behavior to any 3D object (torches, lampposts, projectiles, or empty light anchors).
3. **Customize Properties:**
   - Set **Light Type:** `Point`, `Spot`, or `AreaCapsule`.
   - A Spot light attached to a Cube3D automatically places an unlit bulb decal over the cube's front (`+Z`) face. This is the exact face the cone points out of, and the decal is attached directly to the editor's Cube3D mesh so face-material refreshes cannot erase it.
   - An AreaCapsule is a two-sided tube along the object's local Z axis. Diffuse lighting and attenuation use the nearest point on the fixed tube; only its physically view-dependent specular reflection uses the Karis representative point.
   - Set **Color Temperature:** e.g. `2200K` for warm torch fire or `5500K` for cool halogen.
   - Set **Attenuation Radius:** e.g. `12.0` meters.
   - For animation, add **`Lightflickereffects`** to the same object. Its **Flicker Mode** setting includes `FireFlicker` for flame modulation.
4. **Trigger In Event Sheet:**
   - On spell cast: `ClusteredLight3D::SetIntensity(3.5)` and `ClusteredLight3D::SetRadius(25.0)`
   - On shooting: `Lightflickereffects::TriggerMuzzleFlash(duration: 0.05)`
   - Master brightness: `AdvancedLighting3D::SetGlobalIntensity(1.2)`

### Lightflickereffects and LightTweens

These are separate optional companions for **ClusteredLight3D**. Add either or both to the same object. Leave **Light behavior name** empty to connect to its first light, or enter a specific behavior name when it has multiple lights. Use one of each companion per light.

**Lightflickereffects** provides FireFlicker, FluorescentHum, SirenStrobe and PulseWave, with speed and variation. ApplyFlickerPreset configures Candle, Torch, Fluorescent, Alarm, Breathing or None. TriggerMuzzleFlash creates a decaying burst. PauseEffects, ResumeEffects and StopAllEffects affect only flicker and flashes.

**LightTweens** smoothly changes intensity, radius (metres), RGB color and temperature (Kelvin). Each action takes a target, **duration in seconds** (default 1), easing style and playback mode. Available styles: Linear, EaseIn, EaseOut, EaseInOut, CubicIn, CubicOut, CubicInOut, SineIn, SineOut, SineInOut and ExponentialInOut. Playback can be Once, Loop or PingPong.

For a half-second fade out, call LightTweens → TweenIntensity with target 0, duration 0.5, EaseOut, Once. For a breathing radius, use TweenRadius with your target radius, duration 2, SineInOut, PingPong.

Intensity and radius can tween together. Color and temperature replace each other. Restarting a channel begins at its current value; zero duration applies immediately. PauseTweens and ResumeTweens control only transitions. StopTween stops one channel or All at the current values. IsTweenPlaying, IsTweenFinished and TweenProgress expose status; finished remains true until restarted or stopped, so use Trigger once for a one-shot event.

Flicker modulates the tweened base intensity. Both behaviors work independently of their order on the object. Pauses are independent and survive behavior deactivation/reactivation. Destroying either companion leaves the other active. IsPaused and IsLightConnected are available on both. Animation runs in the game; the editor shows steady authored lighting.

**Extension API changes:** Original ClusteredLight3D flicker settings and events now belong to Lightflickereffects. Transition actions previously on Lightflickereffects now belong to LightTweens. Only the extension is updated; project files are not modified.

### Adding baked indirect light

5. **Define the probe volume.** Add a **Cube3D** to the scene, stretch it over the level with the 3D scale
   gizmo and add the **`LightProbeVolume3D`** behavior. The cube's bounds are the volume's bounds and
   the cube hides itself at runtime. Note that **Z is the height axis** in GDevelop, so the default
   grid is $16 \times 16 \times 4$.
6. **Attach receivers.** Add **`ReceiveLightProbes`** to your player, enemies and props. Receivers
   also keep receiving clustered dynamic lights and SDF shadows — all three share one shader.
7. **Bake probes.** Call `StartProbeBake()` once and poll `IsProbeBakeComplete()`. Export with
   `ExportProbeData` so shipping builds load the `.lpg.bin` directly instead of rebaking.

### Adding Signed Distance Field (SDF) Soft Shadows

8. **Define the shadow volume.** Add a **Cube3D** bounding the static level geometry and attach the
   **`SDFVolume3D`** behavior. Set dimensions like $64 \times 64 \times 32$ or $128 \times 128 \times 32$.
9. **Bake geometry.** Enable **`AutoBakeOnStart`** or call `StartSDFBake()`. The amortised Felzenszwalb
   algorithm calculates exact Euclidean distance fields across all static meshes. Export with `ExportSDFData`
   to save an `.sdf.bin` file and load it in production via `LoadSDFDataFromFile`.
10. **Enable shadow casting.** On any `ClusteredLight3D`, check **`CastShadows`** (true) and set
    **`SourceRadius`** (e.g. 5.0–20.0 for soft penumbra). The Three.js directional light automatically
    casts raymarched soft shadows across the distance field!

---

## ⚠️ Requirements and limits

| | |
| :--- | :--- |
| **WebGL2** | Required by all systems. `sampler3D` and `usampler3D` do not exist in GLSL ES 1.00, so there is no degraded mode. Check `IsSupported()` before your setup events. |
| **Lit standard materials** | Injection is applied to `MeshStandardMaterial` only. Objects set to material type **Basic** cannot receive clustered light, probe light, or SDF shadows — `MeshBasicMaterial` has no lighting at all. The extension warns once, naming the material. |
| **Units** | The clustered light `Radius`, `CapsuleLength` and `SourceRadius` are in **metres**; the runtime converts at 100 world units per metre. Probe/SDF bounds and offsets stay in raw GDevelop world units. |
| **SDF & Probe volumes per scene** | One active probe volume and one active SDF volume per scene. Overlapping multi-volume blending is not implemented. |
| **SDF Static Geometry** | The distance field is baked from static scene meshes. Dynamic skinned characters receive shadows from the static world; dynamic character self-shadowing is not evaluated in the static SDF volume. |
| **Scene editor** | Clustered lights **do** render live in the 3D scene editor via `gdjs.registerInGameEditorPostStepCallback`. Flicker and muzzle flashes are pinned to the configured intensity in the editor so authoring is against a steady light. |

---

## 🖊️ In the scene editor

Lights render live in GDevelop's **3D scene editor**, not just in Preview. That is not automatic:
the editor drives its own loop (`_updateObjectsForInGameEditor` → `gdjs.callbacksInGameEditorPostStep`
→ `render()`) and **never runs events**, so a behavior's `doStepPreEvents` and the scene's
post-events callbacks both stay silent there. The extension registers for that editor callback list
explicitly and runs the same broadphase from it.

Two consequences worth knowing while authoring:

- **Flicker and muzzle flashes do not animate in the editor.** Each light is drawn at its configured
  `Intensity`. Authoring against a pulsing light is worse than authoring against a steady one.
- **`Intensity` is live without a step.** The light's working intensity is seeded from the property
  at creation rather than defaulting to `1.0`, because nothing in the editor would ever update it.

## 📈 Measured CPU cost

The CPU broadphase, timed in the Node harness at a 4 m radius (16 x 9 x 24 grid, 1920x1080,
fov 45). Note the **default is 12 m**, not 4 — see the warning below the table:

| Active lights | Broadphase / frame |
| ---: | ---: |
| 0 | 0.21 ms |
| 1 | 0.58 ms |
| 16 | 1.21 ms |
| 64 | 1.24 ms |
| 256 | 1.83 ms |
| 500 | 1.70 ms |

Two things keep that flat. The per-cluster bins are typed arrays allocated once and reused —
they used to be 3,456 freshly allocated JS arrays every frame, which cost 0.84 ms before a
single light was considered. And a light is only tested against the tiles its screen-space
footprint actually covers, rather than all 144 tiles of every depth slice it spans.

**Radius is the performance knob — but reach comes first.** A light whose radius covers the whole
view lands in every cluster and defeats the clustering: 256 lights at 4 m cost 1.8 ms, the same 256
at 12 m cost 10.5 ms. It is tempting to make the default small for that reason. Don't: attenuation
reaches **exactly zero** at the radius, so a surface past it is not dim, it is *unlit*, and a 4 m
default turns a stock scene black the moment anything sits more than 400 units from the light.
The default is 12 m (1200 units) because that lights an ordinary scene. Lower it per-light once you
have something on screen and `CPUBroadphaseTimeMs()` says you need to.

*(GPU cost is not measured here — nothing has been profiled in GDevelop yet.)*

---

## ❌ Architectural boundaries

| Feature | Status |
| :--- | :--- |
| **Dynamic character shadow casters** | SDF volumes represent static world geometry. Dynamic skinned characters do not write into the static SDF volume; they receive shadows cast by the world. |
| **Projective Decals** | Planned in a dedicated decoupled package (`ClusteredDetail`), not part of lighting. |
| **Configurable cluster grid** | `ClusterGridX/Y/Z` are compile-time constants (16 × 9 × 24). |
| **Multiple layers** | The cluster broadphase reads the camera and scene from the base layer (`""`) only. Lights, probes, and SDF volumes on other layers are not handled. |

Everything else in this document is wired end to end and covered by the test suite.

---

## 🔗 Shader hook ownership

`material.onBeforeCompile` is **one function property, not a list** — two systems that both assign it
do not compose, and the loser's shader edits vanish with no error.

This extension therefore does not assign it. `ShaderChain.runtime.js` owns the hook, and the
clustered-lighting, probe and SDF-shadow injection registers into it as a band-100 (BASE SHADING)
injector. The chain is embedded ahead of this runtime by `build-extension.mjs`, so the extension is
still a single self-contained import and works with MaterialMaster **not** installed.

- The same `ShaderChain.runtime.js` ships inside Material 3D. The two copies negotiate by
  `CHAIN_VERSION` at load, so either install order and either extension alone behave identically.
- `customProgramCacheKey` is now composed by the chain: this extension's fragment appears as
  `advlight3d:GD_ADVLIGHT3D_V8|…` inside a larger key rather than owning the whole string.
- `ensureAll()` runs on the post-events tick. A runtime that swaps in a fresh material discards the
  hook silently; this re-patches it on the next frame.
- The build refuses to compile if this runtime assigns `onBeforeCompile` directly.

---

## 📚 Documentation Index

- [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md) — Historical design and mathematics. Contains unimplemented proposals; use the API reference and built extension for the current feature set.
- [API_REFERENCE.md](API_REFERENCE.md) — Complete specification of Manager and Object Properties, Actions, Conditions, Expressions, Presets, and Color Temperature constants.
