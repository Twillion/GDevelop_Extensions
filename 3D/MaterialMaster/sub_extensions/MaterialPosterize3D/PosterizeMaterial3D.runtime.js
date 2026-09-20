// PosterizeMaterial3D.runtime.js — posterize contributor for Material 3D Core.
// Quantises fragment output colour into discrete bands via ShaderChain injection.

if (typeof THREE !== 'undefined' && !gdjs.__posterizeMaterial3D) {
  gdjs.__posterizeMaterial3D = (function () {
    // ── Helpers ──────────────────────────────────────────────────────────
    function finite(value, fallback) {
      var n = Number(value);
      return Number.isFinite(n) ? n : fallback;
    }
    function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
    function rootOf(object) {
      if (!object || typeof object.get3DRendererObject !== 'function') return null;
      try { return object.get3DRendererObject() || null; } catch (e) { return null; }
    }

    // ── Parameter reading ───────────────────────────────────────────────
    function read(behavior) {
      return {
        enabled:       behavior._getEnabled       ? !!behavior._getEnabled() : true,
        levels:        clamp(Math.round(finite(behavior._getLevels ? behavior._getLevels() : 4, 4)), 2, 256),
        strength:      clamp(finite(behavior._getStrength ? behavior._getStrength() : 1, 1), 0, 1),
        targetMode:    behavior._getTargetMode     ? String(behavior._getTargetMode())     : 'All materials',
        materialIndex: behavior._getMaterialIndex  ? Number(behavior._getMaterialIndex())  : 0,
        materialName:  behavior._getMaterialName   ? String(behavior._getMaterialName())   : '',
        meshName:      behavior._getMeshName       ? String(behavior._getMeshName())       : ''
      };
    }

    // ── Per-behaviour state bag ─────────────────────────────────────────
    function stateOf(behavior) {
      if (!behavior.__posterizeMaterial3DState) {
        behavior.__posterizeMaterial3DState = {
          params: null, contributor: null, root: null,
          state: 'Uninitialized', error: '', appliedGeneration: -1,
          materials: new Set()
        };
      }
      return behavior.__posterizeMaterial3DState;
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

    // ── ShaderChain injector (registered at module scope) ───────────────
    function injectShader(shader, mat) {
      var s = mat.__m3dPosterize;
      if (!s || !s.uniforms) throw new Error('Posterize state missing on material');
      Object.assign(shader.uniforms, s.uniforms);

      shader.fragmentShader =
        'uniform float uPosterizeLevels;\n' +
        'uniform float uPosterizeStrength;\n' +
        shader.fragmentShader;

      // Quantise after dithering, just like RetroPSX does for color banding
      if (shader.fragmentShader.indexOf('#include <dithering_fragment>') >= 0) {
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <dithering_fragment>',
          [
            '#include <dithering_fragment>',
            'if (uPosterizeLevels > 1.0) {',
            '  float _pLevels = uPosterizeLevels - 1.0;',
            '  vec3 _pOrig = gl_FragColor.rgb;',
            '  vec3 _pQuant = clamp(floor(_pOrig * _pLevels + 0.5) / _pLevels, 0.0, 1.0);',
            '  gl_FragColor.rgb = mix(_pOrig, _pQuant, uPosterizeStrength);',
            '}'
          ].join('\n')
        );
      }
    }

    if (gdjs.__m3dShaderChain) {
      gdjs.__m3dShaderChain.register({
        id: 'posterize3d',
        chunk: 'dithering_fragment',
        order: 850,
        isActive: function (m) {
          return !!(m && m.__m3dPosterize && m.__m3dPosterize.enabled);
        },
        key: function (m) {
          return m.__m3dPosterize && m.__m3dPosterize.enabled ? 'posterize-v1' : 'off';
        },
        inject: injectShader
      });
    }

    // ── Apply / restore material flags & uniforms ───────────────────────
    function makeUniforms(params) {
      return {
        uPosterizeLevels:   { value: params.levels },
        uPosterizeStrength: { value: params.strength }
      };
    }

    function syncUniforms(u, params) {
      u.uPosterizeLevels.value   = params.levels;
      u.uPosterizeStrength.value = params.strength;
    }

    function attachMaterial(s, mat, ctx) {
      if (!mat) return null;
      if (!matchesTarget(s.params, mat, ctx)) return null;

      if (ctx && ctx.mesh && gdjs.__materialController3D && gdjs.__materialController3D.ensureIsolatedMaterial) {
        mat = gdjs.__materialController3D.ensureIsolatedMaterial(
          { mesh: ctx.mesh, slot: ctx.slot, material: mat }, ctx.root);
      }
      if (!mat) return null;

      var firstAttach = !mat.__m3dPosterize;
      if (!mat.__m3dPosterize) {
        mat.__m3dPosterize = {
          enabled: true,
          uniforms: makeUniforms(s.params)
        };
      } else {
        mat.__m3dPosterize.enabled = true;
        syncUniforms(mat.__m3dPosterize.uniforms, s.params);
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
      if (mat.__m3dPosterize) {
        mat.__m3dPosterize.enabled = false;
        delete mat.__m3dPosterize;
      }
      mat.needsUpdate = true;
      s.materials.delete(mat);
    }

    function detachAll(s) {
      Array.from(s.materials).forEach(function (mat) { detachMaterial(s, mat); });
    }

    // ── Lifecycle: sync / tick / dispose ─────────────────────────────────
    function sync(behavior, object) {
      var s = stateOf(behavior);
      var root = rootOf(object);
      if (!root || !gdjs.__materialController3D) {
        if (s.root && gdjs.__materialController3D) gdjs.__materialController3D.unregisterContributor(s.root, behavior);
        detachAll(s);
        s.state = 'WaitingForCore';
        s.error = root ? 'Material 3D controller is not loaded.' : 'No 3D renderer is available.';
        return false;
      }

      s.params = read(behavior);
      s.root = root;

      if (!s.contributor) {
        s.contributor = {
          id: 'posterize', order: 850,
          requiresPhysical: function () { return false; },
          attach: function (mat, ctx) {
            ctx = ctx || {};
            ctx.root = root;
            attachMaterial(s, mat, ctx);
          },
          detach: function (mat, ctx) {
            detachMaterial(s, mat);
          }
        };
      }
      gdjs.__materialController3D.registerContributor(root, behavior, s.contributor);

      var isCorePresent = hasCore(object, root);
      var targets = gdjs.__materialController3D.resolveBehaviorTargets
        ? gdjs.__materialController3D.resolveBehaviorTargets(root, behavior)
        : gdjs.__materialController3D.getTargets(root);

      if (!targets.length && !isCorePresent) {
        s.state = 'WaitingForMesh';
        s.error = 'No 3D meshes found on object.';
        return false;
      }

      // Detach materials no longer in the target set
      var targetMats = new Set();
      var controllerState = gdjs.__materialController3D.getState(root, false);
      var generation = controllerState ? controllerState.generation : 0;

      for (var i = 0; i < targets.length; i++) {
        var tMat = targets[i].material;
        var ctx = { mesh: targets[i].mesh, slot: targets[i].slot, root: root };
        if (!isCorePresent && gdjs.__materialController3D.ensureIsolatedMaterial) {
          tMat = gdjs.__materialController3D.ensureIsolatedMaterial(targets[i], root);
        }
        var applied = attachMaterial(s, tMat, ctx);
        if (applied) targetMats.add(applied);
      }

      // Clean up materials that are no longer targeted
      Array.from(s.materials).forEach(function (mat) {
        if (!targetMats.has(mat)) detachMaterial(s, mat);
      });

      s.state = targets.length ? 'Ready' : (isCorePresent ? 'WaitingForCore' : 'WaitingForMesh');
      s.error = '';
      s.appliedGeneration = generation;
      return true;
    }

    function tick(behavior, object) {
      var s = stateOf(behavior);
      var root = rootOf(object);
      if (!root || s.state === 'Uninitialized' || s.root !== root) return sync(behavior, object);
      var controllerState = gdjs.__materialController3D && gdjs.__materialController3D.getState(root, false);
      var generation = controllerState ? controllerState.generation : 0;
      if (generation !== s.appliedGeneration) return sync(behavior, object);

      // Uniform-only update for live tweaking without recompile
      var params = read(behavior);
      s.params = params;
      s.materials.forEach(function (mat) {
        if (mat.__m3dPosterize && mat.__m3dPosterize.uniforms) {
          syncUniforms(mat.__m3dPosterize.uniforms, params);
        }
      });
      return true;
    }

    function dispose(behavior) {
      var s = stateOf(behavior);
      detachAll(s);
      if (s.root && gdjs.__materialController3D) {
        gdjs.__materialController3D.unregisterContributor(s.root, behavior);
      }
      s.state = 'Uninitialized';
      s.root = null;
    }

    return { read: read, stateOf: stateOf, sync: sync, tick: tick, dispose: dispose };
  })();
}
