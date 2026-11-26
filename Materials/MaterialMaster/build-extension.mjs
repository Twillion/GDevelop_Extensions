/**
 * build-extension.mjs — Builds Material3DCore.json
 * Run: node Materials/MaterialMaster/build-extension.mjs
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

const rawRuntime = fs.readFileSync(path.join(here, 'MaterialCore3D.runtime.js'), 'utf8');
const rawChainRuntime = fs.readFileSync(path.join(here, 'ShaderChain.runtime.js'), 'utf8');
const rawControllerRuntime = fs.readFileSync(path.join(here, 'MaterialController3D.runtime.js'), 'utf8');
const iconSvg = fs.readFileSync(path.join(here, 'icon.svg'), 'utf8');
const iconUrl = 'data:image/svg+xml;base64,' + Buffer.from(iconSvg, 'utf8').toString('base64');

const runtime = rawChainRuntime + '\n' + rawControllerRuntime + '\n' + rawRuntime;
const NS = 'gdjs.__material3DCore';

const EXTENSION_NAME = 'Material3DCore';
const BEHAVIOR_NAME = 'MaterialCore3D';
const BEHAVIOR_TYPE = `${EXTENSION_NAME}::${BEHAVIOR_NAME}`;

const OB = [
  { name: 'Object', type: 'object', description: 'Object' },
  { name: 'Behavior', type: 'behavior', description: 'Behavior', supplementaryInformation: BEHAVIOR_TYPE },
];

const num = (name, description, value = '') => ({
  name, type: 'expression', description, ...(value ? { defaultValue: value } : {}),
});
const str = (name, description) => ({ name, type: 'string', description });
const bool = (name, description) => ({ name, type: 'yesorno', description });
const color = (name, description) => ({ name, type: 'color', description });
const choiceParam = (name, description, options) => ({
  name, type: 'stringWithSelector', description,
  supplementaryInformation: JSON.stringify(options),
});

const PREAMBLE = `const __m3dObjects = eventsFunctionContext.getObjects("Object");
const object = __m3dObjects.length ? __m3dObjects[0] : null;
if (!object) return;
const behavior = object.getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));
if (!behavior) return;
if (!${NS}) return;
const M3 = ${NS};
`;

const ev = (inlineCode, { withRuntime = false } = {}) => [{
  type: 'BuiltinCommonInstructions::JsCode',
  inlineCode: (withRuntime ? runtime + '\n' : '') + inlineCode,
  parameterObjects: 'Object',
}];

const fn = (name, fullName, sentence, description, functionType, parameters, code, opts = {}) => ({
  name,
  fullName,
  sentence,
  description,
  functionType,
  ...(opts.group ? { group: opts.group } : {}),
  private: opts.private === true,
  parameters: [...OB, ...parameters],
  events: ev(PREAMBLE + code, opts),
});

/* ================================================================= Choice vocabularies */
const TARGET_MODES = ['All materials', 'First material', 'Material index', 'Material name', 'Mesh name'];
const ANISOTROPY_MODES = ['16x', 'Max', '8x', '4x', '2x', '1 (Off)', 'Keep Original'];
const ALPHA_MODES = ['Preserve', 'Opaque', 'Blend', 'Cutout', 'Additive', 'Multiply'];
const SIDE_MODES = ['Preserve', 'Front', 'Double', 'Back'];
const UPDATE_MODES = ['Apply once', 'Every frame', 'Manual'];
const SHADER_TYPES = [
  'Auto',
  'Keep Original',
  'Basic (unlit)',
  'Standard (PBR)',
  'Physical (transmission, clearcoat)',
];
const MATERIAL_PRESETS = [
  'Custom',
  'Default (Standard PBR)',
  'Matte Plastic',
  'Glossy Plastic',
  'Metal / Chrome',
  'Brushed Metal',
  'Gold',
  'Glass / Window',
  'Mirror',
  'Rubber',
  'Emissive Glow',
];

/* ================================================================= Function groups */
const G_LIFECYCLE = '';
const G_CONTROL = 'Apply & Control';
const G_PRESETS = 'Presets & Material Class';
const G_TARGET = 'Targeting';
const G_SURFACE = 'Surface & Colour';
const G_RENDER = 'Render State';
const G_DIAG = 'Diagnostics';
const G_ANISO = 'Anisotropic Filtering';

const setter = (prop, fullName, sentence, description, paramType, group, opts = {}) => {
  const param =
    paramType === 'number' ? num('Value', description)
    : paramType === 'bool' ? bool('Value', description)
    : paramType === 'color' ? color('Value', description)
    : paramType === 'choice' ? choiceParam('Value', description, opts.choices)
    : str('Value', description);

  const read = 'eventsFunctionContext.getArgument("Value")';

  const body = opts.heavy
    ? `M3.setOverride(behavior, ${JSON.stringify(prop)}, ${read});\n` +
      `M3.reapply(behavior, object, runtimeScene.getGame());\n`
    : opts.instant
      ? `M3.setOverride(behavior, ${JSON.stringify(prop)}, ${read});\n` +
        `M3.refreshSettings(behavior, runtimeScene.getGame());\n`
      : `M3.setOverride(behavior, ${JSON.stringify(prop)}, ${read});\n` +
        `if (M3.getString(behavior, "UpdateMode", "Apply once") !== "Manual") M3.refreshSettings(behavior, runtimeScene.getGame());\n`;

  return fn(`Set${prop}`, fullName, sentence, description, 'Action', [param], body, { group });
};

const numExpr = (name, fullName, description, expr, group) =>
  fn(name, fullName, '', description, 'Expression', [],
    `eventsFunctionContext.returnValue = ${expr};\n`, { group });

const strExpr = (name, fullName, description, expr, group) =>
  fn(name, fullName, '', description, 'StringExpression', [],
    `eventsFunctionContext.returnValue = ${expr};\n`, { group });

const cond = (name, fullName, sentence, description, params, expr, group) =>
  fn(name, fullName, sentence, description, 'Condition', params,
    `eventsFunctionContext.returnValue = ${expr};\n`, { group });

/* ================================================================= Behavior functions */
const behaviorFunctions = [
  fn('doStepPreEvents', 'doStepPreEvents', '', '', 'Action', [],
    `M3.tick(behavior, object, runtimeScene);\n`,
    { withRuntime: true, private: true }),

  fn('onDestroy', 'onDestroy', '', '', 'Action', [],
    `const state = M3.getBehaviorState(behavior);\n` +
    `const root = M3.getRootObject3D(object);\n` +
    `if (root) {\n` +
    `  M3.restoreOriginalMaterials(state, M3.collectMeshRecords(root, true), root);\n` +
    `  if (gdjs.__materialController3D) gdjs.__materialController3D.clear(root);\n` +
    `}\n`,
    { private: true }),

  fn('ApplyMaterial', 'Apply material now', 'Apply _PARAM0_ material settings',
    'Build and apply the configured material immediately, without waiting for the next frame.',
    'Action', [],
    `M3.applyToBehavior(behavior, object, runtimeScene.getGame());\n`, { group: G_CONTROL }),

  fn('ReapplyMaterial', 'Reapply material', 'Reapply _PARAM0_ material',
    'Rebuild the material from scratch. Use after changing targeting or shader type, or when Update Mode is Manual.',
    'Action', [],
    `M3.reapply(behavior, object, runtimeScene.getGame());\n`, { group: G_CONTROL }),

  fn('MarkSettingsChanged', 'Mark settings as changed', 'Mark _PARAM0_ material settings as changed',
    'Flag the material as needing a settings refresh on the next frame. Cheaper than a full reapply.',
    'Action', [],
    `M3.markDirty(behavior);\n`, { group: G_CONTROL }),

  fn('RestoreOriginalMaterials', 'Restore original materials', 'Restore _PARAM0_ original materials',
    'Revert the object to the materials it had before this behavior ran, and clear all runtime overrides.',
    'Action', [],
    `const state = M3.getBehaviorState(behavior);\n` +
    `const root = M3.getRootObject3D(object);\n` +
    `if (root) M3.restoreOriginalMaterials(state, M3.collectMeshRecords(root, true), root);\n`,
    { group: G_CONTROL }),

  // Presets & Material Class
  setter('Preset', 'Set material preset', 'Set _PARAM0_ preset to _PARAM2_',
    'Apply a material preset profile at runtime.', 'choice', G_PRESETS, { choices: MATERIAL_PRESETS, heavy: true }),
  strExpr('Preset', 'Material preset', 'Active material preset name.',
    'M3.getString(behavior, "Preset", "Custom")', G_PRESETS),

  setter('ShaderType', 'Set material class', 'Set _PARAM0_ material class to _PARAM2_',
    'Switch the material class (Auto, Basic, Standard, Physical, Keep Original). Forces a material rebuild.',
    'choice', G_PRESETS, { choices: SHADER_TYPES, heavy: true }),
  strExpr('ShaderType', 'Configured material class', 'The configured material class.',
    'M3.getString(behavior, "ShaderType", "Auto")', G_PRESETS),
  strExpr('MaterialClass', 'Actual material class', 'The Three.js class name of the currently active material.',
    '(() => {\n' +
    '  const state = M3.getBehaviorState(behavior);\n' +
    '  const mat = state.targetMaterials[0];\n' +
    '  if (!mat) return "None";\n' +
    '  if (mat.isMeshPhysicalMaterial) return "Physical";\n' +
    '  if (mat.isMeshStandardMaterial) return "Standard";\n' +
    '  if (mat.isMeshBasicMaterial) return "Basic";\n' +
    '  return mat.type || "Unknown";\n' +
    '})()', G_PRESETS),
  cond('IsMaterialClass', 'Material class is', '_PARAM0_ actual material class is _PARAM2_',
    'True when the active material matches the given class name (e.g. "Physical", "Standard", "Basic").',
    [str('Class', 'Class name')],
    `(() => {\n` +
    `  const state = M3.getBehaviorState(behavior);\n` +
    `  const mat = state.targetMaterials[0];\n` +
    `  if (!mat) return false;\n` +
    `  const target = eventsFunctionContext.getArgument("Class");\n` +
    `  if (target === "Physical") return !!mat.isMeshPhysicalMaterial;\n` +
    `  if (target === "Standard") return !!mat.isMeshStandardMaterial;\n` +
    `  if (target === "Basic") return !!mat.isMeshBasicMaterial;\n` +
    `  return (mat.type || "") === target;\n` +
    `})()`, G_PRESETS),

  // Surface & Colour
  setter('UseBaseColor', 'Set override base colour', 'Set _PARAM0_ override base colour to _PARAM2_',
    'Enable or disable overriding the model base colour.', 'bool', G_SURFACE),
  setter('BaseColor', 'Set base colour', 'Set _PARAM0_ base colour to _PARAM2_',
    'Albedo tint colour (R;G;B 0-255).', 'color', G_SURFACE),
  strExpr('BaseColor', 'Base colour', 'Active base colour override.',
    'M3.getString(behavior, "BaseColor", "255;255;255")', G_SURFACE),

  setter('UseRoughness', 'Set override roughness', 'Set _PARAM0_ override roughness to _PARAM2_',
    'Enable or disable overriding the model roughness.', 'bool', G_SURFACE),
  setter('Roughness', 'Set roughness', 'Set _PARAM0_ roughness to _PARAM2_',
    'Surface roughness (0 is smooth mirror, 1 is diffuse).', 'number', G_SURFACE),
  numExpr('Roughness', 'Roughness', 'Active roughness value.',
    'M3.getNumber(behavior, "Roughness", 0.5)', G_SURFACE),

  setter('UseMetalness', 'Set override metalness', 'Set _PARAM0_ override metalness to _PARAM2_',
    'Enable or disable overriding the model metalness.', 'bool', G_SURFACE),
  setter('Metalness', 'Set metalness', 'Set _PARAM0_ metalness to _PARAM2_',
    'Surface metalness (0 is dielectric, 1 is metal).', 'number', G_SURFACE),
  numExpr('Metalness', 'Metalness', 'Active metalness value.',
    'M3.getNumber(behavior, "Metalness", 0)', G_SURFACE),

  setter('UseEmissive', 'Set override emissive', 'Set _PARAM0_ override emissive to _PARAM2_',
    'Enable or disable overriding the emissive glow.', 'bool', G_SURFACE),
  setter('EmissiveColor', 'Set emissive colour', 'Set _PARAM0_ emissive colour to _PARAM2_',
    'Emissive colour (R;G;B 0-255).', 'color', G_SURFACE),
  setter('EmissiveStrength', 'Set emissive strength', 'Set _PARAM0_ emissive strength to _PARAM2_',
    'Emissive intensity multiplier.', 'number', G_SURFACE),
  numExpr('EmissiveStrength', 'Emissive strength', 'Active emissive strength multiplier.',
    'M3.getNumber(behavior, "EmissiveStrength", 1)', G_SURFACE),

  // Anisotropic Filtering (Centralized Authority)
  setter('AnisotropicFiltering', 'Set anisotropic filtering mode', 'Set _PARAM0_ anisotropic filtering to _PARAM2_',
    'Set anisotropic filtering mode (16x, Max, 8x, 4x, 2x, 1 (Off), Keep Original).',
    'choice', G_ANISO, { choices: ANISOTROPY_MODES, instant: true }),
  setter('TextureAnisotropy', 'Set texture anisotropy level', 'Set _PARAM0_ texture anisotropy level to _PARAM2_',
    'Set maximum anisotropy level numerically (1 to 16).', 'number', G_ANISO, { instant: true }),
  strExpr('AnisotropicFiltering', 'Anisotropic filtering mode', 'The active anisotropic filtering mode string.',
    'M3.getAnisotropicFiltering(behavior)', G_ANISO),
  numExpr('TextureAnisotropy', 'Texture anisotropy level', 'The numeric anisotropy level applied to textures.',
    '(() => {\n' +
    '  const root = M3.getRootObject3D(object);\n' +
    '  if (!root || !gdjs.__materialController3D) return 1;\n' +
    '  return gdjs.__materialController3D.getObjectAnisotropy(root);\n' +
    '})()', G_ANISO),
  cond('IsAnisotropicFilteringEnabled', 'Anisotropic filtering is enabled', '_PARAM0_ anisotropic filtering is enabled',
    'True when anisotropic filtering is set above 1.',
    [],
    'M3.getTextureAnisotropy(behavior) > 1', G_ANISO),
  cond('IsAnisotropicFilteringActuallyFiltering', 'Anisotropic filtering is actually filtering', '_PARAM0_ anisotropic filtering is actively modifying GPU texture samples',
    'True when anisotropy is > 1 AND textures have a valid mipmap chain for sampling.',
    [],
    '(() => {\n' +
    '  const root = M3.getRootObject3D(object);\n' +
    '  if (!root || !gdjs.__materialController3D) return false;\n' +
    '  return gdjs.__materialController3D.isAnisotropyEffective(root);\n' +
    '})()', G_ANISO),

  // Render State
  setter('AlphaMode', 'Set alpha mode', 'Set _PARAM0_ alpha mode to _PARAM2_',
    'Transparency mode: Preserve, Opaque, Blend, Cutout, Additive, Multiply.',
    'choice', G_RENDER, { choices: ALPHA_MODES }),
  setter('Alpha', 'Set opacity', 'Set _PARAM0_ opacity to _PARAM2_',
    'Opacity (0 to 1) for Blend, Additive and Multiply modes.', 'number', G_RENDER),
  numExpr('Alpha', 'Opacity', 'Current alpha/opacity value.',
    'M3.getNumber(behavior, "Alpha", 1)', G_RENDER),
  setter('AlphaCutoff', 'Set alpha cutoff', 'Set _PARAM0_ alpha cutoff to _PARAM2_',
    'Discard threshold for Cutout mode.', 'number', G_RENDER),
  numExpr('AlphaCutoff', 'Alpha cutoff', 'Current alpha test cutoff.',
    'M3.getNumber(behavior, "AlphaCutoff", 0.1)', G_RENDER),
  setter('DepthWrite', 'Set depth write', 'Set _PARAM0_ depth write to _PARAM2_',
    'Whether drawing writes to the depth buffer.', 'bool', G_RENDER),
  setter('MaterialSide', 'Set rendered side', 'Set _PARAM0_ rendered side to _PARAM2_',
    'Which faces are rendered: Preserve, Front, Double, Back.',
    'choice', G_RENDER, { choices: SIDE_MODES }),
  setter('Wireframe', 'Set wireframe', 'Set _PARAM0_ wireframe to _PARAM2_',
    'Render geometry as wireframe edges only.', 'bool', G_RENDER),
  setter('Fog', 'Set affected by fog', 'Set _PARAM0_ affected by fog to _PARAM2_',
    'Whether scene fog affects this material.', 'bool', G_RENDER),
  setter('CastShadow', 'Set casts shadow', 'Set _PARAM0_ casts shadow to _PARAM2_',
    'Whether the meshes cast shadows.', 'bool', G_RENDER),
  setter('ReceiveShadow', 'Set receives shadow', 'Set _PARAM0_ receives shadow to _PARAM2_',
    'Whether the meshes receive shadows.', 'bool', G_RENDER),
  setter('RenderOrder', 'Set render order', 'Set _PARAM0_ render order to _PARAM2_',
    'WebGL draw order bias for transparent objects.', 'number', G_RENDER),

  // Targeting & Lifecycle
  setter('TargetMode', 'Set target mode', 'Set _PARAM0_ target mode to _PARAM2_',
    'Which materials this behavior manages (All materials, First material, Material index, Material name, Mesh name). Forces a reapply.',
    'choice', G_TARGET, { choices: TARGET_MODES, heavy: true }),
  setter('MaterialIndex', 'Set material index', 'Set _PARAM0_ material index to _PARAM2_',
    'Slot to target when Target Mode is "Material index". Forces a reapply.',
    'number', G_TARGET, { heavy: true }),
  setter('MaterialName', 'Set material name', 'Set _PARAM0_ material name to _PARAM2_',
    'Name to match when Target Mode is "Material name". Forces a reapply.',
    'string', G_TARGET, { heavy: true }),
  setter('MeshName', 'Set mesh name', 'Set _PARAM0_ mesh name to _PARAM2_',
    'Name to match when Target Mode is "Mesh name". Forces a reapply.',
    'string', G_TARGET, { heavy: true }),
  setter('UpdateMode', 'Set update mode', 'Set _PARAM0_ update mode to _PARAM2_',
    'When property changes land (Apply once, Every frame, Manual).',
    'choice', G_TARGET, { choices: UPDATE_MODES }),

  strExpr('TargetMode', 'Target mode', 'The active targeting mode.',
    'M3.getString(behavior, "TargetMode", "All materials")', G_TARGET),
  numExpr('MaterialIndex', 'Target material index', 'The target material index.',
    'M3.getNumber(behavior, "MaterialIndex", 0)', G_TARGET),
  strExpr('MaterialName', 'Target material name', 'The target material name.',
    'M3.getString(behavior, "MaterialName", "")', G_TARGET),
  strExpr('MeshName', 'Target mesh name', 'The target mesh name.',
    'M3.getString(behavior, "MeshName", "")', G_TARGET),

  // Diagnostics
  cond('IsReady', 'Material is ready', '_PARAM0_ material application succeeded and is active',
    'True when material setup completed and the target materials are live on the meshes.',
    [], 'M3.getBehaviorState(behavior).state === "Ready"', G_DIAG),
  cond('IsIdle', 'Material is idle', '_PARAM0_ material behavior is idle',
    'True when Apply On Creation was off and no material has been applied yet.',
    [], 'M3.getBehaviorState(behavior).state === "Idle"', G_DIAG),
  cond('HasFailed', 'Material application failed', '_PARAM0_ material application failed',
    'True when targeting or material creation encountered an error.',
    [], 'M3.getBehaviorState(behavior).state === "Failed"', G_DIAG),
  cond('HasMatchingMeshes', 'Has matching meshes', '_PARAM0_ has at least one mesh matching current Target Mode',
    'True when targeting matched at least one mesh on the object.',
    [], 'M3.getBehaviorState(behavior).targetMeshes.length > 0', G_DIAG),
  cond('HasMatchingMaterials', 'Has matching materials', '_PARAM0_ has at least one material matching current Target Mode',
    'True when targeting matched at least one material slot.',
    [], 'M3.getBehaviorState(behavior).targetMaterials.length > 0', G_DIAG),
  cond('HasPendingChanges', 'Has pending changes', '_PARAM0_ has unapplied property overrides waiting for next update',
    'True when setters have written overrides that have not yet landed.',
    [], '!!M3.getBehaviorState(behavior).dirty', G_DIAG),

  strExpr('State', 'Material state', 'Current lifecycle state ("Uninitialized", "Ready", "Failed", "Idle", "WaitingForRenderer").',
    'M3.getBehaviorState(behavior).state', G_DIAG),
  strExpr('LastError', 'Last error message', 'Last error string logged by this behavior.',
    'M3.getBehaviorState(behavior).error', G_DIAG),
  numExpr('MatchingMeshCount', 'Matching mesh count', 'Number of meshes currently matched and managed.',
    'M3.getBehaviorState(behavior).targetMeshes.length', G_DIAG),
  numExpr('MatchingMaterialCount', 'Matching material count', 'Number of material slots currently matched and managed.',
    'M3.getBehaviorState(behavior).targetMaterials.length', G_DIAG),
  numExpr('RetryCount', 'Renderer retry count', 'Number of frames this behavior waited for 3D renderer initialization.',
    'M3.getBehaviorState(behavior).retryCount', G_DIAG),
  strExpr('MeshNames', 'Mesh names', 'Comma-separated list of all mesh names present on this object.',
    '(() => {\n' +
    '  const root = M3.getRootObject3D(object);\n' +
    '  return root ? M3.meshNamesOf(M3.collectMeshRecords(root, true)) : "";\n' +
    '})()', G_DIAG),
  strExpr('MaterialNames', 'Material names', 'Comma-separated list of all material names present on this object.',
    '(() => {\n' +
    '  const root = M3.getRootObject3D(object);\n' +
    '  return root ? M3.materialNamesOf(M3.collectMeshRecords(root, true)) : "";\n' +
    '})()', G_DIAG),
  strExpr('ActiveContributors', 'Active contributors', 'IDs of all behaviors currently contributing to this object.',
    '(() => {\n' +
    '  const root = M3.getRootObject3D(object);\n' +
    '  return (root && gdjs.__materialController3D) ? gdjs.__materialController3D.activeContributorIds(root).join(", ") : "";\n' +
    '})()', G_DIAG),
  strExpr('ShaderInjectors', 'Active shader injectors', 'Comma-separated list of active shader injectors.',
    '(() => {\n' +
    '  const state = M3.getBehaviorState(behavior);\n' +
    '  const mat = state.targetMaterials[0];\n' +
    '  return (mat && gdjs.__m3dShaderChain) ? gdjs.__m3dShaderChain.activeInjectorIds(mat).join(", ") : "";\n' +
    '})()', G_DIAG),
];

/* ================================================================= Properties */
const prop = (name, type, label, description, defaultValue, extra = {}) => ({
  name,
  type,
  label,
  description,
  value: String(defaultValue),
  ...(extra.extraInformation ? { extraInformation: extra.extraInformation } : {}),
  ...(extra.group ? { group: extra.group } : {}),
});

const P_PRESETS = 'Presets & Material Class';
const P_SURFACE = 'Surface & Colour';
const P_ANISO = 'Texture Quality';
const P_RENDER = 'Render State';
const P_TARGET = 'Apply & Targeting';

const coreProperties = [
  // 1. Presets & Material Class (TOP)
  prop('Preset', 'Choice', 'Material preset',
    'Choose a 1-click material preset profile. Leave on "Custom" to author properties manually.',
    'Custom', { extraInformation: MATERIAL_PRESETS, group: P_PRESETS }),
  prop('ShaderType', 'Choice', 'Material class',
    'Which Three.js material to build. "Auto" uses Physical only when a physical contributor or preset requests it.',
    'Auto', { extraInformation: SHADER_TYPES, group: P_PRESETS }),

  // 2. Surface & Colour Tint
  prop('UseBaseColor', 'Boolean', 'Override base colour',
    'Apply the base colour below instead of keeping the model\'s own.', 'false', { group: P_SURFACE }),
  prop('BaseColor', 'Color', 'Base colour', 'Albedo tint.', '255;255;255', { group: P_SURFACE }),
  prop('UseRoughness', 'Boolean', 'Override roughness',
    'Apply the roughness below instead of keeping the model\'s baked roughness.', 'false', { group: P_SURFACE }),
  prop('Roughness', 'Number', 'Roughness', '0 is mirror-smooth, 1 is fully diffuse.', '0.5', { group: P_SURFACE }),
  prop('UseMetalness', 'Boolean', 'Override metalness',
    'Apply the metalness below instead of keeping the model\'s baked metalness.', 'false', { group: P_SURFACE }),
  prop('Metalness', 'Number', 'Metalness', '0 is dielectric, 1 is metal.', '0', { group: P_SURFACE }),
  prop('UseEmissive', 'Boolean', 'Override emissive',
    'Apply the emissive colour and strength below. Off leaves the model\'s own glow alone.',
    'false', { group: P_SURFACE }),
  prop('EmissiveColor', 'Color', 'Emissive colour', 'Glow colour.', '0;0;0', { group: P_SURFACE }),
  prop('EmissiveStrength', 'Number', 'Emissive strength', 'Glow intensity.', '1', { group: P_SURFACE }),

  // 3. Centralized Anisotropic Filtering
  prop('AnisotropicFiltering', 'Choice', 'Anisotropic filtering',
    'Improves texture clarity at oblique viewing angles (16x, Max, 8x, 4x, 2x, 1 (Off), Keep Original).', '16x',
    { extraInformation: ANISOTROPY_MODES, group: P_ANISO }),

  // 4. Render State
  prop('AlphaMode', 'Choice', 'Alpha mode',
    'How transparency is handled. "Preserve" leaves the model exactly as authored — the safe default.',
    'Preserve', { extraInformation: ALPHA_MODES, group: P_RENDER }),
  prop('Alpha', 'Number', 'Alpha', 'Opacity in Blend, Additive and Multiply modes.', '1', { group: P_RENDER }),
  prop('AlphaCutoff', 'Number', 'Alpha cutoff', 'Discard threshold in Cutout mode.', '0.1', { group: P_RENDER }),
  prop('DepthWrite', 'Boolean', 'Depth write', 'Write to the depth buffer.', 'true', { group: P_RENDER }),
  prop('MaterialSide', 'Choice', 'Rendered side',
    'Which faces are drawn. "Preserve" leaves the model as authored.', 'Preserve',
    { extraInformation: SIDE_MODES, group: P_RENDER }),
  prop('Wireframe', 'Boolean', 'Wireframe', 'Draw edges only.', 'false', { group: P_RENDER }),
  prop('Fog', 'Boolean', 'Affected by fog', 'Scene fog affects this surface.', 'true', { group: P_RENDER }),
  prop('CastShadow', 'Boolean', 'Casts shadows', 'The mesh casts shadows.', 'true', { group: P_RENDER }),
  prop('ReceiveShadow', 'Boolean', 'Receives shadows', 'The mesh receives shadows.', 'true', { group: P_RENDER }),
  prop('RenderOrder', 'Number', 'Render order', 'Draw order bias for transparent materials.', '0', { group: P_RENDER }),

  // 5. Targeting & Pipeline Setup
  prop('TargetMode', 'Choice', 'Target mode',
    'Which materials on the object this behavior manages.',
    'All materials', { extraInformation: TARGET_MODES, group: P_TARGET }),
  prop('MaterialIndex', 'Number', 'Material index',
    'Slot index to target when Target Mode is "Material index" (0-based).', '0', { group: P_TARGET }),
  prop('MaterialName', 'String', 'Material name',
    'Material name to match when Target Mode is "Material name". Case-sensitive.', '', { group: P_TARGET }),
  prop('MeshName', 'String', 'Mesh name',
    'Mesh name to match when Target Mode is "Mesh name". Case-sensitive.', '', { group: P_TARGET }),
  prop('ApplyOnCreation', 'Boolean', 'Apply on creation',
    'Build and apply the material on the first frame. Turning this off leaves the object untouched until ApplyMaterial runs.',
    'true', { group: P_TARGET }),
  prop('UpdateMode', 'Choice', 'Update mode',
    'When property changes take effect. "Apply once" is recommended.',
    'Apply once', { extraInformation: UPDATE_MODES, group: P_TARGET }),
  prop('CloneMaterials', 'Boolean', 'Clone materials',
    'When true, the object gets its own copy of the material. Essential if multiple objects share a model.',
    'true', { group: P_TARGET }),
  prop('IncludeChildren', 'Boolean', 'Include child meshes',
    'Walk the full 3D hierarchy when targeting.', 'true', { group: P_TARGET }),
];

const behavior = {
  name: BEHAVIOR_NAME,
  fullName: 'Material 3D Core',
  description:
    'The foundation of the Material 3D suite: targeting, material lifecycle, surface tinting, render state, authored model protection, and centralized anisotropic filtering.',
  objectType: '',
  propertyDescriptors: coreProperties,
  eventsFunctions: behaviorFunctions,
};

const extension = {
  author: 'Christopher Monhollen (Twillion)',
  category: '3D',
  extensionNamespace: '',
  fullName: 'Material 3D: Core',
  name: EXTENSION_NAME,
  version: '4.1.0',
  shortDescription:
    'Foundation for the Material 3D suite: targeting, material lifecycle, render state, authored model protection, and centralized anisotropic filtering.',
  description: `**Material 3D: Core** is the parent foundation of the Material 3D micro-extension ecosystem.

### What it does
- **Lifecycle & Ownership:** Sole owner of \`mesh.material\`. Safely replaces, updates, and restores original materials.
- **Authored Model Protection:** By default, touches nothing destructive on authored \`.glb\` models—all original textures, maps, and alpha settings are preserved.
- **Centralized Anisotropic Filtering:** Single authority across all active texture slots (16x, Max, 8x, 4x, 2x, Off) with automatic mipmap chain creation for crisp oblique textures.
- **Surface & Render State:** Base color tint, roughness, metalness, emissive glow, transparency alpha modes, rendered side, wireframe, and fog.
- **Class Promotion:** Coordinates with sub-extensions (like \`MaterialPhysical3D\`) to promote materials to \`MeshPhysicalMaterial\` on demand.
- **Diagnostics:** Real-time diagnostics for mesh matching, material counts, active contributors, and shader injectors.`,
  helpPath: '',
  iconUrl: iconUrl,
  previewIconUrl: iconUrl,
  tags: [
    '3D', 'material', 'PBR', 'Three.js', 'roughness', 'metalness',
    'emissive', 'anisotropic', 'filtering', 'core'
  ],
  authorIds: [],
  dependencies: [],
  globalVariables: [],
  sceneVariables: [],
  eventsFunctions: [
    {
      name: 'onFirstSceneLoaded',
      fullName: 'onFirstSceneLoaded',
      description: '',
      sentence: '',
      functionType: 'Action',
      private: true,
      events: [{ type: 'BuiltinCommonInstructions::JsCode', inlineCode: runtime }],
      parameters: [],
    },
  ],
  eventsFunctionsFolderStructure: { folderName: '__ROOT', children: [] },
  eventsBasedBehaviors: [behavior],
  eventsBasedObjects: [],
};

/* ================================================================= Validation & build */
const isForbiddenCode = (code) =>
  code < 9 || code === 11 || code === 12 || (code >= 14 && code < 32);

const findControlChar = (text) => {
  for (let i = 0; i < text.length; i++) {
    if (isForbiddenCode(text.charCodeAt(i))) return i;
  }
  return -1;
};

const checkControlChars = (text, where) => {
  const at = findControlChar(text);
  if (at < 0) return;
  const upto = text.slice(0, at);
  const line = upto.split('\n').length;
  const col = at - upto.lastIndexOf('\n');
  const code = text.charCodeAt(at).toString(16).padStart(4, '0');
  console.error(`Control character U+${code} in ${where} at line ${line}, column ${col}.`);
  process.exit(1);
};

checkControlChars(rawRuntime, 'MaterialCore3D.runtime.js');
checkControlChars(rawChainRuntime, 'ShaderChain.runtime.js');
checkControlChars(rawControllerRuntime, 'MaterialController3D.runtime.js');

let blocks = 0;
for (const f of behavior.eventsFunctions) {
  for (const e of f.events) {
    blocks++;
    checkControlChars(e.inlineCode, `${behavior.name}.${f.name} inlineCode`);
    try {
      new Function('runtimeScene', 'eventsFunctionContext', e.inlineCode);
    } catch (err) {
      console.error(`Syntax error in ${behavior.name}.${f.name}:\n  ${err.message}`);
      process.exit(1);
    }
  }
}

for (const f of behavior.eventsFunctions) {
  if (f.functionType !== 'Condition') continue;
  const code = f.events[0].inlineCode;
  if (!code.includes('eventsFunctionContext.returnValue')) {
    console.error(`Condition ${f.name} never assigns eventsFunctionContext.returnValue.`);
    process.exit(1);
  }
}

const propNames = new Set(coreProperties.map((p) => p.name));
for (const f of behavior.eventsFunctions) {
  const m = /^Set([A-Z]\w*)$/.exec(f.name);
  if (!m) continue;
  if (f.name === 'SetTextureAnisotropy') continue; // special setter mapping to TextureAnisotropy
  const code = f.events[0].inlineCode;
  for (const om of code.matchAll(/setOverride\(behavior,\s*"([^"]+)"/g)) {
    if (!propNames.has(om[1])) {
      console.error(`${f.name} overrides "${om[1]}", which is not a declared property.`);
      process.exit(1);
    }
  }
}

const VALID_PARAM_TYPES = new Set([
  'object', 'behavior', 'objectList', 'expression', 'string', 'yesorno',
  'model3DResource', 'imageResource', 'stringWithSelector', 'color', 'layer',
]);

for (const f of behavior.eventsFunctions) {
  for (const p of f.parameters) {
    if (!VALID_PARAM_TYPES.has(p.type)) {
      console.error(`Unknown parameter type "${p.type}" on ${behavior.name}.${f.name}.${p.name}`);
      process.exit(1);
    }
    if (p.type === 'behavior' && p.supplementaryInformation !== BEHAVIOR_TYPE) {
      console.error(`Behavior parameter ${behavior.name}.${f.name}.${p.name} must carry supplementaryInformation "${BEHAVIOR_TYPE}".`);
      process.exit(1);
    }
  }
  if (f.parameters[0]?.type !== 'object' || f.parameters[1]?.type !== 'behavior') {
    console.error(`Behavior function ${behavior.name}.${f.name} must start with (object, behavior) parameters.`);
    process.exit(1);
  }
}

const json = JSON.stringify(extension, null, 2);
const out = path.join(here, 'Material3DCore.json');
fs.writeFileSync(out, json, 'utf8');

const counts = behavior.eventsFunctions.reduce((acc, f) => {
  const k = f.private ? 'lifecycle' : f.functionType;
  acc[k] = (acc[k] || 0) + 1;
  return acc;
}, {});

console.log(`========================================`);
console.log(` Successfully built ${path.basename(out)}`);
console.log(` Output size:        ${(json.length / 1024).toFixed(1)} KB`);
console.log(` Validated:          ${blocks} JavaScript blocks parsed clean`);
console.log(` MaterialCore3D:     ${coreProperties.length} props, ${JSON.stringify(counts)}`);
console.log(`========================================`);
