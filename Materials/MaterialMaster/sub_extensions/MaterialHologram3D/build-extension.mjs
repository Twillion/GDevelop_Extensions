/**
 * build-extension.mjs — Builds MaterialHologram3D.json
 * Run: node Materials/MaterialMaster/sub_extensions/MaterialHologram3D/build-extension.mjs
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

const rawRuntime = fs.readFileSync(path.join(here, 'HologramMaterial3D.runtime.js'), 'utf8');
const iconSvg = fs.readFileSync(path.join(here, 'icon.svg'), 'utf8');
const iconUrl = 'data:image/svg+xml;base64,' + Buffer.from(iconSvg, 'utf8').toString('base64');

const EXTENSION_NAME = 'MaterialHologram3D';
const BEHAVIOR_NAME = 'HologramMaterial3D';
const BEHAVIOR_TYPE = `${EXTENSION_NAME}::${BEHAVIOR_NAME}`;
const NS = 'gdjs.__hologramMaterial3D';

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
  return 'Hologram';
}

const holoSetter = (prop, label, type = 'num', options = null) => bfn(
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
  holoSetter('Enabled', 'hologram enabled', 'bool'),
  holoSetter('Color', 'hologram color', 'color'),
  holoSetter('ScanlineDensity', 'scanline density', 'num'),
  holoSetter('ScanlineSpeed', 'scanline speed', 'num'),
  holoSetter('FlickerRate', 'flicker rate', 'num'),
  holoSetter('FresnelAlpha', 'Fresnel edge alpha', 'bool'),
  holoSetter('FresnelPower', 'Fresnel power', 'num'),
  holoSetter('BaseAlpha', 'base alpha', 'num'),

  holoSetter('TargetMode', 'target mode', 'choice', TARGET_MODES),
  holoSetter('MaterialIndex', 'material index', 'num'),
  holoSetter('MaterialName', 'material name', 'str'),
  holoSetter('MeshName', 'mesh name', 'str'),

  // Conditions
  bfn('IsEnabled', 'Is enabled', '_PARAM0_ hologram is enabled',
    'True if hologram effect is enabled on this object.', 'Condition', [],
    `var o = eventsFunctionContext.getObjects("Object"), r = false;\n` +
    `if (o.length) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b && b._getEnabled) r = !!b._getEnabled();\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`, { group: 'Hologram' }),

  bfn('IsCorePresent', 'Material 3D Core is present', '_PARAM0_ has Material 3D Core active',
    'True when Material 3D Core is active on this object.', 'Condition', [],
    `var o = eventsFunctionContext.getObjects("Object"), r = false;\n` +
    `if (o.length) {\n` +
    `  var root = (typeof o[0].get3DRendererObject === "function") ? o[0].get3DRendererObject() : null;\n` +
    `  r = !!(root && gdjs.__materialController3D && gdjs.__materialController3D.hasCore(o[0], root));\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`, { group: 'Diagnostics' }),

  // Expressions
  bfn('ScanlineDensity', 'Scanline density', '', 'Current horizontal scanline frequency.', 'Expression', [],
    `var o = eventsFunctionContext.getObjects("Object"), r = 30.0;\n` +
    `if (o.length) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b && b._getScanlineDensity) r = Number(b._getScanlineDensity());\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`, { group: 'Hologram' }),

  bfn('ScanlineSpeed', 'Scanline speed', '', 'Current scanline vertical scrolling speed.', 'Expression', [],
    `var o = eventsFunctionContext.getObjects("Object"), r = 4.0;\n` +
    `if (o.length) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b && b._getScanlineSpeed) r = Number(b._getScanlineSpeed());\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`, { group: 'Hologram' }),

  bfn('FlickerRate', 'Flicker rate', '', 'Frequency of glitch flickering.', 'Expression', [],
    `var o = eventsFunctionContext.getObjects("Object"), r = 8.0;\n` +
    `if (o.length) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b && b._getFlickerRate) r = Number(b._getFlickerRate());\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`, { group: 'Hologram' }),

  bfn('FresnelPower', 'Fresnel power', '', 'Current Fresnel silhouette sharpness.', 'Expression', [],
    `var o = eventsFunctionContext.getObjects("Object"), r = 2.0;\n` +
    `if (o.length) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b && b._getFresnelPower) r = Number(b._getFresnelPower());\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`, { group: 'Hologram' }),

  bfn('BaseAlpha', 'Base alpha', '', 'Overall transparency of the hologram (0 to 1).', 'Expression', [],
    `var o = eventsFunctionContext.getObjects("Object"), r = 0.65;\n` +
    `if (o.length) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b && b._getBaseAlpha) r = Number(b._getBaseAlpha());\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`, { group: 'Hologram' }),

  bfn('Color', 'Hologram color', '', 'Current tint color of the hologram projection (R;G;B).', 'StringExpression', [],
    `var o = eventsFunctionContext.getObjects("Object"), r = "0;255;200";\n` +
    `if (o.length) {\n` +
    `  var b = o[0].getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));\n` +
    `  if (b && b._getColor) r = String(b._getColor());\n` +
    `}\n` +
    `eventsFunctionContext.returnValue = r;\n`, { group: 'Hologram' }),

  bfn('State', 'State', '', 'Diagnostic status of the hologram contributor.', 'StringExpression', [],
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
  prop('Enabled', 'Boolean', 'Enabled', 'Enable or disable hologram effect.', 'true', { group: 'Hologram' }),
  prop('Color', 'Color', 'Hologram color', 'Glow color of the holographic transmission (default cyan: 0;255;200).', '0;255;200', { group: 'Hologram' }),
  prop('ScanlineDensity', 'Number', 'Scanline density', 'Frequency of horizontal scanline bands across the screen.', '30.0', { group: 'Hologram' }),
  prop('ScanlineSpeed', 'Number', 'Scanline speed', 'Vertical scroll rate of scanline bands.', '4.0', { group: 'Hologram' }),
  prop('FlickerRate', 'Number', 'Flicker rate', 'Frequency of transmission glitch flickering (0 to disable flicker).', '8.0', { group: 'Hologram' }),
  prop('FresnelAlpha', 'Boolean', 'Fresnel edge alpha', 'Enhance silhouette edge visibility using Fresnel falloff.', 'true', { group: 'Hologram' }),
  prop('FresnelPower', 'Number', 'Fresnel power', 'Sharpness of the Fresnel silhouette edge falloff.', '2.0', { group: 'Hologram' }),
  prop('BaseAlpha', 'Number', 'Base alpha', 'Overall opacity of the hologram from 0.0 (completely clear) to 1.0 (opaque).', '0.65', { group: 'Hologram' }),

  prop('TargetMode', 'Choice', 'Target mode', 'Which materials on the object to apply to.', 'All materials', {
    extraInformation: TARGET_MODES, group: 'Targeting',
  }),
  prop('MaterialIndex', 'Number', 'Material slot index', 'Used when Target mode is "Material index". 0 is first slot.', '0', { group: 'Targeting' }),
  prop('MaterialName', 'String', 'Material name', 'Used when Target mode is "Material name". Matches authored .glb material name.', '', { group: 'Targeting' }),
  prop('MeshName', 'String', 'Mesh name', 'Used when Target mode is "Mesh name". Matches authored .glb mesh node name.', '', { group: 'Targeting' }),
];

const behavior = {
  name: BEHAVIOR_NAME,
  fullName: 'Material 3D: Hologram',
  description: 'Converts standard materials into animated sci-fi holograms with scanlines, glitch flicker, tint, and Fresnel edge transparency.',
  objectType: '',
  propertyDescriptors,
  eventsFunctions: behaviorFunctions,
};

const extension = {
  name: EXTENSION_NAME,
  fullName: 'Material 3D: Hologram',
  version: '1.0.0',
  author: 'Christopher Monhollen (Twillion)',
  category: '3D',
  extensionNamespace: '',
  shortDescription: 'Sci-fi hologram with scanlines and glitch flicker on Material 3D Core.',
  description: '**Material 3D: Hologram** transforms meshes into luminous sci-fi holographic transmissions.\n\n### Features\n- **Animated Horizontal Scanlines:** Scrolling cathode-ray style scanlines.\n- **Glitch Flicker & Jitter:** Subtle transmission signal dropouts and flickering.\n- **Fresnel Edge Alpha:** Brighter silhouette rims with transparent interior.\n- **Zero-Recompile Animation:** Updates time, color, and alpha seamlessly without shader recompilation.\n- **ShaderChain Integration:** Injects at Band 870 at the final dithering and output stage.',
  helpPath: '',
  iconUrl,
  previewIconUrl: iconUrl,
  tags: ['3D', 'material', 'hologram', 'scifi', 'scanlines', 'glitch', 'flicker', 'fresnel', 'shader'],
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
