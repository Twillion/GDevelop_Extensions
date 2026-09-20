# Twillion's GDevelop Extensions

A collection of GDevelop extensions, runtime source code, tools, and experiments by Christopher Monhollen (**Twillion**).

## Main extensions

| Extension | Features | Import file |
| --- | --- | --- |
| [AdvancedLighting3D](AdvancedLighting3D/README.md) | Clustered dynamic 3D lighting, baked indirect light probes, and signed distance field soft shadows. | [AdvancedLighting3D.json](AdvancedLighting3D/AdvancedLighting3D.json) |
| [AdvancedWeather3D](AdvancedWeather3D/README.md) | Volumetric 3D weather systems (rain, snow, hail, dust, embers, fog, lightning) inside sizable 3D boxes or follow-camera zones. | [AdvancedWeather3D.json](AdvancedWeather3D/AdvancedWeather3D.json) |
| [Material 3D Suite](3D/MaterialMaster/README.md) | Modular 3D material micro-extension suite centered on Material3DCore: base PBR & centralized anisotropic filtering, plus modular texture maps, physical materials, UV animation, procedural patterns, wetness, BRDF models, and specular AA. | [Material3DCore.json](3D/MaterialMaster/Material3DCore.json) |
| [MeshDeformation](3D/MeshDeformation/README.md) | Physical 3D mesh deformation, cube subdivision, pattern relief, geological weathering, and neighbour blending. | [MeshDeformation.json](3D/MeshDeformation/MeshDeformation.json) |
| [NavMesh 3D](NavMesh3D/README.md) | 3D navigation mesh pathfinding, live 3D editor wireframe lines, slope filtering, dynamic obstacles, elevation clamping, and off-mesh links. | [NavMesh3D.json](NavMesh3D/NavMesh3D.json) |
| [Outline 3D](3D/Outline3D/README.md) | 3D outlines and selection highlights for 3D models and cubes, with smooth corner normals, wireframes, and X-Ray. | [Outline3D.json](3D/Outline3D/Outline3D.json) |
| [Weather FX 2D](WeatherFX2D/README.md) | Snow, rain, fog, embers, water rings, heat effects, underwater distortion, and other screen effects. | [WeatherFX2D.json](WeatherFX2D/WeatherFX2D.json) |

## Additional extensions

These extensions are stored under [tools](Rarely%20used%20extensions/), including the nested open-world suite and finished-extension collection. A JSON link indicates a committed import file; consult the individual documentation for implementation status, limitations, and setup.

| Extension | Features | Import file |
| --- | --- | --- |
| [3DCRT+](Rarely%20used%20extensions/3d%20CRT%20PLUS/README.md) | Retro CRT and signal post-processing for 3D scenes. | [3DCRTplus.json](Rarely%20used%20extensions/3d%20CRT%20PLUS/3DCRTplus.json) |
| [AnimatedPBR3D](Rarely%20used%20extensions/AnimatedPBR3D/README.md) | Custom PBR texture maps, scrolling UVs, flipbook animation, and video surfaces. | [AnimatedPBR3D.json](Rarely%20used%20extensions/AnimatedPBR3D/AnimatedPBR3D.json) |
| [CameraTweens3D](Rarely%20used%20extensions/CameraTweens3d/README.md) | Procedural camera motion, head bob, shakes, recoil, and FOV transitions. | [CameraTweens3D.json](Rarely%20used%20extensions/CameraTweens3d/CameraTweens3D.json) |
| [CinematicPostFX3D](Rarely%20used%20extensions/CinematicPostFX3D/README.md) | Screen-space reflections, ambient occlusion, bloom, depth of field, motion blur, and tone mapping. | [CinematicPostFX3D.json](Rarely%20used%20extensions/CinematicPostFX3D/CinematicPostFX3D.json) |
| [DeformableIngot3D](Rarely%20used%20extensions/DeformableIngot3D/README.md) | Procedural ingots, raycast deformation, remeshing, and forging mechanics. | [DeformableIngot3D.json](Rarely%20used%20extensions/DeformableIngot3D/DeformableIngot3D.json) |
| [External Skeletal Animator 3D](Rarely%20used%20extensions/ExternalSkeletalAnimator3D/README.md) | Play skeletal clips from external GLB files, with root-motion controls, skeleton layers, and bone sockets. | [ExternalSkeletalAnimator3D.json](Rarely%20used%20extensions/ExternalSkeletalAnimator3D/ExternalSkeletalAnimator3D.json) |
| [FluidAndWater3D](Rarely%20used%20extensions/FluidAndWater3D/README.md) | Water volumes, ocean waves, buoyancy, wakes, splashes, and pourable particle liquids. | [FluidAndWater3D.json](Rarely%20used%20extensions/FluidAndWater3D/FluidAndWater3D.json) |
| [In-Game Camera 3D](Rarely%20used%20extensions/InGameCamera3D/README.md) | Prototype live camera feeds and layer captures displayed on 3D screens. | [InGameCamera3D.json](Rarely%20used%20extensions/InGameCamera3D/InGameCamera3D.json) |
| [Polygon 3D](Rarely%20used%20extensions/Polygon3D/README.md) | Procedural polygon objects with per-face textures, tiling, and slicing. | [Polygon3D.json](Rarely%20used%20extensions/Polygon3D/Polygon3D.json) |
| [AutoMeshLOD3D](Rarely%20used%20extensions/Multi%20extension%20work%20space%20folder/AutoMeshLOD3D/README.md) | Automatic mesh simplification, level-of-detail switching, and HLOD proxy generation. | [AutoMeshLOD3D.json](Rarely%20used%20extensions/Multi%20extension%20work%20space%20folder/AutoMeshLOD3D/AutoMeshLOD3D.json) |
| [ClusteredDetail](Rarely%20used%20extensions/ClusteredDetail/README.md) | Clustered forward projective decals for surface details (bullet holes, footsteps, scorch marks, glowing runes). | [ClusteredDetail.json](Rarely%20used%20extensions/ClusteredDetail/ClusteredDetail.json) |
| [FloatingOrigin3D](Rarely%20used%20extensions/Multi%20extension%20work%20space%20folder/FloatingOrigin3D/README.md) | Large-world coordinates and origin shifting to reduce rendering and physics precision issues. | [FloatingOrigin3D.json](Rarely%20used%20extensions/Multi%20extension%20work%20space%20folder/FloatingOrigin3D/FloatingOrigin3D.json) |
| [WorldPartition3D](Rarely%20used%20extensions/Multi%20extension%20work%20space%20folder/WorldPartition3D/README.md) | Grid-based world streaming, persistent sector state, HLOD proxies, and clipmap terrain. | [WorldPartition3D.json](Rarely%20used%20extensions/Multi%20extension%20work%20space%20folder/WorldPartition3D/WorldPartition3D.json) |
| [Extruded Sprite 3D](Rarely%20used%20extensions/Updated%20Finished%20extensions/README.md) | Extrude animated sprites into 3D meshes with optional static pixel-mesh physics. | [ExtrudedSprite3D.json](Rarely%20used%20extensions/Updated%20Finished%20extensions/extensions/ExtrudedSprite3D.json) |
| [Y-axis 3D Physics Character](Rarely%20used%20extensions/Updated%20Finished%20extensions/README.md) | Y-up physics character controller that walks on the X/Z plane. | [YAxisPhysicsCharacter3D.json](Rarely%20used%20extensions/Updated%20Finished%20extensions/extensions/YAxisPhysicsCharacter3D.json) |

The [finished-extension collection](Rarely%20used%20extensions/Updated%20Finished%20extensions/README.md) also contains a copy of [3DCRTplus.json](Rarely%20used%20extensions/Updated%20Finished%20extensions/extensions/3DCRTplus.json).

## Design records and archived blueprints

Historical design records and blueprints:
The `CascadedShadowMaps3D`, `MeshDeformation3D`, and `StableShadowAnchor3D` blueprint folders were removed. Cascaded shadows and texel-snapping stabilization now live as Appendix A of [AdvancedLighting3D/SHADOW_SELECTOR_IMPLEMENTATION_PLAN.md](AdvancedLighting3D/SHADOW_SELECTOR_IMPLEMENTATION_PLAN.md); the shipped [DeformableIngot3D](Rarely%20used%20extensions/DeformableIngot3D/README.md) covers the deformation case. ClusteredDetail is fully implemented and importable.

## Supporting tools and research

- [CustomRuntimeObject](Rarely%20used%20extensions/CustomRuntimeObject/): TypeScript source for custom 3D runtime objects and their renderer.
- [GDevelop extension-building library](Rarely%20used%20extensions/Library%20for%20building%20Gdevelop%20extensions/GDevelop-extensions-catalog.md): extension catalog and reference material.
- [GDevelop runtime test harness](Rarely%20used%20extensions/gdjs-harness/README.md): support for testing extension runtime code.
- [WGLEXE Packager](Rarely%20used%20extensions/WGLEXE_Packager/README.md): packaging tools and runtime configuration.
- [Sea of Thieves tech-art research](Rarely%20used%20extensions/SeaOfThieves_TechArt/README.md): ocean-rendering references and research.

## Using an extension

1. Download this repository or the extension's JSON file from the tables above. When downloading an individual file on GitHub, use its raw file download.
2. Open your GDevelop project and import the JSON file through the Functions/Behaviors extension manager.
3. Follow the extension's README to add its behaviors or actions and configure your scene.
4. Preview your project to check the result.

Read each extension's documentation for renderer requirements and setup details. AdvancedLighting3D targets GDevelop 5's Three.js WebGL2 backend.

## Repository documentation

Repository planning documents:

- [Extension audit](docs/EXTENSION-AUDIT.md)
- [Explored extension possibilities](docs/Extension-explored-possibilities-list.md)
- [Material consolidation plan](docs/MATERIAL-CONSOLIDATION-PLAN.md)

## Folder layout

- `AdvancedLighting3D/`, `AdvancedWeather3D/`, `NavMesh3D/`, and `WeatherFX2D/`: main extension source, builds, and documentation.
- `3D/`: modular extensions including `MaterialMaster/` (housing base `Material3DCore` and `sub_extensions/`), `MeshDeformation/`, `Outline3D/`, etc.
- `tools/`: additional extensions, experiments, research, and tools.
- `docs/`: repository audits and planning documents; historical paths in these documents describe the layout at the time they were written.
- `demos/`: standalone HTML geometry demonstrations. Open them in a browser; external libraries may require an internet connection.

Local Claude settings, Windows folder icons, and the harness's copied GDevelop runtime are ignored by Git. To recreate the harness runtime from an installed copy of GDevelop, run:

```sh
node "tools/gdjs-harness/setup.mjs"
```

## Working on the source

Build and test scripts use Node.js. Run commands from the repository root. For example:

```sh
node AdvancedLighting3D/build-extension.mjs
node AdvancedLighting3D/test-runtime.mjs
node AdvancedLighting3D/test-shaderchain-coexistence.mjs

node AdvancedWeather3D/build-extension.mjs
node AdvancedWeather3D/test-runtime.mjs
node AdvancedWeather3D/test-webgl.mjs

node 3D/test-material-suite.mjs
node 3D/MaterialSpecularAA3D/test-specular-aa.mjs

node 3D/MeshDeformation/build-extension.mjs
node 3D/MeshDeformation/test-meshdeformation.mjs

node NavMesh3D/build-extension.mjs
node NavMesh3D/test-runtime.mjs

node WeatherFX2D/build-extension.mjs
node WeatherFX2D/build-api-reference.mjs
node WeatherFX2D/test-runtime.mjs
node WeatherFX2D/test-ui.mjs
node WeatherFX2D/check-shaders.mjs
```

For extensions with build scripts, edit their runtime source and declarations, then rebuild the importable JSON. Consult the individual README for the source layout and any additional validation steps.

Runtime tests and static shader checks cover only part of the behavior; preview rendering changes in GDevelop as well.

## Attribution and licensing

Check each extension's metadata, documentation, and included license files for its applicable license and third-party attribution.
