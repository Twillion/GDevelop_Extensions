// TriplanarMaterial3D.runtime.js — Seamless 3-axis triplanar projection contributor for Material 3D Suite.
// Eliminates UV seams across complex terrain and cliff meshes via ShaderChain Band 250.

if (typeof THREE !== 'undefined' && !gdjs.__triplanarMaterial3D) {
  gdjs.__triplanarMaterial3D = (function () {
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

    var defaultTriTexture = null;
    function getDefaultTriplanarTexture() {
      if (defaultTriTexture) return defaultTriTexture;
      var size = 64;
      var data = new Uint8Array(size * size * 4);
      for (var y = 0; y < size; y++) {
        for (var x = 0; x < size; x++) {
          var isGrid = (x % 16 === 0 || y % 16 === 0);
          var checker = ((Math.floor(x / 8) + Math.floor(y / 8)) % 2 === 0);
          var idx = (y * size + x) * 4;
          var val = isGrid ? 80 : (checker ? 180 : 140);
          data[idx] = val;
          data[idx + 1] = val;
          data[idx + 2] = val;
          data[idx + 3] = 255;
        }
      }
      defaultTriTexture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
      defaultTriTexture.wrapS = THREE.RepeatWrapping;
      defaultTriTexture.wrapT = THREE.RepeatWrapping;
      defaultTriTexture.needsUpdate = true;
      return defaultTriTexture;
    }

    // ── Parameter reading ───────────────────────────────────────────────
    function read(b) {
      return {
        enabled:        b._getEnabled        ? !!b._getEnabled() : true,
        textureMap:     b._getTextureMap     ? String(b._getTextureMap()) : '',
        tileScale:      clamp(finite(b._getTileScale ? b._getTileScale() : 1.0, 1.0), 0.001, 100.0),
        blendSharpness: clamp(finite(b._getBlendSharpness ? b._getBlendSharpness() : 4.0, 4.0), 1.0, 16.0),
        targetMode:     b._getTargetMode     ? String(b._getTargetMode()) : 'All materials',
        materialIndex:  b._getMaterialIndex  ? Number(b._getMaterialIndex()) : 0,
        materialName:   b._getMaterialName   ? String(b._getMaterialName()) : '',
        meshName:       b._getMeshName       ? String(b._getMeshName()) : ''
      };
    }

    // ── Per-behavior state bag ──────────────────────────────────────────
    function stateOf(b) {
      if (!b.__triplanarState) {
        b.__triplanarState = {
          params: null,
          contributor: null,
          root: null,
          state: 'Uninitialized',
          error: '',
          appliedGeneration: -1,
          materials: new Set(),
          cachedTexture: null,
          lastResourceName: ''
        };
      }
      return b.__triplanarState;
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

    function resolveTexture(s, game) {
      var name = s.params ? s.params.textureMap : '';
      if (!name) return getDefaultTriplanarTexture();
      if (s.cachedTexture && s.lastResourceName === name) return s.cachedTexture;

      var tex = null;
      if (game && typeof game.getImageManager === 'function') {
        var im = game.getImageManager();
        if (im && typeof im.getThreeTexture === 'function') {
          tex = im.getThreeTexture(name);
        }
      } else if (typeof gdjs !== 'undefined' && gdjs.imageManager && typeof gdjs.imageManager.getThreeTexture === 'function') {
        tex = gdjs.imageManager.getThreeTexture(name);
      }

      if (tex) {
        tex.wrapS = THREE.RepeatWrapping;
        tex.wrapT = THREE.RepeatWrapping;
        s.cachedTexture = tex;
        s.lastResourceName = name;
        return tex;
      }
      return getDefaultTriplanarTexture();
    }

    // ── ShaderChain Registration (Band 250 — UV Synthesis) ─────────────
    function injectShader(shader, mat) {
      var s = mat.__m3dTriplanar;
      if (!s || !s.uniforms) throw new Error('Triplanar state missing on material');
      Object.assign(shader.uniforms, s.uniforms);

      // Positions and projection weights must use the same mesh-space axes.
      var positionStage = shader.vertexShader.indexOf('#include <project_vertex>') >= 0
        ? '#include <project_vertex>' : '#include <begin_vertex>';
      if (shader.vertexShader.indexOf(positionStage) < 0) {
        throw new Error('Triplanar requires a Three.js vertex position stage');
      }
      var hasObjectNormal = shader.vertexShader.indexOf('#include <beginnormal_vertex>') >= 0;
      var normalSource = hasObjectNormal ? 'objectNormal' : 'normal';
      var writeNormal = 'vM3DTriplanarNormal = ' + normalSource + ';';
      if (mat.isMeshBasicMaterial && hasObjectNormal) {
        writeNormal = [
          '#if defined( USE_ENVMAP ) || defined( USE_SKINNING )',
          'vM3DTriplanarNormal = objectNormal;',
          '#else',
          'vM3DTriplanarNormal = normal;',
          '#endif'
        ].join('\n');
      }
      var varyings = 'varying vec3 vM3DTriplanarPos;\nvarying vec3 vM3DTriplanarNormal;\n';
      var writePosition = 'vM3DTriplanarPos = transformed;\n' + writeNormal;
      shader.vertexShader = varyings + shader.vertexShader.replace(positionStage,
        positionStage === '#include <project_vertex>'
          ? writePosition + '\n' + positionStage : positionStage + '\n' + writePosition);

      // Fragment shader injection: uniforms & triplanar blending
      if (shader.fragmentShader.indexOf('vM3DTriplanarPos') < 0) {
        var header = [
          'uniform sampler2D uM3DTriplanarMap;',
          'uniform float uM3DTriplanarScale;',
          'uniform float uM3DTriplanarSharpness;',
          'uniform float uM3DTriplanarEnabled;'
        ].join('\n') + '\n';
        shader.fragmentShader = varyings + header + shader.fragmentShader;
      }

      var body = [
        'if (uM3DTriplanarEnabled > 0.5) {',
        '  vec3 _tpNormal = vM3DTriplanarNormal / max(length(vM3DTriplanarNormal), 0.0001);',
        '  vec3 _tpWeights = pow(abs(_tpNormal), vec3(uM3DTriplanarSharpness));',
        '  _tpWeights = _tpWeights / max(0.0001, _tpWeights.x + _tpWeights.y + _tpWeights.z);',
        '  vec2 _uvX = vM3DTriplanarPos.zy * uM3DTriplanarScale;',
        '  vec2 _uvY = vM3DTriplanarPos.xz * uM3DTriplanarScale;',
        '  vec2 _uvZ = vM3DTriplanarPos.xy * uM3DTriplanarScale;',
        '  vec4 _colX = texture2D(uM3DTriplanarMap, _uvX);',
        '  vec4 _colY = texture2D(uM3DTriplanarMap, _uvY);',
        '  vec4 _colZ = texture2D(uM3DTriplanarMap, _uvZ);',
        '  vec4 _triColor = _colX * _tpWeights.x + _colY * _tpWeights.y + _colZ * _tpWeights.z;',
        '  diffuseColor *= _triColor;',
        '}'
      ].join('\n');

      if (shader.fragmentShader.indexOf('#include <map_fragment>') >= 0) {
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <map_fragment>',
          '#include <map_fragment>\n' + body
        );
      } else if (shader.fragmentShader.indexOf('diffuseColor *= sampledDiffuseColor;') >= 0) {
        shader.fragmentShader = shader.fragmentShader.replace(
          'diffuseColor *= sampledDiffuseColor;',
          'diffuseColor *= sampledDiffuseColor;\n' + body
        );
      } else if (shader.fragmentShader.indexOf('#include <dithering_fragment>') >= 0) {
        var ditherBody = body.replace('diffuseColor *= _triColor;', 'gl_FragColor.rgb *= _triColor.rgb;');
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <dithering_fragment>',
          '#include <dithering_fragment>\n' + ditherBody
        );
      }
    }

    if (gdjs.__m3dShaderChain) {
      gdjs.__m3dShaderChain.register({
        id: 'triplanar',
        chunk: 'map_fragment',
        order: 250,
        isActive: function (m) {
          return !!(m && m.__m3dTriplanar && m.__m3dTriplanar.enabled);
        },
        key: function (m) {
          return m.__m3dTriplanar && m.__m3dTriplanar.enabled ? 'triplanar-v2' : 'off';
        },
        inject: injectShader
      });
    }

    function makeUniforms(params, tex) {
      return {
        uM3DTriplanarMap:       { value: tex },
        uM3DTriplanarScale:     { value: params.tileScale },
        uM3DTriplanarSharpness: { value: params.blendSharpness },
        uM3DTriplanarEnabled:   { value: params.enabled ? 1.0 : 0.0 }
      };
    }

    function syncUniforms(u, params, tex) {
      if (tex) u.uM3DTriplanarMap.value = tex;
      u.uM3DTriplanarScale.value = params.tileScale;
      u.uM3DTriplanarSharpness.value = params.blendSharpness;
      u.uM3DTriplanarEnabled.value = params.enabled ? 1.0 : 0.0;
    }

    function attachMaterial(s, mat, ctx, tex) {
      if (!mat) return null;
      if (!matchesTarget(s.params, mat, ctx)) return null;

      if (ctx && ctx.mesh && gdjs.__materialController3D && gdjs.__materialController3D.ensureIsolatedMaterial) {
        mat = gdjs.__materialController3D.ensureIsolatedMaterial(
          { mesh: ctx.mesh, slot: ctx.slot, material: mat }, ctx.root);
      }
      if (!mat) return null;

      var firstAttach = !mat.__m3dTriplanar;
      if (!mat.__m3dTriplanar) {
        mat.__m3dTriplanar = {
          enabled: s.params.enabled,
          uniforms: makeUniforms(s.params, tex)
        };
      } else {
        mat.__m3dTriplanar.enabled = s.params.enabled;
        syncUniforms(mat.__m3dTriplanar.uniforms, s.params, tex);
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
      if (mat.__m3dTriplanar) {
        mat.__m3dTriplanar.enabled = false;
        if (mat.__m3dTriplanar.uniforms) {
          mat.__m3dTriplanar.uniforms.uM3DTriplanarEnabled.value = 0.0;
        }
        delete mat.__m3dTriplanar;
      }
      mat.needsUpdate = true;
      s.materials.delete(mat);
    }

    function detachAll(s) {
      Array.from(s.materials).forEach(function (mat) { detachMaterial(s, mat); });
    }

    // ── Lifecycle ───────────────────────────────────────────────────────
    function sync(behavior, object, game) {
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
      var tex = resolveTexture(s, game);

      if (!s.contributor) {
        s.contributor = {
          id: 'triplanar',
          order: 250,
          requiresPhysical: function () { return false; },
          attach: function (mat, ctx) {
            attachMaterial(s, mat, ctx, tex);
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
        attachMaterial(s, t.material, { root: root, mesh: t.mesh, slot: t.slot, generation: generation }, tex);
      }

      s.appliedGeneration = generation;
      s.state = targets.length ? 'Ready' : (isCorePresent ? 'WaitingForCore' : 'WaitingForMesh');
      s.error = '';
      return true;
    }

    function tick(behavior, object, dt, game) {
      var s = stateOf(behavior);
      var root = rootOf(object);
      var cs = root && gdjs.__materialController3D ? gdjs.__materialController3D.getState(root, false) : null;
      var g = cs ? cs.generation : 0;

      if (!root || s.state === 'Uninitialized' || s.root !== root || g !== s.appliedGeneration) {
        sync(behavior, object, game);
      }
      if (s.state !== 'Ready') return;

      s.params = read(behavior);
      var p = s.params;
      var tex = resolveTexture(s, game);

      s.materials.forEach(function (mat) {
        if (mat.__m3dTriplanar && mat.__m3dTriplanar.uniforms) {
          syncUniforms(mat.__m3dTriplanar.uniforms, p, tex);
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
      getDefaultTriplanarTexture: getDefaultTriplanarTexture
    };
  })();
}
