// GeometryDamageController3D.runtime.js — Physical 3D geometry deformation, procedural remeshing,
// pillow puffing dynamics, softbody spring-damper simulation, and Jolt physics collider integration.
// Adheres strictly to single-ownership: mutates mesh.geometry attributes, never alters mesh.material.

if (typeof gdjs !== 'undefined' && !gdjs.__geometryDamageController3D) {
  gdjs.__geometryDamageController3D = (function () {
    'use strict';

    // Registries keyed by root THREE.Object3D -> Map(mesh -> GeometryDamageRecord)
    var rootRegistries = new WeakMap();
    var meshOwners = new WeakMap();

    // ------------------------------------------------------------- 3D Gradient / Simplex Noise
    var PERM = new Uint8Array([
      151,160,137,91,90,15,131,13,201,95,96,53,194,233,7,225,140,36,103,30,69,142,
      8,99,37,240,21,10,23,190,6,148,247,120,234,75,0,26,197,62,94,252,219,203,117,
      35,11,32,57,177,33,88,237,149,56,87,174,20,125,136,171,168,68,175,74,165,71,
      134,139,48,27,166,77,146,158,231,83,111,229,122,60,211,133,230,220,105,92,41,
      55,46,245,40,244,102,143,54,65,25,63,161,1,216,80,73,209,76,132,187,208,89,
      18,169,200,196,135,130,116,188,159,86,164,100,109,198,173,186,3,64,52,217,226,
      250,124,123,5,202,38,147,118,126,255,82,85,212,207,206,59,227,47,16,58,17,182,
      189,28,42,223,183,170,213,119,248,152,2,44,154,163,70,221,153,101,155,167,43,
      172,9,129,22,39,253,19,98,108,110,79,113,224,232,178,185,112,104,218,246,97,
      228,251,34,242,193,238,210,144,12,191,179,162,241,81,51,145,235,249,14,239,
      107,49,192,214,31,181,199,106,157,184,84,204,176,115,121,50,45,127,4,150,254,
      138,236,205,93,222,114,67,29,24,72,243,141,128,195,78,66,215,61,156,180
    ]);

    var GRAD3 = [
      [1,1,0],[-1,1,0],[1,-1,0],[-1,-1,0],
      [1,0,1],[-1,0,1],[1,0,-1],[-1,0,-1],
      [0,1,1],[0,-1,1],[0,1,-1],[0,-1,-1]
    ];

    function perm(i, seed) {
      var s = Math.floor(Math.abs(seed || 0)) % 256;
      return PERM[(i + s) & 255];
    }

    function dot3(g, x, y, z) {
      return g[0] * x + g[1] * y + g[2] * z;
    }

    function noise3D(x, y, z, seed) {
      var X = Math.floor(x) & 255;
      var Y = Math.floor(y) & 255;
      var Z = Math.floor(z) & 255;

      var fx = x - Math.floor(x);
      var fy = y - Math.floor(y);
      var fz = z - Math.floor(z);

      var u = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
      var v = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
      var w = fz * fz * fz * (fz * (fz * 6 - 15) + 10);

      var A  = perm(X, seed) + Y;
      var AA = perm(A, seed) + Z;
      var AB = perm(A + 1, seed) + Z;
      var B  = perm(X + 1, seed) + Y;
      var BA = perm(B, seed) + Z;
      var BB = perm(B + 1, seed) + Z;

      var g000 = GRAD3[perm(AA, seed) % 12];
      var g100 = GRAD3[perm(BA, seed) % 12];
      var g010 = GRAD3[perm(AB, seed) % 12];
      var g110 = GRAD3[perm(BB, seed) % 12];
      var g001 = GRAD3[perm(AA + 1, seed) % 12];
      var g101 = GRAD3[perm(BA + 1, seed) % 12];
      var g011 = GRAD3[perm(AB + 1, seed) % 12];
      var g111 = GRAD3[perm(BB + 1, seed) % 12];

      var d000 = dot3(g000, fx, fy, fz);
      var d100 = dot3(g100, fx - 1, fy, fz);
      var d010 = dot3(g010, fx, fy - 1, fz);
      var d110 = dot3(g110, fx - 1, fy - 1, fz);
      var d001 = dot3(g001, fx, fy, fz - 1);
      var d101 = dot3(g101, fx - 1, fy, fz - 1);
      var d011 = dot3(g011, fx, fy - 1, fz - 1);
      var d111 = dot3(g111, fx - 1, fy - 1, fz - 1);

      var nx00 = d000 + u * (d100 - d000);
      var nx01 = d001 + u * (d101 - d001);
      var nx10 = d010 + u * (d110 - d010);
      var nx11 = d011 + u * (d111 - d011);

      var nxy0 = nx00 + v * (nx10 - nx00);
      var nxy1 = nx01 + v * (nx11 - nx01);

      return nxy0 + w * (nxy1 - nxy0);
    }

    function fbm3D(x, y, z, octaves, lacunarity, gain, seed) {
      var sum = 0.0;
      var amp = 1.0;
      var freq = 1.0;
      var totalAmp = 0.0;
      var oct = Math.max(1, Math.min(6, Math.floor(octaves || 3)));
      var lac = lacunarity || 2.0;
      var gn = gain || 0.5;

      for (var i = 0; i < oct; i++) {
        sum += noise3D(x * freq, y * freq, z * freq, (seed || 0) + i * 31) * amp;
        totalAmp += amp;
        amp *= gn;
        freq *= lac;
      }
      return totalAmp > 0 ? sum / totalAmp : 0;
    }

    // ------------------------------------------------------------- Registry & Ownership
    function getRegistry(root, create) {
      if (!root || (typeof root !== 'object' && typeof root !== 'function')) return null;
      var reg = rootRegistries.get(root);
      if (!reg && create !== false) {
        reg = new Map();
        rootRegistries.set(root, reg);
      }
      return reg || null;
    }

    /**
     * Clones pristine geometry to an isolated working geometry with its own position & normal arrays.
     */
    function cloneGeometry(srcGeo) {
      if (!srcGeo || !srcGeo.clone) return null;
      var clone = srcGeo.clone();
      if (clone.attributes.position) {
        var pos = clone.attributes.position;
        clone.attributes.position = new THREE.BufferAttribute(new Float32Array(pos.array), pos.itemSize);
      }
      if (clone.attributes.normal) {
        var norm = clone.attributes.normal;
        clone.attributes.normal = new THREE.BufferAttribute(new Float32Array(norm.array), norm.itemSize);
      }
      return clone;
    }

    /**
     * Subdivides triangular geometry to increase vertex density for smooth deformations.
     */
    function subdivideGeometry(geometry, levels) {
      if (!geometry || levels <= 0) return geometry;
      var posAttr = geometry.attributes.position;
      if (!posAttr || !posAttr.count) return geometry;

      var currentGeo = geometry;
      var maxVertices = 65534; // keep within Uint16 limit for standard buffers

      for (var lvl = 0; lvl < levels; lvl++) {
        var pos = currentGeo.attributes.position;
        var norm = currentGeo.attributes.normal;
        var uv = currentGeo.attributes.uv;
        var index = currentGeo.index;

        var numIndices = index ? index.count : pos.count;
        var numTris = Math.floor(numIndices / 3);

        // Projected vertices: 4x triangles
        if (numTris * 3 * 4 > maxVertices) break;

        var newPositions = [];
        var newNormals = norm ? [] : null;
        var newUVs = uv ? [] : null;
        var newIndices = [];

        var edgeMap = new Map();
        var nextVertexIdx = 0;

        function addVertex(x, y, z, nx, ny, nz, u, v) {
          newPositions.push(x, y, z);
          if (newNormals) newNormals.push(nx, ny, nz);
          if (newUVs) newUVs.push(u, v);
          return nextVertexIdx++;
        }

        // Add all existing vertices
        for (var i = 0; i < pos.count; i++) {
          addVertex(
            pos.getX(i), pos.getY(i), pos.getZ(i),
            norm ? norm.getX(i) : 0, norm ? norm.getY(i) : 1, norm ? norm.getZ(i) : 0,
            uv ? uv.getX(i) : 0, uv ? uv.getY(i) : 0
          );
        }

        function getMidpointIndex(iA, iB) {
          var k = iA < iB ? iA + '_' + iB : iB + '_' + iA;
          if (edgeMap.has(k)) return edgeMap.get(k);

          var mx = (pos.getX(iA) + pos.getX(iB)) * 0.5;
          var my = (pos.getY(iA) + pos.getY(iB)) * 0.5;
          var mz = (pos.getZ(iA) + pos.getZ(iB)) * 0.5;

          var mnx = norm ? (norm.getX(iA) + norm.getX(iB)) * 0.5 : 0;
          var mny = norm ? (norm.getY(iA) + norm.getY(iB)) * 0.5 : 1;
          var mnz = norm ? (norm.getZ(iA) + norm.getZ(iB)) * 0.5 : 0;
          var l = Math.sqrt(mnx * mnx + mny * mny + mnz * mnz);
          if (l > 1e-6) { mnx /= l; mny /= l; mnz /= l; }

          var mu = uv ? (uv.getX(iA) + uv.getX(iB)) * 0.5 : 0;
          var mv = uv ? (uv.getY(iA) + uv.getY(iB)) * 0.5 : 0;

          var idx = addVertex(mx, my, mz, mnx, mny, mnz, mu, mv);
          edgeMap.set(k, idx);
          return idx;
        }

        for (var t = 0; t < numTris; t++) {
          var i0 = index ? index.getX(t * 3) : t * 3;
          var i1 = index ? index.getX(t * 3 + 1) : t * 3 + 1;
          var i2 = index ? index.getX(t * 3 + 2) : t * 3 + 2;

          var m01 = getMidpointIndex(i0, i1);
          var m12 = getMidpointIndex(i1, i2);
          var m20 = getMidpointIndex(i2, i0);

          // 4 sub-triangles
          newIndices.push(i0, m01, m20);
          newIndices.push(i1, m12, m01);
          newIndices.push(i2, m20, m12);
          newIndices.push(m01, m12, m20);
        }

        var newGeo = new THREE.BufferGeometry();
        newGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(newPositions), 3));
        if (newNormals) newGeo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(newNormals), 3));
        if (newUVs) newGeo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(newUVs), 2));
        newGeo.setIndex(new THREE.BufferAttribute(new Uint16Array(newIndices), 1));
        newGeo.groups = currentGeo.groups ? currentGeo.groups.map(function (g) { return Object.assign({}, g); }) : [];

        if (currentGeo !== geometry && typeof currentGeo.dispose === 'function') {
          try { currentGeo.dispose(); } catch (e) {}
        }
        currentGeo = newGeo;
      }

      currentGeo.computeVertexNormals();
      return currentGeo;
    }

    /**
     * Acquires single-ownership of mesh.geometry, backing up pristine base arrays.
     */
    function acquireMesh(root, owner, mesh, subdivideLevels) {
      if (!root || !owner || !mesh) return null;

      var existingOwner = meshOwners.get(mesh);
      if (existingOwner && existingOwner !== owner) {
        return null; // Already claimed by another behavior
      }

      var reg = getRegistry(root, true);
      var record = reg.get(mesh);

      if (!record) {
        var orig = mesh.geometry;
        var working = cloneGeometry(orig);

        if (subdivideLevels && subdivideLevels > 0) {
          working = subdivideGeometry(working, subdivideLevels);
        }

        mesh.geometry = working;

        var vCount = working.attributes.position.count;
        var basePos = new Float32Array(working.attributes.position.array);
        var baseNorm = working.attributes.normal ? new Float32Array(working.attributes.normal.array) : new Float32Array(vCount * 3);
        var damageOffsets = new Float32Array(vCount * 3);
        var puffOffsets = new Float32Array(vCount * 3);
        var elasticOffsets = new Float32Array(vCount * 3);
        var elasticVelocities = new Float32Array(vCount * 3);

        record = {
          mesh: mesh,
          owner: owner,
          originalGeometry: orig,
          workingGeometry: working,
          vertexCount: vCount,
          basePositions: basePos,
          baseNormals: baseNorm,
          damageOffsets: damageOffsets,
          puffOffsets: puffOffsets,
          elasticOffsets: elasticOffsets,
          elasticVelocities: elasticVelocities,
          subdivisionLevels: subdivideLevels || 0,
          totalDeformationMagnitude: 0.0,
          impactCount: 0,
          lastImpactTime: 0,
          isSoftbodyActive: false
        };

        reg.set(mesh, record);
        meshOwners.set(mesh, owner);
      }

      return record;
    }

    function getRecord(root, mesh) {
      var reg = getRegistry(root, false);
      return reg ? (reg.get(mesh) || null) : null;
    }

    function restoreMesh(root, owner, mesh) {
      var reg = getRegistry(root, false);
      if (!reg) return false;
      var record = reg.get(mesh);
      if (!record || record.owner !== owner) return false;

      try {
        if (mesh && record.originalGeometry) {
          mesh.geometry = record.originalGeometry;
        }
      } catch (e) {}

      if (record.workingGeometry && record.workingGeometry !== record.originalGeometry) {
        try { record.workingGeometry.dispose(); } catch (e) {}
      }

      reg.delete(mesh);
      meshOwners.delete(mesh);
      return true;
    }

    function releaseOwnership(root, owner) {
      var reg = getRegistry(root, false);
      if (!reg) return true;

      var toRemove = [];
      reg.forEach(function (rec, m) {
        if (rec.owner === owner) toRemove.push({ mesh: m, record: rec });
      });

      for (var i = 0; i < toRemove.length; i++) {
        restoreMesh(root, owner, toRemove[i].mesh);
      }
      return true;
    }

    // ------------------------------------------------------------- Pillow Puffing Dynamics
    /**
     * Computes pillow puffing expansion: internal plush inflation along vertex normal,
     * scaled by edge proximity / seam tension so seams stay taut and face centers puff out.
     */
    function applyPillowPuff(record, params) {
      if (!record || !record.workingGeometry) return;

      var puffAmount = Number(params.puffAmount || 0.0);
      var seamTension = Math.max(0.5, Number(params.seamTension || 2.0));
      var cornerRounding = Math.max(0.0, Math.min(1.0, Number(params.cornerRounding || 0.0)));

      var geo = record.workingGeometry;
      var pos = geo.attributes.position.array;
      var norm = geo.attributes.normal ? geo.attributes.normal.array : null;
      var basePos = record.basePositions;
      var baseNorm = record.baseNormals;
      var puffOffsets = record.puffOffsets;
      var vCount = record.vertexCount;

      // Compute bounding box extents of base mesh
      var minX = Infinity, minY = Infinity, minZ = Infinity;
      var maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;

      for (var i = 0; i < vCount; i++) {
        var idx = i * 3;
        var bx = basePos[idx], by = basePos[idx + 1], bz = basePos[idx + 2];
        if (bx < minX) minX = bx; if (bx > maxX) maxX = bx;
        if (by < minY) minY = by; if (by > maxY) maxY = by;
        if (bz < minZ) minZ = bz; if (bz > maxZ) maxZ = bz;
      }

      var cx = (minX + maxX) * 0.5, cy = (minY + maxY) * 0.5, cz = (minZ + maxZ) * 0.5;
      var hx = Math.max(0.001, (maxX - minX) * 0.5);
      var hy = Math.max(0.001, (maxY - minY) * 0.5);
      var hz = Math.max(0.001, (maxZ - minZ) * 0.5);
      var sphereR = Math.sqrt(hx * hx + hy * hy + hz * hz);

      for (var vi = 0; vi < vCount; vi++) {
        var vIdx = vi * 3;
        var nx = baseNorm[vIdx], ny = baseNorm[vIdx + 1], nz = baseNorm[vIdx + 2];
        var x = basePos[vIdx], y = basePos[vIdx + 1], z = basePos[vIdx + 2];

        if (puffAmount === 0.0 && cornerRounding === 0.0) {
          puffOffsets[vIdx] = 0;
          puffOffsets[vIdx + 1] = 0;
          puffOffsets[vIdx + 2] = 0;
          continue;
        }

        // Normalized distance from center in [-1, 1]
        var rx = Math.abs((x - cx) / hx);
        var ry = Math.abs((y - cy) / hy);
        var rz = Math.abs((z - cz) / hz);

        // Seam proximity factor: 0 at edges/corners, 1 at face centers
        var p = seamTension;
        var edgeDistX = Math.max(0.0, 1.0 - Math.pow(Math.min(1.0, rx), p));
        var edgeDistY = Math.max(0.0, 1.0 - Math.pow(Math.min(1.0, ry), p));
        var edgeDistZ = Math.max(0.0, 1.0 - Math.pow(Math.min(1.0, rz), p));

        // On the dominant normal axis, the orthogonal axes govern seam tension
        var seamWeight = 1.0;
        var absNx = Math.abs(nx), absNy = Math.abs(ny), absNz = Math.abs(nz);

        if (absNx >= absNy && absNx >= absNz) {
          seamWeight = edgeDistY * edgeDistZ;
        } else if (absNy >= absNx && absNy >= absNz) {
          seamWeight = edgeDistX * edgeDistZ;
        } else {
          seamWeight = edgeDistX * edgeDistY;
        }

        var puff = puffAmount * seamWeight;
        var px = nx * puff;
        var py = ny * puff;
        var pz = nz * puff;

        // Corner rounding: push vertex towards spherical contour
        if (cornerRounding > 0.0) {
          var dx = (x + px) - cx, dy = (y + py) - cy, dz = (z + pz) - cz;
          var dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
          if (dist > 1e-5) {
            var targetX = cx + (dx / dist) * sphereR;
            var targetY = cy + (dy / dist) * sphereR;
            var targetZ = cz + (dz / dist) * sphereR;

            px += (targetX - (x + px)) * cornerRounding * (1.0 - seamWeight);
            py += (targetY - (y + py)) * cornerRounding * (1.0 - seamWeight);
            pz += (targetZ - (z + pz)) * cornerRounding * (1.0 - seamWeight);
          }
        }

        puffOffsets[vIdx] = px;
        puffOffsets[vIdx + 1] = py;
        puffOffsets[vIdx + 2] = pz;
      }

      composePositions(record);
    }

    // ------------------------------------------------------------- Physical Deformation Modes
    /**
     * Applies a localized physical deformation (Dent, Crumple, Crater, Blast, Chip)
     * at given local coordinates with material physics properties.
     */
    function applyDeformation(record, opts) {
      if (!record || !record.workingGeometry) return 0;

      var mode = opts.mode || 'Dent';
      var cx = Number(opts.x || 0.0);
      var cy = Number(opts.y || 0.0);
      var cz = Number(opts.z || 0.0);
      var inx = Number(opts.nx || 0.0);
      var iny = Number(opts.ny || -1.0);
      var inz = Number(opts.nz || 0.0);
      var nLen = Math.sqrt(inx * inx + iny * iny + inz * inz);
      if (nLen > 1e-6) { inx /= nLen; iny /= nLen; inz /= nLen; }

      var radius = Math.max(0.1, Number(opts.radius || 10.0));
      var depth = Number(opts.depth || 5.0);

      // Material properties
      var hardness = Math.max(1, Math.min(100, Number(opts.hardness !== undefined ? opts.hardness : 50)));
      var toughness = Math.max(1, Math.min(100, Number(opts.toughness !== undefined ? opts.toughness : 50)));
      var plasticity = Math.max(0, Math.min(100, Number(opts.plasticity !== undefined ? opts.plasticity : 70))) / 100;
      var yieldStrength = Math.max(0, Number(opts.yieldStrength || 0.0));
      var maxDepth = Math.max(0.5, Number(opts.maxDepth || 50.0));

      // Effective depth modulated by material hardness
      var effDepth = depth / (1.0 + (hardness / 25.0));

      // If effective depth is less than yield strength, only elastic flex occurs
      var isPlastic = effDepth >= yieldStrength;
      var permRatio = isPlastic ? plasticity : 0.0;
      var elasticRatio = 1.0 - permRatio;

      var permDepth = Math.min(maxDepth, effDepth * permRatio);
      var elastDepth = Math.min(maxDepth, effDepth * elasticRatio);

      // Tangents for orthogonal crumple noise
      var t1x = 1, t1y = 0, t1z = 0;
      if (Math.abs(inx) > 0.9) { t1x = 0; t1y = 1; t1z = 0; }
      var dotT = t1x * inx + t1y * iny + t1z * inz;
      t1x -= dotT * inx; t1y -= dotT * iny; t1z -= dotT * inz;
      var t1Len = Math.sqrt(t1x * t1x + t1y * t1y + t1z * t1z);
      if (t1Len > 1e-6) { t1x /= t1Len; t1y /= t1Len; t1z /= t1Len; }
      var t2x = iny * t1z - inz * t1y;
      var t2y = inz * t1x - inx * t1z;
      var t2z = inx * t1y - iny * t1x;

      var geo = record.workingGeometry;
      var basePos = record.basePositions;
      var puffOffsets = record.puffOffsets;
      var damageOffsets = record.damageOffsets;
      var elasticOffsets = record.elasticOffsets;
      var elasticVel = record.elasticVelocities;
      var vCount = record.vertexCount;

      var affected = 0;
      var radiusSq = radius * radius;
      var seed = (opts.seed || 0) + record.impactCount * 17;

      for (var i = 0; i < vCount; i++) {
        var idx = i * 3;
        // Vertex rest position including puff
        var vx = basePos[idx] + puffOffsets[idx] + damageOffsets[idx];
        var vy = basePos[idx + 1] + puffOffsets[idx + 1] + damageOffsets[idx + 1];
        var vz = basePos[idx + 2] + puffOffsets[idx + 2] + damageOffsets[idx + 2];

        var dx = vx - cx, dy = vy - cy, dz = vz - cz;
        var distSq = dx * dx + dy * dy + dz * dz;
        if (distSq > radiusSq) continue;

        var dist = Math.sqrt(distSq);
        var s = dist / radius; // normalized distance [0, 1]
        affected++;

        var dispX = 0, dispY = 0, dispZ = 0;

        if (mode === 'Dent') {
          // Inward parabolic depression + displaced material rim ridge
          var dentFalloff = -Math.pow(1.0 - s * s, 2);
          var ridge = 4.0 * s * Math.pow(1.0 - s, 2) * 0.25; // raised rim
          var netFactor = dentFalloff + ridge;
          dispX = inx * netFactor;
          dispY = iny * netFactor;
          dispZ = inz * netFactor;
        } else if (mode === 'Crumple') {
          // Accordion vehicle crash fold
          var foldFreq = 4.0 / radius;
          var wrinkleNoise = (100.0 - toughness) / 100.0; // low toughness = more jagged
          var wrinkle = Math.sin(foldFreq * (dx * t1x + dy * t1y + dz * t1z) * 10.0) *
                        Math.cos(foldFreq * (dx * t2x + dy * t2y + dz * t2z) * 10.0);
          var crumpleFalloff = -(1.0 - s) * (1.0 + wrinkleNoise * wrinkle);
          dispX = inx * crumpleFalloff + t1x * (wrinkle * 0.2);
          dispY = iny * crumpleFalloff + t1y * (wrinkle * 0.2);
          dispZ = inz * crumpleFalloff + t1z * (wrinkle * 0.2);
        } else if (mode === 'Crater') {
          // Sharp ballistic puncture with steep walls and high ejecta lip
          var craterFactor;
          if (s < 0.75) {
            craterFactor = -Math.pow(1.0 - s / 0.75, 1.8);
          } else {
            craterFactor = 0.35 * Math.sin(Math.PI * (s - 0.75) / 0.25);
          }
          dispX = inx * craterFactor;
          dispY = iny * craterFactor;
          dispZ = inz * craterFactor;
        } else if (mode === 'Blast') {
          // Spherical shockwave pushing outward radially from origin
          if (dist > 1e-5) {
            var blastDirX = dx / dist, blastDirY = dy / dist, blastDirZ = dz / dist;
            var blastFalloff = Math.pow(1.0 - s, 2);
            dispX = blastDirX * blastFalloff;
            dispY = blastDirY * blastFalloff;
            dispZ = blastDirZ * blastFalloff;
          }
        } else if (mode === 'Chip') {
          // Brittle fracture cleavage with jagged edge noise
          var chipNoise = noise3D(dx * 0.2, dy * 0.2, dz * 0.2, seed) * ((100.0 - toughness) / 50.0);
          var chipFactor = -(1.0 - s) * (0.8 + 0.4 * chipNoise);
          dispX = inx * chipFactor;
          dispY = iny * chipFactor;
          dispZ = inz * chipFactor;
        }

        // Apply permanent deformation
        damageOffsets[idx] += dispX * permDepth;
        damageOffsets[idx + 1] += dispY * permDepth;
        damageOffsets[idx + 2] += dispZ * permDepth;

        // Clamp total permanent damage to maxDepth
        var totalPermDist = Math.sqrt(
          damageOffsets[idx] * damageOffsets[idx] +
          damageOffsets[idx + 1] * damageOffsets[idx + 1] +
          damageOffsets[idx + 2] * damageOffsets[idx + 2]
        );
        if (totalPermDist > maxDepth) {
          var sc = maxDepth / totalPermDist;
          damageOffsets[idx] *= sc;
          damageOffsets[idx + 1] *= sc;
          damageOffsets[idx + 2] *= sc;
        }

        // Apply elastic impulse / velocity for softbody vibration
        if (elastDepth > 0.0) {
          elasticVel[idx] += dispX * elastDepth * 25.0;
          elasticVel[idx + 1] += dispY * elastDepth * 25.0;
          elasticVel[idx + 2] += dispZ * elastDepth * 25.0;
          record.isSoftbodyActive = true;
        }
      }

      record.impactCount++;
      record.totalDeformationMagnitude += effDepth;
      composePositions(record);
      return affected;
    }

    // ------------------------------------------------------------- Softbody Spring-Damper Simulation
    /**
     * Ticks spring-damper softbody jiggle for all elastic vertices.
     */
    function tickSoftbody(record, dt, params) {
      if (!record || !record.isSoftbodyActive) return;

      var stiffness = Math.max(1.0, Number(params.stiffness || 50.0));
      var damping = Math.max(0.1, Number(params.damping || 5.0));
      var density = Math.max(1.0, Number(params.density || 50.0));
      var volumePreserve = Number(params.volumePreservation || 0.0);

      var mass = density * 0.02;
      var k = stiffness * 8.0;
      var c = damping * 1.5;

      var elasticOffsets = record.elasticOffsets;
      var elasticVel = record.elasticVelocities;
      var vCount = record.vertexCount;
      var maxVel = 0.0;
      var maxOffset = 0.0;

      var subDt = Math.min(0.033, Math.max(0.001, dt));

      for (var i = 0; i < vCount; i++) {
        var idx = i * 3;
        var ex = elasticOffsets[idx], ey = elasticOffsets[idx + 1], ez = elasticOffsets[idx + 2];
        var vx = elasticVel[idx], vy = elasticVel[idx + 1], vz = elasticVel[idx + 2];

        if (ex === 0 && ey === 0 && ez === 0 && vx === 0 && vy === 0 && vz === 0) continue;

        // F = -k*x - c*v
        var ax = (-k * ex - c * vx) / mass;
        var ay = (-k * ey - c * vy) / mass;
        var az = (-k * ez - c * vz) / mass;

        vx += ax * subDt;
        vy += ay * subDt;
        vz += az * subDt;

        ex += vx * subDt;
        ey += vy * subDt;
        ez += vz * subDt;

        elasticVel[idx] = vx;
        elasticVel[idx + 1] = vy;
        elasticVel[idx + 2] = vz;

        elasticOffsets[idx] = ex;
        elasticOffsets[idx + 1] = ey;
        elasticOffsets[idx + 2] = ez;

        var vMag = vx * vx + vy * vy + vz * vz;
        var oMag = ex * ex + ey * ey + ez * ez;
        if (vMag > maxVel) maxVel = vMag;
        if (oMag > maxOffset) maxOffset = oMag;
      }

      // Put softbody to sleep if kinetic & potential energy have dissipated
      if (maxVel < 1e-4 && maxOffset < 1e-4) {
        for (var j = 0; j < vCount * 3; j++) {
          elasticOffsets[j] = 0;
          elasticVel[j] = 0;
        }
        record.isSoftbodyActive = false;
      }

      composePositions(record);
    }

    /**
     * Composes basePositions + puffOffsets + damageOffsets + elasticOffsets into workingGeometry.position
     * and recomputes normals.
     */
    function composePositions(record) {
      if (!record || !record.workingGeometry) return;
      var geo = record.workingGeometry;
      var pos = geo.attributes.position.array;
      var basePos = record.basePositions;
      var puff = record.puffOffsets;
      var damage = record.damageOffsets;
      var elastic = record.elasticOffsets;
      var vCount = record.vertexCount;

      for (var i = 0; i < vCount; i++) {
        var idx = i * 3;
        pos[idx]     = basePos[idx]     + puff[idx]     + damage[idx]     + elastic[idx];
        pos[idx + 1] = basePos[idx + 1] + puff[idx + 1] + damage[idx + 1] + elastic[idx + 1];
        pos[idx + 2] = basePos[idx + 2] + puff[idx + 2] + damage[idx + 2] + elastic[idx + 2];
      }

      geo.attributes.position.needsUpdate = true;
      if (geo.computeVertexNormals) {
        geo.computeVertexNormals();
        if (geo.attributes.normal) geo.attributes.normal.needsUpdate = true;
      }
      if (geo.computeBoundingBox) geo.computeBoundingBox();
      if (geo.computeBoundingSphere) geo.computeBoundingSphere();
    }

    /**
     * Resets all permanent damage and elastic displacements back to pristine base geometry.
     */
    function resetDeformation(record) {
      if (!record || !record.workingGeometry) return;
      var vCount = record.vertexCount;
      for (var i = 0; i < vCount * 3; i++) {
        record.damageOffsets[i] = 0;
        record.elasticOffsets[i] = 0;
        record.elasticVelocities[i] = 0;
      }
      record.totalDeformationMagnitude = 0;
      record.impactCount = 0;
      record.isSoftbodyActive = false;
      composePositions(record);
    }

    // ------------------------------------------------------------- Jolt Physics Collider Override
    /**
     * Builds dynamic Jolt MeshShapeSettings from deformed geometry and overrides body collider.
     */
    function syncJoltCollider(physicsBehavior, workingGeometry, object) {
      if (typeof Jolt === 'undefined' || !physicsBehavior || !physicsBehavior._sharedData || !physicsBehavior._body) {
        return false;
      }

      var sharedData = physicsBehavior._sharedData;
      var bodyInterface = sharedData.bodyInterface;
      if (!bodyInterface) return false;

      var worldInvScale = sharedData.worldInvScale || 1.0;
      var scaleX = (object.getScaleX ? object.getScaleX() : 1.0) * (object.isFlippedX && object.isFlippedX() ? -1.0 : 1.0) * worldInvScale;
      var scaleY = (object.getScaleY ? object.getScaleY() : 1.0) * (object.isFlippedY && object.isFlippedY() ? -1.0 : 1.0) * worldInvScale;
      var scaleZ = (object.getScaleZ ? object.getScaleZ() : 1.0) * (object.isFlippedZ && object.isFlippedZ() ? -1.0 : 1.0) * worldInvScale;
      var flipTriangles = scaleX * scaleY * scaleZ < 0;

      var posAttr = workingGeometry.attributes.position;
      if (!posAttr || !posAttr.count) return false;

      var index = workingGeometry.index;
      var vCount = posAttr.count;

      var vertexList = new Jolt.VertexList();
      var float3 = new Jolt.Float3(0, 0, 0);
      var indexedTriangle = new Jolt.IndexedTriangle();
      var indexedTriangleList = new Jolt.IndexedTriangleList();
      var physicsMaterialList = new Jolt.PhysicsMaterialList();

      var cx = 0, cy = 0, cz = 0;
      if (workingGeometry.boundingBox) {
        cx = (workingGeometry.boundingBox.min.x + workingGeometry.boundingBox.max.x) * 0.5;
        cy = (workingGeometry.boundingBox.min.y + workingGeometry.boundingBox.max.y) * 0.5;
        cz = (workingGeometry.boundingBox.min.z + workingGeometry.boundingBox.max.z) * 0.5;
      }

      for (var vi = 0; vi < vCount; vi++) {
        float3.x = (posAttr.getX(vi) - cx) * scaleX;
        float3.y = (posAttr.getY(vi) - cy) * scaleY;
        float3.z = (posAttr.getZ(vi) - cz) * scaleZ;
        vertexList.push_back(float3);
      }

      var triCount = index ? Math.floor(index.count / 3) : Math.floor(vCount / 3);
      for (var ti = 0; ti < triCount; ti++) {
        var a = index ? index.getX(ti * 3) : ti * 3;
        var b = index ? index.getX(ti * 3 + 1) : ti * 3 + 1;
        var c = index ? index.getX(ti * 3 + 2) : ti * 3 + 2;

        indexedTriangle.set_mIdx(0, flipTriangles ? b : a);
        indexedTriangle.set_mIdx(1, flipTriangles ? a : b);
        indexedTriangle.set_mIdx(2, c);
        indexedTriangleList.push_back(indexedTriangle);
      }

      var meshSettings = new Jolt.MeshShapeSettings(vertexList, indexedTriangleList, physicsMaterialList);
      if (meshSettings.Sanitize) meshSettings.Sanitize();

      Jolt.destroy(vertexList);
      Jolt.destroy(float3);
      Jolt.destroy(indexedTriangle);
      Jolt.destroy(indexedTriangleList);
      Jolt.destroy(physicsMaterialList);

      var createResult = meshSettings.Create();
      if (!createResult || (createResult.IsValid && !createResult.IsValid())) {
        Jolt.destroy(meshSettings);
        return false;
      }

      var shape = createResult.Get();
      Jolt.destroy(meshSettings);

      bodyInterface.SetShape(physicsBehavior._body.GetID(), shape, true, Jolt.EActivation_Activate);
      return true;
    }

    return {
      acquireMesh: acquireMesh,
      getRecord: getRecord,
      restoreMesh: restoreMesh,
      releaseOwnership: releaseOwnership,
      subdivideGeometry: subdivideGeometry,
      applyPillowPuff: applyPillowPuff,
      applyDeformation: applyDeformation,
      tickSoftbody: tickSoftbody,
      composePositions: composePositions,
      resetDeformation: resetDeformation,
      syncJoltCollider: syncJoltCollider,
      fbm3D: fbm3D
    };
  })();
}
