/**
 * build-extension.mjs — Builds MaterialWetness3D.json
 * Run: node 3D/MaterialWetness3D/build-extension.mjs
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

const rawRuntime = fs.readFileSync(path.join(here, 'WetMaterial3D.runtime.js'), 'utf8');
const iconSvg = fs.readFileSync(path.join(here, 'icon.svg'), 'utf8');
const iconUrl = 'data:image/svg+xml;base64,' + Buffer.from(iconSvg, 'utf8').toString('base64');

const EXTENSION_NAME = 'MaterialWetness3D';
const BEHAVIOR_NAME = 'WetMaterial3D';
const WET_BEHAVIOR_TYPE = `${EXTENSION_NAME}::${BEHAVIOR_NAME}`;
const WET_NS = 'gdjs.__wetMaterial3D';

const WET_OB = [
  { name: 'Object', type: 'object', description: 'Object' },
  { name: 'Behavior', type: 'behavior', description: 'Behavior', supplementaryInformation: WET_BEHAVIOR_TYPE },
];

const num = (name, description, value = '') => ({
  name, type: 'expression', description, ...(value ? { defaultValue: value } : {}),
});
const str = (name, description) => ({ name, type: 'string', description });
const choiceParam = (name, description, options) => ({
  name, type: 'stringWithSelector', description,
  supplementaryInformation: JSON.stringify(options),
});

const TARGET_MODES = ['All materials', 'First material', 'Material index', 'Material name', 'Mesh name'];

const wfn = (name, fullName, sentence, description, functionType, parameters, code, opts = {}) => ({
  name, fullName, sentence, description, functionType,
  ...(opts.group ? { group: opts.group } : {}),
  private: opts.private === true,
  parameters: [...WET_OB, ...parameters],
  events: [{
    type: 'BuiltinCommonInstructions::JsCode',
    inlineCode: (opts.withRuntime ? rawRuntime + '\n' : '') + code,
    parameterObjects: 'Object',
  }],
});

const wetSetter = (prop, label) => wfn(
  `Set${prop}`, `Set ${label}`, `Set _PARAM0_ ${label} to _PARAM2_`, `Change ${label}.`,
  'Action', [num('Value', label)],
  `if (!${WET_NS}) return;\n` +
  `var o = eventsFunctionContext.getObjects("Object"), n = eventsFunctionContext.getBehaviorName("Behavior");\n` +
  `for (var i = 0; i < o.length; i++) {\n` +
  `  var b = o[i].getBehavior(n);\n` +
  `  if (b) {\n` +
  `    b._set${prop}(eventsFunctionContext.getArgument("Value"));\n` +
  `    ${WET_NS}.sync(b, o[i]);\n` +
  `  }\n` +
  `}\n`, { group: 'Wet Surface' });

const wetFunctions = [
  wfn('doStepPreEvents', 'doStepPreEvents', '', '', 'Action', [],
    `var o = eventsFunctionContext.getObjects("Object");\n` +
    `if (!o.length) return;\n` +
    `var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `if (b && ${WET_NS}) ${WET_NS}.tick(b, o[0]);\n`,
    { withRuntime: true, private: true }),
  wfn('onDestroy', 'onDestroy', '', '', 'Action', [],
    `var o = eventsFunctionContext.getObjects("Object");\n` +
    `if (!o.length || !${WET_NS}) return;\n` +
    `var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `if (b) ${WET_NS}.dispose(b);\n`, { private: true }),

  wetSetter('Wetness', 'wetness'),
  wetSetter('Porosity', 'porosity'),
  wetSetter('WetRoughness', 'wet roughness'),
  wetSetter('DarkeningStrength', 'darkening strength'),

  wfn('Wetness', 'Wetness level', '', 'Current wetness level (0 to 1).', 'Expression', [],
    `var o = eventsFunctionContext.getObjects("Object"), out = 0;\n` +
    `if (o.length && ${WET_NS}) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b && b._getWetness) out = Number(b._getWetness());\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = out;\n`, { group: 'Wet Surface' }),
  wfn('Porosity', 'Porosity level', '', 'Current porosity level (0 to 1).', 'Expression', [],
    `var o = eventsFunctionContext.getObjects("Object"), out = 0.5;\n` +
    `if (o.length && ${WET_NS}) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b && b._getPorosity) out = Number(b._getPorosity());\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = out;\n`, { group: 'Wet Surface' }),

  wfn('IsReady', 'Wet material is ready', '_PARAM0_ wet material is ready', 'Contributor is attached to Core.', 'Condition', [],
    `var o = eventsFunctionContext.getObjects("Object"), r = false;\n` +
    `if (o.length && ${WET_NS}) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  r = !!b && ${WET_NS}.stateOf(b).state === "Ready";\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`, { group: 'Diagnostics' }),
  wfn('IsWet', 'Surface is wet', '_PARAM0_ surface is wet', 'True when wetness is above 0.', 'Condition', [],
    `var o = eventsFunctionContext.getObjects("Object"), r = false;\n` +
    `if (o.length && ${WET_NS}) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  r = !!b && ${WET_NS}.read(b).wetness > 0;\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`, { group: 'Diagnostics' }),
  wfn('IsCorePresent', 'Material 3D Core is present', '_PARAM0_ has Material 3D Core active',
    'True when Material 3D Core is active on this object.', 'Condition', [],
    `var o = eventsFunctionContext.getObjects("Object"), r = false;\n` +
    `if (o.length) {\n` +
    `  var root = (typeof o[0].get3DRendererObject === "function") ? o[0].get3DRendererObject() : null;\n` +
    `  r = !!(root && gdjs.__materialController3D && gdjs.__materialController3D.hasCore(o[0], root));\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`, { group: 'Diagnostics' }),

  wfn('State', 'Wet material state', '', 'Ready, WaitingForCore, or Uninitialized.', 'StringExpression', [],
    `var o = eventsFunctionContext.getObjects("Object"), r = "Uninitialized";\n` +
    `if (o.length && ${WET_NS}) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b) r = ${WET_NS}.stateOf(b).state;\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`, { group: 'Diagnostics' }),

  wfn('SetTargetMode', 'Set target mode', 'Set _PARAM0_ target mode to _PARAM2_', 'Which materials to drive.', 'Action',
    [choiceParam('Value', 'Target mode', TARGET_MODES)],
    `if (!${WET_NS}) return;\n` +
    `var o = eventsFunctionContext.getObjects("Object"), n = eventsFunctionContext.getBehaviorName("Behavior");\n` +
    `for (var i = 0; i < o.length; i++) {\n` +
    `  var b = o[i].getBehavior(n);\n` +
    `  if (b) {\n` +
    `    if (b._setTargetMode) b._setTargetMode(eventsFunctionContext.getArgument("Value"));\n` +
    `    ${WET_NS}.sync(b, o[i]);\n` +
    `  }\n` +
    `}\n`, { group: 'Targeting' }),
  wfn('SetMaterialIndex', 'Set material index', 'Set _PARAM0_ material index to _PARAM2_', 'Slot to target when Target Mode is "Material index".', 'Action',
    [num('Value', 'Material index')],
    `if (!${WET_NS}) return;\n` +
    `var o = eventsFunctionContext.getObjects("Object"), n = eventsFunctionContext.getBehaviorName("Behavior");\n` +
    `for (var i = 0; i < o.length; i++) {\n` +
    `  var b = o[i].getBehavior(n);\n` +
    `  if (b) {\n` +
    `    if (b._setMaterialIndex) b._setMaterialIndex(eventsFunctionContext.getArgument("Value"));\n` +
    `    ${WET_NS}.sync(b, o[i]);\n` +
    `  }\n` +
    `}\n`, { group: 'Targeting' }),
  wfn('SetMaterialName', 'Set material name', 'Set _PARAM0_ material name to _PARAM2_', 'Name to match when Target Mode is "Material name".', 'Action',
    [str('Value', 'Material name')],
    `if (!${WET_NS}) return;\n` +
    `var o = eventsFunctionContext.getObjects("Object"), n = eventsFunctionContext.getBehaviorName("Behavior");\n` +
    `for (var i = 0; i < o.length; i++) {\n` +
    `  var b = o[i].getBehavior(n);\n` +
    `  if (b) {\n` +
    `    if (b._setMaterialName) b._setMaterialName(eventsFunctionContext.getArgument("Value"));\n` +
    `    ${WET_NS}.sync(b, o[i]);\n` +
    `  }\n` +
    `}\n`, { group: 'Targeting' }),
  wfn('SetMeshName', 'Set mesh name', 'Set _PARAM0_ mesh name to _PARAM2_', 'Name to match when Target Mode is "Mesh name".', 'Action',
    [str('Value', 'Mesh name')],
    `if (!${WET_NS}) return;\n` +
    `var o = eventsFunctionContext.getObjects("Object"), n = eventsFunctionContext.getBehaviorName("Behavior");\n` +
    `for (var i = 0; i < o.length; i++) {\n` +
    `  var b = o[i].getBehavior(n);\n` +
    `  if (b) {\n` +
    `    if (b._setMeshName) b._setMeshName(eventsFunctionContext.getArgument("Value"));\n` +
    `    ${WET_NS}.sync(b, o[i]);\n` +
    `  }\n` +
    `}\n`, { group: 'Targeting' }),

  wfn('TargetMode', 'Target mode', '', 'Active targeting mode.', 'StringExpression', [],
    `var o = eventsFunctionContext.getObjects("Object"), out = "All materials";\n` +
    `if (o.length) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b && b._getTargetMode) out = String(b._getTargetMode());\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = out;\n`, { group: 'Diagnostics' }),
  wfn('MaterialIndex', 'Target material index', '', 'Target slot index.', 'Expression', [],
    `var o = eventsFunctionContext.getObjects("Object"), out = 0;\n` +
    `if (o.length) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b && b._getMaterialIndex) out = Number(b._getMaterialIndex());\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = out;\n`, { group: 'Diagnostics' }),
  wfn('MaterialName', 'Target material name', '', 'Target material name.', 'StringExpression', [],
    `var o = eventsFunctionContext.getObjects("Object"), out = "";\n` +
    `if (o.length) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b && b._getMaterialName) out = String(b._getMaterialName());\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = out;\n`, { group: 'Diagnostics' }),
  wfn('MeshName', 'Target mesh name', '', 'Target mesh name.', 'StringExpression', [],
    `var o = eventsFunctionContext.getObjects("Object"), out = "";\n` +
    `if (o.length) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b && b._getMeshName) out = String(b._getMeshName());\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = out;\n`, { group: 'Diagnostics' }),
];

const prop = (name, type, label, description, defaultValue, extra = {}) => ({
  name, type, label, description, value: String(defaultValue),
  ...(extra.extraInformation ? { extraInformation: extra.extraInformation } : {}),
  ...(extra.group ? { group: extra.group } : {}),
});

const propertyDescriptors = [
  prop('Wetness', 'Number', 'Wetness', 'Wetness amount (0 is dry, 1 is soaked).', '0', { group: 'Wet Surface' }),
  prop('Porosity', 'Number', 'Porosity', 'How strongly the surface darkens when wet (0 for metal, 0.5-0.9 for stone/concrete).', '0.5', { group: 'Wet Surface' }),
  prop('WetRoughness', 'Number', 'Wet roughness', 'Roughness target when fully wet (water mirror film is ~0.02).', '0.02', { group: 'Wet Surface' }),
  prop('DarkeningStrength', 'Number', 'Darkening strength', 'Maximum porous darkening factor (default 0.35).', '0.35', { group: 'Wet Surface' }),

  prop('TargetMode', 'Choice', 'Target mode', 'Which materials on the object this behavior manages.', 'All materials', { extraInformation: TARGET_MODES, group: 'Targeting' }),
  prop('MaterialIndex', 'Number', 'Material index', 'Slot index to target when Target Mode is "Material index" (0-based).', '0', { group: 'Targeting' }),
  prop('MaterialName', 'String', 'Material name', 'Material name to match when Target Mode is "Material name".', '', { group: 'Targeting' }),
  prop('MeshName', 'String', 'Mesh name', 'Mesh name to match when Target Mode is "Mesh name".', '', { group: 'Targeting' }),
];

const behavior = {
  name: BEHAVIOR_NAME,
  fullName: 'Wet Material 3D',
  description: 'Adds non-compounding wet surface darkening and roughness to Material 3D Core.',
  objectType: '',
  propertyDescriptors,
  eventsFunctions: wetFunctions,
};

const extension = {
  author: 'Christopher Monhollen (Twillion)',
  category: '3D',
  extensionNamespace: '',
  fullName: 'Material 3D: Wet Surface',
  name: EXTENSION_NAME,
  version: '1.0.0',
  shortDescription: 'Adds dynamic wetness darkening, porosity, and wet surface roughness to Material 3D Core.',
  description: `**Material 3D: Wet Surface** adds physical wetness and water films to 3D materials.

### Features
- **Porous Surface Darkening:** Simulates water filling microscopic pores ($albedo \\times (1 - wetness \\times porosity \\times 0.35)$).
- **Water Film Gloss:** Drives surface roughness toward smooth water ($0.02$).
- **Non-Compounding Dry Baseline:** Prevents cumulative darkening across frames or rebuilds.
- Set **Porosity to 0** for impermeable materials like polished metals (goes glossy without darkening).
- Requires **Material 3D: Core** on the target object.`,
  helpPath: '',
  iconUrl: iconUrl,
  previewIconUrl: iconUrl,
  tags: ['3D', 'material', 'wet', 'water', 'rain', 'puddle', 'roughness', 'PBR'],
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
const out = path.join(here, 'MaterialWetness3D.json');
fs.writeFileSync(out, json, 'utf8');

const counts = behavior.eventsFunctions.reduce((acc, f) => {
  const k = f.private ? 'lifecycle' : f.functionType;
  acc[k] = (acc[k] || 0) + 1;
  return acc;
}, {});

console.log(`========================================`);
console.log(` Successfully built ${path.basename(out)}`);
console.log(` Output size:        ${(json.length / 1024).toFixed(1)} KB`);
console.log(` WetMaterial3D:      ${propertyDescriptors.length} props, ${JSON.stringify(counts)}`);
console.log(`========================================`);
