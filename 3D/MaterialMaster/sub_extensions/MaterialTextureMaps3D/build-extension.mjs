/**
 * build-extension.mjs — Builds MaterialTextureMaps3D.json
 * Run: node 3D/MaterialTextureMaps3D/build-extension.mjs
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

const rawRuntime = fs.readFileSync(path.join(here, 'TextureMaps3D.runtime.js'), 'utf8');
const iconSvg = fs.readFileSync(path.join(here, 'icon.svg'), 'utf8');
const iconUrl = 'data:image/svg+xml;base64,' + Buffer.from(iconSvg, 'utf8').toString('base64');

const NS = 'gdjs.__textureMaps3D';
const EXTENSION_NAME = 'MaterialTextureMaps3D';
const BEHAVIOR_NAME = 'TextureMaps3D';
const BEHAVIOR_TYPE = `${EXTENSION_NAME}::${BEHAVIOR_NAME}`;

const OB = [
  { name: 'Object', type: 'object', description: 'Object' },
  { name: 'Behavior', type: 'behavior', description: 'Behavior', supplementaryInformation: BEHAVIOR_TYPE },
];

const num = (name, description, value = '') => ({
  name, type: 'expression', description, ...(value ? { defaultValue: value } : {}),
});
const str = (name, description) => ({ name, type: 'string', description });
const image = (name, description) => ({ name, type: 'imageResource', description });
const choiceParam = (name, description, options) => ({
  name, type: 'stringWithSelector', description,
  supplementaryInformation: JSON.stringify(options),
});

const PREAMBLE = `const __objs = eventsFunctionContext.getObjects("Object");
const object = __objs.length ? __objs[0] : null;
if (!object) return;
const behavior = object.getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));
if (!behavior) return;
if (!${NS}) return;
const TM = ${NS};
`;

const ev = (inlineCode, { withRuntime = false } = {}) => [{
  type: 'BuiltinCommonInstructions::JsCode',
  inlineCode: (withRuntime ? rawRuntime + '\n' : '') + inlineCode,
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

const TARGET_MODES = ['All materials', 'First material', 'Material index', 'Material name', 'Mesh name'];
const FILTER_MODES = ['Keep Original', 'Nearest', 'Linear'];

const G_MAPS = 'Texture Maps';
const G_TARGET = 'Targeting';
const G_DIAG = 'Diagnostics';

const setter = (prop, fullName, sentence, description, paramType, group, opts = {}) => {
  const param =
    paramType === 'number' ? num('Value', description)
    : paramType === 'image' ? image('Value', description)
    : paramType === 'choice' ? choiceParam('Value', description, opts.choices)
    : str('Value', description);

  const read = 'eventsFunctionContext.getArgument("Value")';
  const body = `TM.setOverride(behavior, ${JSON.stringify(prop)}, ${read}, object, runtimeScene.getGame());\n`;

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

const behaviorFunctions = [
  fn('doStepPreEvents', 'doStepPreEvents', '', '', 'Action', [],
    `TM.sync(behavior, object, runtimeScene.getGame());\n`,
    { withRuntime: true, private: true }),

  fn('onDestroy', 'onDestroy', '', '', 'Action', [],
    `const root = (typeof object.get3DRendererObject === 'function') ? object.get3DRendererObject() : null;\n` +
    `if (root && gdjs.__materialController3D && behavior.__textureMaps3DInstanceKey) {\n` +
    `  gdjs.__materialController3D.unregisterContributor(root, behavior.__textureMaps3DInstanceKey);\n` +
    `}\n`,
    { private: true }),

  // Setters
  setter('AlbedoMap', 'Set albedo map', 'Set _PARAM0_ albedo map to _PARAM2_', 'Set the base colour texture map.', 'image', G_MAPS),
  setter('NormalMap', 'Set normal map', 'Set _PARAM0_ normal map to _PARAM2_', 'Set the normal texture map.', 'image', G_MAPS),
  setter('NormalScale', 'Set normal scale', 'Set _PARAM0_ normal scale to _PARAM2_', 'Set the normal map depth/strength.', 'number', G_MAPS),
  setter('RoughnessMap', 'Set roughness map', 'Set _PARAM0_ roughness map to _PARAM2_', 'Set the roughness texture map.', 'image', G_MAPS),
  setter('MetalnessMap', 'Set metalness map', 'Set _PARAM0_ metalness map to _PARAM2_', 'Set the metalness texture map.', 'image', G_MAPS),
  setter('AOMap', 'Set ambient occlusion map', 'Set _PARAM0_ AO map to _PARAM2_', 'Set the ambient occlusion texture map.', 'image', G_MAPS),
  setter('AOIntensity', 'Set AO intensity', 'Set _PARAM0_ AO intensity to _PARAM2_', 'Set the ambient occlusion intensity.', 'number', G_MAPS),
  setter('EmissiveMap', 'Set emissive map', 'Set _PARAM0_ emissive map to _PARAM2_', 'Set the emissive glow texture map.', 'image', G_MAPS),
  setter('TextureFiltering', 'Set texture filtering', 'Set _PARAM0_ texture filtering to _PARAM2_', 'Nearest for pixel art, Linear for smooth.', 'choice', G_MAPS, { choices: FILTER_MODES }),

  setter('TargetMode', 'Set target mode', 'Set _PARAM0_ target mode to _PARAM2_', 'Target mode.', 'choice', G_TARGET, { choices: TARGET_MODES }),
  setter('MaterialIndex', 'Set material index', 'Set _PARAM0_ material index to _PARAM2_', 'Material index.', 'number', G_TARGET),
  setter('MaterialName', 'Set material name', 'Set _PARAM0_ material name to _PARAM2_', 'Material name.', 'string', G_TARGET),
  setter('MeshName', 'Set mesh name', 'Set _PARAM0_ mesh name to _PARAM2_', 'Mesh name.', 'string', G_TARGET),

  // Expressions
  strExpr('AlbedoMap', 'Albedo map', 'The active albedo map resource name.', 'TM.getString(behavior, "AlbedoMap", "")', G_MAPS),
  strExpr('NormalMap', 'Normal map', 'The active normal map resource name.', 'TM.getString(behavior, "NormalMap", "")', G_MAPS),
  numExpr('NormalScale', 'Normal scale', 'Current normal map scale.', 'TM.getNumber(behavior, "NormalScale", 1)', G_MAPS),
  strExpr('RoughnessMap', 'Roughness map', 'The active roughness map resource name.', 'TM.getString(behavior, "RoughnessMap", "")', G_MAPS),
  strExpr('MetalnessMap', 'Metalness map', 'The active metalness map resource name.', 'TM.getString(behavior, "MetalnessMap", "")', G_MAPS),
  strExpr('AOMap', 'Ambient occlusion map', 'The active AO map resource name.', 'TM.getString(behavior, "AOMap", "")', G_MAPS),
  numExpr('AOIntensity', 'AO intensity', 'Current ambient occlusion intensity.', 'TM.getNumber(behavior, "AOIntensity", 1)', G_MAPS),
  strExpr('EmissiveMap', 'Emissive map', 'The active emissive map resource name.', 'TM.getString(behavior, "EmissiveMap", "")', G_MAPS),
  strExpr('TextureFiltering', 'Texture filtering', 'Current filtering mode.', 'TM.getString(behavior, "TextureFiltering", "Keep Original")', G_MAPS),

  strExpr('TargetMode', 'Target mode', 'Active target mode.', 'TM.getString(behavior, "TargetMode", "All materials")', G_TARGET),
  numExpr('MaterialIndex', 'Material index', 'Target material index.', 'TM.getNumber(behavior, "MaterialIndex", 0)', G_TARGET),
  strExpr('MaterialName', 'Material name', 'Target material name.', 'TM.getString(behavior, "MaterialName", "")', G_TARGET),
  strExpr('MeshName', 'Mesh name', 'Target mesh name.', 'TM.getString(behavior, "MeshName", "")', G_TARGET),

  // Diagnostics
  cond('IsCorePresent', 'Material 3D Core is present', '_PARAM0_ has Material 3D Core active on this object',
    'True when Material 3D Core is attached and has initialized the material pipeline.',
    [],
    '(() => {\n' +
    '  const root = (typeof object.get3DRendererObject === "function") ? object.get3DRendererObject() : null;\n' +
    '  return !!(root && gdjs.__materialController3D && gdjs.__materialController3D.hasCore(object, root));\n' +
    '})()', G_DIAG),
  strExpr('State', 'Contributor state', 'State of the texture maps contributor ("Ready", "WaitingForCore", "Failed").',
    'TM.stateOf(behavior).state', G_DIAG),
  strExpr('LastError', 'Last error', 'Last error encountered by this behavior.',
    'TM.stateOf(behavior).error', G_DIAG),
];

const prop = (name, type, label, description, defaultValue, extra = {}) => ({
  name,
  type,
  label,
  description,
  value: String(defaultValue),
  ...(extra.extraInformation ? { extraInformation: extra.extraInformation } : {}),
  ...(extra.group ? { group: extra.group } : {}),
});

const propertyDescriptors = [
  prop('AlbedoMap', 'Resource', 'Albedo / base colour map', 'Base colour texture map.', '', { extraInformation: ['image'], group: G_MAPS }),
  prop('NormalMap', 'Resource', 'Normal map', 'Tangent-space normal map.', '', { extraInformation: ['image'], group: G_MAPS }),
  prop('NormalScale', 'Number', 'Normal scale', 'Strength of the normal map displacement.', '1', { group: G_MAPS }),
  prop('RoughnessMap', 'Resource', 'Roughness map', 'Per-pixel roughness map.', '', { extraInformation: ['image'], group: G_MAPS }),
  prop('MetalnessMap', 'Resource', 'Metalness map', 'Per-pixel metalness map.', '', { extraInformation: ['image'], group: G_MAPS }),
  prop('AOMap', 'Resource', 'Ambient occlusion map', 'Baked occlusion map (uses second UV set if present, aliases UV1 if single-UV).', '', { extraInformation: ['image'], group: G_MAPS }),
  prop('AOIntensity', 'Number', 'AO intensity', 'How strongly the ambient occlusion map darkens crevices.', '1', { group: G_MAPS }),
  prop('EmissiveMap', 'Resource', 'Emissive map', 'Self-illumination / glow texture map.', '', { extraInformation: ['image'], group: G_MAPS }),
  prop('TextureFiltering', 'Choice', 'Texture filtering', 'Nearest for pixel art, Linear for smooth.', 'Keep Original', { extraInformation: FILTER_MODES, group: G_MAPS }),

  prop('TargetMode', 'Choice', 'Target mode', 'Which materials on the object this behavior manages.', 'All materials', { extraInformation: TARGET_MODES, group: G_TARGET }),
  prop('MaterialIndex', 'Number', 'Material index', 'Slot index to target when Target Mode is "Material index" (0-based).', '0', { group: G_TARGET }),
  prop('MaterialName', 'String', 'Material name', 'Material name to match when Target Mode is "Material name".', '', { group: G_TARGET }),
  prop('MeshName', 'String', 'Mesh name', 'Mesh name to match when Target Mode is "Mesh name".', '', { group: G_TARGET }),
];

const behavior = {
  name: BEHAVIOR_NAME,
  fullName: 'Texture Maps 3D',
  description: 'Applies or overrides loose texture maps (Albedo, Normal, Roughness, Metalness, AO, Emissive) on Material 3D Core.',
  objectType: '',
  propertyDescriptors,
  eventsFunctions: behaviorFunctions,
};

const extension = {
  author: 'Christopher Monhollen (Twillion)',
  category: '3D',
  extensionNamespace: '',
  fullName: 'Material 3D: Texture Maps',
  name: EXTENSION_NAME,
  version: '1.0.0',
  shortDescription: 'Loose texture map loader and slot overrides (Albedo, Normal, Roughness, Metalness, AO, Emissive) for Material 3D Core.',
  description: `**Material 3D: Texture Maps** is a companion extension to **Material 3D: Core**.

### What it does
- Assigns or swaps loose 2D image maps on 3D objects:
  - **Albedo / Base colour map**
  - **Normal map & normal scale**
  - **Roughness & Metalness maps**
  - **Ambient Occlusion map & intensity** (with automatic UV1 aliasing)
  - **Emissive glow map**
- Texture filtering modes: Nearest (pixel-art) or Linear.
- Automatically inherits **Anisotropic Filtering** configured on the parent **Material 3D: Core** extension.
- Requires **Material 3D: Core** on the target object.`,
  helpPath: '',
  iconUrl: iconUrl,
  previewIconUrl: iconUrl,
  tags: ['3D', 'material', 'texture', 'normal map', 'albedo', 'PBR', 'maps'],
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
      events: [{ type: 'BuiltinCommonInstructions::JsCode', inlineCode: rawRuntime }],
      parameters: [],
    },
  ],
  eventsFunctionsFolderStructure: { folderName: '__ROOT', children: [] },
  eventsBasedBehaviors: [behavior],
  eventsBasedObjects: [],
};

const json = JSON.stringify(extension, null, 2);
const out = path.join(here, 'MaterialTextureMaps3D.json');
fs.writeFileSync(out, json, 'utf8');

const counts = behavior.eventsFunctions.reduce((acc, f) => {
  const k = f.private ? 'lifecycle' : f.functionType;
  acc[k] = (acc[k] || 0) + 1;
  return acc;
}, {});

console.log(`========================================`);
console.log(` Successfully built ${path.basename(out)}`);
console.log(` Output size:        ${(json.length / 1024).toFixed(1)} KB`);
console.log(` TextureMaps3D:      ${propertyDescriptors.length} props, ${JSON.stringify(counts)}`);
console.log(`========================================`);
