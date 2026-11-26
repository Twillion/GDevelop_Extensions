/**
 * build-extension.mjs — Builds MaterialPosterize3D.json
 * Run: node Materials/MaterialMaster/sub_extensions/MaterialPosterize3D/build-extension.mjs
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

const rawRuntime = fs.readFileSync(path.join(here, 'PosterizeMaterial3D.runtime.js'), 'utf8');
const iconSvg = fs.readFileSync(path.join(here, 'icon.svg'), 'utf8');
const iconUrl = 'data:image/svg+xml;base64,' + Buffer.from(iconSvg, 'utf8').toString('base64');

const EXTENSION_NAME = 'MaterialPosterize3D';
const BEHAVIOR_NAME = 'PosterizeMaterial3D';
const BEHAVIOR_TYPE = `${EXTENSION_NAME}::${BEHAVIOR_NAME}`;
const NS = 'gdjs.__posterizeMaterial3D';

const OB = [
  { name: 'Object', type: 'object', description: 'Object' },
  { name: 'Behavior', type: 'behavior', description: 'Behavior', supplementaryInformation: BEHAVIOR_TYPE },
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

// ── Helper: build a behaviour function descriptor ──────────────────────────
const bfn = (name, fullName, sentence, description, functionType, parameters, code, opts = {}) => ({
  name, fullName, sentence, description, functionType,
  ...(opts.group ? { group: opts.group } : {}),
  private: opts.private === true,
  parameters: [...OB, ...parameters],
  events: [{
    type: 'BuiltinCommonInstructions::JsCode',
    inlineCode: (opts.withRuntime ? rawRuntime + '\n' : '') + code,
    parameterObjects: 'Object',
  }],
});

// ── Setter factory ─────────────────────────────────────────────────────────
const posterizeSetter = (prop, label) => bfn(
  `Set${prop}`, `Set ${label}`, `Set _PARAM0_ ${label} to _PARAM2_`, `Change ${label}.`,
  'Action', [num('Value', label)],
  `if (!${NS}) return;\n` +
  `var o = eventsFunctionContext.getObjects("Object"), n = eventsFunctionContext.getBehaviorName("Behavior");\n` +
  `for (var i = 0; i < o.length; i++) {\n` +
  `  var b = o[i].getBehavior(n);\n` +
  `  if (b) {\n` +
  `    b._set${prop}(eventsFunctionContext.getArgument("Value"));\n` +
  `    ${NS}.sync(b, o[i]);\n` +
  `  }\n` +
  `}\n`, { group: 'Posterize' });

// ── All behaviour functions ────────────────────────────────────────────────
const behaviorFunctions = [
  // Lifecycle (private)
  bfn('doStepPreEvents', 'doStepPreEvents', '', '', 'Action', [],
    `var o = eventsFunctionContext.getObjects("Object");\n` +
    `if (!o.length) return;\n` +
    `var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `if (b && ${NS}) ${NS}.tick(b, o[0]);\n`,
    { withRuntime: true, private: true }),
  bfn('onDestroy', 'onDestroy', '', '', 'Action', [],
    `var o = eventsFunctionContext.getObjects("Object");\n` +
    `if (!o.length || !${NS}) return;\n` +
    `var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `if (b) ${NS}.dispose(b);\n`, { private: true }),

  // Setters
  posterizeSetter('Levels', 'posterize levels'),
  posterizeSetter('Strength', 'posterize strength'),

  // Toggle enabled
  bfn('SetEnabled', 'Enable posterize', 'Set _PARAM0_ posterize enabled to _PARAM2_', 'Enable or disable the posterize effect.',
    'Action', [num('Value', 'Enabled (0 or 1)')],
    `if (!${NS}) return;\n` +
    `var o = eventsFunctionContext.getObjects("Object"), n = eventsFunctionContext.getBehaviorName("Behavior");\n` +
    `for (var i = 0; i < o.length; i++) {\n` +
    `  var b = o[i].getBehavior(n);\n` +
    `  if (b) {\n` +
    `    b._setEnabled(eventsFunctionContext.getArgument("Value"));\n` +
    `    ${NS}.sync(b, o[i]);\n` +
    `  }\n` +
    `}\n`, { group: 'Posterize' }),

  // Expressions
  bfn('Levels', 'Posterize levels', '', 'Current number of colour bands.', 'Expression', [],
    `var o = eventsFunctionContext.getObjects("Object"), out = 4;\n` +
    `if (o.length && ${NS}) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b && b._getLevels) out = Number(b._getLevels());\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = out;\n`, { group: 'Posterize' }),
  bfn('Strength', 'Posterize strength', '', 'Current blend strength (0 = original, 1 = fully posterized).', 'Expression', [],
    `var o = eventsFunctionContext.getObjects("Object"), out = 1;\n` +
    `if (o.length && ${NS}) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b && b._getStrength) out = Number(b._getStrength());\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = out;\n`, { group: 'Posterize' }),

  // Conditions
  bfn('IsReady', 'Posterize material is ready', '_PARAM0_ posterize material is ready',
    'Contributor is attached to Core.', 'Condition', [],
    `var o = eventsFunctionContext.getObjects("Object"), r = false;\n` +
    `if (o.length && ${NS}) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  r = !!b && ${NS}.stateOf(b).state === "Ready";\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`, { group: 'Diagnostics' }),
  bfn('IsEnabled', 'Posterize is enabled', '_PARAM0_ posterize is enabled',
    'True when the posterize effect is active.', 'Condition', [],
    `var o = eventsFunctionContext.getObjects("Object"), r = false;\n` +
    `if (o.length && ${NS}) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  r = !!b && ${NS}.read(b).enabled;\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`, { group: 'Diagnostics' }),
  bfn('IsCorePresent', 'Material 3D Core is present', '_PARAM0_ has Material 3D Core active',
    'True when Material 3D Core is active on this object.', 'Condition', [],
    `var o = eventsFunctionContext.getObjects("Object"), r = false;\n` +
    `if (o.length) {\n` +
    `  var root = (typeof o[0].get3DRendererObject === "function") ? o[0].get3DRendererObject() : null;\n` +
    `  r = !!(root && gdjs.__materialController3D && gdjs.__materialController3D.hasCore(o[0], root));\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`, { group: 'Diagnostics' }),

  bfn('State', 'Posterize material state', '', 'Ready, WaitingForCore, or Uninitialized.', 'StringExpression', [],
    `var o = eventsFunctionContext.getObjects("Object"), r = "Uninitialized";\n` +
    `if (o.length && ${NS}) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b) r = ${NS}.stateOf(b).state;\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`, { group: 'Diagnostics' }),

  // Targeting actions
  bfn('SetTargetMode', 'Set target mode', 'Set _PARAM0_ target mode to _PARAM2_', 'Which materials to drive.', 'Action',
    [choiceParam('Value', 'Target mode', TARGET_MODES)],
    `if (!${NS}) return;\n` +
    `var o = eventsFunctionContext.getObjects("Object"), n = eventsFunctionContext.getBehaviorName("Behavior");\n` +
    `for (var i = 0; i < o.length; i++) {\n` +
    `  var b = o[i].getBehavior(n);\n` +
    `  if (b) {\n` +
    `    if (b._setTargetMode) b._setTargetMode(eventsFunctionContext.getArgument("Value"));\n` +
    `    ${NS}.sync(b, o[i]);\n` +
    `  }\n` +
    `}\n`, { group: 'Targeting' }),
  bfn('SetMaterialIndex', 'Set material index', 'Set _PARAM0_ material index to _PARAM2_',
    'Slot to target when Target Mode is "Material index".', 'Action', [num('Value', 'Material index')],
    `if (!${NS}) return;\n` +
    `var o = eventsFunctionContext.getObjects("Object"), n = eventsFunctionContext.getBehaviorName("Behavior");\n` +
    `for (var i = 0; i < o.length; i++) {\n` +
    `  var b = o[i].getBehavior(n);\n` +
    `  if (b) {\n` +
    `    if (b._setMaterialIndex) b._setMaterialIndex(eventsFunctionContext.getArgument("Value"));\n` +
    `    ${NS}.sync(b, o[i]);\n` +
    `  }\n` +
    `}\n`, { group: 'Targeting' }),
  bfn('SetMaterialName', 'Set material name', 'Set _PARAM0_ material name to _PARAM2_',
    'Name to match when Target Mode is "Material name".', 'Action', [str('Value', 'Material name')],
    `if (!${NS}) return;\n` +
    `var o = eventsFunctionContext.getObjects("Object"), n = eventsFunctionContext.getBehaviorName("Behavior");\n` +
    `for (var i = 0; i < o.length; i++) {\n` +
    `  var b = o[i].getBehavior(n);\n` +
    `  if (b) {\n` +
    `    if (b._setMaterialName) b._setMaterialName(eventsFunctionContext.getArgument("Value"));\n` +
    `    ${NS}.sync(b, o[i]);\n` +
    `  }\n` +
    `}\n`, { group: 'Targeting' }),
  bfn('SetMeshName', 'Set mesh name', 'Set _PARAM0_ mesh name to _PARAM2_',
    'Name to match when Target Mode is "Mesh name".', 'Action', [str('Value', 'Mesh name')],
    `if (!${NS}) return;\n` +
    `var o = eventsFunctionContext.getObjects("Object"), n = eventsFunctionContext.getBehaviorName("Behavior");\n` +
    `for (var i = 0; i < o.length; i++) {\n` +
    `  var b = o[i].getBehavior(n);\n` +
    `  if (b) {\n` +
    `    if (b._setMeshName) b._setMeshName(eventsFunctionContext.getArgument("Value"));\n` +
    `    ${NS}.sync(b, o[i]);\n` +
    `  }\n` +
    `}\n`, { group: 'Targeting' }),

  // Targeting expressions
  bfn('TargetMode', 'Target mode', '', 'Active targeting mode.', 'StringExpression', [],
    `var o = eventsFunctionContext.getObjects("Object"), out = "All materials";\n` +
    `if (o.length) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b && b._getTargetMode) out = String(b._getTargetMode());\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = out;\n`, { group: 'Diagnostics' }),
  bfn('MaterialIndex', 'Target material index', '', 'Target slot index.', 'Expression', [],
    `var o = eventsFunctionContext.getObjects("Object"), out = 0;\n` +
    `if (o.length) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b && b._getMaterialIndex) out = Number(b._getMaterialIndex());\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = out;\n`, { group: 'Diagnostics' }),
  bfn('MaterialName', 'Target material name', '', 'Target material name.', 'StringExpression', [],
    `var o = eventsFunctionContext.getObjects("Object"), out = "";\n` +
    `if (o.length) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b && b._getMaterialName) out = String(b._getMaterialName());\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = out;\n`, { group: 'Diagnostics' }),
  bfn('MeshName', 'Target mesh name', '', 'Target mesh name.', 'StringExpression', [],
    `var o = eventsFunctionContext.getObjects("Object"), out = "";\n` +
    `if (o.length) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b && b._getMeshName) out = String(b._getMeshName());\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = out;\n`, { group: 'Diagnostics' }),
];

// ── Properties ─────────────────────────────────────────────────────────────
const prop = (name, type, label, description, defaultValue, extra = {}) => ({
  name, type, label, description, value: String(defaultValue),
  ...(extra.extraInformation ? { extraInformation: extra.extraInformation } : {}),
  ...(extra.group ? { group: extra.group } : {}),
});

const propertyDescriptors = [
  prop('Enabled', 'Boolean', 'Enabled', 'Enable or disable the posterize effect.', 'true', { group: 'Posterize' }),
  prop('Levels', 'Number', 'Levels', 'Number of discrete colour bands per channel (2 = silhouette, 4 = comic, 8+ = subtle).', '4', { group: 'Posterize' }),
  prop('Strength', 'Number', 'Strength', 'Blend between original (0) and fully posterized (1).', '1', { group: 'Posterize' }),

  prop('TargetMode', 'Choice', 'Target mode', 'Which materials on the object this behavior manages.', 'All materials', { extraInformation: TARGET_MODES, group: 'Targeting' }),
  prop('MaterialIndex', 'Number', 'Material index', 'Slot index to target when Target Mode is "Material index" (0-based).', '0', { group: 'Targeting' }),
  prop('MaterialName', 'String', 'Material name', 'Material name to match when Target Mode is "Material name".', '', { group: 'Targeting' }),
  prop('MeshName', 'String', 'Mesh name', 'Mesh name to match when Target Mode is "Mesh name".', '', { group: 'Targeting' }),
];

// ── Behavior descriptor ────────────────────────────────────────────────────
const behavior = {
  name: BEHAVIOR_NAME,
  fullName: 'Posterize Material 3D',
  description: 'Quantises surface colours into discrete bands for stylised or cel-shaded looks via Material 3D Core.',
  objectType: '',
  propertyDescriptors,
  eventsFunctions: behaviorFunctions,
};

// ── Extension descriptor ───────────────────────────────────────────────────
const extension = {
  author: 'Christopher Monhollen (Twillion)',
  category: '3D',
  extensionNamespace: '',
  fullName: 'Material 3D: Posterize',
  name: EXTENSION_NAME,
  version: '1.0.0',
  shortDescription: 'Quantises per-material fragment colours into discrete bands for stylised, cel-shaded, or retro looks.',
  description: `**Material 3D: Posterize** adds per-material colour quantisation (posterization) to 3D objects.

### Features
- **Adjustable Levels:** Choose 2 (stark silhouette) through 256 (nearly invisible) colour bands per channel.
- **Blend Strength:** Smoothly fade between the original surface and the posterized result.
- **Per-Object Control:** Posterize specific characters, props, or meshes while leaving others photorealistic.
- **ShaderChain Integration:** Composes cleanly with all other Material 3D sub-extensions.
- Requires **Material 3D: Core** on the target object.`,
  helpPath: '',
  iconUrl: iconUrl,
  previewIconUrl: iconUrl,
  tags: ['3D', 'material', 'posterize', 'cel', 'toon', 'stylized', 'retro', 'colour', 'quantize'],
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

// ── Write output ───────────────────────────────────────────────────────────
const json = JSON.stringify(extension, null, 2);
const out = path.join(here, 'MaterialPosterize3D.json');
fs.writeFileSync(out, json, 'utf8');

const counts = behavior.eventsFunctions.reduce((acc, f) => {
  const k = f.private ? 'lifecycle' : f.functionType;
  acc[k] = (acc[k] || 0) + 1;
  return acc;
}, {});

console.log(`========================================`);
console.log(` Successfully built ${path.basename(out)}`);
console.log(` Output size:        ${(json.length / 1024).toFixed(1)} KB`);
console.log(` PosterizeMaterial3D: ${propertyDescriptors.length} props, ${JSON.stringify(counts)}`);
console.log(`========================================`);
