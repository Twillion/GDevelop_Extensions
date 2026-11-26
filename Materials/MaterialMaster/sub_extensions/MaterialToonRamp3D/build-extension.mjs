/**
 * build-extension.mjs — Builds MaterialToonRamp3D.json
 * Run: node Materials/MaterialMaster/sub_extensions/MaterialToonRamp3D/build-extension.mjs
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

const rawRuntime = fs.readFileSync(path.join(here, 'ToonRampMaterial3D.runtime.js'), 'utf8');
const iconSvg = fs.readFileSync(path.join(here, 'icon.svg'), 'utf8');
const iconUrl = 'data:image/svg+xml;base64,' + Buffer.from(iconSvg, 'utf8').toString('base64');

const EXTENSION_NAME = 'MaterialToonRamp3D';
const BEHAVIOR_NAME = 'ToonRampMaterial3D';
const BEHAVIOR_TYPE = `${EXTENSION_NAME}::${BEHAVIOR_NAME}`;
const NS = 'gdjs.__toonRampMaterial3D';

const OB = [
  { name: 'Object', type: 'object', description: 'Object' },
  { name: 'Behavior', type: 'behavior', description: 'Behavior', supplementaryInformation: BEHAVIOR_TYPE },
];

const num = (name, description, value = '') => ({
  name, type: 'expression', description, ...(value ? { defaultValue: value } : {}),
});
const str = (name, description) => ({ name, type: 'string', description });
const bool = (name, description) => ({ name, type: 'yesorno', description });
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
  return 'Toon Ramp';
}

const toonSetter = (prop, label, type = 'num', options = null) => bfn(
  `Set${prop}`, `Set ${label}`, `Set _PARAM0_ ${label} to _PARAM2_`, `Change ${label}.`,
  'Action',
  [options ? choiceParam('Value', label, options) : (type === 'str' ? str('Value', label) : (type === 'bool' ? bool('Value', label) : num('Value', label)))],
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
  toonSetter('Enabled', 'toon shading enabled', 'bool'),
  toonSetter('Steps', 'diffuse steps', 'num'),
  toonSetter('ShadowSmoothness', 'shadow smoothness', 'num'),
  toonSetter('HardSpecular', 'hard anime specular', 'bool'),

  toonSetter('TargetMode', 'target mode', 'choice', TARGET_MODES),
  toonSetter('MaterialIndex', 'material index', 'num'),
  toonSetter('MaterialName', 'material name', 'str'),
  toonSetter('MeshName', 'mesh name', 'str'),

  // Conditions
  bfn('IsEnabled', 'Is enabled', '_PARAM0_ toon shading is enabled',
    'True if toon ramp cel-shading is enabled on this object.', 'Condition', [],
    `var o = eventsFunctionContext.getObjects("Object"), r = false;\n` +
    `if (o.length) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b && b._getEnabled) r = !!b._getEnabled();\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`, { group: 'Toon Ramp' }),

  bfn('IsCorePresent', 'Material 3D Core is present', '_PARAM0_ has Material 3D Core active',
    'True when Material 3D Core is active on this object.', 'Condition', [],
    `var o = eventsFunctionContext.getObjects("Object"), r = false;\n` +
    `if (o.length) {\n` +
    `  var root = (typeof o[0].get3DRendererObject === "function") ? o[0].get3DRendererObject() : null;\n` +
    `  r = !!(root && gdjs.__materialController3D && gdjs.__materialController3D.hasCore(o[0], root));\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`, { group: 'Diagnostics' }),

  // Expressions
  bfn('Steps', 'Steps', '', 'Current number of quantized cel-shading light bands.', 'Expression', [],
    `var o = eventsFunctionContext.getObjects("Object"), r = 3.0;\n` +
    `if (o.length) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b && b._getSteps) r = Number(b._getSteps());\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`, { group: 'Toon Ramp' }),

  bfn('ShadowSmoothness', 'Shadow smoothness', '', 'Current softness of band transitions.', 'Expression', [],
    `var o = eventsFunctionContext.getObjects("Object"), r = 0.05;\n` +
    `if (o.length) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b && b._getShadowSmoothness) r = Number(b._getShadowSmoothness());\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`, { group: 'Toon Ramp' }),

  bfn('State', 'State', '', 'Diagnostic status of the toon ramp contributor.', 'StringExpression', [],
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
  prop('Enabled', 'Boolean', 'Enabled', 'Enable or disable toon ramp cel-shading.', 'true', { group: 'Toon Ramp' }),
  prop('Steps', 'Number', 'Diffuse steps', 'Number of distinct cel-shaded light bands (2 to 8).', '3.0', { group: 'Toon Ramp' }),
  prop('ShadowSmoothness', 'Number', 'Shadow smoothness', 'Softness of the boundary between cel bands (0.0 for razor-sharp anime, 0.2 for soft gradient).', '0.05', { group: 'Toon Ramp' }),
  prop('HardSpecular', 'Boolean', 'Hard specular', 'Convert smooth glossy specular highlights into sharp, stylized anime glints.', 'true', { group: 'Toon Ramp' }),

  prop('TargetMode', 'Choice', 'Target mode', 'Which materials on the object to apply to.', 'All materials', {
    extraInformation: TARGET_MODES, group: 'Targeting',
  }),
  prop('MaterialIndex', 'Number', 'Material slot index', 'Used when Target mode is "Material index". 0 is first slot.', '0', { group: 'Targeting' }),
  prop('MaterialName', 'String', 'Material name', 'Used when Target mode is "Material name". Matches authored .glb material name.', '', { group: 'Targeting' }),
  prop('MeshName', 'String', 'Mesh name', 'Used when Target mode is "Mesh name". Matches authored .glb mesh node name.', '', { group: 'Targeting' }),
];

const behavior = {
  name: BEHAVIOR_NAME,
  fullName: 'Material 3D: Toon Ramp',
  description: 'Converts scene lighting into stepped anime and comic cel-shading with adjustable shadow steps and hard glint highlights.',
  objectType: '',
  propertyDescriptors,
  eventsFunctions: behaviorFunctions,
};

const extension = {
  name: EXTENSION_NAME,
  fullName: 'Material 3D: Toon Ramp',
  version: '1.0.1',
  author: 'Christopher Monhollen (Twillion)',
  category: '3D',
  extensionNamespace: '',
  shortDescription: 'Stepped cel-shading and anime toon lighting on Material 3D Core.',
  description: '**Material 3D: Toon Ramp** quantizes scene lighting into crisp anime, comic, and retro cel-shaded bands.\n\n### Features\n- **Multi-Band Stepped Diffuse:** Stepped quantization of direct and ambient lighting.\n- **Adjustable Shadow Smoothness:** Razor-sharp anime cutoffs or soft gradient transitions.\n- **Hard Anime Specular:** Sharp specular cutoffs for stylized glossy highlights.\n- **Zero-Recompile Animation:** Dynamically alter band count and sharpness in events.\n- **Composition:** Remaps diffuse lighting after the base BRDF. Additive effects such as subsurface tint apply afterward.',
  helpPath: '',
  iconUrl,
  previewIconUrl: iconUrl,
  tags: ['3D', 'material', 'toon', 'cel', 'anime', 'comic', 'shading', 'ramp', 'shader'],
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
