// ToonRampMaterial3D.runtime.js — Stepped anime cel-shading contributor for Material 3D Suite.
// Quantizes direct and ambient lighting into stepped bands with hard specular highlights via ShaderChain Band 610.

if (typeof THREE !== 'undefined' && !gdjs.__toonRampMaterial3D) {
  gdjs.__toonRampMaterial3D = (function () {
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

    // ── Parameter reading ───────────────────────────────────────────────
    function read(b) {
      return {
        enabled:          b._getEnabled          ? !!b._getEnabled() : true,
        steps:            clamp(finite(b._getSteps ? b._getSteps() : 3.0, 3.0), 2.0, 8.0),
        shadowSmoothness: clamp(finite(b._getShadowSmoothness ? b._getShadowSmoothness() : 0.05, 0.05), 0.0, 0.5),
        hardSpecular:     b._getHardSpecular     ? !!b._getHardSpecular() : true,
        targetMode:       b._getTargetMode       ? String(b._getTargetMode()) : 'All materials',
        materialIndex:    b._getMaterialIndex    ? Number(b._getMaterialIndex()) : 0,
        materialName:     b._getMaterialName     ? String(b._getMaterialName()) : '',
        meshName:         b._getMeshName         ? String(b._getMeshName()) : ''
      };
    }

    // ── Per-behavior state bag ──────────────────────────────────────────
    function stateOf(b) {
      if (!b.__toonRampState) {
        b.__toonRampState = {
          params: null,
          contributor: null,
          root: null,
          state: 'Uninitialized',
          error: '',
          appliedGeneration: -1,
          materials: new Set()
        };
      }
      return b.__toonRampState;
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

    // ── ShaderChain Registration (Band 610 — Lighting Add-ons) ─────────
    function injectShader(shader, mat) {
      var s = mat.__m3dToonRamp;
      if (!s || !s.uniforms) throw new Error('ToonRamp state missing on material');
      Object.assign(shader.uniforms, s.uniforms);

      if (shader.fragmentShader.indexOf('uM3DToonEnabled') < 0) {
        var header = [
          'uniform float uM3DToonEnabled;',
          'uniform float uM3DToonSteps;',
          'uniform float uM3DToonSmoothness;',
          'uniform float uM3DToonHardSpecular;'
        ].join('\n') + '\n';
        shader.fragmentShader = header + shader.fragmentShader;
      }

      var body = [
        'if (uM3DToonEnabled > 0.5) {',
        '  float _m3dDiffuseLum = max(0.0001, dot(reflectedLight.directDiffuse, vec3(0.299, 0.587, 0.114)));',
        '  float _m3dSteps = max(2.0, uM3DToonSteps);',
        '  float _m3dFrac = fract(_m3dDiffuseLum * _m3dSteps);',
        '  float _m3dSoft = (uM3DToonSmoothness > 0.001) ? smoothstep(0.5 - uM3DToonSmoothness, 0.5 + uM3DToonSmoothness, _m3dFrac) : step(0.5, _m3dFrac);',
        '  float _m3dSteppedLum = (floor(_m3dDiffuseLum * _m3dSteps) + _m3dSoft) / _m3dSteps;',
        '  reflectedLight.directDiffuse *= (_m3dSteppedLum / _m3dDiffuseLum);',
        '  if (uM3DToonHardSpecular > 0.5) {',
        '    float _m3dSpecLum = dot(reflectedLight.directSpecular, vec3(0.299, 0.587, 0.114));',
        '    reflectedLight.directSpecular = (_m3dSpecLum > 0.2) ? (reflectedLight.directSpecular * 1.5) : vec3(0.0);',
        '  }',
        '}'
      ].join('\n');

      if (shader.fragmentShader.indexOf('#include <lights_fragment_end>') >= 0) {
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <lights_fragment_end>',
          '#include <lights_fragment_end>\n' + body
        );
      } else if (shader.fragmentShader.indexOf('#include <dithering_fragment>') >= 0) {
        var fallbackBody = [
          'if (uM3DToonEnabled > 0.5) {',
          '  float _m3dLum = max(0.0001, dot(gl_FragColor.rgb, vec3(0.299, 0.587, 0.114)));',
          '  float _m3dSteps = max(2.0, uM3DToonSteps);',
          '  float _m3dSteppedLum = floor(_m3dLum * _m3dSteps + 0.5) / _m3dSteps;',
          '  gl_FragColor.rgb *= (_m3dSteppedLum / _m3dLum);',
          '}'
        ].join('\n');
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <dithering_fragment>',
          '#include <dithering_fragment>\n' + fallbackBody
        );
      }
    }

    if (gdjs.__m3dShaderChain) {
      gdjs.__m3dShaderChain.register({
        id: 'toon-ramp',
        chunk: 'lights_fragment_end',
        order: 610,
        isActive: function (m) {
          return !!(m && m.__m3dToonRamp && m.__m3dToonRamp.enabled);
        },
        key: function (m) {
          return m.__m3dToonRamp && m.__m3dToonRamp.enabled ? 'toon-ramp-v1' : 'off';
        },
        inject: injectShader
      });
    }

    function makeUniforms(params) {
      return {
        uM3DToonEnabled:      { value: params.enabled ? 1.0 : 0.0 },
        uM3DToonSteps:        { value: params.steps },
        uM3DToonSmoothness:   { value: params.shadowSmoothness },
        uM3DToonHardSpecular: { value: params.hardSpecular ? 1.0 : 0.0 }
      };
    }

    function syncUniforms(u, params) {
      u.uM3DToonEnabled.value = params.enabled ? 1.0 : 0.0;
      u.uM3DToonSteps.value = params.steps;
      u.uM3DToonSmoothness.value = params.shadowSmoothness;
      u.uM3DToonHardSpecular.value = params.hardSpecular ? 1.0 : 0.0;
    }

    function attachMaterial(s, mat, ctx) {
      if (!mat) return null;
      if (!matchesTarget(s.params, mat, ctx)) return null;

      if (ctx && ctx.mesh && gdjs.__materialController3D && gdjs.__materialController3D.ensureIsolatedMaterial) {
        mat = gdjs.__materialController3D.ensureIsolatedMaterial(
          { mesh: ctx.mesh, slot: ctx.slot, material: mat }, ctx.root);
      }
      if (!mat) return null;

      var firstAttach = !mat.__m3dToonRamp;
      if (!mat.__m3dToonRamp) {
        mat.__m3dToonRamp = {
          enabled: s.params.enabled,
          uniforms: makeUniforms(s.params)
        };
      } else {
        mat.__m3dToonRamp.enabled = s.params.enabled;
        syncUniforms(mat.__m3dToonRamp.uniforms, s.params);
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
      if (mat.__m3dToonRamp) {
        mat.__m3dToonRamp.enabled = false;
        if (mat.__m3dToonRamp.uniforms) {
          mat.__m3dToonRamp.uniforms.uM3DToonEnabled.value = 0.0;
        }
        delete mat.__m3dToonRamp;
      }
      mat.needsUpdate = true;
      s.materials.delete(mat);
    }

    function detachAll(s) {
      Array.from(s.materials).forEach(function (mat) { detachMaterial(s, mat); });
    }

    // ── Lifecycle ───────────────────────────────────────────────────────
    function sync(behavior, object) {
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

      if (!s.contributor) {
        s.contributor = {
          id: 'toon-ramp',
          order: 610,
          requiresPhysical: function () { return false; },
          attach: function (mat, ctx) {
            attachMaterial(s, mat, ctx);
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
        attachMaterial(s, t.material, { root: root, mesh: t.mesh, slot: t.slot, generation: generation });
      }

      s.appliedGeneration = generation;
      s.state = targets.length ? 'Ready' : (isCorePresent ? 'WaitingForCore' : 'WaitingForMesh');
      s.error = '';
      return true;
    }

    function tick(behavior, object, dt) {
      var s = stateOf(behavior);
      var root = rootOf(object);
      var cs = root && gdjs.__materialController3D ? gdjs.__materialController3D.getState(root, false) : null;
      var g = cs ? cs.generation : 0;

      if (!root || s.state === 'Uninitialized' || s.root !== root || g !== s.appliedGeneration) {
        sync(behavior, object);
      }
      if (s.state !== 'Ready') return;

      s.params = read(behavior);
      var p = s.params;

      s.materials.forEach(function (mat) {
        if (mat.__m3dToonRamp && mat.__m3dToonRamp.uniforms) {
          syncUniforms(mat.__m3dToonRamp.uniforms, p);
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
      dispose: dispose
    };
  })();
}
