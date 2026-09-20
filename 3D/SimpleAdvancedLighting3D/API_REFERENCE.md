# SimpleAdvancedLighting3D — API Reference

Current implementation: object-based **point and spot direct lighting**. This file also records reserved controls from the planned shadow release. Reserved spot PCF/VSM, owned shadow maps, directional CSM, native-sun adoption/suppression, and static shadow caching do not work yet. `IsCastingShadows` on a spot light returns false. Radius is authored in metres (100 GDevelop 3D units per metre); `SpotAngle` is a **half-angle** from axis to cone edge, clamped to 1–89°.

## 1. Custom 3D Objects (`eventsBasedObjects`)

### `ClusteredSpotLight3D`
GDevelop 3D custom object projecting a focused direct-light cone with an in-game-editor wireframe gizmo. Owned shadows are pending.

* **Property Descriptors**:
  * `Intensity` (Number): Brightness multiplier using GDevelop r160 scale (default `20`).
  * `Radius` (Number): Visible reach and attenuation radius in meters (default `2`).
  * `SpotAngle` (Number): Outer cone **half-angle** in degrees ($1^\circ$ to $89^\circ$, default `45`).
  * `Penumbra` (Number): Cone edge softness falloff ($0.0$ to $1.0$, default `0.2`).
  * `ColorMode` (Choice): `RGB` or `Kelvin` (default `RGB`).
  * `Colour` (Color): Light colour in RGB format (`255;244;230`).
  * `TemperatureK` (Number): Temperature in Kelvin ($1000\text{ K}$ to $12000\text{ K}$, default `6500`).
  * `CastShadows` (Boolean): Reserved request for future owned spot maps (default `false`; currently no effect).
  * `ShadowBias` (Number): Offset to eliminate shadow acne and moiré striping (default `0.001`).
  * `ShadowFilter` (Choice): Reserved `Inherit`, `PCF`, or `VSM`; currently no effect.
  * `Mobility` (Choice): `Movable` or `Static`.
* **Actions**:
  * `SetIntensity(Intensity)`: Set brightness multiplier.
  * `SetRadius(Radius)`: Set reach radius in meters.
  * `SetSpotAngle(Angle)`: Set cone outer angle in degrees.
  * `SetColour(Colour)`: Set light RGB colour.
  * `SetTemperatureK(TemperatureK)`: Set physical color temperature in Kelvin.
  * `SetCastShadows(CastShadows)`: Store a reserved future shadow request; no map is rendered.
  * `SetShadowBias(Bias)`: Set shadow acne bias offset.
  * `SetShadowFilter(Filter)`: Store a reserved future filter choice.
* **Conditions**:
  * `IsCastingShadows()`: Always false in this direct-light build.
* **Expressions**:
  * `Intensity()`: Returns current intensity multiplier.
  * `Radius()`: Returns reach radius in meters.
  * `SpotAngle()`: Returns cone angle in degrees.
  * `ShadowBias()`: Returns current shadow bias offset.
  * `TemperatureK()`: Returns color temperature in Kelvin.

---

### `ClusteredPointLight3D`
Native GDevelop 3D custom object radiating light in all directions with an in-editor wireframe octahedron gizmo.

* **Property Descriptors**:
  * `Intensity` (Number): Brightness multiplier (default `20`).
  * `Radius` (Number): Visible reach and attenuation radius in meters (default `2`).
  * `ColorMode` (Choice): `RGB` or `Kelvin` (default `RGB`).
  * `Colour` (Color): Light colour in RGB format (`255;244;230`).
  * `TemperatureK` (Number): Temperature in Kelvin (default `6500`).
  * `ShadowBias` (Number): Offset to eliminate shadow acne (default `0.001`).
  * `Mobility` (Choice): `Movable` or `Static`.
* **Actions**:
  * `SetIntensity(Intensity)`: Set brightness multiplier.
  * `SetRadius(Radius)`: Set reach radius in meters.
  * `SetColour(Colour)`: Set light RGB colour.
  * `SetTemperatureK(TemperatureK)`: Set physical color temperature in Kelvin.
  * `SetShadowBias(Bias)`: Set shadow acne bias offset.
* **Expressions**:
  * `Intensity()`: Returns current intensity multiplier.
  * `Radius()`: Returns reach radius in meters.
  * `ShadowBias()`: Returns current shadow bias offset.
  * `TemperatureK()`: Returns color temperature in Kelvin.

---

### `ClusteredDirectionalLight3D`
Experimental GDevelop 3D custom object using a native Three.js directional light; CSM and automatic native-sun suppression are pending.

* **Property Descriptors**:
  * `Intensity` (Number): Sun brightness multiplier (default `1.0`).
  * `ColorMode` (Choice): `RGB` or `Kelvin` (default `RGB`).
  * `Colour` (Color): Sun colour (`255;250;240`).
  * `TemperatureK` (Number): Color temperature in Kelvin (default `5500`).
  * `CastShadows` (Boolean): Requests native Three.js directional shadows when supported (default `false`); not CSM.
  * `ShadowBias` (Number): Offset to eliminate shadow acne in CSM cascades (default `0.0005`).
  * `CSMCascades` (Choice): Reserved `Auto`, `1`, `2`, `3`, or `4`; currently ignored.
  * `MaxDistance` (Number): Maximum shadow distance in meters (default `100`).
* **Actions**:
  * `SetIntensity(Intensity)`: Set sun brightness multiplier.
  * `SetColour(Colour)`: Set sun colour.
  * `SetTemperatureK(TemperatureK)`: Set color temperature in Kelvin.
  * `SetCastShadows(CastShadows)`: Toggle the native Three.js cast-shadow flag, not CSM.
  * `SetShadowBias(Bias)`: Set shadow acne bias offset for CSM cascades.
  * `SetMaxDistance(MaxDistance)`: Set maximum shadow distance in meters.
* **Conditions**:
  * `IsCastingShadows()`: Reports the configured native Three.js cast-shadow flag, not proof of a rendered CSM.
* **Expressions**:
  * `Intensity()`: Returns current sun intensity multiplier.
  * `MaxDistance()`: Returns maximum shadow distance in meters.
  * `ShadowBias()`: Returns current sun shadow bias offset.
  * `TemperatureK()`: Returns sun color temperature in Kelvin.

---

## 2. Behaviors (`eventsBasedBehaviors`)

### `SimpleShadowObject3D`
Reserved for owned spot/CSM passes. It currently sets native Three.js mesh shadow flags only:
* `CastShadows` (Boolean): Allows mesh to write into spot depth maps and CSM cascades.
* `ReceiveShadows` (Boolean): Standard materials receive shadows.
* `ShadowBias` (Number): Additional receiver/caster bias offset (default `0.0`).
* `Mobility` (Choice): `Movable` or `Static`.

### `SimpleLightingManager3D`
Attach to an object in the scene to configure global presets:
* `Quality` (Choice): `Low`, `Balanced`, `High`, or `Custom`.
* `GlobalIntensity` (Number): Scene-wide multiplier.
* `DefaultFilter` (Choice): Reserved `PCF` or `VSM`; currently no effect on direct lighting.
* `DefaultShadowBias` (Number): Default shadow acne bias fallback for lights (default `0.001`).
* `DirectionalCSM` (Choice): Reserved `Auto`, `Enabled`, or `Disabled`; currently ignored.
* `AdoptNativeSun` (Boolean): Reserved; currently does not upgrade the scene sun.

### `ClusteredLight3D` (Companion Behavior)
Attach to any standard 3D mesh object (e.g. vehicle, weapon) to turn it into a clustered light source. Includes full `ShadowBias` support.

---

## 3. Scene Functions, Actions & Expressions

### Actions
* `SetQuality(Quality)`: Switch quality preset (`Low`, `Balanced`, `High`, `Custom`) at runtime.
* `SetGlobalIntensity(Value)`: Adjust scene-wide light multiplier.
* `SetGlobalShadowFilter(Filter)`: Change default filter (`PCF` | `VSM`).
* `SetGlobalShadowBias(Bias)`: Change scene-wide shadow acne bias fallback.
* `ExplainLighting()`: Output status report to the browser/debug console.

### Conditions
* `IsSupported()`: Checks WebGL2 support.

### Expressions
* `ActiveLightCount()`: Total registered active lights.
* `GlobalShadowBias()`: Returns the global default shadow acne bias offset.
