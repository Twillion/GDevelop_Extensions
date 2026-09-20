# SimpleAdvancedLighting3D — simplified object-based 3D lighting

**SimpleAdvancedLighting3D** is an object-based companion to `AdvancedLighting3D` for **GDevelop 5 (Three.js WebGL2)**. It does not replace or modify AdvancedLighting3D.

It introduces 3D custom light objects that you can add from the object menu. Point and spot direct lighting, RGB/Kelvin color, radius, spot cone, penumbra, and in-game-editor wireframe gizmos are implemented. A real Three.js r160/WebGL2 test verifies illumination, radius, aim, and warm Kelvin color.

This is still a direct-light development build, not the shadow-capable release described in [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md). Owned spot shadows, PCF/VSM filtering, CSM, native-sun suppression/adoption, mobility caching, and integrated-GPU performance gates are **not implemented or verified**. Their controls remain visible only as reserved settings and are off by default. The directional custom object is experimental and uses a native Three.js directional light, not CSM. A real GDevelop scene-editor/preview acceptance test is still required.

---

## 🌟 Key Highlights

- **3D Custom Objects**:
  - 🔦 **`ClusteredSpotLight3D`**: Spot direct light with half-angle, penumbra, and radius.
  - 💡 **`ClusteredPointLight3D`**: Omnidirectional point light radiating in all directions.
  - ☀️ **`ClusteredDirectionalLight3D`**: Experimental native sun object; CSM is pending.
- **In-Game Editor 3D Viewport Gizmos**: Wireframe cone, sphere, and directional arrow gizmos. The scene editor uses editor-only native point/spot preview lights so illumination is visible while authoring; gameplay preview uses the clustered lighting path. Static object-editor presentation still needs manual verification.
- **WebGL2 Clustered Forward Lighting**: Up to 256 active lights partitioned into a 3D view-space grid ($16 \times 9 \times 16$ froxels).
- **Dual Color Modes**:
  - **RGB**: Traditional color picker.
  - **Kelvin**: Fast warm-to-cool color-temperature approximation (1,000K to 12,000K; candlelight 1,900K, tungsten 2,800K, daylight 6,500K).
- **Content Mobility**: `Static`/`Movable` is an authoring hint for a future cache; current direct lighting updates every frame.
- **No Complex Baking Required**: SDF, probes, area capsule lights, and contact shadows remain in AdvancedLighting3D.

---

## 🚀 Quick Start Guide

### 1. Add a Light Object
1. Click **Add a new object** in GDevelop.
2. Under the **3D** category, select **3D Clustered Spot Light** (`ClusteredSpotLight3D`).
3. Drag the object into your 3D scene. It uses a built-in 3D cube as its editor placeholder; the clustered runtime light owns gameplay illumination. The placeholder is hidden by the runtime, so this extension does not require the separate `Light3D` extension.
4. Rotate and position the object to aim it. The live cone gizmo is shown in the in-game scene editor, not in normal preview gameplay.

The light affects 3D meshes using a **Standard** material, not **Basic** (which is unlit). For an initial scene test, place a Standard-material box within the 2 m reach; raise the point light above its surface, or aim the spotlight cone toward the surface. The wireframe gizmo shows reach and direction, but surfaces right at the radius boundary receive no illumination.

If you imported an earlier build with a `?` object icon or the 3D editor crashed on placement, re-import the regenerated `SimpleAdvancedLighting3D.json` and create a fresh light object. The earlier build embedded a `Light3D` extension object as its child; this build uses only GDevelop's built-in 3D cube placeholder. Editor placement and 3D controls still require manual acceptance testing in GDevelop.

If a cube stays visible instead of the wireframe light gizmo, the light's creation lifecycle did not complete. Restart the scene editor after re-importing and test a fresh object. If it remains a cube, send the first console error. If the gizmo returns but lighting is dark, the `ExplainLighting` action reports registered/packed lights and Standard/Basic/shader-injected material counts during game preview.

### 2. Configure Lighting & Color
Open the object's properties panel:
- Set **Intensity** (default `20`).
- Set **Radius** (default `2 m`, converted to 200 GDevelop 3D units). Existing authored Radius values are not changed by re-importing.
- For a spotlight, **Spot Half-Angle** is measured from its forward axis to the cone edge; `45°` gives a `90°` full cone.
- Choose **Color Mode**:
  - Select **Kelvin** and enter `2800` for cozy incandescent warmth, or `6500` for clear daylight.
  - Or select **RGB** to pick any custom colour.

### 3. Shadow and sun controls

Keep **Cast Shadows** off on spot lights for now; switching it on does not render an owned shadow map. PCF/VSM controls, the `SimpleShadowObject3D` behavior, and CSM settings are reserved for the planned shadow phase. The experimental directional light does **not** mute the scene sun; use only one sun source to avoid double illumination.

---

## ⚙️ Quality Presets

Configure via the optional `SimpleLightingManager3D` scene behavior:

| Setting | Low | Balanced (Default) | High |
| :--- | :---: | :---: | :---: |
| **Max Registered Lights** | 64 | 128 | 256 |
| **Lights per Cluster** | 16 | 24 | 32 |
| **Lights per cluster** | 16 | 24 | 32 |

Shadow budget values in the manifest are planned settings, not allocated resources in this direct-light build.

---

## 🔍 Diagnostics

If a spot light is not illuminating a surface, check its intensity, radius, aim, material type (`MeshStandardMaterial`/`MeshPhysicalMaterial`), and WebGL2 support. Spot shadows are not expected in this build; `IsCastingShadows` returns false until an owned pass exists.
