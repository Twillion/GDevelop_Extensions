# 3D Outline (Model & Cube) Extension for GDevelop 5

A high-performance 3D outline, silhouette highlight, and edge contour extension for **GDevelop 5**. Designed specifically for 3D Models (`Scene3D::Model3DObject`, static and animated) and 3D Cubes (`Scene3D::Cube3DObject`).

![3D Outline Icon](icon.svg)

---

## Features

- **3 Visual Styles**:
  - **Silhouette (Inverted Hull)**: Classic cel-shaded / cartoon outline around the silhouette of the 3D model or box.
  - **Edge Wireframe**: Outlines sharp geometric crease edges and box corners with crisp lines (ideal for cubes, sci-fi props, and selection brackets).
  - **Hull + Edges**: Combined silhouette and feature edge highlight for maximum visual clarity.
- **Tear-Free Cube Outlines**: Standard normal extrusion on a 3D box causes corners to split apart due to disconnected face normals. This extension computes smoothed corner normals across coincident vertices, keeping cube corners and hard edges seamlessly sealed!
- **SkinnedMesh Support**: Automatically binds outline meshes to character skeletons and bone armatures, staying in lockstep with 3D model animations.
- **X-Ray / Visible Through Walls**: Render outlines on top of occluding foreground geometry (crucial for game objectives, loot markers, tactical highlights, and enemy silhouettes).
- **Pulsing Glow Animation**: Built-in sine-wave pulse speed setting for interactive items, quest targets, and alerts.
- **Zero Z-Fighting**: Uses GPU polygon offset and backface culling to ensure smooth, flicker-free rendering.
- **Two Flexible Workflows**:
  1. **Direct Event Actions**: Call `Add 3D outline` directly on any 3D object without attaching a behavior.
  2. **Inspector Behavior**: Add the `Outline 3D` behavior in the object editor to configure defaults in the properties panel.

---

## Quick Start

### Comic ink with light taper

Choose **Hull (Silhouette)** and set **Light taper (%)** to **70** in the behavior. Use a dark outline and place a directional, point, or spot light to one side. The side facing the light becomes thinner while the side facing away keeps the configured thickness. Point and spot lights respect distance falloff and spotlights also respect their cone.

If you add outlines with events, use **Set 3D outline light taper** after **Add 3D outline**. A value of **0** gives a uniform outline. At **100**, sufficiently lit segments can disappear. Light taper affects the silhouette portion of **Hull + Edges**. It uses direct light direction and strength without sampling cast shadow maps.

As of **1.1.1**, silhouette and edge ink follow mesh geometry changes from MeshDeformation, including subdivision and reset.

### 1. Import the Extension
1. In GDevelop, open your project.
2. Go to **Game Settings** > **Extensions** > **Import an extension**.
3. Choose `Effects/Outline3D/Outline3D.json`.

### 2. Highlight an Object on Mouse Hover

In your scene event sheet:

```
Condition:
  The cursor/touch is on Chest3D (or raycast hit)
Action:
  Add 3D outline to Chest3D:
    Color: "255;215;0" (Gold)
    Thickness: 3
    Opacity: 1
    Style: "Hull (Silhouette)"
    Through walls: "no"
    Pulse speed: 2

Condition:
  The cursor/touch is NOT on Chest3D
Action:
  Remove 3D outline from Chest3D
```

---

## Action Reference

### `AddOutline3D` — Add 3D outline
Adds or updates a 3D outline on a 3D model or cube with full visual customization.

| Parameter | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| **Object** | Object | — | Target 3D Model or 3D Cube. |
| **Color** | Color | `255;215;0` | Outline color as RGB string (`"255;215;0"`) or hex (`"#ffd700"`). |
| **Thickness** | Number | `2` | Outline thickness in pixels or screen units. |
| **Opacity** | Number | `1` | Outline opacity from `0` (transparent) to `1` (opaque). |
| **Style** | Selector | `Hull (Silhouette)` | Choose `Hull (Silhouette)`, `Edge Wireframe`, or `Hull + Edges`. |
| **VisibleThroughWalls** | Yes/No | `no` | When enabled, renders on top of occluding geometry (X-Ray mode). |
| **PulseSpeed** | Number | `0` | Animation speed for pulsating intensity (set to `0` for static). |

### `RemoveOutline3D` — Remove 3D outline
Removes the outline from the object and disposes all allocated Three.js shaders, geometries, and materials.

### Runtime Setters
Update individual outline properties on the fly without reconstructing the mesh:
- **Set 3D outline color**: `SetOutlineColor3D(Object, Color)`
- **Set 3D outline thickness**: `SetOutlineThickness3D(Object, Thickness)`
- **Set 3D outline opacity**: `SetOutlineOpacity3D(Object, Opacity)`
- **Set 3D outline visibility**: `SetOutlineVisible3D(Object, Visible)`
- **Set 3D outline pulse speed**: `SetOutlinePulseSpeed3D(Object, PulseSpeed)`
- **Set 3D outline style**: `SetOutlineStyle3D(Object, Style)`
- **Set 3D outline visible through walls**: `SetOutlineVisibleThroughWalls3D(Object, VisibleThroughWalls)`

---

## Condition Reference

- **3D outline is active**: `HasOutline3D(Object)`  
  Returns `true` if an outline is currently attached to the object.
- **3D outline is visible**: `IsOutlineVisible3D(Object)`  
  Returns `true` if the outline is currently enabled and visible.

---

## Expression Reference

- **`OutlineThickness3D(Object)`**: Current outline thickness (number).
- **`OutlineOpacity3D(Object)`**: Current outline opacity (number between 0 and 1).
- **`OutlinePulseSpeed3D(Object)`**: Current pulse animation speed (number).
- **`OutlineColor3D(Object)`**: Current outline color string (e.g. `"255;215;0"`).

---

## `Outline3D` Behavior

You can also attach the **Outline 3D** behavior to any 3D object in the GDevelop editor.

### Properties:
- **Enabled**: Checkbox to toggle the outline.
- **Outline color**: Color picker.
- **Thickness**: Default outline thickness.
- **Opacity**: Transparency level (0 to 1).
- **Style**: Choose between `Hull (Silhouette)`, `Edge Wireframe`, or `Hull + Edges`.
- **Visible through walls**: Toggle X-Ray mode.
- **Pulse speed**: Speed of glowing pulse animation.

---

## Technical Architecture

- **Inverted Hull Cel Shading**: Clones back-facing geometry rendered with `side: THREE.BackSide`. Vertices are extruded in view-space along precomputed smooth corner normals.
- **Crease Edge Extraction**: In `Edge Wireframe` mode, `THREE.EdgesGeometry` extracts feature creases exceeding 28° threshold angles, perfectly highlighting box corners and mechanical edges.
- **Skinning Matrix Synchronisation**: For animated glTF models (`THREE.SkinnedMesh`), the duplicate outline mesh binds to the active `THREE.Skeleton`, allowing smooth character animations to drive the outline directly.
- **Safe Lifecycle & Memory Management**: When an outline is removed or the parent object is destroyed by GDevelop, the extension unbinds meshes and disposes all created materials and buffer geometries.
