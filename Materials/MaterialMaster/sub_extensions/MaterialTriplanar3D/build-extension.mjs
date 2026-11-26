/**
 * build-extension.mjs — Builds MaterialTriplanar3D.json
 * Run: node Materials/MaterialMaster/sub_extensions/MaterialTriplanar3D/build-extension.mjs
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

const rawRuntime = fs.readFileSync(path.join(here, 'TriplanarMaterial3D.runtime.js'), 'utf8');
const iconSvg = fs.readFileSync(path.join(here, 'icon.svg'), 'utf8');
const iconUrl = 'data:image/svg+xml;base64,' + Buffer.from(iconSvg, 'utf8').toString('base64');

const EXTENSION_NAME = 'MaterialTriplanar3D';
const BEHAVIOR_NAME = 'TriplanarMaterial3D';
const BEHAVIOR_TYPE = `${EXTENSION_NAME}::${BEHAVIOR_NAME}`;
const NS = 'gdjs.__triplanarMaterial3D';

const OB = [
  { name: 'Object', type: 'object', description: 'Object' },
  { name: 'Behavior', type: 'behavior', description: 'Behavior', supplementaryInformation: BEHAVIOR_TYPE },
];

const num = (name, description, value = '') => ({
  name, type: 'expression', description, ...(value ? { defaultValue: value } : {}),
});
const str = (name, description) => ({ name, type: 'string', description });
const bool = (name, description) => ({ name, type: 'yesorno', description });
const imageResource = (name, description) => ({
  name, type: 'imageResource', description,
});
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
  return 'Triplanar';
}

const triplanarSetter = (prop, label, type = 'num', options = null) => bfn(
  `Set${prop}`, `Set ${label}`, `Set _PARAM0_ ${label} to _PARAM2_`, `Change ${label}.`,
  'Action',
  [options ? choiceParam('Value', label, options) : (type === 'img' ? imageResource('Value', label) : (type === 'str' ? str('Value', label) : (type === 'bool' ? bool('Value', label) : num('Value', label))))],
  `if (!${NS}) return;\n` +
  `var o = eventsFunctionContext.getObjects("Object"), n = eventsFunctionContext.getBehaviorName("Behavior");\n` +
  `var g = (typeof runtimeScene !== 'undefined') ? runtimeScene.getGame() : null;\n` +
  `for (var i = 0; i < o.length; i++) {\n` +
  `  var b = o[i].getBehavior(n);\n` +
  `  if (b) {\n` +
  `    b._set${prop}(eventsFunctionContext.getArgument("Value"));\n` +
  `    ${NS}.sync(b, o[i], g);\n` +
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
    `  var g = (typeof runtimeScene !== 'undefined') ? runtimeScene.getGame() : null;\n` +
    `  ${NS}.tick(b, o[0], dt, g);\n` +
    `}\n`,
    { withRuntime: true, private: true }),

  bfn('onDestroy', 'onDestroy', '', '', 'Action', [],
    `var o = eventsFunctionContext.getObjects("Object");\n` +
    `if (!o.length || !${NS}) return;\n` +
    `var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `if (b) ${NS}.dispose(b);\n`,
    { private: true }),

  // Setters
  triplanarSetter('Enabled', 'triplanar enabled', 'bool'),
  triplanarSetter('TextureMap', 'texture map', 'img'),
  triplanarSetter('TileScale', 'tile scale', 'num'),
  triplanarSetter('BlendSharpness', 'blend sharpness', 'num'),

  triplanarSetter('TargetMode', 'target mode', 'choice', TARGET_MODES),
  triplanarSetter('MaterialIndex', 'material index', 'num'),
  triplanarSetter('MaterialName', 'material name', 'str'),
  triplanarSetter('MeshName', 'mesh name', 'str'),

  // Conditions
  bfn('IsEnabled', 'Is enabled', '_PARAM0_ triplanar mapping is enabled',
    'True if triplanar projection is enabled on this object.', 'Condition', [],
    `var o = eventsFunctionContext.getObjects("Object"), r = false;\n` +
    `if (o.length) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b && b._getEnabled) r = !!b._getEnabled();\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`, { group: 'Triplanar' }),

  bfn('IsActive', 'Is actively projecting', '_PARAM0_ is actively projecting triplanar texture',
    'True if triplanar projection is active.', 'Condition', [],
    `var o = eventsFunctionContext.getObjects("Object"), r = false;\n` +
    `if (o.length) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b && b._getEnabled) r = !!b._getEnabled();\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`, { group: 'Triplanar' }),

  bfn('IsCorePresent', 'Material 3D Core is present', '_PARAM0_ has Material 3D Core active',
    'True when Material 3D Core is active on this object.', 'Condition', [],
    `var o = eventsFunctionContext.getObjects("Object"), r = false;\n` +
    `if (o.length) {\n` +
    `  var root = (typeof o[0].get3DRendererObject === "function") ? o[0].get3DRendererObject() : null;\n` +
    `  r = !!(root && gdjs.__materialController3D && gdjs.__materialController3D.hasCore(o[0], root));\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`, { group: 'Diagnostics' }),

  // Expressions
  bfn('TileScale', 'Tile scale', '', 'Current triplanar projection tiling frequency.', 'Expression', [],
    `var o = eventsFunctionContext.getObjects("Object"), r = 1.0;\n` +
    `if (o.length) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b && b._getTileScale) r = Number(b._getTileScale());\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`, { group: 'Triplanar' }),

  bfn('BlendSharpness', 'Blend sharpness', '', 'Current normal-transition exponent (1 to 16).', 'Expression', [],
    `var o = eventsFunctionContext.getObjects("Object"), r = 4.0;\n` +
    `if (o.length) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b && b._getBlendSharpness) r = Number(b._getBlendSharpness());\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`, { group: 'Triplanar' }),

  bfn('TextureMap', 'Texture map resource', '', 'Resource name of current projected texture.', 'StringExpression', [],
    `var o = eventsFunctionContext.getObjects("Object"), r = "";\n` +
    `if (o.length) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b && b._getTextureMap) r = String(b._getTextureMap());\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`, { group: 'Triplanar' }),

  bfn('State', 'State', '', 'Diagnostic status of the triplanar contributor.', 'StringExpression', [],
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
  prop('Enabled', 'Boolean', 'Enabled', 'Enable or disable triplanar projection.', 'true', { group: 'Triplanar' }),
  prop('TextureMap', 'String', 'Texture map', 'Image texture from project resources to project across 3 axes (leave empty for procedural rock checker).', '', { group: 'Triplanar' }),
  prop('TileScale', 'Number', 'Tile scale', 'Texture repetition frequency across the 3 projection axes.', '1.0', { group: 'Triplanar' }),
  prop('BlendSharpness', 'Number', 'Blend sharpness', 'Tightness of blending between X, Y, and Z planes (1.0 = smooth, 8.0+ = sharp transitions).', '4.0', { group: 'Triplanar' }),

  prop('TargetMode', 'Choice', 'Target mode', 'Which materials on the object to apply to.', 'All materials', {
    extraInformation: TARGET_MODES, group: 'Targeting',
  }),
  prop('MaterialIndex', 'Number', 'Material slot index', 'Used when Target mode is "Material index". 0 is first slot.', '0', { group: 'Targeting' }),
  prop('MaterialName', 'String', 'Material name', 'Used when Target mode is "Material name". Matches authored .glb material name.', '', { group: 'Targeting' }),
  prop('MeshName', 'String', 'Mesh name', 'Used when Target mode is "Mesh name". Matches authored .glb mesh node name.', '', { group: 'Targeting' }),
];

const behavior = {
  name: BEHAVIOR_NAME,
  fullName: 'Material 3D: Triplanar Mapping',
  description: 'Projects textures along three orthogonal axes weighted by surface normals, eliminating UV seams on terrain, cliffs, rocks, and caves.',
  objectType: '',
  propertyDescriptors,
  eventsFunctions: behaviorFunctions,
};

const extension = {
  name: EXTENSION_NAME,
  fullName: 'Material 3D: Triplanar Mapping',
  version: '1.0.1',
  author: 'Christopher Monhollen (Twillion)',
  category: '3D',
  extensionNamespace: '',
  shortDescription: 'Seamless 3-axis triplanar projection mapping on Material 3D Core.',
  description: '**Material 3D: Triplanar Mapping** projects textures along the X, Y, and Z planes weighted by surface normals.\n\n### Features\n- **Seamless Complex Geometry:** Perfect for organic cliffs, boulders, caves, and voxel terrain without UV unwrapping.\n- **Normal Blending:** Normal-weighted blending with adjustable transition sharpness.\n- **Zero-Recompile Tiling:** Adjust scale and blend sharpness smoothly without shader recompilations.\n- **ShaderChain Integration:** Injects at Band 250 in the UV synthesis stage.',
  helpPath: '',
  iconUrl,
  previewIconUrl: iconUrl,
  tags: ['3D', 'material', 'triplanar', 'projection', 'terrain', 'rock', 'cliff', 'seamless', 'shader'],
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
