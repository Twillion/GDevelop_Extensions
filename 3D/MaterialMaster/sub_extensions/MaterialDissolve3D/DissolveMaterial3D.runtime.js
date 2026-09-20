// DissolveMaterial3D.runtime.js — Procedural 3D noise dissolve contributor for Material 3D Suite.
// Discards fragments based on 3D simplex/hash noise with a glowing emissive burn edge via ShaderChain Band 820.

if (typeof THREE !== 'undefined' && !gdjs.__dissolveMaterial3D) {
  gdjs.__dissolveMaterial3D = (function () {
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
      var parts = String(str || '255;80;10').split(';');
      var r = clamp(finite(parts[0], 255), 0, 255) / 255;
      var g = clamp(finite(parts[1], 80), 0, 255) / 255;
      var b = clamp(finite(parts[2], 10), 0, 255) / 255;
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
        threshold:     clamp(finite(b._getThreshold ? b._getThreshold() : 0.0, 0.0), 0.0, 1.0),
        edgeWidth:     clamp(finite(b._getEdgeWidth ? b._getEdgeWidth() : 0.05, 0.05), 0.0001, 0.5),
        edgeColor:     b._getEdgeColor     ? String(b._getEdgeColor()) : '255;80;10',
        edgeGlow:      clamp(finite(b._getEdgeGlow  ? b._getEdgeGlow()  : 5.0, 5.0), 0.0, 50.0),
        noiseScale:    clamp(finite(b._getNoiseScale ? b._getNoiseScale() : 12.0, 12.0), 0.01, 200.0),
        seed:          finite(b._getSeed ? b._getSeed() : 0.0, 0.0),
        targetMode:    b._getTargetMode    ? String(b._getTargetMode()) : 'All materials',
        materialIndex: b._getMaterialIndex ? Number(b._getMaterialIndex()) : 0,
        materialName:  b._getMaterialName  ? String(b._getMaterialName()) : '',
        meshName:      b._getMeshName      ? String(b._getMeshName()) : ''
      };
    }

    // ── Per-behavior state bag ──────────────────────────────────────────
    function stateOf(b) {
      if (!b.__dissolveState) {
        b.__dissolveState = {
          params: null,
          contributor: null,
          root: null,
          state: 'Uninitialized',
          error: '',
          appliedGeneration: -1,
          materials: new Set()
        };
      }
      return b.__dissolveState;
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

    // ── ShaderChain Registration (Band 820 — Overrides / Cutouts) ───────
    function injectShader(shader, mat) {
      var s = mat.__m3dDissolve;
      if (!s || !s.uniforms) throw new Error('Dissolve state missing on material');
      Object.assign(shader.uniforms, s.uniforms);

      // Vertex shader injection: pass mesh-space position to varying
      if (shader.vertexShader.indexOf('vM3DDissolvePos') < 0) {
        shader.vertexShader = 'varying vec3 vM3DDissolvePos;\n' + shader.vertexShader;
        if (shader.vertexShader.indexOf('#include <project_vertex>') >= 0) {
          shader.vertexShader = shader.vertexShader.replace(
            '#include <project_vertex>',
            'vM3DDissolvePos = transformed;\n#include <project_vertex>'
          );
        } else if (shader.vertexShader.indexOf('#include <begin_vertex>') >= 0) {
          shader.vertexShader = shader.vertexShader.replace(
            '#include <begin_vertex>',
            '#include <begin_vertex>\nvM3DDissolvePos = transformed;'
          );
        }
      }

      // Fragment shader injection: 3D noise header + uniforms
      if (shader.fragmentShader.indexOf('vM3DDissolvePos') < 0) {
        var header = [
          'varying vec3 vM3DDissolvePos;',
          'uniform float uM3DDissolveThreshold;',
          'uniform float uM3DDissolveEdgeWidth;',
          'uniform vec3 uM3DDissolveEdgeColor;',
          'uniform float uM3DDissolveEdgeGlow;',
          'uniform float uM3DDissolveNoiseScale;',
          'uniform float uM3DDissolveSeed;',
          '',
          'float _m3dDissolveHash(vec3 p) {',
          '  return fract(sin(dot(p, vec3(12.9898, 78.233, 45.164))) * 43758.5453);',
          '}',
          '',
          'float _m3dDissolveNoise(vec3 p) {',
          '  vec3 i = floor(p);',
          '  vec3 f = fract(p);',
          '  f = f * f * (3.0 - 2.0 * f);',
          '  float n000 = _m3dDissolveHash(i + vec3(0.0, 0.0, 0.0));',
          '  float n100 = _m3dDissolveHash(i + vec3(1.0, 0.0, 0.0));',
          '  float n010 = _m3dDissolveHash(i + vec3(0.0, 1.0, 0.0));',
          '  float n110 = _m3dDissolveHash(i + vec3(1.0, 1.0, 0.0));',
          '  float n001 = _m3dDissolveHash(i + vec3(0.0, 0.0, 1.0));',
          '  float n101 = _m3dDissolveHash(i + vec3(1.0, 0.0, 1.0));',
          '  float n011 = _m3dDissolveHash(i + vec3(0.0, 1.0, 1.0));',
          '  float n111 = _m3dDissolveHash(i + vec3(1.0, 1.0, 1.0));',
          '  float nx00 = mix(n000, n100, f.x);',
          '  float nx10 = mix(n010, n110, f.x);',
          '  float nx01 = mix(n001, n101, f.x);',
          '  float nx11 = mix(n011, n111, f.x);',
          '  float nxy0 = mix(nx00, nx10, f.y);',
          '  float nxy1 = mix(nx01, nx11, f.y);',
          '  return mix(nxy0, nxy1, f.z);',
          '}',
          '',
          'float _m3dDissolveFbm(vec3 p) {',
          '  return _m3dDissolveNoise(p) * 0.7 + _m3dDissolveNoise(p * 2.02 + vec3(5.2, 1.3, 2.8)) * 0.3;',
          '}',
          ''
        ].join('\n');

        shader.fragmentShader = header + shader.fragmentShader;
      }

      var body = [
        'if (uM3DDissolveThreshold > 0.0) {',
        '  vec3 _dpos = (vM3DDissolvePos + vec3(uM3DDissolveSeed * 17.13, uM3DDissolveSeed * 31.41, uM3DDissolveSeed * 47.93)) * uM3DDissolveNoiseScale;',
        '  float _dVal = _m3dDissolveFbm(_dpos);',
        '  if (_dVal < uM3DDissolveThreshold) {',
        '    discard;',
        '  }',
        '  float _edgeDiff = _dVal - uM3DDissolveThreshold;',
        '  if (_edgeDiff < uM3DDissolveEdgeWidth) {',
        '    float _edgeFactor = 1.0 - (_edgeDiff / max(0.0001, uM3DDissolveEdgeWidth));',
        '    totalEmissiveRadiance += uM3DDissolveEdgeColor * (_edgeFactor * _edgeFactor * uM3DDissolveEdgeGlow);',
        '  }',
        '}'
      ].join('\n');

      if (shader.fragmentShader.indexOf('#include <emissivemap_fragment>') >= 0) {
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <emissivemap_fragment>',
          '#include <emissivemap_fragment>\n' + body
        );
      } else if (shader.fragmentShader.indexOf('#include <dithering_fragment>') >= 0) {
        var fallbackBody = [
          'if (uM3DDissolveThreshold > 0.0) {',
          '  vec3 _dpos = (vM3DDissolvePos + vec3(uM3DDissolveSeed * 17.13, uM3DDissolveSeed * 31.41, uM3DDissolveSeed * 47.93)) * uM3DDissolveNoiseScale;',
          '  float _dVal = _m3dDissolveFbm(_dpos);',
          '  if (_dVal < uM3DDissolveThreshold) {',
          '    discard;',
          '  }',
          '  float _edgeDiff = _dVal - uM3DDissolveThreshold;',
          '  if (_edgeDiff < uM3DDissolveEdgeWidth) {',
          '    float _edgeFactor = 1.0 - (_edgeDiff / max(0.0001, uM3DDissolveEdgeWidth));',
          '    gl_FragColor.rgb += uM3DDissolveEdgeColor * (_edgeFactor * _edgeFactor * uM3DDissolveEdgeGlow);',
          '  }',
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
        id: 'dissolve',
        chunk: 'emissivemap_fragment',
        order: 820,
        isActive: function (m) {
          return !!(m && m.__m3dDissolve && m.__m3dDissolve.enabled);
        },
        key: function (m) {
          return m.__m3dDissolve && m.__m3dDissolve.enabled ? 'dissolve-v1' : 'off';
        },
        inject: injectShader
      });
    }

    function makeUniforms(params) {
      var col = parseColor(params.edgeColor);
      return {
        uM3DDissolveThreshold:  { value: params.enabled ? params.threshold : 0.0 },
        uM3DDissolveEdgeWidth:  { value: params.edgeWidth },
        uM3DDissolveEdgeColor:  { value: col },
        uM3DDissolveEdgeGlow:   { value: params.edgeGlow },
        uM3DDissolveNoiseScale: { value: params.noiseScale },
        uM3DDissolveSeed:       { value: params.seed }
      };
    }

    function syncUniforms(u, params) {
      u.uM3DDissolveThreshold.value = params.enabled ? params.threshold : 0.0;
      u.uM3DDissolveEdgeWidth.value = params.edgeWidth;
      parseColor(params.edgeColor, u.uM3DDissolveEdgeColor.value);
      u.uM3DDissolveEdgeGlow.value = params.edgeGlow;
      u.uM3DDissolveNoiseScale.value = params.noiseScale;
      u.uM3DDissolveSeed.value = params.seed;
    }

    function attachMaterial(s, mat, ctx) {
      if (!mat) return null;
      if (!matchesTarget(s.params, mat, ctx)) return null;

      if (ctx && ctx.mesh && gdjs.__materialController3D && gdjs.__materialController3D.ensureIsolatedMaterial) {
        mat = gdjs.__materialController3D.ensureIsolatedMaterial(
          { mesh: ctx.mesh, slot: ctx.slot, material: mat }, ctx.root);
      }
      if (!mat) return null;

      var firstAttach = !mat.__m3dDissolve;
      if (!mat.__m3dDissolve) {
        mat.__m3dDissolve = {
          enabled: s.params.enabled,
          uniforms: makeUniforms(s.params)
        };
      } else {
        mat.__m3dDissolve.enabled = s.params.enabled;
        syncUniforms(mat.__m3dDissolve.uniforms, s.params);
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
      if (mat.__m3dDissolve) {
        mat.__m3dDissolve.enabled = false;
        if (mat.__m3dDissolve.uniforms) {
          mat.__m3dDissolve.uniforms.uM3DDissolveThreshold.value = 0.0;
        }
        delete mat.__m3dDissolve;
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
          id: 'dissolve',
          order: 820,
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
        if (mat.__m3dDissolve && mat.__m3dDissolve.uniforms) {
          syncUniforms(mat.__m3dDissolve.uniforms, p);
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
