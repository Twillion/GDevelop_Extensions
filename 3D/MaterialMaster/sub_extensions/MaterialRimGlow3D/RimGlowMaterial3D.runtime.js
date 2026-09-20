// RimGlowMaterial3D.runtime.js — Fresnel Rim Glow contributor for Material 3D Suite.
// Adds view-dependent silhouette edge emission via ShaderChain Band 630.

if (typeof THREE !== 'undefined' && !gdjs.__rimGlowMaterial3D) {
  gdjs.__rimGlowMaterial3D = (function () {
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
    function parseColor(str, target) {
      var parts = String(str || '180;20;255').split(';');
      var r = clamp(finite(parts[0], 180), 0, 255) / 255;
      var g = clamp(finite(parts[1], 20), 0, 255) / 255;
      var b = clamp(finite(parts[2], 255), 0, 255) / 255;
      if (target) {
        target.setRGB(r, g, b);
        return target;
      }
      return new THREE.Color(r, g, b);
    }

    // ── Parameter reading ───────────────────────────────────────────────
    function read(b) {
      return {
        enabled:       b._getEnabled       ? !!b._getEnabled() : true,
        glowColor:     b._getGlowColor     ? String(b._getGlowColor()) : '180;20;255',
        intensity:     clamp(finite(b._getIntensity ? b._getIntensity() : 2.0, 2.0), 0, 20),
        power:         clamp(finite(b._getPower ? b._getPower() : 3.0, 3.0), 0.1, 20),
        targetMode:    b._getTargetMode    ? String(b._getTargetMode()) : 'All materials',
        materialIndex: b._getMaterialIndex ? Number(b._getMaterialIndex()) : 0,
        materialName:  b._getMaterialName  ? String(b._getMaterialName()) : '',
        meshName:      b._getMeshName      ? String(b._getMeshName()) : ''
      };
    }

    // ── Per-behavior state bag ──────────────────────────────────────────
    function stateOf(b) {
      if (!b.__rimGlowState) {
        b.__rimGlowState = {
          params: null,
          contributor: null,
          root: null,
          state: 'Uninitialized',
          error: '',
          appliedGeneration: -1,
          materials: new Set(),
          cachedColor: new THREE.Color(180/255, 20/255, 255/255)
        };
      }
      return b.__rimGlowState;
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

    // ── ShaderChain Registration (Band 630 — Lighting Add-ons) ─────────
    function injectShader(shader, mat) {
      var s = mat.__m3dRimGlow;
      if (!s || !s.uniforms) throw new Error('RimGlow state missing on material');
      Object.assign(shader.uniforms, s.uniforms);

      shader.fragmentShader =
        'uniform vec3 uM3DRimColor;\n' +
        'uniform float uM3DRimIntensity;\n' +
        'uniform float uM3DRimPower;\n' +
        shader.fragmentShader;

      if (shader.fragmentShader.indexOf('#include <emissivemap_fragment>') >= 0) {
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <emissivemap_fragment>',
          [
            '#include <emissivemap_fragment>',
            'if (uM3DRimIntensity > 0.0) {',
            '  vec3 _m3dViewDir = normalize(-vViewPosition);',
            '  float _m3dDotNV = clamp(dot(normal, _m3dViewDir), 0.0, 1.0);',
            '  float _m3dRim = pow(1.0 - _m3dDotNV, max(0.01, uM3DRimPower));',
            '  totalEmissiveRadiance += uM3DRimColor * (_m3dRim * uM3DRimIntensity);',
            '}'
          ].join('\n')
        );
      } else if (shader.fragmentShader.indexOf('#include <dithering_fragment>') >= 0) {
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <dithering_fragment>',
          [
            '#include <dithering_fragment>',
            'if (uM3DRimIntensity > 0.0) {',
            '  vec3 _m3dViewDir = normalize(-vViewPosition);',
            '  float _m3dDotNV = clamp(dot(normal, _m3dViewDir), 0.0, 1.0);',
            '  float _m3dRim = pow(1.0 - _m3dDotNV, max(0.01, uM3DRimPower));',
            '  gl_FragColor.rgb += uM3DRimColor * (_m3dRim * uM3DRimIntensity);',
            '}'
          ].join('\n')
        );
      }
    }

    if (gdjs.__m3dShaderChain) {
      gdjs.__m3dShaderChain.register({
        id: 'rim-glow',
        chunk: 'emissivemap_fragment',
        order: 630,
        isActive: function (m) {
          return !!(m && m.__m3dRimGlow && m.__m3dRimGlow.enabled &&
                    m.__m3dRimGlow.uniforms && m.__m3dRimGlow.uniforms.uM3DRimIntensity.value > 0);
        },
        key: function (m) {
          return m.__m3dRimGlow && m.__m3dRimGlow.enabled ? 'rim-glow-v1' : 'off';
        },
        inject: injectShader
      });
    }

    function makeUniforms(params) {
      var col = parseColor(params.glowColor);
      return {
        uM3DRimColor:     { value: col },
        uM3DRimIntensity: { value: params.enabled ? params.intensity : 0.0 },
        uM3DRimPower:     { value: params.power }
      };
    }

    function syncUniforms(u, params) {
      parseColor(params.glowColor, u.uM3DRimColor.value);
      u.uM3DRimIntensity.value = params.enabled ? params.intensity : 0.0;
      u.uM3DRimPower.value = params.power;
    }

    function attachMaterial(s, mat, ctx) {
      if (!mat) return null;
      if (!matchesTarget(s.params, mat, ctx)) return null;

      if (ctx && ctx.mesh && gdjs.__materialController3D && gdjs.__materialController3D.ensureIsolatedMaterial) {
        mat = gdjs.__materialController3D.ensureIsolatedMaterial(
          { mesh: ctx.mesh, slot: ctx.slot, material: mat }, ctx.root);
      }
      if (!mat) return null;

      var firstAttach = !mat.__m3dRimGlow;
      if (!mat.__m3dRimGlow) {
        mat.__m3dRimGlow = {
          enabled: s.params.enabled,
          uniforms: makeUniforms(s.params)
        };
      } else {
        mat.__m3dRimGlow.enabled = s.params.enabled;
        syncUniforms(mat.__m3dRimGlow.uniforms, s.params);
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
      if (mat.__m3dRimGlow) {
        mat.__m3dRimGlow.enabled = false;
        if (mat.__m3dRimGlow.uniforms) {
          mat.__m3dRimGlow.uniforms.uM3DRimIntensity.value = 0.0;
        }
        delete mat.__m3dRimGlow;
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
          id: 'rim-glow',
          order: 630,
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
        if (mat.__m3dRimGlow && mat.__m3dRimGlow.uniforms) {
          syncUniforms(mat.__m3dRimGlow.uniforms, p);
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
