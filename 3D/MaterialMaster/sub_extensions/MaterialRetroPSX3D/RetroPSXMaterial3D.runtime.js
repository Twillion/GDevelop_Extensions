// RetroPSXMaterial3D.runtime.js — Retro PSX and Pixelated Material contributor for Material 3D Suite.
// Implements fixed-point vertex jitter, affine texture swimming, UV pixelation, 
// 15-bit color banding, 4x4 Bayer dithering, and point-sampling enforcement.

if (typeof THREE !== 'undefined' && !gdjs.__retroPSXMaterial3D) {
  gdjs.__retroPSXMaterial3D = (function () {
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

    var RETRO_PRESETS = {
      'Authentic PSX': {
        enablePixelation: true,
        pixelMode: 'UV Resolution',
        pixelResolutionX: 32,
        pixelResolutionY: 32,
        worldTexelDensity: 32.0,
        forceNearestFilter: true,
        enableAffineWarp: true,
        affineIntensity: 1.0,
        enableVertexSnap: true,
        vertexSnapResolution: 240,
        colorBands: 32,
        ditherStrength: 1.2,
        ditherScale: 2.0
      },
      'Crunchy Pixel Art': {
        enablePixelation: true,
        pixelMode: 'UV Resolution',
        pixelResolutionX: 24,
        pixelResolutionY: 24,
        worldTexelDensity: 24.0,
        forceNearestFilter: true,
        enableAffineWarp: false,
        affineIntensity: 0.0,
        enableVertexSnap: false,
        vertexSnapResolution: 0,
        colorBands: 12,
        ditherStrength: 1.5,
        ditherScale: 2.0
      },
      'Dithered 16-Bit': {
        enablePixelation: false,
        pixelMode: 'UV Resolution',
        pixelResolutionX: 64,
        pixelResolutionY: 64,
        worldTexelDensity: 32.0,
        forceNearestFilter: false,
        enableAffineWarp: false,
        affineIntensity: 0.0,
        enableVertexSnap: false,
        vertexSnapResolution: 0,
        colorBands: 16,
        ditherStrength: 1.5,
        ditherScale: 2.0
      },
      'Vertex Wobble Only': {
        enablePixelation: false,
        pixelMode: 'UV Resolution',
        pixelResolutionX: 64,
        pixelResolutionY: 64,
        worldTexelDensity: 32.0,
        forceNearestFilter: false,
        enableAffineWarp: false,
        affineIntensity: 0.0,
        enableVertexSnap: true,
        vertexSnapResolution: 160,
        colorBands: 0,
        ditherStrength: 0.0,
        ditherScale: 1.0
      }
    };

    function read(b) {
      var preset = b._getPreset ? String(b._getPreset()) : 'Custom';
      var ps = RETRO_PRESETS[preset] || null;
      // Every editor property has a getter. A selected preset must win over those
      // stored Custom values; setters switch to Custom before changing a field.
      var enablePixelation = ps ? ps.enablePixelation : (b._getEnablePixelation ? !!b._getEnablePixelation() : true);
      var pixelMode = ps ? ps.pixelMode : (b._getPixelMode ? String(b._getPixelMode()) : 'UV Resolution');
      var pixelResolutionX = Math.max(1, Math.floor(finite(ps ? ps.pixelResolutionX : (b._getPixelResolutionX ? b._getPixelResolutionX() : 32), 32)));
      var pixelResolutionY = Math.max(1, Math.floor(finite(ps ? ps.pixelResolutionY : (b._getPixelResolutionY ? b._getPixelResolutionY() : 32), 32)));
      var worldTexelDensity = Math.max(0.1, finite(ps ? ps.worldTexelDensity : (b._getWorldTexelDensity ? b._getWorldTexelDensity() : 32), 32));
      var forceNearestFilter = ps ? ps.forceNearestFilter : (b._getForceNearestFilter ? !!b._getForceNearestFilter() : true);
      var enableAffineWarp = ps ? ps.enableAffineWarp : (b._getEnableAffineWarp ? !!b._getEnableAffineWarp() : true);
      var affineIntensity = clamp(finite(ps ? ps.affineIntensity : (b._getAffineIntensity ? b._getAffineIntensity() : 1), 1), 0, 1);
      var enableVertexSnap = ps ? ps.enableVertexSnap : (b._getEnableVertexSnap ? !!b._getEnableVertexSnap() : true);
      var vertexSnapResolution = Math.max(0, finite(ps ? ps.vertexSnapResolution : (b._getVertexSnapResolution ? b._getVertexSnapResolution() : 240), 240));
      var colorBands = Math.max(0, Math.floor(finite(ps ? ps.colorBands : (b._getColorBands ? b._getColorBands() : 16), 16)));
      var ditherStrength = clamp(finite(ps ? ps.ditherStrength : (b._getDitherStrength ? b._getDitherStrength() : 1.2), 1.2), 0, 5);
      var ditherScale = Math.max(1, finite(ps ? ps.ditherScale : (b._getDitherScale ? b._getDitherScale() : 2), 2));

      return {
        preset: preset,
        enablePixelation: enablePixelation,
        pixelMode: pixelMode,
        pixelResolutionX: pixelResolutionX,
        pixelResolutionY: pixelResolutionY,
        worldTexelDensity: worldTexelDensity,
        forceNearestFilter: forceNearestFilter,
        enableAffineWarp: enableAffineWarp,
        affineIntensity: affineIntensity,
        enableVertexSnap: enableVertexSnap,
        vertexSnapResolution: vertexSnapResolution,
        colorBands: colorBands,
        ditherStrength: ditherStrength,
        ditherScale: ditherScale,
        targetMode: b._getTargetMode ? String(b._getTargetMode()) : 'All materials',
        materialIndex: b._getMaterialIndex ? Number(b._getMaterialIndex()) : 0,
        materialName: b._getMaterialName ? String(b._getMaterialName()) : '',
        meshName: b._getMeshName ? String(b._getMeshName()) : ''
      };
    }

    function useCustom(b) {
      if (!b || !b._getPreset || !b._setPreset || String(b._getPreset()) === 'Custom') return;
      var p = read(b);
      var fields = {
        EnablePixelation: p.enablePixelation, PixelMode: p.pixelMode,
        PixelResolutionX: p.pixelResolutionX, PixelResolutionY: p.pixelResolutionY,
        WorldTexelDensity: p.worldTexelDensity, ForceNearestFilter: p.forceNearestFilter,
        EnableAffineWarp: p.enableAffineWarp, AffineIntensity: p.affineIntensity,
        EnableVertexSnap: p.enableVertexSnap, VertexSnapResolution: p.vertexSnapResolution,
        ColorBands: p.colorBands, DitherStrength: p.ditherStrength, DitherScale: p.ditherScale
      };
      for (var name in fields) {
        var setter = b['_set' + name];
        if (typeof setter === 'function') setter.call(b, fields[name]);
      }
      b._setPreset('Custom');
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

    function stateOf(b) {
      if (!b.__retroPSXState) {
        b.__retroPSXState = {
          root: null,
          params: null,
          contributor: null,
          state: 'Uninitialized',
          error: '',
          appliedGeneration: -1,
          materials: new Set()
        };
      }
      return b.__retroPSXState;
    }

    var GLSL_HELPERS = [
      '',
      '// --- RetroPSXMaterial3D GLSL Helpers ---',
      'varying vec2 vM3DAffineUv;',
      'varying float vM3DAffineW;',
      'varying vec3 vM3DViewPos;',
      'uniform float uM3DEnableAffine;',
      'uniform float uM3DAffineIntensity;',
      'uniform float uM3DEnablePixelate;',
      'uniform vec2 uM3DPixelRes;',
      'uniform float uM3DWorldDensity;',
      'uniform float uM3DPixelMode;',
      'uniform float uM3DColorBands;',
      'uniform float uM3DDitherStrength;',
      'uniform float uM3DDitherScale;',
      '',
      'float m3dBayer4x4(vec2 p) {',
      '  vec2 b = mod(p, 4.0);',
      '  int idx = int(b.y) * 4 + int(b.x);',
      '  if (idx == 0) return 0.0 / 16.0;',
      '  if (idx == 1) return 8.0 / 16.0;',
      '  if (idx == 2) return 2.0 / 16.0;',
      '  if (idx == 3) return 10.0 / 16.0;',
      '  if (idx == 4) return 12.0 / 16.0;',
      '  if (idx == 5) return 4.0 / 16.0;',
      '  if (idx == 6) return 14.0 / 16.0;',
      '  if (idx == 7) return 6.0 / 16.0;',
      '  if (idx == 8) return 3.0 / 16.0;',
      '  if (idx == 9) return 11.0 / 16.0;',
      '  if (idx == 10) return 1.0 / 16.0;',
      '  if (idx == 11) return 9.0 / 16.0;',
      '  if (idx == 12) return 15.0 / 16.0;',
      '  if (idx == 13) return 7.0 / 16.0;',
      '  if (idx == 14) return 13.0 / 16.0;',
      '  return 5.0 / 16.0;',
      '}',
      '',
      'vec2 m3dGetRetroUv(vec2 baseUv) {',
      '  vec2 uvCoord = baseUv;',
      '  if (uM3DEnableAffine > 0.5 && abs(vM3DAffineW) > 1e-4) {',
      '    vec2 affine = vM3DAffineUv / vM3DAffineW;',
      '    uvCoord = mix(baseUv, affine, uM3DAffineIntensity);',
      '  }',
      '  if (uM3DEnablePixelate > 0.5) {',
      '    vec2 res = uM3DPixelRes;',
      '    if (uM3DPixelMode > 0.5) {',
      '      vec2 dxUv = dFdx(baseUv);',
      '      vec2 dyUv = dFdy(baseUv);',
      '      vec3 dxPos = dFdx(vM3DViewPos);',
      '      vec3 dyPos = dFdy(vM3DViewPos);',
      '      float det = dxUv.x * dyUv.y - dyUv.x * dxUv.y;',
      '      if (abs(det) > 1e-8) {',
      '        vec3 metersPerU = (dyUv.y * dxPos - dxUv.y * dyPos) / det;',
      '        vec3 metersPerV = (dxUv.x * dyPos - dyUv.x * dxPos) / det;',
      '        res = max(vec2(1.0), vec2(length(metersPerU), length(metersPerV)) * uM3DWorldDensity);',
      '      }',
      '    }',
      '    if (res.x > 0.0 && res.y > 0.0) {',
      '      uvCoord = floor(uvCoord * res) / res;',
      '    }',
      '  }',
      '  return uvCoord;',
      '}',
      ''
    ].join('\n');

    function makeUniforms(p) {
      return {
        uM3DVertexSnap: { value: new THREE.Vector2(p.enableVertexSnap ? p.vertexSnapResolution * 4 / 3 : 0,
                                                   p.enableVertexSnap ? p.vertexSnapResolution : 0) },
        uM3DEnableAffine: { value: p.enableAffineWarp ? 1.0 : 0.0 },
        uM3DAffineIntensity: { value: p.affineIntensity },
        uM3DEnablePixelate: { value: p.enablePixelation ? 1.0 : 0.0 },
        uM3DPixelRes: { value: new THREE.Vector2(p.pixelResolutionX, p.pixelResolutionY) },
        uM3DPixelMode: { value: p.pixelMode === 'World Space Density' ? 1.0 : 0.0 },
        uM3DWorldDensity: { value: p.worldTexelDensity },
        uM3DColorBands: { value: p.colorBands },
        uM3DDitherStrength: { value: p.ditherStrength },
        uM3DDitherScale: { value: p.ditherScale || 2.0 }
      };
    }

    function syncUniforms(u, p) {
      u.uM3DVertexSnap.value.set(p.enableVertexSnap ? p.vertexSnapResolution * 4 / 3 : 0,
                                 p.enableVertexSnap ? p.vertexSnapResolution : 0);
      u.uM3DEnableAffine.value = p.enableAffineWarp ? 1.0 : 0.0;
      u.uM3DAffineIntensity.value = p.affineIntensity;
      u.uM3DEnablePixelate.value = p.enablePixelation ? 1.0 : 0.0;
      u.uM3DPixelRes.value.set(p.pixelResolutionX, p.pixelResolutionY);
      u.uM3DPixelMode.value = p.pixelMode === 'World Space Density' ? 1.0 : 0.0;
      u.uM3DWorldDensity.value = p.worldTexelDensity;
      u.uM3DColorBands.value = p.colorBands;
      u.uM3DDitherStrength.value = p.ditherStrength;
      if (u.uM3DDitherScale) u.uM3DDitherScale.value = p.ditherScale || 2.0;
    }

    var TEXTURE_MAPS = [
      'map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap',
      'bumpMap', 'displacementMap', 'alphaMap', 'clearcoatMap', 'clearcoatRoughnessMap',
      'clearcoatNormalMap', 'sheenColorMap', 'sheenRoughnessMap', 'iridescenceMap',
      'iridescenceThicknessMap', 'transmissionMap', 'thicknessMap', 'anisotropyMap',
      'specularMap', 'specularColorMap', 'specularIntensityMap', 'lightMap'
    ];

    function restoreNearestFiltering(mat) {
      if (!mat || !mat.__m3dRetroFilters) return false;
      var records = mat.__m3dRetroFilters, changed = false;
      for (var key in records) {
        var record = records[key];
        if (record.owned && mat[key] === record.clone) {
          mat[key] = record.source;
          changed = true;
        }
        if (!record.owned) {
          if (record.clone.magFilter !== record.magFilter || record.clone.minFilter !== record.minFilter) {
            record.clone.magFilter = record.magFilter;
            record.clone.minFilter = record.minFilter;
            record.clone.needsUpdate = true;
          }
        } else if (record.clone && typeof record.clone.dispose === 'function') record.clone.dispose();
      }
      delete mat.__m3dRetroFilters;
      if (changed) mat.needsUpdate = true;
      return changed;
    }

    function applyNearestFiltering(mat, forceNearest) {
      if (!mat) return false;
      if (!forceNearest) return restoreNearestFiltering(mat);
      var records = mat.__m3dRetroFilters || (mat.__m3dRetroFilters = {});
      var changed = false;
      for (var i = 0; i < TEXTURE_MAPS.length; i++) {
        var key = TEXTURE_MAPS[i], tex = mat[key], old = records[key];
        if (old && tex === old.clone) continue;
        if (old) {
          // Another behavior may have replaced this map. Never restore over its new value.
          if (old.owned && mat.__m3dAnimatedOriginalMaps && mat.__m3dAnimatedOriginalMaps[key] === old.clone) {
            // AnimatedMaterial can have cloned our filtered map. Its restore pointer
            // must refer to the pristine source before we release the PSX clone.
            mat.__m3dAnimatedOriginalMaps[key] = old.source;
            if (tex) {
              tex.magFilter = old.source.magFilter;
              tex.minFilter = old.source.minFilter;
              tex.needsUpdate = true;
            }
          }
          if (!old.owned) {
            old.clone.magFilter = old.magFilter;
            old.clone.minFilter = old.minFilter;
            old.clone.needsUpdate = true;
          } else if (old.clone && typeof old.clone.dispose === 'function') old.clone.dispose();
          delete records[key];
        }
        if (!tex) continue;
        var animatedOwned = mat.__m3dAnimatedOriginalMaps &&
          mat.__m3dAnimatedOriginalMaps[key] && mat.__m3dAnimatedOriginalMaps[key] !== tex;
        if (animatedOwned) {
          records[key] = { source: tex, clone: tex, owned: false,
                           magFilter: tex.magFilter, minFilter: tex.minFilter };
          tex.magFilter = THREE.NearestFilter;
          tex.minFilter = THREE.NearestFilter;
          tex.needsUpdate = true;
          changed = true;
          continue;
        }
        if (typeof tex.clone !== 'function') continue;
        var clone = tex.clone();
        clone.magFilter = THREE.NearestFilter;
        clone.minFilter = THREE.NearestFilter;
        clone.needsUpdate = true;
        mat[key] = clone;
        records[key] = { source: tex, clone: clone, owned: true };
        changed = true;
      }
      if (changed) mat.needsUpdate = true;
      return changed;
    }

    function injectShader(shader, mat) {
      var s = mat.__m3dRetroPSX;
      if (!s || !s.uniforms) throw new Error('RetroPSX state missing on material');
      Object.assign(shader.uniforms, s.uniforms);

      // Vertex shader injection
      if (shader.vertexShader.indexOf('#include <common>') >= 0 && shader.vertexShader.indexOf('#include <project_vertex>') >= 0) {
        shader.vertexShader = shader.vertexShader.replace(
          '#include <common>',
          '#include <common>\nvarying vec2 vM3DAffineUv;\nvarying float vM3DAffineW;\nvarying vec3 vM3DViewPos;\nuniform vec2 uM3DVertexSnap;\n'
        );
        shader.vertexShader = shader.vertexShader.replace(
          '#include <project_vertex>',
          [
            '#include <project_vertex>',
            'vM3DViewPos = mvPosition.xyz;',
            'if (uM3DVertexSnap.y > 0.0) {',
            '  vec4 m3dSnapped = gl_Position;',
            '  vec2 ndc = m3dSnapped.xy / m3dSnapped.w;',
            '  ndc = floor((ndc * 0.5 + 0.5) * uM3DVertexSnap + 0.5) / uM3DVertexSnap * 2.0 - 1.0;',
            '  m3dSnapped.xy = ndc * m3dSnapped.w;',
            '  gl_Position = m3dSnapped;',
            '}',
            '#ifdef USE_MAP',
            '  vM3DAffineUv = vMapUv * gl_Position.w;',
            '#else',
            '  vM3DAffineUv = vec2(0.0);',
            '#endif',
            'vM3DAffineW = gl_Position.w;'
          ].join('\n')
        );
      }

      // Fragment shader injection
      if (shader.fragmentShader.indexOf('#include <common>') >= 0) {
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <common>',
          '#include <common>\n' + GLSL_HELPERS
        );

        if (shader.fragmentShader.indexOf('#include <map_fragment>') >= 0) {
          shader.fragmentShader = shader.fragmentShader.replace(
            '#include <map_fragment>',
            [
              '#ifdef USE_MAP',
              '  vec2 m3dRetroMapUv = m3dGetRetroUv( vMapUv );',
              '  vec4 sampledDiffuseColor = texture2D( map, m3dRetroMapUv );',
              '  #ifdef DECODE_VIDEO_TEXTURE',
              '    sampledDiffuseColor = vec4( mix( pow( sampledDiffuseColor.rgb * 0.9478672986 + vec3( 0.0521327014 ), vec3( 2.4 ) ), sampledDiffuseColor.rgb * 0.0773993808, vec3( lessThanEqual( sampledDiffuseColor.rgb, vec3( 0.04045 ) ) ) ), sampledDiffuseColor.w );',
              '  #endif',
              '  diffuseColor *= sampledDiffuseColor;',
              '#endif'
            ].join('\n')
          );
        }

        if (shader.fragmentShader.indexOf('#include <dithering_fragment>') >= 0) {
          shader.fragmentShader = shader.fragmentShader.replace(
            '#include <dithering_fragment>',
            [
              '#include <dithering_fragment>',
              'if (uM3DColorBands > 1.0) {',
              '  vec2 m3dDitherCoord = floor(gl_FragCoord.xy / max(1.0, uM3DDitherScale));',
              '  float m3dLevels = uM3DColorBands - 1.0;',
              '  float m3dDither = (m3dBayer4x4(m3dDitherCoord) - 0.5) * (uM3DDitherStrength / m3dLevels);',
              '  gl_FragColor.rgb = clamp(floor((gl_FragColor.rgb + m3dDither) * m3dLevels + 0.5) / m3dLevels, 0.0, 1.0);',
              '}'
            ].join('\n')
          );
        }
      }
    }

    if (gdjs.__m3dShaderChain) {
      gdjs.__m3dShaderChain.register({
        id: 'retro-psx',
        chunk: 'map_fragment',
        order: 250,
        isActive: function (m) {
          return !!(m && m.__m3dRetroPSX && m.__m3dRetroPSX.enabled);
        },
        key: function (m) {
          // All effect settings are uniforms; changing them does not change GLSL source.
          return m.__m3dRetroPSX ? 'retro-psx-v2' : 'off';
        },
        inject: injectShader
      });
    }

    function attach(s, mat, ctx) {
      if (!mat) return null;
      if (!matchesTarget(s.params, mat, ctx)) return null;
      if (ctx && ctx.mesh && gdjs.__materialController3D && gdjs.__materialController3D.ensureIsolatedMaterial) {
        mat = gdjs.__materialController3D.ensureIsolatedMaterial({ mesh: ctx.mesh, slot: ctx.slot, material: mat }, ctx.root);
      }
      if (!mat) return null;
      var firstAttach = !mat.__m3dRetroPSX;
      if (!mat.__m3dRetroPSX) {
        mat.__m3dRetroPSX = {
          enabled: true,
          params: s.params,
          uniforms: makeUniforms(s.params)
        };
      } else {
        mat.__m3dRetroPSX.enabled = true;
        mat.__m3dRetroPSX.params = s.params;
        syncUniforms(mat.__m3dRetroPSX.uniforms, s.params);
      }

      var filtersChanged = applyNearestFiltering(mat, s.params.forceNearestFilter);

      if (gdjs.__m3dShaderChain && !gdjs.__m3dShaderChain.isInstalled(mat)) {
        gdjs.__m3dShaderChain.install(mat);
      }
      if (firstAttach || filtersChanged) mat.needsUpdate = true;
      s.materials.add(mat);
      return mat;
    }

    function detach(s, mat, ctx) {
      if (!mat || !s.materials.has(mat)) return;
      restoreNearestFiltering(mat);
      if (mat.__m3dRetroPSX) {
        mat.__m3dRetroPSX.enabled = false;
        delete mat.__m3dRetroPSX;
      }
      mat.needsUpdate = true;
      s.materials.delete(mat);
    }

    function detachAll(s) {
      Array.from(s.materials).forEach(function (mat) { detach(s, mat); });
    }

    function sync(b, o) {
      var s = stateOf(b), root = rootOf(o);
      if (!root || !gdjs.__materialController3D) {
        if (s.root && gdjs.__materialController3D) gdjs.__materialController3D.unregisterContributor(s.root, b);
        detachAll(s);
        s.root = null;
        s.state = 'WaitingForCore';
        s.error = root ? 'Material 3D controller is not loaded.' : 'No 3D renderer is available.';
        return false;
      }
      if (s.root && s.root !== root) {
        gdjs.__materialController3D.unregisterContributor(s.root, b);
        detachAll(s);
      }
      s.root = root;
      s.params = read(b);

      if (!s.contributor) {
        s.contributor = {
          id: 'retro-psx',
          order: 390,
          requiresPhysical: function () { return false; },
          attach: function (m, c) { attach(s, m, c); },
          detach: function (m, c) { detach(s, m, c); }
        };
      }
      gdjs.__materialController3D.registerContributor(root, b, s.contributor);

      var isCorePresent = hasCore(o, root);
      var coreTargets = gdjs.__materialController3D.getTargets(root);
      var cs = gdjs.__materialController3D.getState(root, false);
      if (isCorePresent && !coreTargets.length) {
        detachAll(s);
        s.appliedGeneration = cs ? cs.generation : 0;
        s.state = 'WaitingForCore';
        s.error = '';
        return true;
      }

      var ts = gdjs.__materialController3D.resolveBehaviorTargets
        ? gdjs.__materialController3D.resolveBehaviorTargets(root, b)
        : coreTargets;

      var kept = new Set();
      for (var i = 0; i < ts.length; i++) {
        var mat = attach(s, ts[i].material, { root: root, mesh: ts[i].mesh, slot: ts[i].slot, generation: cs ? cs.generation : 0 });
        if (mat) kept.add(mat);
      }
      Array.from(s.materials).forEach(function (mat) { if (!kept.has(mat)) detach(s, mat); });

      s.appliedGeneration = cs ? cs.generation : 0;
      s.state = kept.size ? 'Ready' : (isCorePresent ? 'WaitingForTarget' : 'WaitingForMesh');
      s.error = kept.size ? '' : (isCorePresent ? 'No material matches the PSX target.' : 'No 3D meshes found on object.');
      return kept.size > 0 || isCorePresent;
    }

    function tick(b, o, dt) {
      var s = stateOf(b), root = rootOf(o);
      var cs = root && gdjs.__materialController3D ? gdjs.__materialController3D.getState(root, false) : null;
      var g = cs ? cs.generation : 0;
      if (!root || s.state === 'Uninitialized' || s.state === 'WaitingForMesh' ||
          s.root !== root || g !== s.appliedGeneration) {
        sync(b, o);
      } else if (s.params.forceNearestFilter) {
        s.materials.forEach(function (mat) { applyNearestFiltering(mat, true); });
      }
    }

    function dispose(b) {
      var s = stateOf(b);
      if (s.root && gdjs.__materialController3D) {
        gdjs.__materialController3D.unregisterContributor(s.root, b);
      }
      detachAll(s);
      s.root = null;
      s.state = 'Uninitialized';
    }

    return {
      read: read,
      useCustom: useCustom,
      stateOf: stateOf,
      sync: sync,
      tick: tick,
      dispose: dispose,
      applyNearestFiltering: applyNearestFiltering,
      restoreNearestFiltering: restoreNearestFiltering
    };
  })();
}
