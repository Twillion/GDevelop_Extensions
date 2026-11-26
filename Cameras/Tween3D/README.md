# Tween 3D (`Tween3D`)

Full 3D tweening for **GDevelop 5 (Three.js backend)** — designed around GDevelop's built-in 2D `Tween` workflow so **3D layer cameras**, **3D objects** (`Tween3D`, `CameraShot3D`, `PathWaypoint3D`), and **3D Spline Tracks** (`SplineTrack3D` with a built-in 3D Scene Editor floating toolbar) read cleanly in your Event Sheet.

By **Twillion**. Version **2.6.2**.

---

## Install

GDevelop imports extensions through the editor UI:

1. Open your project in GDevelop.
2. Go to **Project manager → Extensions → Import an extension**.
3. Select `Tween3D.json` (if upgrading from v1.0.0, confirm replacing the existing `Tween3D` extension).

Never hand-edit `Tween3D.json` — it is generated from `Tween3D.runtime.js` and `build-extension.mjs`.

### Rebuild & Test

```powershell
node "C:\Users\chris\Documents\Projects & Engine Dev\GDevelop_Extensions\Cameras\Tween3D\build-extension.mjs"
node "C:\Users\chris\Documents\Projects & Engine Dev\GDevelop_Extensions\Cameras\Tween3D\test-tween3d.mjs"
```

---

## What's New in v2.6.2 (World-Axis Checkpoint Editing)

- **World-aligned checkpoint arrows:** In Move Points mode, X/Y/Z arrows and the XY handle stay aligned with the scene axes when the track is rotated, scaled, or flipped. Dragging locks movement to those world axes and preserves the track's local control-point storage. Editor grid snapping uses scene coordinates.

## What's New in v2.6.1 (Unnamed Tweens & Two-Point Paths)

- **Independent unnamed tweens:** Empty tween names now generate unique IDs. Object position and rotation tweens can run together, and camera tweens on different layers no longer collide. Camera channel replacement on the same layer still applies. Completed unnamed tweens are automatically released.
- **Consistent two-point paths:** Closed loops require at least three distinct points. A two-point track remains an open straight segment, matching its guide and avoiding a jump back to the start at completion.
- **Path updates:** Running path tweens use the spline captured at their start. Changed points or track transforms are picked up by new tweens and direct path-placement actions; restart an existing tween to use the updated path.

## What's New in v2.6.0 (Multi-Object Path Offsets, Ranges & Train Spacing)

- **`DistanceOffset`, `FractionOffset` & `Reverse` on Path Tweens:** Added optional trailing parameters to `Tween3D::TweenAlongPath3D`, `TweenCameraAlongPath3D`, and `TweenCameraAlongPathLookingAtObject3D` so multiple objects (like train cars or convoys) can ride the exact same `PathName` evenly spaced by world units (`DistanceOffset`, e.g. `-50`, `-100`) or path percentage (`FractionOffset`, e.g. `0.25`, `0.5`, `0.75`), or travel backwards (`Reverse = Yes`). Works seamlessly with non-linear easings and wraps cleanly on closed loops.
- **Custom Range Path Tweening (`Tween3D::TweenAlongPathRange3D`):** Animate along any normalized slice or multi-lap range (`StartFraction` → `EndFraction`, plus optional `DistanceOffset`).
- **Direct Path Placement (`Tween3D::SetPositionOnPath3D`, `SetCameraPositionOnPath3D`):** Snap any 3D object or camera directly to `Progress` + `DistanceOffset` on a path — ideal for locking trailing train cars directly to `LeadCar.Tween3D::Progress(...)` or driving conveyors by speed/distance.
- **Cached Spline Lookup Tables:** Compiled arc-length splines are cached per scene and automatically invalidated if waypoints or `SplineTrack3D` transform/points change.

## What's New in v2.5.1 (`Ctrl+Z` / `Ctrl+Y` Track Undo & Redo)

- **Undo & Redo (`Ctrl+Z`, `Ctrl+Y` / `Ctrl+Shift+Z`, and Toolbar Buttons):** Undoes/redoes point drags, point adds/removes/deletes, direction reverses, closed-loop toggles, color changes, and thickness adjustments per track while properly interleaving with GDevelop's scene undo for whole-track moves. Also fixes `updateObjectProperties` string serialization and GDevelop location-aware `Shift`/`Alt` key detection.

## What's New in v2.5.0 (`SplineTrack3D` 3-Axis Point Gizmo, Drop-Lines & Auto-Synced Loops)

- **3-Axis Point Gizmo (`X` Red / `Y` Green / `Z` Blue + `XY` Plane Square):** Selecting a point in **Move Points** mode spawns a camera-scaled 3D axis gizmo directly at that control point (compensated cleanly even when the whole track is scaled), alongside free handle dragging (`Shift` for vertical Z), **`Delete`/`Backspace`** to delete the active point, and optional GDevelop editor grid snapping (hold **`Alt`** to bypass).
- **Vertical Elevation Drop-Lines & Add-Mode Cues:** Selected tracks display vertical Z drop-lines + ground footprint discs under every control point, a green insert sphere along the tube vs. a sky-blue append line when adding points.
- **Reverse Direction & Tube Thickness Slider:** Flip point flow (`Start` sphere + direction cones) in one click or dial in `GuideThickness` (`0.5`–`12`) directly from the floating toolbar.
- **Automatic `ClosedLoop` Sync:** Path tweens (`TweenAlongPath3D`, `TweenCameraAlongPath3D`, `TweenCameraAlongPathLookingAtObject3D`, `PathLength3D`) now inherit a `SplineTrack3D`'s configured `ClosedLoop` property automatically so editor visuals and runtime motion never drift out of sync, and `stepScene` refreshes tracks even in scenes without camera tweens.

## What's New in v2.4.0 (`SplineTrack3D` Custom 3D Object & Native 3D Editor Toolbar)

- **Single-Instance 3D Spline Track (`SplineTrack3D` Custom 3D Object):** Drop one **`SplineTrack3D`** object into your 3D scene instead of juggling multiple waypoint instances. Move, rotate, or scale the **entire track as one piece** with GDevelop's normal 3D gizmo (`PointsJSON` is stored in local coordinates relative to the track's pivot), and reference its `PathName` directly from `TweenCameraAlongPath3D`, `TweenCameraAlongPathLookingAtObject3D`, or `Tween3D::TweenAlongPath3D`.
- **Native 3D Scene Editor Floating Toolbar:** Selecting any `SplineTrack3D` in GDevelop's 3D Scene Editor opens a built-in floating toolbar right inside the viewport:
  - **Move Whole Track:** Standard GDevelop 3D gizmo to move, rotate, or scale the whole spline at once.
  - **Move Individual Points:** Use world-aligned X/Y/Z arrows or the XY handle, or drag any control-point sphere on the XY plane (hold **`Shift`** to drag vertical **Z** height). The checkpoint arrows stay aligned with the scene when you rotate the track. Press **`Escape`** to return to Whole Track mode.
  - **Add Point:** Click anywhere along the 3D spline tube to insert a point mid-segment, or click open space to append a point.
  - **Remove Point:** Click any control-point handle to delete it (minimum 2 points kept).
  - **Toggle Closed Loop & Guide Color Picker:** Flip open/closed spline loops and change the track color live — all edits persist straight back to the object's properties.

## What's New in v2.3.0 (One-Object-Per-Path `Order` Variables & Direction Cones)

- **One Object per Path via Instance Variables:** Add an `Order` Number variable to a single `PathWaypoint3D` object (e.g. `Path_Loop`), place as many instances as you want in the 3D Scene Editor, and set each instance's `Order` (`1, 2, 3, 4...` — or decimals like `2.5` to insert mid-track). Optional `PathName`, `ClosedLoop`, and `GuideColor` object/instance variables (plus `ShotName` / `FOV` on `CameraShot3D`) also override behavior defaults dynamically.
- **3D Direction Cones & Start Marker:** 3D path guide lines now render a bright white Start sphere at `Order 1` plus directional 3D cones along every spline segment so track flow is unmistakable in both the 3D Scene Editor and runtime.

## What's New in v2.2.0 (3D Path Guide Lines & Editor Previews)

- **Toggleable 3D Path Guide Lines (`ShowPathGuide3D`, `HidePathGuide3D`, `TogglePathGuide3D`, `SetAllPathGuidesVisible3D`, `PathGuideIsVisible3D`):** Render any open or closed Catmull-Rom 3D spline as a visible 3D tube + waypoint sphere markers directly inside the 3D scene at runtime, and turn individual tracks or all tracks on/off cleanly with a single action.
- **Live 3D Scene Editor Guide Previews (`PathWaypoint3D`):** `PathWaypoint3D` now includes **`ClosedLoop`**, **`ShowGuideInEditor`**, and **`GuideColor`** properties so open and closed spline tracks preview live in GDevelop's 3D Scene Editor as you move waypoints, while `AutoHideOnStart` keeps markers visible in the 3D editor and automatically hides them at runtime.
- **Centered Path Gliding (`Tween3D::TweenAlongPath3D` -> `CenterOnPath`):** Optional `CenterOnPath` (`Yes` by default) places 3D objects dead-center along the 3D spline tube instead of offsetting by their top-left corner.
- **Clean 3D Box Scale Tweens:** `TweenScale3D` / `TweenUniformScale3D` scale the underlying Three.js mesh uniformly without triggering `3D Box` UV texture-repeat stretching.

## What's New in v2.1.0 (2D `Tween`-Style UX)

- **Clean 1-Line Event Sentences & Optional Parameters:** Compact 4–11 field dialogs matching built-in 2D `Tween` (`... with easing ... over ...s as ...`), with trailing optional parameters (`Layer`, `TargetFOV`, `ForwardAxis`, `TrackMarker`, `TrackObject`, `Closed`, `DestroyOnFinish`, `ScaleFromCenter`, etc.) defaulting automatically (`""` base layer, `"+X"` forward, `0` = keep FOV).
- **Per-Property Action Groups on `Tween3D`:** Actions are grouped cleanly under **`Position`**, **`Rotation`**, **`Scale`**, **`Size`**, **`Transform`**, and **`Tween Control`**.
- **Native Identifier Autocomplete (`sceneShot3D`, `scenePath3D`, `sceneCameraTween3D`, `objectTween3D`):** All shot names, path names, and tween names appear automatically in dropdown suggestions across actions, conditions, and expressions. Empty tween names auto-generate unique internal IDs for fire-and-forget tweens.
- **Automatic Channel Replacement (Zero `Stop` Spam):** Camera tweens track which channels they own (`Position`, `Rotation`, `FOV`). Starting a new tween automatically cancels conflicting active tweens on the **same layer** (removing superseded entries so they never falsely fire `HasFinished`, while resolving awaited tasks), while **disjoint channels** (e.g. Position + Look-At + FOV) still compose in parallel.
- **`CameraShot3D` Behavior (`CutCameraToShot3D` / `BlendCameraToShot3D`):** Attach `CameraShot3D` to any placed 3D Box/marker in the Scene Editor, configure `ShotName`, `FOV`, `ForwardAxis`, and `AutoHideOnStart`, and switch shots with a single 1-line action (`Blend 3D camera to shot "CloseUp" with easing "easeInOutSine" over 1.2s as "cam_shot"`).
- **`PathWaypoint3D` Behavior:** Attach `PathWaypoint3D` (`PathName`, `Order`, `AutoHideOnStart`) to placed 3D markers in the Scene Editor — `TweenCameraAlongPath3D` and `Tween3D::TweenAlongPath3D` automatically sort and build the spline from them without `ClearPath3D` / `AddPathObjectPoint3D` boilerplate at scene start.
- **Async Cutscene Sequencing (`AwaitCameraTween3D` / `Tween3D::AwaitTween3D`):** GDevelop `async` wait actions pause the event's following actions until a tween finishes.
- **More Ergonomic Helpers:** Added `PushCameraForward3D`, `TweenUniformScale3D`, `PauseAllCameraTweens3D`, `ResumeAllCameraTweens3D`, `StopAllCameraTweens3D`, `RemoveAllCameraTweens3D`, `AnyCameraTweenIsPlaying3D`, `Tween3D::AnyIsPlaying`, and dual numeric/condition progress via `CameraTweenProgress3D` and `Tween3D::Progress`.

---

## Quick Start Recipes

### 1. Visual Scene-Editor Camera Shots (`CameraShot3D`)
1. Place two 3D Box objects in your scene (e.g. `Shot_Wide`, `Shot_CloseUp`), rotate their **`+X` axis** toward the subject (matching `InGameCamera3D`), and attach **`CameraShot3D`**.
2. Set properties on each marker in the editor (`ShotName`: `"Wide"` / `"CloseUp"`, `FOV`: `45` / `28`, `AutoHideOnStart`: `Yes`).
3. In your Events Sheet:
   - Beginning of scene: `Cut 3D camera to shot "Wide"`
   - Key `"2"` pressed: `Blend 3D camera to shot "CloseUp" with easing "easeInOutSine" over 1.2s as "cam_shot"`

No manual `Stop` actions or `Hide` actions needed.

### 2. Async Cutscene Chain (`AwaitCameraTween3D`)
1. `Blend 3D camera to shot "Intro" with easing "easeInOutSine" over 1.5s as "intro"`
2. `Wait until 3D camera tween "intro" finishes`
3. `Push 3D camera forward by 120 with easing "easeOutCubic" over 2.0s as "push"`

### 3. Zero-Code-Setup Spline Dollies (`PathWaypoint3D`)
1. Place 3+ 3D Boxes in the Scene Editor along the camera path and attach **`PathWaypoint3D`** (`PathName`: `"walk_dolly"`, `Order`: `1`, `2`, `3`, ..., `AutoHideOnStart`: `Yes`).
2. Start moving immediately:
   - `Move 3D camera along path "walk_dolly" looking at Player with easing "easeInOutQuad" over 4.0s as "dolly"`
   - (If waypoints move at runtime, call `Rebuild 3D path "walk_dolly" from PathWaypoint3D objects` before starting.)

### 4. Composing Independent Camera Channels Simultaneously
Tweens touching **different channels** on the same layer run together:
- `TweenCameraPosition3D` -> **Position** channel `(X, Y, Z)`
- `TweenCameraLookAtObject3D` -> **Rotation** channel
- `TweenCameraFOV` -> **FOV** channel

Starting `PushCameraForward3D` + `TweenCameraLookAtObject3D` + `TweenCameraFOV` at the same time pushes in while panning and zooming FOV smoothly.

### 5. Stacking with `CameraTweens3D` (Handheld Breathing / Shake)
`Tween3D` steps in `registerRuntimeScenePreEventsCallback` (before events), while `CameraTweens3D` releases its offsets in `doStepPreEvents` and re-applies handheld breathing, leaning, and trauma shake in `doStepPostEvents`. Running both on the same 3D layer works out of the box with zero drift.

> Note: If `CameraTweens3D` has a non-zero `CurrentFOV` / active `BaseFOV`, `CameraTweens3D` owns FOV post-events; disable its FOV override if you want `Tween3D::TweenCameraFOV` to drive FOV instead.

---

## Coordinate Conventions

- **Camera Z & FOV:** Matches GDevelop's `Scene3D` camera (`layer.getCameraZ(fov)` / `setCameraZ(z, fov)`).
- **Camera vs. 3D Object Rotation:** GDevelop internally negates camera `Z` rotation relative to Three.js while keeping 3D object `Angle` un-negated (`'ZYX'` order). `Tween3D` handles both conventions automatically.
- **Three Behaviors & One Custom 3D Object Included:** `Tween3D` (animate any `3D Box` / `3D Model`), `CameraShot3D` (placed camera framing markers), `PathWaypoint3D` (placed spline waypoints), and `SplineTrack3D` (single-instance 3D spline track with a native 3D Scene Editor toolbar). See [API_REFERENCE.md](API_REFERENCE.md) for full details.
