// TextureMaps3D.runtime.js — loose texture map contributor for Material 3D Core.
// Allows binding or swapping Albedo, Normal, Roughness, Metalness, AO, and Emissive maps.
// Does NOT declare or fight over anisotropic filtering — Core is the single authority.

if (typeof THREE !== 'undefined' && !gdjs.__textureMaps3D) {
    gdjs.__textureMaps3D = (function() {
        const clamp = (val, min, max) => Math.max(min, Math.min(max, val));
        const finite = (val, def) => (Number.isFinite(Number(val)) ? Number(val) : def);

        const TEXTURE_SLOTS = [
            { key: 'albedo', property: 'AlbedoMap', target: 'map' },
            { key: 'normal', property: 'NormalMap', target: 'normalMap' },
            { key: 'roughness', property: 'RoughnessMap', target: 'roughnessMap' },
            { key: 'metalness', property: 'MetalnessMap', target: 'metalnessMap' },
            { key: 'ao', property: 'AOMap', target: 'aoMap' },
            { key: 'emissive', property: 'EmissiveMap', target: 'emissiveMap' }
        ];

        function rootOf(object) {
            if (!object || typeof object.get3DRendererObject !== 'function') return null;
            try { return object.get3DRendererObject() || null; } catch (e) { return null; }
        }

        function readOverride(behavior, name) {
            const st = behavior.__textureMaps3DState;
            if (!st || !st.overrides) return undefined;
            return Object.prototype.hasOwnProperty.call(st.overrides, name) ? st.overrides[name] : undefined;
        }

        function getString(behavior, name, def) {
            const o = readOverride(behavior, name);
            if (o !== undefined) return String(o);
            const g = behavior['_get' + name];
            if (typeof g !== 'function') return def;
            const v = g.call(behavior);
            return v !== undefined && v !== null ? String(v) : def;
        }

        function getNumber(behavior, name, def) {
            const o = readOverride(behavior, name);
            if (o !== undefined) return finite(o, def);
            const g = behavior['_get' + name];
            if (typeof g !== 'function') return def;
            return finite(g.call(behavior), def);
        }

        function stateOf(behavior) {
            if (!behavior.__textureMaps3DState) {
                behavior.__textureMaps3DState = {
                    state: 'Uninitialized',
                    error: '',
                    contributor: null,
                    root: null,
                    overrides: {},
                    ownedTextures: new Map(),
                    aoUvAliased: 0
                };
            }
            return behavior.__textureMaps3DState;
        }

        function ensureAOUv(geometry, state) {
            if (!geometry || typeof THREE === 'undefined' || !THREE.BufferAttribute) return;
            if (geometry.attributes.uv1) return;
            if (geometry.attributes.uv) {
                geometry.attributes.uv1 = geometry.attributes.uv;
                state.aoUvAliased++;
            }
        }

        function loadTexture(game, resourceName, slotKey, filterMode, state, usedKeys) {
            const resName = String(resourceName || '').trim();
            if (!resName) return null;

            const cacheKey = `${resName}|${slotKey}|${filterMode}`;
            const cached = state.ownedTextures.get(cacheKey);
            if (cached) {
                usedKeys.add(cacheKey);
                return cached;
            }

            const imageManager = game && typeof game.getImageManager === 'function' ? game.getImageManager() : null;
            if (!imageManager || typeof imageManager.getThreeTexture !== 'function') return null;

            let texture = null;
            try {
                const shared = imageManager.getThreeTexture(resName);
                if (shared) texture = shared.clone();
            } catch(e) {
                return null;
            }
            if (!texture) return null;

            texture.wrapS = THREE.RepeatWrapping;
            texture.wrapT = THREE.RepeatWrapping;

            const isColor = slotKey === 'albedo' || slotKey === 'emissive';
            texture.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;

            if (filterMode === 'Nearest') {
                texture.magFilter = THREE.NearestFilter;
                texture.minFilter = THREE.NearestFilter;
                texture.generateMipmaps = false;
            } else if (filterMode === 'Linear') {
                texture.magFilter = THREE.LinearFilter;
                texture.minFilter = THREE.LinearMipmapLinearFilter;
            }

            texture.needsUpdate = true;
            state.ownedTextures.set(cacheKey, texture);
            usedKeys.add(cacheKey);
            return texture;
        }

        function matchesTarget(behavior, mat, context) {
            if (!behavior) return true;
            const mode = getString(behavior, 'TargetMode', 'All materials');
            if (mode === 'All materials') return true;
            if (mode === 'First material') {
                return context && context.slot !== undefined ? context.slot === 0 : true;
            }
            if (mode === 'Material index') {
                const idx = getNumber(behavior, 'MaterialIndex', 0);
                return context && context.slot !== undefined ? context.slot === idx : true;
            }
            if (mode === 'Material name') {
                const name = getString(behavior, 'MaterialName', '');
                return mat && mat.name === name;
            }
            if (mode === 'Mesh name') {
                const meshName = getString(behavior, 'MeshName', '');
                return context && context.mesh && context.mesh.name === meshName;
            }
            return true;
        }

        function applyToMaterial(mat, behavior, game, state, context) {
            if (!mat) return;
            if (!matchesTarget(behavior, mat, context)) return;

            const filterMode = getString(behavior, 'TextureFiltering', 'Keep Original');
            const normalScale = getNumber(behavior, 'NormalScale', 1);
            const aoIntensity = getNumber(behavior, 'AOIntensity', 1);

            const usedKeys = new Set();
            const resolved = {};
            for (const slot of TEXTURE_SLOTS) {
                const res = getString(behavior, slot.property, '');
                resolved[slot.target] = loadTexture(game, res, slot.key, filterMode, state, usedKeys);
            }

            const base = mat.__m3dBaseMaps || {};
            for (const slot of TEXTURE_SLOTS) {
                const ownMap = resolved[slot.target];
                if (ownMap) {
                    mat[slot.target] = ownMap;
                } else if (base[slot.target]) {
                    mat[slot.target] = base[slot.target];
                }
            }

            if (mat.normalMap && mat.normalScale && (readOverride(behavior, 'NormalScale') !== undefined || normalScale !== 1)) {
                mat.normalScale.set(normalScale, normalScale);
            }
            if (mat.aoMap && mat.aoMapIntensity !== undefined && (readOverride(behavior, 'AOIntensity') !== undefined || aoIntensity !== 1)) {
                mat.aoMapIntensity = aoIntensity;
            }

            if (mat.aoMap && context && context.mesh && context.mesh.geometry) {
                ensureAOUv(context.mesh.geometry, state);
            }

            // Clean up unused textures in this behavior's cache
            for (const [key, tex] of state.ownedTextures) {
                if (!usedKeys.has(key)) {
                    try { tex.dispose(); } catch(e) {}
                    state.ownedTextures.delete(key);
                }
            }

            mat.needsUpdate = true;
        }

        function sync(behavior, object, game) {
            const state = stateOf(behavior);
            const root = rootOf(object);

            if (!root || !gdjs.__materialController3D) {
                state.state = 'WaitingForCore';
                state.error = root ? 'Material 3D controller is not loaded.' : 'No 3D renderer available.';
                return false;
            }

            state.root = root;
            if (!state.contributor) {
                state.contributor = {
                    id: 'texture-maps',
                    order: 150,
                    attach: function(mat, context) {
                        applyToMaterial(mat, behavior, game, state, context);
                    },
                    updateUniforms: function(mat, context) {
                        applyToMaterial(mat, behavior, game, state, context);
                    },
                    detach: function(mat, context) {
                        if (!mat) return;
                        const base = mat.__m3dBaseMaps || {};
                        for (const slot of TEXTURE_SLOTS) {
                            if (base[slot.target] !== undefined) {
                                mat[slot.target] = base[slot.target];
                            }
                        }
                        mat.needsUpdate = true;
                    },
                    dispose: function() {
                        for (const tex of state.ownedTextures.values()) {
                            try { tex.dispose(); } catch(e) {}
                        }
                        state.ownedTextures.clear();
                    }
                };
                const instanceKey = behavior.__textureMaps3DInstanceKey ||
                    (behavior.__textureMaps3DInstanceKey = 'texture-maps:' + Math.random().toString(36).slice(2, 8));
                gdjs.__materialController3D.registerContributor(root, instanceKey, state.contributor);
            }

            const targets = gdjs.__materialController3D.getTargets(root);
            for (const t of targets) {
                if (t.material) {
                    applyToMaterial(t.material, behavior, game, state, { mesh: t.mesh, slot: t.slot });
                }
            }

            state.state = 'Ready';
            state.error = '';
            return true;
        }

        function setOverride(behavior, name, value, object, game) {
            const st = stateOf(behavior);
            st.overrides[name] = value;
            sync(behavior, object, game);
        }

        return {
            sync,
            stateOf,
            setOverride,
            getString,
            getNumber
        };
    })();
}
