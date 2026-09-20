# Repository layout - Modern Structure

## Extensions by Category

Extensions are filed under their GDevelop category (from their `.json` `category` field). The original "Rarely used extensions" folder has been removed — all extensions now live in category-appropriate locations.

### Main 3D Extensions (`3D/`)
Base lighting, materials, meshes, outlines, and post-processing effects:

| Extension | Import File | Purpose |
| :--- | :--- | :--- |
| [AdvancedLighting3D](3D/AdvancedLighting3D/) | `AdvancedLighting3D.json` | Clustered dynamic 3D lighting, baked indirect light probes, soft shadows |
| [MaterialMaster](3D/MaterialMaster/) | `Material3DCore.json` | Base PBR with modular sub-extensions: textures, physical materials, UV animation, wetness, BRDF models, specular AA |
| [MeshDeformation](3D/MeshDeformation/) | `MeshDeformation.json` | Physical 3D mesh deformation, cube subdivision, pattern relief, geological weathering |
| [Outline3D](3D/Outline3D/) | `Outline3D.json` | 3D outlines and selection highlights for models/cubes, smooth corners, wireframes, X-Ray |

### Post-Processing (`3D/` continuation)
Cinematic effects and advanced visual features:

| Extension | Import File | Purpose |
| :--- | :--- | :--- |
| [SimpleAdvancedLighting3D](3D/SimpleAdvancedLighting3D/) | `SimpleAdvancedLighting3D.json` | Simplified lighting implementation |
| [AnimatedPBR3D](3D/AnimatedPBR3D/) | `AnimatedPBR3D.json` | Custom PBR maps, scrolling UVs, flipbook animation, video surfaces |
| [CameraTweens3d](3D/CameraTweens3d/) | `CameraTweens3D.json` | Procedural camera motion, head bob, shakes, recoil, FOV transitions |
| [CinematicPostFX3D](3D/CinematicPostFX3D/) | `CinematicPostFX3D.json` | Screen-space reflections, ambient occlusion, bloom, depth of field, motion blur, tone mapping |
| [ClusteredDetail](3D/ClusteredDetail/) | `ClusteredDetail.json` | Clustered forward projective decals (bullet holes, footsteps, scorch marks, glowing runes) |
| [ExternalSkeletalAnimator3D](3D/ExternalSkeletalAnimator3D/) | `ExternalSkeletalAnimator3D.json` | Play skeletal clips from external GLB files, root-motion controls, skeleton layers, bone sockets |
| [FloatingOrigin3D](3D/FloatingOrigin3D/) | `FloatingOrigin3D.json` | Large-world coordinates and origin shifting to reduce rendering/physics precision issues |
| [FluidAndWater3D](3D/FluidAndWater3D/) | `FluidAndWater3D.json` | Water volumes, ocean waves, buoyancy, wakes, splashes, pourable particle liquids |
| [InGameCamera3D](3D/InGameCamera3D/) | `InGameCamera3D.json` | Prototype live camera feeds and layer captures displayed on 3D screens |
| [AutoMeshLOD3D](3D/AutoMeshLOD3D/) | `AutoMeshLOD3D.json` | Automatic mesh simplification, level-of-detail switching, HLOD proxy generation |
| [Polygon3D](3D/Polygon3D/) | `Polygon3D.json` | Procedural polygon objects with per-face textures, tiling, and slicing |
| [WorldPartition3D](3D/WorldPartition3D/) | `WorldPartition3D.json` | Grid-based world streaming, persistent sector state, HLOD proxies, clipmap terrain |

### Visual Effects (`Visual effect/`)
Weather systems and screen-space post-processing:

| Extension | Import File | Purpose |
| :--- | :--- | :--- |
| [AdvancedWeather3D](Visual%20effect/AdvancedWeather3D/) | `AdvancedWeather3D.json` | Volumetric 3D weather (rain, snow, hail, dust, embers, fog, lightning) in sized zones or follow-camera |
| [WeatherFX2D](Visual%20effect/WeatherFX2D/) | `WeatherFX2D.json` | Snow, rain, fog, embers, water rings, heat effects, underwater distortion, screen effects |
| [3d CRT PLUS](Visual%20effect/3d%20CRT%20PLUS/) | `3DCRTplus.json` | Retro CRT and signal post-processing for 3D scenes |

### Movement (`Movement/`)
Pathfinding and character controllers:

| Extension | Import File | Purpose |
| :--- | :--- | :--- |
| [NavMesh3D](Movement/NavMesh3D/) | `NavMesh3D.json` | 3D navigation mesh pathfinding, live editor wireframes, slope filtering, dynamic obstacles, elevation clamping, off-mesh links |

### General (`General/`)
Physics simulations:

| Extension | Import File | Purpose |
| :--- | :--- | :--- |
| [DeformableIngot3D](General/DeformableIngot3D/) | `DeformableIngot3D.json` | Procedural ingots, raycast deformation, remeshing, forging mechanics |

### Supporting Tools (`tools/`)
Build infrastructure and test harnesses:

| Folder | Purpose |
| :--- | :--- |
| [gdjs-harness](tools/gdjs-harness/) | GDJS runtime for WebGL tests |
| [WGLEXE_Packager](tools/WGLEXE_Packager/) | Extension bundling and packaging |
| [multi-extension-workspace](tools/multi-extension-workspace/) | Shared workspace for multi-extension development |

### Reference Material (`reference/`)
Source code excerpts, research notes, and documentation:

| Folder | Purpose |
| :--- | :--- |
| [CustomRuntimeObject](reference/CustomRuntimeObject/) | TypeScript source for custom 3D runtime objects and their renderer |
| [GDevelop extension library](reference/GDevelop%20extension%20library/) | Extension catalog and reference material |
| [SeaOfThieves_TechArt](reference/SeaOfThieves_TechArt/) | Research notes on technical art practices |

### Published Bundle (`published/`)
Released extension bundle:

| File | Purpose |
| :--- | :--- |
| [README.md](published/README.md) | Released extensions documentation |
| [LICENSE](published/LICENSE) | License for published content |
| `extensions/` | Complete released extension collection |

### Demos (`demos/`)
Benchmark scenes and measurement harnesses:

| File/Folder | Purpose |
| :--- | :--- |
| [bench/](demos/bench/) | Benchmark testing scenes |
| [rhombic-block-lattice.html](demos/rhombic-block-lattice.html) | Lattice structure demo |
| [tetrahedral-interlock-demo.html](demos/tetrahedral-interlock-demo.html) | Interlocking geometry demo |

### Documentation (`docs/`)
Implementation plans, audits, and technical documentation:

| File | Purpose |
| :--- | :--- |
| [EXTENSION-AUDIT.md](docs/EXTENSION-AUDIT.md) | Extension audit records |
| [Extension-explored-possibilities-list.md](docs/Extension-explored-possibilities-list.md) | Technical exploration log |
| [MATERIAL-CONSOLIDATION-PLAN.md](docs/MATERIAL-CONSOLIDATION-PLAN.md) | Material system consolidation plan |
| [RENDERER-MODERNIZATION-PLAN.md](docs/RENDERER-MODERNIZATION-PLAN.md) | Renderer modernization roadmap |

---

## Migration Notes: From Old "Rarely used extensions" Folder

The original repository structure placed all extensions under a single `Rarely%20used%20extensions/` folder, regardless of category. This caused two issues:

1. **Discovery**: No clear indication of what extensions were actively developed versus experimental
2. **Testing overhead**: Every test had to resolve paths relative to a large flat directory instead of their natural category location

### What Changed
- Extensions are now organized by GDevelop category (lighting, weather, movement, etc.)
- The `Rarely%20used%20extensions/` folder has been removed
- All extensions retain their original import files in their new locations
- Tests have been updated to use proper category-relative paths

### Path Updates Required After Migration

When running tests or importing extensions:

1. **Repo-root walk**: Extensions now live at `<Category>/<Name>/`, two levels deep from repo root → tests must use `path.resolve(here, '../..')` instead of `'..'`

2. **Sibling references**: References to other extensions in the same category stay as `../Sibling/…` (no change needed)

3. **WebGL tests**: Run the full WebGL suite after migration — Node-only tests pass regardless due to fewer path resolutions