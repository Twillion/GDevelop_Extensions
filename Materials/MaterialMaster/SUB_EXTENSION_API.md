# Material 3D: Sub-Extension Developer Guide & API Reference

This document is the official API specification and developer guide for creating modular **sub-extensions** that integrate with the **Material 3D Suite** (`MaterialMaster` / `Material3DCore`) in GDevelop 5.

---

## 1. Architecture Overview

In the Material 3D architecture, **`Material3DCore`** (`MaterialCore3D` behavior) is the central authority on an object. Sub-extensions provide specialized, modular capabilities (such as procedural patterns, custom BRDF lighting, dynamic wetness, UV animation, or shader effects) that attach seamlessly to the underlying Three.js materials without fighting over material ownership or shader compilation hooks.

```
+-------------------------------------------------------------------------+
|                              Object3D                                   |
|                                                                         |
|   +-----------------------------------------------------------------+   |
|   |                  Base: MaterialCore3D                           |   |
|   |  * Three.js material lifecycle & class management (Std/Phys)    |   |
|   |  * Multi-mesh & multi-slot target discovery                     |   |
|   |  * Centralized Texture Anisotropic Filtering                    |   |
|   |  * Authored .glb map preservation                               |   |
|   +-----------------------------------------------------------------+   |
|            |                                            |               |
|            v                                            v               |
|   +--------------------------+        +-----------------------------+   |
|   |  gdjs.__materialController3D |     |    gdjs.__m3dShaderChain    |   |
|   |  * Target slot resolution    |     |  * Single onBeforeCompile   |   |
|   |  * Material isolation        |     |  * Ordered injector bands   |   |
|   |  * Contributor lifecycle     |     |  * Cache key composition    |   |
|   +--------------------------+        +-----------------------------+   |
|            ^                                            ^               |
|            |                                            |               |
|   +-----------------------------------------------------------------+   |
|   |                  Sub-Extensions (in sub_extensions/)            |   |
|   |  * TextureMaps3D         * PhysicalMaterial3D                   |   |
|   |  * AnimatedMaterial3D    * WetMaterial3D                        |   |
|   |  * SpecularAA3D          * PatternMaterial3D                    |   |
|   |  * BRDFMaterial          * RetroPSXMaterial3D                   |   |
|   +-----------------------------------------------------------------+   |
+-------------------------------------------------------------------------+
```

---

## 2. Core Singletons & APIs

Sub-extensions interact with two primary global singletons:

1. **`gdjs.__materialController3D`**: Coordinates target mesh resolution, material isolation, class promotion, and contributor registration.
2. **`gdjs.__m3dShaderChain`**: Manages composable `material.onBeforeCompile` GLSL shader injections.

---

### A. Material Controller (`gdjs.__materialController3D`)

#### 1. Core Detection
```javascript
var hasCore = gdjs.__materialController3D.hasCore(object, root);
```
- Returns `true` if `MaterialCore3D` is present on the GDevelop object or Three.js root.
- **Rule:** Sub-extensions should operate cleanly when `MaterialCore3D` is present, but should also gracefully support standalone mode by isolating materials on their own if `hasCore` returns `false`.

#### 2. Target Resolution (`resolveBehaviorTargets`)
GDevelop 3D models often contain multiple sub-meshes or multiple material slots (e.g. 6-sided cubes). Sub-extensions must respect the user's slot targeting:
```javascript
var targets = gdjs.__materialController3D.resolveBehaviorTargets(root, behavior);
```
- Returns an array of target records: `[{ mesh: THREE.Mesh, slot: number, material: THREE.Material }]`.
- Automatically interprets the 4 standard targeting properties: `TargetMode`, `MaterialIndex`, `MaterialName`, and `MeshName`.

#### 3. Material Isolation (`ensureIsolatedMaterial`)
In Three.js and GDevelop, multiple meshes or instances frequently share the same `THREE.Material` reference. Directly editing a shared material causes visual changes to "bleed" onto other objects.
```javascript
var isolatedMaterial = gdjs.__materialController3D.ensureIsolatedMaterial(target, root);
```
- If `target.material` is shared, clones it safely, deep-copies `userData` and `__m3dBaseMaps`, reassigns the mesh slot, and marks `needsUpdate = true`.
- Returns the isolated material instance.

#### 4. Contributor Registration (`registerContributor` / `unregisterContributor`)
Registering a contributor informs `Material3DCore` of your sub-extension's presence, allowing Core to notify your extension when materials are recreated or promoted:
```javascript
var contributor = {
  id: 'my-effect',
  order: 550,
  requiresPhysical: function () {
    return false; // return true if MeshPhysicalMaterial is required
  },
  attach: function (mat, context) {
    // Called when a target material is initialized or re-created
  },
  detach: function (mat, context) {
    // Called when cleaning up or restoring base values
  }
};

gdjs.__materialController3D.registerContributor(root, behavior, contributor);
```
When the behavior is disposed or destroyed:
```javascript
gdjs.__materialController3D.unregisterContributor(root, behavior);
```

#### 5. Physical Material Promotion (`promoteToPhysical`)
If your effect requires features exclusive to `THREE.MeshPhysicalMaterial` (such as `transmission`, `clearcoat`, `ior`, `sheen`, or `iridescence`):
```javascript
var promotedMat = gdjs.__materialController3D.promoteToPhysical(target, 'my-effect-id');
```
- Core will promote `MeshStandardMaterial` to `MeshPhysicalMaterial` while preserving all existing textures, normal scales, emissive settings, and shader hooks.

#### 6. Change Flags & Requests
Notify the coordinator when uniforms or shaders need updating:
- `gdjs.__materialController3D.requestUniformRefresh(root, id)`: Triggers uniform synchronization on next tick.
- `gdjs.__materialController3D.requestShaderRebuild(root, id, reason)`: Requests recompilation (`needsUpdate = true`).
- `gdjs.__materialController3D.requestMaterialRebuild(root, id, reason)`: Requests material recreation.

#### 7. Vertex Colors (`requestVertexColors`)
If your effect computes procedural cavity occlusion, vertex tinting, or crevice shading (e.g. `MeshDeformation`):
```javascript
gdjs.__materialController3D.requestVertexColors(root, 'my-effect-id', true);
```
- Enables `mat.vertexColors = true` on all targets without clobbering other extensions. Pass `false` on teardown.

---

### B. Shader Chain (`gdjs.__m3dShaderChain`)

In Three.js, assigning `material.onBeforeCompile` directly breaks any other extension that also edits the shader. **Never assign `onBeforeCompile` directly.** Always register an injector with `ShaderChain`.

#### 1. Injector Registration Bands
Injectors are sorted by `order` from lowest to highest. Bands define logical composition layering:

| Band Range | Category | Purpose | Examples |
| :--- | :--- | :--- | :--- |
| **100 – 199** | **Base Shading** | Diffuse lighting & illumination models | `BRDFMaterial`, `AdvancedLighting3D` |
| **200 – 399** | **UV Synthesis** | Texture coordinate generation / transforms | `AnimatedMaterial3D`, Parallax Mapping, Triplanar |
| **400 – 599** | **Surface Inputs** | Albedo, normal, roughness modifications | `TextureMaps3D`, `PatternMaterial3D`, `WetMaterial3D` |
| **600 – 799** | **Lighting Add-ons** | Specular & subsurface modifications | `SpecularAA3D`, Subsurface Scattering |
| **800 – 999** | **Overrides** | Final passes & non-photorealistic post-effects | Halftone shading, outlines |

#### 2. Registering an Injector
```javascript
gdjs.__m3dShaderChain.register({
  id: 'my-custom-glow',
  order: 520, // Band 400-599 (Surface Inputs)
  chunk: 'emissivemap_fragment', // Chunk name for diagnostic tracking

  // Determines if this injector should run for a given material
  isActive: function (mat) {
    return !!(mat && mat.__myGlowEnabled);
  },

  // Cache key fragment: MUST change whenever the generated GLSL string changes!
  key: function (mat) {
    return mat.__myGlowEnabled ? '|MYGLOW_v1' : '';
  },

  // Injects GLSL into the shader program
  inject: function (shader, mat) {
    // Add uniforms
    shader.uniforms.uGlowIntensity = mat.__glowUniforms.uGlowIntensity;

    // Inject declarations into vertex/fragment header
    shader.fragmentShader = 'uniform float uGlowIntensity;\n' + shader.fragmentShader;

    // Patch shader chunk
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      [
        '#include <emissivemap_fragment>',
        'totalEmissiveRadiance += vec3(1.0, 0.5, 0.2) * uGlowIntensity;'
      ].join('\n')
    );
  }
});
```

#### 3. Installing on a Material
```javascript
gdjs.__m3dShaderChain.install(material);
```
- Claims `onBeforeCompile` and `customProgramCacheKey` safely.
- Safe to call repeatedly. If the material is cloned, call `install(clonedMaterial)` because Three.js `.clone()` drops compile hooks.

---

## 3. Standard Behavior Schema & Properties

To ensure a seamless, uniform experience for users in the GDevelop editor, all Material 3D sub-extensions adhere to these property conventions:

### A. Inspector Group Ordering
Properties in your extension's behavior descriptor should be grouped into clear categories:
1. **Primary Parameters:** The main visual controls of your effect (e.g. `"Wet Surface"`, `"Pattern Options"`, `"UV Transform"`).
2. **Quality / Presets:** Optional preset selector or quality toggles.
3. **Targeting (Always at the bottom):** Place targeting properties at the end of the property list under the group `"Targeting"`.

### B. Standard Targeting Property Definitions
Include these 4 properties in your behavior JSON:

```json
[
  {
    "name": "TargetMode",
    "type": "Choice",
    "label": "Target mode",
    "description": "Which materials or meshes on the object to apply to.",
    "defaultValue": "All materials",
    "extraInformation": [
      "All materials",
      "First material",
      "Material index",
      "Material name",
      "Mesh name"
    ],
    "group": "Targeting"
  },
  {
    "name": "MaterialIndex",
    "type": "Number",
    "label": "Material slot index",
    "description": "Used when Target mode is 'Material index'. 0 is the first slot.",
    "defaultValue": "0",
    "group": "Targeting"
  },
  {
    "name": "MaterialName",
    "type": "String",
    "label": "Material name",
    "description": "Used when Target mode is 'Material name'. Matches authored .glb material name.",
    "defaultValue": "",
    "group": "Targeting"
  },
  {
    "name": "MeshName",
    "type": "String",
    "label": "Mesh name",
    "description": "Used when Target mode is 'Mesh name'. Matches authored .glb mesh node name.",
    "defaultValue": "",
    "group": "Targeting"
  }
]
```

---

## 4. Complete Sub-Extension Template

Here is a complete, production-ready runtime template for a new sub-extension:

```javascript
// MyCustomEffect3D.runtime.js
if (typeof THREE !== 'undefined' && !gdjs.__myCustomEffect3D) {
  gdjs.__myCustomEffect3D = (function () {
    // --- Helper Utilities ---
    function rootOf(object) {
      if (!object || typeof object.get3DRendererObject !== 'function') return null;
      try { return object.get3DRendererObject() || null; } catch (e) { return null; }
    }

    function readParams(behavior) {
      return {
        enabled: behavior._getEnabled ? !!behavior._getEnabled() : true,
        intensity: behavior._getIntensity ? Number(behavior._getIntensity()) : 1.0,
        targetMode: behavior._getTargetMode ? String(behavior._getTargetMode()) : 'All materials',
        materialIndex: behavior._getMaterialIndex ? Number(behavior._getMaterialIndex()) : 0,
        materialName: behavior._getMaterialName ? String(behavior._getMaterialName()) : '',
        meshName: behavior._getMeshName ? String(behavior._getMeshName()) : ''
      };
    }

    function stateOf(behavior) {
      if (!behavior.__myCustomEffectState) {
        behavior.__myCustomEffectState = {
          params: null,
          contributor: null,
          root: null,
          state: 'Uninitialized',
          appliedGeneration: -1
        };
      }
      return behavior.__myCustomEffectState;
    }

    // --- Material Application ---
    function applyToMaterial(mat, params) {
      if (!mat) return;
      // Store dry/pristine state if modifying standard properties
      if (!mat.__myEffectOriginalRoughness) {
        mat.__myEffectOriginalRoughness = mat.roughness;
      }
      mat.roughness = Math.max(0, Math.min(1, mat.__myEffectOriginalRoughness * params.intensity));
    }

    function restoreMaterial(mat) {
      if (mat && mat.__myEffectOriginalRoughness !== undefined) {
        mat.roughness = mat.__myEffectOriginalRoughness;
        delete mat.__myEffectOriginalRoughness;
      }
    }

    // --- Lifecycle Methods ---
    function sync(behavior, object) {
      var state = stateOf(behavior);
      var root = rootOf(object);
      if (!root || !gdjs.__materialController3D) {
        state.state = 'WaitingForCore';
        return false;
      }

      state.params = readParams(behavior);
      state.root = root;

      // Register contributor if not registered
      if (!state.contributor) {
        state.contributor = {
          id: 'my-custom-effect',
          order: 480,
          requiresPhysical: function () { return false; },
          attach: function (mat) { applyToMaterial(mat, state.params); },
          detach: function (mat) { restoreMaterial(mat); }
        };
        gdjs.__materialController3D.registerContributor(root, behavior, state.contributor);
      }

      // Resolve targets respecting TargetMode
      var targets = gdjs.__materialController3D.resolveBehaviorTargets(root, behavior);
      var isCorePresent = gdjs.__materialController3D.hasCore(object, root);

      var controllerState = gdjs.__materialController3D.getState(root, false);
      var generation = controllerState ? controllerState.generation : 0;

      for (var i = 0; i < targets.length; i++) {
        var targetMat = targets[i].material;
        // In standalone mode without Core, ensure materials are isolated before editing
        if (!isCorePresent && gdjs.__materialController3D.ensureIsolatedMaterial) {
          targetMat = gdjs.__materialController3D.ensureIsolatedMaterial(targets[i], root);
        }
        applyToMaterial(targetMat, state.params);
      }

      state.state = targets.length ? 'Ready' : (isCorePresent ? 'WaitingForCore' : 'WaitingForMesh');
      state.appliedGeneration = generation;
      return true;
    }

    function tick(behavior, object) {
      var state = stateOf(behavior);
      var root = rootOf(object);
      if (!root || state.state === 'Uninitialized' || state.root !== root) {
        return sync(behavior, object);
      }
      // Check if Core re-built or swapped materials
      var controllerState = gdjs.__materialController3D.getState(root, false);
      var generation = controllerState ? controllerState.generation : 0;
      if (generation !== state.appliedGeneration) {
        return sync(behavior, object);
      }
      return true;
    }

    function dispose(behavior) {
      var state = stateOf(behavior);
      if (state.root && gdjs.__materialController3D) {
        var targets = gdjs.__materialController3D.resolveBehaviorTargets(state.root, behavior);
        for (var i = 0; i < targets.length; i++) {
          restoreMaterial(targets[i].material);
        }
        gdjs.__materialController3D.unregisterContributor(state.root, behavior);
      }
      state.state = 'Uninitialized';
      state.root = null;
    }

    return {
      sync: sync,
      tick: tick,
      dispose: dispose
    };
  })();
}
```

---

## 5. Sub-Extension Checklist (The "Golden Rules")

To maintain repository quality, performance, and cross-extension compatibility, ensure your sub-extension follows these guidelines:

1. **No Duplicate Anisotropic Filtering:**
   - **DO NOT** add an `AnisotropicFiltering` property to your sub-extension. Texture anisotropic filtering is strictly governed by `Material3DCore`.
2. **Never Assign `onBeforeCompile` Directly:**
   - **ALWAYS** use `gdjs.__m3dShaderChain.register({...})`. Directly setting `material.onBeforeCompile = fn` breaks lighting, shadows, and all other material modules.
3. **Cache Key Discipline:**
   - In `ShaderChain.register({ key: ... })`, ensure `key(mat)` returns a unique string whenever your shader code or active defines change. Omitting this causes WebGL to compile the shader once and ignore subsequent parameter changes.
4. **Isolate Shared Materials:**
   - If your extension runs without `Material3DCore`, call `gdjs.__materialController3D.ensureIsolatedMaterial(target, root)` before modifying properties like `roughness`, `color`, or texture maps.
5. **No Per-Frame Allocations on Static Objects:**
   - Compare `state.appliedGeneration` against `controllerState.generation` in your `tick()` function to avoid re-scanning meshes when the scene is unchanged.
6. **Clean Teardown:**
   - Always implement `dispose(behavior)` that restores modified properties and calls `unregisterContributor(root, behavior)`.
