/** Object authoring adapters. All point/spot illumination and shadows belong to AdvancedLighting3D. */
(function () {
  if (typeof gdjs === 'undefined' || typeof THREE === 'undefined') return;
  var AL = gdjs.__advancedLighting3D;
  if (!AL || AL.lightObjects) return;
  var hosts = new WeakMap();
  var scenes = new Map();
  var defaults = {
    Intensity: 20, Radius: 2, SpotAngle: 45, Penumbra: 0.2, ColorMode: 'RGB',
    Colour: '255;244;230', TemperatureK: 6500, CastShadows: false,
    ShadowTechnique: 'Auto', ShadowFilter: 'Auto', ShadowMapSize: 1024,
    ShadowMapBias: -0.0005, ShadowNormalBias: 0.02, ShadowBias: 0.02, ShadowMapStatic: false
  };
  function number(value, fallback) {
    var n = Number(value); return Number.isFinite(n) ? n : fallback;
  }
  function boolean(value) { return value === true || value === 'true' || value === 1 || value === '1'; }
  function parentScene(object) {
    var container = object.getInstanceContainer ? object.getInstanceContainer() : null;
    return container && container.getScene ? container.getScene() : container;
  }
  function rootOf(object) {
    var renderer = object.getRenderer && object.getRenderer();
    if (renderer && renderer.ensureUpToDate) renderer.ensureUpToDate();
    return object.get3DRendererObject ? object.get3DRendererObject() : null;
  }
  function worldOf(object, scene) {
    var layer = scene.getLayer(object.getLayer ? object.getLayer() : '');
    var renderer = layer && layer.getRenderer();
    return renderer && renderer.getThreeScene ? renderer.getThreeScene() : null;
  }
  function sceneState(scene) {
    var state = scenes.get(scene);
    if (!state) { state = { objects: new Set(), suns: new Map() }; scenes.set(scene, state); }
    return state;
  }
  function readProperties(state) {
    var changed = false;
    Object.keys(defaults).forEach(function (name) {
      var getter = state.object['_get' + name];
      var value = getter ? getter.call(state.object) :
        (name === 'Intensity' && state.kind === 'Directional' ? 1 : defaults[name]);
      if (value === undefined || value === null || value === '') value = defaults[name];
      if (state.authored[name] !== value) {
        delete state.overrides[name]; state.authored[name] = value;
      }
      value = Object.prototype.hasOwnProperty.call(state.overrides, name) ? state.overrides[name] : value;
      if (state.values[name] !== value) { state.values[name] = value; changed = true; }
    });
    return changed;
  }
  function options(state) {
    var p = state.values;
    var outer = Math.max(1, Math.min(89, number(p.SpotAngle, 45)));
    return {
      lightType: state.kind, intensity: Math.max(0, number(p.Intensity, 20)),
      radius: Math.max(0.01, number(p.Radius, 2)),
      spotOuterAngle: outer, spotInnerAngle: outer * (1 - Math.max(0, Math.min(1, number(p.Penumbra, 0.2)))),
      colorMode: p.ColorMode, lightColor: p.Colour,
      colorTemperature: Math.max(1000, Math.min(12000, number(p.TemperatureK, 6500))),
      emissiveBoost: 1, castShadow: boolean(p.CastShadows), shadowTechnique: p.ShadowTechnique,
      shadowMapFilter: p.ShadowFilter, shadowMapStatic: boolean(p.ShadowMapStatic),
      shadowMapSize: Math.max(128, Math.min(4096, number(p.ShadowMapSize, 1024))),
      shadowMapBias: number(p.ShadowMapBias, -0.0005),
      shadowNormalBias: Math.max(0, number(p.ShadowNormalBias, 0.02)),
      shadowBias: Math.max(0, number(p.ShadowBias, 0.02))
    };
  }
  function isVisible(object) {
    if (object.isVisible && !object.isVisible()) return false;
    var root = rootOf(object);
    for (var node = root; node; node = node.parent) if (!node.visible) return false;
    return true;
  }
  function disposeGizmo(state) {
    if (!state.gizmo) return;
    state.gizmo.removeFromParent();
    state.gizmo.traverse(function (node) {
      if (node.geometry) node.geometry.dispose();
      if (node.material) node.material.dispose();
    });
    state.gizmo = null;
  }
  function syncGizmo(state) {
    var root = rootOf(state.object);
    if (!root) return;
    // Only the private placeholder is hidden. getInstanceContainer() is the OUTER scene.
    var inner = state.object._instanceContainer;
    var children = inner && inner.getObjects ? inner.getObjects('LightGizmo3D') : [];
    children.forEach(function (child) { child.hide(true); });
    var opt = options(state);
    var key = state.kind + ':' + opt.radius + ':' + opt.spotOuterAngle;
    if (key !== state.gizmoKey) { disposeGizmo(state); state.gizmoKey = key; }
    if (!state.gizmo) {
      var r = opt.radius * 100, verts = [], segments = 32;
      for (var i = 0; i < segments; i++) {
        var a = i * Math.PI * 2 / segments, b = (i + 1) * Math.PI * 2 / segments;
        if (state.kind === 'Point') {
          verts.push(r*Math.cos(a),r*Math.sin(a),0,r*Math.cos(b),r*Math.sin(b),0,
            r*Math.cos(a),0,r*Math.sin(a),r*Math.cos(b),0,r*Math.sin(b),
            0,r*Math.cos(a),r*Math.sin(a),0,r*Math.cos(b),r*Math.sin(b));
        } else if (state.kind === 'Spot') {
          // The cone ends on the spherical range boundary, matching attenuation.
          var angle = opt.spotOuterAngle * Math.PI / 180;
          var ring = r * Math.sin(angle), z = r * Math.cos(angle);
          verts.push(ring*Math.cos(a),ring*Math.sin(a),z,ring*Math.cos(b),ring*Math.sin(b),z);
          if (i % 8 === 0) verts.push(0,0,0,ring*Math.cos(a),ring*Math.sin(a),z);
        }
      }
      if (state.kind === 'Directional') verts = [0,0,0,0,0,150,0,0,150,25,0,120,0,0,150,-25,0,120];
      var geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
      state.gizmo = new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({
        color: state.kind === 'Point' ? 0x38bdf8 : 0xf59e0b, transparent: true, opacity: 0.85
      }));
      state.gizmo.name = 'AdvancedLighting3D authoring gizmo';
    }
    if (state.gizmo.parent !== root) root.add(state.gizmo);
    var game = state.scene.getGame && state.scene.getGame();
    state.gizmo.visible = !!(game && game.isInGameEdition && game.isInGameEdition());
  }
  function releaseSun(state) {
    var pool = state.sunPool;
    if (!pool) return;
    state.sunPool = null; pool.owners.delete(state);
    if (pool.owners.size) return;
    if (pool.owned) {
      pool.light.removeFromParent(); pool.light.target.removeFromParent();
      if (pool.light.dispose) pool.light.dispose();
    } else {
      var saved = pool.saved, light = pool.light;
      light.color.copy(saved.color); light.intensity = saved.intensity; light.visible = saved.visible;
      light.position.copy(saved.position); light.target.position.copy(saved.target);
      light.castShadow = saved.castShadow;
      light.updateMatrixWorld(true); light.target.updateMatrixWorld(true);
    }
    sceneState(state.scene).suns.delete(pool.world);
  }
  function syncSun(state) {
    var world = worldOf(state.object, state.scene), root = rootOf(state.object);
    if (state.sunPool && state.sunPool.world !== world) releaseSun(state);
    if (!world || !root) return;
    var pools = sceneState(state.scene).suns, pool = pools.get(world);
    if (!pool) {
      var sun = null;
      world.traverse(function (node) { if (!sun && node.isDirectionalLight && !node.__alCascade) sun = node; });
      pool = { world: world, light: sun, owners: new Set(), owned: !sun };
      if (sun) pool.saved = { color: sun.color.clone(), intensity: sun.intensity, visible: sun.visible,
        position: sun.position.clone(), target: sun.target.position.clone(), castShadow: sun.castShadow };
      else {
        sun = pool.light = new THREE.DirectionalLight();
        sun.castShadow = true; world.add(sun, sun.target);
      }
      pools.set(world, pool);
    }
    pool.owners.add(state); state.sunPool = pool;
    // One visible sun object controls a layer. Several objects never add their brightness.
    var owner = null;
    pool.owners.forEach(function (candidate) { if (!owner && isVisible(candidate.object)) owner = candidate; });
    var light = pool.light;
    if (!owner) { light.intensity = 0; return; }
    var p = owner.values;
    light.visible = true; light.intensity = Math.max(0, number(p.Intensity, 1));
    if (p.ColorMode === 'Kelvin') {
      var rgb = AL.kelvinToRGB(number(p.TemperatureK, 6500));
      light.color.setRGB(rgb[0], rgb[1], rgb[2]);
    } else {
      var color = AL.parseColor(p.Colour, [255,244,230]);
      light.color.setRGB(color[0]/255, color[1]/255, color[2]/255, THREE.SRGBColorSpace);
    }
    var hostRoot = rootOf(owner.object);
    hostRoot.updateWorldMatrix(true, false);
    var position = owner.position, direction = owner.direction;
    hostRoot.getWorldPosition(position); hostRoot.getWorldDirection(direction);
    light.position.copy(light.parent ? light.parent.worldToLocal(position.clone()) : position);
    position.add(direction);
    light.target.position.copy(light.target.parent ? light.target.parent.worldToLocal(position) : position);
    light.updateMatrixWorld(true); light.target.updateMatrixWorld(true);
  }
  function sync(state) {
    var changed = readProperties(state);
    if (state.kind !== 'Directional') {
      if (!state.__alLight) AL.registerLight(state.scene, state.object, state, options(state));
      else if (changed) AL.updateLight(state.scene, state.object, state, options(state));
      state.__alLight.active = isVisible(state.object);
    } else syncSun(state);
    syncGizmo(state);
  }
  function create(object, kind) {
    var state = hosts.get(object);
    var scene = parentScene(object);
    if (state && state.scene !== scene) { destroy(object); state = null; }
    if (!state) {
      if (!scene) return;
      state = { object: object, kind: kind, scene: scene, authored: {}, overrides: {}, values: {},
        position: new THREE.Vector3(), direction: new THREE.Vector3() };
      hosts.set(object, state); sceneState(scene).objects.add(state);
      AL.registerSceneManager(scene);
    }
    sync(state);
    return state;
  }
  function destroy(object) {
    var state = hosts.get(object);
    if (!state) return;
    if (state.kind !== 'Directional') AL.destroyLight(state.scene, state);
    else releaseSun(state);
    disposeGizmo(state); hosts.delete(object);
    var scene = scenes.get(state.scene);
    if (scene) {
      scene.objects.delete(state);
      if (!scene.objects.size) scenes.delete(state.scene);
    }
  }
  AL.lightObjects = {
    create: create, destroy: destroy,
    reload: function (object, kind) {
      var state = hosts.get(object);
      if (state) { state.authored = {}; state.overrides = {}; }
      return create(object, kind);
    },
    step: function (object) { var state = hosts.get(object); if (state) AL.stepLight(state.scene, object, state); },
    syncScene: function (scene) { var state = scenes.get(scene); if (state) state.objects.forEach(sync); },
    cleanupScene: function (scene) {
      var state = scenes.get(scene);
      if (state) Array.from(state.objects).forEach(function (host) { destroy(host.object); });
    },
    set: function (object, name, value) {
      var state = hosts.get(object); if (!state || !Object.prototype.hasOwnProperty.call(defaults, name)) return;
      var setter = object['_set' + name];
      if (setter) setter.call(object, value);
      var getter = object['_get' + name];
      state.authored[name] = getter ? getter.call(object) : defaults[name];
      state.overrides[name] = value;
      if (name === 'Colour' || name === 'TemperatureK') {
        var mode = name === 'Colour' ? 'RGB' : 'Kelvin';
        this.set(object, 'ColorMode', mode);
      }
      sync(state);
    },
    get: function (object, name) { var state = hosts.get(object); return state ? number(state.values[name], 0) : 0; },
    isCastingShadows: function (object) {
      var state = hosts.get(object);
      return !!(state && state.kind !== 'Directional' && AL.lightShadowIsCasting(state.scene, state));
    },
    // Internal lookup also lets the shared diagnostics/tests inspect an object-backed light.
    getState: function (object) { return hosts.get(object); }
  };
})();
