# Twillion’s GDevelop Extensions

GDevelop extensions by Christopher Monhollen (**Twillion**), organized by purpose. Import the JSON inside an extension’s own folder. Internal extension IDs and event bindings are unchanged by this folder organization.

| Category | Extension folders | Contents |
| --- | ---: | --- |
| [Animation](Animation/README.md) | 3 | ExternalSkeletalAnimator3D, FacePerformance3D, ProceduralMannequin3D |
| [Cameras](Cameras/README.md) | 3 | CameraTweens3d, InGameCamera3D, Tween3D |
| [Lighting](Lighting/README.md) | 1 | AdvancedLighting3D |
| [Materials](Materials/README.md) | 3 | AnimatedPBR3D, CelShader3D, MaterialMaster |
| [Meshes](Meshes/README.md) | 3 | AutoMeshLOD3D, MeshDamage3D, MeshDeformation |
| [Effects](Effects/README.md) | 6 | 3d CRT PLUS, CinematicPostFX3D, ClusteredDetail, GraphicBlack3D, Outline3D, WeatherFX2D |

MaterialMaster includes **Material 3D Core plus 19 sub-extensions**, kept together in [Materials/MaterialMaster](Materials/MaterialMaster/README.md). Its sub-extensions have their own import JSON files.

## Using an extension

1. Open the relevant category and extension folder.
2. Import its JSON through GDevelop’s extension manager.
3. Follow its README and API reference where available.
4. Restart Preview after updating an imported extension.

## Development

Edit the runtime source and declarations, then run that extension’s build and tests. For example:

```sh
node Cameras/Tween3D/build-extension.mjs
node Cameras/Tween3D/test-tween3d.mjs
node Materials/MaterialMaster/test-material-suite.mjs
node tools/extension-importer/test-importer.mjs
```

The [extension importer](tools/extension-importer/README.md) discovers the new category folders automatically. The [runtime harness](tools/gdjs-harness/README.md) and [benchmark tools](demos/bench/) support isolated checks without controlling the desktop.

## Other workspace folders

- [docs](docs/): audits, plans, and the [old-to-new folder map](docs/extension-layout.json).
- [tools](tools/): build, import, packaging, and test utilities.
- [demos](demos/): examples and rendering benchmarks.
- [reference](reference/): research and source references.
- [published](published/README.md): existing release artifacts, including standalone extensions without a source folder here.
- `The Last Crossing/`: unfinished game project, separate from the extension catalog.

See [README-STRUCTURE.md](README-STRUCTURE.md) for the complete folder map. Check each extension’s metadata and license before distribution.
