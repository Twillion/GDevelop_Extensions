// Outline3D.runtime.js - 3D Outline and Selection Highlight runtime for GDevelop 5.
// Supports 3D Models (Scene3D::Model3DObject, static & skinned) and 3D Cubes (Scene3D::Cube3DObject).
if (typeof gdjs !== 'undefined' && !gdjs.__outline3D) {
  gdjs.__outline3D = (function () {
    'use strict';

    var STYLES = {
      'Hull (Silhouette)': 'Hull',
      'Edge Wireframe': 'Edges',
      'Hull + Edges': 'Both',
      Hull: 'Hull',
      Edges: 'Edges',
      Both: 'Both'
    };

    var activeObjects = [];
    var pendingObjects = [];
    var globalTime = 0;
    var lastTimestamp = 0;
    var smoothNormalSources = new WeakMap();

    // ------------------------------------------------------------- Helpers & Color Parsing
    function clamp(val, min, max) {
      return Math.max(min, Math.min(max, val));
    }

    function finite(val, fallback) {
      var n = Number(val);
      return Number.isFinite(n) ? n : fallback;
    }

    function parseColor(str, outColor) {
      var color = outColor || new THREE.Color();
      if (!str) return color.setRGB(1, 1, 1);
      if (typeof str === 'number') {
        color.setHex(str);
        return color;
      }
      var s = String(str).trim();
      if (s.indexOf(';') !== -1) {
        var parts = s.split(';');
        var r = clamp(parseFloat(parts[0]) || 0, 0, 255) / 255;
        var g = clamp(parseFloat(parts[1]) || 0, 0, 255) / 255;
        var b = clamp(parseFloat(parts[2]) || 0, 0, 255) / 255;
        color.setRGB(r, g, b);
        return color;
      }
      try {
        color.set(s);
      } catch (e) {
        color.setRGB(1, 1, 1);
      }
      return color;
    }

    function rootOf(object) {
      if (!object) return null;
      if (typeof object.get3DRendererObject === 'function') {
        try {
          var root = object.get3DRendererObject();
          if (root) return root;
        } catch (e) {}
      }
      return null;
    }

    function collectMeshes(root) {
      var meshes = [];
      if (!root) return meshes;
      if (root.isMesh && !root.userData.__isOutline3D) {
        meshes.push(root);
      }
      if (typeof root.traverse === 'function') {
        root.traverse(function (child) {
          if (child !== root && child.isMesh && !child.userData.__isOutline3D) {
            meshes.push(child);
          }
        });
      }
      return meshes;
    }

    // ------------------------------------------------------------- Smooth Corner Normals
    function attributeVersion(attribute) {
      return attribute && (attribute.isInterleavedBufferAttribute ? attribute.data.version : attribute.version);
    }

    // Hard-surface geometries (such as BoxGeometry on a Cube3D) have split vertices at corners.
    // Extruding along standard face normals tears the corners apart.
    // By calculating averaged normals across coincident vertices, the inverted hull extrudes
    // smoothly outward with completely sealed corners and edges.
    function ensureSmoothNormals(geometry) {
      if (!geometry || !geometry.attributes || !geometry.attributes.position) return;
      var posAttr = geometry.attributes.position;
      var normAttr = geometry.attributes.normal;
      var previous = smoothNormalSources.get(geometry);
      var posVersion = attributeVersion(posAttr);
      var normalVersion = attributeVersion(normAttr);
      if (previous && previous.position === posAttr && previous.normal === normAttr &&
          previous.posVersion === posVersion && previous.normalVersion === normalVersion) return;
      var count = posAttr.count;
      var map = {};

      for (var i = 0; i < count; i++) {
        var x = posAttr.getX(i);
        var y = posAttr.getY(i);
        var z = posAttr.getZ(i);
        var key = (Math.round(x * 10000) / 10000) + '_' +
                  (Math.round(y * 10000) / 10000) + '_' +
                  (Math.round(z * 10000) / 10000);
        var nx = normAttr ? normAttr.getX(i) : 0;
        var ny = normAttr ? normAttr.getY(i) : 1;
        var nz = normAttr ? normAttr.getZ(i) : 0;

        if (!map[key]) {
          map[key] = [nx, ny, nz];
        } else {
          map[key][0] += nx;
          map[key][1] += ny;
          map[key][2] += nz;
        }
      }

      var smoothAttribute = geometry.attributes.smoothNormal;
      var reuseAttribute = previous && smoothAttribute && smoothAttribute.count === count;
      var smoothNormals = reuseAttribute ? smoothAttribute.array : new Float32Array(count * 3);
      for (var j = 0; j < count; j++) {
        var px = posAttr.getX(j);
        var py = posAttr.getY(j);
        var pz = posAttr.getZ(j);
        var k = (Math.round(px * 10000) / 10000) + '_' +
                (Math.round(py * 10000) / 10000) + '_' +
                (Math.round(pz * 10000) / 10000);
        var acc = map[k] || [0, 1, 0];
        var len = Math.sqrt(acc[0] * acc[0] + acc[1] * acc[1] + acc[2] * acc[2]);
        if (len > 1e-6) {
          smoothNormals[j * 3] = acc[0] / len;
          smoothNormals[j * 3 + 1] = acc[1] / len;
          smoothNormals[j * 3 + 2] = acc[2] / len;
        } else {
          smoothNormals[j * 3] = normAttr ? normAttr.getX(j) : 0;
          smoothNormals[j * 3 + 1] = normAttr ? normAttr.getY(j) : 1;
          smoothNormals[j * 3 + 2] = normAttr ? normAttr.getZ(j) : 0;
        }
      }

      if (reuseAttribute) smoothAttribute.needsUpdate = true;
      else geometry.setAttribute('smoothNormal', new THREE.BufferAttribute(smoothNormals, 3));
      smoothNormalSources.set(geometry, {
        position: posAttr, normal: normAttr, posVersion: posVersion, normalVersion: normalVersion
      });
    }

    // ------------------------------------------------------------- Shaders
    var vertexShaderSource = [
      '#include <common>',
      '#include <uv_pars_vertex>',
      '#include <morphtarget_pars_vertex>',
      '#include <skinning_pars_vertex>',
      '#include <logdepthbuf_pars_vertex>',
      '#include <clipping_planes_pars_vertex>',
      '#ifdef OUTLINE_LIGHT_TAPER',
      '#include <lights_pars_begin>',
      'uniform float lightTaper;',
      'float inkLight(IncidentLight light, vec3 outwardNormal) {',
      '  float brightness = max(light.color.r, max(light.color.g, light.color.b));',
      '  return light.visible ? max(dot(outwardNormal, light.direction), 0.0) * brightness : 0.0;',
      '}',
      '#endif',
      '',
      'attribute vec3 smoothNormal;',
      '',
      'uniform float thickness;',
      'uniform float isScreenSpace;',
      '',
      'void main() {',
      '  #include <uv_vertex>',
      '  #include <skinbase_vertex>',
      '',
      '  vec3 objectNormal = (length(smoothNormal) > 0.1) ? smoothNormal : normal;',
      '',
      '  #include <skinnormal_vertex>',
      '  #include <defaultnormal_vertex>',
      '',
      '  #include <morphinstance_vertex>',
      '  #include <morphcolor_vertex>',
      '  #include <begin_vertex>',
      '  #include <morphtarget_vertex>',
      '  #include <skinning_vertex>',
      '  #include <project_vertex>',
      '  float inkThickness = thickness;',
      '  #ifdef OUTLINE_LIGHT_TAPER',
      '    vec3 outwardNormal = normalize(transformedNormal);',
      '    #ifdef FLIP_SIDED',
      '      outwardNormal = -outwardNormal;',
      '    #endif',
      '    IncidentLight light;',
      '    float illumination = 0.0;',
      '    #if NUM_DIR_LIGHTS > 0',
      '    for (int i = 0; i < NUM_DIR_LIGHTS; i++) {',
      '      getDirectionalLightInfo(directionalLights[i], light);',
      '      illumination += inkLight(light, outwardNormal);',
      '    }',
      '    #endif',
      '    #if NUM_POINT_LIGHTS > 0',
      '    for (int i = 0; i < NUM_POINT_LIGHTS; i++) {',
      '      getPointLightInfo(pointLights[i], mvPosition.xyz, light);',
      '      illumination += inkLight(light, outwardNormal);',
      '    }',
      '    #endif',
      '    #if NUM_SPOT_LIGHTS > 0',
      '    for (int i = 0; i < NUM_SPOT_LIGHTS; i++) {',
      '      getSpotLightInfo(spotLights[i], mvPosition.xyz, light);',
      '      illumination += inkLight(light, outwardNormal);',
      '    }',
      '    #endif',
      '    inkThickness *= 1.0 - lightTaper * saturate(illumination);',
      '  #endif',
      '  #include <logdepthbuf_vertex>',
      '  #include <clipping_planes_vertex>',
      '',
      '  #ifdef USE_SKINNING',
      '  vec3 viewNorm = normalize(transformedNormal);',
      '  #ifdef FLIP_SIDED',
      '  viewNorm = -viewNorm;',
      '  #endif',
      '  #else',
      '  vec3 c0 = modelViewMatrix[0].xyz;',
      '  vec3 c1 = modelViewMatrix[1].xyz;',
      '  vec3 c2 = modelViewMatrix[2].xyz;',
      '  mat3 rotMV = mat3(',
      '    c0 / max(length(c0), 0.000001),',
      '    c1 / max(length(c1), 0.000001),',
      '    c2 / max(length(c2), 0.000001)',
      '  );',
      '  vec3 viewNorm = normalize(rotMV * objectNormal);',
      '  #endif',
      '',
      '  if (isScreenSpace > 0.5) {',
      '    vec4 clipPos = gl_Position;',
      '    vec2 dir = viewNorm.xy;',
      '    float l = length(dir);',
      '    if (l > 0.0001) {',
      '      vec2 aspectScale = vec2(projectionMatrix[0][0] / projectionMatrix[1][1], 1.0);',
      '      #ifdef USE_SKINNING',
      '      float effW = min(clipPos.w * 0.82, 1.35) * smoothstep(0.12, 0.75, clipPos.w);',
      '      #else',
      '      float effW = min(clipPos.w, 3.2);',
      '      #endif',
      '      clipPos.xy += (dir / l) * aspectScale * (inkThickness * 0.0022) * effW;',
      '      #ifdef USE_SKINNING',
      '      clipPos.z += 0.0012 * clipPos.w;',
      '      #endif',
      '    }',
      '    gl_Position = clipPos;',
      '  } else {',
      '    vec4 mvPos = modelViewMatrix * vec4(transformed, 1.0);',
      '    mvPos.xyz += viewNorm * (inkThickness * 0.02);',
      '    gl_Position = projectionMatrix * mvPos;',
      '  }',
      '}'
    ].join('\n');

    var fragmentShaderSource = [
      '#include <common>',
      '#include <logdepthbuf_pars_fragment>',
      '#include <clipping_planes_pars_fragment>',
      '',
      'uniform vec3 outlineColor;',
      'uniform float opacity;',
      'uniform float pulseSpeed;',
      'uniform float time;',
      '',
      'void main() {',
      '  #include <clipping_planes_fragment>',
      '  #include <logdepthbuf_fragment>',
      '',
      '  float a = opacity;',
      '  if (pulseSpeed > 0.001) {',
      '    float p = 0.5 + 0.5 * sin(time * pulseSpeed * 6.2831853);',
      '    a *= (0.35 + 0.65 * p);',
      '  }',
      '  if (a <= 0.001) discard;',
      '  gl_FragColor = vec4(outlineColor, a);',
      '}'
    ].join('\n');

    // ------------------------------------------------------------- Material Construction
    function syncLightTaper(material, percent) {
      var enabled = percent > 0;
      material.uniforms.lightTaper.value = percent / 100;
      if (material.lights === enabled) return;
      material.lights = enabled;
      if (enabled) material.defines.OUTLINE_LIGHT_TAPER = '';
      else delete material.defines.OUTLINE_LIGHT_TAPER;
      material.needsUpdate = true;
    }

    function createHullMaterial(color, thickness, opacity, visibleThroughWalls, pulseSpeed, isSkinned, hasMorphs) {
      var defines = {};
      if (isSkinned) defines.USE_SKINNING = '';
      if (hasMorphs) defines.USE_MORPHTARGETS = '';

      var mat = new THREE.ShaderMaterial({
        defines: defines,
        uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.lights, {
          thickness: { value: finite(thickness, 2.0) },
          lightTaper: { value: 0 },
          isScreenSpace: { value: 1.0 },
          outlineColor: { value: color.clone() },
          opacity: { value: clamp(finite(opacity, 1.0), 0.0, 1.0) },
          pulseSpeed: { value: Math.max(0, finite(pulseSpeed, 0.0)) },
          time: { value: globalTime }
        }]),
        vertexShader: vertexShaderSource,
        fragmentShader: fragmentShaderSource,
        side: THREE.BackSide,
        transparent: opacity < 1.0 || pulseSpeed > 0.001,
        depthTest: !visibleThroughWalls,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: 1.0,
        polygonOffsetUnits: 1.0
      });

      return mat;
    }

    function createEdgeMaterial(color, thickness, opacity, visibleThroughWalls, pulseSpeed) {
      return new THREE.LineBasicMaterial({
        color: color.clone(),
        transparent: opacity < 1.0 || pulseSpeed > 0.001,
        opacity: clamp(finite(opacity, 1.0), 0.0, 1.0),
        depthTest: !visibleThroughWalls,
        depthWrite: false,
        linewidth: Math.max(1, Math.round(finite(thickness, 1.0)))
      });
    }

    // ------------------------------------------------------------- Active Object Tracking
    function registerActiveObject(object) {
      if (activeObjects.indexOf(object) < 0) {
        activeObjects.push(object);
      }
    }

    function unregisterActiveObject(object) {
      var idx = activeObjects.indexOf(object);
      if (idx >= 0) activeObjects.splice(idx, 1);

      var pIdx = pendingObjects.indexOf(object);
      if (pIdx >= 0) pendingObjects.splice(pIdx, 1);
    }

    // ------------------------------------------------------------- Core Pipeline
    function rememberGeometry(item) {
      var geometry = item.parentMesh.geometry;
      item.sourceGeometry = geometry;
      item.position = geometry.attributes.position;
      item.positionVersion = attributeVersion(item.position);
      item.index = geometry.index;
      item.indexVersion = item.index && item.index.version;
    }

    function refreshGeometry(object, state) {
      var root = rootOf(object);
      for (var i = 0; i < state.items.length; i++) {
        var item = state.items[i];
        var mesh = item.parentMesh;
        var ancestor = mesh;
        while (ancestor && ancestor !== root) ancestor = ancestor.parent;
        if (!root || !ancestor || mesh.geometry !== item.sourceGeometry) {
          if (!attachOutlineToMeshes(object, state)) {
            cleanStateItems(state);
            state.retryCount = 0;
            if (pendingObjects.indexOf(object) < 0) pendingObjects.push(object);
          }
          return;
        }

        var geometry = mesh.geometry;
        if (item.hullMesh) ensureSmoothNormals(geometry);
        var index = geometry.index;
        if (item.edgeLines && (item.position !== geometry.attributes.position ||
            item.positionVersion !== attributeVersion(geometry.attributes.position) ||
            item.index !== index || item.indexVersion !== (index && index.version))) {
          var edges = new THREE.EdgesGeometry(geometry, 28);
          item.edgeGeometry.dispose();
          item.edgeGeometry = edges;
          item.edgeLines.geometry = edges;
          rememberGeometry(item);
        }
      }
    }

    function attachOutlineToMeshes(object, state) {
      var root = rootOf(object);
      if (!root) return false;

      var meshes = collectMeshes(root);
      if (meshes.length === 0) return false;

      // Clean existing items if any
      cleanStateItems(state);

      var styleMode = STYLES[state.style] || 'Hull';
      var wantHull = styleMode === 'Hull' || styleMode === 'Both';
      var wantEdges = styleMode === 'Edges' || styleMode === 'Both';

      for (var i = 0; i < meshes.length; i++) {
        var mesh = meshes[i];
        if (!mesh.geometry || !mesh.geometry.attributes.position) continue;

        var item = {
          parentMesh: mesh,
          hullMesh: null,
          hullMaterial: null,
          edgeLines: null,
          edgeGeometry: null,
          edgeMaterial: null
        };
        rememberGeometry(item);

        if (wantHull) {
          ensureSmoothNormals(mesh.geometry);
          var isSkinned = mesh.isSkinnedMesh === true;
          var hasMorphs = !!(mesh.geometry.morphAttributes && mesh.geometry.morphAttributes.position);
          var hMat = createHullMaterial(
            state.color,
            state.thickness,
            state.opacity,
            state.visibleThroughWalls,
            state.pulseSpeed,
            isSkinned,
            hasMorphs
          );
          syncLightTaper(hMat, state.lightTaper);

          var hullMesh;
          if (isSkinned) {
            hullMesh = new THREE.SkinnedMesh(mesh.geometry, hMat);
            hullMesh.bind(mesh.skeleton, mesh.bindMatrix);
          } else {
            hullMesh = new THREE.Mesh(mesh.geometry, hMat);
          }

          hullMesh.userData.__isOutline3D = true;
          hullMesh.renderOrder = state.visibleThroughWalls ? 9999 : (mesh.renderOrder || 0);
          hullMesh.castShadow = false;
          hullMesh.receiveShadow = false;
          hullMesh.visible = state.enabled;

          mesh.add(hullMesh);
          item.hullMesh = hullMesh;
          item.hullMaterial = hMat;
        }

        if (wantEdges) {
          try {
            var edgeGeom = new THREE.EdgesGeometry(mesh.geometry, 28);
            var eMat = createEdgeMaterial(
              state.color,
              state.thickness,
              state.opacity,
              state.visibleThroughWalls,
              state.pulseSpeed
            );
            var edgeLines = new THREE.LineSegments(edgeGeom, eMat);
            edgeLines.userData.__isOutline3D = true;
            edgeLines.renderOrder = state.visibleThroughWalls ? 10000 : ((mesh.renderOrder || 0) + 1);
            edgeLines.visible = state.enabled;

            mesh.add(edgeLines);
            item.edgeLines = edgeLines;
            item.edgeGeometry = edgeGeom;
            item.edgeMaterial = eMat;
          } catch (e) {
            // Non-indexed or non-standard geometry edge extraction fallback
          }
        }

        state.items.push(item);
      }

      return state.items.length > 0;
    }

    function cleanStateItems(state) {
      if (!state || !state.items) return;
      for (var i = 0; i < state.items.length; i++) {
        var it = state.items[i];
        if (it.hullMesh && it.parentMesh) {
          it.parentMesh.remove(it.hullMesh);
          if (it.hullMaterial && typeof it.hullMaterial.dispose === 'function') {
            it.hullMaterial.dispose();
          }
        }
        if (it.edgeLines && it.parentMesh) {
          it.parentMesh.remove(it.edgeLines);
          if (it.edgeGeometry && typeof it.edgeGeometry.dispose === 'function') {
            it.edgeGeometry.dispose();
          }
          if (it.edgeMaterial && typeof it.edgeMaterial.dispose === 'function') {
            it.edgeMaterial.dispose();
          }
        }
      }
      state.items = [];
    }

    function syncPropertiesToMaterials(state) {
      if (!state || !state.items) return;
      var styleMode = STYLES[state.style] || 'Hull';
      var wantHull = styleMode === 'Hull' || styleMode === 'Both';
      var wantEdges = styleMode === 'Edges' || styleMode === 'Both';

      // If style mode or structure changed, re-run full attachment
      var hasHull = state.items.some(function (it) { return !!it.hullMesh; });
      var hasEdges = state.items.some(function (it) { return !!it.edgeLines; });
      if ((wantHull !== hasHull) || (wantEdges !== hasEdges)) {
        attachOutlineToMeshes(state.object, state);
        return;
      }

      for (var i = 0; i < state.items.length; i++) {
        var it = state.items[i];
        if (it.hullMesh && it.hullMaterial) {
          it.hullMesh.visible = state.enabled;
          it.hullMesh.renderOrder = state.visibleThroughWalls ? 9999 : (it.parentMesh.renderOrder || 0);

          var u = it.hullMaterial.uniforms;
          u.outlineColor.value.copy(state.color);
          u.thickness.value = state.thickness;
          u.opacity.value = state.opacity;
          u.pulseSpeed.value = state.pulseSpeed;
          syncLightTaper(it.hullMaterial, state.lightTaper);

          it.hullMaterial.depthTest = !state.visibleThroughWalls;
          it.hullMaterial.transparent = state.opacity < 1.0 || state.pulseSpeed > 0.001;
        }

        if (it.edgeLines && it.edgeMaterial) {
          it.edgeLines.visible = state.enabled;
          it.edgeLines.renderOrder = state.visibleThroughWalls ? 10000 : ((it.parentMesh.renderOrder || 0) + 1);

          it.edgeMaterial.color.copy(state.color);
          it.edgeMaterial.opacity = state.opacity;
          it.edgeMaterial.depthTest = !state.visibleThroughWalls;
          it.edgeMaterial.transparent = state.opacity < 1.0 || state.pulseSpeed > 0.001;
          it.edgeMaterial.linewidth = Math.max(1, Math.round(state.thickness));
        }
      }
    }

    // ------------------------------------------------------------- Public API
    function addOutline(runtimeScene, object, options) {
      if (!object) return;
      options = options || {};

      var state = object.__outline3DState;
      if (!state) {
        state = {
          object: object,
          enabled: true,
          colorStr: '255;215;0',
          color: new THREE.Color(1, 0.84, 0),
          thickness: 2.0,
          lightTaper: 0,
          opacity: 1.0,
          style: 'Hull (Silhouette)',
          visibleThroughWalls: false,
          pulseSpeed: 0.0,
          items: [],
          retryCount: 0
        };
        object.__outline3DState = state;
      }

      if (options.enabled !== undefined) state.enabled = !!options.enabled;
      if (options.color !== undefined) {
        state.colorStr = String(options.color);
        parseColor(state.colorStr, state.color);
      }
      if (options.thickness !== undefined) state.thickness = finite(options.thickness, 2.0);
      if (options.lightTaper !== undefined) state.lightTaper = clamp(finite(options.lightTaper, 0), 0, 100);
      if (options.opacity !== undefined) state.opacity = clamp(finite(options.opacity, 1.0), 0.0, 1.0);
      if (options.style !== undefined) state.style = String(options.style);
      if (options.visibleThroughWalls !== undefined) state.visibleThroughWalls = !!options.visibleThroughWalls;
      if (options.pulseSpeed !== undefined) state.pulseSpeed = Math.max(0, finite(options.pulseSpeed, 0.0));

      registerActiveObject(object);

      var attached = attachOutlineToMeshes(object, state);
      if (!attached) {
        // Model may still be loading asynchronously: queue for retries
        if (pendingObjects.indexOf(object) < 0) {
          pendingObjects.push(object);
        }
      } else {
        syncPropertiesToMaterials(state);
      }
    }

    function removeOutline(object) {
      if (!object || !object.__outline3DState) return;
      var state = object.__outline3DState;
      cleanStateItems(state);
      state.enabled = false;
      unregisterActiveObject(object);
    }

    function setOutlineColor(object, colorStr) {
      if (!object) return;
      var state = object.__outline3DState;
      if (!state) {
        addOutline(null, object, { color: colorStr });
        return;
      }
      state.colorStr = String(colorStr);
      parseColor(state.colorStr, state.color);
      syncPropertiesToMaterials(state);
    }

    function setOutlineThickness(object, thickness) {
      if (!object) return;
      var state = object.__outline3DState;
      if (!state) {
        addOutline(null, object, { thickness: thickness });
        return;
      }
      state.thickness = finite(thickness, 2.0);
      syncPropertiesToMaterials(state);
    }

    function setOutlineLightTaper(object, percent) {
      if (!object) return;
      var state = object.__outline3DState;
      if (!state) {
        addOutline(null, object, { lightTaper: percent });
        return;
      }
      state.lightTaper = clamp(finite(percent, 0), 0, 100);
      syncPropertiesToMaterials(state);
    }

    function setOutlineOpacity(object, opacity) {
      if (!object) return;
      var state = object.__outline3DState;
      if (!state) {
        addOutline(null, object, { opacity: opacity });
        return;
      }
      state.opacity = clamp(finite(opacity, 1.0), 0.0, 1.0);
      syncPropertiesToMaterials(state);
    }

    function setOutlineVisible(object, visible) {
      if (!object) return;
      var state = object.__outline3DState;
      if (!state) {
        addOutline(null, object, { enabled: visible });
        return;
      }
      state.enabled = !!visible;
      syncPropertiesToMaterials(state);
    }

    function setOutlinePulseSpeed(object, pulseSpeed) {
      if (!object) return;
      var state = object.__outline3DState;
      if (!state) {
        addOutline(null, object, { pulseSpeed: pulseSpeed });
        return;
      }
      state.pulseSpeed = Math.max(0, finite(pulseSpeed, 0.0));
      syncPropertiesToMaterials(state);
    }

    function setOutlineStyle(object, style) {
      if (!object) return;
      var state = object.__outline3DState;
      if (!state) {
        addOutline(null, object, { style: style });
        return;
      }
      state.style = String(style);
      attachOutlineToMeshes(object, state);
      syncPropertiesToMaterials(state);
    }

    function setOutlineVisibleThroughWalls(object, visibleThroughWalls) {
      if (!object) return;
      var state = object.__outline3DState;
      if (!state) {
        addOutline(null, object, { visibleThroughWalls: visibleThroughWalls });
        return;
      }
      state.visibleThroughWalls = !!visibleThroughWalls;
      syncPropertiesToMaterials(state);
    }

    function hasOutline(object) {
      return !!(object && object.__outline3DState && object.__outline3DState.items && object.__outline3DState.items.length > 0);
    }

    function isOutlineVisible(object) {
      return !!(object && object.__outline3DState && object.__outline3DState.enabled);
    }

    function getOutlineThickness(object) {
      return (object && object.__outline3DState) ? object.__outline3DState.thickness : 0;
    }

    function getOutlineOpacity(object) {
      return (object && object.__outline3DState) ? object.__outline3DState.opacity : 0;
    }

    function getOutlinePulseSpeed(object) {
      return (object && object.__outline3DState) ? object.__outline3DState.pulseSpeed : 0;
    }

    function getOutlineColor(object) {
      return (object && object.__outline3DState) ? object.__outline3DState.colorStr : '';
    }

    // ------------------------------------------------------------- Frame Tick
    function tick(runtimeScene) {
      var now = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
      if (lastTimestamp === 0) lastTimestamp = now;
      var dt = (now - lastTimestamp) / 1000;
      lastTimestamp = now;
      if (dt > 0.2) dt = 0.016; // Prevent animation jumps after long stalls
      globalTime += dt;

      // 1. Process pending late-loading 3D models
      for (var p = pendingObjects.length - 1; p >= 0; p--) {
        var pendingObj = pendingObjects[p];
        if (!pendingObj || (pendingObj.isMarkedForDestruction && pendingObj.isMarkedForDestruction())) {
          pendingObjects.splice(p, 1);
          continue;
        }
        var pState = pendingObj.__outline3DState;
        if (!pState) {
          pendingObjects.splice(p, 1);
          continue;
        }
        pState.retryCount = (pState.retryCount || 0) + 1;
        if (attachOutlineToMeshes(pendingObj, pState)) {
          syncPropertiesToMaterials(pState);
          pendingObjects.splice(p, 1);
        } else if (pState.retryCount > 300) {
          // Timeout after ~5 seconds if no meshes ever appear
          pendingObjects.splice(p, 1);
        }
      }

      // 2. Animate pulsing for active objects & purge destroyed objects
      for (var i = activeObjects.length - 1; i >= 0; i--) {
        var obj = activeObjects[i];
        if (!obj || (obj.isMarkedForDestruction && obj.isMarkedForDestruction())) {
          removeOutline(obj);
          continue;
        }

        var st = obj.__outline3DState;
        if (!st || !st.enabled || st.items.length === 0) continue;
        refreshGeometry(obj, st);

        if (st.pulseSpeed > 0.001) {
          for (var j = 0; j < st.items.length; j++) {
            var itm = st.items[j];
            if (itm.hullMaterial && itm.hullMaterial.uniforms && itm.hullMaterial.uniforms.time) {
              itm.hullMaterial.uniforms.time.value = globalTime;
            }
            if (itm.edgeMaterial) {
              var pulse = 0.5 + 0.5 * Math.sin(globalTime * st.pulseSpeed * 6.2831853);
              itm.edgeMaterial.opacity = st.opacity * (0.35 + 0.65 * pulse);
            }
          }
        }
      }
    }

    // Register GDevelop Scene PostEvents callback if supported
    if (typeof gdjs.registerRuntimeScenePostEventsCallback === 'function') {
      gdjs.registerRuntimeScenePostEventsCallback(tick);
    }

    return {
      addOutline: addOutline,
      removeOutline: removeOutline,
      setOutlineColor: setOutlineColor,
      setOutlineThickness: setOutlineThickness,
      setOutlineLightTaper: setOutlineLightTaper,
      setOutlineOpacity: setOutlineOpacity,
      setOutlineVisible: setOutlineVisible,
      setOutlinePulseSpeed: setOutlinePulseSpeed,
      setOutlineStyle: setOutlineStyle,
      setOutlineVisibleThroughWalls: setOutlineVisibleThroughWalls,
      hasOutline: hasOutline,
      isOutlineVisible: isOutlineVisible,
      getOutlineThickness: getOutlineThickness,
      getOutlineOpacity: getOutlineOpacity,
      getOutlinePulseSpeed: getOutlinePulseSpeed,
      getOutlineColor: getOutlineColor,
      ensureSmoothNormals: ensureSmoothNormals,
      rootOf: rootOf,
      collectMeshes: collectMeshes,
      tick: tick
    };
  })();
}
