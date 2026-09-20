// DistortionMaterial3D.runtime.js — Animated UV distortion contributor for Material 3D Suite.
// Provides Sine Wave, Ripple, and Twist UV coordinate warping via ShaderChain Band 360.

if (typeof THREE !== 'undefined' && !gdjs.__distortionMaterial3D) {
  gdjs.__distortionMaterial3D = (function () {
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

    var TYPES = {
      'Sine Wave': 0,
      'Ripple': 1,
      'Twist': 2
    };

    // ── Parameter reading ───────────────────────────────────────────────
    function read(b) {
      var tStr = b._getDistortionType ? String(b._getDistortionType()) : 'Sine Wave';
      return {
        enabled:        b._getEnabled        ? !!b._getEnabled() : true,
        distortionType: TYPES[tStr] !== undefined ? TYPES[tStr] : 0,
        speed:          finite(b._getSpeed ? b._getSpeed() : 2.0, 2.0),
        amplitude:      clamp(finite(b._getAmplitude ? b._getAmplitude() : 0.03, 0.03), 0.0, 1.0),
        uvScaleX:       clamp(finite(b._getUvScaleX ? b._getUvScaleX() : 10.0, 10.0), 0.01, 100.0),
        uvScaleY:       clamp(finite(b._getUvScaleY ? b._getUvScaleY() : 10.0, 10.0), 0.01, 100.0),
        targetMode:     b._getTargetMode     ? String(b._getTargetMode()) : 'All materials',
        materialIndex:  b._getMaterialIndex  ? Number(b._getMaterialIndex()) : 0,
        materialName:   b._getMaterialName   ? String(b._getMaterialName()) : '',
        meshName:       b._getMeshName       ? String(b._getMeshName()) : ''
      };
    }

    // ── Per-behavior state bag ──────────────────────────────────────────
    function stateOf(b) {
      if (!b.__distortionState) {
        b.__distortionState = {
          params: null,
          contributor: null,
          root: null,
          state: 'Uninitialized',
          error: '',
          appliedGeneration: -1,
          materials: new Set(),
          time: 0.0
        };
      }
      return b.__distortionState;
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

    // ── ShaderChain Registration (Band 360 — UV Synthesis) ─────────────
    function injectShader(shader, mat) {
      var s = mat.__m3dDistortion;
      if (!s || !s.uniforms) throw new Error('Distortion state missing on material');
      Object.assign(shader.uniforms, s.uniforms);

      if (shader.fragmentShader.indexOf('uM3DDistortionTime') < 0) {
        var header = [
          'uniform int uM3DDistortionType;',
          'uniform float uM3DDistortionTime;',
          'uniform float uM3DDistortionAmplitude;',
          'uniform vec2 uM3DDistortionScale;'
        ].join('\n') + '\n';
        shader.fragmentShader = header + shader.fragmentShader;
      }

      var uvCalc = [
        '#ifdef USE_MAP',
        'vec2 _m3dDistortedUv = vMapUv;',
        'if (uM3DDistortionAmplitude > 0.0) {',
        '  if (uM3DDistortionType == 0) {',
        '    _m3dDistortedUv.x += sin(vMapUv.y * uM3DDistortionScale.y + uM3DDistortionTime) * uM3DDistortionAmplitude;',
        '    _m3dDistortedUv.y += cos(vMapUv.x * uM3DDistortionScale.x + uM3DDistortionTime) * uM3DDistortionAmplitude;',
        '  } else if (uM3DDistortionType == 1) {',
        '    vec2 _dCenter = vMapUv - vec2(0.5);',
        '    float _dDist = length(_dCenter);',
        '    _m3dDistortedUv += (_dCenter / max(0.001, _dDist)) * sin(_dDist * uM3DDistortionScale.x - uM3DDistortionTime) * uM3DDistortionAmplitude;',
        '  } else {',
        '    vec2 _dCenter = vMapUv - vec2(0.5);',
        '    float _dDist = length(_dCenter);',
        '    float _dAngle = sin(_dDist * uM3DDistortionScale.x - uM3DDistortionTime) * uM3DDistortionAmplitude * 5.0;',
        '    float _dCos = cos(_dAngle); float _dSin = sin(_dAngle);',
        '    _m3dDistortedUv = vec2(0.5) + vec2(_dCenter.x * _dCos - _dCenter.y * _dSin, _dCenter.x * _dSin + _dCenter.y * _dCos);',
        '  }',
        '}',
        '#endif'
      ].join('\n');

      if (shader.fragmentShader.indexOf('#include <map_fragment>') >= 0) {
        var mapFrag = (typeof THREE !== 'undefined' && THREE.ShaderChunk && THREE.ShaderChunk.map_fragment)
          ? THREE.ShaderChunk.map_fragment
          : [
              '#ifdef USE_MAP',
              '  vec4 sampledDiffuseColor = texture2D( map, vMapUv );',
              '  #ifdef DECODE_VIDEO_TEXTURE',
              '    sampledDiffuseColor = vec4( mix( pow( sampledDiffuseColor.rgb * 0.9478672986 + vec3( 0.0521327014 ), vec3( 2.4 ) ), sampledDiffuseColor.rgb * 0.0773993808, vec3( lessThanEqual( sampledDiffuseColor.rgb, vec3( 0.04045 ) ) ) ), sampledDiffuseColor.w );',
              '  #endif',
              '  diffuseColor *= sampledDiffuseColor;',
              '#endif'
            ].join('\n');
        var patchedMapFrag = uvCalc + '\n' + mapFrag.replace(/texture2D\(\s*map\s*,\s*vMapUv\s*\)/g, 'texture2D( map, _m3dDistortedUv )');
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <map_fragment>',
          patchedMapFrag
        );
      } else if (shader.fragmentShader.indexOf('diffuseColor *= sampledDiffuseColor;') >= 0) {
        // RetroPSX composition fallback
        shader.fragmentShader = shader.fragmentShader.replace(
          'diffuseColor *= sampledDiffuseColor;',
          uvCalc + '\ndiffuseColor *= sampledDiffuseColor;'
        );
      }
    }

    if (gdjs.__m3dShaderChain) {
      gdjs.__m3dShaderChain.register({
        id: 'distortion',
        chunk: 'map_fragment',
        order: 360,
        isActive: function (m) {
          return !!(m && m.__m3dDistortion && m.__m3dDistortion.enabled);
        },
        key: function (m) {
          return m.__m3dDistortion && m.__m3dDistortion.enabled ? 'distortion-v1' : 'off';
        },
        inject: injectShader
      });
    }

    function makeUniforms(params) {
      return {
        uM3DDistortionType:      { value: params.distortionType },
        uM3DDistortionTime:      { value: 0.0 },
        uM3DDistortionAmplitude: { value: params.enabled ? params.amplitude : 0.0 },
        uM3DDistortionScale:     { value: new THREE.Vector2(params.uvScaleX, params.uvScaleY) }
      };
    }

    function syncUniforms(u, params, time) {
      u.uM3DDistortionType.value = params.distortionType;
      u.uM3DDistortionTime.value = time;
      u.uM3DDistortionAmplitude.value = params.enabled ? params.amplitude : 0.0;
      u.uM3DDistortionScale.value.set(params.uvScaleX, params.uvScaleY);
    }

    function attachMaterial(s, mat, ctx) {
      if (!mat) return null;
      if (!matchesTarget(s.params, mat, ctx)) return null;

      if (ctx && ctx.mesh && gdjs.__materialController3D && gdjs.__materialController3D.ensureIsolatedMaterial) {
        mat = gdjs.__materialController3D.ensureIsolatedMaterial(
          { mesh: ctx.mesh, slot: ctx.slot, material: mat }, ctx.root);
      }
      if (!mat) return null;

      var firstAttach = !mat.__m3dDistortion;
      if (!mat.__m3dDistortion) {
        mat.__m3dDistortion = {
          enabled: s.params.enabled,
          uniforms: makeUniforms(s.params)
        };
      } else {
        mat.__m3dDistortion.enabled = s.params.enabled;
        syncUniforms(mat.__m3dDistortion.uniforms, s.params, s.time);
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
      if (mat.__m3dDistortion) {
        mat.__m3dDistortion.enabled = false;
        if (mat.__m3dDistortion.uniforms) {
          mat.__m3dDistortion.uniforms.uM3DDistortionAmplitude.value = 0.0;
        }
        delete mat.__m3dDistortion;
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
          id: 'distortion',
          order: 360,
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
      var delta = typeof dt === 'number' && !isNaN(dt) ? dt : 0.016666;
      s.time += delta * s.params.speed;

      var p = s.params;
      var t = s.time;
      s.materials.forEach(function (mat) {
        if (mat.__m3dDistortion && mat.__m3dDistortion.uniforms) {
          syncUniforms(mat.__m3dDistortion.uniforms, p, t);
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
