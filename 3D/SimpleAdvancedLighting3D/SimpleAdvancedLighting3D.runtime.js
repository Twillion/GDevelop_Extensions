/**
 * SimpleAdvancedLighting3D.runtime.js
 *
 * Simplified object-based clustered direct lighting for GDevelop 5 (Three.js WebGL2).
 * Features:
 * - Native GDevelop 3D Custom Objects: ClusteredSpotLight3D, ClusteredPointLight3D, ClusteredDirectionalLight3D
 * - In-editor 3D viewport wireframe gizmos (cone, sphere, directional arrow)
 * - 3D Clustered forward lighting (16x9x16 depth slices, up to 256 lights)
 * - Spot shadow/CSM properties are reserved but their owned passes are not yet implemented
 * - Dual color authoring: Standard RGB or physical Kelvin temperature (1,000K-12,000K)
 * - Mobility authoring hint (caching is not yet implemented)
 * - Shared versioned ShaderChain integration at band 100
 */

var gdjs = (typeof gdjs !== 'undefined' ? gdjs : (typeof globalThis !== 'undefined' ? globalThis.gdjs : window.gdjs)) || {};
if (typeof globalThis !== 'undefined') globalThis.gdjs = gdjs;

(function (gdjs) {
  'use strict';

  // The runtime is embedded in each custom object's creation function. Do not
  // register a second frame callback when another light instance is created.
  const RUNTIME_VERSION = '2026.09.15.directlight.5';
  if (gdjs.__simpleAdvancedLighting3D &&
      gdjs.__simpleAdvancedLighting3D.__runtimeVersion === RUNTIME_VERSION) return;
  if (gdjs.__simpleAdvancedLighting3D &&
      typeof gdjs.__simpleAdvancedLighting3D.__unregisterRuntimeCallbacks === 'function') {
    gdjs.__simpleAdvancedLighting3D.__unregisterRuntimeCallbacks();
  }

  // Conflict guard: SimpleAdvancedLighting3D and AdvancedLighting3D cannot run together in the same scene
  if (gdjs.__advancedLighting3D && gdjs.__advancedLighting3D.isSupported) {
    console.warn('[SimpleAdvancedLighting3D] AdvancedLighting3D is active. SimpleAdvancedLighting3D will remain inert.');
    return;
  }

  /* =========================================================================
   * CONSTANTS & PRESETS
   * ========================================================================= */

  const GRID_X = 16;
  const GRID_Y = 9;
  const GRID_Z = 16;
  const TOTAL_CLUSTERS = GRID_X * GRID_Y * GRID_Z; // 2,304 froxels
  const WORLD_UNITS_PER_METER = 100;
  const MAX_LIGHTS_PER_CLUSTER = 32;
  const INDEX_TEXTURE_WIDTH = 2048;

  const MAX_LIGHTS_FLOOR = 64;
  const MAX_LIGHTS_DEFAULT = 128;
  const MAX_LIGHTS_CEILING = 256;

  const QUALITY_PRESETS = {
    Low: {
      maxLights: 64,
      lightsPerCluster: 16,
      shadowSlots: 0,
      shadowMapSize: 512,
      csmCascades: 0,
      csmMapSize: 1024,
      filter: 'PCF',
    },
    Balanced: {
      maxLights: 128,
      lightsPerCluster: 24,
      shadowSlots: 2,
      shadowMapSize: 512,
      csmCascades: 2,
      csmMapSize: 1024,
      filter: 'PCF',
    },
    High: {
      maxLights: 256,
      lightsPerCluster: 32,
      shadowSlots: 4,
      shadowMapSize: 1024,
      csmCascades: 3,
      csmMapSize: 2048,
      filter: 'VSM',
    },
    Custom: {
      maxLights: 128,
      lightsPerCluster: 24,
      shadowSlots: 2,
      shadowMapSize: 512,
      csmCascades: 2,
      csmMapSize: 1024,
      filter: 'PCF',
    },
  };

  /* =========================================================================
   * COLOR UTILITIES (KELVIN & RGB)
   * ========================================================================= */

  /**
   * Fast empirical Kelvin-to-RGB approximation (Tanner Helland / Kang polynomial)
   * Converts temperature in Kelvin (1000K-12000K) to linear RGB.
   */
  function kelvinToLinearRGB(kelvin) {
    const k = Math.max(1000, Math.min(12000, Number(kelvin) || 6500)) / 100;
    let r, g, b;

    if (k <= 66) {
      r = 255;
      g = 99.4708025861 * Math.log(k) - 161.1195681661;
      b = k <= 19 ? 0 : 138.5177312231 * Math.log(k - 10) - 305.0447927307;
    } else {
      r = 329.698727446 * Math.pow(k - 60, -0.1332047592);
      g = 288.1221695283 * Math.pow(k - 60, -0.0755148492);
      b = 255;
    }

    // Clamp to [0, 1] sRGB
    const sR = Math.max(0, Math.min(255, r)) / 255;
    const sG = Math.max(0, Math.min(255, g)) / 255;
    const sB = Math.max(0, Math.min(255, b)) / 255;

    // Convert sRGB to linear RGB
    const toLinear = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
    return [toLinear(sR), toLinear(sG), toLinear(sB)];
  }

  function parseRGBStringToLinear(rgbStr) {
    if (!rgbStr) return [1, 1, 1];
    const parts = rgbStr.split(';').map((v) => Math.max(0, Math.min(255, parseInt(v, 10) || 0)) / 255);
    const toLinear = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
    return [toLinear(parts[0] || 0), toLinear(parts[1] || 0), toLinear(parts[2] || 0)];
  }

  // AdvancedLighting3D's direct-light records use normalized authored RGB.
  function linearToAuthoredRGB(linear) {
    return linear.map((c) => c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055);
  }

  function distanceSqToAABB(aabbs, at, x, y, z) {
    let sum = 0;
    for (let axis = 0; axis < 3; axis++) {
      const v = axis === 0 ? x : axis === 1 ? y : z;
      const lo = aabbs[at + axis];
      const hi = aabbs[at + axis + 3];
      const d = v < lo ? lo - v : v > hi ? v - hi : 0;
      sum += d * d;
    }
    return sum;
  }

  /* =========================================================================
   * SCENE LIGHTING STATE & MANAGER
   * ========================================================================= */

  class SimpleLightingSceneState {
    constructor(runtimeScene) {
      this.runtimeScene = runtimeScene;
      this.quality = 'Balanced';
      this.globalIntensity = 1.0;
      this.defaultFilter = 'PCF';
      this.defaultShadowBias = 0.001;
      this.directionalCSMMode = 'Auto';
      this.adoptNativeSun = false;

      // Custom quality overrides
      this.customMaxLights = 128;
      this.customLightsPerCluster = 24;
      this.customShadowSlots = 2;
      this.customShadowMapSize = 512;
      this.customCSMCascades = 2;
      this.customCSMMapSize = 1024;
      this.customUpdatesPerFrame = 1;

      // Active registries
      this.lights = new Set();
      this.casters = new Set();
      this.sunObject = null;

      // Clustered GPU resources
      this.isInitialized = false;
      this.gridDimensions = new THREE.Vector3(GRID_X, GRID_Y, GRID_Z);
      this.lightDataTexture = null;
      this.clusterHeaderTexture = null;
      this.clusterIndexTexture = null;

      this.lightDataArray = null;
      this.clusterHeadersArray = null;
      this.clusterIndicesArray = null;
      this.usedIndicesCount = 0;
      this.clusterAABBs = new Float32Array(TOTAL_CLUSTERS * 6);
      this.depthSlices = new Float32Array(GRID_Z + 1);
      this.binCounts = new Uint8Array(TOTAL_CLUSTERS);
      this.binData = new Uint16Array(TOTAL_CLUSTERS * MAX_LIGHTS_PER_CLUSTER);
      this.cachedProjection = '';

      // Shadow pass resources
      this.spotSlots = [];
      this.csmAtlas = null;
      this.csmCascadesCount = 0;
      this.csmMatrices = [];
      this.csmSplits = [];

      // Diagnostics & Metrics
      this.clusterBuildMs = 0;
      this.shadowSelectionMs = 0;
      this.shadowSubmissionMs = 0;
      this.bytesUploadedThisFrame = 0;
      this.shadowMapUpdatesThisFrame = 0;
      this.lastReason = 'OK';
      this.litMaterialCount = 0;
      this.basicMaterialCount = 0;
      this.injectedMaterialCount = 0;
      this._warnedNoLitMaterials = false;

      this.isDirty = true;
      this.installedMaterials = new Set();

      this.initClusterBuffers();
    }

    getEffectiveSettings() {
      const p = QUALITY_PRESETS[this.quality] || QUALITY_PRESETS.Balanced;
      if (this.quality === 'Custom') {
        return {
          maxLights: this.customMaxLights,
          lightsPerCluster: this.customLightsPerCluster,
          shadowSlots: this.customShadowSlots,
          shadowMapSize: this.customShadowMapSize,
          csmCascades: this.customCSMCascades,
          csmMapSize: this.customCSMMapSize,
          filter: this.defaultFilter,
        };
      }
      return {
        maxLights: p.maxLights,
        lightsPerCluster: p.lightsPerCluster,
        shadowSlots: p.shadowSlots,
        shadowMapSize: p.shadowMapSize,
        csmCascades: p.csmCascades,
        csmMapSize: p.csmMapSize,
        filter: this.defaultFilter || p.filter,
      };
    }

    initClusterBuffers() {
      const cfg = this.getEffectiveSettings();
      // 4 RGBA32F texels per light
      this.lightDataArray = new Float32Array(cfg.maxLights * 4 * 4);
      this.lightDataTexture = new THREE.DataTexture(
        this.lightDataArray,
        4,
        cfg.maxLights,
        THREE.RGBAFormat,
        THREE.FloatType
      );
      this.lightDataTexture.needsUpdate = true;

      // The shader addresses headers as (x + y * GRID_X, z).
      this.clusterHeadersArray = new Uint32Array(TOTAL_CLUSTERS * 2);
      this.clusterHeaderTexture = new THREE.DataTexture(
        this.clusterHeadersArray,
        GRID_X * GRID_Y,
        GRID_Z,
        THREE.RGIntegerFormat,
        THREE.UnsignedIntType
      );
      this.clusterHeaderTexture.internalFormat = 'RG32UI';
      this.clusterHeaderTexture.needsUpdate = true;

      // Index texture (R16UI)
      const maxIndexCapacity = TOTAL_CLUSTERS * MAX_LIGHTS_PER_CLUSTER;
      this.clusterIndicesArray = new Uint16Array(maxIndexCapacity);
      this.clusterIndexTexture = new THREE.DataTexture(
        this.clusterIndicesArray,
        INDEX_TEXTURE_WIDTH,
        Math.ceil(maxIndexCapacity / INDEX_TEXTURE_WIDTH),
        THREE.RedIntegerFormat,
        THREE.UnsignedShortType
      );
      this.clusterIndexTexture.internalFormat = 'R16UI';
      this.clusterIndexTexture.needsUpdate = true;
      for (const texture of [this.lightDataTexture, this.clusterHeaderTexture, this.clusterIndexTexture]) {
        texture.minFilter = THREE.NearestFilter;
        texture.magFilter = THREE.NearestFilter;
        texture.generateMipmaps = false;
      }

      // Shared Three.js uniforms mapped into ShaderChain
      this.uniforms = {
        u_salLightData: { value: this.lightDataTexture },
        u_salClusterHeaders: { value: this.clusterHeaderTexture },
        u_salClusterIndices: { value: this.clusterIndexTexture },
        u_salGridDim: { value: new THREE.Vector3(GRID_X, GRID_Y, GRID_Z) },
        u_salScreenDim: { value: new THREE.Vector2(1920, 1080) },
        u_salNear: { value: 0.1 },
        u_salFar: { value: 1000.0 },
        u_salGlobalIntensity: { value: 1.0 },
        u_salActiveLights: { value: 0 },
      };

      this.isInitialized = true;
    }

    ensureLightCapacity(requested) {
      const maxLights = Math.max(64, Math.min(256, Math.floor(Number(requested) || 128)));
      if (this.lightDataArray.length === maxLights * 16) return;
      this.lightDataTexture.dispose();
      this.lightDataArray = new Float32Array(maxLights * 16);
      this.lightDataTexture = new THREE.DataTexture(
        this.lightDataArray, 4, maxLights, THREE.RGBAFormat, THREE.FloatType
      );
      this.lightDataTexture.minFilter = THREE.NearestFilter;
      this.lightDataTexture.magFilter = THREE.NearestFilter;
      this.lightDataTexture.generateMipmaps = false;
      this.lightDataTexture.needsUpdate = true;
      this.uniforms.u_salLightData.value = this.lightDataTexture;
    }

    updateClusterAABBs(camera) {
      const fov = camera.fov || 60;
      const aspect = camera.aspect || 16 / 9;
      const zoom = Math.max(0.01, camera.zoom || 1);
      const near = Math.max(0.01, camera.near || 0.1);
      const far = Math.max(near + 1, camera.far || 1000);
      const key = [fov, aspect, zoom, near, far].join(':');
      if (key === this.cachedProjection) return;
      this.cachedProjection = key;
      const tanHalfFov = Math.tan(fov * Math.PI / 360) / zoom;
      for (let k = 0; k <= GRID_Z; k++) {
        this.depthSlices[k] = near * Math.pow(far / near, k / GRID_Z);
      }
      for (let k = 0; k < GRID_Z; k++) {
        const zn = this.depthSlices[k];
        const zf = this.depthSlices[k + 1];
        const xn = zn * tanHalfFov * aspect;
        const xf = zf * tanHalfFov * aspect;
        const yn = zn * tanHalfFov;
        const yf = zf * tanHalfFov;
        for (let j = 0; j < GRID_Y; j++) {
          for (let i = 0; i < GRID_X; i++) {
            const a = (i + j * GRID_X + k * GRID_X * GRID_Y) * 6;
            const x0n = -xn + 2 * i * xn / GRID_X;
            const x1n = -xn + 2 * (i + 1) * xn / GRID_X;
            const x0f = -xf + 2 * i * xf / GRID_X;
            const x1f = -xf + 2 * (i + 1) * xf / GRID_X;
            const y0n = -yn + 2 * j * yn / GRID_Y;
            const y1n = -yn + 2 * (j + 1) * yn / GRID_Y;
            const y0f = -yf + 2 * j * yf / GRID_Y;
            const y1f = -yf + 2 * (j + 1) * yf / GRID_Y;
            this.clusterAABBs[a] = Math.min(x0n, x1n, x0f, x1f);
            this.clusterAABBs[a + 1] = Math.min(y0n, y1n, y0f, y1f);
            this.clusterAABBs[a + 2] = -zf;
            this.clusterAABBs[a + 3] = Math.max(x0n, x1n, x0f, x1f);
            this.clusterAABBs[a + 4] = Math.max(y0n, y1n, y0f, y1f);
            this.clusterAABBs[a + 5] = -zn;
          }
        }
      }
    }

    dispose() {
      if (this.lightDataTexture) { this.lightDataTexture.dispose(); this.lightDataTexture = null; }
      if (this.clusterHeaderTexture) { this.clusterHeaderTexture.dispose(); this.clusterHeaderTexture = null; }
      if (this.clusterIndexTexture) { this.clusterIndexTexture.dispose(); this.clusterIndexTexture = null; }
      this.lights.clear();
      this.casters.clear();
      this.installedMaterials.clear();
      this.sunObject = null;
      this.isInitialized = false;
    }

    registerLight(light) {
      this.lights.add(light);
      if (light._lightType === 'Directional') {
        this.sunObject = light;
      }
      this.isDirty = true;
    }

    unregisterLight(light) {
      this.lights.delete(light);
      if (this.sunObject === light) {
        this.sunObject = null;
      }
      this.isDirty = true;
    }

    registerCaster(caster) {
      this.casters.add(caster);
      this.isDirty = true;
    }

    unregisterCaster(caster) {
      this.casters.delete(caster);
      this.isDirty = true;
    }

    markDirty() {
      this.isDirty = true;
    }
  }

  /* =========================================================================
   * SCENE SINGLETON TRACKER
   * ========================================================================= */

  function getSceneState(runtimeScene) {
    if (!runtimeScene) return null;
    if (!runtimeScene.__salState) {
      runtimeScene.__salState = new SimpleLightingSceneState(runtimeScene);
    }
    return runtimeScene.__salState;
  }

  /* =========================================================================
   * 3D VIEWPORT GIZMO HELPERS (EDITOR ONLY)
   * ========================================================================= */

  function createSpotGizmo(radius, spotAngle) {
    if (typeof THREE === 'undefined') return null;
    const group = new THREE.Group();
    group.name = 'ClusteredSpotLightGizmo';

    const r = Math.max(0.1, radius || 2) * WORLD_UNITS_PER_METER;
    // SpotAngle is the half-angle, matching the actual shader cone.
    const angleRad = Math.min(89, spotAngle || 45) * Math.PI / 180;
    const coneRadius = r * Math.tan(angleRad);

    // Wireframe cone geometry pointing down +Z
    const geometry = new THREE.BufferGeometry();
    const segments = 16;
    const vertices = [];

    // Circle at base
    for (let i = 0; i < segments; i++) {
      const th1 = (i / segments) * Math.PI * 2;
      const th2 = ((i + 1) / segments) * Math.PI * 2;
      vertices.push(
        Math.cos(th1) * coneRadius, Math.sin(th1) * coneRadius, r,
        Math.cos(th2) * coneRadius, Math.sin(th2) * coneRadius, r
      );
    }
    // 4 rays from apex to base
    for (let i = 0; i < 4; i++) {
      const th = (i / 4) * Math.PI * 2;
      vertices.push(0, 0, 0, Math.cos(th) * coneRadius, Math.sin(th) * coneRadius, r);
    }

    geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
    const material = new THREE.LineBasicMaterial({ color: 0xf59e0b, transparent: true, opacity: 0.8 });
    const lines = new THREE.LineSegments(geometry, material);
    group.add(lines);
    return group;
  }

  function createPointGizmo(radius) {
    if (typeof THREE === 'undefined') return null;
    const group = new THREE.Group();
    group.name = 'ClusteredPointLightGizmo';

    const r = Math.max(0.1, radius || 2) * WORLD_UNITS_PER_METER;
    const geometry = new THREE.OctahedronGeometry(r, 0);
    const wireframe = new THREE.WireframeGeometry(geometry);
    const material = new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.8 });
    const lines = new THREE.LineSegments(wireframe, material);
    group.add(lines);
    return group;
  }

  function createDirectionalGizmo() {
    if (typeof THREE === 'undefined') return null;
    const group = new THREE.Group();
    group.name = 'ClusteredDirectionalLightGizmo';

    // Center disc + directional rays
    const ringGeom = new THREE.RingGeometry(0.8, 1.0, 16);
    const ringMat = new THREE.MeshBasicMaterial({ color: 0xfbbf24, side: THREE.DoubleSide });
    const ring = new THREE.Mesh(ringGeom, ringMat);
    group.add(ring);

    const dirGeom = new THREE.BufferGeometry();
    const verts = [
      0, 0, 0,  0, 0, 3,
      0, 0, 3,  0.4, 0, 2.4,
      0, 0, 3, -0.4, 0, 2.4,
      0, 0, 3,  0, 0.4, 2.4,
      0, 0, 3,  0, -0.4, 2.4,
    ];
    dirGeom.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    const linesMat = new THREE.LineBasicMaterial({ color: 0xfbbf24, linewidth: 2 });
    const lines = new THREE.LineSegments(dirGeom, linesMat);
    group.add(lines);

    return group;
  }

  /* =========================================================================
   * BASE RUNTIME OBJECT 3D ADAPTER
   * ========================================================================= */

  const BaseObject3D =
    gdjs.RuntimeObject3D ||
    gdjs.RuntimeObject ||
    class {
      constructor(instanceContainer, objectData) {
        this._instanceContainer = instanceContainer;
        this._x = 0;
        this._y = 0;
        this._z = 0;
        this._width = (objectData && objectData.content && objectData.content.width) || 32;
        this._height = (objectData && objectData.content && objectData.content.height) || 32;
        this._depth = (objectData && objectData.content && objectData.content.depth) || 32;
        this.angle = 0;
        this._rotationX = 0;
        this._rotationY = 0;
        this._hidden = false;
      }
      getX() { return this._x; }
      getY() { return this._y; }
      getZ() { return this._z; }
      setX(x) { this._x = x; if (this._renderer) this._renderer.updatePosition(); }
      setY(y) { this._y = y; if (this._renderer) this._renderer.updatePosition(); }
      setZ(z) { this._z = z; if (this._renderer) this._renderer.updatePosition(); }
      getWidth() { return this._width; }
      getHeight() { return this._height; }
      getDepth() { return this._depth; }
      setWidth(w) { this._width = w; if (this._renderer) this._renderer.updateSize(); }
      setHeight(h) { this._height = h; if (this._renderer) this._renderer.updateSize(); }
      setDepth(d) { this._depth = d; if (this._renderer) this._renderer.updateSize(); }
      getRotationX() { return this._rotationX; }
      getRotationY() { return this._rotationY; }
      getAngle() { return this.angle !== undefined ? this.angle : 0; }
      setRotationX(rx) { this._rotationX = rx; if (this._renderer) this._renderer.updateRotation(); }
      setRotationY(ry) { this._rotationY = ry; if (this._renderer) this._renderer.updateRotation(); }
      setAngle(a) { this.angle = a; if (this._renderer) this._renderer.updateRotation(); }
      getRenderer() { return this._renderer; }
      get3DRendererObject() { return this._renderer ? this._renderer.get3DRendererObject() : null; }
      onDestroy() {}
    };

  /* =========================================================================
   * CUSTOM 3D OBJECT: ClusteredSpotLight3D
   * ========================================================================= */

  class ClusteredSpotLight3DRuntimeObject extends BaseObject3D {
    constructor(instanceContainer, objectData) {
      super(instanceContainer, objectData);
      const content = (objectData && objectData.content) || {};

      this._lightType = 'Spot';
      this._intensity = content.intensity !== undefined ? content.intensity : 20.0;
      this._radius = content.radius !== undefined ? content.radius : 2.0;
      this._spotAngle = content.spotAngle !== undefined ? content.spotAngle : 45.0;
      this._penumbra = content.penumbra !== undefined ? content.penumbra : 0.2;
      this._colorMode = content.colorMode || 'RGB';
      this._color = content.colour || '255;244;230';
      this._temperatureK = content.temperatureK !== undefined ? content.temperatureK : 6500;
      this._castShadows = content.castShadows !== undefined ? !!content.castShadows : true;
      this._shadowBias = content.shadowBias !== undefined ? Number(content.shadowBias) : 0.001;
      this._shadowFilter = content.shadowFilter || 'Inherit';
      this._mobility = content.mobility || 'Movable';

      // Internal cached linear color
      this._linearRGB = [1, 1, 1];
      this.updateComputedColor();

      // Three.js visual gizmo
      this._threeObject3D = createSpotGizmo(this._radius, this._spotAngle);
      this._renderer = {
        get3DRendererObject: () => this._threeObject3D,
        updatePosition: () => this.syncTransform(),
        updateRotation: () => this.syncTransform(),
        updateSize: () => {},
      };

      const scene = instanceContainer.getScene ? instanceContainer.getScene() : instanceContainer;
      const state = getSceneState(scene);
      if (state) state.registerLight(this);
    }

    updateComputedColor() {
      if (this._colorMode === 'Kelvin') {
        this._linearRGB = kelvinToLinearRGB(this._temperatureK);
      } else {
        this._linearRGB = parseRGBStringToLinear(this._color);
      }
    }

    syncTransform() {
      if (!this._threeObject3D) return;
      this._threeObject3D.position.set(this.getX(), this.getY(), this.getZ());
      const radX = (this.getRotationX() * Math.PI) / 180;
      const radY = (this.getRotationY() * Math.PI) / 180;
      const radZ = (this.getAngle() * Math.PI) / 180;
      this._threeObject3D.rotation.set(radX, radY, radZ, 'ZYX');

      const scene = this._instanceContainer.getScene ? this._instanceContainer.getScene() : this._instanceContainer;
      const state = getSceneState(scene);
      if (state) state.markDirty();
    }

    onDestroy() {
      const scene = this._instanceContainer.getScene ? this._instanceContainer.getScene() : this._instanceContainer;
      const state = getSceneState(scene);
      if (state) state.unregisterLight(this);
    }

    // Public Getters & Setters
    getIntensity() { return this._intensity; }
    setIntensity(val) { this._intensity = Number(val) || 0; this.syncTransform(); }
    getRadius() { return this._radius; }
    setRadius(val) { this._radius = Math.max(0.1, Number(val) || 0); this.syncTransform(); }
    getSpotAngle() { return this._spotAngle; }
    setSpotAngle(val) { this._spotAngle = Math.max(1, Math.min(89, Number(val) || 45)); this.syncTransform(); }
    getColorMode() { return this._colorMode; }
    setColorMode(mode) { this._colorMode = mode; this.updateComputedColor(); this.syncTransform(); }
    getColour() { return this._color; }
    setColour(col) { this._color = col; this.updateComputedColor(); this.syncTransform(); }
    getTemperatureK() { return this._temperatureK; }
    setTemperatureK(k) { this._temperatureK = k; this.updateComputedColor(); this.syncTransform(); }
    isCastingShadow() { return this._castShadows; }
    setCastShadows(enable) { this._castShadows = !!enable; this.syncTransform(); }
    getShadowBias() { return this._shadowBias; }
    setShadowBias(val) { this._shadowBias = Number(val) || 0.001; this.syncTransform(); }
    getShadowFilter() { return this._shadowFilter; }
    setShadowFilter(filter) { this._shadowFilter = filter; this.syncTransform(); }
    getMobility() { return this._mobility; }
    setMobility(mob) { this._mobility = mob; this.syncTransform(); }
  }

  /* =========================================================================
   * CUSTOM 3D OBJECT: ClusteredPointLight3D
   * ========================================================================= */

  class ClusteredPointLight3DRuntimeObject extends BaseObject3D {
    constructor(instanceContainer, objectData) {
      super(instanceContainer, objectData);
      const content = (objectData && objectData.content) || {};

      this._lightType = 'Point';
      this._intensity = content.intensity !== undefined ? content.intensity : 20.0;
      this._radius = content.radius !== undefined ? content.radius : 2.0;
      this._colorMode = content.colorMode || 'RGB';
      this._color = content.colour || '255;244;230';
      this._temperatureK = content.temperatureK !== undefined ? content.temperatureK : 6500;
      this._shadowBias = content.shadowBias !== undefined ? Number(content.shadowBias) : 0.001;
      this._mobility = content.mobility || 'Movable';

      this._linearRGB = [1, 1, 1];
      this.updateComputedColor();

      this._threeObject3D = createPointGizmo(this._radius);
      this._renderer = {
        get3DRendererObject: () => this._threeObject3D,
        updatePosition: () => this.syncTransform(),
        updateRotation: () => this.syncTransform(),
        updateSize: () => {},
      };

      const scene = instanceContainer.getScene ? instanceContainer.getScene() : instanceContainer;
      const state = getSceneState(scene);
      if (state) state.registerLight(this);
    }

    updateComputedColor() {
      if (this._colorMode === 'Kelvin') {
        this._linearRGB = kelvinToLinearRGB(this._temperatureK);
      } else {
        this._linearRGB = parseRGBStringToLinear(this._color);
      }
    }

    syncTransform() {
      if (!this._threeObject3D) return;
      this._threeObject3D.position.set(this.getX(), this.getY(), this.getZ());
      const scene = this._instanceContainer.getScene ? this._instanceContainer.getScene() : this._instanceContainer;
      const state = getSceneState(scene);
      if (state) state.markDirty();
    }

    onDestroy() {
      const scene = this._instanceContainer.getScene ? this._instanceContainer.getScene() : this._instanceContainer;
      const state = getSceneState(scene);
      if (state) state.unregisterLight(this);
    }

    getIntensity() { return this._intensity; }
    setIntensity(val) { this._intensity = Number(val) || 0; this.syncTransform(); }
    getRadius() { return this._radius; }
    setRadius(val) { this._radius = Math.max(0.1, Number(val) || 0); this.syncTransform(); }
    getColorMode() { return this._colorMode; }
    setColorMode(mode) { this._colorMode = mode; this.updateComputedColor(); this.syncTransform(); }
    getColour() { return this._color; }
    setColour(col) { this._color = col; this.updateComputedColor(); this.syncTransform(); }
    getTemperatureK() { return this._temperatureK; }
    setTemperatureK(k) { this._temperatureK = k; this.updateComputedColor(); this.syncTransform(); }
    getShadowBias() { return this._shadowBias; }
    setShadowBias(val) { this._shadowBias = Number(val) || 0.001; this.syncTransform(); }
  }

  /* =========================================================================
   * CUSTOM 3D OBJECT: ClusteredDirectionalLight3D
   * ========================================================================= */

  class ClusteredDirectionalLight3DRuntimeObject extends BaseObject3D {
    constructor(instanceContainer, objectData) {
      super(instanceContainer, objectData);
      const content = (objectData && objectData.content) || {};

      this._lightType = 'Directional';
      this._intensity = content.intensity !== undefined ? content.intensity : 1.0;
      this._colorMode = content.colorMode || 'RGB';
      this._color = content.colour || '255;250;240';
      this._temperatureK = content.temperatureK !== undefined ? content.temperatureK : 5500;
      this._castShadows = content.castShadows !== undefined ? !!content.castShadows : true;
      this._shadowBias = content.shadowBias !== undefined ? Number(content.shadowBias) : 0.0005;
      this._csmCascades = content.csmCascades || 'Auto';
      this._maxDistance = content.maxDistance !== undefined ? content.maxDistance : 100.0;
      this._shadowFilter = content.shadowFilter || 'Inherit';

      this._linearRGB = [1, 1, 1];
      this.updateComputedColor();

      this._threeObject3D = createDirectionalGizmo();
      this._renderer = {
        get3DRendererObject: () => this._threeObject3D,
        updatePosition: () => this.syncTransform(),
        updateRotation: () => this.syncTransform(),
        updateSize: () => {},
      };

      const scene = instanceContainer.getScene ? instanceContainer.getScene() : instanceContainer;
      const state = getSceneState(scene);
      if (state) state.registerLight(this);
    }

    updateComputedColor() {
      if (this._colorMode === 'Kelvin') {
        this._linearRGB = kelvinToLinearRGB(this._temperatureK);
      } else {
        this._linearRGB = parseRGBStringToLinear(this._color);
      }
    }

    syncTransform() {
      if (!this._threeObject3D) return;
      this._threeObject3D.position.set(this.getX(), this.getY(), this.getZ());
      const radX = (this.getRotationX() * Math.PI) / 180;
      const radY = (this.getRotationY() * Math.PI) / 180;
      const radZ = (this.getAngle() * Math.PI) / 180;
      this._threeObject3D.rotation.set(radX, radY, radZ, 'ZYX');

      const scene = this._instanceContainer.getScene ? this._instanceContainer.getScene() : this._instanceContainer;
      const state = getSceneState(scene);
      if (state) state.markDirty();
    }

    onDestroy() {
      const scene = this._instanceContainer.getScene ? this._instanceContainer.getScene() : this._instanceContainer;
      const state = getSceneState(scene);
      if (state) state.unregisterLight(this);
    }

    getIntensity() { return this._intensity; }
    setIntensity(val) { this._intensity = Number(val) || 0; this.syncTransform(); }
    getColorMode() { return this._colorMode; }
    setColorMode(mode) { this._colorMode = mode; this.updateComputedColor(); this.syncTransform(); }
    getColour() { return this._color; }
    setColour(col) { this._color = col; this.updateComputedColor(); this.syncTransform(); }
    getTemperatureK() { return this._temperatureK; }
    setTemperatureK(k) { this._temperatureK = k; this.updateComputedColor(); this.syncTransform(); }
    isCastingShadow() { return this._castShadows; }
    setCastShadows(enable) { this._castShadows = !!enable; this.syncTransform(); }
    getShadowBias() { return this._shadowBias; }
    setShadowBias(val) { this._shadowBias = Number(val) || 0.0005; this.syncTransform(); }
    getMaxDistance() { return this._maxDistance; }
    setMaxDistance(d) { this._maxDistance = Math.max(10, Number(d) || 100); this.syncTransform(); }
  }

  /* =========================================================================
   * GDEVELOP CUSTOM 3D OBJECT (eventsBasedObjects) HOST ADAPTER
   * ========================================================================= */

  const _hostLights = new WeakMap();

  function resolveScene(hostObject, sceneOrContext) {
    // The official Light3D custom objects use object.getInstanceContainer() to
    // access the rendered scene. A context container can instead be the private
    // scene that holds a custom object's placeholder child.
    if (sceneOrContext && typeof sceneOrContext.getLayer === 'function') return sceneOrContext;
    if (hostObject && typeof hostObject.getInstanceContainer === 'function') {
      const container = hostObject.getInstanceContainer();
      if (container) return container.getScene ? container.getScene() : container;
    }
    if (sceneOrContext && typeof sceneOrContext.getInstanceContainer === 'function') {
      const container = sceneOrContext.getInstanceContainer();
      if (container) return container.getScene ? container.getScene() : container;
    }
    if (hostObject && typeof hostObject.getRuntimeScene === 'function') {
      return hostObject.getRuntimeScene();
    }
    return null;
  }

  class HostLightState {
    constructor(hostObject, type, scene) {
      this.hostObject = hostObject;
      this._lightType = type; // 'Spot', 'Point', or 'Directional'
      this.scene = scene;
      this.gizmo = null;
      this.gizmoRadius = null;
      this.gizmoAngle = null;
      this._linearRGB = [1, 1, 1];
      this.light = null;
      const game = scene && typeof scene.getGame === 'function' ? scene.getGame() : null;
      this.editorMode = !!(game && typeof game.isInGameEdition === 'function' && game.isInGameEdition());
      this.editorGroup = null;
      this.editorLight = null;
      this.editorMarker = null;

      this.syncProperties();
      this.initGizmo();
      if (this.editorMode) this.createEditorPreview();

      if (this._lightType === 'Directional' && typeof THREE !== 'undefined' && typeof THREE.DirectionalLight === 'function') {
        this.light = new THREE.DirectionalLight(0xffffff, this._intensity);
        this.light.castShadow = this._castShadows;
        if (this.light.shadow) {
          this.light.shadow.bias = -this._shadowBias;
          this.light.shadow.camera.near = 0.5;
          this.light.shadow.camera.far = this._maxDistance * WORLD_UNITS_PER_METER;
        }
      }

      this.attachGizmo();
    }

    syncProperties() {
      const obj = this.hostObject;
      const read = (name, def) => {
        const cap = name.charAt(0).toUpperCase() + name.slice(1);
        const getter = obj['_get' + cap] || obj['_get' + name];
        if (typeof getter === 'function') {
          const val = getter.call(obj);
          return val !== undefined && val !== null && val !== '' ? val : def;
        }
        return def;
      };
      const readBool = (name, def) => {
        const val = read(name, def);
        return val === true || val === 'true' || val === 1 || val === '1';
      };

      this._intensity = Number(read('Intensity', this._lightType === 'Directional' ? 1.0 : 20.0)) || 0;
      this._radius = Math.max(0.1, Number(read('Radius', 2.0)) || 2.0);
      this._spotAngle = Math.max(1, Math.min(89, Number(read('SpotAngle', 45.0)) || 45.0));
      this._penumbra = Math.max(0, Math.min(1.0, Number(read('Penumbra', 0.2)) || 0.2));
      this._colorMode = String(read('ColorMode', 'RGB'));
      this._color = String(read('Colour', this._lightType === 'Directional' ? '255;250;240' : '255;244;230'));
      this._temperatureK = Number(read('TemperatureK', this._lightType === 'Directional' ? 5500 : 6500)) || 6500;
      this._castShadows = readBool('CastShadows', false);
      this._shadowBias = Number(read('ShadowBias', this._lightType === 'Directional' ? 0.0005 : 0.001));
      if (isNaN(this._shadowBias)) this._shadowBias = this._lightType === 'Directional' ? 0.0005 : 0.001;
      this._shadowFilter = String(read('ShadowFilter', 'Inherit'));
      this._mobility = String(read('Mobility', 'Movable'));
      this._csmCascades = String(read('CSMCascades', 'Auto'));
      this._maxDistance = Math.max(10, Number(read('MaxDistance', 100.0)) || 100.0);

      this.updateComputedColor();
    }

    updateComputedColor() {
      if (this._colorMode === 'Kelvin') {
        this._linearRGB = kelvinToLinearRGB(this._temperatureK);
      } else {
        this._linearRGB = parseRGBStringToLinear(this._color);
      }
    }

    initGizmo() {
      if (this.gizmo && this.gizmoRadius === this._radius &&
          (this._lightType !== 'Spot' || this.gizmoAngle === this._spotAngle)) return;
      if (this.gizmo) {
        if (this.gizmo.parent) this.gizmo.parent.remove(this.gizmo);
        this.disposeGizmo();
      }
      if (this._lightType === 'Spot') {
        this.gizmo = createSpotGizmo(this._radius, this._spotAngle);
      } else if (this._lightType === 'Point') {
        this.gizmo = createPointGizmo(this._radius);
      } else if (this._lightType === 'Directional') {
        this.gizmo = createDirectionalGizmo();
      }
      this.gizmoRadius = this._radius;
      this.gizmoAngle = this._spotAngle;
      if (this.gizmo) this.gizmo.visible = this.editorMode;
    }

    createEditorPreview() {
      if (typeof THREE === 'undefined' || !this.hostObject) return;
      const renderer = typeof this.hostObject.getRenderer === 'function' ? this.hostObject.getRenderer() : null;
      const originalGroup = renderer && renderer._threeGroup;
      const layer = this.scene && this.scene.getLayer
        ? this.scene.getLayer(this.hostObject.getLayer ? this.hostObject.getLayer() : '') : null;
      const layerRenderer = layer && layer.getRenderer ? layer.getRenderer() : null;
      if (originalGroup && originalGroup.__salEditorProxy) {
        this.editorGroup = originalGroup;
        if (!originalGroup.parent && layerRenderer &&
            typeof layerRenderer.add3DRendererObject === 'function') {
          layerRenderer.add3DRendererObject(originalGroup);
        }
      } else if (originalGroup && layerRenderer &&
                 typeof layerRenderer.remove3DRendererObject === 'function' &&
                 typeof layerRenderer.add3DRendererObject === 'function') {
        // Match GDevelop's Light3D editor pattern: the child placeholder stays
        // in the custom object data, but is not the rendered scene helper.
        const helper = new THREE.Group();
        helper.name = `${this._lightType}ClusteredLightEditorHelper`;
        helper.__salEditorProxy = true;
        helper.gdjsRuntimeObject = this.hostObject;
        helper.position.copy(originalGroup.position);
        helper.rotation.copy(originalGroup.rotation);
        helper.scale.copy(originalGroup.scale);
        layerRenderer.remove3DRendererObject(originalGroup);
        renderer._threeGroup = helper;
        layerRenderer.add3DRendererObject(helper);
        this.editorGroup = helper;
      } else {
        this.editorGroup = originalGroup ||
          (typeof this.hostObject.get3DRendererObject === 'function' ? this.hostObject.get3DRendererObject() : null);
      }
      if (!this.editorGroup) return;
      const color = this._lightType === 'Spot' ? 0xf59e0b : 0x38bdf8;
      if (THREE.Mesh && THREE.SphereGeometry && THREE.MeshBasicMaterial) {
        const marker = new THREE.Mesh(
          new THREE.SphereGeometry(7, 8, 6),
          new THREE.MeshBasicMaterial({ color, fog: false, toneMapped: false })
        );
        marker.name = 'ClusteredLightEditorBulb';
        marker.gdjsRuntimeObject = this.hostObject;
        this.editorGroup.add(marker);
        this.editorMarker = marker;
      }
      if (this._lightType === 'Spot' && THREE.SpotLight) {
        this.editorLight = new THREE.SpotLight(0xffffff, 0);
        this.editorLight.target.position.set(0, 0, 100);
        this.editorGroup.add(this.editorLight);
        this.editorGroup.add(this.editorLight.target);
      } else if (this._lightType === 'Point' && THREE.PointLight) {
        this.editorLight = new THREE.PointLight(0xffffff, 0);
        this.editorGroup.add(this.editorLight);
      }
      this.syncEditorPreview();
    }

    syncEditorPreview() {
      if (!this.editorLight) return;
      const inverseScale = this.scene && typeof this.scene.getRenderer3DInverseWorldScale === 'function'
        ? this.scene.getRenderer3DInverseWorldScale() : 1;
      this.editorLight.intensity = Math.max(0, this._intensity);
      this.editorLight.distance = this._radius * WORLD_UNITS_PER_METER * inverseScale;
      this.editorLight.decay = 2;
      this.editorLight.castShadow = false;
      this.editorLight.color.setRGB(this._linearRGB[0], this._linearRGB[1], this._linearRGB[2]);
      if (this._lightType === 'Spot') {
        this.editorLight.angle = this._spotAngle * Math.PI / 180;
        this.editorLight.penumbra = this._penumbra;
      }
    }

    disposeGizmo() {
      if (!this.gizmo) return;
      const disposeNode = (node) => {
        if (node.geometry && typeof node.geometry.dispose === 'function') node.geometry.dispose();
        if (node.material) {
          const materials = Array.isArray(node.material) ? node.material : [node.material];
          for (const material of materials) {
            if (material && typeof material.dispose === 'function') material.dispose();
          }
        }
        if (node.children) for (const child of node.children) disposeNode(child);
      };
      disposeNode(this.gizmo);
      this.gizmo = null;
    }

    hideChildGizmoMeshes() {
      const obj = this.hostObject;
      if (!obj) return;
      const container = obj._instanceContainer || (typeof obj.getInstanceContainer === 'function' ? obj.getInstanceContainer() : null);
      if (container) {
        const instances = typeof container.getAdhocListOfAllInstances === 'function'
          ? container.getAdhocListOfAllInstances()
          : (typeof container.getInstances === 'function' ? container.getInstances() : []);
        for (let i = 0; i < instances.length; i++) {
          const inst = instances[i];
          if (inst) {
            if (typeof inst.hide === 'function') inst.hide(true);
            if (typeof inst.setIntensity === 'function') inst.setIntensity(0);
            if (typeof inst.get3DRendererObject === 'function') {
              const r3d = inst.get3DRendererObject();
              if (r3d) {
                r3d.visible = false;
                if (r3d.intensity !== undefined) r3d.intensity = 0;
              }
            } else if (typeof inst.getRendererObject === 'function') {
              const r2d = inst.getRendererObject();
              if (r2d) {
                r2d.visible = false;
                if (r2d.intensity !== undefined) r2d.intensity = 0;
              }
            }
          }
        }
      }
    }

    attachGizmo() {
      this.hideChildGizmoMeshes();
      if (this.gizmo && this.hostObject && typeof this.hostObject.get3DRendererObject === 'function') {
        const root = this.hostObject.get3DRendererObject();
        if (root && typeof root.add === 'function' && this.gizmo.parent !== root) {
          root.add(this.gizmo);
        }
      }
      if (this.light && this.scene) {
        const layer = this.scene.getLayer ? this.scene.getLayer('') : null;
        const threeScene = layer && layer.getRenderer && layer.getRenderer().getThreeScene ? layer.getRenderer().getThreeScene() : null;
        if (threeScene && this.light.parent !== threeScene) {
          threeScene.add(this.light);
          if (this.light.target && this.light.target.parent !== threeScene) {
            threeScene.add(this.light.target);
          }
        }
      }
    }

    syncTransform() {
      this.initGizmo();
      this.attachGizmo();
      this.syncEditorPreview();
      if (this.light) {
        this.light.intensity = this._intensity;
        if (this.light.color && typeof this.light.color.setRGB === 'function') {
          this.light.color.setRGB(this._linearRGB[0], this._linearRGB[1], this._linearRGB[2]);
        }
        this.light.castShadow = this._castShadows;
        if (this.light.shadow) {
          this.light.shadow.bias = -this._shadowBias;
          if (this.light.shadow.camera) {
            this.light.shadow.camera.far = this._maxDistance * WORLD_UNITS_PER_METER;
          }
        }
        const wx = this.getX();
        const wy = this.getY();
        const wz = this.getZ();
        this.light.position.set(wx, wy, wz);
        const root = typeof this.hostObject.get3DRendererObject === 'function' ? this.hostObject.get3DRendererObject() : null;
        if (root && typeof root.getWorldDirection === 'function' && typeof THREE !== 'undefined') {
          const dir = new THREE.Vector3();
          root.getWorldDirection(dir);
          this.light.target.position.copy(this.light.position).add(dir);
        }
      }
      const s = getSceneState(this.scene);
      if (s) s.markDirty();
    }

    onDestroy() {
      if (this.editorLight) {
        if (this.editorLight.parent) this.editorLight.parent.remove(this.editorLight);
        if (this.editorLight.target && this.editorLight.target.parent) {
          this.editorLight.target.parent.remove(this.editorLight.target);
        }
        if (typeof this.editorLight.dispose === 'function') this.editorLight.dispose();
        this.editorLight = null;
      }
      if (this.editorMarker) {
        if (this.editorMarker.parent) this.editorMarker.parent.remove(this.editorMarker);
        this.editorMarker.geometry.dispose();
        this.editorMarker.material.dispose();
        this.editorMarker = null;
      }
      if (this.editorGroup && this.editorGroup.__salEditorProxy) {
        const layer = this.scene && this.scene.getLayer
          ? this.scene.getLayer(this.hostObject.getLayer ? this.hostObject.getLayer() : '') : null;
        const layerRenderer = layer && layer.getRenderer ? layer.getRenderer() : null;
        if (layerRenderer && typeof layerRenderer.remove3DRendererObject === 'function') {
          layerRenderer.remove3DRendererObject(this.editorGroup);
        } else if (this.editorGroup.parent) {
          this.editorGroup.parent.remove(this.editorGroup);
        }
        this.editorGroup = null;
      }
      if (this.gizmo && this.gizmo.parent) {
        this.gizmo.parent.remove(this.gizmo);
      }
      this.disposeGizmo();
      if (this.light && this.light.parent) {
        this.light.parent.remove(this.light);
        if (this.light.target && this.light.target.parent) {
          this.light.target.parent.remove(this.light.target);
        }
        if (typeof this.light.dispose === 'function') this.light.dispose();
        this.light = null;
      }
      const s = getSceneState(this.scene);
      if (s) s.unregisterLight(this);
    }

    // Getters & Setters
    getIntensity() { return this._intensity; }
    setIntensity(val) { this._intensity = Math.max(0, Number(val) || 0); this.syncTransform(); }

    getRadius() { return this._radius; }
    setRadius(val) { this._radius = Math.max(0.1, Number(val) || 0); this.syncTransform(); }

    getSpotAngle() { return this._spotAngle; }
    setSpotAngle(val) { this._spotAngle = Math.max(1, Math.min(89, Number(val) || 45)); this.syncTransform(); }

    getPenumbra() { return this._penumbra; }
    setPenumbra(val) { this._penumbra = Math.max(0, Math.min(1.0, Number(val) || 0)); this.syncTransform(); }

    getColorMode() { return this._colorMode; }
    setColorMode(mode) { this._colorMode = mode; this.updateComputedColor(); this.syncTransform(); }

    getColour() { return this._color; }
    setColour(col) { this._color = col; this.updateComputedColor(); this.syncTransform(); }

    getTemperatureK() { return this._temperatureK; }
    setTemperatureK(k) { this._temperatureK = Math.max(1000, Math.min(12000, Number(k) || 6500)); this.updateComputedColor(); this.syncTransform(); }

    isCastingShadow() { return this._castShadows; }
    setCastShadows(enable) { this._castShadows = !!enable; this.syncTransform(); }

    getShadowBias() { return this._shadowBias; }
    setShadowBias(val) {
      this._shadowBias = Number(val);
      if (isNaN(this._shadowBias)) this._shadowBias = this._lightType === 'Directional' ? 0.0005 : 0.001;
      if (this.light && this.light.shadow) {
        this.light.shadow.bias = -this._shadowBias;
      }
      this.syncTransform();
    }

    getShadowFilter() { return this._shadowFilter; }
    setShadowFilter(filter) { this._shadowFilter = filter; this.syncTransform(); }

    getMobility() { return this._mobility; }
    setMobility(mob) { this._mobility = mob; this.syncTransform(); }

    getMaxDistance() { return this._maxDistance; }
    setMaxDistance(d) { this._maxDistance = Math.max(10, Number(d) || 100); this.syncTransform(); }

    // Position & Rotation delegating to hostObject
    getX() { return typeof this.hostObject.getX === 'function' ? this.hostObject.getX() : 0; }
    getY() { return typeof this.hostObject.getY === 'function' ? this.hostObject.getY() : 0; }
    getZ() { return typeof this.hostObject.getZ === 'function' ? this.hostObject.getZ() : 0; }
    getRotationX() { return typeof this.hostObject.getRotationX === 'function' ? this.hostObject.getRotationX() : 0; }
    getRotationY() { return typeof this.hostObject.getRotationY === 'function' ? this.hostObject.getRotationY() : 0; }
    getAngle() { return typeof this.hostObject.getAngle === 'function' ? this.hostObject.getAngle() : (this.hostObject.angle || 0); }

    get3DRendererObject() {
      if (typeof this.hostObject.get3DRendererObject === 'function') {
        return this.hostObject.get3DRendererObject();
      }
      return this.gizmo;
    }
  }

  function initHostLight(hostObject, type, eventsFunctionContext) {
    if (!hostObject) return null;
    let state = _hostLights.get(hostObject);
    if (!state) {
      const scene = resolveScene(hostObject, eventsFunctionContext);
      // An extension re-import can replace this runtime closure while the editor
      // keeps the same scene and host object alive. Remove only the previous
      // state belonging to this host before creating its replacement.
      if (scene) {
        const existingSceneState = getSceneState(scene);
        if (existingSceneState && existingSceneState.lights) {
          for (const prior of Array.from(existingSceneState.lights)) {
            if (prior.hostObject !== hostObject) continue;
            if (typeof prior.onDestroy === 'function') prior.onDestroy();
            else existingSceneState.unregisterLight(prior);
          }
        }
      }
      state = new HostLightState(hostObject, type, scene);
      _hostLights.set(hostObject, state);
      if (scene) {
        const sceneState = getSceneState(scene);
        if (sceneState) sceneState.registerLight(state);
      }
    } else {
      state.syncProperties();
      state.initGizmo();
      state.attachGizmo();
    }
    return state;
  }

  function syncHostLight(hostObject) {
    if (!hostObject) return;
    const state = _hostLights.get(hostObject);
    if (state) {
      // Live authoring changes are read each editor frame. In gameplay, event
      // setters must retain their values instead of being reset from defaults.
      if (state.editorMode) state.syncProperties();
      state.syncTransform();
    }
  }

  function destroyHostLight(hostObject) {
    if (!hostObject) return;
    const state = _hostLights.get(hostObject);
    if (state) {
      state.onDestroy();
      _hostLights.delete(hostObject);
    }
  }

  function getHostLight(hostObject) {
    if (!hostObject) return null;
    return _hostLights.get(hostObject) || null;
  }

  const BaseBehavior =
    gdjs.RuntimeBehavior ||
    class {
      constructor(instanceContainer, behaviorData, owner) {
        this.owner = owner;
        this._instanceContainer = instanceContainer;
      }
    };

  /* =========================================================================
   * BEHAVIOR: SimpleShadowObject3D
   * ========================================================================= */

  class SimpleShadowObject3DRuntimeBehavior extends BaseBehavior {
    constructor(instanceContainer, behaviorData, owner) {
      super(instanceContainer, behaviorData, owner);
      this._castShadows = behaviorData.castShadows !== undefined ? !!behaviorData.castShadows : true;
      this._receiveShadows = behaviorData.receiveShadows !== undefined ? !!behaviorData.receiveShadows : true;
      this._shadowBias = behaviorData.shadowBias !== undefined ? Number(behaviorData.shadowBias) : 0.0;
      this._mobility = behaviorData.mobility || 'Movable';
      this._nativeShadowFlags = new Map();

      const scene = instanceContainer.getScene ? instanceContainer.getScene() : instanceContainer;
      const state = getSceneState(scene);
      if (state) state.registerCaster(this);
      this.applyNativeShadowFlags();
    }

    applyNativeShadowFlags() {
      const root = this.owner && typeof this.owner.get3DRendererObject === 'function'
        ? this.owner.get3DRendererObject() : null;
      if (!root || typeof root.traverse !== 'function') return;
      root.traverse((node) => {
        if (!node.isMesh) return;
        if (!this._nativeShadowFlags.has(node)) {
          this._nativeShadowFlags.set(node, [node.castShadow, node.receiveShadow]);
        }
        node.castShadow = this._castShadows;
        node.receiveShadow = this._receiveShadows;
      });
    }

    doStepPreEvents() {
      this.applyNativeShadowFlags();
    }

    onDestroy() {
      for (const [node, flags] of this._nativeShadowFlags) {
        node.castShadow = flags[0];
        node.receiveShadow = flags[1];
      }
      this._nativeShadowFlags.clear();
      const scene = this._instanceContainer.getScene ? this._instanceContainer.getScene() : this._instanceContainer;
      const state = scene && scene.__salState;
      if (state) state.unregisterCaster(this);
    }

    isCastingShadow() { return this._castShadows; }
    setCastShadows(enable) { this._castShadows = !!enable; this.applyNativeShadowFlags(); }
    isReceivingShadow() { return this._receiveShadows; }
    setReceiveShadows(enable) { this._receiveShadows = !!enable; this.applyNativeShadowFlags(); }
    getShadowBias() { return this._shadowBias; }
    setShadowBias(bias) { this._shadowBias = Number(bias) || 0; }
    getMobility() { return this._mobility; }
    setMobility(mob) { this._mobility = mob; }
  }

  /* =========================================================================
   * BEHAVIOR: SimpleLightingManager3D
   * ========================================================================= */

  class SimpleLightingManager3DRuntimeBehavior extends BaseBehavior {
    constructor(instanceContainer, behaviorData, owner) {
      super(instanceContainer, behaviorData, owner);
      const scene = instanceContainer.getScene ? instanceContainer.getScene() : instanceContainer;
      const state = getSceneState(scene);

      if (state) {
        state.quality = behaviorData.quality || 'Balanced';
        state.globalIntensity = behaviorData.globalIntensity !== undefined ? behaviorData.globalIntensity : 1.0;
        state.defaultFilter = behaviorData.defaultFilter || 'PCF';
        state.defaultShadowBias = behaviorData.defaultShadowBias !== undefined ? Number(behaviorData.defaultShadowBias) : 0.001;
        state.directionalCSMMode = behaviorData.directionalCSM || 'Disabled';
        state.adoptNativeSun = behaviorData.adoptNativeSun !== undefined ? !!behaviorData.adoptNativeSun : false;

        state.customMaxLights = behaviorData.customMaxLights || 128;
        state.customLightsPerCluster = behaviorData.customLightsPerCluster || 24;
        state.customShadowSlots = behaviorData.customShadowSlots !== undefined ? behaviorData.customShadowSlots : 2;
        state.customShadowMapSize = behaviorData.customShadowMapSize || 512;
        state.customCSMCascades = behaviorData.customCSMCascades !== undefined ? behaviorData.customCSMCascades : 2;
        state.customCSMMapSize = behaviorData.customCSMMapSize || 1024;
      }
    }

    getDefaultShadowBias() {
      const scene = this._instanceContainer.getScene ? this._instanceContainer.getScene() : this._instanceContainer;
      const state = getSceneState(scene);
      return state ? (state.defaultShadowBias || 0.001) : 0.001;
    }

    setDefaultShadowBias(val) {
      const scene = this._instanceContainer.getScene ? this._instanceContainer.getScene() : this._instanceContainer;
      const state = getSceneState(scene);
      if (state) {
        state.defaultShadowBias = Math.max(0, Number(val) || 0.001);
        state.markDirty();
      }
    }

    // The shared scene post-events callback ticks lighting once per frame. A
    // manager behavior must not perform a second texture upload of the same bins.
  }

  /* =========================================================================
   * COMPANION BEHAVIOR: ClusteredLight3D
   * ========================================================================= */

  class ClusteredLight3DRuntimeBehavior extends BaseBehavior {
    constructor(instanceContainer, behaviorData, owner) {
      super(instanceContainer, behaviorData, owner);
      this._lightType = behaviorData.type || 'Point';
      this._intensity = behaviorData.intensity !== undefined ? behaviorData.intensity : 20.0;
      this._radius = behaviorData.radius !== undefined ? behaviorData.radius : 2.0;
      this._spotAngle = behaviorData.spotAngle !== undefined ? behaviorData.spotAngle : 45.0;
      this._penumbra = behaviorData.penumbra !== undefined ? behaviorData.penumbra : 0.2;
      this._colorMode = behaviorData.colorMode || 'RGB';
      this._color = behaviorData.colour || '255;244;230';
      this._temperatureK = behaviorData.temperatureK !== undefined ? behaviorData.temperatureK : 6500;
      this._castShadows = behaviorData.castShadows !== undefined ? !!behaviorData.castShadows : false;
      this._shadowBias = behaviorData.shadowBias !== undefined ? Number(behaviorData.shadowBias) : 0.001;
      this._shadowFilter = behaviorData.shadowFilter || 'Inherit';
      this._mobility = behaviorData.mobility || 'Movable';

      this._linearRGB = [1, 1, 1];
      this.updateComputedColor();

      const scene = instanceContainer.getScene ? instanceContainer.getScene() : instanceContainer;
      const state = getSceneState(scene);
      if (state) state.registerLight(this);
    }

    getShadowBias() { return this._shadowBias; }
    setShadowBias(bias) { this._shadowBias = Number(bias) || 0.001; }

    updateComputedColor() {
      if (this._colorMode === 'Kelvin') {
        this._linearRGB = kelvinToLinearRGB(this._temperatureK);
      } else {
        this._linearRGB = parseRGBStringToLinear(this._color);
      }
    }

    getX() { return this.owner.getX(); }
    getY() { return this.owner.getY(); }
    getZ() { return typeof this.owner.getZ === 'function' ? this.owner.getZ() : 0; }
    getRotationX() { return typeof this.owner.getRotationX === 'function' ? this.owner.getRotationX() : 0; }
    getRotationY() { return typeof this.owner.getRotationY === 'function' ? this.owner.getRotationY() : 0; }
    getAngle() { return this.owner.getAngle ? this.owner.getAngle() : 0; }

    onDestroy() {
      const scene = this._instanceContainer.getScene ? this._instanceContainer.getScene() : this._instanceContainer;
      const state = getSceneState(scene);
      if (state) state.unregisterLight(this);
    }
  }

  /* =========================================================================
   * SHADER INJECTION & ENGINE TICK
   * ========================================================================= */

  const INJECTOR_ID = 'simpleadvancedlighting3d';

  function getShaderUniformsGLSL() {
    return `
      uniform highp sampler2D u_salLightData;
      uniform highp usampler2D u_salClusterHeaders;
      uniform highp usampler2D u_salClusterIndices;
      uniform vec3 u_salGridDim;
      uniform vec2 u_salScreenDim;
      uniform float u_salNear;
      uniform float u_salFar;
      uniform float u_salGlobalIntensity;
      uniform int u_salActiveLights;
      #ifdef SAL_HAS_SHADOWS
      uniform highp sampler2DShadow u_salSpotShadows[4];
      uniform mat4 u_salSpotMatrices[4];
      #endif
    `;
  }

  function getShaderLightingGLSL() {
    return `
      // SimpleAdvancedLighting3D Clustered Evaluation
      if (u_salActiveLights > 0) {
        float safeNear = max(0.01, u_salNear);
        float safeFar = max(safeNear + 1.0, u_salFar);
        float clampedDepth = clamp(-geometryPosition.z, safeNear, safeFar);
        float sliceZ = floor(log(clampedDepth / safeNear) / log(safeFar / safeNear) * u_salGridDim.z);
        sliceZ = clamp(sliceZ, 0.0, u_salGridDim.z - 1.0);

        vec2 safeScreenDim = max(vec2(1.0), u_salScreenDim);
        vec2 tileXY = floor(gl_FragCoord.xy / safeScreenDim * u_salGridDim.xy);
        tileXY = clamp(tileXY, vec2(0.0), u_salGridDim.xy - vec2(1.0));
        ivec2 headerCoord = ivec2(int(tileXY.x + tileXY.y * u_salGridDim.x), int(sliceZ));
        uvec2 clusterHeader = texelFetch(u_salClusterHeaders, headerCoord, 0).rg;
        uint lightOffset = clusterHeader.r;
        uint lightCount = clusterHeader.g;

        vec3 clP = geometryPosition;
        vec3 clN = geometryNormal;
        vec3 clV = geometryViewDir;
        float clNdotV = max(dot(clN, clV), 0.0001);
        float clAlpha = material.roughness * material.roughness;

        for (uint i = 0u; i < lightCount; ++i) {
          uint indexEntry = lightOffset + i;
          ivec2 idxCoord = ivec2(int(indexEntry % 2048u), int(indexEntry / 2048u));
          int lightIdx = int(texelFetch(u_salClusterIndices, idxCoord, 0).r);

          vec4 tex0 = texelFetch(u_salLightData, ivec2(0, lightIdx), 0);
          vec4 tex1 = texelFetch(u_salLightData, ivec2(1, lightIdx), 0);
          vec4 tex2 = texelFetch(u_salLightData, ivec2(2, lightIdx), 0);
          vec4 tex3 = texelFetch(u_salLightData, ivec2(3, lightIdx), 0);

          vec3 lightPos = tex0.xyz;
          float radius = tex0.w;
          vec3 lightColor = tex1.rgb;
          float lightType = tex1.w; // 0=Point, 1=Spot
          vec3 spotDir = tex2.xyz;
          float outerCos = tex2.w;
          float innerCos = tex3.x;
          float intensity = tex3.z * u_salGlobalIntensity;

          vec3 toLight = lightPos - clP;
          float dist = length(toLight);
          if (dist > radius || dist <= 0.0001) continue;

          vec3 L = toLight / dist;
          float distMeters = dist / 100.0;
          float radiusMeters = radius / 100.0;
          float window = max(1.0 - pow(distMeters / radiusMeters, 4.0), 0.0);
          float atten = (window * window) / (distMeters * distMeters + 1.0);

          if (lightType > 0.5) {
            float cosAngle = dot(-L, spotDir);
            if (cosAngle < outerCos) continue;
            float spotAtten = clamp((cosAngle - outerCos) / max(innerCos - outerCos, 0.0001), 0.0, 1.0);
            atten *= spotAtten;
          }

          float clNdotL = max(dot(clN, L), 0.0);
          if (clNdotL <= 0.0) continue;
          vec3 H = normalize(clV + L);
          float clNdotH = max(dot(clN, H), 0.0);
          float clVdotH = max(dot(clV, H), 0.0);
          vec3 F = F_Schlick(material.specularColor, material.specularF90, clVdotH);
          float D = D_GGX(clAlpha, clNdotH);
          float Vis = V_GGX_SmithCorrelated(clAlpha, clNdotL, clNdotV);
          vec3 spec = F * (D * Vis);
          vec3 diff = (vec3(1.0) - F) * material.diffuseColor * RECIPROCAL_PI;
          vec3 radiance = lightColor * (intensity * atten * PI);
          reflectedLight.directDiffuse += diff * radiance * clNdotL;
          reflectedLight.directSpecular += spec * radiance * clNdotL;
        }
      }
    `;
  }

  function installShaderChain(state) {
    if (typeof gdjs.__m3dShaderChain === 'undefined') return;
    const chain = gdjs.__m3dShaderChain;

    chain.register({
      id: INJECTOR_ID,
      chunk: 'lights_fragment_begin',
      order: 100,
      isActive: function (mat) {
        return !!(
          mat &&
          (mat.isMeshStandardMaterial ||
            mat.isMeshPhysicalMaterial ||
            mat.type === 'MeshStandardMaterial' ||
            mat.type === 'MeshPhysicalMaterial')
        );
      },
      key: function (mat) {
        return 'SAL3D_V1';
      },
      inject: function (shader, mat) {
        if (state && state.uniforms) {
          for (const key in state.uniforms) {
            shader.uniforms[key] = state.uniforms[key];
          }
        }
        shader.fragmentShader = getShaderUniformsGLSL() + '\n' + shader.fragmentShader;
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <lights_fragment_begin>',
          '#include <lights_fragment_begin>\n' + getShaderLightingGLSL()
        );
      },
    });
  }

  function hookSceneMaterials(runtimeScene, state) {
    const layer = runtimeScene.getLayer ? runtimeScene.getLayer('') : null;
    const threeScene = layer && layer.getRenderer && layer.getRenderer().getThreeScene ? layer.getRenderer().getThreeScene() : null;
    if (!threeScene || typeof gdjs.__m3dShaderChain === 'undefined') return;

    state.litMaterialCount = 0;
    state.basicMaterialCount = 0;
    state.injectedMaterialCount = 0;
    const seenMaterials = new Set();
    threeScene.traverse(function (child) {
      if (child && child.isMesh && child.material) {
        for (let ancestor = child; ancestor; ancestor = ancestor.parent) {
          if (ancestor.visible === false) return;
        }
        const mats = Array.isArray(child.material) ? child.material : [child.material];
        for (let i = 0; i < mats.length; i++) {
          const mat = mats[i];
          if (!mat || seenMaterials.has(mat)) continue;
          seenMaterials.add(mat);
          const standard = mat.isMeshStandardMaterial || mat.isMeshPhysicalMaterial ||
            mat.type === 'MeshStandardMaterial' || mat.type === 'MeshPhysicalMaterial';
          if (standard) state.litMaterialCount++;
          else if (mat.isMeshBasicMaterial || mat.type === 'MeshBasicMaterial') state.basicMaterialCount++;
          if (mat && !state.installedMaterials.has(mat)) {
            if (standard) {
              gdjs.__m3dShaderChain.install(mat);
              state.installedMaterials.add(mat);
            }
          }
          if (standard && gdjs.__m3dShaderChain.injectedIds &&
              gdjs.__m3dShaderChain.injectedIds(mat).includes(INJECTOR_ID)) {
            state.injectedMaterialCount++;
          }
        }
      }
    });
    if (!state.litMaterialCount && state.basicMaterialCount && !state._warnedNoLitMaterials) {
      console.warn('[SimpleAdvancedLighting3D] Visible 3D meshes use Basic (unlit) materials. Set a receiver to Standard to see point/spot lighting.');
      state._warnedNoLitMaterials = true;
    }
    gdjs.__m3dShaderChain.ensureAll();
  }

  function isWebGL2Available(runtimeScene) {
    const game = runtimeScene && runtimeScene.getGame ? runtimeScene.getGame() : null;
    const gameRenderer = game && game.getRenderer ? game.getRenderer() : null;
    const renderer = gameRenderer && gameRenderer.getThreeRenderer
      ? gameRenderer.getThreeRenderer() : null;
    return !!(renderer && renderer.capabilities && renderer.capabilities.isWebGL2);
  }

  /* =========================================================================
   * FRAME TICK & CLUSTER PACKING
   * ========================================================================= */

  function updateFrame(runtimeScene, inEditor) {
    const state = getSceneState(runtimeScene);
    if (!state || !state.isInitialized) return;
    if (gdjs.__advancedLighting3D || !isWebGL2Available(runtimeScene)) {
      state.lastReason = gdjs.__advancedLighting3D
        ? 'ADVANCED_LIGHTING_CONFLICT' : 'WEBGL2_UNAVAILABLE';
      state.uniforms.u_salActiveLights.value = 0;
      for (const light of state.lights) {
        if (light.light) light.light.intensity = 0;
      }
      return;
    }
    state.lastReason = 'OK';

    // The in-game editor has its own post-step loop and never runs scene events.
    // Keep authoring gizmos visible there, but out of normal game renders.
    state.lights.forEach((light) => {
      if (inEditor && light.hostObject) {
        light.syncProperties();
        light.syncTransform();
      }
      if (light.gizmo) light.gizmo.visible = !!inEditor;
    });

    installShaderChain(state);
    hookSceneMaterials(runtimeScene, state);

    const layer = runtimeScene.getLayer ? runtimeScene.getLayer('') : null;
    const camera = layer && layer.getRenderer && layer.getRenderer().getThreeCamera ? layer.getRenderer().getThreeCamera() : null;

    if (!camera) return;
    if (typeof camera.updateMatrixWorld === 'function') camera.updateMatrixWorld(true);
    const threeScene = layer && layer.getRenderer && layer.getRenderer().getThreeScene ? layer.getRenderer().getThreeScene() : null;
    if (threeScene && typeof threeScene.updateMatrixWorld === 'function') threeScene.updateMatrixWorld(true);

    // Sync camera & screen uniforms
    state.uniforms.u_salNear.value = camera.near || 0.1;
    state.uniforms.u_salFar.value = camera.far || 1000.0;
    const game = runtimeScene.getGame ? runtimeScene.getGame() : null;
    const renderer = game && game.getRenderer && game.getRenderer().getThreeRenderer ? game.getRenderer().getThreeRenderer() : null;
    if (renderer && typeof renderer.getDrawingBufferSize === 'function') {
      renderer.getDrawingBufferSize(state.uniforms.u_salScreenDim.value);
    } else {
      const canvas = game && game.getRenderer && game.getRenderer().getCanvas ? game.getRenderer().getCanvas() : null;
      if (canvas && canvas.width && canvas.height) {
        state.uniforms.u_salScreenDim.value.set(canvas.width, canvas.height);
      }
    }
    state.uniforms.u_salGlobalIntensity.value = state.globalIntensity;

    const tStart = performance.now();
    const cfg = state.getEffectiveSettings();
    state.ensureLightCapacity(cfg.maxLights);
    state.updateClusterAABBs(camera);
    state.binCounts.fill(0);
    state.clusterHeadersArray.fill(0);

    // Pack light data
    let lightCount = 0;
    const data = state.lightDataArray;
    data.fill(0);

    state.lights.forEach((light) => {
      if (lightCount >= Math.min(cfg.maxLights, data.length / 16)) return;
      // The scene editor uses a native Three.js preview light for first-class
      // authoring, so do not evaluate the same host light a second time here.
      if (inEditor && light.editorLight) return;
      // The sun is a separate directional source, never a finite clustered point light.
      if (light._lightType === 'Directional' || !(Number(light._intensity) > 0)) return;

      const idx = lightCount * 16;
      // World position to view position
      let vPos;
      if (light.hostObject && typeof light.hostObject.getRenderer === 'function') {
        const hostRenderer = light.hostObject.getRenderer();
        if (hostRenderer && typeof hostRenderer.ensureUpToDate === 'function') hostRenderer.ensureUpToDate();
      }
      const root = typeof light.get3DRendererObject === 'function' ? light.get3DRendererObject() : null;
      if (root && typeof root.getWorldPosition === 'function') {
        const wp = new THREE.Vector3();
        root.getWorldPosition(wp);
        vPos = wp.applyMatrix4(camera.matrixWorldInverse);
      } else {
        const wx = light.getX ? light.getX() : 0;
        const wy = light.getY ? -light.getY() : 0;
        const wz = light.getZ ? light.getZ() : 0;
        vPos = new THREE.Vector3(wx, wy, wz).applyMatrix4(camera.matrixWorldInverse);
      }

      data[idx] = vPos.x;
      data[idx + 1] = vPos.y;
      data[idx + 2] = vPos.z;
      const radius = Math.max(0.1, Number(light._radius) || 2) * WORLD_UNITS_PER_METER;
      data[idx + 3] = radius;

      const authoredRGB = linearToAuthoredRGB(light._linearRGB);
      data[idx + 4] = authoredRGB[0];
      data[idx + 5] = authoredRGB[1];
      data[idx + 6] = authoredRGB[2];
      data[idx + 7] = light._lightType === 'Spot' ? 1.0 : 0.0;

      // Spot direction
      // Match AdvancedLighting3D: SpotAngle is the outer HALF-angle.
      const spotAngle = (light._spotAngle || 45) * (Math.PI / 180);
      const penumbra = light._penumbra !== undefined ? light._penumbra : 0.2;
      const outerCos = Math.cos(spotAngle);
      const innerCos = Math.max(outerCos + 0.0001, Math.cos(spotAngle * (1.0 - penumbra)));

      let viewDir = new THREE.Vector3(0, 0, 1);
      if (root && typeof root.getWorldDirection === 'function') {
        const worldDir = root.getWorldDirection(new THREE.Vector3());
        viewDir = worldDir.transformDirection(camera.matrixWorldInverse).normalize();
      } else if (root && typeof root.matrixWorld !== 'undefined') {
        const worldDir = new THREE.Vector3(0, 0, 1).transformDirection(root.matrixWorld).normalize();
        viewDir = worldDir.transformDirection(camera.matrixWorldInverse).normalize();
      }

      data[idx + 8] = viewDir.x;
      data[idx + 9] = viewDir.y;
      data[idx + 10] = viewDir.z;
      data[idx + 11] = outerCos;

      data[idx + 12] = innerCos;
      data[idx + 13] = light._shadowBias !== undefined ? light._shadowBias : (state.defaultShadowBias || 0.001);
      data[idx + 14] = Number(light._intensity);
      data[idx + 15] = light._mobility === 'Static' ? 1.0 : 0.0;

      // Conservative sphere/AABB binning; the fragment shader applies the spot cone.
      const zNear = Math.max(camera.near || 0.1, -vPos.z - radius);
      const zFar = Math.min(camera.far || 1000, -vPos.z + radius);
      if (zFar >= zNear) {
        const slices = state.depthSlices;
        let first = 0;
        let last = GRID_Z - 1;
        while (first < GRID_Z - 1 && slices[first + 1] < zNear) first++;
        while (last > 0 && slices[last] > zFar) last--;
        for (let k = first; k <= last; k++) {
          for (let j = 0; j < GRID_Y; j++) {
            for (let i = 0; i < GRID_X; i++) {
              const cluster = i + j * GRID_X + k * GRID_X * GRID_Y;
              if (distanceSqToAABB(state.clusterAABBs, cluster * 6, vPos.x, vPos.y, vPos.z) > radius * radius) continue;
              const slot = state.binCounts[cluster];
              if (slot >= Math.min(MAX_LIGHTS_PER_CLUSTER, cfg.lightsPerCluster)) continue;
              state.binData[cluster * MAX_LIGHTS_PER_CLUSTER + slot] = lightCount;
              state.binCounts[cluster] = slot + 1;
            }
          }
        }
      }

      lightCount++;
    });

    state.uniforms.u_salActiveLights.value = lightCount;
    state.lightDataTexture.needsUpdate = true;

    let offset = 0;
    for (let cluster = 0; cluster < TOTAL_CLUSTERS; cluster++) {
      const count = state.binCounts[cluster];
      state.clusterHeadersArray[cluster * 2] = offset;
      state.clusterHeadersArray[cluster * 2 + 1] = count;
      const base = cluster * MAX_LIGHTS_PER_CLUSTER;
      for (let slot = 0; slot < count; slot++) {
        state.clusterIndicesArray[offset++] = state.binData[base + slot];
      }
    }
    state.usedIndicesCount = offset;
    state.clusterHeaderTexture.needsUpdate = true;
    state.clusterIndexTexture.needsUpdate = true;

    state.clusterBuildMs = performance.now() - tStart;
  }

  /* =========================================================================
   * EXTENSION API EXPORTS & REGISTRATION
   * ========================================================================= */

  gdjs.ClusteredSpotLight3D = ClusteredSpotLight3DRuntimeObject;
  gdjs.ClusteredPointLight3D = ClusteredPointLight3DRuntimeObject;
  gdjs.ClusteredDirectionalLight3D = ClusteredDirectionalLight3DRuntimeObject;
  gdjs.SimpleShadowObject3D = SimpleShadowObject3DRuntimeBehavior;
  gdjs.SimpleLightingManager3D = SimpleLightingManager3DRuntimeBehavior;
  gdjs.ClusteredLight3D = ClusteredLight3DRuntimeBehavior;

  // Custom objects are automatically registered by GDevelop's code generator.
  // We register behaviors and global scene post-event hooks below.

  if (gdjs.registerBehavior) {
    gdjs.registerBehavior('SimpleAdvancedLighting3D::SimpleShadowObject3D', SimpleShadowObject3DRuntimeBehavior);
    gdjs.registerBehavior('SimpleAdvancedLighting3D::SimpleLightingManager3D', SimpleLightingManager3DRuntimeBehavior);
    gdjs.registerBehavior('SimpleAdvancedLighting3D::ClusteredLight3D', ClusteredLight3DRuntimeBehavior);
  }

  function doStepPostEvents(runtimeScene) { updateFrame(runtimeScene, false); }
  function doStepInGameEditor(inGameEditor) {
    if (!inGameEditor || typeof inGameEditor.getCurrentScene !== 'function') return;
    const runtimeScene = inGameEditor.getCurrentScene();
    if (runtimeScene && runtimeScene.__salState) updateFrame(runtimeScene, true);
  }
  function cleanupScene(runtimeScene) {
    if (runtimeScene && runtimeScene.__salState) {
      const state = runtimeScene.__salState;
      for (const light of Array.from(state.lights)) {
        if (light.hostObject) destroyHostLight(light.hostObject);
      }
      if (gdjs.__m3dShaderChain) {
        const chain = gdjs.__m3dShaderChain;
        if (typeof chain.unregister === 'function') chain.unregister(INJECTOR_ID);
        for (const material of state.installedMaterials) {
          // Recompile without our uniforms while retaining other ShaderChain users.
          if (typeof chain.install === 'function') chain.install(material);
          material.needsUpdate = true;
        }
      }
      state.dispose();
      delete runtimeScene.__salState;
    }
  }
  if (gdjs.registerRuntimeScenePostEventsCallback) gdjs.registerRuntimeScenePostEventsCallback(doStepPostEvents);
  if (gdjs.registerInGameEditorPostStepCallback) gdjs.registerInGameEditorPostStepCallback(doStepInGameEditor);
  if (gdjs.registerRuntimeSceneUnloadedCallback) gdjs.registerRuntimeSceneUnloadedCallback(cleanupScene);

  gdjs.__simpleAdvancedLighting3D = {
    __installed: true,
    __runtimeVersion: RUNTIME_VERSION,
    __unregisterRuntimeCallbacks: function () {
      if (typeof gdjs._unregisterCallback === 'function') {
        gdjs._unregisterCallback(doStepPostEvents);
        gdjs._unregisterCallback(doStepInGameEditor);
        gdjs._unregisterCallback(cleanupScene);
      }
    },
    getSceneState: getSceneState,
    kelvinToLinearRGB: kelvinToLinearRGB,
    updateFrame: updateFrame,
    doStepInGameEditor: doStepInGameEditor,
    QUALITY_PRESETS: QUALITY_PRESETS,
    initHostLight: initHostLight,
    syncHostLight: syncHostLight,
    destroyHostLight: destroyHostLight,
    getHostLight: getHostLight,
    isSupported: function (scene) {
      return !gdjs.__advancedLighting3D && isWebGL2Available(scene);
    },
    setQuality: function (scene, quality) {
      const s = getSceneState(scene);
      if (s) { s.quality = quality; s.markDirty(); }
    },
    setGlobalIntensity: function (scene, val) {
      const s = getSceneState(scene);
      if (s) s.globalIntensity = Math.max(0, Number(val) || 0);
    },
    setGlobalShadowFilter: function (scene, filter) {
      const s = getSceneState(scene);
      if (s) s.defaultFilter = filter;
    },
    setGlobalShadowBias: function (scene, bias) {
      const s = getSceneState(scene);
      if (s) {
        s.defaultShadowBias = Math.max(0, Number(bias) || 0.001);
        s.markDirty();
      }
    },
    getGlobalShadowBias: function (scene) {
      const s = getSceneState(scene);
      return s ? (s.defaultShadowBias || 0.001) : 0.001;
    },
    explainLighting: function (scene) {
      const s = getSceneState(scene);
      if (!s) return 'Scene not initialized.';
      return `SimpleAdvancedLighting3D Report:\n` +
        `- Active Lights: ${s.lights.size}\n` +
        `- Packed Lights: ${s.uniforms.u_salActiveLights.value}\n` +
        `- Standard Materials: ${s.litMaterialCount}\n` +
        `- Basic Materials: ${s.basicMaterialCount}\n` +
        `- Shader-Injected Materials: ${s.injectedMaterialCount}\n` +
        `- Quality: ${s.quality}\n` +
        `- Shadow Filter: ${s.defaultFilter}\n` +
        `- Cluster Build: ${s.clusterBuildMs.toFixed(2)} ms\n` +
        `- Status: ${s.lastReason}`;
    },
  };
})(gdjs);
