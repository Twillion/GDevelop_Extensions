/**
 * build-extension.mjs — Builds MaterialDissolve3D.json
 * Run: node Materials/MaterialMaster/sub_extensions/MaterialDissolve3D/build-extension.mjs
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

const rawRuntime = fs.readFileSync(path.join(here, 'DissolveMaterial3D.runtime.js'), 'utf8');
const iconSvg = fs.readFileSync(path.join(here, 'icon.svg'), 'utf8');
const iconUrl = 'data:image/svg+xml;base64,' + Buffer.from(iconSvg, 'utf8').toString('base64');

const EXTENSION_NAME = 'MaterialDissolve3D';
const BEHAVIOR_NAME = 'DissolveMaterial3D';
const BEHAVIOR_TYPE = `${EXTENSION_NAME}::${BEHAVIOR_NAME}`;
const NS = 'gdjs.__dissolveMaterial3D';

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

const TARGET_MODES = ['All materials', 'First material', 'Material index', 'Material name', 'Mesh name'];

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

function optsGroup(prop) {
  if (['TargetMode', 'MaterialIndex', 'MaterialName', 'MeshName'].includes(prop)) return 'Targeting';
  return 'Dissolve';
}

const dissolveSetter = (prop, label, type = 'num', options = null) => bfn(
  `Set${prop}`, `Set ${label}`, `Set _PARAM0_ ${label} to _PARAM2_`, `Change ${label}.`,
  'Action',
  [options ? choiceParam('Value', label, options) : (type === 'color' ? color('Value', label) : (type === 'str' ? str('Value', label) : (type === 'bool' ? bool('Value', label) : num('Value', label))))],
  `if (!${NS}) return;\n` +
  `var o = eventsFunctionContext.getObjects("Object"), n = eventsFunctionContext.getBehaviorName("Behavior");\n` +
  `for (var i = 0; i < o.length; i++) {\n` +
  `  var b = o[i].getBehavior(n);\n` +
  `  if (b) {\n` +
  `    b._set${prop}(eventsFunctionContext.getArgument("Value"));\n` +
  `    ${NS}.sync(b, o[i]);\n` +
  `  }\n` +
  `}\n`, { group: optsGroup(prop) });

const behaviorFunctions = [
  // Lifecycle
  bfn('doStepPreEvents', 'doStepPreEvents', '', '', 'Action', [],
    `var o = eventsFunctionContext.getObjects("Object");\n` +
    `if (!o.length || !${NS}) return;\n` +
    `var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `if (b) {\n` +
    `  var dt = (typeof runtimeScene !== 'undefined' && runtimeScene.getTimeManager)\n` +
    `    ? (runtimeScene.getTimeManager().getElapsedTime() / 1000)\n` +
    `    : 0.016666;\n` +
    `  ${NS}.tick(b, o[0], dt);\n` +
    `}\n`,
    { withRuntime: true, private: true }),

  bfn('onDestroy', 'onDestroy', '', '', 'Action', [],
    `var o = eventsFunctionContext.getObjects("Object");\n` +
    `if (!o.length || !${NS}) return;\n` +
    `var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `if (b) ${NS}.dispose(b);\n`,
    { private: true }),

  // Setters
  dissolveSetter('Enabled', 'dissolve enabled', 'bool'),
  dissolveSetter('Threshold', 'dissolve threshold', 'num'),
  dissolveSetter('EdgeWidth', 'burn edge width', 'num'),
  dissolveSetter('EdgeColor', 'burn edge color', 'color'),
  dissolveSetter('EdgeGlow', 'burn edge glow', 'num'),
  dissolveSetter('NoiseScale', 'noise scale', 'num'),
  dissolveSetter('Seed', 'noise seed', 'num'),

  dissolveSetter('TargetMode', 'target mode', 'choice', TARGET_MODES),
  dissolveSetter('MaterialIndex', 'material index', 'num'),
  dissolveSetter('MaterialName', 'material name', 'str'),
  dissolveSetter('MeshName', 'mesh name', 'str'),

  // Conditions
  bfn('IsEnabled', 'Is enabled', '_PARAM0_ dissolve is enabled',
    'True if dissolve is enabled on this object.', 'Condition', [],
    `var o = eventsFunctionContext.getObjects("Object"), r = false;\n` +
    `if (o.length) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b && b._getEnabled) r = !!b._getEnabled();\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`, { group: 'Dissolve' }),

  bfn('IsDissolving', 'Is actively dissolving', '_PARAM0_ is actively dissolving',
    'True if dissolve is currently between 0.0 (exclusive) and 1.0 (exclusive).', 'Condition', [],
    `var o = eventsFunctionContext.getObjects("Object"), r = false;\n` +
    `if (o.length) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b && b._getEnabled && b._getEnabled() && b._getThreshold) {\n` +
    `    var t = Number(b._getThreshold());\n` +
    `    r = t > 0.0 && t < 1.0;\n` +
    `  }\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`, { group: 'Dissolve' }),

  bfn('IsFullyDissolved', 'Is fully dissolved', '_PARAM0_ is completely dissolved away',
    'True if dissolve threshold is at or above 1.0.', 'Condition', [],
    `var o = eventsFunctionContext.getObjects("Object"), r = false;\n` +
    `if (o.length) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b && b._getEnabled && b._getEnabled() && b._getThreshold) {\n` +
    `    r = Number(b._getThreshold()) >= 1.0;\n` +
    `  }\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`, { group: 'Dissolve' }),

  bfn('IsCorePresent', 'Material 3D Core is present', '_PARAM0_ has Material 3D Core active',
    'True when Material 3D Core is active on this object.', 'Condition', [],
    `var o = eventsFunctionContext.getObjects("Object"), r = false;\n` +
    `if (o.length) {\n` +
    `  var root = (typeof o[0].get3DRendererObject === "function") ? o[0].get3DRendererObject() : null;\n` +
    `  r = !!(root && gdjs.__materialController3D && gdjs.__materialController3D.hasCore(o[0], root));\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`, { group: 'Diagnostics' }),

  // Expressions
  bfn('Threshold', 'Dissolve threshold', '', 'Current dissolve threshold (0.0 to 1.0).', 'Expression', [],
    `var o = eventsFunctionContext.getObjects("Object"), r = 0.0;\n` +
    `if (o.length) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b && b._getThreshold) r = Number(b._getThreshold());\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`, { group: 'Dissolve' }),

  bfn('EdgeWidth', 'Burn edge width', '', 'Current burn edge width.', 'Expression', [],
    `var o = eventsFunctionContext.getObjects("Object"), r = 0.05;\n` +
    `if (o.length) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b && b._getEdgeWidth) r = Number(b._getEdgeWidth());\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`, { group: 'Dissolve' }),

  bfn('EdgeGlow', 'Burn edge glow', '', 'Current burn edge emissive glow multiplier.', 'Expression', [],
    `var o = eventsFunctionContext.getObjects("Object"), r = 5.0;\n` +
    `if (o.length) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b && b._getEdgeGlow) r = Number(b._getEdgeGlow());\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`, { group: 'Dissolve' }),

  bfn('NoiseScale', 'Noise scale', '', 'Current noise frequency/scale.', 'Expression', [],
    `var o = eventsFunctionContext.getObjects("Object"), r = 12.0;\n` +
    `if (o.length) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b && b._getNoiseScale) r = Number(b._getNoiseScale());\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`, { group: 'Dissolve' }),

  bfn('Seed', 'Noise seed', '', 'Current random seed offset.', 'Expression', [],
    `var o = eventsFunctionContext.getObjects("Object"), r = 0.0;\n` +
    `if (o.length) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b && b._getSeed) r = Number(b._getSeed());\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`, { group: 'Dissolve' }),

  bfn('EdgeColor', 'Burn edge color', '', 'Current burn edge color string (R;G;B).', 'StringExpression', [],
    `var o = eventsFunctionContext.getObjects("Object"), r = "255;80;10";\n` +
    `if (o.length) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b && b._getEdgeColor) r = String(b._getEdgeColor());\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`, { group: 'Dissolve' }),

  bfn('State', 'State', '', 'Diagnostic status of the dissolve contributor.', 'StringExpression', [],
    `var o = eventsFunctionContext.getObjects("Object"), r = "Uninitialized";\n` +
    `if (o.length && ${NS}) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b) r = ${NS}.stateOf(b).state || "Uninitialized";\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`, { group: 'Diagnostics' }),
];

const prop = (name, type, label, description, defaultValue, extra = {}) => ({
  name, type, label, description, value: String(defaultValue),
  ...(extra.extraInformation ? { extraInformation: extra.extraInformation } : {}),
  ...(extra.group ? { group: extra.group } : {}),
});

const propertyDescriptors = [
  prop('Enabled', 'Boolean', 'Enabled', 'Enable or disable dissolve effect.', 'true', { group: 'Dissolve' }),
  prop('Threshold', 'Number', 'Dissolve threshold', 'Amount of dissolution from 0.0 (fully solid) to 1.0 (completely disintegrated).', '0.0', { group: 'Dissolve' }),
  prop('EdgeWidth', 'Number', 'Burn edge width', 'Thickness of the glowing burn border (0.001 to 0.2).', '0.05', { group: 'Dissolve' }),
  prop('EdgeColor', 'Color', 'Burn edge color', 'Emissive color of the burn edge (fiery orange default: 255;80;10).', '255;80;10', { group: 'Dissolve' }),
  prop('EdgeGlow', 'Number', 'Burn edge glow', 'Emissive brightness multiplier for bloom (0 to 20).', '5.0', { group: 'Dissolve' }),
  prop('NoiseScale', 'Number', 'Noise frequency', 'Spatial scale of procedural 3D noise (higher values produce finer, smaller burn holes).', '12.0', { group: 'Dissolve' }),
  prop('Seed', 'Number', 'Noise seed', 'Seed offset to vary the dissolution pattern across different instances.', '0.0', { group: 'Dissolve' }),

  prop('TargetMode', 'Choice', 'Target mode', 'Which materials on the object to apply to.', 'All materials', {
    extraInformation: TARGET_MODES, group: 'Targeting',
  }),
  prop('MaterialIndex', 'Number', 'Material slot index', 'Used when Target mode is "Material index". 0 is first slot.', '0', { group: 'Targeting' }),
  prop('MaterialName', 'String', 'Material name', 'Used when Target mode is "Material name". Matches authored .glb material name.', '', { group: 'Targeting' }),
  prop('MeshName', 'String', 'Mesh name', 'Used when Target mode is "Mesh name". Matches authored .glb mesh node name.', '', { group: 'Targeting' }),
];

const behavior = {
  name: BEHAVIOR_NAME,
  fullName: 'Material 3D: Dissolve',
  description: 'Adds procedural 3D noise disintegration and glowing burn edge cutouts for enemy deaths, materialization, and sci-fi teleportation.',
  objectType: '',
  propertyDescriptors,
  eventsFunctions: behaviorFunctions,
};

const extension = {
  name: EXTENSION_NAME,
  fullName: 'Material 3D: Dissolve',
  version: '1.0.0',
  author: 'Christopher Monhollen (Twillion)',
  category: '3D',
  extensionNamespace: '',
  shortDescription: 'Procedural 3D noise dissolve with glowing burn edge cutouts on Material 3D Core.',
  description: '**Material 3D: Dissolve** adds seamless procedural 3D noise disintegration with glowing burn edge cutouts directly into standard materials.\n\n### Features\n- **Seamless 3D Simplex/Hash Noise:** Dissolves across complex 3D meshes without UV seams or stretching.\n- **Fiery Glowing Burn Edge:** High-intensity emissive burn border designed to trigger camera bloom and post-processing.\n- **Zero-Recompile Animation:** Animate the Threshold from 0.0 to 1.0 smoothly in events with zero frame hitches or shader recompiles.\n- **Skinned Mesh Support:** Local-space evaluation binds dissolve patterns to animated skeletal character rigs.\n- **ShaderChain Integration:** Injects at Band 820 alongside emissive mapping and alpha clipping.',
  helpPath: '',
  iconUrl,
  previewIconUrl: iconUrl,
  tags: ['3D', 'material', 'dissolve', 'burn', 'disintegrate', 'teleport', 'death', 'shader', 'cutout', 'noise'],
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
      events: [{
        type: 'BuiltinCommonInstructions::JsCode',
        inlineCode: rawRuntime,
      }],
      parameters: [],
    },
  ],
  eventsFunctionsFolderStructure: { folderName: '__ROOT', children: [] },
  eventsBasedBehaviors: [behavior],
};

const out = path.join(here, `${EXTENSION_NAME}.json`);
fs.writeFileSync(out, JSON.stringify(extension, null, 2) + '\n', 'utf8');

const bytes = fs.statSync(out).size;
const fnSummary = behaviorFunctions.reduce((acc, f) => {
  acc[f.functionType] = (acc[f.functionType] || 0) + 1;
  return acc;
}, {});

console.log('='.repeat(40));
console.log(` Successfully built ${EXTENSION_NAME}.json`);
console.log(` Output size:        ${(bytes / 1024).toFixed(1)} KB`);
console.log(` ${BEHAVIOR_NAME}:      ${propertyDescriptors.length} props, ${JSON.stringify(fnSummary)}`);
console.log('='.repeat(40));
