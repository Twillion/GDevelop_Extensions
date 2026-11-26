# ClusteredDetail — 0.1.1

Projected 3D decals for GDevelop’s Three.js WebGL2 renderer. Bullet marks, stains, footprints and glowing symbols blend into receiving Standard/Physical materials during their existing draw calls. Decals do not generate sliced geometry or add a draw call per mark.

Validated against GDevelop 5.6.287’s Three.js r185 with runtime and isolated headless WebGL tests.

## Changes in 0.1.1

- Replacing a model’s mesh subtree now restores detached meshes’ original materials and callbacks, and disposes their decal clones immediately.
- Receiver preparation is repaired if another extension replaces onBeforeRender. Foreign callbacks and wrappers are preserved. Removing a receiver disables decal preparation through retained wrappers.

## Setup

1. Import ClusteredDetail.json and add ReceiveClusteredDecals to the target 3D objects.
2. Assign an atlas with SetDecalAtlasTexture, then set its columns/rows with SetDecalAtlasGrid. Atlas cells should have padded edges.
3. Use SpawnDecalOnSurface or SpawnDecalAtTransform. Positions and sizes use GDevelop layer coordinates, with +Z up. Choose the layer containing the receiving objects.
4. Use DecalAnchor3D to author a projection volume that follows its holder’s transform. The holder is hidden at runtime. Negative lifetimes pin decals against automatic eviction.

Blend modes: AlphaBlend, Multiply, NormalOnly and EmissiveGlow. Optional normal/surface atlases modify normals, roughness and metalness. Masks select receiving surfaces. Dynamic marks support fading and removal by ID.

## Limits

- Each layer has a manager with capacity 64, 128, 256 or 512; default 128. Each camera cluster keeps at most 32 overlapping decals, with newer overlaps winning.
- At full capacity, spawning evicts the oldest unpinned decal. If all slots are pinned, LastDecalId returns -1.
- Default GPU data buffers total about 255 KiB per layer, excluding atlas images. Performance depends on overlap, surfaces, resolution and hardware; there is no fixed frame-rate guarantee.
- The decal shader adds six fragment samplers. AdvancedLighting3D’s allocator currently does not reserve these additional samplers, so its standalone budget verdict does not guarantee that a combined shader fits a 16-unit GPU.
- Spawned decals are world-space projection volumes; they do not automatically stick to moving skins or bones. Anchors follow their holder, rather than individual animated bones.
- Basic/unlit materials cannot receive decals. Keep projection depth and normal-cutoff settings tight to avoid marking unintended surfaces.
- ShaderChain permits combining material injectors, but combined permutations need explicit testing. Restart the preview after importing an update.

## Validation

Run from the repository root:

    node "Effects/ClusteredDetail/build-extension.mjs"
    node "Effects/ClusteredDetail/test-runtime.mjs"
    node "Effects/ClusteredDetail/test-webgl.mjs"
    node "tools/extension-importer/ext-import.mjs" validate ClusteredDetail

The runtime suite has 13 cases. The WebGL suite has 20 checks covering projection, blending, normal/PBR input, cameras, offscreen targets, masks, expiry, model replacement and callback restoration. It uses isolated headless Chrome/SwiftShader; CHROME_PATH can override Chrome. These are correctness checks, not hardware GPU benchmarks or live editor acceptance tests.

See [API_REFERENCE.md](API_REFERENCE.md) for the event interface. IMPLEMENTATION_PLAN.md and test-plan-validation.mjs document the original design; the built JSON and runtime tests describe the current implementation.
