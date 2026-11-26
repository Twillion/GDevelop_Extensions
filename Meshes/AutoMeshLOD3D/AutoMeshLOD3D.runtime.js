/**
 * AutoMeshLOD3D.runtime.js
 * 
 * Background Web Worker QEM Decimator, index switching, and HLOD data generation.
 * GDevelop 5 3D WebGL2 Extension Runtime.
 */

(function () {
  'use strict';

  if (typeof gdjs === 'undefined' || gdjs.__autoMeshLOD3D) return;

  const NS = (gdjs.__autoMeshLOD3D = gdjs.__autoMeshLOD3D || {});

  /**
   * Worker Pool & Async Job Management
   */
  let workerInstance = null;
  let workerBlobUrl = null;
  let nextJobId = 1;
  const pendingJobs = new Map();

  function getOrCreateWorker() {
    if (typeof Worker === 'undefined') return null;
    if (workerInstance) return workerInstance;

    try {
      if (typeof __AUTOMESH_WORKER_CODE__ === 'string') {
        const blob = new Blob([__AUTOMESH_WORKER_CODE__], { type: 'application/javascript' });
        workerBlobUrl = URL.createObjectURL(blob);
        workerInstance = new Worker(workerBlobUrl);
        URL.revokeObjectURL(workerBlobUrl);
        workerBlobUrl = null;

        workerInstance.onmessage = function (e) {
          const msg = e.data;
          if (!msg || !msg.jobId) return;
          const handler = pendingJobs.get(msg.jobId);
          if (handler) {
            pendingJobs.delete(msg.jobId);
            if (msg.type === 'DECIMATE_COMPLETE') {
              handler.resolve(msg);
            } else {
              handler.reject(new Error(msg.error || 'Decimation failed'));
            }
          }
        };

        workerInstance.onerror = function (err) {
          workerInstance.terminate();
          workerInstance = null;
          for (const handler of pendingJobs.values()) handler.reject(new Error(err.message || 'Decimation worker failed'));
          pendingJobs.clear();
        };
      }
    } catch (e) {
      if (workerBlobUrl) URL.revokeObjectURL(workerBlobUrl);
      workerBlobUrl = null;
      console.warn('[AutoMeshLOD3D] Could not initialize Web Worker, falling back to sync:', e);
      workerInstance = null;
    }

    return workerInstance;
  }

  function requestDecimation(geometryData, ratios, preserveSeams = true) {
    return new Promise((resolve, reject) => {
      const worker = getOrCreateWorker();
      const jobId = nextJobId++;

      if (worker) {
        pendingJobs.set(jobId, { resolve, reject });

        const transferable = [];
        if (geometryData.positions && geometryData.positions.buffer) transferable.push(geometryData.positions.buffer);
        if (geometryData.indices && geometryData.indices.buffer) transferable.push(geometryData.indices.buffer);
        if (geometryData.uvs && geometryData.uvs.buffer) transferable.push(geometryData.uvs.buffer);
        if (geometryData.normals && geometryData.normals.buffer) transferable.push(geometryData.normals.buffer);

        try { worker.postMessage({
          type: 'DECIMATE_REQUEST',
          jobId,
          geometry: geometryData,
          ratios,
          preserveSeams,
        }, transferable); } catch (error) {
          pendingJobs.delete(jobId);
          reject(error);
        }
      } else {
        // Synchronous fallback via local AutoMeshDecimator
        try {
          const decimator = typeof self !== 'undefined' && self.AutoMeshDecimator
            ? self.AutoMeshDecimator
            : (typeof globalThis !== 'undefined' && globalThis.AutoMeshDecimator ? globalThis.AutoMeshDecimator : null);

          if (!decimator) {
            return reject(new Error('No decimator engine available.'));
          }

          const lodResults = decimator.decimate({
            positions: geometryData.positions,
            indices: geometryData.indices,
            uvs: geometryData.uvs,
            normals: geometryData.normals,
            ratios,
            preserveSeams,
          });

          resolve({
            jobId,
            lodIndices: lodResults,
            originalTriangles: geometryData.indices.length / 3,
            executionTimeMs: 0,
          });
        } catch (err) {
          reject(err);
        }
      }
    });
  }

  /**
   * Behavior State per 3D Object Instance
   */
  const behaviorStates = new WeakMap();
  const meshOwners = new WeakMap();
  const SCENE_UNITS_PER_METRE = 100;

  function rendererRoot(object) {
    return object.get3DRendererObject?.() || object.getRenderer?.()?.getThreeObject?.() || null;
  }

  function ownedByDeformation(mesh, state) {
    return gdjs.__geometryController3D?.isMeshOwnedByOther?.(mesh, state) || false;
  }

  function findMesh(root, state) {
    if (!root || root.userData.__isOutline3D) return null;
    if (root.isMesh && !root.isInstancedMesh && !Array.isArray(root.material) &&
        !ownedByDeformation(root, state) && !meshOwners.has(root)) {
      const geometry = root.geometry;
      const index = geometry?.getIndex();
      if (geometry?.getAttribute('position') && index?.count >= 3 &&
          geometry.drawRange.start === 0 && geometry.drawRange.count >= index.count) return root;
    }
    for (const child of root.children) {
      const mesh = findMesh(child, state);
      if (mesh) return mesh;
    }
    return null;
  }

  function readVectors(attribute, size) {
    if (!attribute) return undefined;
    const values = new Float32Array(attribute.count * size);
    for (let i = 0; i < attribute.count; i++) {
      values[i * size] = attribute.getX(i);
      values[i * size + 1] = attribute.getY(i);
      if (size === 3) values[i * size + 2] = attribute.getZ(i);
    }
    return values;
  }

  function attributeVersion(attribute) {
    return attribute.isInterleavedBufferAttribute ? attribute.data.version : attribute.version;
  }

  class AutoMeshLODState {
    constructor(instance, data) {
      this.instance = instance;
      const number = (key, fallback) => {
        const value = Number(instance['_get' + key]?.() ?? data[key] ?? fallback);
        return Number.isFinite(value) && value >= 0 ? value : fallback;
      };
      this.lod1Distance = number('LOD1Distance', 25);
      this.lod1Reduction = number('LOD1Reduction', 50);
      this.lod2Distance = number('LOD2Distance', 60);
      this.lod2Reduction = number('LOD2Reduction', 80);
      this.shadowCutoff = number('ShadowCutoff', 40);
      this.forcedLOD = -1;
      this.binding = null;
      this.currentLOD = this.originalTriangles = this.currentTriangles = 0;
      this.isDecimationComplete = false;
      this.isDecimating = false;
    }

    releaseMesh() {
      const binding = this.binding;
      if (binding) {
        const { mesh, source, working } = binding;
        if (mesh.geometry === working) mesh.geometry = source;
        // MeshDeformation 1.0.2 releases our binding before it captures its base.
        // Older builds can hold the private geometry as their restore target.
        if (!ownedByDeformation(mesh, this)) working?.dispose();
        if (binding.shadowSuppressed) mesh.castShadow = true;
        meshOwners.delete(mesh);
      }
      this.binding = null;
      this.currentLOD = this.originalTriangles = this.currentTriangles = 0;
      this.isDecimationComplete = this.isDecimating = false;
    }

    initMesh(root) {
      const mesh = findMesh(root, this);
      if (!mesh) return;
      const source = mesh.geometry;
      const index = source.getIndex();
      const position = source.getAttribute('position');
      const binding = {
        mesh, root, source, index, position,
        positionVersion: attributeVersion(position), indexVersion: attributeVersion(index),
        working: null, attributes: [], shadowSuppressed: false,
      };
      this.binding = binding;
      meshOwners.set(mesh, this);
      this.originalTriangles = this.currentTriangles = index.count / 3;

      const ratio1 = Math.max(.05, Math.min(1, 1 - this.lod1Reduction / 100));
      const ratio2 = Math.max(.02, Math.min(ratio1, 1 - this.lod2Reduction / 100));
      const geometryData = {
        positions: readVectors(position, 3),
        indices: new Uint32Array(index.array),
        uvs: readVectors(source.getAttribute('uv'), 2),
        normals: readVectors(source.getAttribute('normal'), 3),
      };
      this.isDecimating = true;
      requestDecimation(geometryData, [ratio1, ratio2], true).then(result => {
        if (this.binding !== binding) return;
        this.isDecimating = false;
        if (this.bindingIsStale(root) || mesh.geometry !== source) return;

        const IndexArray = position.count <= 65536 ? Uint16Array : Uint32Array;
        for (const [level, ratio] of [[1, ratio1], [2, ratio2]]) {
          const reduced = result.lodIndices[ratio];
          if (reduced?.length && reduced.length < index.count) {
            binding.attributes[level] = new THREE.BufferAttribute(new IndexArray(reduced), 1);
          }
        }
        this.isDecimationComplete = true;
      }).catch(error => {
        if (this.binding !== binding) return;
        this.isDecimating = false;
        console.warn('[AutoMeshLOD3D] Decimation error:', error);
      });
    }

    bindingIsStale(root) {
      const { mesh, source, index, position, positionVersion, indexVersion, working } = this.binding;
      let ancestor = mesh;
      while (ancestor && ancestor !== root) ancestor = ancestor.parent;
      return !ancestor || this.binding.root !== root || ownedByDeformation(mesh, this) ||
        (mesh.geometry !== source && mesh.geometry !== working) ||
        source.getIndex() !== index || attributeVersion(index) !== indexVersion ||
        source.getAttribute('position') !== position || attributeVersion(position) !== positionVersion;
    }

    setLODLevel(level) {
      if (!this.binding || this.bindingIsStale(rendererRoot(this.instance.owner))) return;
      const binding = this.binding;
      const target = binding.attributes[level];
      const applied = target ? level : 0;
      if (applied === this.currentLOD) return;
      if (!binding.working) {
        binding.working = binding.source.clone();
        binding.attributes[0] = binding.working.getIndex();
        binding.mesh.geometry = binding.working;
      }
      binding.working.setIndex(binding.attributes[applied]);
      this.currentLOD = applied;
      this.currentTriangles = binding.attributes[applied].count / 3;
    }

    step(runtimeScene) {
      const object = this.instance.owner;
      if (!object) return;
      const root = rendererRoot(object);
      if (this.binding && this.bindingIsStale(root)) this.releaseMesh();
      if (!this.binding) this.initMesh(root);
      if (!this.binding) return;
      const { mesh } = this.binding;

      const layer = runtimeScene.getLayer(object.getLayer?.() || '');
      const camera = layer?.getRenderer()?.getThreeCamera?.();
      if (!camera) {
        if (this.forcedLOD >= 0) this.setLODLevel(this.forcedLOD);
        return;
      }

      const inverseScale = runtimeScene.getRenderer3DInverseWorldScale?.() || .01;
      const distance = mesh.getWorldPosition(meshPosition).distanceTo(camera.getWorldPosition(cameraPosition)) /
        (inverseScale * SCENE_UNITS_PER_METRE);
      if (distance > this.shadowCutoff && mesh.castShadow) {
        mesh.castShadow = false;
        this.binding.shadowSuppressed = true;
      } else if (distance <= this.shadowCutoff && this.binding.shadowSuppressed) {
        mesh.castShadow = true;
        this.binding.shadowSuppressed = false;
      }

      const d1 = this.lod1Distance * (this.currentLOD >= 1 ? .9 : 1);
      const d2 = Math.max(this.lod1Distance, this.lod2Distance) * (this.currentLOD >= 2 ? .9 : 1);
      const desired = this.forcedLOD >= 0 ? this.forcedLOD : distance >= d2 ? 2 : distance >= d1 ? 1 : 0;
      this.setLODLevel(desired);
    }
  }

  const meshPosition = typeof THREE === 'undefined' ? null : new THREE.Vector3();
  const cameraPosition = typeof THREE === 'undefined' ? null : new THREE.Vector3();

  NS.releaseMesh = function (mesh) {
    meshOwners.get(mesh)?.releaseMesh();
  };

  /**
   * HLOD Cluster Baker Module for sector streaming
   */
  NS.bakeHLODCluster = async function (objectList, targetTriangleBudget = 1000) {
    if (!objectList || objectList.length === 0) return null;

    const mergedPositions = [];
    const mergedNormals = [];
    const mergedUvs = [];
    const mergedIndices = [];
    let vertexOffset = 0;

    for (let i = 0; i < objectList.length; i++) {
      const obj = objectList[i];
      if (!obj) continue;

      const threeObj = rendererRoot(obj);
      if (!threeObj) continue;

      threeObj.updateWorldMatrix(true, true);

      threeObj.traverse((child) => {
        if (child.isMesh && child.geometry && !child.userData.__isOutline3D) {
          const geo = child.geometry;
          const posAttr = geo.getAttribute('position');
          const normAttr = geo.getAttribute('normal');
          const uvAttr = geo.getAttribute('uv');
          const indexAttr = geo.getIndex();

          if (!posAttr || !indexAttr) return;

          const matrix = child.matrixWorld;

          for (let v = 0; v < posAttr.count; v++) {
            const x = posAttr.getX(v);
            const y = posAttr.getY(v);
            const z = posAttr.getZ(v);

            // Transform to world space
            if (matrix && matrix.elements) {
              const e = matrix.elements;
              const tx = e[0] * x + e[4] * y + e[8] * z + e[12];
              const ty = e[1] * x + e[5] * y + e[9] * z + e[13];
              const tz = e[2] * x + e[6] * y + e[10] * z + e[14];
              mergedPositions.push(tx, ty, tz);
            } else {
              mergedPositions.push(x, y, z);
            }

            if (normAttr) {
              mergedNormals.push(normAttr.getX(v), normAttr.getY(v), normAttr.getZ(v));
            } else {
              mergedNormals.push(0, 1, 0);
            }

            if (uvAttr) {
              mergedUvs.push(uvAttr.getX(v), uvAttr.getY(v));
            } else {
              mergedUvs.push(0, 0);
            }
          }

          for (let idx = 0; idx < indexAttr.count; idx++) {
            mergedIndices.push(indexAttr.getX(idx) + vertexOffset);
          }

          vertexOffset += posAttr.count;
        }
      });
    }

    if (mergedIndices.length === 0) return null;

    const totalTris = mergedIndices.length / 3;
    const targetRatio = Math.min(1.0, Math.max(0.01, targetTriangleBudget / totalTris));

    const geometryData = {
      positions: new Float32Array(mergedPositions),
      indices: new Uint32Array(mergedIndices),
      uvs: new Float32Array(mergedUvs),
      normals: new Float32Array(mergedNormals),
    };

    const decimation = await requestDecimation({
      positions: geometryData.positions.slice(),
      indices: geometryData.indices,
      uvs: geometryData.uvs.slice(),
      normals: geometryData.normals.slice(),
    }, [targetRatio], true);
    return {
      positions: geometryData.positions,
      normals: geometryData.normals,
      uvs: geometryData.uvs,
      indices: decimation.lodIndices[targetRatio],
      originalTriangles: totalTris,
      decimatedTriangles: decimation.lodIndices[targetRatio].length / 3,
    };
  };

  NS.getState = function (behavior) {
    if (!behavior) return null;
    let state = behaviorStates.get(behavior);
    if (!state) {
      state = new AutoMeshLODState(behavior, behavior._data || {});
      behaviorStates.set(behavior, state);
    }
    return state;
  };

  NS.AutoMeshLODState = AutoMeshLODState;
  NS.releaseBehavior = function (behavior) {
    behaviorStates.get(behavior)?.releaseMesh();
  };
})();
