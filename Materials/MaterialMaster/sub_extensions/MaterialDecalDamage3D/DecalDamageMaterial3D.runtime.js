// DecalDamageMaterial3D.runtime.js — Procedural surface wear & decal damage contributor for Material 3D Suite.
// Provides blood, rust, cracks, burns, and custom damage overlays via ShaderChain Band 460.

if (typeof THREE !== 'undefined' && !gdjs.__decalDamageMaterial3D) {
  gdjs.__decalDamageMaterial3D = (function () {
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
      var parts = String(str || '140;10;10').split(';');
      var r = clamp(finite(parts[0], 140), 0, 255) / 255;
      var g = clamp(finite(parts[1], 10), 0, 255) / 255;
      var b = clamp(finite(parts[2], 10), 0, 255) / 255;
      if (target) {
        target.setRGB(r, g, b);
        return target;
      }
      return new THREE.Color(r, g, b);
    }

    var DAMAGE_PRESETS = {
      'Blood':  { color: '140;10;10', roughness: -0.5, scale: 8.0 },
      'Rust':   { color: '160;65;20', roughness: 0.4,  scale: 12.0 },
      'Cracks': { color: '30;30;30',  roughness: 0.2,  scale: 16.0 },
      'Burn':   { color: '20;15;15',  roughness: 0.3,  scale: 10.0 }
    };

    // ── Parameter reading ───────────────────────────────────────────────
    function read(b) {
      var typeStr = b._getDamageType ? String(b._getDamageType()) : 'Blood';
      var ps = DAMAGE_PRESETS[typeStr] || null;

      var col = ps && (!b._getDamageColor || b._getDamageColor() === '140;10;10') ? ps.color : String(b._getDamageColor ? b._getDamageColor() : '140;10;10');
      var rOff = ps && (!b._getRoughnessOffset || Number(b._getRoughnessOffset()) === 0.0) ? ps.roughness : finite(b._getRoughnessOffset ? b._getRoughnessOffset() : -0.5, -0.5);
      var sc = ps && (!b._getMaskScale || Number(b._getMaskScale()) === 8.0) ? ps.scale : finite(b._getMaskScale ? b._getMaskScale() : 8.0, 8.0);

      return {
        enabled:         b._getEnabled         ? !!b._getEnabled() : true,
        damageType:      typeStr,
        damageAmount:    clamp(finite(b._getDamageAmount ? b._getDamageAmount() : 0.0, 0.0), 0.0, 1.0),
        damageColor:     col,
        roughnessOffset: clamp(rOff, -1.0, 1.0),
        maskScale:       clamp(sc, 0.1, 100.0),
        seed:            finite(b._getSeed ? b._getSeed() : 0.0, 0.0),
        targetMode:      b._getTargetMode      ? String(b._getTargetMode()) : 'All materials',
        materialIndex:   b._getMaterialIndex   ? Number(b._getMaterialIndex()) : 0,
        materialName:    b._getMaterialName    ? String(b._getMaterialName()) : '',
        meshName:        b._getMeshName        ? String(b._getMeshName()) : ''
      };
    }

    // ── Per-behavior state bag ──────────────────────────────────────────
    function stateOf(b) {
      if (!b.__decalDamageState) {
        b.__decalDamageState = {
          params: null,
          contributor: null,
          root: null,
          state: 'Uninitialized',
          error: '',
          appliedGeneration: -1,
          materials: new Set()
        };
      }
      return b.__decalDamageState;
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

    // ── ShaderChain Registration (Band 460 — Surface Inputs) ───────────
    function injectShader(shader, mat) {
      var s = mat.__m3dDecalDamage;
      if (!s || !s.uniforms) throw new Error('DecalDamage state missing on material');
      Object.assign(shader.uniforms, s.uniforms);

      // Vertex shader injection: pass mesh-space position
      if (shader.vertexShader.indexOf('vM3DDecalDamagePos') < 0) {
        shader.vertexShader = 'varying vec3 vM3DDecalDamagePos;\n' + shader.vertexShader;
        if (shader.vertexShader.indexOf('#include <project_vertex>') >= 0) {
          shader.vertexShader = shader.vertexShader.replace(
            '#include <project_vertex>',
            'vM3DDecalDamagePos = transformed;\n#include <project_vertex>'
          );
        } else if (shader.vertexShader.indexOf('#include <begin_vertex>') >= 0) {
          shader.vertexShader = shader.vertexShader.replace(
            '#include <begin_vertex>',
            '#include <begin_vertex>\nvM3DDecalDamagePos = transformed;'
          );
        }
      }

      // Fragment shader injection: noise functions & uniforms
      if (shader.fragmentShader.indexOf('vM3DDecalDamagePos') < 0) {
        var header = [
          'varying vec3 vM3DDecalDamagePos;',
          'uniform float uM3DDecalDamageAmount;',
          'uniform vec3 uM3DDecalDamageColor;',
          'uniform float uM3DDecalDamageRoughness;',
          'uniform float uM3DDecalDamageScale;',
          'uniform float uM3DDecalDamageSeed;',
          'float _m3dDecalDamageMask;',
          '',
          'float _m3dDecalDamageHash(vec3 p) {',
          '  return fract(sin(dot(p, vec3(12.9898, 78.233, 45.164))) * 43758.5453);',
          '}',
          'float _m3dDecalDamageNoise(vec3 p) {',
          '  vec3 i = floor(p);',
          '  vec3 f = fract(p);',
          '  f = f * f * (3.0 - 2.0 * f);',
          '  float n000 = _m3dDecalDamageHash(i + vec3(0.0, 0.0, 0.0));',
          '  float n100 = _m3dDecalDamageHash(i + vec3(1.0, 0.0, 0.0));',
          '  float n010 = _m3dDecalDamageHash(i + vec3(0.0, 1.0, 0.0));',
          '  float n110 = _m3dDecalDamageHash(i + vec3(1.0, 1.0, 0.0));',
          '  float n001 = _m3dDecalDamageHash(i + vec3(0.0, 0.0, 1.0));',
          '  float n101 = _m3dDecalDamageHash(i + vec3(1.0, 0.0, 1.0));',
          '  float n011 = _m3dDecalDamageHash(i + vec3(0.0, 1.0, 1.0));',
          '  float n111 = _m3dDecalDamageHash(i + vec3(1.0, 1.0, 1.0));',
          '  float nx00 = mix(n000, n100, f.x);',
          '  float nx10 = mix(n010, n110, f.x);',
          '  float nx01 = mix(n001, n101, f.x);',
          '  float nx11 = mix(n011, n111, f.x);',
          '  float nxy0 = mix(nx00, nx10, f.y);',
          '  float nxy1 = mix(nx01, nx11, f.y);',
          '  return mix(nxy0, nxy1, f.z);',
          '}',
          'float _m3dDecalDamageFbm(vec3 p) {',
          '  return _m3dDecalDamageNoise(p) * 0.7 + _m3dDecalDamageNoise(p * 2.02 + vec3(4.1, 1.7, 3.2)) * 0.3;',
          '}',
          ''
        ].join('\n');
        shader.fragmentShader = header + shader.fragmentShader;
      }

      var mapPatch = [
        '_m3dDecalDamageMask = 0.0;',
        'if (uM3DDecalDamageAmount > 0.0) {',
        '  vec3 _dmPos = (vM3DDecalDamagePos + vec3(uM3DDecalDamageSeed * 13.1, uM3DDecalDamageSeed * 27.7, uM3DDecalDamageSeed * 41.3)) * uM3DDecalDamageScale;',
        '  float _dmNoise = _m3dDecalDamageFbm(_dmPos);',
        '  _m3dDecalDamageMask = smoothstep(1.0 - uM3DDecalDamageAmount, min(1.0, 1.0 - uM3DDecalDamageAmount + 0.15), _dmNoise);',
        '  diffuseColor.rgb = mix(diffuseColor.rgb, uM3DDecalDamageColor, _m3dDecalDamageMask);',
        '}'
      ].join('\n');

      var roughnessPatch = [
        'if (_m3dDecalDamageMask > 0.0) {',
        '  roughnessFactor = clamp(roughnessFactor + uM3DDecalDamageRoughness * _m3dDecalDamageMask, 0.04, 1.0);',
        '}'
      ].join('\n');

      if (shader.fragmentShader.indexOf('#include <map_fragment>') >= 0) {
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <map_fragment>',
          '#include <map_fragment>\n' + mapPatch
        );
      } else if (shader.fragmentShader.indexOf('diffuseColor *= sampledDiffuseColor;') >= 0) {
        shader.fragmentShader = shader.fragmentShader.replace(
          'diffuseColor *= sampledDiffuseColor;',
          'diffuseColor *= sampledDiffuseColor;\n' + mapPatch
        );
      } else if (shader.fragmentShader.indexOf('#include <dithering_fragment>') >= 0) {
        var ditherPatch = mapPatch.replace(/diffuseColor\.rgb = mix\(diffuseColor\.rgb/g, 'gl_FragColor.rgb = mix(gl_FragColor.rgb');
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <dithering_fragment>',
          '#include <dithering_fragment>\n' + ditherPatch
        );
      }

      if (shader.fragmentShader.indexOf('#include <roughnessmap_fragment>') >= 0) {
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <roughnessmap_fragment>',
          '#include <roughnessmap_fragment>\n' + roughnessPatch
        );
      }
    }

    if (gdjs.__m3dShaderChain) {
      gdjs.__m3dShaderChain.register({
        id: 'decal-damage',
        chunk: 'map_fragment',
        order: 460,
        isActive: function (m) {
          return !!(m && m.__m3dDecalDamage && m.__m3dDecalDamage.enabled);
        },
        key: function (m) {
          return m.__m3dDecalDamage && m.__m3dDecalDamage.enabled ? 'decal-damage-v1' : 'off';
        },
        inject: injectShader
      });
    }

    function makeUniforms(params) {
      var col = parseColor(params.damageColor);
      return {
        uM3DDecalDamageAmount:    { value: params.enabled ? params.damageAmount : 0.0 },
        uM3DDecalDamageColor:     { value: col },
        uM3DDecalDamageRoughness: { value: params.roughnessOffset },
        uM3DDecalDamageScale:     { value: params.maskScale },
        uM3DDecalDamageSeed:      { value: params.seed }
      };
    }

    function syncUniforms(u, params) {
      u.uM3DDecalDamageAmount.value = params.enabled ? params.damageAmount : 0.0;
      parseColor(params.damageColor, u.uM3DDecalDamageColor.value);
      u.uM3DDecalDamageRoughness.value = params.roughnessOffset;
      u.uM3DDecalDamageScale.value = params.maskScale;
      u.uM3DDecalDamageSeed.value = params.seed;
    }

    function attachMaterial(s, mat, ctx) {
      if (!mat) return null;
      if (!matchesTarget(s.params, mat, ctx)) return null;

      if (ctx && ctx.mesh && gdjs.__materialController3D && gdjs.__materialController3D.ensureIsolatedMaterial) {
        mat = gdjs.__materialController3D.ensureIsolatedMaterial(
          { mesh: ctx.mesh, slot: ctx.slot, material: mat }, ctx.root);
      }
      if (!mat) return null;

      var firstAttach = !mat.__m3dDecalDamage;
      if (!mat.__m3dDecalDamage) {
        mat.__m3dDecalDamage = {
          enabled: s.params.enabled,
          uniforms: makeUniforms(s.params)
        };
      } else {
        mat.__m3dDecalDamage.enabled = s.params.enabled;
        syncUniforms(mat.__m3dDecalDamage.uniforms, s.params);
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
      if (mat.__m3dDecalDamage) {
        mat.__m3dDecalDamage.enabled = false;
        if (mat.__m3dDecalDamage.uniforms) {
          mat.__m3dDecalDamage.uniforms.uM3DDecalDamageAmount.value = 0.0;
        }
        delete mat.__m3dDecalDamage;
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
          id: 'decal-damage',
          order: 460,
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
        if (mat.__m3dDecalDamage && mat.__m3dDecalDamage.uniforms) {
          syncUniforms(mat.__m3dDecalDamage.uniforms, p);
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
      presets: DAMAGE_PRESETS
    };
  })();
}
