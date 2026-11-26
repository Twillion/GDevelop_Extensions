// ToonRampMaterial3D.runtime.js — Stepped anime cel-shading contributor for Material 3D Suite.
// Remaps direct and ambient lighting into stepped bands with hard specular highlights at shader order 400.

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

    // ── ShaderChain Registration (400 — before additive lighting contributors) ──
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
        '  const vec3 _m3dLumW = vec3(0.2126, 0.7152, 0.0722);',
        '  vec3 _m3dCelN = normalize(mix(nonPerturbedNormal, normal, 0.35));',
        '  float _m3dAlbedo = max(dot(material.diffuseColor.rgb, _m3dLumW), 0.025);',
        '  float _m3dDirectIrr = 3.14159265 * dot(reflectedLight.directDiffuse, _m3dLumW) / _m3dAlbedo;',
        '  vec3 _m3dKeyDir = vec3(0.0, 0.5, 0.866);',
        '  float _m3dBestLW = 0.0;',
        '  float _m3dLW = 0.0;',
        '  #if NUM_DIR_LIGHTS > 0',
        '    #pragma unroll_loop_start',
        '    for ( int i = 0; i < NUM_DIR_LIGHTS; i ++ ) {',
        '      _m3dLW = dot( directionalLights[ i ].color, _m3dLumW );',
        '      if ( _m3dLW > _m3dBestLW ) {',
        '        _m3dBestLW = _m3dLW;',
        '        _m3dKeyDir = directionalLights[ i ].direction;',
        '      }',
        '    }',
        '    #pragma unroll_loop_end',
        '  #endif',
        '  float _m3dGeomNL = (_m3dBestLW > 0.0001) ? dot(_m3dCelN, _m3dKeyDir) : clamp(_m3dDirectIrr - 0.5, -1.0, 1.0);',
        '  float _m3dHalfLambert = clamp(_m3dGeomNL * 0.5 + 0.5, 0.0, 1.0);',
        '  float _m3dShadowGate = clamp(_m3dDirectIrr * 0.95, 0.0, 1.0);',
        '  float _m3dDrive = clamp(mix(_m3dHalfLambert * 0.45, _m3dHalfLambert, _m3dShadowGate) * 0.78 + clamp(_m3dDirectIrr * 0.24, 0.0, 0.35), 0.0, 1.0);',
        '  float _m3dSteps = max(2.0, uM3DToonSteps);',
        '  float _m3dFw = clamp(fwidth(_m3dDrive), 0.004, 0.025);',
        '  float _m3dEdge = clamp(max(_m3dFw, uM3DToonSmoothness * 0.22), 0.005, 0.028);',
        '  float _m3dScaled = _m3dDrive * (_m3dSteps - 1.0);',
        '  float _m3dIdx = floor(_m3dScaled);',
        '  float _m3dFrac = _m3dScaled - _m3dIdx;',
        '  float _m3dBandT = smoothstep(0.5 - _m3dEdge, 0.5 + _m3dEdge, _m3dFrac);',
        '  float _m3dCel = clamp((_m3dIdx + _m3dBandT) / (_m3dSteps - 1.0), 0.0, 1.0);',
        '  vec3 _m3dShadowTint = vec3(0.58, 0.52, 0.49);',
        '  vec3 _m3dMidTint    = vec3(0.96, 0.92, 0.88);',
        '  vec3 _m3dHighTint   = vec3(1.38, 1.28, 1.15);',
        '  vec3 _m3dRamp = (_m3dCel < 0.5)',
        '    ? mix(_m3dShadowTint, _m3dMidTint, _m3dCel * 2.0)',
        '    : mix(_m3dMidTint, _m3dHighTint, (_m3dCel - 0.5) * 2.0);',
        '  float _m3dNdotV = clamp(dot(_m3dCelN, geometryViewDir), 0.0, 1.0);',
        '  float _m3dRim = (1.0 - _m3dNdotV) * smoothstep(0.22, 0.62, _m3dDrive);',
        '  float _m3dRimStep = smoothstep(0.55 - _m3dEdge, 0.58 + _m3dEdge, _m3dRim);',
        '  vec3 _m3dRimBoost = vec3(0.42, 0.36, 0.26) * _m3dRimStep;',
        '  vec3 _m3dLit = material.diffuseColor.rgb * (_m3dRamp + _m3dRimBoost);',
        '  reflectedLight.directDiffuse = _m3dLit * 0.72;',
        '  reflectedLight.indirectDiffuse = _m3dLit * 0.28;',
        '  if (uM3DToonHardSpecular > 0.5) {',
        '    float _m3dSpecLum = dot(reflectedLight.directSpecular, _m3dLumW);',
        '    reflectedLight.directSpecular = (_m3dSpecLum > 0.2) ? (reflectedLight.directSpecular * 1.35) : vec3(0.0);',
        '  } else {',
        '    reflectedLight.directSpecular *= 0.10;',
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
        order: 400,
        isActive: function (m) {
          return !!(m && m.__m3dToonRamp && m.__m3dToonRamp.enabled);
        },
        key: function (m) {
          return m.__m3dToonRamp && m.__m3dToonRamp.enabled ? 'toon-ramp-telltale-v2' : 'off';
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
