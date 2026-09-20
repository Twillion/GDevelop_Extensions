// HologramMaterial3D.runtime.js — Sci-fi hologram transmission contributor for Material 3D Suite.
// Provides scanlines, glitch flicker, tint, and Fresnel edge transparency via ShaderChain Band 870.

if (typeof THREE !== 'undefined' && !gdjs.__hologramMaterial3D) {
  gdjs.__hologramMaterial3D = (function () {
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
      var parts = String(str || '0;255;200').split(';');
      var r = clamp(finite(parts[0], 0), 0, 255) / 255;
      var g = clamp(finite(parts[1], 255), 0, 255) / 255;
      var b = clamp(finite(parts[2], 200), 0, 255) / 255;
      if (target) {
        target.setRGB(r, g, b);
        return target;
      }
      return new THREE.Color(r, g, b);
    }

    // ── Parameter reading ───────────────────────────────────────────────
    function read(b) {
      return {
        enabled:         b._getEnabled         ? !!b._getEnabled() : true,
        color:           b._getColor           ? String(b._getColor()) : '0;255;200',
        scanlineDensity: clamp(finite(b._getScanlineDensity ? b._getScanlineDensity() : 30.0, 30.0), 0.1, 200.0),
        scanlineSpeed:   finite(b._getScanlineSpeed ? b._getScanlineSpeed() : 4.0, 4.0),
        flickerRate:     clamp(finite(b._getFlickerRate ? b._getFlickerRate() : 8.0, 8.0), 0.0, 60.0),
        fresnelAlpha:    b._getFresnelAlpha    ? !!b._getFresnelAlpha() : true,
        fresnelPower:    clamp(finite(b._getFresnelPower ? b._getFresnelPower() : 2.0, 2.0), 0.1, 10.0),
        baseAlpha:       clamp(finite(b._getBaseAlpha ? b._getBaseAlpha() : 0.65, 0.65), 0.0, 1.0),
        targetMode:      b._getTargetMode      ? String(b._getTargetMode()) : 'All materials',
        materialIndex:   b._getMaterialIndex   ? Number(b._getMaterialIndex()) : 0,
        materialName:    b._getMaterialName    ? String(b._getMaterialName()) : '',
        meshName:        b._getMeshName        ? String(b._getMeshName()) : ''
      };
    }

    // ── Per-behavior state bag ──────────────────────────────────────────
    function stateOf(b) {
      if (!b.__hologramState) {
        b.__hologramState = {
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
      return b.__hologramState;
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

    // ── ShaderChain Registration (Band 870 — Overrides) ────────────────
    function injectShader(shader, mat) {
      var s = mat.__m3dHologram;
      if (!s || !s.uniforms) throw new Error('Hologram state missing on material');
      Object.assign(shader.uniforms, s.uniforms);

      if (shader.fragmentShader.indexOf('uM3DHologramEnabled') < 0) {
        var header = [
          'uniform float uM3DHologramEnabled;',
          'uniform vec3 uM3DHologramColor;',
          'uniform float uM3DHologramScanDensity;',
          'uniform float uM3DHologramScanSpeed;',
          'uniform float uM3DHologramTime;',
          'uniform float uM3DHologramFlickerRate;',
          'uniform float uM3DHologramFresnel;',
          'uniform float uM3DHologramFresnelPower;',
          'uniform float uM3DHologramBaseAlpha;'
        ].join('\n') + '\n';
        shader.fragmentShader = header + shader.fragmentShader;
      }

      var body = [
        'if (uM3DHologramEnabled > 0.5) {',
        '  float _hlScan = sin(gl_FragCoord.y * uM3DHologramScanDensity - uM3DHologramTime * uM3DHologramScanSpeed) * 0.5 + 0.5;',
        '  _hlScan = pow(_hlScan, 1.5);',
        '  float _hlFlicker = (uM3DHologramFlickerRate > 0.0) ? (1.0 - fract(sin(floor(uM3DHologramTime * uM3DHologramFlickerRate) * 43.21) * 43758.54) * 0.25) : 1.0;',
        '  vec3 _hlView = normalize(-vViewPosition);',
        '  float _hlDot = clamp(abs(dot(normal, _hlView)), 0.0, 1.0);',
        '  float _hlFresnel = (uM3DHologramFresnel > 0.5) ? pow(1.0 - _hlDot, uM3DHologramFresnelPower) : 0.0;',
        '  vec3 _hlFinalColor = uM3DHologramColor * (_hlScan * 0.6 + 0.4 + _hlFresnel * 0.8);',
        '  gl_FragColor.rgb = _hlFinalColor * _hlFlicker;',
        '  gl_FragColor.a = clamp(uM3DHologramBaseAlpha * (_hlScan * 0.5 + 0.5 + _hlFresnel * 0.8), 0.0, 1.0);',
        '}'
      ].join('\n');

      if (shader.fragmentShader.indexOf('#include <dithering_fragment>') >= 0) {
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <dithering_fragment>',
          '#include <dithering_fragment>\n' + body
        );
      }
    }

    if (gdjs.__m3dShaderChain) {
      gdjs.__m3dShaderChain.register({
        id: 'hologram',
        chunk: 'dithering_fragment',
        order: 870,
        isActive: function (m) {
          return !!(m && m.__m3dHologram && m.__m3dHologram.enabled);
        },
        key: function (m) {
          return m.__m3dHologram && m.__m3dHologram.enabled ? 'hologram-v1' : 'off';
        },
        inject: injectShader
      });
    }

    function makeUniforms(params) {
      var col = parseColor(params.color);
      return {
        uM3DHologramEnabled:      { value: params.enabled ? 1.0 : 0.0 },
        uM3DHologramColor:        { value: col },
        uM3DHologramScanDensity:  { value: params.scanlineDensity },
        uM3DHologramScanSpeed:    { value: params.scanlineSpeed },
        uM3DHologramTime:         { value: 0.0 },
        uM3DHologramFlickerRate:  { value: params.flickerRate },
        uM3DHologramFresnel:      { value: params.fresnelAlpha ? 1.0 : 0.0 },
        uM3DHologramFresnelPower: { value: params.fresnelPower },
        uM3DHologramBaseAlpha:    { value: params.baseAlpha }
      };
    }

    function syncUniforms(u, params, time) {
      u.uM3DHologramEnabled.value = params.enabled ? 1.0 : 0.0;
      parseColor(params.color, u.uM3DHologramColor.value);
      u.uM3DHologramScanDensity.value = params.scanlineDensity;
      u.uM3DHologramScanSpeed.value = params.scanlineSpeed;
      u.uM3DHologramTime.value = time;
      u.uM3DHologramFlickerRate.value = params.flickerRate;
      u.uM3DHologramFresnel.value = params.fresnelAlpha ? 1.0 : 0.0;
      u.uM3DHologramFresnelPower.value = params.fresnelPower;
      u.uM3DHologramBaseAlpha.value = params.baseAlpha;
    }

    function attachMaterial(s, mat, ctx) {
      if (!mat) return null;
      if (!matchesTarget(s.params, mat, ctx)) return null;

      if (ctx && ctx.mesh && gdjs.__materialController3D && gdjs.__materialController3D.ensureIsolatedMaterial) {
        mat = gdjs.__materialController3D.ensureIsolatedMaterial(
          { mesh: ctx.mesh, slot: ctx.slot, material: mat }, ctx.root);
      }
      if (!mat) return null;

      var firstAttach = !mat.__m3dHologram;
      if (!mat.__m3dHologram) {
        mat.__m3dHologramOrig = {
          transparent: mat.transparent,
          depthWrite: mat.depthWrite,
          side: mat.side
        };
        mat.__m3dHologram = {
          enabled: s.params.enabled,
          uniforms: makeUniforms(s.params)
        };
      } else {
        mat.__m3dHologram.enabled = s.params.enabled;
        syncUniforms(mat.__m3dHologram.uniforms, s.params, s.time);
      }

      if (s.params.enabled) {
        mat.transparent = true;
        mat.depthWrite = false;
        mat.side = THREE.DoubleSide;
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
      if (mat.__m3dHologramOrig) {
        mat.transparent = mat.__m3dHologramOrig.transparent;
        mat.depthWrite = mat.__m3dHologramOrig.depthWrite;
        mat.side = mat.__m3dHologramOrig.side;
        delete mat.__m3dHologramOrig;
      }
      if (mat.__m3dHologram) {
        mat.__m3dHologram.enabled = false;
        if (mat.__m3dHologram.uniforms) {
          mat.__m3dHologram.uniforms.uM3DHologramEnabled.value = 0.0;
        }
        delete mat.__m3dHologram;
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
          id: 'hologram',
          order: 870,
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
      s.time += delta;

      var p = s.params;
      var t = s.time;
      s.materials.forEach(function (mat) {
        if (mat.__m3dHologram && mat.__m3dHologram.uniforms) {
          syncUniforms(mat.__m3dHologram.uniforms, p, t);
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
