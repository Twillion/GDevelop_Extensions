if (typeof THREE !== 'undefined') {
    const initCore = function() {
        const clamp = (val, min, max) => Math.max(min, Math.min(max, val));
        const isMesh = (node) => node && node.isMesh === true && node.material;

        const finite = (value, def) => {
            const v = Number(value);
            return Number.isFinite(v) ? v : def;
        };

        const getRootObject3D = (object) => {
            if (!object) return null;
            if (typeof object.get3DRendererObject === 'function') {
                try {
                    const obj = object.get3DRendererObject();
                    if (obj) return obj;
                } catch(e) {}
            }
            return null;
        };

        const getBehaviorState = (behavior) => {
            if (!behavior.__material3DState) {
                behavior.__material3DState = {
                    state: 'Uninitialized',
                    error: '',
                    warned: false,
                    retryCount: 0,
                    meshesCount: 0,
                    materialsCount: 0,
                    aoUvAliased: 0,
                    targetMaterials: [],
                    targetMeshes: [],
                    overrides: {},
                    dirty: false,
                    originalMaterials: new Map(),
                    ownedMaterials: new Set(),
                    materialGeneration: 0
                };
            }
            return behavior.__material3DState;
        };

        const fail = (state, message) => {
            state.error = message;
            state.state = 'Failed';
        };

        const parseColor = (str, fallback = '255;255;255') => {
            const raw = String(str || fallback).trim();
            const parts = raw.split(';').map(Number);
            const r = Math.max(0, Math.min(255, Number.isFinite(parts[0]) ? parts[0] : 255)) / 255;
            const g = Math.max(0, Math.min(255, Number.isFinite(parts[1]) ? parts[1] : 255)) / 255;
            const b = Math.max(0, Math.min(255, Number.isFinite(parts[2]) ? parts[2] : 255)) / 255;
            const color = new THREE.Color();
            color.setRGB(r, g, b, THREE.SRGBColorSpace);
            return color;
        };

        const readOverride = (behavior, name) => {
            const st = behavior.__material3DState;
            if (!st || !st.overrides) return undefined;
            return Object.prototype.hasOwnProperty.call(st.overrides, name) ? st.overrides[name] : undefined;
        };

        const getBoolean = (behavior, name, def) => {
            const o = readOverride(behavior, name);
            if (o !== undefined) return !!o;
            const g = behavior['_get' + name];
            if (typeof g !== 'function') return def;
            const v = g.call(behavior);
            return v !== undefined && v !== null ? !!v : def;
        };

        const getNumber = (behavior, name, def) => {
            const o = readOverride(behavior, name);
            if (o !== undefined) return finite(o, def);
            const g = behavior['_get' + name];
            if (typeof g !== 'function') return def;
            const v = g.call(behavior);
            return finite(v, def);
        };

        const getString = (behavior, name, def) => {
            const o = readOverride(behavior, name);
            if (o !== undefined) return String(o);
            const g = behavior['_get' + name];
            if (typeof g !== 'function') return def;
            const v = g.call(behavior);
            return v !== undefined && v !== null ? String(v) : def;
        };

        const nameList = (names) => {
            const seen = new Set();
            const out = [];
            for (const n of names) {
                const s = String(n || '').trim();
                if (s && !seen.has(s)) {
                    seen.add(s);
                    out.push(s);
                }
            }
            return out;
        };

        const meshNamesOf = (meshes) => nameList(meshes.map((mesh) => mesh && mesh.name));

        const materialNamesOf = (meshes) => {
            const names = [];
            for (const mesh of meshes) {
                if (!mesh || !mesh.material) continue;
                if (Array.isArray(mesh.material)) {
                    for (const m of mesh.material) if (m && m.name) names.push(m.name);
                } else if (mesh.material.name) {
                    names.push(mesh.material.name);
                }
            }
            return nameList(names);
        };

        const collectMeshRecords = (root, includeChildren) => {
            const records = [];
            if (isMesh(root)) records.push(root);
            if (includeChildren && typeof root.traverse === 'function') {
                root.traverse((child) => {
                    if (child !== root && isMesh(child)) records.push(child);
                });
            }
            return records;
        };

        const resolveTargets = (allMeshes, mode, index, matName, meshName) => {
            const out = [];
            if (!allMeshes || !allMeshes.length) return out;

            if (mode === 'All materials') {
                for (const mesh of allMeshes) {
                    if (Array.isArray(mesh.material)) {
                        for (let i = 0; i < mesh.material.length; i++) {
                            if (mesh.material[i]) out.push({ mesh, index: i, material: mesh.material[i] });
                        }
                    } else if (mesh.material) {
                        out.push({ mesh, index: 0, material: mesh.material });
                    }
                }
                return out;
            }

            if (mode === 'First material') {
                const mesh = allMeshes[0];
                if (!mesh || !mesh.material) return out;
                const mat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
                if (mat) out.push({ mesh, index: 0, material: mat });
                return out;
            }

            if (mode === 'Material index') {
                const targetIdx = Math.max(0, Math.floor(index));
                for (const mesh of allMeshes) {
                    if (Array.isArray(mesh.material)) {
                        if (targetIdx < mesh.material.length && mesh.material[targetIdx]) {
                            out.push({ mesh, index: targetIdx, material: mesh.material[targetIdx] });
                        }
                    } else if (targetIdx === 0 && mesh.material) {
                        out.push({ mesh, index: 0, material: mesh.material });
                    }
                }
                return out;
            }

            if (mode === 'Material name') {
                for (const mesh of allMeshes) {
                    if (Array.isArray(mesh.material)) {
                        for (let i = 0; i < mesh.material.length; i++) {
                            const mat = mesh.material[i];
                            if (mat && mat.name === matName) out.push({ mesh, index: i, material: mat });
                        }
                    } else if (mesh.material && mesh.material.name === matName) {
                        out.push({ mesh, index: 0, material: mesh.material });
                    }
                }
                return out;
            }

            if (mode === 'Mesh name') {
                for (const mesh of allMeshes) {
                    if (mesh.name === meshName) {
                        if (Array.isArray(mesh.material)) {
                            for (let i = 0; i < mesh.material.length; i++) {
                                if (mesh.material[i]) out.push({ mesh, index: i, material: mesh.material[i] });
                            }
                        } else if (mesh.material) {
                            out.push({ mesh, index: 0, material: mesh.material });
                        }
                    }
                }
                return out;
            }

            return out;
        };

        const MATERIAL_PRESETS = {
            'Default (Standard PBR)': {
                roughness: 0.5, metalness: 0.0, useRoughness: true, useMetalness: true
            },
            'Matte Plastic': {
                roughness: 0.85, metalness: 0.0, useRoughness: true, useMetalness: true
            },
            'Glossy Plastic': {
                roughness: 0.1, metalness: 0.0, useRoughness: true, useMetalness: true
            },
            'Metal / Chrome': {
                roughness: 0.05, metalness: 1.0, useRoughness: true, useMetalness: true
            },
            'Brushed Metal': {
                roughness: 0.35, metalness: 1.0, useRoughness: true, useMetalness: true
            },
            'Gold': {
                color: '255;215;0', roughness: 0.2, metalness: 1.0, useBaseColor: true, useRoughness: true, useMetalness: true
            },
            'Glass / Window': {
                roughness: 0.05, metalness: 0.0, useRoughness: true, useMetalness: true,
                alphaMode: 'Blend', alpha: 0.2, depthWrite: false
            },
            'Mirror': {
                color: '255;255;255', roughness: 0.0, metalness: 1.0, useBaseColor: true, useRoughness: true, useMetalness: true
            },
            'Rubber': {
                color: '35;35;35', roughness: 0.9, metalness: 0.0, useBaseColor: true, useRoughness: true, useMetalness: true
            },
            'Emissive Glow': {
                roughness: 0.5, metalness: 0.0, useEmissive: true, emissiveColor: '0;255;200', emissiveStrength: 3.0
            },
        };

        const chooseMaterialClass = (behavior, root) => {
            const mode = getString(behavior, 'ShaderType', 'Auto');
            const presetName = readOverride(behavior, 'Preset') !== undefined ? String(readOverride(behavior, 'Preset')) : getString(behavior, 'Preset', 'Custom');
            const wantsPhysical = !!(root && gdjs.__materialController3D &&
                    gdjs.__materialController3D.requiredMaterialClass(root) === 'Physical') || (presetName === 'Glass / Window');

            if (mode === 'Basic (unlit)') {
                return { Ctor: THREE.MeshBasicMaterial, matches: (m) => m.isMeshBasicMaterial === true };
            }
            if (mode === 'Physical (transmission, clearcoat)') {
                return { Ctor: THREE.MeshPhysicalMaterial, matches: (m) => m.isMeshPhysicalMaterial === true };
            }
            if (mode === 'Standard (PBR)') {
                return { Ctor: THREE.MeshStandardMaterial, matches: (m) => m.isMeshStandardMaterial === true };
            }
            if (mode === 'Keep Original') {
                return { Ctor: THREE.MeshStandardMaterial, matches: () => true };
            }
            // Auto
            return wantsPhysical
                ? { Ctor: THREE.MeshPhysicalMaterial, matches: (m) => m.isMeshPhysicalMaterial === true }
                : { Ctor: THREE.MeshStandardMaterial, matches: (m) => m.isMeshStandardMaterial === true };
        };

        const CARRIED_COLORS = ['emissive', 'specularColor', 'sheenColor', 'attenuationColor'];
        const CARRIED_NUMBERS = [
            'emissiveIntensity', 'aoMapIntensity', 'lightMapIntensity', 'envMapIntensity',
            'bumpScale', 'displacementScale', 'displacementBias', 'opacity', 'alphaTest',
            'reflectivity'
        ];
        const CARRIED_FLAGS = [
            'transparent', 'depthWrite', 'depthTest', 'vertexColors', 'flatShading',
            'premultipliedAlpha', 'toneMapped', 'side', 'shadowSide', 'blending',
            'alphaToCoverage', 'dithering'
        ];
        const CARRIED_MAPS = ['alphaMap', 'bumpMap', 'displacementMap', 'lightMap', 'envMap'];

        const carryAuthoredFields = (newMat, baseMat) => {
            if (!newMat || !baseMat) return;
            newMat.name = baseMat.name;
            if (baseMat.color && newMat.color) newMat.color.copy(baseMat.color);
            if (baseMat.map) newMat.map = baseMat.map;
            if (baseMat.normalMap) newMat.normalMap = baseMat.normalMap;
            if (baseMat.roughnessMap) newMat.roughnessMap = baseMat.roughnessMap;
            if (baseMat.metalnessMap) newMat.metalnessMap = baseMat.metalnessMap;
            if (baseMat.aoMap) newMat.aoMap = baseMat.aoMap;
            if (baseMat.emissiveMap) newMat.emissiveMap = baseMat.emissiveMap;

            if (newMat.roughness !== undefined) {
                newMat.roughness = baseMat.roughness !== undefined ? baseMat.roughness : 0.5;
            }
            if (newMat.metalness !== undefined) {
                newMat.metalness = baseMat.metalness !== undefined ? baseMat.metalness : 0;
            }
            for (const key of CARRIED_COLORS) {
                const src = baseMat[key];
                const dst = newMat[key];
                if (src && dst && typeof dst.copy === 'function') dst.copy(src);
            }
            for (const key of CARRIED_NUMBERS) {
                if (newMat[key] === undefined) continue;
                const v = Number(baseMat[key]);
                if (Number.isFinite(v)) newMat[key] = v;
            }
            for (const key of CARRIED_FLAGS) {
                if (newMat[key] === undefined || baseMat[key] === undefined) continue;
                newMat[key] = baseMat[key];
            }
            for (const key of CARRIED_MAPS) {
                if (newMat[key] === undefined) continue;
                if (baseMat[key]) newMat[key] = baseMat[key];
            }
            if (baseMat.normalScale && newMat.normalScale && typeof newMat.normalScale.copy === 'function') {
                newMat.normalScale.copy(baseMat.normalScale);
            }
        };

        const applyMaterialSettings = (mat, behavior, root) => {
            if (root && gdjs.__materialController3D && gdjs.__materialController3D.requiresVertexColors(root)) {
                mat.vertexColors = true;
            }

            const presetName = readOverride(behavior, 'Preset') !== undefined ? String(readOverride(behavior, 'Preset')) : getString(behavior, 'Preset', 'Custom');
            const preset = MATERIAL_PRESETS[presetName];
            if (preset) {
                if (preset.useBaseColor && !getBoolean(behavior, 'UseBaseColor', false) && readOverride(behavior, 'BaseColor') === undefined) {
                    if (mat.color) mat.color.copy(parseColor(preset.color));
                }
                if (preset.useRoughness && !getBoolean(behavior, 'UseRoughness', false) && readOverride(behavior, 'Roughness') === undefined) {
                    mat.roughness = preset.roughness;
                }
                if (preset.useMetalness && !getBoolean(behavior, 'UseMetalness', false) && readOverride(behavior, 'Metalness') === undefined) {
                    mat.metalness = preset.metalness;
                }
                if (preset.useEmissive && !getBoolean(behavior, 'UseEmissive', false) && readOverride(behavior, 'EmissiveColor') === undefined) {
                    if (mat.emissive) mat.emissive.copy(parseColor(preset.emissiveColor));
                    if (mat.emissiveIntensity !== undefined) mat.emissiveIntensity = preset.emissiveStrength;
                }
                if (preset.alphaMode && getString(behavior, 'AlphaMode', 'Preserve') === 'Preserve' && readOverride(behavior, 'AlphaMode') === undefined) {
                    mat.transparent = true;
                    mat.opacity = preset.alpha;
                    if (preset.depthWrite !== undefined) mat.depthWrite = preset.depthWrite;
                }
            }

            if (getBoolean(behavior, 'UseBaseColor', false) && mat.color) {
                mat.color.copy(parseColor(getString(behavior, 'BaseColor', '255;255;255')));
            }

            if (mat.isMeshStandardMaterial || mat.isMeshPhysicalMaterial) {
                const overrideRoughness = readOverride(behavior, 'Roughness');
                if (overrideRoughness !== undefined || getBoolean(behavior, 'UseRoughness', false)) {
                    mat.roughness = clamp(getNumber(behavior, 'Roughness', 0.5), 0, 1);
                }
                const overrideMetalness = readOverride(behavior, 'Metalness');
                if (overrideMetalness !== undefined || getBoolean(behavior, 'UseMetalness', false)) {
                    mat.metalness = clamp(getNumber(behavior, 'Metalness', 0), 0, 1);
                }

                if (getBoolean(behavior, 'UseEmissive', false)) {
                    if (mat.emissive) mat.emissive.copy(parseColor(getString(behavior, 'EmissiveColor', '0;0;0')));
                    if (mat.emissiveIntensity !== undefined) {
                        mat.emissiveIntensity = Math.max(0, getNumber(behavior, 'EmissiveStrength', 1));
                    }
                }
            }

            const alphaMode = getString(behavior, 'AlphaMode', 'Preserve');
            const alpha = clamp(getNumber(behavior, 'Alpha', 1), 0, 1);
            const alphaCutoff = clamp(getNumber(behavior, 'AlphaCutoff', 0.1), 0, 1);

            if (alphaMode === 'Preserve') {
                mat.needsUpdate = true;
            } else {
                mat.depthWrite = getBoolean(behavior, 'DepthWrite', true);
                mat.blending = THREE.NormalBlending;

                if (alphaMode === 'Blend') {
                    mat.transparent = true;
                    mat.opacity = alpha;
                    mat.alphaTest = 0;
                } else if (alphaMode === 'Cutout') {
                    mat.transparent = false;
                    mat.opacity = 1;
                    mat.alphaTest = alphaCutoff;
                } else if (alphaMode === 'Additive') {
                    mat.transparent = true;
                    mat.opacity = alpha;
                    mat.alphaTest = 0;
                    mat.blending = THREE.AdditiveBlending;
                } else if (alphaMode === 'Multiply') {
                    mat.transparent = true;
                    mat.opacity = alpha;
                    mat.alphaTest = 0;
                    mat.blending = THREE.MultiplyBlending;
                } else {
                    mat.transparent = false;
                    mat.opacity = 1;
                    mat.alphaTest = 0;
                }
            }

            const sideMode = getString(behavior, 'MaterialSide', 'Preserve');
            if (sideMode === 'Front') mat.side = THREE.FrontSide;
            else if (sideMode === 'Back') mat.side = THREE.BackSide;
            else if (sideMode === 'Double') mat.side = THREE.DoubleSide;

            if (mat.wireframe !== undefined) {
                const wireframe = getBoolean(behavior, 'Wireframe', false);
                if (readOverride(behavior, 'Wireframe') !== undefined || wireframe === true) {
                    mat.wireframe = wireframe;
                }
            }
            if (mat.fog !== undefined) {
                const fog = getBoolean(behavior, 'Fog', true);
                if (readOverride(behavior, 'Fog') !== undefined || fog === false) {
                    mat.fog = fog;
                }
            }

            const normalScale = getNumber(behavior, 'NormalScale', 1);
            const normalScaleSet = readOverride(behavior, 'NormalScale') !== undefined || normalScale !== 1;
            if (mat.normalMap && mat.normalScale && normalScaleSet) {
                mat.normalScale.set(normalScale, normalScale);
            }

            mat.needsUpdate = true;
        };

        const applyMeshFlags = (behavior, state) => {
            const castShadow = getBoolean(behavior, 'CastShadow', true);
            const receiveShadow = getBoolean(behavior, 'ReceiveShadow', true);
            const renderOrder = getNumber(behavior, 'RenderOrder', 0);

            for (const mesh of state.targetMeshes) {
                if (mesh) {
                    mesh.castShadow = castShadow;
                    mesh.receiveShadow = receiveShadow;
                    mesh.renderOrder = renderOrder;
                }
            }
        };

        const ensureAOUv = (state) => {
            let needsAO = false;
            for (const mat of state.targetMaterials) {
                if (mat && mat.aoMap) { needsAO = true; break; }
            }
            if (!needsAO) return;
            for (const mesh of state.targetMeshes) {
                const geom = mesh && mesh.geometry;
                const attrs = geom && geom.attributes;
                if (!attrs || !attrs.uv || attrs.uv1) continue;
                if (typeof geom.setAttribute !== 'function') continue;
                try {
                    geom.setAttribute('uv1', attrs.uv);
                    state.aoUvAliased++;
                } catch(e) {}
            }
        };

        const applyToBehavior = (behavior, object, game) => {
            const state = getBehaviorState(behavior);
            const root = getRootObject3D(object);

            if (!root) {
                if (state.retryCount < 60) {
                    state.retryCount++;
                    state.state = 'WaitingForRenderer';
                    return;
                }
                fail(state, 'Object has no 3D renderer after 60 retries.');
                return;
            }

            try {
                root.__m3dHasCore = true;
                state.root = root;
                state.game = game;
                const includeChildren = getBoolean(behavior, 'IncludeChildren', true);
                const allMeshes = collectMeshRecords(root, includeChildren);
                state.meshesCount = allMeshes.length;

                // If no meshes exist on the object, the 3D model may still be loading asynchronously
                if (!allMeshes.length) {
                    if (state.retryCount < 180) {
                        state.retryCount++;
                        state.state = 'WaitingForMesh';
                        state.materialsCount = 0;
                        state.targetMaterials = [];
                        state.targetMeshes = [];
                        return;
                    }
                    fail(state, 'No meshes found on this object after 180 retries.');
                    return;
                }

                for (const mesh of allMeshes) {
                    if (!state.originalMaterials.has(mesh.uuid)) {
                        const wasArray = Array.isArray(mesh.material);
                        const list = wasArray ? mesh.material.slice() : [mesh.material];
                        state.originalMaterials.set(mesh.uuid, { wasArray, materials: list });
                    }
                }

                let totalMats = 0;
                for (const mesh of allMeshes) {
                    totalMats += Array.isArray(mesh.material) ? mesh.material.length : (mesh.material ? 1 : 0);
                }
                state.materialsCount = totalMats;

                const mode = getString(behavior, 'TargetMode', 'All materials');
                const index = getNumber(behavior, 'MaterialIndex', 0);
                const matName = getString(behavior, 'MaterialName', '');
                const meshName = getString(behavior, 'MeshName', '');
                const targets = resolveTargets(allMeshes, mode, index, matName, meshName);

                if (!targets.length) {
                    state.state = 'WaitingForMesh';
                    state.materialsCount = 0;
                    state.targetMaterials = [];
                    state.targetMeshes = [];
                    const detail =
                        mode === 'Mesh name'
                            ? `Looking for mesh "${meshName}". This object has: ${meshNamesOf(allMeshes).join(', ') || '(none)'}.`
                            : mode === 'Material name'
                                ? `Looking for material "${matName}". This object has: ${materialNamesOf(allMeshes).join(', ') || '(none)'}.`
                                : mode === 'Material index'
                                    ? `Looking for slot ${index}. This object has ${totalMats} material(s) across ${allMeshes.length} mesh(es).`
                                    : 'No meshes found on this object.';
                    fail(state, `No materials matched the current Target Mode. ${detail}`);
                    return;
                }

                const clone = getBoolean(behavior, 'CloneMaterials', true);
                const wanted = chooseMaterialClass(behavior, root);
                const appliedMaterials = [];
                const appliedMeshes = [];

                for (const target of targets) {
                    const mesh = target.mesh;
                    const baseMat = target.material;
                    let newMat;

                    if (clone) {
                        const reusable = baseMat && wanted.matches(baseMat);
                        newMat = reusable ? baseMat.clone() : new wanted.Ctor();
                        carryAuthoredFields(newMat, baseMat);
                        state.ownedMaterials.add(newMat);
                    } else {
                        newMat = baseMat;
                    }
                    if (!newMat) continue;

                    if (!newMat.__m3dBaseMaps) {
                        newMat.__m3dBaseMaps = {
                            map: (baseMat && baseMat.map) || null,
                            normalMap: (baseMat && baseMat.normalMap) || null,
                            roughnessMap: (baseMat && baseMat.roughnessMap) || null,
                            metalnessMap: (baseMat && baseMat.metalnessMap) || null,
                            aoMap: (baseMat && baseMat.aoMap) || null,
                            emissiveMap: (baseMat && baseMat.emissiveMap) || null
                        };
                    }

                    applyMaterialSettings(newMat, behavior, root);

                    if (Array.isArray(mesh.material)) {
                        mesh.material[target.index] = newMat;
                    } else {
                        mesh.material = newMat;
                    }

                    appliedMaterials.push(newMat);
                    if (appliedMeshes.indexOf(mesh) < 0) appliedMeshes.push(mesh);
                }

                state.targetMaterials = appliedMaterials;
                state.targetMeshes = appliedMeshes;
                applyMeshFlags(behavior, state);

                if (gdjs.__m3dShaderChain) {
                    for (const mat of state.targetMaterials) {
                        if (mat) gdjs.__m3dShaderChain.ensure(mat);
                    }
                }

                if (gdjs.__materialController3D) {
                    const controllerTargets = [];
                    for (const target of targets) {
                        const mesh = target.mesh;
                        if (!mesh || !mesh.material) continue;
                        const material = Array.isArray(mesh.material)
                            ? mesh.material[target.index]
                            : (target.index === 0 ? mesh.material : null);
                        if (material) controllerTargets.push({ mesh, slot: target.index, material });
                    }
                    state.materialGeneration = gdjs.__materialController3D.commitTargets(root, controllerTargets);
                }

                // Centralized Anisotropic Filtering application across all target materials
                const rawAnisotropy = readOverride(behavior, 'AnisotropicFiltering') !== undefined
                    ? readOverride(behavior, 'AnisotropicFiltering')
                    : (readOverride(behavior, 'TextureAnisotropy') !== undefined
                        ? readOverride(behavior, 'TextureAnisotropy')
                        : getString(behavior, 'AnisotropicFiltering', '16x'));
                if (gdjs.__materialController3D) {
                    gdjs.__materialController3D.applyAnisotropyToObject(root, rawAnisotropy, game, true);
                }

                ensureAOUv(state);

                if (gdjs.__materialController3D) {
                    gdjs.__materialController3D.updateContributors(root);
                }

                state.lastChildrenCount = root.children ? root.children.length : 0;
                state.retryCount = 0;
                state.state = 'Ready';
                state.error = '';
            } catch(e) {
                fail(state, 'Material setup error: ' + e.message);
                console.error('[Material3DCore]', e);
            }
        };

        const reapply = (behavior, object, game) => {
            const state = getBehaviorState(behavior);
            const previous = state.ownedMaterials;
            state.ownedMaterials = new Set();
            state.targetMaterials = [];
            state.state = 'Uninitialized';
            state.retryCount = 0;

            applyToBehavior(behavior, object, game);

            if (state.state === 'Ready') {
                for (const mat of previous) {
                    if (state.ownedMaterials.has(mat)) continue;
                    try { mat.dispose(); } catch(e) {}
                }
            } else {
                for (const mat of previous) state.ownedMaterials.add(mat);
            }
            state.dirty = false;
        };

        const refreshSettings = (behavior, game) => {
            const state = getBehaviorState(behavior);
            if (state.state !== 'Ready') return false;
            const rawAnisotropy = readOverride(behavior, 'AnisotropicFiltering') !== undefined
                ? readOverride(behavior, 'AnisotropicFiltering')
                : (readOverride(behavior, 'TextureAnisotropy') !== undefined
                    ? readOverride(behavior, 'TextureAnisotropy')
                    : getString(behavior, 'AnisotropicFiltering', '16x'));

            if (state.root && gdjs.__materialController3D) {
                gdjs.__materialController3D.applyAnisotropyToObject(state.root, rawAnisotropy, game || state.game, true);
            }

            for (const mat of state.targetMaterials) {
                if (mat) {
                    applyMaterialSettings(mat, behavior, state.root);
                }
            }
            applyMeshFlags(behavior, state);
            state.dirty = false;
            return true;
        };

        const tick = (behavior, object, runtimeScene) => {
            const state = getBehaviorState(behavior);

            if (state.state === 'Uninitialized' || state.state === 'WaitingForRenderer' || state.state === 'WaitingForMesh') {
                if (!getBoolean(behavior, 'ApplyOnCreation', true)) {
                    state.state = 'Idle';
                    return;
                }
                applyToBehavior(behavior, object, runtimeScene.getGame());
                return;
            }

            if (state.state === 'Failed') {
                const root = getRootObject3D(object);
                if (root && root.children && root.children.length !== state.lastChildrenCount) {
                    state.state = 'Uninitialized';
                    state.retryCount = 0;
                    state.error = '';
                    applyToBehavior(behavior, object, runtimeScene.getGame());
                    return;
                }
                return;
            }

            if (state.state !== 'Ready') return;

            const root = getRootObject3D(object);
            if (root) {
                let meshesDetached = false;
                if (state.targetMeshes.length > 0) {
                    for (let m = 0; m < state.targetMeshes.length; m++) {
                        if (!state.targetMeshes[m].parent) {
                            meshesDetached = true;
                            break;
                        }
                    }
                }
                if (!meshesDetached && root.children && root.children.length !== state.lastChildrenCount) {
                    meshesDetached = true;
                }
                if (meshesDetached) {
                    state.state = 'Uninitialized';
                    state.retryCount = 0;
                    applyToBehavior(behavior, object, runtimeScene.getGame());
                    return;
                }
            }

            if (root && gdjs.__materialController3D) {
                const requests = gdjs.__materialController3D.consumeRequests(root);
                if (requests.material.length) {
                    reapply(behavior, object, runtimeScene.getGame());
                    return;
                }
                if (requests.shader.length) {
                    for (const target of gdjs.__materialController3D.getTargets(root)) {
                        if (target.material) target.material.needsUpdate = true;
                    }
                }
                gdjs.__materialController3D.ensureObjectAnisotropy(root);
            }

            const updateMode = getString(behavior, 'UpdateMode', 'Apply once');
            if (updateMode === 'Every frame') {
                refreshSettings(behavior, runtimeScene.getGame());
            } else if (state.dirty && updateMode !== 'Manual') {
                refreshSettings(behavior, runtimeScene.getGame());
            }
        };

        const restoreOriginalMaterials = (state, allMeshes, root) => {
            for (const mesh of allMeshes) {
                const orig = state.originalMaterials.get(mesh.uuid);
                if (!orig) continue;
                mesh.material = orig.wasArray ? orig.materials.slice() : orig.materials[0];
            }
            for (const mat of state.ownedMaterials) {
                try { mat.dispose(); } catch(e) {}
            }
            state.ownedMaterials.clear();
            state.originalMaterials.clear();
            state.targetMaterials = [];
            state.targetMeshes = [];
            state.state = 'Uninitialized';
            state.retryCount = 0;
            state.overrides = {};
            state.dirty = false;
            if (root) {
                delete root.__m3dHasCore;
            }
        };

        const setOverride = (behavior, name, value) => {
            const state = getBehaviorState(behavior);
            state.overrides[name] = value;
            if (name === 'AnisotropicFiltering') delete state.overrides['TextureAnisotropy'];
            if (name === 'TextureAnisotropy') delete state.overrides['AnisotropicFiltering'];
            state.dirty = true;
        };

        const listNames = (object, pick) => {
            const root = getRootObject3D(object);
            if (!root) return '';
            try {
                return pick(collectMeshRecords(root, true)).join(', ');
            } catch(e) {
                return '';
            }
        };

        const markDirty = (behavior) => {
            const state = getBehaviorState(behavior);
            state.dirty = true;
        };

        return {
            applyToBehavior,
            reapply,
            tick,
            restoreOriginalMaterials,
            getMaterialGeneration: (behavior) => getBehaviorState(behavior).materialGeneration || 0,
            setOverride,
            refreshSettings,
            chooseMaterialClass,
            markDirty,
            isDirty: (behavior) => getBehaviorState(behavior).dirty === true,
            getStateName: (behavior) => getBehaviorState(behavior).state,
            getError: (behavior) => getBehaviorState(behavior).error,
            getRetryCount: (behavior) => getBehaviorState(behavior).retryCount,
            getMeshCount: (behavior) => getBehaviorState(behavior).meshesCount,
            getAOUvAliasCount: (behavior) => getBehaviorState(behavior).aoUvAliased || 0,
            listMeshNames: (object) => listNames(object, meshNamesOf),
            listMaterialNames: (object) => listNames(object, materialNamesOf),
            getMaterialCount: (behavior) => getBehaviorState(behavior).materialsCount,
            getShaderInjectors: (behavior) => {
                const st = getBehaviorState(behavior);
                const mat = st.targetMaterials && st.targetMaterials[0];
                if (!mat || !gdjs.__m3dShaderChain) return [];
                return gdjs.__m3dShaderChain.injectedIds(mat);
            },
            hasShaderInjector: (behavior, id) => {
                const st = getBehaviorState(behavior);
                const mat = st.targetMaterials && st.targetMaterials[0];
                if (!mat || !gdjs.__m3dShaderChain) return false;
                return gdjs.__m3dShaderChain.hasInjector(mat, String(id));
            },
            getMaterialClassName: (behavior) => {
                const st = getBehaviorState(behavior);
                const mat = st.targetMaterials && st.targetMaterials[0];
                if (!mat) return '';
                if (mat.isMeshPhysicalMaterial) return 'Physical';
                if (mat.isMeshStandardMaterial) return 'Standard';
                if (mat.isMeshBasicMaterial) return 'Basic';
                return mat.type || '';
            },
            getAnisotropicFiltering: (behavior) => {
                const numericOverride = readOverride(behavior, 'TextureAnisotropy');
                if (numericOverride !== undefined) return String(numericOverride);
                const ov = readOverride(behavior, 'AnisotropicFiltering');
                if (ov !== undefined) return String(ov);
                return getString(behavior, 'AnisotropicFiltering', '16x');
            },
            getTextureAnisotropy: (behavior) => {
                const state = getBehaviorState(behavior);
                if (state && state.root && gdjs.__materialController3D) {
                    return gdjs.__materialController3D.getObjectAnisotropy(state.root);
                }
                if (state && state.targetMaterials && state.targetMaterials[0] && gdjs.__materialController3D) {
                    const mat = state.targetMaterials[0];
                    const slots = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap'];
                    for (const s of slots) {
                        const t = mat[s];
                        if (t && typeof t.anisotropy === 'number') return t.anisotropy;
                    }
                }
                const raw = readOverride(behavior, 'AnisotropicFiltering') !== undefined
                    ? readOverride(behavior, 'AnisotropicFiltering')
                    : (readOverride(behavior, 'TextureAnisotropy') !== undefined
                        ? readOverride(behavior, 'TextureAnisotropy')
                        : getString(behavior, 'AnisotropicFiltering', '16x'));
                return gdjs.__materialController3D ? (gdjs.__materialController3D.resolveAnisotropy(raw, null) || 1) : 1;
            },
            presets: MATERIAL_PRESETS,
            getPreset: (behavior) => {
                const ov = readOverride(behavior, 'Preset');
                if (ov !== undefined) return String(ov);
                return getString(behavior, 'Preset', 'Custom');
            },
            getBehaviorState,
            getRootObject3D,
            collectMeshRecords,
            applyMaterialSettings,
            applyMeshFlags,
            carryAuthoredFields,
            resolveTargets,
            parseColor,
            meshNamesOf,
            materialNamesOf,
            readOverride,
            getBoolean,
            getNumber,
            getString
        };
    };

    if (!gdjs.__material3DCore) {
        gdjs.__material3DCore = initCore();
    }
    if (!gdjs.__material3D) {
        gdjs.__material3D = gdjs.__material3DCore;
    }
}
