# AdvancedLighting3D — Optimization and Usability Plan

**Status:** in progress; compatibility/caching corrections updated 2026-11-24.
**Scope:** improve the existing functional `AdvancedLighting3D` features. In 4.3.0 the user
authorized removal of unfinished controls: volumetric fog runtime settings/setters and the empty
clustered-light visualizer action. The working probe visualizer remains supported.

This is the consolidated follow-up to:

- `USABILITY_PLAN.md`;
- `DEMAND_DRIVEN_SHADOWS_PLAN.md`;
- `LOCAL_SHADOW_MAPS_PLAN.md`;
- `docs/RENDERER-MODERNIZATION-PLAN.md`.

In 4.4.0 the useful SimpleAdvancedLighting3D object interface was merged into this extension
and the separate renderer was retired. This plan keeps clustered lights, AreaCapsule lights, Kelvin and IES,
flicker and tweens, local PCF/VSM shadow maps, contact shadows, CSM, SDF shadows, light probes,
binary bake files, diagnostics, and expert controls.

Implemented in the first tranche:

- local shadow-map samplers arm only after a compatible shadow-casting light requests them;
- arming stays stable for the scene lifetime to avoid repeated shader churn;
- sampler-pressure scanning and material discovery share one maintenance traversal;
- the actual frame callback shares that traversal with material discovery, removing the second
  material walk; it keeps safety checks per frame to detect external material and light changes;
- local-shadow candidate, chosen, and dirty arrays are reused;
- movement tracking ignores meshes that cannot cast, and scenes with no eligible local lights skip
  caster traversal and slot allocation entirely;
- the light-scaling benchmark uses the current `Auto` ownership mode and fails if its expected maps
  are not actually active.

The earlier ten-frame maintenance claim described an isolated helper benchmark rather than the
actual frame callback. The helper throttle has been removed. `test-budget-scan-cost.mjs` now times
the real callback; `test-maintenance.mjs` checks the shared traversal and same-frame material swaps.
Local-map invalidation now covers departed/hidden/deleted casters, inherited scale, bone/morph
animation and pending cadence updates. Sampler accounting includes r185 DFG/transmission textures;
linked-program tests count unsigned integer cluster samplers. CSM teardown honors denied budgets.

Still planned: phase-specific timing, dirty texture uploads, CSM demand/cadence, SDF shadow
selection, usability presets, diagnostics expansion, and runtime modularization.

The objective is not to make the advanced renderer look simple by hiding unexplained behavior. It
is to make the default path approachable, make the expert path observable, and remove avoidable
steady-state CPU, GPU, memory, and shader-compilation work.

---

## 1. Non-negotiable constraints

1. Do not remove a currently implemented lighting or shadow feature.
2. Do not silently change existing project behavior through a new preset.
3. Keep `AdvancedLighting3D` independently importable without MaterialMaster.
4. Continue using the shared versioned ShaderChain; never assign material shader callbacks
   directly.
5. Validate the installed GDevelop 5.6.287 / Three r185 runtime, preserve existing authored-light
   `PI` brightness scaling, the mirrored scene Y axis, and +Z as world up.
6. Keep the extension inside the renderer-modernization targets:
   - integrated GPU as the hardware floor;
   - 1280x720 and 1920x1080 measurements;
   - 16.6 ms total frame target;
   - no more than 128 MB of combined renderer targets and volume textures;
   - median and p95 after warmup;
   - GPU time reported only when a valid GPU timer produced it.
7. Existing public expert controls remain available. Presets and mobility sit above them rather
   than deleting them.
8. Node source assertions do not satisfy a shader or visual acceptance gate. Linked WebGL tests and
   real GDevelop preview/export checks remain mandatory.

---

## 2. Outcome

After this plan:

- a basic user chooses a quality preset, adds lights, and states what can move;
- an expert can still force SDF, ShadowMap, PCF, VSM, CSM, contact shadows, map sizes, biases, and
  bake settings;
- an unchanged scene performs no repeated material discovery, sampler-pressure scan, cluster
  rebuild, cluster upload, or cached shadow-map render;
- local shadow samplers are absent until a compatible light actually requests them;
- CSM maps are absent until a Sun and a real caster/receiver demand them;
- performance expressions measure the phase named by the expression;
- every automatic fallback has a stable reason code and effective-setting report;
- documentation, extension metadata, defaults, reason codes, and memory arithmetic are generated
  or checked from the same source of truth;
- performance claims identify hardware, resolution, scene, radius/overlap, shadow configuration,
  timing method, median, and p95.

---

## 3. Immediate correctness and evidence repairs

Complete these before using existing measurements to make design decisions.

### 3.1 Repair the scaling benchmark

`bench-light-scaling.mjs` still requests the deleted `Maps` shadow mode. The current runtime accepts
only `Auto`, `Native`, and `Off`, so its shadow rows currently report zero mapped lights while the
script exits successfully.

Required changes:

- request `Auto` ownership and set per-light techniques explicitly;
- assert the expected mapped-light count before timing;
- fail the run if a measured feature is inactive;
- print the effective texture and memory budget verdict;
- separate direct-light, static-map, dirty-PCF, dirty-VSM, CSM, contact, SDF, and probe cases;
- never place SwiftShader and hardware timings in the same performance column.

### 3.2 Correct documentation drift

`API_REFERENCE.md` still describes the retired `CSM/SDF/Hybrid` mode enum, says there is no manager,
and lists old light defaults. Generate its public tables from `build-extension.mjs` metadata.

Correct at minimum:

- ownership modes and Sun-shadow methods;
- current light defaults;
- current manager behavior and its properties;
- current ShadowBias range/encoding behavior;
- validation command paths after the `3D/` reorganization;
- the clustered-buffer memory description;
- contact-shadow wording: sampler and prepass counts are shared, but the march runs inside the
  per-light fragment loop and its shader cost can grow with cluster light count.

### 3.3 Make tests reject inert configurations

Every performance or visual test must assert that its target feature is active before examining
pixels or time. Examples:

- CSM count and readiness;
- mapped local-light count and map-written state;
- SDF define plus baked volume;
- contact define plus successfully rendered depth target;
- probe receiver define plus bound day/night textures;
- actual linked-program sampler count;
- requested versus actual framebuffer sample count where MSAA is involved.

**Exit:** no benchmark can pass while measuring an inactive feature, and generated documentation
matches the extension JSON.

---

## 4. Phase-level instrumentation

The current `CPUBroadphaseTimeMs` begins before sampler-budget refresh, depth prepass, CSM, material
maintenance, and binning, so it is not purely a broadphase measurement.

Replace the single ambiguous bucket with:

- `CPUSamplerBudgetMs()`
- `CPUMaterialMaintenanceMs()`
- `CPUClusterBuildMs()`
- `CPUShadowSelectionMs()`
- `CPUShadowSubmissionMs()`
- `CPUUniformSyncMs()`
- `CPUProbeBakeStepMs()`
- `CPUSDFBakeStepMs()`
- `CPUTotalLightingTickMs()`
- `BytesUploadedThisFrame()`
- `ClusterRebuiltThisFrame()`
- `MaterialScanRanThisFrame()`
- `ShadowRecompileCount()`
- `EstimatedLightingVRAMBytes()`
- `EstimatedShadowVRAMBytes()`
- `EstimatedTotalExtensionVRAMBytes()`
- `GPUTimingMethod()`

Keep `CPUBroadphaseTimeMs()` temporarily as a deprecated alias only if compatibility requires it.
Its description must state exactly which replacement it maps to.

GPU timing:

1. Use `EXT_disjoint_timer_query_webgl2` when available.
2. Reject disjoint samples.
3. Time separable extension-owned passes where possible: CSM depth, owned local depth, VSM blur,
   and contact prepass.
4. Clustered fragment lighting is measured through an otherwise-identical on/off render.
5. If timer queries are unavailable, report GPU timing as unavailable. CPU wall-clock toggle
   measurements may be recorded separately but cannot pass a GPU budget.

**Exit:** each metric has asserted timer boundaries and no UI description calls combined tick work
“broadphase.”

---

## 5. Replace per-frame scene traversal with registries and dirty versions

Three repeated scans are currently the largest obvious CPU slope: material/sampler discovery,
material hooking, and moved-caster collection.

### 5.1 Material registry

- Scan the scene once after the first settled step.
- Register materials immediately when known behavior renderer roots are created or refreshed.
- Reuse ShaderChain's tracked-material repair for replacements.
- Maintain reference counts because materials are shared.
- Incrementally track the maximum fragment-map pressure across registered Standard/Physical
  materials.
- Expose `RefreshLightingMaterials()` for arbitrary runtime construction.
- Keep a fallback discovery scan no more frequently than every 60 frames until every relevant
  GDevelop creation/replacement path has an event-driven hook.
- Time fallback scans separately.

Do not traverse hundreds or thousands of unchanged meshes every frame merely to rediscover the same
material objects.

### 5.2 Native-light registry or low-frequency audit

Texture admission also depends on external native shadow-casting lights and the visible Sun.

- Observe known GDevelop light lifecycle paths where possible.
- Otherwise audit native light pressure with the same low-frequency/material-dirty scan.
- Recompute the sampler permutation only when the maximum material pressure, native shadow count,
  feature demand, or hardware limit changes.
- Batch source-affecting changes into one material-recompile transaction.

### 5.3 Caster registry

- Maintain registered caster roots and cached bounds.
- Store numeric matrix snapshots; do not build string keys with `toFixed()` and `join()`.
- A behavior step or explicit registration marks only that caster dirty.
- Check moved registered casters against affected local-light cones/spheres.
- A conservative low-frequency scene audit may cover unregistered authored `castShadow` meshes,
  but it is not the steady-state movement detector.
- The manual hide/show traversal used by an owned depth render may remain initially, because it runs
  only when a map is actually dirty. It must not run on cached frames.

### 5.4 Scene version counters

Scene state keeps independent monotonically increasing versions:

```text
materialVersion
nativeLightVersion
casterVersion
lightSpatialVersion
lightDataVersion
cameraProjectionVersion
cameraTransformVersion
featureDemandVersion
qualityVersion
```

Each subsystem records the last version it consumed. This makes “nothing changed” an O(1) decision
instead of a full-scene proof performed every frame.

**Exit:** at 2,000 static meshes, frames between fallback audits spend no more than 0.10 ms median
in material/caster maintenance on the reference floor hardware.

---

## 6. Dirty-driven cluster construction and uploads

The current cluster math is good; retain projected tile bounds, logarithmic slices, typed-array
bins, finite-cone refinement, and cached cluster AABBs. Optimize when it runs and what it uploads.

### 6.1 Split dirty domains

- Camera transform, light transform/radius/type/cone, registration, or active-state changes rebuild
  cluster membership.
- Colour, temperature, emissive boost, intensity, IES selection, source radius, and bias update light
  records without rebuilding cluster membership unless they also cross enabled/disabled state.
- Shadow-slot changes patch only the shadow-code field for affected packed lights.
- An unchanged camera and light set performs no cluster-header or index upload.

### 6.2 Compact index storage

- Track the actual flattened index count.
- Grow the index texture by power-of-two row capacity when required.
- Do not upload the fixed theoretical 221,184-entry capacity when a scene uses a small fraction.
- Do not shrink during play; shrink only on scene reset or an explicit memory-compaction action.
- Report actual upload bytes.

### 6.3 Remove frame-loop allocation

- Reuse local-shadow candidate/chosen/dirty arrays.
- Reuse Kelvin/RGB output storage rather than returning a new array per light.
- Reuse CSM vectors, matrices, corner arrays, and range records.
- Avoid `Math.pow(x, 2)` in distance comparators; use multiplication.
- Do not create a new typed-array subview and comparator closure for every populated cluster.
- Preserve deterministic tie-breaking.

### 6.4 SDF ordering

Sorting every populated cluster by distance is justified only while an SDF shadow budget needs the
nearest shadow candidates.

- Use a bounded partial selection for the first `MaxShadowedLights` rather than a full sort of up to
  64 entries.
- Skip ordering entirely when the SDF is unavailable, unbaked, disabled by budget, or the shadowed
  count is zero.
- Assert identical selected candidates against the current full sort.

**Exit:** static camera/lights settle to zero rebuild/upload; moving-camera results remain pixel- and
cluster-equivalent to the current implementation.

---

## 7. Demand-driven shadow arming

Implement the unfinished demand-gating portions of `DEMAND_DRIVEN_SHADOWS_PLAN.md` without removing
expert technique controls.

### 7.1 Local maps

Arm `AL_LOCAL_SHADOW_MAPS` only if at least one active compatible Spot/Point light:

- has `CastShadows` enabled;
- allows `Auto` or `ShadowMap`;
- belongs to an extension-owned scene;
- can fit the sampler and memory verdict.

AreaCapsule, `SDF`, and `None` lights do not arm local maps.

Authored demand is scanned before the first visible frame. Dynamic demand may arm once later. Once
armed, keep the permutation latched for the scene to avoid compile/decompile oscillation. Record a
late arming event in `ShadowRecompileCount()` and batch it into one recompile.

### 7.2 CSM

Arm CSM only when all are present:

- shadow ownership `Auto`;
- Sun method `Cascades`;
- a visible positive-intensity native directional Sun;
- at least one effective caster and receiver;
- sampler and memory budget admission.

A Sun with no shadow geometry allocates no cascade targets and compiles no cascade samplers.

### 7.3 SDF, probes, and contact

- SDF remains armed only by a valid baked/loaded volume and selected use.
- Probe samplers remain armed only by registered receivers and a valid volume.
- Contact shadows arm only when explicitly enabled and their depth prepass succeeds.
- A feature rejected by the budget must not leave declared-but-unused samplers in the shader.

### 7.4 Preload control

Add manager property:

`Preload shadow systems = Automatic | Local maps | CSM | All`

`Automatic` is the default. Preloading is for games that dynamically spawn their first shadow
system during gameplay and prefer to compile during loading. It affects allocation/compilation, not
which lights are allowed to cast.

**Exit:** a probe-only, SDF-only, AreaCapsule-only, or non-shadowed-light scene compiles no local-map
block; a Sun-only scene with no caster allocates no cascades.

---

## 8. Shadow performance improvements

### 8.1 CSM allocation and reuse

- Reuse all fitting vectors, matrices, frustum corners, and range records.
- Separate cascade fitting from cascade rendering metrics.
- Do not allocate approximately 48 MB of default cascade colour targets until demand is confirmed.
- Include depth attachments in the VRAM estimate.
- Re-render cascades when the camera/light/caster state invalidates them, not solely because a tick
  occurred.
- A moving camera normally invalidates fitting, but a stationary camera and static casters must
  settle to zero cascade renders.
- Consider staggered far-cascade updates only after a visual temporal test establishes an acceptable
  error. Near cascades remain current.

### 8.2 Local shadow backend

- Keep Native and Owned while Owned equivalence remains under evaluation.
- Close the current Owned/Native image-equivalence investigation with full-frame image metrics, not
  only dark-region centroids.
- If Owned reaches the agreed tolerance on all scenes, make it the preset default for Spot lights.
- Point lights remain Native until an owned radial-distance shader passes matching tests.
- Prevent Spot/Point slot-type swaps from producing unbounded program churn; use a fixed admitted
  split or a fully owned Point implementation.

### 8.3 Map cache and scheduling

Retain and test:

- finite-cone invalidation;
- first render never throttled;
- face-weighted update budgets;
- visible-size priority;
- bounded starvation;
- off-screen slot release;
- per-light Static promises;
- VSM allocation only for VSM slots;
- VSM blur only on dirty VSM maps.

Add cache hit/miss counters and reasons so a map that unexpectedly updates every frame is
diagnosable.

### 8.4 Contact shadows

Contact shadows have one shared depth target and prepass, but their march executes per clustered
light per fragment.

- Add a separate `Max contact-shadowed lights per cluster` budget.
- Order eligible contact lights by the same bounded nearest/coverage selection used by other shadow
  work.
- Do not march contact shadows for all 64 cluster lights by default.
- Measure depth-prepass GPU time separately from fragment-march overhead.
- Consider half resolution only if visual tests show contact stability remains acceptable.

### 8.5 SDF shadows

- Keep the current maximum march-step control explicit in presets.
- Measure Sun and local SDF paths separately.
- Record average and p95 steps if a debug atomic/counter approach is practical; otherwise use
  controlled distance-field scenes and fixed maximum-step sweeps.
- Keep static-geometry limitations and volume-quality refusals visible through the status
  evaluator.

---

## 9. Usability model

The full extension keeps expert controls, but users answer simpler questions first.

### 9.1 Lighting quality presets

Add manager property:

`Lighting quality = Low | Medium | High | Ultra | Custom`

Strict semantics:

- named presets ignore serialized detail values and compute all effective budgets;
- Custom uses the individual fields;
- `Copy preset to Custom` copies effective values before editing;
- the status report prints selected preset, effective values, and any hardware downgrade;
- preset values are hypotheses until measured on the modernization hardware matrix.

Presets control defaults for:

- active light cap and lights per cluster;
- local map slots, size, filter, and update budget;
- CSM cascade count, resolution, distance, and update policy;
- contact steps and per-cluster contact-light cap;
- SDF local-light cap and maximum march steps;
- probe update/bake defaults where applicable.

Per-light and Custom expert overrides remain available.

### 9.2 Mobility

Add intent above `ShadowTechnique`:

- light mobility: `Static | Movable`;
- caster mobility: `Static | Movable` on a small companion behavior or equivalent registered
  object metadata.

The availability-aware resolver chooses:

```text
static represented caster + valid SDF + policy permits SDF -> SDF
otherwise admitted shadow map                         -> ShadowMap
otherwise                                             -> unshadowed with stable reason
```

`ShadowTechnique` remains an Advanced override for profiling or art direction. `Auto` follows the
mobility/availability resolver.

### 9.3 Stable status evaluator

Extend the shipped evaluator rather than creating a second policy implementation.

It must expose:

- selected and effective technique;
- quality preset and hardware downgrade;
- sampler and memory verdict;
- arming state;
- slot ownership;
- caster and receiver availability;
- map readiness and last invalidation reason;
- SDF volume readiness and representation status;
- CSM readiness;
- contact eligibility.

Codes are stable API. Messages are readable and may evolve. The evaluator drives renderer choice,
conditions, expressions, reports, and startup warnings.

### 9.4 Progressive documentation

README order:

1. one-light quick start;
2. quality preset choice;
3. mobility in content language;
4. “Why is there no shadow?” using `ExplainShadows`;
5. Point/Spot/AreaCapsule distinctions;
6. probes and SDF workflow;
7. expert shadow methods and budgets;
8. architecture and shader interface.

Do not require the API reference to discover necessary setup.

---

## 10. Modularize without changing the shipped artifact

The 7,000-plus-line runtime should be developed as modules and bundled into the existing single
extension runtime:

```text
src/
  shared/constants.js
  shared/math.js
  shared/resources.js
  scene/state.js
  scene/registries.js
  cluster/builder.js
  cluster/gpu-data.js
  shader/injector.js
  shadows/status.js
  shadows/budget.js
  shadows/local-native.js
  shadows/local-owned.js
  shadows/vsm.js
  shadows/contact.js
  shadows/csm.js
  sdf/volume.js
  sdf/bake.js
  probes/volume.js
  probes/bake.js
  animation/flicker.js
  animation/tweens.js
  diagnostics.js
  runtime.js
```

Requirements:

- deterministic bundle order;
- one public namespace and one scene tick;
- no runtime module loader required in an exported game;
- JSDoc types for all cross-module records;
- one named packing contract shared by CPU comments, shader decode, and tests;
- no behavior change merely from moving code;
- golden JSON/build comparison before and after the split;
- existing test suites pass after each extracted subsystem.

Do this after measurement and dirty-version work is specified, so the module boundaries follow the
actual state dependencies rather than the current file's historical sections.

---

## 11. Acceptance matrix

### 11.1 CPU

On the integrated reference floor:

| Case | Gate |
| --- | --- |
| 2,000 static meshes between audits | material/caster maintenance median <= 0.10 ms |
| Static camera and static lights after warmup | no cluster rebuild and no cluster/index upload |
| 256 lights, 4 m radius | no slower than current measured implementation |
| 256 lights, default radius | improve current median by at least 25%, or document overlap as the dominant irreducible cost |
| One moved caster affecting one local light | only that light's map invalidates |
| Static CSM camera/Sun/casters | zero cascade renders after settling |

### 11.2 GPU and memory

- Preserve the modernization plan's total 16.6 ms frame target.
- Lighting plus post-processing overhead target remains no more than 4.0 ms at 1080p on the comfort
  GPU where valid timer queries exist.
- Record direct clustered lighting, local shadow sampling, SDF, contact, CSM, VSM blur, and depth
  passes separately where possible.
- Combined extension-owned targets and volumes remain under 128 MB.
- A 16-fragment-sampler configuration either fits or rejects complete optional feature blocks
  before shader link.
- Every memory expression equals the sum of resources actually created, including depth
  attachments and VSM scratch targets.

### 11.3 Correctness and visual behavior

1. Existing 17 test suites remain green.
2. Add demand-arming tests for local maps and CSM.
3. Add dirty-registry and no-upload steady-state tests.
4. Add phase-timer boundary tests using a deterministic clock.
5. Add benchmark-activation assertions.
6. Test preset-to-effective-setting and Custom semantics.
7. Test mobility resolution and expert override precedence.
8. Test all stable status reason codes.
9. Test material creation, replacement, clone, destruction, editor re-import, and both ShaderChain
   load orders.
10. Test real GDevelop preview and exported runtime on integrated and comfort hardware.
11. Check representative images and quantitative masks; “some pixels changed” is insufficient.
12. Keep object-backed and behavior-backed lights on the same shared renderer, with explicit
   migration instructions for projects that used the retired simple extension.

---

## 12. Implementation order

### Phase 0 — evidence repair

- Fix inactive benchmark configurations.
- Generate/synchronize API documentation.
- Correct performance and memory descriptions.
- Add feature-active assertions to every benchmark.

**Exit:** current behavior is described and measured honestly.

### Phase 1 — instrumentation

- Add phase CPU timers, upload counters, cache counters, VRAM accounting, and GPU timing method.
- Establish baseline results on both hardware classes and both resolutions.

**Exit:** every later optimization has a trustworthy before/after measurement.

### Phase 2 — registries and versioned dirtiness

- Material, native-light, caster, and scene version tracking.
- Low-frequency audited fallback and manual refresh action.
- Remove full-scene traversal from ordinary steady-state frames.

**Exit:** the 2,000-static-mesh gate passes without losing dynamically created materials.

### Phase 3 — cluster/update efficiency

- Split membership and light-data dirtiness.
- Compact index capacity and conditional texture uploads.
- Remove frame-loop allocations.
- Replace full SDF cluster sorts with bounded selection.

**Exit:** static frames upload nothing; moving-frame cluster results match the current implementation.

### Phase 4 — demand-driven shadow arming

- Local maps, CSM, SDF, probe, and contact demand states.
- Preload control and one batched late recompile.
- No unused sampler blocks or render targets.

**Exit:** all arming acceptance cases pass on a simulated 16-unit GPU.

### Phase 5 — shadow optimization

- CSM reuse/cache.
- Local cache observability and slot-type stabilization.
- Owned/Native equivalence decision.
- Contact per-cluster budget.
- SDF step/candidate measurements.

**Exit:** shadow behavior stays visually correct while cached/static work reaches zero.

### Phase 6 — usability layer

- Measured quality presets and explicit Custom semantics.
- Light/caster mobility and availability-aware Auto resolver.
- Extend the shared status evaluator and progressive documentation.

**Exit:** basic setup requires no technique selection, while every current expert override remains
available.

### Phase 7 — modularization

- Extract modules behind golden behavior tests.
- Keep one bundled runtime and one namespace.
- Generate API/reference tables and validate memory arithmetic at build time.

**Exit:** no visual/API regression and subsystem dependencies are explicit.

### Phase 8 — release validation

- Full Node, linked-WebGL, GDevelop editor, preview, and export matrix.
- Integrated and comfort hardware measurements.
- Publish preset results, effective fallbacks, limitations, and timing methods.

**Exit:** no real-preview, hardware, documentation, or performance gate remains outstanding.

---

## 13. Relationship to other plans

- `USABILITY_PLAN.md` remains the source for intent-first mobility, presets, and stable diagnostic
  reasoning. This plan updates its integration order and corrects statements that no longer match
  the runtime.
- `DEMAND_DRIVEN_SHADOWS_PLAN.md` remains the detailed shadow-arming design history. This plan makes
  its unfinished arming work part of the main optimization sequence.
- `LOCAL_SHADOW_MAPS_PLAN.md` remains the detailed shadow-map algorithm and validation history.
- `docs/RENDERER-MODERNIZATION-PLAN.md` remains authoritative for shared budgets, ShaderChain,
  measurement discipline, and cross-extension validation.
- Specular AA remains in MaterialMaster.
- LUT, GTAO/SSR experiments, and guarded MSAA remain in CinematicPostFX3D.
- Radiance Cascades remain a separate AdvancedLighting3D feasibility study and do not block this
  optimization plan.
- The former simple companion was retired in 4.4.0; its object interface now uses the regular
  extension. Reserved controls from the former plan were not carried forward.

---

## 14. Definition of done

This plan is complete when the full extension retains all of its current capabilities, but its
default and steady-state behavior is materially cheaper and easier to explain:

- unchanged scenes do no repeated discovery, rebuild, upload, or cached shadow rendering;
- unused shadow systems allocate and compile nothing;
- presets and mobility make the ordinary path intent-driven;
- expert controls still work;
- every fallback is observable;
- documentation cannot drift silently from generated defaults and APIs;
- all performance figures are reproducible and tied to real configurations;
- the renderer-modernization CPU, GPU, sampler, memory, and preview gates pass.
