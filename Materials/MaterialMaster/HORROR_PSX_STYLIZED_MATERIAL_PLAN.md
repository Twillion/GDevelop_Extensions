# Horror, PSX, and stylized Material 3D sub-extensions: revised execution plan

## Goal and scope

Add ten focused behaviors under `sub_extensions/` that work with `Material3DCore` and in the suite's supported standalone mode. Each behavior must target exact mesh/material slots, preserve authored GLB materials, share the single `ShaderChain` compile hook, and release only resources it owns. This plan is a delivery sequence, not a promise that every effect is feasible through one shader chunk.

The original plan's inventory was ten behaviors, but its band diagram also included the existing `MaterialPosterize3D`, making the diagram appear to list eleven new ones. `MaterialRetroPSX3D`, `MaterialPosterize3D`, and `MaterialBRDF3D` already cover some of the proposed territory. Keep the new behaviors only where they add a distinct control or workflow.

## Phase 0: establish the integration contract

Before building effects, make a compact shader integration fixture with a Standard/Physical material, a shared material on two objects, a multi-slot GLB-style mesh, and a material-replacement path. Verify the current suite test still passes. Record the supported Three.js/GDevelop preview versions and use the actual shader sources from that target version; the Node stub cannot validate GLSL compilation.

For each new behavior, use the conventions in `SUB_EXTENSION_API.md`:

- Register a stable, globally unique injector ID once at runtime load; keep it registered while any behavior instance may be active. Deactivate per material during teardown by clearing that instance's state. Do not globally unregister on each object's `onDestroy`.
- Register a contributor per behavior instance. Use `resolveBehaviorTargets`, the four standard targeting properties, and `ensureIsolatedMaterial` before changing a shared material in standalone mode. In Core mode, reattach on controller generation changes and material replacement.
- Install `ShaderChain` on each new isolated/rebuilt material. Keep shader-affecting state on direct material properties, since Three.js cloning drops compile hooks and custom properties. Use unique uniform/varying/helper names per injector.
- Keep the `key(mat)` stable for uniform-only changes; change it and request a shader rebuild only when generated source, material defines, or active injector layout changes. Treat initial attachment, enabling/disabling, adding maps, transparency/depth flags, and map replacement as possible recompilation points. "Zero per-frame recompilation" is the requirement; "zero recompilation" is not.
- Before replacing a chunk anchor, assert that the expected source exists. After a complex replacement, assert that the intended code landed. Throw a diagnostic error on failure so `injectedIds` does not claim a successful effect. Test both registration orders where two injectors touch one chunk.
- Restore only owned material properties and texture references. Use the controller's texture ownership helpers where possible; do not dispose authored GLB maps or another behavior's texture clone. On root change and destroy, detach and clear references. Reuse or uninstall chain hooks according to whether other injectors remain active on that material.
- Expose event setters/expressions for the principal controls, validate numeric ranges and resource names, and include an `Enabled` control. Use the existing build-script pattern to emit editor-ready JSON and runtime code.

ShaderChain order is injector execution order, not proof of final GLSL execution order. Two effects can have different bands and still replace the same `map_fragment` or `dithering_fragment` anchor. Assign numbers only after examining every anchor and defining the desired combined appearance.

### Shared implementation choices

1. **Texture resources:** Reuse the resource-loading pattern in `MaterialTextureMaps3D`. Decide behavior when a resource is absent, loading, or changed at runtime; show a useful state/error instead of silently sampling null. Prefer a procedural fallback for optional maps. Set color space/filter/wrap according to the map's meaning, and account for UV transforms and authored maps.
2. **Coordinate space:** Declare whether an effect uses object, world, view, screen, or existing map UV coordinates. Test nonuniform scale, animation, rotation, normal maps, double-sided faces, and model material arrays.
3. **Render flags:** Decide transparency, alpha test, depth write, tone mapping, and shadow/depth pass behavior before implementing dissolve or hologram. A fragment `discard` in the color pass alone does not make shadows match the visible shape.
4. **Feature switches:** Prefer uniforms and a fixed GLSL path when inexpensive. Use source variants only when a feature truly needs a different shader layout; document the one-time recompile.
5. **Performance:** Track compiled program variants, texture/clone count, and relative GPU cost at 1, 20, and 100 objects on a fixed demo scene. A single draw call per mesh is the aim; triplanar and layered effects still add texture fetches and shader work.

## Delivery order and behavior specifications

Each row is a vertical slice: ship the smallest useful effect, its editor actions, suite tests, real WebGL compile test, and a preview scene before starting its optional additions. The bands below are provisional and must be checked against existing anchors.

| Order | Behavior | First shippable version | Follow-up / gate | Main composition concern |
| --- | --- | --- | --- | --- |
| 1 | `MaterialEmissivePulse3D` | Sine and heartbeat waveforms; tint, frequency, min/max intensity via uniforms | Flicker and strobe with frame-rate-independent timing | Combine with emissive maps, Wetness, and RimGlow without overwriting `totalEmissiveRadiance` |
| 2 | `MaterialRimGlow3D` | Additive Fresnel emission with color, intensity, power | Optional pulse driven by the pulse behavior or a shared waveform helper; avoid two independent pulse settings | Use actual view-space normal/view direction, including transformed/normal-mapped faces; additive HDR output does not guarantee bloom unless bloom is configured |
| 3 | `MaterialDissolve3D` | Procedural object-space noise, threshold, width, emissive edge, deterministic seed | Optional noise resource, burn preset, matching depth/shadow treatment | `discard` placement, opaque/alpha flags, double-sided meshes, transparent textures, and shadow mismatch |
| 4 | `MaterialDistortion3D` | Animated albedo UV distortion with sine/ripple, amplitude, scale, speed | Vertex breathing only after normals, bounds/culling, motion, and PSX vertex snap are tested | RetroPSX replaces `map_fragment`; UV animation and triplanar also own texture coordinates. Define whether distorted UVs feed those samplers or explicitly mark a combination unsupported |
| 5 | `MaterialMatcap3D` | Required matcap resource, replace/multiply blend, strength | Additive blend if visually useful | Compute matcap coordinates from a view-space normal and view vector; do not claim zero scene-light *rendering cost*. Test normal maps, tone mapping, and Physical material lighting |
| 6 | `MaterialDamage3D` | Procedural threshold mask, damage color, amount, roughness offset | Authored mask/detail resources and named presets after loader/ownership tests | A `DamageType` label alone cannot create blood/rust/crack textures. Agree on layering order with Patterns, TextureMaps, and Wetness |
| 7 | `MaterialTriplanar3D` | One albedo map, object-space projection, tile scale, blend sharpness | World-space mode, normals/roughness projection only after texture cost and tangent handling are measured | RetroPSX and Distortion replace `map_fragment`; UV animation is inapplicable to triplanar unless redefined as projection transform |
| 8 | `MaterialHologram3D` | Scanlines, tint, flicker, edge fade, explicit alpha/depth policy | Chromatic fringe only if a second render/sample path is designed and budgeted | Posterize and RetroPSX both modify final color; transparent sorting, shadows, depth write, and opaque-source alpha need visual tests |
| 9 | `MaterialToonRamp3D` | Mathematical stepped diffuse lighting on lit Standard/Physical materials | Ramp texture and hard specular after lighting interception is proven | Existing BRDF has a toon mode and Posterize bands final RGB. Prototype to show this behavior adds controllable per-light bands; otherwise extend BRDF instead of adding a duplicate extension |
| 10 | `MaterialSubsurface3D` | Explicitly labelled *approximate* wrapped diffuse/backlight tint on lit materials | True per-light transmission only after a separate light-loop shader prototype succeeds | Existing BRDF owns `lights_physical_pars_fragment` and includes wrap/half-Lambert. Validate light directions and BRDF coexistence; never describe the approximation as physical subsurface scattering |

The sequence starts with emission because it avoids the high-risk UV, shadow, and light-loop rewrites while proving the lifecycle and composition contract. Dissolve follows once teardown and shadow behavior are understood. The last two have a **go/no-go prototype**: if they duplicate BRDF or require invasive Three.js chunk rewrites that cannot compose reliably, add their controls to `MaterialBRDF3D` or postpone them rather than forcing a new behavior.

### First-version editor controls

All ten use `Enabled` (default true) and the suite's four targeting properties. These are proposed defaults for the first shippable versions; the preview scene should confirm their useful visual range before JSON is finalized. Color values use the suite's `R;G;B` convention, and runtime getters must clamp or reject non-finite input.

| Behavior | Initial controls and defaults |
| --- | --- |
| EmissivePulse | `Waveform` Sine/Heartbeat (Sine), `Frequency` 1.5 Hz (>0), `MinIntensity` 0.1, `MaxIntensity` 3.0 (max >= min), `ColorTint` `255;255;255` |
| RimGlow | `GlowColor` `180;20;255`, `Intensity` 2 (0-10), `Power` 3 (0.5-10). Use additive emission initially; defer other blend modes and the separate pulsing toggle. |
| Dissolve | `Threshold` 0 (0-1), `EdgeWidth` 0.05 (0.001-0.2), `EdgeColor` `255;80;10`, `EdgeGlow` 5 (>=0), `NoiseScale` 12 (>0), `Seed` 0. Optional `NoiseTexture` follows only after the loader works. |
| Distortion | `DistortionType` SineWave/Ripple (SineWave), `Speed` 2, `UvScaleX/Y` 10/10 (>0), `Amplitude` 0.03 (>=0). `DisplaceVertices` and `DisplacementHeight` belong to the gated follow-up. |
| Matcap | `MatcapTexture` required resource, `BlendMode` Replace/Multiply (Replace), `Strength` 1 (0-1). Report a missing resource rather than modifying the material. |
| Damage | `DamageAmount` 0 (0-1), `DamageColor` `130;20;20`, `RoughnessOffset` 0.3 (-1 to 1), `MaskScale` 1 (>0). Defer `DamageType` until presets have distinct shader/texture recipes. |
| Triplanar | `TextureMap` required resource, `TileScale` 1 (>0), `BlendSharpness` 4 (1-16). Object space is the initial coordinate mode; `WorldSpace` follows after scale tests. |
| Hologram | `Color` `0;255;180`, `ScanlineDensity` 8 (>0), `ScanlineSpeed` 3, `FlickerRate` 4 (>=0), `FresnelAlpha` true. Alpha/depth behavior must be described in the editor. |
| ToonRamp | `Steps` 3 (2-8), `ShadowSmoothness` 0.02 (0-0.5). Defer `SpecularToon` and `RampTexture` until the diffuse prototype proves independent value. |
| Subsurface | `SubsurfaceColor` `255;80;40`, `ScatteringStrength` 0.7 (0-1), `WrapFactor` 0.4 (0-1), `TransmissionPower` 2 (>0). Label the first version as an approximation. |

### Corrected shader placement notes

- EmissivePulse and RimGlow belong in lighting add-ons (600-799), but their exact anchor must be chosen from the compiled Standard/Physical shader. The `emissivemap_fragment` include is a useful hook only if `totalEmissiveRadiance` exists at that point and their additions occur before final emission is written.
- Dissolve belongs before final output, where `discard` applies to the color pass and edge emission can be added before tone mapping. `color_fragment` and `alphatest_fragment` are candidates, not interchangeable promises.
- Distortion and Triplanar belong to UV/map sampling work (200-399); Damage belongs to surface input work (400-599). All three can touch `map_fragment`, so numeric bands alone cannot resolve that collision.
- Matcap is a surface/lighting replacement mode, not merely a UV synthesis effect. Its blend must be specified relative to lit albedo and emission before assigning a band.
- Subsurface is a lighting add-on (600-799), not surface masking (400-599). ToonRamp competes with the base BRDF stage (100-199); they need an explicit precedence or mutual-exclusion rule.
- Hologram final output belongs after the intended color treatment, but `dithering_fragment` is already modified by RetroPSX and Posterize. Verify exact output order and avoid using order `850`, which Posterize already owns.

## Milestones and exit gates

### Milestone A: emission and dissolve (1-3)

Release Pulse, RimGlow, and Dissolve individually. Show a lit GLB, an emissive-map GLB, and a transparent-texture GLB. With Core + Posterize + RetroPSX where applicable, all expected injector IDs must land and the real WebGL shader must compile. Dissolve must have a documented shadow policy; if shadow parity is deferred, the editor description must state it clearly.

### Milestone B: coordinate and surface effects (4-7)

Release Distortion, Matcap, Damage, and Triplanar individually. A composition matrix must show supported pairings and deterministic results for RetroPSX, Animated, Patterns, TextureMaps, and Wetness. Resource changes and targeting changes must restore previous mesh slots without touching another instance. Vertex distortion and multi-map triplanar projection are optional until the first versions pass.

### Milestone C: advanced appearance prototypes (8-10)

Release Hologram after alpha/depth/shadow tests. Prototype ToonRamp and Subsurface against current BRDF and Three.js chunks before committing to their independent JSON/build pipelines. Their acceptance includes visible difference from existing BRDF/Posterize controls and successful mixed-light scenes, not just a compiled shader.

## Validation for every behavior

1. **Build and metadata:** Run its `build-extension.mjs`; parse generated JSON; check runtime inclusion, behavior/property/action names, unique namespace and injector ID, icon, and expected targeting/Enabled defaults.
2. **Node suite:** Extend `test-material-suite.mjs` with one meaningful behavior test for targeting, isolation, generation rebuild, uniform-only updates (no `needsUpdate`), source-layout changes (one rebuild), and teardown. The suite's stub does not prove GLSL correctness.
3. **Actual shader compile:** Use a headless WebGL/Three.js fixture or GDevelop preview with the target Three.js version. Compile Standard and Physical variants with/without authored maps. Capture console shader errors and check the emitted shader contains each expected code path. For lit-only features, test that Basic material is rejected with a clear diagnostic.
4. **Composition:** Test a few high-risk pairings, not every mathematical combination: Pulse + RimGlow + Posterize; Dissolve + alpha map + shadow; Distortion + RetroPSX + Animated; Triplanar + TextureMaps + Patterns; ToonRamp/Subsurface + BRDF; Hologram + Posterize + RetroPSX. Verify both load orders if both replace a chunk.
5. **Lifecycle and cost:** Attach/detach repeatedly, swap Core material class, change targets, replace a GLB material, then destroy the object. Assert original material/map references and render flags return, owned clones are released, shader-chain tracking does not grow across scene teardown, and program count remains stable while uniforms animate. Record GPU timing/draw calls for a fixed scene, especially for triplanar and layered damage.

An effect is complete only when its JSON and runtime build, suite test, compiled shader, preview scene, documentation, and cleanup tests pass. If a combination is unsupported, describe the exact pairing and visible consequence in the behavior documentation and editor description.

## Immediate next step

Implement the Phase 0 compile/composition fixture, then build `MaterialEmissivePulse3D` as the reference sub-extension. Use its final lifecycle, uniform, resource, and validation pattern for the remaining behaviors. Revisit the provisional order/bands after each shipped slice rather than reserving all ten numbers in advance.
