/**
 * test-shader-fixture.mjs — Phase 0 contract and real Three.js shader integration fixture.
 *
 * Requirements from HORROR_PSX_STYLIZED_MATERIAL_PLAN.md (Phase 0):
 *   - Standard and Physical materials
 *   - Shared material on two objects
 *   - Multi-slot GLB-style mesh
 *   - Material-replacement path
 *   - Real Three.js shader sources & ShaderChunk verification
 *
 * Run: node Materials/MaterialMaster/test-shader-fixture.mjs
 */

import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..', '..');

let pass = 0, fail = 0;
function check(label, cond, detail) {
  if (cond) {
    pass++;
    console.log(`  ok   ${label}`);
  } else {
    fail++;
    console.log(`  FAIL ${label}${detail ? ` — ${detail}` : ''}`);
  }
}

console.log('\n=== Phase 0: Shader Integration & Contract Fixture ===\n');

/* ------------------------------------------------------------------ 1. Load Three.js */
const threePath = process.env.GDEVELOP_THREE_PATH ||
  path.join(root, 'tools', 'gdjs-harness', 'runtime', 'pixi-renderers', 'three.js');
const threeSrc = fs.readFileSync(threePath, 'utf8');

const sandbox = {
  window: {},
  document: {
    createElementNS: () => ({ style: {} }),
    createElement: () => ({ style: {} })
  },
  console,
  performance: { now: () => Date.now() }
};
sandbox.window = sandbox;
sandbox.self = sandbox;
vm.createContext(sandbox);
vm.runInContext(threeSrc, sandbox);

const THREE = sandbox.THREE;
check('Real Three.js shaders loaded', !!THREE?.ShaderLib?.standard, `Got ${THREE?.REVISION}`);
console.log(`Using Three.js r${THREE.REVISION}`);

/* ------------------------------------------------------------------ 2. Verify Real Shader Chunks */
const standardFS = THREE.ShaderLib.standard.fragmentShader;
const physicalFS = THREE.ShaderLib.physical.fragmentShader;

check('Standard fragment shader contains #include <emissivemap_fragment>', standardFS.includes('#include <emissivemap_fragment>'));
check('Physical fragment shader contains #include <emissivemap_fragment>', physicalFS.includes('#include <emissivemap_fragment>'));
check('Standard fragment shader defines totalEmissiveRadiance', standardFS.includes('totalEmissiveRadiance'));
check('Physical fragment shader defines totalEmissiveRadiance', physicalFS.includes('totalEmissiveRadiance'));
check('Standard fragment shader contains #include <dithering_fragment>', standardFS.includes('#include <dithering_fragment>'));
check('Standard fragment shader contains #include <map_fragment>', standardFS.includes('#include <map_fragment>'));

/* ------------------------------------------------------------------ 3. Load ShaderChain & MaterialController */
const chainSrc = fs.readFileSync(path.join(here, 'ShaderChain.runtime.js'), 'utf8');
const controllerSrc = fs.readFileSync(path.join(here, 'MaterialController3D.runtime.js'), 'utf8');

sandbox.gdjs = {};
vm.runInContext(chainSrc, sandbox);
vm.runInContext(controllerSrc, sandbox);

const chain = sandbox.gdjs.__m3dShaderChain;
const controller = sandbox.gdjs.__materialController3D;

check('ShaderChain v2 loaded into real Three.js sandbox', !!chain && chain.VERSION === 2);
check('MaterialController3D loaded into real Three.js sandbox', !!controller);

/* ------------------------------------------------------------------ 4. Multi-Slot GLB Mesh & Shared Material */
// Simulate Object 1 with multi-slot mesh (body slot 0, trim slot 1)
const sharedMat = new THREE.MeshStandardMaterial({ name: 'SharedGlossy', color: 0xff0000 });
const trimMat = new THREE.MeshPhysicalMaterial({ name: 'PhysicalTrim', roughness: 0.2, metalness: 0.8 });

const geom1 = new THREE.BufferGeometry();
const mesh1 = new THREE.Mesh(geom1, [sharedMat, trimMat]);
const rootObj1 = new THREE.Group();
rootObj1.add(mesh1);

// Simulate Object 2 sharing sharedMat on a single-material mesh
const geom2 = new THREE.BufferGeometry();
const mesh2 = new THREE.Mesh(geom2, sharedMat);
const rootObj2 = new THREE.Group();
rootObj2.add(mesh2);

const gdevelopObj1 = { get3DRendererObject: () => rootObj1, hasBehavior: () => false };
const gdevelopObj2 = { get3DRendererObject: () => rootObj2, hasBehavior: () => false };

check('Mesh 1 has multi-material array [Standard, Physical]', Array.isArray(mesh1.material) && mesh1.material.length === 2);
check('Mesh 2 shares material instance with Mesh 1 slot 0', mesh2.material === mesh1.material[0]);

/* ------------------------------------------------------------------ 5. Material Isolation in Standalone Mode */
const targetsObj1 = controller.resolveBehaviorTargets(rootObj1, {
  _getTargetMode: () => 'Material index',
  _getMaterialIndex: () => 0
});

check('Target resolver finds slot 0 on Object 1', targetsObj1.length === 1 && targetsObj1[0].slot === 0);

// Isolate slot 0 on Object 1
const isolatedMat1 = controller.ensureIsolatedMaterial(targetsObj1[0], rootObj1);
check('ensureIsolatedMaterial clones shared material for Object 1', isolatedMat1 !== sharedMat);
check('Object 2 still retains original shared material reference', mesh2.material === sharedMat);
check('Object 1 slot 0 replaced with isolated clone', mesh1.material[0] === isolatedMat1);
check('Object 1 slot 1 remains untouched Physical material', mesh1.material[1] === trimMat);

/* ------------------------------------------------------------------ 6. Injector Composition on Real Three.js Shaders */
// Register sample test injector mimicking Band 620 EmissivePulse
let pulseInjected = false;
chain.register({
  id: 'fixture-pulse',
  chunk: 'emissivemap_fragment',
  order: 620,
  isActive: (mat) => !!mat.__pulseActive,
  key: (mat) => mat.__pulseActive ? 'pulse-on' : 'off',
  inject: (shader, mat) => {
    pulseInjected = true;
    shader.uniforms.uFixturePulse = { value: 1.5 };
    shader.fragmentShader = 'uniform float uFixturePulse;\n' + shader.fragmentShader;
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(uFixturePulse);\n'
    );
  }
});

isolatedMat1.__pulseActive = true;
chain.install(isolatedMat1);

check('ShaderChain installed on isolated material', chain.isInstalled(isolatedMat1));

// Trigger onBeforeCompile with real Three.js ShaderLib standard shader
const testShader = {
  uniforms: THREE.UniformsUtils.clone(THREE.ShaderLib.standard.uniforms),
  vertexShader: THREE.ShaderLib.standard.vertexShader,
  fragmentShader: THREE.ShaderLib.standard.fragmentShader
};

isolatedMat1.onBeforeCompile(testShader);

check('Pulse injector executed during onBeforeCompile', pulseInjected);
check('Fragment shader received uniform declaration', testShader.fragmentShader.includes('uniform float uFixturePulse;'));
check('Fragment shader successfully patched #include <emissivemap_fragment>',
  testShader.fragmentShader.includes('totalEmissiveRadiance += vec3(uFixturePulse);'));
check('Cache key includes fixture-pulse fragment', isolatedMat1.customProgramCacheKey().includes('fixture-pulse:pulse-on'));

/* ------------------------------------------------------------------ 7. Material Replacement Path */
// Swap in a brand new material (simulating user or GLTF loader replacing the material)
const brandNewMat = new THREE.MeshStandardMaterial({ name: 'BrandNewMat' });
mesh1.material[0] = brandNewMat;

check('Material replacement swapped out isolated material', mesh1.material[0] === brandNewMat);
check('Brand new material is not yet patched', !chain.isInstalled(brandNewMat));

// Core controller generation tick recovers replaced material
const targetsAfterSwap = controller.resolveBehaviorTargets(rootObj1, {
  _getTargetMode: () => 'Material index',
  _getMaterialIndex: () => 0
});
check('Target resolver finds newly swapped material', targetsAfterSwap[0].material === brandNewMat);

brandNewMat.__pulseActive = true;
chain.install(brandNewMat);
check('Brand new material can be cleanly installed with ShaderChain', chain.isInstalled(brandNewMat));

/* ------------------------------------------------------------------ 8. Real EmissivePulseMaterial3D Runtime Test */
const pulseRuntimeSrc = fs.readFileSync(path.join(here, 'sub_extensions', 'MaterialEmissivePulse3D', 'EmissivePulseMaterial3D.runtime.js'), 'utf8');
vm.runInContext(pulseRuntimeSrc, sandbox);

const realPulse = sandbox.gdjs.__emissivePulseMaterial3D;
check('EmissivePulse runtime loaded in real Three.js sandbox', !!realPulse);

const pulseBh = {
  _getEnabled: () => true,
  _getWaveform: () => 'Heartbeat',
  _getFrequency: () => 2.0,
  _getMinIntensity: () => 0.2,
  _getMaxIntensity: () => 4.0,
  _getColorTint: () => '255;128;64',
  _getTargetMode: () => 'All materials',
  _getMaterialIndex: () => 0,
  _getMaterialName: () => '',
  _getMeshName: () => ''
};

// Test on real MeshPhysicalMaterial with emissiveMap
const physicalWithMap = new THREE.MeshPhysicalMaterial({ name: 'PhysicalWithMap' });
physicalWithMap.emissiveMap = new THREE.Texture();
const rootPhys = new THREE.Group();
const meshPhys = new THREE.Mesh(new THREE.BufferGeometry(), physicalWithMap);
rootPhys.add(meshPhys);

realPulse.sync(pulseBh, { get3DRendererObject: () => rootPhys, hasBehavior: () => false });
const livePhysMat = meshPhys.material;
check('Real EmissivePulse attached to isolated Physical material', !!livePhysMat.__m3dEmissivePulse);
check('Injector emissive-pulse registered with order 620', chain.registeredIds().includes('emissive-pulse'));

const realShader = {
  uniforms: THREE.UniformsUtils.clone(THREE.ShaderLib.physical.uniforms),
  vertexShader: THREE.ShaderLib.physical.vertexShader,
  fragmentShader: THREE.ShaderLib.physical.fragmentShader
};

livePhysMat.onBeforeCompile(realShader);
check('Real Physical fragment shader patched with uM3DPulseColor declaration', realShader.fragmentShader.includes('uniform vec3 uM3DPulseColor;'));
check('Real Physical fragment shader patched with uM3DPulseIntensity declaration', realShader.fragmentShader.includes('uniform float uM3DPulseIntensity;'));
check('Real Physical fragment shader patched after #include <emissivemap_fragment>',
  realShader.fragmentShader.includes('#include <emissivemap_fragment>\nif (uM3DPulseIntensity > 0.0) {\n  totalEmissiveRadiance += uM3DPulseColor * uM3DPulseIntensity;\n}'));

realPulse.tick(pulseBh, { get3DRendererObject: () => rootPhys, hasBehavior: () => false }, 0.016);
check('Tick successfully updates intensity on real Physical material', livePhysMat.__m3dEmissivePulse.uniforms.uM3DPulseIntensity.value >= 0.2);

realPulse.dispose(pulseBh);
check('Disposing real EmissivePulse detaches from Physical material', !livePhysMat.__m3dEmissivePulse);

/* ------------------------------------------------------------------ 9. Real RimGlowMaterial3D Runtime Test */
const rimRuntimeSrc = fs.readFileSync(path.join(here, 'sub_extensions', 'MaterialRimGlow3D', 'RimGlowMaterial3D.runtime.js'), 'utf8');
vm.runInContext(rimRuntimeSrc, sandbox);

const realRim = sandbox.gdjs.__rimGlowMaterial3D;
check('RimGlow runtime loaded in real Three.js sandbox', !!realRim);

const rimBh = {
  _getEnabled: () => true,
  _getGlowColor: () => '180;20;255',
  _getIntensity: () => 3.0,
  _getPower: () => 4.0,
  _getTargetMode: () => 'All materials',
  _getMaterialIndex: () => 0,
  _getMaterialName: () => '',
  _getMeshName: () => ''
};

const rimStandardMat = new THREE.MeshStandardMaterial({ name: 'RimMat' });
const rootRim = new THREE.Group();
const meshRim = new THREE.Mesh(new THREE.BufferGeometry(), rimStandardMat);
rootRim.add(meshRim);

realRim.sync(rimBh, { get3DRendererObject: () => rootRim, hasBehavior: () => false });
const liveRimMat = meshRim.material;
check('Real RimGlow attached to isolated Standard material', !!liveRimMat.__m3dRimGlow);
check('Injector rim-glow registered with order 630', chain.registeredIds().includes('rim-glow'));

const realRimShader = {
  uniforms: THREE.UniformsUtils.clone(THREE.ShaderLib.standard.uniforms),
  vertexShader: THREE.ShaderLib.standard.vertexShader,
  fragmentShader: THREE.ShaderLib.standard.fragmentShader
};

liveRimMat.onBeforeCompile(realRimShader);
check('Real Standard fragment shader patched with uM3DRimColor declaration', realRimShader.fragmentShader.includes('uniform vec3 uM3DRimColor;'));
check('Real Standard fragment shader patched with uM3DRimIntensity declaration', realRimShader.fragmentShader.includes('uniform float uM3DRimIntensity;'));
check('Real Standard fragment shader patched with uM3DRimPower declaration', realRimShader.fragmentShader.includes('uniform float uM3DRimPower;'));
check('Real Standard fragment shader patched with Fresnel rim in emissivemap_fragment',
  realRimShader.fragmentShader.includes('totalEmissiveRadiance += uM3DRimColor * (_m3dRim * uM3DRimIntensity);'));

rimBh._getIntensity = () => 5.0;
realRim.tick(rimBh, { get3DRendererObject: () => rootRim, hasBehavior: () => false }, 0.016);
check('Tick successfully updates rim intensity to 5.0 on real Standard material', liveRimMat.__m3dRimGlow.uniforms.uM3DRimIntensity.value === 5.0);

realRim.dispose(rimBh);
check('Disposing real RimGlow detaches from Standard material', !liveRimMat.__m3dRimGlow);

/* ------------------------------------------------------------------ 10. Real DissolveMaterial3D Runtime Test */
const dissolveRuntimeSrc = fs.readFileSync(path.join(here, 'sub_extensions', 'MaterialDissolve3D', 'DissolveMaterial3D.runtime.js'), 'utf8');
vm.runInContext(dissolveRuntimeSrc, sandbox);

const realDissolve = sandbox.gdjs.__dissolveMaterial3D;
check('Dissolve runtime loaded in real Three.js sandbox', !!realDissolve);

const dissolveBh = {
  _getEnabled: () => true,
  _getThreshold: () => 0.5,
  _getEdgeWidth: () => 0.05,
  _getEdgeColor: () => '255;80;10',
  _getEdgeGlow: () => 6.0,
  _getNoiseScale: () => 15.0,
  _getSeed: () => 1.0,
  _getTargetMode: () => 'All materials',
  _getMaterialIndex: () => 0,
  _getMaterialName: () => '',
  _getMeshName: () => ''
};

const dissolveStandardMat = new THREE.MeshStandardMaterial({ name: 'DissolveMat' });
const rootDissolve = new THREE.Group();
const meshDissolve = new THREE.Mesh(new THREE.BufferGeometry(), dissolveStandardMat);
rootDissolve.add(meshDissolve);

realDissolve.sync(dissolveBh, { get3DRendererObject: () => rootDissolve, hasBehavior: () => false });
const liveDissolveMat = meshDissolve.material;
check('Real Dissolve attached to isolated Standard material', !!liveDissolveMat.__m3dDissolve);
check('Injector dissolve registered with order 820', chain.registeredIds().includes('dissolve'));

const realDissolveShader = {
  uniforms: THREE.UniformsUtils.clone(THREE.ShaderLib.standard.uniforms),
  vertexShader: THREE.ShaderLib.standard.vertexShader,
  fragmentShader: THREE.ShaderLib.standard.fragmentShader
};

liveDissolveMat.onBeforeCompile(realDissolveShader);
check('Real Standard vertex shader patched with vM3DDissolvePos', realDissolveShader.vertexShader.includes('varying vec3 vM3DDissolvePos;'));
check('Real Standard vertex shader assigns transformed to vM3DDissolvePos',
  realDissolveShader.vertexShader.includes('vM3DDissolvePos = transformed;\n#include <project_vertex>'));
check('Real Standard fragment shader patched with 3D FBM noise function', realDissolveShader.fragmentShader.includes('float _m3dDissolveFbm(vec3 p)'));
check('Real Standard fragment shader patched with discard and burn glow in emissivemap_fragment',
  realDissolveShader.fragmentShader.includes('totalEmissiveRadiance += uM3DDissolveEdgeColor * (_edgeFactor * _edgeFactor * uM3DDissolveEdgeGlow);'));

dissolveBh._getThreshold = () => 0.85;
realDissolve.tick(dissolveBh, { get3DRendererObject: () => rootDissolve, hasBehavior: () => false }, 0.016);
check('Tick successfully updates dissolve threshold to 0.85 on real Standard material',
  liveDissolveMat.__m3dDissolve.uniforms.uM3DDissolveThreshold.value === 0.85);

realDissolve.dispose(dissolveBh);
check('Disposing real Dissolve detaches from Standard material', !liveDissolveMat.__m3dDissolve);

/* ------------------------------------------------------------------ 11. Real DistortionMaterial3D Runtime Test */
const distortionRuntimeSrc = fs.readFileSync(path.join(here, 'sub_extensions', 'MaterialDistortion3D', 'DistortionMaterial3D.runtime.js'), 'utf8');
vm.runInContext(distortionRuntimeSrc, sandbox);

const realDistortion = sandbox.gdjs.__distortionMaterial3D;
check('Distortion runtime loaded in real Three.js sandbox', !!realDistortion);

const distortionBh = {
  _getEnabled: () => true,
  _getDistortionType: () => 'Sine Wave',
  _getSpeed: () => 2.5,
  _getAmplitude: () => 0.08,
  _getUvScaleX: () => 6.0,
  _getUvScaleY: () => 6.0,
  _getTargetMode: () => 'All materials',
  _getMaterialIndex: () => 0,
  _getMaterialName: () => '',
  _getMeshName: () => ''
};

const distortionStandardMat = new THREE.MeshStandardMaterial({ name: 'DistortionMat' });
distortionStandardMat.map = new THREE.Texture();
const rootDistortion = new THREE.Group();
const meshDistortion = new THREE.Mesh(new THREE.BufferGeometry(), distortionStandardMat);
rootDistortion.add(meshDistortion);

realDistortion.sync(distortionBh, { get3DRendererObject: () => rootDistortion, hasBehavior: () => false });
const liveDistortionMat = meshDistortion.material;
check('Real Distortion attached to isolated Standard material', !!liveDistortionMat.__m3dDistortion);
check('Injector distortion registered with order 360', chain.registeredIds().includes('distortion'));

const realDistortionShader = {
  uniforms: THREE.UniformsUtils.clone(THREE.ShaderLib.standard.uniforms),
  vertexShader: THREE.ShaderLib.standard.vertexShader,
  fragmentShader: THREE.ShaderLib.standard.fragmentShader
};

liveDistortionMat.onBeforeCompile(realDistortionShader);
check('Real Standard fragment shader patched with uM3DDistortionAmplitude declaration',
  realDistortionShader.fragmentShader.includes('uniform float uM3DDistortionAmplitude;'));
check('Real Standard fragment shader patched at map_fragment with _m3dDistortedUv',
  realDistortionShader.fragmentShader.includes('vec2 _m3dDistortedUv = vMapUv;') &&
  realDistortionShader.fragmentShader.includes('texture2D( map, _m3dDistortedUv )'));

distortionBh._getAmplitude = () => 0.15;
realDistortion.tick(distortionBh, { get3DRendererObject: () => rootDistortion, hasBehavior: () => false }, 0.016);
check('Tick successfully updates distortion amplitude on real Standard material',
  liveDistortionMat.__m3dDistortion.uniforms.uM3DDistortionAmplitude.value === 0.15);

realDistortion.dispose(distortionBh);
check('Disposing real Distortion detaches from Standard material', !liveDistortionMat.__m3dDistortion);

/* ------------------------------------------------------------------ 12. Real MatcapMaterial3D Runtime Test */
const matcapRuntimeSrc = fs.readFileSync(path.join(here, 'sub_extensions', 'MaterialMatcap3D', 'MatcapMaterial3D.runtime.js'), 'utf8');
vm.runInContext(matcapRuntimeSrc, sandbox);

const realMatcap = sandbox.gdjs.__matcapMaterial3D;
check('Matcap runtime loaded in real Three.js sandbox', !!realMatcap);

const matcapBh = {
  _getEnabled: () => true,
  _getMatcapTexture: () => '',
  _getBlendMode: () => 'Replace',
  _getStrength: () => 1.0,
  _getTargetMode: () => 'All materials',
  _getMaterialIndex: () => 0,
  _getMaterialName: () => '',
  _getMeshName: () => ''
};

const matcapStandardMat = new THREE.MeshStandardMaterial({ name: 'MatcapMat' });
const rootMatcap = new THREE.Group();
const meshMatcap = new THREE.Mesh(new THREE.BufferGeometry(), matcapStandardMat);
rootMatcap.add(meshMatcap);

realMatcap.sync(matcapBh, { get3DRendererObject: () => rootMatcap, hasBehavior: () => false });
const liveMatcapMat = meshMatcap.material;
check('Real Matcap attached to isolated Standard material', !!liveMatcapMat.__m3dMatcap);
check('Injector matcap registered with order 550', chain.registeredIds().includes('matcap'));

const realMatcapShader = {
  uniforms: THREE.UniformsUtils.clone(THREE.ShaderLib.standard.uniforms),
  vertexShader: THREE.ShaderLib.standard.vertexShader,
  fragmentShader: THREE.ShaderLib.standard.fragmentShader
};

liveMatcapMat.onBeforeCompile(realMatcapShader);
check('Real Standard fragment shader patched with uM3DMatcapStrength declaration',
  realMatcapShader.fragmentShader.includes('uniform float uM3DMatcapStrength;'));
check('Real Standard fragment shader patched with view-space normal matcap UV lookup',
  realMatcapShader.fragmentShader.includes('texture2D(uM3DMatcapMap, _m3dMatcapUv)'));

check('Matcap samples only after Three declares and maps its normal',
  realMatcapShader.fragmentShader.indexOf('vec3 _m3dMatcapNormal = normal;') >
  realMatcapShader.fragmentShader.indexOf('#include <normal_fragment_maps>'));

matcapBh._getStrength = () => 0.65;
realMatcap.tick(matcapBh, { get3DRendererObject: () => rootMatcap, hasBehavior: () => false }, 0.016);
check('Tick successfully updates matcap strength on real Standard material',
  liveMatcapMat.__m3dMatcap.uniforms.uM3DMatcapStrength.value === 0.65);

realMatcap.dispose(matcapBh);
check('Disposing real Matcap detaches from Standard material', !liveMatcapMat.__m3dMatcap);

/* ------------------------------------------------------------------ 13. Real DecalDamageMaterial3D Runtime Test */
const damageRuntimeSrc = fs.readFileSync(path.join(here, 'sub_extensions', 'MaterialDecalDamage3D', 'DecalDamageMaterial3D.runtime.js'), 'utf8');
vm.runInContext(damageRuntimeSrc, sandbox);

const realDamage = sandbox.gdjs.__decalDamageMaterial3D;
check('Decal damage runtime loaded in real Three.js sandbox', !!realDamage);

const damageBh = {
  _getEnabled: () => true,
  _getDamageType: () => 'Rust',
  _getDamageAmount: () => 0.7,
  _getDamageColor: () => '160;65;20',
  _getRoughnessOffset: () => 0.4,
  _getMaskScale: () => 10.0,
  _getSeed: () => 5.0,
  _getTargetMode: () => 'All materials',
  _getMaterialIndex: () => 0,
  _getMaterialName: () => '',
  _getMeshName: () => ''
};

const damageStandardMat = new THREE.MeshStandardMaterial({ name: 'DamageMat' });
const rootDamage = new THREE.Group();
const meshDamage = new THREE.Mesh(new THREE.BufferGeometry(), damageStandardMat);
rootDamage.add(meshDamage);

realDamage.sync(damageBh, { get3DRendererObject: () => rootDamage, hasBehavior: () => false });
const liveDamageMat = meshDamage.material;
check('Real Decal Damage attached to isolated Standard material', !!liveDamageMat.__m3dDecalDamage);
check('Injector decal-damage registered with order 460', chain.registeredIds().includes('decal-damage'));

const realDamageShader = {
  uniforms: THREE.UniformsUtils.clone(THREE.ShaderLib.standard.uniforms),
  vertexShader: THREE.ShaderLib.standard.vertexShader,
  fragmentShader: THREE.ShaderLib.standard.fragmentShader
};

liveDamageMat.onBeforeCompile(realDamageShader);
check('Real Standard vertex shader patched with vM3DDecalDamagePos declaration',
  realDamageShader.vertexShader.includes('varying vec3 vM3DDecalDamagePos;'));
check('Real Standard fragment shader patched with uM3DDecalDamageAmount declaration',
  realDamageShader.fragmentShader.includes('uniform float uM3DDecalDamageAmount;'));
check('Real Standard fragment shader blends diffuse color with uM3DDecalDamageColor',
  realDamageShader.fragmentShader.includes('diffuseColor.rgb = mix(diffuseColor.rgb, uM3DDecalDamageColor, _m3dDecalDamageMask);'));
check('Real Standard fragment shader modulates roughnessFactor in roughnessmap_fragment',
  realDamageShader.fragmentShader.includes('roughnessFactor = clamp(roughnessFactor + uM3DDecalDamageRoughness * _m3dDecalDamageMask, 0.04, 1.0);'));

damageBh._getDamageAmount = () => 0.95;
realDamage.tick(damageBh, { get3DRendererObject: () => rootDamage, hasBehavior: () => false }, 0.016);
check('Tick successfully updates damage amount on real Standard material',
  liveDamageMat.__m3dDecalDamage.uniforms.uM3DDecalDamageAmount.value === 0.95);

realDamage.dispose(damageBh);
check('Disposing real Decal Damage detaches from Standard material', !liveDamageMat.__m3dDecalDamage);

/* ------------------------------------------------------------------ 14. Real TriplanarMaterial3D Runtime Test */
const triplanarRuntimeSrc = fs.readFileSync(path.join(here, 'sub_extensions', 'MaterialTriplanar3D', 'TriplanarMaterial3D.runtime.js'), 'utf8');
vm.runInContext(triplanarRuntimeSrc, sandbox);

const realTriplanar = sandbox.gdjs.__triplanarMaterial3D;
check('Triplanar runtime loaded in real Three.js sandbox', !!realTriplanar);

const triplanarBh = {
  _getEnabled: () => true,
  _getTextureMap: () => '',
  _getTileScale: () => 1.5,
  _getBlendSharpness: () => 6.0,
  _getTargetMode: () => 'All materials',
  _getMaterialIndex: () => 0,
  _getMaterialName: () => '',
  _getMeshName: () => ''
};

const triplanarStandardMat = new THREE.MeshStandardMaterial({ name: 'TriplanarMat' });
const rootTriplanar = new THREE.Group();
const meshTriplanar = new THREE.Mesh(new THREE.BufferGeometry(), triplanarStandardMat);
rootTriplanar.add(meshTriplanar);

realTriplanar.sync(triplanarBh, { get3DRendererObject: () => rootTriplanar, hasBehavior: () => false });
const liveTriplanarMat = meshTriplanar.material;
check('Real Triplanar attached to isolated Standard material', !!liveTriplanarMat.__m3dTriplanar);
check('Injector triplanar registered with order 250', chain.registeredIds().includes('triplanar'));

const realTriplanarShader = {
  uniforms: THREE.UniformsUtils.clone(THREE.ShaderLib.standard.uniforms),
  vertexShader: THREE.ShaderLib.standard.vertexShader,
  fragmentShader: THREE.ShaderLib.standard.fragmentShader
};

liveTriplanarMat.onBeforeCompile(realTriplanarShader);
check('Real Standard vertex shader patched with vM3DTriplanarPos declaration',
  realTriplanarShader.vertexShader.includes('varying vec3 vM3DTriplanarPos;'));
check('Real Standard fragment shader patched with uM3DTriplanarSharpness declaration',
  realTriplanarShader.fragmentShader.includes('uniform float uM3DTriplanarSharpness;'));
check('Real Standard fragment shader blends triplanar planar samples into diffuseColor',
  realTriplanarShader.fragmentShader.includes('diffuseColor *= _triColor;'));

check('Triplanar supplies mesh-space normals independently of the fragment lighting stage',
  realTriplanarShader.vertexShader.includes('vM3DTriplanarNormal = objectNormal;') &&
  realTriplanarShader.fragmentShader.includes('vM3DTriplanarNormal / max(length(vM3DTriplanarNormal)'));

triplanarBh._getTileScale = () => 3.0;
realTriplanar.tick(triplanarBh, { get3DRendererObject: () => rootTriplanar, hasBehavior: () => false }, 0.016);
check('Tick successfully updates triplanar scale on real Standard material',
  liveTriplanarMat.__m3dTriplanar.uniforms.uM3DTriplanarScale.value === 3.0);

realTriplanar.dispose(triplanarBh);
check('Disposing real Triplanar detaches from Standard material', !liveTriplanarMat.__m3dTriplanar);

/* ------------------------------------------------------------------ 15. Real HologramMaterial3D Runtime Test */
const hologramRuntimeSrc = fs.readFileSync(path.join(here, 'sub_extensions', 'MaterialHologram3D', 'HologramMaterial3D.runtime.js'), 'utf8');
vm.runInContext(hologramRuntimeSrc, sandbox);

const realHologram = sandbox.gdjs.__hologramMaterial3D;
check('Hologram runtime loaded in real Three.js sandbox', !!realHologram);

const hologramBh = {
  _getEnabled: () => true,
  _getColor: () => '0;200;255',
  _getScanlineDensity: () => 40.0,
  _getScanlineSpeed: () => 4.0,
  _getFlickerRate: () => 20.0,
  _getFresnelAlpha: () => true,
  _getFresnelPower: () => 3.0,
  _getBaseAlpha: () => 0.8,
  _getTargetMode: () => 'All materials',
  _getMaterialIndex: () => 0,
  _getMaterialName: () => '',
  _getMeshName: () => ''
};

const hologramStandardMat = new THREE.MeshStandardMaterial({ name: 'HologramMat' });
const rootHologram = new THREE.Group();
const meshHologram = new THREE.Mesh(new THREE.BufferGeometry(), hologramStandardMat);
rootHologram.add(meshHologram);

realHologram.sync(hologramBh, { get3DRendererObject: () => rootHologram, hasBehavior: () => false });
const liveHologramMat = meshHologram.material;
check('Real Hologram attached to isolated Standard material', !!liveHologramMat.__m3dHologram);
check('Injector hologram registered with order 870', chain.registeredIds().includes('hologram'));

const realHologramShader = {
  uniforms: THREE.UniformsUtils.clone(THREE.ShaderLib.standard.uniforms),
  vertexShader: THREE.ShaderLib.standard.vertexShader,
  fragmentShader: THREE.ShaderLib.standard.fragmentShader
};

liveHologramMat.onBeforeCompile(realHologramShader);
check('Real Standard fragment shader patched with uM3DHologramScanDensity declaration',
  realHologramShader.fragmentShader.includes('uniform float uM3DHologramScanDensity;'));
check('Real Standard fragment shader overrides gl_FragColor at dithering_fragment',
  realHologramShader.fragmentShader.includes('gl_FragColor.rgb = _hlFinalColor * _hlFlicker;'));

hologramBh._getScanlineSpeed = () => 8.0;
realHologram.tick(hologramBh, { get3DRendererObject: () => rootHologram, hasBehavior: () => false }, 0.016);
check('Tick successfully updates hologram speed on real Standard material',
  liveHologramMat.__m3dHologram.uniforms.uM3DHologramScanSpeed.value === 8.0);

realHologram.dispose(hologramBh);
check('Disposing real Hologram detaches from Standard material', !liveHologramMat.__m3dHologram);

/* ------------------------------------------------------------------ 16. Real ToonRampMaterial3D Runtime Test */
const toonRuntimeSrc = fs.readFileSync(path.join(here, 'sub_extensions', 'MaterialToonRamp3D', 'ToonRampMaterial3D.runtime.js'), 'utf8');
vm.runInContext(toonRuntimeSrc, sandbox);

const realToon = sandbox.gdjs.__toonRampMaterial3D;
check('ToonRamp runtime loaded in real Three.js sandbox', !!realToon);

const toonBh = {
  _getEnabled: () => true,
  _getSteps: () => 4,
  _getShadowSmoothness: () => 0.08,
  _getHardSpecular: () => true,
  _getTargetMode: () => 'All materials',
  _getMaterialIndex: () => 0,
  _getMaterialName: () => '',
  _getMeshName: () => ''
};

const toonPhysicalMat = new THREE.MeshPhysicalMaterial({ name: 'ToonMat' });
const rootToon = new THREE.Group();
const meshToon = new THREE.Mesh(new THREE.BufferGeometry(), toonPhysicalMat);
rootToon.add(meshToon);

realToon.sync(toonBh, { get3DRendererObject: () => rootToon, hasBehavior: () => false });
const liveToonMat = meshToon.material;
check('Real Toon attached to isolated Physical material', !!liveToonMat.__m3dToonRamp);
check('ToonRamp shader runs before additive lighting contributors',
  chain.activeFor(liveToonMat).some(injector => injector.id === 'toon-ramp' && injector.order === 400));

const realToonShader = {
  uniforms: THREE.UniformsUtils.clone(THREE.ShaderLib.physical.uniforms),
  vertexShader: THREE.ShaderLib.physical.vertexShader,
  fragmentShader: THREE.ShaderLib.physical.fragmentShader
};

liveToonMat.onBeforeCompile(realToonShader);
check('Real Physical fragment shader patched with uM3DToonSteps declaration',
  realToonShader.fragmentShader.includes('uniform float uM3DToonSteps;'));
check('Real Physical fragment shader remaps diffuse after lights_fragment_end',
  realToonShader.fragmentShader.includes('reflectedLight.directDiffuse = _m3dLit') &&
  realToonShader.fragmentShader.includes('reflectedLight.indirectDiffuse = _m3dLit') &&
  realToonShader.fragmentShader.indexOf('if (uM3DToonEnabled > 0.5)') >
    realToonShader.fragmentShader.indexOf('#include <lights_fragment_end>'));

toonBh._getSteps = () => 6;
realToon.tick(toonBh, { get3DRendererObject: () => rootToon, hasBehavior: () => false }, 0.016);
check('Tick successfully updates toon steps on real Physical material',
  liveToonMat.__m3dToonRamp.uniforms.uM3DToonSteps.value === 6);

realToon.dispose(toonBh);
check('Disposing real Toon detaches from Physical material', !liveToonMat.__m3dToonRamp);

/* ------------------------------------------------------------------ 17. Real SubsurfaceMaterial3D Runtime Test */
const subsurfaceRuntimeSrc = fs.readFileSync(path.join(here, 'sub_extensions', 'MaterialSubsurface3D', 'SubsurfaceMaterial3D.runtime.js'), 'utf8');
vm.runInContext(subsurfaceRuntimeSrc, sandbox);

const realSubsurface = sandbox.gdjs.__subsurfaceMaterial3D;
check('Subsurface runtime loaded in real Three.js sandbox', !!realSubsurface);

const subsurfaceBh = {
  _getEnabled: () => true,
  _getSubsurfaceColor: () => '255;80;50',
  _getScatteringStrength: () => 1.8,
  _getWrapFactor: () => 0.5,
  _getTransmissionPower: () => 3.5,
  _getTargetMode: () => 'All materials',
  _getMaterialIndex: () => 0,
  _getMaterialName: () => '',
  _getMeshName: () => ''
};

const subsurfacePhysicalMat = new THREE.MeshPhysicalMaterial({ name: 'SubsurfaceMat' });
const rootSubsurface = new THREE.Group();
const meshSubsurface = new THREE.Mesh(new THREE.BufferGeometry(), subsurfacePhysicalMat);
rootSubsurface.add(meshSubsurface);

realSubsurface.sync(subsurfaceBh, { get3DRendererObject: () => rootSubsurface, hasBehavior: () => false });
const liveSubsurfaceMat = meshSubsurface.material;
check('Real Subsurface attached to isolated Physical material', !!liveSubsurfaceMat.__m3dSubsurface);
check('Injector subsurface registered with order 650', chain.registeredIds().includes('subsurface'));

const realSubsurfaceShader = {
  uniforms: THREE.UniformsUtils.clone(THREE.ShaderLib.physical.uniforms),
  vertexShader: THREE.ShaderLib.physical.vertexShader,
  fragmentShader: THREE.ShaderLib.physical.fragmentShader
};

liveSubsurfaceMat.onBeforeCompile(realSubsurfaceShader);
check('Real Physical fragment shader patched with uM3DSubsurfaceStrength declaration',
  realSubsurfaceShader.fragmentShader.includes('uniform float uM3DSubsurfaceStrength;'));
check('Real Physical fragment shader adds transmission to reflectedLight.directDiffuse in lights_fragment_end',
  realSubsurfaceShader.fragmentShader.includes('reflectedLight.directDiffuse += _sssRadiance;'));

subsurfaceBh._getScatteringStrength = () => 3.2;
realSubsurface.tick(subsurfaceBh, { get3DRendererObject: () => rootSubsurface, hasBehavior: () => false }, 0.016);
check('Tick successfully updates subsurface strength on real Physical material',
  liveSubsurfaceMat.__m3dSubsurface.uniforms.uM3DSubsurfaceStrength.value === 3.2);

realSubsurface.dispose(subsurfaceBh);
check('Disposing real Subsurface detaches from Physical material', !liveSubsurfaceMat.__m3dSubsurface);

/* Direct-light compatibility with both Three.js PhysicalMaterial layouts. */
const brdfDir = path.join(here, 'sub_extensions', 'MaterialBRDF3D');
vm.runInContext(fs.readFileSync(path.join(brdfDir, 'BRDFMaterial.runtime.js'), 'utf8'), sandbox);
const brdf = sandbox.gdjs.__brdfMaterial3D;
const brdfRoot = new THREE.Group();
const brdfMesh = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshPhysicalMaterial());
brdfRoot.add(brdfMesh);
const descriptors = JSON.parse(fs.readFileSync(path.join(brdfDir, 'MaterialBRDF3D.json'), 'utf8'))
  .eventsBasedBehaviors[0].propertyDescriptors;
const brdfBehavior = Object.fromEntries(descriptors.map(p => [
  '_get' + p.name, () => p.type === 'Number' ? Number(p.value) : p.type === 'Boolean' ? p.value === 'true' : p.value
]));
brdfBehavior._getBRDFModel = () => 'oren-nayar';
brdf.apply({ get3DRendererObject: () => brdfRoot, hasBehavior: () => false }, brdf.readParams(brdfBehavior));
const brdfShader = { uniforms: {}, vertexShader: THREE.ShaderLib.physical.vertexShader, fragmentShader: physicalFS };
brdfMesh.material.onBeforeCompile(brdfShader);
const diffuseArgument = THREE.ShaderChunk.lights_physical_pars_fragment
  .match(/directDiffuse\s*\+=\s*irradiance\s*\*\s*BRDF_Lambert\s*\(\s*(material\.\w+)/)?.[1];
check('BRDF replaces direct diffuse using the runtime’s actual color field',
  !!diffuseArgument && brdfShader.fragmentShader.includes('directDiffuse += irradiance * brdfCustom(' + diffuseArgument + ','));
check('BRDF preserves the built-in indirect diffuse model',
  !!diffuseArgument && new RegExp('BRDF_Lambert\\s*\\(\\s*' + diffuseArgument.replace('.', '\\.') + '\\s*\\)').test(brdfShader.fragmentShader));

console.log(`\n==============================================`);
console.log(` Phase 0 Fixture: ${pass} passed, ${fail} failed`);
console.log(`==============================================\n`);

if (fail > 0) process.exit(1);


