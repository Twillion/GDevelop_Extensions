// SubsurfaceMaterial3D.runtime.js — Translucency & subsurface scattering contributor for Material 3D Suite.
// Simulates wrapped diffuse transmission through skin, wax, jade, and foliage via ShaderChain Band 650.

if (typeof THREE !== 'undefined' && !gdjs.__subsurfaceMaterial3D) {
  gdjs.__subsurfaceMaterial3D = (function () {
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
      var parts = String(str || '255;80;40').split(';');
      var r = clamp(finite(parts[0], 255), 0, 255) / 255;
      var g = clamp(finite(parts[1], 80), 0, 255) / 255;
      var b = clamp(finite(parts[2], 40), 0, 255) / 255;
      if (target) {
        target.setRGB(r, g, b);
        return target;
      }
      return new THREE.Color(r, g, b);
    }

    // ── Parameter reading ───────────────────────────────────────────────
    function read(b) {
      return {
        enabled:            b._getEnabled            ? !!b._getEnabled() : true,
        subsurfaceColor:    b._getSubsurfaceColor    ? String(b._getSubsurfaceColor()) : '255;80;40',
        scatteringStrength: clamp(finite(b._getScatteringStrength ? b._getScatteringStrength() : 0.7, 0.7), 0.0, 5.0),
        wrapFactor:         clamp(finite(b._getWrapFactor ? b._getWrapFactor() : 0.4, 0.4), 0.0, 1.0),
        transmissionPower:  clamp(finite(b._getTransmissionPower ? b._getTransmissionPower() : 2.0, 2.0), 0.1, 10.0),
        targetMode:         b._getTargetMode         ? String(b._getTargetMode()) : 'All materials',
        materialIndex:      b._getMaterialIndex      ? Number(b._getMaterialIndex()) : 0,
        materialName:       b._getMaterialName       ? String(b._getMaterialName()) : '',
        meshName:           b._getMeshName           ? String(b._getMeshName()) : ''
      };
    }

    // ── Per-behavior state bag ──────────────────────────────────────────
    function stateOf(b) {
      if (!b.__subsurfaceState) {
        b.__subsurfaceState = {
          params: null,
          contributor: null,
          root: null,
          state: 'Uninitialized',
          error: '',
          appliedGeneration: -1,
          materials: new Set()
        };
      }
      return b.__subsurfaceState;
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

    // ── ShaderChain Registration (Band 650 — Lighting Add-ons) ─────────
    function injectShader(shader, mat) {
      var s = mat.__m3dSubsurface;
      if (!s || !s.uniforms) throw new Error('Subsurface state missing on material');
      Object.assign(shader.uniforms, s.uniforms);

      if (shader.fragmentShader.indexOf('uM3DSubsurfaceStrength') < 0) {
        var header = [
          'uniform vec3 uM3DSubsurfaceColor;',
          'uniform float uM3DSubsurfaceStrength;',
          'uniform float uM3DSubsurfaceWrap;',
          'uniform float uM3DSubsurfacePower;'
        ].join('\n') + '\n';
        shader.fragmentShader = header + shader.fragmentShader;
      }

      var body = [
        'if (uM3DSubsurfaceStrength > 0.0) {',
        '  vec3 _sssView = normalize(-vViewPosition);',
        '  float _sssScatter = pow(clamp(dot(_sssView, -normal) + uM3DSubsurfaceWrap, 0.0, 1.0) / (1.0 + uM3DSubsurfaceWrap), uM3DSubsurfacePower);',
        '  vec3 _sssRadiance = uM3DSubsurfaceColor * (_sssScatter * uM3DSubsurfaceStrength);',
        '  reflectedLight.directDiffuse += _sssRadiance;',
        '}'
      ].join('\n');

      if (shader.fragmentShader.indexOf('#include <lights_fragment_end>') >= 0) {
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <lights_fragment_end>',
          '#include <lights_fragment_end>\n' + body
        );
      } else if (shader.fragmentShader.indexOf('#include <emissivemap_fragment>') >= 0) {
        var emBody = body.replace('reflectedLight.directDiffuse +=', 'totalEmissiveRadiance +=');
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <emissivemap_fragment>',
          '#include <emissivemap_fragment>\n' + emBody
        );
      } else if (shader.fragmentShader.indexOf('#include <dithering_fragment>') >= 0) {
        var ditherBody = body.replace('reflectedLight.directDiffuse +=', 'gl_FragColor.rgb +=');
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <dithering_fragment>',
          '#include <dithering_fragment>\n' + ditherBody
        );
      }
    }

    if (gdjs.__m3dShaderChain) {
      gdjs.__m3dShaderChain.register({
        id: 'subsurface',
        chunk: 'lights_fragment_end',
        order: 650,
        isActive: function (m) {
          return !!(m && m.__m3dSubsurface && m.__m3dSubsurface.enabled &&
                    m.__m3dSubsurface.uniforms && m.__m3dSubsurface.uniforms.uM3DSubsurfaceStrength.value > 0);
        },
        key: function (m) {
          return m.__m3dSubsurface && m.__m3dSubsurface.enabled ? 'subsurface-v1' : 'off';
        },
        inject: injectShader
      });
    }

    function makeUniforms(params) {
      var col = parseColor(params.subsurfaceColor);
      return {
        uM3DSubsurfaceColor:    { value: col },
        uM3DSubsurfaceStrength: { value: params.enabled ? params.scatteringStrength : 0.0 },
        uM3DSubsurfaceWrap:     { value: params.wrapFactor },
        uM3DSubsurfacePower:    { value: params.transmissionPower }
      };
    }

    function syncUniforms(u, params) {
      parseColor(params.subsurfaceColor, u.uM3DSubsurfaceColor.value);
      u.uM3DSubsurfaceStrength.value = params.enabled ? params.scatteringStrength : 0.0;
      u.uM3DSubsurfaceWrap.value = params.wrapFactor;
      u.uM3DSubsurfacePower.value = params.transmissionPower;
    }

    function attachMaterial(s, mat, ctx) {
      if (!mat) return null;
      if (!matchesTarget(s.params, mat, ctx)) return null;

      if (ctx && ctx.mesh && gdjs.__materialController3D && gdjs.__materialController3D.ensureIsolatedMaterial) {
        mat = gdjs.__materialController3D.ensureIsolatedMaterial(
          { mesh: ctx.mesh, slot: ctx.slot, material: mat }, ctx.root);
      }
      if (!mat) return null;

      var firstAttach = !mat.__m3dSubsurface;
      if (!mat.__m3dSubsurface) {
        mat.__m3dSubsurface = {
          enabled: s.params.enabled,
          uniforms: makeUniforms(s.params)
        };
      } else {
        mat.__m3dSubsurface.enabled = s.params.enabled;
        syncUniforms(mat.__m3dSubsurface.uniforms, s.params);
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
      if (mat.__m3dSubsurface) {
        mat.__m3dSubsurface.enabled = false;
        if (mat.__m3dSubsurface.uniforms) {
          mat.__m3dSubsurface.uniforms.uM3DSubsurfaceStrength.value = 0.0;
        }
        delete mat.__m3dSubsurface;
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
          id: 'subsurface',
          order: 650,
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
        if (mat.__m3dSubsurface && mat.__m3dSubsurface.uniforms) {
          syncUniforms(mat.__m3dSubsurface.uniforms, p);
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
