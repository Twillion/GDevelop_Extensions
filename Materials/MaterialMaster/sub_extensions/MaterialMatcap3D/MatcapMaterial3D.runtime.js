// MatcapMaterial3D.runtime.js — Spherical Matcap reflection contributor for Material 3D Suite.
// Maps view-space normals to a spherical Matcap texture via ShaderChain Band 550.

if (typeof THREE !== 'undefined' && !gdjs.__matcapMaterial3D) {
  gdjs.__matcapMaterial3D = (function () {
    // ── Helpers ──────────────────────────────────────────────────────────
    function finite(v, d) {
      var n = Number(v);
      return Number.isFinite(n) ? n : d;
    }
    function clamp(v, min, max) {
      return Math.max(min, Math.min(max, v));
    }
    function rootOf(o) {
      if (!o || typeof o.get3DRendererObject !== 'function') return null;
      try { return o.get3DRendererObject() || null; } catch (e) { return null; }
    }

    var BLEND_MODES = {
      'Replace': 0,
      'Multiply': 1,
      'Add': 2
    };

    var defaultTexture = null;
    function getDefaultMatcapTexture() {
      if (defaultTexture) return defaultTexture;
      var size = 64;
      var data = new Uint8Array(size * size * 4);
      for (var y = 0; y < size; y++) {
        for (var x = 0; x < size; x++) {
          var nx = (x / (size - 1)) * 2 - 1;
          var ny = 1 - (y / (size - 1)) * 2;
          var r2 = nx * nx + ny * ny;
          var idx = (y * size + x) * 4;
          if (r2 <= 1.0) {
            var nz = Math.sqrt(1.0 - r2);
            var dot = nx * 0.4 + ny * 0.6 + nz * 0.7;
            var val = Math.floor(Math.max(0, Math.min(255, (dot * 0.5 + 0.3) * 255)));
            data[idx] = val;
            data[idx + 1] = val;
            data[idx + 2] = Math.min(255, val + 20);
            data[idx + 3] = 255;
          } else {
            data[idx] = 0;
            data[idx + 1] = 0;
            data[idx + 2] = 0;
            data[idx + 3] = 255;
          }
        }
      }
      defaultTexture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
      defaultTexture.needsUpdate = true;
      return defaultTexture;
    }

    // ── Parameter reading ───────────────────────────────────────────────
    function read(b) {
      var bStr = b._getBlendMode ? String(b._getBlendMode()) : 'Replace';
      return {
        enabled:        b._getEnabled       ? !!b._getEnabled() : true,
        matcapTexture:  b._getMatcapTexture ? String(b._getMatcapTexture()) : '',
        blendMode:      BLEND_MODES[bStr] !== undefined ? BLEND_MODES[bStr] : 0,
        strength:       clamp(finite(b._getStrength ? b._getStrength() : 1.0, 1.0), 0.0, 1.0),
        targetMode:     b._getTargetMode    ? String(b._getTargetMode()) : 'All materials',
        materialIndex:  b._getMaterialIndex ? Number(b._getMaterialIndex()) : 0,
        materialName:   b._getMaterialName  ? String(b._getMaterialName()) : '',
        meshName:       b._getMeshName      ? String(b._getMeshName()) : ''
      };
    }

    // ── Per-behavior state bag ──────────────────────────────────────────
    function stateOf(b) {
      if (!b.__matcapState) {
        b.__matcapState = {
          params: null,
          contributor: null,
          root: null,
          state: 'Uninitialized',
          error: '',
          appliedGeneration: -1,
          materials: new Set(),
          cachedTexture: null,
          lastResourceName: ''
        };
      }
      return b.__matcapState;
    }

    function matchesTarget(p, mat, ctx) {
      if (!p) return true;
      var m = p.targetMode || 'All materials';
      if (m === 'All materials') return true;
      if (m === 'First material') return ctx && ctx.slot !== undefined ? ctx.slot === 0 : true;
      if (m === 'Material index') {
        var idx = Number(p.materialIndex || 0);
        return ctx && ctx.slot !== undefined ? ctx.slot === idx : true;
      }
      if (m === 'Material name') {
        var n = String(p.materialName || '');
        return mat && mat.name === n;
      }
      if (m === 'Mesh name') {
        var mn = String(p.meshName || '');
        return ctx && ctx.mesh && ctx.mesh.name === mn;
      }
      return true;
    }

    function hasCore(o, root) {
      if (root && root.__m3dHasCore) return true;
      if (o && typeof o.hasBehavior === 'function') {
        return o.hasBehavior('MaterialCore3D') || o.hasBehavior('MaterialMaster');
      }
      return false;
    }

    function resolveTexture(s, game) {
      var name = s.params ? s.params.matcapTexture : '';
      if (!name) return getDefaultMatcapTexture();
      if (s.cachedTexture && s.lastResourceName === name) return s.cachedTexture;

      var tex = null;
      if (game && typeof game.getImageManager === 'function') {
        var im = game.getImageManager();
        if (im && typeof im.getThreeTexture === 'function') {
          tex = im.getThreeTexture(name);
        }
      } else if (typeof gdjs !== 'undefined' && gdjs.imageManager && typeof gdjs.imageManager.getThreeTexture === 'function') {
        tex = gdjs.imageManager.getThreeTexture(name);
      }

      if (tex) {
        s.cachedTexture = tex;
        s.lastResourceName = name;
        return tex;
      }
      return getDefaultMatcapTexture();
    }

    // ── ShaderChain Registration (Band 550 — Surface Inputs) ───────────
    function injectShader(shader, mat) {
      var s = mat.__m3dMatcap;
      if (!s || !s.uniforms) throw new Error('Matcap state missing on material');
      var normalStage = ['#include <normal_fragment_maps>', '#include <normal_fragment_begin>']
        .find(function (stage) { return shader.fragmentShader.indexOf(stage) >= 0; });
      var stage = normalStage || '#include <color_fragment>';
      if (!normalStage && (!mat.isMeshBasicMaterial ||
        shader.vertexShader.indexOf('#include <project_vertex>') < 0 ||
        shader.fragmentShader.indexOf(stage) < 0)) {
        throw new Error('Matcap requires a Three.js material with a supported normal stage');
      }

      if (!normalStage) {
        // MeshBasicMaterial omits the lit shader's view position and normal varyings.
        var varyings = 'varying vec3 vM3DMatcapView;\nvarying vec3 vM3DMatcapNormal;\n';
        shader.vertexShader = varyings + shader.vertexShader.replace('#include <project_vertex>', [
          '#include <project_vertex>',
          'vM3DMatcapView = -mvPosition.xyz;',
          '#if defined( USE_ENVMAP ) || defined( USE_SKINNING )',
          '  vM3DMatcapNormal = transformedNormal;',
          '#else',
          '  vM3DMatcapNormal = normalMatrix * normal;',
          '  #ifdef FLIP_SIDED',
          '    vM3DMatcapNormal = -vM3DMatcapNormal;',
          '  #endif',
          '#endif'
        ].join('\n'));
        shader.fragmentShader = varyings + shader.fragmentShader;
      }
      Object.assign(shader.uniforms, s.uniforms);

      if (shader.fragmentShader.indexOf('uM3DMatcapMap') < 0) {
        var header = [
          'uniform sampler2D uM3DMatcapMap;',
          'uniform int uM3DMatcapBlend;',
          'uniform float uM3DMatcapStrength;'
        ].join('\n') + '\n';
        shader.fragmentShader = header + shader.fragmentShader;
      }

      var body = [
        'if (uM3DMatcapStrength > 0.0) {',
        '  vec3 _m3dMatcapVdir = normalize(' + (normalStage ? 'vViewPosition' : 'vM3DMatcapView') + ');',
        '  vec3 _m3dMatcapNormal = ' + (normalStage ? 'normal' : 'normalize(vM3DMatcapNormal)') + ';',
        '  vec3 _m3dMatcapX = normalize(vec3(_m3dMatcapVdir.z, 0.0, -_m3dMatcapVdir.x));',
        '  vec3 _m3dMatcapY = cross(_m3dMatcapVdir, _m3dMatcapX);',
        '  vec2 _m3dMatcapUv = vec2(dot(_m3dMatcapX, _m3dMatcapNormal), dot(_m3dMatcapY, _m3dMatcapNormal)) * 0.495 + 0.5;',
        '  vec4 _m3dMatcapSample = texture2D(uM3DMatcapMap, _m3dMatcapUv);',
        '  if (uM3DMatcapBlend == 0) {',
        '    diffuseColor.rgb = mix(diffuseColor.rgb, _m3dMatcapSample.rgb, uM3DMatcapStrength);',
        '  } else if (uM3DMatcapBlend == 1) {',
        '    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * _m3dMatcapSample.rgb, uM3DMatcapStrength);',
        '  } else {',
        '    diffuseColor.rgb += _m3dMatcapSample.rgb * uM3DMatcapStrength;',
        '  }',
        '}'
      ].join('\n');

      shader.fragmentShader = shader.fragmentShader.replace(stage, stage + '\n' + body);
    }

    if (gdjs.__m3dShaderChain) {
      gdjs.__m3dShaderChain.register({
        id: 'matcap',
        chunk: 'normal_fragment_maps',
        order: 550,
        isActive: function (m) {
          return !!(m && m.__m3dMatcap && m.__m3dMatcap.enabled);
        },
        key: function (m) {
          return m.__m3dMatcap && m.__m3dMatcap.enabled ? 'matcap-v2' : 'off';
        },
        inject: injectShader
      });
    }

    function makeUniforms(params, tex) {
      return {
        uM3DMatcapMap:      { value: tex },
        uM3DMatcapBlend:    { value: params.blendMode },
        uM3DMatcapStrength: { value: params.enabled ? params.strength : 0.0 }
      };
    }

    function syncUniforms(u, params, tex) {
      if (tex) u.uM3DMatcapMap.value = tex;
      u.uM3DMatcapBlend.value = params.blendMode;
      u.uM3DMatcapStrength.value = params.enabled ? params.strength : 0.0;
    }

    function attachMaterial(s, mat, ctx, tex) {
      if (!mat) return null;
      if (!matchesTarget(s.params, mat, ctx)) return null;

      if (ctx && ctx.mesh && gdjs.__materialController3D && gdjs.__materialController3D.ensureIsolatedMaterial) {
        mat = gdjs.__materialController3D.ensureIsolatedMaterial(
          { mesh: ctx.mesh, slot: ctx.slot, material: mat }, ctx.root);
      }
      if (!mat) return null;

      var firstAttach = !mat.__m3dMatcap;
      if (!mat.__m3dMatcap) {
        mat.__m3dMatcap = {
          enabled: s.params.enabled,
          uniforms: makeUniforms(s.params, tex)
        };
      } else {
        mat.__m3dMatcap.enabled = s.params.enabled;
        syncUniforms(mat.__m3dMatcap.uniforms, s.params, tex);
      }

      if (gdjs.__m3dShaderChain && !gdjs.__m3dShaderChain.isInstalled(mat)) {
        gdjs.__m3dShaderChain.install(mat);
      }
      if (firstAttach) mat.needsUpdate = true;

      s.materials.add(mat);
      return mat;
    }

    function detachMaterial(s, mat) {
      if (!mat || !s.materials.has(mat)) return;
      if (mat.__m3dMatcap) {
        mat.__m3dMatcap.enabled = false;
        if (mat.__m3dMatcap.uniforms) {
          mat.__m3dMatcap.uniforms.uM3DMatcapStrength.value = 0.0;
        }
        delete mat.__m3dMatcap;
      }
      mat.needsUpdate = true;
      s.materials.delete(mat);
    }

    function detachAll(s) {
      Array.from(s.materials).forEach(function (mat) { detachMaterial(s, mat); });
    }

    // ── Lifecycle ───────────────────────────────────────────────────────
    function sync(behavior, object, game) {
      var s = stateOf(behavior);
      var root = rootOf(object);

      if (!root || !gdjs.__materialController3D) {
        if (s.root && gdjs.__materialController3D) {
          gdjs.__materialController3D.unregisterContributor(s.root, behavior);
        }
        detachAll(s);
        s.state = 'WaitingForCore';
        s.error = root ? 'Material 3D controller is not loaded.' : 'No 3D renderer is available.';
        return false;
      }

      s.root = root;
      s.params = read(behavior);
      var tex = resolveTexture(s, game);

      if (!s.contributor) {
        s.contributor = {
          id: 'matcap',
          order: 550,
          requiresPhysical: function () { return false; },
          attach: function (mat, ctx) {
            attachMaterial(s, mat, ctx, tex);
          },
          detach: function (mat, ctx) {
            detachMaterial(s, mat);
          }
        };
      }

      gdjs.__materialController3D.registerContributor(root, behavior, s.contributor);

      var isCorePresent = hasCore(object, root);
      var coreTargets = gdjs.__materialController3D.getTargets(root);

      if (isCorePresent && !coreTargets.length) {
        s.state = 'WaitingForCore';
        s.error = '';
        return true;
      }

      var targets = gdjs.__materialController3D.resolveBehaviorTargets
        ? gdjs.__materialController3D.resolveBehaviorTargets(root, behavior)
        : coreTargets;

      if (!targets.length && !isCorePresent) {
        s.state = 'WaitingForMesh';
        s.error = 'No 3D meshes found on object.';
        return false;
      }

      var controllerState = gdjs.__materialController3D.getState(root, false);
      var generation = controllerState ? controllerState.generation : 0;

      for (var i = 0; i < targets.length; i++) {
        var t = targets[i];
        attachMaterial(s, t.material, { root: root, mesh: t.mesh, slot: t.slot, generation: generation }, tex);
      }

      s.appliedGeneration = generation;
      s.state = targets.length ? 'Ready' : (isCorePresent ? 'WaitingForCore' : 'WaitingForMesh');
      s.error = '';
      return true;
    }

    function tick(behavior, object, dt, game) {
      var s = stateOf(behavior);
      var root = rootOf(object);
      var cs = root && gdjs.__materialController3D ? gdjs.__materialController3D.getState(root, false) : null;
      var g = cs ? cs.generation : 0;

      if (!root || s.state === 'Uninitialized' || s.root !== root || g !== s.appliedGeneration) {
        sync(behavior, object, game);
      }
      if (s.state !== 'Ready') return;

      s.params = read(behavior);
      var p = s.params;
      var tex = resolveTexture(s, game);

      s.materials.forEach(function (mat) {
        if (mat.__m3dMatcap && mat.__m3dMatcap.uniforms) {
          syncUniforms(mat.__m3dMatcap.uniforms, p, tex);
        }
      });
    }

    function dispose(behavior) {
      var s = stateOf(behavior);
      if (s.root && gdjs.__materialController3D) {
        gdjs.__materialController3D.unregisterContributor(s.root, behavior);
      }
      detachAll(s);
      s.root = null;
      s.state = 'Uninitialized';
    }

    return {
      read: read,
      stateOf: stateOf,
      sync: sync,
      tick: tick,
      dispose: dispose,
      getDefaultMatcapTexture: getDefaultMatcapTexture
    };
  })();
}
