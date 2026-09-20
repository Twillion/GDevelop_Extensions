// EmissivePulseMaterial3D.runtime.js — Emissive Pulse contributor for Material 3D Core.
// Modulates and adds animated emissive glow (Sine, Heartbeat, Flicker, Strobe) via ShaderChain Band 620.

if (typeof THREE !== 'undefined' && !gdjs.__emissivePulseMaterial3D) {
  gdjs.__emissivePulseMaterial3D = (function () {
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
      var parts = String(str || '255;255;255').split(';');
      var r = clamp(finite(parts[0], 255), 0, 255) / 255;
      var g = clamp(finite(parts[1], 255), 0, 255) / 255;
      var b = clamp(finite(parts[2], 255), 0, 255) / 255;
      if (target) {
        target.setRGB(r, g, b);
        return target;
      }
      return new THREE.Color(r, g, b);
    }

    // ── Parameter reading ───────────────────────────────────────────────
    function read(b) {
      var minI = Math.max(0, finite(b._getMinIntensity ? b._getMinIntensity() : 0.1, 0.1));
      var maxI = Math.max(minI, finite(b._getMaxIntensity ? b._getMaxIntensity() : 3.0, 3.0));
      return {
        enabled:       b._getEnabled       ? !!b._getEnabled() : true,
        waveform:      b._getWaveform      ? String(b._getWaveform()) : 'Sine',
        frequency:     Math.max(0.01, finite(b._getFrequency ? b._getFrequency() : 1.5, 1.5)),
        minIntensity:  minI,
        maxIntensity:  maxI,
        colorTint:     b._getColorTint     ? String(b._getColorTint()) : '255;255;255',
        targetMode:    b._getTargetMode    ? String(b._getTargetMode()) : 'All materials',
        materialIndex: b._getMaterialIndex ? Number(b._getMaterialIndex()) : 0,
        materialName:  b._getMaterialName  ? String(b._getMaterialName()) : '',
        meshName:      b._getMeshName      ? String(b._getMeshName()) : ''
      };
    }

    // ── Per-behavior state bag ──────────────────────────────────────────
    function stateOf(b) {
      if (!b.__emissivePulseState) {
        b.__emissivePulseState = {
          params: null,
          contributor: null,
          root: null,
          state: 'Uninitialized',
          error: '',
          appliedGeneration: -1,
          materials: new Set(),
          time: 0,
          currentIntensity: 0.1,
          flickerSeed: Math.random() * 1000,
          cachedColor: new THREE.Color(1, 1, 1)
        };
      }
      return b.__emissivePulseState;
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

    // ── Waveform Evaluation ─────────────────────────────────────────────
    function evaluateWaveform(waveform, time, freq, seed) {
      var period = 1.0 / freq;
      var phase = (time % period) / period;
      if (phase < 0) phase += 1.0;

      switch (waveform) {
        case 'Heartbeat': {
          // Double systolic pulse in first 35% of cycle, followed by diastolic rest
          var b1 = Math.exp(-Math.pow((phase - 0.08) / 0.04, 2));
          var b2 = 0.7 * Math.exp(-Math.pow((phase - 0.22) / 0.04, 2));
          return clamp(b1 + b2, 0.0, 1.0);
        }
        case 'Strobe': {
          // Sharp flash on for 15% of period
          return phase < 0.15 ? 1.0 : 0.0;
        }
        case 'FluorescentFlicker': {
          // Fast noise with intermittent dropouts simulating a failing ballast
          var tStep = Math.floor(time * 24.0);
          var h = Math.sin(tStep * 12.9898 + seed) * 43758.5453;
          var rnd = h - Math.floor(h);
          if (rnd < 0.15) return 0.05; // temporary dropout
          if (rnd > 0.85) return 1.0;  // bright spike
          return 0.5 + 0.5 * Math.sin(time * freq * Math.PI * 2.0);
        }
        case 'Sine':
        default: {
          return 0.5 + 0.5 * Math.sin(time * freq * Math.PI * 2.0);
        }
      }
    }

    // ── ShaderChain Registration (Band 620 — Lighting Add-ons) ─────────
    function injectShader(shader, mat) {
      var s = mat.__m3dEmissivePulse;
      if (!s || !s.uniforms) throw new Error('EmissivePulse state missing on material');
      Object.assign(shader.uniforms, s.uniforms);

      // Add uniform declarations in fragment header
      shader.fragmentShader =
        'uniform vec3 uM3DPulseColor;\n' +
        'uniform float uM3DPulseIntensity;\n' +
        shader.fragmentShader;

      // In Three.js r160, totalEmissiveRadiance is declared before map_fragment
      // and multiplied by emissiveMap in #include <emissivemap_fragment>.
      // Adding our pulse directly here preserves base emission and emissive maps cleanly.
      if (shader.fragmentShader.indexOf('#include <emissivemap_fragment>') >= 0) {
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <emissivemap_fragment>',
          [
            '#include <emissivemap_fragment>',
            'if (uM3DPulseIntensity > 0.0) {',
            '  totalEmissiveRadiance += uM3DPulseColor * uM3DPulseIntensity;',
            '}'
          ].join('\n')
        );
      }
    }

    if (gdjs.__m3dShaderChain) {
      gdjs.__m3dShaderChain.register({
        id: 'emissive-pulse',
        chunk: 'emissivemap_fragment',
        order: 620,
        isActive: function (m) {
          return !!(m && m.__m3dEmissivePulse && m.__m3dEmissivePulse.enabled);
        },
        key: function (m) {
          return (m && m.__m3dEmissivePulse && m.__m3dEmissivePulse.enabled)
            ? 'emissive-pulse-v1'
            : 'off';
        },
        inject: injectShader
      });
    }

    function cloneColor(c) {
      var out = new THREE.Color(1, 1, 1);
      if (c) {
        if (typeof c.clone === 'function') return c.clone();
        if (typeof c.copy === 'function') return out.copy(c);
        if (c.r !== undefined && c.g !== undefined && c.b !== undefined) out.setRGB(c.r, c.g, c.b);
      }
      return out;
    }

    // ── Uniform Management ──────────────────────────────────────────────
    function makeUniforms(params, initialIntensity, initialColor) {
      return {
        uM3DPulseColor:     { value: cloneColor(initialColor) },
        uM3DPulseIntensity: { value: initialIntensity }
      };
    }

    function syncUniforms(u, intensity, color) {
      u.uM3DPulseIntensity.value = intensity;
      u.uM3DPulseColor.value.copy(color);
    }

    // ── Material Attachment / Detachment ────────────────────────────────
    function attachMaterial(s, mat, ctx) {
      if (!mat) return null;
      if (!matchesTarget(s.params, mat, ctx)) return null;

      if (ctx && ctx.mesh && gdjs.__materialController3D && gdjs.__materialController3D.ensureIsolatedMaterial) {
        mat = gdjs.__materialController3D.ensureIsolatedMaterial(
          { mesh: ctx.mesh, slot: ctx.slot, material: mat }, ctx.root);
      }
      if (!mat) return null;

      var firstAttach = !mat.__m3dEmissivePulse;
      if (firstAttach) {
        mat.__m3dEmissivePulse = {
          enabled: s.params.enabled,
          uniforms: makeUniforms(s.params, s.currentIntensity, s.cachedColor)
        };
      } else {
        mat.__m3dEmissivePulse.enabled = s.params.enabled;
        syncUniforms(mat.__m3dEmissivePulse.uniforms, s.currentIntensity, s.cachedColor);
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
      if (mat.__m3dEmissivePulse) {
        mat.__m3dEmissivePulse.enabled = false;
        delete mat.__m3dEmissivePulse;
      }
      mat.needsUpdate = true;
      s.materials.delete(mat);
    }

    function detachAll(s) {
      Array.from(s.materials).forEach(function (mat) { detachMaterial(s, mat); });
    }

    // ── Synchronization & Lifecycle ─────────────────────────────────────
    function sync(b, o) {
      var s = stateOf(b);
      var root = rootOf(o);
      if (!root || !gdjs.__materialController3D) {
        if (s.root && gdjs.__materialController3D) gdjs.__materialController3D.unregisterContributor(s.root, b);
        detachAll(s);
        s.state = 'WaitingForCore';
        s.error = root ? 'Material 3D controller is not loaded.' : 'No 3D renderer is available.';
        return false;
      }

      s.params = read(b);
      s.root = root;
      parseColor(s.params.colorTint, s.cachedColor);

      if (!s.contributor) {
        s.contributor = {
          id: 'emissive-pulse',
          order: 620,
          requiresPhysical: function () { return false; },
          attach: function (mat, ctx) {
            ctx = ctx || {};
            ctx.root = root;
            attachMaterial(s, mat, ctx);
          },
          detach: function (mat) {
            detachMaterial(s, mat);
          }
        };
      }
      gdjs.__materialController3D.registerContributor(root, b, s.contributor);

      var isCorePresent = hasCore(o, root);
      var targets = gdjs.__materialController3D.resolveBehaviorTargets
        ? gdjs.__materialController3D.resolveBehaviorTargets(root, b)
        : gdjs.__materialController3D.getTargets(root);

      if (!targets.length && !isCorePresent) {
        s.state = 'WaitingForMesh';
        s.error = 'No 3D meshes found on object.';
        return false;
      }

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

      // Detach any materials no longer in target set
      Array.from(s.materials).forEach(function (mat) {
        if (!targetMats.has(mat)) detachMaterial(s, mat);
      });

      s.state = targets.length ? 'Ready' : (isCorePresent ? 'WaitingForCore' : 'WaitingForMesh');
      s.error = '';
      s.appliedGeneration = generation;
      return true;
    }

    function tick(b, o, dt) {
      var s = stateOf(b);
      var root = rootOf(o);
      if (!root || s.state === 'Uninitialized' || s.root !== root) return sync(b, o);

      var controllerState = gdjs.__materialController3D && gdjs.__materialController3D.getState(root, false);
      var generation = controllerState ? controllerState.generation : 0;
      if (generation !== s.appliedGeneration) return sync(b, o);

      // Frame-rate independent time stepping
      var delta = Number.isFinite(dt) ? Math.max(0, dt) : 0.016666;
      s.time += delta;

      var p = s.params || (s.params = read(b));
      if (!p.enabled) {
        s.currentIntensity = 0.0;
      } else {
        var norm = evaluateWaveform(p.waveform, s.time, p.frequency, s.flickerSeed);
        s.currentIntensity = p.minIntensity + (p.maxIntensity - p.minIntensity) * norm;
      }

      // Update uniforms on all attached materials without recompiling
      var curI = s.currentIntensity;
      var curC = s.cachedColor;
      s.materials.forEach(function (mat) {
        if (mat.__m3dEmissivePulse && mat.__m3dEmissivePulse.uniforms) {
          syncUniforms(mat.__m3dEmissivePulse.uniforms, curI, curC);
        }
      });
      return true;
    }

    function dispose(b) {
      var s = stateOf(b);
      detachAll(s);
      if (s.root && gdjs.__materialController3D) {
        gdjs.__materialController3D.unregisterContributor(s.root, b);
      }
      s.state = 'Uninitialized';
      s.root = null;
    }

    return {
      read: read,
      stateOf: stateOf,
      sync: sync,
      tick: tick,
      dispose: dispose,
      evaluateWaveform: evaluateWaveform
    };
  })();
}
