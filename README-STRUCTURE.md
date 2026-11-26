# Repository folder map

Extension sources are grouped by purpose. Each extension folder keeps its existing name and all of its files.

```text
GDevelop_Extensions/
├── Animation/
│   ├── ExternalSkeletalAnimator3D/
│   ├── FacePerformance3D/
│   └── ProceduralMannequin3D/
├── Cameras/
│   ├── CameraTweens3d/
│   ├── InGameCamera3D/
│   └── Tween3D/
├── Lighting/
│   └── AdvancedLighting3D/
├── Materials/
│   ├── AnimatedPBR3D/
│   ├── CelShader3D/
│   └── MaterialMaster/
├── Meshes/
│   ├── AutoMeshLOD3D/
│   ├── MeshDamage3D/
│   └── MeshDeformation/
├── Effects/
│   ├── 3d CRT PLUS/
│   ├── CinematicPostFX3D/
│   ├── ClusteredDetail/
│   ├── GraphicBlack3D/
│   ├── Outline3D/
│   └── WeatherFX2D/
├── demos/
├── docs/
├── published/
├── reference/
├── tools/
└── The Last Crossing/
```

## [Animation](Animation/README.md)

| Extension | Import JSON | Purpose |
| --- | --- | --- |
| [ExternalSkeletalAnimator3D](Animation/ExternalSkeletalAnimator3D/) | [ExternalSkeletalAnimator3D.json](Animation/ExternalSkeletalAnimator3D/ExternalSkeletalAnimator3D.json) | External body animation clips, skeleton layers, and bone sockets. |
| [FacePerformance3D](Animation/FacePerformance3D/) | [FacePerformance3D.json](Animation/FacePerformance3D/FacePerformance3D.json) | Studio facial performances, audio sync, gameplay emotions, and the bundled MPFB expression pack. |
| [ProceduralMannequin3D](Animation/ProceduralMannequin3D/) | [ProceduralMannequin3D.json](Animation/ProceduralMannequin3D/ProceduralMannequin3D.json) | Procedural mannequin creation and posing. |

## [Cameras](Cameras/README.md)

| Extension | Import JSON | Purpose |
| --- | --- | --- |
| [CameraTweens3d](Cameras/CameraTweens3d/) | [CameraTweens3D.json](Cameras/CameraTweens3d/CameraTweens3D.json) | Camera Feel: head bob, breathing, recoil, shake, and FOV motion. |
| [InGameCamera3D](Cameras/InGameCamera3D/) | [InGameCamera3D.json](Cameras/InGameCamera3D/InGameCamera3D.json) | Camera feeds displayed on 3D screens. |
| [Tween3D](Cameras/Tween3D/) | [Tween3D.json](Cameras/Tween3D/Tween3D.json) | Camera shots, splines, cuts, and object or camera tweens. |

## [Lighting](Lighting/README.md)

| Extension | Import JSON | Purpose |
| --- | --- | --- |
| [AdvancedLighting3D](Lighting/AdvancedLighting3D/) | [AdvancedLighting3D.json](Lighting/AdvancedLighting3D/AdvancedLighting3D.json) | Object lights, clustered lighting, probes, cascaded shadows, and SDF shadows. |

## [Materials](Materials/README.md)

| Extension | Import JSON | Purpose |
| --- | --- | --- |
| [AnimatedPBR3D](Materials/AnimatedPBR3D/) | [AnimatedPBR3D.json](Materials/AnimatedPBR3D/AnimatedPBR3D.json) | Standalone PBR maps, UV scrolling, flipbooks, and video textures. |
| [CelShader3D](Materials/CelShader3D/) | [CelShader3D.json](Materials/CelShader3D/CelShader3D.json) | Cel shader experiment. |
| [MaterialMaster](Materials/MaterialMaster/) | [Material3DCore.json](Materials/MaterialMaster/Material3DCore.json) | Material 3D Core and its 19 modular material sub-extensions. |

## [Meshes](Meshes/README.md)

| Extension | Import JSON | Purpose |
| --- | --- | --- |
| [AutoMeshLOD3D](Meshes/AutoMeshLOD3D/) | [AutoMeshLOD3D.json](Meshes/AutoMeshLOD3D/AutoMeshLOD3D.json) | Mesh simplification and distance-based level of detail. |
| [MeshDamage3D](Meshes/MeshDamage3D/) | [MeshDamage3D.json](Meshes/MeshDamage3D/MeshDamage3D.json) | Mesh damage and geometry editing. |
| [MeshDeformation](Meshes/MeshDeformation/) | [MeshDeformation.json](Meshes/MeshDeformation/MeshDeformation.json) | Sculpting, subdivision, surface relief, and deformation. |

## [Effects](Effects/README.md)

| Extension | Import JSON | Purpose |
| --- | --- | --- |
| [3d CRT PLUS](Effects/3d%20CRT%20PLUS/) | [3DCRTplus.json](Effects/3d%20CRT%20PLUS/3DCRTplus.json) | CRT and signal post-processing. |
| [CinematicPostFX3D](Effects/CinematicPostFX3D/) | [CinematicPostFX3D.json](Effects/CinematicPostFX3D/CinematicPostFX3D.json) | Reflections, ambient occlusion, bloom, depth of field, and motion blur. |
| [ClusteredDetail](Effects/ClusteredDetail/) | [ClusteredDetail.json](Effects/ClusteredDetail/ClusteredDetail.json) | Projected surface decals. |
| [GraphicBlack3D](Effects/GraphicBlack3D/) | [GraphicBlack3D.json](Effects/GraphicBlack3D/GraphicBlack3D.json) | Comic-style shadow ink, hatching, and grading. |
| [Outline3D](Effects/Outline3D/) | [Outline3D.json](Effects/Outline3D/Outline3D.json) | Silhouette ink, crease outlines, and selection highlights. |
| [WeatherFX2D](Effects/WeatherFX2D/) | [WeatherFX2D.json](Effects/WeatherFX2D/WeatherFX2D.json) | 2D weather and screen effects. |

MaterialMaster’s 19 sub-extensions remain inside `Materials/MaterialMaster/sub_extensions/`. See the [suite README](Materials/MaterialMaster/README.md) for their individual import files.

The machine-readable [folder map](docs/extension-layout.json) records previous and current paths. The old `3D/` and `Visual effect/` source categories have been replaced by these purpose-based folders; GDevelop metadata categories are unchanged.
