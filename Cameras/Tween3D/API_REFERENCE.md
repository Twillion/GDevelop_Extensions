# Tween 3D (`Tween3D`) — API Reference

Complete specification of Scene/Camera functions, the three behaviors (`Tween3D`, `CameraShot3D`, `PathWaypoint3D`), and the `SplineTrack3D` Custom 3D Object in **v2.6.2**.

Parameters marked with `?` are **optional** in GDevelop events (shown with their default values). Identifier scopes follow GDevelop's required prefixes (`sceneCameraTween3D`, `scenePath3D`, `sceneShot3D`, `objectTween3D`).

---

## Easing Values & Shared Conventions

Every `Easing` parameter accepts any of the **35 standard GDevelop easings**:

`linear`, `easeInQuad`, `easeOutQuad`, `easeInOutQuad`, `easeInCubic`, `easeOutCubic`, `easeInOutCubic`, `easeInQuart`, `easeOutQuart`, `easeInOutQuart`, `easeInQuint`, `easeOutQuint`, `easeInOutQuint`, `easeInSine`, `easeOutSine`, `easeInOutSine`, `easeInExpo`, `easeOutExpo`, `easeInOutExpo`, `easeInCirc`, `easeOutCirc`, `easeInOutCirc`, `easeOutBounce`, `easeInBack`, `easeOutBack`, `easeInOutBack`, `elastic`, `swingFromTo`, `swingFrom`, `swingTo`, `bounce`, `bouncePast`, `easeFromTo`, `easeFrom`, `easeTo`

You can also pass a custom CSS-style Bezier string expression such as `"cubic-bezier(0.22, 1, 0.36, 1)"`. Unknown names warn once and fall back to `linear`.

- **Axis choices (`ForwardAxis`):** `"+X"`, `"-X"`, `"+Y"`, `"-Y"`, `"+Z"`, `"-Z"`.
- **Duration = 0:** Immediately applies the target pose on the creation frame and marks the tween finished (`HasFinished` becomes `true` for named tweens and awaited async tasks resolve).
- **Empty tween `Name` (`""`):** Automatically generates a unique internal ID so fire-and-forget tweens never collide by name (camera tweens still respect per-layer channel replacement). Completed or stopped unnamed entries are automatically released, including immediately completed tweens. Use a non-empty name to query completion or await a particular tween.
- **Closed paths:** A loop requires at least three distinct points. With two distinct points, the path remains an open straight segment, including when `Closed` or a track's `ClosedLoop` is enabled; offsets beyond its endpoints extend along the line.
- **Editing paths during a tween:** Each path tween captures its spline when started. Changed points, loop settings, or track transforms affect new tweens and direct placement calls. Restart a running tween to use the updated path.
- **Channel Auto-Cancellation:** Camera tweens own one or more channels (`Position`, `Rotation`, `FOV`). Starting a camera tween automatically cancels & removes any active tween on the **same layer** whose channels overlap (resolving its awaited tasks without triggering `HasFinished`). Disjoint channels run together in parallel.

---

## 1. Scene & Camera Actions, Conditions, and Expressions

### 3D Camera Shots & Tweens

| Function | Type | Channels | Parameters & Defaults (`?` = optional) | Behavior |
| :--- | :--- | :---: | :--- | :--- |
| **`CutCameraToShot3D`** | Action | Pos, Rot, FOV | `ShotName` (`"Wide"`), `Layer?` (`""`) | Instant cut to a placed **`CameraShot3D`** object (position, orientation, and `FOV > 0`). |
| **`BlendCameraToShot3D`** | Action | Pos, Rot, FOV | `Name` (`"cam_shot"`), `ShotName` (`"Wide"`), `Easing` (`"easeInOutSine"`), `Duration` (`1.0`), `Layer?` (`""`), `TrackMarker?` (`No`) | Smoothly blends camera position, SLERP orientation, and FOV to a placed **`CameraShot3D`** object. |
| **`CutCameraToMarker3D`** | Action | Pos, Rot, FOV | `Marker` (object), `TargetFOV?` (`0`), `Layer?` (`""`), `ForwardAxis?` (`"+X"`) | Instant cut to any 3D marker object (`TargetFOV = 0` keeps current FOV). |
| **`TweenCameraToMarker3D`** | Action | Pos, Rot, FOV | `Name` (`"cam_shot"`), `Marker` (object), `Easing` (`"easeInOutSine"`), `Duration` (`1.0`), `TargetFOV?` (`0`), `Layer?` (`""`), `ForwardAxis?` (`"+X"`), `TrackMarker?` (`No`) | Cuts (`Duration = 0`) or blends camera to a 3D marker object. Set `TrackMarker = Yes` if the marker moves. |
| **`TweenCameraPosition3D`** | Action | Pos | `Name` (`"cam_pos"`), `X` (`0`), `Y` (`0`), `Z` (`200`), `Easing` (`"easeInOutSine"`), `Duration` (`1.0`), `Layer?` (`""`) | Tweens camera `(X, Y, Z)` only; composes with active rotation/look-at/FOV tweens. |
| **`TweenCameraRotation3D`** | Action | Rot | `Name` (`"cam_rot"`), `RotX` (`0`), `RotY` (`0`), `RotZ` (`0`), `Easing` (`"easeInOutSine"`), `Duration` (`1.0`), `Layer?` (`""`) | Shortest-path quaternion SLERP to `(RotX, RotY, RotZ)` degrees; composes with position/FOV tweens. |
| **`TweenCameraFOV`** | Action | FOV | `Name` (`"cam_fov"`), `FOV` (`45`), `Easing` (`"easeInOutSine"`), `Duration` (`1.0`), `Layer?` (`""`) | Tweens perspective FOV in degrees (clamped `1`–`179`). No-op on orthographic layers. |
| **`TweenCameraTransform3D`** | Action | Pos, Rot (+FOV if `>0`) | `Name` (`"cam_shot"`), `X` (`0`), `Y` (`0`), `Z` (`200`), `RotX` (`0`), `RotY` (`0`), `RotZ` (`0`), `Easing` (`"easeInOutSine"`), `Duration` (`1.0`), `TargetFOV?` (`0`), `Layer?` (`""`) | Tweens position, SLERP rotation, and optional FOV (`TargetFOV > 0`; `0` keeps current FOV). |
| **`TweenCameraLookAtPosition3D`** | Action | Rot | `Name` (`"cam_look"`), `TargetX` (`0`), `TargetY` (`0`), `TargetZ` (`0`), `Easing` (`"easeInOutSine"`), `Duration` (`1.0`), `Roll?` (`0`), `Layer?` (`""`) | SLERP camera rotation to aim at `(TargetX, TargetY, TargetZ)` with optional Dutch `Roll` (`°`). |
| **`TweenCameraLookAtObject3D`** | Action | Rot | `Name` (`"cam_look"`), `Target` (object), `Easing` (`"easeInOutSine"`), `Duration` (`1.0`), `OffsetZ?` (`0`), `Roll?` (`0`), `TrackObject?` (`Yes`), `Layer?` (`""`) | SLERP camera rotation to aim at `Target` 3D center + optional `OffsetZ` (e.g. head height). Tracks live movement when `TrackObject = Yes`. |
| **`OrbitCameraAroundPosition3D`** | Action | Pos, Rot | `Name` (`"cam_orbit"`), `CenterX` (`0`), `CenterY` (`0`), `CenterZ` (`0`), `Azimuth` (`45`), `Easing` (`"easeInOutSine"`), `Duration` (`1.5`), `Distance?` (`0`), `Elevation?` (`0`), `Layer?` (`""`) | Orbits around `(CenterX, CenterY, CenterZ)` by relative spherical deltas (`Distance`, `Azimuth`, `Elevation`). |
| **`OrbitCameraAroundObject3D`** | Action | Pos, Rot | `Name` (`"cam_orbit"`), `Target` (object), `Azimuth` (`45`), `Easing` (`"easeInOutSine"`), `Duration` (`1.5`), `Distance?` (`0`), `Elevation?` (`0`), `OffsetZ?` (`0`), `Layer?` (`""`) | Orbits around `Target` 3D center + `OffsetZ` while tracking and keeping it centered. |
| **`PushCameraForward3D`** | Action | Pos | `Name` (`"cam_push"`), `Distance` (`100`), `Easing` (`"easeInOutSine"`), `Duration` (`1.0`), `Layer?` (`""`) | Dolles camera forward (`Distance > 0`) or backward (`Distance < 0`) along its current view direction. |

### 3D Paths (Splines, `SplineTrack3D` & `PathWaypoint3D`)

Paths use **Centripetal Catmull-Rom** interpolation (`alpha = 0.5`, no cusps/loops) with an arc-length table for constant travel speed. Resolution priority for `PathName`: (1) explicit manual points (`AddPathPoint3D` / `LoadPathFromJSON3D`), (2) a live **`SplineTrack3D`** custom 3D object with matching `PathName`, (3) sorted **`PathWaypoint3D`** instances with matching `PathName`.

| Function | Type | Parameters & Defaults (`?` = optional) | Behavior |
| :--- | :--- | :--- | :--- |
| **`ClearPath3D`** | Action | `PathName` (`"dolly_path"`) | Clears manual points stored in `PathName` (allowing **`PathWaypoint3D`** markers under `PathName` to take over if present). |
| **`AddPathPoint3D`** | Action | `PathName` (`"dolly_path"`), `X` (`0`), `Y` (`0`), `Z` (`0`) | Appends a 3D coordinate waypoint to `PathName`. |
| **`AddPathObjectPoint3D`** | Action | `PathName` (`"dolly_path"`), `Object` (object), `OffsetZ?` (`0`) | Appends `Object` 3D center + `OffsetZ` to `PathName`. |
| **`LoadPathFromJSON3D`** | Action | `PathName` (`"dolly_path"`), `JSON` (`"[[0,0,100],[200,100,150],[400,0,120]]"`) | Replaces `PathName` points from JSON (`[[x,y,z], ...]` or `[{"x":...,"y":...,"z":...}, ...]`). |
| **`RebuildPathFromWaypoints3D`** | Action | `PathName` (`"dolly_path"`) | Clears any static path override for `PathName` so spline queries and tweens use live **`PathWaypoint3D`** positions/orders. |
| **`TweenCameraAlongPath3D`** | Action | `Name` (`"cam_path"`), `PathName` (`"dolly_path"`), `Easing` (`"easeInOutSine"`), `Duration` (`2.0`), `FollowTangent?` (`Yes`), `Closed?` (`No`), `Layer?` (`""`), `DistanceOffset?` (`0`), `FractionOffset?` (`0`), `Reverse?` (`No`) | Moves camera along `PathName` at constant speed (with optional arc-length/fraction offsets & reverse travel). Leave `FollowTangent = No` to compose with Look-At. |
| **`TweenCameraAlongPathLookingAtObject3D`** | Action | `Name` (`"cam_dolly"`), `PathName` (`"dolly_path"`), `Target` (object), `Easing` (`"easeInOutSine"`), `Duration` (`2.0`), `OffsetZ?` (`0`), `Closed?` (`No`), `Layer?` (`""`), `DistanceOffset?` (`0`), `FractionOffset?` (`0`), `Reverse?` (`No`) | Moves camera along `PathName` at constant speed while smoothly aiming at `Target` + `OffsetZ` (tracks movement). |
| **`SetCameraPositionOnPath3D`** | Action | `PathName` (`"dolly_path"`), `Progress` (`0`), `DistanceOffset?` (`0`), `FollowTangent?` (`Yes`), `Closed?` (`No`), `Layer?` (`""`) | Immediately places the 3D camera at normalized `Progress` + optional world-unit `DistanceOffset` along `PathName`. |
| **`PathPointCount3D(PathName)`** | Expression | `PathName` | Number of waypoints currently active in `PathName`. |
| **`PathLength3D(PathName, Closed?)`** | Expression | `PathName`, `Closed?` (`No`) | Total spline arc length in world units. |
| **`ShowPathGuide3D`** | Action | `PathName` (`"dolly_path"`), `Closed?` (`No`), `Color?` (`"60;235;120"`), `Thickness?` (`2.2`), `Layer?` (`""`) | Shows a visible 3D tube & waypoint node track for `PathName` on `Layer`. Automatically updates when waypoints or points change. |
| **`HidePathGuide3D`** | Action | `PathName` (`"dolly_path"`) | Hides and disposes the 3D path guide track for `PathName`. |
| **`TogglePathGuide3D`** | Action | `PathName` (`"dolly_path"`), `Closed?` (`No`), `Color?` (`"60;235;120"`), `Thickness?` (`2.2`), `Layer?` (`""`) | Toggles visibility of the 3D path guide track for `PathName`. |
| **`SetAllPathGuidesVisible3D`** | Action | `Visible` (`Yes`) | Shows (`Yes`) or hides (`No`) 3D guide tracks for every known path in the scene (using each path's configured `PathWaypoint3D` loop/color settings). |
| **`PathGuideIsVisible3D`** | Condition | `PathName` (`"dolly_path"`) | True if the 3D path guide track for `PathName` is currently visible. |

### 3D Camera Tween Control

| Function | Type | Parameters & Defaults (`?` = optional) | Behavior |
| :--- | :--- | :--- | :--- |
| **`AwaitCameraTween3D`** | Action (Async) | `Name` (`"cam_shot"`) | Pauses subsequent actions in this event until camera tween `Name` finishes or is cancelled/stopped (resolves immediately if already finished/missing). |
| **`PauseCameraTween3D`** | Action | `Name` (`"cam_shot"`) | Pauses a playing camera tween. |
| **`ResumeCameraTween3D`** | Action | `Name` (`"cam_shot"`) | Resumes a paused camera tween. |
| **`StopCameraTween3D`** | Action | `Name` (`"cam_shot"`), `JumpToEnd?` (`No`) | Stops a camera tween and marks it finished; snaps to target pose if `JumpToEnd = Yes`. |
| **`RemoveCameraTween3D`** | Action | `Name` (`"cam_shot"`) | Deletes a camera tween from the scene (and resolves awaited tasks). |
| **`PauseAllCameraTweens3D`** | Action | `Layer?` (`""`) | Pauses all playing camera tweens on `Layer` (`""` = Base layer). |
| **`ResumeAllCameraTweens3D`** | Action | `Layer?` (`""`) | Resumes all paused camera tweens on `Layer`. |
| **`StopAllCameraTweens3D`** | Action | `JumpToEnd?` (`No`) | Stops all camera tweens across every layer in the scene. |
| **`RemoveAllCameraTweens3D`** | Action | — | Removes all camera tweens across every layer in the scene. |
| **`StopAllCameraTweensOnLayer3D`** | Action | `Layer` (`""`), `JumpToEnd?` (`No`) | Stops all camera tweens on `Layer`. |
| **`RemoveAllCameraTweensOnLayer3D`** | Action | `Layer` (`""`) | Removes all camera tweens on `Layer`. |
| **`CameraTweenExists3D`** | Condition | `Name` (`"cam_shot"`) | True if `Name` exists in the scene. |
| **`CameraTweenIsPlaying3D`** | Condition | `Name` (`"cam_shot"`) | True if `Name` is currently playing (neither paused nor finished). |
| **`AnyCameraTweenIsPlaying3D`** | Condition | — | True if any camera tween in the scene is currently playing. |
| **`CameraTweenHasFinished3D`** | Condition | `Name` (`"cam_shot"`) | True once `Name` has completed or been stopped. |
| **`CameraTweenProgress3D(Name)`** | Expression & Condition | `Name` (`"cam_shot"`) | Normalized progress `0`..`1` (usable both as a numeric expression and numeric comparison condition). |
| **`CameraTweenEasedProgress3D(Name)`** | Expression | `Name` (`"cam_shot"`) | Eased progress value (may overshoot `1` on `easeOutBack`/`elastic`). |
| **`Ease3D(Easing, From, To, Progress)`** | Expression | `Easing` (`"easeInOutSine"`), `From` (`0`), `To` (`1`), `Progress` (`0.5`) | Evaluates any Tween3D easing or `"cubic-bezier(...)"` string. |

---

## 2. `Tween3D` Behavior (for 3D Objects)

Attach **Tween 3D** (`Tween3D::Tween3D`) to any `3D Box`, `3D Model`, or 3D-capable object.

### Properties

| Property | Type | Default | Description |
| :--- | :--- | :---: | :--- |
| **`TimeScale`** | Number | `1` | Speed multiplier for all `Tween3D` tweens on this object (`1` = normal, `0.5` = half speed, `0` = frozen). |

### Behavior Actions — Grouped Like Built-in `Tween` (`Position`, `Rotation`, `Scale`, `Size`, `Transform`)

| Function | Group | Parameters & Defaults (`?` = optional) | Behavior |
| :--- | :---: | :--- | :--- |
| **`TweenPosition3D`** | Position | `Name` (`"move3d"`), `X` (`0`), `Y` (`0`), `Z` (`0`), `Easing` (`"easeInOutSine"`), `Duration` (`1.0`), `DestroyOnFinish?` (`No`) | Tweens object `(X, Y, Z)`. |
| **`TweenAlongPath3D`** | Position | `Name` (`"path3d"`), `PathName` (`"dolly_path"`), `Easing` (`"easeInOutSine"`), `Duration` (`2.0`), `FollowPath?` (`Yes`), `ForwardAxis?` (`"+X"`), `Closed?` (`No`), `DestroyOnFinish?` (`No`), `CenterOnPath?` (`Yes`), `DistanceOffset?` (`0`), `FractionOffset?` (`0`), `Reverse?` (`No`) | Moves object along `PathName` at constant speed with optional world-unit `DistanceOffset`, normalized `FractionOffset`, or `Reverse` travel (wraps cleanly on closed loops). |
| **`TweenAlongPathRange3D`** | Position | `Name` (`"path3d"`), `PathName` (`"dolly_path"`), `StartFraction` (`0`), `EndFraction` (`1`), `Easing` (`"easeInOutSine"`), `Duration` (`2.0`), `FollowPath?` (`Yes`), `ForwardAxis?` (`"+X"`), `Closed?` (`No`), `DestroyOnFinish?` (`No`), `CenterOnPath?` (`Yes`), `DistanceOffset?` (`0`) | Moves object along a custom `StartFraction` → `EndFraction` slice or multi-lap range (`0` to `3`), plus optional `DistanceOffset`. |
| **`SetPositionOnPath3D`** | Position | `PathName` (`"dolly_path"`), `Progress` (`0`), `DistanceOffset?` (`0`), `FollowPath?` (`Yes`), `ForwardAxis?` (`"+X"`), `Closed?` (`No`), `CenterOnPath?` (`Yes`) | Immediately positions object on `PathName` at `Progress` + `DistanceOffset` (ideal for trains synced to `LeadCar.Tween3D::Progress(...)`). |
| **`TweenRotation3D`** | Rotation | `Name` (`"rot3d"`), `RotX` (`0`), `RotY` (`0`), `RotZ` (`0`), `Easing` (`"easeInOutSine"`), `Duration` (`1.0`), `DestroyOnFinish?` (`No`) | Shortest-path SLERP rotation to `(RotX, RotY, RotZ)` degrees (GDevelop `'ZYX'` object convention). |
| **`TweenLookAtPosition3D`** | Rotation | `Name` (`"look3d"`), `TargetX` (`0`), `TargetY` (`0`), `TargetZ` (`0`), `Easing` (`"easeInOutSine"`), `Duration` (`1.0`), `ForwardAxis?` (`"+X"`), `DestroyOnFinish?` (`No`) | SLERP rotates the object so `ForwardAxis` aims at `(TargetX, TargetY, TargetZ)`. |
| **`TweenLookAtObject3D`** | Rotation | `Name` (`"look3d"`), `Target` (object), `Easing` (`"easeInOutSine"`), `Duration` (`1.0`), `OffsetZ?` (`0`), `ForwardAxis?` (`"+X"`), `DestroyOnFinish?` (`No`) | SLERP rotates so `ForwardAxis` tracks `Target` 3D center + `OffsetZ`. |
| **`TweenUniformScale3D`** | Scale | `Name` (`"scale3d"`), `Scale` (`1`), `Easing` (`"easeInOutSine"`), `Duration` (`1.0`), `DestroyOnFinish?` (`No`), `ScaleFromCenter?` (`Yes`) | Uniform exponential X/Y/Z scaling toward `Scale` (anchored around the object's 3D center when `ScaleFromCenter = Yes`). |
| **`TweenScale3D`** | Scale | `Name` (`"scale3d"`), `ScaleX` (`1`), `ScaleY` (`1`), `ScaleZ` (`1`), `Easing` (`"easeInOutSine"`), `Duration` (`1.0`), `Exponential?` (`Yes`), `ScaleFromCenter?` (`Yes`), `DestroyOnFinish?` (`No`) | Tweens `(ScaleX, ScaleY, ScaleZ)` (clamped `>= 0.0001`). Supports exponential interpolation and 3D center anchor. |
| **`TweenSize3D`** | Size | `Name` (`"size3d"`), `Width` (`100`), `Height` (`100`), `Depth` (`100`), `Easing` (`"easeInOutSine"`), `Duration` (`1.0`), `DestroyOnFinish?` (`No`) | Tweens `(Width, Height, Depth)` (clamped `>= 0.0001`). |
| **`TweenToObject3D`** | Transform | `Name` (`"match3d"`), `Target` (object), `Easing` (`"easeInOutSine"`), `Duration` (`1.0`), `IncludePosition?` (`Yes`), `IncludeRotation?` (`Yes`), `IncludeScale?` (`Yes`), `DestroyOnFinish?` (`No`) | Interpolates position, SLERP rotation, and/or XYZ scale to match `Target`. |

### Behavior Actions, Conditions & Expressions — Object Tween Control

| Function | Type | Parameters & Defaults (`?` = optional) | Behavior |
| :--- | :--- | :--- | :--- |
| **`AwaitTween3D`** | Action (Async) | `Name` (`"move3d"`) | Pauses subsequent actions in this event until tween `Name` finishes or is removed/stopped. |
| **`PauseTween3D`** | Action | `Name` (`"move3d"`) | Pauses the named tween on this object. |
| **`ResumeTween3D`** | Action | `Name` (`"move3d"`) | Resumes the named tween on this object. |
| **`StopTween3D`** | Action | `Name` (`"move3d"`), `JumpToEnd?` (`No`) | Stops the named tween (snaps to end pose and runs `DestroyOnFinish` only if `JumpToEnd = Yes`). |
| **`RemoveTween3D`** | Action | `Name` (`"move3d"`) | Removes the named tween from this object. |
| **`StopAllTweens3D`** | Action | `JumpToEnd?` (`No`) | Stops all tweens on this object. |
| **`RemoveAllTweens3D`** | Action | — | Removes all tweens on this object. |
| **`SetTimeScale3D`** | Action | `Scale` (`1.0`) | Sets the object's 3D tween speed multiplier (`>= 0`). |
| **`Exists`** | Condition | `Name` (`"move3d"`) | True if `Name` exists on this object. |
| **`IsPlaying`** | Condition | `Name` (`"move3d"`) | True if `Name` is currently playing on this object. |
| **`AnyIsPlaying`** | Condition | — | True if any `Tween3D` tween is currently playing on this object. |
| **`HasFinished`** | Condition | `Name` (`"move3d"`) | True once `Name` has completed on this object. |
| **`Progress(Name)`** | Expression & Condition | `Name` (`"move3d"`) | Raw normalized progress `0`..`1` (usable as numeric expression and comparison condition). |
| **`EasedProgress(Name)`** | Expression | `Name` (`"move3d"`) | Eased progress value. |
| **`TimeScale()`** | Expression | — | Current `TimeScale` multiplier on this object. |

---

## 3. `CameraShot3D` Behavior (Camera Framing Markers)

Attach **`CameraShot3D`** (`Tween3D::CameraShot3D`) to any `3D Box` or placed marker object to turn it into a named camera shot (`CutCameraToShot3D`, `BlendCameraToShot3D`).

### Properties

| Property | Type | Default | Description |
| :--- | :--- | :---: | :--- |
| **`ShotName`** | String | `"Wide"` | Shot identifier referenced by `CutCameraToShot3D` / `BlendCameraToShot3D`. |
| **`FOV`** | Number | `45` | Target perspective FOV in degrees (`0` keeps current camera FOV). |
| **`ForwardAxis`** | Choice | `"+X"` | Local axis pointing in camera view direction (`"+X"`, `"-X"`, `"+Y"`, `"-Y"`, `"+Z"`, `"-Z"`). Matches `InGameCamera3D` (`"+X"`). |
| **`AutoHideOnStart`** | Boolean | `true` | Automatically hides this marker object when the scene starts. |

### Actions & Expressions

| Function | Type | Parameters & Defaults | Description |
| :--- | :--- | :--- | :--- |
| **`SetShotName`** | Action | `ShotName` (`"Wide"`) | Changes this marker's shot name at runtime. |
| **`SetFOV`** | Action | `FOV` (`45`) | Changes this shot marker's target FOV at runtime. |
| **`ShotName()`** | StringExpression | — | Returns the marker's `ShotName`. |
| **`FOV()`** | Expression | — | Returns the marker's `FOV`. |

---

## 4. `PathWaypoint3D` Behavior (Spline Waypoint Markers)

Attach **`PathWaypoint3D`** (`Tween3D::PathWaypoint3D`) to placed `3D Box` markers to define a named spline directly in the Scene Editor without setup events.

### Properties

| Property | Type | Default | Description |
| :--- | :--- | :---: | :--- |
| **`PathName`** | String | `"dolly_path"` | Path name shared across waypoints of the same spline. |
| **`OrderVariable`** | String | `"Order"` | Name of the object/instance Number variable used to sort waypoints along the path (leave empty to use placement order). |
| **`AutoHideOnStart`** | Boolean | `true` | Automatically hides this waypoint object when the scene starts (stays visible in GDevelop's 3D Scene Editor). |
| **`ClosedLoop`** | Boolean | `false` | Marks the waypoint's path as a closed loop for 3D guide lines (both in the 3D Scene Editor and with `SetAllPathGuidesVisible3D`). |
| **`ShowGuideInEditor`** | Boolean | `true` | Draws a live 3D spline guide line connecting this path's waypoints inside GDevelop's 3D Scene Editor. |
| **`GuideColor`** | Color | `60;235;120` | Default RGB color (`"R;G;B"`) of this path's 3D guide line in the editor and at runtime. |

> **Per-instance ordering:** Add a Number object variable named **`Order`** to your waypoint object and set `1, 2, 3, ...` (or decimals like `2.5` for mid-track inserts) on each placed instance in the Scene Editor. Instances without an `Order` variable fall back cleanly to placement order. Optional `PathName`, `ClosedLoop`, and `GuideColor` instance variables also override behavior settings if present.

### Actions & Expressions

| Function | Type | Parameters & Defaults | Description |
| :--- | :--- | :--- | :--- |
| **`SetPathName`** | Action | `PathName` (`"dolly_path"`) | Reassigns this waypoint to another `PathName`. |
| **`SetOrder`** | Action | `Order` (`1`) | Changes this waypoint's sort order along the path. |
| **`PathName()`** | StringExpression | — | Returns the waypoint's `PathName`. |
| **`Order()`** | Expression | — | Returns the waypoint's numeric `Order`. |

---

## 5. `SplineTrack3D` Custom 3D Object (Single-Instance 3D Spline + Editor Toolbar)

Place a **`SplineTrack3D`** (`Tween3D::SplineTrack3D`) object directly in your 3D scene to define an entire spline path as one movable/rotatable/scalable object, editable point-by-point via its built-in **3D Scene Editor floating toolbar**.

### Properties

| Property | Type | Default | Description |
| :--- | :--- | :---: | :--- |
| **`PathName`** | String | `"track_1"` | Path name referenced by `TweenCameraAlongPath3D`, `TweenCameraAlongPathLookingAtObject3D`, and `Tween3D::TweenAlongPath3D`. |
| **`PointsJSON`** | String | `"[[-120,0,0],[0,60,40],[120,0,0]]"` | JSON array of local `[x, y, z]` control points relative to the track's pivot (edited visually via the 3D Editor toolbar). |
| **`ClosedLoop`** | Boolean | `false` | Connects the last control point back to the first as a closed Catmull-Rom loop. |
| **`GuideColor`** | Color | `"60;235;120"` | RGB color (`"R;G;B"`) of the 3D spline guide tube and nodes. |
| **`GuideThickness`** | Number | `2.2` | 3D tube radius in world units. |
| **`ShowGuideInEditor`** | Boolean | `true` | Draws the live 3D spline tube, Start sphere, direction cones, and draggable handles inside GDevelop's 3D Scene Editor. |
| **`ShowGuideAtRuntime`** | Boolean | `false` | Whether the 3D spline guide starts visible at runtime (can always be toggled via actions or `SetAllPathGuidesVisible3D`). |

### Actions, Conditions & Expressions

| Function | Type | Parameters & Defaults | Description |
| :--- | :--- | :--- | :--- |
| **`ShowGuide`** | Action | — | Shows this track's 3D guide tube at runtime. |
| **`HideGuide`** | Action | — | Hides this track's 3D guide tube at runtime. |
| **`ToggleGuide`** | Action | — | Toggles this track's 3D guide tube visibility at runtime. |
| **`IsGuideVisible`** | Condition | — | True if this track's 3D guide tube is currently visible. |
| **`PathName()`** | StringExpression | — | Returns this track's `PathName`. |
| **`PointsJSON()`** | StringExpression | — | Returns this track's local control-points JSON string. |
| **`PointCount()`** | Expression | — | Returns the number of control points in this track. |
| **`Length()`** | Expression | — | Returns the world-space arc length of this track (including whole-track scale). |

### 3D Scene Editor Floating Toolbar

Selecting a `SplineTrack3D` instance in GDevelop's 3D Scene Editor shows vertical elevation drop-lines + ground footprint discs under each control point and opens the floating toolbar:
- **Move Whole Track:** Standard 3D gizmo moves, rotates, and scales the entire spline together.
- **Move Points:** Click a control point to highlight it and reveal an interactive **3-axis gizmo (`X` Red / `Y` Green / `Z` Blue + `XY` square)** for world-axis-locked dragging. These arrows stay aligned with the scene axes when the whole track is rotated, scaled, or flipped. You can also drag handle cubes directly (hold **`Shift`** for vertical **Z**; respects GDevelop grid snap, hold **`Alt`** to temporarily disable). Press **`Delete`/`Backspace`** to delete the active point, or **`Escape`** to return to Whole Track mode.
- **Add Point:** Click directly on the 3D spline tube (green preview) to insert a point mid-segment, or click open space (sky-blue preview + connector line) to append a point.
- **Remove Point:** Click any control-point handle to remove it (minimum 2 points).
- **Undo / Redo (`Ctrl+Z` / `Ctrl+Y` / `Ctrl+Shift+Z` + Toolbar Buttons):** Revert or reapply track point edits, reversals, closed-loop toggles, thickness, and color changes cleanly alongside GDevelop's scene undo for whole-track transforms.
- **Toggle Closed Loop:** Flip open/closed spline loop (automatically synced with path tweens targeting this track).
- **Reverse Track Direction:** Reverses control-point order (`Start` marker + direction cones flip immediately).
- **Guide Tube Thickness Slider & Color Picker:** Adjust tube radius (`0.5`–`12`) and live RGB color; changes persist directly to the object properties.
